// Evidence v2 foundation (TODO 25/51/58/64): model helpers, adapters (fail-closed), selector rules.
import test from "node:test";
import assert from "node:assert/strict";

import {
  parseEvidenceText,
  detectEvidenceFormat,
  mapCasesToTestCases,
} from "../lib/evidence-adapters.js";
import {
  effectivePurpose,
  effectiveScope,
  parseStrictOutcome,
  thresholdSatisfied,
  normalizeUnit,
  computeEnvironmentHash,
  evidenceRunByIsTester,
  evidenceIsFresh,
} from "../lib/evidence-model.js";
import { selectEvidence, checkEvidence } from "../lib/evidence-select.js";

const JUNIT = `<?xml version="1.0"?>
<testsuites tests="2" failures="1" errors="0" skipped="0">
  <testsuite name="suite" tests="2" failures="1" errors="0" skipped="0">
    <testcase classname="math" name="TC-001 adds" time="0.01"/>
    <testcase classname="math" name="TC-002 fails" time="0.02"><failure message="boom">AssertionError: expected 2</failure></testcase>
    <testcase classname="math" name="TC-003 skipped"><skipped/></testcase>
  </testsuite>
</testsuites>`;

test("junit adapter parses cases, status and enforces declared counts (fail-closed)", () => {
  const parsed = parseEvidenceText(JUNIT);
  assert.ok(parsed);
  assert.equal(parsed.format, "junit");
  assert.equal(parsed.total, 3);
  assert.equal(parsed.passed, 1);
  assert.equal(parsed.failed, 1);
  assert.equal(parsed.skipped, 1);
  // declared tests=2 but 3 scanned testcases → unreliable
  assert.equal(parsed.reliable, false);
  assert.ok(parsed.parseIssues.some((issue) => /declared tests/.test(issue)));

  const good = `<?xml version="1.0"?><testsuite name="s" tests="2" failures="1" errors="0" skipped="0"><testcase name="a"/><testcase name="b"><failure>bad</failure></testcase></testsuite>`;
  const ok = parseEvidenceText(good, "junit");
  assert.equal(ok.reliable, true);
  assert.equal(ok.total, 2);
  assert.equal(ok.failed, 1);
  const unclosed = parseEvidenceText(`<testsuite tests="1"><testcase name="a">`, "junit");
  assert.equal(unclosed.reliable, false);
  assert.ok(unclosed.parseIssues.length > 0);
});

test("json (jest/vitest), go-test-json, tap and pytest adapters parse reliably", () => {
  const jest = JSON.stringify({
    numTotalTests: 2,
    numPassedTests: 1,
    numFailedTests: 1,
    testResults: [
      {
        name: "test/a.test.js",
        assertionResults: [
          { fullName: "TC-001 works", title: "works", status: "passed", duration: 5 },
          { fullName: "TC-002 breaks", title: "breaks", status: "failed", failureMessages: ["Error: nope"] },
        ],
      },
    ],
  });
  assert.equal(detectEvidenceFormat(jest), "json");
  const parsedJest = parseEvidenceText(jest);
  assert.equal(parsedJest.reliable, true);
  assert.equal(parsedJest.total, 2);
  assert.equal(parsedJest.failed, 1);
  const badJest = JSON.stringify({
    numTotalTests: 5,
    testResults: [{ name: "a", assertionResults: [{ fullName: "x", status: "passed" }] }],
  });
  assert.equal(parseEvidenceText(badJest, "json").reliable, false);
  assert.equal(parseEvidenceText("{not json", "json").reliable, false);

  const go = [
    JSON.stringify({ Action: "run", Test: "TestTC001", Package: "pkg" }),
    JSON.stringify({ Action: "pass", Test: "TestTC001", Package: "pkg", Elapsed: 0.1 }),
    JSON.stringify({ Action: "fail", Test: "TestTC002", Package: "pkg" }),
    JSON.stringify({ Action: "output", Output: "noise\n" }),
  ].join("\n");
  assert.equal(detectEvidenceFormat(go), "go-test-json");
  const parsedGo = parseEvidenceText(go);
  assert.equal(parsedGo.reliable, true);
  assert.equal(parsedGo.passed, 1);
  assert.equal(parsedGo.failed, 1);

  const tap = ["TAP version 13", "1..2", "ok 1 - TC-001 works", "not ok 2 - TC-002 breaks # TODO", "# SKIP"].join("\n");
  assert.equal(detectEvidenceFormat(tap), "tap");
  const parsedTap = parseEvidenceText(tap);
  assert.equal(parsedTap.reliable, true);
  assert.equal(parsedTap.total, 2);
  assert.equal(parsedTap.passed, 1);
  assert.equal(parsedTap.skipped, 1);
  const badTap = parseEvidenceText("TAP version 13\n1..3\nok 1 - a\n", "tap");
  assert.equal(badTap.reliable, false);

  const pytest = "test_a.py ..F\n1 failed, 2 passed, 1 skipped in 1.2s";
  assert.equal(detectEvidenceFormat(pytest), "pytest");
  const parsedPytest = parseEvidenceText(pytest, "pytest");
  assert.equal(parsedPytest.reliable, true);
  assert.equal(parsedPytest.passed, 2);
  assert.equal(parsedPytest.failed, 1);
  assert.equal(parsedPytest.skipped, 1);

  assert.equal(detectEvidenceFormat("plain log output"), "none");
  assert.equal(parseEvidenceText("plain log output"), undefined);
});

