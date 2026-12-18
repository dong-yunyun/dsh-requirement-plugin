import path from "node:path";
import { existsSync } from "node:fs";
import type { RequirementState, Role, Stage } from "../types.js";
import type { ChecklistItem } from "../constants.js";
import {
  ARTIFACT_FILE,
  checklistForStage,
  checklistRange,
  ROLE,
  ROLE_TOOLCHAIN,
  TOOLCHAIN_FALLBACK,
  ROLE_LABEL,
  STAGE_BRIEFS,
  STAGE_BRIEFS_SIMPLE,
  STAGE_META,
  TEMPLATES,
} from "../constants.js";
import {
  blockingObservations,
  canAdvance,
  currentReviewHash,
  executionMode,
  isReviewStage,
  nextStage,
  stagesAfter,
} from "../gates.js";
import {
  artifactFile,
  latestReview,
  openFindings,
  readArtifact,
  requirementFile,
} from "../store.js";
import {
  extractIds,
  normalizeTitle,
  tableRows,
} from "../util.js";
import { effectiveAcceptedKeys } from "../escalation-match.js";
import {
  validateClarification,
  validateP1,
  validateP2,
  validateSimpleDesign,
  validateTestPlan,
} from "../validation.js";
import { deriveBlockedReasons } from "../blocked-on.js";
import { isLegacyRequirement, isWorkflowV2, legacyWorkflowWarning } from "../workflow-version.js";
import {
  protocolStateNotices,
  protocolsForRole,
  renderProtocolAppendix,
} from "../protocol-registry.js";
import { nfrTableForState } from "../nfr-registry.js";
import { redactSecrets } from "../redact.js";
import type { HostQuestionsBridge } from "../host-confirmation.js";
import { packetSummaryLine } from "../clarification-packet.js";
import { clarificationQualityLines } from "../clarification-quality.js";
import {
  TEST_DESIGN_IMPLEMENTATION_BRIEF,
  TEST_DESIGN_ISOLATION_BRIEF,
  testDesignIsolationEnforced,
  testDesignPhaseFor,
} from "../constants.js";
import { activeDesignIsolationAssignment } from "../test-design-state.js";
import {
  nfrApplicabilityEnforced,
  nfrApplicabilityStatusText,
} from "../nfr-applicability.js";
import {
  confirmationTrustLabel,
  highRiskAcceptanceWithoutHost,
} from "../confirmations.js";
import { buildMetrics, renderMetricsSummary } from "../metrics.js";
import { renderNextActions, summarizeNext } from "../next-actions.js";
import { renderBatchBrief } from "../change-batch.js";

export interface ActorContext {
  agent: string;
  sessionID: string;
  /** Injected Host userQuestions bridge (J2); absent in direct-service/legacy callers. */
  hostQuestions?: HostQuestionsBridge;
  /** Tool call id bound to the blocking Host question (`wait:{callId}`). */
  callId?: string;
}

export function assertRole(context: ActorContext, allowed: Role[]): void {
  if (!allowed.includes(context.agent as Role)) {
    throw new Error(
      `当前 Agent 是 ${context.agent}，此操作只允许：${allowed.join("、")}。请让全流程主控调用对应角色。`,
    );
  }
}

export function assertStage(state: RequirementState, stages: Stage[]): void {
  if (!stages.includes(state.stage)) {
    throw new Error(
      `当前阶段是 ${state.stage}（${STAGE_META[state.stage].label}），此操作要求阶段：${stages.join("、")}。`,
    );
  }
}

export function assertLeadSession(
  state: RequirementState,
  context: ActorContext,
): void {
  if (
    context.agent === ROLE.lead &&
    state.leadSessionID &&
    state.leadSessionID !== context.sessionID
  ) {
    throw new Error(
      `需求 ${state.id} 已绑定到另一个主控会话（${state.leadSessionID}）。如要在当前会话接管，请先执行 /req-resume，或在新会话执行 /req-next。`,
    );
  }
}

export function assertStageAuthor(state: RequirementState, role: Role): void {
  const author = STAGE_META[state.stage].author;
  if (author !== role) {
    throw new Error(
      `当前阶段 ${state.stage} 的作者角色是 ${author ?? "(无)"}，${role} 不能提交该阶段交付件。`,
    );
  }
}

/**
 * Reviewers of the current review stage that have not yet approved the current deliverable.
 *
 * "Pending" is exactly the set a review gate would block on: no submission yet, a
 * `changes_requested` decision, or an approval bound to an older hash. Listing them keeps the
 * status banner pointing at the people who still have work to do instead of at the author.
 */
function pendingReviewers(state: RequirementState): Role[] {
  const meta = STAGE_META[state.stage];
  const reviewers = meta.reviewers ?? [];
  if (reviewers.length === 0) return [];
  const currentHash = meta.artifact
    ? currentReviewHash(state, state.stage, meta.artifact)
    : undefined;
  const review = latestReview(state, state.stage);
  return reviewers.filter((reviewer) => {
    const submissions = (review?.submissions ?? [])
      .filter((submission) => submission.reviewer === reviewer)
      .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
    const latest = submissions[submissions.length - 1];
    if (!latest) return true;
    if (latest.decision !== "approved") return true;
    return !currentHash || latest.artifactHash !== currentHash;
  });
}

