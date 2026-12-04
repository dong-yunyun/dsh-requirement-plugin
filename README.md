# dsh-requirement · 需求全流程

把一条需求从澄清、两阶段设计、评审、开发、测试推进到 GA，并在 GA 时沉淀与项目无关的通用改进项。
DeepSeek Harness 插件（Host bundle），由 opencode 版 `opencode-requirement-plugin` 改造而来；
改造映射与取舍见 [docs/MIGRATION.md](docs/MIGRATION.md)，**当前行为规格**见 [docs/SPEC.md](docs/SPEC.md)。

## 它做了什么

- **11 个角色 Agent preset**：主控、澄清人、质量评审人、一阶段设计/评审、二阶段设计/评审、开发、代码评审、测试、改进分析。
- **确定性状态机与门禁**：不能跳阶段；评审意见闭环、交付件哈希、代码指纹、测试证据都可校验。
- **真实执行构建/测试命令**：`req_verify` 走 Harness shell 服务（无则回落直接进程），记录退出码、日志、耗时与指纹，不采信 Agent 自述。
- **需求文档版本化**：事实源是 `<控制目录>/.requirements/<需求ID>/`，每次交付件/评审/GA 变化都会把文档导出到
  `<代码目录>/docs/<需求ID>/` 并 commit（历史即版本）；`docs/` 不参与代码指纹与评审 diff。
- **GA 通用改进项**：只写与项目无关的通用总结，存到插件目录 `improvements/`。

## 安装

插件管理器里 **Add plugin** 选择本目录（或 `plugin_manager` `install_bundle`，`target` 用本目录绝对路径）。
安装后 `/plugins` 里会出现 `dsh-requirement`，同时新增 11 个 Agent preset。

不想装在默认位置时，把目录拷到别处再安装即可；`lib/` 已随包提交，不需要构建。

## 使用

1. 新建会话，preset 选 **需求全流程主控**（`requirement-lead`）。
2. 输入 `/req-new 增加 multiply(a, b) 函数，输入两个数字返回乘积；非数字抛 TypeError。`
3. 主控会 `req_create` 建需求，再按阶段用 `subagent` 调起其他角色。需要你回答澄清问题时它会停下问你。

`req_create` 不要求代码目录事先是 git 仓库：检测到不是时就地 `git init` 并创建一个基线提交
（`chore: initialize git workspace for requirement workflow`），这样后续的「工作区干净 / head / 分支 / base..HEAD diff」立刻成立。
`node_modules/`、`.requirements/`、`.opencode/`、`.codegraph/` 写进 `.git/info/exclude`（只影响本克隆，不改你的 `.gitignore`，也不提交它们）；
机器没有全局 git 身份时用 `-c user.name/--email` 临时身份提交，不写全局配置。
**已有仓库、已有提交不会被改动**（不 init、不加提交）。

### 澄清角度（一般性要求）

标准模式与简易模式都要求澄清阶段逐项覆盖一张固定的 14 项清单，每个角度要么给出结论与依据，要么明确写
「不适用：理由」，**不允许沉默跳过**：

| ID | 角度 | 结论要回答什么 |
|---|---|---|
| ANG-01 | 背景与业务目标 | 为什么做、要解决的痛点、成功度量（可量化给指标与目标值，否则说明判定方式） |
| ANG-02 | 用户与干系人 | 使用者、决策人、维护人、权限/角色边界 |
| ANG-03 | 功能需求与验收 | REQ 列表、可判定验收标准、优先级（引用既有章节） |
| ANG-04 | 主流程与状态 | 正常路径、关键状态与转移、触发条件、跨阶段/跨角色衔接 |
| ANG-05 | 异常与边界 | 错误输入、边界值、并发/重复提交、超时、幂等、恢复 |
| ANG-06 | 数据 | 数据来源、字段/字典、量级、保留期、隐私与脱敏、删除/导出 |
| ANG-07 | 集成与外部依赖 | 外部系统/接口/第三方、接口契约、SLA、失败降级 |
| ANG-08 | 范围与非目标 | 本次做/不做（引用既有章节） |
| ANG-09 | 非功能指标 | 既有 NFR 表（16 类逐类适用性） |
| ANG-10 | 环境与部署 | 运行时/平台/依赖、安装与升级方式、配置项、目录布局 |
| ANG-11 | 兼容与迁移 | 旧数据/旧接口/旧行为兼容、迁移步骤、回滚方式 |
| ANG-12 | 验收与上线 | 验收方式、验收人、试运行/灰度、上线判据、失败回滚标准 |
| ANG-13 | 约束 | 合规/许可/预算/时间/组织约束；无则写「不适用：理由」 |
| ANG-14 | 术语与歧义 | 关键术语定义、易混淆词、与既有系统的同名概念 |

