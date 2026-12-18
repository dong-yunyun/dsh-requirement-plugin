/**
 * Design revisions, implementation-input freeze and evidence reuse (TODO 83 / M1+M7).
 *
 * - `recordDesignRevision` is called inside the artifact write transaction for design artifacts;
 *   the design hash is derived from artifact content (never a hand-written version).
 * - `req_dev_start` writes an `ImplementationInput` bound to the active design revision.
 * - Evidence carries `designRevision/designHash/packetVersion/testPlanHash/implementationInputId`;
 *   a design-semantic change invalidates old evidence unless an explicit lead-approved
 *   `EvidenceReuseRecord` covers every required item.
 */
import type {
  ArtifactKind,
  DesignRevision,
  Evidence,
  EvidenceReuseRecord,
  ImplementationInput,
  RequirementState,
} from "./types.js";
import { readArtifact } from "./store.js";
import { evidenceBlocker, type EvidenceBlocker } from "./evidence-model.js";

export interface EvidenceDesignBindingLike {
  designRevision?: string;
  designHash?: string;
  packetVersion?: string;
  testPlanHash?: string;
  implementationInputId?: string;
}
import { buildDesignRegistry } from "./design-registry.js";
import { nowIso, sha256, stableStringify } from "./util.js";

export const DESIGN_ARTIFACT_KINDS: ArtifactKind[] = [
  "clarification",
  "design-p1",
  "design-p2",
  "simple-design",
];

export function isDesignArtifactKind(kind: string): boolean {
  return DESIGN_ARTIFACT_KINDS.includes(kind as ArtifactKind);
}

/** Whether any design artifact is registered (states without designs keep the legacy fallback). */
export function hasDesignArtifacts(state: RequirementState): boolean {
  return DESIGN_ARTIFACT_KINDS.some((kind) => Boolean(state.artifacts?.[kind]));
}

export interface DesignInputHashes {
  clarification?: string;
  p1?: string;
  p2?: string;
  simple?: string;
}

/** Hashes of the current design artifacts on disk (missing artifacts are omitted). */
export function computeDesignInputHashes(state: RequirementState): DesignInputHashes {
  const hashes: DesignInputHashes = {};
  const read = (kind: ArtifactKind) => {
    const text = readArtifact(state.controlDir, state.id, kind);
    return text === undefined ? undefined : sha256(text);
  };
  const clarification = read("clarification");
  if (clarification) hashes.clarification = clarification;
  const p1 = read("design-p1");
  if (p1) hashes.p1 = p1;
  const p2 = read("design-p2");
  if (p2) hashes.p2 = p2;
  const simple = read("simple-design");
  if (simple) hashes.simple = simple;
  return hashes;
}

export function designHashFromHashes(mode: string, hashes: DesignInputHashes): string {
  return sha256(
    stableStringify({
      mode,
      clarification: hashes.clarification ?? null,
      p1: hashes.p1 ?? null,
      p2: hashes.p2 ?? null,
      simple: hashes.simple ?? null,
    }),
  );
}

/** Design hash of the current artifacts (hotfix fallback: description hash). */
export function computeDesignHash(state: RequirementState): string {
  const hashes = computeDesignInputHashes(state);
  const any = hashes.clarification || hashes.p1 || hashes.p2 || hashes.simple;
  if (!any && state.type === "hotfix") return sha256(`hotfix:${state.description}`);
  return designHashFromHashes(state.mode ?? "standard", hashes);
}

function designGraphDigestOf(state: RequirementState): string | undefined {
  try {
    const mode = state.mode === "simple" ? "simple" : "standard";
    const registry = buildDesignRegistry({
      mode,
      ...(mode === "simple"
        ? { simpleDesignMarkdown: readArtifact(state.controlDir, state.id, "simple-design") ?? "" }
        : {
            clarificationMarkdown: readArtifact(state.controlDir, state.id, "clarification") ?? "",
            p1Markdown: readArtifact(state.controlDir, state.id, "design-p1") ?? "",
            p2Markdown: readArtifact(state.controlDir, state.id, "design-p2") ?? "",
          }),
    });
    return sha256(stableStringify(registry.entries.map((entry) => entry.id).sort()));
  } catch {
    return undefined;
  }
}

function nextDesignRevisionId(state: RequirementState): string {
  const max = (state.designRevisions ?? []).reduce((acc, item) => {
    const match = /^DR-(\d{3,})$/.exec(item.id);
    return match ? Math.max(acc, Number(match[1])) : acc;
  }, 0);
  return `DR-${String(max + 1).padStart(3, "0")}`;
}

