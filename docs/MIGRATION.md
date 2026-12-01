# 从 opencode 插件到 DSH 插件：改造映射

源：`D:\codetest\requirementPlugin`（`opencode-requirement-plugin` 0.2.0，OpenCode 2.x，`@opencode/plugin` 运行时）。
目标：`D:\codetest\dsh-requirement-plugin`（`dsh-requirement` 1.0.0，DeepSeek Harness Host bundle）。

## 一、两个运行时的差别

| 关注点 | opencode 2.x | DSH |
|---|---|---|
| 插件形态 | `Plugin.define({ id, setup })`，从 `opencode.json` 的 `plugins` 加载 | 包 `package.json` 声明 `dsh.bundle.patch` → `cordis.patch.yml` 插入 Loader 行；插件导出 `apply(ctx, config)`（或 Service 类） |
| 扩展方式 | `ctx.tool.transform()`、`ctx.command.transform()`、`ctx.session.hook()` | `ctx.tools.register()`、`ctx.commands.register()`、`ctx.systemPrompt.section()`、`ctx.on(...)`；注册都是 `ctx.effect()` 拥有的副作用 |
| Agent 定义 | 11 个 markdown 文件装进 `<项目>/.opencode/agents/`，再 `agent.reload()` | 11 个 `@deepseek-ai/dsh-agent-preset` 声明（`config.id/name/description/order/plugins`） |
| 权限模型 | agent frontmatter 的 `permissions: action/resource/effect` | preset 的 `plugins` 列表（能力面），主控/评审连写文件、跑命令的工具都没有 |
| 每轮上下文注入 | `session.hook("context")` 往 `event.system` 塞文本 | `systemPrompt.section({ name, order, text })`，`text` 是惰性函数，每次组装求值 |
| 自动续跑 | `session.hook("experimental.idle")` + `ctx.session.synthetic()` | `session/event` 的 `turn/end` 布防 → `agent/status: idle` 兑现 → `agent.followup(createUserMessage 等价对象)` |
| 人机交互 | `question` 工具 + `/req-answer` 命令切 agent | `tool-ask-user`（preset 内）+ `/req-answer` 命令 → `followup` 给主控 |
| 配置 | `opencode.json` 的 `plugins[].options` | 行的 `config`（`CONFIG_DEFAULTS` 兜底），用户在 profile patch 里按 id 覆盖 |
| 命名空间 | `namespace: "req"` + 工具名 `create` → 模型看到 `req_create` | 无命名空间，工具名直接写 `req_create` |

## 二、逐个模块的处置

| 源文件 | 目标 | 处置 |
|---|---|---|
| `src/index.ts` | `index.js` | 重写：`apply(ctx, config)`，`inject = ['tools','systemPrompt','commands']` |
| `src/tools.ts` | `index.js` | 重写：21 个工具改为 `{ name, description, parameters, output, execute }` 定义，注册在**需求 Agent 的 scope** 上（别的会话不付 schema token） |
| `src/commands.ts` | `index.js` | 重写：`ctx.commands.register`；只读命令（status/doctor/improvements）直接返回 UI 文本，不再绕一圈模型 |
| `src/hooks.ts` | `index.js` | 拆成 `systemPrompt.section`（横幅）与 `session/event`+`agent/status`（自动续跑） |
| `src/installer.ts` | `cordis.patch.yml` | 删除：文件安装 + `agent.reload()` 换成 11 个 preset 声明 |
| `src/constants.ts` | `src/constants.ts`（原样） | 领域常量：阶段元数据、检查清单、简报模板、交付件模板 |
| `src/gates.ts`、`src/validation.ts` | 原样 | 门禁与交付件校验，纯逻辑 |
| `src/store.ts` | 原样 | `.requirements/<id>/` 状态、事件、锁、归档快照 |
| `src/git.ts` | 原样 | 分支/base/工作区/指纹 |
| `src/util.ts`、`improvements.ts`、`types.ts` | 原样 | 通用工具与通用改进项 |
| `src/service/*.ts` | 原样（两处小改） | `create.ts` 去掉 opencode 专属 `doctor`；`dev.ts` 的 shell 执行改走 `shell-run.ts` |
| `src/codeintel/*` | **不迁移** | 见下节 |
| `assets/agents/*.md` | `roles.js` | 人设改由插件在该 Agent 的 scope 上注入（`requirement:role`），preset 只管能力面 |
| `test/e2e.test.mjs` | `test/lifecycle.test.mjs` | 几乎原样：改 `import` 路径、临时目录、命令配置；仍然跑完澄清→GA 全流程 |
| `test/rules.test.mjs` | `test/rules.test.mjs` | 原样（12 个规则用例） |
| `improvements/` | `improvements/` | 原样带过：历史通用改进项 backlog 仍在 |

