// Review isolation: reviewers must see only what the plugin hands them.
//
// Two layers are covered here:
// 1. Capability — the generated preset patch gives review presets no file, search, shell or
//    question tools, so a reviewer has no second information channel.
// 2. Delivery — `req_review_input` is the only material source, it is paginated, and the submission
//    gate refuses a review that did not read the complete, still-current delivery.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import * as service from '../lib/service/index.js'
import { loadState } from '../lib/store.js'
import { PRESET_BY_ROLE, REVIEW_ROLES } from '../roles.js'
import { clarificationMd, feasibilityMd, seedTechStackConfirmation, nfrApprovalExtras, NFR_FIXTURE_INAPPLICABLE } from './fixtures.mjs'
import { checklistForStage } from '../lib/constants.js'

const lead = { agent: 'req-lead', sessionID: 'ses_iso_lead' }
const clarifier = { agent: 'req-clarifier', sessionID: 'ses_iso_clarifier' }
const quality = { agent: 'req-quality-reviewer', sessionID: 'ses_iso_quality' }
const developer = { agent: 'req-developer', sessionID: 'ses_iso_dev' }

function reviewChecklist(stage) {
  return checklistForStage(stage, 'standard').map((item) => ({
    id: item.id,
    result: 'pass',
    evidence: 'clarification.md#§1 已核对',
  }))
}

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' })
}

function makeProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-requirement-isolation-'))
  git(dir, 'init')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test User')
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }, null, 2))
  writeFileSync(path.join(dir, 'index.js'), 'export function sum(a, b) {\n  return a + b;\n}\n')
  mkdirSync(path.join(dir, 'test'), { recursive: true })
  writeFileSync(path.join(dir, 'test', 'base.test.js'), '// baseline test\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-m', 'base')
  return dir
}

/** Drive one requirement into `clarification_review`. */
async function toClarificationReview(project, autoDrive = false) {
  const created = await service.createRequirement(project, lead, {
    description: '增加减法函数 subtract(a, b)，输入两个数字返回差。',
    codeDir: project,
    proposer: 'tester',
    autoDrive,
  })
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0]
  await seedTechStackConfirmation(service, project, lead, clarifier, id)
  await service.questionAction(project, clarifier, {
    action: 'add',
    requirementId: id,
    questions: [{ text: '非数字怎么处理？', why: '定验收边界', blocking: true }],
  })
  await service.questionAction(project, lead, {
    action: 'answer',
    requirementId: id,
    answers: [{ questionId: 'Q-002', answer: '抛出 TypeError。' }],
  })
  await service.questionAction(project, lead, {
    action: 'dispose',
    requirementId: id,
    questionId: 'Q-002',
    disposition: 'incorporated',
    refs: ['REQ-001'],
  })
  await service.artifactAction(project, clarifier, {
    requirementId: id,
    kind: 'clarification',
    content: clarificationMd,
  })
  await service.artifactAction(project, clarifier, {
    requirementId: id,
    kind: 'feasibility',
    content: feasibilityMd,
  })
  await service.confirmScope(project, lead, {
    requirementId: id,
    confirmedBy: 'tester',
    note: '范围已确认',
    feasibilityConditionsAccepted: true,
  })
  await service.advance(project, lead, { requirementId: id })
  return id
}

/** Move the fabricated requirement to a later review stage and drop leftover later-stage files. */
function stageWithFiles(project, id, stage, files) {
  const dir = path.join(project, ".requirements", id)
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content)
  const state = loadState(project, id)
  state.stage = stage
  writeFileSync(path.join(dir, "state.json"), JSON.stringify(state, null, 2))
  return loadState(project, id)
}