export function statusText(state: RequirementState): string {
  let checkText = "";
  const blockedReasons = deriveBlockedReasons(state);
  const legacyWarning = legacyWorkflowWarning(state);
  const protocolNotices = protocolStateNotices(state).warnings.filter(
    (item) => item !== legacyWarning,
  );
  let gateCheck: { ok: boolean; to?: Stage; blockers: string[] } | undefined;
  try {
    const check = canAdvance(state);
    gateCheck = check;
    checkText = check.ok
      ? `门禁：通过，可推进到 ${check.to ?? "(终态)"}`
      : `门禁阻塞：\n${check.blockers.map((item) => `- ${item}`).join("\n")}`;
  } catch (error) {
    checkText = `门禁检查失败：${(error as Error).message}`;
  }
  // TODO 28/OPT-10: executable next actions (+ machine-readable json block) and metrics summary.
  let metrics: ReturnType<typeof buildMetrics> | undefined;
  try {
    metrics = buildMetrics(state);
  } catch {
    metrics = undefined;
  }
  const nextSection = gateCheck
    ? renderNextActions(
        summarizeNext(state, gateCheck, metrics
          ? {
              gateBlocks: metrics.gateBlocks,
              verification: metrics.verification,
              defects: metrics.defects,
              rework: metrics.rework,
            }
          : undefined),
      )
    : "";
  const metricsSection = metrics ? renderMetricsSummary(metrics) : "";
  const openQuestions = state.questions.filter(
    (question) => question.blocking && question.status === "open",
  );
  const findings = openFindings(state);
  const defects = state.defects.filter(
    (defect) => defect.status !== "verified" && defect.status !== "rejected",
  );
  const artifacts = Object.values(state.artifacts)
    .filter(Boolean)
    .map((artifact) => `- ${artifact!.kind}: ${artifact!.path} (${artifact!.sha256.slice(0, 12)})`)
    .join("\n");
  // In a review stage the next actor is the reviewer who has not approved yet; the author only
  // appears once the review is approved but open findings still need a rework.
  const reviewStage = isReviewStage(state.stage);
  const awaiting = reviewStage ? pendingReviewers(state) : [];
  const author = STAGE_META[state.stage].author;
  const reworkRole =
    reviewStage && awaiting.length === 0 && openFindings(state, state.stage).length > 0
      ? author
      : undefined;
  const reviewDone = reviewStage && awaiting.length === 0 && !reworkRole;
  const nextRoles: Role[] = reviewStage
    ? awaiting.length > 0
      ? awaiting
      : reworkRole
        ? [reworkRole]
        : []
    : author
      ? [author]
      : [];
  const nextRoleText = nextRoles.length
    ? nextRoles.map((role) => `${role}（${ROLE_LABEL[role]}）`).join("、")
    : reviewDone
      ? "(评审已通过，等待主控推进)"
      : "(无)";
  return redactSecrets([
    `# 需求状态 ${state.id}`,
    "",
    `- 标题：${state.title}`,
    `- 类型：${state.type}`,
    `- 执行模式：${state.mode === "simple" ? "简易（澄清+设计合并，统一评审）" : "标准（完整澄清+两阶段设计+双评审）"}（${state.mode ?? "standard"}）`,
    `- 流程版本：${isLegacyRequirement(state) ? "legacy（v1，旧规则兼容）" : "v2（当前规则）"}`,
    `- NFR 适用性：${nfrApplicabilityStatusText(state)}`,
    ...(testDesignIsolationEnforced(state)
      ? [
          `- 测试设计隔离：enforced；子阶段=${testDesignPhaseFor(state)}；active assignment=${activeDesignIsolationAssignment(state)?.assignmentId ?? "（无）"}；冻结哈希=${state.testPlanFrozenHash ? state.testPlanFrozenHash.slice(0, 12) : "（未冻结）"}${state.testPlanFrozenAt ? `（${state.testPlanFrozenAt}）` : ""}`,
        ]
      : []),
    `- 冻结澄清包：${packetSummaryLine(state)}`,
    `- GA 分析：${state.gaAnalysis.status}（attempts=${state.gaAnalysis.attempts}${state.gaAnalysis.fallbackPending ? "，fallback 待入正式索引" : ""}）`,
    `- 阶段：${state.stage}（${STAGE_META[state.stage].label}）`,
    `- 状态：${state.status}`,
    `- 分支：${state.branch || "(未创建)"}`,
    `- 控制目录：${state.controlDir}`,
    `- 代码目录：${state.codeDir}`,
    `- 设计归档：${state.controlDir}/docs/${state.id}`,
    `- 当前角色：${nextRoleText}`,
    `- 下一阶段：${nextStage(state) ?? "(无)"}`,
    blockedReasons.length ? `- 等待真人：${blockedReasons.join("、")}` : "",
    legacyWarning ? `- 警告：${legacyWarning}` : "",
    ...protocolNotices.map((item) => `- 协议提示：${item}`),
    "",
    "## 门禁",
    checkText,
    "",
    "## 未决事项",
    `- 未回答澄清问题：${openQuestions.length}`,
    `- 未闭环评审意见：${findings.length}`,
    `- 未处置非阻塞评审观察（当前阶段需处置）：${blockingObservations(state).length}；待承接阶段处置：${state.reviews
      .flatMap((review) => review.observations ?? [])
      .filter((observation) => observation.status === "open")
      .filter((observation) => !blockingObservations(state).some((item) => item.id === observation.id)).length}`,
    ...(() => {
      const deferred = state.reviews
        .flatMap((review) => review.observations ?? [])
        .filter((observation) => observation.status === "open")
        .filter((observation) => !blockingObservations(state).some((item) => item.id === observation.id));
      if (deferred.length === 0) return [];
      return deferred.map(
        (observation) =>
          `  - ${observation.id} 承接到 ${observation.ownerStage ?? "(未指定)"} 阶段处置（当前可推进，离开承接阶段前必须处置）`,
      );
    })(),
    `- 未关闭缺陷：${defects.length}`,
    `- 未关闭变更：${state.changes.filter((change) => change.status === "open").length}`,
    `- 问题集版本：questionsRevision=${state.questionsRevision ?? 0}${state.scope.pendingQuestionChanges?.length ? `（冻结后待处置：${state.scope.pendingQuestionChanges.join("、")}）` : ""}${state.scope.staleReason ? `；范围失效原因：${state.scope.staleReason}` : ""}`,
    ...clarificationQualityLines(state),
    ...(state.scope.confirmationTrust
      ? [
          `- 范围确认信任档位：${state.scope.confirmationTrust === "host-ui-answered" ? "Host 中介 UI 回答（插件发起；不验证回答者身份）" : "主控代录、非独立真人证明"}（confirmationId=${state.scope.confirmationId ?? "（无）"}；leadSessionID 仅路由，不作授权凭证）`,
        ]
      : []),
    ...(highRiskAcceptanceWithoutHost(state).length > 0
      ? [
          `- 未独立验证的高风险接受项（GA 残余风险）：${highRiskAcceptanceWithoutHost(state).map((item) => `${item.escalationId}:${item.item}（${item.trustLevel}）`).join("、")}`,
        ]
      : []),
    ...(state.escalations.length > 0
      ? [
          "",
          "## 升级与接受",
          ...state.escalations.map((escalation) => {
            const keys = effectiveAcceptedKeys(escalation);
            const trust =
              escalation.confirmationTrust === "host-ui-answered"
                ? "Host 中介 UI 回答（不验证回答者身份）"
                : escalation.confirmationTrust === "lead-attested"
                  ? "主控代录、非独立真人证明"
                  : "未记录强确认";
            return `- ${escalation.id}（${escalation.status}）：${escalation.topic}；接受项（原文）：${
              escalation.acceptedItems?.length ? escalation.acceptedItems.join("、") : "（无）"
            }；接受项键（canonical）：${keys.length ? keys.join("、") : "（无）"}；信任档位：${trust}；confirmationId：${escalation.confirmationId ?? "（无）"}`;
          }),
        ]
      : []),
    "",
    "## 交付件",
    artifacts || "- 暂无",
    ...(state.baselineTriage?.deferred?.length
      ? [
          "",
          "## 基线后置目标（仅基线跳过；最终验证必须目标存在且当前指纹证据 exit=0，不可豁免）",
          ...state.baselineTriage.deferred.map(
            (record) =>
              `- ${record.command}：targets=${record.targets.join("、")}；status=${record.status}${record.evidenceId ? `；evidence=${record.evidenceId}` : ""}；原因：${record.reason}${record.createdBy ? `（来源 ${record.createdBy}）` : ""}`,
          ),
        ]
      : []),
    "",
    "## 证据",
    state.evidence.length
      ? state.evidence
          .slice(-8)
          .map(
            (item) =>
              `- ${item.id} ${item.kind} exit=${item.exitCode} baseline=${item.baseline} fingerprint=${item.fingerprint.slice(0, 10)}`,
          )
          .join("\n")
      : "- 暂无",
    "",
    nextSection,
    "",
    "## 下一步",
    nextRoles.length
      ? `调用 req_brief 获取 ${nextRoles.join("、")} 的角色简报；完成后由主控调用 req_advance。`
      : reviewDone
        ? "评审已通过：请主控调用 req_advance 推进到下一阶段。"
        : "需求已结束。",
    "",
    metricsSection,
  ]
    .filter(Boolean)
    .join("\n"));
}

function stageChecklist(state: RequirementState, stage: Stage): ChecklistItem[] {
  // A simple-mode stage must not hand its reviewer standard-mode wording for an artifact that will
  // never exist; the wording follows `executionMode`, never the files on disk.
  return checklistForStage(stage, executionMode(state));
}

/** Simple mode has a merged-design variant of the test-plan template (standard output unchanged). */
const SIMPLE_TEMPLATE_KEYS: Partial<Record<string, string>> = {
  "test-plan": "test-plan-simple",
};

function artifactTemplate(state: RequirementState, stage: Stage): string | undefined {
  if (stage === "development") {
    return [TEMPLATES["dev-report"], TEMPLATES["agents-guide"]]
      .filter(Boolean)
      .join("\n\n---\n\n");
  }
  const meta = STAGE_META[stage];
  if (!meta.artifact) return undefined;
  const simple = executionMode(state) === "simple";
  const key = simple ? SIMPLE_TEMPLATE_KEYS[meta.artifact] ?? meta.artifact : meta.artifact;
  return TEMPLATES[key];
}

/** Workflow order used to keep a reviewer's view inside the current stage. */
const STAGE_ORDER: Stage[] = [
  "clarifying",
  "clarification_review",
  "simple_design",
  "simple_review",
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
];

/** The stage that produces each deliverable file. */
const ARTIFACT_STAGE: Record<string, Stage> = {
  "clarification.md": "clarifying",
  "feasibility.md": "clarifying",
  "design-simple.md": "simple_design",
  "design-p1.md": "design_p1",
  "design-p2.md": "design_p2",
  "dev-report.md": "development",
  "agents-guide.md": "development",
  "test-plan.md": "test_design",
  "test-report.md": "testing",
  "traceability.md": "testing",
};

/** Whether one deliverable belongs to the current stage or an earlier one. */
export function isArtifactInScope(file: string, stage: Stage): boolean {
  const produced = ARTIFACT_STAGE[file];
  if (produced === undefined) return true;
  return STAGE_ORDER.indexOf(produced) <= STAGE_ORDER.indexOf(stage);
}

/**
 * The upstream artifact a reviewer authored itself before the stage under review.
 *
 * Two review stages pair an independent reviewer with the author of the previous stage. That author
 * reviews *against its own frozen deliverable*; it must not be shown, or reason from, any later
 * design product.
 */
export function reviewerBaseline(
  state: RequirementState,
  role: Role,
): { files: string[]; stage: Stage } | undefined {
  if (state.stage === "design_p1_review" && role === "req-clarifier") {
    return { files: ["clarification.md", "feasibility.md"], stage: "clarifying" };
  }
  if (state.stage === "design_p2_review" && role === "req-designer-p1") {
    return { files: ["design-p1.md"], stage: "design_p1" };
  }
  return undefined;
}

