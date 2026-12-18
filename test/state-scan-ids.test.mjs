// J9 / TODO 70: corrupted requirement state is explicit (ERR-STORE-010), never skipped or treated
// as absent; requirement IDs are allocated from directory names/persistent sequence and never
// reused; existing directories are never overwritten (ERR-STORE-011); concurrent creates are atomic.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import {
  createRequirementState,
  loadState,
  resolveRequirementId,
  scanStates,
  stateFile,
} from "../lib/store.js";
import { sequenceFilePath } from "../lib/requirement-ids.js";
import { makeRepo } from "./gate-fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_scan_lead" };

function makeDir(prefix = "dsh-scan-") {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function idOf(text) {
  const match = /REQ-\d{8}-\d{3}/.exec(text);
  assert.ok(match, `no requirement id in: ${text}`);
  return match[0];
}

async function create(controlDir, codeDir, description = "扫描测试") {
  const text = await service.createRequirement(controlDir, lead, {
    description,
    codeDir,
    autoDrive: false,
  });
  return { id: idOf(text), text };
}

test("corrupted state is reported with ERR-STORE-010, never causes ID reuse, and is never overwritten", async () => {
  const controlDir = makeDir("dsh-scan-control-");
  const { dir: codeDir } = makeRepo();
  const first = await create(controlDir, codeDir, "第一条需求");
  const corruptFile = stateFile(controlDir, first.id);
  const originalCorrupt = "{broken json";
  writeFileSync(corruptFile, originalCorrupt, "utf8");

  const scan = scanStates(controlDir);
  assert.equal(scan.states.length, 0);
  assert.equal(scan.corrupted.length, 1);
  assert.equal(scan.corrupted[0].id, first.id);
  assert.equal(scan.corrupted[0].code, "ERR-STORE-010");
  assert.match(scan.corrupted[0].error, /损坏/);

  // A new requirement gets the next id; the corrupted directory is left untouched.
  const second = await create(controlDir, codeDir, "第二条需求");
  assert.notEqual(second.id, first.id, "must not reuse the corrupted requirement id");
  assert.equal(Number(second.id.slice(-3)), Number(first.id.slice(-3)) + 1);
  assert.equal(readFileSync(corruptFile, "utf8"), originalCorrupt);
  assert.match(second.text, /ERR-STORE-010/);
  assert.match(second.text, new RegExp(first.id));
  assert.equal(loadState(controlDir, second.id).id, second.id);

  // Listing/status surface the corrupted directory explicitly.
  const listing = await service.listRequirements(controlDir);
  assert.match(listing, /无法读取的需求目录/);
  assert.match(listing, /ERR-STORE-010/);
  assert.match(listing, new RegExp(first.id));
  assert.match(listing, new RegExp(second.id));
  const status = service.getStatus(controlDir, undefined, lead.sessionID);
  assert.match(status, new RegExp(second.id));
  assert.match(status, /ERR-STORE-010/);
  assert.match(status, new RegExp(first.id));

  // resolveRequirementId must not treat the corrupted directory as "does not exist".
  const emptyControl = makeDir("dsh-scan-control-empty-");
  const { dir: codeDir2 } = makeRepo();
  const only = await create(emptyControl, codeDir2, "将损坏的需求");
  writeFileSync(stateFile(emptyControl, only.id), "{oops", "utf8");
  assert.throws(
    () => resolveRequirementId(emptyControl),
    (error) => new RegExp(`无法读取的需求目录[\\s\\S]*${only.id}`).test(error.message),
  );
});

test("requirement IDs are monotonic from directory names and survive a missing sequence file", async () => {
  const controlDir = makeDir("dsh-scan-seq-");
  const { dir: codeDir } = makeRepo();
  const first = await create(controlDir, codeDir, "序列一");
  const second = await create(controlDir, codeDir, "序列二");
  assert.equal(Number(second.id.slice(-3)), Number(first.id.slice(-3)) + 1);
  assert.ok(existsSync(sequenceFilePath(controlDir)), "persistent sequence file is written");
  rmSync(sequenceFilePath(controlDir), { force: true });
  // Even with the sequence file removed and the latest state corrupted, the directory name bounds
  // the next ID (no reuse/overwrite).
  writeFileSync(stateFile(controlDir, second.id), "{bad", "utf8");
  const third = await create(controlDir, codeDir, "序列三");
  assert.equal(Number(third.id.slice(-3)), Number(second.id.slice(-3)) + 1);
  assert.equal(readFileSync(stateFile(controlDir, second.id), "utf8"), "{bad");
});

test("concurrent req_create calls allocate distinct IDs without collisions", async () => {
  const controlDir = makeDir("dsh-scan-concurrent-");
  const { dir: codeDir } = makeRepo();
  const results = await Promise.all(
    Array.from({ length: 5 }, (_, index) => create(controlDir, codeDir, `并发需求 ${index}`)),
  );
  const ids = results.map((entry) => entry.id);
  assert.equal(new Set(ids).size, 5, `ids must be unique: ${ids.join(", ")}`);
  for (const id of ids) {
    const state = loadState(controlDir, id);
    assert.equal(state.id, id);
    assert.equal(state.status, "active");
  }
  const scan = scanStates(controlDir);
  assert.equal(scan.corrupted.length, 0);
  assert.equal(scan.states.length, 5);
});

test("createRequirementState refuses an existing directory with ERR-STORE-011", async () => {
  const controlDir = makeDir("dsh-scan-existing-");
  const { dir: codeDir } = makeRepo();
  const { id } = await create(controlDir, codeDir);
  assert.throws(
    () =>
      createRequirementState({
        controlDir,
        codeDir,
        id,
        title: "覆盖尝试",
        description: "覆盖尝试",
        type: "normal",
        proposer: "tester",
        branch: "main",
        autoDrive: false,
      }),
    (error) => error.code === "ERR-STORE-011" && /拒绝覆盖/.test(error.message),
  );
});
