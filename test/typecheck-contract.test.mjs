// OPT-04: typecheck / CI / lockfile contract (low-dependency checks of the repository assets).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFileSync(path.join(ROOT, relative), "utf8");

test("tsconfig is strict, noEmit, NodeNext and includes src/**/*.ts", () => {
  assert.ok(existsSync(path.join(ROOT, "tsconfig.json")));
  const tsconfig = JSON.parse(read("tsconfig.json"));
  assert.equal(tsconfig.compilerOptions.strict, true);
  assert.equal(tsconfig.compilerOptions.noEmit, true);
  assert.equal(tsconfig.compilerOptions.module, "NodeNext");
  assert.equal(tsconfig.compilerOptions.moduleResolution, "NodeNext");
  assert.ok(tsconfig.include.includes("src/**/*.ts"));
});

test("package.json has dev-only typecheck tooling, zero runtime dependencies and drift scripts", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.ok(pkg.scripts.typecheck, "typecheck script is required");
  assert.match(pkg.scripts.typecheck, /tsc/);
  assert.ok(pkg.scripts["gen:spec"] && pkg.scripts["check:spec"]);
  assert.ok(pkg.scripts["check:clean"]);
  assert.match(pkg.scripts.check, /gen-patch\.mjs --check/);
  assert.match(pkg.scripts.check, /gen-spec\.mjs --check/);
  assert.match(pkg.scripts.check, /gen-issue-docs\.mjs --check/);
  assert.match(pkg.scripts.check, /typecheck/);
  assert.match(pkg.scripts.check, /node --test/);
  assert.ok(
    pkg.dependencies === undefined || Object.keys(pkg.dependencies).length === 0,
    "the plugin runtime must stay dependency-free",
  );
  for (const name of ["typescript", "@types/node"]) {
    const version = pkg.devDependencies?.[name];
    assert.ok(version, `${name} must be a devDependency`);
    assert.doesNotMatch(version, /^[\^~]/, `${name} must be pinned to an exact version`);
  }
  assert.ok(existsSync(path.join(ROOT, "package-lock.json")), "package-lock.json must be committed");
  const lock = JSON.parse(read("package-lock.json"));
  assert.ok(lock.lockfileVersion >= 3);
  for (const name of ["node_modules/typescript", "node_modules/@types/node"]) {
    assert.ok(lock.packages[name], `lockfile must pin ${name}`);
    assert.equal(lock.packages[name].dev, true);
  }
  assert.ok(existsSync(path.join(ROOT, ".nvmrc")));
  assert.match(read(".nvmrc").trim(), /^22\.\d+\.\d+$/);
});

test("CI runs build, drift checks, typecheck and tests on Node 22/24 x Windows/Ubuntu and checks untracked files", () => {
  const ci = read(path.join(".github", "workflows", "ci.yml"));
  for (const needle of [
    "npm ci",
    "npm run build",
    "gen-patch.mjs --check",
    "gen-spec.mjs --check",
    "gen-issue-docs.mjs --check",
    "npm run typecheck",
    "npm test",
    "git diff --exit-code",
    "check-clean-worktree.mjs",
    "ubuntu-latest",
    "windows-latest",
    '"22"',
    '"24"',
  ]) {
    assert.ok(ci.includes(needle), `ci.yml must contain ${needle}`);
  }
  const clean = read(path.join("scripts", "check-clean-worktree.mjs"));
  assert.ok(clean.includes("--porcelain"));
  assert.ok(clean.includes("--untracked-files=all"));
});
