// TODO 56/62 (H7/I7): defect affectedNfrIds re-verification with same-environment comparison and
// the red-green evidence chain.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import {
  defectAffectedNfrIds,
  defectNfrEvidenceBlockers,
} from "../lib/nfr-evidence.js";
import { defectRequiresNfrEvidence } from "../lib/service/dev.js";
import { sha256 } from "../lib/util.js";

const ENV_HASH = "sha256:" + "a".repeat(64);
process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;

function makeNfrState() {
  const controlDir = mkdtempSync(path.join(os.tmpdir(), "dsh-dnfr-ctl-"));
  const codeDir = mkdtempSync(path.join(os.tmpdir(), "dsh-dnfr-code-"));
  const id = "REQ-20260101-001";
  const dir = path.join(controlDir, ".requirements", id);
  mkdirSync(path.join(dir, "evidence"), { recursive: true });
  const design = "# 简易设计\n\n## 6. NFR 与设计响应\n\n无指标表。\n";
  writeFileSync(path.join(dir, "design-simple.md"), design, "utf8");
  const state = {
    schemaVersion: 1,
    id,
    title: "缺陷 NFR",
    description: "缺陷 NFR",
    type: "normal",
    mode: "simple",
    workflowVersion: 2,
    proposer: "tester",
    controlDir,
    codeDir,
    branch: "main",
    baseCommit: "abc",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    revision: 0,
    stage: "testing",
    status: "active",
    blockedOn: null,
    scope: { frozen: true, baselineRequirementIds: ["REQ-001"] },
    feasibility: { conditions: [], confirmedByReviewer: true },
    artifacts: {
      "simple-design": {
        kind: "simple-design",
        path: "design-simple.md",
        sha256: sha256(design),
        submittedAt: "2026-01-01T00:00:00.000Z",
        submittedBy: "fixture",
        version: 1,
      },
    },
    questions: [],
    reviews: [],
    defects: [],
    evidence: [],
    changes: [],
    escalations: [],
    config: { commands: {}, autoDetected: false },
    gaAnalysis: { status: "pending", itemIds: [], attempts: 0 },
    autoDrive: { enabled: false, paused: false, continuations: 0, noProgressCount: 0, lastRevision: 0, lastStage: "" },
    history: [],
    developmentStartedAt: "2026-01-01T00:00:00.000Z",
    baselineTriage: { completed: true, configOk: true, failures: [] },
    nfrApplicabilityMode: "enforced",
    evidencePolicy: { mode: "v2" },
    nfrApplicability: {
      schemaVersion: 1,
      sourceMode: "simple",
      artifactKind: "simple-design",
      artifactHash: sha256(design),
      artifactVersion: 1,
      mode: "some",
      challengeProfile: "full",
      rows: [
        { category: "性能/容量", status: "applicable", rationale: "性能可测", priority: "release-blocker", impactSurface: "查询" },
        { category: "安全", status: "applicable", rationale: "输入校验", priority: "required", impactSurface: "入口" },
        { category: "可维护性", status: "applicable", rationale: "结构评审", priority: "required", impactSurface: "模块" },
      ],
      metrics: [
        { category: "性能/容量", indicator: "响应时间", targetValue: "p95<200ms", measureMethod: "基准", evidenceMode: "automated", nfrId: "NFR-001" },
        { category: "安全", indicator: "输入校验", targetValue: "拒绝非法输入", measureMethod: "负面用例", evidenceMode: "automated", nfrId: "NFR-002" },
        { category: "可维护性", indicator: "结构评审", targetValue: "评审通过", measureMethod: "评审", evidenceMode: "review", nfrId: "NFR-003" },
      ],
      precheck: { triggered: [], triggers: [], hits: [] },
      challenges: [],
      confirmation: {
        confirmedBy: "req-tester",
        confirmedAt: "2026-01-01T00:00:00.000Z",
        artifactKind: "simple-design",
        artifactHash: sha256(design),
        artifactVersion: 1,
        schemaVersion: 1,
        mode: "some",
      },
      status: "confirmed",
      confirmedAt: "2026-01-01T00:00:00.000Z",
    },
    codeFingerprint: "fp",
  };
  return state;
}