/** Read every page, exactly as a reviewer must. */
async function readAllPages(project, actor, requirementId) {
  const pages = []
  for (let part = 0; part < 64; part += 1) {
    const page = await service.reviewInput(project, actor, { requirementId, part })
    pages.push(page)
    const match = /第 (\d+)\/(\d+) 页/.exec(page)
    assert.ok(match, `missing paging header: ${page.slice(0, 120)}`)
    if (Number(match[1]) >= Number(match[2])) return pages
  }
  throw new Error('pagination did not terminate')
}

test('review presets cannot read anything: no file, search, shell or question tools', () => {
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  const forbidden = [
    'tool-fs',
    'tool-fs-search',
    'tool-bash',
    'tool-pwsh',
    'tool-jobs',
    'tool-ask-user',
    'agent-instructions',
    'tool-subagent',
    'skill-filesystem',
  ]
  for (const role of REVIEW_ROLES) {
    const preset = PRESET_BY_ROLE[role]
    const start = patch.indexOf(`id: preset-${preset}`)
    assert.ok(start >= 0, `preset ${preset} missing from the patch`)
    const next = patch.indexOf('    - id: preset-', start + 10)
    const block = patch.slice(start, next === -1 ? undefined : next)
    for (const tool of forbidden) {
      assert.ok(
        !block.includes(tool),
        `${preset} must not mount ${tool}; review presets are capability-isolated`,
      )
    }
    assert.ok(block.includes("name: '@deepseek-ai/dsh-tool-todo'"), `${preset} keeps its planning tool`)
  }
})

test('the review material is only the designated local sources', () => {
  const project = makeProject()
  return toClarificationReview(project).then(async (id) => {
    const state = loadState(project, id)
    const material = service.buildReviewMaterial(state, 'clarification_review', 'req-quality-reviewer')
    const text = material.text
    assert.match(text, /评审输入（插件提供的唯一材料来源）/)
    assert.match(text, /澄清问答（qa\.md）/)
    assert.match(text, /非数字怎么处理/)
    assert.match(text, /澄清件（clarification\.md）/)
    assert.match(text, /REQ-001/)
    assert.match(text, /可行性评估（feasibility\.md）/)
    assert.match(text, /归档状态/)
    // Nothing beyond the designated sources may appear.
    assert.doesNotMatch(text, /一阶段设计|design-p1/)
    assert.doesNotMatch(text, /export function sum/, 'repo file contents must not leak')
    assert.doesNotMatch(text, /dev-report|test-report/)
    assert.deepEqual(material.sources, [
      'state.json',
      'requirement.md',
      'qa.md',
      'clarification-packet.json',
      'nfr.applicability',
      'clarification.md',
      'feasibility.md',
      'docs/<需求ID>/',
    ])
  })
})

test('a review without any delivered material is rejected', async () => {
  const project = makeProject()
  const id = await toClarificationReview(project)
  await assert.rejects(
    () =>
      service.reviewSubmit(project, quality, {
        requirementId: id,
        stage: 'clarification_review',
        decision: 'approved',
        summary: '看起来没问题',
        feasibilityConfirmed: true,
        checklist: reviewChecklist('clarification_review'),
        ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
      }),
    /必须先调用 req_review_input/,
  )
})

test('pagination covers the whole material without gaps or overlap', async () => {
  const project = makeProject()
  const id = await toClarificationReview(project)
  const pages = await readAllPages(project, quality, id)
  assert.ok(pages.length >= 1)
  const bodies = pages.map((page) => page.slice(page.indexOf('\n\n') + 2))
  const state = loadState(project, id)
  const material = service.buildReviewMaterial(state, 'clarification_review', 'req-quality-reviewer')
  assert.equal(bodies.join(''), material.text, 'pages must reconstruct the material exactly')
  for (let index = 0; index < pages.length; index += 1) {
    assert.match(pages[index], new RegExp(`第 ${index + 1}/${pages.length} 页`))
  }
})

