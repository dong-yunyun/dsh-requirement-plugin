# 插件待修事项

> 来源：REQ-20261214-001 使用反馈与排查（2026-12-15）。这些是插件自身需要修复/增强的地方；已归档的通用改进项在 `improvements/index.json`，但归档不等于已落地，修复后请回查本表。
>
> 说明：记录日期 2026-12-15。**2026-12-16 已完成第 1、2、3、4、5、6、7、8、9、10、11、12、13 项**（测试设计来自设计条目注册表、界面类需求的示意图/元素清单/线框/状态矩阵/元素映射/交付文件清单、界面类交付真实入口 smoke 证据、契约生产—传输—消费接线校验、设计与实现/测试对账、未自动化/人工走查风险结构化真人接受、人工裁决结构化动作、基线表格全量解析与声明条数校验、归档改进项逐项落地、生成代码仓的依赖/工具链构建原则、按阶段评审检视范围与排除清单、缺陷回归分层 targeted/全局一次、git 交付产物甄别）；当前无待修项。已归档改进项的实际落地状态以本表为准。

## P0

### 1. 测试设计必须来自设计阶段的功能点，而不是实现现状

- 状态：已完成（2026-12-16）
- 问题：测试阶段按已实现代码来写用例/断言，导致设计明确要求但未实现的功能（布局样式、四家牌河、赤宝牌标记、复盘全知视角、回放时间轴等）没有对应测试；测试全绿掩盖缺项。测试报告还可能把所有未实现项轻描淡写地放进“未自动化/人工走查”风险里。
- 现状定位：`src/validation.ts` 的 `validateTestPlan` / `validateTestReport` 只按 REQ/TP 与用例结果表做覆盖检查，没有从设计阶段的功能点/接口清单（FP、F、IF、WB、DTC 或通用功能点清单）反向生成“设计条目→测试用例→证据”覆盖矩阵；`src/gates.ts` 的 `test_design` / `testing` 分支只校验交付件文本与功能证据指纹；`src/constants.ts` 的测试计划/报告模板与 `test` 检查清单（TS-01～TS-13）未要求设计条目覆盖矩阵；`src/service/common.ts` 的测试角色指令与 `roles.js` 的 `req-tester` persona 也未要求以设计条目为输入。
- 修复要求：
  - 测试设计必须以设计阶段/澄清阶段的条目（REQ/FP/F/IF/WB/DTC 或通用功能点清单）为输入，生成「设计条目→测试用例→证据」覆盖矩阵；每条设计条目至少一个测试用例/证据，缺项必须阻断测试设计通过。
  - 明确要求为「设计存在但当前实现缺失」的条目设计存在性/负向测试（文件存在、路由返回、资源可加载、字段/帧字段存在、界面元素可见、点击有响应等），缺实现时测试必须失败而不是被省略。
  - 测试报告必须列出计划 vs 实际执行结果；未覆盖/未自动化条目必须单列，且只能通过 `req_escalate` 由真人明确接受/豁免，否则阻断推进。
  - 测试设计评审人按设计清单核对，不允许只审“已实现的部分”。
- 目标位置：`src/validation.ts`（测试计划/测试报告校验器 `validateTestPlan`、`validateTestReport`）、`src/constants.ts`（模板与评审清单 `TEMPLATES`、`CHECKLISTS.test`）、`src/gates.ts`（测试阶段门禁 `test_design`、`testing`）、`src/service/common.ts`（角色指令）、`roles.js`（测试角色 persona）、`src/types.ts`（如需结构化字段）。
- 验收：删掉某条设计功能点对应的测试用例后门禁失败；实现缺失某项设计功能时，对应测试失败或未覆盖清单阻断，不能全绿通过。
- 实现位置：
  - `src/design-registry.ts`（新增）：确定性设计条目注册表，统一抽取标准模式（clarification REQ、design-p1 FP/TP、design-p2 MOD/IF/WB/DTC/契约项 IF/FIELD/FRAME/UI）与简易模式（simple-design REQ/FP/TP/MOD/契约项）条目 `{id, kind, source, section, refs}`；缺章节/表/列、非法/重复 ID、孤儿引用均 error，不静默截断。模板补 design-p2 §3.1「接口契约字段与界面元素清单」与 simple-design §5.3 模块/契约表，无契约项须写「不适用：无接口/帧/界面字段」。
  - `src/validation.ts`：`validateTestPlan` 签名改为 `(markdown, clarification, p1, p2, simpleDesign, mode, state?)` 并接收全量上游；强制 §6 设计条目覆盖矩阵（注册表全部条目，缺项 error 列出 ID 阻断 test_design）、§7 存在性/负向测试（FP/MOD/IF/FIELD/FRAME/UI 必测）、IMP-0024 机械预检（REQ/FP/TP/TC 全覆盖、孤儿引用、重复/覆盖计数复算、3 位编号格式 error）。`validateTestReport` 强制「计划 vs 实际执行」（全部计划 TC 的结果/证据并与用例结果一致）与「未覆盖/未自动化条目」（每行 ESC-xxx 指向已 resolved 且 acceptedItems 明确接受的升级，否则 error 并阻断 testing/ga_analysis）；其它章节的未自动化/人工走查/无法测量风险行同样必须关联已接受升级。
  - `src/gates.ts`：`test_design` 经 validateArtifact 阻断缺项；`testing` 经 validateArtifact 阻断未接受风险；`ga_analysis` 新增 test-report 校验；`src/service/review.ts` 的 `test_code_review` 提交前校验 test-plan；`src/service/review-input.ts` 材料展示「已接受的升级与豁免」与测试设计评审依据；`src/service/ga.ts` 的 `ga.md` 新增已接受升级节。
  - `src/types.ts` + `src/service/ga.ts` + `index.js`：`Escalation.acceptedItems?: string[]`、`req_escalate(resolve)` 结构化接受字段（旧 state 兼容，缺省视为未接受任何条目）；`requirementAction` 语义不变。
  - `src/constants.ts`：test-plan/test-plan-simple 模板加 §6/§7/§11，test-report 模板加 §7/§8；测试清单追加 TS-14～TS-17，简报/persona 写明以设计注册表为输入、缺项阻断、未覆盖须真人升级；范围文字同步 `TS-01..TS-17`（代码/测试评审对应 `CR-01..CR-14`、`TR-01..TR-06`）。`src/service/common.ts`、`roles.js` 同步指令/persona 并重生成 `cordis.patch.yml`。
- 测试：`test/design-coverage-gate.test.mjs`（合法全覆盖计划通过；删覆盖行报 error 并阻断 test_design；删存在性/负向行报 error；重复/孤儿/非法 ID error；未执行 TC 无升级阻断 testing 门禁、有 resolved+acceptedItems 放行；acceptedItems 不匹配仍阻断；「人工走查」风险行必须关联已接受升级；ga_analysis 门禁复核；`req_escalate` 结构化 acceptedItems 回归；评审材料与 ga.md 展示接受记录；reviewSubmit 拒绝未接受风险的 test-plan）。既有夹具（lifecycle/simple-mode-*/test-design-framework）同步补齐设计契约表与覆盖章节。