function nfrEv(id, value, overrides = {}) {
  return {
    id,
    kind: "nfr",
    purpose: "nfr",
    command: "bench",
    exitCode: 0,
    durationMs: 1,
    at: "2026-01-02T00:00:10.000Z",
    logPath: "",
    logHash: "0",
    fingerprint: "fp",
    baseline: false,
    summary: "",
    nfrIds: ["NFR-001"],
    measurement: {
      schemaVersion: 1,
      nfrId: "NFR-001",
      scenario: "查询",
      metric: "response_time_ms",
      value,
      unit: "ms",
      aggregate: "p95",
      sampleCount: 30,
      threshold: { operator: "<", value: 200, unit: "ms" },
      environmentHash: ENV_HASH,
      computedVerdict: value < 200 ? "pass" : "fail",
    },
    environmentHash: ENV_HASH,
    ...overrides,
  };
}

function defectWith(overrides = {}) {
  return {
    id: "BUG-001",
    title: "性能回归",
    severity: "major",
    status: "fixed",
    steps: "s",
    expected: "e",
    actual: "a",
    raisedBy: "req-tester",
    raisedAt: "2026-01-01T00:00:00.000Z",
    fixedBy: "req-developer",
    fixedAt: "2026-01-02T00:00:00.000Z",
    nfrScope: {
      affectedNfrIds: ["NFR-001"],
      affectedNfrBasis: "触及查询执行路径",
      nfrImpactProposedBy: "req-developer",
      nfrImpactConfirmedBy: "req-tester",
      regressionBudget: { nfrId: "NFR-001", operator: "abs", value: 10, basis: "单次查询允许 +10ms 回归" },
      nfrBaselineEvidenceId: "EV-000",
    },
    ...overrides,
  };
}

test("affectedNfrIds scope: unknown IDs rejected, touchesExecutionPath maps to perf only, undecidable expands", () => {
  const state = makeNfrState();
  // unknown/not-applicable ID
  const unknown = defectWith({
    nfrScope: { affectedNfrIds: ["NFR-999"], nfrImpactConfirmedBy: "req-tester" },
  });
  const blockers = defectNfrEvidenceBlockers(state, unknown, "fp");
  assert.ok(blockers.some((item) => item.code === "ERR-NFR-051"));

  // touchesExecutionPath without declaration triggers only the performance domain NFR
  const perfOnly = defectAffectedNfrIds(state, { touchesExecutionPath: true });
  assert.deepEqual(perfOnly.ids, ["NFR-001"]);
  assert.equal(perfOnly.explicit, false);

  // undecidable (no declaration, no execution path) expands to all required/release-blocker automated
  const expanded = defectAffectedNfrIds(state, {});
  assert.deepEqual(expanded.ids.sort(), ["NFR-001", "NFR-002"]);
  assert.equal(expanded.expanded, true);

  // defectRequiresNfrEvidence respects an explicit empty scope
  assert.equal(defectRequiresNfrEvidence(state, { affectedNfrIds: [] }), false);
  assert.equal(defectRequiresNfrEvidence(state, { affectedNfrIds: ["NFR-001"] }), true);
  assert.equal(defectRequiresNfrEvidence(state, { touchesExecutionPath: true }), true);
});

