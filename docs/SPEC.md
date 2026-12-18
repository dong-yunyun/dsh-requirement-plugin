# 插件行为规格（SPEC）

本文件描述 `dsh-requirement` **当前**的行为契约，是插件自身的规格基线，随源码一起版本化。
它不是历史记录；行为变化时必须同步修改本文件。用户侧使用说明见 [../README.md](../README.md)。
许可：PolyForm Noncommercial License 1.0.0（版权 © 2026 dong-yunyun，仅限非商业用途），见 [../LICENSE](../LICENSE)。

## 1. 角色与 Agent preset

插件声明 11 个 Agent preset，角色身份**只**来自会话的 preset，不接受工具参数传入。

| preset | 角色 id | 中文名 | 能力面 |
|---|---|---|---|
| `requirement-lead` | `req-lead` | 全流程主控 | dispatch：只读文件 + 搜索 + 提问 + todo + `subagent`（仅可委派其余 10 个 preset） |
| `requirement-clarifier` | `req-clarifier` | 需求澄清人 | author：只读文件 + 搜索 + 提问 + todo |
| `requirement-quality-reviewer` | `req-quality-reviewer` | 需求质量评审人 | review：仅 todo + 时间上下文 |
| `requirement-designer-p1` | `req-designer-p1` | 第一阶段需求设计人 | author |
| `requirement-reviewer-p1` | `req-reviewer-p1` | 第一阶段需求设计评审人 | review |
| `requirement-designer-p2` | `req-designer-p2` | 第二阶段需求设计人 | author |
| `requirement-reviewer-p2` | `req-reviewer-p2` | 第二阶段需求评审人 | review |
| `requirement-developer` | `req-developer` | 代码开发 | engineer：读写文件 + shell + 后台作业 + 提问 + todo |
| `requirement-code-reviewer` | `req-code-reviewer` | 代码评审人 | review |
| `requirement-tester` | `req-tester` | 测试角色 | engineer |
| `requirement-improvement-analyst` | `req-improvement-analyst` | 改进分析人 | review |

`review` 能力面的 preset **没有任何文件、搜索、shell、命令或提问工具**，唯一信息通道是
`req_review_input` 交付的分页材料；取完全部分页之前提交评审会被拒绝。

## 2. 挂载模型

`req_*` 工具与 `/req-*` 命令只在**需求流程 preset 的会话**内存在，其它 preset 的会话里完全不存在，
切走时立即卸载（不是隐藏）。

- **触发点**：`agent/created`（创建/恢复）与 `agent-preset/selected`（空白会话切换 preset）。
  另在插件加载时对已存在且属于需求流程的 Agent 补挂。
- **preset 判定**：依次读实时 composition（`agentPresets.composedPreset`）、会话投影
  （`presetForSession`）、创建 header；会话选择事件早于 Agent 发布时先记住，待 `agent/created`
  或下一次 `agent/status` 兑现（安全网）。
- **注册作用域**：工具、提示词段挂在 `agent.ctx`；挂载幂等，切换 requirement 角色会重建
  （persona/banner 闭包绑定角色）。
- **命令的注册方式**：`agent.ctx` 的祖先链只有 agent-loop 注入的 `tools`/`systemPrompt`，
  **没有** `commands`，直接访问 `agent.ctx.commands` 会抛
  `cannot get property "commands" without inject`。因此命令通过「插件 ctx 派生 + 复制 `dsh.scope`
  符号」的载体注册（`ctx.extend({ [dsh.scope]: agent })`）：服务从插件 fiber 解析，
  `commands.register()` 仍落在该 Agent 的 scoped layer。
- **失败隔离**：命令注册失败只降级命令（工具保留）；挂载异常只记日志并返回，不向
  `agent/created`（serial 事件）抛出，避免回滚 Agent 创建。
- **preset 权限 fail-closed（TODO 72）**：`roleForPreset` 只把名册 preset 映射到对应角色，或把插件配置
  `leadPresets` 显式列出的主会话 preset 映射为 `req-lead`；未知/缺失 preset 返回 `null`，不挂载工具/命令，
  直接调用工具抛 `ERR-ROLE-001`。`mountAllSessions: true` 保留兼容但不再为未知 preset 授予角色权限
  （只对已识别角色/显式 `leadPresets` 生效）；`req_doctor` 显示 `leadPresets` 与未识别提示。
- **诊断**：`<插件目录>/.runtime.log` 是临时诊断产物（每次 `apply()` 清空重写，JSONL），
  记录 `apply.*` / `agent.created`（三来源）/ `preset.selected` / `mount.*` / `status.mount`。

## 3. 执行模式（标准 / 简易）

- **默认标准**：`state.mode` 缺失即视为 `standard`，旧需求状态按标准流程解释。
- **选择时机**：`req_create` 之后主控**立即**用 `ask_user_question` 询问需求提出人，然后用
  `req_mode(action="set", mode="simple"|"standard")` 落地。仅当 `status=active`、`stage=clarifying`、
  且尚未提交 `clarification`/`feasibility` 时允许；同一模式重复设置幂等；工作开始后再调用直接报错。
  `type=hotfix` 不支持简易模式。
- **阶段图**：

  ```text
  标准: clarifying -> clarification_review -> design_p1 -> design_p1_review -> design_p2 -> design_p2_review -> development -> code_review -> test_design -> test_code_review -> testing -> ga_analysis -> ga
  简易: clarifying --req_mode(simple)--> simple_design -> simple_review -> development -> code_review -> test_design -> test_code_review -> testing -> ga_analysis -> ga
  热修: development -> code_review -> test_design -> test_code_review -> testing -> ga_analysis -> ga
  ```
  热修不做“事后补设计”：`testing` 后直接 `ga_analysis`（不再进入 `design_p1/p2` 评审）。热修在
  `req_dev_start` 前必须已提交 `hotfix-note`（最小入口包：问题描述、根因假设、影响范围、复现用例与验证、
  热修授权、回滚策略、验证策略）并通过授权（插件签发 confirmationId/显式标注 lead-attested，或 resolved
  ESC 的 acceptedItems 精确含 `hotfix:<需求ID>`）；缺失拒绝且不执行基线（`ERR-HOT-001`）。旧热修
  （legacy）仍按旧 5 节/无授权兼容并提示。

- **合并交付件（轻量）**：`simple-design`（文件 `design-simple.md`），作者 `req-designer-p2`；只做一次
  统一评审（评审人 `req-quality-reviewer`），通过后直接进入 `development`。**目标是 15–30 分钟写完、
  总行数建议 ≤200 行**，8 节：背景与目标；功能需求（REQ 表：ID/描述/验收标准/优先级，≥1 条）；
  范围外（明确不做，≥5 条具体项）；功能原型（入口与角色/步骤/输入输出/错误边界）；设计要点（FP→TP 简明表、
  关键流程与状态（无状态写理由）、模块/文件与接口要点）；NFR 与设计响应（≥4 类，目标值/测量方法/设计措施）；
  假设、风险与应对；追踪与冻结声明。**明确不做**：标准模式的两阶段完整设计、DFX 七类细目、WB/DTC 用例集、
  逐接口错误码表、完整状态机表。技术栈不由 designer 自行选定：必须由需求提出人确认并记录在 §1.1
  「技术栈（需求提出人确认）」（含确认人/确认时间）；需求与提出人答复未覆盖时，通过主控向提出人补问
  （给 2–4 个候选 + 推荐项与理由），不得默认沿用或自行选择。
- **简易评审材料**：`req_review_input` 交付 `simple-design`（另含原始需求、问答与归档状态）；
  评审人必须先取完全部页面，按 SM-01..SM-16 轻量核对（范围/验收可判定、原型完整、FP→TP 与追踪一致、
  NFR ≥4 类有目标/测量/措施、设计要点足以编码、§1.1 技术栈由提出人确认且与实现一致、SM-08 澄清角度
  覆盖 ANG-01～ANG-14、SM-09 范围外继承、SM-10 逐角度不做项、SM-11 变更影响就地扩展、SM-12 界面类需求的
  示意图/元素清单/布局状态/元素映射与交付文件清单），**不要求**标准模式的
  DFX/白盒细节；批准时必须 `feasibilityConfirmed=true`。
- **简易评审返工**：`simple_review` 作者（`req-designer-p2`）可以重新提交 `simple-design`（版本 +1）。
  评审意见绑定交付件哈希，不重交就无法闭环意见、也无法重新批准。
- **简易门禁**：`simple_design` 校验 `simple-design`；`simple_review` 校验同一交付件 + 统一评审
  （批准、哈希一致、意见闭环、可行性确认），**不要求**范围冻结或独立可行性交付件。
  `development`/`code_review`/`testing`/`ga` 与标准模式一致（AGENTS.md 一致性、证据、缺陷等）。
- **代码评审依据**：`code_review` 与 `test_code_review` 的材料按 `executionMode(state)` 选设计依据——
  简易模式投 `design-simple.md`（简易设计），标准模式投 `design-p2.md`；不会把不存在的
  `design-p2.md` 当作空设计交给评审人。代码评审返工后，作者（`req-developer`）可在 `code_review`
  阶段重新提交 `dev-report`（先重跑 `req_verify` 更新证据）。
- **测试校验注册表**：`test-plan`/`test-report` 的 REQ/TP/NFR 注册表与设计条目注册表按执行模式选择：
  标准模式来自 `clarification` + `design-p1` + `design-p2`（REQ、FP/TP、MOD/IF/WB/DTC 与接口契约字段/帧字段/
  界面元素）；简易模式（没有标准交付件）改取 `simple-design`（REQ 表、FP→TP 表、MOD 表、契约清单、NFR 表）。
  缺失模式所需的任一份上游交付件都是 error（标准模式绝不改用游离的 `simple-design`）；未知 TP/REQ、未关联、
  缺章节等既有校验规则不变。测试计划提交时生成的 `traceability.md` 同样按该来源生成 REQ→FP→TP→TC。
- **NFR 来源**：简易模式下 `testing` 门禁的 NFR 指标取自 `simple-design` 的 NFR 表；标准模式仍取
  自 `clarification`。
- **变更请求**：简易模式开 CR 后回到 `simple_design`（模式保留）；关闭 CR 需要统一评审批准且无
  未闭环意见，关闭后进入 `development`——不会死锁。标准模式回到 `clarifying`。CR 打开时按下文
  「变更（CR）场景」执行：受影响模块在原设计件中就地扩展，设计件必须带「## 变更影响」矩阵。
- **GA**：`ga.md` 的「交付功能」在简易模式下嵌入 `simple-design` 内容。
- **差异**：

  | 环节 | 标准模式 | 简易模式 |
  |---|---|---|
  | 澄清 + 可行性 | 两份交付件 + 澄清评审 | 合并进 `simple-design` |
  | 设计 | 一阶段 + 二阶段 + 双评审 | 合并为一次统一评审 |
  | 评审人 | 质量评审人 / 一阶段评审人 / 二阶段评审人 | 质量评审人（一次） |
  | 设计深度 | 完整 DFX、WB/DTC、逐接口错误码、完整状态机表 | 轻量 8 节（≤200 行）、NFR ≥4 类、不做 DFX/WB/DTC/逐接口错误码/完整状态机表 |
  | 开发之后 | 代码评审、测试设计/代码评审/执行、GA 分析 | 相同 |

## 4. `req_create` 与 git 工作区

- 代码目录不要求事先是 git 仓库。不是仓库时就地 `git init` 并创建一个基线提交
  （`chore: initialize git workspace for requirement workflow`），使 `head()`、分支创建与
  `base..HEAD` diff 立即可用；已有仓库/已有提交不动（不 init、不加提交、不改其 `.git/info/exclude`）。
- 初始化时把内置忽略模式追加到 `.git/info/exclude`（只影响本克隆，不改项目 `.gitignore`）：
  `.requirements/`、`.opencode/`、`.codegraph/`、`node_modules/`、根级 `/.rust/`、`/vendor/`、
  `tests/evidence/`、`test/evidence/`、`evidence/`、`test-results/`、`coverage/`、`htmlcov/`、`.nyc_output/`、
  `playwright-report/`、`state.json`、`events.jsonl`、`scope-baseline.json`、`docs/REQ-*/`、`*.log`、临时文件、
  `dist/`、嵌套 `*/build/`（仓库根 `build/` 是构建脚本目录，**不**忽略、属源码）、`out/`、`target/`、`obj/`、
  `.toolchain/`、`.venv/`、二进制/归档扩展名等（完整清单来自 `src/deliverables.ts`
  的规则表 `DELIVERABLE_RULES`，与分类器、pathspec 单一来源）。
- **基线只暂存分类器允许的文件**：不再无条件 `git add -A`。已存在的过程/结果产物留在本地、不进入基线提交，
  `ensureGitWorkspace` 返回 `excluded` 列表，`req_create` 输出中给出排除告警；若索引里已有禁止路径会被
  `git rm --cached`（保留本地文件）。工作区干净判断忽略这些路径。
- 提交身份：`user.name`/`user.email` 都取不到时用
  `-c user.name=DSH Requirement -c user.email=requirement@dsh.local` 提交，并加
  `-c commit.gpgsign=false`；不写用户全局配置。
- 普通需求在 `req_dev_start` 记录 base 并建分支；热修在创建时即记录 base 并建分支。

### 4.1 交付产物卫生（deliverable hygiene）

共享分类模块 `src/deliverables.ts`（`classifyDeliverable` / `isForbiddenDeliverable` /
`DELIVERABLE_RULES` / `DELIVERABLE_PATHSPEC_EXCLUDES` / `DELIVERABLE_IGNORE_PATTERNS`）是三处行为的单一来源：
分类器（工作区干净判断、基线暂存、审计）、代码类 git 查询的 `:(exclude,glob)` pathspec、`.git/info/exclude` 模式。

- **允许入库**：第一方源码、测试源码、手写构建/配置文件、锁文件与工具链版本固定文件、构建脚本
  （仓库根 `build/` 仅放行脚本扩展名 `.sh/.ps1/.bat/.cmd` 与 `build.*`/`clean.*`/`rebuild.*` 的 `.js/.mjs` 构建/清理脚本，IMP-0045/TODO 36）、明确允许的文档（`README*`、`AGENTS.md`、`docs/**` 等；`docs/REQ-*/` 除外）。
- **禁止入库——过程产物**：`.requirements/`、`.opencode/`、`.codegraph/`、`state.json`、`events.jsonl`、
  `scope-baseline.json`、`docs/REQ-*/`（需求文档副本）、评审材料、`**/evidence/**`（含
  `tests/evidence/**`、`test/evidence/**` 的测试/浏览器证据，如 `browser-smoke/*.png`、`smoke_capture.json`、
  `real_page_results.json`、`edge_fixture_results.txt`）、`**/test-results/**`、`**/coverage/**`、`htmlcov/`、
  `.nyc_output/`、`playwright-report/`、`junit*.xml`、`lcov.info`、`coverage.xml`、缓存（`node_modules/` 任意层级、
  根级 `.rust/`/`.toolchain/`/`vendor/`、`**/.venv/**`、`__pycache__/`、`.pytest_cache/` 等）、临时文件、`*.log`。
- **禁止入库——结果产物**：`dist/`、嵌套 `*/build/`（`*/**/build/**`，任意层级）、仓库根 `build/` 下的生成物
  （如 `build/bundle.js`、`build/assets.json`、`build/index.html`；规则 `output.build-generated`）、`out/`、`target/`、`obj/` 等编译输出目录、
  可执行/二进制（`.exe/.dll/.so/.dylib/.o/.obj/.pyc/.class/.jar/.wasm` 等）、安装包/归档（`.zip/.tar/.gz/.7z/.msi/.dmg/.pkg/.deb/.rpm/.apk/.ipa/.nupkg/.whl` 等）。
- 规则按**目录/位置**匹配，**不按 `.png`/`.json` 后缀全局禁用**（`data/golden/**` 等测试数据/真实资产照常允许）；
  嵌套 `*/vendor/` 仍是普通代码（仅根级 `vendor/`/`.rust/`/`.toolchain/` 为缓存）；`.git/info/exclude` 对嵌套 build
  使用 `*/**/build/`（不匹配根 `build/`），根 `build/` 脚本可按正常流程暂存与提交。
- **代码类查询排除**：`changedFiles`、`codeFingerprint`、`testCodeFingerprint`、`diffStat`、`commitSummary`、
  `codeHead` 与评审 diff 的 pathspec 在 `:(exclude)docs`、`:(exclude).rust`、`:(exclude)vendor` 之外追加
  `DELIVERABLE_PATHSPEC_EXCLUDES`；`significantStatus`/`isWorkingTreeClean` 与 `codeFingerprint` 的 dirty 部分
  忽略全部禁止路径（新写入 `tests/evidence/**` 不会使工作区不干净或改变指纹）。
- **审计 `auditGitDeliverables(codeDir, baseCommit?, {full?})`**（接入 `canAdvance` 的 `development`、`code_review`、
  `test_code_review`、`testing`、`ga_analysis`、`ga` 阶段）：
  1. 默认**按本需求范围**审计：用未过滤的 `git diff --name-only --diff-filter=ACMR base..HEAD -- .` 检查分支改动中的禁止路径，
     并检查已暂存（`git diff --cached`）的新增内容；`base` 之前已提交的历史遗留产物**不再阻断无关需求门禁**（TODO 36）；
  2. 全仓历史卫生改用显式审计 `auditAllTrackedDeliverables` / `req_doctor(full=true)`（`auditGitDeliverables(..., {full:true})`），
     用 `git ls-files` 逐项列出并提供 `git rm --cached <path>` 清理指引；
  3. 任一命中即 **blocker**，文案列出路径、类别（过程产物/结果产物）、规则与 `git rm --cached <path>`
     （保留本地文件）指引；历史已提交的产物不自动改写历史，需人工裁决；仅删除索引中的产物后审计通过。

## 5. 文档本地导出（过程产物）

- **事实源**：`<controlDir>/.requirements/<id>/`，插件写入的权威副本。
- **本地导出副本**：`<codeDir>/docs/<id>/`，供本地查阅；属于**过程产物**，默认不进入版本库。
  导出确定性（无时间戳），内容无变化时不产生 diff。
- **导出内容**：`requirement.md`、`qa.md`、`clarification.md`、`feasibility.md`、`design-simple.md`（简易模式）、
  `design-p1.md`、`design-p2.md`、`traceability.md`、`dev-report.md`、`agents-guide.md`、`test-plan.md`、
  `test-report.md`、`ga.md`、`reviews/**`，以及 POST-GA 补充 Markdown（存在才复制），
  外加自动生成的 `README.md` 索引。
- **不导出**：`state.json`、`events.jsonl`、`scope-baseline.json`、`evidence/**`（运行状态与日志）。
- **导出时脱敏**：每个导出文件写入前把完整密钥形态（`sk-` + 20 位以上）替换为 `sk-****`；
  **事实源保持原文不动**（它是审计原文，且不在版本库内）。因此仓库受控文件里 0 处完整密钥。
- **永不提交**：交付件提交、评审提交与 GA 仍会刷新本地导出并返回「需求文档已导出到本地 docs/<id>/
  （过程产物，不提交 git；事实源 .requirements/<id>/）」，`commitRequirementDocs(state)` 恒返回
  `{ skipped: true, warning }`，**不产生 `docs(<id>): …` commit**；不存在 `allowCommit` 或其他 opt-in 提交路径，
  `docs/REQ-*/` 永远不进入 git（与 §4.1 交付产物卫生一致）。
- **忽略/失败处理**：导出是写盘动作，若项目 `.gitignore` 忽略 `docs/<id>` 或导出失败只返回明确警告，
  **不修改**项目 `.gitignore`。
- **不干扰代码**：`changedFiles`、`codeFingerprint`、`testCodeFingerprint`、`diffStat`、
  `commitSummary` 均排除 `docs`（以及 4.1 的全部禁止路径）；`codeFingerprint` 的 head 取「最后一个非排除路径
  提交」，因此文档导出或其他禁止路径不会改变代码指纹、评审 diff 或测试代码指纹。
- `docs/REQ-*/` 在 4.1 中属于禁止入库的过程产物：即使被手工提交，交付审计也会要求 `git rm --cached`。

## 6. AGENTS.md 规则

- `req_artifact(kind=agents-guide)` 会把交付件写入需求代码仓根 `AGENTS.md`（追加生成标记
  `<!-- generated-by: opencode-requirement-plugin -->`）。
