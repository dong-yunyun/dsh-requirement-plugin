// Generate cordis.patch.yml from the role roster.
//
// The patch is checked in, so a plain install needs no build step; run this script after editing
// `roles.js` to keep the agent presets and the code in sync:
//
//   node scripts/gen-patch.mjs [--check]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DELEGABLE_PRESETS, ROLES } from '../roles.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGE_NAME = 'dsh-requirement'

const CAPABILITY_LABEL = {
  dispatch: '调度为主：只读文件、提问、委派子代理；不写交付件、不跑命令',
  author: '产出交付件：只读文件与搜索、提问；不写源码、不跑命令',
  review: '隔离评审：无文件/搜索/命令/提问工具，只用插件提供的评审材料',
  engineer: '实施为主：读写文件、跑命令、后台作业、提问',
}

/** Rows shared by every capability profile. */
function commonRows() {
  return [
    { id: 'agent-instructions', name: '@deepseek-ai/dsh-agent-instructions', config: { maxBytes: 65536 } },
    { id: 'time-context', name: '@deepseek-ai/dsh-time-context' },
  ]
}

/** Read-only file surface plus search, todo and questions. */
function readOnlyRows({ readonly }) {
  return [
    {
      id: 'tool-fs',
      name: '@deepseek-ai/dsh-tool-fs',
      config: readonly
        ? { read: true, readImage: true, write: false, edit: false, applyPatch: false }
        : { read: true, readImage: true, write: true, edit: true, applyPatch: false },
    },
    { id: 'tool-fs-search', name: '@deepseek-ai/dsh-tool-fs-search', config: { sampleOverCapGlobResults: false } },
  ]
}

/** Shell rows: exactly one platform shell, mirroring the shipped standard preset. */
function shellRows() {
  return [
    {
      id: 'tool-bash',
      name: '@deepseek-ai/dsh-tool-bash',
      disabledJs: "process.platform === 'win32'",
    },
    {
      id: 'tool-pwsh',
      name: '@deepseek-ai/dsh-tool-pwsh',
      disabledJs: "process.platform !== 'win32'",
    },
    { id: 'tool-jobs', name: '@deepseek-ai/dsh-tool-jobs' },
  ]
}

/** Planning and question tools shared by every role that may talk to the human. */
function collabRows() {
  return [
    {
      id: 'tool-todo',
      name: '@deepseek-ai/dsh-tool-todo',
      config: { allowParallelInProgress: false },
    },
    { id: 'tool-ask-user', name: '@deepseek-ai/dsh-tool-ask-user' },
  ]
}

/** Compaction keeps long requirement sessions readable in every role. */
function compactionRows() {
  return [
    {
      id: 'compaction',
      name: 'cordis:group',
      group: true,
      isolate: { compaction: true, toolResultPruner: true },
      config: [
        { id: 'compaction-basic', name: '@deepseek-ai/dsh-compaction-basic' },
        { id: 'command-compact', name: '@deepseek-ai/dsh-command-compact' },
        {
          id: 'tool-result-pruner',
          name: '@deepseek-ai/dsh-compaction-tool-result-pruner',
          config: { thresholdChars: 8192, headChars: 4096, tailChars: 1024 },
        },
      ],
    },
  ]
}

/** Tail rows shared by every non-review capability profile. */
function tailRows() {
  return [...collabRows(), ...compactionRows()]
}

/** Delegation rows, only for the dispatch profile. */
function delegationRows() {
  return [
    {
      id: 'tool-subagent-control',
      name: '@deepseek-ai/dsh-tool-subagent-control',
      config: { interrupt: false },
    },
    {
      id: 'tool-subagent',
      name: '@deepseek-ai/dsh-tool-subagent',
      config: {
        provider: 'spawn',
        toolName: 'subagent',
        maxDepth: 1,
        allowedAgentPresets: DELEGABLE_PRESETS,
      },
    },
  ]
}

function profileRows(capability) {
  if (capability === 'dispatch') {
    return [...commonRows(), ...readOnlyRows({ readonly: true }), ...delegationRows(), ...tailRows()]
  }
  if (capability === 'author') {
    return [...commonRows(), ...readOnlyRows({ readonly: true }), ...tailRows()]
  }
  if (capability === 'review') {
    // Isolation is enforced by capability: no file, search, shell or question tools. The only
    // material a reviewer can obtain is the plugin's `req_review_input` delivery.
    return [
      { id: 'time-context', name: '@deepseek-ai/dsh-time-context' },
      {
        id: 'tool-todo',
        name: '@deepseek-ai/dsh-tool-todo',
        config: { allowParallelInProgress: false },
      },
      ...compactionRows(),
    ]
  }
  return [...commonRows(), ...readOnlyRows({ readonly: false }), ...shellRows(), ...tailRows()]
}

