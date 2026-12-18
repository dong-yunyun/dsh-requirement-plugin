// OPT-02: migrated validators emit structured ERR-* codes while keeping the legacy errors text.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  validateClarification,
  validateDevReport,
  validateTestPlan,
  validateTestReport,
} from "../lib/validation.js";
import { checkUiElementArtifacts } from "../lib/ui-validation.js";
import { analyzeSmokeLog, smokeEvidenceIssues } from "../lib/smoke.js";
import { validateVerificationCommandIssues } from "../lib/config-check.js";
import { reconciliationBlockers } from "../lib/reconcile.js";
import { auditGitDeliverables, codeFingerprint } from "../lib/git.js";
import { developmentState, makeDir, makeRepo } from "./gate-fixtures.mjs";
import { clarificationMd } from "./fixtures.mjs";
import { simplePlanFor } from "./test-plan-builder.mjs";
import { NON_UI_SIMPLE_DESIGN } from "./gate-fixtures.mjs";
import { validateSimpleDesign } from "../lib/validation.js";

const codes = (result) => (result.issues ?? []).map((entry) => entry.code);

test("validateClarification returns ERR-CLAR-001 while keeping the legacy text", () => {
  const result = validateClarification("# 空");
  assert.ok(codes(result).includes("ERR-CLAR-001"));
  const missing = result.issues.find((entry) => entry.code === "ERR-CLAR-001");
  assert.equal(missing.severity, "error");
  assert.equal(missing.params.label, "背景与目标");
  assert.ok(result.errors.includes("缺少章节：背景与目标"), "legacy errors text stays unchanged");
});

