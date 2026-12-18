// TODO #10 / IMP-0045: the shared deliverable classifier and git workspace initialization must
// keep the repository-root build/ script directory in version control while nested */build/ output
// and dependency/toolchain caches stay local and ignored.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  DELIVERABLE_IGNORE_PATTERNS,
  classifyDeliverable,
  isForbiddenDeliverable,
} from "../lib/deliverables.js";
import { ensureGitWorkspace, git as runGit, isWorkingTreeClean } from "../lib/git.js";

test("deliverables classifier tracks root build scripts but keeps nested build output and caches forbidden", () => {
  for (const file of ["build/build.ps1", "build/clean.sh", "build/build.mjs"]) {
    const result = classifyDeliverable(file);
    assert.equal(result.allowed, true, `${file} must be allowed`);
    assert.equal(result.kind, "script", `${file} kind`);
    assert.equal(isForbiddenDeliverable(file), false);
  }
  // Root build/ only allows whitelisted build/clean scripts; generated artifacts stay forbidden (E6).
  for (const [file, expectedRule] of [
    ["build/bundle.js", "output.build-generated"],
    ["build/assets.json", "output.build-generated"],
    ["build/index.html", "output.build-generated"],
    ["build/nested/output.js", "output.build-generated"],
  ]) {
    const result = classifyDeliverable(file);
    assert.equal(result.allowed, false, `${file} must be rejected`);
    assert.equal(result.category, "output", `${file} category`);
    assert.equal(result.rule, expectedRule, `${file} rule`);
    assert.equal(isForbiddenDeliverable(file), true);
  }
  const lock = classifyDeliverable("package-lock.json");
  assert.equal(lock.allowed, true);
  assert.equal(lock.kind, "lockfile");
  const pin = classifyDeliverable(".nvmrc");
  assert.equal(pin.allowed, true);

  for (const [file, category] of [
    ["packages/web/build/main.js", "output"],
    ["web/build/bundle.js", "output"],
    ["dist/app.js", "output"],
    ["node_modules/pkg/index.js", "process"],
    ["packages/a/node_modules/b/index.js", "process"],
    [".toolchain/bin/rustc", "process"],
    [".venv/lib/site.py", "process"],
    [".rust/bin/rustc", "process"],
  ]) {
    const result = classifyDeliverable(file);
    assert.equal(result.allowed, false, `${file} must be forbidden`);
    assert.equal(result.category, category, `${file} category`);
  }

  assert.ok(DELIVERABLE_IGNORE_PATTERNS.includes("*/**/build/"));
  assert.ok(!DELIVERABLE_IGNORE_PATTERNS.includes("build/"));
  assert.ok(DELIVERABLE_IGNORE_PATTERNS.includes("/.toolchain/"));
  assert.ok(DELIVERABLE_IGNORE_PATTERNS.includes(".venv/"));
});

test("workspace initialization commits root build scripts and lock/version files, leaves caches local", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-req-build-toolchain-"));
  const write = (relative, content = "x\n") => {
    const full = path.join(dir, ...relative.split("/"));
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  };
  const trackedExpected = {
    "src/app.js": "export const app = 1;\n",
    "build/build.ps1": "Write-Host build\n",
    "build/clean.ps1": "Remove-Item cache\n",
    "package-lock.json": "{}\n",
    ".nvmrc": "24\n",
    "README.md": "# demo\n",
  };
  const localOnly = [
    "node_modules/pkg/index.js",
    ".toolchain/bin/rustc",
    ".venv/lib/site.py",
    "packages/web/build/main.js",
    "dist/app.js",
  ];
  for (const [relative, content] of Object.entries(trackedExpected)) write(relative, content);
  for (const relative of localOnly) write(relative);

  const info = ensureGitWorkspace(dir);
  assert.equal(info.initialized, true);
  const files = runGit(dir, ["ls-files"]).stdout.split("\n").filter(Boolean);
  for (const relative of Object.keys(trackedExpected)) {
    assert.ok(files.includes(relative), `${relative} must be committed in the baseline`);
  }
  for (const relative of localOnly) {
    assert.ok(!files.includes(relative), `${relative} must stay out of the index`);
    assert.ok(existsSync(path.join(dir, ...relative.split("/"))), `${relative} stays on disk`);
  }
  assert.equal(isWorkingTreeClean(dir), true, "local caches do not dirty the worktree");

  // .git/info/exclude ignores nested build output and toolchain caches, but not root build scripts.
  const excluded = execFileSync("git", ["check-ignore", "-v", "packages/web/build/main.js"], {
    cwd: dir,
    encoding: "utf8",
  });
  assert.match(excluded, /\*\/\*\*\/build\//, `nested build output must be ignored: ${excluded}`);
  const cacheIgnored = execFileSync("git", ["check-ignore", "-v", "node_modules/pkg/index.js"], {
    cwd: dir,
    encoding: "utf8",
  });
  assert.match(cacheIgnored, /node_modules\//);
  const scriptCheck = runGit(dir, ["check-ignore", "-v", "build/build.ps1"], true);
  assert.equal(scriptCheck.code, 1, `root build scripts must not be ignored: ${scriptCheck.stdout}`);
});
