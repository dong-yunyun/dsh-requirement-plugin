/**
 * Verification slot matrix (TODO 91 / §3.6.2): the single source of truth for which change
 * fingerprint classes each evidence slot depends on, and the slot-aware evidence validity check.
 *
 * `legacy` requirements (no `changeFingerprintMode: "slots"`) keep the old whole-repository
 * `codeFingerprint` comparison. `slots` requirements compare the evidence's recorded
 * `fingerprints` against the current class fingerprints: a pure doc/README/AGENTS change no longer
 * invalidates build/unit/functional/smoke/nfr evidence, while source/build/lock changes invalidate
 * every slot and test-only changes invalidate only the slots that depend on `test`.
 */
import type { Evidence, RequirementState } from "./types.js";
import { codeFingerprint, isGitRepo } from "./git.js";
import {
  computeChangeFingerprints,
  type ChangeFingerprints,
} from "./change-fingerprint.js";
import type { ChangeClassOptions, FingerprintClass } from "./change-class.js";

export type EvidenceSlot = "build" | "unit" | "functional" | "lint" | "smoke" | "nfr" | "targeted";

export const SLOT_DEPENDENCIES: Record<string, FingerprintClass[]> = {
  build: ["behavior"],
  unit: ["behavior", "test"],
  functional: ["behavior", "test"],
  test: ["behavior", "test"],
  lint: ["behavior", "test"],
  smoke: ["behavior"],
  nfr: ["behavior", "test"],
  targeted: ["behavior", "test"],
};

export function slotDependencies(slot: string): FingerprintClass[] {
  return SLOT_DEPENDENCIES[slot] ?? ["behavior", "test"];
}

/** Canonical slot name for an evidence kind (functional/test share the functional slot). */
export function slotOfEvidenceKind(kind: string | undefined, scope?: string): string {
  if (kind === "targeted" || scope === "targeted") return "targeted";
  if (kind === "test" || kind === "functional") return "functional";
  return kind ?? "";
}

/** Evidence kinds that satisfy a requested slot. */
export function evidenceKindsForSlot(slot: string): string[] {
  if (slot === "functional") return ["functional", "test"];
  if (slot === "targeted") return ["targeted"];
  return [slot];
}

export function changeFingerprintMode(state: Pick<RequirementState, "changeFingerprintMode">): "legacy" | "slots" {
  return state.changeFingerprintMode === "slots" ? "slots" : "legacy";
}

/** Change-classifier options derived only from structured state (never from a tool argument). */
export function stateChangeClassOptions(state: RequirementState): ChangeClassOptions {
  const runtimePaths = state.changeClasses?.runtimePaths ?? [];
  const acceptedItems: string[] = [];
  for (const escalation of state.escalations ?? []) {
    if (escalation.status !== "resolved") continue;
    for (const item of escalation.acceptedItems ?? []) acceptedItems.push(item);
  }
  return { runtimePaths, acceptedItems };
}

export interface SlotContext {
  mode: "legacy" | "slots";
  current: ChangeFingerprints;
  codeFingerprint: string;
}

/** Compute the current fingerprints for a requirement state (best effort; missing git -> hashes). */
export function computeStateFingerprints(state: RequirementState): ChangeFingerprints {
  if (!isGitRepo(state.codeDir)) {
    const empty = computeChangeFingerprints(state.codeDir, undefined, stateChangeClassOptions(state));
    return { ...empty };
  }
  return computeChangeFingerprints(state.codeDir, state.baseCommit, stateChangeClassOptions(state));
}

export function currentCodeFingerprint(state: RequirementState): string {
  try {
    return state.baseCommit
      ? codeFingerprint(state.codeDir, state.baseCommit)
      : codeFingerprint(state.codeDir);
  } catch {
    return "";
  }
}

export function slotContextForState(state: RequirementState): SlotContext {
  const mode = changeFingerprintMode(state);
  if (mode === "legacy") {
    return {
      mode,
      current: { behavior: "", test: "", doc: "", rulesDigest: "", classifierVersion: "" },
      codeFingerprint: currentCodeFingerprint(state),
    };
  }
  return {
    mode,
    current: computeStateFingerprints(state),
    codeFingerprint: currentCodeFingerprint(state),
  };
}

export interface SlotFreshness {
  fresh: boolean;
  reasons: string[];
  changedClasses: FingerprintClass[];
  missingFingerprints: boolean;
}

