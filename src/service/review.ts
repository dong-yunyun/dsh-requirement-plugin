import type {
  ChecklistResult,
  Finding,
  FindingCategory,
  Observation,
  RequirementState,
  ReviewChecklistItem,
  ReviewDecision,
  ReviewSubmission,
  Role,
  Severity,
  Stage,
} from "../types.js";
import type { ChangeBatch } from "../change-batch.js";
import type { ChecklistItem } from "../constants.js";
import {
  checklistForStage,
  REVIEW_STAGES,
  ROLE,
  ROLE_LABEL,
  STAGE_META,
  testDesignIsolationEnforced,
  testDesignPhaseFor,
} from "../constants.js";
import {
  appendEvent,
  latestReview,
  loadState,
  nextFindingId,
  nextObservationId,
  nextReviewRound,
  openFindings,
  readArtifact,
  resolveRequirementId,
  withState,
  writeGenerated,
} from "../store.js";
import { executionMode, nowIso, readText, sha256 } from "../util.js";
import {
  artifactHash,
  canAdvance,
  currentReviewHash,
  formatAdvanceCheck,
  nextStage,
} from "../gates.js";
import { syncDeferredBaseline } from "../baseline-policy.js";
import {
  codeFingerprint,
  head,
  testCodeFingerprint,
  isGitRepo,
} from "../git.js";
import { reviewScopeHash } from "../review-scope.js";
import { syncRequirementDocs } from "../docsync.js";
import {
  assertLeadSession,
  assertRole,
  assertStage,
  reviewMarkdown,
  statusText,
} from "./common.js";
import { assertReviewInput, buildReviewMaterial } from "./review-input.js";
import {
  currentPacket,
  packetSummaryLine,
  recordClarificationPacket,
} from "../clarification-packet.js";
import { applyAssessmentToOpenChange, applyChangeInvalidationPlan } from "../change-impact.js";
import { reportMismatch } from "../packet-change.js";
import { validateArtifact } from "../validation.js";
import { parseNfrRows, nfrCurrentEntries, syncNfrIdLedger } from "../nfr-registry.js";
import {
  assertFactsBoundToCurrentArtifacts,
  checklistItemApplicability,
  deriveApplicabilityFacts,
} from "../applicability-facts.js";
import {
  factValueFor,
  isVerifiableEvidence,
  validateNaReason,
} from "../review-evidence.js";
import { isWorkflowV2 } from "../workflow-version.js";
import type { ApplicabilityFacts, NfrChallengeRecord } from "../types.js";
import {
  evaluateNfrApplicability,
  nfrApplicabilityDesignReviewBlockers,
  nfrApplicabilityEnforced,
  nfrApplicabilityPrecheck,
  validateNfrChallenges,
} from "../nfr-applicability.js";
import { frozenPlanBlockers } from "../test-design-state.js";
import { testTcMappingBlockers } from "../test-tc-map.js";
import { requirementFile } from "../store.js";
import {
  closeReworkBatchIfDone,
  collectChangeBatches,
  kindForStage,
  openOrJoinBatch,
} from "../change-batch.js";

const VALID_CATEGORIES = new Set<FindingCategory>([
  "completeness",
  "ambiguity",
  "feasibility",
  "traceability",
  "reliability",
  "testability",
  "security",
  "maintainability",
  "nfr",
  "format",
  "wording",
]);

const VALID_SEVERITIES = new Set<Severity>(["blocker", "major", "minor"]);

function writeReviewFile(state: RequirementState, review: RequirementState["reviews"][number]): void {
  writeGenerated(
    state.controlDir,
    state.id,
    `reviews/${review.stage}-r${review.round}.md`,
    reviewMarkdown(state, review),
  );
}

function latestSubmission(
  review: RequirementState["reviews"][number],
  reviewer: Role,
): RequirementState["reviews"][number]["submissions"][number] | undefined {
  return review.submissions
    .filter((submission) => submission.reviewer === reviewer)
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))
    .at(-1);
}

function computeReviewStatus(
  review: RequirementState["reviews"][number],
  currentHash: string,
): RequirementState["reviews"][number]["status"] {
  let allApproved = true;
  for (const reviewer of review.requiredReviewers) {
    const submission = latestSubmission(review, reviewer);
    if (!submission) return "pending";
    if (submission.decision === "changes_requested") return "changes_requested";
    if (submission.decision !== "approved" || submission.artifactHash !== currentHash) {
      allApproved = false;
    }
  }
  return allApproved ? "approved" : "pending";
}

export type SubmittedChecklistItem = {
  id: string;
  item?: string;
  result: ChecklistResult;
  evidence: string;
  naReason?: string;
  applicabilityBasis?: string;
};

export interface ChecklistContext {
  mode: "legacy" | "v2";
  facts?: ApplicabilityFacts;
}

/**
 * A checklist evidence cell must point at something verifiable: a section marker (`#`, `§n`), a
 * path/line reference, a concrete file name with a known extension (e.g. `clarification.md`), a
 * line number (`第 N 行`), an evidence ID (`EV-001`) or a fingerprint (`sha256`). A bare word such
 * as "recommend" or "checked" no longer satisfies it.
 */
