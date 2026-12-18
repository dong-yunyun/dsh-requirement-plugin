# dsh-requirement · 需求全流程

把一条需求从澄清、两阶段设计、评审、开发、测试推进到 GA，并在 GA 时沉淀与项目无关的通用改进项。
DeepSeek Harness 插件（Host bundle），由 opencode 版 `opencode-requirement-plugin` 改造而来；
改造映射与取舍见 [docs/MIGRATION.md](docs/MIGRATION.md)，**当前行为规格**见 [docs/SPEC.md](docs/SPEC.md)。

## 它做了什么

- **11 个角色 Agent preset**：主控、澄清人、质量评审人、一阶段设计/评审、二阶段设计/评审、开发、代码评审、测试、改进分析。
- **确定性状态机与门禁**：不能跳阶段；评审意见闭环、交付件哈希、代码指纹、测试证据都可校验。
- **真实执行构建/测试命令**：`req_verify` 走 Harness shell 服务（无则回落直接进程），记录退出码、日志、耗时与指纹，不采信 Agent 自述。
- **需求文档本地导出（过程产物）**：事实源是 `<控制目录>/.requirements/<需求ID>/`，每次交付件/评审/GA 变化都会把文档导出到
  `<代码目录>/docs/<需求ID>/` 供本地查阅（完整密钥脱敏）；该副本是过程产物，**永不提交到代码仓库**，也不会产生
  `docs(<需求ID>): …` 提交；`docs/` 不参与代码指纹与评审 diff。
- **git 交付产物卫生**：共享分类器（`src/deliverables.ts`）区分可入库交付物与过程/结果产物；证据、覆盖率、日志、缓存、
  构建输出等不进入基线、代码指纹与评审材料，并在开发到 GA 的门禁中被审计阻断（仓库根 `build/` 是构建脚本目录，属源码入库；
  嵌套 `*/build/` 仍是构建输出）。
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
基线提交**只暂存交付物分类器允许的文件**：`node_modules/`、`.requirements/`、`.opencode/`、`.codegraph/`、测试/浏览器证据
（`tests/evidence/`、`evidence/` 等）、`coverage/`、`test-results/`、`dist/`、嵌套 `*/build/`（仓库根 `build/` 是构建脚本目录，不排除）、`*.log`、`docs/REQ-*/` 等过程/结果产物
写进 `.git/info/exclude`（只影响本克隆，不改你的 `.gitignore`）；已有产物留在本地、不进入基线提交，创建结果会给出排除告警。
机器没有全局 git 身份时用 `-c user.name/--email` 临时身份提交，不写全局配置。
**已有仓库、已有提交不会被改动**（不 init、不加提交，也不改其 `.git/info/exclude`）。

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
  CL-01..CL-16 / SM-01..SM-16，评审 pass 这些项时必须引用 §10（或简易设计 §1.1/§3）的对应表行；
  SM-11 引用「## 变更影响」表行；CL-15/SM-12 见「界面类需求的设计交付物」。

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
  统一评审必须按 SM-01..SM-16 逐项给出证据（含 SM-08 澄清角度覆盖、SM-09 范围外继承、SM-10 逐角度不做项、
  SM-11 变更影响就地扩展、SM-12 界面类需求的示意图/元素清单/布局状态/元素映射与交付文件清单）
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
- **检查项**：`design-p1` 追加 P1-11、`design-p2` 追加 P2-11（变更影响矩阵 + 受影响模块就地扩展）；简易评审追加 SM-11（简易模式的变更影响已在 §1.1/§5.3 就地扩展既有模块）。brief 的清单范围同步为 `P1-01..P1-15` / `P2-01..P2-17` / `SM-01..SM-16`。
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

### 构建与工具链原则（IMP-0045 / TODO 第 10 项）

生成/初始化代码仓时必须遵守以下构建原则，设计模板、开发报告、`AGENTS.md` 模板、角色简报/persona 与评审/测试检查项
使用同一口径：

- **区分自研源码与可重建依赖/工具链缓存**：自研源码（含仓库根 `build/` 下的构建与清理脚本）必须纳入版本库；
  有官方来源的依赖与工具链在构建阶段下载，本地缓存可复用但不持久化入库；`node_modules/`、`.rust/`、`.toolchain/`、
  `.venv/` 等缓存/工具链目录只留本地并按忽略规则处理；已进 git 索引的用 `git rm --cached` 移出索引，**不删除本地缓存**。
- **锁定可复现版本**：依赖锁文件（如 `package-lock.json`、`Cargo.lock`、`go.sum`）入库；git 依赖固定到具体
  commit 或 tag；工具链固定版本文件（如 `.nvmrc`、`rust-toolchain.toml`、`.tool-versions`）。
- **构建脚本目录与缓存清理**：仓库根 `build/` 集中存放构建与清理脚本并入库；提供缓存清理命令
  （如 `build/<script> -Clean`，示例 `build/build.ps1 -Clean`），清理不删除源码与锁文件。
- **网络边界**：明确构建阶段是否需要网络（下载依赖/工具链 vs 复用本地缓存）；运行时是否依赖网络单独说明。
- **忽略规则与文档**：同步更新仓库忽略规则（`.gitignore` 或 `.git/info/exclude` 覆盖缓存/工具链目录）与
  构建/开发文档（`README.md`、`AGENTS.md`）。

**落地位置与强校验口径**：

- **设计件**：`design-p2` 新增 §15「构建与工具链」、`simple-design` 新增 §14「构建与工具链」（共用同一模板块）；
  `validateP2` / `validateSimpleDesign` 缺章节、占位内容或五类要素缺任一 → **error**；设计评审简报要求追加核对。
- **开发报告**：`dev-report` 新增 §8「构建与工具链」（8.1 自研源码与可重建依赖/工具链缓存、8.2 可复现版本锁定、
  8.3 构建脚本目录与缓存清理、8.4 网络边界、8.5 忽略规则与文档同步）。`validateDevReport`：缺 `## 8. 构建与工具链`
  → **error**「缺少章节：8. 构建与工具链」；章节为空/占位 → **error**；五类要素缺任一项 → **error**「缺少关键要素：…」。
  校验只看正文内容（表格/列表），标题/引用说明文字不算证据。
- **`AGENTS.md`**：模板与校验要求 §7「构建与工具链约定」（同五类要素）；`validateAgentsGuide` 缺章节或关键要素 → **error**。
- **检查项与范围**：代码评审 **CR-18**（构建与工具链原则）、测试 **TS-22**（实际执行缓存清理并重新构建、锁文件/
  工具链固定版本入库、缓存未入索引且被忽略、网络边界与文档一致）；简报范围同步为 `CR-01..CR-18`、`TS-01..TS-22`。
- **分类器/忽略规则**：根 `build/**` 归为 `script` 允许入库；嵌套 `*/build/**` 仍是结果产物；新增
  `.toolchain/`、`.venv/` 缓存规则，`.git/info/exclude` 使用 `*/**/build/` 只忽略嵌套 build、不忽略根 `build/`。

### 测试用例思考框架

测试角色不是「凭经验补几条用例」，而是从需求与验收标准出发，先拆**可观察的判定点**（测试条件），再
**逐条过** 10 种测试方法与 22 类启发式。**每类都必须写「是否适用 + 产出的 TC 或不适用/无产出理由」**；
不同需求适用面不同，允许「不适用 + 理由」，但**不允许跳过不写**。同一段硬性框架写在 `req-tester`
persona、标准 `test_design` / `testing` 简报与简易 `test_design` 简报里。

| 10 种测试方法（§8.1） | | | | |
|---|---|---|---|---|
| M-01 验收测试 | M-02 等价类划分 | M-03 边界值分析 | M-04 判定表/因果图 | M-05 状态迁移 |
| M-06 场景法 | M-07 错误推测 | M-08 组合/正交 | M-09 探索式 | M-10 故障注入/非功能 |

| 22 类启发式（§8.2） | | |
|---|---|---|
| H-01 结构与功能（SFDIPOT） | H-02 状态与生命周期 | H-03 业务规则与边界 |
| H-04 交互与可用性 | H-05 数据形态与生命周期（CRUD+） | H-06 数据一致性与持久化 |
| H-07 隐私与合规 | H-08 输入攻击 | H-09 安全与越权 |
| H-10 时间与时序 | H-11 并发与共享状态 | H-12 环境与平台 |
| H-13 资源与容量 | H-14 安装/升级/迁移 | H-15 变更影响（RCRCRC） |
| H-16 兼容与回滚 | H-17 性能与成本 | H-18 可靠性与故障恢复 |
| H-19 可观测性 | H-20 文档与契约一致性 | H-21 判定标准（FEW HICCUPPS） |
| H-22 探索式与历史缺陷（含 fuzz） | | |

- **规则**：① 从需求/验收标准拆判定点；② 先按 M-01～M-10 逐条推导、再按 H-01～H-22 逐类发散
  （每类 1–3 句「如果……会怎样」）；③ 去重 + 按风险×频率排序，至少保留 1 条「低概率高后果」；
  ④ 写覆盖矩阵与缺口；⑤ 冻结用例后再执行，执行中新场景只能新增用例并注明触发原因。
- **§8～§10 结构**（标准与简易模板同构）：§8.1 方法表（`方法 | 是否适用 | 代表性 TC | 不适用/无产出理由`，
  10 行）、§8.2 启发式表（`启发式 | 是否适用 | 触发问句 | 产出的 TC | 不适用/无产出理由`，22 行）、
  §9 覆盖矩阵（`REQ | 验收标准 | TC | 证据` + 未覆盖项与风险）、§10 退出准则（进入/退出准则、暂停恢复、
  缺陷分级、按影响面的回归范围依据）。旧「环境与数据」「通过标准」两节并入 H-12/H-13 与 §10。
- **检查项**：测试清单追加 **TS-10**（§8.1 全部过一遍）、**TS-11**（§8.2 全部过一遍、不得跳行）、
  **TS-12**（§9 REQ→验收→TC→EV 可追溯）、**TS-13**（§10 退出准则/分级/回归依据），简报写作 `TS-01..TS-22`（TS-14～TS-22 见下文；TS-22 见「构建与工具链原则」）。
- **error / warning**：缺 §8/§9/§10 任一章节 → **error**；§8.1 缺 `M-xx` 或 §8.2 缺 `H-xx` → **error**
  「§8.1 缺少方法 M-xx」/「§8.2 缺少启发式 H-xx」；行内「是否适用」为空、既无 TC 也无「不适用/无产出」
  理由、§8.2「触发问句」为空 → **warning**；既有的 TP/REQ 引用与 TC 覆盖校验不放宽。
- **影响**：这是新契约——**旧 `test-plan` 缺 §8 会被 `req_artifact` 直接 error 拦住**，在途需求需按新模板
  补齐 §8～§10 后再提交；模板与夹具已同步，标准/简易模式口径一致。

### 测试设计以设计条目为输入（覆盖 / 存在性 / 契约接线）

- **设计条目注册表**（`src/design-registry.ts`）：按执行模式从上游交付件确定性抽取
  `{id, kind, source, section, refs}`。标准模式取 clarification 的 REQ、design-p1 的 FP/TP、
  design-p2 的 MOD/IF/WB/DTC 与接口契约项（IF/FIELD/FRAME/UI）；简易模式取 simple-design 的
  REQ/FP/TP/MOD 与契约项。重复 ID、非法 ID、缺失表格/章节、孤儿引用都报 **error**，不会静默丢行；
  设计要求没有对应表格时明确报错（design-p2 §3.1「接口契约字段与界面元素清单」或 simple-design §5.3
  的模块/契约表），无契约项须显式写「不适用：无接口/帧/界面字段」。
- **test-plan 强制章节**：`## 6. 设计条目覆盖矩阵`（`设计条目 | 条目类型/来源 | 对应TC | 证据/断言`）、
  `## 7. 存在性/负向测试`（`条目 | 预期 | 判定方式 | 对应TC`）、
  `## 11. 契约接线矩阵`（`契约项ID | 生产端 | 传输帧 | 消费端 | TC/证据`）。
  `validateTestPlan` 校验：注册表每条设计条目至少一个 TC/证据（缺项 error 列出缺少的条目 ID 并阻断
  `test_design`）；FP/MOD/IF/FIELD/FRAME/UI 每条至少一行存在性/负向测试；每个契约项至少一行
  生产端→传输帧→消费端断言且引用已有 TC（「不适用：无接口/帧/界面字段」只在无契约项时允许）；
  REQ/FP/TP/TC 全覆盖、无孤儿引用、重复/计数复算与编号格式（3 位数字）均为 error（IMP-0024）。
  仅测构造函数/纯函数不算契约覆盖。
- **test-report 强制章节**：`## 7. 计划 vs 实际执行`（表头含 `TC | 计划 | 实际结果 | 证据ID | 升级ID | 接受项键`，
  列出测试计划全部 TC 的计划/实际结果与证据 ID，且与「用例结果」一致）、`## 8. 未覆盖/未自动化条目`（表头含
  `条目 | 类别/原因 | 升级ID | 接受项键 | 接受结论`）。未执行/未覆盖/未自动化/人工走查/无法测量条目必须逐行带
  `升级ID`（ESC-xxx）与 `接受项键`（精确键：ID/路径/命名空间/label，全等禁止子串；通配仅显式 `*`/`全部`），
  且该升级已 `resolved` 并在 `acceptedItems` 中精确接受该键（`req_escalate(action="resolve", acceptedItems=[...])`；
  未执行 TC 须在 `接受项键` 精确含该 TC-ID），否则 `validateTestReport` error（`ERR-ESC-001/002/004`，附可接受键
  清单与示例），`testing`/`ga_analysis` 门禁阻断；报告其他位置的「未自动化/人工走查/无法测量/无浏览器/人工确认」
  风险行必须同行写 `升级ID` 与 `接受项键：<keys>`（或紧凑 `ESC-001[TC-001]`），不能只写正文放行。新需求
  （`escalationRefMode="structured"`）缺键报 `ERR-ESC-002`；旧需求/旧文档（legacy）允许从条目、约束或 ESC 前短语
  推导精确键并发 warning，匹配规则一致（`decision` 自由文本与子串永不参与）。旧 state 中无 `acceptedItems` 的
  已解决升级不视为接受任何条目。
- **评审材料与 GA**：`req_review_input` 材料新增「已接受的升级与豁免（真人裁决）」表（展示 ESC、裁决、
  `acceptedItems` 与 canonical「接受项键」）；`req_status` 展示升级与接受键；`test_code_review` 材料带「测试设计
  评审依据（设计清单）」，且 `reviewSubmit` 会先行校验 test-plan 的设计条目覆盖/存在性/契约接线/风险升级（不通过
  不允许进入评审）。`ga.md` 新增「已接受的升级与豁免」节（含 canonical 接受键），已接受风险进入后续验收判断。
- **检查项**：测试清单追加 **TS-14**（覆盖矩阵齐备、缺项阻断）、**TS-15**（存在性/负向测试）、
  **TS-16**（计划 vs 实际执行 + 未覆盖项逐条真人接受升级）、**TS-17**（契约接线矩阵）、**TS-18**（界面类交付真实入口冒烟证据）；
  代码评审清单追加 **CR-14**（契约项生产—传输—消费端端到端实现/断言）、**CR-15**（界面冒烟证据）、
  **CR-16**（设计—实现文件清单一致）；测试代码评审追加 **TR-06**（覆盖全部契约接线项与
  设计条目）。**TS-19**（缺陷回归分层：局部优先、全局一次、轮次清晰）。简报范围同步为
`TS-01..TS-22`、`CR-01..CR-18`、`TR-01..TR-07`（CR-17/TR-07 见「评审检视范围」，CR-18/TS-22 见「构建与工具链原则」）。

