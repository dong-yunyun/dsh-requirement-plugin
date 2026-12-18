// Pure logic for the spec single-source pipeline (OPT-03): load `spec/`, validate it and compile
// generated TypeScript modules. No dependency on built artifacts so it can be imported by tests and
// by `scripts/gen-spec.mjs`.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

const PLACEHOLDER = /\{\{(include|checklistRange|checklistList):([A-Za-z0-9_-]+)\}\}/g
const LITERAL_RANGE = /\b([A-Z][A-Z0-9])-(\d{2})\s*(?:\.\.|~|～)\s*\1-(\d{2})\b/g
const CHECKLIST_ID = /^([A-Z][A-Z0-9]*)-(\d{2})$/

function readTree(dir, prefix = '') {
  const out = {}
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) Object.assign(out, readTree(full, relative))
    else out[relative] = readFileSync(full, 'utf8')
  }
  return out
}

/** Read every hand-written file under `spec/`. Does not validate. */
export function loadSpec(specDir) {
  const checklistsPath = path.join(specDir, 'checklists.json')
  const checklists = existsSync(checklistsPath)
    ? JSON.parse(readFileSync(checklistsPath, 'utf8'))
    : []
  const templates = readTree(path.join(specDir, 'templates'))
  const partials = readTree(path.join(specDir, 'partials'))
  const briefs = readTree(path.join(specDir, 'briefs'))
  const personas = readTree(path.join(specDir, 'personas'))
  const files = {}
  for (const [group, tree] of Object.entries({ templates, partials, briefs, personas })) {
    for (const [name, text] of Object.entries(tree)) files[`${group}/${name}`] = text
  }
  return { specDir, checklists, templates, partials, briefs, personas, files }
}

/** Sorted checklist rows per prefix and the `XX-01..XX-NN` range text computed from them. */
export function checklistMeta(checklists) {
  const byPrefix = new Map()
  for (const row of checklists) {
    if (!byPrefix.has(row.prefix)) byPrefix.set(row.prefix, [])
    byPrefix.get(row.prefix).push(row)
  }
  const ranges = {}
  const rowsByPrefix = {}
  for (const [prefix, rows] of byPrefix) {
    ranges[prefix] = `${rows[0].id}..${rows[rows.length - 1].id}`
    rowsByPrefix[prefix] = rows
  }
  return { ranges, rowsByPrefix }
}

/** All literal `PFX-01..PFX-NN` occurrences in a text. */
export function findLiteralRanges(text, prefixes) {
  const found = []
  for (const match of text.matchAll(LITERAL_RANGE)) {
    const [, prefix, start, end] = match
    if (prefixes && !prefixes.includes(prefix)) continue
    found.push({ text: match[0], prefix, start: Number(start), end: Number(end), index: match.index ?? 0 })
  }
  return found
}

