# 两阶段设计与实现一致性设计（DESIGN-IMPLEMENTATION-CONSISTENCY）

- 日期：2026-12-18
- 范围：第三轮评审 `third-review-todo.md` 的 **L 节（两阶段设计专项）** 与 **M 节（代码实现角色：设计—实现一致性）** 尚未落盘的条目。
- 固定 TODO 映射（编号以回复文档为准，本设计与回复文档一致）：**L1+L4+L9 → TODO 78；L2 → TODO 79；L3+L5+L7+L8+L10 → TODO 80；L6 → TODO 81；L11 → TODO 82；M1+M7 → TODO 83；M2+M3+M8 → TODO 84；M4 → TODO 85；M5 → TODO 86；M6 → TODO 87**。L12、M9、M10 为实施顺序与测试清单，写入本设计路线图，不单独设 TODO 项。
- 相关设计文档（本文只引用/衔接，不重复其内容）：
  - `docs/2026-12-18-role-flow-clarification-design.md`：J（角色与流程）、K（澄清，尤其 K11 ClarificationPacket）；
  - `docs/2026-12-18-nfr-test-evidence-design.md`：**Evidence v2**、统一证据选择器、H1/H2/H4/H5/H7/I1/I3/I4/I6/I7/I9；
  - `docs/2026-12-18-nfr-applicability-challenge-design.md`：H3 零适用 NFR；
  - `docs/2026-12-18-test-design-isolation-design.md`：I5/TDP/测试计划冻结/TC 身份（TODO 44～49）；
  - `docs/2026-12-18-plugin-optimization-design.md`：OPT-01 结构化交付件、OPT-02 错误码、OPT-05 状态锁/迁移、OPT-07 证据适配器、OPT-08 批次、OPT-09 缓存、OPT-12 安全；
  - `third-review-todo.md` 的 E1/E2/F4/I1～I10/J1/J6 等；本设计中与之冲突的旧行为只在"兼容/迁移"里说明，不重复其设计。
- 约束：本设计不改设计文档以外的现有实现；所有新增错误码使用 `ERR-<域>-NNN`，不占用 REQ/FP/TP/MOD/IF/FIELD/FRAME/UI/WB/DTC/TC/EV/ESC 等实体 ID 命名空间（F9）。

---

## 0. 决策摘要（TL;DR）

| TODO | 评审条目 | 建议优先级 | 核心决策（一句话） | 主要新增/改动模块 |
|---|---|---|---|---|
| 78 | L1+L4+L9 | P0/P1 | MOD/IF/WB/DTC、IF 错误模型、§12 兼容/迁移/配置全部字段级 schema；路径先校验后规范化、保留原始值、非法/占位显式报错；占位符与真实路径结构化区分 | `design-schema.ts`、`design-paths.ts`、`design-contracts.ts`、`design-registry.ts`、`ui-design.ts` |
| 79 | L2 | P1 | §13 开放问题改为结构化表，逐行关联 `Q-xxx`/`ESC-xxx`，未回答/未解决阻断；只有真实无开放问题才写"无" | `design-schema.ts`、`validation.ts`、模板 |
| 80 | L3+L5+L7+L8+L10 | P1/P2 | 统一 `DesignGraph`（带类型节点/边、requiredKinds/cardinality）；状态表解析为图并检查确定性与终态；DFX/可靠性改为"风险→影响→措施→验证"结构；WB 统一为"白盒测试"，工作包若需要另设 WP；注册表/追踪矩阵/覆盖矩阵/文件对账由图派生 | `design-graph.ts`、`state-graph.ts`、`design-schema.ts`、`design-registry.ts` |
| 81 | L6 | P1 | 现状/复用/影响分析必须给 `{path, symbol, kind: existing\|new}` 引用；插件读取代码仓做存在性校验，AST/启发式/降级分层记录；只写工具名不再通过 | `code-refs.ts`、`symbol-resolve.ts`、清单/简报 |
| 82 | L11 | P2 | 保留双评审；FP/TP/契约强覆盖，纯转发/声明式 MOD 允许"无独立 WB：原因"，但结构即可判定的高风险模块不得豁免；P1/P2 评审关注点分离 | 模板、检查项、`roles.js`、`design-schema.ts` |
| 83 | M1+M7 | P0 | Evidence 增加 `designRevision/designHash/packetVersion/testPlanHash/implementationInputId`；CR 开新实现轮次并关闭旧轮次；证据按设计版本失效；旧证据复用须显式登记依据与覆盖条目 | `design-revisions.ts`、`types.ts`、`dev.ts`、`ga.ts`、`gates.ts` |
| 84 | M2+M3+M8 | P1 | 文件对账升级为内容级对账（入口/导出/签名/错误分支/selector/契约端点）；dev-report 的变更文件/证据/架构事实由插件自动生成，作者只补映射与权衡；自动生成"设计条目×实现×证据"实现矩阵并作为三阶段共同事实源 | `implementation-reconcile.ts`、`dev-facts.ts`、`implementation-matrix.ts`、`reconcile.ts` |
| 85 | M4 | P1 | smoke 捕获 HTML，由插件重算应请求资源；逐 UI 元素断言协议 `SMOKE_UI_OK id=... selector=... visible=... action=... state=...`；关键状态/反例由设计映射驱动 | `smoke.ts`、`smoke-html.ts`、`ui-design.ts`、`gates.ts` |
| 86 | M5 | P1 | 每条证据记录命令执行前/后的代码指纹、HEAD、分支与工作区状态；执行期间源码/快照变化使证据不稳定，不得直接作为当前有效证据 | `dev.ts`、`evidence-integrity.ts`、`gates.ts` |
| 87 | M6 | P1 | 契约项执行输出标准结果 `contractId + producer/carrier/consumer 证据 + TC + codeFingerprint`；插件解析 JUnit/JSON/TAP 后逐契约项验证三端，不以 Markdown 行存在代替 | `contract-runtime.ts`、`types.ts`、`review-input.ts`、`gates.ts` |

贯穿原则（所有条目共用）：

1. **结构化事实源单向派生**：人读 Markdown 可手写，但只能有一个机读来源；同一事实不得既手写又被另一份状态覆盖（承接 F4：比较完整语义，不只比较 ID 集合）。
2. **由插件重算，不信自报**：路径存在性、符号/入口、资源集合、证据指纹、变更文件、测试结果映射、三端契约都由插件读取真实 git/文件/HTML/证据重算；脚本/作者自报只作线索。
3. **先校验后规范化，不静默丢弃**：任何非法/无法解析的路径、引用、字段、证据都产生结构化 error；不得 catch 后当成空集合（承接 E3）。
4. **图与模式单一来源**：DesignGraph 是追踪矩阵、注册表、覆盖矩阵、文件对账、实现矩阵的共同来源；路径解析器、符号解析器、证据选择器、TC 匹配器、oracle 锚点检查器全仓库各只有一份。
5. **legacy 兼容、新需求强制**：旧 state/旧交付件保持 legacy 行为（缺字段只 warning，旧 smoke 协议只 warning），新创建需求写 `designConsistencyMode: "enforced"`；不提供 AI 可自行降级的开关。
6. **不把门禁做成凑数**：只检查可判定、可反证、可由真实执行证明的内容；不按关键词数量判定，不靠文件存在性豁免。

---

## 1. 背景、现状与目标

### 1.1 现状定位（基于 2026-12-18 源码复核）

| 位置 | 当前行为 | 对应条目 |
|---|---|---|
| `src/validation.ts:1751-1838`（`validateP2`） | MOD 只校验 ID 格式与 FP 引用；`ifTable` 只校验"有表且有行"；WB 只校验 ID 与 MOD 引用；DTC 只校验 ID 与 TP 引用，`覆盖点/方法/预期/前置/步骤/预期` 未检查 | L1 |
| `src/validation.ts:1786-1811`、`src/design-registry.ts:504-512` | WB 建模为"模块+覆盖点+方法+预期"，而 `roles.js:189` 的 persona 把 WB 说成"工作包" | L8 |
| `src/constants.ts:778-780`（design-p2 §13 开放问题）与 `src/validation.ts:1722-1928` | 模板保留"开放问题"章节，`validateP2` 不读取该章节；写"待定"可绕过 `checkConstraintInheritance`（`:1181`） | L2 |
| `src/design-registry.ts:404-427,611-624` | 契约行 `refs: []`，只有 `finalizeRegistry` 做存在性检查（`:611-624`），没有引用 kind 检查；IF 的"模块"若不是 MOD，只要 ID 存在即通过；FIELD/FRAME/UI 没有进入父子边 | L3 |
| `src/ui-design.ts:200-212`、`src/design-registry.ts:139-141` | `extractPathTokens` 只识别 1～8 位扩展名，`Dockerfile`/`Makefile`/`.nvmrc`/目录被忽略；`addFile` 对 `..`/绝对路径直接 `return`，不产生 error | L4 |
| `src/validation.ts:1645-1680,1874-1903` | P1/P2 状态表只校验 current/event/next 非空与 P1→P2 的 current+event 出现；守卫/处理/副作用可为空，无初始/终态、可达性、确定性与迟到事件检查 | L5 |
| `src/validation.ts:1451-1508,1624-1643,1840-1859` | 现状/复用/影响分析靠文本包含 `codegraph/ast_search/grep/read` 与"调用方/影响面/兼容"关键词通过，不验证引用存在 | L6 |
| `src/validation.ts:1617-1621,1683-1694,1861-1871,1905-1909` | 可靠性、DFX 七个维度、详细流程"命中任意三个词"、NFR 指标全文出现即可；标题自带关键词即可过 | L7 |
| `src/constants.ts:774-785` 与 `validateP2` | §12「兼容/迁移/配置/可观测性」无校验；IF 只有错误码列，没有错误模型/可重试性/调用方行为/兼容策略 | L9 |
| `src/constants.ts:663-794`、`src/design-registry.ts` | 追踪矩阵是手写列表；REQ/FP/TP/MOD/IF/WB/DTC/FIELD/FRAME/UI 分散抽取；删除节点没有下游影响提示；P2 不记录上游哈希 | L10 |
| `src/types.ts:200-218`（`Evidence`）、`src/service/ga.ts:71-85`（`invalidateDownstream`）、`src/gates.ts:438-447,486-504` | Evidence 只有代码指纹，没有设计版本/测试计划哈希/实现轮次；CR 只删 artifact/review，不清 evidence 与 `developmentStartedAt` | M1 |
| `src/reconcile.ts:46-99`、`src/design-registry.ts:74-83` | 对账只检查文件存在/非空（目录非空），不检查导出符号、接口签名、UI 元素、状态/错误分支、字段接线 | M2 |
| `src/validation.ts:2126-2170`（`validateDevReport`）、`src/constants.ts:795-865` | 仅校验章节存在和至少一个 EV 编号；不读变更文件清单、不比对 changedFiles、不验证 EV 存在/指纹/kind，不校验架构事实；`§5. 代码指纹` 只要求标题 | M3 |
| `src/smoke.ts:70-145,215-270` | 只校验通用标记 `SMOKE_HTTP_OK`/`SMOKE_ASSET_OK`/`SMOKE_ASSETS_OK`/`SMOKE_BROWSER_OK`；资源完整性依赖脚本自报，无 UI-NNN/选择器/可见性/状态/关键操作逐项断言 | M4 |
| `src/service/dev.ts:92-156`（`runConfiguredCommands`） | 命令完成后才计算指纹，没有 before fingerprint/HEAD/状态记录；命令期间改源码会被掩盖 | M5 |
| `src/design-registry.ts:385-460`、`src/validation.ts:2813-2881`、`src/smoke.ts` | 契约"生产—传输—消费"只有 Markdown 矩阵（测试计划 §11），没有结构化执行结果绑定 | M6 |
| `src/service/dev.ts:161-274`（`startDevelopment`） | 只检查阶段/git/工作区/指令配置；不读 design-p1/design-p2/simple-design 版本，不写实现输入快照；`developmentStartedAt` 只防止重复启动 | M7 |

### 1.2 目标

1. 设计阶段在进入开发前就"可实施、可验证、可对账"：P2 的每个 MOD/IF/WB/DTC/契约行/状态迁移有机器可判定的必备内容、错误模型与兼容/迁移/配置说明；开放问题不再有旁路。
2. 设计交付物用同一张 **DesignGraph** 表达，追踪/覆盖/对账/实现矩阵全部从图派生；P2 只引用 P1 节点并补实现细节，不复制重写上游定义。
3. 设计声明必须有真实代码依据：现状/复用引用由插件对代码仓验证，AST/启发式/文件入口分级并显式记录降级。
4. 开发与测试阶段的"对账"从文件存在升级为**设计条目级**：内容级对账、自动开发事实、实现矩阵、逐 UI 元素 smoke、契约三端运行时证明、命令前后代码稳定性。
5. 证据与交付绑定到**设计版本 + 实现轮次**：CR 改设计后旧证据不能自然复用，新实现轮次有独立输入快照。
6. 不改变既有阶段/角色骨架，保留双评审与现有门禁方向；全部新规则以 `enforced/legacy` 双轨迁移，不与 J/K/H/I 的既定方案重复造第二套模型。

### 1.3 非目标

- 不做代码生成、不要求所有语言都有 AST 解析器、不引入重量级编译依赖；不能 AST 时按本设计降级并加强运行/评审证据。
- 不重新设计 J/K 的确认链、ClarificationPacket、问题版本、材料 digest、人工裁决；只消费其字段（K11 `packetVersion`、K2 `disposition`、J6 材料 digest、J1 `required/naAllowed`）。这些前置项未落地时，本设计按"接口预留 + 无则降级"处理，不重复实现。
- 不重写 OPT-01 的结构化交付件/渲染、OPT-02 错误码注册表、OPT-07 证据适配器、OPT-08 批次、OPT-09 缓存；只在其上扩展字段/调用点并复用。
- 不修改测试计划冻结模型（TODO 44～49）、NFR-ID/零适用模型（H2/H3）、统一阶段证据矩阵（I3）；本设计只是这些模型的输入/消费者。
- 不引入新的评审阶段或强制增加评审人轮次；L11 明确保留现有双评审组合和轮次。
- 不改变 `docs/REQ-*/` 的归档/交付物策略（E5/第 36 项另有设计）。

### 1.4 设计原则

- **可判定优先**：校验器只对结构化字段做断言；自由文本只用于说明/理由，理由也有最小长度/非占位规则。
- **失败封闭**：解析失败、注册表错误、设计版本缺失、证据绑定不清都阻断（enforced），不得退化为"空清单/跳过检查"。
- **单一事实源**：
  - 设计：DesignGraph 由 Markdown 表格（或 OPT-01 payload）生成，注册表、覆盖矩阵、文件对账、实现矩阵都由它派生；
  - 路径：`design-paths.ts` 是唯一解析器，`ui-design.ts`/registry/reconcile/review-scope 共用；
  - 符号：`symbol-resolve.ts` 是唯一解析器，设计引用校验、实现矩阵、dev-report 架构事实共用；
  - 证据：Evidence v2 + 统一证据选择器是唯一有效性判定，本设计只追加 `designRevision/implementationInputId/designIntegrity` 等绑定字段；
  - 测试身份：TC-ID 精确匹配、TDP、冻结计划哈希沿用 TODO 44～49 与 I6，不新建第二套。
- **不占实体 ID 命名空间**：所有新增错误码 `ERR-DES-*`、`ERR-IMPL-*`、`ERR-EVID-04x/05x`、`ERR-SMOKE-01x`；图中非实体节点用 `state:`/`transition:`/`err:`/`risk:`/`resp:`/`cfg:` 前缀，不作为 acceptedItems 的实体条目。

---

## 2. 总体方案与模块划分

### 2.1 模块图（新增用 ★，改动用 ◆）

```
                ┌──────────────────────────── 设计侧 ────────────────────────────┐
clarification / design-p1 / design-p2 / simple-design
        │
        ├─★ design-paths.ts      路径解析/校验（file/dir/无扩展名/点文件/占位）
        ├─★ design-schema.ts     实体字段 schema、占位符、可观察断言复用
        ├─★ design-contracts.ts  IF 错误模型、兼容/迁移/配置表、契约端点
        ├─★ state-graph.ts       状态表→状态图分析（确定性/可达/终态/迟到事件）
        ├─★ design-graph.ts      统一 DesignGraph（节点/边/规则/派生/差异）
        ├─◆ design-registry.ts   buildDesignRegistry 改为 DesignGraph 的适配器（保留导出形状）
        ├─◆ ui-design.ts         文件解析改用 design-paths；UI 映射增加关键操作/反例/字段边
        ├─★ code-refs.ts         现状/复用结构化引用与校验（★ symbol-resolve.ts）
        ├─◆ validation.ts        validateP1/validateP2/validateSimpleDesign 只做编排，调用上述模块
        └─★ design-revisions.ts  设计版本哈希/记录、实现输入快照、证据复用记录
        │
                ┌──────────────────────────── 实现/验证侧 ────────────────────────────┐
dev-report / 代码目录 / 命令证据
        ├─★ implementation-reconcile.ts  内容级对账（MOD/IF/UI/FIELD/FRAME/错误分支）
        ├─★ implementation-matrix.ts     设计条目×必须实现内容×实际×证据×状态（M7/M8）
        ├─★ dev-facts.ts                 变更文件/证据/架构事实自动生成与报告编译
        ├─★ smoke-html.ts                HTML/CSS 资源解析与重算（纯函数）
        ├─◆ smoke.ts                     smoke 协议扩展：捕获 HTML、逐 UI、重算资源
        ├─★ evidence-integrity.ts        命令前/后指纹、HEAD、工作区变化分类
        ├─★ contract-runtime.ts          契约结果行解析、三端绑定、TC 映射
        └─◆ dev.ts / gates.ts / ga.ts / review-input.ts / review.ts
```

新增模块职责与规模约束（单文件目标 ≤300 行、单函数 ≤60 行；超过须说明或再拆）：

| 新模块 | 单一职责 | 主要导出（接口草案） | 依赖方向 |
|---|---|---|---|
| `src/design-paths.ts` | 解析/校验设计声明的文件与目录路径，保留原始值 | `parsePathCell`、`validateDeclaredPath`、`DesignFileEntry` 扩展类型 | 仅 util |
| `src/design-schema.ts` | 设计实体字段 schema 与通用字段检查（必填、占位、枚举、ID 引用、可观察断言） | `ROW_SCHEMAS`、`checkRowFields`、`parseRefs`、`isPlaceholderCell`、`hasObservableAnchor` | util / design-paths |
| `src/design-contracts.ts` | IF 错误模型、兼容/迁移/配置/可观测性表、契约三端端点 | `IF_ERROR_TYPES`、`parseIfErrorModel`、`checkCompatSection`、`parseContractEndpoints` | design-schema / design-paths |
| `src/state-graph.ts` | 状态转移表→图分析 | `analyzeStateGraph`、`StateGraphResult` | design-schema |
| `src/design-graph.ts` | 节点/边、边规则、派生（追踪/覆盖/文件/注册表）、图差异 | `buildDesignGraph`、`designRegistryFromGraph`、`EDGE_RULES`、`diffDesignGraphs`、`deriveTraceability` | design-paths/schema/contracts/state-graph/ui-design |
| `src/code-refs.ts` | 现状/复用引用解析、存在性/关系校验、降级记录 | `parseCodeRefTables`、`verifyCodeRefs`、`CodeRef`、`CodeRefBlock` | design-paths、symbol-resolve |
| `src/symbol-resolve.ts` | 符号/入口解析器（TS AST 可选、文本启发式、文件级） | `resolveSymbol`、`listExports`、`parserAvailability` | 仅 fs/可选 typescript |
| `src/design-revisions.ts` | 设计版本哈希、`DesignRevision`、`ImplementationInput`、复用记录 | `computeDesignHash`、`recordDesignRevision`、`currentDesignRevision`、`implementationInputBlockers` | types/store 读取 |
| `src/implementation-reconcile.ts` | 设计条目内容级对账 | `reconcileDesignContent`、`ContentReconcileItem` | design-graph、code-refs、symbol-resolve |
| `src/implementation-matrix.ts` | 生成/校验实现矩阵（静态/运行时状态） | `buildImplementationMatrix`、`implementationMatrixBlockers` | reconcile、design-revisions、test-tc-map |
| `src/dev-facts.ts` | 从 git/state/文件生成开发事实，编译/校验 dev-report | `computeDevFacts`、`compileDevReport`、`validateDevReportFacts` | git、design-graph、code-refs |
| `src/smoke-html.ts` | 从捕获 HTML/CSS 重算资源集合、校验 hash 与资产清单 | `extractHtmlAssets`、`recomputeSmokeAssets` | 仅纯函数 |
| `src/evidence-integrity.ts` | 命令前后指纹/HEAD/状态与变化分类 | `captureRunState`、`classifyWorkspaceMutation`、`evidenceRunIntegrityBlocker` | git |
| `src/contract-runtime.ts` | 契约结果行解析、三端/TC/指纹校验 | `parseContractResults`、`contractRuntimeBlockers` | design-graph、evidence 选择器、test-tc-map |
| `src/issue-codes.ts` | 本设计错误码常量（OPT-02 落地后改为注册表引用；不复制字符串） | `DES_CODES`、`IMPL_CODES`、`EVID_CODES`、`SMOKE_CODES` | 无 |

改动模块（只列与本文相关的关键点）：

