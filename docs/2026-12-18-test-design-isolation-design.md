# 测试设计隔离与设计驱动补强设计（TEST-DESIGN-ISOLATION）

- 文档状态：设计完成，待实施（2026-12-18；同日按最新评审修订）
- 修订记录：
  - **2026-12-18 按最新评审修订**——将「新增隔离角色/preset（新能力面 + 按阶段切换交付件作者的方案）」改为「复用现有 `req-tester` 的隔离 assignment（`design-isolation` assignment）」。**不新增角色、不新增 preset、不改 preset 数量与能力面**；隔离由插件侧在 Host 工具层施加强制策略并 fail-closed；随后同一 `req-tester` 以普通 `test-implementation` assignment 完成测试实现与执行。其余已接受内容（设计测试点目录 TDP、强 oracle、测试计划冻结、TC 身份贯穿、评审/模板/检查项、legacy 兼容）保留。
  - **2026-12-18 依据 `docs/2026-12-18-host-capability-probe.md` 更新**（Host 能力实测：无原生 assignment API / 无 `verifyAssignment` / 无 Host 签发的 `policyDigest`、无读隔离/只读 workspace、sandbox 只限制写；有 per-Agent `agent.ctx.tools.restrict({allow,deny})`（继承工具屏蔽：schema 隐藏 + 执行层拒绝）、`agent.ctx.tools.guard(fn)`（插件工具执行前单调拒绝）与 `ctx.tools.getAll(agent)`（实际可见工具集），`agent/created`/preset 恢复/`open_design_assignment` 可对 tester 施加，新建 Agent 可在 setup 首步前设置；子代理不继承父限制；preset 静态不可按 assignment 参数化）。本修订：① 删除机制 A 的 `HostAssignmentAdapter`/`host.verify`/Host `policyDigest`/`policySnapshot` 等不存在的 Host API 描述，改为**插件侧 assignment 强制策略**（`restrict` 继承工具白名单 + `guard` 插件工具白名单 + `getAll` 可见集校验 + disposer 释放）；② 删除机制 B（隔离 sandbox workspace）并标注**不可行**（无读隔离，`read`/`pwsh` 仍可访问真实 `codeDir`）；③ `toolPolicy` 快照与摘要由插件计算并记录到 state/事件，明确标注 `attestation: "plugin-applied-host-tool-policy"`，**不假装是 Host 签发证明**；④ fail-closed 条件改为「无法在 Host 工具层施加 `restrict`/`guard` 或校验可见工具集时不开启/不提交，提示升级」；⑤ `agent-instructions`/skill catalog 消息泄露风险用 `agent/pre-step` 过滤列为**增强项**（非前置）；⑥ 隔离测试设计**不发起真人确认/提问**（`ask_user_question` 被 restrict 屏蔽，`req_question`/`req_escalate`/`req_scope_confirm` 被 guard 拒绝）；如需要真人确认，由 lead（live root Agent）完成 `ask` 后再把材料投递给隔离 assignment；⑦ 保留不新增角色/preset、`req-tester` 同一 assignment 模型、冻结/TDP/TC 身份等全部内容；接口/状态/PR/验收测试同步（单元与功能测试用 `restrict`/`guard`/`getAll` 的 stub 模拟，真实 Host 端到端验收仍需运行时验证）。
- 适用仓库：`dsh-requirement-plugin`（Host bundle；`src/*.ts` → `lib/*.js`，`index.js` 为 Host 适配层，`roles.js` 为角色/preset 数据）
- 关联待办：`TODO.md` 第 44～49 项（固定编号：44 隔离 assignment 与材料通道；45 测试点目录/强 oracle；46 冻结与实现分离；47 TC 身份；48 评审/模板/检查项；49 可选左移。**第 44 项标题/目标按最新评审改为“现有 req_tester 的隔离 assignment”，不新增角色/preset**；承接第 1 项、第三轮评审 `I5/I8/I1/I6/I7/I3/E4/N1`）
- 关联设计：`docs/2026-12-18-plugin-optimization-design.md`（OPT-01/OPT-07/OPT-09，必要处只定义互操作字段，不重写其实现）、`third-review-todo.md`（I/H/E 节）
- 兼容基线：第 1～13 项已完成行为统一保留；第 14～18 项（缺陷修复轻量化）与第 19～30 项（OPT）仍按各自 TODO 推进；本设计**不改变阶段顺序**、不改变已有 `legacy` 需求的行为
- 读者：直接开工的工程师/Agent。文中文件名均为仓库相对路径。所有新模块都是**插件自身**源码（`src/`、`scripts/`、`roles.js`、`index.js`），与"被测项目"无关
- 命名约定：错误码沿用 OPT-02 的 `ERR-<域>-<3 位数字>`（域沿用现有 `IssueDomain`，不新增域）；**禁止占用交付件实体 ID 命名空间**（`REQ/FP/TP/MOD/IF/WB/DTC/FIELD/FRAME/UI/TDP/TC/SUP` 均不加 `ERR-` 前缀）。本设计新增错误码统一在 **`ERR-TEST-020..049` / `ERR-EVID-020..029` / `ERR-REV-020..029`** 号段（见 §2.4），与现有 `ERR-TEST-003/008/011`、`ERR-EVID-001..005`、`ERR-REV-001/002` 不冲突。OPT-02 尚未落地时，文案仍以 `[ERR-...]` 前缀输出并统一经 `src/test-design-codes.ts` 常量引用；OPT-02 落地后登记进 `ISSUE_CODES`（同一个 code 字符串，不复制）

---

## 1. 背景与现状复核

### 1.1 TODO 第 1 项已实施内容与价值

第 1 项（2026-12-16 完成）已经建立了一条"设计 → 测试"的确定性链路，是本方案的基础，**必须保留**：

| 已实施能力 | 位置 | 价值 |
|---|---|---|
| 设计条目注册表 `DesignRegistry`：统一抽取标准模式 REQ/FP/TP/MOD/IF/WB/DTC/契约项（IF/FIELD/FRAME/UI）与简易模式 REQ/FP/TP/MOD/契约项，`{id, kind, source, section, refs}`；另有 `files` 必需交付文件 | `src/design-registry.ts:29-99`、`:635-657` | 设计条目成为一个可枚举、可校验的集合；缺章节/表/列、非法/重复 ID、孤儿引用 error |
| 测试计划 §6 设计条目覆盖矩阵（全部注册条目逐条覆盖，缺项 error）、§7 存在性/负向测试（FP/MOD/IF/FIELD/FRAME/UI 必测）、§11 契约接线矩阵（生产端→传输帧→消费端）、REQ/TP/FP 全覆盖、孤儿/重复/格式预检 | `src/validation.ts` 的 `validateTestPlan`（`2520-2939`）；`src/constants.ts` 的 `TEST_PLAN_COVERAGE_TEMPLATE`（`234-259`） | 防止"设计有、测试没有"的漏项；存在性/负向用例保证实现缺失时测试会失败 |
| 测试报告「计划 vs 实际执行」「未覆盖/未自动化条目」；未覆盖/人工走查风险逐条绑定已 resolved 且 `acceptedItems` 明确接受的升级（`ESC-xxx`） | `src/validation.ts` 的 `validateTestReport`（`2941-3226`） | 堵住"把未实现项写进风险"的出口；把风险接受权交回真人 |
| 计划 vs 实现/测试对账：必需交付文件在 `codeDir` 存在且非空（`reconcile.ts`）、设计与实现文件清单一致 | `src/reconcile.ts`、`src/validation.ts` 的 `validateTestPlan` §6/§7/§11、检查项 CR-16 | 设计声明的文件/元素缺失会在门禁暴露 |
| 评审隔离模型：评审 preset 无文件/搜索/shell/提问工具，材料只经 `req_review_input` 投递并记录 `partsRead`/`digest` | `roles.js:371-383`、`scripts/gen-patch.mjs:120-141`、`src/service/review-input.ts` | 证明"评审看到的确切材料"的机制可复用（是 3.1 材料通道的直接参照；本次新增的 assignment 隔离与它同样坚持"不靠提示词"） |
| 测试清单 TS-14～TS-22、测试代码评审 TR-06/TR-07 等 | `src/constants.ts:1496-1519`、`:1471-1479` | 评审逐项核对设计覆盖与契约接线 |

### 1.2 现状不足（基于 2026-12-18 源码复核）

**a) 测试设计步骤与测试实现使用同一个 `req-tester`（engineer 能力面），没有“隔离的测试设计 assignment”。**

- `roles.js:303-335`：`req-tester` 的 `capability: 'engineer'`，`scripts/gen-patch.mjs:120-141` 的 `profileRows('engineer')` 给出只读+可写文件、搜索、shell 等工具；测试设计阶段（`test_design`）的实现（`src/constants.ts:124-129` 作者 `ROLE.tester`）发生在 `code_review` 之后（`STAGE_META.code_review.next = "test_design"`，`:117-123`）。
- 同一个 `req-tester` 在同一会话/普通 assignment 下既有文件/搜索/shell 工具，又能提交 `test-plan`；`src/service/common.ts:303-372` 的 `relevantArtifacts` 给 `req-tester` 列出 `clarification/design-simple/design-p1/design-p2/test-plan/test-report`，且 `:320-321` 的 `state.json/events.jsonl` 对主控全量列出；实际可读代码目录、`dev-report.md`、`agents-guide.md`、git diff 与 evidence 日志（`state.evidence` 也出现在 `req_status` 输出）。
- `src/service/common.ts:460-471` 的测试角色指令明确写着 **"可以先看全部材料"**（标准/简易模式各一句），鼓励先看实现再写计划。这使"测试设计来自设计"只能靠提示词自律，无法被证据证明。
- 结论：计划写在实现之后且测试者可见实现，测试很容易变成"实现镜像"（I5/I8）；注册表覆盖只能证明"文档里提到了该 ID"，证明不了"测试是在不知道实现的前提下按设计写的"。
- **按最新评审**：不新增隔离角色/preset（避免角色清单、preset 数与维护面扩散，测试设计仍由具备测试理解能力的 `req-tester` 承担）；也不接受"换角色名但仍持文件/shell 工具"的伪隔离。改为让同一个 `req-tester` 在**隔离 assignment**（`design-isolation`）中运行：assignment 期间由插件通过 Host 工具层对自己会话的 Agent 施加强制策略——`agent.ctx.tools.restrict({allow})` 隐藏并拒绝继承工具（`read`/`read_image`/`write`/`edit`/`glob`/`grep`/`pwsh`/`bash`/`shell`/`jobs`/`ask_user_question`/`subagent` 等），`agent.ctx.tools.guard` 拒绝非白名单插件工具，`ctx.tools.getAll(agent)` 校验实际可见工具集（无文件/搜索/shell/写入/提问/子代理/非白名单工具）；插件只开放 `req_test_basis` 设计侧材料与 `req_artifact(kind="test-plan")`；提交计划冻结并释放策略、退出隔离 assignment 后，`req-tester` 再以普通 `test-implementation` assignment 读取冻结计划/设计件/代码目录写测试代码与执行。**注意**：Host 无原生 assignment API、无读隔离/只读 workspace，sandbox 只限制写（见 `host-capability-probe.md`），因此隔离是"插件施加的 Host 工具层策略"，不是 Host 独立签发的 assignment 证明，也不能阻止同一机器上其他会话读 `codeDir`。

**b) 覆盖矩阵/存在性/契约校验主要校验 ID 引用与单元格长度，不校验 oracle 是否具体、可判定，也不阻止占位表达。**

- `validateTestPlan` 的 §6：`证据/断言` 单元格只检查 `trim().length < 2`（`src/validation.ts:2726-2728`）；§7：`预期`/`判定方式` 只检查 `length < 2`（`:2776-2781`）；契约端点只排除 `—/-/无/待定/n/a`（`:2860-2865`）。TC 表"预期"列仅非空（`:2670`）。
- 测试计划 TC 表列固定为 `ID | 对应TP/REQ | 类型 | 前置 | 步骤 | 预期 | 优先级`（`src/constants.ts:922`、`:1022`），没有"正向 oracle / 反向或边界 oracle / 证据模式 / 设计测试点"字段，无法区分 `预期=通过` 与 `预期=输入 5,3 返回 2；非数字抛 TypeError`。
- 结论：`预期=通过`、覆盖矩阵断言=符合预期` 可以全部通过校验（I8）；"空泛 TC 宣称覆盖一堆条目"也无法机械拒绝。

**c) 缺少设计侧测试点目录（设计注册表没有 NFR / 验收口径语义 / 状态迁移 / 异常边界等可测试语义）。**

- `src/design-registry.ts:29-99` 只有条目的 ID/kind/source/section/refs，不含验收语义、状态迁移、异常边界、NFR；`DesignEntry` 没有 "设计陈述/oracle" 字段。
- 验收口径语义（`src/validation.ts:1061-1142`）、状态矩阵（`src/ui-design.ts` / `validateP1`）、NFR 表（`validateClarification` 提取 `nfrIndicators`，但未进注册表，见 H2）分别存在，没有汇总成"测试必须验证的点"。
- 结论：测试设计者要自己从多份设计文档里猜哪些句子必须变成断言；不同人抽出的点不一致，覆盖矩阵只能按"设计条目 ID"粗粒度打勾，无法保证"验收口径/边界/状态迁移/NFR"都被测到。

**d) 没有测试计划冻结时点；test-code-review 只校验当前哈希。**

- 阶段顺序 `development → code_review → test_design → test_code_review → testing`（`src/constants.ts:112-142`）；`test_design` 在 `code_review` 之后，测试者看到实现后再写计划，无法发现"计划跟着实现走"。
- `src/validation.ts` 的 `validateTestReport` 调用 `validateTestPlan`（`:2992-3000`），`src/gates.ts:456-469` 的 `test_design`/`test_code_review` 只校验当前 `test-plan` 内容与评审哈希；`src/service/review.ts:189-202` 在 `test_code_review` 提交前重校验计划。**没有"计划在实现前冻结、实现者不可改"的状态与门禁**；测试计划文件在 `test_design` 之后可被同阶段的 `req-tester` 重新提交（`src/service/clarify.ts:295-299` 允许 `test_design`/`test_code_review` 提交 `test-plan`）。
- 结论：同一个角色先写计划、再看实现、再回头改计划，流程和工具都不阻止；`core_review` 批准后计划变更虽会使评审哈希失效，但计划本身没有"冻结"语义。

**e) test-plan 的 TC 与测试代码/执行结果没有稳定身份映射。**

- TC 仅存在于 test-plan 文本表格（`src/constants.ts:922`）；`validateTestPlan` 只做 `^TC-\d{3}$` 格式/重复/引用检查（`src/validation.ts:2639-2751`）。测试代码没有强制写 `TC-xxx`（模板与简报未要求）；测试报告「计划 vs 实际执行」的 `证据ID` 只检查 `EV-\d{3}` 格式（`:3136`），不检查 EV 是否存在、是否 exit=0、是否当前代码指纹、是否能映射到该 TC（I1）。
- `src/service/dev.ts` 的 `targetCovers` 使用双向子串（`:455-468`，E4），`TC-0010` 会误覆盖 `TC-001`；计划、代码、结果三者各说各话。
- 结论：即使计划写得好，也无法证明"这个 TC 真的在测试代码里实现并在当前代码上执行通过"；存在性/负向 TC 也无法证明"实现缺失时会失败"。

**f) 评审 checklist 没有"测试来自设计/非实现镜像/未弱化冻结 TC"专条，模板也没有设计依据/正反向 oracle 字段。**

- `CHECKLISTS.test`（`src/constants.ts:1496-1519`）TS-01～TS-22 只到"覆盖/存在性/契约/冒烟/缺陷/清理/构建"，没有"测试设计由隔离 assignment 仅依据设计材料形成"、"oracle 具体可判定"、"计划冻结未被实现者修改"、"补充用例规范"；`CHECKLISTS["test-code-review"]`（`:1471-1479`）TR-01～TR-07 没有"忠实实现冻结计划与设计 oracle、无实现镜像/断言弱化/删除冻结 TC"（TR-08）与"TC-ID 映射完整"（TR-09）。
- 设计阶段 checklist（CL-15/16、P1-12/13、P2-12/13、SM-12/13/14）已有界面/验收语义/约束，但没有"每条设计条目可观察、可判定（能写出 oracle 与反证）"的可测性专条；`src/service/common.ts:421-435` 的代码评审指令也只按 TR-01..TR-07 范围。
- 模板（test-plan/test-plan-simple/test-report）没有"设计依据（材料摘要/TDP 摘要）""正向 oracle / 反向或边界 oracle / 证据模式""设计测试点""实现补充用例""证据映射说明"等字段。

**g) 其他相关现状（衔接 H2/NFR 等）。**

- 设计注册表没有 `NFR-NNN` 稳定主键（H2）：NFR 追踪靠指标全文 `includes`（`src/validation.ts:2912-2918`、`:3199-3215`）；因此本方案的 TDP 目录在 H2 落地前按"NFR 行文本+类别+归属"生成，预留 `nfrId` 字段，H2 落地后直接换成 `NFR-NNN`，不改 TDP 结构。
- `src/validation.ts` 的 `validateTestPlan`（`2520`）签名已接收全量上游；`validateArtifact`（`3336-3412`）是唯一入口，新增校验应接在这里；`src/service/review-input.ts` 的 `buildReviewMaterial`（`355-533`）已有"测试设计评审依据（设计清单）"段（`:498-507`），可扩展。
- 测试代码评审材料当前已经只含 `test-plan`、设计件（`design-p2` 或 `simple-design`）、原始需求/qa、测试源码 diff、排除清单、产品源码改动路径与归档（`src/service/review-input.ts:54-78`、`:479-527`），**不含 `dev-report.md`**，应保持并加测试锁死。
- 状态写入：`src/service/clarify.ts:309-411` 的 `artifactAction` 用 `withState`；`src/service/review-input.ts:536-577` 用 `withLock`+`saveState`（A1 遗留）；本方案新增的材料投递、assignment 记录与冻结状态一律走 `withState`（或锁内重读复核），不再新增旁路。`createRequirementState`（`src/store.ts:228-327`）负责写入新字段；`invalidateDownstream`（`src/service/ga.ts:71-85`）负责 CR 后清空下游交付件与评审。

### 1.3 目标

| 编号 | 目标 | 可验证结果 |
|---|---|---|
| T1 | 测试设计 assignment 与实现信息隔离 | 不新增角色/preset；现有 `req-tester` 在 `test_design` 的 `design-isolation` assignment 中由插件在 Host 工具层强制收口工具面（`restrict` 屏蔽继承工具 + `guard` 拒绝非白名单插件工具 + `getAll` 校验实际可见工具集；无文件/搜索/shell/写入/提问/非白名单工具），只能经 `req_test_basis` 取设计侧材料；材料可证明不含源码/测试代码/diff/dev-report/agents-guide/证据/test-report/缺陷记录；无法施加或校验 Host 工具层策略时 fail-closed 阻断并提示升级，不降级为提示词隔离（隔离属插件施加的 Host 工具层策略，不是 Host 签发证明；无读隔离） |
| T2 | 测试来自设计、测试点可枚举 | 插件从设计件确定性生成 `TDP-NNN` 设计测试点目录（验收、验收口径语义、契约、状态迁移、异常边界、NFR、交付文件），计划每个 TC 显式映射 TDP，每个 TDP 至少一个 TC |
| T3 | oracle 可判定、非占位 | 每个 TC 必须有具体正向 oracle 与反向/边界 oracle（证据模式明确）；占位/空泛/无锚点 oracle 校验 error；同一条空泛 TC 不能无区分地覆盖多个不相关 TDP |
| T4 | 测试计划先于实现冻结 | `test_design` 分 `design-isolation`/`test-implementation` 两子阶段；只有绑定到 `design-isolation` assignment 的 `req-tester` 会话可提交 `test-plan`，提交即冻结并关闭隔离 assignment、切 `test-implementation`；实现 assignment 不能改冻结计划；重新计划需 lead 经 `req_test_design(reopen_plan)` 重新打开隔离 assignment 且旧评审失效 |
| T5 | TC 身份贯穿代码与证据 | 测试代码必须带稳定 `TC-ID` 映射；报告每个冻结 TC 有有效 EV（存在、非 baseline、exit=0、当前指纹），结构化结果优先、人工映射/升级兜底；补充用例 `SUP-NNN` append-only，不替代冻结 TC |
| T6 | 评审/模板/检查项/指令同步 | CL-17、P1-14、P2-14、SM-15、TS-23、TS-24、TR-08、TR-09 与模板/简报/persona/文档全部同步 |
| T7 | 兼容旧需求与既有测试 | 旧 `state.json`/旧 test-plan 走 legacy：行为与现有输出不变，仅在 gate/status 提示；既有 33 个测试文件语义保留并更新夹具 |

### 1.4 非目标

- **不新增 Agent preset/角色，不新增 preset 能力面**：`roles.js` 的 `ROLES` 清单、`DELEGABLE_PRESETS`、`ROLE_IDS`、`REVIEW_ROLES` 与 `cordis.patch.yml` 的 preset 数量保持不变；`STAGE_META.test_design.author` 仍为 `req-tester`；不引入按阶段/子阶段切换交付件作者的函数。
- 不实现 DSH Host 的 assignment 策略引擎/沙箱引擎本身，也不要求 Host 新增接口；本设计基于已探测的 Host per-Agent 工具层 API（`agent.ctx.tools.restrict`/`guard`、`ctx.tools.getAll`）在插件侧实现 assignment 强制策略、工具策略快照、能力探测与 fail-closed 行为（§3.1.2）；Host 未来最小接口（assignment 级 `toolFilter`/`open/verify/close`/读隔离）只作为可选增强记录，非前置。不引入隔离 sandbox workspace（经探测不可行：无读隔离）。
- 不改变阶段状态机顺序 `development → code_review → test_design → test_code_review → testing`；不新增评审阶段；不改变评审隔离模型（评审 preset 仍无文件/搜索/shell 工具）。
- 不实现 NFR-ID 主键化（H2）、NFR 实测值复算（H4/H5）、缺陷 red-green 全链（I7）与结构化证据适配器（OPT-07）本身；本方案只预留互操作字段并调用其接口（§3.4）。
- 不实现 OPT-01 的结构化交付件模型/渲染器；本方案的新列/新章节可在 OPT-01 落地后由 `artifact-rules` 承接同一规则（§3.6 说明）。
- 不要求测试设计左移到开发前（I5 的全量左移）；仅提供可选策略（§3.7）。
- 不修改被测项目源码/测试/构建脚本；不运行构建测试；不修改设计文档或 TODO 其他条目。
- 不对测试设计增加"每个 TC 必须自动执行"的一刀切：`manual`/`review` 证据模式允许存在，但必须走既有的真人 `acceptedItems` 接受链，且不能替代冻结的 automated TC。
- 不通过提示词、“只读约定”或角色名假装隔离：无法在 Host 工具层施加 `restrict`/`guard` 或无法用 `getAll` 校验可见工具集时阻断（`ERR-TEST-034`），不自动降级为 legacy；不把“插件施加的 Host 工具层策略”宣称为 Host 签发的 assignment 证明。

### 1.5 设计原则

1. **隔离靠 Host 工具层强制，不靠提示词/角色名**：`req-tester` 在 `design-isolation` assignment 中由**插件**通过 Host 的 per-Agent 工具层施加策略：`agent.ctx.tools.restrict({allow})` 屏蔽继承工具（schema 隐藏 + 执行层拒绝）、`agent.ctx.tools.guard(fn)` 拒绝非白名单插件工具、`ctx.tools.getAll(agent)` 校验实际可见工具集；插件同时做 assignment/session 身份校验与提交门禁；材料只经 `req_test_basis` 投递并记录 `partsRead`/`digest`/`basisHash`/`assignmentId`。策略无法施加或可见工具集与策略不符 → fail-closed（`ERR-TEST-034`）。该策略是插件施加的 Host 工具层策略，**不是 Host 签发的 assignment 证明**；Host 无读隔离，plugin 不宣称读隔离。
2. **设计驱动可挑战**：测试设计 assignment 只看到设计侧材料；设计不可判定项（无法写出 oracle/边界）在**设计评审**阶段就应被阻挡或升级，而不是留给测试者"参考实现"去补。
3. **单一事实源**：设计条目只来自 `design-registry.ts`；TDP 只来自 `test-points.ts`（由注册表+设计文档确定性生成）；TC-ID 集合只来自冻结的 test-plan；证据映射规则只在 `test-evidence.ts` 实现一次，`validateTestReport`、`gates.ts`、`review.ts` 共用；assignment 工具策略只在 `src/constants.ts` 定义一次。
4. **冻结即不可变**：冻结记录（hash/version/basis/catalog/tcIds/assignmentId）写入 state；后续任何校验以冻结记录对比磁盘与当前代码，而不是信任报告文本。
5. **兼容旧需求**：新字段一律可选；缺失字段或 `testDesignIsolation !== "enforced"` 时走 legacy，校验输出与现有行为逐字一致（除 gate/status 的一条提示）。
6. **失败封闭**：设计材料生成/TDP 生成/TC 扫描/隔离策略验证任何不确定（解析失败、注册表 errors、扫描截断、Host 工具层无法施加 `restrict`/`guard`、`getAll(agent)` 可见工具集与策略不符）都 error 并停止，不静默降级为"无测试点/无映射/仅提示词隔离"。
7. **逐步启用**：assignment/材料 → TDP+oracle+模板 → 冻结/门禁 → TC 证据 → 评审/文档 分 PR 落地；除 assignment/门禁外，新增校验在 `enforced` 状态才生效（新需求默认 enforced，旧需求 legacy）。
8. **复用而不重造**：复用 OPT-07 的 `ParsedEvidence`/`mapCasesToTestCases`、OPT-09 的 memo/缓存钩子、OPT-08 的变更批次、既有 `reviewInput` 分页/投递模型与 `escalationAcceptsText` 结构化接受；不新增平行事实源。
9. **不新增角色**：复用现有 `req-tester` 单一角色与 `requirement-tester` preset；设计与实现阶段的区别只体现在 assignment（`design-isolation` vs 普通 `test-implementation` assignment）与冻结状态，不产生新 preset、新 capability 或角色计数变化。

---

## 2. 总体方案与流程

### 2.1 阶段与子阶段

保留阶段图不变，只在 `test_design` 内拆两个子阶段（`testDesignPhase`）：

```text
clarifying → clarification_review → design_p1 → design_p1_review → design_p2 → design_p2_review
   → development → code_review
   → test_design [phase=design-isolation]       （req-tester · 隔离 assignment：插件在 Host 工具层 restrict+guard 收口工具面，只依据设计侧材料；提交 test-plan 即冻结并释放策略、关闭隔离 assignment）
   → test_design [phase=test-implementation]    （req-tester · 普通 assignment：写测试代码/映射 TC-ID；不可改 test-plan）
   → test_code_review                           （req-code-reviewer，按冻结计划+设计+TDP 目录审测试代码）
   → testing                                    （req-tester · 普通 assignment：执行、记录证据、缺陷闭环、test-report）
   → ga_analysis → ga
