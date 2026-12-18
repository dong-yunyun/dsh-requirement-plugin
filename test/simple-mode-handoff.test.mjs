// Simple mode (mode=simple) merges clarification and both design stages into one `simple-design`.
// Everything downstream therefore has to resolve its design/registry source by execution mode, not
// by a hard-coded `clarification.md` / `design-p1.md` / `design-p2.md`:
//
// - `simple_review` must accept a re-submitted `simple-design` (findings are bound to its hash);
// - `code_review` must accept a re-submitted `dev-report`;
// - `code_review` / `test_code_review` material must deliver `design-simple.md`, not a missing
//   `design-p2.md`;
// - `test-plan` / `test-report` must take the REQ/TP/NFR registry from `simple-design`;
// - the generated traceability matrix must be filled from it as well.
//
// Standard mode must keep its exact old behaviour, so each case pins both directions.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { validateArtifact } from "../lib/validation.js";
import { TEMPLATES } from "../lib/constants.js";
import { buildToolchainFixture, testPlanCoverage, testPlanTraversal } from "./fixtures.mjs";

const SIMPLE_DESIGN = TEMPLATES["simple-design"];
const SIMPLE_MARKER = "简易设计唯一来源标记 SIMPLE-DESIGN-MARKER";
const STANDARD_MARKER = "二阶段设计来源标记 DESIGN-P2-MARKER";

const designer = { agent: "req-designer-p2", sessionID: "ses_handoff_designer" };
const developer = { agent: "req-developer", sessionID: "ses_handoff_dev" };
const codeReviewer = { agent: "req-code-reviewer", sessionID: "ses_handoff_reviewer" };

function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-simple-handoff-"));
}

/** A state accepted by `saveState`/`loadState`; individual tests move it to their stage. */
function stateFor(dir) {
  return {
    schemaVersion: 1,
    id: "REQ-20261203-001",
    title: "简易模式交接",
    description: "简易模式交接",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: path.join(dir, "project"),
    branch: "req/REQ-20261203-001",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: 0,
    stage: "simple_review",
    status: "active",
    blockedOn: null,
    scope: { frozen: false, baselineRequirementIds: [] },
    feasibility: { conditions: [], confirmedByReviewer: false },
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
  };
}

function persistenceDir(state) {
  return path.join(state.controlDir, ".requirements", state.id);
}

function writeFactSource(state, file, content) {
  const dir = persistenceDir(state);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, file), content, "utf8");
}

function save(state) {
  mkdirSync(persistenceDir(state), { recursive: true });
  saveState(state);
  return state;
}

const DEV_REPORT = `# 开发完成报告

## 1. 变更文件

- index.js

## 2. 构建与单测证据

| 证据ID | 命令 | 退出码 | 耗时 | 日志 |
|---|---|---|---|---|
| EV-001 | npm test | 0 | 12ms | logs/EV-001.log |

## 3. 功能自测

开发视角功能测试通过，证据见 EV-001。

## 4. 已知问题

无

## 5. 代码指纹

abc123

## 6. 提交/版本

HEAD

## 7. 架构与复用

### 7.1 模块与职责
- index.js 只承载减法函数，单文件 9 行，最大函数 subtract 4 行。

### 7.2 依赖方向
- 新增依赖：test/subtract.test.js → index.js（单向，无反向依赖）。

### 7.3 复用清单
- 复用 index.js:1 的既有模块导出方式，不新建平行实现。

### 7.4 新增公共逻辑
- 无新增公共逻辑（仅 1 处使用）。

### 7.5 重复实现检查
- grep -rn "subtract" index.js test ⇒ 实现仅 1 处（index.js:1）。

### 7.6 耦合风险与权衡
- 测试直接 import 产品模块，属预期测试耦合，为压缩范围接受。

${buildToolchainFixture("## 8. 构建与工具链")}
`;

