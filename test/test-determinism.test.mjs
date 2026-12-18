// TODO 25/64 (I9/OPT-07): deterministic execution plan, failure attribution, flaky audit and the
// reusable smoke scaffold.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  parseDeterminismSection,
  failureSignature,
  baselineCasesFromParsed,
  classifyFailure,
  rerunAuditBlockers,
  quarantineBlockers,
  parseReportFailureClasses,
  DETERMINISM_FIELDS,
} from "../lib/test-determinism.js";
import { writeSmokeScaffold, smokeScaffoldContent } from "../lib/smoke-scaffold.js";
import { analyzeSmokeLog } from "../lib/smoke.js";

const DET = `# 测试计划

## 15. 执行环境与确定性

| 项 | 值/要求 |
|---|---|
| 环境 | Node 22 本地执行 |
| 依赖与版本 | package-lock.json 固定 |
| 数据快照 | 测试内临时数据，每个用例独立生成 |
| 随机种子 | 固定 seed=42 |
| 时间/时区/时钟 | 注入固定 UTC 时钟 |
| 并发/隔离 | 串行，独立临时目录，无共享端口 |
| 独立重跑 | 每条 TC 可按单文件 node --test 单独运行 |
| 清理 | 用例结束删除临时目录并断言无残留 |
`;

function runNode(script) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

function makeState(overrides = {}) {
  return {
    schemaVersion: 1,
    id: "REQ-20260101-001",
    title: "确定性",
    description: "确定性",
    type: "normal",
    mode: "simple",
    workflowVersion: 2,
    proposer: "tester",
    controlDir: mkdtempSync(path.join(os.tmpdir(), "dsh-det-ctl-")),
    codeDir: mkdtempSync(path.join(os.tmpdir(), "dsh-det-code-")),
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
    artifacts: {},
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
    baselineTriage: { completed: true, configOk: true, failures: [] },
    ...overrides,
  };
}

test("determinism section: 8 items required for v2, placeholders block, legacy only warns", () => {
  assert.equal(DETERMINISM_FIELDS.length, 8);
  const ok = parseDeterminismSection(DET, { enforced: true });
  assert.deepEqual(ok.blockers, []);
  assert.deepEqual(ok.missing, []);
  const missing = parseDeterminismSection(DET.replace("| 随机种子 | 固定 seed=42 |\n", ""), { enforced: true });
  assert.ok(missing.blockers.some((item) => item.code === "ERR-TEST-040" && item.message.includes("随机种子")));
  const placeholder = parseDeterminismSection(DET.replace("固定 seed=42", "待定"), { enforced: true });
  assert.ok(placeholder.blockers.some((item) => item.code === "ERR-TEST-040"));
  const noSection = parseDeterminismSection("# 测试计划\n", { enforced: true });
  assert.ok(noSection.blockers.some((item) => item.code === "ERR-TEST-040"));
  const legacy = parseDeterminismSection("# 测试计划\n", { enforced: false });
  assert.deepEqual(legacy.blockers, []);
  assert.ok(legacy.warnings.some((item) => item.code === "ERR-TEST-040"));
});

test("failure signatures are stable and classify existing/new/fixed failures", () => {
  const sig = failureSignature({ name: "TC-003 fails", failureMessage: "AssertionError: expected 2\n  at x" });
  assert.equal(sig.length, 16);
  assert.equal(sig, failureSignature({ name: "TC-003 fails", failureMessage: "AssertionError: expected 2" }));
  assert.notEqual(sig, failureSignature({ name: "TC-004 fails", failureMessage: "AssertionError: expected 2" }));

  const parsed = {
    format: "json",
    total: 3,
    passed: 1,
    failed: 1,
    skipped: 1,
    reliable: true,
    parseIssues: [],
    parsedAt: "2026-01-01T00:00:00.000Z",
    cases: [
      { id: "TC-001 ok", name: "ok", status: "passed" },
      { id: "TC-003 fails", name: "fails", status: "failed", failureMessage: "AssertionError: expected 2" },
      { id: "TC-009 skipped", name: "skipped", status: "skipped" },
    ],
  };
  const baselineCases = baselineCasesFromParsed(parsed);
  assert.equal(baselineCases.length, 2);
  assert.equal(baselineCases[0].tcId, "TC-003");
  assert.equal(baselineCases[0].status, "failed");

  const currentCases = [
    { name: "TC-003 fails", status: "failed", failureMessage: "AssertionError: expected 2" },
    { name: "TC-004 new failure", status: "failed", failureMessage: "TypeError: boom" },
  ];
  assert.equal(classifyFailure({ tcId: "TC-001", result: "pass", baselineCases, currentCases }), "—");
  assert.equal(classifyFailure({ tcId: "TC-003", result: "pass", baselineCases, currentCases }), "已修复失败");
  assert.equal(classifyFailure({ tcId: "TC-003", result: "fail", baselineCases, currentCases }), "既有失败");
  assert.equal(classifyFailure({ tcId: "TC-004", result: "fail", baselineCases, currentCases }), "新增失败");
  assert.equal(classifyFailure({ tcId: "TC-005", result: "not-run", baselineCases, currentCases }), "未执行");

  const report = `## 7. 计划 vs 实际执行\n\n| TC | 计划 | 实际结果 | 证据ID | 失败分类 |\n|---|---|---|---|---|\n| TC-003 | 通过 | 通过 | EV-001 | 已修复失败 |\n`;
  assert.equal(parseReportFailureClasses(report)["TC-003"], "已修复失败");
});

