/**
 * Design-isolation assignment identity + Host tool-layer policy application (TODO 44).
 *
 * The assignment itself is recorded by the plugin; the Host only provides the per-Agent tool
 * primitives (restrict/guard/getAll). There is no Host-native assignment proof — the toolPolicy
 * snapshot/digest is computed by the plugin and marked `plugin-applied-host-tool-policy`.
 */
import {
  TEST_DESIGN_ISOLATION_TOOL_POLICY,
  testDesignIsolationEnforced,
  testDesignPhaseFor,
} from "./constants.js";
import {
  POLICY_ATTESTATION,
  isolationToolPolicy,
  policyDigestFor,
  visibleToolsMismatch,
  type IsolationPolicyHandle,
  type IsolationPolicyRuntime,
  type IsolationToolPolicy,
} from "./isolation-policy.js";
import type { AssignmentToolPolicySnapshot, RequirementState, TestDesignAssignment } from "./types.js";
import { nowIso } from "./util.js";
import { activeDesignIsolationAssignment } from "./test-design-state.js";

interface RegisteredHandle {
  assignmentId: string;
  sessionID: string;
  agent: unknown;
  handle: IsolationPolicyHandle;
}

/** In-process handles for currently applied design-isolation policies (assignmentId → handle). */
const registeredHandles = new Map<string, RegisteredHandle>();

export function policyOf(assignment: Pick<TestDesignAssignment, "toolPolicy">): IsolationToolPolicy {
  return {
    version: TEST_DESIGN_ISOLATION_TOOL_POLICY.version,
    inheritedAllow: [...TEST_DESIGN_ISOLATION_TOOL_POLICY.inheritedAllow],
    pluginAllow: [...TEST_DESIGN_ISOLATION_TOOL_POLICY.pluginAllow],
    pluginArtifactKinds: Object.fromEntries(
      Object.entries(TEST_DESIGN_ISOLATION_TOOL_POLICY.pluginArtifactKinds).map(([key, value]) => [key, [...value]]),
    ),
    knownInheritedBlocked: [...TEST_DESIGN_ISOLATION_TOOL_POLICY.knownInheritedBlocked],
    ...(assignment.toolPolicy?.pluginArtifactKinds ? { pluginArtifactKinds: assignment.toolPolicy.pluginArtifactKinds } : {}),
  };
}

export function initialPolicySnapshot(
  policy: IsolationToolPolicy,
  applyAt: AssignmentToolPolicySnapshot["applyAt"] = "open-assignment",
): AssignmentToolPolicySnapshot {
  const visibleTools = [...new Set([...policy.inheritedAllow, ...policy.pluginAllow])].sort();
  return {
    version: policy.version,
    inheritedAllow: [...policy.inheritedAllow],
    inheritedBlocked: [...policy.knownInheritedBlocked],
    pluginAllow: [...policy.pluginAllow],
    pluginArtifactKinds: policy.pluginArtifactKinds,
    visibleTools,
    policyDigest: policyDigestFor({
      version: policy.version,
      inheritedAllow: policy.inheritedAllow,
      pluginAllow: policy.pluginAllow,
      visibleTools,
    }),
    attestation: POLICY_ATTESTATION,
    applyAt,
    appliedAt: nowIso(),
  };
}

export function registeredHandleFor(assignmentId: string): RegisteredHandle | undefined {
  return registeredHandles.get(assignmentId);
}

