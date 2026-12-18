/**
 * `req_test_basis` service (TODO 44): paginated design-side material for the isolated req-tester.
 */
import type { RequirementState, Role, TestBasisDelivery } from "../types.js";
import { loadState, resolveRequirementId, withState } from "../store.js";
import { nowIso } from "../util.js";
import { testDesignIsolationEnforced, testDesignPhaseFor } from "../constants.js";
import { leftShiftInProgress } from "../test-design-leftshift.js";
import { assertDesignIsolationAssignment } from "../test-design-assignment.js";
import type { IsolationPolicyRuntime } from "../isolation-policy.js";
import {
  DEFAULT_BASIS_PAGE_CHARS,
  TEST_BASIS_MAX_PAGE_CHARS,
  TEST_BASIS_MIN_PAGE_CHARS,
  buildTestBasisMaterial,
  testBasisPage,
  testBasisPageCount,
  type TestBasisMaterial,
} from "../test-basis.js";

export function deliverTestBasisRecord(
  state: RequirementState,
  delivery: TestBasisDelivery,
): void {
  const list = state.testBasisDeliveries ?? [];
  const index = list.findIndex(
    (item) => item.assignmentId === delivery.assignmentId && item.role === delivery.role,
  );
  if (index >= 0) list[index] = delivery;
  else list.push(delivery);
  state.testBasisDeliveries = list;
}

function parsePartInput(value: unknown, totalParts: number): number {
  if (value === undefined) return 0;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(
      `[ERR-REV-020] part 必须是非负整数页码（0 起，当前：${String(value)}）；小数、负数或非数字均被拒绝且不污染已取页。`,
    );
  }
  if (value >= totalParts) {
    throw new Error(
      `[ERR-REV-020] part=${value} 超出范围：本次材料共 ${totalParts} 页（有效页码 0–${totalParts - 1}）；未记录到已取页。`,
    );
  }
  return value;
}

function parsePageCharsInput(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < TEST_BASIS_MIN_PAGE_CHARS ||
    value > TEST_BASIS_MAX_PAGE_CHARS
  ) {
    throw new Error(
      `[ERR-REV-020] pageChars 必须是 ${TEST_BASIS_MIN_PAGE_CHARS}–${TEST_BASIS_MAX_PAGE_CHARS} 之间的整数（当前：${String(value)}）。`,
    );
  }
  return value;
}

export async function testBasisInput(
  controlDir: string,
  context: { agent: string; sessionID: string },
  runtime: IsolationPolicyRuntime | undefined,
  input: { requirementId?: string; part?: number; pageChars?: number },
): Promise<string> {
  if (context.agent !== "req-tester") {
    throw new Error(
      `[ERR-REV-021] req_test_basis 仅限 design-isolation assignment 中的 req-tester 调用（当前 ${context.agent}）。`,
    );
  }
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  let eventDetail: Record<string, unknown> = { part: input.part ?? 0 };
  return withState(
    controlDir,
    id,
    {
      actor: context.agent,
      action: "test.design.basis.page",
      detail: () => eventDetail,
    },
    (current) => {
      if (!testDesignIsolationEnforced(current)) {
        throw new Error(
          "[ERR-REV-021] 旧需求（legacy）不启用隔离 assignment 与 req_test_basis；请走旧流程（或由 lead req_test_design(enable_isolation)）。",
        );
      }
      if (
        !leftShiftInProgress(current) &&
        (current.stage !== "test_design" || testDesignPhaseFor(current) !== "design-isolation")
      ) {
        throw new Error(
          `[ERR-REV-021] req_test_basis 仅在 enforced 的 test_design(design-isolation) 阶段（或已 start_left_shift 的 development 左移阶段）可用（当前 ${current.stage}/${testDesignPhaseFor(current)}）。`,
        );
      }
      const assignment = assertDesignIsolationAssignment(current, context, runtime);
      const material: TestBasisMaterial = buildTestBasisMaterial(current);
      const requestedPageChars = parsePageCharsInput(input.pageChars);
      const deliveries = current.testBasisDeliveries ?? [];
      const existing = deliveries.find(
        (item) => item.assignmentId === assignment.assignmentId && item.role === "req-tester",
      );
      if (existing && requestedPageChars !== undefined && existing.pageChars !== requestedPageChars) {
        throw new Error(
          `[ERR-REV-020] 本 assignment 的页宽已固定为 ${existing.pageChars}（请求 ${requestedPageChars}）；同一材料投递不可混用页宽。`,
        );
      }
      const pageChars = existing?.pageChars ?? requestedPageChars ?? DEFAULT_BASIS_PAGE_CHARS;
      const totalParts = testBasisPageCount(material.text, pageChars);
      const part = parsePartInput(input.part, totalParts);
      const fresh =
        !existing ||
        existing.basisHash !== material.basisHash ||
        existing.digest !== material.digest ||
        existing.totalParts !== totalParts;
      const partsRead = fresh ? [] : [...existing!.partsRead];
      if (!partsRead.includes(part)) partsRead.push(part);
      partsRead.sort((a, b) => a - b);
      const now = nowIso();
      const delivery: TestBasisDelivery = {
        assignmentId: assignment.assignmentId,
        sessionID: context.sessionID,
        stage: current.stage,
        role: context.agent as Role,
        basisHash: material.basisHash,
        digest: material.digest,
        sources: material.sources,
        pageChars,
        totalParts,
        partsRead,
        firstDeliveredAt: fresh ? now : existing!.firstDeliveredAt,
        lastDeliveredAt: now,
      };
      deliverTestBasisRecord(current, delivery);
      assignment.inputsDigest = material.digest;
      assignment.lastActivityAt = now;
      eventDetail = {
        part,
        totalParts,
        pageChars,
        digest: material.digest,
        basisHash: material.basisHash,
        assignmentId: assignment.assignmentId,
        sessionID: context.sessionID,
      };
      const missing: number[] = [];
      for (let index = 0; index < totalParts; index += 1) {
        if (!partsRead.includes(index)) missing.push(index);
      }
      const complete = missing.length === 0;
      const page = testBasisPage(material.text, part, pageChars);
      return [
        `[测试设计材料] ${current.id} · ${current.stage}(design-isolation) · assignment=${assignment.assignmentId}`,
        `- 第 ${part + 1}/${totalParts} 页（pageChars=${pageChars}）；全文长度 ${material.text.length} 字符`,
        `- 材料摘要 sha256=${material.digest}`,
        `- 设计材料基准 basisHash=${material.basisHash}`,
        `- 已取页：${partsRead.map((index) => index + 1).join("、") || "（无）"}`,
        `- 缺页：${missing.length ? missing.map((index) => index + 1).join("、") : "（无）"}`,
        fresh && existing
          ? "- 注意：设计材料已变化（basisHash/digest 变），已取页记录已重置，请从 part 0 重新取材料。"
          : "",
        complete
          ? "- 材料已取完，可以提交 test-plan（提交即冻结并结束本隔离 assignment）。"
          : `- 材料尚未取完；请继续调用 req_test_basis 取下一页（下一个缺页 part=${missing[0]}）。`,
        "- 来源：" + material.sources.join("、"),
        "",
        "---",
        page,
      ]
        .filter((line) => line !== "")
        .join("\n");
    },
  );
}

/** Read the current material without recording (used by tests/doctor helpers). */
export function testBasisPreview(controlDir: string, requirementId: string): TestBasisMaterial {
  const state = loadState(controlDir, requirementId);
  return buildTestBasisMaterial(state);
}
