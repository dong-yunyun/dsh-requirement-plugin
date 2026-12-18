// OPT-05 / TODO 23: state schema migration chain, normalization defaults, one-time backup and
// fail-closed future versions.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { loadState, saveState, stateFile, withState } from "../lib/store.js";
import { CURRENT_SCHEMA_VERSION, migrateState, normalizeState } from "../lib/migrations.js";
import { isLegacyRequirement, workflowVersionOf } from "../lib/workflow-version.js";

const ID = "REQ-20261218-010";

function makeDir(prefix = "dsh-migrations-") {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function legacyStateRaw(controlDir, codeDir, overrides = {}) {
  return {
    schemaVersion: 1,
    id: ID,
    title: "旧状态兼容",
    description: "旧状态兼容",
    type: "normal",
    proposer: "tester",
    controlDir,
    codeDir,
    branch: "main",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: 3,
    stage: "clarifying",
    status: "active",
    ...overrides,
  };
}

function writeLegacyState(raw) {
  const dir = path.join(raw.controlDir, ".requirements", raw.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "state.json"), JSON.stringify(raw, null, 2), "utf8");
  return path.join(dir, "state.json");
}

test("legacy state without new fields loads with defaults, maps workflowVersion to 1, and does not touch disk", () => {
  const controlDir = makeDir();
  const codeDir = makeDir();
  const raw = legacyStateRaw(controlDir, codeDir);
  const file = writeLegacyState(raw);
  const before = readFileSync(file, "utf8");

  const state = loadState(controlDir, ID);
  assert.deepEqual(state.questions, []);
  assert.deepEqual(state.reviews, []);
  assert.deepEqual(state.defects, []);
  assert.deepEqual(state.evidence, []);
  assert.deepEqual(state.changes, []);
  assert.deepEqual(state.escalations, []);
  assert.deepEqual(state.history, []);
  assert.deepEqual(state.scope, { frozen: false, baselineRequirementIds: [] });
  assert.deepEqual(state.feasibility, { conditions: [], confirmedByReviewer: false });
  assert.deepEqual(state.config, { commands: {}, autoDetected: false });
  assert.equal(state.gaAnalysis.status, "pending");
  assert.equal(state.autoDrive.enabled, false);
  assert.equal(state.mode, undefined);
  assert.equal(state.blockedOn, null);
  assert.equal(workflowVersionOf(state), 1);
  assert.equal(isLegacyRequirement(state), true);
  assert.equal(readFileSync(file, "utf8"), before, "loading must be read-only");
});

test("workflowVersion 2 is preserved and normalized defaults never invent values", () => {
  const normalized = normalizeState({ schemaVersion: 1, workflowVersion: 2, id: ID });
  assert.equal(normalized.workflowVersion, 2);
  assert.equal(isLegacyRequirement(normalized), false);
  const missing = normalizeState({ schemaVersion: 1, id: ID });
  assert.equal(missing.workflowVersion, 1);
  assert.equal(isLegacyRequirement(missing), true);
  assert.equal(CURRENT_SCHEMA_VERSION, 1);
});

test("injected 1→2 migration migrates on load, is idempotent, and saveState backs up the old file once", () => {
  const controlDir = makeDir();
  const codeDir = makeDir();
  const raw = legacyStateRaw(controlDir, codeDir);
  const file = writeLegacyState(raw);
  const original = readFileSync(file, "utf8");
  const migrations = [
    {
      id: "m002-add-change-batches",
      from: 1,
      to: 2,
      describe: "add marker",
      migrate: (input) => ({ ...input, migratedMarker: true }),
    },
  ];
  const migrated = loadState(controlDir, ID, { migrations });
  assert.equal(migrated.schemaVersion, 2);
  assert.equal(migrated.migratedMarker, true);
  assert.equal(readFileSync(file, "utf8"), original, "loadState must not write");
  assert.equal(migrateState(raw, { migrations }).migrated, true);
  assert.deepEqual(migrateState(raw, { migrations }).applied, ["m002-add-change-batches"]);
  // Re-running the migration over an already-migrated state is a no-op.
  assert.equal(migrateState(migrated, { migrations }).migrated, false);

  // Saving migrated state creates state.json.bak-v1 with the original content exactly once.
  saveState(migrated);
  const backup = `${file}.bak-v1`;
  assert.ok(existsSync(backup), "old state must be backed up before writing the new schema");
  assert.equal(readFileSync(backup, "utf8"), original);
  assert.equal(loadState(controlDir, ID, { migrations }).schemaVersion, 2);

  writeFileSync(backup, "sentinel");
  saveState(loadState(controlDir, ID, { migrations }));
  assert.equal(readFileSync(backup, "utf8"), "sentinel", "backup must not be rewritten");
});

test("withState supports an injected migration chain and persists through the compatibility path", async () => {
  const controlDir = makeDir();
  const codeDir = makeDir();
  writeLegacyState(legacyStateRaw(controlDir, codeDir));
  const migrations = [
    { id: "m002", from: 1, to: 2, describe: "x", migrate: (input) => ({ ...input, migratedMarker: true }) },
  ];
  await withState(
    controlDir,
    ID,
    { actor: "system", action: "migrate.save" },
    (state) => {
      state.title = "迁移后";
    },
    { migrations },
  );
  const backup = `${stateFile(controlDir, ID)}.bak-v1`;
  assert.ok(existsSync(backup));
  const onDisk = JSON.parse(readFileSync(stateFile(controlDir, ID), "utf8"));
  assert.equal(onDisk.schemaVersion, 2);
  assert.equal(onDisk.title, "迁移后");
  assert.equal(onDisk.migratedMarker, true);
});

test("future schema versions, migration failures and corrupt JSON fail closed without touching the file", () => {
  const controlDir = makeDir();
  const codeDir = makeDir();
  const future = legacyStateRaw(controlDir, codeDir, { schemaVersion: 99 });
  const file = writeLegacyState(future);
  const before = readFileSync(file, "utf8");
  assert.throws(
    () => loadState(controlDir, ID),
    (error) => error.code === "ERR-STORE-002" && /更新版本/.test(error.message),
  );
  assert.equal(readFileSync(file, "utf8"), before);

  const failingMigrations = [
    {
      id: "m002-broken",
      from: 1,
      to: 2,
      describe: "throw",
      migrate: () => {
        throw new Error("boom");
      },
    },
  ];
  const okState = legacyStateRaw(controlDir, codeDir);
  writeFileSync(file, JSON.stringify(okState, null, 2));
  const okBefore = readFileSync(file, "utf8");
  assert.throws(
    () => loadState(controlDir, ID, { migrations: failingMigrations }),
    (error) => error.code === "ERR-STORE-002" && /boom/.test(error.message),
  );
  assert.equal(readFileSync(file, "utf8"), okBefore, "failed migration must not alter the file");

  writeFileSync(file, "{not-json");
  assert.throws(() => loadState(controlDir, ID), /状态文件损坏/);
});

test("saveState expectedRevision refuses a stale write with ERR-STORE-003", () => {
  const controlDir = makeDir();
  const codeDir = makeDir();
  writeLegacyState(legacyStateRaw(controlDir, codeDir, { revision: 5 }));
  const state = loadState(controlDir, ID);
  assert.throws(
    () => saveState(state, { expectedRevision: 4 }),
    (error) => error.code === "ERR-STORE-003" && /revision/.test(error.message),
  );
  state.title = "ok";
  saveState(state, { expectedRevision: 5 });
  assert.equal(loadState(controlDir, ID).title, "ok");
});
