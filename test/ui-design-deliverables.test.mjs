// TODO #2: UI/GUI requirements must deliver a low-fidelity diagram + element list (clarification),
// a wireframe/layout diagram + state matrix (design-p1) and an element mapping + delivery file list
// (design-p2 / simple-design), all enforced by the validators and wired into the design registry so
// every UI element needs a test-plan entry.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  CHECKLISTS,
  STAGE_BRIEFS,
  STAGE_BRIEFS_SIMPLE,
  TEMPLATES,
  checklistForStage,
} from "../lib/constants.js";
import { validateClarification, validateSimpleDesign, validateTestPlan } from "../lib/validation.js";
import { canAdvance } from "../lib/gates.js";
import { buildDesignRegistry } from "../lib/design-registry.js";
import {
  clarificationUiElementIds,
  isUiRequirement,
} from "../lib/ui-design.js";
import { checkUiP1, checkUiP2 } from "../lib/ui-validation.js";
import { personaFor } from "../roles.js";
import { clarificationMd, testPlanCoverage, testPlanTraversal } from "./fixtures.mjs";
import { developmentState, writeFact } from "./gate-fixtures.mjs";

const UI_SIMPLE_DESIGN = TEMPLATES["simple-design"]
  .replace("界面类需求：否", "界面类需求：是")
  .replaceAll("src/example.js", "src/ui.js");

const UI_CLARIFICATION_SECTION = `
## 12. 界面示意图与界面元素清单（界面类需求时必填）

### 12.1 低保真界面示意图

~~~mermaid
flowchart LR
  A[入口页] --> B[结果区]
~~~

### 12.2 界面元素清单

| 元素ID | 区域 | 必需元素 | 状态 | 操作路径 | 目标视口 |
|---|---|---|---|---|---|
| UI-001 | 结果区 | 结果列表 | 默认/有结果 | 打开→查询→查看 | 1280x800 |
`;

function uiClarification() {
  return clarificationMd
    .replace("## 1. 背景与目标", "## 1. 背景与目标\n\n界面类需求：是")
    .concat(UI_CLARIFICATION_SECTION);
}

function uiGoalErrors(result, needle) {
  assert.ok(
    result.errors.some((item) => item.includes(needle)),
    `expected error containing ${needle}, got: ${result.errors.join(" | ")}`,
  );
}

// ------------------------------------------------------------------ deterministic UI detection

test("UI requirement detection: explicit declaration wins, functional keywords fall back, scope-out text is ignored", () => {
  assert.equal(isUiRequirement("## 1. 背景与目标\n\n界面类需求：是\n\n## 2. 功能需求\n\n纯函数。"), true);
  assert.equal(
    isUiRequirement("## 1. 背景与目标\n\n界面类需求：否\n\n## 2. 功能需求\n\n| ID | 功能描述 | 验收标准 | 优先级 |\n|---|---|---|---|\n| REQ-001 | 前端页面 | 可判定 | P0 |"),
    false,
    "an explicit 否 declaration wins",
  );
  assert.equal(
    isUiRequirement("## 2. 功能需求\n\n| ID | 功能描述 | 验收标准 | 优先级 |\n|---|---|---|---|\n| REQ-001 | 浏览器页面展示 | 可判定 | P0 |"),
    true,
    "UI keyword in the functional chapter turns the requirement into a UI requirement",
  );
  assert.equal(
    isUiRequirement(
      "## 2. 功能需求\n\n| ID | 功能描述 | 验收标准 | 优先级 |\n|---|---|---|---|\n| REQ-001 | 提供减法 | 可判定 | P0 |\n\n## 4. 范围外（明确不做）\n\n- 不提供 GUI 或命令行交互界面。\n- 不做页面与浏览器展示。",
    ),
    false,
    "out-of-scope '不做 GUI/界面/页面' text must not misclassify a non-UI requirement",
  );
  assert.equal(isUiRequirement("## 2. 功能需求\n\n| ID | 功能描述 | 验收标准 | 优先级 |\n|---|---|---|---|\n| REQ-001 | 展示结果区（UI-001） | 可判定 | P0 |"), true);
});

