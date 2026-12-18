// OPT-04 / F10: check-clean-worktree.mjs must catch untracked and staged files, not only git diff.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeRepo } from "./gate-fixtures.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts", "check-clean-worktree.mjs");

function run(dir) {
  return spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: "utf8" });
}

test("clean repo exits 0; untracked generated files exit 1 and are printed", () => {
  const { dir } = makeRepo({ ".gitignore": "node_modules/\n", "src/app.js": "export const x = 1;\n" });
  const clean = run(dir);
  assert.equal(clean.status, 0, clean.stderr);

  const untracked = path.join(dir, "build", "generated.js");
  mkdirSync(path.dirname(untracked), { recursive: true });
  writeFileSync(untracked, "export const generated = true;\n");
  const dirty = run(dir);
  assert.equal(dirty.status, 1, "untracked files must fail the clean-worktree check");
  assert.match(dirty.stdout + dirty.stderr, /build[\\/]generated\.js/);
  assert.match(dirty.stderr, /工作区不干净/);
  // The check is read-only: the untracked file is still there.
  const status = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], {
    cwd: dir,
    encoding: "utf8",
  }).stdout;
  assert.equal(status.includes("build/generated.js"), true, "the script must not delete or stage files");
});

test("ignored files do not fail; tracked modifications and staged changes do", () => {
  const { dir } = makeRepo({ ".gitignore": "node_modules/\n", "src/app.js": "export const x = 1;\n" });
  mkdirSync(path.join(dir, "node_modules", "pkg"), { recursive: true });
  writeFileSync(path.join(dir, "node_modules", "pkg", "index.js"), "ignored\n");
  assert.equal(run(dir).status, 0, "ignored files are not reported");

  writeFileSync(path.join(dir, "src", "app.js"), "export const x = 2;\n");
  const modified = run(dir);
  assert.equal(modified.status, 1);
  assert.match(modified.stdout + modified.stderr, /src[\\/]app\.js/);

  spawnSync("git", ["add", "src/app.js"], { cwd: dir });
  const staged = run(dir);
  assert.equal(staged.status, 1, "staged changes must also fail");
});
