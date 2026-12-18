// TODO 81 (L6): structured code references {kind, path, symbol, relation, target, note} are verified
// against the real code directory; tool names alone never pass; degradation is recorded.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { validateP1, validateP2 } from "../lib/validation.js";
import { parseCodeRefTables, verifyCodeRefs } from "../lib/code-refs.js";
import { parserAvailability, resolveSymbol } from "../lib/symbol-resolve.js";
import { stripStructuredBlocks, stripGeneratedMarkers } from "../lib/artifact-parse.js";
import { renderArtifact } from "../lib/artifact-render.js";
import {
  clarificationPayload,
  designP1Payload,
  designP2Payload,
  v2State,
} from "./structured-fixtures.mjs";

const strip = (markdown) => stripGeneratedMarkers(stripStructuredBlocks(markdown));
const clar = strip(renderArtifact("clarification", clarificationPayload()));
const p1 = strip(renderArtifact("design-p1", designP1Payload()));
const p2 = strip(renderArtifact("design-p2", designP2Payload()));

function makeCodeDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-code-refs-"));
  mkdirSync(path.join(dir, "src"), { recursive: true });
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module", name: "fixture" }));
  writeFileSync(
    path.join(dir, "src/core.js"),
    "export function subtract(a, b) {\n  if (typeof a !== 'number' || typeof b !== 'number') throw new TypeError('number');\n  return a - b;\n}\n",
  );
  writeFileSync(path.join(dir, "src/other.js"), "export function helper() {\n  return 1;\n}\n");
  return dir;
}

function replaceOnce(markdown, from, to) {
  assert.ok(markdown.includes(from), `fixture must contain: ${from}`);
  return markdown.replace(from, to);
}

const existingRow = "| 现有 | src/core.js | subtract | none |  | 复用现有实现 |";
const p1Existing = replaceOnce(
  p1,
  "| 新建 | src/core.js | core | none |  | 新增纯函数实现 |",
  existingRow,
);

test("existing file + symbol verifies; heuristic level and degradation are recorded", () => {
  const codeDir = makeCodeDir();
  const state = v2State({ codeDir });
  const result = validateP1(p1Existing, clar, state);
  assert.deepEqual(result.errors, [], result.errors.join(" | "));
  assert.ok(result.warnings.some((w) => w.includes("heuristic") || w.includes("降级")));

  const availability = parserAvailability(codeDir);
  assert.equal(availability.level, "heuristic");
  assert.ok(availability.degrade);
  const symbol = resolveSymbol(codeDir, "src/core.js", "subtract");
  assert.equal(symbol.ok, true);
  assert.equal(symbol.level, "heuristic");
});

test("missing existing file/symbol, misclassified new/existing and unverified relation block", () => {
  const codeDir = makeCodeDir();
  const state = v2State({ codeDir });

  const missingFile = replaceOnce(p1Existing, "src/core.js", "src/missing.js");
  const fileErrors = validateP1(missingFile, clar, state).errors;
  assert.ok(fileErrors.some((e) => e.includes("ERR-DES-044")), fileErrors.join(" | "));

  const missingSymbol = replaceOnce(p1Existing, "| subtract |", "| notARealSymbol |");
  const symbolErrors = validateP1(missingSymbol, clar, state).errors;
  assert.ok(symbolErrors.some((e) => e.includes("ERR-DES-045")), symbolErrors.join(" | "));

  // The rendered P2 default declares src/core.js as new; now that the file exists → ERR-DES-046.
  const newExists = validateP2(p2, p1, clar, state).errors;
  assert.ok(newExists.some((e) => e.includes("ERR-DES-046")), newExists.join(" | "));

  const relationRow =
    "| 现有 | src/core.js | subtract | calls | src/other.js#helper | 调用辅助函数 |";
  const withRelation = replaceOnce(p1Existing, existingRow, relationRow);
  const relationErrors = validateP1(withRelation, clar, state).errors;
  assert.ok(relationErrors.some((e) => e.includes("ERR-DES-047")), relationErrors.join(" | "));
});

test("tool names alone do not pass; unavailable tool with degrade note is accepted", () => {
  const codeDir = makeCodeDir();
  const state = v2State({ codeDir });
  // Remove the structured code-ref/tool tables, leaving only read/grep prose.
  const noTables = p1Existing
    .replace(/\| 引用类型 \| 路径[\s\S]*?\n\n/, "\n")
    .replace(/\| 工具 \| 可用性[\s\S]*?\n\n/, "\n")
    .replace("## 4. 原流程复用与改造分析", "使用 grep/read/codegraph 分析现有调用链（无结构化表）。\n\n## 4. 原流程复用与改造分析");
  const errors = validateP1(noTables, clar, state).errors;
  assert.ok(errors.some((e) => e.includes("ERR-DES-043")), errors.join(" | "));

  const toolsDegrade = replaceOnce(
    p1Existing,
    "| read | 可用 | read src/ | 已阅读代码仓目录 | 无 |",
    "| ci_codegraph | 不可用 | ci_codegraph(query) | (命令错误) | 使用 read + 文本搜索，已人工核对入口 |",
  );
  const degraded = validateP1(toolsDegrade, clar, state);
  assert.equal(degraded.errors.some((e) => e.includes("ERR-DES-043")), false);
  assert.ok(degraded.warnings.length > 0);
});

