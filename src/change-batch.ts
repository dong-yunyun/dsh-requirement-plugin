/**
 * Unified change batches and rework fast lanes (TODO 26 / OPT-08).
 *
 * One batch model covers defect fixes, review/test rework and wording change requests. The defect
 * batch semantics follow F7: while an open defect batch has not completed its batch-level global
 * verification, new fixes join the same batch; only after the batch global completes does a new
 * fix open a new batch. Old states (no `changeBatches`) are synthesized read-only.
 */
import type { Defect, Finding, RequirementState, Role, Stage } from "./types.js";
import { codeFingerprint, changedFiles, head } from "./git.js";
import { sha256, stableStringify } from "./util.js";
import type { EffectivePolicy, PolicyProfile } from "./policy.js";

export type ChangeBatchKind = "defect" | "review-rework" | "test-rework" | "cr-wording";
export type ChangeBatchScope = "local" | "global";

export type ChangeBatchItemStatus =
  | "open"
  | "fixed"
  | "local-verified"
  | "globally-verified"
  | "closed"
  | "rejected";

export interface ChangeBatchItem {
  ref: string;
  kind: "defect" | "finding" | "observation" | "change-request" | "test-case";
  status: ChangeBatchItemStatus;
  addedAt: string;
  localVerifiedAt?: string;
  globalVerifiedAt?: string;
  suggestedScope?: ChangeBatchScope;
  affectedTests?: string[];
  suggestion?: string;
}

export interface ChangeBatch {
  id: string;
  kind: ChangeBatchKind;
  stage: Stage;
  scopeImpact: ChangeBatchScope;
  items: ChangeBatchItem[];
  openedAt: string;
  closedAt?: string;
  openedBy: string;
  baseFingerprint?: string;
  status?: "open" | "global-completed" | "closed";
  evidenceIds: string[];
  globalEvidenceIds?: string[];
  coveredDefectIds?: string[];
  globalCompletedAt?: string;
  globalFingerprint?: string;
  rounds: number;
}

export interface ChangeBatchView {
  batch: ChangeBatch;
  deltaFiles: string[];
  openItems: ChangeBatchItem[];
  closedItems: ChangeBatchItem[];
  requiredCommands: string[];
  requiredSections: string[];
}

export interface ChangeRequestGuard {
  fingerprint: string;
  sourceDiffHash: string;
  at: string;
}

export type ReworkLane = "targeted-only" | "scoped-reverify" | "full-rework";

export interface ReworkRequirement {
  lane: ReworkLane;
  verifyCommands: string[];
  reReview: "none" | "scoped-diff" | "full";
  artifactUpdates: string[];
  notes: string[];
}

/** Stage → batch kind for review rework (single mapping, no parallel logic). */
export function kindForStage(stage: Stage): ChangeBatchKind | undefined {
  if (stage === "code_review") return "review-rework";
  if (stage === "test_code_review") return "test-rework";
  return undefined;
}

function batchNumber(id: string): number {
  const match = /^BATCH-(\d+)$/.exec(id);
  return match ? Number(match[1]) : 0;
}

function nextBatchId(batches: ChangeBatch[]): string {
  const max = batches.reduce((value, batch) => Math.max(value, batchNumber(batch.id)), 0);
  return `BATCH-${String(max + 1).padStart(3, "0")}`;
}

function defectItemStatus(defect: Defect): ChangeBatchItemStatus {
  if (defect.status === "rejected") return "rejected";
  if (defect.batchGlobalVerifiedAt) return "globally-verified";
  if (defect.localVerifiedAt) return "local-verified";
  if (defect.status === "fixed") return "fixed";
  if (defect.status === "verified") return "closed";
  return "open";
}

function findingItemStatus(finding: Finding): ChangeBatchItemStatus {
  if (finding.status === "closed" || finding.status === "waived") return "closed";
  if (finding.status === "disputed") return "open";
  return "open";
}

/**
 * Batch list for the state. When `state.changeBatches` exists it is authoritative; legacy states
 * get a read-only synthesized list (never written back, never changes a gate).
 */
