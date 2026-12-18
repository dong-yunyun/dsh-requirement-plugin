// TODO 91 (§3.6): change classification, behavior/test/doc fingerprints and slot-aware evidence.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";

import {
  CHANGE_CLASS_VERSION,
  changeClassRulesDigest,
  classifyChangePath,
  classifyChangeRecord,
  classifyChangeSet,
} from "../lib/change-class.js";
import {
  computeChangeFingerprints,
  changedFilesByClass,
} from "../lib/change-fingerprint.js";
import {
  evidenceFreshForSlot,
  slotDependencies,
  slotEvidenceBlockers,
  slotOfEvidenceKind,
  slotContextForState,
} from "../lib/slot-matrix.js";
import { codeFingerprint } from "../lib/git.js";
import { canAdvance } from "../lib/gates.js";
import { saveState } from "../lib/store.js";
import { developmentState, makeRepo, writeRepoFile } from "./gate-fixtures.mjs";
import { v2State } from "./structured-fixtures.mjs";

const cls = (file, options) => classifyChangePath(file, options).changeClass;

test("classification rules: behavior/test/doc/artifact by position, unknown falls back to behavior", () => {
  // behavior: product source, runtime assets/templates/markdown, build scripts/config/lockfiles
  for (const file of [
    "src/core.ts",
    "src/template.md",
    "public/app.css",
    "templates/page.html",
    "lib/x.js",
    "build/build.ps1",
    "scripts/gen.mjs",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "rust-toolchain.toml",
    ".nvmrc",
    "vite.config.ts",
    "Makefile",
    "unknown.xyz",
    "config/unknown.data",
  ]) {
    assert.equal(cls(file), "behavior", file);
  }
  // test: test sources/fixtures/config
  for (const file of [
    "tests/foo.test.mjs",
    "test/helper.js",
    "__tests__/x.js",
    "src/foo.spec.ts",
    "jest.config.js",
    "pytest.ini",
    "conftest.py",
    "__snapshots__/x.snap",
  ]) {
    assert.equal(cls(file), "test", file);
  }
  // doc: README/AGENTS/docs/guides/.github/metadata/standalone markdown
  for (const file of [
    "README.md",
    "AGENTS.md",
    "CHANGELOG.md",
    "docs/guide.md",
    "guides/how-to.md",
    ".github/workflows/ci.yml",
    ".gitignore",
    "notes.md",
  ]) {
    assert.equal(cls(file), "doc", file);
  }
  // artifact: forbidden process/result deliverables never enter a fingerprint
  for (const file of [
    "tests/evidence/run.log",
    "docs/REQ-20260101-001/clarification.md",
    "node_modules/pkg/index.js",
    ".requirements/REQ-20260101-001/state.json",
    "dist/app.js",
  ]) {
    assert.equal(cls(file), "artifact", file);
  }
});

test("anti-bypass: operator runtimePaths upgrade and human behavior-upgrade work; doc downgrade is rejected", () => {
  assert.equal(cls("docs/runtime.json"), "doc");
  assert.equal(cls("docs/runtime.json", { runtimePaths: ["docs/runtime.json"] }), "behavior");
  assert.equal(cls("notes.md", { runtimePaths: ["notes.md"] }), "behavior");
  const set = classifyChangeSet(["docs/a.md", "src/a.ts"], {
    acceptedItems: ["change-class:behavior:docs/a.md", "change-class:doc:src/a.ts"],
  });
  assert.ok(set.behavior.includes("docs/a.md"));
  assert.ok(set.behavior.includes("src/a.ts"), "change-class:doc must never demote source");
  assert.equal(set.rejectedDowngrades.length, 1);
  assert.equal(set.rejectedDowngrades[0].path, "src/a.ts");
  assert.equal(set.upgradedByHuman.length, 1);
});

test("conservative special cases: deletion/symlink are behavior; rename takes the higher class", () => {
  assert.equal(classifyChangeRecord({ path: "README.md", status: "D" }).changeClass, "behavior");
  assert.equal(classifyChangeRecord({ path: "src/core.ts", status: "M", symlink: true }).changeClass, "behavior");
  assert.equal(
    classifyChangeRecord({ path: "docs/renamed.md", status: "R100", oldPath: "src/x.ts" }).changeClass,
    "behavior",
  );
  assert.equal(
    classifyChangeRecord({ path: "docs/renamed.md", status: "R100", oldPath: "README.md" }).changeClass,
    "doc",
  );
  assert.equal(
    classifyChangeRecord({ path: "tests/renamed.test.js", status: "R100", oldPath: "src/x.ts" }).changeClass,
    "behavior",
  );
});

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

