// P0/P1 simple-mode defects found by the read-only audit:
//
// AUD-01 a simple-mode change request reopens `simple_design`, so the CR guard must not block the
//        simple review stages (otherwise the CR can never be closed);
// AUD-02 switching to simple with unanswered blocking questions would strand them;
// AUD-03 `code_review` must accept a re-submitted `agents-guide` (CR-10 rework);
// AUD-04 `req_verify` must work in the review stages, for that stage's author only;
// AUD-05 `req_brief` input files must resolvable by execution mode and existence;
// AUD-07 a change request clears the artifact registry, so a stale design on disk must fail the gate;
// AUD-08 the improvement `stage` whitelist must know the simple-mode stages;
// AUD-11 `req_mode` is idempotent and an untouched `simple_design` may fall back to standard.
//
// Every case also pins the standard-mode direction where behaviour must not change.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { canAdvance } from "../lib/gates.js";
import { validateGenericItem, submitImprovements } from "../lib/improvements.js";
import { currentBranch, ensureGitWorkspace } from "../lib/git.js";
import { TEMPLATES } from "../lib/constants.js";
import { sha256 } from "../lib/util.js";
import { buildToolchainFixture } from "./fixtures.mjs";

// The verify cases run a configured command through a shell, so the interpreter that started this
// test must be reachable by name.
process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;

const lead = { agent: "req-lead", sessionID: "ses_p0_lead" };
const designer = { agent: "req-designer-p2", sessionID: "ses_p0_designer" };
const developer = { agent: "req-developer", sessionID: "ses_p0_developer" };
const tester = { agent: "req-tester", sessionID: "ses_p0_tester" };

const SIMPLE_DESIGN = TEMPLATES["simple-design"];

const AGENTS_GUIDE = `# AGENTS.md

## 1. 项目概览

这是一个最小 JavaScript 代码生成 harness，入口为 index.js，运行时为 Node 20+，主要能力是导出纯函数并提供测试。

## 2. 架构与插件契约

核心为纯函数模块；扩展契约包括插件 id、hooks、order、dependencies、setup/teardown。新增能力应通过模块导出与测试接入，不修改无关模块。

## 3. 目录与入口

- index.js：模块入口
- test/：测试目录
- package.json：构建与测试命令

## 4. 构建与测试

- 构建：npm run build（node --check index.js）
- 测试：npm test（node --test）
- 回归：先跑 npm test，再检查 test/ 下新增用例。

## 5. 编码约束

必须保持纯函数、无副作用；禁止修改无关模块；错误必须显式抛出；不要引入第三方依赖。

## 6. 扩展点与常见修改路径

新增函数时修改 index.js 并在 test/ 增加测试；复用现有导出方式；修改流程时同步更新调用方与回归测试。

${buildToolchainFixture("## 7. 构建与工具链约定")}
`;

function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-p0-"));
}

/** A state file accepted by `saveState`/`loadState`. */
function stateFor(dir) {
  return {
    schemaVersion: 1,
    id: "REQ-20261203-001",
    title: "简易模式 P0 缺陷",
    description: "简易模式 P0 缺陷",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: path.join(dir, "project"),
    branch: "req/REQ-20261203-001",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: 0,
    stage: "clarifying",
    status: "active",
    blockedOn: null,
    scope: { frozen: false, baselineRequirementIds: [] },
    feasibility: { conditions: [], confirmedByReviewer: false },
    artifacts: {},
    questions: [],
    reviews: [],
    defects: [],
    evidence: [],
    changes: [],
    escalations: [],
    config: { commands: {}, autoDetected: false },
    gaAnalysis: { status: "pending", itemIds: [], attempts: 0 },
    autoDrive: {
      enabled: false,
      paused: false,
      continuations: 0,
      noProgressCount: 0,
      lastRevision: 0,
      lastStage: "",
    },
    history: [],
  };
}

function persistenceDir(state) {
  return path.join(state.controlDir, ".requirements", state.id);
}

function save(state) {
  const dir = persistenceDir(state);
  mkdirSync(dir, { recursive: true });
  if (!existsSync(state.codeDir)) mkdirSync(state.codeDir, { recursive: true });
  saveState(state);
  return state;
}

function designFile(state) {
  return path.join(persistenceDir(state), "design-simple.md");
}

/** Write the merged design and register it, exactly like a successful `req_artifact`. */
function writeMergedDesign(state, content = SIMPLE_DESIGN) {
  const file = designFile(state);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
  state.artifacts["simple-design"] = {
    kind: "simple-design",
    path: file,
    sha256: sha256(content),
    submittedAt: new Date().toISOString(),
    submittedBy: "req-designer-p2",
    version: (state.artifacts["simple-design"]?.version ?? 0) + 1,
  };
  saveState(state);
  return sha256(content);
}

