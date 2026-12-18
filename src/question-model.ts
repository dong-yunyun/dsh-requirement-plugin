/**
 * Question model v2 (K5 / TODO 66).
 *
 * A question carries options and a recommendation, its own revision, and an append-only answer
 * history; `answer`/`answeredAt`/`answeredBy` remain the latest projection for legacy readers.
 * Re-answering never overwrites previous answers, and clears a previous disposition so the question
 * must be re-disposed before the scope can freeze again.
 */
import type { Question, QuestionAnswer, QuestionDisposition, QuestionOption, RequirementState } from "./types.js";
import { nowIso } from "./util.js";

export class QuestionError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "QuestionError";
  }
}

export interface QuestionDraft {
  text?: string;
  why?: string;
  blocking?: boolean;
  kind?: Question["kind"];
  options?: Array<{ optionId?: string; label?: string; rationale?: string }>;
  recommendedOptionId?: string;
  recommendedReason?: string;
  semantic?: boolean;
}

/** Validate one new question draft; errors carry structured codes (ERR-CLAR-052). */
export function validateQuestionDraft(draft: QuestionDraft, options: { requireTechOptions?: boolean } = {}): string[] {
  const errors: string[] = [];
  if (!draft.text?.trim()) errors.push("澄清问题不能为空。");
  const rawOptions = draft.options ?? [];
  if (rawOptions.length > 0) {
    if (rawOptions.length < 2 || rawOptions.length > 4) {
      errors.push(`[ERR-CLAR-052] 问题选项必须为 2–4 个（当前 ${rawOptions.length} 个）。`);
    }
    const ids = new Set<string>();
    for (const option of rawOptions) {
      const id = String(option.optionId ?? "").trim();
      const label = String(option.label ?? "").trim();
      if (!id) errors.push("[ERR-CLAR-052] 选项缺少 optionId。");
      if (!label) errors.push(`[ERR-CLAR-052] 选项 ${id || "(空)"} 缺少 label。`);
      if (id && ids.has(id)) errors.push(`[ERR-CLAR-052] 问题选项 optionId 重复：${id}。`);
      ids.add(id);
    }
    if (draft.recommendedOptionId !== undefined) {
      if (!ids.has(String(draft.recommendedOptionId).trim())) {
        errors.push(`[ERR-CLAR-052] recommendedOptionId=${draft.recommendedOptionId} 不在选项中。`);
      }
      if (!String(draft.recommendedReason ?? "").trim()) {
        errors.push("[ERR-CLAR-052] 给出推荐项时必须给出推荐理由（recommendedReason）。");
      }
    }
  } else if (draft.recommendedOptionId !== undefined) {
    errors.push("[ERR-CLAR-052] 没有 options 时不能指定 recommendedOptionId。");
  }
  const isTechStack =
    draft.kind === "tech-stack" || /技术栈/.test(String(draft.text ?? ""));
  if (options.requireTechOptions && (draft.kind === "tech-stack" || isTechStack)) {
    if (draft.kind !== "tech-stack") {
      // Text-only tech-stack questions are still allowed, but the structured kind is recommended.
    }
    if (rawOptions.length < 2) {
      errors.push("[ERR-CLAR-052] 技术栈问题必须提供 2–4 个候选项。");
    }
    if (!draft.recommendedOptionId) {
      errors.push("[ERR-CLAR-052] 技术栈问题必须给出推荐项（recommendedOptionId）。");
    }
    if (!String(draft.recommendedReason ?? "").trim()) {
      errors.push("[ERR-CLAR-052] 技术栈问题必须给出推荐理由（recommendedReason）。");
    }
  }
  return errors;
}

export function normalizeOptions(options: QuestionOption[] | undefined): QuestionOption[] | undefined {
  if (!options || options.length === 0) return undefined;
  return options.map((option) => ({
    optionId: String(option.optionId).trim(),
    label: String(option.label).trim(),
    ...(option.rationale?.trim() ? { rationale: option.rationale.trim() } : {}),
  }));
}

/** Resolve the structured optionId from an explicit value or by matching the answer text. */
export function resolveOptionId(question: Question, answer: string, explicit?: string): string | undefined {
  if (!question.options || question.options.length === 0) return undefined;
  if (explicit?.trim()) {
    if (!question.options.some((option) => option.optionId === explicit.trim())) {
      throw new QuestionError(
        "ERR-CLAR-052",
        `[ERR-CLAR-052] optionId=${explicit} 不在问题 ${question.id} 的选项中。`,
      );
    }
    return explicit.trim();
  }
  const text = answer.trim();
  const matched = question.options.find(
    (option) =>
      option.optionId === text ||
      option.label === text ||
      (text.length >= 2 && option.label && (text.includes(option.label) || option.label.includes(text))),
  );
  return matched?.optionId;
}

export interface AppendAnswerInput {
  answer: string;
  answeredBy: string;
  recordedBy: string;
  source: QuestionAnswer["source"];
  confirmationId?: string;
  optionId?: string;
  at?: string;
}

/**
 * Append one answer to the history and update the latest projection. A previous disposition is
 * cleared so the question must be disposed again before a new freeze (K1).
 */