test("three fingerprints: doc-only change keeps behavior/test; test-only changes test; source changes behavior", () => {
  const { dir, baseCommit } = makeRepo(
    { "src/core.js": "export function core() {\n  return 1;\n}\n", "README.md": "# fixture\n" },
    { "src/core.js": "export function core() {\n  return 2;\n}\n" },
  );
  writeRepoFile(dir, "README.md", "# fixture v2\n");
  git(dir, "add", "README.md");
  git(dir, "commit", "-m", "docs: readme");
  const afterDoc = computeChangeFingerprints(dir, baseCommit);
  writeRepoFile(dir, "tests/core.test.js", "export const t = 1;\n");
  git(dir, "add", "tests/core.test.js");
  git(dir, "commit", "-m", "test: add test");
  const afterTest = computeChangeFingerprints(dir, baseCommit);
  assert.equal(afterTest.behavior, afterDoc.behavior, "test-only change keeps behavior");
  assert.notEqual(afterTest.test, afterDoc.test, "test-only change moves test fingerprint");
  assert.equal(afterTest.doc, afterDoc.doc, "test-only change keeps doc");
  writeRepoFile(dir, "src/core.js", "export function core() {\n  return 3;\n}\n");
  git(dir, "add", "src/core.js");
  git(dir, "commit", "-m", "feat: source");
  const afterSrc = computeChangeFingerprints(dir, baseCommit);
  assert.notEqual(afterSrc.behavior, afterTest.behavior);
  assert.equal(afterSrc.test, afterTest.test, "source change does not move the test fingerprint");
  assert.equal(afterSrc.doc, afterTest.doc);
  assert.equal(afterSrc.rulesDigest, changeClassRulesDigest());
  assert.equal(afterSrc.classifierVersion, CHANGE_CLASS_VERSION);

  // Working tree (uncommitted) changes are included too.
  writeRepoFile(dir, "README.md", "# dirty readme\n");
  const dirty = computeChangeFingerprints(dir, baseCommit);
  assert.equal(dirty.behavior, afterSrc.behavior);
  assert.notEqual(dirty.doc, afterSrc.doc);
  const byClass = changedFilesByClass(dir, baseCommit);
  assert.ok(byClass.doc.includes("README.md"));
  assert.ok(byClass.test.includes("tests/core.test.js"));
  assert.ok(byClass.behavior.includes("src/core.js"));
});

test("slot matrix dependencies and slot freshness", () => {
  assert.deepEqual(slotDependencies("build"), ["behavior"]);
  assert.deepEqual(slotDependencies("unit"), ["behavior", "test"]);
  assert.deepEqual(slotDependencies("functional"), ["behavior", "test"]);
  assert.deepEqual(slotDependencies("smoke"), ["behavior"]);
  assert.deepEqual(slotDependencies("nfr"), ["behavior", "test"]);
  assert.deepEqual(slotDependencies("targeted"), ["behavior", "test"]);
  assert.equal(slotOfEvidenceKind("test", "global"), "functional");
  assert.equal(slotOfEvidenceKind("targeted", "targeted"), "targeted");

  const current = { behavior: "b2", test: "t2", doc: "d2", rulesDigest: "r1", classifierVersion: "1" };
  const ctx = { mode: "slots", current, codeFingerprint: "legacy-fp" };
  const buildEvidence = {
    kind: "build",
    exitCode: 0,
    baseline: false,
    fingerprint: "legacy-fp",
    fingerprints: { behavior: "b2", test: "t1", doc: "d0", rulesDigest: "r1" },
  };
  assert.equal(evidenceFreshForSlot(buildEvidence, "build", ctx).fresh, true, "build only depends on behavior");
  assert.equal(evidenceFreshForSlot(buildEvidence, "unit", ctx).fresh, false, "unit also depends on test");
  const smokeEvidence = {
    kind: "smoke",
    exitCode: 0,
    baseline: false,
    fingerprint: "legacy-fp",
    fingerprints: { behavior: "b2", test: "t1", doc: "d0", rulesDigest: "r1" },
  };
  assert.equal(evidenceFreshForSlot(smokeEvidence, "smoke", ctx).fresh, true);
  const rulesChanged = {
    ...buildEvidence,
    fingerprints: { ...buildEvidence.fingerprints, rulesDigest: "old" },
  };
  const stale = evidenceFreshForSlot(rulesChanged, "build", ctx);
  assert.equal(stale.fresh, false);
  assert.ok(stale.reasons.some((reason) => reason.includes("ERR-CHG-001")));

  // Legacy mode compares the old whole-repository fingerprint.
  const legacyCtx = { mode: "legacy", current: { behavior: "", test: "", doc: "", rulesDigest: "", classifierVersion: "" }, codeFingerprint: "fp1" };
  assert.equal(
    evidenceFreshForSlot({ ...buildEvidence, fingerprint: "fp1", fingerprints: undefined }, "build", legacyCtx).fresh,
    true,
  );
  assert.equal(evidenceFreshForSlot({ ...buildEvidence, fingerprint: "fp0", fingerprints: undefined }, "build", legacyCtx).fresh, false);
  // Legacy-format evidence inside a slots-mode requirement falls back to legacy fingerprint compare.
  const fallback = evidenceFreshForSlot({ ...buildEvidence, fingerprint: "legacy-fp", fingerprints: undefined }, "build", ctx);
  assert.equal(fallback.fresh, true);
  assert.equal(fallback.missingFingerprints, true);
});