test("same-environment baseline/after comparison and regression budget are enforced", () => {
  const state = makeNfrState();
  const baseline = nfrEv("EV-000", 175, { phase: "baseline", at: "2026-01-01T00:00:00.000Z", fingerprint: "pre-fp" });
  const after = nfrEv("EV-001", 183, { phase: "after" });
  const defect = defectWith();
  state.evidence = [baseline, after];

  // positive: same environment, within budget, threshold satisfied
  assert.deepEqual(defectNfrEvidenceBlockers(state, defect, "fp"), []);

  // baseline environment differs → ERR-NFR-052
  const envMismatch = {
    ...state,
    evidence: [{ ...baseline, environmentHash: "sha256:" + "b".repeat(64), measurement: { ...baseline.measurement, environmentHash: "sha256:" + "b".repeat(64) } }, after],
  };
  assert.ok(defectNfrEvidenceBlockers(envMismatch, defect, "fp").some((item) => item.code === "ERR-NFR-052"));

  // missing baseline → ERR-NFR-052
  const noBaseline = { ...state, evidence: [after] };
  assert.ok(defectNfrEvidenceBlockers(noBaseline, defect, "fp").some((item) => item.code === "ERR-NFR-052"));

  // missing budget → ERR-NFR-053
  const noBudget = defectWith({
    nfrScope: { ...defect.nfrScope, regressionBudget: undefined },
  });
  assert.ok(defectNfrEvidenceBlockers(state, noBudget, "fp").some((item) => item.code === "ERR-NFR-053"));

  // regression exceeds budget → ERR-NFR-053
  const tight = defectWith({
    nfrScope: { ...defect.nfrScope, regressionBudget: { nfrId: "NFR-001", operator: "abs", value: 5, basis: "只允许 +5ms" } },
  });
  assert.ok(defectNfrEvidenceBlockers(state, tight, "fp").some((item) => item.code === "ERR-NFR-053"));

  // after value over threshold with exit 0 / self-reported pass → ERR-NFR-047
  const over = nfrEv("EV-001", 250, { phase: "after", measurement: { ...nfrEv("x", 250).measurement, selfVerdict: "pass", computedVerdict: "pass" } });
  const overState = { ...state, evidence: [baseline, over] };
  const overBlockers = defectNfrEvidenceBlockers(overState, defect, "fp");
  assert.ok(overBlockers.some((item) => item.code === "ERR-NFR-047"));

  // failed latest attempt cannot be overridden by an earlier passing attempt (no best-of-N)
  const latestFailed = nfrEv("EV-002", 150, { exitCode: 1, at: "2026-01-02T00:00:20.000Z", attempt: 2, rerunReason: "rerun", rerunCategory: "environment" });
  const bestOf = { ...state, evidence: [baseline, after, latestFailed] };
  const bestBlockers = defectNfrEvidenceBlockers(bestOf, defect, "fp");
  assert.ok(bestBlockers.some((item) => item.code === "ERR-NFR-054" || item.code === "ERR-NFR-021"));

  // unclassified retry attempt → ERR-NFR-054
  const unclassified = nfrEv("EV-003", 183, { at: "2026-01-02T00:00:30.000Z", attempt: 2 });
  const unclassifiedState = { ...state, evidence: [baseline, after, unclassified] };
  assert.ok(defectNfrEvidenceBlockers(unclassifiedState, defect, "fp").some((item) => item.code === "ERR-NFR-054"));
});

