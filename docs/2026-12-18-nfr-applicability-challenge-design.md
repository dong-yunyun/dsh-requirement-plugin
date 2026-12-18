# NFR 零适用例外与可挑战结论设计（NFR-APPLICABILITY-CHALLENGE）

- 文档状态：设计完成，待实施（2026-12-18）；**2026-12-18 r2 修订：保留已确认 H3 口径，新增「独立成本评估（实施前置）」，全量实现前先做成本评估/试点（§4.7、PR-0）**
- 修订记录（2026-12-18 r2，用户最新评审）：**H3 可以按已确认口径保留，但应单独做成本评估**——已确认的「允许零适用 + 16 类逐类判定 + 独立挑战全部 upheld + 结构化确认 + 绑定交付件哈希/版本可失效 + 零适用只免至少一个适用指标与 nfr 证据」全部保留不变；在全面实现前增加独立成本评估（可试点/量化），评估结果决定实现深度/交互形态/是否分档；不改变已确认原则，未经再次确认不得取消核心要求；成本评估结论由独立评审/真人确认，不由主控/AI 自我批准（§4.7、§5.1、§6.1、§7 PR-0、§8 F 组、§9、§10 同步）。
- 适用仓库：`dsh-requirement-plugin`（Host bundle；`src/*.ts` → `lib/*.js`，`index.js` 为 Host 适配层，`roles.js` 为角色/preset 数据）
- 关联待办：`TODO.md` 第 50 项（承接第三轮评审 `third-review-todo.md` 的 **H3**；衔接 H1/H2/H4/H5/H7、I3、第 15/34 项与 OPT-01/02/03/08/09）
- 关联设计：`docs/2026-12-18-plugin-optimization-design.md`（OPT-01 结构化交付件、OPT-02 错误码、OPT-03 单一来源生成、OPT-09 缓存）、`docs/2026-12-18-test-design-isolation-design.md`（TDP 的 `nfr` kind、TS/TR 编号预留；本设计只定义互操作字段，不重写其实现）
- 兼容基线：第 1～13 项已完成行为与 H3 实施前所有**在途需求**（无新 state 字段）行为不变；第 14～18、19～30、31～43、44～49 项仍按各自 TODO/设计推进。本设计**不新增 Stage、不新增交付件 kind、不新增工具**，只扩展交付件表格、评审提交字段、state 与校验/门禁
- 命名约定：错误码沿用 OPT-02 的 `ERR-<域>-<3 位数字>`，本设计新增域 `NFR`（须在 OPT-02 的 `IssueDomain` 中追加 `"NFR"`；`ERR-NFR-001` 与 H2 的实体 ID `NFR-001` 形态不同，**不占用交付件实体 ID 命名空间**：`REQ/FP/TP/MOD/IF/WB/DTC/FIELD/FRAME/UI/NFR/NFRQ/TDP/TC/SUP` 均不加 `ERR-` 前缀）。挑战问句库键为 `NFRQ-<两位类别序号>-<序号>`（如 `NFRQ-01-1`），是**问句标识**，不是 NFR 指标实体 ID
- 读者：直接开工的工程师/Agent。文中文件名均为仓库相对路径，行号基于 2026-12-18 复核

---

## 0. 决策摘要（TL;DR）

1. **允许零适用 NFR，但结论必须可挑战**：16 个标准 NFR 类别**逐类**给出 `适用`/`不适用` 结论（标准与简易模式都 16 行齐全）；每个「不适用」必须有**影响面**（为何该风险面在本需求中客观不存在）、**可核查依据引用**、**反证/再评估触发条件**；占位（无/暂无/不需要/不涉及/待定等）或过短空泛理由一律 error。
2. **独立挑战、不能自证**：由澄清评审/简易评审的必需评审人（均为 `req-quality-reviewer`）按类别使用问句库逐类质询，评审提交结构化字段 `nfrApplicabilityChallenges`（每类：问句/答辩/裁定 `upheld`|`overturned`/理由）与 `nfrApplicabilityConfirmed`。零适用通过 = 16 类全部挑战完成且全部 `upheld` + 评审人显式确认 + 结论绑定交付件哈希/版本 + 无未消解的触发命中；缺任一项 error，评审不能批准。
3. **需求显著特征一致性预检**：从需求/设计文本与结构信号（界面、外部接口/网络、持久化、隐私/敏感数据、并发/定时、部署/迁移、多环境/多语言、构建依赖、代码变更等）推定适用类别；命中但判不适用需**更强的机制级理由**，并经挑战维持，否则 error/评审推翻。
4. **零适用只免除「至少一个适用指标 + nfr 证据」，不免除其他验证**：功能验收、build/unit/functional/smoke、DFX 定性审查、架构/可测试性评审、残余风险登记照旧；可维护性/可测试性等由评审/结构测试覆盖，不能简单写「不适用」。
5. **结构化留痕 + 自动失效**：state 保存 `nfrApplicability` 记录（16 行行数据 + 挑战记录 + 确认人/时间 + 交付件哈希/版本 + schemaVersion + 预检快照）；交付件变更、CR、范围变化、预检新命中或评审推翻都会使旧结论失效并需重新挑战。评审材料、测试计划/报告、GA 文档、`req_status`/brief 可见结论与确认记录。
6. **优先级分级纳入本设计**：适用行必须给出 `release-blocker` / `required` / `observational`；阈值与级别由需求提出人或评审确认（`nfrPriorityConfirmed` + CL-18/SM-16），设计者不得自行补写。H3 只负责元数据、确认与接口；具体证据门槛由 H1/H4/H5/H7 消费。
7. **兼容旧需求**：`state.nfrApplicabilityMode` 缺省（旧 state/未启用）= `legacy`，H3 前行为与输出逐字不变（仅可给一条提示）；`createRequirementState` 对新需求写 `"enforced"`，新需求严格。旧 NFR 表在 legacy 下仍走旧规则。
8. **错误码**：`ERR-NFR-001..014`（本设计）、`ERR-REV-030/031`（评审提交侧）；**2026-12-18 修订**：`ERR-NFR-015..017` 用于成本评估/试点/抽样违规，`ERR-NFR-018..019` 预留（后续 H3 修订/缺陷证据交互）；`020..029` 预留 H1，`030..039` 预留 H2，`040..049` 预留 H4/H5/H7。
9. **独立成本评估是实施前置（2026-12-18 修订；H3 口径保留，单做成本评估）**：已确认口径不变（允许零适用 + 16 类逐类 + 独立挑战全部 upheld + 结构化确认 + 绑定/失效 + 零适用只免「至少一个适用指标 + nfr 证据」）；**全量开发前先做独立成本评估/试点**（PR-0），量化每零适用需求评审工作量（16 类挑战问题/轮数/耗时）、评审人与作者轮次/agent token/turn 成本、模板填写/确认成本、误判/被推翻率、遗漏适用 NFR 的漏检率、门禁阻塞时长、维护成本及与 H1/H2/H4–H8 的实现/使用成本；对比实现选项（完整 16 类逐项挑战 / 自动预检+抽样分级挑战 / 按风险规模分档但仍 16 类全覆盖确认）；产出《成本评估报告》与 go/no-go/调整方案；**不由主控/AI 自我批准**（独立评审+真人确认）；试点开关默认不降低安全要求（默认 `full`，见 §4.7、§6.1）。

---

## 1. 背景、H3 决策口径、目标/非目标与设计原则

### 1.1 背景与 H3 原建议

当前 NFR 靠一张 Markdown 表同时承载「类别适用性 + 指标 + 目标值 + 测量方法 + 理由 + 优先级」，并且标准模式强制「至少 8 行 / 6 类 / 至少一个适用指标」，简易模式强制「至少 4 行 / 4 类 / 至少一个适用指标」。其结果是：

- 纯本地、一次性、低风险需求被迫编造「响应时间 < 100ms」等无意义指标，后续又被 `nfr` 证据门禁牵着走，形成「先造指标、再造证据」的循环；
- 「不适用」行只需理由 ≥2 个非标点字符（`src/validation.ts:1360-1366`、`:2058-2062`），没有影响面、依据与反证条件，评审也不需要独立挑战；
- 优先级只被记录（`适用性/理由` + `优先级` 列），不参与确认；`P1`/`P2` 这类优先级不是分级语义，设计者可自行填写；
- 没有「结论绑定交付件、变更自动失效」机制，零适用若实现成「把表删掉就通过」就是静默放宽。

第三轮 H3（`third-review-todo.md:271-276`）建议：16 个类别只做适用性快速审查；每个适用类别才需要详细指标；允许「全部不适用」，但要求逐类具体理由并由澄清/简易评审人显式确认；标准与简易模式详略可不同，但「可以零适用」的语义一致；区分 `release-blocker` / `required` / `observational`，阈值与级别由提出人/评审确认。

**用户已接受的修订口径**：允许零适用，但前提是**零适用结论本身能经得起挑战**（不是默认省略/静默放宽）。本设计即按此口径落地。

### 1.2 现状定位（基于 2026-12-18 源码复核）

| # | 现状 | 位置 |
|---|---|---|
| 1 | 标准模式 NFR 表：固定列 `类别/指标/目标值/测量方法/适用性/理由/优先级`；不适用行理由只做 `length < 2` 检查；至少 8 行、覆盖 6 类、**至少一个适用指标** | `src/validation.ts:1333-1391`（列要求 1339-1343、不适用理由 1360-1366、行数/类别/指标强制 1382-1390） |
| 2 | 简易模式 NFR 表：列 `类别/指标/目标值/测量方法/设计措施`，不适用可写在 `适用性` 或 `设计措施` 中；至少 4 行、覆盖 4 类、**至少一个适用指标** | `src/validation.ts:2024-2086`（不适用判定 2052-2062、强制 2077-2085） |
| 3 | 16 个标准类别目录（性能/容量、可用性/可靠性、可扩展性、安全、隐私/数据保护、合规、兼容性、可维护性、可测试性、可观测性、易用性/可访问性、可移植性/部署、本地化/国际化、数据保留/备份、成本/资源、运维/可操作性） | `src/constants.ts:1383-1400`（`NFR_CATEGORIES`） |
| 4 | 模板：澄清件 §7「非功能指标」、简易设计 §6「NFR 与设计响应」、测试计划 §3「NFR 验证方案」（含「如果没有 NFR，写“无”」）、测试报告 §4「NFR 验证结果」（同） | `src/constants.ts:367-380`、`:1295-1304`、`:914-919` / `:1014-1019`、`:1123-1128` |
| 5 | 检查项：CL-06（≥8 类）、SM-04（≥4 类）、P1-03/P1-04（DFX 响应）、P2-05（NFR 实现细化）、TS-04（每个适用 NFR 指标有验证方法与证据）；简报/persona 范围文字 `CL-01..CL-16`、`SM-01..SM-14`、`TS-01..TS-22` 等 | `src/constants.ts:1409`、`:1484`、`:1424-1425`、`:1441`、`:1500`；范围 `:1690`、`:1704`、`:1708`、`:1722`、`:1727`；`roles.js:129`、`:317`；`src/service/common.ts:433` |
| 6 | `nfrIndicatorsFor` 只返回指标全文数组（简易取 simple-design、标准取 clarification），被 testing 门禁与缺陷 NFR 触发复用 | `src/gates.ts:246-255` |
| 7 | testing 门禁的 NFR 分支只在 `nfrIndicators.length > 0` 时要求报告 NFR 章节出现 `EV-\d{3}` 且该编号存在于 `state.evidence`；**不检查** kind/exitCode/baseline/指纹（H1 的缺口） | `src/gates.ts:486-504` |
| 8 | `validateTestPlan` 只检查每个 `nfrIndicator` 文本出现在「NFR 验证方案」章节；`validateTestReport` 只检查出现在「NFR 验证结果」且章节有「通过/达标/pass」 | `src/validation.ts:2912-2919`、`:3199-3216` |
| 9 | `validateP1` 对每个适用指标要求出现在「DFX 设计」；`validateP2` 要求出现在「NFR/DFX 实现细化」；DFX 关键词检查（7 类）与适用指标检查独立 | `src/validation.ts:1683-1694`、`:1905-1908`；`validateP1` 内部调用 `validateClarification` 于 `:1539` |
| 10 | `testRegistry` 按模式从 clarification/simple-design 取 `requirements/tps/nfrIndicators`，不带 state、不做新格式校验 | `src/validation.ts:2198-2222` |
| 11 | 缺陷 NFR 触发：`touchesExecutionPath === true` **或** 需求存在任意 NFR 指标即要求修复后 `nfr` 证据；缺证据/失败/过期/早于修复阻断 | `src/service/dev.ts:639-645`、`:651-676`（`defectRequiresNfrEvidence` / `defectNfrEvidenceBlocker`） |
| 12 | 评审：`ReviewSubmission` 无 NFR 适用性挑战/确认字段；`reviewSubmit` 在 `clarification_review`/`simple_review` 批准时只要求 `feasibilityConfirmed=true`；提交前校验检查清单、意见闭环、评审材料取完；`req_review_submit` schema 无相关字段 | `src/types.ts:121-136`；`src/service/review.ts:152-293`、`:295-409`；`index.js:445-497` |
| 13 | 评审材料 `buildReviewMaterial` 只渲染既有交付件与固定说明，无 NFR 适用性/挑战展示；`review-input.ts` 的分页投递记录在 `state.reviewInputs` | `src/service/review-input.ts:355-533`、`:536-577` |
| 14 | state 无 NFR 适用性结论/模式字段；CR 打开时 `invalidateDownstream` 清下游交付件与评审、范围冻结，但不涉及 NFR 结论 | `src/types.ts:347-404`；`src/service/ga.ts:71-85`、`:87-155` |
| 15 | GA 文档含交付功能/测试结论/证据/缺陷/已接受升级/通用改进项/已知限制等，无 NFR 适用性结论节 | `src/service/ga.ts:313-410` |
| 16 | 既有验收口径语义/约束继承的占位与长度校验可复用为风格基线：`SEMANTICS_PLACEHOLDER`/`isDecidableSemanticsValue`、`CONSTRAINT_CLASSIFICATIONS` | `src/validation.ts:1060-1074`、`:1144-1147` |

**缺口归纳**：(a) 没有 16 类逐类适用性审查与最低字段；(b) 没有独立挑战/确认与结构化留痕；(c) 没有需求特征预检，高危面可被一句「不涉及」带过；(d) 没有优先级/阈值确认口径；(e) 没有零适用分支与证据门禁衔接；(f) 没有结论绑定与失效；(g) 模板/检查项/材料/GA 均未体现。

### 1.3 目标

| 编号 | 目标 | 可验证结果 |
|---|---|---|
| G1 | 16 类逐类适用性结论 | 标准与简易模式都产出 16 行（每类一行）；新需求缺表/缺类/重复/非法类别 error |
| G2 | 不适用行可核查 | 影响面 + 依据引用 + 反证触发条件齐全；占位/空泛/过短 error；依据引用不可核查 error |
| G3 | 独立挑战与确认 | 必需评审人逐类挑战并记录问句/答辩/裁定/理由；零适用需 16 类全部 `upheld` + `nfrApplicabilityConfirmed=true`；作者/非评审人不能提交，作者不能自确认 |
| G4 | 需求特征预检 | 预检命中类别判不适用需机制级理由 + 依据；未消解的命中 error/可推翻；范围外/否定语境不误报 |
| G5 | 零适用只豁免指标强制与 nfr 证据 | 零适用结论成立后 `nfrIndicatorsFor` 为空、testing/GA 不再要求 `nfr` EV；功能证据矩阵、DFX 定性审查、评审检查项、残余风险登记不变 |
| G6 | 优先级分级与阈值确认 | 适用行有 `release-blocker/required/observational`；阈值/级别来源可核查且由评审显式确认（`nfrPriorityConfirmed`） |
| G7 | 结构化留痕与失效 | state 记录绑定交付件哈希+版本+schemaVersion；交付件变更/CR/范围变化/预检新命中/推翻 → 结论失效并要求重新挑战；评审材料/报告/GA/status 可见 |
| G8 | 兼容与可实施 | 旧 state/旧交付件走 legacy（行为不变，仅提示）；新需求 enforced（创建即写）；给出类型、函数、schema、模板、检查项、PR 拆分、测试计划与迁移策略 |
| G9 | 独立成本评估（2026-12-18 修订新增） | 全量开发前（PR-0）完成试点/量化评估：产出《成本评估报告》含工作量/轮次/耗时/token-turn/填写确认成本/误判推翻率/漏检率/门禁阻塞/维护及 H1/H2/H4–H8 联动成本、实现选项对比、目标与停止条件、go/no-go/调整方案；由独立评审+真人确认（不由主控/AI 自我批准）；默认不降低安全要求 |

### 1.4 非目标

- 不实现 H1 的 NFR 证据门禁强化（`kind=nfr`、exit=0、指纹、指标匹配、实测值/阈值复算）——本设计只提供 `nfrEvidenceIndicatorsFor` 接口与零适用分支，避免与 H1 双写规则（§3.7、§6.5）。
- 不实现 H2 的 `NFR-NNN` 主键分配与注册表、全文匹配替换——本设计预留 `nfrId?` 字段与匹配函数接口。
- 不实现 H4/H5 的测量方案/实测值/环境哈希/结构化 NFR 结果扩展（仅保留 `evidenceMode` 与占位字段）。
- 不实现 H7 的 `affectedNfrIds` 缺陷重验映射——本设计只在零适用与缺陷触发处留出替换点并保证不放宽。
- 不改变功能证据矩阵（build/unit/functional/smoke/缺陷 targeted+global）、未自动化/人工证据的升级接受规则、评审隔离模型、阶段状态机与错误码体系本体（OPT-02 未落地前用 `src/nfr-codes.ts` 常量统一引用）。
- 不实现 OPT-01 结构化交付件/渲染器、OPT-03 生成器；只约定互操作字段（若已落地，按 OPT-01/03 规则纳入生成的 spec/payload，规则只写一遍）。
- 不做「一键模板生成 16 行」的工具或 prose 的纯自然语言推理；挑战与预检是确定性校验 + 独立评审组合，不追求 100% 语义判别。
- 本设计不修改被测项目源码/测试/构建脚本；文档本身不运行构建测试。

### 1.5 设计原则

1. **零适用可接受但必须可挑战**：不是「写不适用就通过」，而是「16 类写完 + 每条可核查 + 评审逐类挑战维持 + 显式确认 + 绑定哈希」。
2. **不静默放宽**：任何缺失/占位/模糊/不匹配都 error（fail-closed）；零适用不缩减其他验证；不提供「主控/AI 直接豁免」开关；真人升级也不用于绕过 16 类结论（争议走真人裁决，但裁决只指导修改交付件或取消需求，不能把无效结论置为有效）。
3. **独立确认**：确认人与挑战人必须是当前评审阶段必需评审人（`req-quality-reviewer`），由插件从会话身份写入，不信任提交文本里的 self-claim；作者角色、主控、其他角色都不行。
4. **结论绑定与可失效**：结论是「交付件版本」的函数，不是一次性口供；哈希/版本/CR/新触发命中/推翻均使其失效。
5. **结构化优先、Markdown 兼容**：优先从结构化模型（OPT-01 payload 或规范化解析结果）校验；Markdown 表格是当前唯一事实源；表头按签名识别，不靠表格顺序。
6. **单一事实源**：16 类来自 `NFR_CATEGORIES`；问句库、预检特征、优先级枚举、错误码、占位词表只在 `src/nfr-applicability.ts`/`src/nfr-codes.ts` 定义一次；`validateClarification`/`validateSimpleDesign`/`nfrIndicatorsFor`/gates/`dev.ts`/`review.ts`/`review-input.ts`/`ga.ts` 共用同一组函数。
7. **兼容旧需求**：新字段全部可选；`nfrApplicabilityMode !== "enforced"` 时走现有逻辑与文案（仅加 warning/status 提示），既有 34 个测试文件与夹具语义保留。
8. **按优先级裁剪、按风险域验证**：`release-blocker` 未达标阻断、`required` 须证据或真人接受、`observational` 记录不阻断（由 H1/H5 实现证据门槛）；可维护性/可测试性用评审/结构测试覆盖，不硬造耗时类 `nfr` 证据；`evidenceMode=review` 的适用项不进入 `nfr` EV 要求。
9. **实施前独立成本评估（2026-12-18 修订）**：保留允许零适用 + 可挑战原则；**全量实现前单独做成本评估/试点**（§4.7、PR-0），用真实样本量化评审负担与安全指标，评估结果决定实现深度/交互/分档；评估结论不得由主控/AI 自我批准；试点只允许 operator 配置、默认 `full` 不降低安全要求；未获独立评审+真人确认不得启用抽样/分档，不得取消 16 类逐类、影响面/依据/反证、独立挑战全部 upheld、结构化确认、绑定/失效等核心要求。

---

## 2. 总体设计与数据模型

### 2.1 决策流与阶段嵌入

```text
[实施前置 PR-0] 独立成本评估/试点（§4.7）：
   - 默认 profile=full；operator 仅可在已批准《成本评估报告》后配置试点 profile（如 sampled）
   - 未获独立评审+真人确认 → 不得启用试点/分档；不得取消核心口径
        │
[clarifying / simple_design] 作者写交付件
   ├─ NFR 适用性审查表（16 行：类别 | 适用性 | 影响面与依据 | 依据引用 | 反证/再评估触发条件 | 优先级(适用时)）
   └─ NFR 指标表（仅适用类别：类别 | 指标 | 目标值 | 测量方法 | [设计措施] | 证据模式 | 依据引用）
        │  req_artifact 校验（enforced）：
        │    checkNfrApplicability（16 类/字段/占位/依据/反证/优先级/指标一致性）
        │    nfrApplicabilityPrecheck（需求特征 → 推定适用类别；命中不适用需机制级理由）
        ▼
[clarification_review / simple_review] 必需评审人 = req-quality-reviewer
   ├─ req_review_input 材料：适用性审查表、预检命中、问句库（每类问句）、既有挑战记录、绑定信息
   ├─ req_review_submit：
   │    nfrApplicabilityChallenges[]（每不适用类：question/questionId/answer/verdict/reason）
   │    nfrApplicabilityConfirmed（仅零适用时必需） / nfrPriorityConfirmed（有适用项时必需）
   │    插件在 withState 锁内按当前 artifactHash+version 重新 evaluateNfrApplicability：
   │    approved 且不成立 / 有 overturned / 未确认 → 拒绝提交（ERR-NFR-009/010、ERR-REV-031）
   │    approved 且成立 → 写 state.nfrApplicability = { rows(16), metrics, precheck, challenges,
   │                        confirmation{confirmedBy,confirmedAt,artifactHash,artifactVersion,schemaVersion, mode} }
   ▼
[design_p1 / design_p2 / simple_design]
   ├─ 校验器强制继承：DFX/NFR 章节声明引用确认记录哈希；不得新增未确认 NFR；precheck 新特征命中 → ERR-NFR-014（走 CR）
   ├─ 设计评审 P1/P2 只复核/继承，不重新确认；发现新触发面 → finding / 要求 lead 开 CR
   ▼
[test_design / test_code_review / testing / ga_analysis / ga]
   ├─ test-plan §3 / test-report §4：零适用写「零适用（经逐类挑战确认）」+ 确认记录哈希；适用写指标+验证方案/结果
   ├─ testing/GA 的 nfr EV 只对 nfrEvidenceIndicatorsFor（automated 且 release-blocker/required）要求；零适用 → 不要求
   ├─ code_review / test_design 等材料展示结论与挑战摘要；GA 文档记录 NFR 适用性结论
   └─ 失效：artifact 哈希/版本变化、CR/范围变化（invalidateDownstream 清空）、precheck 新命中、评审推翻 → 重走
```

- **标准模式**的确认点是 `clarification_review`（评审人 `req-quality-reviewer`，`STAGE_META.clarification_review.reviewers`，`src/constants.ts:66-72`）；**简易模式**的确认点是 `simple_review`（同评审人，`:79-85`）。两者都是单一必需评审人，无需「双评审汇总」。
- 设计评审（`design_p1_review`/`design_p2_review`）**继承**结论，不重新确认（§4.1）。
- 本设计不新增阶段；`req_review_input`/`req_review_submit`/`req_artifact`/`req_status`/`req_brief` 工具集合不变，只扩 schema/输出。

### 2.2 新类型（TS 草案）