test('submitting before reading every page is rejected', async () => {
  const project = makeProject()
  const id = await toClarificationReview(project)
  // Force a multi-page delivery so a partial read is observable.
  const first = await service.reviewInput(project, quality, {
    requirementId: id,
    part: 0,
    pageChars: 2000,
  })
  const total = Number(/第 1\/(\d+) 页/.exec(first)[1])
  assert.ok(total > 1, 'fixture should span several pages at 2000 chars')
  await assert.rejects(
    () =>
      service.reviewSubmit(project, quality, {
        requirementId: id,
        stage: 'clarification_review',
        decision: 'approved',
        summary: '只看了第一页',
        feasibilityConfirmed: true,
        checklist: reviewChecklist('clarification_review'),
        ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
      }),
    /评审材料没有取完/,
  )
})

test('changing the reviewed content invalidates delivered material', () => {
  // A frozen scope blocks rewriting the artifact inside the domain, so the staleness rule is
  // asserted directly against the gate with the two hashes a real submit would compare.
  const delivery = {
    stage: 'clarification_review',
    reviewer: 'req-quality-reviewer',
    artifactHash: 'hash-before',
    digest: 'digest-1',
    sources: [],
    totalParts: 2,
    partsRead: [0, 1],
    firstDeliveredAt: '2026-01-01T00:00:00.000Z',
    lastDeliveredAt: '2026-01-01T00:00:00.000Z',
  }
  const state = { reviewInputs: [delivery] }
  assert.throws(
    () => service.assertReviewInput(state, 'clarification_review', 'req-quality-reviewer', 'hash-after'),
    /材料已失效/,
  )
  assert.equal(
    service.assertReviewInput(state, 'clarification_review', 'req-quality-reviewer', 'hash-before').digest,
    'digest-1',
  )
  const partial = { ...state, reviewInputs: [{ ...delivery, partsRead: [0] }] }
  assert.throws(
    () => service.assertReviewInput(partial, 'clarification_review', 'req-quality-reviewer', 'hash-before'),
    /没有取完/,
  )
  const missing = { reviewInputs: [] }
  assert.throws(
    () => service.assertReviewInput(missing, 'clarification_review', 'req-quality-reviewer', 'hash-before'),
    /必须先调用 req_review_input/,
  )
})

test('a reviewer who read the complete material can decide', async () => {
  const project = makeProject()
  const id = await toClarificationReview(project)
  await readAllPages(project, quality, id)
  const result = await service.reviewSubmit(project, quality, {
    requirementId: id,
    stage: 'clarification_review',
    decision: 'approved',
    summary: '范围、验收、NFR、可行性与归档均已核对。',
    feasibilityConfirmed: true,
    checklist: reviewChecklist('clarification_review'),
        ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
  })
  assert.match(result, /approved/)
  const state = loadState(project, id)
  const submission = state.reviews[0].submissions[0]
  assert.ok(submission.inputDigest, 'the submission records the material digest it was based on')
  const reviewFile = readFileSync(
    path.join(project, '.requirements', id, 'reviews', 'clarification_review-r1.md'),
    'utf8',
  )
  assert.match(reviewFile, /评审依据（插件提供的材料摘要）/)
  assert.match(reviewFile, new RegExp(submission.inputDigest.slice(0, 16)))
})

test('only the designated reviewer of the current stage can fetch material', async () => {
  const project = makeProject()
  const id = await toClarificationReview(project)
  await assert.rejects(
    () => service.reviewInput(project, lead, { requirementId: id }),
    /只允许/,
  )
  await assert.rejects(
    () => service.reviewInput(project, developer, { requirementId: id }),
    /只允许/,
  )
  await assert.rejects(
    () => service.reviewInput(project, clarifier, { requirementId: id }),
    /只允许/,
  )
})

