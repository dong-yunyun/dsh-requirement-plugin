import type {
  ArtifactKind,
  ChangeRequest,
  ImprovementStatus,
  ImprovementSubmission,
  RequirementState,
  Stage,
} from "../types.js";
import { ROLE, STAGE_META } from "../constants.js";
import {
  appendEvent,
  loadState,
  readArtifact,
  resolveRequirementId,
  withState,
  writeArtifact,
} from "../store.js";
import {
  nowIso,
  sha256,
  truncate,
} from "../util.js";
import {
  canAdvance,
  agentsGuideBlocker,
  formatAdvanceCheck,
} from "../gates.js";
import { branchAndCleanBlockers } from "../flow-gates.js";
import {
  codeFingerprint,
  diffStat,
  head,
} from "../git.js";
import {
  buildEvidenceReuseRecords,
  closeImplementationInput,
} from "../design-revisions.js";
import {
  independentVerificationBlockers,
  postReleaseBlockers,
  postReleaseRequired,
  stageEvidenceBlockers,
} from "../evidence-gates.js";
import { formatEvidenceBlockers, parseStrictOutcome } from "../evidence-model.js";
import { validateArtifact } from "../validation.js";
import { readText } from "../util.js";
import { slotContextForState } from "../slot-matrix.js";
import { syncRequirementDocs } from "../docsync.js";
import { archiveRequirement } from "../archive.js";
import { redactSecrets } from "../redact.js";
import {
  improvementDigest,
  improvementSummary,
  listImprovements,
  markGaAnalysis,
  submitImprovements,
  triageImprovement,
} from "../improvements.js";
import {
  assertLeadSession,
  assertRole,
  assertStage,
  statusText,
} from "./common.js";
import { clarificationReviewApproved, simpleReviewApproved } from "./review.js";
import {
  canonicalAcceptanceKey,
  effectiveAcceptedKeys,
} from "../escalation-match.js";
import { ANALYSIS_STAGE, assertReviewInput, buildReviewMaterial } from "./review-input.js";
import {
  ConfirmationError,
  classifyAcceptanceItems,
  confirmationTrustLabel,
  finalizeConfirmation,
  isHighRiskConfirmationAction,
  prepareConfirmation,
  type PreparedConfirmation,
} from "../confirmations.js";
import {
  currentPacket,
  latestChangeAssessment,
  packetSummaryLine,
  recordClarificationPacket,
  supersedeCurrentPacket,
} from "../clarification-packet.js";
import { applyAssessmentToOpenChange, applyChangeInvalidationPlan } from "../change-impact.js";
import { reportMismatch } from "../packet-change.js";
import {
  analystDelivery,
  renderGaAnalysisSection,
  recordGaAnalysisAttempt,
  validateEmptySubmission,
  validateFailRecord,
  validateGaAnalysisRecord,
} from "../ga-analysis.js";
import { isWorkflowV2 } from "../workflow-version.js";
import { releaseAssignmentPolicy } from "../test-design-assignment.js";
import { nfrApplicabilityEnforced, nfrApplicabilityMaterialSection } from "../nfr-applicability.js";
import {
  allocateArtifactVersion,
  allocateId,
  appendArtifactRecord,
  invalidateDownstreamAppendOnly,
} from "../history.js";
import {
  captureChangeRequestGuard,
  classifyChangeRequestImpact,
  collectChangeBatches,
  openOrJoinBatch,
} from "../change-batch.js";

/** Resolved escalations and the items the human explicitly accepted, for the GA document. */
function acceptedEscalationLines(state: RequirementState): string[] {
  const resolved = (state.escalations ?? []).filter(
    (escalation) => escalation.status === "resolved",
  );
  if (resolved.length === 0) return ["无"];
  return resolved.map((escalation) => {
    const keys = effectiveAcceptedKeys(escalation);
    const trust = escalation.confirmationTrust ?? "none";
    const label =
      trust === "host-ui-answered"
        ? "Host 中介 UI 回答（插件发起；不验证回答者身份）"
        : trust === "lead-attested"
          ? "主控代录、非独立真人证明"
          : "未记录强确认";
    return `- ${escalation.id}：${escalation.topic}；裁决：${escalation.decision ?? "(无)"}；明确接受的条目（原文）：${
      escalation.acceptedItems?.length ? escalation.acceptedItems.join("、") : "（无结构化接受条目）"
    }；接受项键（canonical）：${keys.length ? keys.join("、") : "（无）"}；确认来源：${escalation.confirmationSource ?? "lead-recorded"}；信任档位：${label}；confirmationId：${escalation.confirmationId ?? "（无）"}`;
  });
}

function invalidateDownstream(
  state: RequirementState,
  changeId: string,
  at: string,
) {
  // TODO 67/J4: append-only invalidation — artifacts/reviews are marked superseded and kept in
  // history (never physically deleted); the CR records the supersede chain.
  return invalidateDownstreamAppendOnly(state, changeId, { at });
}

/**
 * TODO 44/46/50: a change request clears the test-design freeze/sub phase/assignments and the NFR
 * applicability record (downstream test-plan/test-report are already invalidated). Any active
 * isolation assignment is aborted and its policy released (best effort; failures recorded).
 */
function clearTestFlowRecords(state: RequirementState): void {
  for (const assignment of state.testDesignAssignments ?? []) {
    if (assignment.status !== "active") continue;
    const release = releaseAssignmentPolicy(assignment, undefined);
    assignment.status = "aborted";
    assignment.closedReason = "reopened";
    assignment.closedAt = nowIso();
    assignment.exitVerified = release.released;
    assignment.exitAt = nowIso();
    if (!release.released) assignment.exitNote = release.reason ?? "变更失效时策略句柄不可用";
  }
  state.testDesignAssignmentId = undefined;
  state.testDesignPhase = undefined;
  state.testPlanFrozenHash = undefined;
  state.testPlanFrozenAt = undefined;
  state.testPlanFrozenBy = undefined;
  state.testPlanFrozenAssignmentId = undefined;
  state.testPlanFrozenVersion = undefined;
  state.testPlanFrozenBasisHash = undefined;
  state.testPlanFrozenCatalogDigest = undefined;
  state.testPlanFrozenTdpIds = undefined;
  state.testPlanFrozenTcIds = undefined;
  state.testBasisDeliveries = [];
  if (state.nfrApplicability) {
    state.nfrApplicability = {
      ...state.nfrApplicability,
      status: "invalidated",
      invalidatedAt: nowIso(),
      invalidatedReason: "change-request",
    };
  }
}

