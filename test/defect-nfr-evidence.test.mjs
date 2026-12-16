// IMP-0038: fixes touching an execution path (or requirements with NFR indicators) require a
// passing post-fix `nfr` evidence before a defect can be verified; test scripts must clean up
// processes/ports/temp files and assert no residue (TS-20).
import test from "node:test";
import assert from "node:assert/strict";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { codeFingerprint } from "../lib/git.js";
import {
  TEMPLATES,
  CHECKLISTS,
  STAGE_BRIEFS,
} from "../lib/constants.js";
import {
  defectNfrEvidenceBlocker,
  defectRequiresNfrEvidence,
} from "../lib/service/dev.js";
import { validateTestPlan, validateTestReport } from "../lib/validation.js";
import { developmentState } from "./gate-fixtures.mjs";
import { simplePlanFor } from "./test-plan-builder.mjs";

const TESTER = { agent: "req-tester", sessionID: "ses_nfr_tester" };
const DEVELOPER = { agent: "req-developer", sessionID: "ses_nfr_dev" };

function pushEvidence(state, entry) {
  const current = loadState(state.controlDir, state.id);
  const id = `EV-${String(current.evidence.length + 1).padStart(3, "0")}`;
  const fingerprint = entry.fingerprint ?? codeFingerprint(current.codeDir, current.baseCommit);
  current.evidence.push({
    id,
    kind: entry.kind,
    command: entry.kind,
    exitCode: entry.exitCode ?? 0,
    durationMs: 1,
    at: entry.at ?? new Date(Date.now() + 60_000).toISOString(),
    logPath: current.controlDir,
    logHash: "0",
    fingerprint,
    baseline: false,
    summary: "fixture",
    ...(entry.scope ? { scope: entry.scope } : {}),
  });
  saveState(current);
  return id;
}

async function addAndFix(state, fixInput = {}) {
  const dir = state.controlDir;
  const id = state.id;
  const added = await service.defectAction(dir, TESTER, {
    requirementId: id,
    action: "add",
    title: "性能敏感路径缺陷",
    severity: "major",
    steps: "执行关键路径",
    expected: "正确且无回归",
    actual: "结果错误",
  });
  const defectId = /BUG-\d{3}/.exec(added)[0];
  await service.defectAction(dir, DEVELOPER, {
    requirementId: id,
    action: "fix",
    defectId,
    note: "修复",
    ...fixInput,
  });
  return defectId;
}

function testingState(options = {}) {
  const fixture = developmentState(options);
  const state = fixture.state;
  state.stage = "testing";
  saveState(state);
  return state;
}

test("requirement NFR indicators require post-fix nfr evidence before defect verification", async () => {
  const state = testingState({ simpleDesign: TEMPLATES["simple-design"] });
  const defectId = await addAndFix(state);
  const current = codeFingerprint(state.codeDir, state.baseCommit);
  pushEvidence(state, { kind: "functional", scope: "global", fingerprint: current });

  await assert.rejects(
    () =>
      service.defectAction(state.controlDir, TESTER, {
        requirementId: state.id,
        action: "verify",
        defectId,
      }),
    /nfr 证据/,
  );

  pushEvidence(state, { kind: "nfr", fingerprint: current });
  const verified = await service.defectAction(state.controlDir, TESTER, {
    requirementId: state.id,
    action: "verify",
    defectId,
  });
  assert.match(verified, /已验证关闭/);
});

test("touchesExecutionPath triggers the nfr evidence requirement even without NFR indicators", async () => {
  const state = testingState();
  assert.equal(defectRequiresNfrEvidence(state, {}), false);
  const defectId = await addAndFix(state, { touchesExecutionPath: true });
  const current = codeFingerprint(state.codeDir, state.baseCommit);
  pushEvidence(state, { kind: "functional", scope: "global", fingerprint: current });
  await assert.rejects(
    () =>
      service.defectAction(state.controlDir, TESTER, {
        requirementId: state.id,
        action: "verify",
        defectId,
      }),
    /nfr 证据/,
  );
  pushEvidence(state, { kind: "nfr", fingerprint: current });
  assert.match(
    await service.defectAction(state.controlDir, TESTER, {
      requirementId: state.id,
      action: "verify",
      defectId,
    }),
    /已验证关闭/,
  );
});

