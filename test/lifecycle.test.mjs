import test from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import * as service from "../lib/service/index.js";
import { loadState, listStates, readEvents, saveState } from "../lib/store.js";
import { canAdvance } from "../lib/gates.js";

// The fixture runs its own build/test commands; make sure the interpreter that started this test is
// reachable by name, because the plugin executes the configured command through a shell.
process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;

/**
 * Read every page of the plugin-delivered review material, as the real reviewer Agents must.
 * The gates reject a review submission from a reviewer that has not read the complete delivery.
 */
async function readAllInput(project, actor, requirementId) {
  let part = 0
  for (;;) {
    const page = await service.reviewInput(project, actor, { requirementId, part })
    const match = /第 (\d+)\/(\d+) 页/.exec(page)
    if (!match) throw new Error("评审材料缺少分页头：" + page.slice(0, 120))
    if (Number(match[1]) >= Number(match[2])) return page
    part += 1
    if (part > 64) throw new Error("评审材料分页异常")
  }
}

/** Commands the fixture configures instead of the auto-detected npm scripts. */
const BASELINE_COMMANDS = {
  build: "node --check index.js",
  unit: "node --test test/base.test.js",
  functional: "node --test test/base.test.js",
};
const FIXTURE_COMMANDS = {
  build: "node --check index.js",
  unit: "node --test test/base.test.js test/subtract.test.js",
  functional: "node --test test/subtract.test.js",
  nfr: "node --test test/subtract.test.js",
};

function reviewChecklist(stage) {
  return checklistForStage(stage, stage === "simple_review" ? "simple" : "standard").map((item) => ({
    id: item.id,
    result: "pass",
    evidence: "clarification.md#功能需求",
  }));
}

const lead = { agent: "req-lead", sessionID: "ses_test_lead" };
const clarifier = { agent: "req-clarifier", sessionID: "ses_test_clarifier" };
const quality = { agent: "req-quality-reviewer", sessionID: "ses_test_quality" };
const p1designer = { agent: "req-designer-p1", sessionID: "ses_test_p1d" };
const p1reviewer = { agent: "req-reviewer-p1", sessionID: "ses_test_p1r" };
const p2designer = { agent: "req-designer-p2", sessionID: "ses_test_p2d" };
const p2reviewer = { agent: "req-reviewer-p2", sessionID: "ses_test_p2r" };
const developer = { agent: "req-developer", sessionID: "ses_test_dev" };
const codeReviewer = { agent: "req-code-reviewer", sessionID: "ses_test_code_reviewer" };
const tester = { agent: "req-tester", sessionID: "ses_test_tester" };
const analyst = { agent: "req-improvement-analyst", sessionID: "ses_test_analyst" };

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function makeProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-e2e-"));
  git(dir, "init");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test User");
  writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify(
      {
        type: "module",
        scripts: {
          build: "node --check index.js",
          test: "node --test",
        },
      },
      null,
      2,
    ),
  );
  writeFileSync(
    path.join(dir, "index.js"),
    "export function sum(a, b) {\n  return a + b;\n}\n",
  );
  mkdirSync(path.join(dir, "test"), { recursive: true });
  writeFileSync(
    path.join(dir, "test", "base.test.js"),
    'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { sum } from "../index.js";\n\ntest("sum", () => {\n  assert.equal(sum(2, 3), 5);\n});\n',
  );
  git(dir, "add", ".");
  git(dir, "commit", "-m", "base");
  return dir;
}

function requirementId(text) {
  const match = /REQ-\d{8}-\d{3}/.exec(text);
  if (!match) throw new Error(`无法从创建结果中提取需求 ID：${text}`);
  return match[0];
}

// Artifact fixtures shared with the isolation tests.
import {
  buildToolchainFixture,
  clarificationMd,
  feasibilityMd,
  seedTechStackConfirmation,
  testPlanCoverage,
  testPlanTraversal,
  nfrApprovalExtras,
  NFR_FIXTURE_INAPPLICABLE,
} from "./fixtures.mjs";
import { TEMPLATES, checklistForStage } from "../lib/constants.js";
import { buildEnforcedPlan } from "./test-plan-builder.mjs";
import { makeFakeIsolationRuntime } from "./isolation-policy-fake.mjs";

