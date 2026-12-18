import { existsSync } from "node:fs";
import type {
  ArtifactKind,
  ConfirmationRecord,
  HotfixAuthorization,
  QuestionDisposition,
  RequirementState,
} from "../types.js";
import {
  ROLE,
  STAGE_META,
  AGENTS_MARKER,
  AGENTS_USER_START,
  AGENTS_USER_END,
  testDesignIsolationEnforced,
  testDesignPhaseFor,
} from "../constants.js";
import { syncRequirementDocs } from "../docsync.js";
import {
  appendEvent,
  artifactFile,
  loadState,
  nextQuestionId,
  readArtifact,
  resolveRequirementId,
  withState,
  writeArtifact,
  writeGenerated,
} from "../store.js";
import {
  atomicWrite,
  nowIso,
  readText,
  removeFileIfExists,
  sha256,
} from "../util.js";
import { resolveInside } from "../paths.js";
import { testCodeFingerprint } from "../git.js";
import { artifactHash } from "../gates.js";
import {
  formatValidation,
  validateArtifact,
  validateClarification,
  validateFeasibility,
} from "../validation.js";
import { parseNfrRows, nfrCurrentEntries, syncNfrIdLedger } from "../nfr-registry.js";
import { renderArtifact } from "../artifact-render.js";
import { formatPreflightReport, preflightArtifact } from "../protocol-preflight.js";
import { protocolSummaryLine } from "../protocol-registry.js";
import {
  diffArtifactSemantics,
  formatSemanticDiffs,
  parseGeneratedMarkers,
  parseStructuredArtifact,
  parseArtifactMarkdown,
} from "../artifact-parse.js";
import { bodyWithoutStructuredParts } from "../artifact-consistency.js";
import { validatePayloadShape } from "../artifact-schema.js";
import {
  assertLeadSession,
  assertRole,
  assertStage,
  assertStageAuthor,
  qaMarkdown,
  traceabilityMarkdown,
} from "./common.js";
import { allocateArtifactVersion, appendArtifactRecord } from "../history.js";
import {
  computeFeasibilityHashes,
  pendingQuestionDispositionBlockers,
} from "../scope-binding.js";
import { isWorkflowV2 } from "../workflow-version.js";
import {
  applyDefectRegressionSection,
  defectSectionIntegrityBlockers,
  renderDefectRegressionSection,
} from "../report-render.js";
import { leftShiftInProgress } from "../test-design-leftshift.js";
import {
  appendAnswer,
  disposeQuestion,
  validateQuestionDraft,
  normalizeOptions,
  validateQuestionsModel,
} from "../question-model.js";
import {
  ConfirmationError,
  confirmationTrustLabel,
  finalizeConfirmation,
  prepareConfirmation,
  type PreparedConfirmation,
} from "../confirmations.js";
import { resolveHostQuestionsBridge } from "../host-confirmation.js";
import {
  currentPacket,
  packetSummaryLine,
  recordClarificationPacket,
  supersedeCurrentPacket,
} from "../clarification-packet.js";
import { applyAssessmentToOpenChange, applyChangeInvalidationPlan } from "../change-impact.js";
import { reportMismatch } from "../packet-change.js";
import {
  assertDesignIsolationAssignment,
  releaseAssignmentPolicy,
} from "../test-design-assignment.js";
import type { IsolationPolicyRuntime } from "../isolation-policy.js";
import {
  buildCatalog,
  designBasisDigest,
  designBasisInput,
  testBasisBlockers,
} from "../test-basis.js";
import { planIdsFromMarkdown } from "../test-points.js";
import { invalidateNfrApplicability } from "../nfr-applicability.js";
import { recordDesignRevision } from "../design-revisions.js";
import {
  extractUserRegions,
  replaceFirstUserRegion,
  stripAgentsUserRegion,
  userRegionHasContent,
} from "../agents-guide.js";
export { stripAgentsUserRegion } from "../agents-guide.js";

/** Mark the frozen scope stale after a semantic question change (TODO 73/K1, v2 only). */
function invalidateScopeForQuestions(
  state: RequirementState,
  questionIds: string[],
  reason: string,
): void {
  if (!isWorkflowV2(state)) return;
  if (!state.scope.frozen) return;
  state.scope.frozen = false;
  state.scope.staleReason = reason;
  const pending = new Set(state.scope.pendingQuestionChanges ?? []);
  for (const id of questionIds) pending.add(id);
  state.scope.pendingQuestionChanges = [...pending];
}

