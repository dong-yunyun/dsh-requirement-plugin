# 流程、角色与澄清一致性设计（ROLE-FLOW-CLARIFICATION）

> 关联 TODO 第 65～77 项（第三轮评审 `third-review-todo.md` 的 §J 单步角色与整体流程深审、§K 需求澄清角色专项深审）。修订日期：2026-12-18。设计基线：当前仓库工作树（2026-12-18 复核，`index.js`、`roles.js`、`src/**` 行号以本轮 `read` 结果为准）。
>
> 关联既有设计（先读、直接复用，不重复设计）：
> - `docs/2026-12-18-plugin-optimization-design.md`（OPT-01 结构化交付件、OPT-02 错误码、OPT-05 跨进程锁/迁移、OPT-08 批次、OPT-09 缓存、OPT-10 nextActions/策略、OPT-12 脱敏/信任边界；TODO 31～43 的 A/E/F 与 §J8 的接口补充）；
> - `docs/2026-12-18-nfr-test-evidence-design.md`（Evidence schema v2、`nfrEvidenceBlockers`/`testCaseEvidenceBlockers`/`stageEvidenceBlockers`/`staleReviewBlockers`、TODO 51～64）；
> - `docs/2026-12-18-nfr-applicability-challenge-design.md`（TODO 50 / H3 零适用 NFR 与 16 类适用性挑战、优先级确认）；
> - `docs/2026-12-18-test-design-isolation-design.md`（TODO 44～49 / I5：既有 `req-tester` 的隔离 assignment、TDP、计划冻结、TC 身份/证据映射；按最新评审口径不新增、不引用已废弃的 `req-test-designer`）；
> - `docs/2026-12-18-design-implementation-consistency-design.md`（L/M 两阶段设计与设计—实现一致性；本设计只交接 `packetVersion`、`designHash` 与确认链接口，不重写 M1/M7）。
>
> 本设计**只新增设计文档**，不改源码/测试/lib、不运行测试、不 git commit/push。文中接口均为实施草案，合入时以当时 HEAD 为准。
>
> 命名约定：错误码统一 `ERR-<域>-NNN`（`ERR-` 前缀，不占用 `REQ-001`/`UI-001`/`TC-001`/`CL-01`/`CR-01` 等交付件实体 ID）；新增错误码避开已占用/已预留号段（见 §2.5 占用说明），合入时以 OPT-02 `ISSUE_CODES` 为单一事实源，域内顺延、永不复用。本设计新增域 `CONF`、`HOT`、`GA`、`ROLE`，扩展 `CLAR`/`REV`/`STORE`/`ART`/`GIT`/`DEF` 号段。

> **修订记录**
> - **2026-12-18 r2（用户最新评审）**：
>   1. **K11（TODO 74）增加语义变化分类**：新增 `PacketChangeClass`（`wording-format` / `semantic` + 语义域）、基于结构化 packet 语义模型差异的确定性分类、`invalidationMatrix` 细粒度失效与最小受影响集；与 CR `impact`、J4 append-only 历史、F5–F8、OPT-08 批次、M1 设计版本、TODO 91 指纹/ChangeClass、TODO 60 `staleReview`、TODO 83 证据设计版本共用同一变更分类事实源（§3.3、§3.5、§4.3、§4.10 及 §2.5/§5/§6/§7/§8/§9/§10 同步）。
>   2. **J1（TODO 65）适用性判定必须先改为结构化事实来源**：新增 `src/applicability-facts.ts`（`ApplicabilityFacts`/`deriveApplicabilityFacts`/`checklistItemApplicability`）；J1 的 required/naAllowed/NA 门禁依赖结构化事实并在锁内重算，事实来源未落地前 J1 不单独上线（§4.1、§3.5、§7 及相应章节同步）。
>   3. I5 引用按最新评审口径改为既有 `req-tester` 的隔离 assignment（不新增/不引用已废弃的 `req-test-designer`）。
> - **2026-12-18 r3（依据 `docs/2026-12-18-host-capability-probe.md` 修订 J2 确认链）**：
>   1. **删除不存在的 Host 确认 API 依赖**：Host 的 `ask_user_question`/`userQuestions` 不返回 `confirmationId`/`answerId`，无 `findAnswer`/verify API，无回答者身份认证，也不证明“回答者=需求提出人”。原 `src/host-confirmation.ts` 的 `HostConfirmationSource.find()/HostConfirmationEvent` 适配模型改为**插件发起的真实 UI 问答桥**：插件工具在 `execute` 内通过 `ctx.get('userQuestions').ask({questions, agent: exec.agent, signal, wait:{callId}})` 发起阻塞式 UI 问答，答案由 UI 直接返回插件代码（不经 lead 模型）；`ask()` 要求精确的 live **root** Agent，子代理 origin 被拒（`DELEGATED_CALLER`），headless/无 answerer 返回 `NO_PROVIDER`。
>   2. **插件自签发一次性确认记录**：`confirmationId` 由插件在 `ask` 返回后生成并写入 `ConfirmationRecord`，记录 `requirementId`、`item/action`、问题/选项摘要 hash、`stateDigest`/state 版本、答案、`answeredAt`、`sessionID`、`callId`、`policyVersion`、一次性 `nonce`、`expiresAt`；消费时校验存在/未用/未过期/摘要/nonce/state 版本。lead 模型不能签发、不能代填答案、不能伪造 `confirmationId`（客户端传入的 `confirmationId` 只作为对既有插件记录的引用校验，不采信自填凭证）。
>   3. **信任档位修正为两档**：`host-ui-answered`（`source:"plugin-ask"`，经 Host 中介的真实 UI 回答，**不证明回答者身份**）与 `lead-attested`（主控代录）。`requireHost`/高风险动作（范围确认、真人裁决/豁免、热修授权、策略降档、缺陷第二判断）在 `userQuestions` 缺失/无 answerer/非 live root/ask 失败时 fail-closed；普通动作可 `lead-attested` 兜底并显式标 `trust:"lead-attested"`；任何 `lead-attested` 高风险项不得宣称真人确认，记入 GA 残余风险。
>   4. **最小 Host 接口仅作为未来增强**（`userQuestions.ask` 返回 Host 签发 `confirmationId`/`answerId` 并持久化/提供 verify、用户主体认证），非本设计前置；同步 §2.2/§2.3/§2.5/§3.1/§3.5/§4.2/§4.7/§4.8/§5/§6/§7/§8/§9/§10/§11 与 J3/K5/K8 的来源绑定（`ConfirmationRecord`/`confirmationId` 引用）。
>   5. **与 I5 隔离的一致性**：隔离 `design-isolation` assignment 不发起真人确认/提问（`ask_user_question` 被 `restrict` 屏蔽，`req_question`/`req_escalate`/`req_scope_confirm` 被 `guard` 拒绝，且子代理 origin 本身会被 `ask` 拒绝）；如隔离测试设计需要真人确认，由主控（live root Agent）通过确认工具发起 `ask` 后再把结果/材料投递给隔离 assignment（见 `docs/2026-12-18-test-design-isolation-design.md` §3.1.2）。

## 0. 决策摘要（TL;DR）

1. **先封授权与交付绕过，再改流程体验**：J1（检查项全 NA）、J2（真人确认链）、J5（GA 分析 fallback）、J8（分支/工作区/HEAD 交付）为第一批；K1～K4 的源头一致性与重复 ID 同期封装为第一批内的澄清基础 PR；J13 与 K12 的排序在 §7.1 合并成一套路线图，两组顺序均保留可追溯。
2. **一个信任边界两档标注**：插件工具发起的真实 UI 问答记 `host-ui-answered`（插件调用 Host `userQuestions.ask`，**由 Host 中介的 UI 回答**，不等于回答者身份证明；`confirmationId` 由**插件**在 ask 返回后签发并记录一次性确认记录）；无法走 UI 问答时记 `lead-attested`（主控代录/兜底，**不是独立真人证明**）。`requireHost` 或高风险动作（范围确认、真人裁决/豁免、热修授权、策略降档、缺陷第二判断）在 `userQuestions` 缺失/无 answerer/非 live root/ask 失败时 fail-closed；普通动作可 `lead-attested` 兜底但显式标 `trust:"lead-attested"`。高风险豁免（`policy:` 降档、`smoke:browser`、`scope:`/`file:`、高风险 NFR 的接受等）不得宣称强身份验证，并在 GA/评审材料中显式列出“未独立验证的接受项”。`confirmationId` 绝不采信客户端自填，必须对应 state 中插件签发的未用/未过期记录。
3. **问题模型与事实源收口**：`Question` v2 增加候选/推荐/版本/回答历史/`answeredBy`/`confirmationId`/`disposition`；`questionsRevision` 驱动范围与评审失效（K1）。所有已答问题编译进版本化 `ClarificationPacket`，`qa.md` 只作审计输入（K2/K11）；下游作者/评审/测试只消费同一 `packetVersion`。**2026-12-18 修订**：packet 增加语义模型摘要 `semanticHash` 与 **语义变化分类**（`PacketChangeClass`：`wording-format`/`semantic` + 语义域）：组成字段变化恒产生新 `packetVersion`/`packetHash` 并留审计；但下游失效按结构化语义差异分级——`wording-format` 不使设计/代码评审/测试计划/测试代码/验证证据失效，`semantic` 按 `invalidationMatrix` 只使受影响域失效（§4.10）。
4. **历史只追加、ID 永不复用**：CR 不再物理删除下游交付件/评审，改为 `superseded` 标记 + active 选择；版本、轮次、F/OBS/Q/BUG/EV/CR/ESC/CONF 全部用持久计数器/历史最大值分配（J4）；损坏 state 目录显式报错、ID 从目录名/持久序列分配、绝不覆盖（J9）。
5. **提取核心语义为硬校验，数量指标降级**：新需求（`workflowVersion: 2`）下技术栈未确认、ANG 行无结论、逐角度不做项缺行/占位、验收语义缺来源、可行性结论非枚举/依据为空、重复 REQ ID 均为 error；候选≥8/范围外≥5/NFR 行数等数量指标由“风险派生覆盖”替代（K6/K7/K10），旧需求保持 legacy 行为并可显式迁移，不用“旧夹具”永久软放行。
6. **评审/材料/澄清三处的共同缺口用单一基础模型补齐**：检查项元数据 `required/naAllowed/naFactKey/counterProof`（J1）；**J1 的适用性事实必须先由结构化事实来源派生**（新增 `src/applicability-facts.ts`：`ApplicabilityFacts`/`deriveApplicabilityFacts`/`checklistItemApplicability`；优先消费 OPT-01 结构化 payload、design-registry/DesignGraph、state 结构化字段、H3 `nfrApplicability` 等，不从 Markdown 关键词或评审人自述推导；事实来源未落地前 J1 不单独上线）；问题/确认/packet/历史/证据引用等新模块（`src/question-model.ts`、`src/confirmations.ts`、`src/clarification-packet.ts`、`src/history.ts`、`src/review-evidence.ts`），以及 K11 的语义变化分类/共享失效矩阵（`src/packet-change.ts`、`src/change-impact.ts`），各服务只调用，不各写一套。
7. **热修是轻量但有门槛的短流程**：`testing` 后直接 `ga_analysis`（删除“事后补设计”的异常分支），`hotfix-note` 作为最小入口包（问题/根因假设/影响面/复现 TC/授权/回滚与验证策略）在 `req_dev_start` 前强制存在（J10/K9）。
8. **角色细节按风险收紧**：未知 preset fail-closed（`leadPresets` 显式允许）、自动续跑改阶段预算+无进展预算+总硬上限、`AGENTS.md` 保留用户区并覆盖前显式确认、blocker/争议缺陷需第二判断、GA 分析空列表需理由（J11）。
9. **J8 并入 TODO 33，不新增条目**：本设计给出 `req_verify` 分支校验与 testing/ga_analysis/GA 出口的统一 `branchAndCleanBlockers` 接口。J12 保持项不改。
10. **实施顺序（详见 §7）**：基础（workflowVersion/counters/scan）→ **适用性结构化事实来源（J1 前置，PR-2A）** → 授权与确认链（J1/J2/J3/K5/K8/J5/J8/K1/K3，其中 J1 依赖 PR-2A）→ 历史与状态（J4/J9）→ 包与一致性（K4/K2/K11：packet 语义模型+语义变化分类先于 K11 失效矩阵/下游消费，K7）→ 材料与并发（J6/J7）→ 语义收紧与角色（K6/K10/J10/K9/J11）→ 全套回归与文档同步。**K11 语义变化分类与共享失效矩阵（`src/change-impact.ts`）属于 P0 基础的单源能力，被 CR/M1/91/60/83/OPT-08 复用，不得另写第二套判断。**

---

## 1. 背景、目标、非目标与设计原则

### 1.1 现状复核（与 §J/§K 对应）

| 现象 | 源码定位（2026-12-18 工作树） | 归属条目 |
|---|---|---|
| `normalizeChecklist` 接受任意 `pass/fail/na`，批准只排除 `fail`；证据正则 `/[#：:\/.]|md/i` 过宽 | `src/service/review.ts:114-150,217-230`；`src/constants.ts:1378-1381,1402-1527` | J1 → 65（A5.1 并入 TODO 41） |
| `req_scope_confirm` 的 `confirmedBy` 取输入或 `proposer`；`req_escalate(resolve)` 由主控自填；`driveAction(bind)` 可接管会话 | `src/service/clarify.ts:155-253`；`src/service/ga.ts:197-311,472-501` | J2 → 66 |
| 技术栈确认仅 warning，且只扫「确认」二字；`question.add` 仅 clarifier，简易模式补问路径缺失 | `src/validation.ts:262-284`；`src/service/clarify.ts:55-116`；`src/validation.ts:2101` | J3 → 66 |
| `invalidateDownstream` 删除 artifacts 并过滤 reviews；`next*Id`/`nextReviewRound` 按当前数量生成 | `src/service/ga.ts:71-85`；`src/store.ts:373-409` | J4 → 67 |
| `req_improvement(fail)` 仅主控自述即可 `failed_recorded`；空列表完成无理由；GA 文档不含 `gaAnalysis.status` | `src/service/ga.ts:512-626,329-410`；`src/improvements.ts:519-530`；`src/types.ts:318-323` | J5 → 68 |
| `assertReviewInput` 对普通评审只比 `artifactHash`、对 GA 分析跳过 hash；`reviewSubmit` 不重建 digest | `src/service/review-input.ts:354-379,535-577,657-685`；`src/service/review.ts:295-390` | J6 → 69 |
| `artifactAction` 在锁外校验/加载，锁内只复查冻结澄清哈希；`listStates` 吞异常，`nextRequirementId` 依赖它 | `src/service/clarify.ts:309-410`；`src/store.ts:108-133,329-339` | J7/J9 → 70 |
| 热修 `testing→design_p1`；`hotfix-note` 非必需、模板无授权/回滚/复现字段 | `src/gates.ts:37-52`；`src/constants.ts:137-142`；`src/service/clarify.ts:273-307`；`src/validation.ts:3276-3290` | J10/K9 → 71 |
| 未知 preset 映射 lead；`maxAutoContinuations=20` 为总预算；`writeAgentsGuide` 覆盖带 marker 的文件；tester 自提自验 blocker 无第二判断 | `roles.js:394-400`；`index.js:76-95,1120-1196,1292,1380`；`src/service/clarify.ts:255-271` | J11 → 72 |
| `questionAction` 不改 `scope.frozen`/评审哈希；下游输入无 `qa.md`；scope 不绑 feasibility；重复 REQ 被去重；registry.errors 未合并 | `src/service/clarify.ts:55-153`；`src/service/common.ts:303-348`；`src/validation.ts:955-986,1283-1303,1396-1404` | K1～K4 → 73～76 |
| 可行性 verdict 子串误判；依据/风险章只查标题；数量硬指标（≥8/≥5/8 行/6 类/至少一适用） | `src/validation.ts:1413-1441,1382-1390,885-913`；`src/validation.ts:1263-1406` | K6/K7/K10 → 77 |
| 开发出口检查工作区，但 testing/ga_analysis/GA 不检查分支/干净/HEAD；`req_verify` 不校验分支 | `src/gates.ts:408-448,470-526`；`src/service/dev.ts:304-409`；`src/git.ts:254-312` | J8 → 并入 33 |
| 角色能力隔离、`assertRole`/`assertStage`、双评审、材料分页/hash、`partsRead` 校验 | `roles.js:371-386`；`src/service/common.ts:49-87`；`src/service/review-input.ts:535-577,657-685`；`src/git.ts:281-312` | J12 保持，不改 |

### 1.2 目标

1. 让评审结论、真人确认、问题/回答、范围冻结、可行性、验收语义、技术栈与下游消费形成**一条可追溯、可失效、可校验的链**，而不是五份可能互相矛盾的自述。
2. 让“谁确认了什么”有明确信任档位：插件发起的真实 UI 问答保存插件签发的一次性确认记录并校验；无 `userQuestions`/无 answerer/非 live root 时高风险动作 fail-closed，普通动作诚实标注 `lead-attested`，高风险条目不得冒充强身份验证、记入 GA 残余风险。
3. 让历史（CR 前后交付件、评审轮次、意见/观察/问题/缺陷/证据/确认）只追加、不丢、不复用 ID。
4. 让新需求的关键语义为硬校验、数量指标让位于风险派生；旧需求按创建版本兼容且可迁移。
5. 让交付入口/出口统一检查分支、工作区、HEAD 与证据，避免未提交内容或错误分支进入交付。
6. 所有新增规则落在少数共享模块与单一门禁函数，避免再出现“每处各写一套正则/扫描”。

### 1.3 非目标

- 不重写 OPT-01 结构化交付件（`req-artifact` 围栏块）、OPT-02 错误码注册表、OPT-05 状态锁/迁移/归档、OPT-08 批次、OPT-09 缓存、OPT-10 nextActions/策略档位、OPT-12 脱敏与路径安全；本设计只在接口处接入（如 packet 提供 payload 来源、确认记录进状态、错误码登记）。
- 不重做 TODO 50（H3）的 16 类 NFR 适用性挑战、TODO 44～49（I5，按最新评审为既有 `req-tester` 的隔离 assignment）的 TDP/计划冻结/TC 映射、TODO 51～64 的 Evidence v2 与统一证据矩阵；本设计只接 `nfrApplicabilityMode`、`testDesignIsolation`、`evidencePolicy` 与 `implementationInput` 字段。J1 只读 H3 的 `state.nfrApplicability` 作为结构化事实之一，不重建 H3 校验。
- 不重写 M1/M7 的设计版本绑定（`designRevision`/`implementationInput`）；本设计只提供 `packetVersion`/`clarificationPacket` 并用其填充 M1/M7 所需字段。
- 不新增固定命令槽位、不新增重型审批层（例如评审前强制人类会议）；确认链依赖 Host 现有的 `userQuestions.ask` 作为 UI 问答通道（不要求 Host 新增确认/verify API，也不假设 Host 签发 `confirmationId` 或证明回答者身份）；该通道不可用时高风险动作 fail-closed、普通动作 `lead-attested` 兜底，不阻塞插件启动。
- 不改设计文档、不改 TODO/third-review-todo、不改源码/测试/lib、不运行测试、不提交 git。
- 不把“主控代录”包装成密码学身份验证；不承诺插件能在无 Host 支持时证明屏幕另一端是人。

### 1.4 设计原则

| 原则 | 落地要求 |
|---|---|
| 单一事实源 | 冻结输入 = `ClarificationPacket`（版本化）；`qa.md`/原始需求/评审记录是审计输入，不再与 packet 竞争“当前事实” |
| 信任分级显式化 | 每个确认记录带 `source`/`trustLevel`，由服务端推导、不取客户端值；展示面/GA 输出必须可见 |
| 失效由数据驱动 | 问题 revision、范围冻结、可行性 hash、packet hash、交付件哈希任一变化 → 相关批准自动失效，不靠“回答时间”猜 |
| 历史只追加 | 不物理删除 artifact/review/finding/observation；active 选择与 supersede 链分离；ID/版本单调 |
| 新要求硬校验、旧需求可迁移 | `state.workflowVersion`（缺省 1/legacy，新需求 2）决定新增严格规则；安全底线（重复 ID、锁内复查、损坏 state、ID 不复用）不分版本 |
| 失败封闭 | 插件 UI 问答失败（`userQuestions` 缺失/无 answerer/非 live root/ask 抛错）、确认记录校验失败、阶段变化、材料变化、损坏 state、非法枚举一律拒绝并给出错误码，不降级为通过 |
| 不重复实现 | 证据引用、确认链、问题模型、packet、历史、分支检查各只有一处实现；评审/门禁/服务共用 |
| 按风险加负担 | NA 只限条件项；反证说明只限高风险项；确认链不要求每个普通问题都走 UI 问答（普通可 lead-attested 兜底，高风险动作必须走插件发起的 ask）；K10 去掉无意义数量门槛 |

### 1.5 固定 TODO 映射表

| 条目 | TODO | 本设计章节 | 设计文档/归属 |
|---|---|---|---|
| J1 评审清单核心项禁止 NA/强制适用性（2026-12-18 修订：先建结构化适用性事实来源） | 65 | §4.1（4.1.0 事实来源 + 4.1.1 门禁） | 本设计 |
| J2 + J3 + K5 + K8 真人确认链、问题模型与来源绑定 | 66 | §4.2 | 本设计 |
| J4 CR 历史 append-only 与 ID/版本单调 | 67 | §4.3 | 本设计 |
| J5 + J11-analyst GA 分析 fallback 与无改进项依据 | 68 | §4.4 | 本设计 |
| J6 评审/GA 分析提交时 digest 复核 | 69 | §4.5 | 本设计 |
| J7 + J9 交付件提交原子性与损坏 state 安全 | 70 | §4.6 | 本设计 |
| J10 + K9 热修流程语义与最小入口 | 71 | §4.7 | 本设计 |
| J11 其余各角色执行细节 | 72 | §4.8 | 本设计 |
| K1 问题集 revision 与范围/评审失效 | 73 | §4.9 | 本设计 |
| K2 + K11 问答编译进冻结澄清包 + ClarificationPacket（2026-12-18 修订：新增语义变化分类与分域失效） | 74 | §4.10 | 本设计 |
| K3 scope 绑定 feasibilityHash/conditionsHash/questionsRevision | 75 | §4.11 | 本设计 |
| K4 重复 REQ ID 拒绝与 registry.errors 合并 | 76 | §4.12 | 本设计 |
| K6 + K7 + K10 澄清硬要求分层/严格结论/模板减重 | 77 | §4.13 | 本设计 |
| J8 分支/工作区/HEAD 交付检查 | 并入 33（不另设条目） | §4.14 | 本设计接口补充 + TODO 33 |
| J12 保持项 | 保持，不改 | §4.15 | — |
| J13 顺序 + K12 顺序与 7 场景 | 路线图 | §7 | 本设计 |

---

## 2. 总体方案与信任边界

### 2.1 问题本质：五套事实源与四类信任假设

现状中“当前事实”散落在：① `requirement.md` 原始描述；② `state.questions` + `qa.md`；③ `clarification.md`/`design-simple.md`；④ `feasibility.md`；⑤ `state.scope`/`state.feasibility` 快照。它们之间没有版本/hash 关系：问题回答可以只停在 `qa.md`（K2）；scope 不绑 feasibility（K3）；技术栈只靠“确认”字样（J3/K8）；验收语义没有来源（K8）。

同时存在四类被当成“真人确认”的东西：插件经 Host `userQuestions.ask` 取得的中介 UI 回答（不等同回答者身份）、主控代录（`confirmedBy`/`decision`/`acceptedItems`）、角色自述（作者写“提出人确认”）、以及会话归属（`leadSessionID`）。本设计把它们分档，并把前三类落成结构化记录；`leadSessionID` 只保留“路由归属”，不再暗示授权。

### 2.2 目标数据流

```
插件工具（req_scope_confirm / req_escalate(resolve) / req_question(answer) / 热修授权 / 缺陷第二判断）
        │  工具 execute 内调用 ctx.get('userQuestions').ask(
        │     {questions: 从可信 state 派生（需求ID/待确认项或动作/state 版本或hash/一次性 nonce/Approve|Reject 标签）,
        │      agent: exec.agent, signal: exec.signal, wait:{callId: exec.callId}})
        │  要求精确 live root Agent；答案由 UI 直接返回插件代码（不经 lead 模型）
        │  ask 返回后插件签发一次性 confirmationId 并记录：
        │     requirementId/item/action/问题选项摘要hash/stateDigest/答案/answeredAt/sessionID/callId/policyVersion/nonce
        │  （无 userQuestions/无 answerer/非 live root/ask 失败：高风险+requireHost → fail-closed；普通 → lead-attested 兜底）
        ▼
req_question(add/answer/dispose) ──▶ Question v2（options/recommended/revision/answerHistory/disposition）
        │                                    │
        │                                    ▼
        │                         questionsRevision++（语义性问题 add/answer/改答）
        │                                    │
req_scope_confirm / req_escalate(resolve)    │ 使 scope.frozen=false、相关评审失效（K1）
        │   └── ConfirmationRecord(CONF-NNN, source:"plugin-ask"|"lead-recorded", trustLevel)
        ▼
ClarificationPacket vN（clarificationHash/feasibilityHash/conditionsHash/questionsRevision/packetHash）
        │  ← 编译：REQ/验收语义+来源/范围/NFR/技术栈/可行性/问题处置/确认
        ├──▶ 设计/开发/测试作者 brief：只消费 packet + 冻结交付件（packetVersion 写入 ArtifactRecord）
        ├──▶ 评审材料/评审哈希：包含 packetHash；提交时重建材料比 digest（J6）
        ├──▶ implementationInput（M7）/Evidence designRevision（M1）：记录 packetVersion
        └──▶ reviewSubmit / gates / req_advance：packet 当前、scope 当前、分支/工作区/历史当前
```

### 2.3 信任边界模型（J2 核心）

**Host 能力事实（2026-12-18 实测，见 `docs/2026-12-18-host-capability-probe.md`）**：
- `ask_user_question` 只返回 `{answers:[{id, selected:[], custom?}]}`，**没有** `confirmationId`/`answerId`/签名；`userQuestions` 的请求/答案也无身份/凭证字段。
- 插件可在工具 `execute` 内取 `ctx.get('userQuestions')`，调用 `ask({questions, agent: exec.agent, signal: exec.signal, wait:{callId: exec.callId}})` 发起**阻塞式真实 UI 问答**，答案由 UI 直接返回插件代码（不经 lead 模型）；`ask()` 以 `agent` 调用时必须是**精确的 live root Agent**，子代理 origin 会被 `DELEGATED_CALLER` 拒绝；headless/无 answerer 返回 `NO_PROVIDER`。
- Host **不校验**回答者是否为需求提出人，只代表当前 Session 的已连接 UI 客户端；没有回答者身份认证。
- Host 无 `findAnswer/verify` 类确认查询 API；`dsh-user-approval` 只表达 allowed-once/rejected 权限语义，不作为通用确认链（见 §9.1）。

| 档位 | 来源 | 生成方式 | 能证明什么 | 不能证明什么 | 展示要求 |
|---|---|---|---|---|---|
| `host-ui-answered` | `source: "plugin-ask"` | 插件工具在 `execute` 内调用 Host `userQuestions.ask`（live root Agent、阻塞式），UI 返回答案后由**插件**签发一次性 `confirmationId` 并记录问题/选项摘要 hash、state digest、答案、`answeredAt`、`sessionID`、`callId`、策略版本、`nonce` | 插件经 Host 中介向当前 Session 的已连接 UI 发问并拿到回答，答案摘要与记录一致（可审计可消费校验） | **不证明**回答者是否需求提出人本人（无身份认证）；不证明“屏幕对面是人”；不替代业务正确性；`confirmationId` 不是 Host 签发/不可伪造凭证 | 显示 `confirmationId` 摘要与“Host 中介 UI 回答（不验证回答者身份）”标注；不写“真人已确认/身份已验证” |
| `lead-attested` | `source: "lead-recorded"` | 主控调用工具代录 `confirmedBy`/`answer`/`acceptedItems`（无 UI 问答或普通动作兜底） | 主控会话记录了这条确认 | **不是独立真人证明**；AI 主控可写任意文本 | 必须标注“主控代录、非独立真人证明”；高风险接受项进入 GA「未独立验证的接受项」/残余风险 |
| 角色自述 | — | 交付件 Markdown 中的“提出人确认”文字 | 作者声称 | 不进入确认链，不作为门禁依据（v2） | 仅作说明 |

**插件侧确认链（`src/host-confirmation.ts` + `src/confirmations.ts`）**：

```ts
// src/host-confirmation.ts：Host userQuestions 桥（薄适配；service 不直接依赖 Host 对象）
export interface HostAskQuestion {
  id: string;                 // 插件生成，如 "confirm" / "item-1"
  header?: string;
  question: string;           // 由插件从可信 state 渲染
  options?: Array<{ label: string; description?: string }>;
  multiSelect?: boolean;
}
export interface HostAskAnswer { id: string; selected: string[]; custom?: string; }
export interface HostQuestionsBridge {
  /** 探测结果（不是配置声明）：ctx.get('userQuestions') 是否存在且提供 ask()。 */
  probe(): { available: boolean; reason?: string };
  /** 阻塞式发问；必须传精确 live root Agent；无 answerer/非 root/失败抛 ErrConfAsk。 */
  ask(input: { questions: HostAskQuestion[]; agent: unknown; signal?: AbortSignal; callId?: string }): Promise<{ answers: HostAskAnswer[] }>;
}
export function resolveHostQuestionsBridge(ctx: unknown): HostQuestionsBridge;
```

- 发起方式：插件确认类工具（`req_scope_confirm`、`req_escalate(resolve)`、`req_question(answer)`、热修授权、缺陷第二判断、策略降档）在 `execute` 内把 `ctx.get('userQuestions')` 经 `src/host-confirmation.ts` 适配；服务通过注入的桥 + `{agent: exec.agent, signal: exec.signal, callId: exec.callId}` 调用 `ask()`，`wait:{callId}` 与工具调用 id 绑定。**不**读取聊天历史/模型消息拼凑“真人证明”；探测失败/抛异常视为不可用（不阻断插件启动）。
- 问题由可信 state 派生：需求 ID、待确认项/动作摘要、state 版本与 digest（`questionsRevision`/`scope`/`escalation`/`hotfix` 等）、一次性 `nonce`、明确的 `Approve`/`Reject` 标签（可附自定义理由）。问题文本/选项 digest 由插件计算并写入记录，供消费时比对，防止“换问题/换选项”。
- 确认记录：`ask` 返回后，插件签发一次性 `confirmationId`（插件生成，非 Host 提供），在 `state.confirmations` 创建 `ConfirmationRecord`（字段见 §3.1：`requirementId`、`target/action`、`questionDigest`、`stateDigest`、`answer`/`answerHash`、`answeredAt`、`sessionID`、`callId`、`policyVersion`、`nonce`、`expiresAt`、`usedAt?`、`consumedBy?`）。消费时校验：记录存在、`confirmationId` 未被使用、未过期、`questionDigest`/`stateDigest`/`nonce`/`policyVersion` 与当前一致、`target` 与动作一致；任一不符拒绝 `ERR-CONF-002`。
- **lead 不得/无法代填**：lead 模型只能触发工具；问题的生成与 `confirmationId` 的签发都在 `ask` 返回之后由插件代码完成；答案只来自 UI 返回。工具输入中的 `confirmationId` 只能作为对“既有插件签发记录”的**引用**（必须命中未用/未过期/摘要/state 版本校验），客户端自填/伪造 `confirmationId` 一律拒绝 `ERR-CONF-002`；lead 不能通过参数注入答案（`answer`/`selected`/`decision` 由插件记录，不取客户端值；`acceptedItems`/`reason` 等是待确认动作本身，须与 ask 的问题摘要绑定）。
- 配置 `confirmations: { requireHost?: boolean }`（默认 `false`；仅 operator 配置可改，AI/主控不能通过工具改）。`requireHost=true`：范围确认/裁决/豁免/热修授权等必须为 `host-ui-answered`（`plugin-ask`）；`userQuestions` 不可用/无 answerer/非 live root/ask 失败 → 直接拒绝 `ERR-CONF-004`/`ERR-CONF-007`；普通问答无 UI 能力 → `ERR-CONF-001`。默认 `false` 时：
  - **高风险动作**（范围确认、`req_escalate(resolve)` 的真人裁决/豁免、热修授权、策略降档、缺陷第二判断）：必须走插件发起的 `ask` + `ConfirmationRecord`；`userQuestions` 缺失/无 answerer/非 live root/ask 失败 → **fail-closed**（`ERR-CONF-007`/`ERR-CONF-003`），不允许 lead-attested 冒充；
  - **普通动作**（非高风险问题回答/技术栈确认等）：可 `lead-attested` 兜底，但记录显式 `trustLevel:"lead-attested"`、展示“主控代录、非独立真人证明”；
  - 历史上已存在的 `lead-attested` 高风险项不得被改写为强确认，进入 GA 残余风险。
- **高风险接受项分类**（`HIGH_RISK_ACCEPTANCE_PREFIXES`，单一来源在 `src/confirmations.ts`）：`policy:`、`smoke:browser`、`scope:`、`file:`、`risk:`（NFR/人工走查风险行）、`defect:`（第二判断）、`hotfix:`；判定函数 `isHighRiskAcceptanceItem(item)`；另有高风险**动作**判定 `isHighRiskConfirmationAction(kind, target)`（范围确认、escalation 裁决/豁免、热修授权、策略降档、缺陷第二判断）。
- **信任标注**：`host-ui-answered` 的文案固定为“Host 中介的 UI 回答（插件发起；不验证回答者身份）”，不得写“Host 已验证/真人已确认”；`lead-attested` 固定为“主控代录、非独立真人证明”；`leadSessionID` 只作路由，不作授权。
- **最小 Host 接口（未来增强，非前置）**：若需不可伪造/可跨进程验证的确认，Host 应在 `userQuestions.ask` 返回 Host 签发的 `confirmationId`/`answerId`，把问题/答案/时间/`callId` 写入持久 session 事件或提供 verify API，并提供用户主体认证；当前不依赖、不假装存在。

### 2.4 版本与兼容总策略

- `RequirementState.workflowVersion?: 1 | 2`（缺省=1/legacy）。`createRequirementState`（`src/store.ts:228`）对新建需求写 `workflowVersion: 2`（若实施时已有 `evidencePolicy`/`testDesignIsolation`/`nfrApplicabilityMode` 等 enforced 字段，同样归一到 v2，不新增多套互斥开关）。辅助函数集中在新模块 `src/workflow-version.ts`：`workflowVersionOf(state)`, `isWorkflowV2(state)`。
- 旧 state（无该字段）保持现有行为与现有输出；**安全底线规则不因 legacy 关闭**：重复 REQ ID（K4）、锁内复查/补偿（J7）、损坏 state 不跳过/ID 不复用（J9）、CR 历史 append-only 与计数器（J4）、重复问题回答保留历史（K5）、`req_verify` 分支检查（J8）。
- 迁移：`req_doctor --migrate`（或 OPT-05 `src/migrations.ts` 的迁移链）可把旧需求显式升级为 `workflowVersion: 2`；升级前检查技术栈/角度/验收来源/packet 是否满足 v2，不满足则列出待补项，不静默改写交付件。降档（v2→v1）不允许 AI/主控自行操作，必须 resolved 且 `acceptedItems` 精确含 `policy:workflow-v2-downgrade` 的真人升级（`ERR-CFG-030` 同类规则，审计事件 `policy.workflow.downgrade`）。
- 任何旧交付件在 v2 下仍可读；校验只对“新提交/新冻结”启用严格规则（已冻结的旧批准按原哈希继续有效直到被 CR/升级触发）。

### 2.5 错误码总表（新增；避开已占用/预留）

已占用/预留（不动）：`ERR-REV-001/002/020/021/030/031/040/041/042`、`ERR-CLAR-001/005/040`、`ERR-STORE-001..005`、`ERR-ART-001..010`、`ERR-GIT-001/002`、`ERR-CFG-001/020/030`、`ERR-TEST-*`、`ERR-EVID-*`、`ERR-NFR-*`、`ERR-SMOKE-*`、`ERR-DEF-002/003`、`ERR-POL-001`、`ERR-SEC-001..003`。本设计新增：