```ts
// src/types.ts（新增/扩展；旧 state 字段全部可选）

export type NfrApplicabilityMode = "enforced" | "legacy";
export type NfrApplicabilityStatus = "applicable" | "inapplicable";
export type NfrPriority = "release-blocker" | "required" | "observational";
export type NfrEvidenceMode = "automated" | "review";

/** 2026-12-18 修订：挑战档位。默认 full；sampled 仅用于成本评估试点且只允许 operator 配置，不降低核心口径。 */
export type NfrChallengeProfile = "full" | "sampled";
/** 试点配置（operator 配置 + 已批准《成本评估报告》引用；不由 AI/主控工具修改）。 */
export interface NfrApplicabilityPilot {
  mode: "full" | "sampled-pilot";       // 缺省/未配置=full
  /** 已批准成本评估报告的标识/摘要（≤ 引用；报告正文不进入 state）。 */
  reportId?: string;
  reportDigest?: string;
  approvedBy?: string;                  // 独立评审人/真人确认记录（非主控/AI）
  approvedAt?: string;
  /** 启用范围（按需求创建时间/标签/cohort）；缺省不影响在途需求。 */
  cohort?: { from?: string; requirementIds?: string[] };
  samplePolicy?: { minPerRequirement?: number; mustIncludePrecheckHits?: boolean; riskStratified?: boolean };
  startedAt?: string;
  endedAt?: string;
}

/** 16 类适用性审查表中的一行（human→model）。 */
export interface NfrApplicabilityRow {
  category: string;                      // 必须是 NFR_CATEGORIES 之一（16 类，唯一）
  status: NfrApplicabilityStatus;
  /** 影响面：不适用=为何该风险面在本需求中客观不存在；适用=风险面说明。 */
  impactSurface?: string;
  /** 可核查依据引用：REQ-NNN / ANG-NN / §章节 / 范围外 / 技术栈 / 运行方式 / 设计文件等。 */
  basisRefs?: string[];
  /** 人类可读理由（与 impactSurface 同一语义；Markdown 表中由「影响面与依据」列解析）。 */
  rationale: string;
  /** 反证/再评估触发条件：出现 X 则必须转为适用（仅不适用行必填）。 */
  falsificationTrigger?: string;
  /** 适用时必填；阈值与级别须由需求提出人/评审确认，设计者不得自填。 */
  priority?: NfrPriority;
  /** 评审挑战的最终裁定快照（由评审提交回填，不从交付件表格解析）。 */
  challenge?: {
    verdict: "upheld" | "overturned";
    questionId?: string;
    question: string;
    answer: string;
    reason: string;
    challengedBy: Role;
    challengedAt: string;
  };
  /** H2 预留：稳定 NFR 实体 ID（NFR-NNN）；未落地前缺省。 */
  nfrId?: string;
}

/** 仅适用类别的 NFR 指标行（由 NFR 指标表解析）。 */
export interface NfrMetricRow {
  category: string;
  indicator: string;
  targetValue: string;
  measureMethod: string;
  /** 简易设计在同一份交付件内含设计响应；标准模式为空（P1/P2 响应另验）。 */
  designMeasure?: string;
  /** automated=需 nfr 证据；review=由评审/结构测试等定性承载覆盖，不产生 nfr EV。 */
  evidenceMode: NfrEvidenceMode;
  basisRefs?: string[];
  /** H2 预留。 */
  nfrId?: string;
}

/** 独立评审人对一个类别的挑战记录（服务端写入 challengedBy/challengedAt/artifactHash）。 */
export interface NfrChallengeRecord {
  category: string;
  questionId?: string;
  question: string;
  answer: string;                        // 作者/交付件答辩依据的评审摘录（非占位）
  verdict: "upheld" | "overturned";      // upheld=维持不适用；overturned=推翻→必须适用
  reason: string;                        // 裁定理由（≥最小长度，非占位）
  challengedBy: Role;                    // 必须=当前评审阶段必需评审人
  challengedAt: string;
  artifactHash: string;                  // 绑定被挑战的交付件哈希
}

/** 评审确认记录（零适用显式确认 / 适用集确认；服务端从会话身份写入）。 */
export interface NfrApplicabilityConfirmation {
  confirmedBy: Role;
  confirmedAt: string;
  artifactKind: "clarification" | "simple-design";
  artifactHash: string;
  artifactVersion: number;
  schemaVersion: 1;
  /** zero=零适用显式确认；some=适用集合确认（阈值/优先级经 nfrPriorityConfirmed）。 */
  mode: "zero" | "some";
  /** 零适用时 true；some 时表示确认适用性集合。 */
  applicabilityConfirmed: boolean;
  /** 有适用项时 true：阈值与优先级由提出人/评审确认。 */
  priorityConfirmed: boolean;
}

/** 需求特征预检结果（确定性，不含模型推理）。 */
export interface NfrPrecheckTrigger {
  feature: string;                       // FEAT-UI / FEAT-NET / ...（见 §3.3）
  label: string;
  source: string;                        // requirement.md#REQ-001 / clarification.md#§2 等
  strength: "structured" | "keyword";
  presumedCategories: string[];
  evidence: string;                      // 命中片段（截断）
}
export interface NfrPrecheckResult {
  triggers: NfrPrecheckTrigger[];
  presumedCategories: string[];
  /** 被范围外/否定语境显式排除的信号（审计用，不参与推定）。 */
  ignoredSignals: Array<{ feature: string; reason: string }>;
}

/** 零适用判定/校验的返回模型（不直接持久化）。 */
export interface NfrApplicabilityDecision {
  mode: "zero" | "some" | "legacy";
  sourceMode: "standard" | "simple";
  rows: NfrApplicabilityRow[];           // 标准顺序 16 行（legacy 时由旧表推导或空）
  metrics: NfrMetricRow[];
  challenges: NfrChallengeRecord[];
  zeroApplicability: boolean;
  indicators: string[];                  // 全部适用指标（计划/报告覆盖；H2 后为 NFR-ID）
  evidenceIndicators: string[];          // 需 nfr 证据的适用指标（automated 且 non-observational）
  precheck: NfrPrecheckResult;
  blockers: string[];                    // 带 [ERR-NFR-xxx] 前缀的缺口
  warnings: string[];
}

/** 持久化到 state 的已确认记录（state.nfrApplicability）。 */
export interface NfrApplicabilityRecord {
  schemaVersion: 1;
  sourceMode: "standard" | "simple";
  artifactKind: "clarification" | "simple-design";
  artifactHash: string;
  artifactVersion: number;
  mode: "zero" | "some";
  /** 2026-12-18 修订：产生本记录时采用的挑战档位（默认 "full"；"sampled" 须有已批准成本评估报告引用与 operator 配置）。 */
  challengeProfile: NfrChallengeProfile;
  /** sampled 档案的抽样审计（full 时省略）：抽样类别/策略/未抽样类别/理由；仍须全 16 类确认。 */
  sampleAudit?: { sampledCategories: string[]; policy: string; excludedCategories: string[]; reason: string; precheckHitCovered: boolean };
  /** 若由试点产生：关联的已批准成本评估报告（用于审计/复现）；不存正文。 */
  pilot?: { mode: "sampled-pilot"; reportId: string; reportDigest: string };
  rows: NfrApplicabilityRow[];           // 16 行快照（含 challenge 裁定快照）
  metrics: NfrMetricRow[];
  precheck: NfrPrecheckResult;
  challenges: NfrChallengeRecord[];
  confirmation: NfrApplicabilityConfirmation;
  status: "confirmed" | "invalidated";
  confirmedAt: string;
  invalidatedAt?: string;
  invalidatedReason?: string;
}

export interface RequirementState {
  // ...既有字段不变
  /** 创建时写入；缺省=legacy（旧 state/未启用）。 */
  nfrApplicabilityMode?: NfrApplicabilityMode;
  /** 最近一次经评审确认并绑定交付件版本的 NFR 适用性结论。 */
  nfrApplicability?: NfrApplicabilityRecord;
  /** 2026-12-18 修订：试点/成本评估配置快照（operator 配置；创建时固化，后续配置变更不影响在途需求）。 */
  nfrApplicabilityPilot?: NfrApplicabilityPilot;
  /** 2026-12-18 修订：成本评估事件计数/摘要（可选，仅度量；由事件流派生）。 */
  nfrCostMetrics?: { events: number; lastEventAt?: string };
}

export interface ReviewSubmission {
  // ...既有字段不变
  /** 仅 clarification_review/simple_review 的必需评审人可提交；作者/非评审人会被拒绝。 */
  nfrApplicabilityChallenges?: NfrChallengeRecord[];
  /** 零适用显式确认（仅澄清/简易评审批准时有效）。 */
  nfrApplicabilityConfirmed?: boolean;
  /** 适用 NFR 的阈值与优先级由提出人/评审确认（有适用项时批准必需）。 */
  nfrPriorityConfirmed?: boolean;
}
```

- **存储位置**：`state.nfrApplicability` 保存**当前有效的已确认记录**（由 `reviewSubmit` 在锁内于批准时写入/覆盖；`clarify.ts` 的交付件重提交、`invalidateDownstream`（CR）清空或失效）。评审原始提交保留在 `state.reviews[].submissions[]`（`ReviewSubmission` 新字段），供审计与同一评审轮内合并不完整挑战。**2026-12-18 修订**：记录同时保存产生它的 `challengeProfile`（及 sampled 时的 `sampleAudit`/`pilot` 报告引用）；`state.nfrApplicabilityPilot` 为创建时固化的试点配置快照（§4.7），缺省=full；`state.nfrCostMetrics` 仅度量缓存，不作为门禁真相源（事件流 `nfr.applicability.*` 为采集源）。
- **绑定**：`{artifactKind, artifactHash(=state.artifacts[kind].sha256), artifactVersion(=state.artifacts[kind].version), schemaVersion}`；`decision` 与 `confirmation` 同时校验绑定。`currentReviewHash` 对评审阶段返回的就是交付件 sha256（`src/gates.ts`），与挑战 `artifactHash` 天然一致。
- **MIGRATION 说明**：`RequirementState.schemaVersion` 仍为 `1`（新字段全可选，旧 state 可加载；不触发 OPT-05 迁移链）。若 OPT-05 先落地，此两字段纳入 `normalizeState` 的默认值处理（`undefined` 保持 `undefined`，不改语义）。

### 2.3 交付件模板双轨（人读 Markdown + 机读表格；零适用写法）

**标准模式：`clarification.md` §7「非功能指标」**（保留章节名，内部拆为两小节；章节名仍匹配 `requireSections` 的「非功能指标/非功能约束/非功能需求」，`src/validation.ts:1277`、`:1333`）

```markdown
## 7. 非功能指标

### 7.1 NFR 适用性审查表（16 类逐类必填；标准与简易模式同口径）

| 类别 | 适用性 | 影响面与依据 | 依据引用 | 反证/再评估触发条件 | 优先级(适用时) |
|---|---|---|---|---|---|
| 性能/容量 | 不适用 | 本地单进程、单条输入计算，无持续负载与容量风险面 | REQ-001；§8 技术栈；§10 范围框定（不做批量） | 一旦引入批量/并发/外部服务或输入量级放大 10 倍则转为适用 | — |
| 可用性/可靠性 | 不适用 | 不持久化、不调用外部依赖，失败仅表现为一次退出码，不存在部分失败/恢复 | REQ-001；§8 运行方式（本地 CLI） | 一旦引入网络/文件写入/状态恢复则转为适用 | — |
| 可扩展性 | 不适用 | 固定 1 个规则、1 个入口，无后续扩展点要求 | §4 范围外「不做插件化/规则引擎」 | 一旦要求新增规则类型/插件机制则转为适用 | — |
| 安全 | 适用 | 接收命令行输入并执行本地计算，存在不可信输入风险 | REQ-001 验收标准；§6.4 错误与边界示例 | — | required |
| ...（其余类别各一行，共 16 行） ... | | | | | |

> 规则：16 类齐全（每类一行、不重复、使用标准类别名）；不适用行必须写影响面、可核查依据引用、反证/再评估触发条件；适用行必须有指标/目标/测量/证据模式/优先级；优先级只能是 release-blocker / required / observational，阈值与级别须来自需求提出人或评审（写在依据引用中）；「无/暂无/不需要/不涉及/待定/TBD/视情况」等占位或过短空泛理由 error；预检命中的类别判不适用须给出机制级理由（见 §3.3）；「可维护性/可测试性」优先判适用并以评审/结构测试覆盖，确判不适用须说明为何无代码/结构变更或评审如何覆盖。

### 7.2 NFR 指标表（仅列适用类别）

| 类别 | 指标 | 目标值 | 测量方法 | 证据模式 | 依据引用 |
|---|---|---|---|---|---|
| 安全 | 非法输入拒绝率 | 100% 拒绝并返回非零退出码 | 负面用例（自动化） | automated | REQ-001 验收标准；提出人确认阈值 |

> 零适用时写：「零适用（经逐类挑战确认；由质量评审人在澄清评审逐类挑战全部 upheld 并显式确认，确认记录见 state.nfrApplicability 与评审记录）」；指标表可留空或写「无适用指标」。不得编造指标；不得省略 7.1 的 16 行表。
```

**简易模式：`simple-design.md` §6「NFR 与设计响应」**（同样拆 §6.1 适用性审查表 / §6.2 指标与设计响应；理由可比标准模式简短，但**不可缺失**；简易模式阈值：有效字符下限从标准 8/8 降到 6/6，依据引用与反证仍必填）

```markdown
## 6. NFR 与设计响应

### 6.1 NFR 适用性审查表（16 类逐类必填）

| 类别 | 适用性 | 影响面与依据 | 依据引用 | 反证/再评估触发条件 | 优先级(适用时) |
|---|---|---|---|---|---|
| 性能/容量 | 不适用 | 单条输入本地计算，无负载面 | REQ-001；范围外 §3 | 引入批量/并发则适用 | — |
| 可维护性 | 适用 | 新增独立渲染模块，需保持职责单一与依赖方向 | REQ-001；§5.3 模块表 | — | required |
| ...（共 16 行） ... | | | | | |

### 6.2 NFR 指标与设计响应（仅适用类别）

| 类别 | 指标 | 目标值 | 测量方法 | 设计措施 | 证据模式 | 依据引用 |
|---|---|---|---|---|---|---|
| 可维护性 | 模块职责单一、无反向依赖 | 结构检查通过 | 代码评审 + 结构测试 | 拆为纯函数与渲染模块，单向依赖 | review | REQ-001；CL-18/SM-16 |

> 零适用写法同标准模式：「零适用（经逐类挑战确认；...确认记录见 state.nfrApplicability 与评审记录）」。
```

**表头与解析约定（实现级）**

- 适用性审查表列名（`NFR_APPLICABILITY_COLUMNS`）：`类别`、`适用性`、`影响面与依据`、`依据引用`、`反证/再评估触发条件`、`优先级(适用时)`（允许 `优先级`/`优先级（适用时）` 变体，用 `normalizeTitle` 包含匹配）。
- 指标表列名：标准 `类别`、`指标`、`目标值`、`测量方法`、`证据模式`、`依据引用`；简易多一列 `设计措施`（必填）。`证据模式` 取值 `automated` / `review`（缺省为 `automated`，仅对适用行；建议模板显式）。
- 用 `parseAllTables(section.body)`（`src/util.ts`，`validation.ts:19` 已导入）在 NFR 章节内按表头签名选出两张表：适用性表 = 表头同时含 `适用性` 与 `反证`（或 `触发`）；指标表 = 表头含 `指标` 与 `测量方法` 且不含 `适用性`（旧表同时含 `适用性/理由` 与 `指标`，只在 legacy/旧格式路径按旧逻辑 `parseFirstTable` 处理）。表格顺序不影响解析。
- **零适用判定**：16 行全部 `inapplicable` 且指标表无有效数据行（允许缺省/空表/仅表头）时 `zeroApplicability=true`；NFR 章节须出现 `零适用` 字样；否则视为 `some`（有适用行）。
- **适用行与指标一致**：适用类别必须至少 1 条指标行；指标行的类别必须是适用类别；不适用类别出现指标行或适用类别无指标行均 error（`ERR-NFR-006`）；`指标` 文本用于现有 `nfrIndicators`（H2 后为 NFR-ID）。
- **优先级**：只取适用性表 `优先级(适用时)`，不适用行必须为空/`—`（写入值 error `ERR-NFR-007`）。`release-blocker`/`required`/`observational` 为唯一合法值（旧 `P0/P1/P2` 只在 legacy 路径合法）。
- **依据引用（`basisRefs`）**：按 `；;、,` 拆分，逐项去空白；每项需含可核查形态之一：`REQ-\d{3}`、`ANG-\d{2}`、`§`、`#`、`file:` 路径、或白名单关键词（范围外/不做/技术栈/运行方式/运行环境/非界面/无状态/纯函数/本地/离线/CLI/脚本/权限/数据/接口/构建/单测）。`REQ-NNN` 必须在当前需求 ID 集合中存在；`ANG-NN` 在 `01..14`；`§` 引用的章节标题必须在对应交付件中存在（可选的严格项；至少格式合法）。占位词不能作为依据引用。
- **理由/影响面有效性**（`isMeaningfulNfrText`，复用 `SEMANTICS_PLACEHOLDER` 风格）：
  - 占位黑名单 `NFR_TEXT_PLACEHOLDER = /^(无|暂无|不需要|不涉及|待定|待确认|再议|未定|视情况|看情况|tbd|todo|n\/?a|none|-|—|–|…|不适用|同上|见上|略)$/i`；
  - 泛化/空泛词 `NFR_TEXT_VAGUE = /^(无|暂无|不需要|不涉及|待定|待确认|视情况|看情况|应该没有|一般不需要|基本没有|无需考虑)/`；
  - 有效字符数 = 去掉空白与标点后的字符数：标准模式 `impactSurface`/`rationale` ≥ 8、`falsificationTrigger` ≥ 8、`basisRefs` 至少 1 条（且每条 ≥2 有效字符）；简易模式 `≥ 6 / ≥ 6`。低于阈值或命中黑名单 → `ERR-NFR-004`。
  - 依据引用缺失/非法 → `ERR-NFR-005`。
- **不适用行的 `rationale`**：Markdown 解析时 `impactSurface = 影响面与依据` 单元格、`rationale = 同一单元格`；OPT-01 结构化 payload 允许分字段提供，校验对两个字段都做有效性检查（`impactSurface` 必填且通过 `isMeaningfulNfrText`，`rationale` 若提供也须通过）。

**legacy 写法（旧表）**：旧格式（单张 `类别 | 指标 | 目标值 | 测量方法 | 适用性/理由 | 优先级` 或简易 `... | 设计措施`）在 `legacy` state 下仍按现规则校验、指标提取；在 `enforced` state 下视为**缺失适用性审查表** → `ERR-NFR-001`（新需求严格，不静默兼容）。

### 2.4 优先级分级与阈值/级别确认口径

- 三档语义（H3 原建议）：
  - `release-blocker`：未达标（或该适用项证据无效/缺失）阻断 testing/GA，不接受普通风险豁免；
  - `required`：必须有有效证据，或由真人在 `req_escalate(action="resolve", acceptedItems=[...])` 中明确接受残余风险（按既有升级规则）；
  - `observational`：记录趋势/观察结论，不阻断门禁。
- **H3 负责**：字段枚举校验、`nfrPriorityConfirmed` 确认、依据引用中体现阈值/级别来源（提出人确认/REQ/评审核认/基准）、CL-18/SM-16 评审核对、`nfrEvidenceIndicatorsFor` 接口（automated 且 `release-blocker`/`required` 的适用指标）。
- **H1/H4/H5/H7 负责**：按优先级落具体证据门槛（`release-blocker` 未达标阻断、`required` 缺证据需真人接受、`observational` 不阻断）、实测值/阈值复算、缺陷 `affectedNfrIds` 映射。H3 不重复实现这些逻辑。
- **不得设计者自填**：适用行 `依据引用` 必须含确认来源标记（`REQ-`/`提出人确认`/`澄清`/`评审确认`/`评审核认`/`基准` 等之一，且不能只有「设计者设定」）；评审批准时 `nfrPriorityConfirmed===true` 才写入记录（否则 `ERR-NFR-007`/`ERR-REV-031`）。设计阶段新增 NFR 或改级别 → 必须走 CR 重新确认（§4.5）。

### 2.5 与 NFR-ID（H2）的关系与兼容接口

- 当前（H2 前）：机器定位按「类别 + 指标行文本 + `evidenceMode`」；`nfrIndicators` 仍是指标文本数组。校验/报告/计划可继续用文本 `includes`，但新校验只在 NFR 适用性模型上做结构化定位（`NfrMetricRow`），不再从说明文字里捞「响应时间」误当指标（即 H2 问题在本设计内的 NFR 适用性部分先实现为结构化行）。
- 预留字段：`NfrApplicabilityRow.nfrId?`、`NfrMetricRow.nfrId?`；`NfrApplicabilityDecision.indicators`、`nfrIndicatorsFor(state)`、`nfrEvidenceIndicatorsFor(state)` 在 H2 落地后返回 `NFR-NNN` 列表（若 `nfrId` 缺失则回退到指标文本）。
- 兼容接口（供 H2 注册表/H1/H4/H5/H7 复用，不在本设计实现）：
  ```ts
  // src/nfr-applicability.ts（H3 提供）
  export function nfrRowKey(row: NfrApplicabilityRow): string;       // nfrId ?? normalize(category + ":" + indicator)
  export function nfrApplicabilityRowsFor(state: RequirementState): NfrApplicabilityRow[]; // 16 行（legacy 时按旧表推导或空）
  export function nfrIndicatorsFor(state: RequirementState): string[];        // gates.ts 现有导出扩展
  export function nfrEvidenceIndicatorsFor(state: RequirementState): string[]; // 需 nfr EV 的适用指标
  ```
  H2 落地后：`nfrIndicatorsFor`/`nfrEvidenceIndicatorsFor` 的返回值改用 `NFR-NNN`；`TestPlan`/`TestReport` 的匹配改为 NFR-ID 精确匹配；`NfrMetricRow.nfrId` 由 H2 注册表回填，H3 的校验规则与记录结构不变。
- 设计注册表（`design-registry.ts`）**本设计不改**；若 H2 将 NFR 加入注册表，`nfrApplicability` 表的 16 行仍以本模型为准（NFR-ID 是行的主键，不是替代适用性审查）。

### 2.6 状态存储、绑定与失效模型

**写入时机（唯一写者：评审提交）**

1. `clarification_review`/`simple_review` 评审人 `req_review_input` 获取材料后 `req_review_submit`；
2. `reviewSubmit` 在 `withState` 锁内读取最新 `state`、交付件内容与 `artifacts[artifactKind]`（`sha256`/`version`），合并「本轮评审 cycle 中 `artifactHash === 当前哈希` 的同一评审人已提交挑战（按 `category` 取最新 `challengedAt`）+ 本次输入挑战」，用 `evaluateNfrApplicability` 求值；
3. 仅在 `decision="approved"` 且结论成立时写 `state.nfrApplicability`（`status:"confirmed"`）；`changes_requested` 时只把提交字段存进 `review.submissions[]`（不写 state 记录）；
4. `clarification_review`/`simple_review` 的 `approve` 必须 `current.nfrApplicability` 与当前交付件哈希/版本一致，且 `canAdvance` 的 `clarification_review`/`simple_review` 门禁再次校验（纵深防御）。

**失效触发与处理**

| 触发 | 检测点 | 处理 |
|---|---|---|
| 交付件内容变化（sha256 变） | `clarify.ts` 的 `artifactAction`（clarification/simple-design 重新提交）+ `evaluate`/门禁比对 | 清空 `state.nfrApplicability`（或 `status:"invalidated"` + reason），事件 `nfr.applicability.invalidated`；需重新确认 |
| 交付件版本号变化（同内容重提交，version 变） | 同上 | 同上（结论绑定版本；保守失效） |
| CR 打开（范围或措辞） | `ga.ts` `invalidateDownstream`（`src/service/ga.ts:71-85`） | 删除 `state.nfrApplicability`；下游交付件/评审已清；重新进入澄清/简易设计并重新评审/挑战 |
| 范围变化（CR scope，新增/删除 REQ/范围外/技术栈/运行方式） | 同 CR（交付件重写后哈希变化） | 同上；新交付件必须重新写 16 行并重新挑战 |
| 预检新特征命中 | 设计/评审校验时对当前语料重新跑 `nfrApplicabilityPrecheck`，与 `record.precheck.triggers` 比较 | 新 feature 命中且其推定类别在记录中为 `inapplicable` → `ERR-NFR-014`，结论失效；必须 CR 重走并重新挑战 |
| 评审推翻（`overturned`） | `evaluateNfrApplicability` / `reviewSubmit` | 记录不成立；必须修改交付件为适用并补指标（新哈希 → 重新挑战）；旧结论不得写入 |
| 设计新增未确认 NFR/指标 | `validateP1`/`validateP2`/设计评审 `reviewSubmit` | `ERR-NFR-012`，要求 CR 重新澄清/确认；不得设计自填 |
| `nfrApplicabilityMode` 为 legacy | 所有校验首行判定 | 不写/不查 record，旧行为；仅提示 |

**查询/展示 helper**：`nfrApplicabilityRecordFor(state)`（校验绑定：kind/hash/version/schemaVersion/sourceMode 一致且 `status==="confirmed"`，否则返回 `{record, staleReason}`）；`nfrApplicabilityGateBlockers(state, stage)`（门禁用）；`nfrApplicabilityStatusText(state)`（status/brief/材料用）；`nfrApplicabilityMaterialSection(state)`（review-input/GA 用）。

### 2.7 与既有工作项的衔接

