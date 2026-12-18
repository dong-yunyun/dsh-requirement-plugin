// TODO wave 1B (33/34/36/37): review delivery completeness (build/config/lockfile in scope), branch/
// clean/HEAD delivery exits, review-scope fail-closed on design registry errors, defect evidence
// accuracy (exact target coverage, global evidence whitelist), root build/ allow-list and scoped
// deliverable audit.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import {
  classifyDeliverable,
  isForbiddenDeliverable,
} from "../lib/deliverables.js";
import {
  auditAllTrackedDeliverables,
  auditGitDeliverables,
  isWorkingTreeClean,
} from "../lib/git.js";
import { branchAndCleanBlockers, verifyBranchBlocker } from "../lib/flow-gates.js";
import { reviewScopeBlockers, reviewScopeForState, reviewScopeHash } from "../lib/review-scope.js";
import { currentReviewHash, canAdvance } from "../lib/gates.js";
import {
  defectRegressionBlocker,
  evidenceScope,
  targetCovers,
} from "../lib/service/dev.js";
import { setShellRunner } from "../lib/shell-run.js";
import { developmentState, makeDir, writeRepoFile, factPath } from "./gate-fixtures.mjs";
import { execFileSync } from "node:child_process";

// The targeted command synthesis resolves `node`, so the interpreter that started this test must
// be reachable by name (same pattern as the other verification tests).
process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;

const developer = { agent: "req-developer", sessionID: "ses_wave1b_dev" };

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function v2(overrides = {}) {
  return { workflowVersion: 2, escalationRefMode: "structured", ...overrides };
}

// ------------------------------------------------------------------ TODO 33: review scope / hash

test("v2 code_review scope includes build scripts, config and lock files as separate categories; changing them invalidates the review hash", () => {
  const { state, dir, baseCommit } = developmentState({
    mode: "simple",
    overrides: v2(),
    featureFiles: {
      "build/build.ps1": "Write-Host build\n",
      "package.json": JSON.stringify({ type: "module", scripts: { build: "node index.js" } }, null, 2),
      "package-lock.json": JSON.stringify({ lockfileVersion: 3 }, null, 2),
      "src/core.js": "export function core() {\n  return 2;\n}\n",
    },
  });
  state.stage = "code_review";
  saveState(state);
  const scope = reviewScopeForState(state, "code_review");
  assert.deepEqual(scope.included.sort(), ["build/build.ps1", "package-lock.json", "package.json", "src/core.js"]);
  assert.equal(scope.includedKinds["build/build.ps1"], "script");
  assert.equal(scope.includedKinds["package.json"], "config");
  assert.equal(scope.includedKinds["package-lock.json"], "lockfile");
  assert.equal(scope.includedKinds["src/core.js"], "source");

  const before = currentReviewHash(state, "code_review", "dev-report");
  const material = service.buildReviewMaterial(state, "code_review", "req-code-reviewer");
  assert.match(material.text, /改动文件（4）/);
  for (const file of ["build/build.ps1", "package.json", "package-lock.json", "src/core.js"]) {
    assert.ok(material.text.includes(file), `material lists ${file}`);
  }
  assert.match(material.text, /类别：script/);
  assert.match(material.text, /类别：config/);
  assert.match(material.text, /类别：lockfile/);

  writeRepoFile(dir, "build/build.ps1", "Write-Host build-v2\n");
  git(dir, "add", "build/build.ps1");
  git(dir, "commit", "-m", "chore: build script change");
  const afterBuild = currentReviewHash(state, "code_review", "dev-report");
  assert.notEqual(afterBuild, before, "a build-script-only change invalidates the code review");
  assert.equal(
    currentReviewHash(state, "test_code_review", "test-plan"),
    currentReviewHash(state, "test_code_review", "test-plan"),
  );

  writeRepoFile(dir, "package-lock.json", JSON.stringify({ lockfileVersion: 3, changed: true }, null, 2));
  git(dir, "add", "package-lock.json");
  git(dir, "commit", "-m", "chore: lock change");
  assert.notEqual(currentReviewHash(state, "code_review", "dev-report"), afterBuild);
  assert.notEqual(reviewScopeHash(state, "code_review"), "");

  // test_code_review stays test-source only: product/build/config changes never enter its scope.
  const testScope = reviewScopeForState(state, "test_code_review");
  assert.equal(testScope.included.length, 0);
  assert.ok(testScope.excluded.some((entry) => entry.path === "build/build.ps1"));
  assert.ok(testScope.excluded.some((entry) => entry.path === "package-lock.json"));
});

