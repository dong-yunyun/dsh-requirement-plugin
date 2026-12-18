// TODO 47: TC identity through test code + execution evidence; strict final verdict; SUP cases.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  evidenceMapsTc,
  parseReportEvidenceCell,
  strictOutcome,
  testCaseEvidenceBlockers,
  validateSupplementCases,
} from "../lib/test-evidence.js";
import { scanTestTcMapping, tcIdMatches } from "../lib/test-tc-map.js";

function makeRepo() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-tcmap-"));
  mkdirSync(path.join(dir, "tests"), { recursive: true });
  writeFileSync(
    path.join(dir, "tests", "node.test.js"),
    [
      'import test from "node:test";',
      'test("TC-001 returns value", () => {});',
      'it("TC-002 boundary");',
      'test("TC-0010 not exact");',
      "",
    ].join("\n"),
    "utf8",
  );
  writeFileSync(
    path.join(dir, "tests", "test_math.py"),
    'def test_tc_004_math():\n    pass\n\n# TC-006 comment before test\ndef test_comment_map():\n    pass\n',
    "utf8",
  );
  writeFileSync(path.join(dir, "tests", "math_test.go"), 'func TestTC005(t *testing.T) {}\n', "utf8");
  writeFileSync(path.join(dir, "tests", "flow.feature"), "@TC-007\nScenario: flow\n", "utf8");
  return dir;
}

function makeState(overrides = {}) {
  const fp = "fp-current";
  const ev = (id, extra = {}) => ({
    id,
    kind: "functional",
    command: "node --test",
    exitCode: 0,
    durationMs: 10,
    at: "2026-12-18T00:00:00.000Z",
    logPath: "evidence/x.log",
    logHash: "h",
    fingerprint: fp,
    baseline: false,
    summary: "",
    ...extra,
  });
  return {
    codeFingerprint: fp,
    evidence: [ev("EV-001"), ev("EV-002", { kind: "nfr" })],
    defects: [],
    escalations: [],
    ...overrides,
  };
}

test("tcIdMatches is exact token matching (no substring/case-fold of longer ids)", () => {
  assert.equal(tcIdMatches("test TC-001 x", "TC-001"), true);
  assert.equal(tcIdMatches("TC-0010", "TC-001"), false);
  assert.equal(tcIdMatches("XTC-001", "TC-001"), false);
  assert.equal(tcIdMatches("TC-001", "TC-002"), false);
});

test("scanner maps common frameworks, reports missing/orphan/multi-TC, skips non-test dirs", () => {
  const dir = makeRepo();
  mkdirSync(path.join(dir, "node_modules", "x"), { recursive: true });
  writeFileSync(path.join(dir, "node_modules", "x", "a.test.js"), 'test("TC-999 x")', "utf8");
  const result = scanTestTcMapping(dir, ["TC-001", "TC-002", "TC-004", "TC-005", "TC-006", "TC-007"]);
  assert.deepEqual(result.errors, [], result.errors.join(" | "));
  const byId = new Map(result.entries.map((entry) => [entry.tcId, entry]));
  assert.ok(byId.get("TC-001").locations[0].file.includes("node.test.js"));
  assert.ok(byId.get("TC-002").locations.length === 1);
  assert.ok(byId.get("TC-004").locations.some((loc) => loc.entry.includes("test_tc_004_math")));
  assert.ok(byId.get("TC-005").locations.some((loc) => loc.entry.includes("TestTC005")));
  assert.ok(byId.get("TC-007").locations.length === 1);
  assert.ok(!byId.has("TC-999"), "node_modules skipped");

  const missing = scanTestTcMapping(dir, ["TC-001", "TC-003"]);
  assert.ok(missing.errors.some((error) => error.includes("TC-003") && error.includes("ERR-EVID-023")));
  const orphan = scanTestTcMapping(dir, ["TC-001", "TC-002", "TC-004", "TC-005", "TC-006"]);
  assert.ok(orphan.errors.some((error) => error.includes("TC-007") && error.includes("孤儿")));

  // Same test entry mapped to two TCs → error.
  writeFileSync(
    path.join(dir, "tests", "conflict.test.js"),
    'test("TC-008 and TC-009 same entry", () => {});\n',
    "utf8",
  );
  const conflict = scanTestTcMapping(dir, ["TC-008", "TC-009"]);
  assert.ok(conflict.errors.some((error) => error.includes("多个 TC")));
});

