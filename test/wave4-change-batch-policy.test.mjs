// TODO wave 4 — change batches / layered defect regression / policy / metrics / next actions /
// auto-rendered defect report (items 26, 14, 15, 16, 17, 18, 28).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState, readEvents } from "../lib/store.js";
import { autoDetectCommands } from "../lib/service/create.js";
import {
  batchGlobalState,
  batchGlobalEvidenceBlockers,
  captureChangeRequestGuard,
  classifyChangeRequestImpact,
  collectChangeBatches,
  kindForStage,
  openOrJoinBatch,
  recordBatchGlobalEvidence,
  reworkRequirement,
} from "../lib/change-batch.js";
import {
  effectivePolicy,
  policyLooseningRequirement,
  policyViolation,
} from "../lib/policy.js";
import { buildMetrics, refreshMetrics, renderMetricsSummary } from "../lib/metrics.js";
import { nextActionsFor, renderNextActions, summarizeNext } from "../lib/next-actions.js";
import {
  applyDefectRegressionSection,
  computeDefectRenderHash,
  defectSectionIntegrityBlockers,
  renderDefectRegressionSection,
  syncDefectReportState,
} from "../lib/report-render.js";
import {
  defectRequiresNfrEvidence,
  defectAction,
} from "../lib/service/dev.js";
import { codeFingerprint } from "../lib/git.js";
import { createRequirementState } from "../lib/store.js";

process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;

const lead = { agent: "req-lead", sessionID: "ses_w4_lead" };
const developer = { agent: "req-developer", sessionID: "ses_w4_dev" };
const tester = { agent: "req-tester", sessionID: "ses_w4_tester" };

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}
function writeFile(root, relative, content) {
  const file = path.join(root, ...relative.split("/"));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
}
const TARGET_RUNNER = [
  'import { readFileSync } from "node:fs";',
  "for (const file of process.argv.slice(2)) {",
  '  if (readFileSync(file, "utf8").includes("FAIL")) process.exit(1);',
  "}",
  "process.exit(0);",
  "",
].join("\n");

