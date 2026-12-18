// TODO #1/#4/#6: test design is driven by the upstream design-entry registry (not by what the
// implementation happens to contain), contract items need end-to-end wiring rows, and uncovered /
// manual-walkthrough risks only pass with a resolved human escalation that explicitly accepts them.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { validateArtifact, validateTestPlan, validateTestReport } from "../lib/validation.js";
import { canAdvance } from "../lib/gates.js";
import {
  CHECKLISTS,
  STAGE_BRIEFS,
  STAGE_BRIEFS_SIMPLE,
  TEMPLATES,
  checklistForStage,
} from "../lib/constants.js";
import { personaFor } from "../roles.js";
import { clarificationMd, testPlanCoverage, testPlanTraversal } from "./fixtures.mjs";

const P1_MD = `# 第一阶段需求设计

## 1. 功能点分解

| ID | 名称 | 对应REQ | 描述 | 验收标准 |
|---|---|---|---|---|
| FP-001 | 减法计算 | REQ-001 | 实现 subtract(a,b) | 5-3=2；非数字抛错 |

## 2. 功能测试点

| ID | 对应FP | 前置条件 | 步骤 | 预期结果 |
|---|---|---|---|---|
| TP-001 | FP-001 | 输入数字 | subtract(5,3) | 返回 2 |
| TP-002 | FP-001 | 输入非数字 | subtract("a",1) | 抛出 TypeError |
`;

const P2_MD = `# 第二阶段需求设计

## 1. 模块与文件清单

| ID | 路径 | 职责 | 对应FP |
|---|---|---|---|
| MOD-001 | index.js | 导出 subtract | FP-001 |

## 2. 接口设计

| ID | 模块 | 签名 | 入参 | 出参 | 错误码 |
|---|---|---|---|---|---|
| IF-001 | MOD-001 | subtract(a, b) | number, number | number | TypeError |

## 3. 接口契约字段与界面元素清单

| 契约项ID | 类型 | 名称 | 所属接口/帧/界面 | 生产端 | 传输/承载 | 消费端 |
|---|---|---|---|---|---|---|
| FIELD-001 | 接口字段 | 返回值 | IF-001 | index.js subtract | 函数返回值 | 调用方断言 |
| FRAME-001 | 帧字段 | labels | options 帧 | index.js 组装 | options.labels | 前端读取 |
| UI-001 | 界面元素 | 结果区 | 页面/结果区 | index.js 状态 | DOM | 渲染与点击响应 |

## 4. 白盒测试设计

| ID | 模块 | 覆盖点 | 方法 | 预期 |
|---|---|---|---|---|
| WB-001 | MOD-001 | 正常输入 | 单元测试 | 返回差 |

## 5. 功能测试设计（开发视角）

| ID | 对应TP | 前置 | 步骤 | 预期 |
|---|---|---|---|---|
| DTC-001 | TP-001 | 输入数字 | subtract(5,3) | 2 |
`;

const NFR_TABLE = `| 指标 | 验证方法 | 工具/数据 | 通过标准 |
|---|---|---|---|
| 响应时间 | 单元测试计时 | 测试脚本 | 单次小于 10ms |
| 失败恢复 | 异常用例 | 测试脚本 | 非法输入抛错且不破坏已有功能 |
| 输入校验 | 负面用例 | 测试脚本 | 非数字抛 TypeError |
| 插件边界 | 代码评审 | 设计文档 | 单函数职责清晰 |
| 可注入依赖 | 单元测试 | 测试脚本 | 纯函数可直接测试 |
| 阶段结果 | 运行输出检查 | 命令行 | 错误含函数名与类型 |
| 运行时版本 | 环境检查 | package.json | 支持当前 Node 20 |
| 错误提示 | 人工检查 | 测试脚本 | 错误说明期望类型 |`;