```

- `design-isolation → test-implementation` 由 `req_artifact(kind="test-plan")` 成功提交触发（§3.3）。子阶段不是新 `Stage`，不新增评审阶段，`req_advance` 仍一次从 `test_design` 推进到 `test_code_review`。
- 两个子阶段使用**同一个** `req-tester` 角色与 `requirement-tester` preset；区别是主控分派的 **assignment**：`design-isolation` assignment 由插件在 Host 工具层强制收口工具面（`restrict`+`guard`+`getAll` 校验）并绑定独立会话；`test-implementation` 是普通 assignment（正常 engineer 工具面）。主控在冻结后重新分派 `req-tester`（建议新会话，state 记录 sessionID 以审计）完成测试代码与执行。
- 简易模式同样适用（`simple-design` 作为唯一设计源）。

### 2.2 assignment / 工具 / 材料 / 状态 / 门禁数据流

```text
[设计件: requirement, qa, feasibility, clarification/design-p1/design-p2 或 design-simple]
        │  只读（由插件读取；隔离 assignment 中的 req-tester 无文件工具）
        ▼
  design-registry.ts（REQ/FP/TP/MOD/IF/WB/DTC/FIELD/FRAME/UI + files）
        │
        ▼
  test-points.ts（TDP-NNN 设计测试点目录；deterministic digest）
        │
        ▼
  req_test_basis（仅 design-isolation assignment 可用；材料 = 设计件 + 注册表 + TDP 目录 + 验收语义 + NFR + 契约/UI + 约束 + 范围外 + 技术栈 + 设计冻结状态）
        │  分页取完 → 记录 TestBasisDelivery{assignmentId,sessionID,digest,basisHash,pageChars,partsRead}
        ▼
  lead: req_test_design(open_design_assignment)          ← 能力探测（Host 工具层无 restrict/guard/getAll 则 fail-closed ERR-TEST-034）
        │   写 assignment + 插件计算的 toolPolicy 快照（allow=[todo] 继承；pluginAllow=[todo,req_test_basis,req_artifact]；不假装 Host 签发）
        │   主控分派 req-tester（requirement-tester preset）；插件在 agent/created、preset 恢复或 open 时对已存活 tester 施加 restrict+guard
        ▼
  req-tester（role 不变；preset=requirement-tester；绑定 design-isolation assignment；插件施加 Host 工具层策略：getAll 可见集 = 白名单；无文件/搜索/shell/写入/提问/非白名单工具）
        │  req_artifact(kind=test-plan)（校验：assignment/session + 策略生效（getAll 与 guard 守卫）+ basis 取完 + TDP 全覆盖 + 强 oracle + 映射规则）
        ▼
  state: testDesignPhase=test-implementation
         testPlanFrozenHash/At/By(=req-tester)/AssignmentId/Version/BasisHash/CatalogDigest/TdpIds/TcIds
         assignment 记录 closed + exitVerified（= disposer 已释放 restrict/guard 且 getAll 恢复基线校验通过）
        │
        ├── lead 重新分派 req-tester（普通 assignment；正常工具面）读取冻结 test-plan/设计件/代码目录
        │     └── 写测试代码（测试名/注释含 TC-ID）→ test-tc-map.ts 扫描
        │            req_advance(test_design → test_code_review) 要求 phase=test-implementation、冻结哈希=当前哈希、TC 映射完整、无未关闭隔离 assignment
        ▼
  test_code_review 材料 = 冻结 test-plan（含 frozenBy=req-tester/assignmentId）+ 设计件 + TDP 目录 + TDP→TC 覆盖 + TC 映射 + 测试源码 diff（不含 dev-report/实现解释）
        │  reviewSubmit 前校验冻结一致性 + 映射完整 + 计划校验
        ▼
  testing（req-tester 普通 assignment 执行；每个冻结 TC 必须有有效 EV：存在/非 baseline/exit=0/当前指纹/结构化或人工映射）
        │  req_verify → Evidence（OPT-07 parsedSummary 可选）
        │  req_defect → 现有缺陷流程（I1/I7 联动）
        ▼
  test-report（计划 vs 实际 + 证据映射说明 + 未覆盖升级 + 实现补充用例 SUP-NNN + 最终结论严格枚举）
        ▼
  gates.testing/ga_analysis 共用 testCaseEvidenceBlockers + 冻结一致性
```

- 插件侧对隔离 assignment 的第二道校验：`req_test_basis`、`req_artifact(test-plan)` 均经 `assertDesignIsolationAssignment(state, context, runtime)`（role=`req-tester` + stage=`test_design` + phase=`design-isolation` + active assignment kind=`design-isolation` + `boundSessionID===context.sessionID` + 该会话的 live Agent 存在 + 插件策略已施加（guard 在册/restrict 句柄未释放）+ `ctx.tools.getAll(agent)` 的实际可见工具集与 state 中 `toolPolicy` 快照一致（无多余工具、无缺失白名单））；继承工具（`read`/`write`/`pwsh`/`ask_user_question`/`subagent` 等）的隐藏与执行层拒绝由 Host 的 `restrict` 完成，插件自身 `req_*` 工具由 `guard` 拒绝；插件把"无法施加 `restrict`/`guard` 或 `getAll` 可见集不符"视为隔离不可用（fail-closed `ERR-TEST-034`），不会自我宣称已隔离。隔离**不包含**读隔离（Host 无读隔离），也不阻止其他会话读取 `codeDir`——该边界在文档与 spec 中如实写明。

### 2.3 与已有工作项的关系

| 关联项 | 本方案如何使用/承接 | 不冲突点 |
|---|---|---|
| 第 1 项 | 设计注册表/§6/§7/§11/计划 vs 实际/结构化接受全部保留；新增 TDP 作为 §6 的"语义层"，TC 的 TDP 列补充确定映射 | 现有校验在 enforced 模式下仍执行；legacy 输出不变 |
| 第三轮 I5（按最新评审修订） | 不新增角色/preset；以现有 `req-tester` 的 `design-isolation` assignment 把"测试设计"这一步在实现之前冻结，不改开发/测试阶段顺序；plan 在设计冻结（design_p2_review/simple_review）之后仍可执行，是否更早左移走 §3.7 可选策略 | 不改阶段图、不改 `ROLES`/preset 清单、不改 `STAGE_META.test_design.author`；两个 assignment 由插件在 Host 工具层的策略（restrict/guard/getAll）与插件门禁区分，不新增流程阶段 |
| 第三轮 I8 | TDP + 强 oracle 规则 + TS-23/TR-08 人工评审 + 高风险抽样 mutation（人工/后续）；不做统一覆盖率门槛 | 不追求"纯正则全能" |
| 第三轮 I1 / E4 / 第 34 项 | TC↔EV 映射统一到 `test-evidence.ts`；`TC-001`/`TC-0010` 采用精确 token 边界匹配；EV 必须存在/非 baseline/exit=0/当前指纹；`targetCovers` 的修复复用同一匹配器 | I1 的 EV 语义校验由本方案 `ERR-EVID-020..022` 落地；第 34 项修复其余证据范围问题 |
| 第三轮 I6 / OPT-01、OPT-07 | TC 是计划/代码/结果的唯一身份；测试代码用 `TC-id` 映射；结构化结果沿用 OPT-07 `ParsedEvidence.cases[].id/name/file` 与 `mapCasesToTestCases`，只改精确 token 匹配 | 不重写适配器；OPT-07 的 `reliable=false`→`ERR-EVID-004` 直接复用 |
| 第三轮 I7 / 第 12、14 项 | 存在性/负向 TC 的计划 oracle 和 TR-08 强制"实现缺失时失败"；缺陷 red-green 链由 I7/缺陷流程实现，本方案只在 TC 映射/证据中提供同一身份 | 不重做缺陷批次/回归分层 |
| OPT-09 | 新校验保持纯函数：`buildTestPointCatalog`/`validateOracle`/`scanTestTcMapping` 可被 memo/缓存；`test-plan` 校验需把 `testDesignIsolation`/冻结字段/`testBasisDeliveries`/`testDesignAssignmentId`/`testDesignAssignments` 纳入 `FACT_FIELDS_BY_KIND` | 不改变缓存开关与规则摘要机制 |
| OPT-01 | 未来结构化 test-plan/test-report 的 payload 增补本设计字段（`TestPlanPayload.cases[].tdpIds/positiveOracle/negativeOracle/evidenceMode/basisDigest`，`TestReportPayload.supplements[]/evidenceMapping`），规则仍调用本设计函数 | 未落地前用 Markdown 列；规则不写两遍 |
| H1/H2/H3 | TDP 的 `nfr` kind 预留 `nfrId`；H2 落地后直接填 `NFR-NNN`；H1 的 NFR 证据门禁独立实现，本方案只要求 nfr TDP 的 TC 用 `kind="nfr"` EV 或人工接受 | 不改变 H1 的证据选择器；不要求零适用 NFR 编造指标（H3） |
| E4/N1 | 新增 `tcIdMatches`（精确 token）与目录边界匹配；测试复用该函数替换 `targetCovers` 的双向子串 | 由第 34 项统一修复目标覆盖；本方案在 TC 映射/证据中先用正确匹配器 |
| OPT-08 / TODO 17 | 测试实现者改测试代码（非冻结计划）仍走既有返工/缺陷批次；报告「实现补充用例」未来可由 state 渲染（TODO 17 自动渲染范围可扩展） | 不新建批次模型 |
| TODO 42（分页校验） | `req_test_basis` 从一开始就严格校验 `part` 为整数、越界、`pageChars` 固定并记录；`req_review_input` 的修复独立 | 不依赖 TODO 42 先完成 |

### 2.4 错误码表（本设计新增）

> 号段占用：`ERR-TEST-020..049`、`ERR-EVID-020..029`、`ERR-REV-020..029`，`ERR-CFG-020`。均须登记进 OPT-02 注册表（若尚未落地，经 `src/test-design-codes.ts` 统一引用，禁止散落字符串）。所有错误文案前带 `[ERR-...]`。

| code | 触发 | 位置 |
|---|---|---|
| `ERR-TEST-020` | 非 `design-isolation` assignment 的 `req-tester` 在 `test_design` 提交 test-plan / 实现阶段或 `test_code_review`/`testing` 由 tester 改 test-plan / 未取完设计材料或材料已过期 | `clarify.ts`、`gates.ts` |
| `ERR-TEST-021` | 测试计划「设计依据」缺材料摘要或 TDP 目录摘要，或与 state 记录（`testBasisDeliveries` 中当前 `design-isolation` assignment 的投递）不一致 | `validation.ts` |
| `ERR-TEST-022` | TDP 目录生成失败（设计件缺必需列/表/可判定字段、状态表无法解析、NFR 行不可测） | `test-points.ts` / 设计校验 |
| `ERR-TEST-023` | TC 未映射 TDP / TDP 覆盖缺口 / TDP 孤儿引用 / 通配符覆盖 | `validation.ts` |
| `ERR-TEST-024` | oracle 占位、空泛、缺少可观察锚点；负向 oracle 缺失败信号；证据模式非法 | `oracle-validate.ts` / `validation.ts` |
| `ERR-TEST-025` | 一条 TC 无区分地覆盖多个 TDP（无来源/具体 token 锚定），或不同 TC 复制同一空泛 oracle | `validation.ts` |
| `ERR-TEST-026` | enforced 模式下旧 TC 表缺必需列 | `validation.ts` |
| `ERR-TEST-027` | 冻结字段缺失/与当前 test-plan 哈希、artifacts 哈希、basisHash、catalogDigest 不一致；`test_design` 仍处于 `design-isolation` 但尚无有效冻结（计划未冻结） | `gates.ts`、`clarify.ts`、`review.ts` |
| `ERR-TEST-028` | 测试计划冻结后被修改（磁盘/交付件哈希与冻结哈希不一致） | `gates.ts`、`review.ts` |
| `ERR-TEST-029` | 实现补充用例违规（ID 非法/重复、缺来源/关联/结果/证据、试图替代或删除冻结 TC） | `validation.ts` |
| `ERR-TEST-030` | 测试报告最终结论非严格枚举 / 与结构化判定不一致 | `validation.ts` |
| `ERR-TEST-031` | 设计材料/TDP 与冻结时不一致（设计已变化需重新设计计划） | `validateTestPlan` |
| `ERR-TEST-032` | `req_test_design` 越权/阶段不允许/当前处于 `design-isolation` 阶段不允许 reopen/无有效冻结可重开/`fallback_legacy_isolation` 无真人精确接受 | `service/test-design.ts` |
| `ERR-TEST-033` | assignment 身份/阶段不匹配：非 `design-isolation` assignment 的 `req-tester` 调用 `req_test_basis` 或提交 test-plan；非 `test_design`（左移除外）阶段；session 未绑定或与 assignment boundSessionID 不一致；使用已关闭/已冻结/旧 assignment；`Fallback` 后仍走隔离路径；live Agent 不存在或策略未施加到该 Agent | `test-design-assignment.ts`、`service/test-basis.ts`、`clarify.ts` |
| `ERR-TEST-034` | 隔离能力不可用或无法校验（Host 上下文缺少 `agent.ctx.tools.restrict`/`guard` 或 `ctx.tools.getAll`、无法对新建/已存活 `req-tester` Agent 施加策略、`restrict`/`guard` 调用抛错、`getAll(agent)` 实际可见工具集与白名单不符、`toolPolicy` 快照/策略摘要与 state 不一致、guard 未安装或策略被释放后仍尝试提交）→ fail-closed | `isolation-policy.ts`、`service/test-design.ts`、`gates.ts` |
| `ERR-TEST-035` | assignment 生命周期违规（重复 open、存在未关闭 assignment 时再次 open、未知 assignmentId、`restrict`/`guard`/disposer 应用或释放失败、关闭后可见工具集未恢复基线/状态不一致） | `service/test-design.ts`、`test-design-assignment.ts` |
| `ERR-EVID-020` | 冻结 TC 的 EV 不存在 / baseline / exit≠0 / 指纹非当前 / kind 不可作为 TC 证据 | `test-evidence.ts` |
| `ERR-EVID-021` | EV 无法映射到 TC（结构化结果无该 TC 且无人工证据映射说明） | `test-evidence.ts` |
| `ERR-EVID-022` | EV 映射矛盾（结构化结果 failed/skipped 但报告称通过；报告/结果不一致） | `test-evidence.ts` |
| `ERR-EVID-023` | 测试代码 TC-ID 映射缺失 / 孤儿 TC 引用 / 一个测试条目映射多个 TC / 扫描截断 | `test-tc-map.ts` |
| `ERR-REV-020` | `req_test_basis` 分页参数非法（part 非整数/越界、pageChars 非法或变更）、材料过期需重取 | `service/test-basis.ts`、`test-basis.ts` |
| `ERR-REV-021` | `req_test_basis` 角色/阶段/assignment 越权（非 `req-tester`、legacy、非 `test_design` 且非左移、非 `design-isolation` 阶段） | `service/test-basis.ts` |
| `ERR-CFG-020` | `testDesignIsolation` 配置值非法（只允许 `enforced`/`legacy`） | `create.ts`、`config-check.ts` |

说明：现有 `ERR-TEST-003/008/011`、`ERR-EVID-001..005`、`ERR-REV-001/002` 保留原义，不重定义。

---

## 3. 详细设计

### 3.1 角色与隔离 assignment

#### 3.1.1 角色与能力面保持不变（不新增角色/preset）

- **不新增 role、不新增 preset、不新增 capability**：`roles.js` 的 `ROLES` 保持现有 11 个条目，`req-tester` 仍是 `role: 'req-tester'`、`preset: 'requirement-tester'`、`capability: 'engineer'`（**preset 静态声明仍是 engineer 工具面**，`cordis.patch.yml` 的 preset 内容不变；隔离由插件在运行期对 `design-isolation` assignment 的 Agent 施加 `restrict`+`guard` 实现，不改 preset 定义）；`ROLES.length`/`ROLE_IDS`/`REVIEW_ROLES`/`AUTHOR_ROLES`/`DELEGABLE_PRESETS` 均不变；`cordis.patch.yml` 的 preset 数量与内容不变（`scripts/gen-patch.mjs` 的 `profileRows`/`CAPABILITY_LABEL` 不新增能力面分支，无需重生成；若 `roles.js` 只改 persona 文本，patch 不变）。
- `src/types.ts` 的 `Role` 联合类型不新增成员；`src/constants.ts` 的 `ROLE`/`ROLE_LABEL`/`ROLE_TOOLCHAIN` 不新增键；`STAGE_META.test_design.author` 保持 `ROLE.tester`，`test_code_review`/`testing` 作者仍是 `req-tester`；**不引入按阶段/子阶段切换交付件作者的函数**，现有 `STAGE_META[stage].author` 的全部调用点保持原样（`clarify.ts:321`、`common.ts:81/140/376`、`review.ts:324`、`dev.ts:289`、`create.ts:228`、`index.js:798/807`）。
- `roles.js` 只更新 persona（不增删角色）：
  - `req-tester` persona：你是测试角色；在 `design-isolation` assignment 中你没有文件/搜索/命令/写入/提问工具（由插件在 Host 工具层施加 `restrict`+`guard` 策略；`ask_user_question` 被禁止，需要真人确认时回报主控由主控发起），唯一材料来源是 `req_test_basis`（不是 `req_review_input`），先取完设计材料并按 TDP 设计 TC，用 `req_artifact(kind=test-plan)` 提交（提交即冻结并结束隔离 assignment）；在普通 `test-implementation` assignment 中按冻结计划写测试代码/执行并保持 TC-ID 映射；不得以阅读实现或 dev-report 的结果改写设计期望；不得修改冻结 test-plan；新场景只写 test-report「实现补充用例」。
  - 其他角色 persona：同步检查项编号范围（CL-17/P1-14/P2-14/SM-15/TS-23/TS-24/TR-08/TR-09）与 TC-ID 约定；评审 persona 强调按冻结计划与 TDP 目录审、不按实现审。
- 隔离 assignment 的工具策略、状态机与 Host 工具层强制契约见 §3.1.2；材料工具见 §3.1.3；简报/输入/门禁适配见 §3.1.4；`req_test_design` 工具与冻结/门禁见 §3.3。

#### 3.1.2 隔离 assignment 模型（新增）

**定义与身份**

- **assignment**：主控（`req-lead`）把任务分派给某个角色的一次执行上下文。同一 `req-tester` 可先后承担不同 kind 的 assignment；每个 assignment 有唯一 `assignmentId`（`ASG-NNN`，按需求递增，不属于交付件实体命名空间）、绑定 Host 会话（`sessionID`）、**插件施加并计算快照摘要的 `toolPolicy`**（`attestation: "plugin-applied-host-tool-policy"`，不是 Host 签发）、设计输入基准（`basisHash`，取完材料后的 `inputsDigest`）、起止/退出时间，写入 state 与事件。
- **design-isolation assignment**：`kind="design-isolation"`、`role="req-tester"`、`preset="requirement-tester"`；**不改 preset 定义**（Host 的 preset 是静态插件列表，不能按 assignment 参数化或对运行中 Agent 切换），而是由插件对该 assignment 绑定的 `req-tester` Agent 施加 **Host 工具层策略**（`agent.ctx.tools.restrict` + `agent.ctx.tools.guard` + `ctx.tools.getAll(agent)` 校验）：
  - **继承工具白名单**（`restrict` 的 `allow`；单一来源常量 `TEST_DESIGN_ISOLATION_TOOL_POLICY`，放 `src/constants.ts`）：
    - 仅保留 `todo`（若当前 Host 把 `todo` 作为继承工具）以及**显式列入常量且确属继承工具**的只读上下文类工具（当前 Host 无必须保留的时间/压缩工具；若未来 Host 暴露 `time-context`/compaction 类继承工具，必须逐项显式加入常量，禁止通配）。**`restrict` 的屏蔽语义是"allow 与继承工具集的交集"**：未列入 `allow` 的继承工具一律被屏蔽（模型 schema 隐藏 + 执行层拒绝）。
    - **显式禁用（继承工具，按当前 Host 工具面）**：`read`、`read_image`、`write`、`edit`、`glob`、`grep`、`pwsh`、`bash`、`shell`、`jobs`、`ask_user_question`、`subagent`（含 `subagent-control`/子代理相关工具），以及当前 Host 注册的任何其它不在 `allow` 内的继承工具（打开 assignment / 施加策略时以 `ctx.tools.getAll(agent)` 的实际集合为准，多出的工具即视为违规，`ERR-TEST-034`）。
    - **为什么按 allow 交集屏蔽而不是只写 deny**：`restrict` 只屏蔽该 Agent 从父/全局**继承**的工具，且 `allow` 必须取交集；用 `allow: ['todo']` 可覆盖列表之外的未知继承工具，`deny` 字段仅作审计/断言展示。
  - **插件工具白名单**（`agent.ctx.tools.guard(fn)` 的允许集，因为 `restrict` **不影响 scope 自身注册的插件工具**）：
    - 允许：`req_test_basis`、`req_artifact`（服务层在隔离 assignment 中只接受 `kind="test-plan"`）、`todo`（若 `todo` 是插件注册工具而非继承工具；由 `getAll` 判定归属，两边至少一边放行）。
    - 拒绝（执行前 guard 单调拒绝，返回可诊断错误 `[ERR-TEST-033]`/工具策略拒绝原因，不可由后续 guard 改回允许）：非白名单插件工具——`req_status`、`req_brief`、`req_list`、`req_review_input`、`req_review_submit`、`req_verify`、`req_dev_start`、`req_defect`、`req_escalate`、`req_question`、`req_scope_confirm`、`req_config`、`req_advance`、`req_change`、`req_cancel`、`req_mode`、`req_create`、`req_drive`、`req_improvement`、`req_test_design`、`req_doctor`。`req_status` 在隔离 assignment 中禁用是因为其输出含 evidence/缺陷/交付件/控制目录路径（泄露实现侧元数据）；隔离简报由主控先用 `req_brief` 取好后放入 prompt（简报本身不含路径）。
  - **明确禁用（全部）**：文件读/写/搜索（`read`/`read_image`/`write`/`edit`/`glob`/`grep`）、shell（`pwsh`/`bash`/`shell`）、后台作业（`jobs`）、提问（`ask_user_question`）、子代理（`subagent` 等）、非白名单插件工具。`agent-instructions`（AGENTS.md 注入消息）/skill catalog 等消息**不受** `restrict` 影响（仍可能以消息形式出现）——如需绝对无实现提示，按下方 `agent/pre-step` 过滤增强处理；不假装工具收口等同于消息过滤。
  - **输出**：只能通过 `req_artifact(kind="test-plan")` 提交（`dryRun=true` 仅校验不写入，也仅在隔离 assignment 可用）；不能写代码目录/交付件文件/发命令/提问/委派。
  - **隔离测试设计不发起真人确认/提问**：`ask_user_question` 被 `restrict` 禁用，`req_question`/`req_escalate`/`req_scope_confirm` 被 `guard` 拒绝；如设计材料存在不可判定点需要真人裁决，由隔离 assignment 的 `req-tester` 把问题回报主控，由主控（live root Agent）用 `req_escalate`/确认工具发起 `userQuestions.ask`（见 `docs/2026-12-18-role-flow-clarification-design.md` §3.1/§4.2.1）并把结果作为材料/主控指令投递；隔离 assignment 自身不持有确认请求工具。
- **普通 `test-implementation` assignment**：冻结后主控重新分派 `req-tester`（同一 `requirement-tester` preset、正常 engineer 工具面、正常只读输入）；策略已释放（`getAll` 恢复基线），`req_test_basis` 与提交 `test-plan` 均被拒（`ERR-TEST-033`/`ERR-TEST-020`），只能按冻结计划写测试代码、执行验证、在 `testing` 提交 test-report。

**可执行强制机制（不是提示词；基于已探测的 Host 工具层 API）**

> 依据 `docs/2026-12-18-host-capability-probe.md`：Host **没有**原生 assignment API（无 `openAssignment`/`verifyAssignment`/`closeAssignment`、无 Host 签发 `policyDigest`），**没有**读隔离/只读 workspace（sandbox 仅限制文件写效果，`read`/`pwsh` 不受限；Windows ACL 也只限写/删），Host 无按 Agent 卸载 preset 子插件或按 assignment 切换 preset 的接口，子代理不继承父级限制。以下为**唯一可行**的强制机制（插件施加的 Host 工具层策略），原“机制 B 隔离 sandbox workspace”经探测**不可行，已删除**。

- **机制（唯一）：插件施加的 Host 工具层策略**，三个 Host 原语组合使用：
  1. `agent.ctx.tools.restrict({ allow, deny })`：只屏蔽该 Agent 从父/全局**继承**的工具（不屏蔽 scope 自身注册的插件工具）；`allow` 取与继承工具集的交集，模型 schema 隐藏、调用在执行层失败；返回 disposer，调用即解除屏蔽。隔离 assignment 用 `allow` = 白名单（当前仅 `todo`），从而屏蔽 `read`/`read_image`/`write`/`edit`/`glob`/`grep`/`pwsh`/`bash`/`shell`/`jobs`/`ask_user_question`/`subagent` 等全部其余继承工具。
  2. `agent.ctx.tools.guard(fn)`：位于 `tools/pre-execute` 之后的**单调拒绝**（不能把拒绝改回允许），在**执行层**拒绝非白名单插件工具（`req_*`）；放行 `req_test_basis`、`req_artifact`（服务层再限定 `kind="test-plan"`）与 `todo`（若为插件注册工具）；拒绝时返回可诊断错误（`ERR-TEST-033` + 工具名 + 策略版本）。guard 随 scope 生命周期存在，disposer 释放。
  3. `ctx.tools.getAll(agent)`：Agent 是 scope key，返回该 Agent **实际可见**的工具集（AgentLoop 每步据此声明工具）；插件在施加策略后、绑定会话时、每次 `req_test_basis`/`req_artifact(test-plan)` 调用前以及释放策略后读取并校验：实际可见集必须 **精确等于** 策略白名单（继承 `todo` + 插件 `req_test_basis`/`req_artifact`/`todo`），多出任何工具（如 `read`/`pwsh`/`ask_user_question`）或缺少白名单工具都 fail-closed。
  - **静态 preset 与 per-Agent 策略**：`requirement-tester` preset 保持不变；策略施加到 **Agent 实例**而不是 preset。子代理不继承父级限制，因此每个隔离 `req-tester` Agent 必须在其自身 scope 上被施加策略（不能只限制父/lead）。
  - **施加时点**（必须覆盖全部路径）：
    - **新建 `req-tester` Agent**：监听 `agent/created`（Agent 发布流程中的 serial 事件；子代理在 setup→enter→announce 之后才提交初始 prompt，故可在首步前收口）——若 state 存在 `status==="active"` 的 `design-isolation` assignment 且处于 `test_design`/左移阶段，则在该 Agent 首步前施加 `restrict`+`guard` 并绑定 `sessionID`；若插件自建 Agent，可在 `CreateAgentOptions.setup` 中首步前 `restrict()`。
    - **preset 恢复/选中**（`agent-preset/selected` / 会话恢复）：若该 Agent 属于当前 active assignment 的绑定会话，重新施加并校验（恢复后 Agent 实例可能重建）。
    - **`open_design_assignment` 时已有存活的 tester**：对已存活且可解析的 `req-tester` Agent 立即施加并校验（若无法解析到 live Agent，仍可先 open，绑定在 tester 首次调用 `req_test_basis` 时完成；但首次调用前必须施加成功，否则拒绝）。
    - **释放**：冻结（`req_artifact(kind=test-plan)` 成功）、`cancel_design_assignment`、`reopen_plan`、`req_change(open)`/`invalidateDownstream` 时调用保存的 disposer（移除 restrict、解除 guard），再用 `getAll(agent)` 校验恢复基线；释放失败或可见集未恢复 → 记录 `exitVerified=false` 与原因，按 `ERR-TEST-035` 提示人工确认，不静默认为已退出隔离。
  - **消息级泄露（`agent-instructions`/skill catalog）**：`restrict` 只影响工具，不隐藏 durable `user/message` 注入的 AGENTS.md 或 skill catalog（`agent-instructions` 等独立 section/消息不随工具受限消失）。基线策略禁止 `agent-instructions` 通过工具扩展，但若必须绝对无实现提示，可作为**增强项**在 `agent.ctx` 注册 `agent/pre-step` waterfall 过滤这些消息（需另行实现与验证，**非前置**，不以此代替工具层策略，也不宣称已默认生效）。
  - **不做读隔离**：Host 没有任何模式限制 `read`，`cwd` 只影响相对路径与写边界；sandbox workspace 路线不可行。隔离只约束**该隔离 assignment Agent 的工具面**（不能读写代码/不能 shell/不能提问/不能委派）与**插件材料通道**（`req_test_basis` 只给设计侧材料），不宣称阻止同机其他会话或其他机制读取 `codeDir`。
- **原机制 B（隔离 sandbox workspace）**：**不可行，删除**。理由：sandbox（`read-only`/`workspace-write`/`danger-full-access`）仅约束文件写效果，`read` 不传 policy、没有任何模式限制读取；`cwd` 不能阻止 `read`/`pwsh` 访问真实 `codeDir`；Windows ACL 也只限制写/删不限制读。因此不以 sandbox workspace 作为隔离机制或备选。
- **插件侧第二道校验（无论 Host 如何都必须做；单一函数，不复制）**：
  ```ts
  // src/test-design-assignment.ts（纯函数 + 由 service 调用工具层策略运行时）
  export async function assertDesignIsolationAssignment(
    state: RequirementState,
    context: ActorContext,
    runtime: IsolationPolicyRuntime,
  ): Promise<TestDesignAssignment>; // 失败抛 [ERR-TEST-033]/[ERR-TEST-034]
  ```
  条件：`context.agent === "req-tester"`；`testDesignIsolation==="enforced"`；stage 为 `test_design`（左移时 `development` 且 `testDesignLeftShift && phase==="design-isolation"`）；`testDesignPhaseFor(state)==="design-isolation"`；`state.testDesignAssignmentId` 指向 `testDesignAssignments` 中 `kind==="design-isolation"` 且 `status==="active"` 的记录；`boundSessionID===context.sessionID` 且 `runtime.resolveAgent(context.sessionID)` 返回 live Agent；该 Agent 上插件策略已施加（guard 在册、restrict 句柄未释放）；`runtime.visibleTools(agent)`（即 `ctx.tools.getAll(agent)`）的集合与 state 中 `toolPolicy` 快照（`inheritedAllow` + `pluginAllow`）**精确一致**；`toolPolicy.policyDigest` 由插件按当前策略与可见集重算并等于 state 记录。任何一项不满足：身份/阶段/会话/live Agent 不匹配 → `ERR-TEST-033`；Host 上下文缺少 `restrict`/`guard`/`getAll`、无法施加策略或可见工具集不符 → `ERR-TEST-034`（fail-closed）。`req_test_basis` 与 `req_artifact(kind="test-plan")` 均先经此函数；`req_artifact` 在 `withState` 锁内再次执行策略可见集校验后才冻结（防并发/中途策略被释放或放宽）。
- **信任边界**：信任来源是 Host 工具注册表的执行层拒绝与可见集校验（`restrict` 屏蔽 + `guard` 拒绝 + `getAll` 结果），插件同时记录 `attestation: "plugin-applied-host-tool-policy"` 明确这是**插件施加的 Host 工具层策略**，**不是 Host 独立签发/可跨进程验证的 assignment 证明**；插件不信任 prompt、角色自述、环境变量或"模型会遵守"；不允许跳过策略施加与可见集校验的"纯提示词隔离"路径。
- **能力探测**：`req_doctor` 输出工具层隔离能力探测结果（`supported`、`missing: ['restrict'|'guard'|'getAll'|'resolveAgent']`、`reason`）；每个 `open_design_assignment` 先探测；每次 `req_test_basis`/`req_artifact(test-plan)` 与 `agent/created` 施加策略时校验可见集。`src/isolation-policy.ts` 定义策略常量、运行时接口与快照/摘要计算（见下）。

```ts
// src/isolation-policy.ts（插件侧工具层策略运行时；service 不直接依赖 Host 对象）
export const ISOLATION_POLICY_VERSION = 1;

