// Test-design thinking framework: the tester must derive test conditions from the requirement, then
// walk the fixed catalogues row by row instead of writing cases from memory.
//
// - both test-plan templates carry `## 8. 测试方法与启发式遍历` (§8.1 M-01 … M-10, §8.2 H-01 … H-22),
//   `## 9. 覆盖矩阵与缺口` and `## 10. 退出准则与风险`;
// - a missing chapter is an error, a missing M/H row is an error, and per-row gaps are warnings;
// - the test checklist adds TS-10 … TS-13, and the same coverage check `reviewSubmit` runs rejects a
//   checklist that omits TS-11;
// - the tester persona and the standard/simple test briefs state the framework in the same words.
import test from "node:test";
import assert from "node:assert/strict";

import { validateTestPlan } from "../lib/validation.js";
import {
  CHECKLISTS,
  STAGE_BRIEFS,
  STAGE_BRIEFS_SIMPLE,
  TEMPLATES,
  checklistForStage,
} from "../lib/constants.js";
import { normalizeChecklist } from "../lib/service/review.js";
import { personaFor } from "../roles.js";
import { clarificationMd, testPlanCoverage, testPlanTraversal } from "./fixtures.mjs";

const METHOD_IDS = Array.from({ length: 10 }, (_, i) => `M-${String(i + 1).padStart(2, "0")}`);
const HEURISTIC_IDS = Array.from({ length: 22 }, (_, i) => `H-${String(i + 1).padStart(2, "0")}`);

/** Minimal upstream designs for the registry: REQ-001 -> FP-001 -> TP-001/TP-002 -> MOD/IF/FIELD/WB/DTC. */
const P1_MD = `# 第一阶段需求设计

## 1. 功能点分解

| ID | 名称 | 对应REQ | 描述 | 验收标准 |
|---|---|---|---|---|
| FP-001 | 减法计算 | REQ-001 | 实现 subtract(a,b) | 5-3=2；非数字抛错 |

## 2. 功能测试点

| ID | 对应FP | 前置条件 | 步骤 | 预期结果 |
|---|---|---|---|---|
| TP-001 | FP-001 | 输入数字 | 调用 subtract(5,3) | 返回 2 |
| TP-002 | FP-001 | 输入非数字 | 调用 subtract("a",1) | 抛出 TypeError |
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
| FIELD-001 | 接口字段 | 返回值 | IF-001 | index.js | 返回值 | 调用方 |

## 4. 白盒测试设计

| ID | 模块 | 覆盖点 | 方法 | 预期 |
|---|---|---|---|---|
| WB-001 | MOD-001 | 正常输入 | 单元测试 | 返回差 |

## 5. 功能测试设计（开发视角）

| ID | 对应TP | 前置 | 步骤 | 预期 |
|---|---|---|---|---|
| DTC-001 | TP-001 | 输入数字 | subtract(5,3) | 2 |
`;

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
  ],
  existence: [
    ["FP-001", "功能点行为存在", "调用 subtract 断言结果", "TC-001"],
    ["MOD-001", "文件存在且可导入", "import 断言", "TC-001"],
    ["IF-001", "接口存在且可调用", "调用返回结果", "TC-001"],
    ["FIELD-001", "返回值字段存在", "断言 typeof 结果", "TC-001"],
  ],
  contract: [
    ["IF-001", "index.js subtract", "函数返回值", "调用方", "TC-001"],
    ["FIELD-001", "index.js subtract", "返回值", "调用方断言结果数值", "TC-001"],
  ],
});

/**
 * A complete test plan: standard-mode registry (clarification + P1 + P2), cases covering every
 * TP/REQ, the design-entry/existence/contract matrices and the shared §8–§10 block. Validating it
 * yields no errors and no warnings, so the per-row warning cases can tell exactly which warning
 * they caused.
 */
const VALID_PLAN = `# 测试计划

## 1. 独立设计

从需求与验收标准拆判定点后独立设计，不套用开发视角用例。

## 2. 测试范围

引用澄清件 §2 功能需求与 §7 非功能指标。

## 3. NFR 验证方案

| 指标 | 验证方法 | 工具/数据 | 通过标准 |
|---|---|---|---|
| 响应时间 | 单元测试计时 | 测试脚本 | 单次小于 10ms |
| 失败恢复 | 异常用例 | 测试脚本 | 非法输入抛错且不破坏已有功能 |
| 输入校验 | 负面用例 | 测试脚本 | 非数字抛 TypeError |
| 插件边界 | 代码评审 | 设计文档 | 单函数职责清晰 |
| 可注入依赖 | 单元测试 | 测试脚本 | 纯函数可直接测试 |
| 阶段结果 | 运行输出检查 | 命令行 | 错误含函数名与类型 |
| 运行时版本 | 环境检查 | package.json | 支持当前 Node 20 |
| 错误提示 | 人工检查 | 测试脚本 | 错误说明期望类型 |

## 4. 测试用例

| ID | 对应TP/REQ | 类型 | 前置 | 步骤 | 预期 | 优先级 |
|---|---|---|---|---|---|---|
| TC-001 | TP-001 / REQ-001 | 功能 | 无 | 调用 subtract(5,3) | 返回 2 | P0 |
| TC-002 | TP-002 / REQ-001 | 异常 | 无 | 调用 subtract("a",1) | 抛出 TypeError | P0 |

## 5. 与 P2 用例差异

补充负数与小数边界；开发视角用例只覆盖正常与非数字异常。

${COVERAGE}${testPlanTraversal(["TC-001", "TC-002"])}`;