/** Apply the policy to a live Agent and bind it to the assignment (in-memory handle kept). */
export function applyAssignmentPolicy(
  state: RequirementState,
  assignment: TestDesignAssignment,
  agent: unknown,
  runtime: IsolationPolicyRuntime,
  applyAt: AssignmentToolPolicySnapshot["applyAt"],
): AssignmentToolPolicySnapshot {
  if (!testDesignIsolationEnforced(state)) {
    throw new Error("[ERR-TEST-073] 旧需求（legacy）不启用隔离 assignment 策略。");
  }
  if (
    assignment.role !== "req-tester" ||
    assignment.preset !== "requirement-tester" ||
    assignment.kind !== "design-isolation"
  ) {
    throw new Error("[ERR-TEST-074] assignment 类型/角色/preset 不符合 design-isolation assignment（不新增角色/preset）。");
  }
  if (assignment.status !== "active") {
    throw new Error(`[ERR-TEST-074] assignment ${assignment.assignmentId} 已关闭（${assignment.status}），不能施加隔离策略。`);
  }
  const policy = policyOf(assignment);
  const handle = runtime.apply(agent, policy, applyAt);
  const sessionID = String((agent as { id?: string })?.id ?? assignment.sessionID ?? "");
  if (!sessionID) {
    try {
      handle.dispose();
    } catch {
      /* ignore */
    }
    throw new Error("[ERR-TEST-072] 无法解析目标 Agent 的会话 ID，隔离策略已回滚。");
  }
  registeredHandles.set(assignment.assignmentId, {
    assignmentId: assignment.assignmentId,
    sessionID,
    agent,
    handle,
  });
  assignment.toolPolicy = handle.snapshot;
  assignment.sessionID = sessionID;
  assignment.boundAt = nowIso();
  assignment.strategyAppliedAt = handle.snapshot.appliedAt;
  assignment.lastActivityAt = nowIso();
  return handle.snapshot;
}

/** Verify the live visible tool set still matches the assignment's recorded policy snapshot. */
export function verifyAssignmentPolicy(
  assignment: TestDesignAssignment,
  agent: unknown,
  runtime: IsolationPolicyRuntime,
): void {
  const policy = policyOf(assignment);
  let visible: string[];
  try {
    visible = runtime.visibleTools(agent);
  } catch (error) {
    throw new Error(`[ERR-TEST-073] 无法读取隔离 Agent 实际可见工具集：${(error as Error).message}`);
  }
  const problems = visibleToolsMismatch(policy, visible);
  if (problems.length > 0) {
    throw new Error(`[ERR-TEST-073] 隔离可见工具集与策略不符（fail-closed）：${problems.join("；")}`);
  }
  const expectedSnapshot = policyDigestFor({
    version: policy.version,
    inheritedAllow: policy.inheritedAllow,
    pluginAllow: policy.pluginAllow,
    visibleTools: visible,
  });
  const recorded = assignment.toolPolicy;
  if (
    !recorded ||
    recorded.attestation !== POLICY_ATTESTATION ||
    recorded.visibleTools.join(",") !== [...visible].sort().join(",") ||
    recorded.policyDigest !== expectedSnapshot
  ) {
    throw new Error(
      "[ERR-TEST-073] 隔离策略快照与当前可见工具集不一致（toolPolicy 快照/摘要被改或策略已释放），拒绝继续（fail-closed）。",
    );
  }
}

/** Release the applied policy and verify the visible set restored to baseline. */
export function releaseAssignmentPolicy(
  assignment: TestDesignAssignment,
  runtime?: IsolationPolicyRuntime,
): { released: boolean; visibleToolsAfter: string[]; reason?: string; hadHandle: boolean } {
  const registered = registeredHandles.get(assignment.assignmentId);
  if (!registered || !runtime) {
    if (registered) registeredHandles.delete(assignment.assignmentId);
    return {
      released: false,
      visibleToolsAfter: [],
      reason: "未找到该 assignment 的策略句柄或运行时（可能进程重启/会话失联），需人工确认隔离策略已释放",
      hadHandle: Boolean(registered),
    };
  }
  try {
    const result = runtime.release(registered.agent, registered.handle);
    registeredHandles.delete(assignment.assignmentId);
    assignment.exitVerified = result.released;
    assignment.exitAt = nowIso();
    if (!result.released) assignment.exitNote = result.reason;
    return { ...result, hadHandle: true };
  } catch (error) {
    registeredHandles.delete(assignment.assignmentId);
    assignment.exitVerified = false;
    assignment.exitAt = nowIso();
    assignment.exitNote = (error as Error).message;
    return { released: false, visibleToolsAfter: [], reason: (error as Error).message, hadHandle: true };
  }
}