/**
 * Record a design revision after a design artifact was written. Same design hash as the active
 * revision → no new revision (wording/format change that does not alter the artifact content is
 * impossible here; any content change creates a new DR).
 */
export function recordDesignRevision(
  state: RequirementState,
  kind: ArtifactKind,
  actor: string,
): DesignRevision | undefined {
  if (!isDesignArtifactKind(kind)) return undefined;
  const hashes = computeDesignInputHashes(state);
  const designHash = designHashFromHashes(state.mode ?? "standard", hashes);
  const current = (state.designRevisions ?? []).find((item) => item.id === state.activeDesignRevision);
  if (current && current.designHash === designHash) return current;
  const now = nowIso();
  if (current) {
    current.supersededAt = now;
    current.supersededBy = actor;
  }
  const revision: DesignRevision = {
    id: nextDesignRevisionId(state),
    designHash,
    ...(typeof state.clarificationPacket?.currentVersion === "number"
      ? { packetVersion: String(state.clarificationPacket.currentVersion) }
      : {}),
    inputHashes: {
      ...(hashes.clarification ? { clarification: hashes.clarification } : {}),
      ...(hashes.p1 ? { p1: hashes.p1 } : {}),
      ...(hashes.p2 ? { p2: hashes.p2 } : {}),
      ...(hashes.simple ? { simple: hashes.simple } : {}),
    },
    ...(designGraphDigestOf(state) ? { designGraphDigest: designGraphDigestOf(state) } : {}),
    createdAt: now,
    createdBy: actor,
    artifactVersions: Object.fromEntries(
      DESIGN_ARTIFACT_KINDS.filter((item) => state.artifacts?.[item]).map((item) => [
        item,
        state.artifacts[item]!.version,
      ]),
    ),
  };
  state.designRevisions = [...(state.designRevisions ?? []), revision];
  state.activeDesignRevision = revision.id;
  return revision;
}

export interface CurrentDesignRevision {
  revision?: DesignRevision;
  currentHash: string;
  matches: boolean;
  diskHashes: DesignInputHashes;
}

/** Recompute the design hash from disk and compare with the active recorded revision. */
export function currentDesignRevision(state: RequirementState): CurrentDesignRevision {
  const diskHashes = computeDesignInputHashes(state);
  const any = diskHashes.clarification || diskHashes.p1 || diskHashes.p2 || diskHashes.simple;
  const currentHash = any ? designHashFromHashes(state.mode ?? "standard", diskHashes) : computeDesignHash(state);
  const revision = (state.designRevisions ?? []).find((item) => item.id === state.activeDesignRevision);
  return { revision, currentHash, matches: Boolean(revision) && revision!.designHash === currentHash, diskHashes };
}

/** Design binding that new evidence records must carry (M1/M7). */
export function designBindingForState(state: RequirementState): EvidenceDesignBindingLike {
  const revision = (state.designRevisions ?? []).find((item) => item.id === state.activeDesignRevision);
  const activeInput = (state.implementationInputs ?? []).find(
    (item) => item.id === state.activeImplementationInput,
  );
  return {
    ...(revision ? { designRevision: revision.id, designHash: revision.designHash } : {}),
    ...(revision?.packetVersion || state.clarificationPacket?.currentVersion !== undefined
      ? { packetVersion: revision?.packetVersion ?? String(state.clarificationPacket?.currentVersion) }
      : {}),
    ...(activeInput?.testPlanHash || state.testPlanFrozenHash
      ? { testPlanHash: activeInput?.testPlanHash ?? state.testPlanFrozenHash }
      : {}),
    ...(activeInput ? { implementationInputId: activeInput.id } : {}),
  };
}

function nextImplementationInputId(state: RequirementState): string {
  const max = (state.implementationInputs ?? []).reduce((acc, item) => {
    const match = /^II-(\d{3,})$/.exec(item.id);
    return match ? Math.max(acc, Number(match[1])) : acc;
  }, 0);
  return `II-${String(max + 1).padStart(3, "0")}`;
}

