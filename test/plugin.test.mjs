// Host-integration tests: what the bundle registers, and when.
//
// These run the real `apply()` against a stub Cordis context that records registrations, so a
// regression in mounting, role mapping, commands or auto continuation fails without a Harness.
//
// The mounting rules under test:
// - the `req_*` tools, the `/req-*` commands and the two prompt sections live on one Agent's own
//   scope (`agent.ctx`) and only while that Agent runs a requirement preset;
// - a blank GUI session is created under the default preset and switched later, so a switch must
//   mount (and a switch away must unmount) immediately;
// - an Agent that exists before the plugin loads is mounted by `apply()` itself.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { apply, CONFIG_DEFAULTS } from '../index.js'
import {
  git as runGit,
  codeFingerprint,
  currentBranch,
  ensureGitWorkspace,
  hasHead,
  head,
  isGitRepo,
  isWorkingTreeClean,
} from '../lib/git.js'
import { canAdvance } from '../lib/gates.js'
import { commitRequirementDocs } from '../lib/docsync.js'
import { loadState } from '../lib/store.js'
import { TEMPLATES } from '../lib/constants.js'
import { ROLES, roleForPreset } from '../roles.js'
import { clarificationMd, feasibilityMd } from './fixtures.mjs'

/** TEMPORARY diagnostics file the plugin writes next to `index.js`; never committed. */
const RUNTIME_LOG = path.resolve(import.meta.dirname, '..', '.runtime.log')
after(() => {
  rmSync(RUNTIME_LOG, { force: true })
})

/** The `dsh.scope` context tag: one symbol shared by every Agent, one value per Agent. */
const SCOPE_SYMBOL = Symbol('dsh.scope')

/** Parsed contents of the temporary diagnostics file. */
function runtimeEvents() {
  return readFileSync(RUNTIME_LOG, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
}

const TOOL_COUNT = 30
const COMMAND_NAMES = [
  'req-new',
  'req-status',
  'req-next',
  'req-answer',
  'req-pause',
  'req-resume',
  'req-cr',
  'req-improvements',
  'req-improvement',
  'req-doctor',
]

/** A throwaway directory; mounting decisions never need a repository. */
function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), 'dsh-requirement-plugin-'))
}

function makeProject() {
  const dir = makeDir()
  // `stdio: 'ignore'`: git's output is unused, and some sandboxes deny a child process its pipes.
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
  git('init')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test User')
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }, null, 2))
  writeFileSync(path.join(dir, 'index.js'), 'export const answer = 42\n')
  git('add', '.')
  git('commit', '-m', 'base')
  return dir
}

/**
 * A stub Cordis context plus Agent factory that records everything the plugin registers.
 *
 * Registrations are keyed by Agent id (never by preset, since two Agents may share one preset and
 * cwd), and `selectPreset()` replays what the preset registry does on a blank-session switch:
 * recompose the Agent's scope, then emit `agent-preset/selected`.
 */
function makeHost() {
  const tools = new Map()
  const sections = new Map()
  const commands = new Map()
  const globalCommands = new Map()
  const composedPresets = new Map()
  const recordedPresets = new Map()
  const listeners = new Map()
  const disposers = []
  const agents = []
  const log = []
  const extendCalls = []
  const registryFlags = { hideGet: false }

  const ctx = {
    logger: {
      info: (message) => log.push(`info:${message}`),
      warn: (message) => log.push(`warn:${message}`),
    },
    effect(fn) {
      const dispose = fn()
      disposers.push(dispose)
      return dispose
    },
    on(event, handler) {
      const bucket = listeners.get(event) ?? []
      bucket.push(handler)
      listeners.set(event, bucket)
      return () => {}
    },
    get(name) {
      if (name === 'agents') {
        return {
          // `hideGet` models a registry whose `get()` misses even though `list()` knows the Agent.
          get: (id) => (registryFlags.hideGet ? undefined : agents.find((agent) => agent.id === id)),
          list: () => [...agents],
        }
      }
      return undefined
    },
    /**
     * Model the real `ctx.extend({ [kScope]: agent })}` carrier: services resolve through this
     * plugin-side context, and `commands.register()` lands in the scope named by the copied tag.
     */
    extend(meta = {}) {
      extendCalls.push(meta)
      const tag = meta[SCOPE_SYMBOL]
      const target = agents.find((candidate) => candidate === tag || candidate.id === tag)
      return {
        commands: {
          register(definition) {
            assert.ok(target, 'the carrier must copy a tag that resolves to a known Agent')
            if (target.throwOnCommands) throw new Error('stub: command registry refuses this definition')
            const list = commands.get(target.id)
            list.push(definition)
            return () => remove(list, definition)
          },
        },
      }
    },
    commands: {
      // A global registration would make `/req-*` visible in every preset; the case below asserts
      // this stays empty, so a regression to global mounting fails loudly.
      register(definition) {
        globalCommands.set(definition.name, definition)
        return () => globalCommands.delete(definition.name)
      },
    },
  }

  const remove = (list, item) => {
    const index = list.indexOf(item)
    if (index >= 0) list.splice(index, 1)
  }

  /** `null` means "this source cannot answer" (undefined), not "no opinion". */
  const explicit = (value, fallback) => (value === null ? undefined : value === undefined ? fallback : value)

  function createAgent({
    preset,
    cwd,
    status = 'idle',
    broken = false,
    throwOnCommands = false,
    omitScopeTag = false,
    composedPreset,
    sessionPreset,
    headerPreset,
  }) {
    const id = `session-${agents.length + 1}`
    const header = { cwd, agentPreset: explicit(headerPreset, preset) }
    // The live composition (`composedPreset`) and the `agentPreset` projection (`presetForSession`).
    composedPresets.set(id, explicit(composedPreset, preset))
    recordedPresets.set(id, explicit(sessionPreset, preset))
    const agentTools = []
    const agentSections = []
    const agentCommands = []
    const followups = []
    const steers = []
    const scoped = {
      get(name) {
        if (name === 'agentPresets') {
          return {
            composedPreset: () => composedPresets.get(id),
            presetForSession: (session) => recordedPresets.get(session?.id ?? id),
          }
        }
        return undefined
      },
      systemPrompt: {
        section(definition) {
          agentSections.push(definition)
          return () => remove(agentSections, definition)
        },
      },
      tools: {
        register(definition) {
          if (broken) throw new Error('stub: this Agent scope cannot register tools')
          agentTools.push(definition)
          return () => remove(agentTools, definition)
        },
      },
      // Reproduce the production failure: no fiber on an Agent's ancestor chain provides
      // `commands`, so Cordis throws on this property access. It exists to make a regression to
      // `agent.ctx.commands` fail loudly instead of silently degrading.
      get commands() {
        throw new Error('cannot get property "commands" without inject')
      },
    }
    // A Harness Agent is identified by its Session id, so both identities match here too.
    const agent = {
      id,
      status,
      inbox: { nextTurn: [], nextStep: [] },
      session: { id, header },
      ctx: scoped,
      throwOnCommands,
      followups,
      steers,
      followup(message) {
        followups.push(message)
      },
      steer(message) {
        steers.push(message)
      },
    }
    // The Agent's scope tag lives as an own symbol on its context, exactly like `createScope()`.
    if (!omitScopeTag) {
      Object.defineProperty(scoped, SCOPE_SYMBOL, { value: agent, enumerable: false, configurable: true })
    }
    agents.push(agent)
    tools.set(id, agentTools)
    sections.set(id, agentSections)
    commands.set(id, agentCommands)
    for (const handler of listeners.get('agent/created') ?? []) handler({ agent })
    return agent
  }

  /** Replay one blank-session preset switch: recompose the scope, then append the selection. */
  function selectPreset(agent, preset) {
    // DSH freezes the creation header; the composed preset (and the appended event) is the live
    // truth a plugin reads. Keep both in step so `presetOf()` and the event agree.
    agent.session.header.agentPreset = preset
    composedPresets.set(agent.id, preset)
    recordedPresets.set(agent.id, preset)
    for (const handler of listeners.get('agent-preset/selected') ?? []) handler(agent.id, preset)
  }

  /** Advance only the live composition, as a later `recompose()` would. */
  function setComposed(agent, preset) {
    composedPresets.set(agent.id, preset)
  }

  return {
    ctx,
    log,
    globalCommands,
    createAgent,
    selectPreset,
    setComposed,
    hideRegistryGet(value = true) {
      registryFlags.hideGet = value
    },
    scopedTools: (agent) => tools.get(agent.id),
    scopedSections: (agent) => sections.get(agent.id),
    scopedCommands: (agent) => commands.get(agent.id),
    extendCalls,
    disposers,
    emit(event, ...args) {
      for (const handler of listeners.get(event) ?? []) handler(...args)
    },
    /** Execute one registered tool as the given Agent. */
    async callTool(agent, toolName, args = {}) {
      const definition = (tools.get(agent.id) ?? []).find((entry) => entry.name === toolName)
      assert.ok(definition, `${toolName} is not registered for this Agent`)
      return definition.execute(args, { agent })
    },
  }
}