export interface IsolationToolPolicy {
  version: number;
  inheritedAllow: string[];   // 当前 Host 继承工具白名单，仅 ["todo"]（新增必须显式逐项，禁止通配）
  pluginAllow: string[];      // ["req_test_basis","req_artifact","todo"]（todo 若为插件注册工具）
  pluginArtifactKinds?: Record<string, string[]>; // { req_artifact: ["test-plan"] }
  knownInheritedBlocked: string[]; // ["read","read_image","write","edit","glob","grep","pwsh","bash","shell","jobs","ask_user_question","subagent"]（审计/断言；实际屏蔽按 allow 交集）
}

export interface ToolPolicySnapshot {
  version: number;
  inheritedAllow: string[];       // 实际保留的继承工具（= 策略 inheritedAllow ∩ 继承可见集）
  inheritedBlocked: string[];     // 实际被屏蔽的继承工具（由 getAll 计算）
  pluginAllow: string[];
  visibleTools: string[];         // 施加后 ctx.tools.getAll(agent) 的结果
  policyDigest: string;           // 插件计算 sha256(stableStringify({version,inheritedAllow,pluginAllow,visibleTools}))；非 Host 签发
  attestation: "plugin-applied-host-tool-policy";
  appliedAt: string;
  applyAt: "agent-created" | "preset-restore" | "open-assignment" | "create-agent-setup";
}

export interface IsolationPolicyRuntime {
  probe(): { supported: boolean; missing: string[]; reason?: string };
  resolveAgent(sessionID: string): unknown | undefined; // live Agent（ctx.agents.get）
  apply(agent: unknown, policy: IsolationToolPolicy): { dispose: () => void; snapshot: ToolPolicySnapshot };
  release(agent: unknown, handle: { dispose: () => void }): { released: boolean; visibleToolsAfter: string[]; reason?: string };
  visibleTools(agent: unknown): string[]; // ctx.tools.getAll(agent)
}

/** 从插件 Host 上下文解析运行时；缺少 restrict/guard/getAll 时 returned.supported=false → 调用方 fail-closed。 */
export function resolveIsolationPolicyRuntime(ctx: unknown): IsolationPolicyRuntime;
```

> 运行时由 `index.js` 从 Host 上下文（`agent.ctx.tools` 与 `ctx.tools`）解析并通过 `call.runtime` 注入 service（`testDesignAction`/`testBasisInput`/`artifactAction` 接受可选 `runtime`）；service 模块不 import Host。`apply` 内部先挂 `guard`（插件工具白名单、单调拒绝）再调 `restrict({allow: inheritedAllow})`，最后用 `getAll(agent)` 校验并生成快照；`dispose` 逆序解除。单元/功能测试使用 fake 运行时（`test/isolation-policy-fake.mjs`），stub 模拟 `restrict`/`guard`/`getAll`：可配置 `supported`/`missing`、apply 抛错、可见集多出 `read` 或缺少白名单、guard 未生效、disposer 释放失败、可见集恢复基线、工具拒绝计数；**真实 Host 端到端验收**（`restrict` schema 隐藏与执行层拒绝、`guard` 拒绝、`getAll` 集合）仍需在运行中的 Host 上验证。

**Host 能力现状与边界（已实测，见 `docs/2026-12-18-host-capability-probe.md`）**

已核实可用（本设计的强制基础）：
1. `agent.ctx.tools.restrict({allow, deny})`：只屏蔽该 Agent 从父/全局继承的工具，`allow` 必须是继承工具名、mask 取交集，dispose 解除；`visible()`/`registered()` 应用屏蔽，模型 schema 隐藏、调用执行层失败。
2. `agent.ctx.tools.guard(fn)`：`tools/pre-execute` 之后的单调拒绝（不能改回允许）；用于插件自身 `req_*` 工具白名单（`restrict` 不影响 scope 自身注册的插件工具）。
3. `ctx.tools.getAll(agent)`：Agent 是 scope key，返回实际可见工具集；AgentLoop 每步据此声明工具。
4. 挂载点：`agent/created`（新 Agent，首步前可收口）、`agent-preset/selected`/恢复、`open_design_assignment` 时对已存活 tester 施加；自建 Agent 可在 `CreateAgentOptions.setup` 首步前 `restrict()`。
5. 消息过滤（增强）：`agent.ctx` 可注册 `agent/pre-step` waterfall，过滤 `agent-instructions`/skill catalog 消息（需另行实现验证，非前置）。

已核实不存在/不可行（本设计不依赖）：
- **无 Host 原生 assignment 对象/API**（无 `openAssignment`/`verifyAssignment`/`closeAssignment`、无 Host 签发策略摘要）；`toolPolicy`/`policyDigest` 由插件计算与记录，`attestation` 标明“插件施加的 Host 工具层策略”。
- **无读隔离/只读 workspace**：sandbox 只约束写效果，`read` 不传 policy，`cwd` 不阻止 `read`/`pwsh` 访问真实 `codeDir`；隔离 sandbox workspace 机制**不可行，已删除**。
- **subagent 无 per-call `toolFilter`**（`toolFilter` 仅用于历史 descriptor 冷恢复，配置会报迁移错误）；子代理不继承父级限制——因此策略必须施加到每个隔离 tester Agent 自身 scope。
- **preset 不能按 assignment 参数化或对运行中 Agent 切换**：`requirement-tester` 保持静态；不新增隔离 preset（不新增角色/preset 约束不变）。
- Host 无按 Agent 卸载 preset 子插件的 API；`agent-instructions`/skill catalog 消息不随工具受限消失（见增强项）。
- 会话离线/崩溃时 `getAll`/`live Agent` 不可得：由 `cancel_design_assignment` 清理，不假定隔离仍生效。

**未来最小 Host 接口（可选增强，非前置；若 Host 后续提供可替换运行时实现）**
1. 在 `SubagentStartRequest`/`subagent` 增加 `toolFilter` 或 `assignmentToolPolicy`，在子 scope 首步前应用（免去插件在 `agent/created` 后施加的时序依赖）。
2. 提供 `open/verify/close` assignment API，`verify` 返回 `{boundSessionID, enforced, kind, policyDigest}`（Host 签发，可跨进程验证）。
3. 若需读隔离：把 `read` 纳入 sandbox 策略（只读隔离根、禁 shell/网络/子代理），并支持按 Agent 关闭 `agent-instructions`/skill catalog。
4. 若需回答者身份证明：Host 用户/会话主体认证（超出当前用户问答词汇，见 J2 设计）。

> 在 Host 工具层不可用（缺少 `restrict`/`guard`/`getAll` 或无法施加）时：`resolveIsolationPolicyRuntime` 返回 `supported:false`，enforced 需求一律 fail-closed（`ERR-TEST-034`）；PR-1 用 fake 运行时完成插件逻辑/状态机/材料/门禁实现与测试，但**真实 Host 的隔离端到端验收（restrict 隐藏与执行层拒绝、guard 拒绝、getAll 可见集、disposer 释放恢复）需在运行中的 Host 上验证**，不得用 fake 运行时通过代替真实隔离验收。
- 会话 id 在工具调用上下文稳定（现 `callContext` 使用 `agent.id`，`index.js:246-259`）；调度为隔离 assignment 的 `req-tester` 会话仍解析为角色 `req-tester`（preset 不变），插件据 `assignmentId` + sessionID 识别而不是靠新 preset；preset 恢复/Agent 实例重建时须重新施加策略并重新校验可见集。

**生命周期与状态机**

```text
req_advance(code_review → test_design)      phase=design-isolation；active assignment = 无；不写冻结
     │ lead: req_test_design(open_design_assignment, reason?)
     │   assertRole([req-lead]) + lead session + enforced + stage/phase 合法 + 无 active assignment
     │   runtime.probe() 可用（有 restrict/guard/getAll，否则 fail-closed ERR-TEST-034）
     │   插件计算 toolPolicy 快照/摘要 → 写入 testDesignAssignments.push(active) + testDesignAssignmentId；事件 assignment.opened
     │   若已有存活且可解析的 tester Agent：立即 apply(agent, policy)（guard+restrict）→ 记录 sessionID/快照/boundAt；事件 assignment.bound
     ▼
active（sessionID 未绑定；等待主控分派 req-tester）
     │ 新建 tester Agent 的 agent/created（首步前）或 preset 恢复：若 active assignment 存在 → apply(agent, policy) 并 getAll 校验
     │ 或隔离会话首次调用 req_test_basis / req_artifact(test-plan)：
     │   若该 Agent 尚未施加策略 → apply 并 getAll 校验；否则校验已施加（guard 在册、restrict 句柄未释放）
     │   getAll 可见集 === 白名单 → 记录 sessionID/visibleTools/policyDigest/boundAt；事件 assignment.bound
     ▼
active & bound（req_test_basis 分页取材料；req_artifact(test-plan) 校验通过）
     │ req_artifact(test-plan) 成功（同一 withState 内）：
     │   锁内重新 load + 复核 getAll 可见集与策略仍生效 + basis 取完 + validateArtifact
     │   → 写冻结字段（FrozenBy="req-tester"、FrozenAssignmentId=assignmentId、...）
     │   → release(agent) 调 disposer（移除 restrict/解除 guard）→ getAll 校验恢复基线 → 记录 closedAt/closedReason="frozen"/exitVerified/exitAt
     │   → phase=test-implementation；事件 test.plan.frozen + test.design.assignment.closed
     ▼
phase=test-implementation（新会话/普通 assignment 的 req-tester 写测试；策略已释放，getAll 恢复基线）
     │ lead: req_test_design(reopen_plan, reason)（仅 test-implementation 或 test_code_review）
     │   旧冻结写入 testPlanReopens；清空冻结字段；phase=design-isolation
     │   runtime.probe → 新建 active assignment（新 assignmentId）；事件 test.plan.reopened + assignment.opened
     ▼
新的 design-isolation assignment（旧 assignment 永久 closed/不可用；旧 Agent 若仍存活不再符合任何 active 绑定）
```

- 例外：`cancel_design_assignment`（lead）：对绑定 Agent 调用 release（disposer 解除 restrict/guard）→ status=`aborted`、记录 `closedAt`/`exitVerified`（释放失败记 `exitVerified=false` 与原因）；`phase` 保持 `design-isolation`，可再 `open_design_assignment`；无冻结写入。用于会话崩溃/失联/策略异常后的清理。
- 崩溃/陈旧 assignment：若 live Agent 不存在、策略句柄已丢失或 `getAll` 可见集与快照不一致（如恢复后未重新施加、guard 缺失），则拒绝 `req_test_basis`/提交（`ERR-TEST-034`/`ERR-TEST-033`），由主控 `cancel_design_assignment` 后重开；不自动假定已隔离；可对 live Agent 重新 apply 并校验后继续（同一 active assignment 内）。
- `req_change(open)`/`invalidateDownstream`：清空 `testDesignPhase`/`testDesignAssignmentId` 并把进行中的 assignment 标记 `aborted`（对绑定 Agent 尽量调用 release/dispose，失败记录但不阻塞 CR；下次进入 `test_design` 重新开始、必须重新 open）；冻结字段一并清空。
- 所有 assignment 记录（含 closed/aborted）保留在 `testDesignAssignments` 供审计；事件 detail 带 `assignmentId/sessionID/kind/policyDigest/attestation/openedAt/boundAt/closedAt/exitVerified`（按阶段）。
- **审计字段**：`assignmentId`、`sessionID`、`toolPolicy`（version/`inheritedAllow`/`inheritedBlocked`/`pluginAllow`/`visibleTools`/`policyDigest`(插件计算)/`attestation`/`applyAt`/`appliedAt`）、`basisHash`、`inputsDigest`、`openedAt`、`boundAt`、`closedAt`、`closedReason`、`exitVerified`。

**fail-closed、人工例外与提示**

- `test_design` 门禁（enforced）同步检查（不调用 Host 运行时，保持 `canAdvance` 纯/同步）：`phase` 必须为 `test-implementation` 且无 `active` 的 design-isolation assignment、冻结字段一致、计划校验通过、TC 映射完整；处于 `design-isolation` 时给 blocker（`ERR-TEST-027` 计划未冻结，并附提示："若当前 Host 未提供工具层隔离原语（restrict/guard/getAll），请升级 DSH Host 或由真人接受 `test-design:isolation-unavailable` 后走显式 legacy 切换"）。
- `req_test_design(open_design_assignment)` 在运行时 `probe` 报缺 `restrict`/`guard`/`getAll` 或无法解析 live Agent 时抛 `[ERR-TEST-034]`，文案含"无法在 Host 工具层施加或校验隔离策略；未降级为提示词隔离；请升级 Host（需提供 agent.ctx.tools.restrict/guard 与 ctx.tools.getAll（或未来最小接口）/ 或由真人显式接受风险"；**state 不变化**。
- 人工例外（唯一降级路径，显式且可审计）：真人 `req_escalate(action="resolve", acceptedItems=["test-design:isolation-unavailable"])` 后，lead 可调用 `req_test_design(action="fallback_legacy_isolation", reason)`：要求 enforced、无有效冻结计划、无 active design assignment、存在已 resolved 且 `acceptedItems` 精确包含 `test-design:isolation-unavailable` 的升级；成功后把 `testDesignIsolation` 置 `"legacy"`、清空 assignment/phase、写 `testDesignIsolationFallback{escalationId,acceptedItem,at,by}` 与事件 `test.design.legacy.fallback`。无该精确接受项或已有冻结计划 → 拒绝 `ERR-TEST-032`。插件不得自动降级，AI 不得自行调用 `fallback_legacy_isolation` 绕过（服务层校验升级记录）。降级后走 §3.6 legacy 行为并在 gate/status 给 warning（明确"隔离未启用，风险由真人接受"）。
- `req_doctor` 报告 Host 工具层隔离能力探测结果（`restrict`/`guard`/`getAll`/`resolveAgent` 是否可用与缺失项）与当前需求的隔离/assignment 状态；不报告“Host 签发的策略证明”（不存在）。

#### 3.1.3 设计侧材料工具 `req_test_basis`

- 工具名：`req_test_basis`（`index.js` 工具定义，描述："取得设计侧测试设计材料（唯一来源）：原始需求、澄清问答、可行性、澄清/设计件、设计条目注册表、设计测试点目录（TDP）、验收口径语义、NFR、契约/UI、约束继承、范围外、技术栈、设计冻结状态。仅 `test_design` 的 `design-isolation` assignment 中的 `req-tester` 会话可用（插件在 Host 工具层以 `restrict`/`guard` 收口：无文件/搜索/shell/写入/提问/子代理）；不含源码/测试代码/git diff/dev-report/agents-guide/证据/test-report/缺陷修复记录/代码目录内容。分页返回，取完全部页面后才能提交 test-plan；交付后材料变化会使已取页面失效。"）。
- schema（`index.js`）：
  ```js
  params({
    requirementId: requirementIdParam,
    part: { type: 'integer', description: '0 起的页码，默认 0；继续取下一页时把它加一（必须是非负整数）' },
    pageChars: { type: 'integer', description: '每页字符数（可选，2000–20000，默认 6000）；同一 requirement/阶段/角色第一次取页后固定，再次变更会被拒绝' },
  })
  ```
- 模块 `src/test-basis.ts`（纯构建，无写盘）：
  ```ts
  export const DEFAULT_BASIS_PAGE_CHARS = 6000;
  export const TEST_BASIS_MIN_PAGE_CHARS = 2000;
  export const TEST_BASIS_MAX_PAGE_CHARS = 20000;
  export interface TestBasisDelivery {
    assignmentId: string; sessionID: string;
    stage: Stage; role: Role; basisHash: string; digest: string; sources: string[];
    pageChars: number; totalParts: number; partsRead: number[];
    firstDeliveredAt: string; lastDeliveredAt: string;
  }
  export interface TestBasisMaterial {
    text: string; sources: string[]; basisHash: string; digest: string;
    catalog: TestDesignPointCatalog;
  }
  export function designBasisInput(state: RequirementState): {
    mode: ExecutionMode; clarificationMarkdown?: string; p1Markdown?: string; p2Markdown?: string; simpleDesignMarkdown?: string;
  };
  export function designBasisDigest(state: RequirementState): string; // sha256(stableStringify({design 文件 sha256, requirement/qa/feasibility sha256, catalogDigest}))
  export function buildTestBasisMaterial(state: RequirementState): TestBasisMaterial;
  export function testBasisBlockers(state: RequirementState, role: Role, assignmentId?: string): string[]; // 材料是否取完、basisHash 是否当前、digest/sources 完整、投递属于当前 design-isolation assignment
  export function testBasisPageCount(text: string, pageChars: number): number;
  ```
- 服务 `src/service/test-basis.ts`：
  ```ts
  export async function testBasisInput(
    controlDir: string,
    context: { agent: string; sessionID: string },
    runtime: IsolationPolicyRuntime | undefined,
    input: { requirementId?: string; part?: number; pageChars?: number },
  ): Promise<string>;
  export function deliverTestBasisRecord(state: RequirementState, delivery: TestBasisDelivery): void; // 只在锁内调用
  ```
- 权限与阶段：先 `assertRole(context, ["req-tester"])`（非 req-tester → `ERR-REV-021`）；再 `assertDesignIsolationAssignment(state, context, runtime)`（§3.1.2：enforced、stage=`test_design` 或左移、phase=`design-isolation`、active assignment kind=`design-isolation`、`boundSessionID` 与 live Agent 匹配、插件策略已施加且 `getAll` 可见工具集与 `toolPolicy` 快照一致；越权/阶段/会话不匹配 → `ERR-REV-021`/`ERR-TEST-033`，Host 工具层不可用/无法施加/可见集不符 → `ERR-TEST-034`）；legacy 状态不提供该工具（`ERR-REV-021`，提示走旧流程；legacy 若仍想启用隔离需由 lead 用 `req_test_design(action="enable_isolation")`，见 §3.6，默认不做）。
- 参数校验（`ERR-REV-020`）：`part` 必须 `Number.isInteger(part) && part >= 0`（**不使用 `Number(input.part) || 0`**，修复 `review-input.ts:613` 的 A5.6 模式）；`pageChars` 若传必须是整数且在 `[2000, 20000]`；先构建材料再算 `parts`/校验 `part < parts.length`（越界拒绝，不污染 `partsRead`）。同一 `(stage, role, assignmentId)` 已有新鲜记录且 `pageChars` 不同 → 拒绝并提示记录的页宽；已有记录 `basisHash`/`digest` 不同（材料已变）→ 重置 `partsRead`（从 part 0 重新开始）。`record` 用 `withState`（不复制 `review-input.ts:536` 的 `withLock`+`saveState` 旁路），锁内重算当前 `basisHash` 与 `digest` 并复核（防 J7/并发）；不一致则返回"材料已变化，请从 part 0 重取"。每次取页写事件 `test.design.basis.page`（detail：`part,totalParts,digest,basisHash,assignmentId,sessionID`）。取页成功后把 `inputsDigest` 更新到当前 active assignment 记录（全部页面取完后即为完整 digest；用于 plan「设计依据」比对与审计）。
- 材料内容（**只含设计侧**，顺序固定，标题带"（插件生成）"以示派生视图；缺失源照常标注"该来源不存在：缺失本身是设计问题"）：
  1. 头部：角色/阶段/assignmentId/需求；硬约束"你没有任何文件、搜索、命令、写入工具；本材料是你唯一信息源；不含源码/测试代码/diff/dev-report/agents-guide/证据/test-report/缺陷记录/代码目录"；取页提示。
  2. `requirement.md`（原始需求）。
  3. `qa.md`（存在时）。
  4. `feasibility.md`（可行性/前置条件）。
  5. 设计件：标准模式 `clarification.md`、`design-p1.md`、`design-p2.md`；简易模式 `design-simple.md`（不列标准模式不存在的文件）。
  6. `设计条目注册表（插件生成）`：`ID | 类型 | 来源 | 章节 | 引用` + 计数 + 注册表 errors（有 error 时 fail-closed：材料构建失败，返回错误让 lead 修设计，不产出可提交材料）。
  7. `设计测试点目录（TDP，插件生成）`：`renderTestPointCatalog(catalog)`（§3.2）+ digest。有 catalog errors 时同样 fail-closed（enforced）；显示为错误而不是省略。
  8. `验收口径语义（插件生成提取）`：`REQ | 判定入口 | 边界条件 | 反证条件 | 阈值归属`（原表照录）。
  9. `NFR（插件生成提取）`：`ID/类别 | 指标 | 目标 | 测量方法 | 适用性`；若 H2 已落地则显示 `NFR-NNN`；否则注明"NFR-ID 尚未引入：按 NFR 行文本+类别+归属追踪"。
  10. `契约与界面元素（插件生成提取）`：IF/FIELD/FRAME/UI 行（含生产端/传输/消费端/映射文件）；`交付文件`（路径/职责/元素）；UI 需求的状态矩阵与元素清单。
  11. `约束继承与新增（插件生成提取）`：约束/分类/来源；**仅**列出设计约束表实际引用的已 resolved 升级的 `acceptedItems`（不包含测试/缺陷阶段的升级，避免泄露实现/缺陷信息）。
  12. `范围外`：clarification §4 / simple-design §3 的条目。
  13. `技术栈`：clarification §技术栈与运行环境（需求提出人确认）或 simple-design §1.1 相关段落原文。
  14. `设计冻结状态`：各设计件 sha256/版本标签与设计评审是否已批准（只读元数据）；`材料摘要` 的 sha256 在取页响应头显示（用于计划「设计依据」声明）。
  15. `重开说明`（仅当 `testPlanReopens` 有最近一条且 phase=design-isolation）：最近一次 reopen 的原因、时间、上一冻结计划版本/哈希；**不提供**旧计划全文或任何实现信息（如需旧计划内容由 lead 在任务说明里提供，但该文字不属于设计材料；测试者不得据此降低设计 oracle）。
- **明确排除**（构建后断言 `NOT_IN_BASIS` 行集，单测逐项断言）：`dev-report.md`、`agents-guide.md`、`AGENTS.md`（代码目录）、`test-report.md`、任何 `evidence/*.log`/`EV-`、`git diff`/`base..HEAD`、`codeDir` 实际文件内容/文件名清单、`state.json`/`events.jsonl` 原文、`test-plan.md` 原文、缺陷记录（steps/expected/actual/fixNote）、评审意见中涉及实现/测试的文本、代码审查材料。文本中只可出现这些词作为"不包含"的说明句，不得出现真实内容（测试用 `doesNotMatch` 校验真实片段）。
- **返回格式**（类似 `reviewInput`）：头部 `[测试设计材料] REQ-ID · test_design(design-isolation) · assignment=ASG-NNN`、页码、全文长度、`材料摘要 sha256=...`、`设计材料基准 basisHash=...`、已取页、缺页提示；取完提示"材料已取完，可以提交 test-plan（提交即冻结并结束本隔离 assignment）"；页体为材料切片。
- **记录与证明**：`state.testBasisDeliveries` 保存完整投递记录（含 `assignmentId`/`sessionID`，见 §3.3.1）；`req_artifact(test-plan)` 与 `test_design` 门禁据此确认"当前 `design-isolation` assignment 的 `req-tester` 已看过当前设计输入的全部页面"（`ERR-TEST-020`/`ERR-REV-020`/`ERR-TEST-033`）。材料内容变化（设计修改/CR）→ `basisHash` 变 → 旧投递失效，必须重新从 part 0 取，旧计划也无法再新增（见 §3.6）。

#### 3.1.4 简报、输入、状态与门禁适配

- `relevantArtifacts`（`src/service/common.ts:303-372`）：
  - `req-tester` 且 enforced 且 `testDesignPhaseFor(state)==="design-isolation"`（`test_design` 或左移的 `development`）：返回 `["- 无文件输入：材料由 req_test_basis 交付（仅设计侧：原始需求、澄清问答、澄清/设计件、设计条目注册表、设计测试点目录、验收口径语义、NFR、契约/UI、约束继承、范围外、技术栈；不含源码/测试代码/diff/dev-report/agents-guide/证据/test-report/缺陷记录）；本 assignment 无文件/搜索/命令工具"]`，**不列任何本地文件路径**。
  - `req-tester` 在 `test-implementation`/`testing`：保留现有文件（clarification/design-simple/design-p1/design-p2/test-plan/test-report），**不加入** `dev-report.md`；`state.json/events.jsonl` 仍只对 `req-lead` 全量列出（`:320-323`）。
- `briefText`（`:374-573`）：
  - 新增判定：`role === "req-tester"` 且 `enforced` 且 `stage === "test_design"`（或左移）时按 `testDesignPhaseFor(state)` 选简报，不再是按角色分支：
    - `design-isolation`：注入 `TEST_DESIGN_ISOLATION_BRIEF`：先调用 `req_test_basis` 取完所有页面；按 TDP 目录设计 TC；每个 TDP ≥1 TC、每个 TC 列出 TDP；正向/反向 oracle 必须可判定（不得"通过/正常/OK"等占位）；证据模式 automated/manual/review；不得读取/引用实现；用 `req_artifact(kind=test-plan)` 提交（会冻结并结束本 assignment）；不可判定设计点反馈主控（**不得**自行提问/发起确认；`ask_user_question` 与 `req_question`/`req_escalate`/`req_scope_confirm` 已被策略拒绝，由主控作为 live root Agent 发起 `userQuestions.ask` 后再投递结果/材料）。该简报**不输出 `代码目录`/`控制目录`/`设计归档`/`分支`/本地文件路径**（`briefText` 在 `isIsolationBrief` 时省略这些行，输入段用"设计材料：通过 req_test_basis 获取（唯一来源）"），并带 `assignmentId`（若有 active assignment；若尚无 assignment，提示主控先 `req_test_design(open_design_assignment)`）与工具白名单/禁止项（继承工具 `restrict` 白名单仅 `todo`；插件工具白名单 `req_test_basis`/`req_artifact(kind=test-plan)`）；同时省略「当前门禁」段与 evidence/缺陷/交付件统计（避免泄露 state/路径/证据信息）。
    - `test-implementation`：注入 `TEST_DESIGN_IMPLEMENTATION_BRIEF`：测试计划已冻结，你只能按冻结计划编写测试代码并在测试名/注释中写 `TC-xxx` 稳定映射；不得修改 `test-plan`（提交会被拒绝）；按 TDP/设计 oracle 断言，不得改成实现现状的断言；不得引用 `dev-report`/实现解释；发现新场景写测试但只在 `testing` 的 `test-report`「实现补充用例」登记（`SUP-NNN`），不得替代冻结 TC；正常工具面、可读代码目录与冻结计划/设计件。
    - `test_code_review`/`testing`：保留现有测试执行/缺陷/报告指令，并加"按冻结计划与 TC-ID 映射执行；报告每个冻结 TC 必须有有效 EV 与证据映射说明"。
  - **删除/改写 `common.ts:463`、`:468` 的"可以先看全部材料"**（I5 核心现状）：改为"测试设计由 `design-isolation` assignment 的 `req-tester` 仅依据设计侧材料完成并已冻结；你只按冻结计划实现与执行，不得以阅读实现或 dev-report 的结果改写设计期望"。
  - `STAGE_BRIEFS`/`STAGE_BRIEFS_SIMPLE` 的 `test_design`（`src/constants.ts:1724`、`:1748`）拆为 `TEST_DESIGN_ISOLATION_BRIEF` 与 `TEST_DESIGN_IMPLEMENTATION_BRIEF`，由 `briefText` 按 `testDesignPhaseFor(state)` 选择（不再按角色选择）。
- `statusText`（`:115`）、banner（`index.js:798-807`）：作者仍为 `req-tester`（`STAGE_META` 不变）；`test_design` 行显示子阶段（`design-isolation`/`test-implementation`）、当前 assignmentId/状态（enforced）与冻结哈希短值/时间；不新增角色/作者切换。
- `allowedArtifacts`（`src/service/clarify.ts:280-306`）：
  - `test_design` enforced：`design-isolation` 阶段返回 `["test-plan"]`；`test-implementation` 阶段返回 `[]`（不接收交付件；测试报告在 `testing` 提交）。legacy 保持 `["test-plan","test-report"]`。
  - `test_code_review` enforced：移除 `test-plan`（返回 `["test-report"]`）；`testing` enforced：移除 `test-plan`（返回 `["test-report","agents-guide"]`）；legacy 不变。改计划走 `req_test_design` 重新计划（§3.3.3）。
- `assertStageAuthor`/`assertRole`（`src/service/common.ts:49-88`）与 `artifactAction`（`clarify.ts:309-335`）：`STAGE_META.test_design.author` 仍是 `req-tester`，`assertRole` 行为不变；**enforced 的 `test-plan` 额外要求**：阶段 `test_design`/`design-isolation` + active `design-isolation` assignment + `assertDesignIsolationAssignment(state, context, runtime)`；普通 `req-tester` assignment（未绑定/非隔离）提交 `test-plan` → `[ERR-TEST-020]`（或 `ERR-TEST-033`，按失败点）；`test_code_review`/`testing` 提交/改 `test-plan` → `allowedArtifacts` 不含 + `ERR-TEST-020`；legacy 保持旧流程（`req-tester` 可提交/重提 `test-plan`）。
- `req_brief`：对 `req-tester` 在 `design-isolation` 阶段返回隔离简报（无本地文件路径 + assignment 信息）；在 `test-implementation`/`testing` 返回普通简报（设计件+冻结 test-plan 文件 + 实现/执行指令 + 不得改计划）；不新增角色分支。
- `appendDelegationHint`（`index.js:708-737`）：保留现有评审/作者提示；新增：当 `role==="req-tester"` 且需求处于 enforced 的 `design-isolation` 阶段时输出 `## 测试设计隔离 assignment（必须遵守）`：
  - 该 assignment 的 `requirement-tester` 会话的工具面由插件在 Host 工具层施加策略（`agent.ctx.tools.restrict({allow:['todo']})` 屏蔽继承的 `read`/`read_image`/`write`/`edit`/`glob`/`grep`/`pwsh`/`bash`/`shell`/`jobs`/`ask_user_question`/`subagent` 等；`agent.ctx.tools.guard` 只放行 `req_test_basis`、`req_artifact(kind=test-plan)`（及 `todo`）；`ctx.tools.getAll(agent)` 校验可见集），无文件/搜索/命令/写入/提问/子代理；prompt 只能含本简报与"先取设计材料再设计"的指令，**不得**加入代码、diff、dev-report、实现摘要、旧计划或构造要点；
  - 主控分派后插件会在 `agent/created`（首步前）、preset 恢复或 `open_design_assignment`（对已存活 tester）施加策略；**插件无法施加 `restrict`/`guard` 或 `getAll` 可见集不符时不要分派**，交由主控升级（`ERR-TEST-034`）；不得要求 tester 调用 `ask_user_question`/`req_question`/`req_escalate`/`req_scope_confirm`（需要真人确认由主控发起）；
  - 取完全部页面后才能 `req_artifact(kind=test-plan)`，提交即冻结并释放策略、关闭该隔离 assignment；冻结后由主控以普通 assignment（正常工具面，建议新会话）重新分派同一 `req-tester` 做测试实现/执行。
  - 普通阶段保留现有提示，不提示新 preset。

### 3.2 设计驱动的测试点目录（TDP）

#### 3.2.1 数据模型（新文件 `src/test-points.ts`）

```ts
import type { ExecutionMode, RequirementState } from "./types.js";
import type { DesignEntryKind, DesignRegistry } from "./design-registry.js";

export type TestDesignPointKind =
  | "acceptance"          // REQ 验收标准（clarification/simple-design 功能需求表）
  | "acceptance-semantics"// 验收口径语义（判定入口/边界条件/反证条件/阈值归属）
  | "contract"            // IF/FIELD/FRAME/UI（契约接线与界面元素）
  | "state-transition"    // 状态迁移/状态矩阵行
  | "error-boundary"      // 接口错误码 + 异常/错误/边界表
  | "nfr"                 // NFR 指标（H2 后 NFR-ID；之前行文本+归属）
  | "delivery-file";      // 设计声明的必需交付文件（MOD 路径/映射文件/交付文件清单）
export const TEST_DESIGN_POINT_KINDS: TestDesignPointKind[] = [
  "acceptance", "acceptance-semantics", "contract", "state-transition",
  "error-boundary", "nfr", "delivery-file",
];
export type EvidenceMode = "automated" | "manual" | "review";
export const TDP_ID_FORMAT = /^TDP-\d{3}$/;

export interface TestDesignPoint {
  id: string;                 // TDP-001（全局唯一，按固定顺序确定性分配）
  kind: TestDesignPointKind;
  sourceEntryIds: string[];   // 指向设计注册表条目 ID（REQ-001/UI-001/IF-001/MOD-001/...）；NFR 回退时可为 []
  nfrId?: string;             // H2 落地后的 NFR-001；未落地时缺省
  nfrLabel?: string;          // 未引入 NFR-ID 时的"类别/指标"文本
  designStatement: string;    // 从设计件抽取的原始陈述（保留来源语义；测试者不得改写其意图）
  observableOracle: string;   // 可观察判定入口（由设计表列确定性拼接）
  boundaryOrNegative: string; // 边界条件/反证条件/失败信号（缺失时为空串并产生 catalog error）
  evidenceMode: EvidenceMode; // 默认 automated；设计明确人工/评审时按启发式降级
  priority: string;           // REQ 优先级或"P2"缺省
  sourceSection: string;      // 如 "clarification.md#§验收口径语义" / "design-p2.md#§3.1 接口契约"
}

export interface TestDesignPointCatalog {
  version: 1;
  mode: ExecutionMode;
  points: TestDesignPoint[];
  errors: string[];
  warnings: string[];
  counts: Record<TestDesignPointKind, number>;
  digest: string; // sha256(stableStringify(points))；不含 digest 自身
}

export interface TestPointBuildInput {
  mode: ExecutionMode;
  clarificationMarkdown?: string;
  p1Markdown?: string;
  p2Markdown?: string;
  simpleDesignMarkdown?: string;
  /** "p1"=只含 clarification+p1 可生成的 TDP；"full"=完整（含 p2/simple）；默认 full */
  scope?: "p1" | "full";
  /** 复用已构建的设计注册表；不传则调用 buildDesignRegistry */
  registry?: DesignRegistry;
  /** H2 落地后传入（来自 NFR 注册表）；未提供时按 NFR 行文本+归属生成 */
  nfrIds?: Array<{ id: string; label: string }>;
}