test('code review material carries the diff, evidence and AGENTS.md — not the whole repo', async () => {
  const project = makeProject()
  const id = await toClarificationReview(project)
  // Fabricate the artifacts and commits a code review would consume.
  const state = loadState(project, id)
  const dir = path.join(project, '.requirements', id)
  writeFileSync(path.join(dir, 'design-p2.md'), '# 二阶段设计\n\nFP-001 → MOD-1 → WB-1\n')
  writeFileSync(path.join(dir, 'dev-report.md'), '# 开发报告\n\n实现了 subtract。\n')
  writeFileSync(path.join(dir, 'agents-guide.md'), '# AGENTS.md\n\n## 模块\n\nindex.js\n')
  state.baseCommit = git(project, 'rev-parse', 'HEAD').trim()
  state.stage = 'code_review'
  writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state, null, 2))

  writeFileSync(
    path.join(project, 'index.js'),
    'export function sum(a, b) {\n  return a + b;\n}\n\nexport function subtract(a, b) {\n  return a - b;\n}\n',
  )
  writeFileSync(path.join(project, 'test', 'subtract.test.js'), '// subtract tests\n')
  git(project, 'add', '.')
  git(project, 'commit', '-m', 'add subtract')

  const material = service.buildReviewMaterial(
    loadState(project, id),
    'code_review',
    'req-code-reviewer',
  )
  assert.match(material.text, /代码改动（base\.\.HEAD，统一 diff）/)
  assert.match(material.text, /\+.*subtract/)
  assert.match(material.text, /AGENTS\.md/)
  assert.match(material.text, /验证证据/)
  // Only changed files appear; unrelated repo content does not.
  assert.match(material.text, /index\.js/)
  assert.doesNotMatch(material.text, /package\.json\n/)

  const testMaterial = service.buildReviewMaterial(
    loadState(project, id),
    'test_code_review',
    'req-code-reviewer',
  )
  assert.match(testMaterial.text, /测试代码改动（仅测试文件）/)
  assert.match(testMaterial.text, /test\/subtract\.test\.js/)
  assert.doesNotMatch(testMaterial.text, /\+\s*export function subtract/)
})

test('the GA analyst gets a project-independent digest and must read it first', async () => {
  const project = makeProject()
  const id = await toClarificationReview(project)
  const dir = path.join(project, '.requirements', id)
  const state = loadState(project, id)
  state.stage = 'ga_analysis'
  writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state, null, 2))
  const analyst = { agent: 'req-improvement-analyst', sessionID: 'ses_iso_analyst' }

  await assert.rejects(
    () =>
      service.improvementAction(project, analyst, {
        requirementId: id,
        action: 'submit',
        items: [],
      }),
    /必须先调用 req_review_input/,
  )

  const pages = await readAllPages(project, analyst, id)
  const text = pages.join('\n')
  assert.match(text, /生命周期摘要（唯一材料来源）/)
  assert.doesNotMatch(text, /\.requirements/)
  assert.doesNotMatch(text, /\.md/)
  assert.doesNotMatch(text, /REQ-\d{8}-\d{3}/)
  assert.match(text, /评审轮次与意见分布/)

  await assert.rejects(
    () =>
      service.improvementAction(project, analyst, {
        requirementId: id,
        action: 'submit',
        items: [],
      }),
    /ERR-GA-002/,
  )
  const result = await service.improvementAction(project, analyst, {
    requirementId: id,
    action: 'submit',
    items: [],
    rationale: '已逐条核对生命周期摘要与已有改进项清单，未发现与项目无关的可复用通用模式。',
  })
  assert.match(result, /未发现与项目无关的通用改进项/)
})

