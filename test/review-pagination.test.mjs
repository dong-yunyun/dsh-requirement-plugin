// TODO 42: review-input pagination validation (integer part, bounds, fixed pageChars, delivery record).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { assertReviewInput } from "../lib/service/review-input.js";
import { loadState } from "../lib/store.js";
import { clarificationMd, feasibilityMd, seedTechStackConfirmation } from "./fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_page_lead" };
const clarifier = { agent: "req-clarifier", sessionID: "ses_page_clarifier" };
const quality = { agent: "req-quality-reviewer", sessionID: "ses_page_quality" };

function makeProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-pagination-"));
  execFileSync("git", ["init"], { cwd: dir, encoding: "utf8" });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir, encoding: "utf8" });
  execFileSync("git", ["config", "user.name", "Test User"], { cwd: dir, encoding: "utf8" });
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module" }, null, 2));
  writeFileSync(path.join(dir, "index.js"), "export function sum(a, b) {\n  return a + b;\n}\n");
  mkdirSync(path.join(dir, "test"), { recursive: true });
  writeFileSync(path.join(dir, "test", "base.test.js"), "// baseline test\n");
  execFileSync("git", ["add", "."], { cwd: dir });
  execFileSync("git", ["commit", "-m", "base"], { cwd: dir, encoding: "utf8" });
  return dir;
}

async function toClarificationReview(project) {
  const created = await service.createRequirement(project, lead, {
    description: "增加减法函数 subtract(a, b)，输入两个数字返回差。",
    codeDir: project,
    proposer: "tester",
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  await seedTechStackConfirmation(service, project, lead, clarifier, id);
  await service.questionAction(project, clarifier, {
    action: "add",
    requirementId: id,
    questions: [{ text: "非数字怎么处理？", why: "定验收边界", blocking: true }],
  });
  await service.questionAction(project, lead, {
    action: "answer",
    requirementId: id,
    answers: [{ questionId: "Q-002", answer: "抛出 TypeError。" }],
  });
  await service.questionAction(project, lead, {
    action: "dispose",
    requirementId: id,
    questionId: "Q-002",
    disposition: "incorporated",
    refs: ["REQ-001"],
  });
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

function deliveryOf(project, id) {
  return (loadState(project, id).reviewInputs ?? []).find(
    (entry) => entry.stage === "clarification_review" && entry.reviewer === "req-quality-reviewer",
  );
}

test("part must be a non-negative integer within range and never pollutes partsRead", async () => {
  const project = makeProject();
  const id = await toClarificationReview(project);

  await assert.rejects(
    () => service.reviewInput(project, quality, { requirementId: id, part: 0.5 }),
    /part 必须是非负整数/,
  );
  await assert.rejects(
    () => service.reviewInput(project, quality, { requirementId: id, part: -1 }),
    /part 必须是非负整数/,
  );
  await assert.rejects(
    () => service.reviewInput(project, quality, { requirementId: id, part: 99 }),
    /超出范围/,
  );
  assert.equal(deliveryOf(project, id), undefined, "invalid requests must not create a delivery record");

  const first = await service.reviewInput(project, quality, { requirementId: id, part: 0 });
  assert.match(first, /第 1\//);
  const before = deliveryOf(project, id);
  assert.deepEqual(before.partsRead, [0]);
  await assert.rejects(
    () => service.reviewInput(project, quality, { requirementId: id, part: 0.5 }),
    /part 必须是非负整数/,
  );
  await assert.rejects(
    () => service.reviewInput(project, quality, { requirementId: id, part: -2 }),
    /part 必须是非负整数/,
  );
  await assert.rejects(
    () => service.reviewInput(project, quality, { requirementId: id, part: 999 }),
    /超出范围/,
  );
  const after = deliveryOf(project, id);
  assert.deepEqual(after.partsRead, [0], "rejected parts must not pollute partsRead");
  assert.equal(after.pageChars, 6000, "page width recorded on the delivery");
});

test("changing pageChars mid-delivery is refused; omitted pageChars keeps the recorded width", async () => {
  const project = makeProject();
  const id = await toClarificationReview(project);
  const first = await service.reviewInput(project, quality, {
    requirementId: id,
    part: 0,
    pageChars: 2000,
  });
  assert.match(first, /每页约 2000 字符/);
  const record = deliveryOf(project, id);
  assert.equal(record.pageChars, 2000);

  await assert.rejects(
    () => service.reviewInput(project, quality, { requirementId: id, part: 1, pageChars: 2500 }),
    /分页宽度已固定/,
  );
  assert.deepEqual(deliveryOf(project, id).partsRead, [0]);

  // Omitting pageChars continues with the recorded 2000 width instead of silently mixing 6000.
  const next = await service.reviewInput(project, quality, { requirementId: id, part: 1 });
  assert.match(next, /每页约 2000 字符/);
  assert.deepEqual(deliveryOf(project, id).partsRead, [0, 1]);

  await assert.rejects(
    () => service.reviewInput(project, quality, { requirementId: id, part: 0, pageChars: 100 }),
    /pageChars 必须是 2000–20000 之间的整数/,
  );
  await assert.rejects(
    () => service.reviewInput(project, quality, { requirementId: id, part: 0, pageChars: 2500.5 }),
    /pageChars 必须是 2000–20000 之间的整数/,
  );
});

test("full pagination flow marks the delivery complete and passes assertReviewInput", async () => {
  const project = makeProject();
  const id = await toClarificationReview(project);
  let part = 0;
  let page = "";
  let total = 0;
  for (;;) {
    page = await service.reviewInput(project, quality, {
      requirementId: id,
      part,
      pageChars: 2000,
    });
    const match = /第 (\d+)\/(\d+) 页/.exec(page);
    assert.ok(match, `missing paging header: ${page.slice(0, 120)}`);
    total = Number(match[2]);
    if (part === total - 1) break;
    part += 1;
  }
  assert.ok(total >= 2, "fixture material must need more than one 2000-char page");
  assert.match(page, /材料已取完，可以开始评审/);
  const record = deliveryOf(project, id);
  assert.equal(record.totalParts, total);
  assert.equal(record.partsRead.length, total);
  assert.equal(record.pageChars, 2000);
  const state = loadState(project, id);
  const checked = assertReviewInput(state, "clarification_review", "req-quality-reviewer", record.artifactHash);
  assert.equal(checked.digest, record.digest);
});

test("req_review_input schema exposes pageChars and documents integer part validation", () => {
  const source = readFileSync(new URL("../index.js", import.meta.url), "utf8");
  assert.match(source, /pageChars:\s*\{[\s\S]*?type:\s*'integer'/);
  assert.match(source, /非负整数页码/);
});
