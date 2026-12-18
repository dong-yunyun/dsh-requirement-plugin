// TODO 90b: design file-list shorthand/directory column/dir:/glob: + strict rawPath safety model.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  expandGlob,
  extractPathTokens,
  parsePathCell,
  validateDeclaredPath,
} from "../lib/design-paths.js";
import { buildDesignRegistry } from "../lib/design-registry.js";
import { reconciliationBlockers } from "../lib/reconcile.js";
import { developmentState, NON_UI_SIMPLE_DESIGN } from "./gate-fixtures.mjs";

function tempDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("one cell can list multiple paths with Chinese/English separators and backtick spaces", () => {
  const parsed = parsePathCell("src/ui/a.css、src/ui/b.css; `src/my ui/c.css`", { mode: "enforced" });
  assert.deepEqual(
    parsed.entries.filter((entry) => entry.kind === "file").map((entry) => entry.path),
    ["src/ui/a.css", "src/ui/b.css", "src/my ui/c.css"],
  );
  assert.equal(parsed.issues.filter((item) => item.severity === "error").length, 0);
  assert.deepEqual(extractPathTokens("src/ui/a.css、src/ui/b.css", { mode: "legacy" }), [
    "src/ui/a.css",
    "src/ui/b.css",
  ]);
});

test("same-directory shorthand resolves against the single directory prefix", () => {
  const parsed = parsePathCell("src/ui/a.css, b.css", { mode: "enforced" });
  assert.deepEqual(
    parsed.entries.filter((entry) => entry.kind === "file").map((entry) => ({
      raw: entry.rawPath,
      path: entry.path,
      resolvedFrom: entry.resolvedFrom,
    })),
    [
      { raw: "src/ui/a.css", path: "src/ui/a.css", resolvedFrom: "explicit" },
      { raw: "b.css", path: "src/ui/b.css", resolvedFrom: "shorthand" },
    ],
  );
  assert.equal(parsed.issues.filter((item) => item.severity === "error").length, 0);
  const dot = parsePathCell("src/ui/a.css, ./b.css", { mode: "enforced" });
  assert.deepEqual(
    dot.entries.filter((e) => e.kind === "file").map((e) => e.path),
    ["src/ui/a.css", "src/ui/b.css"],
  );
});

test("directory column provides an explicit base directory and registers the directory", () => {
  const parsed = parsePathCell("a.css, b.css", { directory: "src/ui", mode: "enforced" });
  assert.deepEqual(
    parsed.entries.filter((entry) => entry.kind === "file").map((entry) => entry.path),
    ["src/ui/a.css", "src/ui/b.css"],
  );
  assert.ok(parsed.entries.some((entry) => entry.kind === "dir" && entry.path === "src/ui"));
  assert.equal(parsed.issues.filter((item) => item.severity === "error").length, 0);
  const badDir = parsePathCell("a.css", { directory: "../outside", mode: "enforced" });
  assert.ok(badDir.issues.some((item) => item.code === "ERR-DES-006" && item.message.includes("../outside")));
});

test("multiple distinct directory prefixes followed by a bare token is ambiguous (ERR-PROTO-020 + full-path example)", () => {
  const parsed = parsePathCell("src/ui/a.css, src/api/b.ts, c.ts", { mode: "enforced" });
  const issue = parsed.issues.find((item) => item.code === "ERR-PROTO-020");
  assert.ok(issue, JSON.stringify(parsed.issues.map((i) => i.code)));
  assert.equal(issue.rule, "filelist.shorthand.base");
  assert.match(issue.fixExample, /src\/(ui|api)\/c\.ts/);
  assert.match(issue.message, /c\.ts/);
  assert.ok(
    !parsed.entries.some((entry) => entry.rawPath === "c.ts" && entry.path !== undefined),
    "ambiguous bare token must not be guessed",
  );
});

test("dir: and trailing-slash directory entries, glob: expansion/no-match, bare * is a placeholder", () => {
  const dir = parsePathCell("dir:src/ui/", { mode: "enforced" });
  assert.equal(dir.entries[0].kind, "dir");
  assert.equal(dir.entries[0].path, "src/ui");
  const trailing = parsePathCell("src/ui/", { mode: "enforced" });
  assert.equal(trailing.entries[0].kind, "dir");
  assert.equal(trailing.entries[0].path, "src/ui");

  const cwd = tempDir("dsh-glob-");
  mkdirSync(path.join(cwd, "src", "ui"), { recursive: true });
  writeFileSync(path.join(cwd, "src", "ui", "a.css"), "body{}", "utf8");
  writeFileSync(path.join(cwd, "src", "ui", "b.css"), "body{}", "utf8");
  const globbed = parsePathCell("glob:src/ui/*.css", { mode: "enforced", cwd });
  assert.equal(globbed.issues.filter((item) => item.severity === "error").length, 0);
  assert.deepEqual(globbed.entries[0].matches, ["src/ui/a.css", "src/ui/b.css"]);
  assert.deepEqual(expandGlob(cwd, "src/ui/*.css"), ["src/ui/a.css", "src/ui/b.css"]);

  const noMatch = parsePathCell("glob:src/ui/__none__/*.css", { mode: "enforced", cwd });
  const issue = noMatch.issues.find((item) => item.code === "ERR-PROTO-021");
  assert.ok(issue, JSON.stringify(noMatch.issues.map((i) => [i.code, i.rule])));
  assert.equal(issue.rule, "filelist.glob.match");

  const star = parsePathCell("*.css", { mode: "enforced" });
  assert.ok(star.issues.some((item) => item.code === "ERR-DES-006" && item.rule === "filelist.placeholder"));
  assert.equal(star.entries.filter((entry) => entry.path).length, 0);
});