### 2. 前端/GUI 类需求必须把示意图作为正式设计交付物

- 状态：已完成（2026-12-16）
- 问题：前端需求只有文字/表格描述，没有正式的线框/分区/状态图；实现阶段可自由简化（漏文件、漏区域、漏交互）。
- 修复要求：
  - 澄清阶段：输出低保真界面示意图或页面流向图 + 界面元素清单（区域/必需元素/状态/操作路径/目标视口），锁定用户可见目标；
  - 设计一阶段：输出详细线框图/布局图（区域位置与层级、固定尺寸或栅格、最小视口、滚动策略、颜色/字体规范、状态样式），以及交互流程与状态矩阵（默认/轮到/响应/立直/和牌/流局/断线重连/观战/复盘等）；
  - 设计二阶段：为示意图中的每个区域/元素/状态分配 ID，并给出 DOM/CSS/文件/接口字段/帧字段映射表与交付文件清单；
  - 澄清/设计/测试模板中增加相应强制章节；校验器检查章节存在、元素 ID 能映射到设计/实现文件/测试；评审清单逐条核对；缺图或图与实现不一致即阻断。
- 目标位置：`src/validation.ts`、`src/constants.ts`、`src/service/common.ts`、`roles.js`、`index.js`（工具提示词如有需要）、`src/gates.ts`。
- 验收：UI/GUI 类需求无示意图或示意图元素无映射/无测试时不能通过相应阶段门禁。
- 实现位置：
  - `src/ui-design.ts`（新增）：确定性 UI 判定（`界面类需求：是/否` 显式声明优先；无声明时按「功能需求/功能原型」章节关键词/界面章节/UI-NNN 兜底，范围外/范围框定不参与，避免「不做 GUI」误判）；澄清件/简易设计校验（§12/§9 低保真示意图或页面流向图的可验证图代码块/图片引用 + 界面元素清单 `元素ID | 区域 | 必需元素 | 状态 | 操作路径 | 目标视口`，UI-NNN 不重复、目标视口须明确尺寸）；一阶段设计/简易设计校验（线框图/布局图含区域位置与层级、尺寸/栅格、最小视口、滚动策略、颜色/字体、状态样式 + 状态矩阵 `状态 | 触发 | 界面表现 | 操作 | 下一状态`）；二阶段设计/简易设计校验（界面元素映射表 `元素ID | 区域/元素 | DOM选择器/CSS | 文件 | 接口字段/帧字段 | 状态` + 交付文件清单 `文件路径 | 职责 | 对应元素/区域`，澄清元素清单每个 UI-NNN 必须映射且被文件清单覆盖，映射文件须列入文件清单）；非 UI 需求不强制。
  - `src/design-registry.ts`：界面元素映射表的 UI-NNN 作为 `UI` 设计条目进入注册表（测试计划 §6/§7/§11 强制覆盖），并抽取必需交付文件（MOD 路径、映射表文件列、交付文件清单）到 `files`；`src/design-registry.ts` 的 standard/simple 两种模式都生效。
  - `src/validation.ts`：`validateClarification`/`validateP1`/`validateP2`/`validateSimpleDesign` 接入上述校验；`src/constants.ts` 模板新增澄清 §12、P1 §11、P2 §3.2/§3.3、simple-design §9～§11 与「界面类需求：否」声明；`src/service/common.ts`、`roles.js` 同步 CL-15/P1-12/P2-12/SM-12 与检查清单范围 `CL-01..CL-15`/`P1-01..P1-12`/`P2-01..P2-12`/`SM-01..SM-12`；`docs/SPEC.md`、`README.md` 同步契约。
- 测试：`test/ui-design-deliverables.test.mjs`（显式声明/关键词/范围外不误判；模板与检查项/persona/brief；澄清+简易设计缺示意图/元素清单/状态矩阵/映射表/交付文件清单/元素未映射均 error、完整通过；标准 P1/P2 章节校验；UI-001 进入注册表，删测试计划 UI-001 覆盖行时 `test_design` 门禁阻断、恢复后通过）。

### 3. 界面类交付必须有真实入口冒烟证据

- 状态：已完成（2026-12-16）
- 问题：只做源码静态断言（grep id/字符串、纯函数单测），不启动真实服务、不请求 HTML 引用的静态资源、不看真实浏览器渲染；资源 404、无布局、按钮内容错误、点击无效等可全部漏过。
- 修复要求：
  - `req_config` 增加/扩展界面冒烟命令槽位（例如 `smoke`，或明确要求 `functional` 必须包含）；
  - 对含前端/静态资源变更的交付，进入评审/GA 前必须有 `req_verify` 证据：启动真实服务后 GET 页面并解析其引用的全部资源，逐个断言 http 状态、MIME、非空；有浏览器时用无头浏览器按固定视口（1280×800）渲染并至少驱动一次关键交互；
  - 环境没有浏览器时前两层也必须执行并留证，真实渲染风险需显式升级，不能仅凭静态断言放行。
- 目标位置：`index.js`/`src/types.ts`（命令槽位 schema）、`src/service/**`（配置/验证）、`src/gates.ts`、模板与评审清单。
- 验收：故意将页面引用的 CSS/JS 路径改错或删除布局文件时，界面冒烟证据失败并阻断推进。
- 实现位置：
  - 命令槽位：`index.js` 的 `req_config.commands.smoke` 与 `req_verify` 描述；`src/service/create.ts` 的 `autoDetectCommands` 自动识别 `test:smoke`/`smoke`；`src/types.ts` 的 `VerificationCommandName`（含 smoke）；`req_verify(names=["smoke"])` 以 `kind="smoke"` 复用现有证据记录（退出码/日志/耗时/指纹）。
  - 协议与校验：`src/smoke.ts`（新增）的 `analyzeSmokeLog` 与 `smokeEvidenceBlockers`：只解析日志 stdout/stderr 输出段，校验 `SMOKE_HTTP_OK url=... status=200 mime=...`、逐资源 `SMOKE_ASSET_OK url=... status=200 mime=... bytes=<n>`、汇总 `SMOKE_ASSETS_OK count=<n>`（与明细行数一致且至少一条）、`SMOKE_BROWSER_OK viewport=1280x800 interaction=<动作>`；无浏览器标记时必须有已 resolved 且 acceptedItems 接受 `smoke:browser` 的升级；证据须非基线、exit=0、指纹等于当前代码。
  - 触发面：`src/smoke.ts` 的 `smokeRequirement` 判定界面类需求（澄清件/简易设计声明或关键词）或设计声明/diff 含前端静态资源（html/css/scss/vue/svelte/jsx/tsx，或 public/static/assets/web/frontend/client/ui/www 下 js/ts；后端 JS 不强制）。
  - 门禁与文档：`src/gates.ts` 在 `development`/`code_review`/`test_code_review`/`testing`/`ga_analysis` 调用；`src/constants.ts`（dev-report 模板、TS-18、CR-15、角色简报）、`src/service/common.ts`、`roles.js`、`README.md`、`docs/SPEC.md` 同步协议与检查项（TS-01..TS-18、CR-01..CR-16）。
