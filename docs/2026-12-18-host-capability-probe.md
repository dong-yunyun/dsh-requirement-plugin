# DSH Host 能力核查简报（I5 隔离 assignment / J2 真人确认链）

- 2026-12-18。对象：本机 `D:\dsh\resources\app.asar`（Desktop 0.3.0-rc.2，见 `D:\dsh\resources\runtime\primary-runtime\runtime.json`）；profile 为 `C:\Users\PC\.dsh\profiles\desktop`。
- 方法：app.asar 是 Electron asar 归档，不是目录；用 Node 解析其头 JSON，抽出 `@deepseek-ai/*` 的 `src/*.ts` 与 README 审阅。未访问 GUI、未做运行时注入。以下 `@deepseek-ai/...` 路径均位于 asar 内 `dsh/node_modules/@deepseek-ai/...`，行号为抽取源码/README 行号。

## 1. I5：隔离 assignment

**结论：部分支持。** 有官方 per-agent 工具收口，可执行并可校验；但没有 Host 原生 assignment 策略服务，也没有读隔离/只读 workspace。

### 可用机制

- `agent.ctx.tools.restrict({allow, deny})`：只屏蔽该 Agent 从父/全局继承的工具；`allow` 必须是继承工具名，mask 取交集，dispose 解除（`@deepseek-ai/dsh-tools/src/index.ts:263-296`，`contracts.ts:497-507`）。`visible()`/`registered()` 在解析 scope 链时应用屏蔽（`index.ts:305-321,347-361`），模型 schema 隐藏，调用在执行层失败。
- `agent.ctx.tools.guard(fn)`：位于 `tools/pre-execute` 之后的单调拒绝，不能把拒绝改回允许（`index.ts:583-600`，`events.ts:8-49`，`contracts.ts:509-525`）。`tools/pre-execute`/`post-execute`/`result` 都是 scope-filtered 事件。
- **注意**：`restrict` 不影响 scope 自身注册的插件工具（`contracts.ts:497-500`，`index.ts:314-319`）；插件自己的 `req_*` 白名单须另加 guard，否则它们仍可见可调。
- 插件已有挂载点：现通过 `agent.ctx` 注册工具并监听 `agent/created`/`agent-preset/selected`（`D:\codetest\dsh-requirement-plugin\index.js:1473-1491,1505-1549`）。`agent/created` 是 Agent 发布流程中的 serial 事件；subagent 在 setup→enter→announce 之后才提交初始 prompt（`@deepseek-ai/dsh-agent-loop/src/index.ts:397-410`，`dsh-agent/src/index.ts:619-641`，`dsh-subagent/src/manager.ts:396-432`），故新建 `requirement-tester` 可在首步前收口。若插件自建 Agent，`CreateAgentOptions.setup` 也明确允许在发布前 `restrict()`（`dsh-agent/src/index.ts:113-132`）。
- 校验：`ctx.tools.getAll(agent)`（Agent 是 scope key，`dsh-scope/src/index.ts:15`）返回实际可见工具，AgentLoop 每步据此声明工具（`dsh-tools/README.md:82-87`）。

### 缺口

- **无 Host 原生 assignment 对象/API**（无 `openAssignment/verifyAssignment/closeAssignment`、无 Host 签发策略摘要）。
- **subagent 无 per-call toolFilter**：`SubagentStartRequest` 只有 `cwd`、`agentPreset` 等（`dsh-subagent/src/types.ts:152-199`）；`tool-subagent` 配置含 `toolFilter`/`persona` 会报迁移错误（`dsh-tool-subagent/src/index.ts:153-157`）；`toolFilter` 只用于历史 descriptor 冷恢复（`dsh-subagent/src/child-agent.ts:146-154,200-214`，`manager.ts:1468-1481`）。
- **preset 不能按 assignment 参数化或对运行中 Agent 切换**：preset 是静态插件列表（`dsh-agent-preset/README.md:40-48`）；`select` 在 turn 已开始或已记录 preset 已启动时抛 `agent-preset/locked`（`dsh-agent-preset-registry/src/index.ts:403-422`，README:60-62）。新增隔离 preset 技术上可行，但 I5 设计禁止新增 preset。
- **无读隔离**：sandbox 的 `read-only/workspace-write/danger-full-access` 只约束文件写效果（`dsh-sandbox/README.md:56-62,179`，`dsh-sandbox-policy/README.md:162`）；`read` 不传 policy，因为没有任何模式限制读取（`dsh-tool-fs/README.md:84`，`dsh-tool-fs/src/read.ts:161-181`）；Windows ACL 也只限制写/删、不限制读（`dsh-sandbox-windows-acl/README.md:125`）。`cwd` 只影响相对路径与写边界，不能阻止 `read`/`pwsh` 访问真实 `codeDir`。机制 B（隔离沙箱 workspace）不成立。
- 子代理不继承父级限制（`dsh-subagent-spawn-in-process/README.md:84`）；`agent-instructions` 通过 durable `user/message` 注入 AGENTS.md（`dsh-agent-instructions/README.md:90`，`src/state.ts:47`），skill catalog 等独立 section/消息也不随工具受限消失（`dsh-tools/README.md:210`）。Host 无按 Agent 卸载 preset 子插件的 API；可在 `agent.ctx` 注册 `agent/pre-step` waterfall 过滤这些消息（`dsh-agent/src/runtime-types.ts:349-351`），需另行实现验证。

