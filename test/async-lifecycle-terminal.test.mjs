// IMP-0044: terminal-state entry guards + state transition table + late/duplicate/out-of-order
// event test cases; connection/session/async-lifecycle requirements need corresponding TCs.
import test from "node:test";
import assert from "node:assert/strict";

import {
  TEMPLATES,
  CHECKLISTS,
  STAGE_BRIEFS,
} from "../lib/constants.js";
import { validateTestPlan } from "../lib/validation.js";
import { simplePlanFor } from "./test-plan-builder.mjs";

test("design templates and checklists require terminal-state guards and late/repeated events", () => {
  assert.match(TEMPLATES["design-p2"], /终态入口守卫/);
  assert.match(TEMPLATES["design-p2"], /迟到/);
  assert.match(TEMPLATES["design-p2"], /重复/);
  assert.match(TEMPLATES["simple-design"], /终态入口守卫/);
  assert.match(TEMPLATES["simple-design"], /迟到/);
  assert.match(TEMPLATES["simple-design"], /重复/);
  assert.ok(CHECKLISTS.test.some((item) => item.id === "TS-21"));
  assert.match(STAGE_BRIEFS.test_design, /TS-21/);
  assert.match(STAGE_BRIEFS.testing, /TS-21/);
  for (const key of ["test-plan", "test-plan-simple"]) {
    assert.match(TEMPLATES[key], /## 13\. 异步生命周期与终态守卫/);
  }
  assert.match(TEMPLATES["test-report"], /## 11\. 异步生命周期与终态守卫/);
});

test("a lifecycle requirement needs a TC for late/repeated/out-of-order events and terminal guard", () => {
  const design = `${TEMPLATES["simple-design"]}

需求涉及用户会话生命周期：会话关闭与断线事件会迟到或重复到达。
`;
  const plan = simplePlanFor(design, { mutateLifecycleSection: false });
  const blocked = validateTestPlan(plan, "", "", "", design, "simple");
  assert.ok(
    blocked.errors.some(
      (error) => error.includes("IMP-0044") && error.includes("迟到"),
    ),
    blocked.errors.join(" | "),
  );

  const withGuardTc = simplePlanFor(design, {
    mutateLifecycleSection: true,
    extraTcRows: [
      "| TC-003 | TP-001 / REQ-001 | 状态迁移 | 会话已完成 | 终态后收到连接关闭事件（迟到/重复/乱序） | 状态保持终态且记录事件 | P0 |",
    ],
  });
  const passed = validateTestPlan(withGuardTc, "", "", "", design, "simple");
  assert.deepEqual(passed.errors, []);
});

test("a non-lifecycle requirement may mark the async-lifecycle chapter not applicable", () => {
  const design = TEMPLATES["simple-design"];
  const plan = simplePlanFor(design);
  const result = validateTestPlan(plan, "", "", "", design, "simple");
  assert.deepEqual(result.errors, []);
});