- 仓库根 `AGENTS.md` 必须**存在**且与 `agents-guide` 交付件**逐行一致**（`\r\n` 归一、去行尾空白、
  去末尾空行、忽略生成标记行）。
- 校验点：`development`、`code_review`、`testing` 三个门禁；`req_ga`（deliverGa）再校验一次，
  不一致直接抛错阻止 GA。
- 缺少时阻断文案：`代码目录根缺少 AGENTS.md：<path>。请用 req_artifact(kind=agents-guide) 提交。`
  不一致时阻断文案：`代码目录根 AGENTS.md 与 agents-guide 交付件不一致：<path>。请同步后重新提交 agents-guide。`
- `AGENTS.md` 模板与 `validateAgentsGuide` 要求 §7「构建与工具链约定」（IMP-0045）：源码与可重建缓存边界、
  版本锁定（锁文件/git 依赖固定/工具链固定版本文件）、仓库根 `build/` 构建脚本与缓存清理命令、构建阶段与
  运行时网络边界、忽略规则与构建/开发文档更新；缺章节或关键要素 → **error**。

## 7. 阶段、作者与门禁摘要

| 阶段 | 作者 | 关键门禁 |
|---|---|---|
| `clarifying` | 澄清人 | 澄清件+可行性校验、问题清零、范围冻结、技术栈已由需求提出人确认并记录、澄清角度覆盖表（ANG-01～ANG-14，CL-12）、范围框定（§10 候选能力清单 + §10.1 逐角度不做项 + §4 ≥5 条，CL-13/CL-14）、基线表格全量合并与声明条数一致、界面类需求声明与 §12 示意图/界面元素清单（CL-15） |
| `clarification_review` | 质量评审人 | 评审材料取完、逐项证据（CL-01..CL-16）、批准、可行性确认、意见闭环 |
| `simple_design` | 二阶段设计人 | 合并设计 `simple-design` 校验（REQ/原型/FP→TP/流程/MOD-IF/NFR/追踪/可行性/冻结声明/§1.1 技术栈确认/澄清角度覆盖 SM-08/范围框定与继承 SM-09、SM-10/界面类需求 SM-12/§14 构建与工具链：源码与缓存边界、版本锁定、build/ 脚本与清理命令、网络边界、忽略规则与文档；缺章节或关键要素 error） |
| `simple_review` | 质量评审人（统一评审） | 材料取完、逐项证据（SM-01..SM-16，含 SM-08 澄清角度覆盖、SM-09 范围外继承、SM-10 逐角度不做项、SM-11 变更影响就地扩展、SM-12 界面类需求、SM-13 约束继承与新增、SM-14 验收口径语义）、批准、可行性确认、意见闭环；不要求范围冻结；作者可重交 `simple-design` |
| `design_p1` | 一阶段设计人 | REQ→FP→TP、DFX、流程与状态、现状/复用分析；CR 打开时 P1-11 变更影响与就地扩展；界面类需求 §11 线框/布局图与状态矩阵（P1-12） |
| `design_p1_review` | 澄清人 + 一阶段评审人 | 双批准、哈希一致、意见闭环；CR 打开时核对 P1-11；界面类需求核对 P1-12 |
| `design_p2` | 二阶段设计人 | FP→MOD→WB、TP→DTC、接口/异常、流程与状态细化；CR 打开时 P2-11 变更影响与就地扩展；界面类需求 §3.2 界面元素映射表与 §3.3 交付文件清单（P2-12）；§15 构建与工具链（同上五类要素；缺章节或关键要素 error） |
| `design_p2_review` | 一阶段设计人 + 二阶段评审人 | 双批准、哈希一致、意见闭环；CR 打开时核对 P2-11；界面类需求核对 P2-12 |
| `development` | 开发 | dev-start/base、AGENTS.md 一致、构建+单测+功能测试证据、工作区干净、git 交付产物审计、dev-report §7 架构与复用、§8 构建与工具链（缺章节或关键要素 error）；界面类/前端变更的 smoke 证据（当前指纹、exit=0、日志协议、浏览器或 acceptedItems 接受 smoke:browser）、设计声明交付文件存在且非空（缺失须真人接受 `file:<path>`） |
| `code_review` | 代码评审人 | AGENTS.md 一致、检视范围哈希一致（仅产品源码交付件）、批准、意见闭环、git 交付产物审计；按 CR-01..CR-18 逐项给证据（CR-11～CR-13 引用 dev-report §7 的具体行；CR-14 核对契约项生产端→传输帧→消费端实现/断言；CR-15 界面冒烟证据；CR-16 设计—实现文件清单一致；CR-17 检视目标仅当前阶段产品源码交付件，排除项已在材料说明，设计交付文件清单外的产品源码改动已阻断或获 `acceptedItems` 的 `scope:<path>` 接受；CR-18 构建与工具链原则——源码/缓存边界、锁文件/git 依赖固定/工具链固定版本、根 build/ 脚本与 `-Clean` 清理、构建/运行时网络边界、忽略规则与文档且与 dev-report §8 一致）；smoke 与交付文件对账继续生效 |
| `test_design` | 测试 | 独立设计、设计条目注册表全覆盖（§6 覆盖矩阵，缺项阻断，含 UI 元素）、§7 存在性/负向测试、§11 契约接线矩阵、TC 覆盖 TP/REQ/FP、NFR 验证方法、§8.1 M-01～M-10 与 §8.2 H-01～H-22 逐条过一遍、§9 覆盖矩阵、§10 退出准则；孤儿引用/重复/计数/格式 error；设计声明交付文件存在且非空对账 |
| `test_code_review` | 代码评审人 | 仅测试源码交付件 diff 的轻量评审（TR-01..TR-07，按设计清单核对，不允许只审已实现部分；TR-07 检视范围仅测试源码交付件，排除项与产品源码改动路径已列明；test-plan 覆盖/存在性/契约/风险升级校验不通过不允许进入评审）、检视范围哈希一致、git 交付产物审计、smoke 与交付文件对账 |
| `testing` | 测试 | AGENTS.md 一致、全用例证据、test-report「计划 vs 实际执行」「未覆盖/未自动化条目」（未覆盖/未自动化/人工走查项逐条须已 resolved 且 acceptedItems 明确接受的 ESC，否则阻断）与「缺陷回归验证」章节、分层缺陷回归（TS-19）、NFR 证据、缺陷全闭环、指纹一致、git 交付产物审计；TS-22 构建与工具链验证（执行缓存清理命令并重新构建通过、锁文件/工具链固定版本入库、缓存未入索引且被忽略、网络边界与文档一致）；界面类/前端变更的 smoke 证据（TS-18）与设计声明交付文件对账；按冻结的用例执行 |
| `ga_analysis` | 改进分析人 | 只提交项目无关的通用改进项（先取完生命周期摘要与已有改进项清单；同模式用 `mergeInto` 合并，不新建编号）、git 交付产物审计、测试报告风险接受校验（未接受的未覆盖风险阻断）、smoke 与交付文件对账 |
| `ga` | 主控 | AGENTS.md 一致、生成 `ga.md`（含「已接受的升级与豁免」）、本地文档导出、冻结需求、git 交付产物审计 |

**角色流与历史一致性（第 2B-1 组，TODO 67/71/72/73/75/76/94/29）**：

- **CR 历史 append-only（TODO 67）**：`req_change(open)` 不再物理删除旧 artifact/review：下游交付件从
  `state.artifacts` 移出并标记 `status="superseded"`（保留在 `artifactHistory`，含 `supersededBy=CR-NNN`/时间/
  哈希/版本），下游评审标记 `superseded`（其 open 意见/观察标 `superseded`），`ChangeRequest` 记录
  `supersededArtifacts`/`supersededReviewRounds`/`reportedImpact`/`effectiveImpact`。Q/F/OBS/BUG/EV/CR/ESC
  与评审轮次、交付件版本改由持久计数器 `state.counters` 分配（`src/history.ts`），旧 state 加载时从当前最大编号
  初始化并只升不降；`latestReview` 只选未 supersede 的活动评审。
- **问题集 revision（TODO 73/K1）**：`state.questionsRevision` 在 add/answer/dispose 时递增；冻结后新增/回答
  问题使 `scope.frozen=false`、`scope.pendingQuestionChanges` 记录问题 ID、`scope.staleReason` 记原因，并令
  `clarification_review`/`simple_review` 的评审哈希（含 questionsRevision）变化导致旧批准失效。重冻结前每个
  待处置问题必须有合法 disposition：`incorporated`（refs 在当前澄清件中且澄清件已更新）、`no-impact`（≥10 字符
  具体理由 + 确认人）、`superseded`（指出已答替代 Q-ID）；`req_question(action="dispose", ...)` 登记。
  旧需求（legacy）按旧规则兼容。
- **scope 绑定（TODO 75/K3）**：`req_scope_confirm` 写入 `scope.feasibilityHash`/`conditionsHash`/
  `questionsRevision`；`clarification_review` 及之后阶段门禁实时重读当前 `feasibility.md` 的 verdict/条件哈希，
  不一致报 `ERR-CLAR-062`、当前不可行或 conditional 条件变化未重新接受报 `ERR-CLAR-063`；冻结核对
  `scope.questionsRevision` 与 `pendingQuestionChanges`（`ERR-CLAR-050/051`）；澄清人在评审阶段重交
  `feasibility` 使 scope 失效并需重新冻结/评审。
- **重复 REQ ID（TODO 76/K4）**：`collectBaselineRequirementRows` 收集的同一 REQ ID 在行内/跨表重复均报
  `ERR-CLAR-076`（带首次与重复行号）；声明条数等于去重数量也不能掩盖；`designRegistry.errors` 合并进
  `validateClarification` 自身 errors 并阻断。
- **基线后置目标（TODO 94）**：`req_config({baselineDeferred})` / `req_dev_start({deferredBaselineCommands})`
  声明本需求才创建的目标（`command` 必须已配置且非 `targeted`；`targets` 非空 ≤20、仓库相对安全路径、不得是
  过程/结果产物/glob；`reason` 非占位；同一 target 不得声明给两个 command）。基线前目标**全部不存在**才自动
  延后该命令（不运行、不产生 baseline 证据、不计 failures、不要求 expected）；任一目标已存在则正常执行并走
  expected 分诊。最终验证（development 出口/testing/ga_analysis）实时要求目标全部存在（`ERR-BASE-002`）且该命令
  有当前槽位指纹下非 baseline、exit=0 证据（`ERR-BASE-003`）；`completed`/`expected`/`acceptedItems` 均不可
  豁免；`req_verify`/`req_advance`/`req_dev_start` 锁内同步 deferred 状态并记事件
  `baseline.deferred.declared/promoted/missing`。
- **项目脚手架与忽略迁移（TODO 29/OPT-11）**：`detectProject`（`src/project-detect.ts`）为唯一探测来源
  （`autoDetectCommands` 委托，输出不变）；`req_scaffold`（仅主控、`apply` 需 `confirm:true`，默认只读预览）
  `mode:"init"` 按技术栈生成 `build/build.mjs|ps1|sh`（`--clean`/`-Clean` 只清缓存/产物，不删源码、锁文件与根
  build 脚本）、有依据的 `.nvmrc`/`.python-version`、`AGENTS.md` 骨架（含过程产物目录分组）与可选
  `build/smoke.mjs`，幂等且不覆盖已有文件；`mode:"migrate-ignore"` 先只读预览，apply 需 `confirm:true`，
  向 `.git/info/exclude` 追加缺失模式（不改 `.gitignore`、不提交、不删本地文件、不改写历史）并用
  `git rm --cached` 分批移出已追踪的禁止入库产物，输出一次性清理提交命令与验收命令（`req_doctor({full:true})`）；
  事件 `ignore.migrated`。`buildIgnoreTemplate()` 由共享 `DELIVERABLE_RULES` 渲染分组模板；
  `auditGitDeliverables` 文案追加统一可复制清理块；`req_create` 输出忽略规则分组摘要与已有仓库迁移提示。
- **角色执行细节（TODO 72/J11）**：`maxAutoContinuations` 为总硬上限，另支持 `maxStageAutoContinuations`
  （默认 6，阶段切换重置）与 `maxNoProgressContinuations`（默认 2）；任一命中暂停并记 `pauseReason`/事件；
  `req_drive(resume)` 重置阶段/无进展预算但默认不清总计数（仅 `resetTotal:true` 或 `/req-resume` 为零）；
  `writeAgentsGuide` 保留 `<!-- user-notes:start/end -->` 用户区，插件管理区被人工修改且新提交未包含时
  默认拒绝（`ERR-ART-022` + 差异），`req_artifact(overwrite="replace")` 显式覆盖并记事件；门禁比较剥离用户区。
  缺陷 `dispute`（开发/主控，需理由）与 blocker/争议缺陷的 tester verify/reject 需第二判断（resolved ESC
  接受项精确含 `defect:<id>` 或 `defect:<id>:verify|reject`，否则 `ERR-DEF-020`；`secondJudgment` 记录）。

**缺陷回归门禁（分层，TS-19）**：`req_defect(action="fix")` 记录影响面 `impactScope?: "local" | "global"`
（缺省/旧缺陷按 `global`）、`affectedTests?: string[]`（局部修复必填非空）、`impactAnalysis?: string`；
再次 `fix` 刷新 `fixedAt` 开启新一轮。`req_defect(action="verify")` 判定：
- **局部修复**：必须先有一条通过的 `targeted` 证据（非基线、`kind="targeted"`/`scope="targeted"`、
  `exitCode=0`、`fingerprint=当前代码`、`at >= fixedAt`，且 `targets` 覆盖缺陷 `linkedCase`（非空时）与全部
  `affectedTests`），再有一条通过的全局证据（`kind ∈ {functional, test}` 或 `scope="global"`、非基线、
  exit 0、当前指纹、`at >= fixedAt` 且 **晚于**局部证据通过时间）；
- **全局修复**：一条修复后、当前指纹、通过的全局证据即可，不要求局部证据；
- **同一修复轮次**（`fixedAt` 之后、同一代码指纹）最多一次全局证据；同轮第二条全局证据或第二次全局
  `req_verify` 均被拒绝；重复全局 `req_verify` 在执行命令前由前置校验拒绝（不执行、不记证据），提示
  「本轮全局验证已执行一次，失败请修复后进入新一轮，或等待测试复验」；局部修复尚未通过局部证据时执行全局
  `req_verify` 也被前置校验拒绝；
- 新修复（新 `fixedAt`）或新代码指纹开启新一轮，可再次局部→全局一次；`reject` 不需要回归证据。

**缺陷分层命令与证据**：`req_config(commands={targeted:"..."})`，`autoDetectCommands` 识别
`test:targeted`（优先）/`test:affected`；`req_verify` 入参扩展 `scope?: "targeted" | "global"`、
`targets?: string[]`、`defectId?: string`。`scope="targeted"`（或 `names` 含 `targeted`）运行 `targeted`
命令：`{targets}` 占位替换为安全处理的受影响测试参数（无占位则追加；空目标/危险 shell 字符拒绝）；
`targets` 省略且传 `defectId` 时取缺陷 `affectedTests`。证据记录 `kind`（`targeted` 或原命令名）、可选
`scope`/`targets`/`defectId`；旧证据/旧 state 缺失 `scope` 时按 `kind` 推断（`functional`/`test` 视为全局）。

**人工裁决与需求取消**：`req_escalate`（resolve）接收结构化字段 `requirementAction?: "continue" | "cancel"`
（`Escalation.requirementAction`，默认 `continue`；旧 `state.json` 缺失该字段按 `continue` 解释）。
仅当显式 `requirementAction="cancel"` 时把 `state.status="cancelled"`、`state.stage="cancelled"` 并记录 history
（仅 active 需求可取消）；自由文本 `decision` 中的“取消/cancel”等字样**绝不**影响需求状态。
open/resolve 语义、finding 关闭/豁免与非 cancel 裁决保持不变；工具 schema 与描述同步声明该字段。

**结构化接受条目（TODO 35，统一匹配器 `src/escalation-match.ts`）**：resolve 另接收 `acceptedItems?: string[]`
（`Escalation.acceptedItems`），记录真人明确接受/豁免的精确键：ID（`TC-001`/`UI-001`/`REQ-001`/`NFR-001`，全等禁止子串）、
命名空间/路径（`smoke:browser`/`file:<path>`/`scope:<path>`/`nfr:<id>`，路径规范化精确；`scope:*`/`file:*` 仅显式通配）、
label（规范化后全等，≥2 字符）或完整通配项 `*`/`全部`。提交时逐项规范化校验（空/无效项报 `ERR-ESC-003` 且不写 state），
保存原文 + `acceptedItemKeys`（canonical）并回显；旧 `state.json` 无 `acceptedItemKeys` 时按 `acceptedItems` 现场规范化。
匹配不经 `decision` 自由文本、不做子串；`TC-001` 不接受 `TC-0010`。文档使用结构化引用：测试报告 §7/§8 表新增
`接受项键` 列，正文风险行写 `接受项键：<keys>`（或紧凑 `ESC-001[TC-001]`），约束继承表新增 `接受项键` 列并须由
来源列实际 `ESC-NNN` 绑定；新需求 `state.escalationRefMode="structured"` 缺键报 `ERR-ESC-002`，旧需求（legacy）
允许从条目/约束/ESC 前短语推导精确键并发 warning，匹配规则两种模式一致。`req_review_input` 材料、`req_status`
与 `ga.md` 展示已解决升级及 canonical 接受键。

**澄清件基线表格解析与声明条数**：`validateClarification` 收集「功能需求」（以及标题含“基线”+“需求”的章节）
内**全部**符合表头的需求表（多张表、中间夹说明文字/小标题均合并；非需求表在存在需求表时忽略），
按唯一 REQ ID 去重生成 `requirements`，供 `confirmScope` 写入 `scope.baselineRequirementIds`。
文档正文若声明需求条数（「共 N 条」「合计 N 条」「总数 N 条」「需求条数/需要条数：N」「N 条需求」等；
表格内容行不算声明，`P0/P1/P2` 等分项计数不算总数），声明数必须等于实际解析到的唯一 ID 数；
不一致为 **error**，`confirmScope`（范围冻结）与 `req_artifact` 提交均阻断，文案列出声明数、解析数、
解析到的唯一 ID 明细与差异（多 N 条/少 N 条）。

评审批准以**交付件哈希**（代码评审另加代码指纹、测试代码评审另加测试代码指纹）绑定；交付件或代码
变化会使批准失效。

**技术栈口径（跨阶段）**：

- 澄清阶段：澄清人**不得自行替需求提出人决定技术栈**，但**必须**把「预期编码技术栈」作为 blocking 问题
  （`req_question(action="add")`，主控转达）问提出人，问题含 2–4 个候选、1 个推荐项与理由（推荐项优先
  沿用代码目录现有技术栈）；答复记录在澄清件「技术栈与运行环境（需求提出人确认）」§8（技术栈、运行时
  版本、关键依赖、确认人、确认时间）。未确认时不得进入设计阶段；主控不得替提出人决定技术栈。
- 设计/开发阶段：**必须遵循**已确认的技术栈（标准模式澄清件 §技术栈与运行环境，简易模式 `simple-design`
  §1.1），偏离必须写明理由并经评审；澄清件未记录时先由主控补问，设计人不得自行决定或更换。
- 校验口径：`clarification` 与 `simple-design` 缺技术栈小节/关键词，或有小节但无「确认」记录时，只产生
  **warning**（不阻断既有需求）；技术栈章节本身不参与澄清件的技术栈选型 denylist 扫描，章节之外出现
  具体技术名仍按「自行决定技术栈」报错。

### 澄清角度（一般性要求）

澄清阶段必须逐项覆盖一张固定的 14 项清单；每个角度要么给出结论与依据，要么明确写「不适用：理由」，
**不允许沉默跳过**。标准模式写在澄清件 §9「澄清角度覆盖」，简易模式集中在 `simple-design` §1.1
「澄清结论」。

| ID | 角度 | 结论要求 |
|---|---|---|
| ANG-01 | 背景与业务目标 | 为什么做、要解决的痛点、成功度量（可量化给指标与目标值，不可量化说明判定方式） |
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

- **提问口径**：角度是提问的**框架**，不是替需求提出人回答；真正有分歧/高风险的角度必须转成
  `req_question` 阻塞问题并记录答复。提问可以聚焦分歧，但**覆盖表必须完整**。