/** Create the implementation input for a new development round (`req_dev_start`). */
export function recordImplementationInput(
  state: RequirementState,
  input: { baseCommit?: string; branch?: string; startedBy: string },
): ImplementationInput {
  const current = currentDesignRevision(state);
  const active = (state.implementationInputs ?? []).find((item) => item.id === state.activeImplementationInput);
  if (active && !active.closedAt && current.revision && active.designRevision === current.revision.id) {
    return active;
  }
  const legacy = !current.revision;
  const fallbackHash = legacy && state.type === "hotfix" ? sha256(`hotfix:${state.description}`) : undefined;
  const record: ImplementationInput = {
    id: nextImplementationInputId(state),
    ...(current.revision ? { designRevision: current.revision.id } : {}),
    ...(current.revision ? { designHash: current.revision.designHash } : fallbackHash ? { designHash: fallbackHash } : { designHash: current.currentHash }),
    ...(current.revision?.packetVersion || state.clarificationPacket?.currentVersion !== undefined
      ? { packetVersion: current.revision?.packetVersion ?? String(state.clarificationPacket?.currentVersion) }
      : {}),
    ...(state.testPlanFrozenHash ? { testPlanHash: state.testPlanFrozenHash } : {}),
    ...(input.baseCommit ? { baseCommit: input.baseCommit } : {}),
    ...(input.branch ? { branch: input.branch } : {}),
    startedAt: nowIso(),
    startedBy: input.startedBy,
    ...(legacy ? { legacy: true } : {}),
  };
  state.implementationInputs = [...(state.implementationInputs ?? []), record];
  state.activeImplementationInput = record.id;
  return record;
}

/** Close the active implementation input (CR open / new round). */
export function closeImplementationInput(
  state: RequirementState,
  reason: NonNullable<ImplementationInput["closeReason"]>,
  actor: string,
  crId?: string,
): ImplementationInput | undefined {
  const active = (state.implementationInputs ?? []).find((item) => item.id === state.activeImplementationInput);
  if (!active || active.closedAt) return active;
  active.closedAt = nowIso();
  active.closedBy = actor;
  active.closeReason = reason;
  if (crId) active.crId = crId;
  state.activeImplementationInput = undefined;
  return active;
}

function meaningfulBasis(text: string | undefined): boolean {
  const value = String(text ?? "").trim();
  if (value.length < 8) return false;
  return !/^(无|待定|同上|见上|代码未变|代码没变|—|-|n\/?a|tbd)$/i.test(value);
}

function reuseCovers(
  record: EvidenceReuseRecord,
  evidenceId: string,
  requiredRefs: string[],
): boolean {
  if (record.toDesignRevision === undefined) return false;
  const coverTexts = record.covers.flatMap((cover) => [cover.ref, `${cover.kind}:${cover.ref}`]);
  const needed = requiredRefs.length > 0 ? requiredRefs : ["*"];
  for (const ref of needed) {
    if (ref === "*") {
      if (record.covers.length === 0) return false;
      continue;
    }
    if (!coverTexts.includes(ref)) return false;
  }
  return record.evidenceIds.includes(evidenceId);
}

export interface EvidenceBindingCheckOptions {
  requiredRefs?: string[];
  currentFingerprint?: string;
  allowReuse?: boolean;
}

/**
 * Design/implementation binding blockers for one evidence record (M1/M7): enforced requirements
 * only accept evidence bound to the current design revision + implementation input, or an explicit
 * lead-approved reuse record covering every required item`.
 */