/** Deliverables that exist only in standard mode; simple mode merges them into design-simple.md. */
const STANDARD_ONLY_FILES = new Set([
  "clarification.md",
  "feasibility.md",
  "design-p1.md",
  "design-p2.md",
]);

function relevantArtifacts(state: RequirementState, role: Role): string[] {
  if (role === "req-improvement-analyst") {
    return ["- 无文件输入：材料由 req_review_input 交付（生命周期摘要 + 已有通用改进项清单，不含路径与代码）"];
  }
  if (
    role === "req-tester" &&
    testDesignIsolationEnforced(state) &&
    testDesignPhaseFor(state) === "design-isolation" &&
    state.stage === "test_design"
  ) {
    return [
      "- 无文件输入：材料由 req_test_basis 交付（仅设计侧：原始需求、澄清问答、可行性、澄清/设计件、设计条目注册表、设计测试点目录 TDP、验收口径语义、NFR、契约/UI、约束继承、范围外、技术栈、设计冻结状态；不含源码/测试代码/diff/dev-report/agents-guide/证据/test-report/缺陷记录）；本 assignment 无文件/搜索/命令工具。",
    ];
  }
  const all: Array<[string, string]> = [
    ["requirement.md", "原始需求"],
    ["qa.md", "澄清问答（审计输入，非冻结事实）"],
    ["clarification-packet.json", "冻结澄清包（唯一事实源）"],
    ["clarification.md", "澄清件"],
    ["feasibility.md", "可行性"],
    ["design-simple.md", "简易设计（澄清+设计合并）"],
    ["design-p1.md", "一阶段设计"],
    ["design-p2.md", "二阶段设计"],
    ["dev-report.md", "开发报告"],
    ["agents-guide.md", "AI 编码参考（AGENTS.md）"],
    ["test-plan.md", "测试计划"],
    ["test-report.md", "测试报告"],
    ["traceability.md", "追踪矩阵"],
    ["state.json", "状态快照"],
    ["events.jsonl", "审计日志"],
  ];
  const includeAll = role === "req-lead";
  const roleFiles: Record<string, string[]> = {
    "req-clarifier": ["requirement.md", "qa.md", "clarification.md", "feasibility.md", "clarification-packet.json"],
    "req-quality-reviewer": ["requirement.md", "clarification.md", "feasibility.md", "qa.md", "design-simple.md", "clarification-packet.json"],
    "req-designer-p1": ["clarification.md", "feasibility.md", "clarification-packet.json", "design-p1.md"],
    "req-reviewer-p1": ["clarification.md", "feasibility.md", "clarification-packet.json", "design-p1.md"],
    "req-designer-p2": ["clarification.md", "clarification-packet.json", "design-simple.md", "design-p1.md", "design-p2.md"],
    "req-reviewer-p2": ["design-p1.md", "design-p2.md", "clarification-packet.json"],
    "req-developer": [
      "clarification.md",
      "clarification-packet.json",
      "design-simple.md",
      "design-p1.md",
      "design-p2.md",
      "dev-report.md",
      "agents-guide.md",
    ],
    "req-code-reviewer": ["design-simple.md", "design-p2.md", "clarification-packet.json", "dev-report.md", "agents-guide.md", "test-plan.md"],
    "req-tester": [
      "clarification.md",
      "clarification-packet.json",
      "design-simple.md",
      "design-p1.md",
      "design-p2.md",
      "test-plan.md",
      "test-report.md",
    ],
    "req-lead": all.map(([file]) => file),
  };
  const chosen = new Set(includeAll ? all.map(([file]) => file) : roleFiles[role] ?? all.map(([file]) => file));
  // A reviewer always needs the deliverable under review, whatever role it plays elsewhere.
  if ((STAGE_META[state.stage].reviewers ?? []).includes(role)) {
    const reviewed = STAGE_META[state.stage].artifact;
    const reviewedFile = reviewed ? ARTIFACT_FILE[reviewed] : undefined;
    if (reviewedFile) chosen.add(reviewedFile);
  }
  const simple = executionMode(state) === "simple";
  return all
    .filter(
      ([file]) =>
        chosen.has(file) &&
        isArtifactInScope(file, state.stage) &&
        !(simple && STANDARD_ONLY_FILES.has(file)),
    )
    .map(([file, label]) => {
      const full = requirementFile(state.controlDir, state.id, file);
      // Simple mode must never point a role at a standard-mode deliverable that will not exist; a
      // not-yet-produced simple-mode deliverable is marked instead of being silently listed.
      if (simple && !existsSync(full)) return `- ${label}：${full}（尚未产生）`;
      return `- ${label}：${full}`;
    });
}