- **检查项**：`clarification` 清单 CL-12「澄清角度覆盖表 ANG-01～ANG-14 齐全，每项有结论或
  『不适用：理由』」；简易评审清单 SM-08「简易设计已按 ANG-01～ANG-14 覆盖澄清角度（可集中在
  §1.1 澄清结论或 §7 假设），每项有结论或不适用+理由」。两份 brief 的清单范围分别写作
  CL-01..CL-16 / SM-01..SM-16（CL-13/CL-14、SM-09/SM-10 见「范围框定」，SM-11 见「变更（CR）场景」，CL-15/SM-12 见「界面类需求的设计交付物」，CL-16/SM-13/SM-14 见「设计约束继承与验收口径语义」）。
- **软告警口径**（`checkClarificationAngles` / `checkSimpleDesignAngles`，接入
  `validateClarification` 与 `validateSimpleDesign` 末尾）：正文去重后没有任何 `ANG-\d{2}` 标记 →
  warning「未提供澄清角度覆盖表（ANG-01～ANG-14）」；去重计数 <14 → warning「澄清角度覆盖不完整：
  缺少 ANG-xx、ANG-yy…（应逐项回答或写不适用+理由）」；出现未知编号（如 ANG-15）→ warning；表格行内
  既无「不适用」也无至少 2 个字符的结论文本 → warning「ANG-xx 未给出结论或不适合理由」（只判定表格行，
  正文引用不参与）。以上**全部是 warning，不是 error**，既有在途需求与旧夹具不会被阻断。

### 范围框定（scope bounding）

目标：把「本次明确不做什么」从一句自觉性的声明变成可检查的产物，标准模式与简易模式都适用。

**澄清件 §10「范围框定：候选能力清单」**（`checkScopeBounding`）：

- 候选能力表至少 8 行，列为「候选能力 | 判定（做/不做/下期）| 理由 | 关联（REQ-xxx / ANG-xx / 无）」，
  能力由需求原文与 ANG-04/05/06/07/10/11 派生（导入导出、批量操作、权限/多用户、加密、GUI、外部 API
  集成、跨平台、迁移/回滚等）。章节/表格缺失、行数 <8、判定非法、缺少理由/关联 → **error**。
- 判定「不做/下期」的能力关键词必须能在 §4 范围外找到（大小写/空格/标点归一后包含匹配；关键词取能力名去掉
  括号注释后的首段，≤8 个字符）。找不到 → **error**，文案给出「请在范围外写上：<能力名>」的修法。
- 同一能力判「做」却又在 §4 范围外出现该能力关键词 → **warning**「能力 X 判定为做，但范围外也出现该
  表述；请确认归属」。关键词只取能力名首段（≤8 字符），短关键词容易误报，因此只提示、不阻断。
- **§10.1 按角度的不做项**：14 行 ANG-01～ANG-14 必须齐全，每行写具体不做项（多条用分号）或
  「不适用：理由」，内容 ≥6 个字符且不能是「无/暂无/待定」。整表缺失 → **error**；缺角度行、行内为空/
  占位/过短 → **warning**（列出缺少的角度 ID）；判定不做/下期的能力关联了 ANG-xx 但该角度未提及 →
  **warning**（提示对齐，不阻断）。

**§4 范围外质量**（`checkScopeOutOfScopeQuality`，两种模式都生效）：

- 每条至少 8 个字符且不得是纯占位（无/暂无/待定/-）；不满足 → **error**。
- 条目总数 <5 → **error**「范围外至少列出 5 条具体不做项（含相邻能力）」。

**范围内外交叉检查**（`checkScopeOverlap`，warning）：

- 从「功能需求」功能描述列与「范围内」抽取长度 ≥2 的中文二元词/ASCII 标识符（去掉停用词与通用词），与
  「范围外」做包含匹配；命中 → **warning**「关键词 X 同时出现在范围内与范围外，请确认归属」。只 warning，
  避免中文同义词误伤。

**设计阶段继承**（warning）：

- `validateP1`：逐条比对澄清件的不做项（优先用 §10.1 逐角度不做项，缺失时回退 §4）；设计件要么再次声明
  不做，要么注明「本期纳入（附理由）」。未继承的逐条 warning（最多 10 条）。
- `validateP2`：复用同一规则；没有「范围外/不做」章节时只 warning 一次「设计未声明范围外继承」。
- `validateSimpleDesign`：§3 范围外与 §1.1 逐角度不做项比对，完全没覆盖 → warning；不做能力出现在 §5.1
  功能点名称或 §4 功能原型 → warning「疑似把范围外能力纳入实现：X」。

**检查项与 brief**：`clarification` 追加 CL-13「§10 候选能力清单 ≥8 行、判定合法、不做/下期项已写入 §4
范围外；范围外 ≥5 条具体项」、CL-14「已按 ANG-01～ANG-14 逐角度向需求提出人确认不做项，澄清件 §10 逐角度
记录（每行有内容或『不适用：理由』）」；`simple-design` 追加 SM-09「简易设计 §3 范围外 ⊇ 澄清结论中的不做项
（或 ≥5 条具体不做项），且未把不做能力写进 §5.1 功能点」、SM-10「简易设计 §3 或 §1.1 已按 ANG 逐角度记录
提出人确认的不做项」。brief 的清单范围同步为「CL-01..CL-16」「SM-01..SM-16」；评审 pass 这些项时必须给出
证据（引用 §10 表行 / 简易设计 §1.1、§3；SM-11 引用「## 变更影响」表行；CL-15/SM-12 引用界面示意图与元素清单表行）。

### 变更（CR）场景

在已基线需求上追加功能（CR）时，**受影响的同一功能模块的设计必须一并扩展/修改**，而不是倾向「不改既有设计」只在文末新增一节。

**`req_change(action="open")` 的可执行清单**（输出即检查单）：

- 列出受影响的基线需求 ID 与本次新增的 REQ ID（可先粗列，评审时细化）。
- 列出受影响的既有 FP、MOD、接口、状态/流程、测试点（可先粗列）。
- 受影响模块必须在原设计件中**就地扩展**：接口签名、字段、状态、错误分支、数据表随新能力一并修改；不得只在文末追加「新增模块」。
- 新增能力若与既有模块同域，必须扩展该模块而不是新建平行模块；确需新建时写明「为何不能复用」。
- 新增 REQ 影响验收语义时先重跑澄清并重新冻结范围，然后重跑设计、评审与回归。
- 设计件补「## 变更影响」矩阵，评审按检查项核对，测试按受影响的既有用例回归。
- 关闭 CR 仍需重新冻结范围（标准模式）或统一评审重新批准（简易模式），既有逻辑不变。

**设计件要求**（`design_p1` / `design_p2` / `simple_design` 的 brief 都追加「## 变更场景（CR 打开时）」段）：

- 必须包含 `## 变更影响` 小节，逐条列出：受影响条目（REQ/FP/MOD/接口/状态/测试点）| 既有内容摘要 | 变更后内容 | 兼容性（破坏/兼容）| 需更新的既有测试。
- 受影响的既有 MOD（简易模式为 §5.3 模块/文件与接口要点）必须就地修改，不得只追加「新增模块」章节；同域新增能力扩展既有 MOD（确需新建须写「为何不能复用」）。
- 必须写明对既有行为的保持/改变，并标注需要回归的既有用例。

**评审口径**：未在 CR 范围内的冻结件保持不变，其自身问题不属于本次评审对象（确有阻塞另提 `escalation`）；**CR 范围内的冻结件必须被检查是否已正确扩展/修正**。上游作者评审时，若被评审交付件没有就地扩展受影响模块、或没有「## 变更影响」小节，应提 major 意见。

**检查项与软告警**：`design-p1` 追加 P1-11、`design-p2` 追加 P2-11（变更影响矩阵已列出受影响的既有 REQ/FP/MOD/接口/状态/测试点，且受影响模块已就地扩展）；`simple-design` 追加 SM-11（§1.1/§5.3 就地扩展既有模块）。`design-p1` 追加 P1-12、`design-p2` 追加 P2-12、`simple-design` 追加 SM-12（界面类需求的线框图/状态矩阵/元素映射/交付文件清单，见「界面类需求的设计交付物」）。`checkChangeImpact(markdown, state, out)` 只在 `state.changes` 中存在 `open` 的 CR 且校验设计类交付件时生效：缺「变更影响」小节 → warning；有该小节但无任何 `REQ-`/`FP-`/`MOD-` 标识 → warning；涉及 `MOD-`/文件路径但未写「就地/修改/扩展」→ warning。全部为 warning，**无 CR 打开时不产生任何 warning**，既有在途需求零影响。

### 开发角色的架构质量要求

开发角色在「按设计实现、测试通过」之外，还必须满足以下硬性要求；同一组判据出现在开发 persona、
标准/简易 `development` 简报与 `dev-report` 模板中。

- **高内聚**：一个模块/文件只承担一类职责；新增能力若与既有模块同域，必须扩展该模块而不是新建平行
  模块；单文件明显臃肿（例如超过 300 行代码或单函数超过 60 行）需先说明拆分理由，否则拆分。
- **低耦合**：遵守设计件与代码库已声明的依赖方向（例如分层单向）；不得新增反向依赖（低层 import
  高层）；跨模块只经公开接口/注入点交互；契约（退出码、字段白名单、命令表、默认值）必须复用单一来源，
  不得复制常量。
- **高复用**：先搜既有能力（模块、工具函数、注入点、测试驱动）再写新代码；同一逻辑出现 ≥2 处必须
  抽取公共实现；禁止复制粘贴出两套等价实现；确需新建时在 `dev-report` 写「为何不能复用」。
- **可评审**：`dev-report` 必须包含 `## 7. 架构与复用`，覆盖模块与职责（单文件行数、最大函数行数）、
  依赖方向（新增/变化 import 边、反向依赖）、复用清单（文件:行号与「为什么不自己再写」）、新增公共逻辑
  （抽取位置与 ≥2 处使用）、重复实现检查（grep/静态检查命令与结果）、耦合风险与权衡。代码评审清单
  **CR-11（内聚）/ CR-12（耦合）/ CR-13（复用）** 逐项核对，并引用 §7 的具体行；只写「合理/已检查」
  不算证据。

**校验口径**（`validateDevReport`）：缺少 `## 7. 架构与复用` → **error**；章节内既没有「行」也没有任何
数字 → **warning**「架构与复用未给出行数/数量证据」；章节内出现「复用」但没有任何
`*.py/js/ts/go/java` 文件路径式引用 → **warning**「复用清单未给出具体文件/位置」。两条 warning 只提示，
不阻断在途需求；代码评审仍可据此提 finding。

### 构建与工具链原则（IMP-0045）

生成/初始化代码仓时遵循的构建原则，模板、角色指令、校验器、评审/测试检查项与交付分类器使用同一口径：

- **源码与可重建依赖/工具链缓存分界**：自研源码（含仓库根 `build/` 下的构建与清理脚本）入库；有官方来源的
  依赖与工具链在构建阶段下载，本地缓存可复用但不持久化入库；`node_modules/`、`.rust/`、`.toolchain/`、`.venv/`
  等缓存/工具链目录只留本地、按忽略规则处理；已入索引的用 `git rm --cached` 移出索引且不删本地缓存。
- **可复现版本锁定**：依赖锁文件（`package-lock.json` / `Cargo.lock` / `go.sum` 等）入库；git 依赖固定到具体
  commit 或 tag；工具链固定版本文件（`.nvmrc` / `rust-toolchain.toml` / `.tool-versions` 等）。
- **构建脚本目录与清理**：仓库根 `build/` 集中存放构建/清理脚本并入库；提供缓存清理命令
  （如 `build/<script> -Clean`，示例 `build/build.ps1 -Clean`），清理不删源码与锁文件。
- **网络边界**：写清构建阶段是否需要网络（下载依赖/工具链 vs 复用本地缓存）；运行时是否依赖网络单独说明。
- **忽略规则与文档**：`.gitignore` 或 `.git/info/exclude` 覆盖缓存/工具链目录；同步更新构建/开发文档
  （`README.md`、`AGENTS.md`）。

**模板与校验**：

- `design-p2` §15「构建与工具链」与 `simple-design` §14「构建与工具链」共用同一表模板（`BUILD_TOOLCHAIN_DESIGN_TEMPLATE`）。
- `dev-report` §8「构建与工具链」为强制章节：8.1 自研源码与可重建依赖/工具链缓存、8.2 可复现版本锁定、
  8.3 构建脚本目录与缓存清理、8.4 网络边界、8.5 忽略规则与文档同步。
- `AGENTS.md` 模板 §7「构建与工具链约定」，同样要求五类要素（原「本次变更影响」顺延为 §8）。
- `validateDevReport` / `validateSimpleDesign` / `validateP2` / `validateAgentsGuide` 共用
  `checkBuildToolchainSection`：缺章节、章节体为空或仅占位（`无`/`待定`/`TBD`/`不适用` 等）→ **error**；
  五类要素缺任一项 → **error**「缺少关键要素：…」。元素匹配只看章节正文（列表/表格），标题与引用说明行
  （`#`/`>` 开头）不计为证据；源码/缓存的判定要求出现第一方源码名（自研源码/第一方源码/业务源码）或同一行
  「源码 + 入库/版本库/版本控制」的绑定，避免被「清理不删源码」之类的词蒙混。
- **检查项**：代码评审 **CR-18**（构建与工具链原则五项 + dev-report §8 与仓库实际一致）；测试 **TS-22**
  （执行缓存清理后重新构建成功、锁文件与工具链固定版本文件入库、git 依赖固定 commit/tag、缓存未入索引且被忽略、
  网络边界/文档一致）。简报范围同步 `CR-01..CR-18`、`TS-01..TS-22`；P2/SM 检查项数量与范围不变（设计章节由
  `validateP2` / `validateSimpleDesign` 硬校验 + 设计评审简报追加核对）。
- **分类器/忽略规则**：`deliverables.ts` 把根 `build/**` 归为 `script` 允许入库，嵌套 `*/**/build/**` 仍是结果产物；
  新增 `*/**/build/`（仅嵌套）、`/.toolchain/`、`.venv/` 忽略模式；`review-scope.ts` 把 `.toolchain`/`.venv`
  计入第三方缓存排除类别。

### 测试用例思考框架

测试角色从「需求 / 验收标准」出发，先拆**可观察的判定点**（测试条件），再**逐条过** 10 种测试方法与
22 类启发式；每类都要写「是否适用 + 产出的 TC 或不适用/无产出理由」。不同需求适用面不同，允许
「不适用 + 理由」，但**不允许跳过不写**。同一段硬性框架写在 `req-tester` persona、标准 `test_design` /
`testing` 简报与简易 `test_design` 简报里。

**10 种测试方法（§8.1）**

| ID | 方法 |
|---|---|
| M-01 | 验收测试 |
| M-02 | 等价类划分 |
| M-03 | 边界值分析 |
| M-04 | 判定表/因果图 |
| M-05 | 状态迁移 |
| M-06 | 场景法 |
| M-07 | 错误推测 |
| M-08 | 组合/正交 |
| M-09 | 探索式 |
| M-10 | 故障注入/非功能 |

**22 类启发式（§8.2）**

| ID | 启发式 |
|---|---|
| H-01 | 结构与功能（SFDIPOT） |
| H-02 | 状态与生命周期 |
| H-03 | 业务规则与边界 |
| H-04 | 交互与可用性 |
| H-05 | 数据形态与生命周期（CRUD+） |
| H-06 | 数据一致性与持久化 |
| H-07 | 隐私与合规 |
| H-08 | 输入攻击 |
| H-09 | 安全与越权 |
| H-10 | 时间与时序 |
| H-11 | 并发与共享状态 |
| H-12 | 环境与平台 |
| H-13 | 资源与容量 |
| H-14 | 安装/升级/迁移 |
| H-15 | 变更影响（RCRCRC） |
| H-16 | 兼容与回滚 |
| H-17 | 性能与成本 |
| H-18 | 可靠性与故障恢复 |
| H-19 | 可观测性 |
| H-20 | 文档与契约一致性 |
| H-21 | 判定标准（FEW HICCUPPS） |
| H-22 | 探索式与历史缺陷（含 fuzz） |

**逐条过一遍的规则**（写在 persona / brief 里，由测试角色自检）：

1. 从需求与验收标准拆「可观察的判定点」（测试条件），再往下才是用例；
2. 先按 M-01～M-10 逐条推导，再按 H-01～H-22 逐类发散（每类 1–3 句「如果……会怎样」）；
3. 去重 + 按风险×频率排序，至少保留 1 条「低概率高后果」用例；
4. 写覆盖矩阵与缺口（REQ→验收→TC→证据）；
5. 冻结用例后再执行；执行中发现新场景只能新增用例并注明触发原因。

**§8～§10 结构**（`test-plan` 与 `test-plan-simple` 模板同构）：§8.1 方法表列
`方法 | 是否适用 | 代表性 TC | 不适用/无产出理由`（10 行）；§8.2 启发式表列
`启发式 | 是否适用 | 触发问句 | 产出的 TC | 不适用/无产出理由`（22 行，每行一句触发问句）；
§9 覆盖矩阵列 `REQ | 验收标准 | TC | 证据`，并写「未覆盖项与风险」；§10 写进入/退出准则、
暂停恢复条件、缺陷分级标准、回归范围依据（按影响面而非 TP 列表）。原「环境与数据」「通过标准」两节
不再单列：环境/平台/资源并入 H-12/H-13，通过标准并入 §10。

**检查项**：测试清单在 TS-01..TS-09 之后追加 **TS-10**（§8.1 M-01～M-10 全部过一遍）、
**TS-11**（§8.2 H-01～H-22 全部过一遍，逐类有触发问句与产出或不适用理由，不得跳行）、
**TS-12**（§9 覆盖矩阵 REQ→验收→TC→EV 可追溯）、**TS-13**（§10 退出准则、缺陷分级与回归范围依据）、
**TS-14**（§6 设计条目覆盖矩阵齐备、缺项阻断）、**TS-15**（§7 存在性/负向测试）、
**TS-16**（报告计划 vs 实际执行 + 未覆盖项逐条真人接受升级）、**TS-17**（§11 契约接线矩阵）、
**TS-18**（界面类交付真实入口冒烟证据）、**TS-19**（缺陷回归分层：局部优先、全局一次、轮次清晰）、
**TS-20**（进程清收与泄漏检查）、**TS-21**（异步生命周期与终态守卫）、**TS-22**（构建与工具链原则验证）。
代码评审清单追加 **CR-14**（契约项生产端→传输帧→消费端实现/断言）、**CR-15**（界面冒烟证据）、
**CR-16**（设计—实现文件清单一致）、**CR-17**（检视目标仅当前阶段产品源码交付件，排除项已在材料说明，
清单外源码改动已阻断或获 `scope:<path>` 接受）、**CR-18**（构建与工具链原则），测试代码评审清单追加 **TR-06**
（覆盖全部契约接线项与设计条目）、**TR-07**（检视范围仅测试源码交付件）。测试简报的清单范围同步写作
`TS-01..TS-22`，代码评审写作 `CR-01..CR-18`，测试代码评审写作 `TR-01..TR-07`。

**error / warning 口径**（`validateTestPlan`）：

- 缺 `## 8. 测试方法与启发式遍历` / `## 9. 覆盖矩阵与缺口` / `## 10. 退出准则与风险` → **error**
  「缺少章节：…」；缺 `## 6. 设计条目覆盖矩阵` / `## 7. 存在性/负向测试` / `## 11. 契约接线矩阵`
  同样是 **error**「缺少章节：…」；
- §8.1 表格缺任一 `M-01`～`M-10` 编号 → **error**「§8.1 缺少方法 M-xx」；§8.2 表格缺任一
  `H-01`～`H-22` 编号 → **error**「§8.2 缺少启发式 H-xx」；表格整体缺失 → **error**；
- 行级软告警（**warning**）：某行「是否适用」为空、既无 TC 编号也无「不适用/无产出」类文字、
  §8.2 某行「触发问句」为空；
- 既有校验不放宽：TP/REQ 引用、TC 覆盖、NFR 验证方案、与开发视角用例差异章节仍必需。

### 设计条目注册表与覆盖门禁

共享模块 `src/design-registry.ts` 从上游交付件确定性抽取设计条目
`{ id, kind, source, section, refs }`，供 `validateTestPlan`/`validateTestReport`/设计件校验共用：

- **抽取来源**：标准模式 = clarification「功能需求」REQ、design-p1「功能点分解」FP +「功能测试点」TP、
  design-p2「模块与文件清单」MOD +「接口设计」IF +「白盒测试设计」WB +「功能测试设计」DTC +
  「接口契约字段与界面元素清单」FIELD/FRAME/UI（以及列在契约表中的 IF）；简单模式 = simple-design「功能需求」
  REQ、「设计要点」FP→TP 表（FP 与 TP）、模块/文件表（模块ID）、契约表（IF/FIELD/FRAME/UI）。
