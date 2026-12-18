# 插件待修事项

> 来源：REQ-20261214-001 使用反馈与排查（2026-12-15）。这些是插件自身需要修复/增强的地方；已归档的通用改进项在 `improvements/index.json`，但归档不等于已落地，修复后请回查本表。
>
> **用户已确认的决策（2026-12-18，写入 TODO 第 0 波与后续波次）**：
> - 新规则适用于**新建需求**（强制）；**在途旧需求**保持 legacy 兼容 + warning，并提供显式迁移与 `workflowVersion` 标记。
> - 热修（hotfix）流程改为 `testing → ga_analysis`（按建议执行）。
> - 允许增加**开发期依赖**（`typescript`、`@types/node` 等，锁定在 devDependencies/package-lock.json）；**运行时保持零依赖**。
> - H3 实验起按新规则执行，go/no-go 由评审人确认。
> - 5 波全部执行完成后 push 远端。
>
> **2026-12-18 第 0 波（TODO 20/21/22/39/41/42/43）已完成**：OPT-02 错误码体系、OPT-03 单一来源生成、OPT-04 类型检查与 CI、删除 allowCommit 文档提交 opt-in、A5 低危清理、评审材料分页校验、改进项与预设缓存小问题；详见各条「状态/实现位置/测试」。
>
> **2026-12-18 第 1 波 B 组（TODO 33/34/35/36/37）已完成**：评审/测试/GA 交付完整性与可见性（构建脚本/配置/锁文件纳入评审范围与失效指纹、分支/干净/HEAD 出口校验、evidence gitHead/gitBranch/dirty）、评审范围与缺陷证据准确性（设计注册表错误 fail-closed、targetCovers 精确匹配、全局证据白名单、scope/names 兼容性）、结构化接受匹配与约束升级绑定（`src/escalation-match.ts` 单一匹配器、`接受项键`/`acceptedItemKeys`、模板/检查项/生成物同步）、交付物审计范围与根 build/ 放行（`auditGitDeliverables` 默认范围化 + `req_doctor --full` 全仓明细、根 build 仅脚本白名单）、非阻塞观察 ownerStage 承接语义；详见各条「状态/实现位置/测试」。
>
> 说明：记录日期 2026-12-15。**2026-12-16 已完成第 1、2、3、4、5、6、7、8、9、10、11、12、13 项**（测试设计来自设计条目注册表、界面类需求的示意图/元素清单/线框/状态矩阵/元素映射/交付文件清单、界面类交付真实入口 smoke 证据、契约生产—传输—消费接线校验、设计与实现/测试对账、未自动化/人工走查风险结构化真人接受、人工裁决结构化动作、基线表格全量解析与声明条数校验、归档改进项逐项落地、生成代码仓的依赖/工具链构建原则、按阶段评审检视范围与排除清单、缺陷回归分层 targeted/全局一次、git 交付产物甄别）；**当前新增第 14～18 项（缺陷修复流程轻量化优化）待修**；**2026-12-18 新增第 19～30 项（插件整体优化建议）已完成设计、待实施**；**2026-12-18 第三轮评审（A/E/F）与引申问题已纳入第 31～43 项待修；设计文档已按 F1～F10 修订**；**2026-12-18 新增第 44～49 项（测试设计隔离与设计驱动补强）已完成设计、待实施，设计见 `docs/2026-12-18-test-design-isolation-design.md`**；**2026-12-18 新增第 50 项（NFR 零适用必须可挑战，承接第三轮 H3）已完成设计、待实施，设计见 `docs/2026-12-18-nfr-applicability-challenge-design.md`**；**2026-12-18 第三轮 H/I 剩余条目已按评估结论纳入第 51～64 项（已设计待实施，设计见 `docs/2026-12-18-nfr-test-evidence-design.md`）；H3→第50项、I5→第44～49项、I2→并入第34项**；**2026-12-18 第三轮 J/K/L/M 剩余条目已按评估结论纳入第 65～87 项（已设计待实施，设计见 `docs/2026-12-18-role-flow-clarification-design.md` 与 `docs/2026-12-18-design-implementation-consistency-design.md`）；J8 并入第 33 项；J/K/L/M 回复见 third-review-todo.md §O**；**2026-12-18 新增第 88～91 项（机器校验协议可见性与格式返工优化）已完成设计、待实施，设计见 `docs/2026-12-18-author-visible-protocol-design.md`**；**2026-12-18 新增第 92～94 项（效率提升补充：外部证据刷新交接、命令可执行解析、基线后置目标）已完成设计待实施，设计见 `docs/2026-12-18-efficiency-followup-design.md`；指纹强绑定非行为变更重验已并入第 91 项；第 29 项补充忽略规则初始化/迁移，第 35 项补充结构化升级引用**；**2026-12-18 最新评审修订：I5 改为现有 `req-tester` 的隔离 assignment（不新增角色/预设）、K11 增加语义变化分类、H3 保留已确认口径并增加独立成本评估前置、J1 改为先建结构化事实来源；设计文档已同步修订**。已归档改进项的实际落地状态以本表为准。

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
- 2026-12-18 评审补强（第三轮 I5/I8/I1/I6/I7/E4）：第 1 项已完成部分**必要但不充分**——设计注册表 + 覆盖矩阵 + 存在性/负向测试 + 契约接线 + 计划 vs 实际 + 结构化接受解决了“设计条目有没有被提到/被测到”，但不能证明**测试是在看到实现之前、仅依据设计形成的**：(a) 测试设计阶段作者仍是 `req-tester`（`engineer` 能力面，可读源码/dev-report/git diff/证据），`src/service/common.ts` 指令还明确“可以先看全部材料”，且 `test_design` 位于 `code_review` 之后；(b) `validateTestPlan` 的覆盖/存在性/契约检查主要校验 ID 引用与单元格长度 ≥2，不校验 oracle 是否具体可判定，也不阻止“通过/正常/符合预期”等占位表达；(c) 设计注册表没有 NFR/验收口径语义/状态迁移/异常边界等可测试语义（NFR-ID 衔接 H2）；(d) 没有测试计划冻结时点，`test_code_review` 只校验当前哈希，同一测试者看实现后再写计划不可发现；(e) test-plan 的 TC 与测试代码/执行结果没有稳定身份映射（test-report 的 EV 只查编号格式；TC 覆盖身份见 I1/I6）；(f) 评审 checklist 没有“测试来自设计/非实现镜像/未弱化冻结 TC”专条，模板没有设计依据/正反向 oracle 字段。上述不足由**第 44～49 项**承接（复用现有 `req-tester` 的隔离 assignment 与设计侧材料、设计驱动测试点目录与强 oracle、测试计划冻结与实现分离、TC 身份贯穿代码与证据、评审/模板/检查项补强、可选左移），设计见 `docs/2026-12-18-test-design-isolation-design.md`；2026-12-18 最新评审修订：不新增角色/预设，改为现有 `req-tester` 的隔离 assignment（须由 Host assignment-scoped 工具收口或隔离沙箱强制，不可验证时 fail-closed）；本项既有实现全部保留并作为其基础（覆盖矩阵/存在性/契约/计划 vs 实际/结构化接受不重做）。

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

## 缺陷修复流程优化（2026-12-18 新增，待修）

### 14. 取消每缺陷强制全局验证，改为批次级全局（P1，2026-12-18 新增）

- 状态：已完成（2026-12-19，第 4 波）。实现位置：`src/change-batch.ts`（批次模型/`joinableDefectBatch`/`recordBatchGlobalEvidence`/`batchGlobalState`/`batchGlobalEvidenceBlockers`）、`src/service/dev.ts`（`defectRegressionLayeredBlocker`/`globalVerifyPreflightBlocker`/`defectRequiresNfrEvidence` 接受 policy 参数；缺陷 verify 记 `localVerifiedAt`/`batchGlobalVerifiedAt`；`req_verify` 全局证据绑定 `batchId/coveredDefects/fingerprint` 并完成批次）、`src/service/review.ts` 入口、`src/gates.ts`（testing/ga_analysis 批次全局出口检查）。默认策略 `strict` 保持旧行为；`balanced`/`light` 下局部非 blocker verify 仅需当前指纹 targeted 证据，批次全局一次；F7 语义（未完成全局批次合并新 fix、完成后新 fix 开新批、指纹变化旧证据失效但不改批次 ID）已实现。测试：`test/wave4-change-batch-policy.test.mjs`（策略授权、balanced 局部 targeted→批次全局一次、多缺陷共享、完成后新批、全局证据校验、指纹失效）。边界：默认仍 `strict`；完整评审/测试流程集成未新增。
- 问题：当前 `src/service/dev.ts` 的 `defectRegressionLayeredBlocker` 对局部修复也要求在 targeted 后执行一次全局验证；`globalVerifyPreflightBlocker` 还在同一缺陷轮次拒绝第二次全局运行；每个缺陷各自触发全量，且与 testing 出口门禁已有的全局证据要求重复，缺陷修复成本过高。
- 修复要求：
  - 局部修复的 `req_defect(action="verify")` 只要求：修复后当前代码指纹、覆盖缺陷 `linkedCase` 与 `affectedTests` 的通过 targeted 证据；不再要求 verify 前存在全局证据。
  - 引入修复批次（fixBatch / regressionBatch）模型并统一批次语义（第三轮评审 F7）：存在未完成全局验证的开放缺陷批次时，新 fix 加入同一批次；批次全局完成后新 fix 才开启新批次；同一批修复共享一次全局验证——批次内全部局部 targeted 通过后执行一次 global，全局证据必须绑定其覆盖的缺陷集合与最终代码指纹；缺陷状态须区分「局部已验证」（targeted 通过）与「批次全局完成」（所属批次全局证据覆盖该缺陷且指纹匹配）。
  - 后续代码指纹变化使旧 targeted/global 证据失效，但不必改变批次 ID；同一批次全局失败后重新 fix 仍留在该批次，待 targeted 再次通过后再执行一次全局，不重复刷全量；多个缺陷各自 targeted 通过后可共享一次全局，避免单缺陷轮次互卡。
  - testing 退出/GA 前仍要求当前代码指纹下通过的批次全局证据（保留/升级现有 testing 出口全量检查）。
  - 全局/共享契约修复、blocker 等高风险修复按第 15 项策略处理，不能借本项降级。
- 目标位置：`src/service/dev.ts`（`defectRegressionLayeredBlocker` / `globalVerifyPreflightBlocker` / `defectAction`）、`src/types.ts`（批次与证据字段）、`src/gates.ts`（testing / GA 出口证据）、`src/constants.ts`（TS-19 与模板/简报）、`roles.js`、`README.md`、`docs/SPEC.md`。
- 验收/测试：局部缺陷仅 targeted 可 verify；testing 退出前缺全局证据仍阻断；批次内多缺陷只跑一次全局；未完成全局的批次内新 fix 并入同一批次，批次全局完成后新 fix 开新批次；全局证据记录覆盖缺陷集合与最终代码指纹；缺陷状态区分「局部已验证」与「批次全局完成」；targeted 失败仍阻断；全局失败后修复可再跑一次；新指纹使旧 targeted/global 证据失效但批次 ID 不变；同步回归测试与既有测试。

### 15. 缺陷回归按影响面/严重级别分层，收窄 NFR 与 smoke 触发（P1，2026-12-18 新增）

- 状态：部分完成（2026-12-19，第 4 波）。实现位置：`src/service/dev.ts`（`defectRequiresNfrEvidence(state, defect, policy)`：strict=旧行为；非 strict 按执行路径/显式 affectedNfrIds/否定语境感知的影响分析触发，缺分析/无法判定默认需要 NFR；`verify` 接收测试独立确认 `executionPathConfirmed` 并记录 `executionPathConfirmedBy/At`；局部带具体非执行路径影响分析可豁免；blocker 保留严格全套）、`src/change-batch.ts`（`reworkRequirement` 按影响面/严重级别分层：local=targated-only、global=scoped-reverify、blocker=full-rework；`executionPathHitText` 否定语境；`requiresSmokeFromDefect` 按本缺陷 changedFiles 的前端/静态资源或页面消费契约（api/route/controller/template/view/...）触发 smoke）、`src/defect-impact.ts`（记录 `changedFiles`）。测试：`test/wave4-change-batch-policy.test.mjs`（NFR 收窄正反例、返工矩阵含 blocker 不走轻量）。边界/剩余：非 strict 档位的 `defectRequiresNfrEvidence` 对局部但未提供影响分析的缺陷仍默认需要 NFR（F6 保守）；smoke 触发基于本缺陷 `changedFiles` 路径启发式（无 AST/页面消费契约解析），非 strict 下每缺陷 smoke 不再强制但界面类需求 testing/GA 出口仍强制；`reworkRequirement` 的 smoke/nfr 命令作为建议未在 verify 前强制单独拦截（nfr 在 defect verify 拦截，smoke 由 testing 出口拦截）。
- 问题：`defectRequiresNfrEvidence` 只要需求存在任一 NFR 指标就要求缺陷修复后跑 nfr 证据，文案/样式/无关局部逻辑修复也触发重验证；所有缺陷同一标准，缺少风险分级。
- 修复要求（分层策略）：
  - 局部（单模块、不触碰契约/共享状态/构建配置）：复现用例 + 受影响测试 targeted；不需要每缺陷全局、NFR、smoke、重审文档。
  - 全局/共享契约/状态机/构建配置：targeted 覆盖关联测试 + 批次全局一次；必要时评审修复 diff。
  - 触及性能/执行路径/热路径（`touchesExecutionPath=true` 或影响面分析命中）：上述 + 当前指纹下通过的 nfr 证据。`touchesExecutionPath` 不得仅凭开发自报：无法判定或影响面分析不确定时默认需要 NFR 证据，并要求独立角色（测试/评审）确认，不得只信布尔值（第三轮评审 F6）。
  - blocker/高风险：保留严格全套检查（可按影响面 + 严重级别配置）。
  - NFR 触发收窄为 `touchesExecutionPath` 或影响面/diff 命中执行路径，不再因“需求有任一 NFR 指标”触发；无法判定或影响面分析不确定时默认需要 NFR 证据并由独立角色确认（见上）。
  - smoke 可取消“每缺陷都跑”：仅修复 diff 真正触及前端/静态资源时按缺陷触发；但界面类需求在 testing/GA 出口仍必须要求当前代码指纹下通过的 smoke 证据；后端变更命中页面消费契约（服务端模板/数据帧/接口字段被前端消费）时也必须触发 smoke；仅文档或与页面无关的后端修复不触发（第三轮评审 F6）。
  - 无法可靠判定局部时保守归为全局，不放开高危路径（保留 blocker 严格全套）。
- 目标位置：`src/service/dev.ts`、`src/types.ts`、`src/gates.ts`、`src/smoke.ts` / `src/reconcile.ts` 调用条件、`src/constants.ts`（检查项/模板/简报）、`src/service/common.ts`、`roles.js`、`README.md`、`docs/SPEC.md`。
- 验收/测试：局部缺陷不要求 nfr/smoke；`touchesExecutionPath` 必 nfr 且不得仅凭开发自报（无法判定时默认需要 NFR 并由独立角色确认）；前端文件改动或后端变更命中页面消费契约触发 smoke；界面类需求 testing/GA 出口须有当前指纹 smoke 证据；全局/契约/blocker 不能走轻量通道；无法判定归全局。

### 16. 自动推导缺陷影响面与受影响测试，轻量修复回合（P2，2026-12-18 新增）

- 状态：部分完成（2026-12-19，第 4 波）。实现位置：`src/defect-impact.ts`（`captureCodeSnapshot/diffCodeSnapshots/saveDefectSnapshot/loadDefectSnapshot/suggestAffectedTests/deriveDefectImpact`；缺陷 add 时保存独立基线快照于过程目录，fix 时以本缺陷前后快照独立 diff 推导 `impactSuggestion`，排除过程产物路径；单模块/非契约/共享状态/构建配置/入口/非 blocker/测试可交叉确认才建议 local；blocker/契约/共享状态/构建配置/跨模块/无 diff/无法确认测试→global）、`src/service/dev.ts`（fix 保存 `impactSuggestion`/`changedFiles`，`confirmImpact=true` 或显式 `impactScope`/`affectedTests` 才确认 local 并记录 `impactConfirmedBy/At`，默认仍 global；verify 也可确认开发留下的 local 建议；局部 targeted 默认从 linkedCase/测试引用交叉建议 `affectedTests` 并在确认后采用）、`index.js`（`confirmImpact` 参数）、`src/service/common.ts`/`req_brief(batchId)` 批次上下文。测试：`test/wave4-change-batch-policy.test.mjs`（独立 diff 非累计、仅建议不自动生效、confirm 后 local、blocker/共享契约/无 diff 归 global）。边界/剩余：受影响测试结合 TC 映射、测试文件 import/引用与 diff，未做 AST 级调用图；轻量修复回合仅提供批次简报/确认与既有 `req_defect`/`req_verify` 批量入口，未新增独立的「一次调度多缺陷」服务/工具（测试可用同一批次顺序 add/fix/verify，`req_brief(batchId)` 提供上下文）；人工 `impactAnalysis` 在整体不确定/全局时仍按既有规则可填。
- 问题：`req_defect(fix)` 需手工填写 `impactScope`/`affectedTests`/`impactAnalysis`；tester→developer→tester 多角色往返、主控多次调度和简报，固定成本高。
- 修复要求：
  - 自动推导必须使用本缺陷修复前后提交/工作区快照的独立 diff（第三轮评审 F5），不得用 `base..HEAD` 累计 diff；自动结果只能作为建议，`local` 必须由开发/测试确认；无法证明影响面时归 `global`。
  - 自动推导参考测试计划映射、导入/调用依赖与 diff 生成 `affectedTests` 建议；`linkedCase` 默认缺陷复现用例目标；blocker、契约、共享状态、构建配置不得自动降档（只能 `global`）；`affectedTests` 需结合测试计划映射、导入/调用依赖和最终 targeted 结果交叉确认。
  - 只有推导不确定或全局影响时才要求人工填写 `impactAnalysis`；保留人工覆盖能力。
  - 提供缺陷修复回合简报/批处理入口：一次下发角色所需上下文，减少每缺陷重新 brief 与主控往返；developer 修复 + 局部回归可连续执行，tester 一次验证多个已修缺陷。
  - 保持角色边界不变（add/fix/verify 的角色权限不绕过）。
- 目标位置：`src/service/dev.ts`、test-plan/注册表解析、`req_defect`/`req_verify` schema（`index.js`）、`src/service/common.ts`、`src/constants.ts`、`roles.js`。
- 验收/测试：按本缺陷独立 diff 自动推导 local/global 与 affectedTests 建议（不得使用 `base..HEAD` 累计 diff）；自动结果不直接生效，`local` 须开发/测试确认；不确定性/blocker/契约/共享状态/构建配置归 global 或触发人工确认；角色权限不绕过；可批量验证多个缺陷。

### 17. 缺陷报告自动生成与轻量重提（P2，2026-12-18 新增）

- 状态：部分完成（2026-12-19，第 4 波）。实现位置：`src/report-render.ts`（`renderDefectRegressionSection` 从 state.defects+state.evidence 单向渲染 §9 与全部非基线证据汇总表，带 version/renderHash/contentHash 自动标记；`applyDefectRegressionSection`；`extractDefectRegressionSection`/`parseDefectSectionMarker`；`defectSectionIntegrityBlockers` 手改 `ERR-ART-023`；`effectiveTestReportForState`；`syncDefectReportState` 语义变化更新 hash/version；`computeDefectRenderHash`）、`src/service/clarify.ts`（v2 提交 test-report 自动注入/替换 §9 并拒手改；记录 `defectReportRender`）、`src/gates.ts`（testing/ga_analysis 校验/证据检查/评审材料统一使用 `effectiveTestReportForState` 且检查手改）、`src/service/review-input.ts`（材料读取自动渲染视图）、`src/store.ts`（`withStateDecision` 同步渲染 hash/version）、`src/validation-cache.ts`（facts 纳入 changeBatches/defectReport* 使缓存按语义失效）、`spec/protocols/artifact.sections.json`（登记自动章节标题）。测试：`test/wave4-change-batch-policy.test.mjs`（自动渲染含全部缺陷/证据、标记、手改被拒、state 变化使 hash/version 变化并使旧报告重新渲染）。边界/剩余：自动区在提交时替换；门禁与评审使用同状态渲染视图，若磁盘报告未重提仍以 state 渲染为准（保守允许状态变化后的旧磁盘报告不阻断，但测试/评审看到的是新渲染）；未新增「只提交变更附录」的独立交付件形态；validation 持久缓存仍默认关闭（接口与 facts 已纳入）。
- 问题：每轮缺陷修复都要重写/重新提交整份 test-report（§9 缺陷回归验证等），testing 门禁每次全量重新校验测试报告与测试计划（覆盖矩阵、契约接线、未覆盖风险、清理、异步终态等）并重复解析大段 Markdown。
- 修复要求：
  - 缺陷回归验证章节由插件从 `state.defects` + `state.evidence` 自动渲染到报告/状态视图；测试角色只在批次结束提交一次汇总或仅提交变更附录，不每缺陷重写整份交付件。
  - 缺陷章节由 state 单向生成并带内容摘要/版本，禁止手改；testing 门禁与评审方必须使用完全相同的渲染结果（第三轮评审 F8）。
  - testing 门禁以结构化状态校验为主；报告/计划校验结果按交付件哈希 + 生成内容摘要缓存，未变化不重复解析。
  - 新增缺陷/证据属于语义变化，必须更新生成内容摘要并使缓存失效，不能因“磁盘报告未改”就认为语义未变；新批次/新证据仅失效相关缓存；report 版本只在语义变化时递增。
- 目标位置：`src/validation.ts`、`src/service/dev.ts`、`src/gates.ts`、`src/store.ts`、`src/service/review-input.ts`、模板与 docs。
- 验收/测试：自动渲染包含全部缺陷/证据；不改报告可完成缺陷闭环并通过 testing 门禁；结构化校验与 Markdown 一致；testing 与评审渲染结果逐字一致；缓存命中不重复校验；新增缺陷/证据即使磁盘报告未改也更新内容摘要并使缓存失效；语义变更触发失效。

### 18. 缺陷策略档位与度量（P3，2026-12-18 新增）

- 状态：已完成（2026-12-19，第 4 波；与 TODO 28 共用 policy/metrics 实现）。实现位置：`src/policy.ts`、`src/service/policy.ts`（`req_policy` show/set；默认 strict；仅 lead；reason≥4；放宽（含首次 strict→balanced/light）必须宿主受信任配置基线或 resolved 且 acceptedItems 精确含 `policy:<新档位>` 的升级（escalationId），否则 `ERR-POL-001`；收紧可直接；同值无事件；`policy.changed` 审计含 from/to/gateFrom/gateTo/escalationId/reason/setBy）、`index.js`（`CONFIG_DEFAULTS.policy='strict'`、`req_policy` schema、非法配置 `ERR-CFG-020`、`req_config` 不暴露 policy）、`src/service/dev.ts`（缺陷函数接受 policy 参数，默认 strict）、`src/metrics.ts`（每缺陷 commands/globalRuns/roleTurns/fixToVerifyMs、门禁失败按 code、阶段耗时/评审轮次/返工/验证次数；写 `.requirements/<id>/metrics.json` 过程产物不入 git）。测试：`test/wave4-change-batch-policy.test.mjs`（默认 strict、非法值/缺 reason/非 lead 拒绝、首次 strict→balanced 无授权拒绝、已有 resolved+acceptedItems 精确 policy:<档位> 放行、仅可收紧、同值无事件、审计字段、度量字段与 metrics.json、gate.blocked）。边界：未在本波切换默认 `balanced`（仍 `strict`，符合修订决策）；`gateProfile` 仅存储/展示，不改变门禁行为；`req_metrics` 未新增独立工具，度量通过 `req_status` 摘要/JSON 块与 `metrics.json` 提供。
- 修复要求：
  - 插件配置 `defectPolicy: "light" | "balanced" | "strict"`，**默认保持 `strict`（= 当前旧行为）**；默认切 `balanced` 只能在 TODO 18 落地 PR 中显式开启并附回归测试（与已修订的 OPT-10 对齐）。
  - **取消“首次设置”旁路**：任何相对当前有效档位更宽松的设置（包括首次 `strict→balanced`/`strict→light`）必须由受信任的人工配置或已 resolved 且 `acceptedItems` 含 `policy:<档位>` 的人工升级授权；AI/主控不得自行降档，只能收紧；非法值拒绝；配置变更记审计事件。
  - 记录缺陷度量：每缺陷命令执行次数、全局运行次数、角色往返次数、fix→verify 耗时；可查询/汇总且不进入 git（写 state/events）。
  - 回归测试覆盖档位行为（`light`/`balanced` 按第 14～17 项、`strict` 保持当前）、非法值拒绝、首次 strict→balanced/light 无授权被拒、已有 resolved 且 `acceptedItems` 含 `policy:<档位>` 的降档放行、仅可收紧、配置变更可追溯（审计事件字段完整）、度量事件字段正确且不入 git。
- 目标位置：`index.js`、`src/service/create.ts`、`src/types.ts`、`src/store.ts`、事件记录、`README.md`、`docs/SPEC.md`。

## 插件整体优化（2026-12-18 新增，设计已完成，待实施）

> 设计文档：`docs/2026-12-18-plugin-optimization-design.md`（实施级设计，含接口草案、PR 拆分、测试计划与 5 张立即可开工任务卡）。以下第 19～30 项与设计中的 OPT-01～OPT-12 一一对应（19↔OPT-01 … 30↔OPT-12），实施时先读对应 OPT 章节与 `§5` 任务卡。

### 19. OPT-01 结构化交付件与渲染（P0，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 2A-1 组：结构化块/解析/渲染/完整语义深比较/`req_artifact` data+content/生成标记与格式开关已完成；规则单点化 `artifact-rules/*.ts` 抽取未完成，结构化路径仍复用旧 Markdown 校验规则并对 payload↔正文做完整语义一致性校验）
- 实现位置：`src/artifact-schema.ts`（payload 类型/必需字段/形状校验）、`src/artifact-parse.ts`（围栏块解析 `ERR-ART-001..005`、序列化、生成标记 `ERR-ART-009`、稳定语义哈希/深比较）、`src/artifact-legacy-parse.ts`（正文→payload 适配与语义规范化）、`src/artifact-render.ts`（clarification/simple-design/design-p1/design-p2/test-plan/test-report/dev-report/agents-guide/feasibility/hotfix/ga 渲染）、`src/artifact-consistency.ts`（完整语义模型深比较 `ERR-ART-006`、生成标记校验、`artifactFormat`/`artifactLegacyWarning` 策略 `ERR-ART-008/010`）、`src/artifact-format.ts`；`src/validation.ts` `validateArtifact` 结构化双轨入口；`src/service/clarify.ts` `data`/`content`/同传深比较 `ERR-ART-007` + `ArtifactRecord.format/schemaVersion/generated`；`src/design-registry.ts` 优先从结构块 payload 派生；`index.js` `req_artifact` schema 增加 `data`、`content` 可选。模板已给出 `data` 用法文档但未在模板正文放 fenced 示例块（避免既有模板校验测试误解析占位块）。
- 测试：`test/artifact-structured.test.mjs`（解析错误码、各 kind 渲染后旧校验通过且 `parseArtifactMarkdown` 语义 diff 为空、完整语义深比较含 acceptance/assertion/producer、生成标记手改 `ERR-ART-009`、`artifactFormat/artifactLegacyWarning`、`req_artifact` data-only/同传/不一致/缺失 `ERR-ART-007`、设计注册表优先 payload）。
- 剩余：`artifact-rules/*.ts` 把机器校验规则从 `validation.ts` 抽成对模型的纯函数并迁移 `MIGRATED_RULE_DOMAINS`；结构化 payload 的 `buildToolchain`/`design-p1 ui` 等少数展示性字段未做正文↔payload 深比较；`artifactFormat` 目前从 `state.config` 读取，尚未接入插件级配置项。
- 问题/目标：交付件校验只靠 Markdown 表格/正则解析（`src/validation.ts` 约 3400 行），排版一错机器就误判，且模板/校验/注册表各写一遍；改为「人读 Markdown + 机读 `req-artifact` 围栏结构块（`schemaVersion`/`kind`/`payload`）」双轨，为 clarification/design-p1/design-p2/simple-design/test-plan/test-report/dev-report/agents-guide 等定义 payload schema，新增 `src/artifact-schema.ts`、解析器、`renderArtifact(kind,data)` 与 `req_artifact` 的可选 `data` 参数；校验器优先读结构模型，无结构块的旧交付件回退现有 Markdown 解析，行为不变。
- 设计：docs/2026-12-18-plugin-optimization-design.md#opt-01-结构化交付件与渲染（§4.1 OPT-01 结构化交付件与渲染）
- 验收要点：
  1. 结构化 payload 能覆盖 REQ/FP/TP/TC、验收口径语义、约束继承、NFR、UI 元素/映射/交付文件、契约项、覆盖/存在性/接线矩阵、计划 vs 实际、未覆盖升级、缺陷回归、构建工具链等现有机器校验字段；`renderArtifact` 输出也能通过旧校验。
  2. 重复块/坏 JSON/kind 不符/版本不符/与 Markdown ID 不一致均报明确错误（ART-001～ART-007）；`req_artifact({kind,data})` 可直接渲染提交。
  3. 无结构块的旧交付件输出与现状逐字一致；`artifactFormat` 开关可回退；设计注册表优先读结构模型。

### 20. OPT-02 错误码体系（P0，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 0 波）
- 实现位置：
  - `src/issue-codes.ts`（新增）：`ISSUE_CODES` 注册表，170 个 `ERR-<域>-<NNN>` code（`domain`/`severity`/`summary`/`messageKey`），不占用实体 ID 命名空间；`src/issue-messages.ts`（新增）独立 `{name}` 占位文案模板；`src/issues.ts`（新增）`ValidationIssue`、`issue()`、`pushIssue()`、`renderIssueMessage()`。
  - `src/validation.ts`：`ValidationResult.issues?`、`pushIssue` 接入 clarification（章节/验收口径语义/需求行/范围外/技术栈）、feasibility、design-p1/p2/simple-design（章节/表格/构建工具链）、dev-report/AGENTS.md、test-plan/test-report（覆盖矩阵/存在性/契约接线/计划 vs 实际/未覆盖接受/风险升级/进程清收/NFR/结论）；`formatValidation` 输出 `[ERR-CODE] message（location）`，旧结果输出不变。
  - `src/ui-validation.ts`（UI 章节 ERR-UI-*）、`src/smoke.ts`（`analyzeSmokeLog().issues` / `smokeEvidenceIssues()` / 无浏览器 ERR-SMOKE-002）、`src/config-check.ts`（`validateVerificationCommandIssues` 等 ERR-CFG-*）、`src/reconcile.ts`（ERR-DEV-020..023）、`src/git.ts`（`DeliverableAudit.issues` ERR-GIT-001）、`src/review-scope.ts`（ERR-GIT-002..004）。
  - `scripts/gen-issue-docs.mjs`（新增，`--check`）+ `docs/ISSUE-CODES.md`（生成物，纳入 `npm run check` 与 CI）。
- 测试：`test/issue-codes.test.mjs`（code 格式/域前缀/messageKey 存在/命名空间隔离/占位符填充/pushIssue 兼容输出/formatValidation 有码与无码/文档生成 --check）、`test/issue-migration.test.mjs`（clarification ERR-CLAR-001/005、test-plan ERR-TEST-003、test-report ERR-TEST-008、UI ERR-UI-*、smoke ERR-SMOKE-002、config-check ERR-CFG-*、reconcile ERR-DEV-021、git audit ERR-GIT-001、dev-report ERR-DEV-*，同时断言旧 errors 文案保留）。
- 问题/目标：校验/门禁/配置/证据错误只有中文自由文本（`ValidationResult{errors,warnings}`），调用方与测试只能靠子串匹配，无法按码聚合与驱动下一步；新增 `src/issue-codes.ts` 注册表（`CLAR-/DSGN-/UI-/TEST-/DEV-/DEF-/EVID-/GIT-/CFG-/SEC-/STORE-/SMOKE-/REV-/BATCH-/ART-/POL-` 编号规则）与文案分离的 `src/issue-messages.ts`，`ValidationIssue{code,severity,message,location?}`、`ValidationResult.issues`（保留 `errors/warnings` 兼容层）、`formatValidation` 输出 `[CODE]`，错误码文档自动生成。
- 设计：docs/2026-12-18-plugin-optimization-design.md#opt-02-错误码体系（§4.2 OPT-02 错误码体系）
- 验收要点：
  1. 注册表 code 唯一、前缀与域一致、文案模板存在于独立表；`docs/ISSUE-CODES.md` 由脚本生成并可 `--check`。
  2. 迁移后的高频校验器（clarification/test-plan/test-report/dev-report/gates/config-check/smoke/reconcile/git 等）在 `issues` 中返回正确 code/severity/location，同时 `errors/warnings` 仍为旧文案。
  3. `formatValidation`/`formatAdvanceCheck` 输出 `[CODE]`；测试断言逐步改为 code 断言；迁移顺序与完成判据写入设计 §4.2.2。

### 21. OPT-03 模板/检查项/简报/persona 单一来源生成（P1，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 0 波；CHECKLISTS/清单范围/关键模板首批迁移，机制与防漂移门禁已完整落地）
- 实现位置：
  - `spec/checklists.json`（8 组 108 项检查项，canonical 源）、`spec/templates/{clarification,test-plan,test-plan-simple,test-report}.md`、`spec/README.md`（编辑规则）。
  - `scripts/spec-compile.mjs`（新增，纯函数 `loadSpec`/`validateSpec`/`compileSpec`/`validateSourceRangeTokens`）：重复 ID、分组前缀混用、编号不连续、未知 `{{checklistRange/checklistList}}` 前缀、未定义/循环/超层 include、旧字面范围拒绝；`compileSpec` 支持 `{{include:name}}`。
  - `scripts/gen-spec.mjs`（新增，`--check` 逐字节比较）：生成 `src/generated/checklists.ts`（`CHECKLISTS`/`CHECKLIST_RANGES`/`checklistRange`/`expandChecklistPlaceholders`）与 `src/generated/templates.ts`（`TEMPLATES` 合并进 constants），并检查 `src/constants.ts`/`src/service/common.ts`/`roles.js` 不得硬编码清单范围字面量。
  - `src/constants.ts`：从生成物读取并保持既有导出名；`STAGE_BRIEFS`/`STAGE_BRIEFS_SIMPLE` 用 `{{checklistRange:XX}}` 展开；`src/service/common.ts`、`roles.js` 用 `checklistRange("XX")` 引用范围（roles.js 依赖 `lib/generated/checklists.js`，build 先行）。
  - `package.json` 新增 `gen:spec`/`check:spec` 并纳入 `check` 与 CI；README/SPEC 同步。
- 测试：`test/spec-single-source.test.mjs`（真实 spec 生成的 `src/generated/*` 与内存编译逐字节相等、`--check` 退出 0；CHECKLISTS/范围/STAGE_BRIEFS/persona 与 spec 一致；临时 spec 追加 `CL-17` 后生成范围变为 `CL-01..CL-17` 且模板 `{{checklistRange:CL}}`/`{{checklistList:CL}}` 展开同步；重复 ID、编号不连续、未知前缀、未定义/循环 include、过期旧范围、wrapper 硬编码范围均被拒绝）。
- 问题/目标：`TEMPLATES`/`CHECKLISTS`/`STAGE_BRIEFS`/`ROLE_TOOLCHAIN`（`src/constants.ts`）、角色指令（`src/service/common.ts`）与 persona（`roles.js`）多处手抄清单与范围文字（如 `TS-01..TS-22`），增删要改 5～7 个文件；改为 `spec/`（JSON/Markdown + partial）为唯一手写源，`scripts/gen-spec.mjs` 生成 `src/generated/*.ts` 与角色数据，`constants.ts`/`common.ts`/`roles.js` 从生成物读取并保持既有导出；brief/persona 用 `{{checklistRange:XX}}` 引用范围；`npm run check` 运行 `gen-spec --check` 检测漂移。
- 设计：docs/2026-12-18-plugin-optimization-design.md#opt-03-模板检查项简报persona-单一来源生成（§4.3 OPT-03 模板/检查项/简报/persona 单一来源生成）
- 验收要点：
  1. 迁移后生成内容与现有常量/persona 逐字相等（快照测试），既有导出名与行为不变。
  2. 在 spec 中追加一个检查项（如 CL-17）后重新生成：清单、brief 范围、persona 自动更新；brief/persona 中硬编码的旧范围被 `validateSpec` 拒绝。
  3. `gen-spec --check`、`gen-patch --check` 纳入 `npm run check` 与 CI。

### 22. OPT-04 类型检查与 CI（P1，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 0 波）
- 实现位置：
  - `package.json`：`devDependencies` 固定 `typescript@5.7.2`、`@types/node@22.10.2`（精确版本），运行时 `dependencies` 仍为空；scripts 新增 `typecheck`、`gen:spec`/`gen:issue-docs`/`check:patch`/`check:spec`/`check:issue-docs`/`check:clean`，`check` 顺序为 build → gen-patch --check → gen-spec --check → gen-issue-docs --check → typecheck → tests。
  - `tsconfig.json`（strict/noEmit/NodeNext；本期不加 ESLint）与 `package-lock.json`（lockfileVersion 3，dev 包锁定）入库；`.nvmrc` 固定 `22.13.0`。现有 33 个 `src/**/*.ts` 模块在 strict 下 typecheck 通过（`tsc -p tsconfig.json` exit 0），未引入 `any` 扩散。
  - `scripts/check-clean-worktree.mjs`（新增）：`git status --porcelain --untracked-files=all` 非空即 exit 1（F10：补足 `git diff --exit-code` 漏检的未跟踪/已暂存文件）。
  - `scripts/gen-patch.mjs` 支持 `--check`（内存生成比较 `cordis.patch.yml`）。
  - `.github/workflows/ci.yml`（新增）：Node 22/24 × Ubuntu/Windows 矩阵，`npm ci` → build → gen-patch/gen-spec/gen-issue-docs `--check` → typecheck → tests → `git diff --exit-code` → `check-clean-worktree.mjs`；插件自身运行不需要网络。
  - README「开发」段与 SPEC §12 同步。
- 测试：`test/typecheck-contract.test.mjs`（tsconfig 严格/noEmit/NodeNext/include；package.json typecheck/漂移脚本/运行时零依赖/devDeps 精确版本；lockfileVersion≥3 与 dev 包锁定；.nvmrc；CI 矩阵与全部步骤；clean-worktree 脚本含 `--untracked-files=all`）、`test/clean-worktree.test.mjs`（干净仓库 exit 0；未跟踪 `build/generated.js` exit 1 并输出路径；被忽略文件不误报；已修改与已暂存改动 exit 1；脚本只读不改仓库）。实际运行：`npm run typecheck`（`tsc`）exit 0，`node scripts/gen-patch.mjs --check`/`gen-spec --check`/`gen-issue-docs --check` exit 0，全量测试全绿。
- 问题/目标：仓库零依赖、无 `tsconfig`、无 `typecheck`、无 CI，`scripts/build-lib.mjs` 只做类型擦除，类型错误到运行时才暴露；新增 `typescript`/`@types/node` 仅 devDependencies、`tsconfig.json`（strict/NodeNext/noEmit）、`npm run typecheck`、`package-lock.json` 入库、`.nvmrc`，以及 CI（Node 22/24 × Windows/Ubuntu：`npm ci` + build + gen-patch/gen-spec check + typecheck + tests + `git diff --exit-code`）；插件运行时仍零依赖。
- 设计：docs/2026-12-18-plugin-optimization-design.md#opt-04-类型检查与-ci（§4.4 OPT-04 类型检查与 CI）
- 验收要点：
  1. `npm run typecheck` 与 `npm run check` 退出 0；类型修复不改变运行时行为、不扩散 `any`。
  2. `package-lock.json` 入库、devDeps 固定版本、运行时 `dependencies` 仍为空；CI 四组合全绿且 build 后工作区无 diff。
  3. `gen-patch.mjs` 支持 `--check`；README 开发段同步。

### 23. OPT-05 跨进程状态锁、schema 迁移与归档（P1，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 1 波 A 组）
- 实现位置：`src/state-lock.ts`（公平 FIFO 队列+跨进程 `state.lock`/陈旧锁清理/token 保护释放/ALS 禁止透明重入 `ERR-STORE-005`/超时 `ERR-STORE-001`）、`src/store.ts`（`withState`/`withStateDecision` 接入状态锁、`withFileLock`、`saveState` 备份与 `expectedRevision` `ERR-STORE-003`、`readEvents` 走 `readEventsFull`）、`src/service/review-input.ts`（`recordDelivery` 走 `withStateLock`）、`src/service/create.ts`（`.create.lock` 文件锁原子 ID 分配）、`src/migrations.ts`（迁移链/`normalizeState`/注入迁移/备份）、`src/archive.ts`（`splitTailEvents`/`planEventsArchive`/原子落盘顺序/中断恢复/故障封闭 `ERR-STORE-004`/baseline 证据日志压缩/`readEvidenceLog`）、`src/requirement-paths.ts`（共享路径助手）、`src/service/dev.ts`（B2 两阶段：基线/verify 锁内预检→锁外执行→锁内复核指纹与约束写证据、`ERR-EVID-005`、同名命令去重执行）、`src/service/ga.ts`（GA 后自动归档，失败仅告警）、`scripts/archive-requirement.mjs`、`index.js`（`stateLockTimeoutMs`/`stateLockStaleMs` 配置、`continueRequirement` 走统一状态入口）、`docs/SPEC.md` §8/§14、`README.md`。
- 测试：`test/state-lock.test.mjs`（同进程互斥/公平 FIFO/抛错释放/重入 `ERR-STORE-005`/超时 `ERR-STORE-001`/陈旧与损坏锁/释放 token 保护/多进程并发计数精确/revision）、`test/state-migrations.test.mjs`（旧 state 默认值/workflowVersion 映射/注入 1→2 迁移/一次性 `state.json.bak-v1`/未来版本与迁移失败 `ERR-STORE-002`/损坏 JSON/`ERR-STORE-003`）、`test/state-archive.test.mjs`（1000→200 尾/gz/`readEvents` 逐条一致、1000→1003 全局索引公式、重复归档幂等、不足/超过保留数、两种中断恢复、`ERR-STORE-004` fail-closed、baseline 证据日志压缩与 `.gz` 回落）、`test/dev-baseline-two-phase.test.mjs`（慢命令期间并发写完成、指纹变化 `ERR-EVID-005` 丢弃证据、阶段 3 捕获重复全局）、`test/lifecycle.test.mjs`（GA 自动归档后 `readEvents` 完整顺序）。
- 问题/目标：`src/store.ts` 只有进程内 `Map` 锁（约 30 行），多进程并发写会丢更新；`schemaVersion` 不兼容直接抛错、无迁移与备份；`events.jsonl` 只增不减；设计 `src/state-lock.ts` 文件锁（`wx` 创建 `state.lock`，pid/sessionID/token/时间，退避重试、`stateLockTimeoutMs`、陈旧锁检测与 token 保护释放、同进程重入）、`recordDelivery`/`createRequirement` 接入；`src/migrations.ts` 迁移链 + `normalizeState` + 迁移前备份（幂等）；`src/archive.ts` 在 GA 后归档（events gzip + 尾部保留 + manifest）并保证 `readEvents` 仍返回完整历史。
- 设计：docs/2026-12-18-plugin-optimization-design.md#opt-05-跨进程状态锁schema-迁移与归档（§4.5 OPT-05 跨进程状态锁、schema 迁移与归档）
- 验收要点：
  1. 多进程并发 `withState` 无丢更新（revision 精确累加）；锁超时报 `STORE-001` 并含持有者信息；陈旧锁自动清理、抛错时释放。
  2. 旧 state 正常加载；注入迁移后保存前生成 `state.json.bak-v<旧版本>` 且只备份一次；未来版本报 `STORE-002`。
  3. 归档后 `events.jsonl` 只留尾部、`events.jsonl.gz` 完整，`readEvents` 返回与原始逐条一致（含归档后追加）；重复归档幂等；证据日志读取兼容 `.gz`。

### 24. OPT-06 评审材料导航与范围受限查询（P1，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 3B 波）。实现位置：`src/review-navigation.ts`（`buildReviewNavigation`/`renderReviewNavigation`：按目的分类的范围内变更文件、大 diff/删除测试/配置变更/缺测试/设计缺口热点、受影响设计条目、缺失测试、证据新鲜度、未决项；列表上限 20，确定性渲染）、`src/review-query.ts`（`reviewQuery`/`reviewQueryAllowedFiles`/`sanitizeQueryAudit`：仅当前阶段评审人、白名单文件+AGENTS.md+允许上游交付件、行范围/子串搜索、`resolveInside` 路径安全、越界 `ERR-SEC-003`、结果上限/截断 24KB、成功/拒绝脱敏限长留痕 events 与 `state.reviewQueries` 上限 200）、`src/service/review-input.ts`（材料在评审纪律后插入导航，失败降级为提示行）、`index.js`（`req_review_query` 工具，未新增 fs/search/shell 能力）、`src/service/index.ts` 导出；测试：`test/review-navigation-query.test.mjs`。剩余/注意：`reviewQueries` 仅保留最近 200 条；评审 preset 能力面保持原样（无文件/搜索/shell）；材料分页/哈希口径不变。
- 问题/目标：评审人只能顺序翻整份分页材料，缺少改动分类、风险热点、受影响设计条目、缺测试/契约变更与证据新鲜度概览；也没有按文件/行/搜索的受限查看方式；设计 `src/review-navigation.ts` 在材料开头生成「审阅导航/摘要」，并新增只读受限查询工具 `req_review_query`（`src/review-query.ts`：仅当前阶段评审人，仅允许本阶段材料清单内文件/允许的上游交付件，path/行范围/搜索，失败封闭、结果上限、查询留痕到事件与 `state.reviewQueries`），评审 preset 能力隔离不变。
- 设计：docs/2026-12-18-plugin-optimization-design.md#opt-06-评审材料导航与范围受限查询（§4.6 OPT-06 评审材料导航与范围受限查询）
- 验收要点：
  1. `code_review` 等材料开头出现导航（范围内文件分类、大 diff/删除测试/缺测试/配置变更热点、设计条目覆盖、证据新鲜度、未决项），不含后续阶段内容，确定性可复现。
  2. `req_review_query` 对允许文件读行/搜索成功；`..`、绝对路径、越界路径、排除清单/测试源码（code_review）/后续阶段产物、symlink 逃逸均被拒绝（`SEC-003`）并留痕。
  3. 非评审角色/非评审阶段调用被拒；成功与拒绝均记入事件与 `state.reviewQueries`（上限 200）；工具 schema 已注册且评审 preset 未新增 fs/search/shell 工具。

### 25. OPT-07 证据适配器、smoke 脚手架与 flaky 审计（P1，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 3A 组）。实现位置：`src/evidence-adapters.ts`、`src/smoke-scaffold.ts`、`scripts/scaffold-smoke.mjs`、`src/scaffold.ts`（复用 smokeScaffoldContent/writeSmokeScaffold）、`src/service/dev.ts`（解析写入 parsedSummary/parsedPath、重跑审计 planRerunFor、attempt/rerun/flaky 字段）、`src/config-check.ts`/`src/service/create.ts`（evidenceFormat/evidenceFormats、environment/mutation 槽位）、`src/validation.ts`（报告 §7/重跑记录校验）；测试：`test/evidence-v2.test.mjs`、`test/test-determinism.test.mjs`，旧 flaky 相关回归在 `test/` 既有夹具。剩余/注意：smoke 脚手架输出标准 SMOKE_* 协议 + htmlSha256（M4/92 逐元素扩展字段接口未实现，留待第 85 项）；`rerunCategory` 仅 test-instability 记 flaky，`flakyCause` 可选并在报告归因审计时要求；畸形结构化输出在门禁中按 `reliable=false` fail-closed 处理。
- 问题/目标：证据只有退出码 + 日志，不解析 JUnit/JSON/TAP/go-test-json/pytest；smoke 只有协议没有可复用脚手架；失败后重跑可直接覆盖成"全绿"；设计 `src/evidence-adapters.ts` 将标准输出解析为 `{total,passed,failed,skipped,cases[]}`（`Evidence.parsedSummary`/`parsedPath`，`evidenceFormat(s)` 配置与自动识别），TC 与结构化结果按 `TC-NN` 名称映射并校验矛盾（`EVID-002`）；`src/smoke-scaffold.ts` 生成 `build/smoke.mjs`（启动服务/GET 页面/解析静态资源/可选 Playwright 1280x800+交互，输出既有 `SMOKE_*` 标记）；重跑必须传 `rerunReason`，记录 `{attempt, rerunReason, flaky}`，无原因重跑被拒（`EVID-003`），test-report §12 登记 flaky。
- 设计：docs/2026-12-18-plugin-optimization-design.md#opt-07-证据采集适配器smoke-脚手架与-flaky-审计（§4.7 OPT-07 证据采集适配器、smoke 脚手架与 flaky 审计）
- 验收要点：
  1. 四类以上格式样例解析正确，`auto` 识别、畸形输入不抛错；`parsedSummary.failed>0` 且退出码 0 时门禁报 `EVID-002`。
  2. 脚手架生成的 `build/smoke.mjs` 对本地 fixture 服务能输出完整 `SMOKE_*` 标记并通过 `analyzeSmokeLog`，资源 404 时失败；重复生成不覆盖已有文件。
  3. 同指纹失败后无 `rerunReason` 重跑被拒且不执行命令；带原因记录 `attempt/flaky`；`test-report` 缺少 flaky 登记报 `TEST-011`；旧夹具不受影响。

### 26. OPT-08 统一变更批次与返工快车道（P1，2026-12-18 新增）

- 状态：部分完成（2026-12-19，第 4 波）。实现位置：`src/change-batch.ts`（完整类型与 `collectChangeBatches`（legacy 只读合成）、`joinableDefectBatch`、`openOrJoinBatch`、`recordBatchGlobalEvidence`、`batchGlobalState`、`closeBatchIfDone`/`closeReworkBatchIfDone`、`classifyChangeRequestImpact`（F10 guard 自动升级）、`reworkRequirement`（矩阵唯一判定函数）、`batchView`/`renderBatchBrief`；`kindForStage`）、`src/service/dev.ts`（fix 加入/新建批次并事件、verify/reject 同步 item、证据绑定）、`src/service/review.ts`（`changes_requested` 开/加入 `review-rework`/`test-rework` 批次；finding close/waive 与 observation dispose 同步 item 并关闭批次）、`src/service/ga.ts`（wording CR 开 `cr-wording` 批次并记录 `guard`；close 时分类，源码变化自动升级并阻断、写 `change.impact-upgraded`）、`src/service/common.ts`/`src/service/create.ts`/`index.js`（`req_brief(batchId)` 追加批次段，不传时输出逐字不变）、`src/service/review-input.ts`（返工轮追加「返工增量（上一轮评审以来）」且不改 `reviewHash` 口径）、`src/types.ts`（`changeBatches?`/`guard?`/evidence `batchId?/coveredDefects?`）。测试：`test/wave4-change-batch-policy.test.mjs`（批次合并/新批次/全局覆盖/legacy 合成/返工矩阵/措辞 CR guard 升级与文案/批次简报/证据校验）。边界/剩余：批次事件与 hooks 已接线，但 `req_review_submit`/`req_finding` 的 review-rework/test-rework 批次关闭与返工增量材料仅通过纯函数/单元覆盖，未新增完整 code_review 流程集成测试；评审材料返工增量列出当前范围内变化文件/未闭环意见（git 不可用时列全部范围文件并注明），未生成独立 delta diff 文本；`cr-wording` 关闭阻断路径未做自动迁移为 scope CR；旧 state 合成批次不写 state（只读）。
- 问题/目标：缺陷修复、评审返工、测试返工与措辞 CR 之间没有统一的批次模型与 delta 简报；`req_brief` 每轮重发完整上下文，返工材料无增量视图；设计与 TODO 第 14～18 项对接：新增 `src/change-batch.ts`（`ChangeBatch{kind: defect|review-rework|test-rework|cr-wording, items, openedAt/closedAt, evidenceIds, scopeImpact}`、`collectChangeBatches`（旧 state 只读合成）、`reworkRequirement` 返工矩阵），`req_defect`/`req_review_submit`/`req_change` 自动开/关批次并记事件；`req_brief(batchId)` 追加本轮 delta/未闭环项/需改章节/必需命令；代码评审与测试评审返工材料追加「返工增量」；措辞 CR 不要求代码验证；角色边界与门禁不变。
- 设计：docs/2026-12-18-plugin-optimization-design.md#opt-08-统一变更批次与返工快车道（§4.8 OPT-08 统一变更批次与返工快车道）
- 验收要点：
  1. 两次 `req_defect(fix)` 加入同一 defect 批次、全部 verify 后关闭；评审/测试返工与措辞 CR 各自开对应批次；旧 state 合成批次不写 state。
  2. `reworkRequirement` 对 local/global/blocker/wording 返回正确 lane/验证命令/是否重审/需更新交付件（与设计矩阵一致）；`blocker` 不能走轻量通道。
  3. `req_brief(batchId)` 输出批次段且不传 `batchId` 时输出与旧版逐字一致；返工材料含增量且评审哈希口径不变；角色断言保持生效。

### 27. OPT-09 增量校验与缓存（P2，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 3B 波）。实现位置：`src/gate-context-holder.ts`（AsyncLocalStorage 单次门禁上下文）、`src/gate-context.ts`（`createGateContext`/`withContext`：registry、readArtifact、codeFingerprint、validation 单次 memo；`canAdvance` 外层建立上下文）、`src/gates.ts`（`canAdvance(state, options?)`/`canAdvanceWithContext`，requireArtifact/codeFingerprint 走 ctx）、`src/reconcile.ts`/`src/smoke.ts`（`designRegistryForState` 去除重复实现，合并到 reconcile 并经 ctx 复用）、`src/validation-cache.ts`（`validationInputsFor`/`validationCacheKey`/`cachedValidateArtifact`/`clearValidationCache`/`validationFactsFor`/`FACT_FIELDS_BY_KIND`/`ARTIFACT_UPSTREAMS`，缓存目录 `.requirements/<id>/cache/validation/`，损坏重算、原子写、200 文件 GC、默认关闭）、`scripts/gen-rules-digest.mjs` + `src/generated/validation-rules-digest.ts`（`--check`）、`index.js`（`CONFIG_DEFAULTS.validationCache=false`）；测试：`test/gate-context-cache.test.mjs`。剩余：`validateArtifact` 调用点（`artifactAction`/`gates`/`review` 等）尚未全部切到 `cachedValidateArtifact`（当前仅提供接口，持久缓存未启用）；未实现递归 Proxy 读取字段覆盖测试，改为白名单投影一致性+失效单元测试。
- 问题/目标：每次门禁都全量重解析交付件、重复建设计注册表（`reconcile.ts`/`smoke.ts`/`review-scope.ts` 各建一次）、重复 spawn `git`；设计 `src/validation-cache.ts` 在 `<controlDir>/.requirements/<id>/cache/validation/` 按「交付件哈希 + 规则版本（`VALIDATION_RULES_VERSION` + schema + 错误码摘要）+ 上游交付件哈希 + 相关 state 事实白名单哈希」缓存确定性校验结果，损坏自动重算、并发原子写、保留上限；`src/gate-context.ts` 为单次 `canAdvance` 提供 memo（registry/git 指纹/readArtifact/validate 各至多一次）并去除重复 `designRegistryForState`；证据仍按代码指纹复用（统一选择辅助）。
- 设计：docs/2026-12-18-plugin-optimization-design.md#opt-09-增量校验与缓存（§4.9 OPT-09 增量校验与缓存）
- 验收要点：
  1. 第二次相同输入命中缓存（compute 仅调用一次）；交付件/上游/`acceptedItems`/证据/规则版本变化均失效重算；无关字段变化仍命中；缓存开关 on/off 结果完全一致。
  2. 缓存文件位于 `.requirements/<id>/cache/`，不入 git、不被交付物审计阻断；损坏缓存自动重算；并发写不产生坏文件。
  3. 单次 `canAdvance` 内 `codeFingerprint`/`buildDesignRegistry`/每个交付件读取各至多一次；`canAdvance` 与 `canAdvanceWithContext` 结果一致；既有校验单测直接调用 `validateArtifact` 行为不变。

### 28. OPT-10 状态可执行提示、度量与策略档位（P2，2026-12-18 新增）

- 状态：已完成（2026-12-19，第 4 波；与 TODO 18 共用实现）。实现位置：`src/next-actions.ts`（`NextAction/NextActionSummary/BLOCKER_ACTION_MAP/nextActionsFor/summarizeNext/renderNextActions`；按错误码/文案映射域到 `{role,tool,argsHint,blockerCode}`，无阻塞给 `req_advance`；未知兜底 req-lead+req_status）；`src/service/common.ts`（`statusText` 在「## 下一步」前插入「## 可执行下一步」+ 可解析 `json req-status` 块并保留原门禁/未决/证据/下一步详细段落；末尾追加 `## 度量摘要`；`briefText` 可选 batchId）、`src/gates.ts`（`formatAdvanceCheck(check, state?)` 追加「下一步」）、`src/service/review.ts`（`req_advance` 被门禁拒绝写 `gate.blocked{codes}` 事件）、`src/metrics.ts`（`buildMetrics/readMetrics/refreshMetrics/recordMetricEvent/renderMetricsSummary`；`withStateDecision` best-effort 写 `.requirements/<id>/metrics.json` 不入 git）、`src/policy.ts`+`src/service/policy.ts`+`req_policy`（默认 strict、放宽授权/审计，详见第 18 项）、`index.js`（`CONFIG_DEFAULTS.policy/testDesignLeftShift`、`req_policy`、`req_brief.batchId`、`req_defect.confirmImpact/executionPathConfirmed`）。测试：`test/wave4-change-batch-policy.test.mjs`（阻塞码映射与兜底、无阻塞 req_advance、status JSON 解析、gate.blocked、度量派生/摘要、policy 与授权/审计）。边界/剩余：nextActions 基于门禁阻塞文案的 code/正则映射（`AdvanceCheck` 未带结构化 items，未知文案兜底）；`req_status` 每次读取事件文件派生度量；持久验证缓存仍默认关闭。
- 问题/目标：`req_status`/`formatAdvanceCheck` 只有人类文案；没有度量；缺陷/返工策略没有档位；设计 `src/next-actions.ts`（`nextActions[{role,tool,argsHint,blockerCode}]`、`req_status` 增加「可执行下一步」与 `json req-status` 块，保留详细列表）、`src/metrics.ts`（阶段耗时、评审/返工轮次、门禁失败按错误码、缺陷修复成本、验证命令次数；写 `metrics.json` 过程目录，不入 git）、策略档位 `policy`（`src/service/policy.ts` + `req_policy` 工具：`defectPolicy: light|balanced|strict`，**默认 `strict` = 当前旧行为**，待 TODO 18 落地再切 `balanced`；收紧/首次设置需 lead + reason，降档必须引用真人 `resolved` 且 `acceptedItems` 含 `policy:<新档位>` 的升级，变更记事件/审计；`dev.ts` 的缺陷判定函数接受 policy 参数，默认 strict）。
- 设计：docs/2026-12-18-plugin-optimization-design.md#opt-10-状态可执行提示度量与策略档位（§4.10 OPT-10 状态可执行提示、度量与策略档位）
- 验收要点：
  1. 每个域的代表阻塞码映射到正确的 `{role, tool}`；`req_status` 含可解析的 `json req-status` 块且原有「门禁」详细文案保留；无阻塞给出 `req_advance`。
  2. 度量数值与 state/events 一致（阶段耗时、评审轮次、缺陷命令/全局次数/修复耗时、门禁失败按 code），`req_advance` 被拒写 `gate.blocked`；`metrics.json` 不入 git。
  3. 默认 `strict` 行为与现状一致；无真人升级接受 `policy:<档位>` 的降档被拒（`POL-001`）；非 lead、非法值、缺 reason 被拒；`policy.changed` 审计字段完整。

### 29. OPT-11 项目脚手架/init 与已有仓库安全忽略（P2，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2B-1 组，含 2026-12-18 补强）。实现位置：`src/project-detect.ts`、`src/scaffold.ts`（planScaffold/applyScaffold/planIgnoreMigration/applyIgnoreMigration/smokeScaffoldContent）、`src/git.ts`（appendWorkspaceExcludes）、`src/deliverables.ts`（buildIgnoreTemplate/renderDeliverableCleanup）、`src/service/scaffold.ts`、`src/service/create.ts`（autoDetect 委托 + 初始化摘要）、`scripts/scaffold.mjs`、`index.js`（req_scaffold/req_doctor full）；测试：`test/scaffold.test.mjs`。
- 问题/目标：`ensureGitWorkspace` 只在新建仓库（无 HEAD）时写 `.git/info/exclude`，已有仓库不会获得忽略规则；也缺少按技术栈生成 `build/` 构建与清理脚本、锁文件/工具链版本固定文件、`AGENTS.md` 骨架与 smoke 启动器；设计 `src/project-detect.ts`（`detectProject`，`autoDetectCommands` 委托且输出不变）、`src/scaffold.ts`（`planScaffold`/`applyScaffold`：按 node/python/go/rust/java/generic 生成 `build/build.ps1`、`build/build.sh`（含 `-Clean`/`--clean`，只清缓存/产物不删源码与锁文件）、`.nvmrc` 等有依据的工具链固定文件、`AGENTS.md` 骨架、smoke 脚手架；幂等、不覆盖已有文件、默认 dry-run、`apply` 需 `confirm`）、`src/git.ts` 抽出 `appendWorkspaceExcludes` 安全追加 `.git/info/exclude`（复用 `DELIVERABLE_IGNORE_PATTERNS`，不改 `.gitignore`/不提交/不删本地缓存）；入口 `req_scaffold` 工具与 `scripts/scaffold.mjs`。
- 设计：docs/2026-12-18-plugin-optimization-design.md#opt-11-项目脚手架init-与已有仓库安全忽略（§4.11 OPT-11 项目脚手架/init 与已有仓库安全忽略）
- 验收要点：
  1. 各技术栈 fixture 的 `detectProject`/`autoDetectCommands` 与现状逐项一致；`preview` 不写盘，`apply` 写出期望文件，第二次 `apply` 全部 skipped，已有且不同内容不被覆盖。
  2. 生成的 `-Clean`/`--clean` 删除 `node_modules`/`dist` 等缓存后可重新构建，源码、锁文件与根 `build/` 脚本保留；smoke 脚手架与 OPT-07 复用同一实现。
  3. 已有仓库（有 HEAD）显式调用时只向 `.git/info/exclude` 追加分类器模式（幂等），`.gitignore` 不变、无新 commit；非 lead 或未 `confirm` 的 `apply` 被拒；生成路径均落在 `codeDir` 内。
- 2026-12-18 补充（并入本项，不另设编号；交叉引用第 13/36 项，设计见 `docs/2026-12-18-efficiency-followup-design.md` §4.5）：
  - 问题：规则表（`src/deliverables.ts:83-215`）虽已覆盖过程/结果产物，但初始化只把扁平模式写入 `.git/info/exclude`（`src/git.ts:72-82` 未导出、`:139-170` 仅无 HEAD 时写），用户看不到「过程文档副本 `docs/REQ-*` / 证据目录 `**/evidence/**` / state/events / 缓存 / 工具链目录」被忽略的分组说明；已有仓库/规则收紧后需要人工逐条 `git rm --cached`，没有一次性的索引清理入口与验收；门禁/审计错误只有单条 `git rm --cached` 文案（`git.ts:446-450`），缺「追加忽略 + 批量移出 + 提交 + 校验」可复制闭环；`req_doctor`（`index.js:827+`）无 `full` 全仓索引/规则漂移输出。
  - 修复要求：
    - **忽略规则初始化模板（`buildIgnoreTemplate()` 单一来源 = `DELIVERABLE_RULES`）**：按分组（本次流程过程目录、需求文档过程副本、运行状态文件、证据目录、结果/覆盖率目录、生成报告、缓存/工具链、日志/临时文件、构建输出、二进制/归档）渲染 `patterns`/`examples`；新建仓库由 `ensureGitWorkspace` 经导出函数 `appendWorkspaceExcludes` 写入 `.git/info/exclude` 并在 `req_create` 输出分组摘要（不改 `.gitignore`、不删本地文件）；已有仓库不静默改，`req_create` 提示 `req_scaffold` 预览；`req_scaffold` 的 `AGENTS.md` 骨架写入由模板渲染的「过程产物目录」小节；在 README/AGENTS/输出中明确 `.git/info/exclude` 是本克隆本地设置、团队共享忽略由人自行维护 `.gitignore`（插件不改）。纳入并要求模板包含 `docs/REQ-*/`、`.requirements/`、`**/evidence/**`、`test-results/`、`coverage/`、`state.json`/`events.jsonl`、`node_modules/`、`.rust/`/`.toolchain/`/`.venv/`、`*.log` 等现有规则（不新增第二张模式表）。
    - **规则收紧一次性迁移**：扩展 OPT-11 的 `req_scaffold` 增 `mode:"init"|"migrate-ignore"`（`apply` 默认 false 预览、`apply:true` 需 `confirm:true`、仅 lead；幂等；不改 `.gitignore`/不删本地文件/不改历史）；`planIgnoreMigration(codeDir)` 复用 `DELIVERABLE_IGNORE_PATTERNS` + `auditGitDeliverables(codeDir)`（无 base 的 `git ls-files` 部分）输出 `missingPatterns`/`trackedForbidden[]`/可复制命令块；`applyIgnoreMigration` 追加缺失模式 + 分批 `git rm --cached -r -q`（保留工作区文件）+ 输出一次性清理提交命令 `git commit -m "chore: stop tracking process artifacts"`（**不自动 commit/add -A**）+ 验收 `req_doctor({full:true})`；历史 blob 不改写（提示人工评估敏感历史）；事件 `ignore.migrated` 记录 `{addedPatterns, removedFromIndex, paths, reason}`。
    - **`req_doctor({full:true})`**（与第 36 项共用入口，仍只读）：全仓 `trackedForbidden`（不限于本需求 `base..HEAD`）、`.git/info/exclude` 与规则表的 `missingPatterns`（结合 `git check-ignore` 避免误报）、历史曾入库路径提示、以及 `req_scaffold({mode:"migrate-ignore", apply:true, confirm:true})`、`git rm --cached`、`git commit`、验收命令组成的可复制块；不传 `full` 保持现状摘要。
    - **门禁/审计错误统一**：新增 `renderDeliverableCleanup(violations)` 单一文案来源；`auditGitDeliverables` 每条 violation 保留 `git rm --cached <file>` 关键词与「历史不自动改写」并追加统一可复制清理块（追加忽略 → 批量 `git rm --cached` → 一次性提交 → `req_doctor --full` 验收）；`deliverableAuditGate`/`req_advance` 阻断原样带出；`req_create` 初始化输出在发现已追踪产物时引用同一命令块。
  - 验收/测试要点：新仓库初始化后 `.git/info/exclude` 含全部分组模式（含 `docs/REQ-*/`、`tests/evidence/`、`coverage/`、`.requirements/`），`.gitignore` 逐字不变，重复初始化幂等，输出/AGENTS 含分组摘要与本地性说明；已有仓库 `ensureGitWorkspace`/`req_create` 不静默写，`req_scaffold({mode:"migrate-ignore", apply:false})` 只读，`apply:true` 无 `confirm` 或非 lead 被拒（`ERR-IGN-002`）；预置 `docs/REQ-001/x.md`、`tests/evidence/a.log`、`coverage/x` 已跟踪 + `src/app.ts` 合法：迁移后前三个移出索引但本地仍在、`src/app.ts` 保留、未自动 commit、返回 `added/removedFromIndex` 与 commit 命令、`ignore.migrated` 记录；迁移后 `req_doctor({full:true})` 无 `trackedForbidden`、迁移前列出并给可复制清理块；`git log` 历史仍存在并标注不改写；本需求 diff 新增 `dist/app.js` 仍被审计阻断并含统一清理块；根 `build/` 脚本不被忽略、`build/bundle.js` 按第 36 项被拒；旧 `req_doctor`/`git-delivery-hygiene` 断言回归通过。测试：扩展 `test/git-delivery-hygiene.test.mjs`/`test/build-toolchain-deliverables.test.mjs`、新建 `test/ignore-migration.test.mjs`。

### 30. OPT-12 安全与健壮性专项（P1，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 1 波 A 组）
- 实现位置：`src/paths.ts`（`resolveInside`/`isInsideRoot`/`safeJoin`，拒绝绝对/盘符/UNC/NUL/`..`/symlink 逃逸，`PathError("ERR-SEC-001")`；接入 `src/reconcile.ts`、`src/store.ts`/`src/requirement-paths.ts`、`src/docsync.ts`、`src/smoke.ts` 证据日志读取、`src/review-scope.ts` 路径过滤）、`src/redact.ts`（统一脱敏规则 `sk-****`/PEM/Bearer/JWT/键值/连接串/GitHub/AWS/Slack/URL userinfo、`redactObject`、`configureRedaction` 自定义规则非法 `ERR-CFG-001`、幂等；`docsync.ts` 重导出与文档导出、`review-input.ts` 评审材料/证据预览、`dev.ts` `Evidence.summary`、`common.ts` statusText/briefText/reviewMarkdown/traceability、`ga.ts` ga.md、`smoke.ts` 日志行、错误文案统一接入；事实源保持原文）、`src/service/dev.ts`（`formatTarget` 拒绝 `-` 开头/换行/超长/引号反引号 `$`/shell 元字符；`applyTargets` 合成命令经 `validateVerificationCommand` 复检；`assertSafeSynthesizedCommand`）、`src/service/review-input.ts`（`<<<UNTRUSTED-CONTENT source=... sha256=...>>>` … `<<<END-UNTRUSTED-CONTENT>>>` 每来源段包裹、伪造标记转义 `[UNTRUSTED-MARKER]`、材料分层声明与评审纪律）、`index.js`（`redactPatterns` 配置与 `configureRedaction`）、`docs/SPEC.md` §15「安全与信任边界」、`README.md`。
- 测试：`test/path-safety.test.mjs`（合法路径/缺失路径/`..`/绝对/盘符/UNC/NUL/symlink 逃逸/`safeJoin`/reconcile symlink 逃逸 `ERR-SEC-001`/smoke 外部日志 `ERR-SEC-001`/`writeGenerated` 越界拒绝）、`test/redaction.test.mjs`（各类密钥替换、短占位不误伤、幂等、`redactObject`、自定义与非法规则、docs 导出 `sk-****`、评审材料/状态/简报脱敏、`Evidence.summary` 脱敏且原始日志原文不变）、`test/injection.test.mjs`（targets `--flag`/元字符/换行/引号/超长全部拒绝且不执行不写证据、合法目标渲染与执行一次、`validateVerificationCommand`、`req_config` 仅主控、合成命令复检）、`test/review-injection.test.mjs`（UNTRUSTED 包裹与声明、伪造结束标记转义、块数平衡、`reviewSubmit` 结构化约束不受注入文本影响、SPEC 信任边界存在）。
- 问题/目标：路径安全分散（`reconcile.ts` 的 `isSafeRelativePath`、`util.ts` 的 `isPathInside`、`store.ts` 的 `requirementDir` 各写一份且无 symlink 逃逸防护）；脱敏只有 `docsync.ts` 的 `sk-` 一条规则，评审材料/证据日志/状态摘要未统一脱敏；命令与 targets 注入缺专项测试；评审材料对 prompt injection 无标记与判定约束；设计 `src/paths.ts`（`resolveInside`/`isInsideRoot`/`safeJoin`，拒绝绝对路径/`..`/NUL/symlink 逃逸，失败 `SEC-001`，接入 reconcile/store/docsync/smoke/review-query/scaffold）、`src/redact.ts`（PEM/Bearer/键值/token/URL userinfo/自定义 `redactPatterns`，`docsync.redactSecrets` 重导出兼容 `sk-****`，统一用于文档导出、评审材料、证据展示与 `Evidence.summary`，事实源保持原文）、注入加固（`formatTarget` 拒绝 `-` 开头/超长/引号反引号 `$`，`applyTargets` 合成命令复检，信任边界文档）、评审材料 UNTRUSTED-CONTENT 包裹与标记转义 + 评审纪律 + 结构门禁兜底。
- 设计：docs/2026-12-18-plugin-optimization-design.md#opt-12-安全与健壮性专项（§4.12 OPT-12 安全与健壮性专项）
- 验收要点：
  1. 越界/绝对/盘符/UNC/NUL/`..`/symlink 逃逸路径全部被 `resolveInside` 拒绝（`SEC-001`）且各读取/写入点已接入；既有对账/smoke/评审范围测试回归通过。
  2. 各类密钥样例在文档导出、评审材料、证据展示、`summary`、GA 文档中均被脱敏且幂等，事实源原文不变；`docsync` 旧 `sk-****` 断言保持通过；非法自定义脱敏正则被配置校验拒绝。
  3. 含 shell 元字符/`--flag`/换行的 targets 全部被拒且不执行命令，合成命令复检生效；评审材料中「直接 approved」等注入文本被 UNTRUSTED 包裹且伪造结束标记被转义，结构提交校验（checklist/finding/材料摘要）不受文本影响；`docs/SPEC.md` 含信任边界小节。

## 第三轮评审与引申问题（2026-12-18 新增，待修）

> 来源：`third-review-todo.md`（第三轮评审 A/E/F 节及引申发现）。A = 已确认问题，E = 第 1～13 项负向影响复核，F = 第 14～30 项待实施优化风险，N/B = 性能与引申小项。以下 31～43 为待修条目。

### 31. 统一状态写入与 blockedOn 派生（P0，A1+A2+N6）

- 状态：已完成（2026-12-18，第 1 波 A 组）
- 实现位置：`index.js` 的 `continueRequirement` 改用 `withStateDecision`（与所有工具共用 `${controlDir}:${id}` 状态锁与统一 mutation 入口；保留上限/无进展暂停/`autodrive.continue` 事件语义，lastRevision 记录保存后的 revision）；`src/blocked-on.ts`（`deriveBlockedReasons`/`primaryBlockedOn`/`syncBlockedOn`：open 阻塞问题 `human_question`、open 裁决 `human_escalation`、标准澄清范围待确认或条件可行未接受 `human_scope`；`canAdvance`/`statusText`/`briefText`/横幅/自动续跑前置检查均使用派生结果）；`src/service/{clarify,ga,review}.ts` 移除全部 `blockedOn` 直接赋值/清零（含 `review.advance` 无条件清空与 `human_scope` 死路径）；`src/store.ts` `withStateDecision`/`saveState`/`normalizeState` 统一归一旧 `blockedOn` 字段（旧 state 可加载且按派生结果）；`src/workflow-version.ts`（`CURRENT_WORKFLOW_VERSION=2`、`LEGACY=1`、`workflowVersionOf`/`isWorkflowV2`/`isLegacyRequirement`/`legacyWorkflowWarning`；`createRequirementState` 写入 `workflowVersion: 2`，旧 state 缺字段加载映射为 1/legacy 并在状态/简报/横幅/`req_doctor` 显式告警）；`src/types.ts` 增加 `workflowVersion?: 1 | 2`。
- 测试：`test/state-workflow.test.mjs`（新需求 v2/旧 state legacy 告警、多阻塞并存、resolve 一个保留另一个、应答后清零、review 推进不清无关阻塞、旧 `blockedOn` 归一）、`test/state-lock.test.mjs`（并发写不丢更新/多进程精确计数）、`test/plugin.test.mjs`（自动续跑与工具并发写均保留、损坏目录横幅）、`test/state-migrations.test.mjs`（旧 state 归一与 workflowVersion 映射）。
- 问题与定位：`index.js` 的 `continueRequirement` 用 `withLock("${controlDir}:${id}:autodrive")` 与 `src/store.ts` 的 `withState`（key 为 `${controlDir}:${id}`）不是同一把锁，且锁内直接 `loadState`/`saveState` 全量写回，会与并发工具/评审提交互相覆盖（A1）；`blockedOn` 单字段在 `src/service/ga.ts`（`escalateAction` open/resolve）与 `src/service/clarify.ts`（添加/回答阻塞问题）多处赋值/清除，多来源互相覆盖，`"human_scope"` 为死路径（A2）；`src/service/review.ts` 推进后无条件清空 `blockedOn`；自动续跑与 `src/service/common.ts` 的状态展示依赖它。
- 修复要求：
  - 所有状态写入走统一锁与统一 mutation 入口：自动续跑共用 `${controlDir}:${id}` 锁或迁入 `withState`，消除 `continueRequirement` 的 load/save 全量写回。
  - `blockedOn` 改为派生集合/函数（open 阻塞问题、open 裁决、范围未冻结等），移除全部直接赋值与 `review.ts` 推进后的无条件清零；自动续跑前置检查与状态展示改用派生结果；`human_scope` 死路径一并清理或纳入派生。
- 验收/测试：并发续跑 + 工具写状态无丢失（其余字段保留）；未决裁决 + 未答问题并存时两者都保持阻塞；resolve 一个裁决不清其他阻塞；review 推进不误清阻塞；补回归测试。

### 32. 开发启动与基线命令安全子集（P0，E1+N5）

- 状态：已完成（2026-12-18，第 1 波 A 组）
- 实现位置：`src/service/dev.ts`（`BASELINE_COMMAND_NAMES = ["build","unit","functional"]`、`baselineCommandNames` 决定基线槽位，`targeted`/`smoke`/`nfr` 不进入默认基线；`executeCommandPlans` 对相同命令去重执行一次并共享结果、各槽位分别记录证据；`startDevelopment`/`verify` 两阶段锁内预检→锁外执行→锁内复核指纹/配置/阶段/重复全局并写证据）；`src/service/create.ts` `autoDetectCommands` 保留 `targeted`/`smoke` 槽位并注释说明同名脚本由执行层去重；`src/config-check.ts` `validateVerificationCommand` 复检合成命令；`docs/SPEC.md` §14、`README.md`。
- 测试：`test/dev-baseline-two-phase.test.mjs`（自动探测含 `test:targeted`/`test:smoke` 的项目 `req_dev_start` 成功且 targeted/smoke/nfr 未执行；`unit`+`functional` 同脚本只执行一次；预期失败分诊仍阻断/标注后通过；慢命令期间并发写完成且两者都保留；指纹变化 `ERR-EVID-005` 丢弃证据；阶段 3 捕获期间新出现的重复全局违规；实际 npm shim 端到端验证 `autoDetectCommands`）、`test/baseline-triage.test.mjs` 回归。
- 问题与定位：`src/service/create.ts` 的 `autoDetectCommands` 写入 `targeted`/`smoke` 槽位；`src/service/dev.ts` 的 `startDevelopment` 遍历全部 `state.config.commands` 跑基线：`targeted` 无 targets 时 `applyTargets(configured, [])` 抛错导致基线中断、`developmentStartedAt` 不设置、无法开始开发；`smoke`/`nfr` 等被无差别执行；`package.json` 的 `scripts.test` 同时映射 `unit`/`functional` 导致重复执行。
- 修复要求：
  - 定义基线安全槽位白名单（至少 `build`/`unit`/`functional`），其他槽位显式选择或跳过；带语境的槽位（`targeted`/`smoke`/`nfr`）不进入默认基线。
  - 自动探测对同一命令去重或标注用途，避免 `unit`/`functional` 重复执行同一脚本。
  - 基线命令执行移出长锁，只把写证据/状态放进锁（与 TODO 23/OPT-05、B2 协调）。
- 验收/测试：自动探测含 `test:targeted`/`test:smoke` 的项目可正常 `req_dev_start`（`developmentStartedAt` 被设置）；`targeted` 不在基线执行；同一脚本不重复执行；补端到端测试。

### 33. 评审/测试/GA 的交付完整性与可见性（P0，E2+N2+J8）

- 状态：已完成（2026-12-18，第 1 波 B 组）
- 实现位置：
  - `src/review-scope.ts`：新需求（`workflowVersion=2`）`code_review` 纳入第一方产品源码 + 构建/工具脚本 + 构建/工具配置 + 依赖清单与锁文件（独立类别 `includedKinds`：source/script/config/lockfile，进入 diff/材料/评审指纹，不混为 source；`unlisted` 仍只对 source 判定）；第三方/产物/证据/文档仍排除；`test_code_review` 仅测试源码；legacy 保持旧范围并输出 warning。
  - `src/flow-gates.ts`（新增）：`branchAndCleanBlockers(state,{requireClean,requireHead})` 统一检查需求分支（`ERR-GIT-010`）、工作区干净（`ERR-GIT-011`）与最新通过证据的 `gitHead`（legacy 回退代码指纹+warning）；新需求 blocker、legacy warning；`verifyBranchBlocker` 供 `req_verify` 入口/锁内使用（对所有需求生效）。
  - `src/gates.ts`：`DELIVERY_EXIT_STAGES`（code_review/test_code_review/testing/ga_analysis/ga）调用统一出口校验；`src/service/dev.ts`：`verify` 入口与锁内分支校验、`finalizeEvidence` 记录 `gitHead`/`gitBranch`/`dirty`；`src/types.ts`：`Evidence.gitHead/gitBranch/dirty`；`src/service/ga.ts`：`deliverGa` 交付前分支/干净/HEAD 校验，GA 文档记录 HEAD 与 canonical 接受键；`src/service/review-input.ts`：材料 diff 改用 `git diff <base>`（与评审哈希工作区口径一致），改动列表标注类别，列出设计清单解析错误。
  - `src/issue-codes.ts`/`src/issue-messages.ts`/`docs/ISSUE-CODES.md`：`ERR-GIT-010/011`；`index.js`：`req_verify` 描述；README/SPEC 同步。
- 测试：`test/wave1b-gates.test.mjs`（v2 评审范围含 build/scripts/config/lockfile 且仅改构建脚本/锁文件使 `codeReview` 哈希失效、test_code_review 仍仅测试；legacy 旧范围 + warning；错误分支 `req_verify` 拒绝 `ERR-GIT-010`；dirty 可跑测试且证据记录 `gitHead/gitBranch/dirty`，但脏工作区/提交后 HEAD 与证据不一致阻断出口；legacy 仅 warning）、`test/review-scope.test.mjs`（范围分类/哈希/材料/排除清单按新契约更新）。
- 问题与定位：`code_review` 只纳入 `source`，第一方构建脚本/构建配置/依赖清单/锁文件被排除且不使评审失效（`src/review-scope.ts`、`src/gates.ts` 的 `currentReviewHash`、`src/git.ts` 的 `reviewScopeFingerprint`），CR-18 无内容可审（E2）；工作区干净只在 `development`/`req_dev_start` 检查，`code_review`/`test_code_review`/`testing`/`ga_analysis`/`ga` 可带未提交改动通过；`req_review_input` 材料 diff 用 `base..HEAD`，而评审哈希含工作区脏内容；`src/service/ga.ts` 记录 `HEAD` 却不含未提交修复。
- 修复要求：
  - 将第一方 `build/` 脚本、构建配置、依赖清单/锁文件纳入 `code_review` 检视范围与评审失效指纹（作为独立类别，第三方仍排除）；`test_code_review` 按需纳入测试构建配置。
  - `code_review`/`test_code_review`/`testing`/`ga_analysis`/`ga` 前强制工作区干净（或明确策略，至少阻断 dirty）；评审材料 diff 与评审哈希口径一致；证据/GA 对应已提交 `HEAD`。
  - 分支与工作区（第三轮 J8 并入，不另设条目）：`req_verify` 先校验当前分支=需求分支；`testing`/`ga_analysis`/`ga` 出口统一检查 `currentBranch===state.branch`、工作区干净、HEAD 与证据指纹一致；允许 dirty 跑测试但不允许 dirty 交付。
- 验收/测试：批准后仅改构建脚本/锁文件必须重审；未提交源码改动不能通过 code_review/test/testing/GA 门禁；错误分支/未提交改动/HEAD 与证据不一致阻断；dirty 可运行测试但不能交付（`req_verify` 分支校验、testing/ga_analysis/GA 的 `currentBranch===state.branch` 检查）；材料 diff 与哈希口径一致；补回归测试。

### 34. 评审范围与缺陷证据准确性（P0，E3+E4+N1+A5.2）

- 状态：已完成（2026-12-18，第 1 波 B 组）
- 实现位置：
  - `src/review-scope.ts`：新增 `designDeclaredFilesResult` 区分「无设计件（present:false）」与「解析失败/注册表 errors」（`errors` → `ReviewScope.declaredErrors`），`designDeclaredFiles` 保留为兼容包装；`reviewScopeBlockers` 对 `declaredErrors` 输出 `ERR-GIT-004` blocker（fail-closed）并在 `review-input.ts` 材料单列解析错误。
  - `src/service/dev.ts`：`targetCovers` 改为精确匹配（TC ID 全等、路径规范化后相等或显式目录边界 `tests/a/` 覆盖其下测试；禁止双向裸子串/相似目录/后缀互认）；`GLOBAL_EVIDENCE_KINDS=["functional","test"]`，`evidenceScope` 不再把显式 `scope="global"` 的任意 kind（lint/smoke/nfr/unit/build）或缺失/未知字段当全局证据（legacy 仅 `functional`/`test` 按 kind 推断）；`globalVerifyPreflightBlocker`/`defectRegressionLayeredBlocker`/`defectAction` 统一用该判定；`verify` 拒绝 `scope="global"` 与 non-functional/test 的 names、`scope="targeted"` 与非 `["targeted"]` 的 names（不静默忽略），`names=["targeted"]`/省略可用。
  - `index.js`：`req_verify` schema/描述同步；README/SPEC 同步。
- 测试：`test/wave1b-gates.test.mjs`（设计注册表损坏 fail-closed 阻断评审范围/材料列出错误、无设计件 legacy 不误报；`TC-001` vs `TC-0010`、`tests/a/` vs `tests/ab/`、basename 不互认；`lint`/`smoke` 标 global 不得满足缺陷全局验证、missing kind 不默认 global；`scope="global"`+lint 与 `scope="targeted"`+functional 被拒绝且不执行/不记证据；`scope="targeted"` 省略 names 正常执行）、`test/rules.test.mjs`（旧证据夹具补 `kind:"functional"`）。
- 问题与定位：`src/review-scope.ts` 的 `designDeclaredFiles` 用 `catch` 吞错返回空清单，解析失败或注册表 `errors` 时跳过 `unlisted` 检查（fail-open，E3）；`src/service/dev.ts` 的 `targetCovers` 双向子串匹配（`TC-0010` 可覆盖 `TC-001`，E4）；`req_verify(scope="global", names=["lint"])` 会把任意命令标为全局证据并被缺陷全局验证/前置校验接受；`scope="targeted"` 时 `names` 被静默忽略（A5.2）。
- 修复要求：
  - `designDeclaredFiles` 区分“无设计件（旧夹具）”与“解析失败/注册表 `errors`”，后者返回错误并阻断评审。
  - `targetCovers` 对 TC ID/文件路径精确匹配或目录边界匹配，测试名用结构化结果映射，禁止双向裸子串。
  - 全局证据仅允许白名单命令/语义（如 `functional`/`test` 或明确配置的全局套件）；`scope` 与 `names` 不兼容时拒绝；`scope="targeted"` 时非空 `names` 报错或警告（不静默忽略）；`evidenceScope` 对缺失/未知字段不默认 `global`。
- 验收/测试：设计件损坏/注册表错误阻断评审；`TC-001` vs `TC-0010` 与相似目录名负例；`lint`/`smoke` 标 `global` 不得满足缺陷全局验证；targeted + names 有明确报错/警告；补测试。

### 35. 结构化接受匹配与约束升级绑定（含升级记录结构化引用）（P0，E8+N3+A5.5）

- 状态：已完成（2026-12-18，第 1 波 B 组）
- 实现位置：
  - `src/escalation-match.ts`（新增）：单一匹配器 `canonicalAcceptanceKey`/`canonicalAcceptanceKeys`/`effectiveAcceptedKeys`/`parseEscalationRef`/`splitEscalationRefs`/`escalationAcceptsKey`/`escalationAcceptsKeys`/`escalationAcceptsAnyKey`/`escalationAcceptsText`/`describeAcceptableKeys`；键类型 id（全等）/namespace（路径规范化精确，`scope:*`/`file:*` 显式通配）/label（规范化全等，≥2 字符）/wildcard（仅完整 `*`/`全部`）；`TC-*` 不作通配；不做子串；不读 `decision`。
  - `src/validation.ts`：`escalationAcceptsText` 改为统一匹配器兼容包装；`checkConstraintInheritance` 约束表新增 `接受项键` 列，待定约束要求来源列实际 `ESC-NNN` 且键被该升级 `acceptedItems` 精确接受（结构化缺列/缺键 `ERR-ESC-002`、不存在/未 resolved `ERR-ESC-001`、键未接受 `ERR-ESC-004` 并给可接受键清单/示例；legacy 推导+warning）；`checkRiskEscalationLine`/报告 §7「计划 vs 实际执行」（新增 `接受项键` 列，未执行 TC 须精确含该 TC-ID）/§8「未覆盖/未自动化条目」（新增 `接受项键` 列，legacy 从条目单元格推导精确键+warning）/报告正文风险行/计划风险行统一经该匹配器；所有引用 ESC 须存在且 resolved，多 ESC 时每个键至少被其一接受且每个引用升级须至少接受一个键；`formatValidation` 避免重复 `[CODE]`。
  - `src/types.ts`：`Escalation.acceptedItemKeys?`、`RequirementState.escalationRefMode?: "legacy"|"structured"`；`src/store.ts`：新建需求写 `escalationRefMode:"structured"`；`src/service/ga.ts`：`escalateAction(resolve)` 逐项 canonical 校验（无效/空/单字符 `ERR-ESC-003` 不写 state）、保存原文 + `acceptedItemKeys`、回显 canonical 键；`src/service/review-input.ts`/`src/service/ga.ts`/`src/service/common.ts`：评审材料、GA 文档、`req_status` 展示 canonical 接受键；`reconcile.ts`（`file:<path>`）、`smoke.ts`（`smoke:browser`）、`review-scope.ts`（`scope:<path>`/`scope:*`）全部改用统一匹配器。
  - 模板/检查项/文档：`spec/templates/test-report.md`（§7/§8 表头加 `接受项键` 与风险行说明）、`spec/templates/test-plan*.md`（风险行提示）、`src/constants.ts`（P1/P2/simple 约束表加 `接受项键` 列与说明、简报去掉 decision 口径）、`spec/checklists.json`（P1-13/P2-13/SM-13、CR-17、TS-16 同步）、重新生成 `src/generated/*` 与 `docs/ISSUE-CODES.md`（`ERR-ESC-001..004`）；README/SPEC 同步。
- 测试：`test/escalation-structured-ref.test.mjs`（新建：键规范化/精确匹配 TC-001 vs TC-0010、UI/NFR/REQ、file/scope/smoke 路径与通配、`TC-*` 非通配、`decision` 不放行、解析/紧凑引用；报告 §7/§8 structured 缺键 `ERR-ESC-002`、键未接受 `ERR-ESC-004` 列可接受键清单、未知/未 resolved `ERR-ESC-001`、显式 `*` 通过、legacy 列推导告警且精确；风险行显式键/紧凑/无键/拒绝/多 ESC 联合与单个升级不匹配、无 ESC；约束来源 `ESC-` 非实际 ID、错误 ESC、decision 仅文本、缺列；`req_escalate` 存储原文+canonical、无效项 `ERR-ESC-003` 不落盘与回显；材料/GA 展示 canonical 键）、更新 `test/constraint-inheritance.test.mjs`、`test/design-coverage-gate.test.mjs`、`test/escalation-regression.test.mjs` 等旧过宽夹具。
- 问题与定位：`src/validation.ts` 的 `escalationAcceptsText` 双向子串匹配（`TC-001` 接受 `TC-0010` 等）且与 `src/review-scope.ts` 的 `acceptsScopePath` 规则不一致（A5.5）；`checkConstraintInheritance` 的待定约束由 `escalationDisposesPendingConstraint` 用 `decision` 自由文本双向子串匹配（“拒绝待定约束A”也放行），`source` 只需含 `ESC-` 字符串即可、不绑定实际接受的 ESC ID（E8）。**补强（2026-12-18）**：根因还包括文档里「被接受的项」没有结构化表示——`validateTestPlan`/`validateTestReport` 只有 `升级ID` 列，匹配时用整行/整段正文（条目/风险行）与 `acceptedItems` 做双向子串（`validation.ts:2310-2365/3004-3062/3093-3173`）；风险行含「人工走查」即可匹配一大段正文；`req_escalate(resolve)` 原样保存自由文本接受项（`src/service/ga.ts:259-270`）；错误信息不给出可接受键。需要「结构化引用字段 + 精确接受键 + 跨交付件统一口径 + 可接受键清单」。
- 修复要求：
  - 统一接受匹配器：ID/路径精确匹配，标签规范化严格匹配，通配仅显式 `*`/`全部`；ID 类条目禁止子串；`escalationAcceptsText` 与 `acceptsScopePath` 共用同一实现。
  - 待定约束只认 `resolved` 且 `acceptedItems` 精确接受该约束的升级，并校验来源列 ESC ID 与该升级一致；删除 `decision` 自由文本口径。
  - 补“拒绝/不接受该约束不得放行”“引用错误 ESC 不得放行”负例，并替换现有过宽测试。
  - **结构化引用与精确键（设计 §4.4）**：新增 `src/escalation-match.ts` 单一匹配器（`canonicalAcceptanceKey`/`parseEscalationRef`/`escalationAcceptsKey`/`escalationAcceptsKeys`/`describeAcceptableKeys`；`escalationAcceptsText` 改为兼容包装、不再子串）；键类型 `id`（`TC-001`/`REQ-001`/`UI-001`/`NFR-001` 等，全等）、`namespace`（`smoke:browser`/`file:<path>`/`scope:<path>`/`nfr:<id>`，路径规范化精确；`scope:*`/`file:*` 仅显式通配）、`label`（规范化后全等）、`wildcard`（仅完整项 `*`/`全部`）；`acceptedItems` 由 `req_escalate(resolve)` 校验（空/无效项 `ERR-ESC-003` 不写 state）、保存原文 + `acceptedItemKeys`（canonical）并回显。
  - **文档结构化字段/模板**：测试报告 §7「计划 vs 实际执行」与 §8「未覆盖/未自动化条目」表新增 `接受项键` 列（`升级ID | 接受项键`；可多值）；约束继承表（P1/P2/简易设计）新增 `接受项键` 列且 `来源/依据` 必须解析出实际 `ESC-\d{3}`；正文风险行必须写 `接受项键：<key1>、<key2>`（或紧凑 `ESC-001[TC-007]`），正文只作说明；`legacy` 文档（缺列/无键）从条目/单元格/显式 token 推导键（精确匹配）+ warning，`structured` 新需求缺键报 `ERR-ESC-002`；匹配规则两种模式一致，不恢复子串。
  - **跨交付件一致口径**：`checkAcceptedEscalation`/`checkRiskEscalationLine`/`checkConstraintInheritance`/`escalationDisposesPendingConstraint`/`validateTestPlan`/`validateTestReport`/`reconcile.ts` 的 `file:<path>`/`smoke.ts` 的 `smoke:browser`/`review-scope.ts` 的 `scope:<path>` 全部经同一匹配器；计划 vs 实际/未覆盖条的 TC 接受改由「`接受项键` 精确含 TC-ID」得出，不再用 `item.includes(tc)`/整行文本；约束键默认取约束文本规范化 label 或显式键；`review-input.ts`/`req_status`/GA 展示 canonical 键。
  - **错误信息**：统一模板列出期望键、该升级已接受 canonical 键、可接受键清单、`req_escalate(resolve, acceptedItems=[...])` 示例与精确匹配说明；保留旧文案关键词（升级不存在/未 resolved）并附码 `ERR-ESC-001/002/004`。
  - **迁移/衔接**：`state.escalationRefMode` 缺省 legacy、新需求 structured；旧 state 无 `acceptedItemKeys` 现场 canonical；旧夹具/过宽测试更新（去掉子串接受，补齐 `接受项键` 列/键）；与第 50 项零适用、第 47/58 项 TC 身份、第 34 项精确 token 原则、第 74 项澄清包、第 65/69 项评审口径衔接，不新建第二套匹配器/字段体系。
- 验收/测试：`TC-001` 不接受 `TC-0010`；`acceptedItems` 精确匹配；`decision="拒绝待定约束A"` 不放行；来源 ESC 与升级不匹配阻断；补负例并替换过宽测试。**新增**：`TC-001`/`TC-0010`、`UI-001`/`NFR-001`、`file:src/a.css` vs `.bak`、`scope:<path>`/`scope:*`、`smoke:browser` 精确；`TC-*` 不视为通配、`*`/`全部` 仅完整项；测试报告 §8 行缺 `接受项键`（structured）`ERR-ESC-002`、键未被该 ESC 接受 `ERR-ESC-004` 且列可接受键清单；计划 vs 实际 TC 未执行必须以 TC-ID 键精确接受；风险行无键/引用多 ESC 的联合校验；约束继承来源含 `ESC-` 但非实际 ID 不放行、`decision` 不放行；`req_escalate` 存原文+`acceptedItemKeys`、无效项 `ERR-ESC-003`、回显/状态/评审材料展示；legacy 旧文档 warning 兼容；`test/escalation-structured-ref.test.mjs` 新建并更新既有 `escalation-regression`/`design-coverage-gate`/`constraint-inheritance`/`review-scope`/`ui-smoke-gate`。
- 补充设计：docs/2026-12-18-efficiency-followup-design.md §4.4（另有 `TODO.md` 原 35 项目标保留）

### 36. 交付物审计范围与根 build/ 放行（P1，E5+E6）

- 状态：已完成（2026-12-18，第 1 波 B 组）
- 实现位置：
  - `src/deliverables.ts`：仓库根 `build/` 不再整目录放行，仅白名单构建/清理脚本（`.sh/.ps1/.bat/.cmd` 或 `build.*`/`clean.*`/`rebuild.*` 的 `.js/.mjs`）为 `script`；其余（`build/bundle.js`、`build/assets.json`、`build/index.html` 等）判为结果产物（新规则 `output.build-generated`）；嵌套 `*/build/**` 仍禁止；`review-scope` 分类与之一致（新需求为 script，生成物排除）。
  - `src/git.ts`：`auditGitDeliverables(codeDir, baseCommit?, {full?})` 默认只审计本需求 `base..HEAD` ACMR 改动 + 已暂存（`git diff --cached`）内容（历史遗留被追踪产物不阻断无关需求门禁）；`full:true` / 新增 `auditAllTrackedDeliverables` 执行全仓 `git ls-files` 审计；阻断文案保留 `git rm --cached <path>` 指引；`violations[].sources` 增加 `staged`。
  - `index.js`：`req_doctor` 新增 `full` 参数（CLI `--full`），输出全仓历史遗留禁止产物的逐项明细；`gates.ts` 门禁仍调用默认范围审计；README/SPEC/`req_doctor` 描述同步；与 TODO 29 的忽略初始化/迁移名称预留（后续波次实现，不冲突）。
- 测试：`test/wave1b-gates.test.mjs`（根 build 白名单脚本允许；`build/bundle.js`/`build/assets.json`/`build/main.html`/嵌套 build 拒绝；历史已追踪 `build/bundle.js` 不阻断默认审计但全仓审计报告；新需求提交 `build/assets.json` 被范围审计阻断并给 `git rm --cached` 指引）、`test/build-toolchain-deliverables.test.mjs`（新增根 build 生成物负例）、`test/git-delivery-hygiene.test.mjs`（历史被追踪证据改为默认不阻断 + full 审计报告 + 新提交仍阻断）、`test/issue-migration.test.mjs`（全仓审计用 `full:true`）。
- 问题与定位：`src/git.ts` 的 `auditGitDeliverables` 无条件全仓 `git ls-files`，历史遗留产物阻断所有后续需求（E5）；`src/deliverables.ts` 把根 `build/**` 全部归 `script` 放行，`build/bundle.js`、`build/assets.json` 等生成物可入库（E6）。
- 修复要求：
  - 门禁默认只审计本需求 `base..HEAD` 新增/修改/改名路径 + 暂存/新增内容；全仓历史卫生改为显式 `req_doctor --full` 或一次性迁移命令并输出明细。
  - 根 `build/` 仅按脚本扩展名/明确白名单放行（或迁移到 `scripts/build/`）；补根 `build/` 生成物负例；既有测试按新边界更新。
- 验收/测试：历史遗留产物不影响无关需求门禁；本需求新增生成物仍阻断；根 `build/bundle.js`、`build/assets.json` 被拒；`req_doctor --full` 输出全仓明细；补测试并更新 `test/git-delivery-hygiene.test.mjs` 旧预期。

### 37. 非阻塞观察 ownerStage 承接语义（P1，E7）

- 状态：已完成（2026-12-18，第 1 波 B 组）
- 实现位置：
  - `src/store.ts`：`openObservations(state, reachableStages = [])` 只返回当前阶段需处置的观察（`ownerStage` 缺失或等于当前阶段 → 当前阻断；`ownerStage` 位于之后可达阶段 → 承接放行，到达承接阶段后重新进入阻断）。
  - `src/gates.ts`：新增 `stagesAfter(state)`（沿 `nextStage` 计算后续阶段）与 `blockingObservations(state)`；`canAdvance` 改用 `blockingObservations` 并在阻断文案标出承接阶段；`src/service/review.ts`：观察 `ownerStage` 缺省由「下一阶段」改为「当前阶段」（未指定则当前闭环）；`src/service/common.ts`：`req_status` 分别展示当前阶段需处置与待承接阶段观察数量/明细；评审材料继续展示 ownerStage/状态/处置结论（口径一致）；`src/types.ts`：`Observation.ownerStage?` 可选（旧 state 缺省按当前阶段）。
- 测试：`test/review-observations.test.mjs`（`ownerStage=development` 提升自 simple_review 时允许推进到 development、到达/离开 development 前未处置阻断、处置后放行；无 ownerStage 或等于当前阶段立即阻断；`ownerStage=testing` 允许穿过 development/code_review/test_design/test_code_review、离开 testing 前未处置阻断；已 disposed 放行；旧观察缺 ownerStage 兼容）。
- 问题与定位：`src/service/review.ts`、`src/store.ts` 的 `openObservations`、`src/gates.ts` 的 `canAdvance`：`Observation.ownerStage` 只在展示/校验中使用，`openObservations` 汇总全部未处置观察，在当前阶段即阻断全部，观察无法承接到指定阶段（E7）。
- 修复要求：明确语义——允许推进到 `ownerStage`；离开承接阶段前必须处置完毕；`ownerStage` 为当前阶段或未指定时当前闭环；`canAdvance`/`status`/测试同步；保留未处置阻断但按阶段判断。
- 验收/测试：`ownerStage=testing` 的观察允许推进到 testing、离开 testing 前未处置则阻断；`ownerStage` 为当前或无指定时当前阻断；status 与门禁一致；补测试。

### 38. 关键词触发收敛（P1，E9）

- 状态：已完成（2026-12-18，第 3B 波）。实现位置：`src/ui-design.ts`（`isUiRequirement` 仅看显式声明、功能/功能原型章节内的 UI-NNN、界面分类章节与结构化元素/映射表；范围外示例不触发；UI 映射行新增 `states`/`actions`/`counterexamples` 解析）、`src/smoke.ts`（显式 `SMOKE_ASSETS_OK count=0` 且无资源明细时合法，浏览器证据仍由门禁要求）、`src/validation.ts`（`riskLineRequiresAcceptance`：否定语境如「无需人工确认」「不存在未自动化项」不要求升级，含 ESC/接受项键的结构化风险行仍要求；`lifecycleSourceLines` 过滤「不涉及用户会话」等否定声明后再判生命周期）；测试：`test/keyword-trigger-convergence.test.mjs`。
- 问题与定位：`src/ui-design.ts` 全文扫描 `UI-NNN`/界面章节词，范围外/示例可能误判；`src/smoke.ts` 要求至少一条静态资源明细，纯内联单文件页面误失败；`src/validation.ts` 风险关键词不识别否定语境（“无需人工确认”也要求升级）；连接/会话/异步关键词扫描全部上游正文（“不涉及用户会话”误触发 TC）。
- 修复要求：UI 判定仅看显式声明、功能/UI 章节与声明过的元素 ID；允许显式 `SMOKE_ASSETS_OK count=0`（保留浏览器证据）；风险校验基于结构化风险表而非任意正文；生命周期由设计条目/显式声明确定；补否定语境/纯内联页面/范围外示例负例与正例。
- 验收/测试：范围外示例不触发 UI 门禁；“无需人工确认”“不存在未自动化项”不要求升级（结构化风险表命中仍要求）；“不涉及用户会话”不强制终态守卫 TC；纯内联页面 `count=0` 通过（浏览器证据仍必填）；补测试。

### 39. 删除 allowCommit 文档提交 opt-in（P1，A3+N7）

- 状态：已完成（2026-12-18，第 0 波）
- 实现位置：`src/docsync.ts` 删除 `DocCommitOptions`/`allowCommit` 参数与全部提交逻辑，`commitRequirementDocs(state)` 恒返回 `{ skipped: true, warning }`；`syncRequirementDocs(state)` 只做本地导出并返回「不提交 git」；`src/service/clarify.ts`、`src/service/review.ts`、`src/service/ga.ts` 调用同步更新并修正注释；`README.md`/`docs/SPEC.md` 同步「docs/REQ-* 永不提交、无 opt-in」。
- 测试：`test/git-delivery-hygiene.test.mjs`（无 opt-in 时跳过且无 commit；旧调用者仍传 `{allowCommit:true}` 也不产生 commit 且 docs 不入 git）、`test/plugin.test.mjs`（忽略 docs 的仓库仍本地导出，`commitRequirementDocs` 与旧参调用均 skipped，无 docs 提交/索引）、`test/low-risk-cleanup.test.mjs`（源码不含 allowCommit、函数只接受 state、恒返回 skipped）。
- 问题与定位：`src/docsync.ts` 的 `commitRequirementDocs({ allowCommit: true })` 提交 `docs/REQ-*/**` 与 `src/deliverables.ts` 的交付物审计矛盾；插件初始化仓库的 `.git/info/exclude` 含 `docs/REQ-*/`，`check-ignore` 使 opt-in 直接失败；已有仓库提交后被审计阻断（A3）。
- 修复要求：删除 `allowCommit` opt-in（接口/实现/测试/`README.md`/`docs/SPEC.md` 同步），`docs/REQ-*` 永不进入 git；不采用“审计豁免 `docs/REQ-*`”方案；保留本地导出与失败告警。
- 验收/测试：`commitRequirementDocs` 不再提交 docs，本地导出仍可用并告警；`check-ignore`/审计无矛盾；更新 `test/git-delivery-hygiene.test.mjs`、`test/plugin.test.mjs` 等旧 opt-in 断言。

### 40. GA 测试结论结构化推导（P1，A4）

- 状态：已完成（2026-12-18；第 3A 组已实现结构化推导，第 3B 波补充 `deriveTestConclusion` 导出与回归测试）。实现位置：`src/service/ga.ts`（`deriveTestConclusion(state, testReport)`：优先 `validateArtifact("test-report").data.finalVerdict`，结构化通过且无未关闭缺陷才写「通过」，失败写「未通过（见测试报告）」，legacy 仅在无校验错误/无未关闭缺陷且「最终结论」严格枚举 PASS/通过时写「通过」；不用全文正则）；测试：`test/wave3b-smoke-integrity.test.mjs`（未通过文本/否定文本/未关闭缺陷不写通过）。
- 问题与定位：`src/service/ga.ts` 用 `/PASS|通过/.test(testReport)` 决定 GA 文档测试结论，“未通过/不通过/报告里的通过字样”都会误判为通过（A4）。
- 修复要求：从结构化测试结果/测试报告校验器推导（全部计划 TC 通过、无失败/未执行未接受项、无未关闭缺陷才写通过），不能靠全文正则；补失败/否定文本/通过三组测试。
- 验收/测试：测试失败报告写未通过；报告含“未通过/不通过”不误判；结构化全通过才写通过；补三组测试。

### 41. A5 低危清理（P2，A5.1/3/4/7/8）

- 状态：已完成（2026-12-18，第 0 波）
- 实现位置：
  - `src/service/review.ts`：证据正则改为 `VERIFIABLE_EVIDENCE`（`#`/`:`/`/`、`§N`、`第 N 行`、具体文件扩展名路径、`EV-NNN`、`sha256`），不再用裸 `md` 子串放行普通英文词。
  - `src/review-scope.ts`：删除冗余第二个 `if`，保留单一 `state.stage !== "code_review"` 守卫并加注释说明 `test_code_review` 有意不做范围蔓延检查（产品源码改动另列供 TR-03）。
  - `src/improvements.ts`：删除提交第二遍重复校验 `forEach`（校验仍全量 all-or-nothing，第二遍只做变更）；`sourceIds` 去重见第 43 项。
  - `src/git.ts`：`significantStatus` 改用 `git status --porcelain -z --untracked-files=all`，`statusEntriesZ` 按 NUL 解析（rename/copy 消费原路径字段），非 ASCII 路径不被 git 引号/八进制转义。
  - `src/service/mode.ts`：注释更新为 `clarifying`/`clarification_review` 与简易 `simple_design`/`simple_review` 实际流程。
- 测试：`test/low-risk-cleanup.test.mjs`（`recommend`/`checked the implementation` 等裸文本被拒，`.md#§`/`file:line`/`第 N 行`/`EV-001`/`sha256` 通过；`test_code_review`/`testing` 范围检查返回空；非 ASCII 源文件未跟踪/已提交/修改/忽略路径行为；allowCommit 移除；mode.ts 注释阶段；review-scope 与 improvements 行为由既有 `review-scope`/`rules` 测试回归）。
- 问题与定位：`src/service/review.ts` 证据正则 `/[#：:\/.]|md/i` 的 `md` 分支过宽（`recommend` 也通过，A5.1）；`src/review-scope.ts` 第二个 `if (state.stage !== "code_review") return` 冗余死代码（A5.3）；`src/improvements.ts` 第二遍 `forEach` 重复校验且永不触发（A5.4）；`src/git.ts` 的 `statusPath` 解析未处理 `core.quotePath` 八进制转义（改 `-z` 或反转义，A5.7）；`src/service/mode.ts` 注释过期（A5.8）。
- 修复要求：逐项清理——去掉过宽 `md` 分支或改为 `\b\w+\.md\b`；删除冗余 `if` 并补注释说明 `test_code_review` 不做蔓延检查是有意的；删除重复 `forEach`；`statusPath` 改 `-z` 或反转义；更新 `mode.ts` 注释为 clarifying/clarification_review/simple_design/simple_review。
- 验收/测试：逐项断言；`quotePath` 至少覆盖非 ASCII 文件名；补测试。

### 42. 评审材料分页校验（P2，A5.6+N4）

- 状态：已完成（2026-12-18，第 0 波）
- 实现位置：`src/service/review-input.ts` 新增 `parsePart`（非负整数且 `< totalParts`，否则报错且不写 `partsRead`）与 `parsePageChars`（2000–20000 整数，非法拒绝不 clamp）；`ReviewInputDelivery.pageChars?` 记录页宽；`recordDelivery` 对同一材料（`artifactHash`+`digest` 相同）拒绝不同页宽/页数并记录 `pageChars` 到投递记录与事件；省略 `pageChars` 时沿用已记录页宽（新投递默认 6000）；材料变化才重开投递。`index.js` 的 `req_review_input` schema 暴露 `pageChars` 并更新 `part` 描述。
- 测试：`test/review-pagination.test.mjs`（`part=0.5`/负数/越界报错且不产生/不污染 `partsRead`；`pageChars` 中途改变被拒、省略时沿用 2000、非法 `pageChars` 被拒；2000 字宽完整取页后「材料已取完」且 `assertReviewInput` 通过；记录含 `pageChars`/`totalParts`；schema 暴露 `pageChars`）；既有 `isolation`/`simple-mode-minor`/`change-extension` 等取页流程回归通过。
- 问题与定位：`src/service/review-input.ts` 非整数 `part`（如 0.5）产生 `undefined`/污染 `partsRead`（A5.6）；`pageChars` 服务端支持但 `index.js` schema 未暴露；不同 `pageChars` 混用导致 `totalParts`/`partsRead` 的“取完”判定失真；投递记录未保存分页宽度。
- 修复要求：`part` 必须非负整数并校验范围；schema 暴露 `pageChars` 或固定/校验其不变；投递记录保存 `pageChars`（或 offset token），参数变化拒绝重新投递；补小数/越界/变更页宽测试及完整取页流程测试。
- 验收/测试：`part=0.5` 报错不污染 `partsRead`；越界拒绝；变更 `pageChars` 拒绝重新投递；完整取页流程通过；补测试。

### 43. 改进项与预设缓存小问题（P2，B5）

- 状态：已完成（2026-12-18，第 0 波）
- 实现位置：`src/pending-presets.ts`（新增）`createPendingPresetCache`（容量上限淘汰最旧、TTL 惰性过期、delete/clear）；`index.js` 用该缓存替换无限增长的 `Map`，新增 `CONFIG_DEFAULTS.pendingPresetLimit=100`、`pendingPresetTtlMs=600000`，`agent/disposed` 时清除对应条目；`src/improvements.ts` `ImprovementItem.sourceIds` 按来源需求 ID 去重 `sourceCount`（同需求多次/同批多次 merge 不再虚增，不同需求才 +1；旧条目首次合并保留旧计数并记录 ID）；`src/types.ts` 增加 `sourceIds?`。
- 测试：`test/pending-presets.test.mjs`（容量淘汰/刷新顺序、TTL 边界过期、delete/clear、默认上限、index.js 接线与 disposed 清理）、`test/rules.test.mjs`（同需求重复提交与 mergeInto 时 `sourceCount` 保持 1，不同需求合并升为 2，旧断言按新契约更新）。
- 问题与定位：`index.js` 的 `pendingPresets` 只增不删（agent 永不创建时泄漏，B5）；`src/improvements.ts` 的 `sourceCount` 未按来源需求 ID 去重，同一需求多次 merge 会虚高。
- 修复要求：`pendingPresets` 加容量上限/超时清理/agent disposed 清理；`sourceCount` 按来源需求 ID 去重，同一需求 merge 多次不虚高；补测试。
- 验收/测试：超限/超时/disposed 后清理；同一需求多次 merge `sourceCount` 不虚高；补测试。

### 归类复用说明

- B1 重复指纹计算 → 并入 TODO 27/OPT-09（先做单次 `canAdvance` memo，持久缓存按 F10 修正后启用）。
- B2 长命令持锁 / B3 进程内锁 → 并入 TODO 23/OPT-05（已修订设计：两阶段锁 + 跨进程锁；先修 F2）。
- B4 脱敏规则单一 / N8 证据日志与评审材料脱敏 → 并入 TODO 30/OPT-12（设计已扩展到 evidence 日志预览、评审材料、GA 展示）。

## 测试设计隔离与设计驱动补强（2026-12-18 新增，承接 TODO 第 1 项 / 第三轮 I5，已设计待实施）

> 设计文档：`docs/2026-12-18-test-design-isolation-design.md`（实施级设计：接口草案、状态字段、门禁、模板、测试计划、PR 拆分与风险）。以下第 44～49 项与设计章节一一对应（44↔§3.1、45↔§3.2、46↔§3.3、47↔§3.4、48↔§3.5、49↔§3.7），实施前先读对应章节与 §3.8 PR 任务卡。第 1 项已完成的注册表/覆盖矩阵/存在性/契约/计划 vs 实际/结构化接受**全部保留**；第 31～43 项与 OPT-01/07/09/10 的关系见设计 §2.3，本方案复用而不重做（I1/I3/I6/I7/N2、E4/N1 按设计 §3.4 复用既有条目/修复）。**2026-12-18 最新评审修订：第 44 项改为复用现有 `req-tester` 的隔离 assignment（不新增角色/预设，`roles.js`/`cordis.patch.yml` preset 数不变）；隔离须由 Host assignment-scoped 工具 allowlist/能力收口或隔离沙箱 workspace 强制，无法验证时 fail-closed；设计文档同名已同步修订。**

### 44. 现有 `req-tester` 的隔离 assignment 与设计侧材料通道（P0，2026-12-18 新增；2026-12-18 评审修订）

- 状态：已完成（第 2B-3B 组：req_test_basis / req_test_design / 隔离 assignment 工具层策略与 fail-closed / 冻结切换；真实 Host 运行时端到端以 fake runtime + 生命周期测试验证，真实 Host 集成留待运行环境验证）
- 问题/目标：`test_design` 当前作者是 `req-tester`（`engineer` 能力面，有文件/搜索/shell 工具），测试设计阶段可读源码、dev-report、git diff、证据；`src/service/common.ts` 指令还允许“可以先看全部材料”；阶段顺序在 `code_review` 之后，测试计划无法证明是在实现之前、仅依据设计形成的（I5）。**2026-12-18 最新评审修订：不新增角色/预设**（`roles.js`/`cordis.patch.yml` 的 preset 数与角色清单不变），改为复用现有 `req-tester` 的**隔离 assignment（design-isolation）**：`test_design` 的 design-isolation assignment 只接触设计侧材料（`req_test_basis`）、输出 `test-plan`；随后同一 `req-tester` 以普通测试实现 assignment 读取冻结计划与代码、编写测试并执行测试；`test_design` 按 assignment（阶段+子阶段：design-isolation / test-implementation）解析作者与工具范围，`stageAuthorFor` 仍解析到 `req-tester`（结合 assignment 判定）。**assignment 级隔离必须由可执行机制强制**：Host assignment-scoped 工具 allowlist/能力收口（隔离 assignment 会话不暴露文件/搜索/shell/提问/子代理等工具），或无法访问真实仓库的隔离沙箱 workspace；**仅提示词/简报隔离不接受**；若 Host/环境无法提供可验证隔离，必须 fail-closed 阻断并提示升级，不得假装隔离。新增设计侧材料工具 `req_test_basis`（分页、整数 `part`、`pageChars` 固定并记录、完整投递 `digest`/`basisHash`/`partsRead` 写入 state，证明隔离 assignment 中的 `req-tester` 看到的确切设计输入）；`req_brief`/`relevantArtifacts`/`statusText`/banner/persona 同步；删除“可以先看全部材料”指令；`req_artifact(test-plan)` 在 design-isolation assignment 阶段仅该隔离 assignment 的 `req-tester` 可提交，普通测试实现 assignment / 越权提交被拒。
- 修复要求（与设计 §3.1 一致）：
  - 材料只含设计侧：`requirement.md`、`qa.md`、`feasibility.md`、`clarification.md`/`design-p1.md`/`design-p2.md`（或 `design-simple.md`）、设计条目注册表、设计测试点目录（TDP）、验收口径语义、NFR、契约/UI 元素、约束继承、范围外、技术栈、设计冻结状态、最近重开说明；**明确排除**源码、测试代码、git diff、`dev-report.md`、`agents-guide.md`/`AGENTS.md`、evidence 日志/`EV-`、`test-report.md`、缺陷记录、代码目录实际内容/文件清单、`state.json`/`events.jsonl` 原文；构建后断言排除集不泄露真实内容。
  - `req_test_basis` 仅 enforced 的 `test_design(plan)` 且由处于 design-isolation assignment 的 `req-tester` 调用；`part` 必须非负整数且不越界（不沿用 `Number(part) || 0`），`pageChars` 2000–20000、首次取页后固定并记录（变化拒绝），材料变化（`basisHash`/`digest` 变）重置 `partsRead` 并要求从 part 0 重取；投递记录经 `withState` 写入并锁内复核（不新增 `withLock`+`saveState` 旁路）。
  - Assignment 隔离机制（不新增角色/preset）：`roles.js` 不新增测试设计角色/新角色类型，`cordis.patch.yml` 的 preset 数不变；隔离通过 Host assignment-scoped 工具 allowlist/能力收口或隔离沙箱 workspace 实现，插件记录实际生效策略（`toolPolicy`：隔离机制、允许工具清单/沙箱标识）并校验机制可用；`index.js` 增 `req_test_basis` 与“测试设计隔离 assignment”委派提示（仍委派 `req-tester`）；`common.ts` 的 `req-tester` 指令按 assignment 区分：design-isolation assignment 只依据设计侧材料设计并提交计划，test-implementation assignment 只按冻结计划实现与执行、不得以阅读实现/dev-report 改写设计期望；隔离机制不可用/自检失败 → fail-closed 阻断并提示升级（不得降级为仅提示词隔离）。
  - 与第 1 项关系：设计条目注册表仍是唯一设计输入来源，`req_test_basis` 只是把它与设计语义（TDP 目录）打包投递；不复制另一套注册表。与 TODO 42 分页校验同口径但不依赖其先完成。
- 验收/测试要点（设计 §3.9-A，详见 `test/test-design-isolation.test.mjs`、扩展 `test/isolation.test.mjs`）：
  - 不新增角色/预设：`roles.js`/`cordis.patch.yml` 的 preset 数与角色清单不变，`req-tester` 保持唯一测试角色；banner/委派提示/persona/简报按 assignment（design-isolation / test-implementation）同步。
  - 隔离 assignment 由可执行机制强制：Host assignment-scoped allowlist/能力收口下隔离会话访问文件/搜索/shell 被拒（工具不可用或被策略拒绝），隔离沙箱 workspace 无法访问真实仓库；仅提示词隔离不通过；隔离机制不可用/自检失败 → fail-closed 阻断并提示升级。
  - `req_test_basis` 越权（角色/assignment/阶段/legacy）拒绝；材料含全部设计侧来源与 TDP 目录及摘要，不含任一实现侧来源真实片段；分页完整取完才可提交计划；`part=0.5`/负数/越界/换 `pageChars` 报错且不污染 `partsRead`；材料变化后旧页失效；投递记录/事件与 assignment 记录（`assignmentId`/`toolPolicy`/输入 digest/时间）写入正确。
  - 普通测试实现 assignment 或隔离期外的 `req-tester` 在 plan 提交 `test-plan` 被拒；隔离 assignment 未取完材料/无 TDP/占位 oracle 被拒；合规计划由隔离 assignment 的 `req-tester` 成功提交；随后同一 `req-tester` 以测试实现 assignment 读取冻结计划写测试并执行；旧需求（legacy）不启用隔离 assignment，仍走既有 `req-tester` 流程并给出 warning。
- 设计：docs/2026-12-18-test-design-isolation-design.md（已同步修订为现有 `req-tester` 隔离 assignment）

### 45. 设计驱动测试点目录与强 oracle 校验（P0，2026-12-18 新增）

- 状态：已完成（第 2B-3B 组：TDP 目录、强 oracle 校验、计划 9 列/设计依据/覆盖/空泛覆盖、设计可测性检查项与模板）
- 问题/目标：设计注册表只有条目 ID/引用，没有 NFR/验收口径语义/状态迁移/异常边界/交付文件等可测试语义；`validateTestPlan` 的覆盖/存在性/契约检查只校验 ID 引用与单元格长度，`预期=通过` 也能过；无法机械拒绝空泛 TC 与占位 oracle（I8）。新增 `src/test-points.ts` 的 `TestDesignPoint`（`TDP-NNN`，字段 `id, kind, sourceEntryIds, designStatement, observableOracle, boundaryOrNegative, evidenceMode, priority, sourceSection`；kind 含 `acceptance`/`acceptance-semantics`/`contract`(IF/FIELD/FRAME/UI)/`state-transition`/`error-boundary`/`nfr`/`delivery-file`）与确定性目录；`src/oracle-validate.ts` 强 oracle 校验；test-plan/test-plan-simple 的 TC 表新增 `设计测试点`、`正向 oracle`、`反向/边界 oracle`、`证据模式` 列与 §1 设计依据/摘要；每个 TDP 至少 1 个 TC、空泛覆盖/复制 TC 机械拒绝；设计阶段新增可测性检查项 CL-17/P1-14/P2-14/SM-15 与可测性校验（enforced），不可判定项在设计评审阻断或升级。
- 修复要求（与设计 §3.2 一致）：
  - 抽取规则确定性：REQ 验收标准 → acceptance；验收口径语义逐条 → acceptance-semantics（四项占位/缺失 error）；IF/FIELD/FRAME/UI → contract（含生产端→传输帧→消费端/映射）；状态矩阵/状态转移表行 → state-transition（“无状态”须给理由）；IF 错误码与异常/错误/边界表 → error-boundary；适用 NFR 行 → nfr（H2 后 `nfrId=NFR-NNN`+`sourceEntryIds=[NFR-NNN]`，未引入前按行文本+类别+归属；零适用 NFR 合法，H3）；注册表 `files` → delivery-file；TDP 按固定 kind 顺序/来源顺序分配，`digest` 确定；生成错误（缺列/畸形/占位/不可测）catalog error `ERR-TEST-022`，enforced 下 fail-closed，legacy 不生成/不校验。
  - 强 oracle：占位/空泛词表（通过/正常/OK/符合预期/已实现/无异常/…）error；automated 需“可观察锚点（数字/引号字面量/路径/路由/选择器/实体或错误码/异常或状态字面量）+ 可观察谓词”；`反向/边界 oracle` 对 contract/delivery-file/error-boundary/state-transition TDP 缺失败信号 error；`证据模式` 枚举 automated/manual/review，manual/review 需观察流程且报告侧须获真人 `acceptedItems` 接受；弱 oracle（仅文件存在/仅调用/实现细节）warning 供评审补充；不追求纯正则全能，人工评审与抽样 mutation 兜底。
  - 覆盖与空泛：每个 TDP 至少一个 TC；TC 必须列 ≥1 TDP；通配符/孤儿 error；TC 映射 ≥2 个 TDP 时每个 TDP 的来源 ID 或具体 token 必须出现在 TC 文本中；步骤+正反向 oracle 完全相同的两个 TC 若 TDP 集合不同 error；`设计依据` 的材料摘要必须等于 state 中隔离 assignment 的 `req-tester` 完整投递的 digest、TDP 摘要等于当前 catalog digest，否则 `ERR-TEST-021`；设计变化不一致 `ERR-TEST-031`。
  - 设计可测性：`validateClarification`/`validateP1`/`validateP2`/`validateSimpleDesign`（enforced）调用 `buildTestPointCatalog`（`scope: "p1"|"full"`）并把 catalog errors 作为 error；模板补“设计条目须可观察、可判定并生成 TDP”说明；设计评审材料追加 TDP 目录预览；检查项 CL-17/P1-14/P2-14/SM-15。
  - 与第 1 项/其他关系：§6 设计条目覆盖矩阵、§7 存在性/负向、§11 契约接线**保留**；TDP 是其语义层，不替代；I8 从“数量”转向 oracle 强度由 TS-23/TR-08 与上述规则共同承担；NFR 与 H2/H3 对齐；简报/检查项范围与 OPT-03 单一来源兼容（若已落地改 spec/ 重新生成）。
- 验收/测试要点（设计 §3.9-B，详见 `test/test-points.test.mjs`）：
  - 各 kind 从标准/简易设计确定性抽取；ID/顺序/digest 稳定；NFR 回退与 H2 预留、零适用 NFR、缺失目标/测量 error；畸形/占位/缺失表 error 且材料 fail-closed。
  - 计划新列缺失 `ERR-TEST-026`；TDP 覆盖缺口/孤儿/通配 error；空泛覆盖多个 TDP/复制 TC error、来源 ID 或具体 token 锚定通过；占位/无锚点/负向无失败信号 oracle error、具体 oracle 通过；manual/review 校验；设计依据摘要缺失/不一致 error；设计变化 `ERR-TEST-031`。
  - 设计校验可测性 error/通过、legacy 不报；legacy 旧 7 列计划通过且输出不变；模板/清单/简报范围同步。
- 设计：docs/2026-12-18-test-design-isolation-design.md

### 46. 测试计划冻结与测试实现分离（P0，2026-12-18 新增）

- 状态：已完成（第 2B-3B 组：计划冻结、实现 assignment 禁止改计划、reopen_plan、CR 清空、冻结一致性门禁、SUP 补充用例）
- 问题/目标：`test_design` 没有冻结时点，同一 `req-tester` 在看实现后写/改计划，`test_code_review` 只校验当前哈希；测试实现与测试设计耦合，无法证明计划先于实现（I5/I6）。在 `test_design` 内拆 `plan`/`implementation` 子阶段（不新增 Stage/评审阶段/角色/preset）：plan 即 design-isolation assignment，仅隔离 assignment 的 `req-tester` 可提交 `test-plan`，提交即冻结并切 implementation；implementation 即同一 `req-tester` 的测试实现 assignment，按冻结计划写测试代码；冻结字段 `testDesignPhase`、`testPlanFrozenHash/At/By/Version/BasisHash/CatalogDigest/TdpIds/TcIds`、`testPlanReopens`、`testBasisDeliveries`；隔离 assignment 记录（`assignmentId`/`toolPolicy`/输入 digest/时间）入 state/事件；`test_design`/`test_code_review`/`testing`/`ga_analysis` 门禁校验冻结一致性；测试计划需变更时 lead 用新工具 `req_test_design(reopen_plan, reason)` 重新进入 plan（重开隔离 assignment，旧冻结/旧评审因哈希变化失效，须重新评审）；实现 assignment 不得改冻结 TC，新场景只在 test-report 的 append-only `实现补充用例`（`SUP-NNN`，含来源/关联 TDP 或设计条目/结果/证据）登记，不得替代/删除/弱化冻结 TC；旧 state 无隔离/冻结记录按 legacy 兼容。
- 修复要求（与设计 §3.3 一致）：
  - 状态与作者解析：`RequirementState` 新增可选字段（缺失=`legacy`）；`createRequirementState` 对新建需求写 `testDesignIsolation: "enforced"`（配置 `testDesignIsolation` 默认 enforced，非法值 `ERR-CFG-020`，不提供 AI 降级开关）；`stageAuthorFor`/`stageAssignmentFor`/`testDesignPhaseFor`/`testDesignIsolationEnforced` 放 `src/constants.ts`；全部 `STAGE_META[stage].author` 使用点（`clarify.ts`、`common.ts`、`review.ts`、`dev.ts`、`create.ts`、`index.js`）改用 assignment 解析（`stageAuthorFor` 仍返回 `req-tester`，结合 design-isolation / test-implementation assignment 判定，不引入新角色）；`allowedArtifacts("test_design")` enforced plan=`["test-plan"]`、implementation=`[]`；`testing` 移除 `test-plan`（改计划走 reopen）；`assertStageAuthor`/`artifactAction` 按 assignment/子阶段拒绝并给 `ERR-TEST-020`；隔离 assignment 记录（`assignmentId`/`toolPolicy`/输入 digest/时间）入 state/事件，旧 state 无记录按 legacy 兼容。
  - 冻结：`req_artifact(test-plan)` 成功时在 `withState` 锁内重校验并写冻结字段、phase=implementation、事件 `test.plan.frozen`；`req_advance(code_review→test_design)` 置 plan（左移有效冻结除外）；`invalidateDownstream`（`req_change`）清 test-plan/test-report/冻结字段/子阶段；`src/test-design-state.ts` 的 `frozenPlanBlockers` 统一比对磁盘内容哈希、`artifacts["test-plan"].sha256/version`、`FrozenBasisHash`（`designBasisDigest`）、`FrozenCatalogDigest`、冻结 TC/TDP 集合，不一致报 `ERR-TEST-027/028/031`；所有门禁与服务共用该函数；design-isolation assignment 提交 `test-plan` 即冻结并切换到测试实现 assignment；实现 assignment 不能修改/覆盖冻结 TC（磁盘篡改或重交被 `ERR-TEST-028`/`ERR-TEST-027` 拒绝）；reopen 重开隔离 assignment，旧冻结与旧评审失效，须重新提交并经 `test_code_review` 重新评审。
  - 门禁：`test_design` 需 phase=implementation、冻结一致、计划校验通过、`testTcMappingBlockers` 为空（每个冻结 TC 有测试代码映射）；`test_code_review` 的 `reviewSubmit` 前置同样校验冻结+计划+映射；`testing` 校验冻结一致 + 报告冻结 TC 完整；`ga_analysis` 复用；`test_code_review` 批准因计划哈希变化由 `currentReviewHash` 自动失效。
  - 重新计划：新增 `req_test_design`（仅 lead，`reopen_plan`/`enable_isolation`，`reason` 必填）；允许 `test_design(implementation)`/`test_code_review`，`testing` 及以后拒绝（新场景走补充用例，必须改冻结 TC 时走 `req_change` 或真人升级）；reopen 后 stage 回 `test_design`、phase=plan、重开隔离 assignment、清冻结、记录 `testPlanReopens`；新计划仍只能由隔离 assignment 的 `req-tester` 提交并重新冻结、test_code_review 重新评审；`testCodeFingerprint` 更新口径不变。
  - 报告：test-report 新增 `## 12. 实现补充用例`（append-only，`SUP-NNN`，来源/补充内容/关联条目或 TDP/结果/证据；校验格式/唯一/关联存在/结果与有效 EV；不替代冻结 TC、不补计划覆盖缺口）；模板/test-report 与计划模板 §14 增加冻结/变更说明；`dev-report`/`agents-guide` 必需章节不变。
  - 与既有条目关系：第 1 项计划 vs 实际/结构化接受保留并在此基础上扩展；第 12/14/15 项缺陷分层与 OPT-08 批次不变；测试实现返工仍按既有评审/缺陷流程（不新建批次）；与 TODO 17 报告自动渲染兼容（补充用例/证据字段未来可由 state 渲染）。
- 验收/测试要点（设计 §3.9-C，详见 `test/test-design-freeze.test.mjs`）：
  - 端到端 enforced（不新增角色/预设，preset 数不变）：plan 由 design-isolation assignment 的 `req-tester` 提交→冻结并切换→implementation 由同一 `req-tester` 的测试实现 assignment 写含 TC-ID 测试→advance→test_code_review→testing→GA 通过；plan 阶段普通测试实现 assignment 提交被拒；隔离 assignment 未取完材料/不合规计划不冻结；implementation 阶段隔离 assignment 再提交被拒；advance 在计划未冻结/映射缺失时被拒；assignment 记录（`assignmentId`/`toolPolicy`/输入 digest/时间）写入 state/事件并可审计。
  - 篡改磁盘 test-plan、伪造冻结字段、实现 assignment 改冻结 TC、设计件被改（未走 CR）→ `ERR-TEST-028`/`ERR-TEST-027`/`ERR-TEST-031` 阻断；reopen 仅 lead/允许阶段/原因必填、重开隔离 assignment、清冻结并记录、旧评审失效、重新评审；`req_change` 清冻结重进 plan；legacy 无隔离/无冻结/无映射强制且有 warning，旧 `req-tester` 流程仍可用。
  - `SUP` 校验与不替代冻结 TC；测试报告缺冻结 TC 结果/证据仍阻断。
- 设计：docs/2026-12-18-test-design-isolation-design.md（已同步修订为现有 `req-tester` 隔离 assignment）

### 47. TC 身份贯穿测试代码与执行证据（P0，2026-12-18 新增）

- 状态：已完成（第 2B-3B 组：test-tc-map 扫描/TC-ID 精确匹配、test-evidence 严格结论/EV 映射/SUP 校验；red-green 接口沿用后续项）
- 问题/目标：冻结计划的 TC 与测试代码/执行结果没有稳定身份映射；test-report「计划 vs 实际执行」的 EV 只校验 `EV-\d{3}` 编号格式，不校验 EV 是否存在、非 baseline、exit=0、当前代码指纹、能否映射该 TC（I1）；`targetCovers` 双向子串使 `TC-0010` 误覆盖 `TC-001`（E4）；最终结论用 `/PASS|通过/` 子串判定，“未通过”也会通过（A4）。新增 `src/test-tc-map.ts`（扫描测试代码中的 `TC-ID` 稳定映射，输出 TC→文件/测试名，支持常见框架的测试名/describe/函数名/注释/`tc-map.json`，精确 token 匹配，缺映射/孤儿/一测试多 TC/扫描截断 fail-closed）与 `src/test-evidence.ts`（`testCaseEvidenceBlockers`：每个冻结 TC 最终状态只能是有效执行通过/失败阻断/未执行且有已接受升级；EV 有效性与结构化或人工映射；`evidenceMapsTc` 复用 OPT-07 `ParsedEvidence`；最终结论严格枚举并由结构化结果推导）；存在性/负向 TC 的计划与证据须能证明实现缺失时失败（与 I7 联动）。
- 修复要求（与设计 §3.4 一致）：
  - 映射约定写入计划/报告模板、简报、AGENTS 模板与 TR-09：测试名/describe/函数名/紧邻注释含 `TC-xxx`（pytest `test_tc_001_`、Go `TestTC001` 等），或 `test/tc-map.json`；扫描器跳过缓存/产物目录、限制文件数/大小；`tcIdMatches` 精确 token（`(?<![A-Za-z0-9])TC-001(?!\d)`），复用替换 `dev.ts` 的 `targetCovers` 双向子串（与第 34 项修复同一匹配器，不并存两套）。
  - 证据规则：`计划 vs 实际执行` 的 `证据ID` 至少一个 EV；EV 必须存在、`baseline!==true`、`exitCode===0`、`fingerprint===当前代码指纹`、`kind` ∈ `functional|test|unit|targeted|smoke|nfr`；映射优先 `parsedSummary`（`reliable===false` → `ERR-EVID-004`；cases 以 `tcIdMatches` 匹配：passed 通过、failed/skipped 而报告称通过 → `ERR-EVID-022`）；无结构化匹配时，报告 §7 新增 `证据映射/说明` 列必须写清测试名/断言与 TC 的对应（非占位、≥8 字符），否则 `ERR-EVID-021`（legacy 仅 warning）；同一 EV 可多 TC 共享但每个 TC 须各自映射；仅凭同一 EV 编号不放行。
  - NFR/人工证据：TC 仅映射 nfr TDP 时必须有有效 `kind="nfr"` EV（或已接受人工/评审升级）；计划中 `证据模式=manual/review` 的冻结 TC 必须列入「未覆盖/未自动化条目」并有已 resolved 且 `acceptedItems` 精确接受该 TC 的升级（不依赖风险关键词）；存在性/负向 TC 的证据映射须体现失败断言。
  - 最终结论：只接受严格枚举（`PASS`/`通过` = pass；`FAIL`/`不通过`/`未通过`/`失败` = fail），禁止子串/否定误判；`validateTestReport` 返回 `data.finalVerdict`（全部冻结 TC 有效通过、无未接受未执行/失败、无 open 缺陷、NFR 无失败）并校验报告结论与之一致（`ERR-TEST-030`），`gates.testing`/`ga_analysis` 复用（与 TODO 40 / A4 一致，不重做 GA 推导逻辑）。
  - 补充用例（`SUP-NNN`）按其自身来源/关联/结果/EV 校验；不进入冻结 TC 身份；不替代冻结 TC。
  - 与 OPT-01/OPT-07/OPT-09 关系：不重写适配器；读取 `Evidence.parsedSummary/parsedPath`，`mapCasesToTestCases` 改为精确 token；新校验纯函数可 memo/缓存；若 OPT-01 已落地，TestPlan/TestReport payload 增补字段并复用同一规则；I7 的 pre-fix red-green 链由缺陷流程/I7 承接，本项提供同一 TC 身份与精确匹配。
- 验收/测试要点（设计 §3.9-D，详见 `test/test-tc-evidence.test.mjs`）：
  - 各框架/注释/`tc-map.json` 映射成功；缺映射/孤儿/一测试多 TC/截断 error、legacy warning；`TC-0010` 不匹配 `TC-001`。
  - EV 不存在/baseline/exit≠0/旧指纹/build-lint 类 error；共享 functional EV 各自有结构化或人工映射通过；无映射只填编号 error；结构化 failed 与报告通过矛盾 error、`reliable=false` 复用 `ERR-EVID-004`；人工映射占位拒绝；manual/review 无 acceptedItems error、有精确接受通过；nfr TDP 需 nfr EV；“未通过/不通过”不算通过；finalVerdict 与结论一致/矛盾；SUP 校验与不替代冻结 TC；legacy 报告不变。
- 设计：docs/2026-12-18-test-design-isolation-design.md

### 48. 测试代码评审/模板/指令/检查项补强（P1，2026-12-18 新增）

- 状态：已完成（第 2B-3B 组：TS-23/24/25、TR-08/09、brief/persona 同步、test_code_review 材料含冻结计划/TDP/TC 映射）
- 问题/目标：CHECKLISTS 缺“测试来自设计/非实现镜像/未弱化冻结 TC/TC 映射完整”专条；test-code-review 检查项 TR-01～TR-07 没有“忠实实现冻结计划与设计 oracle、无实现镜像/弱断言/删除冻结 TC”（TR-08）与“TC-ID 映射完整”（TR-09）；模板缺设计依据/正反向 oracle/证据模式/证据映射说明/实现补充用例；test-code-review 材料未展示冻结计划信息、TDP 目录、TDP→TC 覆盖与 TC 映射；简报/persona/文档范围文字需同步（`TS-01..TS-24`、`TR-01..TR-09`、`CL-01..CL-17`、`P1-01..P1-14`、`P2-01..P2-14`、`SM-01..SM-15`）。评审材料保持“按冻结计划审、不按实现审”，不得给 dev-report/实现解释。
- 修复要求（与设计 §3.5 一致）：
  - CHECKLISTS 新增：CL-17（澄清验收/验收口径可观察可判定、可生成 TDP）、P1-14（REQ/FP/TP 与状态/异常/边界可观察可判定、可解析为 TDP）、P2-14（IF/FIELD/FRAME/UI/MOD 交付文件可验证、TDP 生成无错误）、SM-15（简易合并同口径）、TS-23（隔离 assignment 的 `req-tester` 仅依据 `req_test_basis` 设计、TDP 全覆盖、强 oracle 非占位非实现镜像、设计依据摘要）、TS-24（冻结计划未被实现者修改、按冻结计划实现、补充用例 `SUP-NNN` 规范不替代冻结 TC、冻结 TC 有有效 EV）、TR-08（测试忠实实现冻结计划与设计 oracle、无实现镜像/弱断言/删除冻结 TC、补充用例标注）、TR-09（TC-ID 映射完整、无孤儿/一测试多 TC、与报告/结构化结果一致）；全部 brief/persona/范围文字同步上述新编号（`TS-01..TS-24`、`TR-01..TR-09` 等）。
  - 评审材料：`review-input.ts` 的 `test_code_review` 材料增加冻结测试计划信息（哈希/版本/时间/冻结者 + 材料摘要/TDP 摘要）、设计测试点目录（TDP，含 digest）、TDP→TC 覆盖表、TC-ID 映射表（含缺失/孤儿提示）；**不包含** `dev-report.md`、开发报告内容、AGENTS.md、evidence 日志/验证结果、实现说明，并加防御断言/测试锁死；`reviewSubmit` 在冻结不一致/计划校验失败/TC 映射缺失时拒绝。设计评审材料（P1/P2/simple）追加 TDP 目录预览。
  - 模板：test-plan/test-plan-simple 增 §1 设计依据三行、§4 新列、冻结说明；test-report 增 `证据映射/说明` 列、严格结论说明、`## 12. 实现补充用例`；设计模板在可测性位置加说明；`dev-report`/`agents-guide` 必需章节不变（简报可选提示）。
  - 指令/简报：`test_design` 简报按 assignment/阶段拆为 `TEST_DESIGN_PLAN_BRIEF`（design-isolation assignment 的 `req-tester`）与 `TEST_DESIGN_IMPLEMENTATION_BRIEF`（test-implementation assignment 的同一 `req-tester`）；`test_code_review` 简报按 `TR-01..TR-09`；`testing` 简报补冻结/映射/证据；`common.ts` 删除“可以先看全部材料”；`roles.js` 不新增角色（`req-tester` persona 按 assignment 说明隔离设计/测试实现职责），各评审 persona 范围同步；不新增 preset（`cordis.patch.yml` preset 数不变；仅既有生成源变更时经 `scripts/gen-patch.mjs` 重生成）。
  - 同步点：`src/constants.ts`（CHECKLISTS/TEMPLATES/STAGE_BRIEFS/TEST_THINKING_FRAMEWORK_BRIEF/ROLE_TOOLCHAIN）、`src/service/common.ts`、`roles.js`、`cordis.patch.yml`、`index.js`（工具描述/banner/委派提示）、`README.md`、`docs/SPEC.md`；若 OPT-03 已落地改为 `spec/` + 重新生成并 `--check` 防漂移（不手改生成物）。
  - 既有夹具/测试更新（设计 §3.6 列表）：`test/fixtures.mjs`、`test/test-plan-builder.mjs`、`test/gate-fixtures.mjs`、`lifecycle`、`design-coverage-gate`、`test-design-framework`、`simple-mode-*`、`async-lifecycle-terminal`、`defect-*`、`ui-smoke-gate`、`design-implementation-reconcile`、`build-toolchain-guidance`、`audit-followup`、`dev-architecture`、`plugin`、`rules`、`isolation`、`review-scope` 等，保留既有断言语义并为 legacy 兼容单独保留断言。
- 验收/测试要点（设计 §3.9-E，详见 `test/test-design-review-guidance.test.mjs` 与全量回归）：
  - 清单项/范围/persona/brief/模板/文档同步，无旧范围残留；`gen-patch`/`gen-spec --check`（若已落地）一致；test_code_review 材料含冻结计划/TDP 目录/TDP→TC/TC 映射且不含 dev-report/证据日志；`reviewSubmit` 拒绝冻结/映射问题；简报按 assignment/阶段分流；不新增角色/preset（`roles.js`/`cordis.patch.yml` preset 数不变）；既有 33 个测试文件全绿（更新夹具后），legacy 行为不变。
- 设计：docs/2026-12-18-test-design-isolation-design.md

### 49. 可选：高风险需求测试设计左移策略（P2，2026-12-18 新增，非本方案前置）

- 状态：部分完成（2026-12-19，第 4 波）。实现位置：`index.js`（`CONFIG_DEFAULTS.testDesignLeftShift='off'`、非法值 `ERR-CFG-020`、`req_test_design` action `start_left_shift`）；`src/service/create.ts`（创建时快照 `state.testDesignLeftShiftPolicy`）；`src/test-design-leftshift.ts`（`leftShiftPolicyOf/leftShiftDesignText/leftShiftEligible`（hotfix / REQ P0 / release-blocker）/`leftShiftActive/leftShiftInProgress/syncLeftShiftEligibility`，`store.withStateDecision` 同步资格且不清除已开启左移）；`src/service/test-design.ts`（`start_left_shift`：仅 lead、`development` 且 `developmentStartedAt` 未设置、`simple_review`/`design_p2_review` approved、enforced、创建时 risk 且高风险；置 `testDesignLeftShift=true` 与 `testDesignPhase="design-isolation"`，stage 保持 development；`open_design_assignment`/`bindIsolationOnAgentCreated` 允许 development 左移阶段）；`src/service/test-basis.ts`（左移阶段允许 `req_test_basis`）；`src/service/clarify.ts`（`allowedArtifacts("development")` 左移追加 `test-plan` 并允许隔离 req-tester 提交；提交即冻结并转 `test-implementation`）；`src/service/review.ts`（进入 `test_design` 时已有冻结且 `frozenPlanBlockers` 为空保持 `test-implementation`，否则 `ERR-TEST-031` 要求 reopen_plan）；`src/gates.ts`（development 已冻结/左移中检查 `frozenPlanBlockers`）；`src/constants.ts`/模板/简报未改（复用既有隔离流程）。测试：`test/test-design-leftshift.test.mjs`（默认 off/strict 配置、资格 hotfix/P0/release-blocker、risk+P0 可左移并置 phase、非 lead/缺 reason/普通需求/开发已开始拒绝、重复左移拒绝、默认 off 不变）。边界/剩余：资格判定基于设计件文本（REQ P0 行 / `release-blocker` 字样 / hotfix），未做完整表格结构化解析；`testDesignLeftShift` 布尔值在 state 同步/设计提交后更新；左移后 `open_design_assignment`/隔离工具层策略/冻结计划全流程复用既有实现但未新增完整集成测试（未验证 Host 工具层策略在 development 左移阶段的运行时施加时序）；`start_left_shift` 不原子打开 assignment（需后续 `open_design_assignment`）。
- 问题/目标：I5 的全量左移会改变所有需求节奏与成本；只为高风险需求提供可选策略：设计冻结后、开发前由现有 `req-tester` 的隔离 assignment 先产出设计测试点目录/冻结测试计划，普通需求仍按本方案默认时机（`development → code_review → test_design`）。默认关闭，不是本方案的验收前置。
- 修复要求（与设计 §3.7 一致）：
  - 配置 `testDesignLeftShift: "off" | "risk"`（`CONFIG_DEFAULTS` 默认 `"off"`；只允许 lead 显式配置；非法值 `ERR-CFG-020`）；`leftShiftEligible(state)`：任一 REQ 优先级 P0，或 NFR 行优先级 `release-blocker`，或 `type="hotfix"`；创建时按配置+资格写 `state.testDesignLeftShift`，后续配置变更不影响在途需求。
  - `req_test_design(action="start_left_shift", reason)`（仅 lead）：仅在 `development` 且 `developmentStartedAt` 未设置、设计评审已通过、enforced 时；stage 保持 development、`testDesignPhase="plan"`；`req_test_basis` 在 `testDesignLeftShift && phase==="plan"` 时允许在 development 调用；`allowedArtifacts("development")` 追加 `test-plan`（仅隔离 assignment 的 `req-tester`、plan 阶段）；提交冻结后 phase=implementation，开发继续；测试代码仍只在 `test_design` 实现阶段编写。
  - 进入 `test_design` 时若已有冻结且 basis/catalog 未变则保持 implementation（跳过 plan），否则 `ERR-TEST-031` 要求 reopen_plan 重新计划；`development` 门禁在已冻结时检查 `frozenPlanBlockers`；`code_review` 范围不变；不新增阶段、不改变默认行为。
  - 代价/限制：需设计冻结后立即调度现有 `req-tester` 的隔离 assignment（并行成本）；设计变更走 CR/reopen；不适用于普通需求；不改变评审/测试隔离模型。
- 验收/测试要点（设计 §3.9-F，详见 `test/test-design-leftshift.test.mjs`）：
  - `off` 行为与默认方案完全一致；`risk` 下 P0/blocker/hotfix 可 start_left_shift，普通需求被拒；非 lead/非前置阶段/开发已开始拒绝；左移冻结后进入 test_design 直接 implementation；设计 CR/变化使冻结失效并阻断；既有流程不受影响。
- 设计：docs/2026-12-18-test-design-isolation-design.md

## NFR 零适用例外与可挑战结论（2026-12-18 新增，承接第三轮 H3，已设计待实施）

> 设计文档：`docs/2026-12-18-nfr-applicability-challenge-design.md`（实施级设计：类型/模板/校验器/预检/挑战问句库/评审提交 schema/state 绑定与失效/门禁证据/迁移兼容/PR 任务卡/23 组正反例/风险）。本项承接 `third-review-todo.md` H3 并按用户已接受的修订口径落地：「允许零适用 NFR，但前提是零适用结论本身能经得起挑战，不是默认省略或静默放宽」。与 H1（NFR 证据门禁）、H2（NFR-ID）、H4/H5（测量/实测值）、H7（affectedNfrIds）的接口与依赖顺序、以及与 TODO 44～49（检查项 CL-17/P1-14/P2-14/SM-15/TS-23/24 编号预留）的并行约束见设计 §2.7、§6.5。**2026-12-18 最新评审确认：保留已确认口径，并在全面实施前单独做独立成本评估（pilot/量化指标/选项对比/go-no-go，结论由真人/评审确认）；评估结果决定实现深度/交互形态，未经再次确认不得取消「允许零适用 + 可挑战」核心原则。**

### 50. NFR 零适用必须可挑战（P1，2026-12-18 新增；第三轮 H3）

- 状态：已完成（第 2B-3B 组：16 类适用性表、预检、独立挑战与确认、绑定/失效、门禁/证据边界、成本评估事件与试点/报告校验；实验起按新规则执行，go/no-go 由评审/真人确认）
- 问题/目标：当前标准模式 NFR 表强制 ≥8 行/≥6 类、简易模式 ≥4 行/≥4 类，且两者都强制至少一个适用指标（`src/validation.ts:1382-1390`、`:2077-2085`），会诱导纯本地/低风险需求编造无意义 NFR 并进一步制造 nfr 证据；「不适用」行理由只需 ≥2 字（`:1360-1366`），没有影响面、可核查依据与反证条件，也没有独立评审挑战。「不适用」不能靠省略或静默放宽。用户确认：允许零适用，但必须是 16 类逐类判定、每行有影响面/依据/反证触发条件、经独立评审人逐类挑战且全部 upheld 并结构化确认的结论，绑定交付件哈希/版本，变化即失效重评。**2026-12-18 最新评审确认：上述核心口径保留不变；实施前须单独完成独立成本评估（见修复要求 8），评估结果决定实现深度/交互形态，未经再次确认不得取消核心原则或弱化为免挑战。**
- 修复要求：按设计文档实施——
  1. 16 个标准 NFR 类别逐行适用性审查表（标准与简易模式都 16 行齐全）；不适用行必须有影响面（为何该风险面客观不存在）、可核查依据引用（REQ/范围外/技术栈/设计文件/运行方式/ANG 等）、反证/再评估触发条件；占位（无/暂无/不需要/不涉及/待定等）或过短空泛理由 error；适用行需指标/目标/测量/证据模式/优先级（`release-blocker`/`required`/`observational`，阈值与级别由需求提出人/评审确认，设计者不得自填）。
  2. 需求显著特征一致性预检（UI/前端、外部接口/网络、持久化、隐私/敏感数据、并发/定时、部署/迁移/多环境/多语言、构建/代码变更等）：命中类别推定适用；判不适用需更强机制级理由（可维护性/可测试性须说明评审/结构测试覆盖），并经挑战维持；范围外/否定语境不误报；设计阶段新增特征命中使旧结论失效（须走 CR 重新确认）。
  3. 独立挑战环节（不能由作者自证）：`clarification_review`/`simple_review` 的必需评审人（`req-quality-reviewer`）按 `NFR_CHALLENGE_QUESTIONS`（16 类各 1～3 个具体问句）逐类质询，通过 `req_review_submit` 提交 `nfrApplicabilityChallenges`（问句/答辩/裁定 upheld|overturned/理由）与 `nfrApplicabilityConfirmed`（零适用显式确认）/`nfrPriorityConfirmed`（有适用项时确认阈值与优先级）；服务端写入 challengedBy/challengedAt/artifactHash 与 confirmedBy；作者/主控/非确认阶段提交被拒；存在 overturned 不能批准，必须改交付件补指标。
  4. 零适用成立后不再强制至少一个适用指标、不要求 nfr 证据（`nfrEvidenceIndicatorsFor` 为空；testing/GA 的 NFR 分支不触发）；其他证据仍按既有矩阵（build/unit/functional/smoke/缺陷回归、未自动化/人工项仍须真人 `acceptedItems` 接受）；零适用不等于跳过功能验收、DFX 定性审查、架构/可测试性评审或残余风险登记。
  5. 结构化留痕与失效：`state.nfrApplicability` 保存 16 行快照 + 指标 + 预检 + 挑战记录 + 确认人/时间 + 绑定交付件哈希/版本/schemaVersion；交付件哈希/版本变化、CR/范围变化、预检新命中、评审推翻 → 旧结论失效并要求重新挑战；评审材料/测试计划 §3/测试报告 §4/GA 文档/`req_status`/brief 可见；`req_change(open)` 的 `invalidateDownstream` 清空记录。
  6. 兼容与证据接口：`state.nfrApplicabilityMode` 缺省=legacy（旧 state/旧 NFR 表规则与输出逐字不变，仅 warning）；新需求创建写 `enforced`（严格：旧格式表 error）；`nfrIndicatorsFor`/`nfrEvidenceIndicatorsFor` 扩展语义，H1 证据门禁与 H2 NFR-ID 按设计 §2.5/§3.7 接口接入；缺陷验证 `defectRequiresNfrEvidence` 改按需 nfr 证据的适用指标（零适用普通缺陷不触发），`touchesExecutionPath=true` 仍独立要求 nfr 证据（零适用不放宽，H7 后用 `affectedNfrIds` 替换）。
  7. 同步更新模板（澄清 §7 / 简易设计 §6 两表与零适用写法、测试计划 §3、测试报告 §4）、检查项（新增 CL-18/SM-16/P1-15/P2-15/TS-25；修订 CL-06/SM-04/P1-04/P2-05/TS-04）、简报/persona/range 文字（`CL-01..CL-18`、`P1-01..P1-15`、`P2-01..P2-15`、`SM-01..SM-16`、`TS-01..TS-25`；CL-17/P1-14/P2-14/SM-15/TS-23/24 为 TODO 45/48 预留）、`index.js` `req_review_submit` schema、`review-input.ts` 材料、`common.ts` 状态/指令、`roles.js`、`README.md`、`docs/SPEC.md`、`cordis.patch.yml` 重生成；夹具与既有测试同步并保留 legacy 断言。
  8. **实施前置：独立成本评估（2026-12-18 评审新增）**：全面实现前先做 pilot/量化评估——覆盖评审工作量与 16 类挑战轮次耗时、作者填写与确认成本、评审人/agent token/turn 成本、误推翻率与漏检率、门禁阻塞时长、维护成本；对比「完整挑战」「自动预检 + 抽样挑战」「按风险分档挑战」等选项；定义样本、采集指标事件 `nfr.applicability.*`、阈值与 go/no-go 判据；产出成本评估报告，结论由真人/评审确认（不由 AI 自批）；评估结果决定实现深度/交互形态，未经再次确认不得取消核心原则。pilot 可用最小实现/实验配置采集事件，但不得据此省略核心原则验收。
- 验收/测试要点（正反例摘要，详见设计 §8 的 23 组）：
  - 正例：16 行齐全 + 适用行指标/优先级/来源 + 不适用行影响面/依据/反证 → 校验通过（some）；零适用 16 类挑战全部 upheld + 显式确认 → 结论成立、record 写入、`nfrIndicatorsFor=[]`、testing/GA 不要求 nfr EV，功能证据/DFX/未自动化接受/smoke 等仍阻断；评审材料与 GA 文档可见结论/确认记录/挑战摘要。
  - 反例：缺类别/重复/未知类别（`ERR-NFR-002`）；占位或过短空泛理由（`ERR-NFR-004`）；依据引用不可核查（`ERR-NFR-005`）；适用行缺优先级/非法优先级/设计自填阈值（`ERR-NFR-007`）；指标表与适用性矛盾（`ERR-NFR-006`）；明显特征命中判不适用无机制级理由（`ERR-NFR-008`）；零适用缺挑战/未全部 upheld/未确认/有 overturned/问句不在问句库/答辩占位/非评审人自证（`ERR-NFR-009/010`、`ERR-REV-030/031`）；交付件变更或 CR/范围变化后旧结论仍使用（`ERR-NFR-011`）；设计新增未确认 NFR 或新特征命中不适用类别（`ERR-NFR-012/014`）；计划/报告零适用写法缺确认哈希或零适用却列指标（`ERR-NFR-013`）；legacy 旧需求无新错误且行为不变；新需求用旧格式表 error。
  - 回归：`test/nfr-applicability.test.mjs`（新建）+ 更新 §6.4 列出的既有夹具/测试后全绿；`npm run build` 通过；若 OPT-02/OPT-03 已落地，`NFR` 域登记与 `gen-spec --check` 同步通过。
  - 成本评估前置：pilot 产出量化报告（样本、指标与 `nfr.applicability.*` 事件、选项对比、阈值、go/no-go 结论）并获真人/评审确认；无评估报告或结论未经确认不得进入全面实现；评估结果对应的实现深度/交互形态有记录；未经再次确认不得取消或弱化「允许零适用 + 可挑战」核心原则（自动预检+抽样/分档方案亦不得跳过挑战确认链）。
- 设计：docs/2026-12-18-nfr-applicability-challenge-design.md（已同步修订：增加 H3 独立成本评估前置）

## NFR 与测试执行补强（2026-12-18 新增，承接第三轮 H/I 剩余条目，已设计待实施）

> 设计文档：`docs/2026-12-18-nfr-test-evidence-design.md`（实施级设计：Evidence schema v2、统一证据选择器、各条目改动文件/接口/验收测试、H9/I10 实施路线图）。以下第 51～64 项与第三轮 `third-review-todo.md` H/I 条目一一对应，逐项回复见 `third-review-todo.md` §N「本轮回复与处置」（原 §J 已用于单步角色与流程深审）。H3 已落盘为第 50 项（`docs/2026-12-18-nfr-applicability-challenge-design.md`）；I5 已按替代方案落盘为第 44～49 项（`docs/2026-12-18-test-design-isolation-design.md`）；I2 并入第 34 项；H9/I10 为实施顺序，写入设计文档与本表备注，不单独设条目。2026-12-18 最新评审修订：H3 增加独立成本评估前置；I5 改为现有 `req-tester` 的隔离 assignment（不新增角色/预设，隔离须由可执行机制强制，不可验证时 fail-closed）。

### 51. NFR 证据门禁统一（P0，H1，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 3A 组；旧 4/5 列计划/报告兼容并告警）。实现位置：`src/evidence-model.ts`、`src/evidence-select.ts`、`src/nfr-measurement.ts`、`src/nfr-evidence.ts`（`nfrEvidenceBlockers`）、`src/validation.ts`（报告 §4 严格结论与统一门禁）、`src/gates.ts`（testing/ga_analysis/GA 复用）；测试：`test/nfr-plan-evidence.test.mjs`；复用 `src/evidence-select.ts` 统一选择器。剩余：legacy 4/5 列报告在 v2 需求上仍为 warning 迁移期兼容（未强制 error）；`nfrEvidenceBlockers` 的 environmentHash 重算依赖传入环境上下文/计划 tokens，插件未从依赖锁自动推导 depsHash。
- 问题/目标：`src/validation.ts`（`validateTestReport` 的 NFR 章节校验，约 3199-3216）与 `src/gates.ts`（testing NFR 分支，约 486-504）只检查报告含指标文本、“通过/达标/pass”子串、EV 编号存在；未校验 EV 的 `kind === "nfr"`、`exitCode === 0`、`baseline === false`、当前代码指纹、`nfrId` 与测量配置。借用 build/functional EV、失败/旧指纹/baseline EV、错指标/超阈值都可能放行。gates 只查 EV 存在（接受 baseline/失败/旧指纹证据）；NFR 结论与最终结论用 `/PASS|通过/` 子串判定，会把“未通过/不达标”误判为通过。`defectNfrEvidenceBlocker` 的严格检查不能弥补 testing 出口缺口。
- 修复要求：
  - 新增统一 `nfrEvidenceBlockers(state, report, currentFingerprint)`，testing、GA 与缺陷验证（`defectNfrEvidenceBlocker`）复用同一函数与同一证据选择器，不再各自判定。
  - 每个适用 NFR（H2 后按 NFR-ID）必须映射到匹配 `nfrId` 的有效证据：自动测量类 `kind === "nfr"`、非 baseline、`exitCode === 0`、指纹等于当前代码指纹、当前测量配置、有实际测量值（与第 54 项结构化结果一致；退出码 0 但实测值超阈值仍阻断）；报告行与 EV 的 `nfrId` 不一致阻断；只填 EV 编号或报告自述不放行。
  - NFR 结论与报告最终结论改为严格状态枚举解析（复用第 58 项 / 第 40 项实现），禁止 `PASS|通过` 子串与否定词误判（“未通过/不通过/不达标”不得识别为通过）。
  - 与第 50 项零适用接口衔接（零适用时 `nfrEvidenceIndicatorsFor` 为空，不要求 nfr EV）；与第 54、58、59 项共用统一证据模型与选择器，与 OPT-07/OPT-09 及第 23/27/30 项协同，不另建第二套证据解析。
- 验收/测试要点：testing/GA/缺陷三条路径共用 `nfrEvidenceBlockers`；借用 build/functional EV、失败 NFR EV、旧指纹 EV、baseline EV、`nfrId` 不一致、exit 0 但超阈值、结论含否定词均阻断并给出明确原因；有效 nfr EV 通过；补正反例测试。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§H1）

### 52. NFR-ID 注册表与追踪主键（P0，H2，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2A-1 组；H3 零适用记录联动待第 50 项落地）
- 实现位置：`src/design-registry.ts`（新增 `NFR` kind、从澄清 §7 / 简易 §6 NFR 指标表抽取 `NFR-NNN` 条目与 `nfr` 元数据、counts.NFR）；`src/nfr-registry.ts`（NFR 表解析/引用/台账 `syncNfrIdLedger`/`nfrLedgerIssues`：ID 不复用、指标文字润色保留别名、删除/类别变更须 CR、retired 复用报错）；`src/validation.ts`（v2 要求 NFR-ID 列 `ERR-NFR-031`，ID 缺失/非法/重复 `ERR-NFR-030`，同类重名 `ERR-NFR-032`，台账 `ERR-NFR-033/034`，P1 DFX 按 NFR-ID 响应（缺响应/只堆关键词 `ERR-NFR-034`、未知 ID `ERR-NFR-035`），P2 NFR/DFX 实现按 ID 关联 MOD/文件/接口/配置，test-plan §3 与 test-report §4 按 NFR-ID 追踪，legacy 旧表按指标文本兼容 + warning）；`src/service/clarify.ts` / `src/service/review.ts` 在锁内同步台账；`src/service/common.ts` 追踪矩阵按 NFR-ID；`src/gates.ts` NFR 指标仍取适用文本（H1/51 待落地）；`spec/templates/*.md`、`src/constants.ts` 设计/测试模板 NFR-ID 列、`spec/checklists.json` CL-06/P1-04/P2-05/SM-04 文字同步。
- 测试：`test/nfr-registry.test.mjs`（注册表 NFR 条目、v2 缺列/重复/非法/重名、legacy 兼容 warning、P1 DFX 关键词堆砌/未知 ID、P2/计划/报告按 ID 追踪、台账改名不断链/无 CR 删除阻断/CR 允许并 retire/retired 复用/类别变更）。
- 剩余：H3 适用性记录/零适用接口（第 50 项）未落地，`ApplicabilityFacts.nfr.confirmed` 恒 false，`P1-04/P2-05/SM-04` 在 H3 落地前保持 required；NFR-ID 一次性迁移脚本 `scripts/migrate-nfr-ids.mjs` 未提供（旧表可继续 legacy + warning）。
- 问题/目标：NFR 未进入 `src/design-registry.ts`，`src/validation.ts`（1333-1390、1683-1694、2912-2917）与 `src/service/common.ts`（865-879）的澄清/DFX/实现/测试/追踪矩阵都按 `indicator` 全文 `includes` 判断：同名指标互相混淆、改名断链、说明文字提到“响应时间”也被当作设计响应；P1 强制七个 DFX 关键词（`src/validation.ts:1683-1687`）易堆词过门禁。
- 修复要求：
  - 设计注册表新增 NFR 条目（`NFR-NNN`，不复用；人类可读指标名可润色；删除指标须走 CR 而非删一行）；追踪链 `NFR-001 → P1 设计响应 → P2 MOD/IF/配置 → test-plan 测量场景 → TC/测量命令 → EV + 原始结果` 全程按 NFR-ID 校验。
  - 澄清/简易设计 NFR 表增加 NFR-ID 列并进入注册表；校验与测试计划/报告/GA/追踪矩阵只认 NFR-ID（指标全文仅展示/辅助）；孤儿/重复/缺失 ID、ID 与 H3 适用性表不一致 error。
  - P1 设计响应的 DFX 七个关键词强制改为按 NFR-ID 检查：每条适用 NFR 须写清实现机制、作用模块、失败/降级行为、权衡与验证方式，缺响应阻断；P2 实现细化同样按 NFR-ID 关联 MOD/IF/配置。
  - 旧 NFR 表命名迁移：旧交付件无 NFR-ID 的 legacy 兼容（沿用现行规则并 warning），新需求强制 NFR-ID；补迁移说明与测试（旧表不误报、新表缺 ID error）；与第 50 项零适用接口、第 45 项 TDP `nfr` kind 共用同一 `NFR-ID` 命名空间。
- 验收/测试要点：同名指标可区分；改名不断链；说明文字提及指标名不误判为设计响应；删除 NFR 行未走 CR 阻断；DFX 无关键词堆砌但逐 NFR-ID 有机制/模块/降级/权衡/验证即通过，缺响应阻断；legacy 旧表兼容、新表缺 NFR-ID error；补测试。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§H2）

### 53. NFR 测试计划测量方案（P1，H4，按优先级裁剪，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 3A 组：八列测量方案解析/字段/风险域/按优先级裁剪/执行映射 TC 校验/模板/检查项 TS-27 已实现）。实现位置：`src/nfr-plan.ts`、`src/nfr-domains.ts`、`src/validation.ts`（validateTestPlan 调用 parseNfrPlan）、`spec/templates/test-plan*.md` §3/§15-17、`spec/checklists.json`；测试：`test/nfr-plan-evidence.test.mjs`。剩余：旧 4/5 列计划在 v2 需求上按 legacy 兼容并 warning（未强制 error，避免破坏既有夹具）；`environment` 可选槽位已在 `req_config`/`VerificationCommandName` 注册但未自动探测/未在计划校验中强制配置检查。
- 问题/目标：`src/constants.ts`（914-919、1014-1019）NFR 验证方案只有「指标 | 验证方法 | 工具/数据 | 通过标准」，无法判断一次计时是否可复现，未与 TC、命令槽位或证据模式绑定。
- 修复要求：
  - 每个适用 NFR 的测试计划至少含：NFR-ID/场景；工作负载与数据（数据量、并发、输入分布、冷热缓存、持续时长）；环境（OS、运行时、硬件/资源限制、关键依赖、网络）；测量口径（单位、均值/p95/p99/最大值、warm-up、重复次数、采样方式）；阈值与基线（比较符、绝对阈值、允许相对回归幅度、基线证据）；执行映射（TC-ID、命令槽位、测量工具、预期证据类型）；证据与判定（原始输出位置、自动/评审/人工、失败与不可测量处理）。
  - 按优先级裁剪：`release-blocker`/`required` 强制完整测量方案；`observational` 可简化（至少场景/测量口径/执行映射/记录位置），不得豁免执行映射。不新增固定命令槽位，复用 `nfr` 并在证据中增加 `domain/scenario`；环境矩阵大的场景可配置可选 `environment` 槽位；门禁以测试计划声明为准，不只认固定命令名。
  - 风险域要求：性能/容量/资源类须有负载、环境、样本与聚合口径（单次 `time` 不足以结论）；可靠性类须写故障注入点、恢复目标与数据完整性判定；安全/隐私类须有反证条件与负面场景。
  - 与第 54 项实测值/环境哈希字段对齐，与第 55 项指导矩阵、第 50 项优先级确认衔接。
- 验收/测试要点：缺字段/占位/单次计时缺环境或负载/缺 TC 映射 error；`observational` 简化方案通过、`release-blocker` 缺字段阻断；legacy 旧计划兼容；补测试。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§H4）

### 54. NFR 实测值/结构化证据与独立复算（P1，H5，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 3A 组）。实现位置：`src/nfr-measurement.ts`（JSON 解析、独立复算、阈值/单位/聚合/样本/环境哈希/planHash、rawHash 与 2MiB 上限）、`src/service/dev.ts`（finalizeEvidence 解析 NFR JSON 写 `evidence/<EV>-nfr.json` 与 measurement 摘要）、`src/nfr-evidence.ts`（原始样本 hash 校验、min sample/ESC 接受）、`spec/templates/test-report.md` §4 七列；测试：`test/nfr-plan-evidence.test.mjs`。剩余：环境哈希的插件侧独立快照只记录进程 OS/运行时并支持对传入环境上下文重算比对，未自动采集依赖锁/工具链版本 hash；manual/review 证据按 `REVIEW:<stage>`/ESC 精确接受校验，未校验评审提交的具体 artifactHash。
- 问题/目标：报告 NFR 行只有结论（`src/constants.ts:1123-1128`），Evidence（`src/types.ts:200-218`）只有退出码/日志；无法记录实测值与分布，只能靠日志关键词猜结论。
- 修复要求：
  - 报告行改为 `NFR-ID | 实测值/分布 | 基线值/差值 | 阈值 | 环境摘要 | 证据ID | 结论`；增加零依赖 NFR JSON 结果格式（`nfrId/scenario/metric/value/unit/aggregate/sampleCount/threshold{operator,value,unit}/baselineValue/environmentHash/verdict`），由适配器解析而非日志关键词。
  - 插件按实测值与阈值独立复算 verdict，退出码 0 与自述 verdict 仅作辅助；不一致阻断（exit 0 但超阈值、自述 pass 但复算 fail 等）。
  - `environmentHash` 至少覆盖 OS、运行时、关键依赖、负载生成参数、数据快照与测量脚本版本；环境或测量方案变化使旧性能证据失效（新鲜度不能只看代码指纹）。
  - 原始样本/报告文件保留在证据目录，state 只存摘要与哈希；原始文件遵循脱敏规则（第 30 项/OPT-12）并设体积上限/截断标记，避免证据目录膨胀。
  - 不可自动化的 NFR 允许 `review/manual` 证据类型，须引用具体评审记录或真人接受（`acceptedItems` 精确接受），不得伪造 nfr 命令与 EV。
  - 与第 51 项共用证据校验与选择器；与第 53 项字段对齐；第 56 项同环境对比复用 `environmentHash`；与 OPT-07 适配器/OPT-09 缓存、第 30 项脱敏/路径安全协同。
- 验收/测试要点：JSON 解析与独立复算正反例（pass、值超阈值、verdict 矛盾、缺 environmentHash）；旧证据/旧报告 legacy 兼容；manual/review 证据须有对应评审或真人接受；原始样本留存且 state 仅存摘要和哈希；脱敏与体积上限测试。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§H5）

### 55. 按 NFR 风险域设计测试指导矩阵（P2，H6，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 3A 组：7 域 profile 覆盖 16 类、指导注入模板/计划规则/检查项/简报，不新增全员硬门禁）。实现位置：`src/nfr-domains.ts`、`src/nfr-plan.ts`（域强制字段）、`spec/templates/test-plan.md` §16、`spec/checklists.json`（TS-27）、`src/constants.ts`（brief 证据 v2 指引）；测试：`test/nfr-plan-evidence.test.mjs`。剩余：`nfrGuidance` 配置仅实现校验（full/compact），模板/简报展示详细度切换未单独分支（统一按 full 指引呈现）。
- 问题/目标：所有 NFR 共用一种“跑命令”模型，设计/测试提示不足，未区分性能容量、可靠性、安全隐私、可维护性、可观测性、兼容部署、易用性等风险域。
- 修复要求：
  - 以设计文档 H6 风险域矩阵为指导，注入 NFR 设计/测试简报、测试计划模板提示与评审检查说明：每个域写明设计时应补充内容与测试/证据重点（性能/容量/成本：容量包线、资源预算、降级点，绝对阈值+同环境基线，p95/p99、持续负载、数据放大、资源峰值；可靠性：故障模型、恢复目标、幂等/一致性，故障注入、超时重试断连、恢复时间、长稳、失败后数据正确；安全/隐私/合规：信任边界、权限矩阵、数据分类、留存/删除，越权与攻击反例、脱敏/审计、依赖配置检查、必要时人工合规签字；可维护性/可测试性：模块边界、依赖方向、可替换点，结构评审、静态检查、针对性架构测试，不硬造耗时类自动证据；可观测性/运维：关键事件、指标、告警、排障上下文，日志字段级别断言、告警触发、错误定位演练、监控缺失负例；兼容/部署/环境：支持矩阵、迁移/回滚、网络与缓存边界，OS/运行时矩阵、首次获取、缓存命中/失效、离线受限网络、缓存损坏与重建，承接 IMP-0048；易用性/可访问性：目标用户、关键任务、反馈与可达性标准，任务完成率/错误提示、键盘/读屏走查，未自动化须显式接受残余风险）。
  - 按需求风险域裁剪，只对出现的域给出指导；不新增硬门禁、不新增固定命令槽位；未自动化走查沿用第 6 项既有真人接受机制。
  - 复用第 53 项测量方案字段与第 54 项证据格式，与第 50 项零适用、第 58/59 项证据校验兼容。
- 验收/测试要点：模板/简报/检查项包含域指导且按域裁剪；不引入新硬门禁（现有正例仍通过）；补测试。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§H6）

### 56. 缺陷按 affectedNfrIds 重验与同环境性能对比（P1，H7，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 3A 组；legacy 状态保持原 nfr 证据合同）。实现位置：`src/types.ts`（DefectNfrScope/regressionBudget）、`src/service/dev.ts`（fix 提出/verify 测试确认与扩展/缩窄校验、defectNfrEvidenceBlockers 调用）、`src/nfr-evidence.ts`（affectedNfrIds 解析、同环境 baseline/after/预算、best-of-N 规则）、`index.js`（req_defect/req_verify schema）；测试：`test/defect-scope-redgreen.test.mjs`。剩余：性能/资源缺陷同环境对比仅在 `evidencePolicy.mode=v2` 强制（legacy 只要求有效 nfr 证据）；`touchesExecutionPath=true` 且零适用 NFR 时仍沿用“任意有效 nfr 证据”兜底（未强制额外风险确认项）。
- 问题/目标：`src/service/dev.ts` 的 `defectRequiresNfrEvidence` 只要需求存在任一 NFR 指标就要求每个缺陷修复后跑 nfr（过宽）；F6 直接删兜底又过窄；`touchesExecutionPath` 被当作所有 NFR 的统一触发。
- 修复要求：
  - 缺陷（`req_defect(fix)`）增加 `affectedNfrIds: NFR-xxx[]` 及推导依据；由开发提出、测试确认（`req_defect(verify)` 或测试确认动作），无法判定时扩为全部相关 NFR；`touchesExecutionPath` 只触发性能/资源指标，契约、权限、日志、兼容层变化分别映射对应 NFR-ID；零适用 NFR 的普通缺陷不触发 nfr，`touchesExecutionPath=true` 仍独立要求。
  - 性能/资源类缺陷须提供同环境基线值、修复后值与回归预算（复用 `environmentHash`）；环境不可比时必须重测基线，不得拿不同机器/负载的数字计算改善或回归。
  - 失败后重跑保留全部尝试并分类原因，禁止 best-of-N 取最好一次作为性能结论；偶发不达标记录分布与波动，不简单刷成 PASS。
  - 与第 15 项（F6）联动：替换“需求有任一 NFR 就要求 nfr”的兜底，保留 `touchesExecutionPath`/无法判定默认需要 + 独立角色确认；与第 14 项批次、第 12 项分层、第 51 项证据校验、第 54 项环境哈希衔接。
- 验收/测试要点：无涉及 NFR 的局部缺陷不要求 nfr；受影响 NFR 须有当前指纹有效 nfr EV；无法判定扩为全部相关 NFR；`touchesExecutionPath` 触发性能/资源；同环境对比缺失/跨环境计算/重复取最好阻断；保留全部尝试与分类；补测试并更新 `test/defect-nfr-evidence.test.mjs`。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§H7）

### 57. 独立验证与高风险上线后闭环（P1，H8，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 3A 组）。实现位置：`src/types.ts`（`Evidence.runBy`/`execution`/`environment`/`environmentHash`）、`src/service/dev.ts`（`req_verify` 记录 runBy/执行上下文/环境）、`src/nfr-evidence.ts`（`independentVerificationBlockers`：release-blocker 自动化 NFR 仅开发/未知角色证据缺测试独立复测阻断 `ERR-NFR-055`，报告「仅证据汇总」须声明裁剪范围/残余风险/`evidence-summary` 精确接受/`state.verificationSummary` 一致，且不得同时声称「独立验证通过」`ERR-NFR-056`；`postReleaseRequired`/`postReleaseBlockers`：高风险可靠性/性能/兼容性 release-blocker NFR 的 GA 文档须有「上线后监控与回滚」含监控指标/告警阈值/观察期/回滚条件 `ERR-NFR-057`，低风险不强制，可按 `post-release:<nfr>` 接受）、`src/gates.ts`（`independentVerificationBlockers` 接入 testing/ga 门禁）、`src/service/ga.ts`（GA 独立验证与上线后监控/回滚校验）、`src/validation.ts`（test-report 独立验证校验）；测试：`test/nfr-plan-evidence.test.mjs`（仅开发证据未标记/缺授权阻断、有授权+残余风险通过、仅证据汇总声称独立验证通过阻断、GA 高风险缺章节/字段阻断、低风险不强制、接受后放行）。
- 问题/目标：`Evidence` 无 `runBy/environment` 字段（`src/types.ts:200-218`），无法区分开发自测与测试角色独立复测；GA 对高关键指标缺少上线后监控/告警/观察期/回滚条件。
- 修复要求：
  - `Evidence` 增加 `runBy`（角色/会话）、执行环境（environmentHash/环境摘要）与执行上下文（阶段/批次/是否复跑）字段；`req_verify` 记录执行者。
  - `release-blocker` 级 NFR 默认由测试角色独立复测；只汇总开发证据时须按 IMP-0047 显式标记“仅证据汇总”、记录范围裁剪授权与残余风险，不得自动等同独立验证通过。
  - 高风险可靠性/性能/兼容性指标：GA 文档增加上线后监控指标、告警阈值、观察期与回滚条件；低风险本地需求不强制（按风险域/优先级裁剪）。
  - 与第 54 项 evidence schema 扩展、第 64 项执行层 runBy/上下文、第 51 项统一证据校验共用，兼容 OPT-01 结构化交付件。
- 验收/测试要点：`Evidence.runBy`/环境/上下文写入；release-blocker 仅开发证据未标记/未授权阻断，有授权标记与残余风险通过；GA 高风险缺监控/告警/观察期/回滚项 error，低风险不强制；补测试。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§H8）

### 58. TC↔EV 证据有效性校验与严格结论枚举（P0，I1，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 3A 组）。实现位置：`src/test-evidence.ts`（strictOutcome 接入 `parseStrictOutcome` 语义：未通过/不通过/未达标=fail，`部分通过`=invalid；共享选择器校验 EV；manual/review 精确接受）、`src/validation.ts`（最终结论严格枚举、finalVerdict 合并 TC/NFR/独立验证、NFR 结论严格枚举）、`src/service/ga.ts`（GA 测试结论复用 validateArtifact finalVerdict 不再用子串）；`spec/templates/test-report.md` §4/§5/§7；测试：`test/tc-evidence-strict.test.mjs`、`test/nfr-plan-evidence.test.mjs`。剩余：报告「用例结果/计划 vs 实际/结构化结果」三方一致性中结构化结果仅对有 parsedSummary 的 EV 校验，无结构化时按人工映射说明（legacy/新需求一致）。
- 问题/目标：`src/validation.ts`（3067-3084、3132-3137）对通过的 TC 只校验证据单元格匹配 `/EV-\d{3}/`，不检查 EV 是否存在、成功、对应当前代码、映射该 TC，`EV-999` 可放行；最终结论 `/PASS|通过/`（3218-3220）把“未通过/不通过”识别为通过。
- 修复要求：
  - 新增统一 `testCaseEvidenceBlockers`（与 H1 的 `nfrEvidenceBlockers` 共用同一证据选择器与有效性判定，不重复实现）：每个计划/冻结 TC 的最终状态只能是「有效执行通过」「有效执行失败并阻断」「未执行且已按该 TC 接受风险」之一。
  - 证据有效性：EV 必须存在、非 baseline、exit=0、当前代码指纹、kind 合法（按证据用途）、结果能映射到该 TC（结构化结果或 `证据映射/说明` 人工映射，复用第 47 项与 OPT-07 适配器）；`EV-999`/不存在编号拒绝；多 TC 可共享一份 functional EV 但每个 TC 须各自可映射；仅凭同一 EV 编号不放行。
  - 报告「计划 vs 实际执行」与用例结果一致，计划 TC 不得缺失/重复/被改写；结构化结果 skipped/xfail/失败而报告称通过阻断。
  - 最终结论严格枚举（PASS/通过/FAIL/不通过/未通过/失败），禁止否定词/子串；`validateTestReport` 返回 `finalVerdict` 并与报告结论一致；GA 测试结论复用（与第 40 项 A4 一致）。
  - 与第 44～49 项（隔离设计/冻结计划/TC 身份）联动，TC 身份以冻结计划 TC-ID 为准；与第 51/59 项共用证据模型与选择器；与第 34 项（E4）共用 `tcIdMatches` 精确匹配；与 OPT-07/OPT-09 协同。
- 验收/测试要点：EV-999/不存在/非当前指纹/baseline/exit≠0/错 kind 阻断；共享 EV 无映射阻断、有结构化或人工映射通过；skipped/xfail/失败却称通过阻断；报告计划/实际不一致阻断；“未通过/不通过”不算通过；有效通过放行；补测试。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§I1）

### 59. 统一阶段证据矩阵（P0，I3，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 3A 组：单一矩阵 `STAGE_EVIDENCE_MATRIX`/`stageEvidencePlan`/`stageEvidenceBlockers` 供 gates/testing/ga_analysis/GA 使用；testing/GA 要求当前 build/unit/functional、显式聚合证明、smoke/NFR/缺陷回归；修复 testing 只查 functional 的漏洞）。实现位置：`src/stage-evidence.ts`、`src/evidence-gates.ts`、`src/gates.ts`、`src/service/ga.ts`；测试：`test/stage-evidence-matrix.test.mjs`。剩余：OPT-09 校验缓存与 OPT-10 nextActions 模块尚未落地，尚未消费 stageEvidencePlan（接口已导出）；`evidenceFingerprint` 旧函数保留但 development/testing 已改走矩阵。
- 问题/目标：`src/gates.ts`（438-447 对比 470-509）development 要求 build/unit/functional 当前指纹证据，testing 只要求 functional/test；缺陷修复发生在 testing 时旧 build/unit 证据不再有效，但出口不检查。
- 修复要求：
  - 定义统一阶段证据矩阵（单一事实源，供门禁、OPT-09 缓存与 OPT-10 nextActions 共用）：testing/GA 至少要求当前指纹的 build、unit、functional，以及按需求适用的 smoke、NFR（按第 51 项有效证据）、缺陷 targeted/批次 global（第 14/15 项）；各阶段读取同一矩阵数据，不再各阶段散写。
  - functional 若确实聚合 build/unit，必须在配置与结构化结果中显式声明“聚合包含 build/unit”并被门禁验证，不能靠命令名推断。
  - 证据须非 baseline、exit=0、当前代码指纹；缺项阻断并给出缺哪类证据及下一步。
  - legacy（旧 state/旧配置）与新增矩阵冲突时给出明确迁移/兼容策略（按设计），不能静默放宽。
  - 与第 58/51 项共用证据选择器；与第 27 项/OPT-09 缓存、第 28 项/OPT-10 nextActions 共用矩阵；与第 50 项零适用（无适用 NFR 不要求 nfr）兼容。
- 验收/测试要点：testing/GA 缺 build/unit/functional 任一当前指纹证据阻断；缺陷修复后旧 build/unit 阻断；显式聚合声明通过、未声明不通过；适用 smoke/NFR 缺失阻断；矩阵与 nextActions/状态提示一致；补测试。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§I3）

### 60. 评审后变更检测 staleReviewBlockers（P1，I4，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 3B 波）。实现位置：`src/review-staleness.ts`（`assessReviewStaleness`/`staleReviewBlockers`：取 code_review/test_code_review 最新 approved 提交的 `scopeHash`（旧用 codeFingerprint/testCodeFingerprint 兜底）与当前 `reviewScopeHash` 比较；按影响面分类 none/docs-only/low-risk-local-batch/scoped-diff-required/full-re-review-required——契约/共享状态文件变化、断言删除/弱化（含 skip/only/todo）、blocker/跨模块缺陷修复→full；major→scoped；minor local 且有 targeted 证据→low-risk-local-batch；其余→scoped；`ERR-REV-040/041`）、`src/types.ts`（ReviewSubmission 新增 `scopeHash`/`approvedHead`/`reviewRoundKind`/`deltaFiles`）、`src/service/review.ts`（批准时记录 `scopeHash`/`approvedHead`/`reviewRoundKind`，接受 `reReview` 标记）、`src/gates.ts`（testing/ga_analysis 调用 `staleReviewBlockers`）；测试：`test/wave3b-review.test.mjs`（评审后改源码阻断、仅改文档不阻断、删断言触发 full、无漂移放行）。剩余：后置重审的增量材料/delta diff（`req_review_input(reReview=true)`）与 `req_review_submit(reReview=true)` 的 scoped-diff 检查项聚焦未实现（当前后置重审需完整重审，接受 `reReview` 仅在提交时记录 reviewRoundKind）；低风险批次依赖 `changeBatches`（OPT-08 未落地，缺批次仅按有 targeted 证据判断）；test-report 按需独立评审（`testReportReviewRequired`/`testReportReviews`/`ERR-REV-042`）未实现。
- 问题/目标：`src/gates.ts`（60-154、450-509）`reviewGate` 只在 code_review/test_code_review 当前阶段运行；进入 testing 后修改产品/测试代码，testing/GA 不重新检查此前批准是否仍匹配当前哈希，可在不重审的情况下走到 GA。
- 修复要求：
  - 新增跨阶段 `staleReviewBlockers`：在 testing/ga_analysis/GA 检查 code_review/test_code_review 批准对应的评审哈希（检视范围与工作区/提交口径按第 33 项）是否仍等于当前哈希，过期阻断或按影响面处置。
  - 按影响面处理：契约、共享状态、blocker/major 修复、断言删除/弱化必须 scoped-diff 或完整重审；文档/低风险局部修复按既定批次策略（OPT-08/第 26 项）处理，但必须可追溯、不能完全无感。
  - test-report 评审仅对 release-blocker、高风险或带人工豁免的报告按需增加质量/提出人验收；普通报告沿用结构化门禁，避免所有需求重型化。
  - 与第 33 项评审范围/哈希口径、第 26 项/OPT-08 批次、第 35 项精确接受匹配、第 47 项 TC 身份/证据校验衔接；复用 `currentReviewHash`/`reviewScopeHash` 单一实现。
- 验收/测试要点：评审后改契约/共享状态/断言删除在 testing 阻断或要求重审；文档/低风险局部改动走批次不阻断但留痕；只改证据/第三方不误判；test-report 高风险需验收、普通不强制；补测试。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§I4）

### 61. 可执行 TC 清单与代码/结果双向映射（P1，I6，2026-12-18 新增）

- 状态：部分完成（已落地部分：TC-ID 精确匹配与测试代码扫描 `src/test-tc-map.ts`（`tcIdMatches`/`scanTestTcMapping`/`testTcMappingBlockers`，缺映射/孤儿/一测试多 TC/截断 fail-closed，经 `src/gates.ts`、`src/service/review.ts` 接入，见第 47 项）；测试计划 TC 表 9 列（设计测试点/正向 oracle/反向·边界 oracle/证据模式/前置/步骤/优先级，`spec/templates/test-plan*.md`，见第 46 项）；TC↔EV 一一对应与严格结果枚举（`src/test-evidence.ts` `testCaseEvidenceBlockers`，见第 58 项）；JUnit/JSON/TAP 结构化结果适配器（`src/evidence-adapters.ts`，见第 25 项）。剩余：TC 表未单列「测试文件 + 测试名」，计划↔代码双向无孤儿校验以测试代码扫描为准而非计划声明执行位置；未新增独立「可执行 TC 清单」交付件/模板。
- 问题/目标：TC 与测试代码/执行结果没有稳定身份映射，计划、测试代码、结构化结果使用不同身份；OPT-07 结构化结果找不到 TC 只 warning，无法证明“这个 TC 在这份代码上确实运行并产生了符合预期的结果”。
- 修复要求：
  - 可执行 TC 清单：每个 TC 至少含 `TC-ID | 设计/NFR 条目 | 测试文件 + 测试名 | 级别 | 风险/优先级 | 前置与数据 | 操作 | 正向 oracle | 反向 oracle | 证据模式`（与第 45 项 TDP/强 oracle 列对齐，不重复两套）。
  - 测试代码中稳定 TC-ID 映射（测试名/describe/函数名/紧邻注释或 `tc-map.json`，复用第 47 项 `tcIdMatches` 精确 token 与扫描器），执行器输出标准 JUnit/JSON/TAP（复用 OPT-07 适配器）；插件校验 TC-ID 唯一、计划与代码双向无孤儿、结果与计划一一对应。
  - 新模板或显式启用结构化证据后：缺失映射、重复 TC、skipped/xfail、报告声称通过但结果缺失 → error 或已有 resolved 升级接受；legacy 旧项目保持 OPT-07 兼容 warning（输出不变）。
  - 文档覆盖矩阵继续检查设计完整性，结构化执行清单检查真实执行，两者不互相替代。
  - 与第 44～49 项（隔离/冻结计划/TC 身份贯穿）、第 58 项（TC↔EV 校验）、OPT-01/07/09 共用同一 TC-ID/适配器/缓存，不另建模型。
- 验收/测试要点：测试代码缺 TC-ID/重复/孤儿/一测试多 TC 阻断（enforced）或 warning（legacy）；skipped/xfail/结果缺失但报告称通过阻断；计划/代码/结果映射一致通过；legacy 输出不变；补测试。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§I6）

### 62. 缺陷 red-green 链（P1，I7，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 3A 组：`req_verify(phase="pre-fix")` 采集失败证据、exit=0 拒绝、defect.redGreen 记录、blocker/major 修复前校验 red-green/redGreenException、修复后同 TC 通过+冻结计划保留校验）。实现位置：`src/service/dev.ts`、`src/types.ts`（RedGreenRecord/RedGreenException）、`index.js`（req_verify/req_defect schema）、`spec/templates/test-report.md` §9、`spec/checklists.json` TS-32；测试：`test/defect-scope-redgreen.test.mjs`。剩余：未做复现测试文件内容级 diff/断言删除或弱化检测（仅校验复现 TC 覆盖、pre-fix 失败、修复后通过、冻结计划包含该 TC）；red-green 强制仅在 workflowVersion=2 且有设计交付件时启用（手工/无设计旧状态按 legacy 流程）；「有自动复现条件」的 minor 缺陷不强制 red-green；测试角色「断言针对原根因」为评审/检查项人工确认，未自动判定。
- 问题/目标：缺陷流程只要求修复后的 targeted/global 证据，没有强制证明复现用例在未修复代码上确实失败，新写一个永远通过的测试也能满足部分形式要求。
- 修复要求：
  - blocker/major 或有自动复现条件的缺陷记录 red-green 链：`preFixFingerprint + 复现 TC 失败证据 → fix → 同 TC + affectedTests 通过 → 必需全局验证`（与第 12/14 项分层/批次衔接）。
  - 新增 pre-fix 证据采集流程（在 fix 前按当前指纹运行复现 TC 并记录失败证据/日志/指纹）；无法自动复现时登记原因、最小复现步骤与人工确认（`acceptedItems` 精确接受该缺陷/TC），禁止伪造 pre-fix 证据；门禁校验 pre-fix 证据指纹与修复前一致、前后为同一复现 TC 身份（复用第 47 项 TC 身份）。
  - 缺陷关闭确认断言针对原根因（结合第 63 项 oracle 强度评审），不得只绕过报错或删除场景。
  - 回归测试进入长期测试集，后续需求的设计/影响面映射可继续引用同一 TC。
  - 与第 14～18 项缺陷流程、第 31～35 项、第 44～49 项 TC 身份、第 58 项证据有效性联动；不另建证据模型。
- 验收/测试要点：缺 pre-fix 证据（blocker/major）阻断；pre-fix 缺失但有登记原因+人工确认通过（标记降级/残余风险）；伪造 pre-fix（指纹不符/非同一 TC）阻断；green 后仍要求 targeted/批次全局；回归测试保留；补测试。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§I7）

### 63. oracle 强度与风险削减（P2，I8，部分采纳，2026-12-18 新增）

- 状态：部分完成（按设计部分采纳，2026-12-18，第 3A 组：弱 oracle 启发式 warning/恒真 error、检查项 CR-19/TR-10/TS-34、可选 mutation 槽位（不进基线/无阈值）、探索式记录模板章节）。实现位置：`src/oracle-validate.ts`（WEAK_ORACLE_RULES/weakOracleSignals）、`spec/checklists.json`、`spec/templates/test-plan.md` §17、`spec/templates/test-report.md` §15、`src/config-check.ts`/`index.js`（mutation 槽位）；测试：`test/evidence-v2.test.mjs`（弱 oracle 相关单测见 `test/test-design-framework.test.mjs` 回归）与模板/清单断言。剩余：未内置 mutation testing 执行器/脚本钩子（仅可选命令槽位+计划/评审指引+人工记录）；覆盖率数据仅报告辅助章节，未做覆盖率采集/可核校验；探索式/人工记录为模板指引，未加结构化校验器。
- 问题/目标：填满 M-01～M-10、H-01～H-22 与设计条目矩阵不等于测试有效；存在 `expect(true)`、只检查调用、只检查文件存在等弱 oracle；统一的覆盖率/变异硬阈值不是正确目标；探索式人工测试缺少结构化证据。
- 修复要求（部分采纳）：
  - 评审清单增加“oracle 强度/弱断言”检查（代码评审/测试代码评审）：关键断言能否区分正确与错误实现，弱 oracle 列 warning 由评审补充。
  - 对核心计价、状态机、权限、数据一致性等高风险逻辑，可选做小范围 mutation testing（注入边界反转、状态覆盖、字段缺失等变异，检查测试能否杀死）；不设统一覆盖率/变异硬阈值。
  - 行/分支覆盖率仅作发现未测区域的辅助指标，不能替代需求覆盖与断言质量。
  - 探索式/人工测试保留结构化脚本、观察结果与证据（证据模式 manual/review 与第 45/54 项一致），不得作为无法证明时默认放行的出口。
  - 与第 45 项 TDP 强 oracle 校验、第 48 项 TR-08/TS-23、第 58/61 项 TC 映射配合；不引入新的强制数字门槛。
- 验收/测试要点：弱 oracle 被评审清单捕获并提示；mutation 为可选流程/脚本不被设为门禁阈值；覆盖率仅供参考；人工/探索式证据结构化记录可校验；补测试/文档。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§I8）

### 64. 执行层确定性/隔离/归因与 Evidence runBy/environment（P1，I9，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 3A 组：执行环境与确定性 8 项校验、失败签名、基线 cases 结构化记录、报告失败分类（既有/新增/已修复）一致性校验、flaky/重跑保留全部尝试与分类/归因/上限/quarantine 审计、Evidence runBy/execution/environment/attempt 字段与服务端写入、关键 NFR 独立执行与仅证据汇总标记）。实现位置：`src/test-determinism.ts`、`src/service/dev.ts`（startDevelopment 基线 cases、verify runBy/attempt/flaky、finalizeEvidence）、`src/validation.ts`、`src/gates.ts`、`spec/templates/test-plan*.md` §15、`spec/templates/test-report.md` §7/§13/§14、`spec/checklists.json` TS-33；测试：`test/test-determinism.test.mjs`、`test/defect-scope-redgreen.test.mjs`。剩余：确定性节仅在 v2 新需求强制（legacy warning）；测试执行器不自动使用计划声明的种子/时区/数据快照（插件只校验声明与证据上下文）；独立执行规则对普通 TC 不强制、对 release-blocker NFR 由 H8 规则强制；quarantine 仅对结构化结果中名称含 quarantine/skip/跳过 且带 TC-ID 的 skipped 用例审计。
- 问题/目标：测试计划未显式记录环境、依赖、数据快照、随机种子、时间/时区、并发条件与清理要求；基线失败只按命令名与 exit code 不按 TC；flaky 重跑未保留全部尝试分类；Evidence 无 runBy/执行上下文（含 Evidence schema 统一扩展）。
- 修复要求：
  - 测试计划显式记录环境、依赖、数据快照、随机种子、时间/时区、并发条件与清理要求；每个用例可独立重跑，不依赖执行顺序与上一用例遗留状态（与第 45 项前置与数据/清理要求、既有 TS-20 进程清收衔接）。
  - 基线失败按具体 TC 和失败签名记录（复用 OPT-07 结构化结果）；报告区分「既有失败 / 新增失败 / 已修复失败」。
  - flaky 重跑保留所有尝试并分类环境、产品、测试脚本原因；不得无限重试或 quarantine 静默消除失败；性能类按第 56 项同环境对比处理。
  - Evidence 统一 schema v2 扩展（与 H5/H8/I6 等共用）：`runBy`、执行上下文（阶段/批次/复跑/attempt/reason）、环境哈希/摘要；关键功能/高风险用例默认由测试角色独立执行，复用开发证据按 IMP-0047 标记“仅证据汇总”并记录授权与残余风险。
  - 与第 54/57 项 evidence 字段、第 25 项/OPT-07 重跑/flaky 审计、第 56 项同环境对比、第 47 项 TC 身份共用；Evidence schema v2 为 H/I 共用单一来源（`src/types.ts` + 适配器 + 校验器）。
- 验收/测试要点：计划缺环境/种子/清理字段 error；基线 TC 失败签名区分既有/新增/已修复；flaky 保留全部尝试并分类，无原因/无限重试/quarantine 静默阻断；Evidence 正确记录 runBy/环境/上下文；独立执行与 IMP-0047 复用标记校验；旧证据兼容；补测试。
- 设计：docs/2026-12-18-nfr-test-evidence-design.md（§I9）

### 归类/合并说明

- **I2 → 第 34 项**：执行范围 `scope` 与证据用途 `purpose/kind` 分离、批量全局证据记录覆盖缺陷与套件清单，已含于第 34 项（E3/E4/N1/A5.2 的 global 范围白名单），不另设条目。
- **H3 → 第 50 项**：设计 `docs/2026-12-18-nfr-applicability-challenge-design.md`，本条 52 的 NFR-ID 与第 50 项的 16 类适用性表共用命名空间与接口。
- **I5 → 第 44～49 项**：设计 `docs/2026-12-18-test-design-isolation-design.md`；2026-12-18 最新评审：改为现有 `req-tester` 的隔离 assignment（不新增角色/预设；隔离须由可执行机制强制，不可验证时 fail-closed）；可选高风险左移为第 49 项，默认关闭、非前置。
- **H9 / I10 → 实施顺序**：H 侧先 H1 → H2 → H4/H5 → H7/H8；I 侧先 I1/I2/I3 与 H1（先封执行证据绕过）→ I4 → I6/I7 → I5/I8/I9；写入设计文档路线图与本表备注，不单独设 TODO 项。
- **复用与联动**：第 51/54/58/59 项共用统一证据模型与选择器（与 OPT-07/OPT-09 及第 23/27/30 项协同）；第 52 项与第 50 项零适用接口；第 56 项与第 15 项（F6）联动；第 58/61 项与第 44～49 项（隔离/冻结/TC 身份）联动；第 60 项与第 26 项/OPT-08 联动；第 62 项与第 14～18/31～35 项联动；第 64 项与 H5/H8/I6 共用 Evidence schema。

## 角色流程、澄清、设计与实现一致性补强（2026-12-18 新增，承接第三轮 J/K/L/M，已设计待实施）

> 设计文档：`docs/2026-12-18-role-flow-clarification-design.md`（J/K，对应第 65～77 项等；J8 并入第 33 项）与 `docs/2026-12-18-design-implementation-consistency-design.md`（L/M，对应第 78～87 项）。逐项回复见 `third-review-todo.md` §O「J/K/L/M 专项回复与处置」（总览表即固定映射）。J8 并入第 33 项（不另设条目）；J12 为保持项；J13/K12/L12/M9/M10 为实施顺序/测试清单，写入设计文档与本表备注（不单独设条目）。第 65～87 项与既有第 1～64 项、OPT-01～OPT-12 的复用关系见各条「复用/联动」及节末「归类/合并说明」。

### 65. 评审清单核心项禁止 NA 与证据可核查性（P0，J1/J11，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 2A-1 组：结构化事实来源 + J1 门禁/证据/NA 主体已实现；高风险零发现的反证说明目前仅 warning 不阻断，评审材料正文未单独展示 facts 摘要）
- 实现位置：`src/applicability-facts.ts`（`deriveApplicabilityFacts` 仅来自结构化 payload/设计注册表/状态结构化字段/显式声明，`checklistItemApplicability` 按 `naFactKey` fail-closed 返回 required/naAllowed，`assertFactsBoundToCurrentArtifacts` 校验 factsDigest 与交付件哈希绑定，v2 缺结构化来源 `missingStructured` → `ERR-REV-055`）；`src/types.ts`（`ApplicabilityFacts`、`ReviewChecklistItem.required/naReason/applicabilityBasis/naFactKey/factValue/factsDigest`、`ReviewSubmission.counterEvidence/factsDigest`）；`spec/checklists.json` + `scripts/spec-compile.mjs` + `src/generated/checklists.ts`（`required/naAllowed/naFactKey/counterProof` 元数据，CL-15/P1-12/P2-12/SM-12=uiRequirement、P1-04/P2-05/SM-04=nfr.applicability、P1-06=availability.reliability、CR-15/TS-18=uiOrFrontendAsset、TS-21=asyncLifecycle、P1-07/P2-03/CR-02/CR-14/CR-16/TR-06=counterProof）；`src/review-evidence.ts`（`isVerifiableEvidence` legacy/v2 严格引用、`validateNaReason` 理由+事实引用+自报值比对、`factValueFor`）；`src/service/review.ts`（锁内重算 facts、`normalizeChecklist` 核心 NA `ERR-REV-050`、NA 理由/依据 `ERR-REV-051`、自报不一致 `ERR-REV-057`、事实不允许 NA `ERR-REV-056`、证据 `ERR-REV-053`、批准 required 未 pass `ERR-REV-052`、factsDigest 过期 `ERR-REV-057`、legacy warning）；`src/gates.ts` `reviewGate` 复查已存批准与当前事实；`index.js` `req_review_submit` schema 增加 `naReason/applicabilityBasis/counterEvidence/factsDigest`。
- 测试：`test/applicability-facts.test.mjs`（非 UI 无契约允许 NA、H3/未知事实 required、新增 UI/前端资产自动变 required、v2 事实缺失 fail-closed、legacy-markdown 明确标记、核心 NA 拒绝、条件项 NA 需理由+事实依据、自报事实不一致拒绝、占位证据拒绝、legacy 证据错误文案兼容、reviewGate 对已存批准/当前事实复查）。
- 剩余：`counterEvidence` 目前仅存字段并给出 warning，未按设计阻断已批准零发现（为兼容既有 400+ 测试未强制）；评审材料/状态中未单独渲染 factsDigest/NA 事实摘要；`reviewGate` 对历史 legacy 批准的严格校验仅 v2 启用。
- 问题/目标：`src/service/review.ts` 的 `normalizeChecklist` 对全部检查项接受 `pass/fail/na`，批准只排除 `fail`，没有 `required`/`naAllowed`/`naReason`；CL/P1/P2/SM/CR/TR 的每一项（范围、契约、证据、构建、测试覆盖等核心项）都可填 NA 后批准。检查项证据校验 `/[#：:\/.]|md/i` 的 `|md` 分支过宽（"recommend" 也算可核查证据）；零发现时无高风险反证说明。与 A5.1 同源但影响更重。**2026-12-18 最新评审修订：适用性判定必须先改为结构化事实来源**——由插件确定性计算 `ApplicabilityFacts`（来源为 OPT-01 结构化交付件 payload / 设计注册表 / 状态结构化字段 / 协议声明；禁止从 Markdown 关键词或评审人自由文本推导），`ChecklistItem` 的 `required`/`naAllowed`/`naFactKey` 由事实派生；不信任提交自报；事实来源未落地前不单独上线 J1。
- 修复要求：
  - **前置：结构化事实来源（`ApplicabilityFacts`）**：新增 `src/applicability-facts.ts`（或等效模块），由插件确定性计算 `ApplicabilityFacts`（如 `hasUi`/`hasFrontendAssets`/`hasContract`/`hasFieldsOrFrames`/`hasExternalInterface`/`hasPersistentState`/`hasConcurrency`/`hasNfrApplicable`/`hasRiskIndicators` 等，按需扩展）；来源仅限 OPT-01 结构化交付件 payload / 设计注册表 / 状态结构化字段 / 协议声明；**禁止从 Markdown 关键词或评审人自由文本推导**；事实缺失/过期/来源冲突时按策略 fail-closed 或显式告警/阻断；legacy 旧 state 无结构化事实显式 warning，新需求不得静默 legacy；实施顺序：结构化事实来源 → `ApplicabilityFacts` → J1 门禁（事实来源未落地前不单独上线 J1）。
  - `ChecklistItem` 增加 `naFactKey`（及由事实派生的 `required`/`naAllowed`、`naReason`/`naBasis` 或等效结构化字段）；清单项通过 `naFactKey` 绑定事实（如 UI/契约/外部接口/风险项），由插件据 `ApplicabilityFacts` 计算 `required`/`naAllowed`，**不接受评审提交自报**；无 `naFactKey` 的核心项恒 `required` 不可 NA；核心项填 NA 直接 error；NA 仅事实证明不适用时允许且必须给理由 + 事实依据。
  - 可 NA 项必须填写具体理由与适用性依据，且对应 `ApplicabilityFacts` 事实为不适用（引用材料具体来源：文件路径/行号/ID/章节；移除过宽的 `md` 子串判定，复用 A5.1 清理后的精确可核查规则与第 35 项精确匹配器）。
  - 批准条件改为所有 `required` 项 `pass`（不再仅"无 fail"）；`required`/`naAllowed` 由事实派生（服务端重算，忽略提交自报）；`fail` 仍阻断。
  - 评审证据须引用材料中的具体来源/行/ID；不信任提交自报；零发现时对高风险判断补充反证说明（评审清单/模板/简报同步，承接 J11 的 reviewer 建议）。
  - 评审提交 schema（`index.js`）、评审材料说明、检查项模板与范围文字同步；与第 1/35 项、A5.1、第 51/58 项证据校验共用同一"来源可核查"判定，不新建证据模型。
- 验收/测试要点：全部 NA 批准被拒；核心项 NA 被拒；可 NA 但无理由/无依据被拒；证据仅 "recommend"（含 md 子串）不算可核查、具体文件:行/ID/章节通过；required 项非 pass 被拒；零发现缺反证说明被拒/提示；完整合法提交通过。结构化事实（2026-12-18 评审补充）：`ApplicabilityFacts` 缺失/过期/来源冲突 → 按策略阻断/告警；评审人自报 NA/required/naAllowed 被拒；无 UI 且无契约事实 → UI/契约相关项 `naAllowed=true` 可 NA（需理由+事实依据）；有 UI/契约事实 → 对应 `required` 项不可 NA；事实变化（设计新增 UI/契约/外部接口/风险）自动改变 `required`/`naAllowed` 并使旧 NA 批准失效/需重评；legacy 无结构化事实显式 warning 或按策略阻断，新需求不得静默 legacy；事实来源未落地前不单独上线 J1。补测试。
- 复用/联动：A5.1（第 41 项宽正则清理）、第 35 项精确接受匹配、第 1 项评审材料与范围文字；第 66 项确认链、第 69 项材料版本、第 71 项评审可用性强相关；OPT-01 结构化交付件、第 74 项 ClarificationPacket（事实来源）、第 50 项 NFR 零适用事实、第 80 项 L10 DesignGraph、第 83 项 M1 设计版本、第 73/75 项问题/范围哈希；不另建证据形态校验。
- 设计：docs/2026-12-18-role-flow-clarification-design.md（已同步修订：J1 增加结构化事实来源前置）

### 66. 真人确认链、问题模型与技术栈/验收语义来源绑定（P0，J2/J3/K5/K8，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 2B-2 组）。实现位置：`src/host-confirmation.ts`（`resolveHostQuestionsBridge`，probe/ask，失败 ERR-CONF-007）、`src/confirmations.ts`（ConfirmationRecord、一次性 confirmationId 签发与消费校验、question/state digest、nonce/过期/usedAt、高风险分类、信任标签、`highRiskAcceptanceWithoutHost`、`prepareConfirmation`/`finalizeConfirmation`、`requireHost`）、`index.js`（`callContext` 从 `agent.ctx.get('userQuestions')` 注入 bridge + callId）、`src/service/clarify.ts`（`req_scope_confirm` 走确认链，`req_question` 问题选项/推荐/回答历史/追加/处置、dispose 确认人）、`src/question-model.ts`（Question v2 校验/追加回答/处置/修订）、`src/service/ga.ts`（`req_escalate(resolve)` 确认链/高风险标注/残余风险；acceptedItems 高风险分类）、`src/hotfix.ts` + `clarify.ts`（热修授权不伪造 plugin-ask，笔记中的 confirmationId 降级 lead-attested 并记录插件记录）、`src/validation.ts`（v2 技术栈确认 ERR-CLAR-040/041/042 绑定 Q/确认记录/选项/确认人；验收口径来源+来源凭证 ERR-CLAR-075）、`src/artifact-schema.ts`/`src/artifact-render.ts`/`src/artifact-legacy-parse.ts`（结构化 payload 技术栈 questionId/optionId/confirmationId 与验收来源列）；`test/confirmations-question-model.test.mjs`、`test/hotfix-flow.test.mjs`。
- 剩余/边界：默认 `requireHost=false` 且无 Host 桥（直接服务调用/无 UI）时，高风险动作（范围确认/裁决/热修）按设计降级为显式 `lead-attested` 并记录 `highRisk` 与 GA 残余风险，**未默认 fail-closed**；设置 `state.config.confirmations.requireHost=true` 时无桥一律 ERR-CONF-004。真实 Host UI 路径用 fake `userQuestions` 桥验证；宿主 UI 无回答者/非 live root 时 `resolveHostQuestionsBridge.ask` 抛 ERR-CONF-007（主控工具调用会落到降级/拒绝）。`req_question(answer)` 的 UI 提问仅在桥可用时发起，普通回答可 lead-attested。
- 问题/目标：`req_scope_confirm`/`req_escalate(resolve)` 只记录主控写入的自述，`leadSessionID` 只是路由归属；`createRequirement(type="hotfix")` 无授权字段；Host 若无不可伪造确认凭证需如实降级标注。`Question` 只有 text/why/blocking/status/answer/answeredAt，无 options/推荐项/版本/answeredBy/confirmationId，回答可被覆盖；技术栈缺确认只是 warning、确认不关联已回答阻塞问题 ID，简易模式 designer-p2 补问路径不清；验收语义表四列非空即可，来源可以是作者自填。
- 修复要求：
  - 确认链：Host 在真实 `ask_user_question` 回答后可提供不可由角色工具伪造的 `confirmationId` 时，scope/escalation/hotfix 记录 ID、问题摘要、回答、确认时间、确认人；Host 暂不支持时如实标注"主控代录、非独立真人证明"，高风险豁免不得宣称强身份验证；`leadSessionID` 不得作为授权凭证（文档/信任边界写清）。
  - 问题模型：`Question` 扩展 `options`/推荐项与理由/提问版本/`answeredBy`/`confirmationId`/回答时间/处置（与第 74 项 disposition 同字段）；回答改为追加历史（当前答案为最新投影）；技术栈等固定问题引用结构化 optionId，而非整段答案复制。
  - 技术栈：新需求缺技术栈或确认人/时间为 error，旧需求按创建版本 legacy；确认记录关联具体已回答的阻塞问题 ID（不再扫描"确认"字样）；明确简易模式补问路径（允许 `designer-p2`/主控 `question.add`，或文档化"调 clarifier"调度）。
  - 验收语义来源：每个 REQ 的验收语义增加 `sourceQuestionId`/`confirmationId` 或 `source: proposer | existing-contract | reviewer`；区分"提出人确认"与"作者推导"，作者推导的新约束须评审明确接受（不得以 clarifier 自填当冻结事实）。
  - 与第 74 项 ClarificationPacket、第 73 项 questionsRevision、第 50 项零适用、第 54/57 项证据/独立验证衔接；复用确认记录模型，不另建两套。
- 验收/测试要点：缺/伪造 confirmationId 被拒或按降级如实标注（高风险豁免未标注阻断/警告）；回答 A→B 历史保留两次及回答人/凭证；技术栈新需求缺失 error、有确认人与问题关联通过；legacy 兼容；简易模式补问路径可执行；验收语义无来源/作者推导未评审接受阻断；高风险豁免不得显示为强身份验证。补测试。
- 复用/联动：J2/J3/K5/K8/K11 同项；第 74 项 packet（confirmationId/问题处置）、第 73 项问题 revision、第 71 项热修授权、第 50 项 NFR 优先级确认、第 51/57 项证据/独立验证、既有 scope/escalation 字段。
- 设计：docs/2026-12-18-role-flow-clarification-design.md

### 67. CR 历史 append-only、取代链与 ID/版本单调（P0，J4，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2B-1 组）。实现位置：`src/history.ts`（计数器/append-only/supersede/选择器）、`src/types.ts`（IdCounters/artifactHistory/superseded）、`src/store.ts`（next*Id 委托、latestReview 活动选择）、`src/service/ga.ts`（CR 失效链与 CR 编号）、`src/service/clarify.ts`（artifact version/history）、`src/service/review.ts`（round 分配）；测试：`test/history-monotonic.test.mjs`。
- 问题/目标：`src/service/ga.ts` 的 `invalidateDownstream` 物理删除下游 artifact 注册、reviews 只保留 clarification_review，后续重交版本从 1 重置；评审轮次与 F/OBS ID 按当前 state 保留记录数生成，CR 后会复用（F-001/OBS-001 再次出现），旧 acceptedItems/导出文档/事件引用指向不同内容。
- 修复要求：
  - 历史只追加不物理删除：旧 artifact/review 标 `superseded: true`（含 supersededBy/时间/原因），门禁与展示只选 `active`（最新有效版本）；CR 保存"哪一版被哪一版替代"的链。
  - artifact 版本、review 轮次、F/OBS/ESC 等 ID 使用持久计数器或 events 最大值单调递增，不再按当前 state 保留记录数生成；旧 state 首次加载时从现有最大 ID/版本初始化计数器。
  - `invalidateDownstream` 改为失效标记+新轮次开启（不删历史，证据失效按第 83 项设计版本处理），下游阶段重走时创建新版本。
  - 门禁选择 active 的判定统一封装复用，避免各调用点自行过滤。
- 验收/测试要点：CR 后旧 artifact/review 仍可查、active 为新版本；重交后版本号/评审轮次/F/OBS ID 不复用；旧 acceptedItems 与导出文档仍指向原版本；多次 CR 后历史链完整；门禁只按 active 判定；state 旧数据初始化正确；补测试。
- 复用/联动：第 60 项 staleReview、第 26 项/OPT-08 批次、第 31 项状态统一写入、第 83 项 Evidence 设计版本、`state.history`/events 既有结构复用。
- 设计：docs/2026-12-18-role-flow-clarification-design.md

### 68. GA 分析 fallback/空提交/无改进项依据与文档状态（P1，J5/J11，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2B-2 组）。实现位置：`src/ga-analysis.ts`（`recordGaAnalysisAttempt`、`validateFailRecord` 需真实 analyst 尝试或完整读材料+attemptedAt、`validateEmptySubmission` 需 rationale+素材 digest、`renderGaAnalysisSection`、`validateGaAnalysisRecord` ERR-GA-004）、`src/types.ts`（`GaAnalysisAttempt`、`GaAnalysis.rationale/materialDigest/failure/fallbackPending/fallbackItemIds/noFindingsBasis`）、`src/service/ga.ts`（`improvementAction(fail)` 绑定尝试/错误/失败类型并写 failed_recorded；analyst submit 失败尝试持久化、空提交 rationale+digest、fallback pending 标记、GA 文档显式状态/尝试/错误/残余风险/fallback 未入正式索引；`deliverGa` ERR-GA-003；`gates.ts` ga_analysis v2 ERR-GA-004）、`src/improvements.ts`（`markGaAnalysis` 扩展）、`src/service/common.ts`（status 显示 GA 分析状态/attempts/fallback）、`index.js` schema 新参数；测试：`test/ga-analysis-fallback.test.mjs`。
- 问题/目标：lead 无需证明调用过 analyst 或真实错误即可 `req_improvement(action="fail")` 写 `failed_recorded`；analyst 空列表也 completed 且无理由；`deliverGa` 文档不显示 `gaAnalysis.status`，失败空 item 与正常无改进项不可区分；无"无改进项"判断依据与素材摘要 hash；fallback 项写 pending 时未标"尚未入正式索引"。
- 修复要求：
  - `failed_recorded` 必须绑定真实 analyst 尝试记录（尝试次数/错误详情/时间/会话）与错误；lead 不能无尝试证据 self-fail，门禁拒绝伪造。
  - 空列表提交（completed 无 items）增加 `rationale`；记录"无改进项"判断依据与素材摘要 hash（复用第 69 项材料 digest/版本）。
  - GA 文档显式输出 `gaAnalysis.status`（completed/failed_recorded）、尝试次数、错误、残余风险；fallback 不得静默等价于完成。
  - fallback 改进项写入 pending 时 GA/状态标明"尚未入正式索引"。
  - 与 improvement-analyst 读取材料版本/已有清单一致（第 69 项）。
- 验收/测试要点：无尝试/错误自报 failed_recorded 被拒；真实尝试失败记录通过并在 GA 文档显示状态/尝试/错误/残余风险；空列表缺 rationale 被拒；无改进项依据+摘要 hash 记录；fallback 标记"尚未入正式索引"；正常 completed 与 failed_recorded 文档可区分。补测试。
- 复用/联动：J5/J11；第 69 项材料 digest、第 24 项/OPT-06 评审材料、第 17 项报告自动渲染、第 40 项结论推导。
- 设计：docs/2026-12-18-role-flow-clarification-design.md

### 69. 评审/GA 分析材料提交时 digest 复核（P1，J6，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2B-2 组）。实现位置：`src/types.ts`（`ReviewInputDelivery.materialVersion/packetVersion/questionsRevision`、`ReviewSubmission.materialVersion/packetVersion/packetSemanticHash`）、`src/service/review-input.ts`（`reviewInput` 计算 materialVersion 并记录、页头显示材料版本/澄清包/问题 revision；`assertReviewInput` 提交时比较重建材料 digest（ERR-REV-060）、GA 分析强制 digest 且要求 materialVersion（ERR-REV-062）；材料变化重建投递记录、旧页失效；材料展示冻结澄清包关键结论/确认链信任档位）、`src/service/review.ts`（reviewSubmit 锁内重建材料并 digest 复核、保存 materialVersion/packetVersion）、`src/service/ga.ts`（GA analyst 提交锁内重建材料+digest 复核）；测试：`test/review-material-digest.test.mjs`。未加跨调用规范化结果缓存（每次重建材料，材料规模小）。
- 问题/目标：`assertReviewInput` 对普通评审只比较 `artifactHash`，GA 分析跳过 hash；取页后问答、接受豁免、观察项、已有改进项变化而 artifactHash 不变；`reviewSubmit` 保存 inputDigest 却不重算比较；分页记录只有总页数。
- 修复要求：
  - `reviewSubmit` 提交时重建当前材料并计算 digest，与 `delivery.digest` 比较，不一致拒收（普通评审同时保留 `reviewHash`/`artifactHash` 检查；GA 分析必须启用 digest 检查）。
  - 分页读取记录带材料版本（digest/version），材料变化后旧页失效并要求从 part 0 重取（与第 42 项 pageChars/partsRead 同口径）。
  - 复用统一材料构建/digest 函数，避免各角色各算一套。
- 验收/测试要点：取页后问答/豁免/观察项/改进清单变化后提交被拒并提示重取；普通评审 artifactHash 不变但材料变化仍拒；GA 分析 digest 不一致拒；相同材料提交通过；分页材料版本变化旧页失效；补测试。
- 复用/联动：第 42 项分页校验、第 24 项/OPT-06 评审查询、第 60 项评审后变化、第 44～49 项 `req_test_basis` 投递 digest、第 68 项素材 hash。
- 设计：docs/2026-12-18-role-flow-clarification-design.md

### 70. 交付件提交锁内复查与损坏 state 安全（P0，J7/J9，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 1 波 A 组）
- 实现位置：`src/service/clarify.ts`（`artifactAction` 将作者/阶段/允许交付件/`validateArtifact`/冻结澄清哈希复查全部移入 `withState` 锁内，入口阶段与当前阶段不同且 kind 不允许抛 `ERR-ART-021`，允许的返工 kind 按当前阶段重新校验并注明阶段变化；写入顺序 artifact→AGENTS.md→state 注册，回调失败或 state 保存失败均回滚文件；`dryRun` 保持锁外只读）、`src/service/review.ts`（`reviewSubmit` 锁内复查阶段/评审人/当前评审哈希/测试计划校验/检查清单/材料摘要，阶段或材料变化抛 `ERR-REV-061` 且不写部分记录）、`src/store.ts`（`scanStates` 显式返回 `corrupted[{id,dir,error,code:"ERR-STORE-010"}]`、`listStates` 包装、`nextRequirementId` 委托目录/序列分配、`createRequirementState` 目录已存在抛 `ERR-STORE-011`、`resolveRequirementId` 错误列出损坏目录）、`src/requirement-ids.ts`（目录名+`.sequence.json` 分配、`parseRequirementDirName`、`allocateRequirementId`）、`src/service/create.ts`（`req_create` 用 `.create.lock` 跨进程锁原子分配 ID、损坏目录在返回文案与 `requirement.configured` 事件 detail 列出、`listRequirements`/`getStatus` 显示损坏目录）、`index.js`（横幅与 `req_doctor` 显示损坏目录且缓存 key 含损坏/状态指纹、自动续跑遇损坏且无活动需求跳过并告警、不把损坏需求当不存在）、`src/service/common.ts`（statusText/briefText 派生阻塞与旧版本告警）。
- 测试：`test/state-workflow.test.mjs`（等待锁期间阶段变化→`ERR-ART-021`；允许返工 kind 按新阶段重新校验成功；AGENTS.md 写失败回滚 artifact 文件且 AGENTS.md 不变；两个不同 kind 并发提交都注册；`reviewSubmit` 等待期间阶段变化→`ERR-REV-061` 不写记录）、`test/state-scan-ids.test.mjs`（损坏 state→`ERR-STORE-010` 显式列出、新需求不复用 ID 不覆盖原目录、无序列文件仍单调、并发 `req_create` 5 个 ID 唯一、`ERR-STORE-011` 拒绝覆盖）、`test/plugin.test.mjs`（横幅损坏提示、自动续跑并发）、`test/state-lock.test.mjs`（`recordDelivery` 同一状态锁/并发不丢）。
- 问题/目标：`artifactAction` 在 `withState` 前完成 author/stage/allowedArtifacts/validateArtifact，锁内不复查（CR/advance 并发可复活旧阶段交付件）；`reviewSubmit` 锁内不复查 stage；写 AGENTS.md 与写 artifact/state 异常无补偿。`listStates` 损坏 state 静默跳过，`nextRequirementId` 基于 listStates 会在 state.json 损坏时重用 REQ ID 覆盖原 state。
- 修复要求：
  - `artifactAction` 的 author/stage/allowedArtifacts/validateArtifact 复查与最终校验放入同一 `withState` 锁；`reviewSubmit` 锁内复查 stage（及现有材料/hash 检查）。
  - AGENTS.md 与 artifact/state 写入顺序与异常补偿明确（先校验/临时写/失败回滚或记录可恢复状态，避免文件已改而 state 未注册）；复用状态写入单一入口（第 31 项/OPT-05）。
  - 需求 ID 分配基于目录名/持久序列，不依赖可解析 state；损坏目录显式报错，不跳过、不重用 ID、不覆盖原 state；`listStates` 返回错误列表；autodrive/创建/status 不把损坏需求当不存在。
- 验收/测试要点：锁等待期间 CR/advance 后旧阶段提交被拒；`reviewSubmit` 锁内 stage 变化被拒；异常注入后 AGENTS.md/state 一致可恢复；损坏 state 不再导致 ID 重用或覆盖，`listStates` 报告错误，autodrive/创建/status 报错不误判；补测试。
- 复用/联动：第 31 项统一锁/状态写入、第 23 项/OPT-05 跨进程锁与迁移备份、第 32 项长命令出锁、第 39 项文档导出、第 72 项 `writeAgentsGuide`。
- 设计：docs/2026-12-18-role-flow-clarification-design.md

### 71. 热修流程语义与最小入口包（P1，J10/K9，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2B-1 组；按用户确认采用热修不做事后补设计：testing→ga_analysis）。实现位置：`src/gates.ts`/`src/constants.ts`（状态机与 STAGE_META）、`src/hotfix.ts`（hotfixEntryBlockers）、`src/validation.ts`（validateHotfixNote 7 节 v2/legacy 兼容）、`src/service/dev.ts`（req_dev_start 前热修门禁）、`src/service/clarify.ts`（hotfix 授权解析）、`src/artifact-schema.ts`/`src/artifact-render.ts`/`src/artifact-legacy-parse.ts`（hotfix-note 7 节结构化）、`index.js`；测试：`test/hotfix-flow.test.mjs`。
- 问题/目标：热修 testing 后进入 design_p1/p2 评审（`nextHotfix`/`nextStage` 硬编码）——若为笔误应 `testing→ga_analysis`，若确为事后补设计需命名说明并简化；完整热修阶段图无测试。`hotfix-note` 非必需，热修直接 development，根因/影响/复现/授权/回滚可无冻结记录，绕过澄清。
- 修复要求：
  - 先确认产品语义并写入设计文档/`docs/SPEC.md`：笔误则改 `testing → ga_analysis`；保留则显式命名"事后补设计/审计"，说明为何不是 GA 前重新开发并简化不必要的热修交付要求。补完整热修状态机测试（阶段图、允许交付件、评审/验证要求）。
  - 热修最小入口包：`hotfix-note` 在 `req_dev_start` 前强制存在（问题/根因假设、影响面、复现 TC、授权 confirmationId（第 66 项）、回滚与验证策略）；不套完整 14 角度/NFR 表。
  - `req_dev_start` 对热修校验 hotfix-note 与授权（缺失阻断）；允许热修精简澄清产物，但最小入口不得省略。
  - 若保留事后补设计：标注为审计/事后设计，不以其替代入口冻结；与既有 `hotfix-note` 交付件/模板/检查项同步。
- 验收/测试要点：热修无 hotfix-note/授权不能 `req_dev_start`；最小入口必填要素校验；完整热修状态机路径按确认语义通过并有测试；笔误修正后 testing→ga_analysis；事后补设计语义下文档/模板/检查项一致；补测试。
- 复用/联动：第 66 项确认链、第 16 项类型/入口、第 14～18 项缺陷流程、第 72 项角色细节、第 44～49 项（热修是否强制测试隔离按设计）。
- 设计：docs/2026-12-18-role-flow-clarification-design.md

### 72. 角色执行细节：lead preset/续跑预算、AGENTS 保留人工修改、tester 争议复核（P1，J11，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2B-1 组）。实现位置：`roles.js`（roleForPreset fail-closed + leadPresets）、`index.js`（CONFIG_DEFAULTS leadPresets/阶段与无进展预算、callContext/presetIsOurs fail-closed、req_drive resetTotal、req_scaffold）、`src/service/clarify.ts` + `src/agents-guide.ts`（用户区合并/ERR-ART-022/overwrite）、`src/gates.ts`（剥离用户区比较）、`src/service/dev.ts`（dispute/第二判断 ERR-DEF-020/021）、`src/service/ga.ts`（resume 预算语义）；测试：`test/role-autodrive.test.mjs`、`test/agents-guide-merge.test.mjs`、`test/defect-second-judgment.test.mjs`、`test/plugin.test.mjs`。
- 问题/目标：`roles.js` 把未知 preset 映射 lead，mountAllSessions 下任意未知角色获主控权限；`maxAutoContinuations=20` 是总续跑次数易耗尽；`writeAgentsGuide` 覆盖带 marker 的后续人工修改；tester 同时 add/verify 自己缺陷且无第二判断机制。
- 修复要求：
  - lead preset 仅对明确的主会话/主控 preset 放行，其他未知 preset fail-closed；挂载限制/报错明确；`roles.js`/`index.js`/`cordis.patch.yml` 同步重生成。
  - `maxAutoContinuations` 改为阶段预算或无进展预算并保留总硬上限（配置/状态字段、`continueRequirement` 判定、`req_status` 展示）。
  - `writeAgentsGuide` 支持用户保留区/合并，或在覆盖前返回差异并要求显式确认；人工修改不静默覆盖（与第 70 项写顺序/补偿协同）。
  - tester 缺陷争议（tester 自提/拒绝/关闭 blocker 或提出人争议）引入质量评审或提出人验收，不能单方闭环。
  - 其余角色细节归类：reviewers→第 65 项、designer→第 81 项、clarifier→第 77 项、code-reviewer→第 33/65/69 项、improvement-analyst→第 68/69 项。
- 验收/测试要点：未知 preset 不放行 lead 权限；续跑预算按阶段/无进展生效且总上限保留、状态可见；AGENTS.md 人工修改保留/覆盖需确认且差异可见；tester 争议进入质量评审/提出人验收被记录；补测试（含 `roles.js`/`cordis.patch.yml` 生成一致）。
- 复用/联动：第 31 项续跑写状态、第 65/68/69/77/81 项、OPT-03（若已落地经 spec 生成）、第 39 项文档导出、第 84 项 M3 自动事实摘要。
- 设计：docs/2026-12-18-role-flow-clarification-design.md

### 73. 问题集 revision 使范围冻结与已有评审失效（P0，K1，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2B-1 组）。实现位置：`src/types.ts`（questionsRevision/pendingQuestionChanges/disposition）、`src/scope-binding.ts`、`src/service/clarify.ts`（questionAction add/answer/dispose、confirmScope 处置校验）、`src/gates.ts`（scopeFreezeBlockers + 评审哈希含 questionsRevision/feasibility/conditions）、`src/service/common.ts`（status 显示）；测试：`test/question-revision-invalidation.test.mjs`。
- 问题/目标：`questionAction(add/answer)` 只改 questions/qa.md，`clarification_review`/`simple_review` 不检查未答问题与 scope.frozen，reviewHash 不看问答版本；范围冻结后新增影响验收的阻塞问题→回答→旧冻结/批准仍有效。
- 修复要求：
  - 问题集增加 `questionsRevision`（每次语义性 add/answer 递增）；语义性变更使 `scope.frozen=false`、相关评审失效（`currentReviewHash`/冻结哈希覆盖 questionsRevision 或对应版本）。
  - 要求作者明确处置：更新澄清件后重新冻结，或登记"答案不改变范围/验收"的理由（no-impact，结构化，复用第 74 项 disposition）；不能以回答时间推断影响。
  - `clarification_review`/`simple_review` 入口与门禁检查未答阻塞问题、scope.frozen 与 `questionsRevision` 一致性。
  - 兼容旧 state（无 questionsRevision 按 0/legacy），新需求强制。
- 验收/测试要点：冻结→新增并回答影响验收问题后旧 scope/批准失效、需重新冻结或登记 no-impact；no-impact 登记后放行；新增未回答问题阻断评审；旧 state 兼容；补测试。
- 复用/联动：第 74 项 ClarificationPacket（questionsRevision 字段、编译/处置）、第 75 项 scope 绑定、第 66 项问题模型、第 60 项评审后变化、第 31 项 blockedOn 派生。
- 设计：docs/2026-12-18-role-flow-clarification-design.md

### 74. 问答编译进冻结澄清包 + ClarificationPacket 单一事实源（P0，K2/K11，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 2B-2 组）。实现位置：`src/clarification-packet.ts`（`buildClarificationPacket`/`recordClarificationPacket` 确定性编译、packetVersion/packetHash/semanticHash、历史 append-only 与 superseded、`clarification-packet.json` 落盘、`currentPacket`/`assertPacketCurrent`/`assertPacketSemanticCurrent`/`packetSummaryLine`/`latestChangeAssessment`；编译前校验已回答问题 disposition/refs、未决项 ERR-CLAR-064/060、v2 技术栈字段）；`src/packet-change.ts`（`buildPacketSemanticModel`/`diffPacketSemantics`/`classifyPacketChange`/`packetDomainHashes`：结构化字段级 diff，wording-format 仅新版本/审计、semantic 按域、其他/歧义 conservative-full、legacyUnavailable 保守、自报 wording 不一致自动升级 ERR-CLAR-066、不读作者自报）；`src/change-impact.ts`（单一 `INVALIDATION_MATRIX`/`evaluateChangeImpact`/`applyChangeInvalidationPlan`/`applyAssessmentToOpenChange`/`domainsAffectingReview`/`changeImpactRulesDigest`/`CHANGE_IMPACT_VERSION`）；`src/types.ts`（Packet 全字段/评估/版本记录/packetChange counters PCA）；`src/history.ts`（packetChange 计数器）；`src/service/clarify.ts`（`req_scope_confirm` 冻结生成 packet、回答未接入阻断、CR 自报交叉升级、按域失效、scope-baseline 输出 packet/确认/分类）；`src/service/review.ts`（simple_review 批准冻结 packet、绑定最终 review hash、CR 分类）；`src/service/ga.ts`（CR open 不再无条件失效：有 packet 时等重新冻结分类；wording-format 恢复变更前阶段、semantic 按失效域恢复；legacy/无 packet 保守旧规则+告警）；`src/gates.ts`（currentReviewHash 对源评审含 semanticHash，下游评审按 `domainsAffectingReview` 的域 hash 绑定；v2 设计/评审阶段要求当前 packet；packet 语义绑定）；`src/service/common.ts`/`src/service/review-input.ts`（status/brief/材料展示 packet 版本、关键结论、最近变更分类）；`src/service/ga.ts`（GA 文档输出 packet 版本/历史/变更分类）；`src/issue-codes.ts`/`src/issue-messages.ts`（CLAR-060/061/064/065/066/067 等）。
- 测试：`test/clarification-packet.test.mjs`（确定性/复冻结不增版本、未处置回答阻断 ERR-CLAR-064/075、CR wording-format audit-only 下游保留、semantic 按域最小失效、自报 wording 自动升级 ERR-CLAR-066、NFR 域不失效 build、简易模式批准生成 packet、纯函数 classified/ambiguous/legacy、单一失效矩阵/域 hash）。
- 剩余/边界：未提供可选只读 `req_packet_diff` 工具（预检复用 `req_packet_diff` 设计接口未接线）；`contracts`/`designInput` 语义域已预留但 packet 语义模型当前为空数组（待 TODO 80 DesignGraph 落地后填充）；`affectedItemIds` 仅预留（无 TC/TDP 反查）；`ArtifactRecord.inputPacketVersion/inputSemanticHash` 在提交时记录，门禁对历史交付件的按域阻断依赖 CR 失效计划（尚未对非 CR 场景的旧交付件逐项提示 ERR-CLAR-061）；下游评审按域 hash 失效（非全量 semanticHash）；`packetHash` 排除冻结时间/版本等易变元数据以便复冻结同内容不产生新版本；证据设计版本（M1/TODO 83）未接入 packetVersion。
- 问题/目标：qa.md 不在 designer/developer/tester 输入清单；`confirmScope` 不检查答案已纳入澄清件；原始描述/问答/澄清件/可行性/state 五套事实可能不一致，答案可能只停留在 qa.md；简易模式同样问题。**2026-12-18 最新评审修订：增加语义变化分类**——不能因任何组成字段变化就让下游全部返工；须由插件按结构化 packet 语义模型字段级 diff 区分 `wording-format` 与 `semantic`（并细分域），`wording-format` 只产生新版本/审计、不触发下游全量返工，`semantic` 按域精细失效；歧义保守为 `semantic`，AI 不得自降级。
- 修复要求：
  - 每个问题记录 `disposition: incorporated | no-impact | superseded` 与对应 REQ/章节；已答结论编译进冻结澄清包，qa.md 仅作审计证据；若保留 Q&A 独立输入，则所有下游作者简报必须包含固定版本 qa.md 且冻结哈希覆盖它。
  - 版本化 `ClarificationPacket` 作为下游唯一事实源（至少含 K11 字段：packetVersion/clarificationHash/feasibilityHash/questionsRevision、原始需求与提出人、REQ（唯一 ID/描述/验收/优先级）、验收语义与来源确认、范围内/范围外及不做项依据、适用 NFR（允许零适用）与来源、技术栈/运行环境/确认问题与 confirmationId、可行性结论/前置条件/条件接受记录、问题处置及未决项、冻结人/冻结时间/被替代前一版 packetVersion）。
  - 下游注册表、设计、开发、测试只消费同一 packetVersion；任何组成字段变化产生新 packetVersion；**变化分类（2026-12-18 评审新增）**：`PacketChangeClass` 区分 `wording-format` 与 `semantic`（并细分 REQ/验收口径/范围/约束/NFR/技术栈/可行性/问题处置等域）；由插件基于结构化 packet 前后**语义模型字段级 diff** 计算（不能只信作者自报 wording、不只比 hash），输出 `changedPaths`/受影响条目/失效集合；歧义保守 `semantic`，AI 不得自降级；`wording-format` 只产生新 packet 版本/摘要/审计与文档导出更新，不使设计/代码评审/测试计划/测试代码/验证证据失效、不触发全量返工；`semantic` 按域精细失效（给出 `invalidationMatrix`，只使受影响下游失效；不确定局部影响则保守升级）；与 CR `impact: scope|wording` 交叉校验（自报 wording 实为 semantic 自动升级）、与 J4/OPT-08/第 91 项 ChangeClass/第 60 项/第 83 项 M1 共用分类与失效矩阵；legacy 文档（无结构化 packet/语义模型）保守沿用旧规则（任何变化失效）并给告警；原始需求/QA/评审记录仅作审计输入。
  - 简易模式生成同语义 packet（减少表现形式与评审步骤，不降一致性要求）。
  - 与 OPT-01 结构化交付件、第 50 项零适用、第 73/75/66 项字段衔接；packet 版本字段与第 83 项 Evidence 设计版本统一。
- 验收/测试要点：答案只写 qa.md 未接入澄清包禁止进入设计；no-impact/incorporated/superseded 处置校验；packet 生成确定性、hash/版本稳定；字段变化产生新 packet 版本；`wording-format`（纯措辞/格式）只更新版本/摘要/审计与文档导出，**不使设计/代码评审/测试计划/测试代码/验证证据失效、不触发全量返工**；`semantic` 按 `invalidationMatrix` 只使受影响域下游失效（如仅改 NFR 不影响技术栈/问题处置域）；自报 `wording` 但语义字段改变 → 自动升级为 `semantic`；语义 diff 歧义/新增未知路径 → 保守 `semantic`（AI 不得自降级）；与 CR `impact: scope|wording` 交叉校验自动升级；旧文档/legacy 无结构化 packet 语义模型 → 保守旧规则（任何变化失效）+ 告警；下游只读 packetVersion；简易模式同语义；legacy 兼容/迁移；补测试。
- 复用/联动：K2/K11 同项；OPT-01（19）、第 50 项、第 83 项 Evidence 设计版本、第 73/75/66 项、第 45 项 TDP 设计输入、第 44 项 `req_test_basis` 摘要、第 65 项 `ApplicabilityFacts`、第 91 项 ChangeClass、第 60 项 staleReview；不另建第二套问答事实源。
- 设计：docs/2026-12-18-role-flow-clarification-design.md（已同步修订：K11 增加语义变化分类）

### 75. scope 绑定 feasibilityHash/conditionsHash/questionsRevision（P0，K3，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2B-1 组）。实现位置：`src/scope-binding.ts`（computeFeasibilityHashes/conditionsHash/scopeFreezeBlockers）、`src/service/clarify.ts`（confirmScope 写入三绑定、conditional 变化重新接受、feasibility 重交失效）、`src/gates.ts`（clarification_review 进出实时重校验）；测试：`test/question-revision-invalidation.test.mjs`。
- 问题/目标：scope 只保存 clarificationHash；clarifier 在 clarification_review 可重交 feasibility，state.feasibility 仍是 confirmScope 旧值，reviewGate 不重读 verdict/不重确认 conditional 条件；not_feasible 不阻断，feasibility 变化不改变评审 hash。
- 修复要求：
  - scope 保存 `feasibilityHash + conditionsHash + questionsRevision`；每次进入/离开 `clarification_review`/`simple_review` 重新校验当前 verdict 与哈希。
  - `not_feasible` 阻断推进；`conditional` 变化必须重新取得条件接受（confirmationId 记录）；feasibility 变化进入评审失效哈希。
  - 旧 state 缺字段按 legacy/重新冻结补齐；与第 73 项 questionsRevision、第 74 项 packet 字段一致。
- 验收/测试要点：冻结后 feasibility 改 not_feasible 阻断；conditional 条件变化需重新接受；哈希/版本一致时通过；旧 state 兼容；补测试。
- 复用/联动：第 73/74/66 项、第 35 项精确接受、第 60 项评审失效、第 50 项条件/优先级确认。
- 设计：docs/2026-12-18-role-flow-clarification-design.md

### 76. 重复 REQ ID 拒绝与 registry.errors 合并（P0，K4，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2B-1 组）。实现位置：`src/validation.ts`（重复 REQ ID ERR-CLAR-076、mergeDesignRegistry 合并 designRegistry.errors）、`src/issue-codes.ts`/`src/issue-messages.ts`；测试：`test/duplicate-req-registry.test.mjs`。
- 问题/目标：`validateClarification` 的功能需求循环只在 `!requirements.includes(id)` 时加入，无 duplicate error；声明条数按唯一 ID 数比较可掩盖重复；`designRegistry.errors` 只放 data 未合并到自身 errors。
- 修复要求：
  - `collectBaselineRequirementRows` 阶段直接拒绝重复 ID（同一表、跨多张基线表均报 error），并列重复位置。
  - `validateClarification` 合并 `designRegistry.errors` 到自身 errors（不推迟到后续阶段）；声明条数不得以去重后的数量掩盖重复（重复即 error）。
  - 与第 8 项基线全量解析、第 35 项、第 78 项路径/字段校验协同；旧夹具如含重复须修夹具而非放行。
- 验收/测试要点：两张表出现相同 REQ-001 error；声明条数恰好等于去重数量仍 error；registry errors 在澄清校验即出现；无重复通过；补负例测试。
- 复用/联动：第 8 项基线解析、第 41 项 A5 清理、第 35 项、第 78 项设计注册表错误处理。
- 设计：docs/2026-12-18-role-flow-clarification-design.md

### 77. 澄清语义硬化（可行性/警告分层/模板减重）（P1，K6/K7/K10，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 2B-2 组）。实现位置：`src/validation.ts`（K6：v2 `checkClarificationAngles` 基于角度覆盖表 14 行/结论/不适用理由 error ERR-CLAR-074、`checkAngleNotDoTable` 逐角度不做项缺表/缺行/占位/过短 error、未知 ANG error，legacy 仍 warning；K7：`validateFeasibility(markdown,{v2})` 严格枚举行解析、否定句回退不误判 `不是不可行，而是有条件可行`、依据/风险正文实质校验 ERR-CLAR-072、conditional 条件完成标准 ERR-CLAR-073；K10：v2 取消失数量门槛（候选 8/范围外 5/NFR 8 行 6 类至少一适用），保留风险派生覆盖 `checkScopeBoundingRisk` ERR-CLAR-078，legacy 旧规则不变）；`src/clarification-quality.ts`（未决语义数/答案未接入数/冻结后变更数/后续结构 finding/澄清评审轮次与质量复查提示，接入 status/brief）；`src/constants.ts`/`spec/templates/clarification.md`（模板加入严格枚举、条件完成标准、确认问题/确认项、验收来源列、风险派生说明）；`spec/checklists.json`（CL-08/CL-11/CL-16/SM-06/SM-07/SM-14 文案同步）；`src/issue-codes.ts`/`issue-messages.ts`（CLAR-071..075/078）；测试：`test/clarification-hardening.test.mjs`。
- 剩余/边界：模板减重仅实施“v2 放宽数量门槛 + 风险派生覆盖 + 质量度量”，未删除既有章节/未重写为按风险动态章节（保留章节编号以兼容既有工具与测试）；NFR 完整 16 类适用性审查表/零适用（H3）尚未落地，v2 仅允许零适用并取消旧数量门槛；v2 技术栈/角度/验收来源在服务入口直接调用 `validateClarification(md)`（无 state）时仍按 legacy 兼容。
- 问题/目标：技术栈未确认、ANG-01～14 缺失/角度无结论、按角度不做项缺行/理由多为 warning，与 persona 不一致；可行性用 `/不可行/` 先匹配会把"不是不可行，而是有条件可行"判 not_feasible，依据/风险章节可为空；模板硬数量（候选 ≥8、范围外 ≥5、NFR ≥8 行/6 类且至少一个适用）诱导凑数。
- 修复要求：
  - 规则三层：语义必需项 error、格式建议 warning、旧需求迁移兼容（按 state 创建版本 legacy，不永久以"旧夹具"软检查）。
  - 新需求：缺技术栈、缺逐角度结论、缺逐角度不做项行/占位/无理由 → error；ANG 缺失/无结论按语义必需 error。
  - 可行性结论用严格枚举字段（feasible/conditional/not_feasible），不用自由文本子串（修复"不是不可行"误判）；依据须含现有实现/技术约束/资源与依赖证据；风险须有具体应对；条件须有可验证完成标准与确认记录（第 66 项 confirmationId）。
  - 模板减重（K10 原则/分阶段）：取消统一数量指标（候选 ≥8、范围外 ≥5、NFR 行数/类别数硬下限），改为风险派生——按主流程/异常/数据/集成/权限/兼容/部署等适用性展开，无关项一句理由；NFR 零适用沿用第 50 项；质量看未决语义数、答案未接入数（第 74 项 disposition）、冻结后变更数（第 73 项）、后续结构 finding 数。
  - 与第 50 项零适用、第 73/74/75 项、第 76 项、第 81 项结构化现状引用衔接；检查项/模板/简报/persona 同步（编号与 OPT-03 单一来源兼容）。
- 验收/测试要点：缺技术栈/角度结论/逐角度不做项的新需求不能靠 warning 通过；legacy 旧需求不变；"不是不可行"按枚举正确判 conditional；空依据/空风险/条件无完成标准阻断；无硬数量凑数也能通过（按风险派生）；质量指标/统计输出；补测试并更新既有夹具。
- 复用/联动：第 50 项 NFR 适用性、第 73/74 项问答/冻结、第 66 项确认链、第 76 项重复 ID、第 45 项可测性检查项、第 50 项 CL-18 等编号约定。
- 设计：docs/2026-12-18-role-flow-clarification-design.md

### 78. P2 字段级实施契约、错误模型与设计文件路径完整性（P1，L1/L4/L9，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2B-3A 组；新需求 workflowVersion=2 强制，legacy warning/旧行为）
- 实现位置：`src/design-schema.ts`（`isPlaceholderCell`/`hasObservableAnchor`/`checkModRow`/`checkIfRow`/`checkWbRow`/`checkDtcRow`：MOD/IF/WB/DTC 必填、占位/模板残留、可观察预期与反证条件）；`src/design-contracts.ts`（`parseIfErrorModel`/`checkIfErrorModels` 错误码作用域/冲突/负向 WB/DTC 映射 ERR-DES-024/025，`checkCompatSection` §12 兼容/迁移/配置/可观测性结构化表与 IF 兼容策略冲突 ERR-DES-026，`checkContractRows` 契约父子/三端 ERR-DES-020/021/023）；`src/design-paths.ts` 复用（`parsePathCell`/`validateDeclaredPath` 保留 rawPath，`Dockerfile`/`.nvmrc`/目录/无扩展名/点文件通过，`..`/绝对路径/URL/占位 ERR-DES-006/007，registry/reconcile 同一解析器）；`src/validation.ts`（validateP1/P2/simple 接入 schema/错误模型/兼容表/契约端点，legacy 降级 warning）；`src/constants.ts`/`spec/checklists.json`（模板列与检查项同步）；`src/issue-codes.ts`/`issue-messages.ts`/`docs/ISSUE-CODES.md`。
- 测试：`test/design-field-contracts.test.mjs`（正反例：MOD/IF/WB/DTC 空/占位、IF 错误模型/负向映射/冲突、§12 迁移/配置要求、Dockerfile/.nvmrc/目录/非法路径 rawPath、legacy warning）；既有 `test/file-list-shorthand.test.mjs`、`test/artifact-structured.test.mjs`、`test/lifecycle.test.mjs` 更新夹具。
- 问题/目标：MOD 只校验 ID/FP 引用，不校验路径/职责 → 空壳模块、registry.files 为空失对账；IF 只要求表存在有行不校验签名/入参/出参/错误码与引用类型；WB 不校验覆盖点/方法/预期、DTC 不校验前置/步骤/预期；`extractPathTokens` 只识别 1～8 位扩展名路径（Dockerfile/Makefile/.nvmrc/长扩展名/目录被忽略），`addFile` 对 `..`/绝对路径直接 return 不留 registry error；IF 错误模型/兼容迁移/配置设计无可执行内容。
- 修复要求：
  - 为 MOD/IF/WB/DTC 分别建立字段级 schema：必填、占位符、引用类型逐项校验；DTC 至少可观察预期+反证条件（不满足"每 TP 一个 DTC ID"即可）。
  - 路径完整性：文件清单支持显式目录、无扩展名文件与点文件，保留原始路径；`..`/绝对路径等非法路径产生明确 registry error（不得清洗成另一个路径或静默丢弃）；占位符与真实路径用结构化字段区分，不靠正则猜测；与第 5 项 reconciliation 联动。
  - IF 错误模型：正常返回、错误类型/条件、可重试性、调用方行为、兼容策略；错误码作用域/冲突、触发条件、对应负向用例；每个错误分支映射 WB/DTC/TC；仅涉及旧数据/旧接口时强制迁移/回滚/配置项默认值/生效边界；§12 兼容/迁移/配置/可观测性纳入校验（按适用性）。
  - 与第 80 项 DesignGraph/类型化边、第 84 项内容级对账、第 81 项代码引用协同。
- 验收/测试要点：MOD 空路径/职责、IF 空签名/入参/出参/错误码、WB/DTC 空步骤/预期 error；Dockerfile/.nvmrc/目录/`../x`/绝对路径进入交付清单给出明确结果不消失；错误模型缺失/错误分支无负向用例阻断；仅适用时要求迁移/配置；补测试。
- 复用/联动：第 5 项对账（`src/reconcile.ts`）、第 2 项 UI 路径提取、第 80/81/84 项、OPT-01 结构化交付件字段。
- 设计：docs/2026-12-18-design-implementation-consistency-design.md

### 79. P2 开放问题结构化接入门禁（P1，L2，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2B-3A 组；新需求强制，legacy warning）
- 实现位置：`src/design-structured.ts`（`parseOpenQuestions`/`checkOpenQuestions`：§13/§15 结构化表 `编号 | 问题 | 关联（Q-xxx/ESC-xxx） | 状态 | 处置/结论`，未解决/关联 Q 未答或处置非法/ESC 未 resolved 或 acceptedItems 未精确接受 `design-open:OQ-xxx`/`open:OQ-xxx` → ERR-DES-011，关联无效/缺理由/与约束表矛盾 → ERR-DES-012，结构非法/缺节/非「无」→ ERR-DES-010；仅扫描结构化节，普通正文「待定」不误伤）；`src/validation.ts`（P2/simple 接入，设计评审/门禁通过 validateArtifact 复核）；`src/constants.ts`（P2 §13 模板表、simple §15 模板）；`spec/checklists.json`（P2-08/P2-17/SM-15）。
- 测试：`test/design-open-questions.test.mjs`（无问题「无」、缺节、未解决、Q 未答、ESC 未 resolved/未接受 design-open、已解决通过、正文待定不误伤、与约束表矛盾、simple 同规则、legacy 仅 warning）；`test/lifecycle.test.mjs` 夹具更新。
- 问题/目标：P2 模板 §13「开放问题」未被 `validateP2` 读取，"重试策略待定"等不触发升级/阻断，成为 `checkConstraintInheritance` 旁路（待定项放约束表会被查，放开放问题没人管）。
- 修复要求：
  - 开放问题逐行结构化，必须关联 Q-xxx 或 ESC-xxx；未回答/未解决即阻断（与第 73/74 项问题处置一致）；若确实无开放问题才允许写"无"。
  - 普通措辞备注与真正未决设计分开，避免任何"待定"字样误伤；与约束继承待定项规则统一（不重复两套）。
  - 设计模板/检查项/评审材料同步；旧需求 legacy 兼容。
- 验收/测试要点：开放问题未解决阻断进入开发；关联已 resolved 且接受的 Q/ESC 通过；无开放问题写"无"通过；普通备注不误伤；legacy 不误报；补测试。
- 复用/联动：第 35 项待定约束精确接受、第 73/74 项问题模型、第 77 项、第 60 项评审失效。
- 设计：docs/2026-12-18-design-implementation-consistency-design.md

### 80. DesignGraph/状态图语义/DFX 结构化/WB 术语与派生追踪（P1，L3/L5/L7/L8/L10，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 2B-3A 组：L3/L5/L7/L8 与 L10 图构建/派生/差异/环已落地；删除节点影响展示尚未接入 `req_artifact`/CR 提交返回值，上游哈希过期门禁属 TODO 83，OPT-01 仍经既有渲染/深比较路径不另建事实源）
- 实现位置：`src/design-graph.ts`（`buildDesignGraph`/`designRegistryFromGraph`/`deriveTraceability`/`deriveTestCoverage`/`deriveFileReconciliation`/`diffDesignGraphs`/`detectParentCycles`/`EDGE` 边规则：类型/卡数/孤儿/环/契约端点/UI→FIELD/FRAME 或 `静态：理由`/ERRBRANCH 节点与负向边/WB 豁免 ERR-DES-060/上游哈希与 digest）；`src/design-registry.ts`（契约父引用+三端引用、UI 字段引用、行属性入 registry，保持返回形状）；`src/state-graph.ts`（`parseStateDeclarations`/`parseStateTable`/`analyzeStateGraph`/`checkP1P2StateConsistency`：初始/终态/异常事件、确定性、可达/终态、迟到事件自环/策略、P1→P2 一致、守卫/动作/处理理由 ERR-DES-030..035）；`src/design-structured.ts`（`checkP1Risks`/`checkP1Dfx`/`checkP2DetailedFlow`/`checkP2NfrImplementation` ERR-DES-040/041/042）；`src/design-contracts.ts`（`checkContractRows` 端点/父引用）；`src/validation.ts`（P1/P2/simple 接入图与状态图，P2 状态表所属模块/契约端点）；`roles.js`/`src/constants.ts`/`spec/checklists.json`/`README.md`/`docs/SPEC.md`（WB＝白盒测试用例文案统一、模板列、检查项 P1-15/P2-15/P2-17/SM-15/16）。
- 测试：`test/design-graph.test.mjs`（节点/边计数、类型/孤儿/端点/UI 引用/差异下游/环/派生/上游哈希/registry 适配）、`test/design-state-graph.test.mjs`（重复/冲突/守卫说明、缺失声明、不可达/死路/无终态、终态迁出/迟到事件/自环、守卫动作理由、P1→P2 不一致、legacy warning）；`test/ui-design-deliverables.test.mjs`、`test/lifecycle.test.mjs` 夹具更新。
- 问题/目标：契约项只查引用存在不查 kind（IF 的模块可写 FP-001），FIELD/FRAME/UI 的 `refs` 为空、父子关系与 UI→FIELD 引用未进注册表；状态表只核对 current/event 出现，nextState/守卫/处理/副作用可空或冲突，无可达/终态/确定迁移检查；DFX/可靠性/详细流程按关键词计数（标题本身即含词）；persona 称 WB 为工作包而模板/校验是白盒测试；追踪矩阵手工抄写、多表分散。
- 修复要求：
  - 类型化边：`IF→MOD`、`FIELD→IF`、`FRAME→IF/FRAME_GROUP`、`UI→FIELD/FRAME`、`WB→MOD`、`DTC→TP`；父引用必填、类型错误/孤儿/循环在 P2 报错；契约生产端/承载/消费端单元格不得为空。
  - 状态图语义：状态表解析为图，校验引用状态已声明、迁移确定（同 current+event 不得多结果）、关键路径可达终态、终态迟到事件无操作、异常/超时/重复事件有去处；无法判定的非确定迁移须显式声明（结构化字段，非自由文本）。
  - DFX/风险结构化：按适用性填"故障/风险 → 影响 → 设计措施 → 验证"，无该风险写不适用理由；详细流程要求主流程与至少一个异常/边界场景具备输入/步骤/结果/副作用；不按关键词数量判定；与第 52 项 NFR-ID 设计响应衔接。
  - WB 统一为白盒测试；工作包另设 `WP`（依赖、交付边界、验收，不复用 WB ID），修正 persona/模板/校验。
  - DesignGraph 分阶段落地（与 OPT-01 衔接）：P1 创建 REQ/FP/TP/状态与风险语义，P2 引用同一节点补 MOD/IF/状态实现/WB/DTC，不复制上游定义；节点/边定义 `requiredKinds/cardinality`（如 FP→REQ≥1、MOD→FP≥1、FIELD→IF 恰好 1 父接口）；上游 hash 作 P2 输入元数据；追踪矩阵/设计注册表/测试覆盖矩阵/文件对账从图派生；删除节点显示下游影响。
  - 旧交付件 legacy 兼容；模板/检查项/评审材料/简报同步。
- 验收/测试要点：IF→FP 错误类型、FIELD 挂错 IF、UI 引用不存在 FIELD、契约端点为空 error；重复/冲突迁移、不可达状态、终态被迟到事件覆盖阻断；DFX 只有关键词但无响应内容阻断、结构化适用性通过；WB 术语一致、WP 独立；DesignGraph 派生矩阵与旧解析一致；legacy 兼容；补测试。
- 复用/联动：OPT-01（19）结构化模型、第 52 项 NFR-ID、第 78 项字段 schema、第 45 项 TDP、第 84 项实现矩阵、第 87 项契约运行时绑定；`design-registry.ts` 扩展不另建注册表。
- 设计：docs/2026-12-18-design-implementation-consistency-design.md

### 81. 现状/复用分析结构化代码引用与存在性校验（P1，L6，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 2B-3A 组：结构化引用表/工具降级表、存在性/符号/关系校验与降级记录已落地；CodeRef 作为 DesignGraph provenance 属性与 dev-report 架构事实对照属 TODO 84 M2/M3 未接入）
- 实现位置：`src/code-refs.ts`（`parseCodeRefTables`/`verifyCodeRefs`/`checkCodeRefsForDesign`：existing 文件/符号存在 ERR-DES-044/045、new 不存在 ERR-DES-046、calls/imports/implements 目标与关系验证 ERR-DES-047、缺结构化引用/工具表 ERR-DES-043；工具表可用性/降级说明；无现有实现须理由；digest）；`src/symbol-resolve.ts`（`parserAvailability`/`resolveSymbol`/`listExports`/`resolveRelation`：项目可选 TypeScript AST → heuristic 文本扫描 → file 级三级并记录 level；插件不新增依赖）；`src/validation.ts`（P1/P2 接入；P2 存在现有改造须记录受影响既有测试）；`src/constants.ts`/`spec/checklists.json`（P1 §3/§4、P2 §4/§5 模板表与检查项 P1-14/P2-16）。
- 测试：`test/design-code-refs.test.mjs`（existing 文件+符号通过并记录 heuristic 降级、缺文件/符号、new 已存在、关系未验证、只写 grep/read 不通过、工具不可用+降级记录通过、无现有实现理由、受影响既有测试、legacy 仅 warning/非法引用 error）。
- 问题/目标：P1/P2 只要文本出现 codegraph/ast_search/grep/read 与"调用方/影响面/兼容"关键词即通过，不验证引用的文件/符号/入口存在，也无工具调用证据；设计变更不记录受影响既有测试。
- 修复要求：
  - 现状/复用引用改为结构化 `{path, symbol, kind: existing|new, note}`；由可读代码仓做存在性校验（existing 必须存在，new 必须标明新建）。
  - 能用 AST 时校验符号与调用关系；不能用 AST 时至少校验文件/入口存在并保留人工评审引用；工具不可用/降级须记录（不能把工具名本身当证据）。
  - 关键 MOD/IF 必须引用真实文件/符号或"新建"标记（与第 78 项字段衔接）；设计变更记录受影响既有测试。
  - 与第 1 项设计条目注册表、第 84 项自动事实摘要、第 80 项 DesignGraph 集成。
- 验收/测试要点：引用不存在文件/符号阻断；只写 `grep` 不再通过；existing 存在+符号可校验通过；new 标记合法；降级记录可见；设计变更记录受影响测试；legacy 兼容；补测试。
- 复用/联动：J11 designer 建议、第 78 项 MOD/IF 字段、第 84 项自动事实、第 80 项 DesignGraph、第 27 项/OPT-03 代码仓读取能力。
- 设计：docs/2026-12-18-design-implementation-consistency-design.md

### 82. 保留双评审并按风险调整设计深度（P2，L11，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2B-3A 组）
- 实现位置：`src/design-graph.ts`（MOD `白盒测试策略=无独立 WB：<理由>` 低风险判定：无 IF 错误分支/非契约端点/无状态迁移/入口非路由命令，理由 ≥8 字，否则 ERR-DES-060；未覆盖无豁免 ERR-DES-021）；`src/design-schema.ts`（反证条件/预期可观察）；`src/constants.ts`（模板 §2/§9/§10 列与 P1/P2 评审关注点分离简报、检查项 P1-14/15、P2-14..17、SM-15/16）；`spec/checklists.json`（P1/P2/SM 分工与文案，保持 P1/P2 双评审角色结构 `STAGE_META` 不变）；`roles.js`（designer/reviewer persona：WB＝白盒测试不是工作包、P1 行为完整性 vs P2 可实现性分工）。
- 测试：`test/design-review-depth.test.mjs`（纯转发低风险无 WB+理由通过、理由过短/无政策阻断、契约端点/IF 错误分支/路由命令高风险不可豁免、FP/TP 覆盖仍强制、WB 术语、双评审结构与 P1/P2 清单分工）；`test/spec-single-source.test.mjs`/`test/lifecycle.test.mjs`/`test/tech-stack-clarification.test.mjs` 同步清单范围 SM-01..SM-16。
- 问题/目标："每个 MOD 必须有 WB、每个 TP 必须有 DTC"易让简单 getter/纯转发模块凑数用例；P1/P2 评审可能重复检查同一批关键词；全 NA 与形式批准会削弱 DesignGraph 效果。
- 修复要求：
  - 保留 P1/P2 双评审（澄清人保真 + 独立结构/实现评审），不放宽角色边界。
  - FP/TP/契约必须覆盖；纯转发/声明式模块允许写"无独立 WB：原因"（结构化登记，经评审接受）；测试强度集中于状态机、权限、数据、共享契约。
  - P1 评审关注行为完整性、边界与未知项；P2 关注真实模块/接口/状态可实现性与副作用；检查清单按阶段分工，避免重复关键词检查。
  - 前置依赖：第 65 项（NA/证据）、第 69 项（材料版本）先落地。
- 验收/测试要点：纯转发模块无 WB 有原因通过、无原因阻断；FP/TP/契约缺覆盖仍阻断；P1/P2 清单分工不重复；双评审流程保持；补测试/模板。
- 复用/联动：第 65/69 项、第 80 项 WB/DesignGraph、第 45 项 TDP、第 44～49 项评审材料。
- 设计：docs/2026-12-18-design-implementation-consistency-design.md

### 83. Evidence 设计版本与实现输入冻结/CR 失效（P0，M1/M7，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 3A 组；旧 state/无设计交付件回退 legacy 指纹规则）。实现位置：`src/design-revisions.ts`（DesignRevision/ImplementationInput/evidenceBindingBlockers/buildEvidenceReuseRecords/implementationInputBlockers）、`src/service/clarify.ts`（设计件提交记录 DR）、`src/service/dev.ts`（req_dev_start 写 II、CR 重开复用基线、证据绑定字段）、`src/service/ga.ts`（changeAction open 关闭 II/清 developmentStartedAt、close 接收 evidenceReuse 并生成 REUSE 记录）、`src/gates.ts`/`src/service/ga.ts`（实现输入与绑定门禁）、`index.js`（req_change evidenceReuse schema）、`src/types.ts`；测试：`test/design-revision-binding.test.mjs`。剩余：证据复用需主控在 CR close 显式传入（无自动影响分析建议）；CR 打开后的旧证据由绑定检查自动失效但不物理删除（审计可见）；尚未把设计版本/II 显示在 dev-report/评审材料段落（字段已可读取，展示可后续补充）。
- 问题/目标：Evidence 只有代码 fingerprint，无 designHash/packetVersion/testPlanHash；CR 的 `invalidateDownstream` 不清理 evidence/developmentStartedAt，只改设计不改代码时旧证据仍等于当前代码指纹即可复用；`startDevelopment` 不记录设计版本，热修/异常旧 state 无统一设计快照。
- 修复要求：
  - `Evidence` 增加 `designRevision`（或 packetVersion）与必要 `testPlanHash`；设计语义变化使相关证据失效；若影响分析认定旧证据仍覆盖新设计，须显式登记复用依据与覆盖条目（结构化），不能默认"代码没变所以仍有效"。
  - 进入 development 时写 `implementationInput { packetVersion, designHash, baseCommit, branch }`；后续 diff、dev-report、评审材料与证据都带同一版本；CR 时生成新的实现轮次（不只在 developmentStartedAt 之外改文档状态）。
  - 与第 74 项 ClarificationPacket、第 59 项证据矩阵（Evidence schema v2）、第 60 项 staleReview、第 27 项/OPT-09 缓存键、第 26 项/OPT-08 批次衔接。
- 验收/测试要点：CR 只改验收不改代码时旧 functional 证据不得直接放行；显式复用依据+覆盖条目经接受后可用；implementationInput 写入并校验一致；设计版本变化失效；旧证据 legacy 兼容；补测试。
- 复用/联动：第 59/60 项、第 74 项、第 27 项/OPT-09、第 26 项/OPT-08、第 86 项 before/after 指纹；不另建证据模型。
- 设计：docs/2026-12-18-design-implementation-consistency-design.md

### 84. 实现内容级对账、自动事实报告与实现矩阵（P1，M2/M3/M8，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 3B 波）。实现位置：`src/implementation-reconcile.ts`（`reconcileDesignContent`/`contentReconciliationBlockers`：MOD 文件/入口导出（listExports/resolveSymbol AST/启发式，不支持语言降级 file 并只标 unverified 不误报 missing）、IF 签名符号与参数数量/错误码分支、ERRBRANCH、UI 选择器、FIELD/FRAME 字段、STATE/TRANSITION；静态命中一律 unverified、缺失/部分 `ERR-IMPL-002/003`）、`src/dev-facts.ts`（`computeDevFacts` 由 git diff/state.evidence/指纹/矩阵生成；`compileDevReport` 写/替换 `REQ-AUTO dev-facts` 自动区；`validateDevReportFacts` 校验自动区一致 `ERR-IMPL-013`、EV 必须存在 `ERR-IMPL-012`、实际产品源码改动必须在作者映射中被说明 `ERR-IMPL-010`、产品源码不得入排除清单 `ERR-IMPL-011`、声明指纹/HEAD 一致 `ERR-IMPL-014`）、`src/implementation-matrix.ts`（`buildImplementationMatrix`/`implementationMatrixBlockers`/`renderImplementationMatrix`：设计条目×必须内容×实际文件/符号×diff 证据×TC/运行证据×状态；支持 no-code-change（须理由且 diff 不触及声明文件）与偏差 pending/approved；testing/GA 下 missing/partial/pending-runtime/deviation-pending 阻断 `ERR-IMPL-021/042/043`）、`src/gates.ts`（`implementationMatrixMode==="enforced"` 时接入内容对账+矩阵+dev-report 自动事实校验）；测试：`test/implementation-matrix.test.mjs`。剩余：默认仅 `state.implementationMatrixMode==="enforced"` 开启（未对所有新需求默认强制，避免破坏既有 654 基线夹具）；dev-report 的 compile 自动替换未接入 `req_artifact`/`validateArtifact` 提交流程（`validateDevReport` 本身未改）；`req_review_submit(implementationDeviations)` 批准接口与 `state.designDeviations` 写入/批准流程未实现；矩阵摘要未接入 `review-input.ts` 代码评审材料/testing 复核；NFR 行仅占位 pending-runtime。
- 问题/目标：`reconcile.ts` 只检查文件存在/非空，无 MOD 导出符号、IF 签名/字段、UI 元素、状态迁移/错误分支内容断言；`validateDevReport` 只看章节存在与至少一个 EV 编号，不读变更文件清单/不比 changedFiles，EV-999/伪造指纹可过；架构与复用/AGENTS 全靠自述；缺设计条目×实际改动×测试证据的实现矩阵。
- 修复要求：
  - M2 内容级对账：MOD 增加可选机器可读 `entry/export`，IF 用第 78 项完整签名与错误模型；对账检查 MOD 导出/IF 声明/UI 元素/状态迁移/错误分支实际存在，能 AST 时查符号，不能 AST 时要求真实入口/运行时证据（不得用 grep 字符串代替行为证明）。
  - M3 自动事实：dev-report「变更文件」由 git diff 自动生成，证据表由 `state.evidence` 自动渲染，禁止手填不存在 EV；校验"实际改动 ⊆ 报告说明 + 排除清单"，并检查每份证据 `kind/exit/fingerprint`；架构与复用、AGENTS.md 由 import/diff/配置生成事实摘要，作者补权衡（承接第 72 项 AGENTS 保留人工修改）。
  - M8 实现矩阵：由 DesignGraph/diff/证据自动生成 `设计条目 | 必须实现内容 | 实际文件/符号/入口 | diff 证据 | TC/运行证据 | 状态`（MOD 路径+符号、IF 签名+错误分支、UI selector/状态/操作、FIELD 生产→帧→消费+CONTRACT_OK）；作为 dev-report 主体、代码评审导航与 testing 复核来源；允许 `no-code-change + 原因`，偏离走 CR 或结构化偏差批准并记录替代关系，不以文件存在性豁免。
  - 与 OPT-01/OPT-03 结构化/单一来源、第 78/80/81/87 项、第 17 项报告自动渲染协同。
- 验收/测试要点：设计声明文件存在但缺选择器/导出/错误分支阻断；dev-report 漏报实际改动/填不存在 EV/伪造指纹报错、自动生成一致通过；实现矩阵字段完整且可由 diff/证据复算；偏离无 CR 阻断；补测试并更新既有 dev-report 夹具。
- 复用/联动：OPT-01（19）/OPT-03（21）、第 78/80/81/87 项、第 17 项报告自动渲染、第 80 项 DesignGraph、第 72 项 AGENTS、第 5 项对账。
- 设计：docs/2026-12-18-design-implementation-consistency-design.md

### 85. UI smoke 资源重算与逐 UI 元素协议（P1，M4，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 3B 波）。实现位置：`src/smoke-html.ts`（`extractSmokeHtml` 解析 `SMOKE_PAGE_HTML_BEGIN/END` 与 sha256（`ERR-SMOKE-040/041`）、`recomputeHtmlAssets` 确定性重算 script/link/img/source/video/audio/iframe/srcset/内联 style url()/@import、`recomputeHtmlAssets` 与 `SMOKE_ASSET_OK` 比对/`SMOKE_ASSETS_OK count` 按重算数校验（`ERR-SMOKE-049`）、`parseUiAssertionLine` 解析 `SMOKE_UI_OK`/`SMOKE_UI_NEG`（`ERR-SMOKE-042/043`）、`analyzeUiAssertions` 与设计映射比对：每个 UI-NNN/选择器候选/状态/关键操作/反例（`ERR-SMOKE-044..048`））、`src/smoke.ts`（`analyzeSmokeLog` 合并 HTML/UI 校验与 `SMOKE_BROWSER_OK interaction` 必须对应一条通过 UI 断言（`ERR-SMOKE-050`）；`analyzeSmokeLogForDesign` 支持 enforced 下强制捕获 HTML 与逐 UI 断言；`smokeEvidenceIssues` 用设计 UI 映射执行并在日志含 M4 标记或 `state.smokeUiMode==="enforced"` 时启用强制）、`src/service/dev.ts`（smoke 证据写入 `Evidence.smoke` 摘要）、`src/types.ts`（`smokeUiMode`）；测试：`test/wave3b-smoke-integrity.test.mjs`。剩余：`spec/protocols/smoke.log.json` 未补充 M4 标记文法/示例（未重生成协议文档）；模板/检查项（P2-17/P2-19/CR-15/TS-18/TS-26）未新增；新 UI 需求默认强制 `smokeUiMode` 未启用（由标记或状态显式启用，保持旧夹具兼容）；`SMOKE_PAGE_HTML file=` 文件模式未实现。
- 问题/目标：当前 smoke 只要求 GET 页面、若干资源明细、自报 count 与固定视口任意 interaction；漏掉页面某引用资源只要自报数一致就通过；无 UI-NNN/选择器/可见性/状态/关键操作逐项断言。
- 修复要求：
  - 证据包含 `pageUrl/htmlHash/assets[]/viewport/interactions[]`；插件根据捕获 HTML 重新计算应请求资源并逐项核对（不只接受脚本自报数量），沿用 `SMOKE_HTTP_OK`/`SMOKE_ASSET_OK`/`SMOKE_ASSETS_OK`/`SMOKE_BROWSER_OK` 与第 38 项 `count=0`。
  - 逐 UI 元素协议：`SMOKE_UI_OK id=UI-001 selector=#result visible=true action=click state=result` 等，与设计元素映射表比对；缺少 UI-001 或只点无关按钮失败；关键 UI 状态须有反例。
  - 无浏览器时仍按既有 `smoke:browser` 真人接受，但 HTML 重算与 UI 元素协议可先执行。
  - 与第 3 项 UI 交付、第 2 项映射表、第 25 项/OPT-07 smoke 脚手架、第 44～49 项设计输入协同。
- 验收/测试要点：smoke 少请求一个 HTML 引用资源失败；缺 UI-001/选择器不匹配/不可见/状态不符失败；只点无关按钮失败；逐元素协议齐全通过；HTML 重算与自报一致/不一致判定；无浏览器接受仍须；补测试。
- 复用/联动：第 3 项 smoke 协议、第 2 项 UI 映射、第 38 项 `count=0`、第 25 项/OPT-07 脚手架、第 44～49 项、第 84 项实现矩阵（UI 行）。
- 设计：docs/2026-12-18-design-implementation-consistency-design.md

### 86. 验证命令 before/after 指纹与源码变化检测（P1，M5，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 3B 波）。实现位置：`src/evidence-integrity.ts`（`captureRunState`（fingerprint/HEAD/分支/工作区 changed）、`classifyWorkspaceMutation`/`isSnapshotFile`（snapshot 模式 `*.snap`/`__snapshots__/`/`snapshots/`/`fixtures/**/expected*`；source=behavior/test；generated=artifact；`sourceChanged/snapshotChanged/generatedChanged`/head/branch）、`buildCommandIntegrity`、`evidenceRunIntegrityBlocker`（`ERR-EVID-050` 源码/快照变化、`ERR-EVID-051` HEAD/分支变化，legacy 无字段兼容）、`unstableEvidenceBlockers`）、`src/service/dev.ts`（`executeCommandPlans` 每条命令前/后捕获并写入日志头与 `Evidence.{beforeFingerprint,afterFingerprint,beforeHead,afterHead,beforeDirty,afterDirty,stable,workspaceMutation}`）、`src/gates.ts`（`unstableEvidenceBlockers` 阻断）；测试：`test/wave3b-smoke-integrity.test.mjs`。剩余：`verify` 阶段仍沿用现有两阶段快照校验：命令期间源码变化时按既有 `ERR-EVID-005` 丢弃证据（未改为写入 `stable=false` 证据并提示复核）；未提供 `snapshotPaths` 操作者配置；未接入缺陷回归/全局验证预检的独立完整性复核。
- 问题/目标：`runConfiguredCommands` 在命令结束后才计算 fingerprint，无 beforeFingerprint；代码生成器/测试脚本/构建修改产品源码时证据记录"修改后指纹"，测试实际在修改前代码上运行。
- 修复要求：
  - 每条命令记录 before/after fingerprint、开始/结束 HEAD 与工作区状态；命令执行期间产品源码变化时该证据判为需复核或重新执行（不能直接视为当前有效）。
  - 快照更新与正常生成输出分类（结构化配置/规则），不能一律忽略；与第 12 项缺陷验证、第 22 项/OPT-04 CI、第 59 项证据矩阵、第 64 项 Evidence schema v2 衔接。
  - 证据记录字段/日志/展示同步，旧证据兼容。
- 验收/测试要点：命令执行中改产品源码 → before/after 不一致阻断/标记需复核；只改生成输出/快照按分类处理；未改源码正常通过；旧证据兼容；补测试。
- 复用/联动：第 12 项、第 22 项/OPT-04、第 59/64 项 Evidence v2、第 83 项实现输入冻结。
- 设计：docs/2026-12-18-design-implementation-consistency-design.md

### 87. 契约生产—传输—消费运行时结果绑定（P1，M6，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 3B 波）。实现位置：`src/contract-runtime.ts`（`parseContractResults` 解析 `REQ_CONTRACT_RESULT {json}` 行（schemaVersion/字段/三端 verified 校验，畸形→`ERR-IMPL-030`）、`parseContractResultLines`、`buildStateDesignGraph`、`validateContractResult`（contractId 必须是 DesignGraph IF/FIELD/FRAME/UI/ERRBRANCH 节点；tcIds 非空且在测试计划/冻结 TC 中；producer/carrier/consumer verified=true 且文件/符号存在；carrierKind 枚举/FIELD·FRAME·UI 需 field/selector + carrier-missing & consumer-not-read 负例；IF 每个 ERRBRANCH 需负例结果；自报 codeFingerprint/designRevision 与当前一致→`ERR-IMPL-033`）、`contractRuntimeBlockers`（testing/ga_analysis 逐契约检查当前指纹通过结果，缺失→`ERR-IMPL-031`）、`src/service/dev.ts`（命令输出解析写入 `Evidence.contractResults`）、`src/gates.ts`（testing/ga_analysis 接入）；strict 模式由 `state.contractRuntimeMode==="enforced"` 或已有 contractResults 触发（legacy 默认不阻断）；测试：`test/wave3b-smoke-integrity.test.mjs`。剩余：契约结果文件协议（evidence 目录 JSON 文件读取函数已提供未接生成流程）、模板/检查项/协议 JSON 未更新、与 58/61/25/44–49 的 TDP 契约行协同未接线、未默认对新需求强制以避免基线夹具失败。
- 问题/目标：契约"生产—传输—消费"仍是设计声明 + 测试计划 Markdown 行，缺少结构化执行结果证明字段真正由生产端产生、出现在传输帧并被消费端读取；L3 父子类型是前置。
- 修复要求：
  - 每个契约项执行后输出标准结果：`contractId + producerEvidence + carrierEvidence + consumerEvidence + TC + codeFingerprint`（`CONTRACT_OK`），由适配器解析并映射到 TC（复用 OPT-07 适配器与第 47 项 TC 身份）。
  - 门禁逐 contractId 检查三端运行时证据，而非只检查 Markdown 行存在；字段有生产端无帧字段、帧存在但消费端未读取均失败。
  - 依赖第 80 项 L3 类型化父子关系（FIELD/FRAME/UI 挂到正确 IF/MOD）；与第 4 项契约接线矩阵、第 58 项 TC↔EV 校验、第 84 项实现矩阵、第 85 项 UI 协议协同。
- 验收/测试要点：三端运行时结果齐全通过；缺生产/帧/消费任一端失败；字段与帧不匹配、消费端未读取失败；仅 Markdown 行存在不放行；legacy 旧矩阵兼容策略；补测试。
- 复用/联动：OPT-07（25）/第 47/58 项证据与 TC 身份、第 4 项契约矩阵、第 80 项类型化边、第 84 项实现矩阵、第 85 项 UI。
- 设计：docs/2026-12-18-design-implementation-consistency-design.md

### 归类/合并说明

- **J8 → 第 33 项**：分支/工作区检查并入第 33 项（补充 `req_verify` 分支校验与 testing/ga_analysis/GA 的 `currentBranch===state.branch`、工作区干净、HEAD 与证据指纹一致），不另设条目。
- **J12 → 保持**：角色隔离/双评审/材料分页与 hash/意见绑定版本方向保持不变，设计文档说明不改。
- **J13 / K12 / L12 / M9 / M10 → 实施顺序与测试清单**：写入设计文档路线图与本表备注，不单独设条目（K12/L12/M10 的正反例并入对应条目验收测试）。
- **J11 → 分流**：reviewers→第 65 项；designer 现状引用→第 81 项；clarifier→第 77 项；code-reviewer→第 33/65/69 项；improvement-analyst→第 68/69 项；lead/developer/tester→第 72 项。
- **同项合并**：K2/K11→第 74 项；K5/K8/J2/J3→第 66 项；K9/J10→第 71 项；L3/L5/L7/L8/L10→第 80 项；L1/L4/L9→第 78 项；M1/M7→第 83 项；M2/M3/M8→第 84 项。
- **H9/I10**：已写入设计文档路线图并在 §N 记录，不重复列条目。
- **复用与联动**：第 65 项与 A5.1/评审材料/第 35/41 项；第 66 项与 J2/J3/K5/K8/K11/P1/H 项；第 67 项与第 60 项/staleReview；第 70 项与第 31/23 项/OPT-05；第 71 项与 J10/K9/第 66 项；第 74 项与 OPT-01/第 50/73/83 项；第 78/80 项与 OPT-01/OPT-03/M2/M3（第 84 项）；第 83 项与 M1/M7/Evidence v2/第 59 项/OPT-08；第 84 项与 OPT-01/M2/M3/M8；第 85 项与第 3/38 项/smoke/第 44～49 项；第 86 项与第 12/22 项/Evidence v2；第 87 项与 OPT-07/第 58 项/第 80 项。

## 机器校验协议可见性与格式返工优化（2026-12-18 新增，已设计待实施）

> 来源：用户改进项「机器校验协议对作者不可见，导致格式类返工并反复触发全量重验」（2026-12-18）。设计：`docs/2026-12-18-author-visible-protocol-design.md`。与 OPT-01/02/03/07/09、第 21/22/27/41 项、第 78 项（L4/L6）、第 80/84/85/86 项（M3/M4/M5）、第 51/58/59/61 项（H1/I1/I3/I6）、第 65/69 项（J1/J6）及第 33 项（E2/N2/J8）协同，不重复造解析器/证据模型/单一来源生成机制。

### 88. 机器校验协议作者视图单一来源（P0，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2A-2 组）
- 实现位置：`spec/protocols/*.json`（核心 4 协议 + 4 引用登记）、`scripts/protocol-compile.mjs`、`scripts/gen-protocols.mjs`（`--check` 进 `npm run check`/CI）、`src/generated/protocols.ts`、`docs/PROTOCOLS.md`、`src/protocol-registry.ts`（`protocolRules`/`renderProtocolQuickRef/Appendix`/`ROLE_PROTOCOLS`/`protocolStateNotices`/`protocolDigest`）、`index.js` `req_protocol`、`src/service/preflight.ts#protocolView`、`src/service/common.ts`（简报附录/版本提示）、`src/service/create.ts`（新需求记录 `state.protocolVersions`）、`roles.js`（协议与预检提示）、`src/smoke.ts`/`src/section-matcher.ts`/`src/design-paths.ts`/`src/command-grammar.ts`/`src/command-resolve.ts`（校验规则常量读 `grammar.rules`）、README/SPEC/spec/README
- 测试：`test/protocols-registry.test.mjs`（valid/invalid 双向 drift：smoke/章节/文件清单/命令；协议源/生成物/文档 `--check` 漂移；规则表单一来源；`req_protocol`/简报附录逐字示例/缺失协议 fail-closed；新需求 protocolVersions；`@` 提示；README/SPEC 引用）
- 问题/目标：校验规则只存在于解析器/校验器实现（`src/smoke.ts:40-145` 的字段/大小写/计数规则；`util.ts:117-152` 的二级标题首匹配；`ui-design.ts:200-213`/`design-registry.ts:139-150` 的路径正则与静默跳过），简报/模板只给标记名与部分字段（`constants.ts:805/1718/1722/1729/1744`、`roles.js:26/248/291/323`、`common.ts:426-429/445/477`、`index.js` req_config 描述），与解析器口径不一致（如是否说明 `status=200`/`mime`/`bytes>0`/`count=等于明细行数`/大小写/引号/输出段）。目标是每种机器校验协议有作者可读、可直接复制的单一来源协议，并与校验器同源。
- 修复要求：
  - 新增协议注册表（推荐 `spec/protocols/*.json` 为手写源，`scripts/gen-protocols.mjs` 生成 `src/generated/protocols.ts` 与 `docs/PROTOCOLS.md`；与 OPT-03 单一来源生成对齐，OPT-03 落地后并入 `gen-spec`，不并存两套生成器）。
  - 协议对象含 `id`/`version`/`appliesTo`/`grammar`（行文法、必填字段、枚举/范围、字段顺序/可乱序性、大小写/引号、行数/计数、允许变体）/`examples`（逐字 valid+invalid 及原因/期望码）/`errorCodes`/`sourceValidator`；校验器规则常量必须从同一 `grammar.rules` 读取，禁止散落硬编码。
  - 首批协议：`smoke.log`（每行完整必填字段、200、`mime` 非空、`bytes>0`、`count` 与明细一致、输出段仅 stdout/stderr、标记大小写、浏览器视口/交互；与第 85 项 M4 扩展合并为同一协议 id）、`artifact.sections`（规范标题/别名/编号/层级/歧义规则）、`design.filelist`（完整路径/简写/目录列/无扩展名/点文件/占位符/非法路径；与第 78 项 L4 路径模型统一）、`verify.commands`（槽位/包装器/路径/引号/禁止操作符）；`structured.block`/`nfr.result`/`tc.evidence-map`/`contract.result` 只登记并引用 OPT-01/H5/I6/第 87 项，不重复定义。
  - 作者视图：角色简报与交付件模板追加协议速查与逐字样例（渲染生成，不手抄）；新增只读工具 `req_protocol`（按 id 查完整文法/示例/错误码/校验器位置；省略 id 列目录）；模板/简报引用协议 id@版本；缺失/过期协议显式提示（fail-closed，不静默省略）；需求创建记录 `protocolVersions`。
  - drift 测试：每个 valid 示例被真实解析器接受、每个 invalid 示例被拒绝并命中声明 code/rule；协议源/生成物/文档/简报快照一致，`gen:protocols --check` 进 `npm run check`/CI。
- 验收/测试要点：smoke 全部字段/计数/大小写/引号/输出段规则在简报与 `req_protocol` 可见且与解析器无差异；valid 示例整段可复制并通过门禁，invalid 示例逐条按声明错误码被拒；改协议 JSON 后未重生成则 `--check` 失败，重新生成后简报/模板/文档/校验器一起变化；所有作者角色简报含对应协议速查；缺失协议时简报/doctor 报错；补测试。
- 复用/联动：OPT-02 错误码/文案、OPT-03 单一来源生成、OPT-07 smoke 脚手架（其输出作为 valid 示例来源之一）、OPT-09 规则摘要；`src/smoke.ts`、`src/validation.ts`、`src/ui-design.ts`、`src/design-registry.ts`、`src/config-check.ts`、`src/constants.ts`、`roles.js`、`index.js`；不另造解析器/生成框架。
- 设计：docs/2026-12-18-author-visible-protocol-design.md

### 89. 文法级预检与全量失败反馈（P0/P1，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2A-2 组；`req_artifact(dryRun=true)`/真实提交、`req_preflight`、CLI 共用同一预检与 `rulesDigest`）
- 实现位置：`src/protocol-preflight.ts`（`preflight`/`preflightArtifact`/`formatPreflightReport`/`preflightRulesDigest`、`PreflightIssue`、去重/稳定排序/`fixExample` 默认推断）、`src/service/preflight.ts`（`preflightAction`）、`src/service/clarify.ts`（dryRun 失败返回报告不抛、真实提交抛同一报告）、`index.js` `req_preflight`、`scripts/protocol-check.mjs`（`--kind/--content/--smoke-log/--file-list/--dir/--commands/--requirement-id/--format json|text`，退出码 0/1/2）、`src/smoke.ts`（字段级 issue/`rule`/`location=smoke.log:L<n>`/`expected`/`fixExample`，保留旧 `errors`）、`src/config-check.ts`（全问题累加委托解析器）、`src/design-registry.ts`/`src/reconcile.ts`（非法/占位路径入 `issues`/`invalidFiles`，清单非空 0 合法文件 `ERR-IMPL-001`）、`src/service/create.ts`（先校验/探针后写 state）、`src/service/dev.ts`（合并缺失槽位与全部命令问题）、`src/issue-codes.ts`/`src/issue-messages.ts`（新增 `ERR-PROTO-*`/`ERR-DES-*`/`ERR-IMPL-001`/`ERR-EXEC-*` 并生成 `docs/ISSUE-CODES.md`）
- 测试：`test/protocol-preflight.test.mjs`（smoke 多行多字段一次全报+样例；文件清单多非法/歧义 rawPath+样例；命令多问题一次报；缺章全列；dryRun/提交/req_preflight/CLI 同一错误集与 rulesDigest；无副作用/不写 state；req_config 失败不落盘；req_dev_start 合并报错）
- 问题/目标：`req_artifact(dryRun=true)`（`src/service/clarify.ts:309-338`）在 `validateArtifact` 有错时直接 `throw formatValidation`，dryRun 只在无错时可达，无法给出失败明细；错误无 code/location/expected/received/修正样例；`config-check.validateVerificationCommand`（`:95-141`）、`validation.requireTable`（`:185-211`）、`design-registry`（`:309-383/433-461`）、`smoke.analyzeSmokeLog`、`reconcile`（files 为空）等存在提前返回/只报首类/静默跳过。目标是一次性列出全部独立文法/结构问题并附期望样例，预检与真实提交/门禁同一实现。
- 修复要求：
  - 新增统一预检 `preflight`（`src/protocol-preflight.ts`）：接受 artifact kind+content、smoke 日志、文件清单单元格、命令配置、协议 id 等；一次收集全部独立问题（缺章/层级编号/字段缺失值非法顺序/表格列缺失/路径不可解析或非法/命令不可解析等），每条含 `code/severity/protocol/protocolVersion/rule/location/expected/received/fixExample`；依赖失败用 `suppressedBy` 标注、去重、稳定排序。
  - 预检入口：新增工具 `req_preflight`（只读，不写盘/不改 state/不发事件/不执行命令）；改造 `req_artifact(dryRun=true)` 失败时返回完整预检报告而非抛首个错误（成功前缀保持兼容），真实提交复用同一预检并拒绝绕过；`req_config` 先校验后写 state；`req_dev_start` 合并槽位缺失与全部命令问题一次报出。
  - 外部可调用：新增 `scripts/protocol-check.mjs`（import `lib/` 同实现，支持 `--kind/--content`、`--smoke-log`、`--file-list`、`--commands`、`--format json|text`，退出码 0/1/2），测试断言与 `req_preflight`/dryRun/真实提交的 error 集合与 `rulesDigest` 一致。
  - 累错改造：`config-check.ts` 全问题累加（解析依赖失败才抑制后续）；`validation.ts` 的 `requireTable`/`findSection` 调用点返回根因+抑制信息；`design-registry` 抽取器统一收集缺失章节/表错误、`addFile` 非法路径入 `registry.errors`/`invalidFiles`（不静默 return）；`smoke.analyzeSmokeLog` 字段级 issues（保留旧 `errors` 兼容）；`reconcile` 清单非空但 0 合法文件报错；`checkBuildToolchainSection` 逐要素累加；所有新文案以 `[ERR-...]` 开头且保留旧中文文案兼容（OPT-02 `ValidationIssue`/`pushIssue`/`formatValidation`）。
- 验收/测试要点：缺 2 章+缺列+多行字段非法+非法路径一次全部返回且带样例；每条 `fixExample` 可被解析器接受；dryRun/submit/`req_preflight`/CLI 对同一错误交付件 error 集合与 `rulesDigest` 相同；预检与 dryRun 无任何 state/文件/事件副作用；smoke 多行多字段缺项一次全报；命令多问题一次全报；旧测试文案兼容；补测试。
- 复用/联动：OPT-02 错误码与 `ValidationIssue`、OPT-09 规则摘要/单次 memo；`src/service/clarify.ts`、`src/validation.ts`、`src/config-check.ts`、`src/smoke.ts`、`src/design-registry.ts`、`src/reconcile.ts`、`index.js`；与第 78 项（L4 路径错误）、第 84 项（M3 自动事实/结构化区校验）、第 85 项（M4 smoke 扩展）问题合并；不建第二套校验器。
- 设计：docs/2026-12-18-author-visible-protocol-design.md

### 90. 合理变体放宽与安全边界（P1，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2A-2 组；新需求 `workflowVersion=2` enforced，旧需求 legacy+warning）
- 实现位置：`src/section-matcher.ts`（`parseHeadingTree`/`matchSections`/`normalizeHeadingTitle`/`sectionNodesMatching`/`findSectionMode`；H2～H4、常见编号/全角/`§`/中文序号/括号后缀、围栏/引用块/HTML 注释/表格伪标题忽略、禁止子串、`ERR-PROTO-010` 歧义/`ERR-PROTO-011` 层级/近似、`multi:true` 合并、嵌套同名去重）、`src/section-modes.ts`（模式上下文 + `withSectionMode`）、`src/util.ts`（`parseSections`/`findSection` 按模式）、`src/validation.ts`（`requireSections` 全量收集+歧义/层级/样例，状态感知导出包装，`baselineSections`/`sectionText` 等走同一解析）、`src/ui-design.ts`/`src/design-registry.ts`/`src/artifact-legacy-parse.ts`/`src/review-scope.ts`/`src/applicability-facts.ts`（同步模式）、`src/design-paths.ts`（`parsePathCell`/`validateDeclaredPath`/`expandGlob`/兼容 `extractPathTokens`：多分隔符/反引号空格、目录列、同目录简写、`ERR-PROTO-020` 歧义、`dir:`/尾斜线、`glob:`/`ERR-PROTO-021`、无扩展名/点文件、`ERR-DES-006/007` 保留 rawPath）、`src/reconcile.ts`（目录/glob/非法项/`ERR-IMPL-001`/缺失显示 raw+resolved）、`src/design-registry.ts`（`rawPath/resolvedPath/kind/form/matches`/`invalidFiles`/`issues`）、`src/command-grammar.ts` + `src/command-resolve.ts`（引号/环境变量/包包装器/`&` 前缀/注入拒绝 `ERR-PROTO-030`，本地脚本/package script 存在性，`ERR-EXEC-*` 含候选/修复/协议/脱敏）、`src/config-check.ts`（委托累加、保留旧码与文案关键词）、`src/service/dev.ts`（`formatTarget`/`applyTargets` 一次报全部不安全目标；运行阶段同文案复检）、`src/constants.ts`/`spec/checklists.json`（CR-18/TS-22/模板 shell 无关约定）
- 测试：`test/section-variants.test.mjs`（H2～H4/编号/全角/§/中文序号/后缀、非功能需求/范围外说明不误配、双节歧义列行号、H1、围栏/引用/注释/表格伪标题、嵌套同名、multi 合并、空节、legacy 旧行为、validateArtifact v2）；`test/file-list-shorthand.test.mjs`（多路径/目录列/同目录简写/多目录歧义/`dir:`/`glob:` 展开与无匹配/裸 `*` 占位/无扩展名点文件/绝对盘符 UNC URL `..` 不清洗且报 rawPath/占位符 legacy warning/注册表与 reconcile 目录·glob·0 合法文件）；`test/command-resolve.test.mjs`（win/posix 别名、`python -m`、脚本存在、`npx`/`npm run`/`uv run`、包装器缺失、`cmd` posix、引号空格/环境变量/`&`、失败反馈候选/修复/协议/脱敏、注入/引号/`{targets}`/控制字符、旧文案兼容与多问题累加）；`test/shell-independent-scripts.test.mjs`（autoDetect 输出不变且无 shell 绝对路径、模板 ComSpec/SHELL/Node、`ERR-EXEC-020` warning 不阻断）
- 问题/目标：① 标题只识别 level-2 且 `findSection` 用 `startsWith/includes` 首匹配（`util.ts:117-152`）：`### 3.1 功能需求` 报缺章、`## 非功能需求` 误配“功能需求”、双 `## 功能需求` 静默取首节而其它模块合并两节、围栏内伪标题被当章节（`validation.ts:931-937`、`ui-design.ts:79-91`、`design-registry.ts:245-255`）。② 文件清单 `extractPathTokens` 只认 1～8 位扩展名相对路径，省略前缀简写 `src/ui/a.css, b.css` 被解析为 `src/ui/a.css` + 根 `b.css` 而误报缺失；非法路径被静默丢弃或截断清洗（`/etc/foo.ts`→`etc/foo.ts`、`C:\x\y.ts`→`y.ts`、URL 片段被当路径）；`reconcile.ts:71-99` 以仓库根解析且 files 为空时不报。③ 命令校验对带空格引号路径、环境变量前缀、`&` 调用、包装器/本地脚本解析不完整或误拒（`config-check.ts:49-141`）。目标是在明确安全边界内接受确定性变体，歧义报错并给出完整写法样例，兼容旧文档。
- 修复要求：
  - 标题（协议 P-02）：新增 `src/section-matcher.ts`，识别 H2～H4、常见编号（半角/全角数字、`§`、中文序号、`第N章/节`）、规范标题+已声明别名+允许的后缀；章节边界到下一个同级或更高级标题；忽略围栏代码块/引用块/HTML 注释中的伪标题；单值章节多重顶层匹配报 `ERR-PROTO-010` 并列出位置，`multi:true` 章节（功能需求等）允许多节合并；删除任意子串匹配（`非功能需求`/`范围外说明` 不误配）；嵌套同名不重复计数；缺失/层级错误附规范标题样例；`legacy` 模式保持旧行为，新需求/新提交用 `enforced`。
  - 文件清单（协议 P-03）：在 TODO 78 的 `parsePathCell`/`ParsedPath`（`src/design-paths.ts`）上扩展，不另建解析器：一行多路径；表格 `目录` 列显式基目录；同目录省略前缀简写（单元格内首个/最近目录限定路径为基目录；裸 token 继承；多目录限定+裸 token 歧义报 `ERR-PROTO-020` 并给全路径样例；无目录限定按根解析并预检 warning）；`dir:`/尾斜线目录项；显式 `glob:` 通配（无匹配 `ERR-PROTO-021`，裸 `*` 仍按占位符报错）；无扩展名/点文件/长扩展名/反引号空格路径由 L4 支持；占位符不静默；绝对路径/`..`/盘符/URL/控制字符保留 `rawPath` 报 `ERR-DES-006/007`，不清洗不截断；错误与预检同时显示 `rawPath`/解析后路径；`reconcile` 处理目录/glob，清单非空但 0 合法文件且无“不适用”声明时报错；`extractPathTokens` 保留为兼容包装。
  - 命令（协议 P-04）：`src/command-grammar.ts` 词法解析（引号/环境变量前缀/引号内空格路径/Windows 路径），允许常见包装器（`npx`/`npm exec`/`pnpm exec|dlx`/`yarn`/`bunx`/`node`/`python`/`pwsh -File` 等）与 `&` PowerShell 调用前缀；包装器本体须可解析，本地脚本路径不存在/`npm run` 脚本不存在报错并给样例；仍禁止引号外 `;`/`&&`/`||`/`|`/`&`（非开头）/重定向/反引号/`$(`/`${` 与控制字符，命中 `ERR-PROTO-030` 并保留 `ERR-SEC-002` 语义；`{targets}` 仅 `targeted` 槽位且不在引号内；`formatTarget` 一次报全部不安全目标；不执行被校验命令、不改 `shell-run`。自动探测输出与协议一致；`req_config` 校验先于写 state。
  - 所有放宽项配“不放宽”安全底线说明与正反例测试；旧文档/旧命令继续通过（legacy/兼容层）。
- 验收/测试要点：`## 3. 功能需求`/`### 3.1 功能需求`/全角/`§`/中文序号/允许后缀通过，`## 非功能需求` 不误配、双节歧义报错列行号、围栏伪标题忽略、嵌套同名不重复、空节报错；`src/ui/a.css, b.css` 解析为同目录两文件、目录列生效、多目录歧义报错带样例、`dir:`/`glob:`/无扩展名/点文件通过、`../`/绝对路径/盘符/URL 不被清洗且报错、占位符不静默、错误显示 raw+resolved；命令包装器/引号路径/环境变量/`&` 正例通过，注入/重定向/链式/命令替换/引号不配对/工具或脚本不存在/`{targets}` 越位负例拒绝且含期望样例，旧合法命令通过，多问题一次报全；补测试。
- 复用/联动：第 78 项（L1/L4 路径模型与字段 schema）、第 80 项（DesignGraph 复用同一解析结果）、第 5 项对账、第 2 项 UI 路径提取、第 85 项（M4 smoke 协议扩展）、第 84 项（M3 预检/自动事实）；`src/ui-design.ts`、`src/design-registry.ts`、`src/reconcile.ts`、`src/review-scope.ts`、`src/config-check.ts`、`src/validation.ts`；不重复造路径解析/标题解析器。
- 设计：docs/2026-12-18-author-visible-protocol-design.md

### 91. 行为/非行为变更指纹拆分与重验槽位（P1，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 2A-1 组：分类规则/三指纹/槽位矩阵/验证证据记录/开发、测试、smoke、缺陷回归门禁按槽位判定已完成；统一阶段证据矩阵与评审材料/事件中的槽位展示待第 59 项）
- 实现位置：`src/change-class.ts`（位置/文件名单一分类 behavior/test/doc/artifact；未知/删除/符号链接保守 behavior，重命名取更高类；`runtimePaths` 操作者配置与真人 `change-class:behavior:<path>` 仅升级，`change-class:doc:<path>` 拒绝并记 `ERR-CHG-003`；`CHANGE_CLASS_VERSION`/`changeClassRulesDigest`）；`src/change-fingerprint.ts`（`collectChangeRecords` 合并 base..HEAD 改动与工作区 dirty/untracked，`computeChangeFingerprints` 生成 behavior/test/doc 指纹 + rulesDigest/classifierVersion，保留 `codeFingerprint` 旧公式）；`src/slot-matrix.ts`（`SLOT_DEPENDENCIES` 单一矩阵、`evidenceFreshForSlot`、`slotEvidenceBlockers`、`slotContextForState`、legacy/旧格式证据回退 codeFingerprint）；`src/types.ts`（`Evidence.fingerprints/slot/changeClassVersion`、`RequirementState.changeFingerprintMode/changeClasses`）；`src/store.ts` 新需求 `changeFingerprintMode:"slots"`；`src/service/dev.ts`（`req_verify`/基线记录槽位指纹；两阶段快照按 behavior+test；缺陷分层回归/NFR 证据按槽位比较）；`src/gates.ts`（development/testing `evidenceFingerprint` 改槽位判定；`ERR-CHG-003` 拦截）；`src/smoke.ts` smoke 槽位←behavior；`src/flow-gates.ts` slots 模式下 HEAD 仅记录不再阻断；`src/service/ga.ts` `req_escalate` 拒绝 `change-class:doc:*`。
- 测试：`test/change-class.test.mjs`（分类规则/artifact 排除/运行时 md 归行为/未知保守/删除·符号链接·重命名保守、runtimePaths 与人工升级、doc 降级拒绝、三指纹 doc/test/source 变化语义、槽位依赖与规则摘要变化 `ERR-CHG-001`、legacy 兼容与旧格式回退、`canAdvance` 文档提交不失效、测试源码只失效 unit/functional、smoke 槽位）。
- 剩余：统一阶段必需槽位矩阵（第 59 项/I3：testing/GA 要求 build+unit+functional 等）未落地，testing 仍只按现有 functional/test 检查；评审材料/事件中未输出槽位/变化类别/变化文件摘要；`rulesDigest` 变化按证据需复核（`ERR-CHG-001`）实施，尚未写 `change.classify` 审计事件；NFR 阶段证据门禁仍以 EV 存在性校验（第 51 项/统一选择器待落地）。
- 问题/目标：`codeFingerprint`（`src/git.ts:304-312`）只排除 `docs/`、缓存与过程产物，`README.md`/`AGENTS.md`/根 Markdown/构建脚本/锁文件/测试都进入同一指纹；`gates.ts:218-240/438-447/486-509`、`smoke.ts:235-242`、缺陷回归均无差别要求证据指纹等于当前 `codeFingerprint`。于是格式类返工（改 AGENTS.md/README/说明文档）使 build/unit/functional/smoke/nfr 全部旧证据失效并触发全量重跑；`req_verify` 只记录一个总指纹（`dev.ts:92-159`）。目标是行为/测试/文档指纹拆分 + 槽位证据矩阵，使纯文档/格式修正不再触发行为重验，同时对源码/构建配置/测试/设计版本保持原有力度的失效。
- 修复要求：
  - 单一分类规则 `src/change-class.ts`（扩展 `deliverables.ts`，按位置/文件名，不按作者声明）：第一方产品源码/运行时资源（含 `src/**` 下的 `.md/.json/模板`）/构建脚本/构建与依赖配置/锁文件/工具链固定文件 → `behavior`；测试源码/夹具/快照/测试配置 → `test`；README/AGENTS/CHANGELOG/`docs/**`（非过程镜像）/`guides/**`/`.github/**`/忽略规则等 → `doc`；禁止入库产物 → `artifact`（不入指纹）；未知/歧义保守归 `behavior`；符号链接/删除/重命名（取更高级别）保守处理；`docs/REQ-*` 镜像与 `.requirements` 不入指纹；不可由 AI 声明降级（需求级 `change-class:doc:*` 拒绝并记 `ERR-CHG-003`；仅操作者配置 `runtimePaths` 或人工升级 `change-class:behavior:<path>` 可把运行资源归行为）。
  - 三指纹 `src/change-fingerprint.ts`：`behavior`/`test`/`doc` 各自对 base..HEAD 相关 diff + 工作区相关 dirty/untracked 内容哈希（保留 `codeFingerprint` 旧公式不动）；`rulesDigest`/`classifierVersion` 入证据；按需计算并可被 OPT-09 单次 memo。
  - 槽位矩阵 `src/slot-matrix.ts`（单一来源）：build←behavior；unit/functional/test←behavior+test；lint←behavior+test；smoke←behavior（另加协议与浏览器接受）；nfr←behavior+test（另加 H5 planHash/environmentHash）；targeted←behavior+test（另加 TS-19 规则）。`req_verify` 证据新增可选 `fingerprints{behavior,test,doc,rulesDigest}`、`slot`、`changeClassVersion`；保留旧 `fingerprint` 兼容。`gates.ts` 的阶段必需槽位继续由第 59 项/I3 矩阵决定，每个槽位的比较维度改按上述依赖；`smokeEvidenceBlockers`、NFR/缺陷回归统一经槽位判定（调用 H1/I3 证据选择器，不另写第二套）；评审哈希继续用 `reviewScopeHash`（不改为行为指纹）；文档一致性/交付物审计按自身内容检查。
  - 兼容迁移：旧 state/旧证据按 legacy（`fingerprint===codeFingerprint`）判定；新需求写 `changeFingerprintMode:"slots"`，新证据必须带 `fingerprints`（缺失 `ERR-CHG-004`）；`legacy` 新证据/`slots` 旧证据混用有明确规则；Evidence v2 与设计绑定字段（第 83/86 项）合并在同一 `Evidence` 接口，不合第二个模型。
  - 防绕过/审计：分类规则源码与 `changeClassRulesDigest` 入证据并在门禁重算（规则摘要不符在 `slots` 下要求复核/阻断，不放行）；events/门禁/评审材料显示槽位、变化类别与变化文件；`slots` 模式下证据有效性以槽位指纹为准，J8 的“HEAD 一致”按“槽位指纹一致 + 记录生成时 HEAD”协调（分支/工作区干净检查保留）；设计语义变更仍按第 83 项 `designRevision` 失效，不被文档指纹豁免。
- 验收/测试要点：仅改 `README.md`/`AGENTS.md`/`docs/**`/说明文档 → `behavior`/`test` 指纹不变，build/unit/functional/smoke/nfr 证据不失效、不要求重跑，仅文档类检查按新内容复查（AGENTS 不一致时重提 agents-guide 也不使行为证据失效）；仅改测试 → 仅 unit/functional/targeted/nfr 失效，build/smoke 不失效；改源码/构建配置/脚本/锁文件/工具链 → 相关全部槽位失效；`src/**/*.md`、`templates/**` 归行为；未知路径/符号链接/删除/重命名保守归行为；`slots` 缺指纹 `ERR-CHG-004`、规则摘要不符处理、legacy 旧证据与旧需求通过；AI 无法降级分类、`change-class:doc:<源码>` 被拒并记 `ERR-CHG-003`；证据含指纹与槽位、门禁提示显示变化类别；与第 59 项/I3、TS-19 缺陷回归、H1 NFR、M5 before/after、J8 联合夹具通过；补测试。
- 复用/联动：第 59 项/I3 阶段证据矩阵与证据选择器、第 51/58/61 项（H1/I1/I6）、第 83 项（M1/M7 设计版本）、第 86 项（M5 before/after 指纹）、第 33 项（J8 分支/HEAD）、第 27 项/OPT-09 规则摘要与 memo、第 25 项/OPT-07 证据字段；`src/git.ts`、`src/deliverables.ts`、`src/gates.ts`、`src/smoke.ts`、`src/service/dev.ts`、`src/types.ts`；不重定义证据模型/阶段矩阵。
- 设计：docs/2026-12-18-author-visible-protocol-design.md

### 归类/复用说明（第 88～91 项）

- **单一来源/生成框架**：第 88 项协议 JSON 放 `spec/protocols/` 并由 `gen-protocols`/OPT-03 生成，不另建生成器；第 88 项协议 id 与示例是第 89 项预检和第 90 项别名/规则表的唯一来源。
- **错误码/预检**：第 89 项新增 `ERR-PROTO-*`/`ERR-CHG-*` 登记进 OPT-02，复用 `ValidationIssue`/`pushIssue`/`formatValidation`；不新造错误模型。
- **解析器**：第 90 项章节/路径/命令分别复用并扩展现有 `src/util.ts`、第 78 项 `design-paths`、`src/config-check.ts`，不并存两套；`DesignGraph`（第 80 项）/UI 提取/对账/评审范围统一消费同一解析结果。
- **指纹/证据**：第 91 项只新增变更分类与槽位依赖维度，阶段必需槽位复用第 59 项/I3，证据有效性复用 H1/I1 选择器，设计版本复用第 83 项，before/after 复用第 86 项；`codeFingerprint`/`reviewScopeHash` 旧语义与评审范围不变。
- **协议可见性**：第 88 项在简报/模板/`req_protocol`/`docs/PROTOCOLS.md` 呈现同一注册表，模板/角色/工具描述由生成/渲染产生，不手抄；`gen:protocols --check` 进 `npm run check`/CI。

## 效率提升补充（2026-12-18 新增，已设计待实施）

> 来源：2026-12-18 用户效率提升点评审意见。经逐条核对：**「机器校验协议对作者不可见」已由第 88～90 项及 90 变体覆盖**（`docs/2026-12-18-author-visible-protocol-design.md`）；**「代码指纹与验证证据强绑定，非行为变更触发全量重验」已并入第 91 项**（同一设计 §3.6），本轮不重复新增；其余 3 条新增为第 92～94 项，2 条补充到既有第 35/29 项（不另设编号）。设计：`docs/2026-12-18-efficiency-followup-design.md`（§4.1↔92、§4.2↔93、§4.3↔94、§4.4↔35 补强、§4.5↔29 补强；§3 统一基础模型、§5 复用映射、§6 PR-E0～E9、§7 验收与测试矩阵）。实施时先读对应章节与 §6 任务卡；与第 3/9/13/29/32/35/36/39/85/86/88～91 项及 OPT-02/03/07/09/10/11/12 复用，不重复造解析器/证据模型/指纹/矩阵/脚手架。

### 92. 真实渲染证据刷新交接、环境能力探测与降级模板（P1，2026-12-18 新增）

- 状态：部分完成（2026-12-18，第 3B 波）。实现位置：`src/capabilities.ts`（`detectCapabilities` 只读存在性探测：配置 `smokeSettings.browserPath` → 环境变量 → Playwright 已安装/缓存路径（不 launch 不安装）→ PATH/平台常见位置；`tried/reason/source`、node/npm/npx/python 别名、`environmentHash`/`signature`、`capabilityDigest`、`renderDegradationTemplate`）、`src/external-evidence.ts`（`EvidenceRefreshRequest`/`EvidenceGapDraft` 类型、`syncEvidenceRefreshRequests` 幂等生成/刷新请求（`EVREQ-NNN`、行为指纹+协议版本过期规则、完整可复制 run/start/import 命令与环境变量、`missingConfig`）、配置/能力变化 supersede 重建、已满足/已接受风险转态、降级草稿只产草稿不自动 open/resolve、`applyImportedEvidence`/`buildImportedEvidence` 校验请求/协议/行为指纹并写 `source=external-refresh`、`trust=human-attested` Evidence 且不改行为指纹、`renderRefreshRequestSection`/`renderCapabilitiesSection`）、`src/service/external.ts`（`req_evidence_import` 仅 lead：external-inbox 路径安全/大小限制/拒绝事件）、`index.js`（`req_evidence_import` 工具注册）、`src/smoke.ts`（browser 层可由 satisfied 请求的外部 `smoke-browser` 证据补充）、`src/service/dev.ts`（`req_verify(names=["smoke"])` 后同步请求/草稿）、`src/types.ts`（Evidence.source/external、state.externalEvidenceRequests/evidenceGaps/capabilities/config.smokeSettings）、`src/service/index.ts` 导出；测试：`test/external-evidence.test.mjs`（能力探测三态、请求字段/命令/missingConfig/幂等/配置重建、降级草稿非自动接受、导入正反例与指纹不变、smoke-browser 分层）。剩余：`req_config(smokeSettings)` 校验与写入未实现；`req_dev_start`/`req_advance`/`req_brief`/`req_scaffold` 触发点未全部接入（仅 verify smoke 后同步）；`req_brief`/`req_status` 尚未追加交接/能力段渲染（渲染函数已提供）；测试计划 §14 界面验证分层与 `TS-29`、模板/检查项未实现；外部证据导入后的评审材料来源行展示未接。
- 问题/目标：`src/smoke.ts` 的 `smokeRequirement`（`:181-209`）与 `smokeEvidenceBlockers`（`:215-270`）只接受插件内 `req_verify(names=["smoke"])` 产生的当前指纹 smoke 证据；无浏览器时仅在门禁错误文案里要求 `req_escalate(action="resolve", acceptedItems=["smoke:browser"])`（`:258-269`），没有主动预置交接；没有浏览器/Node/服务工具的环境能力探测；人工回填必须用外部非沙箱会话重跑整条 smoke，且没有受控导入路径；证据绑定整仓 `codeFingerprint`（91 拆分后应绑定 `behavior` 槽位），文档/README/AGENTS/测试改动也会使 smoke 证据过期；也没有「无浏览器可执行断言前移」的分层。目标是：主动生成自包含 `EvidenceRefreshRequest` 交接清单；探测环境能力并生成**待真人接受**的统一降级草稿；新增仅主控可用的 `req_evidence_import` 导入外部会话证据并校验协议/请求/行为指纹，且导入**不改变行为指纹、不使 build/unit/functional 证据失效**；测试计划显式区分 L0 无浏览器可执行层与 L1 浏览器专属层。
- 修复要求（与设计 §4.1 一致）：
  1. **交接请求（`src/external-evidence.ts`）**：`syncEvidenceRefreshRequests` 在 `req_dev_start`、`req_verify(smoke)`、`req_advance`、`req_brief`、`req_config(smoke/smokeSettings)`、`req_scaffold` 后幂等生成/更新，触发点须满足 UI/前端需求且当前行为指纹无有效浏览器证据且无已接受 `smoke:browser`。请求字段 `{requestId:EVREQ-NNN, kind:"browser-render", reason, requiredByStages, behaviorFingerprint, fingerprintMode, protocolVersion, expectedOutputProtocol{id,version,requiredMarkers,browserMarkers,example}, commands[{id:"start"|"run"|"verify"|"import", shell, cwd, env, command, expectedExitCode, expectedOutput}], expectedExitCode:0, environmentHash?, expiryRule{fingerprint+protocol}, missingConfig[], createdAt, status:open|satisfied|expired|superseded|accepted-risk, satisfiedBy?, ...}`；命令须**完整可复制**（含 `SMOKE_URL`/`SMOKE_PORT`/`BROWSER_PATH`/`SMOKE_INTERACTION_SELECTOR` 等环境变量、cwd、smoke 命令/`node build/smoke.mjs`、服务启动命令、`req_evidence_import` 调用与期望标记；未配置项在 `missingConfig` 列出并给 `req_config` 示例）；`expiryRule` 绑定行为指纹+协议版本（仅改文档/测试不失效）；存 state `externalEvidenceRequests` 与需求过程目录（不入 git）；`req_brief`/`req_status`/门禁 blocker/`nextActions`（OPT-10 落地后）展示请求 ID、原因、命令与「何时需要」。`req_config` 增 `smokeSettings{url,port,startCommand,stopCommand,readyTimeoutMs,env,browserPath,browserChannel,interaction}`（校验后再写 state）。
  2. **能力探测与降级模板（`src/capabilities.ts`）**：`detectCapabilities` 按配置 `browserPath` → Playwright 安装/浏览器缓存（只读路径，不 launch）→ 环境变量 → PATH/常见安装位置（win/mac/linux）探测浏览器；记录 `available/name/path/version/source/tried[]/reason` 与 node/npm/npx/python 别名；**不安装、不下载、不启动浏览器**；按 signature 缓存 `state.capabilities`，结果变化发 `evidence.capability.changed` 并提示。无浏览器时生成 `state.evidenceGaps` 草稿（`smoke:browser`、原因、影响、已由无浏览器层覆盖、建议接受条目、`req_escalate(open/resolve)` 可复制草稿、关联请求）；**绝不自动 open/resolve/接受**，作者/评审自接受被拒，只有 lead 转录真人裁决且 `acceptedItems` 精确含 `smoke:browser`（经第 35 项匹配器）才放行；草稿与写法进入 `test-plan`/`test-report` 提示与门禁文案；环境变化后可重新提示。
  3. **证据导入与解耦（`req_evidence_import`，仅 lead）**：schema `{requirementId?, requestId, kind:"smoke"|"smoke-browser", file?|content?, operator?, environment?, durationMs?, note?}`；`file` 相对 `<requirementDir>/external-inbox/`，经 OPT-12 `resolveInside` 安全校验、大小限制（1MB/256KB）；依次校验请求存在且 `open`/协议版本一致（`ERR-EVEXT-001`）、当前行为指纹=请求指纹（`ERR-EVEXT-002`）、日志协议合格（完整 `smoke` 须 `analyzeSmokeLog` 通过且含合法 `SMOKE_BROWSER_OK`；`smoke-browser` 仅浏览器层，M4 后校验 `SMOKE_UI_OK`；`ERR-EVEXT-003/005`）、路径安全（`ERR-EVEXT-004`）；通过后写 `Evidence{kind, source:"external-refresh", external:{trust:"human-attested", requestId, protocolVersion, behaviorFingerprint, operator, importedAt, sourceHash, environment?, warnings?}, exitCode:0, baseline:false, fingerprint, fingerprints/slot(91), logPath 在 .requirements 证据目录, logHash}`，不改 `codeFingerprint`/`behaviorFingerprint`、不写 git/不产生 commit、不碰已有 build/unit/functional 证据；请求记 `satisfied/satisfiedBy`、事件 `evidence.refresh.imported`；拒绝时发 `evidence.refresh.import.rejected` 不写证据。`smokeEvidenceBlockers` 合并本地 `smoke` 与外部 `smoke-browser` 补充证据（指纹/请求/协议/来源均满足才计入浏览器层）；源码/构建配置/锁文件/构建脚本变化使行为指纹变化→请求自动 supersede、旧外部证据失效（build/unit 等按 91 正确失效）；外部会话误改行为文件→导入被拒；输出到 `tests/evidence/**` 等 artifact 不影响指纹。信任边界写入文档（人工声明，非密码学证明；导入仅限主控；标记贯穿 Evidence/状态/评审材料/报告）。
  4. **减少人工浏览器依赖（断言分层）**：`test-plan`/`test-plan-simple` 共用模板新增 `## 14. 界面验证分层（界面类需求必填）`（`UI 元素/交互 | 断言层 no-browser|browser | 对应 TC | 浏览器专属理由`）；`validateTestPlan` 校验每个 UI-NNN 被覆盖、`no-browser` 有 ≥1 个存在 TC、`browser` 有非占位理由、关键交互至少一行 browser、注册表 UI 不得漏；报告要求 browser 行 TC 有有效 smoke/外部证据或已在未覆盖条目被精确接受（键 `UI-NNN`/`smoke:browser`）；检查项新增 `TS-29`；模板/设计说明引导把可静态 DOM/组件/API/状态断言前移为 L0（unit/functional/jsdom/smoke HTTP+资源），只有几何/布局/视觉/真实输入留 L1；无浏览器不默认阻塞全部（L0 照常执行），但 L1 仍须真实浏览器证据或真人接受（不替代第 3/85 项协议）。
  5. **状态/事件/接口/文档**：`types.ts`（请求/外部证据/草稿/能力/SmokeSettings/配置；Evidence 追加 `source`/`external`/`fingerprints`/`slot`；state 追加 `externalEvidenceRequests`/`evidenceGaps`/`capabilities`）；事件 `evidence.refresh.requested/superseded/satisfied/import.rejected`、`evidence.capability.changed`、`evidence.gap.created/accepted`；`index.js` 新工具 schema 与 `req_config(smokeSettings)`、`req_brief/req_status/req_verify/req_escalate` 描述；`service/common.ts`（status/brief）、`service/dev.ts`（sync/import）、`service/create.ts`（configure）、`service/review-input.ts`（来源/协议/操作者展示）、`smoke.ts`（拆层与门禁合并）、`constants.ts`（§14/TS-29/简报）、`roles.js`、`README.md`、`docs/SPEC.md`、`scripts/gen-patch.mjs` 重生成。
- 验收/测试要点：UI 需求无浏览器→`req_dev_start`/`req_brief` 后存在 open 请求，含完整可复制命令/环境变量/cwd/期望输出/协议/到期规则/何时需要，brief/status/门禁均展示；`req_config` 补配置后旧请求 superseded、新请求 `missingConfig:[]` 且用 `node build/smoke.mjs`/含 `SMOKE_URL`/`BROWSER_PATH`；能力探测有/无浏览器/Playwright 已装未下载三种结果与 `tried/reason` 正确、不安装不启动进程；无浏览器自动生成 `smoke:browser` 草稿且 `escalations` 无自动记录，developer/tester/reviewer 调 `req_escalate(resolve)` 被拒，lead 无 `acceptedItems` 不解除、精确 `smoke:browser` 才解除且草稿 `resolved` 回填 ESC ID；`req_evidence_import` 仅 lead，完整 `smoke` 导入后门禁通过，`smoke-browser` 补充须本地有 HTTP/资源证据，缺协议/缺浏览器行/kind 不符/请求不存在或非 open/协议版本不符/行为指纹不符/路径逃逸/超大文件全部拒收且不写证据；导入前后行为指纹不变、已有 build/unit/functional 证据仍有效、无新提交；仅改 README/AGENTS/docs 不使请求/证据失效（91 slots）；改源码→请求过期重建、旧外部证据不满足门禁且 build/unit/functional 按 91 失效；外部写 `tests/evidence/` 导入成功、写 `src/` 被拒；环境哈希不同给 warning、同环境要求时拒收；§14 合法通过/缺章节（structured error、legacy warning）/漏 UI/断言层非法/`no-browser` 无 TC/`browser` 理由占位/关键交互无 browser 行均预期；报告 browser TC 证据缺失且未接受阻断；旧 state/旧 smoke 证据/旧 `smoke:browser` 升级兼容。测试：新建 `test/evidence-refresh-handoff.test.mjs`、`test/capability-degrade.test.mjs`、`test/assertion-layers.test.mjs`，扩展 `test/ui-smoke-gate.test.mjs`、`test/ui-design-deliverables.test.mjs`。
- 复用/联动：第 3 项 smoke 协议/五阶段门禁、第 85 项/M4 HTML 重算与逐 UI 元素（外部日志同样走其校验）、第 91 项/88～90 指纹/槽位/命令文法/协议注册表、第 47/58/51/59/83/86 项证据/TC/设计版本/before-after、第 33 项/J8 分支/工作区/提交、第 13 项交付物卫生；第 9/13/29/32/36/39 项（自检/交付物卫生/基线安全槽位/脚手架/审计范围/`docs/REQ-*` 不入库）的语义不因本项改变（导入只在控制目录写证据、不写代码目录/不入 git）；OPT-02（错误码）/OPT-03（模板生成）/OPT-07（smoke 脚手架/适配器）/OPT-09（memo/规则摘要）/OPT-10（nextActions）/OPT-11（脚手架/忽略）/OPT-12（路径安全/脱敏）；`src/smoke.ts`、`src/types.ts`、`src/gates.ts`、`src/service/*`、`index.js`。
- 设计：docs/2026-12-18-efficiency-followup-design.md §4.1（统一模型 §3.1/§3.2，PR 见 §6 的 E4～E6）

### 93. 验证命令可执行性解析、别名/候选反馈、试运行与脚本 shell 无关（P1，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2A-2 组）
- 实现位置：`src/command-resolve.ts`（`resolveCommand`：绝对/相对 codeDir 路径、Windows PATHEXT、PATH 全候选、别名表 win/posix、常见安装位置、包装器链、本地脚本/`package.json` scripts 存在性、包运行器/`python -m`/`uv run`/`poetry run` 内部工具 best-effort 不静态断言、`ERR-EXEC-001..005`/`ERR-EXEC-020` warning、统一失败反馈含原命令/解析后命令/已尝试（截断+计数）/候选/原因/修复建议/协议/路径脱敏）、`src/command-grammar.ts`（唯一词法与包装器规则，`ERR-PROTO-030`）、`src/command-probe.ts`（`probeCommand`/`probeConfiguredCommands`/`probeArgsFor`：只读参数表、`shell:false`、超时 kill/Windows `taskkill`、`.cmd/.bat` 经 `%ComSpec%`+`windowsVerbatimArguments`、best-effort/timeout/failed/skipped、`slot+command+resolvedPath` 缓存）、`src/config-check.ts`（统一反馈、保留旧导出与文案）、`src/service/create.ts`（先校验/探针后写 state、`probe` 参数、写 `state.commandProbes`+`command.probe` 事件）、`src/service/dev.ts`（`req_dev_start` 基线前强制探针 failed→`baselineTriage.configOk=false` 不跑基线；运行阶段 missing/不可执行同文案；配置警告展示）、`src/types.ts`（`CommandProbeResult`/`state.commandProbes`）、`index.js`（`req_config(probe)`、`req_doctor` 探针/硬编码 shell 扫描/协议目录）、`src/constants.ts`/`roles.js`/`src/service/common.ts`/`spec/checklists.json`/README/SPEC（探针与 shell 无关约定）
- 测试：`test/command-resolve.test.mjs`、`test/command-probe.test.mjs`（假工具只读 `--version`/version 解析/argv 记录/缓存/best-effort/超时/失败/内置跳过/req_config 默认 probe=false 不 spawn 与 probe=true 写 state+event）、`test/shell-independent-scripts.test.mjs`；既有 `baseline-triage`/`injection`/`ui-smoke-gate` 回归通过
- 问题/目标：`src/config-check.ts` 的校验只是「首 token 在 PATH/路径上 `existsSync`」（`:49-89`），不识别引号/空格路径、`&`、环境变量前缀与包装器链；不支持常见 shell/应用别名（`pwsh`/`powershell`/`cmd`、WindowsApps 执行别名、`python`/`python3`/`py`、`npx`/`pnpm exec`/`yarn`/`bunx`/`uv run`/`poetry run`/`python -m` 等）；失败只报「可执行工具不存在或不可解析：<head>」（`:135-139`），无已尝试路径、候选、原因、修复示例、协议引用；配置阶段不区分「可解析」与「可执行」，无安全探针；`autoDetectCommands` 与 OPT-11/OPT-07 生成脚本的 shell 无关约定未检查（可能硬编码 `powershell.exe`/`bash`）；`req_config`（`src/service/create.ts:237-273`）先写 state 再校验。目标：在 TODO 90c 命令文法之上提供解析/候选/统一反馈/只读探针/脚本约定，不另造词法或执行语义。
- 修复要求（与设计 §4.2 一致）：
  1. **解析器（`src/command-resolve.ts`）**：消费 90c `src/command-grammar.ts` 的词法/注入拦截/包装器白名单（`ERR-PROTO-030` 原样，不另写第二套词法；90c 未落地时先引入其纯函数子集并标注依赖）；支持绝对/相对路径（相对 codeDir、Windows PATHEXT/引号内空格路径、`.ps1` 头部按可用 `pwsh`/`powershell` 解析）、PATH 查找返回全部候选、别名（win：`powershell`→`pwsh.exe`→`powershell.exe`、`cmd`→`%ComSpec%`、`python`→`python.exe`/`py.exe`/常见安装位置/WindowsApps、`python3`、`py`、`npx.cmd`；posix：`python`→`python3`、`powershell`→`pwsh`、`cmd` 不适用等；WindowsApps 命中标 `windows-app-alias`/`verified:false`）、常见安装位置（node/python/pwsh/git bash/go/cargo/mvn/make/uv/poetry/bun/deno，有限候选）、`SHELL_BUILTINS` 兼容；包装器链（`npx`/`npm exec`/`pnpm exec|dlx|run`/`yarn [run|exec|dlx]`/`bunx`/`bun x|run`/`node`/`deno run`/`python|python3|py`/`pwsh|powershell -File`/`bash|sh`/`cmd /c`/`corepack`/`uv run`/`poetry run`/`python -m`）：先解析包装器本体（未找到 `ERR-EXEC-002`），本地脚本/文件存在性（`ERR-EXEC-003`）、`package.json` script 存在性并列可用 scripts（`ERR-EXEC-004`）；包运行器/`python -m`/`uv run`/`poetry run` 内部工具不静态断言（best-effort，避免虚拟环境误拒）；返回 `{head:{name,resolvedPath,resolution,aliasOf,wrapperChain[],candidatesTried[],candidatesSuggested[]}, errors, warnings}`，不执行命令。
  2. **统一失败反馈**：模板固定含原命令、解析后命令/可执行头、已尝试路径/候选（PATH 各目录×扩展名、常见安装位置、别名候选；展示截断但含数量）、可能原因、可复制修复建议（完整路径写法/允许的包装器/安装或配置示例/`req_config(probe=true)`）、协议 id/版本/示例；配置阶段（`req_config`/`req_dev_start` 自检）与运行阶段（`req_verify` 缺命令）同文案同格式；多问题一次报全；敏感路径按 OPT-12 脱敏（不打印环境变量值）；保留旧文案关键词（如「可执行工具不存在或不可解析」）兼容旧测试；新增 `ERR-EXEC-001..005` 入 OPT-02。
  3. **只读探针（`src/command-probe.ts`）**：区分可解析/可执行；只读参数表（`--version`；`go version`；`cmd /c ver`；`make`/`mvn`/`pytest` 等失败再试一次；未知工具 `--version`→`--help`；`ENOENT/EACCES`=失败 `ERR-EXEC-010`，非 0/超时=best-effort/timeout warning；包装器只探本体、脚本/scripts 由解析阶段静态检查）；`spawn(executable, args, {shell:false, timeout:5000, windowsHide:true})`，不执行完整配置命令、不写代码目录、不装不下载；`req_config(probe=true)`（默认 false 保持现状；failed 拒绝且不写 state，best-effort/timeout 仅 warning 并写）；`req_dev_start` 基线前自动 safe probe（failed→`baselineTriage.configOk=false` 不跑基线）；结果写 `state.commandProbes`（按槽位最新）、事件 `command.probe`、缓存键 `slot+command+resolvedPath`；`req_doctor` 展示；`req_verify` 不重复探测。
  4. **项目脚本 shell 无关**：`autoDetectCommands`（`create.ts:51-90`）输出与现状逐项一致且不含 shell 绝对路径（委托 OPT-11 `detectProject`）；OPT-11 脚手架以 `build/build.mjs`（Node，跨平台，`-Clean`/`--clean`）为规范入口，`build/build.ps1`/`.sh` 仅薄包装用 `$PSScriptRoot`/`dirname "$0"` 调 Node，不写 `powershell.exe`/`cmd.exe`/`/bin/bash` 绝对路径；smoke 脚手架（OPT-07）为 `node build/smoke.mjs`；`AGENTS.md` §7、`BUILD_TOOLCHAIN_DESIGN_TEMPLATE`、`CR-18`/`TS-22` 补「配置命令/生成脚本不硬编码具体 shell 路径；用 Node 入口或 `ComSpec`/`SHELL` 探测并给跨平台说明」；`validateVerificationCommand` 对绝对 shell 头给 `ERR-EXEC-020` warning（不阻断）；`req_doctor` 扫描已配置命令/生成脚本给迁移提示；提供跨平台（platform 注入）测试与生成物文本断言。
  5. **接口/文件**：`src/command-resolve.ts`、`src/command-probe.ts`（新）；`src/config-check.ts`（委托、旧函数迁入或兼容导出、统一反馈）；`src/service/create.ts`（先校验后写、`probe` schema/参数）；`src/service/dev.ts`（`startDevelopment` 探针、运行阶段错误同文案）；`src/types.ts`（`commandProbes?`）；`index.js`（`req_config(probe)`）；`constants.ts`/`roles.js`/`common.ts`（探针/shell 约定/`req_doctor` 文案）；`scaffold.ts`+模板（OPT-11 内改）；`README.md`/`docs/SPEC.md`；错误码 `ERR-EXEC-001..005/010/011/020` 登记 OPT-02。
- 验收/测试要点：别名/路径：win `powershell -File build/check.ps1` 解析到 `pwsh.exe`/`powershell.exe`、`python -m pytest` 命中所选别名、`python3 script.py`（存在/不存在）、`npx vitest run` 只解析本体、`npm run build` script 存在/不存在并列可用 scripts、`cmd /c` 在 posix `ERR-EXEC-005`、带空格引号路径与 `&` 前缀与环境变量前缀 `PYTHONPATH=src pytest -q` 正确；失败反馈含原命令/解析结果/已尝试候选（截断+计数）/原因/修复建议/协议，配置与运行阶段一致、多问题一次报全、敏感目录脱敏、旧文案关键词保留；注入/重定向/链式/命令替换/`{targets}` 越位仍 `ERR-PROTO-030` 且不执行；探针：假工具输出 `v1.2.3`→ok，退出 1 且忽略 `--version/--help`→best-effort warning，无法 spawn→failed 且 `req_config(probe=true)` 不写 state/`req_dev_start` 不跑基线，超时→timeout warning，只执行 `--version` 等只读参数（假脚本记录 argv）、默认 `probe=false` 不 spawn、结果/事件/缓存正确；脚本：`autoDetectCommands` 6 类 fixture 输出不变且无 shell 绝对路径，OPT-11 生成物/AGENTS §7 无硬编码绝对 shell 路径，`ERR-EXEC-020` warning 且仍 ok，`req_doctor` 给迁移提示；旧配置/旧文案/旧测试回归通过。测试：新建 `test/command-resolve.test.mjs`、`test/command-probe.test.mjs`、`test/shell-independent-scripts.test.mjs`；扩展 `test/baseline-triage.test.mjs`、`test/plugin.test.mjs`。
- 复用/联动：第 90 项/90c 命令文法与包装器白名单（唯一词法来源）、第 32 项基线槽位、第 9 项 IMP-0027 自检、第 10 项构建工具链、第 29 项/OPT-11 脚手架、第 25 项/OPT-07 smoke 脚手架、第 20 项/OPT-02 错误码、第 21 项/OPT-03 模板生成、第 30 项/OPT-12 路径/脱敏、第 88 项协议注册表（错误/文档引用）；第 13/36/39 项（忽略/审计/`docs/REQ-*` 不入库）与第 85/86/88～91 项（smoke 协议/证据/指纹/协议注册表）的既有语义不因本项改变，本项只约定「命令解析反馈 + 探针 + 生成物 shell 无关」；`src/config-check.ts`、`src/service/create.ts`、`src/service/dev.ts`、`src/command-grammar.ts`、`src/shell-run.ts`（不改执行语义）。
- 设计：docs/2026-12-18-efficiency-followup-design.md §4.2（统一模型 §3.3，PR 见 §6 的 E1～E3）

### 94. 基线后置/待创建验证目标建模与自动分诊（P1，2026-12-18 新增）

- 状态：已完成（2026-12-18，第 2B-1 组）。实现位置：`src/baseline-policy.ts`（声明校验/存在性检查/deferredBaselineBlockers/syncDeferredBaseline）、`src/types.ts`（DeferredBaselineTarget/Record）、`src/service/dev.ts`（startDevelopment 合并/预检/跳过/记录/文案，verify 同步）、`src/service/create.ts`（req_config baselineDeferred 先校验后写）、`src/gates.ts`（development/testing/ga_analysis 追加）、`src/service/review.ts`（advance 同步）、`src/service/common.ts`/`index.js`/README/SPEC；测试：`test/baseline-deferred.test.mjs`。
- 问题/目标：`startDevelopment`（`src/service/dev.ts:161-274`）自检通过后遍历 `Object.keys(state.config.commands)`（`:222-223`）全部跑基线；`baselineExpectedFailures`/`baselineReason`（`:216-237`）是**事后按命令名**把失败标成 `expected`，`completed = failures.every(expected)`。本需求才创建的测试文件/测试脚本/构建产物/生成脚本在基线时必然不存在→命令必然失败→作者必须先失败、再手工标注，且被标 `expected` 的命令与真实「已知预期失败」混在一起；`BaselineTriage`（`src/types.ts:326-345`）无后置字段；角色简报（`src/constants.ts:1718/1744`、`roles.js:243/248`、`common.ts:440`）与 `req_dev_start` schema（`index.js:543-555`）未提示可声明后置目标。目标：把「本需求才产出的验证目标」显式建模为 `baselineDeferred`，基线前做目标存在性检查并自动延后（不执行、不要求手工 expected），最终验证自动切回必过（目标必须存在且当前行为/测试槽位指纹证据通过，不可豁免）。
- 修复要求（与设计 §4.3 一致）：
  1. **数据模型与声明**：`DeferredBaselineTarget{command, targets[], reason, createdBy?}`；通过 `req_config({commands, baselineDeferred})`（存 `state.config.baselineDeferred`）与 `req_dev_start({..., deferredBaselineCommands})`（合并/覆盖，写 `state.baselineTriage.deferred`）声明；`DeferredBaselineRecord{...status:"pending"|"created"|"verified"|"missing", missingTargetsAtBaseline[], declaredAt, promotedAt?, verifiedAt?, evidenceId?}`；校验：command 必须是已配置槽位且属于第 32 项的基线白名单/显式选择、**`targeted` 不接受声明**（`ERR-BASE-004`）、未配置命令拒绝、`targets` 非空（≤20）仓库相对安全路径（拒绝绝对/盘符/UNC/`..`/NUL/控制字符/glob，且不得指向 `.requirements/`、`docs/REQ-*`、`**/evidence/**` 或分类器禁止入库的过程/结果产物，`ERR-BASE-001`）、`reason` 非空非占位、同一 target 不得声明给两个 command；与 `baselineExpectedFailures` 语义分离（expected=真实运行失败的事后标注；deferred=未运行、目标尚不存在）。
  2. **基线前存在性检查与自动分诊**：在 `startDevelopment` 配置自检通过、base/分支就绪后，实时检查每个声明 target 是否存在于 `codeDir`（经 OPT-12 `resolveInside`）；**声明的 target 全部不存在** → 该命令自动 deferred（不调用 `runConfiguredCommands`、不产生 baseline 证据、不计 `failures`、不要求 `expected`）；**任一 target 已存在** → 按正常命令执行（失败走现有 expected 分诊，不自动延后，记 warning）；未声明的新目标失败 → 保持 `completed=false` 并在错误文案追加 deferred 声明提示与示例；`baselineTriage.deferred[]` 记录；`completed` 仅在所有真实失败均 expected 且无非法声明时为 true；`developmentStartedAt` 仍仅在 completed 时写入；执行槽位遵循第 32 项 `effectiveBaselineSlots`（32 未落地时按当前已配置槽位、仅对声明的非 targeted 已配置槽位生效并标注依赖）。
  3. **入口与简报提示**：`req_dev_start` 工具描述/schema 增 `deferredBaselineCommands`（示例）、`req_config` 增 `baselineDeferred`；`development` 标准/简易简报、`roles.js`（developer/lead）、`common.ts` 指令、`README.md`/`docs/SPEC.md` 补「基线前声明本需求将创建的测试/脚本/产物；自动延后且最终必过；未声明的新目标失败不要用 baselineExpectedFailures 掩盖」；`req_dev_start` 失败/`req_status` 显示 deferred 状态与 blocker；该机制不得成为绕过（只有显式声明+目标全不存在才延后）。
  4. **最终验证自动切回必过（`src/baseline-policy.ts`）**：`deferredBaselineBlockers(state, ctx)` 实时判定（门禁不写 state）：任一 target 缺失 → `ERR-BASE-002`（列 command/targets/createdBy/reason）；target 存在 → 该命令必须有当前槽位指纹（91：build←behavior；unit/functional←behavior+test；smoke←behavior；nfr←behavior+test；lint←behavior+test）下非 baseline、exit=0 的证据，缺失/失败/过期 → `ERR-BASE-003`；`completed`/`expected`/`acceptedItems`（任何键）均不可豁免；`testing`/`ga_analysis` 同样检查；`syncDeferredBaseline` 在 `req_verify`/`req_dev_start`/`req_advance` 的锁内更新 status（pending→created→verified；出口仍缺失记 missing）与事件 `baseline.deferred.declared/promoted/missing`；`evidenceId` 记录通过证据；证据比较复用第 59/91 的统一选择器与阶段证据矩阵（不另写第二套）；`gates.ts` 在现有基线三态（`:411-425`）后追加，不替代 build/unit/functional 证据检查。
  5. **接口/文件/迁移**：`src/types.ts`（`DeferredBaselineTarget`/`DeferredBaselineRecord`/`BaselineTriage.deferred?`/`RequirementConfig.baselineDeferred?`）；`src/baseline-policy.ts`（新）；`src/service/dev.ts`（startDevelopment 合并/预检/跳过/记录/提示；verify/advance 同步）；`src/gates.ts`（development/testing/ga_analysis 追加）；`src/config-check.ts`（93 的解析/探针接收 deferred 目标集合：目标尚未创建导致的本地脚本缺失降级 warning，命令本体仍须可解析）；`src/service/common.ts`/`src/constants.ts`/`roles.js`/`index.js`/README/SPEC；全部新字段可选，旧 state 无 deferred 行为不变；不新增锁（写入走 `withState`）；与第 13/36/39 项（目标不得是过程产物；state 不入 git）一致。
- 验收/测试要点：正例：unit 命令目标 `test/unit/feature.test.mjs` 基线不存在 + `baselineDeferred` 声明 → `req_dev_start` 跳过 unit、不产生 baseline unit 证据、`failures` 无 unit、`completed:true`、`developmentStartedAt` 写入、`deferred[0].status:"pending"`、返回文案列 deferred 与最终必过提示；创建目标 + `req_verify(names=["unit"])` 通过 → `status:"verified"`/`evidenceId`/`baseline.deferred.promoted`，development/testing/GA 按 59 矩阵通过；build 目标 `dist/app.js` 同理（仅创建目标但未跑证据仍 `ERR-BASE-003`）；声明 smoke（显式进入基线）目标 `build/smoke.mjs` 同理且不放松 smoke 协议/浏览器接受；基线前目标已存在且通过→正常执行无 deferred；已存在且失败→按 expected 分诊；未声明失败→`completed:false`+deferred 提示，补声明重跑→延后并完成；`req_config` 与 `req_dev_start` 重复声明去重；同一 target 两 command 报 `ERR-BASE-001`；legacy 旧 state/旧 `baselineExpectedFailures` 行为不变。反例：目标从未创建→development 出口/testing/GA `ERR-BASE-002` 即使其他证据全绿且 `completed=true`；部分目标只创建一部分→阻断列缺失项；基线时任一 target 已存在→不延后、正常执行；声明 `targeted`→`ERR-BASE-004`；命令未配置/`targets` 空/非法路径/证据目录/glob/`reason` 占位→`ERR-BASE-001` 且不写 state/不开始开发；目标存在但无当前指纹证据/证据失败/旧指纹→`ERR-BASE-003`；仅改 README 不使 deferred 证据失效（91），改源码/测试使对应槽位失效并阻断、重跑通过恢复；用 `acceptedItems`（含 `smoke:browser`）豁免缺失目标/证据仍阻断；目标临时创建后删除→最终缺失阻断；命令本体不可解析仍被 93 自检阻断（deferred 不豁免解析）。测试：新建 `test/baseline-deferred.test.mjs`（临时 git 仓库 + 假命令），扩展 `test/baseline-triage.test.mjs`；夹具 `test/fixtures.mjs`/`gate-fixtures.mjs` 同步。
- 复用/联动：第 32 项（基线安全槽位/去重，前置）、第 9 项/IMP-0027（自检/expected）、第 59 项/I3 阶段证据矩阵、第 91 项槽位指纹、第 90/93 项命令解析与探针（deferred 目标缺失不误报的命令接口）、第 13/36/39 项交付物卫生、第 31 项统一状态写入锁、第 27/28 项/OPT-09/10（memo/nextActions 展示）、第 25 项/OPT-07（smoke 脚手架产物可作为目标）、第 29 项/OPT-11（生成脚本可作为目标）；第 3/85/86/88 项（smoke 协议/HTML 重算/before-after 指纹/协议注册表）沿用其既有语义，本项不改；`src/service/dev.ts`、`src/gates.ts`、`src/types.ts`、`src/config-check.ts`、`src/service/common.ts`、`src/constants.ts`、`index.js`。
- 设计：docs/2026-12-18-efficiency-followup-design.md §4.3（统一模型 §3.4，PR 见 §6 的 E7）

### 归类/复用说明（第 92～94 项及第 29/35 项补强）

- **不重复造轮子**：92 复用第 3/85 项 smoke 协议与 M4 校验、第 91 项行为/测试/文档指纹与槽位、88/90 协议与命令文法、OPT-07 脚手架与 OPT-11 脚手架、第 33 项/J8 工作区/分支/提交；93 复用 90c 词法/注入/包装器唯一来源，不另写第二套解析/执行；94 复用 32 基线安全槽位、9/IMP-0027 自检、59 阶段证据矩阵、91 槽位指纹，不另写证据比较；35 补强收口为 `src/escalation-match.ts` 单一匹配器（替换 `escalationAcceptsText`/`acceptsScopePath`/`decision` 三套口径）；29 补强复用 `deliverables.ts` 规则表、`git.ts` 审计与 OPT-11 `appendWorkspaceExcludes`/`planScaffold`，不另建忽略表/脚手架。
- **门槛只增不减**：92 不自动接受风险（仅真人+lead+精确键）；93 的探针不执行完整命令、不安装；94 的 deferred 最终必过且不可豁免；35 的精确键不降低「必须真人接受」；29 的迁移不删本地、不改历史。
- **与第 91 项关系**：用户意见中「指纹强绑定/非行为变更触发全量重验」由 91 的实施（变更分类三指纹 + 槽位证据矩阵）解决；92/94 只按 91 的 `behavior`/`test` 槽位消费指纹，不再另定义指纹。
- **与第 88～90 项关系**：用户意见中「机器校验协议对作者不可见」由 88～90 的协议注册表/预检/变体放宽解决；93 的错误反馈引用 88 的协议 id/示例，92 的导入日志格式引用 88 的 smoke 协议；均不手抄协议规则。
- **设计文档与 PR 顺序**：`docs/2026-12-18-efficiency-followup-design.md` §6：E0（35 补强）→ E1～E3（93：解析/探针/脚本约定）→ E4～E6（92：能力与交接/导入/断言分层）→ E7（94，依赖 32/91/59 与 93）→ E8（29 补强，依赖 OPT-11/36）→ E9（收尾：文档/模板/检查项/gen-patch/e2e）。

## 备注

- 已有相关归档改进项：IMP-0031~IMP-0045（见 `improvements/index.json`）；其中 IMP-0045 已由第 10 项落地。
- `improvements/index.json` 中 accepted 仅表示该通用改进项已被归档采纳，**不代表已在插件代码/模板中实现**；每个条目的实际落地状态以本表为准。
- 记录日期：2026-12-15。
- 2026-12-18 新增第 14～18 项（缺陷修复流程轻量化优化建议，均待修）。
- 2026-12-18 新增第 19～30 项（插件整体优化建议，设计已完成、待实施），实施级设计文档：`docs/2026-12-18-plugin-optimization-design.md`（第 19 项 ↔ OPT-01 … 第 30 项 ↔ OPT-12，含接口草案、兼容迁移、测试计划与 5 张立即可开工任务卡）。
- 2026-12-18 第三轮评审（A/E/F）与引申问题已纳入第 31～43 项待修；设计文档已按 F1～F10/B2/N8 修订（保留 F11 可推进结论）。
- 2026-12-18 新增第 44～49 项（测试设计隔离与设计驱动补强）已完成设计、待实施，设计见 `docs/2026-12-18-test-design-isolation-design.md`（第 44 项 ↔ §3.1 隔离 assignment（现有 `req-tester`）与设计侧材料、第 45 项 ↔ §3.2 TDP 与强 oracle、第 46 项 ↔ §3.3 计划冻结与实现分离、第 47 项 ↔ §3.4 TC 身份与证据、第 48 项 ↔ §3.5 评审/模板/检查项/文档、第 49 项 ↔ §3.7 可选左移；承接第 1 项与第三轮 I5，复用 OPT-01/07/09 与第 31～43 项已有条目；2026-12-18 最新评审：不新增角色/预设，隔离须由 Host assignment-scoped 工具收口或隔离沙箱 workspace 强制，不可验证时 fail-closed）。
- 2026-12-18 新增第 50 项（NFR 零适用必须可挑战，承接第三轮 H3）已完成设计、待实施，设计见 `docs/2026-12-18-nfr-applicability-challenge-design.md`（16 类适用性审查表/占位与依据/反证校验、需求特征预检、类别挑战问句库、评审提交结构化挑战与确认字段、零适用绑定交付件哈希/版本与失效重评、legacy 兼容、零适用不要求 nfr 证据、其他证据仍按矩阵、优先级由提出人/评审确认、模板/检查项 CL-18/SM-16/P1-15/P2-15/TS-25/角色/文档同步；2026-12-18 最新评审确认保留已确认口径，并在实施前增加独立成本评估前置（pilot/量化指标 `nfr.applicability.*`/选项对比/go-no-go，结论由真人/评审确认，不改变核心原则；见第 50 项修复要求 8））。
- 2026-12-18 新增第 51～64 项（NFR 与测试执行补强，承接第三轮 H/I 剩余条目）已完成设计、待实施，设计见 `docs/2026-12-18-nfr-test-evidence-design.md`（Evidence schema v2、统一证据选择器 `nfrEvidenceBlockers`/`testCaseEvidenceBlockers`/阶段证据矩阵、各条目改动文件/接口/验收测试与 H9/I10 实施路线图）；本轮 H/I 逐项回复见 `third-review-todo.md` §N「本轮回复与处置」；H3 已落盘为第 50 项、I5 已按替代方案落盘为第 44～49 项、I2 并入第 34 项、H9/I10 为实施顺序（不单独设条目）；2026-12-18 最新评审：I5 改为现有 `req-tester` 的隔离 assignment（不新增角色/预设）。
- 第 51～64 项建议实施顺序（设计文档路线图）：H 侧先 H1（证据门禁统一）→ H2（NFR-ID）→ H4/H5（测量方案与实测值复算）→ H7/H8（affectedNfrIds 与独立验证/上线后闭环）；I 侧先 I1/I2/I3 与 H1（执行证据绕过与 global 范围白名单）→ I4（评审后变更检测）→ I6/I7（可执行 TC 清单与 red-green 链）→ I5/I8/I9（左移与质量度量，按风险逐步引入）。
- 2026-12-18 新增第 65～87 项（角色流程、澄清、设计与实现一致性补强，承接第三轮 J/K/L/M）已完成设计、待实施：设计见 `docs/2026-12-18-role-flow-clarification-design.md`（J/K，对应第 65～77 项等）与 `docs/2026-12-18-design-implementation-consistency-design.md`（L/M，对应第 78～87 项）；J/K/L/M 逐项回复见 `third-review-todo.md` §O「J/K/L/M 专项回复与处置」（总览表即固定映射）；J8 并入第 33 项，J12 为保持项，J13/K12/L12/M9/M10 为实施顺序/测试清单（不单独设条目）。
- 第 65～87 项建议实施顺序（设计文档路线图，§O.6）：J 侧先 J1/J2/J5/J8 → J4/J9 与 A1/A2 → J6/J7 与 I4 → J3/J10/J11；K 侧 K1～K4 → K5/K8 → K6/K7 → K9 → K10/K11；L 侧 L1～L4 → L5/L6/L9 → L10 → L7/L8/L11；M 侧 M1/M5 → M2/M4/M6 → M3 → M7/M8。
- 2026-12-18 新增第 88～91 项（机器校验协议可见性与格式返工优化）已完成设计、待实施，设计见 `docs/2026-12-18-author-visible-protocol-design.md`（第 88 项 ↔ 协议注册表与作者视图、第 89 项 ↔ 文法级预检与全量失败反馈、第 90 项 ↔ 章节/文件清单/命令的合理变体与安全边界、第 91 项 ↔ 行为/测试/文档指纹拆分与槽位证据矩阵）。
- 第 88～91 项建议实施顺序（设计文档 §6）：PR-A1 协议注册表与作者视图 → PR-A2 预检/CLI/累错改造 → PR-A3 章节变体、PR-A4 文件清单（依赖第 78 项 L4 路径模型）、PR-A5 命令文法 → PR-A6 变更分类/三指纹/槽位（依赖第 51/59 项证据选择器与阶段矩阵、第 83/86 项字段合并）→ PR-A7 端到端与迁移收尾。
- 2026-12-18 新增第 92～94 项（效率提升补充：外部证据刷新交接、命令可执行解析、基线后置目标）已完成设计待实施，设计见 `docs/2026-12-18-efficiency-followup-design.md`；指纹强绑定非行为变更重验已并入第 91 项；第 29 项补充忽略规则初始化/迁移，第 35 项补充结构化升级引用。第 92 项 ↔ 设计 §4.1（§3.1/§3.2 统一模型）、第 93 项 ↔ §4.2（§3.3）、第 94 项 ↔ §4.3（§3.4）、第 35 项补强 ↔ §4.4（§3.5）、第 29 项补强 ↔ §4.5（§3.6）；已核对不重复新增：「机器校验协议对作者不可见」已在第 88～90 项及 90 变体，「代码指纹强绑定/非行为变更触发全量重验」已并入第 91 项。
- 第 92～94 项及第 29/35 项补强建议实施顺序（设计文档 §6）：PR-E0 第 35 项补强（结构化升级引用/精确接受键）→ PR-E1～E3 第 93 项（解析器/探针/脚本 shell 无关，依赖第 90c 命令文法）→ PR-E4～E6 第 92 项（能力探测与交接请求/证据导入/断言分层，依赖第 91 项槽位与第 85 项协议）→ PR-E7 第 94 项（基线后置目标，依赖第 32/91/59 项与第 93 项探针接口）→ PR-E8 第 29 项补强（忽略模板/一次性迁移/`req_doctor --full`/统一清理命令，依赖 OPT-11/第 36 项）→ PR-E9 收尾（模板/检查项/角色/文档/`gen-patch`/e2e 全量回归）。
- 2026-12-18 第三轮 A–G 首轮条目逐项回复见 third-review-todo.md §P（已落 TODO 31～43 及优化设计修订的索引）；A–G 原文档回复与 H/I §N、J/K/L/M §O 对齐。
- 2026-12-18 最新评审修订（已同步到 third-review-todo.md §R）：**I5** 改为现有 `req-tester` 的隔离 assignment（不新增角色/预设，`roles.js`/`cordis.patch.yml` preset 数不变；`test_design` 的 design-isolation assignment 只接触 `req_test_basis` 设计侧材料并输出 `test-plan`，随后同一 `req-tester` 以测试实现 assignment 读取冻结计划/代码写测试并执行；隔离须由 Host assignment-scoped 工具 allowlist/能力收口或无法访问真实仓库的隔离沙箱 workspace 强制，仅提示词隔离不接受，无法验证时 fail-closed 阻断并提示升级；隔离 assignment 记录 `assignmentId`/`toolPolicy`/输入 digest/时间入 state/事件；旧 state 按 legacy 兼容；设计见 `docs/2026-12-18-test-design-isolation-design.md`）；**K11** 增加语义变化分类（`PacketChangeClass` 区分 `wording-format` 与 `semantic` 及域细分，由插件按结构化 packet 语义模型字段级 diff 计算，输出 `changedPaths`/受影响条目/失效集合；`wording-format` 仅更新 packet 版本/摘要/审计与文档导出，不使设计/代码评审/测试计划/测试代码/验证证据失效、不触发全量返工；`semantic` 按 `invalidationMatrix` 按域精细失效；歧义保守 `semantic`，AI 不得自降级；与 CR `impact` 交叉校验、与 J4/OPT-08/第 91 项 ChangeClass/第 60 项/第 83 项共用；旧文档保守旧规则+告警；设计见 `docs/2026-12-18-role-flow-clarification-design.md`）；**H3** 保留已确认口径（允许零适用 + 可挑战），实施前增加独立成本评估前置（pilot/量化评估评审工作量与 16 类挑战轮次耗时、作者填写与确认成本、评审人/agent token/turn 成本、误推翻率与漏检率、门禁阻塞时长、维护成本；对比完整挑战/自动预检+抽样/按风险分档等选项；定义样本、指标事件 `nfr.applicability.*`、阈值/go-no-go；产出成本评估报告并由真人/评审确认，不由 AI 自批；评估结果决定实现深度/交互形态，未经再次确认不得取消核心原则；设计见 `docs/2026-12-18-nfr-applicability-challenge-design.md`）；**J1** 改为先建结构化事实来源（`ApplicabilityFacts` 由插件确定性计算，来源仅限 OPT-01 结构化交付件 payload/设计注册表/状态结构化字段/协议声明，禁止从 Markdown 关键词或评审人自由文本推导；`ChecklistItem required/naAllowed/naFactKey` 由事实派生；NA 仅事实证明不适用时允许且需理由+事实依据；`required` 全部 pass；证据引用具体来源/行/ID；不信任提交自报；legacy 无结构化事实显式警告/阻断策略，新需求不得静默 legacy；实施顺序：结构化事实来源 → ApplicabilityFacts → J1 门禁，事实来源未落地前不单独上线 J1；设计见 `docs/2026-12-18-role-flow-clarification-design.md`）。