function bootstrap(overrides = {}) {
  const host = makeHost()
  apply(host.ctx, { ...CONFIG_DEFAULTS, bannerCacheMs: 0, ...overrides })
  return host
}

/** A throwaway directory that is not a git repository yet. */
function makeNonGitDir() {
  return mkdtempSync(path.join(os.tmpdir(), 'dsh-requirement-nogit-'))
}

/** The last `requirement.configured` event of one requirement. */
function configuredEvent(controlDir, id) {
  return readFileSync(path.join(controlDir, '.requirements', id, 'events.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((event) => event.action === 'requirement.configured')
    .at(-1)
}

// --------------------------------------------------------------------------- mount diagnostics

test('commands are registered through a plugin-side carrier carrying the Agent scope tag', () => {
  const host = bootstrap()
  const agent = host.createAgent({ preset: 'requirement-lead', cwd: makeDir() })

  // Reading `agent.ctx.commands` would throw in this stub (as it does in the real Harness), so both
  // assertions below only hold if the plugin went through the carrier.
  assert.equal(host.scopedTools(agent).length, TOOL_COUNT)
  assert.equal(host.scopedCommands(agent).length, COMMAND_NAMES.length, 'all ten /req-* commands are mounted')
  assert.ok(
    host.extendCalls.some((meta) => meta[SCOPE_SYMBOL] === agent),
    'the carrier must copy this Agent as its scope tag',
  )
})

test('an Agent scope that exposes no scope tag loses only the commands', () => {
  const host = bootstrap()
  const agent = host.createAgent({ preset: 'requirement-lead', cwd: makeDir(), omitScopeTag: true })

  assert.equal(host.scopedTools(agent).length, TOOL_COUNT, 'tools never depend on the scope tag')
  assert.equal(host.scopedSections(agent).length, 2)
  assert.equal(host.scopedCommands(agent).length, 0, 'commands degrade to nothing')

  const events = runtimeEvents()
  const start = events.filter((entry) => entry.event === 'mount.start').at(-1)
  assert.equal(start.id, agent.id)
  assert.equal(start.scopeTag, false, 'mount.start must report the missing scope tag')
  assert.equal(start.hasTools, true)
  const fail = events.filter((entry) => entry.event === 'mount.commands.fail').at(-1)
  assert.ok(fail, `expected a command degradation record: ${events.map((entry) => entry.event).join(',')}`)
  assert.match(String(fail.error), /dsh\.scope/)
  assert.ok(String(fail.error).length <= 300, 'the symbol dump is truncated')

  rmSync(RUNTIME_LOG, { force: true })
})

test('a rejected command registration never takes the tool surface down', () => {
  const host = bootstrap()
  const agent = host.createAgent({ preset: 'requirement-lead', cwd: makeDir(), throwOnCommands: true })

  assert.equal(
    host.scopedTools(agent).length,
    TOOL_COUNT,
    'commands are a downgrade: the 22 req_* tools must stay mounted',
  )
  assert.equal(host.scopedSections(agent).length, 2, 'the prompt sections stay mounted too')
  assert.equal(host.scopedCommands(agent).length, 0, 'no command registration survives the refusal')
  assert.ok(
    host.log.some((line) => line.startsWith('warn:') && line.includes('命令')),
    `expected a command-degradation warning: ${host.log.join(' | ')}`,
  )
})

test('mounting accepts the recorded preset when the live composition cannot answer', () => {
  const host = bootstrap()
  const agent = host.createAgent({
    preset: 'standard',
    cwd: makeDir(),
    composedPreset: null,
    sessionPreset: 'requirement-lead',
  })

  assert.equal(host.scopedTools(agent).length, TOOL_COUNT, 'the agentPreset projection is a valid source')
  assert.equal(host.scopedCommands(agent).length, COMMAND_NAMES.length)
})

test('agent/status mounts an Agent whose preset only becomes known after creation', () => {
  const host = bootstrap()
  const agent = host.createAgent({
    preset: 'standard',
    cwd: makeDir(),
    composedPreset: null,
    sessionPreset: null,
    headerPreset: null,
  })
  assert.equal(host.scopedTools(agent).length, 0, 'nothing mounts while no source names a requirement preset')

  host.setComposed(agent, 'requirement-lead')
  host.emit('agent/status', { agent, status: 'idle' })

  assert.equal(host.scopedTools(agent).length, TOOL_COUNT, 'the status safety net mounts the Agent')
  assert.equal(host.scopedCommands(agent).length, COMMAND_NAMES.length)
})

test('a preset selection finds the Agent through the registry list when get() misses', () => {
  const host = bootstrap()
  const agent = host.createAgent({ preset: 'standard', cwd: makeDir() })
  host.hideRegistryGet()

  host.selectPreset(agent, 'requirement-lead')

  assert.equal(host.scopedTools(agent).length, TOOL_COUNT, 'the list() fallback resolves the Agent')
  assert.equal(host.scopedCommands(agent).length, COMMAND_NAMES.length)
})

test('the temporary runtime log records the load and the mount', () => {
  const host = bootstrap()
  const agent = host.createAgent({ preset: 'requirement-lead', cwd: makeDir() })

  assert.ok(existsSync(RUNTIME_LOG), `expected ${RUNTIME_LOG}`)
  const events = runtimeEvents()
  const names = events.map((entry) => entry.event)

  assert.ok(names.includes('apply.start'), `apply.start is missing: ${names.join(',')}`)
  assert.ok(names.includes('apply.listeners'), `apply.listeners is missing: ${names.join(',')}`)
  assert.ok(names.includes('agent.created'), `agent.created is missing: ${names.join(',')}`)
  assert.ok(names.includes('mount.ok'), `mount.ok is missing: ${names.join(',')}`)
  assert.equal(host.scopedTools(agent).length, TOOL_COUNT)

  const mountOk = events.filter((entry) => entry.event === 'mount.ok').at(-1)
  assert.equal(mountOk.id, agent.id)
  assert.equal(mountOk.tools, TOOL_COUNT)
  assert.equal(mountOk.commands, COMMAND_NAMES.length, 'all ten commands registered through the carrier')
  assert.equal(mountOk.sections, 2)

  rmSync(RUNTIME_LOG, { force: true })
  assert.equal(existsSync(RUNTIME_LOG), false, 'the diagnostic artifact is not left behind')
})

// --------------------------------------------------------------------------- git workspace

test('req_create turns a non-git code directory into a git workspace', async () => {
  const host = bootstrap()
  const dir = makeNonGitDir()
  assert.equal(isGitRepo(dir), false, 'the fixture must start outside git')

  const lead = host.createAgent({ preset: 'requirement-lead', cwd: dir })
  const created = await host.callTool(lead, 'req_create', {
    description: '增加 add(a, b) 函数，输入两个数字返回和。',
    codeDir: dir,
    autoDrive: false,
  })
  const id = /REQ-\d{8}-\d{3}/.exec(created)?.[0]
  assert.ok(id, `expected a requirement id in: ${created}`)

  assert.equal(isGitRepo(dir), true, 'the code directory is now a git repository')
  assert.equal(hasHead(dir), true, 'the baseline commit gives HEAD a value')
  assert.match(created, /git 工作区：已初始化（基线提交 [0-9a-f]{12}）/)
  assert.match(created, /- 基线提交：\(开发入口创建分支时记录\)/, 'a normal requirement still records base at dev start')
  assert.equal(isWorkingTreeClean(dir), true, 'the baseline commit leaves a clean tree')

  const exclude = readFileSync(path.join(dir, '.git', 'info', 'exclude'), 'utf8')
  assert.match(exclude, /^node_modules\/$/m, 'node_modules/ is excluded through .git/info/exclude')
  assert.match(exclude, /^\.requirements\/$/m)
  assert.equal(loadState(dir, id).codeDir, path.resolve(dir))

  const event = configuredEvent(dir, id)
  assert.equal(event.detail.git.initialized, true)
  assert.match(String(event.detail.git.baselineCommit), /^[0-9a-f]{40}$/)
})

test('req_create completes an unborn repository with a baseline commit', async () => {
  const host = bootstrap()
  const dir = makeNonGitDir()
  runGit(dir, ['init'])
  writeFileSync(path.join(dir, 'README.md'), '# fixture\n')
  // A hand-maintained entry must survive and must not be duplicated by the workflow's own list.
  const excludePath = path.join(dir, '.git', 'info', 'exclude')
  writeFileSync(excludePath, '.requirements/\n', 'utf8')
  assert.equal(isGitRepo(dir), true)
  assert.equal(hasHead(dir), false, 'git init alone leaves HEAD unborn')

  const lead = host.createAgent({ preset: 'requirement-lead', cwd: dir })
  const created = await host.callTool(lead, 'req_create', {
    description: '增加 divide(a, b) 函数。',
    codeDir: dir,
    autoDrive: false,
  })

  assert.equal(hasHead(dir), true, 'the baseline commit resolves the unborn HEAD')
  assert.match(created, /git 工作区：已初始化（基线提交 [0-9a-f]{12}）/)
  assert.match(runGit(dir, ['log', '--oneline']).stdout, /chore: initialize git workspace/)
  assert.match(
    runGit(dir, ['show', '--stat', '--format=', 'HEAD']).stdout,
    /README\.md/,
    'files that existed before the first commit join the baseline commit',
  )

  const exclude = readFileSync(excludePath, 'utf8')
  assert.equal(
    exclude.split(/\r?\n/).filter((line) => line === '.requirements/').length,
    1,
    'an exclude line that is already there is not duplicated',
  )
  assert.match(exclude, /^node_modules\/$/m, 'the missing workflow entries are appended')
})

test('the baseline commit works without any configured git identity', () => {
  // A machine with no global `user.email` must still be initializable: the workflow supplies its own
  // identity through `-c`, and never writes the user's git config.
  const saved = {
    GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL,
    GIT_CONFIG_NOSYSTEM: process.env.GIT_CONFIG_NOSYSTEM,
  }
  const dir = makeNonGitDir()
  writeFileSync(path.join(dir, 'index.js'), 'export const answer = 42\n')
  process.env.GIT_CONFIG_GLOBAL = path.join(makeNonGitDir(), 'absent-global-gitconfig')
  process.env.GIT_CONFIG_NOSYSTEM = '1'
  try {
    assert.equal(runGit(dir, ['config', 'user.email'], true).stdout, '', 'no identity is configured')
    const info = ensureGitWorkspace(dir)
    assert.equal(info.initialized, true)
    assert.match(String(info.baselineCommit), /^[0-9a-f]{40}$/)
    assert.equal(runGit(dir, ['log', '-1', '--format=%ae']).stdout, 'requirement@dsh.local')
    assert.equal(runGit(dir, ['config', 'user.email'], true).stdout, '', 'the fallback does not persist globally')
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

test('a hotfix can start from a non-git code directory', async () => {
  const host = bootstrap()
  const dir = makeNonGitDir()
  writeFileSync(path.join(dir, 'index.js'), 'export const answer = 42\n')

  const lead = host.createAgent({ preset: 'requirement-lead', cwd: dir })
  const created = await host.callTool(lead, 'req_create', {
    description: '修复 answer 常量。',
    codeDir: dir,
    type: 'hotfix',
    autoDrive: false,
  })
  const id = /REQ-\d{8}-\d{3}/.exec(created)?.[0]
  assert.match(created, /git 工作区：已初始化/)
  assert.match(created, new RegExp(`- 分支：hotfix/${id}`))
  assert.equal(currentBranch(dir), `hotfix/${id}`, 'the hotfix branch is created after the baseline commit')
  assert.equal(loadState(dir, id).baseCommit, head(dir), 'base is the baseline commit the branch started from')
  assert.equal(isWorkingTreeClean(dir), true, 'a committed tree satisfies the hotfix preconditions')
})

test('req_create leaves an existing repository and its history untouched', async () => {
  const project = makeProject()
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  const before = runGit(project, ['log', '--oneline']).stdout

  const created = await host.callTool(lead, 'req_create', {
    description: '增加 multiply(a, b) 函数。',
    codeDir: project,
    autoDrive: false,
  })

  assert.equal(runGit(project, ['log', '--oneline']).stdout, before, 'no baseline commit is added')
  assert.equal(runGit(project, ['rev-list', '--count', 'HEAD']).stdout, '1')
  assert.match(created, /git 工作区：已有$/m)
  assert.doesNotMatch(created, /基线提交 [0-9a-f]{12}/)
  assert.doesNotMatch(
    readFileSync(path.join(project, '.git', 'info', 'exclude'), 'utf8'),
    /node_modules/,
    'an existing repository keeps its own exclude file',
  )
})

// --------------------------------------------------------------------------- simple mode

/** Create a requirement and (optionally) select simple mode with the lead. */
async function modeSetup(mode) {
  const project = makeProject()
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  const created = await host.callTool(lead, 'req_create', {
    description: '增加 minus(a, b) 函数，输入两个数字返回差。',
    codeDir: project,
    autoDrive: false,
  })
  const id = /REQ-\d{8}-\d{3}/.exec(created)?.[0]
  assert.ok(id, `expected a requirement id in: ${created}`)
  if (mode) await host.callTool(lead, 'req_mode', { action: 'set', mode })
  return { project, host, lead, id, created }
}

test('req_mode switches a fresh requirement into simple mode', async () => {
  const { project, host, lead, id, created } = await modeSetup()
  assert.match(created, /req_mode\(action="set"/, 'req_create asks the lead to collect the mode first')

  const text = await host.callTool(lead, 'req_mode', { action: 'set', mode: 'simple' })
  assert.match(text, /已选择简易模式/)
  const state = loadState(project, id)
  assert.equal(state.mode, 'simple')
  assert.equal(state.stage, 'simple_design')
  assert.ok(
    state.history.some(
      (entry) => entry.from === 'clarifying' && entry.to === 'simple_design' && entry.reason === 'simple mode selected',
    ),
    `expected a mode history entry: ${JSON.stringify(state.history)}`,
  )

  const brief = await host.callTool(lead, 'req_brief', { role: 'req-designer-p2' })
  assert.match(brief, /轻量/)
  assert.match(brief, /200 行/)
  assert.match(brief, /SM-0[1-7]/)
  assert.match(brief, /执行模式：简易/)
})

test('req_mode keeps standard mode at clarifying and is idempotent', async () => {
  const { project, host, lead, id } = await modeSetup()
  const first = await host.callTool(lead, 'req_mode', { action: 'set', mode: 'standard' })
  assert.match(first, /使用标准模式/)
  const second = await host.callTool(lead, 'req_mode', { action: 'set', mode: 'standard' })
  assert.match(second, /使用标准模式/)

  const state = loadState(project, id)
  assert.equal(state.mode ?? 'standard', 'standard', 'standard is the effective mode')
  assert.equal(state.stage, 'clarifying', 'standard mode keeps the original workflow')
  assert.equal(state.history.filter((entry) => entry.reason === 'simple mode selected').length, 0)
})

test('req_mode rejects invalid callers, invalid modes and frozen modes', async () => {
  const { project, host, lead, id } = await modeSetup()
  const developer = host.createAgent({ preset: 'requirement-developer', cwd: project })
  await assert.rejects(
    () => host.callTool(developer, 'req_mode', { action: 'set', mode: 'simple' }),
    /只允许/,
  )
  await assert.rejects(() => host.callTool(lead, 'req_mode', { action: 'set', mode: 'weird' }), /非法模式/)

  // AUD-11: an untouched `simple_design` may still fall back to standard (nothing was produced yet).
  await host.callTool(lead, 'req_mode', { action: 'set', mode: 'simple' })
  const fallback = await host.callTool(lead, 'req_mode', { action: 'set', mode: 'standard' })
  assert.match(fallback, /已回退到标准模式/)
  const reverted = loadState(project, id)
  assert.equal(reverted.mode, 'standard', 'an empty simple_design can revert to standard')
  assert.equal(reverted.stage, 'clarifying', 'the fallback reopens the clarification stage')

  // Once the merged design exists the mode is frozen: fallback is refused with an explanation.
  await host.callTool(lead, 'req_mode', { action: 'set', mode: 'simple' })
  await seedTech(host, project, lead, id)
  const designer = host.createAgent({ preset: 'requirement-designer-p2', cwd: project })
  await host.callTool(designer, 'req_artifact', {
    requirementId: id,
    kind: 'simple-design',
    content: TEMPLATES['simple-design'],
  })
  await assert.rejects(
    () => host.callTool(lead, 'req_mode', { action: 'set', mode: 'standard' }),
    /已提交简易设计|不能中途切换/,
    'mode cannot change after the workflow started',
  )

  // Submitting the clarification artifact freezes the mode in standard mode too.
  const second = await modeSetup()
  const clarifier = second.host.createAgent({ preset: 'requirement-clarifier', cwd: second.project })
  await seedTech(second.host, second.project, second.lead, second.id)
  await second.host.callTool(clarifier, 'req_artifact', {
    requirementId: second.id,
    kind: 'clarification',
    content: clarificationMd,
  })
  await assert.rejects(
    () => second.host.callTool(second.lead, 'req_mode', { action: 'set', mode: 'simple' }),
    /已提交澄清件/,
  )
})

test('a simple design is delivered by the p2 designer and exported locally in docs/', async () => {
  const { project, host, lead, id } = await modeSetup('simple')
  await seedTech(host, project, lead, id)
  const designer = host.createAgent({ preset: 'requirement-designer-p2', cwd: project })
  const text = await host.callTool(designer, 'req_artifact', {
    requirementId: id,
    kind: 'simple-design',
    content: TEMPLATES['simple-design'],
  })
  assert.match(text, /已提交 simple-design/)
  assert.match(text, /需求文档已导出到本地/)

  const docsFile = path.join(project, 'docs', id, 'design-simple.md')
  assert.ok(existsSync(docsFile), 'the merged design is mirrored into the local copy')
  assert.equal(
    runGit(project, ['ls-files', `docs/${id}`]).stdout.trim(),
    '',
    'the local document mirror never enters git',
  )
  assert.doesNotMatch(
    runGit(project, ['log', '--oneline']).stdout,
    new RegExp(`docs\\(${id}\\)`),
    'no docs(<id>) commit is created',
  )
  assert.equal(loadState(project, id).artifacts['simple-design'].version, 1)

  const advanced = await host.callTool(lead, 'req_advance', {})
  assert.match(advanced, /simple_review/, 'the merged design advances to the unified review')
})

test('a change request in simple mode reopens the merged design stage', async () => {  const { project, host, lead, id } = await modeSetup('simple')
  await seedTech(host, project, lead, id)
  const designer = host.createAgent({ preset: 'requirement-designer-p2', cwd: project })
  await host.callTool(designer, 'req_artifact', {
    requirementId: id,
    kind: 'simple-design',
    content: TEMPLATES['simple-design'],
  })

  const opened = await host.callTool(lead, 'req_change', {
    action: 'open',
    description: '范围调整：输入改为两个数字字符串。',
    impact: 'scope',
  })
  assert.match(opened, /简易设计阶段/)
  const state = loadState(project, id)
  assert.equal(state.stage, 'simple_design', 'simple mode reopens the merged design, not clarifying')
  assert.equal(state.mode, 'simple', 'the execution mode is preserved across a change request')

  await assert.rejects(
    () => host.callTool(lead, 'req_change', { action: 'close' }),
    /简易评审尚未完成/,
    'closing a simple-mode change requires the unified review approval',
  )
})

test('the testing gate enforces NFR evidence from the merged simple design', () => {
  const project = makeProject()
  const id = 'REQ-20261201-001'
  const requirementDir = path.join(project, '.requirements', id)
  mkdirSync(requirementDir, { recursive: true })
  writeFileSync(path.join(requirementDir, 'design-simple.md'), TEMPLATES['simple-design'], 'utf8')
  writeFileSync(
    path.join(requirementDir, 'test-report.md'),
    [
      '# 测试报告',
      '',
      '## 1. 执行范围',
      '',
      '范围说明。',
      '',
      '## 4. NFR 验证结果',
      '| 指标 | 结果 | 证据 | 备注 |',
      '|---|---|---|---|',
      '| 响应时间 | 通过 | 无 | |',
      '',
      '## 5. 最终结论',
      'PASS',
    ].join('\n'),
    'utf8',
  )
  const now = new Date().toISOString()
  const state = {
    schemaVersion: 1,
    id,
    title: '简易模式测试',
    description: '简易模式测试',
    type: 'normal',
    mode: 'simple',
    proposer: 'user',
    controlDir: project,
    codeDir: project,
    branch: 'main',
    baseCommit: 'HEAD',
    createdAt: now,
    updatedAt: now,
    revision: 1,
    stage: 'testing',
    status: 'active',
    blockedOn: null,
    scope: { frozen: false, baselineRequirementIds: [] },
    feasibility: { conditions: [], confirmedByReviewer: false },
    artifacts: {
      'test-report': {
        kind: 'test-report',
        path: path.join(requirementDir, 'test-report.md'),
        sha256: '0',
        submittedAt: now,
        submittedBy: 'req-tester',
        version: 1,
      },
    },
    questions: [],
    reviews: [],
    defects: [],
    evidence: [],
    changes: [],
    escalations: [],
    config: { commands: {}, autoDetected: false },
    gaAnalysis: { status: 'pending', itemIds: [], attempts: 0 },
    autoDrive: {
      enabled: false,
      paused: false,
      continuations: 0,
      noProgressCount: 0,
      lastRevision: 0,
      lastStage: '',
    },
    history: [],
  }

  const check = canAdvance(state)
  assert.ok(
    check.blockers.some((item) => item.includes('ERR-NFR-') && /NFR|nfr/.test(item)),
    `expected the simple design's NFR indicators to drive the evidence check, got: ${check.blockers.join(' | ')}`,
  )
})

// --------------------------------------------------------------------------- document versioning

/** Create a requirement and hand back the lead/clarifier Agent pair plus its id. */
async function seedTech(host, project, lead, id) {
  const clarifier = host.createAgent({ preset: 'requirement-clarifier', cwd: project })
  await host.callTool(clarifier, 'req_question', {
    requirementId: id,
    action: 'add',
    questions: [
      {
        text: '预期编码技术栈是什么？',
        why: '技术栈必须由需求提出人确认',
        blocking: true,
        kind: 'tech-stack',
        options: [
          { optionId: 'OPT-A', label: 'Python 3.11 标准库', rationale: '沿用代码目录现有技术栈' },
          { optionId: 'OPT-B', label: 'Node.js 22', rationale: '备选运行时' },
        ],
        recommendedOptionId: 'OPT-A',
        recommendedReason: '沿用代码目录现有技术栈',
      },
    ],
  })
  await host.callTool(lead, 'req_question', {
    requirementId: id,
    action: 'answer',
    answers: [
      { questionId: 'Q-001', answer: 'Python 3.11 标准库', optionId: 'OPT-A', confirmedBy: '需求提出人' },
    ],
  })
  await host.callTool(lead, 'req_question', {
    requirementId: id,
    action: 'dispose',
    questionId: 'Q-001',
    disposition: 'incorporated',
    refs: ['REQ-001'],
  })
}

async function clarifierSetup() {
  const project = makeProject()
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  const created = await host.callTool(lead, 'req_create', {
    description: '增加 subtract(a, b) 函数，输入两个数字返回差。',
    codeDir: project,
    autoDrive: false,
  })
  const id = /REQ-\d{8}-\d{3}/.exec(created)?.[0]
  assert.ok(id, `expected a requirement id in: ${created}`)
  const clarifier = host.createAgent({ preset: 'requirement-clarifier', cwd: project })
  await seedTech(host, project, lead, id)
  return { project, host, lead, clarifier, id }
}

test('an artifact submission exports the documents locally without committing them', async () => {
  const { project, host, clarifier, id } = await clarifierSetup()
  const headBefore = head(project)

  const text = await host.callTool(clarifier, 'req_artifact', {
    requirementId: id,
    kind: 'clarification',
    content: clarificationMd,
  })
  assert.match(
    text,
    new RegExp(`- 需求文档已导出到本地 docs/${id}/（过程产物，不提交 git；事实源 \\.requirements/${id}/）`),
  )
  assert.equal(head(project), headBefore, 'submitting an artifact creates no git commit')

  const docsDir = path.join(project, 'docs', id)
  assert.ok(existsSync(path.join(docsDir, 'clarification.md')), 'the clarification document is mirrored')
  assert.ok(existsSync(path.join(docsDir, 'README.md')), 'the local copy carries an index')
  assert.match(readFileSync(path.join(docsDir, 'README.md'), 'utf8'), new RegExp(`docs/${id}/`))
  assert.ok(!existsSync(path.join(docsDir, 'state.json')), 'state.json is run state, never a document')
  assert.ok(!existsSync(path.join(docsDir, 'events.jsonl')), 'the event log is not a document')
  assert.ok(!existsSync(path.join(docsDir, 'evidence')), 'evidence logs are not documents')

  assert.equal(
    runGit(project, ['ls-files', `docs/${id}`]).stdout.trim(),
    '',
    'process document copies are never tracked',
  )
  assert.equal(
    runGit(project, ['ls-files', '.requirements']).stdout.trim(),
    '',
    'workflow state is never tracked',
  )
  assert.doesNotMatch(
    runGit(project, ['log', '--oneline']).stdout,
    new RegExp(`docs\\(${id}\\)`),
    'no docs(<id>) commit is created',
  )
  assert.equal(isWorkingTreeClean(project), true, 'local process artifacts do not dirty the worktree')
})

test('document exports never create commits and never move the code fingerprint', async () => {
  const { project, host, clarifier, id } = await clarifierSetup()
  await host.callTool(clarifier, 'req_artifact', {
    requirementId: id,
    kind: 'clarification',
    content: clarificationMd,
  })
  const fingerprintBefore = codeFingerprint(project)
  const headBefore = head(project)

  // A second document export: feasibility is another artifact, exported locally only.
  const text = await host.callTool(clarifier, 'req_artifact', {
    requirementId: id,
    kind: 'feasibility',
    content: feasibilityMd,
  })
  assert.match(text, /需求文档已导出到本地/)

  assert.equal(head(project), headBefore, 'document exports do not move HEAD')
  assert.equal(
    codeFingerprint(project),
    fingerprintBefore,
    'document exports must not change the code fingerprint (head, diff or dirty state)',
  )
})

test('the local copy masks complete API keys while the fact source keeps them', async () => {
  const project = makeProject()
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  const fakeKey = `sk-${'0123456789abcdef'.repeat(2)}` // sk- + 32 key characters, not a real key
  const created = await host.callTool(lead, 'req_create', {
    description: `增加 subtract(a, b) 函数。测试密钥：${fakeKey}`,
    codeDir: project,
    autoDrive: false,
  })
  const id = /REQ-\d{8}-\d{3}/.exec(created)?.[0]

  // The fact source is the audit trail: it keeps the original text untouched.
  const factSource = readFileSync(path.join(project, '.requirements', id, 'requirement.md'), 'utf8')
  assert.match(factSource, new RegExp(fakeKey))

  const clarifier = host.createAgent({ preset: 'requirement-clarifier', cwd: project })
  await seedTech(host, project, lead, id)
  const text = await host.callTool(clarifier, 'req_artifact', {
    requirementId: id,
    kind: 'clarification',
    content: clarificationMd,
  })
  assert.match(text, /需求文档已导出到本地/)

  const exported = readFileSync(path.join(project, 'docs', id, 'requirement.md'), 'utf8')
  assert.match(exported, /sk-\*\*\*\*/, 'the local copy carries the masked form')
  assert.doesNotMatch(exported, new RegExp(fakeKey), 'the complete key never enters the exported copy')
  assert.equal(
    runGit(project, ['ls-files', `docs/${id}`]).stdout.trim(),
    '',
    'no exported file is tracked in git',
  )
  assert.equal(
    runGit(project, ['log', '--all', '--oneline', '--', `docs/${id}`]).stdout.trim(),
    '',
    'no exported file enters git history',
  )
})

test('a repository that ignores docs keeps working; docs are never committed', async () => {
  const project = makeProject()
  writeFileSync(path.join(project, '.gitignore'), 'docs/\n', 'utf8')

  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  const created = await host.callTool(lead, 'req_create', {
    description: '增加 subtract(a, b) 函数。',
    codeDir: project,
    autoDrive: false,
  })
  const id = /REQ-\d{8}-\d{3}/.exec(created)?.[0]
  const clarifier = host.createAgent({ preset: 'requirement-clarifier', cwd: project })
  await seedTech(host, project, lead, id)

  const text = await host.callTool(clarifier, 'req_artifact', {
    requirementId: id,
    kind: 'clarification',
    content: clarificationMd,
  })
  assert.match(text, /- 需求文档已导出到本地 docs\//)
  assert.equal(runGit(project, ['ls-files', `docs/${id}`]).stdout.trim(), '', 'nothing is committed')
  assert.ok(
    existsSync(path.join(project, 'docs', id, 'clarification.md')),
    'the mirror is still written on disk even when the repository ignores it',
  )
  assert.equal(loadState(project, id).artifacts.clarification.kind, 'clarification', 'the requirement still works')

  // docs/REQ-* are process artifacts: there is no opt-in commit path, even if a caller passes the
  // removed allowCommit option. The local export above stays on disk and no commit is created.
  const outcome = commitRequirementDocs(loadState(project, id))
  assert.equal(outcome.skipped, true)
  assert.match(outcome.warning, /过程产物/)
  const before = runGit(project, ['rev-parse', 'HEAD']).stdout.trim()
  const legacy = commitRequirementDocs(loadState(project, id), 'clarification v1', { allowCommit: true })
  assert.equal(legacy.skipped, true)
  assert.equal(runGit(project, ['rev-parse', 'HEAD']).stdout.trim(), before, 'no docs commit is created')
  assert.equal(runGit(project, ['ls-files', `docs/${id}`]).stdout.trim(), '', 'docs never enter git')
})

test('mounts tools, sections and commands only on requirement presets', () => {
  const host = bootstrap()
  const standard = host.createAgent({ preset: 'standard', cwd: makeDir() })
  assert.equal(host.scopedTools(standard).length, 0, 'a non-requirement preset must stay untouched')
  assert.equal(host.scopedCommands(standard).length, 0, 'no /req-* command may leak into another preset')
  assert.equal(host.scopedSections(standard).length, 0)

  const developer = host.createAgent({ preset: 'requirement-developer', cwd: makeDir() })
  const names = host.scopedTools(developer).map((entry) => entry.name).sort()
  assert.equal(names.length, TOOL_COUNT)
  assert.deepEqual(names.slice(0, 3), ['req_advance', 'req_artifact', 'req_brief'])
  assert.ok(names.includes('req_review_input'), 'reviewers get the plugin-delivered material tool')
  assert.ok(names.includes('req_mode'), 'the execution-mode tool is part of the surface')

  const sectionNames = host.scopedSections(developer).map((entry) => entry.name)
  assert.deepEqual(sectionNames, ['requirement:role', 'requirement:workflow'])
  for (const section of host.scopedSections(developer)) {
    assert.equal(typeof section.text, 'function', 'sections are evaluated lazily')
  }
})

test('registers the /req-* command surface per Agent, never globally', () => {
  const host = bootstrap()
  assert.equal(host.globalCommands.size, 0, 'a global command would follow every preset')

  const lead = host.createAgent({ preset: 'requirement-lead', cwd: makeDir() })
  assert.deepEqual(
    host.scopedCommands(lead)
      .map((command) => command.name)
      .sort(),
    [...COMMAND_NAMES].sort(),
  )

  const standard = host.createAgent({ preset: 'standard', cwd: makeDir() })
  assert.equal(host.scopedCommands(standard).length, 0)
  assert.equal(host.globalCommands.size, 0)
})

test('the surface follows a blank session that switches preset', () => {
  const host = bootstrap()
  const agent = host.createAgent({ preset: 'standard', cwd: makeDir() })
  assert.equal(host.scopedTools(agent).length, 0)
  assert.equal(host.scopedCommands(agent).length, 0)

  host.selectPreset(agent, 'requirement-lead')
  assert.equal(host.scopedTools(agent).length, TOOL_COUNT, 'the switched session gets the tool surface')
  assert.equal(host.scopedCommands(agent).length, COMMAND_NAMES.length)
  assert.equal(host.scopedSections(agent).length, 2)
  assert.match(
    host.scopedSections(agent).find((section) => section.name === 'requirement:role').text(),
    /需求全流程主控/,
  )

  host.selectPreset(agent, 'standard')
  assert.equal(host.scopedTools(agent).length, 0, 'leaving the preset disposes the tool definitions')
  assert.equal(host.scopedCommands(agent).length, 0, 'leaving the preset disposes the commands too')
  assert.equal(host.scopedSections(agent).length, 0)
  assert.equal(
    host.scopedTools(agent).find((entry) => entry.name === 'req_create'),
    undefined,
    'a disposed tool no longer resolves for this Agent',
  )
})

test('switching between requirement roles rebuilds the role-bound sections', () => {
  const host = bootstrap()
  const agent = host.createAgent({ preset: 'requirement-lead', cwd: makeDir() })
  host.selectPreset(agent, 'requirement-developer')
  assert.equal(host.scopedTools(agent).length, TOOL_COUNT, 'a rebuild must not duplicate registrations')
  assert.equal(host.scopedCommands(agent).length, COMMAND_NAMES.length)
  assert.equal(host.scopedSections(agent).length, 2, 'exactly one persona and one banner section')
  assert.match(
    host.scopedSections(agent).find((section) => section.name === 'requirement:role').text(),
    /你是开发/,
    'the persona closure follows the new role',
  )
})

test('an Agent that exists before the plugin loads is mounted by apply()', () => {
  const host = makeHost()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: makeDir() })
  const standard = host.createAgent({ preset: 'standard', cwd: makeDir() })
  assert.equal(host.scopedTools(lead).length, 0, 'nothing is mounted before apply()')

  apply(host.ctx, { ...CONFIG_DEFAULTS, bannerCacheMs: 0 })
  assert.equal(host.scopedTools(lead).length, TOOL_COUNT)
  assert.equal(host.scopedCommands(lead).length, COMMAND_NAMES.length)
  assert.equal(host.scopedTools(standard).length, 0)
  assert.equal(host.scopedCommands(standard).length, 0)
})

test('one Agent failing to mount does not keep the others unmounted', () => {
  const host = makeHost()
  const broken = host.createAgent({ preset: 'requirement-lead', cwd: makeDir(), broken: true })
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: makeDir() })

  apply(host.ctx, { ...CONFIG_DEFAULTS, bannerCacheMs: 0 })
  assert.equal(host.scopedTools(broken).length, 0)
  assert.equal(host.scopedCommands(broken).length, 0)
  assert.equal(host.scopedTools(lead).length, TOOL_COUNT)
  assert.ok(
    host.log.some((line) => line.startsWith('warn:') && line.includes(broken.id)),
    `expected a warning naming ${broken.id}: ${host.log.join(' | ')}`,
  )
})

test('a disposed Agent unmounts its surface', () => {
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: makeDir() })
  assert.equal(host.scopedTools(lead).length, TOOL_COUNT)
  host.emit('agent/disposed', { agent: lead })
  assert.equal(host.scopedTools(lead).length, 0)
  assert.equal(host.scopedCommands(lead).length, 0)
  assert.equal(host.scopedSections(lead).length, 0)
})

test('every role preset maps to its own role and no other', () => {
  for (const entry of ROLES) {
    assert.equal(roleForPreset(entry.preset), entry.role)
  }
  assert.equal(roleForPreset('standard'), null, 'unknown presets fail closed (no lead mapping)')
  assert.equal(roleForPreset(undefined), null)
  assert.equal(roleForPreset('standard', { leadPresets: ['standard'] }), 'req-lead')
})

test('role identity comes from the preset, not from arguments', async () => {
  const project = makeProject()
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  const clarifier = host.createAgent({ preset: 'requirement-clarifier', cwd: project })
  const developer = host.createAgent({ preset: 'requirement-developer', cwd: project })

  const created = await host.callTool(lead, 'req_create', {
    description: '增加 multiply(a, b) 函数，输入两个数字返回乘积。',
    codeDir: project,
    autoDrive: false,
  })
  const id = /REQ-\d{8}-\d{3}/.exec(created)?.[0]
  assert.ok(id, `expected a requirement id in: ${created}`)

  // The dispatcher may read the brief but must not author the clarification artifact.
  await assert.rejects(
    () => host.callTool(lead, 'req_artifact', { requirementId: id, kind: 'clarification', content: '# x' }),
    /只允许|不能提交/,
  )
  await assert.rejects(
    () => host.callTool(developer, 'req_artifact', { requirementId: id, kind: 'clarification', content: '# x' }),
    /只允许|不能提交/,
  )

  // The clarifier is accepted by the role gate and fails only on content validation.
  await assert.rejects(
    () => host.callTool(clarifier, 'req_artifact', { requirementId: id, kind: 'clarification', content: '# x' }),
    /澄清|REQ-001|功能需求/,
  )
})

test('req_status and req_doctor answer without a model round trip', async () => {
  const project = makeProject()
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  const created = await host.callTool(lead, 'req_create', {
    description: '增加 subtract(a, b) 函数。',
    codeDir: project,
    autoDrive: false,
  })
  const id = /REQ-\d{8}-\d{3}/.exec(created)?.[0]

  const status = await host.callTool(lead, 'req_status', {})
  assert.match(status, new RegExp(id))
  assert.match(status, /clarifying/)

  const doctor = await host.callTool(lead, 'req_doctor', {})
  assert.match(doctor, /当前角色：需求全流程主控/)
  assert.match(doctor, /Agent preset：requirement-lead ✓/)

  // The command plane serves the same state as plain UI text.
  const statusCommand = host.scopedCommands(lead).find((command) => command.name === 'req-status')
  assert.ok(statusCommand, 'req-status is mounted for this Agent')
  const result = await statusCommand.handler({ agent: lead, rawInput: '' })
  assert.equal(result.kind, 'success')
  assert.match(result.text, new RegExp(id))
})

test('the brief tells the dispatcher which preset owns the role', async () => {
  const project = makeProject()
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  await host.callTool(lead, 'req_create', {
    description: '增加 multiply(a, b) 函数。',
    codeDir: project,
    autoDrive: false,
  })
  const brief = await host.callTool(lead, 'req_brief', { role: 'req-developer' })
  assert.match(brief, /agent_preset：`requirement-developer`/)
  assert.match(brief, /subagent\(/)

  // A reviewer's brief must forbid the lead from supplying extra material of its own.
  const reviewBrief = await host.callTool(lead, 'req_brief', { role: 'req-code-reviewer' })
  assert.match(reviewBrief, /agent_preset：`requirement-code-reviewer`/)
  assert.match(reviewBrief, /评审隔离（必须遵守）/)
  assert.match(reviewBrief, /不要加入你的推理、作者自述/)
})

test('the reviewer persona declares the material boundary', () => {
  const host = bootstrap()
  const reviewer = host.createAgent({ preset: 'requirement-quality-reviewer', cwd: makeDir() })
  const role = host.scopedSections(reviewer).find((section) => section.name === 'requirement:role')
  assert.match(role.text(), /材料边界（硬约束）/)
  assert.match(role.text(), /req_review_input/)
  assert.match(
    host.scopedSections(reviewer).find((section) => section.name === 'requirement:workflow').text({ agent: reviewer }),
    /没有在途需求/,
  )
})

test('auto continuation follows up an idle lead and pauses when progress stalls', async () => {
  const project = makeProject()
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  const created = await host.callTool(lead, 'req_create', {
    description: '增加 multiply(a, b) 函数。',
    codeDir: project,
  })
  const id = /REQ-\d{8}-\d{3}/.exec(created)?.[0]
  assert.equal(lead.followups.length, 0)

  // Redemption is asynchronous (it takes the state lock), so let the microtask queue drain.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 25))
  const completeTurn = async () => {
    host.emit('session/event', lead.session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
    host.emit('agent/status', { agent: lead, status: 'idle' })
    await settle()
  }

  await completeTurn()
  assert.equal(lead.followups.length, 1)
  assert.match(lead.followups[0].content[0].text, new RegExp(`继续执行需求 ${id}`))
  assert.equal(lead.followups[0].source.kind, 'requirement')

  await completeTurn()
  assert.equal(lead.followups.length, 2, 'one stalled round continues')
  await completeTurn()
  assert.equal(lead.followups.length, 3, 'the paused notice is delivered once')
  assert.match(lead.followups[2].content[0].text, /已暂停/)
  assert.equal(loadState(project, id).autoDrive.paused, true)

  await completeTurn()
  assert.equal(lead.followups.length, 3, 'a paused requirement never continues itself')
})

test('unknown presets never mount or receive lead permissions (fail-closed); leadPresets opts in', () => {
  const host = makeHost()
  apply(host.ctx, {
    ...CONFIG_DEFAULTS,
    bannerCacheMs: 0,
    mountAllSessions: true,
    leadPresets: ['custom-main'],
  })
  const unknown = host.createAgent({ preset: 'some-unknown-preset', cwd: makeDir() })
  assert.equal(host.scopedTools(unknown).length, 0, 'mountAllSessions must not grant unknown presets the tool surface')
  const custom = host.createAgent({ preset: 'custom-main', cwd: makeDir() })
  assert.equal(host.scopedTools(custom).length, TOOL_COUNT, 'explicit leadPresets mounts as lead')
  assert.match(
    host.scopedSections(custom).find((section) => section.name === 'requirement:role').text(),
    /需求全流程主控/,
  )
})

test('stage continuation budget pauses with a visible reason and resets after resume', async () => {
  const project = makeProject()
  const host = bootstrap({ maxStageAutoContinuations: 2, maxNoProgressContinuations: 99, maxAutoContinuations: 20 })
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  const created = await host.callTool(lead, 'req_create', {
    description: '增加 multiply(a, b) 函数。',
    codeDir: project,
  })
  const id = /REQ-\d{8}-\d{3}/.exec(created)?.[0]
  assert.ok(id)
  const settle = () => new Promise((resolve) => setTimeout(resolve, 25))
  const completeTurn = async () => {
    host.emit('session/event', lead.session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
    host.emit('agent/status', { agent: lead, status: 'idle' })
    await settle()
  }
  await completeTurn()
  await completeTurn()
  await completeTurn()
  const state = loadState(project, id)
  assert.equal(state.autoDrive.paused, true)
  assert.equal(state.autoDrive.pauseReason, 'stage-budget')
  assert.ok(lead.followups.some((item) => /阶段预算/.test(item.content[0].text)))
})

test('an interrupted turn never auto-continues', async () => {
  const project = makeProject()
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  await host.callTool(lead, 'req_create', { description: '增加 multiply(a, b) 函数。', codeDir: project })
  host.emit('session/event', lead.session, {
    type: 'turn/end',
    data: { turn: 1, reason: { kind: 'aborted', reason: { kind: 'user' } } },
  })
  host.emit('agent/status', { agent: lead, status: 'idle' })
  await new Promise((resolve) => setTimeout(resolve, 25))
  assert.equal(lead.followups.length, 0)
})

test('worker sessions never drive the requirement', async () => {
  const project = makeProject()
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  const developer = host.createAgent({ preset: 'requirement-developer', cwd: project })
  await host.callTool(lead, 'req_create', { description: '增加 multiply(a, b) 函数。', codeDir: project })
  host.emit('session/event', developer.session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
  host.emit('agent/status', { agent: developer, status: 'idle' })
  assert.equal(developer.followups.length, 0)
  assert.equal(lead.followups.length, 0)
})

test('the workflow section reports the live stage and no state when idle', () => {
  const project = makeProject()
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  const workflow = () =>
    host.scopedSections(lead).find((entry) => entry.name === 'requirement:workflow').text({ agent: lead })
  assert.match(workflow(), /没有在途需求/)

  return host
    .callTool(lead, 'req_create', { description: '增加 multiply(a, b) 函数。', codeDir: project, autoDrive: false })
    .then((created) => {
      const id = /REQ-\d{8}-\d{3}/.exec(created)?.[0]
      const text = workflow()
      assert.match(text, new RegExp(id))
      assert.match(text, /阶段：clarifying（需求澄清）/)
      assert.match(text, /你当前的角色：需求全流程主控/)
    })
})

test('auto continuation shares the state lock with tool mutations (no lost update)', async () => {
  const project = makeProject()
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  const created = await host.callTool(lead, 'req_create', {
    description: '并发续跑更新。',
    codeDir: project,
  })
  const id = /REQ-\d{8}-\d{3}/.exec(created)?.[0]
  host.emit('session/event', lead.session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
  host.emit('agent/status', { agent: lead, status: 'idle' })
  // A tool mutation racing the async auto continuation must not lose either update.
  await host.callTool(lead, 'req_config', {
    requirementId: id,
    commands: {
      build: 'echo ok',
      unit: 'echo ok',
      functional: 'echo ok',
    },
  })
  await new Promise((resolve) => setTimeout(resolve, 60))
  const state = loadState(project, id)
  assert.equal(state.autoDrive.continuations, 1, 'auto-drive update must survive')
  assert.equal(state.config.commands.build, 'echo ok', 'tool mutation must survive')
  assert.ok(state.revision >= 2, 'both mutations bump the revision through the unified lock')
  const events = readFileSync(path.join(project, '.requirements', id, 'events.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.ok(events.some((event) => event.action === 'autodrive.continue'))
  assert.ok(events.some((event) => event.action === 'config.commands'))
  assert.equal(lead.followups.length, 1)
})

test('the workflow banner surfaces corrupted requirement directories (ERR-STORE-010)', async () => {
  const project = makeProject()
  const host = bootstrap()
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: project })
  const created = await host.callTool(lead, 'req_create', {
    description: '损坏状态展示。',
    codeDir: project,
    autoDrive: false,
  })
  const id = /REQ-\d{8}-\d{3}/.exec(created)?.[0]
  const workflow = () =>
    host.scopedSections(lead).find((entry) => entry.name === 'requirement:workflow').text({ agent: lead })
  writeFileSync(path.join(project, '.requirements', id, 'state.json'), '{broken', 'utf8')
  const text = workflow()
  assert.match(text, /ERR-STORE-010/)
  assert.match(text, /无法读取/)
  assert.match(text, new RegExp(id))
})

test('a disabled plugin registers nothing', () => {
  const host = makeHost()
  apply(host.ctx, { enabled: false })
  assert.equal(host.globalCommands.size, 0)
  const lead = host.createAgent({ preset: 'requirement-lead', cwd: makeDir() })
  assert.equal(host.scopedTools(lead).length, 0)
  assert.equal(host.scopedCommands(lead).length, 0)
  assert.equal(host.scopedSections(lead).length, 0)
  assert.equal(host.disposers.length, 0)
})
