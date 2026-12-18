#!/usr/bin/env node
// Generate docs/ISSUE-CODES.md from the built issue-code registry and message templates.
// Run `node scripts/build-lib.mjs` first (npm run check does). Usage:
//   node scripts/gen-issue-docs.mjs [--check]
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ISSUE_CODES } from '../lib/issue-codes.js'
import { ISSUE_MESSAGES } from '../lib/issue-messages.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'docs', 'ISSUE-CODES.md')
const args = new Set(process.argv.slice(2))

function render() {
  const lines = [
    '# 错误码注册表（ISSUE-CODES）',
    '',
    '> 由 `scripts/gen-issue-docs.mjs` 从 `src/issue-codes.ts` 与 `src/issue-messages.ts` 生成，不要手改；',
    '> 修改后运行 `npm run build && node scripts/gen-issue-docs.mjs`，`npm run check` 会用 `--check` 拦截漂移。',
    '',
    '错误码统一使用 `ERR-<域>-<NNN>` 命名空间，不占用交付件实体 ID（如 `UI-001`、`CL-01`、`TC-001`、`REQ-001`）。',
    '号段在域内永不复用、不改义；`errors`/`warnings` 保留纯文案兼容层，`ValidationResult.issues` 给出结构化 code/severity/message/location。',
    '',
    '| code | severity | domain | summary | message 模板 |',
    '|---|---|---|---|---|',
  ]
  for (const [code, def] of Object.entries(ISSUE_CODES)) {
    const template = ISSUE_MESSAGES[def.messageKey] ?? '(缺少模板)'
    const cell = (value) => String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
    lines.push(
      `| \`${code}\` | ${def.severity} | ${def.domain} | ${cell(def.summary)} | \`${cell(template)}\` |`,
    )
  }
  lines.push('')
  return lines.join('\n')
}

const content = render()
if (args.has('--check')) {
  let current = ''
  try {
    current = readFileSync(OUT, 'utf8')
  } catch {
    current = ''
  }
  if (current !== content) {
    console.error('错误码文档漂移：docs/ISSUE-CODES.md 与注册表不一致。请运行 node scripts/gen-issue-docs.mjs 并提交。')
    process.exit(1)
  }
  console.log('docs/ISSUE-CODES.md is up to date')
} else {
  writeFileSync(OUT, content, 'utf8')
  console.log(`wrote docs/ISSUE-CODES.md (${Object.keys(ISSUE_CODES).length} codes)`)
}
