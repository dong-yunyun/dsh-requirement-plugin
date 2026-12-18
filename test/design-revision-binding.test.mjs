// TODO 83 (M1/M7): design revisions, implementation-input freeze, explicit evidence reuse.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  computeDesignHash,
  currentDesignRevision,
  recordDesignRevision,
  recordImplementationInput,
  closeImplementationInput,
  evidenceBindingBlockers,
  buildEvidenceReuseRecords,
  implementationInputBlockers,
  designBindingForState,
} from "../lib/design-revisions.js";
import { sha256, stableStringify } from "../lib/util.js";
import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";

function makeState() {
  const controlDir = mkdtempSync(path.join(os.tmpdir(), "dsh-dr-ctl-"));
  const codeDir = mkdtempSync(path.join(os.tmpdir(), "dsh-dr-code-"));
  const id = "REQ-20260101-001";
  const dir = path.join(controlDir, ".requirements", id);
  mkdirSync(path.join(dir, "evidence"), { recursive: true });
  const design = "# 简易设计\n\n## 1. 背景与目标\n\n第一版设计。\n";
  writeFileSync(path.join(dir, "design-simple.md"), design, "utf8");
  const state = {
    schemaVersion: 1,
    id,
    title: "设计版本",
    description: "设计版本",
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
    stage: "development",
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
        submittedBy: "req-designer-p2",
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
    designConsistencyMode: "enforced",
  };
  return { state, dir, controlDir };
}

function makeEv(overrides = {}) {
  return {
    id: "EV-001",
    kind: "functional",
    command: "test",
    exitCode: 0,
    durationMs: 1,
    at: "2026-01-02T00:00:00.000Z",
    logPath: "",
    logHash: "0",
    fingerprint: "fp",
    baseline: false,
    summary: "",
    ...overrides,
  };
}

test("design revisions are content-hashed, append-only and detect hand edits", () => {
  const { state, dir } = makeState();
  assert.equal(computeDesignHash(state), sha256(stableStringify({
    mode: "simple",
    clarification: null,
    p1: null,
    p2: null,
    simple: sha256("# 简易设计\n\n## 1. 背景与目标\n\n第一版设计。\n"),
  })));
  const rev1 = recordDesignRevision(state, "simple-design", "req-designer-p2");
  assert.equal(rev1.id, "DR-001");
  assert.equal(state.activeDesignRevision, "DR-001");
  assert.equal(currentDesignRevision(state).matches, true);
  const again = recordDesignRevision(state, "simple-design", "req-designer-p2");
  assert.equal(again.id, "DR-001", "same content does not create a new revision");

  writeFileSync(path.join(dir, "design-simple.md"), "# 简易设计\n\n第二版设计（语义变化）。\n", "utf8");
  const drift = currentDesignRevision(state);
  assert.equal(drift.matches, false);
  const rev2 = recordDesignRevision(state, "simple-design", "req-lead");
  assert.equal(rev2.id, "DR-002");
  assert.equal(state.designRevisions.length, 2);
  assert.equal(state.designRevisions[0].supersededBy, "req-lead");
  assert.equal(currentDesignRevision(state).revision.id, "DR-002");
  // non-design artifacts never create revisions
  assert.equal(recordDesignRevision(state, "dev-report", "req-developer"), undefined);
});

test("implementation input freezes design revision/base/branch and closes on new round", () => {
  const { state } = makeState();
  recordDesignRevision(state, "simple-design", "req-designer-p2");
  const ii = recordImplementationInput(state, { baseCommit: "abc", branch: "main", startedBy: "req-developer" });
  assert.equal(ii.id, "II-001");
  assert.equal(ii.designRevision, "DR-001");
  assert.equal(ii.baseCommit, "abc");
  assert.equal(ii.branch, "main");
  assert.equal(state.activeImplementationInput, "II-001");
  assert.ok(designBindingForState(state).designRevision === "DR-001");
  // idempotent within the same open round
  assert.equal(recordImplementationInput(state, { baseCommit: "abc", branch: "main", startedBy: "req-developer" }).id, "II-001");

  closeImplementationInput(state, "change-request", "req-lead", "CR-001");
  assert.equal(state.activeImplementationInput, undefined);
  assert.equal(state.implementationInputs[0].closeReason, "change-request");
  assert.equal(state.implementationInputs[0].crId, "CR-001");
  const ii2 = recordImplementationInput(state, { baseCommit: "abc", branch: "main", startedBy: "req-developer" });
  assert.equal(ii2.id, "II-002");
});