export function appendAnswer(
  state: RequirementState,
  question: Question,
  input: AppendAnswerInput,
): QuestionAnswer {
  const answer = String(input.answer ?? "").trim();
  if (!answer) {
    throw new QuestionError("ERR-CLAR-051", `问题 ${question.id} 的回答不能为空。`);
  }
  question.revision = Math.max(1, Number(question.revision) || 1);
  const optionId = resolveOptionId(question, answer, input.optionId);
  const entry: QuestionAnswer = {
    answer,
    answeredAt: input.at ?? nowIso(),
    answeredBy: input.answeredBy,
    recordedBy: input.recordedBy,
    source: input.source,
    ...(input.confirmationId ? { confirmationId: input.confirmationId } : {}),
    questionRevision: question.revision,
    ...(optionId ? { optionId } : {}),
  };
  question.answerHistory = question.answerHistory ?? [];
  question.answerHistory.push(entry);
  question.status = "answered";
  question.answer = answer;
  question.answeredAt = entry.answeredAt;
  question.answeredBy = input.answeredBy;
  question.confirmationId = input.confirmationId;
  if (optionId) question.selectedOptionId = optionId;
  // A re-answer invalidates any previous disposition and requires re-disposition.
  question.disposition = undefined;
  question.dispositionNote = undefined;
  question.dispositionBy = undefined;
  question.dispositionConfirmedBy = undefined;
  question.dispositionAt = undefined;
  question.dispositionRefs = undefined;
  state.questionsRevision = (state.questionsRevision ?? 0) + 1;
  return entry;
}

export interface DisposeInput {
  disposition: QuestionDisposition;
  refs?: string[];
  note?: string;
  by: string;
  confirmedBy?: string;
  at?: string;
}

/** Record a question disposition; validation of refs/note is the caller's (validation rules). */
export function disposeQuestion(question: Question, input: DisposeInput): void {
  question.disposition = input.disposition;
  question.dispositionNote = String(input.note ?? "").trim();
  question.dispositionBy = input.by;
  question.dispositionAt = input.at ?? nowIso();
  question.dispositionRefs = (input.refs ?? []).map((item) => String(item ?? "").trim()).filter(Boolean);
  if (input.confirmedBy?.trim()) question.dispositionConfirmedBy = input.confirmedBy.trim();
}

/**
 * Normalize legacy questions: `answerHistory` synthesized from the projection without fabricating
 * plugin-ask credentials, `revision` defaults to 1.
 */
export function normalizeQuestions(state: RequirementState): void {
  for (const question of state.questions ?? []) {
    if (!question.revision || !Number.isFinite(question.revision)) question.revision = 1;
    if (!Array.isArray(question.answerHistory)) {
      question.answerHistory = [];
      if (question.status === "answered" && question.answer) {
        question.answerHistory.push({
          answer: question.answer,
          answeredAt: question.answeredAt ?? state.createdAt ?? nowIso(),
          answeredBy: question.answeredBy ?? state.proposer ?? "",
          recordedBy: "legacy",
          source: "lead-recorded",
          questionRevision: question.revision,
          ...(question.confirmationId ? { confirmationId: question.confirmationId } : {}),
        });
      }
    }
  }
}

/** Validate the question model invariants (ERR-CLAR-052/053). */
export function validateQuestionsModel(state: RequirementState): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const question of state.questions ?? []) {
    if (seen.has(question.id)) {
      errors.push(`[ERR-CLAR-053] 问题 ID 重复：${question.id}。`);
    }
    seen.add(question.id);
    if (question.options && question.options.length > 0) {
      const ids = question.options.map((option) => option.optionId);
      if (new Set(ids).size !== ids.length) {
        errors.push(`[ERR-CLAR-052] 问题 ${question.id} 的 optionId 重复。`);
      }
      if (
        question.recommendedOptionId &&
        !ids.includes(question.recommendedOptionId)
      ) {
        errors.push(
          `[ERR-CLAR-052] 问题 ${question.id} 的 recommendedOptionId=${question.recommendedOptionId} 不存在。`,
        );
      }
    }
    const history = question.answerHistory ?? [];
    if (history.length > 0) {
      const latest = history[history.length - 1];
      if (question.status === "answered" && (question.answer ?? "") !== latest.answer) {
        errors.push(
          `[ERR-CLAR-053] 问题 ${question.id} 的当前答案与最新回答历史不一致（历史损坏）。`,
        );
      }
      if (latest.optionId && question.options && !question.options.some((option) => option.optionId === latest.optionId)) {
        errors.push(
          `[ERR-CLAR-052] 问题 ${question.id} 的最新回答 optionId=${latest.optionId} 不在选项中。`,
        );
      }
    } else if (question.status === "answered" && question.answer) {
      // Legacy projection without history is tolerated until normalization; flag only if corrupted.
      errors.push(`[ERR-CLAR-053] 问题 ${question.id} 已回答但缺少回答历史。`);
    }
  }
  return errors;
}

export function questionRevisionOf(state: RequirementState): number {
  return state.questionsRevision ?? 0;
}
