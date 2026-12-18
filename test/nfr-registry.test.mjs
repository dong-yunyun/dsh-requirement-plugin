// TODO 52 (H2): NFR-ID registry, stable traceability key and legacy compatibility.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { validateArtifact, validateP1, validateP2, validateTestPlan, validateTestReport } from "../lib/validation.js";
import { buildDesignRegistry } from "../lib/design-registry.js";
import {
  nfrCurrentEntries,
  parseNfrRows,
  syncNfrIdLedger,
} from "../lib/nfr-registry.js";
import { writeArtifact } from "../lib/store.js";
import {
  clarificationPayload,
  designP1Payload,
  designP2Payload,
  nfrRows,
  rendered,
  testPlanPayload,
  v2State,
} from "./structured-fixtures.mjs";
import { stripGeneratedMarkers, stripStructuredBlocks } from "../lib/artifact-parse.js";

const strip = (markdown) => stripGeneratedMarkers(stripStructuredBlocks(markdown));
const legacyState = (overrides = {}) => v2State({ workflowVersion: 1, escalationRefMode: undefined, ...overrides });

function reportPayload() {
  return {
    summary: "执行独立功能用例与 NFR 验证。",
    results: [{ tc: "TC-001", actual: "通过", evidence: "EV-001" }],
    uncovered: [],
    risks: [],
    nfrEvidence: nfrRows.map((row) => ({
      nfrId: row.nfrId,
      indicator: row.indicator,
      result: "通过",
      evidenceId: "EV-001",
    })),
    defects: [],
    cleanup: "已清理子进程、端口与临时文件并断言无残留。",
    planActual: [{ tc: "TC-001", planned: "通过", actual: "通过", evidence: "EV-001" }],
    finalVerdict: "PASS",
  };
}

test("NFR metric rows enter the design registry as NFR-NNN entries with metadata", () => {
  const clarMd = rendered("clarification", clarificationPayload());
  const registry = buildDesignRegistry({ mode: "standard", clarificationMarkdown: strip(clarMd) });
  assert.equal(registry.counts.NFR, 8);
  const entry = registry.entries.find((item) => item.id === "NFR-001");
  assert.equal(entry.kind, "NFR");
  assert.equal(entry.nfr.category, "性能/容量");
  assert.equal(entry.nfr.indicator, "响应时间");
  assert.deepEqual(registry.errors, []);
  const parsed = parseNfrRows(strip(clarMd), "clarification");
  assert.equal(parsed.hasIdColumn, true);
  assert.equal(parsed.rows.length, 8);
});

test("v2 requires the NFR-ID column and valid unique IDs; legacy table stays compatible with warning", () => {
  const payload = clarificationPayload();
  const clarMd = rendered("clarification", payload);
  const noIdMarkdown = strip(clarMd).replace("| NFR-ID | 类别 | 指标 | 目标值 | 测量方法 | 适用性/理由 | 优先级 |\n|---|---|---|---|---|---|---|\n", "| 类别 | 指标 | 目标值 | 测量方法 | 适用性/理由 | 优先级 |\n|---|---|---|---|---|---|\n").replace(/^\| NFR-\d{3} \| /gm, "| ");
  assert.notEqual(noIdMarkdown, strip(clarMd));
  const v2 = v2State({ stage: "clarifying" });
  assert.ok(validateArtifact("clarification", noIdMarkdown, v2).errors.some((item) => item.includes("ERR-NFR-031")));
  const legacy = legacyState({ stage: "clarifying" });
  const legacyResult = validateArtifact("clarification", noIdMarkdown, legacy);
  assert.equal(legacyResult.errors.some((item) => item.includes("ERR-NFR-031")), false);
  assert.ok(legacyResult.warnings.some((item) => item.includes("ERR-NFR-031")));

  const duplicate = strip(clarMd).replace("| NFR-002 |", "| NFR-001 |");
  assert.ok(validateArtifact("clarification", duplicate, v2).errors.some((item) => item.includes("ERR-NFR-030")));
  const malformed = strip(clarMd).replace("| NFR-002 |", "| NF-2 |");
  assert.ok(validateArtifact("clarification", malformed, v2).errors.some((item) => item.includes("ERR-NFR-030")));
  const dupIndicator = strip(clarMd).replace("| NFR-002 | 可用性/可靠性 | 失败恢复 |", "| NFR-002 | 性能/容量 | 响应时间 |");
  assert.ok(validateArtifact("clarification", dupIndicator, v2).errors.some((item) => item.includes("ERR-NFR-032")));
});