export function collectChangeBatches(state: RequirementState): ChangeBatch[] {
  if (Array.isArray(state.changeBatches)) return state.changeBatches;
  const batches: ChangeBatch[] = [];
  const defects = (state.defects ?? []).filter((defect) => defect.status !== "open" || defect.fixedAt);
  if (defects.length > 0) {
    const sorted = [...defects].sort((a, b) =>
      (a.fixedAt ?? a.raisedAt).localeCompare(b.fixedAt ?? b.raisedAt),
    );
    const scope: ChangeBatchScope = sorted.some(
      (defect) => (defect.impactScope ?? "global") === "global",
    )
      ? "global"
      : "local";
    const closedAt =
      sorted.every((defect) => defect.status === "verified" || defect.status === "rejected")
        ? sorted.map((defect) => defect.verifiedAt ?? defect.fixedAt ?? defect.raisedAt).sort().at(-1)
        : undefined;
    batches.push({
      id: "BATCH-001",
      kind: "defect",
      stage: state.stage,
      scopeImpact: scope,
      items: sorted.map((defect) => ({
        ref: defect.id,
        kind: "defect",
        status: defectItemStatus(defect),
        addedAt: defect.raisedAt,
        ...(defect.localVerifiedAt ? { localVerifiedAt: defect.localVerifiedAt } : {}),
        ...(defect.batchGlobalVerifiedAt ? { globalVerifiedAt: defect.batchGlobalVerifiedAt } : {}),
        ...(defect.impactScope ? { suggestedScope: defect.impactScope } : {}),
        ...(defect.affectedTests ? { affectedTests: defect.affectedTests } : {}),
      })),
      openedAt: sorted[0]?.raisedAt ?? state.createdAt,
      ...(closedAt ? { closedAt } : {}),
      openedBy: "legacy-synth",
      evidenceIds: (state.evidence ?? [])
        .filter((evidence) => evidence.defectId && sorted.some((defect) => defect.id === evidence.defectId))
        .map((evidence) => evidence.id),
      rounds: 0,
      status: closedAt ? "closed" : "open",
    });
  }
  for (const review of state.reviews ?? []) {
    const kind = kindForStage(review.stage);
    if (!kind) continue;
    const findings = review.findings ?? [];
    if (findings.length === 0) continue;
    batches.push({
      id: `BATCH-${String(batches.length + 1).padStart(3, "0")}`,
      kind,
      stage: review.stage,
      scopeImpact: "local",
      items: findings.map((finding) => ({
        ref: finding.id,
        kind: "finding" as const,
        status: findingItemStatus(finding),
        addedAt: finding.raisedAt,
      })),
      openedAt: findings.map((finding) => finding.raisedAt).sort()[0] ?? review.startedAt,
      openedBy: "legacy-synth",
      evidenceIds: [],
      rounds: review.round,
      status: findings.every((finding) => finding.status === "closed" || finding.status === "waived")
        ? "closed"
        : "open",
    });
  }
  for (const change of state.changes ?? []) {
    if (change.impact !== "wording") continue;
    batches.push({
      id: `BATCH-${String(batches.length + 1).padStart(3, "0")}`,
      kind: "cr-wording",
      stage: state.stage,
      scopeImpact: "local",
      items: [
        {
          ref: change.id,
          kind: "change-request",
          status: change.status === "closed" ? "closed" : "open",
          addedAt: change.openedAt,
        },
      ],
      openedAt: change.openedAt,
      closedAt: change.closedAt,
      openedBy: "legacy-synth",
      evidenceIds: [],
      rounds: 0,
      status: change.status === "closed" ? "closed" : "open",
    });
  }
  return batches;
}

function ensureBatches(state: RequirementState): ChangeBatch[] {
  if (!Array.isArray(state.changeBatches)) {
    state.changeBatches = collectChangeBatches(state).map((batch) => ({
      ...batch,
      items: batch.items.map((item) => ({ ...item })),
    }));
  }
  return state.changeBatches;
}

/**
 * The open defect batch that can still accept new fixes: kind=defect, not closed and its
 * batch-level global verification has not completed (F7 join decision, single entry point).
 */
export function joinableDefectBatch(
  state: RequirementState,
  stage: Stage,
): ChangeBatch | undefined {
  const batches = collectChangeBatches(state)
    .filter((batch) => batch.kind === "defect" && !batch.closedAt && !batch.globalCompletedAt)
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  return batches.find((batch) => batch.stage === stage) ?? batches[0];
}

