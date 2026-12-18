// Scope bounding: the clarification must exhaustively record what is NOT being built.
//
// - §10 candidate capability table: >=8 rows, legal 做/不做/下期 verdict, every 不做/下期 capability
//   also present in §4 范围外 (error level);
// - §10.1 per-angle not-do table (ANG-01..ANG-14): the table itself is required (error), while missing
//   rows / placeholder / too-short rows are warnings so a partially filled table is still actionable;
// - §4 范围外: every item concrete (>=8 chars, no placeholder) and at least five items (error);
// - a keyword overlap between 范围内 and 范围外 is a warning only, and so is a 「做」 capability whose
//   keyword also appears in §4 范围外 (short keywords like 「权限」 would otherwise misfire);
// - design-stage inheritance (§3 / §5.1 for simple mode, 范围外 chapter for P1/P2) is a warning only.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";

import * as service from "../lib/service/index.js";
import { loadState } from "../lib/store.js";
import { CHECKLISTS, TEMPLATES, checklistForStage } from "../lib/constants.js";
import {
  checkDesignScopeInheritance,
  validateClarification,
  validateP1,
  validateSimpleDesign,
} from "../lib/validation.js";
import { clarificationMd, feasibilityMd, seedTechStackConfirmation, nfrApprovalExtras, NFR_FIXTURE_INAPPLICABLE } from "./fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_scope_lead" };
const clarifier = { agent: "req-clarifier", sessionID: "ses_scope_clarifier" };
const quality = { agent: "req-quality-reviewer", sessionID: "ses_scope_quality" };
const p2designer = { agent: "req-designer-p2", sessionID: "ses_scope_p2" };

const ANGLE_IDS = Array.from({ length: 14 }, (_, index) => `ANG-${String(index + 1).padStart(2, "0")}`);

function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-scope-"));
}

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function makeProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-scope-git-"));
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

/** Replace one `## n.` chapter, the same helper the other rule tests use. */
function replaceChapter(markdown, number, replacement) {
  const lines = markdown.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`## ${number}.`));
  assert.ok(start >= 0, `template chapter ${number} not found`);
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^## \d+\./.test(lines[index])) {
      end = index;
      break;
    }
  }
  return [...lines.slice(0, start), ...replacement.split("\n"), "", ...lines.slice(end)].join("\n");
}

function readAllPages(project, actor, requirementId) {
  return (async () => {
    for (let part = 0; part < 64; part += 1) {
      const page = await service.reviewInput(project, actor, { requirementId, part });
      const match = /第 (\d+)\/(\d+) 页/.exec(page);
      assert.ok(match, `missing paging header: ${page.slice(0, 120)}`);
      if (Number(match[1]) >= Number(match[2])) return;
    }
    throw new Error("pagination did not terminate");
  })();
}

/** Drive one requirement into `clarification_review` with the shared valid fixture. */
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
    content: clarificationMd,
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

function reviewChecklist(stage, mode = "standard") {
  return checklistForStage(stage, mode).map((item) => ({
    id: item.id,
    result: "pass",
    evidence: "clarification.md#§10 范围框定",
  }));
}

// ---------------------------------------------------------------- 1. template §10 + §10.1

test("the clarification template carries the §10 candidate table and the §10.1 per-angle table", () => {
  const template = TEMPLATES.clarification;
  const candidateSection = template.slice(
    template.indexOf("## 10. 范围框定：候选能力清单"),
    template.indexOf("### 10.1 按角度的不做项"),
  );
  assert.match(candidateSection, /\| 候选能力 \| 判定（做\/不做\/下期） \| 理由 \| 关联（REQ-xxx \/ ANG-xx \/ 无） \|/);
  const candidateRows = candidateSection.split("\n").filter((line) => /^\| \S/.test(line));
  assert.equal(candidateRows.length - 1, 8, "the template shows eight candidate capabilities");

  const angleSection = template.slice(
    template.indexOf("### 10.1 按角度的不做项"),
    template.indexOf("## 11. 范围冻结声明"),
  );
  const angleRows = angleSection.split("\n").filter((line) => /^\| ANG-\d{2}\b/.test(line));
  assert.equal(angleRows.length, 14, "the per-angle table must show all 14 rows");
  for (const id of ANGLE_IDS) {
    assert.ok(angleRows.some((line) => line.includes(id)), `the per-angle template must contain ${id}`);
  }
  // Every angle gets one concrete follow-up example, not just a generic "what else don't you need".
  for (const id of ANGLE_IDS) {
    assert.ok(
      new RegExp(`^- ${id} [^\\n]*？`, "m").test(angleSection),
      `the template must give a follow-up example for ${id}`,
    );
  }
  assert.match(template, /最|至少 5 条|范围外/);
});