test("P1 DFX response is checked by NFR-ID, not keyword or indicator text", () => {
  const state = v2State();
  const clarMd = rendered("clarification", clarificationPayload());
  const p1Md = rendered("design-p1", designP1Payload());
  assert.deepEqual(validateP1(strip(p1Md), strip(clarMd), state).errors, []);

  // Keyword stuffing with indicator names but no NFR-ID responses.
  const dfxStart = p1Md.indexOf("### 7.8 NFR/DFX 设计响应");
  const dfxEnd = p1Md.indexOf("## 8. 功能测试点");
  const keywordOnly =
    p1Md.slice(0, dfxStart) +
    "### 7.8 NFR/DFX 设计响应\n\n| 指标 | 设计措施 | 验证方式 |\n|---|---|---|\n| 响应时间 | 可靠性 性能 安全 可维护性 可测试性 可观测性 兼容性 | 单元测试 |\n\n" +
    p1Md.slice(dfxEnd);
  const errors = validateP1(strip(keywordOnly), strip(clarMd), state).errors;
  assert.ok(errors.some((item) => item.includes("ERR-NFR-034") && item.includes("NFR-001")), errors.join(" | "));

  // Unknown NFR-ID reference.
  const unknown = strip(p1Md).replace("| NFR-001 | 响应时间 |", "| NFR-099 | 响应时间 |");
  assert.ok(
    validateP1(unknown, strip(clarMd), state).errors.some((item) => item.includes("ERR-NFR-035")),
  );
});

test("P2 implementation, test plan and test report are traced by NFR-ID", () => {
  const state = v2State();
  const clarMd = rendered("clarification", clarificationPayload());
  const p1Md = rendered("design-p1", designP1Payload());
  const p2Md = rendered("design-p2", designP2Payload());
  assert.deepEqual(validateP2(strip(p2Md), strip(p1Md), strip(clarMd), state).errors, []);

  const p2Missing = strip(p2Md).replace(/^\| NFR-008 \|.*\n/m, "");
  assert.ok(
    validateP2(p2Missing, strip(p1Md), strip(clarMd), state).errors.some((item) =>
      item.includes("ERR-NFR-034") && item.includes("NFR-008"),
    ),
  );
  const p2NoLocation = strip(p2Md).replace(
    "| NFR-001 | 响应时间 | 常数时间实现 | MOD-001 / src/core.js | subtract 入口 | 抛错不降级 | 单元测试 |",
    "| NFR-001 | 响应时间 | 常数时间实现 | 无位置 | 无 | 无 | 无 |",
  );
  assert.ok(
    validateP2(p2NoLocation, strip(p1Md), strip(clarMd), state).errors.some((item) => item.includes("ERR-NFR-034")),
  );

  const plan = testPlanPayload();
  const planMd = rendered("test-plan", plan);
  assert.deepEqual(validateTestPlan(strip(planMd), strip(clarMd), strip(p1Md), strip(p2Md), undefined, "standard", state).errors, []);
  const planMissing = strip(planMd).replace(/^\| NFR-008 \|.*\n/m, "");
  assert.ok(
    validateTestPlan(planMissing, strip(clarMd), strip(p1Md), strip(p2Md), undefined, "standard", state).errors.some((item) =>
      item.includes("ERR-NFR-034") && item.includes("NFR-008"),
    ),
  );
  const planUnknown = strip(planMd).replace("| NFR-008 | 错误提示 | 测量", "| NFR-099 | 错误提示 | 测量");
  assert.ok(
    validateTestPlan(planUnknown, strip(clarMd), strip(p1Md), strip(p2Md), undefined, "standard", state).errors.some((item) =>
      item.includes("ERR-NFR-035"),
    ),
  );

  // Test report §4 by NFR-ID.
  const controlDir = mkdtempSync(path.join(os.tmpdir(), "dsh-nfr-ctl-"));
  const codeDir = mkdtempSync(path.join(os.tmpdir(), "dsh-nfr-code-"));
  const reportState = v2State({ id: "REQ-20260101-001", controlDir, codeDir, stage: "testing" });
  writeArtifact(controlDir, reportState.id, "clarification", clarMd);
  writeArtifact(controlDir, reportState.id, "design-p1", p1Md);
  writeArtifact(controlDir, reportState.id, "design-p2", p2Md);
  writeArtifact(controlDir, reportState.id, "test-plan", planMd);
  const reportMd = rendered("test-report", reportPayload());
  assert.deepEqual(validateTestReport(strip(reportMd), strip(planMd), reportState).errors, []);
  const reportMissing = strip(reportMd).replace(/^\| NFR-008 \|.*\n/m, "");
  assert.ok(
    validateTestReport(reportMissing, strip(planMd), reportState).errors.some((item) =>
      item.includes("ERR-NFR-034") && item.includes("NFR-008"),
    ),
  );
  const reportUnknown = strip(reportMd).replace("| NFR-008 | 错误提示 |", "| NFR-099 | 错误提示 |");
  assert.ok(
    validateTestReport(reportUnknown, strip(planMd), reportState).errors.some((item) => item.includes("ERR-NFR-035")),
  );
});