export function buildTestPointCatalog(input: TestPointBuildInput): TestDesignPointCatalog;
export function renderTestPointCatalog(catalog: TestDesignPointCatalog): string;
export function extractTdpIds(text: string): string[]; // \bTDP-\d{3}\b，去重保序
export function tdpConcreteTokens(point: TestDesignPoint): string[]; // 供覆盖校验：sourceEntryIds + observableOracle 中数字/引号字面量/路径/选择器/错误码/实体 ID
export function designBasisDigest(input: {
  mode: ExecutionMode;
  clarificationMarkdown?: string; p1Markdown?: string; p2Markdown?: string; simpleDesignMarkdown?: string;
}): string;
```

设计约束：
- `TestDesignPoint.id` 为 `TDP-NNN`，**不在** `design-registry.ts` 的 `DESIGN_ID_TOKEN`/`isValidDesignId` 前缀集合内（不干扰注册表/孤儿检查）；`validateTestPlan` 的全局设计 ID 扫描对 `TDP` 无影响（需在 §6 校验用独立 `extractTdpIds`）。不占用 `TP/TC/UI/SUP`。
- 所有生成只读设计 Markdown，不读 `codeDir`、不读 `dev-report`/`test-report`/证据。
- ID 顺序固定：`TEST_DESIGN_POINT_KINDS` 顺序 → 每类内按 source entry 数字序/表行序；同一输入两次构建结果字节一致（测试断言）。
- `digest` = `sha256(stableStringify(points))`；目录摘要和点数写入 state 冻结字段与计划校验。

#### 3.2.2 抽取规则（确定性）

| kind | 来源（设计件章节/表） | 逐项规则 | `observableOracle` | `boundaryOrNegative` | 默认 `evidenceMode`/优先级 |
|---|---|---|---|---|---|
| `acceptance` | 标准：clarification 功能需求表；简易：simple-design 的 REQ 表（与注册表 `REQ` 同源） | 每个 REQ 一行 → 一个 TDP；`designStatement` = 功能描述 + 验收标准原文；验收标准为空/占位 → `ERR-TEST-022` | 验收标准原文（去掉"验收标准："前缀） | 取同 REQ 的验收口径语义"反证条件 + 边界条件"；缺行 → `ERR-TEST-022` | automated / REQ 优先级 |
| `acceptance-semantics` | clarification/simple-design「验收口径语义」表（`REQ｜判定入口｜边界条件｜反证条件｜阈值归属`） | 每个 REQ 一行 → 一个 TDP；四项任一为占位（`无/待定/TBD/视情况/—`）→ `ERR-TEST-022` | `判定入口`（必须含可观察入口；否则 `ERR-TEST-022`） | `边界条件 + 反证条件` 拼接；必须非占位 | automated / 同 REQ |
| `contract` | 标准：design-p2 §3.1 契约表（IF/FIELD/FRAME）+ §3.2 界面元素映射（UI）；简易：simple-design §5.3 契约表 + §11 映射（UI）——即注册表 `CONTRACT_ENTRY_KINDS` 的全部条目 | 每个 IF/FIELD/FRAME/UI 一个 TDP；`designStatement` = 该行全部单元格拼接；UI 行结合澄清元素清单（元素ID/区域/必需元素/状态/操作路径/目标视口）；契约表缺列/ID 重复/端点为空 → 注册表已 error，catalog 同样 error | IF："生产端→传输帧→消费端"三端点 + 接口签名/字段名；FIELD/FRAME：字段名出现在生产端输出与消费端断言；UI：元素选择器/文件/字段/可见与操作路径（来自映射行） | 契约项的反向：端点缺失/字段缺失/元素不可见时断言失败；取同条目 UI/接口的异常或映射行状态；无则写"实现缺失/字段缺失/元素不可见时必须失败" | automated / 该条目的 REQ 或"P2" |
| `state-transition` | 设计件中标题含"状态"的表：P1 状态矩阵（`状态｜事件/触发｜守卫｜下一状态｜动作` 任意列组合）、P2 状态转移细化、simple-design §5.2/§10 状态矩阵（`状态｜触发｜界面表现｜操作｜下一状态`） | 每行一个 TDP；表头需同时含"状态"与（"触发"或"事件"）与（"下一状态"或"状态"）；若标题含"状态"且正文非空但无任何可解析表且不是"无状态/不适用 → 理由" → `ERR-TEST-022`；"无状态"必须写明理由 | 行文本（状态 + 触发 + 下一状态/界面表现） | 终态/迟到/重复/乱序：`在 <状态> 收到非法/迟到/重复/乱序事件不得进入 <下一状态>（必须无操作/保持原状态）`；若行含守卫列取守卫 | automated / 关联 REQ 或"P2" |
| `error-boundary` | 两处：(a) 每个 IF 行在 `错误码` 列声明了具体错误码；(b) P1/P2/simple-design 中表头同时含（"异常"或"错误"或"边界"）与（"触发"或"条件"）与（"预期"或"处理"或"响应"）的表 | (a) 每个 IF 一个 TDP：`designStatement` = 接口 + 错误码列原文；(b) 每行一个 TDP；错误码列是 `无/—` 等占位不生成 (a)；同表重复行按 ID 去重；表畸形 → `ERR-TEST-022` | (a) "输入触发错误条件时返回/抛出 `<错误码>`，退出码/状态码符合声明且不产生副作用"；(b) 行的预期/响应列 | (a) 触发错误码的输入条件（由接口入参约束/错误码描述；缺失时写"错误触发条件未声明"→ `ERR-TEST-022`）；(b) 行的触发/条件列 | automated / 关联 REQ 或"P2" |
| `nfr` | 标准：clarification 非功能指标表；简易：simple-design §6 NFR 与设计响应（与 `validateClarification`/`validateSimpleDesign` 的 `nfrIndicators` 同源） | 每个适用（适用性不以"不适用"开头）且有指标名的行一个 TDP；H2 落地且表中有 `NFR-NNN` 列 → `nfrId`+`sourceEntryIds=[NFR-NNN]`；否则 `sourceEntryIds=[]`、`nfrLabel=<类别>/<指标>`；目标值/测量方法缺失 → `ERR-TEST-022`；零适用 NFR → 合法，不生成（H3） | `目标值 + 测量方法` 拼接，要求可测量/可复现（缺测量方法 → error） | "未达标/无法测量时不得写通过，必须失败或按未覆盖升级（ESC 接受）" | automated；测量方法含 `人工/走查/评审/review/manual` → review/manual；优先级取 NFR 行优先级或"P2" |
| `delivery-file` | 注册表 `files`（MOD 表路径、UI 元素映射表"文件"列、交付文件清单） | 每个必需文件一个 TDP（按规范化路径去重）；`sourceEntryIds` = `file.refs`（如 MOD-001）；`designStatement` = 路径 + 职责 | `codeDir 下 <path> 存在且非空（目录非空）；可被加载/引用（按设计声明）；缺失时断言失败` | "文件缺失或为空时存在性测试必须失败（不得跳过）" | automated / 关联 REQ 或"P2" |

无法生成/迁移策略：
- **enforced**：`catalog.errors` 非空 → 材料构建失败（`req_test_basis` 返回错误，`ERR-TEST-022`）、`validateTestPlan` 追加 error（`ERR-TEST-031` 前缀说明是设计侧问题）；**不产出"无测试点"的可用计划**。设计评审阶段（`validateP2`/`validateSimpleDesign`/`validateP1`）在 enforced 下也调用 `buildTestPointCatalog`，把 catalog errors 作为设计 error（§3.2.4），把问题挡在设计阶段。
- **legacy**：不生成/不校验 TDP，行为同现状（不新增 error/warning）；`req_test_basis` 不开放（§3.1.3）。
- 可选缓存：`state` 不缓存目录内容，只记 `testPlanFrozenCatalogDigest`；`<controlDir>/.requirements/<id>/cache/` 可缓存（OPT-09 落地后）；校验直接重算（纯函数、输入受限，成本可接受）。

#### 3.2.3 测试计划模板与校验改造（enforced）

- TC 表（标准 `TEMPLATES["test-plan"]` 的 `## 4. 测试用例`，`src/constants.ts:921-924`；简易 `TEMPLATES["test-plan-simple"]` 的 `## 4`，`:1021-1024`）改为：
  ```md
  | ID | 对应TP/REQ | 设计测试点 | 正向 oracle | 反向/边界 oracle | 证据模式 | 前置 | 步骤 | 优先级 |
  |---|---|---|---|---|---|---|---|---|
  | TC-001 | TP-001 / REQ-001 | TDP-001, TDP-002 | 输入 5 和 3 返回 2（严格相等） | 输入 "5" 抛出 TypeError 且错误信息含参数名 | automated | 无 | ... | P0 |
  ```
  - 必需列（enforced）：`ID`、`对应TP/REQ`（沿用别名 `对应TP/REQ/FP`）、`设计测试点`、`正向 oracle`、`反向/边界 oracle`、`证据模式`、`前置`、`步骤`、`优先级`。缺列 → `ERR-TEST-026`。`类型` 可保留但非必需。列名别名：`设计测试点/条目`、`TDP`；`正向oracle`/`正向断言`；`反向oracle`/`边界oracle`/`反向/边界oracle`；`证据方式`。表格行数、ID 唯一/格式/关联 TP/REQ/FP/孤儿检查沿用现有逻辑（`src/validation.ts:2639-2690`）。
  - `设计测试点` 列：至少一个 `TDP-NNN`；不接受通配符（`全部|所有|*|TDP-*`）→ `ERR-TEST-023`；每个 TDP 至少被一个 TC 引用（覆盖缺口列 ID，error）；引用不存在的 TDP → 孤儿引用 error；TDP 必须属于当前 catalog（设计变化后旧 TDP 即为孤儿）。
  - `evidenceMode` 归一化：`自动/automated`→`automated`；`人工/manual`→`manual`；`评审/review`→`review`；其他 → `ERR-TEST-024`。
  - 原 `预期` 列不再使用；`validateTestPlan` 对 enforced 计划读取 `正向 oracle`/`反向/边界 oracle` 进行强 oracle 校验（§3.2.5）；若 TC 同时带旧的 `预期` 列，忽略之（不参与判定）。
  - `证据模式` 与 TDP 默认模式：若 TC 映射的 TDP 中存在 `manual|review`，允许 TC 用 automated（前提 oracle 通过强校验），但该 TDP 至少有一个 TC 使用其声明的证据模式；若 TC 用 manual/review，该 TC 必须列进测试报告的「未覆盖/未自动化条目」并获真人 `acceptedItems` 接受（`validateTestReport` enforced 强制，不依赖风险关键词）。
  - §6「设计条目覆盖矩阵」保持现有 REQ/FP/TP/MOD/IF/WB/DTC/契约/UI 全覆盖（仍强制）；模板注释补充"语义级验收由 §4「设计测试点」列与 TDP 目录保证；§6 只证明条目被触达"。§7 存在性/负向、§11 契约接线不变。
  - 新增计划 §1「独立设计」强制声明（enforced）：
    ```
    - 设计依据：设计件版本与 sha256 前缀（clarification/design-p1/design-p2 或 design-simple）
    - 设计测试点目录摘要：sha256=<catalog.digest 前 16 位>
    - 设计侧材料摘要：sha256=<req_test_basis 取页头显示的材料摘要（前 16 位）>
    ```
    校验：`材料摘要` 必须与 `state.testBasisDeliveries` 中当前 `basisHash` 新鲜、且 `assignmentId === testPlanFrozenAssignmentId`（无冻结时即当前 active `design-isolation` assignment）的投递记录 `digest` 一致；`TDP 目录摘要` 必须与当前重算的 `catalog.digest` 一致；缺失/不一致 → `ERR-TEST-021`。设计件变化导致 basisHash/catalog digest 变 → `ERR-TEST-031`（提示重新设计）。
- 覆盖缺口与空泛覆盖口径（可机械校验）：
  1. `missingTdp = catalog.points.filter(p => !coveredByAnyTc.has(p.id))` → 非空即 `ERR-TEST-023`（列出 TDP ID、kind、sourceEntryIds）。
  2. 每个 TC 必须至少列 1 个 TDP（enforced），否则 `ERR-TEST-023`。
  3. 对每个 TC 映射的每一个 TDP 计算 `mentions(tcRowText, tdp)`：`tcRowText` = `步骤 + 正向 oracle + 反向/边界 oracle`（去掉 `设计测试点` 列本身）；命中条件 = TDP 的任一 `sourceEntryId` 作为精确 token 出现，**或** `tdpConcreteTokens(tdp)`（`observableOracle` 中提取的数字、引号字面量、路径/路由/选择器、错误码/状态码、实体 ID）中任一 token 作为精确 token 出现。若 TC 映射 ≥2 个 TDP 且存在某个 TDP 未命中 → `ERR-TEST-025`（"空泛覆盖多个设计测试点"）。
  4. 若两个 TC 的 `(步骤, 正向 oracle, 反向/边界 oracle)` 归一化后完全相同，且它们的 TDP 集合不相等 → 后出现的 TC 报 `ERR-TEST-025`（复制空泛 TC 覆盖不同 TDP）。
  5. `>3` 个 TDP 的 TC 同样走第 3 条（不允许靠全集通配）。
- 存在性/负向 TDP 的负向 oracle 必填失败信号：`contract`/`delivery-file`/`error-boundary`/`state-transition` 以及 TDP.kind 为上述的 TC，`反向/边界 oracle` 必须含失败/缺失信号词（`失败|报错|抛|throw|reject|404|400|403|500|不存在|缺失|不可见|未找到|不包含|拒绝|无效|非法|error|exit\s*[1-9]|不通过|count=0`），否则 `ERR-TEST-024`。

#### 3.2.4 可测性评审（设计阶段）

- 新增 checklist（`src/constants.ts` 的 `CHECKLISTS`）：
  - `CL-17`（clarification）：验收标准与验收口径语义逐条可观察、可判定（能写出具体 oracle 与反证/边界）；不可判定项在澄清评审阻断或升级，不流向设计与测试；澄清件应能确定性生成验收类 TDP（无生成错误）。
  - `P1-14`（design-p1）：每个 REQ/FP/TP 与状态/异常/边界可观察、可判定（可写出正向与反向 oracle）；状态迁移/异常边界表可被确定性解析为 TDP；不可测项在评审阻断或升级。
  - `P2-14`（design-p2）：全部 IF/FIELD/FRAME/UI/MOD 交付文件可观察、可验证（契约端点、映射文件、存在性判定明确）；能确定性生成 contract/error-boundary/state-transition/delivery-file TDP 且无错误。
  - `SM-15`（simple-design）：同 P1-14/P2-14 的简易合并口径。
- 模板补一句（clarification §验收口径语义、P1 状态/异常章、P2 §3.1/§3.2、simple-design §5.2/§5.3/§10/§11）："设计条目须可观察、可判定，并能确定性生成设计测试点目录（TDP）；不可判定项须在评审阻断或升级，不得留给测试依据实现补全。"
- 校验（enforced 才生效）：`validateClarification(markdown, state?)`、`validateP1(markdown, clarification, state)`、`validateP2(markdown, p1, clarification, state)`、`validateSimpleDesign(markdown, state)` 在返回前调用 `buildTestPointCatalog({..., scope: "p1"|"full"})`，把 `catalog.errors` 以 `ERR-TEST-022` error 追加；`scope` 不足导致的缺失不报（P1 阶段不要求 P2 的 contract 类）。`validateClarification` 增加可选 `state` 参数以读取 `testDesignIsolation`（旧调用不传 → legacy，行为不变）。这些错误只补 error、不改既有 error 文案顺序（追加在末尾），并有 `data.testPointCatalog` 供测试/评审材料用。
- 设计评审材料（`req_review_input`）在 `design_p2_review`/`simple_review`/`design_p1_review` 追加"设计测试点目录（TDP）预览与 digest"（enforced 时），评审按 P2-14/P1-14/SM-15 核对；不可判定项 reviewer 提 major/blocker；需要豁免走 `req_escalate`（记录 acceptedItems 指向设计条目/问题）。

#### 3.2.5 强 oracle 校验（新文件 `src/oracle-validate.ts`）

```ts
export type OracleKind = "positive" | "negative";
export interface OracleCheck { ok: boolean; errors: string[]; warnings: string[]; }
export function validateOracle(
  text: string,
  options: { kind: OracleKind; evidenceMode: EvidenceMode; label: string }, // label 如 "TC-003 正向 oracle"
): OracleCheck;
export function isPlaceholderOracle(text: string): boolean;
export function hasConcreteAnchor(text: string): boolean;
export const ORACLE_PLACEHOLDER_LEXICON: string[];
export const ORACLE_ANCHOR_PATTERNS: RegExp[];
export const ORACLE_PREDICATE_PATTERN: RegExp;
export const ORACLE_FAILURE_SIGNAL_PATTERN: RegExp;
```

规则（按顺序，error 带 `[ERR-TEST-024]` 与可操作建议）：
1. 归一化：去首尾空白，统一全角标点/大小写，去 Markdown 强调符；空 → error（"oracle 为空"）。
2. 占位/空泛：`isPlaceholderOracle`：整串（去标点/空白）属于词表 `{通过, 正常, 正确, 成功, 可用, 工作, 已实现, 完成, 验证, 验证通过, 测试通过, 符合预期, 结果正确, 无异常, 无错误, 正常返回, 功能正常, 满足要求, 达标, ok, okay, pass, passed, success, works, working, done, tbd, todo, n/a, 无, 待定, —, -}`，或由词表词以 `、/，,;；` 连接的组合。命中 → error（"oracle 为占位/空泛表达，请写具体可观察结果"）。
3. automated 模式：
   - `hasConcreteAnchor`：文本含以下之一（`ORACLE_ANCHOR_PATTERNS`）：数字或比较符（`\d`、`= <> <= >= !=`、`±`、`%`、`ms`、`px`）；引号字面量（`"..."`/`'...'`/`` `...` ``/`“...”`/`「...」`）；文件/路径/路由/选择器（`src/…`、`test/…`、`.js/.ts/.json/.css/.html/.md`、`/api/…`、`#id`、`.class`、`GET `/`POST `）；实体/错误/证据 ID（`REQ/FP/TP/MOD/IF/FIELD/FRAME/UI/WB/DTC/TDP/TC/SUP/NFR/ERR/EV/ESC-…`）；异常/状态字面量（`TypeError`/`Error`/`throw`/`reject`/`status=NNN`/`HTTP NNN`/`exit=0/非 0`/`true`/`false`/`null`/`undefined`/`[]`/`{}`）。
   - `ORACLE_PREDICATE_PATTERN`：含可观察谓词（`返回|抛出|输出|显示|隐藏|渲染|写入|创建|删除|更新|调用|触发|跳转|包含|不包含|不含|存在|不存在|等于|大于|小于|匹配|满足|为|得到|记录|发送|接收|响应|报错|失败|拒绝|接受|退出码|状态为|变为|保持|断言|可见|不可见|可点击|returns|throws|renders|accepts|rejects`）。
   - 必须同时满足（锚点 + 谓词）；否则 error：`缺少可观察判定：请写具体值/状态/元素/路由/文件/行为/错误码/边界条件之一（当前：<text>）`。