const SIMPLE_PLAN = `# 测试计划

## 1. 独立设计

从简易设计的 REQ/FP→TP 出发独立设计正常与异常用例。

## 2. 测试范围

引用简易设计（简易模式没有 clarification/design-p1/design-p2）。

## 3. NFR 验证方案

| 指标 | 验证方法 | 工具/数据 | 通过标准 |
|---|---|---|---|
| 响应时间 | 计时 | 测试脚本 | 单次 <10ms |
| 输入校验 | 负面用例 | 测试脚本 | 非法输入被拒绝 |
| 模块边界 | 代码评审 | 设计文档 | 职责清晰 |
| 可注入依赖 | 单元测试 | 测试脚本 | 纯函数可测 |
| 失败恢复 | 异常用例 | 测试脚本 | 非法输入抛错且不破坏已有功能 |
| 插件边界 | 代码评审 | 设计文档 | 单函数职责清晰 |
| 阶段结果 | 运行输出检查 | 命令行 | 错误含函数名与类型 |
| 运行时版本 | 环境检查 | package.json | 支持当前 Node 22 |
| 错误提示 | 人工检查 | 测试脚本 | 错误说明期望类型 |

## 4. 测试用例

| ID | 对应TP/REQ | 类型 | 前置 | 步骤 | 预期 | 优先级 |
|---|---|---|---|---|---|---|
| TC-001 | TP-001 / REQ-001 | 功能 | 无 | 调用功能 | 返回结果 | P0 |
| TC-002 | TP-002 / REQ-001 | 异常 | 无 | 传递非法输入 | 抛出错误 | P0 |

## 5. 与 P2 用例差异

简易模式没有 P2 用例，本套与开发用例做差异说明。

${testPlanCoverage({
  entries: [
    ["REQ-001", "REQ / simple-design", "TC-001"],
    ["FP-001", "FP / simple-design", "TC-001"],
    ["TP-001", "TP / simple-design", "TC-001"],
    ["TP-002", "TP / simple-design", "TC-002"],
    ["MOD-001", "MOD / simple-design", "TC-001"],
    ["IF-001", "IF / simple-design", "TC-001"],
    ["FIELD-001", "FIELD / simple-design", "TC-001"],
  ],
  existence: [
    ["FP-001", "功能存在", "调用断言结果", "TC-001"],
    ["MOD-001", "文件存在且可加载", "文件存在性检查 + 导入断言", "TC-001"],
    ["IF-001", "接口存在", "调用断言结果", "TC-001"],
    ["FIELD-001", "字段存在", "断言返回值字段", "TC-001"],
  ],
  contract: [
    ["IF-001", "src/example.js", "函数返回值", "调用方", "TC-001"],
    ["FIELD-001", "src/example.js", "返回值", "调用方断言结果", "TC-001"],
  ],
})}${testPlanTraversal(["TC-001", "TC-002"])}`;