test("evidence must match the current design revision and implementation input unless explicitly reused", () => {
  const { state, controlDir, dir } = makeState();
  recordDesignRevision(state, "simple-design", "req-designer-p2");
  const ii = recordImplementationInput(state, { baseCommit: "abc", branch: "main", startedBy: "req-developer" });
  const fresh = makeEv({ designRevision: "DR-001", designHash: state.designRevisions[0].designHash, implementationInputId: ii.id });
  state.evidence = [fresh];
  assert.deepEqual(evidenceBindingBlockers(state, fresh, { requiredRefs: ["slot:functional"] }), []);

  // old implementation input cannot satisfy the gate
  const oldInput = makeEv({ designRevision: "DR-001", implementationInputId: "II-000" });
  assert.ok(evidenceBindingBlockers(state, oldInput, { requiredRefs: ["slot:functional"] }).some((item) => item.code === "ERR-EVID-052"));

  // design changes → old evidence invalid without an explicit reuse record
  writeFileSync(path.join(dir, "design-simple.md"), "# 简易设计\n\n第二版设计。\n", "utf8");
  recordDesignRevision(state, "simple-design", "req-lead");
  closeImplementationInput(state, "change-request", "req-lead", "CR-001");
  const ii2 = recordImplementationInput(state, { baseCommit: "abc", branch: "main", startedBy: "req-developer" });
  const oldEv = makeEv({ id: "EV-001", designRevision: "DR-001", designHash: sha256("old"), implementationInputId: ii.id });
  state.evidence = [oldEv];
  const blocked = evidenceBindingBlockers(state, oldEv, { requiredRefs: ["slot:functional"] });
  assert.ok(blocked.some((item) => item.code === "ERR-EVID-040"));

  // explicit reuse covering the required item passes (basis non-placeholder)
  state.evidenceReuse = [
    {
      id: "REUSE-001",
      evidenceIds: ["EV-001"],
      fromDesignRevision: "DR-001",
      toDesignRevision: "DR-002",
      covers: [{ kind: "slot", ref: "functional" }],
      basis: "影响分析：仅文档/措辞变化，行为与验收语义未变",
      recordedBy: "req-lead",
      recordedAt: "2026-01-03T00:00:00.000Z",
    },
  ];
  assert.deepEqual(evidenceBindingBlockers(state, oldEv, { requiredRefs: ["slot:functional"] }), []);
  // reuse must cover every required item
  const partial = evidenceBindingBlockers(state, oldEv, { requiredRefs: ["slot:functional", "TC-001"] });
  assert.ok(partial.some((item) => item.code === "ERR-EVID-040"));
  // II mismatch for a fresh record (not reused) still blocks
  const noInput = makeEv({ id: "EV-002", designRevision: "DR-002", designHash: state.designRevisions[1].designHash });
  assert.ok(evidenceBindingBlockers(state, noInput, { requiredRefs: [] }).some((item) => item.code === "ERR-EVID-052"));
  assert.ok(ii2.id !== ii.id);

  // evidence without any design binding on an enforced requirement blocks
  const unbound = makeEv({ id: "EV-003", designRevision: undefined });
  assert.ok(evidenceBindingBlockers(state, unbound, { requiredRefs: [] }).some((item) => item.code === "ERR-EVID-040"));
  assert.ok(controlDir.length > 0);
});

