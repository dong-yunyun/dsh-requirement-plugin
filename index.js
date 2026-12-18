// Requirement lifecycle for DeepSeek Harness.
//
// This is the Host half of the bundle. It registers the requirement tool surface, the `/req-*`
// commands, the workflow banner and the role persona onto the scope of every Agent whose preset
// belongs to this plugin's roster (`cordis.patch.yml`). Requirement state lives in the project's
// `.requirements/<id>/` directory, because it is reviewable project data — the durable artifact
// trail, not model-private memory.
//
// Design notes:
// - Tools are registered on `agent.ctx` for requirement Agents only, so sessions that never start a
//   requirement pay no schema cost.
// - Role identity comes from the Agent's preset id (session header `agentPreset`), never from a tool
//   argument, so a calling Agent cannot promote itself past a gate.
// - Gates, reviews and evidence rules live in `lib/` (ported from the opencode plugin unchanged);
//   this file only adapts them to Harness services.

import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import * as service from './lib/service/index.js'
import { ROLE_LABEL, STAGE_META, testDesignIsolationEnforced, testDesignPhaseFor } from './lib/constants.js'
import { resolveIsolationPolicyRuntime } from './lib/isolation-policy.js'
import {
  pickActiveRequirement,
  scanStates,
  withStateDecision,
} from './lib/store.js'
import { deriveBlockedReasons } from './lib/blocked-on.js'
import { legacyWorkflowWarning, isLegacyRequirement } from './lib/workflow-version.js'
import {
  protocolDirectoryStatus,
  protocolStateNotices,
} from './lib/protocol-registry.js'
import { validateVerificationCommandIssues } from './lib/config-check.js'
import { configureRedaction, redactSecrets } from './lib/redact.js'
import { setStateLockOptions } from './lib/state-lock.js'
import { auditAllTrackedDeliverables, isGitRepo, currentBranch, isWorkingTreeClean } from './lib/git.js'
import { planIgnoreMigration } from './lib/scaffold.js'
import { improvementsDir } from './lib/improvements.js'
import { directRunner, setShellRunner } from './lib/shell-run.js'
import { createPendingPresetCache } from './lib/pending-presets.js'
import { resolveHostQuestionsBridge } from './lib/host-confirmation.js'
import {
  AUTHOR_ROLES,
  ROLE_IDS,
  isRequirementPreset,
  isReviewRole,
  labelFor,
  personaFor,
  presetForRoleOrUndefined,
  roleForPreset,
} from './roles.js'

const isAuthorRole = (role) => AUTHOR_ROLES.includes(role)

export const name = 'requirement-lifecycle'
export const inject = ['tools', 'systemPrompt', 'commands']

const PACKAGE_DIR = path.dirname(fileURLToPath(import.meta.url))

// --------------------------------------------------------------------------- runtime diagnostics
//
// TEMPORARY: `apply()` leaves a JSONL trace next to the bundle so a GUI session (where `ctx.logger`
// output is invisible) can be diagnosed after a restart. The file is truncated on every `apply()`
// and is only ever written best-effort; it must not be committed or packaged.

const RUNTIME_LOG = path.join(PACKAGE_DIR, '.runtime.log')
let runtimeLogBytes = 0

/** Append one diagnostic line. Diagnostics must never break the plugin. */
const logRuntime = (event, data = {}) => {
  try {
    if (runtimeLogBytes > 2_000_000) return
    const line = `${JSON.stringify({ at: new Date().toISOString(), event, ...data })}\n`
    appendFileSync(RUNTIME_LOG, line, 'utf8')
    runtimeLogBytes += line.byteLength
  } catch {
    // ignore: a read-only install or a full disk must not affect the plugin
  }
}

/** Every tunable lives in the plugin row's `config`, so the user's patch layer owns it. */
export const CONFIG_DEFAULTS = {
  /** False keeps the plugin dormant: no tools, sections or commands. */
  enabled: true,
  /** Stop automatic continuation after this many follow-up turns (total hard cap). */
  maxAutoContinuations: 20,
  /** Per-stage automatic continuation budget (reset when the stage changes). */
  maxStageAutoContinuations: 6,
  /** No-progress automatic continuation budget. */
  maxNoProgressContinuations: 2,
  /** Operator-configured extra main-session presets allowed to act as req-lead (fail-closed otherwise). */
  leadPresets: [],
  /** Continue a stalled requirement automatically when a turn completes. */
  autoDrive: true,
  /** Mount on any preset, not only this plugin's roster. */
  mountAllSessions: false,
  /** Absolute control directory; empty uses the session working directory. */
  controlDir: '',
  /** Timeout for one configured build/test command. */
  commandTimeoutMs: 20 * 60 * 1000,
  /** Total wait budget for the cross-process requirement state lock (ms). */
  stateLockTimeoutMs: 60000,
  /** Corrupt/lost lock files older than this are considered stale (ms). */
  stateLockStaleMs: 300000,
  /** Extra redaction regex sources (strings) applied to every display surface. */
  redactPatterns: [],
  /** Inject the stage banner section. */
  workflowSection: true,
  /** Inject the role persona section. */
  roleSections: true,
  /** How long a rendered workflow banner may be reused, in milliseconds; 0 disables the cache. */
  bannerCacheMs: 1500,
  /** Maximum preset selections remembered while their Agent does not exist yet. */
  pendingPresetLimit: 100,
  /** Lifetime of one remembered preset selection in milliseconds. */
  pendingPresetTtlMs: 600000,
  /** Operator-only test design isolation default for NEW requirements (`enforced` | `legacy`). */
  testDesignIsolation: 'enforced',
  /** TODO 27 / OPT-09: persistent validation cache under .requirements/<id>/cache (default off). */
  validationCache: false,
  /** TODO 18/28 / OPT-10: host-level default defect policy profile (trusted operator config). */
  policy: 'strict',
  /** TODO 49: high-risk test-design left shift (`off` default | `risk`). */
  testDesignLeftShift: 'off',
}

const SECTION_ROLE = 'requirement:role'
const SECTION_WORKFLOW = 'requirement:workflow'
const SECTION_ORDER_ROLE = 60
const SECTION_ORDER_WORKFLOW = 61
const OUTPUT_SCHEMA = { type: 'string' }
const REQUIREMENT_SOURCE = { kind: 'requirement' }

// --------------------------------------------------------------------------- schema helpers

const str = (description) => ({ type: 'string', ...(description ? { description } : {}) })
const num = (description) => ({ type: 'number', ...(description ? { description } : {}) })
const bool = (description) => ({ type: 'boolean', ...(description ? { description } : {}) })
const arr = (items, description) => ({ type: 'array', items, ...(description ? { description } : {}) })
const enumOf = (values, description) => ({
  type: 'string',
  enum: values,
  ...(description ? { description } : {}),
})
const obj = (properties, required = []) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  ...(required.length ? { required } : {}),
})
const params = (properties, required = []) => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
})

const requirementIdParam = str('需求 ID，例如 REQ-20261104-001；省略时使用当前在途需求')
const STAGES = [
  'clarifying',
  'clarification_review',
  'simple_design',
  'simple_review',
  'design_p1',
  'design_p1_review',
  'design_p2',
  'design_p2_review',
  'development',
  'code_review',
  'test_design',
  'test_code_review',
  'testing',
  'ga_analysis',
  'ga',
]
const REVIEW_STAGES = [
  'clarification_review',
  'simple_review',
  'design_p1_review',
  'design_p2_review',
  'code_review',
  'test_code_review',
]
const SEVERITIES = ['blocker', 'major', 'minor']
const FINDING_CATEGORIES = [
  'completeness',
  'ambiguity',
  'feasibility',
  'traceability',
  'reliability',
  'testability',
  'security',
  'maintainability',
  'nfr',
  'format',
  'wording',
]
const ARTIFACT_KINDS = [
  'clarification',
  'feasibility',
  'simple-design',
  'design-p1',
  'design-p2',
  'dev-report',
  'agents-guide',
  'test-plan',
  'test-report',
  'hotfix-note',
]

// --------------------------------------------------------------------------- agent context

/**
 * Find the `dsh.scope` symbol on `object` or anywhere on its prototype chain.
 *
 * A context that inherits its scope tag (a child of the scope context) carries the symbol on the
 * prototype, so own-symbol lookups alone would miss it. Cordis context proxies can reject
 * introspection, so every step stays inside one guard: no scope tag is a degraded mode, never a
 * crash.
 */
function findScopeSymbol(object) {
  try {
    for (let cursor = object; cursor !== null && cursor !== undefined; cursor = Object.getPrototypeOf(cursor)) {
      const hit = Object.getOwnPropertySymbols(cursor).find((symbol) => symbol.description === 'dsh.scope')
      if (hit !== undefined) return hit
    }
  } catch {
    // A proxy that refuses introspection leaves the callers on the no-scope-tag path.
  }
  return undefined
}

/** Resolve the control directory for one live Agent. */
function controlDirFor(agent, config) {
  if (config.controlDir) return path.resolve(String(config.controlDir))
  const cwd = agent?.session?.header?.cwd
  return cwd ? path.resolve(cwd) : process.cwd()
}

/**
 * Read every place a live Agent's preset can be answered from, without trusting any single one.
 *
 * - `composed`: the revision the Agent's scope is currently bound to (the live truth);
 * - `recorded`: the `agentPreset` session projection (survives a restart and is written by the
 *   subagent service when it mounts a child preset);
 * - `header`: the frozen creation fact (may name the default preset of a later-switched session).
 */
function probePreset(agent) {
  let composed, recorded
  try {
    const registry = agent?.ctx?.get?.('agentPresets')
    composed = registry?.composedPreset?.(agent.ctx)
    recorded = registry?.presetForSession?.(agent.session)
  } catch (error) {
    return { error: String(error?.stack ?? error) }
  }
  return {
    composed: typeof composed === 'string' && composed.length > 0 ? composed : null,
    recorded: typeof recorded === 'string' && recorded.length > 0 ? recorded : null,
    header:
      typeof agent?.session?.header?.agentPreset === 'string' && agent.session.header.agentPreset.length > 0
        ? agent.session.header.agentPreset
        : null,
  }
}

/** The preset id a live Agent runs under, preferring the live composition over the header. */
function presetOf(agent) {
  const probe = probePreset(agent)
  return probe.composed ?? probe.recorded ?? probe.header ?? undefined
}

/**
 * Build one call record: the live Agent, the role its preset acts as, and the actor context the
 * ported service layer expects (`agent` there is the role id, not the Agent object).
 */
function callContext(exec, config, host) {
  const agent = exec?.agent
  if (!agent?.id) {
    throw new Error('该工具必须在 Agent 会话内调用（当前调用没有所属会话）。')
  }
  const preset = presetOf(agent)
  const role = roleForPreset(preset, { leadPresets: config?.leadPresets })
  if (!role) {
    throw new Error(
      `[ERR-ROLE-001] 当前 preset「${preset ?? "(未记录)"}」不属于需求流程角色，也未列入 leadPresets；拒绝访问需求工具（fail-closed）。`,
    )
  }
  let hostQuestions
  try {
    hostQuestions = resolveHostQuestionsBridge(agent?.ctx)
  } catch {
    hostQuestions = resolveHostQuestionsBridge(undefined)
  }
  const runtime = resolveIsolationPolicyRuntime({
    hostCtx: host?.ctx,
    probeAgent: agent,
    getAgent: host?.resolveLiveAgent,
  })
  return {
    agentRef: agent,
    role,
    sessionID: agent.id,
    controlDir: controlDirFor(agent, config),
    runtime,
    service: {
      agent: role,
      sessionID: agent.id,
      hostQuestions,
      callId: exec?.callId,
      config: {
        policy: config?.policy,
        testDesignLeftShift: config?.testDesignLeftShift,
      },
    },
  }
}

/** One requirement message for `Agent.followup()` / `Agent.steer()`. */
function requirementMessage(text) {
  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: Object.freeze([Object.freeze({ type: 'text', text })]),
    source: Object.freeze({ ...REQUIREMENT_SOURCE }),
  })
}

/** Whether the host shell service is usable for this Agent. */
function shellFor(agent) {
  try {
    const shell = agent?.ctx?.get?.('shell')
    return typeof shell?.resolve === 'function' && typeof shell?.execute === 'function' ? shell : undefined
  } catch {
    return undefined
  }
}

// --------------------------------------------------------------------------- tool surface

