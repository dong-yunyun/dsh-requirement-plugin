// TODO #11: review targets only the current stage's source deliverables. Third-party / lock /
// evidence / docs / build output changes never enter the diff and never invalidate a review hash;
// changes to the in-scope source do. Design-declared file list is the whitelist for code review.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { buildReviewMaterial } from "../lib/service/review-input.js";
import { currentReviewHash } from "../lib/gates.js";
import { codeFingerprint } from "../lib/git.js";
import { resolveReviewScope, reviewScopeBlockers, reviewScopeForState } from "../lib/review-scope.js";

const NOW = "2026-12-16T10:00:00.000Z";

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function writeFile(root, relative, content) {
  const file = path.join(root, ...relative.split("/"));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
}

function makeRepo(featureFiles) {
  const dir = path.join(mkdtempSync(path.join(os.tmpdir(), "dsh-review-scope-")), "repo");
  mkdirSync(dir, { recursive: true });
  git(dir, "init");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test User");
  writeFile(dir, "package.json", JSON.stringify({ type: "module" }, null, 2));
  writeFile(dir, "src/app.js", "export const value = 1;\n");
  writeFile(dir, "tests/app.test.js", "// baseline test\n");
  writeFile(dir, "README.md", "# demo\n");
  git(dir, "add", ".");
  git(dir, "commit", "-m", "base");
  const baseCommit = git(dir, "rev-parse", "HEAD").trim();
  for (const [file, content] of Object.entries(featureFiles)) writeFile(dir, file, content);
  git(dir, "add", "-A");
  git(dir, "commit", "-m", "feat: mixed deliverables");
  return { dir, baseCommit };
}

const MIXED_FEATURE = {
  "src/app.js": "export const value = 2;\n",
  "tests/app.test.js": "// updated test\n",
  "node_modules/pkg/index.js": "module.exports = 1;\n",
  "vendor/lib/lib.js": "export const lib = 1;\n",
  "third_party/helper.js": "export const helper = 1;\n",
  "package-lock.json": "{\n  \"lockfileVersion\": 3\n}\n",
  "tests/evidence/run.log": "evidence\n",
  "scripts/build.sh": "#!/bin/sh\necho build\n",
  "dist/app.js": "built\n",
  "docs/note.md": "# note\n",
};

function makeState(dir, baseCommit, overrides = {}) {
  const controlDir = mkdtempSync(path.join(os.tmpdir(), "dsh-review-scope-control-"));
  const id = "REQ-20261216-011";
  const reqDir = path.join(controlDir, ".requirements", id);
  mkdirSync(reqDir, { recursive: true });
  writeFileSync(path.join(reqDir, "dev-report.md"), "# 开发报告\n", "utf8");
  writeFileSync(path.join(reqDir, "test-plan.md"), "# 测试计划\n", "utf8");
  return {
    schemaVersion: 1,
    id,
    title: "检视范围",
    description: "评审范围只含当前阶段源码交付件",
    type: "normal",
    mode: "standard",
    proposer: "tester",
    controlDir,
    codeDir: dir,
    branch: "req/REQ-20261216-011",
    baseCommit,
    createdAt: NOW,
    updatedAt: NOW,
    revision: 0,
    stage: "code_review",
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
    ...overrides,
  };
}

const SIMPLE_DESIGN = `# 简易设计

界面类需求：否

## 2. 功能需求

| ID | 描述 | 验收标准 | 优先级 |
|---|---|---|---|
| REQ-001 | 计算 | 返回值确定 | P0 |

## 5. 设计要点

### 5.1 FP→TP 简明表

| ID | 名称 | 对应REQ | 测试点 |
|---|---|---|---|
| FP-001 | 计算 | REQ-001 | TP-001 |

### 5.3 模块/文件与接口要点

| 模块ID | 文件/路径 | 职责 | 接口/入口 |
|---|---|---|---|
| MOD-001 | src/app.js | 应用逻辑 | app() |

不适用：无接口/帧/界面字段
`;

test("code_review material diffs only product source and lists excluded deliverables", () => {
  const { dir, baseCommit } = makeRepo(MIXED_FEATURE);
  const state = makeState(dir, baseCommit);
  const material = buildReviewMaterial(state, "code_review", "req-code-reviewer");

  const [beforeExcluded, afterExcluded] = material.text.split("## 已排除的第三方/非源码交付件");
  assert.match(beforeExcluded, /改动文件（1）/);
  assert.ok(beforeExcluded.includes("- src/app.js"), "product source is in the diff");
  for (const excluded of [
    "tests/app.test.js",
    "node_modules/pkg/index.js",
    "vendor/lib/lib.js",
    "third_party/helper.js",
    "package-lock.json",
    "tests/evidence/run.log",
    "scripts/build.sh",
    "dist/app.js",
    "docs/note.md",
  ]) {
    assert.ok(!beforeExcluded.includes(`- ${excluded}`), `diff section excludes ${excluded}`);
  }
  assert.ok(afterExcluded, "excluded section exists");
  for (const excluded of [
    "tests/app.test.js",
    "node_modules/pkg/index.js",
    "vendor/lib/lib.js",
    "third_party/helper.js",
    "package-lock.json",
    "tests/evidence/run.log",
    "scripts/build.sh",
    "dist/app.js",
  ]) {
    assert.ok(afterExcluded.includes(excluded), `excluded list names ${excluded}`);
  }
  assert.match(afterExcluded, /third_party/);
  assert.match(afterExcluded, /已排除数量：9/);
  assert.match(material.sources.join("、"), /产品源码交付件/);
});