/** An approved unified review bound to exactly that merged design. */
function approveSimpleReview(state, hash) {
  const now = new Date().toISOString();
  state.reviews.push({
    stage: "simple_review",
    round: 1,
    artifactKind: "simple-design",
    artifactHash: hash,
    requiredReviewers: ["req-quality-reviewer"],
    submissions: [
      {
        reviewer: "req-quality-reviewer",
        decision: "approved",
        summary: "统一评审通过：范围、验收、FP→TP、NFR 与可行性逐项核对。",
        submittedAt: now,
        artifactHash: hash,
        feasibilityConfirmed: true,
        findingIds: [],
        checklist: [],
      },
    ],
    findings: [],
    status: "approved",
    startedAt: now,
    updatedAt: now,
  });
  saveState(state);
}

// ------------------------------------------------------------------------------------- AUD-01

test("AUD-01: an open change request does not block the simple-mode design stages", async () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "simple_review" });
  writeMergedDesign(state);

  const opened = await service.changeAction(dir, lead, {
    requirementId: state.id,
    action: "open",
    description: "范围调整：输入改为两个数字字符串。",
    impact: "scope",
  });
  assert.match(opened, /简易设计阶段/);

  let current = loadState(dir, state.id);
  assert.equal(current.stage, "simple_design", "simple mode reopens the merged design");
  assert.equal(current.mode, "simple");

  // The change request invalidated the registry: the designer resubmits the merged design.
  await service.artifactAction(dir, designer, {
    requirementId: state.id,
    kind: "simple-design",
    content: SIMPLE_DESIGN,
  });
  current = loadState(dir, state.id);
  const gate = canAdvance(current);
  assert.ok(
    gate.blockers.every((item) => !item.includes("未关闭的变更请求")),
    `the open CR must not block simple_design: ${gate.blockers.join(" | ")}`,
  );
  assert.equal(gate.blockers.length, 0, `simple_design should be advanceable: ${gate.blockers.join(" | ")}`);

  await service.advance(dir, lead, { requirementId: state.id });
  current = loadState(dir, state.id);
  assert.equal(current.stage, "simple_review");

  // Closing before the unified review approves the current hash is refused.
  await assert.rejects(
    () => service.changeAction(dir, lead, { requirementId: state.id, action: "close" }),
    /简易评审尚未完成/,
  );

  approveSimpleReview(current, sha256(SIMPLE_DESIGN));
  current = loadState(dir, state.id);
  const reviewGate = canAdvance(current);
  assert.equal(reviewGate.blockers.length, 0, `simple_review should pass: ${reviewGate.blockers.join(" | ")}`);

  const closed = await service.changeAction(dir, lead, {
    requirementId: state.id,
    action: "close",
  });
  assert.match(closed, /已关闭/);
  current = loadState(dir, state.id);
  assert.equal(current.changes[0].status, "closed");
  assert.equal(current.stage, "development", "closing the CR resumes development");

  // Standard mode keeps the old, stricter guard: an open CR blocks design_p1.
  const standardDir = makeDir();
  const standard = save({ ...stateFor(standardDir), stage: "design_p1" });
  standard.changes.push({
    id: "CR-001",
    description: "范围调整",
    impact: "scope",
    requirementIds: [],
    status: "open",
    openedAt: new Date().toISOString(),
  });
  saveState(standard);
  assert.ok(
    canAdvance(loadState(standardDir, standard.id)).blockers.some((item) =>
      item.includes("未关闭的变更请求"),
    ),
    "standard mode still blocks an open CR outside the clarification stages",
  );
});

// ------------------------------------------------------------------------------------- AUD-02

test("AUD-02: switching to simple mode is refused while blocking questions are unanswered", async () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), stage: "clarifying" });
  state.questions.push({
    id: "Q-001",
    text: "输入是否允许字符串？",
    why: "决定输入校验范围",
    blocking: true,
    status: "open",
  });
  state.blockedOn = "human_question";
  saveState(state);

  await assert.rejects(
    () => service.setMode(dir, lead, { requirementId: state.id, action: "set", mode: "simple" }),
    /阻塞澄清问题未回答[\s\S]*req_question\(action="answer"\)/,
    "the refusal must name the way out",
  );
  let current = loadState(dir, state.id);
  assert.equal(current.mode ?? "standard", "standard", "a refused switch changes nothing");
  assert.equal(current.stage, "clarifying");

  await service.questionAction(dir, lead, {
    requirementId: state.id,
    action: "answer",
    answers: [{ questionId: "Q-001", answer: "只接受数字；字符串不转换。" }],
  });
  const switched = await service.setMode(dir, lead, {
    requirementId: state.id,
    action: "set",
    mode: "simple",
  });
  assert.match(switched, /已选择简易模式/);
  current = loadState(dir, state.id);
  assert.equal(current.mode, "simple");
  assert.equal(current.stage, "simple_design");
});