| 关联项 | 关系/接口 | 不冲突点 |
|---|---|---|
| H1 NFR 证据门禁 | H3 提供 `nfrEvidenceIndicatorsFor` 与零适用分支：零适用→空数组→不要求 nfr EV；H1 的 `nfrEvidenceBlockers` 以该函数为输入并细化优先级/实测值；`gates.ts:486-504` 的旧分支改为调用该函数 | H1 若先落地：其指标来源必须是 `nfrEvidenceIndicatorsFor`；H3 若先落地：旧分支先切到该函数，H1 再增强证据有效性 |
| H2 NFR-ID | 预留 `nfrId?`、`nfrRowKey`、返回值类型兼容；H2 后 plan/report 匹配改 ID；H7 的 `affectedNfrIds` 用该 ID | H3 不分配 ID、不建注册表 |
| H4/H5 测量方案/实测值 | `NfrMetricRow` 已有指标/目标/测量/证据模式/优先级；H4/H5 扩展列/JSON 结果；`evidenceMode` 与 H5 的 `review/manual` 兼容（本设计 `review` 对应其定性证据） | 不重定义测量字段 |
| H7 `affectedNfrIds` | 缺陷触发：`defectRequiresNfrEvidence` 改用 `nfrEvidenceIndicatorsFor`；`touchesExecutionPath=true` 仍独立触发（§5.3）；H7 用 `affectedNfrIds` 替代「任意 NFR」触发 | 零适用不放宽执行路径 NFR；H7 后替换触发源，不改变优先级/适用性结论 |
| I3 证据矩阵 / TODO 47 | 零适用只影响 nfr 分支；build/unit/functional/smoke/缺陷证据与 `finalVerdict` 不变 | 统一证据矩阵其他列不动 |
| TODO 15 缺陷 NFR/smoke 收窄 | 零适用天然去掉「需求有 NFR」触发；`touchesExecutionPath` 的独立角色确认/无法判定默认严格由 TODO 15 承担 | H3 不修改缺陷分级策略 |
| TODO 34 targetCovers/E4 | test-plan/report 匹配仍沿用现有方式；H2 后改 NFR-ID 精确匹配；不影响 TC/缺陷匹配器 | 不并存两套匹配器 |
| TODO 44～49 测试设计隔离 | TDP 的 `nfr` kind：零适用不生成 NFR TDP；适用行用 `NfrMetricRow.nfrId`（H2 前用指标文本）生成；范围文字 `TS-01..TS-25` 与 TR 编号预留见 §5.4 | 不修改 TDP/冻结/TC 身份规则 |
| OPT-01 结构化交付件 | 在 `ClarificationPayload`/`SimpleDesignPayload` 增加 `nfrApplicability: { rows: [...16], metrics: [...] }`；`renderArtifact` 渲染 7.1/7.2 两表；校验优先读 payload、无则 Markdown 解析；`ERR-ART-006` 一致性规则复用 | 未落地前纯 Markdown；规则不写两遍 |
| OPT-02 错误码 | `src/nfr-codes.ts` 先导出 `ERR-NFR-*`/`ERR-REV-030/031` 常量与 `[ERR-...]` 文案；OPT-02 落地后登记 `ISSUE_CODES`（新增 `NFR` 域），`errors` 文案兼容层不变 | 不新造实体 ID |
| OPT-03 单一来源 | 若 spec/ 已落地：16 行模板段落、检查项 CL-18/SM-16/P1-15/P2-15/TS-25、问句库/范围字串进 spec/ 并重新生成；`gen-spec --check` 防漂移 | 未落地则改 `src/constants.ts`/`roles.js` 并重生成 patch |
| OPT-08/09 批次/缓存 | 挑战/确认/失效事件可挂在批次；校验缓存 FACT 字段含 `nfrApplicabilityMode`、`nfrApplicability.artifactHash/artifactVersion/status`、当前 artifact hash；规则版本变化使缓存失效 | 不改缓存开关/批次语义 |
| 第 31～43 项 | 挑战/确认/记录的写入全部走 `withState` 锁内；`req_status`/`brief` 展示随 `common.ts` 修复；不新增 `withLock`+`saveState` 旁路 | 与统一状态写入/blockedOn 修复兼容 |
| 独立成本评估（2026-12-18 修订） | 实施前置 PR-0（§4.7）：以真实样本量化 H3 评审/填写/确认/维护/门禁成本与误判/漏检率，并将其与 H1 证据、H2 NFR-ID、H4/H5 测量、H7 缺陷映射的实现与使用成本联动评估；评估报告决定实现深度/交互/是否分档与试点开关（`nfrApplicabilityPilot`） | 不改变本设计的核心口径与错误码语义；不重做 H1/H2/H4/H5/H7；成本评估不是 H3 的替代，未通过评估前不得全量启用分档/抽样 |

---

## 3. 校验器设计

### 3.1 新增模块与职责（高内聚、单一来源）

| 文件 | 职责 | 导出（接口） | 依赖 |
|---|---|---|---|
| `src/nfr-applicability.ts`（新增，约 500～650 行，可拆 `src/nfr-precheck.ts` 约 250 行） | ① 16 行适用性模型解析与校验；② 预检特征表与 `nfrApplicabilityPrecheck`；③ 挑战问句库 `NFR_CHALLENGE_QUESTIONS`（或从本模块 re-export）；④ `evaluateNfrApplicability`/`validateNfrChallenges`；⑤ record 绑定/失效/材料文案 helper | `checkNfrApplicability`、`parseNfrApplicabilityModel`、`nfrApplicabilityPrecheck`、`precheckHitAddressed`、`evaluateNfrApplicability`、`validateNfrChallenges`、`nfrApplicabilityRecordFor`、`nfrApplicabilityGateBlockers`、`nfrApplicabilityStatusText`、`nfrApplicabilityMaterialSection`、`NFR_APPLICABILITY_COLUMNS`、`NFR_PRIORITIES`、`NFR_EVIDENCE_MODES`、`NFR_CHALLENGE_QUESTIONS`、`NFR_TEXT_PLACEHOLDER`、`isMeaningfulNfrText`、`basisRefsValid`、`nfrRowKey` | `constants.ts`（`NFR_CATEGORIES`）、`types.ts`、`ui-design.ts`（界面判定）、`design-registry.ts`（IF/UI/MOD 结构信号）、`util.ts`（表格解析）、`nfr-codes.ts` |
| `src/nfr-codes.ts`（新增，约 40 行） | 错误码常量与文案前缀（OPT-02 前单一来源） | `NFR_CODES`、`nfrIssue(code, message)` | 无（纯常量） |
| `src/nfr-cost.ts`（新增，约 160 行；2026-12-18 修订，PR-0 起） | 成本评估事件 schema/采集 helper（`nfr.applicability.*` 事件字段、轮次/耗时/turn 统计、样本队列/基线对比汇总、报告指标计算）；**只读 metrics，不改变门禁安全规则** | `NFR_COST_EVENT_SCHEMA`、`nfrCostEvent(event)`、`collectNfrCostMetrics(state, events)`、`summarizeCostReport(samples, baseline)`、`validatePilotConfig(config, report)` | types/util（不 import service/gates） |
| `src/validation.ts`（修改） | 接入校验/一致性/报告/计划；保留 legacy 分支逐字不变 | `validateClarification(md, state?, options?)`、`validateSimpleDesign(md, state?)`、`validateP1/P2`、`validateTestPlan/Report`、`validateArtifact`、`checkNfrApplicability` 调用 | 新模块 |
| `src/gates.ts`（修改） | `nfrIndicatorsFor`/`nfrEvidenceIndicatorsFor` 实现或委托；clarifying/simple_design/clarification_review/simple_review/design/testing/GA 门禁 | 既有导出扩展 | 新模块 |
| `src/service/review.ts`（修改） | `reviewSubmit` 挑战/确认字段校验、合并、锁内求值、写 record、记录提交；设计评审继承检查 | 既有 | 新模块 |
| `src/service/review-input.ts`（修改） | 评审材料展示适用性表/预检/问句/挑战/结论 | 既有 | 新模块 |
| `src/service/clarify.ts`（修改） | 交付件重提交使 record 失效；`confirmScope` 用 state 校验；`allowedArtifacts` 不变 | 既有 | 新模块 |
| `src/service/dev.ts`（修改） | `defectRequiresNfrEvidence` 改用 `nfrEvidenceIndicatorsFor` | 既有 | 新模块 |
| `src/service/ga.ts`（修改） | `invalidateDownstream` 清 record；`deliverGa` 增加 NFR 适用性结论节 | 既有 | 新模块 |
| `src/service/common.ts`（修改） | brief/status/追溯表/指令 | 既有 | 新模块 |
| `src/constants.ts`（修改） | 模板 7.1/7.2（或 §6.1/6.2）、计划/报告零适用说明、检查项 CL-18/SM-16/P1-15/P2-15/TS-25、brief/persona 范围文字 | 既有 | 问句库放新模块，`NFR_CATEGORIES` 仍是唯一类别源 |
| `index.js`（修改） | `req_review_submit` schema/描述新增字段；`req_brief`/`req_status` 描述提示 | 既有 | — |
| `roles.js`（修改） | 质量评审人/设计/设计评审/测试 persona 同步；重生成 `cordis.patch.yml` | 既有 | — |

> 不做的事：不新建交付件 kind、不新建阶段、不新增 `req_*` 工具；`NFR_CATEGORIES` 不复制（新模块 `import` 它）。

### 3.2 `checkNfrApplicability(markdown, context, state?)`

```ts
export interface NfrApplicabilityCheckContext {
  kind: "clarification" | "simple-design";
  mode: ExecutionMode;                 // 标准/简易（阈值与模板列不同）
  requirements: string[];              // 用于校验 basisRefs 中的 REQ/ANG 引用
  precheck?: NfrPrecheckResult;        // 由调用方对 requirement+artifact 运行（避免重复扫描）
  /** 可选：通过 OPT-01 结构化 payload 传入已解析模型；缺省从 markdown 解析。 */
  structured?: { rows: NfrApplicabilityRow[]; metrics: NfrMetricRow[] };
}
export function checkNfrApplicability(
  markdown: string,
  context: NfrApplicabilityCheckContext,
  state?: RequirementState,
): { validation: ValidationResult; decision: NfrApplicabilityDecision };
```

校验步骤（按顺序，收集全部错误，不短路）：

1. **定位**：在 NFR 章节内 `parseAllTables` 找 7.1/§6.1 适用性表；找不到 → `ERR-NFR-001`；列缺失 → `ERR-NFR-001`；旧格式单表 → 同 `ERR-NFR-001`（enforced）。
2. **16 类齐全**：标准顺序遍历 `NFR_CATEGORIES`，要求每类恰好一行；缺失/重复/未知类别（含旧表里的非标准类别）→ `ERR-NFR-002`，错误文案列出缺失/重复/未知类别名（对标准与简易模式同样 16 类）。
3. **逐行字段**（按 `status`）：
   - `适用性` 取值必须是 `适用` 或 `不适用`（可接受英文 `applicable`/`inapplicable` 归一化）；否则 `ERR-NFR-003`。
   - `不适用` 行：`影响面与依据` + `依据引用` + `反证/再评估触发条件` 必须齐全且通过 `isMeaningfulNfrText`（阈值按 `mode`），否则 `ERR-NFR-004`；`依据引用` 必须至少一条可核查引用且 `REQ-NNN`/`ANG-NN` 合法存在，否则 `ERR-NFR-005`；`优先级` 必须为空/`—`，否则 `ERR-NFR-007`。
   - `适用` 行：`优先级` 必须为 `NFR_PRIORITIES` 之一，且 `影响面与依据`/`依据引用` 有效并无占位；`依据引用` 须含阈值/级别确认来源标记（`REQ-`/`提出人确认`/`澄清`/`评审确认`/`评审核认`/`基准` 等）；不适用行的触发条件列可空/`—`。缺/非法 → `ERR-NFR-007`。**阈值/优先级来源**与「由提出人/评审确认」的最终确认由 `nfrPriorityConfirmed` 在评审侧把关。
4. **指标表一致性**（7.2/§6.2）：解析指标表（缺表且存在适用行 → `ERR-NFR-006`）；每适用类别 ≥1 条指标行；每指标行类别必须是适用类别；`指标/目标值/测量方法` 有效且非占位（复用现有占位/长度规则，阈值可用现有 `target`/`measure` 非 `—` 判定，要求 ≥2 有效字符）；`证据模式` ∈ `automated|review`（缺省 `automated`）；简易模式 `设计措施` 必填且有效；标准模式不需要设计措施。不适用类别出现指标行、适用类别无指标行 → `ERR-NFR-006`。零适用（16 行全不适用）时指标表必须无有效数据行，且 NFR 章节出现 `零适用` 字样，否则 `ERR-NFR-006`。
5. **预检一致性**（`precheck`）：对每个 `status=inapplicable` 且被预检推定适用的类别，要求 `precheckHitAddressed(row, trigger)`：
   - 行文本（`impactSurface + rationale + basisRefs.join(" ")`）匹配该 feature 的**反驳 token**（§3.3 表；例如 FEAT-UI 需 `非界面|无界面|纯 CLI|纯命令` 等；FEAT-NET 需 `不联网|离线|无外部接口`；FEAT-CODE 需 `无代码|纯文档|仅配置` 或对可维护性/可测试性明确 `评审|结构测试|静态检查|CR-11|CR-12|CR-13`）；或
   - 行 `basisRefs` 引用的章节/REQ 在 `precheck.ignoredSignals` 中（范围外/否定语境已记录）；或
   - 该 feature 属于**已消解**：`row.falsificationTrigger` 的处置说明与该命中对应（仅结构化来源可用）。
   未满足 → `ERR-NFR-008`（错误文案带命中 feature、来源、推定类别、所需反驳说明/示例）。可维护性/可测试性：若 `FEAT-CODE` 命中而判不适用，要求同时满足「明确说明无代码/结构变更依据」**或**「说明由评审（CR-11/12/13）与结构测试/静态检查覆盖」；否则 `ERR-NFR-008`；即使通过，校验层给 warning 提醒「零适用不等于跳过 DFX 定性审查」（`buildToolchain`/DFX/评审检查项仍执行）。
6. **零适用初步判定**：16 行全 `inapplicable` → `decision.mode="zero"`；否则 `"some"`。只做表格层判定；挑战/确认由 `evaluateNfrApplicability` 补齐。`decision.indicators` = 指标行 `indicator`（去重、保序）；`decision.evidenceIndicators` = `evidenceMode==="automated"` 且 `priority` ∈ {release-blocker, required} 的指标；`decision.zeroApplicability` 对应 mode。
7. **返回**：`validation` 含 errors/warnings；`data.nfrApplicability` 摘要写入调用方 `validateClarification`/`validateSimpleDesign` 的 `data`；对 enforced 之外的调用，本函数不运行（legacy 旧逻辑）。

**接口调用点**（实现必须逐项改到，否则 enforced 不生效）：
- `src/validation.ts`:
  - `validateClarification` 新增 `state?: RequirementState` 与 `options?`（保留 `denylist` 默认值，签名建议 `(markdown, state?, options?: { denylist?: string[] })`；既有测试都只传 1 个参数，兼容）；enforced 分支替换原 `1333-1391` 的 NFR 块；输出 `data.nfrIndicators`、`data.nfrApplicability = { mode, rows, metrics, precheck }`。
  - `validateSimpleDesign` 已接受 `state?`（`1953-2117`），enforced 分支替换 `2024-2086`；指标表需 `设计措施`。
  - `validateP1` 内部 `validateClarification(clarificationMarkdown)`（`1539`）传 state；`validateP2` 经 P1 data（`1748`）或传 state 的 `validateP1` 获取；DFX 关键词检查（`1683-1694`）在零适用时仍执行（DFX 定性审查）；增加继承声明检查（§5.1）。
  - `testRegistry`（`2198-2222`）签名扩展接收 `state?` 或在调用方直接算 `decision`；`validateTestPlan`（`2520` 已收 state）与 `validateTestReport`（`2941` 收 state）把 state 传入。
  - `validateArtifact`（`3336-3412`）：`validateClarification(content, state)`；其余已传 state。
- `src/gates.ts`：`validateClarification(clarification)`（`:353`）传 state；`nfrIndicatorsFor`（`:246`）与 testing 分支（`:486-504`）改委托新模块（§3.7）。
- `src/service/clarify.ts:186` `confirmScope` 内 `validateClarification(clarification)` 传 state。
- `src/service/common.ts:707`、`:867` 的 `validateClarification` 传 state。
- `src/validation.ts:1539`、`:2219` 见上。

### 3.3 `nfrApplicabilityPrecheck(input)`

```ts
export interface NfrPrecheckInput {
  requirementMarkdown: string;
  clarificationMarkdown?: string;
  simpleDesignMarkdown?: string;
  designP1Markdown?: string;
  designP2Markdown?: string;
  /** 可选：已解析的结构信号（复用 design-registry/ui-design，避免各服务重复建）。 */
  designEntries?: { kinds: string[]; ids: string[] };
}
export function nfrApplicabilityPrecheck(input: NfrPrecheckInput): NfrPrecheckResult;
export function precheckHitAddressed(row: NfrApplicabilityRow, trigger: NfrPrecheckTrigger): boolean;
```

**信号与特征表**（单一来源 `NFR_PRECHECK_FEATURES`；`presumedCategories` 用 16 类标准名）：

| feature | 标签 | 检测信号（结构化优先 + 关键词） | 推定适用类别 | 反驳 token（判不适用时必须出现） |
|---|---|---|---|---|
| FEAT-UI | 界面/前端 | 显式 `界面类需求：是`（复用 `uiRequirementDeclaration`/`isUiRequirement`，`src/ui-design.ts:17,37,64`）；澄清元素清单 `UI-\d{3}`；设计映射表/交付文件含前端资产（复用 `isFrontendAssetPath`，`src/smoke.ts:148`）；关键词 `前端|GUI|页面|界面|浏览器|DOM|CSS|视口`（仅在功能需求/原型/设计正文，且剔除范围外/否定语境） | 易用性/可访问性、兼容性、性能/容量 | `非界面|无界面|不做界面|纯\s*(CLI|命令行|脚本|库)|无前端` |
| FEAT-NET | 外部接口/网络 | 契约项 `IF/FIELD/FRAME` 存在且涉及外部服务/HTTP/端口/API/数据库/消息；关键词 `外部接口|外部服务|第三方|HTTP|HTTPS|REST|WebSocket|网络请求|远程调用|API|SLA`（剔除范围外/否定） | 可用性/可靠性、安全、兼容性、性能/容量、可观测性 | `无外部接口|不联网|离线|仅本地|纯函数|不经网络|无网络` |
| FEAT-PERSIST | 持久化/存储 | 设计 `MOD` 路径/接口含 db/store/repo/file/fs；关键词 `数据库|持久化|写入文件|落盘|本地存储|缓存|保存状态|SQLite|JSON 文件` | 可用性/可靠性、数据保留/备份、性能/容量、隐私/数据保护（含个人信息时追加） | `无持久化|不落盘|不写文件|纯内存|仅临时文件|无状态` |
| FEAT-PRIVACY | 隐私/敏感数据 | 关键词 `个人|隐私|账号|密码|凭证|token|敏感|脱敏|加密|身份证|手机号|邮箱|生物特征|日志.*用户`；REQ 数据字段含用户/身份类 | 隐私/数据保护、安全、合规 | `无个人|不含个人|无敏感|不采集|匿名|不落日志` |
| FEAT-SEC | 安全/权限 | 关键词 `权限|角色|鉴权|认证|登录|越权|注入|上传|下载|路径穿越|执行外部命令|不可信输入|输入校验`；CLI 接收文件/命令/网络参数 | 安全、隐私/数据保护 | `无权限|无鉴权|可信输入|不处理不可信|无外部输入|纯常量输入` |
| FEAT-CONCURRENCY | 并发/定时/异步 | 关键词 `并发|并行|异步|定时|队列|重试|锁|多进程|多线程|会话|断线|重连|顺序|幂等|定时器`；状态/流程含队列/会话 | 可用性/可靠性、性能/容量、可扩展性 | `单线程|无并发|单进程|不涉及并发|同步顺序|无会话` |
| FEAT-AVAIL | 失败/恢复 | 关键词 `失败|重试|超时|降级|恢复|回滚|崩溃|幂等|一致性|容错|断连` | 可用性/可靠性 | `无故障|无重试|无外部依赖|纯计算|不会失败` |
| FEAT-SCALE | 可扩展性 | 关键词 `插件|扩展点|新类型|多数据源|规则引擎|可配置|未来.*扩展` | 可扩展性 | `无扩展|单场景|固定类型|不新增类型` |
| FEAT-COMPAT | 兼容性 | 关键词 `兼容|旧版本|旧数据|旧接口|迁移|向后兼容|运行时版本|平台|操作系统` 或技术栈声明了多运行时 | 兼容性、可移植性/部署 | `不兼容旧|无旧版本|全新|无迁移|单一平台固定` |
| FEAT-DEPLOY | 部署/多环境 | 关键词 `部署|安装|打包|容器|Docker|CI|多环境|发布|升级|回滚|构建脚本|可执行文件` | 可移植性/部署、兼容性、运维/可操作性 | `单机|本地运行|无部署|不打包|无多环境` |
| FEAT-I18N | 本地化/国际化 | 关键词 `多语言|国际化|i18n|本地化|时区|地区|翻译|货币` | 本地化/国际化、兼容性 | `单语言|仅中文|不涉及多语言` |
| FEAT-REG | 合规 | 关键词 `合规|法规|监管|审计|留痕|许可证|License|保留期|等保|合同` | 合规、数据保留/备份 | `无合规|不涉及合规|无监管|无审计` |
| FEAT-COST | 成本/资源 | 关键词 `成本|费用|计费|配额|云资源|内存|磁盘|资源上限|大规模|调用次数` | 成本/资源、性能/容量 | `无额外成本|免费|本地|无云|无配额` |
| FEAT-OPS | 运维/可观测 | 关键词 `服务|守护|后台任务|监控|告警|日志|指标|运维|值班|健康检查` | 可观测性、运维/可操作性、可用性/可靠性 | `无服务|本地工具|无运维|无告警|无日志` |
| FEAT-DATA | 数据导入导出/批量 | 关键词 `导入|导出|批量|批处理|数据量|放大|全量|增量` | 性能/容量、数据保留/备份、隐私/数据保护 | `无批量|不导入|不导出|单条` |
| FEAT-CODE | 代码/结构变更（默认） | 结构化：设计 `MOD/IF/FIELD/FRAME/UI` 存在或 `FILE` 路径；关键词 `模块|函数|类|脚本|接口|实现|重构|文件`；需求类型为 normal/hotfix 默认命中（无代码类信号且显式 `纯文档/仅配置` 除外；可从设计交付文件非空判断） | 可维护性、可测试性 | `无代码|纯文档|仅配置|不涉及代码` **或** `评审|结构测试|静态检查|代码评审|CR-11|CR-12|CR-13` |

**扫描规则（防 E9 式误报）**

1. **结构化优先**：`uiRequirementDeclaration`/`isUiRequirement`、`buildDesignRegistry` 的 `IF/FIELD/FRAME/UI/MOD` 与 `files`、技术栈/运行方式、`smokeRequirement` 判定结果等为 `strength:"structured"`；关键词为 `"keyword"`。
2. **排除范围外/不做/否定语境**：按既有 `ui-design.ts` 的章节匹配方式剔除 `范围外|不做|非目标|范围框定` 章节与代码块；命中行含否定（`不涉及|无需|不做|不支持|不会|非界面类需求|不含|没有|排除`）且没有正向语境时不触发，并记入 `ignoredSignals`（审计）。
3. **不重复实现判定**：界面/前端复用 `ui-design.ts` 导出与 `isFrontendAssetPath`；不另写一套「界面类需求」正则常量（单一来源）。`smoke.ts` 的 `smokeRequirement(state)` 依赖 state，若输入只有文本则用 `ui-design.ts` 的 `isUiRequirement`。
4. **只作提示/阻断条件，不靠模型自填绕过**：预检结果写入 record.precheck 与评审材料；预检命中但交付件判不适用必须给反驳 token 的机制级理由并在挑战中被维持；`precheck` 不直接决定适用性（最终仍由 16 行表 + 挑战确定），但「未消解命中」会阻断零适用/触发失效。
5. **重评比较**：`record.precheck.triggers` 记录确认时的 feature 集合；后续（设计阶段/评审提交）重新运行预检，若出现**新 feature** 且其 `presumedCategories` 中的类别在记录为 `inapplicable` → 记录失效（`ERR-NFR-014`）。同一 feature 在确认时已存在并已给出反驳理由并被 challenge 维持的，不因再次出现而失效。

### 3.4 零适用判定与 `evaluateNfrApplicability`

```ts
export interface EvaluateNfrApplicabilityInput {
  artifactKind: "clarification" | "simple-design";
  artifactMarkdown: string;
  artifactHash: string;
  artifactVersion: number;
  sourceMode: ExecutionMode;
  requirements: string[];
  precheck: NfrPrecheckResult;
  /** 本轮评审同一哈希下已提交 + 本次提交的挑战（服务端已写身份/时间/哈希）。 */
  challenges: NfrChallengeRecord[];
  reviewerRole?: Role;                         // 当前提交评审人的角色（必须=必需评审人）
  confirmation?: {
    nfrApplicabilityConfirmed?: boolean;
    nfrPriorityConfirmed?: boolean;
  };
  /** 2026-12-18 修订：挑战档位（默认 full；仅 operator 配置试点 + 已批准成本评估报告时可为 sampled）。 */
  challengeProfile?: NfrChallengeProfile;
  /** sampled 档案的抽样策略/必须覆盖项（与配置/批准报告一致，服务端传入，不接受客户端自报）。 */
  samplePolicy?: { minPerRequirement?: number; mustIncludePrecheckHits?: boolean; riskStratified?: boolean };
  /** 可选：同轮既有记录（用于合并审计）；不存在则从挑战集合求值。 */
}
export interface EvaluateNfrApplicabilityResult {
  decision: NfrApplicabilityDecision;
  record?: NfrApplicabilityRecord;             // 结论成立时构造；由 reviewSubmit 写入 state
  errors: string[];
  warnings: string[];
}
export function evaluateNfrApplicability(input: EvaluateNfrApplicabilityInput): EvaluateNfrApplicabilityResult;
```