const p1Md = `# 第一阶段需求设计

## 1. 设计目标与可行性确认

满足 REQ-001，输入数字，返回差；非数字抛 TypeError。

## 2. 功能点分解

| ID | 名称 | 对应REQ | 描述 | 验收标准 |
|---|---|---|---|---|
| FP-001 | 减法计算 | REQ-001 | 实现 subtract(a,b) | 5-3=2；非数字抛错 |

## 3. 现状与影响分析

现有实现为纯函数 index.js；受影响调用方为调用方开发者，受影响测试为 test/base.test.js 与新增 subtract 测试；使用 read/grep（ci_codegraph 不可用时回退）分析，影响面仅 index.js 与测试目录。

| 引用类型 | 路径 | 符号/入口 | 关系 | 目标（路径#符号） | 说明 |
|---|---|---|---|---|---|
| 现有 | index.js | sum | none |  | 复用现有导出方式 |
| 新建 | test/subtract.test.js | subtract | none |  | 新增测试 |

| 工具 | 可用性 | 调用/查询 | 结果摘要 | 降级说明 |
|---|---|---|---|---|
| read | 可用 | read index.js | 已阅读现有导出 | 无 |

## 4. 原流程复用与改造分析

现有 index.js 导出 sum，新增 subtract 复用相同的模块导出与测试组织方式，不修改 sum 的调用流程；新增函数入口，受影响测试为 test/base.test.js 与新增 subtract 测试。使用 read/grep（ci_codegraph 不可用时回退）分析，兼容性为纯新增，回归范围为现有 sum 测试。

| 原流程 | 现有实现/入口 | 处理方式（复用/改造/新建） | 改造点 | 兼容/回归 |
|---|---|---|---|---|
| 模块导出 | index.js 的 export function | 复用 | 追加 subtract 导出 | 不改变 sum 导出 |
| 测试组织 | test/*.test.js | 复用 | 新增 subtract.test.js | 现有测试不变 |

## 5. 流程与状态设计

### 5.1 流程说明

主流程：校验输入 -> 计算 -> 返回；异常：非数字抛 TypeError；边界：0、负数、小数。

### 5.2 状态转移

初始状态：初始
终态：已完成, 失败
异常/超时/重复事件：重试, 超时
终态策略：已完成 忽略迟到事件 收到输入, 计算成功, 计算失败, 重试, 超时 → 无操作（记录）
终态策略：失败 忽略迟到事件 收到输入, 计算成功, 计算失败, 重试, 超时 → 无操作（记录）

| 当前状态 | 事件 | 守卫 | 下一状态 | 动作 |
|---|---|---|---|---|
| 初始 | 收到输入 | 输入非空 | 处理中 | 解析输入 |
| 处理中 | 计算成功 | 类型校验通过 | 已完成 | 返回差值 |
| 处理中 | 计算失败 | 类型校验失败 | 失败 | 抛出 TypeError |

## 6. 可靠性设计

### 6.1 风险与故障设计

| 编号 | 风险/故障 | 影响 | 设计措施 | 验证方式 | 适用性 |
|---|---|---|---|---|---|
| RISK-001 | 输入类型错误 | 传入非数字时结果错误 | 类型校验并抛 TypeError | 单元测试 + 负向用例 | 适用 |

故障模式：输入类型错误由类型校验检测；缓解为抛 TypeError，恢复由调用方修正输入。

### 6.2 重试/超时/幂等/降级/一致性

本功能为纯计算，无外部依赖；重试无副作用，超时由调用方控制，幂等天然满足，降级不适用，一致性为单次计算一致。

### 6.3 安全与可观测性

不处理敏感数据；类型校验避免隐式转换；错误信息包含函数名与期望类型，便于可观测排障。

## 7. DFX 设计

| 维度 | 适用性 | 设计措施（作用模块/接口/状态） | 关联 NFR-ID 或 RISK-NNN | 验证方式 |
|---|---|---|---|---|
| 可靠性 | 适用 | index.js 输入校验失败抛错不破坏已有函数 | RISK-001 | 单元测试 + 负向用例 |
| 性能 | 适用 | index.js 常数时间计算，无 IO | NFR-001 | 计时测量 |
| 安全 | 适用 | index.js 严格类型校验，拒绝非数字 | NFR-003 | 负面用例 |
| 可维护性 | 适用 | 单函数职责清晰，命名与现有函数一致 | NFR-004 | 代码评审 |
| 可测试性 | 适用 | 纯函数可直接单元测试 | NFR-005 | 单元测试 |
| 可观测性 | 适用 | 错误信息含函数名与期望类型 | NFR-006 | 运行输出检查 |
| 兼容性 | 适用 | 标准数字运算，无第三方依赖 | NFR-007 | 环境检查 |

### 7.1 可靠性/可用性

输入校验失败即抛错，不破坏现有函数；失败可重试。

### 7.2 性能/容量

常数时间计算，无容量上限。

### 7.3 安全/隐私

不处理敏感数据；严格类型校验，不做隐式转换。

### 7.4 可维护性

单函数职责清晰，命名与现有函数一致。

### 7.5 可测试性

纯函数，可直接单元测试，无需外部依赖。

### 7.6 可观测性

错误信息包含函数名与期望类型，便于排障。

### 7.7 兼容性/可移植性

使用当前运行时的标准数字运算，无第三方依赖。

### 7.8 NFR/DFX 设计响应

| NFR-ID | 指标 | 设计措施（机制/作用模块/失败与降级/权衡） | 验证方式 |
|---|---|---|---|
| NFR-001 | 响应时间 | index.js 模块常数时间计算，无 IO；失败即抛错不降级 | 单元测试计时 |
| NFR-002 | 失败恢复 | index.js 输入校验，非法输入抛错不破坏已有函数；失败可重试 | 异常用例 |
| NFR-003 | 输入校验 | index.js 类型检查，拒绝非数字；不降级 | 负面用例 |
| NFR-004 | 插件边界 | index.js 单函数职责清晰，权衡后不拆模块 | 代码评审 |
| NFR-005 | 可注入依赖 | index.js 纯函数，无外部依赖；可验证 | 单元测试 |
| NFR-006 | 阶段结果 | index.js 错误信息含函数名与类型；失败可观测 | 人工检查 |
| NFR-007 | 运行时版本 | index.js 使用标准数字运算，无第三方依赖；权衡兼容性 | 环境检查 |
| NFR-008 | 错误提示 | index.js 错误信息说明期望类型，失败信息明确 | 人工检查 |

NFR 适用性结论：适用 8 类（哈希 {{NFR_HASH}}）；未新增未确认 NFR。

## 8. 功能测试点

| ID | 对应FP | 前置条件 | 步骤 | 预期结果 |
|---|---|---|---|---|
| TP-001 | FP-001 | 输入为数字 | 调用 subtract(5,3) | 返回 2 |
| TP-002 | FP-001 | 输入非数字 | 调用 subtract("a",1) | 抛出 TypeError |

## 9. 追踪矩阵

- REQ-001 → FP-001 → TP-001
- REQ-001 → FP-001 → TP-002
- NFR 指标 → DFX 设计 → 验证方式

## 10. 明确不涉及代码级实现

本阶段只做功能、流程/状态、可靠性、DFX 与测试点设计。

## 12. 约束继承与新增

| 约束 | 分类（继承自基线/新增/待定） | 来源/依据 | 接受项键 |
|---|---|---|---|
| subtract 非数字输入抛 TypeError | 继承自基线 | clarification.md#功能需求 REQ-001 | — |
| 模块保持纯函数导出 | 新增 | 澄清件 REQ-001 验收标准 | — |
`;