## 三、明确没迁的东西与理由

| 能力 | 处置 | 理由 |
|---|---|---|
| `ci_delegate_parallel` | 不迁 | DSH 的 `subagent` / `subagent_fork` / `workflow` 已经是平台能力，再包一层等于重复实现宿主；主控改用 `subagent` + `agent_preset`，并发/深度由 preset 配置管 |
| `ci_ast_search`、`ci_codegraph_*`、`ci_status` | 不迁 | 依赖 `@ast-grep/cli`、`@codegraph/*` 外部二进制，本机与 bundle 都没有；DSH 的 `tool-fs-search` + shell 已覆盖同样的探索路径。**结构性搜索确实弱于 ast-grep，这是本次改造明确放弃的一项** |
| `.opencode/agents` 自动安装 | 不迁 | DSH 里 agent 组合由 preset 声明，插件不该往工作区写 agent 文件 |
| “切到 req-lead agent”命令 | 改为提示 | DSH 的会话 preset 由用户选；命令里改 preset 会重组正在跑的 Agent，风险大于收益 |

## 四、有意保留的“非 DSH 惯例”，及原因

1. **状态放文件而不是会话日志。**
   需求状态、交付件、证据日志是**团队要评审、要进 git 的项目产物**，不是模型私有记忆。
   DSH 的“会话日志是唯一事实源”约束的是**模型看到的内容**必须可从日志重建：我们的模型可见面
   （工具结果、系统提示段落）都是从文件状态确定性派生的，可重放；文件本身是产品数据。
2. **`improvements/index.json` 写在包目录。**
   它是插件级、跨项目的数据（与任何项目无关），放会话或项目目录都更错；用 `REQ_IMPROVEMENTS_DIR` 可重定向。
3. **自动续跑默认开。**
   与源插件一致（源插件 `autoDrive` 默认开、上限 60）。DSH 版把上限降到 20，并且：
   用户中断（`aborted`）、报错、token 上限都**不再自己继续**；连续两轮无进度自动暂停。

## 五、评审隔离（第二轮改造）

要求：**所有审查角色在评审前，除了插件明确指定的本地输入源，不允许读取其他信息**，即与执行角色完全独立。

### 做法：能力隔离 + 单一材料通道 + 提交门禁

| 层 | 改动 |
|---|---|
| 能力面 | 5 个专职评审 preset（`quality-reviewer`、`reviewer-p1`、`reviewer-p2`、`code-reviewer`、`improvement-analyst`）的插件列表只剩 `time-context` + `tool-todo` + 压缩组：**没有 `tool-fs`、`tool-fs-search`、`tool-bash/pwsh`、`tool-jobs`、`tool-ask-user`，也没有 `agent-instructions`**（否则会读到项目 AGENTS.md） |
| 材料通道 | 新增 `req_review_input`（`src/service/review-input.ts`）：按阶段把指定的本地来源装配成一份材料，分页返回；只有当前阶段的评审人能调用 |
| 提交门禁 | `reviewSubmit` 与 `improvementAction(submit)` 在状态锁内要求：① 有交付记录 ② 记录里的 review-hash 与当前一致（交付件或代码指纹变了即失效） ③ 所有分页都取过 |
| 可审计 | 每次交付记 `state.reviewInputs[]`（stage/reviewer/digest/sources/partsRead）；提交记录带 `inputDigest`，并写进 `reviews/*.md` 的「评审依据」表 |
| 提示面 | 评审人设新增「材料边界（硬约束）」；主控简报新增「评审隔离（必须遵守）」；工作流横幅显示「评审材料：尚未获取 / 已取 2/5 页 / 已取完」 |

