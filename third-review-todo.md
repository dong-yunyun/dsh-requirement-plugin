# dsh-requirement 插件第三轮评审意见（待办清单）

- 评审日期：2026-12-18
- 评审范围：`index.js`、`roles.js`、`src/`（约 1.4 万行 TS）、`cordis.patch.yml`、构建脚本
- 评审方式：静态审查（评审环境无 Node，未运行 `npm run check`；`.runtime.log` 显示最近一次真实会话 23 工具 / 10 命令 / 2 prompt section 挂载成功）
- 关联文档：`docs/2026-12-18-plugin-optimization-design.md`（OPT-01～12，结构性优化已另案规划，本文不重复）

> 处置标注（2026-12-18）：条目下方以「【修正后接受】」标注的建议，原则上接纳但必须按所列修正点调整后方可实施；未标注条目为原样采纳/保持/顺序项，逐项处置见 §N（H/I）、§O（J/K/L/M）、§P（A–G）。

---

## A. 已确认的问题（按严重度排序）

### A1. 自动续跑与状态写入使用不同锁 key，存在丢更新窗口（中）

- 位置：`index.js:1134` vs `src/store.ts:180`
- 问题：自动续跑用 `withLock(`${controlDir}:${id}:autodrive`)`，工具写状态用 `withLock(`${controlDir}:${id}`)`，两把锁互不相干。`continueRequirement` 锁内 `loadState → 改 autoDrive → saveState` 全量写回 `state.json`；若此时子代理（如评审人提交评审）正在 `withState` 中改同一份 state，两边互不等待，后写覆盖先写，丢失更新。主控 idle 赎回续跑与评审子代理工具调用天然并发，窗口真实存在。
- 修法：两处共用同一把锁（复用 `${controlDir}:${id}`），或让自动续跑改走 `withState`。

### A2. `blockedOn` 单字段多来源互相覆盖，会丢阻塞（中）

- 位置：`src/service/ga.ts:236,299`、`src/service/clarify.ts:91,137,226`、`src/types.ts:365`
- 问题：`blockedOn` 是门禁判断「等待真人」的唯一信号，但三个来源各自赋值/清除：
  - 开启真人裁决 → `"human_escalation"`（`ga.ts:236`）
  - 添加澄清问题 → 无条件覆盖为 `"human_question"`（`clarify.ts:91`）
  - resolve 任一裁决即清零，即使仍有其他未决裁决（`ga.ts:299`）
- 复现场景：裁决未决时澄清人加阻塞问题 → `blockedOn` 变 `human_question` → 主控答完清零 → 未决裁决不再阻塞门禁。
- 附带：`"human_scope"` 在类型中声明但全仓库无赋值点（仅 `clarify.ts:226` 清除），是死路径。
- 修法：`blockedOn` 改为派生值（有 open 阻塞问题 / 有 open 裁决 / 范围未确认即阻塞），或改为集合。

### A3. `allowCommit` 提交文档副本后与交付物审计门禁自相矛盾（中，埋雷）

- 位置：`src/docsync.ts:259` vs `src/deliverables.ts:95`（`process.requirement-docs`）、`src/git.ts:395`
- 问题：`commitRequirementDocs({ allowCommit: true })` 把 `docs/REQ-*/**` 提交进 git；但交付物规则把同样的 `docs/REQ-*/**` 列为禁止入库，`auditGitDeliverables`（扫 `git ls-files`）在 development 及以后每个阶段都会因此阻断。目前生产代码无 `allowCommit: true` 调用方（仅 `test/git-delivery-hygiene.test.mjs:405`、`test/plugin.test.mjs:959` 用到），未爆发；任何调用方打开开关即永久卡门禁。
- 修法：二选一——已提交的 docs 在审计中豁免，或删除该 opt-in。

> 【修正后接受】不采用“审计豁免 docs/REQ-*”方案；必须删除 allowCommit opt-in，docs/REQ-* 永不入 git（N7：插件初始化的 .git/info/exclude 使 opt-in 本就会失败，已有仓库提交后又被审计阻断）。

### A4. GA 文档测试结论误判「未通过」为「通过」（低）

- 位置：`src/service/ga.ts:343`
- 问题：`/PASS|通过/.test(testReport)`——「未通过」「不通过」均含子串「通过」，测试失败时 GA 文档会写「测试结论：通过」。
- 修法：先判失败词，或锚定匹配（如 `结论：通过`）。

> 【修正后接受】不采用“先判失败词/锚定匹配”的文本修补；必须从结构化测试结果/校验器推导测试结论（全部计划 TC 通过、无未关闭缺陷、无未接受未执行项），不用全文正则；同类 NFR/最终结论否定词问题一并处理。

### A5. 小问题清单（低）

| # | 位置 | 问题 | 修法 |
|---|---|---|---|
| 1 | `src/service/review.ts:138` | 检查项证据校验 `/[#：:\/.]|md/i` 的 `|md` 分支让任何含 "md" 的字符串（如 "recommend"）都算「可核查证据」 | 去掉 `\|md` 或改为 `\b\w+\.md\b` |
| 2 | `src/service/dev.ts:347` | `req_verify(scope="targeted", names=[...])` 时 `names` 被静默忽略 | 报错或警告 |
| 3 | `src/review-scope.ts:190-193` | 第二个 `if (state.stage !== "code_review") return` 是冗余且误导的死代码（读起来像 test_code_review 也有蔓延检查） | 删除并补注释说明 test_code_review 不做蔓延检查是有意的 |
| 4 | `src/improvements.ts:434-446` | 第二个 `forEach` 的校验与第一遍完全相同且第一遍已提前 return，第二遍 errors 分支永不触发 | 删除重复校验 |
| 5 | `src/validation.ts:2278` | `escalationAcceptsText` 双向子串匹配过度放行（接受 `TC-001` 同时放行 `TC-0010`）；且与 `review-scope.ts:170` `acceptsScopePath` 的精确匹配规则不一致 | 统一匹配规则，ID 类条目用精确匹配 |
| 6 | `src/service/review-input.ts:613` | 非整数 `part`（如 0.5）未校验，输出字面量 "undefined" 并污染 `partsRead`；工具 schema 未暴露服务端支持的 `pageChars`（`index.js:437`） | part 取整并校验范围；schema 补 `pageChars` |
| 7 | `src/git.ts:234` | `statusPath` 解析 `git status --porcelain` 未处理 `core.quotePath` 八进制转义：非 ASCII 路径被引号+转义输出时分类器可能漏判 | 改用 `-z` 输出或做反转义 |
| 8 | `src/service/mode.ts:62` | 注释说回答只能在 clarifying/clarification_review 记录，但 `clarify.ts:111` 已扩展到 simple_design/simple_review | 更新注释 |

---

## B. 性能 / 健壮性优化点

1. **门禁重复计算（OPT-09 缓存确有必要）**：development/testing 阶段一次 `canAdvance` 重复调 `codeFingerprint`（对整个 `git diff --binary base..HEAD` 做 sha256）2～3 次（smoke 检查一次、阶段分支一次）；code_review 阶段 `reviewScopeHash` 对检视范围内每个文件各跑一次 `git diff` + `readFileSync`（`git.ts:332`），而 `req_status`/`req_brief`/`req_review_input` 每次调用都全量重算。大 diff 下是明显延迟来源。

> 【修正后接受】持久缓存必须在 F10 修正后启用——规则摘要自动生成、状态事实字段覆盖测试、未覆盖新事实前不得默认开启；先落地单次 canAdvance memo。

2. **长命令持锁**：`startDevelopment` 基线命令与 `verify` 的全部命令都在 `withState` 锁内执行（单命令最长 20 分钟），期间同需求的其他写操作（提缺陷、评审材料投递记录）全部排队。可把「跑命令」移出锁、只把「写证据」放进锁。

> 【修正后接受】必须按两阶段锁实施（锁内读取/预检 → 释放锁执行命令 → 重新取锁校验指纹并写证据），并列为 OPT-05 跨进程锁前置（PR-07pre）；与 A1/J7 统一写入口。

3. **进程内锁**：`store.ts:30` 的 `Map` 锁只管单进程，多实例并发写 `state.json` 仅靠 `atomicWrite` 兜底（OPT G5 已规划跨进程方案）。
4. **脱敏规则单一**：`docsync.ts:26` 只有 `sk-` 一条正则，`ghp_`/`AKIA`/`xoxb-`/私钥头等不遮罩（OPT G10 已规划）。

> 【修正后接受】统一脱敏必须扩展到 docs 导出、evidence 日志预览、评审材料、GA 展示、Evidence.summary 等所有展示面，不能只改 docsync。

5. **OPT 未覆盖的新小项**：
   - `index.js:1272` `pendingPresets` 只增不删（agent 永不创建时泄漏），建议加上限或随 `agent/disposed` 清理。
   - `src/improvements.ts` 的 `sourceCount` 未按来源需求去重，同一需求多次 merge 会虚高。

---

## C. 值得肯定的设计（保持）

- 评审隔离闭环：评审人 preset 无文件/搜索/shell 工具（`cordis.patch.yml` 按能力收口），`req_review_input` 分页投递 + `partsRead`/`digest` 校验，材料过期拒收（`review-input.ts:657`）。
- 评审失效哈希用「检视范围内文件」指纹而非全量代码指纹，第三方/锁文件/证据变化不误伤已有评审（`review-scope.ts`）。
- 状态机门禁确定性、可单测；37 个测试文件对纯函数直接断言错误文案。
- 防御细节：prompt section 异常降级、`agent/created` 串行事件全程不 throw、`.runtime.log` 被 `.gitignore` 与 `package.json` 的 `files` 白名单双重排除。

---

## D. 建议处理顺序

1. **A1 + A2**：会真实丢状态/丢阻塞，优先修（A1 约一行改动）。
2. **A3**：决定 `allowCommit` 去留。
3. **A4 + A5**：随下次迭代顺手清理。
4. **B**：结构性优化按 OPT-01～12 既定路线执行，不另起设计；B5 两项可并入对应 OPT 条目。

---

## E. TODO 第 1～13 项：已完成修改的负向影响复核

> 复核方式：对比 `18b222d..31671db` 的六个完成提交，并按当前源码调用链复查。以下只列本轮新增发现；A 节已有问题不重复。仍未运行测试（环境无 Node），“已确认”指可由源码确定性推导，不代表已做动态复现。

### E1. 自动探测到 `targeted` 后，开发入口会在基线阶段无参数执行它并失败（高，第 9/12 项组合回归）

- 位置：`src/service/create.ts:65-66,121-135`、`src/service/dev.ts:82-89,106-108,222-224`
- 问题：`autoDetectCommands` 会把 `test:targeted`/`test:affected` 写入配置；`startDevelopment` 随后对 `Object.keys(state.config.commands)` 中的全部命令跑基线。执行到 `targeted` 时，`applyTargets(configured, [])` 必然抛出“scope=targeted 需要非空的 targets”。这不是普通测试失败，而是中断基线流程，`developmentStartedAt` 不会设置。
- 影响：只要项目声明了第 12 项鼓励使用的 targeted 脚本，正常自动配置后就可能无法开始开发。现有 `baseline-triage.test.mjs` 只配置 build/unit/functional，`defect-regression-layering.test.mjs` 又直接预设 `developmentStartedAt`，所以没有覆盖该组合。
- 修法：基线只跑可无语境执行的槽位，排除 `targeted`；`smoke`/`nfr` 是否进入基线也应按需求与可用环境显式选择，而不是简单遍历全部槽位。补“自动探测 targeted 后 `req_dev_start` 成功”的端到端回归。

### E2. 构建脚本、配置和锁文件退出了所有源码评审，且其变化不会使评审失效（高，第 10/11 项组合回归）

- 位置：`src/review-scope.ts:53-60,95-108`、`src/gates.ts:60-88`、`src/git.ts:332-345`
- 问题：`code_review` 只纳入 `source`，`test_code_review` 只纳入 `test`；`script`/`config`/`lockfile` 在两个阶段都只显示为“已排除路径”，看不到 diff。评审哈希又只覆盖 included 文件。
- 影响：评审批准后修改 `build/*.sh`、`scripts/*`、`package.json` 或锁文件，原批准仍有效。第 10 项新增 CR-18 要求审查构建脚本、版本锁定和清理行为，但评审人拿不到这些内容，结构上门禁与评审能力互相矛盾；供应链和清理脚本改动形成真实盲区。
- 修法：把第一方构建脚本、构建配置、依赖清单/锁文件纳入 `code_review`（可作为单独类别而非全部混成产品源码），并纳入评审失效哈希；第三方内容仍可排除。补“批准后仅改构建脚本/锁文件必须重审”的测试。

### E3. 设计清单解析失败被吞掉，范围蔓延检查会 fail-open（中高，第 11 项）

- 位置：`src/review-scope.ts:121-137,150-158`
- 问题：`designDeclaredFiles` 对注册表构建/读取的任何异常都 `catch { return []; }`；空清单恰好是 `resolveReviewScope` 不做 unlisted 阻断的兼容分支。
- 影响：设计件损坏、读取异常或注册表解析抛出异常时，不是阻断评审，而是自动关闭“设计外源码”检查。
- 修法：只在“确实没有设计件/旧夹具”时返回空清单；解析失败必须返回错误并阻断。另注意 `buildDesignRegistry` 的 `errors` 数组也应显式检查，不能只看是否抛异常。

### E4. targeted 覆盖判断使用双向子串，会把未执行的测试算作已覆盖（中高，第 12 项）

- 位置：`src/service/dev.ts:450-468,513-516`
- 问题：`targetCovers` 在最后使用 `value.includes(want) || want.includes(value)`。例如目标 `TC-0010` 可覆盖要求的 `TC-001`，很短的父目录/名称片段也可能覆盖多个不同测试。
- 影响：局部回归证据可以在实际未运行复现用例或受影响测试的情况下通过，直接削弱第 12 项的核心保证。
- 修法：TC ID 精确匹配；路径规范化后只允许“完全相等”或明确的目录边界包含，测试名使用结构化结果映射，禁止双向裸子串。补 `TC-001` vs `TC-0010`、相似目录名的负例。

### E5. 全量 `git ls-files` 审计让历史遗留产物阻断所有后续阶段（中，第 13 项）

- 位置：`src/git.ts:385-395,422-450`、`src/gates.ts:257-280`
- 问题：审计不仅检查本需求 `base..HEAD`，还无条件扫描整个索引。已有仓库只要历史上跟踪过 `dist/`、`*.log`、`docs/REQ-*/**` 等路径，即使本需求完全未触碰，也会在 development 及以后持续阻断。
- 影响：对既有仓库属于明显负向行为，并诱导为了无关需求执行大批 `git rm --cached`。`test/git-delivery-hygiene.test.mjs:216-240` 已把该行为固定为预期，因此这是需要调整的规则，不是测试缺失造成的偶发误判。
- 修法：默认只审计本需求新增/修改/改名路径及暂存区新增内容；全仓历史卫生检查改为显式 `req_doctor --full` 或一次性迁移任务，不能作为每个需求的推进门禁。

> 【修正后接受】不全盘取消审计：门禁默认只审计本需求 base..HEAD + 暂存/新增内容；全仓历史卫生改由 req_doctor --full/一次性迁移任务输出明细，不能静默放行。

### E6. 根 `build/` 从“输出目录”整体改成“脚本目录”，放行了其中的生成文件（中，第 10/13 项）

- 位置：`src/deliverables.ts:185-200,319-345`
- 问题：除二进制/归档等后缀规则外，根 `build/**` 不再命中输出目录规则，`allowedKind` 又把其中所有文件归为 script。比如 `build/bundle.js`、`build/assets.json` 可进入基线和后续提交，交付物审计不会阻断。
- 影响：第 13 项“可重建输出不得入 git”的保护被第 10 项部分抵消。现有测试只验证根目录中的三个脚本和嵌套 build 输出，没有验证根 build 下的生成 JS/JSON/HTML。
- 修法：根 `build/` 只按脚本扩展名/明确白名单放行，或把构建脚本移到 `scripts/build/`；不要用目录整体豁免。补根 `build/bundle.js` 等负例。

> 【修正后接受】不接受根 build/ 目录整体豁免；必须按脚本扩展名/明确白名单放行（或迁移到 scripts/build/），并补 build/bundle.js、assets.json 等生成物负例。

### E7. `ownerStage` 没有参与门禁，观察项无法到承接阶段再处置（中，第 9 项 IMP-0036）

- 位置：`src/service/review.ts:347-363`、`src/store.ts:418-423`、`src/gates.ts:324-329`
- 问题：观察项保存了 `ownerStage`，但 `openObservations` 汇总全部未处置观察，`canAdvance` 在当前评审阶段就全部阻断。全仓对 `ownerStage` 的其他使用只有校验和展示。
- 影响：“负责人/承接阶段”退化成展示字段。指定 development/testing 承接的观察也必须先由负责人或 lead 在当前阶段关闭，才能抵达承接阶段，流程语义与字段设计不一致。
- 修法：明确阶段语义：允许推进到 `ownerStage`，但在离开承接阶段前必须处置；或者删除 `ownerStage`，明确所有观察都必须当前闭环。前者更符合“结构化承接”。

### E8. 待定约束仍可由自由文本误判为已接受，拒绝裁决也会放行（中，第 9 项 IMP-0017）

- 位置：`src/validation.ts:1153-1168,1250-1258`
- 问题：除 `acceptedItems` 外，`escalationDisposesPendingConstraint` 还对 `decision` 与约束文本做双向子串匹配，不判断裁决倾向。`decision="拒绝待定约束A"` 与约束“待定约束A”匹配后同样返回 true。
- 影响：第 7 项刚移除了自由文本驱动状态迁移，第 9 项又在约束门禁引入同类问题；`acceptedItems` 缺省“不接受任何条目”的契约也被旁路。
- 修法：只认 resolved 升级中的结构化 `acceptedItems`，并链接来源中的 ESC ID；旧裁决需要一次性人工补录，不要推测自由文本情绪。补“拒绝/不接受该约束不得放行”的测试。

### E9. 其他过宽触发（低，第 2/3/6/9 项）

- `src/ui-design.ts:64-70`：UI ID 和“界面元素映射表”等词在整篇文档扫描，范围外/反例章节也可能触发 UI 门禁，与“范围外不参与”的说明不完全一致；应只在功能/UI 章节识别。
- `src/smoke.ts:91-101`：强制至少一条静态资源明细，纯单文件、全部内联且无外部资源的合法页面也会失败；应允许显式 `SMOKE_ASSETS_OK count=0`，同时保留浏览器证据。
- `src/validation.ts:2262-2264,3183-3190`：风险关键词不识别否定语境，“无需人工确认/不存在未自动化项”也可能被要求升级；应只解析结构化风险表，不扫描任意正文。
- `src/validation.ts:2572-2593`：连接/会话关键词同样扫描所有上游正文，“不涉及用户会话”也可能强制终态守卫 TC；应限定设计条目或显式生命周期声明。

### E10. 已完成项的总体判断

- 第 1、4、7、8 项未发现新的明确负向修改；设计注册表、契约矩阵、结构化取消动作、多表基线解析的方向应保留。
- 第 2、3、5 项目标合理，但有过宽触发和 A5 的接受项匹配问题；第 6 项应继续收敛到结构化风险记录。
- 第 12 项“每缺陷一次全局”和第 9 项“有任一 NFR 就要求修复后 NFR”的成本问题，TODO 第 14、15 项已经识别，本节不重复计为新缺陷。
- 最优先修 E1、E2；E3/E4 会造成误判放行，也应先于继续叠加新门禁处理。

---

## F. TODO 第 14～30 项：待实施优化中的负向设计风险

### F1. OPT-05 的 events 归档索引公式会漏掉归档后新增事件（阻断实施）

- 位置：`docs/2026-12-18-plugin-optimization-design.md:974-976`
- 问题：草案用 `tail.slice(manifest.events.tailStartIndex)` 取新事件，但 `tailStartIndex` 是全局事件索引，不是当前尾文件内的局部索引。
- 确定性例子：首次归档 1000 条、保留 200 条时，`total=1000`、`tailStartIndex=800`。追加 3 条后尾文件只有 203 行，`tail.slice(800)` 仍为空，3 条新事件在读取和再次归档时都会丢失。
- 修法：旧尾文件中已归档的本地行数是 `oldTotal - oldTailStartIndex`，新事件应从该偏移读取。本例应为 `tail.slice(200)`。读取、再次归档和 manifest 更新必须共用同一个辅助函数，并覆盖 1000→1003、连续多次归档、追加不足/超过 K 的测试。写新 gz/manifest 成功并原子落盘前不得截断原 events。

### F2. OPT-05 的“Map 深度重入锁”不能区分异步嵌套与并发，可能反而失去互斥（阻断实施）

- 位置：`docs/2026-12-18-plugin-optimization-design.md:892-909`
- 问题：草案规定同 key 调用看到 Map 中已有 token 就直接递增 depth 并执行。Node 中两个无调用关系的异步 `withStateLock` 在首个调用 `await` 时重叠，也会观察到同一 Map 项，从而被误判为重入并同时进入临界区。
- 影响：新文件锁可能引入同进程丢更新，违背 OPT-05 的核心目标。
- 修法：同进程必须先经过公平 Promise 队列；重入上下文用 `AsyncLocalStorage` 显式传递，或干脆禁止透明重入并要求调用方重组。测试要覆盖两个独立 async 调用在 await 点交错，而不只测字面嵌套。
- 集成约束：当前 `req_dev_start`/`req_verify` 可在状态锁内运行最长 20 分钟的命令，而草案锁等待默认 15 秒；不先解决 B2 的长命令持锁，跨进程锁会把“排队”变成大量超时。A1 的 `index.js` 自动续跑写状态也必须一并迁移到同一状态锁，不能只接 `recordDelivery/createRequirement`。

### F3. OPT-10 允许“首次设置”绕过真人降档授权，与自身安全目标冲突（高）

- 位置：`docs/2026-12-18-plugin-optimization-design.md:1589-1595,1621-1624`
- 问题：草案一方面要求“任何降档”必须有 resolved 且接受 `policy:<档位>` 的升级，另一方面允许“首次设置”直接成功，测试还明确期望首次 strict→balanced 无升级成功。默认有效档位本来就是 strict，首次设置 balanced/light 仍然是降档。
- 影响：AI 主控作为 `req-lead` 可在需求首次配置时自行降低验证强度，违背 TODO 第 18 项“AI 不可自行豁免或切换”。
- 修法：删除首次设置例外，始终相对 `effectivePolicy` 判断升降档；宽松于 strict 的初始值也只能来自受信任的人工配置或 accepted escalation。补首次 strict→light/balanced 无升级拒绝的测试。

### F4. OPT-01 只比较 Markdown 与 payload 的 ID 集合，不能防止双事实源（高）

- 位置：`docs/2026-12-18-plugin-optimization-design.md:428-455`
- 问题：`checkStructuredConsistency` 只抽 ID token 比集合。两份内容可以拥有相同 ID，却有不同的验收标准、断言、生产/消费端、风险接受项或证据 ID；门禁信 payload，评审人读 Markdown，二者会静默分叉。ID 出现在说明/历史示例中还可能造成误报。
- 修法：结构化路径的所有机器校验字段必须深比较，或由 payload 单向生成 Markdown，禁止手改生成区；不能只比 ID。`data+content` 同传应比较完整语义模型。保留无结构块的 legacy 路径是合理兼容措施，不需要推翻整个 OPT-01。

