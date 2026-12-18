# 机器校验协议作者视图、文法级预检、变体放宽与指纹拆分设计（AUTHOR-VISIBLE-PROTOCOL）

> 关联待办：`TODO.md` 第 88～91 项（2026-12-18 新增；来源：用户改进项「机器校验协议对作者不可见，导致格式类返工并反复触发全量重验」）。
> 关联设计：`docs/2026-12-18-plugin-optimization-design.md`（OPT-01 结构化交付件、OPT-02 错误码、OPT-03 单一来源生成、OPT-07 证据适配器/smoke 脚手架、OPT-09 缓存）、`docs/2026-12-18-nfr-test-evidence-design.md`（Evidence v2、统一证据选择器、I3 阶段证据矩阵、I1/I6）、`docs/2026-12-18-test-design-isolation-design.md`（TDP/冻结/TC 身份）、`docs/2026-12-18-role-flow-clarification-design.md`（J1/J6/J8）、`docs/2026-12-18-design-implementation-consistency-design.md`（L1/L4/L6/L9、M3/M4/M5、Evidence 设计绑定）。
> 范围声明：本设计只新增/修改文档，不改源码、测试、`lib`，不运行构建/测试，不执行 `git commit/push`；文中接口均为实施草案。
> 命名约定：错误码沿用 OPT-02 的 `ERR-<域>-<NNN>`；本设计新增域 `PROTO`（协议/预检）与 `CHG`（变更分类/指纹），合入时在 `ISSUE_CODES`/`IssueDomain` 各登记一次。不占用 `REQ/FP/TP/MOD/IF/WB/DTC/FIELD/FRAME/UI/TC/EV` 等实体 ID 命名空间。OPT-02 未落地前，以集中常量 `src/protocol-codes.ts` 引用（不散落字符串），落地后改为注册表引用。

## 0. 决策摘要（TL;DR）

| # | 问题（用户反馈） | 现状定位（经源码核对） | 采纳方案 | 对应条目 |
|---|---|---|---|---|
| 1 | 机器校验只看得到“关键字名”，看不到逐字文法 | `smoke.ts:40-145` 的解析规则只存在于实现；简报/模板（`constants.ts:805/1718/1722/1729/1744`、`roles.js:26/248/291/323`、`common.ts:426-429/445/477`）给的是标记名与部分字段示例，不是可复制文法 | 建立**协议注册表**（单一来源）→ 生成简报/模板附录、`docs/PROTOCOLS.md`、校验器规则常量；valid/invalid 示例作为数据并做双向 drift 测试；新增只读查询工具 `req_protocol` | 88 |
| 2 | 提交后才知道文法，且每次只报一类、无期望样例 | `clarify.ts:331-338`：`validateArtifact` 有错即 `throw formatValidation`，`dryRun` 仅在“无错”时可达；校验器内部多处提前 `return`；错误无 `code/location/expected/received/example` | 新增统一预检 `preflight`（工具 `req_preflight`、`req_artifact(dryRun=true)`、`scripts/protocol-check.mjs` 与真实提交/门禁**同一实现**），一次收集全部独立问题，每条附 `[ERR-...]`、位置、期望/收到、可复制修正样例与协议 id@版本；预检只读 | 89 |
| 3 | 合理写法被判错：章节层级/编号、文件清单简写、命令路径 | `util.ts:117-152` 只认二级 `##` 且用 `startsWith/includes` 首匹配；`ui-design.ts:200-213` 正则只提取带 1～8 位扩展名的相对路径；`design-registry.ts:139-150` 非法路径静默 return；`reconcile.ts:71-99` 以仓库根解析 | 在**严格安全底线**下放宽：标题按关键词任意合理层级/编号匹配并报歧义；文件清单支持显式目录列/同目录简写/`glob:`/`dir:`（与 TODO 78 路径模型统一）；命令支持引号路径、环境变量前缀、常见包装器；仍禁止穿越/注入 | 90 |
| 4 | 每次格式返工都改变代码指纹 → 触发全部验证槽重跑 | `git.ts:304-312` 的 `codeFingerprint` 只排除 `docs/`、缓存与过程产物；`README.md`、`AGENTS.md`、根 Markdown、构建脚本、锁文件、测试都进入指纹；`gates.ts:218-240/438-447/486-509`、`smoke.ts:235-242` 全部要求当前 `codeFingerprint` | 新增**变更分类 + 三指纹**（behavior/test/doc）与**槽位证据矩阵**：每类证据只依赖其行为/测试指纹；纯文档/AGENTS 修正不使行为验证证据失效，但文档类门禁按自身内容重新检查；未知/歧义保守归行为；分类规则单一来源且不可由 AI 声明降级 | 91 |

**关键不变量（实施与评审必须同时满足）**

1. **作者可见即校验器所用**：四类协议只有一份手写源（`spec/protocols/*.json`）；简报、模板、`docs/PROTOCOLS.md`、校验器规则常量都由它生成或渲染；valid 示例必须被当前校验器接受、invalid 示例必须被当前校验器以声明的 code/rule 拒绝（双向 drift 测试，`gen:protocols --check` 进 `npm run check`）。
2. **预检与提交同实现**：`req_preflight`、`req_artifact(dryRun=true)`、`req_artifact` 真实提交、`req_config`/`req_dev_start` 命令自检、`scripts/protocol-check.mjs` 都调用同一 `preflight` 函数与同一 `rulesDigest`；禁止第二套“宽松预检”。
3. **放宽只接受确定性写法**：标题/路径/命令的每一种变体都有明确规则；歧义必须报错并给出可直接粘贴的完整写法示例，不猜测作者意图。
4. **安全底线不放宽**：路径不得绝对化/穿越/逃逸仓库；命令不得含 shell 注入操作符；`{targets}` 只在 `targeted` 槽位且不带危险字符；未知文件默认行为类，AI 不能把源码声明成“文档”。
5. **门禁强度不降**：证据有效性仍要求非 baseline、exit=0、对应槽位依赖指纹当前；设计语义变更仍按 TODO 83/M1 的 `designRevision` 失效，文档指纹拆分不豁免设计版本检查；评审范围哈希（`reviewScopeHash`）口径不变。

---

## 1. 背景与现状核对

### 1.1 现状核对①：smoke 日志协议（`src/smoke.ts`）

**解析入口与输出段范围**

- `smokeEvidenceBlockers`（`smoke.ts:215-270`）取 `state.evidence` 中最新一条 `kind==="smoke"`、非 baseline 的证据，要求 `exitCode===0`、`fingerprint === codeFingerprint(codeDir, baseCommit)`，再调用 `analyzeSmokeLog` 解析日志（`smoke.ts:70-145`）。
- `outputPortion`（`smoke.ts:50-67`）：若日志中**存在任意一行**精确匹配 `^## (?:stdout|stderr)\s*$`，则只保留 `## stdout`/`## stderr` 块内、直到下一个 `^##\s+` 标题之前的行；否则**整段文本**都参与标记搜索。`runConfiguredCommands`（`dev.ts:118-134`）会把 `command:`、`cwd:`、`exitCode:` 等头部写进日志并在后面输出 `## stdout`/`## stderr`，所以真实证据只解析实际输出段；但若日志缺这两个块（手工拼的日志），命令头部里重复的标记也会被采信。
- 行内字段提取 `lineValue`（`smoke.ts:40-43`）：正则 ``\b${key}\s*=\s*([^\s]+)``，`i` 标志；值取等号后第一个非空白串到空白/行尾，**不剥引号、不跨空格**。对 `key` 是**大小写不敏感**，对标记名本身是**大小写敏感**的（`/\bSMOKE_HTTP_OK\b/` 无 `i`）。
- `ok = errors.length===0`；`hasBrowser` 只看是否至少一行同时通过 viewport 与 interaction 检查，**缺少浏览器行本身不产生 error**（由门禁再要求 `smoke:browser` 真人接受或补行）。

**逐标记实际规则**

| 标记 | 解析器实际检查 | 解析器不检查/宽松点 |
|---|---|---|
| `SMOKE_HTTP_OK`（至少 1 行） | 行内含大写标记；`status` 值必须**严格等于字符串 `"200"`**；`mime` 值非空 | `url` 完全不检查（缺省/乱写都行）；`status=2xx`/`200.0`/`"200"` 均失败；`mime` 不校验 MIME 语法；字段顺序任意；重复行逐行检查 |
| `SMOKE_ASSET_OK`（至少 1 行） | 行内含大写标记；`status === "200"`；`mime` 非空；`bytes` 经 `Number.parseInt(v,10)` 后必须有限且 `> 0` | 不检查 `url`；`bytes=12abc` 被解析为 12 通过、`bytes=1.5` 被解析为 1 通过；不检查资源是否被页面真实引用（TODO 85/M4 才补） |
| `SMOKE_ASSETS_OK`（至少 1 行） | 行内含大写标记；`count` 可 `parseInt` 且**等于**输出段内 `SMOKE_ASSET_OK` 的总行数（含字段非法的明细行） | `count=2abc` 被解析为 2；`count=0` 当前与“至少 1 行明细”矛盾会失败（TODO 38 规划放开到页面无外部资源情形）；不校验去重后的数量 |
| `SMOKE_BROWSER_OK`（0～多行） | 每行须匹配 `/viewport\s*=\s*1280\s*[x×]\s*800/i`；`interaction` 取该行 `interaction\s*=` 之后的全部文本（`\S.*$`，`i`），trim 后长度必须 `>=2`；每行违规都会 push error | 不校验交互与页面/设计元素的对应关系；`interaction=x`（1 字符）失败、`interaction=<动作>` 通过；`viewport = 1280 × 800` 通过；不对行数设上限 |

**简报/模板/角色指令与解析器的精确差异**

| 解析器事实 | 交付件模板（`constants.ts:805`） | 开发者/主控/评审简报（`constants.ts:1718/1722/1729/1744`、`common.ts:426-429/445/477`、`roles.js:26/248/291/323`、`index.js` req_config 描述） |
|---|---|---|
| 标记必须**大写**；小写 `smoke_http_ok` 不识别 | 未说明 | 未说明 |
| 必须是**命令 stdout/stderr 实际输出**（标准证据日志只有 `## stdout`/`## stderr` 块被解析） | 未说明 | 只说“日志需含”，易被理解为写进任意文件/命令回显即可 |
| HTTP 行 `status` 必须恰为 `200`、`mime` 必须非空 | 只写“页面 GET 断言”，未给字段 | 开发简报给了 `url=... status=200 mime=...`；主控/评审仅给标记名 |
| `url` **不是**必填（解析器不校验） | 未说明 | 开发简报以 `url=...` 呈现，看起来是必填；作者会为“url 怎么写”返工或误以为必填 |
| 资源行必须有 `status=200`、`mime`、`bytes` 且 `bytes>0` | 只写“逐资源 SMOKE_ASSET_OK 明细” | 开发简报有字段；简易模式开发简报（`:1744`）、测试/主控/评审简报仅给标记名；模板提示行（`:805`）未列 `bytes` |
| `SMOKE_ASSETS_OK count` 必须等于明细行数 | 只写“静态资源汇总” | 仅标准开发简报写“（与明细行数一致）”（`:1718`）；模板、简易模式简报、测试/评审均未写 |
| 字段顺序任意、`key=value` 用空白分隔、值不能含空格、不剥引号（`status="200"` 失败） | 未说明 | 未说明；作者按“自由文本多字段”输出会被逐项打回 |
| 浏览器行 `viewport` 可用 `x` 或 `×`、`interaction` 至少 2 字符；缺浏览器行本身不算格式 error，而是需真人 `acceptedItems=["smoke:browser"]` | 模板只写 `viewport=1280x800 interaction=...` 与升级接受 | 写了大体格式；未写 `interaction` 最小长度与 `SMOKE_BROWSER_OK` 可省略但需接受 |
| 缺 HTTP/缺明细/缺汇总各自都要求至少一行 | 未说明 | 未说明 |

结论：① 的问题成立，且不只是“没写字段”，而是**模板、简报、解析器三处口径不一致**（哪边是事实源取决于作者读到的文本）。协议注册表必须把字段级约束、顺序/大小写/引号/输出段规则与可复制完整样例一次性暴露。

### 1.2 现状核对②：章节标题解析（`src/util.ts` / `src/validation.ts` / `src/ui-design.ts` / `src/design-registry.ts`）

- `parseSections`（`util.ts:117-136`）：按行匹配 **`^##\s+(.+?)\s*$`**，只识别 **level-2** 标题，生成 `{title, normalized, body}`；`body` 累积到下一个 level-2 标题，所有 `###`/`####` 都留在上一节正文里；不记录标题层级与行号；**不跟踪代码围栏**（` ``` ` 中的 `## 功能需求` 也会被当成章节），不匹配引用块（行首 `>` 不会命中）。
- `normalizeTitle`（`util.ts:99-105`）：去行首 `#+ `；**全局**删除 `[0-9]+[.、\s]*`（任何位置的 ASCII 数字串）；去掉空白与 `:：*_`` `；不处理全角数字、中文序号、`§`。
- `findSection`（`util.ts:138-152`）：遍历章节，`normalized === name || startsWith(name) || includes(name)`，**返回第一个命中**，无多重匹配/歧义提示。
- `requireSections`（`validation.ts:62-77`）：对每个 `{label, aliases}` 调 `findSection`；只报“缺少章节/章节内容为空”。各交付件的必需章节在 `validateClarification:1268`、`validateFeasibility:1415`、`validateP1:1524`、`validateP2:1729`、`validateSimpleDesign:1958`、`validateDevReport:2128`、`validateTestPlan:2530`、`validateTestReport:2947`、`validateAgentsGuide:3230`、`validateHotfixNote:3278` 中声明；`requireTable`/`sectionText`（`:185-211/286-288`）同样用 `findSection` 取**首节**、`parseFirstTable` 取首表。
- `baselineSections`（`validation.ts:931-937`）：`title.includes("功能需求")`；`matchingSectionBodies`（`ui-design.ts:79-91`）、`design-registry.matchingSections`（`design-registry.ts:245-255`）同样用 `includes` 并对**所有匹配节**合并解析。两类消费方式（单节首匹配 vs 多节合并）并存。

**基于上述代码的确切行为与样例**

| 作者写法 | 当前结果 | 原因 |
|---|---|---|
| `## 3. 功能需求` | 匹配“功能需求” | 去数字后为 `功能需求` |
| `## 3.1 功能需求` | 匹配（数字被全局删掉） | 同上 |
| `### 3.1 功能需求`（放在 `## 3. 功能需求` 或其它 H2 下） | **不匹配**，报“缺少章节：功能需求” | `parseSections` 只认 `##`；H3 整段被并入上一节正文 |
| `# 功能需求`（顶级标题） | 不匹配 | 非 level-2 |
| `## 三、功能需求` | 匹配 | 保留“三、”但 `includes("功能需求")` 为真 |
| `## §3 功能需求` | 匹配 | `includes` 为真 |
| `## 功能需求（含验收）` | 匹配 | `includes` 为真 |
| `## 非功能需求` | **误匹配为“功能需求”**；且 `baselineSections` 会把它当基线需求章节，可能把 NFR 表当需求表报“缺少列/ID 非法” | `includes("功能需求")` 子串匹配 |
| `## 范围外说明` | 误匹配为“范围外” | 同上 |
| 代码围栏内写 `## 功能需求`（说明/示例） | 被当成真实章节 | `parseSections` 无围栏状态 |
| 两个 `## 功能需求` 节 | 无报错；`requireTable` 只读第一节，`baselineSections`/`design-registry` 合并两节 → 同一文档两种视图 | `findSection` 取首匹配；其它模块用 `parseSections` 过滤合并 |
| 文档标题编号体系为 `## 1. 背景`、`### 1.1 功能需求` 并希望章节在三级 | 报缺章 | 层级限制 |

结论：② 的问题成立：编号/层级取决于作者是否把关键词放在 level-2 且不撞上子串误匹配；错误信息只报“缺少章节：X”，不提示“你写的 `### 3.1 功能需求` 在 H3 未被识别，请改为 `## 3. 功能需求` 或保留 H3 但按协议标题匹配”。此外 `includes` 存在双向风险（误收 + 误判歧义）。

### 1.3 现状核对③：设计交付文件清单路径解析（`ui-design.ts` / `design-registry.ts` / `reconcile.ts`）

- `extractPathTokens`（`ui-design.ts:200-213`）：把反引号替换为空格后，用正则 `[A-Za-z0-9_@][A-Za-z0-9_./-]*\.[A-Za-z0-9]{1,8}\b` 扫描；对每个 token 去 `./`、`\`→`/`、去尾点；`!token || startsWith(".") || includes("..")` 继续；`http(s):`/`www.` 开头跳过；去重后返回。
  - 只能匹配**以 `[A-Za-z0-9_@]` 开头、最后一段是 1～8 位 ASCII 字母数字扩展名**的 token。
  - `Dockerfile`、`Makefile`、`.nvmrc`、`.env.example`（无扩展名/点文件）不匹配；`src/ui/`（目录）不匹配；`*.css`、`<path>`、`src/...` 不匹配；扩展名 >8（如 `x.configuration`）不匹配；非 ASCII 文件名不匹配。
  - token 含 `..` 直接跳过（如 `../x.ts`、`a/../b.ts`）；以 `/` 开头的绝对路径因为正则起点要求字母数字，可能被**截成相对路径**（如 `/etc/foo.ts` → 提取 `etc/foo.ts`）；Windows 盘符路径 `C:\x\y.ts` 会提取成 `y.ts`（盘符与反斜杠切断匹配）；URL 因 `:` 不在字符类，scheme 被丢弃后 `https://example.com/x/a.css` 可能提取出 `example.com/x/a.css`（`https` 不以路径形式出现，跳过判断失效）。
  - 所有“不匹配”都是**静默跳过**，不进入错误。