test("evidenceReuse validation rejects missing/baseline/failed/stale entries and placeholder basis", () => {
  const { state } = makeState();
  recordDesignRevision(state, "simple-design", "req-design");
  state.evidence = [
    makeEv({ id: "EV-001", designRevision: "DR-001" }),
    makeEv({ id: "EV-002", baseline: true }),
    makeEv({ id: "EV-003", exitCode: 1 }),
    makeEv({ id: "EV-004", fingerprint: "old" }),
  ];
  const covers = [{ kind: "slot", ref: "functional" }];
  const run = (entries) =>
    buildEvidenceReuseRecords(state, entries, "req-lead", { currentFingerprint: "fp", crId: "CR-001" });

  assert.ok(run([{ evidenceIds: ["EV-999"], covers, basis: "影响分析：行为未变" }]).errors.some((e) => e.code === "ERR-EVID-041"));
  assert.ok(run([{ evidenceIds: ["EV-002"], covers, basis: "影响分析：行为未变" }]).errors.some((e) => e.code === "ERR-EVID-041"));
  assert.ok(run([{ evidenceIds: ["EV-003"], covers, basis: "影响分析：行为未变" }]).errors.some((e) => e.code === "ERR-EVID-041"));
  assert.ok(run([{ evidenceIds: ["EV-004"], covers, basis: "影响分析：行为未变" }]).errors.some((e) => e.code === "ERR-EVID-041"));
  assert.ok(run([{ evidenceIds: ["EV-001"], covers: [], basis: "影响分析：行为未变" }]).errors.some((e) => e.code === "ERR-EVID-041"));
  assert.ok(run([{ evidenceIds: ["EV-001"], covers, basis: "无" }]).errors.some((e) => e.code === "ERR-EVID-041"));
  const ok = run([{ evidenceIds: ["EV-001"], covers, basis: "影响分析：仅文档变化，行为未变" }]);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.records[0].id, "REUSE-001");
  assert.equal(ok.records[0].toDesignRevision, "DR-001");
  assert.equal(ok.records[0].fromDesignRevision, "DR-001");
});

test("implementationInputBlockers reports closed input / stale design / missing input for enforced states", () => {
  const { state, dir } = makeState();
  // no II yet on enforced state with design artifacts → warning (not blocker) until dev_start
  assert.ok(implementationInputBlockers(state, ["development"]).warnings.length > 0);

  recordDesignRevision(state, "simple-design", "req-designer-p2");
  recordImplementationInput(state, { baseCommit: "abc", branch: "main", startedBy: "req-developer" });
  assert.deepEqual(implementationInputBlockers(state, ["development"]).blockers, []);

  closeImplementationInput(state, "change-request", "req-lead", "CR-001");
  assert.ok(implementationInputBlockers(state, ["testing"]).blockers.some((item) => item.includes("ERR-EVID-052")));

  // stale on-disk design (hand edit) → ERR-DES-052
  recordImplementationInput(state, { baseCommit: "abc", branch: "main", startedBy: "req-developer" });
  writeFileSync(path.join(dir, "design-simple.md"), "# 简易设计\n\n手改内容。\n", "utf8");
  assert.ok(implementationInputBlockers(state, ["testing"]).blockers.some((item) => item.includes("ERR-DES-052")));
});

test("legacy states keep fingerprint-only evidence rules (no design binding required)", () => {
  const { state } = makeState();
  state.designConsistencyMode = "legacy";
  assert.deepEqual(evidenceBindingBlockers(state, makeEv({ designRevision: undefined }), { requiredRefs: ["slot:functional"] }), []);
});

test("change request open closes the active implementation input and keeps evidence as audit history", async () => {
  const { state, controlDir, dir } = makeState();
  recordDesignRevision(state, "simple-design", "req-designer-p2");
  const ii = recordImplementationInput(state, { baseCommit: "abc", branch: "main", startedBy: "req-developer" });
  state.developmentStartedAt = "2026-01-02T00:00:00.000Z";
  state.evidence = [
    makeEv({
      designRevision: "DR-001",
      designHash: state.designRevisions[0].designHash,
      implementationInputId: ii.id,
      fingerprint: "fp",
    }),
  ];
  saveState(state);
  const result = await service.changeAction(controlDir, { agent: "req-lead", sessionID: "ses_change_lead" }, {
    requirementId: state.id,
    action: "open",
    description: "验收口径变化（只改设计不改代码）",
    impact: "scope",
  });
  assert.match(result, /已开启变更请求/);
  const current = loadState(controlDir, state.id);
  assert.equal(current.activeImplementationInput, undefined);
  assert.ok(current.implementationInputs[0].closedAt);
  assert.equal(current.implementationInputs[0].closeReason, "change-request");
  assert.equal(current.developmentStartedAt, undefined);
  assert.equal(current.evidence.length, 1, "old evidence is never physically deleted");
  assert.equal(current.evidence[0].designRevision, "DR-001");
  assert.equal(current.stage, "simple_design");
  assert.ok(dir.length > 0);
});
