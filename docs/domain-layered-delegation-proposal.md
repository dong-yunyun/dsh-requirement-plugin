# 单仓项目领域与层级化委派构想

> 状态：想法讨论稿，不是已批准的实施设计，也不代表当前插件已经具备这些能力。
>
> 目的：记录“利用现有项目素材，按领域和架构层级委派现有角色，并最终统一合并调试”的整体思路，供后续评审、取舍和细化。
>
> 适用范围：前后端或多种技术领域共存的单仓项目。默认不引入新角色、不拆分需求、不引入多仓库版本模型。

## 1. 背景与要解决的问题

真实生产项目通常不是从零开始，已经拥有页面、服务、公共模块、契约、测试、构建脚本、文档和历史缺陷等素材。如果每次需求都只按当前文本临时分派角色，容易出现：

- 角色重复搜索整仓，无法优先复用既有实现与测试；
- 前端、后端及公共模块串行执行，大型需求周期过长；
- 同一角色承担多个领域工作，简报和评审材料不够聚焦；
- 各领域局部全绿，但字段、错误码和状态等跨界内容不一致；
- 领域经验无法持续沉淀到后续同类任务；
- 小型修改也被迫承担额外的拆分与协调成本。

本构想希望利用现有素材形成确定的领域地图，在 P1 完成后生成具体委派，让现有角色按工作内容携带不同领域经验执行，最终统一集成验证。

## 2. 目标与非目标

### 2.1 目标

- 复用现有代码、测试、文档和领域知识；
- 用确定性规则生成可解释、可复现的委派计划；
- 支持同一角色按不同 assignment 被重复委派；
- 按变更的实际并行净收益选择顺序或有限并行；
- 保证领域归属、消费关系、变更归属和影响范围不被混为一谈；
- 最终通过契约验证和真实集成调试后统一 GA。

### 2.2 非目标

- 不增加前端、后端、基础层等新角色类型；
- 不把大型仓库中的所有模块强行分类或改成共同所有；
- 不因多方 import、修改或评审就改变模块归属；
- 不在第一次领域划分时重构目录、移动文件或修改 import；
- 不让领域测试替代契约测试和集成测试；
- 不在第一版引入多分支、多仓库或双 worktree 的复杂协作模型。

## 3. 核心原则

1. **单仓、单需求、单分支、共享 baseCommit、统一 GA。**
2. **角色不增加，assignment 可以有很多个。**
3. **P1 提供事实，插件按版本化规则推导，主控只处理例外。**
4. **归属尽量单一，复用不受影响；import 只影响影响面，不决定归属。**
5. **shared 只承载真正的跨界契约，不作为无法分类内容的垃圾箱。**
6. **所有需求都可以生成 assignment，是否并行由调度器另行决定。**
7. **小需求可以顺序执行，不为形式上的领域拆分支付额外成本。**
8. **领域全绿不能代替集成验证，最终合并调试不可省略。**

## 4. 四个相互独立的概念

### 4.1 Role：角色身份与权限

沿用现有角色，例如 `req-designer-p2`、`req-developer`、`req-code-reviewer`、`req-tester`。角色继续决定权限、基本职责和可用的工具边界。

### 4.2 Domain：知识与职责领域

建议先支持：

| domain | 含义 |
|---|---|
| `frontend` | 页面、组件、浏览器交互、视图模型、前端测试等 |
| `backend` | API、业务服务、数据、任务、外部依赖、后端测试等 |
| `core` | 有明确归属的公共模块、基础设施或平台能力，不代表共同所有 |
| `shared` | 真正跨领域的契约、权限、共享状态映射和集成规则 |
| `unassigned` | 暂时无法可靠归属的内容，顺序执行并等待进一步确认 |

`core` 与 `shared` 必须区别使用：公共工具被多个领域复用时仍可以只属于 core 或某个原属领域，不应自动变成 shared。

### 4.3 ArchLayer：架构层级

层级用于决定依赖方向、实施顺序和验证强度，不用于替代领域。建议按项目实际架构选择所需类型，不要求所有项目都具备全部层级。