4. negative 模式：在 2/3 基础上还要求 `ORACLE_FAILURE_SIGNAL_PATTERN`（`失败|报错|抛|throw|reject|404|400|403|500|不存在|缺失|不可见|未找到|不包含|拒绝|无效|非法|error|exit\s*[1-9]|不通过|count=0`）命中，否则 error："反向/边界 oracle 必须写清实现缺失或非法输入时的失败信号（断言会失败/抛错/返回错误码）"。
5. `manual`/`review` 模式：仍需非占位，且必须含观察流程（`观察|走查|检查|截图|人工|评审|复核|记录|确认` + 对象）且长度 ≥ 8；不强制锚点，但缺锚点给 warning（"人工证据请写明观察对象与判定标准，以便评审复核"）。人工/评审 TC 必须在报告「未覆盖/未自动化条目」获真人接受（§3.4）。
6. 弱 oracle warning（不 error，供 TS-23/TR-08 人工评审）：只断言文件存在（含"存在/存在性/文件"且无行为谓词）；断言私有实现（`内部函数|实现细节|调用次数|源码包含|grep`）；只断言调用（`调用了|called` 无返回值/状态）；这些在 error 无锚点时已拦截，剩余给 warning 提示"No/弱 oracle 需评审确认"。
7. 边界：该模块是启发式，不追求捕获所有语义弱断言；TS-23/TR-08 评审与高风险需求的抽样 mutation（I8，人工/后续，不在本 PR 强制）兜底。

### 3.3 测试计划冻结与测试实现分离

#### 3.3.1 state 字段（`src/types.ts` 的 `RequirementState`）

```ts
export type TestDesignIsolation = "enforced" | "legacy";
export type TestDesignPhase = "design-isolation" | "test-implementation";

export interface AssignmentToolPolicySnapshot {
  version: number;             // ISOLATION_POLICY_VERSION
  inheritedAllow: string[];    // 实际保留的继承工具（当前 ["todo"]）
  inheritedBlocked: string[];  // 实际被 restrict 屏蔽的继承工具（由 getAll 计算；含 read/read_image/write/edit/glob/grep/pwsh/bash/shell/jobs/ask_user_question/subagent 等）
  pluginAllow: string[];       // ["req_test_basis","req_artifact","todo"]（todo 若为插件注册工具）
  visibleTools: string[];      // 绑定/apply 后 ctx.tools.getAll(agent) 的结果（apply 前为策略定义预期集）；绑定后须与 inheritedAllow + pluginAllow 精确一致
  policyDigest: string;        // 插件计算 sha256(stableStringify({version,inheritedAllow,pluginAllow,visibleTools}))；非 Host 签发；绑定/重新 apply 时更新
  attestation: "plugin-applied-host-tool-policy"; // 明确非 Host 签发证明；无 Host 原生 assignment API
  applyAt: "agent-created" | "preset-restore" | "open-assignment" | "create-agent-setup";
  appliedAt: string;
  baselineVisibleTools?: string[]; // 释放策略后 restore 校验的可见基线（可选，用于 exitVerified）
}

export interface TestDesignAssignment {
  assignmentId: string;        // ASG-NNN（不属于交付件实体命名空间）
  requirementId: string;
  kind: "design-isolation" | "test-implementation";
  stage: Stage;
  role: "req-tester";
  preset: "requirement-tester";
  toolPolicy: AssignmentToolPolicySnapshot; // 插件施加/计算的快照（不假装 Host 签发）
  basisHash: string;           // 打开时设计材料基准 designBasisDigest(state)
  inputsDigest?: string;       // req_test_basis 取完后的材料摘要（assignment 级）
  status: "active" | "closed" | "aborted";
  openedBy: string;
  openedAt: string;
  sessionID?: string;          // 绑定会话（agent/created 或首次 req_test_basis 时校验 live Agent 与 getAll 后记录）
  boundAt?: string;
  strategyAppliedAt?: string;  // 对该 Agent 成功 apply(restrict+guard) 的时间
  lastActivityAt?: string;
  closedAt?: string;
  closedReason?: "frozen" | "reopened" | "cancelled" | "error";
  exitVerified?: boolean;      // release disposer 成功且 getAll 恢复基线（或取消时记录释放失败原因）
  exitAt?: string;
}

export interface TestPlanReopen {
  at: string;
  by: string;                  // actor（agent/session 标识）
  reason: string;
  previousFrozenHash: string;
  previousVersion: number;
  previousAssignmentId?: string;
  newAssignmentId?: string;
}

export interface TestBasisDelivery {
  assignmentId: string;
  sessionID: string;
  stage: Stage;
  role: Role;                  // 恒为 "req-tester"
  basisHash: string;
  digest: string;
  sources: string[];
  pageChars: number;
  totalParts: number;
  partsRead: number[];
  firstDeliveredAt: string;
  lastDeliveredAt: string;
}

export interface TestDesignIsolationFallback {
  escalationId: string;
  acceptedItem: "test-design:isolation-unavailable";
  at: string;
  by: string;
}

// RequirementState 追加（全部可选；缺失 = legacy）：
testDesignIsolation?: TestDesignIsolation;
testDesignPhase?: TestDesignPhase;
testDesignAssignmentId?: string; // 指向 testDesignAssignments 中当前 active 的 design-isolation assignment；无 active 时为 undefined
testDesignAssignments?: TestDesignAssignment[]; // 全部历史（含 closed/aborted）
testPlanFrozenHash?: string;
testPlanFrozenAt?: string;
testPlanFrozenBy?: Role;         // 恒为 "req-tester"
testPlanFrozenAssignmentId?: string; // 冻结时的 design-isolation assignment
testPlanFrozenVersion?: number;
testPlanFrozenBasisHash?: string;
testPlanFrozenCatalogDigest?: string;
testPlanFrozenTdpIds?: string[];
testPlanFrozenTcIds?: string[];
testPlanReopens?: TestPlanReopen[];
testBasisDeliveries?: TestBasisDelivery[];
testDesignIsolationFallback?: TestDesignIsolationFallback;
testDesignLeftShift?: boolean;   // 可选左移（§3.7），缺省 false
```

- 旧 state 缺失这些字段 → `testDesignIsolation` 视为 `"legacy"`（不改 schemaVersion；字段全可选，向后兼容；若 OPT-05 迁移框架已落地，在 `normalizeState` 中补默认值，不改变磁盘上已有值）。`testDesignIsolationFallback` 仅由真人接受的 `fallback_legacy_isolation` 写入。
- `createRequirementState`（`src/store.ts:228`）增加可选入参 `testDesignIsolation?: TestDesignIsolation`，缺省从插件配置 `CONFIG_DEFAULTS.testDesignIsolation = "enforced"`（非法配置值在 `req_create`/`config` 层报 `ERR-CFG-020`）；新需求写入 `testDesignIsolation: "enforced"`（legacy 只允许显式配置、测试夹具显式传参或真人接受的 fallback）。`req_create` 不暴露让 AI 降级的开关；配置变更只影响新需求，不改在途需求。
- 设置/清除时点：

| 事件 | testDesignIsolation | testDesignPhase / assignment | 冻结字段 | 记录/说明 |
|---|---|---|---|---|
| 创建新需求 | `"enforced"`（或 config `"legacy"`） | 未设置（进入 test_design 时设 `design-isolation`） | 无 | legacy 行为不变 |
| `req_advance` `code_review → test_design`（enforced） | 不变 | 置 `"design-isolation"`；清空 `testDesignAssignmentId`（无 active assignment）；若此前因左移已有与当前 basis/hash 一致的冻结，则保持 `"test-implementation"` | 如无有效冻结则清空 | 事件 `test.design.phase.started { phase:"design-isolation" }` |
| `req_test_design(open_design_assignment)`（enforced，design-isolation） | 不变 | 新建 `TestDesignAssignment{kind:"design-isolation",status:"active",toolPolicy(插件快照/摘要),...}`（运行时 `probe` 可用才写入），`testDesignAssignmentId=assignmentId`；若已有存活可解析的 tester Agent 则当场 apply（guard+restrict）并记录会话/边界 | 不变 | 事件 `test.design.assignment.opened`（必要时 `test.design.assignment.bound`）；无 `restrict`/`guard`/`getAll` 或无法施加 → `ERR-TEST-034`，不写 |
| 隔离会话绑定（`agent/created` 首步前 / preset 恢复 / 隔离会话首次调用 `req_test_basis` 或 `req_artifact`） | 不变 | 对 live Agent apply（guard+restrict）→ `getAll` 可见集精确等于白名单 → 记录 `sessionID`/`boundAt`/`toolPolicy.visibleTools`/`policyDigest`/`strategyAppliedAt`（status 仍 active）；同一 assignment 只绑定一个会话，其它会话拒绝 | 不变 | 事件 `test.design.assignment.bound`；无法施加/可见集不符 → `ERR-TEST-034`，不记录绑定 |
| `req_artifact(kind=test-plan)` 成功（enforced，design-isolation，锁内策略可见集校验通过） | 不变 | 置 `"test-implementation"`；assignment status=`closed`、closedReason=`frozen`、closedAt、exitVerified/exitAt（release disposer + `getAll` 恢复基线校验）；**清空 `testDesignAssignmentId`**（无 active assignment） | 写 `testPlanFrozenHash=sha256(content)`、`FrozenAt`、`FrozenBy="req-tester"`、`FrozenAssignmentId=关闭的 assignmentId`、`FrozenVersion=artifacts["test-plan"].version`、`FrozenBasisHash`、`FrozenCatalogDigest`、`FrozenTdpIds`、`FrozenTcIds` | 事件 `test.plan.frozen` + `test.design.assignment.closed`；**提交即冻结并释放策略、退出隔离**（同一 withState 内） |
| `req_test_design(reopen_plan)`（enforced，test-implementation 或 test_code_review） | 不变 | 置 `"design-isolation"`；stage 若在 `test_code_review` 则回到 `test_design`；清空当前冻结字段（旧值写入 `testPlanReopens`）；运行时 `probe` 可用则写新 `design-isolation` assignment（新 assignmentId，旧记录保留 closed/aborted；新 toolPolicy 快照由插件计算），`testDesignAssignmentId=新 assignmentId` | 清空 | 事件 `test.plan.reopened` + `test.design.assignment.opened`；旧 `test_code_review` 评审因 plan hash 变化而失效（`currentReviewHash`）；工具层不可用 → fail-closed，state 不变 |
| `req_test_design(cancel_design_assignment)`（lead） | 不变 | 对绑定 Agent 调用 release（disposer 释放 restrict/guard，`getAll` 校验恢复；失败记 `exitVerified=false` 与原因）；assignment → `aborted`、closedAt/exitVerified；清空 `testDesignAssignmentId`；phase 不变 | 不变 | 事件 `test.design.assignment.closed {reason:"cancelled"}` |
| `req_change(open)` / `invalidateDownstream` | 不变 | 清空 phase/`testDesignAssignmentId`；若存在 active assignment 标记 `aborted`（对绑定 Agent 尽量 release disposer，失败记录） | 清空 | 下游 `test-plan`/`test-report` 被删除（`ga.ts:71-85`），冻结随之失效 |
| `req_test_design(fallback_legacy_isolation)`（真人已接受） | 置 `"legacy"` | 清空 phase/assignment | 不变 | 写 `testDesignIsolationFallback`；事件 `test.design.legacy.fallback` |
| `req_artifact(test-plan)` 失败/被拒 | 不变 | 不变 | 不变 | 无写入 |
| legacy 状态 | 缺省/`"legacy"` | 不设（`testDesignPhaseFor` 推断） | 不写 | 行为同现状 |

- 冻结校验统一函数（`src/test-design-state.ts`，新文件；放 store 之外避免循环依赖，纯函数 + 读取）：
  ```ts
  export function frozenPlanBlockers(state: RequirementState): string[];
  // enforced：testDesignPhase==="test-implementation"；无 active design-isolation assignment；
  // testPlanFrozenHash 存在；sha256(当前 test-plan 内容)=FrozenHash；
  // artifacts["test-plan"]?.sha256===FrozenHash；FrozenVersion===artifacts version；
  // FrozenBy==="req-tester"；FrozenAssignmentId 存在于历史且 closedReason==="frozen"/exitVerified；
  // designBasisDigest(state)===FrozenBasisHash；catalog.digest===FrozenCatalogDigest；
  // 当前 plan TC 集合与 FrozenTcIds 一致、TDP 集合与 FrozenTdpIds 一致；
  // 否则 [ERR-TEST-027]/[ERR-TEST-028]/[ERR-TEST-031]/[ERR-TEST-035]
  export function designIsolationAssignmentBlockers(state: RequirementState): string[]; // 同步：phase/assignment 一致性、计划未冻结提示、工具层策略不可用提示
  export function activeAssignment(state: RequirementState): TestDesignAssignment | undefined;
  export function frozenTcsFor(state: RequirementState, planMarkdown: string): string[];
  ```
  所有门禁/服务/校验共用这些函数（不在多处重复比较逻辑）；Host 工具层策略的施加/可见集校验/释放只在 `agent/created`（或 preset 恢复）、`open_design_assignment`（对已存活 tester）、`req_test_basis`/`req_artifact(test-plan)` 提交（service 层）中调用，`canAdvance` 保持同步纯函数，依据 state 中记录的 assignment/freeze 审计字段判断。
- 模块边界与依赖方向：`types.ts`（类型）← `constants.ts`（纯 helper/常量）← `test-design-state.ts`（纯 state 校验）← `test-design-assignment.ts`（assignment 纯逻辑 + 调工具层策略运行时接口）← `service/*`（编排/withState）← `index.js`（运行时解析/注入/工具定义）。`isolation-policy.ts` 只依赖 `types.ts`，不依赖 service/store；service 通过参数接收 `IsolationPolicyRuntime`。

#### 3.3.2 流程与门禁

- **design-isolation 阶段（enforced）**：
  - `req_brief` 给 `req-tester` 返回隔离简报（assignment 信息 + 无文件输入；§3.1.4）。主控先 `req_test_design(open_design_assignment)` 拿到 assignmentId，再分派 `req-tester` 的隔离 assignment 会话；插件在 `agent/created`（首步前）或该会话首次调用时对其施加 `restrict`+`guard` 并用 `getAll` 校验。
  - 只有绑定到该 active `design-isolation` assignment 且插件策略已施加、`getAll(agent)` 可见工具集与 `toolPolicy` 快照一致的 `req-tester` 会话可调用 `req_test_basis` 与 `req_artifact(kind="test-plan")`；普通 `req-tester` assignment（未绑定/非隔离）调用被拒（`ERR-TEST-033`/`ERR-REV-021`），提交 test-plan 被拒（`ERR-TEST-020`/`ERR-TEST-033`）。
  - `req_artifact(kind="test-plan")` 前置：`testDesignPhaseFor === "design-isolation"`、active `design-isolation` assignment、`assertDesignIsolationAssignment`（含策略可见集校验）、`testBasisBlockers` 为空（材料取完且新鲜；`ERR-TEST-020`/`ERR-REV-020`）、`validateArtifact("test-plan")` 无 error；**在 withState 锁内重新 load、重算 basis、再校验策略可见集与快照，然后冻结**（防并发/计划在校验后被改/策略中途被释放，J7）。
  - 成功后设置 §3.3.1 冻结字段、`testDesignPhase="test-implementation"`、关闭 assignment（release disposer + `getAll` 恢复基线校验 + 记录 exitVerified）、返回文案明确："测试计划已冻结（vN, sha256=…，assignment=ASG-…，冻结者=req-tester），已释放隔离策略并退出隔离 assignment 进入测试实现阶段；测试实现者不得修改计划，新增场景写入 test-report「实现补充用例」；请主控以普通 assignment 重新分派 req-tester 完成测试实现"。
  - **拒绝**：未绑定隔离 assignment 的 `req-tester` 提交 test-plan → `ERR-TEST-020`（"当前 test_design 为 design-isolation 阶段，仅绑定到隔离 assignment 的 req-tester 会话可提交 test-plan"）/`ERR-TEST-033`（普通 `req-tester` 但未绑定/非隔离 assignment、session 不匹配）；在 `test-implementation` 再提交 → `ERR-TEST-020`（"计划已冻结，如需修改请主控 req_test_design(reopen_plan)"）；legacy 状态下 `req-tester` 可按旧流程提交（不改旧行为）。
- **test-implementation 阶段（enforced）**：
  - 由主控以普通 assignment 重新分派 `req-tester`（正常工具面）；它可以读 `codeDir`、冻结 `test-plan`、设计件，写测试代码并准备执行。
  - `req_artifact` 在 `test_design` 不接收任何交付件（`allowedArtifacts` 返回 `[]`，错误说明"测试实现阶段不接收交付件；测试报告在 testing 提交；计划修改需重新计划"）；`test-plan` 不可由 `req-tester` 改（冻结哈希 + 提交拒绝）。
  - 测试实现完成度由插件自动判定（不要求额外"完成"提交）：`test_design` 门禁要求（enforced）：
    1. `testDesignPhaseFor === "test-implementation"`（仍在 design-isolation 时阻塞"计划未冻结"`ERR-TEST-027`）；
    2. 无 active `design-isolation` assignment（未关闭 assignment → `ERR-TEST-035`）；
    3. `frozenPlanBlockers` 为空；
    4. `validateArtifact("test-plan")` 无 error（含 basis/TDP/oracle）；
    5. `testTcMappingBlockers(state)` 无 error：`scanTestTcMapping(codeDir, FrozenTcIds)` 每个冻结 TC 至少映射一个测试、无孤儿 TC 引用、无"一个测试条目多 TC"、扫描未截断；
    6. 设计材料未变（basisHash 与冻结一致）。
  - `req_advance` 从 `test_design` 到 `test_code_review` 走 `canAdvance`（以上全部为 blocker）；`advance()`（`review.ts:573-615`）在 target=`test_code_review` 时同时重算 `testCodeFingerprint`（现有 `:604-606`）。
- **test_code_review**：
  - `reviewSubmit`（`review.ts:189-202`）前置：`frozenPlanBlockers` 为空（`ERR-TEST-027/028`）、`validateArtifact("test-plan")` 无 error、`testTcMappingBlockers` 无 error；否则拒绝提交。
  - `canAdvance("test_code_review")`：`frozenPlanBlockers` 为空 + `reviewGate`（评审哈希 `currentReviewHash` 已含 test-plan 内容哈希，计划变化自动使批准失效）。
- **testing**：
  - `canAdvance("testing")` 继续校验 `test-report`（经 `validateTestReport`，其中调用冻结一致性与 `testCaseEvidenceBlockers`）；enforced 额外要求 `frozenPlanBlockers` 为空（`ERR-TEST-028`：`test-plan` 被修改/冻结不一致）；`test-plan` 不能被 tester 在 testing 重新提交（`allowedArtifacts` 移除 `test-plan`，需要改计划走 `req_test_design` 重新计划；若已进入 testing，见 §3.3.3 限制）。
  - NFR 证据门禁（H1）继续在其自己的实现中执行，本设计只把 nfr TDP 的 TC 证据类型要求接到 `testCaseEvidenceBlockers`（§3.4）。
- **ga_analysis / ga**：`validateTestReport` 复用同一函数（已有 `gates.ts:520-525`），冻结一致性继续检查（若 `test-plan` 不在下游被删除）；GA 文档测试结论用 `validateTestReport(...).data.finalVerdict`（与 TODO 40 对齐，不再用全文正则）。

#### 3.3.3 测试计划变更（重新进入 design-isolation）

- **发起**：仅 `req-lead` 调用 `req_test_design`（schema 见 §3.3.4），`action="reopen_plan"`，必填 `reason`（≥4 字符）。允许 state：`enforced`、stage `test_design` 且 `testDesignPhaseFor==="test-implementation"`，或 stage `test_code_review`；`design-isolation` 阶段不允许 reopen（尚无冻结/应先 cancel/open）；`testing` 及之后不允许（新场景走补充用例；若必须改冻结 TC，则走 `req_change` 重新走设计/开发/测试全流程，或由真人升级接受风险）。legacy 状态：`ERR-TEST-032`（旧流程直接重提 test-plan）。
- **效果**：先探测 Host 工具层能力（`runtime.probe`，缺 `restrict`/`guard`/`getAll` 或无法施加 → `ERR-TEST-034`，state 不变，不丢冻结）；stage 设为 `test_design`（若在 `test_code_review`）；`testDesignPhase="design-isolation"`；清空冻结字段并推入 `testPlanReopens`（含 previousFrozenHash/previousVersion/previousAssignmentId）；新建 `design-isolation` assignment（新 `assignmentId`；旧 assignment 记录保持 closed/aborted；`toolPolicy` 快照与摘要由插件按策略计算），记录 `newAssignmentId`；事件 `test.plan.reopened` + `test.design.assignment.opened`；旧 `test_code_review` 评审记录保留（审计），但因 plan 哈希变化，`reviewGate` 的 `currentReviewHash` 不匹配 → 需要重新提交评审；`testBasisDeliveries` 若 basisHash 仍新鲜可复用（设计未变），否则需重新取材料（新 assignmentId 下投递记录必须属于新 assignment，旧页需重取或按新 assignment 重新记录，**不沿用旧 assignment 的 partsRead 作为新 assignment 的完整投递**）。
- **重新批准要求**：新隔离 assignment 中的 `req-tester`（插件在 `agent/created`/首次调用时对其施加 `restrict`+`guard`、校验 `getAll` 可见集）重新在 design-isolation 阶段提交 `test-plan`（重新取完设计材料 + 校验 + 冻结 + 释放策略并关闭新 assignment）；然后主控重新分派普通 `test-implementation` assignment，`req_advance` 测试设计 → `test_code_review` 需要 tester 已按新计划更新测试代码且 TC 映射完整（`test_design` 门禁）；test_code_review 必须在新计划哈希上重新评审批准。**不允许** lead 直接让 tester 覆盖 `test-plan`；`req_artifact(test-plan)` 非 design-isolation assignment/阶段一律拒（`ERR-TEST-020`/`ERR-TEST-033`）。
- **设计变化联动**：设计相关交付件变化必走 `req_change(open)`（`ga.ts:87-155`）→ `invalidateDownstream` 清 test-plan/test-report/reviews 与冻结字段、清 assignment/phase（并关闭 active assignment）→ 重新设计评审 → 开发 → code_review → 进入 `test_design` 新 `design-isolation`；若有人绕过变更直接改设计磁盘文件，`designBasisDigest` 变化使 `frozenPlanBlockers` 报 `ERR-TEST-031`，`test_design`/`test_code_review`/`testing` 门禁阻断，必须重新计划（或走 CR）。
- **在途兼容**：legacy 状态无冻结字段；若 legacy 需求在执行中被 lead 调 `req_test_design`，仅提供 `enable_isolation`（可选动作：把 `testDesignIsolation` 置 enforced，仅当设计已冻结且当前没有 test-plan；若已有旧计划则拒绝并提示通过 CR/重走），默认不做；启用后进入 test_design 仍需 open design-isolation assignment。

#### 3.3.4 新工具 `req_test_design`

`index.js` 工具定义（仅 `req-lead` 可调用，服务层 `assertRole`+`assertLeadSession`）：
```js
tool({
  toolName: 'req_test_design',
  description: '测试设计 assignment 与计划管理（仅主控）：open_design_assignment=在 test_design 的 design-isolation 阶段为 req-tester 打开隔离 assignment（插件在 Host 工具层用 agent.ctx.tools.restrict 屏蔽继承工具 + agent.ctx.tools.guard 拒绝非白名单插件工具，并用 ctx.tools.getAll(agent) 校验可见工具集；Host 缺少 restrict/guard/getAll 或无法施加/校验时 fail-closed ERR-TEST-034；返回 assignmentId/工具策略快照（插件计算，非 Host 签发证明），主控据此分派 req-tester 子代理，插件在 agent/created 首步前施加策略）；cancel_design_assignment=关闭/中止当前隔离 assignment（释放 restrict/guard disposer；会话失联/策略异常）；reopen_plan=重新打开已冻结测试计划的 design-isolation 阶段（仅 test-implementation/test_code_review；reason 必填；清空冻结字段、记录 testPlanReopens、新建隔离 assignment，旧 test_code_review 批准因计划哈希变化自动失效）；enable_isolation=把旧需求切到隔离模式（可选，设计已冻结且无旧 test-plan 时；已有旧计划请走 req_change）；fallback_legacy_isolation=仅在真人 req_escalate 已接受 acceptedItems=["test-design:isolation-unavailable"] 后，把该需求显式切为 legacy（可审计，禁止 AI 自行降级）。',
  parameters: params({
    requirementId: requirementIdParam,
    action: enumOf(['open_design_assignment', 'cancel_design_assignment', 'reopen_plan', 'enable_isolation', 'fallback_legacy_isolation'], '动作'),
    reason: str('原因（reopen_plan/cancel/fallback 必填，≥4 字符；open/enable 可选）'),
    assignmentId: str('可选：cancel_design_assignment 指定 assignment（缺省当前 active）；必须与 state 中记录一致'),
  }, ['action']),
  run: (args, call) => service.testDesignAction(call.controlDir, call.service, { ...args, runtime: call.runtime }),
})
```
服务 `src/service/test-design.ts`（新文件；`src/service/index.ts` 导出）：
```ts
export async function testDesignAction(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: {
    requirementId?: string;
    action: "open_design_assignment" | "cancel_design_assignment" | "reopen_plan" | "enable_isolation" | "fallback_legacy_isolation";
    reason?: string;
    assignmentId?: string;
    runtime?: IsolationPolicyRuntime;
  },
): Promise<string>;
```
- 公共校验：`assertRole(context, [ROLE.lead])`、`assertLeadSession`、`resolveRequirementId`、`withState` 内复核状态；`reason` 长度（≥4 字符，按 action 要求）；`runtime` 缺失/`probe` 不支持（缺 `restrict`/`guard`/`getAll`）→ `ERR-TEST-034`（fail-closed，不写 state）。
- `open_design_assignment`：校验 enforced、stage `test_design` 且 `phase==="design-isolation"`（左移时 `development`）、无 active assignment（否则 `ERR-TEST-035`）、当前无冻结 test-plan；插件生成 `assignmentId=ASG-NNN`（下一个序号）；`runtime.probe()` 可用后，`withState` 写入 `TestDesignAssignment{status:"active",toolPolicy:插件计算的初始策略快照（policyDigest 由插件计算、attestation:"plugin-applied-host-tool-policy"）,basisHash:designBasisDigest(state),...}`、`testDesignAssignmentId=assignmentId`、事件 `test.design.assignment.opened`；若已有存活且可解析的 tester Agent，立即 `runtime.apply(agent, policy)`（guard+restrict）并 `getAll` 校验后记录会话/可见集/`boundAt`，否则绑定在 `agent/created` 或首次调用时完成；返回 assignmentId + 策略（继承 allow/blocked、插件 allow）+ 分派说明（brief 需由主控用 `req_brief` 取，prompt 只含简报）。apply 失败或 `getAll` 可见集不符 → `ERR-TEST-034`，不写 state（若已部分施加则调用 disposer 补偿）。
- `cancel_design_assignment`：要求 active `design-isolation` assignment（`assignmentId` 若传必须匹配）、`reason` 必填（≥4 字符）；对绑定 Agent 调用 `runtime.release(agent, handle)`（disposer 解除 restrict/guard，`getAll` 校验恢复基线；失败或解析不到 Agent 时记录 `exitVerified=false` 与原因，仍标记 `aborted` 以防状态卡死，并在返回/事件中明确"需人工确认策略已释放"）；清空 `testDesignAssignmentId`、更新记录、事件、返回。
- `reopen_plan`：校验 enforced、阶段（§3.3.3）、reason 必填、无 active assignment（此时应无 active，因为冻结后已清空；若异常存在 active → `ERR-TEST-035`，要求先 `cancel_design_assignment`）；`runtime.probe` 可用后，在 `withState` 锁内复核（phase=test-implementation 或 test_code_review、无 active、冻结存在、reason）后清冻结、写 reopens、phase=design-isolation、写新 assignment 与 `testDesignAssignmentId`；若锁内复核失败或写盘后补偿发现问题，将该 assignment 标记 `aborted`/释放已施加策略并抛错，旧冻结保留。旧 `test_code_review` 评审失效由哈希变化保证。
- `enable_isolation`：校验 stage 为 `clarification` 之后且设计已评审通过（`design_p2_review`/`simple_review` 已批准或当前阶段在 `development` 及以后）、尚无 `test-plan` 交付件、当前无 open findings；设置 `testDesignIsolation="enforced"`；若 stage 在 `test_design` 之后则后续走到 test_design 按 enforced 走；否则拒绝。
- `fallback_legacy_isolation`：校验 enforced、phase 为 `design-isolation`（或尚未进入 test_design 且无冻结 plan）、无冻结 test-plan、无 active assignment（若有须先 cancel）、存在已 resolved 的 escalation 且其 `acceptedItems` 精确包含 `test-design:isolation-unavailable`（复用 `escalationAcceptsText`/结构化接受匹配；不按风险关键词）；设置 `testDesignIsolation="legacy"`、清 phase/assignment、写 `testDesignIsolationFallback`、事件 `test.design.legacy.fallback`；返回 legacy warning 说明。
- 错误码：`ERR-TEST-032`、`ERR-TEST-034`、`ERR-TEST-035`、`ERR-CFG-020`（`req_test_design` 自身）；提交 test-plan 的越权仍用 `ERR-TEST-020`/`ERR-TEST-033`。