/** Open (or join) a batch for `kind`; mutates `state.changeBatches` and returns the batch. */
export function openOrJoinBatch(
  state: RequirementState,
  kind: ChangeBatchKind,
  stage: Stage,
  items: ChangeBatchItem[],
  scope?: ChangeBatchScope,
  openedBy = "system",
): ChangeBatch {
  const batches = ensureBatches(state);
  if (kind === "defect") {
    const existing = batches
      .filter((batch) => batch.kind === "defect" && !batch.closedAt && !batch.globalCompletedAt)
      .sort((a, b) => b.openedAt.localeCompare(a.openedAt))[0];
    if (existing) {
      for (const item of items) {
        const current = existing.items.find((entry) => entry.ref === item.ref && entry.kind === item.kind);
        if (current) {
          Object.assign(current, {
            ...item,
            // A re-fix resets the item's verification state for the new round.
            status: item.status,
            localVerifiedAt: item.localVerifiedAt,
            globalVerifiedAt: undefined,
          });
        } else {
          existing.items.push(item);
        }
      }
      if (scope) {
        existing.scopeImpact =
          existing.scopeImpact === "global" || scope === "global" ? "global" : "local";
      }
      existing.status = "open";
      existing.rounds = (existing.rounds ?? 0) + (items.some((item) => item.status === "fixed") ? 1 : 0);
      return existing;
    }
  } else if (kind === "review-rework" || kind === "test-rework") {
    const open = batches.find(
      (batch) => batch.kind === kind && batch.stage === stage && !batch.closedAt,
    );
    if (open) {
      for (const item of items) open.items.push(item);
      open.status = "open";
      return open;
    }
  }
  const batch: ChangeBatch = {
    id: nextBatchId(batches),
    kind,
    stage,
    scopeImpact: scope ?? "local",
    items: [...items],
    openedAt: new Date().toISOString(),
    openedBy,
    ...(state.codeFingerprint ? { baseFingerprint: state.codeFingerprint } : {}),
    status: "open",
    evidenceIds: [],
    globalEvidenceIds: [],
    rounds: 0,
  };
  batches.push(batch);
  return batch;
}

/** Find the batch that owns a defect id (from batch items or defect.batchId). */
export function batchOfDefect(state: RequirementState, defectId: string): ChangeBatch | undefined {
  const defect = state.defects.find((entry) => entry.id === defectId);
  const batches = collectChangeBatches(state);
  if (defect?.batchId) {
    const byId = batches.find((batch) => batch.id === defect.batchId);
    if (byId) return byId;
  }
  return batches
    .filter((batch) => batch.kind === "defect")
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
    .find((batch) => batch.items.some((item) => item.ref === defectId));
}

/** Attach an evidence id to the batch that owns `defectId` (if any). */
export function recordDefectEvidence(state: RequirementState, defectId: string, evidenceId: string): void {
  const batch = batchOfDefect(state, defectId);
  if (!batch) return;
  batch.evidenceIds = [...new Set([...(batch.evidenceIds ?? []), evidenceId])];
}

function findBatchForWrite(state: RequirementState, batchId: string): ChangeBatch {
  const batches = collectChangeBatches(state);
  const found = batches.find((batch) => batch.id === batchId);
  if (!found) throw new Error(`[ERR-BATCH-001] 批次不存在：${batchId}`);
  if (!Array.isArray(state.changeBatches)) {
    // Persist the synthesized view before mutating (legacy compatibility).
    state.changeBatches = batches.map((batch) => ({ ...batch, items: batch.items.map((i) => ({ ...i })) }));
  }
  return state.changeBatches!.find((batch) => batch.id === batchId)!;
}

/**
 * Record batch-level global evidence (TODO 14/F7): the evidence must be passing, carry the final
 * fingerprint and cover the batch's current defect set (`evidence.coveredDefects`). Otherwise the
 * batch cannot be marked completed and `ERR-BATCH-001` is thrown.
 */
