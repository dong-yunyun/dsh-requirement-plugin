// TODO 84 (M2/M3/M8): content-level reconciliation, dev-report auto facts and implementation matrix.
import test from "node:test";
import assert from "node:assert/strict";

import { reconcileDesignContent } from "../lib/implementation-reconcile.js";
import { computeDevFacts, compileDevReport, validateDevReportFacts } from "../lib/dev-facts.js";
import { buildImplementationMatrix, implementationMatrixBlockers } from "../lib/implementation-matrix.js";
import { canAdvance } from "../lib/gates.js";
import { developmentState, writeRepoFile, git as runGit, DEV_REPORT } from "./gate-fixtures.mjs";

test("M2: a declared MOD file without its declared export is missing; with export only unverified", () => {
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
| MOD-001 | src/core.js | 核心逻辑 | createOrder |

## 11. 界面元素映射与交付文件清单

不适用：非界面类需求。
`;
  const missing = developmentState({
    mode: "simple",
    simpleDesign: design,
    featureFiles: { "src/core.js": "export const other = 1;\n" },
  });
  const result = reconcileDesignContent(missing.state);
  const mod = result.items.find((item) => item.entryId === "MOD-001");
  assert.ok(mod, "MOD-001 item must exist");
  assert.equal(mod.status, "missing");
  assert.ok(result.blockers.some((blocker) => blocker.includes("ERR-IMPL-003") && blocker.includes("createOrder")));

  const present = developmentState({
    mode: "simple",
    simpleDesign: design,
    featureFiles: { "src/core.js": "export function createOrder() { return {}; }\n" },
  });
  const ok = reconcileDesignContent(present.state);
  const modOk = ok.items.find((item) => item.entryId === "MOD-001");
  assert.equal(modOk.status, "unverified");
  assert.ok(modOk.reasons.some((reason) => reason.includes("unverified")));
});

test("M2: file existence alone is not complete (unverified) and enforced gate blocks missing/partial", () => {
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
| MOD-001 | src/core.js | 核心逻辑 | createOrder |

## 11. 界面元素映射与交付文件清单

不适用：非界面类需求。
`;
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: design,
    featureFiles: { "src/core.js": "export const nope = 1;\n" },
  });
  state.implementationMatrixMode = "enforced";
  const check = canAdvance(state);
  assert.equal(check.ok, false);
  assert.ok(check.blockers.some((blocker) => blocker.includes("ERR-IMPL-003")));
});

test("M8: matrix rows cover design items with actual/diff/test evidence; pending-runtime blocks testing", () => {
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
| MOD-001 | src/core.js | 核心逻辑 | createOrder |

## 11. 界面元素映射与交付文件清单

不适用：非界面类需求。
`;
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: design,
    featureFiles: { "src/core.js": "export function createOrder() { return {}; }\n" },
  });
  const matrix = buildImplementationMatrix(state);
  const row = matrix.rows.find((item) => item.designItem === "MOD-001");
  assert.ok(row, "matrix row for MOD-001");
  assert.equal(row.status, "pending-runtime");
  assert.ok(row.actual.length > 0);
  assert.ok(matrix.digest.startsWith("sha256:"));
  // development allows pending-runtime (blockers empty for matrix), testing blocks it.
  const devBlockers = implementationMatrixBlockers(state, matrix);
  assert.equal(devBlockers.some((item) => item.includes("pending-runtime")), false);
  state.stage = "testing";
  const testingBlockers = implementationMatrixBlockers(state, matrix);
  assert.ok(testingBlockers.some((item) => item.includes("ERR-IMPL-021") && item.includes("MOD-001")));
});

test("M8: no-code-change requires a reason and must not contradict diff", () => {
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
| MOD-001 | src/core.js | 核心逻辑 | createOrder |

## 11. 界面元素映射与交付文件清单

不适用：非界面类需求。
`;
  const report = `${DEV_REPORT}\n\n## 1.1 设计条目映射\n\n| 设计条目 | 文件/符号 | 处理 | 说明 |\n|---|---|---|---|\n| MOD-001 | src/core.js | 实现 | 核心实现 |\n`;
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: design,
    featureFiles: { "src/core.js": "export function createOrder() { return {}; }\n" },
    devReport: report,
  });
  let matrix = buildImplementationMatrix(state);
  let row = matrix.rows.find((item) => item.designItem === "MOD-001");
  assert.equal(row.status, "pending-runtime");

  // Reuse-existing-implementation: file exists in the baseline and is NOT touched by the diff.
  const nocodeReport = `${DEV_REPORT}\n\n## 1.1 设计条目映射\n\n| 设计条目 | 文件/符号 | 处理 | 说明 |\n|---|---|---|---|\n| MOD-001 | src/core.js | 无代码变更：复用既有实现 | 无需改动 |\n`;
  const fixture = developmentState({
    mode: "simple",
    simpleDesign: design,
    baseFiles: { "src/core.js": "export function createOrder() { return {}; }\n" },
    devReport: nocodeReport,
  });
  row = buildImplementationMatrix(fixture.state).rows.find((item) => item.designItem === "MOD-001");
  assert.equal(row.status, "no-code-change");

  const noReason = `${DEV_REPORT}\n\n## 1.1 设计条目映射\n\n| 设计条目 | 文件/符号 | 处理 | 说明 |\n|---|---|---|---|\n| MOD-001 | src/core.js | 无代码变更 | |\n`;
  const fixture2 = developmentState({
    mode: "simple",
    simpleDesign: design,
    baseFiles: { "src/core.js": "export function createOrder() { return {}; }\n" },
    devReport: noReason,
  });
  row = buildImplementationMatrix(fixture2.state).rows.find((item) => item.designItem === "MOD-001");
  assert.equal(row.status, "partial");
  assert.ok(row.reasons.some((reason) => reason.includes("ERR-IMPL-043")));
});

