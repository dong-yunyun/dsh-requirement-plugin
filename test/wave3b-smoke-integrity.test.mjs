// TODO 85/86/87/40: smoke HTML recompute + UI protocol, before/after fingerprints, contract runtime binding, GA conclusion derivation.
import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

import { TEMPLATES } from "../lib/constants.js";
import {
  analyzeSmokeLog,
  analyzeSmokeLogForDesign,
} from "../lib/smoke.js";
import {
  extractSmokeHtml,
  recomputeHtmlAssets,
  analyzeUiAssertions,
  parseUiAssertionLine,
} from "../lib/smoke-html.js";
import { uiMappingRows } from "../lib/ui-design.js";
import {
  captureRunState,
  buildCommandIntegrity,
  evidenceRunIntegrityBlocker,
} from "../lib/evidence-integrity.js";
import {
  parseContractResults,
  validateContractResult,
} from "../lib/contract-runtime.js";
import { developmentState, makeDir, git as runGit } from "./gate-fixtures.mjs";
import { deriveTestConclusion } from "../lib/service/ga.js";

const HTML = `<!doctype html><html><head><link rel="stylesheet" href="/style.css"></head><body><div id="result"></div><script src="/app.js"></script></body></html>`;

function htmlBlock(html) {
  const sha = createHash("sha256").update(html).digest("hex");
  return `SMOKE_PAGE_HTML_BEGIN sha256=${sha}\n${html}\nSMOKE_PAGE_HTML_END`;
}

const DESIGN_MD = `# 简易设计

界面类需求：是

## 11. 界面元素映射与交付文件清单

| 元素ID | 区域/元素 | DOM选择器/CSS | 文件 | 接口字段/帧字段 | 状态 | 关键操作 | 反例 |
|---|---|---|---|---|---|---|---|
| UI-001 | 主区域/结果区 | #result | src/ui.js | 静态 | 默认/有结果 | click:#result | 反例：不适用：静态展示元素无失败态 |

| 文件路径 | 职责 | 对应元素/区域 |
|---|---|---|
| src/ui.js | 渲染界面并绑定操作 | UI-001 |
`;

test("M4: HTML asset recomputation catches assets the script did not assert (not just self-reported count)", () => {
  const log = [
    "SMOKE_HTTP_OK url=/ status=200 mime=text/html",
    htmlBlock(HTML),
    "SMOKE_ASSET_OK url=/style.css status=200 mime=text/css bytes=20",
    "SMOKE_ASSETS_OK count=1",
    "SMOKE_BROWSER_OK viewport=1280x800 interaction=click 提交",
  ].join("\n");
  const analysis = analyzeSmokeLog(log);
  assert.equal(analysis.ok, false, "missing /app.js must fail even if self-reported count matches");
  assert.ok(analysis.errors.some((error) => error.includes("/app.js")), analysis.errors.join(" | "));
  assert.deepEqual(analysis.assetsRecomputed, ["/app.js", "/style.css"]);

  const full = log.replace(
    "SMOKE_ASSET_OK url=/style.css status=200 mime=text/css bytes=20",
    "SMOKE_ASSET_OK url=/style.css status=200 mime=text/css bytes=20\nSMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=40",
  ).replace("SMOKE_ASSETS_OK count=1", "SMOKE_ASSETS_OK count=2");
  assert.equal(analyzeSmokeLog(full).ok, true, analyzeSmokeLog(full).errors.join(" | "));

  // Hash mismatch in captured HTML.
  const badHash = extractSmokeHtml(htmlBlock(HTML).replace(/sha256=[a-f0-9]+/, "sha256=deadbeef"));
  assert.ok(badHash.errors.some((error) => error.includes("sha256")));
});

test("M4: per-UI-element protocol compares assertions with the design mapping (missing UI / selector / state / action / counterexample)", () => {
  const rows = uiMappingRows(DESIGN_MD);
  const passing = [
    "SMOKE_UI_OK id=UI-001 selector=#result visible=true action=click state=默认 expect=present",
    "SMOKE_UI_OK id=UI-001 selector=#result visible=true action=click state=有结果 expect=present",
  ].join("\n");
  const okAssertions = passing.split("\n").map((line, index) => parseUiAssertionLine(line, index + 1).assertion);
  const okResult = analyzeUiAssertions(okAssertions, rows);
  assert.deepEqual(okResult.errors, [], okResult.errors.join(" | "));

  const missingUi = analyzeUiAssertions([], rows);
  assert.ok(missingUi.errors.some((error) => error.includes("UI-001")));

  const wrongSelector = parseUiAssertionLine(
    "SMOKE_UI_OK id=UI-001 selector=#other visible=true action=click state=默认 expect=present",
    1,
  ).assertion;
  const selectorResult = analyzeUiAssertions([wrongSelector], rows);
  assert.ok(selectorResult.errors.some((error) => error.includes("选择器")));

  const wrongAction = analyzeUiAssertions(
    passing
      .split("\n")
      .map((line, index) => parseUiAssertionLine(line.replace("action=click", "action=hover"), index + 1).assertion),
    rows,
  );
  assert.ok(wrongAction.errors.some((error) => error.includes("关键操作")));

  const missingState = analyzeUiAssertions(
    [parseUiAssertionLine("SMOKE_UI_OK id=UI-001 selector=#result visible=true action=click state=默认 expect=present", 1).assertion],
    rows,
  );
  assert.ok(missingState.errors.some((error) => error.includes("有结果")));

  const badVisible = parseUiAssertionLine(
    "SMOKE_UI_OK id=UI-001 selector=#result visible=false action=click state=默认 expect=present",
    1,
  );
  assert.ok(badVisible.error && badVisible.error.includes("visible"));
});