#### 3.3.5 测试代码不是交付件，但必须按冻结计划实现；实现补充用例

- 测试代码本身不通过 `req_artifact` 提交（仍由 git 提交 + `test_code_review` 检视），但其实现必须符合冻结计划：TC-ID 映射（§3.4）+ TR-08 评审 + TR-09 映射完整。
- **补充用例**（append-only）仅在 `testing` 阶段的 `test-report` 新增章节 `## 12. 实现补充用例`：
  ```
  | 补充ID | 来源/触发原因 | 补充内容 | 关联设计条目/测试点 | 执行结果 | 证据 |
  |---|---|---|---|---|---|
  | SUP-001 | 执行中发现 REQ-001 边界未覆盖（计划遗漏） | 输入 0 与 -0 返回 0 且符号保留 | TDP-003 / REQ-001 | 通过 | EV-005 |
  ```
  - ID `SUP-NNN`（3 位，唯一，递增，不能是 TC-/EV-）；字段：来源/触发原因（非占位）、补充内容、关联设计条目/测试点（至少一个已存在的 REQ/FP/TP/MOD/IF/FIELD/FRAME/UI/TDP）、执行结果（通过/失败/未执行；未执行须关联已接受 ESC）、证据（通过须有效 EV，按 §3.4 映射规则；证据映射说明规则同样适用）。
  - 不得替代/删除/弱化冻结 TC：`validateTestReport` 仍按冻结计划的全部 TC 要求结果与有效 EV（`SUP` 不能填入冻结 TC 的替代结果）；`SUP` 不参与冻结 TC 覆盖统计（只作为新增覆盖记录，可在报告说明"补充覆盖 TDP-xxx"）；若 `SUP` 声称覆盖 TDP 但冻结 TC 缺该 TDP，冻结计划校验仍报缺口（计划冻结后不可补覆盖）。
  - 与缺陷联动：补充用例暴露的缺陷仍按 `req_defect` 记录与修复/回归；补充用例并入长期测试集，后续评审/回归可引用（I7）。
  - 未来（TODO 17）报告自动渲染时该章节可由 state 渲染并带内容摘要；本设计只定义格式与校验，模板/校验先行。

### 3.4 TC 身份贯穿测试代码与执行证据

#### 3.4.1 唯一身份与映射约定

- 冻结计划中的 TC-ID 集合（`testPlanFrozenTcIds`）= 测试实现的唯一权威身份。计划中的 TC 表（`ID | ...`）是来源；补充用例 `SUP-NNN` 是新增身份，不进入冻结集。
- 测试代码必须使用稳定映射约定（满足任一即可，推荐测试名/describe 名）：
  - 测试标题/名称含 `TC-xxx`：`test("TC-001 输入 5 和 3 返回 2", ...)`、`it("TC-002 ...")`、`describe("TC-003 ...", ...)`、`t.Run("TC-004 ...", ...)`、`@DisplayName("TC-005 ...")`；
  - 或测试函数名含：`test_tc_001_...`（pytest，允许 `_` 分隔）、`TestTC001`（Go）；
  - 或测试声明紧邻的注释/标记：`// TC-006`、`# TC-007`（Gherkin：`@TC-008`）。
  - 模板/简报/AGENTS 模板补充约定说明；项目可选维护 `test/tc-map.json`（结构 `{ "TC-001": ["tests/x.test.js::name"] }`），扫描器优先使用它（如存在）并与扫描结果交叉校验（不一致 → error）。
- 精确匹配：`tcIdMatches(text, tcId)` 使用 token 边界正则（`(?<![A-Za-z0-9])TC-001(?!\d)`），`TC-0010` 不匹配 `TC-001`（E4）。

#### 3.4.2 测试代码扫描器（新文件 `src/test-tc-map.ts`）

```ts
export interface TcMapLocation { file: string; line: number; entry: string; }
export interface TcMapEntry { tcId: string; locations: TcMapLocation[]; }
export interface TcMappingResult {
  entries: TcMapEntry[];
  errors: string[];   // [ERR-EVID-023]
  warnings: string[];
  filesScanned: number;
  truncated: boolean;
}
export function scanTestTcMapping(codeDir: string, frozenTcIds: string[]): TcMappingResult;
export function testTcMappingBlockers(state: RequirementState, options?: { tcIds?: string[] }): string[];
export function tcIdMatches(text: string, tcId: string): boolean; // 共享精确匹配（同时供 test-evidence/targetCovers 修复使用）
```

实现要点：
- 文件发现：从 `codeDir` 遍历（`node:fs`），跳过 `node_modules`、`.git`、`dist`、`out`、`build`、`coverage`、`test-results`、`vendor`、`.venv`、`.rust`、`.toolchain`、`__pycache__`、`playwright-report`、`evidence`、`.requirements`、`.next`、`target` 等（复用 `src/deliverables.ts`/`src/review-scope.ts` 的排除概念；不新增重复清单可导出常量）；测试文件判定：路径含 `test/`、`tests/`、`__tests__/`、`spec/` 片段，或文件名匹配 `*.test.*`、`*.spec.*`、`test_*.py`、`*_test.py`、`*_test.go`、`*Test.java`、`*Tests.cs`、`*.feature`；扩展名限文本类（js/ts/mjs/cjs/jsx/tsx/py/go/java/cs/rb/php/feature）。
- 读取限制：单文件 ≤ 1 MiB；最多 2000 个文件、总 20 MB；超限 → `truncated=true` + error（fail-closed：`ERR-EVID-023` "测试文件扫描截断，无法确认 TC 映射完整"）。
- 提取：每行匹配 `\bTC-\d{3}\b`（要求 `TDP`/`SUP` 不匹配；`TC-` 前后不能接字母数字/下划线/`-`）；
  - 若该行/前 5 行内有测试声明（JS/TS：`test|it|specify` 带标题、`describe`；Python：`def test_...`；Go：`func Test...`；Java/C#：`@Test`/`[Test]` + 方法名；Gherkin：`Scenario:`/`@TC-...`），把 `entry` 记为最近的测试声明名（若无测试级声明则取最近的 `describe` 名/文件 basename + 行号）；
  - 若 TC 出现在注释行（`//`、`#`、`/*`、`*`、`@`、`<!--`），向后查找最近 5 行内的测试声明作为 `entry`，没有则 `entry = comment@line`。
- 结果与校验（enforced）：
  - 每个 `frozenTcIds` 至少有一个 location → 缺失 `ERR-EVID-023`（列出 TC ID 与约定）。
  - 任意 location 的 TC ID 不在冻结集（且不是 `SUP-NNN`… 扫描只管 TC）→ 孤儿 `ERR-EVID-023`（若引用未来/已删除 TC：必须删除或重新计划）。
  - 同一 `(file, entry)` 映射到不同 TC ID → `ERR-EVID-023`（一个测试条目只能有一个主 TC；需要多 TC 拆成多条断言/子测试并分别命名）。
  - 同一 TC 多个测试条目合法（聚合断言）。
  - 可选 `tc-map.json` 存在：其声明的 TC→条目必须都能在扫描结果中找到且没有扫描外 TC；矛盾 → error。
  - legacy：缺失/孤儿只 warning，不阻断（保持旧夹具通过）；`tc-map.json` 不强制。

#### 3.4.3 证据映射（新文件 `src/test-evidence.ts`）

```ts
export type TcFinal = "pass" | "fail" | "not-run-accepted" | "invalid";
export interface TcEvidenceVerdict { tcId: string; final: TcFinal; evidenceIds: string[]; reasons: string[]; }
export interface TestCaseEvidenceInput {
  state: RequirementState;
  reportMarkdown: string;
  frozenTcIds: string[];
  currentFingerprint: string | undefined;
  enforced: boolean;
  /** 冻结计划中每个 TC 的证据模式（来自 test-plan 解析/冻结快照）；缺省 automated */
  evidenceModes?: Record<string, EvidenceMode>;
  /** 冻结计划中每个 TC 映射到的 TDP kinds（用于 nfr 规则）；缺省从 catalog/plan 传入 */
  tdpKindsByTc?: Record<string, TestDesignPointKind[]>;
}
export function testCaseEvidenceBlockers(input: TestCaseEvidenceInput): {
  errors: string[]; warnings: string[]; verdicts: TcEvidenceVerdict[];
  finalVerdict: "pass" | "fail";
};
export function evidenceMapsTc(ev: Evidence, tcId: string): "structured-pass" | "structured-fail" | "structured-other" | "unmapped";
export function parseReportEvidenceCell(cell: string): { evIds: string[]; mappingNote: string };
```

校验规则（每冻结 TC）：
1. 报告必须存在该 TC 的「用例结果」行和「计划 vs 实际执行」行（现有检查保留，结果枚举：通过/失败/未执行；`executionOutcome` 严格解析，`未通过`/`不通过` 不视为通过）。
2. **最终状态三选一**（I1）：
   - `pass`：实际结果=通过，且证据有效；
   - `fail`：实际结果=失败 → error 阻断（`ERR-EVID-022`/现有"未通过"）；
   - `not-run-accepted`：实际结果=未执行，且在「未覆盖/未自动化条目」/该行 `升级ID` 关联已 resolved 且 `acceptedItems` 精确接受该 TC（沿用 `checkAcceptedEscalation`/`escalationAcceptsText`；TODO 35 修精确匹配）；否则 error（`ERR-TEST-008` 现有文案 + `[ERR-EVID-021]` 说明）。
   - 其他/未知 → error。
3. 证据有效性（每个声称 pass 的 TC，`证据ID` 解析为 `EV-\d{3}` 列表；可多 EV，如功能性 EV + smoke EV）：
   - `证据ID` 为空或只有编号无映射信息且无结构化结果 → 规则 4/5；先要求至少一个 EV。
   - 逐 EV：必须存在于 `state.evidence`（不存在 `ERR-EVID-020`）；`baseline===true` 拒（基线与变更后证据混用）；`exitCode!==0` 拒；`fingerprint !== currentFingerprint` 拒（旧代码证据）；`kind` 必须属于可作 TC 证据的集合 `functional|test|unit|targeted|smoke|nfr`（`build`/`lint` 不可作为 TC 执行证据，`ERR-EVID-020`）。
   - 若 TC 映射的 TDP 含 `nfr` kind：要求至少一个 `kind==="nfr"` 的有效 EV（或该 TC 在「未覆盖/未自动化条目」获真人接受手动/评审证据）；否则 `ERR-EVID-020`（"NFR 测试点缺 nfr 证据"）。非 nfr TC 把 nfr EV 当唯一证据 → warning/（enforced error 仅当 evidenceMode=automated 且无其他行为 EV）。
4. **映射**（`evidenceMapsTc`，结构化优先）：
   - 若 EV 有 `parsedSummary`（OPT-07）：`reliable===false` → `ERR-EVID-004`（复用 OPT-07 口径）；`parsedSummary.cases` 用 `tcIdMatches(case.id/name/file, tc)` 匹配：
     - 存在匹配且全部 `status==="passed"` → `structured-pass`；
     - 匹配中存在 `failed`/`skipped` → `structured-fail`/`structured-other`；报告称 pass → `ERR-EVID-022`（与 OPT-07 一致）；
     - 无匹配 → `unmapped`，走规则 5。
   - 无 `parsedSummary`（或格式 `none`）→ 走规则 5。
5. **人工证据映射说明**（legacy 兼容 + OPT-07 未覆盖时）：
   - 「计划 vs 实际执行」新增列 `证据映射/说明`（`证据ID` 列仍只放 EV 编号）；当 EV 无法结构化映射到该 TC 时，必须在该列写明测试名/断言及其与 TC 的对应（非占位，≥8 字符，且含具体测试名或断言描述），例如 `tests/add.test.js > "returns 2 for 5-3" 断言 === 2（对应 TC-001 正向 oracle）`。缺失 → enforced error `ERR-EVID-021`；legacy warning（现有 EV 格式检查保留）。
   - 同一条 EV 可被多个 TC 共享（同一 functional EV），前提是每个 TC 都有各自结构化匹配或人工映射说明；"只填同一个 EV 编号"不算映射（I1）。
   - `evidenceMode === "manual"|"review"` 的冻结 TC（来自计划解析）：必须出现在「未覆盖/未自动化条目」且有已 resolved + acceptedItems 接受该 TC 的升级（即使报告正文不含风险关键词）；否则 error `ERR-TEST-008`/`ERR-EVID-021`。
   - 存在性/负向 TC：其证据映射说明或结构化 case 名必须能体现"实现缺失时失败"的断言（`存在/不存在/缺失/抛错/404/失败` 等，与计划负向 oracle 呼应）；评审 TR-08 核对。legacy 不强制。
6. **最终结论**（替换 `validation.ts:3218-3220` 的 `/PASS|通过/`）：
   - 报告 `## 最终结论` 只允许严格枚举：`PASS` 或 `通过` → pass；`FAIL`/`不通过`/`未通过`/`失败` → fail；其余/混合/否定表达（如"未通过"中含"通过"）→ 解析为 fail 且 `ERR-TEST-030`（不能按子串判通过）。
   - 计算 `finalVerdict`：所有冻结 TC `pass`（或无未接受的 fail/not-run）且无 open 缺陷且补充用例通过/已接受且 NFR 结果无失败（H1 独立校验通过）→ pass；否则 fail。报告结论与计算不一致 → `ERR-TEST-030`（例如写 PASS 但有未执行未接受 TC）。testing 门禁要求 `finalVerdict==="pass"`（现有 validateArtifact errors 阻断）。
   - `validateTestReport` 的 `data` 增加 `{ finalVerdict, verdicts, frozenTcIds }`，供 `gates.ts`/`ga.ts`（TODO 40）复用，不再全文正则。
7. **补充用例校验**（§3.3.5）：`SUP-NNN` 格式/唯一/非占位/关联存在/结果与 EV（按 3/4/5 同规则，但映射可由 SUP 行 `证据` + 说明列）；不得出现冻结 TC 被删除/替换（冻结 TC 的完整性由 1/2 保证）。

与 OPT-07 的接口衔接（不重写适配器）：
- 读取字段：`Evidence.parsedSummary{reliable, cases[{id,name,file,status}], counts...}`、`Evidence.parsedPath`；`evidenceFormat(s)` 配置决定 `parsedSummary` 是否存在；`reliable===false` → 复用 `ERR-EVID-004`。
- `mapCasesToTestCases(parsed, tcIds)` 的匹配从"子串"改为 `tcIdMatches`（精确 token），并把结果用于 `evidenceMapsTc`；`evidenceMapsTc` 不自行再实现一套匹配。
- 结构化结果与报告矛盾沿用 `ERR-EVID-002`；重跑/flaky 字段（`attempt/rerunReason/rerunCategory/flaky`）仍由 OPT-07 校验（`ERR-EVID-003`/`ERR-TEST-011`），本模块不重复。
- 证据新鲜度：ED 指纹比较仍用 `codeFingerprint`/`testCodeFingerprint` 现有口径；`Evidence` 的 `scope/targets` 对 targeted 证据的目标匹配由 TODO 12/34 负责，此处 `tcIdMatches` 复用同一精确规则。

#### 3.4.4 存在性/负向与 red-green（与 I7/第 12 项联动）

- 计划层：存在性/负向 TDP（`contract`/`delivery-file`/`error-boundary`）的 TC `反向/边界 oracle` 必须写失败信号（§3.2.5/§3.2.3）；`test-plan` §7 保持全部存在性条目有 TC。
- 代码层：TR-08 要求测试对"实现缺失"确实会失败（不能 catch 全部异常/只断言文件存在而不断言行为）；测试代码可用 import 失败/断言不存在/错误码断言等方式；`test-tc-map` 确保这些 TC 有身份。
- 缺陷层：I7 red-green 链的 pre-fix 失败证据走现有 `req_defect`/`req_verify`；本方案提供的是"同一 TC 身份"（缺陷 `linkedCase` 含 TC-ID；缺陷 targeted 证据经 `tcIdMatches` 与结构化结果匹配，E4 修复复用），不重做缺陷链（I7 由 TODO 第 12/14/15/34 项承接）。
- 报告层：存在性/负向 TC 的有效 EV 与人工映射按 §3.4.3 统一校验；未自动化走 acceptedItems。

### 3.5 评审、检查项、模板、指令与文档

#### 3.5.1 CHECKLISTS 新增与范围

| 清单 | 新增项 | 内容（写入 `src/constants.ts` 的 `CHECKLISTS`） |
|---|---|---|
| `clarification` | **CL-17** | 验收标准与验收口径语义逐条可观察、可判定（能写出具体 oracle 与反证/边界）；不可判定项在澄清评审阻断或升级，不流向设计/测试；澄清件可确定性生成验收类 TDP 且无生成错误 |
| `design-p1` | **P1-14** | 每个 REQ/FP/TP 与状态/异常/边界可观察、可判定（可写出正向与反向 oracle）；状态迁移/异常边界表可被确定性解析为 TDP；不可测项在评审阻断或升级 |
| `design-p2` | **P2-14** | 全部 IF/FIELD/FRAME/UI/MOD 交付文件可观察、可验证（契约端点/映射文件/存在性判定明确）；可确定性生成 contract/error-boundary/state-transition/delivery-file TDP 且无错误 |
| `simple-design` | **SM-15** | 同 P1-14/P2-14 的简易合并口径：设计条目可观察、可判定，可生成 TDP 且无错误；不可测项在简易评审阻断或升级 |
| `test` | **TS-23** | 测试设计由 `design-isolation` assignment 中的 `req-tester` 仅依据设计侧材料（`req_test_basis` 已取完全部页面，材料摘要与 TDP 目录摘要写入计划）形成：每个 TDP 至少一个 TC、每个 TC 列出 TDP，正向/反向/边界 oracle 具体可判定（非占位/非空泛/非实现镜像），TC 依据设计陈述而非实现文件/函数名/内部结构；隔离 assignment 已由插件在 Host 工具层强制收口（`agent.ctx.tools.restrict` 屏蔽继承工具 + `guard` 拒绝非白名单插件工具 + `getAll(agent)` 校验可见工具集；无文件/搜索/shell/写入/提问/子代理，`toolPolicy` 快照由插件计算并标注非 Host 签发证明），计划由该隔离 assignment 提交并冻结 |
| `test` | **TS-24** | 测试计划冻结与实现分离：冻结后的 test-plan 未被测试实现者修改（当前哈希=冻结哈希）；测试实现按冻结计划执行，测试代码含 TC-ID 稳定映射并覆盖全部冻结 TC；新场景只通过 test-report「实现补充用例」（`SUP-NNN` append-only，含来源/关联/结果/证据）追加，不替代/删除/弱化冻结 TC；报告每个冻结 TC 有有效 EV 与证据映射；隔离策略已释放（disposer 生效、`getAll` 恢复基线）、隔离 assignment 已关闭、实现 assignment 为普通 `req-tester` |
| `test-code-review` | **TR-08** | 测试代码忠实实现冻结测试计划与设计 oracle：逐 TC 断言正向与反向/边界 oracle 且强度不弱于计划（无实现镜像、无恒真/仅调用/仅存在弱断言、无删除/跳过冻结 TC）；未依据实现现状降低设计期望；实现补充用例已标注且规范 |
| `test-code-review` | **TR-09** | TC 身份映射完整：每个冻结 TC 至少映射一个测试（测试名/注释/describe 含 `TC-ID`），无孤儿 TC 引用、无一个测试条目映射多个 TC；映射与测试报告/结构化结果一致；测试未引用不存在的 TC |

范围文字同步（必须一次改全，避免漂移）：
- `CL-01..CL-17`、`P1-01..P1-14`、`P2-01..P2-14`、`SM-01..SM-15`、`TS-01..TS-24`、`TR-01..TR-09`、`CR-01..CR-18`（CR 不变）。
- 同步点（当前代码）：
  1. `src/constants.ts`：`CHECKLISTS`（`:1402-1527`）、`TEMPLATES`（test-plan/test-plan-simple/test-report，及 P1/P2/simple/clarification 可测性注释）、`TEST_THINKING_FRAMEWORK_BRIEF` 范围（`:1690`）、`STAGE_BRIEFS`/`STAGE_BRIEFS_SIMPLE`（`:1699-1748`，`test_design` 拆为 design-isolation/test-implementation 两份、`test_code_review` 范围、design/simple/clarification 评审项）、`ROLE_TOOLCHAIN`（`:1566`，`req-tester` 可补 `req_test_basis` 说明但**不新增角色键**）、`ROLE`/`ROLE_LABEL`（`:13-39`，**不变**）、`STAGE_META.test_design`（**不变**）、新增 `testDesignIsolationEnforced`/`testDesignPhaseFor`/`TEST_DESIGN_ISOLATION_TOOL_POLICY`（**不新增作者切换函数**）。
  2. `src/service/common.ts`：`briefText`（指令与检查清单范围、`relevantArtifacts` 隔离分支、删"可以先看全部材料"、隔离简报省略本地路径）、`statusText`（子阶段/assignment/冻结展示）；`assertStageAuthor` 不改。
  3. `roles.js`：**不新增 role/persona**；更新 `req-tester` persona 与 `req-code-reviewer`/`req-clarifier`/`req-designer-p1`/`req-designer-p2`/`req-quality-reviewer`/`req-reviewer-p1`/`req-reviewer-p2` persona 中的检查项范围与新增项（`roles.js:122-129`、`:168`、`:220`、CL/P1/P2/SM/TS/TR 编号范围）；不新增角色组导出。
  4. `scripts/gen-patch.mjs`/`cordis.patch.yml`：**不改**（preset 数、preset 清单、capability profile 全部不变）；测试断言无新 preset、preset 数=`ROLES.length`。
  5. `index.js`：工具定义（新增 `req_test_basis`、`req_test_design`；`req_artifact`/`req_brief`/`req_review_input`/`req_review_submit` 描述与参数更新）、工具层策略运行时解析与注入（`call.runtime`；在 `agent/created`、preset 恢复、`open_design_assignment` 路径施加 `restrict`+`guard` 并保存 disposer）、`appendDelegationHint`（隔离 assignment 分支）、banner（`:798-807` 展示子阶段/assignment）、评审材料提示；`ROLE_IDS` 不变；`req_doctor` 输出工具层隔离能力探测（`restrict`/`guard`/`getAll` 可用性）。
  6. `README.md`、`docs/SPEC.md`：新增章节（隔离 assignment 流程、`req_test_basis`/`req_test_design` 工具、TDP/oracle/冻结/TC 映射/补充用例协议、Host 工具层限制（无原生 assignment API/无读隔离，隔离为插件施加的 Host 工具层策略）与 fail-closed、检查项范围、错误码、兼容策略）。
  7. `docs/2026-12-18-plugin-optimization-design.md`：不改（是已冻结设计）；本设计只引用其 OPT 接口。
  8. 若 OPT-03（`spec/` 单一来源）先落地：以上 1/2/3/6 改为修改 `spec/` 并重生成（`{{checklistRange:TS}}` 自动变 `TS-01..TS-24` 等）；`validateSpec` 拒绝硬编码旧范围。PR 说明里给出两种路径的改点。

#### 3.5.2 评审材料（`src/service/review-input.ts`）

- `test_code_review` 材料新增（按顺序）：
  1. 头部材料清单补："冻结测试计划（含 `sha256`/冻结时间/冻结者=req-tester/冻结 assignment 与材料摘要）、设计测试点目录（TDP，摘要）、TDP→TC 覆盖与 TC-ID 映射"；阶段边界说明保持"只含本阶段及之前"。
  2. `冻结测试计划` 段：被评审交付件（`test-plan`）已在 `stageSources`（`:74-78`）中；在标题行显示 `冻结哈希、冻结版本、冻结时间、冻结者（req-tester）、冻结 assignmentId、材料摘要`；若 `frozenPlanBlockers` 非空，材料中显式列出 blocker（评审失败依据）。
  3. `设计测试点目录（TDP）` 段：`renderTestPointCatalog(catalog)` + digest；注明只来自设计件。
  4. `TDP→TC 覆盖与 TC-ID 映射` 段：表格 `TC | TDP | 证据模式 | 测试位置（file::entry，来自 scanTestTcMapping）| 备注`（缺失/孤儿映射列出；供 TR-08/TR-09）。
  5. 既有测试源码 diff、排除清单、产品源码改动路径保持（`review-scope.ts` 口径不变）。
  6. **不包含**：`dev-report.md`、`agents-guide.md`、evidence 日志/验证结果、实现说明；材料构建后加防御断言：`assert(!/开发报告|dev-report|agents-guide|EV-\d{3}（验证证据）/.test(leaked))`（真实内容出现即抛错，测试锁死）。`analysisDigest`/其他阶段不变。
- `reviewSubmit` 的 `test_code_review` 前置（`review.ts:189-202`）：冻结一致性（`frozenPlanBlockers`）、`validateArtifact("test-plan")`、`testTcMappingBlockers`；失败给出 `[ERR-TEST-027/028]`/`[ERR-EVID-023]` 与明细。
- 其他评审阶段：`design_p2_review`/`simple_review`/`design_p1_review` 材料在 enforced 下追加 TDP 目录预览（§3.2.4）；`code_review` 材料不变（不含测试计划，保持既有范围）。`req_review_input` 的描述更新：测试代码评审材料含 TDP 目录/覆盖/映射，不含 dev-report/实现解释。

#### 3.5.3 模板修改清单

| 模板 | 修改 |
|---|---|
| `test-plan`（标准） | §1 增加"设计依据/材料摘要/TDP 摘要"三行；§4 TC 表改 9 列（§3.2.3）；§4 上方说明"本计划由 `design-isolation` assignment 的 req-tester 提交后即冻结并退出隔离 assignment；测试实现者不得修改；TDP 目录来自 `req_test_basis`；oracle 不得写占位"；§6 注释补 TDP 关系；§7/§8/§11/§12/§13 保留；新增 §14「冻结与变更」说明（计划冻结后重新计划走 `req_test_design(reopen_plan)`，新场景写报告补充用例）。**不新增**必填章节（除 §1 三行与 §4 列，避免破坏现有章节校验）。 |
| `test-plan-simple` | 同标准：§1 三行；§4 9 列；§2 设计依据改引 `design-simple.md`；§14 冻结说明；其余不变。 |
| `test-report` | §7「计划 vs 实际执行」表增列 `证据映射/说明`（列顺序 `TC｜计划｜实际结果｜证据ID｜证据映射/说明｜升级ID`）；§5「最终结论」明确只写 `PASS`/`通过` 或 `FAIL`/`不通过`，禁止否定词混写；新增 `## 12. 实现补充用例`（append-only，`SUP-NNN`，无则写"无"）；§8 说明 manual/review TC 必须列入并获接受；其余章节不变。 |
| `dev-report` | **不改**必需章节（开发报告不是测试计划，不要求 TDP；§8 构建与工具链不变）。可选：在 `development` 简报里提示"开发自测不等同于冻结测试计划；测试计划由 `design-isolation` assignment 另行设计"。 |
| `agents-guide` | 不改；`AGENTS.md` 模板可在"构建与测试"处提示"测试用例名称含 TC-ID"（可选，不强制校验）。 |
| `clarification` / `design-p1` / `design-p2` / `simple-design` | 在验收口径语义/状态矩阵/契约表/测试说明处各加一句"设计条目须可观察、可判定并生成 TDP；不可判定项在评审阻断或升级"（非新章节，不改现有必需章节编号）。 |

#### 3.5.4 指令/简报分阶段

