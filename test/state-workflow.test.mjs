// TODO 31 + 70 (J7): workflowVersion, derived blockedOn, lock-in re-validation + compensation of
// artifact/review submissions, and atomic concurrent submissions.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { canAdvance } from "../lib/gates.js";
import { loadState, saveState, requirementFile } from "../lib/store.js";
import { withStateLock } from "../lib/state-lock.js";
import { deriveBlockedReasons, primaryBlockedOn } from "../lib/blocked-on.js";
import { isLegacyRequirement, isWorkflowV2, legacyWorkflowWarning, workflowVersionOf } from "../lib/workflow-version.js";
import {
  AGENTS_GUIDE,
  DEV_REPORT,
  developmentState,
  makeRepo,
} from "./gate-fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_wf_lead" };
const developer = { agent: "req-developer", sessionID: "ses_wf_dev" };
const quality = { agent: "req-quality-reviewer", sessionID: "ses_wf_quality" };

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function fact(state, file) {
  return requirementFile(state.controlDir, state.id, file);
}

test("new requirements record workflowVersion 2; legacy states map to 1 with an explicit warning", async () => {
  const { dir: codeDir } = makeRepo();
  const created = await service.createRequirement(codeDir, lead, {
    description: "新规则需求",
    codeDir,
    controlDir: codeDir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  const state = loadState(codeDir, id);
  assert.equal(state.workflowVersion, 2);
  assert.equal(workflowVersionOf(state), 2);
  assert.equal(isWorkflowV2(state), true);
  assert.equal(isLegacyRequirement(state), false);
  assert.equal(legacyWorkflowWarning(state), undefined);
  assert.match(service.statusText(state), /流程版本：v2/);

  const fixture = developmentState().state;
  assert.equal(fixture.workflowVersion, undefined, "old state files have no workflowVersion");
  saveState(fixture);
  const loaded = loadState(fixture.controlDir, fixture.id);
  assert.equal(loaded.workflowVersion, 1);
  assert.equal(isLegacyRequirement(loaded), true);
  assert.match(legacyWorkflowWarning(loaded), /旧需求（workflowVersion=1\/legacy）/);
  assert.match(service.statusText(loaded), /legacy/);
  assert.match(service.statusText(loaded), /旧需求/);
  assert.match(service.briefText(loaded, "req-developer"), /legacy/);
});

test("blockedOn is derived across multiple concurrent blockers and clears only the resolved source", async () => {
  const { state } = developmentState();
  state.mode = "standard";
  state.stage = "clarifying";
  state.scope.frozen = false;
  state.leadSessionID = lead.sessionID;
  state.questions.push({
    id: "Q-001",
    text: "输入是否允许字符串？",
    why: "验收边界",
    blocking: true,
    status: "open",
  });
  state.escalations.push({
    id: "ESC-001",
    topic: "是否接受某个风险",
    context: "测试",
    options: ["接受", "不接受"],
    status: "open",
    openedAt: new Date().toISOString(),
  });
  saveState(state);
  const controlDir = state.controlDir;
  const id = state.id;

  let current = loadState(controlDir, id);
  assert.deepEqual(deriveBlockedReasons(current).sort(), ["human_escalation", "human_question"]);
  assert.equal(primaryBlockedOn(current), "human_escalation");
  assert.equal(current.blockedOn, "human_escalation");
  const blockers = canAdvance(current).blockers;
  assert.ok(blockers.some((item) => item.includes("当前等待真人处理：human_question")));
  assert.ok(blockers.some((item) => item.includes("当前等待真人处理：human_escalation")));
  const status = service.statusText(current);
  assert.match(status, /等待真人：.*human_question/);
  assert.match(status, /human_escalation/);

  // Resolving the escalation must not clear the still-open question blocker.
  await service.escalateAction(controlDir, lead, {
    requirementId: id,
    action: "resolve",
    escalationId: "ESC-001",
    decision: "接受",
    acceptedItems: ["*"],
  });
  current = loadState(controlDir, id);
  assert.deepEqual(deriveBlockedReasons(current), ["human_question"]);
  assert.equal(current.blockedOn, "human_question");

  // Answering the question clears the derived blocker.
  await service.questionAction(controlDir, lead, {
    requirementId: id,
    action: "answer",
    answers: [{ questionId: "Q-001", answer: "只接受数字。" }],
  });
  current = loadState(controlDir, id);
  assert.deepEqual(deriveBlockedReasons(current), []);
  assert.equal(current.blockedOn, null);
});

test("review advance never blindly clears an unrelated human blocker", async () => {
  const { state } = developmentState();
  state.stage = "clarification_review";
  state.leadSessionID = lead.sessionID;
  state.questions.push({
    id: "Q-001",
    text: "范围是否需要包含批量处理？",
    why: "范围",
    blocking: true,
    status: "open",
  });
  saveState(state);
  await assert.rejects(
    () => service.advance(state.controlDir, lead, { requirementId: state.id }),
    /当前等待真人处理：human_question/,
  );
  const current = loadState(state.controlDir, state.id);
  assert.equal(current.stage, "clarification_review");
  assert.equal(current.blockedOn, "human_question");
});

test("a stale legacy blockedOn without any open source normalizes to null (derived field)", () => {
  const { state } = developmentState();
  state.blockedOn = "human_question";
  saveState(state);
  const loaded = loadState(state.controlDir, state.id);
  assert.equal(loaded.blockedOn, null);
  assert.deepEqual(deriveBlockedReasons(loaded), []);
});

test("artifactAction rejects a submission whose stage changed while waiting for the lock (ERR-ART-021)", async () => {
  const { state } = developmentState();
  const controlDir = state.controlDir;
  const id = state.id;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const holder = withStateLock(controlDir, id, async () => {
    await gate;
    const current = loadState(controlDir, id);
    current.stage = "test_design";
    saveState(current);
  });
  await sleep(10);
  const submission = service.artifactAction(controlDir, developer, {
    requirementId: id,
    kind: "hotfix-note",
    content: "# 热修说明\n\n## 1. 问题\n\n测试\n",
  });
  await sleep(20);
  release();
  await holder;
  await assert.rejects(submission, /ERR-ART-021/);
  const current = loadState(controlDir, id);
  assert.equal(current.stage, "test_design");
  assert.equal(current.artifacts["hotfix-note"], undefined, "rejected submission must not register");
});

test("an allowed rework kind is re-validated against the new stage and succeeds", async () => {
  const { state } = developmentState();
  const controlDir = state.controlDir;
  const id = state.id;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const holder = withStateLock(controlDir, id, async () => {
    await gate;
    const current = loadState(controlDir, id);
    current.stage = "code_review";
    saveState(current);
  });
  await sleep(10);
  const submission = service.artifactAction(controlDir, developer, {
    requirementId: id,
    kind: "dev-report",
    content: DEV_REPORT,
  });
  await sleep(20);
  release();
  await holder;
  const text = await submission;
  assert.match(text, /已提交 dev-report/);
  assert.match(text, /阶段已变化：development → code_review/);
  const current = loadState(controlDir, id);
  assert.equal(current.artifacts["dev-report"].version, 2);
});

test("AGENTS.md write failure rolls back the artifact file and leaves AGENTS.md untouched", async () => {
  const { state } = developmentState();
  // Simulate a clean submission of agents-guide while a foreign AGENTS.md exists.
  delete state.artifacts["agents-guide"];
  const factFile = fact(state, "agents-guide.md");
  writeFileSync(factFile, "old-invalid", "utf8");
  const agentsPath = path.join(state.codeDir, "AGENTS.md");
  writeFileSync(agentsPath, "# 用户自己的 AGENTS.md\n\n不要覆盖。\n", "utf8");
  // Remove the fact file so the rollback must remove a freshly created file.
  const { rmSync } = await import("node:fs");
  rmSync(factFile, { force: true });
  saveState(state);
  await assert.rejects(
    () =>
      service.artifactAction(state.controlDir, developer, {
        requirementId: state.id,
        kind: "agents-guide",
        content: AGENTS_GUIDE,
      }),
    /AGENTS\.md 已存在且不是本插件生成/,
  );
  assert.equal(existsSync(factFile), false, "artifact file written before the failure must be removed");
  assert.equal(readFileSync(agentsPath, "utf8"), "# 用户自己的 AGENTS.md\n\n不要覆盖。\n");
  assert.equal(loadState(state.controlDir, state.id).artifacts["agents-guide"], undefined);
});

test("two concurrent submissions of different kinds are serialized and both registered", async () => {
  const { state } = developmentState();
  const before = loadState(state.controlDir, state.id);
  const [report, guide] = await Promise.all([
    service.artifactAction(state.controlDir, developer, {
      requirementId: state.id,
      kind: "dev-report",
      content: DEV_REPORT,
    }),
    service.artifactAction(state.controlDir, developer, {
      requirementId: state.id,
      kind: "agents-guide",
      content: AGENTS_GUIDE,
    }),
  ]);
  assert.match(report, /已提交 dev-report/);
  assert.match(guide, /已提交 agents-guide/);
  const after = loadState(state.controlDir, state.id);
  assert.equal(after.artifacts["dev-report"].version, 2);
  assert.equal(after.artifacts["agents-guide"].version, 2);
  assert.equal(after.revision, before.revision + 2);
  assert.ok(readFileSync(path.join(state.codeDir, "AGENTS.md"), "utf8").length > 0);
});

test("reviewSubmit re-checks the stage under the lock (ERR-REV-061) and writes nothing", async () => {
  const { state } = developmentState();
  state.stage = "clarification_review";
  writeFileSync(
    fact(state, "clarification.md"),
    "# 需求澄清\n\n## 1. 背景与目标\n\n测试。\n",
    "utf8",
  );
  saveState(state);
  const controlDir = state.controlDir;
  const id = state.id;
  const checklist = [
    "CL-01", "CL-02", "CL-03", "CL-04", "CL-05", "CL-06", "CL-07", "CL-08",
    "CL-09", "CL-10", "CL-11", "CL-12", "CL-13", "CL-14", "CL-15", "CL-16",
  ].map((itemId) => ({ id: itemId, result: "pass", evidence: "clarification.md#§1 已核对" }));
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const holder = withStateLock(controlDir, id, async () => {
    await gate;
    const current = loadState(controlDir, id);
    current.stage = "design_p1";
    saveState(current);
  });
  await sleep(10);
  const submission = service.reviewSubmit(controlDir, quality, {
    requirementId: id,
    stage: "clarification_review",
    decision: "approved",
    summary: "通过",
    feasibilityConfirmed: true,
    checklist,
  });
  await sleep(20);
  release();
  await holder;
  await assert.rejects(submission, /ERR-REV-061/);
  const current = loadState(controlDir, id);
  assert.equal(current.stage, "design_p1");
  assert.equal(current.reviews.length, 0, "no partial submission may be written");
});