// ------------------------------------------------------------------------------------- AUD-03

test("AUD-03: code_review lets the developer re-submit the AGENTS.md guide", async () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "code_review" });

  const text = await service.artifactAction(dir, developer, {
    requirementId: state.id,
    kind: "agents-guide",
    content: AGENTS_GUIDE,
  });
  assert.match(text, /已提交 agents-guide/);
  assert.ok(existsSync(path.join(state.codeDir, "AGENTS.md")), "the repository guide is written");
  const current = loadState(dir, state.id);
  assert.equal(current.artifacts["agents-guide"].version, 1);

  // The allow-list stays narrow: another stage's artifact is still rejected here.
  await assert.rejects(
    () =>
      service.artifactAction(dir, developer, {
        requirementId: state.id,
        kind: "test-plan",
        content: TEMPLATES["test-plan"],
      }),
    /只允许提交：dev-report、agents-guide/,
  );
});

// ------------------------------------------------------------------------------------- AUD-04

test("AUD-04: req_verify works in code_review/test_code_review for that stage's author only", async () => {
  const dir = makeDir();
  const repo = path.join(dir, "repo");
  mkdirSync(repo, { recursive: true });
  ensureGitWorkspace(repo);

  const state = save({
    ...stateFor(dir),
    codeDir: repo,
    branch: currentBranch(repo),
    stage: "code_review",
    config: {
      commands: { functional: 'node -e "process.exit(0)"' },
      autoDetected: false,
    },
  });

  const devText = await service.verify(dir, developer, {
    requirementId: state.id,
    names: ["functional"],
  });
  assert.match(devText, /全部命令通过/);
  let current = loadState(dir, state.id);
  assert.equal(current.evidence.length, 1);
  assert.equal(current.evidence[0].kind, "functional");
  assert.equal(current.evidence[0].exitCode, 0);

  await assert.rejects(
    () => service.verify(dir, tester, { requirementId: state.id, names: ["functional"] }),
    /只允许本阶段作者 req-developer/,
    "a code review is reopened only by the developer",
  );

  current.stage = "test_code_review";
  saveState(current);
  await assert.rejects(
    () => service.verify(dir, developer, { requirementId: state.id, names: ["functional"] }),
    /只允许本阶段作者 req-tester/,
    "a test-code review is reopened only by the tester",
  );
  const testerText = await service.verify(dir, tester, {
    requirementId: state.id,
    names: ["functional"],
  });
  assert.match(testerText, /全部命令通过/);

  current = loadState(dir, state.id);
  current.stage = "test_design";
  saveState(current);
  await assert.rejects(
    () => service.verify(dir, developer, { requirementId: state.id, names: ["functional"] }),
    /此操作要求阶段/,
    "a stage without verification evidence still refuses req_verify",
  );
});

// ------------------------------------------------------------------------------------- AUD-05

test("AUD-05: simple-mode brief input files never include standard-mode deliverables", () => {
  const sourceDir = makeDir();
  const simple = save({ ...stateFor(sourceDir), mode: "simple", stage: "development" });
  const simpleBrief = service.briefText(simple, "req-developer");
  const simpleSection = simpleBrief.split("## 输入文件")[1].split("## 本角色动作")[0];
  assert.match(simpleSection, /design-simple\.md/, "the merged design is the design input");
  for (const missing of ["clarification.md", "feasibility.md", "design-p1.md", "design-p2.md"]) {
    assert.ok(
      !simpleSection.includes(missing),
      `${missing} does not exist in simple mode:\n${simpleSection}`,
    );
  }
  assert.match(
    simpleSection,
    /design-simple\.md.*（尚未产生）/,
    "a not-yet-produced simple-mode file is marked instead of silently listed",
  );

  // Standard mode keeps the exact old list: no mode filtering, no existence annotation.
  const standardDir = makeDir();
  const standard = save({ ...stateFor(standardDir), stage: "development" });
  const standardSection = service.briefText(standard, "req-developer").split("## 输入文件")[1].split("## 本角色动作")[0];
  for (const expected of ["clarification.md", "design-p1.md", "design-p2.md"]) {
    assert.ok(standardSection.includes(expected), `standard mode keeps ${expected}`);
  }
  assert.ok(!standardSection.includes("（尚未产生）"), "standard mode keeps its unannotated list");
});

// ------------------------------------------------------------------------------------- AUD-07