- `test_design` 简报（enforced，按子阶段，非按角色）：
  - `design-isolation` 阶段（`req-tester` 的隔离 assignment）：`STAGE_BRIEFS` 的 `test_design` 改为 `TEST_DESIGN_ISOLATION_BRIEF`：只依据 `req_test_basis`；先读设计测试点目录；按 TDP 设计 TC；oracle 规则；不读/不猜实现；提交 `test-plan` 即冻结并释放策略、退出本 assignment；不可判定设计点反馈主控（不自行发起真人确认/提问）；检查清单范围 `TS-01..TS-24`（其中 TS-23/TS-24 自检）；明确无文件/搜索/shell/写入/提问/子代理工具（工具面由插件在 Host 工具层用 `restrict`+`guard` 强制、`getAll` 校验，不由提示词保证）。
  - `test-implementation` 阶段（`req-tester` 普通 assignment）：`TEST_DESIGN_IMPLEMENTATION_BRIEF`：测试计划已冻结，只能按冻结计划写测试代码（测试名/注释含 `TC-ID`）；不得修改 `test-plan`；不得以 dev-report/实现现状改写设计期望；测试报告在 testing 提交，报告须含计划 vs 实际、证据映射说明、实现补充用例；检查清单 `TS-01..TS-24`；`req_verify` 执行计划 TC；缺陷流程不变。
- `testing` 简报：补充冻结/映射/证据规则与范围 `TS-01..TS-24`（`src/constants.ts:1729-1748` 的 tester 文案同步）。
- `test_code_review` 简报：按 `TR-01..TR-09` 逐项，必须按冻结计划 + TDP 目录 + TDP→TC 覆盖 + TC 映射核对，不允许只审已实现部分；不含 dev-report。
- 其他角色简报：`code_review` 按 `CR-01..CR-18`（不变）；design/simple/clarification 评审范围按 §3.5.1 新编号；开发/澄清/设计 persona 同步（`roles.js`）。
- `common.ts` 的"可以先看全部材料"（`:463`、`:468`）**删除**；测试角色任何阶段不得以"看全部材料"为设计依据。

### 3.6 迁移与兼容

- **状态判定**：`testDesignIsolation === "enforced"` 才启用全部新规则；缺失或 `"legacy"` 一律按旧行为。新需求由 `createRequirementState` 写 `"enforced"`（插件配置 `testDesignIsolation` 默认 enforced；显式 legacy 只影响之后创建的需求；非法值 `ERR-CFG-020`）。
- **旧 test-plan（无 TDP/新列/设计依据）**：legacy 校验输出与现状一致（新增校验全部在 enforced 分支），不报新 error；`req-tester` 仍可在 `test_design` 提交/重提 test-plan；`test_code_review`/`testing` 不要求冻结哈希、assignment 与 TC 映射。gate/status 在 `test_design`/`test_code_review`/`testing` 对 legacy 加一条 warning（`AdvanceCheck.warnings`，不阻断）："该需求未启用测试设计隔离（legacy）：测试设计未冻结、未使用隔离 assignment、TDP/oracle/TC 映射未强制；新需求默认 enforced"。
- **在途 enforced 需求**：如果未来某版本先创建了 enforced 需求再回退插件，`testDesignIsolation` 保留在 state，仍按 enforced 校验（不会静默降级）；回退整个插件版本需保留 `lib/` 与旧 state 兼容（字段可选）。若 state 中 `testDesignPhase` 缺失但 `testDesignIsolation==="enforced"`（异常/手工迁移）：`testDesignPhaseFor` 推断——无 `test-plan` 交付件 → `design-isolation`，已有 → `test-implementation`；无 active assignment 时需重新 `open_design_assignment` 才能设计；已冻结但字段不全按 `frozenPlanBlockers` 报错，不静默通过。
- **Host 工具层能力不可用/隔离不可校验**：按 §3.1.2 fail-closed（`ERR-TEST-034`）；已冻结的 enforced 需求若 Host 后续不再提供 `restrict`/`guard`/`getAll`（或 plugin 版本变化），冻结一致性仍按 state/磁盘校验（不依赖工具层策略），`test_code_review`/`testing` 可继续；只有重新进入设计隔离（reopen/open）或新的隔离会话需要工具层策略施加与校验。人工显式接受 `test-design:isolation-unavailable` 后 `fallback_legacy_isolation` 的路径保留审计字段与 warning。
- **schemaVersion**：仍为 1（字段全可选）；若 OPT-05 迁移链落地，新增 `migrations` 步骤只补默认值（不覆盖已有值、不自动把 legacy 改 enforced）；不兼容版本仍按现有 `loadState` 抛错。
- **测试夹具/既有测试更新策略**（33 个 `test/*.test.mjs`）：
  - `createRequirementState` 新增可选参数 `testDesignIsolation`（默认 enforced）；共享夹具 `test/fixtures.mjs`、`test/gate-fixtures.mjs` 增加 `legacyState`/`enforcedState` helper；**与测试设计无关的既有单测**（规则类、澄清/设计校验、缺陷/回归等）在 gate/e2e 路径若经过 `test_design` 需用 helper 建 enforced 合规计划（含 design-isolation assignment/冻结流程）或显式传 `testDesignIsolation:"legacy"` 保持原行为（只在明确测试 legacy 兼容的用例用 legacy）。
  - 新增共享 fake 工具层策略运行时 `test/isolation-policy-fake.mjs`（stub 模拟 `agent.ctx.tools.restrict`/`guard` 与 `ctx.tools.getAll(agent)`：可配置 `supported`/`missing`、apply/release 抛错、可见集多出 `read` 或缺失白名单、guard 未生效、disposer 释放失败、可见集恢复基线、工具拒绝计数、策略摘要变化；不模拟 Host 原生 assignment API（不存在））。
  - 必须更新的既有夹具/测试：`test/fixtures.mjs`（新增设计测试点/计划构建 helper 与 plan fixture）、`test/test-plan-builder.mjs`（从 `buildTestPointCatalog` 生成含 TDP/oracle/证据模式/设计依据的 enforced 计划；`simplePlanFor` 保持接口、输出新列；新增 design-isolation assignment 打开/提交 plan 的 helper）、`test/gate-fixtures.mjs`、`test/lifecycle.test.mjs`（端到端：enforced 流程 + 隔离 assignment 打开/冻结/关闭 + 测试代码含 TC-ID + 报告证据映射）、`test/design-coverage-gate.test.mjs`（legacy 下原断言保留；新增 enforced 失败/通过）、`test/test-design-framework.test.mjs`（VALID_PLAN 更新新列；范围文字断言 `TS-01..TS-24`）、`test/simple-mode-handoff.test.mjs`、`test/simple-mode-p0.test.mjs`、`test/simple-mode-minor.test.mjs`、`test/async-lifecycle-terminal.test.mjs`、`test/defect-regression-layering.test.mjs`、`test/defect-nfr-evidence.test.mjs`、`test/ui-smoke-gate.test.mjs`、`test/design-implementation-reconcile.test.mjs`、`test/build-toolchain-guidance.test.mjs`、`test/audit-followup.test.mjs`（清单数量/范围断言）、`test/dev-architecture.test.mjs`、`test/plugin.test.mjs`（工具集合含 `req_test_basis`/`req_test_design`，无新角色）、`test/rules.test.mjs`、`test/isolation.test.mjs`（断言无新增角色/preset 数不变、`req-tester` 仍为 engineer 能力面、隔离只通过 assignment 策略生效、清单范围断言）、`test/review-scope.test.mjs`。
  - 既有断言改动原则：优先"更新夹具适配新契约"，不删除原断言语义；legacy 兼容断言单独保留（如"旧 test-plan 无 TDP 仍按旧规则校验且不报 TDP error"）。
- **门禁/执行顺序兼容**：`development`/`code_review` 流程不变；`code_review` 材料不含 test-plan；dev-report/agents-guide 仍在 development；`test_design` 仍是 code_review 之后（本方案不移动阶段，左移仅 §3.7 可选）。`req_verify` 证据格式不变（OPT-07 字段可选）；`testCodeFingerprint` 仍在 `test_design`/`test_code_review` 更新（`clarify.ts:373-382`、`review.ts:604-609`）。
- **CR/返工/设计变更**：`invalidateDownstream` 清空冻结字段、`testDesignPhase`、active assignment（并关闭）（§3.3.1 表）；`code_review` 返工只改产品代码，不触发 test_design 重进（test_design 尚未开始）；`test_code_review` 返工改测试代码不改计划；若需改计划走 `req_test_design(reopen_plan)`（重新打开隔离 assignment）。
- **错误码兼容**：现有错误文案保留；新增 error 都带 `[ERR-...]` 前缀并追加在既有 errors 之后（enforced 才出现）；legacy 输出不含新码。OPT-02 落地后同一字符串进入 `ISSUE_CODES`/`ISSUE_MESSAGES`，`errors` 仍为纯文案、`issues` 含 code（与 OPT-02 兼容层一致）。

### 3.7 可选：高风险需求测试设计左移策略（非前置）

- 本方案**不要求**左移（I5 的全量左移会改动所有需求的节奏）。提供可选策略，默认关闭；不属于 TODO 44～48 的验收前置。
- 配置：`testDesignLeftShift: "off" | "risk"`（`CONFIG_DEFAULTS` 默认 `"off"`；只允许 lead 显式配置；值非法 `ERR-CFG-020`）。`risk` 时 `leftShiftEligible(state)` 为真：任一 REQ 优先级为 `P0`，或 NFR 行优先级为 `release-blocker`，或 `state.type === "hotfix"`；否则仍按正常时机（code_review 之后）。
- 接口/状态：
  - `state.testDesignLeftShift?: boolean`（创建时按 config+eligibility 记录，后续配置变更不影响在途需求）；
  - `req_test_design(action="start_left_shift", reason)`（lead，仅 `development` 且 `developmentStartedAt` 未设置、设计评审已通过、enforced；`start_left_shift` 属 §3.7/PR-6 可选动作，PR-6 在 `req_test_design` 的 action 枚举追加该值）：阶段保持 `development`，`testDesignPhase="design-isolation"`，允许 `req_test_basis`（`TEST_BASIS_STAGES` 加 `development` 当 `testDesignLeftShift && phase==="design-isolation"`）与 `req_artifact(test-plan)`（`allowedArtifacts("development")` 追加 `test-plan`，仅绑定到 `design-isolation` assignment 的 `req-tester` 会话）；`start_left_shift` 后仍需 `open_design_assignment`（推荐 `start_left_shift` 只置阶段与资格，`open_design_assignment` 显式打开并记录 assignmentId；不提供“原子打开”的 Host 调用，因为不存在 Host 原生打开接口）；提交冻结后 phase=`"test-implementation"`、释放策略并关闭 assignment，开发继续；测试代码仍只在 `test_design` 实现阶段编写。
  - 进入 `test_design` 时：若已有冻结且 `basisHash`/catalog 一致且阶段内未修改设计，则直接保持 `implementation`（跳过 design-isolation，不要求新 assignment）；否则 `frozenPlanBlockers` 报 `ERR-TEST-031`，需 `reopen_plan` 重新计划（重新打开隔离 assignment）。
  - `development` 门禁在已冻结时检查 `frozenPlanBlockers`（设计变化会阻断开发收尾，避免带旧计划进入测试）；`code_review` 不受影响（其评审范围仅产品源码）。
- 代价/风险：开发前需要隔离 assignment 参与（并行成本）；设计冻结后若实现暴露设计不可测，需 CR/reopen（成本前置但可接受）；测试计划占用代码评审前的材料/时间；不改变 code_review 范围与测试实现阶段位置，不引入新阶段。
- 测试要点：`off` 时行为完全同本方案默认；`risk` 下 P0 需求可 start_left_shift + open_design_assignment，普通需求被拒；左移冻结后开发改动不影响计划；设计 CR 后冻结失效并阻断；左移仍要求 Host 工具层可施加并校验隔离策略（`restrict`/`guard`/`getAll`，否则 fail-closed `ERR-TEST-034`）。

### 3.8 实施拆分（PR 任务卡）

> 顺序依赖：PR-1 → PR-2 → PR-3 → PR-4 → PR-5；PR-6 可选。每 PR 自带测试与文档同步，能单独回滚（除后续 PR 依赖其导出）。测试运行前 `npm run build`；测试从 `../lib/*.js` 导入（现有约定）。**全 PR 不新增角色/preset**。

| PR | 标题/范围 | 新增/改动文件与接口 | 依赖 | 验收测试 |
|---|---|---|---|---|
| **PR-1** | 现有 req-tester 的隔离 assignment 与设计侧材料通道（TODO 44） | `src/types.ts`（`TestDesignIsolation`/`TestDesignPhase`/`TestDesignAssignment`/`AssignmentToolPolicySnapshot`/`TestBasisDelivery`、`RequirementState` 新字段）、`src/constants.ts`（`testDesignIsolationEnforced`/`testDesignPhaseFor`、`TEST_DESIGN_ISOLATION_TOOL_POLICY`、隔离/实现简报常量；**不改 ROLE/STAGE_META 作者；不加作者切换函数**）、`src/test-design-assignment.ts`（assignment 纯逻辑/校验）、`src/isolation-policy.ts`（插件侧工具层策略运行时接口：`IsolationToolPolicy`/`ToolPolicySnapshot` 插件计算摘要/`IsolationPolicyRuntime`（`restrict`/`guard`/`getAll`）/`resolveIsolationPolicyRuntime`/探测）、`src/test-basis.ts`、`src/service/test-basis.ts`、`src/service/test-design.ts`（open/cancel/fallback 初始动作；reopen/enable 在 PR-3 补全）、`src/store.ts`（`createRequirementState` 写入 isolation）、`src/service/common.ts`（`relevantArtifacts`/`briefText`/`statusText`；删"可以先看全部材料"）、`src/service/clarify.ts`（`allowedArtifacts`/`artifactAction` 的 assignment/phase 校验；冻结字段在 PR-3 写）、`src/service/create.ts`（配置校验+`ERR-CFG-020`）、`src/service/index.ts` 导出、`index.js`（`req_test_basis`、`req_test_design` 初始动作、工具层策略运行时解析/注入（`call.runtime`）与 `agent/created`/preset 恢复时施加 `restrict`+`guard`、`appendDelegationHint`、banner、`req_doctor` 工具层能力探测）、`roles.js`（仅 persona/范围，**不增 role**） | 无（若 OPT-02 已落地，先登记新错误码） | `test/isolation-policy.test.mjs`（fake 运行时 stub 模拟 `restrict`/`guard`/`getAll`：probe 缺原语/apply 抛错/可见集多出 `read` 或缺白名单/guard 未生效/disposer 释放失败/基线恢复/策略摘要由插件计算/工具拒绝模拟/fail-closed）、`test/test-design-isolation.test.mjs`（不新增角色/preset；继承 allow 仅 `todo`、blocked 含 `read`/`write`/`pwsh`/`ask_user_question`/`subagent` 等、插件 guard 白名单 `req_test_basis`/`req_artifact`；非隔离/越权/阶段/会话拒绝；材料含设计件/注册表/TDP 与摘要、不含实现侧真实片段；分页/页宽/失效；投递记录含 assignmentId/sessionID；brief 无路径无"看全部材料"；opened/bound/closed 事件；`toolPolicy.attestation` 为插件施加、非 Host 签发）、`test/isolation.test.mjs` 扩展（preset 数不变/无新角色）、`test/plugin.test.mjs` 工具集合/描述更新 |
| **PR-2** | 设计驱动测试点目录、强 oracle、模板与设计可测性（TODO 45） | `src/test-points.ts`（`TestDesignPoint/Catalog/build/render/extractTdpIds/tdpConcreteTokens/designBasisDigest`）、`src/oracle-validate.ts`、`src/validation.ts`（`validateTestPlan` enforced：新列/§1 设计依据/TDP 覆盖/空泛覆盖/强 oracle/证据模式；设计校验接入 catalog/CL-17 等；`validateClarification` 可选 state）、`src/constants.ts`（TC 表列、计划/设计模板注释、CHECKLISTS CL-17/P1-14/P2-14/SM-15、brief 范围）、`src/service/review-input.ts`（设计评审材料追加 TDP 预览）、`src/service/common.ts`（设计角色指令） | PR-1（`state.testDesignIsolation`、`testDesignPhaseFor`）；如 OPT-03 已落地改 spec/ 重新生成 | `test/test-points.test.mjs`（目录确定性与各 kind 抽取；NFR 回退/H2 预留；缺失/占位/畸形表 error；TDP 覆盖缺口/孤儿/通配/空泛覆盖/复制 TC error；占位/空泛 oracle、无锚点、负向缺失败信号 error；具体 oracle 通过；legacy 计划旧校验不变；设计校验可测性 error/pass；simple 模式） |
| **PR-3** | 测试计划冻结、子阶段切换、重新计划与门禁（TODO 46） | `src/test-design-state.ts`（`frozenPlanBlockers`/`designIsolationAssignmentBlockers`/`activeAssignment` 等，单一校验）、`src/service/clarify.ts`（`artifactAction`：design-isolation 阶段校验+锁内策略可见集重校验+冻结、release disposer 关闭 assignment、切 `test-implementation`；implementation 拒绝；`allowedArtifacts`；`testDesignPhase`/assignment 设/清）、`src/service/test-design.ts`（`req_test_design` 全动作：open/cancel/reopen/enable/fallback/start_left_shift）、`src/service/review.ts`（`advance` 进入 test_design 置 design-isolation；`reviewSubmit` test_code_review 前置冻结/映射；`advance` 清冻结不变）、`src/gates.ts`（`test_design`/`test_code_review`/`testing` 冻结+阶段+assignment+映射检查；legacy warning；工具层不可用提示）、`src/service/ga.ts`（`invalidateDownstream` 清冻结/子阶段/assignment）、`src/validation.ts`（`validateTestReport` 增 `## 12. 实现补充用例` 与冻结 TC 完整性；`validateTestPlan` 冻结一致性/assignment 投递比对）、`src/constants.ts`（test-report §7 列/§5/§12、test-plan/test-plan-simple §14、简报）、`index.js`（`req_test_design` 完整 schema/描述） | PR-1、PR-2 | `test/test-design-freeze.test.mjs`（enforced：lead open→隔离 req-tester 取完材料提交；非绑定/普通 req-tester 提交被拒；fake 运行时可见集不符/策略未施加/释放失败 fail-closed 且 state 不变；冻结字段写入 + phase=test-implementation + assignment closed/exitVerified；实现 assignment 再提交/改 test-plan 被拒；advance 需实现阶段+映射完整+无 active assignment；test-plan 磁盘篡改/testing 拦截；reopen_plan 仅 lead/允许阶段/原因校验、旧冻结清空+新 assignment+旧评审因哈希失效+重新计划后需重新评审；工具层不可用 reopen fail-closed 且旧冻结保留；CR 清冻结+释放策略+关闭 assignment 并重进 design-isolation；legacy 不强制；legacy warning；fallback 需真人精确 acceptedItems） |
| **PR-4** | TC 身份映射与证据校验（TODO 47） | `src/test-tc-map.ts`（扫描器+`tcIdMatches`）、`src/test-evidence.ts`（`testCaseEvidenceBlockers`/`evidenceMapsTc`/严格结论）、`src/service/dev.ts`（`targetCovers` 复用 `tcIdMatches`，或标注第 34 项接口）、`src/validation.ts`（`validateTestReport` 改用 `testCaseEvidenceBlockers`；结论严格枚举；报告 `data.finalVerdict`；§7 证据映射列；`SUP` 校验）、`src/gates.ts`（`testing`/`ga_analysis` 复用 verdict）、`src/constants.ts`（模板/TS-23/TS-24/TR-08/TR-09/简报/persona）、`src/service/common.ts`、`roles.js`；与 OPT-07 `mapCasesToTestCases` 精确匹配 | PR-2、PR-3 | `test/test-tc-evidence.test.mjs`（扫描器各框架/注释/精确边界；缺映射/孤儿/一测试多 TC/截断；EV 不存在/baseline/exit≠0/旧指纹/build 类；结构化映射 pass/fail 矛盾/不可靠；无结构化时人工映射必填与 legacy warning；共享 functional EV；manual/review 需 acceptedItems；nfr TDP 需 nfr EV；"不通过/未通过"不被当通过；finalVerdict 与结论一致/不一致；SUP 校验与不能替代冻结 TC；报告冻结一致性） |
| **PR-5** | 评审材料、检查项、范围文字、文档与夹具收尾（TODO 48） | `src/service/review-input.ts`（test_code_review 材料：冻结计划信息（含 frozenBy=req-tester/assignmentId）/TDP 目录/TDP→TC 覆盖/TC 映射；不加 dev-report 的防御断言）、`src/service/review.ts`（`reviewSubmit` 消息）、`src/constants.ts`（所有 brief/persona 范围、TS-23/24/TR-08/09 已在前 PR 加入则核对同步）、`roles.js`（persona 范围，无新角色）、`src/service/common.ts`、`README.md`、`docs/SPEC.md`；夹具全量更新（§3.6 列表） | PR-3、PR-4 | `test/test-design-review-guidance.test.mjs`（清单项/范围字符串/persona/brief 同步；无新增角色/preset 断言；test_code_review 材料含四项且不含 dev-report/证据日志；reviewSubmit 拒绝冻结/映射问题；test_design 简报按阶段分流；common 不含"可以先看全部材料"；delegation hint 隔离 assignment 提示）；既有 33 个测试文件全绿（更新夹具） |
| **PR-6**（可选，P2） | 高风险左移策略（TODO 49） | `src/service/test-design.ts`（`start_left_shift`）、`src/constants.ts`/`src/test-basis.ts`/`src/service/clarify.ts`/`src/gates.ts`（`leftShift` 开关/资格/阶段例外/冻结一致性/开放 assignment）、配置 `testDesignLeftShift`、`README`/`SPEC`、模板提示 | PR-1～PR-5 | `test/test-design-leftshift.test.mjs`（off 不变；risk 下 P0/blocker 可左移、普通需求拒绝；左移冻结→进入 test_design 保持 test-implementation；设计变化阻断；非 lead/非前置阶段拒绝；左移仍要求 Host 工具层隔离原语（restrict/guard/getAll），缺失即 fail-closed） |

工作量粗估（人日，含测试/文档，不含评审等待）：PR-1 1.5–2.5（含工具层策略运行时/fake 模拟/探测）；PR-2 2–3；PR-3 2–2.5；PR-4 2–3；PR-5 1.5–2；PR-6 1；合计约 10–14。

### 3.9 测试计划与验收标准（必须覆盖正反例）

> 所有新测试 `import ... from '../lib/...'`，先 `npm run build`；共享夹具放 `test/fixtures.mjs`/`test/gate-fixtures.mjs`/`test/isolation-policy-fake.mjs`，新增 `test/test-plan-builder.mjs` 的 enforced 计划生成与设计测试点 builder，以及 design-isolation assignment 的 open/取材料/提交 helper。既有 33 个测试文件的更新按 §3.6。以下每个点都至少一个自动化断言（除标注"评审/人工"）；**插件侧一律用 fake 运行时 stub 模拟 `agent.ctx.tools.restrict`/`guard` 与 `ctx.tools.getAll(agent)`**；真实 Host 端到端验收（`restrict` 隐藏继承工具与执行层拒绝、`guard` 拒绝插件工具、`getAll` 实际可见集、disposer 释放后恢复、`agent/created` 首步前施加时序）**仍需在运行中的 Host 上验证**，不得用 fake stub 通过代替真实隔离验收（见 A 项与 §3.1.2）。

**A. 角色 / 隔离 assignment 与材料隔离（PR-1）**
1. **不新增角色/preset**：`roles.js` 的 `ROLES` 条目数与角色 id 集合不变（无新增隔离角色/新 preset）；`req-tester` 仍为 `preset: "requirement-tester"`、`capability: "engineer"`；`ROLE_IDS`/`DELEGABLE_PRESETS`/`REVIEW_ROLES`/`AUTHOR_ROLES` 不变；无新增角色组导出、无新增 capability（`CAPABILITY_LABEL`/`profileRows` 保持现有四类 `dispatch`/`author`/`review`/`engineer`）；`cordis.patch.yml` 的 preset 数与 `ROLES.length` 一致且不含新 preset；`STAGE_META.test_design.author === "req-tester"`；导出中无按阶段切换作者的 helper。
2. **Host 工具层策略与工具白名单**：`TEST_DESIGN_ISOLATION_TOOL_POLICY` 单一来源：继承工具 `restrict.allow` 仅 `todo`（禁止通配）；`knownInheritedBlocked`/实际 `inheritedBlocked` 含 `read`/`read_image`/`write`/`edit`/`glob`/`grep`/`pwsh`/`bash`/`shell`/`jobs`/`ask_user_question`/`subagent` 等；插件 `guard` 仅放行 `req_test_basis`/`req_artifact`（服务层再限定 `kind=test-plan`）与 `todo`（若为插件注册工具），其余 `req_*` 全拒；fake 运行时 stub 记录 `restrict({allow})`/`guard(fn)` 调用并在调用模拟工具时按策略拒绝（继承工具隐藏与执行层拒绝、插件工具单调拒绝），`getAll(agent)` 返回可见集；fixture 断言被屏蔽工具（如 `read`）调用失败、非白名单插件工具（如 `req_status`/`req_escalate`/`req_question`）被 guard 拒绝，拒绝可审计（`ERR-TEST-033`/策略拒绝记录）；`req_test_design(open_design_assignment)` 记录 `toolPolicy` 快照与插件计算的 `policyDigest`（`attestation:"plugin-applied-host-tool-policy"`，非 Host 签发）。
3. **fail-closed**：fake 运行时 `probe` 返回 `supported:false` / `missing:['restrict']`/`['guard']`/`['getAll']` → `open_design_assignment` 抛 `[ERR-TEST-034]`，state 无 assignment/phase 不变；`restrict`/`guard` 调用抛错、`getAll` 可见集多出 `read`/`pwsh`/`ask_user_question` 或缺少白名单、guard 未安装/被绕过、策略释放后仍尝试提交、`toolPolicy.policyDigest` 与 state 记录不一致、未绑定会话 → `req_test_basis` 与 `req_artifact(test-plan)` 拒绝（`ERR-TEST-034`/`ERR-TEST-033`），不写入/不冻结；`test_design` 门禁给未冻结 blocker + 升级/人工例外提示；无自动降级；策略施加失败不会产出可提交 plan。
4. **人工例外（legacy fallback）**：无升级记录调用 `fallback_legacy_isolation` 被拒（`ERR-TEST-032`）；真人 `resolve` 但 `acceptedItems` 不含精确 `test-design:isolation-unavailable`（如只有 `test-design:isolation` 或 `TC-001`）→ 被拒；精确接受后调用成功：`testDesignIsolation="legacy"`、写 `testDesignIsolationFallback`、清 phase/assignment、事件；已有冻结计划时拒绝；AI 无法直接经 `req_config`/`req_create` 降级（无降级开关）。
5. **assignment/会话/阶段身份**：非 `req-tester`（lead/developer/reviewer）调用 `req_test_basis` → `ERR-REV-021`；legacy 需求调用 → `ERR-REV-021`；`test_code_review`/`testing` 调用 → `ERR-REV-021`/`ERR-TEST-033`；`design-isolation` 阶段但无 active assignment → `ERR-TEST-033`；普通 `req-tester` assignment（fake 运行时未绑定该 session）调用或提交 test-plan → `ERR-TEST-033`/`ERR-TEST-020`；`test-implementation` 阶段调用 `req_test_basis`/提交 test-plan → `ERR-TEST-033`/`ERR-TEST-020`；session 与 assignment `boundSessionID` 不一致 → `ERR-TEST-033`；live Agent 不存在（`resolveAgent` 返回 undefined）→ `ERR-TEST-033`；已关闭/旧 assignment 复用 → `ERR-TEST-033`；伪造/不存在 `assignmentId` → `ERR-TEST-035`/`ERR-TEST-033`；隔离 assignment 中调用 `ask_user_question`/`req_question`/`req_escalate`/`req_scope_confirm` 被策略拒绝（不发起真人确认/提问）。
6. **材料内容**：包含 requirement/qa/feasibility/设计件、注册表、TDP 目录、验收口径语义、NFR、契约/UI、交付文件、约束继承、范围外、技术栈、设计冻结状态；**不含**：源码片段、测试代码片段、`git diff`、`dev-report.md`/开发报告内容、`agents-guide.md`/AGENTS.md 内容、evidence 日志/`EV-` 记录、`test-report.md` 内容、缺陷记录、代码目录文件名清单（`doesNotMatch` 真实片段；允许出现"不含 dev-report"的说明词）；头部含 `assignment=ASG-...`。
7. **分页**：`part` 缺省 0；`part=0.5`/负数/非整数/越界 → 报错且不写入/不污染 `partsRead`；`pageChars` 非整数/越界拒绝；首次取页后换 `pageChars` 拒绝并提示已记录值；完整取页后 `testBasisBlockers` 为空；材料变化（设计件内容改动/CR）后 `basisHash` 变，已取页失效，需从 part 0 重取；同一 `basisHash` 换 assignment 后旧 assignment 投递不满足新 assignment 的 `testBasisBlockers`（需新 assignment 重取或按新 assignment 记录）。
8. **投递与审计**：`state.testBasisDeliveries` 记录含 `assignmentId`/`sessionID`/`role=req-tester`/`stage`/`basisHash`/`digest`/`pageChars`/`totalParts`/`partsRead`/首末时间；每个 `TestDesignAssignment` 记录含 `assignmentId`/`openedBy`/`openedAt`/`toolPolicy`（version/inheritedAllow/inheritedBlocked/pluginAllow/visibleTools/插件计算的 policyDigest/attestation/applyAt/appliedAt）/`basisHash`/`sessionID`/`boundAt`/`strategyAppliedAt`/`closedAt`/`exitVerified`/`closedReason`；`attestation` 恒为 `"plugin-applied-host-tool-policy"`（测试断言不出现“Host 签发”字段/文案）；事件 `test.design.assignment.opened/bound/closed`、`test.design.basis.page`（含 assignmentId/sessionID）存在；并发取页不丢记录（withState）。
9. **assignment 生命周期与工具**：`req_test_design` 仅 lead 可调用；重复 `open_design_assignment`（已有 active）→ `ERR-TEST-035`；`cancel_design_assignment` 对绑定 Agent 调用 disposer 并关闭/中止、记录 `exitVerified`（释放失败记 false 并提示），之后可重新 open；`reopen_plan` 在 test-implementation/test_code_review 可调用（reason 必填），在 design-isolation/testing/ga 被拒（`ERR-TEST-032`）；`requestId`/`assignmentId` 匹配校验；`open_design_assignment` 在运行时不可用/apply 失败时 state 不变；新建 tester Agent 在 `agent/created` 首步前（或 preset 恢复、或对已存活 tester 的 `open_design_assignment`）被施加 restrict+guard 并校验可见集；释放后 `getAll` 恢复基线。
10. **brief / 输入**：`req_brief(role="req-tester")` 在 enforced `design-isolation` 阶段的简报无本地文件路径、无 `代码目录`/`控制目录`/`设计归档`/`分支` 行、无"可以先看全部材料"；含 assignmentId（已 open 时）、工具层策略白名单/禁止项（继承 allow 仅 `todo`、插件 allow `req_test_basis`/`req_artifact(kind=test-plan)`；禁 `read`/`pwsh`/`ask_user_question` 等）、`req_test_basis` 取完再提交、提交即冻结并退出 assignment、不自行发起真人确认/提问；未 open 时提示主控先 `open_design_assignment`；`test-implementation` 简报含冻结计划/TC-ID/不得改计划；`relevantArtifacts` 隔离阶段返回无文件输入、实现阶段不列 dev-report；`appendDelegationHint` 对隔离阶段输出 assignment 提示（插件施加 restrict/guard、prompt 不得含代码/diff/dev-report/实现摘要），对普通阶段不提示新 preset；`req_brief` 不新建角色枚举项。