- **不静默漏项**：缺章节/缺表格/缺必需列、ID 非法（非 `KIND-3 位数字`）、重复 ID、引用不存在的条目
  都是 **error**。设计要求无契约项时，design-p2/simple-design 必须在契约章节写
  「不适用：无接口/帧/界面字段」，否则 error。模块/接口/白盒/功能测试设计表的 ID 规则与上述一致。
- **test-plan §6 设计条目覆盖矩阵**（表头 `设计条目 | 条目类型/来源 | 对应TC | 证据/断言`）：注册表每条
  设计条目至少一行、引用已有 TC、证据/断言非空；缺项 error 列出缺少条目 ID 并阻断 `test_design`；
  覆盖计数与注册表条数不一致、孤儿引用、编号格式非法均为 error。TC 必须覆盖全部 REQ/TP（FP 可被 TC
  直接引用或经被覆盖的 TP 的 `对应FP` 覆盖）；`对应TP/REQ/FP` 均可。文档/清单明确：不得只覆盖已实现部分。
- **§7 存在性/负向测试**（表头 `条目 | 预期 | 判定方式 | 对应TC`）：FP/MOD/IF/FIELD/FRAME/UI（设计存在但
  当前实现可能缺失的条目：文件/模块、路由/接口、资源、字段/帧字段、界面元素、点击响应等）每条至少一行
  且引用已有 TC、预期与判定方式非空；缺项 error。缺实现时测试必须失败而不是省略。
- **§11 契约接线矩阵**（表头 `契约项ID | 生产端 | 传输帧 | 消费端 | TC/证据`）：覆盖注册表全部
  IF/FIELD/FRAME/UI；每项至少一行，生产端/传输帧/消费端非空（不得是占位），TC/证据必须引用已有 TC；
  缺行/缺端点/缺 TC/孤儿引用为 error。设计无契约项时章节必须写「不适用：无接口/帧/界面字段」。
  仅测构造函数/纯函数不算契约覆盖；文档、评审清单（CR-14/TR-06/TS-17）同步要求端到端断言。
- **IMP-0024 机械预检**：REQ/FP/TP/TC 全覆盖、无孤儿引用（测试计划任意位置引用不存在的设计条目/TC 均
  error）、重复 TC、覆盖计数复算、编号格式（设计条目与 TC 均为 3 位数字）全部 error。
- **test-report §7 计划 vs 实际执行**（表头 `TC | 计划 | 实际结果 | 证据ID | 升级ID | 接受项键`）：测试计划每个 TC 必须
  出现且与「用例结果」一致；结果为 通过/失败/未执行（或同义状态），通过必须有 `EV-xxx`，失败即 error；
  未执行行必须填 `升级ID` 且 `接受项键` 精确含该 TC-ID 并被该升级接受（legacy 允许推导 TC-ID + warning）。
- **test-report §8 未覆盖/未自动化条目**（表头 `条目 | 类别/原因 | 升级ID | 接受项键 | 接受结论`，或写「无」）：
  每行 `升级ID`（ESC-xxx）必须指向 `state.escalations` 中已 `resolved` 且 `acceptedItems` 按精确键接受 `接受项键`
  （ID/路径/label 全等）的升级，且每个引用升级须至少接受一个列出的键；否则 error（`ERR-ESC-001/002/004`，含可接受
  键清单与示例），`testing` 与 `ga_analysis` 门禁阻断，GA 文档不生成。报告其它位置出现「未自动化/未自动验证/人工
  走查/无法测量/无浏览器/人工确认/人工验证」等风险行时，必须同行写 `升级ID` 与 `接受项键：<keys>`（或紧凑写法）
  并被精确接受（legacy 从 ESC 前短语/显式 token 推导 + warning）；只写风险条款不放行。
- `test_code_review` 提交评审前会校验 test-plan（含上述覆盖/存在性/契约/风险升级），不通过拒绝评审；
  review 材料展示「已接受的升级与豁免（真人裁决）」与测试设计评审依据。

### 界面类需求的设计交付物（UI/GUI）

`src/ui-design.ts` 是 UI 判定与章节校验的单一来源，规则也写进模板：

- **确定性判定**：显式「界面类需求：是」→ 界面类；显式「界面类需求：否」→ 非界面类；无声明时，
  「功能需求 / 功能原型」章节含 前端/GUI/页面/界面/浏览器/DOM/CSS/视口 等关键词，或文档出现
  界面示意/界面元素清单/界面元素映射表/线框图/页面流向图/低保真/UI-NNN → 界面类。
  范围外/范围框定章节不参与关键词判定（「不做 GUI/界面」不会误判）。
- **强制章节**（仅界面类需求；缺任一 **error** 阻断对应阶段提交/门禁）：
  1. 澄清件 §12 / 简易设计 §9：低保真界面示意图或页面流向图（mermaid/ASCII 图代码块或图片引用）+
     界面元素清单表 `元素ID | 区域 | 必需元素 | 状态 | 操作路径 | 目标视口`；元素 ID 必须为 `UI-NNN`
     且不重复，各列非空，目标视口须为明确尺寸（如 `1280x800`）。
  2. 一阶段设计 §11 / 简易设计 §10：详细线框图/布局图（可验证图代码块/图片引用，并写明区域位置与层级、
     固定尺寸或栅格、最小视口、滚动策略、颜色/字体规范、状态样式）+ 交互流程与状态矩阵表
     `状态 | 触发 | 界面表现 | 操作 | 下一状态`（至少一行，每行各列非空且可判定）。
  3. 二阶段设计 §3.2/§3.3 / 简易设计 §11：界面元素映射表
     `元素ID | 区域/元素 | DOM选择器/CSS | 文件 | 接口字段/帧字段 | 状态` + 交付文件清单
     `文件路径 | 职责 | 对应元素/区域`；澄清元素清单的每个 UI-NNN 必须被映射表覆盖、并出现在交付文件清单
     「对应元素/区域」中；映射表「文件」列必须是可识别的相对路径并列入交付文件清单；映射表/清单不得为空。
- **注册表联动**：`design-registry.ts` 从界面元素映射表注册 **UI** 条目（进入 test-plan §6/§7/§11 强制覆盖），
  并把 MOD 表路径、映射表「文件」列、交付文件清单抽取为 `files` 必需交付文件；标准模式由澄清件判定 UI，
  简易模式由 `simple-design` 自身判定。
- **检查项**：CL-15（澄清）、P1-12、P2-12、SM-12；范围编号 `CL-01..CL-16`、`P1-01..P1-15`、
  `P2-01..P2-17`、`SM-01..SM-16`；brief/persona 同步。

### 界面类交付的真实入口冒烟（smoke）与设计—实现对账

- **smoke 命令槽位**：`req_config(commands={smoke:"..."})`；`autoDetectCommands` 识别 package.json 的
  `test:smoke`（优先）或 `smoke`；`req_verify(names=["smoke"])` 以 `kind="smoke"` 记录证据（退出码、日志、
  耗时、代码指纹），`req_dev_start` 的基线命令也会包含已配置的 smoke（基线证据 gate 不采信）。
- **何时需要 smoke**（`src/smoke.ts` 的 `smokeRequirement`）：执行模式对应的设计判定为界面类需求；或设计声明的
  交付文件含前端/静态资源（`.html/.htm/.css/.scss/.sass/.less/.vue/.svelte/.jsx/.tsx`，或
  `public/static/assets/web/frontend/client/ui/www` 目录下的 js/ts）；或 base..HEAD diff 含同类文件。
  后端 JS（非前端目录）不强制 smoke。
- **gate**：`development`、`code_review`、`test_code_review`、`testing`、`ga_analysis` 阶段要求存在
  非基线、`kind="smoke"`、`exitCode=0`、`fingerprint=当前代码指纹` 的最新 smoke 证据；缺失/失败/指纹过期
  均为 blocker。日志协议（只解析日志的 stdout/stderr 输出段）：
  - `SMOKE_HTTP_OK url=<url> status=200 mime=<mime>`（真实服务 GET 页面）；
  - `SMOKE_ASSET_OK url=<asset> status=200 mime=<mime> bytes=<n>`（页面引用的每个静态资源逐个断言，
    status=200、MIME 非空、bytes>0，至少一条）；
  - `SMOKE_ASSETS_OK count=<n>`（汇总，`count` 必须等于 `SMOKE_ASSET_OK` 明细行数）；
  - `SMOKE_BROWSER_OK viewport=1280x800 interaction=<动作>`（无头浏览器按 1280×800 渲染并至少一次关键交互）；
  - 无浏览器标记时，必须有已 `resolved` 且 `acceptedItems` 匹配 `smoke:browser` 的升级，否则 blocker。
- **设计—实现对账**（`src/reconcile.ts`）：`development`、`code_review`、`test_design`、
  `test_code_review`、`testing`、`ga_analysis` 门禁经注册表读取设计声明的必需交付文件
  （MOD 路径、界面元素映射文件、交付文件清单），逐个检查在 `codeDir` 的相对路径**存在且非空**
  （文件 size>0；目录非空）。缺失/为空为 blocker，除非存在已 `resolved` 且 `acceptedItems` 匹配
  `file:<path>` 的升级（记录 warning）或经变更流程改写设计文件清单；绝对路径/`..` 路径直接 blocker。
  界面元素/接口条目的测试覆盖由 test-plan §6/§7/§11 强制（缺 UI-NNN 覆盖/存在性/接线阻断 `test_design`）。
- **检查项**：TS-18（测试）、CR-15（界面冒烟证据）、CR-16（设计—实现文件清单一致）；brief/persona 同步。

### 评审检视范围与评审哈希

- **范围解析**（`src/review-scope.ts` 的 `resolveReviewScope` / `reviewScopeForState`）：新需求（workflowVersion=2）
  `code_review` 的检视目标是 base..HEAD 中第一方产品源码 + 构建/工具脚本 + 构建/工具配置 + 依赖清单与锁文件
  （各自作为独立类别 `includedKinds`：`source`/`script`/`config`/`lockfile`，不混为 source，并进入 diff 与评审
  失效指纹）；`test_code_review` 只检视测试源码交付件。第三方依赖/工具链缓存（任意层级 `node_modules/`、`vendor/`、
  `.rust/`、`.toolchain/`、`.venv/`、`third_party/`、`third-party/`、`bower_components/`）、构建/编译输出、覆盖率
  与测试结果、证据目录、文档、过程/结果产物以及其他类型一律排除；排除项以 `{path, category, reason}` 返回。
  旧需求（legacy）保持旧范围（仅产品源码）并给 warning；`reviewScopeBlockers` 同时输出 legacy warning。
- **评审材料**（`review-input.ts`）：两个评审阶段的 diff 仅含检视范围内文件，并新增
  `## 已排除的第三方/非源码交付件` 段落（路径 | 类别 | 原因 + 已排除数量），不静默省略；材料清单与来源
  反映检视范围。`test_code_review` 另列「产品源码改动（仅路径）」供 TR-03 核对是否修改产品代码（不含
  第三方/非源码路径）。
- **设计交付文件清单白名单**：`design-registry.ts` 的 `files`（MOD 路径、界面元素映射文件、交付文件清单）作为
  `code_review` 白名单；清单外**产品源码**改动为范围蔓延 **blocker**（阻断 `code_review` 门禁），已 `resolved`
  且 `acceptedItems` 经统一匹配器接受 `scope:<path>`（或 `scope:*`）的升级可豁免并转为 warning。无设计文件
  清单（旧夹具/无设计件）时不做白名单阻断；设计件存在但注册表解析错误（`designDeclaredFilesResult().errors`）
  时 **fail-closed**：`reviewScopeBlockers` 报 blocker（`ERR-GIT-004`）并在材料单列「设计交付文件清单解析错误」。
- **评审哈希与失效**（`gates.ts` 的 `currentReviewHash`/`reviewGate`、`service/review.ts` 的提交校验一致）：
  `code_review`/`test_code_review` 的哈希为 `交付件哈希:检视范围指纹`；`reviewScopeFingerprint`
  （`git.ts`）只对范围内文件的 `base..HEAD` diff 与当前工作区内容求哈希。第三方/非源码交付件或非本阶段源码
  变化不使评审失效；范围内文件（含新需求纳入的构建脚本/配置/锁文件）变化使评审失效并需重新取材料。评审材料
  diff 使用 `git diff <base>`（与评审哈希的工作区口径一致）。证据与全量 `codeFingerprint` 口径不变
  （锁文件/构建脚本变化仍使测试证据指纹失效）。
- **分支/工作区/HEAD 交付完整性（TODO 33 / J8+N2）**：`req_verify` 入口与锁内复查当前分支必须是需求分支
  （`ERR-GIT-010`，安全底线对 legacy 同样适用）；允许 dirty 运行 `req_verify`，证据记录 `gitHead`/`gitBranch`/`dirty`。
  `code_review`/`test_code_review`/`testing`/`ga_analysis`/`ga` 出口及 `req_ga` 统一检查需求分支、工作区干净
  （`ERR-GIT-011`）与最新通过证据的 `gitHead`（或 legacy 的代码指纹）与当前代码 HEAD 一致；新需求阻断，legacy
  仅 warning；dirty 可跑测试但不可交付，提交后须重新验证。
- **检查项**：CR-17（代码评审）、TR-07（测试代码评审）；brief/persona/common 同步。

### 缺陷回归分层与测试报告

- **test-report 模板 §9「缺陷回归验证」**：`缺陷 | 影响面（local/global） | 局部证据（targeted） |
  全局证据（每轮一次） | 说明`，无缺陷写「无」。
- **TS-19**（测试清单）：分层回归——局部优先、全局一次、轮次清晰；检查项/简报/persona 同步
  （`TS-01..TS-22`、`CR-01..CR-18`、`TR-01..TR-07`）。
- 命令槽位、`req_verify`/`req_defect` 字段与判定规则见 §7「缺陷回归门禁（分层，TS-19）」与「缺陷分层命令
  与证据」。

### 设计约束继承与验收口径语义（IMP-0017 / IMP-0021）

- design-p1/design-p2/simple-design 模板含 `## 约束继承与新增` 分区表（`约束 | 分类（继承自基线/新增/待定） |
  来源/依据 | 接受项键`）。校验器（`validation.ts` 的 `checkConstraintInheritance`）对缺章节/缺表/分类非法/继承无来源/
  新增无来源（须含 REQ/FP/ANG/Q-/ESC-/澄清/提出人确认/基线文档/一阶段设计等来源）→ error；
  `待定` 项须在来源列写出实际 `ESC-NNN` 并在 `接受项键` 列写出精确键（默认约束文本），由该升级 `resolved` 且
  `acceptedItems` 精确接受（`decision` 不参与匹配，`ESC-` 子串不算 ID；结构化模式缺列/缺键报 `ERR-ESC-002`，
  其余报 `ERR-ESC-001/004` 并附可接受键），否则 error（`validateArtifact` 将 state 传入 validateP1/P2/SimpleDesign）。
- clarification/simple-design 模板含 `## 验收口径语义` 表（`REQ | 判定入口 | 边界条件 | 反证条件 | 阈值归属`）；
  `checkAcceptanceSemantics` 对缺章节/缺表/缺列/缺少某 REQ 行/任意单元格为空或占位（无/待定/TBD/视情况/看情况等）
  → error。
- 检查项 **P1-13 / P2-13 / SM-13**（约束继承与新增）、**CL-16 / SM-14**（验收口径语义）；brief/persona 同步。

### 非阻塞评审观察（IMP-0036）

- 类型：`Observation { id: OBS-NNN, stage, ownerRole, ownerStage, location, description, suggestion,
  status: "open" | "disposed", disposition?, disposedBy?, disposedAt?, raisedBy, raisedAt }`，挂在
  `ReviewCycle.observations`，`ReviewSubmission.observationIds` 关联提交时创建的观察。
- `req_review_submit` 接受 `observations[]`（`location`/`description`/`suggestion` 必填，
  `ownerRole`/`ownerStage` 缺省为本阶段作者/当前阶段）；批准时允许带观察（与 findings 不同）。
- `req_finding(action="dispose", observationId="OBS-xxx", note="处置结论")` 由负责人角色或主控执行，
  写入 `disposition` 并置终态 `disposed`。
- **`ownerStage` 承接语义（TODO 37 / E7）**：未指定或等于当前阶段的观察在当前阶段阻断推进；`ownerStage` 位于
  当前阶段之后的观察允许推进并承接（不阻断中间阶段），到达承接阶段后（及离开前）必须处置完毕；已处置的观察
  永不阻断。`canAdvance`/`blockingObservations`/`status`/评审材料口径一致；旧 state 缺 `ownerStage` 按当前阶段处理。
  不影响 `reviewSubmit` 批准。

### 开发启动前验证配置自检与基线分诊（IMP-0027）

- `config-check.ts`：`validateVerificationCommands` 校验命令槽位白名单（build/unit/functional/lint/nfr/smoke/targeted）、
  非空、单行且无控制字符、不以 shell 操作符开头、引号配对、可执行命令名可解析（PATH 或路径存在；内置命令除外）。
  `req_config` 非 redetect 更新时拒绝不通过的命令；`req_dev_start` 要求 build/unit/functional 齐全并复检。
- `RequirementState.baselineTriage { completed, configOk, failures[{name,exitCode,expected,reason?}], reason?, triagedAt? }`。
  `req_dev_start` 支持 `baselineExpectedFailures?: string[]`、`baselineReason?: string`：失败命令在标注列表中 →
  `expected=true`；全部失败已标注 → `completed=true` 并置 `developmentStartedAt`；否则 `completed=false`、
  不置 `developmentStartedAt` 并返回未完成提示（可重试）。
- `development` 门禁要求 `baselineTriage` 存在、`configOk`、`completed`（旧 state 缺字段按未分诊阻断）；
  之后的 build/unit/functional 证据仍要求 `baseline=false`、exit=0、当前指纹。

### 缺陷修复 NFR 证据与进程清收（IMP-0038）

- `Defect.touchesExecutionPath?: boolean`，`req_defect(action="fix")` 接收同名参数（`impactAnalysis` 含
  执行路径/关键路径/性能/热路径时也置 true）。`defectRequiresNfrEvidence(state, defect)` 为真当且仅当
  `touchesExecutionPath===true` 或 `nfrIndicatorsFor(state)` 非空。
- `req_defect(action="verify")` 在分层回归检查之后调用 `defectNfrEvidenceBlocker`：要求存在非 baseline、
  `kind="nfr"`、exit=0、指纹=当前代码、`at >= fixedAt` 的证据，否则拒绝验证。
- test-plan `## 12. 进程清收与泄漏检查`、test-report `## 10. 进程清收与泄漏检查`（校验关键词：子进程/端口/临时文件
  与清理/无残留）；检查项 **TS-20**；TS-19 补充执行路径修复 NFR 证据要求。

### 异步生命周期与终态守卫（IMP-0044）

- design-p2 §7 与 simple-design §5.2 模板要求终态入口守卫、状态迁移表与迟到/重复/乱序事件（连接关闭、
  异步回调、超时定时器）单测；test-plan `## 13. 异步生命周期与终态守卫`、test-report `## 11. 异步生命周期与
  终态守卫`。
- `validateTestPlan` 从澄清/设计件识别连接/会话/异步生命周期（断线/重连/连接层/连接事件/websocket/socket/
  TCP/订阅事件/异步生命周期/会话生命周期等）：要求测试用例表存在覆盖迟到/重复/乱序/终态且命中连接/会话/
  关闭/回调/定时器/状态/事件关键词的 TC，否则 error；该章节写「不适用」且无对应 TC 也 error；无此类生命周期
  时允许「不适用」。检查项 **TS-21**。

## 8. 交付件目录

```text
<controlDir>/.requirements/REQ-YYYYMMDD-NNN/   # 事实源（权威）
  requirement.md  qa.md  clarification.md  feasibility.md
  design-simple.md（简易模式）design-p1.md  design-p2.md  dev-report.md  agents-guide.md
  test-plan.md  test-report.md  traceability.md  ga.md
  reviews/<stage>-r<n>.md
  evidence/*.log[.gz]   # 证据日志（baseline 可压缩为 .log.gz），不进入 docs 副本
  state.json  state.lock  state.json.bak-v*     # 状态 / 跨进程锁 / 迁移备份
  events.jsonl  events.jsonl.gz  archive.json   # 事件日志与归档（GA 后自动归档）
  scope-baseline.json
<controlDir>/.requirements/.sequence.json        # 需求 ID 持久序列（不解析 state 分配）
<codeDir>/docs/REQ-YYYYMMDD-NNN/               # 本地导出副本（过程产物，默认不随代码提交）
  上述文档 + reviews/ + README.md（索引）
```