| 域 | 码 | 触发 | 主要位置 |
|---|---|---|---|
| REV | `ERR-REV-050` | 对 `naAllowed:false`（核心）检查项提交 `na` | review checkpoint/normalizeChecklist |
| REV | `ERR-REV-051` | `na` 缺具体理由或适用性依据（空/占位） | normalizeChecklist |
| REV | `ERR-REV-052` | 批准时存在 required 项非 pass（fail/na/缺失） | reviewSubmit |
| REV | `ERR-REV-053` | 检查项证据未引用材料具体来源/行/ID、引用不存在 ID 或空泛占位（v2） | `src/review-evidence.ts` |
| REV | `ERR-REV-054` | 高风险项零发现批准缺少反证说明（v2） | reviewSubmit |
| REV | `ERR-REV-055` | 结构化适用性事实来源缺失/无法从结构化来源派生（v2），或 `factsDigest` 与当前交付件/材料绑定失效；不得静默按 legacy 处理新需求 | `src/applicability-facts.ts` / reviewSubmit |
| REV | `ERR-REV-056` | 提交 `na` 但 `checklistItemApplicability(itemId, facts)` 判定为 `required`/事实表明适用（NA 与结构化事实矛盾） | normalizeChecklist / reviewSubmit |
| REV | `ERR-REV-057` | 提交的 NA 依据/自报适用性与锁内重算的 `ApplicabilityFacts` 不一致（含基于过期 factsDigest 的 NA、自报事实/评审人自述被拒） | reviewSubmit |
| REV | `ERR-REV-060` | 提交时重建材料 digest 与投递记录不一致（评审/GA 分析） | reviewSubmit / improvementAction |
| REV | `ERR-REV-061` | 锁内复查阶段/评审人或被评审哈希已变化，提交基于过期状态 | reviewSubmit / review-input |
| REV | `ERR-REV-062` | 分页投递记录缺少材料版本/版本与当前不一致（GA 分析必须启用 digest） | review-input |
| CLAR | `ERR-CLAR-040` | 技术栈缺章/未记录需求提出人确认（v2 error；legacy warning）；复用 OPT-02 既有码 | validation tech-stack |
| CLAR | `ERR-CLAR-041` | 技术栈确认未绑定已回答阻塞问题 Q-ID / 确认人 / 确认时间 | validation tech-stack |
| CLAR | `ERR-CLAR-042` | 技术栈确认引用的 Q 不存在/未回答/确认记录不匹配或 `confirmationId` 非插件签发/未用/摘要与 state 版本不匹配 | validation / confirmations |
| CLAR | `ERR-CLAR-050` | 冻结后语义性问题 add/answer 未重新冻结或未登记不改范围/验收理由 | clarify / gates |
| CLAR | `ERR-CLAR-051` | 问题回答处置缺失/非法（incorporated 缺映射、no-impact 缺理由、superseded 未替代） | question-model / confirmScope |
| CLAR | `ERR-CLAR-052` | 问题选项/推荐项/optionId 非法（技术栈问题缺候选或推荐） | question-model |
| CLAR | `ERR-CLAR-053` | 问题回答历史损坏或当前答案与最新历史不一致 | question-model / state normalize |
| CLAR | `ERR-CLAR-060` | 冻结时 ClarificationPacket 编译失败/缺少当前 packet（v2） | clarification-packet / confirmScope |
| CLAR | `ERR-CLAR-061` | 下游消费的 packetVersion 不是当前活动版本、`semanticHash` 已变化/不匹配，或 packetHash 已变化（审计绑定；wording-format 不改变 semanticHash，不使下游失效） | flow-gates / packet |
| CLAR | `ERR-CLAR-062` | scope 绑定的 feasibilityHash/conditionsHash/questionsRevision 与当前不一致 | confirmScope / gates |
| CLAR | `ERR-CLAR-063` | 当前 feasibility 为 not_feasible，或 conditional 条件变化未重新接受 | gates / clarify |
| CLAR | `ERR-CLAR-064` | 已答问题未编译进澄清包且 disposition≠no-impact | packet / confirmScope |
| CLAR | `ERR-CLAR-065` | 结构化 packet 语义模型缺失/解析失败，无法计算语义差异（v2 error；无结构化 packet 的 legacy 文档走保守旧规则并显式告警，不得静默降级） | packet / packet-change |
| CLAR | `ERR-CLAR-066` | 作者/主控自报 `wording-format`/CR `impact=wording` 与结构化语义 diff 不一致，插件已自动升级为 `semantic`（不得降级；需重新评估/评审或真人确认） | change / packet-change |
| CLAR | `ERR-CLAR-067` | 语义变化分类/失效矩阵与 CR/M1/91/60/83/OPT-08 的同一变更分类事实源不一致，或出现第二套判断 | change-impact / flow-gates |
| CLAR | `ERR-CLAR-071` | 可行性结论非严格枚举/无法判定（含否定句误判修正） | validateFeasibility |
| CLAR | `ERR-CLAR-072` | 可行性「依据」「风险与应对」为空/占位或无可核查内容 | validateFeasibility |
| CLAR | `ERR-CLAR-073` | 有条件可行的前置条件缺可验证完成标准或确认记录 | validateFeasibility |
| CLAR | `ERR-CLAR-074` | 澄清角度表缺行/行无结论/逐角度不做项缺行或占位（v2；legacy warning） | validation angles |
| CLAR | `ERR-CLAR-075` | 验收语义缺来源/来源凭证，或作者推导的新约束未获评审接受 | checkAcceptanceSemantics |
| CLAR | `ERR-CLAR-076` | 基线需求重复 REQ ID（跨表重复同一 ID） | collectBaselineRequirementRows |
| CLAR | `ERR-CLAR-077` | 基线注册表解析/校验错误（`designRegistry.errors` 合并进澄清校验） | validateClarification |
| CLAR | `ERR-CLAR-078` | 风险派生范围覆盖缺失：与需求相关维度无结论/不做项/理由（K10 v2） | checkScopeBounding |
| CONF | `ERR-CONF-001` | 缺少必须的确认记录（范围/裁决/高风险接受/热修授权；`requireHost` 下普通确认无 `plugin-ask` 记录且无升级） | confirmations / gates |
| CONF | `ERR-CONF-002` | 插件签发的 `confirmationId` 校验失败（记录不存在/已用/过期/问题选项摘要或 state 版本/nonce/策略版本不匹配/target 不符），或客户端自填/伪造 `confirmationId`（非插件签发或未对应 state 记录） | confirmations / host-confirmation |
| CONF | `ERR-CONF-003` | 高风险动作/接受（范围确认、裁决/豁免、`policy:`、`smoke:browser`、`scope:`/`file:`、`risk:`、`defect:`、`hotfix:`）未获得插件发起的 UI 确认记录（`plugin-ask`）或未提供有效的插件签发 `confirmationId` | confirmations / service |
| CONF | `ERR-CONF-004` | 配置 `requireHost=true` 但 Host `userQuestions` 不可用（缺失/无 answerer/非 live root/ask 失败） | host-confirmation / confirmations |
| CONF | `ERR-CONF-005` | 确认记录与目标（Q/ESC/scope/hotfix/defect）绑定不一致或重复绑定 | confirmations / services |
| CONF | `ERR-CONF-006` | 确认人/确认时间缺失或占位（v2；`lead-attested` 时 `confirmedBy`/`recordedBy` 必填；`plugin-ask` 时 `answeredAt`/`sessionID`/`callId` 必填） | confirmations |
| CONF | `ERR-CONF-007` | 插件发起的 UI 问答失败（`ctx.get('userQuestions')` 缺失、无 answerer/`NO_PROVIDER`、调用者非 live root Agent/`DELEGATED_CALLER`、ask 抛错或超时）→ 高风险动作 fail-closed；普通动作可降为 `lead-attested` 并显式标注 | host-confirmation / confirmations |
| STORE | `ERR-STORE-010` | 需求状态文件损坏/无法读取（显式列出，不静默跳过） | store scan |
| STORE | `ERR-STORE-011` | 需求目录已存在/ID 冲突，拒绝覆盖 | createRequirementState |
| STORE | `ERR-STORE-012` | 持久计数器/序列低于既有目录或历史最大值（重算并告警，不得回退） | requirement-ids / history |
| ART | `ERR-ART-020` | 交付件文件哈希与 state 注册不一致（写入中断/未注册，需重提交） | artifact consistency gate |
| ART | `ERR-ART-021` | 锁内复查阶段/作者/允许类型变化，拒绝过期提交 | artifactAction |
| ART | `ERR-ART-022` | `AGENTS.md` 覆盖冲突：人工修改未确认（需 `overwrite:"replace"` 或并入用户区） | writeAgentsGuide |
| HOT | `ERR-HOT-001` | 热修缺少 hotfix-note/授权/复现 TC/回滚与验证策略，拒绝 `req_dev_start` | hotfix entry gate |
| HOT | `ERR-HOT-002` | 热修阶段路径/操作非法（含旧 testing→design_p1 路径不再接受） | gates / nextStage |
| GA | `ERR-GA-001` | `failed_recorded` 缺少真实 analyst 尝试记录或具体错误详情 | ga-analysis / ga.ts |
| GA | `ERR-GA-002` | 空改进项提交缺少 rationale/素材摘要绑定，或 digest 与投递不一致 | ga-analysis / ga.ts |
| GA | `ERR-GA-003` | GA 文档缺少 `gaAnalysis` 状态/尝试/错误/残余风险/fallback 入索引标注 | ga.ts / ga-analysis |
| GA | `ERR-GA-004` | ga_analysis 状态/尝试/失败详情与 GA 文档/记录矛盾 | ga-analysis / gates |
| ROLE | `ERR-ROLE-001` | 未知/未授权 preset 调用需求工具（fail-closed） | index.js / roles.js |
| DEF | `ERR-DEF-020` | blocker 或存在争议的缺陷，tester verify/reject 缺少第二判断（质量评审或提出人接受） | dev.ts |
| DEF | `ERR-DEF-021` | 缺陷争议/第二判断记录非法（角色、绑定、理由） | dev.ts |
| GIT | `ERR-GIT-010` | `req_verify`/交付出口当前分支不是需求分支（J8 补充；若 TODO 33 已定义则复用其码） | flow-gates / dev.ts |
| GIT | `ERR-GIT-011` | 交付出口工作区不干净，或 HEAD/代码头与证据指纹不一致（J8 补充） | flow-gates / gates.ts |

- 合入时统一登记 `ISSUE_CODES`（新增域 `CONF`/`HOT`/`GA`/`ROLE`），`pushIssue` 同时写 `errors`/`warnings` 与 `issues`；所有新文案以 `[ERR-...]` 开头；测试断言 code 匹配 `^ERR-[A-Z]+-\d{3}$`。若并行分支已占用号段，域内顺延并同步本表。

### 2.6 与已有设计的复用关系

| 本设计能力 | 复用的既有设计/接口 | 本设计只新增的部分 |
|---|---|---|
| 结构化交付件字段 | OPT-01 `req-artifact` 块、`renderArtifact`、`ClarificationPayload`（TODO 50 已规划 `nfrApplicability`） | `ClarificationPayload` 增加 `acceptanceSources`/`techStack`/`questionsDisposition`/`packetVersion` 字段；Markdown 与 payload 一致性仍由 `ERR-ART-006/007` 校验 |
| J1 适用性结构化事实（2026-12-18 修订） | OPT-01 结构化 payload、`design-registry.ts`（`DesignRegistry.counts`/`entries`；L10 落地后 `DesignGraph`）、`ui-design.ts`（`uiRequirementDeclaration`/`isUiRequirement`）、`smoke.ts`（`smokeRequirement`/`isFrontendAssetPath`）、H3 `nfrApplicability`/`parseNfrApplicabilityModel`、`state` 结构化字段（`type`/`mode`/`stage`/`questions`/`changes`/`confirmations`）、TODO 91 `classifyChange`/`changedFilesByClass` | 新增 `src/applicability-facts.ts`（`ApplicabilityFacts`、`deriveApplicabilityFacts`、`checklistItemApplicability`、`factsDigest` 绑定）；只做事实派生与检查项适用性判定，不重复各来源解析 |
| K11 语义变化分类（2026-12-18 修订） | OPT-01 `semanticModel`/`artifactSemanticHash`/`diffArtifactSemantics`、K2 packet 编译、J4 `ChangeRequest` append-only、M1 `designRevisions`（TODO 83）、TODO 91 `ChangeClass`/三指纹/槽位矩阵、TODO 60 `staleReview`、OPT-08 批次 | 新增 `src/packet-change.ts`（packet 语义模型/字段级 diff/`PacketChangeClass`/受影响域）与 `src/change-impact.ts`（单一 `INVALIDATION_MATRIX`/失效计划）；各机制只消费同一分类结果，不各写一套判断 |
| 错误码/门禁 items | OPT-02 `ISSUE_CODES`/`pushIssue`/`AdvanceCheck.items` | §2.5 新码登记；门禁统一在 `flow-gates.ts` 产出 `ValidationIssue[]` |
| 状态锁/迁移/归档 | OPT-05 跨进程锁、`src/migrations.ts`、`normalizeState`、events 归档 | 历史/计数器字段迁移、`scanStates` 错误列表、锁内复查（J7） |
| 评审后变化/证据版本 | TODO 59（阶段证据矩阵）、TODO 60（`staleReviewBlockers`）、Evidence v2 `dirty`/`runBy` | 本设计提供 `packetVersion`/`designRevision` 填充；J8 加 `Evidence.gitHead`/`gitBranch` 可选字段 |
| 缺陷流程 | TODO 14/15/16（批次/分层/自动推导）、TODO 62（red-green） | 增加 `dispute` 与第二判断（`ERR-DEF-020/021`）；不改变分层与批次语义 |
| 测试设计隔离 | TODO 44～49 的 `req_test_basis`/TDP/冻结/TC 身份 | 下游测试计划/报告记录 `packetVersion`；Q&A 只经 packet 进入测试输入，不重做 TDP |
| 评审材料 | TODO 42 分页校验、TODO 24（导航/查询）、OPT-12 UNTRUSTED 包裹 | 材料版本/digest 复核（J6）；材料展示确认链与 packet 版本 |
| 热修最小入口 | 现有 `hotfix-note` 模板/`allowedArtifacts` | 新增必填章节与 `req_dev_start` 前门禁；状态机去掉 design 绕行 |

---

## 3. 统一基础模型（先定义一次）

### 3.1 确认记录与 Host UI 问答桥（`src/confirmations.ts` + `src/host-confirmation.ts`）

```ts
// src/types.ts
export type ConfirmationKind =
  | "scope" | "feasibility-conditions" | "tech-stack" | "question-answer"
  | "escalation" | "hotfix-authorization" | "defect-second-judgment" | "policy";

export type ConfirmationSource = "plugin-ask" | "lead-recorded";
export type ConfirmationTrust = "host-ui-answered" | "lead-attested";

export interface ConfirmationRecord {
  id: string;                       // CONF-NNN，持久计数器分配，永不复用（记录 ID）
  kind: ConfirmationKind;
  source: ConfirmationSource;
  trustLevel: ConfirmationTrust;   // 由 source 推导，永不取客户端输入
  confirmationId: string;          // 插件在 ask 返回后签发的一次性 ID（source=plugin-ask 必填；非 Host 提供）
  requirementId: string;
  questionId?: string;             // Q-NNN
  questionDigest: string;          // sha256(normalize(questions 文本+选项标签+Approve/Reject 标签))
  stateDigest: string;             // sha256(stableStringify({questionsRevision, packetVersion?, scopeHash?, targetStateDigest, nonce, policyVersion}))
  nonce: string;                   // 一次性随机串（随问题展示给 UI 的可核对值）
  policyVersion: number;           // 确认策略版本（问题/选项摘要算法、trust 规则版本）
  answer: string;                  // 记录的答案/裁决原文（展示时经 OPT-12 脱敏）
  answerHash: string;              // sha256(normalize(answer))
  answeredAt: string;              // ask 返回时间/插件记录时间（source=plugin-ask）
  sessionID?: string;              // 发起 ask 的 live root Agent 会话
  callId?: string;                 // 工具调用 id（wait:{callId}）
  confirmedBy: string;             // plugin-ask: "UI 客户端（身份未验证）"；lead-attested: 主控代录值
  recordedBy: string;              // 调用 actor（通常是 req-lead）
  recordedAt: string;
  expiresAt: string;               // 一次性确认记录过期时间
  usedAt?: string;                 // 被消费时间（一次性）
  consumedBy?: string;             // 消费动作/目标
  target: { type: "scope" | "question" | "escalation" | "hotfix" | "defect" | "packet"; ref: string };
  highRisk?: boolean;              // 目标条目/动作属于高风险接受/降档/授权
  note?: string;
  identityVerified: false;         // 恒 false：Host 无回答者身份认证，不证明回答者=需求提出人
}
```

`src/host-confirmation.ts`（≤140 行；薄桥，仅依赖 `types`/`util`）：`resolveHostQuestionsBridge(ctx)` 取 `ctx.get('userQuestions')` 并暴露 `probe()`/`ask({questions, agent, signal, callId})`（内部调用 `userQuestions.ask({questions, agent, signal, wait:{callId}})`）；`ask` 要求 live root Agent，捕获 `DELEGATED_CALLER`/`NO_PROVIDER`/异常并返回可诊断错误（`ERR-CONF-007`）；**不**存在 `findAnswer/verify/confirmationFor` 适配（Host 无此 API）。

`src/confirmations.ts` 导出（≤220 行，仅依赖 `types`/`util`）：

- `normalizeConfirmationText(text: string): string`（trim、NFKC、压缩空白、小写）、`confirmationDigest(question, answer)`、`questionDigest(questions)`、`confirmationStateDigest(input)`；
- `classifyAcceptanceItems(items: string[]): { highRisk: string[]; normal: string[] }` 与 `isHighRiskConfirmationAction(kind, target, acceptedItems?)`（范围确认、escalation 裁决/豁免、热修授权、策略降档、缺陷第二判断为高风险动作）；
- `askAndRecordConfirmation(state, bridge, input: { kind, target, requirementId, actionSummary, questions: 由可信 state 派生, agent, signal?, callId?, sessionID?, highRisk? }): Promise<ConfirmationRecord>`：
  - 生成一次性 `nonce` 与 `stateDigest`；问题固定含 `requirementId`、动作/待确认项、state 版本/hash 摘要、`nonce`、明确的 `Approve`/`Reject` 标签（或该问题的结构化选项）；
  - 调 `bridge.ask`（`wait:{callId}`）；**答案只取 UI 返回**（`answers[].selected/custom`），lead 传入的 answer/decision 字段不被采信；校验选中的是允许标签/选项，否则 `ERR-CONF-002`；
  - `ask` 失败（缺 `userQuestions`/无 answerer/非 live root/抛错/超时）→ 抛 `ERR-CONF-007`（由调用方按风险等级 fail-closed 或降为 `lead-attested`）；
  - 成功后插件分配 `CONF-NNN` + 一次性 `confirmationId`，写 `source:"plugin-ask"`、`trustLevel:"host-ui-answered"`、`answeredAt`、`sessionID`、`callId`、`questionDigest`、`stateDigest`、`nonce`、`policyVersion`、`expiresAt`、`identityVerified:false`；push `state.confirmations`；
- `consumeConfirmation(state, confirmationId, input: { kind, target, expectedQuestionDigest?, expectedStateDigest? }): ConfirmationRecord`：记录存在、未使用、未过期、`questionDigest`/`stateDigest`/`nonce`/`policyVersion`/target 与当前一致；通过后写 `usedAt`/`consumedBy` 并返回；否则 `ERR-CONF-002`/`ERR-CONF-005`；
- `createLeadAttestedConfirmation(state, input: { kind, target, answer, confirmedBy, note?, highRisk? }): ConfirmationRecord`：`source:"lead-recorded"`、`trustLevel:"lead-attested"`；`confirmedBy` 非占位（缺/占位 `ERR-CONF-006`）；`highRisk` 动作/接受项在 `requireHost` 或高风险 fail-closed 规则下拒绝（`ERR-CONF-003`/`ERR-CONF-004`），普通动作允许但显式 `lead-attested`；
- `findCurrentConfirmation(state, kind, targetRef)`、`confirmationTrustLabel(record)`（返回“Host 中介 UI 回答（插件发起，身份未验证；confirmationId=…）”或“主控代录、非独立真人证明”）、`highRiskAcceptanceWithoutHost(state)`（给 GA/材料残余风险用）；
- 输入校验：`lead-attested` 时 `confirmedBy`/`recordedBy` 必填；`plugin-ask` 时 `answeredAt`/`sessionID`/`callId` 必填；`confirmationId` 只由插件生成，任何客户端传入只作 `consumeConfirmation` 的引用校验。

服务侧接线（**确认在工具 `execute` 内发起；service 通过注入的 `bridge` + `{agent: exec.agent, signal: exec.signal, callId: exec.callId}` 调用 `ask`**）：

| 动作 | 变化 |
|---|---|
| `req_scope_confirm`（`clarify.ts:155`） | 高风险动作：先 `askAndRecordConfirmation(kind:"scope", target:{type:"scope", ref: id}, 问题=需求ID/范围摘要/state 版本/hash/nonce/Approve-Reject)`；成功后绑定 `state.scope.confirmationId`/`confirmationSource`/`confirmationTrust`；`userQuestions` 不可用/无 answerer/非 live root → fail-closed（`ERR-CONF-007`/`ERR-CONF-003`）；`requireHost=true` 时强制 `plugin-ask`（`ERR-CONF-004`）；可选输入 `confirmationId?` 只可引用既有未用插件记录（校验 `ERR-CONF-002`），不采信自填 `confirmedBy` 作为凭据；`scope-baseline.json`/`state` 记录信任档位；返回文案注明信任档位 |
| `req_escalate(resolve)`（`ga.ts:197`） | 真人裁决/豁免=高风险动作：`acceptedItems` 分类高风险；调用 `askAndRecordConfirmation(kind:"escalation", target:{type:"escalation", ref: escalation.id}, 问题=acceptedItems 摘要/decision 摘要/state 版本/nonce/Approve-Reject)`；成功创建记录并写 `Escalation.confirmationId?/confirmationSource?/confirmationTrust?/confirmedBy?/highRisk?`；无 UI 能力 → fail-closed（`ERR-CONF-003`/`ERR-CONF-007`）；旧 state 无这些字段按 legacy 解释（不得宣称真人确认） |
| `req_question(answer)`（`clarify.ts:102`） | 写 `Question` 回答历史；普通问题回答可 `plugin-ask`（若 UI 可用且 lead 触发 ask，答案取 UI 返回）或 `lead-attested` 兜底（仅普通问题，显式 `source:"lead-recorded"`/`trustLevel:"lead-attested"`）；技术栈等结构化问题绑定 `optionId`；记录/引用 `ConfirmationRecord(kind:"question-answer", target:{type:"question", ref: Q-id})` |
| `req_create(hotfix)` / `req_dev_start` | 热修授权=高风险动作：`ConfirmationRecord(kind:"hotfix-authorization", target:{type:"hotfix", ref: id}, source:"plugin-ask")`（插件 `ask` 确认）或 resolved ESC 的 `acceptedItems` 精确含 `hotfix:<id>`（其 ESC 裁决须按 J2 走 `plugin-ask`）；无 UI 能力 → fail-closed（`ERR-CONF-003`/`ERR-CONF-007`）；`hotfix-note` 授权节引用 `confirmationId`/ESC；`req_dev_start` 调用 `hotfixEntryBlockers`（§4.7） |
| `req_defect(verify/reject)` | blocker/争议缺陷第二判断：高风险动作，要求 resolved ESC 的 `acceptedItems` 精确含 `defect:<id>` 或 `defect:<id>:verify|reject`（ESC 裁决走 `plugin-ask`）或 `ConfirmationRecord(kind:"defect-second-judgment", source:"plugin-ask")`；无 UI 能力 → fail-closed（§4.8） |
| `req_escalate(resolve)` 用于策略降档 | `acceptedItems` 含 `policy:<...>`：创建 `ConfirmationRecord(kind:"policy", source:"plugin-ask")`（高风险动作；插件 `ask` 确认），无 UI 能力 → fail-closed |
| 评审材料/GA 文档 | `acceptedEscalationsSection`（`review-input.ts:303-321`）增加“来源/信任档位/confirmationId 摘要/确认人（身份未验证）”列；GA 新增「未独立验证的高风险接受」节（§4.4） |

### 3.2 Question v2 与问题修订（`src/question-model.ts`）

```ts
// src/types.ts（Question 扩展；旧字段保留，answer/answeredAt 为最新投影）
export interface QuestionOption {
  optionId: string;          // 如 OPT-A/OPT-B 或 tech-1/tech-2；同一问题内唯一、不复用
  label: string;
  rationale?: string;
}
export interface QuestionAnswer {
  answer: string;
  answeredAt: string;
  answeredBy: string;        // 确认人；lead-recorded 时为主控代录值；plugin-ask 时为 UI 回答（身份未验证）
  recordedBy: string;        // actor
  source: "plugin-ask" | "lead-recorded";
  confirmationId?: string;   // 插件签发的一次性确认 ID（plugin-ask 时对应 ConfirmationRecord）
  questionRevision: number;  // 回答时的问题版本
  optionId?: string;         // 结构化选项（技术栈等固定问题必填，须存在于 options）
}
export type QuestionDisposition = "incorporated" | "no-impact" | "superseded";
export interface Question {
  id: string;                // Q-NNN（持久计数器，永不复用）
  text: string;
  why?: string;
  kind?: "general" | "tech-stack" | "scope" | "acceptance";  // 固定问题可结构化
  blocking: boolean;
  status: "open" | "answered";
  revision: number;          // 问题文本/选项/阻塞性每变化一次 +1（初始 1）
  options?: QuestionOption[];
  recommendedOptionId?: string;
  recommendedReason?: string;
  answer?: string;           // 最新投影
  answeredAt?: string;
  answeredBy?: string;
  confirmationId?: string;
  answerHistory: QuestionAnswer[];   // append-only；再次 answer 追加，不覆盖
  disposition?: QuestionDisposition;
  dispositionNote?: string;
  dispositionBy?: string;
  dispositionAt?: string;
  dispositionRefs?: string[];        // incorporated 时必须指向存在的 REQ/章节/条目
  /** 该问题是否影响范围/验收语义（阻塞问题默认 true，直到 disposition=no-impact 且经确认） */
  semantic?: boolean;
}
```

`state.questionsRevision: number`（顶层，缺省由历史推导）：任何 add、answer、再次 answer、选项/文本变更、disposition 变化都 +1。`Question.revision` 用于问题版本；回答时记录 `questionRevision`。

`src/question-model.ts` 导出（≤220 行，仅依赖 types/util）：

- `appendAnswer(state, question, input: { answer, answeredBy, recordedBy, optionId?, confirmationId?, source: "plugin-ask"|"lead-recorded", answeredViaAt? })`：保留旧历史，push 新 `QuestionAnswer`，更新投影字段；若 `optionId` 给出必须存在于 `options`；返回新记录；`state.questionsRevision++`；若问题已回答且此前有 `disposition`，清空 disposition 并要求重新处置（`ERR-CLAR-050` 在冻结门禁触发）；`source==="plugin-ask"` 时须引用有效 `ConfirmationRecord`（`consumeConfirmation` 校验）并写 `answeredBy` 为 UI 回答（身份未验证），不采信客户端自填 `answer` 代替 ask 结果。
- `disposeQuestion(state, questionId, input: { disposition, refs?, note?, by, confirmed? })`：`incorporated` 需 `refs` 非空且每个 ref 在澄清件中存在对应 REQ/小节（由 packet 构建校验）；`no-impact` 需 `note` 非占位（≥10 字符具体理由）且 v2 需确认记录（普通动作可由插件 `ask` 取得 `host-ui-answered`，或 `lead-attested` 且带 `confirmedBy`/时间；记在 `ConfirmationRecord(kind:"question-answer")` 或字段 `dispositionBy/At`）；`superseded` 需 `note` 指出替代问题 `Q-xxx` 且替代问题已存在；`state.questionsRevision++`。
- `validateQuestionsModel(state)`：检查 id 唯一、`answerHistory` 非空时最新项等于投影、`optionId` 合法（`ERR-CLAR-052/053`）；`pendingQuestionChanges(state)` 返回冻结后发生变化且未处置的问题 ID（用于 K1 失效）。
- `questionRevisionOf(state)`。

服务侧 `req_question`（`clarify.ts:55` + `index.js:381` schema）：

- `action: "add" | "answer" | "dispose"`。`add` 入参 `questions: [{ text, why?, blocking?, kind?, options?, recommendedOptionId?, recommendedReason?, semantic? }]`。校验：`options` 2–4 个且 `optionId` 唯一；`recommendedOptionId` 若给出须存在；`kind==="tech-stack"` 或文本含技术栈的标准模式关键问题必须有 options+推荐项+理由（`ERR-CLAR-052`），简易模式同。
- 角色/阶段（J3）：`add` 允许 `req-clarifier`、`req-lead`，以及在 `simple_design`/`simple_review` 阶段的 `req-designer-p2`（简易模式补问直接登记，无需再调度 clarifier）；阶段允许 `clarifying`、`clarification_review`、`simple_design`、`simple_review`（补 `simple_review` 以承接统一评审提出的歧义）。`answer` 维持仅 `req-lead` + `assertLeadSession`，阶段同上（现有 `simple_design`/`simple_review` 已允许）。`dispose` 允许 `req-lead` 与当前阶段作者（clarifier/designer-p2），阶段允许 `clarifying`、`clarification_review`、`simple_design`、`simple_review`。
- 每次 add/语义性 answer 后调用 `invalidateScopeForQuestions(state, reason)`（§4.9/K1）；`writeQa` 更新 `qa.md`（`common.ts:579`）并显示 revision/处置/历史状态。

### 3.3 ClarificationPacket（`src/clarification-packet.ts`）

**定位**：冻结后下游唯一事实源；由插件从冻结交付件 + state 确定性编译，作者不手写；`qa.md`/原始需求/评审记录仅作审计。落盘 `<reqDir>/clarification-packet.json`（生成文件，非交付件，不入 git 审计范围），state 存版本记录与 hash。

```ts
// src/types.ts（存储形态）
export interface PacketVersionRecord {
  packetVersion: number;      // 1,2,... 递增；不复用
  packetHash: string;         // sha256(canonicalJson(packet without packetHash))：完整内容（含表述）摘要，审计用
  semanticHash: string;       // sha256(canonicalJson(packetSemanticModel))：机器语义摘要，下游绑定/失效用（K11 修订）
  clarificationHash: string;  // 交付件全文摘要（含措辞）；wording-format 变化只改此值与 packetHash
  feasibilityHash: string;
  conditionsHash: string;
  questionsRevision: number;
  createdAt: string;
  frozenBy: string;           // 冻结人 actor 或角色（评审批准时为 reviewer/lead）
  frozenAt: string;
  previousPacketVersion: number | null;
  previousSemanticHash?: string;
  /** 相对上一活动 packet 的语义变化分类（首版为 undefined；由 packet-change.ts 计算，不接受作者自报）。 */
  changeClass?: PacketChangeClass;
  /** 语义变化评估/失效计划引用（change-impact.ts；wording-format 时为 audit-only 计划）。 */
  changeAssessment?: PacketChangeAssessment;
  supersededAt?: string;      // CR/重新冻结时标记
  supersededBy?: string;      // CR-xxx 或 "packet-vN"
}
export interface ClarificationPacketRecord {
  currentVersion: number;     // 0 = 尚无活动 packet
  currentHash?: string;
  history: PacketVersionRecord[];   // append-only
}
```

`buildClarificationPacket(state, deps)` 产出的内容（写入 `clarification-packet.json`）：

```ts
export interface ClarificationPacket {
  schemaVersion: 1;
  packetVersion: number;
  requirementId: string;
  mode: ExecutionMode;
  clarificationHash: string;      // sha256(冻结的澄清件全文；简易模式为 design-simple.md)
  feasibilityHash: string;        // sha256(feasibility.md)；简易模式由 simple-design 的可行性声明规范化生成
  conditionsHash: string;         // sha256(canonicalJson(conditions))
  questionsRevision: number;
  packetHash: string;             // 最后一并计算（完整内容；含表述）
  semanticHash: string;           // sha256(canonicalJson(semanticModel))；下游绑定/失效与语义变化分类用（K11 修订）
  frozenBy: string;
  frozenAt: string;
  previousPacketVersion: number | null;
  source: { rawRequirement: string; rawRequirementHash: string; proposer: string; createdVersion: 1 | 2 };
  // REQ 条目（唯一 ID、描述、验收、优先级）——来自冻结的澄清件/简易设计
  requirements: Array<{ id: string; description: string; acceptance: string; priority: string }>;
  // 验收语义与来源确认（K8）
  acceptanceSemantics: Array<{
    reqId: string;
    entry: string; boundary: string; counterEvidence: string; thresholdOwner: string;
    source: "proposer" | "existing-contract" | "reviewer";
    sourceRef: string;            // Q-xxx+CONF 或 文件/符号/IF-xxx 或 评审阶段+round/finding
  }>;
  // 范围内/范围外及不做项依据（K10 风险派生）
  scope: {
    inScope: string[];
    outOfScope: Array<{ item: string; reason: string; angle?: string }>;
    notDoByAngle: Array<{ angle: string; decision: string; reason: string }>;
    candidateVerdicts: Array<{ name: string; verdict: string; reason: string }>;
  };
  // 适用 NFR（允许零适用，来自 H2/H3 记录；不重复 16 类表）
  nfr: { applicabilityRecordId?: string; indicators: Array<{ nfrId: string; category: string; indicator: string; target: string; measurement: string; priority: string }> };
  techStack: { stack: string; runtime: string; sourceQuestionId: string; optionId?: string; confirmationId: string; confirmedBy: string; confirmedAt: string; trustLevel: ConfirmationTrust };
  feasibility: {
    verdict: "feasible" | "conditional";
    conditions: Array<{ text: string; doneCriterion: string; acceptedBy?: string; confirmedAt?: string }>;
    conditionsAccepted: boolean;
    acceptanceConfirmationId?: string;
    sourceQuestionId?: string;
  };
  // 问题处置（incorporated/no-impact/superseded）与未决项（冻结时必须为空或仅 no-impact）
  questions: Array<{ id: string; text: string; answer: string; disposition: QuestionDisposition; refs: string[]; answeredBy: string; confirmationId?: string }>;
  unresolved: Array<{ kind: "question" | "constraint" | "condition"; ref: string; note: string }>; // v2 冻结时必须为空
  openChangeRequest?: string;
}
```

**语义变化分类（K11 修订，2026-12-18；完整规则与失效矩阵见 §4.10）**：