export function recordBatchGlobalEvidence(
  state: RequirementState,
  batchId: string,
  evidenceId: string,
  fingerprint: string,
): void {
  const batch = findBatchForWrite(state, batchId);
  if (batch.kind !== "defect") {
    throw new Error(`[ERR-BATCH-001] 只有 defect 批次可以记录批次全局证据（${batchId} 是 ${batch.kind}）。`);
  }
  const evidence = state.evidence.find((entry) => entry.id === evidenceId);
  if (!evidence) throw new Error(`[ERR-BATCH-001] 全局证据不存在：${evidenceId}`);
  if (evidence.exitCode !== 0) {
    throw new Error(`[ERR-BATCH-001] 全局证据 ${evidenceId} 未通过（exit=${evidence.exitCode}），不能标记批次全局完成。`);
  }
  if (!fingerprint || evidence.fingerprint !== fingerprint) {
    throw new Error(
      `[ERR-BATCH-001] 全局证据 ${evidenceId} 的指纹与最终代码指纹不一致，不能标记批次全局完成。`,
    );
  }
  const defectIds = batch.items
    .filter((item) => item.kind === "defect" && item.status !== "rejected")
    .map((item) => item.ref);
  const covered = evidence.coveredDefects ?? [];
  const missing = defectIds.filter((id) => !covered.includes(id));
  if (missing.length > 0) {
    throw new Error(
      `[ERR-BATCH-001] 全局证据 ${evidenceId} 覆盖的缺陷集合不含批次内缺陷：${missing.join("、")}；需按最终缺陷集合重跑全局验证。`,
    );
  }
  const at = new Date().toISOString();
  evidence.batchId = batchId;
  batch.globalEvidenceIds = [...new Set([...(batch.globalEvidenceIds ?? []), evidenceId])];
  batch.coveredDefectIds = [...defectIds];
  batch.globalCompletedAt = at;
  batch.globalFingerprint = fingerprint;
  batch.status = "global-completed";
  for (const item of batch.items) {
    if (item.kind !== "defect") continue;
    if (item.status === "rejected" || item.status === "closed") continue;
    item.status = "globally-verified";
    item.globalVerifiedAt = at;
    const defect = state.defects.find((entry) => entry.id === item.ref);
    if (defect && defect.status !== "rejected") {
      defect.batchGlobalVerifiedAt = at;
      defect.batchId = batchId;
    }
  }
  closeBatchIfDone(state, batch);
  syncBatchEvidenceIds(state, batchId);
}

function syncBatchEvidenceIds(state: RequirementState, batchId: string): void {
  const batch = state.changeBatches?.find((entry) => entry.id === batchId);
  if (!batch) return;
  const defectRefs = new Set(batch.items.filter((item) => item.kind === "defect").map((item) => item.ref));
  const ids = new Set(batch.evidenceIds ?? []);
  for (const evidence of state.evidence) {
    if (!evidence.baseline && evidence.defectId && defectRefs.has(evidence.defectId)) {
      ids.add(evidence.id);
    }
  }
  batch.evidenceIds = [...ids];
}

/** Batch global status relative to the current fingerprint. */
export function batchGlobalState(
  batch: ChangeBatch,
  currentFingerprint: string,
): "pending" | "local-only" | "global-completed" | "stale-fingerprint" {
  if (!batch.globalEvidenceIds?.length && !batch.globalCompletedAt) {
    return batch.items.some((item) => item.status === "local-verified" || item.localVerifiedAt)
      ? "local-only"
      : "pending";
  }
  if (!currentFingerprint || !batch.globalFingerprint || batch.globalFingerprint !== currentFingerprint) {
    return "stale-fingerprint";
  }
  if (batch.globalCompletedAt) return "global-completed";
  return "stale-fingerprint";
}

/** Close the batch when every item is globally-verified/closed/rejected and the batch global completed. */
export function closeBatchIfDone(state: RequirementState, batch: ChangeBatch): boolean {
  if (batch.closedAt) return true;
  if (!batch.globalCompletedAt) return false;
  const open = batch.items.filter(
    (item) =>
      !["globally-verified", "closed", "rejected"].includes(item.status) &&
      // Non-defect batches have no global evidence and are not closed here.
      batch.kind === "defect",
  );
  if (open.length > 0) return false;
  const at = new Date().toISOString();
  batch.closedAt = at;
  batch.status = "closed";
  return true;
}