### F5. TODO 第 16 项不能仅凭累计 diff 和文件路径自动判定 local/global（高）

- 位置：`TODO.md:226-236`
- 问题：`base..HEAD` 是整个需求的累计差异，不是某次缺陷修复 diff；“单模块非共享文件→local”也不成立，单文件可能实现共享状态、公共工具或隐式契约。测试计划映射说明覆盖关系，不是代码依赖图，无法可靠生成完整 affectedTests。
- 影响：自动“确定”为 local 比要求人工填写更容易漏回归，是负向自动化。
- 修法：用本缺陷修复前后提交/指纹计算独立 diff；自动结果只能作为建议，local 必须由开发/测试确认，无法证明影响面时归 global。blocker、契约、共享状态、构建配置不得自动降档。受影响测试应结合测试映射、导入/调用依赖和最终 targeted 结果交叉确认。

### F6. TODO 第 15 项收窄 NFR/smoke 时可能把必要验证也收窄掉（中高）

- 位置：`TODO.md:213-224`
- NFR：`touchesExecutionPath` 目前由开发角色自报。去掉“需求存在 NFR 指标”的兜底后，误填 false 即可绕过 NFR。无法判定时必须默认需要 NFR，并由影响分析/独立角色确认，而不是仅信布尔值。
- smoke：只按“修复 diff 触及前端/静态资源”触发会漏掉后端接口、服务端模板或数据帧变化导致的页面回归。可以取消“每个局部缺陷单独 smoke”，但 UI 需求在 testing/GA 出口仍应要求当前指纹的 smoke；后端变更命中页面消费契约时也必须触发。
- 保留项：无法可靠判局部归 global、blocker 严格全套是正确保护，应保留。

### F7. TODO 14 与 OPT-08 对“新修复是否开新批次”定义相反（中，实施前必须统一）

- 位置：`TODO.md:205-211` vs `docs/2026-12-18-plugin-optimization-design.md:1303-1310,1378-1385`
- 问题：TODO 写“新修复或新代码指纹开启新批次”，OPT-08 则要求未关闭批次中的多次 fix 加入同一批次。按前者字面，每次 fix 都开新批次，无法实现多缺陷共享全局。
- 修法：建议定义为“存在未全局验证的开放 defect 批次时加入；批次全局完成后新 fix 开新批次”。任何后续代码指纹变化都使旧 targeted/global 证据失效，但不必改变批次 ID。全局证据必须明确覆盖的缺陷集合及最终指纹，缺陷状态区分“局部已验证”和“批次全局已完成”。

### F8. TODO 17 自动渲染报告时必须处理版本和评审哈希，不能只让 Markdown 保持不变（中）

- 位置：`TODO.md:238-247`
- 问题：新增缺陷/证据本身就是报告语义变化。如果磁盘 test-report 不变而门禁读实时 state，已评审报告、人工看到的文件和实际通过门禁的内容可能不同。
- 修法：缺陷章节应由 state 单向生成并带内容哈希/版本，禁止手改；testing 使用与评审完全相同的渲染结果。新缺陷/证据要更新生成内容的版本或摘要，缓存按该摘要失效，不能简单认定“报告未改所以语义未变”。

### F9. OPT-02 的错误码与现有 UI 设计条目 ID 冲突（低但应改）

- 位置：`docs/2026-12-18-plugin-optimization-design.md:531-570`、`src/design-registry.ts:29-39`
- 问题：`UI-001` 已是合法界面元素 ID，草案又把 `UI-001` 定义为“缺示意图”的错误码，材料、acceptedItems 和日志中会产生歧义。
- 修法：错误码统一加 `ERR-` 前缀，或把 UI 校验域改为 `UIVAL-001`；不要占用交付件实体 ID 命名空间。

### F10. 其余需要补保护条件、但不必推翻的优化

- OPT-04：CI 末尾只用 `git diff --exit-code` 检不出新生成的未跟踪文件，应改为同时断言 `git status --porcelain` 为空（`docs/2026-12-18-plugin-optimization-design.md:819-825`）。
- OPT-07：同指纹失败后重跑不都等于测试 flaky，也可能是服务未启动、环境或配置错误。应按 rerunReason 分类，避免把所有最终转绿都记成产品测试不稳定；轻量 XML 正则解析在计数用于门禁时也必须对畸形/歧义输入 fail-closed。
- OPT-08：`cr-wording` 只有在代码指纹和源码 diff 均不变时才能免代码验证；若措辞 CR 夹带源码变化，必须自动升级为 full-rework，不能只看 self-declared `impact="wording"`。
- OPT-09：缓存正确性依赖人工记得 bump `VALIDATION_RULES_VERSION` 和更新 state 事实白名单。建议生成规则源码/构建产物摘要，并对“校验器读取字段 ⊆ cache key 字段”做覆盖测试；未覆盖新事实前不能默认启用持久缓存。单次 `canAdvance` memo 没有这类跨版本脏读风险，可先独立落地。
- OPT-06：查询审计中的原始 search/path 文本也应脱敏并限制长度；除此之外白名单、失败封闭、行数上限和 preset 不扩权的设计没有明显负向性。

### F11. 可按原方向推进的项目

- OPT-03 单一来源生成有逐字快照与漂移检查，属于去重复而不是改变门禁语义，未见必然负向优化。
- OPT-11 默认 preview、apply 不覆盖、清理脚本不自动执行，方向安全；实现时继续用 OPT-12 的 realpath 防 symlink 清理逃逸。
- OPT-12 路径收口、展示面脱敏、targets 白名单和 UNTRUSTED 包裹均增强保护，未见削弱现有能力的条款。
- OPT-04/07/09 的总体方向也成立，只需落实 F10 的修正，不应因这些局部风险停止类型检查、证据结构化或单次调用去重。

---

## G. 本轮建议处理顺序

1. **先修已落地回归**：E1（开发入口不可达）→ E2（评审盲区）→ E3/E4（误判放行）→ E5～E8。
2. **暂停按现草案实施 OPT-05/OPT-10**：先修正 F1/F2/F3，否则会把“可靠性/授权优化”实现成数据丢失和权限旁路。
3. **轻量化前先统一语义**：F4～F8 涉及双事实源、影响面和批次边界，先补契约与负例，再写实现。
4. **保留其余优化路线**：OPT-03/06/11/12 可继续；OPT-04/07/09 按 F10 补约束后推进。

---

## H. NFR 方向设计与测试设计补充

> 本节是对 F6 的展开。目标不是继续增加 NFR 表格行数，而是形成「适用性 → 稳定指标 ID → 设计响应 → 实现位置 → 可复现测量 → 原始结果 → 门禁结论」的闭环。

### H1. 当前首先要补的是 NFR 证据门禁，而不是更多模板字段（高）

- 位置：`src/validation.ts:3199-3215`、`src/gates.ts:486-503`
- 当前 testing 校验只做三件事：报告包含指标文本、NFR 章节出现“通过/达标/pass”、报告中的 EV 编号在 state 中存在。没有检查该证据 `kind === "nfr"`、`exitCode === 0`、`baseline === false`、指纹等于当前代码，更没有检查它测量的是哪个指标。
- 因此，报告可以把 build/functional 的 EV 编号填进 NFR 表并写“通过”，门禁仍可能放行。`defectNfrEvidenceBlocker` 对缺陷验证的证据检查更严格，但不能弥补 testing 出口的这个缺口。
- 建议先增加一个统一的 `nfrEvidenceBlockers(state, report, currentFingerprint)`，同时供 testing、GA 和缺陷验证复用。每个适用 NFR 必须映射到匹配 `nfrId` 的有效证据；自动测量类证据必须是非基线、exit=0、当前代码指纹、当前测量配置，并有实际测量值，不能只凭报告自述。
- 必补负例：借用 build/functional EV、失败 NFR EV、旧指纹 EV、baseline EV、EV 的 `nfrId` 与报告行不一致、退出码为 0 但实测值超过阈值，均必须阻断。

> 【修正后接受】采纳 NFR 证据门禁方案，但必须额外：统一 nfrEvidenceBlockers 供 testing/GA/缺陷验证复用；同时修复 NFR/最终结论否定词误判（“未通过/不达标”不得通过）与 gates 只查 EV 存在（接受 baseline/失败/旧指纹）的缺口；EV 必须匹配 nfrId、当前指纹、实测值按阈值独立复算。

### H2. 用 `NFR-NNN` 代替指标全文作为追踪主键（高）

- 位置：`src/validation.ts:1333-1390,1683-1694,2912-2917`、`src/service/common.ts:865-879`
- 目前 NFR 没进入 `design-registry.ts`，澄清、DFX、实现、测试和追踪矩阵都靠 `indicator` 全文 `includes` 判断。相同名称会互相混淆，改名会断链，在说明文字里提到“响应时间”也会被误当作已有设计响应。
- 建议把 NFR 加入设计注册表，追踪链改为：
  `NFR-001 → P1 设计响应 → P2 MOD/IF/配置 → test-plan 测量场景 → TC/测量命令 → EV + 原始结果`。
- 各阶段仍保留人类可读指标名，但机器校验只认 NFR-ID；指标文本允许润色，ID 不复用。删除指标要走 CR，不允许靠删除一行静默取消验证。
- P1 目前强制七个 DFX 关键词（`src/validation.ts:1683-1687`）也应改成按 NFR-ID 检查设计响应，避免为了过门禁堆“可靠性/性能/安全”等词。设计响应至少写清实现机制、作用模块、失败/降级行为、权衡与验证方式。

### H3. 允许“零适用 NFR”，把类别覆盖与指标强制分开（中高）

- 位置：`src/validation.ts:1382-1389,2077-2084`
- 标准模式至少 8 行/6 类、简易模式至少 4 行/4 类，并且两者都强制至少一个适用指标。这会促使纯本地、一次性、低风险需求编造“响应时间”等无意义指标，后续又强制制造 NFR 证据。
- 建议 16 个类别只做适用性快速审查；每个适用类别才需要详细指标。允许“全部不适用”，但要求逐类具体理由，并由澄清/简易评审人显式确认。标准与简易模式可以详略不同，但“可以零适用”的语义应一致。
- NFR 的优先级目前只被记录、没有参与门禁。建议区分 `release-blocker`（未达标阻断）、`required`（须证据或真人接受风险）、`observational`（记录趋势，不阻断）。阈值和级别属于验收口径，应由提出人/评审确认，不能由设计者自行补写。

> 【修正后接受】按用户确认的新口径修正后接受：允许零适用 NFR，但 16 类必须逐类给出影响面/依据/反证触发条件，经独立评审人逐类挑战全部 upheld 并结构化确认、绑定交付件哈希/版本可失效；零适用只免除“至少一个适用指标 + nfr 证据”，不免除功能验收/DFX/定性评审/残余风险（详见 TODO 第 50 项）；按最新评审确认：保留已确认口径，但实施前单独做成本评估（试点/量化指标/选项对比/go-no-go），评估结论由真人/评审确认，不改变允许零适用+可挑战的核心原则。

### H4. NFR 测试计划要从“指标名称”升级为可复现测量方案（高）

- 位置：`src/constants.ts:914-919,1014-1019`
- 当前计划只有 `指标 | 验证方法 | 工具/数据 | 通过标准`，无法判断一次计时是否可复现，也没有与 TC、命令槽位或证据模式绑定。
- 建议每个适用 NFR 至少包含以下字段：

| 字段 | 要回答的问题 |
|---|---|
| NFR-ID / 场景 | 测哪个指标、哪个用户或系统场景 |
| 工作负载与数据 | 数据量、并发量、输入分布、冷热缓存、持续时长 |
| 环境 | OS、运行时版本、硬件/资源限制、关键依赖、网络条件 |
| 测量口径 | 单位、均值/p95/p99/最大值、 warm-up、重复次数、采样方式 |
| 阈值与基线 | 比较符、绝对阈值、允许相对回归幅度、基线证据 |
| 执行映射 | TC-ID、命令槽位、测量工具、预期证据类型 |
| 证据与判定 | 原始输出位置、自动/评审/人工、失败与不可测量处理方式 |

- 性能/容量/资源类必须有负载、环境、样本和聚合口径，单次 `time command` 不足以作为稳定结论。可靠性类必须写故障注入点、恢复目标与数据完整性判定。安全/隐私类必须有反证条件和负面场景。
- 不必为每个风险域新增固定命令槽位；可以复用 `nfr`，在证据中增加 `domain/scenario`，对环境矩阵较大的场景提供可选 `environment` 槽位。门禁应以测试计划声明为准，而不是只认固定命令名。

> 【修正后接受】不得全员强制重表：按 NFR 优先级裁剪——required/release-blocker 强制完整测量方案，observational 可轻量；性能/容量/资源/可靠性/安全按各自风险域字段；不新增固定命令槽位，证据复用 nfr 并记录 domain/scenario。

### H5. NFR 报告和证据必须记录实测值，不能只记录“通过”（高）

- 位置：`src/constants.ts:1123-1128`、`src/types.ts:200-218`
- 建议报告行改为：
  `NFR-ID | 实测值/分布 | 基线值/差值 | 阈值 | 环境摘要 | 证据ID | 结论`。
- 可在 OPT-07 的结构化证据上增加一个零依赖的 NFR JSON 结果格式，而不是再用日志关键词猜测：

```json
{
  "nfrId": "NFR-001",
  "scenario": "query-1k-records",
  "metric": "response_time_ms",
  "value": 183,
  "unit": "ms",
  "aggregate": "p95",
  "sampleCount": 30,
  "threshold": { "operator": "<", "value": 200, "unit": "ms" },
  "baselineValue": 175,
  "environmentHash": "sha256:...",
  "verdict": "pass"
}
```

- 插件应根据实测值与阈值独立复算 `verdict`，退出码和自述 verdict 都只能作为辅助。原始样本/报告文件保留在证据目录，state 只存摘要与哈希。
- `environmentHash` 至少覆盖 OS、运行时、关键依赖、负载生成参数、数据快照和测量脚本版本。性能证据的新鲜度不能只看代码指纹；环境或测量方案变化后，旧数据不能直接拿来证明当前达标。
- 对不可自动化的 NFR 允许 `review/manual` 证据类型，但必须引用具体评审记录或真人接受，不能为了统一格式伪造一个 nfr 命令和 EV。

> 【修正后接受】需补充保护后接受：verdict 由插件按实测值与阈值独立复算（exitCode/自述仅辅助）；原始样本留证据目录、state 只存摘要/哈希并脱敏限体积；允许 manual/review 证据但须引用评审或真人接受，不得伪造 nfr 命令/EV。

### H6. 按风险域设计测试，不要所有 NFR 共用一种“跑命令”模型

| 风险域 | 设计时补充 | 测试/证据重点 |
|---|---|---|
| 性能/容量/成本 | 容量包线、资源预算、降级点 | 绝对阈值 + 同环境基线对比；p95/p99、持续负载、数据放大、资源峰值 |
| 可用性/可靠性 | 故障模型、恢复目标、幂等/数据一致性 | 故障注入、超时/重试/断连、恢复时间、长稳/soak、失败后数据正确 |
| 安全/隐私/合规 | 信任边界、权限矩阵、数据分类、留存/删除 | 越权与攻击反例、脱敏/日志审计、依赖与配置检查；必要时人工合规签字 |
| 可维护性/可测试性 | 模块边界、依赖方向、可替换点 | 结构评审、静态检查、针对性架构测试；不要硬造耗时类自动证据 |
| 可观测性/运维 | 关键事件、指标、告警、排障上下文 | 日志字段与级别断言、告警触发、错误定位演练、监控缺失负例 |
| 兼容/部署/环境 | 支持矩阵、迁移/回滚、网络与缓存边界 | OS/运行时矩阵、首次获取、缓存命中/失效、离线/受限网络、缓存损坏与重建（承接 IMP-0048） |
| 易用性/可访问性 | 目标用户、关键任务、反馈与可达性标准 | 任务完成率/错误提示检查、键盘/读屏等专项走查；未自动化须显式接受残余风险 |

> 【修正后接受】作为设计/测试指导矩阵实现，不新增全员硬门禁或固定命令槽位；可维护性/可测试性不硬造耗时类证据；人工走查须显式接受残余风险。

### H7. 缺陷修复按 `affectedNfrIds` 重验，性能回归必须做同环境对比（中高）

- 当前“需求有任一 NFR 就对每个缺陷跑全部 nfr”过宽；F6 所述直接删掉兜底又过窄。建议在缺陷中记录 `affectedNfrIds: NFR-xxx[]` 及推导依据，由开发提出、测试确认，无法判定时扩为全部相关 NFR。
- `touchesExecutionPath` 更适合触发性能/资源指标，不应代表所有 NFR。契约、权限、日志、兼容层变化分别映射到对应 NFR-ID。
- 性能/资源类缺陷修复不能只提供“修复后一次通过”，还要有同环境基线值、修复后值和回归预算。环境不可比时必须重测基线，不得拿不同机器/不同负载的数字计算改善或回归。
- 失败后重跑应保留全部尝试并分类原因，禁止 best-of-N 选最好一次作为性能结论；偶发不达标要记录分布与波动，而不是简单刷成 PASS。

### H8. 独立验证与上线后闭环也需要补一句（中）

- `Evidence` 当前没有 `runBy/environment` 字段，无法区分开发自测和测试角色独立复测。建议记录执行者、执行上下文和证据来源；release-blocker 级 NFR 默认由测试角色独立复测。若只汇总开发证据，应按 IMP-0047 显式标记“仅证据汇总”、记录范围裁剪授权和残余风险，不能自动等同独立验证通过。
- 对高关键的可靠性、性能、兼容性指标，GA 不只是给出一次测试值，还应写上线后的监控指标、告警阈值、观察期和回滚条件。低风险本地需求不必强加这一层，避免把所有 NFR 都做成重型运维流程。

### H9. 推荐落地顺序

1. **先修 H1 的证据误判放行**，并补齐借用/失败/过期/错指标证据负例。
2. **引入 NFR-ID 注册表和统一证据选择器**，替换各阶段的指标全文 `includes`。
3. **升级测试计划/报告/结构化证据**，落实 H4/H5 的测量口径与实测值复算。
4. **再做按风险域裁剪和缺陷 `affectedNfrIds`**，最后补独立验证、环境矩阵和上线后监控；避免先增加模板负担而核心门禁仍然可绕过。

---

## I. 功能测试设计与测试执行补充

> H 节专门讨论 NFR；本节聚焦功能测试、回归测试与执行证据。核心原则是：覆盖率矩阵只证明“文档声称覆盖”，真实执行还必须证明“这个 TC 在这份代码上确实运行并产生了符合预期的结果”。

### I1. TC 报告中的 EV 编号目前没有证据有效性校验（高）

- 位置：`src/validation.ts:3067-3084,3132-3137`
- 当前对通过的 TC 只检查证据单元格匹配 `/EV-\d{3}/`，不检查 EV 是否存在、是否成功、是否对应当前代码，也不检查结构化结果里是否包含该 TC。报告可以给全部 TC 填 `EV-999`，同时再提供一份整体通过的 functional 证据来满足 testing 门禁。
- 建议建立统一的 `testCaseEvidenceBlockers`：每个计划 TC 的最终状态只能是「有效执行通过」「有效执行失败并阻断」「未执行且已按该 TC 接受风险」之一。
- 多 TC 可以共享一份 functional EV，但该 EV 必须 exit=0、非 baseline、当前代码指纹，且解析结果能映射到每个 TC；没有 TC 映射时必须提供人工证据映射或升级，不能只凭同一 EV 编号放行。
- 同一报告的「最终结论」也使用 `/PASS|通过/`（`src/validation.ts:3218-3220`），所以“未通过/不通过”会被识别为通过。应复用严格的状态枚举解析，禁止否定词和子串判定。

### I2. `scope="global"` 可以把非功能测试命令伪装成全局功能回归（高）

- 位置：`src/service/dev.ts:114-116,382-395,438-447,565-575`
- `evidenceScope` 只要看到显式 `scope="global"` 就返回 global，不限制 kind。于是 `req_verify(names=["build"], scope="global")` 或 lint/nfr/smoke 的全局标记也能满足缺陷的全局回归要求。
- 建议把“执行范围”和“证据用途”拆开：`scope=global` 只描述运行范围，能否满足缺陷全局回归还要看 `purpose/kind`。缺陷全局证据默认只接受 functional/test，或测试计划中显式登记、包含全部必需测试套件的命令。
- 补 build/lint/nfr/smoke 标记 global 仍被缺陷验证拒绝的负例；批量全局证据还应记录覆盖的缺陷 ID 和测试套件清单。

### I3. testing 出口没有要求当前指纹的 build/unit，缺陷修复后可以带旧构建与旧单测通过（高）

- 位置：`src/gates.ts:438-447` 对比 `src/gates.ts:470-509`
- development 要求 build、unit、functional 当前指纹证据，testing 只要求 functional/test。缺陷修复发生在 testing，代码指纹随之变化，此时旧 build/unit 证据不再有效，但出口不会检查它们。
- 建议定义统一的阶段证据矩阵，而不是各阶段散写：testing/GA 至少要求当前指纹的 build、unit、functional，以及按需求适用的 smoke、NFR、缺陷 targeted/批次 global。若 functional 确实聚合 build/unit，也必须在配置和结构化结果中显式证明，不能靠命令名推断。
- 这份矩阵应作为 OPT-09 缓存和 OPT-10 nextActions 的共同事实源，避免门禁、提示和简报各自维护一套。

### I4. 代码/测试评审通过后继续修改，testing/GA 不再检查批准是否已过期（中高）

- 位置：`src/gates.ts:60-154,450-509`
- `reviewGate` 只在 code_review/test_code_review 当前阶段运行。进入 testing 后修改产品代码或测试代码，虽然会触发新证据要求，但 testing/GA 不会重新检查此前的 code_review/test_code_review 批准是否仍匹配当前哈希。
- 影响：评审后削弱断言、删除边界用例或改变关键实现，可以在不重审的情况下走到 GA。
- 建议增加跨阶段的 `staleReviewBlockers`：检测评审后差异并按影响面处理。契约、共享状态、blocker/major 修复和断言删除必须 scoped-diff 或完整重审；文档/低风险局部修复可按既定批次策略处理，但不能完全无感。
- test-report 当前没有独立评审环节。release-blocker、高风险或带人工豁免的报告建议增加质量/提出人验收；普通报告可继续用结构化门禁，避免所有需求都增加一层会议式评审。

> 【修正后接受】按影响面分级实施（契约/共享状态/blocker-major/断言删除必须 scoped-diff 或重审；文档/低风险局部走批次），test-report 独立评审仅 release-blocker/高风险/带人工豁免按需，避免重新重型化。

### I5. 测试设计应左移到开发前，而不是代码评审后才开始（中高，设计流程）