判定规则：

1. 先跑 `checkNfrApplicability`（表结构/字段/预检）；其 errors 直接进入 `errors`（`ERR-NFR-001..008`）。
2. 表结构有效后：
   - **mode=some**：对每个 `inapplicable` 类别要求至少 1 条有效挑战且 `verdict==="upheld"`（有 `overturned` → `ERR-NFR-009` 并提示必须改为适用补指标）；要求 `confirmation.nfrPriorityConfirmed===true`（否则 `ERR-REV-031`/`ERR-NFR-007`）；要求 `reviewerRole` 为该阶段必需评审人且 `challengedBy===reviewerRole`。适用类别无需挑战（挑战库仍可用于质疑）。
   - **mode=zero**：除上述外，还要求：
     a. **16 类全覆盖挑战**：每个类别 ≥1 条挑战且最新裁定 `upheld`（`overturned` → `ERR-NFR-009`）；
     b. 每条挑战 `category` 属于 16 类且对应行 `status==="inapplicable"`；`question` 归一化后必须等于 `NFR_CHALLENGE_QUESTIONS[category]` 中某问句（或 `questionId` 命中问句库且与 `question` 一致），否则 `ERR-NFR-010`；
     c. `answer`、`reason` 通过 `isMeaningfulNfrText`（标准 ≥8 / 简易 ≥6 有效字符，非占位）；`question` 非占位；`verdict` ∈ `upheld|overturned`；`challengedBy` 存在且为角色合法值；`challengedAt` 为 ISO 时间；`artifactHash` 等于当前 artifactHash（不一致 → `ERR-NFR-011`）；同一类别多轮提交时以最新为准，但同一哈希下不得同时存在矛盾终态（如一条 upheld 一条 overturned 且无新的时间顺序）→ `ERR-NFR-010`；
     d. `confirmation.nfrApplicabilityConfirmed===true` 且由必需评审人提交（`reviewerRole` 校验；作者/主控/其他角色在 reviewSubmit 阶段被 `ERR-REV-030` 拒绝）；`confirmedBy` 由服务端写入 `reviewerRole`（永不取客户端值）；
     e. `precheck` 中没有对该结论构成「未消解命中」的行（§3.2 第 5 步）；命中已由强理由 + 反驳 token 消解且挑战 upheld 的，视为已消解，不阻断零适用；
     f. 无 `overturned`。
   - **sampled 试点档案（2026-12-18 修订，仅成本评估试点；默认 full）**：仅当 `state.nfrApplicabilityPilot.mode==="sampled-pilot"` 且其引用已批准《成本评估报告》（`validatePilotConfig` 通过、报告存在且摘要匹配、由独立评审+真人确认）时允许，否则 `ERR-NFR-015`。仍强制：16 行齐全/字段/依据/反证/预检；**全部 16 行都必须由评审逐类结构化确认**（`upheld` 维持不适用/适用/推翻，不能空过或省略）；`nfrApplicabilityConfirmed=true`；不适用行的**深度挑战问句/答辩**可按预检与风险分层抽样，但必须覆盖：全部预检命中类别、全部预检命中但判不适用类别、安全/隐私/合规/可维护性/可测试性等风险类别、operator 配置的最低样本数；抽样政策与抽样/未抽样类别写入 `sampleAudit`；未被抽中的不适用类别仍须在 16 行中逐类确认；不适用行仍须完整影响面/依据/反证；挑战记录仍需符合 §3.5 结构；不满足 → `ERR-NFR-015/016`，不产出 record；任何阶段可升级为 full 补挑战。**sampled 不降低以下安全要求**：16 类逐类判定、影响面/依据/反证、预检一致性、结构化确认、绑定哈希/版本与失效、零适用只免 nfr 指标/证据；不得由 AI/主控启用或自报 profile。
   - 任一不满足 → `mode` 仍是 `"zero"`（不静默改成 some），但 `errors` 非空，`record` 不产出；`reviewSubmit` 对 approved 直接拒绝。
3. 结论成立时构造 `record`：`rows`（16 行按标准顺序，回填每行 `challenge` 最新裁定快照）、`metrics`、`precheck`、`challenges`（全量）、`confirmation {confirmedBy: reviewerRole, confirmedAt: now, artifactKind, artifactHash, artifactVersion, schemaVersion:1, mode, applicabilityConfirmed: zero?true:true, priorityConfirmed: some?true:false}`、`challengeProfile`（默认 `full`；sampled 时附 `sampleAudit`/`pilot{reportId,reportDigest}`）、`status:"confirmed"`。
4. 绑定校验 helper：`nfrApplicabilityRecordFor(state)` 比较 `record.artifactKind` 对应 `state.artifacts[kind]` 的 `sha256`/`version`、`sourceMode===executionMode(state)`、`record.schemaVersion===1`、`record.status==="confirmed"`、**`record.challengeProfile` 与当前 state/配置一致（记录创建时的 profile 快照；sampled 记录必须有有效 pilot 报告引用与 sampleAudit，否则 stale/`ERR-NFR-011/015`）**；不符返回 `staleReason`（`ERR-NFR-011`）。`decision.mode` 为 `"legacy"` 时所有 helper 退化为旧逻辑（`nfrIndicatorsFor` 旧路径）。

### 3.5 `validateNfrChallenges`（提交侧）

```ts
export function validateNfrChallenges(input: {
  stage: Stage;
  reviewer: Role;
  requiredReviewers: Role[];
  artifactHash: string;
  challenges: Array<Partial<NfrChallengeRecord>>;  // 来自 req_review_submit（不含身份/时间/哈希）
  decision: "approved" | "changes_requested";
  rows: NfrApplicabilityRow[];
  mode: "zero" | "some";
  /** 2026-12-18 修订：挑战档位（默认 full；sampled 仅试点并需报告/配置校验，服务端传入）。 */
  challengeProfile?: NfrChallengeProfile;
  samplePolicy?: { minPerRequirement?: number; mustIncludePrecheckHits?: boolean; riskStratified?: boolean };
}): { normalized: NfrChallengeRecord[]; errors: string[] }
```

- 仅 `clarification_review`/`simple_review` 可提交挑战/确认字段；其他阶段出现 → `ERR-REV-030`（由 `reviewSubmit` 入口拒绝）。
- **挑战档位（2026-12-18 修订）**：默认 `full`（16 类逐类挑战问句/答辩/裁定）；`sampled` 仅当 operator 配置 `nfrApplicabilityPilot.mode==="sampled-pilot"` 且 `reportId/reportDigest` 指向已批准《成本评估报告》（经独立评审+真人确认、摘要匹配）时由服务端按需求创建时快照传入；`validatePilotConfig` 失败/客户端自报 profile → `ERR-NFR-015`；sampled 下抽样未覆盖必须项（预检命中类别/安全隐私类别/最低样本数）或未完成 16 行逐类确认 → `ERR-NFR-016`；挑战归一化后写入 challenge 记录，服务端不采信客户端 profile/抽样声明。
- 归一化：`category` 去空白；`questionId` 可省略→按 `question` 在问句库中唯一匹配反查；`question` 必须命中该类别问句库（规范化比较：去空白/全半角标点）；`answer`/`reason` 非占位且长度达标；`verdict` 合法；`challengedBy=reviewer`、`challengedAt=now`、`artifactHash=currentHash` 由服务端填入（客户端同名值忽略/覆盖并警告）。
- `decision="changes_requested"`：允许挑战不完整/含 overturned（用于记录质询与推翻）；但仍校验每条记录的结构与问句归属合法（避免垃圾数据）；不写 state record。
- `decision="approved"`：调用 `evaluateNfrApplicability` 求全量成立；不成立抛错 `ERR-REV-031`/`ERR-NFR-009`/`ERR-NFR-010`，不写任何状态。
- **不得自证**：作者角色（clarifier/designer-p2）不通过 `assertRole(requiredReviewers)`；`req_artifact` 没有写入 `nfrApplicability` 的入口；挑战/确认只从 `ReviewSubmission` 读取；`state.nfrApplicability.confirmation.confirmedBy` 只由 `context.agent` 写入。

### 3.6 与现有 NFR 最低行数/类别规则的替换与兼容

| 模式 | 现状（legacy 保留） | enforced（新需求） |
|---|---|---|
| 标准澄清 | 单表、≥8 行、≥6 类、≥1 适用指标、适用性/理由列 | 16 类适用性审查表齐全 + 指标表仅适用类别；**不再强制 ≥8 行/≥6 类/≥1 指标**；零适用合法但必须 §3.4 成立 |
| 简易设计 | 单表、≥4 行、≥4 类、≥1 适用指标、设计措施 | 16 类适用性审查表齐全 + 指标表（含设计措施）仅适用类别；**不再强制 ≥4 行/≥4 类/≥1 指标**；零适用合法但必须 §3.4 成立 |
| 判定开关 | `state` 缺省/`nfrApplicabilityMode !== "enforced"` | `createRequirementState` 对新建需求写 `nfrApplicabilityMode: "enforced"`；`validateClarification(md)` 无 state 时=legacy（既有单测不变） |
| 模板列 | 旧 6 列 | 适用性审查表 6 列（§2.3）；指标表新列 `证据模式` + `依据引用` |

- 替换的是「最低行数/类别强制 + 至少一个适用指标」；**保留**：适用项必须有指标/目标/测量（以及简易的设计措施）、不适用项必须有理由（升级为影响面+依据+反证）、NFR 指标必须进入测试计划/报告（some 时）、DFX 设计响应（P1/P2）与 DFX 定性审查不变。
- 标准/简易共用的 16 类顺序与名称来自 `NFR_CATEGORIES`；简易模式只放宽理由长度与合并设计响应，不放宽类别齐全、依据引用、反证触发条件、独立挑战与确认。
- 对旧交付件的判定（enforced vs legacy）以 **state 模式**为准（不是「表格长什么样」）：旧 state → legacy 并 warning；新 state（enforced）→ 旧表直接 `ERR-NFR-001`。这样在途需求不被破坏、新需求严格（§6）。

### 3.7 与 H1 证据校验的接口（`nfrIndicatorsFor` 语义扩展）

```ts
// src/gates.ts（既有导出扩展；实现委托 src/nfr-applicability.ts）
export function nfrIndicatorsFor(state: RequirementState): string[] {
  // legacy: 既有行为（clarification/simple-design 的 NFR 表适用指标）
  // enforced: decision.indicators（全部适用指标；零适用 → []）
}
export function nfrEvidenceIndicatorsFor(state: RequirementState): string[] {
  // legacy: 同 nfrIndicatorsFor（保持旧门禁行为）
  // enforced: decision.evidenceIndicators（automated 且 priority ∈ {release-blocker, required}）
}
```

- **testing 门禁**（`src/gates.ts:486-504`）：把 `nfrIndicatorsFor(state).length > 0` 的条件改为 `nfrEvidenceIndicatorsFor(state).length > 0`；无适用需证据指标（含零适用、仅 observational、仅 review 模式）时不再要求报告 NFR 章节出现 EV 编号/证据（零适用成立 → 不要求 nfr EV）。H1 落地后用 `nfrEvidenceBlockers(state, report, fingerprint)` 替换该分支，数据来源仍是这两个函数；H1 的逐指标匹配用 `evidenceIndicators`。GA 门禁复用 `validateTestReport`，不另写分支。
- **test-plan §3 / test-report §4**：覆盖检查使用 `nfrIndicatorsFor`（全部适用指标，含 review 模式）；零适用走零适用文案校验（§5.5）。review 模式指标必须在计划/结果中体现「评审/结构测试」验证口径（不强制 nfr EV）。
- **P1/P2 设计**：`nfrIndicators` 仍来自 `validateClarification(..., state).data.nfrIndicators`（全部适用指标）；零适用 → 无指标响应要求，但 DFX 七类定性审查与可靠性/可观测性等现有校验继续。
- **缺陷验证**：`defectRequiresNfrEvidence`（`src/service/dev.ts:639-645`）将 `nfrIndicatorsFor(state).length > 0` 改为 `nfrEvidenceIndicatorsFor(state).length > 0`；`touchesExecutionPath===true` 仍直接返回 true（IMP-0038 保留，零适用不放宽，H7 后改为 `affectedNfrIds`）。`defectNfrEvidenceBlocker`（`:651-676`）不变。
- **common.ts 追溯表**（`:865-889`）：`nfrIndicators` 为空（零适用）时输出「零适用（经逐类挑战确认；哈希 …）」而非空表；`NFR：0` 标注。
- **兼容 H1 先落地**：若 H1 的 `nfrEvidenceBlockers` 已存在，本设计只改其指标来源为 `nfrEvidenceIndicatorsFor` 并传 `decision`；不复制证据校验逻辑，不重定义 `kind/exit/fingerprint` 规则。

### 3.8 错误码表（本设计新增；登记进 OPT-02 时新增 `NFR` 域）

| code | 触发 | 位置 |
|---|---|---|
| `ERR-NFR-001` | enforced 下缺 NFR 适用性审查表 / 表列缺失 / 无法解析（含旧格式单表） | `validation.ts`、`nfr-applicability.ts` |
| `ERR-NFR-002` | 16 类不齐全、重复、未知类别名（标准与简易模式均适用） | `nfr-applicability.ts` |
| `ERR-NFR-003` | 适用性取值非法（非 适用/不适用） | `nfr-applicability.ts` |
| `ERR-NFR-004` | 不适用行缺影响面/理由/反证触发条件，或占位/空泛/过短；适用行影响面/理由占位 | `nfr-applicability.ts` |
| `ERR-NFR-005` | 依据引用缺失/不可核查（无有效引用形态、REQ/ANG 不存在、占位） | `nfr-applicability.ts` |
| `ERR-NFR-006` | 适用行缺指标/目标值/测量方法/证据模式/设计措施；指标行与适用类别矛盾（适用无指标、不适用有指标）；零适用却有指标行或缺少「零适用」声明 | `validation.ts`（指标表解析）、`nfr-applicability.ts` |
| `ERR-NFR-007` | 适用行缺优先级/非法优先级；优先级写入不适用行；阈值/级别无确认来源（设计自填）；`nfrPriorityConfirmed` 缺失 | `nfr-applicability.ts`、`review.ts` |
| `ERR-NFR-008` | 预检命中但判不适用且未给机制级理由/反驳依据（含可维护性/可测试性未说明评审/结构测试覆盖） | `nfr-applicability.ts` |
| `ERR-NFR-009` | 零适用结论不成立：挑战未覆盖全部 16 类、存在 `overturned`、未显式确认（`nfrApplicabilityConfirmed!==true`） | `nfr-applicability.ts`、`review.ts` |
| `ERR-NFR-010` | 挑战记录非法/不完整：问句不在问句库、类别不匹配、答辩/裁定占位、重复矛盾、`challengedBy` 非提交评审人、时间/身份异常 | `nfr-applicability.ts`、`review.ts` |
| `ERR-NFR-011` | 记录绑定失效：交付件哈希/版本/schemaVersion/sourceMode 不一致，或 CR/重提交后旧结论未清 | `validation.ts`、`gates.ts`、`review.ts`、`clarify.ts` |
| `ERR-NFR-012` | 设计与结论不一致：设计新增未经确认 NFR/指标、继承声明缺失或哈希不符、以设计自填阈值/级别 | `validation.ts`（P1/P2）、`review.ts`（设计评审） |
| `ERR-NFR-013` | 测试计划 §3 / 测试报告 §4 与结论不符：零适用未写「零适用（经逐类挑战确认）」+ 确认记录/哈希、零适用却列指标、适用指标缺验证方案/结果 | `validation.ts` |
| `ERR-NFR-014` | 预检新命中导致已确认记录失效（设计/后续语料出现确认时不存在的新 feature，且其推定类别在记录为不适用） | `validation.ts`（设计校验）、`review.ts` |
| `ERR-NFR-015` | 试点/抽样配置非法：非 operator 配置、缺已批准《成本评估报告》/引用摘要不匹配/报告未被独立评审+真人确认、`nfrApplicabilityPilot` 与记录 `challengeProfile` 矛盾、客户端自报 profile、样本低于下限 | `nfr-cost.ts`/`nfr-applicability.ts`/`review.ts`/`gates.ts` |
| `ERR-NFR-016` | sampled 档案下挑战抽样/确认覆盖不足：未覆盖全部预检命中类别或命中仍判不适用类别、未覆盖安全隐私等强制类别/最低样本数、16 行中任一行缺少评审逐类确认 | `nfr-applicability.ts`/`review.ts` |
| `ERR-NFR-017` | 成本评估报告缺失/被篡改/未获独立评审与真人确认，或实现/试点启用发生在成本评估 go 决策之前；主控/AI 自行批准无效 | `nfr-cost.ts`/配置校验/PR-0 验收门 |
| `ERR-NFR-018..019` | 预留（后续 H3 修订/缺陷证据交互） | — |
| `ERR-NFR-020..029` | 预留 H1 NFR 证据门禁 | — |
| `ERR-NFR-030..039` | 预留 H2 NFR-ID 注册表/匹配 | — |
| `ERR-NFR-040..049` | 预留 H4/H5/H7 测量/实测值/`affectedNfrIds` | — |
| `ERR-REV-030` | 非 `clarification_review`/`simple_review` 或非必需评审人提交挑战/确认字段；作者/主控自确认 | `review.ts` |
| `ERR-REV-031` | 评审批准时 NFR 适用性结论未成立（挑战不完整/有 overturned/零适用未确认/有适用项未确认优先级）——拒绝批准 | `review.ts` |

> 说明：`ERR-NFR-*` 为 H3 号段；与 H2 实体 ID `NFR-001`、挑战问句 `NFRQ-01-1` 均不同形态、不冲突。实现时所有新错误文案以 `[ERR-NFR-xxx]` 开头、经 `nfrIssue` 输出；OPT-02 落地后 `pushIssue` 迁移时 `errors` 中的旧文案兼容层继续保留（新规则只新增码，不改旧码语义）。

---

## 4. 评审与挑战流程

### 4.1 负责阶段与评审人

| 阶段 | 角色 | 职责 |
|---|---|---|
| `clarification_review`（标准） | `req-quality-reviewer`（唯一必需评审人） | **确认点**：逐类挑战不适用类别，提交 `nfrApplicabilityChallenges`；零适用提交 `nfrApplicabilityConfirmed=true`；有适用项提交 `nfrPriorityConfirmed=true`；批准后触发 record 写入 |
| `simple_review`（简易） | 同上 | **确认点**：同一套规则（简易阈值更低、16 类仍齐全） |
| `design_p1_review` / `design_p2_review` | 现有评审人（`req-clarifier`+`req-reviewer-p1` / `req-designer-p1`+`req-reviewer-p2`） | **只复核/继承**：核对设计引用确认记录哈希、未新增未确认 NFR、未触发不适用类别的再评估条件（P1-15/P2-15）；发现新触发面 → 提 finding，由主控开 CR 重走澄清/简易设计并重新挑战；不得在此阶段重新确认/覆盖记录 |
| `test_design` / `test_code_review` / `testing` | `req-tester` / `req-code-reviewer` | 按结论写测试计划 §3/报告 §4；零适用不编造指标/证据；`reviewSubmit` 仅检查结论与计划/报告一致性（TS-25） |
| `ga_analysis` / `ga` | `req-improvement-analyst` / `req-lead` | GA 材料与文档展示结论；GA 前 record 仍须绑定当前交付件且有效；GA 文档写「NFR 适用性结论」节 |
| `code_review` | `req-code-reviewer` | 材料展示结论（零适用/适用集）；不重新确认；若实现引入与结论矛盾的显著特征（如声称「无外部接口」却新增网络调用）→ 提 finding/CR 线索（不静默） |
| PR-0 成本评估（2026-12-18 修订；不属于需求流程阶段） | 实现/试点负责人 + 独立评审人（非作者）+ 真人确认 | 在 H3 全量实现前产出《成本评估报告》/试点数据/go-no-go 或调整方案；**不得由主控或实现 AI 自我批准**；结论决定实现深度/交互/分档与是否启用试点 profile（§4.7）；不改变上述确认点与评审人 |

- **为什么确认点是澄清/简易评审**：需求特征（范围、范围外、技术栈、运行方式、界面/数据/接口）在澄清/简易设计阶段冻结；设计阶段只继承，避免「设计者自行扩/缩 NFR」。若 CR 打开，流程回到澄清/简易设计（`src/service/ga.ts:126-155`），结论在重新冻结前必须重新挑战。
- **设计阶段复核规则**：清晰、可执行、不重复确认：
  1. 设计件（P1/P2/simple）须引用当前 record 的哈希前缀（`NFR 适用性结论：<零适用|适用类别...>（哈希 <hash12>）`），缺失/不符 → `ERR-NFR-012`；
  2. 设计的 DFX/NFR 章节只响应 `decision.indicators`（适用指标），不得新增指标/类别或自定阈值/优先级——新增须走 CR（review 侧 P1-15/P2-15 + 校验器 precheck 新特征命中 `ERR-NFR-014`）；
  3. 设计评审 `reviewSubmit` 前对设计件运行 `nfrApplicabilityDesignReviewBlockers(state, kind, content)`（继承声明哈希 + precheck 新命中 + 设计 NFR/指标不得越出记录）；不通过拒绝批准（`ERR-NFR-012/014`）；
  4. 不适用类别的 DFX 定性审查（可靠性/性能/安全/可维护性/可测试性/可观测性/兼容性关键词与 P1/P2 现有检查）**不因零适用免除**。

### 4.2 评审提交 schema 扩展

**`index.js` `req_review_submit`**（`tool` 定义 `:445-497`）新增参数（全部可选，仅 clarification_review/simple_review 接受提交，其他阶段传入即被服务层拒绝）：

```js
nfrApplicabilityChallenges: arr(
  obj(
    {
      category: str('NFR 类别（16 类标准名之一，如 安全、可维护性）'),
      questionId: str('挑战问句 ID（NFRQ-xx-y；可省略，按 question 文本匹配问句库）'),
      question: str('对应该类别的挑战问句（取自 NFR_CHALLENGE_QUESTIONS）'),
      answer: str('答辩依据（交付件中的影响面/依据引用摘要，非占位）'),
      verdict: enumOf(['upheld', 'overturned'], 'upheld 维持不适用 / overturned 推翻为适用'),
      reason: str('裁定理由（为何维持/推翻）'),
    },
    ['category', 'question', 'answer', 'verdict', 'reason'],
  ),
  'NFR 适用性逐类挑战记录（clarification_review/simple_review 评审人提交；按类别至少一条；零适用要求 16 类全部 upheld）',
),
nfrApplicabilityConfirmed: bool('零适用显式确认（仅澄清/简易评审批准时有效；须逐类挑战全部 upheld）'),
nfrPriorityConfirmed: bool('确认适用 NFR 的阈值与优先级由需求提出人/评审确认（有适用项时批准必需）'),
```

描述文字更新：说明作者/主控不能提交；`challengedBy`/`challengedAt`/`artifactHash` 由插件在锁内按会话身份写入；零适用必须 `nfrApplicabilityConfirmed=true`；存在 `overturned` 不能批准；批准前插件重新求值。**2026-12-18 修订**：`req_review_submit` **不新增**客户端可传的 `challengeProfile`/试点开关字段；档位只来自 operator 配置的 `state.nfrApplicabilityPilot`（创建时固化），默认 `full`；评审 brief/材料提示当前档位与（若 sampled）必须覆盖的类别/最低样本数。

**`src/types.ts`**：`ReviewSubmission` 新增三个可选字段（§2.2）；`ReviewCycle` 不改结构（挑战/确认存于 submission，审计天然保留）；`ReviewInputDelivery` 不改。

**`src/service/review.ts` `reviewSubmit`**（`152-409`）流程（全部校验在 `withState` 内以最新 state 重做，防止 TOCTOU；现有 `assertReviewInput` 已在锁内）：

1. 入口（锁外快速失败）：
   - 若 `input` 含 `nfrApplicabilityChallenges`/`nfrApplicabilityConfirmed`/`nfrPriorityConfirmed` 且 `input.stage` 不是 `clarification_review`/`simple_review` → 抛 `ERR-REV-030`；
   - `input.stage` 为 `clarification_review`/`simple_review` 且 `decision==="approved"` 时，先做基本字段形状校验（数组/布尔类型）并记录；`decision==="changes_requested"` 允许挑战不完整。