- 测试：`test/ui-smoke-gate.test.mjs`（autoDetect `test:smoke`/`smoke`；日志缺 HTTP/资源明细/汇总/计数不一致/空资源/非 200/错误视口与交互均失败；UI 需求无 smoke 证据/exit!=0/日志缺资产标记阻断 development 门禁；完整浏览器证据通过；无浏览器日志无/有 `smoke:browser` 升级分别阻断/放行（无关 acceptedItems 仍阻断）；指纹过期/基线证据阻断；非 UI 后端需求不强制；`req_verify(names=["smoke"])` 记录 kind=smoke 且 fresh 证据过 gate；testing/code_review/GA 阶段同样检查）；`test/design-implementation-reconcile.test.mjs`（删除布局文件时阻断）。

### 4. 契约字段/帧/界面元素的生产—传输—消费接线校验

- 状态：已完成（2026-12-16）
- 问题：纯函数单测通过（例如标签函数输出正确），但真实 options 帧没带 labels、前端没消费 action_labels、`ui_model` 未接入；界面元素有 ID 但没数据。
- 修复要求：测试计划/代码评审清单要求每个声明的接口字段、帧字段、界面元素至少有一条「服务端生产端→传输帧→前端消费端」的断言或证据；仅测构造函数/纯函数不算覆盖；未接线字段必须能被测试发现并阻断。
- 目标位置：`src/validation.ts`、`src/constants.ts`、`scripts`/测试模板、`roles.js`。
- 归档对应：IMP-0041（accepted）。归档只是索引，需按本条落到校验器与评审清单。
- 实现位置：`src/design-registry.ts` 把 IF/FIELD/FRAME/UI 作为契约项（`CONTRACT_ENTRY_KINDS`）；design-p2 §3.1 与 simple-design §5.3 模板强制声明契约项（无则显式写不适用）；`src/validation.ts` 的 `validateTestPlan` 强制 §11「契约接线矩阵」（`契约项ID | 生产端 | 传输帧 | 消费端 | TC/证据`），覆盖全部契约项、三个端点非空、TC 必须存在、缺项/缺端点/缺 TC/孤儿引用均 error（无契约项必须写「不适用：无接口/帧/界面字段」）；`src/constants.ts` 新增 CR-14（代码评审）与 TR-06（测试代码评审）、TS-17（测试清单）并写入 brief/persona；`src/service/review.ts`/`review-input.ts` 在测试代码评审前校验 test-plan 并交付设计清单；`src/service/common.ts` 指令同步。
- 测试：`test/design-coverage-gate.test.mjs`（设计夹具声明 IF/FIELD/FRAME/UI；删契约接线行 → 计划 error 且 test_design 门禁失败；缺传输帧/缺 TC error；完整通过；清单/模板/persona 断言）。

### 5. 设计文件/元素清单必须与实现和测试对账

- 状态：已完成（2026-12-16）
- 问题：设计列出的必需文件（如布局样式文件）、页面区域、自检入口实际缺失或改用另一套结构；测试基线按实现现状维护，缺项静默通过。
- 修复要求：校验器从设计清单抽取文件/页面元素/接口条目，与实际交付文件和测试计划逐项比对；缺失项必须通过 `req_escalate` 或变更流程显式登记并获得真人批准，否则阻断；评审清单必须核对“设计与实现文件清单一致性”。
- 目标位置：`src/validation.ts`、`src/gates.ts`、`src/service/common.ts`、`roles.js`。
- 归档对应：IMP-0042（accepted）。
- 实现位置：
  - `src/design-registry.ts`：在标准/简易模式把 MOD 表路径、界面元素映射表「文件」列、交付文件清单抽取为 `files` 必需交付文件（去重、规范相对路径、占位/通配忽略）；UI 元素/接口条目仍是注册表条目并进入测试计划覆盖。
  - `src/reconcile.ts`（新增）：`reconciliationBlockers` 在 `development`/`code_review`/`test_design`/`test_code_review`/`testing`/`ga_analysis` 门禁逐个检查声明文件在 `codeDir` 存在且非空（目录需非空），非法路径（绝对/`..`）直接 blocker；缺失/为空为 blocker，除非存在已 resolved 且 acceptedItems 接受 `file:<path>` 的升级（记录 warning）或经变更流程改写设计清单；`src/gates.ts` 的 `canAdvance` 调用。
  - 测试覆盖：test-plan §6/§7/§11 经注册表强制覆盖每个 UI-NNN/MOD/IF/FIELD/FRAME（缺项 error 并阻断 `test_design`/`test_code_review`）；评审检查项 CR-16（设计与实现文件清单一致）与代码评审 brief、`src/service/common.ts`、`roles.js` 同步；`README.md`/`docs/SPEC.md` 同步。
- 测试：`test/design-implementation-reconcile.test.mjs`（设计声明 `layout.css` 但文件缺失 → development 门禁阻断；已 resolved 且 acceptedItems 接受 `file:<path>` → 放行并给 warning，无关 acceptedItems 仍阻断；文件存在且非空 → 通过；空文件 → 阻断；标准模式 design-p2 MOD 路径同样对账；UI 映射文件缺失阻断、被 `file:src/ui.js` 接受后放行；界面元素无映射被设计校验器拒绝）；`test/ui-design-deliverables.test.mjs`（删 UI-001 覆盖行 → test_design 阻断）。

### 6. 未自动化/人工走查风险不得默认转嫁给验收人