### 每阶段的指定材料

| 阶段 | 材料（全部来自控制目录内的指定文件或 git diff） |
|---|---|
| 澄清评审 | `requirement.md`、`qa.md`、`clarification.md`、`feasibility.md`、归档清单 |
| 一阶段评审 | `requirement.md`、`qa.md`、`clarification.md`、`design-p1.md`、归档清单 |
| 二阶段评审 | `requirement.md`、`qa.md`、`design-p1.md`、`design-p2.md`、归档清单 |
| 代码评审 | `requirement.md`、`qa.md`、`design-p2.md`、`dev-report.md`、`git diff base..HEAD`（含改动文件）、`AGENTS.md`、验证证据（命令行/退出码/日志尾部）、归档清单 |
| 测试代码评审 | `requirement.md`、`qa.md`、`test-plan.md`、`design-p2.md`、仅测试文件的 diff |
| GA 分析 | 聚合摘要：阶段流转、评审轮次与意见分布、变更/缺陷分布、证据、澄清规模；**不含 ID、路径、代码、人员** |

分页默认 6000 字符，刻意压在需求 preset 的 `tool-result-pruner` 阈值（8192）以下，避免材料被裁剪；
测试断言分页必须无缺口、无重叠地还原全文。

### 边界（明确说明）

澄清人评一阶段设计、一阶段设计人评二阶段设计这两处是**双人评审**里的上游作者：它们同时要写自己的交付件，
所以保留 `author` 能力面（只读文件）。它们的评审提交同样必须先取完插件材料，但它们不是独立验证者——
独立验证由同阶段的专职评审 preset 承担。若要让这两处也完全隔离，需要把作者角色拆成「写作 preset」与
「评审 preset」两个 preset（都映射同一 role），代价是预设数量增加、且作者无法再读仓库做影响分析。

### 阶段裁剪：上游作者只按自己的冻结产出评审

要求：前一阶段的作者作为评审人时，评审必须以**自己上一阶段的产出**为基准，不得掺杂后续阶段的设计产物。

| 机制 | 实现 |
|---|---|
| 阶段顺序 | `isArtifactInScope(file, stage)`：每件交付件绑定生产阶段，只有「生产阶段 ≤ 当前阶段」的产物能进材料（`src/service/common.ts`） |
| 上游基线 | `reviewerBaseline(state, role)`：`req-clarifier` 在一阶段评审时的基线是 `clarification.md`+`feasibility.md`；`req-designer-p1` 在二阶段评审时的基线是 `design-p1.md`。材料里加「你的上游基线」段，写明只判断被评审件是否忠实还原冻结件、不得引用后续产物 |
| 归档状态 | 不再列目录（会把后续阶段文件名泄露出去），改为只报告范围内指定交付件的「已归档/未归档」 |
| 简报裁剪 | `relevantArtifacts` 同样按阶段裁剪：评审人的输入清单只到本阶段，并强制包含被评审交付件（修掉了「澄清人评一阶段设计时简报里没有 design-p1」这类缺口；`improvement-analyst` 的简报不再列任何文件） |
| 韧性 | `STAGE_SOURCES` 过滤 + `isArtifactInScope` 双层；后续阶段产物即使残留在磁盘上（上一轮 CR 遗留）也进不来 |