test("M3: dev facts auto block / missing EV / unreported changed file / tampered block", () => {
  const { state } = developmentState({
    mode: "simple",
    featureFiles: { "src/core.js": "export const core = 1;\n" },
  });
  const facts = computeDevFacts(state);
  assert.ok(facts.changedFiles.some((file) => file.path === "src/core.js"));
  assert.ok(facts.productSourceFiles.includes("src/core.js"));
  const compiled = compileDevReport(`${DEV_REPORT}\n\n## 1.1 设计条目映射\n\n| 设计条目 | 文件/符号 | 处理 | 说明 |\n|---|---|---|---|\n| MOD-001 | src/core.js | 实现 | 核心实现 |\n`, facts);
  const ok = validateDevReportFacts(compiled, state, facts);
  assert.deepEqual(ok.errors, [], ok.errors.join(" | "));

  // Hand-filled EV-999 is rejected.
  const fakeEv = validateDevReportFacts(compiled.replace("## 1.1 设计条目映射", "证据 EV-999 见下\n\n## 1.1 设计条目映射"), state, facts);
  assert.ok(fakeEv.errors.some((error) => error.includes("ERR-IMPL-012")));

  // Tampered auto block is rejected.
  const tampered = validateDevReportFacts(compiled.replace("自动事实（插件生成，禁止手改）", "手改"), state, facts);
  assert.ok(tampered.errors.some((error) => error.includes("ERR-IMPL-013")));

  // Missing actual changed source file in author's report is rejected.
  const missingSource = computeDevFacts(state);
  const reportWithout = validateDevReportFacts(renderCompiledWithoutSource(facts), state, missingSource);
  assert.ok(reportWithout.errors.some((error) => error.includes("ERR-IMPL-010")));

  // Unrelated doc change does not require a product-source mention.
  writeRepoFile(state.codeDir, "README.md", "# doc change\n");
  runGit(state.codeDir, "add", "README.md");
  runGit(state.codeDir, "commit", "-m", "docs");
  const factsAfter = computeDevFacts(state);
  assert.ok(factsAfter.docsFiles.includes("README.md"));
});

function renderCompiledWithoutSource(facts) {
  const { renderDevFactsBlock } = globalThis.__devFacts ?? {};
  void renderDevFactsBlock;
  // Build a minimal report with auto block but no author mention of src/core.js.
  const emptyAuthor = "# 开发完成报告\n\n## 1. 变更文件\n\n（说明略）\n";
  return compileDevReport(emptyAuthor, facts);
}