/** Validate the spec (throws with a path-specific message on any violation). */
export function validateSpec(spec) {
  if (!Array.isArray(spec.checklists)) throw new Error('spec/checklists.json 必须是数组')
  const seen = new Set()
  const byGroup = new Map()
  for (const [index, row] of spec.checklists.entries()) {
    if (!row || typeof row.id !== 'string' || typeof row.item !== 'string' || !row.item.trim()) {
      throw new Error(`spec/checklists.json[${index}] 缺少 id/item`)
    }
    if (seen.has(row.id)) throw new Error(`spec/checklists.json 存在重复 ID：${row.id}`)
    seen.add(row.id)
    const idMatch = CHECKLIST_ID.exec(row.id)
    if (!idMatch) throw new Error(`spec/checklists.json 非法清单 ID：${row.id}`)
    const prefix = idMatch[1]
    if (row.prefix && row.prefix !== prefix) {
      throw new Error(`spec/checklists.json ${row.id} 的前缀 ${row.prefix} 与 ID 前缀 ${prefix} 不一致`)
    }
    if (!row.group) throw new Error(`spec/checklists.json ${row.id} 缺少 group`)
    for (const flag of ['required', 'naAllowed', 'counterProof']) {
      if (row[flag] !== undefined && typeof row[flag] !== 'boolean') {
        throw new Error(`spec/checklists.json ${row.id} 的 ${flag} 必须是布尔值`)
      }
    }
    if (row.naAllowed === true && (typeof row.naFactKey !== 'string' || !row.naFactKey.trim())) {
      throw new Error(`spec/checklists.json ${row.id} naAllowed=true 必须声明非空 naFactKey`)
    }
    if (row.naFactKey !== undefined && (typeof row.naFactKey !== 'string' || !row.naFactKey.trim())) {
      throw new Error(`spec/checklists.json ${row.id} 的 naFactKey 必须是非空字符串`)
    }
    if (!byGroup.has(row.group)) byGroup.set(row.group, { prefix, rows: [] })
    const group = byGroup.get(row.group)
    if (group.prefix !== prefix) {
      throw new Error(`spec/checklists.json 分组 ${row.group} 混用了前缀 ${group.prefix} 与 ${prefix}`)
    }
    group.rows.push(row)
  }
  for (const [group, data] of byGroup) {
    const numbers = data.rows.map((row) => Number(row.id.slice(data.prefix.length + 1)))
    numbers.forEach((value, index) => {
      if (value !== index + 1) {
        throw new Error(`spec/checklists.json 分组 ${group} 编号不连续：期望 ${data.prefix}-${String(index + 1).padStart(2, '0')}，实际 ${data.rows[index].id}`)
      }
    })
  }
  const { ranges } = checklistMeta(spec.checklists)
  const prefixes = Object.keys(ranges)
  for (const [file, raw] of Object.entries(spec.files ?? {})) {
    const text = typeof raw === 'string' ? raw : ''
    for (const literal of findLiteralRanges(text, prefixes)) {
      if (literal.start !== 1) continue
      const expected = ranges[literal.prefix]
      if (literal.text !== expected) {
        throw new Error(`${file} 中硬编码的清单范围 ${literal.text} 与当前范围 ${expected} 不一致；请改用 {{checklistRange:${literal.prefix}}} 或 {{checklistList:${literal.prefix}}}`)
      }
    }
    for (const match of text.matchAll(PLACEHOLDER)) {
      const [, kind, name] = match
      if (kind === 'include') {
        if (!Object.hasOwn(spec.partials ?? {}, `${name}.md`) && !Object.hasOwn(spec.partials ?? {}, name)) {
          throw new Error(`${file} 引用了未定义的 partial：${name}`)
        }
      } else if (!Object.hasOwn(ranges, name)) {
        throw new Error(`${file} 引用了不存在的清单前缀：${name}`)
      }
    }
  }
  // Cycle and depth check on includes (max nesting 2).
  for (const [name, text] of Object.entries(spec.partials ?? {})) {
    expandIncludes(text, spec, new Set([name]), 0, `partials/${name}`)
  }
  for (const [file, raw] of Object.entries(spec.files ?? {})) {
    if (!file.startsWith('templates/')) continue
    const text = typeof raw === 'string' ? raw : ''
    if (!text.trim()) throw new Error(`${file} 为空`)
    expandIncludes(text, spec, new Set(), 0, file)
  }
  return true
}

function resolvePartial(spec, name) {
  const partials = spec.partials ?? {}
  if (Object.hasOwn(partials, `${name}.md`)) return partials[`${name}.md`]
  if (Object.hasOwn(partials, name)) return partials[name]
  throw new Error(`未定义的 partial：${name}`)
}

function expandIncludes(text, spec, stack, depth, location) {
  return text.replace(/\{\{include:([A-Za-z0-9_-]+)\}\}/g, (_match, name) => {
    if (stack.has(name)) throw new Error(`${location} 的 include 存在循环引用：${name}`)
    if (depth >= 2) throw new Error(`${location} 的 include 嵌套超过 2 层：${name}`)
    const body = resolvePartial(spec, name)
    return expandIncludes(body, spec, new Set([...stack, name]), depth + 1, `partials/${name}.md`)
  })
}

function expandChecklistTokens(text, meta) {
  return text
    .replace(/\{\{checklistRange:([A-Za-z0-9_-]+)\}\}/g, (_match, prefix) => {
      if (!Object.hasOwn(meta.ranges, prefix)) throw new Error(`未知清单前缀：${prefix}`)
      return meta.ranges[prefix]
    })
    .replace(/\{\{checklistList:([A-Za-z0-9_-]+)\}\}/g, (_match, prefix) => {
      if (!Object.hasOwn(meta.rowsByPrefix, prefix)) throw new Error(`未知清单前缀：${prefix}`)
      return meta.rowsByPrefix[prefix].map((row) => `- [${row.id}] ${row.item}`).join('\n')
    })
}