test("legacy requirements keep the old review scope (source only) and surface a warning", () => {
  const { state } = developmentState({
    mode: "simple",
    featureFiles: {
      "build/build.ps1": "Write-Host build\n",
      "package-lock.json": "{}\n",
      "src/core.js": "export function core() {\n  return 3;\n}\n",
    },
  });
  state.stage = "code_review";
  const scope = reviewScopeForState(state, "code_review");
  assert.deepEqual(scope.included, ["src/core.js"]);
  assert.ok(scope.excluded.some((entry) => entry.path === "package-lock.json" && entry.category === "lockfile"));
  assert.ok(scope.excluded.some((entry) => entry.path === "build/build.ps1" && entry.category === "script"));
  const blocked = reviewScopeBlockers(state);
  assert.ok(blocked.warnings.some((item) => item.includes("legacy")));
  assert.deepEqual(blocked.blockers, []);
});

// --------------------------------------------------------- TODO 33: branch / clean / HEAD exits

test("req_verify rejects a non-requirement branch with ERR-GIT-010", async () => {
  const { state, dir } = developmentState({
    mode: "simple",
    overrides: v2(),
    featureFiles: { "src/core.js": "export function core() {\n  return 4;\n}\n" },
  });
  state.config.commands = { functional: "node -e 0" };
  saveState(state);
  git(dir, "checkout", "-b", "feature/other");
  await assert.rejects(
    () => service.verify(state.controlDir, developer, { requirementId: state.id, names: ["functional"] }),
    /ERR-GIT-010/,
  );
  assert.equal(loadState(state.controlDir, state.id).evidence.length, 3, "no evidence recorded");
  assert.match(verifyBranchBlocker(state), /ERR-GIT-010/);
  git(dir, "checkout", "main");
  assert.equal(verifyBranchBlocker(state), undefined);
});

test("dirty working tree may run req_verify (evidence records gitHead/gitBranch/dirty) but blocks delivery exits", async () => {
  const { state, dir } = developmentState({
    mode: "simple",
    overrides: v2(),
    featureFiles: { "src/core.js": "export function core() {\n  return 5;\n}\n" },
  });
  state.config.commands = { functional: "node -e 0" };
  saveState(state);
  writeRepoFile(dir, "scratch.js", "export const scratch = 1;\n");
  assert.equal(isWorkingTreeClean(dir), false);
  setShellRunner(async () => ({ exitCode: 0, durationMs: 1, stdout: "ok", stderr: "" }));
  try {
    const text = await service.verify(state.controlDir, developer, {
      requirementId: state.id,
      names: ["functional"],
    });
    assert.match(text, /全部命令通过/);
  } finally {
    setShellRunner(undefined);
  }
  const current = loadState(state.controlDir, state.id);
  const ev = current.evidence.at(-1);
  assert.equal(ev.kind, "functional");
  assert.equal(ev.dirty, true);
  assert.equal(ev.gitBranch, "main");
  assert.ok(ev.gitHead);

  const dirtyCheck = branchAndCleanBlockers(current, { requireClean: true, requireHead: true });
  assert.ok(dirtyCheck.blockers.some((item) => item.includes("ERR-GIT-011") && item.includes("工作区不干净")));

  // After committing, clean again but the evidence HEAD no longer matches -> ERR-GIT-011.
  git(dir, "add", "scratch.js");
  git(dir, "commit", "-m", "feat: scratch");
  const committed = loadState(state.controlDir, state.id);
  const headCheck = branchAndCleanBlockers(committed, { requireClean: true, requireHead: true });
  assert.ok(
    headCheck.blockers.some((item) => item.includes("ERR-GIT-011") && item.includes("HEAD")),
    `committed after evidence must be flagged: ${headCheck.blockers.join(" | ")}`,
  );
});

test("legacy requirements get branch/clean/HEAD warnings instead of blockers", () => {
  const { state, dir } = developmentState({
    mode: "simple",
    featureFiles: { "src/core.js": "export function core() {\n  return 6;\n}\n" },
  });
  writeRepoFile(dir, "scratch.js", "dirty\n");
  const result = branchAndCleanBlockers(state, { requireClean: true, requireHead: true });
  assert.deepEqual(result.blockers, []);
  assert.ok(result.warnings.some((item) => item.includes("legacy") && item.includes("工作区不干净")));
});

