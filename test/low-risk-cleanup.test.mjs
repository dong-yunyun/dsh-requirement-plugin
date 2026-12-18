// TODO 39 / 41: allowCommit removal and A5 low-risk cleanups.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { normalizeChecklist } from "../lib/service/review.js";
import { reviewScopeBlockers } from "../lib/review-scope.js";
import { commitRequirementDocs, syncRequirementDocs } from "../lib/docsync.js";
import { codeFingerprint, isWorkingTreeClean } from "../lib/git.js";
import { makeRepo } from "./gate-fixtures.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = (relative) => readFileSync(path.join(ROOT, relative), "utf8");

test("checklist evidence rejects bare prose such as 'recommend' but accepts verifiable references", () => {
  const required = [{ id: "CR-01", item: "代码实现设计" }];
  const ok = (evidence) =>
    normalizeChecklist(required, [{ id: "CR-01", result: "pass", evidence }]).length === 1;

  for (const good of [
    "clarification.md#§2 功能需求",
    "src/service/dev.ts:42",
    "见第 12 行设计说明",
    "EV-001 证据",
    "sha256=abc123",
  ]) {
    assert.equal(ok(good), true, `expected verifiable evidence to pass: ${good}`);
  }
  for (const bad of ["recommend this change", "checked the implementation", "i recommend it strongly"]) {
    assert.throws(() => ok(bad), /缺少可核查证据/, `weak prose must be rejected: ${bad}`);
  }
});

test("review scope check treats test_code_review specially on purpose and returns no blockers", () => {
  assert.deepEqual(reviewScopeBlockers({ stage: "test_code_review" }), {
    blockers: [],
    warnings: [],
  });
  assert.deepEqual(reviewScopeBlockers({ stage: "testing" }), {
    blockers: [],
    warnings: [],
  });
});

test("git status parsing keeps non-ASCII paths verbatim and classifies ignored directories", () => {
  const { dir, baseCommit } = makeRepo();

  // Untracked non-ASCII source file is dirty.
  writeFileSync(path.join(dir, "src", "中文文件.ts"), "export const 值 = 1;\n", "utf8");
  assert.equal(isWorkingTreeClean(dir), false);
  const dirtyFingerprint = codeFingerprint(dir, baseCommit);

  execFileSync("git", ["add", "src/中文文件.ts"], { cwd: dir });
  execFileSync("git", ["commit", "-m", "add non-ascii file"], { cwd: dir, encoding: "utf8" });
  assert.equal(isWorkingTreeClean(dir), true, "committed non-ASCII file must leave the tree clean");
  const cleanFingerprint = codeFingerprint(dir, baseCommit);
  assert.notEqual(cleanFingerprint, dirtyFingerprint, "non-ASCII path change moves the fingerprint");

  // Modify the committed non-ASCII file → dirty again.
  writeFileSync(path.join(dir, "src", "中文文件.ts"), "export const 值 = 2;\n", "utf8");
  assert.equal(isWorkingTreeClean(dir), false);
  execFileSync("git", ["checkout", "--", "src/中文文件.ts"], { cwd: dir });
  assert.equal(isWorkingTreeClean(dir), true);

  // A forbidden/process path with non-ASCII names stays ignored (not dirty).
  mkdirSync(path.join(dir, "docs", "REQ-20261218-001"), { recursive: true });
  writeFileSync(path.join(dir, "docs", "REQ-20261218-001", "中文.md"), "doc\n");
  mkdirSync(path.join(dir, "tests", "evidence"), { recursive: true });
  writeFileSync(path.join(dir, "tests", "evidence", "中文.log"), "log\n");
  assert.equal(isWorkingTreeClean(dir), true, "ignored process paths with non-ASCII names are not dirty");
});

test("allowCommit opt-in is gone: docs are never committed and the option has no effect", () => {
  const docsync = source("src/docsync.ts");
  assert.doesNotMatch(docsync, /allowCommit/);
  assert.equal(commitRequirementDocs.length, 1, "commitRequirementDocs only takes the state");
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-req-docsync-"));
  const id = "REQ-20261218-001";
  const factDir = path.join(dir, ".requirements", id);
  mkdirSync(factDir, { recursive: true });
  writeFileSync(path.join(factDir, "clarification.md"), "# 澄清\n");
  const state = { id, codeDir: dir, controlDir: dir };
  const outcome = commitRequirementDocs(state);
  assert.equal(outcome.skipped, true);
  assert.match(outcome.warning, /过程产物/);
  assert.equal(outcome.commit, undefined);
  assert.match(syncRequirementDocs(state), /不提交 git/);
  assert.ok(existsSync(path.join(dir, "docs", id, "clarification.md")), "local export still works");
  const exported = readFileSync(path.join(dir, "docs", id, "README.md"), "utf8");
  assert.match(exported, /不自动提交到代码仓库/);
});

test("mode.ts comment describes the standard and simple stages it actually checks", () => {
  const mode = source("src/service/mode.ts");
  for (const stage of ["clarifying", "clarification_review", "simple_design", "simple_review"]) {
    assert.ok(mode.includes(stage), `mode.ts comment must mention ${stage}`);
  }
});