- `src/design-registry.ts`：保留 `buildDesignRegistry(input): DesignRegistry` 签名与现有导出（`extractDesignIds`/`isValidDesignId`/`designKindOfId`/`entriesOfKinds`/`CONTRACT_ENTRY_KINDS` 等），内部改为 `designRegistryFromGraph(buildDesignGraph(input))`；`DesignRegistry` 新增 `invalidFiles`、`graphDigest`、`inputHashes`（后两者可选，legacy 兼容）。
- `src/ui-design.ts`：`extractPathTokens` 委托 `parsePathCell`（返回合法 file/dir 的归一化路径，保持旧调用签名；新增 `extractPathEntries` 供 registry 使用）；`uiMappingRows` 增加 `selector`、`fields` 解析为设计 ID、`actions`/`counterexamples` 结构化列（L4/M4）；`uiDeliveryFileRows` 保留原结构。
- `src/validation.ts`：`validateP1`/`validateP2`/`validateSimpleDesign` 保留签名，移除关键词循环与旧字段片段，改为调用新模块并把结果并入 `errors/warnings`；新增可选 `options` 或由 `state` 判断 `designConsistencyMode`；`validateDevReport(markdown, state?)` 增加 state 参数（旧调用无 state 时保持 legacy 检查）；`validateArtifact` 把 state 传入。
- `src/reconcile.ts`：文件存在性检查保留并处理 `kind`（file/dir）；新增 `designContentReconcileBlockers` 委托 `implementation-reconcile.ts`；对 registry.errors/invalidFiles 不再静默（与 TODO 34/E3 同口径）。
- `src/smoke.ts`：保留既有 `analyzeSmokeLog`/`smokeEvidenceBlockers` 导出与旧协议解析；新增捕获 HTML 与逐 UI 检查（`analyzeSmokeLog` 可接受 options 分析扩展区，旧测试仍通过）；`smokeEvidenceBlockers` 在 enforced 下调用新检查。
- `src/service/dev.ts`：`runConfiguredCommands` 记录 before/after 运行状态与实现/设计绑定；`verify` 调用证据完整性/设计绑定判定；`startDevelopment` 写 `implementationInput`。
- `src/service/ga.ts`：`invalidateDownstream` 增补设计版本/实现轮次/证据复用失效处理（不物理删 evidence 历史）。
- `src/service/review.ts`：`ReviewSubmission` 支持 `implementationDeviations`（M8）；`reviewSubmit` 记录设计版本/实现输入摘要；P1/P2 评审清单变化。
- `src/service/review-input.ts`：P1/P2 材料追加 DesignGraph 摘要/代码引用校验结果/开放问题表/状态图摘要；code_review 追加实现矩阵与偏差清单；材料 digest 由 J6 统一重算（不另建第二套 digest）。
- `src/types.ts`：追加本设计结构（`DesignRevision`、`ImplementationInput`、`EvidenceReuseRecord`、`DesignDeviation`、`Evidence` 扩展字段 `designRevision/designHash/packetVersion/testPlanHash/implementationInputId/beforeFingerprint/afterFingerprint/beforeHead/afterHead/workspaceMutation/stable/smoke/contractResults` 等，全部可选；`RequirementState` 追加可选字段）。
- `src/constants.ts`：P1/P2/simple 模板列与章节、CHECKLISTS 新项、STAGE_BRIEFS；`roles.js`：designer-p1/designer-p2/reviewer 文案；`index.js`：工具描述/status/提示；`README.md`/`docs/SPEC.md` 同步（文档更新）。

### 2.2 端到端数据流

```
[clarification + design-p1/p2] ──parse──▶ DesignGraph
   │                                            │
   ├─字段/路径/错误模型/状态图/代码引用校验 ◀────┤
   ├─P1/P2 评审（按阶段关注点）                 ├─▶ DesignRevision(DR-001, designHash, 上游哈希)
   │                                            │
   ├─设计冻结/评审通过 ──▶ req_dev_start ──▶ ImplementationInput(II-001{packetVersion,designRevision,baseCommit,branch})
   │                                            │
   ├─命令执行 ──▶ Evidence{designRevision, designHash, testPlanHash, implementationInputId,
   │                     before/afterFingerprint, before/afterHead, smoke?, contractResults?}
   │                                            │
   ├─reconcileDesignContent + buildImplementationMatrix（MOD/IF/UI/FIELD/FRAME/STATE/ERROR）
   │      ├─ dev-report 自动事实（git changed files/evidence/architecture）
   │      ├─ code_review 材料（矩阵 + 偏差/无代码变更申请 + 设计条目 diff 导航）
   │      └─ testing 复核（TC/EV、契约运行时三端、UI smoke 逐元素、矩阵全部 complete）
   │
   └─ CR open ──▶ 旧 ImplementationInput 关闭；新设计版本；旧证据仅经显式 reuse 记录可用
```

---

## 3. 统一基础模型（先定义一次，各条目复用）

### 3.1 DesignGraph（L3/L5/L10 共用）

#### 3.1.1 节点与边类型

```ts
// src/design-graph.ts
export type DesignNodeKind =
  | DesignEntryKind                    // REQ/FP/TP/MOD/IF/WB/DTC/FIELD/FRAME/UI（沿用 design-registry.ts:29-39）
  | "STATE" | "TRANSITION" | "RISK" | "NFR" | "DESIGN_RESPONSE"
  | "CONFIG" | "ERRBRANCH" | "FRAME_GROUP";

export interface DesignNode {
  id: string;                // 实体节点沿用 KIND-NNN；非实体节点见下方 ID 规则
  kind: DesignNodeKind;
  source: DesignSource;      // clarification | design-p1 | design-p2 | simple-design
  section: string;
  sourceVersion: "p1" | "p2" | "simple" | "clarification";
  title?: string;
  attrs: Record<string, string>;   // schema 归一化后的机器字段（不含自由说明全文）
  contentHash: string;             // sha256(kind + 规范 attrs + 关键语义字段)，不算纯展示字段
}

export interface DesignEdge {
  kind:
    | "FP_REQ" | "TP_FP" | "MOD_FP" | "IF_MOD" | "FIELD_IF" | "FRAME_PARENT"
    | "UI_FIELD_FRAME" | "WB_MOD" | "DTC_TP" | "ERR_IF" | "ERR_NEGATIVE"
    | "STATE_TRANSITION" | "RISK_RESPONSE" | "NFR_RESPONSE" | "RESPONSE_IMPL"
    | "UI_ACTION";
  from: string;
  to: string;
  attrs?: Record<string, string>;
  requiredBy: string;        // 规则 ID，如 "EDGE.IF_MOD.exactly1"
}

export interface DesignGraph {
  schemaVersion: 1;
  mode: ExecutionMode;
  nodes: DesignNode[];
  edges: DesignEdge[];
  files: DesignFileEntry[];       // 合法文件/目录（含 rawPath/kind）
  invalidFiles: DesignFileIssue[];
  errors: Issue[];                // Issue = { code: string; message: string; severity: "error"|"warning"; nodeId?: string; section?: string }
  warnings: Issue[];
  counts: Record<DesignNodeKind, number>;
  inputHashes: { clarification?: string; p1?: string; p2?: string; simple?: string };
  digest: string;                 // sha256(canonical(nodes ids+kind+contentHash, edges, files(kind+path), inputHashes))
}
```

非实体节点 ID（只用于图内部/派生，不作为设计实体条目，不接受 `acceptedItems` 直接引用）：

| 节点 | ID 规则 | 来源 |
|---|---|---|
| `STATE` | `state:<名称>` | P1/P2 状态表的 当前状态/下一状态/终态声明 |
| `TRANSITION` | `transition:<当前状态>#<事件>#<守卫摘要>`（重复时追加 `#2`） | P1/P2 状态转移行 |
| `RISK` | `risk:<序号3位>` | P1 风险/可靠性/DFX 表行 |
| `NFR` | 优先 `NFR-NNN`（H2）；未引入 H2 时为 `nfr:<类别>/<指标规范化>` 并 warning | 澄清件（P1 输入）；零适用时可为空（H3） |
| `DESIGN_RESPONSE` | `resp:<NFR-ID 或 risk:RISK-NNN>` | P1/P2 NFR/DFX 响应行 |
| `CONFIG` | `cfg:<配置键>` | §12 配置表或配置项表 |
| `ERRBRANCH` | `err:<IF-ID>/<错误码>` | IF 错误模型（L9） |
| `FRAME_GROUP` | `FG-NNN`（可选；仅在声明帧组时） | 契约表"类型=帧组"或帧表 |
| 其余实体 | `REQ/FP/TP/MOD/IF/FIELD/FRAME/UI/WB/DTC-NNN` | 沿用现有格式与 3 位数字 |

#### 3.1.2 边规则表（`EDGE_RULES`，L3/L10）

每条规则机器检查：父引用必填（`required`）、引用 kind 在 `fromKinds/toKinds` 内、数量满足 `cardinality`；违例分别产生 `ERR-DES-020`（类型错误）/`ERR-DES-021`（缺失父引用/孤儿）/`ERR-DES-022`（引用环，仅对父子关系图）。

| 规则 ID | from → to | 数量（对 from / 对 to） | 说明 |
|---|---|---|---|
| `EDGE.FP_REQ` | FP → REQ | 每个 FP ≥1；每个 REQ 被 ≥1 FP 引用 | 沿用现有覆盖，改为图边 |
| `EDGE.TP_FP` | TP → FP | 每个 TP ≥1；每个 FP 被 ≥1 TP 引用 | 同上 |
| `EDGE.MOD_FP` | MOD → FP | 每个 MOD ≥1；每个 FP 被 ≥1 MOD 引用 | 同上 |
| `EDGE.IF_MOD` | IF → MOD | 每个 IF **恰好 1** 个父 MOD | IF"模块"引用必须是 MOD；不能是 FP/其他 |
| `EDGE.FIELD_IF` | FIELD → IF | 每个 FIELD **恰好 1** 个父接口 | 契约表"所属接口/帧/界面"必须是已声明 IF |
| `EDGE.FRAME_PARENT` | FRAME → IF 或 FRAME_GROUP | 每个 FRAME **恰好 1** 个父 | 父可 IF 或已声明 `FG-NNN`；父为 FG 时 FG 必须已声明 |
| `EDGE.UI_FIELD_FRAME` | UI → FIELD/FRAME | 每个 UI ≥1（静态 UI 见下） | UI 映射"接口字段/帧字段"必须解析为 FIELD/FRAME ID；写"无"必须改为 `静态：<具体理由>`，由独立检查项核对 |
| `EDGE.WB_MOD` | WB → MOD | 每个 WB ≥1；每个 MOD 通常被 ≥1 WB 覆盖 | L11 豁免：MOD 行 `白盒测试策略=无独立 WB：<理由>`，且结构判定为低风险模块（见 §4.5） |
| `EDGE.DTC_TP` | DTC → TP | 每个 DTC ≥1；每个 TP 被 ≥1 DTC 覆盖 | 强制，不豁免（契约/TP 必须覆盖） |
| `EDGE.ERR_IF` | ERRBRANCH → IF | 每个错误分支恰好 1 个 IF；IF 的 `错误码`/`错误模型` 与分支一一对应 | L9 |
| `EDGE.ERR_NEGATIVE` | ERRBRANCH → WB 或 DTC | 每个错误分支 ≥1 个负向用例引用 | 引用的 WB/DTC 必须存在且属于同一模块/TP 链；`ERR-DES-025` |
| `EDGE.STATE_TRANSITION` | TRANSITION → STATE（from/to/next） | from/to/next 必须是已声明 STATE | 状态图规则见 §3.4 |
| `EDGE.RISK_RESPONSE` | RISK → DESIGN_RESPONSE | 适用风险 ≥1 响应；不适用风险不建边但必须写理由 | L7 |
| `EDGE.NFR_RESPONSE` | NFR → DESIGN_RESPONSE | 每个适用 NFR ≥1 响应（H3 零适用合法） | L7/H2/H3 |
| `EDGE.RESPONSE_IMPL` | DESIGN_RESPONSE → MOD/IF/STATE/CONFIG | 响应 ≥1 个作用位置；待 H2 落地后按 NFR-ID 精确绑定 | L7 |
| `EDGE.RISK_VERIFY` | DESIGN_RESPONSE → WB/DTC/TC/measurement（经 P2 表/测试计划边） | 适用风险/NFR 必须写验证方式，P2 给出实现位置，测试计划映射到 TC/测量 | 与 TODO 45 TDP 衔接 |

父引用环检查：对 `EDGE.IF_MOD`、`EDGE.FIELD_IF`、`EDGE.FRAME_PARENT`、`EDGE.UI_FIELD_FRAME`、`EDGE.WB_MOD`、`EDGE.DTC_TP`、`EDGE.TP_FP`、`EDGE.MOD_FP`、`EDGE.FP_REQ` 组成的关系做 DAG 校验；出现环即 `ERR-DES-022`（状态图允许环，另行分析可达性/终止性，不在本检查内）。

契约端点（L3/L9/M6 共用）：契约节点 = `CONTRACT_ENTRY_KINDS = ["IF","FIELD","FRAME","UI"]`（沿用 `design-registry.ts:57`）。端点解析规则：

- `FIELD`/`FRAME` 行必须填 `生产端`、`传输/承载`、`消费端` 三列，均不得为空/占位/`无`；允许的引用：
  - `生产端`：`MOD-xxx`（或 `MOD-xxx#symbol`）或已声明交付文件相对路径；
  - `传输/承载`：`IF-xxx`/`FRAME-xxx`/`FRAME_GROUP` 或文字载体（如 `HTTP 响应字段`）但必须是具体字段/帧名；
  - `消费端`：`MOD-xxx`/`UI-xxx`/已声明消费文件路径。
  - 端点里的设计 ID 必须是已声明节点；若引用文件必须属于设计文件清单或已声明（`ERR-DES-023/024`）。
- `IF` 行新增 `调用方式/承载`（如 `function-call`、`HTTP`、`事件`）与 `调用方/消费端` 列；`生产端` 由图边 `IF→MOD` + `签名` 派生（MOD 的 `入口/导出` 或模块文件）。公开 IF 三端必须完整。
- `UI` 的链路由 `UI→FIELD/FRAME` + 被引用 FIELD/FRAME 的三端构成（消费者是 UI 元素）；UI 本身新增 `关键操作`/`反例` 用于 M4 运行时证明。静态 UI（`静态：<理由>`）不要求字段链，但必须有 `文件/选择器/状态`，且必须通过 smoke 的可见性/交互证明，不能只靠文件存在。

#### 3.1.3 统一派生接口（兼容现有 Markdown 与 design-registry）

```ts
// src/design-graph.ts（唯一实现；design-registry.ts 只做形状适配）
export function buildDesignGraph(input: {
  mode: ExecutionMode;
  clarificationMarkdown?: string;
  p1Markdown?: string;
  p2Markdown?: string;
  simpleDesignMarkdown?: string;
  structured?: { clarification?: unknown; p1?: unknown; p2?: unknown; simpleDesign?: unknown }; // OPT-01 payload（可选）
  legacy?: boolean;           // legacy 模式降低新增字段检查为 warning
}): DesignGraph;

export function designRegistryFromGraph(graph: DesignGraph): DesignRegistry; // 保留 entries/files/errors/counts 形状
export function deriveTraceability(graph: DesignGraph): Array<{ from: string; to: string[]; rule: string }>;
export function deriveTestCoverage(graph: DesignGraph, plan: TestPlanLike): CoverageRow[]; // 替代 test-plan 中手抄矩阵的派生输入
export function deriveFileReconciliation(graph: DesignGraph): DesignFileEntry[];
export function diffDesignGraphs(prev: DesignGraph | null, next: DesignGraph): {
  added: string[]; removed: string[]; changed: string[];
  removedDownstream: Array<{ nodeId: string; referrers: string[]; sourceArtifact: string; note: string }>;
};
```

- `DesignFileEntry` 扩展（L4）：

```ts
export interface DesignFileEntry {
  rawPath: string;                 // 原始声明文本（未清洗）
  path: string;                    // 合法时为规范化相对路径；非法时保留 rawPath（不产生"另一个安全路径"）
  kind: "file" | "dir";
  valid: boolean;                  // false 时同时进入 registry.invalidFiles 与 errors
  source: DesignSource;
  section: string;
  refs: string[];                  // 声明它的设计条目 ID（MOD/UI/FIELD/…）
  declaredBy?: string;
  reason?: string;                 // invalid 时的 code/message
}
```

- 兼容：Markdown 仍是主输入（legacy 与未启用 OPT-01 的项目）；OPT-01 已落地时 payload 为唯一机读源，Markdown 由 payload 单向渲染；两者同时存在时必须**全语义深比较**（F4），不是 ID 集合比较，不一致报 `ERR-DES-050`。`buildDesignRegistry` 对旧调用方保持相同返回值（`files` 仍是 `{path, source, section, refs}` 列表，只是多了 `rawPath/kind/valid` 字段；`counts` 包含全部实体 kind 的计数）。
- P1/P2 责任：P1 创建 REQ/FP/TP/STATE/TRANSITION/RISK/NFR/RESPONSE；P2 只引用这些节点并添加 MOD/IF/FIELD/FRAME/UI/WB/DTC/ERRBRANCH/CONFIG/响应实现细节，不得在 P2 重新声明 P1 的 REQ/FP/TP（重复 ID 仍由 `addEntry` 报错）。P2 状态表必须覆盖 P1 的每个 `(current,event)`，语义一致性规则见 §3.4。
- 删除节点影响：`req_artifact` 提交设计件或 CR 关闭时，用 `diffDesignGraphs(previousActiveGraph, nextGraph)` 计算 `removedDownstream`（旧图中被删除节点及其引用者、来源章节），在工具返回和评审材料显示；若 P2/P1 仍引用已删节点，由注册表/边校验阻断；历史 artifact/review 的父版本链由 J4 的 superseded 机制记录，本设计不重复。
- 上游哈希：`DesignGraph.inputHashes` 记录当前 content hash；`DesignRevision`（§3.8）记录 P2 提交时的 clarification/P1 hash；`designInputBlockers(state)` 检查 P2 引用的上游哈希是否仍等于当前上游产物（被改而未重提 → `ERR-DES-052`），并在 P1/P2 评审材料、`req_status` 显示。
- **迁移成本控制**：新字段只在 `enforced` 下强制；`buildDesignGraph({legacy:true})` 不报缺列，只在有非法路径/非法引用时按 `ERR-DES-006/020` 等硬错误处理（安全不变量）；旧需求通过 `designConsistencyMode` 保持 legacy；首次 CR 重写全部设计件或执行 `req_doctor --migrate-design` 后升级为 enforced。见 §5.3。

### 3.2 字段级 Schema（L1，通用字段规则）

`src/design-schema.ts` 集中声明每类行的字段规范；`validateP1/P2/simple` 只做表格定位与调用。字段检查分四层：

1. **存在/必填**：列存在、单元格非空；
2. **占位/空泛**：`待定`、`TBD`、`todo`、`示例`、`…`、`—`、`-`、`n/a`、模板原句（`模块职责`、`函数签名`、`入参`、`出参`、`错误码`、`前置条件`、`测试步骤`、`预期结果`、`测试方法` 等）、以及纯重复表头文字；
3. **引用 kind/数量**：引用 ID 必须存在（沿用 `addEntry` 的非法/重复/不存在检查），并由 DesignGraph 检查类型与数量；
4. **可判定内容**：预期/反证/断言必须包含可观察锚点（数值、字面量、路径、路由、选择器、状态字面量、异常/错误码/退出码、DOM 可见性等）并含可观察谓词；复用的锚点词表来自 TODO 45 的 `oracle-validate.ts`（若未落地，先在 `design-schema.ts` 导出最小公共函数，TODO 45 落地时改为引用同一实现，**不并存两套占位词表**）。纯函数/策略查询类的 IF 允许 `无错误分支（理由）`，但理由必须可核查。

字段规范表（`enforced` 必填；括号为 legacy 行为）：

| 实体/表 | 必填字段与规则 | 主要错误码 |
|---|---|---|
| MOD | `ID`（MOD-NNN）、`路径`（≥1 个合法文件或显式目录，见 §3.3）、`职责`（非占位、≥4 字且不是表头）、`对应FP`（≥1 个 FP，存在）；有 IF/契约/状态的实现类 MOD 还必须 `入口/导出` 或 `无独立入口：<理由>`（M2）。可选 `白盒测试策略`（`独立 WB` 或 `无独立 WB：<理由>`，L11） | `ERR-DES-001/005/006/007/060` |
| IF | `ID`、`模块`（恰好 1 个 MOD）、`可见性`（公开/内部）、`签名`（函数名+参数括号+返回/路由；可解析）、`入参`（非占位）、`出参`（非占位）、`错误码`（公开 IF 必填；可写 `无` 仅当 `错误模型` 写 `无错误分支：<理由>`）、`错误模型`（结构化，见 §3.7）、`兼容策略`（`兼容`/`破坏性变更`+具体策略）、`调用方式/承载`、`调用方/消费端`。公开 IF 至少描述正常返回、错误类型与触发条件、可重试性、调用方行为、兼容策略 | `ERR-DES-002/005/024/025/026` |
| WB | `ID`、`模块`（≥1 MOD）、`覆盖点`（非占位，指出分支/条件/边界/异常/错误分支之一或具体符号）、`方法`（非占位）、`预期`（可观察）、`反证条件`（可观察且能区分正确/错误实现；不得写"同上"） | `ERR-DES-003/005` |
| DTC | `ID`、`对应TP`（≥1 TP）、`前置`（非空；允许"无"）、`步骤`（非占位）、`预期`（可观察）、`反证条件`（可观察） | `ERR-DES-004/005` |
| 状态表 | P1 需声明 `初始状态：<名>`、`终态：<名, …>`、`异常/超时/重复事件：<事件, …>` 或 `无`；行字段见 §3.4；P2 列 `当前状态/事件/守卫/处理/下一状态/副作用/错误/所属模块/非确定说明`，`所属模块` 为 MOD 引用（用于 L11 风险判定） | `ERR-DES-030..035` |
| 风险/DFX | P1 风险表 `风险/故障 | 影响 | 设计措施 | 验证方式 | 适用性`；DFX 七维度表 `维度 | 适用性（适用/不适用+理由） | 设计措施 | 关联 NFR/风险`；P2 NFR/DFX 实现表按 NFR-ID 绑定实现位置与测量方式 | `ERR-DES-040/041` |
| 详细流程 | 主流程表 `步骤 | 输入 | 动作/处理 | 结果 | 副作用/错误` ≥1 行；异常或边界流程表同结构 ≥1 行（至少一个场景） | `ERR-DES-042` |
| 现状/复用 | 结构化引用表 + 工具/降级表（§3.6）；至少一条 existing/new 引用，或明确 `无现有实现` 理由 | `ERR-DES-043..047` |
| 开放问题 | §13 表 `编号 | 问题 | 关联（Q-xxx/ESC-xxx） | 状态（已解决/未解决） | 处置/结论`；无则必须写精确 `无`（L2） | `ERR-DES-010..012` |
| 兼容/迁移/配置 | §12 表 `类别 | 适用性 | 设计内容 | 触发/生效边界 | 回滚/默认值 | 验证`；兼容性始终必填；迁移/配置按适用性规则（L9） | `ERR-DES-026` |