/** A standard-mode clarification with the eight NFR indicators of the shared fixture. */
const STANDARD_CLARIFICATION = `# 需求澄清：增加减法函数

## 1. 背景与目标

目标用户是调用方开发者，需要一个可复用的减法能力。

## 2. 功能需求

| ID | 功能描述 | 验收标准 | 优先级 |
|---|---|---|---|
| REQ-001 | 提供 subtract(a, b) 返回 a - b | 输入 5 和 3 返回 2；非数字抛 TypeError | P0 |

## 3. 范围内

- REQ-001

## 4. 范围外（明确不做）

- 不实现乘法、除法、取模等相邻算术能力。
- 不做批量操作、数组或矩阵运算。
- 不提供 GUI 或命令行交互界面。
- 不做导入导出、历史版本与结果持久化。
- 不做多用户权限、加密与外部 API 集成。
- 不做跨平台打包与旧版本数据迁移/回滚。

## 5. 假设与依赖

- 调用方传入数字。

## 6. 功能原型

### 6.1 入口与角色

调用方通过 Node 命令或代码导入使用。

### 6.2 操作步骤

1. 调用方执行命令。
2. 系统校验输入并计算差值。
3. 返回结果或抛出错误。

### 6.3 输入/输出示例

输入：node -e "subtract(5,3)"

输出：2

### 6.4 错误与边界示例

- 非数字输入抛出 TypeError。

## 7. 非功能指标

| 类别 | 指标 | 目标值 | 测量方法 | 适用性/理由 | 优先级 |
|---|---|---|---|---|---|
| 性能/容量 | 响应时间 | 单次 <10ms | 单元测试计时 | 适用：低延迟 | P1 |
| 可用性/可靠性 | 失败恢复 | 非法输入不破坏已有功能 | 异常用例 | 适用：稳定 | P1 |
| 安全 | 输入校验 | 非数字被拒绝 | 负面用例 | 适用：避免隐式转换 | P1 |
| 可维护性 | 插件边界 | 单函数职责清晰 | 代码评审 | 适用：便于扩展 | P1 |
| 可测试性 | 可注入依赖 | 纯函数可直接测试 | 测试设计评审 | 适用：单元测试 | P1 |
| 可观测性 | 阶段结果 | 错误包含函数名与参数类型 | 人工检查 | 适用：排障 | P1 |
| 兼容性 | 运行时版本 | 支持当前 Node | 环境检查 | 适用：运行环境约束 | P2 |
| 易用性/可访问性 | 错误提示 | 错误信息说明期望类型 | 人工检查 | 适用：调用方体验 | P2 |

## 9. 范围框定：候选能力清单

| 候选能力 | 判定（做/不做/下期） | 理由 | 关联（REQ-xxx / ANG-xx / 无） |
|---|---|---|---|
| 导入导出 | 不做 | 本期只做单次计算，不引入文件与批量数据通道 | 无 |
| 批量操作 | 不做 | 单次调用即可，无需批量 | 无 |
| 权限/多用户 | 不做 | 调用方为单用户开发者，无权限模型 | 无 |
| 加密 | 不做 | 仅处理入参数字，无敏感数据落盘 | 无 |
| GUI | 不做 | 以函数/命令方式使用，不做界面 | 无 |
| 外部 API 集成 | 不做 | 无外部系统与第三方对接需求 | 无 |
| 跨平台 | 下期 | 本期随现有运行时发布，跨平台打包下期评估 | 无 |
| 迁移/回滚 | 下期 | 新增能力无旧数据，迁移与回滚下期评估 | 无 |

### 9.1 按角度的不做项（ANG-01～ANG-14）

| 角度 | 明确不做（多条用分号） | 理由 / 不做的替代或影响 |
|---|---|---|
| ANG-01 背景与业务目标 | 不做批量处理与历史数据回放 | 本期只保证单次计算的主路径 |
| ANG-02 用户与干系人 | 不做多用户协作与权限管理 | 调用方为单用户开发者 |
| ANG-03 功能需求与验收 | 不做本需求验收标准以外的增强项 | 避免范围蔓延 |
| ANG-04 主流程与状态 | 不做跨角色审批与状态回退 | 无持久状态，失败重跑即可 |
| ANG-05 异常与边界 | 不做自动重试与故障降级 | 纯函数失败即抛错，由调用方处理 |
| ANG-06 数据 | 不做导入导出、批量操作与历史版本 | 仅处理入参，不落盘 |
| ANG-07 集成与外部依赖 | 不接外部 API 与第三方系统 | 无集成需求 |
| ANG-08 范围与非目标 | 不做本需求以外的相邻能力 | 见 §4 范围外 |
| ANG-09 非功能指标 | 不承诺高并发与大规模容量指标 | 单次本地调用 |
| ANG-10 环境与部署 | 不支持容器化与跨平台安装器 | 随现有运行时发布 |
| ANG-11 兼容与迁移 | 不做旧版本数据迁移与兼容层 | 新增能力，无旧数据 |
| ANG-12 验收与上线 | 不做灰度发布、监控告警与自动回滚 | 单次发布，失败可重跑 |
| ANG-13 约束 | 不申请合规认证与额外预算 | 无外部合规要求 |
| ANG-14 术语与歧义 | 不引入新术语与对外改名 | 沿用既有函数命名 |

## 10. 范围冻结声明

本澄清件经需求提出人确认后冻结。
`;

