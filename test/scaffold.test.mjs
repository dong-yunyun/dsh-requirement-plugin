// TODO 29 (OPT-11): project detection, scaffold preview/apply/idempotency, -Clean, safe excludes,
// and one-off ignore migration (preview/confirm/local retention/no history rewrite).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

import { detectProject } from "../lib/project-detect.js";
import { autoDetectCommands } from "../lib/service/create.js";
import {
  SCAFFOLD_STACKS,
  applyIgnoreMigration,
  applyScaffold,
  planIgnoreMigration,
  planScaffold,
  smokeScaffoldContent,
} from "../lib/scaffold.js";
import { DELIVERABLE_IGNORE_PATTERNS, buildIgnoreTemplate } from "../lib/deliverables.js";
import * as service from "../lib/service/index.js";
import { readEvents } from "../lib/store.js";
import { appendWorkspaceExcludes } from "../lib/git.js";

function makeDir(prefix = "dsh-scaffold-") {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function makeRepo(files = {}) {
  const dir = makeDir();
  git(dir, "init");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test User");
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(dir, ...relative.split("/"));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content, "utf8");
  }
  if (Object.keys(files).length === 0) writeFileSync(path.join(dir, ".keep"), "", "utf8");
  git(dir, "add", ".");
  git(dir, "commit", "-m", "base");
  return dir;
}

test("detectProject matches autoDetectCommands output for every stack", () => {
  const node = makeDir();
  writeFileSync(
    path.join(node, "package.json"),
    JSON.stringify({
      engines: { node: ">=22.13" },
      scripts: {
        build: "node build.mjs",
        test: "node --test",
        "test:targeted": "node --test {targets}",
        lint: "node lint.mjs",
      },
    }),
  );
  const nodeDet = detectProject(node);
  assert.equal(nodeDet.stack, "node");
  assert.equal(nodeDet.nodeVersion, "22.13.0");
  for (const stack of SCAFFOLD_STACKS) {
    const commands = nodeDet.commands;
    assert.deepEqual(commands, autoDetectCommands(node));
  }

  const python = makeDir();
  writeFileSync(path.join(python, "pyproject.toml"), '[project]\nrequires-python = ">=3.11"\n');
  assert.equal(detectProject(python).stack, "python");
  assert.deepEqual(detectProject(python).commands, autoDetectCommands(python));
  assert.equal(detectProject(python).commands.unit, "pytest");

  const go = makeDir();
  writeFileSync(path.join(go, "go.mod"), "module x\n");
  assert.equal(detectProject(go).stack, "go");
  assert.deepEqual(detectProject(go).commands, autoDetectCommands(go));

  const rust = makeDir();
  writeFileSync(path.join(rust, "Cargo.toml"), "[package]\nname='x'\n");
  assert.equal(detectProject(rust).stack, "rust");
  assert.deepEqual(detectProject(rust).commands, autoDetectCommands(rust));

  const java = makeDir();
  writeFileSync(path.join(java, "pom.xml"), "<project/>");
  assert.equal(detectProject(java).stack, "java");
  assert.deepEqual(detectProject(java).commands, autoDetectCommands(java));

  const empty = makeDir();
  assert.equal(detectProject(empty).stack, "generic");
  assert.deepEqual(detectProject(empty).commands, autoDetectCommands(empty));
});

