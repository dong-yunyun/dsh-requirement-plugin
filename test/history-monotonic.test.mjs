// TODO 67 (J4): CR history is append-only with supersede chains and monotonic IDs/versions/rounds.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState, latestReview } from "../lib/store.js";
import { allocateId, allocateArtifactVersion, allocateReviewRound, normalizeHistoryState } from "../lib/history.js";
import { TEMPLATES } from "../lib/constants.js";

const lead = { agent: "req-lead", sessionID: "ses_hist_lead" };
const designer = { agent: "req-designer-p2", sessionID: "ses_hist_designer" };

function makeDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function baseState(dir) {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    workflowVersion: 2,
    id: "REQ-20261218-010",
    title: "历史单调",
    description: "历史单调",
    type: "normal",
    mode: "simple",
    proposer: "tester",
    controlDir: dir,
    codeDir: dir,
    branch: "main",
    createdAt: now,
    updatedAt: now,
    revision: 0,
    stage: "simple_design",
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

test("CR invalidation is append-only: old artifacts/reviews kept as superseded with chain, active empty", async () => {
  const dir = makeDir("dsh-history-");
  writeFileSync(path.join(dir, "package.json"), "{}", "utf8");
  const state = baseState(dir);
  state.artifacts["simple-design"] = {
    kind: "simple-design",
    path: path.join(dir, "simple-design.md"),
    sha256: "abc",
    submittedAt: "2026-12-18T00:00:00.000Z",
    submittedBy: "req-designer-p2",
    version: 1,
  };
  state.artifactHistory = { "simple-design": [{ ...state.artifacts["simple-design"] }] };
  state.reviews.push({
    stage: "simple_review",
    round: 1,
    artifactKind: "simple-design",
    artifactHash: "abc",
    requiredReviewers: ["req-quality-reviewer"],
    submissions: [],
    findings: [
      {
        id: "F-001",
        stage: "simple_review",
        severity: "major",
        category: "completeness",
        location: "simple-design.md",
        description: "x",
        suggestion: "y",
        ownerRole: "req-designer-p2",
        status: "open",
        artifactHashAtFinding: "abc",
        raisedBy: "req-quality-reviewer",
        raisedAt: "2026-12-18T00:00:00.000Z",
      },
    ],
    observations: [],
    status: "pending",
    startedAt: "2026-12-18T00:00:00.000Z",
    updatedAt: "2026-12-18T00:00:00.000Z",
  });
  saveState(state);

  const text = await service.changeAction(dir, lead, {
    requirementId: state.id,
    action: "open",
    description: "范围变更：补充输入校验",
    impact: "scope",
  });
  assert.match(text, /CR-001/);
  const current = loadState(dir, state.id);
  assert.equal(current.artifacts["simple-design"], undefined, "active map no longer exposes the old version");
  const history = current.artifactHistory["simple-design"];
  assert.equal(history.length, 1, "old version is kept in append-only history");
  assert.equal(history[0].status, "superseded");
  assert.equal(history[0].supersededBy, "CR-001");
  assert.equal(history[0].version, 1);
  const review = current.reviews.find((item) => item.stage === "simple_review");
  assert.equal(review.superseded, true, "superseded review is kept for audit");
  assert.equal(review.supersededBy, "CR-001");
  assert.equal(review.findings[0].status, "superseded", "open findings are superseded, not deleted");
  assert.equal(latestReview(current, "simple_review"), undefined, "active review selection ignores superseded");
  assert.equal(current.changes[0].id, "CR-001");
  assert.equal(current.changes[0].supersededArtifacts[0].kind, "simple-design");
  assert.equal(current.changes[0].supersededReviewRounds[0].round, 1);
  assert.equal(current.counters.change, 1);
});

test("artifact version, review round and F/OBS/CR IDs are monotonic across CR (never reused)", async () => {
  const dir = makeDir("dsh-history-");
  writeFileSync(path.join(dir, "package.json"), "{}", "utf8");
  const state = baseState(dir);
  saveState(state);
  // Simulate a first round of IDs/versions, then CR invalidation (records deleted from active map).
  let current = loadState(dir, state.id);
  const a1 = allocateArtifactVersion(current, "simple-design");
  const r1 = allocateReviewRound(current, "simple_review");
  const f1 = allocateId(current, "finding");
  const o1 = allocateId(current, "observation");
  const c1 = allocateId(current, "change");
  assert.equal(a1, 1);
  assert.equal(r1, 1);
  assert.equal(f1, "F-001");
  assert.equal(o1, "OBS-001");
  assert.equal(c1, "CR-001");
  saveState(current);
  // Second round must continue, never restart from counts.
  current = loadState(dir, state.id);
  assert.equal(allocateArtifactVersion(current, "simple-design"), 2);
  assert.equal(allocateReviewRound(current, "simple_review"), 2);
  assert.equal(allocateId(current, "finding"), "F-002");
  assert.equal(allocateId(current, "observation"), "OBS-002");
  assert.equal(allocateId(current, "change"), "CR-002");
  assert.equal(allocateId(current, "question"), "Q-001");
  assert.equal(allocateId(current, "defect"), "BUG-001");
  assert.equal(allocateId(current, "evidence"), "EV-001");
  assert.equal(allocateId(current, "escalation"), "ESC-001");
});

test("legacy state without counters/artifactHistory initializes from current maxima and stays monotonic", () => {
  const dir = makeDir("dsh-history-legacy-");
  const raw = baseState(dir);
  raw.artifacts["design-p1"] = {
    kind: "design-p1",
    path: "x",
    sha256: "s",
    submittedAt: "t",
    submittedBy: "u",
    version: 3,
  };
  raw.reviews.push({
    stage: "design_p1_review",
    round: 2,
    artifactKind: "design-p1",
    artifactHash: "s",
    requiredReviewers: [],
    submissions: [],
    findings: [
      {
        id: "F-005",
        stage: "design_p1_review",
        severity: "minor",
        category: "wording",
        location: "x",
        description: "x",
        suggestion: "y",
        ownerRole: "req-designer-p1",
        status: "closed",
        artifactHashAtFinding: "s",
        raisedBy: "req-reviewer-p1",
        raisedAt: "t",
      },
    ],
    observations: [
      {
        id: "OBS-004",
        stage: "design_p1_review",
        ownerRole: "req-designer-p1",
        location: "x",
        description: "x",
        suggestion: "y",
        status: "disposed",
        raisedBy: "req-reviewer-p1",
        raisedAt: "t",
      },
    ],
    status: "approved",
    startedAt: "t",
    updatedAt: "t",
  });
  saveState(raw);
  const loaded = loadState(dir, raw.id);
  assert.equal(loaded.counters.finding, 5);
  assert.equal(loaded.counters.observation, 4);
  assert.equal(loaded.counters.artifactVersion["design-p1"], 3);
  assert.equal(loaded.counters.reviewRound["design_p1_review"], 2);
  assert.equal(loaded.artifactHistory["design-p1"].length, 1);
  assert.equal(loaded.artifactHistory["design-p1"][0].version, 3);
  assert.equal(allocateId(loaded, "finding"), "F-006");
  assert.equal(allocateId(loaded, "observation"), "OBS-005");
  assert.equal(allocateArtifactVersion(loaded, "design-p1"), 4);
  assert.equal(allocateReviewRound(loaded, "design_p1_review"), 3);
});

test("a counter lower than the historical maximum is corrected upward (never regresses)", () => {
  const dir = makeDir("dsh-history-counter-");
  const raw = baseState(dir);
  raw.questions = [{ id: "Q-009", text: "q", blocking: true, status: "open" }];
  raw.counters = {
    question: 2,
    finding: 0,
    observation: 0,
    defect: 0,
    evidence: 0,
    change: 0,
    escalation: 0,
    confirmation: 0,
    reviewRound: {},
    artifactVersion: {},
  };
  saveState(raw);
  const loaded = loadState(dir, raw.id);
  assert.equal(loaded.counters.question, 9, "counter corrected to historical max");
  assert.equal(allocateId(loaded, "question"), "Q-010");
});