**B. 设计测试点目录与强 oracle（PR-2）**
11. `buildTestPointCatalog`：标准模式生成 acceptance（每 REQ）、acceptance-semantics（每 REQ）、contract（IF/FIELD/FRAME/UI 每条）、state-transition（状态矩阵每行）、error-boundary（IF 错误码 + 异常/边界表每行）、nfr（每个适用 NFR 行）、delivery-file（每个必需文件）；简易模式同；ID 为 `TDP-NNN`、唯一、顺序确定；两次构建结果/digest 字节一致；不含 `TC-/TP/SUP` ID 混淆；注册表 errors 一并透传。
12. NFR：H2 未引入时 `nfrId` 缺省、`nfrLabel`=类别/指标、`sourceEntryIds=[]`；传入 `nfrIds` 后 `nfrId`+`sourceEntryIds=[NFR-xxx]`；零适用 NFR 合法不生成；适用行缺目标值/测量方法 → `ERR-TEST-022`。
13. 生成失败 fail-closed：验收标准为空/占位、验收口径语义缺项或占位、状态章节存在但表畸形且非"无状态+理由"、契约表缺列、IF 错误码有值但无触发条件、交付文件路径非法 → catalog errors；`req_test_basis` 报错不产出材料；enforced 设计校验（P1/P2/simple）追加 `ERR-TEST-022`；legacy 不报。
14. 计划新列：enforced 计划缺 `设计测试点`/`正向 oracle`/`反向/边界 oracle`/`证据模式` 任一列 → `ERR-TEST-026`；旧 7 列 legacy 计划仍通过且输出不变。
15. TDP 覆盖：删掉唯一覆盖某 TDP 的 TC → `ERR-TEST-023`（列出 TDP ID/kind/sourceEntryIds）；引用不存在 TDP → 孤儿 error；`设计测试点=全部/所有/*/TDP-*` → error；每个 TC 必须 ≥1 TDP；同一 TDP 多 TC 允许。
16. 空泛覆盖：TC 覆盖 2 个不相关 TDP（sourceEntryIds 无交集、oracle 锚点均不在 TC 文本）→ `ERR-TEST-025`；TC 映射 2 个 TDP 且文本含各自来源 ID 或具体 token（如返回值/错误码/选择器）→ 通过；两个 TC 的步骤+正反向 oracle 完全相同但 TDP 集合不同 → `ERR-TEST-025`；>3 个 TDP 无逐项锚定 → error。
17. 强 oracle：`正向 oracle=通过/正常/OK/符合预期/已实现/无异常/—` → `ERR-TEST-024`；长句但无锚点（"功能正常可用，用户可正常使用"）→ error；"输入 5 和 3 返回 2，严格相等"通过；"点击 #submit 后列表 .item 数量=2"通过；`反向/边界 oracle` 对 contract/delivery-file/error-boundary/state-transition TDP 缺失败信号 → error；`证据模式=auto` 等非法值 → error；`manual`/`review` 缺观察流程 → error；有观察流程 → 通过（warning 仅提示缺锚点）。
18. 设计依据：计划 §1 缺 `材料摘要`/`TDP 目录摘要` 或与 state 投递/catalog 不一致 → `ERR-TEST-021`；材料摘要必须来自当前 `design-isolation` assignment 的完整投递（旧 assignment/未取完/过期不匹配）；一致 → 通过；设计变化 → `ERR-TEST-031`。
19. 设计可测性：enforced 下 P1/P2/simple 缺可测字段/表畸形 → 校验 error（`ERR-TEST-022`）；完整设计通过；legacy 不报；检查项 CL-17/P1-14/P2-14/SM-15 存在于对应清单且评审简报范围含新编号。
20. 模板：`TEMPLATES["test-plan"]`/`["test-plan-simple"]` 的 TC 表头含 9 列与 §1 三行；test-report 模板含 `证据映射/说明`、`## 12. 实现补充用例`、严格结论说明。

**C. 冻结与实现分离（PR-3）**
21. 端到端 enforced 流程：`req-create(enforced)` → 澄清/设计/开发 → code_review 批准 → `advance` 到 `test_design` 时 `testDesignPhase==="design-isolation"`、无 active assignment → lead `req_test_design(open_design_assignment)`（fake 运行时返回可用、插件写 ASG-001 与 toolPolicy 快照）→ 隔离 `req-tester` 会话在 `agent/created`（fake 运行时 stub 记录 restrict/guard 调用、`getAll` 返回白名单集）被绑定并取完材料、提交合规 test-plan → 冻结字段写入（`FrozenBy="req-tester"`、`FrozenAssignmentId`）、phase=`test-implementation`、assignment closed/exitVerified、fake 运行时 `release`（disposer）被调用且 `getAll` 恢复基线、事件 `test.plan.frozen`/`test.design.assignment.closed` → lead 以普通 assignment 重新分派 `req-tester`（正常工具面）写含 `TC-ID` 测试代码 → `advance` 到 `test_code_review` → 评审批准 → testing → 报告通过 → GA 分析/GA 门禁通过。
22. design-isolation 阶段：未 open / 普通 req-tester assignment 提交 test-plan 被拒（`ERR-TEST-020`/`ERR-TEST-033`，提示隔离 assignment）；绑定会话未取完材料/材料过期提交被拒；不合规计划（无 TDP/占位 oracle）被校验拒绝（不冻结、phase 不变）；合规计划成功冻结（hash/version/basisHash/catalogDigest/TdpIds/TcIds/FrozenAssignmentId/FrozenBy 正确；fake 运行时 `release` 成功且 `getAll` 恢复基线后 `exitVerified=true`）。
23. test-implementation：`req-tester` 再提交/修改 test-plan 被拒（`allowedArtifacts` 不含；`ERR-TEST-020`，提示 `reopen_plan`）；普通 assignment 可读代码目录/写测试代码并成功推进；`test_design` 门禁在 phase=design-isolation 时阻塞"计划未冻结"（`ERR-TEST-027`）；存在未关闭 active design assignment 时阻塞（`ERR-TEST-035`）；无测试代码/映射缺失时 `advance` 被 `ERR-EVID-023` 阻塞；补测试代码与 TC-ID 后通过。
24. 冻结一致性：直接改磁盘 `test-plan.md`（绕过 `req_artifact`）→ `test_design`/`test_code_review`/`testing` 门禁报 `ERR-TEST-028`（哈希与冻结/artifacts 不一致）；修改设计件（未走 CR）→ `ERR-TEST-031`；伪造 state 冻结哈希但文件不同 → 阻断；冻结 assignment 记录被伪造成未关闭/未验证 → 阻断。
25. reopen_plan：tester/其他角色调用被拒；lead 在 `test_design(test-implementation)`、`test_code_review` 可调用（reason 必填）；`design-isolation`/`testing`/`ga` 调用被拒（`ERR-TEST-032`）；调用成功后 stage=`test_design`、phase=`design-isolation`、旧冻结清空、`testPlanReopens` 记录 previous hash/version/assignment、新 `design-isolation` assignment（新 assignmentId，插件写 toolPolicy 快照）、事件写入；旧 `test_code_review` 批准因 `currentReviewHash` 不匹配而失效；重新提交计划后必须重新评审（新隔离会话重新被施加 restrict/guard）；旧 assignment/旧会话不能再调用 `req_test_basis` 或提交；`req_change(open)` 清空冻结/下游交付件/释放策略并关闭 active assignment、重新进入 design-isolation；工具层能力不可用导致 reopen 失败时 state（冻结/阶段/评审）保持原样。
26. legacy：无 `testDesignIsolation`（或 `"legacy"`）的旧需求：`req-tester` 仍可在 `test_design`/`test_code_review` 提交/重提 test-plan；无失败 assignment/冻结/无 TDP/无映射强制；gate 给 legacy warning 不阻断；legacy 输出与现状一致；legacy 不提供 `req_test_basis`（`ERR-REV-021`）；`enable_isolation` 仅在设计已冻结且无 test-plan 时成功。

**D. TC 映射与证据（PR-4）**
27. 扫描器：node:test `test("TC-001 ...")`、vitest/jest `it("TC-002 ...")`/`describe("TC-003 ...")`、pytest `def test_tc_004_...`、Go `func TestTC005`、注释 `// TC-006` 后紧跟测试、Gherkin `@TC-007` 均映射成功；跳过 `node_modules/.git/dist/coverage`；`TC-0010` 不匹配 `TC-001`（`tcIdMatches` 负例）；`TC-001` 与 `TC-0010` 同时存在分别映射。
28. 映射校验：冻结 TC 无任何测试含其 ID → `ERR-EVID-023`（enforced）；测试引用不在冻结集的 TC → 孤儿 error；同一测试条目（同文件同名）含两个 TC → error；同一 TC 多个测试条目 → 允许；超文件数/大小 → `truncated` error；`tc-map.json` 与扫描矛盾 → error；legacy 下仅 warning。
29. 报告 EV：EV 不存在/`baseline=true`/`exitCode!=0`/指纹≠当前/`kind=build|lint` → `ERR-EVID-020`；共享同一 functional EV 且每个 TC 有结构化匹配或人工映射说明 → 通过；仅填同一个 EV 编号且无任何映射 → `ERR-EVID-021`（enforced）/warning（legacy）。
30. 结构化结果（OPT-07）：`parsedSummary.reliable=true` 且 cases 含 TC-001 passed → 通过；cases 含 TC-001 failed 但报告称通过 → `ERR-EVID-022`；`reliable=false` → `ERR-EVID-004`；结构化结果无该 TC 但有报告 §7 证据映射说明（≥8 字符含测试名/断言）→ 通过；说明为占位（"同上/见上"）→ 仍 `ERR-EVID-021`。
31. NFR/人工证据：TC 仅映射 nfr TDP 且无 `kind="nfr"` EV → `ERR-EVID-020`；有 nfr EV 且 exit 0/当前指纹 → 通过；计划 TC `证据模式=manual/review` 未列入报告「未覆盖/未自动化条目」或无已接受 ESC → error；列入且 acceptedItems 精确含 TC ID（`TC-001` 不接受 `TC-0010`）→ 通过。
32. 最终结论：报告写"未通过/不通过"→ 不被当作通过（`finalVerdict=fail`），`ERR-TEST-030` 若无失败原因；有未执行未接受 TC 但写 PASS → error；全部通过写 PASS → pass；`validateTestReport(...).data.finalVerdict` 与结论一致；`gates.testing`/`ga` 用该 verdict（不再全文正则）。
33. 存在性/负向：存在性 TC 的 EV 映射/结构化 case 能体现实现缺失失败（如 import 抛错/404/不存在断言）；计划负向 oracle 缺失失败信号 → `ERR-TEST-024`；TR-08 评审项存在；缺陷 targeted 证据与 TC 精确匹配（`TC-001` 不被 `TC-0010` 覆盖，E4）复用 `tcIdMatches`。
34. 补充用例：`SUP-001` 含来源/关联 TDP/结果/有效 EV → 通过；`SUP` ID 非法/重复/缺来源/缺关联/引用不存在 TDP → `ERR-TEST-029`；删掉一个冻结 TC 的 `SUP` 声称替代 → 冻结 TC 缺结果仍 error；`SUP` 不补冻结计划 TDP 覆盖缺口；`SUP` 未执行无升级 → error。

**E. 评审、检查项、模板、文档与回归（PR-5）**
35. `CHECKLISTS` 含 TS-23/TS-24、TR-08/TR-09、CL-17、P1-14、P2-14、SM-15（文本关键字：TDP、oracle、冻结、补充用例、TC-ID 映射、可测性）；`checklistForStage` 两种模式均包含对应新项。
36. 范围文字：`STAGE_BRIEFS`/`STAGE_BRIEFS_SIMPLE`/`TEST_THINKING_FRAMEWORK_BRIEF`/persona（`roles.js`）/`common.ts` 中为 `CL-01..CL-17`、`P1-01..P1-14`、`P2-01..P2-14`、`SM-01..SM-15`、`TS-01..TS-24`、`TR-01..TR-09`、`CR-01..CR-18`；不再出现旧范围（`TS-01..TS-22` 等）；`gen-patch.mjs` 输出与 `cordis.patch.yml` 一致且 **preset 数不变**。
37. 评审材料：`test_code_review` 材料含冻结计划信息（hash/时间/冻结者=req-tester/assignmentId）、TDP 目录（含 digest）、TDP→TC 覆盖、TC-ID 映射；**不含** `dev-report`/开发报告/证据日志/AGENTS.md/实现说明；材料 `sources` 列对应；`reviewSubmit` 在计划冻结不一致/映射缺失/计划校验失败时拒绝；评审 preset 隔离断言仍过（未新增/改动评审 preset）。
38. 指令：test_design 简报按阶段（design-isolation vs test-implementation）内容不同，同一 `req-tester` 角色；`common.ts` 不再含"可以先看全部材料"；`req_brief` 对隔离阶段的 `req-tester` 不列本地文件路径；隔离简报含 assignmentId/白名单/禁止项；delegation hint 含隔离 assignment 提示。
39. 文档：`README.md`/`docs/SPEC.md` 含新流程（隔离 assignment、插件施加的 Host 工具层策略（restrict/guard/getAll）与“非 Host 签发证明/无读隔离”边界、fail-closed、人工例外）/工具/错误码/检查项/兼容说明（关键词断言）；既有 33 个测试文件全绿（更新夹具后）；legacy 夹具保持原语义。
40. 可选左移（PR-6）：`off` 与原行为一致；`risk` 下 P0/blocker 可 `start_left_shift` + `open_design_assignment`，普通需求拒绝；左移冻结进入 `test_design` 保持 test-implementation；设计变更阻断；非 lead/阶段不允许拒绝；左移在 Host 工具层不可用时 fail-closed（`ERR-TEST-034`）。

### 3.10 风险与缓解

| 风险 | 缓解 |
|---|---|
| 隔离 assignment 后看不到可行性/实现约束信息不足 | 材料包含可行性、技术栈、约束继承、设计冻结状态；设计阶段 CL-17/P1-14/P2-14/SM-15 把"可观察/可判定"挡在设计评审（不可测项先升级/CR）；`req_test_basis` 缺少某来源会显式标注而不是省略；测试设计 assignment 可通过 lead 走 `req_escalate` 反馈不可判定设计点（隔离 assignment 自身不发起真人确认/提问，由 lead 作为 live root Agent 执行 `userQuestions.ask`，见 `role-flow-clarification-design.md` §3.1/§4.2.1） |
| **DSH Host 工具层缺少 `restrict`/`guard`/`getAll` 或无法对 tester Agent 施加/校验**（本方案最大前置依赖；经 2026-12-18 探测当前 Host 已提供上述原语） | 能力探测与边界见 §3.1.2（引用 `docs/2026-12-18-host-capability-probe.md`）；插件实现 `isolation-policy.ts` 运行时（`TEST_DESIGN_ISOLATION_TOOL_POLICY` 单一来源、策略快照/摘要由插件计算、`attestation` 明示非 Host 签发）；探测不通过/apply 失败/`getAll` 可见集不符一律 fail-closed（`ERR-TEST-034`），不降级为提示词隔离；提供明确升级提示；真人精确接受 `test-design:isolation-unavailable` 后才可 `fallback_legacy_isolation`（审计 + warning）；真实 Host 集成测试作为运行期验收项，不在插件单测中伪造 Host 通过 |
| **无读隔离、无 Host 原生 assignment 证明**（Host 缺口，如实保留） | 隔离仅约束隔离 assignment Agent 的工具面（`read`/`write`/`pwsh`/`ask_user_question`/`subagent` 由 `restrict` 隐藏并拒绝）与插件材料通道；不宣称阻止同机其他会话读取 `codeDir`；文档/SPEC/简报如实写明；若未来 Host 提供 `toolFilter`/`open/verify/close`/读隔离，作为可选增强替换运行时实现（§3.1.2 未来最小接口），但本设计不依赖 |
| 同一 `req-tester` 先设计后实现，可能带着实现上下文或"记忆"改写设计 | 设计阶段与实现阶段由不同 assignment 承载：隔离 assignment 的 Agent 自始被施加 `restrict`+`guard`（无文件/搜索/shell/提问/子代理），冻结时 release disposer 并由 `getAll` 校验恢复基线、退出隔离；插件按 sessionID 绑定、冻结后旧 assignment/旧会话不可再取材料或提交；实现阶段按冻结 TC 哈希/映射/TR-08 校验，改计划会被拒；主控建议以新会话重新分派 `req-tester` 普通 assignment，sessionID 留痕审计 |
| `agent-instructions`/skill catalog 消息仍可能出现在隔离会话（`restrict` 只隐藏工具） | 基线：隔离简报不输出本地路径/实现内容，prompt 只含简报；增强：可选通过 `agent/pre-step` waterfall 过滤 `agent-instructions`/skill 消息（另行实现与验证，非前置）；不把工具层策略等同消息过滤，文档如实说明 |
| 冻结导致合理变更成本高/流程僵化 | `req_test_design(reopen_plan)` 让 lead 在 `test_design`（test-implementation）/`test_code_review` 重新计划并重新打开隔离 assignment、记录审计（旧评审自动失效、需重新评审）；`testing` 新场景走 append-only `SUP-NNN` 不重写计划；设计范围变化走既有 `req_change`；`reason` 必填便于审计；不新增阶段步骤给普通需求 |
| oracle 规则是启发式：误判（合法 oracle 被判空泛）或绕过（写长句但无实质） | 规则只拦截"占位/无锚点/无谓词/负向无失败信号"，不要求固定句式；错误给出可操作示例；warning 不阻断；TS-23/TR-08 人工评审 + 高风险抽样 mutation（I8，后续）；测试覆盖正例/负例并可在评审中调整词表（词表单一来源常量 + 测试） |
| 空泛覆盖规则被绕过（一个 TC 写满所有 TDP、每条写关键词） | 每个 TDP 至少一个 TC + 每个 TC 列 TDP + "映射 ≥2 个 TDP 时每个 TDP 必须有来源 ID/具体 token 在 TC 文本中" + 复制 TC 检测 + 评审 TR-08；覆盖统计与设计条目的 §6 独立核对 |
| TC-ID 扫描脆弱（动态测试名、参数化测试、生成代码） | 约定写入模板/简报/AGENTS；支持 title/name/describe/注释/`tc-map.json` 多种形式；结构化结果（OPT-07）与 `tc-map.json` 可用；legacy warning；扫描截断 fail-closed 而非静默；测试覆盖各框架 |
| 证据映射仍可被"人工说明"绕过（随便写一段话） | 人工映射说明必须 ≥8 字符、含测试名/断言与 oracle 呼应；存在性/负向 TC 要求失败信号；TS-23/TR-08 评审；结构化结果优先（有 parsedSummary 时必须匹配，不能再靠文字）；同一 EV 共享需每个 TC 各自映射 |
| 冻结后磁盘改动/并发写导致状态与文件不一致 | 冻结校验以磁盘内容 + artifacts 哈希 + state 冻结字段（含 FrozenAssignmentId/FrozenBy）三方比对；`artifactAction` 对 test-plan 在锁内重校验策略可见集 + basis + 校验并冻结+释放策略+关闭 assignment；`withState` 统一写；新校验在 `test_design`/`test_code_review`/`testing`/`ga_analysis` 都跑 `frozenPlanBlockers` |
| 与 OPT-01/OPT-07/OPT-09/第 14～18/31～43 项冲突或重复造轮子 | 复用 design-registry、review-input 隔离投递模型、OPT-07 `ParsedEvidence`/`mapCasesToTestCases`/`ERR-EVID-004`、OPT-09 缓存/memo（把新 state 字段纳入 `FACT_FIELDS_BY_KIND`）、既有缺陷/CR/批次；不新建阶段、不新建结构化模型、不重做 red-green 链；§2.3 列明关系 |
| 既有 278+ 测试/33 个测试文件因 enforced 默认与大范围文字改动回归 | 新校验全部在 enforced 分支；legacy 输出逐字不变；共享 fixture 先更新并保留 legacy 断言；PR 逐层合并、每 PR 跑全量；范围文字一次性在 5～7 个同步点改全，若 OPT-03 已落地用生成器 `--check` 防漂移 |
| 性能/复杂度：每次门禁重算 TDP/扫描测试文件 | TDP/注册表是纯内存小计算；扫描器限目录/文件数/大小并跳过缓存与产物目录；结果可按代码指纹 memo（OPT-09 `GateContext`）；`testCodeFingerprint` 已使测试代码变化失效；不把扫描放进每次 `req_status`（仅在门禁/材料/评审提交时）；`canAdvance` 不调用运行时（同步纯 state 校验），工具层策略的 `getAll`/apply/release 只在 `agent/created`（或 preset 恢复）、open/对已存活 tester、basis/submit/doctor 执行 |
| 状态锁/并发（A1/J7） | 新材料投递、assignment 记录与冻结走 `withState`；`req_test_basis`/`req_artifact(test-plan)` 在锁内复核 basisHash/digest 与策略可见集；不新增 `withLock`+`saveState` 旁路；与 OPT-05 锁升级兼容；reopen 先校验运行时能力并在锁内写 state，如果写失败把已写 assignment 标记 aborted（不涉及不存在的 Host open/close 补偿） |
| 设计材料泄露实现信息（间接：约束升级含测试/缺陷） | 材料只列设计约束引用的 ESC acceptedItems；排除测试/缺陷阶段升级；单测用真实实现字符串做 `doesNotMatch` 反例；`test_code_review` 材料不含 dev-report/证据 |
| 测试设计承担了设计者不擅长的"可测性"职责 | CL-17/P1-14/P2-14/SM-15 在设计评审要求设计者给出可观察语义；隔离 assignment 中的 `req-tester` 只能反馈不可判定点给主控，由 lead 走设计修订/CR/升级；不要求其读代码 |
| 新工具/角色增加上下文与维护成本 | 不新增角色/preset（角色数与 preset 数不变，避免委托路径/角色清单扩散）；新增的是 assignment 状态机与工具层策略运行时，集中在 `test-design-assignment.ts`/`isolation-policy.ts`/`service/test-design.ts`；`req_test_design` 仅在打开/取消/重开/例外时使用；简报/模板明确边界；persona 与检查项范围由同步点统一维护（或 OPT-03 生成） |
| 误新增角色/改动 preset 数或 `STAGE_META` 作者 | 验收测试 A.1 锁死：`ROLES`/`DELEGABLE_PRESETS`/`cordis.patch.yml` preset 数与 `STAGE_META.test_design.author` 断言；代码评审检查 PR 不触碰 `roles.js` 角色清单/`gen-patch.mjs`/`cordis.patch.yml`；回归 `test/isolation.test.mjs` 与 `test/plugin.test.mjs` |
| 旧需求/legacy 被新规则误伤或 enforced 被静默降级 | 新字段可选，legacy 输出逐字不变；降级只有真人精确 `acceptedItems=["test-design:isolation-unavailable"]` 后的显式 `fallback_legacy_isolation`（记录升级 ID/审计/warning）；`testDesignIsolation` 保留在 state，插件回退不自动改 enforced；gate 对 enforced 未冻结/工具层能力不可用给出明确阻断与升级提示 |

---

## 4. 与 TODO 条目映射

固定使用 TODO 第 44～49 项编号：**44 隔离 assignment 与材料通道；45 测试点目录/强 oracle；46 冻结与实现分离；47 TC 身份；48 评审/模板/检查项；49 可选左移**。其中**第 44 项标题/目标已按最新评审修改为“现有 req_tester 的隔离 assignment”，不新增角色/preset**（复用 `req-tester` + `requirement-tester` preset，隔离由插件通过 Host 工具层 `restrict`/`guard`/`getAll` 强制并 fail-closed，依据 `docs/2026-12-18-host-capability-probe.md`）；`TODO.md` 原文若仍写“新增隔离角色/预设”，实施时以本设计为准并在实施 PR 中同步 TODO 第 44 项描述（本次修订只改本设计文档）。

| TODO | 本章节 |
|---|---|
| 第 44 项（按最新评审）现有 req_tester 的隔离 assignment 与设计侧材料通道（P0） | §3.1（角色保持不变、assignment 模型/工具层策略（restrict/guard/getAll）与边界/fail-closed/材料/指令）、§3.6 兼容、§3.8 PR-1 |
| 第 45 项 设计驱动测试点目录与强 oracle 校验（P0） | §3.2（TDP/oracle/模板/可测性）、§3.8 PR-2 |
| 第 46 项 测试计划冻结与测试实现分离（P0） | §3.3（state/流程/门禁/reopen/补充用例）、§3.8 PR-3 |
| 第 47 项 TC 身份贯穿测试代码与执行证据（P0） | §3.4（映射/证据/严格结论/OPT-07 互操作）、§3.8 PR-4 |
| 第 48 项 测试代码评审/模板/指令/检查项补强（P1） | §3.5（checklist/材料/模板/指令/同步点/文档）、§3.8 PR-5 |
| 第 49 项 可选：高风险需求测试设计左移策略（P2） | §3.7、§3.8 PR-6 |