test("test_code_review material diffs only test source and lists excluded deliverables", () => {
  const { dir, baseCommit } = makeRepo(MIXED_FEATURE);
  const state = makeState(dir, baseCommit);
  const material = buildReviewMaterial(state, "test_code_review", "req-code-reviewer");

  const [beforeExcluded, afterExcluded] = material.text.split("## 已排除的第三方/非源码交付件");
  assert.match(beforeExcluded, /改动文件（1）/);
  assert.ok(beforeExcluded.includes("- tests/app.test.js"), "test source is in the diff");
  for (const excluded of [
    "src/app.js",
    "node_modules/pkg/index.js",
    "vendor/lib/lib.js",
    "package-lock.json",
    "tests/evidence/run.log",
    "scripts/build.sh",
    "dist/app.js",
  ]) {
    assert.ok(!beforeExcluded.includes(`- ${excluded}`), `test diff excludes ${excluded}`);
  }
  assert.ok(afterExcluded.includes("src/app.js"), "product source reported in excluded list");
  assert.ok(afterExcluded.includes("package-lock.json"), "lock file reported in excluded list");
  assert.ok(afterExcluded.includes("node_modules/pkg/index.js"), "third-party reported in excluded list");
  // TR-03 needs the first-party product source path list, not third-party/non-source paths.
  const productSection = material.text.split("## 产品源码改动")[1] ?? "";
  assert.ok(productSection.includes("- src/app.js"));
  assert.ok(!productSection.includes("node_modules/"));
  assert.ok(!productSection.includes("package-lock.json"));
});

test("third-party / evidence changes do not invalidate the code review hash; source changes do", () => {
  const { dir, baseCommit } = makeRepo(MIXED_FEATURE);
  const state = makeState(dir, baseCommit);
  const codeHashBefore = currentReviewHash(state, "code_review", "dev-report");
  const testHashBefore = currentReviewHash(state, "test_code_review", "test-plan");
  assert.ok(codeHashBefore);
  assert.ok(testHashBefore);
  const codeFingerprintBefore = codeFingerprint(dir, baseCommit);

  // Commit only excluded deliverables: third-party, lockfile, evidence, docs.
  writeFile(dir, "node_modules/pkg/index.js", "module.exports = 2;\n");
  writeFile(dir, "vendor/lib/lib.js", "export const lib = 2;\n");
  writeFile(dir, "package-lock.json", "{\n  \"lockfileVersion\": 3,\n  \"x\": 1\n}\n");
  writeFile(dir, "tests/evidence/run.log", "evidence 2\n");
  writeFile(dir, "third_party/helper.js", "export const helper = 2;\n");
  writeFile(dir, "docs/note.md", "# note 2\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-m", "chore: excluded deliverables only");
  const codeHashAfter = currentReviewHash(state, "code_review", "dev-report");
  const testHashAfter = currentReviewHash(state, "test_code_review", "test-plan");
  assert.equal(codeHashAfter, codeHashBefore, "code review hash ignores excluded deliverables");
  assert.equal(testHashAfter, testHashBefore, "test code review hash ignores non-test deliverables");
  assert.notEqual(
    codeFingerprint(dir, baseCommit),
    codeFingerprintBefore,
    "lockfile changes still move the evidence/code fingerprint",
  );

  // Changing product source must invalidate the code review hash (but not the test-code review hash).
  writeFile(dir, "src/app.js", "export const value = 3;\n");
  git(dir, "add", "src/app.js");
  git(dir, "commit", "-m", "feat: change source");
  const codeHashChanged = currentReviewHash(state, "code_review", "dev-report");
  assert.notEqual(codeHashChanged, codeHashBefore, "source change invalidates code review");
  assert.equal(
    currentReviewHash(state, "test_code_review", "test-plan"),
    testHashBefore,
    "source change does not invalidate test-code review",
  );

  // Changing test source invalidates the test-code review hash (and not the code review hash).
  writeFile(dir, "tests/app.test.js", "// changed test\n");
  git(dir, "add", "tests/app.test.js");
  git(dir, "commit", "-m", "test: change test");
  assert.notEqual(
    currentReviewHash(state, "test_code_review", "test-plan"),
    testHashBefore,
    "test source change invalidates test-code review",
  );
  assert.equal(
    currentReviewHash(state, "code_review", "dev-report"),
    codeHashChanged,
    "test source change does not invalidate code review",
  );
});

