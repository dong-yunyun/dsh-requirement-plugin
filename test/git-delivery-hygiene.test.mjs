// TODO #13: git delivery hygiene. Process artifacts (workflow state, evidence, coverage, logs,
// caches, requirement document mirrors) and result artifacts (build outputs, binaries, archives)
// must never enter git history; the audit blocks them in the gate and in tracked files.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  auditGitDeliverables,
  changedFiles,
  codeFingerprint,
  codeHead,
  commitSummary,
  diffStat,
  ensureGitWorkspace,
  git as runGit,
  head,
  isWorkingTreeClean,
  testCodeFingerprint,
} from "../lib/git.js";
import { canAdvance } from "../lib/gates.js";
import { classifyDeliverable, isForbiddenDeliverable } from "../lib/deliverables.js";
import { commitRequirementDocs, syncRequirementDocs } from "../lib/docsync.js";

function writeFile(root, relative, content = "x\n") {
  const file = path.join(root, ...relative.split("/"));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
}

function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-hygiene-"));
}

/** Manual repository fixture (existing repo with commits: ensureGitWorkspace leaves it untouched). */
function makeRepo(files) {
  const dir = makeDir();
  runGit(dir, ["init"]);
  runGit(dir, ["config", "user.email", "test@example.com"]);
  runGit(dir, ["config", "user.name", "Test User"]);
  for (const [relative, content] of Object.entries(files)) writeFile(dir, relative, content);
  runGit(dir, ["add", "."]);
  runGit(dir, ["commit", "-m", "base"]);
  return dir;
}

function tracked(dir) {
  return runGit(dir, ["ls-files"]).stdout.split("\n").map((line) => line.trim()).filter(Boolean);
}