function validate(markdown) {
  return validateTestPlan(markdown, clarificationMd, P1_MD, P2_MD, undefined, "standard");
}

/** Remove one level-2 chapter (from its heading to the next `## ` heading, or EOF). */
function withoutSection(markdown, title) {
  const start = markdown.indexOf(title);
  assert.ok(start > 0, `fixture must contain ${title}`);
  const next = markdown.indexOf("\n## ", start + title.length);
  return next < 0 ? markdown.slice(0, start) : `${markdown.slice(0, start)}${markdown.slice(next + 1)}`;
}

function dropRow(markdown, id) {
  const pattern = new RegExp(`^\\| ${id} .*\\n`, "m");
  assert.match(markdown, pattern, `fixture must contain a row for ${id}`);
  return markdown.replace(pattern, "");
}

const HEADINGS = [
  "## 8. 测试方法与启发式遍历",
  "### 8.1 测试方法（M-01～M-10 逐条过一遍）",
  "### 8.2 启发式（H-01～H-22 逐类过一遍）",
  "## 9. 覆盖矩阵与缺口",
  "## 10. 退出准则与风险",
];

const TABLE_HEADERS = [
  "| 方法 | 是否适用 | 代表性 TC | 不适用/无产出理由 |",
  "| 启发式 | 是否适用 | 触发问句 | 产出的 TC | 不适用/无产出理由 |",
  "| REQ | 验收标准 | TC | 证据 |",
];

function assertTraversalTemplate(template) {
  for (const heading of HEADINGS) {
    assert.ok(template.includes(heading), `the template must include ${heading}`);
  }
  for (const header of TABLE_HEADERS) {
    assert.ok(template.includes(header), `the template must include the table header ${header}`);
  }
  for (const id of METHOD_IDS) {
    assert.ok(template.includes(id), `the template must name method ${id}`);
  }
  for (const id of HEURISTIC_IDS) {
    assert.ok(template.includes(id), `the template must name heuristic ${id}`);
  }
  // Every catalogue entry is an actual table row, not just a mention in prose.
  const methodRows = template.match(/^\| M-\d{2} /gm) ?? [];
  const heuristicRows = template.match(/^\| H-\d{2} /gm) ?? [];
  assert.equal(methodRows.length, 10, "the method table must have exactly 10 rows");
  assert.equal(heuristicRows.length, 22, "the heuristic table must have exactly 22 rows");
}

// ------------------------------------------------------- 1. standard test-plan template