### 界面类需求的设计交付物（UI/GUI）

- **确定性判定**（`src/ui-design.ts`，规则也写进模板）：显式「界面类需求：是」→ 界面类；显式「界面类需求：否」→
  非界面类；无声明时，功能需求/功能原型章节含 前端/GUI/页面/界面/浏览器/DOM/CSS/视口 等关键词、或出现
  界面示意/界面元素清单/界面元素映射表/UI-NNN → 界面类。范围外/范围框定章节不参与关键词判定
  （「不做 GUI/界面」不会把非界面需求误判为界面类）。
- **强制章节**（仅界面类需求，缺任一 **error**）：
  - **澄清件 §12 / 简易设计 §9**：低保真界面示意图或页面流向图（mermaid/ASCII 图代码块或图片引用）+
    界面元素清单表 `元素ID | 区域 | 必需元素 | 状态 | 操作路径 | 目标视口`（元素 ID 为 UI-NNN，目标视口写明确尺寸如 1280x800）；
  - **一阶段设计 §11 / 简易设计 §10**：详细线框图/布局图（区域位置与层级、固定尺寸或栅格、最小视口、滚动策略、
    颜色/字体规范、状态样式，含图代码块/图片引用）+ 交互流程与状态矩阵表
    `状态 | 触发 | 界面表现 | 操作 | 下一状态`（每行可判定）；
  - **二阶段设计 §3.2/§3.3 / 简易设计 §11**：界面元素映射表
    `元素ID | 区域/元素 | DOM选择器/CSS | 文件 | 接口字段/帧字段 | 状态` + 交付文件清单
    `文件路径 | 职责 | 对应元素/区域`；澄清元素清单的每个 UI-NNN 必须逐一映射，并在交付文件清单的
    「对应元素/区域」中被覆盖；映射表「文件」列的路径必须列入交付文件清单。
  - 设计注册表把映射表中的 UI-NNN 作为 **UI** 设计条目、把模块路径/映射文件/交付文件清单抽取为必需交付文件；
    测试计划 §6 设计条目覆盖矩阵、§7 存在性/负向测试、§11 契约接线矩阵必须覆盖每个 UI-NNN。
- **检查项**：CL-15（澄清）、P1-12（一阶段设计）、P2-12（二阶段设计）、SM-12（简易设计）；
  范围编号同步为 `CL-01..CL-16`、`P1-01..P1-15`、`P2-01..P2-17`、`SM-01..SM-16`。
- 非界面类需求不强制这些章节（模板默认写「界面类需求：否」）。

### 界面类交付的真实入口冒烟（smoke）

- **命令槽位**：`req_config(commands={smoke:"..."})`；`autoDetectCommands` 自动识别 package.json 的
  `test:smoke` / `smoke`；`req_verify(names=["smoke"])` 按通用命令机制执行并以 `kind="smoke"` 记录证据
  （退出码、日志、耗时、代码指纹）。界面类需求或含前端/静态资源变更（diff 或设计声明含
  html/css/scss/vue/svelte/jsx/tsx，或 `public/static/assets/web/frontend/client/ui/www` 目录下的 js/ts；
  UI 需求本身即触发）的交付，在 `development`、`code_review`、`test_code_review`、`testing`、`ga_analysis`
  门禁必须存在**当前代码指纹下、非基线、exit=0** 的 smoke 证据，日志必须通过以下协议：
  - `SMOKE_HTTP_OK url=<url> status=200 mime=<mime>`：启动真实服务后 GET 页面；
  - `SMOKE_ASSET_OK url=<asset> status=200 mime=<mime> bytes=<n>`：页面引用的每个静态资源逐个断言
    HTTP 状态/MIME/非空（bytes>0）；
  - `SMOKE_ASSETS_OK count=<n>`：资源汇总，count 必须等于 SMOKE_ASSET_OK 明细行数（且至少一条明细）；
  - `SMOKE_BROWSER_OK viewport=1280x800 interaction=<动作>`：有浏览器时无头浏览器按 1280×800 渲染并至少驱动一次关键交互；
  - 环境无浏览器时前两层仍须执行；真实渲染风险须由真人
    `req_escalate(action="resolve", acceptedItems=["smoke:browser"])` 明确接受，否则门禁阻断；
  - 校验只读取证据日志的 stdout/stderr 输出段（日志头里重复的 command 行不算标记）。
- **检查项**：TS-18（测试）、CR-15（代码评审）；brief/persona 同步。

### 设计—实现—测试对账

- 共享注册表 `design-registry.ts` 额外抽取设计声明的必需交付文件（MOD 表路径、界面元素映射表文件列、
  交付文件清单；标准/简易模式都抽取）；`reconcile.ts` 在 `development`、`code_review`、`test_design`、
  `test_code_review`、`testing`、`ga_analysis` 门禁逐个检查这些相对路径在代码目录**存在且非空**
  （目录需非空）：缺失/为空为 **blocker**，除非存在已 `resolved` 且 `acceptedItems` 接受
  `file:<path>` 的升级（接受后仍给出 warning），或通过变更流程改写设计文件清单；绝对路径/`..` 直接 blocker。
- 界面元素/接口条目的测试覆盖由注册表驱动的 test-plan §6/§7/§11 校验保证（缺 UI-NNN 覆盖/存在性/接线
  阻断 `test_design` 与 `test_code_review`）；实现文件映射由映射表「文件」列进入交付文件核对。
- 检查项：CR-16（代码评审）；brief/persona 同步。

### 评审检视范围（review scope）

- **按阶段解析**（`src/review-scope.ts`）：新需求（workflowVersion=2）`code_review` 的检视目标是 base..HEAD 中
  第一方**产品源码 + 构建/工具脚本 + 构建/工具配置 + 依赖清单与锁文件**（独立类别 `source/script/config/lockfile`，
  全部进入 diff 与评审失效指纹，不混为 source）；`test_code_review` 只检视**测试源码交付件**。第三方依赖/
  工具链缓存（`node_modules/`、`vendor/`、`.rust/`、`.toolchain/`、`.venv/`、`third_party/` 等）、构建产物、
  证据目录、文档、过程/结果产物一律排除；排除项在评审材料「已排除的第三方/非源码交付件」段落逐项列出路径、
  类别、数量与原因，不静默省略。旧需求（legacy）保持旧范围（仅产品源码）并给 warning。
  `test_code_review` 另给出「产品源码改动（仅路径）」供 TR-03 核对是否修改产品代码。
- **设计交付文件清单白名单**：设计声明的必需交付文件（MOD 路径、界面元素映射文件、交付文件清单）来自
  `design-registry.ts`；`code_review` 中未在清单声明的产品源码改动是**范围蔓延 blocker**（阻断
  `code_review` 门禁），除非已 `resolved` 的升级经统一匹配器接受 `scope:<path>`（接受后转为 warning）。
  无设计交付文件清单时（旧夹具/无设计件）不做白名单阻断；设计件存在但解析/注册表出错时 **fail-closed**
  （`reviewScopeBlockers` 报 blocker，材料单列解析错误）。
- **评审失效与指纹**：`currentReviewHash` 对 `code_review`/`test_code_review` 使用**检视范围指纹**
  （`reviewScopeFingerprint`，只由范围内文件内容/差异决定）。第三方、证据、文档或非本阶段源码变化**不会**使
  评审失效；范围内文件（含新需求纳入的构建脚本/配置/锁文件）变化**一定**使评审失效。评审材料 diff 用
  `git diff <base>`，与评审哈希的工作区口径一致。证据/全量 `codeFingerprint` 口径保持不变：锁文件、构建脚本
  变化仍会使测试证据指纹失效，迫使重新验证。
- **分支/工作区/HEAD 交付完整性（TODO 33 / J8+N2）**：`req_verify` 入口与锁内复查当前分支必须是需求分支
  （`ERR-GIT-010`，对 legacy 同样适用）；允许 dirty 运行测试，证据记录 `gitHead`/`gitBranch`/`dirty`。
  `code_review`/`test_code_review`/`testing`/`ga_analysis`/`ga` 出口与 `req_ga` 统一检查需求分支、工作区干净
  （`ERR-GIT-011`）以及最新通过证据的 `gitHead`（legacy 回退代码指纹并 warning）与当前代码 HEAD 一致；
  新需求阻断、legacy 仅 warning；dirty 可跑测试但不可交付。
- **检查项**：代码评审 **CR-17**（检视目标含新需求构建脚本/配置/锁文件，排除项已在材料说明，清单外源码改动
  已阻断或获 `scope:<path>` 接受）；测试代码评审 **TR-07**（检视范围仅测试源码交付件）。简报/persona 同步。

### 缺陷回归分层（layered defect regression）

- **命令槽位**：`req_config(commands={targeted:"..."})`；`autoDetectCommands` 识别 package.json 的
  `test:targeted`（优先）/`test:affected`（生成 `npm run test:targeted -- {targets}`）。`req_verify` 支持
  `scope?: "targeted" | "global"`、`targets?: string[]`、`defectId?: string`；`scope="targeted"`（或
  `names` 含 `targeted`）运行 `targeted` 命令：命令中的 `{targets}` 占位替换为经安全处理的目标参数，无占位时
  追加到命令末尾；目标为空或含危险 shell 字符会被拒绝。`targets` 省略且传 `defectId` 时取该缺陷的
  `affectedTests`。证据记录 `kind="targeted"`（局部）或原命令名（`functional`/`test` 为全局语义），可选字段
  `scope`、`targets`、`defectId`、`gitHead`、`gitBranch`、`dirty`。全局证据只接受 `functional`/`test`：
  `scope="global"` 与不兼容的 `names`（如 `lint`/`smoke`/`nfr`/`build`）会被拒绝，且这些命令即使记录 `scope="global"`
  也不算全局证据；`scope="targeted"` 时 `names` 只能省略或 `["targeted"]`（传入其他命令直接报错）；
  缺失/未知 kind/scope 的证据不默认视为全局。旧证据缺失 `scope` 时仅 `functional`/`test` 按 `kind` 视为全局。
  局部回归目标 `/ 受影响测试` 采用精确匹配：TC ID 全等（`TC-001` 不覆盖 `TC-0010`），路径规范化后精确相等或
  目录边界覆盖（`tests/a/` 覆盖其下测试，相似目录名不互认），禁止双向裸子串。
- **缺陷影响面**：`req_defect(action="fix")` 接收 `impactScope?: "local" | "global"`、
  `affectedTests?: string[]`、`impactAnalysis?: string`；`impactScope="local"` 时 `affectedTests` 必填且非空；
  旧缺陷缺字段按 `global` 处理。修复状态为 `open`/`fixed` 时再次 `fix` 会刷新 `fixedAt`，开启新一轮。
- **判定规则**：
  - 局部修复：先有通过的 `targeted` 证据（非基线、exit 0、指纹=当前代码、时间≥`fixedAt`，目标覆盖缺陷
    `linkedCase`（非空时）与全部 `affectedTests`），再有**唯一一次**通过的全局证据（非基线、exit 0、
    指纹=当前代码、时间≥`fixedAt` 且晚于局部证据通过时间）；缺局部证据/局部失败/目标未覆盖/全局早于局部/
    全局失败/全局重复 → `verify` 阻断。
  - 全局修复：一次通过的全局证据（修复后、当前指纹）；不要求局部证据。
  - **全局只执行一次**：同一修复轮次（`fixedAt` 之后、同一代码指纹）已存在一次全局证据后再执行全局
    `req_verify` 会被前置校验拒绝（不执行命令、不写证据），提示「本轮全局验证已执行一次，失败请修复后进入
    新一轮，或等待测试复验」；`defect(action="verify")` 对同轮多条全局证据同样拒绝。局部修复尚未通过局部
    证据就执行全局 `req_verify` 也会被前置校验拒绝。
  - 新修复（新 `fixedAt`）或新代码指纹开启新一轮，可重新局部→全局一次。
- **测试报告**：模板新增 `## 9. 缺陷回归验证`（`缺陷 | 影响面（local/global） | 局部证据（targeted） |
  全局证据（每轮一次） | 说明`）；测试清单 **TS-19** 要求分层回归、局部优先、全局一次、轮次清晰。

### 设计约束继承与验收口径语义（IMP-0017 / IMP-0021）

- **约束继承与新增（IMP-0017，含 IMP-0034/TODO 35）**：`design-p1`、`design-p2`、`simple-design` 模板强制
  `## 约束继承与新增` 分区表（`约束 | 分类（继承自基线/新增/待定） | 来源/依据 | 接受项键`）。分类只能是
  `继承自基线` / `新增` / `待定`；`新增` 必须在来源列写明来源（REQ/ANG/Q-/ESC-/澄清件/提出人确认/基线文档等）
  或发起澄清；`待定` 项非零须先通过 `req_escalate(action="resolve", acceptedItems=[...])` 获真人裁决，来源列
  写出实际 `ESC-NNN` 并在 `接受项键` 列写出精确键（默认约束文本），由该升级 `acceptedItems` 精确接受（禁止
  子串；`decision` 自由文本不参与匹配；`ESC-` 子串不算 ID），不得带入下游。校验器对缺章节/缺表/分类非法/
  新增无来源/待定未获裁决 → error（`ERR-ESC-001/002/004`）；检查项 **P1-13 / P2-13 / SM-13**。
- **验收口径语义（IMP-0021，含 IMP-0035）**：澄清件与简易设计模板强制 `## 验收口径语义` 章节与表
  （`REQ | 判定入口 | 边界条件 | 反证条件 | 阈值归属`）；每个 REQ 一行，四项均须为可判定描述，
  不得写「无/待定/TBD/视情况」等占位。缺章节/缺 REQ 行/缺列/占位 → error；检查项 **CL-16 / SM-14**。

### 非阻塞评审观察（IMP-0036）

- `req_review_submit` 新增 `observations[]`：每项 `location`、`description`、`suggestion`，可选
  `ownerRole`（负责人，缺省为本阶段作者）与 `ownerStage`（承接阶段，缺省为**当前阶段**）；记录为
  `OBS-NNN`，带 `status: "open" | "disposed"` 与处置结论。
- 非阻塞观察**不阻塞评审批准**（与 finding 不同）。`ownerStage` 承接语义（TODO 37 / E7）：未指定或等于当前
  阶段的观察在当前阶段阻断推进；`ownerStage` 位于当前阶段之后的观察允许推进并承接到该阶段（不阻断中间阶段），
  到达承接阶段后（离开承接阶段前）必须处置完毕；已处置观察永不阻断。旧 state 缺 `ownerStage` 按当前阶段处理。
  `canAdvance`/`blockingObservations`/`req_status`/评审材料口径一致。
- 新增 `req_finding(action="dispose", observationId="OBS-xxx", note="处置结论")`，负责人或主控可执行，
  写入 `disposition`/`disposedBy`/`disposedAt` 并置为 `disposed`。
- 评审材料、评审文档与 `req_status` 展示观察清单与状态（含承接阶段与当前是否阻断）；未处置时提示用
  `dispose` 记录处置结论。

### 开发启动前验证配置自检与基线分诊（IMP-0027，含 IMP-0039）

- **配置自检**：`req_config` 拒绝未知命令槽位、空命令、含换行/控制字符、引号不配对、不可解析/找不到
  可执行工具的命令（槽位为 `build/unit/functional/lint/nfr/smoke/targeted`）。`req_dev_start` 还要求
  `build/unit/functional` 三个必需槽位齐全并复检当前配置；失败不写 `developmentStartedAt`。