| archLayer | 主要内容 | 委派与验证重点 |
|---|---|---|
| `contract` | DTO、接口、字段、错误码、状态模型 | 兼容性、生产—消费一致性、契约测试 |
| `foundation` | 通用类型、底层工具、平台封装、基础错误模型 | 高兼容性、受影响范围、公共回归 |
| `application` | 共享业务服务、用例编排、事务、任务和状态机 | 流程、异常、幂等、恢复与状态一致性 |
| `adapter` | Controller、Presenter、协议转换、防腐层 | 两侧真实类型和值、生产—传输—消费证据 |
| `implementation` | 具体业务功能、API、页面和用例 | REQ/FP 验收、用户可见行为、针对性测试 |
| `presentation` | 页面、组件、CLI、视图模型 | 展示状态、交互、视口与可访问性；可并入 implementation |
| `crosscutting` | 权限、日志、配置、监控、缓存、错误处理 | 横切影响面、统一约束、跨模块回归 |
| `tooling` | 构建、CI、脚本、测试设施、开发工具 | 可复现构建、环境矩阵、供应链与清理安全 |
| `third-party` | 依赖、vendor、外部 SDK、生成代码和外部服务 | 默认只读；版本、许可证、供应链和升级影响 |

“中间层”应在具体项目中进一步明确是业务公共层还是技术中间件，避免同一个名称对应不同验证方式。

### 4.4 Assignment：一次具体委派

assignment 是实际执行单元，不是新角色。建议至少包含：

```text
assignmentId
kind / role / domain / archLayer
packetVersion / itemIds / contractIds
fileScopes / dependsOn / dependents / expertiseRefs
expectedOutputs / verification / status
```

主控委派时登记 `agentSessionID ↔ assignmentId`，子代理不能通过自行声明 domain 来扩大范围。

## 5. 归属、消费、变更与影响分离

不能只用一个 `domain` 字段描述模块，应使用：

```text
ownerDomain
consumerDomains
changeDomain
impactDomains
reviewPolicy
```

例如：

```text
模块：order-service.ts
ownerDomain：backend
consumerDomains：[frontend]
changeDomain：backend
impactDomains：[backend, frontend]
reviewPolicy：contract
```

含义：

- 后端拥有并修改模块；
- 前端是消费方；
- 后端负责实现评审；
- 前端负责契约与消费验证；
- 集成测试覆盖双方。

### 5.1 归属规则

归属主要依据模块职责、历史维护边界、架构层、数据与状态所有权以及真实调用方向，而不是 import 数量。

- 多方 import 不改变 ownerDomain，只增加 consumerDomains 和可能的影响面；
- 多方需要评审不等于共同所有，可采用 owner 实现评审 + consumer 契约评审；
- 多方都有 diff 也不必然共享整个模块，可能只共享其中的契约定义；
- 普通工具函数和公共库可以继续归属 core 或原属领域。

### 5.2 shared 的适用范围

shared 只包括真正的跨界内容，例如：

- API、字段、帧和错误码契约；
- 鉴权、权限和会话契约；
- 前后端共享状态及状态映射；
- 确实需要共同决定的集成规则。

无法判断归属的内容进入 `unassigned`，而不是 shared。

### 5.3 reviewPolicy

建议支持：

- `owner`：归属方实现评审，消费方按依赖运行验证；
- `contract`：归属方实现评审 + 消费方契约评审；
- `joint`：仅用于真正的共享契约或高风险跨界变更。

## 6. 只读 Domain Bootstrap

第一次划分前，插件对项目做只读素材抽取，形成 DomainMap。

### 6.1 输入素材

- 构建、依赖、workspace 和工具链配置；
- 前端入口、页面、组件、样式和浏览器测试；
- 后端路由、服务、任务、数据库和外部集成；
- 公共模块、契约、权限、状态和构建配置；
- 调用关系以及生产—传输—消费关系；
- 测试、CI、启动脚本、README、AGENTS.md 和历史缺陷。

目录和扩展名只能作为辅助，真实入口、职责和调用关系优先。

### 6.2 输出模型

```text
DomainMap
├── repoFingerprint / ruleVersion / extractedAt
├── assets[]
│   └── path / kind / ownerDomain / consumerDomains / archLayer / hash
├── contracts[]
├── testScopes / buildCommands
├── knowledgeRefs
├── unassigned[]
└── extractionEvidence
```

### 6.3 不干扰要求

Bootstrap 全程只读：

- 不移动、重命名或修改源码；
- 不调整 import 和目录；
- 不修改项目配置或忽略规则；
- 生成物只写需求过程目录，不进入产品代码；
- 尽量保存路径、hash 和摘要，不复制整份源码；
- 相同 repoFingerprint 和 ruleVersion 必须生成相同 DomainMap。

