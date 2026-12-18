// Tech-stack clarification rule:
//
// - the clarification stage used to read "不要在澄清件中做技术栈选型", which in practice meant nobody
//   asked the proposer at all and the designers picked the stack themselves. The rule is now two-part:
//   the clarifier MUST ask the proposer (blocking question, 2–4 candidates + one recommendation with a
//   reason) and record the answer as a frozen fact, while still never deciding the stack itself;
// - designers must follow the confirmed stack (standard mode: clarification §技术栈与运行环境; simple
//   mode: simple-design §1.1), and ask the lead to re-question the proposer instead of choosing;
// - validation only *warns* when the stack is missing/unconfirmed, so requirements already in flight
//   and the existing fixtures keep passing.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import {
  CHECKLISTS,
  STAGE_BRIEFS,
  TEMPLATES,
  checklistForStage,
} from "../lib/constants.js";
import { validateClarification, validateSimpleDesign } from "../lib/validation.js";
import { personaFor } from "../roles.js";
import { clarificationMd, feasibilityMd, seedTechStackConfirmation, nfrApprovalExtras, NFR_FIXTURE_INAPPLICABLE } from "./fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_techstack_lead" };
const clarifier = { agent: "req-clarifier", sessionID: "ses_techstack_clarifier" };
const quality = { agent: "req-quality-reviewer", sessionID: "ses_techstack_quality" };

const REPO = path.resolve(import.meta.dirname, "..");

function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-techstack-"));
}

