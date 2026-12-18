/**
 * GA analysis attempts, fallback evidence and empty-submission basis (J5/J11 / TODO 68).
 *
 * `failed_recorded` cannot be produced from a bare lead self-report: it must bind a real analyst
 * attempt or a completed analyst material delivery plus a concrete error detail. An empty
 * submission needs a rationale and the material digest it judged, so "no improvements" is
 * distinguishable from "analysis did not happen".
 */
import type { GaAnalysisAttempt, RequirementState } from "./types.js";
import { nowIso } from "./util.js";

export class GaAnalysisError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "GaAnalysisError";
  }
}

const FAILURE_KINDS = new Set([
  "analyst-unavailable",
  "analyst-failed",
  "timeout",
  "validation-failed",
  "other",
]);

const PLACEHOLDER = /^(无|暂无|待补充|待定|失败|错误|tbd|todo|n\/?a|none|-|—|…)$/i;

export function analystDelivery(state: RequirementState) {
  return (state.reviewInputs ?? []).find(
    (record) => record.stage === "ga_analysis" && record.reviewer === "req-improvement-analyst",
  );
}

export function analystMaterialComplete(state: RequirementState): boolean {
  const record = analystDelivery(state);
  if (!record || record.totalParts <= 0) return false;
  return Array.from({ length: record.totalParts }, (_, index) => index).every((index) =>
    record.partsRead.includes(index),
  );
}

export function recordGaAnalysisAttempt(state: RequirementState, attempt: Partial<GaAnalysisAttempt> & {
  source: GaAnalysisAttempt["source"];
  outcome: GaAnalysisAttempt["outcome"];
  by: string;
}): GaAnalysisAttempt {
  const history = state.gaAnalysisAttempts ?? [];
  state.gaAnalysisAttempts = history;
  const nextAttempt = Math.max(
    history.reduce((max, entry) => Math.max(max, Number(entry.attempt) || 0), 0),
    Number(state.gaAnalysis?.attempts) || 0,
  ) + 1;
  const entry: GaAnalysisAttempt = {
    attempt: nextAttempt,
    at: attempt.at ?? nowIso(),
    by: attempt.by,
    source: attempt.source,
    outcome: attempt.outcome,
    ...(attempt.error ? { error: attempt.error } : {}),
    ...(attempt.materialDigest ? { materialDigest: attempt.materialDigest } : {}),
    ...(attempt.materialVersion ? { materialVersion: attempt.materialVersion } : {}),
  };
  history.push(entry);
  state.gaAnalysis = {
    ...state.gaAnalysis,
    attempts: Math.max(nextAttempt, history.length),
  };
  return entry;
}

export interface FailRecordInput {
  failureKind?: string;
  errorDetail?: string;
  attemptedAt?: string;
  confirmationId?: string;
}

