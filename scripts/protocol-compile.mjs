// Pure logic for the protocol registry single-source pipeline (TODO 88 / OPT-03 alignment).
// Hand-written source: spec/protocols/*.json. Generated: src/generated/protocols.ts + docs/PROTOCOLS.md.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

const PROTOCOL_ID = /^[a-z][a-z0-9]*(?:\.[a-z0-9-]+)+$/
const VERSION = /^\d+\.\d+$/
const CODE = /^ERR-[A-Z]+-\d{3}$/

/** Read every protocol JSON under spec/protocols. Does not validate. */
export function loadProtocols(specDir) {
  const dir = path.join(specDir, 'protocols')
  const out = []
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir).filter((entry) => entry.endsWith('.json')).sort()) {
    const file = path.join(dir, name)
    let parsed
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'))
    } catch (error) {
      throw new Error(`${path.relative(specDir, file)} 不是合法 JSON：${error.message}`)
    }
    out.push({ file: name, protocol: parsed })
  }
  return out
}

function exportedSymbols(source) {
  const names = new Set()
  for (const match of source.matchAll(
    /\bexport\s+(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g,
  )) {
    names.add(match[1])
  }
  for (const match of source.matchAll(/\bexport\s*\{([^}]+)\}/g)) {
    for (const item of match[1].split(',')) {
      const name = item.trim().split(/\s+as\s+/).pop()
      if (name) names.add(name.trim())
    }
  }
  for (const match of source.matchAll(/\bexport\s+default\s+/g)) names.add('default')
  return names
}