test("evidence mapping and report evidence cell parsing", () => {
  const parsed = parseReportEvidenceCell("EV-001；tests/a.test.js 的差值断言");
  assert.deepEqual(parsed.evIds, ["EV-001"]);
  assert.match(parsed.mappingNote, /tests\/a\.test\.js/);
  const ev = makeState().evidence[0];
  assert.equal(evidenceMapsTc(ev, "TC-001"), "unmapped");
  const structured = { ...ev, parsedSummary: { reliable: true, cases: [{ name: "TC-001 returns", status: "passed" }] } };
  assert.equal(evidenceMapsTc(structured, "TC-001"), "structured-pass");
  const failed = { ...ev, parsedSummary: { reliable: true, cases: [{ name: "TC-001", status: "failed" }] } };
  assert.equal(evidenceMapsTc(failed, "TC-001"), "structured-fail");
});

test("strict outcome and final verdict", () => {
  assert.equal(strictOutcome("通过"), "pass");
  assert.equal(strictOutcome("未通过"), "fail");
  assert.equal(strictOutcome("不通过"), "fail");
  assert.equal(strictOutcome("未执行"), "not_run");
  assert.equal(strictOutcome("待定"), "unknown");

  const reportFor = (evId, extra = "") => `# 测试报告

## 2. 用例结果

| TC | 结果 | 证据 | 备注 |
|---|---|---|---|
| TC-001 | 通过 | ${evId} | |

## 7. 计划 vs 实际执行

| TC | 计划 | 实际结果 | 证据ID | 证据映射/说明 | 升级ID | 接受项键 |
|---|---|---|---|---|---|---|
| TC-001 | 通过 | 通过 | ${evId} | tests/node.test.js 的 TC-001 用例断言返回 2 | — | — |

## 8. 未覆盖/未自动化条目

无。
${extra}`;
  const state = makeState();
  const ok = testCaseEvidenceBlockers({
    state,
    reportMarkdown: reportFor("EV-001"),
    frozenTcIds: ["TC-001"],
    currentFingerprint: "fp-current",
    enforced: true,
  });
  assert.equal(ok.finalVerdict, "pass", ok.errors.join(" | "));
  assert.deepEqual(ok.errors, []);

  // Missing mapping note → ERR-EVID-021.
  const noNote = reportFor("EV-001").replace("tests/node.test.js 的 TC-001 用例断言返回 2", "见上");
  const noNoteRes = testCaseEvidenceBlockers({ state, reportMarkdown: noNote, frozenTcIds: ["TC-001"], currentFingerprint: "fp-current", enforced: true });
  assert.ok(noNoteRes.errors.some((e) => e.includes("ERR-EVID-021")), noNoteRes.errors.join(" | "));

  // Baseline / wrong fingerprint / exit 1 / build kind → ERR-EVID-020.
  for (const bad of [
    { baseline: true },
    { fingerprint: "old" },
    { exitCode: 1 },
    { kind: "build" },
  ]) {
    const badState = makeState({ evidence: [{ ...state.evidence[0], ...bad }] });
    const res = testCaseEvidenceBlockers({ state: badState, reportMarkdown: reportFor("EV-001"), frozenTcIds: ["TC-001"], currentFingerprint: "fp-current", enforced: true });
    assert.ok(res.errors.some((e) => e.includes("ERR-EVID-020")), JSON.stringify(bad) + " → " + res.errors.join(" | "));
  }

  // Structured failure contradicting a reported pass → ERR-EVID-022.
  const structuredFail = makeState({
    evidence: [{ ...state.evidence[0], parsedSummary: { reliable: true, cases: [{ name: "TC-001", status: "failed" }] } }],
  });
  const failRes = testCaseEvidenceBlockers({ state: structuredFail, reportMarkdown: reportFor("EV-001"), frozenTcIds: ["TC-001"], currentFingerprint: "fp-current", enforced: true });
  assert.ok(failRes.errors.some((e) => e.includes("ERR-EVID-022")));
  assert.equal(failRes.finalVerdict, "fail");

  // NFR-only TC requires kind=nfr EV.
  const nfrOnly = testCaseEvidenceBlockers({
    state,
    reportMarkdown: reportFor("EV-001"),
    frozenTcIds: ["TC-001"],
    currentFingerprint: "fp-current",
    enforced: true,
    tdpKindsByTc: { "TC-001": ["nfr"] },
  });
  assert.ok(nfrOnly.errors.some((e) => e.includes("kind=\"nfr\"")), nfrOnly.errors.join(" | "));
  const nfrOk = testCaseEvidenceBlockers({
    state,
    reportMarkdown: reportFor("EV-002"),
    frozenTcIds: ["TC-001"],
    currentFingerprint: "fp-current",
    enforced: true,
    tdpKindsByTc: { "TC-001": ["nfr"] },
  });
  assert.equal(nfrOk.finalVerdict, "pass", nfrOk.errors.join(" | "));

  // Not-run without acceptance → error; with resolved escalation accepting TC → not-run-accepted.
  const notRunReport = reportFor("EV-001")
    .replace("| TC-001 | 通过 | EV-001 | |", "| TC-001 | 未执行 | — | |")
    .replace("| TC-001 | 通过 | 通过 | EV-001 |", "| TC-001 | 通过 | 未执行 | EV-001 |");
  const nr = testCaseEvidenceBlockers({ state, reportMarkdown: notRunReport, frozenTcIds: ["TC-001"], currentFingerprint: "fp-current", enforced: true });
  assert.ok(nr.errors.some((e) => e.includes("ERR-TEST-008")), nr.errors.join(" | "));
  const acceptedState = makeState({
    escalations: [
      { id: "ESC-001", status: "resolved", acceptedItems: ["TC-001"], acceptedItemKeys: ["TC-001"] },
    ],
  });
  const acceptedReport = notRunReport.replace("| TC-001 | 通过 | 未执行 | EV-001 | — | — |", "| TC-001 | 通过 | 未执行 | EV-001 | — | ESC-001 | TC-001 |").replace("## 8. 未覆盖/未自动化条目\n\n无。", "## 8. 未覆盖/未自动化条目\n\n| 条目 | 类别/原因 | 升级ID | 接受项键 | 接受结论 |\n|---|---|---|---|---|\n| TC-001 | 未执行 | ESC-001 | TC-001 | 真人接受 |");
  const acc = testCaseEvidenceBlockers({ state: acceptedState, reportMarkdown: acceptedReport, frozenTcIds: ["TC-001"], currentFingerprint: "fp-current", enforced: true });
  assert.equal(acc.verdicts[0].final, "not-run-accepted", acc.errors.join(" | "));
  assert.equal(acc.finalVerdict, "pass", acc.errors.join(" | "));
});

