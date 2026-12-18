// TODO 93: safe read-only command probes, caching and req_config(probe=true).
import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { probeCommand, probeConfiguredCommands } from "../lib/command-probe.js";
import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { developmentState } from "./gate-fixtures.mjs";

function tempDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** Create a fake executable; returns its path. `body` runs for any args. */
function makeFakeTool(dir, name, body) {
  if (process.platform === "win32") {
    const file = path.join(dir, `${name}.cmd`);
    writeFileSync(file, `@echo off\r\n${body.replace(/\n/g, "\r\n")}\r\n`, "utf8");
    return file;
  }
  const file = path.join(dir, name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`, "utf8");
  chmodSync(file, 0o755);
  return file;
}

function quoted(file) {
  return `"${file}"`;
}

test("probe runs only read-only version args on the resolved executable and parses version", async () => {
  const dir = tempDir("dsh-probe-tool-");
  const log = path.join(dir, "args.log");
  const logCmd = process.platform === "win32" ? `@echo %*>>"${log}"` : `printf '%s\\n' "$*" >> "${log}"`;
  const tool = makeFakeTool(dir, "fake-tool", `${logCmd}\necho v1.2.3`);
  const result = await probeCommand(`${quoted(tool)} run --dangerous`, {
    cwd: dir,
    slot: "lint",
    timeoutMs: 4000,
  });
  assert.equal(result.probe, "ok", result.error);
  assert.equal(result.version, "v1.2.3");
  assert.equal(result.executableExists, true);
  assert.equal(result.slot, "lint");
  assert.equal(result.probeArg, "--version");
  const logged = readFileSync(log, "utf8");
  assert.match(logged, /--version/);
  assert.equal(logged.includes("--dangerous"), false, "the configured command/script is not executed");
});

test("probe best-effort when the tool rejects --version/--help; timeout flagged; shell builtin skipped", async () => {
  const dir = tempDir("dsh-probe-be-");
  const failing = makeFakeTool(dir, "failing-tool", "exit 1");
  const be = await probeCommand(quoted(failing), { cwd: dir, slot: "unit", timeoutMs: 4000 });
  assert.equal(be.probe, "best-effort");
  assert.match(be.error ?? "", /ERR-EXEC-011/);

  const builtin = await probeCommand("echo ok", { cwd: dir, slot: "build", timeoutMs: 1000 });
  assert.equal(builtin.probe, "skipped");
  assert.match((builtin.notes ?? []).join(" "), /builtin/);

  const slowBody = process.platform === "win32" ? "@ping -n 4 127.0.0.1 >nul" : "sleep 4";
  const slow = makeFakeTool(dir, "slow-tool", slowBody);
  const timed = await probeCommand(quoted(slow), { cwd: dir, slot: "unit", timeoutMs: 250 });
  assert.equal(timed.probe, "timeout", JSON.stringify(timed));
});

test("probe fails on spawn error (unexecutable file on posix; invalid executable on win)", async () => {
  if (process.platform !== "win32") {
    const dir = tempDir("dsh-probe-fail-");
    const file = path.join(dir, "no-exec-tool");
    writeFileSync(file, "#!/bin/sh\necho hi\n", "utf8");
    chmodSync(file, 0o644);
    const result = await probeCommand(quoted(file), { cwd: dir, slot: "unit", timeoutMs: 2000 });
    assert.equal(result.probe, "failed");
    assert.match(result.error ?? "", /EACCES|spawn|ERR-EXEC-010/);
  } else {
    const dir = tempDir("dsh-probe-fail-");
    const file = path.join(dir, "broken.exe");
    writeFileSync(file, "not a real executable", "utf8");
    const result = await probeCommand(quoted(file), { cwd: dir, slot: "unit", timeoutMs: 2000 });
    assert.equal(["failed", "best-effort"].includes(result.probe), true, JSON.stringify(result));
  }
});

test("probeConfiguredCommands caches successful probes by slot+command+resolvedPath", async () => {
  const dir = tempDir("dsh-probe-cache-");
  const log = path.join(dir, "args.log");
  const logCmd = process.platform === "win32" ? `@echo %*>>"${log}"` : `printf '%s\\n' "$*" >> "${log}"`;
  const tool = makeFakeTool(dir, "cached-tool", `${logCmd}\necho v9.9.9`);
  const commands = { lint: quoted(tool) };
  const first = await probeConfiguredCommands(commands, { cwd: dir, force: true });
  assert.equal(first[0].probe, "ok");
  assert.equal(first[0].cached, undefined);
  const linesAfterFirst = readFileSync(log, "utf8").trim().split(/\r?\n/).length;
  const previous = { lint: first[0] };
  const second = await probeConfiguredCommands(commands, { cwd: dir, previous });
  assert.equal(second[0].cached, true);
  assert.equal(second[0].probe, "ok");
  assert.equal(
    readFileSync(log, "utf8").trim().split(/\r?\n/).length,
    linesAfterFirst,
    "cached probe must not spawn again",
  );
});

test("req_config(probe=true) probes submitted commands, writes state.commandProbes/events; default probe=false does not spawn", async () => {
  const dir = tempDir("dsh-probe-cfg-");
  const log = path.join(dir, "args.log");
  const logCmd = process.platform === "win32" ? `@echo %*>>"${log}"` : `printf '%s\\n' "$*" >> "${log}"`;
  const tool = makeFakeTool(dir, "cfg-tool", `${logCmd}\necho v2.0.0`);
  const { state } = developmentState();
  const lead = { agent: "req-lead", sessionID: "ses_probe_cfg_lead" };
  state.stage = "development";
  state.leadSessionID = lead.sessionID;
  saveState(state);

  await service.configureCommands(state.controlDir, lead, {
    requirementId: state.id,
    commands: { lint: quoted(tool) },
  });
  assert.equal(existsSync(log), false, "default probe=false must not spawn the tool");

  const text = await service.configureCommands(state.controlDir, lead, {
    requirementId: state.id,
    commands: { lint: quoted(tool) },
    probe: true,
  });
  assert.match(text, /命令探针/);
  const saved = loadState(state.controlDir, state.id);
  assert.equal(saved.commandProbes?.lint?.probe, "ok");
  assert.equal(saved.commandProbes?.lint?.version, "v2.0.0");
  assert.ok(existsSync(log));
  const { readEvents } = await import("../lib/store.js");
  const events = readEvents(state.controlDir, state.id);
  assert.ok(events.some((event) => event.action === "command.probe"));
});
