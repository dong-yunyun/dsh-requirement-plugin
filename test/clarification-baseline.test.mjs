// Regression for TODO #8: baseline extraction must merge every requirement table in the
// clarification's 功能需求 section(s), and a declared requirement count must agree with the parsed
// unique IDs (submit and confirmScope both refuse a mismatch with the counts/IDs in the message).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { validateClarification } from "../lib/validation.js";
import { clarificationMd, feasibilityMd } from "./fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_baseline_lead" };
const clarifier = { agent: "req-clarifier", sessionID: "ses_baseline_clarifier" };

/** Replace the fixture's single 功能需求 table with two tables separated by a subheading + prose. */
function splitRequirementTables(intro = "本表共 2 条需求。") {
  const header = "| ID | 功能描述 | 验收标准 | 优先级 |\n|---|---|---|---|";
  const firstRow = "| REQ-001 | 提供 subtract(a, b) 返回 a - b | 输入 5 和 3 返回 2；输入非数字时抛出 TypeError | P0 |";
  const original = `${header}\n${firstRow}\n`;
  assert.ok(clarificationMd.includes(original), "fixture layout changed; update the split helper");
  const replacement = [
    intro,
    "",
    "### 2.1 核心计算",
    "",
    header,
    firstRow,
    "",
    "### 2.2 输入校验",
    "",
    "补充说明：下列校验在核心计算之前执行。",
    "",
    header,
    "| REQ-002 | 输入非数字时抛出 TypeError 并给出期望类型 | 输入字符串或 null 抛出 TypeError；错误信息包含数字期望 | P0 |",
    "",
  ].join("\n");
  const semanticsRow =
    "| REQ-001 | 调用 subtract(a, b) 检查返回值 | 输入 5 和 3 返回 2；非数字抛 TypeError | 返回值不是差值或非数字不抛错判不通过 | 阈值归属：单次调用 |";
  assert.ok(clarificationMd.includes(semanticsRow), "fixture semantics row changed");
  const withSecondRow = `${semanticsRow}\n| REQ-002 | 调用 subtract 传入非数字并捕获异常 | 输入字符串或 null 抛 TypeError | 非数字未抛 TypeError 判不通过 | 阈值归属：单次调用 |`;
  return clarificationMd
    .replace(original, replacement)
    .replace(semanticsRow, withSecondRow);
}

function makeProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-baseline-"));
  return dir;
}

function stateFor(dir) {
  return {
    schemaVersion: 1,
    id: "REQ-20261216-003",
    title: "基线表格解析回归",
    description: "多表合并与声明条数校验",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: path.join(dir, "project"),
    branch: "req/REQ-20261216-003",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: 0,
    stage: "clarifying",
    status: "active",
    blockedOn: null,
    leadSessionID: lead.sessionID,
    scope: { frozen: false, baselineRequirementIds: [] },
    feasibility: { conditions: [], confirmedByReviewer: false },
    artifacts: {},
    questions: [],
    reviews: [],
    defects: [],
    evidence: [],
    changes: [],
    escalations: [],
    config: { commands: {}, autoDetected: false },
    gaAnalysis: { status: "pending", itemIds: [], attempts: 0 },
    autoDrive: {
      enabled: false,
      paused: false,
      continuations: 0,
      noProgressCount: 0,
      lastRevision: 0,
      lastStage: "",
    },
    history: [],
  };
}

function saveProjectWithArtifacts(clarification) {
  const dir = makeProject();
  const state = stateFor(dir);
  const requirementDir = path.join(dir, ".requirements", state.id);
  mkdirSync(requirementDir, { recursive: true });
  mkdirSync(state.codeDir, { recursive: true });
  writeFileSync(path.join(requirementDir, "clarification.md"), clarification, "utf8");
  writeFileSync(path.join(requirementDir, "feasibility.md"), feasibilityMd, "utf8");
  saveState(state);
  return { dir, state };
}

test("multiple 功能需求 tables are merged into the baseline (validator)", () => {
  const result = validateClarification(splitRequirementTables());
  assert.deepEqual(result.errors, [], `unexpected validation errors: ${result.errors.join(" | ")}`);
  assert.deepEqual(result.data.requirements, ["REQ-001", "REQ-002"]);
});

test("confirmScope freezes every requirement from all tables into scope.baselineRequirementIds", async () => {
  const { dir } = saveProjectWithArtifacts(splitRequirementTables());
  const text = await service.confirmScope(dir, lead, {
    requirementId: "REQ-20261216-003",
    confirmedBy: "proposer",
  });
  assert.match(text, /范围已冻结（2 条需求）/);
  const state = loadState(dir, "REQ-20261216-003");
  assert.deepEqual(state.scope.baselineRequirementIds, ["REQ-001", "REQ-002"]);
  assert.equal(state.scope.frozen, true);
});

test("declared count larger than parsed IDs is an error listing counts, IDs and difference", () => {
  const bad = splitRequirementTables("本表共 3 条需求。");
  const result = validateClarification(bad);
  const error = result.errors.find((item) => item.includes("功能需求声明条数不一致"));
  assert.ok(error, `expected a count mismatch error, got: ${result.errors.join(" | ")}`);
  assert.match(error, /声明 3 条/);
  assert.match(error, /实际解析到 2 条/);
  assert.match(error, /REQ-001/);
  assert.match(error, /REQ-002/);
  assert.match(error, /声明比解析多 1 条/);
});

test("a declared count written as 需求条数：N is checked too (smaller than parsed)", () => {
  const bad = splitRequirementTables("需求条数：1");
  const error = validateClarification(bad).errors.find((item) =>
    item.includes("功能需求声明条数不一致"),
  );
  assert.ok(error, "expected a count mismatch error");
  assert.match(error, /声明 1 条/);
  assert.match(error, /实际解析到 2 条/);
  assert.match(error, /解析比声明多 1 条/);
});

test("a matching declared count passes, and table-cell text mentioning 共 N 条 is not a declaration", () => {
  const withCellText = splitRequirementTables("本表共 2 条需求。").replace(
    "提供 subtract(a, b) 返回 a - b",
    "提供 subtract(a, b) 返回 a - b（日志共 5 条记录）",
  );
  const result = validateClarification(withCellText);
  assert.deepEqual(result.errors, [], `unexpected validation errors: ${result.errors.join(" | ")}`);
  assert.deepEqual(result.data.requirements, ["REQ-001", "REQ-002"]);
});

test("artifact submission and scope freeze both refuse a mismatched declared count", async () => {
  const bad = splitRequirementTables("本表共 3 条需求。");
  const { dir } = saveProjectWithArtifacts(bad);
  await assert.rejects(
    () =>
      service.artifactAction(dir, clarifier, {
        requirementId: "REQ-20261216-003",
        kind: "clarification",
        content: bad,
      }),
    (error) => {
      assert.match(error.message, /功能需求声明条数不一致/);
      assert.match(error.message, /声明 3 条/);
      assert.match(error.message, /实际解析到 2 条/);
      assert.match(error.message, /REQ-001/);
      return true;
    },
  );
  await assert.rejects(
    () =>
      service.confirmScope(dir, lead, {
        requirementId: "REQ-20261216-003",
        confirmedBy: "proposer",
      }),
    /功能需求声明条数不一致/,
  );
  const state = loadState(dir, "REQ-20261216-003");
  assert.equal(state.scope.frozen, false, "a mismatched clarification cannot freeze the scope");
});