test("design-declared product source outside the file list blocks unless a human accepts scope:<path>", () => {
  const { dir, baseCommit } = makeRepo({
    "src/app.js": "export const value = 2;\n",
    "src/extra.js": "export const extra = true;\n",
  });
  const state = makeState(dir, baseCommit, {
    mode: "simple",
    stage: "code_review",
    workflowVersion: 2,
    escalationRefMode: "structured",
  });
  writeFile(
    path.join(state.controlDir, ".requirements", state.id),
    "design-simple.md",
    SIMPLE_DESIGN,
  );

  const scope = reviewScopeForState(state, "code_review");
  assert.deepEqual(scope.declaredFiles, ["src/app.js"]);
  assert.deepEqual(scope.included.sort(), ["src/app.js", "src/extra.js"]);
  assert.deepEqual(scope.unlisted, ["src/extra.js"]);
  const blocked = reviewScopeBlockers(state);
  assert.equal(blocked.blockers.length, 1);
  assert.match(blocked.blockers[0], /范围蔓延/);
  assert.match(blocked.blockers[0], /src\/extra\.js/);

  const accepted = {
    ...state,
    escalations: [
      {
        id: "ESC-001",
        topic: "范围外源码改动",
        context: "src/extra.js 为必要支撑",
        options: [],
        status: "resolved",
        decision: "接受",
        acceptedItems: ["scope:src/extra.js"],
        openedAt: NOW,
        resolvedAt: NOW,
      },
    ],
  };
  const allowed = reviewScopeBlockers(accepted);
  assert.deepEqual(allowed.blockers, []);
  assert.equal(allowed.warnings.length, 1);
  assert.match(allowed.warnings[0], /scope:src\/extra\.js/);

  // Unrelated accepted items do not waive scope creep.
  const unrelated = {
    ...state,
    escalations: [{ ...accepted.escalations[0], acceptedItems: ["TC-001"] }],
  };
  assert.equal(reviewScopeBlockers(unrelated).blockers.length, 1);
});

test("resolveReviewScope (v2) includes build scripts, config and lockfiles as independent categories; excludes third-party/artifacts/evidence/docs", () => {
  const changed = [
    "src/app.js",
    "node_modules/a/index.js",
    "vendor/b.js",
    "third_party/c.js",
    "package.json",
    "package-lock.json",
    "dist/app.js",
    "tests/evidence/run.log",
    "tests/app.test.js",
    "docs/note.md",
    "scripts/build.sh",
    "build/build.ps1",
  ];
  const scope = resolveReviewScope({ stage: "code_review", changed });
  assert.deepEqual(scope.included, [
    "build/build.ps1",
    "package-lock.json",
    "package.json",
    "scripts/build.sh",
    "src/app.js",
  ]);
  assert.deepEqual(scope.includedKinds, {
    "build/build.ps1": "script",
    "package-lock.json": "lockfile",
    "package.json": "config",
    "scripts/build.sh": "script",
    "src/app.js": "source",
  });
  const byPath = new Map(scope.excluded.map((entry) => [entry.path, entry]));
  for (const file of [
    "node_modules/a/index.js",
    "vendor/b.js",
    "third_party/c.js",
    "dist/app.js",
    "tests/evidence/run.log",
    "tests/app.test.js",
    "docs/note.md",
  ]) {
    const entry = byPath.get(file);
    assert.ok(entry, `excluded entry for ${file}`);
    assert.ok(entry.category, `category for ${file}`);
    assert.ok(entry.reason.length > 0, `reason for ${file}`);
  }
  assert.equal(byPath.get("node_modules/a/index.js").category, "third_party");
  assert.equal(byPath.get("vendor/b.js").category, "third_party");
  assert.equal(byPath.get("third_party/c.js").category, "third_party");
  assert.equal(byPath.get("tests/app.test.js").category, "test");

  // Legacy requirements keep the old scope (product source only) but still get the excluded list.
  const legacy = resolveReviewScope({ stage: "code_review", changed, legacy: true });
  assert.deepEqual(legacy.included, ["src/app.js"]);
  assert.equal(legacy.excluded.find((entry) => entry.path === "package-lock.json").category, "lockfile");
  assert.equal(legacy.excluded.find((entry) => entry.path === "scripts/build.sh").category, "script");

  // test_code_review stays test-source only (plus test-kind config already classified as test).
  const testScope = resolveReviewScope({
    stage: "test_code_review",
    changed: ["tests/app.test.js", "tests/fixtures.json", "package.json", "src/app.js"],
  });
  assert.deepEqual(testScope.included, ["tests/app.test.js", "tests/fixtures.json"]);
});