// --------------------------------------------- TODO 34: review-scope fail-closed / targetCovers

test("design registry parse errors fail closed for code-review scope; a missing design artifact stays legacy-compatible", () => {
  const { state, dir } = developmentState({ mode: "simple", overrides: v2() });
  state.stage = "code_review";
  saveState(state);
  // Corrupt the merged design: missing required sections/tables => registry errors.
  writeFileSync(factPath(state, "design-simple.md"), "# 简易设计\n\n没有任何设计章节。\n", "utf8");
  const scope = reviewScopeForState(state, "code_review");
  assert.ok(scope.declaredErrors.length > 0, "registry errors are surfaced, not swallowed");
  const blocked = reviewScopeBlockers(state);
  assert.ok(blocked.blockers.some((item) => item.includes("设计")));
  const material = service.buildReviewMaterial(state, "code_review", "req-code-reviewer");
  assert.match(material.text, /设计交付文件清单解析错误/);
  void dir;

  // No design artifact at all (legacy fixture) => present:false, no fail-closed error.
  const legacy = developmentState({ mode: "simple" }).state;
  legacy.stage = "code_review";
  writeFileSync(factPath(legacy, "design-simple.md"), "", "utf8");
  legacy.artifacts = {};
  const legacyScope = reviewScopeForState(legacy, "code_review");
  assert.deepEqual(legacyScope.declaredErrors, []);
});

test("targetCovers matches TC IDs and paths exactly (no substring, directory boundary only)", () => {
  // TC IDs: exact only.
  assert.equal(targetCovers(["TC-001"], "TC-001"), true);
  assert.equal(targetCovers(["TC-0010"], "TC-001"), false);
  assert.equal(targetCovers(["TC-001"], "TC-0010"), false);
  assert.equal(targetCovers(["tc-001"], "TC-001"), true, "TC ID case-normalized");
  assert.equal(targetCovers(["tests/a.test.js"], "tests/a.test.js"), true);
  assert.equal(targetCovers(["tests/a.test.js"], "tests/a.test.js.bak"), false);
  assert.equal(targetCovers(["tests/a.test.js"], "tests/ab.test.js"), false);
  assert.equal(targetCovers(["tests/a/"], "tests/a/x.test.js"), true, "directory boundary covers children");
  assert.equal(targetCovers(["tests/a/"], "tests/ab/x.test.js"), false, "similar directory names never match");
  assert.equal(targetCovers(["tests/a/"], "tests/a"), true);
  assert.equal(targetCovers(["tests/ab/x.test.js"], "tests/a/x.test.js"), false);
  assert.equal(targetCovers(["app.test.js"], "tests/app.test.js"), false, "basename suffix is not a match");
  // A failed evidence covering TC-001 must not satisfy TC-0010 in defect regression.
  const defect = { id: "BUG-001", fixedAt: "2026-12-01T10:00:00.000Z", linkedCase: "TC-0010" };
  const blocker = defectRegressionBlocker(
    defect,
    {
      id: "EV-001",
      kind: "functional",
      exitCode: 0,
      fingerprint: "fp",
      at: "2026-12-01T10:01:00.000Z",
    },
    "fp",
    "base",
  );
  assert.equal(blocker, undefined, "global evidence does not depend on targetCovers");
});

// ---------------------------------------------- TODO 34: global evidence whitelist / verify args

test("evidenceScope only treats functional/test as global; scope=global on lint/smoke is not global", () => {
  assert.equal(evidenceScope({ kind: "functional" }), "global");
  assert.equal(evidenceScope({ kind: "test" }), "global");
  assert.equal(evidenceScope({ kind: "functional", scope: "global" }), "global");
  assert.equal(evidenceScope({ kind: "targeted", scope: "targeted" }), "targeted");
  assert.equal(evidenceScope({ kind: "lint", scope: "global" }), "other");
  assert.equal(evidenceScope({ kind: "smoke", scope: "global" }), "other");
  assert.equal(evidenceScope({ kind: "unit", scope: "global" }), "other");
  assert.equal(evidenceScope({}), "other", "missing kind/scope never defaults to global");
  assert.equal(evidenceScope({ kind: "unknown" }), "other");

  // A lint evidence manually marked global must not satisfy a defect's global regression.
  const defect = { id: "BUG-001", fixedAt: "2026-12-01T10:00:00.000Z" };
  const blocker = defectRegressionBlocker(
    defect,
    {
      id: "EV-001",
      kind: "lint",
      scope: "global",
      exitCode: 0,
      fingerprint: "fp",
      at: "2026-12-01T10:01:00.000Z",
    },
    "fp",
    "base",
  );
  assert.match(blocker, /必须先运行回归/);
});