test("NFR-ID ledger: indicator rename keeps tracking, deletion needs CR, retired/category changes are rejected", () => {
  const payload = clarificationPayload();
  const state = v2State({ stage: "clarifying" });
  const oldTable = parseNfrRows(strip(rendered("clarification", payload)), "clarification");
  syncNfrIdLedger(state, nfrCurrentEntries(oldTable.rows), { now: "2026-01-01T00:00:00.000Z" });
  assert.equal(state.nfrIdLedger.entries.length, 8);
  assert.equal(state.nfrIdLedger.entries[0].id, "NFR-001");

  // Rename indicator text only: same ID still passes and the alias is kept.
  const renamed = clarificationPayload({
    nfr: nfrRows.map((row) =>
      row.nfrId === "NFR-001" ? { ...row, indicator: "响应耗时" } : row,
    ),
  });
  const renamedState = { ...state, artifacts: {} };
  assert.deepEqual(
    validateArtifact("clarification", rendered("clarification", renamed), { ...renamedState, stage: "clarifying" }).errors,
    [],
  );
  const renamedTable = parseNfrRows(strip(rendered("clarification", renamed)), "clarification");
  syncNfrIdLedger(renamedState, nfrCurrentEntries(renamedTable.rows), { now: "2026-01-02T00:00:00.000Z" });
  assert.ok(renamedState.nfrIdLedger.entries[0].indicatorAliases.includes("响应耗时"));
  assert.ok(renamedState.nfrIdLedger.entries[0].indicatorAliases.includes("响应时间"));

  // Deleting a row without a CR is an error.
  const deleted = clarificationPayload({ nfr: nfrRows.slice(0, 7) });
  const deleteErrors = validateArtifact("clarification", rendered("clarification", deleted), {
    ...state,
    stage: "clarifying",
  }).errors;
  assert.ok(deleteErrors.some((item) => item.includes("ERR-NFR-034") && item.includes("NFR-008")));

  // With an open CR, deletion is allowed and sync retires the ID with the CR id.
  const crState = {
    ...state,
    stage: "clarifying",
    changes: [
      {
        id: "CR-001",
        description: "删除 NFR-008",
        impact: "scope",
        requirementIds: ["REQ-001"],
        status: "open",
        openedAt: "2026-01-03T00:00:00.000Z",
      },
    ],
  };
  const withCrErrors = validateArtifact("clarification", rendered("clarification", deleted), crState).errors;
  assert.equal(withCrErrors.some((item) => item.includes("ERR-NFR-034")), false);
  const deletedTable = parseNfrRows(strip(rendered("clarification", deleted)), "clarification");
  syncNfrIdLedger(crState, nfrCurrentEntries(deletedTable.rows), { now: "2026-01-03T00:00:00.000Z" });
  const retired = crState.nfrIdLedger.entries.find((entry) => entry.id === "NFR-008");
  assert.equal(retired.status, "retired");
  assert.equal(retired.retiredByCr, "CR-001");

  // A retired ID reappearing is rejected; changing a category without CR is rejected.
  const reintroduced = validateArtifact("clarification", rendered("clarification", payload), {
    ...crState,
    changes: [],
  }).errors;
  assert.ok(reintroduced.some((item) => item.includes("ERR-NFR-033") && item.includes("NFR-008")));
  const changedCategory = clarificationPayload({
    nfr: nfrRows.map((row) => (row.nfrId === "NFR-001" ? { ...row, category: "安全" } : row)),
  });
  const catErrors = validateArtifact("clarification", rendered("clarification", changedCategory), {
    ...state,
    stage: "clarifying",
  }).errors;
  assert.ok(catErrors.some((item) => item.includes("ERR-NFR-033") && item.includes("NFR-001")));
});