async function makeProject({ testFiles = true } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-wave4-"));
  git(dir, "init");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "T");
  writeFile(dir, "package.json", JSON.stringify({ type: "module" }, null, 2));
  writeFile(dir, "src/app.js", "export const answer = 42;\nexport function run() { return answer; }\n");
  writeFile(dir, "src/other/util.js", "export const util = 1;\n");
  writeFile(dir, "tests/global-runner.js", "process.exit(0);\n");
  writeFile(dir, "tests/target-runner.js", TARGET_RUNNER);
  if (testFiles) {
    writeFile(
      dir,
      "tests/app.test.js",
      'import { answer } from "../src/app.js";\nif (answer !== 42) process.exit(1);\n// TC-001\n',
    );
    writeFile(dir, "tests/pass.case", "PASS\n");
  }
  git(dir, "add", ".");
  git(dir, "commit", "-m", "base");
  const created = await service.createRequirement(dir, lead, {
    description: "wave4 测试需求",
    codeDir: dir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  const state = loadState(dir, id);
  git(dir, "checkout", "-b", state.branch);
  state.stage = "testing";
  state.developmentStartedAt = new Date().toISOString();
  state.baseCommit = git(dir, "rev-parse", "HEAD").trim();
  state.config.commands = {
    functional: "node tests/global-runner.js",
    targeted: "node tests/target-runner.js {targets}",
  };
  saveState(state);
  return { dir, id };
}

function precommitFingerprint(project) {
  const state = loadState(project.dir, project.id);
  state.codeFingerprint = codeFingerprint(state.codeDir, state.baseCommit);
  saveState(state);
}

async function addDefect(project, overrides = {}) {
  const text = await service.defectAction(project.dir, tester, {
    requirementId: project.id,
    action: "add",
    title: "缺陷",
    severity: "major",
    steps: "步骤",
    expected: "预期",
    actual: "实际",
    ...overrides,
  });
  return /BUG-\d{3}/.exec(text)[0];
}
function fix(project, defectId, input = {}) {
  return service.defectAction(project.dir, developer, {
    requirementId: project.id,
    action: "fix",
    defectId,
    note: "修复",
    ...input,
  });
}
function verifyDefect(project, defectId) {
  return service.defectAction(project.dir, tester, {
    requirementId: project.id,
    action: "verify",
    defectId,
  });
}

function grantPolicy(project, profile) {
  const state = loadState(project.dir, project.id);
  const now = new Date().toISOString();
  state.escalations.push({
    id: `ESC-POL-${profile}`,
    topic: "policy loosening",
    context: "test",
    options: [],
    status: "resolved",
    decision: "accept",
    acceptedItems: [`policy:${profile}`],
    openedAt: now,
    resolvedAt: now,
  });
  saveState(state);
  const escId = `ESC-POL-${profile}`;
  return service.policyAction(project.dir, lead, {
    requirementId: project.id,
    action: "set",
    defectPolicy: profile,
    escalationId: escId,
    reason: "真人接受降档用于测试",
  });
}

test("policy: default strict, loosening requires exact resolved acceptedItems, tightening allowed", async () => {
  const project = await makeProject();
  let state = loadState(project.dir, project.id);
  assert.equal(effectivePolicy(state).defectPolicy, "strict");
  assert.equal(policyViolation("strict", "balanced"), true);
  assert.equal(policyLooseningRequirement("strict", "balanced"), "policy:balanced");
  assert.equal(policyLooseningRequirement("balanced", "strict"), null);
  // Non-lead cannot set policy.
  await assert.rejects(
    () =>
      service.policyAction(project.dir, developer, {
        requirementId: project.id,
        action: "set",
        defectPolicy: "strict",
        reason: "测试原因",
      }),
    /req-lead|主控|不允许|角色/,
  );
  // Illegal value + missing reason are rejected.
  await assert.rejects(
    () =>
      service.policyAction(project.dir, lead, {
        requirementId: project.id,
        action: "set",
        defectPolicy: "turbo",
        reason: "测试原因",
      }),
    /ERR-POL-001/,
  );
  await assert.rejects(
    () =>
      service.policyAction(project.dir, lead, {
        requirementId: project.id,
        action: "set",
        defectPolicy: "strict",
        reason: "x",
      }),
    /ERR-POL-001/,
  );
  // First strict -> balanced without escalation is rejected (no first-set bypass).
  await assert.rejects(
    () =>
      service.policyAction(project.dir, lead, {
        requirementId: project.id,
        action: "set",
        defectPolicy: "balanced",
        reason: "想放宽档位测试",
      }),
    /ERR-POL-001/,
  );
  // Escalation with only policy:balanced does not allow policy:light.
  const granted = await grantPolicy(project, "balanced");
  assert.match(granted, /defectPolicy=strict→balanced/);
  await assert.rejects(
    () =>
      service.policyAction(project.dir, lead, {
        requirementId: project.id,
        action: "set",
        defectPolicy: "light",
        escalationId: "ESC-POL-balanced",
        reason: "想再放宽档位",
      }),
    /ERR-POL-001/,
  );
  // Tightening (balanced -> strict) is allowed for lead without an escalation.
  const tightened = await service.policyAction(project.dir, lead, {
    requirementId: project.id,
    action: "set",
    defectPolicy: "strict",
    reason: "收紧回严格档位",
  });
  assert.match(tightened, /defectPolicy=balanced→strict/);
  state = loadState(project.dir, project.id);
  assert.equal(state.policy.defectPolicy, "strict");
  const events = readEvents(project.dir, project.id);
  const changed = events.filter((event) => event.action === "policy.changed");
  assert.ok(changed.some((event) => event.detail.from === "strict" && event.detail.to === "balanced"));
  assert.ok(changed.some((event) => event.detail.to === "strict" && event.detail.reason === "收紧回严格档位"));
  // Same value is a no-op without a new policy.changed event.
  const before = events.filter((event) => event.action === "policy.changed").length;
  const same = await service.policyAction(project.dir, lead, {
    requirementId: project.id,
    action: "set",
    defectPolicy: "strict",
    reason: "同档重复设置",
  });
  assert.match(same, /未变化/);
  const after = readEvents(project.dir, project.id).filter((event) => event.action === "policy.changed").length;
  assert.equal(after, before);
});

test("balanced defect batches: local verify only needs targeted; batch global once; new fix after completion opens a new batch", async () => {
  const project = await makeProject();
  await grantPolicy(project, "balanced");
  // Defect 1: local fix following the per-defect snapshot diff (developer confirms suggestion).
  const bug1 = await addDefect(project, { linkedCase: "tests/app.test.js" });
  writeFile(project.dir, "src/app.js", "export const answer = 43;\nexport function run() { return answer; }\n");
  const fixText = await fix(project, bug1, { confirmImpact: true, impactAnalysis: "仅修改单模块返回值，不涉及执行路径" });
  assert.match(fixText, /局部/);
  let state = loadState(project.dir, project.id);
  const d1 = state.defects.find((defect) => defect.id === bug1);
  assert.equal(d1.impactScope, "local");
  assert.ok(d1.impactConfirmedBy);
  assert.ok(d1.affectedTests.includes("tests/app.test.js"));
  // Verify without targeted is blocked; failed targeted is blocked; passing targeted allows local verify.
  await assert.rejects(() => verifyDefect(project, bug1), /局部|targeted/);
  await service.verify(project.dir, developer, {
    requirementId: project.id,
    scope: "targeted",
    targets: ["tests/app.test.js"],
    defectId: bug1,
  });
  const verified = await verifyDefect(project, bug1);
  assert.match(verified, /局部已验证/);
  state = loadState(project.dir, project.id);
  const d1b = state.defects.find((defect) => defect.id === bug1);
  assert.ok(d1b.localVerifiedAt);
  assert.equal(d1b.batchGlobalVerifiedAt, undefined);
  const batch1Id = d1b.batchId;
  assert.ok(batch1Id);
  assert.ok(batchGlobalEvidenceBlockers(state, codeFingerprint(state.codeDir, state.baseCommit)).length > 0);
  // Defect 2 joins the same open batch (no batch global completed yet).
  const bug2 = await addDefect(project, { linkedCase: "tests/pass.case" });
  writeFile(project.dir, "src/app.js", "export const answer = 44;\nexport function run() { return answer; }\n");
  await fix(project, bug2, {
    impactScope: "local",
    affectedTests: ["tests/pass.case"],
    impactAnalysis: "仅修改单模块返回值，不涉及执行路径",
  });
  state = loadState(project.dir, project.id);
  assert.equal(state.defects.find((defect) => defect.id === bug2).batchId, batch1Id);
  const batch = state.changeBatches.find((item) => item.id === batch1Id);
  assert.equal(batch.items.filter((item) => item.kind === "defect").length, 2);
  // Both defects need targeted after the new fix (fingerprint changed).
  await service.verify(project.dir, developer, {
    requirementId: project.id,
    scope: "targeted",
    targets: ["tests/app.test.js"],
    defectId: bug1,
  });
  await service.verify(project.dir, developer, {
    requirementId: project.id,
    scope: "targeted",
    targets: ["tests/pass.case"],
    defectId: bug2,
  });
  // Batch globals wait for both local targeted passes under balanced.
  const global = await service.verify(project.dir, developer, { requirementId: project.id, names: ["functional"] });
  assert.match(global, /全部命令通过/);
  state = loadState(project.dir, project.id);
  const completed = state.changeBatches.find((item) => item.id === batch1Id);
  assert.ok(completed.globalCompletedAt);
  assert.deepEqual([...completed.coveredDefectIds].sort(), [bug1, bug2].sort());
  const globalEv = state.evidence.find((item) => item.batchId === batch1Id && item.coveredDefects?.length);
  assert.ok(globalEv);
  assert.ok(globalEv.coveredDefects.includes(bug1) && globalEv.coveredDefects.includes(bug2));
  assert.equal(batchGlobalEvidenceBlockers(state, globalEv.fingerprint).length, 0);
  // Verify defect 2 now records batch global completion on the defect (already covered).
  await verifyDefect(project, bug2);
  state = loadState(project.dir, project.id);
  assert.ok(state.defects.find((defect) => defect.id === bug2).batchGlobalVerifiedAt);
  // A new fix after the batch global completed opens a NEW batch (F7).
  const bug3 = await addDefect(project, { linkedCase: "tests/pass.case" });
  await fix(project, bug3, { impactScope: "local", affectedTests: ["tests/pass.case"] });
  state = loadState(project.dir, project.id);
  const batch3Id = state.defects.find((defect) => defect.id === bug3).batchId;
  assert.notEqual(batch3Id, batch1Id);
  // Fingerprint change invalidates old batch global state but keeps the batch id.
  assert.equal(batchGlobalState(completed, "some-other-fingerprint"), "stale-fingerprint");
});

test("batch global evidence validation: failing/insufficient coverage/foreign fingerprint rejected (ERR-BATCH-001)", async () => {
  const project = await makeProject();
  const bug = await addDefect(project);
  await fix(project, bug);
  let state = loadState(project.dir, project.id);
  const batch = state.changeBatches.find((item) => item.kind === "defect");
  assert.ok(batch);
  const fp = codeFingerprint(state.codeDir, state.baseCommit);
  const now = new Date(Date.now() + 1000).toISOString();
  state.evidence.push(
    {
      id: "EV-901",
      kind: "functional",
      command: "x",
      exitCode: 1,
      durationMs: 1,
      at: now,
      logPath: "x",
      logHash: "0",
      fingerprint: fp,
      baseline: false,
      summary: "fail",
      coveredDefects: [bug],
    },
    {
      id: "EV-902",
      kind: "functional",
      command: "x",
      exitCode: 0,
      durationMs: 1,
      at: now,
      logPath: "x",
      logHash: "0",
      fingerprint: fp,
      baseline: false,
      summary: "pass",
      coveredDefects: ["BUG-999"],
    },
    {
      id: "EV-903",
      kind: "functional",
      command: "x",
      exitCode: 0,
      durationMs: 1,
      at: now,
      logPath: "x",
      logHash: "0",
      fingerprint: "other-fp",
      baseline: false,
      summary: "pass",
      coveredDefects: [bug],
    },
  );
  saveState(state);
  assert.throws(() => recordBatchGlobalEvidence(state, batch.id, "EV-901", fp), /ERR-BATCH-001/);
  assert.throws(() => recordBatchGlobalEvidence(state, batch.id, "EV-902", fp), /ERR-BATCH-001/);
  assert.throws(() => recordBatchGlobalEvidence(state, batch.id, "EV-903", fp), /ERR-BATCH-001/);
  // A valid passing evidence covering the batch defects and final fingerprint completes it.
  state.evidence.push({
    id: "EV-904",
    kind: "functional",
    command: "x",
    exitCode: 0,
    durationMs: 1,
    at: now,
    logPath: "x",
    logHash: "0",
    fingerprint: fp,
    baseline: false,
    summary: "pass",
    coveredDefects: [bug],
  });
  recordBatchGlobalEvidence(state, batch.id, "EV-904", fp);
  assert.ok(batch.globalCompletedAt);
  assert.equal(batch.items.find((item) => item.ref === bug).status, "globally-verified");
});

test("impact suggestion: per-defect snapshot diff, suggestion only, blocker/shared/uncertain never local", async () => {
  const project = await makeProject();
  // Local suggestion (single module change + test file import) — but not applied without confirmation.
  const bug = await addDefect(project, { linkedCase: "tests/app.test.js" });
  writeFile(project.dir, "src/app.js", "export const answer = 7;\nexport function run() { return answer; }\n");
  await fix(project, bug, {});
  let state = loadState(project.dir, project.id);
  let defect = state.defects.find((item) => item.id === bug);
  assert.equal(defect.impactSuggestion.suggestedScope, "local");
  assert.equal(defect.impactScope, "global", "suggestion must not auto-apply local");
  assert.ok(defect.impactSuggestion.affectedTests.includes("tests/app.test.js"));
  // Confirm on a re-fix (with a fresh per-defect diff) applies local and records confirmation.
  writeFile(project.dir, "src/app.js", "export const answer = 9;\nexport function run() { return answer; }\n");
  await fix(project, bug, { confirmImpact: true });
  state = loadState(project.dir, project.id);
  defect = state.defects.find((item) => item.id === bug);
  assert.equal(defect.impactScope, "local");
  assert.ok(defect.impactConfirmedBy);
  // Blocker defect never downgrades even with a local file diff.
  const blocker = await addDefect(project, { severity: "blocker", linkedCase: "tests/app.test.js" });
  writeFile(project.dir, "src/app.js", "export const answer = 8;\nexport function run() { return answer; }\n");
  await fix(project, blocker, { confirmImpact: true });
  state = loadState(project.dir, project.id);
  assert.equal(state.defects.find((item) => item.id === blocker).impactScope, "global");
  assert.equal(state.defects.find((item) => item.id === blocker).impactSuggestion.suggestedScope, "global");
  // Shared/contract path change never downgrades.
  const shared = await addDefect(project, { linkedCase: "tests/app.test.js" });
  writeFile(project.dir, "src/contracts/api.js", "export const contract = 1;\n");
  await fix(project, shared, { confirmImpact: true });
  state = loadState(project.dir, project.id);
  assert.equal(state.defects.find((item) => item.id === shared).impactScope, "global");
  assert.match(
    state.defects.find((item) => item.id === shared).impactSuggestion.reasons.join(" "),
    /契约|共享|构建|入口|global/i,
  );
  // No diff at all (uncertain) -> global.
  const noDiff = await addDefect(project);
  await fix(project, noDiff, { confirmImpact: true });
  state = loadState(project.dir, project.id);
  assert.equal(state.defects.find((item) => item.id === noDiff).impactScope, "global");
  // Unchanged suggestion endpoint did not use base..HEAD cumulative (only this defect's snapshot):
  // the no-diff defect saw an empty diff even though base..HEAD had earlier changes.
  assert.equal(state.defects.find((item) => item.id === noDiff).impactSuggestion.changedFiles.length, 0);
});

test("NFR trigger narrowed under balanced (F6): no per-defect NFR just because requirement has NFR indicators", () => {
  const state = createRequirementState({
    controlDir: mkdtempSync(path.join(os.tmpdir(), "dsh-w4-nfr-")),
    codeDir: mkdtempSync(path.join(os.tmpdir(), "dsh-w4-nfr-code-")),
    id: "REQ-20261219-900",
    title: "nfr",
    description: "nfr",
    type: "normal",
    proposer: "u",
    branch: "req/x",
    autoDrive: false,
  });
  state.simpleDesignMode = undefined;
  const localDefect = {
    impactScope: "local",
    impactAnalysis: "只修改提示文案，不影响执行路径",
    linkedCase: "tests/x.test.js",
  };
  const props = {
    touchesExecutionPath: undefined,
    nfrScope: undefined,
    affectedNfrIds: undefined,
  };
  assert.equal(
    defectRequiresNfrEvidence(state, { ...props, ...localDefect }, "balanced"),
    false,
  );
  assert.equal(
    defectRequiresNfrEvidence(
      state,
      { ...props, ...localDefect, touchesExecutionPath: true },
      "balanced",
    ),
    true,
  );
  // Unknown execution-path scope defaults to requiring NFR evidence under non-strict policies.
  assert.equal(defectRequiresNfrEvidence(state, { ...props }, "balanced"), true);
  // Independently confirmed not-hit exempts the requirement.
  assert.equal(
    defectRequiresNfrEvidence(
      state,
      { ...props, ...localDefect, executionPathConfirmed: false, executionPathConfirmedBy: "req-tester" },
      "balanced",
    ),
    false,
  );
});

test("reworkRequirement matrix and wording CR guard (F10)", async () => {
  const project = await makeProject();
  const state = loadState(project.dir, project.id);
  const now = new Date().toISOString();
  state.defects.push(
    { id: "BUG-001", title: "local", severity: "tiny", status: "fixed", steps: "", expected: "", actual: "", impactScope: "local", affectedTests: ["tests/app.test.js"], fixedAt: now, raisedBy: "req-tester", raisedAt: now },
    { id: "BUG-002", title: "global", severity: "major", status: "fixed", steps: "", expected: "", actual: "", impactScope: "global", fixedAt: now, raisedBy: "req-tester", raisedAt: now },
    { id: "BUG-003", title: "blocker", severity: "blocker", status: "fixed", steps: "", expected: "", actual: "", impactScope: "local", affectedTests: ["tests/app.test.js"], fixedAt: now, raisedBy: "req-tester", raisedAt: now },
  );
  saveState(state);
  const localReq = reworkRequirement(
    state,
    "defect",
    [{ ref: "BUG-001", kind: "defect", status: "fixed", addedAt: now }],
    "strict",
  );
  assert.equal(localReq.lane, "targeted-only");
  assert.equal(localReq.reReview, "none");
  assert.ok(localReq.verifyCommands.includes("targeted"));
  assert.ok(localReq.artifactUpdates.includes("test-report"));
  const globalReq = reworkRequirement(
    state,
    "defect",
    [{ ref: "BUG-002", kind: "defect", status: "fixed", addedAt: now }],
    "balanced",
  );
  assert.equal(globalReq.lane, "scoped-reverify");
  assert.equal(globalReq.reReview, "scoped-diff");
  const blockerReq = reworkRequirement(
    state,
    "defect",
    [{ ref: "BUG-003", kind: "defect", status: "fixed", addedAt: now }],
    "light",
  );
  assert.equal(blockerReq.lane, "full-rework");
  assert.equal(blockerReq.reReview, "full");
  assert.ok(blockerReq.verifyCommands.includes("build"));
  // Wording CR guard: unchanged source keeps the wording fast lane, any source change upgrades.
  const guard = captureChangeRequestGuard(state);
  const cr = { id: "CR-001", impact: "wording", guard };
  const unchanged = classifyChangeRequestImpact(state, cr);
  assert.equal(unchanged.impact, "wording");
  assert.equal(unchanged.upgraded, false);
  state.changes.push({
    id: "CR-001",
    description: "措辞",
    impact: "wording",
    requirementIds: [],
    status: "open",
    openedAt: now,
    guard,
  });
  saveState(state);
  const wordingReq = reworkRequirement(
    loadState(project.dir, project.id),
    "cr-wording",
    [{ ref: "CR-001", kind: "change-request", status: "open", addedAt: now }],
    "strict",
  );
  assert.equal(wordingReq.lane, "targeted-only");
  assert.deepEqual(wordingReq.verifyCommands, []);
  // Source change after guard -> auto upgrade.
  writeFile(project.dir, "src/app.js", "export const answer = 99;\n");
  git(project.dir, "add", "src/app.js");
  git(project.dir, "commit", "-m", "change source after wording CR");
  const state2 = loadState(project.dir, project.id);
  const upgraded = classifyChangeRequestImpact(state2, cr);
  assert.equal(upgraded.impact, "scope");
  assert.equal(upgraded.upgraded, true);
  assert.ok(upgraded.changed.includes("codeFingerprint"));
  const upgradedReq = reworkRequirement(
    state2,
    "cr-wording",
    [{ ref: "CR-001", kind: "change-request", status: "open", addedAt: now }],
    "strict",
  );
  assert.equal(upgradedReq.lane, "full-rework");
  assert.equal(upgradedReq.reReview, "full");
  assert.ok(upgradedReq.verifyCommands.includes("build"));
  // Review/test rework kinds.
  assert.equal(kindForStage("code_review"), "review-rework");
  assert.equal(kindForStage("test_code_review"), "test-rework");
  const reviewReq = reworkRequirement(state, "review-rework", [{ ref: "F-001", kind: "finding", status: "open", addedAt: now }], "strict");
  assert.equal(reviewReq.reReview, "scoped-diff");
  assert.ok(reviewReq.verifyCommands.includes("functional"));
  const testReq = reworkRequirement(state, "test-rework", [{ ref: "F-002", kind: "finding", status: "open", addedAt: now }], "strict");
  assert.ok(testReq.artifactUpdates.includes("test-plan"));
  assert.ok(testReq.verifyCommands.includes("targeted"));
});

test("legacy state synthesizes batches read-only; openOrJoinBatch joins and closes", async () => {
  const project = await makeProject();
  const state = loadState(project.dir, project.id);
  const now = new Date().toISOString();
  state.defects.push({
    id: "BUG-001", title: "legacy", severity: "minor", status: "verified", steps: "", expected: "", actual: "",
    raisedBy: "req-tester", raisedAt: now, fixedAt: now, verifiedAt: now, verifiedBy: "req-tester",
  });
  saveState(state);
  const legacy = loadState(project.dir, project.id);
  const synthesized = collectChangeBatches(legacy);
  assert.ok(synthesized.length >= 1);
  assert.equal(synthesized[0].kind, "defect");
  assert.equal(legacy.changeBatches, undefined, "synthesis must not write state");
  // Join semantics on an in-memory state.
  const fresh = createRequirementState({
    controlDir: mkdtempSync(path.join(os.tmpdir(), "dsh-w4-batch-")),
    codeDir: mkdtempSync(path.join(os.tmpdir(), "dsh-w4-batch-code-")),
    id: "REQ-20261219-901",
    title: "b",
    description: "b",
    type: "normal",
    proposer: "u",
    branch: "req/y",
    autoDrive: false,
  });
  const b1 = openOrJoinBatch(fresh, "defect", "testing", [
    { ref: "BUG-001", kind: "defect", status: "fixed", addedAt: now },
  ], "local", "dev");
  const b2 = openOrJoinBatch(fresh, "defect", "testing", [
    { ref: "BUG-002", kind: "defect", status: "fixed", addedAt: now },
  ], "global", "dev");
  assert.equal(b1.id, b2.id);
  assert.equal(b1.scopeImpact, "global", "mixed scopes upgrade to global");
  assert.equal(b1.items.length, 2);
  // After global completion, a new fix opens a new batch.
  fresh.evidence.push({
    id: "EV-001", kind: "functional", command: "x", exitCode: 0, durationMs: 1, at: now,
    logPath: "x", logHash: "0", fingerprint: "fp", baseline: false, summary: "ok",
    coveredDefects: ["BUG-001", "BUG-002"],
  });
  fresh.defects.push(
    { id: "BUG-001", title: "a", severity: "minor", status: "fixed", steps: "", expected: "", actual: "", raisedBy: "req-tester", raisedAt: now },
    { id: "BUG-002", title: "b", severity: "minor", status: "fixed", steps: "", expected: "", actual: "", raisedBy: "req-tester", raisedAt: now },
  );
  recordBatchGlobalEvidence(fresh, b1.id, "EV-001", "fp");
  assert.ok(b1.globalCompletedAt);
  const b3 = openOrJoinBatch(fresh, "defect", "testing", [
    { ref: "BUG-003", kind: "defect", status: "fixed", addedAt: now },
  ], "local", "dev");
  assert.notEqual(b3.id, b1.id);
});

test("auto-rendered defect report section: all defects/evidence, tamper rejected, semantic hash changes", async () => {
  const project = await makeProject();
  const bug = await addDefect(project, { linkedCase: "tests/app.test.js" });
  writeFile(project.dir, "src/app.js", "export const answer = 5;\nexport function run() { return answer; }\n");
  await fix(project, bug, { impactScope: "local", affectedTests: ["tests/app.test.js"] });
  let state = loadState(project.dir, project.id);
  const fp = codeFingerprint(state.codeDir, state.baseCommit);
  state.evidence.push({
    id: "EV-050", kind: "targeted", scope: "targeted", command: "x", exitCode: 0, durationMs: 1,
    at: new Date().toISOString(), logPath: "x", logHash: "0", fingerprint: fp, baseline: false,
    summary: "pass", defectId: bug, targets: ["tests/app.test.js"],
  });
  saveState(state);
  state = loadState(project.dir, project.id);
  const rendered = renderDefectRegressionSection(state);
  assert.match(rendered.markdown, /BUG-001/);
  assert.match(rendered.markdown, /EV-050/);
  assert.match(rendered.markdown, /defect-regression:auto/);
  assert.match(rendered.markdown, /renderHash=/);
  const report = `# 测试报告\n\n## 1. 执行摘要\n执行。\n`;
  const applied = applyDefectRegressionSection(report, state);
  assert.match(applied.markdown, /## 9\. 回归验证/);
  assert.equal(defectSectionIntegrityBlockers(state, applied.markdown).length, 0);
  // Hand-edited auto section is rejected with ERR-ART-023.
  const tampered = applied.markdown.replace("BUG-001", "BUG-999");
  const blockers = defectSectionIntegrityBlockers(state, tampered);
  assert.ok(blockers.some((item) => item.includes("ERR-ART-023")));
  // New defect/evidence changes the semantic hash even if the disk report is unchanged.
  const before = computeDefectRenderHash(state);
  const versionBefore = state.defectReportVersion ?? 1;
  state.evidence.push({
    id: "EV-051", kind: "functional", scope: "global", command: "x", exitCode: 0, durationMs: 1,
    at: new Date().toISOString(), logPath: "x", logHash: "0", fingerprint: fp, baseline: false,
    summary: "pass",
  });
  syncDefectReportState(state);
  const after = computeDefectRenderHash(state);
  assert.notEqual(before, after);
  assert.ok((state.defectReportVersion ?? 0) > versionBefore);
  // Applying the section on the unchanged report uses the new state rendering.
  const reapplied = applyDefectRegressionSection(applied.markdown, state);
  assert.match(reapplied.markdown, /EV-051/);
});

test("metrics, gate.blocked event, next actions and req_status json block", async () => {
  const project = await makeProject();
  // A blocked advance records gate.blocked with codes.
  const freshDir = mkdtempSync(path.join(os.tmpdir(), "dsh-w4-advance-"));
  git(freshDir, "init");
  git(freshDir, "config", "user.email", "t@example.com");
  git(freshDir, "config", "user.name", "T");
  writeFile(freshDir, "package.json", JSON.stringify({ type: "module" }));
  git(freshDir, "add", ".");
  git(freshDir, "commit", "-m", "base");
  const created = await service.createRequirement(freshDir, lead, {
    description: "advance metrics",
    codeDir: freshDir,
    autoDrive: false,
  });
  const advId = /REQ-\d{8}-\d{3}/.exec(created)[0];
  await assert.rejects(() => service.advance(freshDir, lead, { requirementId: advId }));
  const advEvents = readEvents(freshDir, advId);
  const blockedEv = advEvents.find((event) => event.action === "gate.blocked");
  assert.ok(blockedEv);
  assert.ok(Array.isArray(blockedEv.detail.codes) && blockedEv.detail.codes.length > 0);
  // metrics.json is written under .requirements/<id>/ and buildMetrics derives from state+events.
  const state = loadState(freshDir, advId);
  refreshMetrics(freshDir, state);
  const metricsFile = path.join(freshDir, ".requirements", advId, "metrics.json");
  const parsed = JSON.parse(readFileSync(metricsFile, "utf8"));
  assert.equal(parsed.schemaVersion, 1);
  const metrics = buildMetrics(state, advEvents);
  assert.ok(metrics.gateBlocks[blockedEv.detail.codes[0]] >= 1);
  assert.ok(metrics.commandRuns === 0);
  const summary = renderMetricsSummary(metrics);
  assert.match(summary, /## 度量摘要/);
  // statusText has executable next actions + parseable json req-status block and keeps gate text.
  const status = service.statusText(loadState(freshDir, advId));
  assert.match(status, /## 可执行下一步/);
  assert.match(status, /## 门禁/);
  assert.match(status, /## 下一步/);
  const jsonMatch = /```json req-status\n([\s\S]*?)\n```/.exec(status);
  assert.ok(jsonMatch, "json req-status block present");
  const parsedStatus = JSON.parse(jsonMatch[1]);
  assert.equal(parsedStatus.stage, state.stage);
  assert.ok(Array.isArray(parsedStatus.nextActions));
  assert.ok(parsedStatus.nextActions.length > 0);
  // Blocker code mapping: representative codes map to the right {role, tool}; ok -> req_advance.
  const fakeState = { ...state, stage: "development" };
  const actionsFor = (blockers) => nextActionsFor(fakeState, { ok: false, blockers });
  assert.equal(actionsFor(["[ERR-POL-001] 策略档位"]).find((a) => a.tool === "req_policy")?.role, "req-lead");
  assert.equal(actionsFor(["[ERR-SMOKE-001] smoke 证据"]).find((a) => a.tool === "req_verify")?.role, "req-lead");
  assert.equal(actionsFor(["unrecognized blocker text"]).find((a) => a.tool === "req_status")?.role, "req-lead");
  assert.equal(nextActionsFor(fakeState, { ok: true }).find((a) => a.tool === "req_advance")?.role, "req-lead");
  const rendered = renderNextActions(summarizeNext(fakeState, { ok: false, blockers: ["[ERR-CFG-001] x"] }));
  assert.match(rendered, /## 可执行下一步/);
  assert.match(rendered, /json req-status/);
});

test("req_brief batchId appends the batch section; without batchId output is unchanged", async () => {
  const project = await makeProject();
  const bug = await addDefect(project, { linkedCase: "tests/app.test.js" });
  await fix(project, bug, { impactScope: "local", affectedTests: ["tests/app.test.js"] });
  const state = loadState(project.dir, project.id);
  const batch = state.changeBatches.find((item) => item.kind === "defect");
  assert.ok(batch);
  const plain = service.getBrief(project.dir, lead, { requirementId: project.id, role: "req-tester" });
  assert.equal(plain, service.briefText(state, "req-tester"), "default output unchanged");
  assert.equal(plain.includes("本轮变更批次"), false);
  const withBatch = service.getBrief(project.dir, lead, {
    requirementId: project.id,
    role: "req-tester",
    batchId: batch.id,
  });
  assert.match(withBatch, new RegExp(`本轮变更批次（${batch.id}`));
  assert.match(withBatch, /未闭环/);
  assert.match(withBatch, /必需命令/);
  assert.match(withBatch, /需要更新/);
});