export function briefText(
  state: RequirementState,
  role: Role,
  options?: { batchId?: string },
): string {
  const stage = state.stage;
  const meta = STAGE_META[stage];
  const isReviewer = (meta.reviewers ?? []).includes(role);
  const isIsolationBrief =
    role === "req-tester" &&
    testDesignIsolationEnforced(state) &&
    stage === "test_design" &&
    testDesignPhaseFor(state) === "design-isolation";
  const isImplementationBrief =
    role === "req-tester" &&
    testDesignIsolationEnforced(state) &&
    stage === "test_design" &&
    testDesignPhaseFor(state) === "test-implementation";
  const template = isReviewer || isIsolationBrief ? undefined : artifactTemplate(state, stage);
  const checklist = stageChecklist(state, stage);
  const stageBrief = isIsolationBrief
    ? TEST_DESIGN_ISOLATION_BRIEF
    : isImplementationBrief
      ? TEST_DESIGN_IMPLEMENTATION_BRIEF
      : executionMode(state) === "simple"
        ? STAGE_BRIEFS_SIMPLE[stage] ?? STAGE_BRIEFS[stage]
        : STAGE_BRIEFS[stage];
  let checkText = "";
  try {
    const check = canAdvance(state);
    checkText = check.ok
      ? "当前门禁已满足。"
      : `当前门禁阻塞：\n${check.blockers.map((item) => `- ${item}`).join("\n")}`;
  } catch (error) {
    checkText = `门禁检查失败：${(error as Error).message}`;
  }
  const instructions: string[] = [];
  if (role === "req-lead") {
    instructions.push(
      "你是主控，不写交付件。先调用 req_status，再按当前阶段调起对应角色。",
      "评审阶段先收集全部评审人意见，再让作者一次性闭环。",
      "只有澄清提问、范围确认、评审争议、可行性不可行、热修改授权需要找真人。",
      "每次推进前调用 req_advance；被阻塞时按阻塞项处理。",
    );
  } else if (isReviewer) {
    const baseline = reviewerBaseline(state, role);
    instructions.push(
      "你是评审人。先调用 req_review_input 取完整材料（分页要取完），再按检查清单逐项评审；材料之外的事实一律不得假设。",
      "使用 req_review_submit 提交结论与结构化意见；非阻塞观察写入 observations[]（带 ownerRole/ownerStage/description/location/suggestion），它不阻塞批准，但未处置会阻断阶段推进，由负责人或主控用 req_finding(action=\"dispose\", observationId=\"OBS-xxx\", note=\"处置结论\") 处置。",
      "minor 只能用于格式/表达问题；blocker/major 不能豁免。",
      "批准前必须确认所有意见已闭环，且交付件哈希未变化。",
    );
    if (baseline) {
      instructions.push(
        `你是「${STAGE_META[baseline.stage].label}」的作者：本次评审以上一阶段你自己的冻结产出（${baseline.files.join("、")}）为准。`,
        "只判断被评审交付件是否忠实还原你的冻结件（CR 范围内的部分还要检查是否已被正确扩展/修正）；不要引用、也不要假设任何后续阶段的设计产物。",
        "未在 CR 范围内的冻结件保持不变；CR 打开时，CR 范围内的冻结件必须被检查是否已扩展。",
        "CR 打开时：若被评审交付件没有就地扩展受影响模块、或没有「## 变更影响」小节，应提 major 意见。",
      );
    } else if (state.changes.some((change) => change.status === "open")) {
      instructions.push(
        "本次评审处于 CR 范围内：核对被评审设计件的「## 变更影响」矩阵，以及受影响的既有模块是否已在正文中就地扩展；缺失或只追加新章节时提 major 意见。",
      );
    }
    if (
      role === "req-quality-reviewer" &&
      (stage === "clarification_review" || stage === "simple_review") &&
      nfrApplicabilityEnforced(state)
    ) {
      instructions.push(
        "NFR 适用性挑战（H3）：按材料中的 16 类适用性表与问句库，对不适用类别逐类提交 nfrApplicabilityChallenges（category/questionId/question/answer/verdict(upheld|overturned)/reason）；零适用须 16 类全部 upheld 并提交 nfrApplicabilityConfirmed=true；有适用项须提交 nfrPriorityConfirmed=true；作者/主控不能自确认，存在 overturned 不能批准（须改交付件补指标）。",
      );
    }
    if (role === "req-code-reviewer") {
      instructions.push("代码评审还要确认代码目录根 AGENTS.md 已提交且与项目一致（CR-10）。");
      instructions.push(
        "逐项给证据；CR-11（内聚）、CR-12（耦合）、CR-13（复用）必须引用 dev-report §7「架构与复用」的具体行（模块/职责与行数、依赖方向、复用文件:行号、重复实现检查），只写「合理/已检查」不算证据。",
        "CR-14：逐个契约项（IF/接口字段/帧字段/界面元素）核对是否真实实现并断言了生产端→传输帧→消费端链路；仅测构造函数/纯函数不算覆盖，未接线即提 blocker/major。",
        "CR-15：界面类需求或含前端/静态资源变更的交付必须有当前代码指纹下通过的 smoke 证据（日志含 SMOKE_HTTP_OK、SMOKE_ASSETS_OK、逐资源 SMOKE_ASSET_OK；有浏览器时 SMOKE_BROWSER_OK viewport=1280x800 interaction=...；无浏览器时须有真人 acceptedItems 接受 smoke:browser）；仅静态源码断言不算。",
        "CR-16：核对设计与实现文件清单一致——二阶段设计/简易设计声明的 MOD 路径、界面元素映射文件、交付文件清单均实际存在于代码目录且非空，界面元素/接口条目均已映射到实现文件与测试；缺失未获真人接受（file:<path>）或未经变更流程改写设计即提 blocker。",
        "CR-17：检视范围（新需求）为产品源码 + 构建/工具脚本 + 构建/工具配置 + 依赖清单与锁文件（独立类别，全部进入 diff 与评审失效指纹；旧需求 legacy 按旧范围并 warning）；测试源码/第三方/产物/证据/文档已排除并在「已排除的第三方/非源码交付件」段落逐项列明（路径/数量/原因），不得因排除项未进入 diff 而当作已检查；设计注册表解析错误 fail-closed；设计交付文件清单外的产品源码改动未获真人 acceptedItems(scope:<path>) 精确接受即提 blocker。",
        "CR-18：核对构建与工具链原则（IMP-0045）——自研源码与可重建依赖/工具链缓存分界（源码与仓库根 build/ 构建脚本入库；缓存/工具链目录只留本地、按忽略规则排除、已入索引用 git rm --cached 移出且不删本地缓存）、版本锁定（依赖锁文件入库、git 依赖固定 commit/tag、工具链固定版本文件如 .nvmrc/rust-toolchain.toml）、构建脚本目录（build/）与缓存清理命令（build/<script> -Clean）真实可执行且清理不删源码/锁文件、构建阶段网络边界与运行时网络说明、忽略规则与构建/开发文档（README.md、AGENTS.md）已同步，且与 dev-report §8 一致；缺项或与实际仓库不符即提 blocker/major。",
      );
      if (stage === "test_code_review") {
        instructions.push(
          "测试代码评审按 " + checklistRange("TR") + " 逐项核对；必须以测试计划的 §6 设计条目覆盖矩阵、§7 存在性/负向测试、§11 契约接线矩阵为依据，覆盖全部设计条目，不允许只审已实现部分；TR-07 核对测试代码检视范围仅测试源码交付件，排除清单已列明，产品源码改动路径单独列出用于 TR-03 核对。",
        );
      }
    }
  } else if (role === "req-developer") {
    const simple = executionMode(state) === "simple";
    instructions.push(
      "先调用 req_dev_start 建/切分支并记录基线。基线前若本需求才创建测试文件/脚本/构建产物，用 req_config(baselineDeferred=[{command,targets,reason}]) 或 req_dev_start(deferredBaselineCommands=[...]) 显式声明（目标不存在时自动延后，最终验证必须目标存在且当前指纹证据通过，不可豁免）；未声明的新目标失败不要用 baselineExpectedFailures 掩盖（示例：deferredBaselineCommands=[{command:\"unit\",targets:[\"test/unit/feature.test.mjs\"],reason:\"本需求新增单测文件，基线尚不存在\"}]）。",
      ...(state.type === "hotfix"
        ? [
            "热修入口（TODO 71）：req_dev_start 前必须已提交 hotfix-note（问题描述/根因假设/影响范围/复现用例与验证/热修授权/回滚策略/验证策略）并通过授权（confirmationId 或 resolved ESC 接受项 hotfix:<id>）；热修不进入 design_p1/p2，testing 之后直接 ga_analysis。",
          ]
        : []),
      `按${simple ? "简易设计（design-simple.md）" : "二阶段设计（design-p2.md）"}实现；编写开发视角单测与功能测试。`,
      "源码完成后用 req_artifact(kind=agents-guide) 交付代码目录根 AGENTS.md（含 §7「构建与工具链约定」）。",
      "提交所有代码（含 AGENTS.md），确保工作区干净（提交后再请求评审/交付；dirty 可跑测试但不可交付）。代码评审检视本需求产品源码 + 构建/工具脚本 + 构建/配置/依赖清单与锁文件（测试源码、第三方、产物、证据、文档排除）；设计交付文件清单外的产品源码改动会被门禁阻断，需移除或走变更/升级接受。",
      "调用 req_verify 跑 build/unit/functional，必须全部通过。缺陷修复时在 req_defect(action=\"fix\") 声明影响面：局部修复传 impactScope=\"local\" 与 affectedTests=[...]，先让测试/开发用 req_verify(scope=\"targeted\", targets=[...]) 跑受影响测试（需主控配置 targeted 命令，支持 {targets} 占位），局部通过后全局验证只执行一次；全局修复省略或传 impactScope=\"global\"。同一修复轮次重复全局验证被拒绝，需重新修复进入新一轮。",
      "界面类需求或含前端/静态资源变更（html/css/js/jsx/tsx/vue/svelte 或设计声明的前端交付文件）时，必须让主控用 req_config(commands={smoke:\"...\"}) 配置界面冒烟命令，并用 req_verify(names=[\"smoke\"]) 产出当前代码指纹下 exit=0 的 smoke 证据：日志含 SMOKE_HTTP_OK、逐资源 SMOKE_ASSET_OK、汇总 SMOKE_ASSETS_OK；有浏览器时 SMOKE_BROWSER_OK viewport=1280x800 interaction=<动作>，无浏览器时须由真人 req_escalate(action=\"resolve\", acceptedItems=[\"smoke:browser\"]) 接受真实渲染风险。",
      "设计声明的必需交付文件（MOD 路径、界面元素映射文件、交付文件清单）必须真实存在于代码目录且非空；缺失不得静默省略，必须实现，或由真人 req_escalate(action=\"resolve\", acceptedItems=[\"file:<path>\"]) 接受 / 走变更流程改写设计。",
      "用 req_artifact 提交 dev-report，变更文件包含 AGENTS.md。",
      "dev-report 必须写 §7「架构与复用」：模块/职责与行数、依赖方向、复用文件:行号、新增公共逻辑、重复实现检查、耦合权衡；代码评审按 CR-11～CR-13 核对。",
      "构建与工具链原则（IMP-0045）：自研源码（含仓库根 build/ 下的构建与清理脚本）入库；有官方来源的依赖与工具链在构建阶段下载，本地缓存可复用但不入库；node_modules/、.rust/、.toolchain/、.venv/ 等缓存/工具链目录只留本地并按忽略规则处理，已入 git 索引的用 git rm --cached 移出索引、不删除本地缓存；依赖锁文件入库、git 依赖固定 commit/tag、工具链固定版本文件（如 .nvmrc/rust-toolchain.toml）；仓库根 build/ 集中存放构建脚本并提供缓存清理命令（build/build.ps1 -Clean 或等价 build/<script> -Clean）；写清构建阶段网络边界与运行时是否依赖网络；同步更新构建/开发文档（README.md、AGENTS.md）与忽略规则（.gitignore 或 .git/info/exclude）。dev-report 必须写 §8「构建与工具链」（8.1 源码/缓存边界、8.2 版本锁定、8.3 构建脚本目录与清理命令、8.4 网络边界、8.5 忽略规则与文档同步），缺章节或关键要素校验 error；代码评审按 CR-18、测试按 TS-22 核对。",
      "缺陷修复触及执行路径（性能/资源敏感）时须在 req_defect(action=\"fix\", touchesExecutionPath=true, impactAnalysis=\"...\") 标明；需求存在 NFR 指标时同理，缺陷验证前必须有当前指纹下通过、修复后的 nfr 证据（req_verify(names=[\"nfr\"])，IMP-0038）。",
      simple
        ? "实质偏差回改简易设计（simple-design）并重审；细节偏差写入开发报告。"
        : "实质偏差回改二阶段设计并重审；细节偏差写入开发报告。",
    );
    if (stage === "code_review") {
      instructions.push(
        "代码评审要求返工后，可在本阶段重新提交 dev-report：先重跑 req_verify 更新证据，再更新报告。",
      );
    }
  } else if (role === "req-tester") {
    if (isIsolationBrief) {
      const assignment = activeDesignIsolationAssignment(state);
      instructions.push(
        `当前是 enforce 的 test_design(design-isolation) 子阶段${assignment ? `，active assignment=${assignment.assignmentId}` : "，尚无 active assignment：请主控先 req_test_design(open_design_assignment)"}；你的工具面由插件在 Host 工具层施加 restrict/guard 并由 getAll 校验（无文件/搜索/命令/写入/提问/子代理）。`,
        "先调用 req_test_basis 取完全部页面（缺页会拒绝提交；材料变化需从 part 0 重取）；材料是你唯一信息源，不得读取或假设实现。",
        "按设计测试点目录（TDP）设计 TC：每个 TDP 至少 1 个 TC、每个 TC 列出具体 TDP；正向与反向/边界 oracle 必须可判定且非占位；证据模式为 automated/manual/review；计划 §1 写设计依据与 TDP/材料摘要。",
        "用 req_artifact(kind=test-plan) 提交；提交成功即冻结计划、释放隔离策略并关闭本 assignment，进入 test-implementation 子阶段。",
        "不可判定的设计点回报主控（不得自行调用 ask_user_question/req_question/req_escalate/req_scope_confirm，已被策略拒绝）；不要调用 req_status/req_brief/req_review_input 等非白名单工具。",
      );
    } else if (isImplementationBrief) {
      instructions.push(
        "测试计划已冻结：按冻结计划与 TDP/设计 oracle 编写测试代码，测试名/describe/函数名或紧邻注释写 TC-ID 稳定映射（每个冻结 TC 至少一个测试，一个测试条目只能有一个主 TC；或维护 test/tc-map.json）。",
        "不得修改/重新提交 test-plan（会被拒绝；计划修改走主控 req_test_design(reopen_plan)）；不得以 dev-report/实现现状改写设计期望；不得删除/跳过冻结 TC。",
        "执行与报告在 testing 阶段：test-report 必须含「计划 vs 实际执行」（含证据映射/说明）、严格最终结论、每个冻结 TC 的有效 EV，新场景只写「## 12. 实现补充用例」（SUP-NNN，append-only）。",
      );
    } else {
      instructions.push(
        "从测试视角独立设计用例；先独立设计，再与 P2 用例对照。",
        "用 req_artifact 提交 test-plan，写清独立设计、NFR 验证方案、与 P2 差异。",
      );
    }
    instructions.push(
      "测试设计以设计条目注册表为输入（从上游设计件抽取的 REQ/FP/TP/MOD/IF/WB/DTC/接口契约字段与界面元素）：test-plan 必须有 §6 设计条目覆盖矩阵（全部条目逐条覆盖）、§7 存在性/负向测试、§11 契约接线矩阵（生产端→传输帧→消费端）；缺任一条目/缺存在性用例/缺契约接线都会被校验 error 阻断，不得只覆盖已实现部分。",
      "契约项（IF/字段/帧字段/界面元素）必须断言端到端链路并对应已有 TC；仅测构造函数/纯函数不算覆盖；设计要求无契约项时 test-plan 写「不适用：无接口/帧/界面字段」。",
      "未覆盖/未自动化/人工走查/无法测量条目不得只写进风险：test-report 必须有「计划 vs 实际执行」（全部计划 TC 的结果与证据ID）和「未覆盖/未自动化条目」（每行填升级ID ESC-xxx，指向已由真人 req_escalate(action=\"resolve\", acceptedItems=[...]) 解决并明确接受的记录），否则 testing/GA 门禁阻断。",
      "新增自动化测试代码放在测试目录；测试代码评审通过后再执行。",
      "界面类/含前端静态资源变更的交付必须执行 smoke 命令并留存当前代码指纹下 exit=0 的 smoke 证据（req_verify(names=[\"smoke\"])；日志含 SMOKE_HTTP_OK、SMOKE_ASSETS_OK、逐资源 SMOKE_ASSET_OK；有浏览器时 SMOKE_BROWSER_OK viewport=1280x800 interaction=...；无浏览器时须有真人 acceptedItems 接受 smoke:browser）；仅源码静态断言不算覆盖（TS-18）。",
      "调用 req_verify 执行功能回归；用 req_defect 提缺陷/验证缺陷。缺陷回归分层（TS-19）：局部修复先要求开发用 req_defect(action=\"fix\", impactScope=\"local\", affectedTests=[...]) 登记，再用 req_verify(scope=\"targeted\", targets=[...]) 跑受影响测试（目标须覆盖缺陷 linkedCase 与 affectedTests），局部通过后再执行一次全局验证（req_verify(names=[\"functional\"])）；全局修复直接全局一次；同一修复轮次（fixedAt+当前指纹）重复全局验证会被拒绝，需修复进入新一轮。test-report 必须有「缺陷回归验证」章节（缺陷/影响面/局部证据/全局证据（每轮一次）/说明）。",
      "所有缺陷闭环、NFR 有证据后，用 req_artifact 提交 test-report。缺陷触及执行路径或需求存在 NFR 指标时，缺陷验证前必须有当前指纹下通过、修复后的 nfr 证据（req_verify(names=[\"nfr\"])，IMP-0038）；测试脚本清理子进程/端口/临时文件并断言无残留（TS-20，计划 §12 / 报告 §10）；含连接/会话/异步生命周期的需求覆盖终态守卫与迟到/重复/乱序事件 TC 并把真实连接层冒烟纳入回归（TS-21，计划 §13 / 报告 §11）；构建与工具链按 TS-22 验证并在测试报告/证据记录结果：实际执行缓存清理命令（如 build/<script> -Clean）并重新构建成功（可复现构建），核对依赖锁文件与工具链固定版本文件（如 .nvmrc/rust-toolchain.toml）入库、git 依赖固定 commit/tag、node_modules/、.rust/ 等缓存/工具链目录未入 git 索引且被忽略规则覆盖、dev-report §8 网络边界/文档更新与仓库实际一致。",
    );
  } else if (role === "req-improvement-analyst") {
    instructions.push(
      "只提取与项目无关的通用改进项；项目内不写复盘。",
      "读完整素材（生命周期摘要 + 已有通用改进项清单）后调用 req_improvement 提交 0..10 条。",
      "提交前对照已有通用改进项清单：同属一个通用模式时在对应 item 上填 mergeInto: \"<该条 ID>\" 合并到已有条目，不要新建编号；ID 只放 mergeInto，不写进 genericTitle / genericPattern 等文本字段。",
      "禁止项目名、客户名、需求/评审/缺陷 ID、功能名、路径、代码、URL、人员姓名。",
      "每条必须有 genericPattern、rootCause、recommendation、target。",
    );
  } else {
    instructions.push(
      "只做本角色产出，不越权修改其他交付件，不推进阶段。",
      "使用 req_artifact 提交交付件；校验失败按错误修正后重试。",
      "冻结澄清包（clarification-packet.json）是下游唯一事实源：已答问题必须登记 disposition（incorporated 带 refs / no-impact 带理由与确认人 / superseded），答案必须落到澄清件或简易设计。",
      "验收口径语义表在 v2 必须标注「来源」与「来源凭证」（提出人=Q-NNN/CONF-NNN；既有契约=文件#符号/IF-xxx/REQ-xxx；评审接受=评审阶段+round/F-/ESC-xxx）。",
    );
    if (role === "req-designer-p2" && executionMode(state) === "simple") {
      instructions.push(
        "简易模式补问：技术栈/验收口径存在分歧或未记录时，可直接调用 req_question(action=\"add\") 登记阻塞问题（给出 2–4 个候选、推荐项与推荐理由），由主控向提出人提问并 req_question(action=\"answer\")；回答后更新 simple-design §1.1/§12 再提交，无需另调 clarifier。",
      );
    }
    if (role === "req-clarifier") {
      instructions.push(
        "提交澄清件前必须先问技术栈：把「预期编码技术栈」作为阻塞问题（req_question(action=\"add\")，由主控转达），给出 2–4 个候选 + 1 个推荐项 + 推荐理由，并把答复写入澄清件 §技术栈与运行环境（需求提出人确认）；不得自行替提出人决定。",
        "界面类需求判定与交付：在澄清件显式写「界面类需求：是/否」（或功能需求/功能原型含前端/GUI/页面/界面/浏览器/DOM/CSS/视口关键词）；为「是」时必须完成 §12：低保真界面示意图/页面流向图（可验证的 mermaid/ASCII 图代码块或图片引用）+ 界面元素清单（元素ID | 区域 | 必需元素 | 状态 | 操作路径 | 目标视口；元素ID 用 UI-NNN）；缺图或元素清单校验 error（CL-15）。",
        "验收口径语义：必须完成「验收口径语义」章节，逐条 REQ 填写 判定入口 | 边界条件 | 反证条件 | 阈值归属；四项必须可判定，不得写「无/待定/TBD/视情况」，缺行或占位校验 error（CL-16，IMP-0021）。",
      );
    }
    if (role === "req-designer-p1" || role === "req-designer-p2") {
      instructions.push(
        executionMode(state) === "simple"
          ? "技术栈以 simple-design §1.1「技术栈（需求提出人确认）」为准；未覆盖时通过主控向提出人补问，不得默认沿用或自行选择。"
          : "技术栈以澄清件 §技术栈与运行环境（需求提出人确认）为准；未记录时先反馈主控补问，不得自行决定或更换。",
        executionMode(state) === "simple"
          ? "界面类需求（simple-design 声明「界面类需求：是」或功能需求/功能原型命中界面关键词）必须补齐 §9 界面示意图与元素清单、§10 界面布局与状态矩阵（区域位置与层级/尺寸或栅格/最小视口/滚动策略/颜色/字体规范/状态样式；状态|触发|界面表现|操作|下一状态）、§11 界面元素映射表（UI-NNN | DOM选择器/CSS | 文件 | 接口字段/帧字段）与交付文件清单（文件路径 | 职责 | 对应元素/区域），缺任一校验 error（SM-12）。必须新增 §12「验收口径语义」（逐条 REQ 判定入口/边界条件/反证条件/阈值归属，非占位，SM-14）与 §13「约束继承与新增」（约束 | 分类（继承自基线/新增/待定） | 来源/依据；新增须标来源，待定非零须经 req_escalate 获真人裁决并注明 ESC-xxx，SM-13）。"
          : role === "req-designer-p1"
            ? "界面类需求（澄清件声明或功能需求/功能原型命中界面关键词）必须补齐 §11：详细线框图/布局图（区域位置与层级、固定尺寸或栅格、最小视口、滚动策略、颜色/字体规范、状态样式）与交互流程状态矩阵（状态 | 触发 | 界面表现 | 操作 | 下一状态），缺任一校验 error（P1-12）。必须新增「约束继承与新增」分区表（约束 | 分类（继承自基线/新增/待定） | 来源/依据）：新增约束标明来源或发起澄清，待定项非零须经 req_escalate 获真人裁决且在来源列注明 ESC-xxx，未裁决不得带入下游（P1-13）。"
            : "界面类需求必须补齐 §3.2 界面元素映射表（澄清件界面元素清单每个 UI-NNN 映射到 DOM选择器/CSS/真实实现文件/接口字段/帧字段/状态）与 §3.3 交付文件清单（真实相对文件路径 | 职责 | 对应元素/区域 UI-NNN）；UI 元素不要重复写进 §3.1 契约表；缺映射/缺文件或元素未映射校验 error（P2-12）。写出的交付文件路径会在开发/代码评审/测试/GA 门禁与代码目录核对。必须新增「约束继承与新增」分区表（约束 | 分类（继承自基线/新增/待定） | 来源/依据）：新增约束标明来源或发起澄清，待定项非零须经 req_escalate 获真人裁决且注明 ESC-xxx，未裁决不得带入下游（P2-13）。",
      );
    }
    if (role === "req-designer-p2") {
      instructions.push(
        executionMode(state) === "simple"
          ? "构建与工具链（IMP-0045）：必须新增 §14「构建与工具链」，写清自研源码与可重建依赖/工具链缓存边界（源码与仓库根 build/ 构建脚本入库；依赖/工具链构建期下载、本地缓存可复用但不入库；缓存/工具链目录只留本地、按忽略规则排除，已入索引用 git rm --cached 移出且不删本地缓存）、版本锁定（依赖锁文件入库、git 依赖固定提交/标签、工具链固定版本文件如 rust-toolchain.toml/.nvmrc）、仓库根构建脚本目录（如 build/）与缓存清理命令（如 build/<script> -Clean）、构建阶段网络边界与运行时是否依赖网络的说明、忽略规则与构建/开发文档更新；缺章节或关键要素校验 error，代码评审按 CR-18、测试按 TS-22 核对。"
          : "构建与工具链（IMP-0045）：必须新增 §15「构建与工具链」，写清自研源码与可重建依赖/工具链缓存边界（源码与仓库根 build/ 构建脚本入库；依赖/工具链构建期下载、本地缓存可复用但不入库；缓存/工具链目录只留本地、按忽略规则排除，已入索引用 git rm --cached 移出且不删本地缓存）、版本锁定（依赖锁文件入库、git 依赖固定提交/标签、工具链固定版本文件如 rust-toolchain.toml/.nvmrc）、仓库根构建脚本目录（如 build/）与缓存清理命令（如 build/<script> -Clean）、构建阶段网络边界与运行时是否依赖网络的说明、忽略规则与构建/开发文档更新；缺章节或关键要素校验 error，代码评审按 CR-18、测试按 TS-22 核对。",
      );
    }
    if (stage === "simple_design") {
      instructions.push(
        "简易模式：用 req_artifact(kind=simple-design) 提交一份轻量合并设计（design-simple.md，8 节、建议 ≤200 行、NFR ≥4 类），不要另行提交澄清件/可行性/design-p1/design-p2，也不要做标准模式的完整 DFX/WB/DTC/逐接口错误码。",
      );
    }
    if (stage === "simple_review") {
      instructions.push(
        "简易评审要求修改时，重新提交 simple-design（版本 +1）；新哈希会重新接受评审，旧的评审意见随交付件变化失效。",
      );
    }
  }

  const authorProtocols = protocolsForRole(role);
  if (authorProtocols.length > 0) {
    instructions.push(
      `机器校验协议（作者速查见下方附录）：${authorProtocols.map((id) => `\`${id}\``).join("、")}；完整文法/逐字 valid+invalid 示例可调用 req_protocol(id=...)，提交前可用 req_preflight 一次列出全部文法/结构问题；干跑可用 req_artifact(dryRun=true)。`,
    );
  }
  const roleFiles = relevantArtifacts(state, role);
  const blockedReasons = deriveBlockedReasons(state);
  const legacyWarning = legacyWorkflowWarning(state);
  const protocolNotices = protocolStateNotices(state).warnings.filter(
    (item) => item !== legacyWarning,
  );
  return redactSecrets([
    `# 角色简报：${ROLE_LABEL[role]}（${role}）`,
    "",
    `- 需求：${state.id} ${state.title}`,
    `- 当前阶段：${stage}（${meta.label}）${isIsolationBrief ? " · 子阶段：design-isolation" : isImplementationBrief ? " · 子阶段：test-implementation" : ""}`,
    `- 执行模式：${state.mode === "simple" ? "简易（simple）" : "标准（standard）"}`,
    `- 流程版本：${isLegacyRequirement(state) ? "legacy（v1，旧规则兼容）" : "v2（当前规则）"}`,
    ...(isIsolationBrief
      ? []
      : [
          `- 冻结澄清包：${packetSummaryLine(state)}`,
          ...clarificationQualityLines(state),
          ...(blockedReasons.length ? [`- 等待真人：${blockedReasons.join("、")}`] : []),
          ...(legacyWarning ? [`- 警告：${legacyWarning}`] : []),
          ...protocolNotices.map((item) => `- 协议提示：${item}`),
        ]),
    ...(String(role).includes("reviewer")
      ? [
          "- 评审清单（J1）：核心项禁止 NA；可 NA 项由插件按结构化适用性事实（ApplicabilityFacts）判定，必须填写 naReason 与引用结构化事实的 applicabilityBasis（如 facts:uiRequirement=no 或 factsDigest 前缀）；批准要求全部 required 项 pass；v2 高风险项零发现时建议提供 counterEvidence 反证说明。",
        ]
      : []),
    `- 阶段任务：${stageBrief}`,
    ...(isIsolationBrief
      ? ["- 设计材料：通过 req_test_basis 获取（唯一来源）"]
      : [
          `- 代码目录：${state.codeDir}`,
          `- 设计归档：${state.controlDir}/docs/${state.id}`,
          `- 控制目录：${state.controlDir}`,
          `- 分支：${state.branch || "(未创建)"}`,
        ]),
    "",
    isIsolationBrief ? "## 输入（设计材料）" : "## 输入文件",
    ...roleFiles,
    "",
    "## 本角色动作",
    ...instructions.map((item) => `- ${item}`),
    "",
    "## 推荐工具链",
    ...(ROLE_TOOLCHAIN[role] ?? []).map((item) => `- ${item}`),
    `- ${TOOLCHAIN_FALLBACK}`,
    "",
    "## 检查清单",
    ...checklist.map((item, index) => `${index + 1}. [${item.id}] ${item.item}`),
    "",
    ...(isIsolationBrief ? [] : ["## 当前门禁", checkText, ""]),
    template ? "## 交付件模板" : "",
    template ?? "",
    "",
    renderProtocolAppendix(authorProtocols),
    "",
    "## 禁止事项",
    "- 不要新增未在澄清件中的功能。",
    "- 不要绕过评审或门禁。",
    "- 澄清阶段：不得自行替需求提出人决定技术栈，但必须把「预期编码技术栈」列为对提出人的阻塞问题（含 2–4 个候选与推荐项理由）并记录答复。",
    "- 设计/开发阶段：必须遵循澄清件（简易模式为 design-simple.md §1.1）已确认的技术栈，偏离必须写明理由并经评审。",
    "- 不要把项目细节写入通用改进项。",
    ...(options?.batchId ? ["", renderBatchBrief(state, options.batchId, role)] : []),
  ]
    .filter((line) => line !== "")
    .join("\n"));
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n+/g, " ").trim();
}