const COVERAGE = testPlanCoverage({
  entries: [
    ["REQ-001", "REQ / clarification", "TC-001"],
    ["FP-001", "FP / design-p1", "TC-001"],
    ["TP-001", "TP / design-p1", "TC-001"],
    ["TP-002", "TP / design-p1", "TC-002"],
    ["MOD-001", "MOD / design-p2", "TC-001"],
    ["IF-001", "IF / design-p2", "TC-001"],
    ["WB-001", "WB / design-p2", "TC-001"],
    ["DTC-001", "DTC / design-p2", "TC-001"],
    ["FIELD-001", "FIELD / design-p2", "TC-001"],
    ["FRAME-001", "FRAME / design-p2", "TC-001"],
    ["UI-001", "UI / design-p2", "TC-001"],
  ],
  existence: [
    ["FP-001", "减法功能存在", "调用 subtract 断言结果", "TC-001"],
    ["MOD-001", "index.js 存在且可加载", "文件存在性检查 + 导入断言", "TC-001"],
    ["IF-001", "接口可调用", "调用断言返回", "TC-001"],
    ["FIELD-001", "返回值字段存在", "断言 typeof 结果为 number", "TC-001"],
    ["FRAME-001", "options 帧携带 labels", "断言帧字段 options.labels 存在", "TC-001"],
    ["UI-001", "结果区可见且可点击", "渲染断言元素存在并触发点击", "TC-001"],
  ],
  contract: [
    ["IF-001", "index.js subtract", "函数返回值", "调用方断言结果", "TC-001"],
    ["FIELD-001", "index.js subtract", "返回值", "调用方断言结果数值", "TC-001"],
    ["FRAME-001", "index.js 组装 options", "options.labels", "前端读取 labels 并渲染", "TC-001"],
    ["UI-001", "index.js 状态", "DOM 结果区", "界面渲染并响应点击", "TC-001"],
  ],
});

const PLAN = `# 测试计划

## 1. 独立设计

从需求与设计条目独立设计，不套用开发视角用例。

## 2. 测试范围

引用澄清件 §2 功能需求与 §7 非功能指标。

## 3. NFR 验证方案

${NFR_TABLE}

## 4. 测试用例

| ID | 对应TP/REQ | 类型 | 前置 | 步骤 | 预期 | 优先级 |
|---|---|---|---|---|---|---|
| TC-001 | TP-001 / REQ-001 | 功能 | 无 | 调用 subtract(5,3) | 返回 2 | P0 |
| TC-002 | TP-002 / REQ-001 | 异常 | 无 | 调用 subtract("a",1) | 抛出 TypeError | P0 |

## 5. 与 P2 用例差异

补充边界；开发视角用例只覆盖主路径。

${COVERAGE}${testPlanTraversal(["TC-001", "TC-002"])}`;

const REPORT = `# 测试报告

## 1. 执行摘要

执行独立功能用例与 NFR 验证。

## 2. 用例结果

| TC | 结果 | 证据 | 备注 |
|---|---|---|---|
| TC-001 | 通过 | EV-001 | |
| TC-002 | 通过 | EV-001 | |

## 3. 缺陷

无

## 4. NFR 验证结果

| 指标 | 结果 | 证据 | 备注 |
|---|---|---|---|
| 响应时间 | 通过 | EV-001 | |
| 失败恢复 | 通过 | EV-001 | |
| 输入校验 | 通过 | EV-001 | |
| 插件边界 | 通过 | EV-001 | |
| 可注入依赖 | 通过 | EV-001 | |
| 阶段结果 | 通过 | EV-001 | |
| 运行时版本 | 通过 | EV-001 | |
| 错误提示 | 通过 | EV-001 | |

## 5. 最终结论

PASS

## 6. 代码指纹

abc123

## 7. 计划 vs 实际执行

| TC | 计划 | 实际结果 | 证据ID | 升级ID |
|---|---|---|---|---|
| TC-001 | 通过 | 通过 | EV-001 | — |
| TC-002 | 通过 | 通过 | EV-001 | — |

## 8. 未覆盖/未自动化条目

无。

## 10. 进程清收与泄漏检查

| 资源类型 | 清理结果 | 无残留断言 | 证据/备注 |
|---|---|---|---|
| 子进程 | 已清理 | 无残留进程 | EV-001 |
| 端口 | 已释放 | 端口可重新绑定 | EV-001 |
| 临时文件 | 已删除 | 路径不存在 | EV-001 |

## 11. 异步生命周期与终态守卫

不适用：无连接/会话/异步生命周期。
`;

function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-coverage-"));
}

