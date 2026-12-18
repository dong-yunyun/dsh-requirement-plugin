// OPT-05 / TODO 23+31: cross-process requirement state lock, fair in-process queue, forbidden
// transparent re-entry, stale-lock cleanup, timeout and concurrent state writes without loss.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import {
  StateLockError,
  getStateLockOptions,
  resetStateLockOptions,
  setStateLockOptions,
  withFileLock,
  withStateLock,
} from "../lib/state-lock.js";
import { createRequirementState, loadState, readEvents, requirementDir, withState } from "../lib/store.js";
import { requirementFile } from "../lib/requirement-paths.js";

const execFileAsync = promisify(execFile);
const ID = "REQ-20261218-001";

function makeDir(prefix = "dsh-state-lock-") {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeRequirement() {
  const controlDir = makeDir("dsh-state-lock-control-");
  const codeDir = makeDir("dsh-state-lock-code-");
  createRequirementState({
    controlDir,
    codeDir,
    id: ID,
    title: "状态锁测试",
    description: "状态锁测试",
    type: "normal",
    proposer: "tester",
    branch: "main",
    autoDrive: false,
  });
  return { controlDir, codeDir };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("concurrent withState mutations in one process never lose updates", async () => {
  const { controlDir } = makeRequirement();
  const before = loadState(controlDir, ID);
  await Promise.all(
    Array.from({ length: 5 }, (_, index) =>
      withState(controlDir, ID, { actor: "system", action: "inc.test" }, async (state) => {
        const current = state.autoDrive.continuations;
        await sleep(10);
        state.autoDrive.continuations = current + 1;
        state.notes = `${state.notes ?? ""}${index}`;
      }),
    ),
  );
  const after = loadState(controlDir, ID);
  assert.equal(after.autoDrive.continuations, 5);
  assert.equal(after.revision, before.revision + 5);
  assert.equal((after.notes ?? "").length, 5, "all independent field updates survived");
});

test("independent async calls on one key are serialized FIFO and release on error", async () => {
  const { controlDir } = makeRequirement();
  const events = [];
  let active = 0;
  let maxActive = 0;
  let releaseFirst;
  const firstGate = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  const first = withStateLock(controlDir, ID, async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    events.push("first-enter");
    await firstGate;
    events.push("first-exit");
    active -= 1;
  });
  await sleep(5);
  const second = withStateLock(controlDir, ID, async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    events.push("second");
    active -= 1;
    throw new Error("second fails");
  });
  const third = withStateLock(controlDir, ID, async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    events.push("third");
    active -= 1;
    return "third-ok";
  });
  // The second/third calls must still be waiting while the first holds the lock.
  await sleep(20);
  assert.deepEqual(events, ["first-enter"]);
  assert.equal(maxActive, 1);
  releaseFirst();
  await first;
  await assert.rejects(second, /second fails/);
  assert.equal(await third, "third-ok");
  assert.deepEqual(events, ["first-enter", "first-exit", "second", "third"]);
  assert.equal(maxActive, 1);
  // Lock file is released (the requirement dir has no state.lock left).
  assert.equal(existsSync(path.join(requirementDir(controlDir, ID), "state.lock")), false);
});

test("transparent re-entry on the same async chain is rejected with ERR-STORE-005 without deadlock", async () => {
  const { controlDir } = makeRequirement();
  await withStateLock(controlDir, ID, async () => {
    await assert.rejects(
      () => withStateLock(controlDir, ID, async () => "never"),
      (error) => error instanceof StateLockError && error.code === "ERR-STORE-005" && /ERR-STORE-005/.test(error.message),
    );
    // Also through withState (same key) — callers must not nest state mutations.
    await assert.rejects(
      () => withState(controlDir, ID, { actor: "system", action: "nested" }, () => undefined),
      /ERR-STORE-005/,
    );
    const lockPath = path.join(requirementDir(controlDir, ID), "state.lock");
    assert.equal(existsSync(lockPath), true, "outer holder still owns the lock");
  });
  assert.equal(existsSync(path.join(requirementDir(controlDir, ID), "state.lock")), false);
  // Derived async work scheduled inside a finished critical section queues normally.
  let late;
  await withStateLock(controlDir, ID, () => {
    late = new Promise((resolve) =>
      setTimeout(() => {
        resolve(withStateLock(controlDir, ID, () => "late-ok"));
      }, 5),
    );
  });
  assert.equal(await late, "late-ok");
});