- **产物**：标准模式写在澄清件 §9「澄清角度覆盖」（检查项 **CL-12**）；简易模式集中在 `simple-design`
  §1.1「澄清结论」（检查项 **SM-08**），两者都在对应评审清单里逐项核对。
- **提问**：角度是提问的**框架**，不是替需求提出人回答；真正有分歧/高风险的角度必须转成 `req_question`
  阻塞问题并记录答复。提问可以聚焦分歧，但**覆盖表必须完整**。
- **软告警（不阻断）**：覆盖表完全缺失、缺项、出现未知编号（如 ANG-15）、或表格行里既没有「不适用」
  也没有至少 2 个字符的结论时，`req_artifact` 只产生 **warning**；既有在途需求不会被挡住。

### 范围框定（scope bounding）

澄清阶段除了写「做什么」，还必须把「明确不做什么」**穷尽地**框出去，并让它成为可检查的产物（标准模式与
简易模式都适用）：

- **候选能力清单（§10）**：澄清件 §10 表格至少 8 行，逐项写「做 / 不做 / 下期」+ 理由 + 关联
  （REQ-xxx / ANG-xx / 无）。候选能力由需求原文与 ANG-04/05/06/07/10/11 派生（导入导出、批量操作、
  权限/多用户、加密、GUI、外部 API 集成、跨平台、迁移/回滚等）。判为「不做/下期」的能力必须同时出现在
  §4 范围外，否则 **error**；同一能力既判「做」又在范围外出现该关键词 → **warning**「判定为做，但范围外
  也出现该表述」，只提示归属（关键词只取能力名首段 ≤8 字符，短关键词易误报，不阻断澄清件）。
- **按角度的不做项（§10.1）**：必须按 ANG-01～ANG-14 **逐个角度**问需求提出人「这个角度上明确不做什么」，
  而不是只问一句「还有什么不做」。表 14 行齐全，每行写具体不做项（多条用分号）或「不适用：理由」，内容
  ≥6 个字符且不能是「无/暂无/待定」。整表缺失 → **error**；缺角度行、行内为空/占位/过短 → **warning**
  并列出缺的角度。判为不做/下期的能力若关联了 ANG-xx，而该角度的不做项未提及 → **warning**（提示对齐）。
- **范围外质量**：§4 每条至少 8 个字符且不得是占位内容，总数 **≥5 条**（含相邻能力），不满足 → **error**。
- **范围内外交叉检查**：从「功能需求」功能描述列与「范围内」抽取关键词，与「范围外」条目做包含匹配；命中只
  报 **warning**「关键词 X 同时出现在范围内与范围外，请确认归属」（避免同义词误伤）。
- **设计阶段继承**：一阶段/二阶段设计应重复声明澄清阶段的不做项，或注明「本期纳入（附理由）」。缺少「范围外/
  不做」章节或逐条未继承 → **warning**（最多列 10 条；二阶段无章节时只警告一次「设计未声明范围外继承」）；
  简易设计 §3 未覆盖 §1.1 的逐角度不做项、或把不做能力写进 §5.1 功能点 → **warning**。设计继承检验优先用
  逐角度不做项作比对源。
- **检查项**：澄清清单新增 **CL-13**（§10 候选能力清单 ≥8 行、判定合法、不做/下期项已写入 §4、范围外 ≥5 条）
  与 **CL-14**（逐角度向提出人确认不做项，§10 逐角度记录）；简易评审清单新增 **SM-09**（§3 范围外继承且
  未把不做能力写进 §5.1）与 **SM-10**（§1.1 按 ANG 记录不做项）。两阶段 brief 的清单范围分别写作
  CL-01..CL-14 / SM-01..SM-11，评审 pass 这些项时必须引用 §10（或简易设计 §1.1/§3）的对应表行；
  SM-11 引用「## 变更影响」表行。

### 简易模式（小型需求）