export function validateFailRecord(
  state: RequirementState,
  input: FailRecordInput,
): { failureKind: NonNullable<RequirementState["gaAnalysis"]["failure"]>["kind"]; errorDetail: string; attemptedAt?: string } {
  const failureKind = input.failureKind ?? "";
  if (!FAILURE_KINDS.has(failureKind)) {
    throw new GaAnalysisError(
      "ERR-GA-001",
      `[ERR-GA-001] failed_recorded 需要合法 failureKind（${[...FAILURE_KINDS].join("/")}）；当前：${failureKind || "(空)"}。`,
    );
  }
  const errorDetail = String(input.errorDetail ?? "").trim();
  if (errorDetail.length < 10 || PLACEHOLDER.test(errorDetail)) {
    throw new GaAnalysisError(
      "ERR-GA-001",
      "[ERR-GA-001] failed_recorded 需要具体错误详情 errorDetail（≥10 字符、非占位、已脱敏），不能仅凭主控自述。",
    );
  }
  const attempts = state.gaAnalysisAttempts ?? [];
  const analystAttempts = attempts.filter(
    (entry) => entry.source === "analyst" || entry.by === "req-improvement-analyst",
  );
  if (analystAttempts.length > 0) {
    return {
      failureKind: failureKind as NonNullable<RequirementState["gaAnalysis"]["failure"]>["kind"],
      errorDetail,
      attemptedAt: input.attemptedAt,
    };
  }
  // No recorded analyst attempt: the analyst must at least have read the complete material while
  // the lead records a concrete attempt timestamp + error detail.
  if (!analystMaterialComplete(state)) {
    throw new GaAnalysisError(
      "ERR-GA-001",
      "[ERR-GA-001] failed_recorded 缺少真实 analyst 尝试记录：未记录 analyst 失败尝试，且 analyst 也未完整读取 GA 分析材料；lead 不能无尝试证据 self-fail。",
    );
  }
  if (!String(input.attemptedAt ?? "").trim()) {
    throw new GaAnalysisError(
      "ERR-GA-001",
      "[ERR-GA-001] failed_recorded 缺少真实 analyst 尝试记录：需提供 attemptedAt（analyst 尝试时间）与 errorDetail，或先记录 analyst 失败尝试。",
    );
  }
  return {
    failureKind: failureKind as NonNullable<RequirementState["gaAnalysis"]["failure"]>["kind"],
    errorDetail,
    attemptedAt: input.attemptedAt,
  };
}

export interface EmptySubmissionInput {
  rationale?: string;
  materialDigest?: string;
}

export function validateEmptySubmission(
  state: RequirementState,
  input: EmptySubmissionInput,
): { rationale: string; materialDigest: string; materialVersion?: string; questionsScreened?: number } {
  const rationale = String(input.rationale ?? "").trim();
  if (rationale.length < 10 || PLACEHOLDER.test(rationale)) {
    throw new GaAnalysisError(
      "ERR-GA-002",
      "[ERR-GA-002] 空列表提交（completed 无改进项）必须提供 rationale（≥10 字符判断依据），并绑定素材摘要 hash。",
    );
  }
  const delivery = analystDelivery(state);
  const digest = delivery?.digest;
  if (!delivery || !digest) {
    throw new GaAnalysisError(
      "ERR-GA-002",
      "[ERR-GA-002] 空列表提交缺少已投递材料的摘要（必须先通过 req_review_input 取完 GA 分析材料）。",
    );
  }
  if (input.materialDigest && input.materialDigest !== digest) {
    throw new GaAnalysisError(
      "ERR-GA-002",
      "[ERR-GA-002] 空列表提交的素材摘要 materialDigest 与投递记录不一致：材料可能已变化，请重新取材料。",
    );
  }
  return {
    rationale,
    materialDigest: digest,
    ...(delivery.materialVersion ? { materialVersion: delivery.materialVersion } : {}),
    questionsScreened: state.questions.length,
  };
}

