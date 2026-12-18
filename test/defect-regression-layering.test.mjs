// TODO #12: layered defect regression. Local fixes run affected (targeted) tests first and then a
// single global run; global fixes run one global pass; a second global run in the same fix round
// (fixedAt + current fingerprint) is rejected; a new fix/fingerprint opens a new round.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { applyTargets, defectRegressionLayeredBlocker } from "../lib/service/dev.js";
import { autoDetectCommands } from "../lib/service/create.js";
import { CHECKLISTS, STAGE_BRIEFS, TEMPLATES } from "../lib/constants.js";
import { codeFingerprint } from "../lib/git.js";

process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;

const lead = { agent: "req-lead", sessionID: "ses_layer_lead" };
const developer = { agent: "req-developer", sessionID: "ses_layer_dev" };
const tester = { agent: "req-tester", sessionID: "ses_layer_tester" };

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function writeFile(root, relative, content) {
  const file = path.join(root, ...relative.split("/"));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
}

// Plain node scripts (not `node --test`): when this test file itself runs under `node --test`,
// nested `node --test` runs are skipped by the runner and would always exit 0.
const TARGET_RUNNER = [
  'import { readFileSync } from "node:fs";',
  "for (const file of process.argv.slice(2)) {",
  '  if (readFileSync(file, "utf8").includes("FAIL")) process.exit(1);',
  "}",
  "process.exit(0);",
  "",
].join("\n");

const GLOBAL_RUNNER = "process.exit(0);\n";