- `design-registry.addFile`（`design-registry.ts:139-150`）：只做 `\`→`/`、去 `./`；空、含 `..`、以 `/` 开头则**直接 return**（不记录 error）；按规范化路径去重（合并 refs）；**只存 `path`**，不保留 `rawPath`、原始写法、类型（文件/目录）或解析过程。`addFileRows`（`:153-173`）从候选列中取第一个非空列文本，`extractPathTokens` 后逐个 `addFile`；一个单元格里的其它文本（目录、占位符、非法写法）不会被检查。`addUiDesignFiles`（`:197-225`）对 UI 映射表“文件”列与交付文件清单走同一逻辑。
- `reconcile.ts`：`reconciliationBlockers`（`:71-99`）对 `registry.files` 逐个以 **`path.join(state.codeDir, entry.path)`** 检查存在/非空（目录检查非空），路径不安全时阻断；`registry.files.length===0` 时直接返回空 blocker（`:75`），设计里写了文件清单但一个合法路径都没解析出来时会静默通过。缺失报错只显示解析后的路径与来源章节，不显示作者原始写法。
- “同目录多文件 + 省略前缀”机制：清单单元格写 `src/ui/a.css, b.css`（或 `src/ui/a.css、b.css`）时，正则分别匹配出 `src/ui/a.css` 与 `b.css`；`b.css` 没有目录部分，规范化后就是**仓库根**的 `b.css`；`reconcile` 检查 `codeDir/b.css` → 报“必需交付文件缺失：b.css”。作者看到的是“文件缺失”，而实际是省略前缀没有被解析；没有 `rawPath` 可用于提示原写法，也没有快捷键/目录列。

结论：③ 的问题成立，且同时存在“合法路径被静默丢”“非法路径被清洗成看似合法的路径”两类安全/正确性问题。其根因在 TODO 78（L4）已有设计：路径模型必须统一为 `parsePathCell`（`src/design-paths.ts`，保留 `raw`/`normalized`/`kind`/`form`、非法路径报 `ERR-DES-006/007`、占位符不伪装真实路径）。本设计**不另建路径解析器**，只在 L4 的 `ParsedPath` 上增加“同目录简写/目录列/`glob:`”确定性扩展，并把 `extractPathTokens` 改为其兼容包装。

### 1.4 现状核对④：指纹与重验槽位（`src/git.ts` / `src/gates.ts` / `src/smoke.ts` / `src/service/dev.ts`）

**`codeFingerprint` 的实际范围**

- `CODE_PATHSPEC`（`git.ts:182-189`）：`-- .` 并排除 `docs`（整棵 `docs/`）、根 `.rust`、根 `vendor`，以及 `DELIVERABLE_PATHSPEC_EXCLUDES`（由 `deliverables.ts:83-220` 的规则表生成）：`.requirements/**`、`.opencode/**`、`.codegraph/**`、`docs/REQ-*/**`、`**/state.json`、`**/events.jsonl`、`**/scope-baseline.json`、`**/evidence/**`、`tests|test-results|coverage|htmlcov|...` 输出目录、`lcov.info`/`junit*.xml` 等、`node_modules/**`、`.toolchain/**`、`vendor/**`、`.venv/**`、各类缓存、`*.log/*.tmp/*.swp`、嵌套 `*/**/build/**`（根 `build/` 不排除，作为脚本源码）、`dist/out/target/obj`、二进制（`exe/dll/so/...`）、归档包（`zip/tar/gz/...`）。
- `codeHead`（`git.ts:209-212`）：本需求 base 以来最后一次触及**非 docs、非排除路径**的提交；否则退化为 `HEAD`。
- `significantStatus`（`git.ts:241-252`）：`git status --porcelain --untracked-files=all`，过滤 `isIgnoredStatusPath`（`:214-232`：`.requirements`、`.opencode`、`.codegraph`、`docs/` 前缀、以及所有禁止入库交付产物），其余全部算 dirty。
- `codeFingerprint`（`git.ts:304-312`）：`sha256(JSON.stringify({ currentHead: codeHead, branch, base, diff: git diff --binary base..HEAD -- CODE_PATHSPEC, dirty: significantStatus }))`。

**因此会改变 `codeFingerprint` 的文件（现状）**

| 文件类别 | 例子 | 是否改变 `codeFingerprint` |
|---|---|---|
| 第一方产品源码 | `src/**`、`app/**`、`lib/**` | 是 |
| 测试源码/夹具 | `test/**`、`*.test.*`、`fixtures/**`（非 evidence/输出目录） | 是 |
| 仓库根/子目录 Markdown | `README.md`、`AGENTS.md`、`CHANGELOG.md`、`CONTRIBUTING.md`、`src/templates/*.md`、`build/README.md` | **是**（不在 `docs/`、不在排除表） |
| 构建/清理脚本 | `build/*.ps1`、`scripts/*.mjs`、`Makefile`、`*.sh` | 是 |
| 构建/运行配置与清单 | `package.json`、`tsconfig*.json`、`vite.config.*`、`pyproject.toml`、`Cargo.toml`、`go.mod`、`Dockerfile` | 是 |
| 依赖锁文件/工具链固定文件 | `package-lock.json`、`pnpm-lock.yaml`、`Cargo.lock`、`go.sum`、`.nvmrc`、`rust-toolchain.toml` | 是 |
| `.github/**`、`.gitignore`、`.editorconfig` | CI 配置、忽略规则 | 是（不在排除表） |
| `docs/**`（含 `docs/REQ-*/` 镜像、设计文档说明） | 需求副本、团队文档 | 否（整棵 `docs/` 排除） |
| 过程/结果产物 | `.requirements/**`、`evidence/**`、`coverage/**`、`node_modules/**`、`dist/**`、`*.log`、根 `build/` 之外嵌套 `build/**` | 否 |
| `.rust/**`、`vendor/**`（根级） | 工具链/第三方缓存 | 否 |

- 分支名也参与哈希：仅开关分支、或新提交后 `currentHead`/`diff` 变化，都会改变指纹。base 变化也改变指纹（`base` 字段）。
- `req_verify` 的 `runConfiguredCommands`（`dev.ts:92-159`）在命令**执行结束后**计算 `codeFingerprint` 并写入 `Evidence.fingerprint` 与 `state.codeFingerprint`（`:110-112/136-155`）；没有按槽位/变更类别区分。
- `reviewScopeFingerprint`（`git.ts:332-346`）与 `reviewScopeHash`（`review-scope.ts:161-167`）：只对**评审范围内**的变更文件（`code_review` 仅产品源码、`test_code_review` 仅测试源码；`review-scope.ts:79-115` 的 `resolveReviewScope`）计算提交 diff + 当前工作区内容哈希。因此改 README/AGENTS/docs/锁文件/脚本/测试（在代码评审中）**不会**使已批准评审失效；改范围内源码才会。`testCodeFingerprint`（`git.ts:348-356`）只取 base..HEAD 已提交的测试文件内容（`git show HEAD:file`），工作区未提交测试改动不会反映，提交后才变。
- `gates.ts` 证据检查：`evidenceFingerprint`（`:218-240`）按 `kinds` 取最新非 baseline 证据，要求 `exitCode===0` 且 `fingerprint === current codeFingerprint`；`development` 要求 `build`、`unit`、`functional/test` 全部对当前 `codeFingerprint`（`:438-447`）；`testing` 只要求 `functional/test`（`:486-509`，TODO 59/I3 将补 build/unit）；`smokeEvidenceBlockers`（`smoke.ts:235-242`）要求 smoke 证据的 `fingerprint === codeFingerprint`；NFR 证据在 `testing` 只检查测试报告里引用的 `EV-xxx` 存在（`:490-504`，H1 将统一）。缺陷验证（`dev.ts:500-680/780-830`）同样以 `item.fingerprint === current` 判定局部/全局证据有效。

**纯文档/格式修正为何触发/不触发重验（现状）**

- 在 `docs/` 内改 Markdown、需求交付件（存于控制目录 `.requirements`/镜像 `docs/<id>`）→ 不改 `codeFingerprint`，不使已有证据失效。
- 在代码目录改 `README.md`、`AGENTS.md`、根 `CHANGELOG.md`、`docs` 之外任意 Markdown → `dirty` 或提交后的 `diff`/`currentHead` 变化 → `codeFingerprint` 变化 → **build/unit/functional/smoke/NFR 全部旧证据被判过期**，必须全量重跑。提交 `agents-guide` 会把 `AGENTS.md` 写到代码目录根（`clarify.ts:361-362` → `writeAgentsGuide`），若验证后再改就会触发全量重验；这也是用户观察到的“每次提交改指纹”的主要来源之一。
- 设计/测试交付件本身（在控制目录）不带入 `codeFingerprint`，但若作者为“格式返工”同时修改了设计件/报告内容，评审哈希/交付件哈希会变（该变是必要的：评审针对内容），**不应**因此让行为验证证据失效；现状因为代码目录文档/AGENTS 变化，两者被绑在一起放大了代价。

结论：④ 的问题成立：现有指纹把“文档/AGENTS/README”与“行为代码”混在一个 `codeFingerprint` 里，并让所有槽位无差别依赖它；但评审范围哈希、锁文件/构建脚本进入验证与评审范围（E2/N2）等既有正确语义必须保留。

### 1.5 现状核对⑤：`req_artifact`、`dryRun` 与失败反馈（`src/service/clarify.ts` / `src/validation.ts`）

- `artifactAction`（`clarify.ts:309-411`）：按当前阶段作者/角色/阶段与 `allowedArtifacts` 做前置校验（不满足直接 `throw`）；`content` 空直接 `throw`；`validateArtifact(kind, content, state)` 返回 `ValidationResult`；`if (validation.errors.length > 0) throw new Error(formatValidation(validation))`（`:333-335`）；只有**零错误**时才到达 `if (input.dryRun) return "校验通过（dry-run，未写入）..."`（`:336-338`）。`review.ts` 没有 `dryRun` 入口；`index.js:418-431` 的 `req_artifact` schema 只有 `dryRun: bool`，描述为“只校验不写入”。
- 因此“dryRun”无法给出失败明细（直接抛错），也不是结构化返回；失败反馈只包含 `校验失败：` + 每条 `- 文案`（`formatValidation`，`validation.ts:3414-3426`），没有 `code`、`location`、`expected`、`received`、修正样例或协议引用（OPT-02 尚未落地）。
- 单次 `validateArtifact` 内部大多数检查是累加的（逐行 `errors.push`），但存在大量**提前返回/首匹配**导致后续可报告问题被吞：
  - `findSection` 首匹配、`requireTable` 缺章节/缺表即 `return []`（`:185-211`，后续列/行检查跳过；依赖该表的其它检查也拿不到行）；`sectionText` 首节；
  - `validateVerificationCommand`（`config-check.ts:95-141`）对空命令、控制字符、操作符开头、引号不配对、缺命令名/未解析展开、工具不存在各自 `return`，多问题时只报第一条；
  - `validateVerificationCommands`（`:144-156`）逐命令累加但每命令只报首条；
  - `design-registry`：`extractRequirementEntries`（`:309-344`）缺章节/缺表即 `return`；`extractSectionTable`（`:356-383`）缺章节/缺表即 `return`；`extractContractTable`（`:433-461`）同类；`addFile` 静默 `return`；
  - `smoke.analyzeSmokeLog` 本身累加，但缺标记、字段、数量、浏览器各层混在同一 `errors` 字符串数组，无字段级位置；日志同时缺多类字段时仍能一次报出多数，但缺结构化信息与样例；
  - `validateDevReport`/`validateTestReport` 在 `requireSections` 后继续检查，但缺章节时其内容检查（章节文本读取为空）可能只给主题级消息，不给“缺少哪几个必需章节”的完整清单；
  - `checkBuildToolchainSection`（`:149-183`）在章节缺失/占位时 `return`，不逐要素累加（有内容时才会逐要素报）；
  - `reconcile.reconciliationBlockers` 在 `registry.files.length===0` 时 `return`（`:75`），设计声明了文件清单但解析全失败时不报。
- `req_config`/`req_dev_start`：`configureCommands`（`create.ts:237-273`）先写 state 再对**本次输入**调用 `validateVerificationCommands`；`startDevelopment`（`dev.ts:195-209`）合并 `missingRequiredCommands` 与 `validateVerificationCommands` 一次报出，但每条命令仍只报首条语法问题；`req_verify` 的 `applyTargets`/`formatTarget`（`dev.ts:65-90`）对测试目标做注入字符拦截（`/"%^&|<>()`$;!*?{}\[\]/`）并在不安全时拒绝，但错误无期望样例。

结论：⑤ 的问题成立：“预检只做结构不做文法可解析性预检”需要拆成两层修正——(a) 暴露与校验器同源的文法（§3.1）；(b) 预检本身必须能收集全部独立问题、返回结构化字段与样例，并与真实提交同路径（§3.2）。

### 1.6 目标、非目标与设计原则

**目标**

1. 每种机器校验协议有**作者可读的单一来源**：逐字可复制的 valid 示例、invalid 示例及原因、行文法/必填字段/枚举/顺序/大小写/引号/计数规则、错误码、对应校验器；作者在简报/模板/`req_protocol`/`docs/PROTOCOLS.md` 看到的内容与校验器实际执行一致。
2. 提交前可预检且**一次列全部独立问题**，每条带 `type/code/location/expected/received/fixExample/protocol`；`dryRun` 不再 fail-fast；提供外部可调用 CLI；预计可通过的交付件只提交一次。
3. 对合理写法放宽（标题任意合理层级与编号、文件清单简写与目录/无扩展名/点文件、命令包装器与引号路径），同时明确“不放宽”的安全底线；旧文档/旧需求不被回归误伤。
4. 指纹按行为/测试/文档拆分，证据按槽位依赖矩阵判定；纯文档/AGENTS/说明修正不使行为验证证据失效；仍保留设计版本、评审范围、文档一致性、交付物审计等各自失效/重查语义，并防止 AI 通过分类声明绕过验证。

**非目标**

- 不改变门禁强度与验收语义（不减少必需证据、不取消真人接受项、不削弱评审范围/交付物审计/设计版本失效）。
- 不重写 OPT-01 结构化交付件/渲染、OPT-02 错误码注册表、OPT-03 生成器机制、OPT-07 适配器/flaky、OPT-09 缓存；只在协议注册与预检中调用/扩展。
- 不重写 TODO 78 的 `parsePathCell` 路径模型、TODO 84 的自动事实报告、TODO 85 的 HTML 重算与逐 UI 元素协议、TODO 86 的 before/after 指纹、TODO 59/51 的阶段证据矩阵与证据选择器、TODO 65/69 的评审 NA/digest；本设计只做接口衔接与增量字段。
- 不增加任意 shell 语法支持；不提供自动改写交付件/自动修复错误（只给样例，由作者修）。
- 不引入新需求级“作者声明文件类别”的开关，不允许 AI 自批文档类。

**设计原则**

1. **单一事实源**：协议规范（数据）+ 校验器（行为）只允许一处手写；示例是数据并双向校验，禁止在简报/模板/README 手抄示例文本（只允许生成渲染）。
2. **作者可见=校验器所用**：协议注册表的规则字段就是校验器常量来源；任何放宽/收紧先改协议版本与校验器，再自动反映到简报/模板/文档。
3. **累错、无副作用预检**：预检只读、收集全部独立问题、不写盘/不改状态/不发事件；依赖失败用 `suppressedBy` 标注而非静默跳过。
4. **确定性与保守**：变体规则可判定；歧义报错；未知/无法归类的路径按行为文件处理；无法解析的命令按不可执行报错。
5. **兼容分层**：旧需求/旧交付件走 legacy 匹配与旧指纹判定（行为不回归）；新需求/新证据走新协议与槽位矩阵；旧字符串错误保留，新增字段并行输出（OPT-02 兼容层）。

---

## 2. 统一基础模型（先定义一次，各条目复用）

### 2.1 协议注册表（Protocol Registry）

- **手写源**：`spec/protocols/<id>.json`（如 `smoke.log.json`、`artifact.sections.json`、`design.filelist.json`、`verify.commands.json`）。若 OPT-03 的 `spec/` 单一来源尚未落地，先在 `spec/protocols/` 落文件并由本设计的最小生成器 `scripts/gen-protocols.mjs` 编译；OPT-03 落地后由 `scripts/gen-spec.mjs` 一并编译（`spec/protocols/` 保持不变，不重复维护）。
- **生成物**：`src/generated/protocols.ts`（`export const PROTOCOLS`、`PROTOCOL_IDS`、`PROTOCOL_VERSION`、`protocolRuleTable` 等，文件头注明“生成，勿手改”）；`docs/PROTOCOLS.md`（作者视图全文，可读、逐字样例、错误码、校验器位置）。`npm run check`/CI 增加 `node scripts/gen-protocols.mjs --check`（与 OPT-03 `gen:spec --check` 合并方式见 §6）。
- **使用方**（同一份生成数据）：
  1. 校验器/解析器：读取规则常量（标记名、字段名、允许视口、扩展名/路径规则、命令禁用的操作符、槽位清单、章节规范表、错误码映射），不再各自硬编码字符串；
  2. 简报与模板：`src/service/common.ts` 的渲染函数 + OPT-03 占位符 `{{protocol:<id>}}` 生成“协议速查 + 逐字样例”附录；
  3. 工具 `req_protocol` 与 `scripts/protocol-check.mjs` 的输出；
  4. `docs/PROTOCOLS.md` 生成；
  5. 测试：`test/protocols-registry.test.mjs` 对 valid/invalid 示例与真实解析器做双向 drift 检查。

### 2.2 协议数据结构与版本

```ts
// src/protocol-registry.ts（生成数据之上只放纯查询/渲染/校验函数）
export type ProtocolId =
  | "smoke.log"
  | "artifact.sections"
  | "design.filelist"
  | "verify.commands"
  | "structured.block"      // 引用 OPT-01，示例/文法由 OPT-01 定义，此行只登记
  | "nfr.result"            // 引用 H5（NFR 测量 JSON）
  | "tc.evidence-map"       // 引用 I6/TODO 47
  | "contract.result";      // 引用 TODO 87/M6

export interface ProtocolExample {
  id: string;                // 例：smoke.http.ok / smoke.asset.missing-bytes
  title: string;
  /** 逐字可复制文本；valid 示例必须能被当前校验器接受，invalid 必须被拒绝 */
  text: string;
  /** invalid 示例：期望命中的错误码与规则键（drift 测试断言） */
  expectCode?: string;
  expectRule?: string;
  explanation?: string;
}

export interface ProtocolGrammar {
  /** 机器可校验的规则表：校验器直接读取（单一来源） */
  rules: Record<string, unknown>;
  /** 作者可读文法描述（由 rules 渲染/校验一致性） */
  lines: string[];
  /** 字段顺序要求：none=任意顺序；fixed=固定顺序（当前仅文档性要求，不拒绝） */
  fieldOrder?: "none" | "fixed";
  /** 大小写/引号/空白规则说明（进入错误提示） */
  lexical?: string[];
}