2. 锁内（`withState` 回调中）：
   - 取当前 `currentHash`（交付件 sha256）与 `artifacts[artifactKind]` 的 `version`；取当前 `review`（`review.artifactHash===currentHash` 的 cycle）；
   - 合并挑战：`review.submissions` 中同一 reviewer 且 `artifactHash===currentHash` 的最新每类挑战 + 本次输入挑战（本次覆盖同类别旧值）；`challengedBy=reviewer`、`challengedAt=nowIso()`、`artifactHash=currentHash`（忽略客户端伪造值）；
   - 构造 `evaluateNfrApplicability` 输入：artifact markdown（`readArtifact`）、`precheck = nfrApplicabilityPrecheck({ requirementMarkdown: readText(requirementFile…), clarificationMarkdown/simpleDesignMarkdown, designP1/P2 })`、`confirmation` 取本次 input（仅 accepted 字段）；**2026-12-18 修订**：`challengeProfile`/`samplePolicy` 由服务端从 `state.nfrApplicabilityPilot`（创建时快照）与 operator 配置推导，不接受客户端自报；sampled 时先 `validatePilotConfig` 校验已批准报告（存在/摘要匹配/独立评审+真人确认）否则 `ERR-NFR-015`；写入记录时保存 profile/`sampleAudit`/`pilot` 引用；
   - `decision==="approved"`：`evaluate` 返回 `errors` 非空 → 抛错（`ERR-REV-031` + 具体 `ERR-NFR-*` 列表，提示修改交付件后重取材料/重提）；通过则先更新 `submission` 字段（仅 true 时写布尔、保存归一化挑战），先把 `review.submissions.push`，再写 `current.nfrApplicability = record`；`decision==="changes_requested"`：只做单条挑战结构校验（`validateNfrChallenges` 的 `changes_requested` 分支），不写 record；
   - 事件：`review.submit` 的 detail 追加 `nfrMode`/`nfrConfirmed`/`nfrChallenges` 计数；写 record 时追加事件 `nfr.applicability.confirmed`（actor、mode、artifactHash、challengeCount、confirmedBy）；
   - 设计评审阶段（`design_p1_review`/`design_p2_review`）`approved` 前调用 `nfrApplicabilityDesignReviewBlockers(state, artifactKind, content)`，失败抛 `ERR-NFR-012/014`；
   - `test_code_review` 维持现有 test-plan 校验；`testing` 无评审提交。
3. `assertRole(context, requiredReviewers)`（`review.ts:204`）保证只有必需评审人（`req-quality-reviewer`）能走到挑战/确认；`req_review_submit` 的 schema 不接受作者角色调用（`assertStage`/`assertRole` 既有）。

**评审材料**（`src/service/review-input.ts:355-533`）：见 §4.4；**来源清单** `sources` 追加 `nfr.applicability`（记录/审查表/问句库）便于审计。

### 4.3 类别挑战问句库 `NFR_CHALLENGE_QUESTIONS`

定义于 `src/nfr-applicability.ts`（若 OPT-03 已落地则放 spec/ 生成，单一来源）；键为 `NFR_CATEGORIES` 的 16 类；每类 2～3 个具体问句，`id` 为 `NFRQ-<两位类别序号>-<序号>`。评审提交的 `question` 必须命中对应类别的问句（规范化比较），`questionId` 如提供必须与 `question` 配对。问句：

| 类别 | 问句（id：问句） |
|---|---|
| 性能/容量 | `NFRQ-01-1`: 本需求是否有可量化的响应时间、吞吐量、并发量或内存/磁盘上限？对应的 REQ 或范围外条目是什么？ / `NFRQ-01-2`: 输入规模放大（如 10 倍数据量、批量或连续调用）时是否仍满足性能要求？有无容量包线或降级点？ / `NFRQ-01-3`: 目标值、测量口径与阈值归属（单次/每轮/持续）由需求提出人或评审确认了吗，还是设计者自行设定？ |
| 可用性/可靠性 | `NFRQ-02-1`: 本需求是否存在失败、超时、重试、断连、崩溃恢复或数据一致性风险？依赖失败时业务是否必须降级或恢复？ / `NFRQ-02-2`: 是否存在幂等、重复提交、部分失败或进程重启后恢复的要求？失败后数据是否可能损坏或不一致？ |
| 可扩展性 | `NFRQ-03-1`: 本需求未来是否会持续新增类型、数据源、规则或插件？是否要求预留扩展点或不改核心即可扩展？ / `NFRQ-03-2`: 容量、并发或使用范围预期增长时，当前结构是否会成为瓶颈？ |
| 安全 | `NFRQ-04-1`: 本需求是否处理不可信输入、文件/命令/查询/网络数据？是否存在注入、路径穿越、越权、提权或拒绝服务风险？ / `NFRQ-04-2`: 是否存在权限/角色/认证/授权边界，或需要验证越权反例与攻击场景？ |
| 隐私/数据保护 | `NFRQ-05-1`: 本需求是否收集、存储、传输、展示或导出个人信息、账号凭证或其他敏感数据？是否涉及脱敏、最小化、加密或删除？ / `NFRQ-05-2`: 日志、错误信息、评审材料或缓存中是否会残留敏感数据？ |
| 合规 | `NFRQ-06-1`: 本需求是否受法律法规、行业标准、合同、审计留痕、数据留存期限或开源许可证约束？ / `NFRQ-06-2`: 是否需要合规审查、签字或可追溯审计记录？ |
| 兼容性 | `NFRQ-07-1`: 本需求是否必须兼容既有接口、数据格式、配置文件、运行时/平台版本或旧调用方行为？ / `NFRQ-07-2`: 变更后旧数据/旧版本/旧调用方是否会被破坏？是否需要版本兼容矩阵或回滚方案？ |
| 可维护性 | `NFRQ-08-1`: 本需求是否新增或修改代码模块/函数/脚本，是否存在重复实现、职责混杂、反向依赖或超大文件风险？由哪个评审项或结构测试覆盖？ / `NFRQ-08-2`: 若判不适用，为什么不存在代码结构变更，或者可维护性如何由评审（CR-11/CR-12/CR-13）与结构测试覆盖，而不是仅因没有量化指标？ |
| 可测试性 | `NFRQ-09-1`: 本需求是否有可观测的输出/行为以形成自动或人工可判定的测试？是否存在无法注入、依赖真实环境或难以复现的验证点？ / `NFRQ-09-2`: 若判不适用，为什么不存在需要测试的代码/行为，或者可测试性如何由测试设计、结构测试与评审覆盖？ |
| 可观测性 | `NFRQ-10-1`: 本需求是否需要日志、指标、错误码或告警来定位失败？出错时能否区分原因与定位输入？ |
| 易用性/可访问性 | `NFRQ-11-1`: 本需求是否有用户交互界面、命令/API 可用性、错误提示、键盘/读屏或视口/可访问性要求？ / `NFRQ-11-2`: 目标用户是否依赖操作反馈、默认值、撤销或可访问性标准？ |
| 可移植性/部署 | `NFRQ-12-1`: 本需求是否需要跨操作系统/运行时/硬件部署，或包含安装、升级、迁移、回滚、容器/脚本部署步骤？ / `NFRQ-12-2`: 是否存在构建/运行环境差异（网络、依赖、权限）需要覆盖？ |
| 本地化/国际化 | `NFRQ-13-1`: 本需求是否面向多语言/多地区用户，涉及文本外部化、日期/时间/时区/数字/货币格式或翻译？ |
| 数据保留/备份 | `NFRQ-14-1`: 本需求是否产生需要保留、归档、备份、恢复或定期清理的数据？保留期限与删除方式是什么？ |
| 成本/资源 | `NFRQ-15-1`: 本需求是否产生云资源、第三方 API 调用、配额、许可或持续运行成本？是否需要约束成本？ |
| 运维/可操作性 | `NFRQ-16-1`: 本需求是否需要值班/运维操作、配置管理、告警处置、灰度/回滚或运行手册？上线后如何监控与恢复？ |

> 约束：`NFR_CHALLENGE_QUESTIONS` 与 `NFR_CATEGORIES` 一一对应（缺类/多类由单测断言）；问句文本允许多问句合并，但 `NFR_APPLICABILITY_COLUMNS` 与 `NFR_CATEGORIES` 必须来自同一常量。**2026-12-18 修订**：问句库不因成本评估/试点档位删减；`full` 全部逐类使用；`sampled` 仅按 §3.4/§4.7 对非强制类别抽样必答，强制类别仍须用问句库逐类挑战；任何档位下评审仍可对任意类别发问，问句必须来自本库（不得自造/省略结构）。

### 4.4 评审材料展示

- **确认阶段（`clarification_review`/`simple_review`）**：在材料中（`review-input.ts` 的 `blocks`）追加 `## NFR 适用性审查与挑战（H3）` 段，包含：
  1. 结论草稿：当前交付件的 16 行适用性表摘要（类别/适用性/优先级/影响面截断/依据/反证），来自 `parseNfrApplicabilityModel`（解析失败则显式显示「解析失败：…」而不是省略）；
  2. 预检结果：`nfrApplicabilityPrecheck` 的 triggers（feature/label/source/strength/presumedCategories/evidence）与 `ignoredSignals`；命中但判不适用的行高亮提示「需机制级理由」；
  3. 问句库：对每个 `inapplicable` 类别列出该类别的 `NFR_CHALLENGE_QUESTIONS`（至少 1 个问句，标 `NFRQ-xx-y`），以及「请逐类提交 `nfrApplicabilityChallenges`；零适用必须 16 类全部 `upheld` 并提交 `nfrApplicabilityConfirmed=true`；有适用项须 `nfrPriorityConfirmed=true`」；
  4. 本轮已提交的挑战记录（若有）与已失效标记；
  5. 绑定信息：`artifactHash`（前 12 位）、`artifactVersion`、`sourceMode`。
  6. **挑战档位与成本试点（2026-12-18 修订）**：显示当前 `challengeProfile`（默认 `full`）；若为 `sampled`，显示已批准报告引用（`reportId`/digest 前 12 位）、抽样政策、必须覆盖类别（预检命中/命中仍判不适用/安全隐私等强制类别/最低样本数）与“16 行逐类确认不可省略”提示；提示评审可随时升级为 full 补挑战；不显示/不暴露报告正文或敏感明细。
  材料 `sources` 增加 `nfr.applicability` 与 `nfr.cost`（仅摘要/引用）。评审人只需用插件材料，不需新工具（不影响 preset 隔离）。
- **后续阶段材料**（`design_p1_review`/`design_p2_review`/`code_review`/`test_code_review` 等）：追加精简的 `## NFR 适用性结论（继承）` 段：模式（legacy/零适用/适用 N 类）、确认人/确认时间/交付件哈希前 12 位/版本、适用指标（含优先级/证据模式）/「零适用（经逐类挑战确认）」、不适用类别的挑战摘要（类别/裁定/挑战人/时间）、是否已失效（原因）。`code_review`/`test_code_review` 不重新确认，只核对结论与实现/测试是否一致。
- **测试计划/报告材料与文案**：`test_code_review` 材料已含 test-plan，计划 §3 必须写结论引用；测试报告在 `testing` 校验。
- **`nfrApplicabilityMaterialSection(state)`** 统一生成上述文本（单一来源），`review-input.ts` 与 `ga.ts` 复用；避免两处文案漂移。

### 4.5 失效与重评规则（详细）

| 事件 | 谁能触发 | 动作 | 门禁阻断点 |
|---|---|---|---|
| 交付件哈希变化（作者重提 clarification/simple-design） | 作者 `req_artifact` | `clarify.ts` 在 `withState` 锁内：若旧 record 存在且新哈希/版本不同 → `state.nfrApplicability.status="invalidated"`/清除并记事件 `nfr.applicability.invalidated`（reason=`artifact-changed`）；需新的评审确认 | 下一次 `clarification_review`/`simple_review` 批准与 gate；下游若未确认直接进入则 `ERR-NFR-011` |
| 交付件版本变化（同内容重提） | 作者 | 同上（哈希同但 version 变 → 失效；保守） | 同上 |
| CR 打开（`req_change(open)`，scope 或 wording） | 主控（仅 lead） | `ga.ts` `invalidateDownstream` 清 `state.nfrApplicability`（与下游交付件/评审一起），重进 clarifying/simple_design；重新提交后必须重新挑战/确认 | CR 打开后原记录不可用；`clarification_review`/`simple_review` 重新确认前 downstream gate 阻断（`canAdvance` crExemptStages 既有逻辑） |
| 范围变化（新增/删除 REQ、范围外条目、技术栈、运行方式） | 设计/澄清修订 | 经 CR 重写交付件 → 哈希变 → 旧结论失效；新表按新范围重写 16 行 | 重新确认 |
| 预检新特征命中（设计新增 IF/外部网络/UI/存储/私有数据/并发等） | 设计/评审 | 设计校验/评审提交运行 `nfrApplicabilityPrecheck`，与 `record.precheck.triggers` 对比：新 feature 命中且推定类别在记录为不适用 → `ERR-NFR-014`；必须开 CR 重走澄清/简易设计并重新挑战；不允许设计评审直接确认 | design_p1/p2（含评审提交）、simple 设计校验、CR 后确认；其他未命中仍按原结论 |
| 评审 `overturned` | 评审人（需 `req-quality-reviewer`） | 本轮 approved 被拒（`ERR-REV-031`）；评审提交 `changes_requested` + finding 要求作者把该类别改为适用并补指标；新交付件哈希 → 重新挑战/确认；`state.nfrApplicability` 不写 | `reviewSubmit`、`clarification_review`/`simple_review` gate |
| 设计新增 NFR/指标/阈值/优先级 | 设计人（非允许） | 设计校验 `ERR-NFR-012`；评审 finding；必须 CR 回澄清/简易设计，由提出人/评审确认阈值与级别 | design_p1/p2、simple_design（若 simple 在确认前则按正常校验） |
| **试点配置/档位变化或成本评估报告撤销（2026-12-18 修订）** | operator 配置变更 / 独立评审+真人撤销 | 配置只在需求创建时快照生效，**不回溯改变在途需求**；新建需求按新配置；已确认记录的 `challengeProfile` 不变，其 `pilot` 报告引用若被撤销/篡改 → 记录按 `ERR-NFR-015/017` 失效（如仅报告撤销，则新确认必须走 `full`，既有记录不能以 sampled 续用）；不因启停试点而批量失效未受影响需求 | pilot 配置无效/报告引用失效时 `reviewSubmit` 与门禁阻断；新建需求按新配置；不改变其他失效触发 |
| 评审超时/材料过期 | — | `assertReviewInput` 既有机制；新挑战合并只认当前 artifactHash 的提交 | 既有 |

**CR 后重走环节**（标准/简易分别）：
- 标准：`req_change(open)` → `clarifying`（作者更新澄清件含 16 行与新范围/技术栈）→ `clarification_review`（新交付件重新挑战/确认，提交 `nfrApplicabilityChallenges`/`nfrApplicabilityConfirmed`/`nfrPriorityConfirmed`）→ `design_p1`（继承声明引用新哈希）→ `design_p1_review` → `design_p2` → `design_p2_review` → `development` → `code_review` → `test_design` → `test_code_review` → `testing` → `ga_analysis` → `ga`；`req_change(close)` 在澄清评审通过后关闭。
- 简易：`req_change(open)` → `simple_design`（重写 §6 16 行 + 指标表）→ `simple_review`（重新挑战/确认）→ `development` → … 同上。
- 失效结论在下游任何阶段被检出（`ERR-NFR-011`）：提示回到澄清/简易评审重新确认；不得用 `req_escalate` 直接把旧结论「接受」掉（真人裁决只能决定继续修改/取消需求，不能把未通过挑战的结论置为有效）。

### 4.6 状态/简报提示

- `req_status`/`statusText`（`src/service/common.ts`）：新增「NFR 适用性：…」一行：
  - legacy：`legacy（旧需求未启用逐类挑战；旧 NFR 规则）`；
  - enforced + 无 record：`待确认（需在 clarification_review/simple_review 逐类挑战并确认）`（在澄清/简易评审阶段显式提示）；
  - enforced + record 有效：`已确认-零适用（哈希 <h12>，确认人 <role>，<time>；挑战 16/16 upheld；档位 full）` 或 `已确认-适用 N 类（指标：…；优先级：…）`；**2026-12-18 修订**：sampled 试点记录追加 `档位 sampled（报告 <reportId>/<digest12>；抽样 K/16，必须覆盖类别已确认）`，并提示“试点档位不降低 16 类逐类确认/绑定/失效要求”；试点关闭/报告撤销后新建需求显示 `档位 full（默认）`；
  - enforced + 失效：`已失效（<原因>：交付件变更/CR/预检新命中/推翻/试点配置或报告失效）——需重新挑战`。
- `req_brief`：
  - `clarification_review`/`simple_review` 简报追加挑战指令 + 问句库引用 + 必须提交的字段 + 「不得自证/不得空泛批准」；**2026-12-18 修订**：显示当前 `challengeProfile`（默认 full）；sampled 试点时显示必须覆盖类别/最低样本数与“16 行逐类确认/绑定/失效仍须完整”提示；
  - `clarifying`/`simple_design` 简报在试点期间显示 `nfrApplicabilityPilot` 档位/报告引用摘要与成本采集说明（不暴露报告正文）；
  - `clarifying`/`simple_design` 简报写明 16 类审查表、字段要求、零适用写法、阈值/优先级不得自填、预检命中需机制级理由；
  - 设计/测试/开发简报写明继承结论、零适用不跳过 DFX 定性审查、不编造 nfr 证据。
- `STAGE_BRIEFS`/`STAGE_BRIEFS_SIMPLE`/`common.ts` 指令/`roles.js` persona 同步（§5.4）。

---

### 4.7 独立成本评估（实施前置，2026-12-18 修订新增）

> 来源：用户 2026-12-18 最新评审——**H3 可以按已确认口径保留，但应单独做成本评估**。本节不改变 §0～§4.6 已确认的允许零适用/16 类逐类/独立挑战全部 upheld/结构化确认/绑定失效/零适用只免 nfr 指标与证据等核心口径，也不改变 §5/§6 的门禁与兼容语义；它规定这些能力在**全面实现前**单独做成本评估（可试点/量化），评估结果决定实现深度、交互形态、是否分档，以及是否启用试点挑战档位。

#### 4.7.1 定位、原则与决策流程

1. **保留核心口径**：允许零适用 + 16 类逐类判定 + 每不适用行的影响面/可核查依据/反证触发条件 + 独立评审人逐类挑战全部 `upheld` + 结构化确认 + 绑定交付件哈希/版本可失效 + 零适用只免「至少一个适用指标 + nfr 证据」——**全部保留**。成本评估不能取消这些要求；若评估结果建议调整核心要求（例如减少类别、取消逐类挑战或默认放行），必须作为需求变更由**用户/真人再次明确确认**后才能改设计，不能由评审报告或主控/AI 自行改变。
2. **实施前置、阶段门（PR-0）**：H3 全量实现（PR-1～PR-4）之前先完成 PR-0：以真实样本/试点度量成本与安全指标，产出《成本评估报告》与 go/no-go/调整方案；PR-0 出口由独立评审 + 真人确认，**不由主控/AI 自我批准**；未通过 PR-0 不得进入全量实现，也不得默认启用抽样/分档。
3. **默认不降低安全要求**：默认挑战档位 `full`（16 类逐类完整挑战）；试点/分档档位默认关闭，只有 operator 配置 + 已批准报告引用才可对**新需求**启用（创建时快照，不回溯在途需求）；任何档位都必须保留 §4.7.2/§3.4 列出的不可降低项；AI/主控不能修改配置或自报档位。
4. **评估什么由数据决定**：评估维度至少覆盖“作者/评审人负担 + 安全/质量风险 + 门禁阻塞 + 维护成本 + 与 H1/H2/H4–H8 的联动成本”；以选项对比决定实现深度（如是否投入自动预检辅助/模板助手/交互式填写、是否分档、是否保留逐类问句库），不以“感觉变轻了”代替数据。
5. **可回退**：试点期间任何时点可回退 `full`；报告撤销/配置失效时新建需求回 full，既有 sampled 记录不得以此继续续用（`ERR-NFR-015/017`）；不因启停试点批量失效未受影响需求（§4.5）。

决策流程：

```text
PR-0 成本评估（4.7.4/4.7.5）
  ├─ 样本与基线采集（事件 nfr.applicability.*）→ 指标计算 → 选项对比（4.7.3）
  ├─ 独立评审（非作者）+ 真人确认（结构化记录）→《成本评估报告》+ decision
  │    decision ∈ { full（按完整 16 类逐项挑战实现）, sampled-pilot（先试点抽样/分级档位）,
  │                 tiered（按风险/规模分档但 16 类全覆盖确认）, adjust（先改预检/交互/模板再评估）,
  │                 no-go（暂停 H3 增强，但不取消已确认核心要求，需用户/真人重新决策） }
  └─ 仅当 decision 允许且配置合法 → PR-1..PR-4 按决定实现/启用试点；否则停止/调整后重评
```

#### 4.7.2 成本维度、指标与采集字段

**维度与指标（报告必须逐项给出实际值/估算与数据来源）**

| 维度 | 指标（建议口径） | 采集/计算来源 |
|---|---|---|
| 每个零适用需求的评审工作量 | 16 类挑战问句数、评审轮数（`reviews`/submissions）、评审人有效耗时（若 Host/人工可测；否则以问答轮次+材料页数+填写字符数代理）、每轮 challenge 提交耗时 | `state.reviews`、`nfr.applicability.challenge.*`/`confirmed` 事件、`nfrCostMetrics` |
| 评审人与作者轮次/agent token/turn 成本 | 作者/评审/主控轮次（turns）、重提次数、材料取页次数、输入输出 token（Host 提供 usage 时记录；否则标 `estimated` 并说明代理指标） | events/`state.reviews`、`req_review_input` 投递记录、Host usage（可选）；**事件不记录正文/敏感数据（OPT-12）** |
| 模板填写与确认成本 | 16 类表填写耗时/字符数、确认字段填写耗时、补问/返工次数、作者首次通过率 | `nfr.applicability.cost.sampled`（人工样本/自动字段）、`state.artifacts` 版本、提交事件 |
| 误判/被推翻率 | `overturned` 挑战数 / 挑战总数；零适用结论被后续推翻/被 finding/CR/缺陷证明有适用 NFR 的比例；同一类别重复推翻次数 | `nfr.applicability.challenge.verdict`、`nfr.applicability.invalidated`、后续 finding/CR/缺陷 |
| 遗漏适用 NFR 的漏检率 | 零适用需求在后续阶段被发现实际需要某类 NFR（finding/CR/缺陷/测试失败归因）的需求数 / 试点零适用需求数；预检未命中但后续证明适用的类别数 | finding/CR/缺陷/evidence 与 `nfr.applicability` 记录交叉统计（人工复核标注，不自动归因） |
| 门禁阻塞时长 | 因 NFR 适用性待确认/挑战不完整/预检命中导致的 `blockedOn`/门禁阻塞时长与次数 | `state.history`/events/到达时间差（估算标注） |
| 维护成本 | 规则/问句库/模板/测试的变更量与回归失败/返工次数（按版本/PR），与 H1/H2/H4/H5/H7 接口变更联动成本 | 仓库提交/测试/评审记录（人工统计或脚本）；`changeImpactRulesDigest` 类似规则摘要 |
| 与 H1/H2/H4–H8 的实现/使用成本联动 | H1 证据门禁、H2 NFR-ID、H4/H5 测量/实测值、H7 `affectedNfrIds` 的实现工作量与运行成本；H3 零适用避免的无效指标/证据成本；重复实现/冲突返工成本 | 各设计 §接口/PR 估算 + 试点样本对照；记录“节省/增加”两方向；不得只报节省 |
| 收益侧 | 避免为凑数编造指标/证据的数量、澄清/评审轮次下降、零适用需求占比、nfr EV 减少量、模板减重收益 | 基线对照与试点数据 |

**采集事件（`nfr.applicability.*`；schema 单一来源 `src/nfr-cost.ts`，只追加、不入交付件正文）**

```ts
export interface NfrCostEvent {
  schemaVersion: 1;
  event:
    | "nfr.applicability.review.started"      // 进入澄清/简易评审或开始适用性确认
    | "nfr.applicability.challenge.asked"
    | "nfr.applicability.challenge.answered"
    | "nfr.applicability.challenge.verdict"   // upheld | overturned
    | "nfr.applicability.confirmed"
    | "nfr.applicability.invalidated"
    | "nfr.applicability.cost.sampled"        // 人工样本/耗时/填写成本采集
    | "nfr.applicability.pilot.started"
    | "nfr.applicability.pilot.ended"
    | "nfr.applicability.cost.summary";       // 报告汇总快照（引用 reportId/digest）
  requirementId: string;
  requirementType: "normal" | "hotfix";
  executionMode: "standard" | "simple";
  stage: Stage;
  round?: number;
  challengeProfile: NfrChallengeProfile;
  actor?: string;                 // 角色/操作者（脱敏标识）
  reviewerRole?: Role;
  authorRole?: Role;
  category?: string;              // 16 类之一（挑战/确认类事件）
  questionId?: string;            // NFRQ-xx-y
  verdict?: "upheld" | "overturned";
  outcome?: "zero" | "some" | "confirmed" | "invalidated" | "applied" | "suspended";
  startedAt?: string; endedAt?: string; durationMs?: number;
  turns?: { reviewer?: number; author?: number; lead?: number };
  tokens?: { input?: number; output?: number; total?: number }; // 仅 Host 提供 usage 时；缺省省略
  fill?: { chars?: number; durationMs?: number; fields?: number };   // 模板填写/确认成本
  sampling?: { reportId: string; sampledCategories: string[]; excludedCategories: string[]; precheckHitCovered: boolean; minPerRequirement?: number };
  gateBlockedMs?: number; blockedStages?: Stage[];
  source: "plugin-event" | "manual-sample" | "host-usage";
  note?: string;                  // 不含敏感/项目正文（OPT-12）
}
```