/** Build the model-facing tool definitions: stateless, so every requirement Agent shares them. */
function toolDefinitions(config, host) {
  const tool = ({ toolName, description, parameters, run }) => ({
    name: toolName,
    description,
    parameters,
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [
        { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) },
      ],
    },
    async execute(args, exec) {
      const call = callContext(exec, config, host)
      return run(args ?? {}, call)
    },
  })

  return [
    tool({
      toolName: 'req_create',
      description:
        '创建一条需求：记录原始描述，选定控制目录与代码目录，自动探测构建/测试命令。仅主控可调用。',
      parameters: params(
        {
          description: str('需求描述（必填）'),
          title: str('需求标题，默认从描述提取'),
          type: enumOf(['normal', 'hotfix'], 'normal=完整流程（默认），hotfix=紧急修复；热修要求工作区干净，从 development 开始，须先提交 hotfix-note 最小入口包与授权，testing 后直接 ga_analysis'),
          controlDir: str('控制目录，默认当前会话工作目录；交付件集中放这里'),
          codeDir: str('代码目录，默认控制目录；不是 git 仓库时会自动 init 并建基线提交'),
          proposer: str('需求提出人'),
        },
        ['description'],
      ),
      run: (args, call) => service.createRequirement(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_mode',
      description:
        '设置执行模式（仅主控、仅澄清阶段、尚未提交澄清件/可行性时）：simple=澄清+两阶段设计合并为 simple-design、只做一次统一评审后直接开发（适合小型需求）；standard=完整澄清+两阶段设计+双评审。',
      parameters: params(
        {
          action: enumOf(['set']),
          mode: enumOf(['simple', 'standard'], 'simple=简易模式；standard=标准模式（默认）'),
          requirementId: requirementIdParam,
        },
        ['action', 'mode'],
      ),
      run: (args, call) => service.setMode(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_list',
      description: '列出当前控制目录下的所有需求。',
      parameters: params({}),
      run: (_args, call) => service.listRequirements(call.controlDir),
    }),
    tool({
      toolName: 'req_status',
      description:
        '查看需求状态、门禁阻塞项、未决问题/意见/缺陷、证据与下一步。省略 ID 时报告当前在途需求。',
      parameters: params({ requirementId: requirementIdParam }),
      run: (args, call) => service.getStatus(call.controlDir, args.requirementId, call.sessionID),
    }),
    tool({
      toolName: 'req_protocol',
      description:
        '查看机器校验协议的作者视图（文法、必填字段、逐字 valid/invalid 示例、错误码、校验器位置），单一来源 spec/protocols/*.json。只读，可在任何阶段/角色调用，不写状态。不传 id 时列出全部协议 id 与版本；协议缺失/已废弃显式提示（ERR-PROTO-003）。',
      parameters: params({
        id: str('协议 id，例如 smoke.log / artifact.sections / design.filelist / verify.commands（省略则列目录）'),
        requirementId: requirementIdParam,
      }),
      run: (args, call) =>
        service.protocolView(args.id, args.requirementId, call.controlDir),
    }),
    tool({
      toolName: 'req_preflight',
      description:
        '文法级预检（只读）：一次收集所有独立文法/结构问题（不 fail-fast），每条含 code/severity/protocol/版本/rule/location/expected/received/fixExample；不写盘/不改 state/不发事件/不执行命令。支持交付件 kind+content、smoke 日志、文件清单单元格、verify 命令配置；与 req_artifact(dryRun=true)、真实提交和 scripts/protocol-check.mjs 使用同一实现与 rulesDigest。',
      parameters: params({
        requirementId: requirementIdParam,
        kind: enumOf(ARTIFACT_KINDS, '交付件种类（与 content 一起提供）'),
        content: str('交付件 Markdown 全文（与 kind 一起提供）'),
        smokeLog: str('smoke 证据日志全文'),
        fileList: obj({
          cell: str('文件清单单元格内容，例如 src/ui/a.css, b.css'),
          directory: str('表格「目录」列/基目录（可选）'),
          allowGlob: bool('是否允许 glob: 通配（默认 true）'),
        }, ['cell']),
        commands: {
          type: 'object',
          description: '待预检的验证命令配置（槽位→命令字符串，如 {"smoke":"npm run smoke"}）',
          additionalProperties: { type: 'string' },
        },
        protocol: str('协议 id（可选；用于查询/引用）'),
      }),
      run: (args, call) => service.preflightAction(call.controlDir, args),
    }),
    tool({
      toolName: 'req_brief',
      description:
        '取指定角色在当前阶段的简报：任务、输入文件、检查清单、交付件模板、机器校验协议作者速查（由协议注册表渲染）、门禁与禁止事项，以及委派用的 preset id。主控在调起角色前调用。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          role: enumOf(ROLE_IDS, '角色 id'),
          batchId: str('可选：变更批次 ID（BATCH-NNN）；显式传入时在简报末尾追加本轮批次 delta/未闭环项/必需命令/需更新交付件'),
        },
        ['role'],
      ),
      run: (args, call) => {
        const brief = service.getBrief(call.controlDir, call.service, args)
        let state
        try {
          state = pickActiveRequirement(scanStates(call.controlDir).states, call.service.sessionID)
        } catch {
          state = undefined
        }
        return appendDelegationHint(brief, args.role, state)
      },
    }),
    tool({
      toolName: 'req_config',
      description:
        '配置构建/单测/功能测试/局部回归/界面冒烟命令，或重新自动探测。仅主控可调用。命令名与格式会自检（未知命令名、空命令、不可解析/找不到可执行工具、含换行或控制字符都会被拒绝）。targeted 为缺陷局部回归命令（可含 {targets} 占位，执行时替换为受影响测试路径/名称；未含占位则追加 targets）。界面类需求或含前端/静态资源变更的交付必须在开发/代码评审/测试/GA 前有当前代码指纹下通过的 smoke 证据（req_verify(names=["smoke"])）。',
      parameters: params({
        requirementId: requirementIdParam,
        commands: obj({
          build: str('构建命令'),
          unit: str('单元测试命令'),
          functional: str('功能/集成测试命令'),
          lint: str('静态检查命令'),
          nfr: str('NFR 验证命令'),
          smoke: str('界面冒烟命令：启动真实服务后 GET 页面并断言 SMOKE_HTTP_OK、逐个断言页面引用的静态资源（SMOKE_ASSET_OK）与汇总（SMOKE_ASSETS_OK）、有浏览器时无头浏览器 1280x800 渲染并至少一次关键交互（SMOKE_BROWSER_OK viewport=1280x800 interaction=...）'),
          targeted: str('缺陷局部回归命令（受影响测试）：可含 {targets} 占位，req_verify(scope="targeted", targets=[...]) 时替换为测试路径/名称；autoDetect 识别 package.json 的 test:targeted / test:affected'),
          environment: str('可选环境矩阵/上下文槽位命令（不替代 nfr 通过证据；计划声明 environment 槽位时才需要）'),
          mutation: str('可选 mutation testing 命令（仅高风险核心逻辑按计划/评审选择性使用，不进入默认基线/不做统一阈值）'),
        }),
        redetect: bool('重新自动探测命令'),
        evidenceFormat: enumOf(['auto', 'junit', 'json', 'tap', 'pytest', 'go-test-json', 'none'], '结构化测试结果格式（OPT-07；默认 auto）'),
        evidenceFormats: obj(
          {
            build: enumOf(['auto', 'junit', 'json', 'tap', 'pytest', 'go-test-json', 'none']),
            unit: enumOf(['auto', 'junit', 'json', 'tap', 'pytest', 'go-test-json', 'none']),
            functional: enumOf(['auto', 'junit', 'json', 'tap', 'pytest', 'go-test-json', 'none']),
            nfr: enumOf(['auto', 'junit', 'json', 'tap', 'pytest', 'go-test-json', 'none']),
            smoke: enumOf(['auto', 'junit', 'json', 'tap', 'pytest', 'go-test-json', 'none']),
            targeted: enumOf(['auto', 'junit', 'json', 'tap', 'pytest', 'go-test-json', 'none']),
            environment: enumOf(['auto', 'junit', 'json', 'tap', 'pytest', 'go-test-json', 'none']),
            mutation: enumOf(['auto', 'junit', 'json', 'tap', 'pytest', 'go-test-json', 'none']),
          },
          '按槽位覆盖结构化结果格式（例如 {functional:"junit"}）',
        ),
        aggregates: obj(
          {
            functional: obj(
              {
                includes: arr(str(), '聚合包含的槽位（仅 build/unit）'),
                proof: enumOf(['structured'], '证明方式（固定 structured：须由 parsedSummary.phases 证明）'),
              },
              ['includes', 'proof'],
            ),
          },
          '聚合声明：functional 聚合 build/unit 必须在配置中显式声明且由结构化 phases 证明，不能靠命令名推断',
        ),
        nfrGuidance: enumOf(['full', 'compact'], 'NFR 风险域指导展示详细度（仅影响模板/简报，不改变门禁）'),
        probe: bool('只读探针试运行（默认 false）：仅执行 --version/--help 等只读参数并带超时；failed 拒绝且不写 state；结果写入 state.commandProbes 并记 command.probe 事件'),
        baselineDeferred: arr(
          obj(
            {
              command: str('命令槽位（build/unit/functional/lint/nfr/smoke 之一；targeted 不接受）'),
              targets: arr(str(), '本需求将创建的仓库相对路径（文件/目录/脚本/产物；全部不存在时基线自动延后）'),
              reason: str('为何本需求才创建这些目标（非空非占位）'),
              createdBy: str('来源条目（可选，如 FP-001）'),
            },
            ['command', 'targets', 'reason'],
          ),
          '基线后置目标声明（TODO 94）：目标在基线时全部不存在则自动跳过该命令；目标创建后最终验证必须通过（不可豁免）',
        ),
      }),
      run: (args, call) =>
        service.configureCommands(call.controlDir, call.service, {
          requirementId: args.requirementId,
          commands: args.commands,
          redetect: args.redetect,
          probe: args.probe,
          baselineDeferred: args.baselineDeferred,
        }),
    }),
    tool({
      toolName: 'req_policy',
      description:
        '查看/设置缺陷与返工策略档位（TODO 18/28 / OPT-10）。defectPolicy: light|balanced|strict，默认 strict（=旧行为）。show 所有角色可看；set 仅主控 req-lead 且 reason 必填（≥4 字符）。任何放宽（含首次 strict→balanced/light）必须由受信任的宿主人工配置，或已 resolved 且 acceptedItems 精确包含 policy:<新档位> 的真人升级授权（escalationId）；AI/主控不得自行降档，只能收紧；非法值/缺理由被拒（ERR-POL-001）；变更记 policy.changed 审计事件。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          action: enumOf(['show', 'set'], 'show=查看当前有效档位与来源；set=设置档位'),
          defectPolicy: enumOf(['light', 'balanced', 'strict'], '缺陷回归策略档位'),
          gateProfile: enumOf(['light', 'balanced', 'strict'], '门禁档位（预留，仅存储与展示；默认 strict）'),
          escalationId: str('放宽档位时引用的已 resolved 真人升级记录（其 acceptedItems 必须精确含 policy:<新档位>）'),
          reason: str('设置原因（≥4 字符；记入审计事件）'),
        },
        ['action'],
      ),
      run: (args, call) => service.policyAction(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_question',
      description:
        '澄清问答：action=add 由澄清人添加阻塞问题（v2 简易于 simple_design/simple_review 也允许设计人直接 add，主控也可 add）；action=answer 由主控记录需求提出人的回答（追加历史，不覆盖；经 Host UI 问答时由插件签发一次性 confirmationId）；action=dispose 登记冻结后问题的处置（incorporated 需 refs；no-impact 需 ≥10 字理由与确认人；superseded 需 note 指出替代 Q-ID）。问题选项 2–4 个且 optionId 唯一，技术栈问题（kind=tech-stack）必须给候选、推荐项与理由；回答可带 optionId/confirmedBy/confirmationId。问题集版本 questionsRevision 变化会使冻结范围/评审失效。',
      parameters: params(
        {
          action: enumOf(['add', 'answer', 'dispose']),
          requirementId: requirementIdParam,
          questions: arr(
            obj(
              {
                text: str('问题'),
                why: str('为什么要问'),
                blocking: bool('是否阻塞，默认 true'),
                kind: enumOf(['general', 'tech-stack', 'scope', 'acceptance'], '问题类别；技术栈固定问题用 tech-stack'),
                options: arr(
                  obj(
                    { optionId: str('选项 ID，如 OPT-A'), label: str('选项文本'), rationale: str('选项理由') },
                    ['optionId', 'label'],
                  ),
                  '候选项（2–4 个，optionId 唯一）',
                ),
                recommendedOptionId: str('推荐项 optionId（必须在 options 中）'),
                recommendedReason: str('推荐理由（给推荐项时必填）'),
                semantic: bool('是否影响范围/验收语义（默认阻塞问题为是）'),
              },
              ['text'],
            ),
          ),
          answers: arr(
            obj(
              {
                questionId: str('问题 ID'),
                answer: str('回答'),
                optionId: str('结构化选项 optionId（须存在于问题 options；技术栈问题必须引用）'),
                confirmedBy: str('确认人（lead-attested 时记录；plugin-ask 时取 UI 回答）'),
                confirmationId: str('既有插件签发一次性确认 ID（仅引用，伪造/已用/过期被拒 ERR-CONF-002）'),
              },
              ['questionId', 'answer'],
            ),
          ),
          questionId: str('待处置问题 ID（dispose 必填）'),
          disposition: enumOf(['incorporated', 'no-impact', 'superseded'], '问题处置'),
          note: str('处置说明/理由（no-impact ≥10 字符；superseded 指出替代 Q-NNN）'),
          refs: arr(str(), 'incorporated 处置引用的澄清件 REQ/章节'),
          confirmedBy: str('确认人（no-impact 处置必填；answer 时作为 lead-attested 确认人）'),
        },
        ['action'],
      ),
      run: (args, call) => service.questionAction(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_scope_confirm',
      description: '记录需求提出人的范围冻结确认。要求已无未回答的阻塞问题，且澄清件与可行性已提交。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          confirmedBy: str('确认人'),
          note: str('确认说明'),
          feasibilityConditionsAccepted: bool('是否接受「有条件可行」的前置条件'),
          confirmationId: str('范围确认的一次性确认 ID（可选；由确认链记录）'),
          conditionsConfirmationId: str('条件接受的一次性确认 ID（可选）'),
        },
        ['confirmedBy'],
      ),
      run: (args, call) => service.confirmScope(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_artifact',
      description:
        '校验并提交本阶段交付件。kind 由当前阶段决定，只有该阶段作者角色能提交。dryRun=true 只校验不写入：通过返回“校验通过（dry-run，未写入）”，失败返回完整预检报告（不 fail-fast、不抛首个错误，含 code/expected/fixExample 与协议版本/rulesDigest）。真实提交与 dryRun 使用同一预检实现。content 与 data 至少提供其一：只传 content 时保持 Markdown 校验（可带 ```json req-artifact 结构块，需与正文完整语义一致）；只传 data 时由插件按 kind 单向渲染 Markdown+结构块并写生成标记；两者同传时按完整语义模型深比对（不一致 ERR-ART-007）。提交前也可先调用 req_preflight 或 req_protocol 查看文法。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          kind: enumOf(ARTIFACT_KINDS, '交付件种类'),
          content: str('Markdown 交付件全文（可选；与 data 至少一个）'),
          data: {
            type: 'object',
            description: '结构化 payload（可选；提供后由插件按 kind 渲染为 Markdown 与结构块）',
            additionalProperties: true,
          },
          dryRun: bool('只校验，不写入'),
          overwrite: enumOf(['merge', 'replace'], 'agents-guide 覆盖策略（默认 merge 保留人工用户区；replace 显式确认覆盖插件管理区）'),
        },
        ['kind'],
      ),
      run: (args, call) =>
        service.artifactAction(call.controlDir, call.service, { ...args, runtime: call.runtime }),
    }),
    tool({
      toolName: 'req_test_basis',
      description:
        '取得设计侧测试设计材料（唯一来源）：原始需求、澄清问答、可行性、澄清/设计件、设计条目注册表、设计测试点目录（TDP）、验收口径语义、NFR、契约/UI、约束继承、范围外、技术栈、设计冻结状态。仅 test_design 的 design-isolation assignment 中的 req-tester 会话可用（插件在 Host 工具层以 restrict/guard 收口：无文件/搜索/shell/写入/提问/子代理；无读隔离，不阻止同机其他会话读取代码目录）；不含源码/测试代码/git diff/dev-report/agents-guide/证据/test-report/缺陷修复记录/代码目录内容。分页返回，取完全部页面后才能提交 test-plan；交付后材料变化会使已取页失效。',
      parameters: params({
        requirementId: requirementIdParam,
        part: {
          type: 'integer',
          description: '0 起的页码，默认 0；继续取下一页时把它加一（必须是非负整数）',
        },
        pageChars: {
          type: 'integer',
          description: '每页字符数（可选，2000–20000，默认 6000）；同一 requirement/阶段/角色第一次取页后固定，再次变更会被拒绝',
        },
      }),
      run: (args, call) =>
        service.testBasisInput(call.controlDir, call.service, call.runtime, args),
    }),
    tool({
      toolName: 'req_test_design',
      description:
        '测试设计 assignment 与计划管理（仅主控）：open_design_assignment=在 test_design 的 design-isolation 阶段为 req-tester 打开隔离 assignment（插件在 Host 工具层用 agent.ctx.tools.restrict 屏蔽继承工具 + agent.ctx.tools.guard 拒绝非白名单插件工具，并用 ctx.tools.getAll(agent) 校验可见工具集；Host 缺少 restrict/guard/getAll 或无法施加/校验时 fail-closed ERR-TEST-073；返回 assignmentId/工具策略快照（插件计算，非 Host 签发证明，无读隔离），主控据此分派 req-tester 子代理，插件在 agent/created 首步前施加策略）；cancel_design_assignment=关闭/中止当前隔离 assignment（释放 restrict/guard disposer；会话失联/策略异常）；reopen_plan=重新打开已冻结测试计划的 design-isolation 阶段（仅 test_design(test-implementation)/test_code_review；reason 必填；清空冻结字段、记录 testPlanReopens、新建隔离 assignment，旧 test_code_review 批准因计划哈希变化自动失效）；enable_isolation=把旧需求切到隔离模式（设计已评审通过且无旧 test-plan 时）；fallback_legacy_isolation=仅在真人 req_escalate 已接受 acceptedItems=["test-design:isolation-unavailable"] 后，把该需求显式切为 legacy（可审计，禁止 AI 自行降级）；start_left_shift=可选高风险测试设计左移（TODO 49）：仅在 development 且开发未开始、设计评审已通过、enforced、创建时宿主配置 testDesignLeftShift=risk 且高 risk（REQ P0 / NFR release-blocker / hotfix）时，把 testDesignPhase 置 design-isolation 并开启左移（后续 open_design_assignment/req_test_basis/test-plan 冻结复用隔离流程，阶段保持 development）。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          action: enumOf(
            ['open_design_assignment', 'cancel_design_assignment', 'reopen_plan', 'enable_isolation', 'fallback_legacy_isolation', 'start_left_shift'],
            '动作（start_left_shift=高风险需求在开发开始前左移测试设计：需宿主 testDesignLeftShift=risk 且创建时开启、设计评审通过、P0/release-blocker/hotfix；仅 lead，reason 必填）',
          ),
          reason: str('原因（reopen_plan/cancel/fallback 必填，≥4 字符；open/enable 可选）'),
          assignmentId: str('可选：cancel_design_assignment 指定 assignment（缺省当前 active）；必须与 state 中记录一致'),
        },
        ['action'],
      ),
      run: (args, call) =>
        service.testDesignAction(call.controlDir, call.service, { ...args, runtime: call.runtime }),
    }),
    tool({
      toolName: 'req_review_input',
      description:
        '取得评审材料：插件交付的、评审人唯一允许看到的本地材料（原始需求、澄清问答、被评审交付件与上游冻结件、评审范围内的代码 diff、已排除第三方/非源码交付件清单、验证证据、归档状态；GA 分析阶段为生命周期摘要与已有通用改进项清单）。代码评审只含产品源码交付件 diff，测试代码评审只含测试源码交付件 diff；排除项单列（路径/数量/原因）。分页返回，取完全部页面后才能提交评审；交付件或评审范围内代码在取材料后变化会使材料失效（第三方/非源码交付件变化不会）。只有当前阶段的评审人可以调用。',
      parameters: params({
        requirementId: requirementIdParam,
        part: {
          type: 'integer',
          description: '0 起的非负整数页码，默认 0；超出页数、负数或小数会被拒绝且不记录已取页',
        },
        pageChars: {
          type: 'integer',
          description: '每页字符数（2000–20000 的整数，默认 6000）；一次投递内固定，中途改页宽会被拒绝',
        },
      }),
      run: (args, call) => service.reviewInput(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_review_query',
      description:
        '评审人只读受限查询（仅当前阶段评审人；仅当前阶段材料清单内文件/允许的上游交付件与 AGENTS.md）：按行范围读取或大小写不敏感子串搜索。不执行 shell、不写文件、不读全仓；越界/绝对路径/排除清单/后续阶段产物/符号链接逃逸一律拒绝（ERR-SEC-003）；结果有上限并截断；每次成功/拒绝均脱敏限长留痕（events review.query* 与 state.reviewQueries，最近 200 条）。不改变评审材料分页/哈希/隔离约束。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          path: str('文件路径（仓库相对路径，或当前阶段材料中的交付件文件名如 dev-report.md）'),
          startLine: { type: 'integer', description: '起始行（1 起，默认 1）' },
          endLine: { type: 'integer', description: '结束行（默认 startLine+199，单次最多 400 行）' },
          search: str('字面子串搜索（大小写不敏感；提供时忽略行范围）'),
          maxMatches: { type: 'integer', description: '搜索最多匹配条数（默认 20，最多 50）' },
        },
        ['path'],
      ),
      run: (args, call) => service.reviewQuery(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_review_submit',
      description:
        '提交评审结论与结构化意见。评审人必须是当前阶段的必需评审人；批准前所有意见必须闭环，checklist 必须覆盖全部标准检查项，并且必须先用 req_review_input 取完全部评审材料。核心检查项禁止 NA；NA 的适用性由插件按结构化事实（ApplicabilityFacts）在锁内重算（忽略提交自报）；可 NA 项必须给 naReason 与引用结构化事实的 applicabilityBasis；批准要求所有 required 项 pass；v2 高风险零发现建议提供 counterEvidence 反证说明。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          stage: enumOf(REVIEW_STAGES, '评审阶段'),
          decision: enumOf(['approved', 'changes_requested'], '评审结论'),
          summary: str('评审摘要'),
          feasibilityConfirmed: bool('澄清评审/简易评审批准时必须为 true'),
          reReview: bool('评审后复审标记（TODO 60/I4；记录 reviewRoundKind=post-approval-full）'),
          checklist: arr(
            obj(
              {
                id: str('检查项 ID，例如 CL-02'),
                item: str('检查项文本，可省略（插件补全标准文本）'),
                result: enumOf(['pass', 'fail', 'na']),
                evidence: str('可核查证据：文件/章节/行号/实体 ID/指纹'),
                naReason: str('结果为 na 时的具体理由（≥10 字符，非占位；仅当结构化事实允许 NA 时有效）'),
                applicabilityBasis: str('适用性依据（引用结构化事实，例如 facts:uiRequirement=no 或 factsDigest 前缀）'),
              },
              ['id', 'result', 'evidence'],
            ),
            '结构化检查清单',
          ),
          counterEvidence: str('v2 批准且零发现时对高风险项的反证说明（建议）'),
          factsDigest: str('评审人取材料时的事实摘要（可选；与重算不一致会被拒绝）'),
          findings: arr(
            obj(
              {
                severity: enumOf(SEVERITIES),
                category: enumOf(FINDING_CATEGORIES),
                location: str('位置，例如 clarification.md#范围'),
                description: str('问题描述'),
                suggestion: str('修改建议'),
              },
              ['severity', 'category', 'location', 'description', 'suggestion'],
            ),
          ),
          observations: arr(
            obj(
              {
                location: str('位置，例如 src/core.ts:42'),
                description: str('非阻塞观察描述'),
                suggestion: str('建议/承接内容'),
                ownerRole: str('负责人角色（如 req-developer / req-tester；缺省为本阶段作者）'),
                ownerStage: str('承接阶段（如 development / testing；缺省为下一阶段）'),
              },
              ['location', 'description', 'suggestion'],
            ),
            '非阻塞评审观察（不阻塞评审批准，但未处置会阻断阶段推进；处置用 req_finding(action="dispose", observationId="OBS-xxx", note="处置结论")）',
          ),
          nfrApplicabilityChallenges: arr(
            obj(
              {
                category: str('NFR 类别（16 类标准名之一，如 安全、可维护性）'),
                questionId: str('挑战问句 ID（NFRQ-xx-y；可省略，按 question 文本匹配问句库）'),
                question: str('对应该类别的挑战问句（取自 NFR_CHALLENGE_QUESTIONS）'),
                answer: str('答辩依据（交付件中的影响面/依据引用摘要，非占位）'),
                verdict: enumOf(['upheld', 'overturned'], 'upheld 维持不适用 / overturned 推翻为适用'),
                reason: str('裁定理由（为何维持/推翻）'),
              },
              ['category', 'question', 'answer', 'verdict', 'reason'],
            ),
            'NFR 适用性逐类挑战记录（clarification_review/simple_review 评审人提交；按类别至少一条；零适用要求 16 类全部 upheld）',
          ),
          nfrApplicabilityConfirmed: bool('零适用显式确认（仅澄清/简易评审批准时有效；须逐类挑战全部 upheld）'),
          nfrPriorityConfirmed: bool('确认适用 NFR 的阈值与优先级由需求提出人/评审确认（有适用项时批准必需）'),
        },
        ['stage', 'decision', 'summary'],
      ),
      run: (args, call) => service.reviewSubmit(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_finding',
      description:
        '处理评审意见：close 由作者关闭（交付件必须已变化）；waive 由提出人豁免（仅 minor 格式/表达）；dispute 由作者提出争议；dispose 处置非阻塞评审观察（observationId=OBS-xxx，由负责人或主控记录处置结论，未处置观察会阻断阶段推进）。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          findingId: str('意见 ID（close/waive/dispute 必填）'),
          observationId: str('非阻塞观察 ID（dispose 必填，OBS-xxx）'),
          action: enumOf(['close', 'waive', 'dispute', 'dispose']),
          note: str('处理说明/处置结论'),
        },
        ['action', 'note'],
      ),
      run: (args, call) => service.findingAction(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_advance',
      description: '执行门禁并推进到下一阶段。仅主控可调用；不能跳阶段。',
      parameters: params({
        requirementId: requirementIdParam,
        to: enumOf(STAGES, '目标阶段，省略时按状态机前进'),
        note: str('推进说明'),
      }),
      run: (args, call) => service.advance(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_change',
      description:
        '变更请求：action=open 由主控发起（标准模式重新进入澄清，简易模式重新进入简易设计）；action=close 在变更后的澄清评审（简易模式为统一评审）通过后关闭。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          action: enumOf(['open', 'close']),
          description: str('变更描述'),
          impact: enumOf(['scope', 'wording'], 'scope=影响范围/验收语义，wording=仅措辞'),
          requirementIds: arr(str(), '受影响的基线需求 ID'),
          changeId: str('变更请求 ID'),
          note: str('说明'),
          evidenceReuse: arr(
            obj(
              {
                evidenceIds: arr(str(), '被复用的旧证据 ID 列表'),
                covers: arr(
                  obj(
                    {
                      kind: enumOf(['evidence-kind', 'TC', 'NFR', 'design-item', 'slot'], '覆盖项类型'),
                      ref: str('覆盖项引用（如 functional/TC-001/NFR-001/slot:functional）'),
                    },
                    ['kind', 'ref'],
                  ),
                  '覆盖的用途/TC/NFR/条目',
                ),
                basis: str('复用依据（影响分析；非占位）'),
              },
              ['evidenceIds', 'covers', 'basis'],
            ),
            'CR 关闭时（仅主控）登记显式证据复用：设计语义变化后旧证据默认失效；复用须覆盖全部必需项并经主控批准',
          ),
        },
        ['action'],
      ),
      run: (args, call) => service.changeAction(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_dev_start',
      description:
        '开始开发：建/切需求分支、记录 base commit、执行验证配置自检与基线命令并记录分诊（命令缺失/不可解析阻断；基线失败须用 baselineExpectedFailures 标注预期失败/配置错误，未标注则分诊未完成并阻断开发门禁）。若本需求才创建的测试/脚本/产物在基线时尚不存在，用 deferredBaselineCommands=[{command,targets,reason}]（或 req_config(baselineDeferred=[...])）声明：目标不存在时该命令自动延后、不执行，最终验证必须目标存在且当前指纹证据通过（不可豁免）；不要用 baselineExpectedFailures 掩盖这类失败。热修在基线前还必须已提交 hotfix-note 与授权。',
      parameters: params({
        requirementId: requirementIdParam,
        baselineExpectedFailures: arr(
          str(),
          '基线中预期失败/配置错误的命令名（如 ["functional"]）；未列出的基线失败会让分诊保持未完成并阻断开发门禁',
        ),
        baselineReason: str('基线预期失败/配置错误的说明（记录到 baselineTriage.failures[].reason）'),
        deferredBaselineCommands: arr(
          obj(
            {
              command: str('命令槽位（targeted 不接受）'),
              targets: arr(str(), '本需求将创建的仓库相对路径（全部不存在才延后）'),
              reason: str('为何本需求才创建这些目标（非空非占位）'),
              createdBy: str('来源条目（可选）'),
            },
            ['command', 'targets', 'reason'],
          ),
          '基线后置声明（示例：[{command:"unit", targets:["test/unit/feature.test.mjs"], reason:"本需求新增单测文件，基线时尚不存在"}]）',
        ),
      }),
      run: (args, call) => service.startDevelopment(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_verify',
      description:
        '实际执行配置中的构建/单测/功能测试/局部回归/界面冒烟命令，记录退出码、日志、耗时与代码指纹（并记录 gitHead/gitBranch/dirty；仅能在需求分支运行，dirty 可跑测试但不可交付）。names 支持 build、unit、functional、lint、nfr、smoke、targeted；scope="targeted" 执行 targeted 命令（targets 为受影响测试路径/名称，或传 defectId 使用其 affectedTests；scope="targeted" 时 names 只能省略或 ["targeted"]，不能混用其他命令），证据以 kind="targeted"、scope="targeted" 记录；全局证据只接受 functional/test（scope="global" 与 names 不兼容会被拒绝；lint/smoke/nfr/unit/build 即使传 scope="global" 也不算全局证据）。缺陷回归分层：局部修复须先局部证据通过再执行一次全局验证；同一修复轮次（fixedAt+当前指纹）重复全局验证被拒绝。smoke 证据以 kind="smoke" 记录，界面类/前端静态资源交付在开发/代码评审/测试/GA 前必须有当前指纹下通过的 smoke 证据。开发或测试可调用；代码评审（test_code_review）返工时由本阶段作者重跑。',
      parameters: params({
        requirementId: requirementIdParam,
        names: arr(str(), '命令名，例如 build、unit、functional、nfr、smoke；scope="targeted" 时只能省略或 ["targeted"]'),
        scope: enumOf(['targeted', 'global'], '检视/验证范围：targeted=受影响测试局部回归；global=全局验证（只接受 functional/test，其他命令传 global 会被拒绝且不计为全局证据）'),
        targets: arr(str(), 'scope="targeted" 的受影响测试路径/名称（须覆盖缺陷 linkedCase 与 affectedTests）；省略时若传 defectId 则取该缺陷 affectedTests'),
        defectId: str('关联缺陷 ID（可选，记录在证据中；局部回归目标可取自缺陷 affectedTests）'),
        phase: enumOf(['pre-fix', 'baseline', 'after'], '运行阶段：pre-fix=red-green 红灯证据（修复前复现失败，需 scope=targeted 与 defectId）；baseline/after=缺陷 NFR 同环境对比证据'),
        rerunReason: str('重跑原因（同指纹此前有失败证据时必填，≥4 字符）'),
        rerunCategory: enumOf(['environment', 'config', 'service-not-started', 'test-instability'], '重跑分类（仅 test-instability 记 flaky=true）'),
        flakyCause: enumOf(['environment', 'product', 'test-script'], 'flaky 进一步归因（test-instability 时产品/测试脚本）'),
      }),
      run: (args, call) => service.verify(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_evidence_import',
      description:
        '导入外部会话产生的真实浏览器渲染 smoke 证据（仅主控 lead 可调用；不入 git、不改行为指纹、不使 build/unit/functional 证据失效）。按 open 的 EvidenceRefreshRequest（requestId=EVREQ-NNN）校验：请求存在且 open、协议版本一致（ERR-EVEXT-001）、当前行为指纹=请求指纹（ERR-EVEXT-002）、日志协议合格（smoke 需完整 HTTP/资源/浏览器行且按 state.smokeUiMode 校验 M4 HTML 重算/逐 UI 断言；smoke-browser 仅浏览器层）（ERR-EVEXT-003/005）、file 相对需求目录 external-inbox 且经路径安全校验与大小限制（ERR-EVEXT-004）。导入后写 Evidence{source:"external-refresh", external.trust:"human-attested"} 与请求 satisfied；拒绝时发 evidence.refresh.import.rejected 不写证据。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          requestId: str('交接请求 ID（EVREQ-NNN，必须为 open 的 browser-render 请求）'),
          kind: enumOf(['smoke', 'smoke-browser'], 'smoke=完整日志；smoke-browser=仅浏览器层补充'),
          file: str('相对需求目录 external-inbox/ 的日志文件名（与 content 二选一）'),
          content: str('可选：小文本内容（与 file 二选一）'),
          operator: str('外部会话/执行人标识'),
          environment: {
            type: 'object',
            description: '可选：外部环境摘要（platform/browser/browserVersion/host/environmentHash）',
            additionalProperties: true,
          },
          durationMs: { type: 'integer', description: '可选：外部执行耗时毫秒' },
          note: str('可选备注'),
        },
        ['requestId', 'kind'],
      ),
      run: (args, call) => service.evidenceImport(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_defect',
      description:
        '缺陷操作：add（测试）、fix（开发）、verify（测试）、reject（测试，需理由）。fix 必须声明/确认影响面：自动推导基于本缺陷修复前后快照的独立 diff（非 base..HEAD），结果仅为建议（suggestedScope/affectedTests），local 必须由开发/测试显式确认（confirmImpact=true 或显式 impactScope/affectedTests），blocker/契约/共享状态/构建配置/无法证明时归 global；默认策略 strict 保持每缺陷局部 targeted 后一次全局；balanced/light 下局部 verify 只要求当前指纹 targeted 证据（覆盖 linkedCase+affectedTests），批次全局证据在 testing/GA 出口要求一次并绑定批次缺陷集合与最终指纹（未完成全局的开放批次内新 fix 加入同批，批次全局完成后新 fix 开新批）；blocker/高风险仍按严格全套，执行路径/无法判定触发 nfr（测试独立确认），前端/页面消费契约触发 smoke。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          action: enumOf(['add', 'fix', 'verify', 'reject', 'dispute']),

          defectId: str('缺陷 ID'),
          title: str('缺陷标题'),
          severity: enumOf(SEVERITIES),
          steps: str('复现步骤'),
          expected: str('预期结果'),
          actual: str('实际结果'),
          linkedCase: str('关联测试用例'),
          note: str('说明'),
          rejectionReason: str('拒绝理由'),
          impactScope: enumOf(['local', 'global'], '修复影响面：local=局部修复（局部先跑受影响测试 targeted；非 strict 档位下批次全局一次）；global=全局影响；缺省按 global。自动推导仅作建议，local 必须显式确认'),
          affectedTests: arr(str(), '局部修复的受影响测试路径/名称清单（local 时需非空，或 confirmImpact=true 确认自动推导建议）'),
          impactAnalysis: str('影响面分析说明（自动推导不确定/全局影响时必填）'),
          confirmImpact: bool('确认自动推导的影响面建议（仅 local 建议可生效；blocker/契约/共享状态/构建配置不会降档；记录确认人/时间）'),
          executionPathConfirmed: bool('独立角色（测试）确认修复是否触及执行路径（verify 时使用；不能只信开发自报；无法判定时默认需要 nfr 证据）'),
          touchesExecutionPath: bool(
            '修复是否触及关键执行路径（性能/资源敏感）；为 true 时只触发性能/容量/资源域 NFR 重验，缺陷验证前须有当前指纹下通过、修复后的 nfr 证据',
          ),
          affectedNfrIds: arr(str(), '受影响 NFR-ID（NFR-xxx；fix 由开发提出、verify 由测试确认/补全；无法判定时扩为全部相关适用 NFR）'),
          affectedNfrBasis: str('affectedNfrIds 推导依据（diff/模块/执行路径/影响面）'),
          regressionBudget: obj(
            {
              nfrId: str('关联 NFR-ID'),
              operator: enumOf(['abs', 'ratio'], '回归预算类型：abs 绝对增量 / ratio 相对回归百分比'),
              value: num('回归预算数值'),
              basis: str('预算依据'),
            },
            ['nfrId', 'operator', 'value', 'basis'],
          ),
          redGreenException: obj(
            {
              reason: str('无法自动复现原因（≥8 字符）'),
              minimalSteps: str('最小复现步骤（≥8 字符）'),
              confirmedBy: str('确认人（必须 req-tester）'),
              residualRisk: str('残余风险'),
            },
            ['reason', 'minimalSteps'],
          ),
        },
        ['action'],
      ),
      run: (args, call) => service.defectAction(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_escalate',
      description:
        '真人裁决：open 由主控开启；resolve 由主控记录真人决定，可同时关闭/豁免某条评审意见。需求是否取消只由结构化字段 requirementAction 决定（默认 continue；仅显式 cancel 才把需求置为 cancelled），裁决正文 decision 中的“取消/cancel”等字样不影响需求状态。resolve 时用 acceptedItems 结构化记录真人明确接受/豁免的精确键（ID 如 TC-001/UI-001，命名空间/路径如 file:<path>/scope:<path>/smoke:browser，或规范化 label；通配仅完整项 "*"/"全部"）；提交时按精确键规范化校验（空/无效项报 ERR-ESC-003 不写 state），返回 canonical 接受项键；未列入 acceptedItems 的条目不算被接受，testing/GA 门禁继续阻断；裁决正文 decision 不参与接受判定。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          action: enumOf(['open', 'resolve']),
          topic: str('裁决主题'),
          context: str('背景'),
          options: arr(str(), '可选方案'),
          escalationId: str('裁决 ID'),
          decision: str('真人决定（自由文本，不驱动需求状态）'),
          requirementAction: enumOf(
            ['continue', 'cancel'],
            '裁决后的需求动作：默认 continue（需求继续）；仅 cancel 会取消需求。正文中的取消/cancel 字样无效。',
          ),
          acceptedItems: arr(
            str(),
            '真人明确接受/豁免的精确键（如 TC-002、UI-001、file:src/a.css、scope:src/a.js、smoke:browser 或规范化 label）；按精确键匹配且禁止子串（TC-001 不接受 TC-0010）；未列入的未覆盖/未自动化/人工走查条目仍被门禁阻断',
          ),
          note: str('说明'),
          findingId: str('关联评审意见'),
          findingAction: enumOf(['close', 'waive']),
          confirmedBy: str('确认人（lead-attested 兜底时记录）'),
          confirmationId: str('既有插件签发一次性确认 ID（仅引用；伪造/已用/过期/摘要不符被拒 ERR-CONF-002）'),
        },
        ['action'],
      ),
      run: (args, call) => service.escalateAction(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_ga',
      description: '生成 GA 交付文档并冻结需求。仅主控可调用。',
      parameters: params({
        requirementId: requirementIdParam,
        version: str('版本'),
        notes: str('已知限制'),
        postRelease: obj(
          {
            metrics: str('上线后监控指标（监控对象/指标名/采集位置/单位）'),
            alertThresholds: str('告警阈值/触发条件'),
            observationWindow: str('观察期（时长/起止条件/样本要求）'),
            rollbackConditions: str('回滚条件/步骤/责任人'),
          },
          '高风险可靠性/性能/兼容性 release-blocker NFR 的上线后闭环（低风险不适用）',
        ),
      }),
      run: (args, call) => service.deliverGa(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_cancel',
      description: '取消需求。仅主控可调用。',
      parameters: params({ requirementId: requirementIdParam, reason: str('取消原因') }, ['reason']),
      run: (args, call) => service.cancelRequirement(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_drive',
      description: '暂停/恢复/查看/绑定自动续跑。仅主控可调用。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          action: enumOf(['pause', 'resume', 'status', 'bind']),
          resetTotal: bool('resume 时是否同时清零总续跑计数（默认 false，避免 AI 用 resume 绕过总硬上限）'),
        },
        ['action'],
      ),
      run: (args, call) => service.driveAction(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_improvement',
      description:
        'GA 通用改进项：submit（改进分析人，必须先取完 req_review_input 的生命周期摘要与已有改进项清单；与已有条目同属一个通用模式时在对应 item 上填 mergeInto 合并，不要新建编号）、list（任意角色）、triage（主控）、fail（主控兜底）。只允许与项目无关的通用总结。',
      parameters: params(
        {
          requirementId: requirementIdParam,
          action: enumOf(['submit', 'list', 'triage', 'fail']),
          items: arr(
            obj(
              {
                genericTitle: str('通用标题'),
                stage: str('阶段分类'),
                category: str('类别'),
                genericPattern: str('通用模式'),
                rootCause: str('根因'),
                recommendation: str('建议'),
                target: str('目标资产'),
                priority: enumOf(['P0', 'P1', 'P2']),
                maxSeverity: enumOf(SEVERITIES),
                occurrences: num('出现次数'),
                mergeInto: str('若与已有改进项同属一个通用模式，填写该条 ID（如 IMP-0001）以合并，不新建条目'),
              },
              [
                'genericTitle',
                'stage',
                'category',
                'genericPattern',
                'rootCause',
                'recommendation',
                'target',
              ],
            ),
          ),
          itemId: str('改进项 ID'),
          status: enumOf(['proposed', 'accepted', 'rejected', 'done']),
          note: str('备注'),
          rationale: str('空列表提交（completed 无改进项）的判断依据（≥10 字符；绑定素材摘要 hash）'),
          failureKind: enumOf(
            ['analyst-unavailable', 'analyst-failed', 'timeout', 'validation-failed', 'other'],
            'fail 兜底的失败类型',
          ),
          errorDetail: str('fail 兜底的错误详情（≥10 字符，非占位，已脱敏；须绑定真实 analyst 尝试）'),
          attemptedAt: str('analyst 尝试时间（无 analyst attempt 记录但已完整读取材料时提供）'),
          confirmationId: str('失败兜底的确认记录 ID（可选，引用既有插件确认）'),
          materialDigest: str('空列表提交绑定的素材摘要 sha256（可选；与投递记录不一致被拒）'),
          filter: obj({
            status: enumOf(['proposed', 'accepted', 'rejected', 'done']),
            stage: str(),
            priority: enumOf(['P0', 'P1', 'P2']),
          }),
        },
        ['action'],
      ),
      run: (args, call) => service.improvementAction(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_scaffold',
      description:
        '项目脚手架与忽略规则迁移（OPT-11/TODO 29，仅主控）：mode="init"（默认）按技术栈生成 build/build.mjs|ps1|sh（含 --clean/-Clean，只清缓存产物不删源码/锁文件）、.nvmrc/.python-version、AGENTS.md 骨架、可选 build/smoke.mjs；幂等、不覆盖已有文件、默认只读预览，apply 需 confirm:true。mode="migrate-ignore"：预览/执行一次性忽略规则迁移（追加 .git/info/exclude、git rm --cached 保留本地文件、不改 .gitignore/不改历史/不自动 commit），apply 需 confirm:true。',
      parameters: params({
        requirementId: requirementIdParam,
        mode: enumOf(['init', 'migrate-ignore'], '默认 init'),
        apply: bool('是否真正写入（默认 false=只读预览；true 需 confirm=true）'),
        confirm: bool('apply=true 时必填 true'),
        stack: enumOf(['node', 'python', 'go', 'rust', 'java', 'generic'], '覆盖自动探测的技术栈'),
        smoke: bool('生成 build/smoke.mjs 冒烟脚手架'),
        smokeUrl: str('冒烟页面 URL'),
        serverCommand: str('冒烟启动服务命令'),
        browser: bool('冒烟脚手架启用浏览器层'),
        addExcludes: bool('init 应用时同时向 .git/info/exclude 追加缺失忽略模式'),
        paths: arr(str(), 'migrate-ignore 可选：只处理指定路径'),
        reason: str('迁移原因（记录到 ignore.migrated 事件）'),
      }),
      run: (args, call) => service.scaffoldAction(call.controlDir, call.service, args),
    }),
    tool({
      toolName: 'req_doctor',
      description:
        '自检：preset 挂载、当前角色、需求状态、git、命令配置、shell 与改进项目录。传 full=true 时额外执行全仓交付物卫生审计（全仓被追踪的禁止入库产物、.git/info/exclude 缺失模式、历史入库提示与可复制清理命令块：req_scaffold migrate-ignore → git rm --cached → git commit → req_doctor --full 验收）；门禁默认只审计本需求 base..HEAD 与已暂存内容。',
      parameters: params({
        full: bool('全仓交付物卫生审计（历史遗留产物明细，不阻断无关需求门禁）'),
      }),
      run: (args, call) => doctorText(call, config, args),
    }),
  ]
}