const p2Md = `# 第二阶段需求设计

## 1. 设计范围与输入

引用 clarification 与 design-p1。

## 2. 模块与文件清单

| ID | 路径 | 职责 | 对应FP | 入口/导出 | 白盒测试策略 |
|---|---|---|---|---|---|
| MOD-001 | index.js | 导出 subtract | FP-001 | subtract(a, b) -> number | 独立 WB |

## 3. 接口设计

| ID | 模块 | 签名 | 入参 | 出参 | 错误码 | 可见性 | 错误模型 | 兼容策略 | 调用方式/承载 | 调用方/消费端 |
|---|---|---|---|---|---|---|---|---|---|---|
| IF-001 | MOD-001 | subtract(a, b) -> number | number, number | number | INVALID_INPUT | 公开 | INVALID_INPUT[type=validation; when=入参非数字; retry=no; caller=提示期望数字类型; negative=WB-002] | 兼容：保持现有导出，新增 subtract | function-call / 模块导出 | 调用方与测试 |

## 3.1 接口契约字段与界面元素清单

| 契约项ID | 类型 | 名称 | 所属接口/帧/界面 | 生产端 | 传输/承载 | 消费端 |
|---|---|---|---|---|---|---|
| FIELD-001 | 接口字段 | 返回值 | IF-001 | index.js subtract | 函数返回值 | 调用方与测试 |

## 4. 代码现状与影响分析

现有实现为 index.js 的 sum；新增 subtract 的调用方为调用方与测试，受影响测试为 test/base.test.js 与新增测试；使用 read/grep（codegraph 不可用时回退）分析，影响面仅 index.js 与测试目录。

| 引用类型 | 路径 | 符号/入口 | 关系 | 目标（路径#符号） | 说明 |
|---|---|---|---|---|---|
| 现有 | index.js | sum | none |  | 复用模块导出方式 |
| 新建 | test/subtract.test.js | subtract | none |  | 新增测试文件 |

| 工具 | 可用性 | 调用/查询 | 结果摘要 | 降级说明 |
|---|---|---|---|---|
| read | 可用 | read index.js | 已阅读现有导出 | 无 |

## 5. 原流程改造设计

现有 index.js 的 sum 流程保持不变；新增 subtract 复用模块导出与测试组织，改造点是追加导出和新增测试文件，不改变既有调用链；数据/状态为纯函数局部变量；兼容性为纯新增，回滚方式为删除 subtract 导出与测试。使用 read/grep（codegraph 不可用时回退）分析。

| 原流程步骤 | 现有实现/入口 | 改造后流程 | 变更点（文件/符号） | 数据/状态变化 | 兼容/回滚 |
|---|---|---|---|---|---|
| 调用 sum | index.js:sum | 保持 sum 不变，新增 subtract | index.js:subtract | 无状态变化 | 删除新增导出即可回滚 |
| 运行测试 | test/base.test.js | 追加 subtract 测试 | test/subtract.test.js | 无 | 删除测试文件即可回滚 |

## 6. 详细流程设计

### 6.1 主流程

校验 a、b 类型 -> 计算 a-b -> 返回结果。

| 步骤 | 输入 | 动作/处理 | 结果 | 副作用/错误 |
|---|---|---|---|---|
| 1 | a: number, b: number | 类型校验后计算 a-b | 返回差值 number | 无 |

### 6.2 异常流程

任一参数非数字 -> 抛 TypeError，不返回结果。

| 步骤 | 输入 | 动作/处理 | 结果 | 副作用/错误 |
|---|---|---|---|---|
| 1 | 非数字入参 | 抛出 TypeError | 调用失败并提示期望数字类型 | 错误对象 |

### 6.3 边界流程

0、负数、小数按原生减法语义处理；无溢出检查。

| 步骤 | 输入 | 动作/处理 | 结果 | 副作用/错误 |
|---|---|---|---|---|
| 1 | 0、负数、小数 | 原生减法计算 | 返回正确差值 | 无 |

### 6.4 调用与数据流

调用方传入两个数字，函数内部不共享状态，直接返回结果。

### 6.5 时序/并发/超时

纯同步函数，无并发与超时；重复调用幂等。

## 7. 状态转移细化

| 当前状态 | 事件 | 守卫 | 处理 | 下一状态 | 副作用/错误 | 所属模块 | 非确定说明 |
|---|---|---|---|---|---|---|---|
| 初始 | 收到输入 | 输入非空 | 读取 a、b | 处理中 | 无 | MOD-001 | — |
| 处理中 | 计算成功 | 类型校验通过 | 计算 a-b | 已完成 | 无 | MOD-001 | — |
| 处理中 | 计算失败 | 类型校验失败 | 构造 TypeError | 失败 | 抛出错误 | MOD-001 | — |

## 8. NFR/DFX 实现细化

| NFR-ID | 指标 | 实现位置（MOD-ID/文件路径） | 接口/配置 | 失败/降级行为 | 验证方式 |
|---|---|---|---|---|---|
| NFR-001 | 响应时间 | MOD-001 / index.js | subtract 入口 | 抛错不降级 | 单元测试计时 |
| NFR-002 | 失败恢复 | MOD-001 / index.js | subtract 入口 | 非法输入抛错 | 异常用例 |
| NFR-003 | 输入校验 | MOD-001 / index.js | subtract 入口 | typeof 检查抛 TypeError | 负面用例 |
| NFR-004 | 插件边界 | MOD-001 / index.js | 模块导出 | 单函数模块 | 代码评审 |
| NFR-005 | 可注入依赖 | MOD-001 / index.js | 纯函数 | 无外部依赖 | 单元测试 |
| NFR-006 | 阶段结果 | MOD-001 / index.js | 错误信息 | 错误含函数名与类型 | 人工检查 |
| NFR-007 | 运行时版本 | MOD-001 / index.js | 标准数字运算 | 无第三方依赖 | 环境检查 |
| NFR-008 | 错误提示 | MOD-001 / index.js | TypeError 消息 | 说明期望类型 | 人工检查 |

## 9. 白盒测试设计

| ID | 模块 | 覆盖点 | 方法 | 预期 | 反证条件 |
|---|---|---|---|---|---|
| WB-001 | MOD-001 | 正常输入分支 | 单元测试断言返回值 | 返回数值 2 | 输入 5、3 若返回非 2 则断言失败 |
| WB-002 | MOD-001 | 非数字异常分支 | 单元测试断言抛错 | 抛出 TypeError | 输入非数字若返回数值而未抛 TypeError 则断言失败 |

## 10. 功能测试设计（开发视角）

| ID | 对应TP | 前置 | 步骤 | 预期 | 反证条件 |
|---|---|---|---|---|---|
| DTC-001 | TP-001 | 输入数字 | subtract(5,3) | 返回 2 | 输入 5、3 若返回非 2 则断言失败 |
| DTC-002 | TP-002 | 输入非数字 | subtract("a",1) | 抛出 TypeError | 输入非数字若返回数值而非抛 TypeError 则失败 |

## 11. 追踪矩阵

- FP-001 → MOD-001 → WB-001
- FP-001 → MOD-001 → WB-002
- TP-001 → DTC-001
- TP-002 → DTC-002
- NFR 指标 → 实现措施 → 验证方式

## 12. 兼容/迁移/配置/可观测性

| 类别 | 适用性 | 设计内容 | 触发/生效边界 | 回滚/默认值 | 验证 |
|---|---|---|---|---|---|
| 兼容性 | 适用 | 向后兼容：保持 sum 与现有导出不变，新增 subtract | 发布即生效，旧调用方无需修改 | 回滚到上一版本即可恢复 | WB-001 / DTC-001 |
| 迁移 | 适用 | 纯新增导出，无旧数据迁移；兼容窗口为同一主版本 | 发布即生效，旧调用方无需修改 | 回滚到上一版本或删除 subtract 导出 | WB-001 / DTC-001 |
| 配置 | 不适用：不新增配置项或环境变量 | 无 | 无 | 无 | 不适用 |
| 可观测性 | 不适用：无后台任务、状态机或可观测 NFR | 无 | 无 | 无 | 不适用 |

## 13. 开放问题

无

## 14. 约束继承与新增

| 约束 | 分类（继承自基线/新增/待定） | 来源/依据 | 接受项键 |
|---|---|---|---|
| subtract 非数字输入抛 TypeError | 继承自基线 | clarification.md#功能需求 REQ-001 | — |
| index.js 导出 subtract 签名 | 新增 | 一阶段设计 FP-001 | — |

NFR 适用性结论：适用 8 类（哈希 {{NFR_HASH}}）；未新增未确认 NFR。

${buildToolchainFixture("## 15. 构建与工具链")}`;