```ts
// src/types.ts（新增；由 src/packet-change.ts 计算）
export type PacketChangeClass = "wording-format" | "semantic";
export type PacketChangeDomain =
  | "req-acceptance"        // REQ 描述/验收标准/优先级
  | "acceptance-semantics"  // 验收口径语义（入口/边界/反证/阈值归属）
  | "scope"                 // 范围内/范围外/不做项/候选判定
  | "constraints"           // 约束继承与新增约束
  | "nfr-applicability"     // H3 16 类适用性/零适用/优先级/证据模式
  | "tech-stack"            // 技术栈/运行环境/确认项
  | "feasibility"           // 可行性结论/前置条件/条件接受
  | "questions"             // 问题/回答/处置（映射到其它域；无影响处置见 §4.10）
  | "contracts"             // 接口/字段/帧/UI 元素/控件契约（IF/FIELD/FRAME/UI）
  | "design-input"          // 设计输入/DesignGraph 节点边/状态机/交付文件清单
  | "other";                // 未能归入上述域的结构化变化（保守处理）
export type PacketChangeImpactClass = "audit-only" | "domain-scoped" | "full" | "conservative-full";
export interface InvalidationPlan {
  artifacts: Array<{ kind: ArtifactKind; action: "keep" | "reapprove" | "supersede" | "rework" }>;
  reviews: Stage[];                                  // 失效/需重评审的评审阶段（最小集）
  evidence: {
    mode: "none" | "domain" | "designRevision" | "full";
    domains: PacketChangeDomain[];
    requiresRerun: Array<"build" | "unit" | "functional" | "lint" | "nfr" | "smoke" | "targeted">;
  };
  testPlan: "keep" | "reapprove" | "regenerate";
  testCode: "keep" | "rework";
  implementationRounds: "keep" | "new-round" | "rework";
  /** 仅需文本副本/章节校验类检查重验的项（不触发验证槽）。 */
  textualChecks: string[];
  /** 受影响的实体 ID 最小集（REQ/TC/TDP/NFR/UI/IF/...，可解析时）。 */
  affectedItems: string[];
}
export interface PacketChangeAssessment {
  schemaVersion: 1;
  assessmentId: string;                 // PCA-NNN（持久计数器，不复用）
  requirementId: string;
  fromPacketVersion: number | null;     // 首次冻结为 null
  toPacketVersion: number;
  fromSemanticHash?: string;
  toSemanticHash: string;
  fromModelDigest?: string;
  toModelDigest: string;
  modelSource: "structured-payload" | "canonical-md" | "legacy-unavailable";
  changeClass: PacketChangeClass;
  domains: PacketChangeDomain[];
  changedPaths: string[];               // 字段级路径，如 nfr.rows[3].status、acceptanceSemantics[REQ-002].boundary、scope.outOfScope
  affectedReqIds: string[];
  affectedItemIds: string[];            // 可解析的 TC/TDP/设计条目（M1/DesignGraph/TestPlan 可用时；不猜）
  impactClass: PacketChangeImpactClass;
  invalidation: InvalidationPlan;       // src/change-impact.ts：受影响 artifacts/reviews/evidence/testPlan/testCode/implementationRounds 最小集
  ambiguous: boolean;
  reason?: string;
  computedBy: "plugin";
  computedAt: string;
  /** 自报与实际不一致时的审计信息（作者/主控自报 wording 但 diff 为 semantic 时自动升级） */
  reported?: { source: "author" | "lead" | "cr-impact"; value?: string };
  /** 人工确认降级记录（仅允许评审/真人，不允许 AI；见 §4.10） */
  confirmedDowngrade?: { by: string; role: Role; confirmationId?: string; at: string; reason: string };
}
```

- **语义模型（`PacketSemanticModel`）**由 packet 的机器字段构成：`requirements[]`、`acceptanceSemantics[]`、`scope`、`constraints`、`nfr`（16 类适用性/零适用/优先级/指标）、`techStack`、`feasibility`、`questions`（含处置）、`contracts`（IF/FIELD/FRAME/UI 结构化条目，来自 DesignGraph/design-registry）、`designInput`（状态机/交付文件清单摘要）、`unresolved`、`openChangeRequest` 的状态等。**表述层**（标题/编号/排版/章节顺序/说明性文字/表格列顺序/空白与标点）不进入语义模型；`semanticHash` 只覆盖语义模型。模型规范化优先使用 OPT-01 `semanticModel`/`artifactSemanticHash`（落地后），未落地时由 packet 的规范化字段（canonical model）构成；**不比较原文 hash 作为唯一依据**，也不读取作者自报的 wording。

`src/clarification-packet.ts` 导出（≤320 行，依赖 types/util/question-model/validation 的纯解析导出或通过依赖注入避免反向依赖）：

- `computePacketHashes(state, { clarificationMd, feasibilityMd })`：规范化（CRLF→LF、去尾空行）后算 `clarificationHash`/`feasibilityHash`/`conditionsHash`；`conditionsHash` 对条件文本+完成标准规范化排序后 sha256。语义摘要 `semanticHash` 由 `src/packet-change.ts` 的 `buildPacketSemanticModel` 计算（不再由原文 hash 代替）。
- `buildClarificationPacket(state, deps)`：从澄清件/简易设计解析 REQ、验收语义来源、范围、技术栈、可行性、问题处置；解析失败或缺失（v2）抛 `ERR-CLAR-060` 并带明细；`unresolved` 非空 → 抛；同时调用 `computePacketSemanticModel` 写入 `semanticHash`，缺失结构化语义模型（v2）抛 `ERR-CLAR-065`。
- `recordClarificationPacket(state, deps)`：计算新 packet，若与当前活动 packet 的 `packetHash` 相同则不产生新版本（保留当前）；否则调用 `classifyPacketChange(prevPacket, nextPacket, { structuredPayloads })` 得出 `PacketChangeClass`/`PacketChangeAssessment`（wording-format 仅产生新 `packetVersion`/`packetHash`/审计，`semanticHash` 不变；semantic 由 `src/change-impact.ts` 产出 `InvalidationPlan`）；把旧的 `supersededAt/supersededBy` 标记、`packetVersion = max(history)+1`、`previousPacketVersion = old`、`previousSemanticHash = old.semanticHash`，写 `state.clarificationPacket` 与 `clarification-packet.json`（原子写）；返回记录；事件 `clarification.packet.frozen` 的 detail 追加 `changeClass`/`domains`/`impactClass`/`changedPaths`/`invalidation`。
- `currentPacket(state): PacketVersionRecord | undefined`（最新无 `supersededAt` 且 `state.scope.frozen===true`）；`assertPacketCurrent(state, recordedVersion?)`：无当前 packet 或 `recordedVersion !== currentVersion` 或 `packetHash` 不匹配 → `ERR-CLAR-061`（审计/版本绑定）；`assertPacketSemanticCurrent(state, recordedSemanticHash)`：下游消费的 `semanticHash` 与当前活动 packet 不一致 → `ERR-CLAR-061`（wording-format 不改变 semanticHash，因此不使下游交付件/评审/证据失效）。
- `packetPathFor(state)`；`packetAcceptanceSources` 等视图 helper。
- **依赖方向**：packet 模块不 import service/gates；`packet-change.ts` 只依赖 types/util/OPT-01 语义 helper/design-registry 结构化条目（不 import service/gates/packet 的高层）；解析 Markdown 复用 `validation.ts` 导出的纯 helper（若形成循环，则把所需表格解析下沉到 `src/markdown-table.ts` 共享，不复制解析逻辑）；`change-impact.ts` 只依赖 types/util + 常量矩阵，返回计划由 service 应用，不 import service。

**与验证器的关系**：`validateClarification`/`validateSimpleDesign` 新增的 v2 严格规则（技术栈绑定、验收来源、角度覆盖、问题处置）在 v2 下作为 packet 编译的前置校验；`confirmScope` 先跑 `validateArtifact` 再 `recordClarificationPacket`，任一失败则不冻结（`ERR-CLAR-060/064/075` 等）。

**下游消费**：

- `state.artifacts[kind]`（`ArtifactRecord`）新增 `packetVersion?: number`、`inputSemanticHash?: string`、`designHash?: string`（M1 用）、`inputPacketVersion?: number`；`req_artifact` 在 v2 接收时写 `inputPacketVersion = currentPacket.version` 与 `inputSemanticHash = currentPacket.semanticHash`，设计/开发/测试交付件必须携带（`assertPacketCurrent` 校验版本、`assertPacketSemanticCurrent` 校验语义摘要）；**wording-format 变化不改变 semanticHash，旧交付件/评审不失效、不需要重提**；semantic 变化按 §4.10 失效矩阵只使受影响域失效（受影响交付件重提或走 CR；门禁 `ERR-CLAR-061` 按域提示）。
- `relevantArtifacts`（`common.ts:303`）：对 `designer-p1`/`designer-p2`/`developer`/`tester`/`clarifier`/评审角色在 v2 增加 `clarification-packet.json`（说明“冻结澄清包 vN，唯一事实源”）与 `packet-change` 摘要（最近一次变更分类/受影响域，若存在）；brief 头显示 `packetVersion=… semanticHash=… packetHash=…`；`req_brief` 的 `当前门禁` 包含 packet 阻塞。
- `review-input.ts` `buildReviewMaterial`：在材料头增加 `- 澄清包：vN semanticHash=… packetHash=…（questionsRevision=…；最近变更分类=…）`，并在指定源之前附加「冻结澄清包关键结论」节（直接读 packet 摘要：REQ、验收来源、技术栈、可行性、问题处置）；材料 hash/digest 始终覆盖当前材料（J6）；**评审有效性（`currentReviewHash`）**：`clarification_review`/`simple_review` 含被评审 artifact hash + `semanticHash` + feasibilityHash/questionsRevision；下游 `design_*_review`/`code_review`/`test_code_review`/`testing`/`ga_analysis` 阶段按 `semanticHash`（+ 既有 reviewScopeHash/代码指纹）计算，**不含完整 `packetHash` 的表述层变化**，因此 wording-format 不使下游评审失效；semantic 变化按域使对应阶段 hash 变化（§4.5/§4.9/§4.10）。
- 简易模式：`simple_review` 批准时（`reviewSubmit` 锁内，`feasibilityConfirmed===true`）编译并 `recordClarificationPacket`（`clarificationHash=sha256(simple-design)`，`feasibility.verdict` 取简易设计声明/评审确认，`questions` 为已答问题，`techStack` 来自 §1.1，`acceptanceSemantics` 来自 §12）；后续 `simple-design` 再提交使 packet 旧版本 superseded；下游 `development` 消费该 packet 同标准模式。
- 与 CR（§4.3，2026-12-18 修订）：CR open 记录 `reportedImpact`，**不再无条件失效全部下游**；把当前 packet 标 `supersededAt`（`currentVersion=0` 语义通过 `scope.frozen=false` 表达），`ChangeRequest.supersededPacketVersion` 记录；重新冻结/简易评审通过产生新版本时由 `classifyPacketChange` 得出实际 `PacketChangeClass`/受影响域/最小失效集：自报 `wording` 但结构化 diff 为 `semantic` → 自动升级并触发 CR 重新评估（`ERR-CLAR-066`，不允许 AI 降级）；wording-format 只产生新 packet 版本/审计与文档导出更新，不使设计/代码评审/测试计划/测试代码/验证证据失效，CR close 回到变更前阶段；semantic 按 `invalidationMatrix` 失效受影响域，CR close 回到最早失效阶段；`ChangeRequest` 追加 `packetChange`/`affectedDomains`/`resumeStage`（append-only，J4）。CR close 必须活动 packet 当前且 `semanticHash` 与当前一致。
- 与 M1/M7：M1 的 `Evidence.designRevision`/`packetVersion` 记录当前活动 `packetVersion` 与 `semanticHash`（`designHash` 仍由 M1 定义）；M7 的 `implementationInput` 写 `{ packetVersion, semanticHash, designHash, baseCommit, branch }`（见 `docs/2026-12-18-design-implementation-consistency-design.md`，本设计只提供字段来源）；Evidence 设计版本变化使旧证据失效由 M1 实现，失效域复用 `src/change-impact.ts` 的同一矩阵；wording-format 不产生新 `semanticHash`/designRevision，不使旧证据失效。

### 3.4 Append-only 历史与单调 ID/版本（`src/history.ts`）

**State 扩展**（`src/types.ts`）：

```ts
export interface IdCounters {
  question: number; finding: number; observation: number; defect: number;
  evidence: number; change: number; escalation: number; confirmation: number;
  packetChange?: number;                 // PCA-NNN（K11 语义变化评估）
  reviewRound: Partial<Record<Stage, number>>;
  artifactVersion: Partial<Record<ArtifactKind, number>>;
}
export interface ArtifactRecord { /* 既有字段 */
  version: number;                       // 单调递增，跨 CR 保留
  status?: "active" | "superseded";      // 缺省 active（legacy）
  supersededAt?: string; supersededBy?: string;   // CR-xxx / packet-vN
  packetVersion?: number;                // v2：提交时消费的 packet
  inputPacketVersion?: number;
  inputSemanticHash?: string;            // v2：消费的 packet 语义摘要（失效判定用；K11 修订）
  designHash?: string;                   // M1 预留
}
export interface RequirementState {
  workflowVersion?: 1 | 2;
  questionsRevision?: number;
  counters?: IdCounters;
  artifactHistory?: Partial<Record<ArtifactKind, ArtifactRecord[]>>; // append-only（含 active + superseded）
  confirmations?: ConfirmationRecord[];
  clarificationPacket?: ClarificationPacketRecord;
  gaAnalysisAttempts?: GaAnalysisAttempt[];
  // ...既有字段
}
```

- `state.artifacts[kind]` 保留为**当前活动记录映射**（门禁、展示兼容）；`state.artifactHistory[kind]` 保留全部历史版本（每次提交 push，含被 supersede 的）。`appendArtifactRecord(state, kind, record)` 同时写两处；`supersedeArtifact(state, kind, by, at)` 把活动记录标 `status:"superseded"` 并移入历史（`state.artifacts[kind]` 删除），不清历史。
- `Finding.status` 增加 `"superseded"`；`Observation.status` 增加 `"superseded"`。`openFindings`/`openObservations`（`store.ts:411-423`）保持只认 `open`/`disputed`（superseded 不阻塞）；`latestReview(state, stage)` 改为返回最新的**非 superseded** 评审；新增 `latestActiveReview` 并保留 `latestReview` 兼容（等价）。
- `ReviewCycle` 增加 `superseded?: boolean; supersededAt?: string; supersededBy?: string; supersededReason?: string; packetHash?: string; packetSemanticHash?: string; questionsRevision?: number;`。`reviewMarkdown`/展示仍可列出历史评审（状态 superseded）。
- 持久计数器分配：`src/history.ts` 导出 `allocateId(state, kind: keyof IdCounters): string`（递增 `state.counters[kind]`，初值取 `max(counter ?? 0, 当前记录/历史最大编号)`；若 counter 低于历史最大值 → 修正为 max 并记 warning/事件 `ERR-STORE-012` 提示但不回退）；`nextFindingId/nextObservationId/nextQuestionId/nextDefectId/nextEvidenceId/nextChangeId/nextEscalationId`（`store.ts:373-405`）改为委托 `allocateId`（调用方必须处于 `withState` 锁内；纯查询可用 `peekNextId`）。`nextReviewRound(state, stage)` = `max(counters.reviewRound[stage] ?? 0, 所有该阶段 review 的 round 最大值) + 1`；`allocateReviewRound` 同时更新计数器。`nextArtifactVersion(state, kind)` 同理。
- `invalidateDownstream(state, { changeId, assessment })` 新语义（替代 `ga.ts:71-85`；**2026-12-18 修订：按 K11 语义变化分类/失效矩阵分域失效，不再无条件全删**）：
  1. 对 `plan.artifacts` 中 `supersede`/`rework` 的活动交付件：`supersedeArtifact(..., changeId)`（保留历史与版本）；`reapprove` 仅要求重新提交/评审；`keep` 不动；`DOWNSTREAM_ARTIFACTS` 只作为保守兜底全集（`impactClass="conservative-full"` 时等价旧行为）；
  2. 只标记 `plan.reviews` 中的评审 `superseded=true`（含 clarification_review/simple_review 时，新内容需重新评审），其 open findings/observations 标 `superseded`（保留 audit）；**wording-format 不使下游设计/代码/测试评审失效**；clarification/simple review 因被评审 artifact hash 变化仍按 hash 规则自动失效；
  3. 当前 `clarificationPacket` 标 `supersededAt`（`supersededBy=changeId`），`state.scope.frozen=false`（需要重新冻结时），`scope.pendingQuestionChanges` 保留；
  4. `feasibility.confirmedByReviewer=false` 仅在 `feasibility` 域受影响时；`gaAnalysis` 仅在影响域涉及 GA 依赖（范围/验收/证据/设计输入）时重置为 `pending`（保留 `attempts` 与 attempts 历史，清 `itemIds`/`failure`/`noFindingsBasis`）；其他域 `keep`。
  5. `ChangeRequest` 增加 `supersededArtifacts`、`supersededReviewRounds`、`supersededPacketVersion?`、`packetVersionAfter?`、`reportedImpact`、`effectiveImpact`（`wording`/`semantic`）、`packetChange?: PacketChangeAssessment`、`affectedDomains`、`resumeStage?: Stage`；事件 `change.invalidate` 记录 assessment 与完整链。
  - **wording-format 路径**：不执行上述 1–4 的下游失效；只产生 `packetVersion+1`/新 `packetHash`（`semanticHash` 不变）、`changeAssessment.impactClass="audit-only"`，更新文档导出与 `docs/<id>/` 文本副本；仅 `textualChecks`（如文本副本/章节校验）按需重验，**不触发验证槽、不需要下游返工**；澄清/简易设计交付件版本 +1，其源评审按 artifact hash 规则重评，CR close 回到变更前阶段。
  - **semantic 路径**：按 §4.10 `invalidationMatrix` 得出受影响域与最小失效集（`artifacts`/`reviews`/`evidence`/`testPlan`/`testCode`/`implementationRounds`），写入 assessment/事件；无法确定局部影响 → `impactClass="conservative-full"`（保守等价全失效）。
- `next*Id` 不再依赖“被删除后的数量”，因此 CR 后 F/OBS/Q/BUG/EV/CR/ESC/CONF 编号、artifact version、review round 全部延续；旧 acceptedItems/导出文档/事件引用不再指向不同内容。
- 迁移：`normalizeState`/迁移链为旧 state 补 `counters`（从当前记录/历史最大编号推导，不写历史则按现有 artifacts/reviews 构造 `artifactHistory` 当前版本）；旧 state 加载无新字段正常；`state.reviews` 旧数据无 `superseded` 视为 active。

### 3.5 模块拆分、职责与依赖方向

| 模块 | 职责 | 行数目标 | 依赖方向 |
|---|---|---|---|
| `src/workflow-version.ts`（新） | `workflowVersionOf`/`isWorkflowV2`/降档授权判定辅助 | ≤80 | types |
| `src/host-confirmation.ts`（新） | Host `userQuestions` 桥（`probe`/`ask` 阻塞式 UI 问答；live root 校验/错误透传；无 find/verify API） | ≤140 | types |
| `src/confirmations.ts`（新） | 确认记录创建（`askAndRecordConfirmation`/`createLeadAttestedConfirmation`）/一次性 `confirmationId` 签发与消费校验/高风险分类/信任标签/查找 | ≤220 | types/util/host-confirmation |
| `src/question-model.ts`（新） | Question v2 校验/回答追加/处置/修订计算 | ≤220 | types/util |
| `src/clarification-packet.ts`（新） | packet 编译/hash（含 semanticHash）/版本/当前性校验/落盘 | ≤320 | types/util/question-model/表解析/packet-change |
| `src/packet-change.ts`（新，K11 修订） | packet 语义模型构建、字段级语义 diff、`PacketChangeClass`/语义域/受影响域、`PacketChangeAssessment`（引用 OPT-01 semantic 模型、design-registry 结构化条目；不读作者自报） | ≤260 | types/util/OPT-01 语义 helper/design-registry/change-impact |
| `src/change-impact.ts`（新，K11 修订） | 单一 `INVALIDATION_MATRIX` / `evaluateChangeImpact` / `applyChangeInvalidation` 计划（被 J4/K11/M1/91/60/83/OPT-08 共用；纯函数，不 import service） | ≤220 | types/util/constants |
| `src/applicability-facts.ts`（新，J1 修订） | `ApplicabilityFacts` 派生、`checklistItemApplicability`、`factsDigest` 绑定；优先结构化来源（OPT-01 payload/design-registry/DesignGraph/`ui-design`/`smoke`/H3 `nfrApplicability`/state 字段/TODO 91 分类） | ≤240 | types/util/ui-design/smoke/design-registry/change-impact（只读） |
| `src/history.ts`（新） | 计数器/ID 分配/历史追加/supersede/target 选择 | ≤220 | types/util |
| `src/review-evidence.ts`（新） | 检查项证据引用匹配/占位词/NA 依据校验（替代 A5.1 正则）；NA 依据与 `ApplicabilityFacts` 交叉校验 | ≤170 | types/util/applicability-facts |
| `src/requirement-ids.ts`（新） | 目录名+持久序列的 ID 分配、目录冲突检测 | ≤140 | util/fs |
| `src/ga-analysis.ts`（新） | GA 分析尝试/理由校验/GA 文档章节渲染 | ≤180 | types/util |
| `src/hotfix.ts`（新） | 热修入口最小包校验/模板章节/`hotfixEntryBlockers` | ≤160 | validation/types/store |
| `src/flow-gates.ts`（新） | `scopeFreezeBlockers`/`packetBlockers`/`branchAndCleanBlockers`/`artifactConsistencyBlockers`/`gaGateBlockers` 等门禁组装 | ≤300 | history/confirmations/question-model/packet/packet-change/change-impact/applicability-facts/git/git.ts/validation(纯导出) |
| `src/clarification-quality.ts`（新） | 澄清质量度量（未决语义数/答案未接入数/冻结后变更数/后续结构 finding 数） | ≤160 | types/util；若 OPT-10 `src/metrics.ts` 已落地则并入其中 |
| `src/types.ts`（扩展） | 上述类型/字段 | — | 无业务依赖 |
| `src/store.ts`（扩展） | `scanStates`/`listStates` 错误列表、`createRequirementState` 写 v2/初始 counters、`next*Id` 委托 history、`latestReview` 过滤 superseded | — | history/requirement-ids |
| `src/validation.ts`（扩展） | v2 严格规则（技术栈/角度/可行性/验收来源/重复 REQ/registry.errors 合并）、`validateHotfixNote` 增强、`validateArtifact` 传 state/version；不实现确认/packet 逻辑，只调纯 helper | — | question-model/review-evidence/packet 的只读 helper |
| `src/gates.ts`（扩展） | 调用 `flow-gates` + `history` 当前性；不复制规则 | — | flow-gates/history/packet |
| `src/service/clarify.ts`（扩展） | 问题动作/范围确认/packet 冻结（含语义变化分类）/artifact 锁内提交/AGENTS 合并 | — | question-model/confirmations/packet/packet-change/change-impact/applicability-facts/hotfix |
| `src/service/review.ts`（扩展） | 检查项元数据/适用性事实重算（NA 门禁）/反证说明/锁内复查/digest/评审哈希 | — | review-evidence/review-input/history/applicability-facts |
| `src/service/review-input.ts`（扩展） | 材料版本/digest 校验、展示确认链/packet/最近语义变化与受影响域 | — | confirmations/packet/packet-change/history |
| `src/service/ga.ts`（扩展） | `invalidateDownstream`（按 `InvalidationPlan` 分域失效）、GA 分析、GA 文档状态节、确认记录 | — | history/confirmations/ga-analysis/packet/change-impact |
| `src/service/dev.ts`（扩展） | verify 分支校验、缺陷第二判断、热修入口检查、packet 记录 | — | flow-gates/hotfix/confirmations |
| `src/service/create.ts`（扩展） | ID 分配（目录/序列）、v2 初始化、损坏目录告警 | — | requirement-ids/store |
| `src/service/common.ts`（扩展） | brief/relevantArtifacts/status/reviewMarkdown 展示 packet/信任档位/质量度量；指令 | — | packet/confirmations/clarification-quality |
| `src/improvements.ts`（扩展） | GA 分析 attempt/rationale/失败绑定 | — | ga-analysis |
| `index.js`/`roles.js`（扩展） | preset fail-closed、`leadPresets`、自动续跑预算、工具 schema/描述、问题/评审/确认新参数 | — | 只调 service/roles |
| `src/constants.ts`（扩展） | ChecklistItem 元数据、模板（clarification/simple-design/feasibility/hotfix-note）、检查项、简报、AGENTS 用户区标记 | — | 无业务依赖 |

依赖方向总原则：`types/util ← workflow-version/host-confirmation/history/requirement-ids/change-impact/review-evidence/question-model ← confirmations/clarification-packet/packet-change/applicability-facts/ga-analysis/clarification-quality ← validation 纯 helper / hotfix ← flow-gates ← gates/validation(应用层) ← service ← index.js/roles.js`。禁止低层 import 高层（例如 `clarification-packet` 不 import `gates`/service；`history` 不 import `store`；`packet-change`/`applicability-facts` 不 import service/gates；`applicability-facts` 只消费 design-registry/ui-design/smoke 的纯导出与 state/结构化 payload，不反向 import review/gates）。

---

## 4. 逐条目设计

### 4.1 J1（TODO 65）评审清单核心项禁止 NA / 强制适用性 / 具体证据

> **2026-12-18 修订（用户最新评审）**：J1 的适用性判定**必须先改为结构化事实来源**，不得由评审人自报 `naReason`/适用性、也不得从 Markdown 关键词或正文文本猜测。因此本节先定义 **4.1.0 结构化适用性事实来源（`src/applicability-facts.ts`，独立 PR-2A）**，再定义 **4.1.1 J1 门禁与证据**；**J1 的 required/naAllowed/NA 门禁依赖 4.1.0；事实来源未落地前 J1 不单独上线**（避免再造一套关键词猜测/自报判定）。

#### 4.1.0 前置：结构化适用性事实来源（`src/applicability-facts.ts`，独立 PR-2A）

**目标与单一来源**

- 新增 `src/applicability-facts.ts`（J1 修订；≤240 行；依赖 types/util/ui-design/smoke/design-registry/change-impact 的只读导出，不 import service/gates/review），由**插件确定性计算** `ApplicabilityFacts`：
  - `deriveApplicabilityFacts(state, deps)`：`deps` 含 `artifacts`（交付件内容/哈希/版本）与 `structuredPayloads`（OPT-01 结构化 payload，若已落地）/`registry`（`buildDesignRegistry` 或 L10 `DesignGraph`）/`changedFiles`（TODO 91 `classifyChangeSet`/`changedFilesByClass`，可选）/`nfrApplicability`（H3，若已落地）。
  - `checklistItemApplicability(itemId, facts): "required" | "naAllowed" | "notApplicableWithFact"`：按 `ChecklistItem.naFactKey` 与事实推导；**只有事实证明该检查项不适用时才返回 `naAllowed`/`notApplicableWithFact`；事实缺失/来源不可用/无法判定一律 `required`（fail-closed）**。
  - `factsDigest = sha256(canonicalJson(facts 去掉 factsDigest 与 computedAt))`；`factsDigest` 绑定 `evidence` 的当前交付件 hash/version、结构化 payload 摘要、H3 record hash、设计注册表摘要等；`assertFactsBoundToCurrentArtifacts(facts, state, artifacts)` 不一致 → `ERR-REV-055`。
- **事实来源为结构化单一来源**（优先级从高到低，同名冲突以高优先为准并告警）：
  1. **OPT-01 结构化交付件 payload**（`parseStructuredArtifact`/`loadArtifactModel`；`ClarificationPayload`/`SimpleDesignPayload`/`DesignP1Payload`/`DesignP2Payload` 的 REQ/验收/UI/契约/NFR/技术栈/状态机等机器字段；payload 与 Markdown 不一致由 `ERR-ART-006/007` 处理）；
  2. **设计注册表/DesignGraph**：`buildDesignRegistry` 的 `entries`/`counts`（IF/FIELD/FRAME/UI/REQ/FP/TP）与 `files`；L10 落地后直接消费 `DesignGraph` 节点/边（不重复抽取）；
  3. **H3 NFR 适用性结构化记录**：`state.nfrApplicability`（`mode: zero|some`、16 行 `rows`、`challenge` 裁定、`confirmation` 绑定、`status`）；未落地时 `mode: "unknown"`（不得推定适用/不适用）；
  4. **state 结构化字段**：`type`（normal/hotfix）、`mode`（simple/standard）、`stage`、`workflowVersion`、`questions`（结构化 `kind`/`status`/`disposition`）、`changes`（open CR）、`confirmations`（J2 确认记录）、`testDesignIsolation`/`designConsistencyMode`/`evidencePolicy`（若已落地）、`gaAnalysis`/已有改进项（`improvements` 索引）、`escalations[].acceptedItems`（人工接受/未自动化/人工走查项）；
  5. **既有结构化判定函数**：`uiRequirementDeclaration`/`isUiRequirement`（**显式 `界面类需求：是/否` 声明优先**；无声明时按结构化 UI-NNN/映射表推导，**不扫散文关键词**）、`smokeRequirement`/`isFrontendAssetPath`（前端资产变更，来自交付文件清单与 TODO 91 分类，不猜）、`checkBuildToolchainSection`（构建/工具链声明）、`state.artifacts` 的当前版本/hash。
- **禁止来源**：评审人自由文本/`naReason`/`applicabilityBasis`（提交里的自报适用性）、作者在正文里的“不涉及/无 UI”等说明词、模板示例文字、AI 主控自述、从 Markdown 关键词推导适用性。上述内容**不得**成为 NA 成立依据。

**类型（`src/types.ts` 新增；`src/applicability-facts.ts` 计算）**

```ts
export interface ApplicabilityFacts {
  schemaVersion: 1;
  requirementId: string;
  workflowVersion: 1 | 2;
  mode: "standard" | "simple";
  requirementType: "normal" | "hotfix";
  stage: Stage;
  reviewStage?: Stage;                 // 正在评审的阶段（用于阶段相关检查项）
  source: "structured" | "legacy-markdown"; // v2 必须 structured；legacy-markdown 仅旧需求显式标记
  sourceRefs: string[];                // 事实来源摘要：artifact kind/version/hash、payload path、state 字段、registry/graph digest、H3 record hash
  missingStructured: string[];         // 必需结构化来源缺失项（v2 → 不得 NA，且按 ERR-REV-055 阻断）
  factsDigest: string;
  // —— 各检查项 NA 判定所需结构化事实（全部来自上述结构化来源） ——
  uiRequirement: {
    declared: "yes" | "no" | undefined; // 显式 界面类需求 声明（结构化字段优先）
    isUi: boolean;                      // 显式声明 > UI-NNN/映射表/结构化 UI 条目；无结构化事实时为 false 但 applicableKnown=false
    applicableKnown: boolean;
    uiElementIds: string[];             // UI-NNN
    hasFrontendAssetChange: boolean;    // 交付文件清单/前端资源路径（isFrontendAssetPath）/91 classifyChangeSet，不猜
    frontendAssetRefs: string[];
  };
  scope: {
    requirementCount: number;
    reqIds: string[];
    inScopeCount: number;
    outOfScopeCount: number;
    notDoByAngleCount: number;
    openChangeRequest?: string;
  };
  contracts: {
    ifCount: number; fieldCount: number; frameCount: number; uiCount: number; total: number;
    entryIds: string[];                 // IF/FIELD/FRAME/UI 结构化条目
    from: "registry" | "design-graph" | "structured-payload" | "none";
    digest: string;
  };
  nfr: {
    mode: "legacy" | "zero" | "some" | "unknown";
    confirmed: boolean;                 // H3 记录已确认且绑定当前交付件
    zeroConfirmed: boolean;             // 16 类挑战全部 upheld + 显式确认 + 无未消解预检命中
    applicableCount: number;
    evidenceIndicatorsCount: number;
    recordHash?: string;
    priorityConfirmed?: boolean;
  };
  asyncLifecycle: {                    // 连接/会话/异步生命周期（TS-21）
    declared: boolean;                  // 结构化声明/状态机/持久化/外部接口/并发条目
    refs: string[];
    known: boolean;
  };
  buildToolchain: {
    declared: boolean;                  // 结构化构建/工具链声明（dev-report §8 或设计构建约定）
    hasBuildScript: boolean;
    hasLockfile: boolean;
    refs: string[];
  };
  manualReview: {                       // 必须人工走查/未自动化项（结构化记录）
    requiredCount: number;
    acceptedItems: string[];            // resolved 升级的 acceptedItems（精确匹配键）
    allAccepted: boolean;
  };
  improvements: { count: number; gaAnalysisKind?: "analyst" | "failed_recorded" | "no-findings" };
  availability: {                       // 其他结构性风险面（由结构化条目/技术栈推导，不用关键词）
    hasPersistence: boolean; hasExternalInterface: boolean; hasConcurrency: boolean;
    reliabilityApplicable?: boolean;    // H3 可用性/可靠性行（无 H3 时 undefined）
  };
  unknownFacts: string[];               // 无法从结构化来源确定的 factKey（对应检查项一律 required）
}
export function deriveApplicabilityFacts(
  state: RequirementState,
  deps: { artifacts: Partial<Record<ArtifactKind, string>>; structuredPayloads?: Partial<Record<ArtifactKind, unknown>>; registry?: DesignRegistry; designGraph?: DesignGraph; changedFiles?: string[]; h3?: unknown },
): ApplicabilityFacts;
export function checklistItemApplicability(itemId: string, facts: ApplicabilityFacts): "required" | "naAllowed" | "notApplicableWithFact";
export function assertFactsBoundToCurrentArtifacts(facts: ApplicabilityFacts, state: RequirementState, artifacts: Partial<Record<ArtifactKind, string>>): void;
```

**检查项事实键（`naFactKey`）映射（单一来源在 `constants.ts` 元数据，不散落判断）**

| 检查项 | `naFactKey` | 允许 NA 的结构化事实（必须成立；否则 `required`） |
|---|---|---|
| `CL-15`、`P1-12`、`P2-12`、`SM-12` | `uiRequirement` | `uiRequirement.declared === "no"` 且有结构化来源（显式声明）；或 `applicableKnown && !isUi && uiElementIds.length === 0` |
| `P1-04`、`P2-05`、`SM-04` | `nfr.applicability` | `nfr.mode === "zero" && nfr.zeroConfirmed && nfr.confirmed`（H3 记录绑定当前交付件）；仅“写了不适用”不够 |
| `P1-06` | `availability.reliability` | 结构化事实表明无可靠性风险面（`reliabilityApplicable === false` 且 `hasPersistence/hasExternalInterface/hasConcurrency` 均 false、无重试/超时/幂等/降级的结构化声明）；H3 未落地/未知 → `required` |
| `CR-15`、`TS-18` | `uiOrFrontendAsset` | `uiRequirement.applicableKnown && !isUi && !hasFrontendAssetChange`（且无 open 前端交付项）；界面类需求/有前端资源变更 → `required` |
| `TS-21` | `asyncLifecycle` | `asyncLifecycle.known && declared === false`（无连接/会话/异步生命周期结构化事实）；未知 → `required` |
| 其余全部（核心项：`CL-01..`、`CR-01..`、`P1-01`、`P2-01`、`TS-01` 等） | 无（`naAllowed` 缺省 false） | 永不 NA（`required`） |

**事实来源缺失/legacy 策略（新需求不得静默走 legacy）**

- `state.workflowVersion === 2`（新需求）：`source` 必须为 `structured`；`deriveApplicabilityFacts` 必须能得出所有被清单引用的 factKey；否则 `missingStructured`/`unknownFacts` 非空 → `ERR-REV-055`；评审人提交任何 `na` 即拒绝（`ERR-REV-055/056`）；即使不提交 NA，也必须在 `req_status`/评审材料显式列出“适用性事实来源缺失”并阻断批准（不得按 legacy 放行）。
- `legacy`（旧 state/旧交付件无结构化来源）：`source: "legacy-markdown"`，**显式标记**在 `state`/评审材料/`statusText`（“旧需求无结构化适用性事实；J1 仅按旧兼容规则 + warning”）；旧需求可继续旧行为，但**不得把新需求降为 legacy**（降档仅真人 `acceptedItems` 含 `policy:workflow-v2-downgrade`，§2.4）。
- 结构化事实变化（交付件/结构化 payload/H3 record/registry/变更任务/问题 revision 等）→ `factsDigest` 变化；`reviewSubmit` 在 `withState` 锁内**基于当前 state/结构化产物重新 `deriveApplicabilityFacts`** 并重算适用性，不信任提交时自报的 NA 理由/适用性/旧 factsDigest；不一致 → `ERR-REV-057`。
- 与 TODO 65/91/L10/K11/M1 协调：`applicability-facts.ts` 只消费 91 的 `classifyChangeSet`/`changedFilesByClass`（文件分类）、L10 `DesignGraph`（契约/结构条目）、K11 `PacketSemanticModel`（REQ/验收/UI/NFR 语义，若可用）、M1 设计版本 hash 作为来源；**不重复实现它们的解析/分类**；H3 未落地时 `nfr.mode:"unknown"`（`P1-04/P2-05/SM-04` 一律 `required`），H3 落地后自动读取其 record。

**测试（PR-2A，`test/applicability-facts.test.mjs`）**