/** Point the lead at the preset that owns a role, so delegation never guesses. */
function appendDelegationHint(briefText, role, state) {
  const preset = presetForRoleOrUndefined(role)
  if (!preset || role === 'req-lead') return briefText
  if (
    role === 'req-tester' &&
    state &&
    testDesignIsolationEnforced(state) &&
    state.stage === 'test_design' &&
    testDesignPhaseFor(state) === 'design-isolation'
  ) {
    const assignment = (state.testDesignAssignments ?? []).find(
      (item) => item.assignmentId === state.testDesignAssignmentId && item.status === 'active',
    )
    return [
      briefText,
      '',
      '## 测试设计隔离 assignment（必须遵守）',
      `- assignmentId：${assignment?.assignmentId ?? '（尚未 open：主控先调用 req_test_design(open_design_assignment)）'}；角色仍是 req-tester，preset 仍是 requirement-tester（不新增角色/preset）。`,
      '- 该 assignment 的会话工具面由插件在 Host 工具层施加策略：`agent.ctx.tools.restrict({allow:[\'todo\']})` 屏蔽继承的 read/read_image/write/edit/glob/grep/pwsh/bash/shell/jobs/ask_user_question/subagent 等；`agent.ctx.tools.guard` 只放行 req_test_basis、req_artifact(kind=test-plan)（及 todo）；`ctx.tools.getAll(agent)` 校验实际可见工具集。无文件/搜索/命令/写入/提问/子代理；无读隔离，不阻止同机其他会话读取代码目录。',
      '- prompt 只能包含本简报与「先调用 req_test_basis 取完设计材料再设计」的指令；不得加入代码、diff、dev-report、实现摘要、旧计划或构造要点。',
      '- 插件在 agent/created（首步前）、preset 恢复或 open_design_assignment（对已存活 tester）施加策略；无法施加 restrict/guard 或 getAll 可见集不符时不要分派，交由主控升级（ERR-TEST-073；仅真人 acceptedItems 含 test-design:isolation-unavailable 后可 fallback_legacy_isolation）。',
      '- 不得要求 tester 调用 ask_user_question/req_question/req_escalate/req_scope_confirm（已被策略拒绝）；需要真人确认由主控发起后再投递结果。',
      '- 取完全部页面后才能 req_artifact(kind=test-plan)；提交即冻结并释放策略、关闭该隔离 assignment；冻结后由主控以普通 assignment（正常工具面，建议新会话）重新分派同一 req-tester 做测试实现/执行。',
      '',
      '## DSH 委派',
      `- agent_preset：\`${preset}\``,
      `- 调用：\`subagent({ description: "...", name: "${role.replace(/^req-/, '')}", agent_preset: "${preset}", prompt: "<上面整份简报>" })\``,
      '- 子代理看不到本会话历史：prompt 必须完整包含隔离简报，并要求它先调用 `req_test_basis`（不要要求 req_status，隔离 assignment 中该工具被策略拒绝）。',
    ].join('\n')
  }
  const lines = [
    briefText,
    '',
    '## DSH 委派',
    `- agent_preset：\`${preset}\``,
    `- 调用：\`subagent({ description: "...", name: "${role.replace(/^req-/, '')}", agent_preset: "${preset}", prompt: "<上面整份简报>" })\``,
    '- 子代理看不到本会话历史：简报正文必须完整放进 prompt，并要求它先调用 `req_status`。',
  ]
  if (isReviewRole(role)) {
    lines.push(
      '',
      '## 评审隔离（必须遵守）',
      '- 该角色是隔离评审 preset：没有文件、搜索、命令、提问工具，唯一材料来源是 `req_review_input`。',
      '- 你给它的 prompt 只能包含本简报与「先取材料再评审」的指令；不要加入你的推理、作者自述、diff 摘要或任何额外材料。',
      '- 不要替它复述代码或交付件内容：材料由插件交付，评审与执行双方因此保持独立。',
      '- 它取完全部页面后才能 `req_review_submit`，材料过期会被拒绝并需要重新取。',
    )
  } else if (isAuthorRole(role)) {
    lines.push(
      '',
      '## 评审时的材料边界',
      '- 该角色以作者身份工作时有只读文件能力；但作为本阶段**评审人**提交意见前，必须先用 `req_review_input` 取完插件交付的材料。',
      '- 不要把自己写交付件时的推导当作评审依据；评审只认插件交付的材料。',
    )
  }
  return lines.join('\n')
}