test("templates, checklists, briefs and personas declare the UI deliverables and the new checklist IDs", () => {
  assert.equal(isUiRequirement(TEMPLATES.clarification), false, "the clarification template declares 否");
  assert.equal(isUiRequirement(TEMPLATES["simple-design"]), false, "the simple-design template declares 否");
  assert.ok(TEMPLATES.clarification.includes("界面类需求：否"));
  assert.ok(TEMPLATES.clarification.includes("## 12. 界面示意图与界面元素清单"));
  assert.ok(TEMPLATES["design-p1"].includes("## 11. 界面线框、布局与状态矩阵"));
  assert.ok(TEMPLATES["design-p2"].includes("## 3.2 界面元素映射表"));
  assert.ok(TEMPLATES["design-p2"].includes("## 3.3 交付文件清单"));
  assert.ok(TEMPLATES["simple-design"].includes("界面类需求：否"));
  assert.ok(TEMPLATES["simple-design"].includes("## 9. 界面示意与元素清单"));
  assert.ok(TEMPLATES["simple-design"].includes("## 10. 界面布局与状态矩阵"));
  assert.ok(TEMPLATES["simple-design"].includes("## 11. 界面元素映射与交付文件清单"));

  for (const [key, id] of [
    ["clarification", "CL-15"],
    ["design-p1", "P1-12"],
    ["design-p2", "P2-12"],
    ["simple-design", "SM-12"],
  ]) {
    const item = CHECKLISTS[key].find((entry) => entry.id === id);
    assert.ok(item, `${key} must include ${id}`);
  }
  assert.ok(checklistForStage("clarification_review", "standard").some((entry) => entry.id === "CL-15"));
  assert.ok(checklistForStage("design_p1_review", "standard").some((entry) => entry.id === "P1-12"));
  assert.ok(checklistForStage("design_p2_review", "standard").some((entry) => entry.id === "P2-12"));
  assert.ok(checklistForStage("simple_review", "simple").some((entry) => entry.id === "SM-12"));

  assert.match(STAGE_BRIEFS.clarification_review, /CL-01\.\.CL-18/);
  assert.match(STAGE_BRIEFS.design_p1, /P1-12/);
  assert.match(STAGE_BRIEFS.design_p2, /P2-12/);
  assert.match(STAGE_BRIEFS_SIMPLE.development, /smoke/);
  assert.match(personaFor("req-clarifier"), /CL-15/);
  assert.match(personaFor("req-designer-p1"), /P1-12/);
  assert.match(personaFor("req-designer-p2"), /P2-12/);
  assert.match(personaFor("req-quality-reviewer"), /SM-12/);
});

// ------------------------------------------------------ clarification / simple-design chapters