export interface ProtocolDefinition {
  id: ProtocolId;
  version: string;           // "1.0"；新增字段/放宽写入 minor，收紧/删除写入 major
  status: "active" | "deprecated";
  deprecatedBy?: string;
  appliesTo: string[];       // artifact-kind / 工具/命令范围
  owner: string;             // 功能所有者（模块）
  summary: string;
  grammar: ProtocolGrammar;
  examples: { valid: ProtocolExample[]; invalid: ProtocolExample[] };
  errorCodes: string[];      // 该协议可能产生的 code（登记进 ISSUE_CODES）
  sourceValidator: { module: string; symbols: string[] };
}

export const PROTOCOLS: Record<ProtocolId, ProtocolDefinition>;
export function protocolDigest(id: ProtocolId): string;
export function renderProtocolQuickRef(id: ProtocolId, opts?: { mode?: "standard" | "simple" }): string;
export function renderProtocolAppendix(ids: ProtocolId[]): string;
export function protocolRules<T = Record<string, unknown>>(id: ProtocolId): T;
```

- 示例与规则分离，但**校验器常量必须从 `grammar.rules` 读取**（如 `SMOKE_MARKERS`、`SMOKE_FIELDS`、`VIEWPORT`、`SECTION_SPECS`、`PATH_RULES`、`COMMAND_FORBIDDEN`），不允许另写一份。
- “协议速查”渲染（英文/中文均可，实施时固定模板）：`id@version`、适用对象、逐字 valid 示例块、invalid 示例 + 原因、硬约束清单（行文法/必填/枚举/顺序/大小写/引号/计数）、错误码列表、`req_protocol` 查询提示。
- 版本策略：`version` 采用 `major.minor`（初始 `1.0`）；新增可选字段/接受更多合理变体 → minor；收紧或拒绝旧的合法写法 → major 并在 README/MIGRATION 记录。`artifact.sections`/`design.filelist` 若仅放宽不改必填 → minor；`smoke.log` 扩展 M4 新标记作为 `2.0`（旧标记仍被接受，见 §5）。

### 2.3 生成视图、`req_protocol` 与简报/模板接入

**工具 `req_protocol`（新增，`index.js`）**

```jsonc
{
  "toolName": "req_protocol",
  "description": "查看机器校验协议的作者视图（文法、必填字段、逐字 valid/invalid 示例、错误码、校验器位置）。只读，可在任何阶段/角色调用；不写状态。不传 id 时列出全部协议 id 与版本。",
  "parameters": {
    "id": "协议 id，例如 smoke.log / artifact.sections / design.filelist / verify.commands（省略则列目录）",
    "requirementId": "可选；用于按当前需求执行模式/协议版本过滤"
  }
}
```

- 返回：协议摘要 + `id@version` + 逐字示例 + 硬约束 + 错误码 + 对应校验器符号；`id` 不存在 → `[ERR-PROTO-003]` 并列出可用 id；协议 deprecated → 显示替代协议与迁移提示。
- `req_brief` 在每个角色简报的 `## 交付件模板` 之后追加 `## 机器校验协议（作者速查）`：按 `ROLE_PROTOCOLS`/`STAGE_PROTOCOLS` 列出本角色**提交前必须符合**的协议 id@version 与 valid 示例（与 `renderProtocolAppendix` 同函数），并提示“完整文法/更多示例调用 `req_protocol(id="...")`；提交前可调用 `req_preflight` 一次列出全部问题”。`ROLE_PROTOCOLS`（初值）：

| 角色 | 协议 |
|---|---|
| req-clarifier | `artifact.sections`、`design.filelist`（若界面类需元素清单/映射） |
| req-designer-p1 / req-designer-p2 / req-quality-reviewer（简易设计） | `artifact.sections`、`design.filelist` |
| req-developer | `artifact.sections`、`verify.commands`、`smoke.log` |
| req-tester | `artifact.sections`、`verify.commands`、`smoke.log` |
| req-code-reviewer / req-test-code-reviewer | 不新增“作者协议”；评审用检查项（J1）不变，简报仅提示证据字段与 `smoke.log` 判定口径 |
| req-lead | 全部（`req_config` 的 `verify.commands`、`smoke.log`；委派前转达简报即可） |

- 交付件模板（`TEMPLATES`，`constants.ts:306`）：在相应模板的说明段保留一句“协议见本简报附录 / `req_protocol`”，由 `artifactTemplate`（`common.ts:222-233`）/`briefText`（`:374-572`）渲染附录，**不在模板正文硬编码示例**（避免三处漂移）。若 OPT-03 已落地，模板 spec 中使用 `{{protocol:smoke.log}}` 占位，在编译时展开。`dev-report` 模板（`constants.ts:805`）现有的 smoke 描述、`constants.ts:1718/1722/1729/1744`、`roles.js:26/248/291/323`、`common.ts:426-429/445/477`、`index.js` 的 `req_config` 描述均改为“一致性渲染/引用协议 id@version”，保留原有要点文案，不减少信息。
- **缺失/过期提示**：
  - 生成时：模板/简报引用了注册表不存在的协议 id → `gen-protocols --check` 失败（`ERR-PROTO-001`）；
  - 运行时：`renderProtocolAppendix` 遇到缺失 id → 简报渲染处显式输出 `[ERR-PROTO-001] 缺失协议 ...`（fail-closed，不静默省略），并在 `req_doctor` 报协议目录状态；
  - 需求创建时记录 `state.protocolVersions`（所有 active 协议 id@version 的摘要）；之后若协议升到新 major，新提交按新版本校验，简报显示“协议已升级”提示并给出旧/新示例差异；旧需求不强制回溯（见 §5）。

### 2.4 首批协议清单与内容

| 协议 id | 版本 | 适用对象 | 作者视图要点 | sourceValidator |
|---|---|---|---|---|
| `smoke.log` | `1.0`（当前标记）；M4/TODO 85 扩展为 `2.0` 时同属此 id | `req_verify(names=["smoke"])` 的证据日志 | 标记大写、每行独立、输出到 stdout/stderr（证据日志 `## stdout`/`## stderr` 块内）、`key=value` 空白分隔、顺序任意、值不含空格、字段清单/枚举/计数关系；HTTP 的 `status=200` 与 `mime` 必填、`url` 建议但解析器不强制；ASSET 的 `status/mime/bytes>0`；`SMOKE_ASSETS_OK count` 等于明细行数（`count=0` 仅在无外部资源时，按 TODO 38）；`SMOKE_BROWSER_OK viewport=1280x800 interaction=<≥2 字符>`；valid/invalid 逐字样例 | `src/smoke.ts`：`analyzeSmokeLog`、`smokeEvidenceBlockers` |
| `artifact.sections` | `1.0` | 所有交付件（clarification/feasibility/simple-design/design-p1/design-p2/dev-report/agents-guide/test-plan/test-report/hotfix-note） | 每类交付件必需章节的规范标题、别名、是否允许多节（功能需求等）、标题层级 `##`～`####`、编号写法（半角/全角数字、`§`、`第N章/节`、中文数字）、章节边界到下一个同级或更高级标题、忽略围栏/引用块、唯一/歧义规则、正文非空；逐字 valid 标题样例 + invalid（H3 误放、非功能需求误配、双节歧义）样例 | `src/validation.ts` 的 `requireSections`/各 `validate*`、`src/util.ts`、新 `src/section-matcher.ts` |
| `design.filelist` | `1.0` | design-p2/simple-design 的 MOD 路径列、界面元素映射“文件”列、交付文件清单“文件路径”列 | 一行多路径分隔符、显式目录列、同目录省略前缀基目录规则、`dir:` 目录项、`glob:` 通配、无扩展名/点文件/长扩展名（引用 TODO 78 L4 的 `parsePathCell`）、非法/占位报错不静默、`rawPath`/`resolvedPath` 展示、禁止 `..`/绝对路径/盘符/URL；valid/invalid 样例 | `src/design-paths.ts`、`src/design-registry.ts`、`src/ui-design.ts`、`src/reconcile.ts` |
| `verify.commands` | `1.0` | `req_config(commands=...)`、`req_dev_start` 配置自检 | 槽位枚举（build/unit/functional/lint/nfr/smoke/targeted）；必需槽位（build/unit/functional）；单行、无控制字符、引号配对；允许环境变量前缀、引号包裹的带空格路径、常见包装器（`npx`/`pnpm exec`/`npm exec`/`yarn`/`bunx` 等）、`&` PowerShell 调用前缀；禁止 `; && || | > >> < << 反引号 $( ${` 等注入/重定向；`{targets}` 仅 targeted 且不在引号内；可执行/本地脚本解析规则与错误示例；自动探测映射（`create.ts:51-91`） | `src/config-check.ts`、新 `src/command-grammar.ts`、`src/service/dev.ts`、`src/service/create.ts` |
| `structured.block` | 由 OPT-01 定义 | `req-artifact` 围栏块/结构化数据 | 本设计只登记 `id`、示例与错误码的来源；不重复定义 schema/渲染 | `src/artifact-parse.ts`（OPT-01） |
| `nfr.result` | 由 H5 定义 | `req_verify(names=["nfr"])` 输出 JSON | `id`/`scenario`/`metric`/`value`/`unit`/`aggregate`/`sampleCount`/`threshold`/`environmentHash` 必填、`planHash` 对齐等；引用 `docs/2026-12-18-nfr-test-evidence-design.md` §3.4/§4.4 | `src/nfr-measurement.ts`（H5） |
| `tc.evidence-map` | 由 I6/TODO 47 定义 | 测试计划/报告/结构化结果的 TC 映射 | TC 身份命名、人工映射列、JUnit/JSON/TAP 映射口径；引用设计文档，不另写解析器 | `src/test-tc-map.ts`（I6） |
| `contract.result` | 由 TODO 87/M6 定义 | 契约三端运行结果行 | 行文法与字段引用 OPT-07 适配器与 TODO 87；本设计只提供“行文法协议”这类扩展接入点 | `src/contract-runtime.ts` |

> `smoke.log` 的完整逐字样例（放入注册表 `examples.valid`，作者可直接复制）：

```text
SMOKE_HTTP_OK url=http://127.0.0.1:4173/index.html status=200 mime=text/html
SMOKE_ASSET_OK url=/assets/app.css status=200 mime=text/css bytes=1200
SMOKE_ASSET_OK url=/assets/app.js status=200 mime=text/javascript bytes=4200
SMOKE_ASSETS_OK count=2
SMOKE_BROWSER_OK viewport=1280x800 interaction=click:#submit
```

invalid 示例（每条在注册表中带 `expectCode/expectRule`）：`status=204`、缺 `mime`、`bytes=0`、`SMOKE_ASSETS_OK count=1` 配 2 条明细、小写 `smoke_http_ok`、`viewport=1440x900`、`interaction=x`、`status="200"`、只在命令头部出现标记而无 stdout/stderr 输出。

### 2.5 协议错误统一结构与错误码

```ts
// src/protocol-codes.ts（OPT-02 未落地前集中常量；落地后登记进 ISSUE_CODES）
export const PROTOCOL_CODES = {
  "ERR-PROTO-001": "协议定义缺失/非法（注册表或生成物）",
  "ERR-PROTO-002": "协议示例与校验器行为不一致（drift）",
  "ERR-PROTO-003": "协议/协议版本不支持或已废弃",
  "ERR-PROTO-004": "预检请求非法（未知协议/未知交付件/输入缺失）",
  "ERR-PROTO-005": "预检结果与提交/门禁结果不一致（内部不变量）",
  "ERR-PROTO-010": "必需章节多重匹配/歧义或伪标题",
  "ERR-PROTO-011": "标题层级/编号无法识别（附可复制规范标题）",
  "ERR-PROTO-020": "文件清单简写基目录歧义",
  "ERR-PROTO-021": "文件清单目录/通配项无匹配",
  "ERR-PROTO-030": "验证命令文法不可解析（包装器/引号/路径，rule 见 params）",
} as const;
export const CHANGE_CODES = {
  "ERR-CHG-001": "变更分类规则非法或规则摘要漂移",
  "ERR-CHG-002": "槽位证据矩阵定义非法/不一致",
  "ERR-CHG-003": "试图以作者声明覆盖行为类分类（绕过）",
  "ERR-CHG-004": "新证据缺少槽位指纹（enforced 模式）",
} as const;
```

- 既有错误码复用不重定义：缺章/空章/缺列等继续用各自域（`ERR-CLAR-*`/`ERR-DSGN-*` 等，OPT-02 迁移时赋码）；路径非法用 `ERR-DES-006/007`（TODO 78）；注入用 `ERR-SEC-002`；命令槽位/配置自检用 `ERR-CFG-001`/`ERR-EVID-001`；`ERR-PROTO-030` 只用于命令文法细节并在 `params.rule` 区分包装器/引号/路径。所有新文案以 `[ERR-...]` 开头，同时保留原有中文可读文本（旧测试断言文案子串仍成立，兼容层见 OPT-02）。

### 2.6 预检问题模型

```ts
// src/protocol-preflight.ts
export interface PreflightIssue {
  code: string;                 // "ERR-..."，映射见 §2.5；未知规则用既有域码
  severity: "error" | "warning";
  protocol: ProtocolId;
  protocolVersion: string;
  rule: string;                 // 规则键，例如 smoke.asset.bytes / sections.required / filelist.shorthand.base / commands.quote
  location: string;             // 可定位：artifact.md#功能需求:12 / smoke.log:L4 / files[2] / commands.smoke
  message: string;              // 人类可读文案（含原有旧文案文本）
  expected: string;             // 期望（字段/格式/取值）
  received?: string;            // 实际收到的片段（脱敏/截断）
  fixExample: string;           // 可直接复制的修正样例
  suppressedBy?: string;        // 依赖失败（如缺章节）导致的派生问题标记，不重复堆叠
}

export interface PreflightInput {
  kind?: ArtifactKind;          // 交付件预检
  content?: string;
  smokeLog?: string;            // 协议 P-01
  fileList?: { cell: string; directory?: string; allowGlob?: boolean; source?: string }; // P-03
  commands?: Record<string, string>; // P-04
  protocol?: ProtocolId;        // 单协议预检
  requirementId?: string;       // 可选：提供上游/state 以做交付件完整校验
}

export interface PreflightReport {
  ok: boolean;
  issues: PreflightIssue[];
  protocols: Array<{ id: ProtocolId; version: string; digest: string }>;
  rulesDigest: string;          // 与 OPT-09 rulesDigest 同源（含协议定义+校验器源码摘要）
}
export function preflight(input: PreflightInput, ctx: PreflightContext): PreflightReport;
export function preflightArtifact(state: RequirementState, kind: ArtifactKind, content: string): PreflightReport;
export function formatPreflightReport(report: PreflightReport, opts?: { compact?: boolean }): string;
```

- 每条问题的文本渲染：
  ```text
  [ERR-PROTO-030] (verify.commands@1.0, commands.quote) commands.smoke：引号不配对，无法解析命令。
    期望：引号成对；路径含空格时用双引号整体包裹
    收到：node --test "test/a.test.mjs
    示例：node --test "test/a.test.mjs"
  ```
- 预检只读：不写 state、不写文件、不追加 events、不改变 AGENTS.md；不调用 `req_verify`，不执行命令。
- 结果一致：`preflight.issues` 中 `severity==="error"` 的条目集合（按 `code+rule+location` 规范化）与真实提交拒绝时返回的错误集合相同（同一 `rulesDigest`）；`req_preflight` 与 `req_artifact(dryRun=true)` 使用同一函数。

### 2.7 变更分类与指纹模型

```ts
// src/change-class.ts（单一规则来源，扩展 deliverables.ts 的分类）
export type ChangeClass = "behavior" | "test" | "doc" | "artifact";
export interface ChangeClassification {
  path: string;                 // 规范化 repo 相对路径
  class: ChangeClass;
  rule: string;                 // 规则键（审计/门禁消息展示）
  reason: string;
}
export function classifyChange(file: string): ChangeClassification;
export function classifyChangeSet(files: string[]): ChangeClassification[];
export function changeClassRulesDigest(): string; // 规则表源码/生成摘要
export const CHANGE_CLASS_VERSION: 1;
```

```ts
// src/change-fingerprint.ts
export interface ChangeFingerprints {
  behavior: string;
  test: string;
  doc: string;
  base?: string;
  rulesDigest: string;          // 分类规则+指纹算法版本
  computedAt: string;
}
export function computeChangeFingerprints(state: RequirementState): ChangeFingerprints;
export function changedFilesByClass(cwd: string, base?: string): Record<ChangeClass, string[]>;
export function changeFingerprintFor(evidence: Evidence, deps: Array<"behavior" | "test" | "doc">): boolean;
```

- 计算口径（与现有 `codeFingerprint` 同样内容寻址，但按类别过滤）：对每类 C，
  `fp(C) = sha256(canonical({ version: 1, base, ruleDigest, committed: sha256(concat(sorted per-file `git diff --binary base..HEAD -- <C 文件>`)), dirty: sha256(sorted `{status, path, contentSha256OrAbsent}` 中 class=C 的 porcelain 项与未跟踪项) }))`。
  - `docs/REQ-*` 镜像、`.requirements/**`、`.opencode/**`、`.codegraph/**`、禁止入库产物不计入任何指纹（文档指纹只覆盖非过程类文档）。
  - 未跟踪文件读取内容哈希；已删除文件用 `absent`；重命名按旧+新路径的最大类别归入（见 §3.6 安全规则）。
- **槽位证据矩阵**（单一来源 `src/slot-matrix.ts`；与 TODO 59/I3 的阶段矩阵互补：I3 决定“某阶段缺哪些槽位”，本表决定“每个槽位比较哪些指纹”）：

| 槽位（`Evidence.kind`） | 依赖指纹 | 说明 |
|---|---|---|
| `build` | `behavior` | 构建配置/源码/脚本/锁文件变更即失效 |
| `unit` | `behavior` + `test` | 只改测试 → unit/functional 需重跑，build 不必 |
| `functional`/`test` | `behavior` + `test` | 全局回归用途/scope 语义仍按 I3/TS-19 |
| `lint` | `behavior` + `test` | 可选槽位 |
| `smoke` | `behavior` | 前端/静态资产按行为类；日志协议与浏览器接受按 TODO 3/85 |
| `nfr` | `behavior` + `test` | 另加 H5 的 `planHash`/`environmentHash` 新鲜度，不替代 |
| `targeted` | `behavior` + `test` | 另加 TS-19 的 linkedCase/affectedTests/fixedAt 规则 |
| `environment`/`mutation`（H4/I9 可选） | `behavior` + `test` | 仅按对应设计声明出现 |