- 状态：已完成（2026-12-16）
- 问题：测试报告登记“无浏览器自动化 / 人工走查由提出人确认”，门禁仍然通过；结果缺陷直到用户实际打开页面才暴露。
- 修复要求：测试报告/评审材料中的未自动验证、人工走查、无法测量等风险必须逐条转为 `req_escalate`（由真人明确接受/豁免），否则 GA/评审门禁阻断；不得仅以风险条款放行；已接受风险需留证并影响后续验收判断。
- 目标位置：`src/gates.ts`、`src/validation.ts`、`src/service/ga.ts` 或评审提交校验、模板。
- 归档对应：IMP-0043（accepted）。
- 实现位置：`src/types.ts` 的 `Escalation.acceptedItems?: string[]`；`src/service/ga.ts` 的 `escalateAction` resolve 记录去重后的 acceptedItems（空数组/省略不写入，旧 state 兼容），`ga.md` 新增「已接受的升级与豁免」节；`index.js` 的 `req_escalate` schema 增加 `acceptedItems` 并更新描述；`src/validation.ts` 的 `validateTestReport` 强制「计划 vs 实际执行」「未覆盖/未自动化条目」并对报告其它位置的未自动化/人工走查/无法测量/无浏览器/人工确认风险行逐条要求关联已 resolved 且 acceptedItems 明确接受的 ESC（`escalationAcceptsText` 规范化匹配，`*`/`全部` 表示全部接受）；`src/gates.ts` 的 testing/ga_analysis 传递校验；`src/service/review.ts` 的 test_code_review 提交前校验 test-plan 风险行；`src/service/review-input.ts` 材料与评审依据展示已接受升级；`src/constants.ts` 的 test-report 模板与 TS-16/简报/persona 同步。
- 测试：`test/design-coverage-gate.test.mjs`（无升级的「人工走查」风险 → 阻断；`acceptedItems` 不匹配/旧 state 无 acceptedItems → 仍阻断；resolved+acceptedItems 匹配 → 通过并放行 testing 门禁；ga_analysis 门禁复核；评审材料与 ga.md 可见接受记录；`req_escalate` 结构化字段回归）。真实入口/浏览器冒烟门禁仍属第 3 条，未在本条实现。

### 7. 修复人工裁决自由文本误触发需求取消（P0 既有缺陷）

- 状态：已完成（2026-12-16）
- 现状定位：`src/service/ga.ts` 约 248 行（`escalateAction`）用 `/cancel|取消/.test(escalation.decision)` 决定把整条需求置为 cancelled；裁决正文出现“取消”一词就会误终态，且丢失阶段上下文。
- 修复要求：改用结构化动作字段（或独立取消入口）驱动状态迁移，禁止对自由文本做关键词匹配；增加回归测试（正文包含“取消”但不表示取消需求时不得改变状态）。
- 实现位置：`src/types.ts` 的 `Escalation.requirementAction?: "continue" | "cancel"`（旧 `state.json` 缺字段按 `continue` 解释）；`src/service/ga.ts` 的 `escalateAction` 删除 `/cancel|取消/` 正则，仅当结构化 `requirementAction="cancel"` 时置 `state.status="cancelled"`、`state.stage="cancelled"` 并记 history，非法动作值拒绝，默认 `continue`/不取消，open/resolve 与 finding 关闭/豁免语义不变；`index.js` 的 `req_escalate` schema 与工具描述新增 `requirementAction`（enum `continue`/`cancel`，说明正文不影响状态）。
- 测试：`test/escalation-regression.test.mjs`（「free-text decision containing 取消 never cancels the requirement by default」「free-text decision containing cancel with explicit continue stays active」「requirementAction=cancel cancels the requirement even when the text says continue」「an unknown structured action is rejected without cancelling or resolving」「a legacy resolved escalation without requirementAction loads and keeps the requirement active」）。
- 归档对应：IMP-0031（accepted）。

### 8. 基线冻结解析只取首张表导致静默截断（P0 既有缺陷）

- 状态：已完成（2026-12-16）
- 相关归档：IMP-0032（accepted）。
- 修复要求：基线解析收集文档全部基线区段/表格，校验声明条数与实际解析条数一致；不一致阻断并报明细，不得静默只取第一张表。
- 实现位置：`src/validation.ts` 的 `validateClarification` 新增 `baselineSections` / `isBaselineTable` / `collectBaselineRequirementRows` / `checkDeclaredRequirementCounts`（合并全部「功能需求」与标题含“基线”+“需求”章节内符合表头的需求表，按唯一 REQ ID 生成 `requirements`；扫描基线区段正文的计数声明（共 N 条/合计 N 条/总数 N 条/需求条数/需要条数：N/N 条需求等，跳过表格内容行与分项计数），与唯一条目数不一致即 error 并列出声明数、解析数、解析到的 ID 明细与差异）；`src/service/clarify.ts` 的 `confirmScope` 复用同一校验，error 时阻断冻结；`src/constants.ts` 的 `clarification` 模板 §2 补充多表与计数说明。
- 测试：`test/clarification-baseline.test.mjs`（「multiple 功能需求 tables are merged into the baseline (validator)」「confirmScope freezes every requirement from all tables into scope.baselineRequirementIds」「declared count larger than parsed IDs is an error listing counts, IDs and difference」「a declared count written as 需求条数：N is checked too (smaller than parsed)」「a matching declared count passes, and table-cell text mentioning 共 N 条 is not a declaration」「artifact submission and scope freeze both refuse a mismatched declared count」）。

### 11. 检视目标只包含当前阶段源码交付件，不含第三方交付件（2026-12-16 新增）

- 状态：已完成（2026-12-16）
- 现状定位：`src/git.ts` 的 `CODE_PATHSPEC`、`src/service/review-input.ts` 的 `codeDiff`、`src/gates.ts` 的 `currentReviewHash`。
- 修复要求：按阶段解析检视范围——`code_review` 仅本需求产品源码、`test_code_review` 仅测试源码；以设计交付文件清单为白名单；排除 `node_modules`/`vendor`/`.rust`/`third_party`、锁文件（锁文件属于允许入库但非源码检视目标，需在评审目标中排除）、构建产物、覆盖率；并在评审材料中单列已排除项，不静默省略。
- 实现位置：
  - `src/review-scope.ts`（新增）：`resolveReviewScope` 按阶段分类 base..HEAD 全量改动（含被 git pathspec 隐藏的第三方/过程产物，用于排除清单，不静默丢弃）：`code_review` 仅第一方 `source`，`test_code_review` 仅 `test`；`third_party`（任意层级 `node_modules`/`vendor`/`.rust`/`third_party`/`third-party`/`bower_components`）、锁文件、构建脚本、构建产物、证据、文档、其他类型源码全部进入 `excluded: {path, category, reason}`；`designDeclaredFiles` 从 `design-registry.ts` 读设计交付文件清单作为白名单，`unlisted` 为清单外产品源码；设计清单为空（旧夹具/无设计件）时不阻断。`reviewScopeBlockers` 对清单外源码给出 blocker，已 resolved 且 `acceptedItems` 含 `scope:<path>`（或 `scope:*`/`*`/`全部`）的升级豁免并转为 warning。`reviewScopeHash` 仅对 `scope.included` 求哈希。
  - `src/git.ts`：新增 `changedFilesAll`（不带 CODE_PATHSPEC 的全量 base..HEAD 改动清单，供排除清单使用）与 `reviewScopeFingerprint(cwd, base, files)`（仅范围内文件的 base..HEAD diff + 当前工作区内容哈希）；证据/全量 `codeFingerprint`、`testCodeFingerprint` 口径不变（锁文件/构建脚本变化仍使测试证据指纹失效）。
  - `src/gates.ts`：`currentReviewHash` 的 `code_review`/`test_code_review` 分支改用 `reviewScopeHash`（范围外变化不使评审/评审材料失效，范围内源码变化必失效）；`canAdvance` 在 `code_review`/`test_code_review` 调用 `reviewScopeBlockers`。`review_submit`/`finding.close`/`reviewGate`/`statusText` 均经 `currentReviewHash`，口径一致。
  - `src/service/review-input.ts`：`codeDiff` 只取 `scope.included` 并显示检视范围/排除数量（`code_review` 只含产品源码，`test_code_review` 只含测试源码）；新增 `## 已排除的第三方/非源码交付件` 段落（说明 + 已排除数量 + `路径 | 类别 | 原因` 表）；`test_code_review` 的「产品源码改动（仅路径）」仅列第一方产品源码（不含第三方/锁文件等）供 TR-03 核对；材料清单与 `sources` 反映检视范围。
  - `src/constants.ts` / `src/service/common.ts` / `roles.js` / `index.js` / `README.md` / `docs/SPEC.md`：CR-17（代码评审）、TR-07（测试代码评审）与范围文字（`CR-01..CR-17`、`TR-01..TR-07`）；`req_review_input`/`req_review_submit` 描述同步。
