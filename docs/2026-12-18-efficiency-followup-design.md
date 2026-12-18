# 效率提升补充设计：外部渲染证据交接、命令可执行解析、基线后置目标与既有条目补强（EFFICIENCY-FOLLOWUP）

> 来源：2026-12-18 用户连续提出的 6 条「效率提升点」评审意见。经逐条核对已有 TODO 与设计文档，结论为：其中 2 条已有覆盖（不重复新增条目），3 条新增为 TODO 92～94，2 条补充到既有 TODO 35/29。本设计给出可实施的文件级方案、接口草案、状态/事件、门禁、模板、兼容迁移与测试正反例。
>
> 固定映射：
> - 外部真实渲染证据的时效绑定与人工回填预置交接 → **TODO 92**（本文 §4.1）
> - 验证命令可执行性解析/别名/候选反馈/试运行/脚本 shell 无关 → **TODO 93**（本文 §4.2）
> - 基线阶段「本需求才产出的验证目标」建模与自动分诊 → **TODO 94**（本文 §4.3）
> - 升级记录结构化引用与接受清单一致口径 → **补充 TODO 35**（本文 §4.4，不另设编号）
> - 过程产物忽略规则初始化模板与规则收紧一次性迁移 → **补充 TODO 29**（本文 §4.5，不另设编号）
> - 指纹强绑定/非行为变更触发全量重验 → 已在 **TODO 91** 覆盖（`docs/2026-12-18-author-visible-protocol-design.md` §3.6），本文不重复设计
> - 机器校验协议对作者不可见 → 已在 **TODO 88～90 + 90 变体** 覆盖（同前设计文档），本文不重复设计
>
> 日期：2026-12-18。状态：已设计、待实施。

---

## 0. 决策摘要（TL;DR）

1. **92 外部渲染证据预置交接**：插件在「界面类需求且当前行为指纹没有有效浏览器证据」时，主动生成自包含的 `EvidenceRefreshRequest`（可复制命令、环境变量、期望标记、协议版本、过期规则），写入需求过程目录并在 `req_brief`/`req_status`/门禁中展示；提供 `detectCapabilities()` 探测浏览器与工具链（不静默安装、不强行启动重型工具），无浏览器时生成**待真人接受的降级草稿**（绝不自动接受）；新增仅主控可调用的 `req_evidence_import` 把外部会话产出的完整 smoke 日志或浏览器补充日志导入为证据，严格校验协议、请求、`behaviorFingerprint`；导入证据**不改变行为指纹、不使 build/unit/functional 证据失效**。同时用「无浏览器可执行层 vs 浏览器专属层」分层把可静态/可注入断言前移，减少对人工浏览器会话的依赖。
2. **93 命令可执行性解析**：在 TODO 90 的命令文法（`src/command-grammar.ts`，协议 P-04）之上新增 `resolveCommand()`：支持绝对/相对路径、PATH、常见 shell/应用别名（`pwsh`/`powershell`/`cmd`、WindowsApps 别名、`python`/`python3`/`py`、`npx`/`pnpm exec`/`yarn`/`bunx`/`uv run`/`poetry run`/`python -m` 等包装器），返回解析路径、包装器链、**已尝试路径/候选**；失败反馈含原命令、解析链、候选、原因、可复制修复建议与协议引用；新增安全的 `--version`/`--help` 探针（`req_config(probe=true)`、`req_dev_start` 自检、`req_doctor`），区分「可解析」与「可执行」；脚手架/模板/自动探测不硬编码 `powershell.exe`/`bash` 等具体 shell 名。
3. **94 基线后置目标**：在 `req_config`/`req_dev_start` 显式声明「本需求将创建的验证目标」（`baselineDeferred: [{command, targets, reason}]`）；基线前先做目标存在性检查——声明的 target 全部不存在则**自动延后该命令**（不执行、不要求手工标注 expected-failure），任一 target 已存在则按正常基线执行；`baselineTriage.deferred[]` 记录状态；**最终验证时目标必须已创建且该命令有当前行为指纹下通过证据**（否则阻断，不可豁免），目标从未创建也阻断；绝不变成绕过手段。
4. **35 补强**：升级记录改为结构化引用 `升级ID + 接受项键`；`acceptedItems` 只按**规范化精确键**匹配（ID/路径/标签精确、命名空间通配仅显式、通配仅 `*`/`全部`）；`escalationAcceptsText` 与 `acceptsScopePath` 合并为 `src/escalation-match.ts` 单一匹配器；错误信息列出**可接受键清单**与示例；彻底删除 `decision` 正文与子串口径；测试计划/报告/约束继承/设计/评审/文件接受/smoke 接受全部走同一匹配器。
5. **29 补强**：初始化（新建/已有仓库显式 opt-in）即从 `DELIVERABLE_IGNORE_PATTERNS` 单一来源生成过程文档/证据目录忽略规则模板并写入 `.git/info/exclude`；新增**规则收紧一次性迁移**（`req_scaffold({mode:"migrate-ignore", apply:true, confirm:true})`，追加忽略规则 + `git rm --cached` 保留本地文件 + 一次性清理提交指引 + 验收命令），不改写历史 blob；`req_doctor({full:true})` 只读输出全仓索引/规则漂移明细；门禁/审计错误统一附可复制清理命令块。

所有新增行为对旧 state/旧交付件保持 legacy 兼容；新增错误码在 OPT-02 体系内登记；不在本设计内改实现/测试源码。

---

## 1. 背景、目标、非目标与原则

### 1.1 背景与逐条核对结论

用户提出的 6 条意见中，前 2 条已在现有 TODO/设计中有明确承接（核对见 §1.3），本轮只做说明、不新增条目；其余 4 条存在「已部分覆盖但不完整」或「完全未覆盖」，需要新增/补强：

| # | 用户意见摘要 | 现有覆盖 | 结论 |
|---|---|---|---|
| 1 | 机器校验协议对作者不可见，格式类返工并触发全量重验 | TODO 88～90 + 90 变体、91；设计 `author-visible-protocol-design` | **已覆盖，不重复新增**（回复/备注说明） |
| 2 | 代码指纹与验证证据强绑定，非行为变更触发全量重验 | TODO 91（含 91 行为/测试/文档三指纹与槽位矩阵）；同一设计 §3.6 | **已覆盖，不重复新增** |
| 3 | 真实渲染证据的时效绑定与人工回填缺少预置交接 | 第 3 项（smoke 基础）、85（逐 UI 元素）、91（指纹拆分）只是部分相关；**无交接请求、无能力探测、无证据导入、无断言分层** | **新增 TODO 92** |
| 4 | 验证命令可执行性校验不覆盖常见 shell/应用别名，失败反馈笼统 | 第 90c（命令文法/包装器，静态）、第 32（基线槽位）、第 9 项 IMP-0027（命令自检仅存在性） | **新增 TODO 93**（在 90c 之上扩展解析反馈/探针/脚本约定） |
| 5 | 基线阶段对「本需求才产出的验证目标」必然失败缺少建模 | 第 9 项 IMP-0027、第 32、第 94 相关；现状只有事后按命令名 `baselineExpectedFailures` 标注 | **新增 TODO 94** |
| 6 | 升级记录引用与接受清单匹配依赖自由文本，校验口径不一致 | 第 35 项（P0，E8+N3+A5.5）已有核心匹配目标，但结构化引用字段/精确键/一致口径/可接受键清单未细化 | **补充到第 35 项**（不另设编号） |
| 7 | 过程产物入库边界缺少初始化约束，规则收紧后需一次性索引清理 | 第 29 项（OPT-11）、第 13 项、第 36 项部分覆盖；忽略模板、一次性迁移、统一清理命令未细化 | **补充到第 29 项**（可交叉引用 13/36，不另设编号） |

> 注：用户意见编号在本表按条目标注；实际的 6 条意见对应上表 #1/#2（已覆盖）、#3/#4/#5（新增 92/93/94）、#6/#7（补强 35/29）。

### 1.2 目标

1. 让「没有浏览器/没有外部会话」不再等于「卡在门禁等人工」：插件主动预置可复制交接清单、自动生成待真人接受的降级草稿、明确哪些断言必须真实浏览器、哪些可以前移为自动测试。
2. 让验证命令的失败在**配置阶段**就能被理解并修复：解析别名与包装器、给出已尝试路径与候选、可安全探测是否真的可执行、模板与脚手架不再绑定具体 shell。
3. 让基线的「新目标尚不存在」成为显式建模：自动延后、自动分诊，最终验证自动切回必过；不放宽任何最终门禁。
4. 让「真人接受了什么」不再依赖自由文本：结构化升级引用 + 精确键 + 单一匹配器 + 可接受键清单。
5. 让过程产物入库边界在初始化就生效，并在规则收紧时提供一次性的、可验收的索引清理路径。

### 1.3 非目标（明确不做）

- 不自动安装浏览器/依赖/工具链（不下载、不静默 `npm install`、不启动重型工具）。
- 不自动接受/豁免任何风险：`smoke:browser`、未覆盖项、人工走查等仍只能由真人通过 `req_escalate(action="resolve", acceptedItems=[...])` 明确接受；作者（developer/tester/reviewer）自接受无效。
- 不把外部证据提升为「插件已验证」：导入证据在模型与展示中始终标记为 `source: "external-refresh"` / `human-attested`；插件只做协议、请求、行为指纹与来源校验，不做密码学证明。
- 不允许用「deferred 基线」绕过最终验证：目标不存在仅影响基线阶段；最终验证目标必须存在且当前证据通过。
- 不重写 TODO 90 的词法/包装器规则、91 的指纹/槽位算法、85 的 HTML 重算/逐 UI 元素协议、OPT-07 的适配器/脚手架、OPT-11 的 `planScaffold`/`detectProject`、OPT-12 的路径安全/脱敏、13/36 的交付物审计语义；只在其上增加本设计的薄层。
- 不改 `.gitignore`（沿用第 13/29 项原则：只写本地 `.git/info/exclude`）；不改写 git 历史。
- 不运行完整验证命令作为「探针」；探针仅限只读轻量的 `--version`/`--help`/`ver` 类调用，带超时。
- 不把 `targeted` 槽位纳入基线后置模型（它本不进入基线，见 §4.3）。
- 不改变 `req_escalate` 的真人裁决语义（`requirementAction` 仍只由结构化字段驱动）。

### 1.4 设计原则

1. **单一来源**：接受键匹配只有 `src/escalation-match.ts` 一套；命令文法和解析只有 `command-grammar`（90c）+ `command-resolve` 一条链；忽略规则只有 `deliverables.ts` 一张表；新增错误码统一进 OPT-02 的 `ISSUE_CODES`；模板/简报/检查项/工具描述由同一常量/生成物渲染（OPT-03）。
2. **fail-closed**：解析失败/协议不符/请求过期/指纹不符/目标缺失一律阻断或拒收，不猜、不静默降级。
3. **显式优于推断**：后置基线、外部证据、可接受键、别名目标全部要声明；未声明时走旧行为并在错误里给示例，不自动猜测。
4. **legacy 兼容**：旧 state、旧证据、旧交付件、旧测试输出保持行为不变；新机制只对新输入/新需求生效，或用可选字段缺省表示 legacy。
5. **信任边界显式**：外部证据＝真人/外部会话在插件之外执行后的声明；主控转录、作者不可自证；所有展示带来源标签。
6. **安全底线不放松**：命令解析复用 90c 的注入拦截；证据导入路径走 OPT-12 `resolveInside`；不执行来自证据文件的任意内容。

---

## 2. 现状核对（真实文件/函数/行号）

> 行号以 2026-12-18 当前仓库为准；行号漂移时以函数名为准。

### 2.1 外部渲染证据与 smoke 现状（对应 TODO 92）

| 事实 | 位置 | 说明 |
|---|---|---|
| 浏览器接受项常量 | `src/smoke.ts:23` | `SMOKE_BROWSER_ACCEPT_ITEM = "smoke:browser"` |
| 需 smoke 的阶段 | `src/smoke.ts:26-32` | `development`/`code_review`/`test_code_review`/`testing`/`ga_analysis` |
| 日志解析 | `src/smoke.ts:50-67`（`outputPortion`）、`:70-145`（`analyzeSmokeLog`） | 只认大写标记；`SMOKE_HTTP_OK`/`SMOKE_ASSET_OK`/`SMOKE_ASSETS_OK`/`SMOKE_BROWSER_OK`；`hasBrowser` 仅看至少一条合法浏览器行 |
| 需求判定 | `src/smoke.ts:148-157`（`isFrontendAssetPath`）、`:181-209`（`smokeRequirement`） | 界面声明/关键词、设计交付文件、base 以来 diff 含前端资源 |
| 门禁阻断 | `src/smoke.ts:215-270`（`smokeEvidenceBlockers`） | 取最新非 baseline smoke 证据；要求 `exitCode===0`、`fingerprint === codeFingerprint`、日志合格；无浏览器行时要求存在 `resolved` 且 `acceptedItems` 接受 `smoke:browser` 的升级（`:258-269`） |
| 无浏览器提示 | `src/smoke.ts:224-228/264-268` | **只有错误文案**：让主控 `req_config(commands={smoke})` 后 `req_verify`，或 `req_escalate` 接受风险；无请求对象、无命令、无环境变量、无期望输出样例、无到期规则 |
| 能力探测 | `grep` 全仓无浏览器/Playwright/Chrome 探测 | 不存在 `detectCapabilities`；没有「本机是否有浏览器」的结论/理由；`smokeEvidenceBlockers` 对无浏览器与有浏览器但没跑之分不区分 |
| 证据模型 | `src/types.ts:200-218` | `Evidence{id,kind,command,exitCode,durationMs,at,logPath,logHash,fingerprint,baseline,summary,scope?,targets?,defectId?}`；**无来源/外部/执行者/环境/协议版本/请求绑定字段** |
| 执行入口 | `src/service/dev.ts:92-159`（`runConfiguredCommands`） | 在插件进程内运行配置命令；结束后算 `codeFingerprint`，写日志到 `.requirements/<id>/evidence/EV-xxx-<kind>.log`；evidence 只由 `req_verify` 产生 |
| `req_verify` | `src/service/dev.ts:304-409` | 角色限 developer/tester、阶段限 `VERIFY_STAGES`；不支持导入外部证据；`targeted` 与全局命令分支 |
| 主控状态/简报 | `src/service/common.ts:115-207`（`statusText`）、`:374-575`（`briefText`） | 有证据列表与下一步，但没有「外部证据交接请求」区；brief 只给文字要求 |
| 工具 schema | `index.js:358-380`（`req_config`）、`:543-555`（`req_dev_start`）、`:557-568`（`req_verify`） | 无 smoke 环境/URL/端口/浏览器路径配置，无证据导入工具 |
| 交付物分类 | `src/deliverables.ts:83-215`、`src/git.ts:182-189` | 证据目录 `**/evidence/**` 排除出指纹；`.requirements/**` 属过程产物，不在代码指纹内 |
| 要求本身 | `TODO.md` 第 3、85 项 | 第 3 项已落地 smoke 三层协议；第 85 项（M4）将补 HTML 重算与逐 UI 元素；都**没有**「证据刷新交接」「能力探测」「外部证据导入」「无浏览器层断言前移」 |

**结论**：92 的缺口成立，且与第 3/85 项不重叠——3/85 解决「smoke 证据怎么算合格」，92 解决「拿不到浏览器证据时如何主动预置交接、如何合法导入外部会话证据、如何减少对人工会话的依赖」。现状证据以 `fingerprint`（整个仓库 `codeFingerprint`）绑定，文档/AGENTS 改动也会使 smoke 过期（91 将拆分为 `behavior` 槽位；92 按 91 的槽位语义绑定，未落地 91 时退化为 `codeFingerprint`）。

### 2.2 验证命令可执行性校验现状（对应 TODO 93）