export function evidenceBindingBlockers(
  state: RequirementState,
  ev: Pick<Evidence, "id" | "designRevision" | "designHash" | "implementationInputId">,
  options: EvidenceBindingCheckOptions = {},
): EvidenceBlocker[] {
  if (state.designConsistencyMode !== "enforced") return [];
  const blockers: EvidenceBlocker[] = [];
  const current = currentDesignRevision(state);
  const activeRevisionId = current.revision?.id;
  const requiredRefs = options.requiredRefs ?? [];
  if (!activeRevisionId) {
    if (state.type === "hotfix") {
      const expected = sha256(`hotfix:${state.description}`);
      if (ev.designHash && ev.designHash !== expected) {
        blockers.push(
          evidenceBlocker("ERR-EVID-040", `证据 ${ev.id} 的 designHash 与热修设计快照不一致。`),
        );
      }
    } else if (hasDesignArtifacts(state)) {
      blockers.push(
        evidenceBlocker("ERR-EVID-040", `证据 ${ev.id} 缺少设计版本绑定（当前无生效的设计版本 DR；请提交设计交付件）。`),
      );
    }
    // No design artifacts at all: legacy/manual states keep the fingerprint-only rules.
  } else if (ev.designRevision !== activeRevisionId) {
    const reuse = (state.evidenceReuse ?? []).find(
      (record) =>
        record.toDesignRevision === activeRevisionId &&
        reuseCovers(record, ev.id, requiredRefs) &&
        meaningfulBasis(record.basis),
    );
    if (!reuse) {
      blockers.push(
        evidenceBlocker(
          "ERR-EVID-040",
          `证据 ${ev.id} 属于旧设计版本（${ev.designRevision ?? "未绑定"}），当前为 ${activeRevisionId} 且无覆盖必需项的显式复用批准（REUSE）；请重新验证或在 CR 关闭时登记 evidenceReuse（覆盖：${requiredRefs.join("、") || "任意必需项"}）。`,
        ),
      );
    } else {
      // explicit reuse: the evidence still belongs to the old implementation round by design
      return blockers;
    }
  } else if (ev.designHash && current.revision && ev.designHash !== current.revision.designHash) {
    blockers.push(
      evidenceBlocker("ERR-EVID-040", `证据 ${ev.id} 的 designHash 与当前设计版本不一致。`),
    );
  }
  const activeInput = (state.implementationInputs ?? []).find(
    (item) => item.id === state.activeImplementationInput,
  );
  if (activeInput) {
    if (!ev.implementationInputId || ev.implementationInputId !== activeInput.id) {
      blockers.push(
        evidenceBlocker(
          "ERR-EVID-052",
          `证据 ${ev.id} 的实现输入（${ev.implementationInputId ?? "未绑定"}）不是当前开发轮次 ${activeInput.id}；旧轮次证据不得直接满足门禁。`,
        ),
      );
    }
  }
  return blockers;
}

/**
 * Validate `evidenceReuse` entries given on `req_change(close)` (lead-only) and build records.
 * Invalid entries fail with ERR-EVID-041; nothing is written on error.
 */
export function buildEvidenceReuseRecords(
  state: RequirementState,
  input: Array<{
    evidenceIds: string[];
    covers: Array<{ kind: EvidenceReuseRecord["covers"][number]["kind"]; ref: string }>;
    basis: string;
  }>,
  actor: string,
  options: { currentFingerprint?: string; crId?: string } = {},
): { records: EvidenceReuseRecord[]; errors: EvidenceBlocker[] } {
  const errors: EvidenceBlocker[] = [];
  const records: EvidenceReuseRecord[] = [];
  const current = currentDesignRevision(state);
  if (!current.revision) {
    errors.push(
      evidenceBlocker("ERR-EVID-041", "当前没有生效的设计版本（DR），无法登记证据复用；请先重新提交设计交付件。"),
    );
    return { records, errors };
  }
  let counter = (state.evidenceReuse ?? []).reduce((acc, item) => {
    const match = /^REUSE-(\d{3,})$/.exec(item.id);
    return match ? Math.max(acc, Number(match[1])) : acc;
  }, 0);
  const allowedKinds = ["evidence-kind", "TC", "NFR", "design-item", "slot"];
  for (const entry of input ?? []) {
    if (!Array.isArray(entry.evidenceIds) || entry.evidenceIds.length === 0) {
      errors.push(evidenceBlocker("ERR-EVID-041", "evidenceReuse 缺少 evidenceIds。"));
      continue;
    }
    if (!Array.isArray(entry.covers) || entry.covers.length === 0) {
      errors.push(evidenceBlocker("ERR-EVID-041", "evidenceReuse 缺少 covers（被复用的用途/TC/NFR/条目）。"));
      continue;
    }
    if (!meaningfulBasis(entry.basis)) {
      errors.push(evidenceBlocker("ERR-EVID-041", "evidenceReuse 缺少非占位的依据（basis）。"));
      continue;
    }
    let entryOk = true;
    for (const cover of entry.covers) {
      if (!allowedKinds.includes(cover.kind) || !String(cover.ref ?? "").trim()) {
        errors.push(evidenceBlocker("ERR-EVID-041", `evidenceReuse covers 非法：${JSON.stringify(cover)}。`));
        entryOk = false;
      }
    }
    for (const evidenceId of entry.evidenceIds) {
      const ev = (state.evidence ?? []).find((item) => item.id === evidenceId);
      if (!ev) {
        errors.push(evidenceBlocker("ERR-EVID-041", `evidenceReuse 引用了不存在的证据 ${evidenceId}。`));
        entryOk = false;
        continue;
      }
      if (ev.baseline) {
        errors.push(evidenceBlocker("ERR-EVID-041", `evidenceReuse 不能复用基线证据 ${evidenceId}。`));
        entryOk = false;
      }
      if (ev.exitCode !== 0) {
        errors.push(evidenceBlocker("ERR-EVID-041", `evidenceReuse 不能复用失败证据 ${evidenceId}（exit=${ev.exitCode}）。`));
        entryOk = false;
      }
      if (options.currentFingerprint && ev.fingerprint !== options.currentFingerprint) {
        errors.push(evidenceBlocker("ERR-EVID-041", `evidenceReuse 证据 ${evidenceId} 不是当前代码指纹，不能复用。`));
        entryOk = false;
      }
    }
    if (!entryOk) continue;
    counter += 1;
    records.push({
      id: `REUSE-${String(counter).padStart(3, "0")}`,
      evidenceIds: [...new Set(entry.evidenceIds)],
      ...(typeof entry.evidenceIds[0] === "string"
        ? {
            fromDesignRevision: (state.evidence ?? []).find((item) => item.id === entry.evidenceIds[0])
              ?.designRevision,
          }
        : {}),
      toDesignRevision: current.revision.id,
      covers: entry.covers.map((cover) => ({ kind: cover.kind, ref: String(cover.ref).trim() })),
      basis: entry.basis.trim(),
      recordedBy: actor,
      recordedAt: nowIso(),
      ...(options.crId ? { crId: options.crId } : {}),
    });
  }
  return { records, errors };
}