async function makeProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-defect-layer-"));
  git(dir, "init");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test User");
  writeFile(dir, "package.json", JSON.stringify({ type: "module" }, null, 2));
  writeFile(dir, "src/app.js", "export const answer = 42;\n");
  writeFile(dir, "tests/global-runner.js", GLOBAL_RUNNER);
  writeFile(dir, "tests/target-runner.js", TARGET_RUNNER);
  writeFile(dir, "tests/pass.case", "PASS\n");
  writeFile(dir, "tests/fail.case", "FAIL\n");
  writeFile(dir, "tests/linked.case", "PASS\n");
  git(dir, "add", ".");
  git(dir, "commit", "-m", "base");
  const created = await service.createRequirement(dir, lead, {
    description: "分层缺陷回归",
    codeDir: dir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  const state = loadState(dir, id);
  // Real development creates the requirement branch in req_dev_start; this fixture jumps straight
  // to testing, so create it here (req_verify requires the requirement branch).
  git(dir, "checkout", "-b", state.branch);
  state.stage = "testing";
  state.developmentStartedAt = new Date().toISOString();
  state.baseCommit = git(dir, "rev-parse", "HEAD").trim();
  state.config.commands = {
    functional: "node tests/global-runner.js",
    targeted: "node tests/target-runner.js {targets}",
  };
  saveState(state);
  return { dir, id };
}

async function addDefect(project, overrides = {}) {
  const text = await service.defectAction(project.dir, tester, {
    requirementId: project.id,
    action: "add",
    title: "缺陷",
    severity: "major",
    steps: "步骤",
    expected: "预期",
    actual: "实际",
    ...overrides,
  });
  const defectId = /BUG-\d{3}/.exec(text)[0];
  assert.ok(defectId);
  return defectId;
}

function fix(project, defectId, input = {}) {
  return service.defectAction(project.dir, developer, {
    requirementId: project.id,
    action: "fix",
    defectId,
    note: "修复",
    ...input,
  });
}

function verifyTargeted(project, targets, defectId) {
  return service.verify(project.dir, developer, {
    requirementId: project.id,
    scope: "targeted",
    targets,
    defectId,
  });
}

function verifyGlobal(project) {
  return service.verify(project.dir, developer, {
    requirementId: project.id,
    names: ["functional"],
  });
}

function verifyDefect(project, defectId) {
  return service.defectAction(project.dir, tester, {
    requirementId: project.id,
    action: "verify",
    defectId,
  });
}

function futureIso(offsetMs = 60_000) {
  return new Date(Date.now() + offsetMs).toISOString();
}

function pushEvidence(project, entry) {
  const state = loadState(project.dir, project.id);
  const id = `EV-${String(state.evidence.length + 1).padStart(3, "0")}`;
  const fingerprint =
    entry.fingerprint ??
    (state.baseCommit
      ? codeFingerprint(state.codeDir, state.baseCommit)
      : codeFingerprint(state.codeDir));
  state.evidence.push({
    id,
    kind: entry.kind ?? "targeted",
    command: "fixture",
    exitCode: entry.exitCode ?? 0,
    durationMs: 1,
    at: entry.at ?? futureIso(),
    logPath: path.join(project.dir, ".requirements", project.id, "evidence", `${id}.log`),
    logHash: "0",
    fingerprint,
    baseline: false,
    summary: "fixture",
    ...(entry.scope ? { scope: entry.scope } : {}),
    ...(entry.targets ? { targets: entry.targets } : {}),
  });
  saveState(state);
  return id;
}

function currentFingerprint(project) {
  return loadState(project.dir, project.id).codeFingerprint;
}

test("1) local fix with only global evidence blocks defect verify and global preflight", async () => {
  const project = await makeProject();
  const defectId = await addDefect(project, { linkedCase: "tests/pass.case" });
  await fix(project, defectId, { impactScope: "local", affectedTests: ["tests/pass.case"] });

  // Preflight refuses to run a global command before the local targeted evidence passes.
  await assert.rejects(() => verifyGlobal(project), /局部|targeted/);

  // Even if a global evidence exists (e.g. legacy/injected), local fix verification is blocked.
  const state = loadState(project.dir, project.id);
  const defect = state.defects.find((item) => item.id === defectId);
  pushEvidence(project, {
    kind: "functional",
    scope: "global",
    fingerprint: currentFingerprint(project),
    at: futureIso(120_000),
  });
  await assert.rejects(() => verifyDefect(project, defectId), /局部修复|局部回归/);
  assert.ok(defect.fixedAt);
});

test("2) failed targeted evidence blocks local verification", async () => {
  const project = await makeProject();
  const defectId = await addDefect(project, { linkedCase: "tests/pass.case" });
  await fix(project, defectId, { impactScope: "local", affectedTests: ["tests/pass.case"] });
  const targeted = await verifyTargeted(project, ["tests/fail.case"], defectId);
  assert.match(targeted, /exit=1/);
  await assert.rejects(() => verifyDefect(project, defectId), /局部回归证据.*退出码为 1/);
});

test("3) local targeted pass then one global pass verifies the defect", async () => {
  const project = await makeProject();
  const defectId = await addDefect(project, { linkedCase: "tests/pass.case" });
  await fix(project, defectId, { impactScope: "local", affectedTests: ["tests/pass.case"] });
  const targeted = await verifyTargeted(project, ["tests/pass.case"], defectId);
  assert.match(targeted, /局部回归命令全部通过/);
  const global = await verifyGlobal(project);
  assert.match(global, /全部命令通过/);
  const verified = await verifyDefect(project, defectId);
  assert.match(verified, /已验证关闭/);
  const state = loadState(project.dir, project.id);
  assert.equal(state.defects.find((item) => item.id === defectId).status, "verified");
  const evidence = state.evidence.filter((item) => !item.baseline);
  const targetedEv = evidence.find((item) => item.kind === "targeted");
  const globalEv = evidence.find((item) => item.kind === "functional");
  assert.equal(targetedEv.scope, "targeted");
  assert.deepEqual(targetedEv.targets, ["tests/pass.case"]);
  assert.equal(targetedEv.defectId, defectId);
  assert.equal(globalEv.scope, "global");
});

test("4) global run before local targeted pass is an order error", async () => {
  const project = await makeProject();
  const defectId = await addDefect(project, { linkedCase: "tests/pass.case" });
  await fix(project, defectId, { impactScope: "local", affectedTests: ["tests/pass.case"] });
  // Preflight rejects trying to run global before local passes.
  await assert.rejects(() => verifyGlobal(project), /局部修复|局部回归/);

  const current = "fp-current";
  const fixedAt = "2026-12-16T10:00:00.000Z";
  const defect = {
    id: defectId,
    fixedAt,
    impactScope: "local",
    linkedCase: "tests/pass.case",
    affectedTests: ["tests/pass.case"],
  };
  const blocker = defectRegressionLayeredBlocker(
    defect,
    [
      {
        id: "EV-001",
        kind: "functional",
        scope: "global",
        exitCode: 0,
        fingerprint: current,
        at: "2026-12-16T10:01:00.000Z",
      },
      {
        id: "EV-002",
        kind: "targeted",
        scope: "targeted",
        targets: ["tests/pass.case"],
        exitCode: 0,
        fingerprint: current,
        at: "2026-12-16T10:02:00.000Z",
      },
    ],
    current,
    "base",
  );
  assert.match(blocker, /早于局部回归通过/);
});

test("5) a second global run in the same fix round is rejected", async () => {
  const project = await makeProject();
  const defectId = await addDefect(project);
  await fix(project, defectId);
  const first = await verifyGlobal(project);
  assert.match(first, /全部命令通过/);
  await assert.rejects(() => verifyGlobal(project), /全局验证已执行一次/);

  // Defect verification still succeeds with the single global evidence of this round.
  const verified = await verifyDefect(project, defectId);
  assert.match(verified, /已验证关闭/);

  // Two global evidences injected into one round are also rejected by the layered check.
  const project2 = await makeProject();
  const defect2 = await addDefect(project2);
  await fix(project2, defect2);
  const fp = currentFingerprint(project2);
  pushEvidence(project2, { kind: "functional", scope: "global", fingerprint: fp, at: futureIso(60_000) });
  pushEvidence(project2, { kind: "functional", scope: "global", fingerprint: fp, at: futureIso(120_000) });
  await assert.rejects(() => verifyDefect(project2, defect2), /全局验证已执行一次/);
});

test("6) global fix requires one global pass directly and does not require targeted evidence", async () => {
  const project = await makeProject();
  const defectId = await addDefect(project);
  await fix(project, defectId); // default impactScope = global
  await assert.rejects(() => verifyDefect(project, defectId), /必须先运行回归/);
  const global = await verifyGlobal(project);
  assert.match(global, /全部命令通过/);
  const verified = await verifyDefect(project, defectId);
  assert.match(verified, /已验证关闭/);
  const state = loadState(project.dir, project.id);
  assert.equal(state.defects.find((item) => item.id === defectId).impactScope, "global");
});

test("7) a new fix or a new fingerprint opens a new round for one more global run", async () => {
  const project = await makeProject();
  const defectId = await addDefect(project);
  await fix(project, defectId);
  await verifyGlobal(project);
  await assert.rejects(() => verifyGlobal(project), /全局验证已执行一次/);

  // Re-fix (new fixedAt) opens a new round.
  await fix(project, defectId, { note: "再次修复" });
  const second = await verifyGlobal(project);
  assert.match(second, /全部命令通过/);
  const verified = await verifyDefect(project, defectId);
  assert.match(verified, /已验证关闭/);

  // A new code fingerprint also starts a new round for another defect fixed earlier.
  const project2 = await makeProject();
  const defect2 = await addDefect(project2);
  await fix(project2, defect2);
  await verifyGlobal(project2);
  await assert.rejects(() => verifyGlobal(project2), /全局验证已执行一次/);
  writeFile(project2.dir, "src/app.js", "export const answer = 43;\n");
  git(project2.dir, "add", "src/app.js");
  git(project2.dir, "commit", "-m", "fix: new fingerprint");
  const third = await verifyGlobal(project2);
  assert.match(third, /全部命令通过/);
  const verified2 = await verifyDefect(project2, defect2);
  assert.match(verified2, /已验证关闭/);
});

test("8) targeted evidence must cover linkedCase and affectedTests", async () => {
  const project = await makeProject();
  const defectId = await addDefect(project, { linkedCase: "tests/linked.case" });
  await fix(project, defectId, { impactScope: "local", affectedTests: ["tests/pass.case"] });
  // Covers affectedTests but not the linked reproduction case.
  await verifyTargeted(project, ["tests/pass.case"], defectId);
  await assert.rejects(() => verifyDefect(project, defectId), /未覆盖缺陷复现用例\/受影响测试.*tests\/linked\.case/);
  await assert.rejects(() => verifyGlobal(project), /局部|未覆盖/);

  // Covering both makes it pass.
  await verifyTargeted(project, ["tests/pass.case", "tests/linked.case"], defectId);
  await verifyGlobal(project);
  const verified = await verifyDefect(project, defectId);
  assert.match(verified, /已验证关闭/);
});

test("9) local fix requires a non-empty affectedTests list; templates and checklists document layering", async () => {
  const project = await makeProject();
  const defectId = await addDefect(project);
  await assert.rejects(
    () => fix(project, defectId, { impactScope: "local" }),
    /affectedTests/,
  );
  assert.match(TEMPLATES["test-report"], /缺陷回归验证/);
  assert.ok(CHECKLISTS.test.some((item) => item.id === "TS-19"));
  assert.ok(CHECKLISTS["code-review"].some((item) => item.id === "CR-17"));
  assert.ok(CHECKLISTS["test-code-review"].some((item) => item.id === "TR-07"));
  assert.match(STAGE_BRIEFS.testing, /TS-19|缺陷回归分层/);
});

test("10) targeted slot auto-detection and safe target substitution", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-targeted-autodetect-"));
  writeFile(
    dir,
    "package.json",
    JSON.stringify({
      scripts: { "test:targeted": "node --test", "test:affected": "node --test" },
    }),
  );
  assert.equal(autoDetectCommands(dir).targeted, "npm run test:targeted -- {targets}");

  writeFile(
    dir,
    "package.json",
    JSON.stringify({ scripts: { "test:affected": "node --test" } }),
  );
  assert.equal(autoDetectCommands(dir).targeted, "npm run test:affected -- {targets}");

  assert.equal(
    applyTargets("node --test {targets}", ["tests/a.case", "tests/b.case"]),
    "node --test tests/a.case tests/b.case",
  );
  assert.equal(applyTargets("node --test", ["tests/a.case"]), "node --test tests/a.case");
  assert.throws(() => applyTargets("node --test {targets}", []), /非空/);
  assert.throws(() => applyTargets("node --test {targets}", ["tests/a.case; rm -rf /"]), /不安全/);
  assert.throws(() => applyTargets("node --test {targets}", ["tests/a\nb"]), /控制字符/);
});