- 无 UI + 显式 `界面类需求：否` + 无前端资产 → `uiRequirement.applicableKnown=true`，`CL-15/CR-15/TS-18` 返回 `naAllowed`；有 UI-NNN 或 `界面类需求：是` → `required`；无声明且无 UI 结构 → `applicableKnown=false` → `required`（不得猜“非界面”）。
- 无契约项（IF/FIELD/FRAME/UI 计数为 0）→ 相关项按事实允许 NA（如适用）；存在任一契约项或注册表解析失败 → `required`。
- H3 零适用 **且已确认且绑定当前交付件** → `P1-04/P2-05/SM-04` 返回 `naAllowed`；H3 未确认/失效/未落地 → `required`；仅表里写“不适用”但无确认记录 → `required`。
- 旧交付件无结构化事实（legacy）→ `source:"legacy-markdown"` 明确标记 + warning，不静默当 structured；v2 同一输入 → `ERR-REV-055`；事实缺失/来源未知项一律 `required`。
- 结构化事实驱动适用性自动变化：新增 UI 节点/契约条目 → 之前允许 NA 的项变为 `required`；事实修改后 `factsDigest` 变化；作者自报 `naReason` 不影响判定；自报 facts 被服务端覆盖/拒绝。
- `factsDigest` 与当前交付件/hash/结构 payload 绑定；过期 facts 提交 NA → `ERR-REV-057`。
- 与 `deriveApplicabilityFacts` 两次同输入结果稳定（determinism），不依赖评审人/作者文本。

#### 4.1.1 J1 门禁与证据（依赖 4.1.0；PR-2B）

**改动**

1. `src/constants.ts`：`ChecklistItem` 扩展 `{ id, item, required?: boolean; naAllowed?: boolean; naFactKey?: string; counterProof?: boolean }`（`required` 缺省 `true`，`naAllowed` 缺省 `false`，`counterProof` 缺省 `false`，`naFactKey` 缺省无=不可 NA）。条件项显式标 `{ required: false, naAllowed: true, naFactKey: "…" }`（映射表见 4.1.0）：`CL-15`/`P1-12`/`P2-12`/`SM-12`（`uiRequirement`）、`P1-04`/`P2-05`/`SM-04`（`nfr.applicability`）、`P1-06`（`availability.reliability`）、`CR-15`/`TS-18`（`uiOrFrontendAsset`）、`TS-21`（`asyncLifecycle`）。`counterProof: true` 标在高风险项：`P1-07`、`P2-03`、`CR-02`、`CR-14`、`CR-16`、`TR-06`。
2. `src/types.ts`：`ReviewChecklistItem` 增加 `required?: boolean; naReason?: string; applicabilityBasis?: string; naFactKey?: string; factValue?: string; factsDigest?: string;`；`ReviewSubmission` 增加 `counterEvidence?: string; materialVersion?: string; packetVersion?: number; packetSemanticHash?: string; factsDigest?: string;`；提交入参 `checklist` 项增加 `naReason?`、`applicabilityBasis?`（**仅作说明；适用性本身由插件从 facts 重算，不以提交为准**）。
3. `src/review-evidence.ts`（新）：`isVerifiableEvidence(evidence, { mode }): { ok: boolean; reason?: string }`：
   - legacy（`mode:"legacy"`）：长度 ≥8 且匹配 `/[#：:\/.]|(?:\b\w+\.md\b)/i`（去掉 A5.1 的裸 `md` 分支；与 TODO 41 共用本函数，TODO 41 不再另写正则）；
   - v2：长度 ≥12、非占位（整句仅为“通过/合理/已检查/OK/无问题/已核对/无异常”等）、必须含至少一个具体引用 token：文件/路径（`[\w./-]+\.(?:md|json|ts|js|mjs|cjs|css|html|log|txt|ya?ml)`）、章节（`#`/`§`+名称）、实体 ID（`REQ/FP/TP/MOD/IF/WB/DTC/TC/EV/UI/F/CL/CR/TR/TS/OBS/ESC/Q/CONF/NFR/ANG` + 编号）、行号（`第N行`/`:N`）、哈希指纹（`sha256[:=]?[0-9a-f]{8,}`）；若传入 `materialText`，证据中每个实体 ID 必须能在材料文本中找到（找不到 → `ERR-REV-053` 说明“引用了材料中不存在的 ID”）。
   - `validateNaReason(naReason, applicabilityBasis, ctx)`：理由 ≥10 字符、非占位；依据 ≥8 字符且必须引用**当前结构化事实**（`facts:<naFactKey>=<值>` 或 `factsDigest` 前缀 / 事实来源 `artifact`/`payload`/`registry`/`H3 record` 的引用形态）；否则 `ERR-REV-051`；`applicabilityBasis` 与锁内重算的 fact 值不一致 → `ERR-REV-057`。
4. `src/service/review.ts` `normalizeChecklist(requiredChecklist, submittedChecklist, ctx?: { mode, stage?, materialText?, facts?: ApplicabilityFacts })`：
   - 保留未知 ID/缺项/结果枚举校验（缺项与未知 ID 文案不变，避免无关测试破坏）；
   - 对每个 item 用 `checklistItemApplicability(item.id, facts)` 得到 `verdict`（v2 必传 `facts`，缺失 → `ERR-REV-055`；legacy 走 `naAllowed` 元数据 + warning，**但事实来源缺失仍显式标记**）：
     - `verdict === "required"` 且提交 `na` → 抛 `ERR-REV-056`（“该项按当前结构化事实为适用/必需，不允许 NA：…”）；核心项（`naAllowed:false`）→ `ERR-REV-050`；
     - `verdict === "naAllowed" | "notApplicableWithFact"`：校验 `naReason`+`applicabilityBasis`（含事实引用）并入 `ReviewChecklistItem`，并写入服务端计算的 `naFactKey`/`factValue`/`factsDigest`；
     - 提交的 `applicabilityBasis` 声称的事实/适用性与 `facts` 不一致 → `ERR-REV-057`；
   - 证据：`isVerifiableEvidence(evidence, { mode: ctx?.mode ?? "legacy" })` 不通过 → `ERR-REV-053`（legacy 下沿用原错误文案，避免旧测试断言变化）；
   - 返回项附加 `required`/`naReason`/`applicabilityBasis`/`naFactKey`/`factValue`/`factsDigest`。
5. `reviewSubmit`：
   - 计算 `mode = isWorkflowV2(state) ? "v2" : "legacy"`；**在锁内**用当前 state/结构化产物重新 `deriveApplicabilityFacts`（不信任客户端传入的 facts/适用性/NA 理由），校验 `assertFactsBoundToCurrentArtifacts`（失败 `ERR-REV-055`）后传入 `normalizeChecklist`；在锁内重建材料（见 §4.5）并传 `materialText`；
   - `approved`：对每个 item，`required===true` 且 `result!=="pass"` → 抛 `ERR-REV-052`（列出 ID）；只有 `checklistItemApplicability(item.id, facts)` 为 `naAllowed`/`notApplicableWithFact` 的项允许带理由/依据的 `na`；任何 `fail` 仍拒绝；
   - 当 `approved && findings.length===0` 且本阶段清单含 `counterProof` 项（v2）：要求 `input.counterEvidence` 非占位（≥20 字符且含引用 token），存入 `ReviewSubmission.counterEvidence`；缺失 → `ERR-REV-054`；
   - `ReviewSubmission` 保存 `factsDigest`/`packetSemanticHash`/`materialVersion`（供复算/审计）；事件 `review.submit` 记录 `applicability.verdicts`/`factsDigest`；
   - 门禁 `reviewGate`（`gates.ts:93`）在 v2 复查已存批准提交的 checklist 不变量（防御旧数据/绕过）：用当前结构化事实重算 `checklistItemApplicability`，required 非 pass → `ERR-REV-052`；`na` 无理由/核心 NA → `ERR-REV-050/051`；NA 与当前 facts 矛盾/事实缺失 → `ERR-REV-055/056`；
   - 检查项元数据纳入 `checklistForStage` 的 simple 覆盖（`CHECKLIST_SIMPLE_ITEM_OVERRIDES` 只改文案不改元数据）。
6. `index.js` `req_review_submit` schema：checklist 项增加 `naReason`、`applicabilityBasis`（可选），顶层增加 `counterEvidence`；描述明确“核心项禁止 NA；NA 的适用性由插件按结构化事实派生（`ApplicabilityFacts`）；可 NA 项必须给理由并引用事实；批准要求所有 required 项 pass；高风险零发现需反证说明”。`src/service/common.ts` 评审 brief 指令、`roles.js` 评审 persona 同步。`src/constants.ts` `STAGE_BRIEFS` 同步。

**依赖顺序与上线约束**

- 实施顺序：**PR-2A（4.1.0 结构化事实来源：`applicability-facts.ts` + `ChecklistItem` 元数据/`naFactKey` 常量 + 测试）→ PR-2B（4.1.1 J1 门禁/证据/锁内重算）**；PR-2B 的出口判据包含 PR-2A 已合并且事实来源缺失时 fail-closed。**PR-2A 未落地时不允许单独合入/启用 J1 的 required/NA 门禁**；若为兼容旧需求保留 `naAllowed` 元数据而不接 `ApplicabilityFacts`，只能作为 legacy 过渡并显式标注“未启用结构化事实”（不满足本设计 v2 验收）。
- 与 TODO 65/91/L10/K11 的协调：91 文件变更分类是 `hasFrontendAssetChange` 的来源；L10 DesignGraph 是 `contracts`/`uiRequirement` 的来源；K11 的 `PacketSemanticModel` 是 REQ/验收/UI/NFR 语义来源；这些来源未落地时相应 fact 标 `unknown`（对应检查项 `required`，不猜）；H3 未落地时 `nfr` 相关项 `required`（保持旧 NFR 规则，不启用 v2 减重）。
- 与 M1 的协调：`factsDigest`/`packetSemanticHash` 进入证据/评审绑定；M1 设计版本变化时旧 facts 失效，需重算；wording-format 不改变语义事实（K11）。

**兼容**：`required` 缺省 `true`、`naAllowed` 缺省 `false` 的元数据对所有版本生效（旧测试无 NA 用例）；**结构化事实判定（`ERR-REV-055/056/057`）仅 v2 启用**；legacy 旧需求保持旧行为并在材料/状态显式告警“适用性事实来源为 legacy-markdown”；证据引用严格匹配仅 v2；legacy 仍用修复后的旧正则（A5.1 去掉裸 `md`）。

**测试（新建 `test/review-checklist-enforcement.test.mjs`，依赖 `test/applicability-facts.test.mjs` 的事实夹具）**：全 NA 批准拒绝（`ERR-REV-050/052`）；核心项 NA（`CL-01`、`CR-01`、`P1-01`）拒绝；**事实证明不适用**的可 NA 项（`CL-15` 显式非界面且无 UI、`CR-15` 无 UI 且无前端资源、`P1-04` H3 零适用已确认）带 `naReason`+引用当前事实的 `applicabilityBasis` 批准通过；可 NA 项缺理由/占位/依据未引用事实 → `ERR-REV-051`；**评审人自报“不涉及/非界面”但结构化事实为 UI/有契约 → `ERR-REV-056`；提交自报事实/过期 factsDigest → `ERR-REV-057`；v2 事实来源缺失 → `ERR-REV-055` 并阻断批准（不得静默 legacy）；结构化事实变化（新增 UI/契约/H3 零适用确认/失效）后同一 NA 自动变为不允许/允许**；空/占位/引用不存在 ID 的证据 v2 拒绝、引用 `clarification.md#功能需求`/`REQ-001`/材料行通过；legacy 旧证据 `"test fixture: section"` 仍通过（兼容断言）；高风险零发现无 `counterEvidence` 拒绝、有具体反证通过；`changes_requested` 允许带 NA（仍至少一个 fail）；门禁复查旧批准缺 required pass / NA 与当前 facts 矛盾阻断；schema/persona/清单同步断言。

### 4.2 J2 + J3 + K5 + K8（TODO 66）真人确认链、问题模型与来源绑定

#### 4.2.1 J2 真人确认链与信任边界（模型见 §3.1；依据 `host-capability-probe.md` 修订）

- **确认请求由插件工具发起（真实 UI 问答）**：`req_scope_confirm`、`req_escalate(resolve)`、`req_question(answer)`、热修授权、缺陷第二判断、策略降档等确认类工具在 `execute(args, exec)` 内取 `ctx.get('userQuestions')`，调用 `ask({questions, agent: exec.agent, signal: exec.signal, wait:{callId: exec.callId}})`（阻塞式）。问题由插件从**可信 state** 确定性生成：需求 ID、待确认项/动作摘要、state 版本与 digest（`questionsRevision`/`scope`/`escalation`/`hotfix` 状态摘要）、一次性 `nonce`、明确的 `Approve`/`Reject` 标签（可附自定义理由）；答案由 UI 直接返回插件代码，**不经过 lead 模型**。`ask` 只接受精确的 live **root** Agent；子代理 origin 被 `DELEGATED_CALLER` 拒绝；headless/无 answerer 返回 `NO_PROVIDER`。
- **插件签发一次性 confirmationId 与完整记录**：`ask` 返回后插件在 `state.confirmations` 创建 `ConfirmationRecord`（`id:CONF-NNN` + 插件签发的一次性 `confirmationId`；`requirementId`、`kind`、`target/action`、`questionDigest`、`stateDigest`、`nonce`、`answer`、`answeredAt`、`sessionID`、`callId`、`policyVersion`、`expiresAt`、`identityVerified:false`、`trustLevel:"host-ui-answered"`、`source:"plugin-ask"`）；消费时校验记录存在、`confirmationId` 未用、未过期、`questionDigest`/`stateDigest`/`nonce`/`policyVersion`/target 与当前一致（`consumeConfirmation`，否则 `ERR-CONF-002`/`ERR-CONF-005`）。`state.scope` 增加 `confirmationId?`、`confirmationSource?: "plugin-ask"|"lead-recorded"`、`confirmationTrust?: "host-ui-answered"|"lead-attested"`；`Escalation` 增加 `confirmationId?`、`confirmationSource?`、`confirmationTrust?`、`confirmedBy?`、`highRisk?: boolean`；`Defect.secondJudgment`、`hotfix-note` 引用同一 `confirmationId`。
- **lead 模型不得/无法代填**：问题文本/选项由插件生成，`confirmationId` 只在 `ask` 返回后由插件签发；答案只取 UI 返回值（`answers[].selected/custom`），工具输入中的 `answer`/`decision`/`confirmedBy` 不作为强确认依据。客户端传入的 `confirmationId` 只能引用既有插件签发且未用的记录，自填/伪造/篡改摘要一律 `ERR-CONF-002`。`ask_user_question` 工具本身没有 `confirmationId`/`answerId`/签名，本设计不依赖它出具凭证。
- **失败封闭矩阵**（`userQuestions` 缺失/无 answerer/非 live root/`ask` 抛错或超时 → `ERR-CONF-007`）：

| 场景 | 默认（`requireHost=false`） | `requireHost=true` |
|---|---|---|
| 高风险动作（范围确认、真人裁决/豁免、热修授权、策略降档、缺陷第二判断；及含 `policy:`/`smoke:browser`/`scope:`/`file:`/`risk:`/`defect:`/`hotfix:` 的接受项） | 必须 `plugin-ask` + `ConfirmationRecord`；无 UI 能力 → **fail-closed**（`ERR-CONF-003`/`ERR-CONF-007`），不允许 lead-attested 冒充 | **fail-closed**（`ERR-CONF-004`/`ERR-CONF-007`） |
| 普通动作（普通问题回答、技术栈确认、非高风险备注确认） | 可 `plugin-ask`；无 UI 能力时可 `lead-attested` 兜底，记录显式 `source:"lead-recorded"`、`trustLevel:"lead-attested"`，展示“主控代录、非独立真人证明” | 必须 `plugin-ask`；无 UI 能力 → `ERR-CONF-004`/`ERR-CONF-001` |
| 历史/已存在的 `lead-attested` 高风险项 | 保留但标注 `highRisk:true`+`trustLevel:"lead-attested"`；不得改写为强确认，进入 GA「未独立验证的高风险接受项」/残余风险；后续新动作必须走 `plugin-ask` | 同样按残余风险列出，且新增高风险动作 fail-closed |

- **展示与审计**：`review-input.ts:303-321` 的 `acceptedEscalationsSection` 增加“来源/信任档位/`confirmationId`（截断）/确认人（身份未验证）”列与脚注（`host-ui-answered` 标注“Host 中介 UI 回答、不验证回答者身份”；`lead-attested` 标注“主控代录、非独立真人证明”）；`ga.ts` 的 `acceptedEscalationLines` 同步；GA 文档新增「未独立验证的高风险接受项」节（§4.4）；`common.ts` `statusText` 的范围确认行显示信任档位；`scope-baseline.json` 同步。可选审计 hook：`ctx.on('tools/result')` / `ctx.on('session/event')` / 包装 `user-questions/request` 只作观察审计，**不作为**信任来源（阻塞式回答没有单独 answer 事件/投影）。
- **边界与折中**：`host-ui-answered` 只证明“插件经 Host 向当前 Session 的已连接 UI 发问并拿到回答”，**不证明**回答者是否需求提出人本人（Host 无身份认证）、不证明“屏幕对面是人”；文档与展示不得写“真人已确认/身份已验证”。`leadSessionID` 只保留 `assertLeadSession` 路由约束（`driveAction(bind)` 可接管会话），**不**作为真人授权凭证；README/SPEC 信任边界节（OPT-12 已规划位置）补一句“会话归属≠提出人确认”“Host 中介 UI 回答≠提出人身份证明”。`dsh-user-approval` 只表达 allowed-once/rejected 权限语义且需要 open turn/`never` 策略会直接拒绝，不用作通用确认链。
- **与 I5 隔离 assignment 的一致性**：`design-isolation` 隔离 assignment 中 `ask_user_question` 被 `restrict` 屏蔽，`req_question`/`req_escalate`/`req_scope_confirm` 被 `guard` 拒绝，且子代理 origin 会被 `ask` 拒绝；**隔离测试设计不发起真人确认/提问**。如需真人确认，由主控（live root Agent）用确认工具发起 `ask` 并把结果/材料投递给隔离 assignment（见 `docs/2026-12-18-test-design-isolation-design.md` §3.1.2/§3.1.4）。
- **与 J3/K5/K8 的来源绑定**：技术栈确认（J3）的 `ConfirmationRecord` 可为 `plugin-ask`（若 lead 经 UI 问答）或普通动作的 `lead-attested` 兜底，至少一条确认记录且 `confirmedBy`/opts 一致（`ERR-CLAR-041/042`）；问题回答历史（K5）`QuestionAnswer.source` 为 `plugin-ask`|`lead-recorded` 并引用 `confirmationId`；验收来源凭证（K8）可引用 `CONF-NNN`/`confirmationId`；K3 重冻结条件的确认记录同样带信任档位。
- **最小 Host 接口（未来增强，非前置）**：若 Host 在 `userQuestions.ask` 返回 Host 签发 `confirmationId`/`answerId`、把问答持久化为 session 事件或提供 verify API、并支持用户主体认证，可替换插件自签发/自校验实现；当前不依赖、不假装存在。

#### 4.2.2 J3 技术栈确认校验与简易模式补问路径

- `validateClarification(markdown, denylist?, options?: { state?: RequirementState; workflowVersion?: number })`、`validateSimpleDesign(markdown, state?)`：`checkTechStackConfirmation(markdown, out, ctx)`：
  - v2：必须存在技术栈章节（`技术栈与运行环境`/`技术栈`），章节内必须有结构化行/字段：`确认人：<非占位>`、`确认时间：<YYYY-MM-DD 或 ISO>`、`确认问题：Q-NNN`（Q 必须存在、`status==="answered"`、`kind` 为 `tech-stack`/文本含技术栈）、`确认项：<optionId 或选项文本>`；若 `state` 中有 `ConfirmationRecord`（kind `tech-stack`/`question-answer`，`questionId` 匹配）则校验 `confirmedBy` 与之一致，至少需一条确认记录（`lead-attested` 也可）→ 缺失/字段不全 `ERR-CLAR-041`；Q 不存在/未答/确认不匹配/`confirmationId` 非插件签发或未用/摘要或 state 版本不匹配 → `ERR-CLAR-042`；整章缺失或未记录确认 → `ERR-CLAR-040`（v2 error）。
  - legacy：保留 warning（缺技术栈/无确认记录），但修正“只扫‘确认’二字”的缺陷：确认记录改为检测 `确认人`+`确认时间` 或 `Q-NNN` 结构（legacy 缺仍 warning，输出文案保持兼容或仅细化）。
  - 简易模式：`validateSimpleDesign` 的 §1.1 按同一规则校验（当前 `validation.ts:2101` 仅 warning）；模板 §1.1 增加 `确认问题：Q-NNN`、`确认时间`、`确认项`。
- 模板同步：`clarification` 的「技术栈与运行环境（需求提出人确认）」章节与 `simple-design` §1.1 增加字段行与示例；`common.ts` clarifier 指令（`496`）与 designer 指令（`503-507`）同步“必须引用 Q 与确认记录”。
- 简易模式补问路径（角色/阶段/简报）：
  - `req_question(add)` 允许 `req-clarifier`、`req-lead`，以及 `simple_design`/`simple_review` 的 `req-designer-p2`；阶段 `clarifying`/`clarification_review`/`simple_design`/`simple_review`；
  - `common.ts` `briefText`：`req-designer-p2` 在 simple 阶段指令改为“技术栈/验收口径存在分歧或未记录时，直接调用 `req_question(action="add")` 登记阻塞问题（给出候选项/推荐项与理由），由主控向提出人提问并 `answer`；回答后更新 simple-design 再提交；`req_question(add)` 不再要求必须另调 clarifier”；`req-lead` 指令增加“简易模式补问：设计人可直接 add；主控负责向提出人发问并 answer；仅在需要澄清人产出补充材料时调度 clarifier”；
  - `index.js` `req_question` 描述与 `roles.js` designer-p2/clarifier persona 同步；`docs/SPEC.md` 同步。
- 测试（`test/tech-stack-clarification.test.mjs` 扩展）：v2 缺技术栈/缺确认人/缺确认时间/无 Q 绑定/引用未答 Q/确认记录不匹配均 error（`ERR-CLAR-040/041/042`）；完整绑定通过；legacy 同夹具仍 warning 不 error；简易模式 designer-p2 在 `simple_design` 可直接 `add` 技术栈问题（2–4 候选+推荐+理由），主控 `answer` 后可提交/冻结；标准模式 designer-p2 add 仍被拒；clarifier 仍可 add；brief/persona 文案断言。

#### 4.2.3 K5 问题模型（模型见 §3.2）

- `req_question` 三动作与字段、`question-model.ts` 规则、持久 ID 与历史追加见 §3.2。
- `qaMarkdown`（`common.ts:579`）扩展为展示 `revision`、状态、最新回答与处置（历史在 `qa.md` 追加“回答历史”或由 packet/审计展示，旧列保留兼容）。
- `Question` 回答再次提交：追加 `answerHistory` 新项、更新投影；旧答案仍保留可审计（K12 场景 5）。`ambiguous` 检查（`clarify.ts:119`）保留，针对最新回答。
- 迁移：旧 state 的 `Question` 无 `answerHistory` 时由 `normalizeState` 用 `answer/answeredAt` 合成一条 `lead-recorded` 历史（`answeredBy` 取 `state.proposer` 或 `""`，不伪造 `plugin-ask` 凭证/`confirmationId`）；`revision` 默认 1；`disposition` 缺失按“未处置”处理（legacy 需求不强制，v2 需求冻结前要求）。
- 测试（`test/question-model.test.mjs`）：选项/推荐/optionId 校验；回答 A→B 历史保留两次与回答人/确认凭证；`questionsRevision` 每次变更递增；`disposition` 合法/非法（incorporated 缺 refs、no-impact 缺理由、superseded 无替代）→ `ERR-CLAR-051`；选项非法 → `ERR-CLAR-052`；旧 state 无历史合成与损坏历史 → `ERR-CLAR-053`；`qa.md` 展示与 `nextQuestionId` 不复用（结合 CR 场景）。

#### 4.2.4 K8 验收口径与技术栈确认绑定来源

- 澄清件与简易设计的「验收口径语义」表新增两列：`来源（提出人/既有契约/评审接受）`、`来源凭证`。`checkAcceptanceSemantics(markdown, requirements, label, out, ctx)` 在 v2 下：
  - 列必须存在且每行填写；`来源` 枚举映射：`proposer`（提出人）→ `来源凭证` 必须含 `Q-NNN`（该 Q 已答且已 disposition=incorporated 或 no-impact）及/或 `CONF-NNN`（`ConfirmationRecord` 类型 scope/question-answer）；`existing-contract`（既有契约）→ 必须引用真实存在来源：`文件路径#符号`/`IF-xxx`/`契约项 ID`/`REQ-xxx`（由 `state` 设计注册表或文件存在性核对；无法读取文件时只校验形态并标 warning，由评审人工核验）；`reviewer`（评审接受）→ 必须引用已批准评审阶段+round 或 finding/ESC ID（该评审已存在或 ESC resolved）；
  - 作者推导的新增约束未获评审接受（`来源` 非 reviewer 且 `来源凭证` 为空/占位）→ `ERR-CLAR-075`；
  - legacy：缺少新列不报错（保持旧 4 列通过），旧数据输出不变；v2 旧 4 列缺列 → error 并提示补列。
- `ClarificationPacket.acceptanceSemantics` 收录上述来源与凭证（§3.3），下游设计/测试材料可见；`validation.ts` 的 `ClarificationData` 增加 `acceptanceSources` 供注册表/追踪使用。
- 模板同步：clarification 与 simple-design 的验收语义表（`constants.ts` 对应章节）加两列与示例；`CHECKLISTS` CL-16/SM-14 文案补“来源/来源凭证”。
- 测试（扩展 `test/acceptance-semantics.test.mjs`）：v2 缺来源列/缺凭证/引用不存在 Q 或文件或评审 → error；`proposer+Q-001+CONF-001` 通过；`existing-contract+src/x.ts#fn` 通过；`reviewer+design_p1_review r1` 通过；作者推导无评审接受 → `ERR-CLAR-075`；legacy 4 列旧夹具仍通过；`ClarificationPayload`/packet 中来源字段一致（OPT-01 落地后）。

### 4.3 J4（TODO 67）CR 历史与 ID/版本单调

**改动**

1. `src/history.ts` 新模块与 `src/store.ts` `next*Id`/`nextReviewRound` 委托（§3.4）。
2. `src/service/ga.ts`：
   - `changeAction(open)`：CR 编号用 `allocateId(state,"change")`（不再 `state.changes.length+1`，`ga.ts:117`）；记录 `reportedImpact`（输入 `impact`）与 `supersededPacketVersion`；**2026-12-18 修订**：不再在 open 时无条件 `invalidateDownstream` 全部下游——只记录 CR、标 packet 为 `superseded`、置 `scope.frozen=false` 并切到 `clarifying`/`simple_design`（等待更新后的交付件/新 packet 与 `classifyPacketChange` 的实际分类）；真正失效在重新冻结/简易评审通过生成新 packet 时按 `InvalidationPlan` 分域应用（§3.4/§4.10）。`blockedOn` 的清理由 TODO 31 派生化（若 TODO 31 未落地，保留现有清理但记录为 TODO 31 范围）。
   - `changeAction(close)`：使用活动评审判据（`clarificationReviewApproved`/`simpleReviewApproved` 均基于 `latestActiveReview`）、活动 packet 当前（`semanticHash` 与当前一致）与本次 `PacketChangeAssessment`；写 `packetVersionAfter`/`effectiveImpact`/`affectedDomains`/`resumeStage`；**wording-format**：`resumeStage` = 变更前阶段，CR 关闭后直接回到该阶段（下游交付件/评审/证据仍有效）；**semantic**：`resumeStage` = 最早失效阶段（矩阵计算）；事件 `change.closed` 记录 assessment 摘要（`changeClass`/`domains`/`invalidation`）。
3. `src/service/review.ts` `reviewSubmit`：新建 review 时 `round = allocateReviewRound(current, stage)`；`latestActiveReview` 选择；`reviewMarkdown` 可显示历史（`reviewMarkdown` 接收 review 对象不变）；`currentReviewHash` 对下游阶段改用 `packetSemanticHash`（§3.3/§4.9），wording-format 不使下游评审失效。
4. `src/service/clarify.ts` `artifactAction`：`version = nextArtifactVersion(current, kind)`；写入 `artifactHistory` 与 `artifacts`；被 supersede 的旧版本不移除。
5. `src/service/common.ts`：`statusText`/`reviewMarkdown` 显示活动版本号与历史数量（“当前 v3；已 supersede 2 个历史版本”）；`traceability` 用活动交付件（`readArtifact` 已是活动文件，磁盘文件在 CR 后仍存在但需重新提交才能注册；`requireArtifact` 的 simple 注册检查保持）。
6. `src/gates.ts`：`latestReview` 改为活动选择；下游评审哈希（§4.9）包含 `packetSemanticHash`（wording-format 不变）/受影响域 hash，而非完整 `packetHash`；`requireArtifact` 的 `state.artifacts[kind]` 活动指针语义不变（受影响域需重提；wording-format 不需要重提）；旧 state 兼容。
7. 迁移：`normalizeState` 为旧 state 补 `counters` 与 `artifactHistory`（当前活动的 artifacts 作为 v1 历史）；`reviews` 旧记录 `superseded` 缺省 false；旧 `reviews` 中若存在已删除历史无法恢复（不伪造），只保证之后单调。

**测试**（新建 `test/history-monotonic.test.mjs`，扩展 `test/change-impact-classification.test.mjs`）：CR open 后按分类而非无条件删除——**wording-format CR**：`artifactHistory` 保留新旧 packet 版本，`state.artifacts` 下游设计/开发/测试交付件仍为 active，旧评审/证据仍有效，`resumeStage` 为变更前阶段；**semantic CR**：只把受影响域活动记录标 `superseded` 并移入历史，`artifactHistory` 保留；重新提交 `clarification`/`design-p1` 后 version 从旧版本+1（不是 1）；`clarification_review`/`design_p1_review` round 递增不复用；旧 review/意见/观察仍可查且 `superseded` 不阻塞门禁（未受影响的域继续有效）；F/OBS/Q/BUG/EV/CR/ESC 编号在 CR 后不重用（删除/过滤场景下由 counters 保证）；`ChangeRequest` supersede 链字段（`reportedImpact`/`effectiveImpact`/`packetChange`/`affectedDomains`/`resumeStage`）正确且 append-only；`latestReview` 只返回活动评审；旧 state（无 counters/history）加载并继续使用时不重复 ID；事件日志记录链与 assessment。

### 4.4 J5 + J11-analyst（TODO 68）GA 分析 fallback 与无改进项依据

**类型**（`src/types.ts`）：

```ts
export interface GaAnalysisAttempt {
  attempt: number;
  at: string;
  by: string;                      // actor（analyst 或 lead）
  source: "analyst" | "lead-recorded";
  outcome: "submitted" | "empty" | "failed";
  error?: string;                  // 具体错误详情（失败时必填）
  materialDigest?: string;         // 尝试时的素材摘要 sha256
  materialVersion?: string;
}
export interface GaAnalysis {
  status: "pending" | "completed" | "failed_recorded";
  submittedAt?: string;
  itemIds: string[];
  attempts: number;
  rationale?: string;              // 空列表提交时必填（判断依据）
  materialDigest?: string;         // 0 条/失败记录绑定的素材摘要
  failure?: { kind: "analyst-unavailable" | "analyst-failed" | "timeout" | "validation-failed" | "other"; error: string; recordedBy: string; at: string; confirmationId?: string };
  fallbackPending?: boolean;       // 改进项写入 pending 目录（未入正式索引）
  fallbackItemIds?: string[];
  noFindingsBasis?: { rationale: string; materialDigest: string; materialVersion?: string; questionsScreened?: number };
}
```

**改动**

1. `src/ga-analysis.ts`（新）：
   - `recordGaAnalysisAttempt(state, attempt)`：append-only `state.gaAnalysisAttempts`，`state.gaAnalysis.attempts` 同步（取历史长度/最大值，`ERR-STORE-012` 保护）；
   - `validateFailRecord(state, input)`：要求 `failureKind` 合法、`errorDetail` 具体（≥10 字符、非占位、可含错误摘要但不得是项目内容/敏感信息，走脱敏）、且存在真实尝试证据之一：`gaAnalysisAttempts` 有 analyst 的 `failed`/`empty`/`submitted` 记录，或 analyst 已完整读取材料（`reviewInputs` 中 analyst 记录 `partsRead` 完成）且记录 lead 的 `lead-recorded` 尝试（`errorDetail` + `attemptedAt`）；两者皆无 → `ERR-GA-001`；
   - `validateEmptySubmission(state, input.items=[])`：`rationale` 非占位 ≥10 字符且 `materialDigest === 投递 record.digest`（并校验投递完整/当前，见 §4.5）；缺失/不一致 → `ERR-GA-002`；记录 `noFindingsBasis`；
   - `renderGaAnalysisSection(state)`：输出 `## GA 通用改进分析`：`- 状态：completed / failed_recorded`、`- 尝试次数`、`- 提交时间`、`- 失败类型/错误详情`（失败时）、`- 无改进项判断依据`（empty）、`- 素材摘要 sha256/版本`、`- 改进项：...`、`- fallback 待入索引：是/否（pending）`、`- 残余风险：failed_recorded 时分析未完成，通用改进项可能遗漏；由主控代录（如适用）`；与完成态明确区分；
   - `validateGaAnalysisRecord(state)`：`completed` 必须有 `materialDigest` 且非 pending；`failed_recorded` 必须有 `failure.error` 与尝试；空 `itemIds` 且 completed 必须有 `noFindingsBasis.rationale`；否则 `ERR-GA-004`。
2. `src/service/ga.ts`：
   - `improvementAction(action="fail")`：新增入参 `failureKind`、`errorDetail`、`attemptedAt?`、`confirmationId?`、`errorSummary?`（**不再**只凭主控自述）；调用 `validateFailRecord`；`state.gaAnalysis.attempts` 由 `recordGaAnalysisAttempt` 维护；`failure` 记录 `source/recordedBy`；`failed_recorded` 仍写 fallback 改进项（若索引写入失败则 `fallbackPending`/`fallbackItemIds` 记录，不因异常静默丢 `failed_recorded`，但要保留错误事件）；`markGaAnalysis` 扩展为携带 `rationale/materialDigest/failure/fallbackPending`。
   - `improvementAction(action="submit")`（analyst）：`items` 空 → 调 `validateEmptySubmission`，需要 `input.rationale` 与投递 `digest` 绑定（新增 `rationale` 入参）；`items` 非空：校验失败/索引写入 fallback 时记录 attempt（`failed`/`submitted` + error/materialDigest）与 `fallbackPending`；提交成功/空提交都记录 `noFindingsBasis`/`materialDigest`；每次 submit 尝试前先 `assertReviewInput` + digest 复核（§4.5）；提交失败抛错前要把失败 attempt 持久化（用独立 `withState` 分支或把记录写在抛错前并保存——实现上在锁内先 `recordGaAnalysisAttempt` 并让 `withState` 返回一个标记，再在锁外抛错；或拆成 `recordAttempt` 后 `throw`，确保事件/attempt 落盘）。
   - `deliverGa`：`ga.md` 插入 `gaAnalysis` 章节（`renderGaAnalysisSection`）；`## 通用改进项` 行在 `failed_recorded` 且无条目时写“分析未完成（failed_recorded），见「GA 通用改进分析」”，不再只写“本次未提交通用改进项”；`fallbackPending` 时写“以下改进项写入 pending，尚未入正式索引”；若 `validateGaAnalysisRecord` 失败 → `ERR-GA-003` 拒绝 GA；`ga_analysis` 门禁（`gates.ts:511`）增加 `gaAnalysisGateBlockers`（`ERR-GA-004`）；返回文案同步。
   - `req_improvement` schema/描述（`index.js:652`）增加 `rationale`、`failureKind`、`errorDetail`、`attemptedAt`、`confirmationId`；analyst 指令（`common.ts:481-488`）补“无改进项必须写判断依据与素材摘要”；`roles.js` analyst persona 同步。
3. 展示：`common.ts` `statusText` 的 GA 分析状态；`review-input.ts` 现有改进项清单不变（J6 加版本）。
4. 测试（新建 `test/ga-analysis-fallback.test.mjs`）：lead 无尝试/无错误详情 `fail` 拒绝 `ERR-GA-001`；有 analyst 失败 attempt + 错误详情通过并写 `failed_recorded`；analyst 投递完整但未提交、lead 记录 `attemptedAt + errorDetail` 通过且标 `source:"lead-recorded"`；空列表无 rationale 拒绝 `ERR-GA-002`，有 rationale+digest 通过并写 `noFindingsBasis`；GA 文档区分 completed/failed_recorded/no-findings/fallback pending；ga_analysis 门禁在状态字段矛盾时阻断；素材摘要 hash 与投递一致/被篡改不一致拒绝；旧 state 无新字段兼容（legacy 无 rationale 仅 warning/按旧行为）。