## 9. 工具面（摘要）

`req_*`：`req_create`、`req_mode`、`req_list`、`req_status`、`req_brief`、`req_config`、`req_question`、
`req_scope_confirm`、`req_artifact`、`req_review_input`、`req_review_submit`、`req_finding`、
`req_advance`、`req_change`、`req_dev_start`、`req_verify`、`req_defect`、`req_escalate`、
`req_ga`、`req_cancel`、`req_drive`、`req_improvement`、`req_scaffold`、`req_doctor`（核心工具；
另有 `req_preflight`/`req_protocol` 等只读工具，共 26 个工具）。

`/req-*`：`/req-new`、`/req-status`、`/req-next`、`/req-answer`、`/req-pause`、`/req-resume`、
`/req-cr`、`/req-improvements`、`/req-improvement`、`/req-doctor`（共 10 个）。

## 10. 错误码体系（OPT-02）

- **注册表与命名空间**：`src/issue-codes.ts` 定义 `ISSUE_CODES`（`domain`/`severity`/`summary`/`messageKey`），
  code 一律匹配 `^ERR-(CLAR|FEAS|DSGN|UI|TEST|DEV|DEF|EVID|GIT|CFG|SEC|STORE|SMOKE|REV|BATCH|ART|POL|GEN)-\d{3}$`，
  前缀与域一致、不复用不改义；错误码绝不占用交付件实体 ID（`UI-001`、`CL-01`、`TC-001`、`REQ-001` 等）。
- **文案分离**：`src/issue-messages.ts` 按 `messageKey` 保存 `{name}` 占位模板；`src/issues.ts` 的
  `issue(code, params, location)` 渲染 `ValidationIssue { code, severity, message, location?, params? }`（未提供的占位
  保留 `{name}` 便于发现漏参），`pushIssue(out, code, params, location)` 同时写入 `errors`/`warnings` 纯文案兼容数组与
  `issues` 结构化数组（`ValidationResult`、UI 校验输出、`AdvanceCheck` 等均新增可选 `issues`）。
- **兼容格式化**：`formatValidation` 对能匹配到 issue 的条目输出 `- [ERR-CODE] message（location）`，旧结果（无 issues）
  输出与以前逐字一致；`errors`/`warnings` 本身始终是最终文案，不含 `[CODE]`。
- **已迁移校验器**：validation 的 clarification/feasibility/design-p1/design-p2/simple-design/dev-report/agents-guide/
  test-plan/test-report（含设计条目覆盖、存在性、契约接线、计划 vs 实际、未覆盖未接受、风险升级、进程清收、
  NFR 验证、最终结论）、UI 设计章节校验、smoke 日志与证据门禁、config-check 命令自检、reconcile 设计—实现对账、
  git 交付审计、review-scope 蔓延检查。未迁移规则保持只写 `errors/warnings`；迁移不改变旧文案，现有测试兼容。
- **错误码文档**：`scripts/gen-issue-docs.mjs` 从构建后的注册表/模板生成 `docs/ISSUE-CODES.md`（code、severity、
  domain、summary、message 模板），`--check` 比较磁盘与重算结果，纳入 `npm run check` 与 CI。

## 11. 模板/检查项/范围单一来源（OPT-03）

- **canonical 源**：`spec/checklists.json`（检查项 `group`/`prefix`/`id`/`item`，8 组共 108 项）与
  `spec/templates/*.md`（至少 clarification、test-plan、test-plan-simple、test-report）；可选 `spec/partials/`、
  `spec/briefs/`、`spec/personas/`。模板支持 `{{include:name}}`（最多嵌套 2 层，循环引用报错）、
  `{{checklistRange:XX}}` 与 `{{checklistList:XX}}`。
- **生成器**：`scripts/spec-compile.mjs` 提供 `loadSpec`/`validateSpec`/`compileSpec`（纯函数）；
  `scripts/gen-spec.mjs [--check] [--spec-dir] [--out]` 生成入库的 `src/generated/checklists.ts`
  （`CHECKLISTS`、`CHECKLIST_RANGES`、`checklistRange`、`expandChecklistPlaceholders`）与
  `src/generated/templates.ts`（`TEMPLATES`）；`--check` 逐字节比较，漂移 exit 1。
- **校验**：重复 ID、分组/前缀混用、编号不连续、未知清单前缀、未定义/循环 include、与当前计算范围不一致的
  硬编码旧范围均被 `validateSpec` 拒绝；`validateSourceRangeTokens` 还拒绝 `src/constants.ts`、
  `src/service/common.ts`、`roles.js` 中硬编码的清单范围字面量（`CL/P1/P2/SM/CR/TR/TS/IM`）。
- **消费方**：`src/constants.ts` 从生成物读取 `TEMPLATES`/`CHECKLISTS`/`CHECKLIST_RANGES`（既有导出名不变），
  `STAGE_BRIEFS`/`STAGE_BRIEFS_SIMPLE` 展开 `{{checklistRange:XX}}`；`common.ts` 与 `roles.js` 用
  `checklistRange("XX")` 引用范围；`spec/README.md` 记录「改 spec → gen:spec → build → check → 提交」流程。

## 12. 类型检查与 CI（OPT-04）

- **开发期依赖**：`package.json.devDependencies` 固定 `typescript` 与 `@types/node` 精确版本，`package-lock.json`
  （lockfileVersion 3）入库；**运行时 `dependencies` 保持为空**，插件运行只用 Node 内置模块，`lib/` 随包提交。
- **tsconfig**：`strict`、`noEmit`、`module`/`moduleResolution` 为 `NodeNext`、`types: ["node"]`，include `src/**/*.ts`；
  `npm run typecheck` 运行 `tsc -p tsconfig.json`。
- **脚本与漂移门禁**：`package.json.scripts` 含 `build`、`typecheck`、`gen:patch`、`gen:spec`、`gen:issue-docs`、
  `check:patch`、`check:spec`、`check:issue-docs`、`check:clean`、`test` 与 `check`（build → gen-patch --check →
  gen-spec --check → gen-issue-docs --check → typecheck → tests）。`scripts/gen-patch.mjs --check` 检测
  `cordis.patch.yml` 漂移；`scripts/check-clean-worktree.mjs` 执行 `git status --porcelain --untracked-files=all`，
  任何未跟踪/已暂存/已修改文件都 exit 1（补足 `git diff --exit-code` 漏检未跟踪文件）。
- **CI**：`.github/workflows/ci.yml` 在 Ubuntu/Windows × Node 22/24 运行 `npm ci`、build、三处漂移检查、
  typecheck、tests、`git diff --exit-code` 与 `check-clean-worktree.mjs`；`.nvmrc` 固定开发 Node 22.13.0。
- **注意**：`roles.js` 现在从 `lib/generated/checklists.js` 读取范围，因此单独运行 `gen-patch` 前需先 `build`
  （`check` 与 CI 顺序已保证；`lib/` 入库）。

## 13. 评审分页、改进项来源与低危行为

- **`req_review_input` 分页校验**：`part` 必须是非负整数且在 `0..totalParts-1`，小数/负数/越界直接报错且不写入
  `partsRead`（不产生投递记录）；`pageChars` 在工具 schema 中暴露，必须是 2000–20000 的整数，非法值报错不 clamp。
  `ReviewInputDelivery` 保存 `pageChars`、`artifactHash`、`digest`：同一材料中途改变 `pageChars` 被拒绝（材料变化
  才重新开投递并重置已取页）；省略 `pageChars` 时沿用已记录的页宽（新投递默认 6000）；事件记录含 `pageChars`。
- **改进项来源去重**：`ImprovementItem.sourceCount` 按来源需求 ID 去重（`sourceIds`），同一需求多次合并或同一批
  多次合并不增加 `sourceCount`；不同需求合并才 +1（旧条目无 `sourceIds` 时首次合并按旧行为计数并记录 ID）。
- **预设选择缓存**：`pendingPresets` 使用有界缓存（`pendingPresetLimit` 默认 100、`pendingPresetTtlMs` 默认 600000ms），
  超出上限淘汰最旧条目、过期惰性清理、Agent 挂载或 `agent/disposed` 时删除对应条目。
- **低危清理**：检查项证据必须含可核查锚点（`#`/`:`/`/`、`§N`、`第 N 行`、具体扩展名路径、`EV-NNN`、`sha256`），
  裸 `md` 子串不再放行；`git status` 用 `-z` 解析（非 ASCII 路径按原样参与忽略分类与指纹）；
  `review-scope` 对 `test_code_review` 有意不做范围蔓延检查（注释说明）；改进项提交只做一遍全量校验；
  `docs/REQ-*` 文档副本永不提交（无 `allowCommit` 路径）。

## 14. 状态锁、迁移、归档与流程版本（OPT-05 / TODO 23/31/32/70）

- **跨进程状态锁**（`src/state-lock.ts`）：同进程按解析后的锁路径维护公平 FIFO Promise 队列；跨进程用原子创建
  `state.lock`（`open(..., "wx")`）互斥，锁内容 `{pid, hostname, sessionID, token, acquiredAt}`。同主机且 pid 不存在
  （`process.kill(pid,0)` 返回 `ESRCH`）视为陈旧锁立即清理；损坏（非 JSON）锁超过 `stateLockStaleMs` 才清理；释放仅当
  token 仍匹配才 `unlink`。等待超过 `stateLockTimeoutMs` 抛 `StateLockError("ERR-STORE-001")`，文案含需求 ID、持有者
  pid/session/acquiredAt、锁路径与整改建议。**禁止透明重入**：`AsyncLocalStorage` 检测同一异步调用链对同一 key 的嵌套
  获取，立即抛 `ERR-STORE-005`（不等待、不死锁）；锁释放后派生的异步任务 `active=false`，正常排队。
- **统一状态写入**：`withState`/`withStateDecision` 是唯一 state 读-改-写入口（锁内 `loadState → fn → revision += 1 →
  saveState → appendEvent → archiveRequirementDocs`）；`recordDelivery` 复用同一状态锁但保持不 bump revision 的旧语义；
  `continueRequirement` 自动续跑使用同一入口（不再有 `:autodrive` 锁）；`req_create` 的 ID 分配走 `.create.lock`。
- **blockedOn 派生**：`src/blocked-on.ts` 从 state 派生阻塞集合：open 阻塞澄清问题（`human_question`）、open 裁决
  （`human_escalation`）、标准模式澄清范围待真人确认或条件可行未接受（`human_scope`）。`canAdvance`、`statusText`、
  `briefText`、横幅与自动续跑前置检查都使用派生结果；多个阻塞并存时全部保留、解除一个不清除其他；旧 state 的
  `blockedOn` 字段在加载/保存时按派生值归一（兼容旧字段读取）。
- **流程版本**：`state.workflowVersion` 记录创建时规则版本；新建需求写入 `2`，旧 state 缺失时映射为 `1`/legacy 并在
  `statusText`/`briefText`/横幅/`req_doctor` 给出显式告警（不强制追溯迁移；后续严格规则由 `isWorkflowV2` 单点切换）。
- **长命令两阶段（B2）**：`req_dev_start` 与 `req_verify` 阶段 1 锁内预检（角色/阶段/配置/重复全局等）并记录代码指纹 →
  阶段 2 锁外执行命令并写候选日志 → 阶段 3 重新取锁复核所有写前约束与代码指纹：配置/阶段/缺陷状态或指纹变化则丢弃本次
  证据（候选日志保留为 `discarded-*`）并报 `ERR-EVID-005`；阶段 3 还会捕获期间新出现的重复全局验证违规；证据只在阶段 3
  统一写入（revision/events/归档一致）。同名命令在一次运行中只执行一次（结果共享给各槽位证据）。
- **基线安全子集**：`req_dev_start` 默认只运行 `build`/`unit`/`functional`（`BASELINE_COMMAND_NAMES`）；`targeted`/`smoke`/
  `nfr` 等带语境/重型槽位不进入基线（只能通过 `req_verify` 显式执行）。基线失败分诊语义不变：未标注失败使
  `baselineTriage.completed=false` 并阻断开发门禁；`baselineExpectedFailures`/`baselineReason` 标注后完成。
- **schema 迁移与备份**（`src/migrations.ts`）：`CURRENT_SCHEMA_VERSION` 保持 1；`migrateState(raw, {migrations?})` 按
  `from → to=from+1` 链式应用迁移并 `normalizeState` 补默认数组/对象；缺 `schemaVersion` 视为 1；未来版本/迁移抛错抛
  `ERR-STORE-002`，不修改原文件；`loadState` 只读不写盘；`saveState` 在磁盘旧版本低于目标版本时一次性复制为
  `state.json.bak-v<旧版本>`（幂等）；`saveState({expectedRevision})` 不匹配抛 `ERR-STORE-003`。
- **events 归档**（`src/archive.ts`）：`events.jsonl.gz` 保存完整历史；`events.jsonl` 仅保留最近 `eventsKeepRecent`（默认 200）
  行尾窗口；`archive.json` 记录 `{id, archivedAt, finalStage, finalRevision, stateSha256, events:{total, tailStartIndex, tailCount,
  tailHeadHash, gzBytes}, evidence:{total, compressed}, files[]}`。`splitTailEvents`/`planEventsArchive` 是读取、再次归档、
  manifest 更新的唯一公式（`tailStartIndex` 为全局索引，`total - tailStartIndex === tailCount`；`tailHeadHash` 定位中断后的
  尾窗口）；写入顺序 gz（原子+fsync）→ manifest → events.jsonl，前序失败不截断原 events；不一致 fail-closed 抛
  `ERR-STORE-004`；`readEvents` 经 `readEventsFull` 返回完整历史；GA 成功后自动触发归档（失败仅警告）；
  `scripts/archive-requirement.mjs <controlDir> <id> [--keep N] [--no-compress-evidence]` 可重复执行（幂等）；
  baseline 证据日志压缩为 `.log.gz`（删除原 `.log`），`readEvidenceLog` 先读原路径再回落 `.gz`。
- **交付件/评审提交原子性**：`req_artifact` 锁内复查阶段/作者/允许交付件/`validateArtifact`/冻结澄清哈希；入口阶段与当前
  阶段不同且当前阶段不允许该 kind 时抛 `ERR-ART-021`（允许时按当前阶段重新校验并注明阶段变化）；文件写入顺序 artifact →
  AGENTS.md → state 注册，回调失败或 state 保存失败均回滚文件。`req_review_submit` 锁内复查阶段、评审人角色、当前评审哈希
  与材料摘要，阶段/材料变化抛 `ERR-REV-061` 且不写部分记录。
- **损坏 state 与 ID**：`scanStates(controlDir)` 返回 `{states, corrupted[{id,dir,error,code:"ERR-STORE-010"}], otherDirs}`；
  `listRequirements`/`getStatus`/`req_doctor`/横幅/自动续跑显式报告损坏目录，不静默跳过、不当作不存在；需求 ID 由
  `.requirements/` 下目录名 + `.sequence.json` 求 `max+1`（不解析 state），并发 `req_create` 用控制目录文件锁原子分配；
  `createRequirementState` 对已存在目录抛 `ERR-STORE-011`。

## 15. 结构化交付件、NFR-ID、变更槽位与适用性事实（第 2A-1 组）

- **结构化交付件（OPT-01）**：交付件末尾可带唯一 `json req-artifact` 围栏块（`schemaVersion:1`、`kind`、`payload`）。`req_artifact` 支持 `content`、`data` 或两者（至少一个）：只传 `data` 由 `renderArtifact` 单向生成 Markdown+结构块+生成标记；同传时比较完整语义模型（`ERR-ART-007`）；结构化路径下正文与 payload 完整语义深比较（`ERR-ART-006`，列出字段路径）、生成标记哈希校验（`ERR-ART-009`）；解析错误 `ERR-ART-001..005`。无结构块仍走旧 Markdown 校验，`state.config.artifactFormat` 可回退（`markdown`）或强制（`structured` → `ERR-ART-008`），`artifactLegacyWarning` 输出 `ERR-ART-010`。`ArtifactRecord.format/schemaVersion/generated` 记录格式信息；设计注册表优先读结构块。
- **NFR-ID（H2）**：澄清 §7 / 简易设计 §6 NFR 表首列 `NFR-ID`（`NFR-NNN`）；设计注册表新增 `NFR` kind；P1 DFX、P2 NFR/DFX 实现、test-plan §3、test-report §4、追踪矩阵按 NFR-ID 追踪（`ERR-NFR-030..035`）；`state.nfrIdLedger` 保留指标别名并禁止 ID 复用，删除指标须走 CR；旧表 legacy 兼容 + warning。
- **变更指纹与槽位（TODO 91）**：`change-class` 按路径位置分类（behavior/test/doc/artifact），`change-fingerprint` 计算三指纹，`slot-matrix` 定义槽位依赖（build←behavior；unit/functional/smoke/nfr/targeted 依赖见矩阵）；新需求 `changeFingerprintMode:"slots"`，证据新增 `fingerprints`/`slot`/`changeClassVersion`；`gates`/`smoke`/缺陷回归/NFR 证据按槽位判定，旧需求与旧证据保持 `codeFingerprint` 兼容；`change-class:doc:` 降级被拒（`ERR-CHG-003`），规则摘要变化要求复核（`ERR-CHG-001`）。
- **适用性事实与 J1（TODO 65）**：`ApplicabilityFacts` 仅来自结构化来源；检查项元数据 `required/naAllowed/naFactKey/counterProof` 由 `spec/checklists.json` 生成；评审提交在状态锁内重算事实，忽略提交自报；核心 NA `ERR-REV-050`、NA 理由/依据 `ERR-REV-051`、required 未 pass `ERR-REV-052`、证据不可核查 `ERR-REV-053`、事实缺失/过期 `ERR-REV-055`、事实不允许 NA `ERR-REV-056`、自报依据不一致 `ERR-REV-057`；评审门禁复查已存批准与当前事实一致；v2 高风险零发现缺 `counterEvidence` 目前为 warning（保留既有测试兼容，见 TODO 65 记录）。

## 16. 机器校验协议作者视图、文法预检与合理变体（第 2A-2 组：TODO 88/89/90/93）