function stateFor(dir, overrides = {}) {
  return {
    schemaVersion: 1,
    id: "REQ-20261216-001",
    title: "覆盖与契约接线",
    description: "覆盖与契约接线",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: path.join(dir, "project"),
    branch: "req/REQ-20261216-001",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: 0,
    stage: "test_design",
    status: "active",
    blockedOn: null,
    scope: { frozen: true, baselineRequirementIds: ["REQ-001"] },
    feasibility: { conditions: [], confirmedByReviewer: true },
    artifacts: {},
    questions: [],
    reviews: [],
    defects: [],
    evidence: [],
    changes: [],
    escalations: [],
    config: { commands: {}, autoDetected: false },
    gaAnalysis: { status: "pending", itemIds: [], attempts: 0 },
    autoDrive: {
      enabled: false,
      paused: false,
      continuations: 0,
      noProgressCount: 0,
      lastRevision: 0,
      lastStage: "",
    },
    history: [],
    ...overrides,
  };
}

function factDir(state) {
  return path.join(state.controlDir, ".requirements", state.id);
}

function writeFact(state, file, content) {
  const dir = factDir(state);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, file), content, "utf8");
}

function save(state) {
  const dir = factDir(state);
  mkdirSync(dir, { recursive: true });
  mkdirSync(state.codeDir, { recursive: true });
  saveState(state);
  return state;
}

function standardProject(dir) {
  const state = save(stateFor(dir));
  mkdirSync(state.codeDir, { recursive: true });
  // The design's MOD-001 path declares index.js as a required delivery file; the reconciliation
  // gate checks that it exists in the code directory.
  writeFileSync(path.join(state.codeDir, "index.js"), "export const answer = 42;\n", "utf8");
  writeFact(state, "clarification.md", clarificationMd);
  writeFact(state, "design-p1.md", P1_MD);
  writeFact(state, "design-p2.md", P2_MD);
  return state;
}

function dropRow(markdown, id) {
  const pattern = new RegExp(`^\\| ${id} \\|.*\\n`, "m");
  assert.match(markdown, pattern, `fixture must contain a row for ${id}`);
  return markdown.replace(pattern, "");
}

function validatePlan(markdown) {
  return validateTestPlan(markdown, clarificationMd, P1_MD, P2_MD, undefined, "standard");
}

const ACCEPTED_ESCALATION = {
  id: "ESC-001",
  topic: "TC-002 未自动化与人工走查由真人接受",
  context: "无浏览器自动化",
  options: ["接受", "不接受"],
  status: "resolved",
  decision: "接受未自动化项并继续",
  requirementAction: "continue",
  acceptedItems: ["TC-002", "人工走查"],
  openedAt: new Date().toISOString(),
  resolvedAt: new Date().toISOString(),
};

// ------------------------------------------------------------------ design-entry coverage gate

test("a test plan covering every design entry plus existence and contract matrices passes", () => {
  const result = validatePlan(PLAN);
  assert.deepEqual(result.errors, [], `expected a clean plan, got: ${result.errors.join(" | ")}`);
  const registry = result.data.designRegistry;
  assert.deepEqual(
    registry.entries.map((entry) => entry.id).sort(),
    [
      "DTC-001",
      "FIELD-001",
      "FP-001",
      "FRAME-001",
      "IF-001",
      "MOD-001",
      "NFR-001",
      "NFR-002",
      "NFR-003",
      "NFR-004",
      "NFR-005",
      "NFR-006",
      "NFR-007",
      "NFR-008",
      "REQ-001",
      "TP-001",
      "TP-002",
      "UI-001",
      "WB-001",
    ],
  );
  assert.deepEqual(registry.errors, []);
});

test("removing one design-entry coverage row is an error naming the missing entry and blocks test_design", () => {
  const plan = dropRow(PLAN, "UI-001");
  const result = validatePlan(plan);
  assert.ok(
    result.errors.some((item) => item.includes("设计条目覆盖矩阵缺少设计条目") && item.includes("UI-001")),
    `expected the UI-001 coverage error, got: ${result.errors.join(" | ")}`,
  );

  const dir = makeDir();
  const state = standardProject(dir);
  writeFact(state, "test-plan.md", plan);
  const check = canAdvance(state);
  assert.equal(check.ok, false);
  assert.ok(
    check.blockers.some((item) => item.includes("UI-001") && item.includes("设计条目覆盖矩阵")),
    `expected the test_design gate to block on UI-001, got: ${check.blockers.join(" | ")}`,
  );

  writeFact(state, "test-plan.md", PLAN);
  assert.equal(canAdvance(state).ok, true);
});