- 位置：`src/constants.ts:112-141`
- 当前顺序是 development → code_review → test_design → test_code_review → testing。虽然计划必须从设计注册表生成，但测试角色拿到计划任务时实现已经完成，仍容易按实现现状设计断言。
- 建议拆成两层：
  1. 澄清/P1 阶段同步形成验收场景、风险清单和测试策略；
  2. P2/simple 设计冻结后、开发开始前完成正式 test-plan 与可测性评审，开发实现和测试代码可并行准备。
- 开发视角 DTC 与测试视角 TC 可以互相校验差异，但不能以后者补前者的方式反向复制。评审应重点问“如果实现换一种方式，这个测试是否仍能证明设计目标”。

> 【修正后接受】不接受“直接把 test_design 阶段左移到开发前”作为前置；按替代方案修正后接受：隔离测试设计角色/设计侧材料 + 设计驱动测试点目录 + 测试计划冻结与实现分离 + TC 身份贯穿 + 评审/模板补强；可选高风险左移默认关闭（TODO 44～49）；按最新评审修订：不新增角色/预设，改为现有 `req-tester` 的隔离 assignment；隔离须由 Host assignment-scoped 工具收口或隔离沙箱强制，不可只用提示词；不可验证时 fail-closed；设计文档已同步修订。

### I6. 建立可执行 TC 清单，让计划、测试代码和结果使用同一身份（高，承接 OPT-01/07）

- 建议每个 TC 至少有：
  `TC-ID | 设计/NFR 条目 | 测试文件 + 测试名 | 级别 | 风险/优先级 | 前置与数据 | 操作 | 正向 oracle | 反向 oracle | 证据模式`。
- 测试代码中使用稳定的 TC-ID 命名或注释映射，执行器输出标准 JUnit/JSON/TAP。插件校验 TC-ID 唯一、计划与代码双向无孤儿、结果与计划一一对应。
- OPT-07 目前“结构化结果找不到 TC 只 warning”的兼容策略可以保留给旧项目；新模板或显式启用结构化证据后，缺失映射、重复 TC、 skipped/xfail、报告声称通过但结果缺失都必须是 error 或已接受升级。
- 文档覆盖矩阵继续用于检查设计完整性，结构化执行清单用于检查真实执行，两者不可互相替代。

### I7. 缺陷回归要证明“修复前红、修复后绿”，不能只证明新测试会 pass（中高）

- 当前缺陷流程要求修复后的 targeted/global 证据，但没有强制证明复现用例在未修复代码上确实失败。新写一个永远通过的测试也能满足部分形式要求。
- 建议 blocker/major 或有自动复现条件的缺陷记录 red-green 链：
  `preFixFingerprint + 复现 TC 失败证据 → fix → 同 TC + affectedTests 通过 → 必需全局验证`。
- 无法在旧版本自动复现时，登记原因、最小复现步骤和人工确认，不能伪造 pre-fix 证据。缺陷关闭还应确认测试断言针对原根因，而不是只绕过报错或删除场景。
- 回归测试应进入长期测试集，后续需求的设计/影响面映射可以继续引用同一 TC。

### I8. 从“覆盖条目数量”转向“ oracle 强度与风险削减”（中）

- M-01～M-10、H-01～H-22 和设计条目矩阵适合防止漏想，但填满表格不等于测试有效。评审还应检查每个关键断言是否能区分正确与错误实现，是否存在 `expect(true)`、只检查调用、只检查文件存在等弱 oracle。
- 对核心计价、状态机、权限、数据一致性等高风险逻辑，建议做小范围 mutation testing（故意注入边界反转、状态覆盖、字段缺失等变异），检查测试能否杀死变异；不必对所有项目设置统一覆盖率数字。
- 行/分支覆盖率可作为发现未测区域的辅助指标，不能替代需求覆盖和断言质量。探索式/人工测试保留结构化脚本、观察结果和证据，不要把它当成无法证明时默认放行的出口。

> 【修正后接受】部分采纳/修正后接受：评审清单增加 oracle 强度/弱断言检查，高风险核心逻辑可选小范围 mutation testing；不设统一覆盖率/变异硬阈值，覆盖率仅辅助；探索式/人工测试保留结构化证据，不得作为默认放行出口。

### I9. 执行层应优先保证确定性、隔离与可归因（中）

- 测试计划显式记录环境、依赖、数据快照、随机种子、时间/时区、并发条件和清理要求；每个用例可独立重跑，不依赖执行顺序和上一用例遗留状态。
- 基线失败按具体 TC 和失败签名记录，而不只按命令名和 exit code。后续报告区分“既有失败”“新增失败”“已修复失败”，避免只看整命令红绿失去归因。
- flaky 重跑保留所有尝试并分类环境、产品、测试脚本原因；不得通过无限重试或 quarantine 静默消除失败。性能类按 H7 的同环境对比处理。
- Evidence 增加 `runBy` 和执行上下文。关键功能/高风险用例默认由测试角色独立执行；复用开发证据时按 IMP-0047 标记“仅证据汇总”，记录授权和残余风险。

### I10. 推荐落地顺序

1. **先封住执行证据绕过**：I1 的 TC↔EV 校验、I2 的 global kind 限制、I3 的 testing/GA 证据矩阵，以及最终结论否定词修复。
2. **再补评审后变化检测**：I4 防止评审后改代码/测试不重审。
3. **实施可执行 TC 清单与 red-green 缺陷链**：I6/I7 与 OPT-01/07/08 共用模型，避免另建一套重复事实源。
4. **最后左移流程并增强质量度量**：I5/I8/I9 按风险逐步引入，不增加所有项目统一的覆盖率或重型评审负担。

---

## J. 单步角色与整体流程深审

> 本轮按「角色 persona/preset → 简报 → 工具权限 → 实际服务动作 → 阶段门禁」逐项核对，并复核标准、简易、热修、CR、GA 与自动续跑。A～I 已列问题不在此重复。结论仍为静态审查，未运行 Node 测试。

### J1. 所有评审角色都可以“全 NA 批准”，核心检查项没有强制适用性（高，共性）

- 位置：`src/service/review.ts:114-149,217-230`
- `normalizeChecklist` 对所有检查项都接受 `pass/fail/na`；批准时只排除 `fail`，没有逐项 `naAllowed` 或 `naReason`。因此 CL、P1、P2、SM、CR、TR 的每一项都可填 NA，包括范围、契约、证据、构建、测试覆盖等核心项。
- 结合 A5 的证据正则过宽，评审可以在形式上完整提交、实质上未检查的情况下批准。这不是某个评审人的 prompt 问题，而是结构化提交层共同缺口。
- 建议在 `ChecklistItem` 增加 `required`/`naAllowed`，核心项禁止 NA；可 NA 项必须填写具体理由和适用性依据。批准至少要求所有 required 项 pass，不能仅要求“没有 fail”。补全 NA、核心项 NA、无理由 NA 的拒绝测试。

> 【修正后接受】NA 的适用性必须由插件按需求事实派生（无 UI/无契约/无对应风险等），不能仅凭评审人自报理由；核心项 required 不可 NA，NA 需理由+依据，批准要求 required 全部 pass；证据须引用材料来源/行/ID；按最新评审修订：适用性判定必须先改为结构化事实来源（`ApplicabilityFacts`，来自 OPT-01 结构化交付件/设计注册表/状态结构化字段），插件确定性派生 `required`/`naAllowed`，禁止从 Markdown 关键词或评审人自述推导；事实来源未落地前不单独上线 J1。

### J2. “真人确认/真人豁免”目前只是主控写入的自述，不是可信确认链（高，主控与全流）

- 位置：`src/service/clarify.ts:155-220`、`src/service/ga.ts:197-307`、`src/service/ga.ts:472-499`
- `req_scope_confirm` 可直接把 `confirmedBy` 写成输入值或 state.proposer；`req_escalate(resolve)` 可由 AI 主控自行填写 decision/acceptedItems。它们能证明“主控记录了这句话”，不能证明“提出人实际做过该决定”。
- `leadSessionID` 只是路由归属：`driveAction(bind)` 允许新主控会话直接接管，不能作为真人授权凭证。建议文档和信任边界明确区分“主控会话所有”与“提出人确认”。
- 热修也只在 persona/续跑提示中说“热修授权需要找真人”，`createRequirement(type="hotfix")` 没有授权字段或确认事件，主控可直接创建。
- 建议由 Host 在真实 `ask_user_question` 回答后生成不可由角色工具伪造的 `confirmationId`，scope/escalation/hotfix 记录该 ID、问题摘要、回答、确认时间和确认人。若 Host 暂时无法提供，至少把当前机制标为“主控代录、非独立真人证明”，高风险豁免不要把它描述成强身份验证。

> 【修正后接受】必须以 Host 能力为准：Host 能提供真实 ask_user_question 对应的不可伪造 confirmationId 时记录；若 Host 暂无该能力，必须如实标注“主控代录/lead-attested、非独立真人证明”，高风险豁免不得宣称强身份验证；热修授权同口径。

### J3. 技术栈“硬确认”与校验器 warning 相矛盾，简易模式提问链也不顺（中高，澄清/简易设计）

- 位置：`src/validation.ts:262-278`、`src/service/clarify.ts:55-116`、`docs/SPEC.md:267-273`
- 角色和模板写“未确认不得进入设计”，`checkTechStackConfirmation` 却只产生 warning。缺技术栈或没有确认人/时间的交付件仍可通过阶段门禁。
- 建议新需求改为 error；旧需求按创建时间或迁移标记一次性兼容，不要永久以“旧夹具”为由保留软检查。确认记录还应关联具体已回答的阻塞问题 ID，而不是只扫描“确认”字样。
- 简易模式的 designer-p2 可以补问，但 `question.add` 只允许 clarifier。当前可临时再调 clarifier 到 simple_design 提问，简报却没有这条调度路径。建议明确由主控/简易设计人可直接 add，或把“简易模式补问必须调 clarifier”写进 lead/designer 流程。

> 【修正后接受】新需求技术栈未确认必须 error，旧需求按创建版本/迁移标记兼容（需 workflowVersion 字段映射）；确认记录必须绑定已回答的问题 ID，不能扫描“确认”字样；明确简易模式补问路径（允许 designer-p2/主控 add 或文档化调 clarifier）。

### J4. CR 会删除下游历史并重用来版本号、轮次和 ID（高，变更流程）

- 位置：`src/service/ga.ts:71-85,126-177`、`src/store.ts:373-409`
- `invalidateDownstream` 直接删除下游 artifact 注册，并把 reviews 只保留 clarification_review。后续重交时 `old` 不存在，artifact version 重新从 1 开始；其他阶段的 review round 也重新从 1 开始。
- `nextFindingId`/`nextObservationId` 又按当前 state 中保留的记录数生成，CR 后可能再次生成 F-001/OBS-001。旧的 acceptedItems、导出文档和事件引用因此可能指向不同内容，破坏审计与排障。
- 建议历史记录只追加、不物理删除：旧 artifact/review 标记 `superseded`，门禁只选择 active 版本；版本号、轮次和 ID 使用持久计数器或 events 最大值。CR 应保存“哪一版被哪一版替代”的链，而不是只保留当前快照。

> 【修正后接受】append-only/superseded/active/持久单调 ID 之外，必须保留被替代交付件的内容快照或可追溯归档；否则旧 acceptedItems/旧 finding 指向的正文已被覆盖；CR 保存替代链，测试覆盖版本/ID 不重用。

### J5. GA 分析可以被主控直接跳过，GA 文档还没有按承诺标注失败（中高，改进分析角色）

- 位置：`src/service/ga.ts:512-625,329-410`
- lead 无需证明调用过 analyst 或发生真实错误，就能 `req_improvement(action="fail")` 写入 `failed_recorded`；门禁接受该状态。analyst 提交空列表也会 completed，且没有记录 persona 所说的“并说明”的理由。
- `deliverGa` 的返回文案称“ga.md 会标注分析未完成”，但 GA 内容没有 `gaAnalysis.status`。失败且 itemIds 为空时，文档只显示“本次未提交通用改进项”，与正常完成且无改进项无法区分。
- 建议 `failed_recorded` 必须绑定真实 analyst 尝试和错误详情；空列表提交增加 `rationale`。GA 文档显式输出 `completed/failed_recorded`、尝试次数、错误和残余风险，不能让 fallback 静默等价于完成。

### J6. 评审/GA 分析材料在提交时不重新核对完整 digest（中高，评审人与分析人）

- 位置：`src/service/review-input.ts:354-379,535-577,657-685`、`src/service/review.ts:295-390`
- `assertReviewInput` 对普通评审只比较 record.artifactHash；对 GA 分析则完全跳过 hash。材料中的问答、接受豁免、观察项、已有改进项等可以在取页后变化，而 artifactHash 不变。`reviewSubmit` 虽保存 inputDigest，却没有重新构建当前材料并比较。
- 影响：评审人可能基于旧的豁免或旧改进清单提交，尤其 GA 分析的 mergeInto 决策可能过时。
- 建议提交时重新计算当前材料 digest，与 delivery.digest 比较；普通评审同时保留当前 reviewHash 检查，GA 分析必须启用 digest 检查。分页读取记录也应带材料版本，而不只带总页数。

> 【修正后接受】提交时重建当前材料比 digest 必须在锁内、基于规范化材料快照；分页记录绑定材料版本；需评估大 diff 重建成本并缓存；普通评审同时保留 reviewHash/artifactHash 检查，GA 分析强制 digest 校验。

### J7. 交付件提交在锁外校验，锁内没有复查阶段，CR/并发下可能写回过期交付件（中高，作者角色）

- 位置：`src/service/clarify.ts:309-410`
- `artifactAction` 在 `withState` 之前完成 author、stage、allowedArtifacts 和 validateArtifact；锁内只检查冻结澄清哈希，没有重新确认当前阶段、作者和校验输入。
- 若等待锁期间发生 CR、advance 或其他状态变化，旧阶段交付件仍可能写入并注册，复活刚被失效的内容。`reviewSubmit` 也应在锁内复查 stage，虽然其材料/hash 检查能覆盖部分竞态。
- 建议把阶段/作者/允许类型复查和最终 validate 都放入同一状态锁；写 AGENTS.md 与写 artifact/state 的顺序也要考虑异常后的补偿，避免文件已改而 state 未注册。

### J8. testing/GA 没有统一检查当前分支与工作区干净，可能交付未提交或错误分支内容（高，开发到交付）

- 位置：`src/gates.ts:470-526`、`src/service/ga.ts:313-375`
- development 出口检查工作区干净，但 testing、ga_analysis 和 deliverGa 不再检查 `currentBranch === state.branch` 与 `isWorkingTreeClean`。`req_verify` 又允许在 dirty 状态产生新指纹证据。
- 影响：评审/测试期间的未提交修改可以成为最终交付内容；切换到其他分支后，也可以用新证据覆盖原需求分支语义。GA 仅记录 HEAD 和 diffStat，不会拒绝。
- 建议 `req_verify` 先校验需求分支；testing/ga_analysis/GA 出口统一检查需求分支、工作区干净、HEAD 与证据指纹一致。允许 dirty 跑测试，但不允许 dirty 交付。

### J9. 损坏 state 被静默跳过，需求 ID 可能重用并覆盖原状态（高，存储与创建）

- 位置：`src/store.ts:108-120,123-133,329-339`
- `listStates` 对 loadState 的任何异常都返回 undefined。`nextRequirementId` 又基于 listStates 计算最大编号；如果某个 REQ-003 的 state.json 损坏，它会被忽略，下一次创建可能再次分配 REQ-003，并覆盖原目录中的 state.json。
- 这同时掩盖损坏、破坏事件与状态的关联，且有真实数据丢失风险。
- 建议 ID 分配至少基于目录名/持久序列，不依赖可解析 state；遇到损坏目录应报错而不是跳过。listStates 返回显式错误列表，自动续跑不得把损坏需求当作不存在。

> 【修正后接受】损坏 state 显式报错/隔离、ID 基于目录名/持久序列之外，还需补并发 req_create 的 ID 分配原子性（目录/持久序列锁），否则多会话仍可撞号覆盖。

### J10. 热修流程实际会 testing 后回到两阶段设计，需确认是补文档还是状态机写反（中高）

- 位置：`src/store.ts:258`、`src/gates.ts:37-51`、`src/constants.ts:137-142`
- 热修从 development 开始，testing 后却进入 `design_p1 → design_p1_review → design_p2 → design_p2_review`，最后才 GA。`nextHotfix` 字段虽写了 design_p1，但 `nextStage` 又硬编码同样规则，文档没有说明这条“先实现测试、后补设计”的路径。
- 影响：热修不仅不是预期的短路径，还会在没有前置设计的情况下先完成 code_review/test，再补做设计评审；设计与实现谁先谁后的保证失效。现有测试没有覆盖完整热修阶段图。
- 建议明确产品语义：若 design_p1 是笔误，应 testing→ga_analysis；若确实要求补设计，必须在文档中命名“事后补设计/审计”并解释为什么不是 GA 前重新开发，同时简化不必要的热修交付要求。补一条完整热修状态机测试。

> 【修正后接受】必须先确认产品语义：若 testing → design_p1_review/design_p2_review 是笔误，改为 testing→ga_analysis；若确有“事后补设计/审计”语义，必须显式命名、解释设计与实现顺序保证，并补完整热修状态机测试。不能直接按现状文档修补。

### J11. 各角色除前述问题外的具体建议

| 角色 | 当前实现中的补充问题/建议 |
|---|---|
| req-lead | `roles.js:394-400` 把未知 preset 映射成 lead；在 `mountAllSessions=true` 时，任意未知角色都会获得主控服务权限。应仅对明确的主会话/主控 preset 放行，其他未知 preset fail-closed。`maxAutoContinuations=20` 是整个需求总续跑次数，正常双评审+返工也容易达到，建议改为阶段预算或无进展预算，并保留总硬上限。 |
| req-clarifier | 大量固定行数、14 角度和候选能力要求容易变成表格合规；建议把“必须问有分歧的问题”与“必须填写覆盖表”分开统计，零问题且后续结构问题集中时触发质量复查（承接 IMP-0046），不要为每个小需求机械制造提问。 |
| req-quality-reviewer / reviewer-p1 / reviewer-p2 | 除 J1 外，批准时的证据只校验字符串形态，建议 required 项必须引用材料中的具体来源/行/ID；零发现时增加对高风险判断的反证说明，而不是只写“通过”。 |
| req-designer-p1 / req-designer-p2 | 现状、复用、模块与接口映射主要是文本自述，建议关键 MOD/IF 必须引用真实文件/符号或“新建”标记；设计变更时记录受影响既有测试。简易模式合并角色可以接受，但应保留独立质量评审和 J3 的提问路径。 |
| req-developer | 除 E1/E2/I3 外，`writeAgentsGuide` 对带插件 marker 的后续人工修改会直接覆盖（`src/service/clarify.ts:255-270`）。建议支持用户保留区/合并，或在覆盖前返回差异并要求显式确认。长命令持锁、错误分支与未提交修改按 B2/J7/J8 收口。 |
| req-code-reviewer | 隔离材料设计是正确的，但 E2 的配置/脚本盲区、J1 的 NA 和 J6 的材料版本需要优先补；TR 评审对产品实现兼容性不能只看产品路径，至少对契约相关改动提供受限 diff。 |
| req-tester | 除 H/I 所列问题外，tester 同时 add 和 verify 自己的缺陷可以接受为开发外独立验证，但 blocker/提出人争议应引入质量评审或提出人验收，避免 tester 自己提出、自己拒绝、自己关闭而缺少第二判断。 |
| req-improvement-analyst | 除 J5/J6 外，建议记录“无改进项”的判断依据与素材摘要 hash；fallback 改进项写入 pending 时 GA 也应标明“尚未入正式索引”，不能只显示普通条目数。 |

> 【修正后接受】部分/修正后接受：writeAgentsGuide 保留人工修改区必须与 AGENTS.md 逐行一致门禁重定义边界（managed region/用户区比对规则）；lead 未知 preset 必须 fail-closed（仅明确需求 preset 放行）；autoDrive 改阶段/无进展预算+总硬上限；tester 缺陷争议引入质量评审/提出人；其余角色项按 §O 分流。

### J12. 当前角色隔离中值得保持的部分

- preset 能力边界总体清楚：lead 不写文件/不跑命令，作者角色只读源码，reviewer 无文件/搜索/shell，developer/tester 才能修改 checkout（`cordis.patch.yml`）。
- 大部分服务动作都有 `assertRole`/`assertStage`，不是只依赖 persona；双评审要求、材料分页与 hash、评审意见绑定版本等方向正确。
- 简易模式保留统一质量评审，标准模式 P1/P2 都有作者外评审；后续修复应优先补结构校验，不要推翻现有角色边界。

### J13. 本轮角色与流程修复顺序

1. **先堵授权与交付绕过**：J1 全 NA、J2 真人确认、J5 GA 分析 fallback、J8 分支/工作区。
2. **再保历史与状态完整性**：J4 CR ID/版本、J9 损坏 state；同步处理 A1/A2 的锁与 blockedOn。
3. **再处理材料与并发一致性**：J6 digest、J7 锁内复查，以及 I4 的评审后变化。
4. **最后调整流程与角色体验**：J3 技术栈、J10 热修、J11 各角色细节；这些需要明确产品语义后再改，避免仅把硬门禁继续叠加。

---

## K. 需求澄清角色专项深审

> 澄清阶段的目标应是形成唯一、自包含、经确认的下游输入，而不是同时存在“原始描述、问答、澄清件、可行性、state 快照”五套可能不一致的事实。J2/J3 已提到真人确认与技术栈，本节重点补充源头数据一致性和失效语义。

### K1. 新增/回答阻塞问题不会让范围冻结或已有批准失效（高，源头失效）

- 位置：`src/service/clarify.ts:55-153`、`src/gates.ts:332-377`
- `questionAction(add/answer)` 只修改 questions 与 `qa.md`。在 clarification_review 新增问题会设置 `blockedOn`，回答后又清除；但 `scope.frozen`、`scope.clarificationHash`、已有 review 都不变。
- `canAdvance` 只在 clarifying 检查未回答问题和 scope.frozen；clarification_review/simple_review 不检查这些条件，reviewHash 又只看交付件，不看问答版本。
- 复现链：范围已冻结 → 新增一个影响验收的阻塞问题 → 主控回答 → 旧冻结仍有效，若此前已批准则 artifactHash 也未变，可以继续进入设计。
- 建议给问题集增加 `questionsRevision`。语义性问题的 add/answer 必须使 `scope.frozen=false`、相关评审失效，并要求作者明确处置：更新澄清件后重新冻结，或登记“答案不改变范围/验收”的理由。不能仅用回答时间推断是否影响语义。

### K2. 问答不是下游角色的可靠输入，答案可能只停留在 qa.md 而丢失（高）

- 位置：`src/service/common.ts:303-348`、`src/service/clarify.ts:155-253`
- `relevantArtifacts` 中 designer-p1、designer-p2、developer、tester 的输入清单都没有 `qa.md`。后续评审材料虽包含问答，但真正负责实现设计/代码/测试的作者主要消费 clarification/simple-design。
- `confirmScope` 不检查答案是否已纳入澄清件，也不要求澄清件在最后一条语义性回答之后更新。因此“问过且回答过”不等于“下游能看到并使用”。
- 建议首选把已回答问题的结论编译进冻结澄清包，Q&A 只作审计证据；每个问题记录 `disposition: incorporated | no-impact | superseded` 和对应 REQ/章节。若保留独立 Q&A 输入，则所有下游作者简报必须包含固定版本 `qa.md`，冻结哈希也要覆盖它。

