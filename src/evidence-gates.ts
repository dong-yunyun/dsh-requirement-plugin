/**
 * Stage evidence matrix gate (TODO 59 / I3): `stageEvidenceBlockers` is the single entry used by
 * gates for development/testing/ga_analysis; NFR/independent/defect rules are re-exported from
 * `nfr-evidence.ts` so callers never import two implementations of the same rule.
 */
import type { RequirementState } from "./types.js";
import {
  evidenceBlocker,
  formatEvidenceBlockers,
  type EvidenceBlocker,
} from "./evidence-model.js";
import {
  latestSlotEvidence,
  slotContextForState,
  slotEvidenceBlockers,
  type SlotContext,
} from "./slot-matrix.js";
import {
  stageEvidencePlan,
  stageEvidenceStageOf,
} from "./stage-evidence.js";
import { selectEvidence } from "./evidence-select.js";
import { nfrEvidenceBlockers } from "./nfr-evidence.js";
import { readArtifact } from "./store.js";
import { evidenceBindingBlockers } from "./design-revisions.js";

export {
  nfrEvidenceBlockers,
  defectNfrEvidenceBlockers,
  defectAffectedNfrIds,
  independentVerificationBlockers,
  postReleaseRequired,
  postReleaseBlockers,
  applicableNfrRequirements,
  nfrPlanForState,
  parseNfrReport,
  type NfrEvidenceContext,
  type DefectNfrContext,
} from "./nfr-evidence.js";
export {
  STAGE_EVIDENCE_MATRIX,
  STAGE_EVIDENCE_MATRIX_VERSION,
  stageEvidencePlan,
  stageEvidenceStageOf,
  type StageEvidenceRequirement,
  type EvidenceStage,
} from "./stage-evidence.js";

export interface StageEvidenceContext {
  currentFingerprint?: string;
  slotCtx?: SlotContext;
  reportMarkdown?: string;
  planMarkdown?: string;
  includeSmoke?: boolean;
}

interface AggregateConfig {
  includes: string[];
  proof: string;
}

function aggregateConfigOf(state: RequirementState): {
  config?: AggregateConfig;
  invalid?: string;
} {
  const aggregates = state.config.aggregates;
  if (!aggregates) return {};
  const keys = Object.keys(aggregates);
  if (keys.length === 0) return {};
  for (const key of keys) {
    if (key !== "functional") {
      return { invalid: `[ERR-CFG-030] config.aggregates 只允许声明 functional 聚合 build/unit（当前声明了 ${key}）。` };
    }
    const entry = aggregates[key] as AggregateConfig;
    if (!entry || !Array.isArray(entry.includes) || entry.includes.length === 0) {
      return { invalid: "[ERR-CFG-030] config.aggregates.functional 缺少 includes（build/unit）。" };
    }
    if (entry.includes.some((item) => item !== "build" && item !== "unit")) {
      return { invalid: "[ERR-CFG-030] config.aggregates.functional.includes 只允许 build/unit。" };
    }
    if (entry.proof !== "structured") {
      return { invalid: "[ERR-CFG-030] config.aggregates.functional.proof 必须为 structured（不能用命令名推断聚合）。" };
    }
    return { config: entry };
  }
  return {};
}

/** Whether the functional evidence structurally proves the aggregated build/unit slots passed. */
export function aggregateProofValid(
  state: RequirementState,
  includes: string[],
): { ok: boolean; functionalEvidenceId?: string; reasons: string[] } {
  const functionalEv = latestSlotEvidence(state, "functional");
  if (!functionalEv) return { ok: false, reasons: ["缺少 functional 证据"] };
  const summary = functionalEv.parsedSummary;
  if (!summary || summary.reliable === false) {
    return {
      ok: false,
      functionalEvidenceId: functionalEv.id,
      reasons: ["functional 证据缺少可靠的结构化结果（parsedSummary.reliable!==true）"],
    };
  }
  const phases = summary.phases ?? [];
  const missing: string[] = [];
  for (const slot of includes) {
    const phase = phases.find((item) => item.slot === slot);
    if (!phase || phase.status !== "passed") missing.push(slot);
  }
  if (missing.length > 0) {
    return {
      ok: false,
      functionalEvidenceId: functionalEv.id,
      reasons: [`结构化 phases 未证明聚合槽位通过：${missing.join("、")}`],
    };
  }
  return { ok: true, functionalEvidenceId: functionalEv.id, reasons: [] };
}

function designBindingStrings(state: RequirementState, evidenceId: string | undefined, refs: string[], ctx?: StageEvidenceContext): string[] {
  if (!evidenceId || state.designConsistencyMode !== "enforced") return [];
  const ev = state.evidence.find((item) => item.id === evidenceId);
  if (!ev) return [];
  return formatEvidenceBlockers(evidenceBindingBlockers(state, ev, { requiredRefs: refs }));
}

/**
 * Unified stage evidence blockers (development/testing/ga_analysis/ga). The matrix decides what is
 * required; this function only evaluates each requirement through the shared selector/slot rules.
 */
