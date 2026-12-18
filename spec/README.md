# spec/ — 模板、检查项与范围文字的单一来源（OPT-03）

本目录是以下内容的唯一手写源，`src/generated/*.ts` 由 `scripts/gen-spec.mjs` 生成并入库：

- `checklists.json`：评审/测试检查项（`group`、`prefix`、`id`、`item`），生成 `CHECKLISTS` 与
  `CHECKLIST_RANGES`（如 `CL-01..CL-16`、`TS-01..TS-22`）。清单增删只改这里，brief/persona 里的范围通过
  `{{checklistRange:XX}}` 或运行时 `checklistRange("XX")` 读取，不再手抄。
- `templates/*.md`：关键交付件模板（clarification / test-plan / test-plan-simple / test-report），支持
  `{{include:name}}` 引用 `partials/name.md`（最多 2 层、循环引用报错）、`{{checklistRange:XX}}` 与
  `{{checklistList:XX}}` 占位符。
- `partials/`、`briefs/`、`personas/`：可选片段与文本；其中硬编码的清单范围必须与当前计算范围一致，
  否则 `validateSpec` 直接拒绝（旧范围会被拦截）。
- `protocols/*.json`：机器校验协议的唯一手写源（`smoke.log`、`artifact.sections`、`design.filelist`、
  `verify.commands` 与引用登记协议）；`node scripts/gen-protocols.mjs` 生成 `src/generated/protocols.ts` 与
  `docs/PROTOCOLS.md`，`--check` 进 `npm run check`/CI。协议的 `grammar.rules` 同时是校验器常量来源，
  `examples.valid/invalid` 由双向 drift 测试（`test/protocols-registry.test.mjs`）对照真实解析器。

## 修改流程

1. 修改 `spec/` 下的文件。
2. 运行 `npm run gen:spec`（或 `node scripts/gen-spec.mjs`）更新 `src/generated/*.ts`。
3. 运行 `npm run build` 更新 `lib/`，再运行 `npm run check`（内含 `gen:spec --check`、`gen-patch --check`、
   typecheck 与全部测试）。
4. 提交 `spec/`、`src/generated/`、`lib/` 与受影响文档。

`node scripts/gen-spec.mjs --check` 在内存编译并与磁盘逐字节比较，任何漂移都会 exit 1。
`src/constants.ts`、`src/service/common.ts`、`roles.js` 中不得再出现硬编码的清单范围字面量
（`CL/P1/P2/SM/CR/TR/TS/IM` 前缀），生成器会检查并拒绝。