test("red-green chain: pre-fix failing evidence → fix → same TC passing → global, with failures blocked", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-redgreen-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test User");
  mkdirSync(path.join(dir, "tests"), { recursive: true });
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module" }), "utf8");
  writeFileSync(path.join(dir, "tests", "repro.js"), "process.exit(1);\n", "utf8");
  writeFileSync(path.join(dir, "tests", "global.js"), "process.exit(0);\n", "utf8");
  git("add", ".");
  git("commit", "-m", "base");
  git("checkout", "-B", "main");
  const branch = git("rev-parse", "--abbrev-ref", "HEAD").trim();
  const baseCommit = git("rev-parse", "HEAD").trim();

  const id = "REQ-20260101-001";
  const controlDir = dir;
  mkdirSync(path.join(controlDir, ".requirements", id), { recursive: true });
  const design = "# 简易设计\n\n## 1. 背景与目标\n\n无状态纯函数。\n";
  writeFileSync(path.join(controlDir, ".requirements", id, "design-simple.md"), design, "utf8");
  const state = {
    schemaVersion: 1,
    id,
    title: "red-green",
    description: "red-green",
    type: "normal",
    mode: "simple",
    workflowVersion: 2,
    proposer: "tester",
    controlDir,
    codeDir: dir,
    branch,
    baseCommit,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    revision: 0,
    stage: "testing",
    status: "active",
    blockedOn: null,
    scope: { frozen: true, baselineRequirementIds: ["REQ-001"] },
    feasibility: { conditions: [], confirmedByReviewer: true },
    artifacts: {
      "simple-design": {
        kind: "simple-design",
        path: "design-simple.md",
        sha256: sha256(design),
        submittedAt: "2026-01-01T00:00:00.000Z",
        submittedBy: "fixture",
        version: 1,
      },
    },
    questions: [],
    reviews: [],
    defects: [],
    evidence: [],
    changes: [],
    escalations: [],
    config: {
      commands: {
        targeted: "node tests/repro.js {targets}",
        functional: "node tests/global.js",
      },
      autoDetected: false,
    },
    gaAnalysis: { status: "pending", itemIds: [], attempts: 0 },
    autoDrive: { enabled: false, paused: false, continuations: 0, noProgressCount: 0, lastRevision: 0, lastStage: "" },
    history: [],
    developmentStartedAt: "2026-01-01T00:00:00.000Z",
    baselineTriage: { completed: true, configOk: true, failures: [] },
    codeFingerprint: "",
  };
  saveState(state);

  const lead = { agent: "req-lead", sessionID: "ses_rg_lead" };
  const developer = { agent: "req-developer", sessionID: "ses_rg_dev" };
  const tester = { agent: "req-tester", sessionID: "ses_rg_tester" };

  const added = await service.defectAction(dir, tester, {
    requirementId: id,
    action: "add",
    title: "输入校验缺失",
    severity: "major",
    steps: "调用函数",
    expected: "抛错",
    actual: "返回 NaN",
    linkedCase: "TC-001",
  });
  const defectId = /BUG-\d{3}/.exec(added)[0];

  // fixing without a red-green chain is rejected
  await assert.rejects(
    () => service.defectAction(dir, developer, { requirementId: id, action: "fix", defectId, note: "修复" }),
    /ERR-EVID-034/,
  );

  // pre-fix failing run records the red-light evidence
  const pre = await service.verify(dir, tester, {
    requirementId: id,
    scope: "targeted",
    targets: ["TC-001"],
    defectId,
    phase: "pre-fix",
  });
  assert.match(pre, /exit=1/);
  let current = loadState(dir, id);
  let defect = current.defects.find((item) => item.id === defectId);
  assert.ok(defect.redGreen, "red-green record must be written after pre-fix failure");
  assert.equal(defect.redGreen.reproTcId, "TC-001");
  assert.notEqual(defect.redGreen.preFixFingerprint, "");

  // a pre-fix run that passes is rejected (cannot fake a red light)
  await service.defectAction(dir, tester, {
    requirementId: id,
    action: "add",
    title: "第二缺陷",
    severity: "major",
    steps: "s",
    expected: "e",
    actual: "a",
  }).then(async (text) => {
    const otherId = /BUG-\d{3}/.exec(text)[0];
    writeFileSync(path.join(dir, "tests", "repro.js"), "process.exit(0);\n", "utf8");
    await assert.rejects(
      () =>
        service.verify(dir, tester, {
          requirementId: id,
          scope: "targeted",
          targets: ["TC-002"],
          defectId: otherId,
          phase: "pre-fix",
        }),
      /ERR-EVID-034/,
    );
  });

  // after the fix the same TC passes targeted, then one global run, then tester verify
  writeFileSync(path.join(dir, "tests", "repro.js"), "process.exit(0);\n", "utf8");
  writeFileSync(path.join(dir, "src.js"), "export const fixed = true;\n", "utf8");
  git("add", ".");
  git("commit", "-m", "fix");

  await service.defectAction(dir, developer, { requirementId: id, action: "fix", defectId, note: "修复" });
  await service.verify(dir, tester, {
    requirementId: id,
    scope: "targeted",
    targets: ["TC-001"],
    defectId,
  });
  await service.verify(dir, developer, { requirementId: id, names: ["functional"], defectId });

  // regressing the frozen plan (repro TC removed) is rejected on the red-green check
  const beforeVerify = loadState(dir, id);
  beforeVerify.testPlanFrozenTcIds = ["TC-002"];
  saveState(beforeVerify);
  await assert.rejects(
    () => service.defectAction(dir, tester, { requirementId: id, action: "verify", defectId }),
    /ERR-EVID-035/,
  );
  const restored = loadState(dir, id);
  restored.testPlanFrozenTcIds = ["TC-001"];
  saveState(restored);
  const verified = await service.defectAction(dir, tester, { requirementId: id, action: "verify", defectId });
  assert.match(verified, /已验证关闭/);
});