字段解析辅助：`tableCell`/`normalizeTitle`/`parseFirstTable` 沿用 `src/util.ts`；字段读取只使用 `design-schema.ts` 的规范化列名（兼容别名如 `文件/路径`），不在 `validation.ts` 里散落列名字符串。模板行/占位行整体识别沿用既有 placeholder 检查方式，但每个字段的错误都带节点 ID 与错误码，输出到 `Issue.message`（保留可读中文，不改变既有错误文案风格）。

### 3.3 路径模型（L4）

```ts
// src/design-paths.ts
export type PathKind = "file" | "dir";
export interface ParsedPath {
  raw: string;                 // 原始（去空白、去包裹反引号前的原样）
  normalized?: string;         // 仅合法时存在：'/' 分隔、去 './' 前缀；不修改"目录语义"
  kind: PathKind;
  form: "explicit-dir" | "file" | "inferred-dir" | "placeholder";
  error?: { code: string; message: string };
}
export function parsePathCell(cell: string): ParsedPath[];
export function validateDeclaredPath(raw: string, kind: PathKind): { ok: true; normalized: string } | { ok: false; code: string; message: string };
```

解析规则（确定、可按行测试）：

1. 单元格按 `、`、`，`、`,`、`;`、`；` 与空白切分；反引号包裹的整段视为一个普通 token（支持带空格路径）。冒号前缀 `file:`/`dir:` 为显式类型；无前缀时，尾部 `/` 或 `\` 判为目录，否则为文件。`dir:` 与尾部 `/` 同时存在时按目录处理，`file:` 与尾斜线冲突报 `ERR-DES-007`。
2. 占位符（`...`、`*`、`<...>`、`{...}`、`…`，以及模板词 `src/...`、`path`、`待定`、`TBD`）→ `form:"placeholder"`：**不进入 `registry.files`**，在 enforced 下产生 error（模板残留/交付清单必须写真实路径）；legacy 下 warning。绝不再把占位符静默跳过。
3. 先校验原始 token，再规范化：
   - 反斜杠先按路径分隔语义检查 `..` 段，再规范化为 `/`；
   - 拒绝绝对路径（`/`、`\`、盘符 `C:`、URN/URL `http(s)://`、`node:`、`file:` 以外的 scheme）；
   - 拒绝任何 `..` 段（含 `a/../b`）、空段、NUL/控制字符、尾部点/空白；
   - 允许：任意长度扩展名（不再限制 1～8）、无扩展名文件（`Dockerfile`、`Makefile`、`LICENSE`）、点文件（`.nvmrc`、`.env.example`）、以 `.` 开头的目录名、显式目录；禁止把非法路径清洗成另一个安全路径（例如 `a/../b` 不得变成 `b`）。
   - 合法后规范化：`\`→`/`、去前导 `./`；保留原始 `raw` 用于错误文本与审计。
4. `DesignFileEntry` 保留 `rawPath` + `path` + `kind`；非法时 `valid=false`，并同时写入 `registry.invalidFiles` 与 `registry.errors`（`ERR-DES-006/007`）。`reconciliationBlockers` 对 `registry.invalidFiles` 与 `valid=false` 条目一律阻断（fail-closed），不依赖设计阶段校验是否被绕过。
5. 目录声明：`fileState` 对 `kind:"dir"` 检查目录存在且至少有一个非空文件（或由该目录下文件清单校验）；`kind:"file"` 保持存在且 size>0。`review-scope.designDeclaredFiles` 只取 `valid=true` 的 `path`（合法目录按目录路径归一化后用于前缀匹配），不再从原始文本正则二次猜测。
6. 旧 `extractPathTokens` 保留为适配器：返回 `parsePathCell(cell).filter(合法).map(normalized)`，旧调用方行为兼容但不再丢失错误（由 registry 记错）。UI 映射表 `文件`、交付文件清单、MOD `路径` 全部走同一解析器。

### 3.4 状态图模型（L5）

```ts
// src/state-graph.ts
export interface StateTransitionRow {
  current: string; event: string; guard: string; next: string;
  action?: string; processing?: string; sideEffects?: string;
  module?: string;          // P2 "所属模块"（可选，用于 L11 判定与实现矩阵）
  nondeterministicNote?: string;
  p1Ref?: string;           // P1 转移的稳定引用（current/event/guard）
  supplement?: boolean;     // P2 标记"补充"的实现级迁移
}
export interface StateGraphInput {
  p1: { initialState?: string; terminalStates: string[]; abnormalEvents?: string[]; transitions: StateTransitionRow[] };
  p2?: { transitions: StateTransitionRow[]; terminalPolicy?: Array<{ state: string; event: string; result: string; note?: string }> };
  mode: "enforced" | "legacy";
}
export interface StateGraphResult {
  states: string[]; initial?: string; terminals: string[];
  errors: Issue[]; warnings: Issue[];
  reachable: string[]; canReachTerminal: Record<string, boolean>;
}
export function analyzeStateGraph(input: StateGraphInput): StateGraphResult;
```

校验规则（全部确定性；错误码 `ERR-DES-030..035`）：

1. **状态集合**：状态 = 所有 current/next 值 + 显式 `初始状态`/`终态` 声明中的名称；名称非空、去空白后唯一；若 P2 引用未在 P1 声明的状态/事件 → `ERR-DES-030`。P1 必须声明唯一初始状态与 ≥1 终态（enforced）；legacy 可由图推断初始（无入边）并 warning。
2. **迁移确定性**：
   - 同一 `(current,event)` 默认只能有一行；若出现同 current+event 多行：
     - 下一状态相同：重复行报 `ERR-DES-031`（必须合并）；
     - 下一状态不同：必须每行都有非空 `守卫`、`非确定说明`（说明守卫互斥/优先级及为何 runtime 仍确定）且记录在评审检查项 P2-18；否则 `ERR-DES-031`。不允许"两行同 current+event 给出不同结果且无说明"。
   - `(current,event,guard)` 完全相同重复 → `ERR-DES-031`。
3. **守卫/动作非空规则**：
   - P1 行：`守卫` 为空必须写 `无守卫：<理由>`；`动作` 为空必须写 `无动作：<理由>`；否则 `ERR-DES-035`。
   - P2 行：`守卫` 同 P1；`处理`/`副作用/错误` 为空必须写 `无处理：<理由>` / `无副作用：<理由>`；否则 `ERR-DES-035`。
4. **可达性与终止**：
   - 从初始状态 BFS，不可达状态 → `ERR-DES-032`（enforced error；legacy warning）；
   - 每个可达状态必须能从其出发到达至少一个终态（无死路）→ 否则 `ERR-DES-032`；循环允许，但必须有可达出口（BFS/反向可达检查）；
   - 至少一个终态可达。无终态 → `ERR-DES-032`。
5. **终态迟到/乱序事件**：P1 必须声明 `异常/超时/重复事件`（或显式 `无`）。对每个终态与每个已声明异常/迟到事件（以及 P1 全部事件集合中进入该终态后可能迟到的事件），必须满足以下之一：
   - 存在显式自环迁移 `(终态, 事件) → 终态`，`动作`/`处理` 为 `无操作` 且 `副作用` 说明"记录但不改变终态"；或
   - P1 声明 `终态策略：<终态> 忽略迟到事件 <事件列表> → 无操作（记录）`，且 P2 `terminalPolicy` /状态表有对应实现行并绑定到终态守卫检查（IMP-0044）。
   否则 `ERR-DES-033`。终态上的任何迁出到不同状态（除自环外）都报 `ERR-DES-033`（"不得覆盖已完成/失败状态"）；若业务需要重开，必须把该状态建模为非终态并显式声明。
6. **P1→P2 一致性**：
   - P2 必须覆盖 P1 的每个 `(current,event)` 恰好一次，且 `next` 必须与 P1 相同（改 next、删除、合并都 `ERR-DES-034`；改设计需走 CR）；
   - P2 的 `guard` 若 P1 有具体守卫，P2 必须非空且保持同一谓词语义（机器比对规范化守卫文本，任一为空或被替换为不相关守卫需 `守卫变更：<理由>` 并在 P1/P2 评审说明；无法机械判定时要求 P2 守卫包含 P1 守卫的规范化 token，否则 `ERR-DES-034`）。P1 的 `无守卫：理由` 对应 P2 同样无守卫；
   - P2 可新增实现级迁移，仅当：`current`/`event` 是 P1 已声明状态/事件（或在 P1 异常/超时/重复事件名单中）、`supplement=true`、且不改变 P1 业务转移；否则 `ERR-DES-034`。
7. **状态/权限/数据覆盖到测试**：状态迁移生成图边并进入 TDP 的 `state-transition` 来源（TODO 45 复用）；测试计划必须覆盖；终态迟到事件必须有测试（TS-21/新增 TS 项说明，见 §5.1）。

### 3.5 风险 / DFX / 详细流程 / 兼容迁移的结构（L7/L9）

- **P1 §6 可靠性设计**改为风险表（或 `§6.1 风险与故障设计`）：

  `| 编号 | 风险/故障 | 影响 | 设计措施 | 验证方式 | 适用性 |`

  每行 `编号` 稳定 `RISK-NNN`（用于图边）；适用性为 `适用` 或 `不适用：<理由>`；适用行其余四列非空且非占位；不适用行必须有具体理由（≥8 字，不能用"无/不涉及/暂不需要"占位）。每个风险必须映射到设计措施与验证方式（WB/DTC/TC/NFR 测量），验证方式中的 ID 必须存在。
- **P1 §7 DFX 设计**改为七维度表：

  `| 维度 | 适用性 | 设计措施（作用模块/接口/状态） | 关联 NFR-ID 或 RISK-NNN | 验证方式 |`

  七个固定维度（可靠性、性能、安全、可维护性、可测试性、可观测性、兼容性）必须逐行；不适用写 `不适用：<具体理由>`；不再用"包含七个关键词"判定。NFR 响应优先按 H2 的 `NFR-ID`；H2 未落地时按 H3 零适用/H4 测量行确定适用列表（legacy 仍允许按指标文本，但这只用于迁移，不用于新需求）。P2 §8 表必须按同一 NFR-ID/RISK 行给出 `实现位置（MOD/IF/状态/配置）` 与 `验证方式/TC/测量`，并以设计条目 ID 绑定（`ERR-DES-041`）。
- **P2 §6 详细流程设计**：保留章节与 `6.1 主流程`、`6.2 异常流程`、`6.3 边界流程` 标题，但每节内要求结构化表：

  `| 步骤 | 输入 | 动作/处理 | 结果 | 副作用/错误 |`

  校验：主流程表 ≥1 行；异常流程与边界流程至少一个场景表 ≥1 行；每行五列均非占位（"无"仅允许在 `副作用/错误` 表示无副作用，不能用于步骤/输入/结果）；不再使用"命中 3 个维度词"规则。`6.4 调用与数据流`、`6.5 时序/并发/超时` 可选保留（当需求存在并发/超时/异步时按 NFR/状态图触发，不靠关键词）。
- **P2 §12 兼容/迁移/配置/可观测性**：`| 类别 | 适用性 | 设计内容 | 触发/生效边界 | 回滚/默认值 | 验证 |`，类别固定为 `兼容性`、`迁移`、`配置`、`可观测性`。规则：
  - 兼容性始终必填，`适用性=适用`，设计内容写明向后兼容/破坏性变更/兼容窗口，IF 的 `兼容策略` 必须与之一致（冲突 `ERR-DES-026`）；
  - 迁移：当设计涉及旧数据/旧接口/既有模块改造（P2 复用/改造表有 `现有实现` 引用且处理方式为改造，或契约端点指向 existing 路径）时，迁移必须 `适用` 且写迁移步骤、回滚、数据校验、生效边界；否则可写 `不适用：<理由>`；
  - 配置：当设计声明新配置项/环境变量/开关（§12 配置行或设计中的 CONFIG 节点）时，必须写 `配置项 | 默认值 | 生效边界 | 非法值处理`；无配置项可 `不适用：<理由>`；
  - 可观测性：若涉及状态/契约/后台任务/可观测 NFR，写关键事件/日志字段/指标/告警；否则可 `不适用：<理由>`；
  - 每个适用行必须给出可验证 ID（WB/DTC/TC/测量方式），不能只写文字；不适用理由由评审检查项确认。

### 3.6 现状/复用代码引用模型（L6）

在 P1 §3/§4、P2 §4/§5 中要求两张结构化表（enforced 必填；legacy 有则校验、无则 warning）：

```
| 引用类型 | 路径 | 符号/入口 | 关系 | 目标（路径#符号） | 说明 |
|---|---|---|---|---|---|
| 现有 | src/foo.ts | doThing | 调用 | src/bar.ts#helper | 复用现有校验 |
| 新建 | src/new.ts | newThing | 无 |  | 新增实现 |
```

```
| 工具 | 可用性 | 调用/查询 | 结果摘要 | 降级说明 |
|---|---|---|---|---|
| ci_codegraph_impact | 不可用 | ci_codegraph_impact(target=...) | (命令错误) | 使用 read + 文本搜索，已人工核对入口 |
```

```ts
export type CodeRefRelation = "calls" | "imports" | "implements" | "references" | "none";
export interface CodeRef {
  kind: "existing" | "new";
  path: string; symbol?: string;
  relation?: CodeRefRelation; target?: { path: string; symbol?: string };
  note: string;
}
export interface ToolAvailability { tool: string; available: boolean; query?: string; summary?: string; degrade?: string; }
export interface CodeRefVerification {
  refs: Array<{ ref: CodeRef; status: "verified" | "degraded" | "invalid"; level: "ast" | "heuristic" | "file"; message?: string }>;
  errors: Issue[]; warnings: Issue[];
  resolver: "ast" | "heuristic" | "file"; degrade?: string;
  digest: string;   // sha256(规范化 refs + 工具表 + resolver 版本/level + 结果)，写入状态供评审/实现阶段核对
}
export function verifyCodeRefs(input: { refs: CodeRef[]; tools: ToolAvailability[]; codeDir: string; baseCommit?: string; mode: "enforced" | "legacy" }): CodeRefVerification;
```

校验规则：

- 路径合法性复用 `design-paths.ts`（已声明路径，不是交付路径；仍需相对代码仓、无 `..`/绝对）；
- `existing`：路径必须存在（`codeDir` 下）；有 `symbol` 时必须由 `symbol-resolve.ts` 解析到（声明/导出/入口/路由）；**解析不到即 `ERR-DES-045`**；符号解析能力分三级：`ast`（可选 TypeScript 编译器/项目解析器）、`heuristic`（文本扫描导出/声明/路由，标记非 AST）、`file`（不支持语言时仅文件+入口字符串）；level 写入 verification 与 digest；
- `new`：路径在该需求 base 提交中必须不存在（若已存在则 `ERR-DES-046`，应标 `existing` 或走改造表说明）；不要求符号存在；`new` 的 `target` 若引用 existing 目标，则检查目标存在；
- 关系（`calls`/`imports`/`implements`）：`target` 必填且目标存在；AST 可用时检查源文件确实 import/调用/实现目标符号（TS AST/导入表）；不可用时由 `symbol-resolve` 检查源文件 token/导入声明并标 `degraded`，**不得静默当作已验证**：`errors` 不产生，但 `warnings` 记录"调用关系未 AST 验证"并在评审检查项 P1-16/P2-18 要求评审人核对（`ERR-DES-047` 仅在声称 AST 可用但验证失败/工具证据矛盾时产生）；
- 工具表：作者工具调用只作证据线索，不决定通过；工具不可用必须写 `可用性=不可用` 与降级说明；插件自身的验证级别自动写 `degraded` 记录。未给任何结构化引用、只在正文写"grep/read"→ `ERR-DES-043`；引用不存在文件/符号 → `ERR-DES-044/045`（L6 第 6 条负例）。
- `verifyCodeRefs` 结果 digest 由 `req_artifact` 写入 `state.designChecks`（新字段，见 §3.8）；评审材料展示 `status/level/degrade` 摘要；评审人可在检查项中核对引用与实际代码仓（评审人仍无文件工具，材料由插件生成包含引用验证摘要，或按 J6 提供的受限文件证据通道；本设计只依赖插件生成的 verification 摘要，不赋权评审人读数）。
- 与 L10 联动：`CodeRef` 目标/路径不自动加入 DesignGraph 节点，但作为 `MOD/IF` 来源/改造的 provenance 属性，用于实现矩阵/评审导航；复用命中（existing 文件/符号）会作为 dev-report 架构事实的对照输入（M3）。

### 3.7 IF 错误模型与兼容策略（L9）

`IF` 行新增结构化列（enforced 必填；legacy 有则校验）：

- `可见性`：`公开` / `内部`；
- `错误码`：`<CODE>` 或 `<IF-xxx>:<CODE>`，逗号/分号分隔；`CODE` 正则 `^[A-Z][A-Z0-9_]{1,31}$`；`无` 仅允许与 `错误模型=无错误分支：<理由>` 同用；
- `错误模型`：分号分隔的条目，每个条目：

  ```
  <CODE>[type=<validation|not_found|conflict|timeout|dependency|permission|internal|unknown>; when=<触发条件>; retry=<yes|no|idempotent>; caller=<调用方处理>; negative=<WB-NNN/DTC-NNN,...>; compat=<兼容策略>]
  ```

- `兼容策略`：`兼容` 或 `破坏性变更` + 具体策略（版本/适配/迁移窗口）；破坏性变更必须联动 §12 迁移/兼容行；
- `调用方式/承载`：`function-call`、`http`、`event`、`ipc` 等具体值 + 载体名（如路由/通道/帧名），用于 M6 三端；
- `调用方/消费端`：调用方 MOD/UI/外部描述；公开 IF 必填。

校验规则：

1. 每个声明的 `错误码` 都必须有对应 `错误模型` 条目；每个模型条目的 `type/when/retry/caller/negative` 必填且非占位；`negative` 至少一个且必须是已声明 WB 或 DTC，并挂在同一 `MOD`（WB→MOD）或由 DTC→TP→FP→MOD 可达；`ERR-DES-025`。
2. 错误码作用域/冲突：
   - 本 IF 内的 `<CODE>` 定义不得重复（同一 CODE 两条不同模型 → `ERR-DES-024`）；
   - 跨 IF 未限定重复定义（两个 IF 都声明裸 `<CODE>` 且模型不同）→ `ERR-DES-024`（若共享同一错误，应由拥有者 IF 声明，另一方用 `<IF-xxx>:<CODE>` 引用，且该 IF 必须存在并声明该 CODE）；
   - 引用不存在的作用域/错误码 → `ERR-DES-024`。
3. 公开 IF：至少要有正常返回（`签名`/`出参` 已表达）、每个错误分支的 type/when/retry/caller、整体兼容策略。`无错误分支：<理由>` 仅用于纯函数/构造/声明式接口，理由需可核查（如"纯计算，无副作用，不抛异常"）；评审检查项 P2-16 必查。
4. 每个 `ERRBRANCH` 进入 DesignGraph，拥有负向 WB/DTC 引用；测试计划（TODO 45 的 error-boundary TDP）必须把每个错误分支映射到 TC 与最终证据；P2 阶段校验 WB/DTC 存在，测试/实现阶段由 M6/M8 验证分支已覆盖（`ERR-IMPL-004`）。
5. 兼容/迁移/配置/可观测性按 §3.5 校验；IF 的 `兼容策略` 与 §12 兼容行冲突 → `ERR-DES-026`。

### 3.8 设计版本与实现输入模型（M1/M7）

```ts
// src/design-revisions.ts
export interface DesignRevision {
  id: string;                          // DR-001，递增，不复用（J4 同向）
  designHash: string;                  // sha256(canonical({mode, clarification?, p1?, p2?, simple?} 的产物哈希))
  packetVersion?: string;              // K11 ClarificationPacket 版本（若已落地）
  inputHashes: { clarification?: string; p1?: string; p2?: string; simple?: string }; // 上游产物 sha256（L10 输入元数据）
  designGraphDigest: string;           // DesignGraph.digest
  createdAt: string; createdBy: string;
  artifactVersions: Partial<Record<ArtifactKind, number>>;
  supersededAt?: string; supersededBy?: string;
}
export interface ImplementationInput {
  id: string;                          // II-001，递增
  designRevision: string;              // 开工时生效的 DR-id
  designHash: string;
  packetVersion?: string;
  testPlanHash?: string;               // 冻结 test-plan 哈希（TODO 46；没有则 undefined）
  baseCommit: string;
  branch: string;
  startedAt: string; startedBy: string;
  closedAt?: string;
  closedBy?: string;
  closeReason?: "change-request" | "review-rework" | "cancelled";
  crId?: string;
}
export interface EvidenceReuseRecord {
  id: string;                          // REUSE-001
  evidenceIds: string[];               // 被复用的旧证据
  fromDesignRevision: string;
  toDesignRevision: string;            // 当前设计版本
  covers: Array<{ kind: "evidence-kind" | "TC" | "NFR" | "design-item" | "slot"; ref: string }>;
  basis: string;                       // 影响分析依据（必须引用 CR/评审/影响分析行）
  recordedBy: string; recordedAt: string;
}
```

状态新增字段（`RequirementState` 全部可选，legacy 缺省）：

```ts
designConsistencyMode?: "legacy" | "enforced";
designRevisions?: DesignRevision[];
activeDesignRevision?: string;         // 最新已生效 DR id
implementationInputs?: ImplementationInput[];
activeImplementationInput?: string;    // 当前 II id
evidenceReuse?: EvidenceReuseRecord[];
designChecks?: Array<{                 // L6/L1 校验摘要（按 artifact 哈希绑定）
  artifactKind: "design-p1" | "design-p2" | "simple-design";
  artifactVersion: number; artifactSha256: string;
  refsDigest?: string; graphDigest: string; checkedAt: string; mode: "legacy"|"enforced";
}>;
devReportFacts?: { artifactVersion: number; artifactSha256: string; factsDigest: string; computedAt: string };
designDeviations?: DesignDeviation[];  // M8
```

`DesignRevision` 写入时机：`req_artifact` 成功提交 `clarification`/`design-p1`/`design-p2`/`simple-design` 时（在 `withState` 锁内，与 artifact 注册同事务）；`designHash` 由当前产物内容哈希计算（不是手写版本号，L10）。`currentDesignRevision(state)` 从磁盘产物重算哈希并与最新 `DesignRevision` 比对；不一致 → `ERR-DES-052`（设计被手改未走提交）。

`ImplementationInput` 写入时机：`req_dev_start` 成功时（M7，见 §4.6）。`req_change(open)` 时：把当前 active `ImplementationInput` 置 `closedAt/closeReason="change-request"/crId`，`activeImplementationInput=undefined`，并清 `developmentStartedAt`（新轮次需重新 `req_dev_start`）；保留 `baselineTriage` 但新轮次不重复跑基线（见 §4.6 兼容规则）。
`evidenceReuse` 写入：`req_change(action="close")` 的新可选参数 `evidenceReuse?: Array<{evidenceIds, covers, basis}>`（仅 lead；服务校验后生成 `REUSE-NNN` 记录）；或 `req_verify` 不得自定义复用（避免作者自批）。证据选择器 `evidenceBindingBlockers` 在 enforced 下只接受：
- `ev.designRevision === currentDesignRevision.id`（且 `ev.designHash` 匹配），或
- 存在 `EvidenceReuseRecord` 指向该 EV 且 `toDesignRevision === currentDesignRevision.id`、`covers` 覆盖当前被检查的用途/TC/NFR/设计条目，并且该 EV 的 `fingerprint` 仍等于当前代码指纹、非 baseline、exit=0。
无论是否复用，`designRevision` 不匹配的旧 EV 都会在报告/证据表中标记为"旧设计版本（仅审计）"，默认不计入门禁。

### 3.9 Evidence 扩展字段（与 Evidence v2 的关系）

`docs/2026-12-18-nfr-test-evidence-design.md` §3.1 已定义 Evidence v2 的 `purpose/phase/runBy/environment/measurement/parsedSummary/testCases/...`，本设计**只追加**以下字段（全部可选，旧 state 不迁移；实施时合并到同一 `Evidence` 接口，不建立第二个证据模型）：

```ts
export interface EvidenceDesignBinding {
  designRevision?: string;        // DR-NNN（§3.8）
  designHash?: string;            // designHash
  packetVersion?: string;         // K11
  testPlanHash?: string;          // 冻结测试计划哈希（TODO 46）
  implementationInputId?: string; // II-NNN
}
export interface EvidenceWorkspaceMutation {
  kind: "source" | "snapshot" | "generated" | "mixed" | "none";
  files: string[];                // 运行前后 git status/diff 差异路径（脱敏后）
  sourceChanged: boolean;
  snapshotChanged: boolean;
  generatedChanged: boolean;
  beforeHead?: string; afterHead?: string;
}
export interface SmokeEvidenceSummary {
  pageUrl?: string; htmlHash?: string; htmlBytes?: number;
  assetsRecomputed?: string[]; assetsAsserted?: string[];
  uiAssertions?: Array<{ id: string; selector: string; visible: boolean; action: string; state: string; result: "ok"|"fail" }>;
  viewport?: { width: number; height: number };
  interactions?: string[];
}
export interface Evidence {
  // ...既有 + Evidence v2...
  designRevision?: string; designHash?: string; packetVersion?: string;
  testPlanHash?: string; implementationInputId?: string;
  beforeFingerprint?: string; afterFingerprint?: string;
  beforeHead?: string; afterHead?: string;
  beforeDirty?: boolean; afterDirty?: boolean;
  workspaceMutation?: EvidenceWorkspaceMutation;
  stable?: boolean;               // before===after 且 HEAD/分支不变
  smoke?: SmokeEvidenceSummary;   // M4
  contractResults?: ContractRuntimeResult[]; // M6 摘要；原文在日志
}
```

有效性判定统一委托 `src/evidence-select.ts`/`src/evidence-gates.ts`（Evidence v2 设计定义）新增的 `designBindingBlockers`/`runIntegrityBlockers` 钩子；不新增第二套证据选择器。`beforeFingerprint`/`afterFingerprint` 缺省（legacy）按旧规则并 warning；新证据必须写入。

### 3.10 错误码表（本设计新增）

全部错误码由 `src/issue-codes.ts` 导出并登记进 OPT-02 注册表（未落地前集中常量，禁止散落字符串）；号段不占用实体 ID（F9）。文案前带 `[ERR-...]`，与现有错误文本并存兼容。

| 域 | 码段 | 含义 |
|---|---|---|
| `DES` | `ERR-DES-001` | MOD 字段缺失/占位或 `对应FP` 无效 |
| | `ERR-DES-002` | IF 字段缺失/占位（签名/入参/出参/可见性/调用方式/消费端等） |
| | `ERR-DES-003` | WB 字段缺失/占位/无反证条件 |
| | `ERR-DES-004` | DTC 字段缺失/占位/无反证条件 |
| | `ERR-DES-005` | 通用非空字段占位/空泛/模板残留 |
| | `ERR-DES-006` | 非法路径（绝对、`..`、控制字符、非法 scheme） |
| | `ERR-DES-007` | 占位路径或路径类型冲突（`file:`/`dir:`、尾斜线） |
| | `ERR-DES-010` | 开放问题表结构非法（缺列/缺 ID/缺状态） |
| | `ERR-DES-011` | 开放问题未解决或关联 Q/ESC 未决 |
| | `ERR-DES-012` | 开放问题关联无效、缺理由、与约束继承表矛盾 |
| | `ERR-DES-020` | 设计引用 kind 错误（IF→非 MOD、FIELD→非 IF、UI→非 FIELD/FRAME 等） |
| | `ERR-DES-021` | 父引用缺失/孤儿引用 |
| | `ERR-DES-022` | 父子引用环（DAG 检查） |
| | `ERR-DES-023` | 契约端点为空/占位或引用不存在 |
| | `ERR-DES-024` | 错误码作用域非法/冲突/未声明引用 |
| | `ERR-DES-025` | 错误分支未映射 WB/DTC 或映射类型错误 |
| | `ERR-DES-026` | 兼容/迁移/配置结构缺失、应适用未适用或与 IF 兼容策略冲突 |
| | `ERR-DES-030` | 状态/事件引用未声明 |
| | `ERR-DES-031` | 重复或非确定的 `(current,event)` 迁移 |
| | `ERR-DES-032` | 无终态/不可达状态/死路（无法到达终态） |
| | `ERR-DES-033` | 非法离开终态或终态迟到事件无无操作声明 |
| | `ERR-DES-034` | P1/P2 状态迁移不一致、补充迁移非法 |
| | `ERR-DES-035` | 守卫/动作/处理/副作用为空且无理由 |
| | `ERR-DES-040` | 风险/DFX 结构缺失、空壳或不适用无理由 |
| | `ERR-DES-041` | NFR 设计响应未绑定 NFR-ID/实现位置/测量 |
| | `ERR-DES-042` | 详细流程缺主流程/异常或边界场景或字段不全 |
| | `ERR-DES-043` | 现状/复用分析无结构化引用表 |
| | `ERR-DES-044` | 引用的现有文件不存在 |
| | `ERR-DES-045` | 引用符号/入口不存在（解析器可用） |
| | `ERR-DES-046` | `new`/`existing` 分类矛盾（声明新建但文件已存在等） |
| | `ERR-DES-047` | 调用/影响关系未验证且无降级记录 |
| | `ERR-DES-050` | DesignGraph 与 Markdown/结构化 payload 不一致或派生失败 |
| | `ERR-DES-051` | 删除节点仍有下游引用/未展示下游影响 |
| | `ERR-DES-052` | 上游设计哈希过期或设计产物被手改未提交 |
| | `ERR-DES-060` | `无独立 WB` 豁免理由缺失/不合规或结构判定为高风险模块 |
| `IMPL` | `ERR-IMPL-001` | 设计声明的交付文件缺失/为空（reconcile 既有文案加码） |
| | `ERR-IMPL-002` | MOD 入口/导出未声明、未找到或格式非法 |
| | `ERR-IMPL-003` | IF 符号/签名未实现或与设计不一致 |
| | `ERR-IMPL-004` | 错误分支未实现或缺少负向证据 |
| | `ERR-IMPL-005` | UI selector/状态/关键操作未实现 |
| | `ERR-IMPL-006` | 契约端点静态缺失（生产端无字段/消费端未读等） |
| | `ERR-IMPL-010` | dev-report 实际改动未映射设计条目也未列入排除清单 |
| | `ERR-IMPL-011` | dev-report 排除清单非法（类别/理由/试图排除产品源码） |
| | `ERR-IMPL-012` | dev-report 引用的证据不存在/失败/错误 kind/旧设计/指纹不符 |
| | `ERR-IMPL-013` | 自动事实区被手改，与 git/state 不一致 |
| | `ERR-IMPL-014` | 报告指纹/HEAD/分支与当前代码不一致 |
| | `ERR-IMPL-020` | 实现矩阵缺失/不完整/与 DesignGraph 不一致 |
| | `ERR-IMPL-021` | 阶段出口仍有 `missing/partial/pending-runtime/未批准偏差` |
| | `ERR-IMPL-030` | 契约运行时结果缺失/格式非法 |
| | `ERR-IMPL-031` | 契约三端证据缺失（producer/carrier/consumer 任一不完整） |
| | `ERR-IMPL-032` | 契约结果引用的 TC 未通过/未映射/无结果 |
| | `ERR-IMPL-033` | 契约结果指纹/设计版本/实现轮次过期或不匹配 |
| | `ERR-IMPL-040` | 实现输入冻结缺失或与当前设计/分支/base 不匹配 |
| | `ERR-IMPL-041` | 实现轮次已关闭或证据绑定旧轮次 |
| | `ERR-IMPL-042` | 偏差记录非法/未获批准/缺少替代关系 |
| | `ERR-IMPL-043` | `no-code-change` 理由缺失或与 diff 矛盾 |
| `EVID` | `ERR-EVID-040` | 证据缺 `designRevision`/与当前设计版本不符 |
| | `ERR-EVID-041` | 证据复用记录依据/覆盖条目/版本非法 |
| | `ERR-EVID-050` | 命令执行期间源码/快照变化导致证据不稳定 |
| | `ERR-EVID-051` | 命令执行期间 HEAD/分支变化或命令自行提交 |
| | `ERR-EVID-052` | 证据未绑定当前 `implementationInput` |
| `SMOKE` | `ERR-SMOKE-010` | 缺少捕获 HTML、HTML 超限或哈希不匹配 |
| | `ERR-SMOKE-011` | 资源集合与 HTML 重算不一致、缺明细或汇总不符 |
| | `ERR-SMOKE-012` | UI 断言缺失或 selector/visible 与设计映射不符 |
| | `ERR-SMOKE-013` | 缺少声明的状态/关键操作/反例断言 |
| | `ERR-SMOKE-014` | 浏览器交互与 UI 断言不对应/无浏览器未获接受 |

既有 `ERR-SMOKE-001/002`、`ERR-TEST-*`、`ERR-EVID-001..005/020..023` 保留原义，不重定义；新域码段在 OPT-02 注册表中登记一次。

---

## 4. 逐条目实施设计

### 4.1 TODO 78：L1 + L4 + L9（P2 字段级契约、路径完整性、错误模型与兼容迁移）

#### 4.1.1 L1：字段级 schema 与测试可观察性

改动：

- 新增 `src/design-schema.ts`，按 §3.2 定义 `ROW_SCHEMAS`（MOD/IF/WB/DTC）与通用字段检查函数；`validateP2` 在读取 `modRows`/`ifTable`/`wbRows`/`dtcRows` 后不再只做存在性检查，而是调用 `checkRowFields(kind, row, context)`，逐行返回 `Issue[]`（含行号/ID/code）。`validateSimpleDesign` 的模块表/接口/测试点按同一 schema 校验（简易模式若模板没有 WB/DTC 字段，则不要求 WB/DTC；MOD 路径/职责/入口与 IF 同理）。
- MOD：空 `路径` → `ERR-DES-001`；`路径` 走 §3.3（解析结果必须 ≥1 个合法 file/dir，非法/占位逐个报错）；`职责` 空/占位/表头文字 → `ERR-DES-001/005`；有 IF/契约/状态绑定或 `入口/导出` 时按 M2 校验；无 `入口/导出` 且无 `无独立入口：<理由>` 时错误（`ERR-IMPL-002`，在 P2 校验阶段用 DES 域：`ERR-DES-002`? 统一在 P2 阶段报 `ERR-DES-001` 带说明，实施时由 schema 决定；避免重复码，落地时映射到本表）。
- IF：空 `签名`/`入参`/`出参`/`错误码` 直接 `ERR-DES-002`；签名格式校验（`name(...)` + 返回类型/路由格式；允许 `async`、泛型简化、方法名）；`模块` 必须恰好一个 MOD（与 §3.1 边校验共同完成）；错误模型与兼容策略见 §4.1.3。
- WB/DTC：空 `覆盖点`/`方法`/`预期`/`前置`/`步骤`/`反证条件` → `ERR-DES-003/004/005`；`预期` 与 `反证条件` 调 `hasObservableAnchor`（与 TODO 45 的强 oracle 校验共享词表/函数，不复制）：至少一个可观察锚点 + 谓词；"通过/正常/OK/符合预期/无异常" 等占位词 error；`反证条件` 不得是 `预期` 的否定空话（如 "不等于预期" 无锚点），需给出具体触发该预期失败的输入/状态/错误码（例如"输入负数返回 400 而非 200"）。WB/DTC 的 `预期` 与 `反证条件` 不可相同；DTC 前置允许"无"但步骤/预期/反证不可。
- 测试用例可观察性要求同时覆盖设计阶段（WB/DTC）与测试阶段（TC，TODO 45 的 oracle-validate 已覆盖）；P2 只保证设计用例可判定，不要求写测试代码。
- 模板更新（`src/constants.ts` design-p2）：§2 MOD 增加 `入口/导出`、`白盒测试策略`；§9 WB 增加 `反证条件`；§10 DTC 增加 `反证条件`；§3 IF 增加 §3.7 列；§12 增加结构化表（见 §3.5）；§13 开放问题表（见 §4.2）。

#### 4.1.2 L4：路径完整性与显式错误

- `design-registry.ts` 的 `addFile` 改为：调用 `validateDeclaredPath`；非法→ `invalidFiles.push` 并 `errors.push`（`ERR-DES-006/007`），**不 return 静默丢弃**；合法→ 规范化仅用于存储，`rawPath` 保留。`addFileRows`/`addUiDesignFiles` 使用 `parsePathCell`（不再用正则 `extractPathTokens` 猜）。
- 支持清单：
  - `Dockerfile`、`Makefile`、`.nvmrc`、`.env.example`、无扩展名文件、超长扩展名文件、显式目录（`dir:` 前缀或尾部 `/`）、带空格的反引号路径；
  - 模板占位（`src/...`、`<path>`）在 enforced 下必须被替换为真实路径，否则报错；legacy 下 warning 且不进入 `files`（不静默通过）；
  - 非法路径（`../x`、`/abs`、`C:\x`、`a/../b`）保留原始值报错，**不得**被清洗成 `b` 等"看起来合法"的路径；
  - `rawPath` 与 `path` 结构化区分（占位符不会伪装成真实路径）。
- 消费方同步：`reconcile.ts` 使用 `registry.invalidFiles` 与 `entry.kind`（目录检查）；`review-scope.designDeclaredFiles` 只取合法路径，且 `registry.errors` 非空时按 TODO 34/E3 阻断；`ui-design.uiMappingRows`/`uiDeliveryFileRows` 共享同一解析器；`design-registry` 的 `addModuleFiles` 支持目录。
- 单测/负例：`Dockerfile`/`.nvmrc`/目录进入 registry 且 reconcile 检验；`../x`、绝对路径、`a/../b` 在 registry.errors 与 `invalidFiles` 中出现原始路径；`src/...` 占位在 enforced 报错、legacy warning；`extractPathTokens` 兼容包装不丢错误。

#### 4.1.3 L9：错误模型与兼容/迁移/配置

- `src/design-contracts.ts` 实现 §3.7 的解析与校验；`ERRBRANCH` 节点与 `ERR_NEGATIVE` 边由校验器生成并进入 DesignGraph（供测试计划/TDP/实现矩阵使用）。
- `validateP2` 调用 `checkIfErrorModels`、`checkCompatSection`；`validateSimpleDesign` 若包含接口契约表，使用同一规则（简易模式按模板只要求关键契约的兼容说明；不强制 §12 完整四类，但涉及旧数据/旧接口时强制迁移/回滚/默认值/生效边界；可由同一函数按 `simple` 分级）。
- 兼容/迁移/配置判定：按 §3.5 的适用性条件；只有涉及旧数据/旧接口/既有模块改造/配置项时才要求迁移、回滚、配置默认值/生效边界；不强制所有需求填一套。
- 与设计评审联动：P2 检查项 P2-16（字段与错误模型/兼容）、P2-17（契约/父子/端点）由评审人逐项核对；评审材料展示 IF 错误模型摘要与未映射错误分支。

#### 4.1.4 验收用例（TODO 78，均须有正/反例）

- 正例：含 MOD（文件/职责/入口/FP）、IF（公开签名/入参/出参/错误码/错误模型/兼容/调用方式/消费端）、WB/DTC（覆盖点/方法/预期/反证）及 §12 适用表的 P2 通过校验，生成正确错误分支与边。
- 反例：MOD 空路径/空职责；IF 空签名/入参/出参/错误码；WB 空方法/空预期；DTC 空步骤/空预期/无反证；`预期=通过` 占位；错误码重复/跨 IF 未限定冲突；错误分支无 WB/DTC；`无错误分支` 无理由；存在旧接口改造却写迁移不适用；新配置项缺默认值/生效边界；全部阻断且错误含 `[ERR-DES-0xx]`。
- 路径：`Dockerfile`/`Makefile`/`.nvmrc`/`dir:src/ui/` 通过；`../x`、`a/../b`、`/etc/passwd`、`C:\x` 报错且原始路径保留；`src/...` 占位 enforced error；同一用途的 `parsePathCell` 结果被 registry/UI/reconcile 共用（同输入同输出断言）。

### 4.2 TODO 79：L2 开放问题接入门禁

改动：

- 模板（`design-p2` §13；`simple-design` 新增 §15，位于 §14 构建与工具链之后避免重编号）：

  ```
  | 编号 | 问题 | 关联（Q-xxx / ESC-xxx） | 状态（已解决/未解决） | 处置/结论 |
  |---|---|---|---|---|
  | OQ-001 | 重试策略 | Q-002 | 已解决 | 按 Q-002 答复制：最多 3 次、指数退避 |
  ```

  无开放问题时本节只允许精确写 `无`（可带句号）；不得只写"待定/暂无/见正文"。
- `validateP2`/`validateSimpleDesign` 引入 `openQuestions` 必填章节检查（enforced；legacy 无该节 warning）；读取该节：
  1. 有表格 → 逐行要求 `编号/问题/关联/状态/处置` 非空（`ERR-DES-010`）；编号唯一；`状态` 只能是 `已解决`/`未解决`；
  2. 关联必须至少一个 `Q-\d+` 或 `ESC-\d+`（结构化解析，不能用自由文本子串）；引用的 Q/ESC 必须存在（`ERR-DES-012`）；
  3. 未解决 → 阻断（`ERR-DES-011`）；
  4. 已解决：必须 `处置/结论` 非占位（≥8 字或具体答案摘要）；若关联 `Q-xxx`，该问题必须 `answered` 且依 K2 有 `disposition: incorporated|no-impact|superseded`（K2 未落地时校验 `status==="answered"` 且答案非空，并提示待 K2 复核）；若关联 `ESC-xxx`，该升级必须 `resolved` 且其 `acceptedItems` 精确包含 `design-open:<OQ-编号>` 或 `open:<OQ-编号>`（精确匹配，沿用第 35 项统一匹配器；`decision` 自由文本不参与判定）；否则 `ERR-DES-011`；
  5. 表格存在但既非"无"也无数据行 → `ERR-DES-010`。
- 与 `checkConstraintInheritance`（P2-13）协同：
  - 仅扫描 §13 的结构化表，**不扫描正文里的普通措辞"待定"**（避免误伤"待定设计备注"普通文字；E9 同类收敛）；正文中的真实未决问题由评审发现或写进 §13/约束表。
  - 若 §14 约束表有 `待定` 项且 §13 没有对应条目 → 由 §14 既有规则阻断；若 §13 有 `未解决` 而 §14 把同一事项标 `待定` 且声称已有 ESC 解决 → 交叉校验冲突 `ERR-DES-012`；同一 ESC 必须在两处一致（`acceptedItems` 覆盖）。
  - 开放问题解决若依赖设计改变，必须通过 CR/重新提交设计件（设计版本 M1 自动失效旧评审/证据），不能只改 §13 文本。
- 与可行性联动：conditional 可行性条件变化（K3）在请求推进时若导致开放问题未解决/引用失效（例如关联的 ESC/Q 状态变化），进入 `design_p2`/`development` 前重新校验开放问题；K3 的 `feasibilityHash` 变化由 K 设计处理，本项只在其上提供 `designInputBlockers`。
- 评审：P2-19/检查项增加"开放问题全部有依据解决或确为无"；评审材料展示 §13 表与关联 Q/ESC 摘要。
- 测试：无问题写"无"通过；未解决行阻断；关联 `Q-002` 未回答阻断；关联 `ESC-001` 未 resolved 阻断；resolved 但 `acceptedItems` 不含 `open:OQ-001` 阻断（`decision="同意"` 不豁免）；已解决且有 `incorporated`/答案通过；正文写"待定"但不属于 §13 不触发本项（由 §14/评审决定）；§13 与 §14 矛盾阻断；simple-design 同规则。

### 4.3 TODO 80：L3 + L5 + L7 + L8 + L10（DesignGraph、状态图、DFX 结构、术语与统一追踪）

#### 4.3.1 L3：契约父子关系与引用类型

- `design-registry.ts` 的 `registerContractRows` 不再写 `refs: []`，改为解析：
  - 契约表 `所属接口/帧/界面` 列 → 父引用（FIELD→IF；FRAME→IF/FG；UI 行若在契约表出现同样校验；模板要求 UI 在 §3.2 不重复，重复仍由 `addEntry` 报错）；
  - UI 映射 `接口字段/帧字段` → UI→FIELD/FRAME 引用（`UI-001` 一行可多个；不允许只写 `FIELD-001 / FRAME-001` 字符串而不解析）；
  - `生产端`/`传输/承载`/`消费端` 单元格 → 解析其中的设计 ID，校验存在性与 kind；不得为空/占位/`无`（`ERR-DES-023`）；不含任何设计 ID 时至少要有非占位且具体到字段/函数/文件的文字（如 `HTTP 响应字段 orderId`），并在评审检查项核对；
  - IF 模块列必须是 MOD（`ERR-DES-020`）；
  - 错误分支图节点按 §3.7 建边。
- `finalizeRegistry` 的通用 ref 检查保留 `isValidDesignId` + 存在性；新增 kind 校验在 `DesignGraph` 边规则中执行（不能只在 `addEntry` 检查 ID 存在）；`registerRows` 的 `refColumns` 保留原语义，新增 `refKinds` 元数据（不复制 ID 解析器）。
- 孤儿/缺失父引用：`IF` 无模块、`FIELD` 无所属接口、`FRAME` 无父、`UI` 无字段且非静态、`WB` 无模块、`DTC` 无 TP、`TP` 无 FP、`FP` 无 REQ → `ERR-DES-021`；父引用指向错误 kind → `ERR-DES-020`。
- P2 报错时机：校验在 `validateP2` 内（与图构建同源），设计提交即阻断，不推迟到测试/实现；与 test-plan 的契约覆盖校验共用图边（`CONTRACT_ENTRY_KINDS`）。
- 测试：IF 引用 FP 报类型错误；FIELD 挂错 IF（挂到 FP/不存在 IF）报错；FRAME 挂 FG 且 FG 未声明报错；UI 引用不存在 FIELD 报错；UI `无` 无理由报错、`静态：理由` 通过但要求文件/选择器/状态；契约三端任一为空报错；合法链通过；引用环（用测试用父链构造）报错。

#### 4.3.2 L5：状态图语义（实现 `state-graph.ts`，见 §3.4）

- 模板：P1 §5 增加 `初始状态：`、`终态：`、`异常/超时/重复事件：` 声明行 + 状态表列 `非确定说明`（可选）；P2 §7 状态表增加 `所属模块`（MOD 引用，enforced 必填）与 `非确定说明`（可选）；保留既有列与 IMP-0044 提示。
- 校验：`validateP1`/`validateP2` 改用 `analyzeStateGraph`；删除 P2 只比对 P1 current+event 的旧逻辑（保留其"P1 有状态则 P2 必须有状态表"的方向）；P1 守卫/动作非空或有理由；P2 处理/副作用非空或有理由；终态自环/策略行检查。
- 与 P2 覆盖、测试：状态迁移补入 DesignGraph 并作为 TDP `state-transition` 来源（TODO 45），测试计划必须为终态迟到/重复/乱序事件给出 TC（与 TS-21 一致）；实现矩阵为每个 TRANSITION 生成行（静态校验 + 测试证据）。
- 测试：重复 current+event 同 next/异 next（有/无说明）；同一三元组重复；初始/终态缺失；不可达状态；死路；无终态；终态迁出；终态收到声明异常事件无自环/策略；P1 守卫空且无理由；P2 修改 next/删除/新增未标记补充；合法带循环且可达终态通过。

#### 4.3.3 L7：DFX/可靠性/详细流程结构化（见 §3.5）

- P1 §6/§7、P2 §6/§8 模板替换为结构化表；校验器删除 `reliability.includes(keyword)`、DFX 七词循环、`dimensions hits < 3`、NFR 指标全文 `includes`（在 H2 未落地时保留 NFR 文本匹配为 legacy 分支，不删除兼容；enforced 新需求按 NFR-ID 或 H3/H4 的结构化行绑定）。
- NFR 响应绑定：`DESIGN_RESPONSE` 节点需 `nfrId/riskId`、实现位置（MOD/IF/STATE/CONFIG 引用，至少一个）、测量/验证方式（文本 + 测试计划 TC/测量 ID）；P2 `NFR/DFX 实现` 表每行必须映射 P1 响应；测试计划（TODO 45 `nfr` TDP）与 H4/H5 测量/证据由此衔接。
- 详细流程：按 §3.5 的表格检查；`6.1` 与至少一个 `6.2/6.3` 场景；每行非占位；不按关键词计数。并发/异步场景由状态图/需求声明触发，不靠"时序"等词。
- 测试：仅标题+关键词的 P1/P2 失败；完整风险表（含不适用理由）通过；适用风险缺措施/验证失败；DFX 维度缺行失败、不适用无理由失败；NFR-ID 未绑定实现位置/测量失败；详细流程缺异常/边界场景失败、缺字段失败；合法表通过；legacy 旧夹具保持旧输出（或按迁移策略 warning）。

#### 4.3.4 L8：WB 命名统一

- `roles.js:189`：`"把 FP 拆成模块 MOD 与工作包 WB"` → `"把 FP 拆成模块 MOD 与白盒测试用例 WB（WB 是白盒测试，不是工作包；工作包若需要另设 WP，不复用 WB ID）"`。
- 模板 `design-p2` §9 标题保持"白盒测试设计"；列 `覆盖点/方法/预期/反证条件` 明确为白盒用例；检查项 P2-06/P2-07 更新为"白盒测试覆盖分支、条件、边界、异常/错误分支"。
- 统一术语：`WB = 白盒测试用例` 写入 README/SPEC/简报/persona/检查项；若未来需要工作包，按新增实体 `WP-NNN` 单独设计（本设计不实现，明确不复用 WB）。
- 测试：`roles.js` 文案断言不含"工作包 WB"且包含"白盒测试"；模板/校验的 WB 字段语义为测试用例；既有 WB 夹具仍通过（字段新增按 enforced 要求，legacy 兼容）。

#### 4.3.5 L10：DesignGraph 与派生

- 以 §3.1 的 `buildDesignGraph` 替换散落的表抽取/追踪校验逻辑：`design-registry.ts` 变成适配器；`ui-design.ts` 的 UI 节点/文件/字段边进入图；`state-graph.ts` 提供状态边；`design-contracts.ts` 提供错误分支/端点边。
- 追踪矩阵：`validation.ts` 中 P1/P2 手写追踪矩阵的检查保留为"人类可读摘要一致性检查"，机器校验改为比较 `deriveTraceability(graph)` 与正文列出的 ID/边（至少要求正文不引用不存在节点）；测试计划的覆盖矩阵、契约接线、文件对账改为消费图（`entriesOfKinds`/`graph.edges`），不再手抄第二份。若 OPT-01 payload 存在，整体从 payload 生成（F4 全语义比较）。
- 删除影响：设计提交/CR 时比较前后图，`req_artifact` 返回/事件记录 `removedDownstream`（被删节点、引用者、来源章节），并写入评审材料；若仍被引用则 `ERR-DES-051` 阻断；删除 REQ/FP/TP 需要走 CR（与 `invalidateDownstream`/阶段门禁一致）。
- 上游哈希：P2 提交时保存 `DesignRevision.inputHashes`（clarification+p1）；`designInputBlockers` 在 `design_p2_review`/`development` 检查 P2 是否仍对应当前 P1/澄清；P2 模板 §1 可展示自动哈希摘录（插件生成/校验，不要求人手写）。
- 兼容迁移：旧需求 `legacy` 下 `buildDesignGraph` 从现有表结构抽取（没有新列/无状态声明也可构建，只 warning）；`buildDesignRegistry` 输出保持旧形状；旧评审/测试读法不变。迁移顺序见 §6。
- 测试：图节点/边计数、每类规则正反例（§4.3.1/§4.3.2）；从简单设计/标准设计/CR 变更各构造图；`diffDesignGraphs` 删除节点显示下游；P1 修改后 P2 未重提被 `ERR-DES-052` 阻断；Markdown 与 payload 不一致（同 ID 不同验收/字段）报 `ERR-DES-050`（F4 语义比较）；旧夹具 registry 输出形状不变。

### 4.4 TODO 81：L6 现状与复用分析真实代码引用与存在性校验

- 模块：`src/code-refs.ts`（解析/校验/降级/digest）、`src/symbol-resolve.ts`（符号/入口解析）。
- 模板 P1 §3/§4 与 P2 §4/§5 增加"代码现状引用表""工具与降级表"（§3.6 格式）；校验器不再用 `/(ci_codegraph|...|grep|read)/i` 文本判断通过；若无这两张表且不是明确"全新无现有实现"（给理由）→ `ERR-DES-043`。
- 存在性：
  - `verifyCodeRefs` 在 `validateArtifact`/提交时运行（读取 `state.codeDir` 与 `state.baseCommit`）；现有文件不存在 → `ERR-DES-044`；现有符号解析不到 → `ERR-DES-045`；`new` 路径已存在 → `ERR-DES-046`；关系未验证 → 记录 degrade/warning，评审项必查（`ERR-DES-047` 用于伪造/矛盾）。
  - 解析级别：`symbol-resolve.ts` 优先尝试项目可选 TypeScript（若 `codeDir` 可解析到 `typescript` 包，用 `createRequire(codeDir)` 加载 TS compiler API，解析源码 AST 获取 exports/参数/返回/import/调用；不可用则用内置启发式：JS/TS 的 `export (async )?function|class|const|let|var`、`module.exports`、`export { ... }`、路由注册 `app/router.<method>(`、Python `def/class`、Go `func/type`、Java `class/interface`、shell/脚本入口；仍失败则 file-level + 入口存在）。每个 resolver 结果带 `level`，写入 `CodeRefVerification` 与 `state.designChecks.refsDigest`。
  - 工具表：记录作者工具是否可用/调用了什么/降级说明；工具名本身不能通过——没有结构化引用时仍 `ERR-DES-043`；工具不可用只作为 `degrade` 字段，不替代插件校验。
- 与 P1/P2 模板/评审/门禁/测试：
  - 检查项 P1-16（P1 现状/复用引用存在且级别/降级明示；不能只写工具名）、P2-18（P2 代码现状/影响/改造引用真实文件/符号；影响面/调用方/受影响测试有依据）；评审材料展示 verification 摘要（verified/degraded/invalid、level、错误文件/符号）。
  - `designChecks` 记录在 state；若 artifact 被改哈希不一致（`ERR-DES-052`）重跑；评审/开发/测试可在材料中看到引用 digest。
  - 测试：引用存在文件+符号通过（AST 或启发式分别断言 level）；引用不存在文件/符号失败；只写 `grep`/`codegraph` 通过不了；`new` 标现有/现有标新建失败；工具不可用但提供合法引用+降级说明通过（warning）；调用关系无 AST 时记录 degraded 且不静默当 verified；`REQ/FP/...` 文本里出现工具名不再触发通过。

### 4.5 TODO 82：L11 保留双评审与按风险调整设计深度

- **结构保持不变**：标准模式 `design_p1_review` = 澄清人保真 + 独立 P1 reviewer 结构；`design_p2_review` = P1 作者保真 + 独立 P2 reviewer；简易模式统一评审不变。不新增评审人/阶段。依赖前置项（引用不重复设计）：J1（检查项 `required/naAllowed`，核心项禁 NA）、J6（提交时重算完整材料 digest）、H/I 的证据形态；这些未落地前，本设计的检查项仍按现有 schema 提交，但在设计文档/检查项中标注"需 J1 落地后强制"。
- **覆盖与豁免**：
  - FP/TP/契约（IF/FIELD/FRAME/UI/ERRBRANCH）必须覆盖：每个 TP 仍须 DTC，契约/接口必须有 WB 或 DTC 覆盖（按 §3.7 EDGE.ERR_NEGATIVE 与测试计划 TDP）。
  - 每个 MOD 不再机械要求 WB：MOD 行可写 `白盒测试策略=无独立 WB：<理由>`；仅在"结构上可判定为低风险"时允许：MOD 无 IF 错误分支、不是契约端点（生产/承载/消费）、不拥有 P2 `所属模块` 的状态迁移、无 `入口/导出` 中的路由/命令处理器；否则 `ERR-DES-060`。风险集中到状态机/权限/数据/共享契约（由 IF 错误模型/状态迁移/契约端点结构识别，不按关键词）。
  - `无独立 WB` 理由 ≥8 字并说明为何无分支/逻辑（如"纯参数重排转发，逻辑在 MOD-002 的校验 WB 中覆盖"），评审 P2-17 核对；仍须有测试覆盖该模块作为转发链的一部分（DTC/TC）。
  - 豁免不适用于测试计划/TC 覆盖；不能在实现矩阵中用"无 WB"掩盖模块缺失（M2/M8 仍按入口/导出和契约检查模块实现）。
- **评审关注点分离**（模板/清单/简报同步）：
  - P1 reviewer：行为完整性（REQ/FP/TP 覆盖、状态/异常/边界、未知项/开放问题、风险与 NFR 响应、可测性）——不要求代码级模块/签名/实现细节（P1 模板 §10 已说明不涉及代码级实现）；
  - P2 reviewer：真实模块/接口可实现性（MOD 路径/职责/入口、IF 签名/错误模型/兼容、状态细化与副作用、契约父子/三端、迁移/配置、代码引用验证、无 WB 豁免合理性）——不复核 P1 已冻结的行为覆盖（除非发现与 P1 矛盾）。
  - 清单文案调整：P1-03/P1-04/P1-05/P1-06（结构化风险/状态图）、P2-02/P2-03/P2-04/P2-05/P2-06（字段/错误模型/状态/DFX 实现/白盒策略）；新增 P1-16/P1-17、P2-16..P2-19（见 §5.1）；删除/收敛 P1 中"必须覆盖 7 个 DFX 关键词"的旧口径（P1-03 改为结构化维度表核验）。
- 测试：纯转发 MOD 无 WB + 理由通过（P2 校验）；有 IF 错误分支或有状态迁移的 MOD 写无 WB 失败（`ERR-DES-060`）；FP/TP/契约缺 WB/DTC/TC 失败；P1/P2 清单/简报/persona 文案同步；评审材料只给 P1 reviewer P1 范围关注点、P2 reviewer P2 范围（不削减材料，只改检查项/简报）。

### 4.6 TODO 83：M1 + M7（Evidence 设计版本、实现输入冻结与 CR 失效）

#### 4.6.1 M1：证据按设计版本失效

- `design-revisions.ts`：`computeDesignHash(state)` 读取当前产物内容哈希（标准：clarification+p1+p2；简易：simple-design；缺失标记并阻断 enforced）；`recordDesignRevision(state, kind)` 在 `artifactAction` 成功时写入/更新 `state.designRevisions`（新 DR id、inputHashes、graphDigest、artifact versions）；`supersededAt` 只追加不删历史（J4 同向）。
- Evidence 写入（`runConfiguredCommands` 与任何证据生成入口）：从 `state` 取当前 active DR 与 implementationInput（M7），写入 `designRevision/designHash/packetVersion/testPlanHash/implementationInputId`。缺少 DR（legacy）时省略并 warning；enforced 下证据必须带 DR，否则 `ERR-EVID-040`。
- 有效性：
  - 新 `evidenceBindingBlockers(state, ev, currentFingerprint)`（放在 `evidence-gates.ts`，供 `gates.ts`/H1/I1 选择器复用）：
    1. `ev.baseline`/exit≠0/指纹≠当前（沿用现有）；
    2. enforced 且 `ev.designRevision !== currentDesignRevision.id`：若存在合法 `EvidenceReuseRecord` 覆盖当前用途/TC/NFR/条目且 `basis` 非占位、`covers` 精确匹配（ID 精确匹配，复用 TODO 35 匹配器）且指纹仍当前 → 允许并输出"复用 EV-x（REUSE-y，依据…）"提示；否则 `ERR-EVID-040`；
    3. `ev.implementationInputId` 必须等于 `state.activeImplementationInput`（M7），旧轮次不许直接满足门禁（`ERR-EVID-052`）；
    4. 报告/门禁展示"旧设计版本证据"清单，不参与通过。
- CR 失效：
  - `changeAction(open)`：`invalidateDownstream` 保留现有 artifact/review 失效；**不物理删除 evidence**，将其视为旧设计版本（由绑定检查自动失效）；关闭当前 `ImplementationInput` 并清 `developmentStartedAt`；清 `evidenceReuse`？（新 CR 可能需重新复用；旧 reuse 记录保留历史但 `toDesignRevision` 不等于新 DR 即无效）；`state.activeDesignRevision` 在重新提交设计前保持旧值但新设计产物哈希不同 → `designInputBlockers` 阻断设计评审/实现。
  - `changeAction(close)`：新增可选 `evidenceReuse` 输入，只允许 lead；服务校验（evidence 存在、非 baseline、exit=0、fingerprint 当前、`fromDesignRevision` 真实、`covers` 覆盖的 purpose/TC/NFR/条目合法）并写 `REUSE-NNN` 记录（ledger 记录 basis/covers/记录人/时间/CR）；无效 → `ERR-EVID-041`。未提供则旧证据一律不可用于新设计（即使代码指纹与 HEAD 未变）。
  - 复用边界：CR 只改验收/设计而代码不变时，旧 functional EV 只有被显式 REUSE 且 covers 全部必需项才可参与；AC 新增但测试计划未补 TC/证据 → `covers` 无法满足当前 TC 集合 → 门禁仍阻断（与 M10 负例一致）。`impact="wording"` 仍生成新 DR（designHash 变），默认失效；若影响分析确认语义不变，必须走显式 reuse/说明，不能被"代码未变"自动豁免。
  - 状态迁移：旧 state 无 DR/II 且 `designConsistencyMode` 缺省 → legacy，旧证据只用指纹（现有测试通过），但进入 `enforced` 后旧证据不满足绑定；迁移由新需求创建或 CR 重提触发。`ChangeRequest` 可追加 `evidenceReuseIds`/`designRevision` 引用（审计）。
- 测试（M1）：① 只改设计/验收不改代码，旧 functional EV 未登记 reuse → 新设计下 gate 阻断；② 显式 reuse 覆盖全部必需项且指纹仍当前 → 通过且证据表标注复用；③ reuse 覆盖缺一项/依据为空/证据不存在/失败/旧指纹 → 阻断；④ CR 后旧证据不删除但不再计入门禁（审计可查）；⑤ 新增证据带新 DR、旧证据仍保留；⑥ legacy 旧 state 行为不变；⑦ `Evidence` 绑定字段缺失（enforced）阻断。

#### 4.6.2 M7：实现输入冻结

- `startDevelopment`：
  - 前置保持：role/lead session/stage development/git repo/clean/config 自检（E1 的基线安全子集仍适用）；新增：enforced 下必须存在当前 active DR 且与磁盘产物哈希一致（`currentDesignRevision`），否则 `ERR-DES-052` / 阻断；无 DR 的 hotfix 走 §4.6.3；
  - 写入 `ImplementationInput{ id: II-NNN, designRevision, designHash, packetVersion, testPlanHash(若已冻结), baseCommit: state.baseCommit, branch: state.branch, startedAt, startedBy }`，设置 `activeImplementationInput`；若存在已关闭的上一轮，新轮 id 递增（不覆盖历史）；`developmentStartedAt` 只表示当前轮开始时间；
  - CR 重开轮次：若 `developmentStartedAt` 为空但 `activeImplementationInput` 已关闭或存在 `baselineTriage.completed` 的历史轮次，则不复跑基线命令（避免把新实现当基线失败），仅重做配置自检并记录 `baselineTriage.reusedFromRound`；首次开发仍按 E1 基线白名单运行基线；
  - 热修/异常旧 state 兜底：无 active DR 的 hotfix（K9 的 hotfix-note 若已落地则 `packetVersion=hotfixNoteHash`，`designHash=sha256(hotfix-note+描述)`；否则 `designHash=sha256(requirement 描述)`，`legacy:true` warning）；旧 state 已有 `developmentStartedAt` 但无 II：`ensureImplementationInput` 在 gate/报告中合成 `II-legacy`（只在 legacy 允许，warning）。
- 证据/材料/报告携带：
  - `req_verify` 生成的 Evidence 写 `implementationInputId`（见 M1）；
  - dev-report 自动事实区（M3）显示 `implementationInputId/designRevision/designHash/branch/baseCommit`；`validateDevReport` 校验声明与当前一致；
  - code_review/test_code_review 评审材料 `buildReviewMaterial` 增加 `## 实现输入` 段（II/DR/hash/branch/base/diff 范围）；`reviewSubmit` 记录的 `ReviewSubmission` 加 `designRevision/implementationInputId`（可选，enforced 必填），`currentReviewHash` 已含 artifact+review scope；评审材料来源/hash 由 J6 统一；
  - 测试/GA 证据矩阵（I3）追加校验当前 II。
- 门禁：
  - `development`：`implementationInputBlockers`（存在 active II、designRevision==当前 DR、baseCommit/branch 匹配、未 closed）；证据选择器要求当前 II；
  - `code_review`/`test_code_review`/`testing`/`ga_analysis`：检查 II 未关闭、设计版本未变（`designInputBlockers`）；CR open 时阶段离开 development，回来后必须新 II；
  - 热修/legacy：无 II 只 warning；enforced 新需求阻断。
- 测试（M7）：进入 development 写 II；diff/dev-report/材料/证据带同一 II+DR；CR 打开关闭旧 II 并要求新 `req_dev_start`；新轮次跑基线被禁止重复（或仅配置自检），旧 `baselineTriage` 保留；热修无设计产物可启动（legacy/热修规则）且有 II；旧 state 合成 legacy II warning；篡改磁盘设计后 `ERR-DES-052`/`ERR-IMPL-040` 阻断。

#### 4.6.3 与 K11/H/I/OPT 的衔接

- `packetVersion` 字段在 K11 落地后由 ClarificationPacket 写入；未落地时为空（不伪造）。
- `testPlanHash` 读取 TODO 46 的冻结计划哈希函数（`frozenPlanHash`/`testPlanFrozenHash`），不复制哈希算法；未冻结时为空；testing/GA 要求若存在冻结计划则证据必须匹配。
- Evidence 字段/选择器与 H/I 的 Evidence v2 合并：`evidenceModel` 增加 `designRevision` 维度，`evidence-gates`/`evidence-select` 是唯一判定；H1/I1/I3 的阶段矩阵调用本设计的绑定判定，不各写一套。
- 与 OPT-05 状态迁移：新增 state 字段可选，读旧 state 不报错；新字段随 `withState` 原子写入；`DesignRevision`/`ImplementationInput` 的推进在锁内按 J4/OPT-05 的版本历史追加。

### 4.7 TODO 84：M2 + M3 + M8（内容级对账、自动事实报告、实现矩阵）

#### 4.7.1 M2：内容级对账

- `reconcile.ts`（文件级）保留；新增 `src/implementation-reconcile.ts`：
  - 输入：`DesignGraph`、`state`（含 `designChecks`/当前 II/证据选择器）、`codeDir`、`baseCommit`；输出 `ContentReconcileResult`：

```ts
export type ContentStatus = "complete" | "missing" | "partial" | "unverified" | "deviation" | "no-code-change";
export interface ContentReconcileItem {
  entryId: string; kind: "MOD"|"IF"|"UI"|"FIELD"|"FRAME"|"ERRBRANCH"|"STATE";
  expected: string[];                    // 必须实现的内容摘要（来自 schema/attrs）
  actual: Array<{ file: string; symbol?: string; line?: number; level: "ast"|"heuristic"|"file"|"runtime" }>;
  status: ContentStatus;
  reasons: string[];                     // 缺失/降级/待验证原因
  verificationLevel: "ast" | "heuristic" | "file" | "runtime" | "none";
}
export function reconcileDesignContent(state: RequirementState, graph: DesignGraph): { items: ContentReconcileItem[]; blockers: string[]; warnings: string[] };
```

- 检查项：
  - MOD：`入口/导出` 解析为 `symbol/route/command` 等，文件存在且解析器找到（AST 或启发式）；无 `入口/导出` 但有 IF 时按 IF 符号；无 IF 且非声明式（未写 `无独立入口：理由`）→ `partial`；MOD 路径为目录时在目录内搜索声明文件；
  - IF：从 `签名` 取符号名/参数（参数数量/名称；TS AST 时比较参数名/默认值/返回类型可判定部分，启发布式比较导出存在与名字），模块文件内未找到或签名参数数量不符 → `missing/partial`（`ERR-IMPL-003`）；错误分支：代码中错误码/错误类型字符串/throw/return 分支存在性由文本/ AST 检查（不可用则依赖 WB/DTC + 测试结果），缺失 → `partial`，并标记需运行证据；不把 grep 命中当行为证明，状态只到 `unverified`（需要测试结果），测试阶段的 `complete` 由 M6/M8 的 TC/运行证据补齐；
  - UI：在声明的 `文件`/交付文件列表中查 DOM 选择器（`#id`/`.class`/`[attr]`，CSS/HTML/JSX/模板字符串）；找不到 → `missing`；找到仅 `unverified`，最终 `complete` 必须由 M4 的 `SMOKE_UI_OK` 当前证据支持；
  - FIELD/FRAME：在生产端/承载/消费端声明的文件/符号/字段名中做存在性检查（静态 `partial`/`missing`），最终 `complete` 必须由 M6 三端运行时结果支持；静态有、运行时无 → `unverified`；
  - STATE/TRANSITION：P2 `所属模块` 对应 MOD 内存在状态/事件处理分支（启发式/ AST），最终由 WB/TC 执行证明；缺失 → `missing/partial`；
  - `no-code-change`：见 M8（矩阵/报告记录理由，不由文件存在性自动豁免）；
  - 非 AST/不支持语言（`level="file"`）：不因找不到符号就判 `missing`；`unverified` 并要求真实入口/运行时证据（M6/测试 TC 结果/评审 CR-20），不能仅以文件存在通过；`ERR-IMPL-002/003` 仅在能判定缺失时产生；降级写入 `reasons` 与矩阵。
- 阶段使用：`development` 出口要求无 `missing/partial`；`unverified` 允许并进入 code review 复核（由 CR-20/CR-19 检查）；`testing` 要求 `complete`（由运行证据补齐）；`ga_analysis` 复算同口径；`review-input.ts` 在 code_review 材料附 `ContentReconcileItem` 摘要（设计条目→实际文件/符号/级别/待验证），评审材料 hash/digest 由 J6 覆盖。
- 测试：文件存在但 MOD 导出缺失/IF 签名名不符/错误分支无实现/UI selector 缺失/契约端点字段缺失 → `missing/partial` 并阻断；有文件+AST 符号但无运行证据 → development 允许 `unverified`、testing 阻断（M8）；非 AST 语言降级不误报缺失但要求运行证据；仅文件存在不再给 `complete`；`layout.css` 存在但 selector 缺失阻断（M10）。

#### 4.7.2 M3：开发报告自动事实与校验

- `src/dev-facts.ts`：
  - `computeDevFacts(state)`（纯输入可测）：从 git 取实际变更文件清单（`git diff --name-status base..HEAD` + 检查工作区干净；含 rename/新增；按 `deliverables.ts` 分类标记排除候选）、当前证据（`state.evidence` 当前 II/DR，含 baseline 分离展示；引用 H/I 的 Evidence 有效字段）、代码指纹/HEAD/分支、模块行数/最大函数行数（文本解析；无 AST 时标注启发式）、changed files 的 import 边（轻量解析）、AGENTS.md 与 agents-guide 一致性（复用 `gates.agentsGuideBlocker` 逻辑，不复制）、构建配置事实（`state.config.commands`、package scripts、锁文件/工具链文件存在性）。
  - `compileDevReport(content, facts)`：在 `artifactAction` 调用 `validateArtifact` 前对 dev-report 执行：
    1. 在 §1 变更文件区、§2 证据区、§5 代码指纹区写入/替换自动生成区（模板新增标记）：

       ```
       <!-- REQ-AUTO dev-facts:START -->
       ...插件渲染...
       <!-- REQ-AUTO dev-facts:END -->
       ```

       enforced 下若作者手写内容在标记内会被插件覆盖，并以渲染后内容为准提交（返回提示）；无标记时在 §1/§2/§5 末尾追加/替换自动区并警告（legacy 不自动改写，保持旧文本校验）。
    2. 保留作者撰写的 `## 1.1 设计条目映射`（表：`设计条目`/`文件/符号`/`处理（实现/无代码变更/偏差）`/`说明`）、§3 功能自测、§4 已知问题、§6 提交、§7 架构与复用（7.1/7.2/7.4 等自动事实 + 作者权衡/复用清单/重复检查）、§8 构建与工具链。
  - `validateDevReportFacts(markdown, state, facts)`（在 `validateDevReport` 与 development/code_review 门禁调用）：
    1. 自动区与 `computeDevFacts` 深比较（当前 II/DR 下的事实哈希/字段），手改或过期 → `ERR-IMPL-013`；
    2. 每个实际改动的产品源码/共享配置/构建脚本文件必须出现在映射表（映射到已存在的 DesignGraph 节点，或 `处理=无代码变更` 仅用于设计条目本身无需改动且理由充分；产品源码未映射即 `ERR-IMPL-010`）或在 `## 1.2 排除清单`（`文件 | 类别（test/build/config/docs/generated） | 理由`）中且类别合法（`ERR-IMPL-011`；产品源码不能排除，测试/构建配置/文档按既有评审类别处理且需理由）；实际改动 ⊆ 映射+排除（报告生成侧自动列出所有文件，因此任何漏项/手改均被捕获）；
    3. 证据表逐行来自 `state.evidence` 并核对 `kind/exitCode/fingerprint/designRevision/implementationInputId`（与当前 II/DR、当前指纹一致；基线证据单列不计通过）；报告正文任意 `EV-NNN` 引用必须存在且通过相同校验，否则 `ERR-IMPL-012`；禁止不存在的 EV 编号（EV-999 负例）；
    4. 代码指纹/HEAD/分支/提交号与当前一致（`ERR-IMPL-014`）；报告声明的 `implementationInputId/designRevision` 与当前一致；
    5. 架构与复用事实区（自动生成的模块/依赖/AGENTS/配置摘要）与当前仓库一致（`ERR-IMPL-013`）；§7.3/§7.6 作者文本中的 `文件:行号`/符号引用经 `symbol-resolve` 校验，引用不存在文件/符号 → `ERR-DES-044/045`（与 L6 共用校验器）；未写复用清单时沿用现有 warning；
    6. 功能自测/构建证据声明与证据表一致（不要求额外手填指纹）。
  - 门禁：`gates.ts` development/code_review/testing 校验 dev-report 时传 `state`；`validateArtifact("dev-report", content, state)` 内部使用 `state`；旧测试调用 `validateDevReport(content)` 无 state → legacy 分支（只保留旧章节/EV 检查 + warning），`validateArtifact` 传入 state 时 enforced 使用自动事实校验。
  - 测试：报告漏报一个实际改动文件 / 手改自动变更清单 / 手改证据表 / 填写 EV-999 / 旧设计证据 / 伪造指纹/HEAD / 声称无代码变更但 diff 修改该文件 / 排除清单不含理由或试图排除产品源码 → 全部错误；正常报告自动填充后通过；legacy 旧报告不变。

#### 4.7.3 M8：实现矩阵（设计条目 × 实现 × 证据）

- `src/implementation-matrix.ts`：

```ts
export type MatrixStatus = "complete" | "missing" | "partial" | "pending-runtime" | "deviation-approved" | "deviation-pending" | "no-code-change";
export interface ImplementationMatrixRow {
  designItem: string; kind: "MOD"|"IF"|"UI"|"FIELD"|"FRAME"|"ERRBRANCH"|"STATE"|"NFR_RESPONSE";
  requiredContent: string[];                 // 必须实现/可验证的内容
  actual: Array<{ file: string; symbol?: string; entry?: string; level: string }>;
  diffEvidence: Array<{ file: string; fingerprint: string; status: string }>; // 由 git diff 生成，不手填
  testEvidence: Array<{ tcId?: string; wbId?: string; dtcId?: string; evidenceId?: string; kind?: string; exitCode?: number; result?: string }>;
  status: MatrixStatus; reasons: string[];
}
export interface ImplementationMatrix { rows: ImplementationMatrixRow[]; digest: string; blockers: string[]; generatedAt: string; designRevision: string; implementationInputId: string; }
export function buildImplementationMatrix(state: RequirementState, graph: DesignGraph): ImplementationMatrix;
export function implementationMatrixBlockers(state: RequirementState, matrix: ImplementationMatrix): string[];
```

- 行生成：来自 §3.1 图节点（MOD/IF/UI/FIELD/FRAME/ERRBRANCH/TRANSITION/适用 NFR 响应）+ `reconcileDesignContent` 的 actual/status + `reconcile` 文件级结果 + 测试计划/TC 映射（TODO 47/I6：TC→WB/DTC→TP；证据用 Evidence v2 选择器；运行时结果来自 M6/M4）。
- 状态与阶段（与 M9 顺序一致）：

| 阶段 | 矩阵要求 |
|---|---|
| development | 每行必须有 actual 或 `no-code-change`（理由 + 无该条目 diff）或有记录的 `deviation-pending`；`missing/partial` 阻断；`pending-runtime` 允许（功能测试可部分存在）；构建/单测/功能证据按现有门禁 |
| code_review | 代码评审人以矩阵为导航；`missing/partial` 阻断；`deviation-pending` 必须由评审人在 `req_review_submit` 的 `implementationDeviations` 中批准（批准后 `deviation-approved`，见下）或转 `changes_requested`；`pending-runtime` 允许但必须在评审意见中标注由 testing 验证 |
| testing | `pending-runtime` 不再允许：所有行必须 `complete`（TC/EV 通过，含契约 M6 三端、UI M4 逐元素）或 `no-code-change`/`deviation-approved`；否则 `ERR-IMPL-021` |
| ga_analysis | 复算矩阵并与 testing 相同；若代码/证据变化导致不一致，按 I4 staleReview 处理 |

- 实现偏离（结构化偏差批准）：
  - 开发在 dev-report `1.1` 映射中以 `处理=偏差` 记录（`设计条目`、`实际文件/符号`、`替代关系（替代条目 ID/路径）`、`理由`）；开发门禁允许 `deviation-pending`（不阻断，因为尚未评审），但矩阵/报告明确标出。
  - 评审批准：`req_review_submit(stage="code_review", implementationDeviations=[{designItem, actual, replacement, reason}])`（仅 code_review 评审人）；服务校验每个待批准偏差与 dev-report 记录一一对应、`replacement` 合法（存在节点/范围外文件需 scope 接受）、理由非占位；批准后写 `state.designDeviations` 与 `review.submissions[].implementationDeviations`，矩阵状态转 `deviation-approved`；未列入且未转 `changes_requested` → 评审提交/门禁阻断（`ERR-IMPL-042`）；`replacement` 必须在矩阵中形成替代条目映射（原条目 `deviation-approved`，替代条目正常验证）。
  - 人类裁决替代路径：若偏离影响验收语义，仍要求 `req_change`（设计更新）而不是仅评审偏差批准；偏差只用于实现方式等价替换且不改变设计可观察行为，评审人必须核对替代关系。
- `no-code-change`：仅当设计条目本身声明不需要代码变化（如复用现有实现/配置已有）且有理由；开发在映射表写 `处理=无代码变更：<理由>`，矩阵校验该条目路径/相关文件未被 diff 修改或修改属于其他条目（否则 `ERR-IMPL-043`）；不能把缺失的 MOD/IF 标成无代码变更（文件/符号必须存在，复用 existing 引用经 L6 验证）；评审 CR-19/CR-20 核对。
- 输出与消费：
  - dev-report 增加自动区 `## 1.3 实现矩阵（自动生成）`（表格列：设计条目 | 必须实现的内容 | 实际文件/符号/入口 | diff 证据 | TC/运行证据 | 状态），由 `compileDevReport` 渲染；作者不手写矩阵（手改 `ERR-IMPL-013`）。
  - `review-input.ts` code_review 材料追加"实现矩阵（摘要 + digest）"与偏差/无代码变更清单；testing/ga 材料/报告复核使用同一生成器（`deriveTestCoverage`/`buildImplementationMatrix` 复用图，不另写一份手工表格）。
  - 评审检查项新增 CR-19（报告自动事实/diff/证据一致、无未说明改动/无代码变更/偏差记录）、CR-20（设计条目级内容实现与设计一致，符号/签名/错误分支/selector/契约三端；降级/无 AST 时运行证据/评审接受记录）；测试检查项 TS-28（testing 矩阵全部 complete/已接受）；TS-26/TS-27 见 M4/M6。
- 测试（M8/M10）：矩阵覆盖 MOD/IF/UI/FIELD/ERRBRANCH/STATE；缺失/部分状态阻断；no-code-change 有理由通过、无理由或与 diff 矛盾阻断；偏差未批准在 code_review 阻断、评审批准后通过并显示替代关系；偏差改验收语义要求 CR；testing 存在 `pending-runtime` 阻断；手改 dev-report 矩阵区失败；legacy 旧 dev-report 不强制矩阵（warning）。

### 4.8 TODO 85：M4 UI smoke 逐元素与资源重算

- 证据协议扩展（保留现有四类标记与 `analyzeSmokeLog` 旧行为；enforced 新要求）：

```
SMOKE_HTTP_OK url=http://127.0.0.1:4321/index.html status=200 mime=text/html
SMOKE_PAGE_HTML_BEGIN sha256=<可选自报值>
<!doctype html> ...（页面的原始 HTML；≤512KB，超限报错可改用文件模式）
SMOKE_PAGE_HTML_END
SMOKE_ASSET_OK url=/assets/app.js status=200 mime=text/javascript bytes=1200
SMOKE_ASSET_OK url=/assets/app.css status=200 mime=text/css bytes=300
SMOKE_ASSETS_OK count=2
SMOKE_UI_OK id=UI-001 selector=#result visible=true action=click state=result expect=present
SMOKE_UI_NEG id=UI-001 selector=#error visible=true action=submit state=error expect=present result=ok
SMOKE_BROWSER_OK viewport=1280x800 interaction=click:#submit->state:result
```

- HTML 捕获与重算（`src/smoke-html.ts`）：
  - 插件从证据日志的 `SMOKE_PAGE_HTML_BEGIN/END`（或 `SMOKE_PAGE_HTML file=evidence/<EV>-page.html` 且文件在需求 evidence 目录内，按路径安全规则校验）提取 HTML，计算 `sha256(html)`；若行内自报 `sha256` 则必须一致，否则 `ERR-SMOKE-010`；插件把捕获 HTML 另存 `evidence/<EV>-page.html`（或已在 evidence 目录内）并写入 `Evidence.smoke.htmlHash/htmlBytes`；HTML 缺失在 enforced 下 `ERR-SMOKE-010`，legacy 仅 warning（旧夹具通过）。
  - 用最小确定性 HTML 解析器（不引入依赖）收集应请求资源：`<script src>`、`<link rel=stylesheet|preload|icon href>`、`<img src|srcset>`、`<source src>`、`<video/audio src>`、`<iframe src>`、内联 `<style>` 的 `url(...)`/`@import`、以及已列 CSS 资源的 `url(...)`/`@import`（递归一层，防循环）；URL 相对页面 URL 解析、去重、忽略 `data:`/`blob:`/`javascript:`；得到 `assetsRecomputed`。
  - 将 `assetsRecomputed` 与日志中 `SMOKE_ASSET_OK url=` 集合按规范化 URL 比较：任一应请求资源未被断言 → `ERR-SMOKE-011`；资源状态必须 200、MIME 非空、bytes>0（沿用）；`SMOKE_ASSETS_OK count` 必须等于重算的期望资源数（不是脚本自报明细行数；允许页面无外部资源时 `count=0`，与 TODO 38/E9 一致，但仍要求 `SMOKE_UI_*`/浏览器证据）；存在额外断言不计错但 summary 以重算集合为准；资源完整性不再依赖脚本自报数量。
- 逐 UI 元素断言：
  - 设计 UI 映射新增列 `关键操作`、`反例`（enforced；simple 设计同）；`ui-design.uiMappingRows` 解析 `selector`（DOM/CSS 列可写一个或 `|` 分隔的候选选择器，逐一匹配）、`states`（`状态`列按 `/`、`、`、`,` 拆分的关键状态）、`actions`（`关键操作`列如 `click:#submit->state:result` 或 `click`）、`counterexamples`（`反例`列如 `#error visible=true state=error after=submit-invalid`；无则 `反例：不适用：<理由>`）。
  - `analyzeSmokeLog` 新解析 `SMOKE_UI_OK`/`SMOKE_UI_NEG` 行：`id`、`selector`、`visible`（true/false）、`action`、`state`、`expect`（present/absent）、`result`（ok/fail；默认 ok）；与设计映射比对：
    * 每个设计声明的 `UI-NNN` 至少一条通过断言；`id` 不存在或未在设计中 → 错误；`selector` 必须匹配设计声明的候选选择器之一（规范化空白/引号）；`visible` 必须与 `expect` 一致（`expect=present` 时 `visible=true`，`expect=absent` 时 `visible=false`）；
    * 每个 `UI-NNN` 的每个设计声明状态 `state` 必须至少被一条断言观察到；`关键操作` 中每个 `action` 必须至少被执行一次（`action` 规范化匹配，如 `click:#submit` 与行中 `action=click` + selector 一致；设计 `关键操作` 可用 `click:#submit` 或 `click`）；
    * 关键状态/反例：设计 `反例` 声明的每个反例必须由 `SMOKE_UI_NEG`（或 `expect=absent` 的断言）覆盖；无 `反例` 时必须有 `反例：不适用：<理由>`（enforced），不能只做一次任意点击；
    * `SMOKE_BROWSER_OK` 必须存在且 `viewport=1280x800`（或按 E9 的既有要求）；`interaction=` 必须至少对应一个 `SMOKE_UI_OK` 的 action/state（不能只点无关按钮）；无浏览器按既有 `smoke:browser` 真人接受处理；有浏览器时缺少任一 UI/状态/反例断言仍阻断；
    * 若设计映射未声明某 UI 的字段合同（静态元素），该 UI 仍必须有可见性/状态断言（M2/M8 的 UI 行据此完成）；UI 文件/选择器缺失由 M2 的 reconcile 报错。
  - `Evidence.smoke` 摘要写入：`pageUrl/htmlHash/assetsRecomputed/assetsAsserted/uiAssertions/viewport/interactions`；`smokeEvidenceBlockers` 在 enforced 下调用 `analyzeSmokeLog`（返回新 errors）并附加 `ERR-SMOKE-010..014`；`ts-26` 检查项同步；评审材料/报告可看到逐 UI 摘要（供 code_review/testing）。
- 协议/模板/清单：P2 §3.2 UI 映射表、simple-design §11 更新列；dev-report smoke 提示/README/简报说明 HTML 捕获与 `SMOKE_UI_*`；检查项 P2-17/P2-19（UI 关键操作/反例）、CR-15 更新、TS-18/TS-26；`roles.js` designer-p2/reviewer persona 提示。
- 兼容：旧 smoke 日志（无捕获 HTML/无 UI 行）在 legacy 需求按旧协议通过（warning：建议升级）；enforced 新 UI 需求必须有捕获 HTML 与逐 UI 断言；非 UI 需求但含前端资源仍要求 HTML/资源重算（M4 负例），若需求无 UI 元素则 `SMOKE_UI_*` 不强制，但浏览器交互仍需至少一条且资源按 HTML 重算（`count=0` 内联合法）。
- 测试（M4）：HTML 引用 3 个资源但只断言 2 个 → 失败；自报 count 与重算不符/漏资源 → 失败；缺 UI-001 断言 → 失败；selector 不在设计映射 → 失败；只点无关按钮/`interaction` 不对应任何 UI action → 失败；声明状态未覆盖/反例缺失 → 失败；HTML 哈希不符/缺 HTML（enforced）→ 失败；纯内联页面 `SMOKE_ASSETS_OK count=0` 通过（浏览器证据仍必填）；legacy 旧日志通过（warning）；完整页面通过；evidence 摘要字段齐全。

### 4.9 TODO 86：M5 命令执行前后指纹与源码变化检测

- `src/evidence-integrity.ts`：
  - `captureRunState(state)`：`beforeFingerprint = codeFingerprint(codeDir, baseCommit)`、`beforeHead = head(codeDir)`、`beforeBranch = currentBranch`、`beforeDirty = !isWorkingTreeClean`（工作区状态可含未跟踪）；在命令**执行前**记录；命令后再次计算同样字段；
  - `runConfiguredCommands`（`dev.ts:92-156`）每条命令：
    1. 执行前 `before = captureRunState(state)`；
    2. 执行命令；
    3. 执行后 `after = captureRunState(state)`；
    4. 计算 `workspaceMutation`：用 `git status --porcelain -z`/`git diff --name-only` 对比前后（注意 A5.7 quotePath 修复沿用 TODO 41 的 `-z` 解析，不另写解析器），分类 changed files：
       - `source`：产品/测试源码、锁文件、构建配置等进入指纹的路径；
       - `snapshot`：快照文件（`*.snap`、`__snapshots__/**`、`snapshots/**`、`test/**/fixtures/**/expected*`，可在配置 `snapshotPaths` 扩展；默认模式集中在 `src/evidence-integrity.ts` 常量）；
       - `generated`：被指纹忽略/交付物规则判定为过程/结果产物的路径（构建输出、证据、docs 等）；仅此类变化不影响指纹，`stable=true`；
       - `mixed`：多类同时变化；
       - 命令自行 commit（beforeHead != afterHead）或切分支 → 额外记 `headChanged`；
    5. 写入 Evidence：`beforeFingerprint/afterFingerprint`（`fingerprint` 字段保持=after 以兼容旧消费者，但 selector/gate 用 before/after 完整性判定）、`beforeHead/afterHead`、`beforeDirty/afterDirty`、`workspaceMutation`、`stable: beforeFingerprint===afterFingerprint && beforeHead===afterHead && beforeBranch===afterBranch`；日志头部也写这些字段（审计）。
  - 判定（`evidenceRunIntegrityBlocker(ev, currentFingerprint)`，供 gates/H/I 选择器调用）：
    - `ev.stable === false` 或 `beforeFingerprint !== afterFingerprint` 或 `workspaceMutation.sourceChanged/snapshotChanged` 为 true：证据不能作为当前有效证据 → `ERR-EVID-050`（提示提交/回滚变更后重新运行；不自动改指纹为当前）；
    - `beforeHead !== afterHead` 或分支变化：`ERR-EVID-051`（命令自行提交/切分支，需重新运行并人工复核）；
    - `generatedChanged` 仅记录提示，不阻断（正常构建输出）；`snapshotChanged` 若快照文件被提交后指纹变化，旧证据自然失配，重跑后 stable 通过（符合"区分快照更新与正常生成输出"）；
    - 缺 `beforeFingerprint/afterFingerprint` 的 legacy 证据：按旧指纹判定 + warning（不追溯旧测试）；新证据必须写（enforced）。
  - 门禁集成：`gates.ts` 的 `evidenceFingerprint`/development/testing/GA 分支和 H/I 阶段证据矩阵统一先过 `evidenceRunIntegrityBlocker`；`defectRegressionLayeredBlocker`/`globalVerifyPreflightBlocker`（dev.ts）也拒绝不稳定证据；`req_verify` 返回增加提示"本次命令期间检测到源码变化（文件列表），该证据需复核/重跑"；如果命令修改了源码，`state.codeFingerprint` 更新为 after（保持与当前工作区一致），但证据 `stable=false`；不静默丢弃。
- 测试（M5/M10）：测试命令修改产品源码（故意 writeFile）→ evidence `stable=false`/`sourceChanged=true`，development/testing 门禁不得将其视为当前有效证据（且报告不能通过）；命令只写构建输出（被忽略的 output 目录）→ `stable=true` 且 `generatedChanged=true` 不阻断；命令更新快照文件 → `snapshotChanged=true` 且指纹变化（提交后需重跑），重跑稳定后通过；命令 commit/切分支 → `ERR-EVID-051`；legacy 证据无字段仍按旧规则通过（warning）；同一证据 after 指纹与当前代码不一致的既有检查保留；日志头含前后指纹/HEAD。

### 4.10 TODO 87：M6 契约生产—传输—消费运行时结果绑定

- 标准结果格式（测试/适配器输出到证据日志，插件在 `runConfiguredCommands` 后解析写入 `Evidence.contractResults`，原文在日志/结果文件，摘要进 state）：

```
REQ_CONTRACT_RESULT {"schemaVersion":1,"contractId":"FIELD-001","tcIds":["TC-002","TC-005"],"result":"pass","producer":{"file":"src/orders.ts","symbol":"createOrder","verified":true},"carrier":{"kind":"http-response","file":"src/orders.ts","field":"orderId","verified":true},"consumer":{"file":"src/ui.js","selector":"#result","symbol":"renderOrder","verified":true},"negative":[{"case":"carrier-missing","tcId":"TC-006","result":"pass"},{"case":"consumer-not-read","tcId":"TC-007","result":"pass"}]}
```

```ts
export interface ContractEndpointProof { file?: string; symbol?: string; field?: string; selector?: string; entry?: string; verified: boolean; observed?: string; tcId?: string; }
export interface ContractRuntimeResult {
  schemaVersion: 1;
  contractId: string;               // IF/FIELD/FRAME/UI 或 err:<IF>/<CODE>
  tcIds: string[];                  // 多 TC 可共享结果，但每个 TC 必须映射且通过
  result: "pass" | "fail";
  producer: ContractEndpointProof; carrier: ContractEndpointProof; consumer: ContractEndpointProof;
  carrierKind?: "http" | "function-call" | "frame" | "event" | "ipc" | "dom";
  negative?: Array<{ case: string; tcId: string; result: "pass" | "fail" }>;
  codeFingerprint?: string;         // 若输出则由插件校验；最终绑定以 Evidence 指纹为准
  designRevision?: string;          // 同上，可由插件绑定
}
```

- 解析与绑定（`src/contract-runtime.ts`）：
  - 从证据日志 `outputPortion` 提取 `REQ_CONTRACT_RESULT` JSON 行（或测试脚本写入 evidence 目录的标准 JSON 文件，路径协议与证据文件同规则；超长/畸形 JSON → `ERR-IMPL-030` fail-closed）；每条结果必须是合法对象、`schemaVersion=1`、`contractId` 存在于当前 DesignGraph 的契约节点（IF/FIELD/FRAME/UI + ERRBRANCH）；`tcIds` 非空且每个 TC 存在于当前冻结/已提交测试计划（TODO 44～49/I6），且 `tcId` 映射到结构化测试结果通过（JUnit/JSON/TAP 经 OPT-07 适配器解析到 `ParsedEvidence.cases` 或报告人工映射；无结构化结果时按 I1/I6 的映射规则，缺失即拒绝）；`result` 必须 `pass` 且该证据 `exitCode===0`、非 baseline、指纹当前、设计版本/实现轮次当前（M1/M7）。
  - `codeFingerprint`/`designRevision`：插件以 `Evidence` 的当前指纹/DR 为权威绑定；若结果行自报值存在且不一致 → `ERR-IMPL-033`；缺失可接受（由插件绑定）但写入摘要时补全；结果生成时的旧指纹不会因命令后代码变化而蒙混（M5 先校验稳定）。
  - 三端检查：对每个 contractId：
    * `producer`：`file` 必须存在于代码仓且为声明/实际设计实现路径；`symbol`/`entry` 若有必须解析存在（`symbol-resolve`）；`verified===true` 且（若有 `tcId`）该 TC 通过；仅文字自报不通过；
    * `carrier`：`kind` 非空且在枚举内；FIELD/FRAME 必须有具体 `field`（帧/响应字段名）或等价 `selector`；`verified===true`；carrier 节点须能对应设计中的承载/帧/字段；`carrier` 与 `producer`/`consumer` 不能只是同一纯函数构造调用（设计契约矩阵仍要求三端语义，M6 要求执行结果体现实际字段出现在 frames/响应中被读取）；
    * `consumer`：`file` + (`symbol` 或 `selector`) 存在；UI 合同 consumer 可为 UI 元素的 `selector`（与 M4 `SMOKE_UI_OK` 联动，UI 行的 runtime 证据可由 smoke 断言提供）；`verified===true`；
    * 负例覆盖：对 FIELD/FRAME/UI 合同，`negative` 至少覆盖 `carrier-missing`（帧字段缺失时消费失败）与 `consumer-not-read`（字段存在但消费端未读取时断言失败），或由设计/测试计划声明不适用理由并经评审（`ERR-IMPL-031` 用于缺三端证据，`ERR-IMPL-030` 用于格式）；对 IF 合同（函数调用）同样要求 producer/consumer + 错误分支负例；每个 error branch 的 runtime 结果可用 `contractId=err:IF-001/CODE` 或作为 IF 结果的 `negative` 条目，必须映射到 TC。
  - 门禁：`contractRuntimeBlockers(state, graph)` 在 `testing`/`ga_analysis` 必须为空（development/code_review 只做静态/报告提示，不提前要求全部运行时结果）；`testing` 与 I3 证据矩阵衔接：先过证据有效性（H/I/M1/M5），再逐 contractId 检查三端；缺任何 contractId 的通过结果 → `ERR-IMPL-031/030`；只在 Markdown 契约矩阵写了一行不再满足门禁；`review-input.ts` test_code_review 材料展示测试计划契约矩阵与运行时结果契约（不含实现说明，遵循隔离）；code_review 材料展示已存在的 contractResults 摘要（供导航）；dev-report 矩阵 `testEvidence` 列引用 `contractId` 结果。
- 依赖：L3 的父子类型与端点是前置；I6 的 TC 身份、OPT-07 适配器、TODO 45 的 TDP contract/error-boundary 来源共用；不新建第二套 TC 解析/映射。
- 测试（M6/M10）：字段有生产端但结果无 carrier/帧字段 → 失败；帧字段存在但 consumer 未读取/未 verified → 失败；result fail / exit≠0 / 旧指纹 / 旧设计版本 / 旧实现轮次 → 失败；contractId 不存在或非契约节点 → 失败；tcIds 空/未映射/结构化结果 failed/skipped → 失败；负例缺失 → 失败；只写 Markdown 契约矩阵无运行时结果 → `testing`/`ga_analysis` 失败；合法三端 + TC 通过 + 负例通过；IF 错误分支 runtime 结果缺少 → 失败；legacy 无契约结果的项目在迁移策略下按旧规则 warning（新需求强制）。

---

## 5. 模板、检查项、角色与阶段同步

### 5.1 检查项新增/调整（编号与既有预留协调）

既有其他设计预留：CL-17（TODO 45）、CL-18（H3/TODO 50）、P1-14/P2-14/SM-15（TODO 45）、P1-15/P2-15/SM-16（TODO 50）、TS-23/TS-24（TODO 45/48）、TS-25（TODO 50）。本设计从下一个编号起分配，**最终编号在合入前统一核对**，不重号：

| 清单 | 新增/调整项 |
|---|---|
| `design-p1` | P1-16 现状/复用结构化引用真实存在且级别/降级明示（L6）；P1-17 风险/DFX/NFR 响应结构化、状态图初态/终态/可达/终态迟到事件可判定（L5/L7）；调整 P1-03/P1-04/P1-05/P1-06 措辞；检查项从"关键词覆盖"改为结构化核对 |
| `design-p2` | P2-16 字段级契约完整性/错误模型/兼容迁移配置（L1/L9）；P2-17 契约父子/引用类型/端点完整无孤儿环；P2-18 代码现状与改造引用真实文件/符号（L6）；P2-19 状态细化与 P1 一致、白盒策略/无独立 WB 理由/开放问题全部解决（L5/L8/L11/L2） |
| `simple-design` | SM-17 路径/模块/开放问题/风险与 NFR 响应结构同口径（按简易模板裁剪）；SM-18 UI 映射关键操作/反例与交付路径完整（若 UI） |
| `code-review` | CR-19 开发报告自动事实与 git/state 一致；文件映射/排除/无代码变更/偏差记录完整（M3/M8）；CR-20 设计条目级内容实现与设计一致；降级/无 AST 时运行证据或评审结论齐全（M2/M8）；调整 CR-14/CR-15/CR-16 文案衔接 |
| `test-code-review` | TR-10 契约运行时结果输出/三端/TC 映射与错误分支负例（M6）；调整 TR-06 引用实现矩阵/契约运行时 |
| `test` | TS-26 UI smoke 捕获 HTML+资源重算+逐 UI/状态/反例（M4）；TS-27 契约运行时三端与 TC 结果（M6）；TS-28 实现矩阵 testing 出口全部 complete/接受（M8）；调整 TS-18/TS-14/TS-15 文案 |
| `clarification` | 不新增（本设计不修改澄清流程；NFR/UI 元素清单字段沿用） |

所有新检查项默认 `required: true, naAllowed: false`（依赖 J1 的 `required/naAllowed` 字段落地；J1 未落地时在文案中写明核心项不得 NA，并由评审流程约束）。评审清单/简报范围文字同步（`P1-01..P1-17`、`P2-01..P2-19`、`SM-01..SM-18`、`CR-01..CR-20`、`TR-01..TR-10`、`TS-01..TS-28`），`STAGE_BRIEFS`/`STAGE_BRIEFS_SIMPLE`/README/SPEC 更新；若 OPT-03 已落地改为 `spec/` 重新生成，不手改生成物。

### 5.2 模板改动清单

| 模板 | 改动 |
|---|---|
| `design-p1` | §3/§4 代码现状/复用引用表 + 工具/降级表；§5 初始状态/终态/异常超时重复事件声明、`非确定说明`；§6 风险/故障设计表；§7 DFX 七维度适用性表 + NFR-ID 绑定；§9 追踪矩阵改为图派生摘要（保持人读）；§11 UI 状态矩阵/示意沿用（L4 路径规则） |
| `design-p2` | §2 MOD 增加 `入口/导出`、`白盒测试策略`；§3 IF 增加 `可见性/错误模型/兼容策略/调用方式/承载/消费端`；§3.1 契约表父引用/三端；§3.2 UI 映射增加 `关键操作`、`反例`；§4/§5 代码引用表+工具/降级表；§6 主/异常/边界流程结构化表；§7 状态表增加 `所属模块`、`非确定说明`；§8 NFR/DFX 实现绑定 NFR-ID/MOD/IF/STATE/测量；§9 WB 增加 `反证`；§10 DTC 增加 `反证`；§12 兼容/迁移/配置/可观测性表；§13 开放问题表；§14 约束继承保持不变 |
| `simple-design` | §5 模块/文件表增加 `入口/导出`、`无独立入口理由`；§11 UI 映射增加 `关键操作`/`反例`；§12 验收口径/§13 约束沿用；新增 `## 15. 开放问题` 结构化表（置于 §14 之后，不重编号） |
| `dev-report` | §1 自动事实区（变更文件/设计条目映射/排除/实现矩阵）；§2 自动证据表 + 基线证据单列；§5 自动指纹/实现输入；§7 架构事实自动摘要 + 作者权衡/复用；§8 构建与工具链不变 |
| `test-plan` / `test-report` | 不新增主章节；契约接线/覆盖矩阵引用 DesignGraph/ImplementationMatrix 摘要；契约运行时结果引用/负例与 TC 映射（与 TODO 45/47 的 TDP/TD 列对齐）；报告引用实现矩阵 digest |
| 角色/persona | `roles.js:189` 统一 WB；designer-p1/p2 增加字段 schema、状态图、代码引用、错误模型、开放问题、DesignGraph 规则；reviewer-p1/p2 关注点分离与新增检查项；developer 增加实现矩阵/自动报告/偏差/实现输入说明；tester 增加 smoke UI/契约运行时/矩阵复核（只改 persona/简报，不扩权） |

### 5.3 阶段出口规则（收紧点）

| 阶段 | 本设计新增强制检查（enforced） | 说明/兼容 |
|---|---|---|
| `design_p1` | L1 相关 P1 字段（状态/风险/DFX/引用）、L6 引用校验、状态图初终态/达终态/终态迟到事件 | legacy 只 warning；P1 评审检查项 |
| `design_p2` | L1/L3/L5/L9/L10 全部 P2 字段、错误模型、兼容迁移配置、开放问题、契约父子/端点、状态一致、引用真实存在 | legacy 缺列 warning，非法路径/非法引用硬错误 |
| `development` | 设计版本 DR/II 匹配、M2 内容对账无 missing/partial、M3 报告自动事实校验、M5 证据稳定、M4 smoke（原规则+enforced 新协议）、M6 仅在证据存在时提示、M8 矩阵允许 pending-runtime | 旧 dev-report/旧 smoke/旧证据 legacy 兼容 |
| `code_review` | M2/M3/M8 通过、CR-19/CR-20 必查、偏差若存在需评审批准（提交中 `implementationDeviations`），M5 证据稳定；M4 当前指纹 smoke | 评审材料含矩阵/实现输入/引用校验摘要 |
| `test_design`/`test_code_review` | DesignGraph/TDP/冻结计划/TODO 45/47 既有规则 + 契约/UI/错误分支来源；契约运行时结果在 test_code_review 材料展示（不强制执行） | 与 TODO 44～49 共用 |
| `testing` | M2/M8 全部 complete（TC/EV 通过）、M4 逐 UI、M6 三端、M5 稳定、M1 设计版本/复用绑定、H/I 证据矩阵 | legacy 逐项 warning 兼容；新需求强制 |
| `ga_analysis` | 复算矩阵/契约/UI/证据绑定；旧轮次/旧设计证据不计；M8 同 testing | 与 I4 staleReview 联动 |
| `ga` | 不改变 GA 文档生成结构；记录实现输入/设计版本/矩阵 digest 供审计 | 由 ga.ts 读取 state |

`req_verify`（命令执行）：仍只允许开发/测试角色与既有阶段（`VERIFY_STAGES`）；新增记录 before/after（M5）与 designRevision/II（M1/M7）；验证前检查当前 active DR/II 匹配（enforced；不匹配则报错提示重新 `req_dev_start`/走流程），但不改变既有 `targeted/global` 分层（第 12/14/15 项）。

### 5.4 兼容与迁移

1. **模式判定**：`createRequirementState` 对新需求写 `designConsistencyMode: "enforced"`；旧 state 缺字段视为 `"legacy"`；`executionMode` 不变。legacy 规则：新字段缺失 → warning（不阻断），非法路径/非法引用/已存在注册表错误仍 error（安全不变量）；旧 smoke 协议/旧 dev-report 仅 warning。
2. **升级路径**：legacy 需求在 `req_change(open)` 后重新提交全部设计件（按新模板）或执行一次性迁移后，`designConsistencyMode` 切换为 `enforced`（由 lead 在 CR/迁移工具显式触发，状态字段记录，不可被角色工具静默降级）；升级时保留旧 artifact 历史（J4）、旧证据标"旧版本仅审计"（不物理删除）。
3. **旧夹具/测试**：既有 `test/*.mjs` 中大量 legacy 夹具需保留并断言旧行为（或按清单更新为 enforced 新夹具）；`test/design-implementation-reconcile.test.mjs`、`ui-smoke-gate`、`ui-design-deliverables`、`dev-architecture`、`design-coverage-gate`、`simple-mode-*`、`rules`、`lifecycle` 等按设计更新；新增测试见 §6.3。`package.json`/`lib` 构建脚本随源码重建（不新增依赖）。
4. **状态 schema**：新增字段全部可选，不 bump `schemaVersion`（或按 OPT-05 的迁移表一次性补默认值）；`withState` 锁内写入；`DesignGraph`/snapshot 为派生缓存文件写入 `.requirements/<id>/` 不进入 git 交付物；删除节点历史链由 J4 的 superseded 记录承接，本设计只写 `DesignRevision` 哈希链。
5. **不兼容变更提示**：IF 表格新增列/契约/UI 列在 enforced 下缺列报错并提示迁移；错误码 `[ERR-...]` 前缀不破坏现有文案断言（保留原中文并加前缀；若现有测试断言精确文案，按测试更新策略统一处理）。
6. **与 OPT-01/OPT-02/OPT-05/OPT-07/OPT-09**：DesignGraph 解析器接受 OPT-01 payload（唯一源）或 Markdown；错误码进入 OPT-02 注册表；状态字段随 OPT-05 迁移/归档；契约适配器复用 OPT-07；验证缓存 key 必须包含 `designHash`/II/证据选择器版本（OPT-09/F10），否则禁用缓存。与 E2：构建脚本/锁文件纳入 code_review 是评审材料侧前置，不改变本设计。

---

## 6. 实施顺序、PR 拆分与验收路线图（L12/M10）

### 6.1 依赖与顺序

L 方向（评审建议：**L1～L4 → L5/L6/L9 → L10 → L7/L8/L11**，本设计按依赖细化；L9 字段与 L1 同 PR）：

```
PR-DC-01 (TODO 78: L1+L4+L9) ──┬─▶ PR-DC-02 (TODO 79: L2)
                               ├─▶ PR-DC-03 (TODO 80a: L3+L5)
PR-DC-02 ──────────────────────┤
                               ├─▶ PR-DC-04 (TODO 81: L6)
                               └─▶ PR-DC-05 (TODO 80b: L10 DesignGraph，依赖 01/03/04)
PR-DC-05 ──▶ PR-DC-06 (TODO 80c+82: L7/L8/L11 结构/术语/评审深度)
```

M 方向（评审建议：**M1/M5 → M2/M4/M6 → M3 → M7/M8**）：

```
PR-DC-07 (TODO 83a/M1 + 86/M5) ──▶ PR-DC-08 (TODO 84a/M2 内容对账)
                                  ├─▶ PR-DC-09 (TODO 85/M4 smoke)
                                  ├─▶ PR-DC-10 (TODO 87/M6 契约运行时)
PR-DC-08/09/10 ──▶ PR-DC-11 (TODO 84b/M3 自动开发事实)
PR-DC-07/08/09/10 ──▶ PR-DC-12 (TODO 83b/M7 实现输入 + TODO 84c/M8 实现矩阵/偏差)
```

并行前置/关联（不在本设计实现，必须并行或先行）：

- **E1（TODO 32）** 基线安全子集、**E2（TODO 33）** 构建脚本/配置评审可见性、**E3/E4（TODO 34）** 注册表 fail-closed/精确匹配；
- **I 系列（TODO 58/59/60/61/62/64 与 H1～H8）**：证据选择器/TC/EV/阶段证据矩阵/red-green；本设计 M1/M4/M5/M6/M8 复用其选择器与 TC 映射；
- **J1/J6（J/K 设计）**：检查项 required/naAllowed、材料 digest 重算；**J8** 分支/工作区干净（与 M7/II 一致）；**K11** packetVersion、**K2/K3** 问题处置/可行性哈希；
- **OPT-01**（结构化 payload/渲染）、**OPT-02**（错误码）、**OPT-07**（适配器）、**OPT-09**（缓存 key 含 designHash/II）、**TODO 45/46/47**（TDP/冻结/TC 身份）。

### 6.2 PR 任务卡（每项含实现/测试/文档）

| PR | 对应 TODO | 改动（核心文件） | 验收（必须含正反例） |
|---|---|---|---|
| PR-DC-01 | 78（L1+L4+L9） | 新增 `design-schema.ts`/`design-paths.ts`/`design-contracts.ts`；改 `design-registry.ts`/`ui-design.ts`/`validation.ts`/`constants.ts` 模板/`reconcile.ts` | §4.1.4 全部；字段/路径/错误模型/兼容表；`lib` 重新构建；既有 legacy 测试保留 |
| PR-DC-02 | 79（L2） | `validation.ts` P2/simple 接入开放问题；模板 §13/§15；评审清单/材料 | 未解决/未回答/未 resolved/缺 acceptedItems/无问题"无"/正文待定不误伤/与约束表冲突 |
| PR-DC-03 | 80（L3+L5） | `design-graph.ts`（边规则初版）、`state-graph.ts`、registry/UI 解析、P1/P2 状态校验、模板状态列、TDP 状态来源衔接 | 类型错误/孤儿/环/端点空；状态图确定/可达/终态/迟到/非法离开/P1-P2 一致；合法通过 |
| PR-DC-04 | 81（L6） | `code-refs.ts`、`symbol-resolve.ts`、模板引用/工具表、P1/P2 清单与材料 | 文件/符号存在与缺失、新建/现有矛盾、降级记录、只写工具名失败、AST/启发式 level |
| PR-DC-05 | 80（L10） | `design-graph.ts` 完整化/派生/差异/快照；`design-registry` 适配；`review-input.ts` 图摘要；上游哈希 | 图派生一致、删除下游影响、上游哈希过期、payload/Markdown 深比较、registry 兼容形状 |
| PR-DC-06 | 80（L7+L8）+82（L11） | 风险/DFX/详细流程/兼容结构校验；`roles.js` WB 文案；P1/P2 检查项/简报；无 WB 豁免；评审关注点分离 | 关键词空壳失败、结构化表通过；WB 文案/语义；纯转发豁免通过、高风险豁免失败；双评审组合不变 |
| PR-DC-07 | 83（M1）+86（M5） | `design-revisions.ts`、`evidence-integrity.ts`、`types.ts`、`dev.ts`、`ga.ts`、`gates.ts`、evidence 选择器扩展 | CR 后旧证据失效/显式 reuse；before/after 指纹/HEAD/快照/生成输出/legacy |
| PR-DC-08 | 84（M2） | `implementation-reconcile.ts`、`reconcile.ts` 扩展、材料展示、CR-20 | layout.css 存在但 selector/导出/错误分支缺失阻断；非 AST 降级要求运行/评审证据；文件级对账保留 |
| PR-DC-09 | 85（M4） | `smoke-html.ts`、`smoke.ts` 协议扩展、UI 模板列、`dev.ts` 摘要、gates 检查、清单/文档 | 漏资源/缺 UI/错选择器/无关点击/缺状态反例/HTML 哈希/缺 HTML/count=0/legacy warning |
| PR-DC-10 | 87（M6） | `contract-runtime.ts`、`types.ts`、`dev.ts` 解析、测试/评审材料、`gates.ts` testing/GA、TR-10/TS-27 | 缺 producer/carrier/consumer/TC 失败/旧指纹/旧版本/负例；合法通过；仅 Markdown 不通过 |
| PR-DC-11 | 84（M3） | `dev-facts.ts`、`clarify.ts` artifact 编译、`validation.ts` dev-report、gates、材料、清单/文档 | 漏报/手改/EV-999/旧证据/伪造指纹/无代码变更/diff 矛盾；自定义自动区；legacy 不变 |
| PR-DC-12 | 83（M7）+84（M8） | `implementation-matrix.ts`、`design-revisions` II、`dev.ts` start/verify、`review.ts` `implementationDeviations`、`gates.ts`、`review-input.ts` | II 写入/CR 新轮次/旧 II 证据阻断；矩阵/偏差批准/拒绝/no-code-change/pending-runtime/testing 完成；热修/legacy 兜底 |

每个 PR 完成后须运行（实施时，不在本设计阶段执行）：`npm run check`（build-lib + gen-patch + 全量 `node --test`），新增测试文件建议：
`test/design-field-contracts.test.mjs`、`test/design-paths.test.mjs`、`test/design-error-model.test.mjs`、`test/design-open-questions.test.mjs`、`test/design-state-graph.test.mjs`、`test/design-code-refs.test.mjs`、`test/design-graph.test.mjs`、`test/design-review-depth.test.mjs`、`test/design-revision-evidence.test.mjs`、`test/evidence-run-integrity.test.mjs`、`test/design-implementation-content.test.mjs`、`test/smoke-ui-elements.test.mjs`、`test/contract-runtime.test.mjs`、`test/dev-report-facts.test.mjs`、`test/implementation-input-matrix.test.mjs`；并更新既有夹具（§5.3）。

### 6.3 正反例验收清单（L12 + M10 原文项逐条覆盖）

#### L12（6 组，全部为阻断/通过双断言）

1. **空字段**：MOD 空路径/职责；IF 空签名/入参/出参/错误码；WB/DTC 空步骤或预期 → 全部 `ERR-DES-001..005` 阻断；完整行通过。
2. **类型/父子/端点**：IF→FP 类型错误、FIELD 挂错 IF、UI 引用不存在 FIELD、契约端点为空 → 阻断；正确 MOD/IF/FIELD/FRAME/UI 链通过；环/孤儿/误用 kind 阻断。
3. **路径**：`Dockerfile`/`.nvmrc`/目录/`Makefile` 进入交付清单并参与对账；`../x`、绝对路径、`a/../b` 必须显式报错且保留原始路径，不得消失或清洗；占位路径在 enforced 报错。
4. **开放问题/可行性**：P2 开放问题未解决/关联 Q 未答/ESC 未 resolved 仍尝试进入开发 → 阻断；正文普通"待定"不触发结构化门禁；feasibility 变 not_feasible/conditional 变化（K3）阻断（关联到 K 设计，本设计校验开放问题引用失效/重新提交）。
5. **状态图**：重复/冲突迁移（无说明）、不可达状态、无终态、死路、终态被迟到事件覆盖/非法迁出、P1→P2 next 改变 → 阻断；带循环可达终态、显式非确定说明、终态自环无操作通过。
6. **真实代码引用**：引用不存在文件/符号 → `ERR-DES-044/045` 阻断；只写 `grep`/`codegraph`/`read` 或"调用方/影响面"关键词不通过；工具不可用但合法引用+降级记录通过（warning）；`new`/`existing` 矛盾阻断。

#### M10（6 组）

1. **CR 只改验收不改代码**：旧 functional 证据未在 `req_change(close, evidenceReuse)` 登记 → 新设计门禁阻断；登记并覆盖全部必需 TC/项且指纹当前 → 通过且报告标注复用；仅改验收新增 TC 未覆盖 → 仍阻断。
2. **有文件无实现**：`layout.css` 存在但缺声明布局选择器、接口文件存在但无声明导出/错误分支 → M2/M4/M6/M8 阻断（不同阶段按矩阵状态）。 
3. **开发报告造假**：漏报实际改动文件、填写不存在的 EV、伪造指纹 → `ERR-IMPL-010/012/014` 阻断；插件自动生成报告后通过。
4. **smoke 不完整**：HTML 引用的资源少断言一个、缺 UI-001 断言/选择器不符、只点击无关按钮、缺关键状态反例 → `ERR-SMOKE-010..014` 失败；完整协议通过（含内联 `count=0` + 浏览器）。
5. **命令改源码**：测试/构建命令执行中修改产品源码，before/after 指纹或 `sourceChanged` 不一致 → 该证据不得视为当前有效（`ERR-EVID-050`）；稳定复跑通过；仅生成输出（ignored）不误报；更新快照后重跑稳定通过。
6. **契约缺端**：字段有生产端但无 carrier/帧字段、帧存在但消费端未读取 → `ERR-IMPL-031`（以及无 TC 通过/负例缺失相应码）阻断；三端 + TC + 负例通过。

#### 补充正反例（M1/M7/M8/M3/M4 边界）

设计产物被手改（未走 `req_artifact`/CR）→ `ERR-DES-052`/`ERR-EVID-040` 阻断；证据绑定旧 II/已关闭轮次 → `ERR-EVID-052`/`ERR-IMPL-041` 阻断（CR 打开关闭旧 II、重新 `req_dev_start` 后新证据通过）；同一 `EV` 复用给多 TC 保持 I1/I6 映射规则（契约结果 `tcIds` 同映射）；无代码变更条目理由充分且无该条目 diff 通过，缺失/矛盾/用于缺失实现阻断；偏差经 code_review 评审人批准后通过并记录替代，改验收语义不走 CR 仅偏差批准阻断；旧 state/旧报告/旧 smoke/旧设计件在 legacy 下 warning 通过，新需求 enforced 全部强制。

---

## 7. 风险、权衡与明确取舍

### 7.1 L5 状态图解析的确定性（取舍：结构化声明优先，legacy 推断仅兼容）

- 风险：状态名/事件是自由文本，`初始状态/终态` 声明可能与表格不一致；P2 守卫变更的文本比对可能误判。
- 取舍：enforced 要求显式 `初始状态`/`终态`/`异常超时重复事件` 声明，解析只用这些声明+表格值（名称去空白精确比较）；不猜"失败/完成"等词。守卫一致性对 `无守卫：理由` 精确匹配，对具体守卫采用规范化 token 包含 + 标注"由评审最终核对"，不为文本相似度编写模糊 AI 判定。legacy 才由入度/出度推断初终态并 warning。非确定迁移允许但必须有守卫+说明并进入评审项，不能自动放行。

### 7.2 L6/M2 的 AST 降级（取舍：插件自验证分级，不以工具名取胜）

- 风险：本插件零依赖，语言多样；引入 TypeScript 解析会增加体积/兼容成本。
- 取舍：`symbol-resolve.ts` 做三级能力：项目可选 TS 编译器 AST（仅当 `codeDir` 可解析到 `typescript`，不增加插件依赖或下载）、内置启发式（导出/声明/路由文本扫描）、文件级。AST 不可用时不把"找不到符号"误报为缺失；明确 `level=heuristic/file` 和 `degraded`，把行为证明交给运行时证据（测试 TC/契约/UI smoke）与评审检查项；评审材料展示验证级别。绝不把 `grep` 字符串命中视为行为证明，也不让插件自己吞掉验证错误。风险是启发式误报/漏报，用正反例与"降级不自动通过"控制。
- 权衡：无法 AST 的项目需要更多运行时/评审成本；但这是评审 L6/M2 明确要求的安全边界（宁可多证据，不可假通过）。

### 7.3 L10 迁移成本（取舍：双轨、分阶段、只在新需求/CR 强制）

- 风险：现有大量 legacy 测试夹具与旧需求文档没有新增列；一次性全量改模板/夹具成本高，可能引入回归。
- 取舍：不一次性重写所有旧需求；`designConsistencyMode` 分 legacy/enforced，旧需求保留 legacy 行为（仅非法路径/引用等安全不变量直接阻断），新需求 enforced；legacy 需要新能力时通过 CR 重提全部设计件切换；`buildDesignRegistry` 保持旧返回形状，减少调用点改动；DesignGraph 逐阶段接入（先边/状态，再派生，再报告/矩阵）。旧测试夹具在对应 PR 中更新并保留 legacy 断言；不破坏 `lib` 构建。
- 风险：图派生缓存/状态增长；DesignGraph 快照写 `.requirements/<id>/` 生成文件（不提交 git），state 只存 DR/摘要；OPT-09 缓存 key 包含 `designHash`/II，避免脏读。

### 7.4 M4 smoke 的 HTML 获取方式与信任边界（取舍：捕获 HTML 行内块，可选证据目录文件；能力边界明示）

- 风险：真实服务可能在 smoke 命令结束后关闭，插件无法自行再 GET；`req_verify` 的 shell 运行环境没有注入需求目录环境变量；脚本若伪造 HTML 仍可欺骗（与伪造测试输出同级）。
- 取舍：协议要求 smoke 脚本输出 `SMOKE_PAGE_HTML_BEGIN/END`（501KB 上限）或写入需求 evidence 目录（路径安全校验）；插件从捕获 HTML 重算资源集合与哈希，并与页面 URL/服务日志/MIME 交叉校验；不引入插件网络请求（避免沙箱/服务生命周期依赖与额外安全面）。信任边界：脚本/项目测试脚本本身是可信执行体；插件保证的是"资源清单和 UI 断言不能由脚本自报数字/摘要蒙混"，不能防止脚本伪造测试结果本身。该残余风险写入 README/AGENTS；未来可在 Host shell 服务支持 env 的情况下增加 `REQ_EVIDENCE_DIR` 注入。

### 7.5 M3 自动渲染与作者补充边界（取舍：自动区不可手改，叙述区归作者）

- 风险：自动覆盖作者内容可能丢失信息；证据在报告提交后新增导致报告"过期"。
- 取舍：只自动生成事实区（变更文件、证据表、代码指纹、实现矩阵、架构事实摘要），标记 `REQ-AUTO` 边界；作者在 `1.1` 设计条目映射/排除、§3/§4/§6/§7 权衡/§8 撰写说明，手写事实区会被覆盖或 `ERR-IMPL-013`。证据表以**提交时当前 II/DR** 的 state.evidence 快照为准并记录 `devReportFacts`；后续测试证据不要求回写 dev-report（testing 用 test-report/矩阵实时重算），避免门禁因后续新增 EV 误伤；若代码/设计版本变化，报告自然需重提。若后续 requirements 要求报告"截至最新"可显式重渲染。

### 7.6 M2 无 AST 项目的替代证据（取舍：运行时 + 评审，不降级为文件存在）

- 风险：对于不支持语言/无 AST 项目，插件不能静态证明导出/签名/分支；可能成为规避点。
- 取舍：M2 的状态分层：`unverified` 不当作 `complete`；development 允许 `unverified` 但 code_review 必须由评审人按 CR-20 核对（可查看材料中的文件片段/引用验证摘要）；testing 必须由 TC/EV 运行时证据补齐（且无 AST 时按 I6/契约结果/UI smoke 映射）；`no-code-change`/`deviation` 需显式批准，不能靠文件存在。若无法提供运行证据（如纯声明式数据模块），须写明理由并由评审检查项确认。

### 7.7 其他实施风险

| 风险 | 缓解 |
|---|---|
| 新检查项与 J1/H/I 设计编号冲突 | §5.1 预留协调；合入前统一核对 `CHECKLISTS`/简报/测试计数；不同文档 PR 按 01→… 顺序合并或同批更新 |
| 错误码 `[ERR-...]` 前缀破坏既有精确文案断言 | 采用"保留原中文+前缀"；在相关 PR 同步更新测试；legacy 旧路径不改变文案或只在 enforced 加前缀 |
| 证据复用被 lead 自批（类似 J2） | reuse 必须写 `basis`/`covers` 且带 CR/影响分析引用；进入评审材料，code_review/testing 评审人/测试复核可见；必要时（高风险）要求真人 `acceptedItems`；不把 reuse 作为默认路径 |
| `M1` 与 `M7` 分两个 PR 造成实现输入字段先行/后行不一致 | PR-DC-07 先写 DR/证据绑定；PR-DC-12 加 II 字段时保持可选并让选择器兼容（无 II 时 evidence 只用 DR）；同一 `design-revisions.ts` 维护 |
| 报告自动事实依赖 git/工作区干净（J8/E2） | M3 在 dirty 时明确标注不完整/阻断（由 J8 分支干净策略控制）；与 TODO 33 同步 |
| 夹具/测试大面积更新成本 | 新测试文件独立；旧夹具按 legacy 分支保留；每个 PR 只更新直接相关夹具，最后统一跑 `npm run check` |
| 性能（重复图解析/符号扫描/资源解析） | OPT-09 缓存 key 含 `designHash`/II/解析器版本；单次调用内 memo（沿用 B1 方向）；HTML/符号扫描设大小/文件数上限并 fail-closed（防 DoS/误判） |

---

## 8. 与已有设计/TODO 的关系及不做项

| 关联项 | 关系（复用/对接） | 本设计不重复的内容 |
|---|---|---|
| K11 ClarificationPacket | `DesignRevision.packetVersion`/`ImplementationInput.packetVersion`/`Evidence.packetVersion` 字段消费；`designHash` 仍由本设计定义 | 不定义 packet 结构/冻结流程；不重做问题处置 |
| K2/K3 | 开放问题关联 Q 的 `disposition`、可行性哈希变化阻断在链接校验中引用 | 不重写问答模型/可行性解析 |
| H1/H2/H3/H4/H5/H7 | NFR-ID 响应绑定（L7）、零适用（H3 不要求响应）、测量方式/证据（H5）、复用统一证据选择器、`testPlanHash`（TODO 46） | 不定义 NFR-ID 命名/证据 v2 字段/测量 JSON；只加设计响应与绑定 |
| I1/I3/I4/I6/I7/I9 | TC 身份/EV 有效性/阶段证据矩阵/评审后变化/证据执行者/red-green 复用；M1/M4/M5/M6/M8 只用其选择器/映射 | 不复制 EV→TC 规则、不重做阶段证据矩阵、不建立第二套 TC 扫描器 |
| TODO 44～49（测试设计隔离） | `test-plan`/TDP/冻结计划: 设计侧 TDP 来源增加状态/风险/NFR 响应/契约错误分支；`testPlanHash` 供 M1；`req_test_basis` 材料包含 DesignGraph 摘要/开放问题/引用校验（由 TODO 44 材料通道产出） | 不重定义 TDP/冻结/隔离角色/材料分页 |
| TODO 50（零适用） | `NFR` 节点/响应：零适用时不要求 NFR 响应/证据；不适用类别理由仍校验（L7 表） | 不重做挑战问句/确认流程 |
| OPT-01 | DesignGraph 可消费 payload；Markdown/payload 深比较（F4）；`dev-report` 结构化 payload 兼容 | 不重写渲染/信封/版本 |
| OPT-02 | 错误码注册表接入；`issue-codes.ts` 在未落地时集中常量 | 不重定义错误码体系/严重级别 |
| OPT-05/09 | 状态字段迁移、锁内写入、缓存 key（designHash/II/依赖项） | 不重做锁/迁移/归档 |
| OPT-07/08 | 契约运行时结果复用 JUnit/JSON/TAP 适配器；批次/缺陷分层不加码（第 12/14/15 项） | 不重写适配器/批次 |
| E1/E2/E3/E4/E5/E6/F4/F5/F8/F10 | E1 基线子集与 M7 重开轮次协调；E2 构建脚本可见性为 CR-18/材料前置；E3 注册表 fail-closed 与本设计一致；F4 深比较；F8 报告版本/哈希（本设计 dev-report 自动区亦带 digest） | 不修改其既定修法，只在其上消费 |
| J1/J4/J6/J8 | 检查项 required/naAllowed、历史追加不删、材料 digest、分支/工作区干净 | 不重做授权/确认链/历史模型 |
| M9（开发硬门槛顺序） | 按"实现输入冻结 → 实际 diff 对账 → 真实命令验证（before/after）→ 自动生成交付事实 → 评审与测试复核"编排 §6 顺序与 §5.3 阶段出口 | 本设计只定义各步校验；不改变 stage 状态机 |
| 非目标（明确不做） | 不把关键词计数换成更多关键词；不新增评审人/阶段；不要求所有语言 AST；不做 AI 自动补全设计/测试；不修改第三方内容/依赖；不把证据物理删除；不以文件存在性作为实现完成依据 | — |

---

## 9. 结论

本设计把 L/M 两节从"有表格、有 ID、有文件"推进到"**结构化事实源 + 插件重算 + 设计与实现两个版本绑定 + 逐条目可验证**"：

- 设计侧：L1/L4/L9 给 MOD/IF/WB/DTC 与错误模型/兼容迁移配置建立字段级契约和显式路径错误模型；L2 堵住开放问题旁路；L3/L5/L7/L8 把契约父子/状态图/风险响应/WB 语义做成可判定结构；L10 用 DesignGraph 统一派生、差异和上游哈希；L6 把现状/复用分析绑定到真实代码引用；L11 保留双评审并按风险分配 WB 深度。
- 实现侧：M1/M7 让每条证据绑定设计版本与实现轮次、CR 必须显式复用；M5 证明证据执行期间代码稳定；M2 从文件对账升级为内容对账并显式降级；M4 用捕获 HTML 重算资源并逐 UI 元素断言；M6 用标准运行时结果证明契约三端；M3 自动生成开发事实；M8 以实现矩阵作为 dev-report 主体、代码评审导航与 testing 复核来源。
- 兼容与顺序：全部以 legacy/enforced 双轨落地；L 路按 L1～L4→L5/L6/L9→L10→L7/L8/L11，M 路按 M1/M5→M2/M4/M6→M3→M7/M8 的 PR 拆分实施，正反例见 §4/§6.3（L12、M10 全部覆盖），并与 E/I/H/J/K/OPT 既有设计对接、不重复造轮子。