/** Parse the hotfix authorization fields from the hotfix-note `热修授权` section. */
function parseHotfixAuthorization(content: string, state: RequirementState): HotfixAuthorization | undefined {
  const section = /^##\s+.*热修授权.*$([\s\S]*?)(?=^##\s|$(?![\s\S]))/m.exec(content)?.[1] ?? "";
  const text = section || content;
  const field = (names: string[]): string | undefined => {
    for (const name of names) {
      const match = new RegExp(`${name}\\s*[:：]\\s*([^\\n]+)`).exec(text);
      if (match && match[1].trim()) return match[1].trim().replace(/^[`*"']+|[`*"']+$/g, "");
    }
    return undefined;
  };
  const confirmationId = field(["confirmationId", "确认ID", "确认编号"]);
  if (!confirmationId) return undefined;
  const confirmedBy = field(["确认人", "confirmedBy"]) ?? "";
  const confirmedAt = field(["确认时间", "confirmedAt", "时间"]) ?? "";
  const questionId = field(["确认问题", "questionId", "question"]);
  // J2: the text of the note can never mint a host-ui-answered credential by itself. A matching
  // plugin-issued ConfirmationRecord is linked below; otherwise it is recorded as lead-attested.
  return {
    confirmationId,
    source: "lead-attested",
    trustLevel: "lead-attested",
    confirmedBy,
    confirmedAt: confirmedAt || nowIso(),
    ...(questionId ? { questionId } : {}),
  };
}

function writeQa(state: RequirementState): void {
  writeGenerated(state.controlDir, state.id, "qa.md", qaMarkdown(state));
}

function writeTraceability(state: RequirementState): void {
  try {
    writeGenerated(
      state.controlDir,
      state.id,
      "traceability.md",
      traceabilityMarkdown(state),
    );
  } catch {
    // Traceability is advisory until the required artifacts exist.
  }
}

export async function questionAction(
  controlDir: string,
  context: {
    agent: string;
    sessionID: string;
    hostQuestions?: {
      probe(): { available: boolean; reason?: string };
      ask(input: {
        questions: Array<{
          id: string;
          header?: string;
          question: string;
          options?: Array<{ label: string; description?: string }>;
          multiSelect?: boolean;
        }>;
        agent?: unknown;
        signal?: AbortSignal;
        callId?: string;
      }): Promise<{ answers: Array<{ id: string; selected: string[]; custom?: string }> }>;
    };
    callId?: string;
  },
  input: {
    action: "add" | "answer" | "dispose";
    requirementId?: string;
    questions?: Array<{
      text: string;
      why?: string;
      blocking?: boolean;
      kind?: "general" | "tech-stack" | "scope" | "acceptance";
      options?: Array<{ optionId?: string; label?: string; rationale?: string }>;
      recommendedOptionId?: string;
      recommendedReason?: string;
      semantic?: boolean;
    }>;
    answers?: Array<{
      questionId: string;
      answer: string;
      optionId?: string;
      confirmedBy?: string;
      confirmationId?: string;
    }>;
    questionId?: string;
    disposition?: QuestionDisposition;
    note?: string;
    refs?: string[];
    confirmedBy?: string;
  },
): Promise<string> {
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  if (input.action === "dispose") {
    return withState(
      controlDir,
      id,
      { actor: context.agent, action: "clarification.questions.dispose" },
      (state) => {
        const author = STAGE_META[state.stage].author;
        if (context.agent !== ROLE.lead && context.agent !== author) {
          throw new Error(`只有主控或当前阶段作者可以处置问题；当前是 ${context.agent}。`);
        }
        assertStage(state, ["clarifying", "clarification_review", "simple_design", "simple_review"]);
        const question = state.questions.find((entry) => entry.id === input.questionId);
        if (!question) throw new Error(`澄清问题不存在：${input.questionId ?? "(空)"}`);
        const disposition = input.disposition;
        if (
          disposition !== "incorporated" &&
          disposition !== "no-impact" &&
          disposition !== "superseded"
        ) {
          throw new Error(
            `非法 disposition：${String(disposition)}（只允许 incorporated / no-impact / superseded）。`,
          );
        }
        const note = String(input.note ?? "").trim();
        const refs = (input.refs ?? []).map((item) => String(item ?? "").trim()).filter(Boolean);
        if (disposition === "incorporated" && refs.length === 0) {
          throw new Error("[ERR-CLAR-051] incorporated 处置必须提供非空 refs（澄清件中的 REQ/章节）。");
        }
        if (disposition === "no-impact") {
          if (note.length < 10) {
            throw new Error("[ERR-CLAR-051] no-impact 处置必须提供 ≥10 字符的具体理由。");
          }
          if (isWorkflowV2(state) && !String(input.confirmedBy ?? "").trim()) {
            throw new Error("[ERR-CLAR-051] no-impact 处置必须记录确认人（confirmedBy）。");
          }
        }
        if (disposition === "superseded" && !/\bQ-\d{3}\b/.test(note)) {
          throw new Error("[ERR-CLAR-051] superseded 处置的说明必须指出替代问题 ID（Q-NNN）。");
        }
        disposeQuestion(question, {
          disposition,
          refs,
          note,
          by: context.agent,
          confirmedBy: input.confirmedBy,
        });
        state.questionsRevision = (state.questionsRevision ?? 0) + 1;
        writeQa(state);
        return `已登记问题 ${question.id} 的处置：${disposition}（questionsRevision=${state.questionsRevision}）。`;
      },
    );
  }
  if (input.action === "add") {
    // Simple mode lets the merged-design author register a question directly (no clarifier round
    // trip); the lead still owns the answer step.
    const allowed = isWorkflowV2(await loadState(controlDir, id))
      ? [ROLE.clarifier, ROLE.lead, ROLE.designerP2]
      : [ROLE.clarifier];
    assertRole(context, allowed);
    return withState(
      controlDir,
      id,
      { actor: context.agent, action: "clarification.questions.add" },
      (state) => {
        if (context.agent === ROLE.designerP2) {
          assertStage(state, ["simple_design", "simple_review"]);
          if ((state.mode ?? "standard") !== "simple") {
            throw new Error("只有简易模式（simple）的设计人可以登记补充澄清问题。");
          }
        } else {
          // Simple mode owns no clarifying stage, so a question raised while the merged design is
          // being written must also be recordable there (otherwise it could never be asked).
          assertStage(state, [
            "clarifying",
            "clarification_review",
            "simple_design",
            "simple_review",
          ]);
        }
        const questions = input.questions ?? [];
        if (questions.length === 0) throw new Error("至少提供一个澄清问题。");
        const addedIds: string[] = [];
        for (const question of questions) {
          const errors = validateQuestionDraft(question, { requireTechOptions: isWorkflowV2(state) });
          if (errors.length > 0) throw new Error(errors.join("\n"));
          const newId = nextQuestionId(state);
          addedIds.push(newId);
          const options = normalizeOptions(
            (question.options ?? []).map((option) => ({
              optionId: String(option.optionId ?? "").trim(),
              label: String(option.label ?? "").trim(),
              ...(option.rationale ? { rationale: option.rationale.trim() } : {}),
            })),
          );
          state.questions.push({
            id: newId,
            text: question.text.trim(),
            why: question.why?.trim(),
            ...(question.kind ? { kind: question.kind } : {}),
            blocking: question.blocking !== false,
            status: "open",
            revision: 1,
            ...(options ? { options } : {}),
            ...(question.recommendedOptionId
              ? { recommendedOptionId: question.recommendedOptionId.trim() }
              : {}),
            ...(question.recommendedReason
              ? { recommendedReason: question.recommendedReason.trim() }
              : {}),
            ...(question.semantic !== undefined ? { semantic: question.semantic } : {}),
            answerHistory: [],
          });
        }
        state.questionsRevision = (state.questionsRevision ?? 0) + questions.length;
        invalidateScopeForQuestions(state, addedIds, "question-added");
        const open = state.questions.filter(
          (question) => question.blocking && question.status === "open",
        );
        writeQa(state);
        return [
          `已添加 ${questions.length} 个澄清问题。`,
          `当前未回答的阻塞问题：${open.length}`,
          `问题集版本 questionsRevision=${state.questionsRevision ?? 0}`,
          "下一步：主控向需求提出人提问，并用 req_question(action=answer) 记录回答。",
        ].join("\n");
      },
    );
  }

  assertRole(context, [ROLE.lead]);
  const answers = input.answers ?? [];
  if (answers.length === 0) throw new Error("至少提供一条回答。");
  // Prepare confirmations before taking the lock: the Host ask (when a bridge is injected) is
  // awaited outside the state lock; fallback is explicitly lead-attested.
  const entry = loadState(controlDir, id);
  assertLeadSession(entry, context);
  const pendingAnswers: PreparedConfirmation[] = [];
  for (const item of answers) {
    const question = entry.questions.find((entryQuestion) => entryQuestion.id === item.questionId);
    if (!question) throw new Error(`澄清问题不存在：${item.questionId}`);
    const pending = await prepareConfirmation(entry, context, {
      kind: "question-answer",
      target: { type: "question", ref: item.questionId },
      questionId: item.questionId,
      summary: `回答 ${item.questionId}：${question.text}`,
      answer: item.answer,
      confirmedBy: item.confirmedBy ?? input.confirmedBy ?? entry.proposer,
      ...(item.confirmationId ? { confirmationId: item.confirmationId } : {}),
    });
    pendingAnswers.push(pending);
  }
  return withState(
    controlDir,
    id,
    { actor: context.agent, action: "clarification.questions.answer" },
    (state) => {
      assertLeadSession(state, context);
      // Answers stay recordable through the simple-mode design/review stages that replaced the
      // clarifying stage; `clarifying` / `clarification_review` are unchanged.
      assertStage(state, [
        "clarifying",
        "clarification_review",
        "simple_design",
        "simple_review",
      ]);
      const ambiguous = /随便|都行|你定|你们定|按你说的|不知道|不确定|无所谓|看情况/;
      const answeredIds: string[] = [];
      const trustNotes: string[] = [];
      for (let index = 0; index < answers.length; index += 1) {
        const item = answers[index];
        const pending = pendingAnswers[index];
        const question = state.questions.find((entryQuestion) => entryQuestion.id === item.questionId);
        if (!question) throw new Error(`澄清问题不存在：${item.questionId}`);
        const record = finalizeConfirmation(state, context, pending, `question:${question.id}`);
        const answerText = (record.answer || item.answer || "").trim();
        if (!answerText) throw new Error(`问题 ${item.questionId} 的回答不能为空。`);
        if (ambiguous.test(answerText)) {
          throw new Error(
            `问题 ${item.questionId} 的回答“${answerText}”仍然模糊，请向需求提出人追问具体结论。`,
          );
        }
        appendAnswer(state, question, {
          answer: answerText,
          answeredBy: record.confirmedBy,
          recordedBy: context.agent,
          source: record.source === "plugin-ask" ? "plugin-ask" : "lead-recorded",
          confirmationId: record.confirmationId,
          optionId: item.optionId,
          at: record.answeredAt,
        });
        trustNotes.push(`${question.id}：${record.source === "plugin-ask" ? "host-ui-answered（不验证回答者身份）" : "主控代录（lead-attested，非独立真人证明）"}`);
        answeredIds.push(question.id);
      }
      invalidateScopeForQuestions(state, answeredIds, "question-answered");
      const open = state.questions.filter(
        (question) => question.blocking && question.status === "open",
      );
      const modelErrors = validateQuestionsModel(state);
      if (modelErrors.length > 0) throw new Error(modelErrors.join("\n"));
      writeQa(state);
      const simpleStage = state.stage === "simple_design" || state.stage === "simple_review";
      const stale = state.scope.pendingQuestionChanges ?? [];
      return [
        `已记录 ${answers.length} 条回答。`,
        `- 确认来源：${trustNotes.join("；")}`,
        `剩余未回答阻塞问题：${open.length}`,
        `问题集版本 questionsRevision=${state.questionsRevision ?? 0}`,
        stale.length
          ? `范围冻结已失效：冻结后发生变化的问题 ${stale.join("、")}；请更新澄清件后重新 req_scope_confirm，或登记 no-impact 处置。`
          : "",
        open.length === 0
          ? simpleStage
            ? "下一步：设计人（req-designer-p2）按回答更新简易设计（simple-design）并提交；统一评审通过后由主控推进。"
            : "下一步：主控向需求提出人确认范围与约束，然后调用 req_scope_confirm。"
          : "请继续追问剩余问题。",
      ]
        .filter(Boolean)
        .join("\n");
    },
  );
}

export async function confirmScope(
  controlDir: string,
  context: {
    agent: string;
    sessionID: string;
    hostQuestions?: {
      probe(): { available: boolean; reason?: string };
      ask(input: {
        questions: Array<{
          id: string;
          header?: string;
          question: string;
          options?: Array<{ label: string; description?: string }>;
          multiSelect?: boolean;
        }>;
        agent?: unknown;
        signal?: AbortSignal;
        callId?: string;
      }): Promise<{ answers: Array<{ id: string; selected: string[]; custom?: string }> }>;
    };
    callId?: string;
  },
  input: {
    requirementId?: string;
    confirmedBy?: string;
    note?: string;
    feasibilityConditionsAccepted?: boolean;
    confirmationId?: string;
    conditionsConfirmationId?: string;
  },
): Promise<string> {
  assertRole(context, [ROLE.lead]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  const entry = loadState(controlDir, id);
  assertLeadSession(entry, context);
  assertStage(entry, ["clarifying", "clarification_review"]);
  const pendingConfirmation = await prepareConfirmation(entry, context, {
    kind: "scope",
    target: { type: "scope", ref: id },
    highRisk: true,
    summary: `范围冻结确认（需求 ${id}）`,
    answer: input.note ?? "确认范围冻结",
    confirmedBy: input.confirmedBy?.trim() || entry.proposer,
    ...(input.confirmationId?.trim() ? { confirmationId: input.confirmationId.trim() } : {}),
  });
  return withState(
    controlDir,
    id,
    { actor: context.agent, action: "scope.confirm" },
    (state) => {
      assertLeadSession(state, context);
      assertStage(state, ["clarifying", "clarification_review"]);
      const clarification = readArtifact(state.controlDir, state.id, "clarification");
      const feasibility = readArtifact(state.controlDir, state.id, "feasibility");
      if (!clarification) throw new Error("缺少 clarification.md，不能冻结范围。");
      if (!feasibility) throw new Error("缺少 feasibility.md，不能冻结范围。");
      const open = state.questions.filter(
        (question) => question.blocking && question.status === "open",
      );
      if (open.length > 0) {
        throw new Error(
          `仍有 ${open.length} 个阻塞澄清问题未回答，不能冻结范围：${open.map((q) => q.id).join("、")}`,
        );
      }
      const clarificationCheck = validateClarification(clarification, undefined, state);
      if (clarificationCheck.errors.length > 0) {
        throw new Error(`澄清件未通过校验：\n${formatValidation(clarificationCheck)}`);
      }
      const v2 = isWorkflowV2(state);
      const feasibilityCheck = validateFeasibility(feasibility, { v2 });
      if (feasibilityCheck.errors.length > 0) {
        throw new Error(`可行性文件未通过校验：\n${formatValidation(feasibilityCheck)}`);
      }
      const pendingBlockers = pendingQuestionDispositionBlockers(state, clarification);
      if (v2 && pendingBlockers.length > 0) {
        throw new Error(
          `冻结后的问题变更尚未全部处置，不能重新冻结范围：\n- ${pendingBlockers.join("\n- ")}`,
        );
      }
      const modelErrors = validateQuestionsModel(state);
      if (v2 && modelErrors.length > 0) {
        throw new Error(`问题模型非法，不能冻结范围：\n- ${modelErrors.join("\n- ")}`);
      }
      const data = clarificationCheck.data as
        | { requirements?: string[] }
        | undefined;
      const requirements = data?.requirements ?? [];
      const verdict = (feasibilityCheck.data?.verdict ?? "feasible") as
        | "feasible"
        | "conditional"
        | "not_feasible";
      const conditions = ((feasibilityCheck.data?.conditions as string[] | undefined) ?? [])
        .map((item) => String(item ?? "").trim())
        .filter(Boolean);
      if (verdict === "not_feasible") {
        throw new Error("可行性结论为不可行，不能冻结范围；请升级真人决定取消或修订。");
      }
      const previousScope = state.scope;
      const previousConditionsHash = previousScope.conditionsHash;
      const conditionsChanged =
        verdict === "conditional" &&
        previousConditionsHash !== undefined &&
        previousConditionsHash !== computeFeasibilityHashes(feasibility).conditionsHash;
      if (
        verdict === "conditional" &&
        (input.feasibilityConditionsAccepted !== true &&
          (previousScope.feasibilityConditionsAccepted !== true || conditionsChanged || previousScope.frozen !== true))
      ) {
        throw new Error(
          conditionsChanged
            ? "[ERR-CLAR-063] 有条件可行的前置条件已发生变化，必须重新取得需求提出人对新条件的接受（feasibilityConditionsAccepted=true）。"
            : "有条件可行的前置条件尚未被需求提出人接受。",
        );
      }
      // J2: consume/prepare the one-time confirmation record (host-ui-answered when the Host UI
      // bridge answered, otherwise explicitly lead-attested).
      const record = finalizeConfirmation(state, context, pendingConfirmation, `scope:${id}`);
      const hash = artifactHash(state, "clarification");
      if (!hash) throw new Error("无法计算澄清件哈希。");
      const hashes = computeFeasibilityHashes(feasibility);
      const confirmedAt = nowIso();
      const questionsRevision = state.questionsRevision ?? 0;
      state.scope = {
        frozen: true,
        baselineRequirementIds: requirements,
        clarificationHash: hash,
        feasibilityHash: hashes.feasibilityHash,
        conditionsHash: hashes.conditionsHash,
        questionsRevision,
        confirmedAt,
        confirmedBy: input.confirmedBy?.trim() || state.proposer,
        feasibilityConditionsAccepted:
          verdict === "conditional"
            ? input.feasibilityConditionsAccepted === true ||
              (previousScope.feasibilityConditionsAccepted === true && !conditionsChanged && previousScope.frozen === true)
            : true,
        ...(verdict === "conditional" ? { conditionsConfirmedAt: confirmedAt } : {}),
        confirmationId: record.confirmationId,
        confirmationSource: record.source,
        confirmationTrust: record.trustLevel,
        ...(input.conditionsConfirmationId?.trim()
          ? { conditionsConfirmationId: input.conditionsConfirmationId.trim() }
          : verdict === "conditional"
            ? { conditionsConfirmationId: record.confirmationId }
            : {}),
      };
      state.feasibility = {
        verdict,
        conditions,
        confirmedByReviewer: false,
      };
      // K2/K11: compile and freeze the clarification packet (single facts source).
      let packetResult:
        | ReturnType<typeof recordClarificationPacket>
        | undefined;
      let packetNote = "";
      let changeLine = "";
      try {
        packetResult = recordClarificationPacket(state, {
          clarificationMd: clarification,
          feasibilityMd: feasibility,
          frozenBy: context.agent,
          at: confirmedAt,
          ...(state.changes.some((change) => change.status === "open")
            ? {
                reported: {
                  source: "cr-impact" as const,
                  value: state.changes.find((change) => change.status === "open")?.reportedImpact,
                },
              }
            : {}),
        });
        packetNote = `冻结澄清包：packetVersion=v${packetResult.record.packetVersion} semanticHash=${packetResult.record.semanticHash.slice(0, 12)} packetHash=${packetResult.record.packetHash.slice(0, 12)}`;
        if (packetResult.assessment) {
          const assessment = packetResult.assessment;
          const openChange = state.changes.find((change) => change.status === "open");
          const mismatch = reportMismatch(assessment);
          if (openChange) {
            const outcome = applyAssessmentToOpenChange(state, assessment, { at: confirmedAt });
            changeLine = `变更分类：${assessment.changeClass}（domains=${assessment.domains.join("、") || "无"}，impactClass=${assessment.impactClass}${assessment.ambiguous ? "，ambiguous" : ""}）；受影响清单：${assessment.changedPaths.slice(0, 8).join("、") || "无"}；失效：交付件 ${outcome.applied.supersededArtifacts.map((item) => `${item.kind}@v${item.version}`).join("、") || "无"}，评审 ${outcome.applied.supersededReviewRounds.map((item) => `${item.stage}@r${item.round}`).join("、") || "无"}`;
          } else {
            changeLine = `变更分类：${assessment.changeClass}（domains=${assessment.domains.join("、") || "无"}，impactClass=${assessment.impactClass}）`;
            if (
              assessment.changeClass === "semantic" &&
              assessment.domains.some((domain) => domain !== "questions")
            ) {
              // Packet changed semantically outside a CR: invalidate the planned downstream items.
              const applied = applyChangeInvalidationPlan(
                state,
                assessment.invalidation,
                `packet-v${packetResult.record.packetVersion}`,
                confirmedAt,
              );
              changeLine += `；语义失效：交付件 ${applied.supersededArtifacts.map((item) => `${item.kind}@v${item.version}`).join("、") || "无"}，评审 ${applied.supersededReviewRounds.map((item) => `${item.stage}@r${item.round}`).join("、") || "无"}`;
            }
          }
          if (mismatch) changeLine += `\n- [ERR-CLAR-066] ${mismatch.message}`;
        }
      } catch (error) {
        if (v2 && error instanceof Error && /^\[ERR-CLAR-/.test(error.message)) {
          throw error;
        }
        if (v2) throw error;
        packetNote = `警告：旧需求无法编译结构化澄清包（${(error as Error).message}）；按 legacy 保守规则兼容。`;
      }
      writeGenerated(
        state.controlDir,
        state.id,
        "scope-baseline.json",
        `${JSON.stringify(
          {
            frozenAt: state.scope.confirmedAt,
            confirmedBy: state.scope.confirmedBy,
            note: input.note ?? "",
            requirements,
            clarificationHash: hash,
            feasibilityHash: hashes.feasibilityHash,
            conditionsHash: hashes.conditionsHash,
            questionsRevision,
            packetVersion: state.scope.packetVersion,
            packetSemanticHash: state.scope.packetSemanticHash,
            packetHash: state.scope.packetHash,
            confirmationId: state.scope.confirmationId,
            confirmationSource: state.scope.confirmationSource,
            confirmationTrust: state.scope.confirmationTrust,
            confirmationLabel: confirmationTrustLabel(record),
            pendingQuestionDispositions: (previousScope.pendingQuestionChanges ?? []).map((qid) => {
              const question = state.questions.find((item) => item.id === qid);
              return {
                questionId: qid,
                disposition: question?.disposition ?? null,
                note: question?.dispositionNote ?? "",
                refs: question?.dispositionRefs ?? [],
              };
            }),
            feasibilityVerdict: verdict,
            feasibilityConditionsAccepted: state.scope.feasibilityConditionsAccepted,
          },
          null,
          2,
        )}\n`,
      );
      return [
        `范围已冻结（${requirements.length} 条需求）：${requirements.join("、")}`,
        `澄清件哈希：${hash.slice(0, 16)}`,
        `可行性：${verdict}（feasibilityHash=${hashes.feasibilityHash.slice(0, 12)}，conditionsHash=${hashes.conditionsHash.slice(0, 12)}）`,
        `问题集版本：questionsRevision=${questionsRevision}`,
        `确认记录：${confirmationTrustLabel(record)}${record.highRisk ? "；高风险动作未获 Host UI 确认时计入 GA 残余风险" : ""}`,
        packetNote,
        changeLine,
        "下一步：主控调用 req_advance 进入澄清评审。",
      ]
        .filter(Boolean)
        .join("\n");
    },
  );
}

function buildUnifiedDiff(previous: string, current: string): string {
  const prevLines = previous.split("\n");
  const nextLines = current.split("\n");
  const diff: string[] = [];
  const max = Math.max(prevLines.length, nextLines.length);
  for (let index = 0; index < max; index += 1) {
    if (prevLines[index] === nextLines[index]) continue;
    if (prevLines[index] !== undefined) diff.push(`- ${prevLines[index]}`);
    if (nextLines[index] !== undefined) diff.push(`+ ${nextLines[index]}`);
    if (diff.length >= 40) {
      diff.push("…（差异已截断）");
      break;
    }
  }
  return diff.join("\n");
}

export function writeAgentsGuide(
  state: RequirementState,
  content: string,
  options: { previousRegistered?: string; overwrite?: "merge" | "replace" } = {},
): string {
  const file = resolveInside(state.codeDir, "AGENTS.md").absolute;
  let body = content.includes(AGENTS_MARKER)
    ? content
    : `${content.replace(/\s+$/, "")}\n\n${AGENTS_MARKER}\n`;
  if (existsSync(file)) {
    const existing = readText(file);
    const isOurs = existing.includes(AGENTS_MARKER);
    if (!isOurs && existing.trim().length > 0 && existing.trim() !== content.trim()) {
      throw new Error(
        `AGENTS.md 已存在且不是本插件生成：${file}。请先把现有内容合并进交付件，或重命名现有文件后重试。`,
      );
    }
    if (isOurs) {
      const overwrite = options.overwrite === "replace";
      const incomingRegions = extractUserRegions(body);
      const existingRegions = extractUserRegions(existing);
      if (!overwrite) {
        // Human edits inside the plugin-managed region must not be silently overwritten.
        if (options.previousRegistered !== undefined) {
          const previousManaged = stripAgentsUserRegion(options.previousRegistered);
          const currentManaged = stripAgentsUserRegion(existing);
          const incomingManaged = stripAgentsUserRegion(body);
          if (currentManaged !== previousManaged && !incomingManaged.includes(currentManaged)) {
            const diff = buildUnifiedDiff(
              previousManaged.split("\n").slice(0, 200).join("\n"),
              currentManaged.split("\n").slice(0, 200).join("\n"),
            );
            throw new Error(
              `[ERR-ART-022] AGENTS.md 插件管理区存在人工修改，新提交未包含这些修改，默认拒绝覆盖：${file}\n` +
                `差异（上次注册 → 当前文件，已截断）：\n${diff}\n` +
                `解决方式：1) 把人工内容移入用户区（${AGENTS_USER_START} / ${AGENTS_USER_END}）后重新提交；` +
                `2) 显式确认整体覆盖：req_artifact(kind="agents-guide", overwrite="replace", ...)。`,
            );
          }
        }
        // Preserve the existing user region when the incoming content's user region is empty.
        if (!userRegionHasContent(incomingRegions) && existingRegions.length > 0) {
          const preserved = existingRegions.map((region) => region.raw).join("\n");
          if (incomingRegions.length > 0) {
            body = replaceFirstUserRegion(body, preserved);
          } else if (body.includes(AGENTS_MARKER)) {
            body = body.replace(AGENTS_MARKER, `${preserved}\n\n${AGENTS_MARKER}`);
          } else {
            body = `${body.replace(/\s+$/, "")}\n\n${preserved}\n\n${AGENTS_MARKER}\n`;
          }
        }
      }
    }
  }
  atomicWrite(file, body);
  return file;
}

function allowedArtifacts(state: RequirementState): ArtifactKind[] {
  const stage = state.stage;
  switch (stage) {
    case "clarifying":
    case "clarification_review":
      return ["clarification", "feasibility"];
    case "simple_design":
    case "simple_review":
      // A review round that asks for changes is closed by re-submitting the merged design version
      // it reviews; without this the author cannot change the hash the findings are bound to.
      return ["simple-design"];
    case "design_p1":
    case "design_p1_review":
      return ["design-p1"];
    case "design_p2":
    case "design_p2_review":
      return ["design-p2"];
    case "development":
      return [
        "dev-report",
        "agents-guide",
        "hotfix-note",
        // TODO 49: optional left shift allows the isolated req-tester to submit test-plan here.
        ...(leftShiftInProgress(state) || (state.testDesignLeftShift && state.testDesignPhase === "design-isolation")
          ? ["test-plan" as const]
          : []),
      ];
    case "code_review":
      // Rework after a code-review finding updates the development report in place, and a CR-10
      // finding about the repository guide must be closable by re-submitting agents-guide here.
      return ["dev-report", "agents-guide"];
    case "test_design":
      if (testDesignIsolationEnforced(state)) {
        // enforced: design-isolation assignment only submits test-plan; test-implementation
        // receives no deliverable (test-report is submitted in `testing`).
        return testDesignPhaseFor(state) === "design-isolation" ? ["test-plan"] : [];
      }
      return ["test-plan", "test-report"];
    case "test_code_review":
      // Neither stage gates AGENTS.md consistency, so the guide has nothing to rework here: the
      // allow-list stays exactly the test deliverables the stage authors.
      return testDesignIsolationEnforced(state) ? ["test-report"] : ["test-plan", "test-report"];
    case "testing":
      // `testing` also runs the AGENTS.md consistency gate (CR-10), so the same re-submission rule
      // applies there: an out-of-sync guide would otherwise be unfixable inside the stage.
      return testDesignIsolationEnforced(state)
        ? ["test-report", "agents-guide"]
        : ["test-plan", "test-report", "agents-guide"];
    default:
      return [];
  }
}

/**
 * Validate author, stage allow-list, content/data and the artifact validator for a state.
 *
 * OPT-01 branches:
 * - only `content`: validated as-is (a structured block triggers deep consistency + marker checks);
 * - only `data`: validated as a payload and rendered Markdown+block by the plugin;
 * - both: the full semantic model of `content` (structured block payload, or legacy Markdown parse)
 *   is deep-compared with `data` (`ERR-007`), not just ID sets.
 */
function validateSubmission(
  state: RequirementState,
  context: { agent: string; sessionID: string },
  input: { kind: ArtifactKind; content?: string; data?: unknown },
  runtime?: IsolationPolicyRuntime,
): { validation: ReturnType<typeof validateArtifact>; content: string } {
  const leftShiftPlan = input.kind === "test-plan" && leftShiftInProgress(state);
  const author = leftShiftPlan ? ROLE.tester : STAGE_META[state.stage].author;
  if (!author) throw new Error(`当前阶段 ${state.stage} 不接收交付件。`);
  assertRole(context, [author]);
  if (!leftShiftPlan) assertStageAuthor(state, context.agent as typeof author);
  if (
    input.kind === "test-plan" &&
    testDesignIsolationEnforced(state) &&
    (state.stage === "test_design" || leftShiftPlan)
  ) {
    if (testDesignPhaseFor(state) === "test-implementation") {
      throw new Error(
        "[ERR-TEST-075] 测试计划已冻结（当前为 test-implementation 子阶段）：测试实现者不得修改/重新提交 test-plan；如需修改请主控 req_test_design(reopen_plan)。",
      );
    }
    const assignment = assertDesignIsolationAssignment(state, context, runtime);
    const basisBlockers = testBasisBlockers(state, context.agent, assignment.assignmentId);
    if (basisBlockers.length > 0) throw new Error(basisBlockers.join("\n"));
  } else if (input.kind === "test-plan" && testDesignIsolationEnforced(state)) {
    throw new Error(
      `[ERR-TEST-075] 当前阶段 ${state.stage} 不允许提交 test-plan（计划冻结后只能通过 req_test_design(reopen_plan) 修改）。`,
    );
  }
  const allowed = allowedArtifacts(state);
  if (!allowed.includes(input.kind)) {
    throw new Error(
      `当前阶段 ${state.stage} 只允许提交：${allowed.join("、") || "(无)"}；收到 ${input.kind}。`,
    );
  }
  const hasData = input.data !== undefined && input.data !== null;
  const hasContent = typeof input.content === "string" && input.content.trim().length > 0;
  if (!hasData && !hasContent) {
    throw new Error(
      "[ERR-ART-007] 交付件必须提供 content（Markdown）或 data（结构化 payload）至少一个。",
    );
  }
  if (hasData && (typeof input.data !== "object" || Array.isArray(input.data))) {
    throw new Error("[ERR-ART-005] data 必须是结构化 payload 对象（对应 kind 的 payload）。");
  }
  let content = hasContent ? (input.content as string) : "";
  if (hasData) {
    const data = input.data as Record<string, unknown>;
    if (hasContent) {
      const block = parseStructuredArtifact(content, input.kind);
      if (block.present && block.issues.length > 0) {
        throw new Error(
          `[${block.issues[0].code}] ${block.issues[0].message}`,
        );
      }
      const contentModel = block.envelope
        ? block.envelope.payload
        : parseArtifactMarkdown(input.kind, bodyWithoutStructuredParts(content));
      const diffs = diffArtifactSemantics(
        input.kind,
        contentModel as never,
        data as never,
      );
      if (diffs.length > 0) {
        throw new Error(
          `[ERR-ART-007] data 与 content 语义不一致（比较完整语义模型，非仅 ID）：${formatSemanticDiffs(diffs)}`,
        );
      }
    } else {
      const shape = validatePayloadShape(input.kind, data);
      if (shape.length > 0) {
        throw new Error(`[ERR-ART-005] data 形状非法：${shape.join("；")}`);
      }
      content = renderArtifact(input.kind, data as never);
    }
  }
  if (input.kind === "test-report" && isWorkflowV2(state)) {
    // TODO 17/F8: §9 is auto-rendered from state.defects + state.evidence; hand-edited auto
    // sections (contentHash mismatch) are rejected, fresh submissions get the rendered section.
    const tampered = defectSectionIntegrityBlockers(state, content);
    if (tampered.length > 0) throw new Error(tampered.join("\n"));
    content = applyDefectRegressionSection(content, state).markdown;
  }
  const validation = validateArtifact(input.kind, content, state);
  return { validation, content };
}

export async function artifactAction(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: {
    requirementId?: string;
    kind: ArtifactKind;
    content?: string;
    data?: unknown;
    dryRun?: boolean;
    overwrite?: "merge" | "replace";
    runtime?: IsolationPolicyRuntime;
  },
): Promise<string> {
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  const entry = loadState(controlDir, id);
  if (input.dryRun) {
    // dry-run is read-only: validate against the current state without taking the write lock.
    // Never fail-fast: failures return the full preflight report (same implementation as submit).
    const dryState = JSON.parse(JSON.stringify(entry)) as RequirementState;
    const prepared = validateSubmission(dryState, context, input, input.runtime);
    const structured = parseStructuredArtifact(prepared.content, input.kind).present;
    const report = preflightArtifact(entry, input.kind, prepared.content, { state: entry });
    if (!report.ok) {
      const errors = report.issues.filter((item) => item.severity === "error").length;
      const body = formatPreflightReport(report).split("\n").slice(1).join("\n");
      return `预检未通过（dry-run，未写入，共 ${errors} 项）：\n${body}`;
    }
    return [
      "校验通过（dry-run，未写入）。",
      `- 格式：${structured ? "structured（payload schemaVersion=1）" : "markdown（遗留）"}`,
      formatValidation(prepared.validation),
      "",
      `协议：${protocolSummaryLine(report.protocols.map((item) => item.id))}`,
      `rulesDigest：${report.rulesDigest}`,
      ...(report.issues.length
        ? ["提示：", ...report.issues.map((item) => `- [${item.code}] ${item.message}`)]
        : []),
    ].join("\n");
  }
  const entryStage = entry.stage;
  let rollback: (() => void) | undefined;
  try {
    return await withState(
      controlDir,
      id,
      {
        actor: context.agent,
        action: "artifact.submit",
        detail: {
          kind: input.kind,
          ...(input.kind === "agents-guide" && input.overwrite === "replace"
            ? { overwrite: "replace" }
            : {}),
        },
      },
      (current) => {
      // Everything that depends on mutable state is re-checked inside the lock: a concurrent
      // review/advance (or CR) may have changed the stage, author, upstream artifacts or the
      // frozen clarification hash while this submission was waiting.
      if (current.stage !== entryStage && !allowedArtifacts(current).includes(input.kind)) {
        throw new Error(
          `[ERR-ART-021] 交付件提交阶段已变化：入口阶段 ${entryStage}，当前阶段 ${current.stage}，交付件 ${input.kind} 在当前阶段不被接受。`,
        );
      }
      const prepared = validateSubmission(current, context, input, input.runtime);
      const { validation, content } = prepared;
      const report = preflightArtifact(current, input.kind, prepared.content, { state: current });
      if (!report.ok) {
        throw new Error(formatPreflightReport(report));
      }
      if (
        input.kind === "clarification" &&
        current.scope.frozen &&
        current.scope.clarificationHash
      ) {
        const hash = sha256(content);
        const openChange = current.changes.some((change) => change.status === "open");
        if (hash !== current.scope.clarificationHash && !openChange) {
          throw new Error(
            "范围已冻结，澄清件内容发生变化。请先由主控发起变更请求（req_change），再修改澄清件。",
          );
        }
      }
      let feasibilityStaleNote = "";
      if (input.kind === "feasibility" && isWorkflowV2(current) && current.scope.frozen) {
        const hashes = computeFeasibilityHashes(content);
        const changedHash =
          (current.scope.feasibilityHash &&
            current.scope.feasibilityHash !== hashes.feasibilityHash) ||
          (current.scope.conditionsHash &&
            current.scope.conditionsHash !== hashes.conditionsHash);
        if (changedHash) {
          current.scope.frozen = false;
          current.scope.staleReason = "feasibility-changed";
          current.feasibility.confirmedByReviewer = false;
          feasibilityStaleNote =
            "[ERR-CLAR-062] 可行性/条件在范围冻结后发生变化：范围冻结与已有评审已失效，需重新调用 req_scope_confirm 并重新评审。";
        }
      }
      // Write artifact first, then AGENTS.md, then register in state. On any failure restore the
      // previous files (best effort) so the disk and the state registration stay consistent.
      const artifactPath = artifactFile(current.controlDir, current.id, input.kind);
      const previousArtifact = existsSync(artifactPath) ? readText(artifactPath) : undefined;
      const agentsGuidePath = resolveInside(current.codeDir, "AGENTS.md").absolute;
      const previousAgents =
        input.kind === "agents-guide" && existsSync(agentsGuidePath)
          ? readText(agentsGuidePath)
          : undefined;
      // `restoreFiles` undoes the file writes both on an in-callback failure and if the state save
      // itself fails after the callback returned (the caller's catch invokes it).
      const restoreFiles = (): void => {
        try {
          if (previousArtifact !== undefined) atomicWrite(artifactPath, previousArtifact);
          else removeFileIfExists(artifactPath);
        } catch {
          // best-effort rollback
        }
        if (input.kind === "agents-guide") {
          try {
            if (previousAgents !== undefined) atomicWrite(agentsGuidePath, previousAgents);
            else removeFileIfExists(agentsGuidePath);
          } catch {
            // best-effort rollback
          }
        }
      };
      rollback = restoreFiles;
      let written: { path: string; sha256: string };
      let writtenGuide: string | undefined;
      try {
        written = writeArtifact(current.controlDir, current.id, input.kind, content);
        if (input.kind === "agents-guide") {
          writtenGuide = writeAgentsGuide(current, content, {
            previousRegistered: previousArtifact,
            overwrite: input.overwrite,
          });
        }
        if (input.kind === "hotfix-note") {
          const authorization = parseHotfixAuthorization(content, current);
          if (authorization) {
            const records = current.confirmations ?? [];
            const cited = records.find(
              (record) => record.confirmationId === authorization.confirmationId,
            );
            if (cited && cited.kind === "hotfix-authorization" && cited.target.ref === current.id) {
              current.hotfixAuthorization = {
                confirmationId: cited.confirmationId,
                source: cited.source === "plugin-ask" ? "plugin-ask" : "lead-attested",
                trustLevel: cited.trustLevel,
                confirmedBy: cited.confirmedBy,
                confirmedAt: cited.answeredAt,
                ...(cited.questionId ? { questionId: cited.questionId } : {}),
              };
            } else {
              // The cited id is not a plugin-issued record: record an explicit lead-attested
              // confirmation (never claimed as host-ui-answered) and keep the raw id in the note.
              const pending = {
                mode: "lead" as const,
                kind: "hotfix-authorization" as const,
                target: { type: "hotfix" as const, ref: current.id },
                highRisk: true,
                summary: `热修授权（hotfix-note 记录）`,
                questionDigest: "",
                stateDigest: "",
                nonce: "",
                answer: `热修授权 ${current.id}`,
                confirmedBy: authorization.confirmedBy?.trim() || current.proposer,
                answeredAt: authorization.confirmedAt || nowIso(),
                identityVerified: false as const,
                note: `hotfix-note 提供的 confirmationId=${authorization.confirmationId} 未命中插件签发记录，已按主控代录（lead-attested）降级记录并计入 GA 残余风险`,
              };
              const record = finalizeConfirmation(current, context, pending, `hotfix:${current.id}`);
              current.hotfixAuthorization = {
                confirmationId: record.confirmationId,
                source: "lead-attested",
                trustLevel: "lead-attested",
                confirmedBy: record.confirmedBy,
                confirmedAt: record.answeredAt,
                ...(authorization.questionId ? { questionId: authorization.questionId } : {}),
              };
            }
          }
        }
        const parsedBlock = parseStructuredArtifact(content, input.kind);
        const marker = parseGeneratedMarkers(content)[0];
        const version = allocateArtifactVersion(current, input.kind);
        if (input.kind === "simple-design" && isWorkflowV2(current) && current.clarificationPacket) {
          const activePacket = currentPacket(current);
          if (activePacket) supersedeCurrentPacket(current, `simple-design-v${version}`, nowIso());
        }
        const activePacket = currentPacket(current);
        const record = {
          kind: input.kind,
          path: written.path,
          sha256: written.sha256,
          submittedAt: nowIso(),
          submittedBy: context.agent,
          version,
          format: (parsedBlock.present ? "structured" : "markdown") as "structured" | "markdown",
          ...(parsedBlock.present ? { schemaVersion: 1 } : {}),
          ...(marker
            ? {
                generated: {
                  schemaVersion: marker.schemaVersion,
                  semanticHash: marker.semanticHash,
                },
              }
            : {}),
          ...(activePacket
            ? {
                inputPacketVersion: activePacket.packetVersion,
                inputSemanticHash: activePacket.semanticHash,
                packetVersion: activePacket.packetVersion,
              }
            : {}),
        };
        appendArtifactRecord(current, record);
        if (input.kind === "test-report" && isWorkflowV2(current)) {
          // TODO 17/F8: store the rendered section hash/version alongside the submitted report.
          const rendered = renderDefectRegressionSection(current);
          current.defectReportRenderHash = rendered.renderHash;
          current.defectReportVersion = current.defectReportVersion ?? 1;
          current.defectReportRender = {
            artifactHash: written.sha256,
            sectionHash: rendered.contentHash,
            renderHash: rendered.renderHash,
            version: rendered.version,
            at: nowIso(),
          };
        }
        if (
          input.kind === "clarification" ||
          input.kind === "design-p1" ||
          input.kind === "design-p2" ||
          input.kind === "simple-design"
        ) {
          // TODO 83/M1: every design artifact submission records a new DesignRevision (content hash)
          // inside the same state transaction; old evidence becomes bound to the previous revision.
          const revision = recordDesignRevision(current, input.kind, context.agent);
          if (revision) {
            appendEvent(current.controlDir, current.id, {
              at: nowIso(),
              actor: context.agent,
              action: "design.revision.recorded",
              stage: current.stage,
              revision: current.revision,
              detail: {
                designRevision: revision.id,
                designHash: revision.designHash,
                kind: input.kind,
                artifactVersion: version,
              },
            });
          }
        }
        if (input.kind === "clarification" || input.kind === "simple-design") {
          if (
            current.nfrApplicability &&
            (current.nfrApplicability.artifactHash !== written.sha256 ||
              current.nfrApplicability.artifactVersion !== version)
          ) {
            invalidateNfrApplicability(current, "artifact-changed", nowIso());
            appendEvent(current.controlDir, current.id, {
              at: nowIso(),
              actor: context.agent,
              action: "nfr.applicability.invalidated",
              stage: current.stage,
              revision: current.revision,
              detail: { reason: "artifact-changed", kind: input.kind, version },
            });
          }
        }
        if (input.kind === "test-plan" && testDesignIsolationEnforced(current)) {
          // Freeze inside the same state lock: re-verify the isolated assignment + policy before
          // writing the frozen record, then release the policy and close the assignment.
          const assignment = assertDesignIsolationAssignment(current, context, input.runtime);
          const basisBlockers = testBasisBlockers(current, context.agent, assignment.assignmentId);
          if (basisBlockers.length > 0) throw new Error(basisBlockers.join("\n"));
          const planIds = planIdsFromMarkdown(content);
          const catalog = buildCatalog(designBasisInput(current));
          current.testPlanFrozenHash = written.sha256;
          current.testPlanFrozenAt = nowIso();
          current.testPlanFrozenBy = "req-tester";
          current.testPlanFrozenAssignmentId = assignment.assignmentId;
          current.testPlanFrozenVersion = version;
          current.testPlanFrozenBasisHash = designBasisDigest(current);
          current.testPlanFrozenCatalogDigest = catalog.digest;
          current.testPlanFrozenTdpIds = planIds.tdpIds;
          current.testPlanFrozenTcIds = planIds.tcIds;
          const release = releaseAssignmentPolicy(assignment, input.runtime);
          assignment.status = "closed";
          assignment.closedReason = "frozen";
          assignment.closedAt = nowIso();
          assignment.exitVerified = release.released;
          assignment.exitAt = nowIso();
          if (!release.released) assignment.exitNote = release.reason ?? "策略释放失败";
          current.testDesignPhase = "test-implementation";
          current.testDesignAssignmentId = undefined;
          appendEvent(current.controlDir, current.id, {
            at: nowIso(),
            actor: context.agent,
            action: "test.plan.frozen",
            stage: current.stage,
            revision: current.revision,
            detail: {
              hash: written.sha256,
              version,
              assignmentId: assignment.assignmentId,
              basisHash: current.testPlanFrozenBasisHash,
              catalogDigest: catalog.digest,
              tcIds: planIds.tcIds,
            },
          });
          appendEvent(current.controlDir, current.id, {
            at: nowIso(),
            actor: context.agent,
            action: "test.design.assignment.closed",
            stage: current.stage,
            revision: current.revision,
            detail: {
              assignmentId: assignment.assignmentId,
              reason: "frozen",
              exitVerified: release.released,
              sessionID: assignment.sessionID,
              policyDigest: assignment.toolPolicy?.policyDigest,
              attestation: assignment.toolPolicy?.attestation,
            },
          });
        }
        if (input.kind === "clarification" || input.kind === "simple-design") {
          // TODO 52: sync the NFR-ID ledger under the same lock (IDs are never reused; indicator
          // text changes extend aliases; deletions without a CR stay active and fail validation).
          const nfrKind = input.kind === "simple-design" ? "simple-design" : "clarification";
          const nfrTable = parseNfrRows(content, nfrKind);
          if (nfrTable.hasIdColumn) {
            syncNfrIdLedger(current, nfrCurrentEntries(nfrTable.rows));
          }
        }
        if (input.kind === "test-plan" && current.baseCommit) {
          try {
            current.testCodeFingerprint = testCodeFingerprint(
              current.codeDir,
              current.baseCommit,
            );
          } catch {
            current.testCodeFingerprint = "no-test-code";
          }
        }
        if (
          input.kind === "design-p1" ||
          input.kind === "design-p2" ||
          input.kind === "simple-design" ||
          input.kind === "test-plan"
        ) {
          writeTraceability(current);
        }
      } catch (error) {
        restoreFiles();
        throw error;
      }
      // Documents are process artifacts: mirror them locally under docs/<id>/ for reading only.
      // They are never committed to git.
      const version = current.artifacts[input.kind]?.version ?? 1;
      const docLine = syncRequirementDocs(current);
      return [
        `已提交 ${input.kind}。`,
        `- 路径：${written.path}`,
        `- 哈希：${written.sha256}`,
        `- 版本：${version}`,
        `- 格式：${parseStructuredArtifact(content, input.kind).present ? "structured（payload schemaVersion=1）" : "markdown（遗留）"}`,
        current.stage !== entryStage
          ? `- 阶段已变化：${entryStage} → ${current.stage}（已按当前阶段重新校验）`
          : "",
        feasibilityStaleNote ? `- ${feasibilityStaleNote}` : "",
        isWorkflowV2(current)
          ? `- 澄清包：${packetSummaryLine(current)}`
          : "",
        input.kind === "agents-guide" && input.overwrite === "replace"
          ? "- 已按 overwrite=replace 显式覆盖 AGENTS.md（事件已记录）。"
          : "",
        writtenGuide ? `- 已写入代码目录根：${writtenGuide}` : "",
        writtenGuide ? "- 请提交 AGENTS.md 后再运行 req_verify。" : "",
        docLine,
        validation.warnings.length
          ? `- 警告：\n${validation.warnings.map((item) => `  - ${item}`).join("\n")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n");
      },
    );
  } catch (error) {
    // If the state save failed after the files were written, restore them so the disk does not
    // claim a registration that never happened.
    rollback?.();
    throw error;
  }
}
