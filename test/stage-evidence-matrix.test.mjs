// TODO 59 (I3): unified stage evidence matrix -- testing/GA require current build/unit/functional,
// explicit aggregate proof, smoke/nfr/defect evidence, and share one plan.
import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";

import { developmentState } from "./gate-fixtures.mjs";
import {
  stageEvidenceBlockers,
  stageEvidencePlan,
  STAGE_EVIDENCE_MATRIX,
} from "../lib/evidence-gates.js";

function testingFixture() {
  const fixture = developmentState();
  const state = fixture.state;
  state.stage = "testing";
  return { ...fixture, state };
}

function codes(blockers) {
  return blockers.map((item) => item.code);
}

test("testing requires current build/unit/functional evidence from the shared matrix", () => {
  const { state, fingerprint } = testingFixture();
  const clean = stageEvidenceBlockers(state, "testing", { currentFingerprint: fingerprint, includeSmoke: false });
  assert.deepEqual(codes(clean), [], `expected clean stage evidence, got ${JSON.stringify(clean)}`);

  const noBuild = { ...state, evidence: state.evidence.filter((ev) => ev.kind !== "build") };
  const missing = stageEvidenceBlockers(noBuild, "testing", { currentFingerprint: fingerprint, includeSmoke: false });
  assert.ok(missing.some((item) => item.code === "ERR-EVID-034" && item.message.includes("build")));

  const staleUnit = {
    ...state,
    evidence: state.evidence.map((ev) => (ev.kind === "unit" ? { ...ev, fingerprint: "old-fp" } : ev)),
  };
  const stale = stageEvidenceBlockers(staleUnit, "testing", { currentFingerprint: fingerprint, includeSmoke: false });
  assert.ok(stale.some((item) => item.message.includes("unit")));

  const failed = {
    ...state,
    evidence: state.evidence.map((ev) => (ev.kind === "functional" ? { ...ev, exitCode: 1 } : ev)),
  };
  assert.ok(stageEvidenceBlockers(failed, "testing", { currentFingerprint: fingerprint, includeSmoke: false }).length > 0);

  // ga_analysis uses the same requirements
  const gaPlan = stageEvidencePlan(state, "ga_analysis");
  const testPlan = stageEvidencePlan(state, "testing");
  assert.deepEqual(gaPlan.map((item) => item.id), testPlan.map((item) => item.id));
  const gaMissing = stageEvidenceBlockers(noBuild, "ga_analysis", { currentFingerprint: fingerprint, includeSmoke: false });
  assert.ok(gaMissing.some((item) => item.message.includes("build")));
});

test("functional aggregate build/unit requires explicit config + structured phases proof", () => {
  const { state, fingerprint } = testingFixture();
  const base = { ...state, evidence: state.evidence.filter((ev) => ev.kind === "functional") };
  // not declared: build/unit still required
  assert.ok(
    stageEvidenceBlockers(base, "testing", { currentFingerprint: fingerprint, includeSmoke: false }).some(
      (item) => item.message.includes("build") || item.message.includes("unit"),
    ),
  );
  // declared but no structured phases → ERR-EVID-033
  const declared = {
    ...base,
    config: { ...base.config, aggregates: { functional: { includes: ["build", "unit"], proof: "structured" } } },
  };
  const noProof = stageEvidenceBlockers(declared, "testing", { currentFingerprint: fingerprint, includeSmoke: false });
  assert.ok(noProof.some((item) => item.code === "ERR-EVID-033"));
  assert.ok(noProof.some((item) => item.message.includes("build") || item.message.includes("unit")));

  // declared + reliable structured phases with both slots passed → aggregate satisfies build/unit
  const proven = {
    ...declared,
    evidence: declared.evidence.map((ev) =>
      ev.kind === "functional"
        ? {
            ...ev,
            parsedSummary: {
              format: "json",
              total: 2,
              passed: 2,
              failed: 0,
              skipped: 0,
              cases: [],
              reliable: true,
              parseIssues: [],
              parsedAt: "2026-01-01T00:00:00.000Z",
              phases: [
                { slot: "build", status: "passed" },
                { slot: "unit", status: "passed" },
              ],
            },
          }
        : ev,
    ),
  };
  assert.deepEqual(
    codes(stageEvidenceBlockers(proven, "testing", { currentFingerprint: fingerprint, includeSmoke: false })),
    [],
  );

  // unreliable structured result cannot prove the aggregate
  const unreliable = {
    ...proven,
    evidence: proven.evidence.map((ev) =>
      ev.kind === "functional" ? { ...ev, parsedSummary: { ...ev.parsedSummary, reliable: false } } : ev,
    ),
  };
  assert.ok(
    stageEvidenceBlockers(unreliable, "testing", { currentFingerprint: fingerprint, includeSmoke: false }).some(
      (item) => item.code === "ERR-EVID-033",
    ),
  );

  // unsupported aggregate declaration → ERR-CFG-030
  const invalid = {
    ...base,
    config: { ...base.config, aggregates: { lint: { includes: ["build"], proof: "structured" } } },
  };
  assert.ok(
    stageEvidenceBlockers(invalid, "testing", { currentFingerprint: fingerprint, includeSmoke: false }).some(
      (item) => item.code === "ERR-CFG-030",
    ),
  );
});

