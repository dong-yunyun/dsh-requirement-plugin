import type {
  ArtifactKind,
  ChangeRequest,
  ImprovementStatus,
  ImprovementSubmission,
  RequirementState,
} from "../types.js";
import { ROLE, STAGE_META } from "../constants.js";
import {
  loadState,
  readArtifact,
  resolveRequirementId,
  withState,
  writeArtifact,
} from "../store.js";
import {
  nowIso,
  truncate,
} from "../util.js";
import {
  canAdvance,
  agentsGuideBlocker,
  formatAdvanceCheck,
} from "../gates.js";
import { branchAndCleanBlockers } from "../flow-gates.js";
import {
  diffStat,
  head,
} from "../git.js";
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
import { ANALYSIS_STAGE, assertReviewInput } from "./review-input.js";
import {
  allocateArtifactVersion,
  allocateId,
  appendArtifactRecord,
  invalidateDownstreamAppendOnly,
} from "../history.js";

/** Resolved escalations and the items the human explicitly accepted, for the GA document. */
function acceptedEscalationLines(state: RequirementState): string[] {
  const resolved = (state.escalations ?? []).filter(
    (escalation) => escalation.status === "resolved",
  );
  if (resolved.length === 0) return ["无"];
  return resolved.map((escalation) => {
    const keys = effectiveAcceptedKeys(escalation);
    return `- ${escalation.id}：${escalation.topic}；裁决：${escalation.decision ?? "(无)"}；明确接受的条目（原文）：${
      escalation.acceptedItems?.length ? escalation.acceptedItems.join("、") : "（无结构化接受条目）"
    }；接受项键（canonical）：${keys.length ? keys.join("、") : "（无）"}`;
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
        };
        const chain = invalidateDownstream(state, change.id, openedAt);
        change.supersededArtifacts = chain.supersededArtifacts;
        change.supersededReviewRounds = chain.supersededReviewRounds;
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
          `已开启变更请求 ${change.id}（${impact}）。`,
          simple
            ? "已重新进入简易设计阶段（simple_design）；下游交付件已失效，执行模式保持简易。"
            : "已重新进入澄清阶段；下游交付件已失效。",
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
      const simple = state.mode === "simple";
      if (!simple && !state.scope.frozen) throw new Error("变更后的范围尚未重新冻结。");
      const review = simple ? simpleReviewApproved(state) : clarificationReviewApproved(state);
      if (!review.ok) {
        throw new Error(
          `变更后的${simple ? "简易评审" : "澄清评审"}尚未完成：\n${review.blockers.map((item) => `- ${item}`).join("\n")}`,
        );
      }
      change.status = "closed";
      change.closedAt = nowIso();
      change.note = input.note ?? change.note;
      const from = state.stage;
      const target: "development" | "design_p1" = simple ? "development" : "design_p1";
      state.stage = target;
      state.history.push({
        at: nowIso(),
        from,
        to: target,
        actor: context.agent,
        reason: `change request ${change.id} closed`,
      });
      return [
        `变更请求 ${change.id} 已关闭。`,
        simple
          ? "简易设计已重新评审通过；下游交付件需要重新开发/测试。"
          : "下游交付件需要重新设计/开发/测试。",
        simple
          ? "下一步：主控调用 req_brief，调起开发角色。"
          : "下一步：主控调用 req_brief，调起一阶段设计人。",
      ].join("\n");
    },
  );
}

export async function escalateAction(
  controlDir: string,
  context: { agent: string; sessionID: string },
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
  },
): Promise<string> {
  assertRole(context, [ROLE.lead]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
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
      escalation.status = "resolved";
      escalation.decision = input.decision.trim();
      escalation.note = input.note?.trim();
      escalation.requirementAction = requirementAction;
      if (acceptedItems.length > 0) {
        escalation.acceptedItems = acceptedItems;
        escalation.acceptedItemKeys = acceptedItemKeys;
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
      ].join("\n");
    },
  );
}

export async function deliverGa(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: { requirementId?: string; version?: string; notes?: string },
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
      const guideBlocker = agentsGuideBlocker(state);
      if (guideBlocker) throw new Error(guideBlocker);
      const clarification = readArtifact(state.controlDir, state.id, "clarification") ?? "";
      const simpleDesign = readArtifact(state.controlDir, state.id, "simple-design") ?? "";
      const testReport = readArtifact(state.controlDir, state.id, "test-report") ?? "";
      const testConclusion = /PASS|通过/.test(testReport) ? "通过" : "见测试报告";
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
        "## 通用改进项",
        improvementIds.length ? improvementIds.join("、") : "本次未提交通用改进项",
        "",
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
    return withState(
      controlDir,
      id,
      { actor: context.agent, action: "ga.analysis.fail" },
      (state) => {
        assertLeadSession(state, context);
        assertStage(state, ["ga_analysis"]);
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
        state.gaAnalysis.attempts += 1;
        let ids: string[] = [];
        try {
          const result = submitImprovements(state, [submission]);
          ids = result.accepted.map((item) => item.id);
        } catch {
          // The fallback record must not block GA; failed_recorded is enough.
        }
        markGaAnalysis(state, "failed_recorded", ids);
        return [
          "已记录 GA 通用改进分析失败。",
          ids.length ? `改进项：${ids.join("、")}` : "改进项写入失败，但已标记 failed_recorded。",
          "GA 可以继续，ga.md 会标注分析未完成。",
        ].join("\n");
      },
    );
  }

  assertRole(context, [ROLE.improvementAnalyst]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  return withState(
    controlDir,
    id,
    { actor: context.agent, action: "ga.analysis.submit" },
    (state) => {
      assertStage(state, ["ga_analysis"]);
      // The analyst preset has no file tools: its only material is the lifecycle digest the plugin
      // delivered, and it must have read all of it before recording conclusions.
      assertReviewInput(state, ANALYSIS_STAGE, ROLE.improvementAnalyst, "");
      const submissions = input.items ?? [];
      state.gaAnalysis.attempts += 1;
      if (submissions.length === 0) {
        markGaAnalysis(state, "completed", []);
        return "已记录：本次未发现与项目无关的通用改进项。";
      }
      const result = submitImprovements(state, submissions);
      if (result.failures.length > 0) {
        throw new Error(
          `通用改进项未通过脱敏/结构校验：\n${formatFailures(result.failures)}\n请改写后重试。`,
        );
      }
      const ids = result.accepted.map((item) => item.id);
      markGaAnalysis(state, "completed", ids);
      return [
        `已提交 ${result.accepted.length} 条通用改进项。`,
        `- 改进项：${ids.join("、")}`,
        result.fallback
          ? "- 警告：插件目录不可写，已写入 pending 目录，请稍后同步。"
          : "",
        "下一步：主控调用 req_advance 或 req_ga。",
      ]
        .filter(Boolean)
        .join("\n");
    },
  );
}

export { improvementSummary, statusText };