/** Close rework batches when all their items are closed/rejected (no global evidence needed). */
export function closeReworkBatchIfDone(batch: ChangeBatch): boolean {
  if (batch.kind === "defect" || batch.closedAt) return Boolean(batch.closedAt);
  if (batch.items.every((item) => item.status === "closed" || item.status === "rejected")) {
    batch.closedAt = new Date().toISOString();
    batch.status = "closed";
    return true;
  }
  return false;
}

function computeSourceDiffHashInternal(state: RequirementState, fingerprint: string): string {
  try {
    const base = state.baseCommit;
    const files = base ? changedFiles(state.codeDir, base) : [];
    let headValue = "";
    try {
      headValue = head(state.codeDir);
    } catch {
      headValue = "";
    }
    return sha256(stableStringify({ fingerprint, files: [...files].sort(), head: headValue }));
  } catch {
    return `unavailable:${fingerprint}`;
  }
}

/** Capture the source guard for a wording CR (called when the CR opens). */
export function captureChangeRequestGuard(state: RequirementState): ChangeRequestGuard {
  let fingerprint = "";
  try {
    fingerprint = codeFingerprint(state.codeDir, state.baseCommit);
  } catch {
    fingerprint = "unavailable";
  }
  return {
    fingerprint,
    sourceDiffHash: computeSourceDiffHashInternal(state, fingerprint),
    at: new Date().toISOString(),
  };
}

/**
 * F10 guard: a wording CR only keeps the fast lane while both the code fingerprint and the
 * source diff hash are unchanged since it opened. Any change upgrades it to `scope` (full-rework).
 */
export function classifyChangeRequestImpact(
  state: RequirementState,
  cr: { id: string; impact: "scope" | "wording"; guard?: ChangeRequestGuard },
): { impact: "scope" | "wording"; upgraded: boolean; changed: string[] } {
  if (cr.impact !== "wording" || !cr.guard) {
    return { impact: cr.impact, upgraded: false, changed: [] };
  }
  let fingerprint = "";
  try {
    fingerprint = codeFingerprint(state.codeDir, state.baseCommit);
  } catch {
    fingerprint = "unavailable";
  }
  const sourceDiffHash = computeSourceDiffHashInternal(state, fingerprint);
  const changed: string[] = [];
  if (cr.guard.fingerprint !== fingerprint) changed.push("codeFingerprint");
  if (cr.guard.sourceDiffHash !== sourceDiffHash) changed.push("sourceDiffHash");
  if (changed.length > 0) return { impact: "scope", upgraded: true, changed };
  return { impact: "wording", upgraded: false, changed };
}

function itemSeverity(state: RequirementState, item: ChangeBatchItem): "blocker" | "major" | "minor" | undefined {
  if (item.kind === "defect") {
    return state.defects.find((defect) => defect.id === item.ref)?.severity;
  }
  if (item.kind === "finding") {
    for (const review of state.reviews ?? []) {
      const finding = review.findings.find((entry) => entry.id === item.ref);
      if (finding) return finding.severity;
    }
  }
  return undefined;
}

function defectForItem(state: RequirementState, item: ChangeBatchItem): Defect | undefined {
  return item.kind === "defect" ? state.defects.find((defect) => defect.id === item.ref) : undefined;
}

const EXECUTION_PATH_HINT = /(执行路径|关键路径|热路径|性能|吞吐|延迟|内存|CPU|资源敏感)/;

/** Execution-path impact wording check that respects explicit negation (不涉及执行路径 etc.). */
export function executionPathHitText(analysis: string | undefined): boolean {
  if (!analysis) return false;
  const cleaned = analysis.replace(
    /不(?:会|涉及|影响|触及|命中|改)?(?:执行路径|关键路径|热路径|性能|吞吐|延迟|内存|CPU|资源敏感)/g,
    "",
  );
  return EXECUTION_PATH_HINT.test(cleaned);
}