test("smoke requirement and defect regression evidence are part of the testing matrix", () => {
  const { state, fingerprint } = testingFixture();
  const reqDir = path.join(state.controlDir, ".requirements", state.id);
  writeFileSync(path.join(reqDir, "design-simple.md"), "# 简易设计\n\n界面类需求：是。\n", "utf8");
  const noSmoke = stageEvidenceBlockers(state, "testing", { currentFingerprint: fingerprint });
  assert.ok(noSmoke.some((item) => item.code === "ERR-SMOKE-001"));
  const withSmoke = {
    ...state,
    evidence: [
      ...state.evidence,
      {
        id: "EV-009",
        kind: "smoke",
        purpose: "smoke",
        command: "smoke",
        exitCode: 0,
        durationMs: 1,
        at: "2026-01-01T00:00:00.000Z",
        logPath: "",
        logHash: "0",
        fingerprint,
        baseline: false,
        summary: "",
      },
    ],
  };
  assert.ok(!codes(stageEvidenceBlockers(withSmoke, "testing", { currentFingerprint: fingerprint })).includes("ERR-SMOKE-001"));

  // defect regression: fixed defect needs post-fix current evidence
  const defect = {
    id: "BUG-001",
    title: "bug",
    severity: "major",
    status: "fixed",
    steps: "",
    expected: "",
    actual: "",
    raisedBy: "req-tester",
    raisedAt: "2026-01-01T00:00:00.000Z",
    fixedBy: "req-developer",
    fixedAt: "2026-01-01T00:00:00.000Z",
    impactScope: "global",
  };
  const withDefect = { ...state, defects: [defect] };
  // functional evidence fixture is dated before fixedAt (fixture now vs fixedAt in the future/past? use fixedAt earlier)
  defect.fixedAt = "2020-01-01T00:00:00.000Z";
  const ok = stageEvidenceBlockers(withDefect, "testing", { currentFingerprint: fingerprint, includeSmoke: false });
  assert.ok(!ok.some((item) => item.message.includes("BUG-001")));
  defect.fixedAt = "2999-01-01T00:00:00.000Z";
  const missing = stageEvidenceBlockers(withDefect, "testing", { currentFingerprint: fingerprint, includeSmoke: false });
  assert.ok(missing.some((item) => item.code === "ERR-EVID-030" && item.message.includes("BUG-001")));
});

test("matrix is a single source exported for development/testing/ga", () => {
  assert.ok(STAGE_EVIDENCE_MATRIX.development.some((item) => item.id === "build"));
  assert.ok(STAGE_EVIDENCE_MATRIX.testing.some((item) => item.id === "functional"));
  assert.ok(STAGE_EVIDENCE_MATRIX.ga_analysis.some((item) => item.id === "defect-regression"));
  assert.equal(STAGE_EVIDENCE_MATRIX.ga.length, STAGE_EVIDENCE_MATRIX.testing.length);
});