`req_create` 之后主控会**立即问你要不要简易模式**（用 `ask_user_question`），拿到回答后调用
`req_mode(action="set", mode="simple"|"standard")`。默认标准模式，流程与以前完全一致。

- **什么时候用**：改动面小、澄清与设计能在一份文档里说完的需求。
- **简易模式少哪些环节**：澄清、一阶段设计、二阶段设计**合并**为一份**轻量**交付件 `simple-design`
  （`design-simple.md`，作者 `req-designer-p2`），只做**一次统一评审**（评审人 `req-quality-reviewer`），
  通过后**直接进入开发**。设计目标是 **15–30 分钟写完**、总行数建议 **≤200 行**：8 节（背景/功能需求/范围外/
  功能原型/设计要点/NFR/假设风险/追踪与冻结，§1.1 记录需求提出人确认的技术栈），NFR **≥4 类**即可；
  **不做**标准模式的完整 DFX 七类细目、WB/DTC 用例集、逐接口错误码表、完整状态机表。
- **仍然保留的质量门禁**：功能需求有 ID/验收/优先级、范围外明确、功能原型可判定、FP→TP 与追踪一致、
  NFR 有目标/测量/设计措施、设计要点足以直接编码、假设与风险已列出、§1.1 技术栈由需求提出人确认；
  统一评审必须按 SM-01..SM-11 逐项给出证据（含 SM-08 澄清角度覆盖、SM-09 范围外继承、SM-10 逐角度不做项、
  SM-11 变更影响就地扩展）
  并**确认可行性**（`feasibilityConfirmed=true`）后才能进入开发；之后的代码评审、测试设计、测试代码评审、
  测试执行、GA 与 AGENTS.md 一致性检查**完全不变**。
- **简易模式下的交接条件**（与标准模式不同的只有"设计依据是哪份文件"）：
  - `simple_review` 评审要求修改后，作者（`req-designer-p2`）**重新提交 `simple-design`**（版本 +1），
    哈希变化后评审意见才能闭环、评审才能再次批准。
  - 代码评审要求返工时，作者（`req-developer`）可在 `code_review` 阶段**重新提交 `dev-report`**
    （先重跑 `req_verify` 更新证据，再更新报告）。
  - 代码评审与测试代码评审的**设计依据是 `design-simple.md`**（简易模式没有 `design-p2.md`），
    插件按 `req_mode` 选材料，评审人不会拿到"该来源不存在"的空设计。
  - 测试计划/测试报告的 **REQ/TP/NFR 注册表取自 `simple-design`**（简易模式没有 `clarification.md`
    与 `design-p1.md`）；未知 TP/REQ、未关联、缺章节等校验规则不变，标准模式行为不变。
- **切换限制**：只能在 `clarifying` 阶段、尚未提交澄清件/可行性时设置；开始工作后不能中途切换；热修不支持简易模式。
- **变更请求**：简易模式开 CR 会回到 `simple_design`（模式保留），关闭 CR 需要统一评审重新批准。

### 变更（CR）场景

在已基线需求上追加功能（CR）时，**受影响的同一功能模块的设计必须一并扩展/修改**，不能只在文末新增一节。

- **开 CR 的可执行清单**（`req_change(action="open")` 直接输出）：列出受影响的基线需求 ID 与新增 REQ ID；列出受影响的既有 FP、MOD、接口、状态/流程、测试点（可先粗列、评审时细化）；受影响模块必须在原设计件中**就地扩展**，接口签名、字段、状态、错误分支、数据表随新能力一并修改；新增能力与既有模块同域时必须扩展该模块，确需新建要写明「为何不能复用」；新增 REQ 影响验收时先重跑澄清并重新冻结范围，再重跑设计、评审与回归。
- **设计件必须包含 `## 变更影响` 矩阵**：受影响条目（REQ/FP/MOD/接口/状态/测试点）| 既有内容摘要 | 变更后内容 | 兼容性（破坏/兼容）| 需更新的既有测试；同时写明对既有行为的保持/改变，并标注需要回归的既有用例。标准 p1/p2 与简易设计 brief 都带「## 变更场景（CR 打开时）」段。
- **评审允许修改冻结件，但仅在 CR 范围内**：未在 CR 范围内的冻结件保持不变，其自身问题不属于本次评审对象；CR 范围内的冻结件必须由评审人检查是否已被正确扩展/修正。上游作者评审时，若被评审交付件没有就地扩展受影响模块、或没有「## 变更影响」小节，应提 major 意见。
- **检查项**：`design-p1` 追加 P1-11、`design-p2` 追加 P2-11（变更影响矩阵 + 受影响模块就地扩展）；简易评审追加 SM-11（简易模式的变更影响已在 §1.1/§5.3 就地扩展既有模块）。brief 的清单范围同步为 `P1-01..P1-11` / `P2-01..P2-11` / `SM-01..SM-11`。
- **软告警口径**（`checkChangeImpact`，只在 CR 打开时对设计类交付件生效）：缺「变更影响」小节 → warning「CR 打开但设计件缺少『变更影响』小节」；有该小节但没有任何 `REQ-`/`FP-`/`MOD-` 标识 → warning「变更影响未列出受影响的 REQ/FP/MOD」；涉及 `MOD-`/文件路径但没写「就地/修改/扩展」→ warning「变更影响未说明既有模块如何被扩展」。**无 CR 打开时完全不产生 warning**，既有需求零影响。

