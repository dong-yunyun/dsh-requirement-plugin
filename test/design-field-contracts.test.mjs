// TODO 78 (L1/L4/L9): field-level MOD/IF/WB/DTC contracts, IF error model, compat/migration/config
// table, observable expectations/counterexamples and design path completeness.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { validateP1, validateP2, validateSimpleDesign } from "../lib/validation.js";
import { buildDesignRegistry } from "../lib/design-registry.js";
import { parsePathCell } from "../lib/design-paths.js";
import {
  stripStructuredBlocks,
  stripGeneratedMarkers,
} from "../lib/artifact-parse.js";
import { renderArtifact as render } from "../lib/artifact-render.js";
import {
  clarificationPayload,
  designP1Payload,
  designP2Payload,
  simpleDesignPayload,
  v2State,
} from "./structured-fixtures.mjs";

const strip = (markdown) => stripGeneratedMarkers(stripStructuredBlocks(markdown));
const clar = strip(render("clarification", clarificationPayload()));
const p1 = strip(render("design-p1", designP1Payload()));
const p2 = strip(render("design-p2", designP2Payload()));
const state = v2State();

function replaceOnce(markdown, from, to) {
  assert.ok(markdown.includes(from), `fixture must contain: ${from}`);
  return markdown.replace(from, to);
}

test("complete P1/P2 field contracts pass in enforced mode", () => {
  assert.deepEqual(validateP1(p1, clar, state).errors, []);
  assert.deepEqual(validateP2(p2, p1, clar, state).errors, []);
  assert.deepEqual(validateSimpleDesign(strip(render("simple-design", simpleDesignPayload())), state).errors, []);
});

test("MOD path/responsibility/entry field checks", () => {
  const noPath = replaceOnce(p2, "| MOD-001 | src/core.js |", "| MOD-001 |  |");
  assert.ok(validateP2(noPath, p1, clar, state).errors.some((e) => e.includes("ERR-DES-001")));

  const noDuty = replaceOnce(p2, "减法实现", "");
  assert.ok(validateP2(noDuty, p1, clar, state).errors.some((e) => e.includes("ERR-DES-001")));

  const placeholderDuty = replaceOnce(p2, "减法实现", "模块职责");
  assert.ok(validateP2(placeholderDuty, p1, clar, state).errors.some((e) => e.includes("ERR-DES-001")));

  const noEntry = replaceOnce(
    p2,
    "无独立入口：由模块导出函数直接提供",
    "",
  );
  assert.ok(validateP2(noEntry, p1, clar, state).errors.some((e) => e.includes("ERR-DES-001")));
});

test("IF signature/input/output/visibility/call fields are required", () => {
  const noSignature = replaceOnce(p2, "subtract(a, b) -> number", "");
  assert.ok(validateP2(noSignature, p1, clar, state).errors.some((e) => e.includes("ERR-DES-002")));

  const placeholderInput = replaceOnce(p2, "| number, number |", "| 入参 |");
  assert.ok(validateP2(placeholderInput, p1, clar, state).errors.some((e) => e.includes("ERR-DES-002")));

  const noOutput = replaceOnce(p2, "| number | TYPE_ERROR |", "|  | TYPE_ERROR |");
  assert.ok(validateP2(noOutput, p1, clar, state).errors.some((e) => e.includes("ERR-DES-002")));

  const badVisibility = replaceOnce(p2, "| 公开 |", "| 随便 |");
  assert.ok(validateP2(badVisibility, p1, clar, state).errors.some((e) => e.includes("ERR-DES-002")));

  const noCaller = replaceOnce(p2, "调用方与测试", "");
  assert.ok(validateP2(noCaller, p1, clar, state).errors.some((e) => e.includes("ERR-DES-002")));
});

test("WB/DTC observable expectation and counterexample checks", () => {
  const wbPlaceholder = replaceOnce(p2, "返回差值 2", "通过");
  assert.ok(validateP2(wbPlaceholder, p1, clar, state).errors.some((e) => e.includes("ERR-DES-003")));

  const wbSameCounter = replaceOnce(p2, "若返回差值 2不成立则返回错误值，断言失败", "返回差值 2");
  assert.ok(validateP2(wbSameCounter, p1, clar, state).errors.some((e) => e.includes("ERR-DES-003")));

  const dtcNoSteps = replaceOnce(p2, "调用 subtract(5,3)", "测试步骤");
  assert.ok(validateP2(dtcNoSteps, p1, clar, state).errors.some((e) => e.includes("ERR-DES-004")));

  const dtcPlaceholderExpected = replaceOnce(p2, "| 2 | 若2不成立则断言失败 |", "| 通过 | 若2不成立则断言失败 |");
  assert.ok(validateP2(dtcPlaceholderExpected, p1, clar, state).errors.some((e) => e.includes("ERR-DES-004")));

  const dtcPlaceholderCounter = replaceOnce(p2, "若2不成立则断言失败", "同上");
  assert.ok(validateP2(dtcPlaceholderCounter, p1, clar, state).errors.some((e) => e.includes("ERR-DES-004")));
});