### K3. 范围冻结没有绑定 feasibility，评审后改成“不可行”仍可进入设计（高）

- 位置：`src/service/clarify.ts:155-253,309-410`、`src/gates.ts:332-377`
- scope 只保存 clarificationHash，没有 feasibilityHash。clarifier 在 clarification_review 可以重新提交 feasibility；当前 state.feasibility 仍是 confirmScope 时的旧值，reviewGate 不重新读取 verdict，也不重新确认 conditional 前置条件。
- 因而可以把已冻结的 feasible 改成 not_feasible，或由 conditional 改成另一组前置条件，旧 scope 和旧状态语义仍可能继续向后传递。clarification_review 本身也没有独立的 not_feasible 阻断；被评审主交付件是 clarification，feasibility 变化还不会改变评审 hash。
- 建议 scope 同时保存 `feasibilityHash + conditionsHash + questionsRevision`；每次进入/离开 clarification_review 都重新校验当前 verdict 和哈希。not_feasible 必须阻断，conditional 变化必须重新取得条件接受。

### K4. 重复 REQ ID 会在澄清冻结时被静默去重（高，基线完整性）

- 位置：`src/validation.ts:1283-1303,1396-1404`
- 功能需求循环只在 `!requirements.includes(id)` 时加入 ID，没有 duplicate error。声明条数也与“唯一 ID 数”比较，因此无计数声明或声明为去重后的数量时，重复行可以冻结通过。
- `design-registry` 后续能发现部分重复，但 `validateClarification` 只把 registry 放进 data，没有把 registry.errors 合并到自身 errors；问题被推迟到后续设计/测试，违背“开头就拦截”。
- 建议在 collectBaselineRequirementRows 阶段直接拒绝重复 ID，并合并 designRegistry.errors。补两个相同 REQ-001、跨多张基线表重复、声明条数恰好等于去重数量的负例。

### K5. 问题模型不足以证明“谁确认了什么”，回答历史还会被覆盖（中高）

- 位置：`src/types.ts:83-91`、`src/service/clarify.ts:55-153`
- Question 只有 text/why/blocking/status/answer/answeredAt，没有 options、推荐项、answeredBy、confirmationId、答案对应的问题版本，也没有 answeredBy 的真实身份。
- 已回答问题可以再次 answer，旧答案直接覆盖，审计上看不到“何时从 A 改为 B、为什么改”。`confirmedBy` 又可缺省为创建时的 proposer，而 proposer 默认只是字符串 `user`。
- 建议问题结构增加候选选项、推荐项与理由、提问版本、回答人/确认凭证、回答时间和处置结果；回答采用追加历史，当前答案只是最新投影。技术栈等固定问题应引用结构化 optionId，而不是只把整段答案复制到文档。

> 【修正后接受】Question v2 除选项/推荐/版本/回答追加历史/answeredBy/confirmationId 外，answeredBy/确认凭证必须按 J2 的信任档位如实标注（主控代录不能写成真人身份证明）。

### K6. 澄清的“硬要求”有大量 warning 软实现，关键范围缺口可以带病通过（中高）

- 位置：`src/validation.ts:262-284,885-913,486-513,594-613`
- 技术栈未确认只是 warning；ANG-01～14 缺失、角度行无结论只是 warning；按角度不做项缺行、占位或缺理由也多为 warning。只有“按角度的不做项表完全不存在”等少数情况是 error。
- 这与 persona 的“14 行齐全、逐项结论、不适用也要理由”不一致。再叠加 J1 的全 NA 批准，源头可能只有形式上的澄清覆盖。
- 建议把规则分为三层：语义必需项 error、格式建议 warning、旧需求迁移兼容。新需求不应继续用“旧夹具兼容”作为永久软检查理由；兼容应由 state 的创建版本决定。

> 【修正后接受】warning 收紧必须按创建版本/workflowVersion 区分新旧需求（新需求 error、旧需求迁移兼容）；不得以“旧夹具兼容”永久保留软检查；同步补 workflowVersion 字段与旧 state 映射。

### K7. 可行性解析会误判否定句，依据与风险章节也可以只有标题（中）

- 位置：`src/validation.ts:1413-1440`
- verdict 先匹配 `/不可行/`，所以“不是不可行，而是有条件可行”会被判为 not_feasible。与 GA/测试报告的“未通过”误判属于同类关键词问题。
- `requireSections` 只要求“依据”“风险与应对”章节存在，没有检查其正文。一个合法结论加空依据/空风险即可通过结构校验。
- 建议结论使用严格枚举字段，不用自由文本子串；依据至少包含现有实现/技术约束/资源与依赖证据，风险要有具体应对。条件应有可验证完成标准和确认记录，而不只是非空行。

### K8. 验收口径和技术栈确认没有绑定到具体问题/条款来源（中高）

- 位置：`src/validation.ts:1082-1142,273-284`
- 验收语义表能检查四列非空，但每条的阈值和反证条件都可以由 clarifier 自行编写，没有来源问题/确认记录。技术栈确认也只是章节里出现“确认”。
- 结果是“形式上有验收口径”不等于“提出人认可了口径”。设计与测试会把这些文本当成冻结事实继续放大。
- 建议每个 REQ 的验收语义增加 `sourceQuestionId/confirmationId` 或 `source: proposer | existing-contract | reviewer`，允许从既有代码/契约继承，但要能区分“提出人确认”与“作者推导”。作者推导的新约束需评审明确接受。

### K9. 热修完全绕过澄清，hotfix-note 又不是必需交付件（高，最小入口缺失）

- 位置：`src/store.ts:258`、`src/service/clarify.ts:273-305`、`src/gates.ts:408-448`
- 热修直接从 development 开始；hotfix-note 虽在 allowedArtifacts 中，但 development 门禁只要求 dev-report 和 agents-guide，没有要求 hotfix-note。
- 因而问题根因、影响范围、复现条件、回滚方式和热修授权都可以没有最小冻结记录。后续再补两阶段设计也不能替代事前的风险边界。
- 建议热修只保留一个轻量入口包：问题/根因假设、影响面、复现 TC、授权 confirmationId、回滚与验证策略。无需套用完整 14 角度和 NFR 表，但 hotfix-note 应在 `req_dev_start` 前强制存在。

### K10. 澄清模板目前在“关键语义偏软、文档数量偏硬”之间失衡（中，设计建议）

- 重复 ID、问答与冻结一致性等关键语义存在缺口；同时候选能力至少 8 行、范围外至少 5 条、NFR 至少 8 行/6 类且至少一个适用等数量要求很硬。
- 这会鼓励为凑数写不相关范围外项、NFR 和表格，增加澄清成本，却不必然减少误解。IMP-0046 所述“早期只有格式问题、结构问题后移”与此一致。
- 建议取消统一数量指标，改为风险派生：主流程/异常/数据/集成/权限/兼容/部署等哪些与当前需求相关就展开，无关项一句理由即可。评价澄清质量应看“未决语义数、答案未接入数、冻结后变更数、后续结构 finding 数”，而不是表格行数。

> 【修正后接受】模板减重按风险派生可分阶段，但不得弱化 K1～K8 的语义硬约束；旧需求/测试按版本兼容；质量度量（未决语义/答案未接入/冻结后变更/后续 finding）需定义采集与不可绕过规则。

### K11. 建议的“冻结澄清包”契约

建议用一个版本化 ClarificationPacket 作为下游唯一事实源，至少包含：

```text
packetVersion / clarificationHash / feasibilityHash / questionsRevision
原始需求与提出人
REQ 条目（唯一 ID、描述、验收、优先级）
验收语义与来源确认
范围内/范围外及不做项依据
适用 NFR（允许零适用）与来源
技术栈、运行环境、确认问题与 confirmationId
可行性结论、前置条件、条件接受记录
问题处置（incorporated/no-impact/superseded）及未决项
冻结人、冻结时间、被替代的前一版 packetVersion
```

- 下游注册表、设计、开发、测试只消费同一 packetVersion；任何组成字段变化都产生新版本并使旧批准失效。
- 原始需求、Q&A、评审记录继续作为审计输入，但不再与冻结包竞争“哪份才是当前事实”。
- 简易模式也生成同样语义的 packet，只是减少表现形式和评审步骤，不应降低一致性要求。

> 【修正后接受】ClarificationPacket 必须不可变+带摘要、保留旧版本归档与替代链；与 OPT-01 结构化块、M1/M7 设计版本、证据/评审失效联动；任何组成字段变化产生新 packetVersion 并使下游批准/证据失效（旧证据复用需显式审批）；按最新评审修订：增加语义变化分类（`wording-format` vs `semantic` 及域细分），按结构化 packet 语义 diff 计算，`wording-format` 仅更新 packet 版本/审计、不触发下游全量返工；`semantic` 按域精细失效；歧义保守 `semantic`，AI 不得自降级。

### K12. 澄清专项建议补的端到端测试与实施顺序

优先补以下场景：

1. 冻结后新增并回答影响验收的问题，旧 scope/批准必须失效。
2. 答案只写 qa.md 未接入澄清包时，禁止进入设计；no-impact 处置可放行。
3. 冻结后 feasibility 改为 not_feasible 或修改 conditional 条件，必须阻断。
4. 两张基线表出现重复 REQ-001，即使声明数等于去重数量也必须报错。
5. 回答 A 后改为 B，历史保留两次回答及回答人/确认凭证。
6. 缺技术栈、缺角度结论、缺逐角度不做项的新需求不能靠 warning 通过。
7. 热修没有 hotfix-note/授权时不能 `req_dev_start`。

实施顺序建议：**K1～K4 先封源头一致性和重复 ID → K5/K8 建确认链 → K6/K7 收紧语义校验 → K9 补热修最小入口 → K10/K11 再做模板减重与统一 packet**。不要先继续增加澄清表格字段。

---

## L. 两阶段设计专项建议

> P1 应回答“系统需要哪些可验证行为”，P2 应回答“这些行为由哪些真实模块、接口、状态和测试实现”。当前双评审和哈希失效方向正确，但 P2 的不少机械校验仍停留在“有表格、有 ID”，需要先把实施契约补实，而不是继续增加章节。

### L1. P2 多类关键字段没有非空校验，空壳设计也能进入开发（高）

- 位置：`src/validation.ts:1751-1838`
- MOD 只校验 ID 格式和 FP 引用，没有校验 `路径`、`职责` 非空；因此模块可以没有交付文件，registry.files 为空后还会失去后续文件对账。
- IF 只要求接口表存在且有行，没有校验 `签名`、`入参`、`出参`、`错误码` 内容，也没有验证 IF 的模块引用类型。
- WB 只校验 ID 与 MOD 引用，没有校验 `覆盖点`、`方法`、`预期`；DTC 只校验 ID 与 TP 引用，没有校验 `前置`、`步骤`、`预期`。
- 建议为 MOD/IF/WB/DTC 分别建立字段级 schema，必填项、占位符和引用类型逐项校验。测试用例至少要有可观察预期与反证条件，不能只满足“每个 TP 都有一个 DTC ID”。

> 【修正后接受】字段必填校验需按需求类型条件化（如无接口/纯声明式模块可显式写不适用/无独立 WB + 理由），但不得用“不适用”放行未实现的关键字段；空字段/占位一律 error；测试用例须有可观察预期与反证条件。

### L2. §13「开放问题」没有接入门禁，未定设计可以静默流入实现（高）

- 位置：`src/constants.ts:778-789`、`src/validation.ts:1722-1928`
- P2 模板保留了「开放问题」，但 validateP2 没有读取它。写“重试策略待定”“接口兼容性待确认”不会像约束表中的待定项一样触发升级或阻断。
- 这形成了 checkConstraintInheritance 的旁路：同一个待定事项放约束表会被检查，放开放问题则没人管。
- 建议开放问题逐行结构化，必须关联 Q-xxx 或 ESC-xxx；未回答/未解决即阻断。若确实无开放问题，才允许写“无”。普通措辞备注与真正未决设计应分开，避免任何“待定”字样都误伤。

### L3. 契约项缺少父子关系与引用类型校验（高）

- 位置：`src/design-registry.ts:276-307,404-427,484-523,611-624`
- `finalizeRegistry` 只检查引用 ID 是否存在，不检查引用 kind。IF 的“模块”若写 FP-001，只要 FP-001 存在，通用注册表不会认为它非法，validateP2 也没有额外的 IF→MOD 类型检查。
- `registerContractRows` 对所有 FIELD/FRAME/UI 都写 `refs: []`，模板中的“所属接口/帧/界面”没有进入注册表；UI 映射中的接口字段/帧字段也没有形成 UI→FIELD/FRAME 引用。
- 结果是 FIELD 可以挂错 IF、FRAME 可以没有所属帧、UI 可以引用不存在或错误的字段，直到测试甚至实现才发现，且生产—传输—消费矩阵无法证明它们属于同一条链。
- 建议定义带类型的边：`IF→MOD`、`FIELD→IF`、`FRAME→IF/FRAME_GROUP`、`UI→FIELD/FRAME`、`WB→MOD`、`DTC→TP`。父引用必填、类型错误、孤儿和循环都应在 P2 阶段报错；契约生产端/承载/消费端单元格也不能为空。

> 【修正后接受】带类型父子边/必填父引用/类型错误/孤儿/循环必须在 P2 报错；同时为旧表格缺父子列提供迁移/版本化策略，不能新规直接破坏既有需求。

### L4. 设计文件路径可能被静默丢弃，非法路径不一定形成错误（高）

- 位置：`src/ui-design.ts:195-213`、`src/design-registry.ts:139-172`
- `extractPathTokens` 只识别带 1～8 位扩展名的路径，Dockerfile、Makefile、.nvmrc、扩展名较长文件以及目录声明会被忽略，尽管 reconcile 名义上支持目录。
- `addFile` 对包含 `..` 或绝对路径直接 return，而不是记录 registry error。结果是设计声明的非法路径可能从 registry.files 消失，后续 reconciliation 反而检查不到它，与“非法路径直接 blocker”的契约不符。
- 建议保留原始路径并产生明确错误，先校验再规范化，不要把非法输入清洗成另一个安全路径或静默丢弃。文件清单应支持显式目录、无扩展名文件和点文件；占位符与真实路径应通过结构化字段区分，而不是靠正则猜测。

### L5. 状态设计只核对 P1 的 current/event 是否出现，未验证状态图语义（中高）

- 位置：`src/validation.ts:1645-1680,1874-1903`
- P2 覆盖检查只要求 P1 的每个 current/event 在表中存在。nextState、守卫、处理、副作用可以为空或改变含义；重复 current+event、冲突下一状态、不可达状态、缺少终态和非法迁移都没有检查。
- P1 同样只要求 current/event/nextState，守卫与动作可为空。模板中的终态守卫要求主要依赖文字提示，未落实到图规则。
- 建议把状态表解析为图：检查引用状态已声明、迁移确定、关键路径可达终态、终态迟到事件无操作、异常/超时/重复事件有去处。无法判定的非确定迁移要显式说明，而不是允许多行同 current+event 给出不同结果。

> 【修正后接受】状态图语义检查必须允许显式声明“不可判定/非确定迁移 + 理由”并受评审复核，不能靠正则猜自然语言守卫或强制所有迁移形式化；终态迟到事件、可达性、冲突迁移按显式图规则校验。

### L6. 现状与复用分析是“工具名字 + 文本自述”，不能证明读对了代码（中高）

- 位置：`src/validation.ts:1451-1507,1624-1643,1840-1859`
- 只要文本出现 `codegraph/ast_search/grep/read` 等词和“调用方/影响面/兼容”等关键词即可通过。没有验证所引用的文件、符号、入口是否存在，也没有工具调用证据哈希。
- 这会让 P1/P2 的复用、改造和影响面分析看起来有依据，实际可能指向旧文件或臆造符号。
- 建议现状引用采用 `{path, symbol, kind: existing|new, note}`，由作者工具可读取的代码仓做存在性校验；能用 AST 时校验符号与调用关系，不能用 AST 时至少校验文件/入口和人工评审引用。工具不可用应记录降级，而不是把工具名本身当证据。

> 【修正后接受】结构化引用须区分 existing 与 new：existing 校验真实文件/符号，new 对应交付清单并在后续实现核对；AST 不可用时显式记录降级与替代证据，不能把工具名本身当证明。

### L7. DFX、可靠性和详细流程仍是关键词覆盖，容易“标题即设计”（中）

- 位置：`src/validation.ts:1617-1621,1683-1694,1861-1871,1905-1909`
- 可靠性要求故障模式/重试/超时等词全部出现，DFX 要求七个维度词出现，详细流程命中任意三个维度词即可，NFR 实现只检查指标全文出现。
- 模板标题本身已包含大量关键词，不能证明有真实故障分析、资源预算、异常路径或实现措施。H2 已建议 NFR-ID 化，P1/P2 还需要把响应内容绑定到具体 MOD/IF/状态和测量方式。
- 建议按适用性填写“故障/风险 → 影响 → 设计措施 → 验证”，没有该风险时写不适用理由。详细流程至少要求主流程与一个异常/边界场景具有输入、步骤、结果和副作用，不再按关键词数量判定。

### L8. WB 的角色语义不一致：persona 写“工作包”，实现实际是“白盒测试”（低但需统一）

- 位置：`roles.js:189` 对比 `src/constants.ts:756-760`、`src/validation.ts:1786-1811`
- designer-p2 被告知“FP 拆成模块 MOD 与工作包 WB”，模板和校验却把 WB 定义为白盒测试用例。
- 这会让角色产出另一种内容，或误以为还要做任务拆解/排期。
- 建议统一为“白盒测试 WB”；若确实需要工作包，另设 WP，包含依赖、交付边界和验收，不复用 WB ID。

### L9. P2 的接口错误模型、兼容/迁移和配置设计还缺少可执行内容（中高）

- 位置：`src/constants.ts:675-679,774-789`
- IF 的错误码列只有表头要求，没有错误码作用域/冲突、触发条件、调用方处理和对应负向用例；§12「兼容/迁移/配置/可观测性」也没有校验。
- 建议每个公开 IF 至少描述正常返回、错误类型/条件、可重试性、调用方行为和兼容策略；每个错误分支映射 WB/DTC/TC。涉及旧数据/旧接口时才强制迁移、回滚和配置项默认值/生效边界，避免所有需求都填一套。

> 【修正后接受】错误模型/兼容迁移/配置要求按条件强制：仅涉及旧数据/旧接口/配置暴露时才要求迁移/回滚/默认值/生效边界，不能对所有需求加同一套重负担；每个公开 IF 的正常/错误/可重试/调用方行为与负向映射仍必填。

### L10. 两阶段的追踪矩阵应由统一 DesignGraph 生成，不再手抄（高，结构建议）

- 当前 REQ/FP/TP/MOD/IF/WB/DTC/FIELD/FRAME/UI 分散在多张表，追踪矩阵又是自由文本。建议统一成带类型节点和边的 DesignGraph：

```text
REQ → FP → TP → DTC
       ↓      ↘
      MOD → IF → FIELD/FRAME → UI
       ↓      ↘
       WB      契约生产/承载/消费
NFR → 设计响应 → MOD/IF/配置 → 测量/TC
```

- P1 只创建 REQ/FP/TP、状态与风险语义；P2 引用同一节点并补 MOD/IF/状态实现/WB/DTC，不复制重写上游定义。
- 追踪矩阵、设计注册表、测试覆盖矩阵和文件对账都从该图派生；删除节点时必须显示下游影响，不能只删当前表行。
- 每条边定义 `requiredKinds/cardinality`，例如 FP→REQ 至少一条、MOD→FP 至少一条、FIELD→IF 恰好一个父接口。上游 hash 作为 P2 输入元数据，不要求设计人手写版本号。

> 【修正后接受】DesignGraph 不能成为第三套手抄事实源：应与 OPT-01 结构化交付件同源自动生成，分阶段迁移，派生追踪矩阵/注册表/测试覆盖/文件对账；保留旧 Markdown 派生适配与校验。

### L11. 保留双评审，但按风险调整设计深度（中）

- P1 由澄清人做保真评审、独立 reviewer 做结构评审，P2 再由 P1 作者保真和独立 reviewer 评审，这一组合值得保留。
- 当前“每个 MOD 必须有 WB、每个 TP 必须有 DTC”容易让简单 getter、纯转发模块也产生凑数用例。建议 FP/TP/契约必须覆盖，纯转发/声明式模块允许写“无独立 WB：原因”，把测试强度集中在状态机、权限、数据和共享契约。
- J1 的全 NA、材料 digest 和证据形态仍是评审有效性的前置修复项；否则 DesignGraph 再完整也可能被形式批准。
- P1/P2 评审应分别关注不同问题：P1 看行为完整性、边界与未知项，P2 看真实模块/接口/状态可实现性和副作用，避免两阶段重复检查同一批关键词。

> 【修正后接受】“无独立 WB + 理由”必须限制为纯转发/声明式模块并受评审复核（防所有模块滥用），FP/TP/契约覆盖仍必填；保留双评审并按风险区分 P1/P2 关注点。

### L12. 推荐补测与实施顺序

优先补这些负例：

1. MOD 空路径/职责、IF 空签名/入参/出参/错误码、WB/DTC 空步骤或预期。
2. IF→FP 的错误类型引用、FIELD 挂错 IF、UI 引用不存在的 FIELD、契约端点为空。
3. Dockerfile/.nvmrc/目录、`../x`、绝对路径进入交付清单时必须给出明确结果，不能消失。
4. P2 开放问题未解决、conditional 可行性变化后仍尝试进入开发。
5. 重复/冲突状态迁移、不可达状态、终态被迟到事件覆盖。
6. 引用不存在文件/符号的现状分析，不能只靠写 `grep` 通过。

实施顺序建议：**L1～L4 先补实施契约和路径完整性 → L5/L6/L9 补状态与真实代码依据 → L10 统一 DesignGraph → L7/L8/L11 再统一术语、评审深度和模板**。不要先继续增加 P2 新章节。

---

## M. 代码实现角色专项：设计—实现一致性

> 当前设计对账主要回答“声明的文件是否存在、是否非空”，但历史问题通常发生在“文件存在，模块/接口/UI/行为却没有按设计实现”。开发角色需要从文件对账升级为设计条目级实现对账，并把证据绑定到设计和代码两个版本。

### M1. 验证证据没有设计版本，CR 改设计后旧证据仍可复用（高）

- 位置：`src/types.ts:200-218`、`src/service/ga.ts:71-85`、`src/gates.ts:438-447,486-504`
- Evidence 只有代码 fingerprint，没有 designHash/packetVersion/testPlanHash。CR 的 invalidateDownstream 不清理 evidence 和 developmentStartedAt，只清 state 上的两个指纹字段。
- 如果 CR 只改变设计/验收而代码不变，旧 build/unit/functional 的代码指纹仍等于当前代码指纹。重新提交 dev-report/test-report 后，旧证据可以满足当前门禁，尽管它验证的是旧设计。
- 建议 Evidence 增加 `designRevision`（或 K11 packetVersion）和必要的 testPlanHash；设计语义变化必须使相关证据失效。若影响分析认定旧证据仍覆盖新设计，也应显式登记复用依据和覆盖条目，不能默认“代码没变所以测试仍有效”。