test("a registry extraction problem (duplicate/invalid design ID) is an error, never silently dropped", () => {
  const duplicated = P2_MD.replace(
    "| MOD-001 | index.js | 导出 subtract | FP-001 |",
    "| MOD-001 | index.js | 导出 subtract | FP-001 |\n| MOD-001 | other.js | 重复 | FP-001 |",
  );
  const result = validateTestPlan(PLAN, clarificationMd, P1_MD, duplicated, undefined, "standard");
  assert.ok(
    result.errors.some((item) => item.includes("重复设计条目 ID MOD-001")),
    `expected a duplicate-ID error, got: ${result.errors.join(" | ")}`,
  );
  assert.ok(PLAN.includes("UI-001"), "the original fixture must be untouched");
});

/** Remove one table row inside the level-2 section whose heading contains `title`. */
function dropRowInSection(markdown, title, id) {
  const start = markdown.indexOf(`## `) >= 0 ? markdown.indexOf(title) : -1;
  assert.ok(start >= 0, `fixture must contain section ${title}`);
  const next = markdown.indexOf("\n## ", start + title.length);
  const end = next < 0 ? markdown.length : next;
  const section = markdown.slice(start, end);
  const pattern = new RegExp(`^\\| ${id} \\|.*\\n`, "m");
  assert.match(section, pattern, `section ${title} must contain a row for ${id}`);
  return `${markdown.slice(0, start)}${section.replace(pattern, "")}${markdown.slice(end)}`;
}

test("removing one existence/negative-test row is an error naming the entry", () => {
  const plan = dropRowInSection(PLAN, "存在性/负向测试", "FRAME-001");
  const result = validatePlan(plan);
  assert.ok(
    result.errors.some(
      (item) => item.includes("存在性/负向测试缺少条目") && item.includes("FRAME-001"),
    ),
    `expected the FRAME-001 existence error, got: ${result.errors.join(" | ")}`,
  );
});

test("a contract item without a wiring row fails the plan and the gate; adding it back passes", () => {
  const plan = dropRowInSection(PLAN, "契约接线矩阵", "FRAME-001");
  const result = validatePlan(plan);
  assert.ok(
    result.errors.some(
      (item) => item.includes("契约接线矩阵缺少契约项") && item.includes("FRAME-001"),
    ),
    `expected the FRAME-001 contract error, got: ${result.errors.join(" | ")}`,
  );

  const dir = makeDir();
  const state = standardProject(dir);
  writeFact(state, "test-plan.md", plan);
  assert.ok(
    canAdvance(state).blockers.some((item) => item.includes("契约接线矩阵缺少契约项")),
  );
  writeFact(state, "test-plan.md", PLAN);
  assert.equal(canAdvance(state).ok, true);
});

test("a contract row missing the transport or the TC fails even when every item has a row", () => {
  const broken = PLAN.replace(
    "| FRAME-001 | index.js 组装 options | options.labels | 前端读取 labels 并渲染 | TC-001 / EV-001 |",
    "| FRAME-001 | index.js 组装 options | — | 前端读取 labels 并渲染 | TC-001 / EV-001 |",
  );
  assert.notEqual(broken, PLAN, "fixture row must exist");
  const result = validatePlan(broken);
  assert.ok(
    result.errors.some((item) => item.includes("契约接线矩阵 FRAME-001 缺少传输帧")),
    `expected the transport error, got: ${result.errors.join(" | ")}`,
  );

  const noTc = PLAN.replace(
    "| UI-001 | index.js 状态 | DOM 结果区 | 界面渲染并响应点击 | TC-001 / EV-001 |",
    "| UI-001 | index.js 状态 | DOM 结果区 | 界面渲染并响应点击 | EV-001 |",
  );
  const noTcResult = validatePlan(noTc);
  assert.ok(
    noTcResult.errors.some((item) => item.includes("契约接线矩阵 UI-001 缺少对应 TC")),
    `expected the missing-TC error, got: ${noTcResult.errors.join(" | ")}`,
  );
});