test("planScaffold is read-only and applyScaffold writes expected files once, never overwriting", () => {
  const dir = makeRepo({
    "package.json": JSON.stringify({
      type: "module",
      engines: { node: ">=22.13" },
      scripts: { build: "node -e \"console.log('build ok')\"" },
    }),
    "src/app.js": "export const app = 1;\n",
  });
  const gitignoreBefore = "node_modules/\n";
  writeFileSync(path.join(dir, ".gitignore"), gitignoreBefore, "utf8");
  git(dir, "add", ".gitignore");
  git(dir, "commit", "-m", "gitignore");

  const plan = planScaffold(dir, { smoke: true, smokeUrl: "http://127.0.0.1:3000/" });
  assert.equal(plan.stack, "node");
  assert.ok(plan.files.some((file) => file.path === "build/build.mjs"));
  assert.ok(plan.files.some((file) => file.path === "build/build.ps1"));
  assert.ok(plan.files.some((file) => file.path === "build/build.sh"));
  assert.ok(plan.files.some((file) => file.path === ".nvmrc"));
  assert.ok(plan.files.some((file) => file.path === "AGENTS.md"));
  assert.ok(plan.files.some((file) => file.path === "build/smoke.mjs"));
  assert.equal(existsSync(path.join(dir, "build")), false, "preview writes nothing");

  const applied = applyScaffold(dir, plan, { addExcludes: true });
  assert.ok(applied.written.includes("build/build.mjs"));
  assert.ok(applied.written.includes("build/smoke.mjs"));
  assert.equal(readFileSync(path.join(dir, ".nvmrc"), "utf8").trim(), "22.13.0");
  assert.match(readFileSync(path.join(dir, "build/build.mjs"), "utf8"), /--clean/);
  assert.match(readFileSync(path.join(dir, "build/build.ps1"), "utf8"), /\[switch\]\$Clean/);
  assert.match(readFileSync(path.join(dir, "build/build.sh"), "utf8"), /--clean/);
  // Generated scripts never hardcode an absolute shell executable path.
  for (const file of ["build/build.mjs", "build/build.ps1", "build/build.sh"]) {
    const content = readFileSync(path.join(dir, file), "utf8");
    assert.ok(!/powershell\.exe|pwsh\.exe|cmd\.exe|\/bin\/bash/i.test(content), `${file} must be shell-independent`);
  }
  const agents = readFileSync(path.join(dir, "AGENTS.md"), "utf8");
  assert.match(agents, /过程产物目录/);
  assert.match(agents, /\.git\/info\/exclude/);
  assert.match(agents, /docs\/REQ-\*\//);
  // .gitignore is never modified; exclude has all classifier patterns; no new commit.
  assert.equal(readFileSync(path.join(dir, ".gitignore"), "utf8"), gitignoreBefore);
  const exclude = readFileSync(path.join(dir, ".git/info/exclude"), "utf8");
  for (const pattern of DELIVERABLE_IGNORE_PATTERNS) {
    assert.ok(exclude.split("\n").includes(pattern), `exclude misses ${pattern}`);
  }
  const headBefore = git(dir, "rev-parse", "HEAD").trim();

  // Idempotent: second plan has no files to write and apply skips everything.
  const plan2 = planScaffold(dir);
  assert.equal(plan2.files.length, 0);
  assert.ok(plan2.skipped.some((entry) => entry.path === "build/build.mjs"));
  const applied2 = applyScaffold(dir, plan2);
  assert.equal(applied2.written.length, 0);
  // Existing file with different content is never overwritten.
  writeFileSync(path.join(dir, "AGENTS.md"), "custom agents file\n", "utf8");
  const plan3 = planScaffold(dir);
  assert.ok(plan3.skipped.some((entry) => entry.path === "AGENTS.md" && entry.reason === "exists-different"));
  applyScaffold(dir, plan3);
  assert.equal(readFileSync(path.join(dir, "AGENTS.md"), "utf8"), "custom agents file\n");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), headBefore, "scaffold never commits");
});