- 事件通过 `withState` 锁内/同事件流追加；`nfrCostEvent` 校验字段形态与白名单（不含正文/密钥/路径）；`collectNfrCostMetrics(state, events)` 可重算汇总；**度量只读，不参与门禁通过与否**（除试点/报告配置校验外，不新增硬门槛）。样本/人工数据记录在成本评估报告附录，不入 state 正文。

#### 4.7.3 实现选项对比（收益成本与安全边界）

| 选项 | 形态 | 成本/收益 | 安全边界（不可降低项） | 是否候选 |
|---|---|---|---|---|
| **A. 完整 16 类逐项挑战**（当前默认 `full`） | 每不适用类逐类问句+答辩+裁定；16 类全部 upheld + 显式确认 | 评审成本最高（16 类问题/轮）、安全覆盖最强、易被形式化（需问句库/材料/证据约束） | 全部核心口径；本设计默认 | 是（基线/默认） |
| **B. 自动预检 + 评审人抽样/分级挑战**（`sampled` 试点） | 16 类表/字段/预检/确认/绑定不变；深度挑战问句/答辩按预检命中、风险类别与抽样策略进行；未抽样不适用类仍须逐类确认 | 降低评审问句/答辩量；需额外采样策略/报告校验/审计成本；可能降低形式化但增加漏检风险 | 16 类逐类确认不可省；预检命中类别、命中仍判不适用类别、安全/隐私/合规等强制类别**必须挑战**；不适用行影响面/依据/反证不变；绑定/失效不变；抽样政策须报告+operator 配置；可随时回 full | 是（仅试点，默认关闭） |
| **C. 按风险/规模分档挑战深度**（risk-tiered；仍 16 类全覆盖确认） | 小规模/低风险需求用精简问句集（仍含关键类别），高风险/大规模/界面/外部接口/数据/安全需求用完整问句集 | 比 A 省、比 B 稳定；需定义分档规则与“高风险/大规模”结构化事实（复用 `nfrApplicabilityPrecheck`/`ui-design`/设计注册表） | 16 类全覆盖/逐类确认、影响面/依据/反证、预检命中必挑战、高风险需求 must full、结构化确认/绑定/失效不变；分档规则单一来源且可由评审复核；**不得因分档跳过预检命中类别** | 是（试点可选） |
| **D. 轻量表单确认（不做逐类挑战/减少类别/默认允许零适用）** | 只填 16 行表或更少 + 简单确认 | 成本最低但取消“可挑战”实质，违反已确认修订口径 | 不满足 H3 核心口径 | **否**（不进入对比；除非用户/真人再次明确变更需求） |
| **E. 前置自动预检 + 模板助手/交互辅助**（横切投入） | 预检提示风险类别、模板生成/校验反馈、材料摘要/填写辅助，减少作者/评审成本 | 增加实现/维护成本，但可同时降低 A/B/C 的填写与评审成本；与 OPT-01/03/07/11 复用 | 不改变任何口径；预检不直接决定适用性（只提示/阻断未消解命中） | 是（可作为 A/B/C 的配套，由 PR-0 决定深度与交互形态） |

- **对比方法**：在相同样本集上估算/实测每选项的评审耗时、轮次/token-turn、填写/确认成本、误判/被推翻率、漏检率、门禁阻塞与实现/维护成本；给出每 avoids/新增 的收益成本、边界条件与可逆性。**不得只比较评审成本而忽略漏检/返工/维护成本**；不得用“评审少”直接推导“取消核心口径”。
- **决策约束**：若选 B/C，必须保留 16 类全覆盖与逐类确认；若数据不足以证明安全边界（漏检率、推翻率）在阈值内，默认保持 A（full）或先做 E/调整预检后在评估，不启用抽样/分档。

#### 4.7.4 试点/度量设计

- **样本来源**：试点启动后新建的 `enforced` 需求（标准/简易均含；覆盖 normal/非 hotfix；建议包含至少 1/3 零适用、1/3 部分适用、1/3 多适用；覆盖界面/非界面、外部接口/本地、持久化/无状态等；hotfix 若走轻量入口不强制 NFR 表，单列不计入主要样本）。样本量建议：≥10～20 个需求（其中零适用 ≥5；若做 A/B 对照，每臂 ≥5 且按创建时间/需求 ID 分配，**不得由作者/主控挑选样本**）；最终样本量/周期由评审+真人在 PR-0 方案中确认。
- **基线对比**：
  1. **历史基线**：近 N 个（建议 ≥10）已完成的 H3 前/legacy 需求或已确认需求（旧 NFR 表 + 旧评审），提取可回溯的轮次/耗时/材料/证据数量/返工（缺失字段标 `unavailable`，不编造）；
  2. **同期对照**（若试点 B/C 与 full 并行）：按创建时间/需求 ID 分 cohort，同一评审口径比较；**不得把更难/更大的需求只分到某一臂**；若样本不足，报告明确 `underpowered` 并保守结论；
  3. **影子评估**（可选）：对同一需求离线以另一档位重算预检/抽样覆盖（不改变实际门禁），估算抽样漏检风险，不替代真实评审数据。
- **目标与停止条件**（初始建议阈值，**试点前由独立评审+真人确认**写入报告方案；未确认不得启用）：
  - 每零适用需求评审中位耗时/轮次不超过基线（或明确的绝对值上限，如中位耗时 ≤ 基线×1.25 且 ≤ 20 分钟、额外轮次 ≤ 1 轮；p90 不超过约定上限）；
  - 作者填写/确认成本中位 ≤ 约定上限（如模板填写 ≤ 10 分钟、确认 ≤ 5 分钟）；agent token/turn（若可得）不超过基线的约定倍数；
  - 误推翻率/误判率 ≤ 约定阈值（如 ≤ 10%，且不出现同一类别重复推翻）；**遗漏适用 NFR 的漏检率必须为 0**（试点期间出现任一漏检即触发停止/复核）；
  - 门禁阻塞时长中位 ≤ 约定上限（如 ≤ 1 个工作日），无因流程误报导致的反复阻塞；
  - 维护成本（规则/问句库/模板/测试改动与回归失败）不超过约定预算；与 H1/H2/H4–H8 无重复实现/冲突；
  - **停止/修正条件**：任一漏检、误推翻/误判超阈值、评审成本超阈值、报告/配置无法验证（`ERR-NFR-015/017`）、出现安全/隐私类适用 NFR 被漏判、或试点超期未达样本量 → **停止试点并回退 full**，输出调整方案（如加强预检/改交互/选 C/延后），再经独立评审+真人确认后重评；不得自动延长试点或自动转正。
- **产出**：`docs/nfr-cost-evaluation/<reportId>.md`（《成本评估报告》，模板见下）+ 原始汇总指标/事件摘要（脱敏，不入 git 过程产物）：
  ```markdown
  # H3 成本评估报告（<reportId>）
  - 口径与范围（日期/样本/基线/档位/不可降低项声明）
  - 样本与基线（来源/数量/分布/偏差与 underpowered 说明）
  - 指标结果（按 §4.7.2 逐项：实际值/区间/数据来源；tokens 若无 usage 提供则标 estimated）
  - 选项对比（A/B/C/E；收益成本、安全边界、可逆性）
  - 安全与质量（推翻率/漏检率/推翻样本/漏检样本与复核结论；漏检=0 的证明）
  - 风险与停止条件达成情况
  - 决策建议（full / sampled-pilot / tiered / adjust / no-go）与实现深度/交互/分档建议
  - 独立评审意见（评审人身份/角色/日期/结论；非作者/非实现 AI）
  - 真人确认记录（确认人/时间/ConfirmationRecord 或 ESC ID / acceptedItems 精确含 nfr-cost:<reportId>:<decision>）
  - 附录（事件字段摘要/样本清单脱敏/统计脚本版本/规则摘要）
  ```
- **样本数据边界**：事件/报告不含个人数据/项目正文/密钥/绝对路径（OPT-12 脱敏）；人工样本只存聚合/脱敏字段。

#### 4.7.5 决策、批准与试点开关（合法配置）

- **报告批准不由主控/AI 自我批准**：
  - 报告由实现/试点负责人（或其委派的非评审角色）起草，**独立评审人**（非作者/非实现 AI；建议 `req-quality-reviewer` 或独立的评审角色/人工评审）出具评审意见；
  - **真人确认**：通过结构化确认记录（`ConfirmationRecord` 或在本插件实施需求下的 `req_escalate(action="resolve")`，`acceptedItems` 精确包含 `nfr-cost:<reportId>:<decision>`）记录确认人/时间/确认摘要；`nfrApplicabilityPilot.approvedBy/approvedAt` 只从该记录/报告校验，**AI/主控自填无效**（`ERR-NFR-017`）；报告摘要 `reportDigest` 与文件内容一致；报告被修改需重新评审+确认（旧报告失效）；
  - 无独立评审或真人确认 → 不得启用试点/分档，PR-0 不通过；不得用“主控在报告里写 approved”代替。
- **配置/开关（`nfrApplicabilityPilot`）**：
  - 由 operator 在插件配置中设置（与 `nfrApplicabilityMode` 不同：`nfrApplicabilityMode` 是需求 state 的 legacy/enforced，不需要也不提供 AI 可改开关；`nfrApplicabilityPilot` 是**仅 operator 配置**的试点策略），**默认 `{mode:"full"}` 等价关闭**；不通过 `req_config` 暴露给 AI/主控修改；配置非法/引用无效 → fail-closed（按 full 拒绝 sampled），`ERR-NFR-015/017`；
  - 字段：`mode: "full" | "sampled-pilot"`、`reportId`、`reportDigest`、`approvedBy`、`approvedAt`、`cohort{from?, requirementIds?}`（创建时固化到 `state.nfrApplicabilityPilot`，在途需求不回溯）、`samplePolicy{minPerRequirement?, mustIncludePrecheckHits?, riskStratified?}`、`startedAt/endedAt`；只对配置生效后创建的新需求启用；到期/撤销自动回 full（新建需求）；
  - `validatePilotConfig(config, report)`（`src/nfr-cost.ts`）：校验配置来源/枚举/区间（最低样本数≥1 且合理上限）、报告存在/摘要匹配/含已确认 decision、独立评审+真人确认记录匹配、`endedAt` 到期、与当前 state/记录 `challengeProfile` 一致；失败 → `ERR-NFR-015/017`（sampled 不允许；不回退成“静默 full 放行”在已配置 sampled 的需求上，按需显式拒绝或改为 full 配置后重试）。
- **no-go / 调整**：若报告 decision 为 `no-go` 或 `adjust`：PR-1～PR-4 不进入全量实现或只做被批准的范围；**不得因此取消已确认的 H3 核心要求**；若用户/真人要改核心口径，必须作为需求变更重新确认并改设计文档；`no-go` 期间不启用任何试点档位。
- **实现深度/交互形态**：报告可建议（且仅作建议/决定，不自动生效）例如：优先投入自动预检提示/模板校验反馈/材料摘要（降低 A 的成本）、采用 C 分档规则、或只实现 16 类表+挑战+确认的最小闭环（其余交互后续）；实际实现以 PR-0 确认的 decision 为准，PR-1～PR-4 范围按 decision 裁剪/增强，但 §8 的核心口径正反例（16 类/字段/预检/挑战/确认/绑定/失效/零适用证据边界）**必须全部保留且通过**。

#### 4.7.6 PR-0 与验收（成本评估产物、指标采集、阈值决策）

- **PR 顺序**：**PR-0（成本评估/试点方案与度量）→ PR-1 → PR-2 → PR-3 → PR-4**；PR-0 在 PR-1 之前，未通过 PR-0 不得开始 PR-1 全量开发（可做不改变门禁的度量/报告基础设施）；PR-0 的 decision 决定 PR-1～PR-4 是否启用 sampled/tiered 代码路径与交互增强。若 decision=`adjust`，先按报告调整预检/模板/交互并重新评估后回到 PR-0；若 `no-go`，停止全量实现但保留核心要求口径，等待用户/真人重新决策。
- **PR-0 交付物**：(a) `src/nfr-cost.ts`（事件 schema/采集/汇总/`validatePilotConfig`）；(b) 度量采集接入（事件追加；默认不改变任何门禁/评审规则，full 行为不变）；(c) 试点方案/样本队列/基线提取脚本或人工清单；(d) 《成本评估报告》（独立评审+真人确认）；(e) 配置校验/试点开关骨架（默认 full；未批准报告时 sampled 被拒 `ERR-NFR-015/017`）；(f) `test/nfr-cost-evaluation.test.mjs`（指标/事件/配置校验/阈值/不可自我批准/核心口径回归）。
- **验收补充（必须覆盖，不替代 §8 A～E）**：
  1. 成本评估产物存在：报告含 §4.7.2 全部维度、样本/基线、A/B/C/E 对比、安全边界、阈值与停止条件、go/no-go/调整建议、独立评审意见与真人确认记录；报告摘要可校验；**缺独立评审或真人确认（主控/AI 自批）→ PR-0 不通过（`ERR-NFR-017`）**；
  2. 指标采集：`nfr.applicability.*` 事件字段符合 schema（事件名/必填字段/白名单/脱敏，无正文/敏感数据）；`collectNfrCostMetrics`/`summarizeCostReport` 能按样本重算每零适用需求评审问题数/轮次/耗时代理/token-turn（Host usage 可得时）与推翻率/漏检率/门禁阻塞；缺失 usage 标 `estimated`；不编造数据；
  3. 阈值决策：报告给出目标与停止条件，且由评审+真人确认；达到停止条件触发停止/回退 full；决策（full/sampled-pilot/tiered/adjust/no-go）记录并可追溯；不得跳过/自动转正；
  4. 试点配置：默认 `full`；`sampled-pilot` 仅 operator 配置 + 已批准报告（`reportId/reportDigest/approvedBy` 校验）时对新需求生效；AI/主控不能修改/自报；非法配置/报告失效 `ERR-NFR-015/017`；在途需求不回溯；到期/撤销回 full；
  5. 核心口径回归**不受成本评估/试点影响**：在 full 与（若启用）sampled 下，§8 A～E 的 16 类逐类、影响面/依据/反证、预检、独立挑战全部 upheld、结构化确认、绑定/失效、零适用证据边界/DFX/功能验收/残余风险测试全部保留并通过；sampled 仍强制 16 行逐类确认与强制类别挑战（`ERR-NFR-016`）；**不得为省成本放宽核心要求**；
  6. 与 H1/H2/H4–H8 联动成本记录：报告包含 H1/H2/H4/H5/H7 实现/使用成本与节省/增加两方向估算；不产生第二套实现/规则。
- **与 TODO 第 50 项映射**：TODO 50 的“允许零适用+可挑战”修复要求不变；新增“实施前置独立成本评估（PR-0）”条目/阶段门，验收增加报告/采集/阈值/配置/核心口径回归；设计章节新增本节与 §0/§1.3/§1.5/§3.1/§3.4/§3.5/§3.8/§4.1/§4.2/§4.4/§4.5/§4.6/§5.1/§6.1/§7/§8/§9/§10 对应说明。

---

## 5. 门禁与证据效果

### 5.1 门禁检查点

| 阶段 / 门禁 | 新增检查（enforced） | 失败码 |
|---|---|---|
| `clarifying` 门禁 | `validateClarification(clarification, state)` 含适用性表校验 | `ERR-NFR-001..008` |
| `simple_design` 门禁 | `validateSimpleDesign(content, state)` 含适用性表/指标表校验 | 同上 |
| `clarification_review` / `simple_review` 门禁 | 在既有 `reviewGate` 之外，核对 `state.nfrApplicability` 已确认并绑定当前交付件哈希/版本；`mode=zero` 的 16 类挑战全部 upheld + 显式确认；`some` 的不适用类挑战齐全 + `priorityConfirmed`；预检无未消解命中 | `ERR-NFR-011/009/010/007` |
| `clarification_review` / `simple_review` `reviewSubmit` | 锁内 `evaluateNfrApplicability`；`approved` 不成立拒绝；写 record | `ERR-REV-030/031`、`ERR-NFR-*` |
| `design_p1` / `design_p2` 门禁 | `validateP1/P2` 内继承声明引用哈希、指标只来自确认集、precheck 新命中；`nfrApplicabilityRecordFor` 必须有效 | `ERR-NFR-012/014/011` |
| `design_p1_review` / `design_p2_review` `reviewSubmit` | 仅复核/继承；继承声明/新命中检查；不通过拒绝批准 | `ERR-NFR-012/014/011` |
| `test_design` 门禁 / `validateTestPlan` | test-plan §3 与结论一致（零适用文案+哈希引用 / 适用指标齐）；record 有效 | `ERR-NFR-013/011` |
| `test_code_review` `reviewSubmit` | 既有 test-plan 校验 + 计划 §3 NFR 一致性 | `ERR-NFR-013` |
| `testing` 门禁 / `validateTestReport` | 报告 §4 与结论一致；nfr EV 仅对 `nfrEvidenceIndicatorsFor`；零适用不要求 nfr EV；`record` 仍有效（若 artifact 未变） | `ERR-NFR-013/011` |
| `ga_analysis` 门禁 | 复用 `validateTestReport`；record 有效 | `ERR-NFR-011/013` |
| `ga` 阶段 | GA 文档含 NFR 适用性结论节（`deliverGa` 渲染）；record 状态写入文档 | 由 `deliverGa` 前校验（仅展示，不新增阻断） |
| 缺陷验证 `req_defect(verify)` | `defectRequiresNfrEvidence` 改 `nfrEvidenceIndicatorsFor`；零适用普通缺陷不要求 nfr 证据；`touchesExecutionPath=true` 仍要求（§5.3） | 既有 IMP-0038 文案 + H3 提示 |
| `req_change(open)` | 清 record；CR 关闭后新记录须重新确认 | 无额外 blocker（CR 自身受限阶段） |
| 全局门禁（`canAdvance` 公共区） | `nfrApplicabilityGateBlockers(state)`：enforced 下若 record 绑定失效/处于需要确认的阶段但未确认 → blocker；legacy → warning 提示 | `ERR-NFR-011` |
| **试点/成本评估门（2026-12-18 修订）** | `validatePilotConfig(state.nfrApplicabilityPilot, report)`：默认 full 无额外要求；`sampled-pilot` 必须引用存在且摘要匹配、经独立评审+真人确认的《成本评估报告》（`reportId/reportDigest/approvedBy`），配置由 operator 设置且与记录 `challengeProfile`/`sampleAudit` 一致；sampled 计划若未覆盖强制类别/最低样本数 → 拒绝；报告撤销/过期/被篡改 → 拒绝 sampled（回 full 需显式配置+重新确认）。**不由主控/AI 自批** | `ERR-NFR-015/016/017` |
| **PR-0 阶段门（实施流程）** | 全量实现（PR-1～PR-4）前必须通过 PR-0 成本评估（§4.7）：报告/独立评审/真人确认/go 决策齐全；未通过不得启用 sampled/tiered 或开始全量实现；核心口径测试不受影响 | 流程门（`ERR-NFR-017` 用于报告/批准无效） |

- **不新增阻断点**：`deliverableAuditGate`、`smokeEvidenceBlockers`、`reconciliationBlockers`、`reviewScopeBlockers`、未处置观察阻断、`checklist` 校验等全部保留；NFR 适用性只是新增检查，不替代任何既有门禁。
- **reviewSubmit 与 canAdvance 的校验位置**：`reviewSubmit` 先做入口角色/阶段校验（既有），锁内做 `evaluate` 与 `nfrApplicabilityDesignReviewBlockers`；`canAdvance` 做记录绑定与「已确认」检查（防绕过 `req_review_submit` 直接写 state 或外部篡改）。

### 5.2 零适用成立后的证据效果（结合 I3 统一证据矩阵）

| 证据/检查 | 零适用成立后 | 说明 |
|---|---|---|
| `nfr` EV（`req_verify(names=["nfr"])`） | **不再要求**（`nfrEvidenceIndicatorsFor=[]`） | `gates.ts:486-504` 的 NFR 分支不触发；H1 的 `nfrEvidenceBlockers` 对空集合返回无阻断；零适用不要求专门 NFR 命令 |
| 功能证据：build / unit / functional / test / smoke / 缺陷 targeted+global | **照旧要求** | 与 I3 证据矩阵一致；零适用不豁免任何一项；界面类需求 smoke 证据（第 3 项）仍必需 |
| 未自动化/人工走查/无法测量条目 | **照旧**须 `req_escalate(resolve, acceptedItems=[...])` 真人接受 | 不因零适用把「零适用」当接受所有残余风险 |
| DFX 定性审查（P1/P2 的可靠性/性能/安全/可维护性/可测试性/可观测性/兼容性；P1-03 等） | **照旧** | 零适用 ≠ 跳过 DFX 定性审查；设计响应仍须写（不要求量化指标） |
| 架构/可维护性/可测试性评审（CR-11/12/13、结构测试、CL-18/SM-16） | **照旧** | 可维护性/可测试性以评审/结构测试覆盖，不能简单写不适用 |
| 残余风险登记（测试报告 §8、假设风险、已知限制、GA 文档） | **照旧** | 零适用不消灭风险；残余风险按既有升级/登记流程 |
| 适用指标的 nfr EV（some 模式） | 仅 `automated` 且 `release-blocker`/`required` 要求；`review` 由评审/结构测试证据；`observational` 不阻断 | 明细由 H1 落地；H3 提供 `nfrEvidenceIndicatorsFor` 与 `evidenceMode`/`priority` |
| 缺陷验证 | 普通缺陷不因「需求有 NFR」触发 nfr 证据；`touchesExecutionPath=true` 仍要求（零适用不放宽，直到 H7 用 `affectedNfrIds` 替代） | 见 §5.3 |

- **零适用 ≠ 跳过功能验收**：功能 REQ/FP/TP/TC、build/unit/functional/smoke、未覆盖升级、缺陷回归分层（TS-19）全部不变；零适用只影响「强制至少一个适用指标」与「nfr 证据」。
- **some 模式**：适用指标照旧需要 DFX 响应、测试计划 §3 验证方案、报告 §4 结果；其中 `review` 类指标在计划/报告中说明评审/结构测试验证方式，不强制 `nfr` EV；`automated` 类仍按现行 `nfr` 证据要求（H1 强化）。

### 5.3 缺陷验证（衔接 H7）

- `defectRequiresNfrEvidence(state, defect)`（`src/service/dev.ts:639-645`）改为：
  ```ts
  if (defect.touchesExecutionPath === true) return true;
  return nfrEvidenceIndicatorsFor(state).length > 0;
  ```
  - 零适用（enforced, mode=zero）且 `touchesExecutionPath !== true` → 不要求 nfr 证据（旧行为里「需求有任意 NFR」的触发消失）；
  - 零适用但 `touchesExecutionPath === true` → 仍要求当前指纹、修复后、exit=0 的 nfr 证据（IMP-0038 不放宽）；**同时**这是一次反证触发：测试/评审应提示是否需要重新评估 NFR 适用性（开 CR 重新挑战）；在 CR 前保守要求 nfr 证据；
  - some 模式且存在 `automated` 适用指标（release-blocker/required）→ 仍要求（与现状一致，`defectNfrEvidenceBlocker` 不变）；
  - H7 落地后：触发源改为 `affectedNfrIds`（由开发提出、测试确认、无法判定扩为全部相关 NFR）；零适用时 `affectedNfrIds` 应为空，但 `touchesExecutionPath` 的独立确认（TODO 15）仍保留；H7 替换点只在 `defectRequiresNfrEvidence` 这一函数，不并存两套触发。
- `defectNfrEvidenceBlocker`（`:651-676`）检查 kind=nfr、exit=0、指纹=当前、after fixedAt 的逻辑不改；H1/H5 会加实测值/环境哈希。

### 5.4 模板 / 检查项 / 指令 / 角色 / 文档同步

