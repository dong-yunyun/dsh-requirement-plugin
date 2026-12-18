// OPT-12 (TODO 30): path-safety helpers (resolveInside/isInsideRoot/safeJoin) and their integration
// points (reconcile, store, smoke, docsync-style writes).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  PathError,
  isInsideRoot,
  resolveInside,
  safeJoin,
  toPosixRelative,
} from "../lib/paths.js";
import { reconciliationBlockers } from "../lib/reconcile.js";
import { smokeEvidenceIssues } from "../lib/smoke.js";
import { writeGenerated } from "../lib/store.js";
import { developmentState, NON_UI_SIMPLE_DESIGN } from "./gate-fixtures.mjs";

function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-path-safety-"));
}

test("resolveInside resolves legal relative paths (existing and missing) inside the root", () => {
  const root = makeDir();
  mkdirSync(path.join(root, "src"), { recursive: true });
  writeFileSync(path.join(root, "src", "app.js"), "export const ok = true;\n");

  const existing = resolveInside(root, "src/app.js");
  assert.equal(existing.absolute, path.join(root, "src", "app.js"));
  assert.equal(existing.relative, "src/app.js");

  const missing = resolveInside(root, "src/missing/new.js");
  assert.equal(missing.relative, "src/missing/new.js");
  assert.ok(missing.absolute.startsWith(root));
  assert.equal(isInsideRoot(root, "src/app.js"), true);
  assert.equal(isInsideRoot(root, "../outside"), false);
  assert.equal(safeJoin(root, "docs", "REQ-001").relative, "docs/REQ-001");
  assert.equal(toPosixRelative(root, path.join(root, "src", "app.js")), "src/app.js");
});

test("resolveInside rejects traversal, absolute, drive, UNC, NUL and empty candidates with ERR-SEC-001", () => {
  const root = makeDir();
  const cases = [
    ["../x", "traversal"],
    ["a/../../x", "traversal"],
    ["/etc/passwd", "absolute"],
    ["C:\\Windows\\System32\\x", "absolute"],
    ["\\\\server\\share\\x", "absolute"],
    ["a\0b", "nul"],
    ["", "invalid"],
  ];
  for (const [candidate, reason] of cases) {
    let error;
    try {
      resolveInside(root, candidate);
    } catch (caught) {
      error = caught;
    }
    assert.ok(error instanceof PathError, `expected PathError for ${JSON.stringify(candidate)}`);
    assert.equal(error.code, "ERR-SEC-001");
    assert.equal(error.reason, reason, `wrong reason for ${JSON.stringify(candidate)}`);
    assert.match(error.message, /ERR-SEC-001/);
  }
});

test("safeJoin rejects any non-single-segment piece (absolute, separator, .., NUL)", () => {
  const root = makeDir();
  for (const segment of ["..", ".", "a/b", "a\\b", "/abs", "C:\\x", "x\0y"]) {
    assert.throws(() => safeJoin(root, segment), (error) => error instanceof PathError && error.code === "ERR-SEC-001");
  }
  assert.equal(isInsideRoot(root, "/abs"), false);
});

test("resolveInside rejects a symlink that escapes the root (skipped when symlinks are unavailable)", (t) => {
  const root = makeDir();
  const outside = makeDir();
  writeFileSync(path.join(outside, "secret.txt"), "secret\n");
  const link = path.join(root, "link");
  try {
    symlinkSync(outside, link, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    t.diagnostic(`symlink creation not permitted here: ${error.message}`);
    return;
  }
  let caught;
  try {
    resolveInside(root, "link/secret.txt");
  } catch (error) {
    caught = error;
  }
  assert.ok(caught instanceof PathError);
  assert.equal(caught.code, "ERR-SEC-001");
  assert.equal(caught.reason, "symlink-escape");
  // A legitimate path inside the root still resolves.
  assert.equal(isInsideRoot(root, "normal/file.txt"), true);
});

test("reconcile rejects a design-declared file that is a symlink escaping the code directory", (t) => {
  const design = NON_UI_SIMPLE_DESIGN.replaceAll("src/core.js", "src/link.js");
  const { state } = developmentState({ mode: "simple", simpleDesign: design });
  const outside = path.join(makeDir(), "outside.js");
  writeFileSync(outside, "export const escaped = true;\n", "utf8");
  const linkPath = path.join(state.codeDir, "src", "link.js");
  try {
    symlinkSync(outside, linkPath, "file");
  } catch (error) {
    t.diagnostic(`file symlink creation not permitted here: ${error.message}`);
    return;
  }
  const result = reconciliationBlockers(state);
  assert.ok(
    (result.issues ?? []).some((item) => item.code === "ERR-SEC-001"),
    JSON.stringify(result.issues),
  );
  assert.ok(result.blockers.some((item) => item.includes("ERR-SEC-001")));
});

test("smoke rejects an evidence log outside the requirement directory with ERR-SEC-001", () => {
  const uiDesign = NON_UI_SIMPLE_DESIGN.replace("信息：界面类需求：否。", "界面类需求：是");
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: uiDesign,
    smoke: {
      log: [
        "SMOKE_HTTP_OK url=/ status=200 mime=text/html",
        "SMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=10",
        "SMOKE_ASSETS_OK count=1",
      ].join("\n"),
      exitCode: 0,
    },
  });
  const smokeEvidence = state.evidence.find((item) => item.kind === "smoke");
  assert.ok(smokeEvidence, "fixture must carry a smoke evidence");
  const outsideLog = path.join(makeDir(), "smoke.log");
  writeFileSync(outsideLog, "SMOKE_HTTP_OK url=/ status=200 mime=text/html\n", "utf8");
  smokeEvidence.logPath = outsideLog;
  const issues = smokeEvidenceIssues(state);
  assert.ok(
    issues.some((item) => item.code === "ERR-SEC-001"),
    JSON.stringify(issues.map((item) => item.code)),
  );
});

test("store writeGenerated rejects path escapes from the requirement directory", () => {
  const { state } = developmentState();
  assert.throws(
    () => writeGenerated(state.controlDir, state.id, "../escape.md", "x"),
    (error) => error instanceof PathError && error.code === "ERR-SEC-001",
  );
  assert.throws(
    () => writeGenerated(state.controlDir, state.id, "/abs.md", "x"),
    (error) => error instanceof PathError && error.code === "ERR-SEC-001",
  );
  // Nested relative names remain usable (review records live under reviews/).
  const nested = writeGenerated(state.controlDir, state.id, "reviews/r1.md", "ok");
  assert.equal(existsSync(nested), true);
});