- 测试：`test/review-scope.test.mjs`（混合 diff 下 `code_review` 材料只含 `src/app.js`、`test_code_review` 只含 `tests/app.test.js`，排除清单逐项列出第三方/锁文件/证据/构建产物/文档并带类别与原因；仅第三方/锁文件/证据/文档变化时评审哈希不变而 `codeFingerprint` 变化；改 `src/app.js` 使代码评审哈希变化但不影响测试代码评审，改测试文件反之；设计清单外 `src/extra.js` 阻断、`acceptedItems=["scope:src/extra.js"]` 豁免并警告、无关接受项仍阻断；分类器路径/类别/原因断言）。同步更新 `test/cache-pathspec.test.mjs`。

### 12. 缺陷回归分层（2026-12-16 新增）

- 状态：已完成（2026-12-16）
- 需求：缺陷修复的回归验证分层——局部修复先跑受影响测试（含缺陷复现用例），局部通过后全局验证只执行一次；全局影响修复直接全局一次；同一修复轮次重复全量拒绝。
- 涉及位置：`src/service/dev.ts` 的 `defectRegressionBlocker`、`req_verify`/`req_defect` schema、`Evidence` 字段、模板/检查项。
- 实现位置：
  - `src/types.ts`：`Evidence` 增加可选 `scope?: "targeted" | "global"`、`targets?: string[]`、`defectId?: string`；`Defect` 增加可选 `impactScope?: "local" | "global"`、`affectedTests?: string[]`、`impactAnalysis?: string`；`VerificationCommandName` 增加 `targeted`。旧 state/旧证据缺字段兼容（缺陷缺 `impactScope` 按 `global`；证据缺 `scope` 按 `kind` 推断，`functional`/`test` 为 global）。
  - `src/service/dev.ts`：`runConfiguredCommands` 支持 targeted 运行、证据字段与日志；`applyTargets` 安全替换/追加 `{targets}`（空目标、控制字符、危险 shell 字符拒绝）；`verify` 入参扩展 `scope`/`targets`/`defectId`，`scope="targeted"`（或 `names` 含 `targeted`）运行 `targeted` 槽位，`targets` 缺省可从缺陷 `affectedTests` 取；全局执行前 `globalVerifyPreflightBlocker` 拒绝「局部修复尚无通过局部证据就执行全局」与「同一修复轮次第二次全局」；`defectAction(fix)` 校验并存储影响面（local 必须有非空 `affectedTests`；open/fixed 均可再次 fix 刷新 `fixedAt` 开启新一轮）；`evidenceScope`/`targetCovers`/`defectRegressionLayeredBlocker`（局部：通过 targeted 覆盖 `linkedCase`+`affectedTests` 且 exit 0、当前指纹、≥fixedAt，之后唯一一次通过的全局证据；全局：通过全局证据即可；同轮 >1 全局证据拒绝）；`defectRegressionBlocker` 保留旧单证据签名并转发分层判定。
  - `src/service/create.ts`：`autoDetectCommands` 识别 `test:targeted`/`test:affected` 生成 `targeted` 槽位（`npm run test:targeted -- {targets}`）。
  - `index.js`：`req_config.commands.targeted`、`req_verify` 的 `scope`/`targets`/`defectId`（`names` 可省略）、`req_defect` 的 `impactScope`/`affectedTests`/`impactAnalysis` 及描述。
  - `src/constants.ts`（test-report 模板 §9「缺陷回归验证」、测试清单 TS-19、简报/范围 `TS-01..TS-19`）、`src/service/common.ts`、`roles.js`（开发/测试/代码评审指令与 persona 同步缺陷分层与评审范围）、`README.md`、`docs/SPEC.md`。
- 测试：`test/defect-regression-layering.test.mjs`（1 局部修复仅有全局证据 → 前置校验/verify 阻断；2 局部证据 exit!=0 阻断；3 先局部通过后全局一次通过 → verify 成功；4 顺序颠倒（全局早于局部）前置校验拦截 + 分层判定报错；5 同轮第二次全局 verify 拒绝且注入双全局证据 verify 拒绝；6 全局修复直接全局一次，缺全局阻断；7 再次 fix / 新代码指纹开启新一轮可再执行一次全局；8 局部目标未覆盖 linkedCase → 阻断，补全覆盖后通过；9 局部缺 affectedTests 拒绝、模板/TS-19/CR-17/TR-07/简报断言）。既有 `test/lifecycle.test.mjs` 缺陷回归流程（旧缺陷无 impactScope 按 global）与 `test/rules.test.mjs` 单证据契约保持兼容。

### 13. git 交付产物甄别：过程产物/结果产物不得入 git 历史（含测试证据目录）（P0，2026-12-16 新增）