export function qaMarkdown(state: RequirementState): string {
  const lines = [
    "# 澄清问答",
    "",
    "> 本文件是审计证据；下游设计/开发/测试以冻结澄清包（clarification-packet.json）为唯一事实源。",
    "",
    "| ID | 问题 | 为什么 | 是否阻塞 | 版本 | 状态 | 回答 | 回答人 | 确认来源 | 处置 | 处置落点 |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
  ];
  for (const question of state.questions) {
    const latest = question.answerHistory?.at(-1);
    const options = (question.options ?? [])
      .map((option) => `${option.optionId}=${option.label}${option.optionId === question.recommendedOptionId ? "（推荐）" : ""}`)
      .join("；");
    const text = options ? `${question.text}\n选项：${options}${question.recommendedReason ? `；推荐理由：${question.recommendedReason}` : ""}` : question.text;
    lines.push(
      `| ${question.id} | ${escapeCell(text)} | ${escapeCell(question.why ?? "")} | ${question.blocking ? "是" : "否"} | ${question.revision ?? 1} | ${question.status === "open" ? "未回答" : "已回答"} | ${escapeCell(question.answer ?? "")} | ${escapeCell(question.answeredBy ?? latest?.answeredBy ?? "")} | ${latest?.source === "plugin-ask" ? "Host 中介 UI 回答（插件发起，身份未验证）" : latest?.source ? "主控代录（lead-attested）" : "（无）"} | ${escapeCell(question.disposition ?? "未处置")} | ${escapeCell((question.dispositionRefs ?? []).join("、"))} |`,
    );
    const history = question.answerHistory ?? [];
    if (history.length > 1) {
      lines.push(
        `| ${question.id} | ↳ 回答历史 | | | | | ${history
          .map(
            (entry) =>
              `${entry.answeredAt}：${entry.answer}（${entry.answeredBy || "-"}；${entry.source}${entry.confirmationId ? `；confirmationId=${entry.confirmationId}` : ""}${entry.optionId ? `；optionId=${entry.optionId}` : ""}）`,
          )
          .map(escapeCell)
          .join("；")} | | | | |`,
      );
    }
  }
  lines.push("");
  return redactSecrets(lines.join("\n"));
}