### 开发角色的架构质量要求

开发阶段除了「按设计实现、测试通过」，还必须满足高内聚、低耦合、高复用，并在 `dev-report` §7
给出可核查证据。四条判据同时写在开发 persona、标准/简易 `development` 简报与 `dev-report` 模板里：

- **高内聚**：一个模块/文件只承担一类职责；新增能力若与既有模块同域，必须扩展该模块而不是新建平行
  模块；单文件明显臃肿（例如超过 300 行代码或单函数超过 60 行）需先说明拆分理由，否则拆分。
- **低耦合**：遵守设计件与代码库已声明的依赖方向（例如分层单向）；不得新增反向依赖（低层 import
  高层）；跨模块只经公开接口/注入点交互；契约（退出码、字段白名单、命令表、默认值）必须复用单一来源，
  不得复制常量。
- **高复用**：先搜既有能力（模块、工具函数、注入点、测试驱动）再写新代码；同一逻辑出现 ≥2 处必须
  抽取公共实现；禁止复制粘贴出两套等价实现；确需新建时在 `dev-report` 写「为何不能复用」。
- **可评审**：`dev-report` 必须包含 `## 7. 架构与复用`（模块与职责/行数、依赖方向、复用清单与
  文件:行号、新增公共逻辑、重复实现检查、耦合风险与权衡）；代码评审清单 **CR-11（内聚）/ CR-12（耦合）
  / CR-13（复用）** 逐项核对，且必须引用 §7 的具体行。

**软告警口径**（`validateDevReport`）：缺少 `## 7. 架构与复用` → **error**；有章节但既没有「行」也没有
任何数字 → **warning**「架构与复用未给出行数/数量证据」；章节内出现「复用」但没有任何
`*.py/js/ts/go/java` 文件路径式引用 → **warning**「复用清单未给出具体文件/位置」。两条 warning 不阻断
在途需求，但代码评审可以据此提 finding。

### 挂在哪个会话上

`req_*` 工具与 `/req-*` 命令都只挂在**需求流程 preset 的会话**里（`requirement-*` 共 11 个）。
标准 preset 等其它模式的会话里两者完全不存在：模型看不到工具 schema，命令面板里也没有 `/req-*`。

- **空白会话切 preset 会立即生效**：GUI 里会话通常先以默认 preset 创建，再把 preset 切到需求流程；
  插件监听 `agent-preset/selected`，切换当时就挂载，切走时立即把工具、命令、提示词段一并卸载（不会只是隐藏）。
- **插件加载时补挂**：插件重载（或会话先于插件存在）时，`apply()` 会给已经活着的需求流程会话补挂，
  单个会话挂载失败只记一条 warn，不影响其它会话。
- 同一会话切换 requirement 角色（如主控 → 开发）会重建角色人设段，角色身份始终取自当前 preset。
- **命令的注册方式**：`/req-*` 命令通过「插件上下文 + Agent scope 标签」派生的载体注册
  （`ctx.extend({ [dsh.scope]: agent })`）。不能用 `agent.ctx.commands`：Agent 上下文的祖先链上
  只有 agent-loop 注入的 `tools`/`systemPrompt`，没有 `commands`，Cordis 会抛
  `cannot get property "commands" without inject`（历史 bug：它曾把工具面一起拖垮）。
  载体沿原型链找 scope 符号；找不到时只降级命令，工具照常挂载。