test("adapter truncates >500 cases and maps TC ids exactly (TC-001 never matches TC-0010)", () => {
  const cases = Array.from({ length: 600 }, (_, index) => ({
    fullName: `TC-${String(100 + index).padStart(3, "0")} case`,
    title: `case ${index}`,
    status: "passed",
  }));
  const json = JSON.stringify({ testResults: [{ name: "t.js", assertionResults: cases }] });
  const parsed = parseEvidenceText(json, "json");
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.cases.length, 500);
  assert.equal(parsed.total, 600);

  const parsedMap = {
    format: "json",
    total: 2,
    passed: 2,
    failed: 0,
    skipped: 0,
    reliable: true,
    parseIssues: [],
    parsedAt: new Date().toISOString(),
    cases: [
      { id: "TC-001 alpha", name: "alpha", status: "passed" },
      { id: "TC-0010 beta", name: "beta", status: "passed" },
    ],
  };
  const mapped = mapCasesToTestCases(parsedMap, ["TC-001", "TC-0010"]);
  assert.equal(mapped["TC-001"].length, 1);
  assert.equal(mapped["TC-001"].length, 1);
  assert.equal(mapped["TC-0010"][0].name, "beta");
});

test("evidence-model: purpose/scope, strict outcomes, thresholds, units, environment hash", () => {
  assert.equal(effectivePurpose({ kind: "functional" }), "functional");
  assert.equal(effectivePurpose({ kind: "build", scope: "global" }), "build");
  assert.equal(effectivePurpose({ kind: "weird" }), "unknown");
  assert.equal(effectiveScope({ kind: "functional" }), "global");
  assert.equal(effectiveScope({ kind: "build", scope: "global" }), "global");
  assert.equal(effectiveScope({ kind: "lint", scope: "global" }), "global");
  assert.equal(effectiveScope({ kind: "build" }), "other");

  assert.equal(parseStrictOutcome("通过", "tc-result"), "pass");
  assert.equal(parseStrictOutcome("未通过", "tc-result"), "fail");
  assert.equal(parseStrictOutcome("不通过", "tc-result"), "fail");
  assert.equal(parseStrictOutcome("未达标", "nfr-conclusion"), "fail");
  assert.equal(parseStrictOutcome("未通过", "nfr-conclusion"), "fail");
  assert.equal(parseStrictOutcome("通过（部分）", "final-conclusion"), "invalid");
  assert.equal(parseStrictOutcome("PASS", "final-conclusion"), "pass");
  assert.equal(parseStrictOutcome("未通过", "final-conclusion"), "fail");

  assert.equal(thresholdSatisfied(183, { operator: "<", value: 200, unit: "ms" }), true);
  assert.equal(thresholdSatisfied(250, { operator: "<", value: 200, unit: "ms" }), false);
  assert.equal(thresholdSatisfied(0.183, { operator: "<", value: 200, unit: "ms" }), true);
  assert.equal(thresholdSatisfied(1, { operator: "<", value: 1, unit: "kg" }), undefined);
  assert.equal(normalizeUnit(1, "s", "ms"), 1000);
  assert.equal(normalizeUnit(1, "kg", "ms"), undefined);

  const base = {
    env: { os: "linux", arch: "x64", runtime: "node", runtimeVersion: "v22", loadParams: { concurrency: 1 } },
    planEnvTokens: "Node 22/Linux",
    planLoadTokens: "1k rows",
  };
  const h1 = computeEnvironmentHash(base);
  assert.match(h1, /^sha256:[0-9a-f]{64}$/);
  assert.equal(computeEnvironmentHash(base), h1);
  assert.notEqual(computeEnvironmentHash({ ...base, env: { ...base.env, loadParams: { concurrency: 4 } } }), h1);
  assert.notEqual(computeEnvironmentHash({ ...base, planLoadTokens: "2k rows" }), h1);

  assert.equal(evidenceRunByIsTester({ runBy: { role: "req-tester", source: "tester" } }), true);
  assert.equal(evidenceRunByIsTester({ runBy: { role: "req-developer", source: "developer" } }), false);
  assert.equal(evidenceRunByIsTester({}), false);
  assert.equal(evidenceIsFresh({ fingerprint: "fp", baseline: false, exitCode: 0 }, "fp"), true);
  assert.equal(evidenceIsFresh({ fingerprint: "old", baseline: false, exitCode: 0 }, "fp"), false);
  assert.equal(evidenceIsFresh({ fingerprint: "fp", baseline: true, exitCode: 0 }, "fp"), false);
  assert.equal(evidenceIsFresh({ fingerprint: "fp", baseline: false, exitCode: 0, dirty: true }, "fp"), false);
});