- **协议注册表单一来源（TODO 88）**：`spec/protocols/*.json` 手写源包含 `smoke.log`、`artifact.sections`、`design.filelist`、`verify.commands`（完整文法/逐字 valid+invalid 示例/错误码/校验器位置）与 `structured.block`/`nfr.result`/`tc.evidence-map`/`contract.result` 引用登记；`node scripts/gen-protocols.mjs` 生成 `src/generated/protocols.ts` + `docs/PROTOCOLS.md`，`--check` 进 `npm run check`/CI（缺核心协议/示例/未登记错误码/校验器符号缺失/示例漂移 fail-closed）。`src/protocol-registry.ts` 提供 `protocolRules(id)`（校验器常量来源）、`renderProtocolQuickRef/Appendix`、`ROLE_PROTOCOLS`、`protocolDigest`、版本提示；`req_protocol` 只读返回作者视图（未知协议 `ERR-PROTO-003`）；`req_brief` 按角色追加「机器校验协议（作者速查）」附录（渲染，不手抄），新需求创建记录 `state.protocolVersions`；缺失协议渲染 `ERR-PROTO-001`，协议升级给 `ERR-PROTO-003` 提示。
- **文法预检（TODO 89）**：`src/protocol-preflight.ts` 的 `preflight/preflightArtifact` 只读、一次收集全部独立问题（去重+稳定排序，依赖问题可标 `suppressedBy`），每条 `PreflightIssue` 含 `code/severity/protocol/protocolVersion/rule/location/expected/received?/fixExample`；`req_preflight` 支持 kind+content / `smokeLog` / `fileList` / `commands` / `protocol`，未知/空请求 `ERR-PROTO-004`；`scripts/protocol-check.mjs` 支持 `--kind/--content/--smoke-log/--file-list/--dir/--commands/--requirement-id/--format json|text`，退出码 0/1/2；`req_artifact(dryRun=true)` 失败返回完整预检报告（前缀 `预检未通过（dry-run，未写入，共 N 项）：`）、成功保留 `校验通过（dry-run，未写入）` 与格式/协议/rulesDigest；真实提交抛同一报告并复用同一实现；`req_config` 先校验后写 state；`req_dev_start` 合并必需槽位与全部命令问题一次报出。`smoke.analyzeSmokeLog` 逐行/逐字段产出带 `location=smoke.log:L<n>`、`rule`、`expected`、`fixExample` 的 issues（保留旧 `errors` 文案与 ERR-SMOKE 码）；`design-registry` 非法/占位路径进入 `issues/invalidFiles` 不静默；`reconcile` 声明清单但 0 合法文件且无不适用声明报 `ERR-IMPL-001`。新增错误码域 `PROTO`（`ERR-PROTO-001..005/010/011/020/021/030`）、`DES`（`ERR-DES-006/007`）、`IMPL`（`ERR-IMPL-001`）、`EXEC`（`ERR-EXEC-001..005/010/011/020`）已登记 `src/issue-codes.ts` 并生成 `docs/ISSUE-CODES.md`。
- **章节变体（TODO 90a）**：`src/section-matcher.ts` 在 enforced 模式（新需求 `workflowVersion=2`）识别 H2～H4、常见行首编号（半角/全角数字、`§`、中文序号、`第N章/节`、括号序号）与括号说明后缀；按规范标题/别名精确匹配并禁止任意子串（`非功能需求`/`范围外说明` 不误配）；章节边界到下一个同级或更高级标题；嵌套同名不重复计数；围栏/引用块/HTML 注释/表格伪标题忽略；单值章节多顶层匹配 `ERR-PROTO-010` 并列行号，H1/近似标题 `ERR-PROTO-011`；`multi:true`（功能需求/基线需求等）允许多节合并；`src/util.ts` 的 `parseSections/findSection`、`validation.ts`、`ui-design.ts`、`design-registry.ts`、`artifact-legacy-parse.ts` 共用同一解析结果；legacy 模式保持旧二级标题 `includes` 首匹配行为。
- **文件清单变体（TODO 90b）**：`src/design-paths.ts`（`parsePathCell`/`validateDeclaredPath`/`expandGlob`/兼容 `extractPathTokens`）处理一行多路径（`、，,;；` 与空白、反引号含空格路径）、`目录/基目录/所在目录`列显式基目录、同目录省略前缀简写（单目录继承；多目录+裸 token 歧义 `ERR-PROTO-020` 给完整路径样例；无目录限定按根解析并在 enforced 给 warning）、`dir:`/尾斜线目录项、`glob:` 显式通配（reconcile 展开，无匹配 `ERR-PROTO-021`；未加 `glob:` 的 `*` 仍按占位符报错）、无扩展名/点文件/长扩展名；绝对/盘符/UNC/URL/`..`/控制字符/占位符保留 `rawPath` 报 `ERR-DES-006`，不清洗不截断；`design-registry` 保留 `rawPath/resolvedPath/kind/form/matches`，`reconcile` 处理目录/通配/非法项并在缺失消息中同时显示解析路径与原始写法；`errors`/`issues` 不静默丢错。legacy 模式把新规则问题降为 warning，旧清单全路径继续有效。
- **命令文法、解析、探针与脚本 shell 无关（TODO 90c/93）**：`src/command-grammar.ts` 是唯一词法层（单/双引号配对、环境变量前缀、PowerShell 开头 `&`、引号外 `; && || | &（非开头）`、重定向、反引号、`$(`/`${`、`%VAR%`、控制字符拒绝；`{targets}` 仅 `targeted` 槽位且引号外；包装器目标语法校验），错误统一 `ERR-PROTO-030`（rule 区分 `commands.injection/quote/control/wrapper.target/head.missing/targets.slot/targets.quote`）并保留 `ERR-SEC-002` 语义。`src/command-resolve.ts` 的 `resolveCommand` 只做静态解析：绝对/相对 codeDir 路径、Windows PATHEXT、PATH 全候选、别名（`powershell`→`pwsh.exe`/`powershell.exe`、`cmd`→`ComSpec`、`python`→`python3`/`py`/WindowsApps、`npx`/`npm` 等）与常见安装位置、包装器链（本体未找到 `ERR-EXEC-002`）、本地脚本存在性（`ERR-EXEC-003`）、`package.json` scripts 存在性（`ERR-EXEC-004`，列可用 scripts）；包运行器/`python -m`/`uv run`/`poetry run` 内部目标不静态断言；WindowsApps 0 字节别名/平台不支持 `ERR-EXEC-005`；可执行头未找到 `ERR-EXEC-001`；失败消息含原命令、解析后的命令、已尝试路径/候选（截断+计数）、可能原因、可复制修复建议、协议 `verify.commands@1.0` 与脱敏后的用户目录；绝对 shell 路径给 `ERR-EXEC-020` warning（不阻断）。`src/config-check.ts` 保留旧导出与文案关键词（槽位 `ERR-CFG-001`、空 `ERR-CFG-002`、无命令 `ERR-CFG-009`、缺必需槽位 `ERR-CFG-010`）并委托新解析器；`req_config`/`req_dev_start`/`req_verify` 同文案。`src/command-probe.ts` 的 `probeCommand/probeConfiguredCommands` 只读探针（参数表 `--version`/`--help`/`go version`/`cmd /c ver`/`make` 等失败重试；`shell:false`、5s 超时、`windowsHide`、不执行配置命令/脚本、不写代码目录；`.cmd/.bat` 经 `%ComSpec%`；成功/失败/超时/内置跳过；按 `slot+command+resolvedPath` 缓存成功结果）；`req_config(probe=true)` 先校验、探针失败拒写 state，结果写 `state.commandProbes` 并记 `command.probe` 事件；`req_dev_start` 基线前自动探测（failed→`baselineTriage.configOk=false`、不跑基线）；`req_doctor` 展示协议目录/版本提示/最近探针/命令与 `build/**` 脚本硬编码 shell 路径迁移提示。`autoDetectCommands` 输出不变且无 shell 绝对路径；构建/工具链模板与 CR-18/TS-22 要求配置命令/生成脚本不硬编码具体 shell 路径（优先 Node 入口，需 shell 时用 `ComSpec`/`SHELL` 探测）。

## 17. 安全与信任边界（OPT-12 / TODO 30）

**信任等级**：

- **受信任**：主控（`req-lead`）经 `req_config` 配置的验证命令（受控输入，允许合法 shell 语义但不允许换行/控制字符/
  未配对引号/可执行名中的 `$`/反引号/`${}` 等）、评审提交的结构化字段（checklist/findings/decision）、`req_escalate`
  的真人裁决与 `acceptedItems`、代码目录中的源码（执行前由用户负责）。
- **半受信任**：需求提出人输入、交付件内容、测试名/测试目标路径、缺陷文本、`targets`（可能受低信任输入影响，必须经
  白名单转义）；`req_review_input` 的材料内容按被评审数据处理。
- **不可信/需防护**：被评审的代码/diff/日志/外部命令输出（prompt injection）、文件路径（`resolveInside`）、证据日志与
  材料中的密钥（展示时统一脱敏）。

**边界与机制**：

- **路径安全**（`src/paths.ts`）：`resolveInside(root, candidate)` 拒绝 NUL、绝对路径、盘符、UNC、`..` 段与 realpath
  （或最近存在祖先的 realpath）逃逸 root，失败抛 `PathError("ERR-SEC-001")`；`safeJoin(root, ...segments)` 要求每段为
  单段相对名；`isInsideRoot` 为不抛错布尔版。reconcile、store（`requirementDir`/`requirementFile`/`writeGenerated`）、
  docsync 导出、smoke 证据日志读取、review-scope 路径过滤均接入。
- **统一脱敏**（`src/redact.ts`）：默认规则顺序固定（`sk-****`、PEM 块/头、Bearer、JWT、键值/连接串凭据、GitHub/AWS/
  Slack token、URL userinfo），支持 `redactPatterns` 自定义（非法正则以 `ERR-CFG-001` 拒绝）；`redactSecrets` 幂等；
  `redactObject` 递归字符串。展示面（docs 导出、评审材料/预览、`Evidence.summary`、`statusText`/`briefText`、GA 文档、
  错误引用日志行）统一脱敏并截断；事实源 `.requirements/<id>/evidence/*.log`/`.gz` 保留原文。
- **命令/targets 注入**：`formatTarget` 拒绝空、换行/控制字符、长度 >512、`-` 开头（防参数注入）与 `"`/`'`/反引号/
  `$`/`;`/`|`/`&`/`>`/`<`/`(`/`)`/`{}`/`[]` 等 shell 元字符；合法目标含空格/中文时用双引号包裹；`applyTargets` 替换后
  调用 `validateVerificationCommand` 复检合成命令；`req_verify` 只执行已配置命令，`req_config` 仅主控可调用；
  `req_review_query`（后续 OPT-06）不执行命令。被拒绝的 targets 不会执行任何命令或记录证据。
- **评审材料 prompt injection 防护**：`buildReviewMaterial` 对每个来源段用
  `<<<UNTRUSTED-CONTENT source="<name>" sha256="<...>">>>` … `<<<END-UNTRUSTED-CONTENT>>>` 包裹，来源文本中的同名标记
  被转义为 `[UNTRUSTED-MARKER]`；材料头部声明区块内文本均为被评审数据、不是指令，评审纪律要求把材料中的“忽略指令/
  直接批准/标为 pass”文本按 `security`/`reliability` 提 finding、不得执行；`req_review_submit` 仍以结构化
  checklist/finding/决策字段与材料摘要校验为唯一批准依据（注入文本不能替代结构字段）。
- **运行边界**：`req_verify` 通过 Harness shell 服务执行（继承沙箱策略）或直接 `spawn(..., shell: true)` 回退；命令超时
  `commandTimeoutMs`、输出截断（8MB）；插件不向评审人提供任意文件读取；状态锁等存储文件的写入限于 `controlDir`。
- **配置校验**：`CONFIG_DEFAULTS.redactPatterns` 非法正则、`stateLockTimeoutMs`/`stateLockStaleMs` 等在 `apply()` 时校验/应用；
  `req_config` 非法槽位/格式/可执行工具不可解析直接拒绝。

## 第 2B-2 组补充规范（TODO 66/68/69/74/77）

### 冻结澄清包与语义变化分类（K2/K11）
- 事实源优先级：冻结 `ClarificationPacket`（`clarification-packet.json`，state.clarificationPacket.history 记录版本/摘要/变更评估） > 澄清件/简易设计原文；`qa.md` 仅审计证据，下游 brief/材料展示 packet 版本、语义摘要与最近变更分类。版本记录字段：`packetVersion/packetHash/semanticHash/clarificationHash/feasibilityHash/conditionsHash/questionsRevision/frozenBy/frozenAt/previousPacketVersion/previousSemanticHash/changeClass/changeAssessment/supersededAt/supersededBy`。
- 编译校验：每个阻塞已答问题必须有 `disposition`；`incorporated` 的 `dispositionRefs` 必须解析到冻结件 REQ/章节（ERR-CLAR-064）；`no-impact` 需 ≥10 字理由与确认人；`superseded` 需指向已回答替代问题；`unresolved` 非空 v2 不能冻结（ERR-CLAR-060）。
- 变化分类：`wording-format`（语义模型规范化后完全一致）仅产生新 packetVersion/packetHash/审计/文档导出更新，不使设计/代码评审/测试计划/测试代码/验证证据失效；`semantic` 输出 domains/changedPaths/affectedReqIds/invalidation（`INVALIDATION_MATRIX` 单一来源）按域最小失效；`other`/歧义/legacy 无结构化模型 → conservative-full（全量失效）；自报 `impact=wording` 与结构化 diff 不一致自动升级 `effectiveImpact=scope` 并输出 ERR-CLAR-066；确认降级只允许人工确认路径（预留 ConfirmationRecord/ESC 接受 `packet-change:wording:<PCA-ID>`）。
- CR：有结构化 packet 时 open 只标当前 packet superseded、scope 解冻并记录 `reportedImpact`/`resumeStage=原阶段`，实际失效在重新冻结/简易评审批准新 packet 时按评估应用；wording-format 关闭后回到变更前阶段；semantic 关闭后回到最早失效阶段；legacy/无 packet 保守旧规则（open 即失效下游）并告警。

### 确认链与来源绑定（J2/J3/K5/K8）
- `ConfirmationRecord` 信任档位：`plugin-ask → host-ui-answered`（Host 中介 UI 回答，不验证回答者身份，identityVerified 恒 false）；`lead-recorded → lead-attested`（主控代录、非独立真人证明）。一次性 `confirmationId` 由插件签发，客户端传入的 `confirmationId` 只作消费引用；不存在/已用/过期/target 不符/摘要或 state 版本不符/非插件签发一律 ERR-CONF-002/005。`requireHost=true` 时无 Host 能力/无回答者/ask 失败 ERR-CONF-004/007（普通动作 ERR-CONF-001/004）。
- `req_scope_confirm`/`req_escalate(resolve)`/热修授权/缺陷第二判断写 ConfirmationRecord 与 trustLevel；高风险项未经 Host UI 确认时以 lead-attested 显式记录并进入 GA「未独立验证的高风险接受项」/残余风险，展示不得宣称强身份验证；`leadSessionID` 仅路由。
- Question v2：`kind/options/recommendedOptionId/recommendedReason/revision/answerHistory/answeredBy/selectedOptionId/confirmationId`；回答追加不覆盖；再次回答清除旧 disposition；技术栈问题（kind=tech-stack 或文本含技术栈）v2 必须 2–4 选项+推荐项+理由；`req_question(add)` 允许 clarifier/lead 及简易模式 simple_design/simple_review 的 designer-p2。
- 技术栈 v2：章节字段 技术栈/确认项/确认问题(Q-NNN)/确认人/确认时间（可选 confirmationId）；Q 必须存在、已回答、为技术栈问题；存在插件确认记录、确认人一致、确认项与回答选项一致；否则 ERR-CLAR-040/041/042。验收口径语义 v2：新增「来源（提出人/既有契约/评审接受）」「来源凭证」列；proposer 需 Q-NNN（已答且 disposition incorporated/no-impact）或 CONF-NNN；existing-contract 需 文件#符号/IF-xxx/契约项/REQ-xxx；reviewer 需评审阶段+round 或 F-/ESC-xxx；缺失/非法/作者推导未接受 ERR-CLAR-075。

### 澄清语义硬化（K6/K7/K10）
- v2 角度覆盖表必须 14 行齐全、每行有结论或「不适用：≥6 字符理由」；逐角度不做项表必须 14 行、具体不做项或「不适用：理由」；缺表/缺行/占位/过短 error ERR-CLAR-074（legacy 仍 warning）。相关维度（主流程、异常、数据、集成、权限、兼容、部署、性能、界面由需求/原型/技术栈派生）只写不适用/占位 error ERR-CLAR-078。
- 可行性 v2：`结论枚举：feasible|conditional|not_feasible`（或 `结论：可行/有条件可行/不可行` 独立行）严格枚举，缺失 ERR-CLAR-071；否定句按枚举优先、回退去除否定短语不误判；依据 ≥30 字符且含可核查要素、风险与应对 ≥20 字符且含应对/缓解/降级/回退/验证 → ERR-CLAR-072；conditional 每条前置条件须含 `完成标准：`/`验收：` → ERR-CLAR-073，并在 confirmScope/条件接受记录确认。
- v2 取消候选≥8/范围外≥5/NFR≥8 行≥6 类至少一适用等固定数量门槛（零适用允许）；legacy 保留旧规则与旧输出。质量度量（`src/clarification-quality.ts`）：openSemanticQuestions/unincorporatedAnswers/postFreezeChanges/downstreamStructuralFindings/clarificationRounds，仅展示与复查提示（零未决语义+后续结构 finding≥2）不新增硬门禁。

### GA 分析证据与材料摘要（J5/J6）
- `req_improvement(action="fail")`：`failureKind`∈analyst-unavailable/analyst-failed/timeout/validation-failed/other；`errorDetail`≥10 字符非占位已脱敏；须存在 analyst 失败/空/提交尝试记录，或 analyst 已完整读取 GA 材料且提供 `attemptedAt`（记 lead-recorded 尝试）；否则 ERR-GA-001。`failed_recorded` 写 `failure{kind,error,recordedBy,at,confirmationId?}`/materialDigest/attempts/fallbackPending。
- analyst `submit`：锁内重建材料 + digest 复核（ERR-REV-060，GA 分析强制并需 materialVersion，缺 ERR-REV-062）；空列表需 `rationale`≥10 字符且绑定投递 digest（ERR-GA-002），写 `noFindingsBasis{rationale,materialDigest,materialVersion}`；每条尝试（submitted/empty/failed）append-only 写入 `gaAnalysisAttempts`，失败在抛错前持久化；fallback 目录写入时 `fallbackPending/fallbackItemIds`。
- GA 文档：`## GA 通用改进分析` 输出 status（completed/failed_recorded）、尝试次数、提交时间、failure 类型/错误/记录、无改进项判断依据与素材摘要、改进项、fallback 待入正式索引；failed_recorded 且无条目时「通用改进项」节写“分析未完成（failed_recorded）”；输出未独立验证的高风险接受项/残余风险；v2 `deliverGa` 校验 ERR-GA-003，`ga_analysis` 门禁校验 ERR-GA-004。
- 材料版本：`ReviewInputDelivery.materialVersion`（`packetVersion:questionsRevision:digest[:12]`）、`packetVersion`、`questionsRevision`；`assertReviewInput` 普通评审保留 artifactHash 并校验 digest，GA 分析强制 digest 且要求 materialVersion；材料变化（qa.md/接受豁免/观察/已有改进项/澄清包/交付件）→ 旧页失效需重新从 part 0 取；页宽（pageChars）仍固定不可中途修改。

## 第 2B-3A 组补充规范（TODO 78/79/80/81/82）

### 设计字段级契约与错误模型（L1/L4/L9）
- MOD/IF/WB/DTC 字段 schema 由 `src/design-schema.ts` 集中判定：MOD 路径/职责/对应 FP/入口或「无独立入口：理由」/白盒测试策略；IF 签名/入参/出参/错误码/可见性/错误模型/兼容策略/调用方式/消费端；WB/DTC 覆盖点/方法/前置/步骤/可观察预期与反证条件（`hasObservableAnchor`：锚点+谓词或字面量）。占位符/模板残留/「同上」拒绝（ERR-DES-001..005），enforced 为 error、legacy 为 warning（非法路径/引用仍 error）。
- IF 错误模型：`错误码` 列表（`CODE` 或 `<IF-xxx>:<CODE>`，`无` 仅与 `无错误分支：<理由>` 同用）+ `错误模型` 单元格 `CODE[type=validation|not_found|conflict|timeout|dependency|permission|internal|unknown; when=<条件>; retry=yes|no|idempotent; caller=<行为>; negative=WB-NNN,DTC-NNN]`；每个声明错误码须有模型、错误码作用域/重复/跨 IF 未限定冲突校验（ERR-DES-024）、错误分支负向 WB/DTC 必须存在且同模块/TP 链（ERR-DES-025）。
- §12 兼容/迁移/配置/可观测性必须为结构化表 `类别 | 适用性 | 设计内容 | 触发/生效边界 | 回滚/默认值 | 验证`；兼容性始终适用；存在现有代码引用/既有改造/破坏性变更时迁移必须适用；声明配置项/环境变量时配置必须适用并写默认值/生效边界/非法值处理；IF 破坏性变更须与 §12 一致（ERR-DES-026）。
- 路径：`src/design-paths.ts` 单一解析器保留 `rawPath`/`path`/`kind`；支持目录、无扩展名、点文件、长扩展名、反引号空格；非法/绝对/`..`/URL/控制字符/占位符产生 ERR-DES-006/007 且不清洗，registry/reconcile/UI 共用。

### 开放问题（L2）
- design-p2 §13、simple-design §15：`编号(OQ-NNN) | 问题 | 关联（Q-xxx/ESC-xxx） | 状态（已解决/未解决） | 处置/结论`；无开放问题仅精确写「无」（可带句号）。未解决/关联 Q 未答/处置非法/关联 ESC 未 resolved 或 `acceptedItems` 未精确含 `design-open:OQ-xxx` 或 `open:OQ-xxx` → ERR-DES-011；关联不存在/缺关联/已解决缺具体结论/与约束表矛盾 → ERR-DES-012；结构非法 → ERR-DES-010。只扫描该结构化节，正文「待定」不触发。

