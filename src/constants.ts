import type {
  ArtifactKind,
  RequirementState,
  Role,
  Stage,
  TestDesignPhase,
} from "./types.js";
import { TEMPLATES as GENERATED_TEMPLATES } from "./generated/templates.js";
import {
  CHECKLISTS,
  CHECKLIST_RANGES,
  checklistRange,
  expandChecklistPlaceholders,
} from "./generated/checklists.js";

export { CHECKLISTS, CHECKLIST_RANGES, checklistRange };

export const PLUGIN_ID = "opencode-requirement";
export const PLUGIN_VERSION = "0.2.0";
export const SCHEMA_VERSION = 1;

/**
 * Marker appended to the generated repository-root `AGENTS.md`, so the plugin recognises its own
 * file (and the gate can compare content while ignoring this marker line).
 */
export const AGENTS_MARKER = "<!-- generated-by: opencode-requirement-plugin -->";
export const AGENTS_USER_START = "<!-- user-notes:start -->";
export const AGENTS_USER_END = "<!-- user-notes:end -->";

export const ROLE = {
  lead: "req-lead",
  clarifier: "req-clarifier",
  qualityReviewer: "req-quality-reviewer",
  designerP1: "req-designer-p1",
  reviewerP1: "req-reviewer-p1",
  designerP2: "req-designer-p2",
  reviewerP2: "req-reviewer-p2",
  developer: "req-developer",
  codeReviewer: "req-code-reviewer",
  tester: "req-tester",
  improvementAnalyst: "req-improvement-analyst",
} as const satisfies Record<string, Role>;

export const ROLE_LABEL: Record<Role, string> = {
  "req-lead": "全流程主控",
  "req-clarifier": "需求澄清人",
  "req-quality-reviewer": "需求质量评审人",
  "req-designer-p1": "第一阶段需求设计人",
  "req-reviewer-p1": "第一阶段需求设计评审人",
  "req-designer-p2": "第二阶段需求设计人",
  "req-reviewer-p2": "第二阶段需求评审人",
  "req-developer": "代码开发",
  "req-code-reviewer": "代码评审人",
  "req-tester": "测试角色",
  "req-improvement-analyst": "改进分析人",
};

export const REVIEW_STAGES: Stage[] = [
  "clarification_review",
  "simple_review",
  "design_p1_review",
  "design_p2_review",
  "code_review",
  "test_code_review",
];

export interface StageMeta {
  label: string;
  author?: Role;
  reviewers?: Role[];
  artifact?: ArtifactKind;
  next?: Stage;
}

export const STAGE_META: Record<Stage, StageMeta> = {
  clarifying: {
    label: "需求澄清",
    author: ROLE.clarifier,
    artifact: "clarification",
    next: "clarification_review",
  },
  clarification_review: {
    label: "澄清评审",
    author: ROLE.clarifier,
    reviewers: [ROLE.qualityReviewer],
    artifact: "clarification",
    next: "design_p1",
  },
  simple_design: {
    label: "简易设计（澄清+设计合并）",
    author: ROLE.designerP2,
    artifact: "simple-design",
    next: "simple_review",
  },
  simple_review: {
    label: "简易评审",
    author: ROLE.designerP2,
    reviewers: [ROLE.qualityReviewer],
    artifact: "simple-design",
    next: "development",
  },
  design_p1: {
    label: "第一阶段设计",
    author: ROLE.designerP1,
    artifact: "design-p1",
    next: "design_p1_review",
  },
  design_p1_review: {
    label: "第一阶段评审",
    author: ROLE.designerP1,
    reviewers: [ROLE.clarifier, ROLE.reviewerP1],
    artifact: "design-p1",
    next: "design_p2",
  },
  design_p2: {
    label: "第二阶段设计",
    author: ROLE.designerP2,
    artifact: "design-p2",
    next: "design_p2_review",
  },
  design_p2_review: {
    label: "第二阶段评审",
    author: ROLE.designerP2,
    reviewers: [ROLE.designerP1, ROLE.reviewerP2],
    artifact: "design-p2",
    next: "development",
  },
  development: {
    label: "代码开发",
    author: ROLE.developer,
    next: "code_review",
  },
  code_review: {
    label: "代码评审",
    author: ROLE.developer,
    reviewers: [ROLE.codeReviewer],
    artifact: "dev-report",
    next: "test_design",
  },
  test_design: {
    label: "测试设计",
    author: ROLE.tester,
    artifact: "test-plan",
    next: "test_code_review",
  },
  test_code_review: {
    label: "测试代码评审",
    author: ROLE.tester,
    reviewers: [ROLE.codeReviewer],
    artifact: "test-plan",
    next: "testing",
  },
  testing: {
    label: "测试执行",
    author: ROLE.tester,
    next: "ga_analysis",
  },
  ga_analysis: {
    label: "GA 通用改进分析",
    author: ROLE.improvementAnalyst,
    next: "ga",
  },
  ga: {
    label: "GA 交付",
  },
  cancelled: {
    label: "已取消",
  },
};

export const ARTIFACT_FILE: Record<ArtifactKind, string> = {
  clarification: "clarification.md",
  feasibility: "feasibility.md",
  "simple-design": "design-simple.md",
  "design-p1": "design-p1.md",
  "design-p2": "design-p2.md",
  "dev-report": "dev-report.md",
  "agents-guide": "agents-guide.md",
  "test-plan": "test-plan.md",
  "test-report": "test-report.md",
  "hotfix-note": "hotfix-note.md",
  ga: "ga.md",
};

export const AMBIGUITY_TERMS = [
  "TBD",
  "待定",
  "待确认",
  "视情况",
  "尽量",
  "等等",
  "可能",
  "大概",
  "酌情",
  "看情况",
  "再议",
  "未定",
  "后续再说",
];

/**
 * Terms that show a clarification is *deciding* the tech stack on its own.
 *
 * Only concrete technology names are listed: the topic words (技术栈 / 框架选型 / 数据库选型) are no
 * longer errors, because a clarification must now record the proposer-confirmed stack in its dedicated
 * 「技术栈与运行环境（需求提出人确认）」chapter — a chapter the validator excludes from this scan.
 */
export const DEFAULT_TECH_STACK_DENYLIST = [
  "Java",
  "Python",
  "Golang",
  "Go语言",
  "Rust",
  "C++",
  "C#",
  "JavaScript",
  "TypeScript",
  "React",
  "Vue",
  "Angular",
  "Node.js",
  "Spring",
  "Django",
  "Flask",
  "MySQL",
  "PostgreSQL",
  "Oracle",
  "Redis",
  "Kafka",
  "RabbitMQ",
  "Docker",
  "Kubernetes",
  "AWS",
  "Azure",
  "GCP",
  "微服务",
  "中间件",
  "消息队列",
];

export const DEFAULT_COMMANDS: Record<string, string> = {};

/**
 * Mandatory coverage chapters shared by the standard and simple-mode test-plan templates.
 *
 * Kept in one string so both templates name the same contract: design-entry coverage matrix,
 * existence/negative tests and the contract wiring matrix.
 */
const TEST_PLAN_COVERAGE_TEMPLATE = `## 6. 设计条目覆盖矩阵

> 以设计条目注册表为输入（标准模式：clarification 的 REQ、design-p1 的 FP/TP、design-p2 的 MOD/IF/WB/DTC/契约项；简易模式：simple-design 的 REQ/FP/TP/MOD/契约项）。**全部设计条目逐条覆盖，缺项校验 error 并阻断 test_design 门禁**；不得只覆盖已实现的部分。REQ/FP/TP/MOD/IF/WB/DTC/字段/帧/UI 等注册表中的全部条目每条至少一个 TC/证据。

| 设计条目 | 条目类型/来源 | 对应TC | 证据/断言 |
|---|---|---|---|
| REQ-001 | REQ / clarification | TC-001 | 验收标准逐条断言 |
| FP-001 | FP / design-p1 | TC-001 | 功能点行为断言 |

## 7. 存在性/负向测试

> 对「设计存在但当前实现可能缺失」的条目（文件/模块存在、路由返回、资源可加载、字段/帧字段存在、界面元素可见、点击有响应等）必须设计存在性/负向用例；缺实现时测试必须失败而不是被省略。FP/MOD/IF/FIELD/FRAME/UI 每条至少一行。

| 条目 | 预期 | 判定方式 | 对应TC |
|---|---|---|---|
| MOD-001 | 文件存在且可加载 | 文件存在性检查 + 导入断言 | TC-001 |

## 11. 契约接线矩阵

> 覆盖设计要求声明的全部接口（IF）、接口字段（FIELD）、帧字段（FRAME）、界面元素（UI）：每个契约项至少一行「生产端→传输帧→消费端」的端到端断言并对应已有 TC；仅测构造函数/纯函数不算覆盖。设计要求无此类契约项时写「不适用：无接口/帧/界面字段」。

| 契约项ID | 生产端 | 传输帧 | 消费端 | TC/证据 |
|---|---|---|---|---|
| IF-001 | 函数/服务端生产 | 返回值/帧字段 | 调用方/前端消费 | TC-001 / EV-001 |

`;

/**
 * Test-plan chapters added for IMP-0038 (test script process cleanup/leak check) and IMP-0044
 * (async lifecycle terminal-state guard and late/duplicate/out-of-order events). Shared by the
 * standard and simple-mode test-plan templates so both name the same contract.
 */
const TEST_PLAN_ADDITIONAL_TEMPLATE = `## 12. 进程清收与泄漏检查（IMP-0038）

> 测试脚本与执行流程必须清理自身启动的子进程、监听端口与临时文件，并在收尾断言无残留（进程已退出、端口已释放、临时文件已删除）。执行脚本须在 finally/after 钩子中回收资源；用例失败或超时也要执行清理。检查项 TS-20。

| 资源类型 | 清理方式 | 无残留断言 | 对应TC/证据 |
|---|---|---|---|
| 子进程 | 杀进程并等待退出（超时强制终止） | 进程表/句柄不可再查到 | TC-001 |
| 端口 | 关闭服务/套接字 | 端口可重新绑定 | TC-001 |
| 临时文件 | 删除临时目录 | 路径不存在 | TC-001 |

## 13. 异步生命周期与终态守卫（IMP-0044）

> 含连接/会话/异步生命周期的需求必须设计终态守卫与状态迁移表，并覆盖迟到/重复/乱序事件（连接关闭、异步回调、超时定时器）：终态收到迟到事件必须是无操作而不是覆盖终态状态。测试计划必须有对应 TC，真实连接层冒烟纳入回归；检查项 TS-21。无此类生命周期时写「不适用：无连接/会话/异步生命周期」。

| 生命周期事件 | 预期（终态守卫） | 对应TC |
|---|---|---|
| 终态后收到连接关闭/超时回调 | 无操作且状态保持终态，记录事件 | TC-001 |
`;

/**
 * Build & toolchain design contract (IMP-0045 / TODO #10).
 *
 * Shared by `design-p2` and `simple-design` so the standard and simple design templates name the
 * same items: source vs rebuildable cache boundary, reproducible version pinning, the root build
 * script directory with a cache-clean command, build/runtime network boundaries and ignore/doc
 * updates. The validators check the same five element groups (`checkBuildToolchainSection`).
 */
const BUILD_TOOLCHAIN_DESIGN_TEMPLATE = `> 必须写清：自研源码与可重建依赖/工具链缓存的边界、可复现版本锁定、仓库根构建脚本目录与缓存清理命令、构建与运行时网络边界，以及忽略规则与文档更新（IMP-0045；代码评审 CR-18、测试 TS-22）。缺章节或关键要素校验 error。

| 项目 | 设计/约定 |
|---|---|
| 自研源码 vs 依赖/工具链缓存 | 自研源码（含仓库根 build/ 下的构建脚本）纳入版本库；有官方来源的依赖与工具链在构建阶段下载，本地缓存可复用但不持久化入库；node_modules/、.rust/、.toolchain/、.venv/ 等缓存与工具链目录只留本地，按忽略规则排除（已入 git 索引的用 \`git rm --cached\` 移出索引，保留本地缓存） |
| 依赖来源与锁文件 | 依赖只来自官方来源；锁文件（如 package-lock.json / Cargo.lock / go.sum）入库；git 依赖固定到具体 commit 或 tag |
| 工具链固定版本文件 | 在仓库根用版本固定文件锁定工具链（如 .nvmrc、rust-toolchain.toml、.tool-versions） |
| 构建脚本目录 | 仓库根 build/ 集中存放构建与清理脚本并入库（如 build/build.ps1、build/clean.ps1） |
| 缓存清理命令 | build/build.ps1 -Clean（或等价 build/<script> -Clean）：清理本地缓存与构建输出，不删除源码与锁文件 |
| 构建阶段网络边界 | 构建阶段需要网络：从官方来源下载依赖与工具链（首次或缓存失效时），之后可离线复用本地缓存 |
| 运行时网络 | 运行时不依赖网络（离线运行）；若运行时需要网络须说明原因与降级方式 |
| 忽略规则与文档更新 | 忽略规则（.gitignore 或 .git/info/exclude）覆盖缓存/工具链目录；同步更新构建与开发文档（README.md、AGENTS.md） |
| 跨平台入口（不硬编码 shell 路径） | 配置命令与生成脚本不硬编码具体 shell 绝对路径（如 powershell.exe / cmd.exe / /bin/bash）；构建/清理入口用 Node 入口（build/build.mjs，-Clean/--clean），薄壳包装通过 \`$PSScriptRoot\`/\`dirname "$0"\` 调 Node；需要 shell 时用 \`process.env.ComSpec\`/\`SHELL\` 探测并给跨平台说明（ERR-EXEC-020 warning） |`;