- 状态：已完成（2026-12-16）
- 问题：需求流程的过程产物（`.requirements/`、`state.json`、`events.jsonl`、评审材料、证据日志、`docs/<需求ID>/` 文档副本、缓存、临时文件、覆盖率输出、生成式测试报告、`*.log`、浏览器/测试证据目录如 `tests/evidence/REQ-*/browser-smoke/*.png`、`smoke_capture.json`、`real_page_results.json`、`edge_fixture_results.txt`）与结果产物（`build/`、`target/`、`obj/`、`dist/`、`out/`、可执行/二进制、安装包/归档等可重建输出）可能被 `git add -A`、基线初始化或文档自动提交带入 git 历史；现有 `CODE_PATHSPEC`/`significantStatus` 只排除了少量路径。
- 实现位置：
  - `src/deliverables.ts`（新增共享分类模块）：`DELIVERABLE_RULES`、`classifyDeliverable`、`isForbiddenDeliverable`、`isAllowedDeliverable`、`DELIVERABLE_PATHSPEC_EXCLUDES`、`DELIVERABLE_IGNORE_PATTERNS`、`deliverableCategoryLabel`。允许入库 = 第一方源码/测试源码/手写构建与配置文件/锁文件与工具链版本固定文件/构建脚本/明确允许文档（README、AGENTS.md、docs/** 等）；过程产物 = `.requirements/`、`.opencode/`、`.codegraph/`、`state.json`/`events.jsonl`/`scope-baseline.json`、`docs/REQ-*/`、`**/evidence/**`（`tests/evidence/**`、`test/evidence/**` 与嵌套证据目录）、`test-results/`、`coverage/`、`htmlcov/`、`.nyc_output/`、`playwright-report/`、`junit*.xml`/`lcov.info`/`coverage.xml`、缓存（`node_modules/` 任意层级、根级 `.rust/`/`vendor/`、`__pycache__/` 等）、临时文件、`*.log`；结果产物 = `dist/`、`build/`、`out/`、`target/`、`obj/` 等目录、可执行/二进制、安装包/归档。规则按目录/位置匹配，**不按 `.png`/`.json` 后缀全局禁用**（`data/golden/**` 等真实资产允许），嵌套 `*/vendor/` 仍按普通代码。
  - `src/git.ts`：`CODE_PATHSPEC` 追加 `DELIVERABLE_PATHSPEC_EXCLUDES`（`:(exclude,glob)…`），改动文件清单、`codeFingerprint`、`testCodeFingerprint`、`diffStat`、`commitSummary`、`codeHead` 均不含证据/产物；`significantStatus` 改用 `--untracked-files=all` 并按分类器忽略（新写入 `tests/evidence` 不使工作区变脏）；`ensureGitWorkspace` 把 `DELIVERABLE_IGNORE_PATTERNS` 追加到 `.git/info/exclude`（不改项目 `.gitignore`），只暂存分类器允许的文件，索引中禁止路径用 `git rm --cached`（保留本地文件），返回 `excluded` 并在 `src/service/create.ts` 输出排除告警；已有仓库/已有提交保持不改动；新增 `auditGitDeliverables(codeDir, baseCommit?)`（用未过滤的全量 `base..HEAD` diff `--diff-filter=ACMR` + `git ls-files` 检查，命中即 blocker，列出路径/类别/规则与 `git rm --cached` 指引；历史已提交产物不自动改写，需人工裁决）。
  - `src/gates.ts`：`canAdvance` 新增 `deliverableAuditGate`，在 `development`、`code_review`、`test_code_review`、`testing`、`ga_analysis`、`ga` 阶段执行 `auditGitDeliverables`。
  - `src/docsync.ts`：`docs/<id>/` 需求文档副本属过程产物，`commitRequirementDocs` 默认返回 `{ skipped: true, warning }` 不产生 `docs(<id>): …` 提交；`syncRequirementDocs` 仍导出本地副本并返回「已导出到本地（过程产物，不提交 git）」；仅显式 `{ allowCommit: true }` opt-in（默认关闭）才走旧提交路径；`docsIndexMarkdown` 文案同步更新。
  - 文档：`README.md`、`docs/SPEC.md`（新增 §4.1 交付产物卫生、§5 文档本地导出）。
- 测试：`test/git-delivery-hygiene.test.mjs`（1 预置 dist/coverage/*.log/tests/evidence/node_modules 初始化基线不含产物且本地保留、工作区干净、info/exclude 生效；2 新写 tests/evidence 指纹/head/changedFiles 不变且 git 查询忽略；3 分支 diff 含 evidence/dist 被 audit 与 canAdvance 阻断并列出；4 被追踪 evidence 阻断并提示 `git rm --cached`，移出索引后通过；5 源码/测试/锁文件/构建脚本/README/docs/SPEC/data golden/嵌套 vendor 不被误判；6 docsync 默认无 docs 提交、显式 opt-in 才提交）；同步按新契约更新 `test/plugin.test.mjs` 与 `test/lifecycle.test.mjs` 中旧的文档自动提交断言（`test/cache-pathspec.test.mjs` 等既有测试保持通过）。

## P1

### 9. 引用 IMP-0031~IMP-0039 等已归档改进项，逐项落实到插件代码/模板

- 状态：已完成（2026-12-16）：映射表中 accepted 条目均已落地或注明部分完成/关联；IMP-0038 剩余项（缺陷修复 NFR 证据、测试脚本进程清收与泄漏检查）已完成；IMP-0045 已由第 10 项落地。
- 请先读 `improvements/index.json`（accepted 条目）并补一份「归档改进项 → 插件修复动作 → 状态」映射表，至少覆盖：裁决自由文本、基线截断、可机械校验的追溯/格式预检、设计新增基线外约束、验收口径边界、非阻塞观察结构化承接、声明的模式/接口未接线到测试设计才暴露、缺陷修复未按影响面重验、基线验证命令未前置确认。
- 其中与本次强相关的 IMP-0037（接口未接线到测试阶段才暴露）应合并/落入上面第 1、4 条的门禁。
- `improvements/index.json` 归档只作索引，不能替代本 TODO 的落地状态。

#### 归档改进项 → 插件修复动作 → 状态（当前映射表）

| 归档项 | 归档标题（简） | 归档状态 | 插件修复动作（待落地） | 落地状态 |
|---|---|---|---|---|
| IMP-0031 | 人工裁决自由文本关键词驱动状态迁移 | accepted | 结构化动作字段/独立取消入口驱动状态迁移，禁止自由文本正则匹配；补回归测试（见第 7 条） | 已完成（2026-12-16，见第 7 条） |
| IMP-0032 | 基线冻结只解析首张表导致静默截断 | accepted | 基线解析收集全部区段/表格，声明条数 vs 解析条数一致性校验，不一致阻断（见第 8 条） | 已完成（2026-12-16，见第 8 条） |
| IMP-0024（含 IMP-0033） | 可机械校验的追溯与格式预检 | accepted（0033 已并入 0024） | 提交前校验器自动做 REQ/FP/TP/TC 全覆盖、无孤儿、计数复算与编号格式检查；与第 1、5 条协同 | 已完成（2026-12-16，见第 1、5 条）：test-plan 校验器实现全覆盖/孤儿/重复/覆盖计数复算/3 位编号格式 error，设计件注册表提取同样校验非法/重复 ID 与孤儿引用；第 5 条设计文件与实现/测试对账见第 5 条 |
| IMP-0017（含 IMP-0034） | 设计新增基线外约束、悬置口径带入下游 | accepted（0034 已并入 0017） | 设计模板强制“继承自基线”与“新增/待定”分区；新增约束须标来源或发起澄清；悬置项非零须升级裁决，不得带入下游 | 已完成（2026-12-16）：design-p1/p2/simple-design 模板新增「约束继承与新增」分区表；`checkConstraintInheritance` 校验缺分区/分类非法/新增无来源（须 REQ/ANG/Q-/ESC-/澄清/提出人确认/基线文档等）/待定未获 resolved 升级接受（acceptedItems 或 decision 明确且来源注明 ESC-xxx）→ error；检查项 P1-13/P2-13/SM-13；单元测试 test/constraint-inheritance.test.mjs |
| IMP-0021（含 IMP-0035） | 验收口径边界语义需在澄清阶段写死 | accepted（0035 已并入 0021） | 澄清模板增加可验证语义字段组（判定入口、边界条件、反证条件、阈值归属）；提交校验对不可判定条目阻断；评审清单对齐 | 已完成（2026-12-16）：clarification/simple-design 模板新增「验收口径语义」强制章节与表（REQ | 判定入口 | 边界条件 | 反证条件 | 阈值归属）；`checkAcceptanceSemantics` 对缺章节/缺 REQ 行/缺列/占位（无/待定/TBD/视情况等）→ error，两种模式同源校验；检查项 CL-16/SM-14；单元测试 test/acceptance-semantics.test.mjs |
| IMP-0036 | 非阻塞评审观察缺少结构化承接 | accepted | 意见表支持低优先级非阻塞观察条目，带负责人/阶段/状态/处置结论；阶段推进门禁校验其已处置 | 已完成（2026-12-16）：`Observation` 类型（stage/ownerRole/ownerStage/status/disposition/raisedBy）挂到 ReviewCycle/ReviewSubmission；`req_review_submit` 支持 observations[]；新增 `req_finding(action="dispose", observationId=OBS-xxx, note=...)` 由负责人或主控记录处置结论；评审材料/评审文档/status 展示观察；`canAdvance` 拦截未处置观察但评审批准本身不受影响；单元测试 test/review-observations.test.mjs |
| IMP-0037 | 声明的模式/接口未接线到测试设计才暴露 | accepted | 合并落入第 1、4 条门禁：声明项枚举与代码引用比对、入口可达性检查、字段生产—传输—消费链路断言；代码评审必查端到端验证 | 已完成（2026-12-16，见第 1、3、4、5 条）：设计条目枚举（REQ/FP/TP/MOD/IF/WB/DTC/契约项/UI）、存在性/负向测试、契约生产—传输—消费接线矩阵与 TS-17/TS-18/CR-14/CR-15/TR-06 已落地；真实入口可达性由 smoke（GET 页面+静态资源+浏览器渲染/交互）强制执行；声明项与实现/测试的比对由第 5 条设计声明文件对账（`file:<path>`）+ 注册表驱动测试覆盖完成；未单独引入 AST 级符号引用静态分析，声明文件/元素映射对账为当前口径 |
| IMP-0038 | 缺陷修复未按影响面重验全套验证 | accepted | 缺陷闭环（fix→verify）强制按影响面重跑全套验证；触及执行路径的修复要求 NFR 证据；测试脚本加进程清收与泄漏检查 | 已完成（2026-12-16，含第 12 条分层回归）：第 12 条缺陷回归分层保持不变；剩余项落地——`req_defect(action="fix", touchesExecutionPath=true, impactAnalysis=...)` 或缺省时需求存在 NFR 指标 → `req_defect(action="verify")` 前必须有当前代码指纹下通过、修复后的 `nfr` 证据（`defectNfrEvidenceBlocker`，缺失/失败/过期/早于修复均阻断）；test-plan 新增 §12「进程清收与泄漏检查」、test-report 新增 §10 同名章节并校验子进程/端口/临时文件清理与无残留断言；检查项 TS-19 补充 NFR 证据、新增 TS-20；单元测试 test/defect-nfr-evidence.test.mjs |
| IMP-0027（含 IMP-0039） | 基线验证命令可行性与预期结果未前置确认 | accepted（0039 已并入 0027） | 开发启动前做验证配置自检（命令可解析、依赖就绪、基线失败结果标注预期/配置错误）；门禁区分“基线分诊已完成”与“变更后全绿” | 已完成（2026-12-16）：新增 `src/config-check.ts` 验证命令自检（已知槽位、非空、单行/引号配对、可执行工具解析）；`req_config` 非法命令即拒绝，`req_dev_start` 要求 build/unit/functional 齐全并复检；`RequirementState.baselineTriage {completed, configOk, failures[{name,exitCode,expected,reason}]}`，`req_dev_start(baselineExpectedFailures=[...], baselineReason="...")` 标注预期失败/配置错误，未标注 → completed=false、不置 developmentStartedAt、development 门禁阻断并提示重试；旧 state 无字段按未分诊阻断；变更后仍只认非 baseline 的当前指纹全绿证据；单元测试 test/baseline-triage.test.mjs |
| IMP-0040 | 界面交付断言只检查源码存在性 | accepted | 三层界面冒烟门禁：真实服务资源校验、设计清单文件核对、无头浏览器渲染与交互（见第 3 条） | 已完成（2026-12-16，见第 3 条）：`smoke` 命令槽位 + `SMOKE_HTTP_OK`/逐资源 `SMOKE_ASSET_OK`/`SMOKE_ASSETS_OK`/`SMOKE_BROWSER_OK` 协议 + 无浏览器须 `acceptedItems` 接受 `smoke:browser` 的 development/code_review/test_code_review/testing/GA 门禁；设计清单文件核对见第 5 条 |
| IMP-0041 | 契约字段只在纯函数单测中验证 | accepted | 生产端→传输帧→前端消费端链路断言；设计字段/界面元素到测试的映射，缺失即失败（见第 4 条） | 已完成（2026-12-16，见第 4 条） |
| IMP-0042 | 设计列出的界面文件与结构未与交付物对账 | accepted | 从设计清单生成必需文件与结构检查，缺失须显式登记获批（见第 5 条） | 已完成（2026-12-16，见第 5 条）：注册表抽取 MOD 路径/映射文件/交付文件清单为必需交付文件，`reconcile.ts` 在 development/code_review/test_design/test_code_review/testing/ga_analysis 门禁检查存在且非空；缺失须 `acceptedItems` 接受 `file:<path>` 或经变更流程改写设计，否则阻断 |
| IMP-0043 | 用户体验验证留作人工走查却未执行 | accepted | 真实入口冒烟列为界面类交付必经门禁与证据；未自动化风险逐条转 `req_escalate`（见第 3、6 条） | 已完成（2026-12-16，见第 3、6 条）：第 6 条未自动化/人工走查/无法测量风险逐条转 `req_escalate` 并由 `acceptedItems` 结构化真人接受、否则阻断 testing/ga_analysis/评审与 GA 文档；第 3 条真实入口/浏览器冒烟门禁（smoke 证据 + 无浏览器须真人接受 `smoke:browser`）已落地 |
| IMP-0044 | 迟到的连接关闭事件覆盖终态 | accepted | 题面为通用模板建议：终态入口守卫 + 状态迁移表 + 单元测试覆盖迟到/重复事件；真实连接层冒烟纳入回归（本需求相关条目，待落到模板/测试清单） | 已完成（2026-12-16）：design-p2 §7 与 simple-design §5.2 状态设计模板强制终态入口守卫、状态迁移表与迟到/重复/乱序事件（连接关闭/异步回调/超时定时器）单元测试；test-plan 新增 §13「异步生命周期与终态守卫」、test-report 新增 §11 同名章节；`validateTestPlan` 对命中连接/会话/异步生命周期的设计要求存在覆盖迟到/重复/乱序+终态守卫的 TC（缺则 error，且该章节不得写「不适用」）；检查项 TS-21；真实连接层冒烟纳入回归的口径写入模板/检查项（不做 AST 分析）；单元测试 test/async-lifecycle-terminal.test.mjs |
| IMP-0045 | 生成代码仓工具链/依赖构建期下载与缓存治理 | accepted | 与第 10 项同一主题：源码/缓存边界、锁定可复现版本、根 build/ 脚本与缓存清理、网络边界、忽略规则与文档；落入设计/开发/AGENTS 模板、校验器、CR-18/TS-22、分类器 | 已完成（2026-12-16，见第 10 条）：design-p2 §15 / simple-design §14 / dev-report §8（缺章节/占位/缺五类要素 error）/ AGENTS.md §7；角色指令与 persona 同步；根 build/ 脚本入库、嵌套 */build/ 与 .toolchain//.venv 缓存排除 |

### 10. 生成代码仓时落实依赖/工具链构建原则（模板/角色指令）

- 状态：已完成（2026-12-16）
- 需求：插件为需求生成/初始化代码仓时，默认按以下构建原则写入模板、角色简报与文档：
  - 区分自研源码与可重建依赖/工具链缓存：自研源码必须纳入版本库；有官方来源的依赖与工具链在构建阶段下载，本地缓存可复用但不持久化入库；工具链/缓存目录只留本地并按忽略规则处理（移出 git 索引而不是删本地缓存）；
  - 锁定可复现版本：依赖锁文件入库、git 依赖固定提交或标签、工具链固定版本文件；
  - 在仓库根目录建立构建脚本目录集中存放构建相关脚本，并提供缓存清理命令；
  - 明确构建阶段需要网络的边界；运行时是否依赖网络单独说明；
  - 同步生成/更新构建与开发文档、仓库忽略规则；把上述检查加入生成模板与评审/测试检查项。
- 目标位置：`src/constants.ts`、`src/service/common.ts`、`roles.js`、代码仓初始化/生成相关服务与模板、`README.md`/docs。
- 相关通用改进项：IMP-0045（已落地）。
- 实现位置：
  - `src/constants.ts`：新增 `BUILD_TOOLCHAIN_DESIGN_TEMPLATE` 被 `design-p2` §15「构建与工具链」与 `simple-design` §14「构建与工具链」共用（源码 vs 缓存边界、依赖锁文件/git 依赖固定/工具链固定版本文件、根 `build/` 脚本与 `-Clean` 缓存清理、构建阶段/运行时网络边界、忽略规则与文档更新）；`dev-report` 新增 §8「构建与工具链」（8.1～8.5）；`agents-guide` 新增 §7「构建与工具链约定」（原「本次变更影响」顺延 §8）；`CHECKLISTS` 新增 **CR-18**（code-review）与 **TS-22**（test）；新增 `BUILD_TOOLCHAIN_DEVELOPMENT_BRIEF` 注入标准/简易 `development` 简报，`design_p2`/`simple_design`/`design_p2_review`/`simple_review`/`code_review`/`test_design`/`testing` 及简易 `test_design` 简报同步；`TEST_THINKING_FRAMEWORK_BRIEF` 范围改为 `TS-01..TS-22`，代码评审简报范围 `CR-01..CR-18`。
  - `src/validation.ts`：新增 `checkBuildToolchainSection` 与 `BUILD_TOOLCHAIN_ELEMENTS` 共享五类要素校验（缺章节/空/占位/缺关键要素 → error；只用正文列表/表格做证据，排除标题与 `>` 引用行；源码条目要求「自研源码/第一方源码/业务源码」或同一行「源码+入库/版本库/版本控制」）；接入 `validateDevReport`（缺 `## 8. 构建与工具链` → `缺少章节：8. 构建与工具链`）、`validateSimpleDesign`（§14）、`validateP2`（§15）、`validateAgentsGuide`（§7 约定）。
  - `src/service/common.ts`、`roles.js`：`req-developer` / `req-designer-p2` / `req-tester` / `req-code-reviewer` 的指令与 persona 同步构建与工具链原则、§8/§14/§15、`git rm --cached`、锁文件/版本固定、`build/` 与 `-Clean`、网络边界、忽略规则与文档、CR-18/TS-22；重跑 `scripts/gen-patch.mjs` 更新 `cordis.patch.yml`。
  - `src/deliverables.ts`：根 `build/**` 归 `script` 允许入库；`output.build-dirs` 的 build 规则改为 `*/**/build/**`（glob）与 `*/**/build/`（ignore），嵌套 build 输出仍禁止、根 `build/` 脚本不被忽略；缓存规则增加 `.toolchain/`、`.venv/`；`src/review-scope.ts` 将 `.toolchain`/`.venv` 计入第三方缓存排除类别。
  - `README.md`、`docs/SPEC.md`：补充构建与工具链原则、模板/校验口径、分类器/忽略规则、范围文字 `CR-01..CR-18` / `TS-01..TS-22`。