test('an upstream author reviews against its own frozen output, never a later design', async () => {
  const project = makeProject()
  const id = await toClarificationReview(project)
  // Leftovers from an earlier cycle: later-stage products exist on disk and in the archive.
  const state = stageWithFiles(project, id, "design_p1_review", {
    "design-p1.md": "# 一阶段设计\n\nFP-001 → TP-001\n",
    "design-p2.md": "# 二阶段设计（上一轮遗留）\n\nMOD-9 不应被评审人看到\n",
    "dev-report.md": "# 开发报告（上一轮遗留）\n\n实现细节不应被评审人看到\n",
    "test-plan.md": "# 测试计划（上一轮遗留）\n",
  })

  const material = service.buildReviewMaterial(state, "design_p1_review", "req-clarifier")
  assert.match(material.text, /你的上游基线（你自己上一阶段的冻结产出）/)
  assert.match(material.text, /clarification\.md/, "the clarifier's own frozen clarification is the baseline")
  assert.match(material.text, /feasibility\.md/)
  assert.match(material.text, /一阶段设计（design-p1\.md）/, "the artifact under review is present")
  for (const later of ["design-p2", "二阶段设计", "MOD-9", "dev-report", "test-plan"]) {
    assert.ok(!material.text.includes(later), `later-stage product leaked into the material: ${later}`)
  }
  // The archive status only reports in-scope files, so leftover file names cannot leak either.
  // The archive status is scoped to in-scope files and reports their real state.
  assert.match(material.text, /- design-p1\.md：(已归档|未归档)/)
  assert.ok(!material.text.includes("design-p2.md："))

  // The brief handed to the upstream author points at the artifact under review only.
  const brief = await (await import("../lib/service/index.js")).getBrief(project, clarifier, { requirementId: id, role: "req-clarifier" })
  assert.match(brief, /design-p1\.md/)
  assert.ok(!brief.includes("design-p2.md"), "brief must not list a later design artifact")
  assert.match(brief, /以上一阶段你自己的冻结产出/)
})

test('the P1 designer reviewing P2 sees its own design plus the design under review only', async () => {
  const project = makeProject()
  const id = await toClarificationReview(project)
  const state = stageWithFiles(project, id, "design_p2_review", {
    "design-p1.md": "# 一阶段设计\n\nFP-001 → TP-001\n",
    "design-p2.md": "# 二阶段设计\n\nFP-001 → MOD-1 → WB-1\n",
    "dev-report.md": "# 开发报告（遗留）\n",
    "test-report.md": "# 测试报告（遗留）\n",
  })

  const material = service.buildReviewMaterial(state, "design_p2_review", "req-designer-p1")
  assert.match(material.text, /你的上游基线/)
  assert.match(material.text, /- design-p1\.md/)
  assert.match(material.text, /二阶段设计（design-p2\.md）/)
  for (const later of ["dev-report", "test-report", "WB-9"]) {
    assert.ok(!material.text.includes(later), `later-stage product leaked: ${later}`)
  }

  // The independent reviewer of the same stage has no baseline of its own.
  const independent = service.buildReviewMaterial(state, "design_p2_review", "req-reviewer-p2")
  assert.ok(!independent.text.includes("你的上游基线"))
  assert.match(independent.text, /二阶段设计（design-p2\.md）/)
  assert.ok(!independent.text.includes("dev-report"))
})

test('a later design artifact never enters an earlier review delivery', () => {
  // Unit-level defence: the scope rule that guards every source selection.
  assert.equal(service.isArtifactInScope("design-p2.md", "design_p1_review"), false)
  assert.equal(service.isArtifactInScope("design-p1.md", "design_p1_review"), true)
  assert.equal(service.isArtifactInScope("dev-report.md", "design_p2_review"), false)
  assert.equal(service.isArtifactInScope("test-plan.md", "code_review"), false)
  assert.equal(service.isArtifactInScope("requirement.md", "clarification_review"), true)
  assert.equal(service.reviewerBaseline({ stage: "design_p1_review" }, "req-clarifier").stage, "clarifying")
  assert.equal(service.reviewerBaseline({ stage: "design_p1_review" }, "req-quality-reviewer"), undefined)
  assert.equal(service.reviewerBaseline({ stage: "design_p2_review" }, "req-designer-p1").files[0], "design-p1.md")
  assert.equal(service.reviewerBaseline({ stage: "code_review" }, "req-code-reviewer"), undefined)
})
