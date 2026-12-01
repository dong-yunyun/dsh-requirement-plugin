// Build lib/ from src/ with Node's built-in TypeScript syntax stripper.
//
// The bundle ships plain ESM JavaScript so the Harness loader needs no build tool and no
// dependency. `node:module`'s stripTypeScriptTypes is part of Node >= 22.13, and the Harness
// runs Node 24, so `npm run build` works offline.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'src')
const LIB = path.join(ROOT, 'lib')

function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full))
    else if (entry.name.endsWith('.ts')) out.push(full)
  }
  return out
}

rmSync(LIB, { recursive: true, force: true })
let count = 0
for (const file of walk(SRC)) {
  const relative = path.relative(SRC, file)
  const target = path.join(LIB, relative.replace(/\.ts$/, '.js'))
  const source = readFileSync(file, 'utf8')
  const code = stripTypeScriptTypes(source, { mode: 'transform' })
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, `${code.trimEnd()}\n`, 'utf8')
  count += 1
}
console.log(`built ${count} module(s) into lib/`)
