#!/usr/bin/env node
// Generate src/generated/*.ts from the canonical spec/ sources (OPT-03).
//   node scripts/gen-spec.mjs [--check] [--spec-dir spec] [--out src/generated]
// `--check` compiles in memory and compares byte-for-byte with disk (exit 1 on drift).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileSpec, loadSpec, validateSourceRangeTokens } from './spec-compile.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const check = args.includes('--check')
const specDirArg = args.indexOf('--spec-dir')
const outArg = args.indexOf('--out')
const specDir = specDirArg >= 0 ? path.resolve(args[specDirArg + 1]) : path.join(ROOT, 'spec')
const outDir = outArg >= 0 ? path.resolve(args[outArg + 1]) : path.join(ROOT, 'src', 'generated')

const spec = loadSpec(specDir)
const files = compileSpec(spec)
const wrapperFiles = ['src/constants.ts', 'src/service/common.ts', 'roles.js']
const sources = {}
for (const relative of wrapperFiles) {
  const full = path.join(ROOT, relative)
  if (existsSync(full)) sources[relative] = readFileSync(full, 'utf8')
}
validateSourceRangeTokens(sources)

if (check) {
  const drifted = []
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(outDir, name)
    const current = existsSync(target) ? readFileSync(target, 'utf8') : ''
    if (current !== content) drifted.push(path.relative(ROOT, target))
  }
  if (drifted.length > 0) {
    console.error(`spec 生成物漂移：${drifted.join(', ')}。请运行 npm run gen:spec 并提交生成物。`)
    process.exit(1)
  }
  console.log(`spec generated files are up to date (${Object.keys(files).length} files)`)
} else {
  mkdirSync(outDir, { recursive: true })
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(path.join(outDir, name), content, 'utf8')
  }
  console.log(`wrote ${Object.keys(files).length} generated file(s) into ${path.relative(ROOT, outDir) || '.'}`)
}