function gateState(dir, baseCommit) {
  return {
    schemaVersion: 1,
    id: "REQ-20261216-004",
    title: "交付产物卫生",
    description: "交付产物卫生",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: dir,
    branch: "main",
    baseCommit,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: 0,
    stage: "ga_analysis",
    status: "active",
    blockedOn: null,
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
    gaAnalysis: { status: "completed", itemIds: [], attempts: 1 },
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

const EVIDENCE_PATHS = [
  "tests/evidence/REQ-20261215-001/browser-smoke/smoke.png",
  "tests/evidence/REQ-20261215-001/browser-smoke/smoke_capture.json",
  "tests/evidence/REQ-20261215-001/real_page_results.json",
  "tests/evidence/REQ-20261215-001/edge_fixture_results.txt",
];

test("1) baseline commit excludes pre-existing artifacts, keeps local files, and leaves the tree clean", () => {
  const dir = path.join(makeDir(), "repo");
  mkdirSync(dir, { recursive: true });
  const allowed = {
    "src/app.ts": "export const app = 1;\n",
    "package.json": "{}\n",
    "package-lock.json": "{}\n",
    "README.md": "# demo\n",
    "scripts/build.mjs": "console.log('build');\n",
  };
  const artifacts = [
    "dist/app.js",
    "coverage/lcov.info",
    "app.log",
    "node_modules/pkg/index.js",
    ".requirements/REQ-20261215-001/state.json",
    "docs/REQ-20261215-001/clarification.md",
    ...EVIDENCE_PATHS,
  ];
  for (const [relative, content] of Object.entries(allowed)) writeFile(dir, relative, content);
  for (const relative of artifacts) writeFile(dir, relative);

  const info = ensureGitWorkspace(dir);
  assert.equal(info.initialized, true);
  assert.match(String(info.baselineCommit), /^[0-9a-f]{40}$/);

  const files = tracked(dir);
  for (const relative of Object.keys(allowed)) {
    assert.ok(files.includes(relative), `${relative} is an allowed deliverable and joins the baseline`);
  }
  for (const relative of artifacts) {
    const prefix = relative.endsWith("/") ? relative : relative;
    assert.ok(
      !files.some((file) => file === prefix || file.startsWith(`${prefix}/`) || file.startsWith(prefix)),
      `${relative} must not enter the baseline commit; tracked: ${files.join(", ")}`,
    );
    assert.ok(existsSync(path.join(dir, ...relative.split("/"))), `${relative} stays on disk`);
  }
  assert.equal(isWorkingTreeClean(dir), true, "artifacts do not make the worktree dirty");

  // .git/info/exclude carries the built-in ignore patterns (never the project's .gitignore).
  const ignoreInfo = runGit(dir, ["check-ignore", "-v", EVIDENCE_PATHS[0]]);
  assert.match(
    ignoreInfo.stdout,
    /\.git[\\/]info[\\/]exclude/,
    `the evidence directory is ignored via info/exclude: ${ignoreInfo.stdout}`,
  );
  assert.match(ignoreInfo.stdout, /tests\/evidence\/|evidence\//);
  assert.ok(
    (info.excluded ?? []).some((entry) => entry.startsWith("tests/evidence/")),
    `excluded warning lists the evidence directory: ${JSON.stringify(info.excluded)}`,
  );
  assert.ok((info.excluded ?? []).some((entry) => entry === "dist/"));
});

test("2) writing new evidence files keeps fingerprints/head/changedFiles clean and is ignored by git", () => {
  const dir = makeRepo({
    "src/app.js": "export const answer = 41;\n",
    "tests/app.test.js": "// baseline\n",
  });
  const base = head(dir);
  const fingerprintBefore = codeFingerprint(dir, base);
  const headBefore = codeHead(dir);

  for (const relative of EVIDENCE_PATHS) writeFile(dir, relative, "capture\n");

  assert.equal(isWorkingTreeClean(dir), true, "new evidence files do not dirty the worktree");
  assert.equal(codeFingerprint(dir, base), fingerprintBefore, "fingerprint ignores evidence writes");
  assert.equal(codeHead(dir), headBefore);
  assert.deepEqual(changedFiles(dir, base), []);
  assert.ok(changedFiles(dir, base).every((file) => !file.includes("tests/evidence/")));

  // Even if an evidence file is committed by mistake, code-oriented queries omit it.
  runGit(dir, ["add", "tests/evidence"]);
  runGit(dir, ["commit", "-m", "oops: commit evidence"]);
  assert.deepEqual(changedFiles(dir, base), [], "evidence-only commit has no changedFiles");
  assert.equal(diffStat(dir, base), "");
  assert.equal(commitSummary(dir, base), "");
  assert.equal(codeHead(dir), headBefore, "evidence-only commit does not move the code head");
  assert.equal(codeFingerprint(dir, base), fingerprintBefore);
  assert.equal(testCodeFingerprint(dir, base), "no-test-code");
});

test("3) artifacts in the branch diff block the gate and are listed by path and category", () => {
  const dir = makeRepo({ "src/app.js": "export const answer = 41;\n" });
  const base = head(dir);
  for (const relative of EVIDENCE_PATHS.slice(0, 2)) writeFile(dir, relative, "capture\n");
  writeFile(dir, "dist/app.js", "built\n");
  runGit(dir, ["add", "tests/evidence", "dist"]);
  runGit(dir, ["commit", "-m", "feat: include artifacts"]);

  const audit = auditGitDeliverables(dir, base);
  assert.ok(audit.violations.some((item) => item.path === EVIDENCE_PATHS[0] && item.category === "process"));
  assert.ok(audit.violations.some((item) => item.path === "dist/app.js" && item.category === "output"));
  assert.ok(
    audit.blockers.some((item) => item.includes(EVIDENCE_PATHS[0]) && item.includes("过程产物")),
    `blockers list the evidence path: ${audit.blockers.join(" | ")}`,
  );
  assert.ok(
    audit.blockers.some((item) => item.includes("dist/app.js") && item.includes("结果产物")),
    `blockers list the output path: ${audit.blockers.join(" | ")}`,
  );
  assert.ok(audit.blockers.every((item) => item.includes("git rm --cached")));
  assert.equal(audit.violations.length, 3, "one violation per forbidden path");

  // Code-oriented queries must not surface the forbidden paths.
  assert.deepEqual(changedFiles(dir, base), []);
  assert.equal(diffStat(dir, base), "");

  const check = canAdvance(gateState(dir, base));
  assert.equal(check.ok, false);
  assert.ok(check.blockers.some((item) => item.includes(EVIDENCE_PATHS[0])));
  assert.ok(check.blockers.some((item) => item.includes("dist/app.js")));
});

test("4) historical tracked evidence no longer blocks requirement gates; full audit reports it with git rm --cached guidance", () => {
  const dir = makeRepo({
    "src/app.js": "export const answer = 41;\n",
    [EVIDENCE_PATHS[0]]: "capture\n",
  });
  const base = head(dir);

  // Historical artifact committed before base: requirement-scoped gate audit does not block it (E5).
  const scoped = auditGitDeliverables(dir, base);
  assert.deepEqual(scoped.violations, [], "historical tracked artifacts do not block unrelated requirements");
  assert.ok(
    !canAdvance(gateState(dir, base)).blockers.some((item) => item.includes("交付产物不合规")),
    "the gate no longer blocks on historical tracked artifacts",
  );

  // Explicit whole-repository audit (req_doctor --full / migration) still reports it with guidance.
  const full = auditGitDeliverables(dir, base, { full: true });
  assert.equal(full.full, true);
  assert.equal(full.violations.length, 1);
  assert.equal(full.violations[0].path, EVIDENCE_PATHS[0]);
  assert.ok(
    full.blockers[0].includes(`git rm --cached ${EVIDENCE_PATHS[0]}`),
    `tracked evidence tells the caller to unstage it: ${full.blockers[0]}`,
  );

  // A new requirement that commits a forbidden artifact is still blocked by the scoped audit.
  const scratch = makeRepo({ "src/app.js": "export const answer = 41;\n" });
  const scratchBase = head(scratch);
  writeFile(scratch, EVIDENCE_PATHS[0], "capture\n");
  runGit(scratch, ["add", EVIDENCE_PATHS[0]]);
  runGit(scratch, ["commit", "-m", "feat: add evidence"]);
  const scopeViolation = auditGitDeliverables(scratch, scratchBase);
  assert.equal(scopeViolation.violations.length, 1);
  assert.ok(scopeViolation.violations[0].sources.includes("diff"));
  assert.equal(canAdvance(gateState(scratch, scratchBase)).blockers.some((item) => item.includes("交付产物不合规")), true);

  runGit(dir, ["rm", "--cached", "-q", EVIDENCE_PATHS[0]]);
  runGit(dir, ["commit", "-m", "chore: remove evidence from index"]);
  assert.ok(existsSync(path.join(dir, ...EVIDENCE_PATHS[0].split("/"))), "local evidence file is kept");
  const afterFull = auditGitDeliverables(dir, base, { full: true });
  assert.deepEqual(afterFull.violations, [], `expected no violations after untracking: ${afterFull.blockers.join(" | ")}`);
  assert.equal(isWorkingTreeClean(dir), true, "the kept local evidence file does not dirty the worktree");
});

test("5) normal sources, tests, lockfiles, build scripts, docs and data assets are allowed", () => {
  const allowed = {
    "src/app.ts": "source",
    "lib/generated.js": "source",
    "tests/app.test.mjs": "test",
    "test/unit/helper.js": "test",
    "package.json": "config",
    "package-lock.json": "lockfile",
    "pnpm-lock.yaml": "lockfile",
    "Cargo.lock": "lockfile",
    "go.sum": "lockfile",
    "scripts/build.mjs": "script",
    "Makefile": "script",
    "README.md": "doc",
    "AGENTS.md": "doc",
    "docs/SPEC.md": "doc",
    "docs/MIGRATION.md": "doc",
    ".gitignore": "config",
    "tsconfig.json": "config",
    ".github/workflows/ci.yml": "doc",
    "data/golden/sample.png": "source",
    "data/golden/out.json": "config",
    "nested/vendor/keep.js": "source",
    "assets/logo.svg": "source",
  };
  for (const [relative, expectedKind] of Object.entries(allowed)) {
    const classification = classifyDeliverable(relative);
    assert.equal(classification.allowed, true, `${relative} must be allowed`);
    assert.equal(classification.kind, expectedKind, `${relative} kind`);
    assert.equal(isForbiddenDeliverable(relative), false);
  }

  const forbidden = {
    [EVIDENCE_PATHS[0]]: "process",
    [EVIDENCE_PATHS[1]]: "process",
    [EVIDENCE_PATHS[2]]: "process",
    [EVIDENCE_PATHS[3]]: "process",
    "packages/web/tests/evidence/REQ-x/real_page_results.json": "process",
    "packages/web/test/evidence/REQ-x/edge_fixture_results.txt": "process",
    "evidence/run.log": "process",
    "test-results/result.xml": "process",
    "coverage/lcov.info": "process",
    "htmlcov/index.html": "process",
    ".requirements/REQ-x/state.json": "process",
    "docs/REQ-20261215-001/clarification.md": "process",
    "state.json": "process",
    "events.jsonl": "process",
    "scope-baseline.json": "process",
    "node_modules/pkg/index.js": "process",
    "packages/a/node_modules/b/index.js": "process",
    "vendor/lib/dep.rs": "process",
    ".rust/bin/rustc": "process",
    "app.log": "process",
    "tmp/cache.tmp": "process",
    "junit-results.xml": "process",
    "dist/app.js": "output",
    "packages/web/build/main.js": "output",
    "out/bundle.js": "output",
    "target/debug/app": "output",
    "obj/main.obj": "output",
    "bin/tool.exe": "output",
    "lib/libfoo.so": "output",
    "release/app.zip": "output",
  };
  for (const [relative, expectedCategory] of Object.entries(forbidden)) {
    const classification = classifyDeliverable(relative);
    assert.equal(classification.allowed, false, `${relative} must be forbidden`);
    assert.equal(classification.category, expectedCategory, `${relative} category`);
    assert.equal(classification.kind, expectedCategory, `${relative} kind`);
  }

  // A branch that only touches allowed deliverables produces no audit findings.
  const dir = makeRepo({ "README.md": "# base\n" });
  const base = head(dir);
  writeFile(dir, "src/app.ts", "export const app = 1;\n");
  writeFile(dir, "tests/app.test.mjs", "// test\n");
  writeFile(dir, "package-lock.json", "{}\n");
  writeFile(dir, "scripts/build.mjs", "console.log('build');\n");
  writeFile(dir, "README.md", "# updated\n");
  writeFile(dir, "docs/SPEC.md", "# spec\n");
  writeFile(dir, "data/golden/sample.png", "binary-ish\n");
  runGit(dir, [
    "add",
    "src/app.ts",
    "tests/app.test.mjs",
    "package-lock.json",
    "scripts/build.mjs",
    "README.md",
    "docs/SPEC.md",
    "data/golden/sample.png",
  ]);
  runGit(dir, ["commit", "-m", "feat: allowed deliverables"]);
  const audit = auditGitDeliverables(dir, base);
  assert.deepEqual(audit.violations, [], `allowed files must not be flagged: ${audit.blockers.join(" | ")}`);
  const check = canAdvance(gateState(dir, base));
  assert.ok(!check.blockers.some((item) => item.includes("交付产物不合规")));
});

test("6) docsync exports locally by default and creates no docs(...) commit", () => {
  const dir = makeRepo({ "package.json": "{}\n" });
  const id = "REQ-20261216-005";
  const state = {
    schemaVersion: 1,
    id,
    title: "文档过程副本",
    description: "文档不自动提交",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: dir,
    branch: "main",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: 0,
    stage: "clarifying",
    status: "active",
    blockedOn: null,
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
  writeFile(dir, `.requirements/${id}/clarification.md`, "# 澄清\n");
  writeFile(dir, `.requirements/${id}/feasibility.md`, "# 可行性\n");
  const headBefore = head(dir);

  const line = syncRequirementDocs(state, "clarification v1");
  assert.match(line, /需求文档已导出到本地/);
  assert.match(line, /不提交 git/);
  assert.equal(head(dir), headBefore, "default export creates no commit");
  assert.ok(existsSync(path.join(dir, "docs", id, "clarification.md")));
  assert.equal(runGit(dir, ["ls-files", `docs/${id}`]).stdout.trim(), "");
  assert.equal(runGit(dir, ["log", "--oneline", "--", `docs/${id}`]).stdout.trim(), "");

  const outcome = commitRequirementDocs(state);
  assert.equal(outcome.skipped, true);
  assert.match(outcome.warning, /过程产物/);
  assert.equal(outcome.commit, undefined, "there is no commit outcome");
  assert.equal(head(dir), headBefore, "commitRequirementDocs always skips");

  // A legacy caller still passing the removed allowCommit option gets the same skip: docs/REQ-*
  // never enters git and there is no opt-in commit path.
  const legacyClone = commitRequirementDocs(state, "clarification v1", { allowCommit: true });
  assert.equal(legacyClone.skipped, true);
  assert.equal(head(dir), headBefore, "allowCommit cannot create a docs commit");
  assert.equal(
    runGit(dir, ["log", "--oneline", "--", `docs/${id}`]).stdout,
    "",
    "docs/REQ-* never enters git history",
  );
});