function checklistMetaFields(row) {
  const out = { id: row.id, item: row.item }
  if (typeof row.required === 'boolean') out.required = row.required
  if (typeof row.naAllowed === 'boolean') out.naAllowed = row.naAllowed
  if (typeof row.naFactKey === 'string') out.naFactKey = row.naFactKey
  if (typeof row.counterProof === 'boolean') out.counterProof = row.counterProof
  return out
}

function renderChecklists(spec, meta) {
  const grouped = {}
  for (const row of spec.checklists) {
    if (!grouped[row.group]) grouped[row.group] = []
    grouped[row.group].push(checklistMetaFields(row))
  }
  return `// 由 scripts/gen-spec.mjs 生成，不要手改（改 spec/ 后运行 npm run gen:spec）
export interface ChecklistItem {
  id: string;
  item: string;
  /** Required for approval (default true). */
  required?: boolean;
  /** NA is allowed only when structured ApplicabilityFacts prove it is not applicable. */
  naAllowed?: boolean;
  /** Applicability fact key bound to this item (J1); no key = never NA. */
  naFactKey?: string;
  /** High-risk item: zero-finding approval needs counter-evidence. */
  counterProof?: boolean;
}

export const CHECKLISTS: Record<string, ChecklistItem[]> = ${JSON.stringify(grouped, null, 2)};

export const CHECKLIST_RANGES: Record<string, string> = ${JSON.stringify(meta.ranges, null, 2)};

/** CL → CL-01..CL-16: computed from the spec checklist, never hand-written. */
export function checklistRange(prefix: string): string {
  return CHECKLIST_RANGES[prefix] ?? prefix;
}

/** Expand \`{{checklistRange:XX}}\` tokens in briefs/personas/templates. */
export function expandChecklistPlaceholders(text: string): string {
  return text.replace(/\\{\\{checklistRange:([A-Za-z0-9_-]+)\\}\\}/g, (_match, prefix: string) =>
    CHECKLIST_RANGES[prefix] ?? \`{{checklistRange:\${prefix}}}\`,
  );
}
`
}

function renderTemplates(spec, meta) {
  const names = Object.keys(spec.templates ?? {}).sort()
  const entries = []
  for (const name of names) {
    const key = name.replace(/\.md$/, '')
    const text = expandChecklistTokens(
      expandIncludes(spec.templates[name], spec, new Set(), 0, `templates/${name}`),
      meta,
    )
    entries.push(`  ${JSON.stringify(key)}: ${JSON.stringify(text)},`)
  }
  return `// 由 scripts/gen-spec.mjs 生成，不要手改（改 spec/ 后运行 npm run gen:spec）
export const TEMPLATES: Record<string, string> = {
${entries.join('\n')}
};
`
}

/** Compile the spec into generated module contents keyed by output filename. */
export function compileSpec(spec) {
  validateSpec(spec)
  const meta = checklistMeta(spec.checklists)
  return {
    'checklists.ts': renderChecklists(spec, meta),
    'templates.ts': renderTemplates(spec, meta),
  }
}

/**
 * Ensure hand-written wrapper sources reference checklist ranges through generated tokens instead
 * of hard-coding a literal range (which would drift when a checklist item is added).
 */
export function validateSourceRangeTokens(sources) {
  for (const [file, text] of Object.entries(sources)) {
    const literal = findLiteralRanges(text)
    // Only checklist prefixes are checked: domain catalogues such as M-01..M-10 / H-01..H-22 /
    // ANG-01..ANG-14 are fixed by design and are not generated from spec/checklists.json.
    const checklistLiteral = literal.find(
      (entry) =>
        ['CL', 'P1', 'P2', 'SM', 'CR', 'TR', 'TS', 'IM'].includes(entry.prefix) && entry.start === 1,
    )
    if (checklistLiteral) {
      throw new Error(
        `${file} 硬编码了清单范围 ${checklistLiteral.text}；请改用 {{checklistRange:${checklistLiteral.prefix}}} 或 checklistRange("${checklistLiteral.prefix}")，避免清单增删后漂移`,
      )
    }
  }
}
