// Clarification-angle coverage rule:
//
// - the clarification stage must walk a fixed 14-angle checklist (ANG-01 … ANG-14): every angle gets a
//   conclusion with evidence, or an explicit 「不适用：理由」. Silence is not allowed;
// - the coverage table is a checkable artifact: clarification §9 (CL-12), and for simple mode the merged
//   design's §1.1 (SM-08), so both execution modes are covered;
// - validation only *warns* when the table is missing/incomplete/unknown or a row has no conclusion, so
//   requirements already in flight keep passing.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import {
  CHECKLISTS,
  TEMPLATES,
  checklistForStage,
} from "../lib/constants.js";
import { validateClarification, validateSimpleDesign } from "../lib/validation.js";
import { personaFor } from "../roles.js";
import { clarificationMd, feasibilityMd, seedTechStackConfirmation, nfrApprovalExtras, NFR_FIXTURE_INAPPLICABLE } from "./fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_angles_lead" };
const clarifier = { agent: "req-clarifier", sessionID: "ses_angles_clarifier" };
const quality = { agent: "req-quality-reviewer", sessionID: "ses_angles_quality" };

const ANGLE_IDS = Array.from({ length: 14 }, (_, index) => `ANG-${String(index + 1).padStart(2, "0")}`);

/** The clarification fixture plus the proposer-confirmed tech-stack chapter. */
const CONFIRMED_CLARIFICATION = clarificationMd.replace(
  "## 10. 范围冻结声明",
  `## 10. 技术栈与运行环境（需求提出人确认）

- 技术栈：Python 3.11 标准库
- 运行时版本：Python 3.11
- 关键依赖：无新增依赖
- 确认人：需求提出人
- 确认时间：2026-12-03

## 11. 范围冻结声明`,
);

// ------------------------------------------------------------------ 1. brief and persona