const TEMPLATES_BASE: Record<string, string> = {
  feasibility: `# 可行性评估

## 1. 结论
结论枚举：feasible
（严格枚举可选值：feasible | conditional | not_feasible；也可写 可行 / 有条件可行 / 不可行 独立行。v2 不允许用自由文本子串判定，否定句请配合枚举字段。）

## 2. 依据
- 说明判断依据：现有实现/代码位置、技术约束、资源与依赖（v2 须 ≥30 字符并含可核查要素，不得只写占位）。

## 3. 前置条件
- 有条件可行时每条写：<条件描述>：完成标准：<可判定的验收方式>；可行时写“无”。v2 条件必须有可验证完成标准并由需求提出人接受（确认记录）。

## 4. 风险与应对
- 风险：<具体风险与影响>；应对：<缓解/降级/回退/验证措施>（v2 须 ≥20 字符可核查内容）。

## 5. 与现有系统的约束
- 可描述现有约束，但不做新技术选型；技术栈以澄清件「技术栈与运行环境（需求提出人确认）」为准。
`,
  "design-p1": `# 第一阶段需求设计

## 1. 设计目标与可行性确认

说明如何满足澄清件、功能原型与可行性条件。

## 2. 功能点分解

| ID | 名称 | 对应REQ | 描述 | 验收标准 |
|---|---|---|---|---|
| FP-001 | 功能点名称 | REQ-001 | 功能点说明 | 可判定标准 |

## 3. 现状与影响分析

说明现有架构、相关模块、受影响调用方、受影响测试，以及使用的工具（ci_codegraph_explore/query/impact、ci_ast_search）与结论；不可用时说明回退原因。

- 代码现状引用表（v2 新需求必填；只写 grep/codegraph/read 工具名不算证据；existing 必须真实存在，new 必须标明新建；确无现有实现写「无现有实现：<理由>」）：

| 引用类型 | 路径 | 符号/入口 | 关系 | 目标（路径#符号） | 说明 |
|---|---|---|---|---|---|
| 新建 | src/example.js | subtract | none |  | 新增实现 |

- 工具与降级表（工具名只作线索，不决定通过；不可用须写降级说明）：

| 工具 | 可用性 | 调用/查询 | 结果摘要 | 降级说明 |
|---|---|---|---|---|
| read | 可用 | read src/example.js | 已阅读相关实现 | 无 |

## 4. 原流程复用与改造分析

说明本需求是否复用或修改现有代码流程。必须给出原流程/调用链、现有实现或入口、复用/改造/新建的判断、改造点、兼容与回归边界，并附工具证据（ci_codegraph_explore/query/impact、ci_ast_search）或回退说明；没有现有流程时，明确写“无复用/无改造”及理由。

| 原流程 | 现有实现/入口 | 处理方式（复用/改造/新建） | 改造点 | 兼容/回归 |
|---|---|---|---|---|
| 现有调用链步骤 | 文件/符号/入口 | 复用 / 改造 / 新建 | 需要改动的文件或符号 | 兼容性/回归范围 |

## 5. 流程与状态设计

### 5.1 流程说明

说明主流程、异常流程、边界与关键状态。

### 5.2 状态转移

初始状态：初始
终态：已完成, 失败
异常/超时/重复事件：超时, 重复事件
终态策略：已完成 忽略迟到事件 收到输入, 生成成功, 生成失败, 超时, 重复事件 → 无操作（记录）
终态策略：失败 忽略迟到事件 收到输入, 生成成功, 生成失败, 超时, 重复事件 → 无操作（记录）

| 当前状态 | 事件 | 守卫 | 下一状态 | 动作 | 非确定说明 |
|---|---|---|---|---|---|
| 初始 | 收到输入 | 输入非空 | 处理中 | 解析输入 | — |
| 处理中 | 生成成功 | 校验通过 | 已完成 | 输出结果 | — |
| 处理中 | 生成失败 | 校验失败 | 失败 | 返回错误 | — |

如果确实没有状态转移，写“无状态转移：理由”，但仍需说明流程。新需求 v2 必须显式声明初始状态、终态、异常/超时/重复事件或「无」。

## 6. 可靠性设计

### 6.1 风险与故障设计

> v2 新需求必须使用结构化风险表：编号 | 风险/故障 | 影响 | 设计措施 | 验证方式 | 适用性（适用 或 不适用：<具体理由>）；空壳/关键词堆砌不再通过。

| 编号 | 风险/故障 | 影响 | 设计措施 | 验证方式 | 适用性 |
|---|---|---|---|---|---|
| RISK-001 | 非法输入导致异常 | 调用方收到错误而非静默结果 | 入口校验并抛出 TypeError | 单元测试 + 负向用例 | 适用 |
| RISK-002 | 并发访问共享状态 | 数据不一致 | 纯函数无共享状态，不引入全局缓存 | 代码评审 | 不适用：本需求为无状态纯函数，无共享数据 |

### 6.2 重试/超时/幂等/降级/一致性

逐项说明重试、超时、幂等、降级、一致性。

### 6.3 安全与可观测性

说明输入校验、权限、敏感数据、日志、错误上下文与可观测性。

## 7. DFX 设计

### 7.1 七维度适用性表

> v2 新需求必须逐行填写固定七维度；不适用写「不适用：<具体理由>」；适用行须写设计措施、关联 NFR-ID/RISK-NNN 与验证方式。

| 维度 | 适用性 | 设计措施（作用模块/接口/状态） | 关联 NFR-ID 或 RISK-NNN | 验证方式 |
|---|---|---|---|---|
| 可靠性 | 适用 | 输入校验失败返回错误不破坏已有数据 | RISK-001 | 单元测试 + 负向用例 |
| 性能 | 适用 | 常数时间计算，无 IO | NFR-001 | 计时测量 |
| 安全 | 适用 | 入口类型/范围校验，拒绝非法输入 | NFR-003 | 负面用例 |
| 可维护性 | 适用 | 单函数职责清晰，模块边界明确 | NFR-004 | 代码评审 |
| 可测试性 | 适用 | 纯函数、无外部依赖 | NFR-005 | 单元测试 |
| 可观测性 | 适用 | 错误信息含函数名与参数类型 | NFR-006 | 运行输出检查 |
| 兼容性 | 适用 | 仅使用标准库并声明运行时版本 | NFR-007 | 环境矩阵 |

### 7.8 NFR/DFX 设计响应

> 按 NFR-ID 逐条响应（ID 来自澄清件 §7 非功能指标表；不能只堆可靠性/性能/安全等关键词）。每条适用 NFR 写清：实现机制、作用模块、失败/降级行为、权衡与验证方式。

| NFR-ID | 指标（可润色） | 设计措施（机制/作用模块/失败与降级/权衡） | 验证方式 |
|---|---|---|---|
| NFR-001 | 单次操作耗时 | src/example.js 同步计算无 IO；失败返回错误不阻塞；权衡后不引入缓存 | 命令行计时 + 证据 |
| NFR-002 | 失败恢复 | src/example.js 输入校验失败即返回错误，不破坏已有产物；失败可重跑 | 故障注入/重跑 |
| NFR-003 | 输入校验 | src/example.js 入口类型与范围校验，拒绝非法输入不降级 | 负面用例 |
| NFR-004 | 插件边界 | src/example.js 单模块职责单一，不修改内核；权衡后不拆子模块 | 代码评审 |
| NFR-005 | 可注入依赖 | src/example.js 纯函数，无外部依赖，可直接单元测试 | 测试设计评审 |
| NFR-006 | 阶段结果 | src/example.js 错误信息含阶段/插件标识，失败可定位 | 运行输出 |
| NFR-007 | 运行环境 | src/example.js 仅使用标准库，声明支持的运行时版本 | 环境矩阵 |
| NFR-008 | 错误提示 | src/example.js 错误包含下一步建议，失败信息明确 | 人工检查 |

## 8. 功能测试点

| ID | 对应FP | 前置条件 | 步骤 | 预期结果 |
|---|---|---|---|---|
| TP-001 | FP-001 | 前置条件 | 测试步骤 | 预期结果 |

## 9. 追踪矩阵

- REQ-001 → FP-001 → TP-001
- NFR-ID → DFX 设计 → 验证方式

## 10. 明确不涉及代码级实现

本阶段只做功能、流程/状态、可靠性、DFX 与测试点设计，不写代码级细节。

## 11. 界面线框、布局与状态矩阵（界面类需求时必填）

> 界面类需求（澄清件「界面类需求：是」或功能需求/功能原型命中界面关键词）必须填写本节；非界面类需求写「不适用：非界面类需求」。缺线框图/布局图或状态矩阵校验 error。

### 11.1 详细线框图/布局图

必须给出含区域位置与层级关系的图代码块（mermaid/ASCII）或图片引用，并写明区域位置与层级、固定尺寸或栅格、最小视口、滚动策略、颜色/字体规范、状态样式。

~~~text
+--------------------------------------------------+
| 顶栏 (sticky, 48px)                              |
+--------------------------------------------------+
| 主区域 (min 1280x800, 1fr)                        |
|  [结果区] [操作按钮]                              |
+--------------------------------------------------+
~~~

- 区域位置与层级：顶栏在上、主区域居中、结果区在主区域右侧。
- 固定尺寸或栅格：顶栏高 48px，主区域 12 列栅格。
- 最小视口：1280x800。
- 滚动策略：主区域纵向滚动，顶栏固定。
- 颜色/字体规范：主色 #2563eb，字体 14px/1.5 sans-serif。
- 状态样式：默认/禁用/加载/错误分别有可视样式。

### 11.2 交互流程与状态矩阵

每个状态一行，写清触发、界面表现、可执行操作与下一状态；状态按需求裁剪（如默认/轮到/响应/立直/和牌/流局/断线重连/观战/复盘等）。

| 状态 | 触发 | 界面表现 | 操作 | 下一状态 |
|---|---|---|---|---|
| 默认 | 页面加载 | 显示主区域与操作入口 | 点击查询 | 结果 |
| 结果 | 数据返回 | 结果区展示数据与操作按钮 | 点击重置 | 默认 |

## 12. 约束继承与新增

> 必须把「继承自基线（澄清件/冻结基线已有约束）」与「新增/待定（设计阶段新增或尚未决定的约束）」分区列出，不得混写在正文中。分类只能是「继承自基线 / 新增 / 待定」；新增必须写明来源（REQ/ANG/Q-/ESC-/澄清件/提出人确认等）或发起澄清；待定项非零须先通过 req_escalate 获得真人裁决（resolved 且 acceptedItems 精确接受该项，来源列注明实际 ESC-xxx 并与「接受项键」列绑定；裁决正文 decision 不参与匹配），未获裁决的待定项不得带入下游，校验 error。\`接受项键\` 默认取约束文本的规范化 label（或显式键 ID/路径/命名空间），精确全等，禁止子串。

| 约束 | 分类（继承自基线/新增/待定） | 来源/依据 | 接受项键 |
|---|---|---|---|
| subtract 对非数字输入抛 TypeError | 继承自基线 | clarification.md#功能需求 REQ-001 | — |
| 返回值必须为数字 | 新增 | 澄清件 REQ-001 验收标准 | — |
`,
  "design-p2": `# 第二阶段需求设计

## 1. 设计范围与输入

引用澄清件与一阶段设计的版本/哈希。

## 2. 模块与文件清单

> v2 新需求必填列：入口/导出（或写「无独立入口：<理由>」）、白盒测试策略（\`独立 WB\` 或 \`无独立 WB：<理由>\`；纯转发/声明式低风险模块才可豁免，有错误分支/契约端点/状态迁移/路由命令的模块不可豁免）。

| ID | 路径 | 职责 | 对应FP | 入口/导出 | 白盒测试策略 |
|---|---|---|---|---|---|
| MOD-001 | src/... | 模块职责 | FP-001 | subtract(a, b) -> number | 独立 WB |

## 3. 接口设计

> v2 新需求必填列：可见性（公开/内部）、错误模型（\`CODE[type=...; when=...; retry=yes|no|idempotent; caller=...; negative=WB-NNN/DTC-NNN]\` 或 \`无错误分支：<理由>\`）、兼容策略（兼容/破坏性变更+策略）、调用方式/承载、调用方/消费端。

| ID | 模块 | 签名 | 入参 | 出参 | 错误码 | 可见性 | 错误模型 | 兼容策略 | 调用方式/承载 | 调用方/消费端 |
|---|---|---|---|---|---|---|---|---|---|---|
| IF-001 | MOD-001 | subtract(a, b) -> number | a: number, b: number | 差值 number | INVALID_INPUT | 公开 | INVALID_INPUT[type=validation; when=入参非数字; retry=no; caller=提示参数错误; negative=WB-001] | 兼容：保持现有签名 | function-call / 模块导出 | 调用方与测试 |

## 3.1 接口契约字段与界面元素清单

> 列出接口字段（FIELD-xxx）、帧字段（FRAME-xxx）；接口设计表中的每个 IF-xxx 也会进入契约注册表。**界面元素（UI-xxx）在 §3.2「界面元素映射表」声明**（界面类需求时必填），不要在本表重复（重复 ID 会报错）。每个契约项必须有稳定的契约项ID，并写明生产端→传输/承载→消费端。设计要求没有此类契约项时，在本节写「不适用：无接口/帧/界面字段」。仅测构造函数/纯函数不算契约接线覆盖；测试计划「契约接线矩阵」必须覆盖本节全部契约项、IF-xxx 与 §3.2 的 UI-xxx。

| 契约项ID | 类型 | 名称 | 所属接口/帧/界面 | 生产端 | 传输/承载 | 消费端 |
|---|---|---|---|---|---|---|
| FIELD-001 | 接口字段 | 字段名 | IF-001 | MOD-001 / 生产文件/函数 | IF-001 / 响应字段 | MOD-001 / 界面元素 |
| FRAME-001 | 帧字段 | 帧字段名 | IF-001 | MOD-001 / 服务端组装 | FRAME-001 / 帧字段 | MOD-001 / 调用方读取 |

## 3.2 界面元素映射表（界面类需求时必填）

> 界面类需求必须逐项映射澄清件界面元素清单中的每个 UI-NNN（ID 一致），列：元素ID | 区域/元素 | DOM选择器/CSS | 文件 | 接口字段/帧字段 | 状态 | 关键操作 | 反例。「文件」必须是将在代码目录交付的真实相对路径并列入 §3.3 交付文件清单；接口字段/帧字段必须是已声明的 FIELD/FRAME 引用（静态元素写「静态：<具体理由>」）。非界面类需求写「不适用：非界面类需求」。

| 元素ID | 区域/元素 | DOM选择器/CSS | 文件 | 接口字段/帧字段 | 状态 | 关键操作 | 反例 |
|---|---|---|---|---|---|---|---|
| UI-001 | 主区域/结果区 | #result / .result | src/ui.js | FIELD-001 / FRAME-001 | 默认/有结果 | click:#result | 反例：不适用：静态展示元素无失败态 |

## 3.3 交付文件清单（界面类需求时必填）

> 列出本次必须交付的全部前端/界面文件（真实相对路径，不得写通配/占位），并标明对应元素/区域（引用 UI-NNN）。非界面类需求写「不适用：非界面类需求」。开发/代码评审/测试/GA 门禁会比对设计声明的文件与代码目录实际文件，缺失必须由真人升级接受（\`file:<path>\`）或经变更流程改写设计。

| 文件路径 | 职责 | 对应元素/区域 |
|---|---|---|
| src/ui.js | 渲染界面并绑定操作 | UI-001 |

## 4. 代码现状与影响分析

说明现有调用方、被调用方、受影响测试、受影响模块/文件，以及使用的工具（ci_codegraph_impact、ci_codegraph_explore、ci_ast_search）与结论；不可用时说明回退原因。

- 代码现状引用表（v2 新需求必填；existing 必须真实存在，new 必须标明新建；关系 calls/imports/implements 必须写目标；确无现有实现写「无现有实现：<理由>」）：

| 引用类型 | 路径 | 符号/入口 | 关系 | 目标（路径#符号） | 说明 |
|---|---|---|---|---|---|
| 新建 | src/example.js | subtract | none |  | 新增实现 |

- 工具与降级表（工具名只作线索，不决定通过；不可用须写降级说明）：

| 工具 | 可用性 | 调用/查询 | 结果摘要 | 降级说明 |
|---|---|---|---|---|
| read | 可用 | read src/example.js | 已阅读相关实现 | 无 |

## 5. 原流程改造设计

说明现有流程如何被改造。必须给出改造前流程/调用链、现有实现或入口、改造后流程、变更点（文件/符号）、数据/状态变化、兼容/回滚与回归影响，并附工具证据或回退说明；没有现有流程时，明确写“无原流程改造”及理由。

| 原流程步骤 | 现有实现/入口 | 改造后流程 | 变更点（文件/符号） | 数据/状态变化 | 兼容/回滚 |
|---|---|---|---|---|---|
| 现有调用链步骤 | 文件/符号/入口 | 改造后的调用顺序 | 需要改动的文件或符号 | 数据/状态如何变化 | 兼容性与回滚方式 |

## 6. 详细流程设计

> v2 新需求必须使用结构化表（步骤 | 输入 | 动作/处理 | 结果 | 副作用/错误）：6.1 主流程 ≥1 表且 ≥1 行；6.2 异常流程 / 6.3 边界流程至少一个场景表 ≥1 行；不再按关键词数量判定。

### 6.1 主流程

| 步骤 | 输入 | 动作/处理 | 结果 | 副作用/错误 |
|---|---|---|---|---|
| 1 | a: number, b: number | 校验入参并计算 a-b | 返回差值 number | 无 |
| 2 | 校验失败 | 返回错误 | 调用方收到错误 | 错误对象 |

### 6.2 异常流程

| 步骤 | 输入 | 动作/处理 | 结果 | 副作用/错误 |
|---|---|---|---|---|
| 1 | 非数字入参 | 抛出 TypeError | 调用失败并提示参数类型 | 错误对象 |

### 6.3 边界流程

| 步骤 | 输入 | 动作/处理 | 结果 | 副作用/错误 |
|---|---|---|---|---|
| 1 | a=0 或 b=0 | 正常计算 | 返回正确差值 | 无 |

### 6.4 调用与数据流

说明模块之间如何调用、共享哪些数据。

### 6.5 时序/并发/超时

说明并发、幂等、超时与竞态处理。

## 7. 状态转移细化

初始状态：初始
终态：已完成, 失败
异常/超时/重复事件：超时, 重复事件
终态策略：已完成 忽略迟到事件 收到输入, 生成成功, 生成失败, 超时, 重复事件 → 无操作（记录）
终态策略：失败 忽略迟到事件 收到输入, 生成成功, 生成失败, 超时, 重复事件 → 无操作（记录）

| 当前状态 | 事件 | 守卫 | 处理 | 下一状态 | 副作用/错误 | 所属模块 | 非确定说明 |
|---|---|---|---|---|---|---|---|
| 初始 | 收到输入 | 输入非空 | 解析输入 | 处理中 | 无 | MOD-001 | — |
| 处理中 | 生成成功 | 校验通过 | 输出结果 | 已完成 | 写文件 | MOD-001 | — |
| 处理中 | 生成失败 | 校验失败 | 返回错误 | 失败 | 错误对象 | MOD-001 | — |

必须覆盖一阶段列出的每个状态/事件；处理与副作用要细化到实现级。**终态入口守卫（IMP-0044）**：所有迟到/重复/乱序事件（连接关闭、异步回调、超时定时器）在进入迁移前必须校验当前状态，终态收到迟到事件必须是无操作并记录，不得覆盖已完成/失败状态；状态迁移按「当前状态 + 事件 → 守卫 → 下一状态」成表实现，并纳入白盒/单元测试（迟到、重复、乱序事件各有用例）。

## 8. NFR/DFX 实现细化

> 按 NFR-ID 关联到代码级实现位置（MOD-ID 或文件路径）、接口/配置、失败/降级行为与验证方式；只引用指标全文不算追踪。

| NFR-ID | 指标（可润色） | 实现位置（MOD-ID/文件路径） | 接口/配置 | 失败/降级行为 | 验证方式 |
|---|---|---|---|---|---|
| NFR-001 | 单次操作耗时 | MOD-001 / src/example.js | 入口函数 | 超时/异常返回错误 | 命令行计时 + 证据 |
| NFR-002 | 失败恢复 | MOD-001 / src/example.js | 入口函数 | 异常回滚不破坏已有产物 | 故障注入/重跑 |
| NFR-003 | 输入校验 | MOD-001 / src/example.js | 入口参数校验 | 拒绝非法输入不降级 | 负面用例 |
| NFR-004 | 插件边界 | MOD-001 / src/example.js | 模块导出 | 不修改内核 | 代码评审 |
| NFR-005 | 可注入依赖 | MOD-001 / src/example.js | 纯函数入口 | 无外部依赖 | 单元测试 |
| NFR-006 | 阶段结果 | MOD-001 / src/example.js | 错误/日志字段 | 错误含阶段与插件标识 | 运行输出 |
| NFR-007 | 运行环境 | MOD-001 / src/example.js | 配置项 | 不兼容时明确报错 | 环境矩阵 |
| NFR-008 | 错误提示 | MOD-001 / src/example.js | 错误消息 | 包含下一步建议 | 人工检查 |

## 9. 白盒测试设计

> 白盒测试用例（WB = 白盒测试，不是工作包；工作包若需要另设 WP，不复用 WB ID）。v2 新需求必填「反证条件」（可观察且能区分正确/错误实现，不得写「同上」）。纯转发/声明式低风险模块可在 §2 写「无独立 WB：<理由>」。

| ID | 模块 | 覆盖点 | 方法 | 预期 | 反证条件 |
|---|---|---|---|---|---|
| WB-001 | MOD-001 | 分支/条件/边界：入参非数字进入错误分支 | 单元测试断言抛错 | 返回数值差值 2 | 输入非数字若返回 NaN 或未抛 TypeError 则失败 |
| WB-002 | MOD-001 | 边界：b=0 与负数输入 | 单元测试断言返回值 | 返回 0 或负数 | 输入 b=0 若返回非 0 则失败 |

## 10. 功能测试设计（开发视角）

| ID | 对应TP | 前置 | 步骤 | 预期 | 反证条件 |
|---|---|---|---|---|---|
| DTC-001 | TP-001 | 输入数字 | 调用 subtract(5,3) | 返回 2 | 若返回非 2 或抛错则失败 |

## 11. 追踪矩阵

- FP-001 → MOD-001 → WB-001
- TP-001 → DTC-001
- NFR 指标 → 实现措施 → 验证方式

## 12. 兼容/迁移/配置/可观测性

> v2 新需求必须使用结构化表：类别固定为 兼容性 / 迁移 / 配置 / 可观测性；兼容性始终必填且适用；涉及旧数据/旧接口/既有模块改造时迁移必须适用；新配置项须写默认值/生效边界/非法值处理；每个适用行须给出可验证方式。

| 类别 | 适用性 | 设计内容 | 触发/生效边界 | 回滚/默认值 | 验证 |
|---|---|---|---|---|---|
| 兼容性 | 适用 | 向后兼容：保持现有函数签名与返回值语义，兼容窗口为当前主版本 | 发布即生效，旧调用方无需修改 | 回滚到上一版本即可恢复 | WB-001 / DTC-001 |
| 迁移 | 不适用：本需求为新增纯函数，无旧数据/旧接口/既有模块改造 | 无 | 无 | 无 | 不适用 |
| 配置 | 不适用：不新增配置项或环境变量 | 无 | 无 | 无 | 不适用 |
| 可观测性 | 不适用：无后台任务、状态机或可观测 NFR | 无 | 无 | 无 | 不适用 |

## 13. 开放问题

> 逐行结构化，必须关联 Q-xxx 或 ESC-xxx；状态为「已解决」或「未解决」；未解决/关联 Q/ESC 未决即阻断。确无开放问题时本节只写「无」（可带句号），不得写待定/暂无/见正文。

| 编号 | 问题 | 关联（Q-xxx / ESC-xxx） | 状态（已解决/未解决） | 处置/结论 |
|---|---|---|---|---|
| OQ-001 | 示例：入参错误提示文案 | Q-001 | 已解决 | 按 Q-001 答复：错误信息包含期望类型与参数名 |

## 14. 约束继承与新增

> 必须把「继承自基线（澄清件/一阶段设计冻结的约束）」与「新增/待定（本阶段新增或尚未决定的约束）」分区列出，不得混写在正文中。分类只能是「继承自基线 / 新增 / 待定」；新增必须写明来源（REQ/FP/ANG/Q-/ESC-/澄清件/一阶段设计/提出人确认等）或发起澄清；待定项非零须先通过 req_escalate 获得真人裁决（resolved 且 acceptedItems 精确接受该项，来源列注明实际 ESC-xxx 并与「接受项键」列绑定；裁决正文 decision 不参与匹配），未获裁决的待定项不得带入下游，校验 error。\`接受项键\` 默认取约束文本的规范化 label（或显式键 ID/路径/命名空间），精确全等，禁止子串。

| 约束 | 分类（继承自基线/新增/待定） | 来源/依据 | 接受项键 |
|---|---|---|---|
| subtract 对非数字输入抛 TypeError | 继承自基线 | clarification.md#功能需求 REQ-001 | — |
| 模块导出函数签名保持兼容 | 新增 | 一阶段设计 FP-001 | — |

## 15. 构建与工具链

${BUILD_TOOLCHAIN_DESIGN_TEMPLATE}
`,
  "dev-report": `# 开发完成报告

## 1. 变更文件
- 列出变更文件。

## 2. 构建与单测证据
| 证据ID | 命令 | 退出码 | 耗时 | 日志 |
|---|---|---|---|---|
| EV-001 | 构建/测试命令 | 0 | 耗时 | 日志路径 |

> 界面类需求或含前端/静态资源变更时，必须额外提供当前代码指纹下通过的 \`smoke\` 证据（\`req_verify(names=["smoke"])\`）：日志需含 \`SMOKE_HTTP_OK\`（页面 GET 断言）、\`SMOKE_ASSETS_OK\`（静态资源汇总）与逐资源 \`SMOKE_ASSET_OK\` 明细；有浏览器时输出 \`SMOKE_BROWSER_OK viewport=1280x800 interaction=...\`；环境无浏览器时须由真人 \`req_escalate(action="resolve", acceptedItems=["smoke:browser"])\` 明确接受真实渲染风险。设计声明的交付文件必须真实存在且非空，缺失须由真人接受 \`file:<path>\` 或经变更流程改写设计。完整逐字文法/示例见协议附录与 \`req_protocol("smoke.log" / "artifact.sections" / "verify.commands")\`；提交前可用 \`req_preflight\` 一次列出全部问题。

## 3. 功能自测
说明开发视角功能测试执行情况，引用证据 ID。

## 4. 已知问题
无

## 5. 代码指纹
说明当前分支 HEAD 与 base..HEAD 指纹。

## 6. 提交/版本
说明提交 SHA 或版本号。

## 7. 架构与复用

### 7.1 模块与职责
- 新增/修改的模块各一句话职责；单文件行数与最大函数行数（给数字，不是「合理」）：例如 src/service/dev.ts 210 行、最大函数 38 行。

### 7.2 依赖方向
- 新增/变化的 import 边（文件 → 文件）；是否出现反向依赖（低层 import 高层），有则写理由与替代方案。

### 7.3 复用清单
- 复用的既有模块/函数/注入点（给文件:行号，例如 src/store.ts:120），以及「为什么不自己再写一套」。

### 7.4 新增公共逻辑
- 抽取到哪里（文件:行号）、被谁使用；≥2 处使用才允许抽取为公共。

### 7.5 重复实现检查
- grep/静态检查命令与结果（例如 grep -rn "函数名" src），说明同一逻辑是否只在 1 处实现。

### 7.6 耦合风险与权衡
- 哪些地方耦合偏高、为压缩范围接受的理由。

## 8. 构建与工具链

> 强制章节（IMP-0045，检查项 CR-18/TS-22）：自研源码与可重建依赖/工具链缓存的分界、版本锁定、构建脚本目录与缓存清理、网络边界、忽略规则与文档更新缺任一项校验 error。

### 8.1 自研源码与可重建依赖/工具链缓存
- 自研源码（含源码与仓库根 build/ 下的构建脚本）纳入版本库：例如 index.js、test/、build/build.ps1。
- 有官方来源的依赖与工具链在构建阶段下载，本地缓存可复用但不持久化入库：node_modules/、.rust/、.toolchain/、.venv/ 只留本地。
- 已入 git 索引的缓存/工具链用 \`git rm --cached <path>\` 移出索引并保留本地缓存；忽略规则（.gitignore 或 .git/info/exclude）覆盖上述目录。

### 8.2 可复现版本锁定
- 依赖锁文件入库：package-lock.json（或 Cargo.lock / go.sum）。
- git 依赖固定到具体 commit 或 tag：无（若引入则固定到具体 commit 或 tag）。
- 工具链固定版本文件：.nvmrc（或 rust-toolchain.toml / .tool-versions）。

### 8.3 构建脚本目录与缓存清理
- 构建脚本目录：仓库根 build/，集中存放构建与清理脚本并纳入版本库。
- 构建命令：npm run build。
- 缓存清理命令：build/build.ps1 -Clean（或等价 build/<script> -Clean），清理本地缓存与构建输出，不删除源码与锁文件。

### 8.4 网络边界
- 构建阶段：需要网络从官方来源下载依赖与工具链（本地缓存有效时可离线复用）。
- 运行时：不依赖网络（离线运行）；若运行时需要网络须说明原因与降级方式。

### 8.5 忽略规则与文档同步
- 忽略规则：.gitignore 或 .git/info/exclude 覆盖 node_modules/、.rust/、.toolchain/、.venv/ 等缓存/工具链目录；缓存未入 git 索引（git ls-files 无缓存路径）。
- 构建与开发文档已同步更新：README.md、AGENTS.md。
`,
  "agents-guide": `# AGENTS.md

## 1. 项目概览

说明项目定位、运行时、主要能力与当前阶段，供后续 AI 编码快速建立上下文。

## 2. 架构与插件契约

说明核心模块、插件契约（id、hooks、order、dependencies、setup/teardown）、数据流与边界；明确哪些能力必须通过插件扩展，哪些属于内核。

## 3. 目录与入口

列出关键目录、入口文件、插件目录、测试目录与配置位置。

## 4. 构建与测试

列出构建、单测、功能测试、全量回归命令，以及失败时的排查顺序。

## 5. 编码约束

说明必须遵守的约束：不改内核领域逻辑、不绕过插件契约、错误处理、日志、安全边界、兼容性要求。

## 6. 扩展点与常见修改路径

说明新增能力、修改现有流程、复用现有模块时应该改哪些文件/接口，以及需要同步更新的测试与文档。

## 7. 构建与工具链约定

> 必须包含以下约定（IMP-0045，检查项 CR-18/TS-22）；缺失或占位校验 error。

- 自研源码与构建脚本（含仓库根 build/ 下脚本）纳入版本库；有官方来源的依赖与工具链在构建阶段下载，本地缓存可复用但不持久化入库；node_modules/、.rust/、.toolchain/、.venv/ 等缓存与工具链目录只留本地，按忽略规则排除（已入索引的用 \`git rm --cached\` 移出索引，不删除本地缓存）。
- 可复现版本锁定：依赖锁文件（如 package-lock.json / Cargo.lock / go.sum）入库；git 依赖固定到具体 commit 或 tag；工具链固定版本文件（如 .nvmrc / rust-toolchain.toml / .tool-versions）。
- 构建脚本目录：仓库根 build/ 集中存放构建与清理脚本并入库；提供缓存清理命令（如 build/build.ps1 -Clean，或等价 build/<script> -Clean / node build/build.mjs --clean），清理不删除源码与锁文件；配置命令/生成脚本不硬编码具体 shell 路径，优先 Node 入口或通过 ComSpec/SHELL 探测。
- 网络边界：构建阶段需要网络（从官方来源下载依赖与工具链，可离线复用本地缓存）；运行时不依赖网络（若需要网络须说明原因与降级方式）。
- 忽略规则与文档：.gitignore 或 .git/info/exclude 覆盖缓存/工具链目录；同步更新本文件（AGENTS.md）与 README 构建/开发说明。
- 跨平台入口：配置命令与生成脚本不硬编码具体 shell 绝对路径（powershell.exe / cmd.exe / /bin/bash）；以 Node 入口（如 node build/build.mjs）为规范入口，需要 shell 时通过 process.env.ComSpec / SHELL 探测并提供跨平台说明。

## 8. 本次变更影响（可选）

说明本次源码变更影响的范围、兼容性与回归点；后续需求应更新本文件。

## 9. 用户区（人工补充，插件合并不覆盖）

> 插件只管理本标记之外的生成内容；此标记内的内容在重新提交 agents-guide 时保留。

<!-- user-notes:start -->
<!-- user-notes:end -->
`,
  "hotfix-note": `# 热修说明

## 1. 问题描述
说明要紧急修复的问题（具体现象/错误信息）。

## 2. 根因假设
至少一条可验证的根因假设（如何验证/检查什么）。

## 3. 影响范围
说明影响的功能、用户和风险。

## 4. 复现用例与验证
给出复现 TC-ID 或复现步骤与预期结果；后续 targeted/全局验证引用。

## 5. 热修授权
- 确认人：<需求提出人/授权人>
- 确认时间：<YYYY-MM-DD HH:mm>
- confirmationId：<插件签发的一次性确认 ID，或关联 ESC-NNN>
- 来源：<Host 中介 UI 回答（插件发起）/ 主控代录（lead-attested），或 ESC 接受项 hotfix:<id>>

## 6. 回滚策略
说明回滚条件、步骤与数据影响。

## 7. 验证策略
说明最小 targeted 回归、构建/功能验证与证据要求（不要求完整 14 角度/NFR 表）。
`,
  "simple-design": `# 简易设计（澄清+设计合并）：<标题>

> 简易模式：目标是 15–30 分钟写完、总行数建议 ≤ 200 行；只保留直接支撑开发的最小信息，不要求标准模式的完整 DFX、WB/DTC、逐接口错误码或完整状态机表。

## 1. 背景与目标

- 目标用户与场景：<2–3 行>。
- 成功判定：<1 行>。

### 1.1 澄清结论（需求提出人确认）

- 技术栈（需求提出人确认）：Python 3.11 标准库；确认项：OPT-A；确认问题：Q-001；确认人：需求提出人；确认时间：2026-12-18。
- 可行性：结论枚举：feasible（可选 feasible/conditional/not_feasible；有条件可行须写前置条件与完成标准）。
- 界面类需求：否（是/否；显式「是」或功能需求/功能原型含前端/GUI/页面/界面/浏览器/DOM/CSS/视口关键词 → 界面类需求，必须完成 §9～§11；显式「否」按非界面类需求处理）。
- 若需求与提出人答复未覆盖技术栈：先通过主控向提出人补问（给 2–4 个候选 + 1 个推荐项与理由），不得默认沿用或自行选择。
- 澄清角度覆盖（ANG-01 背景与业务目标、ANG-02 用户与干系人、ANG-03 功能需求与验收、ANG-04 主流程与状态、ANG-05 异常与边界、ANG-06 数据、ANG-07 集成与外部依赖、ANG-08 范围与非目标、ANG-09 非功能指标、ANG-10 环境与部署、ANG-11 兼容与迁移、ANG-12 验收与上线、ANG-13 约束、ANG-14 术语与歧义）：逐项写结论，不适用写「不适用：理由」；不得沉默跳过。
- 按角度不做项（需求提出人确认；ANG-01～ANG-14 逐行，多个角度可合并一次问答，但本表 14 行必须齐全）：

| 角度 | 明确不做（提出人确认） | 理由 / 影响 |
|---|---|---|
| ANG-01 背景与业务目标 | 不做批量处理与历史数据回放 | 只保证主路径 |
| ANG-02 用户与干系人 | 不做多用户协作与权限管理 | 单用户开发者 |
| ANG-03 功能需求与验收 | 不做验收标准以外的增强项 | 避免范围蔓延 |
| ANG-04 主流程与状态 | 不做跨角色审批与状态回退 | 无持久状态 |
| ANG-05 异常与边界 | 不做自动重试与故障降级 | 失败即抛错 |
| ANG-06 数据 | 不做导入导出与历史版本 | 不落盘 |
| ANG-07 集成与外部依赖 | 不接外部 API 与第三方系统 | 无集成需求 |
| ANG-08 范围与非目标 | 不做本需求以外的相邻能力 | 见 §3 范围外 |
| ANG-09 非功能指标 | 不承诺高并发与大规模容量指标 | 单次本地调用 |
| ANG-10 环境与部署 | 不支持容器化与跨平台安装器 | 随现有运行时发布 |
| ANG-11 兼容与迁移 | 不做旧版本数据迁移与兼容层 | 新增能力无旧数据 |
| ANG-12 验收与上线 | 不做灰度发布与自动回滚 | 单次发布 |
| ANG-13 约束 | 不申请合规认证与额外预算 | 无外部合规要求 |
| ANG-14 术语与歧义 | 不引入新术语与对外改名 | 沿用既有命名 |


## 2. 功能需求

| ID | 描述 | 验收标准 | 优先级 |
|---|---|---|---|
| REQ-001 | 描述功能 | 可观察、可判定 | P0 |

## 3. 范围外（明确不做；v2 按风险派生，不再强制条数）

- 不做批量操作、数组或矩阵运算。
- 不提供 GUI 或命令行交互界面。
- 不做导入导出、历史版本与结果持久化。
- 不做多用户权限、加密与外部 API 集成。
- 不做跨平台打包与旧版本数据迁移/回滚。

## 4. 功能原型

### 4.1 入口与角色

2–5 行。

### 4.2 操作步骤

1. 步骤一。
2. 步骤二。

### 4.3 输入/输出示例

输入：示例输入。

输出：示例输出。

### 4.4 错误与边界示例

- 非法输入 → 明确错误；边界值 → 明确结果。

## 5. 设计要点

### 5.1 FP→TP 简明表

| ID | 名称 | 对应REQ | 测试点 |
|---|---|---|---|
| FP-001 | 功能点 | REQ-001 | TP-001：正常路径；TP-002：非法输入 |

### 5.2 关键流程与状态

- 有状态时写 3–5 行（状态 / 事件 / 下一状态），并按「当前状态 + 事件 → 守卫 → 下一状态」成表；**终态入口守卫（IMP-0044）**：终态（已完成/失败/关闭）必须吸收迟到、重复、乱序事件（连接关闭、异步回调、超时定时器），迟到事件为无操作并记录，不得覆盖终态；单测覆盖迟到/重复/乱序事件。
- 无状态时写：无状态转移：<理由>。

### 5.3 模块/文件与接口要点

- 技术栈约束：运行时 <...>、依赖 <...>、目录布局 <...>；以 §1.1「技术栈（需求提出人确认）」为准，不得自行更换，偏离要写明理由并经评审。
- 只写将新增或改动的文件/入口，不要求逐接口错误码表。

| 模块ID | 文件/路径 | 职责 | 接口/入口 |
|---|---|---|---|
| MOD-001 | \`src/example.js\` | 职责一句话 | \`func(a, b) -> Result\` |

契约项（接口 IF / 接口字段 FIELD / 帧字段 FRAME；界面元素 UI 在 §11 映射表声明，不要在此重复；无此类契约项时写「不适用：无接口/帧字段」）：

| 契约项ID | 类型 | 名称 | 生产端 | 传输/承载 | 消费端 |
|---|---|---|---|---|---|
| IF-001 | 接口 | 入口接口 | src/example.js | 同步调用 | 调用方与测试 |
| FIELD-001 | 接口字段 | 返回值 | src/example.js | 返回值/响应字段 | 调用方与测试 |

## 6. NFR 与设计响应

### 6.1 NFR 适用性审查表（16 类逐类必填）

| 类别 | 适用性 | 影响面与依据 | 依据引用 | 反证/再评估触发条件 | 优先级(适用时) |
|---|---|---|---|---|---|
| 性能/容量 | 适用 | 单次调用的响应时间与计算耗时可观察 | REQ-001；§6.3 输入输出示例；提出人确认阈值 | — | observational |
| 可用性/可靠性 | 适用 | 非法输入导致失败，需稳定抛错且不破坏已有功能 | REQ-001 验收标准；提出人确认阈值 | — | observational |
| 可扩展性 | 不适用 | 单线程/无并发，固定 1 个函数、1 个入口，无扩展点/固定类型 | §4 范围外（不做插件化/规则引擎） | 一旦要求新增类型或插件机制则转为适用 | — |
| 安全 | 适用 | 输入类型校验，拒绝非数字避免隐式转换 | REQ-001；提出人确认阈值 | — | observational |
| 隐私/数据保护 | 不适用 | 仅处理入参数值，无个人/无敏感数据，不采集不落盘，不处理不可信；无批量/不导入/不导出，无鉴权/无权限 | REQ-001；§4 范围外（不做历史持久化） | 一旦处理个人信息或持久化数据则转为适用 | — |
| 合规 | 不适用 | 纯本地函数，无合规/无监管/无审计要求，无敏感数据/不采集 | §10.1 不做项；§4 范围外 | 一旦受法规、合同或审计留痕约束则转为适用 | — |
| 兼容性 | 适用 | 新增函数需兼容当前 Node 22 运行时与既有模块导出方式 | REQ-001；§10 运行环境；提出人确认阈值 | — | observational |
| 可维护性 | 适用 | 单函数模块职责清晰，需保持单函数职责与扩展性 | REQ-001；§5 假设；评审确认 | — | required |
| 可测试性 | 适用 | 纯函数可直接单元测试，无外部依赖 | REQ-001；§6 功能原型；评审确认 | — | required |
| 可观测性 | 适用 | 抛错信息包含函数名与期望类型便于排障 | REQ-001；§6.4 错误与边界示例；评审确认 | — | observational |
| 易用性/可访问性 | 适用 | 错误提示信息说明期望类型（非界面/纯调用方库，无 GUI 界面） | REQ-001；§4 范围外；评审确认 | — | observational |
| 可移植性/部署 | 不适用 | 单机/本地运行，无部署/不打包/无多环境，单一平台固定/无旧版本/无迁移 | §10 运行环境；§4 范围外 | 一旦需要安装器、容器或多环境部署则转为适用 | — |
| 本地化/国际化 | 不适用 | 单语言/仅中文，不涉及多语言与地区格式 | §2 功能需求；§4 范围外 | 一旦面向多语言或多地区用户则转为适用 | — |
| 数据保留/备份 | 不适用 | 无持久化/不落盘/纯内存，无状态数据；无批量/不导入/不导出；无审计留痕 | §4 范围外（不做结果持久化） | 一旦写入文件、数据库或需要备份恢复则转为适用 | — |
| 成本/资源 | 不适用 | 本地计算，无额外成本/无云/无配额 | §10 运行环境；§1 背景 | 一旦引入云资源或第三方计费调用则转为适用 | — |
| 运维/可操作性 | 不适用 | 本地工具，本地运行，无服务/无运维/无告警 | §4 范围外；§6 功能原型 | 一旦需要上线值守、告警或配置管理则转为适用 | — |

> 规则：16 类逐类填写（标准与简易模式同口径）；不适用行必须写影响面、可核查依据引用、反证/再评估触发条件（不得写「无/暂无/不需要/不涉及/待定」等占位）；适用行必须有优先级（release-blocker/required/observational，阈值与级别由需求提出人/评审确认）与指标；零适用写「零适用（经逐类挑战确认…）」并保留 7.1 的 16 行表。预检命中的类别判不适用须给机制级理由。指标表按 NFR-ID 追踪（NFR-NNN 不复用），删除指标须走 CR。

### 6.2 NFR 指标与设计响应（仅适用类别）

| NFR-ID | 类别 | 指标 | 目标值 | 测量方法 | 设计措施 | 证据模式 | 依据引用 |
|---|---|---|---|---|---|---|---|
| NFR-001 | 性能/容量 | 响应时间 | 单次计算小于 10ms | 单元测试计时 | 纯计算无 IO | automated | REQ-001；提出人确认 |
| NFR-002 | 可用性/可靠性 | 失败恢复 | 非法输入不破坏已有功能 | 异常用例 | 错误路径独立测试 | automated | REQ-001；提出人确认 |
| NFR-003 | 安全 | 输入校验 | 非数字被拒绝 | 负面用例 | 入口类型校验抛 TypeError | automated | REQ-001；提出人确认 |
| NFR-004 | 可维护性 | 插件边界 | 单函数职责清晰 | 代码评审 | 单函数单一职责，不拆平行模块 | review | REQ-001；评审确认 |
| NFR-005 | 可测试性 | 可注入依赖 | 纯函数可直接测试 | 测试设计评审 | 纯函数无外部依赖 | review | REQ-001；评审确认 |
| NFR-006 | 可观测性 | 阶段结果 | 错误包含函数名与参数类型 | 人工检查 | 错误信息含函数名与期望类型 | review | REQ-001；评审确认 |
| NFR-007 | 兼容性 | 运行时版本 | 支持当前 Node 22 | 环境检查 | 仅使用标准语言特性 | automated | REQ-001；§10 运行环境；提出人确认 |
| NFR-008 | 易用性/可访问性 | 错误提示 | 错误信息说明期望类型 | 人工检查 | 错误信息给出期望类型 | review | REQ-001；评审确认 |

## 7. 假设、风险与应对

- 假设：调用方传入合法类型。
- 风险：边界值处理不完整；应对：补充边界用例并在评审中核对。

## 8. 追踪与冻结声明

- REQ-001 → FP-001 → TP-001（可只列主路径）。
- NFR-ID → 设计措施 → 验证方式（如 NFR-001 → 纯计算无 IO → 计时/单元测试）。
- 范围冻结声明：本简易设计经统一评审通过后冻结；后续变更走 CR。

## 9. 界面示意与元素清单（界面类需求时填；非界面类需求写「不适用：非界面类需求」）

~~~mermaid
flowchart LR
  A[入口页] --> B[主区域]
~~~

| 元素ID | 区域 | 必需元素 | 状态 | 操作路径 | 目标视口 |
|---|---|---|---|---|---|
| UI-001 | 主区域 | 标题与结果区 | 默认/有结果 | 打开→操作→查看 | 1280x800 |

## 10. 界面布局与状态矩阵（界面类需求时填）

~~~text
+----------------------+
| 顶栏 (sticky, 48px)  |
+----------------------+
| 主区域 (min 1280x800)|
|  [结果区] [操作按钮] |
+----------------------+
~~~

- 区域位置与层级：顶栏/主区域/结果区；固定尺寸或栅格：12 列；最小视口：1280x800；滚动策略：主区域纵向滚动；颜色/字体规范：主色 #2563eb、14px sans-serif；状态样式：默认/禁用/加载/错误。

| 状态 | 触发 | 界面表现 | 操作 | 下一状态 |
|---|---|---|---|---|
| 默认 | 页面加载 | 显示入口与操作按钮 | 点击查询 | 结果 |
| 结果 | 数据返回 | 结果区展示数据 | 点击重置 | 默认 |

## 11. 界面元素映射与交付文件清单（界面类需求时填）

| 元素ID | 区域/元素 | DOM选择器/CSS | 文件 | 接口字段/帧字段 | 状态 | 关键操作 | 反例 |
|---|---|---|---|---|---|---|---|
| UI-001 | 主区域/结果区 | #result | src/ui.js | 静态：模板示例元素无接口字段，由本地状态渲染 | 默认/有结果 | click:#result | 反例：不适用：静态展示元素无失败态 |

| 文件路径 | 职责 | 对应元素/区域 |
|---|---|---|
| src/ui.js | 渲染界面并绑定操作 | UI-001 |

## 12. 验收口径语义（逐条 REQ 必填）

> 每个 REQ 都必须有可验证的判定口径：**判定入口**、**边界条件**、**反证条件**、**阈值归属**（阈值属于单次/每轮/每局等哪个量纲）。四列必须写可判定描述，不得写「无/待定/TBD/视情况」等占位；缺行或占位校验 error。

| REQ | 判定入口 | 边界条件 | 反证条件 | 阈值归属 | 来源（提出人/既有契约/评审接受） | 来源凭证 |
|---|---|---|---|---|---|---|
| REQ-001 | 调用 public API 并检查返回值 | 非法输入抛错 | 返回值不符或未抛错判不通过 | 阈值归属：单次调用 | 提出人 | Q-001 / CONF-001 |

> v2：每行必须标注来源与来源凭证（提出人=Q-NNN/CONF-NNN；既有契约=文件#符号/IF-xxx/REQ-xxx；评审接受=评审阶段+round/F-/ESC-xxx）；作者推导的新约束须经评审接受。

## 13. 约束继承与新增

> 必须把「继承自基线（澄清结论/冻结基线已有约束）」与「新增/待定（设计阶段新增或尚未决定的约束）」分区列出，不得混写。分类只能是「继承自基线 / 新增 / 待定」；新增必须写明来源（REQ/ANG/Q-/ESC-/澄清结论/提出人确认等）或发起澄清；待定项非零须先通过 req_escalate 获得真人裁决（resolved 且 acceptedItems 精确接受该项，来源列注明实际 ESC-xxx 并与「接受项键」列绑定；裁决正文 decision 不参与匹配），未获裁决的待定项不得带入下游，校验 error。\`接受项键\` 默认取约束文本的规范化 label（或显式键 ID/路径/命名空间），精确全等，禁止子串。

| 约束 | 分类（继承自基线/新增/待定） | 来源/依据 | 接受项键 |
|---|---|---|---|
| 范围外不做项不得实现 | 继承自基线 | clarification §3 范围外 | — |
| 返回值类型保持数字 | 新增 | REQ-001 验收标准 | — |

## 14. 构建与工具链

${BUILD_TOOLCHAIN_DESIGN_TEMPLATE}
## 15. 开放问题

无
`,
};
export const TEMPLATES: Record<string, string> = { ...TEMPLATES_BASE, ...GENERATED_TEMPLATES };