test("SUP append-only cases: valid passes; invalid id/source/TC replacement/bad evidence rejected", () => {
  const state = makeState();
  const report = (rows) => `# 测试报告\n\n## 12. 实现补充用例\n\n| 补充ID | 来源/触发原因 | 补充内容 | 关联设计条目/测试点 | 执行结果 | 证据 |\n|---|---|---|---|---|---|\n${rows}\n`;
  const valid = report("| SUP-001 | 执行中发现边界未覆盖 | 输入 0 与 -0 返回 0 | TDP-003 / REQ-001 | 通过 | EV-001 |");
  assert.deepEqual(validateSupplementCases(valid, state, { enforced: true, currentFingerprint: "fp-current", frozenTcIds: [] }).errors, []);
  const invalidId = report("| BAD-001 | 执行中发现边界未覆盖 | 补充 | TDP-003 | 通过 | EV-001 |");
  assert.ok(validateSupplementCases(invalidId, state, { enforced: true, currentFingerprint: "fp-current", frozenTcIds: [] }).errors.some((e) => e.includes("ERR-TEST-069")));
  const replaceTc = report("| SUP-001 | 执行中发现边界未覆盖 | 补充 | TC-001 | 通过 | EV-001 |");
  assert.ok(validateSupplementCases(replaceTc, state, { enforced: true, currentFingerprint: "fp-current", frozenTcIds: [] }).errors.some((e) => e.includes("ERR-TEST-069")));
  const shortSource = report("| SUP-001 | 无 | 补充 | TDP-003 | 通过 | EV-001 |");
  assert.ok(validateSupplementCases(shortSource, state, { enforced: true, currentFingerprint: "fp-current", frozenTcIds: [] }).errors.some((e) => e.includes("ERR-TEST-069")));
  const badEv = report("| SUP-001 | 执行中发现边界未覆盖 | 补充 | TDP-003 | 通过 | EV-999 |");
  assert.ok(validateSupplementCases(badEv, state, { enforced: true, currentFingerprint: "fp-current", frozenTcIds: [] }).errors.some((e) => e.includes("ERR-TEST-069")));
  const noSup = "# 测试报告\n\n## 12. 实现补充用例\n\n无\n";
  assert.deepEqual(validateSupplementCases(noSup, state, { enforced: true, currentFingerprint: "fp-current", frozenTcIds: [] }).errors, []);
});