export function executionPathHitFor(defect: Pick<Defect, "touchesExecutionPath" | "executionPathConfirmed" | "affectedNfrIds" | "impactAnalysis"> | undefined): boolean {
  if (!defect) return false;
  if (defect.touchesExecutionPath === true) return true;
  if (defect.executionPathConfirmed === false) return false;
  if ((defect.affectedNfrIds ?? []).length > 0) return true;
  return executionPathHitText(defect.impactAnalysis);
}

function executionPathHit(defect: Defect | undefined): boolean {
  if (!defect) return false;
  if (defect.touchesExecutionPath === true) return true;
  if (defect.executionPathConfirmed === false) return false;
  if ((defect.affectedNfrIds ?? []).length > 0) return true;
  return executionPathHitText(defect.impactAnalysis);
}

function requiresNfrFromDefect(state: RequirementState, defect: Defect | undefined): boolean {
  if (!defect) return false;
  if (defect.touchesExecutionPath === true) return true;
  if (defect.executionPathConfirmed === false) return false;
  if ((defect.affectedNfrIds ?? []).length > 0) return true;
  if (defect.impactAnalysis && EXECUTION_PATH_HINT.test(defect.impactAnalysis)) return true;
  if (defect.executionPathConfirmedBy && defect.executionPathConfirmed === true) return true;
  // Unknown / not proven local: conservatively require NFR evidence (F6).
  return (defect.impactScope ?? "global") === "global" || !defect.impactAnalysis;
}

