// CR (change request) on top of a baselined requirement must extend the affected existing design
// in place, instead of only appending a new chapter at the end.
//
// Covered here:
// - `req_change(open)` prints an executable checklist naming the affected items and in-place
//   extension requirement;
// - the design-stage briefs (P1, P2, merged simple design) carry the「## 变更场景（CR 打开时）」rules;
// - `checkChangeImpact` warns (never errors) when a CR is open and the design has no/empty change
//   impact matrix or does not say how existing modules are extended — and stays completely silent
//   when no CR is open;
// - review material no longer says unconditionally that frozen artifacts are out of scope: within a
//   CR the reviewer must check the frozen part was extended;
// - the new checklist item (SM-11) is enforced by `reviewSubmit`, i.e. a submission without it is
//   rejected with「缺少检查项」.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";

import * as service from "../lib/service/index.js";
import { saveState } from "../lib/store.js";
import { TEMPLATES, checklistForStage } from "../lib/constants.js";
import { checkChangeImpact, validateArtifact } from "../lib/validation.js";
import { seedTechStackConfirmation, nfrApprovalExtras, NFR_FIXTURE_INAPPLICABLE } from "./fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_change_lead" };
const clarifier = { agent: "req-clarifier", sessionID: "ses_change_clarifier" };
const p1designer = { agent: "req-designer-p1", sessionID: "ses_change_p1" };
const p2designer = { agent: "req-designer-p2", sessionID: "ses_change_p2" };
const quality = { agent: "req-quality-reviewer", sessionID: "ses_change_quality" };

const OPEN_CR = {
  id: "CR-001",
  description: "在既有减法模块上追加取绝对值能力",
  impact: "scope",
  requirementIds: ["REQ-20261204-900"],
  status: "open",
  openedAt: new Date().toISOString(),
};

function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-change-"));
}

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function makeProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-change-git-"));
  git(dir, "init");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test User");
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module" }, null, 2));
  writeFileSync(path.join(dir, "index.js"), "export function subtract(a, b) {\n  return a - b;\n}\n");
  git(dir, "add", ".");
  git(dir, "commit", "-m", "base");
  return dir;
}

/** A state accepted by `saveState`/`loadState`; cases move it to their own stage. */
function stateFor(dir) {
  return {
    schemaVersion: 1,
    id: "REQ-20261204-001",
    title: "变更扩展回归",
    description: "变更扩展回归",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: path.join(dir, "project"),
    branch: "req/REQ-20261204-001",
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

function save(state) {
  const dir = path.join(state.controlDir, ".requirements", state.id);
  mkdirSync(dir, { recursive: true });
  if (!existsSync(state.codeDir)) mkdirSync(state.codeDir, { recursive: true });
  saveState(state);
  return state;
}

/** Read every page of review material for one reviewer. */
async function readAllPages(project, reviewer, id) {
  let part = 0;
  for (;;) {
    const page = await service.reviewInput(project, reviewer, { requirementId: id, part });
    const match = /第 (\d+)\/(\d+) 页/.exec(page);
    assert.ok(match, `missing pagination header: ${page.slice(0, 120)}`);
    if (Number(match[1]) >= Number(match[2])) return page;
    part += 1;
    if (part > 64) throw new Error("review material pagination did not terminate");
  }
}

// ----------------------------------------------------------------- 1. req_change(open) checklist

test("req_change(open) prints an executable change-impact checklist", async () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), stage: "clarifying" });
  const text = await service.changeAction(dir, lead, {
    requirementId: state.id,
    action: "open",
    description: "在既有减法模块上追加取绝对值能力",
    impact: "scope",
  });
  assert.match(text, /就地扩展/, "the checklist must demand in-place extension");
  assert.match(text, /受影响/, "the checklist must name the affected items");
  assert.match(text, /受影响的基线需求 ID/, "affected baseline requirement IDs are required");
  assert.match(text, /新增的 REQ ID/, "new REQ IDs are required");
  assert.match(text, /受影响的既有 FP、MOD、接口、状态\/流程、测试点/, "affected FP/MOD/interface/state/test points are required");
  assert.match(text, /不得只在文末追加/, "appending a new chapter only is forbidden");
  assert.match(text, /重新冻结范围/, "scope re-freeze is still required");
  // The pre-existing guidance lines are kept byte for byte.
  assert.ok(
    text.includes("下一步：澄清人更新澄清件，完成澄清评审后由主控关闭 CR。"),
    text,
  );
});