export interface ChecklistItem {
  id: string;
  item: string;
  /** Required for approval (default true). */
  required?: boolean;
  /** NA is allowed only when structured ApplicabilityFacts prove it is not applicable. */
  naAllowed?: boolean;
  /** Applicability fact key bound to this item (J1); no key = never NA. */
  naFactKey?: string;
  /** High-risk item: zero-finding approval needs counter-evidence. */
  counterProof?: boolean;
}

export const NFR_CATEGORIES = [
  "性能/容量",
  "可用性/可靠性",
  "可扩展性",
  "安全",
  "隐私/数据保护",
  "合规",
  "兼容性",
  "可维护性",
  "可测试性",
  "可观测性",
  "易用性/可访问性",
  "可移植性/部署",
  "本地化/国际化",
  "数据保留/备份",
  "成本/资源",
  "运维/可操作性",
] as const;

export function checklistKeyForStage(stage: Stage): string | undefined {
  if (stage === "clarifying" || stage === "clarification_review") return "clarification";
  if (stage === "simple_design" || stage === "simple_review") return "simple-design";
  if (stage === "design_p1" || stage === "design_p1_review") return "design-p1";
  if (stage === "design_p2" || stage === "design_p2_review") return "design-p2";
  if (stage === "code_review") return "code-review";
  if (stage === "test_code_review") return "test-code-review";
  if (stage === "test_design" || stage === "testing") return "test";
  if (stage === "ga_analysis") return "improvement";
  return undefined;
}