- `mountAllSessions: true` 是刻意的例外：任何 preset 的会话都挂载工具与命令。

| 命令 | 作用 |
|---|---|
| `/req-new <描述>` | 创建需求并启动全流程 |
| `/req-status [需求ID]` | 查看状态与门禁阻塞项（直接显示，不花 token） |
| `/req-next [需求ID]` | 让主控继续推进 |
| `/req-answer <回答>` | 回答当前澄清问题 |
| `/req-pause` / `/req-resume` | 暂停 / 恢复自动续跑 |
| `/req-cr <变更描述>` | 发起范围/措辞变更 |
| `/req-improvements` | 查看插件通用改进项 |
| `/req-improvement IMP-0001 accept\|reject\|done --note "..."` | 人工 triage 改进项 |
| `/req-doctor` | 自检 preset、角色、git、命令配置、shell |

模型侧工具统一以 `req_` 前缀出现：`req_create`、`req_mode`、`req_status`、`req_brief`、`req_review_input`、`req_artifact`、`req_review_submit`、
`req_finding`、`req_advance`、`req_question`、`req_scope_confirm`、`req_config`、`req_dev_start`、`req_verify`、
`req_defect`、`req_change`、`req_escalate`、`req_ga`、`req_cancel`、`req_drive`、`req_improvement`、`req_list`、`req_doctor`（共 23 个）。

命令与工具都只在该 preset 的会话里存在，所以 `/req-new` 里的 preset 检查只是防御（例如来自旧 UI 的过期调用），
正常使用中不会看到那条报错。

## 评审隔离：审查角色与执行角色完全独立

评审人**没有任何文件、搜索、命令或提问工具**，因此不存在第二条信息通道。它能看到的一切都由插件交付：

- `req_review_input` 把该阶段指定的本地来源装成一份材料并分页返回。每阶段材料清单固定：

  | 评审阶段 | 材料 |
  |---|---|
  | 澄清评审 | 原始需求、澄清问答、澄清件、可行性评估、归档状态 |
  | 一阶段评审 | 原始需求、澄清问答、澄清件、一阶段设计、归档状态 |
  | 二阶段评审 | 原始需求、澄清问答、一阶段设计、二阶段设计、归档状态 |
  | 代码评审 | 原始需求、澄清问答、二阶段设计、开发报告、**base..HEAD 的完整 diff**（含改动文件清单）、AGENTS.md、验证证据（命令/退出码/日志尾部）、归档状态 |
  | 测试代码评审 | 原始需求、澄清问答、测试计划、二阶段设计、**仅测试文件的 diff** |
  | GA 分析 | 生命周期摘要（阶段流转、评审轮次与意见分布、缺陷分布、验证证据、澄清规模），**不含 ID、路径、代码、人员** |

- 分页取完才能提交：`req_review_submit` / `req_improvement(submit)` 会拒绝「没取材料」「没取完」「材料已过期」三种情况。
  交付件或代码在取材料后变化（哈希变了）即视为过期，必须重新取。
- **阶段边界**：材料只含本阶段与之前阶段的产物。后续阶段的设计、开发、测试产物一律不进材料，
  归档状态也只报告范围内文件（只列指定交付件的已归档/未归档，不列目录里的其它文件）。
- **上游作者作评审人时**（澄清人评一阶段设计、一阶段设计人评二阶段设计）：材料里带「你的上游基线」段，
  明确它要以自己上一阶段的冻结产出（澄清件+可行性 / 一阶段设计）为基准，只判断被评审件是否忠实还原冻结件，
  不得引用、也不得假设任何后续阶段产物；同时它的 `req_brief` 输入清单也被裁剪到本阶段及之前，
  并强制包含被评审交付件。
- 每次评审都在 `reviews/*.md` 里记下所用材料的 sha256，审计时可核对评审人看到的到底是什么。
- 主控拿到的简报里附带「评审隔离（必须遵守）」段：给评审人的 prompt 只能放简报本身与「先取材料」的指令，
  不得加入主控的推理、作者自述或任何它自己总结的材料。

## 角色与门禁

