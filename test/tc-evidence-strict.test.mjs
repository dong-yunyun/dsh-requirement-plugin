// TODO 58 (I1): TC<->EV validity, shared evidence mapping, structured contradictions and strict
// final verdicts.
import test from "node:test";
import assert from "node:assert/strict";

import { testCaseEvidenceBlockers } from "../lib/test-evidence.js";

function makeState(evidence) {
  return {
    schemaVersion: 1,
    id: "REQ-20260101-001",
    title: "TC 证据",
    description: "TC 证据",
    type: "normal",
    mode: "simple",
    proposer: "tester",
    controlDir: "/tmp/x",
    codeDir: "/tmp/x",
    branch: "main",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    revision: 0,
    stage: "testing",
    status: "active",
    blockedOn: null,
    scope: { frozen: true, baselineRequirementIds: ["REQ-001"] },
    feasibility: { conditions: [], confirmedByReviewer: true },
    artifacts: {},
    questions: [],
    reviews: [],
    defects: [],
    evidence,
    changes: [],
    escalations: [],
    config: { commands: {}, autoDetected: false },
    gaAnalysis: { status: "pending", itemIds: [], attempts: 0 },
    autoDrive: { enabled: false, paused: false, continuations: 0, noProgressCount: 0, lastRevision: 0, lastStage: "" },
    history: [],
  };
}

function ev(id, overrides = {}) {
  return {
    id,
    kind: "functional",
    command: "test",
    exitCode: 0,
    durationMs: 1,
    at: "2026-01-01T00:00:00.000Z",
    logPath: "",
    logHash: "0",
    fingerprint: "fp",
    baseline: false,
    summary: "",
    ...overrides,
  };
}

function report(rows, mapping = {}) {
  return `# 测试报告

## 2. 用例结果
| TC | 结果 | 证据 | 备注 |
|---|---|---|---|
${rows.map(([tc, result]) => `| ${tc} | ${result} | EV-X | |`).join("\n")}

## 7. 计划 vs 实际执行
| TC | 计划 | 实际结果 | 证据ID | 证据映射/说明 |
|---|---|---|---|---|
${rows
  .map(
    ([tc, result]) =>
      `| ${tc} | 通过 | ${result} | ${mapping[tc]?.ev ?? "EV-X"} | ${mapping[tc]?.note ?? "tests/a.test.js 的 ${tc} 断言返回 2"} |`,
  )
  .join("\n")}
`;
}

function check(state, reportMd, tcIds, opts = {}) {
  return testCaseEvidenceBlockers({
    state,
    reportMarkdown: reportMd,
    frozenTcIds: tcIds,
    currentFingerprint: "fp",
    enforced: true,
    ...opts,
  });
}

test("TC evidence rejects missing EV ids, EV-999, borrowed build EV, baseline, failed and stale evidence", () => {
  const current = [ev("EV-001", { parsedSummary: parsed([{ id: "TC-001 ok", status: "passed" }]) })];

  const missingEv = check(makeState(current), report([["TC-001", "通过"]], { "TC-001": { ev: "—", note: "断言返回 2" } }), ["TC-001"]);
  assert.ok(missingEv.errors.some((item) => item.includes("ERR-EVID-020")));

  const ev999 = check(makeState(current), report([["TC-001", "通过"]], { "TC-001": { ev: "EV-999" } }), ["TC-001"]);
  assert.ok(ev999.errors.some((item) => item.includes("不存在")));

  const build = check(
    makeState([ev("EV-001", { kind: "build" })]),
    report([["TC-001", "通过"]], { "TC-001": { ev: "EV-001", note: "断言返回 2" } }),
    ["TC-001"],
  );
  assert.ok(build.errors.some((item) => item.includes("build")));
  assert.equal(build.finalVerdict, "fail");

  for (const override of [{ baseline: true }, { exitCode: 1 }, { fingerprint: "old" }]) {
    const result = check(
      makeState([ev("EV-001", override)]),
      report([["TC-001", "通过"]], { "TC-001": { ev: "EV-001", note: "断言返回 2" } }),
      ["TC-001"],
    );
    assert.equal(result.finalVerdict, "fail", JSON.stringify(override));
    assert.ok(result.errors.length > 0);
  }
});