test("req_verify rejects incompatible scope/names combinations and accepts targeted names omission", async () => {
  const { state } = developmentState({
    mode: "simple",
    overrides: v2(),
    featureFiles: { "src/core.js": "export function core() {\n  return 7;\n}\n" },
  });
  state.config.commands = {
    lint: "node -e 0",
    functional: "node -e 0",
    targeted: "node -e 0 {targets}",
  };
  saveState(state);
  await assert.rejects(
    () =>
      service.verify(state.controlDir, developer, {
        requirementId: state.id,
        scope: "global",
        names: ["lint"],
      }),
    /scope="global" 与 names 不兼容/,
  );
  await assert.rejects(
    () =>
      service.verify(state.controlDir, developer, {
        requirementId: state.id,
        scope: "targeted",
        names: ["functional"],
      }),
    /scope="targeted" 与 names 不兼容/,
  );
  await assert.rejects(
    () =>
      service.verify(state.controlDir, developer, {
        requirementId: state.id,
        names: ["lint"],
        scope: "global",
      }),
    /只接受 functional\/test/,
  );
  assert.equal(loadState(state.controlDir, state.id).evidence.length, 3, "rejected calls record no evidence");
  // scope="targeted" with names omitted (or ["targeted"]) is the supported form.
  setShellRunner(async () => ({ exitCode: 0, durationMs: 1, stdout: "ok", stderr: "" }));
  try {
    const text = await service.verify(state.controlDir, developer, {
      requirementId: state.id,
      scope: "targeted",
      targets: ["tests/a.test.js"],
    });
    assert.match(text, /局部回归命令全部通过/);
  } finally {
    setShellRunner(undefined);
  }
});

// ---------------------------------------------- TODO 36: root build/ and scoped deliverable audit

test("root build/ allows only build/clean scripts; generated artifacts are forbidden; audit is requirement-scoped", () => {
  for (const file of ["build/build.ps1", "build/clean.sh", "build/build.mjs", "build/clean.bat"]) {
    const result = classifyDeliverable(file);
    assert.equal(result.allowed, true, `${file} allowed`);
    assert.equal(result.kind, "script");
  }
  for (const file of ["build/bundle.js", "build/assets.json", "build/main.html", "web/build/bundle.js"]) {
    const result = classifyDeliverable(file);
    assert.equal(result.allowed, false, `${file} forbidden`);
    assert.equal(result.category, "output");
    assert.equal(isForbiddenDeliverable(file), true);
  }

  // New requirement commit containing a generated build artifact is blocked by the scoped audit.
  const repo = path.join(mkdtempSync(path.join(os.tmpdir(), "dsh-wave1b-build-")), "repo");
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-b", "main");
  git(repo, "config", "user.email", "test@example.com");
  git(repo, "config", "user.name", "Test User");
  writeRepoFile(repo, "src/app.js", "export const app = 1;\n");
  git(repo, "add", ".");
  git(repo, "commit", "-m", "base");
  const base = git(repo, "rev-parse", "HEAD").trim();
  // Historical tracked artifact before base: does not block scoped audit, full audit reports it.
  writeRepoFile(repo, "build/bundle.js", "old generated\n");
  git(repo, "add", "build/bundle.js");
  git(repo, "commit", "-m", "historic bundle");
  const base2 = git(repo, "rev-parse", "HEAD").trim();
  assert.deepEqual(auditGitDeliverables(repo, base2).violations, []);
  assert.equal(auditAllTrackedDeliverables(repo).violations.length, 1);
  assert.equal(auditAllTrackedDeliverables(repo).violations[0].path, "build/bundle.js");

  // New requirement commits a generated build artifact: scoped audit blocks it.
  writeRepoFile(repo, "build/assets.json", "{}\n");
  git(repo, "add", "build/assets.json");
  git(repo, "commit", "-m", "new generated artifact");
  const scoped = auditGitDeliverables(repo, base2);
  assert.equal(scoped.violations.length, 1);
  assert.equal(scoped.violations[0].path, "build/assets.json");
  assert.ok(scoped.violations[0].message.includes("git rm --cached build/assets.json"));
  void base;
});