// --------------------------------------------------------------------------- prompt sections

/**
 * Material progress line for a reviewer: the banner is where the reviewer learns that the plugin's
 * delivery — not the repository — is its information source.
 */
function reviewInputLine(state, role) {
  const stage = state.stage
  const isAnalysis = stage === 'ga_analysis'
  const isReview = service.INPUT_STAGES.includes(stage)
  if (!isAnalysis && !isReview) return ''
  const reviewers = STAGE_META[stage]?.reviewers ?? []
  const expected = isAnalysis ? 'req-improvement-analyst' : role
  if (!reviewers.includes(role) && !(isAnalysis && role === 'req-improvement-analyst')) return ''
  const record = (state.reviewInputs ?? []).find(
    (entry) => entry.stage === stage && entry.reviewer === expected,
  )
  if (!record) {
    return '评审材料：尚未获取 → 先调用 `req_review_input`（本 preset 没有其他信息来源）'
  }
  const missing = Array.from({ length: record.totalParts }, (_, index) => index).filter(
    (index) => !record.partsRead.includes(index),
  )
  if (missing.length > 0) {
    return `评审材料：已取 ${record.partsRead.length}/${record.totalParts} 页，缺第 ${missing.map((index) => index + 1).join('、')} 页 → 继续 req_review_input`
  }
  const baseline = service.reviewerBaseline(state, role)
  const scope = baseline
    ? `；基线：你自己的 ${baseline.files.join('、')}，不得引用后续阶段产物`
    : ''
  return `评审材料：已取完 ${record.totalParts} 页（sha256=${record.digest.slice(0, 12)}），可以评审${scope}`
}