- **基线分诊**：`req_dev_start` 执行基线命令后记录 `state.baselineTriage = { completed, configOk,
  failures: [{ name, exitCode, expected, reason }], reason?, triagedAt? }`。基线失败须用
  `req_dev_start(baselineExpectedFailures=[...], baselineReason="...")` 标注为预期失败/配置错误；
  未标注 → `completed=false`、不置 `developmentStartedAt`，返回「基线分诊未完成」并提示重试。
- **门禁**：`development` 阶段要求 `baselineTriage.completed === true` 且 `configOk`；旧 state 无该字段
  按「未分诊」阻断。之后仍只认 `baseline=false` 且指纹为当前代码的 build/unit/functional 全绿证据。
- **基线后置目标（TODO 94）**：本需求才创建的测试文件/脚本/构建产物，用
  `req_config(baselineDeferred=[{command,targets,reason}])` 或
  `req_dev_start(deferredBaselineCommands=[...])` 声明。基线前目标**全部不存在**才自动延后该命令（不执行、
  不产生 baseline 证据、不计 failures、不要求 expected，`baselineTriage.deferred[].status="pending"`）；任一
  目标已存在则正常执行并走 expected 分诊。最终验证（development 出口/testing/ga_analysis）实时要求目标全部
  存在（`ERR-BASE-002`）且该命令有当前槽位指纹下非 baseline、exit=0 证据（`ERR-BASE-003`）；`completed`、
  `expected`、`acceptedItems` 均不可豁免。`command` 必须已配置且不能是 `targeted`（`ERR-BASE-004`），`targets`
  必须是仓库相对安全路径、不得是过程/结果产物或 glob，同一 target 不得声明给两个 command（`ERR-BASE-001`）。
  `req_verify`/`req_advance`/`req_dev_start` 锁内同步 deferred 状态并记事件 `baseline.deferred.declared/promoted/missing`。
  **未声明的新目标失败不要用 `baselineExpectedFailures` 掩盖**（预期失败=真实运行失败的事后标注；deferred=未运行、
  目标尚不存在）。

### 缺陷修复 NFR 证据与测试脚本进程清收（IMP-0038）

- **NFR 证据**：`req_defect(action="fix")` 支持 `touchesExecutionPath?: boolean`（`impactAnalysis` 命中
  执行路径/关键路径/性能/热路径时也会标记）。当缺陷 `touchesExecutionPath=true` 或需求声明了 NFR
  指标（`nfrIndicatorsFor` 非空）时，`req_defect(action="verify")` 前必须存在当前代码指纹下通过、
  时间不早于 `fixedAt` 的 `nfr` 证据（`req_verify(names=["nfr"])`）；缺失/失败/过期/早于修复均拒绝。
  不触及执行路径且需求无 NFR 指标时不受影响。
- **进程清收与泄漏检查**：test-plan 新增 `## 12. 进程清收与泄漏检查`，test-report 新增
  `## 10. 进程清收与泄漏检查`；校验子进程/端口/临时文件的清理方式与无残留断言（缺失 → error）；
  检查项 **TS-20**（TS-19 补充执行路径修复的 NFR 证据要求）。

### 异步生命周期与终态守卫（IMP-0044）

- `design-p2` §7 与 `simple-design` §5.2 状态设计模板强制终态入口守卫与状态迁移表，覆盖迟到/重复/
  乱序事件（连接关闭、异步回调、超时定时器）：终态收到迟到事件为无操作并记录；单测覆盖迟到/重复/
  乱序事件。
- test-plan 新增 `## 13. 异步生命周期与终态守卫`、test-report 新增 `## 11. 异步生命周期与终态守卫`。
  校验器从设计件识别连接/会话/异步生命周期需求：要求测试计划存在覆盖迟到/重复/乱序事件与终态守卫
  的 TC，且该章节不得写「不适用」；无此类生命周期时可写「不适用：…」；检查项 **TS-21**（真实连接层
  冒烟纳入回归）。

### 错误码与结构化校验（OPT-02）

- `src/issue-codes.ts` 是错误码注册表，所有 code 统一用 `ERR-<域>-<NNN>`（域：CLAR/FEAS/DSGN/UI/TEST/DEV/DEF/EVID/GIT/CFG/SEC/STORE/SMOKE/REV/BATCH/ART/POL/GEN），
  **不占用** `UI-001` / `CL-01` / `TC-001` / `REQ-001` 等交付件实体 ID 命名空间；号段域内不复用、不改义。
- `src/issue-messages.ts` 独立存放 `{name}` 占位模板，`issue(code, params, location)` 渲染；`ValidationResult` / 
  `AdvanceCheck` 等新增可选 `issues: ValidationIssue[]`（`{code, severity, message, location?, params?}`），
  `errors` / `warnings` 仍是纯文案兼容层（不含 `[CODE]`，旧断言保持通过）。`pushIssue(out, code, params, location)` 同时写两处。
- 已迁移的主要校验路径：clarification（章节/验收口径语义/需求行/范围外/技术栈）、feasibility、design-p1/p2/simple-design、
  dev-report/AGENTS.md、test-plan/test-report（覆盖矩阵/存在性/契约接线/计划 vs 实际/未覆盖接受/风险升级）、UI 设计章节、
  smoke 日志与门禁、config-check、reconcile、git 交付审计、review-scope；未迁移的旧规则继续只写 `errors/warnings`。
- `formatValidation` 对带 `issues` 的问题输出 `- [ERR-CODE] message（location）`；纯旧结果输出保持原样。
- `docs/ISSUE-CODES.md` 由 `node scripts/gen-issue-docs.mjs` 从注册表与模板生成（列 code/severity/domain/summary/message 模板），
  `--check` 纳入 `npm run check` 与 CI。

### 模板/检查项/范围单一来源（OPT-03）

- `spec/` 是唯一手写源：`spec/checklists.json`（8 组 108 项检查项，生成 `CHECKLISTS` 与 `CHECKLIST_RANGES` 如
  `CL-01..CL-16`、`TS-01..TS-22`）、`spec/templates/*.md`（clarification / test-plan / test-plan-simple / test-report 等关键模板，
  支持 `{{include:name}}`、`{{checklistRange:XX}}`、`{{checklistList:XX}}`）。
- `scripts/gen-spec.mjs` 把 spec 编译为入库的 `src/generated/checklists.ts`、`src/generated/templates.ts`；`--check`
  在内存编译并与磁盘逐字节比较，漂移即 exit 1，纳入 `npm run check` 与 CI。
- `src/constants.ts` 从生成物读取 `TEMPLATES`/`CHECKLISTS`/`CHECKLIST_RANGES`（既有导出名不变）；`STAGE_BRIEFS` 与
  `roles.js` persona 中的清单范围改用 `{{checklistRange:XX}}` / `checklistRange("XX")` 展开，清单增删只改 spec。
  生成器还会扫描 `src/constants.ts`、`src/service/common.ts`、`roles.js`，拒绝硬编码的清单范围字面量；`validateSpec`
  拒绝重复/不连续检查项、未知前缀、未定义/循环 include 以及与当前范围不一致的旧字面范围。

### 评审材料分页与低危清理（TODO 39/41/42/43）

- `req_review_input` 的 `part` 必须是非负整数且在页数范围内（小数/负数/越界直接报错，不写入 `partsRead`）；
  `pageChars` 在工具 schema 中暴露，必须是 2000–20000 的整数；一次投递内页宽固定并记录在
  `ReviewInputDelivery.pageChars`，中途改页宽拒绝；省略 `pageChars` 时沿用已记录的页宽。投递记录还保存
  `artifactHash`/`digest`（材料版本），材料变化才重新开投递并重置已取页。
- `pendingPresets` 缓存改为有界（默认上限 100、TTL 10 分钟、`agent/disposed` 时清除），避免未创建 Agent 的会话泄漏。
- 改进项 `sourceCount` 按来源需求 ID 去重（`sourceIds`），同一需求多次合并（含同一批多次）不再虚增。
- 评审证据必须可核查：`#`/`:`/`/`、`§N`、`第 N 行`、具体文件扩展名路径、`EV-NNN`、`sha256` 之一；裸 `md` 子串
  （如普通英文词）不再通过。`git status` 改用 `-z` 解析，非 ASCII 文件名不被转义。
- 文档副本提交 opt-in（`allowCommit`）已彻底删除：`docs/REQ-*` 永不进入 git，本地导出与告警保留。

### 状态锁、迁移、归档（OPT-05 / TODO 23/31/70）

- **跨进程状态锁**（`src/state-lock.ts`）：每个需求的状态写操作经同进程公平 FIFO 队列 + 原子文件锁
  `<controlDir>/.requirements/<id>/state.lock`（`wx` 创建，内容含 `pid/hostname/sessionID/token/acquiredAt`）；
  `withState`/`withStateDecision`/`recordDelivery` 与 `req_create` 的 ID 分配都走同一把锁。同主机且 pid 已退出的锁自动清理；
  锁文件损坏超过 `stateLockStaleMs` 才清理；释放只在 token 匹配时删除。等待超时抛 `ERR-STORE-001`（消息含持有者
  pid/session/acquiredAt、锁路径与整改建议）；**禁止透明重入**：同一异步调用链嵌套获取同一需求锁立即抛 `ERR-STORE-005`，
  不会死锁。
- **统一状态写入**：自动续跑（`continueRequirement`）与所有工具写状态共用同一状态 mutation 入口，不再使用独立的
  `:autodrive` 锁；revision 递增、events、文档归档保持一致。`blockedOn` 改为派生（`src/blocked-on.ts`：open 阻塞问题、
  open 裁决、范围未冻结/条件可行未接受；多个阻塞并存全部保留），服务不再直接赋值/清除，旧 `state.json` 的字段在加载/保存时
  按派生值归一。
- **长命令两阶段（B2）**：`req_dev_start` 基线命令与 `req_verify` 改为「锁内预检读取 → 锁外执行命令 → 锁内复核阶段/角色/配置/
  指纹并写证据」；命令执行期间其他状态写操作不被阻塞。执行期间代码/配置/缺陷状态变化时丢弃本次证据（候选日志保留为
  `discarded-*`）并返回 `ERR-EVID-005`；阶段 3 还会重新检查重复全局验证等写前约束。
- **基线安全子集（TODO 32）**：`req_dev_start` 只执行 `build`/`unit`/`functional`（`BASELINE_COMMAND_NAMES`），
  `targeted`/`smoke`/`nfr` 等带语境/重型槽位不进入默认基线；同名命令（如 `unit` 与 `functional` 都映射到 `npm test`）
  只执行一次并分别记录证据；预期失败标注/基线分诊语义不变。
- **schema 迁移与备份**（`src/migrations.ts`）：`loadState` 按 `STATE_MIGRATIONS` 应用迁移链（测试可注入）后 `normalizeState`
  补默认值，读取不写盘；`saveState` 在磁盘旧版本低于目标版本时一次性备份为 `state.json.bak-v<旧版本>`；未来版本/迁移失败抛
  `ERR-STORE-002`；`saveState({expectedRevision})` 不匹配抛 `ERR-STORE-003`。
- **events 归档**（`src/archive.ts`）：GA 成功后自动归档（失败仅告警）：`events.jsonl.gz` 保存完整历史，`events.jsonl` 只留最近
  200 条尾窗口，`archive.json` 记录 `total/tailStartIndex/tailCount/tailHeadHash/gzBytes` 等元数据；全局索引公式
  `splitTailEvents` 是读取、再次归档、manifest 更新的唯一实现；落盘顺序 gz → manifest → 截断 events，任一失败不丢事件；
  不一致（gz 截断/manifest 字段矛盾/尾窗口缺失）fail-closed 报 `ERR-STORE-004`；`readEvents` 仍返回完整历史；
  baseline 证据日志压缩为 `.log.gz` 并保留 `.log` 路径兼容读取（`readEvidenceLog`）；`scripts/archive-requirement.mjs`
  可手动重复执行（幂等）。
- **交付件提交原子性（J7）**：`req_artifact` 与 `req_review_submit` 把作者/阶段/允许类型/校验/冻结哈希/材料摘要等复查全部
  移入状态锁内；等待期间阶段变化时旧阶段交付件被拒 `ERR-ART-021`，评审提交被拒 `ERR-REV-061`；交付件文件先写、随后写
  AGENTS.md 并注册 state，任一步失败回滚文件（含 state 保存失败后回滚）。
- **损坏 state 与 ID 分配（J9）**：需求 ID 由目录名 + `.requirements/.sequence.json` 分配（不解析 state、不重用）；
  `scanStates` 显式返回 `corrupted`（`ERR-STORE-010`），`req_list`/`req_status`/`req_doctor`/横幅/自动续跑都不把损坏目录当不存在；
  并发 `req_create` 经控制目录文件锁原子分配，已存在目录拒绝覆盖（`ERR-STORE-011`）。
- **流程版本**：新建需求写入 `workflowVersion: 2`；旧 state 缺字段映射为 1/legacy 并在 `req_status`/`req_brief`/横幅给出显式
  告警（不强制追溯迁移）。

### 安全与信任边界（OPT-12 / TODO 30）

- **路径安全**（`src/paths.ts`）：`resolveInside`/`isInsideRoot`/`safeJoin` 拒绝绝对路径、盘符/UNC、NUL、`..` 与 symlink
  逃逸（`ERR-SEC-001`）；已接入 reconcile、store（requirementDir/requirementFile/writeGenerated）、docsync、smoke 证据日志
  读取、review-scope 路径过滤等。
- **统一脱敏**（`src/redact.ts`）：`sk-****`（兼容 docsync）、PEM 私钥块/头、Bearer/JWT、`password=`/连接串凭据、GitHub/AWS/
  Slack token、URL userinfo；自定义 `redactPatterns`（非法正则配置时以 `ERR-CFG-001` 拒绝）。文档导出、评审材料、证据预览/
  `Evidence.summary`、状态/简报、GA 文档与错误文案统一脱敏；事实源 `.requirements/<id>/evidence/*.log` 保持原文。
- **注入防护**：`targets` 拒绝 `-` 开头/换行/超长/引号反引号 `$` 与 shell 元字符；`applyTargets` 合成命令后再次
  `validateVerificationCommand` 复检；`req_config` 仅主控可设，`req_verify` 只执行已配置命令；被拒命令不会执行。
- **评审材料 UNTRUSTED-CONTENT**：每个来源段被 `<<<UNTRUSTED-CONTENT source="..." sha256="...">>>` … `<<<END-UNTRUSTED-CONTENT>>>`
  包裹，来源中伪造的标记被中和为 `[UNTRUSTED-MARKER]`；材料头部写明区块内是数据不是指令，评审纪律要求把注入文本按
  `security`/`reliability` 提 finding；`req_review_submit` 的结构化 checklist/finding/材料摘要约束保持不变（注入文本不能代替
  结构字段）。
