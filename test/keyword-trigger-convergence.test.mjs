// TODO 38 (E9): keyword trigger convergence.
import test from "node:test";
import assert from "node:assert/strict";

import { isUiRequirement } from "../lib/ui-design.js";
import { analyzeSmokeLog } from "../lib/smoke.js";
import { riskLineRequiresAcceptance, lifecycleSourceLines } from "../lib/validation.js";

test("out-of-scope UI examples / UI-NNN prose do not trigger UI detection", () => {
  const md = `# 需求

## 1. 范围外（明确不做）

- 不做页面与浏览器展示；示例 UI-001 仅供参考。
- 不提供 GUI 或命令行交互界面。

## 2. 功能需求

| ID | 功能描述 | 验收标准 | 优先级 |
|---|---|---|---|
| REQ-001 | 提供减法 | 可判定 | P0 |
`;
  assert.equal(isUiRequirement(md), false);
});

test("UI id in the functional chapter or declared UI tables still triggers UI detection", () => {
  assert.equal(
    isUiRequirement(
      "## 2. 功能需求\n\n| ID | 功能描述 | 验收标准 | 优先级 |\n|---|---|---|---|\n| REQ-001 | 展示结果区（UI-001） | 可判定 | P0 |",
    ),
    true,
  );
  assert.equal(
    isUiRequirement("## 1. 背景与目标\n\n界面类需求：是\n\n## 2. 功能需求\n\n纯函数。"),
    true,
  );
});

test("inline-only page allows SMOKE_ASSETS_OK count=0 (browser evidence still required at the gate)", () => {
  const inlineLog = [
    "SMOKE_HTTP_OK url=/ status=200 mime=text/html",
    "SMOKE_ASSETS_OK count=0",
    "SMOKE_BROWSER_OK viewport=1280x800 interaction=click 提交",
  ].join("\n");
  const analysis = analyzeSmokeLog(inlineLog);
  assert.equal(analysis.ok, true, analysis.errors.join(" | "));
  assert.equal(analyzeSmokeLog(inlineLog.replace(/^SMOKE_BROWSER_OK.*$/m, "")).hasBrowser, false);
  // A nonzero count without asset lines is still rejected.
  const bad = analyzeSmokeLog("SMOKE_HTTP_OK url=/ status=200 mime=text/html\nSMOKE_ASSETS_OK count=2\nSMOKE_BROWSER_OK viewport=1280x800 interaction=click");
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((error) => error.includes("SMOKE_ASSET_OK")));
});

test("negated risk statements do not require human acceptance, structured risk rows still do", () => {
  assert.equal(riskLineRequiresAcceptance("说明：本需求无需人工确认，全部自动化。"), false);
  assert.equal(riskLineRequiresAcceptance("不存在未自动化项。"), false);
  assert.equal(riskLineRequiresAcceptance("| TC-001 | 未自动化 | ESC-001 | TC-001 | 接受 |"), true);
  assert.equal(riskLineRequiresAcceptance("人工走查：真实浏览器渲染无法测量。"), true);
  assert.equal(riskLineRequiresAcceptance("无需人工确认，但存在人工走查风险"), true);
});

test("negated lifecycle statements do not force terminal-state guard test cases", () => {
  const lines = lifecycleSourceLines(
    "需求不涉及用户会话。\n无连接/会话/异步生命周期。\n本功能涉及用户会话生命周期与断线事件。",
  );
  const joined = lines.join("\n");
  assert.equal(joined.includes("不涉及用户会话"), false);
  assert.equal(joined.includes("无连接"), false);
  assert.equal(joined.includes("用户会话生命周期"), true);
});