| 阶段 | 作者角色 | 关键门禁 |
|---|---|---|
| 澄清 | 澄清人 | 问题清零、范围冻结、可行性、技术栈已由需求提出人确认、澄清角度覆盖表（CL-12）、范围框定（§10 候选能力清单 / 逐角度不做项 / §4 ≥5 条，CL-13/CL-14） |
| 澄清评审 | 质量评审人 | 意见闭环、批准、可行性确认 |
| 一阶段设计 | 一阶段设计人 | REQ→FP→TP 全覆盖、可靠性、NFR 响应、现状与影响、原流程复用/改造 |
| 一阶段评审 | 澄清人 + 一阶段评审人 | 双批准、意见闭环、哈希一致 |
| 二阶段设计 | 二阶段设计人 | FP→MOD→WB、TP→DTC、接口/异常 |
| 二阶段评审 | 一阶段设计人 + 二阶段评审人 | 双批准、意见闭环、哈希一致 |
| 开发 | 开发 | 分支/base、构建+单测+功能测试证据、工作区干净、交付 `AGENTS.md` |
| 代码评审 | 代码评审人 | 批准、意见闭环、代码指纹一致 |
| 测试设计 | 测试 | 独立设计、NFR 验证、TC 覆盖 TP/REQ |
| 测试代码评审 | 代码评审人 | 轻量评审测试代码 |
| 测试执行 | 测试 | 全用例执行、NFR 证据、缺陷全闭环、指纹一致 |
| GA 分析 | 改进分析人 | 只提交项目无关的通用改进项 |
| GA | 主控 | 生成 `ga.md`，冻结需求 |

角色边界由 preset 的**能力**保证，不靠提示词自觉：

| Capability | preset | 工具面 |
|---|---|---|
| `dispatch`（调度） | `requirement-lead` | 只读文件 + 搜索 + 提问 + todo + `subagent`（只允许委派其余 10 个 preset，深度 1） + 子代理控制 |
| `author`（产出交付件） | `requirement-clarifier`、`requirement-designer-p1`、`requirement-designer-p2` | 只读文件 + 搜索 + 提问 + todo；`AGENTS.md` 说明可读 |
| `engineer`（实施） | `requirement-developer`、`requirement-tester` | 读写文件 + shell + 后台作业 + 提问 + todo |
| `review`（隔离评审） | `requirement-quality-reviewer`、`requirement-reviewer-p1`、`requirement-reviewer-p2`、`requirement-code-reviewer`、`requirement-improvement-analyst` | **只有 todo + 时间上下文**：没有文件、搜索、shell、提问，唯一材料来源是 `req_review_input` |

> 上游作者参与评审时（澄清人评一阶段设计、一阶段设计人评二阶段设计）仍持有 `author` 能力面，因为它们同时要写自己的交付件；
> 它们的评审材料同样先经过阶段裁剪（不带任何后续阶段产物），并在材料里以「上游基线」标注它们自己的冻结产出。
> 独立验证的责任落在同阶段的专职评审 preset 身上。

## 配置

在 profile 的 `cordis.patch.yml` 里按行 id 覆盖（匹配的覆盖会整份替换 `config`，所以只写要改的字段也可以，未写字段回落到默认值）：

```yaml
- id: requirement-lifecycle
  config:
    autoDrive: false            # 关掉自动续跑，只手动 /req-next
    maxAutoContinuations: 8     # 自动续跑上限
    controlDir: 'D:/work/proj'  # 固定控制目录（默认用会话工作目录）
    bannerCacheMs: 1500         # 工作流横幅缓存；0=每次重新读
```

| 字段 | 默认 | 含义 |
|---|---|---|
| `enabled` | `true` | 关掉后不注册任何工具/命令 |
| `autoDrive` | `true` | 回合结束后自动续跑（只在主控会话、且需求未阻塞/未暂停时） |
| `maxAutoContinuations` | `20` | 自动续跑上限，达到后暂停并要求 `/req-resume` |
| `mountAllSessions` | `false` | 所有 preset 的会话都挂载工具与命令（默认只挂 requirement 角色会话） |
| `controlDir` | `''` | 控制目录；空=会话工作目录 |
| `commandTimeoutMs` | `1200000` | 单条构建/测试命令超时 |
| `workflowSection` / `roleSections` | `true` | 是否注入阶段横幅 / 角色人设 |
| `bannerCacheMs` | `1500` | 横幅缓存毫秒数，`0` 关闭缓存 |