/**
 * Simple-mode wording for the checklist items that name a design artifact.
 *
 * Only the text changes: IDs, count and order stay identical to the standard list, so both modes
 * submit the same structured checklist contract. Anything not overridden keeps its standard text, and
 * standard mode never reads this table.
 */
const CHECKLIST_SIMPLE_ITEM_OVERRIDES: Record<string, Record<string, string>> = {
  "code-review": {
    "CR-01": "代码实现简易设计件（design-simple.md）与需求",
  },
};

/** One stage's checklist, worded for the execution mode that stage runs in. */
export function checklistForStage(stage: Stage, mode: "standard" | "simple"): ChecklistItem[] {
  const key = checklistKeyForStage(stage);
  if (!key) return [];
  const base = CHECKLISTS[key] ?? [];
  const overrides = mode === "simple" ? CHECKLIST_SIMPLE_ITEM_OVERRIDES[key] : undefined;
  if (!overrides) return base;
  return base.map((item) =>
    overrides[item.id] === undefined ? item : { ...item, item: overrides[item.id] },
  );
}

export const ROLE_TOOLCHAIN: Record<Role, string[]> = {
  "req-lead": [
    "ci_status：确认 ast-grep/CodeGraph 是否可用",
    "ci_delegate_parallel：并行跑双评审、并行探索，单任务失败隔离（最多 8 个）",
    "ci_codegraph_impact：评审争议或影响面核验时使用",
  ],
  "req-clarifier": [
    "webfetch/websearch：查通用 NFR、行业标准与同类产品做法",
    "ci_codegraph_query / ci_codegraph_explore：理解现有功能与边界",
    "ci_ast_search：找相似实现或已有约束",
  ],
  "req-quality-reviewer": [
    "ci_codegraph_query / ci_ast_search：核验澄清件对现有系统的假设",
    "webfetch/websearch：核验 NFR 指标是否漏项",
  ],
  "req-designer-p1": [
    "ci_codegraph_explore / ci_codegraph_query：理解现有架构与模块边界",
    "ci_codegraph_impact：评估受影响调用方与测试",
    "ci_ast_search：识别现有模式与约束",
  ],
  "req-reviewer-p1": [
    "ci_codegraph_explore / ci_codegraph_query：核验设计对现有架构的判断",
    "ci_codegraph_impact：核验影响面与可靠性设计",
    "ci_ast_search：核验模式一致性",
  ],
  "req-designer-p2": [
    "ci_codegraph_explore / ci_codegraph_query：定位模块、接口与调用链",
    "ci_codegraph_impact：列出调用方、受影响测试与迁移面",
    "ci_ast_search：核对实现模式",
  ],
  "req-reviewer-p2": [
    "ci_codegraph_impact：核验调用方/受影响测试覆盖",
    "ci_ast_search：核验模式与接口一致性",
    "ci_codegraph_query：核验设计引用符号真实存在",
  ],
  "req-developer": [
    "ci_codegraph_impact：改代码前确认调用方与受影响测试",
    "ci_codegraph_explore / ci_codegraph_query：补齐上下文",
    "ci_ast_search：查找同类实现与可复用模式",
  ],
  "req-code-reviewer": [
    "ci_codegraph_impact：核验变更影响面与未覆盖调用方",
    "ci_ast_search：核验模式一致性、遗漏的同类调用",
    "ci_codegraph_query：核验新增符号的引用关系",
  ],
  "req-tester": [
    "ci_codegraph_impact：基于影响面选择回归范围",
    "ci_ast_search：查找测试模式与遗漏场景",
    "ci_codegraph_query：定位被测符号与调用链",
  ],
  "req-improvement-analyst": [
    "ci_status：确认分析环境是否具备代码智能工具",
  ],
};

