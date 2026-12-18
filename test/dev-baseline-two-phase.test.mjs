// TODO 32 (E1/N5) + TODO 23 B2: baseline safe-slot subset, duplicate-command execution once,
// autoDetect with test:targeted/test:smoke, and two-phase verify/dev_start (long commands outside
// the state lock, fingerprint/constraint re-check in phase 3).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState, withState } from "../lib/store.js";
import { codeFingerprint } from "../lib/git.js";
import { setShellRunner } from "../lib/shell-run.js";
import { resetStateLockOptions, setStateLockOptions } from "../lib/state-lock.js";
import { developmentState, makeRepo } from "./gate-fixtures.mjs";

process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;
const lead = { agent: "req-lead", sessionID: "ses_devtwo_lead" };
const developer = { agent: "req-developer", sessionID: "ses_devtwo_dev" };
const tester = { agent: "req-tester", sessionID: "ses_devtwo_tester" };

function makeDir(prefix = "dsh-dev-two-") {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nodeAppendCommand(file, marker) {
  const target = file.replace(/\\/g, "/");
  return `node -e "require('fs').appendFileSync('${target}','${marker};')"`;
}

function devFixture(commands) {
  const { state } = developmentState();
  state.stage = "development";
  state.branch = "";
  state.developmentStartedAt = undefined;
  delete state.baselineTriage;
  state.config.commands = commands;
  saveState(state);
  return state;
}

test("req_dev_start runs only baseline safe slots, executes identical scripts once, and triage still works", async () => {
  const logFile = path.join(makeDir("dsh-dev-runs-"), "runs.log");
  const same = nodeAppendCommand(logFile, "same");
  const state = devFixture({
    build: nodeAppendCommand(logFile, "build"),
    unit: same,
    functional: same,
    targeted: nodeAppendCommand(logFile, "targeted"),
    smoke: nodeAppendCommand(logFile, "smoke"),
    nfr: nodeAppendCommand(logFile, "nfr"),
  });
  const text = await service.startDevelopment(state.controlDir, developer, { requirementId: state.id });
  assert.match(text, /已开始开发/);
  const runs = existsSync(logFile) ? readFileSync(logFile, "utf8") : "";
  assert.equal((runs.match(/build;/g) ?? []).length, 1);
  assert.equal((runs.match(/same;/g) ?? []).length, 1, "unit+functional mapped to one script must run once");
  assert.ok(!runs.includes("targeted;"), runs);
  assert.ok(!runs.includes("smoke;"), runs);
  assert.ok(!runs.includes("nfr;"), runs);
  const current = loadState(state.controlDir, state.id);
  assert.ok(current.developmentStartedAt);
  assert.equal(current.baselineTriage.completed, true);
  const baselineKinds = current.evidence.filter((item) => item.baseline).map((item) => item.kind);
  assert.deepEqual(baselineKinds.sort(), ["build", "functional", "unit"]);
  assert.ok(!current.evidence.some((item) => ["targeted", "smoke", "nfr"].includes(item.kind)));
});

test("baseline failure triage still blocks unannotated failures and accepts baselineExpectedFailures", async () => {
  const state = devFixture({
    build: 'node -e "process.exit(0)"',
    unit: 'node -e "process.exit(0)"',
    functional: 'node -e "process.exit(1)"',
    targeted: 'node -e "process.exit(3)"',
  });
  const first = await service.startDevelopment(state.controlDir, developer, { requirementId: state.id });
  assert.match(first, /基线分诊未完成/);
  let current = loadState(state.controlDir, state.id);
  assert.equal(current.developmentStartedAt, undefined);
  assert.equal(current.baselineTriage.completed, false);
  assert.equal(current.baselineTriage.failures.some((item) => item.name === "functional"), true);
  assert.equal(current.baselineTriage.failures.some((item) => item.name === "targeted"), false);

  const second = await service.startDevelopment(state.controlDir, developer, {
    requirementId: state.id,
    baselineExpectedFailures: ["functional"],
    baselineReason: "基线功能测试尚未建立",
  });
  assert.match(second, /已开始开发/);
  current = loadState(state.controlDir, state.id);
  assert.ok(current.developmentStartedAt);
  assert.equal(current.baselineTriage.completed, true);
  assert.equal(current.baselineTriage.failures.find((item) => item.name === "functional").expected, true);
});

test("autoDetect project with test:targeted/test:smoke completes req_dev_start without running those slots", async () => {
  const shimDir = makeDir("dsh-fake-npm-");
  const logFile = path.join(makeDir("dsh-fake-npm-log-"), "runs.jsonl");
  const shimJs = path.join(shimDir, "fake-npm.mjs");
  writeFileSync(
    shimJs,
    "import { appendFileSync } from 'node:fs';\nappendFileSync(process.env.FAKE_NPM_LOG, JSON.stringify(process.argv.slice(2)) + '\\n');\n",
    "utf8",
  );
  if (process.platform === "win32") {
    writeFileSync(
      path.join(shimDir, "npm.cmd"),
      `@echo off\r\n"${process.execPath}" "${shimJs}" %*\r\n`,
      "utf8",
    );
  } else {
    const bin = path.join(shimDir, "npm");
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${shimJs}" "$@"\n`, "utf8");
    chmodSync(bin, 0o755);
  }
  const previousPath = process.env.PATH;
  const previousLog = process.env.FAKE_NPM_LOG;
  process.env.PATH = `${shimDir}${path.delimiter}${previousPath ?? ""}`;
  process.env.FAKE_NPM_LOG = logFile;
  try {
    const { dir: codeDir } = makeRepo({
      "package.json": JSON.stringify({
        type: "module",
        scripts: {
          build: "node -e \"process.exit(0)\"",
          test: "node -e \"process.exit(0)\"",
          "test:targeted": "node -e \"process.exit(0)\"",
          "test:smoke": "node -e \"process.exit(0)\"",
        },
      }),
      "index.js": "export const answer = 42;\n",
    });
    const controlDir = makeDir("dsh-fake-npm-control-");
    const created = await service.createRequirement(controlDir, lead, {
      description: "自动探测命令",
      codeDir,
      autoDrive: false,
    });
    const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
    const detected = service.autoDetectCommands(codeDir);
    assert.equal(detected.targeted, "npm run test:targeted -- {targets}");
    assert.equal(detected.smoke, "npm run test:smoke");
    assert.equal(detected.unit, "npm test");
    assert.equal(detected.functional, "npm test");
    const state = loadState(controlDir, id);
    state.stage = "development";
    saveState(state);

    const text = await service.startDevelopment(controlDir, developer, { requirementId: id });
    assert.match(text, /已开始开发/);
    const invocations = readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
    const flat = invocations.map((args) => args.join(" "));
    assert.ok(flat.some((args) => args === "run build"), flat.join(" | "));
    assert.equal(flat.filter((args) => args === "test").length, 1, "same scripts.test must run once");
    assert.ok(!flat.some((args) => args.includes("test:targeted")), flat.join(" | "));
    assert.ok(!flat.some((args) => args.includes("test:smoke")), flat.join(" | "));
    const after = loadState(controlDir, id);
    assert.ok(after.developmentStartedAt);
    assert.equal(after.baselineTriage.completed, true);
    assert.deepEqual(
      after.evidence.filter((item) => item.baseline).map((item) => item.kind).sort(),
      ["build", "functional", "unit"],
    );
  } finally {
    process.env.PATH = previousPath;
    if (previousLog === undefined) delete process.env.FAKE_NPM_LOG;
    else process.env.FAKE_NPM_LOG = previousLog;
  }
});

test("B2: a slow req_verify does not hold the state lock; concurrent writes complete and both survive", async () => {
  const state = devFixture({ functional: 'node -e "process.exit(0)"' });
  let releaseSlow;
  const slowGate = new Promise((resolve) => {
    releaseSlow = resolve;
  });
  let calls = 0;
  setShellRunner(async () => {
    calls += 1;
    await slowGate;
    return { exitCode: 0, durationMs: 5, stdout: "slow ok", stderr: "" };
  });
  setStateLockOptions({ timeoutMs: 200 });
  try {
    const verifyPromise = service.verify(state.controlDir, developer, {
      requirementId: state.id,
      names: ["functional"],
    });
    await sleep(30);
    assert.equal(calls, 1, "the slow command is running in phase 2");
    // While the command runs, another independent state mutation must complete with a short
    // lock timeout (proves the long command is executed outside the state lock).
    let concurrentDone = false;
    const concurrent = withState(
      state.controlDir,
      state.id,
      { actor: "system", action: "concurrent.write" },
      (current) => {
        current.title = "并发写标题";
        concurrentDone = true;
      },
    );
    await sleep(50);
    assert.equal(concurrentDone, true, "concurrent write must not wait for the slow command");
    await concurrent;
    releaseSlow();
    const text = await verifyPromise;
    assert.match(text, /全部命令通过/);
    const after = loadState(state.controlDir, state.id);
    assert.equal(after.title, "并发写标题", "concurrent write survived");
    const evidence = after.evidence.at(-1);
    assert.equal(evidence.kind, "functional");
    assert.equal(evidence.baseline, false, "verify evidence survived alongside the concurrent write");
  } finally {
    setShellRunner(undefined);
    resetStateLockOptions();
  }
});

test("B2: code changes during req_verify discard the evidence with ERR-EVID-005", async () => {
  const state = devFixture({ functional: 'node -e "process.exit(0)"' });
  let releaseSlow;
  const slowGate = new Promise((resolve) => {
    releaseSlow = resolve;
  });
  let calls = 0;
  setShellRunner(async () => {
    calls += 1;
    await slowGate;
    return { exitCode: 0, durationMs: 5, stdout: "ok", stderr: "" };
  });
  try {
    const beforeCount = loadState(state.controlDir, state.id).evidence.length;
    const verifyPromise = service.verify(state.controlDir, developer, {
      requirementId: state.id,
      names: ["functional"],
    });
    await sleep(30);
    assert.equal(calls, 1);
    writeFileSync(
      path.join(state.codeDir, "src", "core.js"),
      "export function core() {\n  return 2;\n}\n",
      "utf8",
    );
    releaseSlow();
    await assert.rejects(verifyPromise, /ERR-EVID-005/);
    const after = loadState(state.controlDir, state.id);
    assert.equal(after.evidence.length, beforeCount, "stale evidence must not be registered");
    const evidenceDir = path.join(state.controlDir, ".requirements", state.id, "evidence");
    const names = readdirSync(evidenceDir);
    assert.ok(
      names.some((name) => name.startsWith("discarded-") && name.includes("functional")),
      `discarded candidate log must stay for diagnosis: ${names.join(", ")}`,
    );
  } finally {
    setShellRunner(undefined);
  }
});

test("B2: duplicate global verification appearing between phase 1 and phase 3 is rejected", async () => {
  const { state } = developmentState();
  state.stage = "testing";
  state.config.commands = { functional: 'node -e "process.exit(0)"' };
  const fixedAt = new Date(Date.now() - 1000).toISOString();
  // Remove the fixture's functional evidence so phase 1 has no prior global run for the defect.
  state.evidence = state.evidence.filter((item) => item.kind !== "functional");
  state.defects = [
    {
      id: "BUG-001",
      title: "已修复缺陷",
      severity: "major",
      status: "fixed",
      steps: "",
      expected: "",
      actual: "",
      raisedBy: "req-tester",
      raisedAt: fixedAt,
      fixedBy: "req-developer",
      fixedAt,
    },
  ];
  saveState(state);
  const fingerprint = codeFingerprint(state.codeDir, state.baseCommit);
  let releaseSlow;
  const slowGate = new Promise((resolve) => {
    releaseSlow = resolve;
  });
  setShellRunner(async () => {
    await slowGate;
    return { exitCode: 0, durationMs: 5, stdout: "ok", stderr: "" };
  });
  try {
    const verifyPromise = service.verify(state.controlDir, tester, {
      requirementId: state.id,
      names: ["functional"],
    });
    await sleep(30);
    // Simulate another writer appending a global evidence while this run is executing.
    await withState(
      state.controlDir,
      state.id,
      { actor: "system", action: "concurrent.global.evidence" },
      (current) => {
        current.evidence.push({
          id: "EV-999",
          kind: "functional",
          command: "concurrent",
          exitCode: 0,
          durationMs: 1,
          at: new Date().toISOString(),
          logPath: path.join(state.controlDir, ".requirements", state.id, "evidence", "EV-999-functional.log"),
          logHash: "0",
          fingerprint,
          baseline: false,
          summary: "concurrent global evidence",
          scope: "global",
        });
      },
    );
    releaseSlow();
    await assert.rejects(verifyPromise, /本轮全局验证已执行一次/);
    const after = loadState(state.controlDir, state.id);
    assert.equal(after.evidence.filter((item) => item.id === "EV-999").length, 1);
    assert.equal(after.evidence.length, 3, "the new run must not register a second global evidence");
  } finally {
    setShellRunner(undefined);
  }
});