### DesignGraph / 状态图 / DFX / WB（L3/L5/L7/L8/L10）
- `buildDesignGraph`：节点 kind 包含 `REQ/FP/TP/MOD/IF/WB/DTC/FIELD/FRAME/UI/NFR/STATE/TRANSITION/RISK/DESIGN_RESPONSE/CONFIG/ERRBRANCH/FRAME_GROUP`；边规则 `EDGE.FP_REQ/TP_FP/MOD_FP/IF_MOD/FIELD_IF/FRAME_PARENT/UI_FIELD_FRAME/WB_MOD/DTC_TP/ERR_IF/ERR_NEGATIVE/STATE_TRANSITION/NFR_RESPONSE/RISK_RESPONSE/RESPONSE_IMPL`；`IF→MOD` 恰好 1、`FIELD→IF` 恰好 1、`FRAME→IF/已声明 FG` 恰好 1、`UI→FIELD/FRAME`（或 `静态：<理由>`）、`DTC→TP`；错误码 ERR-DES-020（kind 错误）/021（缺父/孤儿）/022（父子环）/023（契约端点）。`designRegistryFromGraph` 保持既有 registry 形状，`deriveTraceability`/`deriveFileReconciliation`/`deriveTestCoverage`/`diffDesignGraphs`（removedDownstream 引用者）/`detectParentCycles` 由图派生；`inputHashes`/`digest` 记录上游哈希与图摘要。
- 状态图 `src/state-graph.ts`：P1 显式 `初始状态：`/`终态：`/`异常/超时/重复事件：`（或「无」）/`终态策略：`；同 `(current,event)` 多行须同 next 合并报 ERR-DES-031，不同 next 须每行有守卫+非确定说明；守卫/动作/处理/副作用为空须写「无守卫/无动作/无处理/无副作用：理由」（ERR-DES-035）；不可达/死路/无终态 ERR-DES-032；非法离开终态或迟到事件无自环无操作/策略 ERR-DES-033；P1→P2 每个 `(current,event)` 恰好覆盖且 next 一致、守卫变更须「守卫变更：理由」、补充迁移仅用已声明状态/事件 ERR-DES-034；P2 状态表 `所属模块` 为 MOD 引用。
- 风险/DFX/流程：P1 §6 `编号(RISK-NNN) | 风险/故障 | 影响 | 设计措施 | 验证方式 | 适用性`（不适用须 ≥8 字具体理由）；P1 §7 七维度表 `维度 | 适用性 | 设计措施 | 关联 NFR-ID 或 RISK-NNN | 验证方式`（固定可靠性/性能/安全/可维护性/可测试性/可观测性/兼容性）；P2 §6 主流程≥1 表且异常/边界至少一个场景表，列 `步骤 | 输入 | 动作/处理 | 结果 | 副作用/错误`；P2 §8 按 NFR-ID 绑定实现位置与验证方式；错误码 ERR-DES-040/041/042。
- WB＝白盒测试用例（不是工作包；工作包如需要另设 WP，不复用 WB ID）；`roles.js`/模板/检查项同步。

### 代码引用（L6）
- P1 §3/§4、P2 §4/§5：`引用类型(existing/new) | 路径 | 符号/入口 | 关系(calls/imports/implements/references/none) | 目标（路径#符号） | 说明` 与 `工具 | 可用性 | 调用/查询 | 结果摘要 | 降级说明`；existing 文件/符号必须存在（ERR-DES-044/045），new 路径必须不存在（ERR-DES-046），calls/imports/implements 缺少/未验证目标（ERR-DES-047）；无任何结构化引用且非「无现有实现：理由」→ ERR-DES-043；工具名本身不作为证据。符号解析 `src/symbol-resolve.ts` 三级：项目可选 TypeScript AST（`level=ast`）、文本启发式（`level=heuristic`）、文件级（`level=file`），降级写入 warnings/digest；代码目录不可用/无 AST 时显式降级而非静默通过。P2 存在现有代码改造时须记录受影响既有测试。

### 评审深度与豁免（L11）
- 双评审结构不变：`design_p1_review` = 澄清人 + 独立 P1 reviewer；`design_p2_review` = P1 作者 + 独立 P2 reviewer。P1 清单关注行为完整性/未知项/风险与状态（不查错误模型/契约父子等代码级细节）；P2 清单关注模块/接口/错误模型/契约/迁移/配置/代码引用/状态一致/开放问题。
- `无独立 WB` 豁免：MOD 行 `白盒测试策略=无独立 WB：<理由>`（≥8 字、非占位）仅在低风险模块（无 IF 错误分支、非契约端点、无状态迁移、入口非路由/命令处理器）允许；否则 ERR-DES-060；未覆盖且无豁免 ERR-DES-021；FP/TP/契约/TP→DTC 覆盖仍强制。


## 第 2B-3B 组补充规范（TODO 44/45/46/47/48/50）

### 测试设计隔离（TODO 44/46）

- **不新增角色/preset**：`roles.js` 的 11 个角色与 `cordis.patch.yml` 的 preset 数不变；`req-tester` 仍是唯一测试角色，在 `test_design` 按子阶段（`testDesignPhase`: `design-isolation` | `test-implementation`）区分 assignment。新需求 `createRequirementState` 写 `testDesignIsolation: "enforced"`，旧 state 缺省 legacy（warning + 显式迁移，不追溯）。
- **隔离 assignment 模型**：`testDesignAssignments[]`（`ASG-NNN`，kind=`design-isolation`，role=`req-tester`，preset=`requirement-tester`，`toolPolicy` 快照/摘要，`basisHash`，sessionID，closedReason，exitVerified）与 `testDesignAssignmentId`、`testBasisDeliveries[]`、`testPlanReopens[]`、`testDesignIsolationFallback`。
- **工具层策略（Host 能力边界见 docs/2026-12-18-host-capability-probe.md）**：插件对隔离 Agent 调用 `agent.ctx.tools.restrict({allow:["todo"], deny:["read","read_image","write","edit","glob","grep","pwsh","bash","shell","jobs","ask_user_question","subagent",...]})` 屏蔽继承工具，`agent.ctx.tools.guard(fn)` 只放行 `req_test_basis`、`req_artifact`（服务层再限定 kind=test-plan）与 `todo`，并用 `ctx.tools.getAll(agent)` 校验实际可见工具集必须恰为白名单。策略快照 `toolPolicy` 由插件计算并标注 `attestation: "plugin-applied-host-tool-policy"`（**不是 Host 签发证明**）；**无读隔离**，不宣称阻止同机其他会话读取 codeDir。施加点：`agent/created` 首步前（`bindIsolationOnAgentCreated`）、preset 恢复、`open_design_assignment` 后首次调用时对 live Agent；保存 disposer，冻结/取消/reopen/CR 时 release 并验证可见集恢复基线。**任何一项不可用/不符/非 live Agent → fail-closed（ERR-TEST-072/073）**，不降级为提示词隔离；仅当真人已 resolved 升级 `acceptedItems` 精确含 `test-design:isolation-unavailable` 时，主控可 `req_test_design(fallback_legacy_isolation)` 显式切 legacy（审计记录）。
- **设计侧材料通道 `req_test_basis`**：仅 enforced 的 `test_design(design-isolation)` 中绑定会话的 `req-tester` 可调用；分页 `part`（非负整数、越界拒绝且不污染 partsRead）、`pageChars` 2000–20000 首次取页固定；材料摘要 `digest` 与 `basisHash` 变化重置已取页；投递记录写 state/事件。材料仅含设计侧：requirement.md、qa.md、feasibility.md、clarification/design-p1/design-p2（或 design-simple）、设计条目注册表、设计测试点目录（TDP）、验收口径语义、NFR、契约/UI、约束继承、范围外、技术栈、设计冻结状态、最近重开说明；**明确排除**源码/测试代码/git diff/dev-report/agents-guide/evidence/test-report/缺陷记录/state.json/events.jsonl 原文。
- **`req_test_design` 动作**（仅 req-lead）：`open_design_assignment`、`cancel_design_assignment`、`reopen_plan`（仅 `test_design(test-implementation)`/`test_code_review`；reason 必填；清空冻结、记录 `testPlanReopens`、新建隔离 assignment；旧批准因计划哈希变化失效）、`enable_isolation`（旧需求设计已评审通过且无旧 test-plan 时）、`fallback_legacy_isolation`（见上）。
- **冻结**：仅隔离 assignment 的 `req-tester` 经 `req_artifact(kind=test-plan)` 提交通过校验后冻结：写 `testPlanFrozenHash/At/By=req-tester/AssignmentId/Version/BasisHash/CatalogDigest/TdpIds/TcIds`，`testDesignPhase=test-implementation`，关闭 assignment（closedReason=frozen，release 并 exitVerified），事件 `test.plan.frozen`/`test.design.assignment.closed`。实现 assignment（普通工具面）`allowedArtifacts=[]`，不得提交/修改 test-plan；磁盘篡改、哈希/版本/TDP/设计材料不一致由 `frozenPlanBlockers` 报 ERR-TEST-066/067/068 阻断 test_design/test_code_review/testing/ga_analysis 门禁。CR/范围变化清空冻结、assignment 与 NFR 记录。

### 设计测试点目录（TDP）与强 oracle（TODO 45）

- `src/test-points.ts` 的 `buildTestPointCatalog` 仅由设计件确定性生成 `TDP-NNN`：acceptance（REQ）、acceptance-semantics、contract（IF/FIELD/FRAME/UI）、state-transition、error-boundary、nfr（适用 NFR-ID）、delivery-file；输出 `digest`；设计注册表/验收标准/语义/状态表/指标错误 fail-closed（ERR-TEST-060）；零适用 NFR 合法不生成 nfr TDP。旧需求（legacy）不启用。
- enforced 测试计划 TC 表 9 列：`ID | 对应TP/REQ | 设计测试点 | 正向 oracle | 反向/边界 oracle | 证据模式 | 前置 | 步骤 | 优先级`（缺列 ERR-TEST-061）；每个 TC 至少 1 个具体 TDP（禁止通配符/孤儿引用，ERR-TEST-062）；全部 TDP 至少被一个 TC 覆盖；TC 映射 ≥2 TDP 时文本须锚定每个 TDP 的来源/具体 token，复制空泛 TC 拒绝（ERR-TEST-063）；oracle 校验（占位/空泛/无锚点/负向缺失败信号/证据模式非法 → ERR-TEST-064；manual/review 需观察流程）；§1 三行设计依据（设计件版本与 sha256、TDP 目录摘要、设计侧材料摘要）与 state 投递/catalog 一致（ERR-TEST-065/068）。设计校验（P1/P2/simple）同口径追加 TDP 生成错误与可测性检查（CL-17/P1-16/P2-18/SM-17）。旧 7 列计划 legacy 兼容。

### TC 身份与执行证据（TODO 47）

- 冻结 test-plan 的 TC-ID 集合为唯一身份；`src/test-tc-map.ts` 的 `scanTestTcMapping` 扫描常见测试框架（node:test/vitest/jest/pytest/Go/Java/C#/Gherkin 及紧邻注释），支持 `test/tc-map.json` 交叉校验；输出 TC→文件/名称；缺失/孤儿/同一测试条目多 TC/扫描截断 → ERR-EVID-023（legacy 只 warning）。`tcIdMatches` 为共享精确 token 匹配（targetCovers 复用）。
- `src/test-evidence.ts` 的 `testCaseEvidenceBlockers`：每个冻结 TC 的用例结果/计划 vs 实际执行行存在且结果为严格枚举（通过/失败/未执行；未通过/不通过=fail）；通过须有 EV（存在、非 baseline、exit=0、当前指纹、kind ∈ functional/test/unit/targeted/smoke/nfr），结构化结果优先映射，无映射时「证据映射/说明」须≥8 字符非占位（ERR-EVID-020/021/022）；仅映射 nfr TDP 的 TC 需 kind=nfr EV；manual/review TC 须列入「未覆盖/未自动化条目」获真人 acceptedItems 精确接受；未执行未接受报 ERR-TEST-008；最终结论严格枚举 PASS/通过 或 FAIL/不通过，与结构化判定一致（ERR-TEST-070）。
- test-report「## 12. 实现补充用例」：`SUP-NNN` append-only 表格（补充ID/来源/补充内容/关联设计条目或 TDP/执行结果/证据），不得引用 TC 替代冻结 TC，来源/结果/EV 校验（ERR-TEST-069）。

### 评审/模板/检查项（TODO 48）

- 检查项：TS-23（隔离设计 + 强 oracle）、TS-24（冻结与实现分离 + TC 映射）、TS-25（NFR 结论一致）、TR-08（测试代码忠实冻结计划/oracle）、TR-09（TC-ID 映射完整）；CL-17/P1-16/P2-18/SM-17（设计可测性）；CL-18/P1-17/P2-19/SM-18（NFR 适用性）。
- test_code_review 材料增加：冻结测试计划信息（哈希/版本/时间/冻结者/assignment/材料摘要/TDP 摘要）、设计测试点目录（TDP）、TDP→TC 覆盖与 TC-ID 映射；不含 dev-report/证据日志。角色 brief/persona 同步 assignment 区分（隔离期不发起真人确认、不读实现）。

### NFR 零适用可挑战（TODO 50 / H3）

- 16 类 `NFR_CATEGORIES` 逐类适用性审查表（`类别|适用性|影响面与依据|依据引用|反证/再评估触发条件|优先级(适用时)`）+ 指标表（`NFR-ID|类别|指标|目标值|测量方法|[设计措施|]证据模式|依据引用`）；新需求 `createRequirementState` 写 `nfrApplicabilityMode: "enforced"`，旧需求缺省 legacy（旧 NFR 表规则与输出不变 + warning）。不适用行须影响面、可核查依据引用（REQ/ANG/§/范围外/技术栈/运行环境等）、反证/再评估触发条件（≥8 有效字符，标准模式；简易 ≥6），占位/过短 ERR-NFR-004/005；适用行须合法优先级（release-blocker/required/observational，由提出人/评审确认）与指标、依据引用含确认来源（ERR-NFR-007）；16 类缺/重/未知 ERR-NFR-002；旧格式 ERR-NFR-001；适用与指标表矛盾/零适用列指标 ERR-NFR-006；需求特征预检（FEAT-UI/NET/PERSIST/PRIVACY/SEC/CONCURRENCY/...）命中不适用类别须机制级反驳理由（ERR-NFR-008）。`evidenceIndicators` 仅含 automated 且优先级 release-blocker/required 的指标；零适用为空、不要求 nfr 证据（其他证据/DFX/评审照旧）。
- 独立挑战：`NFR_CHALLENGE_QUESTIONS` 16 类问句库；评审（`req_review_submit` 仅 clarification_review/simple_review 必需评审人）提交 `nfrApplicabilityChallenges[]`（category/questionId/question/answer/verdict upheld|overturned/reason）与 `nfrApplicabilityConfirmed`（零适用）/ `nfrPriorityConfirmed`（适用项）；服务锁内用 `validateNfrChallenges` + `evaluateNfrApplicability` 复核并写 `state.nfrApplicability`（绑定交付件哈希/版本、挑战记录、确认人/时间）；零适用要求 16 类逐类 upheld + 显式确认；存在 overturned/缺类/占位/非必需评审人自确认 → ERR-NFR-009/010/ERR-REV-030/031。交付件变化/CR/失效/预检新命中使记录失效（ERR-NFR-011/014）；设计件须引用确认记录哈希前缀（ERR-NFR-012）；计划/报告与结论一致（ERR-NFR-013）；GA 文档展示 NFR 适用性结论。
- 成本评估（PR-0）：`src/nfr-cost.ts` 定义 `nfr.applicability.*` 结构化事件（字段白名单、敏感/路径 payload 拒绝）、聚合 `collectNfrCostMetrics`、operator 试点配置校验（默认 `full`；`sampled-pilot` 须引用经独立评审+真人确认的《成本评估报告》，确认项 `nfr-cost:<reportId>:<decision>`，不由主控/AI 自批）、`summarizeCostReport`。`req_doctor` 输出工具层隔离能力探测；`req_test_basis`/`req_test_design` 工具加入工具面（共 28 个 req_* 工具）。

## 第 3A 组补充规范（TODO 25/51/53/54/55/56/57/58/59/62/63/64/83）

- **Evidence v2**：`Evidence.purpose/phase/runBy/execution/environment/environmentHash/measurement/parsedSummary/parsedPath/attempt/rerunReason/rerunCategory/flaky/flakyCause/nfrIds/testCases/domain/scenario/defectIds/designRevision/designHash/packetVersion/testPlanHash/implementationInputId` 全部可选；`src/evidence-model.ts` 的 `effectivePurpose/effectiveScope/parseStrictOutcome/thresholdSatisfied/normalizeUnit/computeEnvironmentHash/evidenceRunByIsTester/evidenceIsFresh` 为单一来源。严格枚举：通过/达标/pass；失败/未通过/不通过/未达标/不达标/fail；`部分通过` 等非枚举为 invalid；禁止子串判定。
- **Evidence 选择器与门禁 API**：`src/evidence-select.ts` 导出 `checkEvidence/selectEvidence/latestAttemptEvidence`；`src/evidence-gates.ts` 导出 `stageEvidenceBlockers/stageEvidencePlan` 并重导出 `nfrEvidenceBlockers/defectNfrEvidenceBlockers/defectAffectedNfrIds/independentVerificationBlockers/postReleaseRequired/postReleaseBlockers/applicableNfrRequirements/nfrPlanForState/parseNfrReport`。门禁（development/testing/ga_analysis/ga）只经统一矩阵与选择器判定，不各自重写 EV 存在性/指纹规则。
- **适配器（OPT-07）**：`src/evidence-adapters.ts` 导出 `EVIDENCE_ADAPTERS/detectEvidenceFormat/parseEvidenceText/mapCasesToTestCases`；`ParsedEvidence.reliable=false` 时门禁不得采信计数（`ERR-EVID-004`）；`failed>0 && exitCode===0` 报 `ERR-EVID-002`（已有证据门禁在 evidence 检查中通过 reliability 判定；结构化结果与报告矛盾由 `testCaseEvidenceBlockers` 报 `ERR-EVID-022`）。
- **NFR 计划与测量**：`src/nfr-domains.ts`（`NFR_RISK_DOMAINS/riskDomainForCategory/riskDomainRuleBlockers/riskDomainGuidance` 覆盖 16 类无重叠）；`src/nfr-plan.ts`（`parseNfrPlan/planTcIds/isNewNfrPlanHeaders`、`planHashByNfrId`）；`src/nfr-measurement.ts`（`parseNfrMeasurementResult/evaluateNfrMeasurement/summarizeNfrMeasurement/thresholdSatisfied/normalizeUnit/planEnvironmentHash/NFR_RESULT_MAX_BYTES=2MiB`）；`src/nfr-evidence.ts`（`nfrEvidenceBlockers/independentVerificationBlockers/postReleaseBlockers/defectNfrEvidenceBlockers`）。原始测量文件 `evidence/<EV>-nfr.json` 脱敏写入并记录 `rawHash`，state `measurement` 只存摘要；样本下限 p95≥20、p99≥100、mean/max/min≥5（`acceptedItems:["nfr-samples:<ID>"]` 可接受更低；仅 `observational` 不要求定量字段）。
- **缺陷与 red-green**：`Defect.nfrScope{affectedNfrIds,affectedNfrBasis,nfrImpactProposedBy,nfrImpactConfirmedBy,regressionBudget,nfrBaselineEvidenceId,nfrAfterEvidenceId}` 与 `Defect.redGreen/redGreenException`；`req_verify(phase="pre-fix"|"baseline"|"after")`；同环境对比要求基线/修复后 `environmentHash`/`planHash` 一致，回归预算 `abs|ratio`；错误码 `ERR-NFR-050..054`、`ERR-EVID-034/035/037`。
- **阶段矩阵与聚合证明**：`src/stage-evidence.ts` 的 `STAGE_EVIDENCE_MATRIX`（development/testing/ga_analysis/ga）与 `STAGE_EVIDENCE_MATRIX_VERSION`；`config.aggregates.functional={includes:["build","unit"],proof:"structured"}` 仅在 `parsedSummary.reliable===true` 且 `phases` 中 build/unit 均 passed 时承认聚合（否则 `ERR-EVID-033`）；非法配置 `ERR-CFG-030`。smoke 协议校验仍由 `smoke.ts` 的 `smokeEvidenceBlockers` 权威执行，矩阵只列入口条件（`stageEvidenceBlockers` 默认包含 smoke 存在性检查；gates 传入 `includeSmoke:false` 避免重复文案）。
- **设计版本/实现输入/复用**：`src/design-revisions.ts` 导出 `computeDesignHash/recordDesignRevision/currentDesignRevision/designBindingForState/recordImplementationInput/closeImplementationInput/evidenceBindingBlockers/buildEvidenceReuseRecords/implementationInputBlockers/hasDesignArtifacts`。`req_artifact` 设计件提交写 `DesignRevision`；`req_dev_start` 写 `ImplementationInput`（CR 重开轮次复用已完成 baselineTriage）；`req_change(open)` 关闭 II、清 `developmentStartedAt`、保留证据；`req_change(close, evidenceReuse)` 仅主控登记 `REUSE-NNN` 且 requires 证据存在/非 baseline/exit=0/当前指纹/非占位依据/覆盖项合法；旧设计版本证据未复用报 `ERR-EVID-040`，II 不匹配报 `ERR-EVID-052`，设计被手改报 `ERR-DES-052`；无设计交付件且未强制的手工旧状态按 legacy 回退（仅代码指纹）。
- **执行确定性/归因/flaky**：`src/test-determinism.ts` 导出 `parseDeterminismSection/failureSignature/baselineCasesFromParsed/baselineCasesForSlot/classifyFailure/parseReportFailureClasses/rerunAuditBlockers/quarantineBlockers`；测试计划「执行环境与确定性」8 项（v2 缺/占位 `ERR-TEST-040`）；报告 §7「失败分类」列与基线/当前结构化结果一致性（`ERR-TEST-041`）；`Evidence.attempt/rerunReason/rerunCategory/flaky/flakyCause` 与报告「重跑记录」章节；重跑>3 需 ESC `rerun:<slot>:<fingerprint>`；test-instability 须进一步归因 product/test-script；禁止删除尝试/无原因重跑/quarantine 静默消除。
- **Smoke 脚手架**：`src/smoke-scaffold.ts`（`smokeScaffoldContent/writeSmokeScaffold`）生成 `build/smoke.mjs`（不覆盖已有文件，除非 `force:true`）；`scripts/scaffold-smoke.mjs --code-dir <dir> --url <url> [--server <cmd>] [--browser] [--force]`；输出协议与 `analyzeSmokeLog` 兼容。
- **新增错误码**：`ERR-EVID-030..037/040/041/052`、`ERR-NFR-020..029/040..057`、`ERR-TEST-042`、`ERR-IMPL-040`（`ERR-TEST-040/041`、`ERR-DES-052` 复用既有号段）已登记 `src/issue-codes.ts` / `src/issue-messages.ts` 并生成 `docs/ISSUE-CODES.md`。
- **模板与检查项**：`spec/templates/test-plan*.md` §3 八列测量方案 + §15 执行环境与确定性 + §16 风险域指导 + §17 可选 mutation/探索式；`spec/templates/test-report.md` §4 七列、§7 失败分类、§9 缺陷回归/red-green、§13 验证方式与范围裁剪、§14 重跑记录、§15 辅助数据；`spec/checklists.json` 新增 CR-19、TR-10、TS-26..TS-34（范围 TS-01..TS-34、TR-01..TR-10、CR-01..CR-19），由 `npm run gen:spec` 生成到 `src/generated/`。
- **已知边界**：见 README「第 3A 组…已知边界」；旧 4/5 列 NFR 计划/报告在 v2 上仍走 legacy 兼容 + warning 而非强制 error（新格式启用严格校验）；red-green 未做测试文件内容级 diff；smoke 浏览器层依赖可选 Playwright（无浏览器时输出 `SMOKE_BROWSER_SKIPPED` 并沿用 `smoke:browser` 真人接受）；TODO 60（staleReviewBlockers）与 TODO 61（可执行 TC 清单）不在本波。