test("validateClarification returns ERR-CLAR-005 when acceptance semantics is missing", () => {
  const withSection = clarificationMd.replace(/##\s*\d+\.\s*验收口径语义[\s\S]*$/, "");
  assert.notEqual(withSection, clarificationMd, "fixture must contain the acceptance semantics section");
  const result = validateClarification(withSection);
  assert.ok(codes(result).includes("ERR-CLAR-005"));
  assert.ok(result.errors.some((item) => item.includes("验收口径语义")));
});

test("validateTestPlan reports ERR-TEST-003 when a design entry is uncovered", () => {
  const plan = simplePlanFor(NON_UI_SIMPLE_DESIGN);
  const registry = validateSimpleDesign(NON_UI_SIMPLE_DESIGN);
  assert.ok(registry.errors.length === 0 || registry.errors.length > 0);
  const before = validateTestPlan(plan, "", "", "", NON_UI_SIMPLE_DESIGN, "simple");
  assert.equal(codes(before).filter((code) => code === "ERR-TEST-003").length, 0, "complete plan has no coverage gap");
  // Delete one matrix row (must match `| <id> | ... |`).
  const row = plan.split("\n").find((line) => line.startsWith("| REQ-001 |"));
  assert.ok(row, "fixture plan must have a REQ-001 coverage row");
  const broken = plan.replace(`${row}\n`, "");
  const result = validateTestPlan(broken, "", "", "", NON_UI_SIMPLE_DESIGN, "simple");
  assert.ok(codes(result).includes("ERR-TEST-003"));
  assert.ok(result.errors.some((item) => item.includes("设计条目覆盖矩阵缺少设计条目") && item.includes("REQ-001")));
});

function reportFor(plan, state, unexecutedTc) {
  const planResult = validateTestPlan(plan, "", "", "", NON_UI_SIMPLE_DESIGN, "simple");
  const tcs = planResult.data.tcs;
  const design = validateSimpleDesign(NON_UI_SIMPLE_DESIGN);
  const indicators = design.data?.nfrIndicators ?? [];
  const resultRows = tcs
    .map((tc) => `| ${tc} | ${tc === unexecutedTc ? "未执行" : "通过"} | ${tc === unexecutedTc ? "—" : "EV-001"} | |`)
    .join("\n");
  const actualRows = tcs
    .map((tc) => `| ${tc} | 通过 | ${tc === unexecutedTc ? "未执行" : "通过"} | ${tc === unexecutedTc ? "—" : "EV-001"} | — |`)
    .join("\n");
  const nfrRows = indicators.map((indicator) => `| ${indicator} | 通过 | EV-001 | |`).join("\n");
  return `# 测试报告

## 1. 执行摘要

执行测试。

## 2. 用例结果

| TC | 结果 | 证据 | 备注 |
|---|---|---|---|
${resultRows}

## 3. 缺陷

无

## 4. NFR 验证结果

| 指标 | 结果 | 证据 | 备注 |
|---|---|---|---|
${nfrRows || "| 无 | 通过 | EV-001 | |"}

## 5. 最终结论

PASS

## 6. 代码指纹

abc123

## 7. 计划 vs 实际执行

| TC | 计划 | 实际结果 | 证据ID | 升级ID |
|---|---|---|---|---|
${actualRows}

## 8. 未覆盖/未自动化条目

无。

## 10. 进程清收与泄漏检查

子进程、端口、临时文件已清理，无残留。

## 11. 异步生命周期与终态守卫

不适用：无连接/会话/异步生命周期。
`;
}

test("validateTestReport reports ERR-TEST-008 for an unaccepted unexecuted case", () => {
  const state = developmentState({ mode: "simple", simpleDesign: NON_UI_SIMPLE_DESIGN }).state;
  const plan = simplePlanFor(NON_UI_SIMPLE_DESIGN);
  const tcs = validateTestPlan(plan, "", "", "", NON_UI_SIMPLE_DESIGN, "simple").data.tcs;
  const report = reportFor(plan, state, tcs[0]);
  const result = validateTestReport(report, plan, state);
  const entry = (result.issues ?? []).find((item) => item.code === "ERR-TEST-008");
  assert.ok(entry, `expected ERR-TEST-008, got ${JSON.stringify(codes(result))}`);
  assert.equal(entry.params.tc, tcs[0]);
  assert.ok(result.errors.some((item) => item.includes(tcs[0]) && item.includes("未执行/未覆盖/未自动化")));
});

test("checkUiElementArtifacts / validation emits ERR-UI codes while keeping legacy messages", () => {
  const out = { errors: [], warnings: [] };
  checkUiElementArtifacts("界面类需求：是\n", "澄清件", out);
  const uiCodes = (out.issues ?? []).map((item) => item.code);
  assert.ok(uiCodes.includes("ERR-UI-001"), "missing diagram code");
  assert.ok(uiCodes.includes("ERR-UI-002"), "missing element list code");
  assert.ok(out.errors.some((item) => item.includes("低保真界面示意图")));
});

test("analyzeSmokeLog exposes ERR-SMOKE-* issues and smokeEvidenceIssues reports ERR-SMOKE-002", () => {
  const empty = analyzeSmokeLog("");
  assert.ok(empty.issues.length >= 3);
  assert.ok(empty.issues.every((item) => item.code.startsWith("ERR-SMOKE-")));
  assert.ok(empty.issues.some((item) => item.code === "ERR-SMOKE-010"));
  assert.deepEqual(empty.errors, empty.issues.map((item) => item.message));

  const state = developmentState({
    mode: "simple",
    simpleDesign: NON_UI_SIMPLE_DESIGN.replace("信息：界面类需求：否。", "界面类需求：是"),
  }).state;
  const log = [
    "SMOKE_HTTP_OK url=/ status=200 mime=text/html",
    "SMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=10",
    "SMOKE_ASSETS_OK count=1",
  ].join("\n");
  // OPT-12: smoke evidence logs must live inside the requirement directory (ERR-SEC-001 otherwise).
  const logPath = path.join(state.controlDir, ".requirements", state.id, "evidence", "smoke.log");
  mkdirSync(path.dirname(logPath), { recursive: true });
  writeFileSync(logPath, log, "utf8");
  const fingerprint = codeFingerprint(state.codeDir, state.baseCommit);
  state.evidence.push({
    id: "EV-001",
    kind: "smoke",
    command: "node smoke.mjs",
    exitCode: 0,
    durationMs: 1,
    logPath,
    fingerprint,
    at: new Date().toISOString(),
    baseline: false,
  });
  const issues = smokeEvidenceIssues(state);
  assert.ok(issues.some((item) => item.code === "ERR-SMOKE-002"), JSON.stringify(issues.map((i) => i.code)));
});

test("config-check issue helpers report ERR-CFG-* and legacy strings stay identical", () => {
  const dir = makeDir("dsh-req-cfg-");
  assert.equal(validateVerificationCommandIssues("nope", "echo hi", dir)[0].code, "ERR-CFG-001");
  const empty = validateVerificationCommandIssues("build", "  ", dir);
  assert.equal(empty[0].code, "ERR-CFG-002");
  assert.equal(empty[0].message, "验证命令「build」为空，无法解析执行。");
  assert.equal(validateVerificationCommandIssues("build", "echo hi", dir).length, 0);
});

test("reconciliationBlockers reports ERR-DEV-021/022 for missing or empty declared files", () => {
  const state = developmentState({
    mode: "simple",
    simpleDesign: NON_UI_SIMPLE_DESIGN.replaceAll("src/core.js", "src/missing.js"),
  }).state;
  const result = reconciliationBlockers(state);
  assert.ok((result.issues ?? []).some((item) => item.code === "ERR-DEV-021"), JSON.stringify(result.issues));
  assert.ok(result.blockers.some((item) => item.includes("设计声明的必需交付文件")));
});

test("auditGitDeliverables attaches ERR-GIT-001 to each forbidden artifact", () => {
  const { dir } = makeRepo({ "tests/evidence/result.log": "evidence\n" });
  const audit = auditGitDeliverables(dir, undefined, { full: true });
  assert.ok(audit.violations.length > 0);
  assert.ok((audit.issues ?? []).length === audit.violations.length);
  assert.ok(audit.issues.every((item) => item.code === "ERR-GIT-001"));
  assert.ok(audit.blockers[0].includes("git rm --cached"));
});

test("validateDevReport reports ERR-DEV codes for missing sections/evidence", () => {
  const result = validateDevReport("# 空");
  assert.ok(codes(result).includes("ERR-DEV-001"));
  const noEvidence = validateDevReport(
    [
      "# 开发完成报告",
      "## 1. 变更文件",
      "x",
      "## 2. 构建与单测证据",
      "x",
      "## 3. 功能自测",
      "x",
      "## 4. 已知问题",
      "无",
      "## 5. 代码指纹",
      "abc",
      "## 7. 架构与复用",
      "模块 10 行，复用 src/a.js:1",
      "## 8. 构建与工具链",
      "自研源码入库；缓存与工具链目录按忽略规则处理，git rm --cached。依赖锁文件 package-lock.json 入库，git 依赖固定 commit，工具链固定版本 .nvmrc。仓库根 build/ 构建脚本目录提供 build/build.ps1 -Clean 清理命令。构建阶段需要网络，运行时不依赖网络。忽略规则 .gitignore 已更新，README.md 与 AGENTS.md 文档同步。",
      "",
    ].join("\n"),
  );
  assert.ok(codes(noEvidence).includes("ERR-DEV-005"));
});