export const TOOLCHAIN_FALLBACK =
  "若 ci_* 或对应二进制不可用，回退 read/grep/glob 与顺序 subagent，并在交付件/评审证据中注明回退原因。";

/**
 * CR-scenario rule appended to every design-stage brief.
 *
 * A change request on top of a baseline requirement must extend the affected existing design in
 * place; otherwise the new feature lands but the existing module keeps its old semantics. The text is
 * shared by standard P1/P2 and the merged simple design so all three name the same contract.
 */
const CHANGE_SCENARIO_BRIEF = [
  "",
  "## 变更场景（CR 打开时）",
  "",
  "- 设计件必须包含 `## 变更影响` 小节，逐条列出：受影响条目（REQ/FP/MOD/接口/状态/测试点）| 既有内容摘要 | 变更后内容 | 兼容性（破坏/兼容）| 需更新的既有测试。",
  "- 受影响的既有 MOD（简易模式为 §5.3 模块/文件与接口要点）必须**就地修改**：接口签名、字段、状态、错误分支、数据表一并更新；不得只在文末新增「新增模块」章节。",
  "- 新增能力若与既有 MOD 同域，必须扩展该 MOD，而不是新建平行模块；确需新建时必须写明「为何不能复用」。",
  "- 必须写明对既有行为的保持/改变，并标注需要回归的既有用例（REQ/FP/TP/TC）。",
].join("\n");

/**
 * Hard architecture-quality requirements for the development role.
 *
 * Shared by the standard and simple-mode `development` briefs so both modes name the same contract
 * (cohesion / coupling / reuse / reviewability). Kept as one string, not duplicated per brief.
 */
const ARCHITECTURE_QUALITY_BRIEF = [
  "",
  "## 架构质量（硬性要求）",
  "- 高内聚：一个模块/文件只承担一类职责；新增能力若与既有模块同域，必须扩展该模块而不是新建平行模块；单文件明显臃肿（例如超过 300 行代码或单函数超过 60 行）需先说明拆分理由，否则拆分。",
  "- 低耦合：遵守设计件与代码库已声明的依赖方向（例如分层单向）；不得新增反向依赖（低层 import 高层）；跨模块只经公开接口/注入点交互；契约（退出码、字段白名单、命令表、默认值）必须复用单一来源，不得复制常量。",
  "- 高复用：先搜既有能力（模块、工具函数、注入点、测试驱动）再写新代码；同一逻辑出现 ≥2 处必须抽取公共实现；禁止复制粘贴出两套等价实现；确需新建时在 dev-report 写「为何不能复用」。",
  "- 可评审：dev-report 必须给出 §7「架构与复用」证据（模块/职责与行数、依赖方向、复用清单与文件:行号、新增公共逻辑、重复实现检查、耦合权衡），代码评审按 CR-11/CR-12/CR-13 逐项核对。",
].join("\n");

/**
 * Build & toolchain principles for the development role (IMP-0045 / TODO #10).
 *
 * Shared by the standard and simple-mode `development` briefs so both modes name the same contract:
 * source vs rebuildable cache boundary, reproducible version pinning, the root build script
 * directory with a cache-clean command, build/runtime network boundaries, ignore rules and docs,
 * and the mandatory dev-report §8 evidence checked by code review (CR-18) and test (TS-22).
 */
const BUILD_TOOLCHAIN_DEVELOPMENT_BRIEF = [
  "",
  "## 构建与工具链原则（硬性，IMP-0045）",
  "- 区分自研源码与可重建依赖/工具链缓存：自研源码（含仓库根 build/ 下的构建脚本）必须纳入版本库；有官方来源的依赖与工具链在构建阶段下载，本地缓存可复用但不持久化入库；node_modules/、.rust/、.toolchain/、.venv/ 等缓存与工具链目录只留本地并按忽略规则处理；已进 git 索引的用 `git rm --cached` 移出索引，不删除本地缓存。",
  "- 锁定可复现版本：依赖锁文件（如 package-lock.json / Cargo.lock / go.sum）入库；git 依赖固定到具体 commit 或 tag；工具链固定版本文件（如 rust-toolchain.toml、.nvmrc、.tool-versions）。",
  "- 仓库根建立构建脚本目录（如 build/）集中存放构建与清理脚本并入库；提供缓存清理命令（如 `build/<script> -Clean`，例如 `build/build.ps1 -Clean`），清理不删除源码与锁文件。",
  "- 明确构建阶段需要网络的边界；运行时是否依赖网络单独写清。",
  "- 同步更新构建与开发文档（README.md、AGENTS.md）与仓库忽略规则（.gitignore 或 .git/info/exclude 覆盖缓存/工具链目录）。",
  "- dev-report 必须包含 `## 8. 构建与工具链`（8.1 源码/缓存边界、8.2 版本锁定、8.3 构建脚本目录与清理命令、8.4 网络边界、8.5 忽略规则与文档同步）；缺章节或关键要素校验 error；代码评审按 CR-18、测试按 TS-22 核对。",
].join("\n");

/**
 * Hard test-design thinking framework shared by the tester persona and the test-stage briefs.
 *
 * The tester must derive test conditions from the requirement and then walk the fixed catalogues
 * (M-01 … M-10, H-01 … H-22) row by row. "Not applicable" is allowed; silently skipping is not.
 * Kept as one string so the standard and simple-mode briefs cannot drift apart.
 */