// --------------------------------------------------------------------------- YAML writer

const quote = (value) => `'${String(value).replace(/'/g, "''")}'`

/** Render one loader row (plugin entry) at the given indent. */
function renderRow(row, indent) {
  const pad = ' '.repeat(indent)
  const lines = [`${pad}- id: ${row.id}`, `${pad}  name: ${quote(row.name)}`]
  if (row.group) lines.push(`${pad}  group: true`)
  if (row.isolate) {
    lines.push(`${pad}  isolate:`)
    for (const [key, value] of Object.entries(row.isolate)) lines.push(`${pad}    ${key}: ${value}`)
  }
  if (row.disabledJs) lines.push(`${pad}  disabled: !!js ${row.disabledJs}`)
  if (row.config !== undefined) {
    lines.push(`${pad}  config:`)
    lines.push(...renderConfig(row.config, indent + 4))
  }
  return lines
}

/** Render a config mapping or a nested child row list. */
function renderConfig(value, indent) {
  const pad = ' '.repeat(indent)
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${pad}[]`]
    const lines = []
    for (const row of value) lines.push(...renderRow(row, indent))
    return lines
  }
  if (typeof value === 'string') return [`${pad}${quote(value)}`]
  const lines = []
  for (const [key, entry] of Object.entries(value)) {
    if (Array.isArray(entry)) {
      lines.push(`${pad}${key}: [${entry.join(', ')}]`)
    } else if (entry !== null && typeof entry === 'object') {
      lines.push(`${pad}${key}:`)
      for (const [subKey, subValue] of Object.entries(entry)) {
        lines.push(`${pad}  ${subKey}: ${typeof subValue === 'string' ? quote(subValue) : subValue}`)
      }
    } else {
      lines.push(`${pad}${key}: ${typeof entry === 'string' ? quote(entry) : entry}`)
    }
  }
  return lines
}

// --------------------------------------------------------------------------- document

const lines = [
  '# Requirement lifecycle bundle patch (generated by scripts/gen-patch.mjs from roles.js).',
  '#',
  '# One Host row installs the tool surface, `/req-*` commands, workflow banner and role personas.',
  '# One agent preset per role keeps role boundaries enforced by capability instead of prose:',
  '# the lead can read and delegate but cannot write files or run commands, reviewers are read-only,',
  '# and only developer/tester sessions can modify the checkout.',
  '#',
  '# Override any field in your profile patch by row id; a matching override replaces the whole',
  '# `config`, so restate the fields you keep.',
  '- insert:',
  `    - id: requirement-lifecycle`,
  `      name: ${quote(PACKAGE_NAME)}`,
  '      config:',
  '        enabled: true',
  '        autoDrive: true',
  '        maxAutoContinuations: 20',
  '        commandTimeoutMs: 1200000',
]

for (const entry of ROLES) {
  const rows = profileRows(entry.capability)
  lines.push(
    `    - id: preset-${entry.preset}`,
    `      name: '@deepseek-ai/dsh-agent-preset'`,
    '      config:',
    `        id: ${entry.preset}`,
    `        name: ${quote(entry.label)}`,
    `        description: ${quote(`${CAPABILITY_LABEL[entry.capability]}。`)}`,
    `        order: ${entry.order}`,
    '        plugins:',
  )
  for (const row of rows) lines.push(...renderRow(row, 10))
}

const target = path.join(ROOT, 'cordis.patch.yml')
const content = `${lines.join('\n')}\n`
if (process.argv.includes('--check')) {
  const current = existsSync(target) ? readFileSync(target, 'utf8') : ''
  if (current !== content) {
    console.error('cordis.patch.yml 漂移：与 roles.js 生成结果不一致。请运行 node scripts/gen-patch.mjs 并提交。')
    process.exit(1)
  }
  console.log(`cordis.patch.yml is up to date (${ROLES.length} presets)`)
} else {
  writeFileSync(target, content, 'utf8')
  console.log(`wrote cordis.patch.yml (${ROLES.length} presets)`)
}