test("orphan references in the test plan are errors", () => {
  const orphan = PLAN.replace("| UI-001 | UI / design-p2 | TC-001 |", "| UI-999 | UI / design-p2 | TC-001 |");
  const result = validatePlan(orphan);
  assert.ok(
    result.errors.some((item) => item.includes("UI-999") && item.includes("孤儿引用")),
    `expected an orphan reference error, got: ${result.errors.join(" | ")}`,
  );
  const orphanTc = PLAN.replace(
    "| TP-002 | TP / design-p1 | TC-002 |",
    "| TP-002 | TP / design-p1 | TC-009 |",
  );
  assert.notEqual(orphanTc, PLAN, "fixture row must exist");
  const tcResult = validatePlan(orphanTc);
  assert.ok(
    tcResult.errors.some((item) => item.includes("TC-009")),
    `expected an unknown TC error, got: ${tcResult.errors.join(" | ")}`,
  );
});

// ------------------------------------------------------------ contract / coverage checklists

test("test/code-review checklists and briefs carry the coverage and contract-wiring items", () => {
  const testIds = checklistForStage("test_design", "standard").map((item) => item.id);
  for (const id of ["TS-14", "TS-15", "TS-16", "TS-17"]) {
    assert.ok(testIds.includes(id), `test checklist must include ${id}`);
    assert.ok(CHECKLISTS.test.some((item) => item.id === id));
  }
  const cr14 = CHECKLISTS["code-review"].find((item) => item.id === "CR-14");
  assert.ok(cr14, "CR-14 must exist");
  assert.match(cr14.item, /生产端/);
  assert.match(cr14.item, /传输帧/);
  assert.match(cr14.item, /消费端/);
  const tr06 = CHECKLISTS["test-code-review"].find((item) => item.id === "TR-06");
  assert.ok(tr06, "TR-06 must exist");
  assert.match(tr06.item, /契约/);
  assert.ok(checklistForStage("code_review", "standard").some((item) => item.id === "CR-14"));
  assert.ok(checklistForStage("test_code_review", "standard").some((item) => item.id === "TR-06"));

  assert.match(STAGE_BRIEFS.test_design, /设计条目/);
  assert.match(STAGE_BRIEFS_SIMPLE.test_design, /设计条目/);
  assert.match(STAGE_BRIEFS.testing, /未覆盖\/未自动化条目/);
  assert.match(STAGE_BRIEFS.code_review, /CR-14/);
  assert.match(STAGE_BRIEFS.test_code_review, /TR-01\.\.TR-10/);
  assert.match(personaFor("req-tester"), /设计条目/);
  assert.match(personaFor("req-tester"), /acceptedItems/);
  assert.match(personaFor("req-code-reviewer"), /CR-14/);
  assert.match(personaFor("req-code-reviewer"), /TR-01\.\.TR-10/);

  for (const key of ["test-plan", "test-plan-simple"]) {
    const template = TEMPLATES[key];
    for (const heading of [
      "## 6. 设计条目覆盖矩阵",
      "## 7. 存在性/负向测试",
      "## 11. 契约接线矩阵",
      "| 设计条目 | 条目类型/来源 | 对应TC | 证据/断言 |",
      "| 条目 | 预期 | 判定方式 | 对应TC |",
      "| 契约项ID | 生产端 | 传输帧 | 消费端 | TC/证据 |",
    ]) {
      assert.ok(template.includes(heading), `${key} must include ${heading}`);
    }
  }
  const reportTemplate = TEMPLATES["test-report"];
  for (const heading of ["## 7. 计划 vs 实际执行", "## 8. 未覆盖/未自动化条目"]) {
    assert.ok(reportTemplate.includes(heading), `test-report template must include ${heading}`);
  }
  assert.ok(TEMPLATES["design-p2"].includes("## 3.1 接口契约字段与界面元素清单"));
  assert.ok(TEMPLATES["simple-design"].includes("| 模块ID | 文件/路径 | 职责 | 接口/入口 |"));
  assert.ok(TEMPLATES["simple-design"].includes("| 契约项ID | 类型 | 名称 | 生产端 | 传输/承载 | 消费端 |"));
});

// ------------------------------------------------------- plan vs actual / uncovered escalation