const agentsGuideMd = `# AGENTS.md

## 1. 项目概览

这是一个最小 JavaScript 代码生成 harness，入口为 index.js，运行时为 Node 20+，主要能力是导出纯函数并提供测试。

## 2. 架构与插件契约

核心为纯函数模块；扩展契约包括插件 id、hooks、order、dependencies、setup/teardown。新增能力应通过模块导出与测试接入，不修改无关模块。

## 3. 目录与入口

- index.js：模块入口
- test/：测试目录
- package.json：构建与测试命令

## 4. 构建与测试

- 构建：npm run build（node --check index.js）
- 测试：npm test（node --test）
- 回归：先跑 npm test，再检查 test/ 下新增用例。

## 5. 编码约束

必须保持纯函数、无副作用；禁止修改无关模块；错误必须显式抛出；不要引入第三方依赖。

## 6. 扩展点与常见修改路径

新增函数时修改 index.js 并在 test/ 增加测试；复用现有导出方式；修改流程时同步更新调用方与回归测试。

${buildToolchainFixture("## 7. 构建与工具链约定")}
`;

const testPlanMd = `# 测试计划

## 1. 独立设计

从需求与测试点出发独立设计：覆盖正常、负数、小数、异常输入，并验证响应时间指标。未直接套用开发视角用例。

## 2. 测试范围

引用澄清件、一阶段设计和二阶段设计。

## 3. NFR 验证方案

| NFR-ID | 指标 | 验证方法 | 工具/数据 | 通过标准 |
|---|---|---|---|---|
| NFR-001 | 响应时间 | 单元测试计时 | 测试脚本 | 单次计算小于 10ms |
| NFR-002 | 失败恢复 | 异常用例 | 测试脚本 | 非法输入抛错且不破坏已有功能 |
| NFR-003 | 输入校验 | 负面用例 | 测试脚本 | 非数字抛 TypeError |
| NFR-004 | 插件边界 | 代码评审 | 设计文档 | 单函数职责清晰 |
| NFR-005 | 可注入依赖 | 单元测试 | 测试脚本 | 纯函数可直接测试 |
| NFR-006 | 阶段结果 | 运行输出检查 | 命令行 | 错误含函数名与类型 |
| NFR-007 | 运行时版本 | 环境检查 | package.json | 支持当前 Node 20 |
| NFR-008 | 错误提示 | 人工检查 | 测试脚本 | 错误说明期望类型 |

## 4. 测试用例

| ID | 对应TP/REQ | 类型 | 前置 | 步骤 | 预期 | 优先级 |
|---|---|---|---|---|---|---|
| TC-001 | TP-001 / REQ-001 | 功能 | 输入数字 | 调用 subtract(5,3) | 返回 2 | P0 |
| TC-002 | TP-002 / REQ-001 | 异常 | 输入非数字 | 调用 subtract("a",1) | 抛出 TypeError | P0 |
| TC-003 | TP-001 / REQ-001 | 边界 | 输入负数与小数 | 调用 subtract(-2,0.5) | 返回 -2.5 | P1 |

## 5. 与 P2 用例差异

补充了负数与小数边界；开发视角用例主要覆盖正常与非数字异常。

${testPlanCoverage({
  entries: [
    ["REQ-001", "REQ / clarification", "TC-001"],
    ["FP-001", "FP / design-p1", "TC-001"],
    ["TP-001", "TP / design-p1", "TC-001"],
    ["TP-002", "TP / design-p1", "TC-002"],
    ["MOD-001", "MOD / design-p2", "TC-001"],
    ["IF-001", "IF / design-p2", "TC-001"],
    ["WB-001", "WB / design-p2", "TC-001"],
    ["WB-002", "WB / design-p2", "TC-002"],
    ["DTC-001", "DTC / design-p2", "TC-001"],
    ["DTC-002", "DTC / design-p2", "TC-002"],
    ["FIELD-001", "FIELD / design-p2", "TC-001"],
  ],
  existence: [
    ["FP-001", "减法功能存在", "调用 subtract 断言结果", "TC-001"],
    ["MOD-001", "index.js 文件存在且导出 subtract", "import 断言导出函数", "TC-001"],
    ["IF-001", "接口可调用", "调用 subtract(5,3) 返回数值", "TC-001"],
    ["FIELD-001", "返回值字段存在", "断言 typeof 结果为 number", "TC-001"],
  ],
  contract: [
    ["IF-001", "index.js subtract", "函数返回值", "调用方断言结果", "TC-001"],
    ["FIELD-001", "index.js subtract", "返回值", "调用方断言结果数值", "TC-001"],
  ],
})}${testPlanTraversal(["TC-001", "TC-002", "TC-003"])}`;