### 4.5 J6（TODO 69）评审/GA 分析提交时 digest 复核与材料版本

**改动**

1. `src/types.ts` `ReviewInputDelivery` 增加 `materialVersion?: string`（= `digest` 前 12 位或 `packetVersion:questionsRevision:digest` 组合）与 `packetVersion?: number`、`questionsRevision?: number`；`ReviewSubmission` 增加 `materialVersion?: string`、`packetVersion?: number`。
2. `src/service/review-input.ts`：
   - `buildReviewMaterial` 输出头增加“材料版本/澄清包/问题 revision”（§3.3）；`reviewHash`（`currentReviewHash`）计算纳入 packet/questionsRevision（§4.9）。
   - `recordDelivery`：保存 `materialVersion`/`packetVersion`/`questionsRevision`；`pageChars` 固定（与 TODO 42 协调，使用其 `validatePart`/页宽记录；本设计仅要求 `materialVersion` 随记录）。
   - 新增 `assertMaterialCurrent(state, stage, reviewer, material: {text; reviewHash; packetVersion}, delivery)`：比较 `sha256(material.text) === delivery.digest`；不同 → `ERR-REV-060`（提示材料在取页后已变化，需重新调用 `req_review_input` 从 part 0 取）；同时校验 `delivery.packetVersion === currentPacket?.packetVersion`（若有），不一致归入 `ERR-REV-060` 或 `ERR-REV-062`（GA 分析必须启用 digest：`assertMaterialCurrent` 对 `stage==="ga_analysis"` 无条件执行，且要求 `delivery.packetVersion` 允许为空但 `materialVersion` 必填/`digest` 必须匹配）。
   - `assertReviewInput` 保留现有 `artifactHash` 检查（普通评审），并新增可选参数 `{ materialDigest?: string; materialVersion?: string; requireDigest?: boolean }`；`stage==="ga_analysis"` 时 `requireDigest` 强制 `true`。普通评审仍保留 `artifactHash`（`record.artifactHash !== currentHash` 拒绝，`:671`），GA 分析不再跳过材料当前性（替换原空 hash 检查）。
   - `reviewInput` 页头显示 `材料版本=… / 澄清包 vN / 问题 revision R`；`recordDelivery` 事件记录 `digest/materialVersion/packetVersion`。
3. `src/service/review.ts` `reviewSubmit`：锁内重建材料 `const material = buildReviewMaterial(current, input.stage, reviewer)`；`delivery = assertReviewInput(current, input.stage, reviewer, currentHash, { materialDigest: sha256(material.text), materialVersion: material.packetVersion..., requireDigest: false })`；创建 submission 保存 `inputDigest`、`materialVersion`、`packetVersion`；失败按 `ERR-REV-060` 拒绝不写状态。
4. `src/service/ga.ts` `improvementAction(submit)`：锁内重建 `buildReviewMaterial(current, ANALYSIS_STAGE, analyst)` 并 `assertReviewInput(..., { materialDigest: sha256(material.text), requireDigest: true })`；`existingImprovementsSection` 变化（已有改进项 merge/新增）或摘要变化后旧投递失效（`ERR-REV-060`/`ERR-GA-002` 文案明确提示重新取材料）；`mergeInto` 的过时判断因此被拦截。
5. `src/service/common.ts` 评审 brief/`roles.js` 评审 persona：提示“材料取完后如发生问答/接受豁免/观察/已有改进项变化，提交会被拒绝，需重新取材料”。

**测试**（新建 `test/review-material-digest.test.mjs`）：普通评审取完材料后修改 `clarification.md`/代码 → `reviewSubmit` 拒绝（`ERR-REV-060`）；只修改 `qa.md`/新增 acceptedItems/新增观察 → 同样拒绝（材料变而 artifactHash 可能未变）；重新取材料后可提交；GA 分析取完材料后已有改进项清单变化（新增/合并）→ 提交拒绝（`ERR-REV-060`/`ERR-GA-002`），重取后通过；分页记录含 `materialVersion`/`packetVersion`；旧记录缺版本（legacy）在普通评审中按旧 `artifactHash` 行为兼容，GA 分析无 digest 记录拒绝（`ERR-REV-062`）；`part` 非法/变更页宽沿用 TODO 42 规则。

### 4.6 J7 + J9（TODO 70）交付件提交原子性与损坏 state 安全

#### 4.6.1 J7 锁内复查与写入补偿

- `src/service/clarify.ts` `artifactAction` 重构：
  - `dryRun`：锁外 `loadState` + 校验即可（不写盘），返回。
  - 非 dryRun：把 `author`/`assertRole`/`assertStageAuthor`/`allowedArtifacts`/`validateArtifact`/冻结澄清哈希/阶段复查**全部移入 `withState` 回调**；入口处记录 `entryStage`（仅用于报错），锁内 `current = state`：若 `current.stage !== entryStage` 且 `input.kind` 不在新阶段的 `allowedArtifacts` → 抛 `ERR-ART-021`（若仍允许，则按当前阶段/作者重新校验后提交，返回值注明阶段变化）；重新运行 `validateArtifact(input.kind, input.content, current)`（用最新上游/冻结哈希）；`clarification` 冻结哈希检查保留；`test-plan`/`design-*` 增加 `assertPacketCurrent`（v2）与 `inputPacketVersion` 记录；`version = nextArtifactVersion(current, input.kind)`；`writeArtifact` 与 `writeAgentsGuide` 的写入顺序与补偿：
    1. 先读旧 artifact 文件内容（若有）与旧 `AGENTS.md` 内容（若有）；
    2. 写 artifact 文件（`atomicWrite`）；
    3. 若 `kind==="agents-guide"`：`mergeAgentsGuide` 计算最终 body（含用户区保留/覆盖确认，§4.8）；
    4. 更新 `artifactHistory`/`artifacts`（内存）；
    5. 注册记录后返回；若步骤 2–4 抛错，catch 中恢复旧 artifact 文件与旧 AGENTS.md（best-effort，失败仅告警），再重新抛出，保证 `withState` 不保存 state、文件尽量回滚；
    6. `withState` 的 `saveState` 若在回调返回后失败（磁盘/锁错误），文件可能已更新而 state 未保存：由 `flow-gates.ts` 的 `artifactConsistencyBlockers(state)` 在下一次门禁/状态检查时比对 `sha256(readArtifact(state, kind))` 与 `state.artifacts[kind].sha256`（以及 `artifactHistory` 末项），不一致抛 `ERR-ART-020` 并提示重新提交（`req_status`/`req_artifact` 均可恢复）；`req_artifact` 对不一致不禁止重提。
- `reviewSubmit`（`review.ts:295`）：把 `assertStage`、必需评审人角色、`currentReviewHash` 重算、`normalizeChecklist`（含材料重建）后的提交全部放入锁内；入口先做一次轻量校验以便早报错；锁内若 `current.stage !== input.stage` 或评审人角色不再匹配或 `currentHash` 变化 → 抛 `ERR-REV-061`；不写部分 submission。
- `findingAction`/`disposeObservation`：已在锁内（`review.ts:431`），无需改动（核对阶段不适用）。
- 与 TODO 31/23（锁）协同：本项不新增锁，继续使用 `withState` 的状态锁；只把“读—校验—写”收进同一临界区。长命令移出锁由 TODO 32/B2 处理，不在本项。

**测试**（新建 `test/artifact-commit-atomicity.test.mjs`）：模拟等待锁期间发生 stage 变化（`req_advance`/CR）→ 旧阶段 kind 被拒 `ERR-ART-021`（允许的 rework kind 在新阶段按新作者/新校验通过）；交付件内容依赖的上游在等待期间变化 → 锁内重新校验拒绝；`agents-guide` 写入后模拟 artifact 写失败/注册失败 → AGENTS.md 回滚；模拟 state 保存失败（mock `atomicWriteJson`/`saveState` 抛错）→ 下次 `canAdvance` 报 `ERR-ART-020`，重新提交后恢复；reviewSubmit 在等待锁期间 stage 变化/材料变化 → `ERR-REV-061`；并发两个提交（不同 kind）只有一个成功按顺序生效；`dryRun` 不写盘。

#### 4.6.2 J9 损坏 state 与需求 ID 分配

- `src/requirement-ids.ts`（新）：
  - `parseRequirementDirName(name): { stamp: string; seq: number } | undefined`（`REQ-YYYYMMDD-NNN`）；
  - `allocateRequirementId(controlDir)`：在 `withLock("${controlDir}:create")` 内：读取 `.requirements` 下所有匹配目录名（**不解析 state**）+ 持久序列文件 `.requirements/.sequence.json`（`{ "REQ-YYYYMMDD": N }`）；`next = max(seqFromDirs, seqFromFile) + 1`；写回序列文件（`atomicWriteJson`；写失败不阻断，下次按目录最大值仍安全）；返回 `${prefix}${pad3(next)}`。
  - `requirementDirExists(controlDir, id)`：目录存在性检查。
- `src/store.ts`：
  - `scanStates(controlDir): { states: RequirementState[]; corrupted: Array<{ id: string; dir: string; error: string; code: "ERR-STORE-010" }> }`：对每个匹配需求目录尝试 `loadState`，失败记入 `corrupted`（包含缺 `state.json`、坏 JSON、schema 版本不兼容、权限错误），**不吞掉**；非 REQ 目录忽略或记入 `otherDirs`（不参与 ID）。
  - `listStates(controlDir)` 保留为返回 `scanStates().states`（兼容旧调用）；新增 `findActiveRequirement` 内部使用 `scanStates`；`nextRequirementId(controlDir)` 改为目录/序列分配（不再依赖 `listStates`/state 解析），兼容旧调用方；`createRequirementState` 在创建目录前检查 `existsSync(dir)`（已有任何内容/state）→ 抛 `ERR-STORE-011`（不覆盖）；写 state 使用新建文件/原子写，保持不覆盖语义。
  - `create.ts` `createRequirement`：调用 `allocateRequirementId`（锁内，`withLock("${controlDir}:create")` 保持）；创建成功后若 `corrupted.length>0`，在返回文案与 `requirement.configured` 事件 detail 中列出损坏目录（不阻断创建，因已使用不冲突的新 ID）。
  - `listRequirements`/`getStatus`（`create.ts:180-218`）：显示损坏目录列表（如 `⚠ 无法读取：REQ-xxx（ERR-STORE-010: …）`）；`getStatus(id)` 显式 id 走 `loadState` 抛错文案保留；`getStatus()` 无参数且有损坏目录时追加警告节。
  - `findActiveRequirement`/`resolveRequirementId`：损坏目录存在且无唯一活动需求时，错误信息补充“存在无法读取的需求目录：… 请先修复/恢复，不要重新创建同名需求”。
  - `index.js`：`banner`（`makeBannerSource`）当 `scanStates` 有损坏目录时追加警告行（不缓存/缓存 key 含 fingerprint）；`continueRequirement`（自动续跑）：探测使用 `scanStates`；存在损坏目录且没有可继续的活动需求时直接跳过并记录 warning（不得把损坏需求当不存在去重新分配/覆盖；也不得因其他损坏目录阻塞另一个明确活动的需求）。`req_doctor` 列出损坏目录与 `ERR-STORE-010`。
  - 迁移：旧 `.requirements` 无 `.sequence.json` 时从目录名推导；目录名不符合 REQ 格式但含 state.json 的历史目录不参与 ID（避免误覆盖）；`state.json` 损坏目录保持原地，不被新需求覆盖（ID 从目录名取最大值+1）。

**测试**（新建 `test/state-scan-ids.test.mjs`）：损坏 `REQ-20261218-003/state.json` 后 `req_create` 分配 `REQ-20261218-004` 且不覆盖原目录；`req_list`/`req_status`/`req_doctor` 显式报 `ERR-STORE-010`；`findActiveRequirement` 不把损坏目录当不存在导致误选/覆盖；同一天多需求/跨天序列分配单调；`createRequirementState` 对已存在目录抛 `ERR-STORE-011`；损坏目录存在时自动续跑不继续也不新建；正常需求不受另一损坏目录影响（按显式 id 可操作）；旧无序列文件目录兼容。

### 4.7 J10 + K9（TODO 71）热修流程语义与最小入口

**产品语义决定（二选一，取前者）**：热修**不做“事后补设计”**。`testing` 之后直接 `ga_analysis`（与普通需求一致），不再进入 `design_p1 → design_p1_review → design_p2 → design_p2_review`。理由：保留该路径会让“设计先于实现/评审先于代码”的保证对热修失效，且 `hotfix-note` 已承载最小问题/影响/回滚边界；不新增“事后补设计”的命名阶段，避免状态机与测试语义复杂化。若未来需要事后设计审计，应作为独立可选流程（另行设计），不在热修状态机里硬编码。

**改动**

1. `src/gates.ts` `nextStage`：删除 `testing` 的 `state.type === "hotfix" ? "design_p1"` 分支，`testing → ga_analysis`（普通与热修一致）；`design_p2_review → ga_analysis` 的 hotfix 分支也移除（热修不再进入）。`src/constants.ts` 删除/弃用 `STAGE_META.testing.nextHotfix`（或标注 deprecated 并让 `nextStage` 不再读取）；`src/store.ts` 热修创建仍从 `development` 开始（绕过澄清，K9 允许绕过澄清但仍需最小入口包）。
2. 最小入口包：`hotfix-note` 模板（`constants.ts:1179-1195`）重写为 7 节（保持标题兼容）：
   - `## 1. 问题描述`（具体问题/现象）
   - `## 2. 根因假设`（至少一条可验证假设）
   - `## 3. 影响范围`（受影响功能/用户/风险）
   - `## 4. 复现用例与验证`（复现 TC-ID 或复现步骤与预期；后续 targeted/全局验证引用）
   - `## 5. 热修授权`（`确认人`/`确认时间`/`确认问题 Q-NNN` 或 `confirmationId`（插件签发的一次性确认 ID）/ESC-xxx；`acceptedItems` 精确含 `hotfix:<id>`；标注来源 `Host 中介 UI 回答（插件发起，身份未验证）`/`主控代录`；无 UI 能力时 fail-closed）
   - `## 6. 回滚策略`（回滚条件/步骤/数据影响）
   - `## 7. 验证策略`（最小的 targeted/回归/构建验证与证据要求；不要求完整 14 角度/NFR 表）
   `validateHotfixNote(markdown, options?: { state?; v2? })`：检查 7 节存在且正文非占位（≥一定长度/关键字段），v2 下缺任一节/占位/授权字段缺 → error `ERR-HOT-001`；legacy 旧模板 5 节仍可解析（若 `hotfix-note` 已存在且 legacy 仅 warning）。`validateArtifact(hotfix-note)` 传 state。
3. 授权与门禁 `src/hotfix.ts` `hotfixEntryBlockers(state)`：
   - 要求 `hotfix-note` 已在 `state.artifacts` 激活且通过校验（未提交/校验失败 → `ERR-HOT-001`）；
   - 授权：热修任务中需有 `ConfirmationRecord(kind:"hotfix-authorization", target:{type:"hotfix", ref: state.id}, source:"plugin-ask")`（插件发起 UI 确认，`trustLevel:"host-ui-answered"`）**或** resolved ESC 的 `acceptedItems` 精确含 `hotfix:<id>`（该 ESC 裁决按 J2 走 `plugin-ask`；`escalationAcceptsText` 精确匹配沿用 TODO 35 统一接受器）；缺失 → `ERR-HOT-001`；`userQuestions` 不可用/无 answerer/非 live root → fail-closed（`ERR-CONF-003`/`ERR-CONF-007`），不降为 lead-attested；
   - `dev.ts` `startDevelopment`：在运行基线命令前调用 `hotfixEntryBlockers(state)`（热修时），失败直接抛错且**不执行基线**、不设置 `developmentStartedAt`；`assertStage` 等保持。
   - `hotfix-note` 提交：`allowedArtifacts("development")` 保持含 `hotfix-note`；要求 `req_dev_start` 前已提交（开发阶段作者 `req-developer` 提交；`req_artifact` 允许在 `development` 提交 `hotfix-note`、`dev-report`、`agents-guide`）；`hotfix-note` 提交后 `dev-report` 仍必需。
4. `gates.ts` development：热修不要求 clarification/design 交付件（现状已如此）；`code_review` 之后流程同普通，`testing → ga_analysis → ga`；`ga` 交付前 `canAdvance` 已覆盖 `ga_analysis`。
5. `index.js`/`common.ts`/`roles.js`/`README`/`SPEC`：`req_create` 描述、热修 brief（`development` 简报说明先提交 hotfix-note 与授权再 `req_dev_start`；`common.ts` developer 指令补热修入口要求）、`hotfix` 不再提示“后续补两阶段设计”；`docs/SPEC.md` 热修流程与状态机更新；检查项（`CHECKLISTS` 可新增或复用 `TS-19`/`TS-16` 说明，不强制新增编号；简报/角色文案同步最小入口要求）。
6. `req_question`/澄清对热修不开放（stage=development），技术栈/角度等不强制（K9 轻量入口替代完整澄清）；`req_change` 在热修中仍可用（CR 走 simple? 热修模式不是 simple；`changeAction` 使用 `state.mode==="simple"` 判断，热修默认 standard → CR 后进入 clarifying，这与热修“绕过澄清”冲突：规定热修发起 CR 时仍回到 clarifying（补齐澄清后再回开发），或由产品确认；本设计取：热修 CR 按普通 standard 处理，回 clarifying，由主控/澄清角色补最小澄清，不保留热修快捷绕过；文档注明）。

**测试**（新建 `test/hotfix-flow.test.mjs`）：完整热修状态图 `development→code_review→test_design→test_code_review→testing→ga_analysis→ga`（不再出现 design_p1/p2）；`testing` 时 `canAdvance` 目标为 `ga_analysis`（`ERR-HOT-002` 旧路径不复存在）；未提交 `hotfix-note`/缺授权/缺回滚/缺复现 TC 时 `req_dev_start` 被拒且不执行基线（`developmentStartedAt` 未设置）；有插件 UI 确认记录（`confirmationId` 校验通过）或 resolved ESC `hotfix:<id>` 且 hotfix-note 完整时 `req_dev_start` 成功；`userQuestions` 不可用/无 answerer/非 live root 时 fail-closed（`ERR-CONF-003`/`ERR-CONF-007`）；legacy 旧热修 state 仍可推进（无新字段按旧 5 节/无授权兼容，仅 warning 或明确迁移提示）；CR 在热修中的阶段语义按上述规则；模板/brief/persona/SPEC 断言。

### 4.8 J11（TODO 72）各角色执行细节

#### 4.8.1 lead preset 权限与自动续跑预算

- `roles.js`：`roleForPreset(preset, options?: { leadPresets?: string[] })`：已知 roster → 对应角色；`preset` 在 `leadPresets` → `req-lead`；否则返回 `null`（**不再**把未知 preset 映射为 lead）。`index.js`：
  - `CONFIG_DEFAULTS` 增加 `leadPresets: []`（默认为空；`requirement-lead` 已在 roster，无需加入）；operator 可在插件配置里显式列出自定义主会话 preset；
  - `callContext`：`role === null` 时抛出 `ERR-ROLE-001`（“当前 preset 不属于需求流程角色，也未列入 leadPresets；拒绝访问需求工具”）；`service.agent` 传空/拒绝，所有需求工具在此入口 fail-closed；
  - `presetIsOurs(preset)`：`isRequirementPreset(preset) || leadPresets.includes(preset)`；`mount`/`mountIfOurs`/`agent.created`/`agent-preset/selected` 均使用 `roleForPreset(preset, {leadPresets})`，未知返回 null 不挂载（即使 `mountAllSessions=true` 也只允许 roster 或显式 `leadPresets`）；`mountAllSessions` 保留兼容但不再扩大角色权限（若为 true 且没有 `leadPresets`，文档/日志提示“仅对已识别角色生效；自定义主会话请配置 leadPresets”）；
  - `doctorText` 显示当前 preset 与角色（未识别时提示配置 `leadPresets`）；`index.js` 顶部注释/README 同步。
- 自动续跑预算（`AutoDriveState` 扩展 `stageContinuations?: number; stage?: Stage | ""`；`CONFIG_DEFAULTS` 增加 `maxStageAutoContinuations?: number`（默认 6）、`maxNoProgressContinuations?: number`（默认 2，现有 noProgress 行为沿用））：
  - `continueRequirement`（`index.js:1120-1196`）：锁内（与 TODO 31 共用状态锁）读取 state：若 `stage` 变化重置 `stageContinuations=0`；`continuations++`、`stageContinuations++`；`noProgressCount` 逻辑保持；
  - 暂停条件：`continuations >= maxAutoContinuations`（总硬上限，默认 20）→ 暂停并提示；`stageContinuations >= maxStageAutoContinuations` → 暂停并提示“本阶段自动续跑达到预算”；`noProgressCount >= maxNoProgressContinuations` → 暂停（现有文案）；任一命中写 `autoDrive.paused=true` 与事件 `autodrive.pause` reason；
  - `req_drive(resume)`：重置 `paused=false`、`noProgressCount=0`、`stageContinuations=0`；`continuations` 仅在显式 `resetTotal=true`（或 `/req-resume` 运维命令）时清零，避免 AI 用 resume 绕过总上限；`req_drive` schema/描述与 `doctorText` 同步。
  - 测试（`test/role-autodrive.test.mjs`）：未知 preset 调用任意 `req_*` 被拒 `ERR-ROLE-001`；`mountAllSessions=true` + 未知 preset 不挂载；`leadPresets` 显式列出后可挂载为 lead；roster 角色不变；同阶段达到 stage 预算暂停、阶段切换重置、总上限仍触发、`resume` 默认不清总计数、`resetTotal` 清零；`noProgress` 行为不变。

#### 4.8.2 developer：`AGENTS.md` 用户区与覆盖确认

- `constants.ts` 增加 `AGENTS_USER_START = "<!-- user-notes:start -->"`、`AGENTS_USER_END = "<!-- user-notes:end -->"`；`agents-guide` 模板在文末（marker 之前）提供用户区占位说明（可空）。
- `clarify.ts` `writeAgentsGuide` 改为 `mergeAgentsGuide(current, content, input)`：
  - 若已有文件不是插件生成（无 `AGENTS_MARKER`）且非空 → 仍拒绝（现有文案）；
  - 若已有文件含 marker：提取所有 `AGENTS_USER_START..AGENTS_USER_END` 区块（保留原文）；若 incoming 自身含用户区，以 incoming 为准，否则把 existing 用户区追加到 incoming（marker 之前）；插件管理区（去掉 marker 行与用户区后的行规范化）与**上一次注册的 agents-guide 内容**比较：若人工在此区做了修改（与上次注册内容不同）且新提交未包含这些修改 → 默认拒绝 `ERR-ART-022`，返回 unified diff（截断）与两种解决方式：把人工内容移入用户区、或 `req_artifact(kind="agents-guide", overwrite:"replace", ...)`（显式确认覆盖，记录 `overwriteReason` 与事件）；`overwrite:"replace"` 时整体以 incoming 为准（保留 incoming 用户区）；
  - `req_artifact` 输入增加 `overwrite?: "merge" | "replace"`（默认 `"merge"`；`confirmOverwrite?: boolean` 作为别名或改用 `overwrite:"replace"`；schema 同步）；非 `agents-guide` 忽略；
  - `gates.ts` `normalizeGuide`/`agentsGuideBlocker`：比较时剥离用户区（`stripAgentsUserRegion`）与 marker，使用户区人工内容不导致门禁不一致；`validateAgentsGuide` 不变（仍需 §7 构建与工具链约定）。
- 测试（`test/agents-guide-merge.test.mjs`）：第二次提交 agents-guide 时保留用户区；人工改插件区未确认 → 拒绝 `ERR-ART-022` 并返回 diff；`overwrite:"replace"` 覆盖成功并记录事件；无 marker 的非插件文件仍拒绝（旧行为）；门禁在含用户区时通过、插件区不一致时阻断；`dryRun` 不改文件。

#### 4.8.3 tester：缺陷自审风险与第二判断

- `types.ts` `Defect` 增加 `disputed?: { by: Role; at: string; note: string }`、`secondJudgment?: { kind: "human-acceptance" | "quality-review"; escalationId?: string; confirmationId?: string; by: string; at: string; note: string }`。
- `dev.ts` `defectAction`：新增 `action: "dispute"`（仅 `req-developer`/`req-lead`，缺陷须处于 `fixed`/`open` 且非 `verified`/`rejected`；写 `disputed` 与备注、事件 `defect.dispute`）；`verify`/`reject`（仅 tester）：若 `defect.severity === "blocker"` 或 `defect.disputed`：
  - 必须存在 resolved ESC 且 `acceptedItems` 精确包含 `defect:<id>`（或 `defect:<id>:verify` / `defect:<id>:reject`；复用统一接受器 TODO 35）；该 ESC 的裁决由主控（live root Agent）经插件 `ask` 取得 UI 回答并写入插件签发的 `confirmationId`（高风险动作，无 UI 能力 → fail-closed `ERR-CONF-003`/`ERR-CONF-007`；tester 通常为子代理/隔离会话，不自行发起 ask）；找到后写 `defect.secondJudgment`（含 `escalationId`/`confirmationId`（插件签发、未用/未过期/摘要匹配校验通过）/`note`/`at`）；缺失 → 抛 `ERR-DEF-020`；已有但格式非法/绑定错误 → `ERR-DEF-021`；
  - 非 blocker 且无争议：tester 自提自验仍允许（保持“开发外独立验证”口径，不强制第二判断）。
- `index.js` `req_defect` schema 增加 `action:"dispute"`、`note`；`common.ts` tester 指令与 `roles.js` tester persona 同步“blocker/争议需提出人或质量评审第二判断，由主控用 req_escalate resolve acceptedItems 含 defect:<id> 记录（插件发起 UI 问答，confirmationId 由插件签发；tester 不自行发起 ask）”；`gates.ts` testing 缺陷关闭检查保持（verified/rejected）。
- 测试（扩展 `test/defect-regression-layering.test.mjs` 或新建 `test/defect-second-judgment.test.mjs`）：blocker 缺陷无第二判断 `verify`/`reject` 拒绝 `ERR-DEF-020`；有 resolved ESC 精确接受 `defect:<id>` 通过；不相关 acceptedItems 不通过；developer `dispute` 后非 blocker 也需第二判断；普通非 blocker 无争议 tester 可自验；非法争议/绑定错误 `ERR-DEF-021`。

#### 4.8.4 其余角色

- `req-clarifier`：并入 K10/K6（§4.13）：取消“必须凑问题数”的机械要求，保留覆盖表；质量度量（未决语义数/答案未接入数/冻结后变更数/后续结构 finding 数）进入 `status`/brief，零问题且后续结构 finding 集中时提示质量复查（不新增硬门禁）；persona 中“必须问有分歧的问题”与“必须填写覆盖表”分开表述。
- `req-designer-p1/p2`：现状/复用/模块/接口引用真实文件/符号的校验归 L6（另一设计文档），本设计不在 designer 侧重复；本设计只要求设计交付件 `inputPacketVersion` 绑定（§3.3）与简报显示 packet 版本。
- `req-quality-reviewer`/`reviewer-p1`/`reviewer-p2`：并入 J1（§4.1）检查项元数据/证据引用/反证说明。
- `req-code-reviewer`：并入 TODO 33（E2 配置/脚本/锁文件范围）、J1（清单）、J6（材料 digest/版本）；本设计不重复。
- `req-improvement-analyst`：并入 J5/J6（§4.4/§4.5）；本设计新增“无改进项 rationale + 素材摘要 hash”为空提交必填。
- 测试清单/简报/范围文字：J1 未新增编号（复用现有 CL/P1/P2/SM/CR/TR/TS 文案）；J11 文案同步（lead/developer/tester/clarifier/analyst）；如 OPT-03 已落地，改 `spec/` 并重新生成，不手改生成物。

### 4.9 K1（TODO 73）问题集 revision 与范围/评审失效

**改动**

1. `state.questionsRevision: number`；`scope` 增加 `questionsRevision?: number`、`pendingQuestionChanges?: string[]`、`staleReason?: string`（冻结失效原因）。
2. `src/service/clarify.ts`：
   - `questionAction(add/answer/dispose)` 在锁内（`withState`）：
     - 添加阻塞问题（尤其冻结后）：新增后若 `state.scope.frozen` → 调 `invalidateScopeForQuestions(state, { reason: "question-added", questionIds })`：置 `scope.frozen=false`，把该问题 ID 加 `scope.pendingQuestionChanges`；写事件 `scope.invalidated`；
     - 回答（或再次回答）阻塞问题：若 `state.scope.frozen` → 同上（`reason: "question-answered"`）；若 `blocking` 且问题未处置，`blockedOn` 由派生逻辑（TODO 31）处理；
     - `dispose(no-impact)`：记录处置与确认；对该问题从 `pendingQuestionChanges` 移除；若所有已答但未 incorporated 的问题均为 no-impact 且作者未更新澄清件，仍要求重新冻结（或 `req_scope_confirm` 支持“不修改澄清件重新冻结”但记录 disposition 依据）：`confirmScope` 校验：`pendingQuestionChanges` 中每个问题必须有合法 disposition：`incorporated`（其 `dispositionRefs` 都在当前澄清件中存在且澄清件 hash 相对上次冻结已变化/或内容已包含）或 `no-impact`（带理由+确认）；未处置 → 抛 `ERR-CLAR-050/051`；`superseded` 需替代问题已 answer 且有处置。`confirmScope` 重新冻结时更新 `scope.clarificationHash`/`questionsRevision`/`confirmationId`/packet，清空 `pendingQuestionChanges`、`staleReason`，`scope.frozen=true`；
   - `confirmScope` 前跑 `validateArtifact("clarification")`（已有）+ 新增 `assertQuestionsDisposed(state)`（v2；legacy 仅 warning）。
3. 评审哈希与门禁：
   - `gates.ts` `currentReviewHash`：对 `clarification_review`/`simple_review`：`${artifact}:${packetSemanticHash-or-questionsRevision}:${feasibilityHash}:${questionsRevision}`（v2；用 packet 当前 `semanticHash`，或尚无 packet 时用 `questionsRevision`+feasibility hash）；设计/开发/测试评审在 v2 也包含 `packetSemanticHash` + 受影响域 hash（§3.3/§4.10），**不含表述层的完整 `packetHash`**；因此问题 revision 的语义变化 → `semanticHash`/域 hash 变化 → 受影响评审自动失效（`reviewGate` 的 `review.artifactHash !== currentHash`），而纯措辞/格式变更不使下游失效；wording-format 仍可能使 clarification/simple 源交付件 hash 变化，其源评审按 artifact hash 规则重评；
   - `canAdvance`：
     - `clarification_review`/`simple_review` 及之后 stage（standard `design_p1` 起、simple `development` 起）：v2 要求 `scope.frozen===true`（simple 模式由 `simple_review` 批准冻结；standard 由 `req_scope_confirm`）且 `scope.questionsRevision === state.questionsRevision`（不一致 → `ERR-CLAR-050` 提示重新冻结或处置）、`pendingQuestionChanges` 为空；`blockedOn` 派生（TODO 31）仍阻塞未答问题/未决裁决；
     - `clarifying`：已有未回答阻塞问题/未冻结检查保持；
   - 不能以回答时间推断：不使用 `answeredAt > scope.confirmedAt` 判断；只以 `questionsRevision`/`pendingQuestionChanges`/disposition 为依据（回答在冻结前也可 revision 变化，但 scope 记录当时的 revision；任何之后的 add/answer 都令未处置集合非空）。
4. `common.ts` `statusText`/brief 显示 `questionsRevision`、`pendingQuestionChanges` 与“需重新冻结”提示；`scope-baseline.json` 记录 revision 与 pending 处置摘要。
5. 测试（新建 `test/question-revision-invalidation.test.mjs`）：冻结→新增影响验收的阻塞问题→回答→旧 scope/评审失效（`canAdvance` 阻断 `ERR-CLAR-050`，原评审 `artifactHash` 不再匹配）→更新澄清件+重新冻结后通过、旧评审需重提；回答不影响范围但未登记 no-impact → 仍阻断；登记 no-impact（含理由/确认）→可重新冻结放行；已冻结后在 clarification_review 回答旧问题（再次回答）同理失效；`state.questionsRevision` 变化使 packet hash/评审 hash 变化；回答时间被篡改/回填不影响判定（无时间推断）；simple 模式同语义（simple_review 批准后问题变更 → simple_review 批准失效）。

### 4.10 K2 + K11（TODO 74）问答编译进冻结澄清包 + ClarificationPacket 单一事实源

> **2026-12-18 修订（用户最新评审）**：K11 增加**语义变化分类（Semantic Change Classification）**。修订后的口径：**任何组成字段变化仍产生新 `packetVersion`/新 `packetHash` 并留审计**（不可变、保留旧版本归档与替代链不变）；但“旧批准/证据失效”改为按**结构化语义差异**分级——`wording-format`（纯措辞/排版/编号/说明修正，机器语义不变）不使设计/代码评审/测试计划/测试代码/验证证据失效、不需要下游返工；`semantic` 按语义域与单一失效矩阵只使受影响域/条目失效（§4.10.3/§4.10.4）。分类由插件基于结构化 packet 语义模型差异计算，**不接受作者自报 wording、不只比 hash、不读正文关键词**；无法判定时保守归 `semantic`（AI 不得降级；人工确认路径见 §4.10.3）。

#### 4.10.1 编译（K2）

- 模型/接口/版本/失效见 §3.3；本节补编译规则、流程与校验：
- **编译（K2）**：`buildClarificationPacket` 对 `state.questions`：
  - 每个 `blocking` 且 `status==="answered"` 的问题必须有 `disposition`（`incorporated`/`no-impact`/`superseded`）；`incorporated` 必须有 `dispositionRefs`（REQ/章节/条目 ID），且 `dispositionRefs` 必须在冻结澄清件/简易设计中可解析到（`ERR-CLAR-064` 否则）；`no-impact` 必须有 `dispositionNote` 并带确认（v2；`ERR-CLAR-051`）；`superseded` 必须指向已存在的替代问题；未回答 blocking 问题仍由 `blockedOn`/frozen 检查阻断；
  - `unresolved` 数组不能非空（未处置问题/待定约束/未接受条件）→ 编译失败 `ERR-CLAR-060/064`（v2）；legacy 仅 warning 并可在 packet 中标 `unresolved`（不阻断旧流程）；
  - 已答问题答案必须已经体现在澄清件/简易设计的对应位置（`dispositionRefs` 存在且该位置非占位），否则视为“答案只留在 qa.md”拒绝冻结/进入设计（K12 场景 2）；`qa.md` 不进入下游作者的必需输入（brief 仍列“审计输入（非冻结事实）”可选），所有下游只读 packet；若某个下游角色确实需要原文 Q&A，评审材料继续展示 `qa.md` 作为审计证据（`buildReviewMaterial` 已有），但设计/测试校验以 packet/payload 为准。
#### 4.10.2 版本与冻结入口

- 标准模式：`req_scope_confirm` 成功（校验+处置检查后）调用 `recordClarificationPacket`；返回 packetVersion/packetHash/semanticHash/变更分类（若有上一版）与受影响清单；`state.scope.packetVersion`/`semanticHash` 写入；首次冻结 `changeClass` 为空（无前一版）。
- 简易模式：`simple_review` 批准（`reviewSubmit` 锁内，`feasibilityConfirmed===true`）调用 `recordClarificationPacket`（依赖 §3.3 简易模式字段解析；若编译/语义模型失败则批准失败 `ERR-CLAR-060/065` 并不写 submission）；`simple_design` 再提交/评审变更使 packet 旧版本 superseded（评审 pending 期间 packet 不活动），重新批准时按 §4.10.3 分类（wording-format 不使下游失效）。
- CR：CR open 只标当前 packet `supersededAt`（§3.4）、记录 `supersededPacketVersion` 与 `reportedImpact`；重新冻结/简易评审通过产生新版本时计算实际 `PacketChangeAssessment`（`previousPacketVersion` 指向旧版），按 §4.10.4 应用 `InvalidationPlan`；`CR.supersededPacketVersion`/`packetVersionAfter`/`reportedImpact`/`effectiveImpact`/`packetChange`/`affectedDomains`/`resumeStage` 记录链（append-only）。
- **所有组成字段变化都会产生新 `packetVersion`（审计与不可变归档）**；`semanticHash` 是否变化决定下游是否失效——wording-format 产生新版本但 `semanticHash` 不变；semantic 产生新版本且 `semanticHash` 变化（或域 hash 变化，按 §4.10.4）。
#### 4.10.3 K11 语义变化分类（Semantic Change Classification）

