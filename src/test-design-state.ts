/**
 * Test plan freeze / phase state checks (TODO 46). Every gate/service shares these pure functions;
 * `canAdvance` stays synchronous and never calls the Host runtime (audit fields in state are the
 * evidence).
 */
import type { RequirementState, TestDesignAssignment } from "./types.js";
import {
  testDesignIsolationEnforced,
  testDesignPhaseFor,
} from "./constants.js";
import { readArtifact } from "./store.js";
import { sha256 } from "./util.js";
import { buildCatalog, designBasisDigest, designBasisInput } from "./test-basis.js";
import { planIdsFromMarkdown } from "./test-points.js";

export function activeAssignment(state: RequirementState): TestDesignAssignment | undefined {
  const id = state.testDesignAssignmentId;
  if (id) {
    const hit = (state.testDesignAssignments ?? []).find(
      (item) => item.assignmentId === id && item.status === "active",
    );
    if (hit) return hit;
  }
  return (state.testDesignAssignments ?? []).find(
    (item) => item.kind === "design-isolation" && item.status === "active",
  );
}

export function activeDesignIsolationAssignment(
  state: RequirementState,
): TestDesignAssignment | undefined {
  const active = activeAssignment(state);
  return active && active.kind === "design-isolation" ? active : undefined;
}

export function assignmentById(
  state: RequirementState,
  assignmentId: string | undefined,
): TestDesignAssignment | undefined {
  if (!assignmentId) return undefined;
  return (state.testDesignAssignments ?? []).find((item) => item.assignmentId === assignmentId);
}