test("IF error model requires per-code model with negative WB/DTC mapping", () => {
  const model = "TYPE_ERROR[type=validation; when=入参非法或缺失; retry=no; caller=提示错误并修正输入; negative=WB-001]";
  const noNegative = replaceOnce(p2, model, "TYPE_ERROR[type=validation; when=入参非法或缺失; retry=no; caller=提示错误并修正输入]");
  const errors = validateP2(noNegative, p1, clar, state).errors;
  assert.ok(errors.some((e) => e.includes("ERR-DES-025")), errors.join(" | "));

  const missingModel = replaceOnce(p2, "| TYPE_ERROR |", "| TYPE_ERROR, OTHER_CODE |");
  assert.ok(
    validateP2(missingModel, p1, clar, state).errors.some((e) => e.includes("ERR-DES-024")),
  );

  const badType = replaceOnce(p2, "type=validation", "type=weird");
  assert.ok(validateP2(badType, p1, clar, state).errors.some((e) => e.includes("ERR-DES-024")));

  const noneWithoutReason = replaceOnce(
    p2,
    "| TYPE_ERROR | 公开 | TYPE_ERROR[type=validation; when=入参非法或缺失; retry=no; caller=提示错误并修正输入; negative=WB-001] |",
    "| 无 | 公开 | 无错误分支： |",
  );
  assert.ok(validateP2(noneWithoutReason, p1, clar, state).errors.some((e) => e.includes("ERR-DES-002") || e.includes("ERR-DES-024")));
});

test("§12 compatibility/migration/config structure and migration applicability", () => {
  const flattened = replaceOnce(
    p2,
    "| 类别 | 适用性 | 设计内容 | 触发/生效边界 | 回滚/默认值 | 验证 |\n|---|---|---|---|---|---|\n| 兼容性 | 适用 |",
    "| 类别 | 适用性 |\n|---|---|\n| 兼容性 | 适用 |",
  );
  assert.ok(validateP2(flattened, p1, clar, state).errors.some((e) => e.includes("ERR-DES-026")));

  const notCompat = replaceOnce(
    p2,
    "| 兼容性 | 适用 | 向后兼容：保持现有函数签名与返回值语义，兼容窗口为当前主版本 |",
    "| 兼容性 | 不适用：无所谓 | 向后兼容：保持现有函数签名与返回值语义，兼容窗口为当前主版本 |",
  );
  assert.ok(validateP2(notCompat, p1, clar, state).errors.some((e) => e.includes("ERR-DES-026")));

  // Existing implementation reference makes migration required; writing 不适用 must fail.
  const existingReuse = replaceOnce(
    p2,
    "| 新建 | src/core.js | core | none |  | 新增纯函数实现 |",
    "| 现有 | package.json |  | none |  | 复用现有包配置 |",
  );
  const errors = validateP2(existingReuse, p1, clar, state).errors;
  assert.ok(errors.some((e) => e.includes("ERR-DES-026")), errors.join(" | "));

  // New config declaration requires config row applicable with default/boundary.
  const withConfig = p2.replace(
    "## 14. 约束继承与新增",
    "配置项：RETRY_LIMIT，默认 3\n\n## 14. 约束继承与新增",
  );
  const cfgErrors = validateP2(withConfig, p1, clar, state).errors;
  assert.ok(cfgErrors.some((e) => e.includes("ERR-DES-026")), cfgErrors.join(" | "));
});

test("design path completeness: Dockerfile/.nvmrc/dir accepted; ../ and absolute rejected with rawPath", () => {
  const good = parsePathCell("Dockerfile `.nvmrc` dir:src/ui/", { mode: "enforced" });
  assert.deepEqual(good.issues.filter((issue) => issue.severity === "error"), []);
  const paths = good.entries.map((entry) => `${entry.kind}:${entry.path}`);
  assert.ok(paths.includes("file:Dockerfile"));
  assert.ok(paths.includes("file:.nvmrc"));
  assert.ok(paths.includes("dir:src/ui"));

  const escaped = parsePathCell("../x /etc/passwd a/../b", { mode: "enforced" });
  assert.ok(escaped.issues.length >= 3);
  for (const issue of escaped.issues) {
    assert.equal(issue.code, "ERR-DES-006");
    assert.ok(issue.received, "rawPath must be preserved");
  }
  assert.equal(escaped.entries.length, 0, "invalid paths must not be cleaned into a valid path");

  // Placeholder path must not silently disappear; enforced errors, legacy warns.
  const placeholder = parsePathCell("src/...", { mode: "enforced" });
  assert.ok(placeholder.issues.some((issue) => issue.code === "ERR-DES-006"));
  const legacy = parsePathCell("src/...", { mode: "legacy" });
  assert.ok(legacy.issues.some((issue) => issue.severity === "warning"));

  // Registry/reconcile use the same parser: valid files enter the registry, invalid ones are errors.
  const p2Paths = replaceOnce(p2, "| MOD-001 | src/core.js |", "| MOD-001 | Dockerfile .nvmrc dir:src/ui/ |");
  const registry = buildDesignRegistry({ mode: "standard", clarificationMarkdown: clar, p1Markdown: p1, p2Markdown: p2Paths, sectionMode: "enforced" });
  assert.deepEqual(registry.errors, []);
  const registryPaths = registry.files.map((entry) => entry.path);
  assert.ok(registryPaths.includes("Dockerfile"));
  assert.ok(registryPaths.includes(".nvmrc"));
  assert.ok(registryPaths.includes("src/ui"));

  const p2Bad = replaceOnce(p2, "| MOD-001 | src/core.js |", "| MOD-001 | ../x |");
  assert.ok(
    validateP2(p2Bad, p1, clar, state).errors.some((e) => e.includes("ERR-DES-006") && e.includes("../x")),
  );
});

test("legacy requirements keep new field rules as warnings", () => {
  const legacyState = { ...v2State(), workflowVersion: 1, escalationRefMode: undefined };
  const wbPlaceholder = replaceOnce(p2, "返回差值 2", "通过");
  const legacy = validateP2(wbPlaceholder, p1, clar, legacyState);
  assert.ok(legacy.warnings.some((w) => w.includes("ERR-DES-003")), legacy.warnings.join(" | "));
  assert.equal(legacy.errors.some((e) => e.includes("ERR-DES-003")), false);
});