### I5 落地建议与最小接口

- **不改 Host 的推荐落地**：对 `requirement-tester` 在 `design-isolation` 阶段（`agent/created`/preset 选中/恢复，以及 `open_design_assignment` 时对已存活 tester）调用 `agent.ctx.tools.restrict({allow:['todo']})` 隐藏继承的 `read/read_image/write/edit/glob/grep/pwsh/bash/jobs/ask_user_question/...`；再加 `agent.ctx.tools.guard` 只允许 `todo`、`req_test_basis`、`req_artifact`（服务层再限定 `kind=test-plan`）。保存 disposer，冻结/关闭时释放；`req_test_basis`/`req_artifact` 时用 `ctx.tools.getAll(agent)`、live `ctx.agents.get(sessionID)`、preset 与绑定 session 重算校验，策略未生效或可见集不符即 fail-closed（`ERR-TEST-034`）；用新会话并记录 `toolPolicy` 快照/摘要。若要求绝对无实现提示，再过滤 `agent-instructions` 消息。
- 这是 Host 工具注册表层的真实拒绝，不是 prompt 隔离；但属**插件施加的 Host 工具层策略**，不是 Host 独立签发的 assignment 证明。若评审坚持独立证明，最小 Host 接口：在 `SubagentStartRequest`/`subagent` 增加 `toolFilter` 或 `assignmentToolPolicy` 并在子 scope 首步前应用；或提供 `open/verify/close`，`verify` 返回 `{boundSessionID,enforced,kind,policyDigest}`。若走沙箱路线，Host 还必须把 **read** 纳入策略（只读隔离根、禁 shell/网络/子代理）并支持按 Agent 关闭 `agent-instructions`/skill catalog。

## 2. J2：真人确认令牌/用户问答可信链

**结论：部分支持。** 没有不可伪造的 `confirmationId`/用户身份证明，但插件可发起真实 UI 问答并取得真人回答，足以形成强于 lead-attested 的确认记录。

