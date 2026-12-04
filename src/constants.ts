import type { ArtifactKind, Role, Stage } from "./types.js";

export const PLUGIN_ID = "opencode-requirement";
export const PLUGIN_VERSION = "0.2.0";
export const SCHEMA_VERSION = 1;

/**
 * Marker appended to the generated repository-root `AGENTS.md`, so the plugin recognises its own
 * file (and the gate can compare content while ignoring this marker line).
 */
export const AGENTS_MARKER = "<!-- generated-by: opencode-requirement-plugin -->";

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
  nextHotfix?: Stage;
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
    nextHotfix: "design_p1",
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

export const TEMPLATES: Record<string, string> = {
  clarification: `# 需求澄清：<标题>

## 1. 背景与目标

说明业务背景、目标用户、要解决的问题。

## 2. 功能需求

| ID | 功能描述 | 验收标准 | 优先级 |
|---|---|---|---|
| REQ-001 | 描述一个可交付的功能 | 可观察、可判定的验收标准 | P0 |

## 3. 范围内

- REQ-001 ...

## 4. 范围外（明确不做）

- 不实现与本需求无关的相邻功能（如批量运算、数组或矩阵运算）。
- 不做批量操作、导入导出、历史版本与结果持久化。
- 不提供 GUI 或命令行交互界面，只保留既有调用方式。
- 不做多用户权限、加密、外部 API 集成与第三方系统对接。
- 不做跨平台打包、安装器与旧版本数据迁移/回滚。
- 不做灰度发布、监控告警与自动故障恢复。

## 5. 假设与依赖

- 列出已经确认的假设和外部依赖。

## 6. 功能原型

### 6.1 入口与角色

说明用户从哪里进入、谁是操作者、前置条件是什么。

### 6.2 操作步骤

1. 用户执行什么操作。
2. 系统如何响应。
3. 用户如何得到结果。

### 6.3 输入/输出示例

输入：
- 命令或操作：例如 node cli.js --input "..." 
- 数据/参数：例如 a、b

输出：
- 用户看到的结果或生成的产物。

### 6.4 错误与边界示例

- 空输入、非法参数、缺少依赖、失败退出码等。

## 7. 非功能指标

| 类别 | 指标 | 目标值 | 测量方法 | 适用性/理由 | 优先级 |
|---|---|---|---|---|---|
| 性能/容量 | 单次操作耗时 | 例如 < 2s | 命令行计时 | 适用：交互式使用 | P1 |
| 可用性/可靠性 | 失败恢复 | 失败不损坏已有产物 | 故障注入/重跑 | 适用：本地工具 | P1 |
| 安全 | 输入校验 | 非法输入被拒绝 | 负面用例 | 适用：执行生成代码 | P1 |
| 可维护性 | 插件边界 | 新增能力不改内核 | 代码评审 | 适用：插件化目标 | P1 |
| 可测试性 | 可注入依赖 | 核心可单元测试 | 测试设计评审 | 适用：验证流水线 | P1 |
| 可观测性 | 阶段结果 | 每阶段有 plugin/stage/ok | 运行输出 | 适用：排障 | P1 |
| 兼容性 | 运行环境 | 声明支持的运行时版本 | 环境矩阵 | 适用：本地运行 | P2 |
| 易用性/可访问性 | 错误提示 | 错误包含下一步建议 | 人工检查 | 适用：CLI 使用 | P2 |

标准类别还包括：可扩展性、隐私/数据保护、合规、可移植性/部署、本地化/国际化、数据保留/备份、成本/资源、运维/可操作性。请按实际需求补充行，并将不适用项写成“不适用：理由”。

## 8. 技术栈与运行环境（需求提出人确认）

- 技术栈：<需求提出人确认的技术栈，例如 Python 3.11 标准库>
- 运行时版本：<例如 Python 3.11 / Node 24>
- 关键依赖：<例如 无新增依赖，或 X 框架 1.2>
- 确认人：<需求提出人>
- 确认时间：<YYYY-MM-DD>

> 本口径由需求提出人确认；未确认时不得进入设计阶段。设计/开发阶段必须遵循此处口径，偏离必须写明理由并经评审。

## 9. 澄清角度覆盖（逐项回答或写「不适用：理由」）

| 角度 | 结论与依据 | 提问编号 |
|---|---|---|
| ANG-01 背景与业务目标 | … | Q-001 / 不适用：… |
| ANG-02 用户与干系人 | … | Q-001 / 不适用：… |
| ANG-03 功能需求与验收 | … | Q-001 / 不适用：… |
| ANG-04 主流程与状态 | … | Q-001 / 不适用：… |
| ANG-05 异常与边界 | … | Q-001 / 不适用：… |
| ANG-06 数据 | … | Q-001 / 不适用：… |
| ANG-07 集成与外部依赖 | … | Q-001 / 不适用：… |
| ANG-08 范围与非目标 | … | Q-001 / 不适用：… |
| ANG-09 非功能指标 | … | Q-001 / 不适用：… |
| ANG-10 环境与部署 | … | Q-001 / 不适用：… |
| ANG-11 兼容与迁移 | … | Q-001 / 不适用：… |
| ANG-12 验收与上线 | … | Q-001 / 不适用：… |
| ANG-13 约束 | … | Q-001 / 不适用：… |
| ANG-14 术语与歧义 | … | Q-001 / 不适用：… |

本表由澄清人填写；与需求提出人确认后的结论为准。

## 10. 范围框定：候选能力清单

| 候选能力 | 判定（做/不做/下期） | 理由 | 关联（REQ-xxx / ANG-xx / 无） |
|---|---|---|---|
| 导入导出 | 不做 | 本期只做单次计算，不引入文件与批量数据通道 | ANG-06 |
| 批量操作 | 不做 | 单次调用即可，无需批量 | ANG-06 |
| 权限/多用户 | 不做 | 调用方为单用户开发者，无权限模型 | ANG-02 |
| 加密 | 不做 | 仅处理入参数字，无敏感数据落盘 | 无 |
| GUI | 不做 | 以函数/命令方式使用，不做界面 | 无 |
| 外部 API 集成 | 不做 | 无外部系统与第三方对接需求 | ANG-07 |
| 跨平台 | 下期 | 本期随现有运行时发布，跨平台打包下期评估 | ANG-10 |
| 迁移/回滚 | 下期 | 新增能力无旧数据，迁移与回滚下期评估 | ANG-11 |

> 候选能力由需求原文与 ANG-04/05/06/07/10/11 派生；**判定为不做/下期的，必须同时出现在 §4 范围外**。

### 10.1 按角度的不做项（ANG-01～ANG-14）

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

追问示例（每个角度至少向需求提出人确认一次，可在一次问答里合并多个角度，但本表必须 14 行齐全）：
- ANG-01 目标：本期不做的业务目标/场景？
- ANG-02 干系人：不支持哪些角色/权限？不做多用户吗？
- ANG-03 功能验收：哪些验收增强项本期不做？
- ANG-04 流程：不做哪些状态/分支？不做跨角色衔接吗？
- ANG-05 异常：不做哪些自动恢复/重试/降级？
- ANG-06 数据：不做导入/导出/批量/历史版本/保留期策略？
- ANG-07 集成：本期不接哪些外部系统/协议？
- ANG-08 范围：哪些相邻能力明确不在本期？
- ANG-09 非功能：不承诺哪些指标或量级？
- ANG-10 环境：不支持哪些平台/运行时版本？不做安装器/容器化？
- ANG-11 兼容：不做哪些旧版本兼容/迁移？
- ANG-12 上线：不做灰度/回滚/监控告警？
- ANG-13 约束：不申请哪些合规/许可/预算？
- ANG-14 术语：不引入哪些新概念/改名？

## 11. 范围冻结声明

本澄清件经需求提出人确认后冻结；后续变更必须走 CR。
`,
  feasibility: `# 可行性评估

## 1. 结论
可行 / 有条件可行 / 不可行

## 2. 依据
- 说明判断依据。

## 3. 前置条件
- 有条件可行时必须列出条件；可行时写“无”。

## 4. 风险与应对
- 列出风险与应对措施。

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

## 4. 原流程复用与改造分析

说明本需求是否复用或修改现有代码流程。必须给出原流程/调用链、现有实现或入口、复用/改造/新建的判断、改造点、兼容与回归边界，并附工具证据（ci_codegraph_explore/query/impact、ci_ast_search）或回退说明；没有现有流程时，明确写“无复用/无改造”及理由。

| 原流程 | 现有实现/入口 | 处理方式（复用/改造/新建） | 改造点 | 兼容/回归 |
|---|---|---|---|---|
| 现有调用链步骤 | 文件/符号/入口 | 复用 / 改造 / 新建 | 需要改动的文件或符号 | 兼容性/回归范围 |

## 5. 流程与状态设计

### 5.1 流程说明

说明主流程、异常流程、边界与关键状态。

### 5.2 状态转移

| 当前状态 | 事件 | 守卫 | 下一状态 | 动作 |
|---|---|---|---|---|
| 初始 | 收到输入 | 输入非空 | 处理中 | 解析输入 |
| 处理中 | 生成成功 | 校验通过 | 已完成 | 输出结果 |
| 处理中 | 生成失败 | 校验失败 | 失败 | 返回错误 |

如果确实没有状态转移，写“无状态转移：理由”，但仍需说明流程。

## 6. 可靠性设计

### 6.1 故障模式与影响

| 故障模式 | 触发条件 | 影响 | 检测 | 缓解 | 恢复 |
|---|---|---|---|---|---|
| 示例 | 触发条件 | 影响 | 检测方式 | 缓解措施 | 恢复方式 |

### 6.2 重试/超时/幂等/降级/一致性

逐项说明重试、超时、幂等、降级、一致性。

### 6.3 安全与可观测性

说明输入校验、权限、敏感数据、日志、错误上下文与可观测性。

## 7. DFX 设计

### 7.1 可靠性/可用性

说明故障隔离、恢复、降级。

### 7.2 性能/容量

说明时间复杂度、资源上限、容量边界。

### 7.3 安全/隐私

说明输入校验、权限、敏感数据、信任边界。

### 7.4 可维护性

说明模块边界、插件契约、扩展方式。

### 7.5 可测试性

说明依赖注入、可观测状态、测试替身。

### 7.6 可观测性

说明日志、阶段结果、错误上下文。

### 7.7 兼容性/可移植性

说明运行时、平台、依赖与迁移。

### 7.8 NFR/DFX 设计响应

| 指标 | 设计措施 | 验证方式 |
|---|---|---|
| 澄清件中的每个适用 NFR 指标 | 对应设计措施 | 测试或测量方式 |

## 8. 功能测试点

| ID | 对应FP | 前置条件 | 步骤 | 预期结果 |
|---|---|---|---|---|
| TP-001 | FP-001 | 前置条件 | 测试步骤 | 预期结果 |

## 9. 追踪矩阵

- REQ-001 → FP-001 → TP-001
- NFR 指标 → DFX 设计 → 验证方式

## 10. 明确不涉及代码级实现

本阶段只做功能、流程/状态、可靠性、DFX 与测试点设计，不写代码级细节。
`,
  "design-p2": `# 第二阶段需求设计

## 1. 设计范围与输入

引用澄清件与一阶段设计的版本/哈希。

## 2. 模块与文件清单

| ID | 路径 | 职责 | 对应FP |
|---|---|---|---|
| MOD-001 | src/... | 模块职责 | FP-001 |

## 3. 接口设计

| ID | 模块 | 签名 | 入参 | 出参 | 错误码 |
|---|---|---|---|---|---|
| IF-001 | MOD-001 | 函数签名 | 入参 | 出参 | 错误码 |

## 4. 代码现状与影响分析

说明现有调用方、被调用方、受影响测试、受影响模块/文件，以及使用的工具（ci_codegraph_impact、ci_codegraph_explore、ci_ast_search）与结论；不可用时说明回退原因。

## 5. 原流程改造设计

说明现有流程如何被改造。必须给出改造前流程/调用链、现有实现或入口、改造后流程、变更点（文件/符号）、数据/状态变化、兼容/回滚与回归影响，并附工具证据或回退说明；没有现有流程时，明确写“无原流程改造”及理由。

| 原流程步骤 | 现有实现/入口 | 改造后流程 | 变更点（文件/符号） | 数据/状态变化 | 兼容/回滚 |
|---|---|---|---|---|---|
| 现有调用链步骤 | 文件/符号/入口 | 改造后的调用顺序 | 需要改动的文件或符号 | 数据/状态如何变化 | 兼容性与回滚方式 |

## 6. 详细流程设计

### 6.1 主流程

按步骤说明调用顺序、数据流与结果。

### 6.2 异常流程

说明每个失败点、错误类型、退出/回滚。

### 6.3 边界流程

说明空输入、非法值、极值、超时、重复调用。

### 6.4 调用与数据流

说明模块之间如何调用、共享哪些数据。

### 6.5 时序/并发/超时

说明并发、幂等、超时与竞态处理。

## 7. 状态转移细化

| 当前状态 | 事件 | 守卫 | 处理 | 下一状态 | 副作用/错误 |
|---|---|---|---|---|---|
| 初始 | 收到输入 | 输入非空 | 解析输入 | 处理中 | 无 |
| 处理中 | 生成成功 | 校验通过 | 输出结果 | 已完成 | 写文件 |
| 处理中 | 生成失败 | 校验失败 | 返回错误 | 失败 | 错误对象 |

必须覆盖一阶段列出的每个状态/事件；处理与副作用要细化到实现级。

## 8. NFR/DFX 实现细化

| 指标 | 实现措施 | 验证方式 |
|---|---|---|
| 澄清件中的每个适用 NFR 指标 | 代码级实现措施 | 测试或测量方式 |

## 9. 白盒测试设计

| ID | 模块 | 覆盖点 | 方法 | 预期 |
|---|---|---|---|---|
| WB-001 | MOD-001 | 分支/条件/边界 | 测试方法 | 预期结果 |

## 10. 功能测试设计（开发视角）

| ID | 对应TP | 前置 | 步骤 | 预期 |
|---|---|---|---|---|
| DTC-001 | TP-001 | 前置条件 | 测试步骤 | 预期结果 |

## 11. 追踪矩阵

- FP-001 → MOD-001 → WB-001
- TP-001 → DTC-001
- NFR 指标 → 实现措施 → 验证方式

## 12. 兼容/迁移/配置/可观测性

逐项说明。

## 13. 开放问题

无
`,
  "dev-report": `# 开发完成报告

## 1. 变更文件
- 列出变更文件。

## 2. 构建与单测证据
| 证据ID | 命令 | 退出码 | 耗时 | 日志 |
|---|---|---|---|---|
| EV-001 | 构建/测试命令 | 0 | 耗时 | 日志路径 |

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

## 7. 本次变更影响（可选）

说明本次源码变更影响的范围、兼容性与回归点；后续需求应更新本文件。
`,
  "test-plan": `# 测试计划

## 1. 独立设计
说明测试角色先独立设计的思路；不要直接套用开发视角用例。

## 2. 测试范围
引用澄清件、一阶段设计和二阶段设计。

## 3. NFR 验证方案
| 指标 | 验证方法 | 工具/数据 | 通过标准 |
|---|---|---|---|
| 响应时间 | 测量方法 | 工具/数据 | 通过标准 |

如果没有 NFR，写“无”。

## 4. 测试用例
| ID | 对应TP/REQ | 类型 | 前置 | 步骤 | 预期 | 优先级 |
|---|---|---|---|---|---|---|
| TC-001 | TP-001 / REQ-001 | 功能 | 前置条件 | 测试步骤 | 预期结果 | P0 |

## 5. 与 P2 用例差异
说明本套用例与开发视角用例的差异和补充。

## 6. 环境与数据
说明环境、数据、依赖。

## 7. 通过标准
说明通过标准。
`,
  "test-plan-simple": `# 测试计划

## 1. 独立设计
说明测试角色先独立设计的思路；不要直接套用开发视角用例（简易模式为 simple-design 的 FP→TP）。

## 2. 测试范围
引用简易设计（design-simple.md）的范围、验收标准与 NFR 指标。

## 3. NFR 验证方案
| 指标 | 验证方法 | 工具/数据 | 通过标准 |
|---|---|---|---|
| 简易设计中的 NFR 指标 | 测量方法 | 工具/数据 | 通过标准 |

如果没有 NFR，写“无”。

## 4. 测试用例
| ID | 对应TP/REQ | 类型 | 前置 | 步骤 | 预期 | 优先级 |
|---|---|---|---|---|---|---|
| TC-001 | TP-001 / REQ-001 | 功能 | 前置条件 | 测试步骤 | 预期结果 | P0 |

## 5. 与开发视角用例差异
说明本套用例与简易设计 FP→TP（开发视角）的差异和补充。

## 6. 环境与数据
说明环境、数据、依赖。

## 7. 通过标准
说明通过标准。
`,
  "test-report": `# 测试报告

## 1. 执行摘要
说明执行范围、环境、结论。

## 2. 用例结果
| TC | 结果 | 证据 | 备注 |
|---|---|---|---|
| TC-001 | 通过 | EV-001 | |

## 3. 缺陷
| BUG | 严重级别 | 状态 | 关联TC |
|---|---|---|---|
| BUG-001 | major | verified | TC-001 |

没有缺陷时写“无”。

## 4. NFR 验证结果
| 指标 | 结果 | 证据 | 备注 |
|---|---|---|---|
| 响应时间 | 通过 | EV-001 | |

如果没有 NFR，写“无”。

## 5. 最终结论
PASS

## 6. 代码指纹
说明最终代码指纹与最后一次成功功能测试的指纹。
`,
  "hotfix-note": `# 热修说明

## 1. 问题描述
说明要紧急修复的问题。

## 2. 影响范围
说明影响的功能、用户和风险。

## 3. 修复方案
说明修复思路。

## 4. 验收标准
说明修复完成的判定标准。

## 5. 关联缺陷/变更
列出关联缺陷或变更请求。
`,
  "simple-design": `# 简易设计（澄清+设计合并）：<标题>

> 简易模式：目标是 15–30 分钟写完、总行数建议 ≤ 200 行；只保留直接支撑开发的最小信息，不要求标准模式的完整 DFX、WB/DTC、逐接口错误码或完整状态机表。

## 1. 背景与目标

- 目标用户与场景：<2–3 行>。
- 成功判定：<1 行>。

### 1.1 澄清结论（需求提出人确认）

- 技术栈（需求提出人确认）：<例如 Python 3.11 标准库>；确认人：<需求提出人>；确认时间：<YYYY-MM-DD>。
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

## 3. 范围外（明确不做，至少 5 条具体项）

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

- 有状态时写 3–5 行（状态 / 事件 / 下一状态）。
- 无状态时写：无状态转移：<理由>。

### 5.3 模块/文件与接口要点

- 技术栈约束：运行时 <...>、依赖 <...>、目录布局 <...>；以 §1.1「技术栈（需求提出人确认）」为准，不得自行更换，偏离要写明理由并经评审。
- 新增/改动文件：\`src/example.js\`：职责一句话；入口/接口：\`func(a, b) -> Result\`。
- 只写将新增或改动的文件/入口，不要求逐接口错误码表。

## 6. NFR 与设计响应

| 类别 | 指标 | 目标值 | 测量方法 | 设计措施 |
|---|---|---|---|---|
| 性能/容量 | 响应时间 | 单次 < 100ms | 计时 | 纯计算，无 IO |
| 安全 | 输入校验 | 拒绝非法输入 | 负面用例 | 类型与范围校验 |
| 可维护性 | 模块边界 | 单函数职责清晰 | 代码评审 | 模块拆分 |
| 可测试性 | 可注入依赖 | 纯函数可直接测试 | 单元测试 | 无外部依赖 |

> ≥4 类即可；不适用项写“不适用 + 理由”。

## 7. 假设、风险与应对

- 假设：调用方传入合法类型。
- 风险：边界值处理不完整；应对：补充边界用例并在评审中核对。

## 8. 追踪与冻结声明

- REQ-001 → FP-001 → TP-001（可只列主路径）。
- 范围冻结声明：本简易设计经统一评审通过后冻结；后续变更走 CR。
`,
};