## 关键规则

- 技术栈口径：澄清阶段**不得自行替需求提出人决定技术栈**，但**必须**把「预期编码技术栈」列为对提出人的
  阻塞问题（给 2–4 个候选 + 推荐项与理由，推荐项优先沿用现有技术栈），并把答复记录在澄清件
  §技术栈与运行环境（需求提出人确认）；未确认时不得进入设计阶段。
- 澄清角度覆盖：标准模式澄清件 §9（CL-12）与简易模式 `simple-design` §1.1（SM-08）都必须逐项覆盖
  ANG-01～ANG-14，每项给出结论或「不适用：理由」；缺项、未知编号、表格行无结论只产生 **warning**，
  不阻断在途需求。
- 范围框定：§10 候选能力清单 ≥8 行（判定 做/不做/下期，判为不做/下期的必须写进 §4 范围外）、§4 范围外
  ≥5 条具体项（每条 ≥8 字符，不能写「无/暂无/待定」）→ 不满足为 **error**；§10.1 逐角度不做项整表缺失
  为 **error**，缺角度行/行内为空或占位为 **warning**；范围内外关键词重叠、设计阶段未继承不做项只产生
  **warning**（详见「范围框定」与检查项 CL-13/CL-14、SM-09/SM-10）。
- 设计/开发阶段**必须遵循**已确认的技术栈，偏离必须写明理由并经评审；简易模式在 `simple-design`
  §1.1「技术栈（需求提出人确认）」记录同一口径，未覆盖时由 designer 通过主控向提出人补问，不得默认沿用或自行选择。
- 每个需求一个 git 分支；普通需求在开发入口建分支，热修在入口建分支。
- 交付件变化会使已有评审批准失效；代码变化会使代码评审失效。
- 评审意见 `minor` 仅限格式/表达且可豁免；`blocker/major` 必须闭环或真人裁决。
- 测试缺陷含 `minor` 必须全部闭环才能 GA。
- 缺陷「修复→回归验证」是硬链路：`req_defect(action="verify")` 前必须有一条非基线、`functional`/`test`
  的最新证据，且 **exit 0、指纹等于当前代码、时间晚于修复时间**；任一条不满足会被拒绝并提示重新
  `req_verify`（`reject` 不需要回归证据）。
- 开发与测试是两套独立测试：开发按二阶段设计写单测+功能测试；测试角色从测试视角独立设计。
- GA 通用改进项只保留通用模式、根因、建议、目标资产、出现次数；不写项目名、需求/评审/缺陷 ID、功能名、路径、代码、人员姓名。
- 自动续跑遇用户中断（aborted）、报错、token 上限都不会自己继续；连续两轮没有进度会暂停。
- 评审人看不到 diff 之外的仓库内容；diff 没覆盖到的部分不能假设，只能作为 finding 提出或明确标注未覆盖。
- 需求文档是资产：`.requirements/<id>/` 是事实源，`<代码目录>/docs/<id>/` 是版本化副本，每次交付件/评审/GA
  都会自动 commit（`docs(<id>): <原因>`）；`docs/` 被 `:(exclude)docs` 排除在代码指纹、评审 diff 与测试代码指纹之外。
  仓库忽略 `docs/` 时只给警告，不改项目 `.gitignore`。
- 简易模式只合并「澄清 + 两阶段设计」为一份 `simple-design` 并做一次统一评审；开发之后的所有阶段与质量门禁
  （AGENTS.md 一致性、证据、缺陷、NFR 验证、GA）与标准模式完全一致。
- 仓库根 `AGENTS.md` 必须与 `agents-guide` 交付件逐行一致（忽略生成标记行）：`development`、`code_review`、
  `testing` 门禁都会校验，`req_ga` 再校验一次，不一致直接阻止 GA。

## 交付件目录

两处，职责不同：

```text
<控制目录>/.requirements/REQ-YYYYMMDD-NNN/     # 事实源（权威，插件写入）
  requirement.md  qa.md  clarification.md  feasibility.md
  design-simple.md（简易模式）  design-p1.md  design-p2.md  dev-report.md  agents-guide.md
  test-plan.md  test-report.md  traceability.md  ga.md
  reviews/<stage>-r<n>.md
  evidence/*.log                                # 证据日志（不是文档资产）
  state.json  events.jsonl  scope-baseline.json  # 运行状态（不是文档资产）

<代码目录>/docs/REQ-YYYYMMDD-NNN/              # 版本化交付副本（随代码提交，历史即版本）
  上述文档 + reviews/ + README.md（索引；说明事实源、阶段、状态与文件清单）
```