test("the clarifier brief and persona require all 14 clarification angles", () => {
  const state = save({ ...stateFor(makeDir()), stage: "clarifying" });
  const brief = service.briefText(state, "req-clarifier");
  assert.match(brief, /## 澄清角度（一般性要求）/);
  for (const id of ANGLE_IDS) {
    assert.ok(brief.includes(id), `the brief must list ${id}`);
  }
  assert.match(brief, /不适用：理由/);
  assert.match(brief, /不得沉默跳过/);
  assert.match(brief, /覆盖表必须完整/);
  assert.match(brief, /req_question/);

  const persona = personaFor("req-clarifier");
  assert.match(persona, /## 澄清角度（一般性要求）/);
  for (const id of ANGLE_IDS) {
    assert.ok(persona.includes(id), `the persona must list ${id}`);
  }
  assert.match(persona, /不适用：理由/);
  assert.match(persona, /覆盖表必须完整/);
  assert.match(persona, /req_question/);
});

// ------------------------------------------------------------- 2. clarification template §9

test("the clarification template carries a full §9 angle table before the freeze", () => {
  const template = TEMPLATES.clarification;
  assert.match(template, /## 9\. 澄清角度覆盖（逐项回答或写「不适用：理由」）/);
  // §10.1 adds the per-angle not-do table, which also names ANG-01..ANG-14; scope this assertion to §9.
  const section = template.slice(
    template.indexOf("## 9. 澄清角度覆盖"),
    template.indexOf("## 10. 范围框定"),
  );
  const rows = section.split("\n").filter((line) => /^\| ANG-\d{2}\b/.test(line));
  assert.equal(rows.length, 14, "the table must contain 14 angle rows");
  for (const id of ANGLE_IDS) {
    assert.ok(rows.some((line) => line.includes(id)), `the template table must contain ${id}`);
  }
  assert.ok(
    template.indexOf("## 9. 澄清角度覆盖") < template.indexOf("## 11. 范围冻结声明"),
    "the angle table must precede the freeze declaration",
  );
  assert.match(template, /本表由澄清人填写；与需求提出人确认后的结论为准/);
});

// ---------------------------------------------------------- 3. incomplete coverage warns only

test("an incomplete angle table only warns and the existing fixture still validates", () => {
  const full = validateClarification(CONFIRMED_CLARIFICATION);
  assert.deepEqual(full.errors, [], "the complete fixture must stay valid");
  assert.deepEqual(full.warnings, [], "a complete table needs no angle warning");

  // Both the §8 coverage table and the §10.1 per-angle not-do table name the angles; remove both rows.
  // ANG-14 stays in the §10.1 heading text 「ANG-01～ANG-14」, so use ANG-13 as the removable marker.
  const incomplete = CONFIRMED_CLARIFICATION.replace(/^\| ANG-13[^\n]*\n/gm, "");
  const result = validateClarification(incomplete);
  assert.deepEqual(result.errors, [], "missing angle rows must be warnings, never errors");
  const warning = result.warnings.find((item) => item.includes("澄清角度覆盖不完整"));
  assert.ok(warning, `expected an incomplete-coverage warning, got: ${result.warnings.join(" | ")}`);
  assert.match(warning, /ANG-13/);
});

// --------------------------------------------------------------- 4. no angle markers at all

test("a clarification without any angle marker warns and reports the missing per-angle table", () => {
  const legacy = CONFIRMED_CLARIFICATION
    // Drop §8 (angle coverage) and §10.1 (per-angle not-do table) entirely.
    .replace(/## 8\. 澄清角度覆盖[\s\S]*?(?=## 9\.)/, "")
    .replace(/### 9\.1[\s\S]*?(?=## 10\.)/, "");
  const result = validateClarification(legacy);
  // The §8 coverage table is still a warning (legacy clarifications keep passing that rule)...
  assert.ok(
    result.warnings.some((item) => item.includes("未提供澄清角度覆盖表（ANG-01～ANG-14）")),
    `expected a missing-table warning, got: ${result.warnings.join(" | ")}`,
  );
  // ...but the §10.1 per-angle not-do table is now an explicit error, by design.
  assert.ok(
    result.errors.some((item) => item.includes("按角度的不做项")),
    `expected the missing per-angle table error, got: ${result.errors.join(" | ")}`,
  );
});

// --------------------------------------------------------------------- 5. unknown ANG id

test("an unknown angle id is warned", () => {
  const withUnknown = CONFIRMED_CLARIFICATION.replace(
    /\| ANG-14[^\n]*\n/,
    (line) => `${line}| ANG-15 未知角度 | 超出固定清单 | — |\n`,
  );
  const result = validateClarification(withUnknown);
  assert.deepEqual(result.errors, [], "an unknown id must not become an error");
  const warning = result.warnings.find((item) => item.includes("澄清角度编号未知"));
  assert.ok(warning, `expected an unknown-id warning, got: ${result.warnings.join(" | ")}`);
  assert.match(warning, /ANG-15/);
});

// ------------------------------------------------------------ 6. row without a conclusion

test("an angle row without a conclusion is warned", () => {
  const emptyRow = CONFIRMED_CLARIFICATION.replace(
    /\| ANG-01[^\n]*\n/,
    "| ANG-01 背景与业务目标 |  |  |\n",
  );
  const result = validateClarification(emptyRow);
  assert.deepEqual(result.errors, [], "a conclusionless row must not become an error");
  assert.ok(
    result.warnings.some((item) => item.includes("ANG-01 未给出结论或不适合理由")),
    `expected a per-row warning, got: ${result.warnings.join(" | ")}`,
  );
});

// ------------------------------------------------------- 7. simple design angles warn only

test("a simple design without angle coverage only warns", () => {
  const noAngles = TEMPLATES["simple-design"]
    .split("\n")
    .filter((line) => !line.includes("ANG-"))
    .join("\n");
  const result = validateSimpleDesign(noAngles);
  assert.deepEqual(result.errors, [], "a pre-rule simple design must still validate");
  assert.ok(
    result.warnings.some((item) => item.includes("未提供澄清角度覆盖表")),
    `expected a missing-table warning, got: ${result.warnings.join(" | ")}`,
  );

  const partial = TEMPLATES["simple-design"]
    .replace("、ANG-14 术语与歧义", "")
    .replace(/^\| ANG-14[^\n]*\n/m, "")
    .replace("ANG-01～ANG-14 逐行", "ANG-01～ANG-13 逐行");
  const partialResult = validateSimpleDesign(partial);
  assert.deepEqual(partialResult.errors, []);
  const warning = partialResult.warnings.find((item) => item.includes("澄清角度覆盖不完整"));
  assert.ok(warning, `expected an incomplete-coverage warning, got: ${partialResult.warnings.join(" | ")}`);
  assert.match(warning, /ANG-14/);
});

// --------------------------------------------------------- 8. simple-design template asks it

test("the simple-design template asks for ANG coverage in §1.1 and validates cleanly", () => {
  const template = TEMPLATES["simple-design"];
  const section = template.slice(
    template.indexOf("### 1.1"),
    template.indexOf("## 2. 功能需求"),
  );
  for (const id of ANGLE_IDS) {
    assert.ok(section.includes(id), `§1.1 must name ${id}`);
  }
  assert.match(section, /逐项写结论/);
  assert.match(section, /不适用：理由/);

  const result = validateSimpleDesign(template);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, [], "the template already lists all angles, so no warning");
});

// ------------------------------------------------- 9. review checklists and CL-12 rejection

test("review checklists cover CL-12/SM-08 and reject a submission that omits CL-12", async () => {
  const cl12 = CHECKLISTS.clarification.find((item) => item.id === "CL-12");
  assert.ok(cl12, "CL-12 stays in the clarification checklist");
  assert.match(cl12.item, /ANG-01～ANG-14/);
  assert.match(cl12.item, /不适用/);
  const sm08 = CHECKLISTS["simple-design"].find((item) => item.id === "SM-08");
  assert.ok(sm08, "SM-08 stays in the simple-design checklist");
  assert.match(sm08.item, /ANG-01～ANG-14/);
  assert.match(sm08.item, /不适用/);
  assert.ok(checklistForStage("simple_review", "simple").some((item) => item.id === "SM-08"));

  const project = makeProject();
  const id = await toClarificationReview(project);
  const required = checklistForStage("clarification_review", "standard");
  const complete = required.map((item) => ({
    id: item.id,
    result: "pass",
    evidence: "clarification.md#澄清角度覆盖",
  }));
  assert.ok(complete.some((item) => item.id === "CL-12"));

  await assert.rejects(
    () =>
      service.reviewSubmit(project, quality, {
        requirementId: id,
        stage: "clarification_review",
        decision: "approved",
        summary: "缺少澄清角度覆盖检查项",
        feasibilityConfirmed: true,
        checklist: complete.filter((item) => item.id !== "CL-12"),
      }),
    /缺少检查项 CL-12/,
  );

  await readAllPages(project, quality, id);
  const result = await service.reviewSubmit(project, quality, {
    requirementId: id,
    stage: "clarification_review",
    decision: "approved",
    summary: "范围、验收、NFR、技术栈与澄清角度覆盖均已核对。",
    feasibilityConfirmed: true,
    checklist: complete,
    ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
  });
  assert.match(result, /approved/);

  const state = loadState(project, id);
  const review = state.reviews.find((item) => item.stage === "clarification_review");
  assert.ok(review, "the review must be recorded");
  const stored = review.submissions.at(-1).checklist.find((item) => item.id === "CL-12");
  assert.ok(stored, "the stored checklist must contain CL-12");
  assert.equal(stored.result, "pass");
  assert.match(stored.item, /澄清角度覆盖表/);
});

// ---------------------------------------------------------------------------- fixture helpers

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function makeProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-angles-git-"));
  git(dir, "init");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test User");
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module" }, null, 2));
  writeFileSync(path.join(dir, "index.js"), "export function sum(a, b) {\n  return a + b;\n}\n");
  mkdirSync(path.join(dir, "test"), { recursive: true });
  writeFileSync(path.join(dir, "test", "base.test.js"), "// baseline test\n");
  git(dir, "add", ".");
  git(dir, "commit", "-m", "base");
  return dir;
}

function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-angles-"));
}

/** A state accepted by `saveState`/`loadState`, used for brief rendering. */
function stateFor(dir) {
  return {
    schemaVersion: 1,
    id: "REQ-20261203-003",
    title: "澄清角度覆盖",
    description: "澄清角度覆盖",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: path.join(dir, "project"),
    branch: "req/REQ-20261203-003",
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
  mkdirSync(state.codeDir, { recursive: true });
  saveState(state);
  return state;
}

/** Drive one requirement into `clarification_review`, exactly like the plugin does. */
async function toClarificationReview(project) {
  const created = await service.createRequirement(project, lead, {
    description: "增加减法函数 subtract(a, b)，输入两个数字返回差。",
    codeDir: project,
    proposer: "tester",
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  await seedTechStackConfirmation(service, project, lead, clarifier, id);
  await service.artifactAction(project, clarifier, {
    requirementId: id,
    kind: "clarification",
    content: CONFIRMED_CLARIFICATION,
  });
  await service.artifactAction(project, clarifier, {
    requirementId: id,
    kind: "feasibility",
    content: feasibilityMd,
  });
  await service.confirmScope(project, lead, {
    requirementId: id,
    confirmedBy: "tester",
    note: "范围已确认",
    feasibilityConditionsAccepted: true,
  });
  await service.advance(project, lead, { requirementId: id });
  return id;
}

/** Read every page, exactly as a reviewer must. */
async function readAllPages(project, actor, requirementId) {
  for (let part = 0; part < 64; part += 1) {
    const page = await service.reviewInput(project, actor, { requirementId, part });
    const match = /第 (\d+)\/(\d+) 页/.exec(page);
    assert.ok(match, `missing paging header: ${page.slice(0, 120)}`);
    if (Number(match[1]) >= Number(match[2])) return;
  }
  throw new Error("pagination did not terminate");
}