对应测试（`test/isolation.test.mjs`）：
- 一阶段评审时磁盘上故意留着 `design-p2.md`/`dev-report.md`/`test-plan.md`，澄清人的材料里既没有这些内容，也没有这些文件名；
- 二阶段评审时 P1 设计人只看到 `design-p1.md` + `design-p2.md`，看不到 `dev-report`/`test-report`；
- 同阶段的专职评审人（`req-reviewer-p2`）没有基线段，但同样只拿到范围内材料；
- 简报断言：澄清人评一阶段设计时简报含 `design-p1.md`、不含 `design-p2.md`，并带「以上一阶段你自己的冻结产出」提示。

## 六、DSH 设计原则逐条对照

| 原则 | 本插件怎么做的 |
|---|---|
| 会话日志是唯一事实源 | 注入给模型的内容全部来自工具结果与 `systemPrompt.section`，都可从日志/文件重建；没有新增 session 事件类型 |
| 注册是 context 拥有的副作用 | 所有 `tools.register` / `systemPrompt.section` / `commands.register` 都包在 `ctx.effect()` 里，`agent/disposed` 时再显式清理一次 |
| 用最弱的机制 | 人设/横幅用 `systemPrompt.section`（最弱），没有监听 `system-prompt/assemble`；没有 `tools.guard`，因为门禁本身就是工具逻辑 |
| 能力靠设置而非提示 | 角色边界落在 preset 的工具列表（只读 fs / 无 shell），不是"请不要写文件" |
| 配置归用户 | 所有可调项在 `config`，profile patch 按 id 覆盖，未写字段回落默认 |
| 不要重复宿主能力 | 委派交给 `subagent`，命令解析交给 `ctx.commands`，命令执行交给 `ctx.shell`（含沙箱策略） |
| token 成本意识 | 工具只挂在需求角色的 scope；只读命令不回模型；`req_brief` 输出带截断与委派写法 |
| 失败要响亮 | 门禁失败是工具错误；`section` 求值失败降级为一行说明而不是抛异常；自动续跑失败写 `ctx.logger.warn` |

## 六、验证

| 项目 | 结果 |
|---|---|
| `node test/rules.test.mjs` | 12/12 通过 |
| `node test/plugin.test.mjs` | 12/12 通过（挂载范围、角色映射、命令面、自动续跑与中断、评审人设边界、doctor、按 preset 卸载） |
| `node test/isolation.test.mjs` | 13/13 通过（评审 preset 无文件/搜索/shell/提问工具；材料只含指定来源；无材料/取不全/材料过期三种提交均被拒；分页无缺口；非当前阶段评审人取不到材料；代码评审材料含 diff/证据/AGENTS.md 而不含整仓；GA 摘要无 ID/路径且必须先取；上游作者按自身冻结产出评审且后续阶段产物不泄露；范围规则单测） |
| `node test/lifecycle.test.mjs` | 通过：在临时 git 项目里跑完澄清→设计 P1/P2→评审→开发→代码评审→测试设计→测试代码评审→测试执行→GA 分析→GA，真实执行 build/unit/functional 并写出证据；8 处评审全部先取完材料 |
| `cordis.patch.yml` | 用 DSH 自带的 YAML 解析器解析通过：12 行（1 Host + 11 preset）；评审 preset 的插件列表只剩 time-context/todo/压缩 |
| manifest / locale / icon | `package.json`、`locale/en.json`、`locale/zh.json` 解析通过；`icon.svg` 为无文本 SVG，629 字节 |
| 实际安装 | `install_bundle` 返回 `application: applied`、无 warning；`list_plugins` 里 `include:requirement-lifecycle` 与 11 个 `include:preset-requirement-*` 全部 `enabled: true`、`fiberPhase: active` |

未验证（需真人会话确认）：模型在真实会话里按简报委派的实际效果、插件详情页的渲染、11 个 preset 在预设选择器里的显示顺序。