test("generated build script --clean removes only caches/outputs and keeps source, lockfile and build scripts", () => {
  const dir = makeRepo({
    "package.json": JSON.stringify({ type: "module", scripts: {} }),
    "src/app.js": "export const app = 1;\n",
  });
  const withBuildScript = planScaffold(
    makeRepo({
      "package.json": JSON.stringify({ type: "module", scripts: { build: "node -e \"console.log('ok')\"" } }),
    }),
  );
  assert.match(
    withBuildScript.files.find((file) => file.path === "build/build.mjs").content,
    /npm run build/,
  );
  applyScaffold(dir, planScaffold(dir));
  mkdirSync(path.join(dir, "node_modules/pkg"), { recursive: true });
  writeFileSync(path.join(dir, "node_modules/pkg/index.js"), "x", "utf8");
  mkdirSync(path.join(dir, "dist"), { recursive: true });
  writeFileSync(path.join(dir, "dist/app.js"), "built", "utf8");
  writeFileSync(path.join(dir, "package-lock.json"), "{}", "utf8");
  const clean = spawnSync(process.execPath, ["build/build.mjs", "--clean"], { cwd: dir, encoding: "utf8" });
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(existsSync(path.join(dir, "node_modules")), false);
  assert.equal(existsSync(path.join(dir, "dist")), false);
  assert.ok(existsSync(path.join(dir, "src/app.js")), "source kept");
  assert.ok(existsSync(path.join(dir, "package-lock.json")), "lockfile kept");
  assert.ok(existsSync(path.join(dir, "build/build.mjs")), "root build script kept");
  assert.ok(existsSync(path.join(dir, "build/build.sh")), "root build script kept");
  const sh = spawnSync(process.execPath, ["build/build.mjs"], { cwd: dir, encoding: "utf8" });
  assert.equal(sh.status, 0, sh.stderr);
});

test("existing repository exclude append is explicit, idempotent and never changes .gitignore/HEAD", () => {
  const dir = makeRepo({ "src/app.ts": "export const x = 1;\n" });
  const gitignore = "# user ignore\n";
  writeFileSync(path.join(dir, ".gitignore"), gitignore, "utf8");
  git(dir, "add", ".gitignore");
  git(dir, "commit", "-m", "add gitignore");
  const headBefore = git(dir, "rev-parse", "HEAD").trim();
  const first = appendWorkspaceExcludes(dir);
  assert.deepEqual(first.added, DELIVERABLE_IGNORE_PATTERNS);
  const second = appendWorkspaceExcludes(dir);
  assert.equal(second.added.length, 0);
  assert.equal(second.already.length, DELIVERABLE_IGNORE_PATTERNS.length);
  assert.equal(readFileSync(path.join(dir, ".gitignore"), "utf8"), gitignore);
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), headBefore);
  // Template groups derive from the single rule table.
  const template = buildIgnoreTemplate();
  assert.ok(template.groups.some((group) => group.id === "process.requirement-docs" && group.patterns.includes("docs/REQ-*/")));
  assert.ok(template.groups.some((group) => group.id === "process.evidence" && group.patterns.includes("tests/evidence/")));
  assert.ok(template.groups.some((group) => group.id === "process.test-results" && group.patterns.includes("coverage/")));
  assert.ok(template.groups.some((group) => group.id === "process.caches" && group.patterns.includes(".venv/")));
});

test("migrate-ignore: preview read-only, apply needs confirm, untracks forbidden locally while keeping files and history", () => {
  const dir = makeRepo({
    "src/app.ts": "export const app = 1;\n",
    "docs/REQ-001/x.md": "process\n",
    "tests/evidence/a.log": "evidence\n",
    "coverage/x": "coverage\n",
  });
  const headBefore = git(dir, "rev-parse", "HEAD").trim();
  const trackedBefore = git(dir, "ls-files").split("\n").filter(Boolean);
  assert.ok(trackedBefore.includes("docs/REQ-001/x.md"));
  assert.ok(trackedBefore.includes("tests/evidence/a.log"));
  assert.ok(trackedBefore.includes("coverage/x"));

  const preview = planIgnoreMigration(dir);
  assert.ok(preview.missingPatterns.includes("docs/REQ-*/"));
  assert.equal(preview.trackedForbidden.length, 3);
  assert.equal(git(dir, "ls-files").includes("docs/REQ-001/x.md"), true, "preview changes nothing");
  assert.ok(!existsSync(path.join(dir, ".git/info/exclude")) || !readFileSync(path.join(dir, ".git/info/exclude"), "utf8").includes("docs/REQ-*/"));

  assert.throws(() => applyIgnoreMigration(dir, { confirm: false }), /ERR-IGN-002/);

  const applied = applyIgnoreMigration(dir, { confirm: true });
  assert.ok(applied.applied.length > 0);
  assert.equal(applied.removedFromIndex.length, 3);
  const trackedAfter = git(dir, "ls-files").split("\n").filter(Boolean);
  assert.ok(!trackedAfter.includes("docs/REQ-001/x.md"));
  assert.ok(!trackedAfter.includes("tests/evidence/a.log"));
  assert.ok(!trackedAfter.includes("coverage/x"));
  assert.ok(trackedAfter.includes("src/app.ts"), "allowed source stays tracked");
  assert.ok(existsSync(path.join(dir, "docs/REQ-001/x.md")), "local file kept");
  assert.ok(existsSync(path.join(dir, "tests/evidence/a.log")), "local file kept");
  assert.ok(existsSync(path.join(dir, "coverage/x")), "local file kept");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), headBefore, "no commit is created");
  assert.equal(git(dir, "log", "--oneline", "--", "docs/REQ-001/x.md").trim().length > 0, true, "history untouched");

  const after = planIgnoreMigration(dir);
  assert.equal(after.trackedForbidden.length, 0);
  assert.equal(after.missingPatterns.length, 0);
  assert.match(applied.historyNote, /历史/);
  assert.match(applied.commands.commit, /chore: stop tracking process artifacts/);
  assert.ok(smokeScaffoldContent({ url: "http://x/" }).includes("SMOKE_HTTP_OK"));
});