const VERIFIABLE_EVIDENCE =
  /[#：:\/]|§\s*\d|第\s*\d+\s*行|\b[\w./-]+\.(?:md|ts|tsx|js|jsx|mjs|cjs|json|ya?ml|txt|ps1|sh)\b|\b(?:sha256|EV-\d{3})\b/i;

/**
 * Enforce one stage's checklist coverage on a submitted checklist.
 *
 * Every required item must be present with a valid result and verifiable evidence; unknown IDs are
 * rejected. Exported so the same contract governs any list, not just the review stages — the tester's
 * TS-01..TS-17 list belongs to `test_design`, which has no review submission of its own.
 */
export function normalizeChecklist(
  requiredChecklist: ChecklistItem[],
  submittedChecklist: SubmittedChecklistItem[],
  ctx: ChecklistContext = { mode: "legacy" },
): ReviewChecklistItem[] {
  if (submittedChecklist.length === 0) {
    throw new Error(
      `评审必须提交结构化检查清单（${requiredChecklist.map((item) => item.id).join("、")}），不能用空泛摘要批准。`,
    );
  }
  const checklistById = new Map(submittedChecklist.map((item) => [item.id, item]));
  for (const id of checklistById.keys()) {
    if (!requiredChecklist.some((item) => item.id === id)) {
      throw new Error(`未知检查项 ID：${id}`);
    }
  }
  return requiredChecklist.map((required) => {
    const entry = checklistById.get(required.id);
    if (!entry) {
      throw new Error(`缺少检查项 ${required.id}：${required.item}`);
    }
    if (!["pass", "fail", "na"].includes(entry.result)) {
      throw new Error(`检查项 ${required.id} 的结果必须是 pass/fail/na。`);
    }
    const evidence = entry.evidence?.trim() ?? "";
    const verification = isVerifiableEvidence(evidence, { mode: ctx.mode });
    if (!verification.ok) {
      if (ctx.mode === "legacy") {
        throw new Error(
          `检查项 ${required.id} 缺少可核查证据；请引用文件、章节、行号或指纹，例如 clarification.md#功能原型。`,
        );
      }
      throw new Error(
        `[ERR-REV-053] 检查项 ${required.id} 缺少可核查证据（${verification.reason}）；请引用文件、章节、行号、实体 ID 或指纹。`,
      );
    }
    const isConditional = required.required === false;
    let verdict: "required" | "naAllowed" = "required";
    if (ctx.mode === "v2") {
      if (!ctx.facts) {
        throw new Error(
          "[ERR-REV-055] 缺少结构化适用性事实（ApplicabilityFacts），不能校验 NA/required。",
        );
      }
      verdict = checklistItemApplicability(required.id, ctx.facts);
    }
    const effectiveRequired = isConditional ? verdict === "required" : true;
    let extra: Partial<ReviewChecklistItem> = {};
    if (entry.result === "na") {
      if (required.naAllowed !== true || !required.naFactKey) {
        throw new Error(
          `[ERR-REV-050] 检查项 ${required.id} 为核心项，不允许 NA：${required.item}`,
        );
      }
      if (ctx.mode === "v2" && verdict === "required") {
        throw new Error(
          `[ERR-REV-056] 按当前结构化事实，检查项 ${required.id} 为必需，不允许 NA：${required.item}`,
        );
      }
      const factValue = ctx.facts
        ? factValueFor(ctx.facts, required.naFactKey)
        : "legacy";
      if (ctx.mode === "v2") {
        const naCheck = validateNaReason(entry.naReason, entry.applicabilityBasis, {
          naFactKey: required.naFactKey,
          factValue,
          factsDigest: ctx.facts!.factsDigest,
        });
        if (!naCheck.ok) {
          const code = /不一致/.test(naCheck.reason ?? "") ? "ERR-REV-057" : "ERR-REV-051";
          throw new Error(
            `[${code}] 检查项 ${required.id} 的 NA 不合格：${naCheck.reason}`,
          );
        }
      } else {
        const reason = String(entry.naReason ?? "").trim();
        const basis = String(entry.applicabilityBasis ?? "").trim();
        if (reason.length < 10 || basis.length < 8) {
          throw new Error(
            `[ERR-REV-051] 检查项 ${required.id} 填 NA 但缺少具体理由（≥10 字符）或适用性依据（≥8 字符）。`,
          );
        }
      }
      extra = {
        naReason: String(entry.naReason ?? "").trim(),
        applicabilityBasis: String(entry.applicabilityBasis ?? "").trim(),
        naFactKey: required.naFactKey,
        factValue,
        ...(ctx.facts ? { factsDigest: ctx.facts.factsDigest } : {}),
      };
    }
    return {
      id: required.id,
      item: required.item,
      result: entry.result as "pass" | "fail" | "na",
      evidence,
      required: effectiveRequired,
      ...extra,
    } as ReviewChecklistItem;
  });
}

export async function reviewSubmit(
  controlDir: string,
  context: {
    agent: string;
    sessionID: string;
    hostQuestions?: {
      probe(): { available: boolean; reason?: string };
      ask(input: Record<string, unknown>): Promise<{ answers: Array<{ id: string; selected: string[]; custom?: string }> }>;
    };
    callId?: string;
  },
  input: {
    requirementId?: string;
    stage: Stage;
    decision: ReviewDecision;
    summary: string;
    feasibilityConfirmed?: boolean;
    /** TODO 60/I4: post-approval re-review marker (records reviewRoundKind="post-approval-full"). */
    reReview?: boolean;
    checklist?: Array<{
      id: string;
      item?: string;
      result: "pass" | "fail" | "na";
      evidence: string;
      naReason?: string;
      applicabilityBasis?: string;
    }>;
    counterEvidence?: string;
    factsDigest?: string;
    findings?: Array<{
      severity: Severity;
      category: FindingCategory;
      location: string;
      description: string;
      suggestion: string;
    }>;
    observations?: Array<{
      location?: string;
      description: string;
      suggestion?: string;
      ownerRole?: Role | string;
      ownerStage?: Stage | string;
    }>;
    /** NFR applicability challenges (clarification_review / simple_review required reviewer only). */
    nfrApplicabilityChallenges?: Array<Partial<NfrChallengeRecord>>;
    nfrApplicabilityConfirmed?: boolean;
    nfrPriorityConfirmed?: boolean;
  },
): Promise<string> {
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  if (!REVIEW_STAGES.includes(input.stage)) {
    throw new Error(`不是评审阶段：${input.stage}`);
  }
  const requiredReviewers = STAGE_META[input.stage].reviewers ?? [];
  assertRole(context, requiredReviewers);
  const reviewer = context.agent as Role;
  if (
    (input.nfrApplicabilityChallenges !== undefined ||
      input.nfrApplicabilityConfirmed !== undefined ||
      input.nfrPriorityConfirmed !== undefined) &&
    input.stage !== "clarification_review" &&
    input.stage !== "simple_review"
  ) {
    throw new Error(
      `[ERR-REV-030] 仅 clarification_review/simple_review 的必需评审人可提交 NFR 挑战/确认字段（当前阶段 ${input.stage}）。`,
    );
  }
  const artifactKind = STAGE_META[input.stage].artifact;
  if (!artifactKind) throw new Error(`评审阶段 ${input.stage} 未配置交付件。`);
  if (!input.summary?.trim()) throw new Error("评审摘要不能为空。");

  // Light entry check for fast feedback; the authoritative checks run again inside the state lock.
  const entry = loadState(controlDir, id);
  assertStage(entry, [input.stage]);
  const entryHash = currentReviewHash(entry, input.stage, artifactKind);
  if (!entryHash) throw new Error("缺少被评审交付件，无法评审。");

  return withState(
    controlDir,
    id,
    {
      actor: context.agent,
      action: "review.submit",
      detail: { stage: input.stage, decision: input.decision },
    },
    (current) => {
      // Everything state-dependent is re-checked under the lock: stage, reviewer role, current
      // review hash, test-plan validation, checklist (mode worded) and the delivered material.
      if (current.stage !== input.stage) {
        throw new Error(
          `[ERR-REV-061] 评审提交期间阶段已变化：提交阶段 ${input.stage}，当前阶段 ${current.stage}；未写入任何评审记录。`,
        );
      }
      assertStage(current, [input.stage]);
      assertRole(context, requiredReviewers);
      const currentHash = currentReviewHash(current, input.stage, artifactKind);
      if (!currentHash) throw new Error("缺少被评审交付件，无法评审。");
      if (currentHash !== entryHash) {
        throw new Error(
          "[ERR-REV-061] 评审提交期间被评审内容发生变化（交付件或代码指纹），请重新取材料后再提交。",
        );
      }
      if (input.stage === "test_code_review") {
        // The test-code review is the review gate for the test design: a plan whose design-entry
        // coverage, existence tests or contract wiring is incomplete (or whose risks lack a human
        // acceptance) must not be approved here.
        const plan = readArtifact(current.controlDir, current.id, "test-plan");
        if (plan) {
          const check = validateArtifact("test-plan", plan, current);
          if (check.errors.length > 0) {
            throw new Error(
              `测试计划未通过设计条目覆盖/存在性/契约接线/风险升级校验，不能进入评审：\n${check.errors.map((error) => `- ${error}`).join("\n")}`,
            );
          }
        }
        if (testDesignIsolationEnforced(current)) {
          const blockers = [...frozenPlanBlockers(current), ...testTcMappingBlockers(current)];
          if (blockers.length > 0) {
            throw new Error(
              `[ERR-TEST-067] 冻结测试计划/TC 映射未满足，不能进入 test_code_review：\n- ${blockers.join("\n- ")}`,
            );
          }
        }
      }
      if (
        input.decision === "approved" &&
        (input.stage === "design_p1_review" || input.stage === "design_p2_review") &&
        nfrApplicabilityEnforced(current)
      ) {
        const kind = input.stage === "design_p1_review" ? "design-p1" : "design-p2";
        const content = readArtifact(current.controlDir, current.id, kind) ?? "";
        const blockers = nfrApplicabilityDesignReviewBlockers(
          current,
          content,
          input.stage === "design_p1_review" ? "design-p1" : "design-p2",
        );
        if (blockers.length > 0) {
          throw new Error(
            `[ERR-NFR-012] NFR 适用性结论继承/设计一致性校验未通过，不能批准：\n- ${blockers.join("\n- ")}`,
          );
        }
      }
      // The same mode-worded list the brief hands the reviewer, so the text it approved is the text
      // stored with the review.
      const requiredChecklist = checklistForStage(input.stage, executionMode(current));
      if (requiredChecklist.length === 0) {
        throw new Error(`评审阶段 ${input.stage} 未配置检查清单。`);
      }
      // J1: applicability is recomputed inside the lock from the current state/structured
      // artifacts; submitted NA reasons or claimed facts are never trusted.
      const checklistMode = isWorkflowV2(current) ? "v2" : "legacy";
      const facts = deriveApplicabilityFacts(current);
      if (checklistMode === "v2") {
        assertFactsBoundToCurrentArtifacts(facts, current);
        if (input.factsDigest && input.factsDigest !== facts.factsDigest) {
          throw new Error(
            "[ERR-REV-057] 提交的 factsDigest 与插件基于当前交付件重算的结构化事实不一致；请重新取材料。",
          );
        }
      }
      const normalizedChecklist = normalizeChecklist(
        requiredChecklist,
        input.checklist ?? [],
        { mode: checklistMode, facts },
      );
      const counterWarning =
        checklistMode === "v2" &&
        input.decision === "approved" &&
        (input.findings ?? []).length === 0 &&
        requiredChecklist.some((item) => item.counterProof === true) &&
        !String(input.counterEvidence ?? "").trim()
          ? "警告：高风险检查项在零发现批准时缺少反证说明（counterEvidence）；建议补充具体反证依据。"
          : undefined;
      if (input.decision === "approved") {
        const failed = normalizedChecklist.filter((item) => item.result === "fail");
        if (failed.length > 0) {
          throw new Error(
            `检查清单存在 fail 项，不能批准：${failed.map((item) => item.id).join("、")}。请提交 changes_requested。`,
          );
        }
        const requiredNotPass = normalizedChecklist.filter(
          (item) => item.required === true && item.result !== "pass",
        );
        if (requiredNotPass.length > 0) {
          throw new Error(
            `[ERR-REV-052] 批准时以下 required 检查项未 pass：${requiredNotPass.map((item) => item.id).join("、")}。请提交 changes_requested 或补齐后再批准。`,
          );
        }
      } else {
        const failed = normalizedChecklist.filter((item) => item.result === "fail");
        if (failed.length === 0) {
          throw new Error("changes_requested 至少需要一个检查项结果为 fail。");
        }
      }
      const observations = input.observations ?? [];
      const validRoles = new Set<string>(Object.keys(ROLE_LABEL));
      const validStages = new Set<string>(Object.keys(STAGE_META));
      for (const observation of observations) {
        if (!observation.description?.trim()) {
          throw new Error("非阻塞观察描述不能为空。");
        }
        if (!observation.location?.trim()) {
          throw new Error("非阻塞观察位置不能为空。");
        }
        if (!observation.suggestion?.trim()) {
          throw new Error("非阻塞观察建议不能为空。");
        }
        if (
          observation.ownerRole !== undefined &&
          !validRoles.has(String(observation.ownerRole))
        ) {
          throw new Error(`非阻塞观察负责人角色非法：${String(observation.ownerRole)}`);
        }
        if (
          observation.ownerStage !== undefined &&
          !validStages.has(String(observation.ownerStage))
        ) {
          throw new Error(`非阻塞观察承接阶段非法：${String(observation.ownerStage)}`);
        }
      }
      const findings = input.findings ?? [];
      if (input.decision === "approved" && findings.length > 0) {
        throw new Error("批准时不能同时新增意见。请先提交 changes_requested 并闭环后再批准。");
      }
      if (input.decision === "changes_requested" && findings.length === 0) {
        throw new Error("changes_requested 必须至少包含一条评审意见。");
      }
      for (const finding of findings) {
        if (!VALID_SEVERITIES.has(finding.severity)) {
          throw new Error(`非法严重级别：${finding.severity}`);
        }
        if (!VALID_CATEGORIES.has(finding.category)) {
          throw new Error(`非法意见类别：${finding.category}`);
        }
        if (finding.severity === "minor" && !["format", "wording"].includes(finding.category)) {
          throw new Error(
            "minor 只能用于格式/表达问题；实质问题必须使用 major 或 blocker。",
          );
        }
        if (!finding.description?.trim()) throw new Error("评审意见描述不能为空。");
        if (!finding.suggestion?.trim()) throw new Error("评审意见建议不能为空。");
        if (!finding.location?.trim()) throw new Error("评审意见位置不能为空。");
      }
      if (input.decision === "approved") {
        const open = openFindings(current, input.stage);
        if (open.length > 0) {
          throw new Error(
            `仍有 ${open.length} 条意见未闭环，不能批准：${open.map((item) => item.id).join("、")}`,
          );
        }
        if (input.stage === "clarification_review" && input.feasibilityConfirmed !== true) {
          throw new Error("澄清评审批准时必须显式确认可行性（feasibilityConfirmed=true）。");
        }
        if (input.stage === "simple_review" && input.feasibilityConfirmed !== true) {
          throw new Error("简易评审批准时必须显式确认可行性（feasibilityConfirmed=true）。");
        }
      }
      // Independence gate: the reviewer's preset has no file/shell tools, so the only material it
      // can have come from is the plugin's delivery. Require a complete, still-current delivery.
      // J6: rebuild the material inside the lock and compare its digest with the delivery record.
      const material = buildReviewMaterial(current, input.stage, reviewer);
      const materialDigest = sha256(material.text);
      const delivery = assertReviewInput(current, input.stage, reviewer, currentHash, {
        materialDigest,
      });
      let review = latestReview(current, input.stage);
      if (!review || review.artifactHash !== currentHash) {
        review = {
          stage: input.stage,
          round: nextReviewRound(current, input.stage),
          artifactKind,
          artifactHash: currentHash,
          requiredReviewers,
          submissions: [],
          findings: [],
          observations: [],
          status: "pending",
          startedAt: nowIso(),
          updatedAt: nowIso(),
        };
        current.reviews.push(review);
      }
      const ownerRole = STAGE_META[input.stage].author;
      if (!ownerRole) throw new Error(`评审阶段 ${input.stage} 未配置作者角色。`);
      const createdFindingIds: string[] = [];
      for (const finding of findings) {
        const entry: Finding = {
          id: nextFindingId(current),
          stage: input.stage,
          severity: finding.severity,
          category: finding.category,
          location: finding.location.trim(),
          description: finding.description.trim(),
          suggestion: finding.suggestion.trim(),
          ownerRole,
          status: "open",
          artifactHashAtFinding: currentHash,
          raisedBy: reviewer,
          raisedAt: nowIso(),
        };
        review.findings.push(entry);
        createdFindingIds.push(entry.id);
      }
      review.observations = review.observations ?? [];
      const createdObservationIds: string[] = [];
      for (const observation of observations) {
        const entry: Observation = {
          id: nextObservationId(current),
          stage: input.stage,
          ownerRole: (observation.ownerRole as Role | undefined) ?? ownerRole,
          // Omitted ownerStage means the observation closes in the current stage; an explicit
          // later ownerStage carries it forward to that stage (TODO #37).
          ownerStage: (observation.ownerStage as Stage | undefined) ?? input.stage,
          location: observation.location!.trim(),
          description: observation.description.trim(),
          suggestion: observation.suggestion!.trim(),
          status: "open",
          raisedBy: reviewer,
          raisedAt: nowIso(),
        };
        review.observations.push(entry);
        createdObservationIds.push(entry.id);
      }
      // TODO 26/OPT-08: changes_requested opens/joins the stage's rework batch (review-rework /
      // test-rework) with this round's findings and observations; closures are synced by
      // req_finding. Role boundaries and gates are unchanged.
      const reworkKind = kindForStage(input.stage);
      if (input.decision === "changes_requested" && reworkKind) {
        const existing = collectChangeBatches(current).find(
          (batch) => batch.kind === reworkKind && batch.stage === input.stage && !batch.closedAt,
        );
        const batch = openOrJoinBatch(
          current,
          reworkKind,
          input.stage,
          [
            ...createdFindingIds.map((ref) => ({
              ref,
              kind: "finding" as const,
              status: "open" as const,
              addedAt: nowIso(),
            })),
            ...createdObservationIds.map((ref) => ({
              ref,
              kind: "observation" as const,
              status: "open" as const,
              addedAt: nowIso(),
            })),
          ],
          "local",
          context.agent,
        );
        appendEvent(current.controlDir, current.id, {
          at: nowIso(),
          actor: reviewer,
          action: existing && existing.id === batch.id ? "batch.item-added" : "batch.opened",
          stage: current.stage,
          revision: current.revision,
          detail: {
            batchId: batch.id,
            kind: batch.kind,
            items: [...createdFindingIds, ...createdObservationIds],
          },
        });
      }
      let nfrSubmissionFields: Partial<ReviewSubmission> = {};
      if (
        (input.stage === "clarification_review" || input.stage === "simple_review") &&
        nfrApplicabilityEnforced(current)
      ) {
        const nfrKind = input.stage === "simple_review" ? "simple-design" : "clarification";
        const content = readArtifact(current.controlDir, current.id, nfrKind) ?? "";
        const artifactSha = sha256(content);
        const artifactVersion = current.artifacts[nfrKind]?.version ?? 0;
        const priorChallenges = review.submissions
          .filter(
            (submission) =>
              submission.reviewer === reviewer &&
              submission.artifactHash === currentHash &&
              Array.isArray(submission.nfrApplicabilityChallenges),
          )
          .flatMap((submission) => submission.nfrApplicabilityChallenges ?? []);
        const validated = validateNfrChallenges({
          stage: input.stage,
          reviewer,
          requiredReviewers,
          artifactHash: artifactSha,
          challenges: input.nfrApplicabilityChallenges ?? [],
          decision: input.decision,
          rows: [],
          mode: "some",
        });
        if (validated.errors.length > 0) {
          throw new Error(`[ERR-NFR-010] NFR 挑战记录不合规：\n- ${validated.errors.join("\n- ")}`);
        }
        const mergedChallenges = [...priorChallenges, ...validated.normalized];
        if (input.decision === "approved") {
          const requirementMd = readText(
            requirementFile(current.controlDir, current.id, "requirement.md"),
          );
          const precheck = nfrApplicabilityPrecheck({
            requirementMarkdown: requirementMd,
            ...(nfrKind === "simple-design"
              ? { simpleDesignMarkdown: content }
              : { clarificationMarkdown: content }),
            designP1Markdown: readArtifact(current.controlDir, current.id, "design-p1") ?? "",
            designP2Markdown: readArtifact(current.controlDir, current.id, "design-p2") ?? "",
          });
          const artifactCheck = validateArtifact(nfrKind, content, current);
          const requirements = (artifactCheck.data?.requirements as string[] | undefined) ?? [];
          const evaluated = evaluateNfrApplicability({
            artifactKind: nfrKind,
            artifactMarkdown: content,
            artifactHash: artifactSha,
            artifactVersion,
            sourceMode: executionMode(current),
            requirements,
            precheck,
            challenges: mergedChallenges,
            reviewerRole: reviewer,
            confirmation: {
              nfrApplicabilityConfirmed: input.nfrApplicabilityConfirmed,
              nfrPriorityConfirmed: input.nfrPriorityConfirmed,
            },
            challengeProfile: "full",
          });
          if (evaluated.errors.length > 0 || !evaluated.record) {
            throw new Error(
              `[ERR-REV-031] NFR 适用性结论未成立，不能批准：\n- ${evaluated.errors.join("\n- ")}\n请按上述缺口修改交付件（或补充逐类挑战/确认）后重新取材料并提交。`,
            );
          }
          current.nfrApplicability = evaluated.record;
          appendEvent(current.controlDir, current.id, {
            at: nowIso(),
            actor: reviewer,
            action: "nfr.applicability.confirmed",
            stage: current.stage,
            revision: current.revision,
            detail: {
              mode: evaluated.record.mode,
              artifactHash: artifactSha,
              artifactVersion,
              confirmedBy: evaluated.record.confirmation.confirmedBy,
              challengeCount: evaluated.record.challenges.length,
              challengeProfile: evaluated.record.challengeProfile,
            },
          });
        }
        nfrSubmissionFields = {
          ...(validated.normalized.length > 0
            ? { nfrApplicabilityChallenges: validated.normalized }
            : {}),
          ...(input.nfrApplicabilityConfirmed === true
            ? { nfrApplicabilityConfirmed: true }
            : {}),
          ...(input.nfrPriorityConfirmed === true ? { nfrPriorityConfirmed: true } : {}),
        };
      }
      const code =
        input.stage === "code_review" && current.baseCommit
          ? codeFingerprint(current.codeDir, current.baseCommit)
          : undefined;
      const testCode =
        input.stage === "test_code_review" && current.baseCommit
          ? testCodeFingerprint(current.codeDir, current.baseCommit)
          : undefined;
      // TODO 60/I4: record the review-scope hash at approval time so later stages can detect drift.
      let scopeHash: string | undefined;
      if (
        (input.stage === "code_review" || input.stage === "test_code_review") &&
        current.baseCommit
      ) {
        try {
          scopeHash = reviewScopeHash(current, input.stage);
        } catch {
          scopeHash = undefined;
        }
      }
      const approvedHead = isGitRepo(current.codeDir) ? head(current.codeDir) : undefined;
      review.submissions.push({
        reviewer,
        decision: input.decision,
        summary: input.summary.trim(),
        submittedAt: nowIso(),
        artifactHash: currentHash,
        codeFingerprint: code,
        testCodeFingerprint: testCode,
        ...(scopeHash ? { scopeHash } : {}),
        ...(approvedHead ? { approvedHead } : {}),
        reviewRoundKind: input.reReview ? "post-approval-full" : "initial",
        feasibilityConfirmed: input.feasibilityConfirmed,
        findingIds: createdFindingIds,
        ...(createdObservationIds.length > 0
          ? { observationIds: createdObservationIds }
          : {}),
        checklist: normalizedChecklist,
        inputDigest: delivery.digest,
        factsDigest: facts.factsDigest,
        ...(delivery.materialVersion ? { materialVersion: delivery.materialVersion } : {}),
        ...(currentPacket(current)
          ? {
              packetVersion: currentPacket(current)!.packetVersion,
              packetSemanticHash: currentPacket(current)!.semanticHash,
            }
          : {}),
        ...(input.counterEvidence?.trim()
          ? { counterEvidence: input.counterEvidence.trim() }
          : {}),
        ...nfrSubmissionFields,
      });
      review.updatedAt = nowIso();
      let simplePacketLine = "";
      if (input.decision === "approved" && input.stage === "simple_review") {
        // K2 simple mode: approval freezes the merged design as a ClarificationPacket and classifies
        // its change relative to the previous packet (K11).
        const simpleDesign = readArtifact(current.controlDir, current.id, "simple-design") ?? "";
        const packetResult = recordClarificationPacket(current, {
          simpleDesignMd: simpleDesign,
          frozenBy: reviewer,
          at: nowIso(),
          ...(current.changes.some((change) => change.status === "open")
            ? {
                reported: {
                  source: "cr-impact" as const,
                  value: current.changes.find((change) => change.status === "open")?.reportedImpact,
                },
              }
            : {}),
        });
        simplePacketLine = `冻结澄清包：packetVersion=v${packetResult.record.packetVersion} semanticHash=${packetResult.record.semanticHash.slice(0, 12)} packetHash=${packetResult.record.packetHash.slice(0, 12)}`;
        if (packetResult.assessment) {
          const assessment = packetResult.assessment;
          const mismatch = reportMismatch(assessment);
          if (current.changes.some((change) => change.status === "open")) {
            const outcome = applyAssessmentToOpenChange(current, assessment, { at: nowIso() });
            simplePacketLine += `；变更分类=${assessment.changeClass}（${assessment.domains.join("、") || "无"}，${assessment.impactClass}）；失效：交付件 ${outcome.applied.supersededArtifacts.map((item) => `${item.kind}@v${item.version}`).join("、") || "无"}，评审 ${outcome.applied.supersededReviewRounds.map((item) => `${item.stage}@r${item.round}`).join("、") || "无"}`;
          } else if (
            assessment.changeClass === "semantic" &&
            assessment.domains.some((domain) => domain !== "questions")
          ) {
            const applied = applyChangeInvalidationPlan(
              current,
              assessment.invalidation,
              `packet-v${packetResult.record.packetVersion}`,
              nowIso(),
            );
            simplePacketLine += `；语义失效：交付件 ${applied.supersededArtifacts.map((item) => `${item.kind}@v${item.version}`).join("、") || "无"}，评审 ${applied.supersededReviewRounds.map((item) => `${item.stage}@r${item.round}`).join("、") || "无"}`;
          }
          if (mismatch) simplePacketLine += `\n- [ERR-CLAR-066] ${mismatch.message}`;
        }
        // The packet is now active: the review hash used by gates includes its domain hashes, so
        // bind the approval to that final hash rather than the pre-packet one.
        const finalHash = currentReviewHash(current, input.stage, artifactKind) ?? currentHash;
        review.artifactHash = finalHash;
        const lastSubmission = review.submissions[review.submissions.length - 1];
        if (lastSubmission) lastSubmission.artifactHash = finalHash;
      }
      review.status = computeReviewStatus(review, review.artifactHash);
      if (
        input.decision === "approved" &&
        (input.stage === "clarification_review" || input.stage === "simple_review")
      ) {
        // TODO 52: approval is the second sync point for the NFR-ID ledger (retires IDs removed
        // under an open CR); validation already rejected any unapproved deletion.
        const nfrKind = input.stage === "simple_review" ? "simple-design" : "clarification";
        const content = readArtifact(current.controlDir, current.id, nfrKind) ?? "";
        const nfrTable = parseNfrRows(content, nfrKind);
        if (nfrTable.hasIdColumn) {
          syncNfrIdLedger(current, nfrCurrentEntries(nfrTable.rows));
        }
      }
      if (input.stage === "clarification_review" && input.feasibilityConfirmed === true) {
        current.feasibility.confirmedByReviewer = true;
      }
      if (input.stage === "simple_review" && input.feasibilityConfirmed === true) {
        // The unified simple review carries the feasibility confirmation of the merged design.
        current.feasibility.confirmedByReviewer = true;
        current.feasibility.verdict = current.feasibility.verdict ?? "feasible";
      }
      // Simple mode deliberately keeps scope.frozen=false (the merged design carries the scope);
      // question changes still invalidate the unified review via currentReviewHash
      // (questionsRevision) — no explicit freeze needed (TODO 73/K1).
      writeReviewFile(current, review);
      // Each review round is mirrored locally under docs/<id>/ (process artifact, never committed).
      const docLine = syncRequirementDocs(current);
      return [
        `已提交 ${input.stage} 评审：${input.decision}`,
        `- 评审人：${reviewer}`,
        `- 评审轮次：r${review.round}`,
        `- 本轮意见：${createdFindingIds.length ? createdFindingIds.join("、") : "无"}`,
        `- 本轮非阻塞观察：${createdObservationIds.length ? createdObservationIds.join("、") : "无"}`,
        `- 当前状态：${review.status}`,
        ...(isWorkflowV2(current) && !simplePacketLine
          ? [`- 澄清包：${packetSummaryLine(current)}`]
          : []),
        ...(simplePacketLine ? [`- ${simplePacketLine}`] : []),
        ...(checklistMode === "legacy"
          ? ["- 警告：旧需求（workflowVersion=1/legacy）无结构化适用性事实，J1 按旧兼容规则 + warning 运行。"]
          : []),
        ...(counterWarning ? [`- ${counterWarning}`] : []),
        docLine,
        review.status === "approved"
          ? "下一步：主控调用 req_advance。"
          : "下一步：作者闭环意见，评审人重新提交批准。",
      ].join("\n");
    },
  );
}

function syncReworkBatchItem(
  state: RequirementState,
  ref: string,
  status: "closed" | "rejected",
): ChangeBatch | undefined {
  for (const batch of state.changeBatches ?? []) {
    if (batch.kind === "defect") continue;
    const item = batch.items.find((entry) => entry.ref === ref);
    if (!item) continue;
    item.status = status;
    if (closeReworkBatchIfDone(batch)) return batch;
  }
  return undefined;
}

export async function findingAction(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: {
    requirementId?: string;
    findingId?: string;
    observationId?: string;
    action: "close" | "waive" | "dispute" | "dispose";
    note: string;
  },
): Promise<string> {
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  return withState(
    controlDir,
    id,
    {
      actor: context.agent,
      action: `finding.${input.action}`,
      detail: { findingId: input.findingId ?? null, observationId: input.observationId ?? null },
    },
    (state) => {
      if (input.action === "dispose") {
        if (!input.observationId?.trim()) {
          throw new Error("处置非阻塞观察需要 observationId（OBS-xxx）。");
        }
        const review = state.reviews.find((entry) =>
          (entry.observations ?? []).some((observation) => observation.id === input.observationId),
        );
        const observation = review?.observations?.find(
          (entry) => entry.id === input.observationId,
        );
        if (!review || !observation) {
          throw new Error(`评审观察不存在：${input.observationId}`);
        }
        const actor = context.agent as Role;
        if (!input.note?.trim()) throw new Error("必须填写处置结论。");
        if (actor !== observation.ownerRole && actor !== ROLE.lead) {
          throw new Error(
            `观察 ${observation.id} 只能由负责人 ${observation.ownerRole} 或主控处置；当前是 ${actor}。`,
          );
        }
        observation.status = "disposed";
        observation.disposition = input.note.trim();
        observation.disposedBy = actor;
        observation.disposedAt = nowIso();
        review.updatedAt = nowIso();
        writeReviewFile(state, review);
        const closedBatch = syncReworkBatchItem(state, observation.id, "closed");
        if (closedBatch) {
          appendEvent(state.controlDir, state.id, {
            at: nowIso(),
            actor: actor,
            action: "batch.closed",
            stage: state.stage,
            revision: state.revision,
            detail: { batchId: closedBatch.id, kind: closedBatch.kind, items: closedBatch.items.map((item) => item.ref) },
          });
        }
        return `已处置观察 ${observation.id}：${observation.disposition}`;
      }
      const review = state.reviews.find((entry) =>
        entry.findings.some((finding) => finding.id === input.findingId),
      );
      const finding = review?.findings.find((entry) => entry.id === input.findingId);
      if (!review || !finding) throw new Error(`评审意见不存在：${input.findingId}`);
      const actor = context.agent as Role;
      if (!input.note?.trim()) throw new Error("必须填写处理说明。");
      if (input.action === "close") {
        if (actor !== finding.ownerRole) {
          throw new Error(
            `意见 ${finding.id} 只能由作者角色 ${finding.ownerRole} 关闭；当前是 ${actor}。`,
          );
        }
        const artifactKind = STAGE_META[finding.stage].artifact;
        if (!artifactKind) throw new Error("意见所属阶段没有交付件。");
        const currentHash = currentReviewHash(state, finding.stage, artifactKind);
        if (!currentHash) throw new Error("无法计算当前交付件哈希。");
        if (currentHash === finding.artifactHashAtFinding) {
          throw new Error(
            `意见 ${finding.id} 提出后交付件没有变化。请先实际修改交付件，再关闭意见。`,
          );
        }
        finding.status = "closed";
        finding.closureNote = input.note.trim();
        finding.closedBy = actor;
        finding.closedAt = nowIso();
      } else if (input.action === "waive") {
        if (actor !== finding.raisedBy) {
          throw new Error(
            `意见 ${finding.id} 只能由提出人 ${finding.raisedBy} 豁免；当前是 ${actor}。`,
          );
        }
        if (finding.severity !== "minor" || !["format", "wording"].includes(finding.category)) {
          throw new Error("只有 minor 的格式/表达问题可以豁免；blocker/major 必须闭环或真人裁决。");
        }
        finding.status = "waived";
        finding.waivedReason = input.note.trim();
        finding.closedBy = actor;
        finding.closedAt = nowIso();
      } else {
        if (actor !== finding.ownerRole) {
          throw new Error(`意见 ${finding.id} 只能由作者角色 ${finding.ownerRole} 提出争议。`);
        }
        finding.status = "disputed";
        finding.closureNote = input.note.trim();
      }
      review.updatedAt = nowIso();
      writeReviewFile(state, review);
      if (finding.status === "closed" || finding.status === "waived") {
        const closedBatch = syncReworkBatchItem(state, finding.id, "closed");
        if (closedBatch) {
          appendEvent(state.controlDir, state.id, {
            at: nowIso(),
            actor: actor,
            action: "batch.closed",
            stage: state.stage,
            revision: state.revision,
            detail: { batchId: closedBatch.id, kind: closedBatch.kind, items: closedBatch.items.map((item) => item.ref) },
          });
        }
      }
      return `已处理意见 ${finding.id}：${finding.status}。`;
    },
  );
}

/** One review stage is approved when every required reviewer approved the current hash and all
 *  findings are closed. Shared by the clarification review and the unified simple review. */
function stageReviewApproved(
  state: RequirementState,
  stage: Stage,
  labels: { pending: string; changed: string },
): { ok: boolean; blockers: string[] } {
  const artifactKind = STAGE_META[stage].artifact;
  if (!artifactKind) return { ok: false, blockers: [labels.pending] };
  const currentHash = currentReviewHash(state, stage, artifactKind);
  const review = latestReview(state, stage);
  if (!currentHash || !review) return { ok: false, blockers: [labels.pending] };
  if (review.artifactHash !== currentHash) {
    return { ok: false, blockers: [labels.changed] };
  }
  const blockers: string[] = [];
  for (const reviewer of STAGE_META[stage].reviewers ?? []) {
    const submission = latestSubmission(review, reviewer);
    if (!submission || submission.decision !== "approved") {
      blockers.push(`评审人 ${reviewer} 尚未批准`);
    }
    if (submission && !submission.feasibilityConfirmed) {
      blockers.push(`评审人 ${reviewer} 尚未确认可行性`);
    }
  }
  for (const finding of openFindings(state, stage)) {
    blockers.push(`意见 ${finding.id} 未闭环`);
  }
  return { ok: blockers.length === 0, blockers };
}

function clarificationReviewApproved(state: RequirementState): {
  ok: boolean;
  blockers: string[];
} {
  return stageReviewApproved(state, "clarification_review", {
    pending: "澄清评审未配置交付件",
    changed: "澄清件在评审后发生变化，需要重新评审",
  });
}

/** The unified review of a simple-mode merged design. */
function simpleReviewApproved(state: RequirementState): {
  ok: boolean;
  blockers: string[];
} {
  return stageReviewApproved(state, "simple_review", {
    pending: "简易评审尚未完成",
    changed: "简易设计在评审后发生变化，需要重新评审",
  });
}

export async function advance(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: { requirementId?: string; to?: Stage; note?: string },
): Promise<string> {
  assertRole(context, ["req-lead"]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  return withState(
    controlDir,
    id,
    {
      actor: context.agent,
      action: "stage.advance",
      detail: { to: input.to ?? null },
    },
    (state) => {
      assertLeadSession(state, context);
      // TODO 94: refresh deferred baseline statuses before the gate check.
      for (const event of syncDeferredBaseline(state, nowIso())) {
        appendEvent(controlDir, id, {
          at: nowIso(),
          actor: context.agent,
          action: event.action,
          stage: state.stage,
          revision: state.revision,
          detail: event.detail,
        });
      }
      const check = canAdvance(state);
      if (!check.ok) {
        // TODO 28/OPT-10: record gate failures by error code (+ first nextAction code).
        const codes = [
          ...new Set(
            check.blockers
              .map((blocker) => /ERR-[A-Z]+-\d{3}/.exec(blocker)?.[0])
              .filter((code): code is string => Boolean(code)),
          ),
        ];
        appendEvent(controlDir, id, {
          at: nowIso(),
          actor: context.agent,
          action: "gate.blocked",
          stage: state.stage,
          revision: state.revision,
          detail: { codes: codes.length ? codes : ["GATE"], target: input.to ?? null },
        });
        throw new Error(formatAdvanceCheck(check, state));
      }
      const target = nextStage(state);
      if (!target) throw new Error("当前阶段没有下一阶段。");
      if (input.to && input.to !== target) {
        throw new Error(`只能推进到下一阶段 ${target}，不能跳到 ${input.to}。`);
      }
      const from = state.stage;
      if (from === "development" && target === "code_review" && state.baseCommit) {
        state.codeFingerprint = codeFingerprint(state.codeDir, state.baseCommit);
      }
      if (from === "code_review" && target === "test_design" && state.baseCommit) {
        state.codeFingerprint = codeFingerprint(state.codeDir, state.baseCommit);
      }
      if (target === "test_code_review" && state.baseCommit) {
        state.testCodeFingerprint = testCodeFingerprint(state.codeDir, state.baseCommit);
      }
      if (target === "testing" && state.baseCommit) {
        state.codeFingerprint = codeFingerprint(state.codeDir, state.baseCommit);
        state.testCodeFingerprint = testCodeFingerprint(state.codeDir, state.baseCommit);
      }
      if (target === "ga_analysis") {
        state.gaAnalysis.status = "pending";
      }
      if (from === "code_review" && target === "test_design" && testDesignIsolationEnforced(state)) {
        if (state.testPlanFrozenHash) {
          // TODO 49: a left-shifted frozen plan that still matches basis/catalog skips planning.
          const blockers = frozenPlanBlockers(state);
          if (blockers.length === 0) {
            state.testDesignPhase = "test-implementation";
            state.testDesignAssignmentId = undefined;
            appendEvent(controlDir, id, {
              at: nowIso(),
              actor: context.agent,
              action: "test.design.phase.started",
              stage: target,
              revision: state.revision,
              detail: { phase: "test-implementation", leftShiftFrozen: true },
            });
          } else {
            throw new Error(
              `[ERR-TEST-031] 左移冻结的测试计划与当前设计/材料不一致，进入 test_design 需主控 req_test_design(reopen_plan) 重新计划：\n- ${blockers.join("\n- ")}`,
            );
          }
        } else {
          state.testDesignPhase = "design-isolation";
          state.testDesignAssignmentId = undefined;
          state.testPlanFrozenHash = undefined;
          state.testPlanFrozenAt = undefined;
          state.testPlanFrozenBy = undefined;
          state.testPlanFrozenAssignmentId = undefined;
          state.testPlanFrozenVersion = undefined;
          state.testPlanFrozenBasisHash = undefined;
          state.testPlanFrozenCatalogDigest = undefined;
          state.testPlanFrozenTdpIds = undefined;
          state.testPlanFrozenTcIds = undefined;
          appendEvent(controlDir, id, {
            at: nowIso(),
            actor: context.agent,
            action: "test.design.phase.started",
            stage: target,
            revision: state.revision,
            detail: { phase: "design-isolation" },
          });
        }
      }
      state.stage = target;
      // `blockedOn` is derived (blocked-on.ts) and synced centrally on save; advancing never
      // blindly clears an unrelated human blocker (open question/escalation).
      state.history.push({
        at: nowIso(),
        from,
        to: target,
        actor: context.agent,
        reason: input.note ?? "gate passed",
      });
      return [
        `已推进：${from} → ${target}`,
        `当前状态：`,
        statusText(state),
      ].join("\n");
    },
  );
}

export { clarificationReviewApproved, simpleReviewApproved };