- 导出内容：13 个文档（含简易模式的 `design-simple.md`）、`reviews/**`、POST-GA 补充 Markdown（存在才复制）
  与自动生成的 `README.md`；`state.json`、`events.jsonl`、`scope-baseline.json`、`evidence/**` **不会**进入 `docs/`。
  导出时会把完整密钥形态（`sk-` + 20 位以上）替换为 `sk-****`，事实源 `.requirements/<id>/` 保持原文
  （审计原文不入库），因此仓库受控文件里 0 处完整密钥。
- 提交时机：交付件（`docs(<id>): <kind> v<n>`）、评审（`docs(<id>): review <stage> r<n>`）、GA（`docs(<id>): ga`）；
  内容无变化不产生 commit，提交失败只作为警告返回。
- `git log -- docs/<id>` 就是这套文档的版本演进；查看某次评审用 `git show <commit>:docs/<id>/reviews/...`。

## 开发

```bash
node scripts/build-lib.mjs   # src/*.ts → lib/*.js（用 Node 内置类型擦除，无依赖）
node scripts/gen-patch.mjs   # roles.js → cordis.patch.yml
node --test test/plugin.test.mjs test/rules.test.mjs test/isolation.test.mjs
node test/lifecycle.test.mjs # 端到端：澄清→设计→开发→测试→GA（需要 git 和 node 在 PATH）
```

`test/plugin.test.mjs` 的 stub 按 Agent id 记录注册项，并用 `selectPreset()` 重放「空白会话切换 preset」：
`recompose` 之后 append `agent-preset/selected`，因此挂载/卸载时机与真实 Harness 一致。

`src/` 是从 opencode 版带过来的领域层（状态机、门禁、校验、存储、服务），迁移时做了三处改造：
`dev.ts` 的 shell 执行改走 `shell-run.ts` 的可注入 runner；`create.ts` 去掉了 opencode 专属的 `doctor`；
`git.ts` 增加了 `ensureGitWorkspace()`，让 `req_create` 在非 git 目录里自动初始化并建基线提交。
改完 `src/` 必须跑一次 `node scripts/build-lib.mjs`：`lib/` 完全由 `src/` 生成，两者不一致会被测试发现。

> `.runtime.log`（每次 `apply()` 清空重写）是**临时诊断**产物：记录 `apply.*`、`agent.created`（含
> composed/recorded/header 三个 preset 来源）、`preset.selected`、`mount.*`、`status.mount`，用来排查 GUI
> 里看不到的挂载失败。定位完请删除，不要提交或打包。

## 限制

- 需求代码目录不要求事先是 git 仓库，但工作区必须可写：`req_create` 需要在那里 `git init` / 建基线提交。
  目录不可写、或 git 不可用时创建需求会直接失败（不会留下半初始化的需求）。
- 插件不创建 worktree；并发需求需要各自独立的工作目录。
- 角色身份取自会话的 preset。`req_*` 工具与 `/req-*` 命令只存在于 requirement preset 的会话中：
  其它 preset 里既没有工具 schema，也没有命令；从 requirement preset 切走后立即卸载。
  `req_create` 这类主控操作不再对普通会话开放（唯一例外是 `mountAllSessions: true`）。
- 子代理看不到主控会话历史，阶段简报必须随 `prompt` 传下去（`req_brief` 会把 agent_preset 和调用写法一并给出）。

## 许可与版权

- 版权所有 © 2026 **dong-yunyun**。All rights reserved.
- 本项目采用 **PolyForm Noncommercial License 1.0.0**（SPDX：`PolyForm-Noncommercial-1.0.0`），全文见 [LICENSE](LICENSE)。
- **仅限非商业用途**（noncommercial purposes，具体判定见许可正文的 *Noncommercial Purposes* 一节）；
  任何商业使用（含商业产品、付费服务、企业内部经营性使用等）需事先取得著作权人的**书面授权**。
- 二次分发必须随附本许可与版权声明，并遵守许可中的 *Distribution License* 与 *Changes and New Works License* 条款。