test("a defect that neither touches an execution path nor declares NFR indicators is unaffected", async () => {
  const state = testingState();
  assert.equal(defectRequiresNfrEvidence(state, {}), false);
  const defectId = await addAndFix(state);
  const current = codeFingerprint(state.codeDir, state.baseCommit);
  pushEvidence(state, { kind: "functional", scope: "global", fingerprint: current });
  assert.match(
    await service.defectAction(state.controlDir, TESTER, {
      requirementId: state.id,
      action: "verify",
      defectId,
    }),
    /已验证关闭/,
  );
});

test("defectNfrEvidenceBlocker rejects stale/failed/non-post-fix nfr evidence", () => {
  const defect = { id: "BUG-001", fixedAt: "2026-01-01T00:00:00.000Z" };
  const current = "fp-current";
  const failed = { kind: "nfr", exitCode: 1, fingerprint: current, at: "2026-01-02T00:00:00.000Z" };
  const stale = { kind: "nfr", exitCode: 0, fingerprint: "fp-old", at: "2026-01-02T00:00:00.000Z" };
  const preFix = { kind: "nfr", exitCode: 0, fingerprint: current, at: "2025-12-31T00:00:00.000Z" };
  const good = { kind: "nfr", exitCode: 0, fingerprint: current, at: "2026-01-02T00:00:00.000Z" };
  assert.match(defectNfrEvidenceBlocker(defect, [failed], current, true), /nfr 证据/);
  assert.match(defectNfrEvidenceBlocker(defect, [stale], current, true), /nfr 证据/);
  assert.match(defectNfrEvidenceBlocker(defect, [preFix], current, true), /nfr 证据/);
  assert.equal(defectNfrEvidenceBlocker(defect, [good], current, true), undefined);
  assert.equal(defectNfrEvidenceBlocker(defect, [], current, false), undefined);
});

test("process-cleanup sections, checklist item TS-20 and cleanup validation are wired", () => {
  assert.ok(CHECKLISTS.test.some((item) => item.id === "TS-20"));
  assert.match(STAGE_BRIEFS.test_design, /进程清收与泄漏检查/);
  assert.match(STAGE_BRIEFS.testing, /TS-20/);
  for (const key of ["test-plan", "test-plan-simple"]) {
    assert.match(TEMPLATES[key], /## 12\. 进程清收与泄漏检查/);
  }
  assert.match(TEMPLATES["test-report"], /## 10\. 进程清收与泄漏检查/);

  const design = TEMPLATES["simple-design"];
  const plan = simplePlanFor(design);
  assert.deepEqual(
    validateTestPlan(plan, "", "", "", design, "simple").errors,
    [],
  );
  const withoutCleanup = plan.replace(
    /## 12\. 进程清收与泄漏检查[\s\S]*?(?=## 13\.)/,
    "",
  );
  const missing = validateTestPlan(withoutCleanup, "", "", "", design, "simple");
  assert.ok(missing.errors.some((error) => error.includes("进程清收与泄漏检查")));

  const report = `# 测试报告

## 1. 执行摘要
执行。
## 2. 用例结果
| TC | 结果 | 证据 | 备注 |
|---|---|---|---|
| TC-001 | 通过 | EV-001 | |
## 3. 缺陷
无
## 4. NFR 验证结果
通过
## 5. 最终结论
PASS
## 6. 代码指纹
abc
## 7. 计划 vs 实际执行
| TC | 计划 | 实际结果 | 证据ID | 升级ID |
|---|---|---|---|---|
| TC-001 | 通过 | 通过 | EV-001 | — |
## 8. 未覆盖/未自动化条目
无。
`;
  const state = developmentState({ simpleDesign: design }).state;
  const reportErrors = validateTestReport(report, plan, state).errors;
  assert.ok(reportErrors.some((error) => error.includes("进程清收与泄漏检查")));
});
