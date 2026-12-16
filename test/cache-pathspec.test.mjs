// `.rust/` and `vendor/` are rebuildable local caches, not product code. Moving them out of the
// index (`git rm --cached`) must not flood review material with thousands of deleted cache paths,
// while ordinary sources, scripts, lock files, docs handling and nested `*/vendor/` stay intact.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  baseFingerprint,
  changedFiles,
  codeFingerprint,
  codeHead,
  commitSummary,
  diffStat,
  git as runGit,
  testCodeFingerprint,
} from "../lib/git.js";
import { buildReviewMaterial } from "../lib/service/review-input.js";

function writeFile(root, relative, content) {
  const file = path.join(root, ...relative.split("/"));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
}

/** Base commit tracks `.rust/` and `vendor/` (as history did before they became local caches). */
function makeRepo() {
  const dir = path.join(mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-cache-")), "repo");
  mkdirSync(dir, { recursive: true });
  runGit(dir, ["init"]);
  runGit(dir, ["config", "user.email", "test@example.com"]);
  runGit(dir, ["config", "user.name", "Test User"]);
  writeFile(dir, ".gitignore", "/.rust/\n/vendor/\n");
  writeFile(dir, ".rust/bin/rustc", "rustc-binary\n");
  writeFile(dir, "vendor/lib/dep.rs", "pub fn dep() {}\n");
  writeFile(dir, "src/app.js", "export const answer = 41;\n");
  writeFile(dir, "scripts/run.ps1", "Write-Host run\n");
  writeFile(dir, "package-lock.json", "{}\n");
  writeFile(dir, "docs/note.md", "# note\n");
  writeFile(dir, "nested/vendor/keep.js", "export const keep = 1;\n");
  writeFile(dir, "tests/app.test.js", "// baseline\n");
  runGit(dir, ["add", "."]);
  // Force-add the ignored caches so the base commit mirrors the pre-governance history.
  runGit(dir, ["add", "-f", ".rust", "vendor"]);
  runGit(dir, ["commit", "-m", "base"]);
  return dir;
}

/** Branch commit: caches leave the index while product, script, lock, test and docs files change. */
function commitProductChange(dir) {
  const base = runGit(dir, ["rev-parse", "HEAD"]).stdout;
  runGit(dir, ["rm", "-r", "--cached", "-q", ".rust", "vendor"]);
  writeFile(dir, "src/app.js", "export const answer = 42;\n");
  writeFile(dir, "src/new.js", "export const fresh = true;\n");
  writeFile(dir, "scripts/run.ps1", "Write-Host run2\n");
  writeFile(dir, "package-lock.json", "{\n}\n");
  writeFile(dir, "nested/vendor/keep.js", "export const keep = 2;\n");
  writeFile(dir, "tests/app.test.js", "// changed\n");
  writeFile(dir, "docs/note.md", "# note 2\n");
  runGit(dir, [
    "add",
    "src/app.js",
    "src/new.js",
    "scripts/run.ps1",
    "package-lock.json",
    "nested/vendor/keep.js",
    "tests/app.test.js",
    "docs/note.md",
  ]);
  runGit(dir, ["commit", "-m", "feat: change product files"]);
  return base;
}

function reviewState(dir, stage, base) {
  return {
    schemaVersion: 1,
    id: "REQ-20261216-003",
    title: "缓存路径排除",
    description: "评审材料排除本地缓存目录",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: dir,
    branch: "req/REQ-20261216-003",
    baseCommit: base,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: 0,
    stage,
    status: "active",
    blockedOn: null,
    scope: { frozen: true, baselineRequirementIds: [] },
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

const PRODUCT_FILES = [
  "nested/vendor/keep.js",
  "package-lock.json",
  "scripts/run.ps1",
  "src/app.js",
  "src/new.js",
  "tests/app.test.js",
];

test("changedFiles, diffStat and fingerprints exclude .rust/ and vendor/ but keep product paths", () => {
  const dir = makeRepo();
  const base = commitProductChange(dir);

  // Proof the fixture really stages cache deletions that a plain diff would report.
  const raw = runGit(dir, ["diff", "--name-only", `${base}..HEAD`, "--", "."]).stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  assert.ok(raw.includes(".rust/bin/rustc"), "fixture stages a .rust deletion");
  assert.ok(raw.includes("vendor/lib/dep.rs"), "fixture stages a vendor deletion");

  assert.deepEqual(changedFiles(dir, base).sort(), [...PRODUCT_FILES].sort());
  assert.ok(changedFiles(dir, base).every((file) => !file.startsWith(".rust/") && !file.startsWith("vendor/")));
  assert.ok(!changedFiles(dir, base).includes("docs/note.md"), "docs/ stays excluded");

  const stat = diffStat(dir, base);
  assert.match(stat, /src\/app\.js/);
  assert.ok(!stat.includes(".rust/"));
  assert.ok(!stat.includes("vendor/lib/dep.rs"));
  assert.ok(stat.includes("nested/vendor/keep.js"), "only the repo-root cache dirs are excluded");

  assert.match(commitSummary(dir, base), /feat: change product files/);
  const testFingerprint = testCodeFingerprint(dir, base);
  assert.notEqual(testFingerprint, "no-test-code", "tests/ is still ordinary code");
});

test("review material only diffs the stage's source deliverables and lists excluded files", () => {
  const dir = makeRepo();
  const base = commitProductChange(dir);

  const codeMaterial = buildReviewMaterial(
    reviewState(dir, "code_review", base),
    "code_review",
    "req-code-reviewer",
  );
  // code_review: only first-party product source files are in the diff (tests, lockfiles, scripts,
  // third-party caches, docs are excluded and listed).
  assert.match(codeMaterial.text, /改动文件（2）/);
  for (const file of ["src/app.js", "src/new.js"]) {
    assert.ok(codeMaterial.text.includes(`- ${file}`), `code_review lists ${file}`);
  }
  const codeDiffPart = codeMaterial.text.split("## 已排除的第三方/非源码交付件")[0];
  for (const file of ["tests/app.test.js", "package-lock.json", "scripts/run.ps1", "nested/vendor/keep.js"]) {
    assert.ok(!codeDiffPart.includes(`- ${file}`), `code_review diff excludes ${file}`);
  }
  assert.doesNotMatch(codeDiffPart, /^- \.rust\//m);
  assert.doesNotMatch(codeDiffPart, /^- vendor\//m);
  assert.doesNotMatch(codeDiffPart, /^- docs\//m);
  const excluded = codeMaterial.text.split("## 已排除的第三方/非源码交付件")[1] ?? "";
  for (const file of ["tests/app.test.js", "package-lock.json", "scripts/run.ps1", "nested/vendor/keep.js"]) {
    assert.ok(excluded.includes(file), `code_review excluded list names ${file}`);
  }
  assert.match(excluded, /已排除数量：/);

  const testMaterial = buildReviewMaterial(
    reviewState(dir, "test_code_review", base),
    "test_code_review",
    "req-code-reviewer",
  );
  // test_code_review: only test source deliverables are in the diff.
  assert.match(testMaterial.text, /改动文件（1）/);
  assert.ok(testMaterial.text.includes("- tests/app.test.js"), "test_code_review lists the test file");
  const testDiffPart = testMaterial.text.split("## 已排除的第三方/非源码交付件")[0];
  assert.ok(!testDiffPart.includes("- src/app.js"), "test_code_review diff excludes product source");
  assert.ok(!testDiffPart.includes("- src/new.js"), "test_code_review diff excludes product source");
  assert.ok(!testDiffPart.includes("package-lock.json"), "test_code_review diff excludes lock files");
  const testExcluded = testMaterial.text.split("## 已排除的第三方/非源码交付件")[1] ?? "";
  for (const file of ["src/app.js", "package-lock.json", "scripts/run.ps1", "nested/vendor/keep.js"]) {
    assert.ok(testExcluded.includes(file), `test_code_review excluded list names ${file}`);
  }
});

test("a cache-only commit leaves codeHead, codeFingerprint, changedFiles and material empty", () => {
  const dir = makeRepo();
  const base = runGit(dir, ["rev-parse", "HEAD"]).stdout;
  const headBefore = codeHead(dir);
  const fingerprintBefore = baseFingerprint(dir);
  const withBaseBefore = codeFingerprint(dir, base);

  runGit(dir, ["rm", "-r", "--cached", "-q", ".rust", "vendor"]);
  runGit(dir, ["commit", "-m", "chore: drop local caches from index"]);
  const cacheCommit = runGit(dir, ["rev-parse", "HEAD"]).stdout;
  assert.notEqual(cacheCommit, base);

  const raw = runGit(dir, ["diff", "--name-only", `${base}..HEAD`, "--", "."]).stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  assert.deepEqual(raw.sort(), [".rust/bin/rustc", "vendor/lib/dep.rs"]);

  assert.deepEqual(changedFiles(dir, base), []);
  assert.equal(diffStat(dir, base), "");
  assert.equal(commitSummary(dir, base), "");
  assert.equal(codeHead(dir), headBefore, "a cache-only commit does not move the code identity");
  assert.notEqual(headBefore, cacheCommit);
  assert.equal(baseFingerprint(dir), fingerprintBefore, "the code fingerprint stays unchanged");
  assert.equal(codeFingerprint(dir, base), withBaseBefore);

  const material = buildReviewMaterial(
    reviewState(dir, "code_review", base),
    "code_review",
    "req-code-reviewer",
  );
  assert.match(material.text, /（base commit 之后没有产品源码交付件改动/);
  assert.ok(!material.text.includes(".rust/bin/rustc"));
  assert.ok(!material.text.includes("vendor/lib/dep.rs"));
});
