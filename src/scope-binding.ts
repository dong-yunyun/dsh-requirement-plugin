/**
 * Scope binding to feasibility/conditions/questions revision (TODO 73/K1 + TODO 75/K3).
 *
 * `state.scope` records `feasibilityHash`, `conditionsHash` and `questionsRevision` at freeze time.
 * Gates re-read the CURRENT `feasibility.md` from disk and compare it with the frozen binding —
 * they never trust the stale `state.feasibility` values. Question-set changes after freeze mark the
 * scope stale and require either an updated clarification/re-freeze or an explicit no-impact
 * disposition.
 */
import type { RequirementState } from "./types.js";
import { sha256 } from "./util.js";
import { isWorkflowV2, isLegacyRequirement } from "./workflow-version.js";
import { validateFeasibility } from "./validation.js";
import { readArtifact } from "./store.js";

export interface FeasibilityHashes {
  verdict: "feasible" | "conditional" | "not_feasible" | undefined;
  conditions: string[];
  feasibilityHash: string;
  conditionsHash: string;
}

function normalizeText(text: string): string {
  return String(text ?? "").replace(/\r\n/g, "\n").replace(/[ \t]+$/gm, "").replace(/\n+$/, "");
}

export function computeConditionsHash(
  verdict: string | undefined,
  conditions: string[],
): string {
  const normalized = [...new Set(conditions.map((item) => String(item ?? "").trim()).filter(Boolean))].sort();
  return sha256(JSON.stringify({ verdict: verdict ?? "", conditions: normalized }));
}

export function computeFeasibilityHashes(feasibilityMarkdown: string): FeasibilityHashes {
  const check = validateFeasibility(feasibilityMarkdown);
  const data = check.data as
    | { verdict?: "feasible" | "conditional" | "not_feasible"; conditions?: string[] }
    | undefined;
  const verdict = data?.verdict;
  const conditions = (data?.conditions ?? []).map((item) => String(item ?? "").trim()).filter(Boolean);
  return {
    verdict,
    conditions,
    feasibilityHash: sha256(normalizeText(feasibilityMarkdown)),
    conditionsHash: computeConditionsHash(verdict, conditions),
  };
}

/** Stages after which scope binding is re-checked for standard-mode requirements. */
const STANDARD_SCOPE_STAGES = new Set([
  "clarification_review",
  "design_p1",
  "design_p1_review",
  "design_p2",
  "design_p2_review",
  "development",
  "code_review",
  "test_design",
  "test_code_review",
  "testing",
  "ga_analysis",
  "ga",
]);

function readFeasibility(state: RequirementState): string | undefined {
  return readArtifact(state.controlDir, state.id, "feasibility");
}

/**
 * Blockers for the frozen scope binding. New requirements (workflowVersion=2) get strict checks;
 * legacy requirements keep the old verdict/conditional-acceptance checks without hash equality.
 */