export interface ChecklistItem {
  id: string;
  item: string;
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

export const CHECKLISTS: Record<string, ChecklistItem[]> = {
  clarification: [
    { id: "CL-01", item: "每条功能需求有唯一 ID、描述、验收标准、优先级" },
    { id: "CL-02", item: "功能原型完整：入口、角色、操作步骤、输入/输出示例、错误/边界示例" },
    { id: "CL-03", item: "范围内覆盖全部目标，范围外明确列出不做什么" },
    { id: "CL-04", item: "验收标准可观察、可测试、可判定" },
    { id: "CL-05", item: "澄清件与问答无模糊词；未替需求提出人决定技术栈（技术栈偏好必须已询问并记录）" },
    { id: "CL-06", item: "NFR 分析表覆盖标准类别（至少 8 类），适用项有目标/测量方法，不适用项有理由" },
    { id: "CL-07", item: "所有澄清问题已回答，答案具体" },
    { id: "CL-08", item: "可行性结论明确；有条件可行时条件可接受" },
    { id: "CL-09", item: "识别状态/流程与关键边界，作为一阶段流程与状态设计输入" },
    { id: "CL-10", item: "阶段文档已归档到 docs/<需求ID>/" },
    { id: "CL-11", item: "技术栈偏好已作为阻塞问题询问需求提出人，答复已记录在澄清件 §技术栈（含推荐项与理由）" },
    { id: "CL-12", item: "澄清角度覆盖表 ANG-01～ANG-14 齐全，每项有结论或『不适用：理由』" },
    { id: "CL-13", item: "§10 候选能力清单 ≥8 行、判定合法、不做/下期项已写入 §4 范围外；范围外 ≥5 条具体项" },
    { id: "CL-14", item: "已按 ANG-01～ANG-14 逐角度向需求提出人确认不做项，澄清件 §10 逐角度记录（每行有内容或『不适用：理由』）" },
  ],
  "design-p1": [
    { id: "P1-01", item: "每个 REQ 至少映射一个 FP，每个 FP 至少映射一个 TP" },
    { id: "P1-02", item: "功能点不重叠、不遗漏" },
    { id: "P1-03", item: "DFX 设计覆盖可靠性、性能、安全、可维护性、可测试性、可观测性、兼容性" },
    { id: "P1-04", item: "每个适用 NFR 指标有 DFX 设计响应与验证方式" },
    { id: "P1-05", item: "流程与状态设计包含状态、事件、守卫、下一状态、动作；无状态需说明理由" },
    { id: "P1-06", item: "可靠性设计覆盖故障模式、重试、超时、幂等、降级、一致性" },
    { id: "P1-07", item: "测试点可执行、可判定，追踪矩阵与正文一致" },
    { id: "P1-08", item: "没有未解释的开放问题，未越界进入代码级实现" },
    { id: "P1-09", item: "现状与影响分析：使用 ci_codegraph/ast_search 或说明回退，结论可核查" },
    { id: "P1-10", item: "原流程复用与改造：识别现有流程/调用链、复用点、改造点、兼容边界，或说明无复用/改造理由" },
    { id: "P1-11", item: "变更影响矩阵已列出受影响的既有 REQ/FP/MOD/接口/状态/测试点，且受影响模块已就地扩展（CR 打开时）" },
  ],
  "design-p2": [
    { id: "P2-01", item: "每个 FP 映射到模块/文件，每个 TP 映射到 DTC" },
    { id: "P2-02", item: "接口包含签名、入参、出参、错误码" },
    { id: "P2-03", item: "详细流程设计包含主流程、异常、边界、调用/数据流" },
    { id: "P2-04", item: "状态转移细化覆盖 P1 的每个状态、事件、守卫、动作、副作用" },
    { id: "P2-05", item: "NFR/DFX 实现细化覆盖每个适用指标" },
    { id: "P2-06", item: "白盒测试覆盖分支、条件、边界、异常" },
    { id: "P2-07", item: "追踪矩阵完整：FP→MOD→WB、TP→DTC" },
    { id: "P2-08", item: "没有未解释的开放问题，设计足以直接编码" },
    { id: "P2-09", item: "代码现状与影响：调用方、受影响测试、影响面已分析" },
    { id: "P2-10", item: "原流程改造设计：改造前后流程、变更点、数据/状态变化、兼容/回滚与回归影响完整" },
    { id: "P2-11", item: "变更影响矩阵已列出受影响的既有 REQ/FP/MOD/接口/状态/测试点，且受影响模块已就地扩展（CR 打开时）" },
  ],
  "code-review": [
    { id: "CR-01", item: "代码实现二阶段设计与需求" },
    { id: "CR-02", item: "正常、异常、边界、并发、幂等场景覆盖" },
    { id: "CR-03", item: "构建与单测真实通过，证据可追溯" },
    { id: "CR-04", item: "开发视角功能测试充分" },
    { id: "CR-05", item: "输入校验、权限、注入、敏感数据已处理" },
    { id: "CR-06", item: "错误处理、日志、可观测性合理" },
    { id: "CR-07", item: "没有无关改动、范围蔓延、调试残留" },
    { id: "CR-08", item: "命名、结构、可维护性达标" },
    { id: "CR-09", item: "影响面证据：ci_codegraph_impact/ast_search 或回退说明" },
    { id: "CR-10", item: "AGENTS.md 已交付到代码目录根，覆盖架构/契约/命令/约束/扩展点" },
    { id: "CR-11", item: "内聚：新增/修改模块职责单一，同域能力扩展而非新建平行模块；超大文件/函数有拆分理由" },
    { id: "CR-12", item: "耦合：依赖方向未反转、未复制契约常量、跨模块只经公开接口/注入点" },
    { id: "CR-13", item: "复用：复用既有能力（给出文件:行号），同一逻辑仅 1 处实现，无复制粘贴等价实现；新建有「为何不能复用」说明" },
  ],
  "test-code-review": [
    { id: "TR-01", item: "测试代码可读、结构清晰、命名明确" },
    { id: "TR-02", item: "断言明确，覆盖正常、异常、边界" },
    { id: "TR-03", item: "未修改产品代码或绕过产品逻辑" },
    { id: "TR-04", item: "覆盖关键 REQ/TP，且与测试计划一致" },
    { id: "TR-05", item: "可维护、无重复/脆弱断言/调试残留" },
  ],
  "simple-design": [
    { id: "SM-01", item: "功能需求有唯一 REQ ID、描述、可判定的验收标准与优先级；范围外明确列出不做内容且非空" },
    { id: "SM-02", item: "功能原型含入口与角色、操作步骤、输入/输出示例、错误与边界示例，验收可判定" },
    { id: "SM-03", item: "设计要点含 FP→TP、关键流程/状态（或说明无状态）、模块/文件/接口要点，足以直接编码" },
    { id: "SM-04", item: "NFR ≥4 类，每类有目标值/测量方法/设计措施，不适用项给出理由" },
    { id: "SM-05", item: "追踪矩阵覆盖 REQ→FP→TP，且与正文一致" },
    { id: "SM-06", item: "风险/假设已列出，范围冻结声明存在，可行性成立（评审确认）" },
    { id: "SM-07", item: "简易设计已记录需求提出人确认的技术栈（§1.1），且与实现一致" },
    { id: "SM-08", item: "简易设计已按 ANG-01～ANG-14 覆盖澄清角度（可集中在 §1.1 澄清结论或 §7 假设），每项有结论或不适用+理由" },
    { id: "SM-09", item: "简易设计 §3 范围外 ⊇ 澄清结论中的不做项（或 ≥5 条具体不做项），且未把不做能力写进 §5.1 功能点" },
    { id: "SM-10", item: "简易设计 §3 或 §1.1 已按 ANG 逐角度记录提出人确认的不做项" },
    { id: "SM-11", item: "简易模式的变更影响已在 §1.1/§5.3 就地扩展既有模块（CR 打开时）" },
  ],
  test: [
    { id: "TS-01", item: "测试计划独立设计，不直接套用开发视角用例" },
    { id: "TS-02", item: "覆盖全部 TP 与 REQ" },
    { id: "TS-03", item: "包含正常、异常、边界、回归用例" },
    { id: "TS-04", item: "每个适用 NFR 指标有验证方法与证据" },
    { id: "TS-05", item: "所有用例执行并有结果" },
    { id: "TS-06", item: "缺陷可复现、有关联用例和严重级别" },
    { id: "TS-07", item: "所有缺陷验证关闭" },
    { id: "TS-08", item: "最终代码指纹与最后一次成功功能测试一致" },
    { id: "TS-09", item: "回归范围基于影响面分析，而不是只按 TP 列表" },
  ],
  improvement: [
    { id: "IM-01", item: "只提炼与项目无关的通用模式" },
    { id: "IM-02", item: "不包含项目名、客户名、需求/评审/缺陷 ID、功能名、文件路径、代码、URL、人员姓名" },
    { id: "IM-03", item: "每条有根因、建议、目标资产" },
    { id: "IM-04", item: "单次 minor 不作为改进项" },
    { id: "IM-05", item: "每次最多 10 条" },
  ],
};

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

export const STAGE_BRIEFS: Record<Stage, string> = {
  clarifying:
    "澄清功能与范围：向需求提出人提问，确认用户、场景、主流程、异常、边界、数据、权限、范围外、验收标准；必须产出可执行的功能原型（入口、步骤、输入/输出、错误示例）；必须按标准 NFR 分析表逐类判断适用性并给出目标/测量方法；必须识别状态/流程作为一阶段输入；产出 clarification.md 与 feasibility.md。技术栈（硬性要求）：提交澄清件前**必须**把「预期编码技术栈」作为阻塞问题用 req_question(action=\"add\") 问需求提出人（由主控转达），问题里给出 **2–4 个候选 + 1 个推荐项 + 推荐理由**；推荐项优先「沿用代码目录现有技术栈」（先读 pyproject.toml/package.json/go.mod/pom.xml/Cargo.toml 等判断），再给该场景最贴合的一到两个备选；答复原样记录到澄清件「技术栈与运行环境（需求提出人确认）」（技术栈、运行时版本、关键依赖、确认人、确认时间）。不得自行替需求提出人决定技术栈；未确认时不得进入设计阶段。问题示例：「预期编码技术栈：A 沿用现有 Python 3.11 标准库（推荐：与现有代码一致、零新增依赖）；B 引入 X 框架；C 其它（请说明）」。\n\n## 澄清角度（一般性要求）\n每个角度必须在澄清件 §9「澄清角度覆盖」给出结论与依据，或明确写「不适用：理由」；不得沉默跳过；提问时优先针对本需求真正有分歧/高风险的角度，但覆盖表必须完整。角度是提问的框架，不是替需求提出人回答；有分歧的必须转成 req_question 阻塞问题。\n- ANG-01 背景与业务目标：为什么做、要解决的痛点、成功度量（可量化则给指标与目标值，不可量化说明判定方式）。\n- ANG-02 用户与干系人：使用者、决策人、维护人、权限/角色边界。\n- ANG-03 功能需求与验收：REQ 列表、可判定验收标准、优先级（既有章节，引用即可）。\n- ANG-04 主流程与状态：正常路径、关键状态与转移、触发条件、跨阶段/跨角色衔接。\n- ANG-05 异常与边界：错误输入、边界值、并发/重复提交、超时、幂等、恢复。\n- ANG-06 数据：数据来源、字段/字典、量级、保留期、隐私与脱敏、删除/导出。\n- ANG-07 集成与外部依赖：外部系统/接口/第三方、接口契约、SLA、失败降级。\n- ANG-08 范围与非目标：本次做/不做（既有章节，引用即可）。\n- ANG-09 非功能指标：既有 NFR 表（16 类逐类适用性），引用即可。\n- ANG-10 环境与部署：运行时/平台/依赖、安装与升级方式、配置项、目录布局。\n- ANG-11 兼容与迁移：旧数据/旧接口/旧行为兼容、迁移步骤、回滚方式。\n- ANG-12 验收与上线：整体验收方式、验收人、试运行/灰度、上线判据、失败回滚标准。\n- ANG-13 约束：合规/许可/预算/时间/组织约束；无则写「不适用：理由」。\n- ANG-14 术语与歧义：关键术语定义、易混淆词、与既有系统的同名概念。\n\n## 范围框定（不做项必须按角度问）\n必须把「明确不做什么」也作为澄清产物穷尽框出，写进澄清件 §10「范围框定：候选能力清单」：\n1. 候选能力 ≥8 行（导入导出、批量操作、权限/多用户、加密、GUI、外部 API 集成、跨平台、迁移/回滚等），逐项判定「做/不做/下期」并写理由与关联（REQ-xxx / ANG-xx / 无）；判为不做/下期的能力必须同时出现在 §4 范围外。\n2. 不做项必须**按 ANG-01～ANG-14 逐个角度问需求提出人**，而不是只问一句「还有什么不做」：§10.1 表 14 行齐全，每行写具体不做项（多条用分号）或「不适用：理由」，内容至少 6 个字符，不能写「无/暂无/待定」；可在一次问答里合并多个角度，但覆盖表必须 14 行齐全。\n3. §4 范围外至少 5 条具体项（每行 ≥8 个字符，含相邻能力），不得写占位内容。\n角度追问示例：ANG-01 目标（本期不做的业务目标/场景？）、ANG-02 干系人（不支持哪些角色/权限？）、ANG-04 流程（不做哪些状态/分支？）、ANG-05 异常（不做哪些自动恢复/重试/降级？）、ANG-06 数据（不做导入/导出/批量/历史版本？）、ANG-07 集成（不接哪些外部系统？）、ANG-10 环境（不支持哪些平台/运行时？）、ANG-11 兼容（不做哪些旧版本兼容/迁移？）、ANG-12 上线（不做灰度/回滚/监控告警？）、ANG-13 约束（不申请哪些合规/许可/预算？）、ANG-14 术语（不引入哪些新概念/改名？）。",

  clarification_review:
    "评审澄清件与可行性：检查功能原型、范围、验收、NFR 分析表覆盖度与适用性理由、状态/流程输入、可行性、技术栈是否已由需求提出人确认并记录（CL-11）、澄清角度覆盖表 ANG-01～ANG-14 是否逐项有结论或「不适用：理由」（CL-12）、范围框定是否穷尽（§10 候选能力清单 ≥8 行且不做/下期项已写入 §4、§10.1 逐角度不做项 14 行齐全、§4 范围外 ≥5 条具体项，CL-13/CL-14，清单 CL-01..CL-14）；必须用结构化检查清单逐项给出证据（CL-13/CL-14 需引用 §10 表行），不得空泛批准。",
  simple_design:
    "简易模式轻量合并设计：产出 simple-design（design-simple.md，建议 ≤200 行、15–30 分钟写完），覆盖澄清范围/验收/功能原型 + 最小设计要点（FP→TP 简明表、关键流程/状态（无状态要写理由）、模块/文件/接口要点）+ NFR 响应（≥4 类，有目标/测量/设计措施）+ 假设/风险 + 追踪/冻结声明。澄清角度：在 §1.1「澄清结论」逐项覆盖 ANG-01～ANG-14（结论或不适用+理由），不得沉默跳过。技术栈（硬性要求）：**必须先确认**——若需求与需求提出人答复未覆盖，通过主控向提出人补问（给出 2–4 个候选 + 1 个推荐项与理由），并把答复记录在 §1.1「技术栈（需求提出人确认）」（含确认人/确认时间）；不得默认沿用或自行选择；§5.3 的运行时/依赖/目录布局必须与 §1.1 一致。范围框定：§3 范围外至少 5 条具体不做项（每行 ≥8 个字符，含相邻能力），§1.1 必须按 ANG-01～ANG-14 逐角度记录提出人确认的不做项（每行有内容或「不适用：理由」），且不得把不做能力写进 §5.1 功能点。明确不做：标准模式的两阶段完整设计、DFX 七类细目、WB/DTC 用例集、逐接口错误码、完整状态机表。" + CHANGE_SCENARIO_BRIEF,
  simple_review:
    "简易评审（轻量统一评审）：核对范围与验收可判定、功能原型完整、FP→TP 与追踪矩阵一致、NFR ≥4 类且有目标/测量/设计措施、设计要点足以直接编码、§1.1 技术栈由需求提出人确认且与 §5.3 一致、SM-08 澄清角度覆盖（ANG-01～ANG-14 每项有结论或不适用+理由）、SM-09 范围外继承（§3 ⊇ 澄清结论不做项，或 ≥5 条具体不做项，且未把不做能力写进 §5.1）、SM-10 逐角度不做项（§1.1 按 ANG 记录提出人确认的不做项）、SM-11 变更影响（CR 打开时检查「## 变更影响」矩阵，且 §1.1/§5.3 已就地扩展既有模块与接口）；不要求标准模式的 DFX/白盒细节。必须用结构化检查清单（SM-01..SM-11）逐项给出证据（SM-09/SM-10 需引用 §1.1/§3 表行，SM-11 需引用「## 变更影响」表行），批准时必须 feasibilityConfirmed=true。",
  design_p1:
    "基于澄清件、可行性与现有代码做第一阶段设计：功能点分解、现状与影响分析、原流程复用与改造分析（原流程/调用链、复用点、改造点、兼容/回归边界）、流程与状态设计（状态/事件/守卫/下一状态/动作）、DFX 设计（可靠性、性能、安全、可维护性、可测试性、可观测性、兼容性）、每个适用 NFR 指标的设计响应、功能测试点、追踪矩阵。不写代码级细节。技术栈来源＝澄清件 §技术栈与运行环境（需求提出人确认），必须遵循；若澄清件未记录，先向主控反馈补问提出人，不得自行决定或更换。" + CHANGE_SCENARIO_BRIEF,
  design_p1_review:
    "评审第一阶段设计：澄清人检查需求保真；一阶段评审人检查 DFX、流程与状态、NFR 响应、可测性、追踪完整性；必须用结构化检查清单逐项给出证据。CR 打开时追加核对 P1-11：设计件有「## 变更影响」矩阵，受影响的既有模块在正文中就地扩展（接口/状态/错误分支），而不是只在文末另起「新增模块」。",
  design_p2:
    "基于第一阶段设计与现有代码做代码级详细设计：模块/文件、接口、代码现状与影响分析、原流程改造设计（改造前后流程、变更点、数据/状态变化、兼容/回滚）、详细流程设计、状态转移细化、NFR/DFX 实现细化、错误码、配置、迁移、可观测性、白盒测试、开发视角功能测试、追踪矩阵。技术栈来源＝澄清件 §技术栈与运行环境（需求提出人确认），模块/依赖/运行时版本必须一致；若澄清件未记录，先向主控反馈补问，不得自行决定或更换；确需偏离必须写明理由并经评审。" + CHANGE_SCENARIO_BRIEF,
  design_p2_review:
    "评审第二阶段设计：一阶段设计人检查保真与偏差；二阶段评审人检查详细流程、状态转移细化、NFR/DFX 实现、白盒/功能测试设计、可测性、追踪完整性；必须用结构化检查清单逐项给出证据。CR 打开时追加核对 P2-11：设计件有「## 变更影响」矩阵，受影响的既有 MOD 已就地修改（接口签名、字段、状态、错误分支、数据表），而不是只在文末新增模块。",
  development:
    "按二阶段设计实现代码；先调用 req_dev_start 建/切分支并记录基线；编写开发视角单测与功能测试；源码完成后用 req_artifact(kind=agents-guide) 交付代码目录根 AGENTS.md（覆盖架构/插件契约/目录入口/构建测试/编码约束/扩展点）；提交所有代码（含 AGENTS.md）；调用 req_verify 跑构建/单测/功能测试；产出 dev-report。" +
    ARCHITECTURE_QUALITY_BRIEF,
  code_review:
    "评审 base..head 代码与开发测试：需求/设计保真、正确性、边界、测试、安全、错误处理、可维护性、范围蔓延；按 CR-01..CR-13 逐项给出可核查证据；CR-11～CR-13（内聚/耦合/复用）必须引用 dev-report §7「架构与复用」的具体行（模块/职责与行数、依赖方向、复用文件:行号、重复实现检查），只写「合理/已检查」不算证据；给出结构化意见。",
  test_design:
    "从测试视角独立设计功能测试与 NFR 验证方案；先独立设计，再对照 P2 用例写差异；产出 test-plan；在测试目录编写自动化测试代码。",
  test_code_review:
    "对测试角色新增的自动化测试代码做轻量评审：可读性、可维护性、断言质量、不修改产品代码、覆盖关键场景。",
  testing:
    "执行功能回归与 NFR 验证；记录每条用例结果与证据；提缺陷；开发修复后回归验证；所有缺陷闭环后产出 test-report。",
  ga_analysis:
    "GA 通用改进分析：只提取与项目无关的通用原因与插件改进项；不写项目复盘；通过 req_improvement 提交 0..10 条。",
  ga: "生成 GA 交付说明并冻结需求。",
  cancelled: "需求已取消。",
};

/**
 * Simple-mode overrides for stage briefs that would otherwise name standard-mode deliverables.
 *
 * Every other stage reuses `STAGE_BRIEFS` unchanged; the standard-mode text stays byte-identical.
 */
export const STAGE_BRIEFS_SIMPLE: Partial<Record<Stage, string>> = {
  development:
    "按简易设计（design-simple.md，FP→TP 与设计要点）实现代码；先调用 req_dev_start 建/切分支并记录基线；编写开发视角单测与功能测试；源码完成后用 req_artifact(kind=agents-guide) 交付代码目录根 AGENTS.md（覆盖架构/插件契约/目录入口/构建测试/编码约束/扩展点）；提交所有代码（含 AGENTS.md）；调用 req_verify 跑构建/单测/功能测试；产出 dev-report。" +
    ARCHITECTURE_QUALITY_BRIEF,
  test_design:
    "从测试视角独立设计功能测试与 NFR 验证方案；先独立设计，再与开发视角用例（简易设计 simple-design 的 FP→TP）对照写差异；产出 test-plan；在测试目录编写自动化测试代码。",
};