- `ask_user_question` 参数为 `questions[]`，返回 `{answers:[{id, selected:[], custom?}]}`；**没有 confirmationId/answerId/签名**（`@deepseek-ai/dsh-tool-ask-user/src/index.ts:39-121`，输出 schema :78-99，execute :100-118）。timed 模式另有 `{pending:true, callId}`，`callId` 是工具调用 id（`src/timed.ts:196-209`）。`userQuestions` 投影只覆盖 timed 调用（README:155、:40）；阻塞式调用不留问答投影事件。
- `userQuestions` 答案与请求均无身份/凭证字段（`dsh-user-questions/src/types.ts:72-86,146-163`）。`ask()` 带 `agent` 时必须为精确 live **root** Agent；子代理 origin 被 `DELEGATED_CALLER` 拒绝（`dsh-user-questions/src/index.ts:137-150,315-391`，README:33-35）。答案经 `user-questions/request` waterfall 返回（`index.ts:368-380`）；`answer` Remote 只处理已 `continued` 的 timed 问题（`index.ts:187-232`）。Host 不校验回答者是否需求提出人；只代表当前 Session 的已连接 UI 客户端。
- **推荐确认路径**：插件工具在 `execute(args, exec)` 内取 `ctx.get('userQuestions')`，调用 `ask({questions, agent: exec.agent, signal: exec.signal, wait:{callId: exec.callId}})`；`plan-mode` 的 `exit_plan_mode` 已用同方式发起 `plan-review`（`@deepseek-ai/dsh-plan-mode/src/index.ts:346-371`）；Web 统一监听 `user-questions/request` 回传答案（`dsh-client-ui-user-questions/src/client/index.ts:410-411`，README:28-32）。问题由插件从可信 state 生成（需求 ID、待确认项/动作、state 版本/hash、一次性 nonce、明确 Approve/Reject 标签），答案由 UI 返回插件代码；lead 模型无法调用 Host 服务或代填答案。若 `userQuestions` 缺失、无 answerer（headless 返回 `NO_PROVIDER`）或调用者不是 live root Agent，必须 fail-closed。
- **信任标注**：这是“Host 中介的 UI 回答”，不是“回答者=需求提出人”的身份证明。插件自生成 `confirmationId`，记录 `requirementId`、`item/action`、问题/选项摘要哈希、state digest、答案、`answeredAt`、`sessionID`、`callId`、策略版本；消费时校验 ID 存在、未用、未过期、问题摘要与 nonce/当前 state 版本一致。`confirmationId` 由插件签发，Host 不提供；lead 只能通过调用确认工具触发 `ask`，不能凭空生成有效记录。
- **次选**：插件观察 lead 调用 `ask_user_question` 的 `tools/result`/`session/event`，抓取实际 question 与 answer，与期望问题摘要比对后入库；弱点为 lead 控制措辞。**不建议**用 `dsh-user-approval` 作通用确认：它有 Host 签发 `ApprovalRequestId` 与持久 `approval/asked`/`approval/decided`（`dsh-user-approval/src/types.ts:13-58`，`src/index.ts:243-261`），但只表达 allowed-once/rejected 权限语义、需要 open turn，且 `never` 策略（danger-full-access、子代理）直接拒绝。
- **可用审计 hook**：`ctx.on('tools/result', (exec,result)=>...)`（未加 scope 标签的 listener 收所有 Agent；`exec` 含 `callId/name/arguments/agent`，`result` 冻结；`dsh-tools/src/events.ts:42-49`，`contracts.ts:244-330`）；`ctx.on('session/event', (session,event)=>...)` 可观察 `tool/call`（`callId/name/arguments`）与 `tool/result`（`dsh-session/src/index.ts:70-75`，`types.ts:356-385`）。`user-questions/request` 可包装观察；阻塞式回答没有单独 answer 事件/投影。`approval/asked|decided` 仅作权限审计。
- **J2 落地建议**：高风险动作（scope 确认、真人裁决/豁免、热修授权等）走插件发起的 `ask`；门禁只接受带完整摘要、绑定与一次性 `confirmationId` 的记录，`requireHost` 下无能力/无 answerer/非 root 一律失败；普通需求保留 lead-attested 兜底，但记录显式标 `trust:"lead-attested"`，高风险项不得据此宣称真人确认并进入 GA 残余风险；`leadSessionID` 只作路由，不作授权。若要“不可伪造/可跨进程验证”的 Host 级证明，最小接口：`userQuestions.ask` 返回 Host 签发 `confirmationId`/`answerId`，并把问题、答案、时间、callId 写入持久 session 事件或提供 verify API；若要证明回答人身份，还需 Host 用户/会话主体认证（超出当前词汇）。

## 3. 其他相关 Host 能力

- **subagent**：支持 `cwd`（相对父目录解析、默认继承；`dsh-subagent/README.md:28`，`types.ts:152-154`，`manager.ts:510-515`）、独立 `agentPreset`（仅 spawn；`types.ts:155-160`，`dsh-tool-subagent/README.md:69-71`）；父级工具限制不继承（spawn-in-process README:84）；无 per-call 策略/工具限制参数。
- **session/agent 创建**：`ctx.agents.create` 支持 `meta.cwd/agentPreset/lineage` 与 `setup`（`dsh-agent/src/index.ts:67-132`）；`select` 仅在尚未开始 turn 时可切 preset（`dsh-agent-preset-registry/src/index.ts:403-422`）；无随 assignment 切换的 session 授权对象。
- **capability 声明**：Host 只在 subagent provider 上声明 `agentOptions/agentPreset/outputSchema/depthLimit`（`dsh-subagent/src/types.ts:140-146`）；Agent preset 只有 `id/name/description/order/plugins`（`dsh-agent-preset/README.md:40-48`），没有 `toolPolicy`/`capability` 字段，也没有“插件声明 capability 后 Host 强制执行”的机制；`roles.js` 的 capability 只是需求插件自身标签，Host 不读取。
- **profile 现状**：`@deepseek-ai/dsh-base/cordis.patch.yml:79-80` 挂载 `user-questions`，`:540-549` 默认 native root（PTC disabled）；需求插件的 `requirement-tester` 预设含 `tool-fs` 读写/搜索、`pwsh`、`jobs`、`todo`、`ask-user`、`agent-instructions`（`D:\codetest\dsh-requirement-plugin\cordis.patch.yml:406-462`）。