/** Cheap, memoized requirement banner for the system-prompt section. */
function makeBannerSource(config) {
  const cache = new Map()
  const TTL_MS = Math.max(0, Number(config.bannerCacheMs) || 0)
  return (agent, role) => {
    try {
      const controlDir = controlDirFor(agent, config)
      // Corrupted requirement directories are surfaced explicitly instead of being treated as
      // "no requirement"; include them (and the live state revision) in the cache key so a new
      // corrupted directory invalidates the cached banner.
      const scan = scanStates(controlDir)
      const state = pickActiveRequirement(scan.states, agent?.id)
      const corrupted = scan.corrupted.map((entry) => ({ id: entry.id, error: entry.error }))
      const key = `${controlDir}:${agent?.id ?? ''}:${role}:${corrupted.map((c) => `${c.id}:${c.error}`).join('|')}:${state ? `${state.id}:${state.revision}:${state.updatedAt}` : ''}`
      const now = Date.now()
      const hit = cache.get(key)
      if (TTL_MS > 0 && hit && now - hit.at < TTL_MS) return hit.text
      const corruptedLines = corrupted.map(
        (entry) => `⚠ 无法读取的需求目录：${entry.id}（ERR-STORE-010: ${entry.error}）；请修复/恢复，不会被覆盖或重新分配。`,
      )
      let text
      if (!state) {
        const base =
          role === 'req-lead'
            ? '[需求全流程] 本项目当前没有在途需求。要用全流程就调用 `req_create`；只想看历史就调用 `req_list`。'
            : '[需求全流程] 本项目当前没有在途需求。等待主控创建或指派需求。'
        text = redactSecrets([base, ...corruptedLines].join('\n'))
      } else {
        const openQuestions = state.questions.filter((q) => q.blocking && q.status === 'open').length
        const findings = state.reviews
          .flatMap((review) => review.findings ?? [])
          .filter((finding) => finding.status === 'open' || finding.status === 'disputed').length
        const defects = state.defects.filter(
          (defect) => defect.status !== 'verified' && defect.status !== 'rejected',
        ).length
        const author = STAGE_META[state.stage]?.author
        const inputLine = reviewInputLine(state, role)
        const blocked = deriveBlockedReasons(state)
        const legacy = legacyWorkflowWarning(state)
        text = redactSecrets(
          [
            '[需求全流程]',
            `需求：${state.id} ${state.title}`,
            `执行模式：${state.mode === 'simple' ? '简易' : '标准'}`,
            `流程版本：${isLegacyRequirement(state) ? 'legacy（v1，旧规则）' : 'v2（当前规则）'}`,
            `阶段：${state.stage}（${STAGE_META[state.stage]?.label ?? state.stage}）`,
            `状态：${state.status}${blocked.length ? ` / 等待 ${blocked.join('、')}` : ''}`,
            `未决：问题 ${openQuestions} / 意见 ${findings} / 缺陷 ${defects}`,
            author ? `本阶段作者：${ROLE_LABEL[author] ?? author}（${author}）` : '',
            `你当前的角色：${labelFor(role)}（${role}）`,
            inputLine,
            legacy ? `警告：${legacy}` : '',
            ...corruptedLines,
            '规则：不跳过阶段；不替其他角色写交付件；评审意见闭环后才能推进；所有缺陷闭环后才能 GA。',
          ]
            .filter(Boolean)
            .join('\n'),
        )
      }
      cache.set(key, { at: now, text })
      if (cache.size > 64) cache.clear()
      return text
    } catch (error) {
      // A prompt section that throws fails the whole model round; degrade to a readable notice.
      return `[需求全流程] 状态读取失败（已降级）：${error?.message ?? error}`
    }
  }
}

// --------------------------------------------------------------------------- self check