- 模块：`src/packet-change.ts`（新；≤260 行；只依赖 types/util + OPT-01 语义 helper + design-registry 结构化条目，不 import service/gates）：
  - `buildPacketSemanticModel(packet, deps): PacketSemanticModel`：canonical 机器字段模型（见 §3.3）；优先使用 OPT-01 payload 的机器模型（`semanticModel`/`artifactSemanticHash`）；OPT-01 未落地时用 `recordClarificationPacket` 已编译的规范化字段（`canonical-md`，不是关键词扫描、不是原文字符串）；`modelSource` 标 `structured-payload` / `canonical-md` / `legacy-unavailable`；`modelDigest`。
  - `diffPacketSemantics(prev, next)`：字段级/深层 diff（复用 OPT-01 `diffArtifactSemantics`/`semanticModel`，或对 canonical model 做稳定 JSON 比较），输出 `changedPaths`、受影响 REQ/条目 ID、语义域；首次冻结无 prev。
  - `classifyPacketChange(prev, next, opts): PacketChangeAssessment`（§3.3）。规则：
    * **`wording-format`**：机器语义模型规范化后完全一致（`fromSemanticHash === toSemanticHash` 且 `diffPacketSemantics` 为空），差异只存在于表述层（空白/换行/标点/全半角、标题/编号/章节顺序、表格列顺序、说明性文字、注释、非机器字段的措辞）→ `changeClass:"wording-format"`、`domains:[]`、`impactClass:"audit-only"`；
    * **`semantic`**：语义模型任一字段值变化（含 REQ 描述/验收标准/优先级、验收语义四项、范围/不做项、约束、NFR 16 类行/零适用/优先级/指标、技术栈、可行性/条件、问题/回答/处置、契约/UI 条目、designInput、unresolved、openChangeRequest）→ `changeClass:"semantic"`；`domains` 为受影响域集合（一个变更可多域）；`changedPaths`/`affectedReqIds`/`affectedItemIds` 给出可解析的最小集；
    * 语义变化但无法唯一归类 → `domains:["other"]`、`impactClass:"conservative-full"`、`ambiguous:true`；
    * 结构化语义模型缺失/解析失败/legacy 无模型 → **不能判 wording**：`changeClass:"semantic"`、`impactClass:"conservative-full"`、`modelSource:"legacy-unavailable"`、`ambiguous:true` 并告警（v2 直接 `ERR-CLAR-065`；旧文档走保守旧规则并显式告警，不得静默）；
    * **歧义/不确定一律升级为 semantic；AI/作者不得自行降级**；只有评审人/真人可通过结构化确认（`ConfirmationRecord`，真人确认须由主控经插件发起的 UI 问答 `plugin-ask` 取得、`confirmationId` 由插件签发；或 resolved ESC 的 `acceptedItems` 精确包含 `packet-change:wording:<assessmentId>`，该 ESC 裁决同样经 `plugin-ask`）把**具体项**确认为 wording-format，记录 `confirmedDowngrade{by, role, confirmationId?, trustLevel?, at, reason}`；确认后仍保留原始语义 diff 与人工确认记录供审计；未确认前按 semantic 执行失效。
- 语义域（`PacketChangeDomain`，§3.3）：`req-acceptance`、`acceptance-semantics`、`scope`、`constraints`、`nfr-applicability`、`tech-stack`、`feasibility`、`questions`、`contracts`、`design-input`、`other`。分类只依赖上述结构化 diff，**不读取** `req_change.impact` 自报、作者说明、评审意见自由文本或正文关键词；**不只比 hash**（`packetHash` 变化不等于 semantic，`semanticHash` 才是判定依据之一）。
- 与 CR 的自报 `impact`：
  - `req_change`/`req_artifact`/`clarification` 的输入 `impact: "wording"` 仅为“作者/主控预期”；实际分类由插件计算。若自报 wording 而结构化 diff 为 semantic → **自动升级**为 semantic（`effectiveImpact:"semantic"`；`reported` 记录；`ERR-CLAR-066`；触发 CR 重新评估/重新冻结/受影响域失效），不得按自报 wording 放行；若自报 scope 而实际为某语义域 → 仍按实际域失效（scope 的保守并集不被低估）；只有人工确认（上条）才能把某个具体项降为 wording-format，且不得改变“组成字段变化 → 新 packetVersion”的事实。
  - 若 CR 自报 wording、实际也为 wording-format → `effectiveImpact:"wording"`，不使下游失效（§4.10.4）。
- `changedPaths` 示例：`requirements[REQ-002].acceptance`、`acceptanceSemantics[REQ-002].boundary`、`scope.outOfScope[2]`、`nfr.rows[4].status`、`nfr.rows[4].basisRefs`、`techStack.optionId`、`feasibility.conditions[0].doneCriterion`、`questions[Q-003].disposition`、`contracts.IF-002`、`designInput.stateMachine`。`affectedReqIds` 从路径/REQ 映射推导；`affectedItemIds` 仅在可解析（M1/DesignGraph/TestPlan/TC 映射已存在）时给出，不猜。

#### 4.10.4 多级失效/返工映射（`invalidationMatrix`，单一来源 `src/change-impact.ts`）

`src/change-impact.ts`（新；≤220 行）导出 `INVALIDATION_MATRIX`、`evaluateChangeImpact(assessment, context)`、`applyChangeInvalidationPlan(plan)` 纯函数、`changeImpactRulesDigest`（service 负责应用）；被 K11/J4/M1/91/60/83/OPT-08 共用（§4.10.5）。

| 语义域（domains） | 受影响交付件（最小集） | 失效评审 | 测试计划/测试代码 | 证据（按 TODO 91 槽位） | 实现轮次 | 说明 |
|---|---|---|---|---|---|---|
| `wording-format`（audit-only） | 仅澄清/简易设计源交付件（文本修正）+ 文档导出/`docs/<id>/` 镜像 | 不使下游失效；源评审按 artifact hash 重评 | 计划/测试代码不变 | **不失效、不重跑**；不触发验证槽 | 不变 | 仅 `textualChecks`（文本副本/章节校验等）按需重验 |
| `req-acceptance`（REQ 描述/验收标准/优先级） | clarification/simple-design（源）；依赖验收的设计/测试交付件按 changedPaths（REQ→FP/TC 可解析时） | clarification_review/simple_review；受影响的设计/测试评审（仅引用该 REQ 的） | `test-plan`/`test-report` 中受影响 REQ 的 TC/行重审或重生成；受影响测试代码按 TC 映射重做 | 受影响 TC 的 functional/test/targeted/nfr 证据失效并重跑；无代码/行为变化时 build/unit 不失效 | 行为/断言改变 → new-round；纯验收措辞不变行为 → keep（须登记复用依据与覆盖条目，M1） | 验收口径改变但设计不变时最小化 |
| `acceptance-semantics`（入口/边界/反证/阈值归属） | 受影响 REQ 的测试计划/测试报告；设计件若引用验收语义 | 受影响测试评审 + 源评审 | 受影响 TC 的 oracle 重写/重生成 | 受影响 TC 证据失效重跑（functional/test/targeted/nfr 按槽位） | 按是否改变行为/断言（keep/new-round） | 最小集按 REQ/TC |
| `scope`（范围/范围外/不做项） | clarification/simple-design、design-p1/p2/simple-design、test-plan/test-report（及受影响 dev-report） | 源评审 + 设计 P1/P2 评审 + 代码评审 + 测试评审（按受影响域） | 计划重生成/测试代码重做 | 受影响功能/契约/nfr/smoke 按 91 槽位重跑；build 仅在行为受影响时 | new-round | 范围新增/删除走 CR 全流程 |
| `constraints` | 设计件（P1/P2/simple）、test-plan | 受影响设计评审 + 测试评审 | 计划更新；测试代码按受影响 TC | 受影响 TC/nfr 证据失效 | keep 或 new-round（视约束是否改变行为） | 增量约束可能影响实现 |
| `nfr-applicability` | 设计 DFX/NFR 响应件、test-plan §3、test-report §4；H3 record 失效（`nfr.applicability.invalidated`） | 源评审 + 受影响设计/测试评审 | test-plan/test-report 的 NFR 章节重写；TC 按 H3/TDP | `nfr` 证据失效/按新指标重跑；受影响 TC 证据 | keep（仅 NFR 记录/证据变化时）/new-round（指标要求改变实现时） | 与 H3 失效模型共用事件 |
| `tech-stack` | 设计件 + 实现/构建配置 + test-plan/test-report | 源评审 + 设计评审 + 代码评审 + 测试评审 | 计划/测试代码重做 | **build/unit/functional/nfr/smoke 全部按 91 槽位失效** | new-round | 技术栈变化使运行环境/构建行为变化 |
| `feasibility`（结论/条件/接受） | clarification/simple-design、scope、相关设计/测试 | 源评审 + 相关 | 受条件影响的 TC/计划 | 受影响证据 | 按条件（keep/new-round） | 条件变化须重新接受（K3） |
| `questions`（回答/处置） | 按该问题 `dispositionRefs`/答案落点映射到相应域；`no-impact` 且无其它语义字段变化 → audit-only | 映射域对应评审 | 映射域 | 映射域 | 映射域 | **不得**把 no-impact 处置误升为全量失效；incorporated 按落点域 |
| `contracts`（IF/FIELD/FRAME/UI） | design-p2/simple-design、test-plan/test-report、dev-report | 设计 P2/simple 评审 + 代码评审 + 测试评审 | TDP/TC 重生成与测试代码重做 | functional/contract/test/nfr 证据失效；build 按行为 | new-round | 契约生产→传输→消费（M6/87） |
| `design-input`（DesignGraph/状态机/交付文件清单） | 设计件、test-plan/test-report、dev-report；DesignGraph 快照 | 相应设计/代码/测试评审 | 计划/测试代码重做 | 经 M1 `designRevision` 使相关证据失效并按槽位重跑 | new-round | 与 M1/L10 共用（`designHash` 变化） |
| `other` / 无法确定局部影响 | 保守：全部下游交付件 | 全部下游评审 | 计划/测试代码重做 | `full`（全部验证槽） | rework | `impactClass:"conservative-full"`（等价旧全失效） |

- 失效动作统一通过 `applyChangeInvalidationPlan` 执行：`supersede` 保留历史（J4 append-only）；`reapprove` 只要求重提，不猜；`testPlan`/`testCode` 按表；证据 `requiresRerun` 用 91 的槽位规则（build←behavior；unit/functional/test←behavior+test；lint←behavior+test；smoke←behavior；nfr←behavior+test；targeted←behavior+test）计算，不另写第二套依赖。
- **wording-format**：生成新 packetVersion/摘要（`packetHash` 变、`semanticHash` 不变），留审计与文档导出更新；**不使设计、代码评审、测试计划、测试代码、验证证据失效**；不需要下游全部返工；仅 `textualChecks` 按需重验，**不触发全量验证槽**（91 `doc` 槽位/文档检查自身内容；`docs/REQ-*` 不入指纹）。源澄清/简易设计交付件因文本变化，其版本 +1、源评审按 artifact hash 重评（这是唯一评审成本；下游不返工）。
- **semantic**：不是所有 semantic 一律全链重做；按上表取受影响域与最小集（`invalidation.artifacts/reviews/evidence/testPlan/testCode/implementationRounds`），`changedPaths`/`affectedReqIds`/`affectedItemIds` 用于最小化；无法确定局部影响 → 保守升级 `conservative-full`；**不得为了省成本而缩小安全边界**（范围/验收/契约/技术栈/安全/NFR 适用性变化默认按域保守）。
- 下游验证器/门禁：`validateP1/P2`、`validateTestPlan/Report`、`validateDevReport` 等按 `semanticHash`/域 hash/`designRevision` 判定绑定；wording-format 不改 `semanticHash`，其旧交付件/证据继续有效；semantic 变化只让 `InvalidationPlan` 列出的项被 `ERR-CLAR-061`/M1 `ERR-EVID-040` 等阻断。

#### 4.10.5 与 CR/J4、F5–F8、OPT-08、M1、91、60、83 共用同一变更分类事实源

- **唯一事实源**：`PacketChangeClass`/`PacketChangeDomain`/`PacketChangeAssessment` + `src/change-impact.ts` 的 `INVALIDATION_MATRIX`/`evaluateChangeImpact`；所有机制消费同一分类结果，**禁止第二套“是否语义变化”判断**（不一致 → `ERR-CLAR-067`；`changeImpactRulesDigest` 进入证据/缓存 key，OPT-09 缓存随规则版本失效）。
- **CR（J4）**：`ChangeRequest` append-only 保留 `reportedImpact`/`effectiveImpact`/`packetChange`/`affectedDomains`/`resumeStage`/`superseded...` 链；自报 wording 实际 semantic 自动升级（`ERR-CLAR-066`）并触发 CR 重新评估；`resumeStage` 由 `InvalidationPlan` 最小受影响阶段计算（wording → 变更前阶段；semantic → 最早失效阶段）；CR close 校验活动 packet 当前与 `semanticHash` 一致。
- **F5–F8（缺陷/批次/报告自动渲染）**：F5 的影响面（local/global）不得只凭累计 diff/文件路径；F7 的批次/`joinableDefectBatch` 边界；F8 的“新增缺陷/证据即语义变化、报告版本只在语义变化时递增”与 `renderHash` 失效，**使用同一 `semantic`/`wording-format` 语义定义**（对结构化快照做语义 diff；磁盘文本 hash 不作为“语义是否变化”的唯一依据；新增缺陷/证据属 semantic，纯格式/排版不属）；F5/F7 的保守规则（无法证明影响面→global、blocker/契约/共享状态/构建配置不自动降档）优先于最小化。
- **OPT-08 批次**：返工批次只失效 `InvalidationPlan` 列出的域/条目；wording-format 不触发批次；批次 ID/覆盖集合与 `ChangeRequest`/assessment 关联。
- **M1（TODO 83 设计版本/证据设计版本）**：`designRevision` 由 `semanticHash`/`designHash`/`DesignGraph.digest` 派生；wording-format 不产生新 `designRevision`；semantic 变化按域使旧证据失效或要求显式 `EvidenceReuseRecord`（复用 TODO 35 精确匹配、依据非空、覆盖条目精确，不得由开发自批）；CR 新实现轮次由 `implementationRounds:new-round` 决定。
- **TODO 91（ChangeClass/三指纹/槽位）**：文件级 `ChangeClass`（behavior/test/doc/artifact）仍由 `src/change-class.ts` 负责（不并入本分类）；**变更分类事实源**通过 `src/change-impact.ts` 统一：packet 语义域映射到设计/证据维度（M1 designRevision），文件级映射到行为/测试/文档槽位（91 slot-matrix）；两者在 `changedPaths`/`affected` 上共同决定失效集合，不互相替代、不各写一套失效判断；`doc` 类文件变化（README/AGENTS/docs）不使行为证据失效；`src/**` 下运行时资源仍按 91 归 behavior。
- **TODO 60（`staleReviewBlockers`）**：评审是否 stale 使用同一 `semanticHash`/域 hash 与 `InvalidationPlan.reviews`，不另写比较；wording-format 不使下游评审 stale；semantic 按域使对应评审 stale。
- **OPT-08/09/07**：批次、证据选择器、缓存 key 均消费同一 assessment/规则摘要；不复制分类规则。

#### 4.10.6 所有下游消费同一 packetVersion（语义绑定与审计绑定）

- `req_artifact`（design-p1/design-p2/simple-design/dev-report/test-plan/test-report/agents-guide）：v2 记录 `ArtifactRecord.inputPacketVersion = currentPacket.packetVersion`、`inputSemanticHash = currentPacket.semanticHash`（审计绑定版本；语义绑定摘要）；`assertPacketCurrent`（版本）+ `assertPacketSemanticCurrent`（语义摘要）分别校验。**wording-format 不改变 semanticHash，旧交付件不需要重提/重审**；semantic 变化只使 `InvalidationPlan` 列出的交付件需重提（`ERR-CLAR-061` 按域提示）；`agents-guide` 不强制重提但记录版本。
- 评审：`ReviewSubmission` 记录 `packetVersion`、`packetSemanticHash`、`factsDigest`（J1）；`currentReviewHash` 按 §3.3/§4.9（下游用 `semanticHash`/域 hash，不用完整 `packetHash`）；`reviewGate` 校验 `latest submission.packetSemanticHash === currentPacket.semanticHash`（受影响域）→ 不一致 `ERR-CLAR-061`；wording-format 不使下游评审失效。
- `req_brief`/`relevantArtifacts`：下游输入清单含 `clarification-packet.json` 并标注 packetVersion/semanticHash/最近变更分类与受影响域；`statusText` 显示 packetVersion/semanticHash/hash 与是否活动、最近 `PacketChangeClass`/`impactClass`。
- `implementationInput`（M7）/`Evidence.designRevision`（M1）：由 packet 提供 `packetVersion`/`semanticHash`；`req_dev_start`（v2）写 `implementationInput.packetVersion/semanticHash`；`code_review` 之后 semantic 变化要求 CR/重新设计（不静默更新）；wording-format 不要求重新进入开发。
- 验证器：`validateP1`/`validateP2`/`validateSimpleDesign`/`validateDevReport`/`validateTestPlan` 等在 v2 通过 packet 提供的字段（验收来源、技术栈、可行性、范围、问题处置）校验一致性；设计注册表仍从 payload/交付件抽取条目，但必须与 packet 的 REQ/验收语义来源一致（不一致 → `ERR-CLAR-061` 或 `ERR-ART-006`）。
#### 4.10.7 输出、状态与工具

- `req_change(open/close)` 返回：`reportedImpact`、`effectiveImpact`、`packetChange`（`assessmentId`/`changeClass`/`domains`/`changedPaths`/`affectedReqIds`/`affectedItemIds`/`impactClass`/`invalidation`）、受影响清单、`resumeStage` 与下一步提示（OPT-10 nextActions 消费同一 assessment）；`open` 时注明“实际分类在新 packet 冻结时计算；自报 wording 若为 semantic 将自动升级”。
- `req_artifact`（clarification/simple-design）返回：`packetVersion`、`semanticHash`、`changeClass`、`domains`、`changedPaths`、`invalidated`/`textualChecks`、`impactClass`；`clarification`/`simple-design` 提交后的文档导出与审计事件记录同一 assessment。`req_scope_confirm`/`simple_review` 冻结时返回同一结构。
- `req_status`/`req_brief`：显示当前 `packetVersion`/`semanticHash`/最近 `PacketChangeClass`/受影响域/待处理失效（“仅 audit-only”/“需重做 X 域”）；`changedPaths` 摘要；旧文档标 `legacy-unavailable`/保守告警。
- **可选 `req_packet_diff`（作者预检，只读）**：输入 `{ requirementId?, kind?: "clarification"|"simple-design", content? }`（或对当前活动 packet 与候选草稿/磁盘当前交付件）；插件运行同一 `buildPacketSemanticModel`/`diffPacketSemantics`/`classifyPacketChange` 返回预览（`changeClass`/`domains`/`changedPaths`/`affectedReqIds`/`impactClass`/`invalidation` 预览 + 提示“仅预检、不写盘/不冻结；歧义或 legacy 保守归 semantic”）；不写 state/文件/事件；不改 `command` 槽位；`index.js` 增加工具 schema/描述，若与既有只读预检工具（TODO 89 `req_preflight`）合并入口则复用其框架，不新建第二套解析/分类。
- 评审/作者材料与 `roles.js`/`common.ts` 指令同步：作者在提交前用 `req_packet_diff` 自检；评审材料显示最近 assessment 与受影响域；`clients` 不得自报/伪造 `PacketChangeAssessment`（服务端覆盖，客户端同名值忽略并告警）。
- GA 文档：记录最终 `packetVersion`/`semanticHash` 及变更历史（被替代版本、每次 `PacketChangeClass`/受影响域/人工确认降级）。
- 与 OPT-01/K3/K5/K8/M1/M7 衔接：`ClarificationPayload` 增加 `packetVersion`/`acceptanceSources`/`techStack`/`questionsDisposition`；M1 `Evidence.designRevision` 取 `packetVersion`+`semanticHash`；M7 `implementationInput` 使用 `packetVersion`/`semanticHash`/`designHash`；K3 的 scope hash 字段是 packet 的输入；K5 的 questionsRevision 是 packet 字段。
- 迁移：旧需求（v1）无 packet：不强制，门禁跳过 packet 检查（legacy），`req_brief` 标注“旧需求无冻结澄清包（可迁移生成）”；旧文档无结构化语义模型 → **保守旧规则（任何变化视为 full 失效）+ 显式告警**，`modelSource:"legacy-unavailable"`，不静默；`req_doctor --migrate` 可尝试生成 packet（校验失败列出待补项）；旧评审无 `packetVersion` 按 legacy 兼容。**新需求（v2）不得静默走 legacy**：无有效结构化语义模型/解析失败 → `ERR-CLAR-065` 阻断。

#### 4.10.8 测试（K11 语义变化分类）

（新建 `test/clarification-packet.test.mjs` 保留原 packet 用例；新建 `test/packet-change-classification.test.mjs` 与 `test/change-impact-matrix.test.mjs`）：

- 标准模式冻结生成 packet v1、`packetHash`/`semanticHash` 稳定（同输入同 hash）；新增/回答/处置问题→重新冻结生成 v2 且 `previousPacketVersion=1`、旧 v1 superseded；简易模式批准生成 packet 且下游 brief/校验消费；答案只写 qa.md 未 incorporated → 冻结/设计阻断 `ERR-CLAR-064`，no-impact 处置放行；packet 组成字段任一变化（澄清/可行性/条件/问题/技术栈/验收来源）产生新版本。
- **纯措辞/格式变更**（标题/编号/排版/章节顺序/表格列顺序/说明性文字/空白标点）：产生新 packetVersion/新 `packetHash`（`semanticHash` 不变）、`changeClass:"wording-format"`、`impactClass:"audit-only"`；设计/代码评审/测试计划/测试代码/验证证据**不失效、不要求重跑**；仅文本副本/章节检查类项按需重验，不触发验证槽；CR 关闭回到变更前阶段。
- **语义变更按域精细失效**：改 REQ 验收标准 → `domains:["req-acceptance"]`，只失效相关 test-plan/TC/证据，build 不失效；改 NFR 适用性 → `domains:["nfr-applicability"]`，只失效 NFR 记录/DFX 响应/test-plan §3/§4/nfr 证据；改技术栈 → `domains:["tech-stack"]`，设计/实现/构建/证据按矩阵失效；范围新增 → `domains:["scope"]`，设计/测试/证据按矩阵并走 CR；无法归类 → `other`/`conservative-full`（全部下游失效）；最小集含 `changedPaths`/`affectedReqIds`/`affectedItemIds` 且可由 REQ/TC 映射推导。
- **自报 wording 实为 semantic**：结构化 diff 为 semantic 而 `req_change.impact`/输入自报 wording → 自动升级 `effectiveImpact:"semantic"`、`reported` 记录、`ERR-CLAR-066`，触发 CR 重新评估/受影响域失效，不得按 wording 放行；AI/作者尝试传 `confirmedDowngrade` 被拒；评审/真人通过结构化 `ConfirmationRecord`/resolved ESC `acceptedItems` 精确含 `packet-change:wording:<assessmentId>` 确认降级后记录 `confirmedDowngrade` 与原始 diff。
- **无法判定/legacy**：`modelSource:"legacy-unavailable"`/歧义 → 保守 `semantic` + `conservative-full` + 告警；v2 结构化语义模型缺失/解析失败 → `ERR-CLAR-065`；旧需求 legacy 不报错但显式标记并走保守旧规则。
- **一致性**：同一变更在 CR `ChangeRequest`（`reportedImpact`/`effectiveImpact`/`packetChange`/`resumeStage`）、M1 `designRevision`/证据复用、TODO 91 `ChangeClass`/槽位、TODO 60 `staleReviewBlockers`、TODO 83 证据设计版本、OPT-08 批次消费到**同一**分类结果/矩阵（规则摘要 `changeImpactRulesDigest` 一致；不一致 → `ERR-CLAR-067`）；wording-format 不产生新 designRevision、不使下游评审 stale、不触发批次；semantic 按域对应；`source`/`factsDigest`/`semanticHash` 随 J1 事实来源变化联动（UI/契约/NFR 语义变化 → J1 适用性事实重算）。
- 下游交付件记录 `inputPacketVersion`/`inputSemanticHash`；wording-format 旧交付件/评审继续有效；semantic 变化只对 `InvalidationPlan` 列出的项阻断 `ERR-CLAR-061`；`req_packet_diff` 预检不写盘/不改 state/不产事件且与真实分类同源；`req_status`/brief 展示分类与受影响域；CR 后 packet 链与 `ChangeRequest` 字段完整；`qa.md` 消息/评审材料仍可见但不作为冻结事实；payload/Markdown 一致性（OPT-01 落地后）；客户端伪造 assessment 被服务端覆盖/拒绝。

### 4.11 K3（TODO 75）scope 绑定 feasibilityHash/conditionsHash/questionsRevision

**改动**

1. `src/types.ts` `scope` 增加 `feasibilityHash?: string; conditionsHash?: string; questionsRevision?: number;`（已有 `clarificationHash`），packet 字段同。
2. `clarify.ts` `confirmScope`：
   - 计算 `clarificationHash`、`feasibilityHash`（`sha256(规范化 feasibility.md)`）、`conditionsHash`（`computeConditionsHash(verdict, conditions)`，条件含完成标准文本）；写 `state.feasibility = { verdict, conditions, confirmedByReviewer: false }`（现状）与 `scope` 三 hash + `questionsRevision`；
   - 重冻结时若 `verdict==="conditional"` 且条件文本 hash 变化 → 必须重新传入 `feasibilityConditionsAccepted===true` 与新的确认记录（`confirmedBy`/`confirmationId`）；否则拒绝 `ERR-CLAR-063`（或 `ERR-CLAR-062` 提示条件变化需重新接受）；`verdict==="not_feasible"` 仍拒绝冻结。
3. `gates.ts`：
   - `clarification_review`（进入/离开）与之后 stage 统一调用 `scopeFreezeBlockers(state)`（`flow-gates.ts`）：重新解析当前 `feasibility.md`（`validateFeasibility` + 当前 verdict/conditions）并计算 hash，与 `scope.feasibilityHash`/`conditionsHash` 比较：
     - 不一致 → `ERR-CLAR-062`（“可行性/条件在范围冻结后发生变化，需重新冻结并重新评审”）；
     - 当前 verdict `not_feasible` → `ERR-CLAR-063`（即使 scope 旧值 feasible；“可行性结论为不可行，阻断进入设计”）；
     - `conditional` 且 `scope.feasibilityConditionsAccepted !== true` 或当前条件 hash 与 frozen 时不同且未重新接受 → `ERR-CLAR-063`；
     - 当前 `state.questionsRevision !== scope.questionsRevision` → `ERR-CLAR-050`（K1）；
   - `clarifier` 在 `clarification_review` 重新提交 `feasibility`（`allowedArtifacts` 含 feasibility）：允许提交，但 `currentReviewHash` 纳入 `feasibilityHash` + `conditionsHash` + `questionsRevision`（v2）；提交锁内重新计算并更新 `reviewHash` 对比；旧评审/scope 立即失效（`ERR-CLAR-062`），必须重新 `req_scope_confirm`（会重置 `feasibility.confirmedByReviewer=false` 并清 scope 旧 hash）或重新评审；`reviewGate` 要求 `clarification_review` 的 `feasibilityConfirmed` 是针对当前 feasibility（hash 匹配）。
   - `test-code`/`dev`/`testing`/GA（v2）：`scopeFreezeBlockers` 同样校验（scope 不应被中途改；CR 是唯一通道）。
4. 迁移/兼容：旧 state `scope` 无 hash 字段 → `scopeFreezeBlockers` 在 legacy 下回退为现在的“verdict/条件接受”检查（仅 `not_feasible`/conditional 未接受仍阻断，不比较 hash）；v2 新冻结必写三 hash；旧需求迁移 v2 时重新确认一次 scope。
5. 测试（扩展 `test/clarification-baseline.test.mjs` 或新建 `test/scope-feasibility-binding.test.mjs`）：冻结后修改 feasibility 为 `not_feasible` → `clarification_review` 与 `design_p1` 门禁阻断 `ERR-CLAR-062/063`；conditional 条件修改未重新接受 → 阻断；重新冻结（带新接受/确认）→ 通过且旧评审失效；clarifier 中途重交 feasibility → scope stale、评审 hash 变化、旧批准失效；scope 三 hash 持久化与 `scope-baseline.json` 一致；legacy 旧 state 不因缺 hash 报错。

### 4.12 K4（TODO 76）重复 REQ ID 拒绝与 registry.errors 合并

**改动**

1. `validation.ts` `collectBaselineRequirementRows`：保持跨多表/多 section 合并（TODO 8 已完成），之后在 `validateClarification` 收集 rows 时记录 `seen` 集合：同一 `REQ-NNN` 出现第二次 → `ERR-CLAR-076`（指明 ID、首次出现与重复出现的表/行号/上下文行摘要），**不再**“存在就不加”；去重后的 `requirements` 仍返回（供后续检查），但错误已阻断。
2. 声明条数（`checkDeclaredRequirementCounts`）：继续与**唯一 ID 数**比较，但重复 ID 已经报错，计数检查不掩盖重复（声明数等于去重数或等于总行数都不能通过）；错误详情保留声明数/解析数/差异。
3. `validateClarification`：`out.data.designRegistry = buildDesignRegistry(...)` 后检查 `registry.errors`（数组，逐条转 error 并入 `out.errors`，带 `ERR-CLAR-077` 或保留原 registry 错误码——若 design-registry 错误有专门码，则同时保留其码；本设计要求错误并入且阻断）；`validateSimpleDesign` 同样合并其 registry.errors；`validateTestPlan` 等已用上游校验的保持。
4. 测试（扩展 `test/clarification-baseline.test.mjs`）：同表重复 `REQ-001` → `ERR-CLAR-076`；两张基线表重复 `REQ-001`（声明数=去重数=1 或=2 行）均 error；重复 ID 与声明条数同时错误时都报告；合法唯一 ID 通过；`designRegistry.errors` 非空（如畸形契约表）时 `validateClarification` error 阻断（含 registry 错误明细）；`confirmScope` 因校验 error 拒绝冻结。

### 4.13 K6 + K7 + K10（TODO 77）澄清硬要求分层 / 严格结论 / 模板减重

#### 4.13.1 K6 硬要求三层分级

| 规则 | legacy（v1） | v2（新需求） |
|---|---|---|
| 技术栈未确认 / 无确认记录 | warning（现状） | error `ERR-CLAR-040/041/042`（§4.2.2，`CL-11` 保留） |
| ANG 覆盖表缺失 / 缺行 / 行无结论 | warning（`checkClarificationAngles:885-913` 保持） | error `ERR-CLAR-074`：14 行齐全；每行有结论或“不适用：理由”；未知 ANG 编号 error |
| 逐角度不做项表（§10.1 / simple §1.1）缺表/缺行/占位/无理由 | 现有部分 error/warning 保持 | error `ERR-CLAR-074`：14 行齐全，每行具体不做项或“不适用：理由”（理由非占位 ≥6 字符） |
| 范围外必须非空 | error（保持） | error（保持；但允许“见逐角度不做项；无额外范围外项”形式，按 §4.13.3） |
| 技术栈 deny/模糊词/验收语义占位 | error（保持） | error（保持，`ERR-CLAR-001/005/040`） |
| 数量门槛（候选≥8、范围外≥5、NFR 行/类/至少一适用） | 保持旧规则与旧输出 | 见 §4.13.3（取消数量门槛，风险派生 + H3 接管 NFR） |

实现要点：`checkClarificationAngles` / `checkScopeBounding` / `checkScopeOutOfScopeQuality` 增加 `{ v2?: boolean }` 参数（或 `ctx`），legacy 路径**输出完全不变**（保证既有 `clarification-angles.test.mjs`、`scope-bounding.test.mjs` 断言）；v2 路径按上表 push error（`ERR-CLAR-074/078`）。`validateClarification`/`validateSimpleDesign` 传 `isWorkflowV2(state)`（`validateArtifact` 有 state）；直接调用 `validateClarification(md)`（无 state/选项）默认 legacy（保持测试直调兼容）。

#### 4.13.2 K7 可行性严格结论与正文校验

1. `validateFeasibility` 签名扩展 `(markdown, options?: { v2?: boolean; })`：
   - **严格枚举字段**：模板增加 `- 结论枚举：feasible | conditional | not_feasible`（或 `结论：可行 / 有条件可行 / 不可行` 的独立首行）；v2 必须存在合法枚举，否则 `ERR-CLAR-071`；解析用锚定整行/字段，不扫描正文子串；否定句“不是不可行，而是有条件可行”因无枚举字段 → `ERR-CLAR-071` 提示写枚举（不误判为 not_feasible）。
   - legacy 回退：改进现有子串解析的否定处理：先提取「结论」小节；若有独立 `结论：…`/`结论枚举：…` 整行则以其为准；否则移除否定短语（`不是…不可行`、`并非…不可行`、`不排除…可行`）后按 `有条件可行 > 不可行 > 可行` 顺序匹配首句；无法判定 → 现有错误（不再把“不是不可行，而是有条件可行”判为 not_feasible）。现有测试旧夹具（如“可行。”）仍通过。
   - **正文校验**：`requireSections` 保留；新增 `checkFeasibilityBodies(markdown, out, { v2 })`：`依据` 章节去除标题/引用/列表符号后须有实质内容（v2：≥30 字符且至少包含“现有实现/代码位置/技术约束/资源/依赖”等可核查要素或引用文件/ID；不得只有占位“待补充/无/TBD”）；`风险与应对` 章节须有至少一项“风险/应对”内容（v2：≥20 字符，且含“应对/缓解/降级/回退/验证”等或列出风险+措施）；否则 `ERR-CLAR-072`（legacy 保持现状仅要求章节存在）。
   - **条件可验证**：`verdict==="conditional"` 时，`前置条件` 的每一条必须包含可验证完成标准（格式：`- 条件描述：完成标准：<可判定判定方式>` 或 `（完成标准：...）`/`验收：`），且 `state`/调用方提供确认记录（`confirmScope`/packet 中 `conditions[].acceptedBy/confirmedAt` 或 `confirmationId`）；校验器只做形态检查（缺完成标准 → `ERR-CLAR-073`），确认记录在 `confirmScope`/packet 阶段校验（v2 缺失 → `ERR-CLAR-073`）；`conditions` 解析保留文本供 hash。
2. 模板（`constants.ts` feasibility 模板）：增加 `结论枚举` 行、`前置条件` 的完成标准写法、`依据` 三项提示、`风险与应对` 表（风险 | 影响 | 应对 | 验证）；`simple-design` §1.1/§2 的可行性声明同样用枚举词（`可行|有条件可行|不可行`）与条件完成标准；检查项 `CL-08`/`SM-06` 文案补“严格枚举/依据/风险正文/条件完成标准”。
3. 测试（扩展 `test/constraint-inheritance.test.mjs`/新建 `test/feasibility-verdict.test.mjs`）：枚举 `not_feasible`/`conditional`/`feasible` 正确；无枚举 v2 error；否定句“不是不可行，而是有条件可行”+枚举 conditional 通过、无枚举不误判为 not_feasible；依据/风险只有标题/占位 error `ERR-CLAR-072`；conditional 条件缺完成标准 error `ERR-CLAR-073`，带完成标准 + confirmScope 接受/确认通过；legacy 旧“可行。”夹具通过且输出不变；模板/清单同步。

#### 4.13.3 K10 风险派生范围覆盖、质量度量与模板减重