- `Evidence` 扩展（全可选，与 Evidence v2 / 设计绑定字段合并在同一接口；不另建证据模型）：

```ts
export interface Evidence {
  // ...既有字段（id/kind/command/exitCode/fingerprint/...）与 Evidence v2/设计绑定字段...
  fingerprints?: { behavior: string; test: string; doc: string; rulesDigest: string };
  changeClassVersion?: 1;
  slot?: VerificationCommandName | "targeted";
}
```

- `req_verify`（`dev.ts:136-155`）新写入：`fingerprints`（命令完成时计算；before/after 按 TODO 86/M5 以本次 `behavior`/`test` 指纹记录）、`changeClassVersion`、`slot`；保留 `fingerprint = codeFingerprint(...)` 旧字段用于审计/旧调用方。旧证据（无 `fingerprints`）继续按旧 `fingerprint === codeFingerprint` 判定（legacy 兼容），新需求（`state.changeFingerprintMode==="slots"`，见 §5）新证据必须带 `fingerprints`，否则 `[ERR-CHG-004]`。
- 状态字段（可选）：`state.changeFingerprintMode?: "legacy" | "slots"`（新需求创建时写 `"slots"`；旧 state 缺省按 `"legacy"`）、`state.protocolVersions?: Record<string, string>`、`state.changeClassifierVersion?: 1`。

### 2.8 模块清单、职责、行数预算与依赖方向

| 模块 | 类型 | 职责 | 估算行数 | 依赖 |
|---|---|---|---|---|
| `spec/protocols/*.json` | 新增数据 | 协议唯一手写源（4 个核心文件 + 引用登记） | 数据 | 无 |
| `scripts/gen-protocols.mjs` | 新增 | 编译 `spec/protocols` → `src/generated/protocols.ts` + `docs/PROTOCOLS.md`，`--check` | ~180 | node:fs/path |
| `src/generated/protocols.ts` | 生成 | 注册表数据与版本 | — | — |
| `src/protocol-registry.ts` | 新增 | 查询/速查渲染/版本校验（纯函数） | ~170 | generated、types、util |
| `src/protocol-codes.ts` | 新增 | 协议/分类错误码常量与文案前缀（OPT-02 前单一来源） | ~50 | 无 |
| `src/section-matcher.ts` | 新增 | 标题树解析（围栏/引用块/层级/行号）、规范标题+别名匹配、歧义/依赖抑制 | ~230 | util、protocol-registry |
| `src/command-grammar.ts` | 新增 | 命令词法（引号/环境变量/包装器/操作符）、可执行与本地脚本解析、错误构造 | ~210 | util、protocol-registry、config-check 的 PATH 解析复用 |
| `src/design-paths.ts` | 已有（TODO 78）扩展 | 在 L4 的 `ParsedPath` 上增加目录列/同目录简写/`glob:`/`dir:` 扩展；`extractPathTokens` 兼容包装 | +80 | util |
| `src/protocol-preflight.ts` | 新增 | 交付件/smoke/文件清单/命令预检、问题归一化与去重/抑制、报告格式化 | ~280 | registry、section-matcher、design-paths、validation、smoke、config-check、command-grammar |
| `src/change-class.ts` | 新增 | 变更分类单一规则表（behavior/test/doc/artifact） | ~170 | deliverables、util |
| `src/change-fingerprint.ts` | 新增 | 三类指纹、变更文件按类列出 | ~170 | git、change-class、util |
| `src/slot-matrix.ts` | 新增 | 槽位→指纹依赖表、legacy 兼容判定 | ~110 | types、change-fingerprint |
| `src/service/preflight.ts` | 新增 | 工具服务入口（`req_preflight`/CLI 共用）、只读约束 | ~100 | protocol-preflight、store |
| `src/smoke.ts` | 改 | 规则常量改读注册表；按字段累加问题并附 code/rule/expected/示例；槽位指纹比较 | ~+80 | protocol-registry、change-fingerprint |
| `src/validation.ts` | 改 | 章节匹配走 `section-matcher`（legacy/enforced）；累错补充；问题归一化字段 | 按需 | section-matcher、protocol-registry |
| `src/ui-design.ts`/`src/design-registry.ts`/`src/reconcile.ts` | 改 | 走 `design-paths`（L4）；非法/简写问题显式入 registry.errors；空清单不再静默通过 | 按需 | design-paths |
| `src/config-check.ts` | 改 | 全部问题累加；词法/解析委托 `command-grammar` | 按需 | command-grammar、protocol-registry |
| `src/gates.ts` | 改 | `evidenceFingerprint` → 槽位判定（按矩阵比较 `evidence.fingerprints`）；保留旧字段兼容 | 按需 | slot-matrix、change-fingerprint |
| `src/service/dev.ts` / `clarify.ts` / `create.ts` / `common.ts` | 改 | verify 写指纹/槽位；artifactAction 接预检（dryRun 全量反馈）；brief 渲染协议附录；命令自检复用 | 按需 | preflight、protocol-registry、slot-matrix |
| `src/constants.ts`/`roles.js`/`index.js` | 改 | 模板/简报/角色文案引用协议 id；新增 `req_protocol`/`req_preflight` schema 与描述 | 按需 | — |
| `scripts/protocol-check.mjs` | 新增 | 外部预检 CLI（import `lib/` 同实现） | ~90 | lib |
| `docs/PROTOCOLS.md` | 生成 | 作者视图协议文档（`--check` 防漂移） | — | — |

依赖方向（禁止反向）：`types/util ← protocol-registry / change-class / section-matcher / command-grammar / design-paths ← change-fingerprint / slot-matrix / protocol-preflight ← validation / smoke / reconcile / config-check / gates ← service ← index.js / roles.js`。`change-class` 依赖 `deliverables`（同一规则域的扩展），`change-fingerprint` 依赖 `git`（只读 git 查询），不得被 `git` 反向 import。`preflight` 不 import `service`。

### 2.9 错误码登记与文案约定

- 新域码见 §2.5；全部以 `[ERR-...]` 开头，写入 OPT-02 `ISSUE_CODES`（`IssueDomain` 增 `"PROTO"`、`"CHG"`）与 `ISSUE_MESSAGES`；`docs/ISSUE-CODES.md` 由生成器体现。
- 兼容层：`ValidationResult.errors` 仍保持纯文案（不含 `[CODE]` 前缀，按 OPT-02 约定），新增 `issues?: ValidationIssue[]`；`formatValidation` 有 `issues` 时按 `- [ERR-...] ...` 输出，否则旧文案。预检报告直接使用 `PreflightIssue` 渲染。
- 每个 `PreflightIssue.fixExample` 必须来自协议注册表的 valid 示例或规则模板（不手写散落），drift 测试断言“示例非空且被当前解析器接受”。

---

## 3. 逐项设计

### 3.1 TODO 88：机器校验协议作者视图单一来源（P0）

#### 3.1.1 协议定义与生成流程

1. 新增 `spec/protocols/*.json`（内容形状见 §2.2/§2.4）；`smoke.log.json` 的 `grammar.rules` 至少包含：
   ```jsonc
   {
     "markerCaseSensitive": true,
     "markers": {
       "http": "SMOKE_HTTP_OK", "asset": "SMOKE_ASSET_OK",
       "summary": "SMOKE_ASSETS_OK", "browser": "SMOKE_BROWSER_OK"
     },
     "outputSections": ["stdout", "stderr"],
     "http": { "requiredFields": ["status", "mime"], "statusValue": "200", "urlRequired": false },
     "asset": { "requiredFields": ["status", "mime", "bytes"], "statusValue": "200", "bytesMin": 1 },
     "summary": { "requiredFields": ["count"], "countEqualsAssetLines": true, "allowZeroWhenNoAssets": true },
     "browser": { "viewport": { "width": 1280, "height": 800, "fractionSeparators": ["x", "×"] }, "interactionMinChars": 2 },
     "value": { "separator": "whitespace", "quotedValuesUnsupported": true, "order": "any" }
   }
   ```
2. `scripts/gen-protocols.mjs`：校验（id 唯一、version 合法、示例 id 唯一、错误码均在 `PROTOCOL_CODES`/既有域、`sourceValidator` 符号存在、valid/invalid 非空）→ 生成 `src/generated/protocols.ts` 与 `docs/PROTOCOLS.md`；`--check` 在内存生成并逐字节比较；缺/过期退出非 0。
3. 校验器改造：`smoke.ts` 的 `analyzeSmokeLog` 用 `protocolRules("smoke.log")` 替代硬编码字面量/正则视口；`validation.ts` 的 `requireSections` 表改为从 `artifact.sections` 读取（每 kind 的 `sections` 数组）；`design-paths`/`design-registry` 读 `design.filelist` 规则；`config-check`/`command-grammar` 读 `verify.commands` 规则。规则表与作者视图同源。
4. 作者视图渲染：
   - `renderProtocolQuickRef(id)`：输出“标记/字段/文法/必填/顺序/大小写/引号/计数/输出段/valid 示例块/invalid 示例+原因/错误码”；
   - `briefText` 追加 `## 机器校验协议（作者速查）`（按 `ROLE_PROTOCOLS` 过滤）；
   - `artifactTemplate` 在模板后追加所需协议附录（或由 OPT-03 占位符生成）；
   - `req_protocol` 返回同一渲染（可带 `verbose` 显示 rules 表）；
   - `docs/PROTOCOLS.md` 汇总全部协议与示例，README/`docs/SPEC.md` 链接它。

#### 3.1.2 drift（双向）测试

`test/protocols-registry.test.mjs`：

- 每个 valid 示例：对 `smoke.log` 调 `analyzeSmokeLog(text)` 得 `ok===true`；对 `verify.commands` 调 `validateVerificationCommand(slot, text, cwd)` 得 `[]`；对 `design.filelist` 调 `parsePathCell`/`preflight` 得无 error；对 `artifact.sections` 的示例文档对对应 `validate*` 不因示例章节报缺章（配合最小完整 fixture）。
- 每个 invalid 示例：解析器返回问题包含 `expectCode` 与 `expectRule`（通过 `PreflightIssue` 或 `ValidationIssue` 断言）；不允许“invalid 示例其实也被接受”。
- 每个协议：`errorCodes` 全部已登记；`sourceValidator.symbols` 在目标模块导出；`docs/PROTOCOLS.md` 与 `gen-protocols.mjs --check` 一致；简报/模板渲染文本中的示例与注册表逐字一致（对 `renderProtocolAppendix` 快照断言）。
- 每个模板/简报中引用到的协议 id 都在注册表内；`ROLE_PROTOCOLS` 覆盖所有作者角色。
- 反向：`analyzeSmokeLog` 的每个错误分支至少被一个 invalid 示例或专门测试覆盖；`validateVerificationCommand` 的每个错误分支同样（覆盖率以代码分支/错误码列表对照，不要求 100% 但新增规则必须配 invalid 示例）。

#### 3.1.3 需求侧与角色接入

- `index.js` 注册 `req_protocol`（§2.3）与 `req_preflight`（§3.2）；`roles.js` 作者 persona 增加“提交前先看协议速查；可用 `req_protocol` 查完整文法、`req_preflight` 预检”；`req_brief` 简报内的模板/指令文案同步（`common.ts:394-530` 里的 smoke 描述、`constants.ts:1718/1722/1729/1744`、`roles.js:26/248/291/323` 改为引用/渲染，不再各写一套文法）。
- `req_artifact` 提交成功/失败返回均显示本次校验使用的协议版本摘要（`protocols` 列表），便于复盘哪版协议被应用。
- 角色简报在协议版本升级（major）时输出差异提示与 `req_protocol` 查询建议；`req_doctor` 增加协议目录/版本检查行。

#### 3.1.4 验收/测试要点（TODO 88）

- smoke 全部字段/计数/大小写/引号/输出段规则在简报附录与 `req_protocol` 中逐字可见；模板说明与解析器无差异（快照 + drift 测试）。
- valid 示例可直接复制进 smoke 日志并通过门禁；invalid 示例分别被解析器以声明错误码拒绝。
- 修改协议 JSON 后 `gen:protocols --check` 失败、重新生成后简报/文档/校验器一起变化，不存在第二处手写文案。
- 所有作者角色简报含对应协议速查；新增 `req_protocol`（只读、无状态写入）；缺协议/过期协议有明确提示。

### 3.2 TODO 89：文法级预检与全量失败反馈（P0/P1）

#### 3.2.1 预检入口与调用关系

```text
req_artifact(kind, content, dryRun)
   ├─ 前置：角色/阶段/allowed/空内容（非文法问题，保持 throw）
   ├─ preflightArtifact(state, kind, content)
   │     ├─ validateArtifact(...)（结构+业务校验，OPT-02 issues）
   │     ├─ 协议文法检查：章节标题（P-02）、文件清单（P-03）、构建/工具链要素、结构化块（OPT-01 已落地时）
   │     └─ 合并/去重/抑制/排序 → PreflightReport
   ├─ dryRun=true → 永远返回报告文本（ok 也返回“校验通过（dry-run，未写入）；协议：…；警告：…”）
   └─ dryRun=false：report.ok=false → throw Error(报告全文)；ok → 写盘/事件（同现有）
req_preflight({kind,content,smokeLog,fileList,commands,protocol,requirementId})
   └─ preflight(...) 只读；不要求作者角色（只读、无状态写入）；未知输入 → ERR-PROTO-004
req_config / req_dev_start
   └─ preflightCommands(commands, codeDir)（与 req_preflight 的 commands 同一函数）
scripts/protocol-check.mjs
   └─ import('../lib/service/preflight.js') 等（与工具同一实现）
```

- `req_preflight` schema：`kind?`、`content?`、`protocol?`、`smokeLog?`、`fileList?: {cell, directory?, allowGlob?}`、`commands?`（对象）、`requirementId?`；至少提供一种主体，否则 `ERR-PROTO-004`。输出为 `formatPreflightReport` 文本（含 `ok:true/false`、`rulesDigest`、`protocols`、问题列表；可 JSON 化由脚本提供）。
- `req_artifact(dryRun=true)` 行为变化：出错时不再抛出，而是返回报告文本（首行 `预检未通过（dry-run，未写入，共 N 项）：`），并保留“校验通过（dry-run，未写入）”前缀用于成功兼容；真实提交仍 throw 完整报告（原有测试断言错误包含具体中文文案仍成立，因为消息保留旧文本）。`dryRun` 不写盘、不写 `AGENTS.md`、不写 `docs/<id>` 镜像、不发事件；与真实提交的“将写入”无关。
- 外部 CLI：`node scripts/protocol-check.mjs --kind dev-report --content path/to/dev-report.md [--requirement-id REQ-...] [--format json|text]`、`--smoke-log file`、`--file-list "src/ui/a.css, b.css" --dir src/ui`、`--commands '{"smoke":"npm run smoke"}'`；退出码 0=ok、1=有 error、2=用法/内部错误；不执行被校验命令、不写 state。CLI 与工具使用同一 `preflight` 函数和同一 `rulesDigest`（测试断言）。

#### 3.2.2 校验器累错/去提前返回改造清单

| 函数（现状） | 当前问题 | 改造 |
|---|---|---|
| `config-check.validateVerificationCommand`（`:95-141`） | 空/控制字符/操作符/引号/缺头/展开/工具不存在逐项 `return`，只报首条 | 改为收集全部**独立**问题（如控制字符与引号不配对同时报）；解析依赖失败（如引号不配对导致无法取 head）时只抑制依赖项并标 `suppressedBy`，其余仍报；改用 `command-grammar` 的 tokenizer；错误附 `expected/fixExample`（valid 示例来自 `verify.commands`） |
| `config-check.validateVerificationCommands` | 逐命令累加，但无槽位缺失合并 | 保留逐命令累加；调用方可与 `missingRequiredCommands` 合并成一次报告（`req_config` 仍只验本次输入，`req_dev_start` 合并全部） |
| `validation.requireTable`（`:185-211`） | 缺章节/缺表 `return []`，后续列/行检查与下游依赖检查拿不到信息 | 返回 `{table, rows, blockedBy}`；缺章节/缺表产生一条根因问题，列/行问题 `suppressedBy` 该根因不重复；调用方继续执行不依赖该表的其它检查 |
| `validation.findSection`/`sectionText`（`util.ts:138-152`、`validation.ts:286-288`） | 首匹配、无歧义提示 | 新 `section-matcher` 返回 `{matches, chosen?, issues}`；单值章节多次顶层匹配报 `ERR-PROTO-010` 并列出全部位置；legacy 模式保持首匹配（§3.3） |
| 各 `validate*` 的 `requireSections`（`:62-77`） | 已累加但只报“缺少章节 X” | 缺章问题附 `expected`（规范标题+允许层级/编号+别名）与 `fixExample`（规范标题行）；多缺章一次列全；歧义/层级问题单独报 |
| `design-registry.extractRequirementEntries` / `extractSectionTable` / `extractContractTable` / `extractSimple`（`:309-383/433-461/526-609`） | 缺章节/缺表即 `return`；不同抽取器各自早退，缺失信息分散 | 所有抽取器统一收集 `{section, table, errors}`；缺章节与缺表只报一条根因（后者 `suppressedBy`），其余抽取器继续；`buildDesignRegistry` 汇总全部 errors（现有 `registry.errors` 已被 `validate*` 合并 `out.errors.push(...designRegistry.errors)`） |
| `design-registry.addFile`（`:139-150`） | 非法路径/空静默 return，不记录 | 委托 `design-paths.validateDeclaredPath`：非法 → `invalidFiles` + `errors`（`ERR-DES-006/007`，含 `rawPath`）；占位 → 按 TODO 78 规则报错/告警，绝不静默 |
| `ui-design.extractPathTokens`（`:200-213`） | 匹配失败静默跳过；绝对路径/URL 截断误用 | 保留导出签名作为 `design-paths.parsePathCell` 的兼容包装；新增 `extractPathEntries` 供 registry/UI 拿 `rawPath/resolvedPath/form`；删除原正则猜测 |
| `reconcile.reconciliationBlockers`（`:71-99`） | `registry.files.length===0` 直接返回；仅报解析后路径 | 若设计存在交付清单/模块路径章节但无任何合法文件且未声明“无交付文件/不适用”，报 `ERR-IMPL-001`（与 TODO 78/84 一致）；错误显示 `rawPath` 与 `resolvedPath` 不一致时的原写法；`invalidFiles` 一律阻断 |
| `smoke.analyzeSmokeLog`（`:70-145`） | 错误为字符串数组，字段级位置/样例缺失；缺 markers 只报一条合并消息 | 按标记/行/字段生成 `PreflightIssue`（`protocol:"smoke.log"`、`location:"smoke.log:L<n>"`、`rule`、`expected`、`fixExample`）；保留 `errors` 字符串派生（兼容旧测试/调用方）；增加小写标记的专门提示与“标记只出现在命令头部/非输出段”的提示；`analyzeSmokeLog` 返回增加 `issues`（可选字段，旧字段不变） |
| `validation.checkBuildToolchainSection`（`:149-183`） | 章节缺失/占位提前 return，不逐要素列 | 章节缺失/占位报根因；有正文时逐要素累加（现有行为保留）并为每个要素附 expected/示例（来自模板 §8）；不因一处要素缺失抑制其它要素 |
| `ui-validation`/`validation.validateUi*` | 依赖 `matchingSectionBodies` 的 `includes` 匹配 | 随 `section-matcher` 切换；多章节合并/歧义规则同 §3.3 |
| `validation.validateArtifact` 及各 `validate*` | 大体累加；个别函数 `return`（见上） | 保持累加；所有 `out.errors.push` 迁移为 `pushIssue`（OPT-02 后）或临时 `pushProtocolIssue`，带 code/rule/location/expected |