test("explicit 无现有实现 reason is accepted when no ref table exists", () => {
  const noTables = p1Existing
    .replace(/\| 引用类型 \| 路径[\s\S]*?\n\n/, "\n")
    .replace(/\| 工具 \| 可用性[\s\S]*?\n\n/, "\n");
  const withReason = replaceOnce(
    noTables,
    "## 3. 现状与影响分析",
    "## 3. 现状与影响分析\n\n无现有实现：本需求为全新纯函数，代码仓没有可复用的实现与调用链。",
  );
  const state = v2State({ codeDir: mkdtempSync(path.join(os.tmpdir(), "dsh-code-refs-empty-")) });
  const errors = validateP1(withReason, clar, state).errors;
  assert.equal(errors.some((e) => e.includes("ERR-DES-043")), false, errors.join(" | "));
});

test("P2 existing refs require affected existing tests to be recorded", () => {
  const codeDir = makeCodeDir();
  const state = v2State({ codeDir });
  const withExisting = replaceOnce(
    p2,
    "| 新建 | src/core.js | core | none |  | 新增纯函数实现 |",
    "| 现有 | src/core.js | subtract | none |  | 复用现有实现 |",
  );
  // Ensure migration section is applicable since existing code is touched.
  const migrated = withExisting.replace(
    "| 迁移 | 不适用：本需求为新增纯函数，无旧数据/旧接口改造 | 无 | 无 | 无 | 不适用 |",
    "| 迁移 | 适用 | 纯新增改造，无数据迁移 | 发布即生效 | 删除导出回滚 | WB-001 / DTC-001 |",
  );
  const clean = validateP2(migrated, p1, clar, state);
  assert.equal(clean.errors.some((e) => e.includes("ERR-DES-047")), false, clean.errors.join(" | "));
  assert.equal(clean.errors.some((e) => e.includes("ERR-DES-026")), false, clean.errors.join(" | "));

  const noAffected = migrated.replace(/受影响测试[^；。\n]*/g, "影响范围说明");
  assert.notEqual(noAffected, migrated);
  const errors = validateP2(noAffected, p1, clar, state).errors;
  assert.ok(errors.some((e) => e.includes("ERR-DES-047")), errors.join(" | "));
});

test("parseCodeRefTables validates structure and verifyCodeRefs degrades without codeDir", () => {
  const parsed = parseCodeRefTables(
    [
      "| 引用类型 | 路径 | 符号/入口 | 关系 | 目标（路径#符号） | 说明 |",
      "|---|---|---|---|---|---|",
      "| 新建 | src/new.js |  | calls |  | 缺少关系目标 |",
    ].join("\n"),
  );
  assert.ok(parsed.issues.some((issue) => issue.code === "ERR-DES-047"));

  const verification = verifyCodeRefs({
    refs: [{ kind: "existing", path: "src/a.js", note: "x" }],
    tools: [],
    codeDir: "/path/that/does/not/exist",
    mode: "enforced",
  });
  assert.equal(verification.refs[0].status, "degraded");
  assert.ok(verification.warnings.length > 0);
});

test("legacy requirement: missing ref table only warns, illegal existing ref still errors", () => {
  const legacyState = { ...v2State(), workflowVersion: 1, escalationRefMode: undefined };
  const noTables = p1.replace(/\| 引用类型 \| 路径[\s\S]*?\n\n/, "\n").replace(/\| 工具 \| 可用性[\s\S]*?\n\n/, "\n");
  const legacy = validateP1(noTables, clar, legacyState);
  assert.equal(legacy.errors.some((e) => e.includes("ERR-DES-043")), false);
  assert.ok(legacy.warnings.some((w) => w.includes("ERR-DES-043")));

  const missing = replaceOnce(noTables, "## 4. 原流程复用与改造分析", "| 引用类型 | 路径 | 符号/入口 | 关系 | 目标（路径#符号） | 说明 |\n|---|---|---|---|---|---|\n| 现有 | src/missing.js |  | none |  | 缺失 |\n\n## 4. 原流程复用与改造分析");
  const legacyWithDir = { ...legacyState, codeDir: mkdtempSync(path.join(os.tmpdir(), "dsh-code-refs-legacy-")) };
  const errors = validateP1(missing, clar, legacyWithDir).errors;
  assert.ok(errors.some((e) => e.includes("ERR-DES-044")), errors.join(" | "));
});