const TEST_THINKING_FRAMEWORK_BRIEF = [
  "",
  "## 用例思考框架（硬性）",
  "1. 从需求与验收标准拆「可观察的判定点」（测试条件），再往下才是用例。",
  "2. 先按 M-01～M-10 逐条推导（验收/等价类/边界/判定表/状态迁移/场景/错误推测/组合/探索式/故障注入），再按 H-01～H-22 逐类发散，每类写 1–3 句「如果……会怎样」。",
  "3. 去重 + 按风险×频率排序，至少保留 1 条「低概率高后果」用例。",
  "4. 写覆盖矩阵与缺口（REQ→验收→TC→证据），并说明未覆盖项的风险。",
  "5. 冻结用例后再执行；执行中发现新场景只能新增用例并注明触发原因，不得静默改预期。",
  "**22 类启发式（H-01～H-22）与 10 种方法（M-01～M-10）都必须过一遍**，不适用就写理由；不同需求适用面不同，不要求每类都产出用例，但不允许跳过不写。测试计划按 {{checklistRange:TS}} 自检：§6 设计条目覆盖矩阵、§7 存在性/负向测试、§8.1/§8.2 逐行、§9 覆盖矩阵、§10 退出准则、§11 契约接线矩阵、§12 进程清收与泄漏检查、§13 异步生命周期与终态守卫缺一不可；界面类交付还必须有当前代码指纹下通过的 smoke 证据（TS-18）；缺陷回归按 TS-19 分层执行（局部修复先跑 targeted 受影响测试并通过，再全局验证一次；全局修复直接全局一次；同一修复轮次重复全局拒绝），触及执行路径或需求存在 NFR 指标时缺陷验证前须有当前指纹下通过的 nfr 证据；测试脚本按 TS-20 清理子进程/端口/临时文件并断言无残留；含连接/会话/异步生命周期的需求按 TS-21 覆盖终态守卫与迟到/重复/乱序事件用例并把真实连接层冒烟纳入回归；构建与工具链按 TS-22 验证：执行缓存清理命令（如 build/<script> -Clean）后重新构建成功、锁文件/工具链固定版本文件入库、缓存/工具链目录未入 git 索引且被忽略规则覆盖、构建阶段网络边界与运行时网络说明及文档一致。",
  "",
  "## 测试设计以设计条目为输入（硬性）",
  "- 测试设计必须从上游设计条目注册表出发（标准模式：clarification 的 REQ、design-p1 的 FP/TP、design-p2 的 MOD/IF/WB/DTC/接口契约字段与界面元素；简易模式：simple-design 的 REQ/FP/TP/MOD/契约项），先枚举全部设计条目再映射 TC；**覆盖矩阵缺任一条目 ID 即校验 error 并阻断 test_design 门禁**，不得只覆盖已实现部分。",
  "- 「设计存在但当前实现可能缺失」的条目（文件/模块存在、路由返回、资源可加载、字段/帧字段存在、界面元素可见、点击有响应）必须设计存在性/负向测试：缺实现时测试必须失败，不能省略。",
  "- 契约项（IF/字段/帧字段/界面元素）必须断言「生产端→传输帧→消费端」端到端链路并对应已有 TC；仅测构造函数/纯函数不算覆盖；设计要求无契约项时测试计划显式写「不适用：无接口/帧/界面字段」。",
  "- 未覆盖/未自动化/人工走查/无法测量条目不得只写进风险或默认转嫁验收人：测试报告必须有「计划 vs 实际执行」，未覆盖条目必须在「未覆盖/未自动化条目」逐条填升级ID（ESC-xxx），指向已由真人 `req_escalate(action=\"resolve\", acceptedItems=[...])` 解决并明确接受的记录，否则 testing/GA 门禁阻断。",
].join("\n");

/**
 * Evidence v2 / NFR evidence-gate addendum shared by stage briefs (TODO 25/51/53/54/56/58/59/62/64).
 * Checklists remain the authoritative item list; this is operator guidance.
 */
const EVIDENCE_V2_BRIEF =
  "证据 v2（新需求强制）：req_verify 记录 purpose/phase/runBy/execution 与结构化结果（JUnit/JSON/TAP/pytest/go-test-json；req_config 的 evidenceFormat/evidenceFormats 可配），同指纹失败后重跑必须带 rerunReason/rerunCategory 并写入报告「重跑记录」（禁止 best-of-N/quarantine 静默消除，重跑>3 需真人接受）；NFR 计划用八列测量方案（NFR-ID|场景|工作负载与数据|环境|测量口径|阈值与基线|执行映射|证据与判定，release-blocker/required 完整、observational 可轻量；性能/容量/资源需负载/环境/样本/聚合/预热，可靠性需故障注入/恢复目标/数据完整性，安全/隐私需负面反证，易用性需人工走查与接受），nfr 命令输出 NFR 测量 JSON（nfrId/value/unit/aggregate/sampleCount/threshold/environmentHash），插件按实测值+阈值独立复算（exit=0/自述 pass 不覆盖超阈值；environmentHash/planHash 变化使旧证据失效）；报告 §4 用七列（NFR-ID|实测值/分布|基线值/差值|阈值|环境摘要|证据ID|结论）并以当前指纹有效 nfr 证据为准，结论严格枚举（未通过/不通过/未达标不算通过）；release-blocker NFR 默认由测试角色独立复测，仅汇总开发证据须在报告「验证方式与范围裁剪」声明「仅证据汇总」并记录裁剪范围、授权 ESC acceptedItems（evidence-summary）与残余风险，不得写成独立验证通过；高风险可靠性/性能/兼容 release-blocker NFR 的 GA 需「上线后监控与回滚」（监控指标/告警阈值/观察期/回滚条件，或真人 post-release:<ID> 接受）；缺陷用 affectedNfrIds（开发 fix 提出、测试 verify 确认/补全；无法判定扩为全部相关/适用 NFR；性能/资源缺陷需同环境基线值+修复后值+回归预算），blocker/major 需 red-green（修复前 req_verify(scope=targeted, targets=[TC-x], defectId, phase=pre-fix) 失败证据 → 修复后同一 TC 通过 → 必需全局验证；无法自动复现登记 redGreenException）；测试计划含「执行环境与确定性」8 项；oracle 强度按 TS-34/TR-10/CR-19（弱 oracle 列 warning，不设统一覆盖率/变异硬阈值）。";