- 抑制与去重规则：同 `(code, rule, location)` 去重；派生问题（如缺表格导致缺列/缺行/引用检查）设 `suppressedBy` 并降低渲染优先级/默认折叠；根因问题必须位于输出最前；排序按文档行号→章节顺序→问题类型，保证同一输入输出稳定。
- `formatValidation`/`formatPreflightReport` 均附协议 id@版本与 `rulesDigest`（后者放报告末尾，便于作者/测试确认与门禁同版本）。

#### 3.2.3 预检覆盖场景与示例

| 场景 | 触发输入示例 | 期望输出（一次给出） |
|---|---|---|
| 缺章 | dev-report 无「已知问题」且有额外缺章 | 每个缺章一条（`expected: "## 4. 已知问题"`、`fixExample`），全部列出 |
| 层级/编号不匹配 | `### 3.1 功能需求` | 在 enforced 下接受（§3.3）；若标题既非规范名也非别名 → `ERR-PROTO-011` 附可复制的规范标题 |
| 字段缺失/值非法/顺序 | smoke 单行缺 `mime` 且 `bytes=0`，另一行 `status=204` | 三条字段问题（同一行可多条），每条带行号、期望值、可复制整行样例；字段顺序不作为错误 |
| 表格列缺失 | `功能需求` 表缺 `优先级` 且两行 `ID` 非法 | 缺列 1 条 + 每行 ID 非法各 1 条，一次全出 |
| 路径无法解析/非法 | 单元格含 `../x.ts`、`/etc/foo.ts`、`Dockerfile`、`src/ui/a.css, b.css` | 非法路径保留 `rawPath` 报 `ERR-DES-006`；`Dockerfile` 在 TODO 78 落地后合法；简写解析为 `src/ui/a.css`+`src/ui/b.css` 并在预检预览；多目录歧义报 `ERR-PROTO-020` 并给完整写法样例 |
| 命令不可解析 | `node --test "a.test.mjs`（引号不配对）且工具 `nope` 不存在 | 逐条列出文法/解析问题（依赖抑制作标注）与期望样例；`req_config` 不落盘失败配置 |
| dryRun 一致性 | 同一错误交付件分别走 `req_artifact(dryRun=true)`、真实提交、`req_preflight`、CLI | 规范化后 error issue 集合完全相同；`rulesDigest` 相同；dryRun/预检不写 state/文件（测试断言） |

### 3.3 TODO 90a：章节标题变体与匹配规则（协议 P-02）

**目标**：作者可以把必需章节写成常见编号/层级（如 `## 3. 功能需求`、`### 3.1 功能需求`），校验器按关键词与结构确定章节、不再误收“非功能需求”，并在多义时明确报错。规范模板标题不变（`要求保留规范模板标题`）。

**新解析器 `src/section-matcher.ts`**（替代校验路径里的 `parseSections`+`findSection`；旧导出保留兼容）：

```ts
export interface HeadingNode {
  level: 2 | 3 | 4;            // 只识别 2..4；H1 作为文档标题不参与章节匹配（除非规范允许）
  line: number;                // 1-based
  rawTitle: string;
  normalized: string;          // 去编号/标记/空白后的标题关键词文本
  body: string;                // 到下一个同级或更高级标题（不含）
  children: HeadingNode[];
}
export interface SectionSpec {
  key: string;                 // "功能需求"
  title: string;               // 规范标题（模板用）
  aliases?: string[];          // 现有别名原样迁入
  multi?: boolean;             // 是否允许多节（功能需求/基线需求可多表多节）
  minLevel?: 2 | 3; maxLevel?: 3 | 4;
  allowParentheticalSuffix?: boolean; // 例如「功能需求（含验收）」
}
export interface SectionMatchResult {
  matches: Array<{ node: HeadingNode; via: "title" | "alias"; score: number }>;
  chosen?: HeadingNode;        // 单值节：仅唯一匹配时给出
  issues: PreflightIssue[];    // 缺失/空/歧义/层级错误
}
export function parseHeadingTree(markdown: string, opts?: { minLevel?: number; maxLevel?: number; ignoreFences?: boolean }): HeadingNode[];
export function matchSections(markdown: string, specs: SectionSpec[], opts: { mode: "legacy" | "enforced" }): Record<string, SectionMatchResult>;
```

**确定规则**

1. **层级**：识别行首 0～3 个空格的 ATX 标题 `##`/`###`/`####`（`enforced` 下 2～4 级）；`#`（H1）仅作为文档标题，不当作必需章节匹配（可选：若规范声明某节允许 H1，则允许，但当前交付件不使用 H1 做必需章节）；`#####` 不识别。
2. **忽略伪标题**：围栏代码块（`` ``` `` / `~~~`，按配对开关，支持 info 字符串）内、引用块行（`^>\s*`）、HTML 注释块、表格行内的 `##` 文本一律不产生章节。
3. **标题规范化**（`normalizeHeadingTitle`）：去掉行内强调/反引号/首尾空白；**只去行首编号**（一个或多个）：`§`+数字（`§3`/`§3.1`）、`\d+(\.\d+)*[.、:：]?`、`[（(]\s*(?:\d+|[一二三四五六七八九十]+)\s*[）)]`、`第\s*(?:\d+|[一二三四五六七八九十]+)\s*[章节部分]`、`[一二三四五六七八九十]+[、.．]`、全角数字同样处理；去空白与 `:：*_`` `；**不再全局删除标题中间的数字**。去掉行尾可选的 `（...）`/`(...)` 说明前先保留完整规范化文本用于 `allowParentheticalSuffix` 判定。
4. **匹配**（`enforced`）：`normalized === canonical` 或等于任一 alias；或配置 `allowParentheticalSuffix` 且 `normalized` 以 `canonical`/alias 开头且紧随 `（`/`(`（如 `功能需求（含验收）`）。**禁止任意子串/前缀匹配**：`非功能需求`、`功能需求变更历史`、`范围外说明` 均不匹配 `功能需求`/`范围外`；这些若被作者当作对应章节需改标题，错误里给出规范标题示例。匹配优先级：canonical 精确 > alias 精确 > 允许的后缀；同一规范节的多匹配判定见下。`legacy` 模式保持当前 `includes/startsWith` 与 level-2 行为（旧需求不回归）。
5. **章节边界**：正文到下一个**同级或更高级**标题（`level <= node.level`）截止；因此 `### 3.1 功能需求` 的正文不会吞掉后续 `## 4.`，而 `## 3. 功能需求` 下的 `### 3.1 ...` 属于其正文。匹配以最外层匹配为准：若一个匹配节点的后代中再次出现同一 canonical 标题，不再把后代当作第二个匹配（避免父节+同名子节误报歧义）。
6. **多匹配/歧义**：
   - `multi:false`：顶层（非嵌套于另一匹配节内）匹配 >1 → `ERR-PROTO-010`，列出全部 `line/title`，`fixExample` 给“合并为一个 `## <规范标题>` 章节，多张表放在同一章节内”的样例；`chosen` 不设置，依赖该节的检查标 `suppressedBy`；`multi:false` 且匹配为 0 → 缺章错误（既有码/文案 + expected/fixExample）。
   - `multi:true`（如功能需求/基线需求）：允许多个顶层精确匹配，全部合并（与 `baselineSections`/`design-registry` 当前多节合并一致）；每个匹配节正文都参与；若某匹配节只有标题无内容/无表 → 该节单独报空，不影响其它节。
   - 同一层重复标题（完全同名）在 `multi:false` 下按歧义处理；`multi:true` 下允许并合并。
7. **层级提示**：`### 3.1 功能需求` 现在直接匹配成功，不要求作者改成 H2；若同一节既是 `## 3. 背景` 的子节又匹配规范节，仍按 4/5 取该 H3 节正文（作者原意即该节）。若作者把 `# 功能需求` 写成 H1 → 报 `ERR-PROTO-011`，说明“必需章节须用 `##`～`####`；当前标题在 H1”。
8. **空章节**：只有标题、正文（去空白/去子标题说明后）为空 → 既有“章节内容为空”错误 + expected（给最小内容示例/“不适用：理由”允许形式）。

**作者侧示例（`artifact.sections` 的 valid/invalid 示例同步）**

| 输入 | enforced 结果 |
|---|---|
| `## 3. 功能需求` | 匹配 `功能需求` |
| `### 3.1 功能需求` | 匹配 `功能需求`（正文到下一个 H2/H3） |
| `## 三、功能需求` / `## §3.1 功能需求` / `## ３. 功能需求` | 匹配 |
| `## 功能需求（含验收）`（若该节 `allowParentheticalSuffix`） | 匹配 |
| `## 非功能需求` | 不匹配功能需求；若该交付件需要 NFR 节，需用其规范标题（`非功能指标`/`NFR 与设计响应` 等） |
| 围栏内 `## 功能需求` | 忽略（不算章节，不算匹配） |
| 两处 `## 功能需求`（`multi:false`） | `ERR-PROTO-010` 列出两处行号 |
| `## 功能需求` 下拆两张表（同节） | 正常（`parseAllTables` 仍读全部表；单表章节的 `validateTestReport` 等保持首表语义） |
| 正文里提到“功能需求”四个字 | 不影响（只匹配标题行） |

**与现有校验器/注册表的衔接**

- `requireSections`、`requireTable`、所有 `sectionText`/`findSection` 调用在 `enforced` 下改走 `matchSections`；`ui-design.matchingSectionBodies`、`design-registry.matchingSections` 同步（它们当前 `includes` 合并匹配，改为 `SectionSpec.multi` 语义）。`parseSections` 保留为 legacy API（并补围栏过滤？——为兼容旧测试，保留旧行为；新代码不调用）。
- 模式选择：新需求（`state.protocolVersions` 记录为当前协议，或无旧字段且创建于升级后）用 `enforced`；旧 state 缺失记录用 `legacy`。`designConsistencyMode==="enforced"` 时强制 `enforced`。迁移时旧交付件不被新规则拒绝（旧需求 legacy，新需求新规则；升级需求经 CR/重新提交后按新规则，因为模板/简报已同步）。
- 旧 `normalizeTitle` 不删除（其它地方仍用），新解析器使用自己的 `normalizeHeadingTitle`；两者一致性测试用样例表固定。

### 3.4 TODO 90b：文件清单路径简写与合法变体（协议 P-03，复用 TODO 78 L4）

**前置**：`src/design-paths.ts` 的 `parsePathCell`/`validateDeclaredPath`/`ParsedPath`（TODO 78 §3.3）是唯一路径解析与安全校验实现；本设计只扩展其“同目录简写/目录列/通配”，不新建解析器。

**扩展后的写法（全部先过 L4 的安全校验）**

1. **一行多路径**：分隔符 `、`、`，`、`,`、`;`、`；` 与空白；反引号包裹的整段视为一个路径 token（支持带空格路径，如 `` `src/my ui/a.css` ``）。
2. **目录列**：表格新增/已有 `目录` 列（列名别名 `基目录`/`所在目录`）时，该行“文件”列中的裸文件名/相对短名以该目录为基目录解析（`row[目录]` 也走 `validateDeclaredPath` 校验为仓库内相对目录）。
3. **同目录省略前缀简写**（无目录列时）：在一个路径单元格内，按 token 顺序维护 `currentDir`（初始为空=仓库根）：
   - 遇到含目录段的路径（`src/ui/a.css`、`dir:src/ui/`、`src/ui/`）→ 更新 `currentDir` 为它的目录（目录项本身也登记）；
   - 裸 token（不含 `/`、非 `dir:`/`glob:`/URL/占位符）→ 若 `currentDir` 非空，解析为 `currentDir + "/" + token`；否则为仓库根路径；
   - `./b.css` 在已有 `currentDir` 时解析为 `currentDir + "/b.css"`；没有 `currentDir` 时为根 `b.css`；
   - **歧义报错**：同一单元格/同一行内出现 ≥2 个不同的目录限定路径（如 `src/ui/a.css, src/api/b.ts, c.ts`）时，后续裸 token 的基目录不唯一 → `ERR-PROTO-020`，列出候选目录与完整写法样例（`src/ui/c.ts` 或 `src/api/c.ts`）；裸 token 出现在任何目录限定 token 之前时按根解析并给 warning（可接受，但预检会提示实际解析结果）；任何 `..` 段仍按 L4 报 `ERR-DES-006`，绝不做“相对当前目录再跳出”的猜测。
   - **保守性**：简写只对“路径单元格/文件列”生效（`design.p2` 模块表路径列、UI 映射“文件”列、交付文件清单“文件路径”列）；正文段落不做简写推断；不确定时作者写全路径即可通过。