export function stageEvidenceBlockers(
  state: RequirementState,
  stage: string,
  ctx: StageEvidenceContext = {},
): EvidenceBlocker[] {
  const stageKey = stageEvidenceStageOf(stage);
  if (!stageKey) return [];
  const plan = stageEvidencePlan(state, stage);
  if (plan.length === 0) return [];
  const blockers: EvidenceBlocker[] = [];
  const warnings: string[] = [];
  const slotCtx = ctx.slotCtx ?? slotContextForState(state);
  const current = ctx.currentFingerprint ?? slotCtx.codeFingerprint;
  const ids = new Set(plan.map((requirement) => requirement.id));
  if (stageKey === "development") {
    for (const slot of ["build", "unit", "functional"]) {
      if (!ids.has(slot)) continue;
      const result = slotEvidenceBlockers(state, [slot], { ctx: slotCtx });
      blockers.push(...result.blockers.map((message) => evidenceBlocker("ERR-EVID-030", message)));
      const ev = latestSlotEvidence(state, slot);
      blockers.push(
        ...designBindingStrings(state, ev?.id, [`slot:${slot}`], ctx).map((message) => parseCode(message)),
      );
    }
    return blockers;
  }
  // testing / ga_analysis / ga
  const aggregateInfo = aggregateConfigOf(state);
  if (aggregateInfo.invalid) {
    blockers.push(parseCode(aggregateInfo.invalid));
  }
  const aggregate = aggregateInfo.config;
  const aggregateSlots = aggregate?.includes ?? [];
  let proofValid = false;
  if (aggregate && aggregateSlots.length > 0) {
    const proof = aggregateProofValid(state, aggregateSlots);
    if (proof.ok) proofValid = true;
    else {
      blockers.push(
        evidenceBlocker(
          "ERR-EVID-033",
          `functional 声明聚合 [${aggregateSlots.join(", ")}] 但无法由结构化结果证明：${proof.reasons.join("；")}。`,
        ),
      );
    }
  }
  for (const slot of ["build", "unit", "functional"]) {
    if (!ids.has(slot)) continue;
    const result = slotEvidenceBlockers(state, [slot], { ctx: slotCtx });
    if ((slot === "build" || slot === "unit") && aggregateSlots.includes(slot) && proofValid) {
      warnings.push(...result.warnings);
      continue;
    }
    blockers.push(...result.blockers.map((message) => evidenceBlocker("ERR-EVID-034", message)));
    warnings.push(...result.warnings);
    const ev = latestSlotEvidence(state, slot);
    blockers.push(
      ...designBindingStrings(state, ev?.id, [`slot:${slot}`], ctx).map((message) => parseCode(message)),
    );
  }
  if (ids.has("smoke") && ctx.includeSmoke !== false) {
    const selection = selectEvidence(
      state,
      { purpose: "smoke", fingerprint: current, ...(slotCtx.mode === "slots" ? { slot: "smoke" } : {}) },
      { currentFingerprint: current, slotCtx },
    );
    if (!selection.selected) {
      blockers.push(evidenceBlocker("ERR-SMOKE-001", "存在界面/前端静态资源交付，但缺少当前代码指纹下通过的 smoke 证据。"));
    }
  }
  if (ids.has("nfr")) {
    const report =
      ctx.reportMarkdown ?? readArtifact(state.controlDir, state.id, "test-report") ?? "";
    const planMarkdown =
      ctx.planMarkdown ?? readArtifact(state.controlDir, state.id, "test-plan") ?? "";
    blockers.push(
      ...nfrEvidenceBlockers(state, report, current, {
        planMarkdown,
        slotCtx,
      }),
    );
  }
  if (ids.has("defect-regression")) {
    for (const defect of state.defects ?? []) {
      if (defect.status === "rejected") continue;
      if (defect.status !== "fixed" && defect.status !== "verified") continue;
      const after = defect.fixedAt;
      const local = (defect.impactScope ?? "global") === "local";
      const purposes = local ? ["targeted"] : ["functional", "test"];
      const selection = selectEvidence(
        state,
        {
          purpose: purposes as Array<"targeted" | "functional" | "test">,
          fingerprint: current,
          ...(after ? { after } : {}),
          ...(local ? { slot: "targeted" } : {}),
        },
        { currentFingerprint: current, slotCtx },
      );
      if (!selection.selected) {
        blockers.push(
          evidenceBlocker(
            "ERR-EVID-030",
            `缺陷 ${defect.id} ${local ? "局部修复缺少修复后当前指纹通过的 targeted 证据" : "缺少修复后当前指纹通过的全局回归证据（functional/test）"}。`,
          ),
        );
      }
      if (local) {
        const globalSelection = selectEvidence(
          state,
          {
            purpose: ["functional", "test"],
            fingerprint: current,
            ...(after ? { after } : {}),
          },
          { currentFingerprint: current, slotCtx },
        );
        if (!globalSelection.selected) {
          blockers.push(
            evidenceBlocker("ERR-EVID-030", `缺陷 ${defect.id} 局部修复缺少修复后一次全局回归证据。`),
          );
        }
      }
    }
  }
  // de-duplicate by code+message
  const seen = new Set<string>();
  const out: EvidenceBlocker[] = [];
  for (const item of blockers) {
    const key = `${item.code}|${item.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function parseCode(message: string): EvidenceBlocker {
  const match = /^\[(ERR-[A-Z]+-\d{3})\]\s*(.*)$/s.exec(message);
  if (match) return evidenceBlocker(match[1], match[2]);
  return evidenceBlocker("ERR-EVID-030", message);
}
