#!/usr/bin/env node
// Generate src/generated/protocols.ts and docs/PROTOCOLS.md from spec/protocols/*.json (TODO 88).
//   node scripts/gen-protocols.mjs [--check] [--spec-dir spec]
// `--check` compiles in memory and compares byte-for-byte with disk (exit 1 on drift).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileProtocols, loadProtocols, validateProtocols } from './protocol-compile.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const check = args.includes('--check')
const specArg = args.indexOf('--spec-dir')
const specDir = specArg >= 0 ? path.resolve(args[specArg + 1]) : path.join(ROOT, 'spec')
const entries = loadProtocols(specDir)
validateProtocols(entries, { root: ROOT, specDir })
const files = compileProtocols(entries)
const targets = {
  'protocols.ts': path.join(ROOT, 'src', 'generated', 'protocols.ts'),
  'docs/PROTOCOLS.md': path.join(ROOT, 'docs', 'PROTOCOLS.md'),
}

if (check) {
  const drifted = []
  for (const [name, content] of Object.entries(files)) {
    const target = targets[name]
    const current = existsSync(target) ? readFileSync(target, 'utf8') : ''
    if (current !== content) drifted.push(path.relative(ROOT, target))
  }
  if (drifted.length > 0) {
    console.error(`协议生成物漂移：${drifted.join(', ')}。请运行 npm run gen:protocols 并提交生成物。`)
    process.exit(1)
  }
  console.log(`protocol generated files are up to date (${entries.length} protocols)`)
} else {
  mkdirSync(path.dirname(targets['protocols.ts']), { recursive: true })
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(targets[name], content, 'utf8')
  }
  console.log(`wrote ${entries.length} protocol(s) into src/generated/protocols.ts and docs/PROTOCOLS.md`)
}