test("a passing report with every plan TC recorded passes validation", () => {
  const dir = makeDir();
  const state = standardProject(dir);
  writeFact(state, "test-plan.md", PLAN);
  const result = validateTestReport(REPORT, PLAN, state);
  assert.deepEqual(result.errors, [], `expected a clean report, got: ${result.errors.join(" | ")}`);
});

test("an unexecuted TC without an accepted escalation fails validation and blocks the testing gate", () => {
  const dir = makeDir();
  const state = standardProject(dir);
  writeFact(state, "test-plan.md", PLAN);
  const report = REPORT.replace(
    "| TC-002 | 通过 | EV-001 | |",
    "| TC-002 | 未执行 | — | 无浏览器自动化 |",
  ).replace(
    "| TC-002 | 通过 | 通过 | EV-001 | — |",
    "| TC-002 | 通过 | 未执行 | — | — |",
  );
  const result = validateTestReport(report, PLAN, state);
  assert.ok(
    result.errors.some((item) => item.includes("TC-002") && item.includes("未执行")),
    `expected the unexecuted-TC error, got: ${result.errors.join(" | ")}`,
  );

  // The testing gate validates the same report; AGENTS.md is the only other requirement it needs.
  writeFact(state, "test-report.md", report);
  writeFact(state, "agents-guide.md", "# AGENTS.md\n\n## 1. 项目概览\n\n门禁用。\n");
  writeFileSync(path.join(state.codeDir, "AGENTS.md"), "# AGENTS.md\n\n## 1. 项目概览\n\n门禁用。\n", "utf8");
  state.stage = "testing";
  saveState(state);
  const blocked = canAdvance(loadState(state.controlDir, state.id));
  assert.equal(blocked.ok, false);
  assert.ok(
    blocked.blockers.some((item) => item.includes("TC-002") && item.includes("未执行")),
    `expected the testing gate to block, got: ${blocked.blockers.join(" | ")}`,
  );
});

test("an unexecuted TC with a resolved escalation that explicitly accepts it passes", () => {
  const dir = makeDir();
  const state = standardProject(dir);
  writeFact(state, "test-plan.md", PLAN);
  const report = REPORT.replace(
    "| TC-002 | 通过 | EV-001 | |",
    "| TC-002 | 未执行 | — | 无浏览器自动化 |",
  )
    .replace(
      "| TC-002 | 通过 | 通过 | EV-001 | — |",
      "| TC-002 | 通过 | 未执行 | — | ESC-001 |",
    )
    .replace(
      "## 8. 未覆盖/未自动化条目\n\n无。",
      "## 8. 未覆盖/未自动化条目\n\n| 条目 | 类别/原因 | 升级ID | 接受结论 |\n|---|---|---|---|\n| TC-002 | 未自动化（无浏览器） | ESC-001 | 真人接受继续 |",
    );
  state.escalations = [ACCEPTED_ESCALATION];
  assert.deepEqual(validateTestReport(report, PLAN, state).errors, []);

  // A resolved escalation without structured acceptance does NOT count.
  const legacy = { ...ACCEPTED_ESCALATION, acceptedItems: undefined };
  const legacyState = { ...state, escalations: [legacy] };
  const legacyErrors = validateTestReport(report, PLAN, legacyState).errors;
  assert.ok(
    legacyErrors.some((item) => item.includes("ESC-001") && item.includes("acceptedItems")),
    `legacy resolved escalation must not accept the item, got: ${legacyErrors.join(" | ")}`,
  );
});

test("an uncovered item linked to an escalation accepting a different item stays blocked", () => {
  const dir = makeDir();
  const state = standardProject(dir);
  writeFact(state, "test-plan.md", PLAN);
  const report = REPORT.replace(
    "| TC-002 | 通过 | EV-001 | |",
    "| TC-002 | 未执行 | — | 无浏览器自动化 |",
  )
    .replace(
      "| TC-002 | 通过 | 通过 | EV-001 | — |",
      "| TC-002 | 通过 | 未执行 | — | ESC-001 |",
    )
    .replace(
      "## 8. 未覆盖/未自动化条目\n\n无。",
      "## 8. 未覆盖/未自动化条目\n\n| 条目 | 类别/原因 | 升级ID | 接受结论 |\n|---|---|---|---|\n| TC-002 | 未自动化（无浏览器） | ESC-001 | 真人接受继续 |",
    );
  state.escalations = [{ ...ACCEPTED_ESCALATION, acceptedItems: ["TC-001"] }];
  const errors = validateTestReport(report, PLAN, state).errors;
  assert.ok(
    errors.some((item) => item.includes("ESC-001") && item.includes("acceptedItems")),
    `expected a mismatch acceptance error, got: ${errors.join(" | ")}`,
  );
});