- 完整信任边界见 `docs/SPEC.md` §15「安全与信任边界」。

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
`req_defect`、`req_change`、`req_escalate`、`req_ga`、`req_cancel`、`req_drive`、`req_improvement`、`req_list`、`req_scaffold`、`req_doctor`、`req_preflight`、`req_protocol`（共 26 个）。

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
  | 代码评审 | 原始需求、澄清问答、二阶段设计、开发报告、**base..HEAD 中产品源码 + 构建脚本/配置/依赖清单与锁文件的 diff**（新需求；旧需求仅产品源码并 warning；排除测试源码/第三方/构建产物/证据/文档，排除清单单列）、AGENTS.md、验证证据（命令/退出码/日志尾部）、归档状态 |
  | 测试代码评审 | 原始需求、澄清问答、测试计划（含 §6/§7/§11 设计清单）、二阶段设计、**仅测试源码交付件的 diff**（排除清单单列 + 产品源码改动路径单列供 TR-03 核对）、已接受升级记录与测试设计评审依据 |
  | GA 分析 | 生命周期摘要（阶段流转、评审轮次与意见分布、缺陷分布、验证证据、澄清规模）+ 已有通用改进项清单（同模式用 `mergeInto` 合并，不新建编号），**不含 ID、路径、代码、人员** |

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
| 澄清 | 澄清人 | 问题清零、范围冻结、可行性、技术栈已由需求提出人确认、澄清角度覆盖表（CL-12）、范围框定（§10 候选能力清单 / 逐角度不做项 / §4 ≥5 条，CL-13/CL-14）、界面类需求的示意图与元素清单（§12，CL-15） |
| 澄清评审 | 质量评审人 | 意见闭环、批准、可行性确认 |
| 一阶段设计 | 一阶段设计人 | REQ→FP→TP 全覆盖、可靠性、NFR 响应、现状与影响、原流程复用/改造；界面类需求的线框/布局图与状态矩阵（§11，P1-12） |
| 一阶段评审 | 澄清人 + 一阶段评审人 | 双批准、意见闭环、哈希一致 |
| 二阶段设计 | 二阶段设计人 | FP→MOD→WB、TP→DTC、接口/异常；界面类需求的界面元素映射表与交付文件清单（§3.2/§3.3，P2-12） |
| 二阶段评审 | 一阶段设计人 + 二阶段评审人 | 双批准、意见闭环、哈希一致 |
| 开发 | 开发 | 分支/base、构建+单测+功能测试证据、工作区干净、交付 `AGENTS.md`（含 §7 构建与工具链约定）、dev-report §8 构建与工具链（缺章节/关键要素 error）；界面类/前端变更的 smoke 证据、设计声明交付文件存在且非空（缺失须真人接受 `file:<path>`） |
| 代码评审 | 代码评审人 | 批准、意见闭环、代码指纹一致；CR-15 界面冒烟证据、CR-16 设计—实现文件清单一致、CR-18 构建与工具链原则（源码/缓存边界、版本锁定、build/ 脚本与清理、网络边界、忽略规则与文档） |
| 测试设计 | 测试 | 独立设计、NFR 验证、TC 覆盖 TP/REQ/FP、设计条目覆盖矩阵（全部 REQ/FP/TP/MOD/IF/WB/DTC/契约项，含 UI-NNN）、存在性/负向测试、契约接线矩阵（生产端→传输帧→消费端）、§8.1/§8.2 逐条过一遍、§9 覆盖矩阵、§10 退出准则 |
| 测试代码评审 | 代码评审人 | 轻量评审测试代码（TR-01..TR-07，按设计条目/契约接线清单核对，不允许只审已实现部分；TR-07 检视范围仅测试源码交付件） |
| 测试执行 | 测试 | 全用例执行、NFR 证据、缺陷全闭环（分层回归 TS-19）、指纹一致；TS-22 构建与工具链验证（缓存清理后可重新构建、锁文件/工具链固定入库、缓存未入索引且被忽略、网络边界与文档一致）；test-report 计划 vs 实际执行 + 未覆盖/未自动化项逐条真人接受升级（acceptedItems）+ 缺陷回归验证章节；界面类/前端变更的 smoke 证据（TS-18）与设计声明交付文件对账 |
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
| `stateLockTimeoutMs` | `60000` | 状态锁总等待上限；锁内不跑长命令 |
| `stateLockStaleMs` | `300000` | 损坏/失主锁文件超过该时长按陈旧清理 |
| `redactPatterns` | `[]` | 额外脱敏正则（字符串数组；非法正则在加载时以 `ERR-CFG-001` 拒绝） |
| `policy` | `strict` | 宿主默认缺陷策略档位 `light|balanced|strict`（受信任人工配置；非法值 `ERR-CFG-020`）；`req_policy` 只能相对当前有效档位收紧或请求已授权放宽 |
| `testDesignLeftShift` | `off` | 高风险需求可选测试设计左移 `off|risk`（非法值 `ERR-CFG-020`）；创建时快照到需求，后续改配置不影响在途需求 |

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
- 基线解析：澄清件「功能需求」可拆成多张表/分段（可夹说明文字、小标题），所有表头匹配的需求表会合并、按唯一 REQ ID
  作为基线冻结；若正文声明了需求条数（「共 N 条」「合计 N 条」「需求条数：N」等），必须与实际唯一 ID 数一致，
  否则提交与范围冻结失败，错误文案列出声明数、解析数、解析到的 ID 与差异（表格单元格里的「共 N 条记录」不作计数声明）。
- 人工裁决：`req_escalate` 的 resolve 用结构化字段 `requirementAction`（`continue` | `cancel`，缺省 `continue`）驱动
  是否取消需求；仅显式 `cancel` 才把 `status/stage` 置为 `cancelled`，裁决正文 `decision` 中的“取消/cancel”等字样
  不影响需求状态（旧 `state.json` 无该字段时按 `continue` 处理）。resolve 还支持结构化 `acceptedItems`
  （字符串数组）：真人明确接受/豁免的**精确键**（ID 如 `TC-001`/`UI-001`、命名空间/路径如 `smoke:browser`/
  `file:<path>`/`scope:<path>`、规范化 label，或完整通配 `*`/`全部`；`scope:*`/`file:*` 仅显式通配）。提交时
  逐项规范化校验（空/无效/单字符项报 `ERR-ESC-003` 不写 state），保存原文 + `acceptedItemKeys`（canonical）
  并回显；匹配只按精确键（禁止子串，`TC-001` 不接受 `TC-0010`），`decision` 正文不参与；未列入（或旧 state
  缺该字段）不视为接受。约束继承、测试报告 §7/§8、风险行、`file:<path>`、`scope:<path>`、`smoke:browser`
  全部共用 `src/escalation-match.ts` 同一匹配器。
- 设计/开发阶段**必须遵循**已确认的技术栈，偏离必须写明理由并经评审；简易模式在 `simple-design`
  §1.1「技术栈（需求提出人确认）」记录同一口径，未覆盖时由 designer 通过主控向提出人补问，不得默认沿用或自行选择。
- 每个需求一个 git 分支；普通需求在开发入口建分支，热修在入口建分支。
- 交付件变化会使已有评审批准失效；代码变化会使代码评审失效。
- 评审意见 `minor` 仅限格式/表达且可豁免；`blocker/major` 必须闭环或真人裁决。
- 测试缺陷含 `minor` 必须全部闭环才能 GA。
- 缺陷「修复→回归验证」是分层硬链路（TS-19，详见「缺陷回归分层」）：`req_defect(action="fix")` 记录
  影响面（`impactScope: "local" | "global"`，缺省/旧缺陷按 `global`）；局部修复必须先有通过的
  `targeted` 证据覆盖缺陷 `linkedCase` 与 `affectedTests`，再有一次通过且晚于局部证据的全局证据
  （`functional`/`test` 或 `scope="global"`）；全局修复要求一次通过的全局证据；同一修复轮次
  （`fixedAt` 之后、同一代码指纹）只允许一次全局验证，重复全局运行/证据被拒绝（需重新 `fix` 或新指纹
  进入新一轮）；全部要求 `exit 0`、指纹等于当前代码、时间不早于修复时间（`reject` 不需要回归证据）。
- 开发与测试是两套独立测试：开发按二阶段设计写单测+功能测试；测试角色从测试视角独立设计。
- GA 通用改进项只保留通用模式、根因、建议、目标资产、出现次数；不写项目名、需求/评审/缺陷 ID、功能名、路径、代码、人员姓名。
- 自动续跑遇用户中断（aborted）、报错、token 上限都不会自己继续；连续两轮没有进度会暂停。
- 评审人看不到 diff 之外的仓库内容；diff 没覆盖到的部分不能假设，只能作为 finding 提出或明确标注未覆盖。
- 需求文档是资产：`.requirements/<id>/` 是事实源，`<代码目录>/docs/<id>/` 是本地导出副本（**过程产物**）。
  每次交付件/评审/GA 变化都会刷新本地导出，但**永不提交 git**、不产生 `docs(<id>): …` 提交（`commitRequirementDocs`
  恒返回 `{ skipped: true, warning }`，没有 `allowCommit` 等 opt-in 提交路径）；`docs/` 被 `:(exclude)docs`
  排除在代码指纹、评审 diff 与测试代码指纹之外；导出失败/被 `.gitignore` 忽略只给 warning，不改项目 `.gitignore`。
- 交付产物卫生（`src/deliverables.ts` 共享分类器）：允许入库 = 第一方源码、测试源码、构建/配置文件、锁文件与工具链版本固定文件、
  构建脚本（仓库根 `build/` 仅放行 `.sh/.ps1/.bat/.cmd` 与 `build.*`/`clean.*`/`rebuild.*` 的 `.js/.mjs` 构建/清理脚本）、
  明确允许的文档（`README`/`AGENTS.md`/`docs/**` 等）。禁止入库的**过程产物** = `.requirements/`、`state.json`、
  `events.jsonl`、评审材料、`docs/REQ-*/` 文档副本、证据日志、缓存（任意层级 `node_modules/`、根级 `.rust/`/`.toolchain/`/`vendor/`、`.venv/`）、临时文件、覆盖率/测试结果输出
  （`coverage/`、`test-results/`、`junit*.xml` 等）、`*.log`、测试/浏览器证据目录（`**/evidence/**`，如
  `tests/evidence/REQ-xxx/browser-smoke/*.png`、`smoke_capture.json`、`real_page_results.json`、`edge_fixture_results.txt`）；
  **结果产物** = `dist/`、嵌套 `*/build/`（如 `packages/web/build/main.js`）、仓库根 `build/` 下的生成物（如
  `build/bundle.js`、`build/assets.json`、`build/index.html`）、`out/`、`target/`、`obj/` 等编译输出、可执行/二进制、安装包/归档。规则按目录/位置匹配，
  **不按 `.png`/`.json` 后缀全局禁用**（`data/golden/**` 等真实资产照常保留）；嵌套 `*/vendor/` 仍是普通代码。
- 这些禁止路径从所有代码类 git 查询中排除（改动文件清单、`codeFingerprint`、`testCodeFingerprint`、评审 diff、`diffStat`、
  `commitSummary`）并且不使工作区变脏（新写入 `tests/evidence` 不影响干净判断）。`development`、`code_review`、
  `test_code_review`、`testing`、`ga_analysis`、`ga` 门禁默认**只审计本需求** `base..HEAD` 全量改动与已暂存（index）内容：
  命中禁止路径即 blocker，列出路径、类别（过程产物/结果产物）、规则与 `git rm --cached <path>` 指引（保留本地文件）；
  历史遗留被追踪产物不再阻断无关需求门禁。全仓历史卫生用 `req_doctor(full=true)` / `auditAllTrackedDeliverables`
  （`git ls-files` 全量）逐项列出并给出清理指引；已进入历史的部分不自动改写历史，需人工裁决。
- 简易模式只合并「澄清 + 两阶段设计」为一份 `simple-design` 并做一次统一评审；开发之后的所有阶段与质量门禁
  （AGENTS.md 一致性、证据、缺陷、NFR 验证、GA）与标准模式完全一致。
- 仓库根 `AGENTS.md` 必须与 `agents-guide` 交付件逐行一致（忽略生成标记行）：`development`、`code_review`、
  `testing` 门禁都会校验，`req_ga` 再校验一次，不一致直接阻止 GA。人工补充写入 `<!-- user-notes:start/end -->`
  用户区，重新提交 agents-guide 时保留该区且门禁比较时剥离；插件管理区被人工修改且新提交未包含时默认拒绝
  （`ERR-ART-022` + 差异），需把人工内容移入用户区或显式 `req_artifact(kind="agents-guide", overwrite="replace")`。

### 角色流一致性、历史与迁移（第 2B-1 组：TODO 67/71/72/73/75/76/94/29）

- **CR 历史 append-only 与单调 ID/版本（TODO 67）**：`req_change(open)` 不再物理删除旧交付件/评审：下游交付件
  标记 `superseded` 并保留在 `state.artifactHistory`（含 `supersededBy=CR-NNN`/时间/哈希/版本），下游评审标记
  `superseded`（其 open 意见/观察 superseded），`latestReview` 只选活动评审；Q/F/OBS/BUG/EV/CR/ESC 与评审轮次、
  交付件版本由持久计数器 `state.counters` 分配（旧 state 首次加载从最大编号初始化，只升不降），CR 后旧编号/版本
  不复用，旧 acceptedItems/导出文档/事件引用仍指向原内容。
- **问题集 revision 与范围绑定（TODO 73/75）**：`state.questionsRevision` 在 add/answer/dispose 时递增；冻结后
  新增/回答问题使 `scope.frozen=false` 并记录 `pendingQuestionChanges`/`staleReason`，旧冻结与评审哈希失效；重冻结
  前需登记处置（`incorporated` 带 refs 且澄清件已更新 / `no-impact` 带 ≥10 字理由与确认人 / `superseded` 指出替代
  Q-ID）。`req_scope_confirm` 写入 `scope.feasibilityHash`/`conditionsHash`/`questionsRevision`；`clarification_review`
  及之后门禁实时重读当前 `feasibility.md`，哈希不一致 `ERR-CLAR-062`、不可行或 conditional 条件变化未重新接受
  `ERR-CLAR-063`；评审阶段重交 feasibility 使 scope 失效需重新冻结/评审。旧需求（legacy）按旧规则兼容。
- **重复 REQ ID（TODO 76）**：同一 REQ ID 同表/跨表重复报 `ERR-CLAR-076`（列首次/重复行号），声明条数等于去重数
  也阻断；`designRegistry.errors` 合并进澄清校验 errors。
- **热修流程（TODO 71）**：热修不做“事后补设计”，`testing → ga_analysis`（不进入 design_p1/p2）；`req_dev_start`
  前必须提交 7 节 `hotfix-note` 最小入口包并通过授权（`confirmationId`/显式 lead-attested 或 resolved ESC 接受项
  `hotfix:<id>`），缺失 `ERR-HOT-001` 且不执行基线；旧热修 5 节/无授权按 legacy 兼容。
- **角色执行细节（TODO 72）**：未知/缺失 preset fail-closed（`ERR-ROLE-001`，不映射 lead），`mountAllSessions`
  不再扩大权限；自定义主会话需在插件配置 `leadPresets` 显式列出。自动续跑有总硬上限 `maxAutoContinuations`
  + 阶段预算 `maxStageAutoContinuations`（默认 6，阶段切换重置）+ 无进展预算 `maxNoProgressContinuations`
  （默认 2）；`req_drive(resume)` 默认不清总计数（`resetTotal:true` 或 `/req-resume` 才清零）。缺陷新增
  `action:"dispute"`（开发/主控，需理由）；blocker 或存在争议的缺陷在 tester verify/reject 前需第二判断（resolved
  ESC 接受项精确含 `defect:<id>` 或 `defect:<id>:verify|reject`，否则 `ERR-DEF-020`），记录 `secondJudgment`。
- **项目脚手架与忽略规则迁移（TODO 29/OPT-11）**：`req_scaffold`（仅主控；`apply` 需 `confirm:true`，默认只读
  预览）`mode:"init"` 按技术栈（node/python/go/rust/java/generic）生成 `build/build.mjs|ps1|sh`（`--clean`/`-Clean`
  只清缓存/产物，不删源码、锁文件与根 build 脚本）、有依据的 `.nvmrc`/`.python-version`、`AGENTS.md` 骨架（含
  过程产物目录分组）与可选 `build/smoke.mjs`；幂等、不覆盖已有文件。`mode:"migrate-ignore"` 预览/执行一次性
  忽略迁移：向 `.git/info/exclude` 追加共享分类器模式（不改 `.gitignore`、不提交、不删本地文件、不改写历史）
  并 `git rm --cached` 移出已追踪的禁止入库产物，输出一次性提交与验收命令；事件 `ignore.migrated`。
  `.git/info/exclude` 是本克隆本地设置，不随仓库分发；团队共享忽略由人自行维护 `.gitignore`（插件不改）。
  `req_doctor({full:true})` 列出全仓 `trackedForbidden`、缺失忽略模式、历史未改写提示与可复制清理命令块；
  `auditGitDeliverables` 文案追加统一清理块。CLI 等价：`node scripts/scaffold.mjs --code-dir <dir> [...]`。