/** Only the registry tables matter here; the rest of standard mode is pinned elsewhere. */
const STANDARD_P1 = `# 第一阶段需求设计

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

const STANDARD_P2 = `# 第二阶段需求设计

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

const STANDARD_PLAN = `# 测试计划

## 1. 独立设计

从标准澄清件与一阶段设计独立设计。

## 2. 测试范围

引用澄清件、一阶段设计和二阶段设计。

## 3. NFR 验证方案

| 指标 | 验证方法 | 工具/数据 | 通过标准 |
|---|---|---|---|
| 响应时间 | 计时 | 脚本 | 单次 <10ms |
| 失败恢复 | 异常用例 | 脚本 | 不破坏已有功能 |
| 输入校验 | 负面用例 | 脚本 | 非数字被拒绝 |
| 插件边界 | 代码评审 | 文档 | 职责清晰 |
| 可注入依赖 | 单元测试 | 脚本 | 纯函数可测 |
| 阶段结果 | 运行输出 | 命令行 | 错误含函数名与类型 |
| 运行时版本 | 环境检查 | package.json | 支持当前 Node |
| 错误提示 | 人工检查 | 脚本 | 说明期望类型 |

## 4. 测试用例

| ID | 对应TP/REQ | 类型 | 前置 | 步骤 | 预期 | 优先级 |
|---|---|---|---|---|---|---|
| TC-001 | TP-001 / REQ-001 | 功能 | 输入数字 | subtract(5,3) | 2 | P0 |
| TC-002 | TP-002 / REQ-001 | 异常 | 输入非数字 | subtract("a",1) | TypeError | P0 |

## 5. 与 P2 用例差异

补充边界用例。

${testPlanCoverage({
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
    ["FP-001", "功能存在", "调用断言结果", "TC-001"],
    ["MOD-001", "文件存在且可加载", "文件存在性检查 + 导入断言", "TC-001"],
    ["IF-001", "接口存在", "调用断言结果", "TC-001"],
    ["FIELD-001", "字段存在", "断言返回值字段", "TC-001"],
  ],
  contract: [
    ["IF-001", "index.js", "函数返回值", "调用方", "TC-001"],
    ["FIELD-001", "index.js", "返回值", "调用方断言结果", "TC-001"],
  ],
})}${testPlanTraversal(["TC-001", "TC-002"])}`;

// ----------------------------------------------------------------------------------- handoff

test("simple_review lets the designer re-submit the merged design", async () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "simple_review" });

  const first = await service.artifactAction(dir, designer, {
    requirementId: state.id,
    kind: "simple-design",
    content: SIMPLE_DESIGN,
  });
  assert.match(first, /已提交 simple-design/);
  assert.equal(loadState(dir, state.id).artifacts["simple-design"].version, 1);

  // A second version changes the artifact hash the review findings are bound to.
  const second = await service.artifactAction(dir, designer, {
    requirementId: state.id,
    kind: "simple-design",
    content: `${SIMPLE_DESIGN}\n<!-- v2 -->\n`,
  });
  assert.match(second, /版本：2/);
  assert.equal(loadState(dir, state.id).artifacts["simple-design"].version, 2);

  // Unrelated kinds are still rejected at this stage.
  await assert.rejects(
    () =>
      service.artifactAction(dir, designer, {
        requirementId: state.id,
        kind: "dev-report",
        content: DEV_REPORT,
      }),
    /只允许提交：simple-design/,
  );
});