test("lock timeout reports ERR-STORE-001 with holder pid/session/path; stale and corrupt locks recover", async () => {
  const { controlDir } = makeRequirement();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const holder = withStateLock(
    controlDir,
    ID,
    async () => {
      const info = JSON.parse(
        readFileSync(path.join(requirementDir(controlDir, ID), "state.lock"), "utf8"),
      );
      assert.equal(info.pid, process.pid);
      assert.equal(info.sessionID, "ses_holder");
      assert.equal(typeof info.hostname, "string");
      assert.equal(typeof info.token, "string");
      assert.ok(info.acquiredAt);
      await gate;
    },
    { sessionID: "ses_holder" },
  );
  await sleep(20);
  let caught;
  try {
    await withStateLock(controlDir, ID, () => "never", { timeoutMs: 150 });
  } catch (error) {
    caught = error;
  }
  release();
  await holder;
  assert.ok(caught instanceof StateLockError);
  assert.equal(caught.code, "ERR-STORE-001");
  assert.match(caught.message, /ERR-STORE-001/);
  assert.match(caught.message, new RegExp(`pid=${process.pid}`));
  assert.match(caught.message, /ses_holder/);
  assert.ok(caught.message.includes("state.lock"));
  assert.equal(caught.holder?.sessionID, "ses_holder");

  // Stale lock: same host + dead pid is cleaned automatically.
  const lockPath = path.join(requirementDir(controlDir, ID), "state.lock");
  writeFileSync(
    lockPath,
    JSON.stringify({
      pid: 999999,
      hostname: os.hostname(),
      sessionID: "dead",
      token: "dead-token",
      acquiredAt: new Date().toISOString(),
    }),
  );
  assert.equal(await withStateLock(controlDir, ID, () => "recovered"), "recovered");
  assert.equal(existsSync(lockPath), false);

  // Corrupt lock: fresh corrupt lock is not deleted before staleMs; an old corrupt lock is cleaned.
  writeFileSync(lockPath, "not-json");
  await assert.rejects(
    () => withStateLock(controlDir, ID, () => "never", { timeoutMs: 120, staleMs: 60000 }),
    /ERR-STORE-001/,
  );
  assert.equal(existsSync(lockPath), true, "fresh corrupt lock must not be removed");
  const old = new Date(Date.now() - 10 * 60 * 1000);
  utimesSync(lockPath, old, old);
  assert.equal(
    await withStateLock(controlDir, ID, () => "cleaned", { timeoutMs: 1000, staleMs: 60000 }),
    "cleaned",
  );
  assert.equal(existsSync(lockPath), false);
});

test("release only removes the lock when the token still matches", async () => {
  const { controlDir } = makeRequirement();
  const lockPath = path.join(requirementDir(controlDir, ID), "state.lock");
  await withFileLock(lockPath, {}, () => {
    // Simulate the lock file having been replaced by another owner.
    writeFileSync(
      lockPath,
      JSON.stringify({
        pid: process.pid,
        hostname: os.hostname(),
        token: "other-owner",
        acquiredAt: new Date().toISOString(),
      }),
    );
  });
  assert.equal(existsSync(lockPath), true, "a foreign lock must not be deleted by this holder");
  assert.equal(JSON.parse(readFileSync(lockPath, "utf8")).token, "other-owner");
  unlinkSync(lockPath);
});

test("multiple processes incrementing the same requirement state keep an exact count", async () => {
  const { controlDir } = makeRequirement();
  const script = path.join(makeDir("dsh-state-lock-child-"), "child.mjs");
  const storeUrl = pathToFileURL(path.resolve(import.meta.dirname, "..", "lib", "store.js")).href;
  writeFileSync(
    script,
    [
      `import { withState } from ${JSON.stringify(storeUrl)};`,
      "const [controlDir, id, count] = process.argv.slice(2);",
      "for (let i = 0; i < Number(count); i += 1) {",
      "  await withState(controlDir, id, { actor: 'child', action: 'inc' }, (state) => {",
      "    state.autoDrive.continuations += 1;",
      "  });",
      "}",
    ].join("\n"),
    "utf8",
  );
  const processes = 3;
  const perProcess = 8;
  await Promise.all(
    Array.from({ length: processes }, () =>
      execFileAsync(process.execPath, [script, controlDir, ID, String(perProcess)], {
        stdio: "ignore",
      }),
    ),
  );
  const state = loadState(controlDir, ID);
  assert.equal(
    state.autoDrive.continuations,
    processes * perProcess,
    "every process increment must be preserved",
  );
  assert.equal(state.revision, processes * perProcess);
  const events = readEvents(controlDir, ID);
  assert.equal(events.filter((event) => event.action === "inc").length, processes * perProcess);
});

test("setStateLockOptions updates the module defaults", () => {
  try {
    setStateLockOptions({ timeoutMs: 1234, staleMs: 5678 });
    const options = getStateLockOptions();
    assert.equal(options.timeoutMs, 1234);
    assert.equal(options.staleMs, 5678);
  } finally {
    resetStateLockOptions();
  }
});