test("no-extension, dotfile and long-extension paths are valid; placeholders are explicit", () => {
  const parsed = parsePathCell("Dockerfile, .nvmrc, Makefile, .env.example, x.configuration", {
    mode: "enforced",
  });
  assert.equal(parsed.issues.filter((item) => item.severity === "error").length, 0);
  assert.deepEqual(
    parsed.entries.map((entry) => entry.path),
    ["Dockerfile", ".nvmrc", "Makefile", ".env.example", "x.configuration"],
  );
  for (const placeholder of ["src/...", "<path>", "..."]) {
    const enforced = parsePathCell(placeholder, { mode: "enforced" });
    assert.ok(
      enforced.issues.some((item) => item.code === "ERR-DES-006" && item.severity === "error"),
      placeholder,
    );
    const legacy = parsePathCell(placeholder, { mode: "legacy" });
    assert.ok(legacy.issues.some((item) => item.severity === "warning"), `${placeholder} legacy warning`);
    assert.equal(extractPathTokens(placeholder, { mode: "legacy" }).length, 0);
  }
});

test("absolute/drive/UNC/URL/dotdot paths are never cleaned or truncated and report rawPath", () => {
  for (const raw of ["../x.ts", "a/../b.ts", "/etc/foo.ts", "C:\\x\\y.ts", "https://x/a.css", "\\\\host\\share\\a.ts"]) {
    const parsed = parsePathCell(raw, { mode: "enforced" });
    const issue = parsed.issues.find((item) => item.code === "ERR-DES-006");
    assert.ok(issue, `${raw} must be rejected`);
    assert.ok(issue.message.includes(raw), `${raw} rawPath is preserved in message: ${issue.message}`);
    assert.equal(issue.received, raw);
    assert.equal(parsed.entries.filter((entry) => entry.path !== undefined).length, 0);
    assert.deepEqual(extractPathTokens(raw, { mode: "legacy" }), [], `${raw} is not extracted as a valid path`);
    const direct = validateDeclaredPath(raw, { mode: "enforced" });
    assert.equal(direct.ok, false);
    assert.ok(direct.issues[0].message.includes(raw));
  }
});

test("design registry uses shorthand/directory column and reconcile handles files, dirs, globs and empty lists", () => {
  const design = NON_UI_SIMPLE_DESIGN.replace(
    "| MOD-001 | src/core.js | 核心计算 | core() |",
    "| MOD-001 | src/ui/a.css, b.css | 核心计算 | core() |",
  );
  const registry = buildDesignRegistry({
    mode: "simple",
    simpleDesignMarkdown: design,
    sectionMode: "enforced",
  });
  assert.deepEqual(
    registry.files.filter((entry) => entry.kind === "file").map((entry) => entry.path).sort(),
    ["src/ui/a.css", "src/ui/b.css"],
  );

  const { state } = developmentState({
    mode: "simple",
    overrides: { workflowVersion: 2 },
    simpleDesign: design,
    featureFiles: { "src/ui/a.css": "body{}", "src/ui/b.css": "body{}" },
  });
  const result = reconciliationBlockers(state);
  assert.equal(
    result.blockers.some((item) => item.includes("b.css") && item.includes("缺失")),
    false,
    result.blockers.join(" | "),
  );

  // glob: no match blocks with ERR-PROTO-021; directory entries check non-empty directories.
  const globDesign = NON_UI_SIMPLE_DESIGN.replace(
    "| MOD-001 | src/core.js | 核心计算 | core() |",
    "| MOD-001 | glob:src/ui/*.css | 核心计算 | core() |",
  );
  const globState = developmentState({
    mode: "simple",
    overrides: { workflowVersion: 2 },
    simpleDesign: globDesign,
    featureFiles: { "src/ui/a.css": "body{}" },
  }).state;
  assert.equal(
    reconciliationBlockers(globState).blockers.some((item) => item.includes("glob:")),
    false,
    reconciliationBlockers(globState).blockers.join(" | "),
  );
  const emptyGlobState = developmentState({
    mode: "simple",
    overrides: { workflowVersion: 2 },
    simpleDesign: globDesign,
    featureFiles: { "src/other.txt": "x" },
  }).state;
  assert.ok(
    (reconciliationBlockers(emptyGlobState).issues ?? []).some((item) => item.code === "ERR-PROTO-021"),
    JSON.stringify(reconciliationBlockers(emptyGlobState).blockers),
  );

  // declared list with zero valid paths and no 不适用 statement -> ERR-IMPL-001 (+ raw path error).
  const placeholderDesign = NON_UI_SIMPLE_DESIGN.replace(
    "| MOD-001 | src/core.js | 核心计算 | core() |",
    "| MOD-001 | src/... | 核心计算 | core() |",
  );
  const placeholderState = developmentState({
    mode: "simple",
    overrides: { workflowVersion: 2 },
    simpleDesign: placeholderDesign,
  }).state;
  const placeholderBlockers = reconciliationBlockers(placeholderState);
  assert.ok(
    (placeholderBlockers.issues ?? []).some((item) => item.code === "ERR-IMPL-001"),
    JSON.stringify(placeholderBlockers.blockers),
  );
  assert.ok(
    (placeholderBlockers.issues ?? []).some((item) => item.code === "ERR-DES-006"),
    JSON.stringify(placeholderBlockers.blockers),
  );
});