test("a manual-walkthrough risk outside the uncovered table is blocked unless it cites an accepted escalation", () => {
  const dir = makeDir();
  const state = standardProject(dir);
  writeFact(state, "test-plan.md", PLAN);
  const risky = REPORT.replace(
    "执行独立功能用例与 NFR 验证。",
    "执行独立功能用例与 NFR 验证；人工走查：真实浏览器渲染无法测量。",
  );
  const blocked = validateTestReport(risky, PLAN, state);
  assert.ok(
    blocked.errors.some(
      (item) => item.includes("测试报告") && item.includes("未关联已解决且明确接受的升级记录"),
    ),
    `expected the manual-walkthrough blocker, got: ${blocked.errors.join(" | ")}`,
  );

  const accepted = risky.replace(
    "人工走查：真实浏览器渲染无法测量。",
    "人工走查：真实浏览器渲染无法测量（已由真人接受 ESC-001；接受项键：人工走查）。",
  );
  state.escalations = [ACCEPTED_ESCALATION];
  assert.deepEqual(validateTestReport(accepted, PLAN, state).errors, []);
});

test("unexecuted TC with accepted escalation clears the testing gate and the GA analysis gate", () => {
  const dir = makeDir();
  const state = standardProject(dir);
  writeFact(state, "test-plan.md", PLAN);
  const report = REPORT.replace(
    "| TC-002 | 通过 | EV-001 | |",
    "| TC-002 | 未执行 | — | 无浏览器自动化 |",
  )
    .replace(
      "| TC-002 | 通过 | 通过 | EV-001 | — |",
      "| TC-002 | 通过 | 未执行 | — | ESC-001 |",
    )
    .replace(
      "## 8. 未覆盖/未自动化条目\n\n无。",
      "## 8. 未覆盖/未自动化条目\n\n| 条目 | 类别/原因 | 升级ID | 接受结论 |\n|---|---|---|---|\n| TC-002 | 未自动化（无浏览器） | ESC-001 | 真人接受继续 |",
    );
  writeFact(state, "test-report.md", report);
  writeFact(state, "agents-guide.md", "# AGENTS.md\n\n## 1. 项目概览\n\n门禁用。\n");
  writeFileSync(path.join(state.codeDir, "AGENTS.md"), "# AGENTS.md\n\n## 1. 项目概览\n\n门禁用。\n", "utf8");
  state.stage = "testing";
  state.escalations = [ACCEPTED_ESCALATION];
  saveState(state);
  let check = canAdvance(loadState(state.controlDir, state.id));
  assert.equal(check.ok, true, `expected the testing gate to pass, got: ${check.blockers.join(" | ")}`);

  // The GA analysis gate re-checks the report: dropping the acceptance blocks it again.
  const gaState = loadState(state.controlDir, state.id);
  gaState.stage = "ga_analysis";
  gaState.gaAnalysis = { status: "completed", itemIds: [], attempts: 1 };
  gaState.escalations = [{ ...ACCEPTED_ESCALATION, acceptedItems: undefined }];
  saveState(gaState);
  check = canAdvance(loadState(state.controlDir, state.id));
  assert.equal(check.ok, false);
  assert.ok(
    check.blockers.some((item) => item.includes("ESC-001") && item.includes("acceptedItems")),
    `expected the GA analysis gate to block on the unaccepted risk, got: ${check.blockers.join(" | ")}`,
  );
});

// -------------------------------------------------- structured escalation + review material + GA