test("AUD-07: a change request invalidates the registered merged design until it is resubmitted", async () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "simple_design" });
  writeMergedDesign(state);
  assert.equal(canAdvance(loadState(dir, state.id)).blockers.length, 0);

  await service.changeAction(dir, lead, {
    requirementId: state.id,
    action: "open",
    description: "范围调整：补充负数输入示例。",
    impact: "scope",
  });
  const current = loadState(dir, state.id);
  assert.equal(current.stage, "simple_design");
  assert.ok(existsSync(designFile(current)), "the plugin never deletes or renames the user's file");
  const check = canAdvance(current);
  assert.ok(
    check.blockers.some((item) => item.includes("已失效")),
    `a stale merged design must not pass the gate: ${check.blockers.join(" | ")}`,
  );

  await service.artifactAction(dir, designer, {
    requirementId: state.id,
    kind: "simple-design",
    content: SIMPLE_DESIGN,
  });
  assert.equal(
    canAdvance(loadState(dir, state.id)).blockers.length,
    0,
    "re-submitting the merged design restores the gate",
  );

  // Standard mode keeps its disk-only check: no registry requirement is added there.
  const standardDir = makeDir();
  const standard = save({ ...stateFor(standardDir), stage: "design_p1" });
  writeFileSync(
    path.join(persistenceDir(standard), "design-p1.md"),
    TEMPLATES["design-p1"],
    "utf8",
  );
  assert.ok(
    canAdvance(loadState(standardDir, standard.id)).blockers.every(
      (item) => !item.includes("已失效"),
    ),
    "standard mode does not require the artifact registry",
  );
});

// ------------------------------------------------------------------------------------- AUD-08

test("AUD-08: the improvement stage whitelist accepts the simple-mode stages", () => {
  const item = {
    genericTitle: "合并设计阶段缺少可测试性检查",
    stage: "simple_review",
    category: "testability",
    genericPattern:
      "合并设计的统一评审未检查依赖是否可注入，导致超时与重试场景难以进行确定性验证",
    rootCause: "统一评审清单缺少可测试性条目",
    recommendation: "在统一评审清单增加可测试性检查项并给出证据要求",
    target: "rubric",
    priority: "P1",
    maxSeverity: "major",
    occurrences: 1,
  };
  assert.deepEqual(validateGenericItem(item, []), []);
  assert.deepEqual(validateGenericItem({ ...item, stage: "simple_design" }, []), []);
  assert.deepEqual(validateGenericItem({ ...item, stage: "clarifying" }, []), []);

  const errors = validateGenericItem({ ...item, stage: "not_a_stage" }, []);
  assert.ok(
    errors.some(
      (error) =>
        error.includes("非法 stage：not_a_stage") &&
        error.includes("simple_review") &&
        error.includes("testing"),
    ),
    "the error must list every allowed value",
  );

  // End-to-end through the same writer `req_improvement(submit)` uses.
  const dir = makeDir();
  process.env.REQ_IMPROVEMENTS_DIR = path.join(dir, "improvements");
  try {
    const state = save(stateFor(dir));
    const result = submitImprovements(state, [item]);
    assert.equal(result.failures.length, 0, JSON.stringify(result.failures));
    assert.equal(result.accepted.length, 1);
    assert.equal(result.accepted[0].stage, "simple_review");
  } finally {
    delete process.env.REQ_IMPROVEMENTS_DIR;
  }
});

// ------------------------------------------------------------------------------------- AUD-11

test("AUD-11: req_mode is idempotent and an untouched simple_design may fall back to standard", async () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), stage: "clarifying" });

  const first = await service.setMode(dir, lead, {
    requirementId: state.id,
    action: "set",
    mode: "simple",
  });
  assert.match(first, /已选择简易模式/);
  const second = await service.setMode(dir, lead, {
    requirementId: state.id,
    action: "set",
    mode: "simple",
  });
  assert.match(second, /已选择简易模式/, "setting the current mode again is a no-op");
  let current = loadState(dir, state.id);
  assert.equal(current.stage, "simple_design");
  assert.equal(
    current.history.filter((entry) => entry.reason === "simple mode selected").length,
    1,
    "the idempotent call does not record another transition",
  );

  const fallback = await service.setMode(dir, lead, {
    requirementId: state.id,
    action: "set",
    mode: "standard",
  });
  assert.match(fallback, /已回退到标准模式/);
  current = loadState(dir, state.id);
  assert.equal(current.mode, "standard");
  assert.equal(current.stage, "clarifying", "the fallback reopens clarification");
  assert.equal(current.artifacts["simple-design"], undefined);

  // Standard mode is idempotent too.
  const standardAgain = await service.setMode(dir, lead, {
    requirementId: state.id,
    action: "set",
    mode: "standard",
  });
  assert.match(standardAgain, /使用标准模式/);

  // Once the merged design exists, the mode is frozen and the refusal explains it.
  await service.setMode(dir, lead, { requirementId: state.id, action: "set", mode: "simple" });
  current = loadState(dir, state.id);
  writeMergedDesign(current);
  await assert.rejects(
    () => service.setMode(dir, lead, { requirementId: state.id, action: "set", mode: "standard" }),
    /已提交简易设计.*req_change/s,
  );
});