4. **目录项**：`dir:src/ui/`、尾部 `/`/`\` 显式目录（L4 `kind:"dir"`）；也允许 `目录` 列本身作为目录声明。目录在 `reconcile` 检查存在且非空（既有目录语义）。
5. **通配**：仅接受显式 `glob:<repo 相对通配>`（如 `glob:src/ui/*.css`、`glob:src/**/*.vue`）；`*`/`**`/`?` 只在 `glob:` 前缀后有效，未加前缀的 `*` 仍按 TODO 78 作为占位符报错（避免与占位符混淆）。`glob:` 的 `**` 仅匹配仓库内路径；`reconcile` 展开（使用仓库相对、不跟随符号链接逃逸）至少匹配 1 个文件否则 `ERR-PROTO-021`；展开结果写入 registry（`form:"glob"`、`matches`）并在预检中预览。
6. **无扩展名/点文件/长扩展名/带空格**：完全由 L4 支持（`Dockerfile`、`Makefile`、`.nvmrc`、`.env.example`、`x.configuration`、反引号路径）；`extractPathTokens` 兼容包装返回 `resolved`，不再限制 1～8 位扩展名。
7. **占位符**：`src/...`、`<path>`、`...`、`*`（未加 `glob:`）、模板词等按 L4 规则：不进入 `files`，`enforced` 报错/`legacy` 警告，绝不静默通过。
8. **非法/逃逸**：绝对路径（`/`、`\`、`C:`、URL、`node:` 等）、任何 `..` 段、空段、NUL/控制字符、尾部点/空白 → `ERR-DES-006`（合法但类型冲突如 `file:` 带尾斜线 → `ERR-DES-007`）；保留 `rawPath` + `resolvedPath`（`path`）在错误与 registry 中，**不清洗**成另一个路径。

**数据模型增量**（在 TODO 78 `ParsedPath` 基础上）

```ts
export interface DesignPathEntry extends ParsedPath {
  rawPath: string;             // 作者原始写法（保留）
  path?: string;               // 规范化后的仓库相对路径（合法时）
  resolvedFrom?: "explicit" | "directory-column" | "shorthand" | "glob" | "dir-prefix";
  baseDir?: string;            // 简写基目录（审计/错误展示）
  matches?: string[];          // glob 展开结果（reconcile 时填）
}
```

**示例**

| 作者写法 | 解析结果 | 结果/说明 |
|---|---|---|
| `src/ui/a.css, b.css` | `src/ui/a.css`、`src/ui/b.css` | 同一单元格只有一个目录 → 简写继承；预检预览两个 resolved 路径 |
| `src/ui/a.css、src/ui/b.css` | 两个完整路径 | 通过 |
| `a.css, b.css`（无目录列/无目录限定） | 根 `a.css`、根 `b.css` | 合法但预检 warning 提示“按仓库根解析；如非根请写全路径” |
| `目录=src/ui`，`文件=a.css, b.css` | `src/ui/a.css`、`src/ui/b.css` | 目录列显式基目录 |
| `src/ui/a.css, src/api/b.ts, c.ts` | 前两合法；`c.ts` 基目录不唯一 | `ERR-PROTO-020`，样例 `src/ui/c.ts` 或 `src/api/c.ts` |
| `dir:src/ui/` | 目录项 `src/ui` | reconcile 检查目录存在且非空 |
| `glob:src/ui/*.css` | 展开为匹配文件；无匹配 → `ERR-PROTO-021` | 占位符 `*.css`（无 `glob:`）仍报占位错误 |
| `../x.ts`、`/etc/foo.ts`、`C:\x\y.ts` | 不合法，保留 raw | `ERR-DES-006`（不再截断成 `etc/foo.ts`/`y.ts`） |
| 模板 `src/...` | placeholder | enforced 报错，提示替换为真实路径 |
| 无扩展名 `Dockerfile`、点文件 `.nvmrc` | 合法文件 | 由 L4 路径模型接受 |

**消费方同步**：`ui-design.uiMappingRows`/`uiDeliveryFileRows` 使用 `parsePathCell`（含目录列信息）；`design-registry.addFileRows`/`addModuleFiles`/`addUiDesignFiles` 同样；`reconcile` 使用 `DesignPathEntry`（文件/目录/glob）；`review-scope.designDeclaredFiles` 只取合法 `path`（glob 纳入前缀匹配/展开结果）；错误消息统一显示 `rawPath`（若有 `resolvedPath` 一并显示）。

### 3.5 TODO 90c：验证命令文法与包装器（协议 P-04）

**现状与目标**：`config-check.ts` 已有槽位、单行、操作符开头、引号配对、可执行存在性检查（`executableHead`/`hasExecutableOnPath`），但对带空格引号路径、环境变量与引号混用、PowerShell `&` 调用、包装器链解析不完整或误拒；且多问题只报首条。目标是**静态解析作者意图并给出可执行/本地脚本解析结果**，不执行命令。

**词法与安全规则（`src/command-grammar.ts`）**

1. 去除首尾空白；含 `\r`/`\n`/`\0` 或其他控制字符 → `ERR-PROTO-030`（`commands.control`）。空命令单独报（既有槽位错误）。
2. 分词（`splitCommandLine`）：支持单/双引号（同一命令内配对；未闭合 → 报错并给样例）、反斜杠转义（Windows 路径中 `\` 作为路径分隔符保留，不吞字符；引号内 `\"` 允许）；`{targets}` 记录为占位 token 并记录是否位于引号内。
3. 禁止项（引号外）：`;`、`&&`、`||`、`|`、`&`（仅允许作为 PowerShell 调用前缀出现在命令最开始且后跟非空 token）、`>`、`>>`、`<`、`<<`、反引号、`$(`、`${`、`%CD%` 类命令替换一律不允许；命中 → `ERR-PROTO-030`（`commands.injection`）并提示 `ERR-SEC-002` 语义；给出“拆成单条命令/在 build 脚本中实现”的样例。
4. 环境变量前缀：允许 `^[A-Za-z_][A-Za-z0-9_]*=`（值可用引号，不含控制字符/操作符），跳过取可执行头；示例 `PYTHONPATH=src pytest -q`、`NODE_ENV=test "C:\Program Files\nodejs\node.exe" scripts/check.mjs`。
5. 可执行头解析：首个非环境变量、非调用前缀的 token（去引号后）；支持：
   - 绝对/相对/带空格引号路径（按 `codeDir` 解析相对路径；Windows 兼容 `/` 与 `\`，检查 `.exe/.cmd/.bat/.com` 与 `PATHEXT`、`.ps1` 仅在由 `pwsh`/`powershell` 调用时作为参数校验）；
   - PATH 中的可执行（现有 `hasExecutableOnPath` 逻辑复用，修正带空格路径与引号）；
   - 包装器（`npx`、`npm exec`、`pnpm exec`/`pnpm dlx`、`yarn`、`yarn exec`、`yarn dlx`、`bunx`、`bun x`、`node`、`deno run`、`python`/`python3`/`py`、`pwsh`/`powershell`、`bash`/`sh`、`cmd /c`、`corepack`）：解析**包装器本体**是否可执行；若包装器参数中的第一个目标看起来是本地路径（含 `/` 或 `\` 或以 `./` 开头且非 `@scope/name` 包名）或由 `-File` 等参数指定了本地脚本，则检查该脚本相对 `codeDir` 存在（不存在 → `ERR-PROTO-030`，给出期望样例）；裸包名/脚本名无法静态验证，不报错。
   - `npm run <script>`/`pnpm run <script>`/`yarn <script>`/`bun run <script>`：若 `codeDir/package.json` 可读，校验 script 存在（不存在 → `ERR-PROTO-030`，列出可用 scripts）；`package.json` 不可读则跳过该增强检查。
   - `SHELL_BUILTINS` 白名单保留（`echo`/`cd` 等），仅用于不需要可执行文件的占位命令，不改变执行语义。
6. `{targets}`：仅 `targeted` 槽位允许，且必须位于引号外；非 targeted 槽位出现 → `ERR-PROTO-030`（`commands.targets-slot`）；命令含多个 `{targets}` 允许（现有 `applyTargets` 全量替换）；目标参数仍由 `formatTarget`（`dev.ts:65-79`）做注入字符拦截（逐目标报全部不安全目标，不只第一个）。
7. 解析失败/工具不存在：`ERR-PROTO-030`（或既有 `ERR-CFG-001`/`ERR-EVID-001` 兼容文案）附 **parsed head / 包装器链 / 期望写法样例 / `verify.commands` valid 示例**；不得因解析失败去“猜测”换一个可执行名。
8. 自动探测（`create.ts:51-91`）输出均满足语法（`npm run build` 等）；协议注册表记录自动探测映射，供文档与错误提示复用。`req_config`：先 `preflightCommands` 全量校验本次输入，再写 state（避免失败写入）；`req_dev_start` 合并 `missingRequiredCommands` 与全量命令问题一次报出。

**示例**

| 写法 | 结果 |
|---|---|
| `npm run build` | valid（npm 存在且 `package.json` 的 `build` 存在则更严格通过；否则按可解析失败报） |
| `npx vitest run` / `pnpm exec vitest run` / `yarn test` / `bunx vitest run` | valid（包装器在 PATH；不静态验证包是否安装） |
| `node --test "test/*.test.mjs"` | valid（引号内通配由 shell 展开；语法合法） |
| `PYTHONPATH=src pytest -q` | valid |
| `"C:\Program Files\nodejs\node.exe" scripts/check.mjs` | valid（引号整体为一个 token；脚本相对 codeDir 存在） |
| `& "C:\Program Files\PowerShell\7\pwsh.exe" -File build/check.ps1` | valid（仅命令开头 `&`；`build/check.ps1` 存在） |
| `npm run test:targeted -- {targets}`（targeted 槽位） | valid；其他槽位 → 报错 |
| `npm test; rm -rf /` / `node x | tee log` / `npm test > out.txt` / `node test.js && node x` | invalid（注入/重定向/链式） |
| `node --test "test/a.test.mjs` | invalid（引号不配对，期望样例完整引号） |
| `npx` / `npm run`（缺目标） | invalid（包装器缺参数，样例 `npx vitest run` / `npm run build`） |
| `PYTHONPATH=src`（只有环境变量） | invalid（缺少可执行命令名） |
| `$(which node) test.js` / `` `node` test.js `` | invalid（命令替换） |

### 3.6 TODO 91：行为/非行为变更指纹拆分与重验槽位（P1）

#### 3.6.1 分类规则单一来源（`src/change-class.ts` 扩展 `deliverables.ts`）

- 先调用 `classifyDeliverable`（`deliverables.ts`）：禁止入库过程/结果产物 → `class = "artifact"`（不进入任何指纹；它仍受交付物审计约束）；允许入库的再按以下规则归类。**规则按路径位置/文件名判定，不按作者声明**；未匹配/未知 → `behavior`。
- 规则顺序（先命中先定）：

| 顺序 | 规则键 | 路径特征 | 类别 | 说明 |
|---|---|---|---|---|
| 1 | `change.test.dir` | `^(tests?|__tests__|spec|e2e)/` 或路径段命中（`isTestPath`，`git.ts:318-324`） | `test` | 测试源码/夹具/快照（含 `__snapshots__`） |
| 2 | `change.test.file` | `*.test.*`、`*.spec.*`、`conftest.py`（根或测试目录） | `test` | 测试文件/夹具 |
| 3 | `change.test.config` | 根/测试目录的 `jest.config.*`、`vitest.config.*`、`playwright.config.*`、`cypress.config.*`、`pytest.ini`、`.mocha*` | `test` | 仅影响测试执行；若同时被构建使用（同名在构建配置表）→ 归行为，默认保守 |
| 4 | `change.runtime.asset` | `src/**`、`lib/**`、`app/**`、`public/**`、`static/**`、`assets/**`、`resources/**`、`templates/**`、`locales/**`、`migrations/**`、`schemas/**` 下任意文件（**含 `.md`/`.json`/`.html`/`.css`/图片**） | `behavior` | 运行时资源/模板/配置即使后缀是 `.md` 也算行为 |
| 5 | `change.build.script` | `build/**`（根构建脚本目录）、`scripts/**`、`Makefile`、`GNUmakefile`、`CMakeLists.txt`、`Dockerfile`、`*.sh/*.ps1/*.bat/*.cmd`（非测试目录） | `behavior` | 构建/清理脚本纳入验证与评审（E2/N2） |
| 6 | `change.build.config` | 根/模块清单与构建配置：`package.json`、`pyproject.toml`、`Cargo.toml`、`go.mod`、`pom.xml`、`build.gradle*`、`requirements*.txt`、`tsconfig*.json`、`vite/webpack/rollup/esbuild/babel` 配置、`*.lock*`/`Cargo.lock`/`go.sum`/`pnpm-lock.yaml`/`yarn.lock`/`package-lock.json`、`rust-toolchain*`、`.nvmrc`、`.node-version`、`.tool-versions`、`.python-version` | `behavior` | 依赖/工具链/构建配置影响构建与测试 |
| 7 | `change.doc` | 根 `README*`/`AGENTS.md`/`CHANGELOG*`/`CONTRIBUTING*`/`LICENSE*`/`NOTICE*`/`AUTHORS*`；`docs/**`（除 `docs/REQ-*` 过程镜像）、`doc/**`、`documentation/**`、`guides/**`、`manual/**`；`.github/**`、`.gitignore`、`.gitattributes`、`.editorconfig` | `doc` | 文档/仓库元数据；`.github/**` 归文档（本地构建命令不读取，CI 变更不改变本地行为验证语义；若项目本地脚本读取则通过操作者配置 `runtimePaths` 强制行为） |
| 8 | `change.runtime.markdown` | 其它 `*.md`/`*.mdx`/`*.rst` 且位于第 4 条运行时目录之外、非第 1/2 条测试目录 | `doc` | 独立说明文档；若被项目运行时读取，由操作者配置/人工升级为行为（见下） |
| 9 | `change.fallback.behavior` | 其余一切（含未知目录/扩展名/无法判断） | `behavior` | **默认保守** |

- 特殊处理（安全）：**符号链接**（git mode 120000）或目标位于仓库外 → `behavior`；**重命名** → 取旧/新路径类别的“更高”者（behavior > test > doc）；**删除** → `behavior`；**大小写/反斜杠规范化后**再分类；`.requirements/**`、`docs/REQ-*` 镜像、禁止入库产物 → `artifact`（不计指纹）。
- **不可由 AI 声明降级**：分类函数不接受 artifact/命令参数；`req_config` 不暴露分类配置；需求级 `req_escalate acceptedItems` **不能**把 behavior 降为 doc（可 `change-class:behavior:<path>` 把 doc 升为 behavior，作为误归类时的安全修复）。项目级运行资源（如运行时读取 `docs/` 下文件）由操作者（插件配置 `changeClasses.runtimePaths`，非 AI 工具参数）声明，命中路径强制 `behavior`；`CHANGE_CLASS_VERSION`/`changeClassRulesDigest` 参与证据与审计。若检测到某个路径被作者/工单以 `change-class:doc:` 试图降级 → 记录并拒绝（`ERR-CHG-003`）。

#### 3.6.2 三指纹与槽位矩阵

- 指纹定义见 §2.7；`change-fingerprint.ts` 在每个门禁/verify 调用内按需计算（OPT-09 `GateContext` 可 memoize 至多一次）。性能：先 `git status --porcelain -z --untracked-files=all` 拿 dirty/untracked 集合，`git diff --name-status -z base..HEAD` 拿提交集合，按类别过滤后只对相关路径取 `git diff --binary base..HEAD -- <paths>` 与工作区内容哈希；路径数很多时分块/去重（与 `git.ts` 现有 `chunks` 做法一致），不引入新依赖。
- **槽位证据有效性判定（统一入口 `slotEvidenceBlockers(state, slots, currentFps, out)`，替换 `gates.ts:218-240` 的 `evidenceFingerprint`）**：

```text
for each required slot (由阶段矩阵给出，见 I3/59):
  取该 slot 的最新非 baseline 证据（与 evidence-select 同一选择器；兼容旧调用方）
  若证据有 fingerprints（且 state.changeFingerprintMode==="slots"）：
     需 exitCode===0 且 对 slot-matrix[slot] 的每个依赖类别 k：ev.fingerprints[k] === currentFps[k]
  否则（legacy 证据或 legacy 模式）：
     按旧规则 ev.fingerprint === codeFingerprint（保持旧需求与旧测试行为）
  失败信息：指明槽位、缺失/过期类别、自证据以来变化的该类文件（`changedBehaviorFilesSince`/`changedTestFilesSince`，用于解释），以及如何重跑
```

- 门禁接线点：
  - `gates.ts:438-447` development：build → `[behavior]`；unit → `[behavior,test]`；functional/test → `[behavior,test]`（槽位必须来自阶段矩阵，不另写死）。
  - `gates.ts:486-509` testing：按 I3/59 改为 `build`、`unit`、`functional/test` 全部当前槽位 + 既有 NFR/缺陷检查；本设计只提供每槽位的比较维度；GA 同 I3。
  - `smoke.ts:235-242`：smoke 槽位 → `[behavior]`；日志解析与 `smoke:browser` 规则不变；证据缺 `fingerprints` 时 legacy 比较 `codeFingerprint`。
  - NFR 证据：H1/I3 的统一选择器通过 `slotEvidenceBlockers`/`evidenceIsFresh` 扩展维度；NFR 仍另需 `planHash`/`environmentHash`（H5），本设计不重复。
  - 缺陷回归（`dev.ts` 的 targeted/global 判定、`globalVerifyPreflightBlocker`、`defectAction verify`）：局部/全局证据的有效性按 `targeted`/`functional` 槽位矩阵比较；同一修复轮次限制（TS-19）与 before/after（M5）保持不变；`fixedAt` 语义仍按原逻辑。
  - 评审：`currentReviewHash`（`gates.ts:60-91`）继续用 `reviewScopeHash`/artifact hash，**不改为行为指纹**；文档/测试在代码评审范围外仍不使评审失效（既有语义）。`code_review` 的 dev-report 变更仍使评审哈希失效（artifact hash 变）；这是内容评审需要，与“行为证据重验”解耦。
  - 文档一致性门禁：`agentsGuideBlocker`（`gates.ts:195-206`）按 artifact 文本与 `AGENTS.md` 当前内容比较（不变）；新增/调整的文档同步类检查按 `docFingerprint`（或直接读文件内容）判定“文档是否变化”，变化时只需重查文档一致性/评审材料中的文档区，不使行为证据失效。
  - `development` 的 `isWorkingTreeClean` 仍要求提交所有变更（含文档），避免未提交文档遗留；但提交后的文档变更不再使行为证据失效（`codeFingerprint` 变化但槽位依赖不看 doc）。
- 证据记录与状态：`req_verify` 写 `fingerprints/slot/changeClassVersion`；`state.evidence[]` 保留旧 `fingerprint`（= 旧 `codeFingerprint`，供审计/兼容）与新增 `fingerprints`；`ReviewInput`/`common.statusText`/`nextActions` 显示证据槽位与依赖指纹摘要（变化类别），不再只显示一个总指纹。
- 纯文档/格式修正的正确行为（端到端详见 §4.1）：
  - 改 `README.md`/`AGENTS.md`/`docs/**`（非运行时）→ `behavior`/`test` 指纹不变 → build/unit/functional/smoke/nfr/targeted 证据全部仍然有效；`docFingerprint` 变化 → 文档一致性检查、评审材料“文档”相关区/交付物审计按自身内容重查；无需重跑验证。
  - 改测试源码 → `test` 变；`unit`/`functional`/`targeted`/`nfr`（依赖 test）失效；`build`、`smoke` 不必重跑（除非测试就是 smoke 的运行资产——若测试文件位于 `public/` 等运行时目录按 behavior 规则归行为）。
  - 改源码/构建配置/构建脚本/锁文件/工具链固定文件 → `behavior` 变；所有槽位失效（build/unit/functional/smoke/nfr/targeted）。
  - 改 `docs/` 内设计件 → 代码指纹不变，但设计语义按 TODO 83/M1 的 `designRevision` 失效相关证据（独立机制，不被本设计削弱）；若交付件只是格式/措辞修正且设计版本按 M1 不视为语义变化，则由 M1 的复用/说明机制处理，本设计不另开豁免。
  - 改 `AGENTS.md` 后重新提交 `agents-guide`：`AGENTS.md` 在代码目录根但属 `doc` 类 → 行为/测试证据不失效；仅 `agents-guide` 交付件哈希变化（文档类评审/检查按各自流程）。

#### 3.6.3 防绕过、审计与兼容

- **防绕过**：
  - 分类单源在代码里，不可由交付件/作者工具参数覆盖；未知/不确定 → behavior；运行时资源目录的 `.md`/`.json`/资产 → behavior；`.github/**` 以外未识别路径 → behavior。
  - 重命名/删除/符号链接保守处理（见 §3.6.1）；`git` 查询走仓库相对路径并校验无 `..` 逃逸（复用 `reconcile.isSafeRelativePath` 或 `util.isPathInside`）。
  - 使用 `state.changeFingerprintMode` + 证据侧 `fingerprints` 双重约束：`slots` 模式下缺指纹的新证据 → `[ERR-CHG-004]`（不得无指纹放行）；不得通过把证据标旧格式来规避（`req_verify` 在新模式始终写指纹；伪造 state 由 state 校验/审计发现）。
  - 规则摘要 `changeClassRulesDigest` 写入证据；门禁重算不一致 → 视为分类规则变更（旧证据按旧规则仍可用但需提示/重跑对应槽位，按 `slots` 模式下规则摘要不同 → 保守使相关槽位失效或要求重新验证？**决策**：规则摘要变化视为 `behavior`/`test` 指纹算法上下文变化；为保证“规则变严后旧证据不误放行”，`slots` 下 `evidence.fingerprints.rulesDigest !== currentRulesDigest` → 该证据按“需复核”处理（要求重新验证并记录，或由门禁显示 `ERR-CHG-001` blocker）；`legacy` 模式不受此规则影响）。
  - 审计：`req_verify`/门禁在 events 中记录 `change.classify` 摘要（各类文件数、行为类文件列表截断）与 `slots` 判定原因；`dev-report` 自动事实/评审材料显示槽位指纹与变化类别；所有新码进入 OPT-02 注册表。
- **与已有语义协同**（引用不重做）：
  - TODO 59/I3：阶段矩阵决定各阶段必需槽位；本设计只替换“每个槽位比较哪个指纹”。矩阵与 OPT-10 nextActions 共用；`slotEvidenceBlockers` 复用证据选择器（H1/I1/I3）。
  - TODO 83/M1+M7：`designRevision`/`implementationInputId` 继续作为证据有效性维度；设计变更即使代码指纹不变也失效（不被文档指纹豁免）；本设计不修改其算法。
  - TODO 86/M5：before/after 指纹改为同时记录 `behavior`/`test` 指纹（旧 `codeFingerprint` 保留）；命令执行期间修改产品源码 → before/after behavior 不一致 → 不稳定证据（按 M5 判定）；仅修改文档/快照（按分类：测试快照属 test）按各自分类判定，不再因文档生成输出误判行为证据不稳定。
  - TODO 33/J8：分支/工作区/HEAD 一致性检查保留；`evidence` 在 `slots` 模式下有效性以槽位指纹为准，**不再要求 `HEAD` 与证据生成时完全相等**（文档/评审镜像/证据日志提交会移动 HEAD 但不改行为内容）；`req_verify`/门禁仍记录并展示证据生成时 HEAD/branch 供审计，分支不匹配（`currentBranch !== state.branch`）仍按 J8 阻断；工作区需干净（提交文档后）才推进。J8 的“HEAD 与证据指纹一致”释义更新为“槽位指纹一致 + 记录生成时 HEAD”。
  - TODO 85/M4、TODO 87/M6、OPT-01/H5/I6：`smoke.log` 2.0、`contract.result`、`structured.block`、`nfr.result`、`tc.evidence-map` 以协议注册方式接入；其校验器/证据模型归各自设计，本设计不重复定义。
  - OPT-09：`validation-rules-digest` 生成集合加入 `src/protocol-codes.ts`、`src/protocol-registry.ts`、`src/section-matcher.ts`、`src/command-grammar.ts`、`src/change-class.ts`、`src/slot-matrix.ts` 与 `src/generated/protocols.ts`；缓存 key（若启用）包含 `changeClassRulesDigest`/规则摘要；预检结果可经 OPT-09 缓存但默认关闭持久缓存（遵循 F10）。

---

## 4. 端到端场景（验收叙事）

### 4.1 纯文档/格式修正不再触发全量重验

1. 开发完成后 `req_verify` 产出 build/unit/functional/smoke 证据，记录 `fingerprints{behavior,test,doc}`。
2. 评审要求把 `README.md`/`AGENTS.md`/说明文档改准确（例如修章节编号、补一条命令说明），不涉及源码/构建/测试。
3. 提交文档变更后：`behavior`/`test` 指纹与证据一致；`gates.ts` 各槽位证据仍有效；`smokeEvidenceBlockers` 仍通过；`docFingerprint` 变化使 AGENTS 一致性/文档检查按新内容重新判定（若更新 `agents-guide` 需重新提交匹配文本）。
4. 不再因这次修正重跑 build/unit/functional/smoke；只有文档一致性检查可能要求重提 `agents-guide`（一次），且重提只改交付件/AGENTS 文档类内容，不使行为证据失效。
5. 反例：若“文档修正”实际改了 `src/constants.ts`（运行时模板）、`public/app.js`、`build/build.ps1` 或 `package.json`，分类为 `behavior`，相应槽位失效并需重跑；若改 `test/*.test.mjs`，`unit/functional` 失效而 `build/smoke` 不必重跑。

### 4.2 smoke 格式返工一次通过

1. 主控在简报中看到 `smoke.log@1.0` 速查与整段可复制示例；实现 smoke 脚本按示例逐行输出（大写标记、每行字段齐全、`count` 等于明细行数、浏览器行格式正确、输出到 stdout）。
2. 作者在提交/运行前可用 `req_preflight({smokeLog:"..."})` 或 `scripts/protocol-check.mjs --smoke-log smoke.log` 预检；即使有多处缺字段，一次列出全部问题（行号、字段、期望、整行样例）。
3. 修正后 `req_verify(names=["smoke"])` exit=0 且日志通过 `analyzeSmokeLog`；门禁通过。后续作者不会因为 `url` 写法、`bytes` 单位、大小写或“标记写在命令头部”被逐项打回。

### 4.3 章节编号/层级返工

1. 作者按项目编号体系把必需章节写在 `## 3. 功能需求` 或其下 `### 3.1 功能需求`；`artifact.sections` 明确允许 H2～H4 与常见编号，校验器按关键词匹配并取正确边界；模板仍示范 `## 功能需求` 规范标题。
2. 若作者写 `## 非功能需求` 想充当“功能需求”，不匹配并被要求按规范标题；若两处 `## 功能需求`，预检一次报 `ERR-PROTO-010` 并列两处行号与合并样例。
3. 修正章节标题只改交付件（控制目录），不触碰代码目录；不会因此改变行为指纹；评审若要求重新提交设计件按既有评审流程处理。

### 4.4 文件清单简写

1. 作者写 `| src/ui/a.css, b.css | ... |`（或表格增加 `目录` 列写 `a.css, b.css`）；`preflight`/`plan` 展示解析结果 `src/ui/a.css` 与 `src/ui/b.css`（`rawPath`/`resolvedPath`），不再误报根 `b.css` 缺失。
2. 若写 `src/ui/a.css, src/api/b.ts, c.ts`，预检一次报 `ERR-PROTO-020`，给完整写法样例 `src/ui/c.ts` 或 `src/api/c.ts`；作者改全路径即可通过。
3. `../x.ts`、`/etc/foo.ts`、`C:\x\y.ts` 等保留原样报 `ERR-DES-006`，不被清洗成合法路径；模板占位符报错不静默；`dir:src/ui/`、`glob:src/ui/*.css`（无匹配报 `ERR-PROTO-021`）与 `Dockerfile`/`.nvmrc` 由统一路径模型处理。

---

## 5. 兼容与迁移

1. **旧需求**：`state.protocolVersions`/`changeFingerprintMode` 缺失 → 协议匹配走 `legacy`（现有 `parseSections`/`findSection` 行为，含 `includes` 与首匹配，避免旧夹具变化）、证据走 `legacy` 比较（`fingerprint === codeFingerprint`）。旧需求行为完全不回归；用户可通过新需求/CR 或显式迁移（重新提交设计件/重跑验证）进入新模式。
2. **新需求**：`req_create` 写 `protocolVersions`（当前 active 协议版本摘要）与 `changeFingerprintMode:"slots"`；`req_verify` 必须写 `fingerprints`；协议匹配走 `enforced`；模板/简报/工具均已同步。
3. **证据兼容**：新证据同时保留 `fingerprint`（旧 `codeFingerprint`）与 `fingerprints`；旧证据无 `fingerprints` 按 legacy 判定（`slots` 模式下新需求不产生无指纹证据，测试可构造“缺失 → `ERR-CHG-004`”）。Evidence v2（H1/59）与设计绑定（83）字段合并在同一 `Evidence` 接口，不建立第二套证据模型；三方都要在 `Evidence` 上追加可选字段时按实施顺序合并，冲突以先落地者为准并保留双方语义。
4. **旧交付件**：
   - 章节：新规则保留所有现有别名与规范标题；同时接受 `## 3. 功能需求`/`### 3.1 功能需求` 等；旧模板产物（`## 1. 变更文件` 等）全部继续通过；`legacy` 文档保持旧行为。
   - 路径：旧清单中的完整路径继续有效；`extractPathTokens` 兼容包装保持旧调用签名；新解析器只在旧解析失败/出现简写时提供更准确结果与错误；TODO 78 落地前本设计不单独改路径模型（PR-A4 依赖 TODO 78 的 L4 路径模型先落地，否则先只落“警告+提示”不启用新路径解析，避免两套解析器并存）。
   - 命令：旧合法命令（`npm run test`、`node --test ...`）继续通过；新规则只拒绝原本就有注入/无法解析问题的命令；错误文案保留旧关键词，追加 `[ERR-...]`/期望样例。
5. **协议版本与部署**：协议生成物入库；`npm run check` 增加 `node scripts/gen-protocols.mjs --check`；未生成/漂移时 CI 失败。旧版简报（已发给子代理的文本）不受影响，因为校验器以当前注册表为准且错误消息给出当前样例；升级 major 时在 `docs/PROTOCOLS.md`/README 给差异表与迁移说明。
6. **模板/简报文案**：保留原文案信息密度（仅改为“引用/渲染协议”并补充缺失硬约束，不删除已有要求）；`constants.ts`/`roles.js`/`common.ts`/`index.js` 的同步属于同一 PR，避免双源。
7. **测试与夹具迁移**：现有测试断言旧错误文案子串保留（兼容层）；新增测试使用 `enforced`/`slots` 构造新需求；旧夹具（`test/fixtures.mjs`、`gate-fixtures.mjs`）不改也能在 legacy 下通过；golden 模板文本如因协议附录变化，按生成快照更新并在 PR 中说明。

---

## 6. 实施拆分（PR 任务卡）

### 6.1 依赖与顺序

```text
PR-A1（协议注册表+作者视图，TODO 88）
   ├─ PR-A2（预检引擎+工具/CLI+累错改造，TODO 89；依赖 A1）
   │     ├─ PR-A3（章节变体，TODO 90a；依赖 A1/A2）
   │     ├─ PR-A4（文件清单简写，TODO 90b；依赖 A1/A2 + TODO 78 的 design-paths L4）
   │     └─ PR-A5（命令文法，TODO 90c；依赖 A1/A2）
   └─ PR-A6（变更分类+三指纹+槽位矩阵，TODO 91；依赖 A1 + TODO 51/59 证据选择器/阶段矩阵 + TODO 83 的 Evidence 绑定字段合并 + TODO 86 的 before/after 字段）
PR-A7（端到端回归/迁移/文档收尾；依赖 A2～A6）
```

- A6 的“改门禁判定”必须调用 H1/I3 的 `evidence-select`/阶段矩阵，不另写证据选择器；若 H1/I3 未落地，A6 先只落 `change-class`/`change-fingerprint`/`slot-matrix` 纯函数与测试（不接线门禁），待 H1/I3 落地后接线（避免出现两套有效性判定）。A4 若 TODO 78 L4 未落地，只落协议/预检提示与测试，不启用新路径解析（避免与 L4 双解析器）。
- F10/OPT-09 约束：规则摘要自动生成（无人工 bump）；协议/分类规则源纳入摘要；持久缓存默认关闭策略不变。

### 6.2 PR 任务卡

| PR | 范围 | 改动文件（主要） | 测试/验收 | 依赖 |
|---|---|---|---|---|
| **PR-A1** 协议注册表与作者视图（TODO 88） | `spec/protocols/{smoke.log,artifact.sections,design.filelist,verify.commands}.json`；`scripts/gen-protocols.mjs`；`src/generated/protocols.ts`、`docs/PROTOCOLS.md`；`src/protocol-registry.ts`；`req_protocol`（index.js/服务）；`briefText`/`artifactTemplate` 附录渲染；`ROLE_PROTOCOLS`；模板/角色/工具描述改引用（constants/roles/common/index）；`req_doctor` 协议状态 | 生成物与 `--check`；`test/protocols-registry.test.mjs`（所有 valid/invalid drift、sourceValidator 符号、错误码登记、brief 快照、模板引用检查）；`docs/PROTOCOLS.md` 漂移；README/SPEC 链接 | 无（若 OPT-03 已落地，改为接入 `spec/`/`gen-spec`） |
| **PR-A2** 文法预检与全量反馈（TODO 89） | `src/protocol-preflight.ts`、`src/protocol-codes.ts`、`src/service/preflight.ts`、`req_preflight`（新增）、`scripts/protocol-check.mjs`；`clarify.artifactAction` 接入预检与 dryRun 全量报告；`formatValidation`/`formatPreflightReport`；累错改造（config-check、requireTable、findSection 调用点、design-registry 早退、smoke 字段级 issues、reconcile 空清单、build-toolchain 要素）；`req_config` 校验先于写入 | `test/protocol-preflight.test.mjs`：缺章/层级/字段/列/路径/命令一次全报；dryRun/submit/preflight/CLI 同 issue 集合与同 `rulesDigest`；预检不写 state/文件；smoke 多行多字段缺项全报；`req_artifact(dryRun=true)` 失败返回而非 throw；CLI exit code/JSON；旧错误文案兼容断言 | A1 |
| **PR-A3** 章节变体（TODO 90a） | `src/section-matcher.ts`；`validation.ts` 的 `requireSections`/`requireTable`/`sectionText`/`baselineSections` 迁到 matcher（enforced/legacy）；`ui-design.matchingSectionBodies`、`design-registry.matchingSections` 同步；协议 P-02 完善；`state.protocolVersions` 驱动 | `test/section-variants.test.mjs`：H2/H3/H4、`## 3.`/`### 3.1`/全角/§/中文序号、`非功能需求` 不误配、围栏/引用块伪标题忽略、双节歧义 `ERR-PROTO-010`、`multi:true` 合并、嵌套同名不重复计数、空节、legacy 旧夹具不变 | A1、A2 |
| **PR-A4** 文件清单简写与合法变体（TODO 90b） | `src/design-paths.ts`（在 TODO 78 L4 上扩展目录列/简写/`glob:`/`dir:`）；`ui-design.ts`/`design-registry.ts`/`reconcile.ts`/`review-scope.ts` 走 `ParsedPath`；协议 P-03 完善 | `test/file-list-shorthand.test.mjs`：多路径/目录列/单目录简写/多目录歧义 `ERR-PROTO-020`/裸 token 根解析 warning/`dir:`/`glob:` 匹配与无匹配 `ERR-PROTO-021`/`..`、绝对路径、盘符、URL、截断不再发生/`Dockerfile`、`.nvmrc`、长扩展名/占位符不静默/错误显示 raw+resolved/旧清单全路径通过 | A1、A2、TODO 78 L4 |
| **PR-A5** 命令文法与包装器（TODO 90c） | `src/command-grammar.ts`；`config-check.ts` 全部问题累加与解析；`req_config` 先验后写、`req_dev_start` 合并报错；协议 P-04 完善；`create.autoDetectCommands` 文案/映射核对；`dev.formatTarget` 全部不安全目标一次报 | `test/command-grammar.test.mjs`：环境变量前缀、引号含空格路径、Windows 路径、`npx/pnpm exec/yarn/bunx/node/python/pwsh -File`、`npm run` 脚本存在性、`&` 前缀、`{targets}` 仅 targeted 且不在引号内、注入/重定向/链式/命令替换/控制字符/引号不配对/工具不存在/包装器缺参数、旧合法命令通过、多问题一次报、错误含期望样例 | A1、A2 |
| **PR-A6** 变更分类+指纹+槽位（TODO 91） | `src/change-class.ts`、`src/change-fingerprint.ts`、`src/slot-matrix.ts`；`types.ts`（Evidence.fingerprints/slot/changeClassVersion、state.changeFingerprintMode 等可选字段）；`service/dev.ts`（verify 写指纹/槽位、缺陷回归判定的指纹比较）；`gates.ts` `evidenceFingerprint`→槽位判定；`smoke.ts` 指纹比较；`git.ts` 必要的只读辅助（不改 `codeFingerprint` 旧语义）；协议/行为规则摘要入 OPT-09 | `test/change-class.test.mjs`、`test/fingerprint-slots.test.mjs`：docs-only 不改 behavior/test 且不失效各证据；改 README/AGENTS 不失效 build/unit/functional/smoke/nfr；改测试只失效 unit/functional/targeted/nfr（不失效 build/smoke）；改源码/构建配置/脚本/锁文件/工具链失效全部；`src/**/*.md`/`templates/**` 行为类；未知路径保守行为；重命名/删除/符号链接受保守；`slots` 缺指纹 `ERR-CHG-004`；legacy 证据兼容；规则摘要变化处理；证据含 `fingerprints`；与 I3/TS-19 的槽位判定联动（M5 测试框架内验证 before/after 行为指纹） | A1、TODO 51/59（Evidence 选择器/阶段矩阵）、TODO 83/86 字段合并 |
| **PR-A7** 端到端/迁移/文档收尾 | `test/format-rework-e2e.test.mjs`：① 格式修正流程（改 README/AGENTS/模板外文档 → 不重跑行为验证；AGENTS 重提不失效）；② smoke 多字段返工一次通过；③ 章节编号/层级；④ 清单简写；⑤ 旧需求 legacy 行为；README/`docs/SPEC.md`/`MIGRATION.md`/AGENTS 约定同步；`npm run check` 增加 `gen:protocols --check` | 上述 + 既有 300+ 测试全绿；`gen:protocols --check`；`gen:spec --check`（若 OPT-03 已落地）；`typecheck`（若 OPT-04 已落地） | A2～A6 |

---

## 7. 测试计划与正反例

### 7.1 协议注册表/作者视图（`test/protocols-registry.test.mjs`）

- 每个 valid 示例被真实解析器接受（`smoke.log`→`analyzeSmokeLog`；`verify.commands`→`validateVerificationCommand`；`design.filelist`→`parsePathCell`/预检；`artifact.sections`→对应 `validate*` 最小夹具无该节缺失）。
- 每个 invalid 示例被拒绝且命中 `expectCode`/`expectRule`；反向覆盖每个解析器错误分支至少一个用例（含 smoke 小写标记、`status=204`、缺 `mime`、`bytes=0`、count 不符、viewport 不符、interaction 过短、值含空格/引号、标记只在命令头部、除 `## stdout` 外的段落）。
- `PROTOCOLS` 完整性：id 唯一、版本非空、`sourceValidator` 导出存在、`errorCodes` 全部在 `PROTOCOL_CODES`/已登记域、模板/简报引用的 id 均存在、`docs/PROTOCOLS.md` 与生成器一致、`gen-protocols --check` 在缺失/篡改时非 0。
- 简报/模板：作者角色简报含对应协议速查且示例逐字一致；修改协议 JSON 后快照同步变化（不出现手抄第二处）。

### 7.2 预检与失败反馈（`test/protocol-preflight.test.mjs`）

- 一次返回全部独立问题：缺 2 个章节 + 1 行缺列 + 2 行字段非法 + 1 个非法路径 → 全部出现；依赖问题 `suppressedBy` 且不重复堆叠；输出排序稳定。
- 每条问题含 `code/severity/protocol/protocolVersion/rule/location/expected/received(如有)/fixExample`；`fixExample` 可被解析器接受（对每类错误断言）。
- **dryRun 与提交一致**：同一错误交付件走 `req_artifact(dryRun=true)`（返回报告、不抛）、真实提交（抛报告全文）、`req_preflight`、CLI → error issues 规范化集合与 `rulesDigest` 相同。
- **无副作用**：预检前后 state 文件字节、目录文件集合、events 不变；dryRun 不写 AGENTS.md/镜像文档/交付件。
- 覆盖场景：缺章、层级/编号（与非误配）、表格缺列/无行、路径非法/逃逸/简写/通配无匹配、命令不可解析/注入、smoke 字段缺失/计数/false 标记、构建与工具链要素缺失（多要素一次列全）。
- `req_config` 失败不落地错误配置；`req_dev_start` 一次报全部缺失/不可解析命令。
- CLI：`--format json` 输出 `{ok, issues, rulesDigest, protocols}`；退出码 0/1/2；不执行命令（用一个会写标记文件的命令做负例，断言未创建标记）。

### 7.3 章节变体（`test/section-variants.test.mjs`）

- 正例：`## 3. 功能需求`、`### 3.1 功能需求`、`#### 3.1.1 功能需求`（允许层级内）、`## 三、功能需求`、`## §3 功能需求`、`## ３. 功能需求`（全角）、`## 功能需求（含验收）`（允许后缀的节）、同节多表、`multi:true` 的两个功能需求节合并；`legacy` 下既有夹具与双节合并仍工作。
- 反例：`## 非功能需求` 不满足“功能需求”必填（并给规范标题样例）；`## 范围外说明` 不误作“范围外”；双 `## 功能需求` 在 `multi:false` 报 `ERR-PROTO-010` 列行号；`# 功能需求` 报 `ERR-PROTO-011`；围栏/引用块内伪标题被忽略；只有标题空正文报空节；未匹配任意标题时 `requireSections` 给 expected/fixExample。
- 边界：章节边界到下一个同级/更高级标题；嵌套同名不重复计数；表格/正文里出现关键词不触发；`sectionText`/`requireTable` 与 `matchingSectionBodies` 结果一致（同输入同结果断言，避免两套算法）。

### 7.4 文件清单（`test/file-list-shorthand.test.mjs`）

- 正例：一行多路径（中英文分隔符）、反引号含空格路径、目录列、`src/ui/a.css, b.css` 单目录简写、`./b.css`、`dir:src/ui/`、`glob:src/ui/*.css` 有匹配、`Dockerfile`/`Makefile`/`.nvmrc`/`.env.example`/`x.configuration`、旧全路径清单。
- 反例/安全：多目录 + 裸 token → `ERR-PROTO-020`（给全路径样例）；`../x.ts`、`a/../b.ts`、`/etc/foo.ts`、`C:\x\y.ts`、`https://x/a.css` 不被清洗/截断，报 `ERR-DES-006` 且保留 `rawPath`；`glob:` 无匹配 `ERR-PROTO-021`；占位符（`src/...`、`<path>`、裸 `*.css`）enforced 报错、legacy 警告；目录不存在/空目录由 reconcile 阻断；清单声明但 0 合法文件且无“不适用”声明时 `ERR-IMPL-001`；`rawPath`/`resolvedPath` 在错误与预检预览中展示；`designDeclaredFiles` 只取合法路径。

### 7.5 命令（`test/command-grammar.test.mjs`）

- 正例：`npm run build`、`npx vitest run`、`pnpm exec vitest run`、`yarn test`、`bunx vitest run`、`node --test "test/*.test.mjs"`、`PYTHONPATH=src pytest -q`、`"C:\Program Files\nodejs\node.exe" scripts/check.mjs`、`& "C:\Program Files\PowerShell\7\pwsh.exe" -File build/check.ps1`（目标存在）、`npm run test:targeted -- {targets}`（targeted）。
- 反例：`npm test; rm -rf /`、`node x | tee log`、`node x && node y`、`node x || node y`、`npm test > out.txt`、`npm test < in.txt`、`$(which node) x.js`、`` `node` x.js ``、换行/控制字符、引号不配对、`npx`/`npm run` 缺目标、只有环境变量、工具不存在、`npm run` 脚本不存在、`node scripts/missing.mjs` 本地脚本不存在、非 targeted 使用 `{targets}`、引号内 `{targets}`；`formatTarget` 遇多个不安全目标一次全报。
- 兼容：旧合法命令全部通过；错误包含 parsed head、期望样例与协议 id；`req_config` 失败不写入；自动探测输出（`npm run *`）均通过语法。
- 安全：所有注入字符/重定向/链式在词法层拒绝（`ERR-PROTO-030` + `ERR-SEC-002` 语义）；不执行命令（断言无副作用）；测试 `shell-run` 未改。

### 7.6 指纹拆分与槽位（`test/change-class.test.mjs`、`test/fingerprint-slots.test.mjs`）

- 分类：`README.md`、`AGENTS.md`、`CHANGELOG.md`、`docs/**`、`guides/**`、`.github/**`、`.gitignore` → doc；`src/templates/x.md`、`public/index.html`、`resources/config.json`、`migrations/x.sql`、`build/build.ps1`、`package.json`、锁文件、`.nvmrc` → behavior；`test/**`、`*.test.mjs`、`__snapshots__/**`、`jest.config.js` → test；禁止入库产物 → artifact；未知（如 `foo.xyz`、`ext/thing`）→ behavior；重命名跨类取高；删除→behavior；符号链接→behavior；`.requirements/**`、`docs/REQ-*` → artifact。
- 指纹：docs-only 提交/工作区改动 → behavior/test 指纹不变、doc 指纹变；仅改测试 → test 变、behavior 不变；改源码/构建配置/锁/脚本 → behavior 变；改 `src/**/*.md` → behavior 变；dirty 未提交与提交后计算一致（同内容状态）；base 改变会重算；`docs/REQ-*`/evidence 写入不改变任一指纹。
- 槽位/门禁：`development` 证据判定：docs-only 后 build/unit/functional 仍有效；test-only 后 unit/functional 失效而 build 不失效（门禁提示仅要求重跑失效槽位）；behavior 变更使全部失效；smoke 仅依赖 behavior（docs-only 后仍有效，证明不再全量重跑）；legacy 证据/legacy 模式仍按 `codeFingerprint` 通过；`slots` 新证据缺 `fingerprints` → `ERR-CHG-004`；`rulesDigest` 不符 → 复核/阻断（`ERR-CHG-001`）；证据带 `fingerprints`/`slot`/`changeClassVersion`；状态/评审/材料展示槽位与变化类别。
- 安全/绕过：AI 工具参数无法把 `src/a.ts` 标为 doc；`req_escalate` 的 `change-class:doc:src/a.ts` 被拒绝/记录 `ERR-CHG-003`；操作者配置 `runtimePaths` 将 `docs/manual.md` 归行为；规则源码变更使摘要变化；与 TODO 59/I3、TS-19 局部/全局缺陷回归、H1 NFR 证据、M5 before/after、J8 分支/HEAD 的联合夹具通过。

### 7.7 端到端（`test/format-rework-e2e.test.mjs`）

- 构造完整需求（简单/标准各一）走完 development：生成 build/unit/functional/smoke 证据 → 仅改 `README.md`/`AGENTS.md`/说明文档并提交 → 断言门禁不要求重跑任何行为验证槽位，仅文档类检查按需（AGENTS 一致时无要求）→ 推进不因旧证据过期被阻断。
- 纯格式修正交付件（dev-report 章节标题改编号/层级）→ 交付件哈希变（必要时重审），但行为证据不失效；真实行为改动（改 `src/`）→ 对应槽位失效并阻断，直到重跑；改测试 → unit/functional 失效而 build 不失效。
- smoke 多字段一次修完（预检一次列全）；章节 H3/编号、清单简写各走一遍端到端；旧需求（legacy state）行为不变（回归现有测试）。

### 7.8 既有测试/夹具影响与迁移

- 现有 `ui-smoke-gate.test.mjs`、`rules.test.mjs`、`plugin.test.mjs`、`lifecycle.test.mjs`、`review-scope.test.mjs`、`cache-pathspec.test.mjs`、`build-toolchain-*` 等断言旧行为/旧文案：保留 `errors` 字符串与 legacy 路径；新增字段/问题并行；若某测试断言具体错误全文受文案影响，按 PR 同步更新并在 PR 说明（不得放宽断言）。
- `test/fixtures.mjs`/`gate-fixtures.mjs` 的旧需求状态无新模式字段 → legacy 模式，全部既有测试应原样通过；新测试显式设置 `changeFingerprintMode:"slots"`/`protocolVersions`。
- 模板快照：若存在模板逐字快照（OPT-03 迁移后），协议附录由渲染生成；快照更新为生成结果并评审确认。
- 性能：`canAdvance` 单次调用内指纹/分类只算一次（OPT-09 ctx）；大量文件时 `git diff --name-status` 一次 + 按类别取 diff；无新增持久缓存依赖。

---

## 8. 风险与缓解

| 风险 | 缓解 |
|---|---|
| 标题放宽过度导致误匹配/张冠李戴 | 只用“规范标题+已声明别名+允许的后缀”，**删除 `includes` 任意子串**；`非功能需求`/`范围外说明` 等反例固化测试；歧义/重复报 `ERR-PROTO-010`；legacy 模式隔离旧需求；`SectionSpec` 单一表同时供解析/文档/测试 |
| 路径简写被猜错（把根文件解析到子目录或反之） | 仅对路径单元格生效；单目录限定才继承；多目录限定+裸 token 报 `ERR-PROTO-020` 而非猜测；无目录限定一律根解析且预检 warning 展示 resolved 结果；`rawPath`/`resolvedPath` 全程保留并在错误中显示；作者写全路径永远可行；`../`/绝对路径从不清洗 |
| 命令放宽引入注入面 | 词法层拒绝引号外 shell 操作符/命令替换/重定向；`&` 仅允许开头；`{targets}` 仅 targeted 且引号外；`formatTarget` 危险字符拦截保留且一次全报；包装器只解析不执行；不改变 `shell-run`/宿主沙箱；`ERR-SEC-002` 语义保留；正反例覆盖 |
| 指纹拆分被滥用（把行为文件藏进文档类） | 规则位置在手写源码中、未知默认行为、运行时目录/`.md` 保守归行为、重命名/删除/符号链接保守；AI 工具与 `req_escalate` 不能降级；仅操作者配置可加 `runtimePaths` 或人工升级；`classifierVersion`/`rulesDigest` 入证据并审计；越权尝试报 `ERR-CHG-003`；设计版本（M1）/评审范围/交付物审计仍独立生效，不以指纹豁免 |
| 双事实源/文档漂移（简报、模板、校验器不一致） | 协议 JSON 唯一手写源；模板/简报只渲染不手抄；`gen:protocols --check` 进 `check`/CI；协议示例双向 drift 测试（valid 被接受、invalid 被拒）；`sourceValidator` 符号存在断言；缺失协议 fail-closed |
| 规则变更使旧证据误失效或被误放行 | 协议版本 major/minor 策略；`legacy`/`slots` 双模式；规则摘要变化在 `slots` 下要求复核/重跑（不放行）；旧证据按旧规则仍可审计；PR-A6 接入 H1/I3 选择器，不并存第二套 |
| 校验器累错改造引入回归/错误爆炸 | 抑制 `suppressedBy` + 去重、根因优先、稳定排序；旧 `errors` 文案保留；既有测试全绿作为 PR 门；每个改造函数补对应正反例 |
| 性能：每次门禁多算 diff/分类 | 单次调用 memo（OPT-09 ctx）；按类别一次 `name-status` + 过滤后 diff；只读工作区未变时缓存（非持久/随调用）；不改变既有 `codeFingerprint` 计算路径以免回归 |
| 与 H/I/J/M/OPT 并行设计的字段/码冲突 | 新增域 `PROTO`/`CHG` 在实施 PR 核对待登记表，冲突则域内顺延并同步文档；Evidence 字段以合并顺序为准、不建第二模型；J8 的 HEAD 语义按 §3.6.3 协调；F10 约束（自动规则摘要、fail-closed、不默认开持久缓存）遵守 |
| CLI 与插件实现漂移 | CLI 直接 import `lib/`（与插件同一构建产物），测试断言 CLI 与 `req_preflight` 同 `rulesDigest`/同 issues；不复制校验逻辑 |

---

## 9. 与已有 TODO/设计文档的复用映射及不做项

### 9.1 复用映射表（不重复造）

| 已有设计/条目 | 本设计复用/衔接 | 不做什么 |
|---|---|---|
| OPT-01（TODO 19）结构化交付件/渲染 | `structured.block` 协议只登记 id/示例来源；预检在 OPT-01 落地后调用其解析器与语义比较（F4）；作者视图可展示结构化提交示例 | 不重定义 payload/schema/渲染/信封 |
| OPT-02（TODO 20）错误码 | 新码 `ERR-PROTO-*`/`ERR-CHG-*` 登记进 `ISSUE_CODES`；`[ERR-...]` 文案/`ValidationIssue`/`pushIssue`/`formatValidation` 兼容层复用 | 不新造错误码体系/严重级别/命名空间 |
| OPT-03（TODO 21）单一来源生成 | 协议 JSON 放 `spec/protocols/`，由 `gen-spec`/`gen-protocols` 生成；简报/模板用 `{{protocol:...}}`；`--check` 进 `check`/CI | 不另建第二套生成框架 |
| OPT-07（TODO 25）适配器/smoke 脚手架 | 脚手架输出必须满足 `smoke.log` 协议（作为 drift 测试的 valid 来源之一）；错误反馈引用 OPT-07 适配器结果字段 | 不重写适配器/脚手架/flaky 审计 |
| OPT-09（TODO 27）增量校验与缓存 | 协议/分类规则源码纳入 `validation-rules-digest`；单次 `canAdvance` memo 复用 `GateContext`；预检可走缓存但默认关闭（F10） | 不另建缓存/不手工 bump 规则版本 |
| TODO 22/27/41（OPT-04/09/A5 清理） | 类型检查/CI 检查 `gen:protocols --check`；A5 证据正则清理复用 `review-evidence.ts`（J1） | 不重做其修复 |
| TODO 59/I3 统一阶段证据矩阵 | 阶段矩阵仍决定各阶段所需槽位；本设计只提供槽位→指纹依赖表；`slotEvidenceBlockers` 调用统一证据选择器 | 不建第二套阶段矩阵/证据选择器 |
| TODO 51/H1、TODO 58/I1、TODO 61/I6 | NFR/TC/证据映射协议登记引用；有效性判定经 `evidence-select` 扩展维度 | 不复制证据有效性规则/TC 解析器 |
| TODO 78/L1/L4/L9 字段与路径模型 | P-03 文件清单直接使用 `parsePathCell`/`validateDeclaredPath`/`ParsedPath`；`rawPath`/`invalidFiles`/`ERR-DES-006/007` 复用；预检展示其错误 | 不另写路径解析/安全校验 |
| TODO 80/L3/L5/L10 DesignGraph | 章节/文件/路径提取统一走 `section-matcher`/`design-paths`；DesignGraph 构建复用同一解析结果（避免两套） | 不重做设计图/边规则/追踪 |
| TODO 81/L6、TODO 84/M2/M3/M8 | 预检调用代码引用/内容对账/dev-report 事实校验产生的问题；`structured` 自动区的手改检测沿用 M3；本设计只负责把它们并入全量反馈 | 不重写代码引用校验/实现矩阵/自动事实 |
| TODO 83/M1/M7 设计版本与实现输入 | 证据有效性同时检查 `designRevision`（M1）与槽位指纹；本设计不改设计版本判定；设计变更不被文档指纹豁免 | 不重定义设计版本/实现输入 |
| TODO 85/M4 UI smoke 重算 | `smoke.log` 升 `2.0` 时在同一协议 id 下增加 `SMOKE_PAGE_HTML_*`/`SMOKE_UI_OK` 规则与示例；HTML 重算/逐元素判定归 M4 | 不重复实现资源重算/UI 断言 |
| TODO 86/M5 before/after | 命令前后指纹按 behavior/test 分类记录（旧 `codeFingerprint` 保留）；快照更新按分类（test）计 | 不重定义变化分类/不稳定判定 |
| TODO 87/M6 契约结果 | 预留 `contract.result` 协议登记点，行文法/解析归 TODO 87/OPT-07 | 不重复定义契约结果模型 |
| E2/N2/J8（TODO 33）评审完整性/分支/HEAD | 评审材料/评审哈希仍用 `reviewScopeHash`；J8 的 HEAD 一致性按 §3.6.3 改为“槽位指纹一致+记录 HEAD”，分支/工作区检查保留 | 不削弱评审范围/分支检查/构建脚本可见性 |
| J1/J6（TODO 65/69）评审 NA/材料 digest | 评审检查项与材料 digest 不受本设计改变；简报仅引用判定口径 | 不重做 NA/digest/材料分页 |
| F10（第三轮修订） | 规则摘要自动生成、协议/分类源入摘要、fail-closed、不把所有重跑记为 flaky、不默认启用持久缓存 | 不违反其保护条件 |
| 第三方未落地项（OPT-03 未落地、TODO 78 L4 未落地、TODO 51/59 未落地） | 分别给降级方案：最小 `gen-protocols`；A4 暂只提示不启用；A6 先落纯函数不接门禁 | 不并行造第二套机制 |

### 9.2 明确不做（边界）

- 不做“自动修复交付件/自动改写 smoke 脚本/自动放宽门禁以让流程通过”。
- 不支持任意 shell 语法/管道/重定向/命令替换；不改变 `shell-run` 与宿主沙箱策略；不运行校验命令来“探测”命令正确性（除 `req_verify` 真实执行）。
- 不引入作者/AI 可声明的文件分类覆盖，不允许 AI 自批文档类或把行为证据失效豁免。
- 不重写 PATH/可执行解析之外的执行逻辑；不改 `codeFingerprint` 旧公式（保留兼容），新逻辑只在槽位判定中生效。
- 不为每种错误单独写自然语言长说明后又在多份文档维护：错误说明以协议 JSON 为源生成。
- 不在本设计中重写 TODO 78/80/81/83/84/85/86/87、OPT-01/02/03/07/09、H/I/J/K/L/M 的既有实现。

---

## 10. 结论

本设计把“作者看不到机器校验协议”这一根因还原为四个可独立落地、又互相衔接的改造：**协议注册表（作者视图=校验器规则）**、**文法级全量预检**、**确定性变体放宽与安全底线**、**行为/测试/文档指纹拆分与槽位证据矩阵**。它不新增门禁类型、不降低任何验收强度，只让作者一次看到正确文法与全部问题，并让纯文档/格式修正不再付出全量重验的代价；旧需求、旧交付件与旧证据按 legacy 模式保持兼容；实施按 PR-A1～A7 顺序推进，前置依赖与数据字段均与 OPT-01/02/03/07/09、TODO 51/59/78/83/85/86 等既有设计合并而非重复实现。