/** Validate the protocol sources (throws with a path-specific message on any violation). */
export function validateProtocols(entries, options = {}) {
  const root = options.root ?? path.resolve(options.specDir ?? 'spec', '..')
  const issueCodesSource = readFileSync(path.join(root, 'src', 'issue-codes.ts'), 'utf8')
  const knownCodes = new Set([...issueCodesSource.matchAll(/"(ERR-[A-Z]+-\d{3})"\s*:/g)].map((m) => m[1]))
  if (entries.length === 0) throw new Error('spec/protocols 为空：至少需要核心协议 smoke.log / artifact.sections / design.filelist / verify.commands')
  const ids = new Set()
  const exampleIds = new Set()
  for (const { file, protocol } of entries) {
    if (!protocol || typeof protocol !== 'object' || Array.isArray(protocol)) {
      throw new Error(`${file} 必须是协议对象`)
    }
    const id = protocol.id
    if (typeof id !== 'string' || !PROTOCOL_ID.test(id)) throw new Error(`${file} 协议 id 非法：${id}`)
    if (ids.has(id)) throw new Error(`${file} 协议 id 重复：${id}`)
    ids.add(id)
    if (file !== `${id}.json`) throw new Error(`${file} 文件名必须与协议 id 一致（${id}.json）`)
    if (typeof protocol.version !== 'string' || !VERSION.test(protocol.version)) {
      throw new Error(`${file} version 必须是 major.minor，例如 1.0`)
    }
    if (!['active', 'deprecated'].includes(protocol.status)) throw new Error(`${file} status 非法：${protocol.status}`)
    if (!Array.isArray(protocol.appliesTo) || protocol.appliesTo.length === 0) throw new Error(`${file} 缺少 appliesTo`)
    if (typeof protocol.summary !== 'string' || !protocol.summary.trim()) throw new Error(`${file} 缺少 summary`)
    if (!protocol.grammar || typeof protocol.grammar !== 'object' || Array.isArray(protocol.grammar)) {
      throw new Error(`${file} 缺少 grammar`)
    }
    if (!protocol.grammar.rules || typeof protocol.grammar.rules !== 'object') throw new Error(`${file} 缺少 grammar.rules`)
    if (!Array.isArray(protocol.grammar.lines) || protocol.grammar.lines.length === 0) {
      throw new Error(`${file} 缺少 grammar.lines`)
    }
    const reference = protocol.reference === true
    if (!reference) {
      if (!protocol.examples || !Array.isArray(protocol.examples.valid) || protocol.examples.valid.length === 0) {
        throw new Error(`${file} 至少需要一个 valid 示例`)
      }
      if (!Array.isArray(protocol.examples.invalid) || protocol.examples.invalid.length === 0) {
        throw new Error(`${file} 至少需要一个 invalid 示例`)
      }
    }
    const examples = protocol.examples ?? { valid: [], invalid: [] }
    for (const kind of ['valid', 'invalid']) {
      for (const example of examples[kind] ?? []) {
        if (!example || typeof example.id !== 'string' || !example.id.trim()) throw new Error(`${file} 示例缺少 id`)
        if (exampleIds.has(example.id)) throw new Error(`${file} 示例 id 重复：${example.id}`)
        exampleIds.add(example.id)
        if (typeof example.text !== 'string' || !example.text.trim()) throw new Error(`${file} 示例 ${example.id} 缺少 text`)
        if (kind === 'invalid') {
          if (typeof example.expectCode !== 'string' || !CODE.test(example.expectCode)) {
            throw new Error(`${file} invalid 示例 ${example.id} 缺少 expectCode（ERR-...）`)
          }
          if (typeof example.expectRule !== 'string' || !example.expectRule.trim()) {
            throw new Error(`${file} invalid 示例 ${example.id} 缺少 expectRule`)
          }
        }
      }
    }
    if (!Array.isArray(protocol.errorCodes) || protocol.errorCodes.length === 0) {
      throw new Error(`${file} 缺少 errorCodes`)
    }
    for (const code of protocol.errorCodes) {
      if (!CODE.test(code)) throw new Error(`${file} errorCodes 含非法码：${code}`)
      if (!knownCodes.has(code)) throw new Error(`${file} errorCodes 引用了未登记的错误码：${code}`)
    }
    for (const kind of ['valid', 'invalid']) {
      for (const example of examples[kind] ?? []) {
        if (example.expectCode && !knownCodes.has(example.expectCode)) {
          throw new Error(`${file} 示例 ${example.id} 引用了未登记的错误码：${example.expectCode}`)
        }
        if (example.expectCode && !protocol.errorCodes.includes(example.expectCode)) {
          throw new Error(`${file} 示例 ${example.id} 的 expectCode ${example.expectCode} 不在该协议 errorCodes 中`)
        }
      }
    }
    const sourceValidator = protocol.sourceValidator
    if (!sourceValidator || typeof sourceValidator.module !== 'string') throw new Error(`${file} 缺少 sourceValidator.module`)
    if (!Array.isArray(sourceValidator.symbols) || sourceValidator.symbols.length === 0) {
      throw new Error(`${file} 缺少 sourceValidator.symbols`)
    }
    const sourceFile = path.join(root, sourceValidator.module)
    if (!existsSync(sourceFile)) throw new Error(`${file} sourceValidator.module 不存在：${sourceValidator.module}`)
    const symbols = exportedSymbols(readFileSync(sourceFile, 'utf8'))
    for (const symbol of sourceValidator.symbols) {
      if (!symbols.has(symbol)) {
        throw new Error(`${file} sourceValidator 符号 ${symbol} 未在 ${sourceValidator.module} 导出`)
      }
    }
  }
  for (const required of ['smoke.log', 'artifact.sections', 'design.filelist', 'verify.commands']) {
    if (!ids.has(required)) throw new Error(`spec/protocols 缺少核心协议：${required}`)
  }
  return true
}

function protocolJson(entries) {
  const byId = {}
  for (const { protocol } of entries) {
    byId[protocol.id] = {
      id: protocol.id,
      version: protocol.version,
      status: protocol.status,
      ...(protocol.deprecatedBy ? { deprecatedBy: protocol.deprecatedBy } : {}),
      ...(protocol.reference ? { reference: true } : {}),
      appliesTo: protocol.appliesTo,
      owner: protocol.owner ?? '',
      summary: protocol.summary,
      grammar: protocol.grammar,
      examples: protocol.examples ?? { valid: [], invalid: [] },
      errorCodes: protocol.errorCodes,
      sourceValidator: protocol.sourceValidator,
    }
  }
  return byId
}