// --------------------------------------------------------------- 2. P1 design brief

test("design_p1 brief carries the CR change scenario and change-impact matrix", () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), stage: "design_p1" });
  const brief = service.briefText(state, "req-designer-p1");
  assert.match(brief, /^## 变更场景（CR 打开时）$/m);
  assert.match(brief, /`## 变更影响` 小节/);
  assert.match(brief, /受影响条目（REQ\/FP\/MOD\/接口\/状态\/测试点）/);
  assert.match(brief, /就地修改/);
  assert.match(brief, /不得只在文末新增「新增模块」章节/);
  assert.match(brief, /P1-11/);
});

// --------------------------------------------------------- 3. P2 and simple-design briefs

test("design_p2 and simple_design briefs carry the same CR requirements", () => {
  const p2Dir = makeDir();
  const p2State = save({ ...stateFor(p2Dir), stage: "design_p2" });
  const p2Brief = service.briefText(p2State, "req-designer-p2");
  assert.match(p2Brief, /^## 变更场景（CR 打开时）$/m);
  assert.match(p2Brief, /`## 变更影响` 小节/);
  assert.match(p2Brief, /受影响条目（REQ\/FP\/MOD\/接口\/状态\/测试点）/);
  assert.match(p2Brief, /就地修改/);

  const simpleDir = makeDir();
  const simpleState = save({ ...stateFor(simpleDir), mode: "simple", stage: "simple_design" });
  const simpleBrief = service.briefText(simpleState, "req-designer-p2");
  assert.match(simpleBrief, /^## 变更场景（CR 打开时）$/m);
  assert.match(simpleBrief, /`## 变更影响` 小节/);
  assert.match(simpleBrief, /§5\.3/, "the simple brief must name the module/interface chapter");
  assert.match(simpleBrief, /就地修改/);
});

// ------------------------------------------------- 4. open CR + no change-impact section → warning

test("an open CR without a 变更影响 section is a warning, not an error", () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "simple_design", changes: [OPEN_CR] });
  const result = validateArtifact("simple-design", TEMPLATES["simple-design"], state);
  assert.deepEqual(result.errors, [], "the CR soft check must never add errors");
  assert.ok(
    result.warnings.some((item) => item.includes("缺少『变更影响』小节")),
    `expected the missing-section warning, got: ${result.warnings.join(" | ")}`,
  );
});

// ----------------------------------------- 5. change impact without REQ/FP/MOD identifiers → warning

test("a 变更影响 section without any REQ/FP/MOD identifier is a warning", () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "simple_design", changes: [OPEN_CR] });
  const markdown = `${TEMPLATES["simple-design"]}

## 9. 变更影响

- 受影响条目：既有模块语义需要一并调整。
`;
  const result = validateArtifact("simple-design", markdown, state);
  assert.deepEqual(result.errors, []);
  assert.ok(
    result.warnings.some((item) => item.includes("未列出受影响的 REQ/FP/MOD")),
    `expected the identifier warning, got: ${result.warnings.join(" | ")}`,
  );
});

// --------------------------------------------- 6. MOD named but no in-place wording → warning

test("a 变更影响 section that names a MOD without 就地/修改/扩展 is a warning", () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "simple_design", changes: [OPEN_CR] });
  const markdown = `${TEMPLATES["simple-design"]}

## 9. 变更影响

| 受影响条目 | 既有内容摘要 | 变更后内容 | 兼容性 | 需更新的既有测试 |
|---|---|---|---|---|
| MOD-001 | 既有减法模块 | 追加取绝对值入口 | 兼容 | TC-001 |
`;
  const result = validateArtifact("simple-design", markdown, state);
  assert.deepEqual(result.errors, []);
  assert.ok(
    result.warnings.some((item) => item.includes("未说明既有模块如何被扩展")),
    `expected the in-place-extension warning, got: ${result.warnings.join(" | ")}`,
  );
});