/** Scan build/ scripts for hardcoded absolute shell paths; returns migration hints (read-only). */
function scanBuildScriptsForHardcodedShell(codeDir) {
  const out = []
  const root = path.join(codeDir, 'build')
  if (!existsSync(root)) return out
  const shellPattern = /(powershell\.exe|pwsh\.exe|cmd\.exe|\/bin\/bash|\/usr\/bin\/bash)/i
  const walk = (dir, depth) => {
    if (depth > 2) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full, depth + 1)
        continue
      }
      if (!entry.isFile()) continue
      if (!/\.(ps1|sh|bat|cmd|mjs|js)$/i.test(entry.name)) continue
      try {
        if (statSync(full).size > 256 * 1024) continue
        const text = readFileSync(full, 'utf8')
        const match = shellPattern.exec(text)
        if (match) {
          out.push(
            `- ${path.relative(codeDir, full)} 含硬编码 shell 路径「${match[0]}」（ERR-EXEC-020 warning）；建议改用 Node 入口（node build/build.mjs）或通过 ComSpec/SHELL 探测跨平台入口。`,
          )
        }
      } catch {
        // ignore unreadable script
      }
    }
  }
  walk(root, 0)
  return out
}

function doctorText(call, config, args = {}) {
  const lines = ['# req_doctor', '']
  const preset = presetOf(call.agentRef)
  lines.push(`- 当前角色：${labelFor(call.role)}（${call.role}）`)
  lines.push(
    `- Agent preset：${preset ?? '(未记录)'}${isRequirementPreset(preset) ? ' ✓' : Array.isArray(config.leadPresets) && config.leadPresets.includes(preset) ? ' ✓（leadPresets 显式配置）' : '（未识别；未知 preset fail-closed，请配置 leadPresets）'}`,
  )
  lines.push(
    `- leadPresets：${Array.isArray(config.leadPresets) && config.leadPresets.length ? config.leadPresets.join('、') : '(空；仅 requirement-lead 为主控)'}；mountAllSessions=${config.mountAllSessions === true ? 'on（不再扩大角色权限）' : 'off'}`,
  )
  lines.push(`- 会话：${call.sessionID}`)
  lines.push(`- 控制目录：${call.controlDir}`)
  lines.push(`- 插件包目录：${PACKAGE_DIR}`)
  lines.push(
    `- Shell 服务：${shellFor(call.agentRef) ? '可用（req_verify 走宿主 shell，遵循沙箱策略）' : '不可用（回退直接进程）'}`,
  )
  lines.push(
    `- 自动续跑：${config.autoDrive ? '开' : '关'}，总上限 ${config.maxAutoContinuations} 次，阶段预算 ${config.maxStageAutoContinuations ?? CONFIG_DEFAULTS.maxStageAutoContinuations} 次，无进展预算 ${config.maxNoProgressContinuations ?? CONFIG_DEFAULTS.maxNoProgressContinuations} 次`,
  )
  const scan = scanStates(call.controlDir)
  const states = scan.states
  let isoProbe = { supported: false, missing: ['runtime'], reason: '没有可用的 Host 工具层运行时' }
  try {
    isoProbe = call.runtime?.probe?.() ?? isoProbe
  } catch (error) {
    isoProbe = { supported: false, missing: ['runtime'], reason: String(error?.message ?? error) }
  }
  lines.push(
    `- 工具层隔离能力（插件施加的 Host 工具层策略，非 Host 签发证明；无读隔离）：${isoProbe.supported ? '可用（restrict/guard/getAll/resolveAgent）' : `不可用（缺少 ${isoProbe.missing.join('/')}）：${isoProbe.reason ?? ''}；enforced 需求将 fail-closed（ERR-TEST-073）`}`,
  )
  lines.push(`- 需求数量：${states.length}`)
  for (const state of states.slice(0, 5)) {
    lines.push(`  - ${state.id}：${state.stage} / ${state.status} / 分支 ${state.branch}`)
  }
  if (scan.corrupted.length > 0) {
    lines.push('', '## 无法读取的需求目录（ERR-STORE-010）', '')
    for (const entry of scan.corrupted) {
      lines.push(`- ⚠ ${entry.id}：${entry.code} ${entry.error}（目录 ${entry.dir}）`)
    }
    lines.push('- 请手动修复/恢复损坏的 state.json；插件不会跳过并重新分配 ID，也不会覆盖原目录。')
  }
  const active = states.find((state) => state.status === 'active')
  if (active) {
    lines.push('', '## 当前需求', `- 需求：${active.id} ${active.title}`)
    lines.push(`- 执行模式：${active.mode === 'simple' ? '简易（simple）' : '标准（standard）'}`)
    lines.push(`- 流程版本：${isLegacyRequirement(active) ? 'legacy（v1，旧规则兼容）' : 'v2（当前规则）'}`)
    if (isLegacyRequirement(active)) lines.push(`- 警告：${legacyWorkflowWarning(active)}`)
    for (const notice of protocolStateNotices(active).warnings) {
      if (notice !== legacyWorkflowWarning(active)) lines.push(`- 协议提示：${notice}`)
    }
    lines.push(`- 代码目录：${active.codeDir}`)
    lines.push(`- 代码目录是 git 仓库：${isGitRepo(active.codeDir) ? '是' : '否'}`)
    if (isGitRepo(active.codeDir)) {
      lines.push(`- 当前分支：${currentBranch(active.codeDir)}`)
      lines.push(`- 工作区干净（忽略交付件目录）：${isWorkingTreeClean(active.codeDir) ? '是' : '否'}`)
    }
    lines.push(`- base commit：${active.baseCommit ?? '(开发入口记录)'}`)
    lines.push(`- 构建/测试命令：${JSON.stringify(active.config.commands)}`)
    const archive = path.join(active.controlDir, 'docs', active.id)
    lines.push(`- 设计归档：${archive}（${existsSync(archive) ? '存在' : '缺失'}）`)
    if (Object.keys(active.config.commands).length === 0) {
      lines.push('- 警告：没有构建/测试命令，开发门禁无法通过。请调用 `req_config`。')
    }
    // TODO 93: command resolution warnings (e.g. hardcoded shell path) + latest probes.
    const commandWarnings = Object.entries(active.config.commands).flatMap(([slot, command]) =>
      validateVerificationCommandIssues(slot, command, active.codeDir)
        .filter((entry) => entry.severity === 'warning')
        .map((entry) => `- 命令警告 [${slot}]：${entry.message}`),
    )
    if (commandWarnings.length) {
      lines.push('', '## 命令解析警告', ...commandWarnings)
    }
    const probes = Object.values(active.commandProbes ?? {})
    if (probes.length) {
      lines.push('', '## 最近命令探针（只读）')
      for (const probe of probes) {
        lines.push(
          `- ${probe.slot ?? '(command)'}：${probe.probe}${probe.version ? ` version=${probe.version}` : ''}${probe.cached ? '（缓存）' : ''} at=${probe.at}${probe.resolvedPath ? ` → ${probe.resolvedPath}` : ''}`,
        )
      }
    } else {
      lines.push('- 命令探针：尚未执行（req_config(probe=true) 或 req_dev_start 会自动安全探测）')
    }
    // TODO 93: scan generated build scripts for hardcoded absolute shell paths (migration hint).
    const shellWarnings = scanBuildScriptsForHardcodedShell(active.codeDir)
    if (shellWarnings.length) {
      lines.push('', '## 生成脚本 shell 无关提示（ERR-EXEC-020）', ...shellWarnings)
    }
  }
  lines.push('', '## 机器校验协议目录（spec/protocols 单一来源）', ...protocolDirectoryStatus())
  if (args?.full === true) {
    const repo = active?.codeDir ?? call.controlDir
    lines.push('', '## 全仓交付物卫生审计（req_doctor --full）')
    if (!isGitRepo(repo)) {
      lines.push(`- 代码目录不是 git 仓库：${repo}`)
    } else {
      const audit = auditAllTrackedDeliverables(repo)
      const migration = planIgnoreMigration(repo)
      lines.push(`- 审计仓库：${repo}`)
      lines.push(`- 历史遗留/被追踪的禁止入库产物：${audit.violations.length} 项`)
      for (const violation of audit.violations) lines.push(`  - ${violation.path}（${violation.label}；规则 ${violation.rule}）`)
      if (audit.violations.length === 0) lines.push('- 无')
      lines.push(`- .git/info/exclude 缺失忽略模式：${migration.missingPatterns.length} 项${migration.missingPatterns.length ? `（${migration.missingPatterns.join('、')}）` : ''}`)
      lines.push('- 可复制命令块：')
      lines.push(`  1) 追加忽略并移出索引：${migration.commands.excludes}`)
      lines.push(`  2) 或手动移出索引（保留工作区文件）：${migration.commands.rmCached}`)
      lines.push(`  3) 一次性清理提交（不自动执行）：${migration.commands.commit}`)
      lines.push(`  4) 验收：${migration.commands.verify}`)
      lines.push('- 历史 blob 不自动改写；如历史曾包含敏感信息请人工评估（filter-repo/BFG 不在本流程自动执行）。')
    }
  }
  lines.push('', `- 改进项目录：${improvementsDir()}`)
  return lines.join('\n')
}

// --------------------------------------------------------------------------- commands

const ok = (text) => ({ kind: 'success', text })
const failed = (text) => ({ kind: 'error', text })

/** Submit model work from a command: steer a running Agent, follow up an idle one. */
function wakeAgent(agent, text) {
  const message = requirementMessage(text)
  if (agent.status === 'running') agent.steer(message)
  else agent.followup(message)
}

function commandContext(invocation, config) {
  const agent = invocation?.agent
  const preset = presetOf(agent)
  const role = roleForPreset(preset, { leadPresets: config?.leadPresets })
  if (!role) {
    throw new Error(
      `[ERR-ROLE-001] 当前 preset「${preset ?? "(未记录)"}」不属于需求流程角色，也未列入 leadPresets；拒绝访问需求命令（fail-closed）。`,
    )
  }
  return {
    agentRef: agent,
    role,
    sessionID: agent?.id ?? '',
    controlDir: controlDirFor(agent, config),
    service: { agent: role, sessionID: agent?.id ?? '' },
  }
}

function commandTools(config) {
  /** Run a handler, turning any gate failure into a UI error instead of a crash. */
  const runText = async (invocation, fn) => {
    try {
      const call = commandContext(invocation, config)
      return ok(String(await fn(call, invocation)))
    } catch (error) {
      return failed(error?.message ?? String(error))
    }
  }

  return [
    {
      name: 'req-new',
      description: '创建需求并启动需求全流程（需要 requirement 角色 preset 的会话）',
      input: { hint: '<需求描述>' },
      handler: async (invocation) =>
        runText(invocation, async (call) => {
          // Defence in depth: the command layer itself only exists inside a requirement preset, so
          // this can only fire for a stale UI invocation or a `mountAllSessions` opt-out.
          if (!config.mountAllSessions && !isRequirementPreset(presetOf(call.agentRef))) {
            throw new Error(
              '当前会话不是需求全流程角色：请在会话的 preset 菜单里选择 `需求全流程主控`（requirement-lead）后重试。',
            )
          }
          const description = String(invocation?.rawInput ?? '').trim()
          if (!description) {
            wakeAgent(
              call.agentRef,
              '用户要创建需求，但还没有提供需求描述。请先向用户索取：要解决什么问题、目标用户、期望结果、明确不做什么；拿到描述后调用 `req_create`。',
            )
            return '已让主控向你索取需求描述。'
          }
          wakeAgent(
            call.agentRef,
            [
              '需求全流程启动。',
              '请调用 `req_create` 创建需求（用户提供了代码目录就传入 codeDir）。',
              '',
              '需求已创建。**立即**用 `ask_user_question` 询问需求提出人：是否使用简易模式？（简易模式=澄清与两阶段设计合并为一份 `simple-design`、只做一次统一评审、通过后直接开发，适合小型需求；标准模式=完整澄清+两阶段设计+双评审。）用户选择后调用 `req_mode(action="set", mode="simple"|"standard")`；随后按对应阶段调用 `req_brief` 并用 `subagent` 调起作者角色。',
              '',
              '需求描述：',
              description,
            ].join('\n'),
          )
          return '已启动需求全流程。'
        }),
    },
    {
      name: 'req-status',
      description: '查看当前需求状态与门禁阻塞项',
      input: { hint: '[需求ID]' },
      handler: async (invocation) =>
        runText(invocation, (call, inv) => {
          const id = String(inv?.rawInput ?? '').trim()
          return service.getStatus(call.controlDir, id || undefined, call.sessionID)
        }),
    },
    {
      name: 'req-next',
      description: '继续推进当前需求',
      input: { hint: '[需求ID]' },
      handler: async (invocation) =>
        runText(invocation, async (call, inv) => {
          const id = String(inv?.rawInput ?? '').trim()
          try {
            await service.driveAction(call.controlDir, call.service, {
              action: 'bind',
              requirementId: id || undefined,
            })
          } catch {
            // Nothing active or already bound; the lead reports the real blocker.
          }
          wakeAgent(
            call.agentRef,
            [
              '继续推进需求全流程。',
              id ? `需求 ID：${id}` : '使用当前在途需求。',
              '先调用 `req_status` 查看门禁；如无真人阻塞，按阶段连续执行，直到 GA 或需要真人输入。',
            ].join('\n'),
          )
          return '已要求主控继续推进。'
        }),
    },
    {
      name: 'req-answer',
      description: '回答当前澄清问题',
      input: { hint: '<回答>' },
      handler: async (invocation) =>
        runText(invocation, (call, inv) => {
          const answer = String(inv?.rawInput ?? '').trim()
          if (!answer) throw new Error('请在 `/req-answer` 后面提供回答内容。')
          wakeAgent(
            call.agentRef,
            [
              '需求提出人对当前澄清问题的回答如下：',
              answer,
              '',
              '请调用 `req_question(action="answer")` 记录；如果仍有未回答的阻塞问题，继续向用户追问。',
            ].join('\n'),
          )
          return '已转交主控记录回答。'
        }),
    },
    {
      name: 'req-pause',
      description: '暂停当前需求的自动续跑',
      input: { hint: '[需求ID]' },
      handler: async (invocation) =>
        runText(invocation, (call, inv) =>
          service.driveAction(call.controlDir, call.service, {
            action: 'pause',
            requirementId: String(inv?.rawInput ?? '').trim() || undefined,
          }),
        ),
    },
    {
      name: 'req-resume',
      description: '恢复当前需求的自动续跑',
      input: { hint: '[需求ID]' },
      handler: async (invocation) =>
        runText(invocation, async (call, inv) => {
          const text = await service.driveAction(call.controlDir, call.service, {
            action: 'resume',
            requirementId: String(inv?.rawInput ?? '').trim() || undefined,
            resetTotal: true,
          })
          wakeAgent(call.agentRef, '自动续跑已恢复。请调用 `req_status` 查看当前阶段并继续推进。')
          return text
        }),
    },
    {
      name: 'req-cr',
      description: '发起需求变更请求',
      input: { hint: '<变更描述>' },
      handler: async (invocation) =>
        runText(invocation, (call, inv) => {
          const description = String(inv?.rawInput ?? '').trim()
          if (!description) throw new Error('请在 `/req-cr` 后面提供变更描述。')
          wakeAgent(
            call.agentRef,
            [
              '需求提出人提出变更：',
              description,
              '',
              '请先判断是否影响范围。影响范围或验收语义用 `req_change(action="open", impact="scope")`；仅措辞用 `impact="wording"`。',
              '开启变更后按执行模式重新评审（标准模式：澄清件+澄清评审；简易模式：简易设计+统一评审），评审通过后再 `req_change(action="close")`。',
            ].join('\n'),
          )
          return '已转交主控处理变更。'
        }),
    },
    {
      name: 'req-improvements',
      description: '查看通用改进项 backlog',
      input: { hint: '[status]' },
      handler: async (invocation) =>
        runText(invocation, (call, inv) => {
          const status = String(inv?.rawInput ?? '').trim()
          return service.improvementAction(call.controlDir, call.service, {
            action: 'list',
            filter: status ? { status } : {},
          })
        }),
    },
    {
      name: 'req-improvement',
      description: '人工 triage 通用改进项：/req-improvement IMP-0001 accept|reject|done --note "..."',
      input: { hint: 'IMP-0001 accept|reject|done --note "..."' },
      handler: async (invocation) =>
        runText(invocation, async (call, inv) => {
          const text = String(inv?.rawInput ?? '').trim()
          const match = /^(IMP-\d{4})\s+(accept|reject|done)\b\s*(?:--note\s+)?(.*)$/i.exec(text)
          if (!match) throw new Error('用法：/req-improvement IMP-0001 accept|reject|done --note "说明"')
          const statusMap = { accept: 'accepted', reject: 'rejected', done: 'done' }
          return service.improvementAction(call.controlDir, call.service, {
            action: 'triage',
            itemId: match[1],
            status: statusMap[match[2].toLowerCase()],
            note: match[3]?.trim() || undefined,
          })
        }),
    },
    {
      name: 'req-doctor',
      description: '自检：preset 挂载、角色、需求、git、命令配置',
      handler: async (invocation) =>
        runText(invocation, (call, inv) => {
          const full = /--full\b/.test(String(inv?.rawInput ?? ''))
          return doctorText(call, config, { full })
        }),
    },
  ]
}