第一次领域划分只形成“现状地图”，不趁机做领域重构。

## 7. P1 完成后的确定性委派

P1 继续负责用户行为、验收、状态和共享语义，只声明结构化事实：

```text
userChannels / behaviors / dataOperations
externalDependencies / sharedContracts / uiElements
```

P1 完成后，插件结合 `P1 行为条目 + DomainMap + 版本化规则` 生成 DelegationPlan：

```text
assignments[]
sharedContracts[]
integrationRequirements[]
planVersion / ruleVersion / decisionEvidence
schedule: sequential | limited-parallel
```

### 7.1 规则优先级

1. 已有模块归属优先于自然语言关键词；
2. P1 行为映射到现有模块、接口和测试；
3. import 只影响 impactDomains，不改变 ownerDomain；
4. 跨界字段、状态和错误模型识别为 shared；
5. 无法判定的内容进入 unassigned；
6. 层级依赖未稳定前，不安排依赖方并行实现；
7. 相同输入必须生成相同 DelegationPlan；
8. 人工调整必须记录理由并产生新的 planVersion。

每条决策保留 `matchedRule + matchedFacts + ruleVersion`，不得只输出一个无法解释的 domain 标签。

## 8. 是否并行由调度器决定

所有需求都可以在 P1 后生成 assignment，不再保留单独的默认工作流。单领域或小需求自然只有一个 assignment，顺序执行即可。

调度器根据以下因素选择 `sequential` 或 `limited-parallel`：

- 独立 assignment 数量；
- 各领域预计工作量；
- scope 重叠程度；
- 未决共享契约数量；
- 历史测试和评审成本；
- 分片、提交协调和集成成本；
- 层级依赖是否已稳定。

只有满足以下条件才允许 limited-parallel：

- 至少两个 assignment 能独立交付；
- 各领域工作量都超过并行协调成本；
- 文件边界基本明确；
- 共享契约稳定；
- 预计并行收益大于合并和集成成本。

仓库大小只用于判断这套机制的价值，不直接决定是否并行。100～200 行的小修改通常顺序执行，但不能只按行数机械决定；共享状态、权限和契约修改仍需更严格的验证。

## 9. 分域设计与实现

### 9.1 设计分片

建议采用：

```text
design-p2/frontend.md
design-p2/backend.md
design-p2/shared-contract.md
```

每个分片独立 hash、评审和 findings。插件负责：

- ID 冲突检查；
- 引用类型与父子关系检查；
- 契约生产—传输—消费检查；
- 覆盖完整性检查；
- 合并生成统一设计视图。

### 9.2 层级依赖

层级之间形成 DAG，而不是全部同时开工：

```text
契约/基础层稳定
      ↓
应用/中间层流程实现
      ↓
转接层完成映射
      ↓
实现层接入与验收
```

契约稳定后，不同实现层可以并行；下层变化按 dependents 计算影响，上层普通变化不自动要求下层返工。

### 9.3 修改与提交互不干扰

- assignment 只修改约定范围；
- 范围外改动不自动改变 ownerDomain，而是触发影响分析和必要的联合评审；
- 共享文件使用写锁；
- git add/commit 串行；
- 按明确路径暂存，禁止角色自行 `git add -A`；
- 所有 assignment 使用同一需求分支和统一最终 HEAD；
- 第一版不引入 worktree。

## 10. 测试与证据

### 10.1 三层验证

1. **归属方验证**：模块实现、业务逻辑、错误分支和本领域测试；
2. **消费与契约验证**：生产端输出、传输帧和消费端行为属于同一契约版本；
3. **集成验证**：真实启动前后端，验证完整用户路径。

```text
用户操作 → 前端请求 → 后端处理 → 传输帧 → 前端消费 → 可见结果
```

### 10.2 不同层级的验证重点

- 基础层：公共契约、兼容性和全量受影响测试；
- 应用/中间层：流程、状态、事务、重试和异常恢复；
- 转接层：两侧真实类型和值，不能只测映射函数；
- 实现层：REQ/FP 验收和用户可见行为；
- 横切层：权限、日志、配置等跨模块影响；
- 第三方：默认只读，重点验证版本、许可证、供应链和升级影响；
- 工程交付层：构建脚本、锁文件和 CI 必须纳入评审。

