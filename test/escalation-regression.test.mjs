// Regression for TODO #7: a human ruling is recorded in free text, and that text must never drive
// the requirement status. Only the structured `requirementAction` field can cancel a requirement.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";

const lead = { agent: "req-lead", sessionID: "ses_escalation_lead" };

function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-escalation-"));
}

function stateFor(dir) {
  return {
    schemaVersion: 1,
    id: "REQ-20261216-002",
    title: "裁决自由文本回归",
    description: "裁决正文不得误触发取消",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: path.join(dir, "project"),
    branch: "req/REQ-20261216-002",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: 0,
    stage: "design_p2",
    status: "active",
    blockedOn: "human_escalation",
    leadSessionID: lead.sessionID,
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

/** Save a state with one open escalation; the legacy shape has no `requirementAction` field. */
function saveStateWithOpenEscalation(escalationOverrides = {}) {
  const dir = makeDir();
  const state = stateFor(dir);
  state.escalations.push({
    id: "ESC-001",
    topic: "某项修改是否取消，但需求整体是否继续",
    context: "裁决正文可能包含取消字样",
    options: ["继续完成", "取消需求"],
    status: "open",
    openedAt: new Date().toISOString(),
    ...escalationOverrides,
  });
  const requirementDir = path.join(dir, ".requirements", state.id);
  mkdirSync(requirementDir, { recursive: true });
  mkdirSync(state.codeDir, { recursive: true });
  saveState(state);
  return { dir, state };
}

async function resolve(dir, input) {
  return service.escalateAction(dir, lead, {
    requirementId: "REQ-20261216-002",
    action: "resolve",
    escalationId: "ESC-001",
    ...input,
  });
}

test("free-text decision containing 取消 never cancels the requirement by default", async () => {
  const { dir } = saveStateWithOpenEscalation();
  const text = await resolve(dir, { decision: "取消，但继续完成需求" });

  const state = loadState(dir, "REQ-20261216-002");
  assert.equal(state.status, "active", "the requirement stays active");
  assert.equal(state.stage, "design_p2", "the stage is preserved");
  assert.equal(state.blockedOn, null, "the escalation block is cleared");
  assert.equal(state.escalations[0].status, "resolved");
  assert.equal(state.escalations[0].decision, "取消，但继续完成需求");
  assert.equal(
    state.escalations[0].requirementAction,
    "continue",
    "omitting the structured field defaults to continue",
  );
  assert.ok(!state.history.some((entry) => entry.to === "cancelled"));
  assert.match(text, /需求状态保持不变/);
});

test("free-text decision containing cancel with explicit continue stays active", async () => {
  const { dir } = saveStateWithOpenEscalation();
  await resolve(dir, { decision: "cancel this finding only, keep going", requirementAction: "continue" });

  const state = loadState(dir, "REQ-20261216-002");
  assert.equal(state.status, "active");
  assert.equal(state.stage, "design_p2");
  assert.equal(state.escalations[0].requirementAction, "continue");
});

test("requirementAction=cancel cancels the requirement even when the text says continue", async () => {
  const { dir } = saveStateWithOpenEscalation();
  const text = await resolve(dir, { decision: "继续做完剩余事项", requirementAction: "cancel" });

  const state = loadState(dir, "REQ-20261216-002");
  assert.equal(state.status, "cancelled");
  assert.equal(state.stage, "cancelled");
  assert.equal(state.escalations[0].status, "resolved");
  assert.equal(state.escalations[0].requirementAction, "cancel");
  assert.ok(
    state.history.some((entry) => entry.from === "design_p2" && entry.to === "cancelled"),
    "the cancellation transition is recorded in history",
  );
  assert.equal(state.blockedOn, null);
  assert.match(text, /requirementAction=cancel/);
});

test("an unknown structured action is rejected without cancelling or resolving", async () => {
  const { dir } = saveStateWithOpenEscalation();
  await assert.rejects(
    () => resolve(dir, { decision: "继续", requirementAction: "stop" }),
    /非法需求动作/,
  );
  const state = loadState(dir, "REQ-20261216-002");
  assert.equal(state.status, "active");
  assert.equal(state.escalations[0].status, "open");
});

test("a legacy resolved escalation without requirementAction loads and keeps the requirement active", async () => {
  const { dir } = saveStateWithOpenEscalation({
    status: "resolved",
    decision: "取消一个子项",
    resolvedAt: new Date().toISOString(),
  });
  await assert.rejects(
    () => resolve(dir, { decision: "再次裁决" }),
    /未找到打开的升级/,
    "an already-resolved legacy escalation is not resolved twice",
  );
  const state = loadState(dir, "REQ-20261216-002");
  assert.equal(state.status, "active");
  assert.equal(state.escalations[0].requirementAction, undefined);
});