const STAGE_BRIEFS_RAW: Record<Stage, string> = {
  clarifying:
    "澄清功能与范围：向需求提出人提问，确认用户、场景、主流程、异常、边界、数据、权限、范围外、验收标准；必须产出可执行的功能原型（入口、步骤、输入/输出、错误示例）；必须按标准 NFR 分析表逐类判断适用性并给出目标/测量方法；必须识别状态/流程作为一阶段输入；产出 clarification.md 与 feasibility.md。技术栈（硬性要求）：提交澄清件前**必须**把「预期编码技术栈」作为阻塞问题用 req_question(action=\"add\") 问需求提出人（由主控转达），问题里给出 **2–4 个候选 + 1 个推荐项 + 推荐理由**；推荐项优先「沿用代码目录现有技术栈」（先读 pyproject.toml/package.json/go.mod/pom.xml/Cargo.toml 等判断），再给该场景最贴合的一到两个备选；答复原样记录到澄清件「技术栈与运行环境（需求提出人确认）」（技术栈、运行时版本、关键依赖、确认人、确认时间）。不得自行替需求提出人决定技术栈；未确认时不得进入设计阶段。问题示例：「预期编码技术栈：A 沿用现有 Python 3.11 标准库（推荐：与现有代码一致、零新增依赖）；B 引入 X 框架；C 其它（请说明）」。\n\n## 澄清角度（一般性要求）\n每个角度必须在澄清件 §9「澄清角度覆盖」给出结论与依据，或明确写「不适用：理由」；不得沉默跳过；提问时优先针对本需求真正有分歧/高风险的角度，但覆盖表必须完整。角度是提问的框架，不是替需求提出人回答；有分歧的必须转成 req_question 阻塞问题。\n- ANG-01 背景与业务目标：为什么做、要解决的痛点、成功度量（可量化则给指标与目标值，不可量化说明判定方式）。\n- ANG-02 用户与干系人：使用者、决策人、维护人、权限/角色边界。\n- ANG-03 功能需求与验收：REQ 列表、可判定验收标准、优先级（既有章节，引用即可）。\n- ANG-04 主流程与状态：正常路径、关键状态与转移、触发条件、跨阶段/跨角色衔接。\n- ANG-05 异常与边界：错误输入、边界值、并发/重复提交、超时、幂等、恢复。\n- ANG-06 数据：数据来源、字段/字典、量级、保留期、隐私与脱敏、删除/导出。\n- ANG-07 集成与外部依赖：外部系统/接口/第三方、接口契约、SLA、失败降级。\n- ANG-08 范围与非目标：本次做/不做（既有章节，引用即可）。\n- ANG-09 非功能指标：既有 NFR 表（16 类逐类适用性），引用即可。\n- ANG-10 环境与部署：运行时/平台/依赖、安装与升级方式、配置项、目录布局。\n- ANG-11 兼容与迁移：旧数据/旧接口/旧行为兼容、迁移步骤、回滚方式。\n- ANG-12 验收与上线：整体验收方式、验收人、试运行/灰度、上线判据、失败回滚标准。\n- ANG-13 约束：合规/许可/预算/时间/组织约束；无则写「不适用：理由」。\n- ANG-14 术语与歧义：关键术语定义、易混淆词、与既有系统的同名概念。\n\n## 范围框定（不做项必须按角度问）\n必须把「明确不做什么」也作为澄清产物穷尽框出，写进澄清件 §10「范围框定：候选能力清单」：\n1. 候选能力 ≥8 行（导入导出、批量操作、权限/多用户、加密、GUI、外部 API 集成、跨平台、迁移/回滚等），逐项判定「做/不做/下期」并写理由与关联（REQ-xxx / ANG-xx / 无）；判为不做/下期的能力必须同时出现在 §4 范围外。\n2. 不做项必须**按 ANG-01～ANG-14 逐个角度问需求提出人**，而不是只问一句「还有什么不做」：§10.1 表 14 行齐全，每行写具体不做项（多条用分号）或「不适用：理由」，内容至少 6 个字符，不能写「无/暂无/待定」；可在一次问答里合并多个角度，但覆盖表必须 14 行齐全。\n3. §4 范围外至少 5 条具体项（每行 ≥8 个字符，含相邻能力），不得写占位内容。\n角度追问示例：ANG-01 目标（本期不做的业务目标/场景？）、ANG-02 干系人（不支持哪些角色/权限？）、ANG-04 流程（不做哪些状态/分支？）、ANG-05 异常（不做哪些自动恢复/重试/降级？）、ANG-06 数据（不做导入/导出/批量/历史版本？）、ANG-07 集成（不接哪些外部系统？）、ANG-10 环境（不支持哪些平台/运行时？）、ANG-11 兼容（不做哪些旧版本兼容/迁移？）、ANG-12 上线（不做灰度/回滚/监控告警？）、ANG-13 约束（不申请哪些合规/许可/预算？）、ANG-14 术语（不引入哪些新概念/改名？）。",

  clarification_review:
    "评审澄清件与可行性：检查功能原型、范围、验收、NFR 分析表覆盖度与适用性理由、状态/流程输入、可行性、技术栈是否已由需求提出人确认并记录（CL-11）、澄清角度覆盖表 ANG-01～ANG-14 是否逐项有结论或「不适用：理由」（CL-12）、范围框定是否穷尽（§10 候选能力清单 ≥8 行且不做/下期项已写入 §4、§10.1 逐角度不做项 14 行齐全、§4 范围外 ≥5 条具体项，CL-13/CL-14）、界面类需求是否显式声明并在澄清件给出低保真界面示意图/页面流向图与界面元素清单（元素ID/区域/必需元素/状态/操作路径/目标视口，CL-15，清单 {{checklistRange:CL}}）；必须用结构化检查清单逐项给出证据（CL-13/CL-14 需引用 §10 表行，CL-15 需引用 §12 的图与元素清单表）、验收口径语义表是否逐条 REQ 填写判定入口/边界条件/反证条件/阈值归属且非占位（CL-16，缺失/占位即 error），不得空泛批准。",
  simple_design:
    "简易模式轻量合并设计：产出 simple-design（design-simple.md，建议 ≤200 行、15–30 分钟写完），覆盖澄清范围/验收/功能原型 + 最小设计要点（FP→TP 简明表、关键流程/状态（无状态要写理由）、模块/文件/接口要点）+ NFR 响应（≥4 类，有目标/测量/设计措施）+ 假设/风险 + 追踪/冻结声明。澄清角度：在 §1.1「澄清结论」逐项覆盖 ANG-01～ANG-14（结论或不适用+理由），不得沉默跳过。技术栈（硬性要求）：**必须先确认**——若需求与需求提出人答复未覆盖，通过主控向提出人补问（给出 2–4 个候选 + 1 个推荐项与理由），并把答复记录在 §1.1「技术栈（需求提出人确认）」（含确认人/确认时间）；不得默认沿用或自行选择；§5.3 的运行时/依赖/目录布局必须与 §1.1 一致。范围框定：§3 范围外至少 5 条具体不做项（每行 ≥8 个字符，含相邻能力），§1.1 必须按 ANG-01～ANG-14 逐角度记录提出人确认的不做项（每行有内容或「不适用：理由」），且不得把不做能力写进 §5.1 功能点。明确不做：标准模式的两阶段完整设计、DFX 七类细目、WB/DTC 用例集、逐接口错误码、完整状态机表。界面类需求（显式「界面类需求：是」或功能需求/功能原型含前端/GUI/页面/界面/浏览器/DOM/CSS/视口关键词）：必须在 §1.1 声明「界面类需求：是/否」，并在 §9 给界面示意图与元素清单（元素ID | 区域 | 必需元素 | 状态 | 操作路径 | 目标视口）、§10 给布局/状态要点（区域位置与层级、尺寸/栅格、最小视口、滚动、颜色/字体、状态样式 + 状态矩阵：状态 | 触发 | 界面表现 | 操作 | 下一状态）、§11 给界面元素映射表（UI-NNN | DOM选择器/CSS | 文件 | 接口字段/帧字段）与交付文件清单（文件路径 | 职责 | 对应元素/区域）；缺任一项校验 error（SM-12）。验收口径语义：必须新增 §12「验收口径语义」逐条 REQ 填写判定入口/边界条件/反证条件/阈值归属，不得写占位（SM-14，缺失/占位校验 error）。约束继承与新增：必须新增 §13「约束继承与新增」分区表（约束 | 分类（继承自基线/新增/待定） | 来源/依据），新增约束须标明来源或发起澄清，待定项非零须先 req_escalate 获真人裁决且不予带入下游（SM-13，缺分区/新增无来源/待定未裁决校验 error）。构建与工具链（IMP-0045）：必须新增 §14「构建与工具链」，写清自研源码与可重建依赖/工具链缓存的边界（源码与仓库根 build/ 构建脚本入库；依赖/工具链构建期下载、本地缓存可复用但不入库；缓存/工具链目录只留本地、按忽略规则排除，已入索引用 git rm --cached 移出且不删本地缓存）、可复现版本锁定（依赖锁文件入库、git 依赖固定提交或标签、工具链固定版本文件如 rust-toolchain.toml/.nvmrc）、仓库根构建脚本目录（如 build/）与缓存清理命令（如 build/<script> -Clean）、构建阶段网络边界与运行时是否依赖网络的说明、忽略规则与构建/开发文档（README.md、AGENTS.md）更新；缺章节或关键要素校验 error，代码评审按 CR-18、测试按 TS-22 核对。结构化补充（SM-15/16，简易模板裁剪）：§15 开放问题逐行关联 Q-xxx/ESC-xxx（未解决/未答/ESC 未接受 design-open:OQ-xxx 阻断，确无写「无」）；模块路径/职责/入口非占位；契约三端非空且引用存在；界面映射含关键操作与反例（或「反例：不适用：理由」）与真实交付文件。" + CHANGE_SCENARIO_BRIEF,
  simple_review:
    "简易评审（轻量统一评审）：核对范围与验收可判定、功能原型完整、FP→TP 与追踪矩阵一致、NFR ≥4 类且有目标/测量/设计措施、设计要点足以直接编码、§1.1 技术栈由需求提出人确认且与 §5.3 一致、SM-08 澄清角度覆盖（ANG-01～ANG-14 每项有结论或不适用+理由）、SM-09 范围外继承（§3 ⊇ 澄清结论不做项，或 ≥5 条具体不做项，且未把不做能力写进 §5.1）、SM-10 逐角度不做项（§1.1 按 ANG 记录提出人确认的不做项）、SM-11 变更影响（CR 打开时检查「## 变更影响」矩阵，且 §1.1/§5.3 已就地扩展既有模块与接口）、SM-12 界面类需求（声明「界面类需求：是/否」，并具备 §9 示意图与元素清单、§10 布局/状态矩阵、§11 元素映射表与交付文件清单）；不要求标准模式的 DFX/白盒细节。必须用结构化检查清单（{{checklistRange:SM}}）逐项给出证据（SM-09/SM-10 需引用 §1.1/§3 表行，SM-11 需引用「## 变更影响」表行，SM-12 需引用 §9～§11 的图表行，SM-13 需引用「约束继承与新增」表行，SM-14 需引用「验收口径语义」表行）；追加核对 §14「构建与工具链」（源码/缓存边界、版本锁定、构建脚本目录与清理命令、构建/运行时网络边界、忽略规则与文档更新；缺项或与实际仓库不符即提 major，IMP-0045/CR-18/TS-22）；核对 SM-15（模块路径/职责/入口非占位、§15 开放问题全部关联 Q/ESC 并已解决或确无）与 SM-16（界面类需求映射含关键操作/反例与真实交付文件）；批准时必须 feasibilityConfirmed=true。",
  design_p1:
    "基于澄清件、可行性与现有代码做第一阶段设计：功能点分解、现状与影响分析、原流程复用与改造分析（原流程/调用链、复用点、改造点、兼容/回归边界）、流程与状态设计（状态/事件/守卫/下一状态/动作）、DFX 设计（可靠性、性能、安全、可维护性、可测试性、可观测性、兼容性）、每个适用 NFR 指标的设计响应、功能测试点、追踪矩阵。不写代码级细节。技术栈来源＝澄清件 §技术栈与运行环境（需求提出人确认），必须遵循；若澄清件未记录，先向主控反馈补问提出人，不得自行决定或更换。界面类需求（澄清件声明或功能需求/功能原型命中界面关键词）：必须补 §11 界面线框、布局与状态矩阵（详细线框图/布局图含区域位置与层级、固定尺寸或栅格、最小视口、滚动策略、颜色/字体规范、状态样式；交互流程与状态矩阵表：状态 | 触发 | 界面表现 | 操作 | 下一状态，每状态可判定），缺任一校验 error（P1-12）。约束继承与新增（IMP-0017）：必须包含「约束继承与新增」分区表（约束 | 分类（继承自基线/新增/待定） | 来源/依据）；新增约束写明来源（REQ/ANG/Q-/ESC-/澄清件/提出人确认）或发起澄清；待定项非零须先通过 req_escalate 获真人裁决（resolved 且 acceptedItems 按精确键接受该项，来源列写出实际 ESC-NNN 并在「接受项键」列写出精确键；decision 不参与匹配）并在来源列注明 ESC-xxx，未裁决不得带入下游；缺分区、新增无来源、待定未裁决均校验 error（P1-13）。结构化代码引用（P1-14）：§3/§4 提供代码现状引用表（引用类型 | 路径 | 符号/入口 | 关系 | 目标（路径#符号） | 说明）与工具/降级表；existing 文件/符号必须真实存在，new 必须不存在，关系未验证记录降级；只写 grep/codegraph/read 工具名不通过；确无现有实现写「无现有实现：<理由>」。状态图与风险/DFX（P1-15）：显式声明 初始状态/终态/异常超时重复事件，同 current+event 迁移确定（或守卫+非确定说明），状态可达终态、终态不非法迁出且迟到事件有无操作/策略；§6 风险表（编号 | 风险/故障 | 影响 | 设计措施 | 验证方式 | 适用性）与 §7 七维度 DFX 表（维度 | 适用性 | 设计措施 | 关联 NFR-ID 或 RISK-NNN | 验证方式）逐行填写，不适用须具体理由；不再按关键词数量判定。" + CHANGE_SCENARIO_BRIEF,
  design_p1_review:
    "评审第一阶段设计：澄清人检查需求保真；一阶段评审人关注行为完整性（REQ/FP/TP 覆盖、状态/异常/边界、未知项、风险与 NFR 响应、可测性），不要求代码级模块/签名/实现细节（二阶段评审复核实现细节，分工不重复）；必须用结构化检查清单逐项给出证据。追加核对 P1-14：结构化代码现状/复用引用真实存在或「无现有实现：理由」、工具/降级记录可见；P1-15：风险表与 DFX 七维度结构化、状态图初态/终态/可达/终态迟到事件可判定。界面类需求追加核对 P1-12：有可验证的线框/布局图（区域位置与层级、尺寸/栅格、最小视口、滚动策略、颜色/字体规范、状态样式）与状态矩阵表（状态/触发/界面表现/操作/下一状态），缺图或状态不可判定即提 major。追加核对 P1-13（约束继承与新增）：设计件有「约束继承与新增」分区表（约束 | 分类（继承自基线/新增/待定） | 来源/依据）；新增约束有来源或已发起澄清；待定项非零须已通过 req_escalate 获真人裁决（resolved 且 acceptedItems 按精确键接受该项，来源列写出实际 ESC-NNN 并在「接受项键」列写出精确键；decision 不参与匹配），未裁决即提 major。CR 打开时追加核对 P1-11：设计件有「## 变更影响」矩阵，受影响的既有模块在正文中就地扩展（接口/状态/错误分支），而不是只在文末另起「新增模块」。",
  design_p2:
    "基于第一阶段设计与现有代码做代码级详细设计：模块/文件、接口、代码现状与影响分析、原流程改造设计（改造前后流程、变更点、数据/状态变化、兼容/回滚）、详细流程设计、状态转移细化、NFR/DFX 实现细化、错误码、配置、迁移、可观测性、白盒测试、开发视角功能测试、追踪矩阵。技术栈来源＝澄清件 §技术栈与运行环境（需求提出人确认），模块/依赖/运行时版本必须一致；若澄清件未记录，先向主控反馈补问，不得自行决定或更换；确需偏离必须写明理由并经评审。界面类需求：必须补 §3.2 界面元素映射表（澄清件界面元素清单的每个 UI-NNN 均映射到 DOM选择器/CSS、真实实现文件、接口字段/帧字段、状态；UI 元素不要重复写进 §3.1 契约表）与 §3.3 交付文件清单（真实相对文件路径 | 职责 | 对应元素/区域 UI-NNN）；缺映射/缺文件清单或因元素未映射校验 error（P2-12）。约束继承与新增（IMP-0017）：必须包含「约束继承与新增」分区表（约束 | 分类（继承自基线/新增/待定） | 来源/依据）；新增约束写明来源或发起澄清；待定项非零须先通过 req_escalate 获真人裁决并在来源列注明 ESC-xxx，未裁决不得带入下游；缺分区、新增无来源、待定未裁决均校验 error（P2-13）。写出的交付文件路径会在开发/代码评审/测试/GA 门禁与代码目录实际文件核对，缺失须由真人升级接受 file:<path> 或经变更流程改写设计。字段级契约/错误模型/兼容迁移（P2-14）：MOD 路径/职责/对应FP/入口或「无独立入口：理由」/白盒测试策略；IF 签名/入参/出参/错误码/可见性/错误模型/兼容策略/调用方式/消费端；WB/DTC 反证条件可观察（占位/空泛拒绝）；§12 兼容/迁移/配置/可观测性结构化表。契约父子/端点（P2-15）：IF→MOD、FIELD→IF、FRAME→IF/帧组、UI→FIELD/FRAME（或静态：理由）、WB→MOD、DTC→TP，三端非空。代码引用（P2-16）：§4/§5 结构化代码引用表+工具/降级表；受影响既有测试有依据；纯转发/声明式低风险模块才可写「无独立 WB：理由」（WB＝白盒测试，不是工作包）。状态与开放问题（P2-17）：状态细化与 P1 一致且标所属模块；§13 开放问题逐行关联 Q-xxx/ESC-xxx，未解决阻断，确无写「无」。构建与工具链（IMP-0045）：必须补 §15「构建与工具链」，写清自研源码与可重建依赖/工具链缓存的边界（源码与仓库根 build/ 构建脚本入库；依赖/工具链构建期下载、本地缓存可复用但不入库；缓存/工具链目录只留本地、按忽略规则排除，已入索引用 git rm --cached 移出且不删本地缓存）、可复现版本锁定（依赖锁文件入库、git 依赖固定提交或标签、工具链固定版本文件如 rust-toolchain.toml/.nvmrc）、仓库根构建脚本目录（如 build/）与缓存清理命令（如 build/<script> -Clean）、构建阶段网络边界与运行时是否依赖网络的说明、忽略规则与构建/开发文档（README.md、AGENTS.md）更新；缺章节或关键要素校验 error，代码评审按 CR-18、测试按 TS-22 核对。" + CHANGE_SCENARIO_BRIEF,
  design_p2_review:
    "评审第二阶段设计：一阶段设计人检查保真与偏差；二阶段评审人关注真实模块/接口/状态可实现性与副作用（MOD/IF 字段级契约、错误模型/兼容、状态细化、契约父子/三端、迁移/配置、代码引用验证、无独立 WB 豁免合理性），不复核一阶段已冻结的行为覆盖（除非发现与 P1 矛盾）；必须用结构化检查清单逐项给出证据。追加核对 P2-14：字段/错误模型/兼容迁移配置；P2-15：契约父子/类型/端点完整；P2-16：代码引用真实/受影响测试/WB 豁免；P2-17：状态一致与开放问题全部解决（未解决/未答/ESC 未精确接受 design-open:OQ-xxx 提 major）。界面类需求追加核对 P2-12：界面元素清单每个 UI-NNN 在映射表有 DOM/CSS/真实文件/接口字段/帧字段映射，交付文件清单列出真实相对路径且覆盖全部 UI-NNN，设计列出的交付文件足以支撑实现；缺映射/缺文件即提 major。追加核对 P2-13（约束继承与新增）：设计件有「约束继承与新增」分区表（约束 | 分类（继承自基线/新增/待定） | 来源/依据）；新增约束有来源或已发起澄清；待定项非零须已获真人裁决，未裁决即提 major。CR 打开时追加核对 P2-11：设计件有「## 变更影响」矩阵，受影响的既有 MOD 已就地修改（接口签名、字段、状态、错误分支、数据表），而不是只在文末新增模块。追加核对 §15「构建与工具链」（源码/缓存边界、版本锁定、构建脚本目录与清理命令、构建/运行时网络边界、忽略规则与文档更新；缺项或与实际仓库不符即提 major，IMP-0045/CR-18/TS-22）。",
  development:
    "按二阶段设计实现代码；先调用 req_dev_start 建/切分支并记录基线；编写开发视角单测与功能测试；源码完成后用 req_artifact(kind=agents-guide) 交付代码目录根 AGENTS.md（覆盖架构/插件契约/目录入口/构建测试/编码约束/扩展点）；提交所有代码（含 AGENTS.md）；调用 req_verify 跑构建/单测/功能测试；产出 dev-report。界面类需求或含前端/静态资源变更（diff 中 html/css/js/jsx/tsx/vue/svelte，或设计声明的交付文件/前端目录文件）时**必须**：主控用 req_config(commands={smoke:\"...\"}) 配置界面冒烟命令（package.json 有 test:smoke/smoke 脚本会自动探测），开发/测试用 req_verify(names=[\"smoke\"]) 产出当前代码指纹下 exit=0 的 smoke 证据；命令/日志协议：启动真实服务后 GET 页面并输出 SMOKE_HTTP_OK url=... status=200 mime=...，逐个解析页面引用的静态资源并输出 SMOKE_ASSET_OK url=... status=200 mime=... bytes=<n>，汇总输出 SMOKE_ASSETS_OK count=<n>（与明细行数一致），有浏览器时用无头浏览器按 1280x800 渲染并至少驱动一次关键交互输出 SMOKE_BROWSER_OK viewport=1280x800 interaction=<动作>；环境无浏览器时前两层仍须执行，并通过 req_escalate(action=\"resolve\", acceptedItems=[\"smoke:browser\"]) 由真人明确接受真实渲染风险，否则 development/code_review/testing/GA 门禁阻断。设计声明的必需交付文件（MOD 路径、界面元素映射文件、交付文件清单）必须真实存在于代码目录且非空；缺失不得静默省略，须实现，或由真人 req_escalate(action=\"resolve\", acceptedItems=[\"file:<path>\"]) 接受 / 走变更流程改写设计。" +
    EVIDENCE_V2_BRIEF +
    ARCHITECTURE_QUALITY_BRIEF +
    BUILD_TOOLCHAIN_DEVELOPMENT_BRIEF,
  code_review:
    "评审 base..head 代码与开发测试：需求/设计保真、正确性、边界、测试、安全、错误处理、可维护性、范围蔓延；按 {{checklistRange:CR}} 逐项给出可核查证据；CR-11～CR-13（内聚/耦合/复用）必须引用 dev-report §7「架构与复用」的具体行（模块/职责与行数、依赖方向、复用文件:行号、重复实现检查），只写「合理/已检查」不算证据；CR-14 逐项核对设计声明的接口字段/帧字段/界面元素是否实现并断言了生产端→传输帧→消费端链路（仅测构造函数/纯函数不算覆盖，未接线即阻断）；CR-15 核对界面类/前端变更交付的 smoke 证据（当前代码指纹、exit=0、SMOKE_HTTP_OK/SMOKE_ASSETS_OK/逐资源 SMOKE_ASSET_OK；有浏览器时 SMOKE_BROWSER_OK 1280x800+关键交互，无浏览器时真人 acceptedItems 接受 smoke:browser），仅有源码静态断言不算；CR-16 核对设计与实现文件清单一致：设计声明的必需交付文件均存在于代码目录且非空，界面元素/接口条目均映射到实现文件与测试，缺失未获真人接受（file:<path>）即阻断；CR-17 核对检视范围（新需求：产品源码 + 构建/工具脚本 + 构建/工具配置 + 依赖清单与锁文件，各自独立类别；旧需求 legacy 按旧范围并 warning）：评审材料 diff 不含测试源码/第三方/构建产物/证据/文档，排除项已在「已排除的第三方/非源码交付件」段落列明，范围外变更不使评审失效而范围内（含构建脚本/配置/锁文件）变更会使评审失效，设计文件清单外的产品源码改动已阻断或获 acceptedItems(scope:<path>) 接受，设计注册表解析错误 fail-closed；CR-18 核对构建与工具链原则：自研源码与可重建依赖/工具链缓存分界（源码与仓库根 build/ 构建脚本入库；缓存/工具链目录只留本地、按忽略规则排除、已入索引用 git rm --cached 移出且不删本地缓存）、版本锁定（锁文件入库、git 依赖固定 commit/tag、工具链固定版本文件如 .nvmrc/rust-toolchain.toml）、构建脚本目录（build/）与缓存清理命令（build/<script> -Clean）真实可执行且清理不删源码/锁文件、构建阶段网络边界与运行时网络说明、忽略规则与构建/开发文档（README.md、AGENTS.md）已同步，且与 dev-report §8 一致；给出结构化意见。" +
    EVIDENCE_V2_BRIEF,
  test_design:
    "从测试视角独立设计功能测试与 NFR 验证方案；先独立设计，再对照 P2 用例写差异；**测试设计以设计条目注册表为输入**（clarification 的 REQ、design-p1 的 FP/TP、design-p2 的 MOD/IF/WB/DTC/接口契约字段与界面元素），产出 test-plan：§6 设计条目覆盖矩阵（全部条目逐条覆盖，缺项阻断）、§7 存在性/负向测试、§8.1 M-01～M-10 逐条过一遍、§8.2 H-01～H-22 逐类过一遍、§9 覆盖矩阵与缺口、§10 退出准则与风险、§11 契约接线矩阵（生产端→传输帧→消费端，全部契约项，无则写不适用）；覆盖矩阵缺项/缺存在性测试/缺契约接线一律 error 阻断；界面类交付还须把真实入口冒烟（smoke 命令：HTTP 页面/静态资源断言、浏览器渲染与关键交互）纳入测试执行证据，仅源码静态断言不算覆盖（TS-18）；测试计划必须有 §12「进程清收与泄漏检查」（子进程/端口/临时文件清理与无残留断言，TS-20）与 §13「异步生命周期与终态守卫」（含连接/会话/异步生命周期时覆盖迟到/重复/乱序事件 TC 并纳入真实连接层冒烟回归，TS-21；不适用写理由）；测试计划必须包含构建与工具链验证（TS-22：缓存清理命令可执行且清理后可重新构建、锁文件/工具链固定版本文件入库、git 依赖固定 commit/tag、缓存/工具链目录未入 git 索引且被忽略规则覆盖、构建阶段网络边界与运行时网络说明及文档一致），并在测试执行时真实运行清理与重建验证；在测试目录编写自动化测试代码。" +
    EVIDENCE_V2_BRIEF +
    TEST_THINKING_FRAMEWORK_BRIEF,
  test_code_review:
    "对测试角色新增的自动化测试代码做轻量评审：可读性、可维护性、断言质量、不修改产品代码、覆盖关键场景；按 {{checklistRange:TR}} 逐项给出证据，必须按设计清单（测试计划 §6 设计条目覆盖矩阵、§7 存在性/负向测试、§11 契约接线矩阵）核对，不允许只审已实现部分；TR-06 核对全部契约接线项（IF/字段/帧字段/界面元素的生产端→传输帧→消费端）与全部设计条目均被覆盖；TR-07 核对测试代码检视范围仅测试源码交付件，排除项已在「已排除的第三方/非源码交付件」段落列明，产品源码改动路径单列供核对。" +
    EVIDENCE_V2_BRIEF,
  testing:
    "执行功能回归与 NFR 验证；记录每条用例结果与证据；提缺陷；开发修复后回归验证；所有缺陷闭环后产出 test-report。执行冻结后的用例：发现新场景只能新增用例并注明触发原因。缺陷回归分层（TS-19）：局部修复（req_defect(action=\"fix\", impactScope=\"local\", affectedTests=[...])）必须先用 req_verify(scope=\"targeted\", targets=[...]) 跑通过的受影响测试（覆盖 linkedCase/affectedTests），再执行一次全局验证（functional/test）；全局修复直接全局一次；同一修复轮次（fixedAt+当前指纹）重复全局验证会被拒绝，需重新修复进入新一轮。test-report 必须有「计划 vs 实际执行」（列出测试计划全部 TC 的计划/实际结果与证据 ID）、「未覆盖/未自动化条目」与「缺陷回归验证」章节（缺陷/影响面/局部证据/全局证据（每轮一次）/说明）；未覆盖/未自动化/人工走查/无法测量条目必须逐条填升级ID（ESC-xxx）指向已由真人 req_escalate(action=\"resolve\", acceptedItems=[...]) 解决并明确接受的记录，否则 testing/GA 门禁阻断；不得只写进风险或转嫁验收人。界面类/含前端静态资源变更的交付必须有当前代码指纹下通过的 smoke 证据（req_verify(names=[\"smoke\"])；日志含 SMOKE_HTTP_OK/SMOKE_ASSETS_OK/逐资源 SMOKE_ASSET_OK；有浏览器时 SMOKE_BROWSER_OK viewport=1280x800 interaction=...；无浏览器时须有真人 acceptedItems 接受 smoke:browser），否则 testing/GA 门禁阻断；设计声明的交付文件缺失且未获真人 file:<path> 接受也阻断。测试脚本须清理自身子进程/端口/临时文件并断言无残留（TS-20，报告 §10）；含连接/会话/异步生命周期的需求须覆盖终态守卫与迟到/重复/乱序事件并把真实连接层冒烟纳入回归（TS-21，报告 §11）；构建与工具链按 TS-22 验证并记录结果：实际执行缓存清理命令（如 build/<script> -Clean）成功且清理后重新构建通过、依赖锁文件与工具链固定版本文件已入库且 git 依赖固定 commit/tag、node_modules/、.rust/ 等缓存/工具链目录未入 git 索引且被忽略规则覆盖、构建阶段网络边界与运行时网络说明与 dev-report §8 一致、构建/开发文档与 AGENTS.md 已同步；缺陷触及执行路径或需求存在 NFR 指标时，缺陷验证前须有当前代码指纹下通过、修复后的 nfr 证据（req_verify(names=[\"nfr\"])），否则 req_defect(action=\"verify\") 被拒绝（IMP-0038）。" +
    EVIDENCE_V2_BRIEF +
    TEST_THINKING_FRAMEWORK_BRIEF,
  ga_analysis:
    "GA 通用改进分析：只提取与项目无关的通用原因与插件改进项；不写项目复盘；通过 req_improvement 提交 0..10 条。提交前对照材料中的已有通用改进项清单，同属一个通用模式时用 mergeInto 合并到已有条目，不要新建编号。",
  ga: "生成 GA 交付说明并冻结需求。",
  cancelled: "需求已取消。",
};