> 【修正后接受】设计版本变化使证据失效之外，旧证据复用/豁免必须由测试/评审确认并登记依据与覆盖条目，禁止开发自批；旧设计证据应注明原 designRevision/packetVersion 以保证可追溯。

### M2. reconciliation 只检查文件存在/非空，无法发现“有文件但实现缺失”（高，核心缺口）

- 位置：`src/reconcile.ts:46-99`、`src/design-registry.ts:74-83`
- 对文件只检查 size>0，对目录只检查非空；没有 MOD 导出符号、IF 签名/字段、UI 元素、状态迁移或错误分支的内容断言。
- 因而 layout.css 存在但没有设计布局、接口文件存在但没有声明导出、页面文件存在但缺少必需区域，都可能通过对账。`reviewScopeBlockers` 只补充“是否改了设计外文件”，不能证明设计内文件实现了设计内容。
- 建议在 MOD 中增加可选但机器可读的 `entry/export`，IF 使用 L1 所述完整签名和错误模型；实现阶段生成 MOD/IF/UI 对账结果，能 AST 时查符号，不能 AST 时要求真实入口/运行时证据，不能用 grep 字符串代替行为证明。

> 【修正后接受】内容级对账分阶段实施：先要求 MOD entry/export、IF 完整签名/错误分支、UI 元素/状态的机器可读声明与入口存在，再做符号/运行时证据；AST 不可用需显式降级，不得用 grep 字符串代替行为证明。

### M3. 开发报告不与实际 diff 和证据 state 对账（高）

- 位置：`src/validation.ts:2126-2170`、`src/constants.ts:795-865`
- validateDevReport 只要求「变更文件」章节存在和至少出现一个 EV 编号，没有读取该章节的文件清单，也不比较 changedFiles；构建/功能自测/代码指纹章节同样只看标题。
- 开发报告可以漏报真实改动、列出不存在文件、引用 EV-999 或写任意指纹，结构校验仍可能通过。实际证据门禁只能另行证明某些命令存在，不能证明报告内容真实。
- 建议变更文件清单由 git diff 自动生成，开发只补设计条目映射与修改目的；证据表由 state.evidence 自动渲染，禁止手填不存在的 EV。报告校验比较“实际改动 ⊆ 报告说明 + 排除清单”，并检查每份证据的 kind/exit/fingerprint。
- 架构与复用、AGENTS.md 也应从实际 import/diff/配置生成事实摘要，作者补充权衡，不要全靠自述。E2 的构建脚本/配置评审盲区需同时修复。

> 【修正后接受】自动生成变更文件/证据表/事实摘要时，必须保留独立核对来自设计注册表/实现矩阵 vs 实际 diff vs 测试结果的交叉比对，以及作者对差异/权衡/无代码变更理由的独立填写；防同源自证循环，并核对每份 EV 的 kind/exit/fingerprint。

### M4. UI smoke 是通用标记协议，没有逐 UI 元素证明设计被实现（高）

- 位置：`src/smoke.ts:69-145,215-270`
- 当前只要求页面 GET、若干资源、一个汇总 count，以及固定视口下的任意 interaction。没有 UI-NNN、DOM 选择器、可见性、状态或关键操作的逐项断言。
- 资源完整性也依赖 smoke 脚本自己报告：漏掉页面中的某个引用资源，只要明细行数与自报 count 一致，插件无法知道漏了。页面可以加载且任意按钮可点，但设计要求的区域仍不存在。
- 建议证据包含 `pageUrl/htmlHash/assets[]/viewport/interactions[]`，插件根据捕获 HTML 重新计算应请求资源，而不是仅接受脚本自报数量。
- 增加逐元素协议，例如 `SMOKE_UI_OK id=UI-001 selector=#result visible=true action=click state=result`，并与设计映射表比对。关键 UI 状态必须有反例，不能只做一次任意点击。

> 【修正后接受】必须定义捕获来源为真实渲染后的最终 DOM 与网络请求记录（适配 SPA/JS 渲染页面），由插件重算引用资源并与 UI-NNN 映射比对；同时定义证据防伪造/来源信任边界；逐元素协议保留关键状态反例。

### M5. 验证命令结束后才计算指纹，命令执行期间改写源码可能被掩盖（中高）

- 位置：`src/service/dev.ts:92-156`
- `runConfiguredCommands` 在命令完成后才计算 fingerprint，没有 beforeFingerprint。代码生成器、测试脚本或构建命令若修改了产品源码，证据会记录为“修改后的当前指纹”，但测试实际可能是在修改前的代码上运行。
- 这会破坏“证据对应当前代码”的基本语义，尤其测试命令自身有代码生成/格式化/快照更新行为时。
- 建议每条命令记录 before/after fingerprint、开始/结束 HEAD 和工作区状态。允许交付物源码发生变化时，该证据应判为需要复核或重新执行；快照更新与正常生成输出应分类，不能一律忽略。

> 【修正后接受】before/after 指纹检测必须与第 91 项 ChangeClass 分类共用 allowlist：合法生成物/快照更新与源码/构建配置变更分开；源码或构建配置变化一律使证据失效并重跑，生成物只记录不误伤。

### M6. 契约“生产—传输—消费”目前仍是文档矩阵，缺少运行时结果绑定（高）

- 位置：`src/design-registry.ts:385-460`、`src/validation.ts` 的契约接线矩阵校验、`src/smoke.ts`
- 设计声明和测试计划可以写出完整三端文本，但没有一个结构化执行结果证明字段真的由生产端产生、出现在传输帧中并被消费端读取。
- 建议每个契约项执行后输出标准结果：`contractId + producerEvidence + carrierEvidence + consumerEvidence + TC + codeFingerprint`。JUnit/JSON/TAP 适配器把结果映射到 TC 后，门禁逐 contractId 检查三端，而不是只检查 Markdown 行存在。
- L3 的父子类型是前置条件：FIELD/FRAME/UI 必须挂到正确 IF/MOD，否则运行时证据也可能证明的是另一条链。

> 【修正后接受】运行时契约结果必须带不依赖测试自报的 provenance（命令/配置哈希、harness/适配器归属、原始帧/调用结果捕获）；不得仅凭脚本打印 CONTRACT_OK 放行；与 OPT-07/第 87 项协同。

### M7. 开发入口只依赖阶段顺序，没有独立冻结设计输入快照（中高）

- 位置：`src/service/dev.ts:161-274`
- `startDevelopment` 检查阶段、git、工作区和命令配置，不读取或记录 design-p2/simple-design 的版本。正常流程依赖此前门禁，热修和异常/旧 state 下更没有统一设计快照。
- 建议进入 development 时写入 `implementationInput { packetVersion, designHash, baseCommit, branch }`，后续 diff、dev-report、评审材料和证据都带同一版本。设计发生 CR 时明确生成新的实现轮次，而不是只更新 developmentStartedAt 之外的文档状态。

### M8. 建议增加“设计条目 × 实际改动 × 测试证据”的实现矩阵（高，结构建议）

建议由插件自动生成并校验：

| 设计条目 | 必须实现的内容 | 实际文件/符号/入口 | diff 证据 | TC/运行证据 | 状态 |
|---|---|---|---|---|---|
| MOD-001 | 文件 + 导出/职责 | path + symbol | diff hunk | EV + case | 完整/缺失/偏差 |
| IF-001 | 签名 + 错误分支 | path + export/signature | diff hunk | 正反向结果 | 完整/缺失/偏差 |
| UI-001 | selector + 状态 + 操作 | 浏览器真实元素 | UI 截图/DOM 状态 | SMOKE_UI_OK | 完整/缺失/偏差 |
| FIELD-001 | 生产→帧→消费 | 三端真实位置 | 帧样例/调用结果 | CONTRACT_OK | 完整/缺失/偏差 |

- 该矩阵应成为 dev-report 的主体、code_review 的导航和 testing 的复核来源，不要另写一份手工自述。
- 对“设计不需要代码变化”的条目允许 `no-code-change + 原因`，对“实现必须偏离设计”走 CR 或结构化偏差批准，并记录替代关系，不要通过 file 存在性豁免掩盖。

### M9. 建议的开发阶段硬门槛顺序

1. **实现输入冻结**：packet/design hash、分支、baseCommit、工作区。
2. **实际 diff 对账**：设计内/设计外文件、MOD/IF/UI/契约符号与入口。
3. **真实命令验证**：记录 before/after 指纹和测试执行者，命令改变源码则重新复核。
4. **自动生成交付事实**：dev-report 的文件、证据、架构事实由 git/state 生成。
5. **评审与测试复核**：代码评审看设计条目级差异，testing 再按 TC/contract/UI 结果证明行为，不以文件存在作为完成依据。

### M10. 推荐补测与实施顺序

优先补以下场景：

- CR 只改验收、不改代码时，旧 functional 证据不得直接放行新设计。
- 设计声明 layout.css/接口文件存在，但缺少要求的选择器、导出或错误分支时必须阻断。
- dev-report 漏报一个实际改动文件、填写不存在 EV、伪造指纹时必须报错。
- smoke 少请求一个 HTML 引用资源、缺少 UI-001 或只点击无关按钮时必须失败。
- 测试命令执行中修改产品源码，before/after 指纹不一致时不能把原证据直接视为当前有效。
- 字段有生产端但没有帧字段、或帧存在但消费端未读取时，契约门禁必须失败。

实施顺序：**M1/M5 先保证证据版本可信 → M2/M4/M6 补真实实现和运行证据 → M3 自动生成开发报告事实 → M7/M8 统一实现输入与实现矩阵**。E1 的 targeted 开发入口、E2 的评审盲区和 I 系列测试证据问题应并行修复。

---

## N. 本轮回复与处置（2026-12-18）

> 说明：A/E/F 及引申条目已纳入 TODO 第 31～43 项与 `docs/2026-12-18-plugin-optimization-design.md` 修订；这里回复 H/I 新增条目（H3、I5 已先行落盘，一并列出索引）。处理结论同时写入 TODO 与 `docs/2026-12-18-nfr-test-evidence-design.md`。
>
> 编号说明：原 §J 已用于「单步角色与整体流程深审」（J1～J13），为避免重号，本节顺延为 §N；TODO 备注与设计文档引用的「H/I 回复记录」即指本节。下表的 TODO 条目与设计章节为固定映射。

### N.1 处置总览

| 条目 | 处置结论 | TODO 条目/位置 | 设计文档章节 | 补充修正说明 |
|---|---|---|---|---|
| H1 | 采纳（P0） | 第 51 项 | `2026-12-18-nfr-test-evidence-design.md` §H1 | 见 N.2 |
| H2 | 采纳（P0/P1） | 第 52 项 | 同上 §H2 | 见 N.2 |
| H3 | 已按用户确认的修订口径落盘 | 第 50 项 | `2026-12-18-nfr-applicability-challenge-design.md` | 见 N.2 |
| H4 | 采纳（按优先级裁剪） | 第 53 项 | `2026-12-18-nfr-test-evidence-design.md` §H4 | 见 N.2 |
| H5 | 采纳（P1） | 第 54 项 | 同上 §H5 | 见 N.2 |
| H6 | 采纳为指导矩阵（按风险域裁剪，不额外加硬门禁） | 第 55 项 | 同上 §H6 | 见 N.2 |
| H7 | 采纳（P1） | 第 56 项 | 同上 §H7 | 见 N.2 |
| H8 | 采纳（按风险） | 第 57 项 | 同上 §H8 | 见 N.2 |
| H9 | 采纳顺序（写入设计路线图，不单独设 TODO 项） | 设计文档路线图 | 同上 §H9 | 见 N.2 |
| I1 | 采纳（P0） | 第 58 项 | 同上 §I1 | 见 N.3 |
| I2 | 采纳并合并 | 并入第 34 项（不另设新条目） | 随第 34 项实施 | 见 N.3 |
| I3 | 采纳（P0） | 第 59 项 | 同上 §I3 | 见 N.3 |
| I4 | 采纳（P1） | 第 60 项 | 同上 §I4 | 见 N.3 |
| I5 | 已按替代方案落盘 | 第 44～49 项 | `2026-12-18-test-design-isolation-design.md` | 见 N.3 |
| I6 | 采纳（P1） | 第 61 项 | `2026-12-18-nfr-test-evidence-design.md` §I6 | 见 N.3 |
| I7 | 采纳（P1，blocker/major 优先） | 第 62 项 | 同上 §I7 | 见 N.3 |
| I8 | 部分采纳（P2） | 第 63 项 | 同上 §I8 | 见 N.3 |
| I9 | 采纳（P1） | 第 64 项 | 同上 §I9 | 见 N.3 |
| I10 | 采纳顺序（写入设计路线图，不单独设 TODO 项） | 设计文档路线图 | 同上 §I10 | 见 N.3 |

### N.2 H 节逐项回复（NFR 方向）

- **H1 证据门禁缺口**：采纳（P0）→ TODO 第 51 项；设计 §H1，统一 `nfrEvidenceBlockers(state, report, currentFingerprint)` 供 testing/GA/缺陷验证复用。补充修正：把 NFR 结论与最终结论的否定词误判（如“未通过/不达标”含“通过”子串）一并修复；把 gates 只查 EV 存在、接受 baseline/失败/旧指纹证据的问题一并纳入；报告行与 EV 的 `nfrId` 一致性、exit 0 但实测超阈值均须阻断；与 H5 实测值/独立复算对齐。
- **H2 NFR-ID 主键**：采纳（P0/P1）→ TODO 第 52 项；设计 §H2。补充修正：补充旧 NFR 表命名迁移（legacy 兼容并 warning、新需求强制 NFR-ID、删行须走 CR）；NFR 进入 `design-registry.ts` 并作为注册表条目；P1 的 DFX 七个关键词强制改为按 NFR-ID 检查设计响应（机制/作用模块/失败降级/权衡/验证方式）；与第 50 项零适用接口、第 45 项 TDP `nfr` kind 共用 NFR-ID 命名空间。
- **H3 零适用 NFR**：已按用户确认的修订口径落盘 → TODO 第 50 项 → `docs/2026-12-18-nfr-applicability-challenge-design.md`。口径：允许零适用，但必须 16 个类别逐类给出「适用/不适用」、每个不适用行有影响面+可核查依据+反证/再评估条件、经独立评审人按问句库逐类挑战且全部 upheld、结构化确认（`nfrApplicabilityChallenges`/`nfrApplicabilityConfirmed`），结论绑定交付件哈希/版本，变化即失效重评；零适用只免除“至少一个适用指标 + nfr 证据”，不免除功能验收/DFX/架构评审/残余风险登记。
- **H4 测量方案**：采纳（按优先级裁剪）→ TODO 第 53 项；设计 §H4。补充修正：`release-blocker`/`required` 强制完整测量方案，`observational` 可简化但至少保留场景/测量口径/执行映射/记录位置；性能容量资源类须有负载/环境/样本/聚合口径，可靠性类须故障注入/恢复目标/数据完整性，安全隐私类须反证条件与负面场景；不新增固定命令槽位，复用 `nfr` 并在证据中增加 `domain/scenario`，环境矩阵大的场景提供可选 `environment` 槽位；门禁以测试计划声明为准。
- **H5 实测值与复算**：采纳（P1）→ TODO 第 54 项；设计 §H5。补充修正：独立复算 verdict（退出码与自述 verdict 仅作辅助，exit 0 但超阈值、自述 pass 但复算 fail 均阻断）；`environmentHash` 覆盖 OS/运行时/关键依赖/负载生成参数/数据快照/测量脚本版本，环境或测量方案变化使旧证据失效；允许 `review/manual` 证据类型但须引用具体评审记录或真人 `acceptedItems` 精确接受，不得伪造 nfr 命令与 EV；原始样本/报告文件保留在证据目录（遵循脱敏规则并设体积上限/截断标记），state 只存摘要与哈希。
- **H6 风险域指导**：采纳为指导矩阵（按风险域裁剪，不额外加硬门禁）→ TODO 第 55 项；设计 §H6。补充修正：按 H6 七类风险域（性能/容量/成本、可靠性、安全/隐私/合规、可维护性/可测试性、可观测性/运维、兼容/部署/环境、易用性/可访问性）注入设计/测试简报、模板提示与评审说明；只对需求出现的风险域给出指导，不新增硬门禁或固定命令槽位；可维护性/可测试性不硬造耗时类自动证据；承接 IMP-0048。
- **H7 affectedNfrIds**：采纳（P1）→ TODO 第 56 项；设计 §H7。补充修正：开发在 `req_defect(fix)` 提出 `affectedNfrIds` 及推导依据，测试确认；无法判定时扩为全部相关 NFR；`touchesExecutionPath` 只触发性能/资源指标；性能/资源类缺陷须提供同环境基线值、修复后值与回归预算（复用 `environmentHash`），环境不可比时重测基线；失败重跑保留全部尝试并分类原因，禁止 best-of-N 取最好一次；与 TODO 第 15 项（F6）联动，替换“需求有任一 NFR 就要求 nfr”的兜底。
- **H8 独立验证与上线后闭环**：采纳（按风险）→ TODO 第 57 项；设计 §H8。补充修正：`Evidence` 增加 `runBy`/执行环境（environmentHash/摘要）/执行上下文（阶段/批次/是否复跑）；`release-blocker` 级 NFR 默认由测试角色独立复测；仅汇总开发证据时按 IMP-0047 显式标记“仅证据汇总”、记录范围裁剪授权与残余风险，不得自动等同独立验证通过；上线后监控指标/告警阈值/观察期/回滚条件仅对高风险可靠性/性能/兼容性指标强制，低风险本地需求不强制。
- **H9 推荐落地顺序**：采纳顺序——先 H1（证据误判放行）→ H2（NFR-ID 注册表与统一证据选择器）→ H4/H5（测量方案与实测值复算）→ H7/H8（affectedNfrIds 与独立验证/上线后闭环）；已写入设计文档路线图（§H9），不单独设 TODO 项。

### N.3 I 节逐项回复（功能测试与执行证据）

- **I1 TC↔EV 证据有效性**：采纳（P0）→ TODO 第 58 项；设计 §I1。补充修正：EV 必须存在、非 baseline、exit=0、当前代码指纹、kind 合法且能映射到该 TC；`EV-999` 等不存在编号拒绝；多 TC 共享 functional EV 时每个 TC 须有结构化结果映射或人工 `证据映射/说明`；报告「计划 vs 实际执行」与用例结果一致；最终结论改用严格状态枚举（PASS/通过/FAIL/不通过/未通过/失败），禁止否定词与子串判定；与 H1 共用同一证据选择器与有效性判定。
- **I2 global 范围与用途**：采纳并合并 → 并入 TODO 第 34 项（E3/E4/N1/A5.2 已含 global 范围白名单要求），不另设新条目。补充修正：把“执行范围 scope”与“证据用途 purpose/kind”分离，`scope=global` 只描述运行范围，能否满足缺陷全局回归还要看 purpose/kind（默认只接受 functional/test 或测试计划显式登记的全局套件）；批量全局证据须记录覆盖的缺陷 ID 与测试套件清单；补 build/lint/nfr/smoke 标 global 仍被拒绝的负例。
- **I3 统一阶段证据矩阵**：采纳（P0）→ TODO 第 59 项；设计 §I3。补充修正：testing/GA 至少要求当前指纹的 build、unit、functional，以及按需求适用的 smoke、NFR 有效证据、缺陷 targeted/批次 global；functional 若聚合 build/unit 必须在配置与结构化结果中显式声明并被校验，不能靠命令名推断；矩阵作为门禁、OPT-09 缓存与 OPT-10 nextActions 的单一事实源，不再各阶段散写。
- **I4 评审后变更检测**：采纳（P1）→ TODO 第 60 项；设计 §I4。补充修正：新增跨阶段 `staleReviewBlockers`，在 testing/ga_analysis/GA 检查 code_review/test_code_review 批准是否仍匹配当前哈希；按影响面处理——契约、共享状态、blocker/major 修复、断言删除/弱化必须 scoped-diff 或完整重审，文档/低风险局部修复走既定批次策略（OPT-08/第 26 项）且留痕；test-report 评审仅对 release-blocker、高风险或带人工豁免的报告按需增加质量/提出人验收，普通报告沿用结构化门禁，避免重型化。
- **I5 测试设计左移**：已按替代方案落盘 → TODO 第 44～49 项 → `docs/2026-12-18-test-design-isolation-design.md`。不接受“直接把 test-plan 阶段左移到开发前”作为前置；采用隔离测试设计角色（`req-test-designer`/`req_test_basis`）+ 设计驱动测试点目录（TDP）+ 测试计划冻结与实现分离 + TC 身份贯穿代码与证据 + 评审/模板/检查项补强；可选高风险左移策略（`testDesignLeftShift: off|risk`）列为 TODO 第 49 项，默认关闭、非本方案前置。
- **I6 可执行 TC 清单**：采纳（P1）→ TODO 第 61 项；设计 §I6。补充修正：TC 清单含 `TC-ID | 设计/NFR 条目 | 测试文件+测试名 | 级别 | 风险/优先级 | 前置与数据 | 操作 | 正向 oracle | 反向 oracle | 证据模式`（与第 45 项 TDP 列对齐，不重复两套）；测试代码稳定 TC-ID 映射（复用第 47 项精确 token 扫描器）+ JUnit/JSON/TAP 标准结果（复用 OPT-07 适配器）；计划与代码双向无孤儿、结果与计划一一对应；新模板/显式启用结构化证据后缺失映射、重复 TC、skipped/xfail、报告声称通过但结果缺失均 error 或已接受升级，legacy 旧项目保持 OPT-07 兼容 warning；与第 44～49 项、OPT-01/07/09 共用。
- **I7 red-green 缺陷链**：采纳（P1，blocker/major 优先）→ TODO 第 62 项；设计 §I7。补充修正：需新增 pre-fix 证据采集流程（fix 前按当前指纹运行复现 TC 并记录失败证据/日志/指纹）；无法自动复现时走人工登记原因、最小复现步骤与人工确认（`acceptedItems`），禁止伪造 pre-fix 证据；门禁校验 pre-fix 指纹与修复前一致、前后为同一复现 TC 身份；缺陷关闭确认断言针对原根因；回归测试保留进入长期测试集供后续需求引用。
- **I8 oracle 强度与风险削减**：部分采纳（P2）→ TODO 第 63 项；设计 §I8。补充修正：评审清单增加 oracle 强度/弱断言（`expect(true)`、只查调用、只查文件存在等）检查并提示；对核心计价、状态机、权限、数据一致性等高风险逻辑可选小范围 mutation testing，不设统一覆盖率/变异硬阈值；行/分支覆盖率仅作辅助发现手段；探索式/人工测试保留结构化脚本、观察结果与证据，不得当作无法证明时默认放行的出口。
- **I9 执行层确定性/隔离/归因**：采纳（P1）→ TODO 第 64 项；设计 §I9。补充修正：测试计划显式记录环境、依赖、数据快照、随机种子、时间/时区、并发条件与清理要求，用例可独立重跑；基线失败按具体 TC 与失败签名记录并区分既有/新增/已修复失败；flaky 重跑保留全部尝试并分类环境/产品/测试脚本原因，禁止无限重试或 quarantine 静默消除；Evidence 统一 schema v2 扩展 `runBy`/环境/执行上下文（与 H5/H8/I6 共用）；关键/高风险用例默认由测试角色独立执行，复用开发证据按 IMP-0047 标记。
- **I10 推荐落地顺序**：采纳顺序——先 I1/I2/I3 与 H1（执行证据绕过与 global 范围白名单）→ 再 I4（评审后变化检测）→ 再 I6/I7（可执行 TC 清单与 red-green 链）→ 最后 I5/I8/I9（左移与质量度量，按风险逐步引入）；已写入设计文档路线图（§I10），不单独设 TODO 项。