test("gate integration: a doc-only commit does not invalidate build/unit/functional evidence in slots mode", () => {
  const fixture = developmentState({
    mode: "simple",
    overrides: { ...v2State(), workflowVersion: 2, changeFingerprintMode: "slots" },
  });
  const { dir, baseCommit, state } = fixture;
  // Attach slot fingerprints to the fixture evidence (as req_verify does in slots mode).
  const fp = computeChangeFingerprints(dir, baseCommit);
  for (const item of state.evidence) {
    item.slot = slotOfEvidenceKind(item.kind, item.scope);
    item.fingerprints = {
      behavior: fp.behavior,
      test: fp.test,
      doc: fp.doc,
      rulesDigest: fp.rulesDigest,
    };
    item.changeClassVersion = fp.classifierVersion;
  }
  saveState(state);
  assert.equal(canAdvance(state).ok, true, "fixture baseline passes");

  // Commit a docs-only change: behavior/test fingerprints unchanged, evidence stays valid.
  writeRepoFile(dir, "README.md", "# fixture updated docs\n");
  git(dir, "add", "README.md");
  git(dir, "commit", "-m", "docs: update readme");
  const afterDoc = canAdvance(state);
  assert.equal(afterDoc.ok, true, afterDoc.blockers.join(" | "));

  // Commit a test-only change: build stays fresh, unit/functional become stale.
  writeRepoFile(dir, "tests/extra.test.js", "export const t = 1;\n");
  git(dir, "add", "tests/extra.test.js");
  git(dir, "commit", "-m", "test: add test");
  const blockers = slotEvidenceBlockers(state, ["build", "unit", "functional"], {});
  assert.ok(blockers.blockers.some((item) => item.includes("unit")));
  assert.ok(blockers.blockers.some((item) => item.includes("functional")));
  assert.equal(blockers.blockers.some((item) => item.includes("build")), false, "build does not depend on test");
  assert.equal(
    slotEvidenceBlockers(state, ["build"], {}).blockers.length,
    0,
    "build evidence stays current after a test-only change",
  );
});

test("smoke gate uses the behavior slot: doc/test changes keep smoke evidence valid", () => {
  const fixture = developmentState({ mode: "simple", overrides: { ...v2State(), workflowVersion: 2, changeFingerprintMode: "slots" } });
  const { dir, baseCommit, state } = fixture;
  const fp = computeChangeFingerprints(dir, baseCommit);
  state.evidence.push({
    id: "EV-010",
    kind: "smoke",
    command: "node smoke.mjs",
    exitCode: 0,
    durationMs: 1,
    at: new Date().toISOString(),
    logPath: path.join(state.controlDir, ".requirements", state.id, "evidence", "smoke.log"),
    logHash: "0",
    fingerprint: codeFingerprint(dir, baseCommit),
    baseline: false,
    summary: "smoke",
    slot: "smoke",
    fingerprints: { behavior: fp.behavior, test: fp.test, doc: fp.doc, rulesDigest: fp.rulesDigest },
  });
  const ctx = slotContextForState(state);
  assert.equal(
    evidenceFreshForSlot(state.evidence.at(-1), "smoke", ctx).fresh,
    true,
  );
  writeRepoFile(dir, "README.md", "# docs\n");
  git(dir, "add", "README.md");
  git(dir, "commit", "-m", "docs: readme");
  const ctx2 = slotContextForState({ ...state, baseCommit });
  assert.equal(
    evidenceFreshForSlot(state.evidence.at(-1), "smoke", ctx2).fresh,
    true,
    "doc change must not invalidate smoke",
  );
  writeRepoFile(dir, "src/core.js", "export function core() {\n  return 9;\n}\n");
  git(dir, "add", "src/core.js");
  git(dir, "commit", "-m", "feat: src");
  const ctx3 = slotContextForState({ ...state, baseCommit });
  assert.equal(
    evidenceFreshForSlot(state.evidence.at(-1), "smoke", ctx3).fresh,
    false,
    "source change invalidates smoke",
  );
});