test("req_scaffold service: lead-only, apply needs confirm, init writes and migrate-ignore records event", async () => {
  const codeDir = makeRepo({
    "package.json": JSON.stringify({ type: "module", scripts: {} }),
    "src/app.ts": "export const x = 1;\n",
    "docs/REQ-001/x.md": "tracked process\n",
  });
  const controlDir = makeDir("dsh-scaffold-control-");
  const lead = { agent: "req-lead", sessionID: "ses_scaffold_lead" };
  const developer = { agent: "req-developer", sessionID: "ses_scaffold_dev" };
  const created = await service.createRequirement(controlDir, lead, {
    description: "脚手架权限与迁移事件",
    codeDir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];

  await assert.rejects(
    () => service.scaffoldAction(controlDir, developer, { requirementId: id, apply: true, confirm: true }),
    /只允许/,
  );
  await assert.rejects(
    () => service.scaffoldAction(controlDir, lead, { requirementId: id, apply: true }),
    /ERR-IGN-002/,
  );
  // preview does not write anything
  const preview = await service.scaffoldAction(controlDir, lead, { requirementId: id });
  assert.match(preview, /预览/);
  assert.equal(existsSync(path.join(codeDir, "build/build.mjs")), false);

  const applied = await service.scaffoldAction(controlDir, lead, {
    requirementId: id,
    apply: true,
    confirm: true,
    addExcludes: true,
  });
  assert.match(applied, /脚手架已应用/);
  assert.ok(existsSync(path.join(codeDir, "build/build.mjs")));
  assert.ok(existsSync(path.join(codeDir, "AGENTS.md")));
  assert.ok(existsSync(path.join(codeDir, "build/build.ps1")));

  // migrate-ignore preview is read-only; apply records ignore.migrated event.
  const migrationPreview = await service.scaffoldAction(controlDir, lead, {
    requirementId: id,
    mode: "migrate-ignore",
  });
  assert.match(migrationPreview, /只读/);
  assert.match(migrationPreview, /docs\/REQ-001\/x\.md/);
  await assert.rejects(
    () => service.scaffoldAction(controlDir, lead, { requirementId: id, mode: "migrate-ignore", apply: true }),
    /ERR-IGN-002/,
  );
  const migrated = await service.scaffoldAction(controlDir, lead, {
    requirementId: id,
    mode: "migrate-ignore",
    apply: true,
    confirm: true,
    reason: "规则收紧一次性迁移",
  });
  assert.match(migrated, /已移出索引/);
  assert.ok(existsSync(path.join(codeDir, "docs/REQ-001/x.md")), "local file kept");
  assert.ok(!git(codeDir, "ls-files").split("\n").includes("docs/REQ-001/x.md"));
  const events = readEvents(controlDir, id);
  assert.ok(events.some((event) => event.action === "ignore.migrated"));
});