### N.4 实施级设计与归类

- `docs/2026-12-18-nfr-test-evidence-design.md` 为本批剩余条目（H1/H2/H4/H5/H6/H7/H8 与 I1/I3/I4/I6/I7/I8/I9）的实施级设计，含 **Evidence schema v2**、**统一证据选择器**（`nfrEvidenceBlockers`/`testCaseEvidenceBlockers`/阶段证据矩阵共用有效性与证据选择规则）、各条目改动文件/接口/验收测试，以及 H9/I10 的实施路线图。
- 已落盘 / 合并项：**H3 → TODO 第 50 项**（设计见 `docs/2026-12-18-nfr-applicability-challenge-design.md`）；**I5 → TODO 第 44～49 项**（设计见 `docs/2026-12-18-test-design-isolation-design.md`）；**I2 → 并入 TODO 第 34 项**（不另设条目）；**H9/I10 → 设计文档路线图**（不单独设 TODO 项）。
- 复用关系：TODO 第 51/54/58/59 项共用统一证据模型与选择器（与 OPT-07/OPT-09 及第 23/27/30 项协同）；第 52 项与第 50 项零适用接口衔接；第 56 项与第 15 项（F6）联动；第 58/61 项与第 44～49 项联动；第 60 项与第 26 项/OPT-08 联动；第 62 项与第 14～18/31～35 项联动；第 64 项与 H5/H8/I6 等共用 Evidence schema。

---

## O. J/K/L/M 专项回复与处置（2026-12-18）

> 导语：A/E/F 及引申条目已归属 TODO 第 31～43 项；H/I 条目已归属第 44～64 项（逐项回复见 §N）。本节回复第三轮新增的 J（J1～J13）、K（K1～K12）、L（L1～L12）、M（M1～M10）剩余专项条目，采用「采纳 / 修正后采纳 / 合并已有条目 / 保持 / 实施顺序」分类，并固定映射到 TODO 第 65～87 项。
>
> 设计文档（由另外两位设计者创建，文档名固定）：J/K 见 `docs/2026-12-18-role-flow-clarification-design.md`（对应 TODO 第 65～77 项等；J8 并入第 33 项）；L/M 见 `docs/2026-12-18-design-implementation-consistency-design.md`（对应 TODO 第 78～87 项）。H/I 设计为 `docs/2026-12-18-nfr-test-evidence-design.md`；H3 为 `docs/2026-12-18-nfr-applicability-challenge-design.md`；I5 为 `docs/2026-12-18-test-design-isolation-design.md`；OPT 为 `docs/2026-12-18-plugin-optimization-design.md`。
>
> 编号说明：沿用已有 J、K、L、M 评审章节与 N 回复章节，本节顺延为 §O。下表的 TODO 条目与设计文档为固定映射。

### O.1 处置总览

| 条目 | 处置结论 | TODO 条目/位置 | 设计文档 |
|---|---|---|---|
| J1 | 采纳（P0） | 第 65 项 | JK 设计 |
| J2 | 采纳/有条件（Host 确认能力） | 第 66 项 | JK 设计 |
| J3 | 采纳 | 第 66 项 | JK 设计 |
| J4 | 采纳（P0） | 第 67 项 | JK 设计 |
| J5 | 采纳 | 第 68 项 | JK 设计 |
| J6 | 采纳 | 第 69 项 | JK 设计 |
| J7 | 采纳 | 第 70 项 | JK 设计 |
| J8 | 采纳并合并（并入第 33 项，不另设） | 并入第 33 项 | JK 设计 |
| J9 | 采纳 | 第 70 项 | JK 设计 |
| J10 | 采纳（先确认产品语义） | 第 71 项 | JK 设计 |
| J11 | 采纳/分流 | 第 72 项及并入第 33/65/68/69/77/81 项 | JK 设计 |
| J12 | 保持（设计文档说明不改） | 不设 TODO 项 | JK 设计 |
| J13 | 采纳顺序（写入路线图，不单列） | 设计文档路线图 | JK 设计 |
| K1 | 采纳 | 第 73 项 | JK 设计 |
| K2 | 采纳 | 第 74 项 | JK 设计 |
| K3 | 采纳 | 第 75 项 | JK 设计 |
| K4 | 采纳 | 第 76 项 | JK 设计 |
| K5 | 采纳 | 第 66 项 | JK 设计 |
| K6 | 采纳 | 第 77 项 | JK 设计 |
| K7 | 采纳 | 第 77 项 | JK 设计 |
| K8 | 采纳 | 第 66 项 | JK 设计 |
| K9 | 采纳 | 第 71 项 | JK 设计 |
| K10 | 采纳（原则/分阶段） | 第 77 项 | JK 设计 |
| K11 | 采纳（与 K2 同项） | 第 74 项 | JK 设计 |
| K12 | 采纳顺序/测试清单（写入路线图，不单列） | 设计文档路线图 | JK 设计 |
| L1 | 采纳 | 第 78 项 | LM 设计 |
| L2 | 采纳 | 第 79 项 | LM 设计 |
| L3 | 采纳 | 第 80 项 | LM 设计 |
| L4 | 采纳 | 第 78 项 | LM 设计 |
| L5 | 采纳（图语义解析，兼容不确定迁移显式声明） | 第 80 项 | LM 设计 |
| L6 | 采纳（AST 降级+存在性校验） | 第 81 项 | LM 设计 |
| L7 | 采纳（结构化适用性，不按关键词计数） | 第 80 项 | LM 设计 |
| L8 | 采纳（统一 WB=白盒测试，工作包另设 WP） | 第 80 项 | LM 设计 |
| L9 | 采纳 | 第 78 项 | LM 设计 |
| L10 | 采纳（DesignGraph 分阶段落地，与 OPT-01 衔接） | 第 80 项 | LM 设计 |
| L11 | 采纳（保留双评审、风险调整深度） | 第 82 项 | LM 设计 |
| L12 | 采纳顺序/负例（写入路线图） | 设计文档路线图 | LM 设计 |
| M1 | 采纳 | 第 83 项 | LM 设计 |
| M2 | 采纳（AST/运行时证据降级） | 第 84 项 | LM 设计 |
| M3 | 采纳（自动事实+作者补充） | 第 84 项 | LM 设计 |
| M4 | 采纳（HTML 重算+逐 UI 元素协议） | 第 85 项 | LM 设计 |
| M5 | 采纳 | 第 86 项 | LM 设计 |
| M6 | 采纳（契约运行时绑定，依赖 L3） | 第 87 项 | LM 设计 |
| M7 | 采纳 | 第 83 项 | LM 设计 |
| M8 | 采纳（实现矩阵由 DesignGraph/diff/证据生成） | 第 84 项 | LM 设计 |
| M9 | 采纳硬门槛顺序（写入路线图，不单列） | 设计文档路线图 | LM 设计 |
| M10 | 采纳顺序/测试清单（写入路线图） | 设计文档路线图 | LM 设计 |

### O.2 J 节逐项回复（单步角色与整体流程）

- **J1 评审清单全 NA 批准**：采纳（P0）→ TODO 第 65 项；设计 JK 设计。`ChecklistItem` 增加 `required`/`naAllowed`/`naReason`/`naBasis`，核心项（范围、契约、证据、构建、测试覆盖等，清单逐项标注）禁止 NA；可 NA 项必须填写具体理由与适用性依据；批准要求所有 `required` 项 pass（不能仅“无 fail”）。证据须引用材料中的具体来源（文件路径/行号/ID/章节），与 A5.1（去掉过宽 `md` 分支）及第 35 项精确匹配器协调；零发现时对高风险项补充反证说明。checklist/评审 schema/模板/测试同步。
- **J2 真人确认链**：采纳/有条件（Host 确认能力）→ TODO 第 66 项。Host 在真实 `ask_user_question` 回答后可提供不可伪造 `confirmationId` 时，scope/escalation/hotfix 记录该 ID、问题摘要、回答、确认时间、确认人；Host 暂不支持时如实标注“主控代录、非独立真人证明”，高风险豁免不得宣称强身份验证；`leadSessionID` 仅路由归属不得作授权凭证。与 K5/K8/K11 统一问题/确认模型（第 66/74 项）。
- **J3 技术栈确认与简易模式提问链**：采纳 → TODO 第 66 项。新需求缺技术栈或确认人/时间为 error，旧需求按创建版本 legacy；确认记录关联具体已回答的阻塞问题 ID（不再扫描“确认”字样）；明确简易模式补问路径（允许 `designer-p2`/主控 add，或文档化“调 clarifier”）。
- **J4 CR 历史 append-only 与 ID/版本单调**：采纳（P0）→ TODO 第 67 项。下游历史 append-only，旧 artifact/review 标 `superseded`，门禁只选择 `active`；artifact 版本、review 轮次、F/OBS ID 用持久计数器或 events 最大值，不复用；CR 保存“哪一版被哪一版替代”的链。与第 60 项 staleReview、第 26 项/OPT-08 批次联动。
- **J5 GA 分析 fallback**：采纳 → TODO 第 68 项。`failed_recorded` 绑定真实 analyst 尝试与错误详情（lead 不能无证据 self-fail）；空列表提交增加 `rationale`；GA 文档显式输出 `gaAnalysis.status`（completed/failed_recorded）、尝试次数、错误与残余风险；记录“无改进项”判断依据与素材摘要 hash；fallback 写入 pending 时标明“尚未入正式索引”。与 J6 digest 联动。
- **J6 材料提交时 digest 复核**：采纳 → TODO 第 69 项。提交时重建当前材料并比较 digest；普通评审同时校验 `reviewHash`/`artifactHash`，GA 分析必须启用 digest 检查；分页读取记录带材料版本而非仅总页数；材料变化拒收。与第 42 项分页、第 24 项/OPT-06 联动。
- **J7 交付件提交锁内复查**：采纳 → TODO 第 70 项。`artifactAction` 的 author/stage/allowedArtifacts/validateArtifact 全部移入 `withState` 锁内复查（含 `reviewSubmit` 的 stage 锁内复查）；AGENTS.md 与 artifact/state 写入顺序与异常补偿明确，避免文件已改而 state 未注册。与第 31/23 项锁统一、OPT-05 协同。
- **J8 分支与工作区**：采纳并合并 → 并入 TODO 第 33 项（不另设条目）。`req_verify` 先校验当前分支=需求分支；`testing`/`ga_analysis`/`ga` 统一检查 `currentBranch===state.branch`、工作区干净、HEAD 与证据指纹一致；允许 dirty 跑测试但不允许 dirty 交付。
- **J9 损坏 state**：采纳 → TODO 第 70 项。需求 ID 基于目录名/持久序列，不依赖可解析 state；损坏目录显式报错（不跳过、不重用 ID 覆盖原 state）；`listStates` 返回错误列表；autodrive/创建/status 不把损坏需求当不存在。与 OPT-05 迁移/备份协同。
- **J10 热修流程语义**：采纳（先确认产品语义）→ TODO 第 71 项。确认 `testing → design_p1` 是否笔误：若是则改 `testing → ga_analysis`；若保留“事后补设计”，在设计/文档中显式命名并解释为何不是 GA 前重新开发，同时简化不必要的热修交付要求。补完整热修状态机测试。与 K9 最小入口同项。
- **J11 各角色执行细节**：采纳/分流 → 第 72 项及并入条目：reviewers 补强并入第 65 项（J1）；designer 现状引用并入第 81 项（L6）；clarifier 提问质量/覆盖表分离并入第 77 项（K6/K10）；code-reviewer 的材料版本/NA/配置盲区并入第 33/65/69 项；improvement-analyst 并入第 68/69 项（J5/J6）；lead preset fail-closed 与 `maxAutoContinuations` 阶段/无进展预算、`writeAgentsGuide` 保留人工修改、tester 争议复核 → 第 72 项。
- **J12 保持项**：保持（设计文档说明不改）。preset 能力边界、`assertRole`/`assertStage`、双评审、材料分页与 hash、意见绑定版本方向正确，后续只补结构校验不推翻角色边界。
- **J13 修复顺序**：采纳顺序，写入设计文档路线图（不单列 TODO）：先 J1/J2/J5/J8 → J4/J9 与 A1/A2 → J6/J7 与 I4 → J3/J10/J11。

### O.3 K 节逐项回复（需求澄清）

- **K1 问题集 revision 使冻结/评审失效**：采纳 → TODO 第 73 项。问题集增加 `questionsRevision`；语义性 add/answer 使 `scope.frozen=false` 且现有评审失效；要求作者更新澄清件后重新冻结，或登记“答案不改变范围/验收”的理由（no-impact）；不能以回答时间推断影响；`clarification_review`/`simple_review` 入口检查未答阻塞问题与冻结状态。补冻结→新增影响验收问题→回答后旧 scope/批准失效的测试。
- **K2/K11 问答编译进冻结澄清包 + ClarificationPacket 单一事实源**：采纳 → TODO 第 74 项（同项）。每个问题记录 `disposition: incorporated | no-impact | superseded` 与对应 REQ/章节，已答结论编译进冻结澄清包，qa.md 仅作审计；版本化 `ClarificationPacket` 为下游唯一事实源（packetVersion/clarificationHash/feasibilityHash/questionsRevision、原始需求与提出人、REQ 条目、验收语义与来源确认、范围内/范围外及不做项依据、适用 NFR（允许零适用）与来源、技术栈/运行环境/确认问题与 confirmationId、可行性结论/前置条件/条件接受、问题处置及未决项、冻结人/冻结时间/被替代前一版 packetVersion）。下游只消费同一 packetVersion，任何组成字段变化产生新版本并使旧批准失效；简易模式同语义；与 OPT-01、第 50/H 项、K1/K3/K5/K8、M1/M7 衔接。
- **K3 scope 绑定 feasibilityHash/conditionsHash/questionsRevision**：采纳 → TODO 第 75 项。scope 保存这三个哈希；每次进入/离开 `clarification_review` 重新校验当前 verdict 与哈希；`not_feasible` 阻断推进；`conditional` 条件变化必须重新取得条件接受；feasibility 变化进入评审失效哈希。
- **K4 重复 REQ ID 拒绝与 registry.errors 合并**：采纳 → TODO 第 76 项。`collectBaselineRequirementRows` 阶段直接拒绝重复 ID（同表与跨表）；`validateClarification` 合并 `designRegistry.errors` 到自身 errors；声明条数不得以去重后的数量掩盖重复；补相同 REQ-001、跨多表重复、声明数=去重数负例。与第 8 项基线解析、第 35 项协同。
- **K5/K8 问题模型与验收语义/技术栈来源绑定**：采纳 → TODO 第 66 项。`Question` 扩展 options、推荐项与理由、提问版本、answeredBy、confirmationId、回答时间、处置；回答追加历史（当前答案为最新投影）；验收语义每 REQ 增加 `sourceQuestionId`/`confirmationId` 或 `source: proposer | existing-contract | reviewer`，区分“提出人确认”与“作者推导”，作者推导的新约束须评审明确接受；技术栈固定问题引用结构化 optionId，确认绑定来源问题。
- **K6/K7/K10 澄清语义硬化与模板减重**：采纳 → TODO 第 77 项。规则三层：语义必需项 error、格式建议 warning、旧需求按创建版本 legacy 兼容；新需求缺技术栈/缺逐角度结论/缺逐角度不做项或占位即 error；可行性结论用严格枚举字段（不用自由文本子串，修复“不是不可行”误判），依据须含现有实现/技术约束/资源与依赖证据，风险须有具体应对，条件须有可验证完成标准与确认记录；减少硬数量指标（候选 ≥8、范围外 ≥5、NFR ≥8 行/6 类）改风险派生；澄清质量看未决语义数、答案未接入数、冻结后变更数、后续结构 finding 数。
- **K9 热修最小入口包**：采纳 → TODO 第 71 项。`hotfix-note` 在 `req_dev_start` 前强制存在，含问题/根因假设、影响面、复现 TC、授权 confirmationId、回滚与验证策略；不套完整 14 角度/NFR 表。
- **K12 推荐落地顺序与测试清单**：采纳顺序/测试清单，写入设计文档路线图（不单列 TODO）：K1～K4 先封源头一致性与重复 ID → K5/K8 建确认链 → K6/K7 收紧语义校验 → K9 补热修最小入口 → K10/K11 模板减重与统一 packet；7 组端到端测试写入设计测试清单与对应条目验收。

### O.4 L 节逐项回复（两阶段设计）

- **L1/L4/L9 P2 字段级契约、错误模型与路径完整性**：采纳 → TODO 第 78 项。MOD/IF/WB/DTC 字段级 schema（必填/占位/引用类型逐项校验，DTC 可观察预期+反证条件）；路径保留原始输入，支持目录、无扩展名文件（Dockerfile/Makefile）、点文件（.nvmrc）与长扩展名，非法路径（绝对/`..`）产生 registry error 不静默丢弃，占位符与真实路径用结构化字段区分；IF 错误模型（正常返回/错误类型与条件/可重试性/调用方行为/兼容策略/错误码作用域与冲突/对应负向用例），错误分支映射 WB/DTC/TC，仅涉及旧数据/旧接口时强制迁移/回滚/配置默认值。
- **L2 P2 开放问题接入门禁**：采纳 → TODO 第 79 项。§13 开放问题逐行结构化并关联 Q-xxx 或 ESC-xxx；未回答/未解决阻断；确实无开放问题才允许写“无”；普通措辞备注与真正未决设计分开，不误伤。
- **L3/L5/L7/L8/L10 DesignGraph/状态图/DFX/WB/派生追踪**：采纳 → TODO 第 80 项。L3 类型化边 `IF→MOD`、`FIELD→IF`、`FRAME→IF/FRAME_GROUP`、`UI→FIELD/FRAME`、`WB→MOD`、`DTC→TP`，父引用必填、类型错误/孤儿/循环在 P2 报错，契约三端不得为空；L5 状态表解析为图（引用已声明、迁移确定、关键路径可达终态、终态迟到事件无操作、异常/超时/重复事件有去处；无法判定的非确定迁移显式声明，不允许同 current+event 多结果）；L7 DFX/可靠性改“故障/风险→影响→设计措施→验证”结构化适用性，无风险写不适用理由，详细流程须主流程 + 至少一个异常/边界场景含输入/步骤/结果/副作用，不按关键词数量；L8 统一 WB=白盒测试，工作包另设 WP（依赖/交付边界/验收，不复用 WB ID）；L10 DesignGraph 分阶段落地（P1 建 REQ/FP/TP/状态与风险，P2 引用并补 MOD/IF/状态实现/WB/DTC；边定义 `requiredKinds/cardinality`；上游 hash 作输入元数据；追踪矩阵/注册表/覆盖矩阵/文件对账由该图派生，删节点显示下游影响），与 OPT-01 衔接。
- **L6 现状/复用结构化代码引用**：采纳（AST 降级+存在性校验）→ TODO 第 81 项。引用 `{path, symbol, kind: existing|new, note}`；存在性校验可读代码仓；能用 AST 时校验符号与调用关系，不能用 AST 时至少校验文件/入口并保留人工评审引用；工具不可用记录降级而非把工具名当证据；设计变更记录受影响既有测试。
- **L11 保留双评审、按风险调整深度**：采纳 → TODO 第 82 项。保留 P1/P2 双评审（澄清人保真 + 独立结构/实现评审）；FP/TP/契约必须覆盖，纯转发/声明式模块允许写“无独立 WB：原因”；测试强度集中于状态机、权限、数据、共享契约；P1 看行为完整性/边界/未知项，P2 看真实模块/接口/状态可实现性与副作用，避免重复关键词检查。
- **L12 推荐补测与实施顺序**：采纳顺序/负例，写入设计文档路线图（不单列 TODO）：L1～L4 → L5/L6/L9 → L10 → L7/L8/L11；6 组负例写入设计测试清单与对应条目验收。

### O.5 M 节逐项回复（设计—实现一致性）

- **M1/M7 证据设计版本与实现输入冻结**：采纳 → TODO 第 83 项。Evidence 增加 `designRevision`（或 packetVersion）与必要 `testPlanHash`，设计语义变化使相关证据失效；复用旧证据须显式登记复用依据与覆盖条目；进入 development 写 `implementationInput { packetVersion, designHash, baseCommit, branch }`，后续 diff/dev-report/评审材料/证据带同一版本；CR 生成新的实现轮次。与第 74 项 packet、第 59 项证据矩阵、第 60 项 staleReview、OPT-08 衔接。
- **M2/M3/M8 内容级对账、自动事实与实现矩阵**：采纳 → TODO 第 84 项。M2：MOD 增加可选机器可读 `entry/export`，IF 用完整签名与错误模型，对账从文件存在升级到 MOD/IF/UI 内容级（能 AST 查符号，不能 AST 要求真实入口/运行时证据，不用 grep 代替行为证明）；M3：dev-report「变更文件」由 git diff 自动生成、证据表由 state 渲染、禁止手填不存在 EV，校验“实际改动 ⊆ 报告说明 + 排除清单”并检查每份证据 kind/exit/fingerprint，架构/复用/AGENTS 由 import/diff/配置生成事实摘要、作者补充权衡；M8：实现矩阵（设计条目 × 实际文件/符号 × diff 证据 × TC/运行证据，`no-code-change + 原因`、偏离走 CR/结构化偏差）自动生成并作为 dev-report 主体、代码评审导航、testing 复核来源。与 OPT-01/OPT-03 衔接。
- **M4 UI smoke 资源重算与逐 UI 元素协议**：采纳（HTML 重算+逐 UI 元素协议）→ TODO 第 85 项。证据含 `pageUrl/htmlHash/assets[]/viewport/interactions[]`，插件根据捕获 HTML 重算应请求资源，不只接受脚本自报数量；增加 `SMOKE_UI_OK id=UI-001 selector=... visible=true action=click state=...` 逐元素协议并与设计映射表比对；关键 UI 状态须有反例。
- **M5 验证命令 before/after 指纹**：采纳 → TODO 第 86 项。每条命令记录 before/after fingerprint、开始/结束 HEAD 与工作区状态；命令执行期间产品源码变化时该证据判为需复核/重新执行；快照更新与正常生成输出分类，不能一律忽略。与第 12/22 项、Evidence v2 联动。
- **M6 契约运行时结果绑定**：采纳（依赖 L3）→ TODO 第 87 项。每个契约项执行后输出 `contractId + producerEvidence + carrierEvidence + consumerEvidence + TC + codeFingerprint`（`CONTRACT_OK`），适配器映射到 TC 后门禁逐 contractId 检查三端，不只检查 Markdown 行；L3 类型化父子关系（第 80 项）为前置。与 OPT-07/第 58 项衔接。
- **M9 开发阶段硬门槛顺序**：采纳硬门槛顺序，写入设计文档路线图（不单列 TODO）：实现输入冻结 → 实际 diff 对账 → 真实命令验证（before/after 指纹）→ 自动生成交付事实 → 评审与测试复核。
- **M10 推荐补测与实施顺序**：采纳顺序/测试清单，写入设计文档路线图（不单列 TODO）：M1/M5 → M2/M4/M6 → M3 → M7/M8；6 组场景写入设计测试清单与对应条目验收。