**v2 取消/降级的数量硬指标**（legacy 全部保留原状）：

| 指标 | legacy | v2 替代规则 |
|---|---|---|
| 候选能力清单 ≥8 行 | error | 取消最小行数；若提供候选表，每行必须有合法判定（做/不做/下期）+理由；未提供的维度由 ANG 表覆盖 |
| 范围外 ≥5 条 | error | 取消数量门槛；要求“至少一个明确不做项**或**逐角度表全部说明无范围外（每行理由）”且 §4 范围外不得为空占位；不做项必须与逐角度表一致（不做/下期项出现在 §4 或明确引用 §10.1） |
| NFR ≥8 行 / ≥6 类 / 至少一个适用 | error | 由 TODO 50（H3）的 16 类适用性审查表 + 挑战确认接管（允许零适用）；`nfrApplicabilityMode==="enforced"` 时旧数量规则关闭；若 H3 尚未落地则不启用 v2 的 NFR 减重（保持旧规则，避免空窗） |
| 14 角度/逐角度不做项 | 部分 warning | 见 §4.13.1：语义必需 error（`ERR-CLAR-074`），格式/措辞建议仍 warning |

**风险派生覆盖（`ERR-CLAR-078`）**：`scopeBoundingForRequirement(markdown, state?)` 先做需求特征派生（复用 TODO 50 特征预检的思想，独立实现于 `validation.ts` 的纯函数，不依赖 NFR）：从功能需求/功能原型/技术栈/范围声明识别相关维度：主流程、异常/边界、数据/持久化、集成/外部接口、权限/多用户、兼容/迁移、部署/环境、UI/界面、性能/容量（若 NFR 声明）、安全/隐私（若涉及）。v2 要求 14 角度表中与需求特征相关的角度必须展开出具体结论/不做项（不得只写“不适用”）；无关角度允许“不适用：理由”（一句具体理由即可）；不相关的统一占位/空泛理由 → `ERR-CLAR-078`。候选表与范围外不再是独立数量门槛，而是这些结论的展开视图。**与 K6 关系**：K6 管“行齐全/有结论/不做项不缺行”，K10 管“相关维度有实质内容、无意义数量不再强制”。

**质量度量（`src/clarification-quality.ts`，若 OPT-10 `metrics.ts` 已落地则并入）**：
```ts
export interface ClarificationQualityMetrics {
  openSemanticQuestions: number;        // 未回答阻塞问题 + 冻结后语义性变更未处置
  unincorporatedAnswers: number;        // 已答问题无 disposition 或 incorporated 但 refs 未落地
  postFreezeChanges: number;            // 冻结后 questionsRevision 变化/scope 失效/CR 次数
  downstreamStructuralFindings: number; // 后续阶段 ambiguity/completeness/feasibility 类 finding 数
  clarificationRounds: number;          // 澄清评审轮次（含 CR 重开）
}
```
写入 `state`（可选 `clarificationMetrics` 或实时计算）、`statusText`/brief/GA 显示；**仅度量不新增硬门禁**（除已有明确阻断规则）；当 `openSemanticQuestions===0` 且 `downstreamStructuralFindings>=2` 时在 status/brief 输出质量复查提示（“澄清阶段零提问但后续结构问题集中，建议复核澄清质量/调度 clarifier”，承接 IMP-0046/J11 clarifier）；`req_improvement`/GA 分析可用这些指标做通用改进，不写项目细节。

**模板减重与迁移**：
- 模板层面保持 `clarification`/`simple-design` 现有章节 ID 与数量（避免破坏既有测试/工具），只把“≥8/≥5”等提示改为风险派生说明（在 v2 校验路径生效，legacy 文案不变不影响校验）；`simple-design` 仍建议 ≤200 行；
- 兼容策略：新增规则全部以 `isWorkflowV2(state)` 切换；`validateClarification(md)`/`validateSimpleDesign(md)` 直调（无 state）保持 legacy 行为，现有单测不变；通过 `validateArtifact`/服务入口的新需求 state 为 v2；
- 旧夹具迁移：更新共享 fixture builder（`test/fixtures.mjs`、`test/gate-fixtures.mjs` 的 clarification/simple-design 构造器）输出 v2 兼容的最小字段（技术栈确认、14 角度、逐角度不做项、验收来源列、可行性枚举与依据/风险正文），而不是逐文件复制；legacy 兼容测试单独保留旧格式断言。
- 测试（扩展 `test/clarification-angles.test.mjs`、`test/scope-bounding.test.mjs`、`test/acceptance-semantics.test.mjs`、`test/simple-mode-*.test.mjs`，新建 `test/clarification-quality.test.mjs`）：v2 缺角度行/无结论/逐角度不做项缺行 → error；无关维度“不适用：理由”通过；相关维度只写占位 → `ERR-CLAR-078`；候选 2 行/范围外 2 条满足风险派生通过（证明数量门槛已取消）；NFR 零适用按 H3 通过且旧 8 行/6 类规则不再 error；v2 旧数量夹具通过、legacy 旧数量不足仍 error；质量度量数值正确、零提问+2 结构 finding 展示提示但不阻断。

### 4.14 J8（并入 TODO 33，不另设条目）分支/工作区/HEAD 与证据指纹一致性（接口补充）

- 新增 `src/flow-gates.ts` `branchAndCleanBlockers(state, opts?: { requireClean?: boolean; requireHead?: boolean })`：
  - `currentBranch(codeDir) !== state.branch` → `ERR-GIT-010`（“当前分支 X 不是需求分支 Y；请切回/重新开始开发”）；
  - `requireClean && !isWorkingTreeClean(codeDir)` → `ERR-GIT-011`（区分“可运行测试的 dirty”与“不可交付的 dirty”）；
  - `requireHead`：若最新通过证据（按 `stageEvidenceBlockers`/统一选择器选出）带 `gitHead`（本设计给 Evidence v2 增加可选 `gitHead?`/`gitBranch?` 字段，或在 Evidence 现有字段旁新增可选；与 nfr-test-evidence-design §3.1 协调合并），要求 `evidence.gitHead === codeHead(codeDir)`（docs 提交不影响）；证据无 `gitHead`（legacy）时回退为“证据指纹等于当前 `codeFingerprint`”（现状）并 warning；
- 接线：`req_verify`（`dev.ts:304`）入口与锁内调用 `branchAndCleanBlockers(state, { requireClean: false })`（允许 dirty 跑测试，但记录 `dirty=true`）；`req_dev_start`（已有 branch/clean 检查）复用；`code_review`/`test_code_review`/`testing`/`ga_analysis`/`deliverGa` 出口调用 `{ requireClean: true, requireHead: true }`（与 TODO 33 的门禁改造合并，本设计只提供接口与错误码；TODO 33 负责与 `reviewScopeHash`/工作区口径统一）；`deliverGa` 记录 `HEAD` 与 `branch`，若 `HEAD`/分支与证据不符拒绝；`Evidence` v2 补 `gitHead`/`gitBranch`（`runConfiguredCommands` 计算指纹时记录；与 M5 before/after 指纹协作）。
- 测试（并入 TODO 33 的测试文件，本设计给用例）：在需求分支 dirty 运行 `req_verify` 允许（证据 `dirty:true`）但 `testing`/GA 出口因 dirty 阻断；切到别的分支运行 `req_verify` 拒绝 `ERR-GIT-010`；证据后做 docs 提交（不改代码）`gitHead`/指纹不变仍通过；证据后改代码不重跑 → 指纹/HEAD 不一致阻断；GA 在错误分支/脏工作区拒绝；legacy 证据无 `gitHead` 回退指纹比较并 warning。

### 4.15 J12 保持项（明确不改）

- preset 能力边界（lead 不写文件/不跑命令；作者只读源码；reviewer 无文件/搜索/shell；developer/tester 才能修改 checkout）：保持不变；J11 只收紧未知 preset fail-closed，不放宽任何角色。
- `assertRole`/`assertStage`/`assertStageAuthor`/`assertLeadSession` 的权限模型：保持不变；新增动作（dispose/dispute/fail 等）按上表授最小角色；不得以 persona 替代服务端断言。
- 双评审（P1/P2 作者外评审、clarification_review/simple_review 统一质量评审、评审人必需集合）：保持不变。
- 评审材料分页、`partsRead` 完整性、材料过期拒收、`assertReviewInput` 独立性：保持不变并复用（本设计只在其上追加 digest/版本复核，见 §4.5）。
- 检视范围（code_review 产品源码、test_code_review 测试源码）、排除清单、`reviewScopeHash`：保持；J8/§4.5 不改其定义（TODO 33 扩展构建配置/锁文件范围由 TODO 33 设计）。
- `req_escalate` 的结构化 `requirementAction`/`acceptedItems` 语义、`req_finding` 的 close/waive/dispute/dispose 语义：保持；本设计只新增确认记录与高风险标注。

---

## 5. 模板、检查项、角色、工具与文档同步清单

### 5.1 模板（`src/constants.ts`）

| 模板/章节 | 改动 | 对应条目 |
|---|---|---|
| `clarification`「技术栈与运行环境」 | 增加 `确认问题：Q-NNN`、`确认人`、`确认时间`、`确认项`/`confirmationId`（插件签发的一次性确认 ID，或注明“主控代录 lead-attested”）字段与示例；说明“未记录不得进入设计”“Host 中介 UI 回答不验证回答者身份” | J3/K8 |
| `clarification`「验收口径语义」 | 增加 `来源（提出人/既有契约/评审接受）`、`来源凭证` 两列与填写示例 | K8 |
| `clarification` §10 范围框定/§10.1 逐角度不做项 | 说明风险派生：相关维度展开、无关项一句理由；不再写“≥8/≥5”硬门槛（v2 校验为风险派生；legacy 旧提示保留或标注“旧规则”） | K10 |
| `clarification` 澄清角度覆盖表 | 说明 14 行齐全、每行结论或“不适用：理由”（v2 error） | K6 |
| `feasibility` | 增加 `结论枚举：feasible|conditional|not_feasible` 行；前置条件格式加完成标准；依据三项与风险应对表 | K7 |
| `simple-design` §1.1/§12/§3 | 同技术栈确认字段、验收来源两列、风险派生说明、可行性枚举 | J3/K8/K7/K10 |
| `hotfix-note` | 重写为 7 节（问题描述、根因假设、影响范围、复现用例与验证、热修授权（`confirmationId` 由插件签发/来源 `Host 中介 UI 回答` 或 `主控代录`）、回滚策略、验证策略） | J10/K9 |
| `test-plan`/`test-report`/`dev-report` | 仅加“设计/澄清包版本（packetVersion/semanticHash）”与最近变更分类记录提示（不新增必需章节；通道由 v2 校验按 state 记录） | K11 |
| 评审清单/简报/persona 文案 | 可 NA 项说明“适用性由插件按结构化事实（`ApplicabilityFacts`）派生，NA 须引用事实来源”；证据引用材料具体来源/行/ID；评审模板不提供“自报不适用”表单 | J1 |
| `agents-guide` | 文末提供 `AGENTS_USER_START/END` 用户区占位说明 | J11 |

### 5.2 检查项（`CHECKLISTS`，不新增编号）

- 元数据：按 §4.1 给条件项加 `required:false, naAllowed:true, naFactKey:"…"`（映射表见 4.1.0），高风险项加 `counterProof:true`；核心项保持 `required:true, naAllowed` 缺省 false。**`naAllowed` 只表示“在结构化事实证明不适用时允许 NA”，不是无条件可 NA；是否允许由 `checklistItemApplicability(itemId, facts)` 运行时判定。**
- 文案（同步 brief/persona/范围文字）：`CL-06`（NFR 风险派生/H3 零适用）、`CL-11`/`SM-07`（技术栈绑定 Q/确认记录）、`CL-12`/`CL-14`/`SM-08`/`SM-10`（14 行 error）、`CL-13`/`SM-09`（风险派生、不做项依据）、`CL-16`/`SM-14`（验收来源列）、`CL-08`/`SM-06`（可行性严格枚举/正文/条件完成标准）、`CR-*`/`TR-*` 在 v2 下证据引用要求（在评审 brief 与 persona 说明）。若 OPT-03 已落地，改 `spec/` 并运行生成器，不手改生成物。

### 5.3 工具 schema/描述（`index.js`）

| 工具 | 新参数/描述 |
|---|---|
| `req_artifact` | `overwrite?: "merge"|"replace"`（仅 agents-guide；replace 需显式确认）；描述补 packet 绑定/AGENTS 冲突；**返回** `packetVersion`/`semanticHash`/`PacketChangeClass`/`domains`/`changedPaths`/`invalidated`/`textualChecks`（clarification/simple-design 提交）；不接受客户端自报变更分类 |
| `req_question` | `action` 增加 `dispose`；`questions[]` 增加 `kind/options/recommendedOptionId/recommendedReason/semantic`；`dispose` 参数（`questionId/disposition/dispositionRefs/dispositionNote`）；`answers[]` 增加 `optionId/confirmedBy`（`confirmedBy` 仅 `lead-attested` 时采信；`answer` 在 `plugin-ask` 时取 UI 返回，不取客户端自填）；描述补简易模式设计人可 add、处置要求、确认由插件发起 UI 问答 |
| `req_scope_confirm` | 高风险动作：工具内由插件经 `ctx.get('userQuestions').ask` 发起阻塞式 UI 问答并签发一次性 `confirmationId`（记录写入 `ConfirmationRecord`）；`confirmedBy` 仅 `lead-attested` 时采信；描述补信任档位（`host-ui-answered`/`lead-attested`）与 packet 生成（返回 packetVersion/packetHash/semanticHash/变更分类与受影响清单）；无 UI 能力 → fail-closed（`ERR-CONF-003/007`），`requireHost` → `ERR-CONF-004` |
| `req_escalate` | `resolve`：真人裁决/豁免=高风险动作，工具内由插件发起的 `ask` 取 UI 回答（问题含 acceptedItems/decision 摘要/state 版本/nonce/Approve-Reject），插件签发 `confirmationId`；`confirmedBy`/`confirmationId` 不可自填作为凭据；描述补高风险分类、信任标注、无 UI 能力 fail-closed；用于人工确认 `packet-change:wording:<assessmentId>` 时记录结构化降级确认 |
| `req_review_submit` | checklist 项加 `naReason/applicabilityBasis`；顶层加 `counterEvidence`；描述补“NA 适用性由插件按结构化事实派生（`ApplicabilityFacts`）；可 NA 项须引用事实；批准要求 required 全 pass；证据引用材料来源/行/ID；高风险零发现需反证说明” |
| `req_change` | 描述补 `impact` 只是自报预期；插件按结构化语义 diff 计算 `reportedImpact`/`effectiveImpact`/`PacketChangeClass`/`affectedDomains`/`resumeStage`；自报 wording 实为 semantic 自动升级；返回受影响最小集；不接受 AI 降级 |
| `req_packet_diff`（新增可选，只读） | 作者预检：输入候选 `kind`/`content` 或当前活动 packet；返回同一 `classifyPacketChange` 的分类/`changedPaths`/受影响域/`invalidation` 预览与 legacy/歧义告警；不写盘/不改 state/不产事件；不改命令槽位 |
| `req_improvement` | submit 加 `rationale?`；fail 加 `failureKind?/errorDetail?/attemptedAt?/confirmationId?`；描述补真实尝试与空列表理由 |
| `req_defect` | `action` 增加 `dispute`；`note` 用于争议/第二判断；描述补 blocker/争议第二判断 |
| `req_drive` | `resume` 增加 `resetTotal?: boolean`；描述补阶段预算/总上限 |
| `req_brief`/`req_status`/`req_review_input`/`req_advance`/`req_ga` | 描述/返回展示 packet 版本与 `semanticHash`、最近 `PacketChangeClass`/受影响域/待处理失效、`ApplicabilityFacts` 状态与 `factsDigest`（含 legacy 显式告警）、确认信任档位、问题 revision、质量度量、损坏目录警告、GA 分析状态（`req_review_input` schema 同时暴露 `pageChars` 见 TODO 42，不重复） |

### 5.4 角色（`roles.js` + `src/service/common.ts`）

- `req-lead`：信任边界与确认记录（确认由插件工具调用 Host `userQuestions.ask` 向用户 UI 发起，lead 不能代填答案/签发 `confirmationId`；`host-ui-answered` 仅“Host 中介 UI 回答、身份未验证”，`lead-attested` 是主控代录；无 UI 能力时高风险动作 fail-closed，不伪造确认）、简易模式补问调度、`leadPresets` 说明、阶段预算说明、热修授权前置、缺陷第二判断升级路径（由 lead 作为 live root 发起 ask，测试者不自行发起）；`req_change` 的 `impact` 只是自报，实际分类由插件计算（不得要求 AI 降级）；`packet-change:wording:<id>` 仅在真人裁决时记录；隔离测试设计 assignment 不发起提问/确认，如需真人确认由 lead 完成后投递。
- `req-clarifier`：技术栈问题必须结构化（2–4 候选+推荐+理由）、问题处置（incorporated/no-impact/superseded）与 Q&A 编译进澄清件、0 问题不做机械凑数、风险派生范围/角度覆盖、可行性严格枚举与条件完成标准、packet 冻结说明；提交前用 `req_packet_diff` 预检语义变化分类（纯措辞 vs 语义域）。
- `req-designer-p1/p2`：只消费 `clarification-packet.json`（含版本/`semanticHash`）、验收来源/技术栈/可行性以 packet 为准、简易模式可直接 `req_question(add)`；设计变更需注意改的是语义域（按矩阵可能使下游重做）还是纯表述（audit-only）。
- 评审角色（quality/reviewer-p1/reviewer-p2）：J1（required/NA 由结构化事实派生、证据引用、反证说明）、J6（材料版本变化会被拒收）、packet 版本/`semanticHash`/最近变更分类展示、NFR/H3 零适用按既有设计；J1 可 NA 项必须引用事实依据，不得凭正文关键词/自报“不涉及”批准。
- `req-developer`：热修先交 hotfix-note 与授权；`AGENTS.md` 用户区/覆盖确认；`req_dev_start`/`req_verify` 分支要求；packet 版本记录；缺陷 dispute 路径。
- `req-tester`：blocker/争议第二判断（由主控 live root Agent 经插件 `ask` 取得真人接受，tester 不自行发起 `ask`；隔离测试设计 assignment 不发起确认/提问）；空列表 GA 分析理由（analyst）；测试/报告记录 packet 版本。
- `req-code-reviewer`：J1/J6 与 TODO 33 范围；`req-improvement-analyst`：J5/J6。
- 所有 persona 范围文字（`CL-01..` 等）若 OPT-03 未落地则与 constants 同步；重跑 `scripts/gen-patch.mjs` 生成 `cordis.patch.yml`。

### 5.5 文档同步

`README.md`（信任边界、热修流程、新工具参数、状态字段/兼容）、`docs/SPEC.md`（§澄清流程/状态字段/信任边界（Host 中介 UI 回答≠身份证明；`confirmationId` 由插件签发；无 UI 能力时高风险 fail-closed）/热修状态机/评审清单/材料 digest/确认链/包版本/**语义变化分类与失效矩阵**/**J1 结构化适用性事实来源**/与 I5 隔离 assignment 的关系）、`docs/MIGRATION.md`（workflowVersion/历史/计数器/损坏 state 处理/legacy 无结构化语义模型与适用性事实的保守行为/旧 `host-verified` 记录迁移为 `lead-attested` 且不宣称强身份）、`AGENTS.md` 模板（用户区标记说明）。不修改 `TODO.md`/`third-review-todo.md`（由另一人负责）。

---

## 6. 兼容迁移与开关

### 6.1 版本开关

- `state.workflowVersion`（缺省 1）：新需求 2；`isWorkflowV2` 是所有新增严格规则的唯一开关；`validateClarification(md)`/`validateSimpleDesign(md)`/`validateFeasibility(md)` 直调（无 state/options）默认 legacy，保证既有纯函数单测与旧夹具行为不变。
- **J1 结构化事实来源与 K11 语义变化分类不新增独立开关**：同样由 `isWorkflowV2(state)` 切换——v2 必须有结构化 `ApplicabilityFacts`（缺失 → `ERR-REV-055`）与结构化 packet 语义模型（缺失/失败 → `ERR-CLAR-065`）；legacy 走保守旧行为并在状态/材料/`statusText` 显式标注 `legacy-markdown`/`legacy-unavailable`，**新需求不得静默走 legacy**。
- 安全底线规则不依赖 v2（见 §2.4 列表）。
- 降档禁止 AI 自操作；`workflowVersion` 由创建时写入、迁移命令或真人授权变更；`req_doctor --migrate` 做一次性升级并列出待补项。

### 6.2 旧 state/交付件/评审

- 旧 state：`scope` 无 hash/confirmation；`questions` 无历史/处置；`reviews` 无 superseded/packet 字段；`gaAnalysis` 无新字段；`artifactHistory`/`counters`/`clarificationPacket` 缺失；`confirmations` 缺失：全部按可选读取、缺失走 legacy 回退（`normalizeState` 补 counters/history 但不伪造确认/历史）。
- 旧交付件：v2 下旧格式（无来源列/无技术栈绑定/14 行不全等）新提交会被 error，迁移时按 §6.1 列出待补；legacy 需求旧交付件继续按旧规则通过（输出不变）。
- 旧评审：无 `counterEvidence`/`materialVersion`/`packetVersion`/`packetSemanticHash`/`factsDigest` → legacy 不要求；被 CR/新规则影响时按新提交规则。
- **旧交付件无结构化事实/语义模型（2026-12-18 修订）**：`ApplicabilityFacts.source:"legacy-markdown"`、`PacketSemanticModel.modelSource:"legacy-unavailable"`；旧需求走保守旧规则（J1 仅旧 `naAllowed` 元数据+warning；K11 任何变更按 `conservative-full` 旧全失效）并在状态/材料/`statusText`/brief 显式告警；迁移到 v2 时列出待补结构化来源并重新确认，不静默升级；不自动回填/伪造确认或 facts。
- 旧事件/导出/GA 文档：引用旧 artifact version/review round 仍可读（`artifactHistory` 迁移保留当前版本；更早历史不可恢复的不补造）。

### 6.3 损坏 state/磁盘文件不一致

- 损坏目录：不自动修复、不覆盖、不参与 ID 最大值之外的计算（最大值取目录名）；`scanStates` 暴露错误；用户可手动修复 `state.json` 后重新加载；建议在 `req_doctor --full`/`--migrate` 提供修复提示（不自动改写损坏文件）。
- 交付件文件与注册不一致（`ERR-ART-020`）：`req_artifact` 重新提交修复；`req_status`/`req_doctor` 列出不一致项；不静默覆盖审计记录（旧记录保留历史）。

### 6.4 策略/开关清单（防降档）

| 配置/状态 | 默认 | 谁能改 | 降档约束 |
|---|---|---|---|
| `workflowVersion` | 新需求 2 | operator 迁移/真人授权 | v2→1 需 resolved + `acceptedItems` 含 `policy:workflow-v2-downgrade`；J1 结构化事实/ K11 语义模型随 v2 强制（无独立 AI 可改开关） |
| 变更分类降级（`packet-change:wording:<assessmentId>`） | 不降级（歧义/默认 semantic） | 仅评审人结构化确认或真人 resolved `acceptedItems` | AI/作者不得自报/降级；降级记录 `confirmedDowngrade` 与原 diff；不改变新 packetVersion |
| `confirmations.requireHost` | `false` | operator 配置 | 只能由部署方开启；开启后确认必须为插件发起的 `userQuestions.ask`（`host-ui-answered`），无 `userQuestions`/无 answerer/非 live root/ask 失败一律拒绝（`ERR-CONF-004`/`ERR-CONF-007`）；AI 不能关闭已开启的 requireHost（不可被主控规避） |
| `maxStageAutoContinuations`/`maxNoProgressContinuations`/`maxAutoContinuations` | 6/2/20 | operator 配置；lead 不可通过工具改 | 改小由 operator；AI 不得自行放宽（配置校验拒绝主控工具修改未暴露字段） |
| `leadPresets` | `[]` | operator 配置 | 只允许显式主会话 preset；未知 preset 永不自动成为 lead |

---

## 7. 实施拆分（PR 任务卡）与路线图（J13 + K12）

### 7.1 综合实施顺序（同时满足 J13 四批与 K12 顺序）

| 阶段 | 内容 | 对应 J13 批次 | 对应 K12 顺序 | 依赖 |
|---|---|---|---|---|
| **P0-基础** | `workflow-version.ts`、`history.ts`（counters/append-only 基础设施）、`requirement-ids.ts`（目录/序列 ID）、`scanStates`、错误码常量占位、OPT-02 登记（若未落地先建 `src/issue-codes.ts` 最小表）；**`src/change-impact.ts`（单一失效矩阵/规则摘要，服务 K11 与 CR/M1/91/60/83/OPT-08）** | J13 前置（服务 J13-2） | K12 前置 | — |
| **P1-授权与确认链** | **PR-2A 结构化适用性事实来源（先于 J1）**；J1（TODO 65：检查项元数据/`naFactKey`/锁内事实重算/证据引用/反证，**依赖 PR-2A**）；J2+J3+K5+K8（TODO 66：`host-confirmation.ts`/`confirmations.ts`/`question-model.ts`/技术栈绑定/验收来源/问题三动作/简易补问）；J5（TODO 68：`ga-analysis.ts`/attempt/rationale/GA 文档）；J8 接口（并入 TODO 33：`branchAndCleanBlockers`、`req_verify` 分支、出口检查）；K1（TODO 73：questionsRevision/失效/重新冻结）；K3（TODO 75：scope 三 hash/门禁重校验） | **J13-1**（先堵授权与交付绕过） | **K12-1/K12-2**（K1～K3 源头一致性；K5/K8 确认链提前到同批） | P0（PR-2A 先于 PR-2B/J1） |
| **P2-历史与状态** | J4（TODO 67：CR append-only/supersede/计数器接线/CR 改用 `PacketChangeAssessment`/`InvalidationPlan` 分域失效/`nextStage` 等不受影响）；J9（TODO 70 的 `scanStates`/ID 分配/展示/autodrive 保护；J7 另行）；A1/A2 锁与 `blockedOn` 派生由 TODO 31 并行（本设计不重复，仅移除 CR 处直接赋值改为 TODO 31 接口） | **J13-2**（保历史与状态完整性） | K12-1 的重复 ID（K4）随后进 P3 | P0、P1 部分；J4 的 wording CR 路径依赖 P3 的 packet 语义分类（PR-13A） |
| **P3-澄清包与源头一致性** | K4（TODO 76：重复 REQ/registry.errors）；K2+K11（TODO 74：`clarification-packet.ts`、`packet-change.ts` 语义模型/字段级 diff/`PacketChangeClass` 先落 PR-13A；再落 PR-13B 失效矩阵联动/`InvalidationPlan`/下游消费/评审 hash/`implementationInput`/Evidence designRevision 接口；CR `resumeStage`）；K7（TODO 77 的严格结论/依据正文/条件完成标准） | — | **K12-1（K4）→ K12-2（packet）→ K12-3（K7）** | P1（确认/问题/scope hash）+ P0 `change-impact.ts`；**PR-13A 先于 PR-13B** |
| **P4-材料与并发** | J6（TODO 69：digest 复核/材料版本/GA 分析 digest）；J7（TODO 70：锁内复查/写入补偿/`ERR-ART-020`）；与 I4（TODO 60）协同 | **J13-3**（材料与并发一致性，含 I4） | — | P1、P2 |
| **P5-语义收紧与角色** | K6+K10（TODO 77：角度/不做项 error、风险派生、模板减重、质量度量）；J10+K9（TODO 71：热修状态机/最小入口/授权）；J11（TODO 72：preset fail-closed/预算/AGENTS 用户区/缺陷第二判断/角色文案）；J1 角色/简报同步（依赖 PR-2A/2B）；K11 角色/预检工具文案 | **J13-4**（流程与角色体验） | **K12-4（K6/K7 剩余）→ K12-5（K9 热修最小入口）→ K12-6（K10/K11 减重与 packet 收尾）**（K11 的语义分类在 P3，K10 在 P5 收尾） | P3、P4 |
| **P6-收尾** | 全量回归、夹具迁移、文档（README/SPEC/MIGRATION）、OPT-01/03 一致性（若已落地）、`npm run check`/`npm run gen:patch` | 全部 | K12-7 全部 7 场景 + §7.3 新增 J1/K11 场景 | P0～P5 |

> K12 原顺序（K1～K4 先封源头 → K5/K8 确认链 → K6/K7 收紧语义 → K9 热修 → K10/K11 减重/packet）在本表中：K1/K3 在 P1、K4 在 P3、K5/K8 在 P1、K6/K7 在 P3/P5、K9 在 P5、K10/K11 在 P5/P3；**依赖方向不变**（确认/问题模型先于 packet，packet 先于减重收尾）。**2026-12-18 修订约束**：① J1 必须先完成 PR-2A（结构化事实来源）再合 PR-2B（J1 门禁）；② K11 必须先完成 PR-13A（语义模型+分类）再合 PR-13B（失效矩阵联动+下游消费）；③ CR/J4 的“分域失效”路径依赖 P3 的语义分类，若 J4 先合入则 wording CR 路径暂按 `conservative-full` 保守处理并在 PR-13B 替换为 `InvalidationPlan`，不得另写判断。若评审坚持严格串行，可按“P1 内先 PR-2A→J1→J5/J8/J2→K1/K3，再 J3→K5/K8；P3 内 K4→K7→PR-13A→PR-13B”执行，不改变依赖。

### 7.2 PR 任务卡

| PR | 范围（TODO） | 主要文件 | 测试（新建/扩展） | 出口判据 |
|---|---|---|---|---|
| **PR-1 基础** | 基础设施（无独立 TODO，服务 65～77）；含 `src/change-impact.ts`（单一 `INVALIDATION_MATRIX`，供 K11/CR/M1/91/60/83/OPT-08 复用） | `src/workflow-version.ts`、`src/history.ts`、`src/requirement-ids.ts`、`src/store.ts`、`src/types.ts`、`src/constants.ts`（错误码/元数据骨架）、`src/change-impact.ts` | `test/history-monotonic.test.mjs`（基础部分）、`test/state-scan-ids.test.mjs`、`test/change-impact-matrix.test.mjs`（矩阵/规则摘要/与 91 槽位映射） | 旧 state 加载/行为不变；新需求 v2；计数器/scan/矩阵单测通过 |
| **PR-2A 结构化适用性事实来源** | 65 前置（2026-12-18 修订；J1 必须先建事实来源） | `src/applicability-facts.ts`、`src/types.ts`（`ApplicabilityFacts`）、`src/constants.ts`（`ChecklistItem.naFactKey` 元数据映射）、只读消费 `ui-design.ts`/`smoke.ts`/`design-registry.ts`/H3 record/`change-impact.ts` | `test/applicability-facts.test.mjs` | §4.1.0 正反例通过：事实来源单一、不从关键词/自述推导；无 UI 无契约/H3 零适用已确认按事实允许 NA；v2 缺事实 fail-closed；legacy 显式标记；事实变化驱动适用性自动变化 |
| **PR-2B J1 检查项门禁** | 65（依赖 PR-2A；PR-2A 未合入不得单独上线） | `src/constants.ts`、`src/types.ts`、`src/review-evidence.ts`、`src/service/review.ts`、`src/gates.ts`、`src/service/common.ts`、`roles.js`、`index.js` | `test/review-checklist-enforcement.test.mjs` | §4.1.1 正反例通过（含锁内重算事实、自报 NA 与事实矛盾 `ERR-REV-056`、过期 facts `ERR-REV-057`、事实缺失 `ERR-REV-055`）；TODO 41 的 A5.1 复用本函数 |
| **PR-3 确认链+问题+技术栈+来源** | 66（J2/J3/K5/K8） | `src/host-confirmation.ts`（`userQuestions` 桥：`probe`/`ask`）、`src/confirmations.ts`（`askAndRecordConfirmation`/`consumeConfirmation`/`createLeadAttestedConfirmation`/插件签发一次性 `confirmationId`）、`src/question-model.ts`、`src/service/clarify.ts`、`src/service/ga.ts`、`src/validation.ts`、`src/service/common.ts`、`src/types.ts`、`src/constants.ts`、`index.js`、`roles.js` | `test/question-model.test.mjs`、`test/confirmation-chain.test.mjs`（新；stub `userQuestions.ask` 模拟 UI 回答/`NO_PROVIDER`/`DELEGATED_CALLER`/超时）、扩展 `tech-stack-clarification.test.mjs`、`acceptance-semantics.test.mjs` | 确认记录/信任档位（`host-ui-answered`/`lead-attested`）/问题历史/技术栈绑定/验收来源正反例通过；`userQuestions` 缺失/无 answerer/非 live root 时高风险 fail-closed、普通 `lead-attested` 兜底与 GA 残余风险标注有测试；`confirmationId` 一次性/过期/摘要与 state 版本/nonce 校验、客户端自填被拒有测试 |
| **PR-4 GA 分析 fallback** | 68 | `src/ga-analysis.ts`、`src/service/ga.ts`、`src/improvements.ts`、`src/types.ts`、`index.js`、`src/service/common.ts` | `test/ga-analysis-fallback.test.mjs` | §4.4 正反例；GA 文档区分状态/fallback/rationale |
| **PR-5 J8 接口交付** | J8（并入 33，与 TODO 33 PR 合并） | `src/flow-gates.ts`、`src/git.ts`、`src/service/dev.ts`、`src/gates.ts`、`src/types.ts`（Evidence gitHead/gitBranch）、`index.js` | 并入 TODO 33 测试（branch/clean/head 用例） | §4.14 用例通过；与 TODO 33 范围/哈希口径一致 |
| **PR-6 K1/K3 范围失效与可行性绑定** | 73、75 | `src/service/clarify.ts`、`src/gates.ts`、`src/flow-gates.ts`、`src/validation.ts`、`src/types.ts`、`src/constants.ts`、`src/service/common.ts` | `test/question-revision-invalidation.test.mjs`、`test/scope-feasibility-binding.test.mjs` | K12 场景 1、3 通过；legacy 不报错 |
| **PR-7 J4 历史** | 67 | `src/history.ts`、`src/store.ts`、`src/service/ga.ts`、`src/service/review.ts`、`src/service/clarify.ts`、`src/service/common.ts`、`src/gates.ts`、`src/change-impact.ts`（消费） | `test/history-monotonic.test.mjs`（完整）、`test/packet-change-classification.test.mjs`（CR 联动部分） | CR 后版本/轮次/ID 不复用；旧评审可查不阻塞；CR 失效按 `InvalidationPlan` 分域（wording 不失效下游；语义只失效受影响域）；PR-13A/B 未合入前保守 `conservative-full` |
| **PR-8 J9 损坏 state** | 70（J9） | `src/requirement-ids.ts`、`src/store.ts`、`src/service/create.ts`、`index.js` | `test/state-scan-ids.test.mjs`（完整） | K12/§4.6.2 用例；损坏 REQ-003 再建不覆盖 |
| **PR-9 J6 digest** | 69 | `src/service/review-input.ts`、`src/service/review.ts`、`src/service/ga.ts`、`src/types.ts`、`src/service/common.ts`、`roles.js` | `test/review-material-digest.test.mjs` | §4.5 正反例；GA 分析强制 digest |
| **PR-10 J7 原子提交** | 70（J7） | `src/service/clarify.ts`、`src/service/review.ts`、`src/flow-gates.ts`、`src/types.ts`、`src/constants.ts`、`src/service/common.ts` | `test/artifact-commit-atomicity.test.mjs` | §4.6.1 用例；`ERR-ART-020/021`；AGENTS 补偿 |
| **PR-11 K4 重复 REQ** | 76 | `src/validation.ts`、`src/design-registry.ts`（如需要）、`src/service/clarify.ts` | 扩展 `clarification-baseline.test.mjs` | K12 场景 4；registry.errors 合并且阻断 |
| **PR-12 K7 可行性** | 77（K7） | `src/validation.ts`、`src/constants.ts` | `test/feasibility-verdict.test.mjs`、扩展 `constraint-inheritance.test.mjs` | 否定句/空依据/条件完成标准正反例 |
| **PR-13A K2+K11a 语义模型与分类** | 74（2026-12-18 修订前半） | `src/packet-change.ts`、`src/clarification-packet.ts`（semanticHash/版本记录/`PacketChangeAssessment` 写入）、`src/service/clarify.ts`（recordClarificationPacket 调用 classification）、`src/service/ga.ts`（CR open 记录 `reportedImpact`/不再无条件全删）、`src/types.ts`、`src/constants.ts`、`src/change-impact.ts`（接入）、`index.js`（`req_packet_diff` 可选/`req_change` 返回） | `test/clarification-packet.test.mjs`（版本/semanticHash）、`test/packet-change-classification.test.mjs`、`test/change-impact-matrix.test.mjs` | 语义模型/字段级 diff/`PacketChangeClass`/`changedPaths`/受影响域正确；wording-format 不改 semanticHash；自报 wording 实为 semantic 自动升级；歧义/legacy 保守；与 CR 自报 impact 关系正确 |
| **PR-13B K2+K11b 失效矩阵与下游联动** | 74（2026-12-18 修订后半） | `src/change-impact.ts`（`applyChangeInvalidationPlan` 应用）、`src/clarification-packet.ts`、`src/service/clarify.ts`、`src/service/review.ts`、`src/service/ga.ts`、`src/service/review-input.ts`、`src/service/dev.ts`、`src/validation.ts`、`src/gates.ts`、`src/flow-gates.ts`、`src/service/common.ts`、`src/types.ts`、`roles.js`、`index.js` | `test/clarification-packet.test.mjs`、`test/packet-change-classification.test.mjs`、`test/change-impact-matrix.test.mjs`、扩展 `history-monotonic.test.mjs` | K12 场景 2；wording-format 不使设计/代码评审/测试计划/测试代码/验证证据失效；semantic 按域最小失效并与 CR/M1/91/60/83/OPT-08 同源；下游消费同 packetVersion/semanticHash；简易模式同语义 |
| **PR-14 K6+K10 语义/减重/质量** | 77（K6/K10） | `src/validation.ts`、`src/clarification-quality.ts`、`src/constants.ts`、`src/service/common.ts`、`roles.js`、`src/service/ga.ts` | 扩展 `clarification-angles.test.mjs`、`scope-bounding.test.mjs`、`simple-mode-*.test.mjs`；`test/clarification-quality.test.mjs` | K12 场景 6；数量门槛取消仅 v2；legacy 不变 |
| **PR-15 热修最小入口** | 71（J10/K9） | `src/hotfix.ts`、`src/gates.ts`、`src/constants.ts`、`src/store.ts`（如 nextHotfix 清理）、`src/service/dev.ts`、`src/validation.ts`、`src/service/common.ts`、`roles.js`、`index.js` | `test/hotfix-flow.test.mjs` | K12 场景 7；完整热修状态图；授权/hotfix-note 缺失拒绝 |
| **PR-16 J11 角色** | 72 | `roles.js`、`index.js`、`src/service/clarify.ts`、`src/service/dev.ts`、`src/gates.ts`、`src/types.ts`、`src/constants.ts`、`src/service/common.ts` | `test/role-autodrive.test.mjs`、`test/agents-guide-merge.test.mjs`、`test/defect-second-judgment.test.mjs` | 未知 preset fail-closed；预算；AGENTS 用户区；第二判断 |
| **PR-17 收尾** | 全部 | 夹具/文档/`docs/SPEC.md`/`README.md`/`MIGRATION.md`、`cordis.patch.yml` 重生成、可选 `spec/`（OPT-03） | 全量测试 + K12 7 场景端到端 + §7.3 场景 8（J1 结构化事实）与场景 9（K11 语义变化分类/最小失效） | `npm run check`（或等效 build+gen+test+typecheck）全绿；工作区干净；无旧“无条件全量失效/自报 NA”口径残留 |