### 10.3 证据字段

```text
assignmentId / domain / archLayer / contractId
designRevision / codeFingerprint / environmentHash
beforeFingerprint / afterFingerprint / runBy
```

领域证据使用 domainFingerprint；最终集成证据必须覆盖完整 HEAD、共享契约和集成环境。命令执行期间改变源码时，必须根据 before/after fingerprint 重新复核。

## 11. 领域经验包

不直接修改 persona，按 assignment 组合：

```text
角色基础 persona
+ assignment 输入输出与边界
+ 对应 domain / archLayer 经验包
+ 项目素材、命令、契约和历史缺陷
```

知识分为：

- 通用流程经验；
- frontend/backend/core/integration 领域经验；
- 项目经验；
- 需求级短期经验。

每条长期知识至少记录：

```text
domain / archLayer / roleStage / applicability
evidence / sourceCount / lastVerified
verificationCommand / status / supersedes
```

GA 自动提炼只进入候选区，经评审后启用，支持停用和回退。项目路径与契约不混入跨项目通用经验。

## 12. 统一合并调试

各领域完成后，统一执行：

1. 合并设计分片并检查引用和契约；
2. 检查实际 diff 是否越过 assignment scope；
3. 运行各领域构建与测试；
4. 执行契约生产—传输—消费验证；
5. 启动真实前后端执行集成测试；
6. 检查最终分支、工作区、HEAD 与集成证据；
7. 统一 GA。

任何一方在领域验证后再次修改代码，都必须重新计算受影响指纹并重跑必要的集成验证。

## 13. 对现有数据模型的前置要求

只替换 persona 不足以支撑同角色多实例，至少需要：

- `reviewInputs` 按 `assignmentId + stage + reviewer` 隔离；
- artifact 支持 designPart，分别记录版本、hash 和评审；
- review、finding、evidence 增加 assignmentId/domain/archLayer；
- `briefText` 支持可选 assignmentId；
- 主控登记 `agentSessionID ↔ assignmentId`；
- 不传 assignmentId 的旧调用可视为一个隐式 assignment，以保持兼容，但不需要另设“默认模式”。

全局推进采用汇合规则：受影响 assignment 返工只回退自身；共享契约变化使相关双方和集成证据一起失效。

## 14. 推荐落地顺序

1. 定义 DomainMap、owner/consumer/change/impact 模型和只读素材抽取；
2. 实现 Assignment、DelegationPlan 及同角色多实例隔离；
3. 在 P1 后生成确定性委派计划；
4. 加入领域简报、设计分片和经验包；
5. 加入领域证据、契约验证和统一合并调试；
6. 根据真实工作量数据开放 limited-parallel；
7. 确有并行写代码瓶颈后，再评估是否需要 worktree。

## 15. 验收重点

- 多方 import 一个模块不会改变其 ownerDomain；
- 相同输入生成完全相同的 DelegationPlan；
- 小需求可以只有 assignment 划分而不并行；
- 同角色多 assignment 的材料、评审和证据不串线；
- 共享契约变化会使相关双方和集成证据失效；
- 领域全绿但契约或集成失败时不能 GA；
- Domain Bootstrap 不修改项目源码；
- 合并调试能够发现各领域单测无法发现的接线问题；
- 并行后的实际交付时间和返工成本优于顺序执行，而不是只增加角色数量。

## 16. 仍需后续决策的问题

- 各项目如何定义自己的“中间层”和层级目录/调用规则；
- limited-parallel 的工作量阈值如何根据真实数据校准；
- unassigned 内容是由主控确认还是始终顺序执行；
- 共享契约的负责人和最终裁决方式；
- 高风险基础层变更是否需要强制完整重审；
- 多 assignment 同时修改同一共享文件时，是否需要进一步的插件提交助手。

## 17. 构想总结

这套思路的核心不是把项目机械切成前端和后端，而是：

> **用只读素材建立 DomainMap，用 P1 事实和版本化规则生成 assignment，用 domain 表达知识与职责，用 archLayer 表达依赖与验证方式，最后以统一契约和集成调试收口。**

归属尽量单一，复用不受影响；变更按职责分配，测试按依赖传播；shared 只承载真正的跨界契约。小需求顺序执行，大需求在确有并行净收益时才并行，避免领域化本身成为新的流程负担。