export async function changeAction(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: {
    requirementId?: string;
    action: "open" | "close";
    description?: string;
    impact?: "scope" | "wording";
    requirementIds?: string[];
    changeId?: string;
    note?: string;
    evidenceReuse?: Array<{
      evidenceIds: string[];
      covers: Array<{ kind: "evidence-kind" | "TC" | "NFR" | "design-item" | "slot"; ref: string }>;
      basis: string;
    }>;
  },
): Promise<string> {
  assertRole(context, [ROLE.lead]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  return withState(
    controlDir,
    id,
    { actor: context.agent, action: `change.${input.action}` },
    (state) => {
      assertLeadSession(state, context);
      if (input.action === "open") {
        if (state.status !== "active") throw new Error("只有 active 需求可以发起变更。");
        if (state.changes.some((change) => change.status === "open")) {
          throw new Error("已有未关闭的变更请求，请先处理。");
        }
        if (!input.description?.trim()) throw new Error("变更描述不能为空。");
        const impact: "scope" | "wording" = input.impact === "wording" ? "wording" : "scope";
        const from = state.stage;
        const openedAt = nowIso();
        const activePacket = currentPacket(state);
        const hasStructuredPacket =
          isWorkflowV2(state) && (state.clarificationPacket?.history.length ?? 0) > 0;
        const change: ChangeRequest = {
          id: allocateId(state, "change"),
          description: input.description.trim(),
          impact,
          reportedImpact: impact,
          effectiveImpact: impact,
          requirementIds: input.requirementIds ?? [],
          status: "open",
          openedAt,
          note: input.note,
          ...(activePacket ? { supersededPacketVersion: activePacket.packetVersion } : {}),
          ...(hasStructuredPacket ? { resumeStage: from } : {}),
        };
        // K11: with a structured packet, do NOT invalidate all downstream at open time — the actual
        // classification is computed when the new packet is frozen (wording-format keeps downstream
        // valid; semantic invalidates only the affected domains). Legacy/no-packet states keep the
        // conservative old rule (any change invalidates everything) with an explicit warning.
        let conservativeWarning = "";
        if (hasStructuredPacket) {
          supersedeCurrentPacket(state, change.id, openedAt);
          if (!state.mode || state.mode !== "simple") {
            state.scope.frozen = false;
            state.scope.staleReason = `change request ${change.id}`;
          }
        } else {
          const chain = invalidateDownstream(state, change.id, openedAt);
          change.supersededArtifacts = chain.supersededArtifacts;
          change.supersededReviewRounds = chain.supersededReviewRounds;
          if (isWorkflowV2(state)) {
            conservativeWarning =
              "- 警告：当前需求无结构化冻结澄清包（legacy/未编译），按保守旧规则处理：任何变化使下游全部失效并需全量返工。";
          }
        }
        clearTestFlowRecords(state);
        // TODO 83/M7: a change request closes the current implementation input and starts a new
        // implementation round; evidence stays in state as audit history but is bound to the old
        // design revision (invalid until re-verified or explicitly reused at CR close).
        closeImplementationInput(state, "change-request", context.agent, change.id);
        state.developmentStartedAt = undefined;
        if (impact === "wording") {
          // TODO 26/F10: record the source guard and open the cr-wording batch; any code/source
          // change after this point upgrades the CR to scope/full-rework at close time.
          change.guard = captureChangeRequestGuard(state);
          const crBatch = openOrJoinBatch(
            state,
            "cr-wording",
            state.stage,
            [
              {
                ref: change.id,
                kind: "change-request",
                status: "open",
                addedAt: openedAt,
              },
            ],
            "local",
            context.agent,
          );
          appendEvent(state.controlDir, state.id, {
            at: nowIso(),
            actor: context.agent,
            action: "batch.opened",
            stage: state.stage,
            revision: state.revision,
            detail: { batchId: crBatch.id, kind: "cr-wording", items: [change.id] },
          });
        }
        state.changes.push(change);
        // A simple-mode change reopens the merged design stage; the mode itself is preserved.
        const simple = state.mode === "simple";
        const target: "simple_design" | "clarifying" = simple ? "simple_design" : "clarifying";
        state.stage = target;
        state.history.push({
          at: nowIso(),
          from,
          to: target,
          actor: context.agent,
          reason: `change request ${change.id}: ${change.description}`,
        });
        return [
          `已开启变更请求 ${change.id}（自报 impact=${impact}；实际分类在新 packet 冻结时计算，自报 wording 若为 semantic 将自动升级 ERR-CLAR-066）。`,
          conservativeWarning,
          simple
            ? "已重新进入简易设计阶段（simple_design）；执行模式保持简易。"
            : "已重新进入澄清阶段。",
          hasStructuredPacket
            ? "已标记当前冻结澄清包待重新冻结；实际失效按语义变化分类（wording-format 不使下游失效，semantic 按域失效）。"
            : "下游交付件已按保守旧规则失效。",
          simple
            ? "下一步：设计人（req-designer-p2）更新简易设计，完成简易评审（simple_review）后由主控关闭 CR。"
            : "下一步：澄清人更新澄清件，完成澄清评审后由主控关闭 CR。",
          "",
          "## 变更影响清单（CR 打开时必须完成）",
          "1. 列出受影响的基线需求 ID，以及本次新增的 REQ ID（可先在 CR 描述里粗列，评审时细化）。",
          "2. 列出受影响的既有 FP、MOD、接口、状态/流程、测试点（可先粗列，评审时细化）。",
          "3. 受影响模块必须在原设计件中就地扩展：接口签名、字段、状态、错误分支、数据表随新能力一并修改，不得只在文末追加「新增模块」章节。",
          "4. 新增能力若与既有模块同域，必须扩展该模块而不是新建平行模块；确需新建时写明「为何不能复用」。",
          "5. 新增 REQ 影响验收语义时先重跑澄清并重新冻结范围，然后重跑设计、评审与回归。",
          "6. 设计件补「## 变更影响」矩阵；评审按检查清单的变更影响项核对；测试按受影响的既有用例回归。",
        ].join("\n");
      }

      const change = state.changes.find((entry) => entry.status === "open");
      if (!change) throw new Error("没有未关闭的变更请求。");
      if (input.changeId && input.changeId !== change.id) {
        throw new Error(`当前未关闭的变更是 ${change.id}，不是 ${input.changeId}。`);
      }
      // TODO 26/F10: wording CR fast lane is valid only while the code fingerprint and source diff
      // hash are unchanged since it opened; any source change upgrades it to scope/full-rework.
      if (change.impact === "wording" && change.guard) {
        const classified = classifyChangeRequestImpact(state, change);
        if (classified.upgraded) {
          change.effectiveImpact = "scope";
          appendEvent(state.controlDir, state.id, {
            at: nowIso(),
            actor: context.agent,
            action: "change.impact-upgraded",
            stage: state.stage,
            revision: state.revision,
            detail: { changeId: change.id, changed: classified.changed, from: "wording", to: "scope" },
          });
          throw new Error(
            `[ERR-BATCH-001] 措辞 CR ${change.id} 自开启后代码来源发生变化（${classified.changed.join("、")}），已自动升级为 scope/full-rework；不得按措辞快车道关闭，须走完整变更流程。`,
          );
        }
      }
      const simple = state.mode === "simple";
      if (!simple && !state.scope.frozen) throw new Error("变更后的范围尚未重新冻结。");
      const review = simple ? simpleReviewApproved(state) : clarificationReviewApproved(state);
      if (!review.ok) {
        throw new Error(
          `变更后的${simple ? "简易评审" : "澄清评审"}尚未完成：\n${review.blockers.map((item) => `- ${item}`).join("\n")}`,
        );
      }
      // TODO 83/M1: explicit evidence reuse approved by the lead at CR close (covers every required
      // item; old evidence is otherwise not eligible under the new design revision).
      let reuseLine = "";
      if (Array.isArray(input.evidenceReuse) && input.evidenceReuse.length > 0) {
        const currentFp = state.baseCommit
          ? codeFingerprint(state.codeDir, state.baseCommit)
          : codeFingerprint(state.codeDir);
        const built = buildEvidenceReuseRecords(state, input.evidenceReuse, context.agent, {
          currentFingerprint: currentFp,
          crId: change.id,
        });
        if (built.errors.length > 0) {
          throw new Error(
            `证据复用登记无效（ERR-EVID-041）：\n${built.errors.map((item) => `- [${item.code}] ${item.message}`).join("\n")}`,
          );
        }
        state.evidenceReuse = [...(state.evidenceReuse ?? []), ...built.records];
        reuseLine = `已登记证据复用：${built.records.map((record) => `${record.id}（${record.evidenceIds.join("、")}；覆盖 ${record.covers.map((cover) => `${cover.kind}:${cover.ref}`).join("、")}；依据：${record.basis}）`).join("；")}`;
      }
      change.status = "closed";
      change.closedAt = nowIso();
      change.note = input.note ?? change.note;
      {
        const batch = collectChangeBatches(state).find(
          (entry) => entry.kind === "cr-wording" && entry.items.some((item) => item.ref === change.id),
        );
        const writeBatch = state.changeBatches?.find((entry) => entry.id === batch?.id) ?? batch;
        const item = writeBatch?.items.find((entry) => entry.ref === change.id);
        if (item) item.status = "closed";
        if (writeBatch) {
          writeBatch.closedAt = change.closedAt;
          writeBatch.status = "closed";
          appendEvent(state.controlDir, state.id, {
            at: nowIso(),
            actor: context.agent,
            action: "batch.closed",
            stage: state.stage,
            revision: state.revision,
            detail: { batchId: writeBatch.id, kind: "cr-wording", items: [change.id] },
          });
        }
      }
      const from = state.stage;
      const target: Stage =
        change.resumeStage ?? (simple ? "development" : "design_p1");
      state.stage = target;
      state.history.push({
        at: nowIso(),
        from,
        to: target,
        actor: context.agent,
        reason: `change request ${change.id} closed`,
      });
      const assessment = change.packetChange ?? latestChangeAssessment(state);
      const assessmentLine = assessment
        ? `变更分类：${assessment.changeClass}（domains=${assessment.domains.join("、") || "无"}，impactClass=${assessment.impactClass}，effectiveImpact=${change.effectiveImpact ?? assessment.changeClass}）；恢复阶段=${target}`
        : "";
      return [
        `变更请求 ${change.id} 已关闭。`,
        ...(reuseLine ? [reuseLine] : []),
        ...(assessmentLine ? [assessmentLine] : []),
        ...(assessment?.reported?.value === "wording" && assessment.changeClass === "semantic"
          ? ["- [ERR-CLAR-066] 自报 wording 与结构化语义 diff 不一致，已自动升级为 semantic（不得降级）。"]
          : []),
        target === "clarifying" || target === "simple_design"
          ? "变更后的范围/设计已通过评审；后续按受影响域继续。"
          : target === "design_p1" || target === "simple_review"
            ? "下游交付件需要重新设计/开发/测试。"
            : `已恢复到变更前阶段 ${target}（wording-format 不使下游失效）。`,
        `下一步：主控调用 req_brief，按当前阶段 ${target} 继续。`,
      ].join("\n");
    },
  );
}

export async function escalateAction(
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
    action: "open" | "resolve";
    topic?: string;
    context?: string;
    options?: string[];
    escalationId?: string;
    decision?: string;
    note?: string;
    /** Structured disposition; only an explicit `cancel` cancels the requirement. Default continue. */
    requirementAction?: "continue" | "cancel";
    /** Items the human ruling explicitly accepts/waives (uncovered/unautomated test items, risks). */
    acceptedItems?: string[];
    findingId?: string;
    findingAction?: "close" | "waive";
    confirmedBy?: string;
    confirmationId?: string;
  },
): Promise<string> {
  assertRole(context, [ROLE.lead]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  let pendingConfirmation: PreparedConfirmation | undefined;
  if (input.action === "resolve") {
    const entry = loadState(controlDir, id);
    assertLeadSession(entry, context);
    const escalation = entry.escalations.find(
      (item) => item.id === input.escalationId && item.status === "open",
    );
    if (escalation) {
      const accepted = (input.acceptedItems ?? []).map((item) => String(item ?? "").trim());
      const highRisk =
        isHighRiskConfirmationAction("escalation", { type: "escalation", ref: escalation.id }, accepted) ||
        accepted.some((item) => item.startsWith("policy:"));
      pendingConfirmation = await prepareConfirmation(entry, context, {
        kind: "escalation",
        target: { type: "escalation", ref: escalation.id },
        highRisk,
        summary: `真人裁决 ${escalation.id}：${input.topic ?? escalation.topic}；决定=${(input.decision ?? "").trim().slice(0, 200)}；接受项=${accepted.join("、") || "无"}`,
        answer: (input.decision ?? "").trim() || "Approve",
        confirmedBy: input.confirmedBy?.trim() || entry.proposer,
        ...(input.confirmationId?.trim() ? { confirmationId: input.confirmationId.trim() } : {}),
      });
    }
  }
  return withState(
    controlDir,
    id,
    { actor: context.agent, action: `escalation.${input.action}` },
    (state) => {
      assertLeadSession(state, context);
      if (input.action === "open") {
        if (!input.topic?.trim()) throw new Error("升级主题不能为空。");
        const escalation = {
          id: allocateId(state, "escalation"),
          topic: input.topic.trim(),
          context: input.context?.trim() ?? "",
          options: input.options ?? [],
          status: "open" as const,
          openedAt: nowIso(),
        };
        state.escalations.push(escalation);
        return [
          `已开启真人裁决 ${escalation.id}：${escalation.topic}`,
          "请主控用 question 工具向真人展示背景与选项，拿到决定后调用 resolve。",
        ].join("\n");
      }
      const escalation = state.escalations.find(
        (entry) => entry.id === input.escalationId && entry.status === "open",
      );
      if (!escalation) throw new Error(`未找到打开的升级：${input.escalationId ?? "(空)"}`);
      if (!input.decision?.trim()) throw new Error("裁决结果不能为空。");
      // Requirement status is driven only by the structured action field. The free-text ruling may
      // mention “取消/cancel” about a sub-item without cancelling the requirement itself.
      const requirementAction = input.requirementAction ?? "continue";
      if (requirementAction !== "continue" && requirementAction !== "cancel") {
        throw new Error(`非法需求动作：${String(requirementAction)}；只支持 continue 或 cancel。`);
      }
      if (requirementAction === "cancel" && state.status !== "active") {
        throw new Error(`需求状态是 ${state.status}，只有 active 需求可以取消。`);
      }
      if (input.acceptedItems !== undefined && !Array.isArray(input.acceptedItems)) {
        throw new Error("acceptedItems 必须是字符串数组。");
      }
      const rawItems = (input.acceptedItems ?? []).map((item) => String(item ?? "").trim());
      const invalid = rawItems.filter((item) => !canonicalAcceptanceKey(item));
      if (invalid.length > 0) {
        throw new Error(
          `[ERR-ESC-003] acceptedItems 含无效/空项：${invalid.map((item) => `「${item}」`).join("、")}。` +
            '每个接受项必须是精确键（ID 如 TC-001，命名空间/路径如 file:src/a.css、scope:src/a.js、smoke:browser，或规范化 label ≥2 字符；通配仅完整项 "*"/"全部"）。' +
            '示例：acceptedItems:["TC-002","UI-001","file:src/ui.css","smoke:browser"]。',
        );
      }
      const acceptedItems = [...new Set(rawItems.filter((item) => item.length > 0))];
      // TODO 91 anti-bypass: a demand-level acceptance can upgrade a path to behavior, never
      // demote source/runtime paths to doc.
      const rejectedDowngrades = acceptedItems
        .filter((item) => item.startsWith("change-class:doc:"))
        .map((item) => item);
      if (rejectedDowngrades.length > 0) {
        throw new Error(
          `[ERR-CHG-003] 拒绝变更分类降级：${rejectedDowngrades.join("、")}；需求级 acceptedItems 不能把 behavior 降为 doc，只能使用 change-class:behavior:<path> 升级。`,
        );
      }
      const acceptedItemKeys = [
        ...new Set(
          acceptedItems
            .map((item) => canonicalAcceptanceKey(item)?.canonical)
            .filter((item): item is string => Boolean(item)),
        ),
      ];
      const { highRisk: highRiskItems } = classifyAcceptanceItems(acceptedItems);
      let record = undefined as ReturnType<typeof finalizeConfirmation> | undefined;
      if (pendingConfirmation) {
        record = finalizeConfirmation(state, context, pendingConfirmation, `escalation:${escalation.id}`);
      }
      escalation.status = "resolved";
      escalation.decision = input.decision.trim();
      escalation.note = input.note?.trim();
      escalation.requirementAction = requirementAction;
      if (acceptedItems.length > 0) {
        escalation.acceptedItems = acceptedItems;
        escalation.acceptedItemKeys = acceptedItemKeys;
      }
      if (record) {
        escalation.confirmationId = record.confirmationId;
        escalation.confirmationSource = record.source;
        escalation.confirmationTrust = record.trustLevel;
        escalation.confirmedBy = record.confirmedBy;
        escalation.highRisk =
          record.highRisk === true || highRiskItems.length > 0 || acceptedItems.some((item) => item.startsWith("policy:"));
        if (escalation.highRisk && record.trustLevel !== "host-ui-answered") {
          escalation.note = [escalation.note, "高风险接受未经 Host UI 确认：按主控代录（lead-attested）记录，进入 GA 残余风险"].filter(Boolean).join("\n");
        }
      }
      escalation.resolvedAt = nowIso();
      if (input.findingId) {
        const finding = state.reviews
          .flatMap((review) => review.findings)
          .find((entry) => entry.id === input.findingId);
        if (!finding) throw new Error(`评审意见不存在：${input.findingId}`);
        if (input.findingAction === "waive") {
          finding.status = "waived";
          finding.waivedReason = input.note?.trim() || escalation.decision;
        } else {
          finding.status = "closed";
          finding.closureNote = input.note?.trim() || escalation.decision;
        }
        finding.closedBy = context.agent;
        finding.closedAt = nowIso();
      }
      if (requirementAction === "cancel") {
        const from = state.stage;
        state.status = "cancelled";
        state.stage = "cancelled";
        state.history.push({
          at: nowIso(),
          from,
          to: "cancelled",
          actor: context.agent,
          reason: `human escalation ${escalation.id} resolved: requirement cancelled (requirementAction=cancel)`,
        });
      }
      return [
        `已解决真人裁决 ${escalation.id}：${escalation.decision}`,
        requirementAction === "cancel"
          ? "需求已按结构化 requirementAction=cancel 置为 cancelled。"
          : "需求状态保持不变（requirementAction=continue）。",
        escalation.acceptedItems?.length
          ? `已记录真人明确接受的条目：${escalation.acceptedItems.join("、")}（canonical 键：${(escalation.acceptedItemKeys ?? []).join("、")}）。`
          : "未记录结构化接受条目（acceptedItems）；未覆盖/未自动化/人工走查条目仍会被门禁阻断。",
        record
          ? `确认链：${confirmationTrustLabel(record)}${escalation.highRisk && record.trustLevel !== "host-ui-answered" ? "；高风险项未经 Host UI 确认，计入 GA 残余风险，不宣称强身份验证" : ""}`
          : "",
      ]
        .filter(Boolean)
        .join("\n");
    },
  );
}

/**
 * TODO 40 (A4): derive the GA document's test conclusion from the structured test report result
 * (all planned TCs effectively passed, no failed/unexecuted-unaccepted items, no open defects).
 * Returns "见测试报告" when the report cannot be structurally proven.
 */
export function deriveTestConclusion(state: RequirementState, testReport: string): string {
  if (!testReport.trim()) return "见测试报告";
  const reportCheck = validateArtifact("test-report", testReport, state);
  const finalVerdict = reportCheck.data?.finalVerdict as "pass" | "fail" | undefined;
  const openDefects = state.defects.filter(
    (defect) => defect.status !== "verified" && defect.status !== "rejected",
  );
  if (finalVerdict === "pass") {
    return openDefects.length === 0 ? "通过" : "未通过（见测试报告）";
  }
  if (finalVerdict === "fail") return "未通过（见测试报告）";
  // Legacy (non-enforced) report: only "通过" when the validator reports no errors, no open
  // defects, and the 最终结论 line is a strict PASS/通过 enum.
  if (reportCheck.errors.length > 0 || openDefects.length > 0) return "未通过（见测试报告）";
  const conclusionLine = /##\s*最终结论[\s\S]*?\n([^\n#]+)/.exec(testReport)?.[1]?.trim() ?? "";
  const parsed = parseStrictOutcome(conclusionLine.replace(/[*_`#]/g, ""), "final-conclusion");
  if (parsed === "pass") return "通过";
  if (parsed === "fail") return "未通过（见测试报告）";
  return "见测试报告";
}

export async function deliverGa(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: {
    requirementId?: string;
    version?: string;
    notes?: string;
    postRelease?: {
      metrics?: string;
      alertThresholds?: string;
      observationWindow?: string;
      rollbackConditions?: string;
    };
  },
): Promise<string> {
  assertRole(context, [ROLE.lead]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  const delivered = await withState(
    controlDir,
    id,
    { actor: context.agent, action: "ga.deliver" },
    (state) => {
      assertLeadSession(state, context);
      if (state.stage !== "ga" && state.stage !== "ga_analysis") {
        throw new Error(`当前阶段是 ${state.stage}，不能 GA。`);
      }
      if (state.stage === "ga_analysis") {
        const check = canAdvance(state);
        if (!check.ok) throw new Error(formatAdvanceCheck(check));
      }
      // GA must be delivered from the requirement branch, a clean working tree and evidence at the
      // committed HEAD: uncommitted fixes may never slip into the GA record (TODO #33 / J8).
      const flow = branchAndCleanBlockers(state, { requireClean: true, requireHead: true });
      if (flow.blockers.length > 0) {
        throw new Error(
          `GA 交付前分支/工作区/HEAD 校验未通过：\n${flow.blockers.map((item) => `- ${item}`).join("\n")}`,
        );
      }
      // The repository-root guide is part of the delivery contract: GA is refused unless it exists
      // and matches the agents-guide artifact line for line.
      if (!readArtifact(state.controlDir, state.id, "agents-guide")) {
        throw new Error("缺少交付件：agents-guide，不能 GA。");
      }
      if (isWorkflowV2(state)) {
        const analysisBlockers = validateGaAnalysisRecord(state);
        if (analysisBlockers.length > 0) {
          throw new Error(
            `[ERR-GA-003] GA 分析文档契约不满足，不能交付 GA：\n${analysisBlockers.map((item) => `- ${item}`).join("\n")}`,
          );
        }
      }
      const guideBlocker = agentsGuideBlocker(state);
      if (guideBlocker) throw new Error(guideBlocker);
      const clarification = readArtifact(state.controlDir, state.id, "clarification") ?? "";
      const simpleDesign = readArtifact(state.controlDir, state.id, "simple-design") ?? "";
      const testReport = readArtifact(state.controlDir, state.id, "test-report") ?? "";
      // Structured test conclusion (TODO 40/A4): derived from validateTestReport structured result
      // and open defects — never from a whole-text `PASS|通过` regex.
      const testConclusion = deriveTestConclusion(state, testReport);
      // TODO 57/59/83: GA is the final delivery gate; reuse the same evidence matrix + independent
      // verification + post-release closure checks.
      let slotCtx;
      try {
        slotCtx = slotContextForState(state);
      } catch {
        slotCtx = undefined;
      }
      let currentFp = state.codeFingerprint ?? "";
      try {
        currentFp = state.baseCommit
          ? codeFingerprint(state.codeDir, state.baseCommit)
          : codeFingerprint(state.codeDir);
      } catch {
        // non-git fixtures / legacy states: keep the recorded fingerprint (or empty → skipped)
      }
      // Full GA evidence matrix/independent verification apply to Evidence v2 requirements; legacy
      // states keep their historical GA contract (their testing gate already required evidence).
      const gaV2 = state.evidencePolicy?.mode === "v2";
      const gaEvidenceBlockers = gaV2
        ? stageEvidenceBlockers(state, "ga", {
            currentFingerprint: currentFp,
            ...(slotCtx ? { slotCtx } : {}),
            includeSmoke: false,
            reportMarkdown: testReport,
            planMarkdown: readArtifact(state.controlDir, state.id, "test-plan") ?? undefined,
          })
        : [];
      const independent = gaV2
        ? independentVerificationBlockers(state, testReport, {
            currentFingerprint: currentFp,
            ...(slotCtx ? { slotCtx } : {}),
          })
        : [];
      const gaBlockers = [
        ...formatEvidenceBlockers(gaEvidenceBlockers),
        ...formatEvidenceBlockers(independent),
      ];
      if (gaBlockers.length > 0) {
        throw new Error(`GA 交付前证据校验未通过：\n${gaBlockers.map((item) => `- ${item}`).join("\n")}`);
      }
      const postRequired = postReleaseRequired(state);
      const postReleaseSection = [
        "## 上线后监控与回滚",
        "",
        ...(postRequired.required
          ? [
              `- 适用：高风险 release-blocker NFR（${postRequired.nfrIds.join("、")}）`,
              `- 监控指标：${input.postRelease?.metrics?.trim() || "（缺失：请提供监控对象/指标名/采集位置/单位）"}`,
              `- 告警阈值：${input.postRelease?.alertThresholds?.trim() || "（缺失：请提供告警阈值/触发条件）"}`,
              `- 观察期：${input.postRelease?.observationWindow?.trim() || "（缺失：请提供观察时长/起止条件/样本要求）"}`,
              `- 回滚条件：${input.postRelease?.rollbackConditions?.trim() || "（缺失：请提供回滚条件/步骤/责任人）"}`,
            ]
          : ["不适用：无 release-blocker 的可靠性/性能/兼容性 NFR。" ]),
      ].join("\n");
      if (postRequired.required) {
        const acceptedAll = postRequired.nfrIds.every((id) =>
          (state.escalations ?? []).some(
            (escalation) =>
              escalation.status === "resolved" &&
              (escalation.acceptedItems ?? []).some(
                (raw) => String(raw).trim().toLowerCase() === `post-release:${id}`.toLowerCase(),
              ),
          ),
        );
        if (!acceptedAll) {
          const postReleaseChecks = postReleaseBlockers(state, postReleaseSection);
          if (postReleaseChecks.length > 0) {
            throw new Error(
              `[ERR-NFR-057] 高风险 NFR 的 GA 上线后闭环缺失：\n${postReleaseChecks.map((item) => `- [${item.code}] ${item.message}`).join("\n")}\n请通过 req_ga(postRelease={metrics, alertThresholds, observationWindow, rollbackConditions}) 提供，或由真人 acceptedItems 精确接受 post-release:<NFR-ID>。`,
            );
          }
        }
      }
      // Simple mode has no clarification artifact: the merged design is the delivered feature spec.
      const featureSpec = simpleDesign || clarification;
      let commit = "";
      let changes = "";
      try {
        commit = head(state.codeDir);
        changes = diffStat(state.codeDir, state.baseCommit ?? commit);
      } catch {
        commit = "(无法读取 git 信息)";
      }
      const improvementIds = state.gaAnalysis.itemIds;
      const content = [
        `# GA 交付：${state.title}`,
        "",
        `- 需求 ID：${state.id}`,
        `- 类型：${state.type}`,
        `- 交付时间：${nowIso()}`,
        `- 版本：${input.version ?? "未指定"}`,
        `- 分支：${state.branch}`,
        `- base：${state.baseCommit ?? "(无)"}`,
        `- HEAD：${commit}`,
        "",
        "## 交付功能",
        featureSpec ? truncate(featureSpec, 4000) : "(缺少澄清件/简易设计)",
        "",
        "## AI 编码参考",
        readArtifact(state.controlDir, state.id, "agents-guide")
          ? `- ${state.codeDir}/AGENTS.md`
          : "- 未交付",
        "",
        "## 变更摘要",
        changes || "(无 diff 信息)",
        "",
        "## 测试结论",
        testConclusion,
        "",
        "## 证据",
        ...state.evidence.map(
          (item) =>
            `- ${item.id} ${item.kind} exit=${item.exitCode} baseline=${item.baseline} log=${item.logPath}`,
        ),
        "",
        "## 缺陷",
        state.defects.length
          ? state.defects
              .map((defect) => `- ${defect.id} ${defect.severity} ${defect.status} ${defect.title}`)
              .join("\n")
          : "无",
        "",
        "## 已接受的升级与豁免",
        ...acceptedEscalationLines(state),
        "",
        "## NFR 适用性结论",
        nfrApplicabilityEnforced(state)
          ? nfrApplicabilityMaterialSection(state).replace(/^## NFR 适用性结论（继承）\n\n/, "")
          : "legacy（未启用 16 类逐类挑战；沿用旧 NFR 规则）",
        "",
        "## 澄清包版本",
        isWorkflowV2(state) ? packetSummaryLine(state) : "旧需求（legacy）无结构化冻结澄清包。",
        ...(state.clarificationPacket?.history?.length
          ? [
              "| packetVersion | 状态 | changeClass | 影响域 |",
              "|---|---|---|---|",
              ...state.clarificationPacket.history.map(
                (entry) =>
                  `| v${entry.packetVersion} | ${entry.supersededAt ? `superseded(${entry.supersededBy ?? ""})` : "current"} | ${entry.changeClass ?? "初始"} | ${entry.changeAssessment?.domains?.join("、") || "无"} |`,
              ),
            ]
          : []),
        "",
        "## 通用改进项",
        state.gaAnalysis.status === "failed_recorded" && improvementIds.length === 0
          ? "分析未完成（failed_recorded），见「GA 通用改进分析」"
          : improvementIds.length
            ? improvementIds.join("、")
            : "本次未提交通用改进项",
        ...(state.gaAnalysis.fallbackPending
          ? [`- fallback：以下改进项写入 pending 目录，尚未入正式索引：${(state.gaAnalysis.fallbackItemIds ?? []).join("、") || "（无）"}`]
          : []),
        "",
        renderGaAnalysisSection(state),
        "",
        ...(postRequired.required ? [postReleaseSection, ""] : []),
        "## 改进项摘要",
        improvementDigest(),
        "",
        "## 已知限制",
        input.notes ?? "见测试报告。",
        "",
        "## 交付物位置",
        `- 控制目录：${state.controlDir}`,
        `- 代码目录：${state.codeDir}`,
        `- 需求目录：${state.controlDir}/.requirements/${state.id}`,
        `- AI 编码参考：${state.codeDir}/AGENTS.md`,
      ].join("\n");
      // Display artifact is redacted; the fact sources keep their original text.
      const written = writeArtifact(state.controlDir, state.id, "ga", redactSecrets(content));
      appendArtifactRecord(state, {
        kind: "ga",
        path: written.path,
        sha256: written.sha256,
        submittedAt: nowIso(),
        submittedBy: context.agent,
        version: allocateArtifactVersion(state, "ga"),
      });
      const from = state.stage;
      state.stage = "ga";
      state.status = "delivered";
      state.history.push({
        at: nowIso(),
        from,
        to: "ga",
        actor: context.agent,
        reason: "GA delivered",
      });
      // The GA document closes the version trail: export the whole document set locally (never git).
      const docLine = syncRequirementDocs(state);
      return [
        `需求 ${state.id} 已 GA 交付。`,
        `- GA 文档：${written.path}`,
        `- 通用改进项：${improvementIds.length ? improvementIds.join("、") : "无"}`,
        docLine,
      ].join("\n");
    },
  );
  // Archive events / baseline evidence after GA; a failure is only a warning and never changes
  // the GA outcome (the state is already delivered).
  try {
    archiveRequirement(controlDir, id);
    return delivered;
  } catch (error) {
    return `${delivered}\n- 警告：events 归档失败（${redactSecrets((error as Error).message)}）；GA 结果不受影响，可稍后运行 scripts/archive-requirement.mjs 重试。`;
  }
}

export async function cancelRequirement(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: { requirementId?: string; reason: string },
): Promise<string> {
  assertRole(context, [ROLE.lead]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  return withState(
    controlDir,
    id,
    { actor: context.agent, action: "requirement.cancel" },
    (state) => {
      assertLeadSession(state, context);
      if (state.status !== "active") throw new Error("只有 active 需求可以取消。");
      if (!input.reason?.trim()) throw new Error("取消原因不能为空。");
      const from = state.stage;
      state.status = "cancelled";
      state.stage = "cancelled";
      state.history.push({
        at: nowIso(),
        from,
        to: "cancelled",
        actor: context.agent,
        reason: input.reason.trim(),
      });
      return `需求 ${state.id} 已取消：${input.reason.trim()}`;
    },
  );
}

export async function driveAction(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: { requirementId?: string; action: "pause" | "resume" | "status" | "bind"; resetTotal?: boolean },
): Promise<string> {
  assertRole(context, [ROLE.lead]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  return withState(
    controlDir,
    id,
    { actor: context.agent, action: `drive.${input.action}` },
    (state) => {
      if (input.action === "bind" || input.action === "resume") {
        state.leadSessionID = context.sessionID;
      } else {
        assertLeadSession(state, context);
      }
      if (input.action === "pause") {
        state.autoDrive.paused = true;
        state.autoDrive.pauseReason = "manual";
      }
      if (input.action === "resume") {
        state.autoDrive.paused = false;
        state.autoDrive.pauseReason = "";
        state.autoDrive.noProgressCount = 0;
        state.autoDrive.stageContinuations = 0;
        // TODO 72/J11: resume resets stage/no-progress budgets, never the total hard cap unless
        // explicitly requested (resetTotal=true), so the AI cannot bypass the total budget.
        if (input.resetTotal === true) state.autoDrive.continuations = 0;
      }
      if (input.action === "bind") {
        return `已把需求 ${state.id} 绑定到当前主控会话。`;
      }
      return `自动续跑：${state.autoDrive.paused ? "已暂停" : "运行中"}，continuations=${state.autoDrive.continuations}，stageContinuations=${state.autoDrive.stageContinuations ?? 0}${state.autoDrive.pauseReason ? `，原因=${state.autoDrive.pauseReason}` : ""}。`;
    },
  );
}

function formatFailures(failures: Array<{ index: number; genericTitle: string; errors: string[] }>): string {
  return failures
    .map(
      (failure) =>
        `- 第 ${failure.index + 1} 条《${failure.genericTitle || "(无标题)"}》：${failure.errors.join("；")}`,
    )
    .join("\n");
}

export async function improvementAction(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: {
    requirementId?: string;
    action: "submit" | "list" | "triage" | "fail";
    items?: ImprovementSubmission[];
    itemId?: string;
    status?: ImprovementStatus;
    note?: string;
    filter?: { status?: ImprovementStatus; stage?: string; priority?: "P0" | "P1" | "P2" };
    rationale?: string;
    failureKind?: string;
    errorDetail?: string;
    attemptedAt?: string;
    confirmationId?: string;
    materialDigest?: string;
  },
): Promise<string> {
  if (input.action === "list") {
    const items = listImprovements(input.filter ?? {});
    if (items.length === 0) return "没有匹配的通用改进项。";
    return [
      "# 通用改进项",
      "",
      "| ID | 优先级 | 阶段 | 类别 | 标题 | 次数 | 来源 | 状态 |",
      "|---|---|---|---|---|---|---|---|",
      ...items.map(
        (item) =>
          `| ${item.id} | ${item.priority} | ${item.stage} | ${item.category} | ${item.genericTitle.replace(/\|/g, "\\|")} | ${item.occurrences} | ${item.sourceCount} | ${item.status} |`,
      ),
      "",
    ].join("\n");
  }

  if (input.action === "triage") {
    assertRole(context, [ROLE.lead]);
    if (!input.itemId || !input.status) throw new Error("triage 需要 itemId 与 status。");
    const item = triageImprovement(input.itemId, input.status, input.note);
    return `已更新 ${item.id}：${item.status}`;
  }

  if (input.action === "fail") {
    assertRole(context, [ROLE.lead]);
    const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
    const outcome = await withState(
      controlDir,
      id,
      { actor: context.agent, action: "ga.analysis.fail" },
      (state) => {
        assertLeadSession(state, context);
        assertStage(state, ["ga_analysis"]);
        const validated = validateFailRecord(state, {
          failureKind: input.failureKind,
          errorDetail: input.errorDetail,
          attemptedAt: input.attemptedAt,
          confirmationId: input.confirmationId,
        });
        const digest = analystDelivery(state)?.digest ?? input.materialDigest;
        recordGaAnalysisAttempt(state, {
          by: context.agent,
          source: "lead-recorded",
          outcome: "failed",
          error: validated.errorDetail,
          materialDigest: digest,
          materialVersion: analystDelivery(state)?.materialVersion,
          at: validated.attemptedAt ?? nowIso(),
        });
        const submission: ImprovementSubmission = {
          genericTitle: "GA 通用改进分析失败",
          stage: "process",
          category: "process_friction",
          genericPattern:
            "GA 通用改进分析连续失败，导致无法形成可复用的插件改进项",
          rootCause: "分析角色或分析工具不可用，缺少可靠重试与人工兜底",
          recommendation: "为 GA 分析增加重试、失败记录与人工兜底流程",
          target: "process",
          priority: "P1",
          maxSeverity: "major",
          occurrences: 1,
        };
        let ids: string[] = [];
        let fallbackPending = false;
        try {
          const result = submitImprovements(state, [submission]);
          ids = result.accepted.map((item) => item.id);
          fallbackPending = result.fallback;
        } catch {
          // The fallback record must not block GA; failed_recorded is enough.
        }
        markGaAnalysis(state, "failed_recorded", ids, {
          failure: {
            kind: validated.failureKind,
            error: validated.errorDetail,
            recordedBy: context.agent,
            at: validated.attemptedAt ?? nowIso(),
            ...(input.confirmationId ? { confirmationId: input.confirmationId } : {}),
          },
          ...(digest ? { materialDigest: digest } : {}),
          ...(fallbackPending ? { fallbackPending: true, fallbackItemIds: ids } : {}),
        });
        return {
          message: [
            "已记录 GA 通用改进分析失败（failed_recorded）。",
            `- 尝试次数：${state.gaAnalysis.attempts}`,
            `- 失败类型：${validated.failureKind}；错误详情：${validated.errorDetail}`,
            ids.length
              ? `- 改进项：${ids.join("、")}${fallbackPending ? "（写入 pending，尚未入正式索引）" : ""}`
              : "- 改进项写入失败，但已标记 failed_recorded（GA 文档将显式标注分析未完成与残余风险）。",
            "- GA 可以继续，ga.md 会显式输出 failed_recorded 状态/尝试次数/错误/残余风险。",
          ].join("\n"),
        };
      },
    );
    return outcome.message;
  }

  assertRole(context, [ROLE.improvementAnalyst]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  const outcome = await withState(
    controlDir,
    id,
    { actor: context.agent, action: "ga.analysis.submit" },
    (state) => {
      assertStage(state, ["ga_analysis"]);
      // J6: rebuild the material inside the lock and verify the delivered digest (GA analysis
      // always requires digest verification; any state/improvement change invalidates old pages).
      const material = buildReviewMaterial(state, ANALYSIS_STAGE, ROLE.improvementAnalyst);
      const materialDigest = sha256(material.text);
      const delivery = assertReviewInput(state, ANALYSIS_STAGE, ROLE.improvementAnalyst, "", {
        materialDigest,
        requireDigest: true,
      });
      const submissions = input.items ?? [];
      const attemptBase = {
        by: context.agent,
        source: "analyst" as const,
        materialDigest,
        materialVersion: delivery.materialVersion,
      };
      if (submissions.length === 0) {
        try {
          const basis = validateEmptySubmission(state, {
            rationale: input.rationale,
            materialDigest: input.materialDigest,
          });
          recordGaAnalysisAttempt(state, { ...attemptBase, outcome: "empty" });
          markGaAnalysis(state, "completed", [], {
            rationale: basis.rationale,
            materialDigest,
            noFindingsBasis: basis,
            failure: undefined,
            fallbackPending: false,
            fallbackItemIds: undefined,
          });
          return {
            error: undefined,
            message: [
              "已记录：本次未发现与项目无关的通用改进项。",
              `- 无改进项判断依据：${basis.rationale}`,
              `- 素材摘要 sha256=${basis.materialDigest}${basis.materialVersion ? `（材料版本 ${basis.materialVersion}）` : ""}`,
            ].join("\n"),
          };
        } catch (error) {
          const message = (error as Error).message;
          recordGaAnalysisAttempt(state, { ...attemptBase, outcome: "failed", error: message });
          return { error: message, message: "" };
        }
      }
      const result = submitImprovements(state, submissions);
      if (result.failures.length > 0) {
        const message = `通用改进项未通过脱敏/结构校验：\n${formatFailures(result.failures)}\n请改写后重试。`;
        recordGaAnalysisAttempt(state, { ...attemptBase, outcome: "failed", error: message });
        return { error: message, message: "" };
      }
      const ids = result.accepted.map((item) => item.id);
      recordGaAnalysisAttempt(state, { ...attemptBase, outcome: "submitted" });
      markGaAnalysis(state, "completed", ids, {
        materialDigest,
        failure: undefined,
        noFindingsBasis: undefined,
        rationale: undefined,
        ...(result.fallback
          ? { fallbackPending: true, fallbackItemIds: ids }
          : { fallbackPending: false, fallbackItemIds: undefined }),
      });
      return {
        error: undefined,
        message: [
          `已提交 ${result.accepted.length} 条通用改进项。`,
          `- 改进项：${ids.join("、")}`,
          `- 素材摘要 sha256=${materialDigest}（材料版本 ${delivery.materialVersion}）`,
          result.fallback
            ? "- 警告：插件目录不可写，已写入 pending 目录（尚未入正式索引），请稍后同步。"
            : "",
          "下一步：主控调用 req_advance 或 req_ga。",
        ]
          .filter(Boolean)
          .join("\n"),
      };
    },
  );
  if (outcome.error) throw new Error(outcome.error);
  return outcome.message;
}

export { improvementSummary, statusText };