### 7.3 端到端验收场景（必须全部覆盖）

**K12 的 7 个场景**（逐条对应测试）：

1. 冻结后新增并回答影响验收的问题，旧 scope/批准必须失效（PR-6；`test/question-revision-invalidation.test.mjs`）。
2. 答案只写 qa.md 未接入澄清包时禁止进入设计；no-impact 处置可放行（PR-13A/13B；`test/clarification-packet.test.mjs`）。
3. 冻结后 feasibility 改为 not_feasible 或修改 conditional 条件，必须阻断（PR-6；`test/scope-feasibility-binding.test.mjs`）。
4. 两张基线表出现重复 REQ-001，即使声明数等于去重数量也必须报错（PR-11；扩展 `clarification-baseline.test.mjs`）。
5. 回答 A 后改为 B，历史保留两次回答及回答人/确认凭证（PR-3；`test/question-model.test.mjs`）。
6. 缺技术栈、缺角度结论、缺逐角度不做项的新需求不能靠 warning 通过（PR-3+PR-14；`tech-stack-clarification`/`clarification-angles`/`simple-mode-*`）。
7. 热修没有 hotfix-note/授权时不能 `req_dev_start`（PR-15；`test/hotfix-flow.test.mjs`）。

**2026-12-18 修订新增验收场景（必须覆盖）**：

8. **J1 适用性由结构化事实派生**：无 UI/无契约/无前端资源 + H3 零适用已确认 → 相关可 NA 项凭当前结构化事实与引用依据允许 NA；评审人自报“非界面/不涉及”但结构化事实为 UI/有契约 → NA 拒绝；结构化事实变化（新增 UI/契约、H3 确认/失效）后同一 NA 自动变为不允许/允许；v2 事实来源缺失 → 阻断（不得静默 legacy）；旧需求显式标记 `legacy-markdown`（PR-2A+PR-2B；`test/applicability-facts.test.mjs`、`test/review-checklist-enforcement.test.mjs`）。
9. **K11 语义变化分类与最小失效**：纯措辞/格式 CR → 新 packetVersion/`packetHash`，`semanticHash` 不变，`changeClass:"wording-format"`，下游设计/代码评审/测试计划/测试代码/验证证据不失效、不重跑，CR close 回到变更前阶段；仅改验收标准 → 只失效受影响 TC/证据；改 NFR 适用性 → 只失效 NFR 记录/DFX 响应/计划 §3/§4/nfr 证据；改技术栈 → 设计/实现/构建/证据按矩阵；自报 wording 实为 semantic → 自动升级并触发 CR 重新评估；无法判定/legacy → 保守 full；与 91/60/83/M1/OPT-08 同一规则摘要（PR-13A+PR-13B；`test/packet-change-classification.test.mjs`、`test/change-impact-matrix.test.mjs`、`test/authors-say-wording.test.mjs` 可并入前者）。

**J13 四批对应的端到端入口**：

- J13-1（授权与交付绕过）：J1 全 NA/核心 NA 批准拒绝与结构化事实派生（PR-2A+PR-2B）、J2 确认链（插件发起的 Host UI 问答 + 插件签发一次性确认记录 / `lead-attested` 两档；无 `userQuestions`/无 answerer/非 live root 时高风险 fail-closed）、J5 GA 分析 fallback、J8 分支/脏树/HEAD、K12 场景 1/2/3/6，统一见 `test/applicability-facts`、`test/review-checklist-enforcement`、`test/confirmation-chain`、`test/ga-analysis-fallback`、TODO 33 测试、`test/question-revision-invalidation`、`test/clarification-packet`。
- J13-2（历史与状态）：CR 后版本/轮次/ID 单调（`test/history-monotonic`）、损坏 state 不覆盖（`test/state-scan-ids`）、A1/A2 锁/`blockedOn` 由 TODO 31 测试（并行）。
- J13-3（材料与并发）：材料 digest 复核（`test/review-material-digest`）、锁内复查/补偿（`test/artifact-commit-atomicity`）、I4 评审后变化（TODO 60 测试）。
- J13-4（流程与角色）：技术栈/补问（PR-3）、热修（`test/hotfix-flow`）、角色细节（`test/role-autodrive`、`test/agents-guide-merge`、`test/defect-second-judgment`）、K10/K6（PR-14）、packet 与语义变化预检/角色文案（PR-13A/13B、`req_packet_diff`）。

---

## 8. 测试计划与正反例

### 8.1 按条目正反例矩阵（摘要）

| 条目 | 正例（通过） | 反例（拒绝/阻断） | 错误码 |
|---|---|---|---|
| J1/65 | 全部 required pass + 具体证据；结构化事实证明不适用（无 UI/无契约/H3 零适用已确认等）且带理由+引用当前事实的 NA 通过；高风险零发现带反证；事实变化后适用性自动变化 | 全 NA 批准；核心项 NA；NA 无理由/未引用事实；**结构化事实为 UI/适用却自报 NA**；**自报事实/过期 factsDigest**；**v2 事实来源缺失/不可派生（不得静默 legacy）**；空/占位/不存在 ID 证据；高风险零发现无 counterEvidence；旧批准 required 非 pass | REV-050..057 |
| J2/66 | 插件工具经 `userQuestions.ask`（live root）取 UI 回答 → 插件签发一次性 `confirmationId` + 记录（问题/选项摘要、stateDigest、nonce、answeredAt、sessionID、callId、policyVersion）；记录被消费一次后失效；`lead-attested` 普通动作带“主控代录、非独立真人证明”标注；高风险带 GA 残余风险标注 | 客户端自填/伪造 `confirmationId`、重复使用/过期/问题或选项摘要或 state 版本/nonce 不匹配；`userQuestions` 缺失/无 answerer（`NO_PROVIDER`）/非 live root（`DELEGATED_CALLER`）/ask 抛错或超时下高风险仍放行或宣称真人确认；lead 模型代填答案；`requireHost` 无 UI 能力；确认人与目标错配/缺失 | CONF-001..007 |
| J3/66 | v2 技术栈章节含 Q/确认人/时间/确认记录；simple designer add→lead answer→更新设计 | v2 缺章/缺确认/无 Q 绑定/引用未答 Q/确认不匹配；standard designer 越权 add | CLAR-040..042 |
| J4/67 | CR 后版本/轮次/ID 递增，历史可查，active 选择正确 | 版本回 1；F/OBS 重用；旧 open 意见阻塞；旧 state 丢历史（迁移断言） | STORE-012（计数器回退） |
| J5/68 | analyst 失败 attempt+错误详情；空列表带 rationale+digest；GA 文档状态清晰 | lead 自述 fail 无尝试/无详情；空列表无理由；fallback 未标注；状态矛盾 | GA-001..004 |
| J6/69 | 取完材料后未变化提交；GA 分析 digest 匹配 | 材料/接受豁免/观察/已有改进项/qa 变化后提交；GA 分析跳过 digest | REV-060/062 |
| J7/70 | 锁内复查后提交；写失败回滚/重提修复；AGENTS 冲突显式覆盖 | 等待期间 CR/stage 变化；文件与注册不一致；AGENTS 人工修改被静默覆盖 | ART-020/021/022 |
| J9/70 | 目录名/序列分配不复用；损坏目录显式列出不覆盖 | 损坏 REQ-003 被跳过再分配 REQ-003；list/status 静默忽略；目录已存在覆盖 | STORE-010/011/012 |
| J10+K9/71 | 热修经 hotfix-note+授权后 dev_start；testing→ga_analysis→ga | 缺 hotfix-note/授权/回滚/复现 TC；旧 testing→design_p1 路径 | HOT-001/002 |
| J11/72 | 已知 preset/显式 leadPresets；阶段预算内续跑；AGENTS 用户区保留；blocker 第二判断 | 未知 preset 获 lead 权限；总预算绕过；人工修改覆盖；blocker 无第二判断 | ROLE-001、DEF-020/021、ART-022 |
| K1/73 | 更新澄清件/处置 no-impact 后重新冻结通过 | 冻结后语义 add/answer 未处置；时间戳推断；旧评审继续有效 | CLAR-050/051 |
| K2+K11/74 | 问题全部处置并编译进 packet；下游消费同版本/semanticHash；任何组成变化产生新版本（含新 packetHash）；wording-format 只 audit-only、不使下游失效；semantic 按域最小失效并给出清单；自报 wording 实为 semantic 自动升级；歧义/legacy 保守 full；与 CR/M1/91/60/83/OPT-08 同一分类事实源 | 答案只留 qa.md；未处置冻结；下游用旧 packetVersion/semanticHash；semantic 变化后受影响域不失效；自报 wording 绕过语义变化；AI 自行降级/伪造 assessment；无法判定不保守；CR/M1/91/60/83/OPT-08 出现第二套判断 | CLAR-060/061/064/065/066/067 |
| K3/75 | scope 三 hash 匹配；条件变化重新接受 | feasibility 改 not_feasible/条件变；中途重交 feasibility 旧 scope 有效 | CLAR-062/063 |
| K4/76 | 唯一 REQ 跨多表合并；registry 合法 | 同表/跨表重复 REQ；声明数=去重数仍重复；registry.errors 被忽略 | CLAR-076/077 |
| K6/K7/K10/77 | v2 风险派生：相关维度有内容、无关给理由、可行性枚举+正文、零适用按 H3 | 缺角度行/无结论/不做项缺行/占位；否定句误判；空依据/风险；相关维度占位；作者推导无评审接受 | CLAR-040/071..078 |
| J8/33 | 需求分支 + 干净树 + HEAD 与证据一致；dirty 跑测试允许 | 错分支运行/交付；dirty 交付；HEAD/证据不一致 | GIT-010/011 |

### 8.2 既有测试与夹具影响（迁移策略）

- 共享夹具优先：`test/fixtures.mjs`（`feasibilityMd`、clarification/simple-design 构造）、`test/gate-fixtures.mjs` 增加 v2 兼容的最小内容（技术栈确认字段、14 角度+逐角度不做项、验收语义来源列、可行性枚举/依据/风险正文、hotfix-note 7 节、检查项证据引用格式）。测试中直接调用纯校验器（`validateClarification(md)` 等）默认 legacy，旧断言（章节缺失文案、NFR 数量、角度 warning 等）保持不变；走 `createRequirement`/`validateArtifact(kind, content, state)` 的新需求路径为 v2，相关夹具按 v2 更新或显式把 state 标 `workflowVersion: 1` 做 legacy 断言。
- 需要逐文件同步的测试（按区域列举，不等于全部）：`lifecycle.test.mjs`（澄清/可行性/评审清单证据/GA 分析 rationale）、`isolation.test.mjs`（空列表提交需 rationale、材料 digest）、`scope-bounding.test.mjs`、`acceptance-semantics.test.mjs`、`tech-stack-clarification.test.mjs`、`clarification-angles.test.mjs`、`clarification-baseline.test.mjs`、`constraint-inheritance.test.mjs`、`simple-mode-handoff/minor/p0.test.mjs`、`test-design-framework.test.mjs`（`normalizeChecklist` 3 参/元数据）、`change-extension.test.mjs`（CR 历史/评审 superseded）、`rules.test.mjs`/`plugin.test.mjs`（banner/工具 schema/预设）、`design-coverage-gate.test.mjs`（gaAnalysis 手工状态与 GA 文档）、`gate-fixtures.mjs` 及 `ui-smoke-gate`/`design-implementation-reconcile`/`build-toolchain-*` 的夹具（若经 `createRequirementState` 新需求则补 v2 字段）。
- 保留 legacy 断言：每个校验器测试文件保留至少一条“旧 4 列表/旧 NFR 数量/旧评审无新字段”兼容断言，证明旧需求不被破坏。
- **2026-12-18 r3 确认链夹具（依据 host-capability-probe）**：`test/fixtures.mjs` 增加 `userQuestionsStub({answers?, mode?: "ok"|"no-provider"|"delegated-caller"|"throw"|"timeout", agentKind?})`（stub `ask({questions, agent, signal, wait})`，`ok` 时仅当 `agent` 为 stub 标记的 live root 返回 `{answers:[{id,selected,custom?}]}`；`no-provider` 抛 `NO_PROVIDER`、`delegated-caller` 抛 `DELEGATED_CALLER`）；`test/confirmation-chain.test.mjs` 覆盖：正常 ask→记录→消费；`ask` 返回后 `confirmationId` 由插件签发且唯一；改问题/选项/state 版本/nonce/过期/重复使用 → `ERR-CONF-002`；客户端传 `confirmationId` 无对应记录 → `ERR-CONF-002`；lead 代填 answer/confirmedBy 不生效；高风险动作在 `no-provider`/`delegated-caller`/`throw` 下 fail-closed（`ERR-CONF-003`/`ERR-CONF-007`）；普通动作可 `lead-attested` 兜底且展示标注；`requireHost=true` 时全部拒绝（`ERR-CONF-004`）；GA 文档/评审材料展示 `confirmationId` 摘要与“Host 中介 UI 回答、身份未验证”脚注、高风险 `lead-attested` 进入残余风险；与隔离 design-isolation assignment 的“不发起确认/提问”断言（`req_escalate`/`req_question` 被 guard 拒绝，见 `test-design-isolation` 测试）。
- **2026-12-18 修订新增夹具/测试**：`test/fixtures.mjs` 增加 `applicabilityFactsFixture(overrides)`（结构化状态/结构化 payload/结构化事实摘要；仅通过结构化来源构造，**不提供从正文关键词/自述推导的夹具**）与 `packetWithoutSemanticChange`/`packetWithSemanticChange(domains)`；新增 `test/applicability-facts.test.mjs`、`test/packet-change-classification.test.mjs`、`test/change-impact-matrix.test.mjs`；扩展 `test/review-checklist-enforcement.test.mjs`（`normalizeChecklist` 增加 facts、锁内重算、`ERR-REV-055..057`）、`test/history-monotonic.test.mjs`（CR 分域失效/wording CR resumeStage）、`test/change-extension.test.mjs`（CR `reportedImpact`/`effectiveImpact`/`packetChange`）、`test/test-design-framework.test.mjs`（`normalizeChecklist` 调用签名/元数据）、`test/isolation.test.mjs`（材料/状态展示 semanticHash/变更分类）、`test/plugin.test.mjs`（`req_packet_diff`/schema/描述），并保留 legacy 无结构化事实/语义模型的告警与保守断言。

### 8.3 验证命令（仅列，不在本设计执行）

- `npm run build`、`npm run gen:patch`（或 `node scripts/gen-patch.mjs`）、`npm test` / `npm run check`（以仓库实际脚本为准）。
- 新增/修改测试文件见各 PR 卡片与 §7.3。

---

## 9. 折中方案、风险与边界条件

### 9.1 折中与边界条件

1. **J2 确认链基于 Host `userQuestions.ask`（不是不存在的确认凭证 API）**：依据 `docs/2026-12-18-host-capability-probe.md`，`ask_user_question` 无 `confirmationId`/`answerId`/签名、Host 无回答者身份认证；但插件工具可在 `execute` 内调用 `userQuestions.ask`（live root Agent、阻塞式）拿到真实 UI 回答，由插件签发一次性 `confirmationId` 并记录摘要/state 版本/nonce/答案/时间/会话/callId。处理：高风险动作（范围确认、真人裁决/豁免、热修授权、策略降档、缺陷第二判断）必须走插件 `ask` + `ConfirmationRecord`；`userQuestions` 缺失/无 answerer/非 live root/ask 失败时，`requireHost=true` 或高风险动作 **fail-closed**（`ERR-CONF-004`/`ERR-CONF-007`/`ERR-CONF-003`），普通动作可 `lead-attested` 兜底并显式标注“主控代录、非独立真人证明”；历史 `lead-attested` 高风险项不得改写为强确认，进入 GA 残余风险。**边界**：`host-ui-answered` 只证明“插件经 Host 向当前会话的已连接 UI 发问并拿到回答”，**不证明**回答者是否需求提出人本人、不证明“屏幕对面是人”；不依赖、不虚构 Host 的 verify/签发 API；`leadSessionID` 永不作为授权凭证；未来 Host 若提供签发 `confirmationId`/`answerId` + 持久化/verify + 用户主体认证可作为可选增强。
2. **J11 lead 权限收紧与历史配置**：`mountAllSessions=true` 的旧意图是“普通主会话可发起需求”。直接 fail-closed 可能让依赖该开关的部署无法启动需求；折中是提供显式 `leadPresets` 配置（operator 把主会话 preset 列入即可），未知 preset 永不自动成为 lead；`mountAllSessions` 保留但不扩权，并在 doctor/日志提示迁移。**边界**：`requirement-lead` 始终可用；不能由 AI/主控工具修改 `leadPresets`。
3. **K10 减重与既有测试兼容**：不删除 legacy 规则/不断言；所有取消数量门槛的新规则只在 v2 生效；NFR 数量门槛的移除依赖 TODO 50（H3）落地，若 H3 未落地则 v2 暂保留旧 NFR 数量规则（避免“零适用+旧规则”空窗）；为减少夹具爆炸，v2 严格规则通过共享夹具 builder 统一更新，纯校验器直调默认 legacy。**边界**：v2 仍要求 ANG 14 行、逐角度不做项 14 行、验收来源、技术栈确认、可行性正文；这些是语义必需，不是数量凑数；相关维度必须展开，无关维度一句理由即可。
4. **J10 热修语义二选一**：选择取消 `testing→design_p1` 绕行；代价是热修不再有“事后补设计”文档（`hotfix-note` 承担最小记录）；若产品后续要求事后审计，另立可选流程，不在状态机硬编码。**边界**：热修仍走完整 `code_review → test_design → test_code_review → testing → ga_analysis → ga`（仅合并/跳过澄清与两阶段设计）；热修 CR 回到 clarifying（不保留捷径），避免 CR 绕过评审。
5. **J7 写入原子性**：Node 文件系统与 `withState` 的保存顺序无法做到真正的跨文件事务；折中是“锁内校验 + 写入顺序 + 失败回滚 + 下次门禁检测 `ERR-ART-020` 恢复”，不引入 WAL/事务日志新子系统（避免与 OPT-05 复杂化）。**边界**：`state.json` 保存失败时文件可能已新于 state，必须由 `ERR-ART-020` 显式暴露并要求重提，不静默认为已注册。
6. **J6 材料 digest 与成本**：提交时重建材料 + `sha256` 在材料较大时有成本，但只在提交时执行（读取材料分页不重建旧 digest），且可用 OPT-09 缓存；材料变化后必须重取，不提供“忽略材料变化强制提交”开关（避免绕过）。
7. **K1 失效粒度**：所有阻塞问题的 add/answer/改答都触发 scope 失效（保守），不尝试自动判断“是否影响语义”（避免误放行）；退出路径是“更新澄清件重新冻结”或“处置 no-impact（理由+确认）”。非阻塞问题（`blocking:false`）不触发范围失效，但记录 revision；如作者把非阻塞问题答案接入验收，需主动更新澄清件。**2026-12-18 修订**：K1 在 scope 层保持保守（阻塞问题需重新冻结），**下游交付件/评审/证据的失效集合**在重新冻结产生新 packet 时交给 K11 `PacketChangeAssessment`/`InvalidationPlan`（§4.10.4）按域最小化；`questions` 域按落点映射，`no-impact` 处置不得被误判为全量失效；facts/模型缺失或歧义仍保守。**边界**：不基于 `answeredAt`/时间推断语义影响。
8. **J1 证据引用与旧测试**：严格证据引用只在 v2；legacy 保留修复后的旧正则（去裸 `md`）；反证说明只对高风险项且仅 v2，避免所有评审负担过重。
9. **J4 历史 append-only 的存储增长**：历史记录随 CR/返工累积；与 OPT-05 events 归档类似，可在后续按 `state.artifactHistory`/reviews 归档策略处理（本设计不新增归档，只要求不删除；文件大小风险列入 §9.2）。
10. **K11 packet 与 OPT-01/来源绑定**：packet 从 Markdown 解析的字段与 OPT-01 结构化 payload 可能双写；遵循 OPT-01 F4 原则——有 payload 时以 payload 为语义模型并深比较；packet 与 payload/Markdown 不一致报 `ERR-ART-006/061`；不新造第二套事实源。
11. **J1 适用性事实与“可 NA”的边界（2026-12-18 修订）**：折中在于“无结构化事实时宁可 required 也不猜”——无显式 `界面类需求` 声明且无 UI 结构时 `uiRequirement.applicableKnown=false`，相关项按 required 处理；H3/OPT-01/L10/91 未落地时对应 fact 为 `unknown`（required）。**边界**：不做从 Markdown 关键词/评审人自述推导适用性；legacy 旧需求显式标记 `legacy-markdown` 并 warning；新需求 v2 来源缺失直接 `ERR-REV-055` 阻断；事实来源缺失不等于“全部 required 就能 NA 通过”，required 项仍须 pass 且有可核查证据；`ApplicabilityFacts` 只做“能否 NA”判定，不替代评审对实质内容的检查。
12. **K11 语义变化分类的边界（2026-12-18 修订）**：折中在于“纯表述不返工、语义变化按域最小化，但判定必须确定性且可审计”——规范化 canonical 语义模型（字段级）作为唯一 diff 依据；任何语义字段的值变化（包括验收标准/REQ 描述的文字改动）默认 semantic，只有表述层（标题/编号/排版/说明性文字等不进入机器模型的内容）才 wording-format；歧义/legacy/模型缺失一律保守 semantic/conservative-full。**边界**：作者/主控自报 wording 不采信（自动升级）；AI 不得降级；只有评审人/真人结构化确认才能对具体项降级；semantic 域最小集不牺牲安全边界（范围/验收/契约/技术栈/NFR 适用性默认按域保守）；不改变“组成字段变化 → 新 packetVersion/归档/替代链”，也不使 J4 历史删除。

### 9.2 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| Host `userQuestions` 不可用/无 answerer/仅子代理或 headless 调用（`NO_PROVIDER`/`DELEGATED_CALLER`）导致无法发起 UI 问答 | 高风险动作被阻断（fail-closed）或普通动作只能 `lead-attested`，用户体验受影响 | 插件在工具 `execute` 内用 live root Agent 发起；`probe` 探测并给出可操作错误（`ERR-CONF-007`/`ERR-CONF-004`）；高风险 fail-closed，普通动作显式 `lead-attested` 兜底并进入 GA 残余风险；文档如实标注“Host 中介 UI 回答≠身份证明”；把 Host 签发/verify/用户认证接口列为可选增强 |
| 确认链被误实现为“依赖 Host 签发 confirmationId/verify API”或“lead 代填答案” | 在真实 Host 上不可运行，或把主控代录包装成真人确认 | 明确插件自签发一次性 `confirmationId` 与记录结构（问题/选项摘要、stateDigest、nonce、answeredAt、sessionID、callId、policyVersion）；lead 只能触发工具不能签发/代填；`consumeConfirmation` 校验存在/未用/未过期/摘要/state 版本；测试覆盖伪造/复用/过期/摘要不符与 `userQuestions` 缺失 |
| v2 严格规则导致大量既有夹具失败 | 实施 PR 反复修夹具、回归时间长 | 共享 fixture builder + 纯校验器默认 legacy + 每个 PR 只更新相关文件；legacy 兼容断言保留 |
| 材料 digest 重建导致评审人频繁重取 | 评审体验变差 | 只在提交时校验；材料变化提示明确；评审材料头部展示版本；与评审材料缓存/OPT-09 协同 |
| append-only 历史导致 state.json/展示膨胀 | 读取/展示变慢 | 展示只列活动+历史计数/按需展开；未来归档策略（不在本设计）；OPT-05 归档/分页可复用 |
| packet 与 Markdown/payload 双事实源 | 评审读文本、门禁读 packet 分叉 | 遵循 OPT-01 语义深比较；packet 仅从冻结文本/payload 确定性编译；`ERR-ART-006/061`；测试覆盖“同 ID 不同语义” |
| 热修取消补设计后缺少设计记录 | 事后审计弱 | `hotfix-note` 承载最小问题/根因/影响/复现/授权/回滚/验证；执行/测试/评审记录保留；未来可选审计流程另行设计 |
| 未知 preset fail-closed 导致部分部署无法创建需求 | 启动失败 | 显式 `leadPresets` 配置 + doctor/日志提示 + README；`requirement-lead` 默认可用 |
| 复核者用旧工具 schema（无新参数） | 新规则被绕过（如 fail 无错误详情） | 服务端强制校验不依赖 schema；旧调用缺参数按规则拒绝并给出错误码/修复提示 |
| 锁内重算校验变慢 | 状态锁持有时间增加 | 校验均为纯内存/小文件解析（不执行命令）；长命令仍移出锁由 TODO 32/B2 处理；OPT-09 缓存可加速（facts/语义模型/规则摘要进缓存 key） |
| J1 适用性事实来源缺失/误判导致 NA 被滥用或过度 required | 要么放行错误 NA，要么无谓增加评审负担 | 只消费结构化单一来源；缺失/未知一律 required（fail-closed）；`factsDigest` 绑定当前产物；锁内重算（不信自报）；无 UI/无契约/H3 零适用等正反例测试；事实来源与 OPT-01/L10/91/H3 对齐，未落地标 unknown 并显式提示 |
| K11 语义变化分类误判（把 semantic 当 wording 导致该失效未失效，或反之导致过度返工） | 质量风险或效率回退 | 结构化字段级 diff（非 hash/非自报/非关键词）；语义字段任何值变化默认 semantic；歧义/legacy 保守 conservative-full；作者/AI 不得降级，人工确认留痕；`changeImpactRulesDigest` 与 91/60/83/M1/OPT-08 单一事实源；正反例和一致性测试 |
| 语义变化只做局部失效但下游仍依赖未列入的项 | 旧交付件/证据被错误复用 | 矩阵保守并集 + REQ/TC/域映射；无法确定局部影响 → conservative-full；`ERR-CLAR-067` 检查与其它机制不一致；M1 证据复用须显式登记依据与覆盖条目（不得开发自批）；历史只追加可审计 |

---

## 10. 与其他设计/不做项的关系

### 10.1 关系表（固定映射再次确认）

| 本设计 | TODO | 主实现 PR | 关联设计 |
|---|---|---|---|
| J1 | 65 | PR-2A（结构化事实来源）+ PR-2B（门禁） | A5.1（TODO 41 复用 `review-evidence.ts`；不另写正则）；OPT-01 payload、design-registry/L10 DesignGraph、H3 `nfrApplicability`、`ui-design`/`smoke`、TODO 91 文件分类（事实来源）；K11 packet 语义模型 |
| J2+J3+K5+K8 | 66 | PR-3 | OPT-12 信任边界/脱敏；NFR H3 `nfrPriorityConfirmed`；J8/J10 确认字段复用 |
| J4 | 67 | PR-7 | OPT-05 迁移/归档；M1 Evidence designRevision（引用 packetVersion） |
| J5+J11-analyst | 68 | PR-4 | J6 材料 digest；H3/证据设计无冲突 |
| J6 | 69 | PR-9 | TODO 42 分页校验复用；I4（TODO 60）独立但接口衔接 |
| J7+J9 | 70 | PR-10/PR-8 | TODO 23/31 锁（不重复）；OPT-05 迁移 |
| J10+K9 | 71 | PR-15 | TODO 33 分支/交付检查；确认链（J2） |
| J11 | 72 | PR-16 | E2（TODO 33）/J1/J6/J5；M/L 文档（L6/L2） |
| K1 | 73 | PR-6 | packet（K11）与 J6 材料 digest |
| K2+K11 | 74 | PR-13A（语义模型/分类）+ PR-13B（失效矩阵/下游联动） | OPT-01 `semanticModel`/`diffArtifactSemantics`；J4 CR append-only；F5–F8（缺陷/批次/报告语义变化同源）；OPT-08 批次；M1（TODO 83）；TODO 91 ChangeClass/槽位；TODO 60 `staleReviewBlockers`；OPT-09 规则摘要；K3/K5/K8 |
| K3 | 75 | PR-6 | K11 packet hash；H3 条件接受 |
| K4 | 76 | PR-11 | TODO 8 多表解析；E3（TODO 34 `/designDeclaredFiles` 吞错） |
| K6+K7+K10 | 77 | PR-12/PR-14 | TODO 50（H3）16 类/零适用；IMP-0046 质量复查；L2/L6 |
| J8 | 并入 33 | PR-5 | TODO 33（范围/哈希/工作区）；Evidence v2 `dirty`；M5 指纹 |
| J12 | 保持 | 不改 | — |
| J13/K12 | 路线图 | 本设计 §7 | H9/I10 路线图（nfr-test-evidence-design §5）并行协调 |

### 10.2 不做项（明确边界）

- 不做真实身份认证/密码学签名；不验证“屏幕对面是人”，也不证明“回答者=需求提出人”；只区分“插件经 Host `userQuestions.ask` 取得的中介 UI 回答（`host-ui-answered`，`confirmationId` 由插件签发）”“主控代录（`lead-attested`）”并显式标注；不依赖不存在的 Host 确认 verify API（Host 若未来提供签发/verify/主体认证作为可选增强）。
- 不做跨文件事务/WAL；不引入新的锁子系统（复用 `withState`/OPT-05）。
- 不恢复已物理删除的历史评审/旧交付件（迁移前已丢失的不补造）。
- 不强制所有需求启用 `requireHost`；不强制所有角色/问题使用结构化选项（仅固定问题如技术栈）。
- 不重做 H3、I5、H/I 证据设计、L/M 设计、OPT-01～12；不修改 TODO/third-review-todo；不改设计文档、源码、测试、lib；不运行测试/不提交 git。
- 不在本设计中新增检查项编号（除非 OPT-03/既有编号已用尽；新增规则复用现有 CL/P1/P2/SM/CR/TR/TS 文案与元数据）。
- **不做第二套适用性判断**：不从 Markdown 关键词/评审人/作者自述推导 J1 的 NA 适用性；不做“评审人说可 NA 就可 NA”的旁路；不新增独立 AI 可改的 J1 事实开关（随 workflowVersion v2 强制，legacy 仅旧需求显式标记）。
- **不做第二套变更分类**：不以 `packetHash`/原文 hash 单独判断语义变化，不以作者/主控自报 `impact` 或评审自由文本决定失效；不新增独立 AI 可改的语义分类开关；不改变“组成字段变化 → 新 packetVersion/旧版本归档/替代链”，也不在语义分类中恢复已物理删除的历史（J4 不变）。

---

## 11. 结论

本设计把第三轮评审 §J/§K 中尚未落盘的条目映射为 TODO 65～77（J8 并入 33、J12 保持、J13/K12 进路线图），并先定义了五个复用基础：确认链（插件经 Host `userQuestions.ask` 取得中介 UI 回答并由插件签发一次性确认记录 / `lead-attested` 两档显式信任边界）、Question v2 与问题修订、版本化 ClarificationPacket、append-only 历史与单调 ID、评审证据引用。**2026-12-18 按用户最新评审修订**：J1 的 required/NA 适用性必须先建立结构化事实来源（`src/applicability-facts.ts`；PR-2A 先于 PR-2B，事实来源未落地前 J1 不单独上线）；K11 增加语义变化分类（`PacketChangeClass` + `src/packet-change.ts`/`src/change-impact.ts`），以结构化 packet 语义模型差异替代“任何变化全链失效”，wording-format 只做版本/审计、不使下游失效，semantic 按域/失效矩阵最小化，并与 CR/J4、F5–F8、OPT-08、M1、TODO 91、TODO 60、TODO 83 共用同一变更分类事实源；I5 引用按最新评审为既有 `req-tester` 的隔离 assignment（不引用已废弃的 `req-test-designer`）。**2026-12-18 依据 `docs/2026-12-18-host-capability-probe.md` 修订 J2**：删除不存在的 Host `confirmationId`/verify 依赖，改为插件工具调用 `userQuestions.ask`（live root、阻塞式）取真实 UI 回答、插件自签发一次性 `confirmationId` 并记录完整摘要/state 版本/nonce；无 `userQuestions`/无 answerer/非 live root 时 `requireHost` 与高风险动作 fail-closed，普通动作可 `lead-attested` 兜底且显式标注、高风险不得宣称强身份并进入 GA 残余风险；隔离测试设计 assignment 不发起确认/提问（由 lead 作为 live root 完成后投递材料）；最小 Host 接口仅作为未来增强。逐条目给出可开工的接口/字段/函数/错误码/门禁/模板/清单/角色/PR 拆分/正反例/迁移策略；对 J2 Host 能力、J11 权限、J10 热修语义、K10 减重与测试兼容均写明折中与边界。实施时按 §7 的 P0～P6 顺序与 PR-1～PR-17（含 PR-2A/PR-2B、PR-13A/PR-13B）推进，K12 的 7 个场景、新增 J1/K11 场景与 J13 的四批验收在 §7.3 逐条落地。本文件仅新增/修订设计文档，未改动其他文件、未运行测试、未提交 git。