test("selector rejects borrowed/baseline/stale/failed evidence and picks the latest valid one", () => {
  const state = {
    evidence: [
      { id: "EV-001", kind: "build", command: "b", exitCode: 0, durationMs: 1, at: "2026-01-01T00:00:00Z", logPath: "", logHash: "0", fingerprint: "fp", baseline: false, summary: "" },
      { id: "EV-002", kind: "nfr", command: "n", exitCode: 0, durationMs: 1, at: "2026-01-01T00:00:01Z", logPath: "", logHash: "0", fingerprint: "fp-old", baseline: false, summary: "" },
      { id: "EV-003", kind: "nfr", command: "n", exitCode: 1, durationMs: 1, at: "2026-01-01T00:00:02Z", logPath: "", logHash: "0", fingerprint: "fp", baseline: false, summary: "" },
      { id: "EV-004", kind: "nfr", command: "n", exitCode: 0, durationMs: 1, at: "2026-01-01T00:00:03Z", logPath: "", logHash: "0", fingerprint: "fp", baseline: true, summary: "" },
      { id: "EV-005", kind: "nfr", command: "n", exitCode: 0, durationMs: 1, at: "2026-01-01T00:00:04Z", logPath: "", logHash: "0", fingerprint: "fp", baseline: false, summary: "", runBy: { role: "req-tester", source: "tester" } },
    ],
  };
  const borrowed = selectEvidence(state, { purpose: "nfr", fingerprint: "fp", nfrId: "NFR-001" }, { currentFingerprint: "fp" });
  // EV-001 is build (purpose mismatch) and cannot satisfy nfr
  assert.equal(borrowed.selected?.id, "EV-005");
  assert.ok(borrowed.candidates.find((item) => item.evidence.id === "EV-001").reasons.some((r) => r.includes("purpose")));

  const onlyBuild = { evidence: [state.evidence[0]] };
  const rejected = selectEvidence(onlyBuild, { purpose: "nfr", fingerprint: "fp" }, { currentFingerprint: "fp" });
  assert.equal(rejected.selected, undefined);
  assert.equal(rejected.blockers[0].code, "ERR-EVID-031");

  const mustTester = selectEvidence(
    { evidence: [state.evidence[4]] },
    { purpose: "nfr", fingerprint: "fp", mustBeTester: true },
    { currentFingerprint: "fp" },
  );
  assert.equal(mustTester.selected?.id, "EV-005");
  assert.equal(checkEvidence(state.evidence[2], { purpose: "nfr", fingerprint: "fp" }, { currentFingerprint: "fp" }).ok, false);
});