- 测试：`test/build-toolchain-principles.test.mjs`（设计/开发/AGENTS 模板含章节与要素；dev-report 缺章节/占位/五类要素逐项缺失 error、完整模板与表格形式通过；simple-design/design-p2/AGENTS 缺章节/占位/关键要素 error）、`test/build-toolchain-guidance.test.mjs`（CR-18/TS-22 两种执行模式检查清单与简报/persona/角色简报同步）、`test/build-toolchain-deliverables.test.mjs`（根 `build/` 脚本、锁文件 `.nvmrc` 入基线，嵌套 `*/build/` 与 `node_modules/.toolchain/.venv/dist` 留本地不入索引且被忽略、根 `build/` 脚本不被忽略）；同步更新既有夹具（`test/fixtures.mjs` 新增 `buildToolchainFixture`，`gate-fixtures.mjs`、`lifecycle`、`simple-mode-handoff`、`simple-mode-p0`、`audit-followup`、`rules`、`dev-architecture` 的 dev-report/p2/AGENTS 夹具补章节，`lifecycle` 代码评审清单加 CR-18、`audit-followup` 清单数量 18、`dev-architecture`/`test-design-framework` 范围断言更新）。

## 备注

- 已有相关归档改进项：IMP-0031~IMP-0045（见 `improvements/index.json`）；其中 IMP-0045 已由第 10 项落地。
- `improvements/index.json` 中 accepted 仅表示该通用改进项已被归档采纳，**不代表已在插件代码/模板中实现**；每个条目的实际落地状态以本表为准。
- 记录日期：2026-12-15。