// --------------------------------------------------------------------------- auto continuation

/**
 * Auto continuation mirrors the opencode plugin's idle hook on Harness primitives: a completed
 * `turn/end` arms an intent, `agent/status: idle` redeems it, and the lead is re-prompted only when
 * the requirement is active, unpaused, unblocked, and the Agent has no queued work. Any other turn
 * end reason (user interrupt, error, token ceiling) drops the intent.
 */
function installAutoDrive(ctx, config, mountFor) {
  if (!config.autoDrive) return
  const intents = new Set()

  ctx.on('session/event', (session, event) => {
    if (event?.type !== 'turn/end') return
    const reason = event.data?.reason?.kind
    if (reason !== undefined && reason !== 'completed') {
      intents.delete(session?.id)
      return
    }
    if (!session?.id || !mountFor(session.id)) return
    intents.add(session.id)
  })

  ctx.on('agent/status', (payload) => {
    const agent = payload?.agent
    if (!agent?.id || payload.status !== 'idle' || !intents.has(agent.id)) return
    intents.delete(agent.id)
    const mounted = mountFor(agent.id)
    if (!mounted) return
    void continueRequirement(ctx, config, mounted).catch((error) => {
      ctx.logger?.warn?.(`[requirement] 自动续跑失败：${error?.message ?? error}`)
    })
  })
}

/** One redemption: re-check every precondition, then follow up once. */
async function continueRequirement(ctx, config, mounted) {
  const { agent, role } = mounted
  if (role !== 'req-lead' || agent.status !== 'idle') return
  if ((agent.inbox?.nextTurn?.length ?? 0) > 0) return
  if ((agent.inbox?.nextStep?.length ?? 0) > 0) return
  const controlDir = controlDirFor(agent, config)
  const scan = scanStates(controlDir)
  const probe = pickActiveRequirement(scan.states, agent.id)
  if (scan.corrupted.length > 0 && !probe) {
    // Corrupted requirement directories must never be treated as "no requirement": do not start
    // or overwrite anything, just skip with a warning.
    ctx.logger?.warn?.(
      `[requirement] 自动续跑跳过：存在无法读取的需求目录 ${scan.corrupted.map((entry) => entry.id).join('、')}（ERR-STORE-010）`,
    )
    return
  }
  if (!probe || probe.status !== 'active') return
  if (probe.stage === 'ga' || probe.stage === 'cancelled') return
  if (!probe.autoDrive?.enabled || probe.autoDrive.paused) return
  if (deriveBlockedReasons(probe).length > 0) return
  if (probe.leadSessionID && probe.leadSessionID !== agent.id) return

  const cap = Math.max(1, Number(config.maxAutoContinuations) || CONFIG_DEFAULTS.maxAutoContinuations)
  const stageCap = Math.max(
    1,
    Number(config.maxStageAutoContinuations) || CONFIG_DEFAULTS.maxStageAutoContinuations,
  )
  const noProgressCap = Math.max(
    1,
    Number(config.maxNoProgressContinuations) || CONFIG_DEFAULTS.maxNoProgressContinuations,
  )
  // Unified state mutation entry: same state lock as every tool mutation (revision/events/archive
  // stay consistent); the old `:autodrive` lock bypassed `withState` and could lose updates.
  const outcome = await withStateDecision(
    controlDir,
    probe.id,
    {
      actor: 'system',
      action: 'autodrive.continue',
      detail: (state) => ({
        continuations: state.autoDrive.continuations,
        paused: state.autoDrive.paused,
        stageContinuations: state.autoDrive.stageContinuations ?? 0,
      }),
    },
    (state) => {
      if (!state.autoDrive.enabled || state.autoDrive.paused) {
        return { result: { kind: 'skip' }, commit: false }
      }
      if (deriveBlockedReasons(state).length > 0) {
        return { result: { kind: 'skip' }, commit: false }
      }
      if (state.leadSessionID && state.leadSessionID !== agent.id) {
        return { result: { kind: 'skip' }, commit: false }
      }
      if (state.autoDrive.continuations >= cap) {
        state.autoDrive.paused = true
        state.autoDrive.noProgressCount = 0
        state.autoDrive.pauseReason = 'total-budget'
        return { result: { kind: 'capped', id: state.id }, commit: true }
      }
      // Stage budget resets whenever the requirement advances to a different stage.
      if (state.autoDrive.stage !== state.stage) {
        state.autoDrive.stage = state.stage
        state.autoDrive.stageContinuations = 0
      }
      const stalled =
        state.autoDrive.lastRevision === state.revision && state.autoDrive.lastStage === state.stage
      state.autoDrive.noProgressCount = stalled ? state.autoDrive.noProgressCount + 1 : 0
      state.autoDrive.stageContinuations = (state.autoDrive.stageContinuations ?? 0) + 1
      state.autoDrive.continuations += 1
      // withState bumps revision after this callback returns; record the revision the saved state
      // will carry so the next round compares like-for-like.
      state.autoDrive.lastRevision = state.revision + 1
      state.autoDrive.lastStage = state.stage
      let pauseKind = ''
      if (state.autoDrive.noProgressCount >= noProgressCap) {
        state.autoDrive.paused = true
        state.autoDrive.noProgressCount = 0
        state.autoDrive.pauseReason = 'no-progress'
        pauseKind = 'stalled'
      } else if (state.autoDrive.stageContinuations >= stageCap) {
        state.autoDrive.paused = true
        state.autoDrive.pauseReason = 'stage-budget'
        pauseKind = 'stage-capped'
      }
      return {
        result: {
          kind: pauseKind || 'continue',
          id: state.id,
          stage: state.stage,
          stageContinuations: state.autoDrive.stageContinuations,
        },
        commit: true,
      }
    },
  )

  if (outcome.kind === 'skip') return
  if (outcome.kind === 'capped') {
    agent.followup(
      requirementMessage(
        `需求 ${outcome.id} 自动续跑已达到总上限 ${cap} 次，已暂停。请检查进展后用 /req-resume 恢复（总计数仅在显式 resetTotal 时清零）。`,
      ),
    )
    return
  }
  if (outcome.kind === 'stage-capped') {
    agent.followup(
      requirementMessage(
        `需求 ${outcome.id} 当前阶段（${outcome.stage}）自动续跑达到阶段预算 ${stageCap} 次，已暂停并等待人工检查。请说明进展或修复后用 /req-resume 恢复（阶段预算会重置）。`,
      ),
    )
    return
  }
  if (outcome.kind === 'stalled') {
    agent.followup(
      requirementMessage(
        `需求 ${outcome.id} 连续两次自动续跑没有进展，已暂停并等待人工检查。请说明阻塞点，或修复后用 /req-resume 恢复。`,
      ),
    )
    return
  }
  agent.followup(
    requirementMessage(
      [
        `继续执行需求 ${outcome.id}。`,
        `当前阶段：${outcome.stage}（${STAGE_META[outcome.stage]?.label ?? outcome.stage}）。`,
        '调用 `req_status` 查看门禁；如无真人阻塞，调用 `req_brief` 取得当前角色简报并按阶段连续执行。',
        '只有澄清提问、范围确认、评审争议、可行性不可行、热修授权需要找真人。',
      ].join('\n'),
    ),
  )
}

// --------------------------------------------------------------------------- shell seam

/**
 * Route gate commands through the Harness shell service when it is mounted, so `req_verify`
 * inherits the active sandbox policy; otherwise keep the direct-process fallback.
 */
function installShellRunner(ctx, config) {
  setShellRunner(async (command, cwd, timeoutMs) => {
    const shell = ctx.get?.('shell')
    if (typeof shell?.resolve !== 'function' || typeof shell?.execute !== 'function') {
      return directRunner(command, cwd, timeoutMs)
    }
    const started = Date.now()
    const spec = shell.resolve({
      command,
      workdir: cwd,
      timeoutMs: Math.min(timeoutMs, config.commandTimeoutMs),
      onExpiry: 'kill',
    })
    const handle = await shell.execute(spec)
    const result = await handle.result()
    const text = (collected) =>
      typeof collected === 'string'
        ? collected
        : typeof collected?.text === 'string'
          ? collected.text
          : ''
    return {
      exitCode: typeof result?.exitCode === 'number' ? result.exitCode : result?.timedOut ? 124 : 1,
      durationMs: Date.now() - started,
      stdout: text(result?.stdout),
      stderr:
        text(result?.stderr) ||
        (result?.timedOut ? `命令被超时终止（${result.timeoutMs ?? timeoutMs}ms）` : ''),
    }
  })
}

// --------------------------------------------------------------------------- plugin

/**
 * Install the requirement lifecycle on this profile.
 *
 * The tool surface, the `/req-*` commands and the two prompt sections are mounted on one Agent's
 * own scope (`agent.ctx`), never globally: a session that is not running a requirement preset pays
 * no schema and no command cost. GUI sessions are created under the default preset and only later
 * switched to a requirement one while still blank, so mounting follows the `agent-preset/selected`
 * event as well as `agent/created`, and a switch away unmounts again.
 *
 * @param ctx - plugin context carrying `tools`, `systemPrompt` and `commands`.
 * @param rawConfig - the row's `config`; unset fields fall back to {@link CONFIG_DEFAULTS}.
 */