test("M4: enforced mode requires captured HTML and per-UI assertions; interaction must map to a UI assertion", () => {
  const rows = uiMappingRows(DESIGN_MD);
  const legacy = [
    "SMOKE_HTTP_OK url=/ status=200 mime=text/html",
    "SMOKE_ASSET_OK url=/style.css status=200 mime=text/css bytes=20",
    "SMOKE_ASSETS_OK count=1",
    "SMOKE_BROWSER_OK viewport=1280x800 interaction=click 提交",
  ].join("\n");
  const enforced = analyzeSmokeLogForDesign(legacy, { enforced: true, uiRows: rows });
  assert.equal(enforced.ok, false);
  assert.ok(enforced.errors.some((error) => error.includes("HTML")));
  assert.ok(enforced.errors.some((error) => error.includes("UI-001")));

  // Browser interaction not matching any passing UI assertion fails.
  const unrelated = [
    "SMOKE_HTTP_OK url=/ status=200 mime=text/html",
    htmlBlock(HTML),
    "SMOKE_ASSET_OK url=/style.css status=200 mime=text/css bytes=20",
    "SMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=40",
    "SMOKE_ASSETS_OK count=2",
    "SMOKE_UI_OK id=UI-001 selector=#result visible=true action=click state=默认 expect=present",
    "SMOKE_UI_OK id=UI-001 selector=#result visible=true action=click state=有结果 expect=present",
    "SMOKE_BROWSER_OK viewport=1280x800 interaction=hover:#unrelated",
  ].join("\n");
  const analysis = analyzeSmokeLogForDesign(unrelated, { enforced: true, uiRows: rows });
  assert.equal(analysis.ok, false);
  assert.ok(analysis.errors.some((error) => error.includes("interaction")));

  // Complete page passes.
  const complete = unrelated.replace("interaction=hover:#unrelated", "interaction=click:#result->state:有结果");
  const completeAnalysis = analyzeSmokeLogForDesign(complete, { enforced: true, uiRows: rows });
  assert.equal(completeAnalysis.ok, true, completeAnalysis.errors.join(" | "));
});

test("M5: source changes during a command make the evidence unstable; generated output changes are harmless", () => {
  const dir = makeDir("dsh-req-integrity-");
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "x" }), "utf8");
  writeFileSync(path.join(dir, "readme.txt"), "v1\n", "utf8");
  runGit(dir, "init", "-q");
  runGit(dir, "config", "user.email", "t@example.com");
  runGit(dir, "config", "user.name", "t");
  runGit(dir, "add", "-A");
  runGit(dir, "commit", "-q", "-m", "base");
  const baseCommit = runGit(dir, "rev-parse", "HEAD").trim();
  const state = { codeDir: dir, baseCommit };
  const before = captureRunState(state);
  writeFileSync(path.join(dir, "src-file.js"), "export const x = 1;\n", "utf8");
  const after = captureRunState(state);
  const integrity = buildCommandIntegrity({ ...state, changeFingerprintMode: "legacy" }, before, after);
  assert.equal(integrity.stable, false);
  assert.equal(integrity.mutation.sourceChanged, true);
  const blocker = evidenceRunIntegrityBlocker({
    id: "EV-001",
    kind: "functional",
    command: "x",
    exitCode: 0,
    durationMs: 1,
    at: new Date().toISOString(),
    logPath: "x",
    logHash: "x",
    fingerprint: after.fingerprint,
    baseline: false,
    summary: "",
    stable: false,
    beforeFingerprint: before.fingerprint,
    afterFingerprint: after.fingerprint,
    workspaceMutation: integrity.mutation,
  });
  assert.ok(blocker && blocker.code === "ERR-EVID-050", JSON.stringify(blocker));

  // Generated output under an artifact path (evidence dir) does not destabilize evidence.
  const dir2 = makeDir("dsh-req-integrity2-");
  writeFileSync(path.join(dir2, "package.json"), JSON.stringify({ name: "x" }), "utf8");
  runGit(dir2, "init", "-q");
  runGit(dir2, "config", "user.email", "t@example.com");
  runGit(dir2, "config", "user.name", "t");
  runGit(dir2, "add", "-A");
  runGit(dir2, "commit", "-q", "-m", "base");
  const base2 = runGit(dir2, "rev-parse", "HEAD").trim();
  const state2 = { codeDir: dir2, baseCommit: base2 };
  const before2 = captureRunState(state2);
  mkdirSync(path.join(dir2, "tests", "evidence"), { recursive: true });
  writeFileSync(path.join(dir2, "tests", "evidence", "run.log"), "log\n", "utf8");
  const after2 = captureRunState(state2);
  const integ2 = buildCommandIntegrity({ ...state2, changeFingerprintMode: "legacy" }, before2, after2);
  assert.equal(integ2.mutation.sourceChanged, false);
  assert.equal(integ2.mutation.generatedChanged, true);
  assert.equal(integ2.stable, true);

  // Legacy evidence without before/after fields is accepted.
  assert.equal(
    evidenceRunIntegrityBlocker({ id: "EV-OLD", kind: "functional", command: "x", exitCode: 0, durationMs: 0, at: "", logPath: "", logHash: "", fingerprint: "f", baseline: false, summary: "" }),
    undefined,
  );
});