test("full lifecycle reaches GA and records a generic improvement", async () => {
  const project = makeProject();
  // Improvements live outside the code repository (plugin runtime state), so submitting them never
  // dirties the requirement's code worktree at the GA delivery exit.
  const improvementsDir = path.join(
    mkdtempSync(path.join(os.tmpdir(), "dsh-lifecycle-improvements-")),
    "plugin-improvements",
  );
  process.env.REQ_IMPROVEMENTS_DIR = improvementsDir;

  const created = await service.createRequirement(project, lead, {
    description: "增加减法函数 subtract(a, b)，输入两个数字返回差。",
    codeDir: project,
    proposer: "tester",
    autoDrive: false,
  });
  const id = requirementId(created);

  await assert.rejects(
    () =>
      service.configureCommands(
        project,
        { agent: "req-lead", sessionID: "ses_another_lead" },
        { requirementId: id, commands: {} },
      ),
    /已绑定到另一个主控会话/,
  );

  await seedTechStackConfirmation(service, project, lead, clarifier, id);
  await service.questionAction(project, clarifier, {
    action: "add",
    requirementId: id,
    questions: [
      {
        text: "输入是否必须是数字？非数字时如何处理？",
        why: "决定边界与异常验收标准",
        blocking: true,
      },
    ],
  });
  await service.questionAction(project, lead, {
    action: "answer",
    requirementId: id,
    answers: [
      {
        questionId: "Q-002",
        answer: "必须是数字；非数字抛出 TypeError。",
      },
    ],
  });
  await service.questionAction(project, lead, {
    action: "dispose",
    requirementId: id,
    questionId: "Q-002",
    disposition: "incorporated",
    refs: ["REQ-001"],
  });

  await service.artifactAction(project, clarifier, {
    requirementId: id,
    kind: "clarification",
    content: clarificationMd,
  });
  await service.artifactAction(project, clarifier, {
    requirementId: id,
    kind: "feasibility",
    content: feasibilityMd,
  });
  await service.confirmScope(project, lead, {
    requirementId: id,
    confirmedBy: "tester",
    note: "范围与约束已确认",
    feasibilityConditionsAccepted: true,
  });
  await service.advance(project, lead, { requirementId: id });

  await assert.rejects(
    () =>
      service.reviewSubmit(project, quality, {
        requirementId: id,
        stage: "clarification_review",
        decision: "approved",
        summary: "空泛批准，没有检查清单。",
        feasibilityConfirmed: true,
      }),
    /结构化检查清单/,
  );

  await readAllInput(project, quality, id);

  await service.reviewSubmit(project, quality, {
    requirementId: id,
    stage: "clarification_review",
    decision: "approved",
    checklist: reviewChecklist("clarification_review"),
    summary: "澄清完整，范围明确，验收可测，可行性已确认。",
    feasibilityConfirmed: true,
    ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
  });
  await service.advance(project, lead, { requirementId: id });

  const nfrHash12 = loadState(project, id).nfrApplicability.confirmation.artifactHash.slice(0, 12);
  const p1Content = p1Md.replaceAll("{{NFR_HASH}}", nfrHash12);
  await service.artifactAction(project, p1designer, {
    requirementId: id,
    kind: "design-p1",
    content: p1Content,
  });
  await service.advance(project, lead, { requirementId: id });
  await readAllInput(project, clarifier, id);
  await service.reviewSubmit(project, clarifier, {
    requirementId: id,
    stage: "design_p1_review",
    decision: "approved",
    checklist: reviewChecklist("design_p1_review"),
    summary: "需求保真，功能点与测试点覆盖完整。",
  });
  await readAllInput(project, p1reviewer, id);
  await service.reviewSubmit(project, p1reviewer, {
    requirementId: id,
    stage: "design_p1_review",
    decision: "approved",
    checklist: reviewChecklist("design_p1_review"),
    summary: "可靠性设计与 NFR 响应完整，追踪矩阵无缺口。",
  });
  await service.advance(project, lead, { requirementId: id });

  const p2Content = p2Md.replaceAll("{{NFR_HASH}}", nfrHash12);
  await service.artifactAction(project, p2designer, {
    requirementId: id,
    kind: "design-p2",
    content: p2Content,
  });
  await service.advance(project, lead, { requirementId: id });
  await readAllInput(project, p1designer, id);
  await service.reviewSubmit(project, p1designer, {
    requirementId: id,
    stage: "design_p2_review",
    decision: "approved",
    checklist: reviewChecklist("design_p2_review"),
    summary: "二阶段设计与一阶段一致，追踪完整。",
  });
  await readAllInput(project, p2reviewer, id);
  await service.reviewSubmit(project, p2reviewer, {
    requirementId: id,
    stage: "design_p2_review",
    decision: "approved",
    checklist: reviewChecklist("design_p2_review"),
    summary: "接口、异常、白盒与功能测试设计完整。",
  });
  await service.advance(project, lead, { requirementId: id });

  await service.configureCommands(project, lead, {
    requirementId: id,
    commands: BASELINE_COMMANDS,
  });
  const started = await service.startDevelopment(project, developer, { requirementId: id });
  assert.match(started, /已开始开发/);

  writeFileSync(
    path.join(project, "index.js"),
    [
      "export function sum(a, b) {",
      "  return a + b;",
      "}",
      "",
      "export function subtract(a, b) {",
      "  if (typeof a !== \"number\" || typeof b !== \"number\") {",
      "    throw new TypeError(\"numbers required\");",
      "  }",
      "  return a - b;",
      "}",
      "",
    ].join("\n"),
  );
  writeFileSync(
    path.join(project, "test", "subtract.test.js"),
    [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'import { subtract } from "../index.js";',
      "",
      'test("subtract normal", () => {',
      "  assert.equal(subtract(5, 3), 2);",
      "});",
      "",
      'test("subtract boundary", () => {',
      "  assert.equal(subtract(-2, 0.5), -2.5);",
      "});",
      "",
      'test("subtract rejects non-number", () => {',
      '  assert.throws(() => subtract("a", 1), TypeError);',
      "});",
      "",
    ].join("\n"),
  );
  await service.artifactAction(project, developer, {
    requirementId: id,
    kind: "agents-guide",
    content: agentsGuideMd,
  });
  assert.ok(existsSync(path.join(project, "AGENTS.md")));

  // Stage only real deliverables: `.requirements/`, `docs/<id>/` and evidence logs are process
  // artifacts and stay out of git history.
  git(project, "add", "index.js", "test/subtract.test.js", "AGENTS.md");
  git(project, "commit", "-m", "add subtract");

  await service.configureCommands(project, lead, {
    requirementId: id,
    commands: FIXTURE_COMMANDS,
  });
  const verifyText = await service.verify(project, developer, {
    requirementId: id,
    names: ["build", "unit", "functional"],
  });
  assert.match(verifyText, /全部命令通过/);

  let state = loadState(project, id);
  const lastEvidence = (kind) =>
    [...state.evidence].reverse().find((item) => item.kind === kind && !item.baseline);
  const buildEv = lastEvidence("build");
  const unitEv = lastEvidence("unit");
  const functionalEv = lastEvidence("functional");
  assert.ok(buildEv && unitEv && functionalEv);

  const devReportMd = `# 开发完成报告

## 1. 变更文件

- index.js
- test/subtract.test.js
- AGENTS.md

## 2. 构建与单测证据

| 证据ID | 命令 | 退出码 | 耗时 | 日志 |
|---|---|---|---|---|
| ${buildEv.id} | npm run build | 0 | ${buildEv.durationMs}ms | ${buildEv.logPath} |
| ${unitEv.id} | npm test | 0 | ${unitEv.durationMs}ms | ${unitEv.logPath} |
| ${functionalEv.id} | npm test | 0 | ${functionalEv.durationMs}ms | ${functionalEv.logPath} |

## 3. 功能自测

开发视角功能测试通过，证据见 ${functionalEv.id}。

## 4. 已知问题

无

## 5. 代码指纹

${state.codeFingerprint}

## 6. 提交/版本

HEAD 已提交，工作区干净。

## 7. 架构与复用

### 7.1 模块与职责
- index.js 只承载算术函数，单文件 12 行，最大函数 subtract 5 行。

### 7.2 依赖方向
- 新增依赖：test/subtract.test.js → index.js（单向，无反向依赖）。

### 7.3 复用清单
- 复用 index.js:1 的既有 sum 模块边界，不新建平行实现。

### 7.4 新增公共逻辑
- 无新增公共逻辑（只有 1 处使用，不抽取）。

### 7.5 重复实现检查
- grep -rn "subtract" index.js test ⇒ 实现仅 1 处（index.js:5）。

### 7.6 耦合风险与权衡
- 测试直接 import 产品模块，属预期测试耦合，为压缩范围接受。

${buildToolchainFixture("## 8. 构建与工具链")}
`;
  await service.artifactAction(project, developer, {
    requirementId: id,
    kind: "dev-report",
    content: devReportMd,
  });
  await service.advance(project, lead, { requirementId: id });

  await readAllInput(project, codeReviewer, id);

  await service.reviewSubmit(project, codeReviewer, {
    requirementId: id,
    stage: "code_review",
    decision: "approved",
    checklist: reviewChecklist("code_review"),
    summary: "代码符合设计，边界与异常处理正确，测试充分。",
  });
  await service.advance(project, lead, { requirementId: id });

  // ---- enforced test design isolation (TODO 44/46/47)
  state = loadState(project, id);
  assert.equal(state.stage, "test_design");
  assert.equal(state.testDesignPhase, "design-isolation");
  const testerRuntime = makeFakeIsolationRuntime();
  testerRuntime.addAgent(tester.sessionID);
  const opened = await service.testDesignAction(project, lead, {
    requirementId: id,
    action: "open_design_assignment",
    reason: "进入测试设计隔离阶段",
    runtime: testerRuntime,
  });
  assert.match(opened, /ASG-001/);
  let basisDigest = "";
  for (let part = 0; part < 64; part += 1) {
    const page = await service.testBasisInput(project, tester, testerRuntime, {
      requirementId: id,
      part,
    });
    if (part === 0) {
      const match = /材料摘要 sha256=([0-9a-f]{64})/.exec(page);
      assert.ok(match, "basis page header carries the material digest");
      basisDigest = match[1];
    }
    const pageMatch = /第 (\d+)\/(\d+) 页/.exec(page);
    if (pageMatch && Number(pageMatch[1]) >= Number(pageMatch[2])) break;
  }
  state = loadState(project, id);
  const nfrRecord = state.nfrApplicability;
  assert.ok(nfrRecord, "NFR applicability record confirmed in clarification review");
  const nfrForPlan = nfrRecord.metrics.map((metric) => ({
    id: metric.nfrId,
    indicator: metric.indicator,
    targetValue: metric.targetValue,
    measureMethod: metric.measureMethod,
    evidenceMode: metric.evidenceMode,
    priority: nfrRecord.rows.find((row) => row.category === metric.category)?.priority,
  }));
  const enforcedPlan = buildEnforcedPlan({
    clarificationMd,
    p1Md: p1Content,
    p2Md: p2Content,
    materialDigest: basisDigest,
    nfr: nfrForPlan,
  });
  const planText = await service.artifactAction(project, tester, {
    requirementId: id,
    kind: "test-plan",
    content: enforcedPlan.markdown,
    runtime: testerRuntime,
  });
  assert.match(planText, /已提交 test-plan/);
  state = loadState(project, id);
  assert.equal(state.testDesignPhase, "test-implementation");
  assert.ok(state.testPlanFrozenHash);
  assert.deepEqual(state.testPlanFrozenTcIds, enforcedPlan.tcIds);
  assert.ok(testerRuntime.calls.apply > 0, "tool-layer policy applied to tester agent");
  assert.ok(testerRuntime.calls.release > 0, "policy released on freeze");
  assert.equal(state.testDesignAssignmentId, undefined);

  // test-implementation assignment: write TC-ID mapped tests and commit.
  const tcTestLines = [
    'import test from "node:test";',
    'import assert from "node:assert/strict";',
    'import { subtract } from "../index.js";',
    "",
  ];
  for (const [index, tcId] of enforcedPlan.tcIds.entries()) {
    const point = enforcedPlan.points[index];
    tcTestLines.push(`test("${tcId} ${point.kind} 断言", () => {`);
    if (point.kind === "error-boundary") {
      tcTestLines.push('  assert.throws(() => subtract("a", 1), TypeError);');
      tcTestLines.push("  assert.equal(subtract(5, 3), 2);");
    } else {
      tcTestLines.push("  assert.equal(subtract(5, 3), 2);");
    }
    tcTestLines.push("});", "");
  }
  writeFileSync(path.join(project, "test", "subtract.test.js"), tcTestLines.join("\n"));
  git(project, "add", "test/subtract.test.js");
  git(project, "commit", "-m", "test: implement frozen plan TC ids");

  await service.advance(project, lead, { requirementId: id });

  await readAllInput(project, codeReviewer, id);

  await service.reviewSubmit(project, codeReviewer, {
    requirementId: id,
    stage: "test_code_review",
    decision: "approved",
    checklist: reviewChecklist("test_code_review"),
    summary: "测试代码可读、断言明确，未修改产品代码，TC-ID 映射完整。",
  });
  await service.advance(project, lead, { requirementId: id });

  const testVerifyText = await service.verify(project, tester, {
    requirementId: id,
    names: ["build", "unit", "functional", "nfr"],
  });
  assert.match(testVerifyText, /全部命令通过/);
  state = loadState(project, id);
  const testFunctionalEv = [...state.evidence]
    .reverse()
    .find((item) => item.kind === "functional" && !item.baseline);
  assert.ok(testFunctionalEv);
  const testNfrEv = [...state.evidence]
    .reverse()
    .find((item) => item.kind === "nfr" && !item.baseline);
  assert.ok(testNfrEv, "nfr evidence recorded for nfr TDP TCs");
  const reviewTcIds = enforcedPlan.tcIds.filter((_, index) => enforcedPlan.points[index].evidenceMode !== "automated");
  let reviewEscId;
  if (reviewTcIds.length > 0) {
    await service.escalateAction(project, lead, {
      requirementId: id,
      action: "open",
      topic: "review 证据模式 NFR 用例由真人接受",
      context: "NFR 可维护性/可测试性等 review 证据模式用例需真人接受",
      options: ["接受", "拒绝"],
    });
    await service.escalateAction(project, lead, {
      requirementId: id,
      action: "resolve",
      escalationId: "ESC-001",
      decision: "接受 review 证据模式用例",
      requirementAction: "continue",
      acceptedItems: reviewTcIds,
    });
    reviewEscId = "ESC-001";
  }

  const isNfrTc = (tcId) => enforcedPlan.points[enforcedPlan.tcIds.indexOf(tcId)].kind === "nfr";
  const evFor = (tcId) => (isNfrTc(tcId) ? testNfrEv.id : testFunctionalEv.id);
  const reportTcRows = enforcedPlan.tcIds
    .map((tcId) => `| ${tcId} | 通过 | ${evFor(tcId)} | |`)
    .join("\n");
  const reportPlanRows = enforcedPlan.tcIds
    .map((tcId) => {
      const extra = reviewTcIds.includes(tcId) ? `${reviewEscId} | ${tcId}` : "— | —";
      return `| ${tcId} | 通过 | 通过 | ${evFor(tcId)} | tests/subtract.test.js 的 ${tcId} 用例断言 subtract(5, 3) 返回 2 | ${extra} |`;
    })
    .join("\n");
  const reportUncovered = reviewTcIds.length
    ? `| 条目 | 类别/原因 | 升级ID | 接受项键 | 接受结论 |\n|---|---|---|---|---|\n${reviewTcIds.map((tcId) => `| ${tcId} | review 证据模式（评审/结构测试/人工确认） | ${reviewEscId} | ${tcId} | 真人接受继续 |`).join("\n")}`
    : "无。";
  const reportNfrRows = nfrRecord.metrics
    .map((metric) => {
      const row = nfrRecord.rows.find((item) => item.category === metric.category);
      const note =
        metric.evidenceMode === "review"
          ? "代码评审/结构测试通过"
          : "单次计算远小于 10ms";
      return `| ${metric.nfrId} | ${metric.indicator} | 通过 | ${testNfrEv.id} | ${note}（优先级 ${row?.priority ?? "observational"}） |`;
    })
    .join("\n");
  const testReportMd = `# 测试报告

## 1. 执行摘要

执行独立功能用例与响应时间验证，全部通过。

## 2. 用例结果

| TC | 结果 | 证据 | 备注 |
|---|---|---|---|
${reportTcRows}

## 3. 缺陷

无

## 4. NFR 验证结果

| NFR-ID | 指标 | 结果 | 证据 | 备注 |
|---|---|---|---|---|
${reportNfrRows}

## 5. 最终结论

PASS

## 6. 代码指纹

${state.codeFingerprint}

## 7. 计划 vs 实际执行

| TC | 计划 | 实际结果 | 证据ID | 证据映射/说明 | 升级ID | 接受项键 |
|---|---|---|---|---|---|---|
${reportPlanRows}

## 8. 未覆盖/未自动化条目

${reportUncovered}

## 10. 进程清收与泄漏检查

| 资源类型 | 清理结果 | 无残留断言 | 证据/备注 |
|---|---|---|---|
| 子进程 | 已清理 | 无残留进程 | ${testFunctionalEv.id} |
| 端口 | 已释放 | 端口可重新绑定 | ${testFunctionalEv.id} |
| 临时文件 | 已删除 | 路径不存在 | ${testFunctionalEv.id} |

## 11. 异步生命周期与终态守卫

不适用：无连接/会话/异步生命周期。

## 12. 实现补充用例

无。
`;
  await service.artifactAction(project, tester, {
    requirementId: id,
    kind: "test-report",
    content: testReportMd,
  });
  await service.advance(project, lead, { requirementId: id });

  await readAllInput(project, analyst, id);

  await service.improvementAction(project, analyst, {
    requirementId: id,
    action: "submit",
    items: [
      {
        genericTitle: "详细设计可测试性检查缺失",
        stage: "design_p2",
        category: "testability",
        genericPattern:
          "详细设计未定义可注入的时钟或外部依赖，导致超时与重试场景无法进行确定性测试",
        rootCause: "详细设计模板与评审清单缺少可测试性检查项",
        recommendation:
          "在详细设计模板增加可测试性章节，并在评审清单增加对应检查项",
        target: "template+rubric",
        priority: "P1",
        maxSeverity: "major",
        occurrences: 1,
      },
    ],
  });
  await service.advance(project, lead, { requirementId: id });
  await service.deliverGa(project, lead, {
    requirementId: id,
    version: "1.0.0",
    notes: "仅支持数字输入；非数字抛 TypeError。",
  });

  state = loadState(project, id);
  assert.equal(state.status, "delivered");
  assert.equal(state.stage, "ga");
  assert.ok(existsSync(path.join(project, ".requirements", id, "ga.md")));
  // GA triggers the events archive; readEvents still returns the full history in order.
  const archiveFile = path.join(project, ".requirements", id, "archive.json");
  assert.ok(existsSync(archiveFile), "GA must trigger events archive");
  assert.ok(existsSync(path.join(project, ".requirements", id, "events.jsonl.gz")));
  const history = readEvents(project, id);
  assert.ok(history.length > 0);
  assert.ok(history.some((event) => event.action === "requirement.created"));
  assert.ok(history.some((event) => event.action === "ga.deliver"));
  assert.equal(history.at(-1).action, "ga.deliver", "event order is preserved after archive");

  // Requirement documents are local derived copies, not repository deliverables: the whole set is
  // exported into docs/<id>/ for local reading, but no docs(<id>): ... commit is created and the
  // mirror stays untracked. State and logs must never appear there.
  const docsDir = path.join(project, "docs", id);
  assert.ok(existsSync(path.join(docsDir, "ga.md")), "the GA document is mirrored into the code repo");
  assert.ok(existsSync(path.join(docsDir, "README.md")), "the local copy carries an index");
  assert.ok(existsSync(path.join(docsDir, "reviews", "code_review-r1.md")));
  assert.ok(!existsSync(path.join(docsDir, "state.json")), "run state is not a document asset");
  assert.ok(!existsSync(path.join(docsDir, "events.jsonl")));
  assert.ok(!existsSync(path.join(docsDir, "evidence")));
  const docsLog = git(project, "log", "--oneline", "--", `docs/${id}`).trim();
  assert.equal(docsLog, "", "document mirrors are process artifacts and never enter git history");
  assert.equal(
    git(project, "ls-files", `docs/${id}`).trim(),
    "",
    "the document mirror stays untracked",
  );
  assert.equal(
    git(project, "ls-files", ".requirements").trim(),
    "",
    "workflow state and evidence logs stay untracked",
  );

  const index = JSON.parse(
    readFileSync(path.join(improvementsDir, "index.json"), "utf8"),
  );
  assert.equal(index.items.length, 1);
  assert.match(index.items[0].id, /^IMP-\d{4}$/);
  assert.ok(
    readFileSync(path.join(improvementsDir, "IMPROVEMENTS.md"), "utf8")
      .includes(index.items[0].id),
  );

  const status = await service.listRequirements(project);
  assert.match(status, new RegExp(id));
});