/** Render the `GA 通用改进分析` section included in the GA document. */
export function renderGaAnalysisSection(state: RequirementState): string {
  const analysis = state.gaAnalysis;
  const attempts = state.gaAnalysisAttempts ?? [];
  const lines = [
    "## GA 通用改进分析",
    "",
    `- 状态：${analysis.status}${analysis.status === "failed_recorded" ? "（分析未完成，已记录失败）" : analysis.status === "completed" ? "（已完成）" : ""}`,
    `- 尝试次数：${analysis.attempts}（尝试记录 ${attempts.length} 条）`,
    `- 提交时间：${analysis.submittedAt ?? "(无)"}`,
  ];
  if (analysis.failure) {
    lines.push(
      `- 失败类型：${analysis.failure.kind}`,
      `- 错误详情：${analysis.failure.error}`,
      `- 失败记录：by=${analysis.failure.recordedBy} at=${analysis.failure.at}`,
      "- 残余风险：failed_recorded 时分析未完成，通用改进项可能遗漏；不将 fallback 视为等价完成。",
    );
  }
  if (analysis.noFindingsBasis) {
    lines.push(
      `- 无改进项判断依据：${analysis.noFindingsBasis.rationale}`,
      `- 素材摘要 sha256：${analysis.noFindingsBasis.materialDigest}${analysis.noFindingsBasis.materialVersion ? `（版本 ${analysis.noFindingsBasis.materialVersion}）` : ""}`,
    );
  } else if (analysis.materialDigest) {
    lines.push(`- 素材摘要 sha256：${analysis.materialDigest}`);
  }
  lines.push(
    `- 改进项：${analysis.itemIds.length ? analysis.itemIds.join("、") : analysis.status === "failed_recorded" ? "无（分析未完成 failed_recorded）" : "无"}`,
    `- fallback 待入正式索引：${analysis.fallbackPending ? `是（${(analysis.fallbackItemIds ?? []).join("、") || "pending"}；尚未入正式索引）` : "否"}`,
  );
  const residual = highRiskResidualRiskLines(state);
  if (residual.length > 0) {
    lines.push("### 未独立验证的高风险接受项（残余风险）", ...residual);
  }
  return lines.join("\n");
}

function highRiskResidualRiskLines(state: RequirementState): string[] {
  const lines: string[] = [];
  for (const escalation of state.escalations ?? []) {
    if (escalation.status !== "resolved") continue;
    const items = escalation.acceptedItems ?? [];
    const trust = escalation.confirmationTrust ?? "none";
    const highRisk = items.filter((item) =>
      /^(policy:|smoke:browser|scope:|file:|risk:|defect:|hotfix:)/.test(String(item).trim()),
    );
    if (highRisk.length === 0) continue;
    if (trust === "host-ui-answered") continue;
    lines.push(
      `- ${escalation.id}：${highRisk.join("、")}；来源=${escalation.confirmationSource ?? "lead-recorded"}；信任档位=${trust === "lead-attested" ? "主控代录、非独立真人证明" : "未记录强确认"}（并非独立真人证明）`,
    );
  }
  if (state.scope.frozen && state.scope.confirmationTrust && state.scope.confirmationTrust !== "host-ui-answered") {
    lines.push(
      `- 范围确认（${state.id}）：信任档位=主控代录、非独立真人证明；confirmationId=${state.scope.confirmationId ?? "(无)"}`,
    );
  }
  return lines;
}

/** Validate the persisted GA analysis record against the GA document contract (ERR-GA-004). */
export function validateGaAnalysisRecord(state: RequirementState): string[] {
  const blockers: string[] = [];
  const analysis = state.gaAnalysis;
  if (analysis.status !== "completed" && analysis.status !== "failed_recorded") {
    blockers.push("[ERR-GA-004] GA 分析尚未完成（status=pending）；GA 文档必须显式记录 completed/failed_recorded。");
    return blockers;
  }
  if (analysis.status === "completed") {
    if (!analysis.materialDigest) {
      blockers.push("[ERR-GA-004] GA 分析 completed 缺少素材摘要 materialDigest。");
    }
    if (analysis.itemIds.length === 0 && !analysis.noFindingsBasis?.rationale) {
      blockers.push("[ERR-GA-004] GA 分析 completed 但无改进项，缺少 noFindingsBasis.rationale。");
    }
    if (analysis.failure) {
      blockers.push("[ERR-GA-004] GA 分析状态为 completed 却记录了 failure，状态字段矛盾。");
    }
  }
  if (analysis.status === "failed_recorded") {
    if (!analysis.failure?.error || !analysis.failure?.kind) {
      blockers.push("[ERR-GA-004] GA 分析 failed_recorded 缺少 failure.error/failure.kind。");
    }
    if (!(state.gaAnalysisAttempts ?? []).some((entry) => entry.outcome === "failed")) {
      blockers.push("[ERR-GA-004] GA 分析 failed_recorded 缺少对应的失败尝试记录（attempts）。");
    }
  }
  return blockers;
}