test("shared functional evidence needs a per-TC structured match or meaningful manual mapping", () => {
  const shared = ev("EV-001", {
    parsedSummary: parsed([
      { id: "TC-001 adds", status: "passed" },
      { id: "TC-002 fails", status: "failed" },
    ]),
  });
  // TC-002 structured failed while report claims pass → ERR-EVID-022
  const contradicted = check(
    makeState([shared]),
    report([["TC-001", "通过"], ["TC-002", "通过"]], {
      "TC-001": { ev: "EV-001" },
      "TC-002": { ev: "EV-001" },
    }),
    ["TC-001", "TC-002"],
  );
  assert.ok(contradicted.errors.some((item) => item.includes("ERR-EVID-022")));
  assert.equal(contradicted.finalVerdict, "fail");

  // shared EV with a passing structured case but no mapping for another TC → ERR-EVID-021
  const passOnly = ev("EV-001", { parsedSummary: parsed([{ id: "TC-001 adds", status: "passed" }]) });
  const unmapped = check(
    makeState([passOnly]),
    report([["TC-001", "通过"], ["TC-002", "通过"]], {
      "TC-001": { ev: "EV-001" },
      "TC-002": { ev: "EV-001", note: "见测试" },
    }),
    ["TC-001", "TC-002"],
  );
  assert.ok(unmapped.errors.some((item) => item.includes("ERR-EVID-021")));

  // meaningful manual mapping satisfies TC-002
  const mapped = check(
    makeState([passOnly]),
    report([["TC-001", "通过"], ["TC-002", "通过"]], {
      "TC-001": { ev: "EV-001" },
      "TC-002": { ev: "EV-001", note: "tests/add.test.js 断言 TC-002 返回 2" },
    }),
    ["TC-001", "TC-002"],
  );
  assert.deepEqual(mapped.errors, []);
  assert.equal(mapped.finalVerdict, "pass");
  assert.deepEqual(mapped.verdicts.map((item) => item.tcId), ["TC-001", "TC-002"]);
});

test("strict outcomes: 未通过/不通过 are failures, never treated as pass", () => {
  const state = makeState([ev("EV-001", { parsedSummary: parsed([{ id: "TC-001 ok", status: "passed" }]) })]);
  for (const negative of ["未通过", "不通过", "失败"]) {
    const result = check(
      state,
      report([["TC-001", negative]], { "TC-001": { ev: "EV-001" } }),
      ["TC-001"],
    );
    assert.equal(result.finalVerdict, "fail", negative);
    assert.ok(result.errors.some((item) => item.includes("ERR-EVID-022") || item.includes("ERR-TEST-070")));
  }
  // report "部分通过" is not a strict pass
  const partial = check(state, report([["TC-001", "部分通过"]], { "TC-001": { ev: "EV-001" } }), ["TC-001"]);
  assert.equal(partial.finalVerdict, "fail");
  assert.ok(partial.errors.some((item) => item.includes("ERR-TEST-070")));
});

test("manual/review TCs require an exact human acceptance; failed test cannot be accepted away", () => {
  const state = makeState([ev("EV-001", { parsedSummary: parsed([{ id: "TC-001 ok", status: "passed" }]) })]);
  const manualReport = report([["TC-001", "通过"]], { "TC-001": { ev: "EV-001", note: "人工走查记录 TC-001 通过" } });
  const manualNoAccept = check(state, manualReport, ["TC-001"], { evidenceModes: { "TC-001": "manual" } });
  assert.ok(manualNoAccept.errors.some((item) => item.includes("ERR-EVID-021")));
  // manual TC listed as accepted in the uncovered table passes
  const acceptedState = makeState([]);
  acceptedState.escalations = [
    {
      id: "ESC-001",
      status: "resolved",
      acceptedItems: ["TC-001"],
      acceptedItemKeys: ["TC-001"],
      topic: "",
      context: "",
      options: [],
      decision: "接受",
      openedAt: "2026-01-01T00:00:00.000Z",
    },
  ];
  const notRunReport = `# 测试报告

## 2. 用例结果
| TC | 结果 | 证据 | 备注 |
|---|---|---|---|
| TC-001 | 未执行 | — | 人工走查 |

## 7. 计划 vs 实际执行
| TC | 计划 | 实际结果 | 证据ID | 证据映射/说明 | 升级ID | 接受项键 |
|---|---|---|---|---|---|---|
| TC-001 | 通过 | 未执行 | — | 人工走查 | ESC-001 | TC-001 |

## 8. 未覆盖/未自动化条目
| 条目 | 类别/原因 | 升级ID | 接受项键 | 接受结论 |
|---|---|---|---|---|
| TC-001 | 人工走查 | ESC-001 | TC-001 | 已接受 |
`;
  const ok = check(acceptedState, notRunReport, ["TC-001"], { evidenceModes: { "TC-001": "manual" } });
  // not-run accepted → final pass (no open defects)
  assert.equal(ok.finalVerdict, "pass");
  assert.ok(ok.verdicts[0].final === "not-run-accepted");
  // a failed TC cannot be hidden by an acceptance
  const failed = check(state, report([["TC-001", "失败"]], { "TC-001": { ev: "EV-001" } }), ["TC-001"]);
  assert.ok(failed.errors.some((item) => item.includes("ERR-EVID-022")));
  assert.equal(failed.finalVerdict, "fail");
});

function parsed(cases) {
  const passed = cases.filter((item) => item.status === "passed").length;
  const failed = cases.filter((item) => item.status === "failed").length;
  const skipped = cases.filter((item) => item.status === "skipped").length;
  return {
    format: "json",
    total: cases.length,
    passed,
    failed,
    skipped,
    cases,
    reliable: true,
    parseIssues: [],
    parsedAt: "2026-01-01T00:00:00.000Z",
  };
}