test("simple mode: merged design + one unified review reaches development with versioned documents", async () => {
  const project = makeProject();
  const created = await service.createRequirement(project, lead, {
    description: "增加 multiply(a, b) 函数，输入两个数字返回乘积；非数字抛 TypeError。",
    codeDir: project,
    autoDrive: false,
  });
  const id = requirementId(created);
  assert.match(created, /req_mode\(action="set"/, "creation asks for the execution mode");

  const modeText = await service.setMode(project, lead, {
    requirementId: id,
    action: "set",
    mode: "simple",
  });
  assert.match(modeText, /已选择简易模式/);
  let state = loadState(project, id);
  assert.equal(state.mode, "simple");
  assert.equal(state.stage, "simple_design");
  await seedTechStackConfirmation(service, project, lead, clarifier, id);

  const designText = await service.artifactAction(project, p2designer, {
    requirementId: id,
    kind: "simple-design",
    content: TEMPLATES["simple-design"],
  });
  assert.match(designText, /已提交 simple-design/);
  assert.match(designText, /需求文档已导出到本地/);

  const advancedToReview = await service.advance(project, lead, { requirementId: id });
  assert.match(advancedToReview, /simple_review/);

  await readAllInput(project, quality, id);
  const reviewText = await service.reviewSubmit(project, quality, {
    requirementId: id,
    stage: "simple_review",
    decision: "approved",
    checklist: reviewChecklist("simple_review"),
    ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
    summary:
      "统一评审通过：范围与验收可判定、功能原型完整、REQ→FP→TP 覆盖、流程与状态、MOD/IF 与错误码、NFR 与设计响应、追踪矩阵、可行性与风险均已逐项核对。",
    feasibilityConfirmed: true,
  });
  assert.match(reviewText, /已提交 simple_review 评审：approved/);

  const advancedToDev = await service.advance(project, lead, { requirementId: id });
  assert.match(advancedToDev, /development/);

  state = loadState(project, id);
  assert.equal(state.stage, "development");
  assert.equal(state.mode, "simple");
  assert.equal(state.scope.frozen, false, "simple mode does not require a scope freeze");

  const docsDir = path.join(project, "docs", id);
  assert.ok(existsSync(path.join(docsDir, "design-simple.md")), "the merged design is exported locally");
  assert.ok(existsSync(path.join(docsDir, "reviews", "simple_review-r1.md")), "the unified review is exported locally");
  const docsLog = git(project, "log", "--oneline", "--", `docs/${id}`).trim();
  assert.equal(docsLog, "", "local document exports never create docs commits");
  assert.equal(git(project, "ls-files", `docs/${id}`).trim(), "", "the document mirror stays untracked");
});

test("defect verify: a fix is only verified after a post-fix regression run", async () => {
  const project = makeProject();
  const created = await service.createRequirement(project, lead, {
    description: "增加 subtract(a, b) 函数。",
    codeDir: project,
    autoDrive: false,
  });
  const id = requirementId(created);

  // Jump straight to testing: the complete standard flow is covered by the main lifecycle test, so
  // this case focuses on the defect fix → regression → verify chain.
  let state = loadState(project, id);
  // Real development creates the requirement branch in req_dev_start; this fixture jumps straight
  // to testing, so create it here (req_verify requires the requirement branch).
  git(project, "checkout", "-b", state.branch);
  state.stage = "testing";
  state.developmentStartedAt = new Date().toISOString();
  state.baseCommit = git(project, "rev-parse", "HEAD").trim();
  saveState(state);

  const added = await service.defectAction(project, tester, {
    requirementId: id,
    action: "add",
    title: "subtract 未处理非数字输入",
    severity: "major",
    steps: "调用 subtract('a', 1)",
    expected: "抛 TypeError",
    actual: "返回 NaN",
  });
  const defectId = /BUG-\d{3}/.exec(added)?.[0];
  assert.ok(defectId, `expected a defect id in: ${added}`);

  // Verifying an unfixed defect is rejected.
  await assert.rejects(
    () => service.defectAction(project, tester, { requirementId: id, action: "verify", defectId }),
    /不能验证|open/,
  );

  writeFileSync(
    path.join(project, "index.js"),
    [
      "export function sum(a, b) {",
      "  return a + b;",
      "}",
      "",
      "export function subtract(a, b) {",
      "  if (typeof a !== \"number\" || typeof b !== \"number\") {",
      "    throw new TypeError(\"numbers required\");",
      "  }",
      "  return a - b;",
      "}",
      "",
    ].join("\n"),
  );
  git(project, "add", "index.js");
  git(project, "commit", "-m", "fix: subtract type check");
  const fixed = await service.defectAction(project, developer, {
    requirementId: id,
    action: "fix",
    defectId,
    note: "补充类型校验",
    redGreenException: {
      reason: "该 fixture 直接跳到 testing 阶段，无法在未修复代码上自动复现红灯",
      minimalSteps: "调用 subtract('a', 1) 观察返回 NaN 而非抛出 TypeError",
      confirmedBy: "req-tester",
    },
  });
  assert.match(fixed, /已标记修复/);

  // A fix alone is not enough: the regression run must exist and be current.
  await assert.rejects(
    () => service.defectAction(project, tester, { requirementId: id, action: "verify", defectId }),
    /必须先运行回归/,
  );
  assert.ok(
    canAdvance(loadState(project, id)).blockers.some((item) => item.includes("未验证关闭")),
    "the testing gate still blocks a fixed-but-unverified defect",
  );

  await service.configureCommands(project, lead, {
    requirementId: id,
    commands: { functional: "node --test test/base.test.js" },
  });
  const verifyText = await service.verify(project, developer, {
    requirementId: id,
    names: ["functional"],
  });
  assert.match(verifyText, /全部命令通过/);

  const verified = await service.defectAction(project, tester, {
    requirementId: id,
    action: "verify",
    defectId,
  });
  assert.match(verified, /已验证关闭/);
  state = loadState(project, id);
  assert.equal(
    state.defects.find((defect) => defect.id === defectId).status,
    "verified",
  );
  assert.ok(
    canAdvance(state).blockers.every((item) => !item.includes("未验证关闭")),
    "a verified defect is no longer a gate blocker",
  );
});