| 事实 | 位置 | 说明 |
|---|---|---|
| 命令槽位 | `src/config-check.ts:13-28` | `build/unit/functional/lint/nfr/smoke/targeted`；必需槽位 `build/unit/functional` |
| shell 内建白名单 | `src/config-check.ts:31-47` | `echo/cd/set/...` 不要求文件存在 |
| 可执行头提取 | `src/config-check.ts:49-62` | `firstCommandToken`、`executableHead`（跳过 `VAR=value` 前缀）；**只取第一个 token，不识别引号内路径、不识别 `&`、不识别包装器链** |
| 可执行存在性 | `src/config-check.ts:64-89`（`hasExecutableOnPath`） | 仅 `existsSync` 检查：带 `/` `\` 或盘符按 `cwd` 解析；否则遍历 `PATH` × `PATHEXT`；**无别名替换、无常见安装位置、无 WindowsApps 别名说明、不判断是否真的可执行** |
| 单命令校验 | `src/config-check.ts:95-141`（`validateVerificationCommand`） | 检查槽位/空/控制字符/操作符开头/引号配对/命令名存在/`$` 展开；失败只报 `可执行工具不存在或不可解析：<head>（请确认已在 PATH 中或改用可执行路径）`（`:135-139`），**无已尝试路径、无候选、无修复示例、无协议引用** |
| 批量校验 | `src/config-check.ts:144-156` | 逐命令累加 |
| 自动探测 | `src/service/create.ts:51-90`（`autoDetectCommands`） | 输出 `npm run ...` / `pytest` / `go build` / `cargo` / `mvn` / `make`；不含 shell 路径（但 Python 走 `pytest` 而非 `python -m`，别名解析未覆盖） |
| 配置入口 | `src/service/create.ts:237-273`（`configureCommands`） | 先写 state 再对**本次输入**校验（作者视图 §1.5 指出应为先校验后写）；无试运行/探针 |
| 开发启动自检 | `src/service/dev.ts:195-209` | 合并 `missingRequiredCommands` 与 `validateVerificationCommands` 一次报出；失败写 `baselineTriage.configOk=false` 并抛错 |
| 实际执行 | `src/shell-run.ts:25-82`（`directRunner`，`spawn(command,{shell:true})`）、`src/service/dev.ts:47-53`（`runShell`） | 依赖宿主 shell 执行完整字符串；本设计不改执行语义，只改解析/反馈/探针 |
| 模板/脚手架约定 | `TODO.md` 第 29 项（OPT-11）、第 10/25 项（OPT-07 smoke 脚手架） | OPT-11 计划生成 `build/build.ps1`/`build/build.sh`；尚无「配置命令与生成脚本不得硬编码具体 shell 名」的检查/约定 |
| 对照 TODO 90c | `TODO.md:1155-1166`；设计 `author-visible-protocol-design` §3.5 | 90c 已计划命令词法/包装器本体解析/本地脚本与 `package.json` scripts 存在性/注入安全——**93 建立在它之上**，不另造词法，只补别名/候选/反馈/探针/脚本约定 |

**问题成立**：当前「可解析」只是「首 token 的文件在 PATH 或路径上存在」；标签有引号/空格/元字符、包装器、shell 别名时容易误报或漏报；失败信息无法指导修复；无法区分「工具在但它跑不起来」。

### 2.3 基线阶段现状（对应 TODO 94）

| 事实 | 位置 | 说明 |
|---|---|---|
| 基线执行 | `src/service/dev.ts:161-274`（`startDevelopment`） | 自检通过 → 切分支 → 遍历 `Object.keys(state.config.commands)`（`:222-223`）**全部**跑基线（`:223` 调用 `runConfiguredCommands(state, commands, true)`） |
| 预期失败标注 | `src/service/dev.ts:216-237` | `baselineExpectedFailures`/`baselineReason` 是**事后按命令名**标注；`failures[]` 记录 `{name, exitCode, expected, reason?}`；`completed = failures.every(expected)`（`:237`） |
| 状态模型 | `src/types.ts:326-345` | `BaselineFailure`/`BaselineTriage{completed, configOk, failures, reason?, triagedAt?}`；**无 deferred/后置目标字段** |
| 门禁 | `src/gates.ts:408-425` | `development`：无 triage → 阻断；`configOk=false` → 阻断；`!completed` → 阻断并提示用 `baselineExpectedFailures` 重新开始 |
| 工具 schema | `index.js:543-555` | `req_dev_start({baselineExpectedFailures, baselineReason})`，无后置声明 |
| 角色提示 | `src/constants.ts`（`STAGE_BRIEFS`：`src/constants.ts:1718/1744` 附近）、`roles.js:243/248`、`src/service/common.ts:440` | 只写「运行基线并记录分诊」「失败须用 baselineExpectedFailures 标注」，**未提示**可声明后置目标；作者遇到「新测试在基线还不存在」必然失败→重试循环 |
| 与 32 的关系 | `TODO.md:402-410` | 32 将把基线收敛到安全槽位白名单（至少 build/unit/functional），`targeted`/`smoke`/`nfr` 不默认进入基线；94 的 deferred 语义须在该白名单之上定义（见 §4.3.1） |
| 与 9/IMP-0027 的关系 | `TODO.md:173` | 9 已落地自检/预期失败标注；94 是「基线前目标存在性」的补充，不替代 9 |

**问题成立**：基线必然失败的不只是「工具坏了/已知历史失败」，还包括「本需求才创建的测试/脚本/产物」。当前模型用 `expected` 把这类失败与真实失败混在一起，导致（a）作者需要先失败再手工标注；（b）expected=true 的命令在最终验证时可能永远不再被要求；（c）没有记录目标应该被创建这件事。

### 2.4 升级记录引用与接受匹配现状（对应 TODO 35 补强）

| 事实 | 位置 | 说明 |
|---|---|---|
| 接受文本匹配 | `src/validation.ts:2265-2296`（`normalizeAcceptanceText`/`escalationAcceptsText`） | `acceptedItems` 每项与目标文本**双向子串**（`target.includes(item) || item.includes(target)`）；`TC-001` 接受 `TC-0010`；`*`/`全部` 作为通配 |
| 范围路径接受 | `src/review-scope.ts:170-180`（`acceptsScopePath`） | **另一套独立实现**：`item.trim() === "scope:<file>" || "scope:*" || "*" || "全部"`；与 `escalationAcceptsText` 规则不一致（A5.5） |
| 待定约束 | `src/validation.ts:1153-1174`（`escalationDisposesPendingConstraint`）、`:1253-1257` | 先用 `escalationAcceptsText`，再回退到 `decision` 自由文本**双向子串**（「拒绝待定约束A」也放行）；`source.includes("ESC-")` 只要含字符串即可，不绑定实际接受的 ESC（E8） |
| 未覆盖/未自动化条目 | `src/validation.ts:3004-3062` | 表列 `条目 | 类别/原因 | 升级ID | 接受结论`（`:3014`）；升级 ID 从 `升级ID` 单元格正则提取（`escalationIdsIn`，`:2306-2308`）；匹配用**整行条目文本** `checkAcceptedEscalation(state, id, [item], ...)`（`:3048`）；接受后还按 `item.includes(tc)` 推 TC（`:3056`） |
| 计划 vs 实际 | `src/validation.ts:3093-3173` | `升级ID` 单元格提取；TC 未执行必须被 `escalationAcceptsText(escalation, tc)` 接受（`:3059`/`:3173` 附近） |
| 风险行 | `src/validation.ts:2336-2365`（`checkRiskEscalationLine`）、`:2909`（测试计划）、`:3189`（测试报告） | 任何命中风险关键词的**整行**都必须带已 resolved 且「接受该整行」的升级；`escalationAcceptsText(escalation, line)` 对整行做双向子串 → 接受「人工走查」即可顺带匹配一大段正文；正文措辞会改变是否通过 |
| 交付文件接受 | `src/reconcile.ts:79-96` | 以 `file:<path>` 通过 `escalationAcceptsText` 匹配 |
| smoke 浏览器接受 | `src/smoke.ts:258-269` | 以 `smoke:browser` 通过 `escalationAcceptsText` 匹配 |
| 约束继承来源 | `src/validation.ts:1210-1260` | 来源列只要求 `source.includes("ESC-")`；`rowText = constraint + source` 参与匹配 |
| 保存接受项 | `src/service/ga.ts:197-311`（`escalateAction`） | `acceptedItems` 去空白、去重后**原样**存字符串数组（`:259-270`），无规范化/键校验；响应只回显列表 |
| 工具 schema | `index.js:598-625`（`req_escalate`） | `acceptedItems` 描述为自由条目（如 `TC-002`、`UI-001`、`人工走查`） |
| 评审材料展示 | `src/service/review-input.ts:303-311` | 已 resolutions 的表格展示「明确接受的条目」；未提供可接受键清单/提示 |
| 模板 | `src/constants.ts:1137-1147`（测试报告 §7/§8 表）、约束表 `:654-663/782-789/1363-1370` | 只有 `升级ID`，没有 `接受项键` 列；风险行无结构化引用语法 |
| 相关设计 | `TODO.md:432-440`（35 项）、`TODO.md:605-623`（50 项）、`TODO.md:724`（58 项） | 35 已确定「统一匹配器/精确 ID/去除 decision 自由文本」方向；本补强把「结构化引用字段 + 精确接受键 + 跨交付件一致口径 + 可接受键清单」落细，不改变 50/58 语义 |

**问题成立**：根因不是「匹配器少一个函数」，而是**接受项在文档中没有结构化表示**，校验器只能拿整行/整段正文去猜；且两条实现口径不同。补强后「引用」与「接受清单」都用明确的 `ESC-xxx + key` 表达，匹配器单源。

### 2.5 过程产物忽略与清理现状（对应 TODO 29 补强）

| 事实 | 位置 | 说明 |
|---|---|---|
| 规则表单一来源 | `src/deliverables.ts:83-215` | 过程产物（`.requirements/`、`docs/REQ-*/`、`state.json`/`events.jsonl`、`**/evidence/**`、`test-results/`、`coverage/`、缓存、日志）与结果产物（`dist/`、嵌套 `build/`、二进制/归档）；`:218-225` 导出 `DELIVERABLE_PATHSPEC_EXCLUDES` 与 `DELIVERABLE_IGNORE_PATTERNS` |
| 忽略写入范围 | `src/git.ts:72-82`（`excludeWorkspaceOutputs`，**未导出**）、`:139-170`（`ensureGitWorkspace`） | 只在**无 HEAD**（新仓库/新初始化）时写入 `.git/info/exclude`；`:145` 已有 HEAD 直接返回 → **已有仓库不会获得忽略规则**（29 原始问题） |
| 忽略内容 | `src/git.ts:76-81` | 从 `DELIVERABLE_IGNORE_PATTERNS` 追加**缺失**模式；不改 `.gitignore`；**不分组、不说明**；无「初始化模板」输出 |
| 审计 | `src/git.ts:395-464`（`auditGitDeliverables`） | 审计 `base..HEAD` 改动 + `git ls-files` 全量索引；命中禁止路径 → blocker，文案已含 `git rm --cached <file>` 与「历史不自动改写」（`:446-450`）；**无统一清理命令块、无忽略规则漂移提示** |
| 门禁 | `src/gates.ts:272-282`（`deliverableAuditGate`） | 在 `development`/`code_review`/`test_code_review`/`testing`/`ga_analysis`/`ga` 调用 `auditGitDeliverables(codeDir, baseCommit)`（`:276`）；36 项已计划改为默认只审计本需求 diff、全仓由 `req_doctor --full` |
| 自检 | `index.js:699-703`、`:827-880`（`doctorText`） | 只输出环境/配置摘要；无 `full` 参数、无 git 索引/忽略漂移/清理命令 |
| 一次性清理入口 | 无 | 无 `req_scaffold`（29/OPT-11 待实施）、无 `migrate-ignore` 命令、文档化流程缺失 |
| 过程文档边界 | `src/docsync.ts:259-306`（`commitRequirementDocs` 默认不提交 `docs/REQ-*`）、`TODO.md:465-470`（39 项） | `docs/REQ-*` 永不入库；但初始化时没有把「需求文档副本/证据目录」作为模板明确写出 |
| 相关设计 | `TODO.md:140-150`（13）、`:369-377`（29）、`:442-449`（36）、`:465-470`（39） | 13 已有分类器/审计/忽略；29 已规划 `appendWorkspaceExcludes` 与已有仓库安全忽略；36 明确 `req_doctor --full`；本补强补齐「初始化模板 + 一次性迁移 + 统一可复制清理命令」的细节，不另设条目 |

**问题成立**：规则表本身已较完整，缺的是（a）初始化即让用户看到「哪些是过程文档/证据目录、它们被忽略」的模板/输出；（b）已有仓库/规则收紧后的索引清理是**手动、分散**的，没有一次性的、可验收的路径；（c）门禁错误没有统一附可复制清理命令块（13 的 `git rm --cached` 只有单条，缺「追加忽略 + 批量 + 校验」闭环）。

---

## 3. 统一基础模型（先定义一次，各条目复用）

### 3.1 证据刷新请求与外部证据模型（92）

```ts
// src/types.ts（追加，全部可选以兼容旧 state）
export type ExternalEvidenceKind = "smoke" | "smoke-browser";

export interface EvidenceRefreshRequest {
  requestId: string;                 // EVREQ-NNN（需求内单调递增）
  requirementId: string;
  kind: "browser-render";
  reason: string;                    // 无浏览器能力 / 当前行为指纹无有效浏览器证据 / 环境变化 / 外部会话刷新
  requiredByStages: Stage[];         // 默认 SMOKE_GATE_STAGES（smoke.ts:26-32）
  behaviorFingerprint: string;       // TODO 91 的 behavior 槽位指纹；未落地 91 时为 codeFingerprint
  fingerprintMode: "slots" | "legacy";
  protocolVersion: string;           // 如 smoke.log@1.0；由 smoke 协议注册表（88）单一来源
  expectedOutputProtocol: {
    id: string;                      // "smoke.log"
    version: string;
    requiredMarkers: string[];       // SMOKE_HTTP_OK / SMOKE_ASSET_OK / SMOKE_ASSETS_OK
    browserMarkers: string[];        // SMOKE_BROWSER_OK（+ M4 的 SMOKE_UI_OK）
    example: string;                 // 整段可复制样例（由协议渲染，不手抄）
  };
  commands: EvidenceRefreshCommand[];
  expectedExitCode: 0;
  missingConfig?: string[];          // 如 ["smoke 命令未配置", "smokeSettings.url 未配置"]；非空时同时给 req_config 示例
  environmentHash?: string;          // 发起环境 capabilityDigest，仅记录/提示，不作为跨机拒收条件
  expiryRule: {
    kind: "behavior-fingerprint+protocol";
    note: string;                    // 行为指纹或协议版本变化即失效；文档/测试变化不失效（91 槽位）
    validUntil?: string;             // 可选时间上限；默认不设（避免空闲后被迫重跑）
  };
  createdAt: string;
  createdBy: "plugin";
  status: "open" | "satisfied" | "expired" | "superseded" | "accepted-risk";
  satisfiedBy?: string[];            // 导入后产生的 EV-xxx
  satisfiedAt?: string;
  expiredAt?: string;
  supersededBy?: string;
  updatedAt: string;
}

export interface EvidenceRefreshCommand {
  id: "start" | "run" | "verify" | "import";
  purpose: string;
  shell: "powershell" | "pwsh" | "cmd" | "bash" | "sh" | "node";
  cwd: string;                       // 绝对/仓库相对；复制即用
  env: Record<string, string>;       // SMOKE_URL / SMOKE_PORT / BROWSER_PATH / SMOKE_INTERACTION_SELECTOR 等
  command: string;                   // 完整命令行（不含占位符；未配置项在 missingConfig 中列出）
  expectedExitCode: number;
  expectedOutput?: string;           // 期望输出的标记摘要
}

// Evidence 追加字段（合并到同一 Evidence 接口，不建第二模型；与 51/58/59/64/83/85/86/91 字段共存）
export interface ExternalEvidenceMeta {
  requestId: string;
  kind: ExternalEvidenceKind;
  source: "external-refresh";
  trust: "human-attested";           // 插件不做密码学证明；仅记录真人/主控转录
  operator?: string;                 // 外部会话执行者/会话标识
  importedBy: string;                // 仅主控
  importedAt: string;
  protocolVersion: string;
  behaviorFingerprint: string;
  fingerprintMode: "slots" | "legacy";
  originalFileName?: string;
  sourceHash: string;                // 导入文件的 sha256（导入前）
  environment?: {
    platform?: string;
    browser?: string;
    browserVersion?: string;
    host?: string;
  };
  environmentHash?: string;
  headAtImport?: string;
  warnings?: string[];               // 环境哈希不一致等
}
// Evidence 追加：source?: "configured-command" | "external-refresh"; external?: ExternalEvidenceMeta;
// kind 允许 "smoke-browser"（仅外部导入的浏览器补充证据）
```

**降级草稿模型（不自动接受）**：

```ts
export interface EvidenceGapDraft {
  id: string;                        // GAP-NNN
  key: string;                       // "smoke:browser"（与 acceptedItems 键同源）
  kind: "smoke:browser";
  reason: string;                    // 如 "未探测到可用浏览器（已尝试 …）"
  impact: string;                    // 真实渲染/几何/视觉/交互未经本机自动验证
  coveredBy: string[];               // 已由无浏览器层覆盖的验证（smoke HTTP/资源/UI DOM、functional 等）
  affectedStages: Stage[];
  suggestedAcceptedItems: string[];  // ["smoke:browser"]
  escalationDraft: { topic: string; context: string; options: string[] };
  requestId?: string;                // 关联 EvidenceRefreshRequest
  status: "open" | "accepted" | "resolved";
  escalationId?: string;             // 与真人 resolved 升级关联后回填
  createdAt: string;
  capabilityDigest: string;
}
```

### 3.2 环境能力模型（92）

```ts
export interface CapabilityReport {
  probedAt: string;
  signature: string;                 // sha256(platform + PATH + smokeSettings.browserPath/url/port + env BROWSER_PATH...)
  platform: NodeJS.Platform;
  browser: {
    available: boolean;
    name?: "chrome" | "msedge" | "chromium" | "playwright";
    path?: string;
    version?: string;
    source: "config" | "playwright" | "path" | "well-known" | "none";
    tried: string[];                 // 已尝试候选（绝对路径/PATH 名）
    reason: string;                  // 找不到的原因（可读）
  };
  tools: {
    node: { available: boolean; version?: string };
    npm?: { available: boolean; version?: string };
    npx?: { available: boolean; version?: string };
    python?: { available: boolean; version?: string; alias?: "python" | "python3" | "py" };
  };
  warnings: string[];
}

// src/capabilities.ts
export function detectCapabilities(input: {
  codeDir: string;
  smokeSettings?: SmokeSettings;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  refresh?: boolean;
}): CapabilityReport;
export function capabilityDigest(report: CapabilityReport): string;
export function buildEvidenceGapDrafts(report: CapabilityReport, state: RequirementState): EvidenceGapDraft[];
```

探测只做「存在性 + 轻量 `--version`（2s 超时）」；**不安装、不下载、不启动浏览器窗口/无头进程**；`tried` 全部记录；结果按 `signature` 缓存于 `state.capabilities`（`req_config` 改 smoke 设置/`req_dev_start`/`req_brief` 时若签名变化则重探）。探测器的可执行解析复用 93 的 `resolveCommand`（§3.3），不另写 PATH 查找。

### 3.3 命令解析模型（93）

```ts
// src/command-resolve.ts —— 构建在 src/command-grammar.ts（TODO 90c，协议 P-04）之上；不另写词法/注入规则
export interface ResolvedCommandHead {
  raw: string;                       // 作者写的可执行头（含引号）
  name: string;                      // 去引号/去路径后的可执行名
  resolvedPath?: string;             // 解析到的绝对路径
  resolution: "absolute" | "relative" | "path" | "alias" | "windows-app-alias" | "wrapper" | "builtin";
  aliasOf?: string;                  // 如 alias "python" → "python3"
  wrapperChain: Array<{
    name: string;                    // npx / npm exec / pnpm dlx / pwsh / python -m / uv run ...
    resolvedPath?: string;
    target?: string;                 // 包装器目标：本地脚本/包名/script 名/模块名
    targetExists?: boolean;          // 本地脚本/package.json script 的静态检查结果
  }>;
  candidatesTried: string[];         // 全部尝试过的路径（PATH 目录 × 扩展名、常见安装位置、别名候选）
  candidatesSuggested?: string[];    // 修复建议候选（如 python -m pytest / "C:\...\pytest.exe"）
}
export interface CommandResolutionIssue {
  code: string;                      // ERR-EXEC-001.. / 90c 的 ERR-PROTO-030 词法错误
  severity: "error" | "warning";
  message: string;
  detail?: {
    rawCommand: string;
    parsedHead?: string;
    resolvedPath?: string;
    tried?: string[];
    candidates?: string[];
    sample?: string;
    protocol?: string;               // "verify.commands@1.0"
  };
}
export interface CommandResolution {
  ok: boolean;
  commandLine: string;
  cwd: string;
  head?: ResolvedCommandHead;
  errors: CommandResolutionIssue[];
  warnings: CommandResolutionIssue[];
}
export function resolveCommand(command: string, options: {
  cwd: string;                       // codeDir
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  deps?: { commandGrammar?: typeof import("./command-grammar.js") }; // 可注入 90c 词法
}): CommandResolution;
```

**别名/包装器表（单一来源，`src/command-resolve.ts`）** 见 §4.2.1；90c 的协议 P-04 文档由同一表生成示例。

### 3.4 基线后置目标模型（94）

```ts
// src/types.ts（追加）
export interface DeferredBaselineTarget {
  /** 基线可延后的槽位（由 32 的白名单决定；targeted 不接受声明） */
  command: string;
  /** 本需求将创建的仓库相对路径（文件/目录/脚本/产物），至少 1 项且全部不存在才自动延后 */
  targets: string[];
  /** 为何本需求才创建这些目标（非空，≤200 字） */
  reason: string;
  /** 来源条目：REQ/FP/MOD/任务引用（可选） */
  createdBy?: string;
}

export interface DeferredBaselineRecord extends DeferredBaselineTarget {
  status: "pending" | "created" | "verified" | "missing";
  missingTargetsAtBaseline: string[];
  declaredAt: string;
  promotedAt?: string;
  verifiedAt?: string;
  evidenceId?: string;
}

export interface BaselineTriage {
  completed: boolean;
  configOk: boolean;
  failures: BaselineFailure[];
  reason?: string;
  triagedAt?: string;
  /** 新增：后置基线条目（旧 state 缺省 = 无后置，行为不变） */
  deferred?: DeferredBaselineRecord[];
}

export interface RequirementConfig {
  commands: Record<string, string>;
  autoDetected: boolean;
  smokeSettings?: SmokeSettings;     // §4.1
  baselineDeferred?: DeferredBaselineTarget[]; // §4.3；也可在 req_dev_start 传入
}
export interface SmokeSettings {
  url?: string;
  port?: number;
  startCommand?: string;
  stopCommand?: string;
  readyTimeoutMs?: number;
  env?: Record<string, string>;
  browserPath?: string;
  browserChannel?: "chromium" | "chrome" | "msedge";
  interaction?: string;
}
```

`src/baseline-policy.ts`：

```ts
export function validateDeferredDeclarations(state: RequirementState, input: DeferredBaselineTarget[]):
  { ok: boolean; issues: string[]; normalized: DeferredBaselineTarget[] };