function requiresSmokeFromDefect(state: RequirementState, defect: Defect | undefined): boolean {
  if (!defect) return false;
  const files = defect.changedFiles ?? [];
  if (files.some((file) => /\.(html?|css|jsx|tsx|vue|svelte)$/i.test(file) || /(^|\/)(public|static|assets|web|frontend|client|ui|www)\//.test(file))) {
    return true;
  }
  // Backend change hitting a contract consumed by the page (API/service template/data frame).
  if (files.some((file) => /(^|\/)(api|route|router|controller|server|template|view|page|render|handler)(\/|\.|-)/i.test(file))) {
    return true;
  }
  return false;
}

/**
 * Rework fast-lane matrix (single decision function, OPT-08/Opt-10). `policy` defaults to strict.
 */
export function reworkRequirement(
  state: RequirementState,
  kind: ChangeBatchKind,
  items: ChangeBatchItem[],
  policy?: EffectivePolicy | PolicyProfile,
): ReworkRequirement {
  const defectPolicy: PolicyProfile =
    typeof policy === "string" ? policy : policy?.defectPolicy ?? "strict";
  const notes: string[] = [];
  let lane: ReworkLane = "targeted-only";
  const verify = new Set<string>();
  let reReview: ReworkRequirement["reReview"] = "none";
  const artifactUpdates = new Set<string>();
  const escalate = (next: ReworkLane) => {
    const rank = { "targeted-only": 0, "scoped-reverify": 1, "full-rework": 2 } as const;
    if (rank[next] > rank[lane]) lane = next;
  };
  const escalateReview = (next: ReworkRequirement["reReview"]) => {
    const rank = { none: 0, "scoped-diff": 1, full: 2 } as const;
    if (rank[next] > rank[reReview]) reReview = next;
  };

  if (kind === "cr-wording") {
    const cr = items
      .map((item) => state.changes.find((change) => change.id === item.ref))
      .find(Boolean);
    if (!cr) {
      notes.push("未找到对应变更请求；按完整流程处理。");
      return {
        lane: "full-rework",
        verifyCommands: ["build", "unit", "functional"],
        reReview: "full",
        artifactUpdates: state.mode === "simple" ? ["simple-design"] : ["clarification"],
        notes,
      };
    }
    const classified = classifyChangeRequestImpact(state, cr);
    if (cr.impact === "wording" && !classified.upgraded) {
      artifactUpdates.add(state.mode === "simple" ? "simple-design" : "clarification");
      reReview = "scoped-diff";
      notes.push("措辞 CR（代码指纹与源码 diff 未变化）：不要求代码验证，仍走现有 CR 关闭评审路径。");
      return {
        lane: "targeted-only",
        verifyCommands: [],
        reReview,
        artifactUpdates: [...artifactUpdates],
        notes,
      };
    }
    notes.push("措辞 CR 夹带源码改动或显式 scope：自动升级为 scope/full-rework（change.impact-upgraded）。");
    return {
      lane: "full-rework",
      verifyCommands: ["build", "unit", "functional"],
      reReview: "full",
      artifactUpdates: [...new Set([state.mode === "simple" ? "simple-design" : "clarification", "dev-report"])],
      notes,
    };
  }

  if (kind === "review-rework" || kind === "test-rework") {
    if (kind === "review-rework") {
      verifyCommandsPush(verify, ["build", "unit", "functional"]);
      artifactUpdates.add("dev-report");
      notes.push("代码评审返工：作者重跑 build/unit/functional 并重提 dev-report；评审人按 scoped-diff 重取材料（含返工增量）。");
    } else {
      verifyCommandsPush(verify, ["targeted", "functional"]);
      artifactUpdates.add("test-plan");
      artifactUpdates.add("test-report");
      notes.push("测试代码评审返工：测试重跑受影响测试（targeted/全量），更新 test-plan 与 test-report；按 scoped-diff 重审。");
    }
    return {
      lane: "scoped-reverify",
      verifyCommands: [...verify],
      reReview: "scoped-diff",
      artifactUpdates: [...artifactUpdates],
      notes,
    };
  }

  // kind === "defect"
  artifactUpdates.add("test-report");
  let anyBlocker = false;
  let anyGlobal = false;
  let anyLocal = false;
  for (const item of items) {
    const defect = defectForItem(state, item);
    const severity = itemSeverity(state, item);
    const scope = defect?.impactScope ?? "global";
    if (severity === "blocker") {
      anyBlocker = true;
      notes.push(`缺陷 ${item.ref} 为 blocker：保留严格全套验证并强制 scoped-diff 重审，不能走轻量通道。`);
    }
    if (scope === "global" || !defect) {
      anyGlobal = true;
    } else {
      anyLocal = true;
    }
    if (scope === "local" && defect) {
      verifyCommandsPush(verify, ["targeted", "functional"]);
    } else {
      verifyCommandsPush(verify, ["functional"]);
    }
    if (requiresNfrFromDefect(state, defect) || executionPathHit(defect)) {
      verifyCommandsPush(verify, ["nfr"]);
      notes.push(`缺陷 ${item.ref} 触及/无法排除执行路径：需当前指纹下通过的 nfr 证据（独立角色确认缺失时默认需要）。`);
    }
    if (requiresSmokeFromDefect(state, defect)) {
      verifyCommandsPush(verify, ["smoke"]);
      notes.push(`缺陷 ${item.ref} 的修复 diff 触及前端/页面消费契约：触发 smoke。`);
    }
  }
  if (anyBlocker) {
    escalate("full-rework");
    escalateReview("full");
    verifyCommandsPush(verify, ["build", "unit"]);
    notes.push("含 blocker：按严格全套检查（build/unit/functional/targeted + 必要时 nfr/smoke）。");
  } else if (anyGlobal) {
    escalate("scoped-reverify");
    escalateReview("scoped-diff");
    notes.push("含全局/共享契约/状态机/构建配置或无法证明局部的影响面：targeted（若声明）+ 批次全局一次，必要时对修复 diff 做 scoped-diff 重审。");
  }
  if (!anyGlobal && !anyBlocker) {
    notes.push("局部缺陷：复现用例 + 受影响测试 targeted；不要求每缺陷全局/NFR/smoke/重审。");
  }
  if (defectPolicy === "balanced" && anyLocal) {
    notes.push("策略 balanced：批次内全部局部 targeted 通过后执行一次批次全局验证。");
  } else if (defectPolicy === "light") {
    notes.push("策略 light：批次全局证据在 testing 出口要求一次。");
  } else if (defectPolicy === "strict") {
    notes.push("策略 strict（默认）：保持每缺陷局部 targeted 后一次全局验证的旧行为。");
  }
  return {
    lane,
    verifyCommands: [...verify],
    reReview,
    artifactUpdates: [...artifactUpdates],
    notes,
  };
}

function verifyCommandsPush(set: Set<string>, commands: string[]): void {
  for (const command of commands) set.add(command);
}

/** Batch view for brief/status/report (delta files, open items, required commands/sections). */
export function batchView(
  state: RequirementState,
  batchId: string,
  role: Role,
  policy?: EffectivePolicy | PolicyProfile,
): ChangeBatchView | undefined {
  const batch = collectChangeBatches(state).find((entry) => entry.id === batchId);
  if (!batch) return undefined;
  let deltaFiles: string[] = [];
  try {
    if (state.baseCommit) {
      deltaFiles = changedFiles(state.codeDir, state.baseCommit);
    }
  } catch {
    deltaFiles = [];
  }
  const openItems = batch.items.filter((item) => !["globally-verified", "closed", "rejected"].includes(item.status));
  const closedItems = batch.items.filter((item) => ["globally-verified", "closed", "rejected"].includes(item.status));
  const requirement = reworkRequirement(state, batch.kind, batch.items, policy);
  return {
    batch,
    deltaFiles,
    openItems,
    closedItems,
    requiredCommands: requirement.verifyCommands,
    requiredSections: requirement.artifactUpdates,
  };
}

/**
 * Testing/GA exit blockers: every open/verified defect batch recorded in `state.changeBatches`
 * needs a passing batch-level global evidence for the current fingerprint covering all of its
 * defect refs (TODO 14/59 matrix integration). Legacy states without `changeBatches` skip this.
 */
export function batchGlobalEvidenceBlockers(
  state: RequirementState,
  currentFingerprint: string,
): string[] {
  if (!Array.isArray(state.changeBatches)) return [];
  const blockers: string[] = [];
  for (const batch of state.changeBatches) {
    if (batch.kind !== "defect") continue;
    const defectIds = batch.items
      .filter((item) => item.kind === "defect")
      .map((item) => item.ref)
      .filter((ref) => state.defects.find((defect) => defect.id === ref)?.status !== "rejected");
    if (defectIds.length === 0) continue;
    if (batch.closedAt && batch.globalFingerprint === currentFingerprint) continue;
    const qualifying = state.evidence.filter(
      (evidence) =>
        !evidence.baseline &&
        evidence.exitCode === 0 &&
        (evidence.kind === "functional" ||
          evidence.kind === "test" ||
          evidence.scope === "global") &&
        evidence.fingerprint === currentFingerprint &&
        defectIds.every((id) => (evidence.coveredDefects ?? []).includes(id)),
    );
    if (qualifying.length > 0) continue;
    const stale = batch.globalEvidenceIds?.length
      ? "（已有批次全局证据但指纹/覆盖集合已失效，需按最终缺陷集合与当前指纹重跑一次）"
      : "";
    blockers.push(
      `[ERR-BATCH-001] 缺陷批次 ${batch.id} 缺少当前代码指纹下通过且覆盖缺陷 ${defectIds.join("、")} 的批次全局验证证据${stale}；请执行一次 req_verify(names=["functional"]) 完成批次全局验证。`,
    );
  }
  return blockers;
}

/** Markdown snippet appended to `req_brief(role, batchId)` (only when batchId is explicit). */
export function renderBatchBrief(state: RequirementState, batchId: string, role: Role): string {
  const view = batchView(state, batchId, role);
  if (!view) return `## 本轮变更批次\n- 批次不存在：${batchId}`;
  const { batch } = view;
  const lines = [
    `## 本轮变更批次（${batch.id}，${batch.kind}，${batch.scopeImpact}）`,
    `- 未闭环：${view.openItems.length ? view.openItems.map((item) => `${item.ref}（${item.status}）`).join("、") : "无"}`,
    `- 本轮 delta 文件：${view.deltaFiles.length ? view.deltaFiles.slice(0, 20).join("、") : "（无/未知）"}`,
    `- 必需命令：${view.requiredCommands.length ? view.requiredCommands.map((name) => `req_verify(names=["${name}"])`).join("；") : "无（措辞 CR 免代码验证）"}`,
    `- 需要更新：${view.requiredSections.length ? view.requiredSections.join("、") : "无"}`,
  ];
  if (batch.evidenceIds?.length) lines.push(`- 证据：${batch.evidenceIds.join("、")}`);
  if (batch.globalCompletedAt) lines.push(`- 批次全局完成：${batch.globalCompletedAt}（指纹 ${batch.globalFingerprint?.slice(0, 10)}）`);
  return lines.join("\n");
}