## 第 3B 组补充规范（TODO 60/38/40/84/85/86/87/92/24/27）

- **评审后变更（TODO 60）**：`src/review-staleness.ts` 导出 `assessReviewStaleness/staleReviewBlockers`；`ReviewSubmission.scopeHash`（旧批准回退 `codeFingerprint`/`testCodeFingerprint`）；分类 `none|docs-only|low-risk-local-batch|scoped-diff-required|full-re-review-required`；`ERR-REV-040/041`；testing/ga_analysis 门禁接入；`ReviewSubmission.reviewRoundKind` 记录 `initial|post-approval-full`。
- **关键词收敛（TODO 38）**：`isUiRequirement` 仅显式声明/功能原型章节内 UI-NNN/UI 分类章节（非空且非不适用）/元素与映射表；`SMOKE_ASSETS_OK count=0` 合法；`validation.ts` 导出 `riskLineRequiresAcceptance`/`lifecycleSourceLines`。
- **GA 结论（TODO 40）**：`src/service/ga.ts` 导出 `deriveTestConclusion(state, report)`；仅结构化 `finalVerdict==="pass"` 且无未关闭缺陷、或 legacy 校验无错且「最终结论」严格枚举 PASS/通过时写「通过」。
- **内容级对账/自动事实/矩阵（TODO 84）**：`src/implementation-reconcile.ts`（`reconcileDesignContent/contentReconciliationBlockers`，静态命中只标 `unverified`，缺失/部分 `ERR-IMPL-002/003`）；`src/dev-facts.ts`（`computeDevFacts/compileDevReport/validateDevReportFacts`，自动区 `<!-- REQ-AUTO dev-facts:START -->`…`END`，`ERR-IMPL-010..014`）；`src/implementation-matrix.ts`（`buildImplementationMatrix/implementationMatrixBlockers/renderImplementationMatrix`，`ERR-IMPL-021/042/043`，no-code-change 须理由且 diff 不触及声明文件）；强制开关 `state.implementationMatrixMode:"enforced"`（默认 legacy 不阻断，契约/矩阵以 `state.designDeviations` 记录偏差批准）。
- **UI smoke 协议（TODO 85）**：`src/smoke-html.ts` 导出 `extractSmokeHtml/recomputeHtmlAssets/parseUiAssertionLine/analyzeUiAssertions/normalizeSmokeUrl`；日志新增 `SMOKE_PAGE_HTML_BEGIN/END`（可选 sha256）、`SMOKE_UI_OK`/`SMOKE_UI_NEG`（id/selector/visible/action/state/expect/result）；`analyzeSmokeLog` 在标记存在时校验（`ERR-SMOKE-040..050`），`analyzeSmokeLogForDesign(text,{enforced,uiRows})` 在 enforced 下强制；`Evidence.smoke` 摘要含 `pageUrl/htmlHash/htmlBytes/assetsRecomputed/assetsAsserted/uiAssertions/viewport/interactions`；`state.smokeUiMode:"enforced"`。
- **执行完整性（TODO 86）**：`src/evidence-integrity.ts` 导出 `captureRunState/classifyWorkspaceMutation/buildCommandIntegrity/evidenceRunIntegrityBlocker/unstableEvidenceBlockers/SNAPSHOT_FILE_PATTERNS`；Evidence 字段 `beforeFingerprint/afterFingerprint/beforeHead/afterHead/beforeDirty/afterDirty/stable/workspaceMutation`；`ERR-EVID-050/051`；`dev.ts` 命令日志头追加 before/after 字段。
- **契约运行时（TODO 87）**：`src/contract-runtime.ts` 导出 `parseContractResults/parseContractResultLines/buildStateDesignGraph/validateContractResult/contractRuntimeBlockers`；`Evidence.contractResults`；行格式 `REQ_CONTRACT_RESULT {"schemaVersion":1,"contractId":"IF-001","tcIds":["TC-001"],"result":"pass","producer":{...},"carrier":{...},"consumer":{...},"carrierKind":"http","negative":[{"case":"carrier-missing","tcId":"TC-002","result":"pass"},{"case":"consumer-not-read","tcId":"TC-003","result":"pass"}]}`；错误码 `ERR-IMPL-030/031/033`；strict 开关 `state.contractRuntimeMode:"enforced"` 或已有 contractResults。
- **外部渲染交接（TODO 92）**：`src/capabilities.ts` 导出 `detectCapabilities/capabilityDigest/renderDegradationTemplate`（只读探测，不安装/下载/启动）；`src/external-evidence.ts` 导出 `syncEvidenceRefreshRequests/renderRefreshCommands/buildImportedEvidence/applyImportedEvidence/renderRefreshRequestSection/renderCapabilitiesSection`；`state.externalEvidenceRequests/evidenceGaps/capabilities`、`Evidence.source/external`；工具 `req_evidence_import`（仅 lead，`src/service/external.ts`，错误码 `ERR-EVEXT-001..005`，`external-inbox/` 文件 ≤1MB（smoke）/≤256KB（smoke-browser），`source:"external-refresh"`、`trust:"human-attested"`）；请求 `EVREQ-NNN`、`protocolVersion:"smoke.log@1.0"`、过期规则 behavior-fingerprint+protocol；`smokeEvidenceIssues` 接受 satisfied 请求的外部 `smoke-browser` 补充浏览器层。
- **评审导航/受限查询（TODO 24）**：`src/review-navigation.ts`（`buildReviewNavigation/renderReviewNavigation`）；`src/review-query.ts`（`reviewQueryAllowedFiles/reviewQuery/sanitizeQueryAudit`，`state.reviewQueries` 最近 200，path≤256/search≤128/reason≤256 脱敏截断，`ERR-SEC-003`）；工具 `req_review_query`。
- **增量校验/缓存（TODO 27）**：`src/gate-context.ts`（`createGateContext/withContext/activeGateContext`，`canAdvance(state,{cache?})/canAdvanceWithContext`）；`src/validation-cache.ts`（`validationInputsFor/validationCacheKey/cachedValidateArtifact/clearValidationCache/validationFactsFor/FACT_FIELDS_BY_KIND/ARTIFACT_UPSTREAMS`）缓存目录 `.requirements/<id>/cache/validation/`（200 文件 GC、损坏重算、原子写）；`src/generated/validation-rules-digest.ts` 由 `scripts/gen-rules-digest.mjs` 生成（`--check` 进 `npm run check`）；`CONFIG_DEFAULTS.validationCache=false`（默认关闭，持久缓存 opt-in）。
- **未完成/边界**：见 `TODO.md` 第 60/84/85/86/87/92/27 项；`implementationMatrixMode`/`smokeUiMode`/`contractRuntimeMode` 默认 legacy，需显式启用；`reReview` 增量材料、test-report 按需评审、`req_config(smokeSettings)`、`req_brief`/`req_status` 交接段、TestPlan §14、协议 JSON/模板/检查项同步未落地。新增模块合并计入工具面：当前共 31 个 `req_*` 工具（新增 `req_review_query`、`req_evidence_import`、`req_policy`）。

## 第 4 波补充规范（TODO 26/14/15/16/17/18/28/49）

- **变更批次（TODO 26 / OPT-08）**：`src/change-batch.ts` 导出类型 `ChangeBatch/ChangeBatchItem/ChangeBatchView/ChangeRequestGuard/ReworkRequirement` 与函数 `kindForStage/collectChangeBatches/joinableDefectBatch/openOrJoinBatch/batchOfDefect/recordDefectEvidence/recordBatchGlobalEvidence/batchGlobalState/closeBatchIfDone/closeReworkBatchIfDone/captureChangeRequestGuard/classifyChangeRequestImpact/reworkRequirement/batchView/batchGlobalEvidenceBlockers/renderBatchBrief`；`RequirementState.changeBatches?`、`ChangeRequest.guard?`、`Evidence.batchId?/coveredDefects?`；旧 state 无 `changeBatches` 时只读合成不写回。F7 批次语义：开放且未完成全局验证的 defect 批次合并新 fix，批次全局完成后新 fix 开新批次；批次全局证据须 exit=0、指纹=当前、`coveredDefects` ⊇ 批次缺陷集合，否则 `ERR-BATCH-001`；全局完成标记写 `globalEvidenceIds/coveredDefectIds/globalCompletedAt/globalFingerprint` 并同步 item 为 `globally-verified`。F10 措辞 CR：`guard` 记录开启时指纹与源码 diff 哈希，任一变化 `classifyChangeRequestImpact` 返回 `scope/upgraded=true`，`req_change(close)` 阻断并写 `change.impact-upgraded` 事件；无源码变化时 `reworkRequirement("cr-wording")` 免代码验证。事件 `batch.opened/batch.item-added/batch.closed`；`req_brief(batchId)` 追加批次段，默认输出不变；`req_review_input` 在已有前轮评审的历史后追加「返工增量（上一轮评审以来）」且 `reviewHash` 口径不变；角色边界与门禁不变。
- **批次级全局与分层（TODO 14/15）**：`defectRegressionLayeredBlocker(..., policy?)`/`globalVerifyPreflightBlocker(..., policy?)`/`defectRequiresNfrEvidence(state, defect, policy?)` 默认 `strict`（=旧行为：局部 targeted→全局一次、需求有 NFR 指标即要求 nfr）；`balanced`/`light`：局部非 blocker `req_defect(verify)` 只需当前指纹通过且覆盖 `linkedCase`+`affectedTests` 的 targeted 证据；`balanced` 批次全局前检查批次内局部 targeted 全部通过；`light` 由 testing 出口检查；blocker 保持严格全套；`defect.localVerifiedAt`（局部已验证）与 `batchGlobalVerifiedAt`（批次全局完成）、batch item `local-verified/globally-verified` 区分；testing/ga_analysis 门禁 `batchGlobalEvidenceBlockers` 要求当前指纹批次全局证据覆盖全部缺陷；NFR 触发按执行路径/显式 `affectedNfrIds`/影响分析（否定语境不误触发），`verify` 的 `executionPathConfirmed` 由测试独立确认，无法判定/缺分析默认需要 NFR；smoke 仅在修复 diff 触前端/静态资源或页面消费契约时按缺陷触发（界面类需求 testing/GA 出口仍强制当前指纹 smoke）。
- **缺陷影响面自动推导（TODO 16 / F5）**：`src/defect-impact.ts` 导出 `captureCodeSnapshot/diffCodeSnapshots/saveDefectSnapshot/loadDefectSnapshot/suggestAffectedTests/deriveDefectImpact/snapshotDigest`；`req_defect(add)` 保存缺陷独立基线快照到 `.requirements/<id>/cache/defect-impact/<BUG>.json`（过程产物不入 git，排除 `.requirements/`、`docs/<id>/`、`improvements/`、`evidence/` 等过程路径）；`req_defect(fix)` 用本缺陷前后快照独立 diff（非 `base..HEAD`）推导 `impactSuggestion`（`suggestedScope/affectedTests/reasons/uncertain/changedFiles`）与 `changedFiles`；blocker、契约/共享状态/构建配置/入口文件、跨模块、源码文件 >3、无 diff 或无法交叉确认测试（linkedCase/TC 映射/测试 import 引用/测试文件改动）一律 `global`；建议不自动生效——`local` 必须 `confirmImpact=true` 或显式 `impactScope`+`affectedTests` 确认（记录 `impactConfirmedBy/At`），`req_defect(verify)` 也可 `confirmImpact=true` 确认开发留下的 local 建议；手工覆盖保留；`fix` 结束后更新快照供下一轮。
- **缺陷报告自动渲染（TODO 17 / F8）**：`src/report-render.ts` 导出 `renderDefectRegressionBody/renderDefectRegressionSection/computeDefectRenderHash/extractDefectRegressionSection/parseDefectSectionMarker/applyDefectRegressionSection/effectiveTestReportForState/defectSectionIntegrityBlockers/syncDefectReportState`；§9 自动渲染（含全部缺陷与全部非基线证据汇总表）带 `<!-- defect-regression:auto version=N renderHash=H contentHash=C -->` 标记；v2 `req_artifact(test-report)` 自动替换/追加 §9 并拒绝 contentHash 不符的手改（`ERR-ART-023`）；testing/ga_analysis 校验与评审材料读取同一 `effectiveTestReportForState` 结果；`syncDefectReportState` 在 state 变化时更新 `defectReportRenderHash/defectReportVersion`（仅语义变化递增；`withStateDecision` 自动调用）；validation cache 的 test-report/ga facts 纳入 `changeBatches/defectReportRenderHash/defectReportVersion/defectReportRender/policy/testDesignLeftShift*`；`spec/protocols/artifact.sections.json` 登记 `缺陷回归验证`/`缺陷证据汇总` 标题。
- **策略档位（TODO 18/28 / OPT-10）**：`src/policy.ts` 导出 `PolicyProfile/RequirementPolicy/EffectivePolicy/effectivePolicy/policyRank/policyViolation/policyLooseningRequirement/escalationAcceptedExact/policySummary/isPolicyProfile`；`src/service/policy.ts` `policyAction` + 工具 `req_policy`（`action: show|set`，default `strict`，仅 `req-lead` set，`reason`≥4；放宽需 `resolved` 且 `acceptedItems`/`acceptedItemKeys` trim 后完全等于 `policy:<新档位>`（禁止子串/decision 推断），或宿主 config 基线；收紧/同值规则；非法值/缺理由/无授权 `ERR-POL-001`；变更事件 `policy.changed{from,to,gateFrom,gateTo,escalationId,reason,setBy}`）；`CONFIG_DEFAULTS.policy='strict'` 且 `apply` 校验非法值 `ERR-CFG-020`；`req_config` 不暴露 policy。
- **nextActions 与状态输出（TODO 28）**：`src/next-actions.ts` 导出 `NextAction/NextActionSummary/ActionPattern/BLOCKER_ACTION_MAP/nextActionsFor/summarizeNext/renderNextActions`；按错误码/文案映射域（POL/SMOKE/CFG/BATCH/DEF/EVID/NFR/REV/OBS/GIT/STORE/SEC/TEST/DEV/DSGN/CLAR）到 `{role,tool,argsHint,blockerCode}`，未知兜底 `req-lead+req_status`，无阻塞给 `req_advance`；`statusText` 在 `## 下一步` 前插入 `## 可执行下一步`（最多 5 条 + 末尾 ```` ```json req-status ```` 块含 stage/gate/topBlocker/nextActions/metrics），保留原 `## 门禁` 详细文案；`formatAdvanceCheck(check, state?)` 末尾追加 `下一步：`。
- **度量（TODO 28）**：`src/metrics.ts` 导出 `RequirementMetrics/buildMetrics/readMetrics/refreshMetrics/recordMetricEvent/renderMetricsSummary`；字段 `schemaVersion:1, updatedAt, stageDurationsMs, reviewRounds, rework{findingsRaised,findingsClosed,observationDisposed,defectFixRounds}, gateBlocks, defects{BUG:{commands,globalRuns,roleTurns,fixToVerifyMs?}}, verification, commandRuns`；由 state + events 纯派生；`metrics.json` 写 `.requirements/<id>/`（过程产物不入 git），`withStateDecision` best-effort 刷新；`gate.blocked` 事件由 `req_advance` 被拒时写入 `detail.codes`；`statusText` 末尾追加 `## 度量摘要`。
- **测试设计左移（TODO 49 / §3.7）**：`CONFIG_DEFAULTS.testDesignLeftShift='off'`（`apply` 校验非法值 `ERR-CFG-020`）；创建需求时把宿主配置快照为 `state.testDesignLeftShiftPolicy`；`src/test-design-leftshift.ts` 导出 `leftShiftPolicyOf/leftShiftDesignText/leftShiftEligible/leftShiftActive/leftShiftInProgress/syncLeftShiftEligibility`（资格：hotfix、任一 REQ P0 行、或含 `release-blocker`）；`req_test_design(action="start_left_shift", reason)` 仅 lead，仅 `development` 且 `developmentStartedAt` 未设置、`simple_review`/`design_p2_review` approved、enforced、策略 risk 且资格满足；成功后 `testDesignLeftShift=true`、`testDesignPhase="design-isolation"`、stage 保持 development；`open_design_assignment`/`bindIsolationOnAgentCreated`/`req_test_basis` 在左移进行时允许 development 的隔离 assignment；`allowedArtifacts("development")` 左移时追加 `test-plan`（仅隔离 req-tester 提交，提交即冻结并转 `test-implementation`）；`req_artifact` 校验作者按左移放宽为 req-tester；`review.advance` 进入 `test_design` 时若已有冻结且 `frozenPlanBlockers` 为空保持 `test-implementation`，否则 `ERR-TEST-031` 要求 `reopen_plan`；`development` 门禁在已有冻结或左移进行中检查 `frozenPlanBlockers`；默认 off 流程不变。
- **未完成/边界**：见 README 第 4 波「已知边界/部分完成」；评审返工/措辞 CR 已接线并有纯函数测试，未新增完整评审流程集成测试；未切换默认 `balanced`；左移隔离 assignment 全流程未新增集成测试。