### O.6 实施级设计与归类

- **J/K 设计**：`docs/2026-12-18-role-flow-clarification-design.md`，覆盖 J/K 条目及 TODO 第 65～77 项等（含角色流程、真人确认链、问题模型、CR 历史、材料 digest、锁内复查、损坏 state、热修语义、范围冻结与失效语义、ClarificationPacket 单一事实源、澄清语义硬化）。**J8 → TODO 第 33 项**（分支/工作区检查并入，不另设条目）。
- **L/M 设计**：`docs/2026-12-18-design-implementation-consistency-design.md`，覆盖 L/M 条目及 TODO 第 78～87 项（含 P2 字段级实施契约与错误模型、路径完整性、开放问题门禁、DesignGraph/状态图/DFX/WB 术语、代码引用存在性、双评审与风险深度、Evidence 设计版本与实现输入冻结、内容级对账与实现矩阵、UI smoke 重算与逐 UI 元素、before/after 指纹、契约运行时绑定）。
- **保持/顺序项**：**J12** 保持（设计文档说明不改）；**J13/K12/L12/M9/M10** 为实施顺序/测试清单，写入设计文档路线图与本回复，不单独设 TODO 项（其中 K12/L12/M10 的负例并入对应条目验收测试）；H9/I10 已分别写入设计文档路线图并在 §N 记录。
- **归类**：J/K 逐项映射到 TODO 第 65～77 项，L/M 逐项映射到第 78～87 项，总览表即固定映射；J8 并入第 33 项；J11 按角色分流；J12 保持；其余合并（K2/K11→74，K5/K8/J2/J3→66，K9/J10→71，L3/L5/L7/L8/L10→80，L1/L4/L9→78，M1/M7→83，M2/M3/M8→84）不重复造条目。
- **复用关系**：第 65 项与 A5.1/评审材料/第 35/41 项；第 66 项与 J2/J3/K5/K8/K11/P1/H 项；第 67 项与第 60 项/staleReview；第 70 项与第 31/23 项/OPT-05；第 71 项与 J10/K9/第 66 项；第 74 项与 OPT-01/第 50/73/83 项；第 78/80 项与 OPT-01/OPT-03/M2/M3（第 84 项）；第 83 项与 M1/M7/Evidence v2/第 59 项/OPT-08；第 84 项与 OPT-01/M2/M3/M8；第 85 项与第 3/38 项/smoke/第 44～49 项；第 86 项与第 12/22 项/Evidence v2；第 87 项与 OPT-07/第 58 项/第 80 项。设计文档与 TODO 条目互为索引，不另建第二套事实源。

---

## P. A–G 首轮条目回复与处置（2026-12-18）

> 导语：本节补齐原文档中 A、B、C、D、E、F、G 节尚未逐项回复的部分（首轮 A/E/F 及引申条目此前已落 TODO 第 31～43 项与 `docs/2026-12-18-plugin-optimization-design.md` 修订，但未写入本文档回复）。H/I 见 §N，J/K/L/M 见 §O。A/E/F 为「采纳/设计已修订」，C 为「保持」，D/G 为「处理顺序」；所有条目沿用既有 TODO 编号与设计文档章节，不新增第二套事实源。

### P.1 总览

- **A 节（已确认问题 A1～A5）**、**E 节（第 1～13 项负向影响 E1～E10）**、**F 节（第 14～30 项优化风险 F1～F11）** 及由此引申的 N1～N8：已全部处置并落地为 TODO 第 31～43 项，以及 `docs/2026-12-18-plugin-optimization-design.md`（OPT-01～12）按 F1～F10、B2、N8 的修订；另有 2026-12-18 后续效率/补强设计文档对相关条目补充引用。
- **B 节（性能/健壮性 B1～B5）**：采纳后并入既有条目（B1→第 27 项/OPT-09，B2/B3→第 23 项/OPT-05，B4→第 30 项/OPT-12，B5→第 43 项），不另设编号。
- **C 节**：认可为值得保持的设计，设计文档明确不推翻（与 J12 同理）。
- **D 节 / G 节**：认可处理顺序，已与 §N/§O 的实施路线图合并，条目不单独编号。
- **本次补充**：A～G 原文档逐项回复（P.2～P.8）与引申条目回顾（P.9）；已有 §N（H/I）、§O（J/K/L/M）保持不变。

### P.2 A 节回复（A1～A5）

- **A1 自动续跑锁 key 不同导致丢更新**：**采纳（P0）** → TODO 第 31 项。理由：A1 确为状态丢更新窗口（`continueRequirement` 用 `:autodrive` 锁并全量 `loadState → saveState`，与 `withState` 的 tool 写入并发时后写覆盖先写）。修法：自动续跑与工具写状态共用 `${controlDir}:${id}` 锁，或迁入 `withState`，取消 `continueRequirement` 的 load/save 全量写回。补充：同时纳入 **N6**（`blockedOn` 派生、自动续跑前置检查、`review.advance` 无条件清零）与 **OPT-05 跨进程锁**设计（`docs/2026-12-18-plugin-optimization-design.md` OPT-05，F2/B2 前置：公平队列+禁止透明重入、长命令两阶段）；设计明确要求 `continueRequirement` 迁到同一状态写入口，不以“只接 `recordDelivery`/`createRequirement`”敷衍。
- **A2 `blockedOn` 单字段互相覆盖**：**采纳（P0）** → TODO 第 31 项。改为派生集合/函数（open 阻塞问题、open 裁决、范围未冻结等），移除全部直接赋值（含 `src/service/ga.ts` 开启/解决裁决的写点、`src/service/clarify.ts` 添加/回答问题的写点），**`src/service/review.ts` 推进后无条件清零一并移除**；`autodrive` 前置检查与 `req_status`/状态展示改读派生值；`"human_scope"` 死路径一并清理或纳入派生。理由：`blockedOn` 是门禁判断“等待真人”的唯一信号，多来源互盖会丢阻塞，“resolve 一个裁决即清零”与“添加问题覆盖裁决”是确定性复现；派生化后无需“谁后写谁赢”。验收：未决裁决与未答问题并存两者都阻塞、resolve 一个不清其他、review 推进不误清。
- **A3 `allowCommit` 提交文档副本与审计矛盾**：**采纳，明确拒绝“审计豁免 `docs/REQ-*`”选项** → TODO 第 39 项。删除 `commitRequirementDocs` 的 `allowCommit` opt-in（接口/实现/测试/`README.md`/`docs/SPEC.md` 同步），`docs/REQ-*` 永不进入 git，仅保留本地导出与告警。理由：`docs/REQ-*/**` 是过程产物，与交付物审计的“禁止入库”契约本应一致；给审计开豁免会反过来侵蚀第 13 项保护。补充 **N7**：插件初始化的 `.git/info/exclude` 已含 `docs/REQ-*/`，opt-in 在 `check-ignore` 下直接失败、而已有仓库提交后又被审计阻断——双重失效，进一步证明应直接删除开关而非保留两种语义。
- **A4 GA 测试结论 `/PASS|通过/` 误判**：**采纳** → TODO 第 40 项。改为从结构化测试结果/测试报告校验器推导（全部计划 TC 有效通过、无失败/未执行未接受项、无未关闭缺陷才写“通过”），不使用全文正则；补失败报告/否定文本/全通过三组测试。同时指出同类“否定词/子串误判”问题存在于 **NFR 结论与最终结论**（`PASS|通过` 子串），已归入 TODO 第 51 项（NFR 结论严格枚举）与第 58 项（I1 报告最终结论严格枚举、`finalVerdict` 由结构化结果推导）；第 40 项复用第 58 项的结论推导，不重做第二套判定（见 TODO 第 47/51/58 项交叉引用）。
- **A5 小问题清单**：**全部采纳**（低优先，逐项归类）：
  - **A5.1** 检查项证据校验 `/[#：:\/.]|md/i` 的 `|md` 分支过宽 → **第 41 项**（P2 清理）；去掉 `|md` 或改为 `\b\w+\.md\b`；与第 65 项（J1）合并后的“可核查证据”规则共用同一实现，不另建判定。
  - **A5.2** `req_verify(scope="targeted", names=[...])` 静默忽略 `names` → **第 34 项**（与 E3/E4/N1 同项，`scope` 与 `names` 不兼容时拒绝/报错，不静默忽略）。
  - **A5.3** `src/review-scope.ts` 第二个 `if (state.stage !== "code_review") return` 冗余死代码 → **第 41 项**；删除并补注释说明 `test_code_review` 不做范围蔓延检查是有意的。
  - **A5.4** `src/improvements.ts` 第二遍 `forEach` 重复校验且永不触发 → **第 41 项**；删除重复校验。
  - **A5.5** `escalationAcceptsText` 双向子串且与 `acceptsScopePath` 不一致 → **第 35 项**；统一到单一匹配器（ID/路径精确、标签规范化全等、通配仅显式 `*`/`全部`），`escalationAcceptsText` 改为兼容包装；与 TODO 第 35 项 2026-12-18 补强的「结构化升级引用 + 精确接受键 + 可接受键清单」共用同一实现（`src/escalation-match.ts`），不保留子串回退。
  - **A5.6** 非整数 `part` 未校验、`pageChars` 未暴露 → **第 42 项**（与 N4 同项）；`part` 必须非负整数并校验范围、不再污染 `partsRead`；schema 暴露 `pageChars` 或固定/校验其不变，投递记录保存分页宽度/offset token，参数变化拒绝重新投递；与第 44～49 项 `req_test_basis` 分页同口径但不互为前置。
  - **A5.7** `statusPath` 未处理 `core.quotePath` 八进制转义 → **第 41 项**；改用 `git -z` 输出或做反转义，至少覆盖非 ASCII 文件名。
  - **A5.8** `src/service/mode.ts` 注释过期 → **第 41 项**；注释更新为 clarifying/clarification_review/simple_design/simple_review。

### P.3 B 节回复（B1～B5）

- **B1 门禁重复计算**：**采纳** → 并入 TODO 第 27 项 / OPT-09。`canAdvance` 内 `codeFingerprint`/`buildDesignRegistry`/交付件读取重复计算问题：先做单次 `canAdvance` memo（`src/gate-context.ts`，无跨版本脏读风险、可独立落地）；持久缓存按 **F10** 修正后启用（规则摘要自动生成 `rulesDigest`、`FACT_FIELDS_BY_KIND` 字段覆盖测试、`validationCache` 默认关闭，未覆盖新事实前不默认开启）。`reviewScopeHash`/`req_status`/`req_brief`/`req_review_input` 的重算纳入同一 memo 与缓存口径。
- **B2 长命令持锁**：**采纳** → 并入 TODO 第 23 项 / OPT-05，作为跨进程锁前置 **PR-07pre**（见设计文档 OPT-05 修订 F2/B2）。两阶段（实际三步）：锁内预检 → 锁外执行命令 → 重新取锁复核写前约束与指纹并写证据；指纹不一致返回 `ERR-EVID-005` 并丢弃证据。理由：接入跨进程锁后，20 分钟命令持锁会把同需求写操作排队变成大量 `ERR-STORE-001` 超时；必须先改持锁边界再合并跨进程锁。
- **B3 进程内锁**：**采纳** → 并入 TODO 第 23 项 / OPT-05。`store.ts` 的 `Map` 锁替换为跨进程文件锁 + 同进程公平队列（F2：禁止透明重入，`AsyncLocalStorage` 识别嵌套并抛 `ERR-STORE-005`），并处理迁移/备份/归档；与 A1 自动续跑写状态统一到同一状态写入口、与 J7 交付件提交锁内复查协调（`withState` 统一 mutation，不新增 `withLock`+`saveState` 旁路）。
- **B4 脱敏规则单一**：**采纳** → 并入 TODO 第 30 项 / OPT-12（设计已按 **N8/B4** 扩展）。统一 `src/redact.ts` 覆盖 PEM/Bearer/JWT/键值/URL userinfo/GitHub/AWS/Slack token/自定义规则，**所有展示面**（docs 导出、评审材料与查询结果/审计、证据日志预览与错误消息、`summary`/parsed 结果、状态/简报、GA 文档）统一脱敏并限长，事实源（原始日志/state）保持原文；`docsync` 旧 `sk-****` 兼容保持。`check-ignore` 无矛盾。
- **B5 `pendingPresets` 泄漏 / `sourceCount` 未去重**：**采纳** → TODO 第 43 项。`pendingPresets` 增加容量上限/超时清理/`agent/disposed` 清理；`sourceCount` 按来源需求 ID 去重，同一需求多次 merge 不虚高；补对应测试。

### P.4 C 节：值得肯定的设计（保持）

以下均**认可并保持**，`docs/2026-12-18-plugin-optimization-design.md` 明确不推翻（与 J12 同理），后续只在其上补结构校验/精确匹配，不改方向：

- **评审隔离闭环**：评审人 preset 无文件/搜索/shell 能力（`cordis.patch.yml` 按能力收口）；`req_review_input` 分页投递 + `partsRead`/`digest` 校验；材料过期拒收（`review-input.ts`）。保持（分页细节的整数/页宽校验已在第 42 项补强，材料版本/digest 复查在第 69 项补强，均属补结构不推翻隔离模型）。
- **范围化评审指纹**：评审失效哈希仅覆盖检视范围内文件，第三方/锁文件/证据变化不误伤已有评审（`review-scope.ts`）。保持；E2 的构建脚本/配置/锁文件纳入检视范围属范围补齐（第 33 项），不是退回全量指纹。
- **确定性门禁与单测**：状态机门禁确定性、可单测，37 个测试文件对纯函数直接断言错误文案。保持，新增门禁继续走同一纯函数+错误码/文案契约（OPT-02 只迁移成码，不改变确定性）。
- **防御细节**：prompt section 异常降级、`agent/created` 串行事件全程不 throw、`.runtime.log` 被 `.gitignore` 与 `package.json` 的 `files` 白名单双重排除。保持。

### P.5 D 节：处理顺序

认可原顺序，并结合后续 J/K/L/M/H/I 的实施路线图综合（不单独设 TODO 项）：

1. **A1 + A2 优先**（会真实丢状态/丢阻塞）→ 已由 **TODO 第 31 项**（A1+A2+N6）覆盖；A1 同时纳入 OPT-05 的统一状态写入入口，并作为 J 侧“J4/J9 与 A1/A2”并行项。
2. **A3 决断** → 已决断为**删除 opt-in**（TODO 第 39 项，A3+N7）；不采用审计豁免。
3. **A4 + A5 顺手清理** → A4 → 第 40 项（与第 47/51/58 项结论推导统一）；A5.1/3/4/7/8 → 第 41 项；A5.2 → 第 34 项；A5.5 → 第 35 项；A5.6 → 第 42 项。
4. **B 按 OPT-01～12 既定路线执行，不另起设计** → B1 并入第 27/OPT-09（按 F10 先 memo 后持久缓存）；B2/B3 并入第 23/OPT-05（B2 为跨进程锁前置 PR-07pre）；B4 并入第 30/OPT-12（按 N8 扩展展示面）；B5 并入第 43 项。
5. 与 §N/§O 路线图合并：A1/A2/第 31 项与 J 侧「J1/J2/J5/J8 → J4/J9 与 A1/A2 → J6/J7 与 I4 → J3/J10/J11」对齐；第 32～38 项与第 59/60/80/83/86 项等证据矩阵、staleReview、DesignGraph、before/after 指纹并行；第 34/35/36/38 项与第 90/91/92/93 项（命令文法、变体、证据刷新交接）按设计文档 §6 顺序衔接。

### P.6 E 节回复（E1～E10）

- **E1 自动探测 `targeted` 后基线执行失败**：**采纳（高）** → TODO 第 32 项。定义基线安全槽位白名单（至少 `build`/`unit`/`functional`），带语境的 `targeted`/`smoke`/`nfr` 不进入默认基线、需显式选择；`autoDetectCommands` 对同一脚本 `unit`/`functional` 去重或标注用途；基线命令移出长锁（与 TODO 23/OPT-05、B2 协同）。同时纳入 **N5**（基线不遍历全部配置命令，`skipped` 目标/SMOKE/NFR 等语境槽位；`autoDetect` 去重）。
- **E2 构建脚本/配置/锁文件退出评审**：**采纳（高）** → TODO 第 33 项。第一方 `build/` 脚本、构建配置、依赖清单/锁文件纳入 `code_review` 检视范围与评审失效指纹（作为独立类别，第三方仍排除；`test_code_review` 按需纳入测试构建配置），恢复 CR-18 的可审内容；同时并入 **J8**（分支/工作区检查）与 **N2**（未提交改动可穿透 code_review/testing/GA、材料 diff 与哈希口径不一致 → 统一检查分支、工作区干净、HEAD 与证据指纹一致；允许 dirty 跑测试但不允许 dirty 交付）。
- **E3 设计清单解析失败 fail-open**：**采纳（高）** → TODO 第 34 项。`designDeclaredFiles` 区分“确实无设计件/旧夹具”与“解析失败/注册表 `errors`”，后者返回错误并阻断评审（`buildDesignRegistry` 的 `errors` 显式检查，不能只看是否抛异常）；与 **K4**（重复 REQ ID、`registry.errors` 合并）联动，共用同一错误收集。
- **E4 `targetCovers` 双向子串**：**采纳（高）** → TODO 第 34 项。TC ID 精确匹配、文件路径规范化后仅“完全相等或目录边界包含”，测试名用结构化结果映射，禁止双向裸子串；补 `TC-001` vs `TC-0010`、相似目录名负例；与第 47 项 `tcIdMatches` 精确 token 匹配器共用同一实现（不并存两套）。
- **E5 全仓 `git ls-files` 审计**：**采纳原则** → TODO 第 36 项。门禁默认只审计本需求 `base..HEAD` 新增/修改/改名路径 + 暂存/新增内容；全仓历史卫生改为显式 `req_doctor --full` 或一次性迁移任务并输出明细。同时 **第 29 项**补充忽略规则初始化模板与规则收紧一次性迁移（`req_scaffold({mode:"migrate-ignore"})`、`req_doctor({full:true})`、统一可复制清理块）；**第 13 项**审计错误给出可复制 `git rm --cached` 指引与“历史不自动改写”说明。既有 `test/git-delivery-hygiene.test.mjs` 的旧全仓预期按新边界更新。
- **E6 根 `build/` 生成物放行**：**采纳** → TODO 第 36 项。根 `build/` 只按脚本扩展名/明确白名单放行（或迁移到 `scripts/build/`），不再整目录归 `script`；补 `build/bundle.js`、`build/assets.json` 等负例；与第 10 项“根 build 脚本入库”的契约对齐。
- **E7 `ownerStage` 未参与门禁**：**采纳** → TODO 第 37 项。允许推进到 `ownerStage`，离开承接阶段前必须处置完毕；`ownerStage` 为当前阶段或未指定时当前闭环；`canAdvance`/`status`/测试一致；不再以“负责人在当前阶段提前关闭”冒充结构化承接。
- **E8 待定约束自由文本放行**：**采纳（高）** → TODO 第 35 项。只认 `resolved` 且 `acceptedItems` 精确接受该约束的升级，并校验来源列 `ESC` ID 与实际升级一致；删除 `decision` 自由文本匹配（“拒绝待定约束A”不得放行）；与第 35 项「结构化升级引用/精确接受键」一并实现（`src/escalation-match.ts`），补拒绝/不接受该约束不得放行、引用错误 ESC 不得放行负例。
- **E9 其他过宽触发**：**采纳** → TODO 第 38 项。UI 判定仅看显式声明、功能/UI 章节与声明过的元素 ID（范围外示例不触发）；允许显式 `SMOKE_ASSETS_OK count=0`（纯内联单文件页面）且保留浏览器证据；风险只解析结构化风险表，不扫描任意正文（“无需人工确认”等否定语境不误触发）；连接/会话生命周期由设计条目或显式声明确定（“不涉及用户会话”不强制终态守卫 TC）；补否定语境/纯内联页面/范围外负例。与第 90 项（章节/命令合理变体）和第 92 项（证据刷新交接）按设计文档 §6 顺序衔接。
- **E10 总体判断**：**同意**。第 1/4/7/8 项无新负向，设计注册表/契约矩阵/结构化取消动作/多表基线解析方向保留；第 2/3/5/6 项按 E9 收敛过宽触发；第 12 项“每缺陷一次全局”成本由 TODO 第 14～18 项处理（F7 统一批次语义）；第 9 项 NFR 成本由第 50～56 项等按 applicable/affectedNfrIds 处理。最优先修 E1、E2、E3/E4 的结论已落入第 32/33/34 项 P0。

### P.7 F 节回复（F1～F11）

