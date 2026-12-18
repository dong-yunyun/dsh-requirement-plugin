// TODO 60 (I4): post-review change detection — stale review blockers.
import test from "node:test";
import assert from "node:assert/strict";

import { assessReviewStaleness, staleReviewBlockers } from "../lib/review-staleness.js";
import { reviewScopeHash } from "../lib/review-scope.js";
import { developmentState, writeRepoFile, git as runGit, NON_UI_SIMPLE_DESIGN } from "./gate-fixtures.mjs";

const NOW = new Date().toISOString();

function approvedReview(stage, scopeHash, submittedAt = NOW) {
  return {
    stage,
    artifactHash: "artifact-hash",
    findings: [],
    observations: [],
    updatedAt: submittedAt,
    submissions: [
      {
        reviewer: stage === "code_review" ? "req-code-reviewer" : "req-code-reviewer",
        decision: "approved",
        summary: "approved",
        submittedAt,
        artifactHash: "artifact-hash",
        scopeHash,
        findingIds: [],
        checklist: [],
      },
    ],
  };
}

test("approval whose scope hash no longer matches after a source change blocks with ERR-REV-040/041", () => {
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: NON_UI_SIMPLE_DESIGN,
    featureFiles: { "src/core.js": "export const a = 1;\n" },
  });
  state.reviews = [approvedReview("code_review", "old-scope-hash")];
  state.stage = "testing";
  // Change product source and commit it after the approval.
  writeRepoFile(state.codeDir, "src/core.js", "export const a = 2;\n");
  runGit(state.codeDir, "add", "src/core.js");
  runGit(state.codeDir, "commit", "-m", "change source after approval");

  const assessments = assessReviewStaleness(state);
  const codeReview = assessments.find((item) => item.source === "code_review");
  assert.ok(codeReview && codeReview.changed, "scope hash drift must be detected");
  assert.notEqual(codeReview.classification, "none");
  assert.notEqual(codeReview.classification, "docs-only");
  const blockers = staleReviewBlockers(state, "testing");
  assert.ok(
    blockers.some((blocker) => blocker.code === "ERR-REV-040" || blocker.code === "ERR-REV-041"),
    JSON.stringify(blockers),
  );
});

test("docs-only changes after approval are classified none/docs-only and never block", () => {
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: NON_UI_SIMPLE_DESIGN,
    featureFiles: { "src/core.js": "export const a = 1;\n" },
  });
  state.reviews = [approvedReview("code_review", reviewScopeHash(state, "code_review"))];
  state.stage = "testing";
  writeRepoFile(state.codeDir, "README.md", "# changed docs\n");
  runGit(state.codeDir, "add", "README.md");
  runGit(state.codeDir, "commit", "-m", "docs only");
  const assessments = assessReviewStaleness(state).filter((item) => item.source === "code_review");
  if (assessments.length > 0 && assessments[0].changed) {
    assert.ok(
      assessments[0].classification === "docs-only" || assessments[0].classification === "none",
      `expected docs-only/none, got ${assessments[0].classification}`,
    );
    assert.equal(assessments[0].requiredReview, "none");
  }
  const blockers = staleReviewBlockers(state, "testing");
  assert.ok(
    !blockers.some((blocker) => /ERR-REV-040|ERR-REV-041/.test(blocker.code)),
    `docs-only change must not require re-review: ${JSON.stringify(blockers)}`,
  );
});

test("assertion deletion/weakening after test_code_review approval requires full re-review", () => {
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: NON_UI_SIMPLE_DESIGN,
    baseFiles: { "test/app.test.js": "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('x', () => { assert.equal(1, 1); expect(true).toBe(true); });\n" },
  });
  state.stage = "testing";
  state.reviews = [approvedReview("test_code_review", "old-test-scope-hash")];
  writeRepoFile(
    state.codeDir,
    "test/app.test.js",
    "import test from 'node:test';\ntest('x', () => { });\n",
  );
  runGit(state.codeDir, "add", "test/app.test.js");
  runGit(state.codeDir, "commit", "-m", "weaken test");
  const assessments = assessReviewStaleness(state).filter((item) => item.source === "test_code_review");
  assert.ok(assessments.length > 0, "test_code_review approval must be assessed");
  assert.equal(assessments[0].classification, "full-re-review-required");
  assert.equal(assessments[0].requiredReview, "full");
  assert.ok(assessments[0].reasons.some((reason) => /断言|测试/.test(reason)));
});

test("no drift means no blockers", () => {
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: NON_UI_SIMPLE_DESIGN,
    featureFiles: { "src/core.js": "export const a = 1;\n" },
  });
  // Compute the current scope hash and approve against it.
  state.reviews = [approvedReview("code_review", reviewScopeHash(state, "code_review"))];
  state.stage = "testing";
  assert.deepEqual(staleReviewBlockers(state, "testing"), []);
});