export function reviewMarkdown(
  state: RequirementState,
  review: RequirementState["reviews"][number],
): string {
  const lines = [
    `# ${STAGE_META[review.stage].label} 评审 r${review.round}`,
    "",
    `- 需求：${state.id}`,
    `- 被评审交付件：${review.artifactKind}`,
    `- 交付件哈希：${review.artifactHash}`,
    `- 必需评审人：${review.requiredReviewers.join("、")}`,
    `- 状态：${review.status}`,
    `- 更新时间：${review.updatedAt}`,
    "",
    "## 评审结论",
    "",
    "| 评审人 | 结论 | 摘要 | 时间 |",
    "|---|---|---|---|",
  ];
  for (const submission of review.submissions) {
    lines.push(
      `| ${submission.reviewer} | ${submission.decision} | ${escapeCell(submission.summary)} | ${submission.submittedAt} |`,
    );
  }
  lines.push("", "## 评审依据（插件提供的材料摘要）", "");
  const evidenceRows = review.submissions.map((submission) => ({
    reviewer: submission.reviewer,
    digest: submission.inputDigest ?? "(历史评审未记录)",
  }));
  if (evidenceRows.length === 0) {
    lines.push("无。");
  } else {
    lines.push("| 评审人 | 材料摘要 sha256 |", "|---|---|");
    for (const row of evidenceRows) lines.push(`| ${row.reviewer} | ${row.digest} |`);
  }
  lines.push("", "## 检查清单证据", "");
  const checklistRows = review.submissions.flatMap((submission) =>
    (submission.checklist ?? []).map((item) => ({
      reviewer: submission.reviewer,
      ...item,
    })),
  );
  if (checklistRows.length === 0) {
    lines.push("无（历史评审未记录检查清单）。");
  } else {
    lines.push(
      "| 评审人 | 检查项 | 结果 | 证据 |",
      "|---|---|---|---|",
    );
    for (const item of checklistRows) {
      lines.push(
        `| ${item.reviewer} | ${item.id} ${escapeCell(item.item)} | ${item.result} | ${escapeCell(item.evidence)} |`,
      );
    }
  }
  lines.push("", "## 评审意见", "");
  if (review.findings.length === 0) {
    lines.push("无。");
  } else {
    lines.push(
      "| ID | 级别 | 类别 | 位置 | 描述 | 建议 | 负责人 | 状态 | 闭环说明 |",
      "|---|---|---|---|---|---|---|---|---|",
    );
    for (const finding of review.findings) {
      lines.push(
        `| ${finding.id} | ${finding.severity} | ${finding.category} | ${escapeCell(finding.location)} | ${escapeCell(finding.description)} | ${escapeCell(finding.suggestion)} | ${finding.ownerRole} | ${finding.status} | ${escapeCell(finding.closureNote ?? finding.waivedReason ?? "")} |`,
      );
    }
  }
  lines.push("", "## 非阻塞评审观察", "");
  const observations = review.observations ?? [];
  if (observations.length === 0) {
    lines.push("无。");
  } else {
    lines.push(
      "| ID | 负责人 | 承接阶段 | 位置 | 描述 | 建议 | 状态 | 处置结论 |",
      "|---|---|---|---|---|---|---|---|",
    );
    for (const observation of observations) {
      lines.push(
        `| ${observation.id} | ${observation.ownerRole} | ${observation.ownerStage} | ${escapeCell(observation.location)} | ${escapeCell(observation.description)} | ${escapeCell(observation.suggestion)} | ${observation.status} | ${escapeCell(observation.disposition ?? "")} |`,
      );
    }
  }
  lines.push("");
  return redactSecrets(lines.join("\n"));
}

