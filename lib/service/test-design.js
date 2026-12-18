import { ROLE, testDesignIsolationEnforced, testDesignPhaseFor } from "../constants.js";
import { findActiveRequirement, loadState, readArtifact, resolveRequirementId, withState } from "../store.js";
import { nowIso } from "../util.js";
import { assertLeadSession, assertRole } from "./common.js";
import { isolationToolPolicy } from "../isolation-policy.js";
import { applyAssignmentPolicy, initialPolicySnapshot, releaseAssignmentPolicy } from "../test-design-assignment.js";
import { activeAssignment, activeDesignIsolationAssignment, nextAssignmentId } from "../test-design-state.js";
import { designBasisDigest } from "../test-basis.js";
import { effectiveAcceptedKeys } from "../escalation-match.js";
import { leftShiftActive, leftShiftEligible, leftShiftInProgress, leftShiftPolicyOf } from "../test-design-leftshift.js";
function requireReason(reason, action) {
    const text = (reason ?? "").trim();
    if (text.length < 4) {
        throw new Error(`[ERR-TEST-071] ${action} 需要 reason（≥4 字符）说明原因，便于审计。`);
    }
    return text;
}
function requireRuntime(runtime) {
    if (!runtime) {
        throw new Error("[ERR-TEST-073] 隔离能力不可用：缺少 Host 工具层策略运行时（agent.ctx.tools.restrict/guard + ctx.tools.getAll）；未降级为提示词隔离；请升级 DSH Host 或由真人显式接受 test-design:isolation-unavailable 后走 fallback_legacy_isolation。");
    }
    const probe = runtime.probe();
    if (!probe.supported) {
        throw new Error(`[ERR-TEST-073] 隔离能力不可用（缺少 ${probe.missing.join("/")}）：无法在 Host 工具层施加或校验隔离策略；未降级为提示词隔离；请升级 Host 或由真人显式接受 test-design:isolation-unavailable。`);
    }
    return runtime;
}
function newIsolationAssignment(state, actor) {
    const policy = isolationToolPolicy();
    return {
        assignmentId: nextAssignmentId(state),
        requirementId: state.id,
        kind: "design-isolation",
        stage: state.stage,
        role: "req-tester",
        preset: "requirement-tester",
        toolPolicy: initialPolicySnapshot(policy, "open-assignment"),
        basisHash: designBasisDigest(state),
        status: "active",
        openedBy: actor,
        openedAt: nowIso()
    };
}
function assignmentSummary(assignment) {
    return [
        `- assignmentId：${assignment.assignmentId}（kind=design-isolation，role=req-tester，preset=requirement-tester；不新增角色/preset）`,
        `- toolPolicy（插件计算，非 Host 签发证明）：attestation=${assignment.toolPolicy.attestation}；继承 allow=[${assignment.toolPolicy.inheritedAllow.join("、")}]；屏蔽=[${assignment.toolPolicy.inheritedBlocked.join("、")}]；插件 allow=[${assignment.toolPolicy.pluginAllow.join("、")}]；policyDigest=${assignment.toolPolicy.policyDigest}`,
        `- 设计材料基准 basisHash=${assignment.basisHash}`,
        "- 分派：主控调用 req_brief(role=\"req-tester\") 取隔离简报后，仅把简报交给 requirement-tester 会话（prompt 不得加入代码/diff/dev-report/实现摘要/旧计划/构造要点）；插件在 agent/created 首步前、preset 恢复或该会话首次调用 req_test_basis 时施加 restrict+guard 并用 getAll 校验可见工具集。",
        "- 隔离能力不可用/无法施加/可见集不符 → fail-closed（ERR-TEST-073），不得降级为提示词隔离；仅真人 acceptedItems 精确含 test-design:isolation-unavailable 后可 fallback_legacy_isolation。"
    ];
}
export async function testDesignAction(controlDir, context, input) {
    assertRole(context, [
        ROLE.lead
    ]);
    const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
    const entry = loadState(controlDir, id);
    assertLeadSession(entry, context);
    switch(input.action){
        case "open_design_assignment":
            {
                requireRuntime(input.runtime);
                return withState(controlDir, id, {
                    actor: context.agent,
                    action: "test.design.assignment.open"
                }, (state)=>{
                    if (!testDesignIsolationEnforced(state)) {
                        throw new Error("[ERR-TEST-071] 旧需求（legacy）不启用隔离 assignment；如需启用请先 req_test_design(enable_isolation)（仅设计已冻结且无旧 test-plan 时）。");
                    }
                    const leftShiftPlan = state.stage === "development" && leftShiftInProgress(state);
                    if (!leftShiftPlan && (state.stage !== "test_design" || testDesignPhaseFor(state) !== "design-isolation")) {
                        throw new Error(`[ERR-TEST-071] open_design_assignment 仅在 enforced 的 test_design(design-isolation) 阶段（或已 start_left_shift 的 development 左移阶段）可用（当前 ${state.stage}/${testDesignPhaseFor(state)}）。`);
                    }
                    if (activeAssignment(state)) {
                        throw new Error(`[ERR-TEST-074] 已存在 active assignment ${activeAssignment(state).assignmentId}；请先 cancel_design_assignment 或等待冻结。`);
                    }
                    if (state.testPlanFrozenHash) {
                        throw new Error("[ERR-TEST-071] 已有冻结测试计划；如需修改请用 reopen_plan。");
                    }
                    const assignment = newIsolationAssignment(state, context.agent);
                    state.testDesignAssignments = [
                        ...state.testDesignAssignments ?? [],
                        assignment
                    ];
                    state.testDesignAssignmentId = assignment.assignmentId;
                    return [
                        `已打开 design-isolation assignment ${assignment.assignmentId}。`,
                        ...assignmentSummary(assignment),
                        "下一步：主控调用 req_brief(role=\"req-tester\") 获取隔离简报并分派同一 req-tester（requirement-tester preset）；req-tester 只能经 req_test_basis 取设计侧材料，取完全部页面后用 req_artifact(kind=test-plan) 提交（提交即冻结并释放策略、关闭该隔离 assignment）。"
                    ].join("\n");
                });
            }
        case "cancel_design_assignment":
            {
                const reason = requireReason(input.reason, "cancel_design_assignment");
                return withState(controlDir, id, {
                    actor: context.agent,
                    action: "test.design.assignment.cancel"
                }, (state)=>{
                    if (!testDesignIsolationEnforced(state)) {
                        throw new Error("[ERR-TEST-071] 旧需求（legacy）没有隔离 assignment。");
                    }
                    const assignment = (input.assignmentId ? (state.testDesignAssignments ?? []).find((item)=>item.assignmentId === input.assignmentId) : activeDesignIsolationAssignment(state)) ?? undefined;
                    if (!assignment) {
                        throw new Error(`[ERR-TEST-074] 未找到要取消的 design-isolation assignment${input.assignmentId ? `（${input.assignmentId}）` : ""}。`);
                    }
                    if (assignment.status !== "active") {
                        throw new Error(`[ERR-TEST-074] assignment ${assignment.assignmentId} 不是 active（当前 ${assignment.status}）。`);
                    }
                    const release = releaseAssignmentPolicy(assignment, input.runtime);
                    assignment.status = "aborted";
                    assignment.closedReason = "cancelled";
                    assignment.closedAt = nowIso();
                    assignment.exitVerified = release.released;
                    assignment.exitAt = nowIso();
                    if (!release.released) assignment.exitNote = release.reason ?? "策略句柄缺失或释放失败";
                    state.testDesignAssignmentId = undefined;
                    return [
                        `已取消 design-isolation assignment ${assignment.assignmentId}（原因：${reason}）。`,
                        `- 策略释放：${release.released ? "已验证（disposer 生效，可见工具集恢复基线）" : `未验证（${release.reason ?? "未找到策略句柄"}）；需人工确认隔离策略已释放`}`,
                        "- phase 保持 design-isolation，可重新 open_design_assignment。"
                    ].join("\n");
                });
            }
        case "reopen_plan":
            {
                const reason = requireReason(input.reason, "reopen_plan");
                requireRuntime(input.runtime);
                return withState(controlDir, id, {
                    actor: context.agent,
                    action: "test.plan.reopen"
                }, (state)=>{
                    if (!testDesignIsolationEnforced(state)) {
                        throw new Error("[ERR-TEST-071] 旧需求（legacy）直接重提 test-plan 即可，无需 reopen_plan。");
                    }
                    const reopenable = state.stage === "test_design" && testDesignPhaseFor(state) === "test-implementation" || state.stage === "test_code_review";
                    if (!reopenable) {
                        throw new Error(`[ERR-TEST-071] 当前阶段 ${state.stage}/${testDesignPhaseFor(state)} 不允许 reopen_plan（仅 test_design(test-implementation) 或 test_code_review；design-isolation 请先 cancel/open，testing 及以后请走补充用例或 req_change）。`);
                    }
                    if (activeAssignment(state)) {
                        throw new Error("[ERR-TEST-074] 存在 active assignment；请先 cancel_design_assignment 再 reopen_plan。");
                    }
                    if (!state.testPlanFrozenHash) {
                        throw new Error("[ERR-TEST-071] 没有可重开的冻结测试计划（testPlanFrozenHash 缺失）。");
                    }
                    const previous = {
                        at: nowIso(),
                        by: context.agent,
                        reason,
                        previousFrozenHash: state.testPlanFrozenHash,
                        previousVersion: state.testPlanFrozenVersion ?? 0,
                        ...state.testPlanFrozenAssignmentId ? {
                            previousAssignmentId: state.testPlanFrozenAssignmentId
                        } : {}
                    };
                    if (state.stage === "test_code_review") state.stage = "test_design";
                    state.testDesignPhase = "design-isolation";
                    state.testPlanFrozenHash = undefined;
                    state.testPlanFrozenAt = undefined;
                    state.testPlanFrozenBy = undefined;
                    state.testPlanFrozenAssignmentId = undefined;
                    state.testPlanFrozenVersion = undefined;
                    state.testPlanFrozenBasisHash = undefined;
                    state.testPlanFrozenCatalogDigest = undefined;
                    state.testPlanFrozenTdpIds = undefined;
                    state.testPlanFrozenTcIds = undefined;
                    const assignment = newIsolationAssignment(state, context.agent);
                    previous.newAssignmentId = assignment.assignmentId;
                    state.testPlanReopens = [
                        ...state.testPlanReopens ?? [],
                        previous
                    ];
                    state.testDesignAssignments = [
                        ...state.testDesignAssignments ?? [],
                        assignment
                    ];
                    state.testDesignAssignmentId = assignment.assignmentId;
                    return [
                        `已重新打开测试计划设计（reopen_plan，原因：${reason}），旧冻结已清空。`,
                        `- 上一冻结：hash=${previous.previousFrozenHash.slice(0, 12)} version=v${previous.previousVersion} assignment=${previous.previousAssignmentId ?? "（无）"}`,
                        ...assignmentSummary(assignment),
                        "- 旧 test_code_review 批准因计划哈希变化自动失效；新计划需由新隔离 assignment 的 req-tester 重新取完材料提交并冻结，再经 test_code_review 重新评审。"
                    ].join("\n");
                });
            }
        case "start_left_shift":
            {
                const reason = requireReason(input.reason, "start_left_shift");
                return withState(controlDir, id, {
                    actor: context.agent,
                    action: "test.design.leftshift.started",
                    detail: {
                        reason
                    }
                }, (state)=>{
                    if (!testDesignIsolationEnforced(state)) {
                        throw new Error("[ERR-TEST-071] 旧需求（legacy）不启用测试设计隔离，不能左移测试设计。");
                    }
                    if (state.stage !== "development") {
                        throw new Error(`[ERR-TEST-071] start_left_shift 仅在 development 阶段（设计冻结后、开发开始前）可用（当前 ${state.stage}）。`);
                    }
                    if (state.developmentStartedAt) {
                        throw new Error("[ERR-TEST-071] 开发已开始（developmentStartedAt 已设置），不能再左移测试设计。");
                    }
                    if (state.testDesignPhase === "design-isolation" || state.testPlanFrozenHash) {
                        throw new Error("[ERR-TEST-071] 已处于 design-isolation 左移或已有冻结测试计划，无需重复 start_left_shift。");
                    }
                    const designApproved = state.reviews.some((review)=>(review.stage === "simple_review" || review.stage === "design_p2_review") && review.status === "approved");
                    if (!designApproved) {
                        throw new Error("[ERR-TEST-071] start_left_shift 需要设计评审（simple_review/design_p2_review）已通过。");
                    }
                    if (leftShiftPolicyOf(state) !== "risk") {
                        throw new Error("[ERR-TEST-071] 本需求创建时未开启 testDesignLeftShift=risk（默认 off；仅 lead 显式配置宿主且只影响新建需求），拒绝左移。");
                    }
                    if (!leftShiftEligible(state)) {
                        throw new Error("[ERR-TEST-071] 本需求不是高风险需求（需任一 REQ 优先级 P0、NFR release-blocker 或 hotfix 类型），不适用左移策略。");
                    }
                    state.testDesignLeftShift = true;
                    state.testDesignPhase = "design-isolation";
                    state.testDesignAssignmentId = undefined;
                    return [
                        `已开启高风险测试设计左移（reason：${reason}）。`,
                        `- 阶段保持 development，testDesignPhase=design-isolation；testDesignLeftShift=true。`,
                        "- 下一步：主控 req_test_design(open_design_assignment) 打开隔离 assignment，再分派 req_brief(role=\"req-tester\")；隔离 req-tester 经 req_test_basis 取材料并 req_artifact(kind=test-plan) 提交冻结（提交即冻结，phase 转 test-implementation，开发继续）。",
                        "- 进入 test_design 时若冻结计划仍与 basis/catalog 一致则保持 test-implementation（跳过重复计划）；不一致会要求 reopen_plan。"
                    ].join("\n");
                });
            }
        case "enable_isolation":
            {
                return withState(controlDir, id, {
                    actor: context.agent,
                    action: "test.design.enable_isolation"
                }, (state)=>{
                    if (testDesignIsolationEnforced(state)) {
                        throw new Error("[ERR-TEST-071] 该需求已启用测试设计隔离（enforced）。");
                    }
                    if (readArtifact(state.controlDir, state.id, "test-plan")) {
                        throw new Error("[ERR-TEST-071] 旧需求已有 test-plan 交付件，不能直接启用隔离；请通过 req_change 重新走流程或保持 legacy。");
                    }
                    const designReviewed = state.reviews.some((review)=>(review.stage === "simple_review" || review.stage === "design_p2_review") && review.status === "approved");
                    const stageIndex = [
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
                        "ga"
                    ];
                    if (!designReviewed && stageIndex.indexOf(state.stage) < stageIndex.indexOf("development")) {
                        throw new Error("[ERR-TEST-071] enable_isolation 仅在设计已评审通过（simple_review/design_p2_review approved）或进入 development 之后可用。");
                    }
                    state.testDesignIsolation = "enforced";
                    state.testDesignPhase = undefined;
                    state.testDesignAssignmentId = undefined;
                    return [
                        "已把该旧需求显式切换到测试设计隔离（testDesignIsolation=enforced）。",
                        "- 后续进入 test_design 时需 lead 先 req_test_design(open_design_assignment)，隔离 assignment 的 req-tester 取材料提交 test-plan 冻结。"
                    ].join("\n");
                });
            }
        case "fallback_legacy_isolation":
            {
                const reason = requireReason(input.reason, "fallback_legacy_isolation");
                return withState(controlDir, id, {
                    actor: context.agent,
                    action: "test.design.legacy.fallback"
                }, (state)=>{
                    if (!testDesignIsolationEnforced(state)) {
                        throw new Error("[ERR-TEST-071] 该需求已是 legacy，无需 fallback。");
                    }
                    if (state.testPlanFrozenHash || readArtifact(state.controlDir, state.id, "test-plan")) {
                        throw new Error("[ERR-TEST-071] 已有冻结/已提交的 test-plan，不能 fallback 到 legacy；请走 req_change 重走或保持隔离。");
                    }
                    if (activeAssignment(state)) {
                        throw new Error("[ERR-TEST-074] 存在 active assignment；请先 cancel_design_assignment 再 fallback。");
                    }
                    const accepted = (state.escalations ?? []).find((escalation)=>escalation.status === "resolved" && (escalation.acceptedItems?.includes("test-design:isolation-unavailable") || effectiveAcceptedKeys(escalation).includes("test-design:isolation-unavailable")));
                    if (!accepted) {
                        throw new Error("[ERR-TEST-071] 缺少真人已 resolved 且 acceptedItems 精确包含 test-design:isolation-unavailable 的升级记录；AI 不得自行降级为 legacy。");
                    }
                    state.testDesignIsolation = "legacy";
                    state.testDesignPhase = undefined;
                    state.testDesignAssignmentId = undefined;
                    state.testDesignIsolationFallback = {
                        escalationId: accepted.id,
                        acceptedItem: "test-design:isolation-unavailable",
                        at: nowIso(),
                        by: context.agent
                    };
                    return [
                        `已按真人接受项（${accepted.id}：test-design:isolation-unavailable）显式回退到 legacy（原因：${reason}）。`,
                        "- 警告：隔离未启用，测试设计未冻结，风险由真人接受；该需求按 legacy 规则运行并在 gate/status 显示 warning。"
                    ].join("\n");
                });
            }
        default:
            throw new Error(`[ERR-TEST-071] 未知的 req_test_design 动作：${String(input.action)}`);
    }
}
export function bindIsolationOnAgentCreated(controlDir, sessionID, agent, runtime) {
    try {
        const active = findActiveRequirement(controlDir);
        if (!active) return undefined;
        if (!testDesignIsolationEnforced(active)) return undefined;
        const leftShift = leftShiftInProgress(active);
        if (active.stage !== "test_design" && !leftShift || testDesignPhaseFor(active) !== "design-isolation") return undefined;
        const assignment = activeDesignIsolationAssignment(active);
        if (!assignment) return undefined;
        if (assignment.sessionID && assignment.sessionID !== sessionID) return undefined;
        let bound;
        void withState(controlDir, active.id, {
            actor: "req-tester",
            action: "test.design.assignment.bound",
            detail: {
                assignmentId: assignment.assignmentId,
                sessionID,
                applyAt: "agent-created"
            }
        }, (state)=>{
            const inLeftShift = leftShiftInProgress(state);
            if (state.stage !== "test_design" && !inLeftShift || testDesignPhaseFor(state) !== "design-isolation") return "";
            const current = activeDesignIsolationAssignment(state);
            if (!current) return "";
            if (current.sessionID && current.sessionID !== sessionID) return "";
            applyAssignmentPolicy(state, current, agent, runtime, "agent-created");
            bound = {
                requirementId: state.id,
                assignmentId: current.assignmentId
            };
            return "";
        });
        return bound;
    } catch  {
        return undefined;
    }
}