/**
 * Simple-mode overrides for stage briefs that would otherwise name standard-mode deliverables.
 *
 * Every other stage reuses `STAGE_BRIEFS` unchanged; the standard-mode text stays byte-identical.
 */
const STAGE_BRIEFS_SIMPLE_RAW: Partial<Record<Stage, string>> = {
  development:
    "按简易设计（design-simple.md，FP→TP 与设计要点）实现代码；先调用 req_dev_start 建/切分支并记录基线；编写开发视角单测与功能测试；源码完成后用 req_artifact(kind=agents-guide) 交付代码目录根 AGENTS.md（覆盖架构/插件契约/目录入口/构建测试/编码约束/扩展点）；提交所有代码（含 AGENTS.md）；调用 req_verify 跑构建/单测/功能测试；产出 dev-report。界面类需求（简易设计「界面类需求：是」或功能需求/功能原型命中界面关键词）或含前端/静态资源变更时**必须**：req_config 配置 smoke 命令并用 req_verify(names=[\"smoke\"]) 产出当前代码指纹下 exit=0 的 smoke 证据，日志按协议输出 SMOKE_HTTP_OK / 逐资源 SMOKE_ASSET_OK / SMOKE_ASSETS_OK，有浏览器时 SMOKE_BROWSER_OK viewport=1280x800 interaction=...，无浏览器时须由真人 req_escalate(action=\"resolve\", acceptedItems=[\"smoke:browser\"]) 接受真实渲染风险；否则 development/code_review/testing/GA 门禁阻断。简易设计声明的必需交付文件（模块/文件表、§11 交付文件清单与界面元素映射文件）必须真实存在且非空，缺失须实现或由真人接受 file:<path> / 走变更流程。" +
    EVIDENCE_V2_BRIEF +
    ARCHITECTURE_QUALITY_BRIEF +
    BUILD_TOOLCHAIN_DEVELOPMENT_BRIEF,
  test_design:
    "从测试视角独立设计功能测试与 NFR 验证方案；先独立设计，再与开发视角用例（简易设计 simple-design 的 FP→TP）对照写差异；**测试设计以设计条目注册表为输入**（simple-design 的 REQ/FP/TP/MOD/接口契约字段与界面元素），产出 test-plan：§6 设计条目覆盖矩阵（全部条目逐条覆盖，缺项阻断）、§7 存在性/负向测试、§8.1 M-01～M-10 逐条过一遍、§8.2 H-01～H-22 逐类过一遍、§9 覆盖矩阵与缺口、§10 退出准则与风险、§11 契约接线矩阵（生产端→传输帧→消费端，全部契约项，无则写不适用）；覆盖矩阵缺项/缺存在性测试/缺契约接线一律 error 阻断；界面类交付还须把真实入口冒烟（smoke 命令：HTTP 页面/静态资源断言、浏览器渲染与关键交互）纳入测试执行证据，仅源码静态断言不算覆盖（TS-18）；测试计划必须包含构建与工具链验证（TS-22：缓存清理命令可执行且清理后可重新构建、锁文件/工具链固定版本文件入库、缓存/工具链目录未入 git 索引且被忽略规则覆盖、网络边界与文档一致），并在测试执行时真实运行清理与重建验证；在测试目录编写自动化测试代码。" +
    EVIDENCE_V2_BRIEF +
    TEST_THINKING_FRAMEWORK_BRIEF,
};

// ------------------------------------------------ test design isolation / implementation briefs
/**
 * Brief for the isolated `req-tester` (design-isolation assignment): the same role/preset, but the
 * plugin applies a Host tool-layer policy (restrict/guard + getAll verification). No local paths.
 */
export const TEST_DESIGN_ISOLATION_BRIEF = expandChecklistPlaceholders(
  "从测试视角独立设计功能测试与 NFR 验证方案（design-isolation assignment）：你没有任何文件、搜索、命令、写入、提问或子代理工具（插件在 Host 工具层施加 restrict/guard 并用 getAll 校验）；**唯一信息源是通过 req_test_basis 交付的设计侧材料**（原始需求、澄清问答、可行性、澄清/设计件、设计条目注册表、设计测试点目录 TDP、验收口径语义、NFR、契约/UI、约束继承、范围外、技术栈、设计冻结状态）；不含源码/测试代码/git diff/dev-report/agents-guide/证据/test-report/缺陷记录。\n\n步骤：①先调用 req_test_basis 取完全部页面（缺页/材料变化会被拒绝）；②按 TDP 目录设计 TC：设计测试点列列出具体 TDP-NNN（禁止通配符），每个 TDP 至少 1 个 TC，每个 TC 映射 ≥2 个 TDP 时必须在步骤/oracle 文本中锚定各自来源或具体 token；③正向 oracle 与反向/边界 oracle 必须可判定（禁止「通过/正常/OK/符合预期/已实现」等占位；automated 需可观察锚点+谓词；contract/delivery-file/error-boundary/state-transition 的反向 oracle 必须写失败信号）；④证据模式 automated/manual/review 合法；⑤计划 §1「独立设计」写设计依据、设计测试点目录摘要 sha256=<catalog digest 前缀>、设计侧材料摘要 sha256=<req_test_basis 头部材料摘要>；⑥§6 设计条目覆盖矩阵、§7 存在性/负向测试、§11 契约接线矩阵、§12/§13 照旧；不覆盖已实现部分之外的设计条目一律阻断；⑦用 req_artifact(kind=test-plan) 提交（提交即冻结并释放隔离策略、关闭本 assignment 进入测试实现子阶段）。\n\n隔离纪律：不得读取/推测实现；不可判定的设计点回报主控（不得自行调用 ask_user_question/req_question/req_escalate/req_scope_confirm，这些工具已被策略拒绝），由主控作为 live root Agent 发起确认后再投递材料；不要调用 req_status/req_brief/req_review_input 等非白名单工具。检查清单：{{checklistRange:TS}}（TS-23 自查隔离设计与强 oracle）。",
);

/** Brief for the same `req-tester` in the test-implementation assignment (normal tools, frozen plan). */
export const TEST_DESIGN_IMPLEMENTATION_BRIEF = expandChecklistPlaceholders(
  "测试计划已由 design-isolation assignment 冻结：你只能按冻结计划编写测试代码并执行。**不得修改 test-plan**（提交会被拒绝；如需修改由主控 req_test_design(reopen_plan)）；测试代码必须以稳定约定映射 TC-ID（测试名/describe/函数名/紧邻注释含 TC-xxx，或维护 test/tc-map.json），每个冻结 TC 至少映射一个测试，一个测试条目只能有一个主 TC；按 TDP/设计 oracle 断言（正向与反向/边界 oracle 强度不得弱于计划），不得改成实现现状的断言、不得引用 dev-report/实现解释，不得删除/跳过冻结 TC；执行中发现新场景只写进 testing 阶段 test-report「实现补充用例」（SUP-NNN，append-only，含来源/关联/结果/有效 EV），不得替代冻结 TC；测试报告须含「计划 vs 实际执行」（TC｜计划｜实际结果｜证据ID｜证据映射/说明｜升级ID｜接受项键）、严格最终结论（PASS/通过 或 FAIL/不通过）、每个冻结 TC 的有效 EV（存在/非 baseline/exit=0/当前指纹/kind 合法/能映射该 TC）与「## 12. 实现补充用例」。检查清单：{{checklistRange:TS}}（TS-24/TS-25 自查冻结计划未被改与证据映射）。",
);

/** Expand `{{checklistRange:XX}}` tokens using the generated checklist ranges. */
function expandRangeMap<T extends Record<string, string>>(map: T): T {
  return Object.fromEntries(
    Object.entries(map).map(([key, value]) => [key, expandChecklistPlaceholders(value)]),
  ) as T;
}

export const STAGE_BRIEFS: Record<Stage, string> = expandRangeMap(STAGE_BRIEFS_RAW);
export const STAGE_BRIEFS_SIMPLE: Partial<Record<Stage, string>> = expandRangeMap(STAGE_BRIEFS_SIMPLE_RAW);

// ------------------------------------------------------------ test design isolation (TODO 44/46)
/** The single source of the tool-layer policy for the design-isolation assignment (no new role/preset). */
export const TEST_DESIGN_ISOLATION_TOOL_POLICY = {
  version: 1,
  inheritedAllow: ["todo"],
  pluginAllow: ["req_test_basis", "req_artifact", "todo"],
  pluginArtifactKinds: { req_artifact: ["test-plan"] },
  knownInheritedBlocked: [
    "read",
    "read_image",
    "write",
    "edit",
    "glob",
    "grep",
    "pwsh",
    "bash",
    "shell",
    "jobs",
    "ask_user_question",
    "subagent",
  ],
} as const;

/** True when the requirement uses the enforced test-design isolation (new requirements only). */
export function testDesignIsolationEnforced(
  state: Pick<RequirementState, "testDesignIsolation"> | undefined,
): boolean {
  return state?.testDesignIsolation === "enforced";
}

/** The test-design sub phase: enforced requirements infer it when the field is missing. */
export function testDesignPhaseFor(
  state: Pick<RequirementState, "testDesignIsolation" | "testDesignPhase" | "artifacts">,
): TestDesignPhase | "legacy" {
  if (!testDesignIsolationEnforced(state)) return "legacy";
  if (state.testDesignPhase === "design-isolation" || state.testDesignPhase === "test-implementation") {
    return state.testDesignPhase;
  }
  return state.artifacts?.["test-plan"] ? "test-implementation" : "design-isolation";
}