**模板（`src/constants.ts`）**
- `TEMPLATES.clarification` §7（`:367-380`）→ §7.1 适用性审查表（16 行示例）+ §7.2 指标表 + 规则说明 + 零适用写法（§2.3）。
- `TEMPLATES["simple-design"]` §6（`:1295-1304`）→ §6.1/§6.2（16 行 + 设计措施列 + 规则）+ 零适用写法。
- `TEMPLATES["test-plan"]` / `["test-plan-simple"]` §3（`:914-919` / `:1014-1019`）：把「如果没有 NFR，写“无”」改为：零适用写「零适用（经逐类挑战确认；确认记录哈希 <h12>；记录见 state.nfrApplicability）」；适用指标逐条写验证方法/工具/通过标准，并注明证据模式（automated/review）与优先级；`review` 类注明评审/结构测试承载。
- `TEMPLATES["test-report"]` §4（`:1123-1128`）：同样零适用写法；适用指标逐条写结果/证据（automated 引 EV；review 引评审记录/结构测试）；不因零适用编造指标。
- 设计模板（`design-p1` §DFX、`design-p2` §NFR/DFX、`simple-design` §6）加一行「NFR 适用性结论继承：…（哈希 <h12>）；未新增未确认 NFR」示例/说明（不新增必需章节，校验放在现有 DFX/NFR 章节内的继承声明）。
- **检查项编号（避开 TODO 44～49 已预留编号）**：
  - `CL-18`（clarification）：16 类适用性审查表齐全；适用项有指标/目标/测量/证据模式/优先级（阈值与级别由提出人/评审确认且有依据引用）；不适用项有影响面/可核查依据引用/反证触发条件且非占位；预检命中判不适用有机制级理由；零适用经 16 类逐类挑战全部 upheld 并显式确认（`nfrApplicabilityConfirmed`，挑战记录绑定交付件哈希/版本）。
  - `SM-16`（simple-design）：同口径（简易模式理由可简短但不可缺失）。
  - `P1-15`（design-p1）：继承已确认结论（引用哈希），不新增未经确认的 NFR/类别/阈值/优先级；适用指标有 DFX 响应；设计特征未触发不适用类别（触发走 CR）；零适用不跳过 DFX 定性审查。
  - `P2-15`（design-p2）：沿用结论（引用哈希），NFR/DFX 实现细化只覆盖适用指标；零适用仍给 DFX 定性实现与残余风险；新增特征/新增 NFR 已走 CR 重新确认。
  - `TS-25`（test）：测试计划/报告与结论一致：零适用写「零适用（经逐类挑战确认）」+确认记录/哈希，不编造指标；适用指标有验证方案/结果（review 类以评审/结构测试证据覆盖，automated 类按适用优先级要求 nfr 证据）；记录绑定一致。
  - **编号预留说明**：`CL-17`/`P1-14`/`P2-14`/`SM-15` 由 TODO 45/48（测试设计隔离）预留；`TS-23`/`TS-24` 由 TODO 48 预留；`TR-08/09` 由 TODO 48 预留。H3 只新增上述 5 项，不重排现有编号。
- **范围文字同步**（常量/简报/persona/文档）：实施后统一为 `CL-01..CL-18`、`P1-01..P1-15`、`P2-01..P2-15`、`SM-01..SM-16`、`TS-01..TS-25`（若并行分支尚未落地预留编号，先按「当前最大编号 + H3 新编号」写并在另一分支落地后补齐为连续区间；两批都落地后必须无旧范围残留）；`CR-01..CR-18` 与 `TR-01..TR-07`（或 TODO 48 落地后的 `TR-01..TR-09`）不变，H3 不新增 CR/TR 项。
- **简报/指令/persona 同步点**：
  - `src/constants.ts`：`STAGE_BRIEFS.clarifying`（`1701`）、`clarification_review`（`1704`）、`simple_design`（`1706`）、`simple_review`（`1708`）、`design_p1`/`design_p1_review`（`1710`/`1712`）、`design_p2`/`design_p2_review`（`1714`/`1716`）、`test_design`（`1723-1724`）、`testing`（`1728-1729`）；`STAGE_BRIEFS_SIMPLE.test_design`（`1747-1748`）；`TEST_THINKING_FRAMEWORK_BRIEF` 的 TS 范围；`CL-06`/`SM-04`/`P1-04`/`P2-05`/`TS-04` 文本按新口径修订（不再写「至少 8 类/4 类」「至少一个适用指标」；改为「按 16 类适用性审查表…」）。
  - `src/service/common.ts`：`briefText`/角色指令/`statusText`/追溯表（`865-889`）；用户可见提示（"NFR 适用性：…"）；质量评审人指令要求逐类挑战并提交结构化字段；设计/测试/开发指令说明零适用不编造指标与不跳过定性审查。
  - `roles.js`：`req-quality-reviewer` persona（挑战/确认/不得空泛批准）、`req-designer-p1`/`req-designer-p2`（16 类表、继承、不得自填阈值/级别）、`req-reviewer-p1`/`req-reviewer-p2`（P1-15/P2-15）、`req-tester`（TS-25、零适用写法）、`req-clarifier`（16 类表与预检命中理由）；范围文字同步；`scripts/gen-patch.mjs` 重生成 `cordis.patch.yml`（若 OPT-03 已落地走 spec/ 生成与 `--check`）。
  - `index.js`：`req_review_submit` schema/描述（§4.2）；`req_brief`/`req_status` 描述提及 NFR 适用性确认/挑战。
  - `README.md`、`docs/SPEC.md`：SPEC 在 §7 增补「### NFR 零适用例外与可挑战结论（H3）」（16 类表、挑战问句库、确认字段、失效、legacy、错误码、门禁/证据矩阵影响）；**2026-12-18 修订**：补「独立成本评估/试点档位/`nfrApplicabilityPilot` operator 配置/`nfr.applicability.*` 事件/报告与批准记录/默认 full」；§4/§9 工具面摘要、§6 交付件目录说明同步；README 功能清单/评审说明补一条；《成本评估报告》随实施文档归档于 `docs/nfr-cost-evaluation/`，不进入交付件/state 正文。
  - `test/` 夹具与测试（§6.4、§8）。

### 5.5 测试计划 / 测试报告 / GA 的零适用写法

- **test-plan §3「NFR 验证方案」**：
  - 零适用：`零适用（经逐类挑战确认；确认人=<role>；确认时间=<ISO>；确认记录哈希=<sha256 前 12 位>；记录见 state.nfrApplicability）`；不得出现指标行/不得写「无」（「无」是占位，会与 zero 声明矛盾）；可附「无适用 NFR 指标；功能验收与 DFX 定性审查不受影响」。
  - some：每适用指标一行：`指标 | 验证方法 | 工具/数据 | 通过标准`（现有列，可增 `证据模式`/`优先级` 说明）；`review` 类写「代码评审/结构测试/静态检查」。
- **test-report §4「NFR 验证结果」**：零适用写同一句（可省略确认人/时间但须含 `零适用`、`经逐类挑战确认`、哈希前 12 位）；some：每适用指标结果（automated 引有效 `EV-xxx`；review 引评审记录/结构测试证据）；不得只写「无」。
- **校验规则**（`validateTestPlan`/`validateTestReport`）：读取 `nfrApplicabilityRecordFor(state)`（enforced）；
  - mode=zero：章节文本必须含 `零适用` + `逐类挑战确认` + 确认记录哈希前 12 位（与 `state.nfrApplicability.confirmation.artifactHash.slice(0,12)` 精确匹配）+ `nfrApplicability` 引用；章节内不得出现与任何 16 类指标行矛盾的有效指标（简化：不得出现 `|` 非空指标数据行）；否则 `ERR-NFR-013`。
  - mode=some：现有「每个 `nfrIndicator` 出现」检查保持；并检查 `review` 类指标在计划/报告中有 `评审|结构测试|静态检查` 之一；`automated` 类必须有 EV 编号（至少格式/存在由 gates 现行检查；H1 强化）；否则 `ERR-NFR-013`。
  - record 缺失/失效：`ERR-NFR-011`（enforced；legacy 不报）。
- **GA 文档**（`src/service/ga.ts` `deliverGa`，`:313-410` 的 sections 区）：新增 `## NFR 适用性结论`：
  ```markdown
  ## NFR 适用性结论

  - 结论：零适用（经逐类挑战确认） / 适用 N 类（列出指标、优先级、证据模式）
  - 确认记录：确认人 <role>；确认时间 <ISO>；交付件哈希 sha256=<h12>；版本 v<version>；schemaVersion=1
  - 挑战摘要：不适用类别 N 个，全部 upheld（逐类列出 类别/挑战人/时间/NFRQ-id）；无 overturned
  - 失效检查：当前交付件哈希/版本与确认记录一致（否则标注失效并要求重新挑战）
  - legacy 需求：注明「legacy（未启用 16 类逐类挑战；沿用旧 NFR 规则）」
  ```
  `ga.md` 的 `## 证据`/`## 测试结论` 仍按既有；零适用不要求列出 nfr EV，但 GA 文档不得把不存在的 NFR 指标写成通过。
- **测试计划/报告模板的「零适用」提示**与 `common.ts` 一致：`零适用` 是唯一被接受的无指标写法；「无」「不适用」单独出现被视为占位（`ERR-NFR-013` 或既有占位规则）。

---

## 6. 迁移与兼容

### 6.1 新老需求判定（legacy / enforced）

- `state.nfrApplicabilityMode?: "enforced" | "legacy"`：
  - **新建需求**：`createRequirementState`（`src/store.ts`）写入 `"enforced"`（与 `mode`/其他创建期字段一起）；`validateClarification`/`validateSimpleDesign`/`validateP1/P2`/`validateTestPlan/Report`/gates/reviewInput/reviewSubmit 以 `state.nfrApplicabilityMode === "enforced"` 走新规则；`createRequirementState` 不改变其他默认值。
  - **在途/旧需求**：缺省或 `"legacy"` → 完全沿用 H3 前逻辑与错误文案（`validateClarification` 无 state 直接调用也=legacy，既有单测逐字不变）；仅在 `req_status`/`req_brief`/门禁输出一条 warning：「旧需求未启用 16 类 NFR 适用性逐类挑战（legacy）」。不强制迁移、不重写旧交付件。
  - **legacy 需求遇 CR**：`invalidateDownstream` 清空 record（若有）但保持 legacy 模式；重新提交仍走旧 NFR 规则（不因 CR 升级为 enforced，避免在途破坏）。若产品决定 future 需求统一 enforced，由新需求自然采用。
  - 配置开关：**不提供** `nfrApplicabilityMode` 的 AI 可改开关；如需环境级紧急回退，只能由 lead 在 config 中设置且必须记录原因（本设计不新增 AI 可改配置项；若后续需要，按 `ERR-CFG` 域新增并测试）。**2026-12-18 修订**：另设**仅 operator 配置**的试点策略 `nfrApplicabilityPilot`（默认 `{mode:"full"}`；`sampled-pilot` 仅用于成本评估试点且必须引用经独立评审+真人确认的《成本评估报告》与摘要；不通过 `req_config`/AI 工具暴露；在需求创建时固化到 `state.nfrApplicabilityPilot`，在途需求不回溯；配置非法/报告无效 fail-closed：`ERR-NFR-015/017`；到期/撤销新建需求回 full）。它不改变 `nfrApplicabilityMode` 的 legacy/enforced 语义，也不取消核心口径；`nfrApplicabilityMode` 仍不新增 AI 可改开关。

### 6.2 旧 NFR 表与旧指标

- legacy state：旧 6 列/5 列单表（≥8 行/≥6 类 或 ≥4 行/≥4 类、至少一适用指标、理由 ≥2 字）**原样通过**；`nfrIndicators` 提取、`nfrIndicatorsFor`、`nfrEvidenceIndicatorsFor`（legacy 返回全部适用指标）、testing 门禁、缺陷 NFR 触发、`validateTestPlan/Report`、DFX 响应检查均保持现状。
- enforced + 旧表：`ERR-NFR-001`（缺失适用性审查表）+ 列出需要改成的 7.1/§6.1 表格列（错误文案可操作；不静默降级为 legacy）。
- 旧指标文本匹配：enforced 下 `nfrIndicators` 仍是指标文本数组（H2 前），因此现有 `validateTestPlan`/`validateTestReport` 的 `includes` 指标检查可继续用于 some 模式；新校验只在结构化 `metrics` 上做类别/字段检查（避免说明文字误命中）。H2 后改 NFR-ID 匹配（§2.5）。

### 6.3 旧 state / 旧评审无挑战字段

- `ReviewSubmission` 新字段全可选：旧评审记录加载不报错，`reviewSubmit` 只在 `clarification_review`/`simple_review` 时要求适用性结论；旧评审无挑战字段不会被回填或伪造（`state.nfrApplicability` 缺失即视为待确认/legacy）。
- `state.reviews`/`events` 旧数据不改写；新增事件只追加（`nfr.applicability.confirmed`/`invalidated` 及成本评估 `nfr.applicability.cost.*`/`pilot.*`）；**2026-12-18 修订**：旧 state 无 `nfrApplicabilityPilot` 视为 `{mode:"full"}`；旧记录无 `challengeProfile` 视为 `full`；无 `nfrCostMetrics` 正常；不自动回填成本评估数据。
- 若旧需求经 legacy 升级到 enforced（未来迁移命令，非本次范围）：只接受「重新评审确认」而非批量回填；本设计不提供自动回填工具。
- `state.json` 反序列化无需迁移（字段可选）；`optional` 字段在 `store.ts` 的 `normalizeState` 不改写（若 OPT-05 已实现，保持缺省不写）。

### 6.4 夹具与既有测试同步

- **共享夹具**：
  - `test/fixtures.mjs` 新增 `nfrApplicabilityTable({ kind: "standard"|"simple", rows?, metrics? })` 与 `nfrApplicabilityFixture({ applicable?: Array<{category, indicator, target, measure, priority, evidenceMode}>, ... })`：默认生成 16 行（未指定类别为 `不适用`，带具体影响面/REQ 引用/反证触发条件），指定类别为 `适用`；标准/简易两套表头；零适用模式生成全 16 行不适用 + `nfrApplicabilityMode: "enforced"` 的 state/record 夹具（`nfrConfirmedState()`）。
  - 既有 clarification/simple-design 夹具（`test/fixtures.mjs:62` 的 6 列 NFR 表、`gate-fixtures.mjs`、`test/test-plan-builder.mjs` 的 `nfrRows`、`simplePlanFor`）统一改用新表 + 指标表；`test/test-plan-builder.mjs` 从 `validateSimpleDesign(...).data.nfrIndicators` 生成计划 §3 时，零适用/适用两种分支都要覆盖；NFR 方案章节按 §5.5 写法生成。
  - `test/gate-fixtures.mjs`/`lifecycle`/`simple-mode-*` 的 state 夹具若通过 `createRequirementState` 创建则自动 enforced，需同步交付件；若为手写 legacy state（无字段）保留旧断言并新增 legacy 专用夹具。
  - `helpers`：`markEnforced(state)`、`legacyState(state)`（删除/设为 legacy），避免测试散落改字段；**2026-12-18 修订**：`pilotState(state, {mode, reportId, reportDigest, approvedBy, approvedAt})`、`costReportFixture({decision, ...})`、`nfrCostEventFixture(...)`、`sampleEvents()`；默认 state 无 pilot 字段（=full），sampled 用例必须显式带已批准报告/配置夹具，**不得用默认夹具模拟抽样**；新增 `test/nfr-cost-evaluation.test.mjs`（§8 F 组）且不改变既有 full 夹具语义。
- **受影响的既有测试文件**（逐一核对，按 PR 更新）：
  - `test/rules.test.mjs`（NFR 校验/旧表断言）、`test/clarification-baseline.test.mjs`（clarification 全量校验）、`test/acceptance-semantics.test.mjs`/`constraint-inheritance.test.mjs`/`scope-bounding.test.mjs`/`clarification-angles.test.mjs`（含 clarification 夹具，需补 16 行表或改 legacy state）、`test/lifecycle.test.mjs`、`test/simple-mode-p0.test.mjs`、`simple-mode-minor.test.mjs`、`simple-mode-handoff.test.mjs`（simple-design NFR 表、test-plan §3/报告 §4）、`test/design-coverage-gate.test.mjs`（test-plan/report 夹具）、`test/test-design-framework.test.mjs`、`test/async-lifecycle-terminal.test.mjs`、`test/ui-smoke-gate.test.mjs`、`test/defect-nfr-evidence.test.mjs`（缺陷 NFR 触发）、`test/defect-regression-layering.test.mjs`、`test/plugin.test.mjs`（工具 schema/描述/范围文字）、`test/dev-architecture.test.mjs`、`test/audit-followup.test.mjs`（清单数量/范围文字）、`test/build-toolchain-guidance.test.mjs`（清单/简报同步）、`test/isolation.test.mjs`、`test/review-scope.test.mjs`、`test/review-observations.test.mjs`、`test/gate-fixtures.mjs` 等（以仓库现有为准）。
- **保留 legacy 断言的测试**：新增 `test/nfr-applicability-legacy.test.mjs` 或在 `nfr-applicability.test.mjs` 中保留：无 state 的 `validateClarification(md)` 旧表输出逐字不变；旧 state + 旧表走旧规则 + warning；`createRequirementState` 写 enforced；旧评审缺挑战字段可加载。
- **既有测试夹具更新原则**：只改夹具/文案匹配中因新格式必需的部分，不削弱旧语义断言；legacy 专用断言必须独立保留。

### 6.5 依赖顺序与并行实现约束

1. **顺序建议（2026-12-18 修订）**：**PR-0（独立成本评估/试点方案与度量，§4.7）** → PR-1（模型/校验器/模板/夹具）→ PR-2（评审挑战/确认/state/材料）→ PR-3（设计继承/门禁/证据/缺陷/GA/status）→ PR-4（检查项/角色/文档/全量回归/夹具收尾）。**PR-0 未通过（独立评审+真人确认）不得开始 PR-1 全量实现/启用 sampled/tiered**；PR-0 decision（full/sampled-pilot/tiered/adjust/no-go）决定 PR-1～PR-4 的实现深度/交互/分档代码路径，但核心口径测试必须保留并通过。若 H1/H2 先落地：先在其实现中把指标来源切到 `nfrApplicability`/`nfrEvidenceIndicatorsFor`（H2 提供 `NfrMetricRow.nfrId`），本设计随后接入同一函数；若 H3 先落地：先按 §3.7 提供接口与零适用分支，H1/H2 后续增强，不改接口。
2. **与 TODO 44～49 并行**：编号预留不冲突（§5.4）；TDP 的 `nfr` kind 读取 `nfrApplicabilityRowsFor(state)`（零适用 → 不产出 `nfr` TDP）；`TS-25`/`TR-10` 不重复定义；`test-design-isolation` 设计中的 `ERR-TEST-020..032` 与本设计 `ERR-NFR-*` 不重叠；若 OPT-03/OPT-01 先落地，按 spec/与 payload 接入，不手改生成物。
3. **与 TODO 31/32/34/35/36/37/38**：`withState` 锁内求值（与 A1/OPT-05 兼容）；`clarify.ts` 重提交失效在锁内；`req_status` 展示随 `blockedOn` 派生修复；E9 的关键词误报防护直接复用本设计预检规则（范围外/否定语境）；证据/评审材料脱敏（OPT-12）覆盖挑战/记录文本。
4. **不重做**：已完成的第 1～13 项、第 44～49 项设计涉及的既有校验（覆盖矩阵/TDP/冻结/TC 身份）、第 15 项缺陷策略、OPT-01/07/09 基础设施——本设计只新增 NFR 适用性模型与确认链，复用其检查点/缓存/材料机制。

---

## 7. 实施拆分（PR 任务卡）

> 依赖（2026-12-18 修订）：**PR-0（独立成本评估/试点方案与度量）→ PR-1 → PR-2 → PR-3 → PR-4**；每 PR 自带单测与文档同步、可独立回滚。**PR-0 为阶段门**：报告/独立评审/真人确认/go 决策缺失或不通过时不得开始 PR-1 全量实现或启用 sampled/tiered；PR-0 decision 决定 PR-1～PR-4 的实现深度/交互/是否包含试点档位代码，但核心口径（16 类/挑战/确认/绑定/失效/零适用边界）测试必须保留。运行测试前 `npm run build`；测试从 `../lib/*.js` 导入（现有约定）。人数粗估：PR-0 0.5～1.5 人日（试点/度量/报告，不含真实样本等待）、PR-1 1.5～2 人日、PR-2 1.5～2、PR-3 1.5～2、PR-4 1～1.5（含夹具/回归），合计约 6～9 人日（不含评审/试点样本等待与独立评审+真人确认时间）。

| PR | 标题/范围 | 改动文件与接口 | 依赖 | 验收测试 |
|---|---|---|---|---|
| **PR-0**（2026-12-18 修订新增） | 独立成本评估/试点方案与度量（H3 实施前置；不改变默认门禁） | `src/nfr-cost.ts`（`NfrCostEvent` schema/采集/`collectNfrCostMetrics`/`summarizeCostReport`/`validatePilotConfig`）；事件接入（`nfr.applicability.*`，默认只度量不改变 full 行为）；`types.ts`（`NfrCostEvent`/`NfrApplicabilityPilot`/`NfrChallengeProfile` 及 record 字段）；operator 配置骨架 `nfrApplicabilityPilot`（默认 full，不暴露 `req_config`/AI 工具）；`docs/nfr-cost-evaluation/<reportId>.md`《成本评估报告》；样本/基线清单与统计脚本（脱敏）；`index.js` 仅文档/配置校验提示；不新增阶段/工具/交付件 kind | 无（可在 PR-1 前独立落地；需真实样本时按 §4.7.4 采集） | `test/nfr-cost-evaluation.test.mjs`：§8 F 组（报告产物/独立评审+真人确认/不可主控 AI 自批/事件字段与脱敏/指标重算/阈值与停止条件/默认 full 与配置校验/核心口径回归不变）；报告 decision 为阶段门 |
| **PR-1** | NFR 适用性模型、校验器、预检与模板/夹具（TODO 50 核心） | `src/types.ts`（`Nfr*` 类型、`RequirementState.nfrApplicabilityMode?/nfrApplicability?`、`ReviewSubmission` 字段）；`src/nfr-codes.ts`；`src/nfr-applicability.ts`（解析/校验/预检/问句库/record helper）；`src/validation.ts`（`validateClarification(md,state?,options?)`、`validateSimpleDesign`、`validateP1/P2` 继承与 precheck、`testRegistry(...,state?)`、`validateTestPlan/Report`、`validateArtifact`；legacy 分支保持）；`src/constants.ts`（§7/§6 模板两表与零适用说明、计划/报告 §3/§4 说明、NFR 范围/占位词若放常量）；`src/store.ts` `createRequirementState` 写 `nfrApplicabilityMode:"enforced"`；`test/fixtures.mjs` 新增生成器并更新共享夹具；`test/nfr-applicability.test.mjs`（新建，§8 A 组） | PR-0（阶段门：成本评估通过；若 OPT-02 已落地先登记 `NFR` 域） | §8 A 全部 + legacy 子集；`npm run build` 后新建测试通过；PR-0 未通过不得开始全量实现 |
| **PR-2** | 评审挑战、确认、记录持久化、评审材料（流程核心） | `index.js`（`req_review_submit` 新参数/描述；`req_brief`/`req_status` 描述）；`src/service/review.ts`（锁内 `evaluateNfrApplicability`、挑战归一化/合并、写 `state.nfrApplicability`、`ERR-REV-030/031`、事件、设计评审继承检查）；`src/service/review-input.ts`（`nfrApplicabilityMaterialSection` 展示表/预检/问句/挑战/绑定；`sources`）；`src/service/clarify.ts`（artifact 重提交失效记录、`confirmScope` 传 state、`validateClarification` 调用点）；`src/service/common.ts`（`briefText`/`statusText`/追溯表零适用）；`src/service/ga.ts`（`invalidateDownstream` 清记录）；`src/nfr-applicability.ts`（`evaluate`/`validateNfrChallenges`/材料 helper） | PR-1 | §8 B/C 组（评审提交、材料、状态、绑定、失效、reviewSubmit 拒绝与成功） |
| **PR-3** | 设计继承、门禁/证据/缺陷、GA 文档 | `src/gates.ts`（`nfrIndicatorsFor`/`nfrEvidenceIndicatorsFor`；clarifying 传 state；testing NFR 分支切 evidence 指标；新增 `nfrApplicabilityGateBlockers` 于 `canAdvance`：clarification_review/simple_review/design/testing/ga_analysis）；`src/validation.ts`（`validateTestPlan/Report` 零适用/适用校验 `ERR-NFR-013`；设计继承声明 `ERR-NFR-012`/precheck `ERR-NFR-014`）；`src/service/dev.ts`（`defectRequiresNfrEvidence`）；`src/service/ga.ts`（`deliverGa` 的 `## NFR 适用性结论`）；`src/service/review-input.ts`（后续阶段材料结论/挑战摘要）；`src/service/common.ts`（状态/简报提示）；`index.js`（如有文案） | PR-1、PR-2 | §8 C/D 组（门禁矩阵、零适用 vs some 证据、缺陷、GA 文档、失效/CR、评审材料） |
| **PR-4** | 检查项、角色、persona、文档、全量回归与夹具收尾 | `src/constants.ts`（`CHECKLISTS` 新增 CL-18/SM-16/P1-15/P2-15/TS-25；修订 CL-06/SM-04/P1-04/P2-05/TS-04 文本；`STAGE_BRIEFS`/`STAGE_BRIEFS_SIMPLE`/`TEST_THINKING_FRAMEWORK_BRIEF` 范围与内容）；`src/service/common.ts`（指令/范围）；`roles.js`（persona/范围）；`scripts/gen-patch.mjs` + `cordis.patch.yml`；`README.md`、`docs/SPEC.md`；`test/fixtures.mjs`/`test/gate-fixtures.mjs`/`test/test-plan-builder.mjs` 及受影响的既有测试（§6.4）；新增/扩展 `test/nfr-applicability.test.mjs`（E 组） | PR-1～PR-3 | §8 E 组（清单/范围/persona/brief/模板/文档同步）；既有测试全绿（更新夹具后）；legacy 断言保留；`npm run check`（若已有）及 `npm run build` |