/** Development/implementation-input blockers (M7): active II exists, design unchanged. */
export function implementationInputBlockers(
  state: RequirementState,
  stages: string[],
): { blockers: string[]; warnings: string[] } {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const enforced = state.designConsistencyMode === "enforced";
  const active = (state.implementationInputs ?? []).find((item) => item.id === state.activeImplementationInput);
  if (!enforced) {
    if (!active && (state.implementationInputs ?? []).length === 0) {
      warnings.push("旧需求（legacy）未记录 implementationInput：沿用旧证据规则（仅代码指纹）。");
    }
    return { blockers, warnings };
  }
  const lastInput = [...(state.implementationInputs ?? [])].at(-1);
  if (active && active.closedAt) {
    blockers.push(
      `[ERR-EVID-052] 当前实现输入 ${active.id} 已关闭（${active.closeReason ?? "closed"}）；变更请求/新轮次需重新调用 req_dev_start 冻结新的实现输入。`,
    );
  } else if (!active && lastInput?.closedAt) {
    blockers.push(
      `[ERR-EVID-052] 实现输入 ${lastInput.id} 已关闭（${lastInput.closeReason ?? "closed"}）且无生效的新实现输入；请重新调用 req_dev_start 冻结新的实现输入。`,
    );
  } else if (!active) {
    warnings.push("尚未记录实现输入（implementationInput）：请调用 req_dev_start 冻结设计版本与实现输入。");
  }
  const current = currentDesignRevision(state);
  if (current.revision && !current.matches) {
    blockers.push(
      `[ERR-DES-052] 设计交付件已在磁盘上变化，与生效设计版本 ${current.revision.id} 的哈希不一致：请重新提交设计交付件（req_artifact/变更流程），不得手改设计。`,
    );
  }
  if (active && current.revision && active.designRevision !== current.revision.id) {
    blockers.push(
      `[ERR-EVID-052] 实现输入 ${active.id} 绑定的设计版本（${active.designRevision ?? "无"}）不是当前生效设计版本 ${current.revision.id}；请发起变更并重新 req_dev_start。`,
    );
  }
  if (!hasDesignArtifacts(state) && state.type !== "hotfix" && !current.revision) {
    return { blockers, warnings };
  }
  if (active && active.baseCommit && state.baseCommit && active.baseCommit !== state.baseCommit) {
    blockers.push(
      `[ERR-EVID-052] 实现输入 ${active.id} 的 baseCommit（${active.baseCommit}）与当前 base（${state.baseCommit}）不一致。`,
    );
  }
  if (
    ["development", "testing", "ga_analysis"].includes(state.stage) &&
    state.developmentStartedAt &&
    !active
  ) {
    blockers.push(
      `[ERR-EVID-052] 已开始开发但缺少实现输入（implementationInput）：请重新调用 req_dev_start 记录 ${stages.includes(state.stage) ? state.stage : ""} 入口。`,
    );
  }
  return { blockers, warnings };
}