/** A state accepted by `saveState`/`loadState`, used for brief rendering. */
function stateFor(dir) {
  return {
    schemaVersion: 1,
    id: "REQ-20261203-002",
    title: "技术栈澄清口径",
    description: "技术栈澄清口径",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: path.join(dir, "project"),
    branch: "req/REQ-20261203-002",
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

/** The clarification fixture already records the proposer-confirmed tech-stack chapter. */
const CONFIRMED_CLARIFICATION = clarificationMd;

/** The same chapter without any confirmation wording. */
const UNCONFIRMED_CLARIFICATION = CONFIRMED_CLARIFICATION.replace(
  "## 10. 技术栈与运行环境（需求提出人确认）",
  "## 10. 技术栈",
)
  .replace("- 确认项：OPT-A\n", "")
  .replace("- 确认问题：Q-001\n", "")
  .replace("- 确认人：需求提出人\n", "")
  .replace("- 确认时间：2026-12-18\n", "");

// ------------------------------------------------------------------ 1. clarifier asks, never decides

test("the clarifier brief makes the tech-stack question a blocking question with a recommendation", () => {
  const state = save(stateFor(makeDir()));
  const brief = service.briefText(state, "req-clarifier");

  assert.match(brief, /技术栈/);
  assert.match(brief, /阻塞问题/);
  // 2–4 candidates and one recommendation with a reason, not just "don't pick a stack".
  assert.match(brief, /2–4 个候选/);
  assert.match(brief, /推荐项/);
  assert.match(brief, /推荐理由/);
  // The recommendation prefers the existing code-dir stack, judged from the real manifests.
  assert.match(brief, /沿用代码目录现有技术栈/);
  for (const manifest of ["pyproject.toml", "package.json", "go.mod", "pom.xml", "Cargo.toml"]) {
    assert.ok(brief.includes(manifest), `brief must name ${manifest}`);
  }
  // A concrete example question is handed over, so the wording is not left to the model.
  assert.match(brief, /预期编码技术栈/);
  assert.match(brief, /沿用现有 Python 3\.11 标准库/);
  assert.match(brief, /其它（请说明）/);
  // And the clarifier still may not decide for the proposer.
  assert.match(brief, /不得自行替(?:需求)?提出人决定技术栈/);

  const persona = personaFor("req-clarifier");
  assert.match(persona, /blocking/);
  assert.match(persona, /2–4 个候选/);
  assert.match(persona, /推荐理由/);
  assert.match(persona, /技术栈不得由你决定/);
  assert.match(persona, /不得自己替提出人选/);
});

// ------------------------------------------------------------------ 2. two-part wording everywhere

test("the ban on tech-stack selection is replaced by the two-part rule in code, briefs and docs", () => {
  const oldPhrases = [
    "不要在澄清件中做技术栈选型",
    "本阶段禁止技术栈选型",
    "禁止技术栈选型",
    "无技术栈选型",
  ];
  for (const file of ["roles.js", "src/constants.ts", "src/service/common.ts", "README.md", "docs/SPEC.md"]) {
    const text = readFileSync(path.join(REPO, file), "utf8");
    for (const phrase of oldPhrases) {
      assert.ok(
        !text.includes(phrase),
        `${file} still contains the old single-sided rule: ${phrase}`,
      );
    }
    assert.match(text, /技术栈/, `${file} must keep the tech-stack rule`);
  }

  // The "nobody decides for the proposer" half, where each file states the rule.
  assert.match(readFileSync(path.join(REPO, "roles.js"), "utf8"), /技术栈不得由你决定/);
  for (const file of ["src/constants.ts", "src/service/common.ts", "README.md", "docs/SPEC.md"]) {
    const text = readFileSync(path.join(REPO, file), "utf8");
    assert.match(
      text,
      /不得自行替需求提出人决定技术栈/,
      `${file} must state that nobody decides the stack for the proposer`,
    );
    assert.match(
      text,
      /阻塞问题|blocking 问题/,
      `${file} must keep the "ask the proposer as a blocking question" half`,
    );
  }

  // The shared 禁止事项 of every brief states both halves.
  const state = save(stateFor(makeDir()));
  const brief = service.briefText(state, "req-clarifier");
  assert.match(brief, /## 禁止事项/);
  assert.match(brief, /澄清阶段：不得自行替需求提出人决定技术栈/);
  assert.match(brief, /必须把「预期编码技术栈」列为对提出人的阻塞问题/);
  assert.match(brief, /设计\/开发阶段：必须遵循澄清件/);
  assert.match(brief, /偏离必须写明理由并经评审/);
});

// ------------------------------------------------------- 3./4. templates record the confirmed stack

test("the clarification template adds a proposer-confirmed tech-stack chapter", () => {
  const template = TEMPLATES.clarification;
  assert.match(template, /## \d+\. 技术栈与运行环境（需求提出人确认）/);
  for (const field of ["技术栈：", "运行时版本：", "关键依赖：", "确认人：", "确认时间："]) {
    assert.ok(template.includes(field), `clarification template must record ${field}`);
  }
  assert.match(template, /未确认时不得进入设计阶段/);
  assert.match(template, /设计\/开发阶段必须遵循此处口径/);
  // The freeze declaration stays last.
  assert.ok(
    template.indexOf("技术栈与运行环境") < template.indexOf("范围冻结声明"),
    "the confirmed stack must precede the freeze declaration",
  );
});

test("the simple-design template records the confirmed stack in §1.1 and constrains §5.3", () => {
  const template = TEMPLATES["simple-design"];
  assert.match(template, /### 1\.1 澄清结论（需求提出人确认）/);
  assert.match(template, /技术栈（需求提出人确认）/);
  assert.match(template, /确认人：/);
  assert.match(template, /确认时间：/);
  assert.match(template, /未覆盖技术栈：先通过主控向提出人补问/);
  assert.match(template, /### 5\.3 模块\/文件与接口要点/);
  assert.match(template, /技术栈约束：运行时/);
  assert.match(template, /以 §1\.1「技术栈（需求提出人确认）」为准/);
  // Still a lightweight template.
  assert.ok(
    template.split("\n").length <= 240,
    `simple-design template must stay lightweight (${template.split("\n").length} lines)`,
  );
});

// ---------------------------------------------------------------- 5. validator only warns

test("a clarification without a tech-stack record only warns and keeps the old fixtures passing", () => {
  const noStack = clarificationMd.replace(
    /## 10\. 技术栈与运行环境[\s\S]*?(?=## 11\.)/,
    "",
  );
  const legacy = validateClarification(noStack);
  assert.deepEqual(legacy.errors, [], "the existing fixture must still be valid");
  assert.ok(
    legacy.warnings.some((item) => item.includes("技术栈") && item.includes("补问")),
    `expected a tech-stack warning, got: ${legacy.warnings.join(" | ")}`,
  );

  const confirmed = validateClarification(CONFIRMED_CLARIFICATION);
  assert.deepEqual(confirmed.errors, [], "recording the confirmed stack must not be an error");
  assert.deepEqual(confirmed.warnings, [], "a confirmed record needs no warning");

  const unconfirmed = validateClarification(UNCONFIRMED_CLARIFICATION);
  assert.deepEqual(unconfirmed.errors, [], "a missing confirmation is a warning, never an error");
  assert.ok(
    unconfirmed.warnings.some((item) => item.includes("确认")),
    `expected an unconfirmed-stack warning, got: ${unconfirmed.warnings.join(" | ")}`,
  );

  // Outside the confirmed chapter the denylist still rejects a self-chosen stack.
  const smuggled = CONFIRMED_CLARIFICATION.replace(
    "- REQ-001",
    "- REQ-001\n- 使用 Vue 实现页面",
  );
  const withChoice = validateClarification(smuggled);
  assert.ok(
    withChoice.errors.some((item) => item.includes("技术栈") && item.includes("Vue")),
    `a stack picked in the body must stay an error, got: ${withChoice.errors.join(" | ")}`,
  );
});

test("a simple design without a tech-stack record only warns", () => {
  const legacy = TEMPLATES["simple-design"]
    .split("\n")
    .filter((line) => !line.includes("技术栈"))
    .join("\n");
  const legacyResult = validateSimpleDesign(legacy);
  assert.deepEqual(legacyResult.errors, [], "a pre-rule simple design must still validate");
  assert.ok(
    legacyResult.warnings.some((item) => item.includes("技术栈") && item.includes("补问")),
    `expected a tech-stack warning, got: ${legacyResult.warnings.join(" | ")}`,
  );

  const confirmed = validateSimpleDesign(TEMPLATES["simple-design"]);
  assert.deepEqual(confirmed.errors, []);
  assert.deepEqual(confirmed.warnings, [], "the template records the confirmation, so no warning");

  const unconfirmed = validateSimpleDesign(`${legacy}\n## 技术栈\n\n- 技术栈：Python 3.11 标准库\n`);
  assert.deepEqual(unconfirmed.errors, []);
  assert.ok(
    unconfirmed.warnings.some((item) => item.includes("确认")),
    `expected an unconfirmed-stack warning, got: ${unconfirmed.warnings.join(" | ")}`,
  );
});

// ------------------------------------------------------------- 6. checklists and review coverage

test("the clarification and simple-review checklists gain the tech-stack items", () => {
  const clarificationIds = CHECKLISTS.clarification.map((item) => item.id);
  assert.ok(clarificationIds.includes("CL-12"), "CL-12 (angles) stays in the checklist");
  const cl11 = CHECKLISTS.clarification.find((item) => item.id === "CL-11");
  assert.ok(cl11, "the tech-stack item stays in the checklist");
  assert.match(cl11.item, /技术栈/);
  assert.match(cl11.item, /阻塞问题/);
  assert.match(cl11.item, /推荐项与理由/);

  const simpleIds = CHECKLISTS["simple-design"].map((item) => item.id);
  assert.ok(simpleIds.includes("SM-08"), "SM-08 (angles) stays in the checklist");
  const sm07 = CHECKLISTS["simple-design"].find((item) => item.id === "SM-07");
  assert.ok(sm07, "the tech-stack item stays in the checklist");
  assert.match(sm07.item, /需求提出人确认的技术栈/);
  assert.match(sm07.item, /§1\.1/);
  assert.match(sm07.item, /与实现一致/);

  assert.ok(checklistForStage("clarification_review", "standard").some((item) => item.id === "CL-11"));
  assert.ok(checklistForStage("simple_review", "simple").some((item) => item.id === "SM-07"));
  // The reviewer brief carries the new item, so the reviewer can actually cover it.
  const simpleState = save({ ...stateFor(makeDir()), mode: "simple", stage: "simple_review" });
  assert.match(service.briefText(simpleState, "req-quality-reviewer"), /\[SM-07\]/);
  assert.match(STAGE_BRIEFS.simple_review, /SM-01\.\.SM-18/);
});

test("a review submission covers CL-11 and rejects a checklist that omits it", async () => {
  const project = makeProject();
  const id = await toClarificationReview(project);
  const required = checklistForStage("clarification_review", "standard");
  const complete = required.map((item) => ({
    id: item.id,
    result: "pass",
    evidence: "clarification.md#功能原型",
  }));
  assert.ok(complete.some((item) => item.id === "CL-11"));

  // The coverage check treats CL-11 as a required item: leaving it out is refused, not silently
  // filled in (the new item is enforced, not a waiver of the existing contract).
  await assert.rejects(
    () =>
      service.reviewSubmit(project, quality, {
        requirementId: id,
        stage: "clarification_review",
        decision: "approved",
        summary: "缺少技术栈检查项",
        feasibilityConfirmed: true,
        checklist: complete.filter((item) => item.id !== "CL-11"),
      }),
    /缺少检查项 CL-11/,
  );

  await readAllPages(project, quality, id);
  const result = await service.reviewSubmit(project, quality, {
    requirementId: id,
    stage: "clarification_review",
    decision: "approved",
    summary: "范围、验收、NFR、可行性与技术栈确认均已核对。",
    feasibilityConfirmed: true,
    checklist: complete,
    ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
  });
  assert.match(result, /approved/);

  const state = loadState(project, id);
  const review = state.reviews.find((item) => item.stage === "clarification_review");
  assert.ok(review, "the review must be recorded");
  const submission = review.submissions.at(-1);
  const stored = submission.checklist.find((item) => item.id === "CL-11");
  assert.ok(stored, "the stored checklist must contain CL-11");
  assert.equal(stored.result, "pass");
  assert.match(stored.item, /技术栈/);
});

// ---------------------------------------------------------------------------- fixture helpers

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function makeProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-techstack-git-"));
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
  const pages = [];
  for (let part = 0; part < 64; part += 1) {
    const page = await service.reviewInput(project, actor, { requirementId, part });
    pages.push(page);
    const match = /第 (\d+)\/(\d+) 页/.exec(page);
    assert.ok(match, `missing paging header: ${page.slice(0, 120)}`);
    if (Number(match[1]) >= Number(match[2])) return pages;
  }
  throw new Error("pagination did not terminate");
}