test("req_escalate resolve stores structured acceptedItems while keeping requirementAction semantics", async () => {
  const dir = makeDir();
  const state = stateFor(dir, {
    stage: "testing",
    blockedOn: "human_escalation",
    escalations: [
      {
        id: "ESC-001",
        topic: "未自动化项是否接受",
        context: "无浏览器自动化",
        options: ["接受", "不接受"],
        status: "open",
        openedAt: new Date().toISOString(),
      },
    ],
  });
  save(state);
  const lead = { agent: "req-lead", sessionID: "ses_coverage_lead" };
  state.leadSessionID = lead.sessionID;
  saveState(state);

  await service.escalateAction(dir, lead, {
    requirementId: state.id,
    action: "resolve",
    escalationId: "ESC-001",
    decision: "接受未自动化项，继续",
    acceptedItems: ["TC-002", "人工走查", "TC-002"],
  });
  let current = loadState(dir, state.id);
  assert.deepEqual(current.escalations[0].acceptedItems, ["TC-002", "人工走查"]);
  assert.equal(current.escalations[0].requirementAction, "continue");
  assert.equal(current.status, "active");
  assert.equal(current.stage, "testing");

  // Legacy/default resolve without acceptedItems leaves the field absent (accepts nothing).
  const dir2 = makeDir();
  const legacy = stateFor(dir2, {
    stage: "testing",
    blockedOn: "human_escalation",
    escalations: [
      {
        id: "ESC-001",
        topic: "未自动化项是否接受",
        context: "无浏览器自动化",
        options: ["接受", "不接受"],
        status: "open",
        openedAt: new Date().toISOString(),
      },
    ],
  });
  save(legacy);
  legacy.leadSessionID = lead.sessionID;
  saveState(legacy);
  await service.escalateAction(dir2, lead, {
    requirementId: legacy.id,
    action: "resolve",
    escalationId: "ESC-001",
    decision: "继续",
  });
  current = loadState(dir2, legacy.id);
  assert.equal(current.escalations[0].acceptedItems, undefined);
});

test("review material and the GA document show the accepted escalation and its items", async () => {
  const dir = makeDir();
  const state = standardProject(dir);
  state.stage = "test_code_review";
  state.escalations = [ACCEPTED_ESCALATION];
  writeFact(state, "requirement.md", "# 原始需求\n\n覆盖测试。\n");
  writeFact(state, "test-plan.md", PLAN);
  saveState(state);

  const material = service.buildReviewMaterial(
    loadState(dir, state.id),
    "test_code_review",
    "req-code-reviewer",
  );
  assert.match(material.text, /已接受的升级与豁免（真人裁决）/);
  assert.match(material.text, /ESC-001/);
  assert.match(material.text, /TC-002/);
  assert.match(material.text, /人工走查/);

  // GA document also carries the accepted record.
  const gaDir = makeDir();
  const gaState = standardProject(gaDir);
  gaState.stage = "ga";
  gaState.escalations = [ACCEPTED_ESCALATION];
  const guide = "# AGENTS.md\n\n## 1. 项目概览\n\n门禁用。\n";
  writeFact(gaState, "agents-guide.md", guide);
  writeFileSync(path.join(gaState.codeDir, "AGENTS.md"), guide, "utf8");
  saveState(gaState);
  const lead = { agent: "req-lead", sessionID: "ses_coverage_lead" };
  await service.deliverGa(gaDir, lead, {
    requirementId: gaState.id,
    version: "1.0.0",
    notes: "测试。",
  });
  const gaDoc = readFileSync(path.join(factDir(gaState), "ga.md"), "utf8");
  assert.match(gaDoc, /已接受的升级与豁免/);
  assert.match(gaDoc, /ESC-001/);
  assert.match(gaDoc, /TC-002/);
});

test("reviewSubmit refuses a test plan whose manual-walkthrough risk lacks an accepted escalation", async () => {
  const dir = makeDir();
  const state = standardProject(dir);
  state.stage = "test_code_review";
  // Put the risk sentence in a plan chapter that the validator scans.
  const withRisk = PLAN.replace(
    "补充边界；开发视角用例只覆盖主路径。",
    "补充边界；人工走查：真实浏览器渲染无法测量。",
  );
  writeFact(state, "test-plan.md", withRisk);
  saveState(state);
  const reviewer = { agent: "req-code-reviewer", sessionID: "ses_coverage_reviewer" };
  await assert.rejects(
    () =>
      service.reviewSubmit(dir, reviewer, {
        requirementId: state.id,
        stage: "test_code_review",
        decision: "approved",
        summary: "无",
      }),
    /测试计划未通过设计条目覆盖\/存在性\/契约接线\/风险升级校验/,
  );
});