test("the test-plan template walks M-01…M-10 and H-01…H-22 under §8, with §9 and §10", () => {
  assertTraversalTemplate(TEMPLATES["test-plan"]);
  // The old standalone environment / pass chapters are gone: their content moved into H-12/H-13/§10.
  assert.doesNotMatch(TEMPLATES["test-plan"], /^## 6\. 环境与数据$/m);
  assert.doesNotMatch(TEMPLATES["test-plan"], /^## 7\. 通过标准$/m);
});

// ----------------------------------------------------------- 2. simple-mode template

test("the simple-mode test-plan template carries the same §8–§10 contract", () => {
  assertTraversalTemplate(TEMPLATES["test-plan-simple"]);
  assert.doesNotMatch(TEMPLATES["test-plan-simple"], /^## 6\. 环境与数据$/m);
  assert.doesNotMatch(TEMPLATES["test-plan-simple"], /^## 7\. 通过标准$/m);
});

// ------------------------------------------------------------- 3. missing §8 is an error

test("a test plan without §8 is rejected as an error", () => {
  const result = validate(withoutSection(VALID_PLAN, "## 8. 测试方法与启发式遍历"));
  assert.ok(
    result.errors.some((item) => /缺少章节：测试方法与启发式遍历/.test(item)),
    `expected the §8 error, got: ${JSON.stringify(result.errors)}`,
  );
});

// ------------------------------------------------------------- 4. missing §9 is an error

test("a test plan without §9 is rejected as an error", () => {
  const result = validate(withoutSection(VALID_PLAN, "## 9. 覆盖矩阵与缺口"));
  assert.ok(
    result.errors.some((item) => /缺少章节：覆盖矩阵与缺口/.test(item)),
    `expected the §9 error, got: ${JSON.stringify(result.errors)}`,
  );
});

// ------------------------------------------------------------ 5. missing §10 is an error

test("a test plan without §10 is rejected as an error", () => {
  const result = validate(withoutSection(VALID_PLAN, "## 10. 退出准则与风险"));
  assert.ok(
    result.errors.some((item) => /缺少章节：退出准则与风险/.test(item)),
    `expected the §10 error, got: ${JSON.stringify(result.errors)}`,
  );
});

// ------------------------------------------------------- 6. §8.1 missing M-05 is an error

test("§8.1 without M-05 is an error naming M-05", () => {
  const result = validate(dropRow(VALID_PLAN, "M-05"));
  assert.ok(
    result.errors.some((item) => /M-05/.test(item)),
    `expected an error naming M-05, got: ${JSON.stringify(result.errors)}`,
  );
});

// ------------------------------------------------------- 7. §8.2 missing H-13 is an error

test("§8.2 without H-13 is an error naming H-13", () => {
  const result = validate(dropRow(VALID_PLAN, "H-13"));
  assert.ok(
    result.errors.some((item) => /H-13/.test(item)),
    `expected an error naming H-13, got: ${JSON.stringify(result.errors)}`,
  );
});

// ------------------------------------------- 8. empty applicability is a warning only

test("a heuristic row with an empty 是否适用 warns but does not block", () => {
  const markdown = VALID_PLAN.replace(
    "| H-13 资源与容量 | 适用 |",
    "| H-13 资源与容量 |  |",
  );
  assert.notEqual(markdown, VALID_PLAN, "the fixture row must have been rewritten");
  const result = validate(markdown);
  assert.deepEqual(result.errors, []);
  assert.ok(
    result.warnings.some((item) => /H-13/.test(item) && /是否适用/.test(item)),
    `expected the H-13 applicability warning, got: ${JSON.stringify(result.warnings)}`,
  );
});

// ------------------------------------- 9. 不适用 + reason produces no warning

test("a heuristic row marked 不适用 with a reason produces no warning", () => {
  assert.deepEqual(validate(VALID_PLAN).warnings, [], "the baseline plan must be warning-free");
  const markdown = VALID_PLAN.replace(
    /^\| H-17 性能与成本 \| 适用 \| .*$/m,
    "| H-17 性能与成本 | 不适用 | 如果高频调用耗时如何？ | — | 不适用：本需求没有性能要求 |",
  );
  assert.match(markdown, /H-17 性能与成本 \| 不适用/);
  const result = validate(markdown);
  assert.deepEqual(result.errors, []);
  assert.ok(
    !result.warnings.some((item) => /H-17/.test(item)),
    `不适用 must not warn about H-17, got: ${JSON.stringify(result.warnings)}`,
  );
});

// ------------------------------------------------- 10. checklist TS-10…TS-13

test("the test checklist adds TS-10…TS-13 for methods, heuristics, matrix and exit criteria", () => {
  const items = CHECKLISTS.test;
  const expectations = [
    ["TS-10", /M-01/],
    ["TS-11", /H-01/],
    ["TS-12", /覆盖矩阵/],
    ["TS-13", /退出准则/],
  ];
  for (const [id, pattern] of expectations) {
    const item = items.find((entry) => entry.id === id);
    assert.ok(item, `${id} must be in the test checklist`);
    assert.match(item.item, pattern, `${id} must mention its subject`);
  }
  // The tester self-check list is what both test stages expose.
  const ids = checklistForStage("test_design", "standard").map((item) => item.id);
  for (const id of ["TS-10", "TS-11", "TS-12", "TS-13", "TS-14", "TS-15", "TS-16", "TS-17"]) {
    assert.ok(ids.includes(id), `test_design must expose ${id}`);
  }
  assert.deepEqual(checklistForStage("testing", "standard").map((item) => item.id), ids);
});

// ------------------------------------- 11. persona and both test briefs carry it

test("the tester persona and both test briefs state the thinking framework", () => {
  const persona = personaFor("req-tester");
  assert.match(persona, /## 用例思考框架（硬性）/);
  assert.match(persona, /22 类/);
  assert.match(persona, /过一遍/);

  for (const brief of [
    STAGE_BRIEFS.test_design,
    STAGE_BRIEFS.testing,
    STAGE_BRIEFS_SIMPLE.test_design,
  ]) {
    assert.match(brief, /## 用例思考框架（硬性）/);
    assert.match(brief, /22 类/);
    assert.match(brief, /过一遍/);
    assert.match(brief, /TS-01\.\.TS-25/);
  }
});

// --------------------------- 12. the coverage check rejects a checklist missing TS-11

test("the review checklist coverage check rejects a test plan checklist without TS-11", () => {
  // `test_design` has no review of its own; the TS list is enforced by the very function that
  // `reviewSubmit` uses for every stage's checklist (see src/service/review.ts).
  const required = checklistForStage("test_design", "standard");
  const complete = required.map((item) => ({
    id: item.id,
    result: "pass",
    evidence: "test-plan.md#§8.2 启发式",
  }));
  assert.ok(complete.some((item) => item.id === "TS-11"), "TS-11 must be a required item");
  assert.equal(normalizeChecklist(required, complete).length, required.length);

  assert.throws(
    () => normalizeChecklist(required, complete.filter((item) => item.id !== "TS-11")),
    /缺少检查项 TS-11/,
  );
});