test("code_review lets the developer re-submit the development report", async () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "code_review" });
  writeFactSource(state, "design-simple.md", SIMPLE_DESIGN);

  const text = await service.artifactAction(dir, developer, {
    requirementId: state.id,
    kind: "dev-report",
    content: DEV_REPORT,
  });
  assert.match(text, /已提交 dev-report/);
  assert.equal(loadState(dir, state.id).artifacts["dev-report"].version, 1);
});

// ------------------------------------------------------------------------------- review input

test("code_review material uses the merged design in simple mode and design-p2 in standard mode", () => {
  const simpleDir = makeDir();
  const simpleState = save({ ...stateFor(simpleDir), mode: "simple", stage: "code_review" });
  writeFactSource(simpleState, "design-simple.md", `${SIMPLE_DESIGN}\n${SIMPLE_MARKER}\n`);
  writeFactSource(simpleState, "design-p2.md", `${STANDARD_MARKER}\n`);
  writeFactSource(simpleState, "dev-report.md", DEV_REPORT);

  const simpleMaterial = service.buildReviewMaterial(simpleState, "code_review", "req-code-reviewer");
  assert.match(simpleMaterial.text, /简易设计（实现依据）（design-simple\.md）/);
  assert.ok(simpleMaterial.text.includes(SIMPLE_MARKER), "the merged design body is delivered");
  assert.ok(!simpleMaterial.text.includes(STANDARD_MARKER), "design-p2 must not leak into simple mode");
  assert.match(simpleMaterial.sources.join(" "), /design-simple\.md/);

  const standardDir = makeDir();
  const standardState = save({ ...stateFor(standardDir), stage: "code_review" });
  writeFactSource(standardState, "design-simple.md", `${SIMPLE_MARKER}\n`);
  writeFactSource(standardState, "design-p2.md", `${STANDARD_MARKER}\n`);
  writeFactSource(standardState, "dev-report.md", DEV_REPORT);

  const standardMaterial = service.buildReviewMaterial(standardState, "code_review", "req-code-reviewer");
  assert.match(standardMaterial.text, /二阶段设计（实现依据）（design-p2\.md）/);
  assert.ok(standardMaterial.text.includes(STANDARD_MARKER));
  assert.ok(!standardMaterial.text.includes(SIMPLE_MARKER), "a standard review keeps design-p2 only");
});

test("test_code_review material also resolves the design source by execution mode", () => {
  const dir = makeDir();
  const simpleState = save({ ...stateFor(dir), mode: "simple", stage: "test_code_review" });
  writeFactSource(simpleState, "requirement.md", "# 原始需求\n\n简易模式交接。\n");
  writeFactSource(simpleState, "qa.md", "# 澄清问答\n\n无。\n");
  writeFactSource(simpleState, "design-simple.md", `${SIMPLE_DESIGN}\n${SIMPLE_MARKER}\n`);
  writeFactSource(simpleState, "test-plan.md", SIMPLE_PLAN);

  const material = service.buildReviewMaterial(simpleState, "test_code_review", "req-code-reviewer");
  assert.match(material.text, /简易设计（DTC 依据）（design-simple\.md）/);
  assert.ok(material.text.includes(SIMPLE_MARKER));
  assert.ok(!material.text.includes("（该来源不存在"), "no designated source may be missing");
});

// ------------------------------------------------------------------------------- test registry

