#!/usr/bin/env node
// External preflight CLI (TODO 89): imports the same lib implementation used by req_preflight /
// req_artifact(dryRun=true) / real submission. Never executes commands or writes state.
//   node scripts/protocol-check.mjs --kind dev-report --content path.md [--format json|text]
//   node scripts/protocol-check.mjs --smoke-log smoke.log
//   node scripts/protocol-check.mjs --file-list "src/ui/a.css, b.css" --dir src/ui
//   node scripts/protocol-check.mjs --commands '{"smoke":"npm run smoke"}'
// Exit codes: 0 = ok, 1 = has error issues, 2 = usage/internal error.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function usage(message) {
  if (message) console.error(message)
  console.error(
    'usage: node scripts/protocol-check.mjs [--kind <kind> --content <file|text>] [--smoke-log <file|text>] [--file-list <cell> --dir <col>] [--commands <json>] [--protocol <id>] [--format json|text]',
  )
  process.exit(2)
}

function parseArgs(argv) {
  const out = {}
  const flags = new Set([
    'kind',
    'content',
    'smoke-log',
    'file-list',
    'dir',
    'directory',
    'commands',
    'protocol',
    'requirement-id',
    'control-dir',
    'format',
    'cwd',
    'source',
  ])
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) usage(`未知参数：${arg}`)
    const key = arg.slice(2)
    if (!flags.has(key)) usage(`未知选项：--${key}`)
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) usage(`选项 --${key} 缺少值`)
    out[key] = value
    i += 1
  }
  return out
}

function readMaybeFile(value) {
  if (typeof value !== 'string') return value
  if (existsSync(value)) {
    try {
      return readFileSync(value, 'utf8')
    } catch {
      return value
    }
  }
  return value
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.kind && args.content === undefined) usage('--kind 需要 --content')
  if (
    args.kind === undefined &&
    args.content === undefined &&
    args['smoke-log'] === undefined &&
    args['file-list'] === undefined &&
    args.commands === undefined
  ) {
    usage('至少提供一种预检主体（--kind/--content、--smoke-log、--file-list、--commands）')
  }
  const format = args.format ?? 'text'
  if (!['text', 'json'].includes(format)) usage(`--format 只支持 json|text：${format}`)
  const cwd = path.resolve(args.cwd ?? process.cwd())
  const controlDir = path.resolve(args['control-dir'] ?? cwd)

  let preflight
  let formatPreflightReport
  let preflightRulesDigest
  let getProtocol
  let loadState
  try {
    const load = (relative) => import(pathToFileURL(path.join(ROOT, relative)).href)
    ;({ preflight, formatPreflightReport, preflightRulesDigest } = await load('lib/protocol-preflight.js'))
    ;({ getProtocol } = await load('lib/protocol-registry.js'))
    ;({ loadState } = await load('lib/store.js'))
  } catch (error) {
    console.error(`无法加载 lib/（请先运行 npm run build）：${error.message}`)
    process.exit(2)
  }

  let state
  if (args['requirement-id']) {
    try {
      state = loadState(controlDir, args['requirement-id'])
    } catch (error) {
      console.error(`无法读取需求 ${args['requirement-id']}：${error.message}`)
      process.exit(2)
    }
  }
  const input = {}
  if (args.kind !== undefined) input.kind = args.kind
  if (args.content !== undefined) input.content = readMaybeFile(args.content)
  if (args['smoke-log'] !== undefined) input.smokeLog = readMaybeFile(args['smoke-log'])
  if (args['file-list'] !== undefined) {
    input.fileList = {
      cell: args['file-list'],
      ...(args.dir !== undefined ? { directory: args.dir } : {}),
      ...(args.directory !== undefined ? { directory: args.directory } : {}),
      ...(args.source !== undefined ? { source: args.source } : {}),
      ...(args.cwd !== undefined ? { cwd } : {}),
    }
  }
  if (args.commands !== undefined) {
    const raw = readMaybeFile(args.commands)
    try {
      input.commands = JSON.parse(raw)
    } catch (error) {
      usage(`--commands 必须是 JSON 对象：${error.message}`)
    }
  }
  if (args.protocol !== undefined) input.protocol = args.protocol
  if (args['requirement-id'] !== undefined) input.requirementId = args['requirement-id']

  try {
    const report = preflight(input, { state, codeDir: state?.codeDir ?? cwd, cwd })
    if (format === 'json') {
      console.log(JSON.stringify(report, null, 2))
    } else {
      console.log(formatPreflightReport(report))
      console.log(`rulesDigest：${preflightRulesDigest()}`)
    }
    const hasError = report.issues.some((item) => item.severity === 'error')
    process.exit(hasError ? 1 : 0)
  } catch (error) {
    console.error(`内部错误：${error?.stack ?? error}`)
    process.exit(2)
  }
}

main().catch((error) => {
  console.error(`内部错误：${error?.stack ?? error}`)
  process.exit(2)
})