### 结构化交付件、NFR-ID、变更槽位与适用性事实（第 2A-1 组）

- **结构化交付件（TODO 19 / OPT-01）**：交付件 Markdown 可带唯一一个围栏块 ```` ```json req-artifact ````（`{"schemaVersion":1,"kind":"<kind>","payload":{...}}`）；`req_artifact` 新增可选 `data`（结构化 payload）。仅 `data` 时由插件调用 `renderArtifact(kind,data)` 单向生成 Markdown+结构块+生成标记 `<!-- req-artifact-generated schemaVersion=1 semanticHash=<sha256> -->`；`content` 与 `data` 同传时按**完整语义模型**深比较（验收标准/断言/契约生产端-传输-消费端/风险升级/证据 ID 等，不只比 ID 集合）；结构块与正文不一致报 `ERR-ART-006`，生成区手改报 `ERR-ART-009`，解析错误 `ERR-ART-001..005`。无结构块的旧交付件继续走 legacy 解析；`state.config.artifactFormat`（`auto`/`structured`/`markdown`）与 `state.config.artifactLegacyWarning`（`off`/`warn`/`error`）控制迁移期策略（缺失报 `ERR-ART-008`/`ERR-ART-010`）。设计注册表优先从结构块 payload 派生。实现：`src/artifact-schema.ts`、`src/artifact-parse.ts`、`src/artifact-legacy-parse.ts`、`src/artifact-render.ts`、`src/artifact-consistency.ts`、`src/artifact-format.ts`。
- **NFR-ID 追踪（TODO 52 / H2）**：澄清/简易设计 NFR 指标表新增首列 `NFR-ID`（`NFR-NNN`），设计注册表新增 `NFR` 条目；P1 DFX 响应、P2 NFR/DFX 实现细化、test-plan §3、test-report §4 与追踪矩阵均按 NFR-ID 校验（新需求缺列 `ERR-NFR-031`、ID 缺失/非法/重复 `ERR-NFR-030`、同类别指标重名 `ERR-NFR-032`、ID 复用/类别变更 `ERR-NFR-033`、缺响应/未走 CR 删除 `ERR-NFR-034`、引用不存在 `ERR-NFR-035`）；指标文字可润色（旧文本进 `state.nfrIdLedger` 别名），旧表（无 ID 列）按 legacy 兼容 + warning。实现：`src/nfr-registry.ts`、`src/design-registry.ts`、`src/validation.ts`。
- **行为/测试/文档指纹与槽位（TODO 91）**：`src/change-class.ts` 按路径位置单一分类（产品源码/运行时资源含 `src/**` 的 md/构建脚本/配置/锁文件=behavior；测试源码/夹具/测试配置=test；README/AGENTS/docs/.github 等=doc；禁止入库产物=artifact；未知/删除/符号链接保守=behavior；重命名取更高类；操作者 `state.changeClasses.runtimePaths` 或真人 `change-class:behavior:<path>` 只能升级，`change-class:doc:` 被拒 `ERR-CHG-003`）。`src/change-fingerprint.ts` 产出 behavior/test/doc 三指纹；`src/slot-matrix.ts` 定义 build←behavior、unit/functional/smoke/nfr/targeted 等依赖；新需求 `changeFingerprintMode:"slots"`，`req_verify` 证据记录 `fingerprints`/`slot`/`changeClassVersion`；纯文档/格式修正不再使 build/unit/functional/smoke/nfr 证据失效，测试源码变化只失效依赖 test 的槽位，源码/构建配置/锁文件变化使全部失效；旧需求和旧证据保持 `codeFingerprint` 兼容口径。
- **机器校验协议作者视图与文法预检（第 2A-2 组，TODO 88/89/90/93）**：`spec/protocols/*.json` 是 `smoke.log`、`artifact.sections`、`design.filelist`、`verify.commands` 与 `structured.block`/`nfr.result`/`tc.evidence-map`/`contract.result` 引用登记的唯一手写源；`npm run gen:protocols` 生成 `src/generated/protocols.ts` 与作者文档 [docs/PROTOCOLS.md](docs/PROTOCOLS.md)（`node scripts/gen-protocols.mjs --check` 进 `npm run check`/CI）。校验器规则（smoke 标记/视口/计数、章节层级与编号/别名、文件清单分隔符/简写/目录列/`glob:`/`dir:`、命令包装器与注入操作符）从同一注册表读取。
  - 新增只读工具 **`req_protocol`**（按 id 返回版本/文法/逐字 valid+invalid 示例/错误码/校验器位置；省略 id 列目录；未知协议 `ERR-PROTO-003`）与 **`req_preflight`**（一次收集全部独立文法/结构问题，不 fail-fast；每条含 `code/severity/protocol/protocolVersion/rule/location/expected/received/fixExample`；不写盘/不改 state/不执行命令）；`req_artifact(dryRun=true)` 失败返回完整预检报告、真实提交与 `scripts/protocol-check.mjs` 共用同一实现与 `rulesDigest`。角色简报/模板附录由注册表渲染，新需求在 `state.protocolVersions` 记录协议版本；旧需求（`workflowVersion=1`）按 legacy 匹配并给显式 warning，可通过迁移/CR/重新提交进入新模式。
  - **合理变体与安全底线**：新需求（`workflowVersion=2`）章节支持 H2～H4 与常见行首编号（`3.`/`3.1`/`§3`/`三、`/`第3章`/全角数字）+ 括号说明后缀，禁止任意子串匹配（`非功能需求` 不再误配 `功能需求`）；忽略围栏/引用块/HTML 注释/表格伪标题；单值章节多重匹配 `ERR-PROTO-010`，H1/近似标题 `ERR-PROTO-011`，`multi:true`（功能需求等）允许多节合并。文件清单支持一行多路径、`目录/基目录/所在目录`列、同目录省略前缀简写（多目录歧义 `ERR-PROTO-020`）、`dir:`/尾斜线目录、`glob:`（无匹配 `ERR-PROTO-021`）、无扩展名/点文件/带空格反引号；绝对路径/盘符/UNC/URL/`..`/控制字符/占位符保留 `rawPath` 报 `ERR-DES-006` 不清洗；设计声明清单但 0 合法文件且无不适用声明报 `ERR-IMPL-001`。验证命令支持环境变量前缀、引号路径、`&` PowerShell 调用前缀与允许的包装器（`npx`/`npm run|exec`/`pnpm exec|dlx|run`/`yarn`/`bunx`/`bun x|run`/`node`/`deno run`/`python -m`/`pwsh|powershell -File`/`bash|sh`/`cmd /c`/`corepack`/`uv run`/`poetry run`），引号外 `; && || | & 重定向 反引号 $( ${` 仍拒绝（`ERR-PROTO-030`），`{targets}` 仅 `targeted` 槽位且须在引号外。
  - **命令解析、候选反馈与只读探针（TODO 93）**：`resolveCommand` 支持绝对/相对路径、PATH 全候选、常见别名（`powershell`→`pwsh.exe`/`powershell.exe`、`cmd`→`ComSpec`、`python`→`python3`/`py`/WindowsApps 别名、`npx` 等）与常见安装位置；失败反馈含原命令、解析后的命令、已尝试路径/候选（截断+计数）、可能原因、可复制修复建议、协议 id 与脱敏后的用户目录；本地脚本/`package.json` scripts 不存在分别 `ERR-EXEC-003/004`，包装器本体缺失 `ERR-EXEC-002`，WindowsApps 0 字节别名/平台不支持 `ERR-EXEC-005`。`req_config(probe=true)` 与 `req_dev_start` 基线前自动执行安全只读探针（仅 `--version`/`--help`/`go version`/`cmd /c ver`，5s 超时、`shell:false`、不执行配置命令/脚本、不写代码目录），结果写 `state.commandProbes` 并记 `command.probe` 事件；`failed` 拒绝且不写 state/不跑基线，`best-effort`/`timeout` 仅 warning。命令配置先校验后写 state；`req_verify` 缺失/不可执行命令与配置阶段同文案。配置命令/生成脚本不硬编码具体 shell 路径（`ERR-EXEC-020` warning），`autoDetectCommands` 与构建/工具链模板保持 shell 无关。
- **适用性事实与评审清单 J1（TODO 65）**：新增 `src/applicability-facts.ts`，由插件从结构化交付件 payload / 设计注册表 / 状态结构化字段确定性计算 `ApplicabilityFacts`（不从 Markdown 关键词或评审人自由文本推导）；`spec/checklists.json` 检查项增加 `required`/`naAllowed`/`naFactKey`/`counterProof` 元数据（改动后运行 `node scripts/gen-spec.mjs`）。核心项禁止 NA（`ERR-REV-050`）；NA 仅当结构化事实证明不适用，且必须给理由与引用事实的 `applicabilityBasis`（`ERR-REV-051/056/057`）；批准要求全部 `required` 项 pass（`ERR-REV-052`）；证据须引用具体文件/章节/行号/实体 ID/哈希（`ERR-REV-053`）；新需求事实来源缺失 fail-closed（`ERR-REV-055`），旧需求按 legacy 兼容并显式告警。实现：`src/applicability-facts.ts`、`src/review-evidence.ts`、`src/service/review.ts`、`src/gates.ts`。

## 交付件目录

两处，职责不同：

```text
<控制目录>/.requirements/REQ-YYYYMMDD-NNN/     # 事实源（权威，插件写入）
  requirement.md  qa.md  clarification.md  feasibility.md
  design-simple.md（简易模式）  design-p1.md  design-p2.md  dev-report.md  agents-guide.md
  test-plan.md  test-report.md  traceability.md  ga.md
  reviews/<stage>-r<n>.md
  evidence/*.log[.gz]                           # 证据日志（baseline 可压缩为 .log.gz；不是文档资产）
  state.json  state.lock  state.json.bak-v*     # 运行状态与锁/迁移备份（不是文档资产）
  events.jsonl  events.jsonl.gz  archive.json   # 事件日志与归档（不是文档资产）
  scope-baseline.json  .sequence.json           # 范围冻结快照 / 持久 ID 序列（.requirements 根）

<代码目录>/docs/REQ-YYYYMMDD-NNN/              # 本地导出副本（过程产物，默认不随代码提交）
  上述文档 + reviews/ + README.md（索引；说明事实源、阶段、状态与文件清单）
```

- 导出内容：13 个文档（含简易模式的 `design-simple.md`）、`reviews/**`、POST-GA 补充 Markdown（存在才复制）
  与自动生成的 `README.md`；`state.json`、`events.jsonl`、`scope-baseline.json`、`evidence/**` **不会**进入 `docs/`。
  导出时按统一脱敏规则（`src/redact.ts`：`sk-****`、PEM、Bearer/JWT、连接串/键值凭据、GitHub/AWS/Slack token 等）替换，
  事实源 `.requirements/<id>/` 保持原文（审计原文不入库），因此仓库受控文件里 0 处完整密钥。
- 提交时机：**永不提交**——交付件/评审/GA 只刷新本地 `docs/<id>/` 导出并返回「已导出到本地（过程产物，不提交 git）」；
  不会产生 `docs(<id>): …` commit，`git log -- docs/<id>` 也不会新增版本记录，`commitRequirementDocs` 不存在
  `allowCommit`/显式 opt-in 提交路径。权威内容直接读 `.requirements/<id>/`。

## 开发

开发期依赖（`typescript`、`@types/node`）仅放在 `devDependencies` 并锁定在 `package-lock.json`，**插件运行时仍零依赖**；
`lib/` 已随包提交，安装插件的环境不需要 `npm install`。贡献者环境（Node ≥ 22.13，仓库带 `.nvmrc`）：

```bash
npm ci                       # 安装 devDependencies（锁定版本）
npm run build                # src/*.ts → lib/*.js（Node 内置类型擦除）
npm run gen:spec             # spec/ → src/generated/*.ts（改 spec/ 后运行）
npm run gen:protocols        # spec/protocols/*.json → src/generated/protocols.ts + docs/PROTOCOLS.md（改协议后运行）
node scripts/gen-patch.mjs   # roles.js → cordis.patch.yml
node scripts/gen-issue-docs.mjs  # 错误码注册表 → docs/ISSUE-CODES.md
npm run typecheck            # tsc -p tsconfig.json（strict/noEmit/NodeNext）
npm test                     # node --test "test/*.test.mjs"
npm run check:clean          # 工作区必须干净（含未跟踪生成物）
npm run check                # build + 漂移检查 + typecheck + 全部测试
node test/lifecycle.test.mjs # 端到端：澄清→设计→开发→测试→GA（需要 git 和 node 在 PATH）
```

没有全局 `npm` 时可直接用随附 Node 调用同一批脚本（`node scripts/build-lib.mjs`、`node scripts/gen-spec.mjs --check`、
`node node_modules/typescript/bin/tsc -p tsconfig.json`、`node --test "test/*.test.mjs"`）。
CI（`.github/workflows/ci.yml`）在 Node 22/24 × Windows/Ubuntu 运行 `npm ci`、build、`gen-patch --check`、
`gen-spec --check`、`gen-protocols --check`、`gen-issue-docs --check`、typecheck、tests、`git diff --exit-code` 与
`scripts/check-clean-worktree.mjs`（`git status --porcelain --untracked-files=all`，补上只查 diff 漏掉的未跟踪/已暂存改动）。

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

## 第 2B-2 组：冻结澄清包、确认链、GA 分析证据与材料摘要（TODO 66/68/69/74/77）

- **冻结澄清包（K2/K11）**：`req_scope_confirm`（标准模式）与 `simple_review` 批准（简易模式）编译 `ClarificationPacket`（`clarification-packet.json` + `state.clarificationPacket` / `clarificationPackets`），包含 REQ、验收口径与来源、范围/不做项、NFR、技术栈确认（问题/选项/confirmationId/信任档位）、可行性/条件、问题处置与未决项；版本 append-only，任何组成字段变化产生新 `packetVersion`，语义摘要 `semanticHash` 与内容摘要 `packetHash` 分离。问题回答必须登记 `disposition`（incorporated 带 refs / no-impact 带理由与确认人 / superseded 指向替代问题），答案只留在 qa.md 未接入澄清件/澄清包会被拒绝（ERR-CLAR-064/075）。
- **语义变化分类（K11）**：插件基于结构化 packet 语义模型字段级 diff 计算 `PacketChangeClass`（`wording-format` / `semantic`）与受影响域（req-acceptance、acceptance-semantics、scope、constraints、nfr-applicability、tech-stack、feasibility、questions、contracts、design-input、other），输出 `changedPaths`/`affectedReqIds`/`invalidationMatrix` 失效计划（`src/change-impact.ts` 单一来源）。纯措辞/格式变化只产生新版本/审计/文档导出更新，不使下游设计/评审/测试/证据失效；语义变化按域最小失效；自报 `wording` 实为语义变化自动升级（ERR-CLAR-066）；歧义/无法归类/legacy 无结构化模型保守升级并告警。CR 打开不再无条件失效下游，实际失效在重新冻结/简易评审批准产生新 packet 时按域应用；wording-format CR 关闭回到变更前阶段。
- **确认链（J2）**：工具 `execute` 通过 `agent.ctx.get('userQuestions')` 注入桥（`src/host-confirmation.ts`），插件在 `userQuestions.ask` 返回后签发一次性 `confirmationId`（`ConfirmationRecord`：kind/source/trustLevel/questionDigest/stateDigest/nonce/policyVersion/answer/sessionID/callId/expiresAt/usedAt/consumedBy/target/highRisk/identityVerified=false）。`host-ui-answered` 仅证明“经 Host 中介向当前会话 UI 发问并取得回答”，**不验证回答者身份，不等于需求提出人确认**；`lead-attested` 为“主控代录、非独立真人证明”；`leadSessionID` 只作路由不作授权凭证。高风险动作/接受项（scope、escalation、hotfix、policy、defect 第二判断等）默认无 Host 桥时显式降级 lead-attested 并计入 GA 残余风险；`state.config.confirmations.requireHost=true` 时无桥失败封闭（ERR-CONF-004）；伪造/已用/过期/摘要不符的 confirmationId 一律拒绝（ERR-CONF-002）。
- **问题模型与技术栈/验收来源（K5/J3/K8）**：`req_question` 支持选项（2–4 个唯一 optionId）、推荐项+理由、问题类别 kind（技术栈问题必须候选+推荐+理由）、追加式回答历史（不覆盖，投影为最新答案）、answeredBy/confirmationId；简易模式 `req-designer-p2`/主控可在 `simple_design`/`simple_review` 直接 add 补问。v2 技术栈确认必须绑定已回答的 Q-NNN、确认项、确认人、确认时间与插件确认记录（ERR-CLAR-040/041/042）；验收口径语义表必须带「来源（提出人/既有契约/评审接受）」与「来源凭证」（ERR-CLAR-075）；旧需求 legacy 保持 warning 兼容。
- **澄清语义硬化（K6/K7/K10）**：v2 角度覆盖表/逐角度不做项 14 行齐全且有结论或“不适用：理由”（ERR-CLAR-074）；可行性结论用严格枚举（feasible/conditional/not_feasible 或 可行/有条件可行/不可行 独立行），否定句不再误判，依据/风险正文实质校验（ERR-CLAR-072），conditional 条件需可验证完成标准（ERR-CLAR-073）；v2 取消候选/范围外/NFR 固定数量门槛，改为风险派生相关维度覆盖（ERR-CLAR-078）；澄清质量度量（未决语义/答案未接入/冻结后变更/后续结构 finding）显示在 status/brief。
- **GA 分析证据（J5/J11）**：`req_improvement(action="fail")` 必须有真实 analyst 尝试记录或 analyst 完整读取材料 + attemptedAt + 具体错误详情（ERR-GA-001）；空列表提交需 `rationale` 并绑定素材摘要（ERR-GA-002）；`gaAnalysis` 记录 status/attempts/failure/noFindingsBasis/fallbackPending，GA 文档显式输出 `GA 通用改进分析` 节（状态、尝试次数、错误详情、残余风险、fallback 尚未入正式索引、未独立验证的高风险接受项）；v2 `ga_analysis` 门禁与 `req_ga` 校验记录矛盾（ERR-GA-003/004）。
- **材料摘要复核（J6）**：评审/GA 分析投递记录携带 `materialVersion`/`packetVersion`/`questionsRevision`；`req_review_submit` 与 GA analyst 提交在锁内重建材料并比较 digest，取页后 qa.md/接受豁免/观察/已有改进项/澄清包变化都会拒绝（ERR-REV-060）；GA 分析强制 digest 且缺材料版本拒绝（ERR-REV-062）；材料变化后旧页失效需从 part 0 重取。

## 第 2B-3A 组：两阶段设计一致性与实现契约（TODO 78/79/80/81/82）

> 新需求（`workflowVersion=2`）强制新规则；在途旧需求保持 legacy（新字段缺失为 warning，非法路径/非法引用等安全不变量仍为 error），可通过 CR 重提设计件或显式迁移升级。

- **字段级实施契约与错误模型（L1/L4/L9，TODO 78）**：`src/design-schema.ts` 集中校验 MOD（路径/职责/对应 FP/入口或「无独立入口：理由」/白盒测试策略）、IF（签名/入参/出参/错误码/可见性/错误模型/兼容策略/调用方式/消费端）、WB/DTC（覆盖点/方法/前置/步骤/可观察预期与反证条件）；占位符与模板残留拒绝（ERR-DES-001..005）。`src/design-contracts.ts` 解析 IF 错误模型 `CODE[type=...; when=...; retry=...; caller=...; negative=WB/DTC]`，校验错误码作用域/重复/冲突、错误分支负向 WB/DTC 映射与 §12 兼容/迁移/配置/可观测性结构化表（仅涉及旧数据/旧接口/既有改造时强制迁移/回滚/生效边界，配置项须默认值/生效边界/非法值处理）（ERR-DES-024/025/026）。路径沿用 `src/design-paths.ts`（`parsePathCell`/`validateDeclaredPath`，保留 `rawPath`，支持 `Dockerfile`/`.nvmrc`/目录/无扩展名/点文件，`..`/绝对路径/URL/占位显式报错，registry/reconcile 同一解析器）。
- **开放问题结构化门禁（L2，TODO 79）**：design-p2 §13 与 simple-design §15 使用 `编号 | 问题 | 关联（Q-xxx/ESC-xxx） | 状态（已解决/未解决） | 处置/结论`；未解决、关联 Q 未答/处置非法、关联 ESC 未 resolved 或 `acceptedItems` 未精确接受 `design-open:OQ-xxx`/`open:OQ-xxx` 均阻断（ERR-DES-010..012），与约束继承表交叉校验冲突；确无开放问题只写「无」；正文普通「待定」措辞不触发；legacy 仅 warning。
- **统一 DesignGraph 与状态图（L3/L5/L10，TODO 80）**：`src/design-graph.ts` 构建带类型节点/边（REQ/FP/TP/MOD/IF/WB/DTC/FIELD/FRAME/UI/NFR/STATE/TRANSITION/RISK/DESIGN_RESPONSE/ERRBRANCH/FRAME_GROUP）与规则 `EDGE.*`（类型错误 ERR-DES-020/孤儿 ERR-DES-021/环 ERR-DES-022/契约端点 ERR-DES-023），`designRegistryFromGraph`/`deriveTraceability`/`deriveTestCoverage`/`deriveFileReconciliation`/`diffDesignGraphs`/`detectParentCycles`；`design-registry.ts` 记录契约父引用/三端引用/UI 字段引用与原始行，供图与校验共享。`src/state-graph.ts` 将 P1/P2 状态表解析为图：显式初始/终态/异常超时重复事件、同 `(current,event)` 确定性（或守卫+非确定说明）、可达终态/死路、终态非法迁出与迟到事件吸收（自环无操作或终态策略）、P1→P2 next 一致与补充迁移（ERR-DES-030..035）。上游哈希/图摘要写入 `inputHashes`/`digest`，删除节点通过 `diffDesignGraphs` 报告下游影响；旧 Markdown 仍由注册表抽取兼容构建。
- **风险/DFX/详细流程结构化与 WB 术语（L7/L8，TODO 80）**：P1 §6 风险表（编号 | 风险/故障 | 影响 | 设计措施 | 验证方式 | 适用性）、§7 七维度 DFX 表（维度 | 适用性 | 设计措施 | 关联 NFR-ID/RISK-NNN | 验证方式）、P2 §6 主流程+异常/边界结构化表（步骤 | 输入 | 动作/处理 | 结果 | 副作用/错误）、§8 按 NFR-ID 绑定实现位置/验证方式（ERR-DES-040/041/042）；不再按关键词数量判定。WB 统一为「白盒测试用例」（不是工作包，工作包如需要另设 WP），persona/模板/检查项/文档同步。
- **结构化代码引用（L6，TODO 81）**：P1 §3/§4 与 P2 §4/§5 要求代码现状引用表（`引用类型 | 路径 | 符号/入口 | 关系 | 目标（路径#符号） | 说明`）与工具/降级表；`src/code-refs.ts` 校验 existing 文件/符号存在（`src/symbol-resolve.ts` 支持可选 TypeScript AST、内置文本启发式、文件级三级并记录 level/降级）、new 路径不存在、关系目标与文本/AST 验证；只写 grep/codegraph/read 工具名不再通过（ERR-DES-043..047）；P2 涉及既有改造时须记录受影响既有测试。
- **双评审与按风险调整设计深度（L11，TODO 82）**：保留 P1（澄清人保真 + 独立结构评审）与 P2（P1 作者保真 + 独立实现评审）双评审及角色边界；`design_p1_review`/`design_p2_review` 清单分工（P1 关注行为完整性/未知项/风险与状态，P2 关注真实模块/接口/错误模型/契约/迁移/代码引用/开放问题），检查项新增 P1-14/15、P2-14..17、SM-15/16；低风险纯转发/声明式 MOD 可声明「无独立 WB：<理由>」（理由 ≥8 字，经评审复核），但拥有错误分支/契约端点/状态迁移/路由命令的高风险模块不可豁免（ERR-DES-060），FP/TP/契约覆盖仍必填。
- **验证**：`test/design-field-contracts.test.mjs`、`test/design-open-questions.test.mjs`、`test/design-code-refs.test.mjs`、`test/design-state-graph.test.mjs`、`test/design-graph.test.mjs`、`test/design-review-depth.test.mjs` 覆盖正反例与 legacy 兼容；错误码登记 `src/issue-codes.ts`/`issue-messages.ts` 并生成 `docs/ISSUE-CODES.md`。
- **已知边界**：DesignGraph 的删除影响当前通过 `diffDesignGraphs` API 提供，尚未在 `req_artifact`/CR 提交流程返回值中展示；OPT-01 结构化 payload 仍经既有渲染/深比较路径，不另建第三套事实源；符号解析 AST 仅当代码仓可解析到 `typescript` 时启用（插件不新增依赖），否则记录 heuristic 降级；P2 阶段开放问题在门禁推进时通过 `validateArtifact` 复核，不另建独立 gate。


### 测试设计隔离（TODO 44/46）与设计驱动测试点（TODO 45/47/48）

- **隔离 assignment（不新增角色/preset）**：`test_design` 分为 `design-isolation`（仅设计侧材料，工具层 restrict/guard + getAll 校验）与 `test-implementation`（普通工具面，按冻结计划写测试）两个子阶段；主控用 `req_test_design(open_design_assignment)` 为 `req-tester` 打开隔离 assignment，`req-tester` 用 `req_test_basis` 分页取完设计侧材料后提交 `test-plan`（提交即冻结并释放策略）。Host 缺少工具层隔离原语时 fail-closed（ERR-TEST-073），仅真人接受 `test-design:isolation-unavailable` 后可显式回退 legacy。计划修改走 `req_test_design(reopen_plan, reason)`。
- **设计测试点目录（TDP）与强 oracle**：测试计划必须列 9 列 TC 表（含 `设计测试点`、`正向 oracle`、`反向/边界 oracle`、`证据模式`），覆盖全部 TDP、禁止通配符/占位 oracle；§1 写设计依据、TDP 与材料摘要；设计阶段同步检查可测性（CL-17/P1-16/P2-18/SM-17）。
- **TC 身份与证据**：测试代码以测试名/describe/函数名/紧邻注释（或 `test/tc-map.json`）稳定映射 TC-ID；报告每个冻结 TC 需有效 EV（非 baseline、exit=0、当前指纹、kind 合法、可映射）；最终结论严格枚举 PASS/通过 或 FAIL/不通过；新增场景写「## 12. 实现补充用例」（SUP-NNN append-only）。
- **NFR 零适用可挑战（H3）**：新需求必须给 16 类 NFR 适用性审查表（不适用行含影响面/依据/反证触发条件，适用行含指标/优先级）；澄清/简易评审逐类提交 `nfrApplicabilityChallenges` 与 `nfrApplicabilityConfirmed`/`nfrPriorityConfirmed`；零适用须 16 类全部 upheld + 显式确认，且不再要求 nfr 证据。详见 docs/SPEC.md「第 2B-3B 组补充规范」。

## 第 3A 组：证据 v2、NFR 测量证据、阶段矩阵、red-green 与执行确定性（TODO 25/51/53/54/55/56/57/58/59/62/63/64/83）

> 新需求（`workflowVersion=2`）由 `createRequirementState` 写入 `evidencePolicy:{mode:"v2"}` 与 `designConsistencyMode:"enforced"`；在途旧需求缺省 legacy（旧报告/旧计划/旧证据按指纹兼容并告警）。手工/无设计交付件的旧夹具保留 legacy 回退（代码指纹规则），真实新需求流程强制新规则。

- **Evidence v2 模型（`src/evidence-model.ts`）**：`Evidence` 新增可选 `purpose/phase/runBy/execution/environment/environmentHash/measurement/parsedSummary/parsedPath/attempt/rerunReason/rerunCategory/flaky/flakyCause/defectIds/nfrIds/testCases/domain/scenario` 等字段（全部可选，旧 state 不迁移）。`effectivePurpose`/`effectiveScope` 不再把未知 kind 或 `scope=global` 误判为功能/全局证据；`parseStrictOutcome` 严格枚举（未通过/不通过/未达标=fail，`部分通过`=invalid，禁止子串判定）；`thresholdSatisfied`/`normalizeUnit` 按固定单位表复算；`computeEnvironmentHash` 覆盖 OS/运行时/依赖/脚本/负载/数据快照/网络 + 计划环境/负载 tokens。
- **结构化结果适配器（`src/evidence-adapters.ts`，OPT-07）**：JUnit XML、jest/vitest JSON、go test -json、TAP、pytest 汇总解析为 `ParsedEvidence{format,total,passed,failed,skipped,cases,reliable,parseIssues,parsedAt,truncated?,phases?}`；畸形/计数矛盾/截断冲突 `reliable=false` + `parseIssues`（门禁 fail-closed）；cases 超过 500 截断并 `truncated=true`；`req_config` 支持 `evidenceFormat`（auto/junit/json/tap/pytest/go-test-json/none）与 `evidenceFormats` 按槽位覆盖；`req_verify` 写 `parsedSummary`/`parsedPath`，日志输出「结构化结果：passed/failed/skipped」。`mapCasesToTestCases` 复用 `tcIdMatches` 精确 token（TC-001 不匹配 TC-0010）。
- **统一证据选择器（`src/evidence-select.ts`）**：`selectEvidence`/`checkEvidence` 校验用途、范围、baseline、exit=0、指纹（slots 模式走槽位类指纹）、phase（默认只允许 after）、dirty、nfrId/tcId/defectId/batchId、结构化可靠性/失败与 measurement 存在性；借用 build/functional EV 报 `ERR-EVID-031`，失效证据报 `ERR-EVID-032`，缺证据报 `ERR-EVID-030`。
- **NFR 计划测量方案（`src/nfr-plan.ts` + `src/nfr-domains.ts`，TODO 53/55）**：`parseNfrPlan` 解析测试计划 §3 八列（NFR-ID|场景|工作负载与数据|环境|测量口径|阈值与基线|执行映射|证据与判定），`release-blocker/required` 必填非占位，`observational` 可轻量（场景/执行映射/证据与判定）；阈值须含比较符/绝对值或相对预算或「首次无基线」理由；执行映射须绑定计划 TC-ID、槽位与证据模式；旧 4/5 列计划 legacy 兼容并告警。7 个风险域（性能/容量/成本、可用性/可靠性、安全/隐私/合规、可维护性/可测试性、可观测性/运维、兼容/部署/环境、易用性/可访问性）覆盖 16 类 NFR 且无重叠：性能类强制负载/环境/聚合/样本/预热，可靠性强制故障注入/恢复目标/数据完整性，安全/隐私强制负面反证，易用性强制 manual/review 走查与真人接受；仅作指导矩阵/字段规则，不新增全员硬门禁或固定槽位；`nfrGuidance: full|compact` 只影响展示。
- **NFR 实测值与独立复算（`src/nfr-measurement.ts`，TODO 54）**：nfr 命令输出零依赖测量 JSON（schemaVersion/nfrId/scenario/metric/value/unit/aggregate/sampleCount/threshold{operator,value,unit}/baselineValue/environmentHash/verdict）；插件按实测值与阈值独立复算（exit=0/自述 pass 不覆盖超阈值；自述/报告与复算矛盾阻断）；阈值/聚合/样本数须与计划一致；p95 至少 20、p99 至少 100、mean/max/min 至少 5 个样本（低于默认需真人 `acceptedItems:["nfr-samples:<ID>"]`）；`environmentHash`/`planHash` 变化使旧证据失效；原始结果写 `evidence/<EV>-nfr.json` 并校验 `rawHash`（体积上限 2 MiB，脱敏后写入），state 仅存摘要。
- **统一 NFR 证据门禁（`src/nfr-evidence.ts`，TODO 51）**：`nfrEvidenceBlockers(state, reportMarkdown, currentFingerprint, ctx)` 供 testing/GA/缺陷复用：每个适用 NFR 须报告 §4 行（七列 v2 或 legacy 五列）且结论严格枚举；automated 须引用存在、非 baseline、exit=0、当前指纹、`purpose=nfr`、`nfrIds` 匹配、带 measurement 且独立复算通过并校验原始样本的 EV；借用 build/functional EV、失败/旧指纹/baseline、nfrId 不一致、超阈值、缺行/EV-999 均阻断；review/manual 须引用 `REVIEW:<stage>` 评审记录或 resolved ESC acceptedItems 精确接受（`nfr:<ID>:review|manual`），不得伪造 nfr EV；observational 不阻断；release-blocker 不接受普通风险豁免（`ERR-NFR-029`），required 缺证据仅可被 `acceptedItems:["nfr:<ID>"]` 记录接受（失败/超阈值仍阻断）。
- **缺陷 affectedNfrIds 重验与同环境对比（TODO 56）**：`Defect.nfrScope`（affectedNfrIds/依据/提出人/确认人/regressionBudget/nfrBaselineEvidenceId/nfrAfterEvidenceId）；`req_defect(fix)` 由开发提出（未知/不适用 ID 报 `ERR-NFR-051`，`touchesExecutionPath` 仅推导性能/容量/成本域 NFR），`req_defect(verify)` 由测试确认/补全（无法判定扩为全部相关/适用 NFR；缩窄须依据且不得删除 release-blocker）；`defectNfrEvidenceBlockers` 逐受影响 NFR 校验修复后有效证据；Evidence v2 性能/资源缺陷必须提供同 environmentHash/planHash 的基线（`phase=baseline`）与修复后（`phase=after`）证据及回归预算（`abs|ratio`），跨环境报 `ERR-NFR-052`、超预算 `ERR-NFR-053`；保留全部尝试、最新尝试失败不得用更早通过覆盖（`ERR-NFR-054`，禁止 best-of-N）；旧 state/legacy 保持原有 nfr 证据合同。
- **红绿灯 red-green 链（TODO 62）**：`req_verify(scope="targeted", targets=[TC-x], defectId, phase="pre-fix")` 在修复前运行复现用例并记录失败证据（exit=0 时拒绝 `ERR-EVID-034`；`defect.redGreen` 记录 preFixEvidenceId/preFixFingerprint/reproTcId/失败签名）；工作流 v2 且有设计交付件的 blocker/major 缺陷 `req_defect(fix)` 必须具备 red-green 或 `redGreenException`（原因≥8 字/最小步骤≥8 字/req-tester 确认；blocker 另需真人 `acceptedItems:["defect:<id>:red-green-exception"]`）；修复后 verify 校验同一复现 TC 通过（targeted、当前指纹、覆盖该 TC）且仍在冻结测试计划中（`ERR-EVID-035`）。
- **TC↔EV 有效性与严格结论（TODO 58）**：`testCaseEvidenceBlockers` 复用统一规则（EV 存在/非 baseline/exit=0/当前指纹/合法 kind/结构化或人工映射；共享 functional EV 每个 TC 各自映射；`未通过/不通过/未达标` 为 fail；`部分通过` 为 invalid；manual/review TC 须精确接受）；报告最终结论严格枚举，与结构化 `finalVerdict`（合并 TC 证据 + NFR 门禁 + 独立验证）一致（`ERR-TEST-070`）；共享选择器/严格解析不重复实现。
- **阶段证据矩阵（`src/stage-evidence.ts` + `src/evidence-gates.ts`，TODO 59）**：`STAGE_EVIDENCE_MATRIX` 单一事实源，`stageEvidencePlan` 供门禁/brief/缓存复用；development 要求 build/unit/functional；testing/ga_analysis/ga 要求当前 build/unit/functional（或 `config.aggregates.functional={includes:["build","unit"],proof:"structured"}` + `parsedSummary.reliable=true` 且 `phases` 证明 build/unit passed）、适用 smoke、有效 NFR 证据与缺陷回归证据；只改 `scope="global"` 的 build/lint/nfr/smoke 不能满足 functional/缺陷全局回归；缺项给出错误码与下一步。
- **独立验证与上线后闭环（TODO 57）**：`req_verify` 由服务端按入口角色写入 `runBy`（req-tester→tester 等）与 `execution`（stage/commandSlot/source/session），不信任调用方自报；release-blocker automated NFR 默认需测试角色独立复测，仅开发证据时报告「验证方式与范围裁剪」须声明「仅证据汇总」+裁剪范围+残余风险+授权 ESC acceptedItems 精确含 `evidence-summary`（或 `evidence-summary:<ID>`），不得写成独立验证通过（`ERR-NFR-055/056`）；高风险可靠性/性能/兼容性 release-blocker NFR 的 GA 文档需「上线后监控与回滚」（监控指标/告警阈值/观察期/回滚条件；`req_ga(postRelease={...})`；可由真人 `post-release:<ID>` 接受；低风险不要求，`ERR-NFR-057`）。
- **执行层确定性/归因与 flaky 审计（`src/test-determinism.ts`，TODO 64）**：测试计划新增「执行环境与确定性」8 项（环境/依赖与版本/数据快照/随机种子/时间时区/并发隔离/独立重跑/清理），新需求缺项/占位报 `ERR-TEST-040`；基线失败按结构化 case 记录（`baselineTriage.failures[].cases` + 失败签名）；报告 §7 增加「失败分类」（—/既有失败/新增失败/已修复失败/未执行）并与基线/当前结构化结果一致性校验（`ERR-TEST-041`）；重跑同指纹失败后必须带 `rerunReason`+`rerunCategory`（否则拒绝且不执行 `ERR-EVID-003`），记录 `attempt/flaky/flakyCause`，重跑>3 次需真人 `acceptedItems:["rerun:<slot>:<fingerprint>"]`，报告「重跑记录」须列出全部尝试与归因，尝试序列缺失/未分类/静默 quarantine 阻断（`ERR-EVID-037`/`ERR-TEST-042`）；`quarantine` TC 须列入未覆盖并精确接受。
- **证据适配器、smoke 脚手架与 flaky 审计（TODO 25）**：见上「结构化结果适配器」；`src/smoke-scaffold.ts` 生成 `build/smoke.mjs`（可选启动服务、GET 页面、按 HTML `script[src]`/`link[rel=stylesheet]`/`img[src]` 重算并逐资源断言 `SMOKE_ASSET_OK`、汇总 `SMOKE_ASSETS_OK count=n`、`SMOKE_HTTP_OK`；`browser:true` 时动态 `import("playwright")` 1280x800 + 点击交互输出 `SMOKE_BROWSER_OK`，无浏览器输出 `SMOKE_BROWSER_SKIPPED`），`writeSmokeScaffold` 不覆盖已有文件（`force:true` 才覆盖）；`scripts/scaffold-smoke.mjs` 命令行入口；`scaffold.ts` 复用同一实现。
- **设计版本与实现输入冻结 / CR 失效（TODO 83）**：`src/design-revisions.ts`；`req_artifact` 提交 clarification/design-p1/design-p2/simple-design 时记录 `DesignRevision`（内容哈希 `designHash`，append-only，旧版本标记 superseded）；`req_dev_start` 写入 `ImplementationInput{id, designRevision, designHash, packetVersion, testPlanHash, baseCommit, branch, startedAt}`，热修/无设计旧状态回退描述哈希；`Evidence` 记录 `designRevision/designHash/packetVersion/testPlanHash/implementationInputId`；`evidenceBindingBlockers` 在 enforced 下只接受当前 DR + 当前 II 的证据，旧设计版本须有主控在 `req_change(close, evidenceReuse=[{evidenceIds,covers,basis}])` 登记的 `REUSE-NNN` 且 covers 覆盖全部必需项（`ERR-EVID-040/041/052`）；`req_change(open)` 关闭当前 II、清空 `developmentStartedAt`（证据保留为审计历史）、新轮次 `req_dev_start` 复用已完成的 baselineTriage 不重复跑基线；`req_dev_start`/门禁检测设计文件被手改（哈希不一致）报 `ERR-DES-052`。
- **oracle 强度（TODO 63，部分采纳）**：`src/oracle-validate.ts` 增加弱 oracle 启发式（`expect(true)/assert(true)` 报 ERR-TEST-064；仅调用/仅 truthy/仅文件存在/仅构造列 warning 交评审）；检查项新增 CR-19（代码评审）、TR-10（测试代码评审）、TS-34（测试）与 TS-26..TS-33（证据/测量/缺陷/独立验证/red-green/阶段矩阵/确定性/oracle）；可选 `mutation` 命令槽位（不进入默认基线/自动探测，不做统一覆盖率或变异硬阈值）；覆盖率仅辅助；探索式/人工测试结构化记录并关联精确接受。
- **配置**：`req_config` 新增 `evidenceFormat`、`evidenceFormats`、`aggregates`（仅 `functional` 聚合 `build/unit` 且 `proof:"structured"`）、`nfrGuidance`、`commands.environment`/`commands.mutation`（可选槽位，不进默认基线）；非法值报 `ERR-CFG-030`。`req_verify` 新增 `phase`、`rerunReason`、`rerunCategory`、`flakyCause`；`req_defect` 新增 `affectedNfrIds`、`affectedNfrBasis`、`regressionBudget`、`redGreenException`；`req_change(close)` 新增 `evidenceReuse`；`req_ga` 新增 `postRelease`。
- **验证**：`test/evidence-v2.test.mjs`、`test/nfr-plan-evidence.test.mjs`、`test/stage-evidence-matrix.test.mjs`、`test/design-revision-binding.test.mjs`、`test/tc-evidence-strict.test.mjs`、`test/defect-scope-redgreen.test.mjs`、`test/test-determinism.test.mjs` 覆盖正反例；错误码登记 `src/issue-codes.ts`/`issue-messages.ts` 并生成 `docs/ISSUE-CODES.md`。
- **已知边界（诚实说明）**：H4 八列测量方案/H5 JSON 复算按格式启用——测试计划/报告使用新八列/七列格式时严格校验，旧 4/5 列格式在 v2 需求上仍以 warning 兼容（保留既有夹具与渐进迁移，未强制旧表立即 error）；evidence 适配器自动识别与 `req_config` 覆盖已实现；插件在 nfr 证据环境校验中使用计划 environmentHash/planHash 与可选环境上下文比对（插件自身快照写入 `Evidence.environment`，完整外部环境哈希需测量脚本按同一规范化输入产出）；review 型 NFR 的评审记录检查为引用 `REVIEW:<stage>` + 存在 approved 评审或精确 ESC 接受；red-green 的断言删除/弱化对比目前只校验复现 TC 覆盖、冻结计划存在性与 pre-fix 失败/修复后通过，未做测试文件内容级 diff；mutation testing 仅为可选计划/命令槽位与评审指引，未内置变异工具；review-staleness（TODO 60）与可执行 TC 清单 I6（TODO 61）不在本波实现范围。

## 第 3B 组：评审后变更检测、实现矩阵、UI smoke 协议、执行完整性、契约运行时、外部渲染交接与增量缓存（TODO 60/38/40/84/85/86/87/92/24/27）

- **评审后变更检测（TODO 60，`src/review-staleness.ts`）**：批准时在 `ReviewSubmission` 记录 `scopeHash`/`approvedHead`/`reviewRoundKind`；testing/ga_analysis 校验 `staleReviewBlockers`：仅文档变更/低风险 local 批次不阻断；契约/共享状态文件、断言删除/弱化（`- assert/expect` 多于新增、删除 test/it、新增 skip/only/todo）、blocker/跨模块缺陷修复至少 scoped-diff 或完整重审（`ERR-REV-040/041`）。`req_review_submit` 接受 `reReview` 标记（记录 post-approval-full）；后置增量材料与 test-report 按需独立评审尚未实现（见 TODO 剩余）。
- **关键词触发收敛（TODO 38）**：`isUiRequirement` 仅看显式 `界面类需求` 声明、功能/原型章节内的 `UI-NNN`、UI 分类章节与元素/映射表（范围外示例不触发）；`SMOKE_ASSETS_OK count=0` 且无资源明细的纯内联页面合法（浏览器证据仍必填）；`riskLineRequiresAcceptance` 支持否定语境（无需人工确认/不存在未自动化项），结构化风险行（含 ESC/接受项键）仍要求升级；`lifecycleSourceLines` 过滤「不涉及用户会话」等否定声明。
- **GA 结论结构化（TODO 40）**：`deriveTestConclusion` 从 `validateArtifact("test-report").data.finalVerdict` + 未关闭缺陷推导「通过/未通过/见测试报告」，不使用全文正则；未通过/否定文本/未关闭缺陷不会写「通过」。
- **内容级对账、自动事实与实现矩阵（TODO 84，`src/implementation-reconcile.ts`/`dev-facts.ts`/`implementation-matrix.ts`）**：MOD 入口导出（AST/启发式/不支持语言降级为 unverified）、IF 签名/参数/错误码分支、ERRBRANCH、UI 选择器、FIELD/FRAME 字段、STATE/TRANSITION；静态命中仅 unverified（运行时证据仍需 M4/M6）；`computeDevFacts`/`compileDevReport`/`validateDevReportFacts`（自动事实区 `REQ-AUTO dev-facts`、禁止手填不存在 EV、实际产品源码改动必须说明、产品源码不得入排除清单）；`buildImplementationMatrix` 行覆盖设计条目×必须内容×实际文件/符号×diff×TC/运行证据×状态，支持 no-code-change（须理由且 diff 不触碰）与偏差 pending/approved。当前需 `state.implementationMatrixMode:"enforced"` 显式启用（默认 legacy 兼容，见 TODO 剩余）。
- **UI smoke 资源重算与逐 UI 元素协议（TODO 85，`src/smoke-html.ts`）**：`SMOKE_PAGE_HTML_BEGIN/END`（sha256 校验）→ 插件重算应请求资源并与 `SMOKE_ASSET_OK`/`SMOKE_ASSETS_OK count` 比对（漏资源 `ERR-SMOKE-049`）；`SMOKE_UI_OK`/`SMOKE_UI_NEG` 解析并与设计映射（选择器候选/状态/关键操作/反例）比对（`ERR-SMOKE-044..048`）；`SMOKE_BROWSER_OK interaction` 必须对应通过 UI 断言（`ERR-SMOKE-050`）；`Evidence.smoke` 写入 HTML/资源/UI/视口/交互摘要；`state.smokeUiMode:"enforced"` 或日志含 M4 标记时强制捕获 HTML 与逐 UI 断言。
- **执行前/后指纹与源码变化（TODO 86，`src/evidence-integrity.ts`）**：每条命令前/后记录 `beforeFingerprint/afterFingerprint/beforeHead/afterHead/beforeDirty/afterDirty/stable/workspaceMutation`；源/快照变化阻断（`ERR-EVID-050`）、HEAD/分支变化阻断（`ERR-EVID-051`），生成物（artifact）变化不阻断；旧证据无字段保持兼容。
- **契约运行时结果（TODO 87，`src/contract-runtime.ts`）**：解析 `REQ_CONTRACT_RESULT {json}` 行写入 `Evidence.contractResults`；testing/ga_analysis 逐契约节点（IF/FIELD/FRAME/UI/ERRBRANCH）要求当前指纹通过结果、三端 verified、字段/选择器证明、carrier-missing/consumer-not-read 负例、IF 错误分支负例、TC 映射到计划/冻结 TC；自报指纹/设计版本不一致 `ERR-IMPL-033`。strict 由 `state.contractRuntimeMode:"enforced"` 或已有结果触发（legacy 默认不阻断，见 TODO 剩余）。
- **外部渲染证据交接、能力探测与导入（TODO 92）**：`detectCapabilities` 只读探测浏览器（配置/环境变量/Playwright 缓存/PATH/平台常见路径）与 node/npm/npx/python，不安装/下载/启动；`syncEvidenceRefreshRequests` 生成 `EvidenceRefreshRequest{requestId EVREQ-NNN, behaviorFingerprint, protocolVersion, expectedOutputProtocol, commands(run/start/import 可复制), environmentHash, expiryRule, missingConfig, status}` 与 `state.evidenceGaps` 草稿（绝不自动 open/resolve）；`req_evidence_import`（仅 lead，`src/service/external.ts`）从 `external-inbox/` 校验请求/协议/行为指纹/大小后写入 `Evidence{source:"external-refresh", external.trust:"human-attested"}`，不改行为指纹、不写代码目录、不入 git；`smoke-browser` 外部证据可为浏览器层补充（须请求 satisfied + 指纹一致 + 日志含 `SMOKE_BROWSER_OK`）。
- **评审导航与受限查询（TODO 24）**：`buildReviewNavigation`/`renderReviewNavigation`（范围内变更文件、热点、受影响设计条目、缺失测试、证据新鲜度、未决项）在评审材料评审纪律后插入；`req_review_query`（仅当前阶段评审人；白名单：review scope 文件 + AGENTS.md + 允许上游交付件；行范围/搜索；越界 `ERR-SEC-003`；结果上限/24KB 截断；成功与拒绝均脱敏限长记入 events 与 `state.reviewQueries` 最近 200 条）；评审 preset 未新增文件/搜索/shell 工具。
- **增量校验与缓存（TODO 27）**：`createGateContext`/`withContext` 单次 `canAdvance` 对 registry/readArtifact/codeFingerprint/validation 做 memo（`reconcile.ts` 与 `smoke.ts` 的 `designRegistryForState` 合并去重）；`validation-cache.ts` 按 交付件哈希 + 上游哈希 + `validationFactsFor`（`FACT_FIELDS_BY_KIND` 白名单）+ 自动生成的 `VALIDATION_RULES_DIGEST`（`scripts/gen-rules-digest.mjs`/`npm run gen:rules`，`--check` 进 `check`） + schema 版本 + 执行模式 生成 key，缓存位于 `.requirements/<id>/cache/validation/`（损坏重算、原子写、200 文件 GC）；`CONFIG_DEFAULTS.validationCache=false` 默认关闭（持久缓存需显式 `req_verify`/服务启用）。
- **已知边界/剩余**：见 `TODO.md` 第 60/84/85/86/87/92/27 项「剩余/注意」。公开开关默认保持 legacy 兼容：`implementationMatrixMode`、`smokeUiMode`、`contractRuntimeMode` 需显式设置（或日志/结果携带新标记）才会对新需求强制；`reReview` 后置增量材料、test-report 按需评审、`req_config(smokeSettings)`、`req_brief`/`req_status` 交接段渲染、TestPlan §14 分层、协议 JSON/模板/检查项同步尚未完成。测试：`test/stale-review.test.mjs`、`test/keyword-trigger-convergence.test.mjs`、`test/implementation-matrix.test.mjs`、`test/wave3b-smoke-integrity.test.mjs`、`test/external-evidence.test.mjs`、`test/review-navigation-query.test.mjs`、`test/gate-context-cache.test.mjs`。

## 第 4 波：统一变更批次、缺陷回归批次级全局、影响面分层与自动推导、报告自动渲染、策略档位/度量/可执行下一步与测试设计左移（TODO 26/14/15/16/17/18/28/49）

- **统一变更批次与返工快车道（TODO 26 / OPT-08，`src/change-batch.ts`）**：`ChangeBatch{kind: defect|review-rework|test-rework|cr-wording, items, openedAt/closedAt, evidenceIds, globalEvidenceIds, coveredDefectIds, globalCompletedAt, globalFingerprint, scopeImpact, rounds}`；`collectChangeBatches`（旧 state 合成只读批次，不写 state）、`joinableDefectBatch`（F7：开放且未完成批次全局验证的 defect 批次可加入新 fix）、`openOrJoinBatch`、`recordBatchGlobalEvidence`（校验通过/最终指纹/覆盖缺陷集合，否则 `ERR-BATCH-001`）、`batchGlobalState`（pending/local-only/global-completed/stale-fingerprint）、`classifyChangeRequestImpact`（F10：措辞 CR 开启时记录 `guard{fingerprint,sourceDiffHash,at}`；任一变化自动升级 scope/full-rework，关闭门禁阻断）、`reworkRequirement`（local/global/blocker/wording 的唯一返工矩阵：lane/verifyCommands/reReview/artifactUpdates）、`batchView`/`renderBatchBrief`。hooks：`req_defect(fix/verify/reject)` 开/加入/同步/关闭批次并记 `batch.opened/item-added/closed` 事件；`req_review_submit(changes_requested)` 开 `review-rework`/`test-rework` 批次；`req_finding(close/waive/dispose)` 同步 item；`req_change(open, wording)` 建 `cr-wording` 批次并记录 guard、关闭时复核升级；`req_brief(batchId)` 追加批次 delta/未闭环项/必需命令/需更新交付件（不传 `batchId` 输出逐字不变）；评审材料在返工轮追加「返工增量」且不改评审哈希口径；角色边界与门禁不变；`evidence.batchId/coveredDefects`。
- **批次级全局验证（TODO 14，`src/service/dev.ts`/`src/gates.ts`）**：默认策略 `strict` 保持旧行为（每缺陷局部 targeted 后一次全局）。`balanced`/`light` 下局部（非 blocker）`req_defect(verify)` 只要求当前指纹、覆盖 `linkedCase`+`affectedTests` 的通过 targeted 证据，不再要求 verify 前有 global；开放批次内全部局部 targeted 通过后执行一次批次全局（`balanced` preflight 检查未完成局部 targeted；`light` 由 testing 出口要求），全局证据绑定 `batchId/coveredDefects/fingerprint` 并写入批次完成字段；批次全局完成后新 fix 才开新批次；指纹变化使旧 targeted/global 证据失效但批次 ID 不变（`batchGlobalState` 报 `stale-fingerprint`）；testing/ga_analysis 门禁通过 `batchGlobalEvidenceBlockers` 要求当前指纹下覆盖批次缺陷集合的批次全局证据；缺陷记录 `localVerifiedAt`（局部已验证）与 `batchGlobalVerifiedAt`（批次全局完成），batch item 状态 `local-verified`/`globally-verified`。
- **缺陷回归影响面分层与 NFR/smoke 收窄（TODO 15 / F6）**：`defectRegressionLayeredBlocker(..., policy)`；`defectRequiresNfrEvidence(state, defect, policy)` 在非 strict 档位按执行路径/显式 `affectedNfrIds`/影响分析触发，不再因需求存在 NFR 指标泛化；`touchesExecutionPath` 不单独采信，`verify` 可用 `executionPathConfirmed` 由测试独立确认，无法判定/缺影响分析时默认需要 NFR 证据；局部缺陷复合文案等非执行路径分析可豁免；blocker 保留严格全套；前端/静态资源或命中页面消费契约（api/route/controller/template/view/...）的修复触发 smoke，每缺陷 smoke 不再强制（界面类需求 testing/GA 出口仍要求当前指纹 smoke）；`reworkRequirement`/`batchView` 暴露所需命令。
- **缺陷影响面自动推导与轻量修复回合（TODO 16 / F5，`src/defect-impact.ts`）**：缺陷 `add` 时保存本缺陷修复前快照（`.requirements/<id>/cache/defect-impact/<BUG>.json`，过程产物不入 git），`fix` 时以本缺陷前后快照独立 diff 推导建议（不使用 `base..HEAD` 累计 diff）：单模块、非契约/共享状态/构建配置/入口、非 blocker 且能交叉确认受影响测试（`linkedCase` 默认目标 + 测试计划 TC 映射 + 测试文件 import/引用 + diff 中测试文件）才建议 `local`；blocker/契约/共享状态/构建配置/无 diff/跨模块/无法确认测试一律 `global`；`impactSuggestion{suggestedScope,affectedTests,reasons,uncertain,changedFiles}` 仅作建议，默认仍 `global`，须 `confirmImpact=true` 或显式 `impactScope/affectedTests` 确认（记录 `impactConfirmedBy/At`）；`verify` 也可由测试确认 local 建议；修复后更新快照供下一轮使用。
- **缺陷报告自动生成（TODO 17 / F8，`src/report-render.ts`）**：`renderDefectRegressionSection(state)` 从 `state.defects`+`state.evidence`（含批次/覆盖缺陷）单向渲染 §9（标题 `## 9. 回归验证（缺陷回归，自动渲染）` + `### 9.1 证据汇总`）并带 `defect-regression:auto version/renderHash/contentHash` 标记；`applyDefectRegressionSection` 在 v2 `req_artifact(test-report)` 提交时替换/追加自动区；`defectSectionIntegrityBlockers` 对 contentHash 不一致的手改报 `ERR-ART-023`；testing/ga_analysis 门禁与评审材料使用 `effectiveTestReportForState` 同一渲染结果；`syncDefectReportState` 在 state 变化时更新 `defectReportRenderHash`/`defectReportVersion`（仅语义变化递增）；validation cache facts 纳入 `changeBatches/defectReportRenderHash/defectReportVersion/defectReportRender/policy/testDesignLeftShift*`。
- **策略档位与度量（TODO 18/28 / OPT-10）**：`src/policy.ts`（`effectivePolicy/policyRank/policyViolation/policyLooseningRequirement/escalationAcceptedExact`）+ `src/service/policy.ts` `req_policy`（`action: show|set`；默认 `strict`；仅 `req-lead`；`reason`≥4；任何放宽（含首次 `strict→balanced/light`）必须由受信任宿主人工配置或已 `resolved` 且 `acceptedItems` 精确包含 `policy:<新档位>` 的真人升级授权（`escalationId`），否则 `ERR-POL-001`；收紧可直接；同值不写事件；变更记 `policy.changed{from,to,gateFrom,gateTo,escalationId,reason,setBy}`）；`CONFIG_DEFAULTS.policy='strict'`（`req_config` 不暴露 policy 防绕过；非法配置 `ERR-CFG-020`）；`src/next-actions.ts`（`nextActionsFor/summarizeNext/renderNextActions` + `BLOCKER_ACTION_MAP` 按错误码/文案映射 `{role,tool,argsHint,blockerCode}`，无阻塞给 `req_advance`；`req_status` 在「## 下一步」前插入「## 可执行下一步」+ 可解析 `json req-status` 块并保留原门禁详细文案；`formatAdvanceCheck(check, state?)` 追加「下一步」）；`src/metrics.ts`（`buildMetrics/readMetrics/refreshMetrics/recordMetricEvent/renderMetricsSummary`，阶段耗时/评审轮次/返工/门禁失败按错误码/缺陷命令数·全局次数·角色往返·fix→verify 耗时/验证命令次数；`withStateDecision` 保存后 best-effort 写 `.requirements/<id>/metrics.json`，不入 git；`req_advance` 被拒写 `gate.blocked{codes}` 事件；`req_status` 末尾追加「## 度量摘要」）。
- **可选高风险测试设计左移（TODO 49 / §3.7）**：`CONFIG_DEFAULTS.testDesignLeftShift='off'|'risk'`（创建时快照 `state.testDesignLeftShiftPolicy`，非法值 `ERR-CFG-020`）；`src/test-design-leftshift.ts`（`leftShiftEligible`：任一 REQ 优先级 P0、NFR release-blocker 或 hotfix；`leftShiftInProgress`；`syncLeftShiftEligibility`）；`req_test_design(action="start_left_shift", reason)`（仅 lead；`development` 且 `developmentStartedAt` 未设置、设计评审已通过、enforced、创建时 risk 且高风险；置 `testDesignLeftShift=true`、`testDesignPhase="design-isolation"`，阶段保持 development）；`open_design_assignment`/`bindIsolationOnAgentCreated`/`req_test_basis`/`allowedArtifacts("development")` 在左移时复用隔离 assignment 流程并允许隔离 `req-tester` 提交 `test-plan`；进入 `test_design` 时冻结计划仍与 basis/catalog 一致则保持 `test-implementation` 跳过重计划，否则 `ERR-TEST-031` 要求 `reopen_plan`；development 已冻结/左移中检查 `frozenPlanBlockers`；普通需求与默认 off 行为不变。
- **工具面**：新增 `req_policy`（当前 31 个 `req_*` 工具）；`req_brief` 新增可选 `batchId`；`req_defect` 新增 `confirmImpact`/`executionPathConfirmed`；`req_test_design` 新增 `start_left_shift`；错误码新增 `ERR-POL-001`、`ERR-BATCH-001`、`ERR-ART-023`（已重生成 `docs/ISSUE-CODES.md`）。
- **验证**：`test/wave4-change-batch-policy.test.mjs`（策略档位/授权/审计、批次 local verify 与批次全局、批次证据校验、自动影响面推导与确认、NFR 收窄、返工矩阵/措辞 CR 升级、legacy 合成、报告自动渲染/防手改/语义哈希、度量/gate.blocked/nextActions/status JSON、brief 批次）、`test/test-design-leftshift.test.mjs`（默认关闭/P0/release-blocker/hotfix 资格、非 lead/缺 reason/普通需求/开发已开始拒绝）。既有 686 测试保持全绿（`TOOL_COUNT` 更新为 31）。
- **已知边界/部分完成（诚实说明）**：`req_review_submit`/`req_finding` 的 rework 批次开启/同步与评审材料「返工增量」已实现，但仅在 `wave4-change-batch-policy.test.mjs` 中以纯函数/单元断言覆盖 `kindForStage`/`reworkRequirement`，未加完整 code_review 流程集成测试；措辞 CR 升级在 `changeAction(close)` 触发阻断，未提供自动改写 CR 为 scope 的迁移入口；`req_test_design(start_left_shift)` 的隔离 assignment/Host 工具层策略与 `open_design_assignment` 的左移路径已接线（复用既有隔离流程），新增测试覆盖 start_left_shift 门槛与资格，未新增左移隔离 assignment 全流程测试；`req_status` 的度量摘要每次读取事件文件派生（无持久缓存命中测试）；默认策略仍为 `strict`，未在本波切换默认 `balanced`。
