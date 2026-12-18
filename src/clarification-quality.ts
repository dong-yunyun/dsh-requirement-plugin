/**
 * Clarification quality metrics (K10 / TODO 77). Metrics only — never a new hard gate; the status
 * and brief surface them, and a "zero questions but concentrated downstream structural findings"
 * hint suggests reviewing clarification quality.
 */
import type { RequirementState } from "./types.js";

export interface ClarificationQualityMetrics {
  openSemanticQuestions: number;
  unincorporatedAnswers: number;
  postFreezeChanges: number;
  downstreamStructuralFindings: number;
  clarificationRounds: number;
  reviewHint?: string;
}

const STRUCTURAL_CATEGORIES = new Set(["ambiguity", "completeness", "feasibility"]);

export function computeClarificationQuality(state: RequirementState): ClarificationQualityMetrics {
  const openSemanticQuestions =
    (state.questions ?? []).filter(
      (question) => question.blocking && question.status === "open",
    ).length +
    (state.scope.pendingQuestionChanges ?? []).filter((questionId) => {
      const question = state.questions.find((item) => item.id === questionId);
      return question && !question.disposition;
    }).length;

  let unincorporatedAnswers = 0;
  for (const question of state.questions ?? []) {
    if (question.status !== "answered") continue;
    if (!question.disposition) {
      unincorporatedAnswers += 1;
      continue;
    }
    if (question.disposition === "incorporated") {
      const refs = question.dispositionRefs ?? [];
      if (refs.length === 0) unincorporatedAnswers += 1;
    }
  }

  const questionsRevision = state.questionsRevision ?? 0;
  const scopeRevision = state.scope.questionsRevision ?? 0;
  const postFreezeChanges =
    (state.scope.frozen && questionsRevision !== scopeRevision ? 1 : 0) +
    (state.scope.pendingQuestionChanges?.length ?? 0) +
    (state.changes?.length ?? 0);

  const downstreamStructuralFindings = (state.reviews ?? [])
    .filter((review) => review.stage !== "clarification_review" && review.stage !== "simple_review")
    .flatMap((review) => review.findings ?? [])
    .filter((finding) => STRUCTURAL_CATEGORIES.has(finding.category)).length;

  const clarificationRounds = (state.reviews ?? [])
    .filter((review) => review.stage === "clarification_review" || review.stage === "simple_review")
    .reduce((max, review) => Math.max(max, Number(review.round) || 0), 0);

  const reviewHint =
    openSemanticQuestions === 0 && downstreamStructuralFindings >= 2
      ? "质量复查提示：澄清阶段零未决提问，但后续结构类 finding 集中（≥2），建议复核澄清质量/调度 clarifier。"
      : undefined;

  return {
    openSemanticQuestions,
    unincorporatedAnswers,
    postFreezeChanges,
    downstreamStructuralFindings,
    clarificationRounds,
    ...(reviewHint ? { reviewHint } : {}),
  };
}

export function clarificationQualityLines(state: RequirementState): string[] {
  const metrics = computeClarificationQuality(state);
  return [
    `- 澄清质量度量：未决语义问题=${metrics.openSemanticQuestions}，答案未接入=${metrics.unincorporatedAnswers}，冻结后变更=${metrics.postFreezeChanges}，后续结构 finding=${metrics.downstreamStructuralFindings}，澄清评审轮次=${metrics.clarificationRounds}`,
    ...(metrics.reviewHint ? [`- ${metrics.reviewHint}`] : []),
  ];
}