test("a UI clarification with diagram and element list passes; missing diagram or element list fails", () => {
  const valid = validateClarification(uiClarification());
  assert.deepEqual(valid.errors, [], `expected a valid UI clarification, got: ${valid.errors.join(" | ")}`);
  const ids = clarificationUiElementIds(uiClarification());
  assert.deepEqual(ids, ["UI-001"]);

  const noDiagram = uiClarification().replace(/### 12\.1[\s\S]*?### 12\.2/, "### 12.1 低保真界面示意图\n\n（无图）\n\n### 12.2");
  const missingDiagram = validateClarification(noDiagram);
  uiGoalErrors(missingDiagram, "缺少低保真界面示意图");

  const noElements = uiClarification().replace(/\| 元素ID \|[\s\S]*$/, "");
  const missingElements = validateClarification(noElements);
  uiGoalErrors(missingElements, "缺少界面元素清单表格");

  const badViewport = uiClarification().replace("| 1280x800 |", "| 桌面端 |");
  uiGoalErrors(validateClarification(badViewport), "目标视口");

  const nonUi = validateClarification(clarificationMd);
  assert.deepEqual(nonUi.errors, [], "non-UI clarification is not affected");
});

test("a complete UI simple design validates; each missing UI chapter is an error", () => {
  const valid = validateSimpleDesign(UI_SIMPLE_DESIGN);
  assert.deepEqual(valid.errors, [], `expected valid UI simple design, got: ${valid.errors.join(" | ")}`);

  const removeBlock = (markdown, startPattern, endPattern) => {
    const start = markdown.search(startPattern);
    assert.ok(start >= 0, `fixture must contain ${startPattern}`);
    const rest = markdown.slice(start);
    const endMatch = endPattern ? endPattern.exec(rest) : null;
    const end = endMatch ? start + endMatch.index : markdown.length;
    return markdown.slice(0, start) + markdown.slice(end);
  };

  const noDiagram = validateSimpleDesign(
    UI_SIMPLE_DESIGN.replace(/~~~mermaid[\s\S]*?~~~/g, "（无图）"),
  );
  uiGoalErrors(noDiagram, "缺少低保真界面示意图");

  const noElements = validateSimpleDesign(
    UI_SIMPLE_DESIGN.replace(
      /\| 元素ID \| 区域 \| 必需元素 \| 状态 \| 操作路径 \| 目标视口 \|\n\|---\|---\|---\|---\|---\|---\|\n\| UI-001[^\n]*\n/,
      "",
    ),
  );
  uiGoalErrors(noElements, "缺少界面元素清单表格");

  const noLayoutDiagram = validateSimpleDesign(
    UI_SIMPLE_DESIGN.replace(/~~~text[\s\S]*?~~~/g, "（无图）"),
  );
  uiGoalErrors(noLayoutDiagram, "缺少详细线框图");

  const noStateMatrix = validateSimpleDesign(
    removeBlock(UI_SIMPLE_DESIGN, /## 10\. 界面布局与状态矩阵/, /## 11\./),
  );
  uiGoalErrors(noStateMatrix, "缺少详细线框图/布局图与交互流程状态矩阵章节");

  const noMapping = validateSimpleDesign(
    UI_SIMPLE_DESIGN.replace(
      /\| 元素ID \| 区域\/元素 \| DOM选择器\/CSS \| 文件 \| 接口字段\/帧字段 \| 状态 \| 关键操作 \| 反例 \|\n\|---\|---\|---\|---\|---\|---\|---\|---\|\n\| UI-001[^\n]*\n/,
      "",
    ),
  );
  uiGoalErrors(noMapping, "缺少界面元素映射表");

  const noFileList = validateSimpleDesign(
    UI_SIMPLE_DESIGN.replace(
      /\| 文件路径 \| 职责 \| 对应元素\/区域 \|\n\|---\|---\|---\|\n\| src\/ui\.js[^\n]*\n/,
      "",
    ),
  );
  uiGoalErrors(noFileList, "缺少交付文件清单");

  const unmapped = validateSimpleDesign(
    UI_SIMPLE_DESIGN.replace("| UI-001 | 主区域 | 标题与结果区", "| UI-009 | 主区域 | 标题与结果区"),
  );
  uiGoalErrors(unmapped, "缺少界面元素清单中的元素");
  assert.equal(
    validateSimpleDesign(TEMPLATES["simple-design"]).errors.length,
    0,
    "the non-UI template (界面类需求：否) is unaffected",
  );
});

// --------------------------------------------------------------- standard-mode chapter shapes

const UI_P1_SECTION = `
## 11. 界面线框、布局与状态矩阵（界面类需求时必填）

### 11.1 详细线框图/布局图

~~~text
+----------------------------+
| 顶栏 (sticky, 48px)        |
+----------------------------+
| 主区域 (min 1280x800)      |
|  [结果区] [操作按钮]       |
+----------------------------+
~~~

- 区域位置与层级：顶栏在上、结果区在主区域。
- 固定尺寸或栅格：顶栏 48px，12 列栅格。
- 最小视口：1280x800。
- 滚动策略：主区域纵向滚动。
- 颜色/字体规范：主色 #2563eb，14px sans-serif。
- 状态样式：默认/禁用/加载/错误。

### 11.2 交互流程与状态矩阵

| 状态 | 触发 | 界面表现 | 操作 | 下一状态 |
|---|---|---|---|---|
| 默认 | 页面加载 | 显示结果区与操作按钮 | 点击查询 | 结果 |
`;

const UI_P2_SECTION = `
## 3.2 界面元素映射表（界面类需求时必填）

| 元素ID | 区域/元素 | DOM选择器/CSS | 文件 | 接口字段/帧字段 | 状态 |
|---|---|---|---|---|---|
| UI-001 | 结果区/列表 | #result / .result | src/ui.js | FIELD-001 | 默认/有结果 |

## 3.3 交付文件清单（界面类需求时必填）

| 文件路径 | 职责 | 对应元素/区域 |
|---|---|---|
| src/ui.js | 渲染结果区 | UI-001 |
`;

test("standard design-p1 requires a layout diagram and a state matrix; design-p2 requires mapping and delivery files", () => {
  const clarification = uiClarification();

  const p1Out = { errors: [], warnings: [] };
  checkUiP1(UI_P1_SECTION, clarification, p1Out);
  assert.deepEqual(p1Out.errors, [], `valid P1 UI section: ${p1Out.errors.join(" | ")}`);

  const noDiagram = { errors: [], warnings: [] };
  checkUiP1(UI_P1_SECTION.replace(/~~~text[\s\S]*?~~~/g, "（无图）"), clarification, noDiagram);
  uiGoalErrors(noDiagram, "缺少详细线框图");

  const noStateMatrix = { errors: [], warnings: [] };
  checkUiP1(UI_P1_SECTION.replace(/\| 状态 \| 触发 \|[\s\S]*$/, ""), clarification, noStateMatrix);
  uiGoalErrors(noStateMatrix, "缺少交互流程与状态矩阵");

  const p2Out = { errors: [], warnings: [] };
  checkUiP2(UI_P2_SECTION, clarification, p2Out);
  assert.deepEqual(p2Out.errors, [], `valid P2 UI section: ${p2Out.errors.join(" | ")}`);

  const noMapping = { errors: [], warnings: [] };
  checkUiP2(
    UI_P2_SECTION.replace(
      /\| 元素ID \| 区域\/元素 \| DOM选择器\/CSS \| 文件 \| 接口字段\/帧字段 \| 状态 \|\n\|---\|---\|---\|---\|---\|---\|\n\| UI-001[^\n]*\n/,
      "",
    ),
    clarification,
    noMapping,
  );
  uiGoalErrors(noMapping, "缺少界面元素映射表");

  const noFileList = { errors: [], warnings: [] };
  checkUiP2(
    UI_P2_SECTION.replace(
      /\| 文件路径 \| 职责 \| 对应元素\/区域 \|\n\|---\|---\|---\|\n\| src\/ui\.js[^\n]*\n/,
      "",
    ),
    clarification,
    noFileList,
  );
  uiGoalErrors(noFileList, "缺少交付文件清单");

  // Non-UI clarification never triggers the UI chapter requirements.
  const nonUiOut = { errors: [], warnings: [] };
  checkUiP1("## 1. 什么都没有", clarificationMd, nonUiOut);
  checkUiP2("## 1. 什么都没有", clarificationMd, nonUiOut);
  assert.deepEqual(nonUiOut.errors, []);
});

// ------------------------------------------- registry + test-plan coverage gate (simple mode)

test("UI elements from the mapping table enter the design registry and need test-plan coverage", () => {
  const simpleState = developmentState({
    mode: "simple",
    simpleDesign: UI_SIMPLE_DESIGN,
    featureFiles: {
      "src/ui.js": "export function render() {}\n",
      "public/index.html": "<link rel=\"stylesheet\" href=\"/style.css\"><div id=\"result\"></div>\n",
      "public/style.css": "body { margin: 0; }\n",
    },
  }).state;

  // Registry entries include the UI element declared by the mapping table.
  const registry = buildDesignRegistry({ mode: "simple", simpleDesignMarkdown: UI_SIMPLE_DESIGN });
  assert.deepEqual(registry.errors, [], registry.errors.join(" | "));
  assert.ok(registry.entries.some((entry) => entry.id === "UI-001" && entry.kind === "UI"));
  assert.ok(registry.files.some((entry) => entry.path === "src/ui.js"));

  const plan = `# 测试计划（界面类）

## 1. 独立设计

从界面元素与设计条目独立设计，覆盖 UI-001 的页面加载、操作与状态切换。

## 2. 测试范围

引用简易设计与界面元素清单。

## 3. NFR 验证方案

| 指标 | 验证方法 | 工具/数据 | 通过标准 |
|---|---|---|---|
| 响应时间 | 计时 | 测试脚本 | 单次 < 1s |
| 输入校验 | 负面用例 | 测试脚本 | 非法输入被拒绝 |
| 模块边界 | 代码评审 | 设计文档 | 职责清晰 |
| 可注入依赖 | 单元测试 | 测试脚本 | 可直接测试 |
| 失败恢复 | 异常用例 | 测试脚本 | 非法输入抛错且不破坏已有功能 |
| 插件边界 | 代码评审 | 设计文档 | 单函数职责清晰 |
| 阶段结果 | 运行输出检查 | 命令行 | 错误含函数名与类型 |
| 运行时版本 | 环境检查 | package.json | 支持当前 Node 22 |
| 错误提示 | 人工检查 | 测试脚本 | 错误说明期望类型 |

## 4. 测试用例

| ID | 对应TP/REQ | 类型 | 前置 | 步骤 | 预期 | 优先级 |
|---|---|---|---|---|---|---|
| TC-001 | TP-001 / REQ-001 | 功能 | 无 | 打开页面并点击查询 | UI-001 结果区渲染 | P0 |
| TC-002 | TP-002 / REQ-001 | 异常 | 无 | 非法输入 | 页面显示错误 | P0 |

## 5. 与开发视角用例差异

测试补页面渲染与交互断言。

${testPlanCoverage({
  entries: [
    ["REQ-001", "REQ / simple-design", "TC-001"],
    ["FP-001", "FP / simple-design", "TC-001"],
    ["TP-001", "TP / simple-design", "TC-001"],
    ["TP-002", "TP / simple-design", "TC-002"],
    ["MOD-001", "MOD / simple-design", "TC-001"],
    ["IF-001", "IF / simple-design", "TC-001"],
    ["FIELD-001", "FIELD / simple-design", "TC-001"],
    ["UI-001", "UI / simple-design", "TC-001"],
  ],
  existence: [
    ["FP-001", "功能存在", "断言", "TC-001"],
    ["MOD-001", "src/ui.js 存在且可加载", "文件存在性 + 导入", "TC-001"],
    ["IF-001", "接口可调用", "调用断言", "TC-001"],
    ["FIELD-001", "字段存在", "断言字段", "TC-001"],
    ["UI-001", "结果区可见可点击", "渲染断言并触发点击", "TC-001"],
  ],
  contract: [
    ["IF-001", "src/ui.js", "函数返回值", "调用方", "TC-001"],
    ["FIELD-001", "src/ui.js", "返回值", "调用方断言", "TC-001"],
    ["UI-001", "src/ui.js 状态", "DOM 结果区", "浏览器渲染与点击", "TC-001"],
  ],
})}${testPlanTraversal(["TC-001", "TC-002"])}`;

  assert.deepEqual(
    validateTestPlan(plan, "", "", "", UI_SIMPLE_DESIGN, "simple", simpleState).errors,
    [],
  );

  // Remove the UI-001 row from the coverage matrix: test_design gate blocks naming UI-001.
  const withoutUiRow = plan.replace("| UI-001 | UI / simple-design | TC-001 | EV-001 断言覆盖 UI-001 |\n", "");
  const planState = developmentState({
    mode: "simple",
    simpleDesign: UI_SIMPLE_DESIGN,
    featureFiles: {
      "src/ui.js": "export function render() {}\n",
      "public/index.html": "<link rel=\"stylesheet\" href=\"/style.css\"><div id=\"result\"></div>\n",
      "public/style.css": "body { margin: 0; }\n",
    },
    overrides: { stage: "test_design" },
  }).state;
  const factDir = path.join(planState.controlDir, ".requirements", planState.id);
  mkdirSync(path.join(planState.codeDir, "src"), { recursive: true });
  writeFileSync(path.join(planState.codeDir, "src", "ui.js"), "export function render() {}\n", "utf8");
  writeFact(planState, "test-plan.md", withoutUiRow);
  planState.artifacts["test-plan"] = {
    kind: "test-plan",
    path: path.join(factDir, "test-plan.md"),
    sha256: "0",
    submittedAt: new Date().toISOString(),
    submittedBy: "req-tester",
    version: 1,
  };
  const blocked = canAdvance(planState);
  assert.equal(blocked.ok, false);
  assert.ok(
    blocked.blockers.some((item) => item.includes("设计条目覆盖矩阵缺少设计条目") && item.includes("UI-001")),
    `expected UI-001 coverage blocker, got: ${blocked.blockers.join(" | ")}`,
  );

  writeFact(planState, "test-plan.md", plan);
  const passed = canAdvance(planState);
  assert.equal(passed.ok, true, `expected test_design gate to pass, got: ${passed.blockers.join(" | ")}`);
});