export function scopeFreezeBlockers(state: RequirementState): string[] {
  const blockers: string[] = [];
  const legacy = isLegacyRequirement(state);
  const v2 = isWorkflowV2(state);
  const simple = (state.mode ?? "standard") === "simple";
  if (simple) {
    // Simple mode freezes at unified review approval; question changes invalidate the review hash.
    if (
      v2 &&
      state.scope?.frozen &&
      (state.questionsRevision ?? 0) !== (state.scope.questionsRevision ?? 0)
    ) {
      blockers.push(
        `[ERR-CLAR-050] 问题集版本已变化（questionsRevision=${state.questionsRevision ?? 0}，冻结时 ${state.scope.questionsRevision ?? 0}）；请更新简易设计后重新评审。`,
      );
    }
    if (v2 && state.scope?.pendingQuestionChanges?.length) {
      blockers.push(
        `[ERR-CLAR-050] 冻结后新增/回答的问题尚未处置：${state.scope.pendingQuestionChanges.join("、")}；请至少重新冻结或登记 no-impact 处置。`,
      );
    }
    return blockers;
  }
  if (!STANDARD_SCOPE_STAGES.has(state.stage)) {
    // Pre-freeze stages: only the current feasibility verdict/conditional acceptance matters.
    if (state.stage === "clarifying") {
      if (state.feasibility.verdict === "not_feasible") {
        blockers.push("[ERR-CLAR-063] 可行性结论为不可行，阻断进入设计；请升级真人决定取消或修订。");
      }
      if (
        state.feasibility.verdict === "conditional" &&
        !state.scope.feasibilityConditionsAccepted
      ) {
        blockers.push("[ERR-CLAR-063] 有条件可行的前置条件尚未被需求提出人接受。");
      }
    }
    return blockers;
  }

  // From clarification_review onward.
  if (v2) {
    if (!state.scope.frozen) {
      blockers.push(
        `[ERR-CLAR-050] 范围尚未冻结或已失效${state.scope.staleReason ? `（${state.scope.staleReason}）` : ""}；请更新澄清件后重新调用 req_scope_confirm（或登记 no-impact 处置）再继续。`,
      );
    }
    if ((state.questionsRevision ?? 0) !== (state.scope.questionsRevision ?? 0)) {
      blockers.push(
        `[ERR-CLAR-050] 问题集版本已变化（questionsRevision=${state.questionsRevision ?? 0}，冻结时 ${state.scope.questionsRevision ?? state.questionsRevision ?? 0}）；请更新澄清件并重新冻结范围，或对无影响的问题登记 no-impact 处置。`,
      );
    }
    if (state.scope.pendingQuestionChanges?.length) {
      blockers.push(
        `[ERR-CLAR-050] 冻结后变更的问题尚未处置：${state.scope.pendingQuestionChanges.join("、")}；请在 req_scope_confirm 前为每个问题登记 incorporated/no-impact/superseded 处置。`,
      );
    }
  }

  const feasibility = readFeasibility(state);
  if (feasibility === undefined) {
    // Missing file is reported by the artifact-presence gate; keep verdict state check below.
  } else {
    const current = computeFeasibilityHashes(feasibility);
    if (current.verdict === "not_feasible") {
      blockers.push(
        "[ERR-CLAR-063] 可行性结论为不可行（当前 feasibility.md），阻断推进；旧冻结值不生效。",
      );
    }
    if (v2 && state.scope.feasibilityHash && state.scope.feasibilityHash !== current.feasibilityHash) {
      blockers.push(
        "[ERR-CLAR-062] 可行性文件在范围冻结后发生变化（feasibilityHash 不一致）；需重新确认范围（req_scope_confirm）并重新评审。",
      );
    }
    if (v2 && state.scope.conditionsHash && state.scope.conditionsHash !== current.conditionsHash) {
      blockers.push(
        "[ERR-CLAR-062] 可行性条件在范围冻结后发生变化（conditionsHash 不一致）；需重新接受条件并重新冻结。",
      );
    }
    if (current.verdict === "conditional") {
      if (!state.scope.feasibilityConditionsAccepted) {
        blockers.push("[ERR-CLAR-063] 有条件可行的前置条件尚未被需求提出人接受。");
      } else if (
        v2 &&
        state.scope.conditionsHash &&
        state.scope.conditionsHash !== current.conditionsHash
      ) {
        blockers.push(
          "[ERR-CLAR-063] 有条件可行的前置条件已变化且未重新接受；请重新确认条件后冻结。",
        );
      }
    }
  }
  // Legacy fallback: state.feasibility verdict/acceptance (hash fields absent).
  if (!v2) {
    if (state.feasibility.verdict === "not_feasible") {
      blockers.push("[ERR-CLAR-063] 可行性结论为不可行，阻断推进。");
    }
    if (
      state.feasibility.verdict === "conditional" &&
      !state.scope.feasibilityConditionsAccepted
    ) {
      blockers.push("[ERR-CLAR-063] 有条件可行的前置条件尚未被需求提出人接受。");
    }
  }
  return blockers;
}