function renderProtocolsTs(entries) {
  const data = protocolJson(entries)
  const ids = Object.keys(data)
  return `// 由 scripts/gen-protocols.mjs 生成，不要手改（改 spec/protocols/*.json 后运行 npm run gen:protocols）
export const PROTOCOL_IDS = ${JSON.stringify(ids, null, 2)} as const;

export const PROTOCOLS = ${JSON.stringify(data, null, 2)} as const;

export type GeneratedProtocolId = (typeof PROTOCOL_IDS)[number];
`
}

function escapeCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

function renderProtocolsMd(entries) {
  const lines = [
    '# 机器校验协议（PROTOCOLS）',
    '',
    '> 由 `scripts/gen-protocols.mjs` 从 `spec/protocols/*.json` 生成，不要手改；修改后运行 `npm run gen:protocols`。',
    '> 同一注册表驱动：角色简报/模板附录、`req_protocol` 查询、校验器规则常量与 `req_preflight` / `scripts/protocol-check.mjs` 预检。',
    '',
  ]
  for (const { protocol } of entries) {
    lines.push(`## ${protocol.id}@${protocol.version}`, '')
    lines.push(`- 状态：${protocol.status}${protocol.deprecatedBy ? `（替代：${protocol.deprecatedBy}）` : ''}`)
    lines.push(`- 所有者：${protocol.owner ?? ''}`)
    lines.push(`- 适用对象：${protocol.appliesTo.map((item) => `\`${item}\``).join('、')}`)
    lines.push(`- 校验器：\`${protocol.sourceValidator.module}\`：${protocol.sourceValidator.symbols.map((s) => `\`${s}\``).join('、')}`)
    lines.push('')
    lines.push(protocol.summary, '')
    lines.push('### 文法与硬约束', '')
    for (const line of protocol.grammar.lines) lines.push(`- ${line}`)
    lines.push('')
    if (protocol.grammar.lexical?.length) {
      for (const line of protocol.grammar.lexical) lines.push(`- ${line}`)
      lines.push('')
    }
    lines.push('### 逐字 valid 示例', '')
    if ((protocol.examples.valid ?? []).length === 0) lines.push('（引用登记协议，示例归对应设计）', '')
    for (const example of protocol.examples.valid ?? []) {
      lines.push(`#### ${example.id} — ${example.title ?? ''}`, '')
      lines.push('```text', example.text, '```', '')
      if (example.explanation) lines.push(example.explanation, '')
      if (example.slot) lines.push(`- 槽位：\`${example.slot}\``)
      if (example.directory) lines.push(`- 目录列：\`${example.directory}\``)
      if (example.slot || example.directory) lines.push('')
    }
    lines.push('### 逐字 invalid 示例（期望错误码/规则）', '')
    if ((protocol.examples.invalid ?? []).length === 0) lines.push('（引用登记协议，示例归对应设计）', '')
    for (const example of protocol.examples.invalid ?? []) {
      lines.push(`#### ${example.id} — ${example.title ?? ''}`, '')
      lines.push('```text', example.text, '```', '')
      lines.push(`- 期望：\`${example.expectCode}\` / \`${example.expectRule}\``)
      if (example.explanation) lines.push(`- 原因：${example.explanation}`)
      lines.push('')
    }
    lines.push('### 错误码', '')
    lines.push(protocol.errorCodes.map((code) => `\`${code}\``).join('、'), '')
    if (protocol.grammar.rules && Object.keys(protocol.grammar.rules).length > 0) {
      lines.push('### 规则表（校验器读取的单一来源）', '')
      lines.push('```json', JSON.stringify(protocol.grammar.rules, null, 2), '```', '')
    }
  }
  lines.push('| 协议 | 版本 | 状态 | 适用 |', '|---|---|---|---|')
  for (const { protocol } of entries) {
    lines.push(`| \`${protocol.id}\` | ${protocol.version} | ${protocol.status} | ${escapeCell(protocol.appliesTo.join('; '))} |`)
  }
  lines.push('')
  return lines.join('\n')
}

/** Compile the protocol sources into generated module + docs contents. */
export function compileProtocols(entries) {
  return {
    'protocols.ts': renderProtocolsTs(entries),
    'docs/PROTOCOLS.md': renderProtocolsMd(entries),
  }
}