export function apply(ctx, rawConfig = {}) {
  const config = { ...CONFIG_DEFAULTS, ...rawConfig }
  // Each load starts a fresh trace, so the file always describes the current process.
  try {
    rmSync(RUNTIME_LOG, { force: true })
  } catch {
    // diagnostics only
  }
  runtimeLogBytes = 0
  logRuntime('apply.start', { pid: process.pid, node: process.version, cwd: process.cwd() })
  if (config.enabled === false) {
    logRuntime('apply.disabled', {})
    ctx.logger?.info?.('[requirement] enabled: false，待命')
    return
  }

  installShellRunner(ctx, config)
  // Apply state-lock/redaction configuration once per plugin load. Invalid redaction patterns are
  // rejected here (ERR-CFG-001) instead of failing silently at display time.
  setStateLockOptions({
    timeoutMs: Number(config.stateLockTimeoutMs),
    staleMs: Number(config.stateLockStaleMs),
  })
  configureRedaction({ patterns: config.redactPatterns ?? [] })
  if (config.testDesignIsolation !== 'enforced' && config.testDesignIsolation !== 'legacy') {
    throw new Error(
      `[ERR-CFG-020] 配置值非法：testDesignIsolation=${String(config.testDesignIsolation)}（只允许 enforced / legacy）。`,
    )
  }
  if (!['light', 'balanced', 'strict'].includes(config.policy)) {
    throw new Error(
      `[ERR-CFG-020] 配置值非法：policy=${String(config.policy)}（只允许 light / balanced / strict；默认 strict）。`,
    )
  }
  if (!['off', 'risk'].includes(config.testDesignLeftShift)) {
    throw new Error(
      `[ERR-CFG-020] 配置值非法：testDesignLeftShift=${String(config.testDesignLeftShift)}（只允许 off / risk；默认 off）。`,
    )
  }
  const banner = makeBannerSource(config)
  const resolveLiveAgent = (sessionID) => {
    try {
      const registry = ctx.get?.('agents')
      const direct = registry?.get?.(sessionID)
      if (direct) return direct
      const list = registry?.list?.()
      if (Array.isArray(list)) {
        return list.find((entry) => entry?.id === sessionID || entry?.session?.id === sessionID)
      }
    } catch {
      return undefined
    }
    return undefined
  }
  const toolDefs = toolDefinitions(config, { ctx, resolveLiveAgent })
  const commands = commandTools(config)
  const mounts = new Map()
  /** Selections that arrived before their Agent was published (bounded + TTL, cleaned on dispose). */
  const pendingPresets = createPendingPresetCache({
    limit: config.pendingPresetLimit,
    ttlMs: config.pendingPresetTtlMs,
  })

  /** Teardown is best-effort: the owning scope may already be going away. */
  const disposeQuietly = (disposers) => {
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        // ignore
      }
    }
    disposers.length = 0
  }

  ctx.effect(() => () => {
    for (const entry of [...mounts.values()]) disposeQuietly(entry.disposers)
    mounts.clear()
  })

  /** Whether this preset owns the surface: roster presets or explicitly configured leadPresets.
   * `mountAllSessions` is kept for compatibility but no longer grants role permissions to
   * unknown presets (fail-closed, TODO 72/J11). */
  const presetIsOurs = (preset) =>
    isRequirementPreset(preset) ||
    (Array.isArray(config.leadPresets) && config.leadPresets.includes(preset))

  /** The live Agent registry, when the composition supplies one (test stubs and bare setups may not). */
  const agentRegistry = () => {
    try {
      const registry = ctx.get?.('agents')
      return typeof registry?.get === 'function' ? registry : undefined
    } catch {
      return undefined
    }
  }

  const liveAgents = () => {
    try {
      return agentRegistry()?.list?.() ?? []
    } catch {
      return []
    }
  }

  /**
   * Unmount one Agent: idempotent, and disposes commands, tools and prompt sections together, so
   * nothing of `req_*` survives in a session that left the requirement surface.
   */
  const unmount = (agent) => {
    const id = agent?.id
    const entry = id ? mounts.get(id) : undefined
    if (!entry) return false
    mounts.delete(id)
    disposeQuietly(entry.disposers)
    logRuntime('unmount', { id })
    return true
  }

  /**
   * A context that carries one Agent's scope tag but resolves services through THIS plugin's fiber.
   *
   * `agent.ctx.commands` throws (`cannot get property "commands" without inject`): no fiber on the
   * Agent's ancestor chain provides `commands`, while the plugin's own fiber does. A child context of
   * the plugin ctx that carries the Agent's scope symbol therefore resolves `commands` AND registers
   * into that Agent's scoped layer. Returns undefined when the Agent exposes no scope tag.
   */
  const commandContextFor = (agent) => {
    const tag = findScopeSymbol(agent?.ctx)
    if (tag === undefined) return undefined
    let value
    try {
      value = agent.ctx[tag]
    } catch {
      return undefined
    }
    if (value === undefined) return undefined
    return ctx.extend({ [tag]: value })
  }

  /** Symbol names along the context chain, for the degraded-mode diagnostic. */
  const describeScopeSymbols = (agent) => {
    try {
      const names = []
      for (let cursor = agent?.ctx; cursor !== null && cursor !== undefined; cursor = Object.getPrototypeOf(cursor)) {
        for (const symbol of Object.getOwnPropertySymbols(cursor)) names.push(String(symbol))
      }
      return names.length > 0 ? names.slice(0, 20).join(',') : '(no own symbols)'
    } catch (error) {
      return `(symbol scan failed: ${String(error?.message ?? error)})`
    }
  }

  /**
   * Mount one Agent on its own scope. Idempotent for the preset it was built for; a different
   * preset rebuilds every registration because the persona and banner closures are bound to the
   * role they were created for.
   *
   * Everything runs inside one outer guard: `agent/created` is a serial event, so an exception that
   * escapes here would roll the Agent's creation back.
   */
  const mount = (agent, scoped, preset) => {
    const disposers = []
    let tools = 0
    let sections = 0
    let commandCount = 0
    try {
      if (!agent?.id || !scoped) return false
      const existing = mounts.get(agent.id)
      if (existing) {
        if (existing.preset === preset) return true
        unmount(agent)
      }
      const role = roleForPreset(preset, { leadPresets: config.leadPresets })
      if (!role) {
        logRuntime('mount.skip', { id: agent.id, reason: 'unknown preset (fail-closed)' })
        return false
      }
      logRuntime('mount.start', {
        id: agent.id,
        preset: preset ?? null,
        hasTools: typeof scoped.tools?.register === 'function',
        scopeTag: findScopeSymbol(agent.ctx) !== undefined,
      })
      try {
        if (config.roleSections) {
          disposers.push(
            scoped.systemPrompt.section({
              name: SECTION_ROLE,
              order: SECTION_ORDER_ROLE,
              text: () => personaFor(role),
            }),
          )
          sections += 1
        }
        if (config.workflowSection) {
          disposers.push(
            scoped.systemPrompt.section({
              name: SECTION_WORKFLOW,
              order: SECTION_ORDER_WORKFLOW,
              text: (context) => banner(context?.agent ?? agent, role),
            }),
          )
          sections += 1
        }
        for (const definition of toolDefs) {
          disposers.push(scoped.tools.register(definition))
          tools += 1
        }
      } catch (error) {
        disposeQuietly(disposers)
        logRuntime('mount.fail', {
          id: agent.id,
          preset: preset ?? null,
          error: String(error?.stack ?? error),
        })
        ctx.logger?.warn?.(`[requirement] 挂载 ${agent.id} 失败：${error?.message ?? error}`)
        return false
      }
      // Commands are a downgrade, never a mount failure. They are registered through a carrier that
      // resolves `commands` from THIS plugin's fiber while carrying the Agent's scope tag, so the
      // registrations land in that Agent's scoped command layer.
      if (typeof commands?.length === 'number' && commands.length > 0) {
        try {
          const commandCtx = commandContextFor(agent)
          if (commandCtx === undefined) {
            logRuntime('mount.commands.fail', {
              id: agent.id,
              preset: preset ?? null,
              error: `no dsh.scope symbol on agent.ctx (symbols: ${describeScopeSymbols(agent)})`.slice(0, 300),
            })
          } else {
            for (const command of commands) {
              disposers.push(commandCtx.commands.register(command))
              commandCount += 1
            }
          }
        } catch (error) {
          logRuntime('mount.commands.fail', {
            id: agent.id,
            preset: preset ?? null,
            error: String(error?.stack ?? error),
          })
          ctx.logger?.warn?.(
            `[requirement] ${agent.id} 的 /req-* 命令挂载失败（工具已挂载）：${error?.message ?? error}`,
          )
        }
      }
      mounts.set(agent.id, { agent, role, preset, disposers })
      logRuntime('mount.ok', {
        id: agent.id,
        preset: preset ?? null,
        tools,
        commands: commandCount,
        sections,
      })
      return true
    } catch (error) {
      disposeQuietly(disposers)
      logRuntime('mount.fail', {
        id: agent?.id ?? null,
        preset: preset ?? null,
        error: String(error?.stack ?? error),
      })
      ctx.logger?.warn?.(`[requirement] 挂载 ${agent?.id} 失败：${error?.message ?? error}`)
      return false
    }
  }

  /** Mount one Agent on its own scope when its preset owns the surface. Never throws. */
  const mountIfOurs = (agent, preset) => {
    if (!agent?.id || !presetIsOurs(preset)) return false
    let scoped
    try {
      scoped = typeof agent.ctx?.tools?.register === 'function' ? agent.ctx : undefined
    } catch (error) {
      logRuntime('mount.skip', {
        id: agent.id,
        reason: `Agent scope probe threw: ${String(error?.stack ?? error)}`,
      })
      return false
    }
    if (!scoped) {
      logRuntime('mount.skip', { id: agent.id, reason: 'no Agent-level scope (agent.ctx.tools.register)' })
      ctx.logger?.warn?.('[requirement] 拿不到 Agent 级 scope，本会话未挂载需求工具')
      return false
    }
    try {
      return mount(agent, scoped, preset)
    } catch (error) {
      // `agent/created` is a serial event: an escaping exception would roll the creation back.
      logRuntime('mount.fail', {
        id: agent.id,
        preset: preset ?? null,
        error: String(error?.stack ?? error),
      })
      return false
    }
  }

  // A session created with a requirement preset gets the surface immediately. Under the GUI the
  // creation header is usually the default preset, so this is a fast path only.
  ctx.on('agent/created', (payload) => {
    const agent = payload?.agent
    if (!agent?.id) return
    try {
      const probe = probePreset(agent)
      const preset = probe.composed ?? probe.recorded ?? probe.header ?? pendingPresets.get(agent.id)
      const mounted = presetIsOurs(preset) ? mountIfOurs(agent, preset) : false
      if (mounted) pendingPresets.delete(agent.id)
      logRuntime('agent.created', { id: agent.id, ...probe, preset: preset ?? null, mounted })
      // TODO 44: before the isolated req-tester's first step, apply the Host tool-layer policy
      // when an active design-isolation assignment exists for this session/requirement.
      try {
        const role = roleForPreset(preset, { leadPresets: config.leadPresets })
        if (role === 'req-tester') {
          const runtime = resolveIsolationPolicyRuntime({
            hostCtx: ctx,
            probeAgent: agent,
            getAgent: resolveLiveAgent,
          })
          const bound = service.bindIsolationOnAgentCreated(
            controlDirFor(agent, config),
            agent.id,
            agent,
            runtime,
          )
          if (bound) {
            logRuntime('agent.created.isolation.bound', { id: agent.id, ...bound })
          }
        }
      } catch (error) {
        logRuntime('agent.created.isolation.fail', { id: agent.id, error: String(error?.stack ?? error) })
      }
    } catch (error) {
      logRuntime('agent.created.fail', { id: agent?.id, error: String(error?.stack ?? error) })
    }
  })

  /**
   * A preset can be selected after creation. The registry recomposes the Agent's scope first and
   * then appends `agent-preset/selected`. For a subagent spawned with an explicit preset this event
   * is appended during the child's `setup`, i.e. *before* the child is published in `agents`, so an
   * unresolved session id is remembered and redeemed by `agent/created`.
   */
  ctx.on('agent-preset/selected', (sessionId, agentPreset) => {
    try {
      if (typeof sessionId !== 'string') return
      const registry = agentRegistry()
      let agent = registry?.get?.(sessionId)
      const viaGet = !!agent
      if (!agent) {
        agent = registry?.list?.().find?.((entry) => entry?.id === sessionId || entry?.session?.id === sessionId)
      }
      const viaList = !!agent
      if (!agent) {
        pendingPresets.set(sessionId, agentPreset)
        logRuntime('preset.selected', { sessionId, preset: agentPreset, foundAgent: false, viaGet, viaList })
        return
      }
      logRuntime('preset.selected', { sessionId, preset: agentPreset, foundAgent: true, viaGet, viaList })
      if (presetIsOurs(agentPreset)) mountIfOurs(agent, agentPreset)
      else unmount(agent)
    } catch (error) {
      logRuntime('preset.selected.fail', {
        sessionId: String(sessionId),
        error: String(error?.stack ?? error),
      })
    }
  })

  // Safety net: an Agent whose preset only becomes knowable after creation is mounted on its next
  // status transition instead of waiting for another creation event.
  ctx.on('agent/status', (payload) => {
    const agent = payload?.agent
    if (!agent?.id || mounts.has(agent.id)) return
    try {
      const preset = presetOf(agent) ?? pendingPresets.get(agent.id)
      if (!presetIsOurs(preset)) return
      const mounted = mountIfOurs(agent, preset)
      if (mounted) pendingPresets.delete(agent.id)
      logRuntime('status.mount', {
        id: agent.id,
        status: payload?.status ?? null,
        preset: preset ?? null,
        mounted,
      })
    } catch (error) {
      logRuntime('status.mount.fail', { id: agent.id, error: String(error?.stack ?? error) })
    }
  })

  ctx.on('agent/disposed', (payload) => {
    pendingPresets.delete(payload?.agent?.id)
    unmount(payload?.agent)
  })

  logRuntime('apply.listeners', { agentsService: !!agentRegistry(), liveAgents: liveAgents().length })

  // A profile reload (or this plugin being loaded after the session existed) can arrive with live
  // requirement Agents: mount them now. One failing Agent must not keep the others unmounted.
  for (const agent of liveAgents()) {
    try {
      mountIfOurs(agent, presetOf(agent))
    } catch (error) {
      logRuntime('mount.fail', { id: agent?.id ?? null, preset: null, error: String(error?.stack ?? error) })
      ctx.logger?.warn?.(`[requirement] 补挂 ${agent?.id} 失败：${error?.message ?? error}`)
    }
  }

  installAutoDrive(ctx, config, (id) => mounts.get(id))

  ctx.logger?.info?.(
    `[requirement] 已启用：${toolDefs.length} 个 req_* 工具、${commands.length} 个命令，角色 preset ${ROLE_IDS.length} 个（仅挂载到需求流程 preset 的会话）`,
  )
  logRuntime('apply.ok', { tools: toolDefs.length, commands: commands.length })
}