/**
 * Validate the dispositions of questions changed after freeze. Each pending question must be:
 * - `incorporated` with refs present in the current clarification (and the clarification changed),
 * - `no-impact` with a concrete reason (≥10 chars) and a confirmation (v2),
 * - `superseded` naming an existing, answered replacement question.
 */
export function pendingQuestionDispositionBlockers(
  state: RequirementState,
  clarificationMarkdown: string,
): string[] {
  const pending = state.scope.pendingQuestionChanges ?? [];
  if (pending.length === 0) return [];
  const v2 = isWorkflowV2(state);
  const blockers: string[] = [];
  const currentHash = sha256(clarificationMarkdown);
  const clarificationChanged =
    !state.scope.clarificationHash || state.scope.clarificationHash !== currentHash;
  for (const questionId of pending) {
    const question = state.questions.find((item) => item.id === questionId);
    if (!question) {
      blockers.push(`[ERR-CLAR-051] 待处置问题不存在：${questionId}。`);
      continue;
    }
    if (!question.disposition) {
      blockers.push(
        `[ERR-CLAR-050] 问题 ${questionId} 在范围冻结后发生变化且未处置；请用 req_question(action="dispose", questionId="${questionId}", disposition="incorporated"|"no-impact"|"superseded", ...) 登记后重新冻结。`,
      );
      continue;
    }
    if (question.disposition === "incorporated") {
      const refs = (question.dispositionRefs ?? []).map((item) => String(item ?? "").trim()).filter(Boolean);
      if (refs.length === 0) {
        blockers.push(
          `[ERR-CLAR-051] 问题 ${questionId} 的处置 incorporated 缺少 dispositionRefs（指向澄清件中的 REQ/章节）。`,
        );
        continue;
      }
      const missing = refs.filter((ref) => {
        const id = ref.replace(/^REQ-/i, "REQ-");
        if (/^REQ-\d{3}$/.test(id)) return !new RegExp(`\\b${id}\\b`).test(clarificationMarkdown);
        return !clarificationMarkdown.includes(ref.replace(/^#/, ""));
      });
      if (missing.length > 0) {
        blockers.push(
          `[ERR-CLAR-051] 问题 ${questionId} 的 dispositionRefs 不在当前澄清件中：${missing.join("、")}。`,
        );
      } else if (!clarificationChanged) {
        blockers.push(
          `[ERR-CLAR-050] 问题 ${questionId} 标记为 incorporated，但澄清件内容相对上次冻结未变化；请更新澄清件后再冻结。`,
        );
      }
    } else if (question.disposition === "no-impact") {
      const note = String(question.dispositionNote ?? "").trim();
      if (note.length < 10) {
        blockers.push(
          `[ERR-CLAR-051] 问题 ${questionId} 的 no-impact 处置缺少具体理由（≥10 字符）。`,
        );
      }
      if (v2 && !String(question.dispositionConfirmedBy ?? "").trim()) {
        blockers.push(
          `[ERR-CLAR-051] 问题 ${questionId} 的 no-impact 处置缺少确认人（reason + 确认）。`,
        );
      }
    } else if (question.disposition === "superseded") {
      const note = String(question.dispositionNote ?? "");
      const match = /\bQ-\d{3}\b/.exec(note);
      if (!match) {
        blockers.push(
          `[ERR-CLAR-051] 问题 ${questionId} 的 superseded 处置必须在 note 中指出替代问题 ID（Q-NNN）。`,
        );
      } else {
        const replacement = state.questions.find((item) => item.id === match[0]);
        if (!replacement || replacement.status !== "answered") {
          blockers.push(
            `[ERR-CLAR-051] 问题 ${questionId} 的替代问题 ${match[0]} 不存在或尚未回答。`,
          );
        }
      }
    } else {
      blockers.push(`[ERR-CLAR-051] 问题 ${questionId} 的处置非法：${String(question.disposition)}。`);
    }
  }
  return blockers;
}