export function evaluateDeferredBaseline(state: RequirementState, opts: {
  currentFingerprints?: SlotFingerprints;   // 91；legacy 用 codeFingerprint
  existingBaselineSlots: string[];          // 32 的白名单/显式选择
}): {
  records: DeferredBaselineRecord[];        // 含实时 status 推导
  skippedCommands: string[];                // 基线时跳过的命令
  blockers: string[];                       // 目标缺失/未验证/证据缺失
};
export function syncDeferredBaseline(state: RequirementState, now: string): void; // 只在服务层 mutation 中调用
```

### 3.5 升级结构化引用与接受键模型（35 补强）

```ts
// src/escalation-match.ts（新文件；validation.ts 的 escalationAcceptsText 变为兼容包装）
export type AcceptanceKeyKind = "id" | "namespace" | "label" | "wildcard";
export interface AcceptanceKey {
  raw: string;
  canonical: string;
  kind: AcceptanceKeyKind;
}
export interface EscalationRef {
  /** 单个升级引用；同一行/单元格有多个升级时用 EscalationRef[] */
  escalationId: string;              // ESC-NNN
  /** 该升级被引用的接受项键（canonical，非空；来自 接受项键 列/内联标注/legacy 推导） */
  keys: string[];
  raw?: string;                      // 原文，审计用
}
export function canonicalAcceptanceKey(item: string): AcceptanceKey | undefined;
export function canonicalAcceptanceKeys(items: string[]): AcceptanceKey[];
export function parseEscalationRef(text: string): { escalationIds: string[]; keys: string[] };
export function splitEscalationRefs(text: string): EscalationRef[]; // ID ↔ 键 的成对视图（行内多 ESC、表格多值）
export function escalationAcceptsKey(escalation: Escalation | undefined, key: string): boolean;
export function escalationAcceptsKeys(escalation: Escalation | undefined, keys: string[]): boolean;
export function escalationAcceptsText(escalation: Escalation | undefined, text: string): boolean; // 兼容：由 text 推导 keys，不做子串
export function describeAcceptableKeys(escalation: Escalation | undefined, expected: string[]): string;
```

**文档结构化引用语法（跨交付件统一）**：
- 表格列：`升级ID | 接受项键`（新增列；`升级ID` 可多值 `ESC-001, ESC-002`；`接受项键` 可多值用 `、`/`,` 分隔）。例如：
  `| TC-007 | 未自动化 | ESC-002 | TC-007、UI-003 | 真人接受：… |`
- 约束继承：约束表新增第 4 列 `接受项键`；`来源/依据` 列仍须含 `ESC-NNN`；键默认是约束文本规范化标签，也可写显式键。
- 正文风险行：以 `接受项键：<key1>、<key2>` 标注（或 `ESC-001[TC-007]` 紧凑写法）；同一行可引用多个 ESC，要求每个键至少被其中一个已 resolved 的升级接受。
- 旧文档/旧测试：`接受项键` 列缺失时从「条目/约束文本/行内 ID 与命名空间 token」推导键（精确匹配，不再子串），并给 warning；`state.escalationRefMode` 缺省 `legacy`，新需求写 `structured`（要求列存在且非空）。

**规范化规则（canonical）**：
1. trim；去反引号/加粗 `*`；合并内部空白；全角标点转半角；ASCII 小写。
2. ID：`^[A-Z]{2,6}-\d{2,4}$`（`TC-001`、`REQ-001`、`UI-001`、`NFR-001`、`SUP-001`、`ANG-01`、`Q-001` 等）→ `kind:"id"`；**只做相等比较，禁止子串**。
3. 命名空间键：`^[a-z][a-z0-9-]*:.+$`（`smoke:browser`、`file:<path>`、`scope:<path>`、`nfr:<id>`、`change-class:<...>`、`policy:<...>`）→ `kind:"namespace"`；路径部分统一 `/`、去 `./`、去尾斜线；`scope:*`/`file:*` 仅显式通配可用（`kind:"wildcard"` 的子类）；不做子串。
4. 通配：仅完整项 `*` 或 `全部` → `kind:"wildcard"`；其他位置出现的 `*` 不当通配（字面量）。
5. 其余 → `kind:"label"`：取规范化后全文（≥2 字符）；只做相等比较。
6. 空/全标点/仅 `-` 等无效项：`req_escalate(resolve)` 拒绝（`ERR-ESC-003`）或校验时忽略并 warning；不参与匹配。

### 3.6 忽略模板与迁移模型（29 补强）

```ts
// src/scaffold.ts（OPT-11 计划文件）+ src/git.ts 导出 appendWorkspaceExcludes
export interface IgnoreTemplateGroup {
  id: string;                        // 来自 DELIVERABLE_RULES[].id
  label: string;                     // 来自 rule.label
  patterns: string[];                // 来自 rule.ignore（不去重到组外）
  category: "process" | "output";
  examples: string[];                // 由 rule.globs 生成的示例路径
}
export function buildIgnoreTemplate(): { groups: IgnoreTemplateGroup[]; patterns: string[] };
export function appendWorkspaceExcludes(cwd: string, patterns?: string[]): { added: string[]; already: string[]; excludePath: string };
export interface IgnoreMigrationPlan {
  codeDir: string;
  excludePath: string;
  missingPatterns: string[];
  trackedForbidden: Array<{ path: string; category: "process" | "output"; label: string; rule: string }>;
  commands: { excludes: string; rmCached: string; commit: string; verify: string };
}
export function planIgnoreMigration(codeDir: string): IgnoreMigrationPlan;
export function applyIgnoreMigration(codeDir: string, opts: { confirm: boolean }): IgnoreMigrationPlan & { applied: string[]; removedFromIndex: string[] };
```

`buildIgnoreTemplate()` 只读 `DELIVERABLE_RULES`（`deliverables.ts:83-215`），不另存模式表；`DELIVERABLE_IGNORE_PATTERNS` 即 `patterns`。

### 3.7 模块清单、职责、行数预算与依赖方向

| 文件 | 职责 | 预计行数 | 依赖（只向下/同层） |
|---|---|---|---|
| `src/escalation-match.ts`（新） | 接受键规范化/解析/匹配/描述（35） | ~160 | `types.ts` |
| `src/command-resolve.ts`（新） | 命令解析、别名/包装器表、候选收集（93） | ~320 | `command-grammar.ts`(90c)、`config-check.ts` 旧表迁入、`deliverables.ts`（路径分类） |
| `src/command-probe.ts`（新） | 只读探针、结果缓存/格式化（93） | ~140 | `command-resolve.ts`、`shell-run` 不参与（独立 spawn，shell:false） |
| `src/capabilities.ts`（新） | 环境能力探测、降级草稿（92） | ~200 | `command-resolve.ts`、`util.ts` |
| `src/external-evidence.ts`（新） | 刷新请求生成/同步/过期、导入校验、命令渲染（92） | ~300 | `smoke.ts`、`git.ts`(change-fingerprint 91)、`capabilities.ts`、`escalation-match.ts`、`types.ts` |
| `src/baseline-policy.ts`（新） | deferred 声明校验/基线前检查/最终必过/同步（94） | ~260 | `types.ts`、`config-check.ts`、`gates.ts` 的槽位矩阵(91/59)、`util.ts` |
| `src/smoke.ts`（改） | 拆分 HTTP/资源与浏览器分析；跨 `smoke`/`smoke-browser` 证据选择；请求化阻断文案 | +80 | `external-evidence.ts` 只传数据（避免循环：external-evidence 导入 `smoke.ts` 的分析函数，smoke 不得反向 import 服务层） |
| `src/config-check.ts`（改） | 委托 `resolveCommand`、保留旧文案、补反馈 | ~120 | `command-resolve.ts` |
| `src/git.ts`（改） | 导出 `appendWorkspaceExcludes`（29/OPT-11）；审计文案共用清理指引 | +40 | `deliverables.ts` |
| `src/service/dev.ts`（改） | `startDevelopment` deferred 预检/跳过；`verify` 同步请求；新 `evidenceImport`（或 `src/service/evidence.ts`） | +150 | `external-evidence.ts`、`baseline-policy.ts` |
| `src/service/ga.ts`（改） | `escalateAction` 规范化接受键、校验、回显 | +30 | `escalation-match.ts` |
| `src/service/common.ts`（改） | `statusText`/`briefText` 展示请求/降级草稿/deferred/探测 | +80 | 只读 state + `external-evidence.ts` 的纯渲染 |
| `src/service/create.ts`（改） | `configureCommands` 先校验后写、`probe`、忽略提示 | +40 | `command-probe.ts` |
| `src/scaffold.ts`（OPT-11 新建） | 沿用 OPT-11；追加忽略模板/迁移（29） | OPT-11 + ~120 | `deliverables.ts`、`git.ts`、`command-resolve.ts` |
| `src/validation.ts`（改） | 委托 `escalation-match.ts`；表列/风险行/约束解析结构化引用 | 净减 | `escalation-match.ts` |
| `src/review-scope.ts`（改） | `acceptsScopePath` 委托统一匹配器 | -20 | `escalation-match.ts` |
| `src/reconcile.ts`（改） | `file:<path>` 经统一匹配器 | ±0 | `escalation-match.ts` |
| `src/constants.ts`（改） | 模板（接受项键列/验证分层/后置说明）、检查项、简报 | +80 | — |
| `roles.js`/`index.js`（改） | 角色指令、工具 schema/描述、doctor full | +60 | — |

**依赖方向**：`types/constants/util/deliverables` ← 纯函数模块（`escalation-match`/`command-grammar`/`command-resolve`/`command-probe`/`capabilities`/`baseline-policy`）← 领域（`smoke`/`external-evidence`/`git`/`validation`/`reconcile`/`gates`/`scaffold`）← `src/service/*` ← `index.js`。禁止纯函数模块 import 服务层；`src/smoke.ts` 不 import `src/external-evidence.ts`（由 `external-evidence` 消费 `smoke` 的解析函数；门禁层 `gates.ts` 再消费两者）。

### 3.8 新增/复用错误码（登记进 OPT-02 的 `ISSUE_CODES`，实施时按现有编号顺延）

| 码 | 文案摘要 | 来源 |
|---|---|---|
| `ERR-EXEC-001` | 可执行工具未解析（含已尝试路径/候选/修复示例） | 93 |
| `ERR-EXEC-002` | 包装器本体未解析 | 93 |
| `ERR-EXEC-003` | 包装器内本地脚本不存在 | 93 |
| `ERR-EXEC-004` | `package.json` script 不存在 | 93 |
| `ERR-EXEC-005` | shell/应用别名不可用（WindowsApps 别名未安装等） | 93 |
| `ERR-EXEC-010` | 探针失败（无法 spawn/不可执行） | 93 |
| `ERR-EXEC-011` | 探针超时/工具不支持 `--version`（best-effort，warning） | 93 |
| `ERR-EXEC-020` | 项目脚本/配置硬编码具体 shell 路径（warning；CR/TS 检查项可升级） | 93 |
| `ERR-EVEXT-001` | 刷新请求不存在/非 open/协议版本不符 | 92 |
| `ERR-EVEXT-002` | 请求的行为指纹与当前不一致（请求过期/源码已变） | 92 |
| `ERR-EVEXT-003` | 导入文件协议不合格（复用 `analyzeSmokeLog` 错误 + 该码） | 92 |
| `ERR-EVEXT-004` | 导入路径不安全/文件过大/不可读（复用 OPT-12 `SEC-001` 语义） | 92 |
| `ERR-EVEXT-005` | kind 与请求/证据不符（如用 `smoke-browser` 冒充 `smoke`） | 92 |
| `ERR-EVEXT-006` | 未探测到浏览器/无浏览器层不足（提示，非新门禁类型） | 92 |
| `ERR-BASE-001` | deferred 声明非法（槽位不可延后/targets 空/路径不安全/reason 空/目标已在基线存在） | 94 |
| `ERR-BASE-002` | deferred 目标在最终验证时仍未创建 | 94 |
| `ERR-BASE-003` | deferred 目标已创建但对应命令无当前指纹通过证据/失败 | 94 |
| `ERR-BASE-004` | deferred 命令被声明为非基线槽位（如 targeted） | 94 |
| `ERR-BASE-005` | 旧 state/legacy 携带 deferred 字段但未迁移（warning，按 legacy 处理） | 94 |
| `ERR-ESC-001` | 升级引用不存在/未 resolved | 35（沿用现有文案 + 码） |
| `ERR-ESC-002` | 缺少结构化 `接受项键`（enforced） | 35 |
| `ERR-ESC-003` | `acceptedItems` 含无效/空项 | 35 |
| `ERR-ESC-004` | 引用键未被该升级接受（附可接受键清单） | 35 |
| `ERR-IGN-001` | 初始化忽略规则写入失败/不可写 | 29 |
| `ERR-IGN-002` | `migrate-ignore` 未确认/非主控（权限） | 29 |
| `ERR-IGN-003` | 全仓索引仍有禁止入库产物（`req_doctor --full`） | 29/36 |

> 词法/注入错误仍用 TODO 90c 的 `ERR-PROTO-030`（`src/command-grammar.ts`），不另起重复码。`ERR-ESC-*` 若与现有 `validation` 文案冲突，按 OPT-02 登记时并入既有 ESC 域并保留旧文案子串。

### 3.9 事件清单（写入 `events.jsonl`，不进入 git）

| 事件 | 触发 | 载荷摘要 |
|---|---|---|
| `evidence.refresh.requested` | 新建 EVREQ | `{requestId, reason, behaviorFingerprint, fingerprintMode, requiredByStages}` |
| `evidence.refresh.superseded` | 指纹/协议变化重建 | `{requestId, supersededBy, behaviorFingerprint}` |
| `evidence.refresh.satisfied` | 导入成功 | `{requestId, evidenceId, kind, sourceHash}` |
| `evidence.refresh.import.rejected` | 导入被拒 | `{requestId?, code, reason}`（不写证据） |
| `evidence.capability.changed` | 能力签名/结果变化 | `{signature, browserAvailable, reason}` |
| `evidence.gap.created` | 降级草稿生成 | `{gapId, key, reason}` |
| `evidence.gap.accepted` | 真人 resolve 接受 `smoke:browser` | `{gapId, escalationId}` |
| `baseline.deferred.declared` | 声明后置目标 | `{command, targets, reason, missingAtBaseline}` |
| `baseline.deferred.promoted` | 目标创建/进入必过 | `{command, targets, status, evidenceId?}` |
| `baseline.deferred.missing` | 出口目标仍缺失 | `{command, targets, stage}` |
| `command.probe` | 探针执行 | `{slot?, executable, resolvedPath, result, version?}` |
| `escalation.accepted.items` | resolve 记录接受键 | `{escalationId, acceptedItems, canonicalKeys}` |
| `ignore.migrated` | 一次性迁移 | `{addedPatterns, removedFromIndex, deletedLocal:false}` |

## 4. 逐项设计

### 4.1 TODO 92：真实渲染证据刷新交接、环境能力探测与降级模板（P1，2026-12-18 新增）

#### 4.1.1 触发点与请求生成（`src/external-evidence.ts`）

`syncEvidenceRefreshRequests(state, context)` 是唯一入口（幂等；只在服务层 mutation 中调用，`canAdvance` 不写 state）：

1. 判断需求是否需要 smoke：调用 `smokeRequirement(state)`（`src/smoke.ts:181-209`）；不需要则返回。
2. 计算当前行为指纹：`slotFingerprint(state, "behavior")`（91）；若 `state.changeFingerprintMode !== "slots"`，用 `codeFingerprint(state.codeDir, state.baseCommit)`（`git.ts:304-312`），`fingerprintMode = "legacy"`。
3. 找到当前相关证据：最新 `kind === "smoke"`、非 baseline、`exitCode === 0` 且日志合格的证据；若其已有有效浏览器行，或存在有效的 `smoke-browser` 外部证据（§4.1.5）→ 已有浏览器证据：把所有 open 请求标 `satisfied`（若未关联）或保留，返回。
4. 若存在已 resolved 且 `acceptedItems` 经 `escalation-match` 精确接受 `smoke:browser` 的升级 → 已接受风险：把当前 fp 的 open 请求标 `accepted-risk`（保留可见），返回（不再阻断）。
5. 否则，若已有 `status === "open"` 且 `behaviorFingerprint` 等于当前 fp、`protocolVersion` 等于当前协议的请求 → 返回（不重复生成）。
6. 否则：创建新请求（`EVREQ-NNN`），把旧 open 请求标 `superseded`（`supersededBy` 指向新 ID，事件 `evidence.refresh.superseded`），写事件 `evidence.refresh.requested`；随后调用 `detectCapabilities` 生成/更新降级草稿（§4.1.4）。

**触发点（全部调用 `syncEvidenceRefreshRequests`）**：

| 触发点 | 时机 | 说明 |
|---|---|---|
| `req_dev_start` | 基线分诊完成后、`developmentStartedAt` 写入前 | 进入开发即预置交接；若基线失败未完成也生成（让主控并行准备外部会话） |
| `req_verify(names` 含 `smoke`) | 命令执行并写证据后 | 本机无浏览器/日志缺 `SMOKE_BROWSER_OK` 时立即生成；若本次证据已含浏览器行则转 satisfied |
| `req_advance` | 计算门禁前（在 `development`/`code_review`/`test_code_review`/`testing`/`ga_analysis` 或目标为这些阶段） | 防止主控在门禁处才发现需要外部证据 |
| `req_brief`（任意角色） | 返回简报前（需在 `withState` 锁内） | 主控每次调起角色都会拿到最新交接清单；同时刷新 `state.capabilities`（签名变化时） |
| `req_config`（改 smoke / `smokeSettings`） | 写 state 前/后 | 重新探测能力并重建请求命令（配置项从缺失变为可用） |
| `req_scaffold`（smoke 脚手架生成后，若已落地 OPT-07/11） | 脚手架写出后 | 请求命令切到生成的 `build/smoke.mjs` |

> `req_status` 保持只读：若当前 fp 尚无持久化 open 请求，展示「待登记」段落（由当前 state 纯函数渲染同一内容，标注 `调用 req_brief 生成请求`），不写 state。

**为什么不在 `req_create` 生成**：此时还没有设计/界面判定（`smokeRequirement` 依赖澄清件/简易设计/交付文件/ diff），无法确定需求类型与结论；过早生成会制造误报与过期请求。最早可靠时点是 `development` 前（或 `req_brief` 首次识别为界面需求时）。

#### 4.1.2 请求结构与生成命令（示例）

```json
{
  "requestId": "EVREQ-001",
  "requirementId": "REQ-20261218-001",
  "kind": "browser-render",
  "reason": "本机未探测到可用浏览器（chrome/msedge/chromium）；当前行为指纹无有效浏览器证据",
  "requiredByStages": ["development", "code_review", "test_code_review", "testing", "ga_analysis"],
  "behaviorFingerprint": "sha256:ab12…",
  "fingerprintMode": "slots",
  "protocolVersion": "smoke.log@1.0",
  "expectedOutputProtocol": {
    "id": "smoke.log",
    "version": "1.0",
    "requiredMarkers": ["SMOKE_HTTP_OK", "SMOKE_ASSET_OK", "SMOKE_ASSETS_OK"],
    "browserMarkers": ["SMOKE_BROWSER_OK"],
    "example": "SMOKE_HTTP_OK url=http://127.0.0.1:4173/ status=200 mime=text/html\nSMOKE_ASSET_OK url=/app.css status=200 mime=text/css bytes=120\nSMOKE_ASSETS_OK count=1\nSMOKE_BROWSER_OK viewport=1280x800 interaction=click-submit"
  },
  "commands": [
    {
      "id": "run",
      "purpose": "在具备浏览器的外部会话中启动服务并执行 smoke（整段输出保存为 browser-smoke.log）",
      "shell": "powershell",
      "cwd": "D:\\work\\demo",
      "env": {
        "SMOKE_URL": "http://127.0.0.1:4173/",
        "SMOKE_INTERACTION_SELECTOR": "#submit",
        "BROWSER_PATH": "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
      },
      "command": "npm run test:smoke *> browser-smoke.log",
      "expectedExitCode": 0,
      "expectedOutput": "browser-smoke.log 含 SMOKE_HTTP_OK / SMOKE_ASSET_OK / SMOKE_ASSETS_OK / SMOKE_BROWSER_OK"
    },
    {
      "id": "import",
      "purpose": "把外部会话产出复制到需求目录 external-inbox 后导入",
      "shell": "node",
      "cwd": "D:\\work\\demo",
      "env": {},
      "command": "req_evidence_import({ requestId: \"EVREQ-001\", kind: \"smoke\", file: \"browser-smoke.log\", operator: \"<外部会话/执行人>\" })",
      "expectedExitCode": 0
    }
  ],
  "expectedExitCode": 0,
  "environmentHash": "sha256:…（发起环境 capabilityDigest）",
  "expiryRule": {
    "kind": "behavior-fingerprint+protocol",
    "note": "行为指纹或协议版本变化即失效并自动重建；仅改文档/测试不失效（91 槽位）。未设置时间上限。"
  },
  "createdAt": "2026-12-18T10:00:00+08:00",
  "createdBy": "plugin",
  "status": "open",
  "updatedAt": "2026-12-18T10:00:00+08:00",
  "missingConfig": []
}
```

**命令渲染规则**（`renderRefreshCommands(state, settings, request)`）：

1. `commands.smoke` 已配置 → 采用它；否则若 `codeDir/build/smoke.mjs` 存在（OPT-07/11 脚手架）→ `node build/smoke.mjs`；否则 `missingConfig` 追加 `smoke 命令` 并给出 `req_config` 示例。
2. `smokeSettings.startCommand` 已配置 → `start` 命令（另一终端/后台）；否则 `missingConfig` 追加 `服务启动命令`。若 `smoke` 命令自身负责启动服务（OPT-07 脚手架会），则 `start` 可省略（`missingConfig` 不追加，命令说明注明「脚本自带 start」）。
3. 环境变量按 `shell` 生成可复制前缀：
   - `powershell`：`$env:SMOKE_URL="http://127.0.0.1:4173/"; $env:BROWSER_PATH="C:\...\msedge.exe"; npm run test:smoke *> browser-smoke.log`
   - `bash`：`export SMOKE_URL=...; export BROWSER_PATH=...; npm run test:smoke > browser-smoke.log 2>&1`
   - `cmd`：`set SMOKE_URL=... && set BROWSER_PATH=... && npm run test:smoke > browser-smoke.log 2>&1`
   - 默认平台按 `process.platform`，同时给出另一平台变体（`commands` 可含 `run` + `run-bash` 或 `shellVariants`；保持 `ids` 不重复，本设计要求至少当前平台完整命令）。
4. `BROWSER_PATH` 来自 `smokeSettings.browserPath`；若能力探测到已安装浏览器，默认填入探测路径；`SMOKE_INTERACTION_SELECTOR` 来自 `smokeSettings.interaction`；端口从 `smokeSettings.port`/`url` 推导。
5. `import` 命令固定为 `req_evidence_import` 调用（参数中的 `operator` 由主控填）；`verify` 命令为 `req_verify(names=["smoke"])` 可选（仅当本机也可运行 HTTP/资源层）。
6. 所有命令不含注入字符（`;`/`&&`/`|`/重定向在命令串中仅按上述受控模板出现，来自配置的 `startCommand`/`smoke` 必须通过 `resolveCommand`（93）语法校验；不满足 → 写入 `missingConfig` 并给 `req_config` 示例，不生成可执行命令）。

**`SmokeSettings`（`req_config` 新增可选字段）**：

| 字段 | 类型 | 校验 | 用途 |
|---|---|---|---|
| `url` | string | `^https?://`，无控制字符 | 页面 URL（注入 `SMOKE_URL`） |
| `port` | number | 整数 1–65535 | 服务端口（注入 `SMOKE_PORT`） |
| `startCommand` | string | 经 90c/93 解析（允许包装器，禁用元字符注入） | 交接 `start` 命令、能力探测不执行它 |
| `stopCommand` | string | 同上 | 清理提示（可选） |
| `readyTimeoutMs` | number | 1000–120000 | 启动等待 |
| `env` | Record<string,string> | key `^[A-Za-z_][A-Za-z0-9_]*$`；值无控制字符；禁止覆盖 `PATH`/`NODE_OPTIONS` | 注入交接命令 |
| `browserPath` | string | 绝对路径或命令名；无控制字符；**不走 `resolveInside`**（宿主工具路径） | 探测/注入 `BROWSER_PATH` |
| `browserChannel` | enum | `chromium`/`chrome`/`msedge` | 与 `browserPath` 二选一/共存 |
| `interaction` | string | 非空 ≤200 | 注入 `SMOKE_INTERACTION_SELECTOR` |

新增 `req_config({ smokeSettings, probe? })`：先全部校验（含 93 命令解析）再写 state；`smokeSettings` 与 `commands.smoke` 同时更新时一次生效。`autoDetectCommands` 不自动推导 `smokeSettings`（避免猜 URL/端口）；自动探测只负责 `commands.smoke`（既有 `create.ts:67-68`）。

#### 4.1.3 交接呈现（`req_brief` / `req_status` / 门禁 / `nextActions`）

- `req_brief`（`src/service/common.ts:374-575`）：所有角色简报追加固定段落（由同一 `renderRefreshRequestSection` 生成，角色不同只改提示语）：

  ```
  ## 外部真实渲染证据交接（系统生成，非人工接受）
  - 请求：EVREQ-001（open，行为指纹 sha256:ab12…，协议 smoke.log@1.0）
  - 原因：本机未探测到可用浏览器（已尝试：…）
  - 需要：在外部会话执行下列命令，把输出放到 <controlDir>/.requirements/<id>/external-inbox/browser-smoke.log，由主控执行 req_evidence_import
  - 范围：development/code_review/test_code_review/testing/ga_analysis 出口需要；导入不改变行为指纹，也不使 build/unit/functional 证据失效
  - 命令（可复制）：
      <run 命令>
      <import 命令>
  - 备选（仅真人决定后由主控转录）：
      req_escalate({action:"open", ...}) → 真人决定 → req_escalate({action:"resolve", escalationId:"ESC-xxx", requirementAction:"continue", acceptedItems:["smoke:browser"]})
  - 何时需要：界面类需求 / 含前端静态资源变更；现有 smoke 证据无 SMOKE_BROWSER_OK 且未被真人接受风险
  ```
- `req_status`（`common.ts:115-207`）：在「证据」后追加「外部证据交接 / 能力与降级」段：请求列表（含 open 的 ID、状态、fp 摘要、过期规则、导入命令）、能力探测摘要（浏览器 available/tried）、降级草稿（key/原因/是否已接受/ESC ID）。无 open 请求但需要时显示「待登记：调用 `req_brief`」+ 完整命令（纯渲染，不写 state）。
- 门禁阻断文案（`src/smoke.ts:215-270`）：缺浏览器时输出：
  1. 若存在当前 fp 的 open 请求：`缺少无头浏览器渲染/关键交互证据（SMOKE_BROWSER_OK viewport=1280x800 interaction=<动作>）；已生成外部证据交接请求 EVREQ-xxx：在具备浏览器的外部会话按 req_brief 中的命令执行并保存输出，再由主控调用 req_evidence_import({requestId:"EVREQ-xxx", kind:"smoke", file:"<日志文件名>"}) 导入；导入不会改变行为指纹。`
  2. 若能力探测无浏览器：`本机未探测到可用浏览器（原因/已尝试…）；可执行层（HTTP/资源/UI DOM）仍需先跑 req_verify(names=["smoke"])；真实渲染风险如由真人接受，须 req_escalate(open→resolve, acceptedItems:["smoke:browser"])。`
  3. 旧文案关键词保留（`缺少无头浏览器渲染/关键交互证据`、`acceptedItems=["smoke:browser"]`）以兼容既有测试。
- `nextActions`（第 28 项/OPT-10 落地后）：`{ role: "lead", tool: "req_evidence_import", argsHint: { requestId: "EVREQ-001", kind: "smoke" }, blockerCode: "ERR-EVEXT-006" }` 或 `{ role: "lead", tool: "req_config", argsHint: { smokeSettings: {...} } }` / `{ role: "lead", tool: "req_escalate" }`（备选）；未落地时门禁/状态文本已含同样的可复制命令。
- `req_review_input`（`src/service/review-input.ts` 证据段）：`Evidence` 行追加 `source=external-refresh (human-attested, EVREQ-001)`；评审材料不展示外部命令全文（避免实现说明），只展示来源/时间/操作者/协议版本/环境摘要，供评审知悉证据可信度边界。

#### 4.1.4 环境能力探测与统一降级模板

**`detectCapabilities`（`src/capabilities.ts`）探测顺序**：

1. 配置 `smokeSettings.browserPath`（存在且可读 → `available:true, source:"config"`；不存在 → 记入 `tried` 并 warning，继续找）。
2. 项目已安装 Playwright：`codeDir/node_modules/playwright`/`playwright-core` 存在性 + 尝试 `chromium.executablePath()`（仅读路径，**不 launch**）；缓存目录 `PLAYWRIGHT_BROWSERS_PATH` / 默认缓存下的 `chrome-*`/`chromium-*`/`msedge-*` 可执行文件。`package.json` 有 playwright 依赖但浏览器未安装 → `available:false, source:"playwright", tried:[...] , reason:"Playwright 已安装但未发现浏览器二进制"`（提示 `npx playwright install chromium`，**不自动执行**）。
3. 环境变量 `BROWSER_PATH`/`CHROME_PATH`/`PUPPETEER_EXECUTABLE_PATH`。
4. PATH/常见安装位置（按 `platform`）：
   - `win32`：`%ProgramFiles%\Google\Chrome\Application\chrome.exe`、`%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe`、`%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe`、`%ProgramFiles%\Microsoft\Edge\Application\msedge.exe`、`%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe`、`%LOCALAPPDATA%\Microsoft\Edge\Application\msedge.exe`，以及 PATH 上的 `chrome`/`msedge`/`chromium`。
   - `darwin`：`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`、`/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge`、`/Applications/Chromium.app/Contents/MacOS/Chromium`、`~/Applications/...`、`/opt/homebrew/bin/chromium`。
   - `linux`：PATH 上 `google-chrome`/`google-chrome-stable`/`chromium`/`chromium-browser`/`microsoft-edge`/`microsoft-edge-stable`。
5. 命中后可选 `--version`（2s 超时）取版本；失败仍 `available:true` 但 version 为空 + warning（不因版本探测失败否定存在性）。
6. `tools` 用 93 的 `resolveCommand`：`node`（必需）、`npm`/`npx`（若用 npm scripts）、`python` 别名（`python`→`python3`/`py`）。
7. 结果：`available` 取浏览器存在性；全部 `tried` 记录；`signature = sha256(platform + PATH + 相关 env + smokeSettings 关键字段)`；缓存于 `state.capabilities`。**任何情况下不安装、不下载、不启动浏览器**；探测耗时预算 ≤3s（每候选 `exists` 为主，只有命中候选才 `--version`；最多对 1 个候选取版本）。

**统一降级说明模板（`renderDegradationTemplate`，供简报/状态/测试计划/测试报告引用）**：

```
## 未覆盖项草稿（系统生成，尚未被真人接受；不得视为已接受）
| 键 | 类型 | 原因 | 影响 | 已由无浏览器层覆盖 | 建议接受条目 | 关联请求 |
|---|---|---|---|---|---|---|
| smoke:browser | 真实渲染 | 本机未探测到可用浏览器（已尝试 …） | 真实布局/几何/视觉/交互未在本机自动验证 | smoke HTTP/资源/UI DOM 断言（EV-xxx）；functional/unit 证据 | `smoke:browser` | EVREQ-001 |

接受流程（只能由真人在裁决中决定，主控转录；作者/评审自接受无效）：
1) req_escalate({action:"open", topic:"接受真实浏览器渲染未覆盖风险（smoke:browser）", context:"<原因/影响/已覆盖范围>", options:["接受风险并继续","提供浏览器环境后重跑"]})
2) 真人决定后：req_escalate({action:"resolve", escalationId:"ESC-xxx", decision:"<真人原话摘要>", requirementAction:"continue", acceptedItems:["smoke:browser"]})
```

- 草稿由 `buildEvidenceGapDrafts` 在 `syncEvidenceRefreshRequests` 中生成/更新，写入 `state.evidenceGaps`（`status:"open"`），事件 `evidence.gap.created`；**不创建 escalation、不 resolve、不写 `acceptedItems`**。
- 当状态里存在 resolved 且 `escalationAcceptsKey(esc, "smoke:browser")`（35 统一匹配器）的升级时，`sync` 把草稿标 `resolved` 并回填 `escalationId`、发 `evidence.gap.accepted`；门禁通过。作者（developer/tester）调用 `req_escalate` 会被 `ga.ts:217` 的 `assertRole([ROLE.lead])` 拒绝（测试覆盖）；即使主控误操作，也只有 `resolved` + `acceptedItems` 精确键才放行。
- 在 `test-plan`/`test-report` 的风险章节：模板增加提示「无浏览器导致的真实渲染风险，请引用上述草稿键 `smoke:browser` 并关联已 resolved 的升级；写法见 §4.4 的 `升级ID | 接受项键`」；不自动向测试计划/报告写入任何行。
- 能力探测结果变化（签名变化）：重探并写 `evidence.capability.changed`；若由无浏览器→有浏览器，草稿保留但标 `capabilityChanged:true`，状态/简报提示「现已探测到浏览器，建议直接运行 smoke 获取真实证据（已接受风险仍有效但为次优）」；若 open 请求存在，重建其 `commands`（browserPath 由探测补全）。

#### 4.1.5 证据导入 `req_evidence_import` 与代码提交解耦

**工具（`index.js`，仅主控可调用；不在评审 preset 内）**：

```
req_evidence_import({
  requirementId?: string,
  requestId: string,                 // 必填：EVREQ-NNN；必须为 open、kind=browser-render
  kind: "smoke" | "smoke-browser",   // smoke=完整日志；smoke-browser=仅浏览器层补充
  file?: string,                     // 相对 <requirementDir>/external-inbox/ 的文件名（经 OPT-12 resolveInside，拒绝绝对/../symlink 逃逸）
  content?: string,                  // 可选小文本（≤1MB）；与 file 二选一
  operator?: string,                 // 外部会话/执行人标识（建议必填，测试断言记录）
  environment?: { platform?: string; browser?: string; browserVersion?: string; host?: string },
  durationMs?: number,
  note?: string
})
```

**校验顺序（任一失败即拒收，不写 Evidence、发 `evidence.refresh.import.rejected`）**：

1. `assertRole([ROLE.lead])`；阶段不限（`development`/评审/测试/GA 均可导入，但请求 status 必须 open）。
2. 请求存在、`status === "open"`、`kind === "browser-render"`、`protocolVersion === 当前 smoke 协议版本`；否则 `ERR-EVEXT-001`。
3. 当前行为指纹（`slots` 用 behavior；legacy 用 `codeFingerprint`）=== 请求的 `behaviorFingerprint`；否则 `ERR-EVEXT-002`，提示「源码/行为已变化，请调用 req_brief 获取新请求后重跑外部会话」。
4. 读取文件/内容；大小 ≤1MB（完整日志）/≤256KB（`smoke-browser` 补充）；路径安全（OPT-12）；UTF-8 可读；否则 `ERR-EVEXT-004`。
5. 协议校验：
   - `kind === "smoke"`：`analyzeSmokeLog(text)`（`smoke.ts:70-145`；M4 落地后复用 85 的 HTML 重算/逐 UI 元素校验）必须 `ok === true`，且 `hasBrowser === true`（完整日志但无浏览器行 → `ERR-EVEXT-005`，提示改用 `smoke-browser` 或让外部会话输出浏览器行）；`kind` 与内容不符 → `ERR-EVEXT-005`。
   - `kind === "smoke-browser"`：`analyzeSmokeBrowserLog(text)`（新拆分的浏览器层解析：至少 1 条合法 `SMOKE_BROWSER_OK`；M4 后含 `SMOKE_UI_OK` 校验）必须通过；日志可只含浏览器行（不要求 HTTP/资源行，因本地 `req_verify(names=["smoke"])` 已覆盖 HTTP/资源层）。若同时含 HTTP/资源行，也接受（按完整日志校验）。
   - 原始文件与内容必须一致（file 时 `sourceHash` = 读取内容 sha256）；不执行文件内容。
6. 环境：`environmentHash` 与请求的 `environmentHash` 不同 → 仅 `warnings.push("外部环境哈希与发起环境不同：…")`，不拒收（跨机外部会话是预期场景；证据记录 `external.environment`）；若需求 NFR 明确要求同环境（H5 `requireSameEnvironment`）→ 拒收并提示。
7. 写入：新建 `Evidence`，`id = nextEvidenceId`，`kind = "smoke" | "smoke-browser"`，`exitCode = 0`（由协议合格推导；不信任自述），`durationMs` 取输入或 0，`at = nowIso()`，`baseline = false`，`command = "external:browser-render (EVREQ-001)"`，日志文件写到 `<requirementDir>/evidence/<EV-id>-<kind>.log`（原样内容；不放入代码目录），`logHash = sha256`，`fingerprint = current codeFingerprint`（兼容旧消费者；91 落地后用于审计），`fingerprints`（slots 模式）= 当前三指纹、`slot = "smoke"`，`source = "external-refresh"`，`external = {…}`，`summary = "external human-attested …"`。**不改 `codeFingerprint`/`behaviorFingerprint`/`test`/`doc` 指纹**（只写控制目录），**不碰已有 `build/unit/functional` 证据**。
8. 请求状态：`status = "satisfied"`、`satisfiedBy = [EV-id]`、`satisfiedAt`；事件 `evidence.refresh.satisfied`。
9. 返回：证据 ID、kind、请求号、`source=external-refresh (human-attested)`、环境 warning（如有）、下一步（`req_status` 查看门禁；如已处于门禁阶段可直接 `req_advance`）。

**与行为指纹解耦**：
- 外部刷新产出的证据文件在控制目录（`.requirements/<id>/evidence/`、`external-inbox/`），不在 `codeDir`；`codeFingerprint`/`behaviorFingerprint` 的 pathspec 已排除 `.requirements/**` 与 `**/evidence/**`（`deliverables.ts:83-215`、`git.ts:182-189`）。
- 导入动作只改 state 与 `events.jsonl`（都在控制目录），**不修改 git 索引/工作区**，不产生 commit。`req_verify`/`req_advance` 的「工作区干净」检查不受影响（控制目录通常不在代码仓库；若控制目录=代码仓库根，`.requirements/` 已被排除且被忽略，`significantStatus` 过滤：`git.ts:215-232`）。
- 若外部会话在仓库内写了文件：只有被分类为 `behavior`/`test`/`doc` 的文件才影响对应指纹；`tests/evidence/**`、`coverage/**` 等属于 artifact（不入指纹）；设计/简报明确要求外部会话把日志写到 `external-inbox` 或 `tests/evidence/**`，不要改 `src/`、`package.json`、锁文件、构建脚本或测试源码。若外部会话误改了行为文件：首次变化会使请求 fp 与当前不一致 → 导入被拒（`ERR-EVEXT-002`），并且既有 build/unit/functional 证据按 91 槽位正确失效（必须重跑）——这是预期语义，不是导入的副作用。
- 不要求 import 时干净工作区（允许在测试/GA 阶段导入；但请求 fp 必须与当前 fp 一致；若工作区对 behavior 有未提交修改，fp 含 dirty 内容，请求创建时的 fp 必须与之相同，否则重建请求）。请求创建时若 behavior 类文件 dirty，`sync` 仍按当前（含 dirty）fp 建请求；提交后 fp 变化 → 自动 supersede 并提示重跑（与 91/J8 一致）。

**导入证据在门禁中的使用（`src/smoke.ts` 重构）**：

- 拆分 `analyzeSmokeLog`：内部 `analyzeHttpAssets(lines)` + `analyzeBrowser(lines)`，对外行为不变（既有测试保持）。
- `smokeEvidenceBlockers`：
  1. `need = smokeRequirement(state)`；不需要 → `[]`。
  2. 取最新 `kind==="smoke"`、非 baseline 证据（本地或外部均可）；无 → 现有缺证据 blocker（文案保留 + 若是外部需求给出请求指引）。
  3. `exitCode !== 0` → blocker（外部导入的永远为 0；本地失败照旧）。
  4. 新鲜度：`slots` → `behavior` 指纹相等（91 的槽位判定；调用 91 `slotEvidenceBlockers` 同一选择器）；legacy → `fingerprint === codeFingerprint`。不相等 → blocker（若 open 请求存在，指引导入新请求；本地证据则重跑）。
  5. `analyzeSmokeLog(log)` 错误 → blocker（85/M4 扩展沿用）。
  6. 浏览器层：
     - `analysis.hasBrowser === true` → 通过；
     - 否则存在 `kind==="smoke-browser"`、`source==="external-refresh"`、非 baseline、`exitCode===0`、请求 `satisfied`、`protocolVersion` 一致、`behavior` 指纹相等且浏览器层解析通过的证据 → 通过（在状态/评审材料中标注「浏览器层由外部证据 EV-xxx 提供（human-attested）」）；
     - 否则若有 resolved 且精确接受 `smoke:browser` 的升级（`escalationAcceptsKey`）→ 通过；
     - 否则 blocker（§4.1.3 的三段式文案 + 请求/命令）；
  7. 旧的「无浏览器 → 必须 `smoke:browser`」语义完整保留（只是在前面插入外部证据路径；无外部证据/未接受时仍阻断）。
- 导入的完整 `smoke` 证据若含 `SMOKE_BROWSER_OK`，即使本机无浏览器也直接通过浏览器层；但 HTTP/资源/UI 仍由同一日志的协议断言保证（M4 会按 85 校验 HTML 重算/逐 UI 元素）。
- 导入的 `smoke-browser` 证据不能替代 HTTP/资源层：本地仍需 `req_verify(names=["smoke"])` 或完整 `smoke` 外部证据（否则第 2 步缺证据阻断）。

#### 4.1.6 无浏览器可执行层与浏览器专属层（减少对人工会话的依赖）

**分层定义（写入检查项与模板，不新增运行机制）**：

| 层 | 断言类型 | 执行位置/证据 | 工具 |
|---|---|---|---|
| L0 无浏览器可执行层 | HTTP 状态/头/MIME/非空、HTML 解析（元素存在/属性/文本/链接）、DOM 静态断言、组件/jsdom 渲染、API 契约、模板渲染、表单校验逻辑、状态机/路由纯逻辑、CSS 文本规则（如声明存在） | 既有 `smoke` 的 HTTP/资源层（`req_verify(names=["smoke"])`）、`unit`/`functional` 测试（jsdom/组件测试/HTTP 客户端） | 无浏览器即可跑；产出 EV |
| L1 浏览器专属层 | 真实布局与几何、可见性/遮挡/溢出、样式计算与视觉回归、真实指针/键盘/焦点/滚动/动画/媒体查询/canvas/WebGL、跨浏览器差异、`SMOKE_UI_OK` 的可见性/状态/交互（当无法用 DOM 断言等价证明时） | `smoke` 日志的 `SMOKE_BROWSER_OK` / `SMOKE_UI_OK`（本机浏览器或外部导入）；本机无浏览器则外部交接或真人接受 `smoke:browser` | 需要浏览器会话 |

**前移规则（模板/检查项）**：
- 设计二阶段/简易设计：界面元素映射表/状态矩阵旁提示「每个 UI-NNN 的关键状态/操作应尽量给出可在 L0 断言的 DOM 属性/文本/路由/状态（如 `data-state="ok"`、`aria-hidden`）；只有布局/几何/视觉/真实输入必须留 L1」。
- 测试计划新增 **§14 界面验证分层（界面类需求必填）**（标准与简易模式共用 `TEST_PLAN_ADDITIONAL_TEMPLATE`）：

  ```
  ## 14. 界面验证分层（界面类需求必填）
  > 每个界面元素/关键交互一行；断言层只能是 no-browser（DOM/组件/HTTP/状态断言可自动执行）或 browser（仅真实布局/几何/视觉/真实输入事件，须写理由并对应 SMOKE_UI_OK）。
  | UI 元素/交互 | 断言层 | 对应 TC | 浏览器专属理由（browser 必填） |
  |---|---|---|---|
  | UI-001 提交按钮 | no-browser | TC-003 | — |
  | UI-002 结果面板布局 | browser | TC-004 | 栅格换行与溢出仅真实布局可见（1280x800） |
  ```
- `validateTestPlan`（`validation.ts:2520+`）：对界面类需求新增校验：§14 缺失/无表 → 非 legacy 时 error（legacy warning）；表内每个 `UI-NNN` 必须在设计注册表界面元素中出现（沿用注册表/`ui-design.ts`），注册表每个 UI 至少一行（覆盖未列出的 → error 列出 ID）；`断言层` 必须为 `no-browser`/`browser`；`no-browser` 行必须有 ≥1 个 TC（`TC-\d{3}`）且该 TC 存在；`browser` 行必须有非占位理由（含布局/几何/视觉/交互/输入/滚动/动画/canvas/媒体 等关键词之一，或人工判定说明；占位 `—/无/public` 拒绝）；关键交互（`操作路径` 含 click/输入/提交 的 UI）不得全部为 no-browser 且无 browser 行（至少一个覆盖真实渲染的 browser 行）。检查项新增 `TS-29`（界面验证分层，测试报告复核）。
- 报告侧：`test-report` §? 在用例结果/未覆盖条目中引用 `browser` 层 TC；`validateTestReport` 要求 `browser` 行对应 TC 的证据为 smoke/外部浏览器证据，或该 UI 列在未覆盖/未自动化条目并有已接受升级（键可为 `UI-NNN` 或 `smoke:browser`）。`no-browser` 行按普通 TC 证据规则。
- 无浏览器环境不再「默认阻塞全部」：L0 仍由 `smoke`(HTTP/资源)/`unit`/`functional` 执行；只有 L1 的 browser 行需要外部会话或真人接受 `smoke:browser`。若需求无 L1 行（纯逻辑/内联页且无视觉要求），仍按第 3/85 项要求 `SMOKE_BROWSER_OK`（协议不变）——`browser` 行与 `SMOKE_BROWSER_OK` 不是替代关系，§14 只是把可前移的断言前移，减少外部会话要覆盖的范围。

#### 4.1.7 状态/事件/接口/文件改动清单（92）

| 文件 | 改动 |
|---|---|
| `src/types.ts` | 追加 §3.1 类型（`EvidenceRefreshRequest`/`EvidenceRefreshCommand`/`ExternalEvidenceMeta`/`EvidenceGapDraft`/`SmokeSettings`/`CapabilityReport` 可放 `capabilities.ts` 但从 types 导出）；`RequirementState` 追加 `externalEvidenceRequests?`、`evidenceGaps?`、`capabilities?`、`config.smokeSettings?`；`Evidence` 追加 `source?`/`external?`/`fingerprints?`/`slot?`（与 91 合并）；`kind` 注释含 `smoke-browser` |
| `src/capabilities.ts`（新） | `detectCapabilities`/`capabilityDigest`/`buildEvidenceGapDrafts`/`renderDegradationTemplate` |
| `src/external-evidence.ts`（新） | `syncEvidenceRefreshRequests`/`ensureRefreshRequest`/`renderRefreshCommands`/`renderRefreshRequestSection`/`importExternalEvidence`（纯校验 + 返回写入数据；写 state 由服务层做）/`analyzeSmokeBrowserLog` 可放 `smoke.ts` |
| `src/smoke.ts` | 拆分 HTTP/资源与浏览器解析；`analyzeSmokeBrowserLog`；`smokeEvidenceBlockers` 外部证据/请求/降级文案；`escalationAcceptsKey`（35） |
| `src/service/dev.ts` | `startDevelopment` 末尾 `sync`；`verify` 在 smoke 后 `sync`；新增 `evidenceImport` 服务（或 `src/service/evidence.ts`）；`req_advance` 的 `sync` 在 `src/service/review.ts`/`clarify.ts` 对应推进处 |
| `src/service/create.ts` | `configureCommands` 支持 `smokeSettings`、先校验后写、`sync`/能力刷新 |
| `src/service/common.ts` | `statusText` 追加交接/能力/降级段；`briefText` 追加交接段（并在 `req_brief` 调用路径落盘请求） |
| `src/service/review-input.ts` | 证据行显示 `source/external` 与协议版本/操作者 |
| `src/constants.ts` | 测试计划 §14 模板与检查项 `TS-29`；简报/persona 指令（外部证据交接、不得自接受、导入权限、断言分层）；review/dev 简报同步 |
| `roles.js`、`index.js` | `req_config` 增 `smokeSettings`；新工具 `req_evidence_import`（仅 lead，schema 见上）；`req_status`/`req_brief`/`req_verify` 描述；委派提示；`scripts/gen-patch.mjs` 重生成 `cordis.patch.yml` |
| `docs/SPEC.md`、`README.md` | 新增「外部证据交接与导入」「能力探测/降级」「界面验证分层」章节；契约与命令示例 |
| `src/gates.ts` | 无需新门禁类型：`smokeEvidenceBlockers` 已接入 `:298-303`；deferred（94）另加 |
| 测试 | `test/evidence-refresh-handoff.test.mjs`（新）、`test/capability-degrade.test.mjs`（新），扩展 `test/ui-smoke-gate.test.mjs`、`test/ui-design-deliverables.test.mjs`；夹具在 `test/fixtures.mjs` |

**工具/权限**：`req_evidence_import` 仅 `ROLE.lead`（`assertRole`）；`req_brief`/`req_config`/`req_verify`/`req_dev_start` 权限不变；评审 preset 不新增任何 fs/shell 能力（导入只由主控使用本地文件）。

#### 4.1.8 测试正反例（92）

新建 `test/evidence-refresh-handoff.test.mjs`：

1. **触发交接**：UI 需求 + 无有效 smoke 证据 + 无浏览器能力 → `req_dev_start` 后（或 `req_brief` 后）存在 open 请求；`commands` 含完整可复制的 run/import 命令、环境变量、cwd、期望退出码与期望标记；`expectedOutputProtocol` 含四个标记与整段示例；`requiredByStages` 为五个阶段；`expiryRule` 明确行为指纹+协议；`req_brief`/`req_status`/门禁文案均显示请求 ID 与命令；状态里记录了 `capabilities.tried`。
2. **配置补全后重建**：先无 `smoke`/`smokeSettings` 生成请求（`missingConfig` 非空 + `req_config` 示例）→ `req_config({commands:{smoke:"node build/smoke.mjs"}, smokeSettings:{url,port,startCommand,browserPath,env}})` → 旧请求 superseded、新请求 `missingConfig:[]`、命令含 `SMOKE_URL`/`BROWSER_PATH`/`SMOKE_INTERACTION_SELECTOR`、使用 `node build/smoke.mjs`。
3. **能力探测（有/无浏览器）**：用临时目录 + 假可执行文件（Node 脚本）模拟 `chrome.exe` 路径（`smokeSettings.browserPath`）→ `browser.available=true, source:"config"`；不配置且清空 PATH → `available=false` 且 `reason`/`tried` 非空；Playwright 已安装但浏览器缺失 → `available=false` 且 `source:"playwright"`；探测不 spawn 浏览器（断言无 `--version` 以外的调用/未创建进程文件）。
4. **降级草稿必须真人接受**：无浏览器 → `state.evidenceGaps` 有 `smoke:browser` open 草稿、`state.escalations` 为空（未自动 open/resolve）；门禁仍阻断；developer/tester/reviewer 调 `req_escalate(resolve, acceptedItems:["smoke:browser"])` 被拒；lead `resolve` 不带 `acceptedItems` 不解除；带 `acceptedItems:["smoke:browser"]` 后 `smokeEvidenceBlockers=[]`、草稿 `status="resolved"`、记录 `escalationId`；`acceptedItems:["smoke:other"]` 仍阻断。
5. **导入校验**：`smoke` 完整日志（含浏览器行）→ 导入成功，生成 `Evidence{kind:"smoke",source:"external-refresh",external.trust:"human-attested",external.requestId,satisfiedBy}`，请求 `satisfied`，门禁通过（无本机浏览器也行）；`smoke-browser` 仅浏览器行 → 导入成功但本地仍需 `smoke` 的 HTTP/资源证据（缺则阻断，补齐后通过）；导入日志缺 `SMOKE_BROWSER_OK` 且 kind=smoke → `ERR-EVEXT-005`；协议格式错（缺标记/大小写错/count 不一致）→ `ERR-EVEXT-003` 且不写 Evidence；请求不存在/已 satisfied/协议版本不符 → `ERR-EVEXT-001`；请求 fp 与当前行为指纹不一致（源码已改）→ `ERR-EVEXT-002` 且不写 Evidence；非 lead 调用 → 拒绝；file 含 `..`/绝对路径/symlink 逃出 inbox → `ERR-EVEXT-004`；>1MB 拒绝。
6. **解耦断言**：导入前后 `behaviorFingerprint`/`codeFingerprint` 不变；已有 build/unit/functional 当前证据在导入后仍有效（`gates.development` 不因导入新增 blocker）；导入不产生 git commit、不改变 `git status`（仅控制目录文件）；仅改 `README.md`/`AGENTS.md` → 请求 fp 不变（slots 模式）、不 supersede、smoke 证据不失效（91 联动）；改 `src/**` → 行为 fp 变化 → `req_verify(names=["smoke"])`/`sync` 将旧请求 superseded 并生成新请求，旧外部证据不再满足门禁（`ERR-EVEXT-002`/指纹过期 blocker）。
7. **外部会话误改仓库**：导入前在 `tests/evidence/` 写日志/截图 → 行为指纹不变，导入成功；在 `src/` 写文件 → 行为指纹变化，导入被拒且提示重跑（build/unit 证据按 91 失效）。
8. **环境哈希**：请求与导入 `environmentHash` 不同 → 导入成功但 `external.warnings` 记录；需求声明同环境（测试用 NFR 场景）→ 拒收。
9. **UI 证据协议衔接**：M4 落地后，`smoke` 日志缺捕获 HTML/缺 `SMOKE_UI_OK` 时导入按 85 失败；`smoke-browser` 缺 `SMOKE_UI_OK`（enforced UI 需求）失败。
10. **断言分层**：测试计划 §14 合法（UI-001 no-browser+TC、UI-002 browser+理由）→ 通过；缺章节 → enforced error/legacy warning；缺 UI 元素 → error 列出；断言层非法 → error；`no-browser` 无 TC → error；`browser` 理由占位 → error；关键交互全 no-browser 无 browser 行 → error；报告引用 browser TC 有效 smoke/外部证据 → 通过，否则列入未覆盖且 `smoke:browser`/`UI-NNN` 已接受才通过。
11. **兼容**：旧 state（无 `externalEvidenceRequests`/`capabilities`/`evidenceGaps`）下 `req_status`/门禁/`smokeEvidenceBlockers` 输出与现状逐字一致（除新增可选段落为空）；旧 `smoke` 证据（本地、带浏览器行）仍通过；旧 `smoke:browser` 升级仍被识别（35 精确键后 `smoke:browser` 原样通过）。

#### 4.1.9 风险与迁移（92）

| 风险 | 缓解 |
|---|---|
| 外部证据可信度被误当作「插件已验证」 | 仅主控可导入；`source:external-refresh`/`trust:human-attested` 贯穿 Evidence、状态、评审材料、报告；不满足非 smoke 槽位；协议/请求/行为指纹三重校验；文档明确「非密码学证明」 |
| 作者/主控绕过人工接受 | 插件无自动接受路径；`req_escalate` 仅 lead；草稿只是文本；作者自接受测试为负例；`acceptedItems` 精确键（35）拒绝泛化接受 |
| 能力误报（浏览器在但 `--version` 失败 / 不在常见位置） | 存在性优先、`--version` 仅辅助；`tried` 全列；`browserPath` 可手工覆盖；探测失败仍生成交接请求，不阻断导入 |
| 证据过期粒度 | 绑定 91 的 `behavior` 槽位而非整个 `codeFingerprint`；文档/README/AGENTS/测试变化不使外部证据过期；改源码/构建配置/锁文件/工具链/构建脚本才过期 |
| 跨机器环境哈希差异 | 只记录 + warning，不默认拒收；同环境要求由 NFR 显式开启 |
| 无浏览器仍被错误放行 | 浏览器层必须来自（a）有效证据含浏览器行/外部浏览器证据 或（b）已 resolved 精确 `smoke:browser`；L0 通过不能替代 L1 |
| 与 91/85/47/3/OPT-07/OPT-11 重叠 | 指纹/槽位用 91；HTML/UI 协议用 85；外部证据不涉及 TC 身份；smoke 三层用 3/85；脚手架命令用 OPT-07/11；本设计不重写任一实现 |
| 外部会话在仓库内产出文件污染指纹 | 设计/简报要求输出到控制目录 inbox 或 `tests/evidence/**`（artifact）；导入前不移动/不提交；误改行为文件按 91 正确失效并提示重跑（测试覆盖） |
| 请求写 state 的副作用 | 仅在服务层 mutation 的锁内 | 
| 迁移 | 旧 state 全字段可选；`changeFingerprintMode` 缺省 legacy → 用 `codeFingerprint` 绑定；新需求走 91 `slots`；旧 smoke 证据与旧升级继续通过；`req_config` 旧参数不变 |

---

### 4.2 TODO 93：验证命令可执行性解析、别名/候选反馈、试运行与脚本 shell 无关（P1，2026-12-18 新增）

#### 4.2.1 解析器 `resolveCommand`（`src/command-resolve.ts`，复用 90c 文法）

**输入**：单条命令字符串（来自 `config.commands.*` 或 `req_config` 输入）；`cwd` = `codeDir`；`platform`/`env` 可注入（测试用）。**不执行命令**。

**步骤**：

1. 调用 `src/command-grammar.ts`（90c，协议 P-04）的 `splitCommandLine`/`parseCommandLine`：词法、引号配对、环境变量前缀、`&` 调用前缀、包装器白名单、`;`/`&&`/`||`/`|`/重定向/反引号/`$(`/`${` 拒绝、`{targets}` 越位拒绝。词法错误原样以 `ERR-PROTO-030` 返回（detail 含样例），**不重复实现**；90c 未落地时本 PR 先引入其纯函数子集（`instruction: 依赖 TODO 90c PR-A5`，不可用时降级为现有 `config-check` 的校验并返回 legacy 错误，不并存两套词法）。
2. 解析环境变量前缀：`^[A-Za-z_][A-Za-z0-9_]*=` 的 token 存入 `envPrefix`（不当作环境实际值，只用于解析可执行头）；其余进 `argv`。
3. 取 `argv[0]` 作为可执行头（90c 已保证 `&` 仅在开头）；去引号得到 `raw`/`name`。
4. **可执行头解析（按优先级）**：
   - a. 绝对/相对路径（含 `/`、`\`、盘符）：按 `cwd` 解析；Windows 追加 `PATHEXT` 候选（`.exe/.cmd/.bat/.com`；`""` 与 `PATHEXT` 顺序）；对 `.ps1` 仅在由 `pwsh`/`powershell` 调用时作为脚本目标校验（头部本身是 `.ps1` 可执行时，按 shell 关联校验：要求可关联的 `pwsh`/`powershell` 存在——报 warning 或允许？设计：`.ps1` 作为**头部**仅当平台有 pwsh/powershell 时按 alias 解析到该解释器并记 wrapper；无解释器 → `ERR-EXEC-005`）。存在则 `resolution:"absolute"/"relative"`。
   - b. PATH 查找：复用/扩展 `hasExecutableOnPath`（`config-check.ts:64-89`）为 `findOnPath(name, {env, platform, extensions})`，返回**全部命中的候选路径**（不仅布尔）；`resolution:"path"`。
   - c. 别名替换（若 b 未命中或 b 命中的是 WindowsApps 0 字节执行别名）：按 §表查候选名，再走 b/a；命中记 `resolution:"alias"`、`aliasOf`。WindowsApps 目录（`%LOCALAPPDATA%\Microsoft\WindowsApps`）命中的文件大小 0 或 reparse 点：`resolution:"windows-app-alias"`、`verified:false`（见探针）。
   - d. 常见安装位置候选（仅当 b/c 未命中）：§表按平台给有限候选（node/npm/npx、python/py、pwsh/powershell、git bash、go、cargo/rustc、mvn、make、uv/poetry、bun/deno）。找到 → `resolution:"path"` 并记 `candidatesTried`；找不到 → `ERR-EXEC-001`（`kind:"not-found"`）并附全部候选。
   - e. SHELL_BUILTINS（原 `config-check.ts:31-47`）→ `resolution:"builtin"`（不要求文件；保持旧语义，仅用于占位/内建命令）。
5. **包装器链解析**（90c 白名单，`command-grammar` 的 `WRAPPERS` 表为单一来源；93 只消费）：对 `argv[0]` 是包装器（`npx`/`npm exec`/`pnpm exec|dlx|run`/`yarn [run|exec|dlx]`/`bunx`/`bun x|run`/`node`/`deno run`/`python|python3|py`/`pwsh|powershell -File`/`bash|sh`/`cmd /c`/`corepack`/`uv run`/`poetry run`）：
   - 先解析**包装器本体**（上述 a–d）；本体未找到 → `ERR-EXEC-002`。
   - 取包装器目标（跳过选项：`--` 之后、`-p/--package`、`--yes` 等已知选项）：
     - `npm run <script>`/`pnpm run`/`yarn <script>`/`bun run`：读 `codeDir/package.json`，`scripts` 存在性检查（不存在 → `ERR-EXEC-004`，列出可用 scripts）；`package.json` 不可读 → warning + 跳过增强检查。
     - 本地脚本（`node <file>`、`pwsh -File <file>`、`bash <file>`、`python <file>`、`deno run <file>` 等；目标含 `/`/`\` 或以 `./` 开头且非 `@scope/pkg` 包名）：解析相对 `codeDir`/绝对路径并检查存在（不存在 → `ERR-EXEC-003`，给期望样例）；存在记 `targetExists:true`。
     - 包运行器（`npx <pkg>`、`pnpm dlx`、`yarn dlx`、`bunx`、`uv run <tool>`、`poetry run <tool>`）：只解析包装器本体；目标包/工具不做静态存在性断言（虚拟环境/临时安装）→ `targetExists:undefined` + 可选 warning（不误拒）。
     - `python -m <module>`：只解析 python；模块不静态校验（依赖环境）→ warning best-effort。
     - `cmd /c <inner>`：只允许解析 `cmd` 本体 + 对 inner 做一次安全文法检查（不递归执行）；不支持的复合命令 → `ERR-PROTO-030`（90c）。
6. **候选/已尝试记录**：`candidatesTried` 包含：a) 路径候选（含扩展名）、b) PATH 每一项 × 扩展名（可为空时只记目录）、c) 别名候选名与解析结果、d) 常见安装位置候选。展示时限长（前 16 条 + `…（共 N 条）`），完整列表放 detail。
7. **返回值**：`ok = errors.length===0`；warning 不阻塞；`candidatesSuggested` 给修复建议（如 `python -m pytest`、`"C:\Program Files\nodejs\node.exe" ...`、`npm exec -- vitest run`）。

**别名/包装器候选表（节选，完整表由实现导出并由协议文档渲染）**：

| 平台 | 输入名 | 候选（按顺序） | 说明 |
|---|---|---|---|
| win32 | `powershell` | `pwsh.exe` → `powershell.exe`（或 `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`） | 优先现代 pwsh；记 alias |
| win32 | `pwsh` | `pwsh.exe`；`%ProgramFiles%\PowerShell\7\pwsh.exe` | |
| win32 | `cmd` | `%ComSpec%`（若存在）→ `cmd.exe` | |
| win32 | `bash` | PATH 的 `bash.exe`（Git Bash 等）；常见 `C:\Program Files\Git\bin\bash.exe` | 不启动 WSL |
| win32 | `python` | `python.exe` → `py.exe` → `python3.exe`；`%LOCALAPPDATA%\Programs\Python\Python3*\python.exe`（只列已存在版本目录）、`%ProgramFiles%\Python3*\python.exe`；WindowsApps 别名（`%LOCALAPPDATA%\Microsoft\WindowsApps\python.exe` 等） | 别名命中但 0 字节/未安装 → `ERR-EXEC-005` 建议安装或改用完整路径 |
| win32 | `python3` | `python3.exe` → `python.exe`（记 alias） | |
| win32 | `py` | `py.exe` | |
| win32 | `npx` | `npx.cmd` → `npx`；PATH | npm 安装目录候选 |
| posix | `python` | `python` → `python3` → `py`（PATH） | 记 alias |
| posix | `powershell` | `pwsh`（PATH） | `powershell` 旧名在 posix 通常指 pwsh；无则未找到 |
| posix | `cmd` | 不适用 → `ERR-EXEC-005`（说明平台不支持） | 不猜 |
| 全平台 | 包装器 | `npx`/`npm exec`/`pnpm exec`/`pnpm dlx`/`yarn`/`yarn exec`/`yarn dlx`/`bunx`/`bun x`/`node`/`deno run`/`python -m`/`pwsh -File`/`bash`/`cmd /c`/`uv run`/`poetry run`/`corepack` | 90c 白名单为唯一来源 |

> 别名只做「同名/近名系统工具」的已知映射，不猜用户自定义 shell alias/function；`PATH` 与常见安装位置检查后有结果即返回；找不到不自动安装。

#### 4.2.2 失败反馈（`src/config-check.ts` 保持导出签名，内部委托）

`validateVerificationCommand(name, command, cwd)` 改为：槽位/空/控制字符等本地错误先报（保留旧文案）+ 调 `resolveCommand` → 把 `errors/warnings` 转成带 code 的消息（OPT-02 落地后 `ValidationIssue`；未落地时消息前缀 `[ERR-EXEC-00x]`）。**旧错误关键词保留**，例如末尾仍含 `（请确认已在 PATH 中或改用可执行路径）` 之类子串，既有测试逐步改为断言 code，同时保留旧文案。

**错误消息模板**（所有 `ERR-EXEC-*` 共用）：

```
[ERR-EXEC-001] 验证命令「unit」可执行工具未解析：pytest
  原命令：pytest -q
  解析到的命令：pytest -q（可执行头：pytest；未找到可执行文件）
  已尝试（共 36 项，显示前 8）：C:\Python\Scripts\pytest.exe、C:\Python\pytest.exe、…、C:\Users\me\AppData\Local\Microsoft\WindowsApps\pytest.exe
  候选/别名：python -m pytest -q、py -m pytest -q（需先解析到 python / py）
  可能原因：未安装 pytest；虚拟环境未激活；工具在 PATH 之外；只装了 python 未装 pytest
  修复建议：
    1) 使用可解析的完整路径： "C:\venv\Scripts\python.exe" -m pytest -q
    2) 或使用允许的包装器： python -m pytest -q / uv run pytest -q / poetry run pytest -q
    3) 安装（由用户/开发者执行，插件不会自动安装）后重试，或用 req_config(probe=true) 确认可执行
  协议：verify.commands@1.0（示例见 req_protocol("verify.commands")，由 88 提供；未落地时见 docs/SPEC.md）
```

- 配置阶段（`req_config`、`req_dev_start` 自检）与运行阶段（`req_verify` 找不到命令）使用**同一** `formatCommandIssue(issue)`；`runConfiguredCommands` 缺命令的旧文案保留并追加同样提示。
- 敏感信息：`tried` 中的用户目录按需脱敏（`C:\Users\<user>\…` 由 OPT-12 `redactSecrets`/主目录替换处理，路径可用 `~` 展示）；不打印环境变量值。
- 多问题：`validateVerificationCommands` 一次报出每个命令的**全部**独立问题；单命令内可同时返回词法错误与后续错误（90c 累错规则）；`req_config` 先校验、后写 state，失败不改 state。

#### 4.2.3 配置阶段探针（区分「可解析」与「可执行」）

```ts
// src/command-probe.ts
export interface CommandProbeResult {
  slot?: string;
  command: string;
  resolution: CommandResolution;
  executableExists: boolean;          // resolveCommand 找到路径/内置
  probe: "ok" | "best-effort" | "failed" | "skipped" | "timeout";
  probeArg?: string;                  // 实际使用的只读参数
  version?: string;                   // 截断到 200 字符
  durationMs: number;
  at: string;
  output?: string;                    // 截断 500 字符
  error?: string;
}
export function probeCommand(command: string, opts: { cwd: string; slot?: string; platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; timeoutMs?: number }): Promise<CommandProbeResult>;
export function probeConfiguredCommands(commands: Record<string,string>, opts: {...}): Promise<CommandProbeResult[]>;
```

**只读探针参数表**（不执行完整配置命令、不产生副作用；按可执行名选择）：

| 可执行 | 参数 | 判定 |
|---|---|---|
| `node`/`npm`/`npx`/`pnpm`/`yarn`/`bun`/`deno`/`cargo`/`rustc`/`pwsh`/`powershell`/`bash`/`sh`/`python`/`python3`/`py`/`uv`/`poetry` | `--version` | exit 0 → `ok` + 版本 |
| `go` | `version` | 同上 |
| `cmd` | `/c ver` | 同上 |
| `make`/`mvn`/`gradle`/`pytest`/`vitest`/`jest` | `--version`（失败再试 `-version`/`-v` 一次） | 成功 ok；全部非 0 → `best-effort`（工具存在但不支持版本 flag，warning） |
| 未知工具 | `--version` 再 `--help` | 任一 exit 0 → `ok`；均非 0 → `best-effort`；spawn `ENOENT`/`EACCES` → `failed`（`ERR-EXEC-010`） |
| 包装器/脚本配置 | 仅探针**包装器本体**；本地脚本/`package.json` script 由 `resolveCommand` 静态检查；不执行脚本 | 本体失败 → failed；本体 ok + 脚本存在 → `ok`（备注 `script-exists`） |

- 探针实现：`child_process.spawn(executable, args, { shell:false, cwd, timeout: 5000, stdio:["ignore","pipe","pipe"], windowsHide:true })`；不经过 `runShell`/宿主 shell；超时 kill → `timeout`（`ERR-EXEC-011` warning）；不写文件到代码目录；输出截断；只读。
- **默认策略**：
  - `req_config(probe=true)`：校验（含 93 解析）通过后对**本次提交的命令**执行安全探针；`failed` 视为错误并**不写 state**（返回含反馈）；`best-effort`/`timeout` 只 warning 并写 state；`skipped`（builtin）不探。默认 `probe=false`（不改变既有 `req_config` 行为/耗时/测试）；`probe:"auto"` 等价于在 `req_dev_start` 执行。
  - `req_dev_start`：配置自检后、基线执行前，自动对全部已配置命令做安全探针（`best-effort` 放行，`failed` 使 `baselineTriage.configOk=false` 并抛错/给反馈，避免「基线跑起来才发现命令不可执行」）；探针结果写 `state.commandProbes`（按槽位保留最新一条）并记事件 `command.probe`；不影响基线 `failures[]` 语义。
  - `req_doctor`：展示最近探针结果与新鲜度；`full` 时重建（见 §4.5）。
  - 缓存：探针结果按 `slot + command + resolvedPath + file mtime`（若可得）或 `version` 缓存；`req_config` 改命令后该槽位缓存失效；`req_verify` 运行前**不**重复探测（避免耗时）；`req_dev_start` 总是重探一次（首次进入开发）。
- 探针失败**不**自动安装/修复；`probe` 结果不写入代码目录。

#### 4.2.4 项目内脚本不硬编码 shell 名

- **`autoDetectCommands`（`src/service/create.ts:51-90`）**：保持输出逐项不变（OPT-11 测试锁定），但实现改为委托 `detectProject`（OPT-11）的 commands；确保不产生 `powershell.exe`/`cmd /c`/`bash` 等绝对 shell 名（现有输出已满足；加测试锁定）。
- **OPT-11 脚手架（`src/scaffold.ts` + `spec/templates/scaffold/**`）**：
  - 构建/清理入口以 `build/build.mjs`（Node，跨平台）为规范实现；`build/build.ps1`/`build/build.sh` 仅作薄包装：`node "$PSScriptRoot/build.mjs" @args` / `exec node "$(dirname "$0")/build.mjs" "$@"`（不含 `powershell.exe`/`bash` 绝对路径；`-Clean`/`--clean` 由 `build.mjs` 解析）。
  - `AGENTS.md` 骨架 §7「构建与工具链约定」追加：验证命令优先 `node build/...` / `npm run ...`；不要在配置命令/生成脚本中写 `powershell.exe`、`cmd.exe`、`/bin/bash` 等具体 shell 路径；需要 shell 时通过 `process.env.ComSpec`/`SHELL` 探测或使用 Node 入口；跨平台说明由模板生成。
  - smoke 脚手架（OPT-07 `build/smoke.mjs`）本身是 Node 入口（`node build/smoke.mjs`），不嵌入 shell 名。
- **模板/检查项**：`BUILD_TOOLCHAIN_DESIGN_TEMPLATE`（`src/constants.ts`，P2 §15 / simple §14）加一条「跨平台入口不硬编码具体 shell 路径」；`CR-18`（代码评审）与 `TS-22`（测试）文案补「脚本/配置命令不含硬编码 shell 路径，跨平台入口可配置/用 Node」；`AGENTS.md` 模板 §7 同步；`docker`/CI 示例若有 shell 名只在说明中用命令名（不写绝对路径）。
- **校验/提示**：
  - `validateVerificationCommand`：HEAD 解析为绝对路径且 basename ∈ `powershell.exe|pwsh.exe|cmd.exe|bash|sh|zsh` → warning `[ERR-EXEC-020]`「配置命令硬编码具体 shell 可执行路径；建议改用可解析别名（pwsh/powershell）或 Node 入口/独立脚本」；不阻断（用户可显式使用）；`req_config`/`req_dev_start` 文本展示该 warning。
  - `req_doctor`：扫描已配置命令与代码目录 `build/**` 中已生成的脚本（仅限本次脚手架生成/已知文件），命中硬编码绝对 shell 路径时列 warning + 迁移建议（`node build/build.mjs` 或移除绝对路径）。
  - 已有模板/脚本迁移提示：`req_doctor`/CR/TS/`AGENTS.md` 约定；不对既有仓库做自动改写。
- **跨平台测试**（无需真实多 OS）：`resolveCommand(..., {platform:"win32"|"darwin"|"linux", env:{PATH:..., PATHEXT:...}})` 纯函数测试；探针用临时目录中的 Node 假可执行脚本；脚手架生成物用文本断言不含 `powershell.exe`/`cmd.exe`/`/bin/bash`（允许注释/说明中作为「禁止示例」出现时需明确标记：测试检查生成的可执行/配置内容，而非文档说明文本）。

#### 4.2.5 接口/错误码/文件改动清单（93）

| 文件 | 改动 |
|---|---|
| `src/command-resolve.ts`（新） | 解析器/别名表/包装器链/候选/安全（消费 `command-grammar`） |
| `src/command-probe.ts`（新） | 只读探针、参数表、超时/截断/缓存键 |
| `src/config-check.ts` | 槽位/空/换行/引号等保留；`hasExecutableOnPath`/`firstCommandToken`/`executableHead` 迁入 `command-resolve` 或保留兼容导出；`validateVerificationCommand(s)` 委托解析器并输出统一反馈；`missingRequiredCommands` 不变 |
| `src/service/create.ts` | `configureCommands` 先校验后写；`probe` 参数（false/true/"auto"）；`autoDetectCommands` 委托（OPT-11）且输出不变；`req_config` 增 `probe` schema（`index.js:358-380`） |
| `src/service/dev.ts` | `startDevelopment` 探针；`runConfiguredCommands` 缺命令/执行前错误附统一反馈；不改执行语义（`runShell` 仍走宿主 shell） |
| `src/types.ts` | `RequirementState.commandProbes?`；`RequirementConfig` 不变（probe 结果不进 config） |
| `src/constants.ts`/`roles.js`/`src/service/common.ts` | 简报/检查项/角色指令加探针与 shell 无关约定；`req_doctor` 文本 |
| `src/scaffold.ts`（OPT-11）+ `spec/templates/scaffold/**` | 生成物 Node 入口/薄 wrapper/AGENTS §7；若 29/OPT-11 先落地则在其 PR 内改 |
| `index.js` | `req_config` 增 `probe`；`req_doctor` 增 `full`（§4.5）；描述同步 |
| `docs/SPEC.md`/`README.md` | 命令解析/别名/探针/错误反馈/脚本约定 |
| 测试 | `test/command-resolve.test.mjs`、`test/command-probe.test.mjs`、`test/shell-independent-scripts.test.mjs`（新）；扩展 `test/baseline-triage.test.mjs`、`test/plugin.test.mjs` |

#### 4.2.6 测试正反例（93）

1. **别名/路径**：`platform:"win32"` 下 `powershell -File build/check.ps1` → 解析到 `pwsh.exe`/`powershell.exe`（按可用候选），wrapperChain `[powershell -File]`、`targetExists` 按文件存在；`python -m pytest`（win：`python.exe` 或 `py.exe`；linux：`python3` 别名）→ `ok`，`aliasOf` 正确；`python3 script.py` 目标存在/不存在分别 ok/`ERR-EXEC-003`；`npx vitest run` → 包装器本体 ok、目标不静态断言，`ok`；`npm run build`：`package.json` 有 build → ok，无 → `ERR-EXEC-004` 且列出可用 scripts；`pnpm exec vitest run`/`yarn test`/`bunx vitest run`/`uv run pytest`/`poetry run pytest` → 本体缺失时 `ERR-EXEC-002`（不误报内部工具）；`cmd /c ...` 在 posix → `ERR-EXEC-005`；`"C:\Program Files\nodejs\node.exe" scripts/check.mjs` → ok；相对 `./build/build.mjs` → ok/不存在 `ERR-EXEC-003`；含空格路径、引号、环境变量前缀 `PYTHONPATH=src pytest -q` → ok；`& "C:\Program Files\PowerShell\7\pwsh.exe" -File build/check.ps1` → ok（90c 语法）。
2. **失败反馈**：未安装工具（`definitely-not-a-tool-xyz`）→ `ERR-EXEC-001`；消息含原命令、可执行头、解析后的命令、已尝试 PATH/常见位置候选（截断但含数量）、候选示例、原因、可复制修复建议、协议 id；配置阶段与 `req_dev_start`/`req_verify` 文案一致；敏感目录脱敏（构造 `C:\Users\alice\...` → 输出不含 `alice` 或显示 `C:\Users\<user>`）；多命令多问题一次报全；旧文案子串仍在。
3. **安全**：`npm test; rm -rf /`、`node x | tee`、`a && b`、`$(which node)`、未闭合引号、`{targets}` 在非 targeted 槽位 → `ERR-PROTO-030`（90c），`resolveCommand` 不执行任何进程；`formatTarget` 注入字符仍拒绝。
4. **探针**：临时 Node 脚本模拟工具（输出 `v1.2.3`）→ `probe:ok/version`；脚本退出 1 且忽略 `--version`/`--help` → `best-effort`（warning，不阻断）；不存在的可执行（解析成功但执行时删除/权限）→ `failed` → `req_config(probe=true)` 拒绝且不写 state；`req_dev_start` 探针 failed → `configOk=false` 且不跑基线；`sleep` 超时（假脚本 setTimeout）→ `timeout` warning；`probe=true` 不执行完整命令（假脚本记录调用参数，仅见 `--version`）；`package.json` script 不存在在解析阶段即失败，不进入探针；探针结果写入 `state.commandProbes`、事件 `command.probe`；默认 `probe=false` 不 spawn。
5. **脚本 shell 无关**：`autoDetectCommands` 对 6 种 fixture 输出与现状逐项一致且不含 shell 绝对路径；OPT-11 脚手架生成物（`build.mjs`/薄 wrapper/`AGENTS.md` §7）不含 `powershell.exe`、`cmd.exe`、`/bin/bash` 等硬编码绝对 shell 路径（说明性文字用例除外）；`validateVerificationCommand` 对 `C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -File x.ps1` 给 `ERR-EXEC-020` warning 仍 `ok`；`req_doctor` 列出硬编码建议；跨平台（platform 注入）解析结果一致/符合预期。
6. **兼容**：旧配置（`npm test`、`pytest`、`go test ./...`）解析/校验结果不回归；旧测试断言旧错误文案保持通过；`req_config` 不传 `probe` 行为不变。

#### 4.2.7 风险与迁移（93）

| 风险 | 缓解 |
|---|---|
| 别名猜测错误（如 `python` 指向 WindowsApps 占位符） | WindowsApps 命中标 `windows-app-alias`/`verified:false`，探针失败时 `ERR-EXEC-005` 建议完整路径/安装；不自动安装；候选全部列出 |
| 包装器内工具在虚拟环境，不在 PATH 被误报 | `uv run`/`poetry run` 等只校验包装器本体，内部工具不静态断言；`python -m` 只校验 python；warning 标记 best-effort |
| 探针启动进程/副作用 | 只读参数表 + `shell:false` + 5s 超时 + 无 cwd 写入；不执行配置命令/脚本；`probe` 默认关闭，仅显式或 `req_dev_start` 执行；纯函数测试记录调用参数 |
| 附加延迟 | PATH/常见位置有限候选（exists 为主）；探针仅配置/开发启动一次；`req_verify` 不重探；结果缓存 |
| 别名表过期（新工具/新路径） | 表可在实现中扩展；`browserPath`/完整路径永远可用；错误给出候选与手工写法；协议/文档由表生成（OPT-03/88） |
| 安全放宽 | 仅放宽**解析**，词法/注入仍由 90c 拒绝；不执行解析结果；`&` 前缀、`{targets}`、引号规则原样；`shell-run` 执行语义不改 |
| 与 90c/32/29 重叠 | 90c 提供词法与包装器白名单；93 只加解析/候选/反馈/探针；32 基线槽位不变；29/OPT-11 生成物遵守 shell 无关约定 |
| 兼容 | 旧命令合法即通过；旧错误关键词保留；`SHELL_BUILTINS` 兼容；`.ps1` 头部规则仅新增（旧命令若合法带 shell 则按新规则解析）；`req_config` 新参数可选 |

---

### 4.3 TODO 94：基线后置/待创建验证目标建模与自动分诊（P1，2026-12-18 新增）

#### 4.3.1 数据模型与声明入口

**声明**（两处等价，合并去重；以 `req_dev_start` 为准覆盖同名 command）：

1. `req_config({ commands, baselineDeferred: DeferredBaselineTarget[] })` —— 存 `state.config.baselineDeferred`（需求级配置；可提前在开发前声明）。
2. `req_dev_start({ ..., deferredBaselineCommands: DeferredBaselineTarget[] })` —— 合并进 `state.config.baselineDeferred` 并写 `state.baselineTriage.deferred[]`。

**字段约束（`validateDeferredDeclarations`）**：

| 字段 | 约束 | 失败码 |
|---|---|---|
| `command` | 必须是已配置命令槽位（`state.config.commands[command]` 非空）；且属于 32 的基线白名单/显式选择（`effectiveBaselineSlots(state)`，至少 build/unit/functional；不再默认全槽位）；**`targeted` 不接受声明**（不进入基线，测试目标走缺陷回归；`ERR-BASE-004`） | `ERR-BASE-001/004` |
| `targets` | 非空数组（≤20 项）；每项为 `codeDir` 内相对路径：无绝对路径/盘符/UNC/`..`/NUL/控制字符；不允许指向 `.requirements/`、`.requirements` 镜像、`docs/REQ-*`、`**/evidence/**`、缓存/结果产物目录（`classifyDeliverable` 为 `allowed:false` 的路径）——避免用「将创建的证据文件」当验证目标；允许目录（以 `/` 结尾）或文件；glob 不支持（`ERR-BASE-001` 并给示例） | `ERR-BASE-001` |
| `reason` | 非空、去空白后 ≥4 字符、非占位（无/待定/TBD/…） | `ERR-BASE-001` |
| `createdBy` | 可选；若填，须含 `REQ-/FP-/MOD-/任务` 等来源标识或非空说明 | warning |
| 重复 | 同一 command 多条声明合并 targets（去重）；同一 target 不可同时声明给两个 command（`ERR-BASE-001`，避免「目标存在所以两个命令都跑」的歧义） | `ERR-BASE-001` |

**为何不允许未配置的命令声明**：基线自检（`missingRequiredCommands`，`config-check.ts:159-163`）仍要求 build/unit/functional 已配置；新槽位（如 smoke）若未配置本就不在基线（32），无需延后。声明只解决「命令已配置，但本需求才创建它要执行的目标」这一真实场景，不把「命令还没配」混进基线分诊。

**与预期失败（`baselineExpectedFailures`）的区分**：

| 概念 | 语义 | 记录 | 最终结论 |
|---|---|---|---|
| `expected: true`（legacy 手工标注） | 命令真实运行并失败，但这是已知/预期失败（如仓库既有失败） | `baselineTriage.failures[]` | 仍需要最终验证证据；expected 只影响基线分诊，不影响开发/测试出口 |
| `deferred`（新） | 命令**未运行**，因为其声明的目标在基线时尚未创建 | `baselineTriage.deferred[]` | 目标创建后自动成为必过槽位；最终未创建/未通过均阻断 |
| 合法但无失败 | 命令运行且 exit=0 | 不记 | 正常 |

**`baselineTriage` 示例**：

```json
{
  "completed": true,
  "configOk": true,
  "failures": [],
  "reason": "新测试脚本与构建产物由本需求创建",
  "triagedAt": "2026-12-18T10:00:00+08:00",
  "deferred": [
    {
      "command": "unit",
      "targets": ["test/unit/feature.test.mjs"],
      "reason": "本需求新增单元测试文件，基线时尚未创建",
      "createdBy": "FP-001",
      "status": "pending",
      "missingTargetsAtBaseline": ["test/unit/feature.test.mjs"],
      "declaredAt": "2026-12-18T10:00:00+08:00"
    }
  ]
}
```

#### 4.3.2 基线前存在性检查与自动分诊（`startDevelopment` 流程改造）

在现有 `startDevelopment`（`dev.ts:161-274`）中，配置自检通过、`baseCommit`/分支就绪后：

```
declarations = normalize(merge(state.config.baselineDeferred, input.deferredBaselineCommands))
validate → 任何 issue → 抛错（不改 state/baselineTriage；提示示例）
baselineSlots = effectiveBaselineSlots(state)          // 32：默认 build/unit/functional + 显式选择
commandsToRun = []
deferred = []
for each slot in baselineSlots (保持原顺序):
  decl = declarations.find(d => d.command === slot)
  if !decl: commandsToRun.push(slot); continue
  missing = decl.targets.filter(t => !existsInCodeDir(t))   // 实时文件系统检查（目录视为存在非空才存在的目标？数组/目录：存在即可；非空检查留给最终验证）
  present = decl.targets.filter(t => existsInCodeDir(t))
  if missing.length === decl.targets.length:                 // 全部不存在 → 自动延后
     deferred.push({...decl, status:"pending", missingTargetsAtBaseline: missing})
     continue                                                  // 不执行
  if present.length > 0:                                     // 任一存在 → 按正常命令执行
     commandsToRun.push(slot)
     // 若声明了 deferred 但目标已存在：记 warning + 该声明在本次基线不生效（仍可保留待最终验证）
     state.baselineTriageDeferredSkippedReason(slot) = "target-exists-at-baseline"
run baseline only on commandsToRun
failures = non-zero results
completed = failures.every(expected) && deferred 声明全部合法（无 deferred 目标在基线前已存在导致命令失败且未 expected）
state.baselineTriage = { completed, configOk:true, failures, reason?, triagedAt, deferred }
state.developmentStartedAt = nowIso()  // 仅当 completed===true（与现状一致）
事件：baseline.deferred.declared（每条）/ baseline.deferred.promoted? 不在此处
```

**关键规则**：

- **必须全部 target 都不存在才延后**：只要有一个声明目标已存在，就运行该命令（若失败按现有 `expected` 分诊；不会被自动 deferred 掩盖）。这样一个「半成品」目标不会导致命令被跳过。
- **未声明但失败**：保持现状（`completed=false`，提示 `baselineExpectedFailures`）；错误文案追加一行：
  `若该失败是因为本需求才创建的测试/脚本/产物在基线尚不存在，请在 req_dev_start(deferredBaselineCommands=[{command:"unit", targets:["test/..."], reason:"..."}]) 中声明后重试（系统将自动延后该命令，且最终验证必须通过）；不要用 baselineExpectedFailures 标注这类情况。`
- **已声明但目标在基线已存在**：正常执行；若作者误以为会 deferred 而失败，提示同上（让作者删除/修正声明或按 expected 标注真实预期失败）；`baselineTriage.deferred` 中该条状态记 `created`（但不等于已验证）。
- **自动分诊**：基线结果 `failures` 只包含真实运行的命令；deferred 不进入 `failures`、不计为 expected；`completed` 为 true 时 `developmentStartedAt` 正常写入；deferred 的存在不会阻止开始开发。
- **基线执行槽位**：遵循 32 的 `effectiveBaselineSlots`（默认 build/unit/functional；显式选择如 lint/nfr 可进入）；本设计不改变 32 的白名单，只在其上判定 deferred。若 32 未落地，则按当前「全部已配置命令」执行并仅对声明 deferred 的已配置非 targeted 槽位生效（兼容过渡；PR 依赖标注）。
- **失败/异常**：`runConfiguredCommands` 对某个 deferred 命令**不调用**；该命令不产生 baseline 证据；基线证据只属于真实跑的命令。
- **目标存在性检查**：`existsInCodeDir(target)` 用 `path.join(codeDir, target)` + OPT-12 `resolveInside` 确认不逃逸；目录存在即可（最终验证时要求非空？不强制，只要命令证据通过；若目标是目录且空，构建/测试自会失败）。
- **状态写入**：`baselineTriage` 更新在 `withState` 锁内；基线命令执行仍在锁内（与 32 的「移出长锁」改造协调：若 32 已把执行移出锁，则记录/预检仍在锁内，执行结果回收后写 triage；本设计不新增锁语义）。

#### 4.3.3 入口提示与角色简报

- `req_dev_start` 工具描述（`index.js:543-555`）加 `deferredBaselineCommands` 参数与示例；`req_config` schema 加 `baselineDeferred`。
- `development` 简报（`src/constants.ts:1718/1744` 附近标准/简易）、`src/service/common.ts:440` 开发者指令、`roles.js:243/248`：
  - 追加：「基线前若本需求才创建**测试文件/脚本/构建产物**，用 `req_config(baselineDeferred=[{command,targets,reason}])` 或 `req_dev_start(deferredBaselineCommands=[...])` 显式声明；系统在目标不存在时自动延后该命令并要求最终验证通过。未声明的新目标失败不要用 baselineExpectedFailures 掩盖。」
  - 示例命令；
  - 强调「声明只影响基线；最终（development 出口/testing/GA）目标必须存在且有当前行为指纹下通过证据，不得豁免」。
- `req_dev_start` 失败文案（`completed=false`）追加 deferred 提示（见上）；`req_config` 校验 deferred 声明在写入前完成（先校验后写，与 93 一致）。
- README/`docs/SPEC.md` 的「基线分诊」章节补充 deferred 语义、与 expected 的区别、示例。

#### 4.3.4 最终验证自动切换必过（`src/baseline-policy.ts` + `gates.ts` + 服务层同步）

**实时判定（门禁，不写 state）** `deferredBaselineBlockers(state, ctx)`：

- 对 `state.baselineTriage?.deferred ?? []` 每一项：
  1. **目标必须存在**：实时检查 `targets` 全部存在（`existsInCodeDir`，OPT-12 安全）。任何缺失 → blocker `ERR-BASE-002`：
     `基线后置目标未创建：unit(目标 test/unit/feature.test.mjs；来源 FP-001，原因 …)。基线时已延后该命令，但最终验证要求目标必须存在；请在代码目录创建并提交目标后运行 req_verify。`
  2. **目标存在 ⇒ 命令成为必过槽位**：按阶段证据矩阵（59/I3）与槽位指纹（91）检查该 command 的最新非 baseline 证据：`exitCode===0`、当前行为/测试槽位指纹相等（`build←behavior`；`unit/functional←behavior+test`；`smoke←behavior`；`nfr←behavior+test`；`lint←behavior+test`；`targeted` 不在 deferred）。无证据/失败/过期 → blocker `ERR-BASE-003`（列证据 ID/失败原因/需重跑命令）。
  3. 对 `state.stage` 的判定：`development` 出口（`gates.ts:408-449`）对**所有** deferred command 生效（不只是 build/unit/functional；smoke 同时由 smoke 门禁检查，nfr 由 NFR 门禁检查，lint 也纳入）；`testing`/`ga_analysis` 对 build/unit/functional 及 59 矩阵要求的槽位生效（deferred 中的 lint/smoke/nfr 按各自门禁；为避免重复，统一由 `deferredBaselineBlockers` 额外检查「deferred 且 target 存在」的命令证据，并复用统一证据选择器 `evidenceFingerprint`/`slotEvidenceBlockers`，不另写第二套）。
  4. **不再豁免**：`baselineTriage.completed`、`expected`、`acceptedItems` 均不能免除上述 blocker；`smoke:browser` 接受只影响浏览器层，不影响「smoke 命令/目标/证据」存在性要求；若目标永远无法创建，只能走变更流程（CR）改写设计/测试计划（产生新基线语义），不能通过 deferred 静默跳过。
- **状态同步（服务层）** `syncDeferredBaseline(state, now)` 在 `req_verify`、`req_dev_start`、`req_advance`（计算门禁前/后）调用（锁内）：
  - 对每条 deferred：`missingTargets` 实时算；`status`：
    - `pending`：所有 targets 仍缺失；
    - `created`：至少一个 target 存在但尚未全部存在或尚未有通过证据；
    - `verified`：targets 全部存在 + 有当前指纹下通过的该 command 证据（`evidenceId` 记录）；
    - `missing`：离开 `development` 或进入 `testing`/`ga_analysis` 时仍缺失（事件 `baseline.deferred.missing`，阻断由实时判定给出）；
  - 状态迁移写事件 `baseline.deferred.promoted`（pending→created/verified）与记录 `promotedAt`/`verifiedAt`/`evidenceId`；`pending` 在基线后首次有 target 存在时 `promotedAt = now`。
  - **不改** `baselineTriage.completed` 的历史值（它是基线时点结论；最终要求由实时 `deferredBaselineBlockers` 决定）。
- **门禁接线**：
  - `gates.ts` 的 `development` 分支：在现有基线分诊三态（`:411-425`）之后（不替代）追加 `for (const b of deferredBaselineBlockers(state, ctx)) out.blockers.push(b)`；`testing`/`ga_analysis` 同样追加（`gates.ts:470-527`）。
  - 证据判定统一调用 91 的 `slotEvidenceBlockers`/`evidenceIsFresh` 或 59 的证据选择器（未落地时用现有 `evidenceFingerprint` `gates.ts:218-240` 并按 legacy `codeFingerprint`；不新写比较逻辑）。
  - `req_verify`：运行完成后同步状态；如果 deferred 目标因此变成存在，记录 promoted；`req_advance` 被阻断时状态里的 blocker 文本含 deferred 明细（`common.statusText` 追加「基线后置目标」段：command/targets/status/当前 blocker）。

**与 32/9/59/90/93 的协调**：

| 条目 | 关系 |
|---|---|
| 32（基线安全槽位/去重） | 32 决定基线运行哪些槽位；94 只在其中判定 deferred；`targeted` 永不进入基线也不接受 deferred；自动探测去重不受影响（deferred 记录只按 key） |
| 9/IMP-0027 | 保留自检、`baselineExpectedFailures`/`baselineReason`、`completed/configOk` 语义；94 只新增 `deferred` 字段与自动延后；old state 无 deferred → 行为不变 |
| 59/I3 证据矩阵 | 最终必过槽位复用阶段矩阵与证据选择器；`deferred` 不改变「哪些槽位必需」，只保证这些槽位在目标创建后真的被要求（并额外保证 deferred 目标存在） |
| 91 槽位指纹 | 证据新鲜度按槽位（build←behavior；unit/functional←behavior+test 等），改文档不使 deferred 验证失效；源码变更使旧证据过期并阻断 `ERR-BASE-003` |
| 90/93 | 命令文法/解析/探针在基线前已执行（93 的 `req_dev_start` 探针）；deferred 命令的**目标脚本**可能尚不存在——探针在基线前解析命令时**不得因 deferred 目标不存在而阻止**（94 在探针后/配置校验中把「声明 deferred 且 target 缺失」导致的 `ERR-EXEC-003` 降为 warning/延后；命令本体仍须可解析）。这是 94 与 93 的接口约定：`validateVerificationCommands(commands, cwd, { deferredTargets })` 对 deferred 声明的缺失目标路径不报错。 |
| 13/36/39 | 目标路径不得是过程产物/证据目录；`baselineTriage.deferred` 在 state（控制目录），不入 git；全仓审计/忽略与 94 无冲突 |

#### 4.3.5 状态/事件/接口/文件改动清单（94）

| 文件 | 改动 |
|---|---|
| `src/types.ts` | `DeferredBaselineTarget`/`DeferredBaselineRecord`；`BaselineTriage.deferred?`；`RequirementConfig.baselineDeferred?` |
| `src/baseline-policy.ts`（新） | 声明校验/规范化、基线前目标存在性检查、`deferredBaselineBlockers`、`syncDeferredBaseline`、目标安全校验、与槽位矩阵/证据选择器的适配 |
| `src/service/dev.ts` | `startDevelopment` 合并声明/预检/跳过/记录/deferred 提示；`verify` 同步 promoted；`req_advance` 的调用点同步（`src/service/review.ts`/`clarify.ts` 对应函数，或 `withState` 内 `canAdvance` 前后） |
| `src/gates.ts` | development/testing/ga_analysis 追加 `deferredBaselineBlockers`（不替换 59 矩阵/基线三态） |
| `src/config-check.ts` | `validateVerificationCommands` 接收 deferred 目标集合，避免 93 探针/解析对尚未创建的目标误报（仅降级为 warning；命令本体仍必须可解析） |
| `src/service/common.ts` | `statusText` 追加「基线后置目标」段（command/targets/status/blocker）；`brief` 同步提示 |
| `src/constants.ts`/`roles.js`/`index.js` | 简报/角色指令/deferred 示例；`req_config` 增 `baselineDeferred` schema；`req_dev_start` 增 `deferredBaselineCommands` schema；`req_status` 描述 |
| `README.md`/`docs/SPEC.md` | 基线分诊章节：expected vs deferred、自动分诊、最终必过、示例 |
| 测试 | 扩展 `test/baseline-triage.test.mjs`；新建 `test/baseline-deferred.test.mjs`；夹具 `test/fixtures.mjs`/`gate-fixtures.mjs` 同步 |

#### 4.3.6 测试正反例（94）

**正例**：

1. 新仓库 + `unit` 命令 `node --test test/unit/*.test.mjs`（基线时文件不存在）；`req_config({baselineDeferred:[{command:"unit",targets:["test/unit/feature.test.mjs"],reason:"本需求新增单测",createdBy:"FP-001"}]})` → `req_dev_start`：`unit` 被延后未执行、不产生 baseline unit 证据；`failures` 无 unit；`completed:true`、`developmentStartedAt` 写入、`baselineTriage.deferred[0].status:"pending"`；返回文案列出 deferred 与「最终必过」提示。
2. 实现后创建目标并运行 `req_verify(names=["unit"])` 通过 → `status:"verified"`、`evidenceId` 记录、事件 `baseline.deferred.promoted`；`development` 门禁（build/unit/functional 证据齐全 + 目标存在）通过；`testing`/`ga` 同样通过（按 59 矩阵）。
3. `build` 命令目标为 `dist/app.js`（构建产物）声明 deferred：基线时 `dist` 不存在 → 跳过；实现后 `req_verify(names=["build"])` 产出 `dist/app.js` 且证据通过 → verified；`testing` 出口通过。仅创建目标但未运行 `build`（无证据）→ `ERR-BASE-003` 阻断（即使目标存在）。
4. `smoke` 为显式选择进入基线的槽位并声明 deferred（目标 `build/smoke.mjs`）→ 基线不执行 smoke；创建后 `req_verify(names=["smoke"])` 通过 → verified；UI 需求仍走 smoke 协议/浏览器接受，不因 deferred 放宽。
5. 基线 **已存在** 目标且命令通过 → 正常执行、无 deferred 记录（或声明记为 created 但不跳过）；基线已存在且失败 → 按现有 expected 分诊（不自动 deferred），未 expected → `completed:false`。
6. 未声明的新目标失败 → `completed:false`，返回文案含 deferred 示例；补声明后重跑 `req_dev_start` → 自动延后并 `completed:true`。
7. 通过 `req_config` 与 `req_dev_start` 两处声明同一 command/target（去重）→ 合并为一条；同一 target 声明给两个 command → `ERR-BASE-001` 并给示例。
8. legacy：旧 state（`baselineTriage` 无 `deferred`、config 无 `baselineDeferred`）→ 与现状逐字一致；旧夹具全绿；旧 `baselineExpectedFailures` 仍工作。

**反例**：

1. 目标从未创建 → `development` 出口/`testing` blocker `ERR-BASE-002`（列出 target/createdBy/reason），即使其他证据全绿；不因 `baselineTriage.completed=true` 放行；`testing`/GA 同样阻断（事件 `baseline.deferred.missing`）。
2. 目标只创建了一部分（`targets:["test/a.mjs","test/b.mjs"]`，只创建 a）→ 最终阻断 `ERR-BASE-002` 列出缺失 b；基线时若 a 已存在则**不延后**、正常执行（若失败走 expected）。
3. deferred 声明 `targeted` → `ERR-BASE-004`（说明 targeted 不进基线/走缺陷回归）；声明中的 command 未配置 → `ERR-BASE-001`；`targets:[]`/非法路径（`../x`、绝对路径、`.requirements/x`、`docs/REQ-1/x`、`tests/evidence/x`、glob）→ `ERR-BASE-001`；`reason` 占位/过短 → `ERR-BASE-001`；这些错误不写 state/不开始开发。
4. 目标存在但 deferred command 无当前证据/证据失败/证据是旧行为指纹 → `ERR-BASE-003` 阻断；仅改 README 使 doc 指纹变化 → 行为/测试指纹不变，deferred 证据仍有效（91 联动）；改源码/测试 → 对应槽位失效并阻断，重跑通过后恢复。
5. 试图用 `acceptedItems`（任意键）豁免缺失目标/缺失证据 → 仍阻断（deferred 不读取 upgrades）；`smoke:browser` 接受不影响 deferred。
6. 目标在基线后创建但 `req_dev_start` 已 `completed` → `status` 同步为 created/verified；不重复创建 deferred 记录、不重复发 declared 事件。
7. 目标在基线前临时创建后删除（存在性抖动）→ 基线执行（因当时存在）；最终目标缺失 → `ERR-BASE-002`；证据是否有效按实时指纹/证据判定。
8. 基线命令声明 deferred 但命令本体不可解析（93）→ 配置自检仍阻断（deferred 不豁免命令解析）；命令本体可解析但目标脚本缺失 → 配置自检不阻断（deferred 语义），基线跳过，最终要求目标存在与证据通过。

#### 4.3.7 风险与迁移（94）

| 风险 | 缓解 |
|---|---|
| 被当作绕过最终验证 | 目标必须存在 + 当前槽位证据通过；`completed`/expected/acceptedItems 均不放行；目标路径不能是过程产物/证据目录/glob；`targeted` 不接受；最终门禁独立于基线结论 |
| 目标声明滥用（把真实失败说成「以后才创建」） | 基线前存在性检查：任一 target 已存在即正常执行；未声明失败不自动延后；只在错误中提示；`reason`/`createdBy` 审计；评审可见 `baselineTriage.deferred`（review-input/dev-report 可选展示） |
| 与 32 白名单冲突 | 以 `effectiveBaselineSlots` 单一来源；不在白名单内的槽位不接受声明（`ERR-BASE-004`/`ERR-BASE-001`）；32 先落地 |
| 与 93 探针冲突（目标脚本尚未创建） | 接口约定：deferred 目标缺失导致的「本地脚本不存在」不阻断配置自检（降级 warning），但命令本体/包装器必须可解析；探针只探本体；最终证据必须通过 |
| 状态/指纹联动复杂 | 复用 59 证据矩阵 + 91 槽位选择器，不另写比较；`baselineTriage.deferred` 只作记录，实时判定由 `deferredBaselineBlockers` 计算 |
| 迁移 | 全部新字段可选；旧 state 无 deferred → 旧行为；`req_config`/`req_dev_start` 旧参数不变；新增参数可选；测试夹具按需补 deferred 用例，不修改旧断言 |
| 并发/锁 | 预检与记录在 `withState` 锁内；基线执行若按 32 移出长锁，则在锁外执行后回收结果再写 state（不新增锁语义） |

### 4.4 现有条目补充：TODO 35 升级记录结构化引用与接受清单一致口径（P0，E8+N3+A5.5，2026-12-18 补充）

> 本节是 TODO 35 的细化，不新增编号。原有修复目标（统一匹配器/精确 ID/去 `decision` 自由文本/待定约束绑定 ESC）全部保留并在此基础上落细。

#### 4.4.1 结构化引用与接受键（`src/escalation-match.ts`）

**统一引用写法**：任何「被接受的项」都写成 `升级ID` + `接受项键` 的组合；正文只做说明，不参与匹配。

| 载体 | 结构 | 示例 |
|---|---|---|
| 测试报告 §7 计划 vs 实际 | `TC | 计划 | 实际结果 | 证据ID | 升级ID | 接受项键`（新增最后一列；`升级ID` 可多值） | `TC-007 | 通过 | 未执行 | — | ESC-002 | TC-007` |
| 测试报告 §8 未覆盖/未自动化条目 | `条目 | 类别/原因 | 升级ID | 接受项键 | 接受结论`（新增列；保留原四列语义） | `TC-009 | 人工走查 | ESC-003 | TC-009、UI-004 | 真人接受：…` |
| 测试计划风险行 | 行内 `条目前写 升级ID；接受项键：<key1>、<key2>`，或紧凑 `ESC-001[TC-007]` | `TC-010 人工走查（ESC-001；接受项键：TC-010）` |
| 约束继承/新增（P2 §14、P1 §12、simple §13 等所有约束表） | 约束表新增第 4 列 `接受项键`；`来源/依据` 仍须含 `ESC-NNN` | `数据库可空 | 待定 | ESC-004 | 数据库可空`（键可以是规范化约束标签或显式键） |
| 评审意见/材料 | 评审结论引用 ESC 时附带 `接受项键`（材料展示接受键；评审提交不新增字段） | 材料「已接受的升级与豁免」表增加 `接受项键（canonical）` 列（由 `review-input.ts:303-311` 生成） |
| 交付文件接受 | 键 `file:<path>`；源 `reconcile.ts:71-99` | `acceptedItems:["file:src/ui/missing.css"]`（路径精确，不做子串） |
| 范围蔓延接受 | 键 `scope:<path>`；`scope:*` 仅显式 | 与 `review-scope.ts:170-180` 现有格式一致，改由统一匹配器 |
| smoke 接受 | 键 `smoke:browser` | 保持现有升级；匹配器单源 |
| TC 部分接受 | 键 `TC-nnn` | 供第 47/58 项复用 |

**键类型与规范化**（canonicalAcceptanceKey）：

| 类型 | 判定 | 规范化 | 匹配 |
|---|---|---|---|
| `id` | `^[A-Z]{2,6}-\d{2,4}$`（大小写归一后） | 大写、trim | `===`；禁止子串/前缀 |
| `namespace` | `^[a-z][a-z0-9-]*:.+$` | 命名空间小写；`file:`/`scope:` 路径转 `/`、去 `./`、去尾 `/`；`nfr:<ID>` 的 ID 大写；其余保留；空值非法 | `===`；路径按规范化精确；通配仅 `scope:*`（显式）匹配所有 `scope:` |
| `label` | 其余（非空、规范化后 ≥2 字符） | trim、去反引号/`*`、合并空白、全角标点→半角、ASCII 小写 | `===`；禁止双向子串 |
| `wildcard` | 完整项 `*` 或 `全部` | 原样 | 匹配任意键（仅在已 resolved 的升级上生效；不允许出现在 `接受项键` 单元格的中间，必须是完整项） |

- `acceptedItems` 存储：`req_escalate(resolve)` 对每项 `canonicalAcceptanceKey` 校验——空/无效/全标点/单字符 label → 抛出 `ERR-ESC-003`（不写 state）；有效则保存**用户原文**（审计）并同时写 `acceptedItemKeys: string[]`（canonical，匹配用；`Escalation` 新增可选字段）。旧 state 无 `acceptedItemKeys` → 按 `acceptedItems` 现场 canonical（兼容）。
- `decide` 不再参与任何匹配：`escalationDisposesPendingConstraint` 删除 `decision` 回退；`checkAcceptedEscalation`/`checkRiskEscalationLine` 只用键。
- **文档内解析** `parseEscalationRef(text)`：
  - 提取所有 `ESC-\d{3}` 作为引用 ID；
  - 若存在 `接受项键：`（或 `accepts:`）段落 → 该段落内以 `、,，;；` 分隔的值即键列表（值可含 `:` 路径/ID）；否则从文本中提取**显式键 token**：ID 模式、`namespace` 模式（`smoke:browser`、`file:...`、`scope:...`、`nfr:...`、`policy:...`）；紧凑 `ESC-001[TC-007]` 的括号内同样按上述分隔；
  - 对「条目/约束」单元格：若 `接受项键` 列存在且非空 → 用该列；否则 legacy 推导：提取单元格中的显式键 token；若没有 token，则把整个单元格规范化 label 作为唯一键（精确比较；不再与整行文本比较）；
  - 整行风险（正文）：必须有显式键；若只有 `ESC-xxx` 而无键 → 新需求 error（`ERR-ESC-002`，附示例）；legacy warning + 推导（提取显式 token；没有则取整行里引用 ESC 之前的短语的规范化 label，但仅当升级 `acceptedItems` 中存在完全相同 label；否则 error 给可接受键清单）。**不再用整行正文做子串匹配**。

#### 4.4.2 模板与工具

- `src/constants.ts` 模板更新：
  - test-report §7 表头加 `接受项键`；§8 表头加 `接受项键`（在 `升级ID` 后）；模板提示行说明「`接受项键` 必须是该升级 `acceptedItems` 中的规范化键（ID/路径/命名空间/label，精确匹配；`*`/`全部` 需显式）」。
  - 风险条目提示：`未自动化/人工走查/无法测量条目必须在同行写出 升级ID 与 接受项键（如 ESC-001；接受项键：smoke:browser）；正文说明不参与判定`。
  - 约束表模板（P1/P2/simple）加 `接受项键` 列；示例行补键。
  - test-plan 风险相关提示同步；`§14 界面验证分层`（§4.1.6）复用同一键写法。
- `index.js`：
  - `req_escalate` 描述更新：`acceptedItems` 存**精确键**（ID/路径/命名空间/label），提交时规范化并返回 canonical 列表；`resolve` 响应展示 `acceptedItems` + `acceptedItemKeys`。
  - `req_status`/`review-input` 展示已接受键的 canonical 形式。
  - 无新工具；不新增 schema 字段（`acceptedItems` 语义收紧，旧输入合法项继续可用；旧自由文本若无法规范化 → `ERR-ESC-003` 提示改用精确键）。
- `src/service/ga.ts:259-270`：`acceptedItems` 去重后逐项 canonical 校验；错误一次列出无效项与示例；写 `acceptedItemKeys`；事件 `escalation.accepted.items`。
- 迁移模式：`state.escalationRefMode?: "legacy" | "structured"`（缺省 legacy）。新需求创建写 `structured`；structured 下缺 `接受项键` 列/正文风险无键 → `ERR-ESC-002`（error）；`legacy` 下允许推导但发 warning 「补 `接受项键` 以使用结构化引用」；**匹配规则两种模式一致（精确键），不因 legacy 恢复子串**。

#### 4.4.3 单一匹配器与各校验点接线

`src/escalation-match.ts` 导出：

```ts
export function escalationAcceptsKey(esc: Escalation | undefined, key: string): boolean;
export function escalationAcceptsKeys(esc: Escalation | undefined, keys: string[]): boolean;   // 全部键都要被接受
export function escalationAcceptsAnyKey(esc: Escalation | undefined, keys: string[]): boolean; // 任一键（同一升级对一行多引用时的语义见下）
export function escalationAcceptsText(esc: Escalation | undefined, text: string): boolean;      // 兼容：文本 → parseEscalationRef → 任一键/无键则 label 精确
export function describeAcceptableKeys(esc: Escalation | undefined, expected?: string[]): string;
```

| 调用点（现状位置） | 现状 | 补强后 |
|---|---|---|
| `validation.ts:2265-2296` `escalationAcceptsText` | 双向子串 | 改为 re-export 兼容包装：`parseEscalationRef(text)` 得到 keys；无 keys → 整段规范化 label；用 `escalationAcceptsKey`；**不子串**（现有调用点逐步改为传显式 keys，保留包装给第三方/旧调用） |
| `validation.ts:1153-1174` `escalationDisposesPendingConstraint` | 接受项子串 + decision 子串 + source 含 ESC | 删除 decision 与 rowText 匹配；从约束表 `来源` 取 ESC ID、从 `接受项键`（或 legacy 约束 label）取键；要求 `ESC` 存在、resolved、且键被该升级接受；来源列 `ESC-` 必须绑定实际 ID（`source.includes("ESC-")` 不算，必须解析出 `ESC-\d{3}`）；多个 ESC 时键须被其中至少一个接受 |
| `validation.ts:2310-2333` `checkAcceptedEscalation` | 取 `texts[]` 与升级做子串 | 签名改 `(state, ref: {escalationIds, keys}, label, out)`：每个引用 ESC 存在且 resolved；每个 key 必须被至少一个引用的升级接受（`escalationAcceptsAnyKey` 联合）；错误附「可接受键清单」与期望键 |
| `validation.ts:2336-2365` `checkRiskEscalationLine` | 整行子串 | 用 `parseEscalationRef(line)`；有 ESC 但无键 → `ERR-ESC-002`（structured）或 legacy 推导；逐键检查；**不匹配整行正文** |
| `validation.ts:3004-3062` 未覆盖/未自动化 | `item` 整文本 | 读 `升级ID` + `接受项键`（legacy 推导）；`acceptedTcs` 由「被接受的键 = TC-ID」精确得出（不再 `item.includes(tc)`/子串） |
| `validation.ts:3093-3173` 计划 vs 实际 | TC 文本 | 读 `升级ID` + `接受项键`；TC 未执行必须其 `TC-ID` 本身作为键被接受（或该行 `接受项键` 精确含 TC ID）；不再用整行文本 |
| `validation.ts` 约束继承（`:1181-1261`） | 上述 | 同 `escalationDisposesPendingConstraint`；错误列出可接受键 |
| `reconcile.ts:79-96` 文件接受 | `escalationAcceptsText(esc, "file:<path>")` | `escalationAcceptsKey(esc, "file:<path>")`（精确；`file:*` 仅显式通配） |
| `smoke.ts:258-269` `smoke:browser` | 文本匹配 | `escalationAcceptsKey(esc, "smoke:browser")` |
| `review-scope.ts:170-180` `acceptsScopePath` | 独立精确实现 | 删除独立实现，调用 `escalationAcceptsKey(esc, "scope:<path>")`；`scope:*`/`*`/`全部` 语义由统一匹配器处理 |
| `review-input.ts:303-311` 已接受升级表 | 回显原文 | 增加 canonical 键列；`req_status` 同 |

**错误信息统一模板**：

```
[ERR-ESC-004] <label> 引用的升级 ESC-002 未接受该项。
  期望键：TC-009（来自 条目/接受项键 列）
  该升级已接受（canonical）：TC-001、UI-002
  可接受键清单：TC-001、UI-002（若需接受 TC-009，请由真人裁决后由主控调用：
    req_escalate({action:"resolve", escalationId:"ESC-002", decision:"<真人决定>", requirementAction:"continue", acceptedItems:["TC-009"]})）
  说明：接受项按精确键匹配（ID/路径/label 全等；不使用正文措辞；通配仅显式 "*"/"全部"/"scope:*"）
```

- `describeAcceptableKeys` 输出引用升级的 canonical 键 + 期望键 + 示例；当升级未 resolved/不存在时保留旧文案关键词（`引用的升级 ESC-xxx 不存在` / `尚未由真人解决`）并附码。
- 评审提交（`review.ts`/`review-input.ts`）不新增结构化字段；材料中展示键清单，供评审核对。

#### 4.4.4 迁移与兼容

- 旧 state：`acceptedItems` 原文可用；`acceptedItemKeys` 缺失时现场 canonical；`escalationRefMode` 缺省 legacy（缺列/正文无键 → 推导 + warning，匹配精确）。旧测试中依赖子串的断言（如 `acceptedItems:["人工走查"]` 匹配含该词的整行）改为显式键（`接受项键：人工走查` 或具体 TC/UI/文件键）；`TC-001` vs `TC-0010` 负例新增。
- 旧文档：`test-report` 旧表无 `接受项键` 列继续通过（legacy 推导）；新需求模板强制列。`decision` 不再被任何检查读取；已有 resolved 升级若只填了 decision 而无 acceptedItems → 与现状一致：不接受任何项（现状已如此）。
- 相关条目衔接：第 50 项零适用挑战（不涉及升级接受，不改）；第 58 项 TC↔EV 与第 47 项 TC 身份（TC 键精确）；第 34 项 `targetCovers`/`tcIdMatches` 继续复用精确 token 思想（不同匹配器，但同原则）；第 74 项冻结澄清包（键不新增）；E8/N3/A5.5 保持。
- 不改 `escalation` 的 `requirementAction` 语义；`resolve` 仍只 lead。

#### 4.4.5 测试正反例（35 补强）

新建 `test/escalation-structured-ref.test.mjs`（扩展 `test/escalation-regression.test.mjs`/`design-coverage-gate.test.mjs`/`constraint-inheritance.test.mjs`/`review-scope.test.mjs`/`ui-smoke-gate.test.mjs`）：

1. **ID 精确**：`acceptedItems:["TC-001"]` 接受 `TC-001` 不接受 `TC-0010`、`XTC-001`；`UI-001`/`NFR-001`/`REQ-001` 同理；`escalationAcceptsText("TC-0010")` 为 false。
2. **路径/命名空间**：`file:src/a.css` 精确；`file:src/a.css.bak` 不匹配；`scope:src/ui/app.ts` 精确；`scope:*` 显式通配接受任意 scope 路径但**不**接受 `file:`/`smoke:`；`smoke:browser` 精确；`*`/`全部` 仅完整项生效，`TC-*` 不视为通配。
3. **标签精确**：`acceptedItems:["人工走查"]` 只接受键 `人工走查`（规范化后全等），不接受整行/包含该词的句子；不再用 `decision`："拒绝待定约束A" 不放行；`acceptedItems` 含"约束A" 而约束是"约束A2" 不放行。
4. **引用表**：测试报告 §8 行 `TC-009 | 人工走查 | ESC-002 | TC-009 | 真人接受` → 通过；`接受项键` 为空/缺失（structured）→ `ERR-ESC-002` 带示例；行引用 ESC-002 但键 `TC-010` 未被接受 → `ERR-ESC-004` 且列出 `ESC-002` 的可接受键清单；`升级ID` 写 ESC-999 → 不存在；未 resolved → 阻断；`接受项键` 写 `*` 且升级接受 `*` → 通过（显式）；写 `TC-*` → 不匹配。
5. **计划 vs 实际**：未执行 TC 必须在 `接受项键` 列精确含该 TC-ID 才通过；只写 `升级ID` 不再通过整行；dedicated `TC-001`/`TC-0010` 负例。
6. **风险行**：`TC-010 人工走查（ESC-001；接受项键：TC-010）` 通过；无键（structured）→ `ERR-ESC-002`；键未接受 → `ERR-ESC-004` + 清单；同一行引用两个 ESC，键分别被其中一个接受 → 通过（`escalationAcceptsAnyKey` 联合）；其中一个 ESC 未接受任何键 → 报对应错误。
7. **约束继承**：待定约束 `来源` 含 ESC-004 + `接受项键` 列写约束标签 → 通过；`来源` 写 `ESC-` 但无实际 ID → 不通过；`decision` 说「接受」但 acceptedItems 没有键 → 不通过；引用错误 ESC → 不通过；`ESC-004` 接受别的键 → 不通过并给可接受键清单。
8. **文件/范围/smoke**：`reconcile` 的 `file:<path>` 精确；`acceptsScopePath` 走统一匹配器（`scope:<path>`/`scope:*`）；`smoke:browser` 精确（`smoke:browserish` 不匹配）。
9. **GA/材料/工具**：`req_escalate(resolve, acceptedItems)` 存 `acceptedItems` 原文 + `acceptedItemKeys`；空/无效/单字符项 `ERR-ESC-003`（不写 state）；`req_escalate` 响应/`req_status`/`review-input` 展示 canonical 键；`GA` 文档/评审材料显示键；`review-scope` 不回归。
10. **兼容/迁移**：legacy 文档无 `接受项键` 列通过并 warning；旧升级（无 `acceptedItemKeys`）匹配按现场 canonical；旧夹具更新后全绿。

---

### 4.5 现有条目补充：TODO 29 过程产物忽略规则初始化模板与规则收紧一次性迁移（P2，OPT-11，2026-12-18 补充）

> 本节并入 TODO 29（OPT-11），不另设编号；与第 13/36/39 项分工见 §4.5.4。

#### 4.5.1 初始化即提供过程文档/证据目录忽略规则模板

**单一来源**：`buildIgnoreTemplate()` 从 `DELIVERABLE_RULES`（`src/deliverables.ts:83-215`）生成分组模板——不新增第二张模式表；`DELIVERABLE_IGNORE_PATTERNS` 为扁平列表（`:223-225`）。

**模板分组（由规则表渲染，示例）**：

| 分组（rule id / label） | 模式（来自 rule.ignore） | 说明/示例 |
|---|---|---|
| `process.workflow-state` 需求流程过程目录 | `.requirements/`、`.opencode/`、`.codegraph/` | 状态/事件/评审材料/证据日志（过程产物） |
| `process.requirement-docs` 需求文档过程副本 | `docs/REQ-*/` | `docsync` 本地导出镜像，永不入库（39 项） |
| `process.workflow-run-files` 运行状态文件 | `state.json`、`events.jsonl`、`scope-baseline.json` | 控制目录/工作区运行态 |
| `process.evidence` 测试/浏览器证据目录 | `evidence/`、`tests/evidence/`、`test/evidence/` | 截图/日志/浏览器捕获结果 |
| `process.test-results` 结果/覆盖率目录 | `test-results/`、`coverage/`、`htmlcov/`、`.nyc_output/`、`playwright-report/`、`cypress/screenshots/`、`cypress/videos/` | 可重建输出 |
| `process.coverage-reports` 生成报告 | `lcov.info`、`coverage.xml`、`test-results.xml`、`junit*.xml` | 同上 |
| `process.caches` 依赖/工具链缓存 | `node_modules/`、`/.rust/`、`/.toolchain/`、`/vendor/`、`.cache/`、`.venv/`、`__pycache__/`、`.pytest_cache/`、`.mypy_cache/` | 本地保留、不入库 |
| `process.logs-temp` 日志/临时文件 | `*.log`、`*.tmp`、`*.temp`、`*.swp`、`*.swo`、`*~`、`.DS_Store`、`.eslintcache` | |
| `output.build-dirs` 构建/编译输出 | `dist/`、`*/**/build/`、`out/`、`target/`、`obj/` | 根 `build/` 为脚本目录不忽略（36 项） |
| `output.binaries`/`output.archives` 二进制/归档 | 见 `deliverables.ts` | |

**初始化/已有仓库写入**：

- 新建仓库（`ensureGitWorkspace` `git.ts:139-170`）：保留现状——无 HEAD 时由 `excludeWorkspaceOutputs` 写入缺失模式；**改为调用导出函数 `appendWorkspaceExcludes(cwd, patterns?)`**（从 `git.ts:72-82` 抽出，供 OPT-11/29 复用），返回 `{added, already, excludePath}`，`req_create` 输出摘要「已向 `.git/info/exclude` 追加 N 条过程产物忽略规则（不改 `.gitignore`、不删本地文件）：分组计数」。
- 已有仓库（有 HEAD）：`ensureGitWorkspace` 仍不静默改；`req_create` 输出提示「检测到已有仓库：默认未改忽略规则；如需初始化过程产物忽略并清理索引，调用 `req_scaffold({mode:"migrate-ignore", apply:false})` 预览 / 带 `confirm:true` 执行」。
- `req_scaffold`（OPT-11）新增 `mode: "init" | "migrate-ignore"`（默认 `init`）；`init` 在生成 `AGENTS.md` 骨架时写「构建与工具链约定」并附「过程产物目录（由分类器生成）」小节（`docs/REQ-*`、`**/evidence/**`、`test-results/`/`coverage/`、`.requirements/` 等，模板由 `buildIgnoreTemplate` 渲染）；`planScaffold` 返回将追加的 exclude 列表（幂等；不改 `.gitignore`）。
- **不改 `.gitignore` 原则说明**（写入 README/AGENTS/模板）：`.git/info/exclude` 是本克隆本地设置，足以阻止本工作流提交过程产物；它不随仓库分发，因此其他克隆/CI 不会获得这些忽略规则——但过程产物本就不应提交，CI 克隆到的提交历史应不含它们；若团队希望在共享 `.gitignore` 中忽略，由人自行在仓库层维护（插件不自动修改项目 `.gitignore`）。此限制必须显式告知（`req_scaffold` 输出/AGENTS §7）。

#### 4.5.2 规则收紧的一次性迁移（`req_scaffold({mode:"migrate-ignore"})`）

**背景**：规则表新增/收紧（如新增 `**/evidence/**`、`docs/REQ-*/`、嵌套 `build/`）后，旧仓库可能已把过程/结果产物纳入索引或历史；不能只靠门禁报错让作者手动逐条处理。

**接口（扩展 OPT-11 的 `req_scaffold`，仅 lead；`apply`/`apply:true` 需 `confirm:true`）**：

```
req_scaffold({
  mode: "migrate-ignore",
  apply?: boolean,          // false=仅预览（默认）；true=执行
  confirm?: boolean,        // apply=true 时必填 true
  paths?: string[],         // 可选：只处理指定路径（须为当前索引中的禁止入库路径）
  reason?: string           // 记录到事件
})
```

**`planIgnoreMigration(codeDir)`（只读；`req_doctor({full:true})` 复用同一函数）**：

1. `buildIgnoreTemplate()`/`DELIVERABLE_IGNORE_PATTERNS` 与 `<codeDir>/.git/info/exclude` 对比 → `missingPatterns`（缺失的模式；注：只反映本地 exclude，不含 `.gitignore` 已忽略项；同时记录 `git check-ignore` 判定结果，避免把已由 `.gitignore` 忽略的模式重复列）。
2. `auditGitDeliverables(codeDir)`（不带 base，`git.ts:395-464` 的 `git ls-files` 部分）→ `trackedForbidden[]`（path/category/label/rule）。**默认只清索引，不改历史**。
3. 生成可复制命令块 `commands`（见 §4.5.3 统一模板）：
   - `excludes`：`req_scaffold({mode:"migrate-ignore", apply:true, confirm:true})`；
   - `rmCached`：`git rm --cached -- <path…>`（批量、保留本地文件；`-r` 仅当路径为目录）；
   - `commit`：`git commit -m "chore: stop tracking process artifacts"`（**一次性清理提交**；不自动 `git add -A`）；
   - `verify`：`req_doctor({full:true})`（期望：无 `trackedForbidden`）或 `git ls-files -- <path>` 为空。
4. 不检查/不重写历史提交：`git log --all -- <path>` 命中的历史（如曾误提交 `.env`/大文件）由人工评估（与第 13/36 项一致：不自动改写历史）；`plan` 输出提示「历史 blob 仍存在；如含敏感信息请人工处置（filter-repo/BFG 不在本流程自动执行）」。

**`applyIgnoreMigration(codeDir, {confirm})`**：

1. `confirm !== true` → 拒绝 `ERR-IGN-002`；非 lead 由 `req_scaffold` 角色校验拒绝。
2. 调 `appendWorkspaceExcludes(codeDir)`：追加缺失模式（幂等、不改 `.gitignore`、不提交、不删本地文件）；输出 `added`。
3. 对 `trackedForbidden`（若传 `paths` 则取交集）分批 `git rm --cached -r -q -- <paths>`（保留本地文件：不传 `-f` 删除工作区；`--ignore-unmatch` 容忍已移出）；输出 `removedFromIndex`。
4. **不创建 commit**：清理提交由开发者/主控按提示执行（流程的工作区/提交归属保持现状；`req_scaffold` 不改历史、不提交）。返回「已追加规则 N 条、已移出索引 M 个路径；本地文件保留；请执行 commit 命令并运行验收」。
5. 事件 `ignore.migrated`（state 记录 `{addedPatterns, removedFromIndex, paths, reason, confirmedBy: lead}`；代码目录级仓库状态，可在当前需求 events 记审计；无在途需求时仅 CLI/工具返回）。
6. 验收：`req_doctor({full:true})` 的 `trackedForbidden` 为空；门禁 `auditGitDeliverables(codeDir, baseCommit)` 对本需求 diff 不再报这些路径（注意：若这些路径在 `base..HEAD` 改动中仍存在（通过 `git rm --cached` 后 HEAD 如果提交了删除，则 diff 是 D 被过滤；未提交前工作区干净检查会显示删除待提交））；核对 `git check-ignore -q <path>` 为 ignored；本地文件仍存在（抽查）。

#### 4.5.3 门禁/审计错误统一含可复制清理命令

- 新增 `src/deliverables-guide.ts` 或置于 `src/deliverables.ts`：`renderDeliverableCleanup(violations: DeliverableViolation[], codeDir: string): string`（单一文案来源）：
  ```
  可复制清理：
    # 1) 追加本机忽略规则（不改 .gitignore，不删本地文件）
    req_scaffold({ mode: "migrate-ignore", apply: true, confirm: true })
    # 2) 或手动移出索引（保留工作区文件）
    git rm --cached -- "<path1>" "<path2>"
    # 3) 一次性清理提交（不加入其它改动）
    git commit -m "chore: stop tracking process artifacts"
    # 4) 验收
    req_doctor({ full: true })        # 期望：无禁止入库的跟踪路径
  ```
- `auditGitDeliverables`（`git.ts:446-450`）每条 violation 文案保留现有 `git rm --cached <file>` 关键词与「不自动改写历史，需人工裁决」，末尾追加 `renderDeliverableCleanup`（一次列出全部违规路径的命令）；`deliverableAuditGate`（`gates.ts:272-282`）/`req_advance` 阻断输出原样带出。
- 第 13 项已有的 `git rm --cached` 标准做法保留并统一到同一函数；`req_create` 初始化输出也引用同一 `commands` 块（若存在已追踪产物）。
- `req_doctor`：`index.js:699-703` 的 `doctorText` 支持 `full` 参数（仍只读）；输出：
  - `trackedForbidden`（全仓索引，非仅本需求 diff；与 36 项的门禁默认 `base..HEAD` 边界互补）；
  - `missingPatterns`（忽略规则漂移，提示 `req_scaffold` 预览）；
  - `historyCandidates`（可选：`git log --diff-filter=A --name-only` 命中禁止路径的提交数提示，不列出大内容）；
  - 可复制命令块。
  默认（无 `full`）只输出摘要（保持现有行为，不跑全仓扫描）；`full:true` 时做全仓扫描并输出明细（36 项已规划）。

#### 4.5.4 与 13/36/39/OPT-11 的分工、接口/文件与测试

| 条目 | 分工 |
|---|---|
| 13 | 已落地分类器/忽略/审计/`git rm --cached` 指引；本补强只加「模板分组 + 一次性迁移 + 统一可复制命令」 |
| 36 | 门禁默认只审计本需求 `base..HEAD`；全仓历史卫生走 `req_doctor --full`/一次性迁移；本补强提供迁移实现与验收；根 `build/` 放行边界由 36 负责 |
| 39 | `docs/REQ-*` 永不入 git；本补强的模板显式包含 `docs/REQ-*/`；不恢复 `allowCommit` |
| OPT-11（29） | `planScaffold`/`applyScaffold`/`appendWorkspaceExcludes` 由 OPT-11 建；本补强给 `mode:"migrate-ignore"`、模板分组渲染、`req_doctor full` 复用与测试；不新建第二套脚手架 |
| OPT-12（30） | 路径安全用 `resolveInside`；输出脱敏用 `redactSecrets`；不重复实现 |

| 文件 | 改动 |
|---|---|
| `src/deliverables.ts` | `buildIgnoreTemplate()`（分组模板）与 `DELIVERABLE_IGNORE_PATTERNS` 同源；`renderDeliverableCleanup` 或放新 `src/deliverables-guide.ts` |
| `src/git.ts` | 导出 `appendWorkspaceExcludes`（原 `excludeWorkspaceOutputs` 泛化，保留内部调用兼容）；`auditGitDeliverables` 文案追加统一清理块；`collectExcludedDeliverables` 可复用 |
| `src/scaffold.ts`（OPT-11） | `mode:"migrate-ignore"`、`planIgnoreMigration`/`applyIgnoreMigration`、AGENTS 骨架「过程产物目录」、`req_create`/`req_scaffold` 输出摘要 |
| `src/service/create.ts` | `req_create` 输出初始化忽略摘要/已有仓库提示（不静默改） |
| `index.js` | `req_scaffold` schema 增 `mode/apply/confirm/paths/reason`；`req_doctor` 增 `full`；`req_create` 输出文案 |
| `src/constants.ts`/`roles.js`/`src/service/common.ts` | 简报/角色指令/AGENTS 模板 §7 写入忽略与 shell 无关约定（与 93 合并）；`req_doctor` 文案 |
| `README.md`/`docs/SPEC.md` | 「交付产物卫生」章节补初始化模板、`.git/info/exclude` 本地性说明、迁移步骤与验收、`req_doctor --full` |
| 测试 | 扩展 `test/git-delivery-hygiene.test.mjs`；新建 `test/ignore-migration.test.mjs`；扩展 `test/build-toolchain-deliverables.test.mjs`（根 `build/` 仍不被忽略） |

**测试正反例（29 补强）**：

1. **初始化模板**：新仓库 `ensureGitWorkspace` 后 `.git/info/exclude` 含全部分组模式（`docs/REQ-*/`、`evidence/`、`tests/evidence/`、`test-results/`、`coverage/`、`.requirements/`、`state.json`、`node_modules/` 等）；`.gitignore` 不变；输出/`AGENTS.md` 含分组摘要与「本地忽略」说明；重复初始化幂等（无重复模式）。
2. **已有仓库不静默**：有 HEAD 的仓库 `ensureGitWorkspace` 后再 `req_create` 不写 exclude，只给 `req_scaffold({mode:"migrate-ignore"})` 提示；显式 `req_scaffold({mode:"migrate-ignore", apply:false})` 为只读（exclude/索引不变）；`apply:true` 无 `confirm` → `ERR-IGN-002` 且不改任何文件；非 lead → 拒绝。
3. **迁移执行**：预置仓库已跟踪 `docs/REQ-001/x.md`、`tests/evidence/a.log`、`coverage/x`、`src/app.ts`（合法源码）；`apply:true, confirm:true` → exclude 追加缺失模式；`git ls-files` 不再含前三个、仍含 `src/app.ts`；**本地三个文件仍存在**；未自动 commit；返回 `added/excludes/removedFromIndex` 与 commit 命令；`ignore.migrated` 事件记录。
4. **验收**：迁移后 `req_doctor({full:true})` 不再列 `trackedForbidden`；未迁移前 `req_doctor({full:true})` 列出全部违规+清理命令（只读）；`auditGitDeliverables(codeDir, baseCommit)` 对本需求 diff 不报已移出索引的路径；`git check-ignore` 为 ignored；历史 `git log -- docs/REQ-001/x.md` 仍存在且被标「历史未改写」。
5. **只在 `base..HEAD` 出现的产物**：本需求新增 `dist/app.js` 提交 → 门禁 blocker 含 `git rm --cached` 与统一清理块；移出索引并提交删除后通过（13/36 既有行为回归）。
6. **root build/**：`build/build.mjs`/`build/build.ps1` 不被忽略、可入库；`build/bundle.js` 按 36 边界被拒（既有测试+更新）；`*/**/build/` 仍忽略。
7. **`.gitignore` 不变**：迁移前后 `.gitignore` 内容逐字相等；模板/文档不改项目 `.gitignore`（说明本地性）。
8. **兼容**：旧 state 无新字段不受影响；`req_doctor` 不传 `full` 输出与现状一致；既有 `git-delivery-hygiene` 断言（`git rm --cached`、本地保留）保持通过。

---

## 5. 与已有设计的复用关系（不重复造轮子）

| 已有设计/条目 | 本设计复用/衔接 | 本设计不做什么 |
|---|---|---|
| TODO 3（smoke 基础，已完成） | 协议标记/日志格式/`analyzeSmokeLog`/`smokeEvidenceBlockers`/五阶段门禁原样复用；92 仅在其上增加外部证据路径与请求 | 不重写标记解析/资源断言/阶段列表 |
| TODO 85/M4（HTML 重算、逐 UI 元素） | `smoke` 日志升 2.0 后外部导入日志同样走 M4 校验；`smoke-browser` 在 enforced UI 需求下必须满足 `SMOKE_UI_OK`（M4 实现）；92 的 `analyzeSmokeBrowserLog` 只拆层 | 不重做 HTML 重算/UI 元素比对/反例规则 |
| TODO 91（三指纹/槽位）/88～90 | 92 的请求/证据绑定 `behavior` 槽位指纹；`slots`/`legacy` 双模式；90c 文法为 93 解析器唯一词法来源；88 协议注册表为命令/证据协议 id/示例来源 | 不改三指纹公式/槽位矩阵；不另建词法/协议注册表 |
| TODO 9/IMP-0027、TODO 32 | 基线自检/`baselineExpectedFailures`/安全槽位白名单保留；94 的 deferred 建在其上 | 不替换自检/白名单/去重 |
| TODO 51/H1、58/I1、59/I3、61/I6、83/M1、86/M5 | 92/94 的证据新鲜度通过统一证据选择器/阶段矩阵/槽位判定；导入证据合并进同一 `Evidence` 接口；设计版本语义不被指纹拆分/导入削弱；M5 before/after 仍只约束插件执行的命令 | 不建第二套证据模型/选择器/阶段矩阵；不把导入当命令执行（不伪造 before/after） |
| TODO 47/TC 身份、58/61 | 外部证据只服务 smoke 槽位；`smoke-browser` 不充当 TC 证据，除非其自身携带 TC 结果（由 47/58 判定） | 不重定义 TC↔EV 映射 |
| TODO 35（本补强） | 统一匹配器供 92 的 `smoke:browser` 接受、94 的不可豁免判定、29 无关；`acceptedItems` 精确键 | 不改 `requirementAction`/裁决语义 |
| TODO 13/36/39、OPT-11（29）/OPT-12（30） | 29 补强复用 `DELIVERABLE_RULES`/`appendWorkspaceExcludes`/`auditGitDeliverables`/`resolveInside`/`redactSecrets`；36 提供 `req_doctor --full` 与门禁范围；39 保持 `docs/REQ-*` 不入库 | 不重写分类器/审计/脚手架；不改 `.gitignore`；不改历史 |
| OPT-07（25）/OPT-11（29） | 92 的交接命令默认使用 OPT-07 生成的 `build/smoke.mjs`；OPT-11 生成 `build.mjs`/薄 wrapper 与忽略模板；93 的脚本约定约束生成物 | 不重写脚手架/适配器/flaky |
| OPT-09（27） | 探针/请求同步不在持久校验缓存里；规则摘要（`validation-rules-digest`）加入 `command-resolve.ts`/`escalation-match.ts`/`baseline-policy.ts` 源文件摘要（若启用缓存） | 不新建缓存 |
| OPT-10（28） | 92/94 的 `nextActions` 只在 OPT-10 落地后填 `{role, tool, argsHint, blockerCode}`；未落地时文本等价 | 不新建 nextActions 框架 |
| OPT-02（20）/OPT-03（21） | 新错误码登记；新模板/检查项/简报进 `spec/` 由生成器产生（若 OPT-03 已落地）；否则直接改常量并保留后续迁移说明 | 不新造错误码体系/生成框架 |
| OPT-01（19） | 结构化交付件的 payload 可扩展 `接受项键`/`验证分层`；本设计先落 Markdown 列；结构化落地后同步 schema | 不定义新信封/渲染 |
| 第 50 项零适用、74 澄清包 | 不涉及升级接受/指纹；保持接口兼容 | 不改其结论 |
| TODO 34/E4 `targetCovers`/`tcIdMatches` | 同「精确 token」原则，但属于不同匹配域（TC 覆盖 vs 接受键）；各自单源 | 不合并成一个大匹配器 |
| 第 28 项/第 29 项/第 30 项/第 31 项状态锁 | 新写入全部走 `withState` 锁；`baselineTriage`、`externalEvidenceRequests`、`evidenceGaps`、`capabilities`、`commandProbes` 都在 state 内 | 不旁路写 state/不新建锁 |

**明确不做（边界）**：

- 不自动安装/升级任何工具或浏览器；不自动运行完整验证命令做探针；不自动接受风险。
- 不自动改写 `.gitignore`/git 历史；不自动 commit（清理提交由流程执行）。
- 不把外部证据当「插件验证」；不把 `smoke-browser` 当功能/HTTP 证据。
- 不放开 90c 的命令安全规则；不改变 `shell-run`/宿主沙箱；不引入自定义 shell alias/function 解析。
- 不重写 3/85/91/90c/88/29/36/39 的实现；不另建错误码/证据/指纹/匹配器。

---

## 6. 实施拆分（PR 任务卡与顺序）

```
PR-E0（35 补强，独立，建议最先）  escalation-match 单一匹配器 + 结构化引用列/模板 + 各校验点接线 + 工具规范化 + 测试
PR-E1（93a，依赖 90c PR-A5；可先用 90c 纯函数子集）  command-resolve 解析器/别名/包装器/候选 + config-check 委托 + 反馈文案 + 测试
PR-E2（93b，依赖 E1）  command-probe 只读探针 + req_config(probe) + req_dev_start 探针 + 缓存/事件
PR-E3（93c，依赖 E1/E2，OPT-11 若已落地）  shell 无关脚手架/模板/AGENTS 约定 + CR-18/TS-22 文案 + 跨平台/硬编码检查 + 测试
PR-E4（92a，依赖 E1 的能力解析；91 未落地则 legacy 回退）  capabilities + 刷新请求模型/同步 + 交接呈现（brief/status/门禁文案）+ 降级草稿 + 测试
PR-E5（92b，依赖 E4；91/85 落地后按槽位/M4 校验）  req_evidence_import + Evidence 外部字段 + smoke 拆层/浏览器补充证据 + 解耦/过期/信任测试
PR-E6（92c，依赖 E5/45 模板体系）  test-plan §14 界面验证分层 + TS-29 + 报告校验 + 模板/简报/角色/文档同步
PR-E7（94，依赖 32、91/59、E1/E2 的探针接口）  baseline-policy + startDevelopment 预检/跳过/记录 + 门禁最终必过 + 状态/简报/schema + 测试
PR-E8（29 补强，依赖 OPT-11/36；可与其并行）  buildIgnoreTemplate + appendWorkspaceExcludes 导出 + migrate-ignore + req_doctor full + 统一清理命令 + 测试
PR-E9（收尾，依赖以上）  README/SPEC/AGENTS/模板/检查项范围/`gen-patch`/e2e 全量回归；OPT-03 已落地则改 spec 并 `--check`
```

**依赖说明**：

- E0 无前置（除既有 `Escalation` 类型）；可与其它 PR 并行，“契约（键格式）”先定，92 的 `smoke:browser` 直接使用。
- E1 依赖 TODO 90c 的词法/包装器白名单（`src/command-grammar.ts`）；若 90c 尚未落地，E1 先只引入 90c 的纯函数子集（按 90c §3.5 规则），并在 PR 中标注待 90c 合并；**不**同时写第二套词法。E2/E3 依赖 E1。
- E4 的请求 fp 依赖 91 的 behavior 指纹；若 91 未落地，`fingerprintMode:"legacy"` 用 `codeFingerprint` 并在测试里覆盖 legacy；91 落地后不改请求结构（字段已兼容）。E5 依赖 85 的协议版本/校验（先按 smoke.log@1.0，85 落地时协议升 2.0 并让请求/导入共用版本常量）。
- E6 依赖 45/48（TDP/模板/检查项范围）与 85 的 UI 元素注册表；若 44～49 未落地，§14 的 UI 元素来源仍用现有 `design-registry` UI-NNN 与 `ui-design.ts`，不新增依赖。
- E7 强依赖 TODO 32（基线槽位白名单）先落地；若 32 未落地，按当前全槽位执行且只对声明的非 targeted 已配置槽位生效（临时降级），并在 PR 说明。证据判定复用 59/91（未落地时 legacy 比较）。
- E8 依赖 OPT-11（29）的 `src/scaffold.ts`/`req_scaffold` 与 36 的 `req_doctor --full` 入口；若其未落地，E8 先落 `git.ts` 导出与 `deliverables.ts` 模板/文案/测试，工具入口随后接入，不另建工具名。

**每个 PR 的通用要求**：先写/更新测试再实现；旧夹具保持 legacy 断言；新增错误码登记 OPT-02；新模板/检查项/简报同步（OPT-03 已落地则改 spec 并 `gen-spec --check`）；`scripts/gen-patch.mjs` 重生成 `cordis.patch.yml`；README/SPEC 同步；PR 内不跨条目夹带。

---

## 7. 总体验收、迁移与测试矩阵

### 7.1 总体验收清单

1. **92**：无浏览器 + UI 需求 → `req_dev_start`/`req_verify(smoke)`/`req_brief` 后必有 open 交接请求（含完整命令/环境变量/期望输出/协议/到期规则/missingConfig），`req_brief`/`req_status`/门禁均展示；`detectCapabilities` 有/无浏览器/Playwright 安装未下载三种结果与理由正确，不安装不启动浏览器；无浏览器生成降级草稿且**无自动接受**，作者/评审自接受被拒，只有 lead+真人 resolved+`acceptedItems` 精确 `smoke:browser` 放行；`req_evidence_import` 仅 lead，校验请求/协议/行为指纹/路径/大小/kind，导入完整 `smoke` 或 `smoke-browser` 后门禁按规则通过，非法/过期/不匹配/伪造日志被拒且不写 Evidence；导入不改行为指纹、不使 build/unit/functional 证据失效；源码变化使外部证据过期并重建请求；§14 界面验证分层通过校验且 browser 行有真实证据或已接受风险；旧 state/旧 smoke 证据兼容。
2. **93**：`resolveCommand` 覆盖路径/引号/空格/环境变量前缀/`&`/别名（pwsh/powershell/cmd/python/python3/py/WindowsApps）/包装器（npx/pnpm/yarn/bunx/uv/poetry/python -m/pwsh -File/node 等）/本地脚本/`package.json` scripts；失败含原命令、解析链、已尝试路径/候选、原因、可复制修复建议、协议 id；配置阶段/运行阶段同文案；`req_config(probe=true)`/`req_dev_start` 探针只读轻量、区分可解析与可执行、超时/best-effort 语义正确、未自动安装/未执行完整命令；旧命令/旧文案兼容；`autoDetectCommands`/OPT-11 脚手架/模板不含硬编码具体 shell 路径并有检查项/文档/跨平台测试。
3. **94**：声明 `baselineDeferred`（`req_config`/`req_dev_start`）后，基线时全部 target 不存在 → 自动跳过、`failures` 不计、`completed=true`、`developmentStartedAt` 写入、`baselineTriage.deferred` 记录 pending；任一 target 存在 → 正常执行、失败需 expected；未声明失败仅提示不自动延后；最终（development 出口/testing/GA）目标缺失 → `ERR-BASE-002`，目标存在但无当前指纹通过证据/失败 → `ERR-BASE-003`（不可用 `expected`/`acceptedItems` 豁免）；`targeted`/未配置命令/非法路径/空 reason 被拒；`status` promoted/verified/事件；legacy 行为不变；与 32/91/59/93 联合夹具通过。
4. **35 补强**：`acceptedItems` 精确键（ID/路径/命名空间/label）、无子串/无 `decision`/通配仅显式；文档结构化 `升级ID | 接受项键`（测试计划/报告/约束继承/正文风险行/材料）；`escalationAcceptsText`/`acceptsScopePath`/约束/文件/smoke 全部走单一匹配器；错误列可接受键清单与示例；`req_escalate(resolve)` 保存 canonical 键并拒无效项；legacy 文档 warning 兼容；`TC-001` vs `TC-0010` 等负例通过。
5. **29 补强**：初始化为新仓库写分组忽略模板/已有仓库显式 opt-in；`buildIgnoreTemplate` 来自分类器单一来源；`req_scaffold({mode:"migrate-ignore"})` 预览/执行/确认/角色/幂等/本地保留/索引清理/一次性提交指引/验收；`req_doctor({full:true})` 只读输出全仓索引/规则漂移/历史提示/清理命令；门禁/审计错误统一含可复制清理块；`.gitignore` 不变、历史不改；根 `build/` 不被误忽略。
6. 全量：`npm run build`、`npm run gen:patch`、`npm test`（`node --test "test/*.test.mjs"`）全绿；新增测试 + 既有 33+ 测试文件回归通过；`gen-patch --check`（若 93/92 引入 role 变更）通过；OPT-03 已落地则 `gen-spec --check` 通过；README/SPEC 与代码一致；工作区干净。

### 7.2 兼容与迁移

| 对象 | 迁移策略 |
|---|---|
| 旧 state（无新字段） | 所有新字段可选；`changeFingerprintMode`/`escalationRefMode` 缺省 legacy；`externalEvidenceRequests`/`evidenceGaps`/`capabilities`/`commandProbes`/`baselineTriage.deferred`/`config.smokeSettings`/`config.baselineDeferred` 缺省 = 未启用；不迁移不改旧值 |
| 旧 smoke 证据 | 按现有规则（本地/指纹/日志）继续有效；外部导入为新增来源；`smoke-browser` 为新增 kind；旧 `smoke:browser` 升级继续有效（35 精确键下 `smoke:browser` 不变） |
| 旧命令配置 | `npm test`/`pytest`/`go test` 等继续解析通过；旧错误文案关键词保留；`probe` 默认关闭；`.ps1` 头部新规则有降级 warning 提示；硬编码 shell 路径仅 warning |
| 旧交付件 | 测试报告/约束表缺 `接受项键` 列 → legacy 推导 + warning（精确匹配，不恢复子串）；测试计划缺 §14 → legacy warning；旧 `未覆盖/未自动化条目` 表格式保留 |
| 旧基线 triage | 无 `deferred` → 沿用 `completed/configOk/failures/expected` 语义；`development` 门禁行为不变 |
| 旧仓库（已有 HEAD） | 不静默写 exclude；`req_scaffold`/`req_doctor --full` 显式操作；已追踪产物由一次性迁移清理（不删本地、不改历史） |
| 新需求 | `req_create` 写 `escalationRefMode:"structured"`、`changeFingerprintMode:"slots"`（依赖 88/91 的创建路径；若尚未落地由对应 PR 补）；模板/简报/检查项均带新结构 |
| 测试迁移 | 更新依赖子串接受的旧断言（35）；更新依赖「接受项键缺失」的旧夹具（仅 structured 需求需要）；新增测试用真实临时 git 仓库/假可执行脚本；旧夹具保持 legacy 断言 |

### 7.3 测试矩阵（新增/扩展）

| 测试文件 | 覆盖 | 类型 |
|---|---|---|
| `test/escalation-structured-ref.test.mjs`（新） | 35：精确键/结构化引用/各载体/错误清单/工具规范化/legacy | 正反例 |
| `test/command-resolve.test.mjs`（新） | 93：别名/路径/引号/包装器/循环依赖/候选/安全/跨平台 | 正反例 |
| `test/command-probe.test.mjs`（新） | 93：探针参数表/超时/失败/best-effort/缓存/不执行完整命令/`req_config(probe)`/`req_dev_start` | 正反例 |
| `test/shell-independent-scripts.test.mjs`（新） | 93：autoDetect/脚手架/模板/AGENTS 无硬编码 shell；CR-18/TS-22 | 文本/正反例 |
| `test/evidence-refresh-handoff.test.mjs`（新） | 92：触发/交接/导入/拒绝/解耦/过期/信任/请求重建 | 正反例 + 临时 git/假浏览器 |
| `test/capability-degrade.test.mjs`（新） | 92：探测三种环境/草稿不自动接受/环境变化重提示/跨平台 platform 注入 | 正反例 |
| `test/assertion-layers.test.mjs`（新，或并 `ui-smoke-gate`） | 92/§14：分层表/UI 覆盖/理由/证据/报告 | 正反例 |
| `test/baseline-deferred.test.mjs`（新） | 94：声明/预检/自动延后/部分存在/最终必过/豁免无效/legacy/事件 | 正反例 + 临时 git |
| `test/ignore-migration.test.mjs`（新） | 29：模板/已有仓库 opt-in/迁移/doctor full/统一清理/历史不改/本地保留 | 正反例 + 临时 git |
| `test/baseline-triage.test.mjs`（扩展） | 94：旧 expected/deferred 提示/legacy | 回归 |
| `test/ui-smoke-gate.test.mjs`（扩展） | 92 导入 smoke/浏览器补充、门禁文案、旧行为 | 回归 |
| `test/escalation-regression.test.mjs`/`design-coverage-gate.test.mjs`/`constraint-inheritance.test.mjs`/`review-scope.test.mjs`（扩展/迁移断言） | 35 各校验点 | 回归 |
| `test/git-delivery-hygiene.test.mjs`/`build-toolchain-deliverables.test.mjs`（扩展） | 29/13/36：忽略、审计、根 build/ | 回归 |

---

## 8. 风险、权衡与缓解（跨条目）

| 风险 | 缓解 |
|---|---|
| 新机制变成绕道：deferred 跳过、外部导入替代真实验证、接受键泛化 | 94 最终目标/证据必过+不可豁免；92 导入仅限 smoke 槽位/仅 lead/绑定行为指纹/协议+来源标注；35 精确键/通配仅显式；全部有负例测试 |
| 状态/字段大面积叠加导致 Evidence/State 膨胀与冲突 | 全部可选字段并入既有接口；与 51/58/59/64/83/85/86/91 的字段按“合并到同一 Evidence/State”原则；新模块只读 state 的一部分；不新建第二模型 |
| 指纹/槽位语义被 92/94 各自实现 | 统一调用 91/59 的选择器；legacy 回退有测试；请求/证据绑定 behavior，不绑定 doc/test |
| 命令解析放宽引入注入/误判 | 词法/注入仍由 90c 拒绝；解析不执行；别名只对已知系统工具；包装器内部不静态猜测；候选全列；`shell-run` 不变 |
| 探测/探针耗时或副作用 | 只读参数表 + shell:false + 5s 超时 + 候选有限 + 缓存 + 默认关闭/仅 dev_start 一次；不装不启动浏览器 |
| 迁移/兼容回归 | legacy 模式与可选字段；旧文案关键词保留；旧测试断言先保留再逐步迁移；PR 按 E0→E9 小步；每 PR 全量测试 |
| 与并行设计（88～91、44～49、50、51～64、65～87、OPT）冲突 | 字段/接口/错误码在实施 PR 对照已落地定义合并（Evidence/State 以先落地者为准并保留双方语义）；协议/模板走 OPT-03 生成；错误码统一 OPT-02；共享选择器不重写 |
| `.git/info/exclude` 本地性导致团队/CI 无忽略 | 文档/AGENTS/输出显式说明；过程产物本来不入库，CI 不应有；团队共享忽略由人维护 `.gitignore`（插件不自动改）；`req_doctor --full` 可发现漏网 |

---

## 9. 结论

本设计把 6 条效率意见收口为：**2 条已有覆盖不重复**（88～91）、**3 条新增**（92 外部渲染证据预置交接与能力探测、93 命令可执行解析/探针/脚本 shell 无关、94 基线后置目标建模）、**2 条既有条目补强**（35 结构化升级引用与精确接受键、29 初始化忽略模板与一次性迁移）。所有改造都建立在既有 TODO/设计（3、9、13、29、32、35、36、39、85、86、88～91、OPT-02/03/07/09/10/11/12）之上，不重写门禁/证据/指纹/矩阵/脚手架/分类器；新增行为对旧 state/旧交付件/旧命令/旧证据按 legacy 兼容；最终门禁只增不减，不提供任何自动验收/自动豁免路径。按 PR-E0～E9 顺序落地后，预期达到 §7.1 的全部验收项。