// ------------------------------------------------------- 7. no open CR → no impact warnings at all

test("without an open CR the change-impact check produces no warning at all", () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "simple_design" });
  const out = { errors: [], warnings: [] };
  checkChangeImpact(TEMPLATES["simple-design"], state, out);
  assert.deepEqual(out, { errors: [], warnings: [] }, "no CR means zero warnings");

  // A closed CR is not an open one either.
  const closed = save({
    ...stateFor(dir),
    mode: "simple",
    stage: "simple_design",
    changes: [{ ...OPEN_CR, status: "closed", closedAt: new Date().toISOString() }],
  });
  const closedOut = { errors: [], warnings: [] };
  checkChangeImpact(TEMPLATES["simple-design"], closed, closedOut);
  assert.deepEqual(closedOut, { errors: [], warnings: [] });

  // Integration path: the artifact validator adds nothing CR-related either.
  const result = validateArtifact("simple-design", TEMPLATES["simple-design"], state);
  assert.ok(
    !result.warnings.some((item) => item.includes("变更影响")),
    `no CR must not produce a change-impact warning: ${result.warnings.join(" | ")}`,
  );
  assert.deepEqual(result.errors, []);
});

// --------------------------------------------- 8. review material: conditional frozen-artifact rule

test("review material requires checking frozen artifacts that fall inside a CR", () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), stage: "design_p1_review", changes: [OPEN_CR] });
  const material = service.buildReviewMaterial(state, "design_p1_review", "req-clarifier");
  assert.match(material.text, /CR 范围内冻结件必须被检查是否已扩展/);
  assert.match(material.text, /按 major 提 finding/);
  assert.ok(
    !/冻结件本身的问题不是本次评审对象/.test(material.text),
    "the unconditional exclusion of frozen artifacts must be gone",
  );
});

// ----------------------------------------- 9. reviewSubmit enforces the new SM-11 checklist item

test("reviewSubmit rejects a simple-review checklist without SM-11 and accepts it", async () => {
  const required = checklistForStage("simple_review", "simple");
  const sm11 = required.find((item) => item.id === "SM-11");
  assert.ok(sm11, "simple_review must require SM-11");
  assert.match(sm11.item, /就地扩展/);

  const project = makeProject();
  const created = await service.createRequirement(project, lead, {
    description: "增加取绝对值函数 abs(a)。",
    codeDir: project,
    proposer: "tester",
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  await service.setMode(project, lead, { requirementId: id, action: "set", mode: "simple" });
  await seedTechStackConfirmation(service, project, lead, clarifier, id);
  await service.artifactAction(project, p2designer, {
    requirementId: id,
    kind: "simple-design",
    content: TEMPLATES["simple-design"],
  });
  await service.advance(project, lead, { requirementId: id });

  const complete = required.map((item) => ({
    id: item.id,
    result: "pass",
    evidence: "design-simple.md#§5.3 模块/文件与接口要点",
  }));
  await assert.rejects(
    () =>
      service.reviewSubmit(project, quality, {
        requirementId: id,
        stage: "simple_review",
        decision: "approved",
        summary: "遗漏变更影响检查项",
        feasibilityConfirmed: true,
        checklist: complete.filter((item) => item.id !== "SM-11"),
      }),
    /缺少检查项 SM-11/,
  );

  await readAllPages(project, quality, id);
  const approved = await service.reviewSubmit(project, quality, {
    requirementId: id,
    stage: "simple_review",
    decision: "approved",
    summary: "范围、验收、范围框定与变更影响均已核对。",
    feasibilityConfirmed: true,
    checklist: complete,
    ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
  });
  assert.match(approved, /approved/);
});