// ------------------------------------------------------- 2. missing §10 / fewer than 8 rows

test("a missing §10 section or fewer than eight candidate rows is an error", () => {
  const noSection = clarificationMd.replace(/## 9\. 范围框定[\s\S]*?(?=## 10\.)/, "");
  const missing = validateClarification(noSection);
  assert.ok(
    missing.errors.some((item) => item.includes("缺少章节") && item.includes("范围框定")),
    `expected a missing-chapter error, got: ${missing.errors.join(" | ")}`,
  );

  const fewRows = clarificationMd.replace(/^\| (GUI|外部 API 集成|跨平台) \|[^\n]*\n/gm, "");
  const result = validateClarification(fewRows);
  assert.ok(
    result.errors.some((item) => item.includes("候选能力清单至少需要 8 行")),
    `expected a row-count error, got: ${result.errors.join(" | ")}`,
  );
});

// --------------------------------------- 3. a 不做 capability missing from §4 范围外

test("a capability judged 不做 but absent from §4 范围外 is an error naming the capability", () => {
  const markdown = clarificationMd.replace(
    /^\| 加密 \|[^\n]*$/m,
    "| 量子加密 | 不做 | 仅处理入参数字，无敏感数据落盘 | 无 |",
  );
  const result = validateClarification(markdown);
  const error = result.errors.find((item) => item.includes("量子加密"));
  assert.ok(error, `expected an error naming the capability, got: ${result.errors.join(" | ")}`);
  assert.match(error, /请在范围外写上/);
  assert.match(error, /量子加密/);
});

// ------------------------------ 4. the same capability marked 做 and listed 不做 (warning only)

test("a capability judged 做 while also appearing in §4 范围外 only warns", () => {
  const markdown = clarificationMd.replace(
    /^\| 加密 \|[^\n]*$/m,
    "| 加密 | 做 | 本期必须提供基础加密 | 无 |",
  );
  const result = validateClarification(markdown);
  // The capability keyword is only the first ≤8 characters, so this cross-check must not block.
  assert.deepEqual(result.errors, []);
  const warning = result.warnings.find(
    (item) => item.includes("加密") && item.includes("判定为做"),
  );
  assert.ok(warning, `expected the 做/不做 cross-check warning, got: ${result.warnings.join(" | ")}`);
  assert.match(warning, /范围外也出现该表述/);
  assert.match(warning, /请确认归属/);
});

// ---------------------------------------------------- 5. fewer than five §4 entries

test("§4 范围外 needs at least five concrete items", () => {
  const four = clarificationMd.replace(
    /^- (不做多用户权限[^\n]*|不做跨平台打包[^\n]*)\n/gm,
    "",
  );
  const result = validateClarification(four);
  assert.ok(
    result.errors.some((item) => item.includes("至少列出 5 条具体不做项")),
    `expected the five-item error, got: ${result.errors.join(" | ")}`,
  );
  // The untouched fixture has six concrete entries and validates without errors.
  assert.deepEqual(validateClarification(clarificationMd).errors, []);
});

// -------------------------------------------- 6. 范围内/范围外 keyword overlap warning

test("a keyword shared by 范围内 and 范围外 is a warning, not an error", () => {
  const markdown = clarificationMd.replace(
    "## 3. 范围内\n\n- REQ-001",
    "## 3. 范围内\n\n- REQ-001\n- 批量操作",
  );
  const result = validateClarification(markdown);
  assert.deepEqual(result.errors, []);
  assert.ok(
    result.warnings.some((item) => item.includes("同时出现在范围内与范围外")),
    `expected an overlap warning, got: ${result.warnings.join(" | ")}`,
  );
});

// ------------------------------------- 7. simple design §3 does not cover the not-do items

test("a simple design whose §3 misses every per-angle not-do item only warns", () => {
  const design = replaceChapter(
    TEMPLATES["simple-design"],
    3,
    [
      "## 3. 范围外（明确不做，至少 5 条具体项）",
      "",
      "- 不做与本次无关的界面美化工作。",
      "- 不做与本次无关的动画与主题定制。",
      "- 不做与本次无关的快捷键与手势。",
      "- 不做与本次无关的剪贴板扩展能力。",
      "- 不做与本次无关的托盘图标与通知。",
    ].join("\n"),
  );
  const result = validateSimpleDesign(design);
  assert.deepEqual(result.errors, []);
  assert.ok(
    result.warnings.some((item) => item.includes("未覆盖澄清阶段判为不做/下期的能力")),
    `expected a scope-coverage warning, got: ${result.warnings.join(" | ")}`,
  );
});

// --------------------------- 8. a not-do capability leaking into §5.1 FP names

test("a not-do capability written into a §5.1 FP name is a warning", () => {
  const design = TEMPLATES["simple-design"].replace(
    "| FP-001 | 功能点 | REQ-001 |",
    "| FP-001 | 导入导出 | REQ-001 |",
  );
  const result = validateSimpleDesign(design);
  assert.deepEqual(result.errors, []);
  const warning = result.warnings.find((item) => item.includes("疑似把范围外能力纳入实现"));
  assert.ok(warning, `expected an implementation-leak warning, got: ${result.warnings.join(" | ")}`);
  assert.match(warning, /导入导出/);
});

// ------------------------------------- 9. standard P1 does not inherit the not-do items

test("P1 without a 范围外 chapter lists each un-inherited clarification item (max 10)", () => {
  const result = validateP1("# 第一阶段需求设计\n", clarificationMd);
  const inherited = result.warnings.filter((item) => item.includes("未继承澄清阶段的不做项"));
  assert.equal(inherited.length, 10, `expected ten per-item warnings (capped), got: ${inherited.length}`);
  for (const warning of inherited) assert.match(warning, /本期纳入/);

  // P2 wording: one warning when the chapter is missing entirely.
  const p2Warnings = [];
  checkDesignScopeInheritance("# 第二阶段设计\n", clarificationMd, { errors: [], warnings: p2Warnings }, {
    label: "第二阶段设计",
    missingSection: "once",
  });
  assert.equal(p2Warnings.length, 1);
  assert.match(p2Warnings[0], /未声明范围外继承/);
});

// ------------------------------------- 10. review process requires CL-13

test("reviewSubmit requires CL-13 and accepts a complete checklist", async () => {
  const project = makeProject();
  const id = await toClarificationReview(project);
  const required = checklistForStage("clarification_review", "standard");
  assert.ok(required.some((item) => item.id === "CL-13"));
  const complete = reviewChecklist("clarification_review");

  await assert.rejects(
    () =>
      service.reviewSubmit(project, quality, {
        requirementId: id,
        stage: "clarification_review",
        decision: "approved",
        summary: "遗漏范围框定检查项",
        feasibilityConfirmed: true,
        checklist: complete.filter((item) => item.id !== "CL-13"),
      }),
    /缺少检查项 CL-13/,
  );
  await assert.rejects(
    () =>
      service.reviewSubmit(project, quality, {
        requirementId: id,
        stage: "clarification_review",
        decision: "approved",
        summary: "遗漏逐角度不做项检查项",
        feasibilityConfirmed: true,
        checklist: complete.filter((item) => item.id !== "CL-14"),
      }),
    /缺少检查项 CL-14/,
  );

  await readAllPages(project, quality, id);
  const result = await service.reviewSubmit(project, quality, {
    requirementId: id,
    stage: "clarification_review",
    decision: "approved",
    summary: "范围、验收、NFR、技术栈、澄清角度与范围框定均已核对。",
    feasibilityConfirmed: true,
    checklist: complete,
    ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
  });
  assert.match(result, /approved/);
  const stored = loadState(project, id).reviews
    .flatMap((review) => review.submissions)
    .at(-1)
    .checklist.find((item) => item.id === "CL-13");
  assert.ok(stored, "the stored checklist must contain CL-13");
  assert.match(stored.item, /§10 候选能力清单/);
});

// ------------------------------------- 11. the per-angle table itself is required

test("a clarification without the §10.1 per-angle table is an error", () => {
  const markdown = clarificationMd.replace(/### 9\.1[\s\S]*?(?=## 10\.)/, "");
  const result = validateClarification(markdown);
  assert.ok(
    result.errors.some((item) => item.includes("按角度的不做项")),
    `expected the missing per-angle table error, got: ${result.errors.join(" | ")}`,
  );
});

// ------------------------------------- 12. missing ANG rows are warnings only

test("missing ANG-06/ANG-12 rows warn and leave errors empty", () => {
  const markdown = clarificationMd.replace(/^\| ANG-(?:06|12)[^\n]*\n/gm, "");
  const result = validateClarification(markdown);
  assert.deepEqual(result.errors, []);
  const warning = result.warnings.find((item) => item.includes("按角度不做项缺少角度"));
  assert.ok(warning, `expected a missing-angle warning, got: ${result.warnings.join(" | ")}`);
  assert.match(warning, /ANG-06/);
  assert.match(warning, /ANG-12/);
});

// ------------------------------------- 13. empty/placeholder angle rows are warnings

test("a 无/待定 value in an angle row is a warning", () => {
  // Target the §9.1 rows by their full text: the §8 coverage table also has ANG-06/ANG-12 rows.
  const markdown = clarificationMd
    .replace(
      "| ANG-06 数据 | 不做导入导出、批量操作与历史版本 | 仅处理入参，不落盘 |",
      "| ANG-06 数据 | 无 | 仅处理入参，不落盘 |",
    )
    .replace(
      "| ANG-12 验收与上线 | 不做灰度发布、监控告警与自动回滚 | 单次发布，失败可重跑 |",
      "| ANG-12 验收与上线 | 待定 | 单次发布 |",
    );
  const result = validateClarification(markdown);
  assert.deepEqual(result.errors, []);
  const warning = result.warnings.find((item) => item.includes("占位内容"));
  assert.ok(warning, `expected a placeholder warning, got: ${result.warnings.join(" | ")}`);
  assert.match(warning, /ANG-06|ANG-12/);
});

// ------------------------------------- 14. review process requires CL-14 / SM-10

test("review requires CL-14 and SM-10 (simple review accepts SM-10)", async () => {
  assert.ok(checklistForStage("clarification_review", "standard").some((item) => item.id === "CL-14"));
  const simpleRequired = checklistForStage("simple_review", "simple");
  assert.ok(simpleRequired.some((item) => item.id === "SM-09"));
  assert.ok(simpleRequired.some((item) => item.id === "SM-10"));

  const project = makeProject();
  const created = await service.createRequirement(project, lead, {
    description: "增加乘法函数 multiply(a, b)。",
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

  const complete = simpleRequired.map((item) => ({
    id: item.id,
    result: "pass",
    evidence: "design-simple.md#§1.1 按角度不做项",
  }));
  await assert.rejects(
    () =>
      service.reviewSubmit(project, quality, {
        requirementId: id,
        stage: "simple_review",
        decision: "approved",
        summary: "遗漏逐角度不做项检查",
        feasibilityConfirmed: true,
        checklist: complete.filter((item) => item.id !== "SM-10"),
      }),
    /缺少检查项 SM-10/,
  );

  await readAllPages(project, quality, id);
  const result = await service.reviewSubmit(project, quality, {
    requirementId: id,
    stage: "simple_review",
    decision: "approved",
    summary: "范围、验收、范围框定与逐角度不做项均已核对。",
    feasibilityConfirmed: true,
    checklist: complete,
    ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
  });
  assert.match(result, /approved/);
});

// keep CHECKLISTS imported for a cheap completeness assertion of the four new IDs
test("the four scope-bounding checklist items are present on their stages", () => {
  for (const [key, ids] of [
    ["clarification", ["CL-13", "CL-14"]],
    ["simple-design", ["SM-09", "SM-10"]],
  ]) {
    for (const id of ids) {
      assert.ok(
        CHECKLISTS[key].some((item) => item.id === id),
        `${key} checklist must contain ${id}`,
      );
    }
  }
});