test("M6: contract runtime results parsed and validated (three endpoints + negatives + TC mapping)", () => {
  const design = `# 简易设计

界面类需求：否

## 2. 设计要点

### FP→TP 简明表

| ID | 名称 | 对应REQ | 测试点 |
|---|---|---|---|
| FP-001 | 核心 | REQ-001 | TP-001 |

### 模块/文件表

| 模块ID | 文件/路径 | 职责 | 接口/入口 |
|---|---|---|---|
| MOD-001 | src/core.js | 核心 | createOrder |

### 接口设计

| ID | 模块 | 签名 | 入参 | 出参 | 错误码 | 错误模型 |
|---|---|---|---|---|---|---|
| IF-001 | MOD-001 | createOrder(input) | input | order | — | 无错误分支：纯函数不抛错 |

## 11. 界面元素映射与交付文件清单

不适用：非界面类需求。
`;
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: design,
    featureFiles: { "src/core.js": "export function createOrder(input) { return {}; }\n" },
  });
  const parsed = parseContractResults('REQ_CONTRACT_RESULT {"schemaVersion":1,"contractId":"IF-001","tcIds":["TC-001"],"result":"pass","producer":{"verified":true},"carrier":{"verified":true},"consumer":{"verified":true}}');
  assert.equal(parsed.results.length, 1);
  assert.equal(parseContractResults("REQ_CONTRACT_RESULT {bad json").errors.length, 1);
  const graph = {
    nodes: [
      { id: "IF-001", kind: "IF", attrs: { refs: "MOD-001" } },
      { id: "FIELD-001", kind: "FIELD", attrs: { refs: "IF-001" } },
    ],
    edges: [],
    registry: { entries: [] },
  };
  // Missing carrier/consumer or tc mapping fails.
  const missingEndpoint = validateContractResult(
    state,
    {
      schemaVersion: 1,
      contractId: "FIELD-001",
      tcIds: ["TC-001"],
      result: "pass",
      producer: { verified: true },
      carrier: { verified: false },
      consumer: { verified: true },
    },
    graph,
    new Set(["TC-001"]),
  );
  assert.ok(missingEndpoint.some((item) => item.includes("carrier")));
  assert.ok(missingEndpoint.some((item) => item.includes("carrier-missing")));

  const unknownContract = validateContractResult(
    state,
    { schemaVersion: 1, contractId: "IF-999", tcIds: ["TC-001"], result: "pass", producer: { verified: true }, carrier: { verified: true }, consumer: { verified: true } },
    graph,
    new Set(["TC-001"]),
  );
  assert.ok(unknownContract.some((item) => item.includes("不是当前设计图中")));

  const goodIf = validateContractResult(
    state,
    {
      schemaVersion: 1,
      contractId: "IF-001",
      tcIds: ["TC-001"],
      result: "pass",
      producer: { verified: true },
      carrier: { verified: true },
      consumer: { verified: true },
      carrierKind: "function-call",
    },
    graph,
    new Set(["TC-001"]),
  );
  assert.deepEqual(goodIf, []);
});

test("40/A4: GA test conclusion is derived structurally (negated text and failed reports are never '通过')", () => {
  const { state } = developmentState({ mode: "simple" });
  const report = "# 测试报告\n\n## 最终结论\n\n未通过\n\n## 其他\n\n报告写有「通过」字样但不是结论。\n";
  state.artifacts["test-report"] = {
    kind: "test-report",
    path: "test-report.md",
    sha256: "x",
    submittedAt: new Date().toISOString(),
    submittedBy: "fixture",
    version: 1,
  };
  const conclusion = deriveTestConclusion(state, report);
  assert.notEqual(conclusion, "通过");
  assert.ok(conclusion === "未通过（见测试报告）" || conclusion === "见测试报告");
  // Empty report yields the fallback.
  assert.equal(deriveTestConclusion(state, ""), "见测试报告");
  // With an open defect the conclusion can never be "通过".
  state.defects = [{ id: "DEF-001", title: "x", steps: "s", expected: "e", actual: "a", severity: "major", status: "open", openedBy: "req-tester", openedAt: new Date().toISOString() }];
  assert.notEqual(deriveTestConclusion(state, report), "通过");
});