export function nextAssignmentNumber(state: RequirementState): number {
  let max = 0;
  for (const item of state.testDesignAssignments ?? []) {
    const match = /^ASG-(\d{3})$/.exec(item.assignmentId);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max + 1;
}

export function nextAssignmentId(state: RequirementState): string {
  return `ASG-${String(nextAssignmentNumber(state)).padStart(3, "0")}`;
}

/** Legacy warning for gates/status (test_design/test_code_review/testing). */
export function testDesignLegacyWarning(state: RequirementState): string | undefined {
  if (testDesignIsolationEnforced(state)) return undefined;
  return "该需求未启用测试设计隔离（legacy）：测试设计未冻结、未使用隔离 assignment、TDP/oracle/TC 映射未强制；新需求默认 enforced。";
}

/** Synchronous phase/assignment consistency blockers for the test_design gate. */
export function designIsolationAssignmentBlockers(state: RequirementState): string[] {
  if (!testDesignIsolationEnforced(state)) return [];
  const blockers: string[] = [];
  const phase = testDesignPhaseFor(state);
  const active = activeAssignment(state);
  if (active && active.kind === "design-isolation" && active.status === "active") {
    blockers.push(
      `[ERR-TEST-074] 存在未关闭的 design-isolation assignment ${active.assignmentId}；提交 test-plan 冻结或由主控 req_test_design(cancel_design_assignment) 关闭后才能继续。`,
    );
  }
  if (phase === "design-isolation") {
    blockers.push(
      `[ERR-TEST-066] test_design 仍处于 design-isolation 子阶段，测试计划尚未冻结（先由主控 req_test_design(open_design_assignment)，隔离 assignment 的 req-tester 经 req_test_basis 取完材料并提交 test-plan）。若当前 Host 未提供工具层隔离原语（restrict/guard/getAll），请升级 DSH Host 或由真人接受 test-design:isolation-unavailable 后走显式 legacy 切换。`,
    );
  }
  return blockers;
}

/** Compare the frozen record against disk content, artifact record, basis digest and TDP catalog. */
export function frozenPlanBlockers(state: RequirementState): string[] {
  if (!testDesignIsolationEnforced(state)) return [];
  const blockers: string[] = [];
  const phase = testDesignPhaseFor(state);
  if (phase !== "test-implementation") {
    blockers.push("[ERR-TEST-066] 测试计划尚未冻结（test_design 仍处于 design-isolation 子阶段）。");
  }
  const active = activeDesignIsolationAssignment(state);
  if (active) {
    blockers.push(`[ERR-TEST-074] design-isolation assignment ${active.assignmentId} 仍处于 active（提交 test-plan 后应已释放策略并关闭）。`);
  }
  const frozenHash = state.testPlanFrozenHash;
  if (!frozenHash) {
    blockers.push("[ERR-TEST-066] 缺少测试计划冻结记录（testPlanFrozenHash）；计划需由 design-isolation assignment 的 req-tester 提交冻结。");
    return blockers;
  }
  const content = readArtifact(state.controlDir, state.id, "test-plan");
  if (!content) {
    blockers.push("[ERR-TEST-067] 缺少 test-plan 交付件（已冻结的计划丢失）。");
    return blockers;
  }
  const currentHash = sha256(content);
  if (currentHash !== frozenHash) {
    blockers.push(`[ERR-TEST-067] 测试计划冻结后被修改：当前 sha256=${currentHash.slice(0, 12)} 与冻结哈希 ${frozenHash.slice(0, 12)} 不一致；测试实现者不得修改冻结计划，如需修改请主控 req_test_design(reopen_plan)。`);
  }
  const record = state.artifacts["test-plan"];
  if (!record) {
    blockers.push("[ERR-TEST-067] 交付件注册表缺少 test-plan（冻结后未被登记）。");
  } else {
    if (record.sha256 !== frozenHash) {
      blockers.push(`[ERR-TEST-067] artifacts["test-plan"].sha256 与冻结哈希不一致；计划可能被绕过 req_artifact 修改。`);
    }
    if (state.testPlanFrozenVersion !== undefined && state.testPlanFrozenVersion !== record.version) {
      blockers.push(`[ERR-TEST-067] 冻结版本 v${state.testPlanFrozenVersion} 与当前交付件版本 v${record.version} 不一致。`);
    }
  }
  if (state.testPlanFrozenBy !== "req-tester") {
    blockers.push("[ERR-TEST-066] 冻结者（testPlanFrozenBy）必须为 req-tester。");
  }
  const assignment = assignmentById(state, state.testPlanFrozenAssignmentId);
  if (!assignment || assignment.kind !== "design-isolation") {
    blockers.push("[ERR-TEST-066] 冻结记录缺少有效的 design-isolation assignment（testPlanFrozenAssignmentId）。");
  } else {
    if (assignment.closedReason !== "frozen") {
      blockers.push(`[ERR-TEST-074] 冻结时的 assignment ${assignment.assignmentId} 未以 frozen 原因关闭（当前 ${assignment.closedReason ?? "未关闭"}）。`);
    }
    if (assignment.exitVerified !== true) {
      blockers.push(`[ERR-TEST-074] 冻结时的 assignment ${assignment.assignmentId} 策略释放未经验证（exitVerified=${String(assignment.exitVerified)}），需人工确认隔离策略已释放。`);
    }
  }
  try {
    const basisNow = designBasisDigest(state);
    if (state.testPlanFrozenBasisHash !== basisNow) {
      blockers.push("[ERR-TEST-068] 设计材料/TDP 与冻结时不一致（designBasisDigest 变化）；请主控 req_test_design(reopen_plan) 重新设计计划或走 req_change。");
    }
    const catalog = buildCatalog(designBasisInput(state));
    if (state.testPlanFrozenCatalogDigest && catalog.digest !== state.testPlanFrozenCatalogDigest) {
      blockers.push("[ERR-TEST-068] 设计测试点目录（TDP）摘要与冻结时不一致（设计已变化）。");
    }
  } catch (error) {
    blockers.push(`[ERR-TEST-068] 无法重算设计材料摘要：${(error as Error).message}`);
  }
  const planIds = planIdsFromMarkdown(content);
  if (state.testPlanFrozenTcIds) {
    const current = [...planIds.tcIds].sort();
    const frozen = [...state.testPlanFrozenTcIds].sort();
    if (current.length !== frozen.length || current.some((id, index) => id !== frozen[index])) {
      blockers.push(`[ERR-TEST-067] 当前测试计划 TC 集合（${current.join("、") || "无"}）与冻结 TC 集合（${frozen.join("、") || "无"}）不一致。`);
    }
  }
  if (state.testPlanFrozenTdpIds) {
    const current = [...new Set(planIds.tdpIds)].sort();
    const frozen = [...new Set(state.testPlanFrozenTdpIds)].sort();
    if (current.length !== frozen.length || current.some((id, index) => id !== frozen[index])) {
      blockers.push(`[ERR-TEST-067] 当前测试计划 TDP 集合与冻结 TDP 集合不一致。`);
    }
  }
  return blockers;
}

export function frozenTcsFor(state: RequirementState, planMarkdown: string): string[] {
  if (testDesignIsolationEnforced(state) && state.testPlanFrozenTcIds) {
    return [...state.testPlanFrozenTcIds];
  }
  return planIdsFromMarkdown(planMarkdown).tcIds;
}