function rowCell(row: Record<string, string>, name: string): string {
  const key = Object.keys(row).find(
    (header) => normalizeTitle(header).includes(normalizeTitle(name)),
  );
  return key ? row[key].trim() : "";
}

export function traceabilityMarkdown(state: RequirementState): string {
  // The execution mode alone decides the source. Never infer simple mode from "clarification and
  // design-p1 happen to be missing": in standard mode that would silently substitute the merged
  // design for the required deliverables.
  const simple = executionMode(state) === "simple";
  const clarification = simple ? "" : (readArtifact(state.controlDir, state.id, "clarification") ?? "");
  const p1 = simple ? "" : (readArtifact(state.controlDir, state.id, "design-p1") ?? "");
  const p2 = simple ? "" : (readArtifact(state.controlDir, state.id, "design-p2") ?? "");
  const testPlan = readArtifact(state.controlDir, state.id, "test-plan") ?? "";
  // Simple mode has no clarification/design-p1; the merged design is then the REQ/FP/TP source.
  const simpleDesign = simple
    ? (readArtifact(state.controlDir, state.id, "simple-design") ?? "")
    : "";
  const simpleData = simpleDesign ? validateSimpleDesign(simpleDesign) : undefined;

  const reqs = simpleData
    ? ((simpleData.data?.requirements as string[] | undefined) ?? [])
    : ((validateClarification(clarification, undefined, state).data?.requirements as string[] | undefined) ?? []);
  const p1Data = validateP1(p1, clarification);
  const fps = simpleData
    ? ((simpleData.data?.fps as string[] | undefined) ?? [])
    : ((p1Data.data?.fps as string[] | undefined) ?? []);
  const tps = simpleData
    ? ((simpleData.data?.tps as string[] | undefined) ?? [])
    : ((p1Data.data?.tps as string[] | undefined) ?? []);
  const p2Data = validateP2(p2, p1, clarification);
  const mods = (p2Data.data?.mods as string[] | undefined) ?? [];
  const wbs = (p2Data.data?.wbs as string[] | undefined) ?? [];
  const dtcs = (p2Data.data?.dtcs as string[] | undefined) ?? [];
  const tpData = validateTestPlan(
    testPlan,
    clarification,
    p1,
    p2,
    simpleDesign || undefined,
    simple ? "simple" : "standard",
    state,
  );
  const tcs = (tpData.data?.tcs as string[] | undefined) ?? [];

  // Standard mode reads the FP/TP tables of design-p1; simple mode has a single FP→TP table in the
  // merged design (tests points live in its "测试点" cell), so the pairs are taken from there.
  const simpleFpRows = simpleDesign ? tableRows(simpleDesign, ["设计要点"]) : [];
  const fpRows = simpleDesign ? simpleFpRows : tableRows(p1, ["功能点分解"]);
  const tpRows = simpleDesign ? [] : tableRows(p1, ["功能测试点"]);
  const modRows = tableRows(p2, ["模块与文件清单"]);
  const wbRows = tableRows(p2, ["白盒测试设计"]);
  const dtcRows = tableRows(p2, ["功能测试设计", "功能测试设计（开发视角）"]);
  const tcRows = tableRows(testPlan, ["测试用例"]);

  const reqToFps = new Map<string, string[]>();
  for (const row of fpRows) {
    const fp = rowCell(row, "ID");
    for (const req of extractIds(rowCell(row, "对应REQ"), "REQ")) {
      reqToFps.set(req, [...(reqToFps.get(req) ?? []), fp]);
    }
  }
  const fpToTps = new Map<string, string[]>();
  if (simpleDesign) {
    for (const row of simpleFpRows) {
      const fp = rowCell(row, "ID");
      const refs = extractIds(rowCell(row, "测试点"), "TP");
      if (refs.length > 0) fpToTps.set(fp, refs);
    }
  } else {
    for (const row of tpRows) {
      const tp = rowCell(row, "ID");
      for (const fp of extractIds(rowCell(row, "对应FP"), "FP")) {
        fpToTps.set(fp, [...(fpToTps.get(fp) ?? []), tp]);
      }
    }
  }
  const tpToTcs = new Map<string, string[]>();
  for (const row of tcRows) {
    const tc = rowCell(row, "ID");
    for (const tp of extractIds(rowCell(row, "对应TP/REQ"), "TP")) {
      tpToTcs.set(tp, [...(tpToTcs.get(tp) ?? []), tc]);
    }
  }
  const fpToMods = new Map<string, string[]>();
  for (const row of modRows) {
    const mod = rowCell(row, "ID");
    for (const fp of extractIds(rowCell(row, "对应FP"), "FP")) {
      fpToMods.set(fp, [...(fpToMods.get(fp) ?? []), mod]);
    }
  }
  const modToWbs = new Map<string, string[]>();
  for (const row of wbRows) {
    const wb = rowCell(row, "ID");
    for (const mod of extractIds(rowCell(row, "模块"), "MOD")) {
      modToWbs.set(mod, [...(modToWbs.get(mod) ?? []), wb]);
    }
  }
  const tpToDtcs = new Map<string, string[]>();
  for (const row of dtcRows) {
    const dtc = rowCell(row, "ID");
    for (const tp of extractIds(rowCell(row, "对应TP"), "TP")) {
      tpToDtcs.set(tp, [...(tpToDtcs.get(tp) ?? []), dtc]);
    }
  }

  const lines = [
    "# 追踪矩阵",
    "",
    `生成时间：${new Date().toISOString()}`,
    "",
    "## REQ → FP → TP → TC",
    "",
    "| REQ | FP | TP | 测试用例 |",
    "|---|---|---|---|",
  ];
  for (const req of reqs) {
    const fpsForReq = reqToFps.get(req) ?? [];
    if (fpsForReq.length === 0) {
      lines.push(`| ${req} | (缺口) | | |`);
      continue;
    }
    for (const fp of fpsForReq) {
      const tpsForFp = fpToTps.get(fp) ?? [];
      if (tpsForFp.length === 0) {
        lines.push(`| ${req} | ${fp} | (缺口) | |`);
        continue;
      }
      for (const tp of tpsForFp) {
        lines.push(`| ${req} | ${fp} | ${tp} | ${(tpToTcs.get(tp) ?? []).join("、") || "(缺口)"} |`);
      }
    }
  }
  if (simpleDesign) {
    lines.push(
      "",
      "## FP → MOD → WB",
      "",
      "（简易模式不产出 MOD/WB：模块/文件要点与 FP→TP 已在 `simple-design` §5 中，本表不适用。）",
    );
  } else {
    lines.push(
      "",
      "## FP → MOD → WB",
      "",
      "| FP | MOD | 白盒用例 |",
      "|---|---|---|",
    );
    for (const fp of fps) {
      const modsForFp = fpToMods.get(fp) ?? [];
      if (modsForFp.length === 0) {
        lines.push(`| ${fp} | (缺口) | |`);
        continue;
      }
      for (const mod of modsForFp) {
        lines.push(`| ${fp} | ${mod} | ${(modToWbs.get(mod) ?? []).join("、") || "(缺口)"} |`);
      }
    }
  }
  if (simpleDesign) {
    lines.push(
      "",
      "## TP → DTC / 测试用例",
      "",
      "（简易模式不产出开发视角 DTC；TP→TC 覆盖见上表。）",
    );
  } else {
    lines.push(
      "",
      "## TP → DTC / 测试用例",
      "",
      "| TP | 开发视角用例 | 测试视角用例 |",
      "|---|---|---|",
    );
    for (const tp of tps) {
      lines.push(
        `| ${tp} | ${(tpToDtcs.get(tp) ?? []).join("、") || "(缺口)"} | ${(tpToTcs.get(tp) ?? []).join("、") || "(缺口)"} |`,
      );
    }
  }
  const nfrTable = nfrTableForState(state);
  const nfrRows = nfrTable.rows.filter((row) => row.applicable);
  lines.push("", "## NFR / DFX → 实现 → 验证", "");
  if (simpleDesign) {
    lines.push("（简易模式：DFX 与代码级实现都在 `simple-design` 中，「一阶段 DFX」「二阶段实现」同源。）", "");
  }
  const containsToken = (text: string, token: string) =>
    new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text);
  if (nfrTable.hasIdColumn && isWorkflowV2(state)) {
    lines.push(
      "| NFR-ID | 指标（可润色） | 一阶段 DFX | 二阶段实现 | 测试计划验证 | 状态 |",
      "|---|---|---|---|---|---|",
    );
    for (const row of nfrRows) {
      const id = row.nfrId ?? "(缺 ID)";
      const inP1 = containsToken(simpleDesign || p1, id);
      const inP2 = containsToken(simpleDesign || p2, id);
      const inTest = containsToken(testPlan, id);
      lines.push(
        `| ${id} | ${row.indicator || "—"} | ${inP1 ? "有" : "缺口"} | ${inP2 ? "有" : "缺口"} | ${inTest ? "有" : "缺口"} | ${inP1 && inP2 && inTest ? "闭合" : "缺口"} |`,
      );
    }
  } else {
    lines.push("| NFR 指标 | 一阶段 DFX | 二阶段实现 | 测试计划验证 | 状态 |", "|---|---|---|---|---|");
    for (const row of nfrRows) {
      const indicator = row.indicator;
      if (!indicator) continue;
      const inP1 = (simpleDesign || p1).includes(indicator);
      const inP2 = (simpleDesign || p2).includes(indicator);
      const inTest = testPlan.includes(indicator);
      lines.push(
        `| ${indicator} | ${inP1 ? "有" : "缺口"} | ${inP2 ? "有" : "缺口"} | ${inTest ? "有" : "缺口"} | ${inP1 && inP2 && inTest ? "闭合" : "缺口"} |`,
      );
    }
  }
  const nfrIndicatorCount = nfrRows.filter((row) => row.indicator).length;
  lines.push(
    "",
    "## 统计",
    "",
    `- REQ：${reqs.length} / FP：${fps.length} / TP：${tps.length} / NFR：${nfrRows.length || nfrIndicatorCount}`,
    `- MOD：${mods.length} / WB：${wbs.length} / DTC：${dtcs.length} / TC：${tcs.length}`,
  );
  lines.push("");
  return redactSecrets(lines.join("\n"));
}

export function artifactPathFor(state: RequirementState, kind: Parameters<typeof artifactFile>[2]): string {
  return artifactFile(state.controlDir, state.id, kind);
}

export function requirementRoot(state: RequirementState): string {
  return path.dirname(state.controlDir);
}