test("a simple-mode test plan is validated against the merged design registry", () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "test_design" });
  writeFactSource(state, "design-simple.md", SIMPLE_DESIGN);

  assert.deepEqual(validateArtifact("test-plan", SIMPLE_PLAN, state).errors, []);

  // The validation rules are not relaxed: an unknown TP still fails.
  const unknown = SIMPLE_PLAN.replace("TP-002 / REQ-001", "TP-009 / REQ-001");
  assert.ok(
    validateArtifact("test-plan", unknown, state).errors.some((item) =>
      item.includes("引用了不存在的测试点 TP-009"),
    ),
  );

  // And a case table with no TP/REQ reference is still rejected.
  const unrelated = SIMPLE_PLAN.replace("TP-001 / REQ-001", "（见描述）").replace(
    "TP-002 / REQ-001",
    "（见描述）",
  );
  assert.ok(
    validateArtifact("test-plan", unrelated, state).errors.some((item) =>
      item.includes("未关联 TP 或 REQ"),
    ),
  );
});

test("a standard-mode test plan keeps using clarification + design-p1", () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), stage: "test_design" });
  writeFactSource(state, "clarification.md", STANDARD_CLARIFICATION);
  writeFactSource(state, "design-p1.md", STANDARD_P1);
  writeFactSource(state, "design-p2.md", STANDARD_P2);
  // A stray merged design must not become the registry while the standard sources exist.
  writeFactSource(state, "design-simple.md", `${SIMPLE_DESIGN.replace("TP-002：非法输入", "TP-009：非法输入")}`);

  assert.deepEqual(validateArtifact("test-plan", STANDARD_PLAN, state).errors, []);
  const stray = STANDARD_PLAN.replace("TP-002 / REQ-001", "TP-009 / REQ-001");
  assert.ok(
    validateArtifact("test-plan", stray, state).errors.some((item) =>
      item.includes("引用了不存在的测试点 TP-009"),
    ),
    "the merged design must not feed the standard registry",
  );
});

test("a simple-mode test report is checked against the merged design's test cases", () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "testing" });
  writeFactSource(state, "design-simple.md", SIMPLE_DESIGN);
  writeFactSource(state, "test-plan.md", SIMPLE_PLAN);

  const report = `# 测试报告

## 1. 执行摘要

执行简易模式用例。

## 2. 用例结果

| TC | 结果 | 证据 | 备注 |
|---|---|---|---|
| TC-001 | 通过 | EV-001 | |

## 3. 缺陷

无

## 4. NFR 验证结果

| 指标 | 结果 | 证据 | 备注 |
|---|---|---|---|
| 响应时间 | 通过 | EV-001 | 远小于 10ms |
| 输入校验 | 通过 | EV-001 | 非法输入被拒绝 |
| 模块边界 | 通过 | EV-001 | 职责清晰 |
| 可注入依赖 | 通过 | EV-001 | 纯函数 |

## 5. 最终结论

PASS

## 6. 代码指纹

abc123

## 7. 计划 vs 实际执行

| TC | 计划 | 实际结果 | 证据ID | 升级ID |
|---|---|---|---|---|
| TC-001 | 通过 | 通过 | EV-001 | — |

## 8. 未覆盖/未自动化条目

无。
`;

  const result = validateArtifact("test-report", report, state);
  assert.ok(
    result.errors.some((item) => item.includes("缺少用例 TC-002 的结果")),
    "the test-plan registry from simple-design must reach the report check",
  );
});

test("the traceability matrix is filled from the merged design in simple mode", () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "test_design" });
  writeFactSource(state, "design-simple.md", SIMPLE_DESIGN);
  writeFactSource(state, "test-plan.md", SIMPLE_PLAN);

  const matrix = service.traceabilityMarkdown(state);
  assert.match(matrix, /\| REQ-001 \| FP-001 \| TP-001 \| TC-001 \|/);
  assert.match(matrix, /- REQ：1 \/ FP：1 \/ TP：2 \/ NFR：8/);
  // Standard-mode-only tables are marked not applicable instead of reporting every design point as a gap.
  assert.match(matrix, /简易模式不产出 MOD\/WB/);
  assert.match(matrix, /简易模式不产出开发视角 DTC/);
  assert.match(matrix, /\| 响应时间 \| 有 \| 有 \| 有 \| 闭合 \|/);
});