test("rerun/flaky audit keeps all attempts, requires classification and report listing", () => {
  const ev = (overrides) => ({
    id: "EV-001",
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
  });
  const state = makeState({
    evidence: [
      ev({ id: "EV-001", exitCode: 1, attempt: 1, at: "2026-01-01T00:00:00.000Z" }),
      ev({ id: "EV-002", attempt: 2, rerunReason: "first run was flaky", rerunCategory: "test-instability", flaky: true, flakyCause: "test-script", at: "2026-01-01T00:00:10.000Z" }),
    ],
  });
  // missing 重跑记录 section → ERR-TEST-042
  const missing = rerunAuditBlockers(state, "# 测试报告\n");
  assert.ok(missing.blockers.some((item) => item.code === "ERR-TEST-042"));
  const report = `## 14. 重跑记录\n\n| 证据ID | 槽位/目标 | 尝试 | 重跑类别 | 原因 | 前次失败证据 | 归因/失败签名 |\n|---|---|---|---|---|---|---|\n| EV-002 | functional | 2 | test-instability | first run was flaky | EV-001 | 测试脚本 |\n`;
  assert.deepEqual(rerunAuditBlockers(state, report).blockers, []);
  // test-instability without attribution → ERR-TEST-042
  const noCause = makeState({
    evidence: [
      ev({ id: "EV-001", exitCode: 1, attempt: 1 }),
      ev({ id: "EV-002", attempt: 2, rerunReason: "flaky again", rerunCategory: "test-instability", flaky: true }),
    ],
  });
  const reportNoAttribution = `## 14. 重跑记录\n\n| 证据ID | 类别 | 原因 |\n|---|---|---|\n| EV-002 | test-instability | flaky again |\n`;
  assert.ok(rerunAuditBlockers(noCause, reportNoAttribution).blockers.some((item) => item.code === "ERR-TEST-042"));
  // dropped attempt (1 then 3) → ERR-EVID-037
  const gap = makeState({
    evidence: [
      ev({ id: "EV-001", exitCode: 1, attempt: 1 }),
      ev({ id: "EV-002", attempt: 3, rerunReason: "retry", rerunCategory: "environment" }),
    ],
  });
  assert.ok(rerunAuditBlockers(gap, report).blockers.some((item) => item.code === "ERR-EVID-037"));
  // attempt >3 needs an explicit human acceptance
  const tooMany = makeState({
    evidence: [
      ev({ id: "EV-001", exitCode: 1, attempt: 4, rerunReason: "retry", rerunCategory: "environment" }),
    ],
  });
  const reportMany = `## 14. 重跑记录\n\n| 证据ID | 类别 | 原因 |\n|---|---|---|\n| EV-001 | environment | retry |\n`;
  assert.ok(rerunAuditBlockers(tooMany, reportMany).blockers.some((item) => item.code === "ERR-TEST-042"));
  const accepted = makeState({
    evidence: [
      ev({ id: "EV-001", exitCode: 1, attempt: 1 }),
      ev({ id: "EV-002", exitCode: 1, attempt: 2, rerunReason: "retry", rerunCategory: "environment" }),
      ev({ id: "EV-003", exitCode: 1, attempt: 3, rerunReason: "retry", rerunCategory: "environment" }),
      ev({ id: "EV-004", attempt: 4, rerunReason: "retry", rerunCategory: "environment" }),
    ],
    escalations: [{ id: "ESC-001", status: "resolved", acceptedItems: ["rerun:functional:fp"], topic: "", context: "", options: [], decision: "接受", openedAt: "2026-01-01T00:00:00.000Z" }],
  });
  const reportAccepted = `## 14. 重跑记录\n\n| 证据ID | 类别 | 原因 |\n|---|---|---|\n| EV-001 | environment | initial failure |\n| EV-002 | environment | retry |\n| EV-003 | environment | retry |\n| EV-004 | environment | retry |\n`;
  assert.deepEqual(rerunAuditBlockers(accepted, reportAccepted).blockers, []);

  // quarantine/skip must be listed in 未覆盖/未自动化条目
  const skippedState = makeState({
    evidence: [
      ev({
        id: "EV-001",
        parsedSummary: {
          format: "json",
          total: 1,
          passed: 0,
          failed: 0,
          skipped: 1,
          reliable: true,
          parseIssues: [],
          parsedAt: "2026-01-01T00:00:00.000Z",
          cases: [{ id: "TC-009 quarantine", name: "TC-009 quarantine", status: "skipped" }],
        },
      }),
    ],
  });
  assert.ok(quarantineBlockers(skippedState, "## 8. 未覆盖/未自动化条目\n\n无。\n").some((item) => item.code === "ERR-TEST-042"));
  assert.deepEqual(quarantineBlockers(skippedState, "## 8. 未覆盖/未自动化条目\n\n| 条目 | 原因 |\n|---|---|\n| TC-009 | quarantine 已接受 |\n"), []);
});