/** Whether one evidence record still matches the current fingerprints for a slot. */
export function evidenceFreshForSlot(
  evidence: Pick<Evidence, "fingerprint" | "fingerprints" | "slot" | "kind" | "exitCode" | "baseline">,
  slot: string,
  ctx: SlotContext,
): SlotFreshness {
  const reasons: string[] = [];
  const changedClasses: FingerprintClass[] = [];
  if (evidence.baseline) {
    return { fresh: false, reasons: ["baseline evidence is never current"], changedClasses, missingFingerprints: false };
  }
  if (evidence.exitCode !== 0) {
    reasons.push(`exitCode=${evidence.exitCode}`);
  }
  if (ctx.mode === "slots" && evidence.fingerprints) {
    if (evidence.fingerprints.rulesDigest !== ctx.current.rulesDigest) {
      reasons.push("change-class rules digest changed (ERR-CHG-001)");
    }
    for (const cls of slotDependencies(slot)) {
      if (evidence.fingerprints[cls] !== ctx.current[cls]) {
        changedClasses.push(cls);
        reasons.push(`${cls} fingerprint changed`);
      }
    }
    return {
      fresh: reasons.length === 0,
      reasons,
      changedClasses,
      missingFingerprints: false,
    };
  }
  // Legacy mode, or a legacy/fixture evidence record without class fingerprints: old rule.
  if (ctx.mode === "slots") {
    // New requirements still accept an old-format evidence record only when its legacy
    // fingerprint matches the current whole-repository code fingerprint (migration compatibility).
    if (!ctx.codeFingerprint || evidence.fingerprint !== ctx.codeFingerprint) {
      reasons.push("legacy fingerprint does not match current code");
    }
    return { fresh: reasons.length === 0, reasons, changedClasses, missingFingerprints: true };
  }
  if (ctx.codeFingerprint && evidence.fingerprint !== ctx.codeFingerprint) {
    changedClasses.push("behavior");
    reasons.push("code fingerprint changed");
  }
  return { fresh: reasons.length === 0, reasons, changedClasses, missingFingerprints: false };
}

/** Latest non-baseline evidence record satisfying a slot. */
export function latestSlotEvidence(state: RequirementState, slot: string): Evidence | undefined {
  const kinds = evidenceKindsForSlot(slot);
  return state.evidence
    .filter(
      (item) =>
        !item.baseline &&
        (kinds.includes(item.kind) ||
          (slot === "targeted" && item.scope === "targeted") ||
          (item.slot !== undefined && item.slot === slot)),
    )
    .sort((a, b) => String(a.at).localeCompare(String(b.at)))
    .at(-1);
}

export interface SlotBlockerContext {
  ctx?: SlotContext;
  /** Called to describe changed files when a class mismatch is reported. */
  describeChanged?: (classes: FingerprintClass[]) => string;
}

/**
 * Slot-aware evidence blockers for a list of required slots. The stage evidence matrix (TODO 59)
 * decides *which* slots are required; this helper decides whether each slot's evidence is current.
 */
export function slotEvidenceBlockers(
  state: RequirementState,
  slots: string[],
  options: SlotBlockerContext = {},
): { blockers: string[]; warnings: string[]; ctx: SlotContext } {
  const ctx = options.ctx ?? slotContextForState(state);
  const blockers: string[] = [];
  const warnings: string[] = [];
  for (const slot of slots) {
    const latest = latestSlotEvidence(state, slot);
    if (!latest) {
      blockers.push(`缺少证据：${slot}。请调用 req_verify。`);
      continue;
    }
    const freshness = evidenceFreshForSlot(latest, slot, ctx);
    if (freshness.fresh) {
      if (ctx.mode === "slots" && freshness.missingFingerprints) {
        warnings.push(
          `证据 ${latest.id}（${slot}）缺少槽位指纹（旧格式）：已按旧代码指纹兼容判定；新需求证据会记录槽位指纹。`,
        );
      }
      continue;
    }
    if (latest.exitCode !== 0) {
      blockers.push(`证据 ${latest.id}（${latest.kind}）退出码为 ${latest.exitCode}。`);
      continue;
    }
    if (freshness.reasons.some((reason) => reason.includes("ERR-CHG-001"))) {
      blockers.push(
        `[ERR-CHG-001] 证据 ${latest.id}（${slot}）基于旧变更分类规则（rulesDigest 不一致）：请重新运行 req_verify 以当前规则复核。`,
      );
      continue;
    }
    if (freshness.changedClasses.length > 0) {
      const detail = options.describeChanged?.(freshness.changedClasses);
      blockers.push(
        `证据 ${latest.id}（${latest.kind}）不是针对当前代码：槽位 ${slot} 依赖 [${slotDependencies(slot).join(", ")}]，过期类别 [${freshness.changedClasses.join(", ")}]${detail ? `（变化文件：${detail}）` : ""}；请重新运行 req_verify(names=[${JSON.stringify(slot)}])。`,
      );
      continue;
    }
    blockers.push(`证据 ${latest.id}（${latest.kind}）不是针对当前代码；请重新运行 req_verify。`);
  }
  return { blockers, warnings, ctx };
}

/**
 * Whether one evidence record matches a slot under the current state (used by defect regression,
 * smoke and NFR checks so they share the same slot rule instead of re-implementing it).
 */
export function evidenceIsCurrentForSlot(
  state: RequirementState,
  evidence: Pick<Evidence, "fingerprint" | "fingerprints" | "slot" | "kind" | "exitCode" | "baseline">,
  slot: string,
  ctx?: SlotContext,
): boolean {
  return evidenceFreshForSlot(evidence, slot, ctx ?? slotContextForState(state)).fresh;
}