- **F1 OPT-05 events 归档索引公式**：**采纳，设计已修订** → OPT-05（`docs/2026-12-18-plugin-optimization-design.md` §4.5）。修正为局部偏移 `archivedLocal = oldTotal - oldTailStartIndex`（例：1000→1003 应 `tail.slice(200)`），读取、再次归档与 manifest 更新共用同一 `splitTailEvents` 辅助函数；新 gz/manifest 原子落盘后才截断 `events.jsonl`；覆盖 1000→1003、连续归档、追加不足/超过保留数、中断恢复、`ERR-STORE-004` fail-closed 测试。
- **F2 OPT-05 Map 深度重入锁**：**采纳，设计已修订** → OPT-05。同进程先经公平 FIFO Promise 队列，绝不因“Map 中已有 token”直接进入临界区；重入用 `AsyncLocalStorage` 识别同一异步调用链并**禁止透明重入**（立即抛 `ERR-STORE-005`），或禁止透明重入要求调用方重组；测试覆盖两个独立 async 在 `await` 点交错、嵌套重入、派生回调再取锁；**B2 长命令两阶段列为前置 PR-07pre**；**A1** `continueRequirement` 迁到同一状态写入口；锁等待配置 `stateLockTimeoutMs` 与失败文案写入设计。
- **F3 OPT-10 首次设置绕过降档授权**：**采纳，设计已修订** → OPT-10/政策（TODO 第 18 项/OPT-10）。删除“首次设置”旁路：任何放宽于当前有效档位的设置（包括首次 `strict→balanced`/`strict→light`、首次放宽 `gateProfile`）必须来自受信任的人工配置或已 `resolved` 且 `acceptedItems` 精确含 `policy:<新档位>` 的升级；`defectPolicy`/`gateProfile` 各自相对当前有效值判断；默认有效档位 `strict`，仅 TODO 第 18 项落地 PR 显式切 `balanced`；补首次降档无授权被拒测试。
- **F4 OPT-01 只比 ID**：**采纳，设计已修订** → OPT-01（§4.1）。结构化路径所有机器校验字段做完整语义模型深比较（`ERR-ART-006`，含验收标准/断言/生产-传输-消费端/风险接受项/证据 ID），或由 payload 单向生成 Markdown 并禁止手改生成区（生成 marker + `artifactSemanticHash`，`ERR-ART-009`）；`data+content` 同传按完整语义模型比较（`ERR-ART-007`）；legacy 无结构块路径保留兼容但加入迁移期与 `artifactLegacyWarning` 告警（`ERR-ART-010`）；ID 文本出现在历史示例/正文不误报。
- **F5 不能凭累计 diff 自动判 local/global**：**采纳** → TODO 第 16 项已按修正改写：自动推导必须使用本缺陷修复前后独立 diff（提交/指纹），不得用 `base..HEAD` 累计 diff；自动结果仅为建议，`local` 必须由开发/测试确认；blocker、契约、共享状态、构建配置不得自动降档；无法证明影响面归 `global`；`affectedTests` 结合测试计划映射、导入/调用依赖与最终 targeted 结果交叉确认；OPT-08 同步（`suggestedScope` 仅建议）。
- **F6 收窄 NFR/smoke 可能漏验证**：**采纳** → TODO 第 15 项已修订：`touchesExecutionPath` 不能只信开发自报，无法判定或影响面分析不确定时默认需要 NFR 并由独立角色（测试/评审）确认，不得只信布尔值；取消“每缺陷单独 smoke”，但界面类需求在 testing/GA 出口仍要求当前指纹 smoke，后端变更命中页面消费契约（接口/服务端模板/数据帧）也触发；与第 50/51/56 项（NFR 证据/affectedNfrIds）一致；无法可靠判局部归 global、blocker 严格全套保留。
- **F7 批次语义冲突**：**采纳** → TODO 第 14 项与 OPT-08 统一：存在未完成全局验证的开放式 defect 批次时新 fix 加入同一批次；批次全局完成后新 fix 才开新批次；全局证据绑定覆盖的缺陷集合与最终代码指纹；缺陷状态区分「局部已验证（`local-verified`）」与「批次全局完成（`globally-verified`）」；后续代码指纹变化使旧 targeted/global 证据失效但不改批次 ID；OPT-08 `joinableDefectBatch` 为判定唯一入口（设计 §4.8.1 优先于第 14 项原“新修复开新批次”字面）。
- **F8 报告自动渲染版本/哈希**：**采纳** → TODO 第 17 项已修订：缺陷章节由 `state.defects`+`state.evidence`+批次单向生成（`renderDefectRegressionSection`）并带内容摘要/版本（`renderHash`），禁止手改；testing 门禁与评审使用完全相同渲染结果；新增缺陷/证据即语义变化，必须更新内容摘要并使旧缓存失效（不能因磁盘报告未改认为语义未变）；报告版本只在语义变化时递增。
- **F9 错误码与 `UI-001` 冲突**：**采纳，设计已修订** → OPT-02。错误码统一 `ERR-<域>-NNN` 命名空间（`ERR-CLAR-001` 等），禁止占用交付件实体 ID 命名空间（`UI-001`/`CL-01`/`CR-01`/`TC-001` 仅作实体 ID），测试断言无裸实体形态的 code；旧 code 弃用需 `deprecated` 标注。
- **F10 各优化保护条件**：**采纳，设计已修订** → OPT-04/07/08/09/06：
  - **OPT-04** CI 末尾同时断言 `git status --porcelain --untracked-files=all` 为空（`scripts/check-clean-worktree.mjs`），不只 `git diff --exit-code`。
  - **OPT-07** 重跑按 `rerunCategory` 分类（仅 `test-instability` 记 `flaky=true`，环境/配置/服务未启动不算产品不稳定）；轻量 XML/JSON/TAP 解析遇到畸形/歧义标 `reliable=false`，门禁计数 fail-closed（`ERR-EVID-004`）。
  - **OPT-08** 措辞 CR 仅在代码指纹与源码 diff 均不变时免代码验证；夹带源码变化自动升级 full-rework/scope（比较 CR 开启时与当前的指纹/diff），不能只看自报 `impact="wording"`。
  - **OPT-09** 规则摘要自动生成（`rulesDigest`），新增 `FACT_FIELDS_BY_KIND` 字段覆盖测试（Proxy 记录读取路径 ⊆ cache key 字段），`validationCache` 默认关闭，未覆盖新事实前不默认开启；单次 `canAdvance` memo 先独立落地。
  - **OPT-06** 查询审计中的原始 `search`/`path` 文本经 `redactSecrets` 脱敏并限长（256/128，记录 `pathLength`/`searchLength`），事件 detail 与 `state.reviewQueries` 同一函数，不落盘原始全文。
- **F11 可按原方向推进**：**同意** → OPT-03（单一来源生成+逐字快照与漂移检查）、OPT-11（preview 默认/apply 不覆盖/清理不自动执行+realpath 防 symlink 逃逸）、OPT-12（路径收口/展示面脱敏/targets 白名单/UNTRUSTED 包裹）原方向保留；OPT-04/07/09 按 F10 补约束后推进；设计文档保留上述修正。

### P.8 G 节：本轮建议处理顺序

认可原顺序，且已与 §N/§O 路线图合并：

1. **先修已落地回归**：E1（→第 32 项）→ E2（→第 33 项）→ E3/E4（→第 34 项）→ E5～E8（→第 36/36/37/35 项）。
2. **暂停按现草案实施 OPT-05/OPT-10**：先修正 F1/F2/F3（已完成设计修订，OPT-05 另加 B2 前置 PR-07pre；OPT-10 删除首次旁路）。
3. **轻量化前先统一语义**：F4～F8 涉及双事实源、影响面和批次边界，先补契约与负例再写实现（对应第 16/17 项与 OPT-01/08/09）。
4. **保留其余优化路线**：OPT-03/06/11/12 继续；OPT-04/07/09 按 F10 补约束后推进；OPT-01/02/05/07/08/09/10/12 的任务卡与验收清单已同步修订内容。

### P.9 引申发现与新增条目回顾

首轮 A～G 引申出的新问题及归属（当时已落 TODO 第 31～43 项与设计修订）：

| 引申项 | 内容 | 归属 |
|---|---|---|
| N1 | `scope="global"` 任意命令伪装全局证据 | TODO 第 34 项（与 I2 合并） |
| N2 | 未提交改动可穿透 code_review/testing/GA、评审 diff 与哈希口径不一致 | TODO 第 33 项（与 J8 合并） |
| N3 | 待定约束来源 ESC 未绑定实际接受升级 | TODO 第 35 项 |
| N4 | 评审材料分页 `part`/`pageChars` 校验与状态 | TODO 第 42 项 |
| N5 | 基线执行全部配置命令含 smoke/nfr/targeted、autoDetect 重复 | TODO 第 32 项 |
| N6 | `blockedOn` 派生需覆盖 autodrive 与 `review.advance` 无条件清零 | TODO 第 31 项 |
| N7 | `allowCommit` opt-in 双重失效 | TODO 第 39 项 |
| N8 | 脱敏覆盖证据日志/评审材料/GA 展示 | TODO 第 30 项 / OPT-12（B4） |

跨条目新增风险（建议，未另设编号，供后续设计/实施前统一）：

- **统一模型归属**：OPT-01 的 `ArtifactSchema`、Evidence v2、DesignGraph（L10）、ClarificationPacket（K11）、协议注册表（第 88～91 项）、ChangeClass（第 91 项）各有设计；建议实现前建立一张 canonical schema owner map 与依赖图（单一所有权、谁派生谁），并配跨文档一致性测试，避免多套事实源（F4/L10/M1/第 91 项的共同前提）。
- **state 缺 `workflowVersion`**：K6/J3/K10 等“新需求严格、旧需求 legacy 兼容”的规则需要创建时规则版本字段；旧 state 需映射到 legacy 默认值；建议在 TODO 第 77/66 项等实施前统一字段与迁移（跨 A–G 相关回归）。
- **（可选）** 需求 ID 分配并发原子性、历史归档存储增长等已由 J4/J9/K11 设计列为风险，实施时沿用其结论，不重复立项。

---

## Q. 修正后接受条目索引（2026-12-18）

> 说明：未列出的条目为原样采纳/保持/实施顺序项；本表与各条目内 `【修正后接受】` 标注一致。下表仅收录第三轮评审（A～M）中「原则上接纳、但必须按所列修正点调整后方可实施」的条目，原条目正文与 §N/§O/§P 回复均保留不动。

| 编号 | 修正点一句话 | 对应 TODO/设计 |
|---|---|---|
| A3 | 删除 `allowCommit` opt-in，`docs/REQ-*` 永不入 git；不采用审计豁免。 | TODO 第 39 项；OPT 设计（`docs/2026-12-18-plugin-optimization-design.md`） |
| A4 | 从结构化测试结果/校验器推导测试结论，不用失败词/锚定匹配补丁；同类 NFR/最终结论否定词问题一并处理。 | TODO 第 40 项（与第 47/51/58 项统一）；NFR/测试证据设计 |
| B1 | 持久缓存须在 F10 修正（规则摘要自动生成、事实字段覆盖测试、默认关闭）后启用；先落地单次 `canAdvance` memo。 | TODO 第 27 项 / OPT-09 |
| B2 | 按两阶段锁实施（锁内预检→锁外执行→重新取锁校验指纹写证据），列为 OPT-05 跨进程锁前置 PR-07pre，与 A1/J7 统一写入口。 | TODO 第 23 项 / OPT-05（PR-07pre） |
| B4 | 统一脱敏扩展到 docs 导出、evidence 日志预览、评审材料、GA 展示、`Evidence.summary` 等所有展示面，不只改 docsync。 | TODO 第 30 项 / OPT-12 |
| E5 | 门禁默认只审计本需求 base..HEAD + 暂存/新增；全仓历史卫生改由 `req_doctor --full`/一次性迁移任务输出明细，不能静默放行。 | TODO 第 36 项（并涉及第 29/13 项） |
| E6 | 不接受根 `build/` 整体豁免，按脚本扩展名/明确白名单放行（或迁移到 `scripts/build/`），补 `build/bundle.js`、`assets.json` 等生成物负例。 | TODO 第 36 项 |
| H1 | 统一 `nfrEvidenceBlockers` 供 testing/GA/缺陷验证复用；修否定词误判与 gates 证据缺口；EV 须匹配 nfrId/当前指纹并按键值独立复算。 | TODO 第 51 项；NFR/测试证据设计 §H1 |
| H3 | 允许零适用但 16 类逐类给影响面/依据/反证触发条件，经独立评审逐类挑战全部 upheld 并结构化确认、绑定交付件哈希/版本可失效；保留已确认口径，实施前增加独立成本评估前置（pilot/量化指标/选项对比/go-no-go，结论由真人/评审确认），不改变核心原则。 | TODO 第 50 项；NFR 适用性挑战设计 |
| H4 | 按 NFR 优先级裁剪测量方案，性能/容量/资源/可靠性/安全按风险域字段；不新增固定命令槽位，证据复用 nfr 并记录 domain/scenario。 | TODO 第 53 项；NFR/测试证据设计 §H4 |
| H5 | verdict 由插件按实测值与阈值独立复算；原始样本留证据目录、state 只存摘要/哈希并脱敏限体积；manual/review 证据须有评审或真人接受。 | TODO 第 54 项；NFR/测试证据设计 §H5 |
| H6 | 作为设计/测试指导矩阵，不新增全员硬门禁或固定命令槽位；可维护性/可测试性不硬造耗时证据；人工走查须显式接受残余风险。 | TODO 第 55 项；NFR/测试证据设计 §H6 |
| I4 | 按影响面分级实施（契约/共享状态/blocker-major/断言删除须 scoped-diff 或重审；文档/低风险走批次），test-report 独立评审仅高风险等按需。 | TODO 第 60 项；NFR/测试证据设计 §I4 |
| I5 | 不接受直接左移 test_design；按替代方案：不新增角色/预设，改为现有 `req-tester` 的隔离 assignment（design-isolation assignment 仅接触设计侧材料并输出 test-plan，随后同一 tester 测试实现 assignment）+ 设计驱动 TDP + 计划冻结与实现分离 + TC 身份贯穿 + 评审模板补强，可选左移默认关闭；隔离须由 Host assignment-scoped 工具收口或隔离沙箱强制，不可验证时 fail-closed。 | TODO 第 44～49 项；测试设计隔离设计 |
| I8 | 评审清单增加 oracle 强度/弱断言检查，高风险可选小范围 mutation testing；不设统一覆盖率/变异硬阈值；探索式证据不得作为默认放行出口。 | TODO 第 63 项；NFR/测试证据设计 §I8 |
| J1 | 适用性判定先改为结构化事实来源（`ApplicabilityFacts` 来自 OPT-01/设计注册表/状态结构化字段/协议声明，插件确定性派生 `required/naAllowed/naFactKey`，禁止从 Markdown 关键词或评审人自述推导）；NA 仅事实证明不适用时允许且需理由+事实依据，核心项 required 不可 NA，批准要求 required 全部 pass；证据引用材料来源/行/ID；不信任提交自报；事实来源未落地前不单独上线 J1。 | TODO 第 65 项；角色/流程/澄清设计（JK 设计） |
| J2 | 以 Host 能力为准记录不可伪造 `confirmationId`；无能力时如实标注“主控代录、非独立真人证明”，高风险豁免不得宣称强身份验证；热修同口径。 | TODO 第 66 项；JK 设计 |
| J3 | 新需求技术栈未确认必须 error，旧需求按创建版本/workflowVersion 兼容；确认记录绑定已回答问题 ID；明确简易模式补问路径。 | TODO 第 66 项；JK 设计 |
| J4 | 除 append-only/superseded/持久单调 ID 外须保留被替代交付件内容快照或可追溯归档；CR 保存替代链，版本/ID 不重用。 | TODO 第 67 项；JK 设计 |
| J6 | 提交时在锁内基于规范化材料快照重建 digest 比对；分页记录绑定材料版本；评估大 diff 重建成本并缓存；普通评审保留 reviewHash/artifactHash，GA 分析强制 digest。 | TODO 第 69 项；JK 设计 |
| J9 | 损坏 state 显式报错/隔离、ID 基于目录名/持久序列之外，还须补并发 `req_create` 的 ID 分配原子性（目录/持久序列锁）。 | TODO 第 70 项；JK 设计 |
| J10 | 先确认产品语义：笔误则 testing→ga_analysis；若保留“事后补设计/审计”须显式命名、解释设计与实现顺序保证并补完整热修状态机测试。 | TODO 第 71 项；JK 设计 |
| J11 | writeAgentsGuide 保留人工修改区须与 AGENTS.md 逐行一致门禁重定义边界；lead 未知 preset fail-closed；autoDrive 阶段/无进展预算+硬上限；tester 争议引入质量评审/提出人；其余按 §O 分流。 | TODO 第 72 项及并入第 33/65/68/69/77/81 项；JK 设计 |
| K5 | Question v2 须含选项/推荐/版本/追加回答历史/answeredBy/confirmationId，且 answeredBy/确认凭证按 J2 信任档位如实标注。 | TODO 第 66 项；JK 设计 |
| K6 | warning 收紧按创建版本/workflowVersion 区分新旧需求（新需求 error、旧需求迁移兼容）；不得永久保留软检查；补 workflowVersion 字段与旧 state 映射。 | TODO 第 77 项；JK 设计 |
| K10 | 模板减重可分阶段但不得弱化 K1～K8 语义硬约束；旧需求/测试按版本兼容；质量度量须定义采集与不可绕过规则。 | TODO 第 77 项；JK 设计 |
| K11 | ClarificationPacket 不可变+带摘要、保留旧版本归档与替代链，与 OPT-01/M1/M7/证据评审失效联动；字段变化产生新 packetVersion；增加语义变化分类 `PacketChangeClass`（`wording-format` vs `semantic` 及域细分，按结构化 packet 语义模型字段级 diff 计算），`wording-format` 仅更新版本/审计、不触发下游全量返工，`semantic` 按 `invalidationMatrix` 按域精细失效，歧义保守 `semantic`，AI 不得自降级。 | TODO 第 74 项；JK 设计 |
| L1 | 字段必填按需求类型条件化（允许显式写明不适用/无独立 WB+理由），但不得放行未实现的关键字段；空字段/占位一律 error；用例须有可观察预期与反证条件。 | TODO 第 78 项；设计-实现一致性设计（LM 设计） |
| L3 | 带类型父子边/必填父引用/类型错误/孤儿/循环在 P2 报错，同时为旧表格缺父子列提供迁移/版本化策略。 | TODO 第 80 项；LM 设计 |
| L5 | 允许显式声明“不可判定/非确定迁移 + 理由”并受评审复核，不靠正则猜守卫；终态迟到事件、可达性、冲突迁移按显式图规则校验。 | TODO 第 80 项；LM 设计 |
| L6 | 引用区分 existing（校验真实文件/符号）与 new（对应交付清单并在后续实现核对）；AST 不可用显式记录降级与替代证据，不以工具名当证明。 | TODO 第 81 项；LM 设计 |
| L9 | 错误模型/兼容迁移/配置要求按条件强制（仅涉旧数据/旧接口/配置暴露时）；每个公开 IF 正常/错误/可重试/调用方行为与负向映射仍必填。 | TODO 第 78 项；LM 设计 |
| L10 | DesignGraph 与 OPT-01 结构化交付件同源自动生成，分阶段迁移并派生追踪矩阵/注册表/测试覆盖/文件对账，保留旧 Markdown 派生适配与校验。 | TODO 第 80 项；LM 设计 |
| L11 | “无独立 WB + 理由”仅限纯转发/声明式模块并受评审复核，FP/TP/契约覆盖仍必填；保留双评审并按风险区分 P1/P2 关注点。 | TODO 第 82 项；LM 设计 |
| M1 | 旧证据复用/豁免须由测试/评审确认并登记依据与覆盖条目，禁止开发自批；旧设计证据注明原 designRevision/packetVersion。 | TODO 第 83 项；LM 设计 |
| M2 | 内容级对账分阶段：先机器可读声明与入口存在，再做符号/运行时证据；AST 不可用显式降级，不得用 grep 字符串代替行为证明。 | TODO 第 84 项；LM 设计 |
| M3 | 自动生成文件/证据表/事实摘要须保留设计注册表/实现矩阵 vs 实际 diff vs 测试结果的独立交叉比对及作者补充；防同源自证，核对每份 EV 的 kind/exit/fingerprint。 | TODO 第 84 项；LM 设计 |
| M4 | 捕获来源定义为真实渲染后的最终 DOM 与网络请求记录（适配 SPA/JS），插件重算引用资源并与 UI-NNN 映射比对；定义证据防伪造/来源信任边界；逐元素协议保留反例。 | TODO 第 85 项；LM 设计 |
| M5 | before/after 指纹检测与第 91 项 ChangeClass 共用 allowlist：合法生成物/快照更新与源码/构建配置变更分开；源码或构建配置变化使证据失效并重跑，生成物只记录不误伤。 | TODO 第 86 项；LM 设计 |
| M6 | 运行时契约结果须带不依赖测试自报的 provenance（命令/配置哈希、harness/适配器归属、原始帧/调用结果捕获）；不得仅凭 CONTRACT_OK 放行；与 OPT-07/第 87 项协同。 | TODO 第 87 项；LM 设计 |

---

## R. 最新评审修订确认（2026-12-18）

> 说明：用户 2026-12-18 最新评审结果已采纳，并同步修订 TODO.md 对应条目与相关设计文档。本节记录 I5/K11/H3/J1 的最终口径，优先于前文（含 §N/§O 回复）中与新口径不一致的表述。

- **I5（测试设计隔离）**：不新增角色/预设，改为复用现有 `req-tester` 的隔离 assignment——`test_design` 的 design-isolation assignment 只接触设计侧材料（`req_test_basis`）、输出 `test-plan`；随后同一 `req-tester` 以普通测试实现 assignment 读取冻结计划/代码写测试、执行测试。隔离须由可执行机制强制（Host assignment-scoped 工具 allowlist/能力收口，或无法访问真实仓库的隔离沙箱 workspace），仅提示词隔离不接受；无法提供可验证隔离时 fail-closed 阻断并提示升级，不得假装隔离。对应 TODO 第 44～49 项；设计文档 `docs/2026-12-18-test-design-isolation-design.md`（已同步修订）。
- **K11（ClarificationPacket 语义变化分类）**：`PacketChangeClass` 区分 `wording-format` 与 `semantic`（并细分 REQ/验收口径/范围/约束/NFR/技术栈/可行性/问题处置等域），由插件基于结构化 packet 语义模型字段级 diff 计算（不能只信作者自报 wording、不只比 hash）；`wording-format` 只产生新 packet 版本/摘要/审计与文档导出更新，不使设计/代码评审/测试计划/测试代码/验证证据失效、不触发全量返工；`semantic` 按 `invalidationMatrix` 按域精细失效；歧义保守 `semantic`，AI 不得自降级；与 CR `impact: scope|wording` 交叉校验、与 J4/OPT-08/M1/第 91 项 ChangeClass/第 60 项/第 83 项共用分类与失效矩阵；旧文档保守旧规则+告警。对应 TODO 第 74 项；设计文档 `docs/2026-12-18-role-flow-clarification-design.md`（已同步修订）。
- **H3（NFR 零适用）**：保留已确认口径（允许零适用 + 16 类逐类依据/反证条件 + 独立评审逐类挑战全部 upheld + 结构化确认 + 绑定哈希可失效；零适用只免适用指标与 nfr 证据），实施前增加独立成本评估前置（pilot/量化评估：评审工作量与 16 类挑战轮次耗时、作者填写与确认成本、评审人/agent token/turn 成本、误推翻/漏检率、门禁阻塞时长、维护成本；对比完整挑战/自动预检+抽样/按风险分档；定义样本、指标事件 `nfr.applicability.*`、阈值/go-no-go；产出成本评估报告，结论由真人/评审确认，不由 AI 自批；评估结果决定实现深度/交互形态，未经再次确认不得取消核心原则）。对应 TODO 第 50 项；设计文档 `docs/2026-12-18-nfr-applicability-challenge-design.md`（已同步修订）。
- **J1（评审清单适用性）**：适用性判定必须先改为结构化事实来源——由插件确定性计算 `ApplicabilityFacts`（来源为 OPT-01 结构化交付件 payload/设计注册表/状态结构化字段/协议声明；禁止从 Markdown 关键词或评审人自由文本推导），`ChecklistItem required/naAllowed/naFactKey` 由事实派生；NA 仅事实证明不适用时允许且需理由+事实依据；`required` 全部 pass；证据引用材料具体来源/行/ID；不信任提交自报；legacy 无结构化事实显式警告/阻断策略，新需求不得静默 legacy；实施顺序：结构化事实来源 → ApplicabilityFacts → J1 门禁，事实来源未落地前不单独上线 J1；与 OPT-01/L10/K11/M1/第 50 项等联动。对应 TODO 第 65 项；设计文档 `docs/2026-12-18-role-flow-clarification-design.md`（已同步修订）。

处置：以上四条均已采纳，TODO.md 对应条目、§Q 索引与设计文档已同步修订；原 §H/§I/§J/§K 条目正文与 §N/§O 回复保留为评审历史，如与前文冲突以本节为准。