---

## 8. 测试计划与验收（必须覆盖正反例）

> 新测试 `test/nfr-applicability.test.mjs` 为主；夹具生成器放 `test/fixtures.mjs`（`nfrApplicabilityTable`/`nfrApplicabilityFixture`/`nfrConfirmedState`/`legacyNfrState`）；测试从 `../lib/*.js` 导入，先 `npm run build`。A～E 组 23 组 + 2026-12-18 修订新增 F 组（成本评估/试点，PR-0）6 组，至少各有一个自动化断言（标注「评审/人工」的除外；成本评估的报告内容与独立评审/真人确认可按「评审/人工」验收，其余指标/配置/核心口径回归为自动化）。

### A. 表格、字段与预检（PR-1）

1. **正例（some）**：enforced 的标准 clarification 与 simple-design 各写 16 行适用性表（1～2 个适用）+ 指标表（目标/测量/证据模式/优先级/依据引用）→ `validateClarification(md, enforcedState)`/`validateSimpleDesign(md, enforcedState)` `errors` 为空；`data.nfrApplicability.mode === "some"`；`data.nfrIndicators` 仅含适用指标；适用行 `review` 模式不进入 `evidenceIndicators`。
2. **16 类不齐全/重复/未知类别**：删一行、重复一行、写 `性能`/`其他` → `ERR-NFR-002`，文案列出缺失/重复/未知类别；standard 与 simple 两种模板均断言；旧格式单表在 enforced → `ERR-NFR-001`。
3. **占位/空泛/过短**：不适用行写 `不涉及`、`无`、`待定`、`不需要`、`视情况`、`见上` 或少于 8 有效字符（标准）/6（简易）→ `ERR-NFR-004`；简易模式 6 字具体理由通过、3 字占位失败；适用行影响面/理由占位同样 `ERR-NFR-004`。
4. **依据引用与反证**：缺依据引用 / 引用 `REQ-999` / 引用 `ANG-99` / 无有效形态（`差不多`）→ `ERR-NFR-005`；不适用行缺反证触发条件 → `ERR-NFR-004`；反证写占位 → `ERR-NFR-004`；合法 `REQ-001；§8 技术栈；§3 范围外` + 具体触发条件通过。
5. **优先级与阈值来源**：适用行缺优先级、写 `P1`/`high`/`重要`、不适用行写优先级 → `ERR-NFR-007`；适用行依据引用无确认来源（只写「设计者设定」）→ `ERR-NFR-007`；`release-blocker`/`required`/`observational` 均通过；`nfrPriorityConfirmed` 缺失时 reviewSubmit 不批准（与 C 组联动）。
6. **指标表一致性**：适用类别无指标行 / 不适用类别出现指标行 / 指标缺目标值或测量方法 / `证据模式=auto` 非法 / 简易缺设计措施 → `ERR-NFR-006`；零适用却有指标行或未写 `零适用` → `ERR-NFR-006`。
7. **预检命中与反驳**：`界面类需求：是`（FEAT-UI）或 REQ 含外部 HTTP API（FEAT-NET）或含个人数据（FEAT-PRIVACY）而对应行判不适用且只写「不涉及」→ `ERR-NFR-008`；写机制级理由 + 反驳 token（如「非界面类需求，纯 CLI 脚本，无前端构建」）+ 依据引用 → 无 `ERR-NFR-008`；范围外/否定语境（`§4 范围外：不做界面`、`无需网络交互`）不触发 FEAT-UI/FEAT-NET（`ignoredSignals` 记录）；`FEAT-CODE` 下可维护性/可测试性判不适用未说明「无代码/纯文档」且未说明评审/结构测试覆盖 → `ERR-NFR-008`，补说明 → 通过并给 warning；`nfrApplicabilityPrecheck` 对 requirement/clarification/design 输入返回确定性 triggers（同一输入两次结果一致）。
8. **legacy 逐字兼容**：无 state 的 `validateClarification(oldMarkdown)`（旧 8 行表）与 `validateSimpleDesign(oldMarkdown)`（旧 4 行表）输出与现状一致（无新错误、无新 warning）；`legacyState`（无 `nfrApplicabilityMode`）+ 旧表 `validateClarification(md, legacyState)` 仍通过并仅 warning；`createRequirementState` 返回 `nfrApplicabilityMode === "enforced"`。

### B. 零适用、挑战与确认（PR-1/PR-2）

9. **零适用正例**：16 行全 `不适用`（每行具体影响面/依据/触发条件，含 `FEAT-CODE` 的机制级理由与 `FEAT-*` 反驳）、指标表空/无、评审人 16 条挑战（问句来自问句库、答案具体、verdict=upheld）、`nfrApplicabilityConfirmed=true`、`nfrPriorityConfirmed` 不要求 → `evaluateNfrApplicability` 无 errors 且 `decision.mode==="zero"`；`record` 含 16 行 challenge 快照、confirmation（confirmedBy、confirmedAt、artifactHash、artifactVersion、schemaVersion=1、mode=zero）；`nfrIndicatorsFor(state)` 与 `nfrEvidenceIndicatorsFor(state)` 均为 `[]`；`validateClarification` 通过。
10. **零适用各反例**：缺任一类别挑战、只有 15 条、某类 verdict `overturned`、未提交/`nfrApplicabilityConfirmed!==true`、问句不在问句库、`questionId` 与 question 不匹配、`answer`/`reason` 占位/过短、类别与行不匹配、`challengedBy` 不是当前提交评审人、同哈希矛盾记录 → 分别得到 `ERR-NFR-009`/`ERR-NFR-010`，`record` 不产出；`nfrIndicatorsFor` 不因此错误地变空（保持零适用语义仅在记录成立时生效；校验层报错）。
11. **非评审人不能自证**：作者（`req-clarifier`/`req-designer-p2`）调用 `req_review_submit` 提交挑战/确认被拒（既有 role 校验 + `ERR-REV-030`）；在 `design_p1_review`/`code_review`/`testing` 等非确认阶段携带 `nfrApplicabilityChallenges`/`nfrApplicabilityConfirmed` → 拒绝 `ERR-REV-030`；客户端伪造 `challengedBy:"req-quality-reviewer"` 或 `artifactHash` 被服务端覆盖/拒绝，最终 `record.confirmation.confirmedBy === "req-quality-reviewer"` 且 `challengedBy` 为实际评审人。
12. **挑战合并与重提**：同一评审轮内先提 `changes_requested`（含挑战记录，不写 state record），作者不改变交付件后评审人二次提交批准（挑战可省略，沿用同哈希挑战）→ 合并后通过；交付件变化（新哈希）后旧挑战不参与合并，批准缺新挑战 → 拒绝 `ERR-NFR-009/010`。

### C. 绑定、失效与评审提交（PR-2/PR-3）

13. **绑定失效**：写 record 后改 clarification/simple-design 内容（重新 `req_artifact`）→ `state.nfrApplicability` 被清除/标记 invalidated，`ERR-NFR-011`；同内容重提交（version+1）也失效；`nfrApplicabilityRecordFor` 返回 staleReason；gate 在 clarification_review/simple_review/design/testing 阻断。
14. **CR/范围变化失效**：已确认零适用后 `req_change(open)` → `invalidateDownstream` 清 `state.nfrApplicability`；阶段回到 clarifying/simple_design；旧挑战/确认不适用；重新提交新 16 行表后必须重新挑战/确认；`state` 历史事件含 `nfr.applicability.invalidated`；`changeAction(close)` 前不能正常推进。
15. **预检新命中/设计新增 NFR**：确认时无 FEAT-NET/`FEAT-UI`，设计新增外部接口/界面元素的契约项 → 设计校验与设计评审提交报 `ERR-NFR-014`，提示走 CR；设计 DFX/NFR 章节新增未确认 NFR 指标/阈值（或继承声明哈希缺失/不符）→ `ERR-NFR-012`；`validateP1`/`validateP2` 对零适用但 DFX 定性审查缺失仍报错（不因零适用跳过 DFX）。
16. **评审确认门禁**：clarification_review/simple_review 评审 `approved` 时未提交确认字段/挑战不完整 → `reviewSubmit` 抛 `ERR-REV-031` 且不写 state/submission（或 submission 被拒）；补齐后批准成功 → `state.nfrApplicability` 写入、评审材料 `sources` 含 `nfr.applicability`、事件 `nfr.applicability.confirmed`；`canAdvance` 在 record 缺失/未确认/失效时阻断；`review-input` 材料包含 16 行表摘要、预检命中、对应类别问句（`NFRQ-*`）、已提交挑战与绑定哈希。

### D. 门禁、证据与缺陷（PR-3）

17. **零适用 testing/GA**：零适用需求走完整测试流程（build/unit/functional 证据齐全，无 `nfr` 证据）→ `validateTestReport` 通过、testing/ga_analysis 门禁通过；删掉 functional 证据或 smoke 证据（界面类）仍阻断；报告 §4 缺「零适用（经逐类挑战确认）」或哈希引用不符 → `ERR-NFR-013`；删掉 record 后 testing 报 `ERR-NFR-011`。
18. **some 模式证据边界**：存在 applicable `automated` + `required` 指标 → `nfrEvidenceIndicatorsFor` 非空、testing 仍要求 nfr EV（与现状一致）；只存在 `review` 模式适用指标（如可维护性）→ 不要求 nfr EV，但计划/报告须有「评审/结构测试」验证口径；`observational` 指标不阻断；`evidenceMode` 缺省视为 automated（需显式 `review` 才免除 nfr EV）。
19. **缺陷验证**：零适用需求普通缺陷（`touchesExecutionPath` 未设）`defectRequiresNfrEvidence===false`，verify 不要求 nfr EV；`touchesExecutionPath=true` → 仍 `true`，缺 nfr 证据被 `defectNfrEvidenceBlocker` 阻断（且提示可能需要重新评估适用性）；some 模式有 applicable 指标仍 `true`；H7 替换点注释/测试存在。
20. **零适用与功能验收/定性审查不被放宽**：零适用且 DFX 检查项缺失、未自动化 TC 无 acceptedItems、smoke 证据缺失、构建工具链 §8 缺失、缺陷分级检查等分别仍按既有规则阻断（抽 2～3 项断言）；`validateTestReport` §7/§8 未覆盖/未自动化规则不受 NFR 模式影响。

### E. 模板、检查项、角色、文档与回归（PR-4）

21. **模板**：`TEMPLATES.clarification` 含 `适用性`、`影响面与依据`、`依据引用`、`反证`、`优先级`、`证据模式`、`零适用`；`TEMPLATES["simple-design"]` 含 16 类说明/设计措施/零适用；`TEMPLATES["test-plan"]`/`["test-plan-simple"]` §3 与 `TEMPLATES["test-report"]` §4 含零适用写法与哈希引用说明；`NFR_CHALLENGE_QUESTIONS` 16 类齐全、问句 id 与类别配对、每类 ≥2 问句（至少 16 类各 1 问句；按 §4.3 断言）。
22. **检查项/范围/persona/简报/文档**：`CHECKLISTS` 含 `CL-18`/`SM-16`/`P1-15`/`P2-15`/`TS-25` 且 `checklistForStage` 两模式包含；清单文本不再保留「至少 8 类/至少 4 类/至少一个适用指标」旧口径（修订项）；`brief`/`STAGE_BRIEFS`/`STAGE_BRIEFS_SIMPLE`/`TEST_THINKING_FRAMEWORK_BRIEF`/`common.ts`/`roles.js` 范围文字为 `CL-01..CL-18`/`P1-01..P1-15`/`P2-01..P2-15`/`SM-01..SM-16`/`TS-01..TS-25`（或与并行分支一致的预留说明），无旧范围残留；`roles.js` 质量评审人 persona 含挑战/确认要求；`gen-patch` 重生成 `cordis.patch.yml` 一致；`README.md`/`docs/SPEC.md` 含本节关键词；`req_brief` 在 clarification_review/simple_review 含问句库/字段提示；`req_status` 展示 NFR 适用性状态（legacy/待确认/已确认-零适用/已确认-适用/已失效）。
23. **回归**：更新夹具后 §6.4 所列既有测试全绿；legacy 专用断言全绿；`npm run build` 成功；若 OPT-03 已落地 `gen-spec --check` 通过、若 OPT-02 已落地 `gen-issue-docs --check` 通过。

### F. 独立成本评估、试点与阈值决策（PR-0，2026-12-18 修订新增）

24. **成本评估产物与批准边界**：`docs/nfr-cost-evaluation/<reportId>.md` 存在且含 §4.7.2 全部维度（每零适用评审问题/轮次/耗时代理、作者/评审/主控 turn 与（可得时）token、模板填写/确认成本、推翻率/误判率、漏检率、门禁阻塞、维护成本、与 H1/H2/H4–H8 联动成本）、样本/基线、A/B/C/E 选项对比（含安全边界）、阈值与停止条件、决策建议（full/sampled-pilot/tiered/adjust/no-go）；报告摘要 `reportDigest` 可校验；**缺独立评审意见或真人确认记录（主控/AI 自批/自填 `approvedBy`）→ PR-0 不通过（`ERR-NFR-017`）**；报告被篡改/修改后旧摘要/确认失效。
25. **指标采集与脱敏**：`NfrCostEvent` 事件名/必填字段/枚举/白名单校验；`nfr.applicability.*` 事件只在正确动作产生，不含项目正文/敏感数据/绝对路径（OPT-12）；`collectNfrCostMetrics`/`summarizeCostReport` 能按样本重算每零适用需求的问题数/轮次/耗时代理/turn 与（Host usage 可得时）token/填写字符与耗时；缺 usage 时标 `estimated` 而非编造；成本度量不参与门禁通过（除试点配置校验外）。
26. **阈值、停止条件与决策记录**：报告的目标/停止条件经独立评审+真人确认；模拟达到停止条件（漏检 >0、推翻/误判率超阈值、评审成本超阈值、报告/配置不可验证、样本不足/超期）→ 试点停止并回退 full、输出调整方案、不得自动转正/延期；决策（full/sampled-pilot/tiered/adjust/no-go）写入报告/配置并可追溯；`no-go`/`adjust` 不取消核心口径（16 类/挑战/确认/绑定/失效/零适用边界），要改须用户/真人重新确认。
27. **试点配置默认 full 且不可被 AI 改**：默认 `nfrApplicabilityPilot={mode:"full"}` 行为与无配置一致；`sampled-pilot` 仅 operator 配置 + 已批准报告（`reportId/reportDigest/approvedBy` 校验）且 `validatePilotConfig` 通过；AI/主控调用 `req_config`/工具自报或修改配置被拒（不暴露字段）；非法配置/报告缺失/摘要不符/未确认/到期 → `ERR-NFR-015/017`（fail-closed，不静默 full 放行 sampled）；配置在需求创建时固化到 `state.nfrApplicabilityPilot`，在途需求不回溯；报告撤销/过期后既有 sampled 记录不得续用，新建需求回 full，不批量失效未受影响需求。
28. **sampled 安全边界**：sampled 下仍须 16 行齐全/字段/影响面/依据/反证/预检；16 行逐类评审确认不可省（任一未确认 → `ERR-NFR-016`）；预检命中类别、命中仍判不适用类别、安全/隐私/合规等强制类别必须挑战；抽样覆盖不足/最低样本数不足/客户端自报 profile → `ERR-NFR-015/016`；挑战问句/答辩/裁定仍按 §3.5 结构校验；`nfrApplicabilityConfirmed`/`nfrPriorityConfirmed`/绑定/失效/record 字段（含 `challengeProfile`/`sampleAudit`/`pilot`）正确；可随时升级 full；不得用 sampled 放行零适用缺确认/缺挑战。
29. **核心口径回归不受成本评估/试点影响**：在 full 与 sampled 下重跑 §8 A～E 关键正反例——16 类缺/重复/未知、占位/依据/反证、预检命中、占位 oracle 挑战、独立评审不可自证、绑定/失效/CR、零适用证据边界（不要求 nfr EV，但功能证据/smoke/DFX 定性审查/未自动化接受/残余风险/缺陷回归仍阻断）、legacy 兼容均通过；PR-4 的 `test/nfr-applicability.test.mjs` 核心组保留；PR-0 未通过时 PR-1 不得开始全量实现；成本评估/试点不改变错误码既有语义（仅新增 015～017）。

---

## 9. 风险与缓解

| 风险 | 缓解 |
|---|---|
| 预检关键词误报（把范围外/示例里的「界面/网络/并发」当需求）或漏报 | 复用 `ui-design.ts`/`smoke.ts`/`design-registry.ts` 的结构判定；剔除范围外/不做/否定语境与代码块；结构化信号优先于关键词；命中只作「推定适用/需强理由」，不直接判适用；`ignoredSignals` 可审计；正反例测试（§8.7）；预检与挑战记录绑定，评审可推翻 |
| 预检漏报导致真实风险面被写成不适用 | 16 类逐类挑战 + 问句库（每类具体问句）+ 评审人可质疑任何类别（不仅预检命中）；设计阶段重跑预检、CR 重走；P1-15/P2-15 评审项覆盖「设计新增特征」；缺陷/测试发现矛盾时走 finding/CR + 适用性重评；`ERR-NFR-014`（新命中）与 `ERR-NFR-011`（绑定失效）双保险 |
| 评审挑战流于形式（复制问句、答「无」、全部 upheld 走过场） | 问句必须来自问句库；`answer`/`reason` 最小长度 + 占位黑名单 + 需引用交付件依据；`challengedBy` 必须是必需评审人（服务端写入）；零适用要求 16 类全部挑战 + 显式确认；材料展示预检命中与表摘要；CL-18/SM-16 结构化 checklist 证据；GA 文档保留挑战摘要；后续可抽样审计（人工/改进项） |
| 零适用被滥用为「跳过 NFR/测试」 | 零适用只消除指标强制与 nfr EV；功能证据矩阵/DFX 定性审查/未自动化升级/缺陷回归/smoke/构建工具链/架构评审全部不变（§5.2）；`nfrEvidenceIndicatorsFor` 与 H1 证据矩阵显式分开；`touchesExecutionPath` 仍要求 nfr 证据且零适用不豁免；错误码/测试明确区分「零适用」与「无证据」；`validateTestPlan/Report` 零适用写法校验防止静默省略 |
| 模板负担（每个需求多 16 行表） | 简易模式理由可短（6 字）、标准 8 字；未命中特征可简短否定+引用；提供 `test/fixtures.mjs` 生成器（实施期可加 CLI/模板助手，由 OPT-01 `renderArtifact`/OPT-11 脚手架承载）；OPT-01 结构化 payload 自动渲染；评审材料展示表摘要减少阅读成本；先在小需求试用（legacy 兼容期） |
| 与既有 16 类 NFR 校验/其他 TODO 冲突 | 单源 `NFR_CATEGORIES` 与 `src/nfr-applicability.ts`；enforced/legacy 分流保证旧测试逐字不变；检查项编号预留（CL-17/P1-14/P2-14/SM-15/TS-23/24）；§2.7/§6.5 明确与 H1/H2/H4/H5/H7/I3/OPT-01/02/03/09 的接口与顺序；H1/H2 先落地时只改指标来源函数，不复制规则 |
| 迁移破坏在途需求 | legacy 以 state 字段为准（缺省=legacy）；旧 state/旧评审可加载；不自动回填；新需求创建即 enforced；夹具更新策略与 legacy 专用测试（§6.4）；`docs/SPEC.md`/`README` 写明兼容口径 |
| 哈希/并发/TOCTOU（评审期间交付件或 state 变化） | `reviewSubmit` 在 `withState` 锁内用最新 state/artifact 重算；`clarify.ts` 在锁内清记录；挑战合并只认 `artifactHash===currentHash`；`assertReviewInput` 既有材料 digest 校验；与 TODO 31/OPT-05 跨进程锁兼容；不新增 `withLock`+`saveState` 旁路 |
| 阈值/优先级仍被设计者自填 | 依据引用必须含确认来源标记；`nfrPriorityConfirmed` 由评审显式提交且写入记录；设计新增/改级别触发 `ERR-NFR-012` + CR；CL-18/SM-16/P1-15/P2-15 评审证据；H4/H5 后续实测值/阈值复算 |
| 评审人/作者上下文成本增加 | 材料只展示表摘要/预检/问句/挑战摘要，不重复整份文档；同哈希挑战可跨评审轮合并；问句库固定；简报给操作步骤与示例；只有不适用类别需挑战（some 模式） |
| H1/H4/H5/H7 未落地时证据语义不完整 | 本设计明确只做零适用分支与接口（`nfrEvidenceIndicatorsFor`/`evidenceMode`/`priority`），不伪造实测值；验收测试明确 some 模式的现行行为与 H1 替换点，避免「H3 看似完成但证据仍可借用」被误读；GA/测试报告记录适用优先级，H1 落地后即生效 |
| 大范围夹具/文案修改引入回归 | PR 拆分逐层合并、每 PR 跑全量；夹具集中在共享生成器；legacy 测试独立保留；范围文字同步点清单化（§5.4）并在 PR-4 收尾核对 `rg` 旧口径 |
| **成本评估流于形式或成为额外负担（2026-12-18 修订）** | 有报告无数据/无样本、只挑低成本样本、只比评审成本忽略漏检/返工/维护；评估本身耗时过大 | PR-0 阶段门：报告必须含真实样本/基线/指标/数据来源/选项成本收益/安全边界/停止条件；样本按创建时间/ID 分配、不得作者挑选；independent 评审+真人确认；报告与原始汇总摘要可校验；时间盒（0.5～1.5 人日 + 样本周期，由评审+真人确认）；不通过不得全量实现；核心口径测试不因评估削弱 |
| **试点/抽样降低安全要求或漏检** | sampled 档位跳过关键类别、评审走过场、漏判适用 NFR | 默认 full；sampled 仅 operator 配置 + 已批准报告；不可降低项在 §4.7.3/§3.4 明列；预检命中/命中仍判不适用/安全隐私合规等强制类别必须挑战；16 行逐类确认不可省；任何漏检/超阈值即停止并回退 full；`ERR-NFR-015/016/017`；核心口径回归在 full 与 sampled 下都必须通过；AI/主控不能自批/自报档位 |
| **成本评估/试点由主控或实现 AI 自我批准或篡改** | 形式合规但无独立判断；报告/配置被改 | 报告须非作者独立评审 + 真人结构化确认（`ConfirmationRecord`/ESC `acceptedItems` 精确含 `nfr-cost:<reportId>:<decision>`）；`approvedBy/approvedAt` 校验来源；报告 `reportDigest` 入配置/记录；修改报告需重新评审确认；主控/AI 自填无效（`ERR-NFR-017`）；配置不暴露 `req_config`/AI 工具 |
| **与 H1/H2/H4–H8 联动评估漏项或重复实现** | 只报 H3 成本、忽略证据/测量/缺陷映射的联动成本；新造第二套实现 | 报告必含 H1/H2/H4/H5/H7 的实现/使用成本（节省与增加两方向）；复用既有接口/证据模型/注册表（§2.7/§6.5）；不重复造轮子；成本评估不改变接口语义 |

---

## 10. 与 TODO 第 50 项映射

| TODO | 本章节 |
|---|---|
| 第 50 项「NFR 零适用必须可挑战」（P1，承接第三轮 H3） | §1 决策口径/现状；§2 类型/模板/绑定/优先级/H2 接口；§3 校验器/预检/零适用判定/挑战校验/错误码；§4 评审流程/schema/问句库/材料/失效；**§4.7 独立成本评估（实施前置，2026-12-18 修订）**；§5 门禁/证据/缺陷/模板/检查项/角色/文档/写法；§6 迁移兼容；§7 PR-0～PR-4；§8 A～E 23 组 + F 组 6 组正反例；§9 风险 |
| **2026-12-18 修订：H3 口径保留 + 独立成本评估（实施前置）** | 用户最新评审：保留已确认口径（允许零适用、16 类逐类、影响面/依据/反证、独立挑战全部 upheld、结构化确认、绑定交付件哈希/版本、零适用只免至少一个适用指标+nfr 证据）；**全量实现前先做独立成本评估/试点（PR-0）**，产出《成本评估报告》与 go/no-go/调整方案，决定实现深度/交互/分档；成本评估不由主控/AI 自我批准（独立评审+真人确认）；试点 `nfrApplicabilityPilot` 默认 full、仅 operator 配置、不降低安全要求；验收补充报告/事件采集/阈值决策/核心口径回归不受影响（§4.7、§1.3 G9、§7 PR-0、§8 F 组、§10 本行）。 |

> 备注（2026-12-18 r2）：本文件为设计交付件，不包含源码改动、不运行构建测试；实施时以 §7 的 PR 任务卡逐项落地（**PR-0 成本评估为 PR-1 前置阶段门**），并将本设计与 `TODO.md` 第 50 项声明保持一致。第三轮 H3 原建议中的「16 类适用性审查」「按类别优先分级 `release-blocker/required/observational`」「阈值与级别由提出人/评审确认」均已纳入（§2.3/§2.4），并补充了用户确认的独立挑战、特征预检、绑定/失效、结构化留痕与零适用证据边界。**本次修订仅保留并细化上述口径、新增成本评估（§4.7）与试点/档位约束；不取消任何已确认核心要求，若需改变核心口径须由用户/真人再次明确确认并走变更流程。**