export function clearRegisteredHandle(assignmentId: string): void {
  registeredHandles.delete(assignmentId);
}

/**
 * The plugin-side second gate before `req_test_basis` / `req_artifact(test-plan)`: verifies the
 * caller is the bound req-tester session for the active design-isolation assignment, that the
 * live Agent exists, and that the applied policy snapshot matches the actual visible tool set.
 * Throws `[ERR-TEST-072]` (identity/phase/session) or `[ERR-TEST-073]` (isolation unavailable).
 */
export function assertDesignIsolationAssignment(
  state: RequirementState,
  context: { agent: string; sessionID: string },
  runtime: IsolationPolicyRuntime | undefined,
): TestDesignAssignment {
  if (context.agent !== "req-tester") {
    throw new Error(
      `[ERR-TEST-072] 仅 req-tester 可在 design-isolation assignment 中调用（当前 ${context.agent}）。`,
    );
  }
  if (!testDesignIsolationEnforced(state)) {
    throw new Error("[ERR-TEST-072] 该需求为 legacy（未启用测试设计隔离 assignment），请走旧流程。");
  }
  if (state.stage !== "test_design") {
    throw new Error(
      `[ERR-TEST-072] 隔离 assignment 仅可在 test_design 阶段使用（当前阶段 ${state.stage}）。`,
    );
  }
  if (testDesignPhaseFor(state) !== "design-isolation") {
    throw new Error(
      "[ERR-TEST-072] 当前 test_design 已处于 test-implementation 子阶段（计划已冻结），不能再使用隔离 assignment。",
    );
  }
  const assignment = activeDesignIsolationAssignment(state);
  if (!assignment) {
    throw new Error(
      "[ERR-TEST-072] 当前没有 active 的 design-isolation assignment；请由主控先调用 req_test_design(open_design_assignment)。",
    );
  }
  if (!runtime) {
    throw new Error(
      "[ERR-TEST-073] 隔离能力不可用：缺少 Host 工具层策略运行时（agent.ctx.tools.restrict/guard + ctx.tools.getAll）；未降级为提示词隔离；请升级 DSH Host 或由真人显式接受 test-design:isolation-unavailable。",
    );
  }
  const probe = runtime.probe();
  if (!probe.supported) {
    throw new Error(
      `[ERR-TEST-073] 隔离能力不可用（缺少 ${probe.missing.join("/")}）：无法在 Host 工具层施加或校验隔离策略；未降级为提示词隔离；请升级 Host 或由真人显式接受 test-design:isolation-unavailable 后走 fallback_legacy_isolation。`,
    );
  }
  const live = runtime.resolveAgent(context.sessionID);
  if (!live) {
    throw new Error(
      `[ERR-TEST-072] 隔离 assignment 绑定的 live Agent 不存在（session=${context.sessionID}）；请主控取消后重新分派 req-tester 隔离 assignment。`,
    );
  }
  if (assignment.sessionID && assignment.sessionID !== context.sessionID) {
    throw new Error(
      `[ERR-TEST-072] 会话 ${context.sessionID} 不是该 design-isolation assignment（${assignment.assignmentId}）绑定的会话 ${assignment.sessionID}。`,
    );
  }
  const existing = registeredHandles.get(assignment.assignmentId);
  if (!existing || existing.agent !== live || existing.sessionID !== context.sessionID) {
    applyAssignmentPolicy(state, assignment, live, runtime, "agent-created");
  }
  verifyAssignmentPolicy(assignment, live, runtime);
  assignment.sessionID = context.sessionID;
  assignment.boundAt = assignment.boundAt ?? nowIso();
  assignment.lastActivityAt = nowIso();
  return assignment;
}