test("smoke scaffold writes build/smoke.mjs without overwriting and speaks the SMOKE_* protocol", async () => {
  const codeDir = mkdtempSync(path.join(os.tmpdir(), "dsh-smoke-"));
  const first = writeSmokeScaffold(codeDir, { url: "http://127.0.0.1:1/" });
  assert.equal(first.written, true);
  assert.ok(existsSync(path.join(codeDir, "build", "smoke.mjs")));
  const second = writeSmokeScaffold(codeDir, { url: "http://127.0.0.1:2/" });
  assert.equal(second.written, false);
  assert.equal(readFileSync(path.join(codeDir, "build", "smoke.mjs"), "utf8").includes("127.0.0.1:1"), true);
  const forced = writeSmokeScaffold(codeDir, { url: "http://127.0.0.1:2/", force: true });
  assert.equal(forced.written, true);

  let page = "";
  const server = createServer((req, res) => {
    if (req.url === "/") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(page);
      return;
    }
    if (req.url === "/app.js") {
      res.writeHead(200, { "content-type": "application/javascript" });
      res.end("console.log('ok');");
      return;
    }
    if (req.url === "/app.css") {
      res.writeHead(200, { "content-type": "text/css" });
      res.end("body{}");
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("missing");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try {
    page = `<!doctype html><html><head><link rel="stylesheet" href="/app.css"></head><body><button>go</button><script src="/app.js"></script></body></html>`;
    const okDir = mkdtempSync(path.join(os.tmpdir(), "dsh-smoke-ok-"));
    writeSmokeScaffold(okDir, { url: `http://127.0.0.1:${port}/` });
    const run = await runNode(path.join(okDir, "build", "smoke.mjs"));
    const out = `${run.stdout}\n${run.stderr}`;
    assert.equal(run.status, 0, out);
    assert.match(out, /SMOKE_HTTP_OK url=/);
    assert.equal((out.match(/SMOKE_ASSET_OK /g) ?? []).length, 2);
    assert.match(out, /SMOKE_ASSETS_OK count=2/);
    const analysis = analyzeSmokeLog(out);
    assert.equal(analysis.ok, true, analysis.errors.join(" | "));

    page = `<!doctype html><html><body><script src="/missing.js"></script></body></html>`;
    const badDir = mkdtempSync(path.join(os.tmpdir(), "dsh-smoke-bad-"));
    writeSmokeScaffold(badDir, { url: `http://127.0.0.1:${port}/` });
    const bad = await runNode(path.join(badDir, "build", "smoke.mjs"));
    const badOut = `${bad.stdout}\n${bad.stderr}`;
    assert.notEqual(bad.status, 0, "a 404 asset must fail the smoke run");
    assert.match(badOut, /SMOKE_ASSET_OK .*status=404/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  assert.match(smokeScaffoldContent({ browser: true }), /SMOKE_BROWSER_OK viewport=1280x800/);
  assert.match(smokeScaffoldContent({ browser: true }), /SMOKE_BROWSER_SKIPPED/);
});
