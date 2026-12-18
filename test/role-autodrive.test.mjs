// TODO 72 (J11): lead preset fail-closed, leadPresets config, autodrive budgets and resume semantics.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { ROLES, roleForPreset, isRequirementPreset } from "../roles.js";
import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";

const lead = { agent: "req-lead", sessionID: "ses_role_lead" };

test("roleForPreset maps only roster presets and explicit leadPresets; unknown/missing fail closed", () => {
  for (const entry of ROLES) {
    assert.equal(roleForPreset(entry.preset), entry.role);
    assert.equal(isRequirementPreset(entry.preset), true);
  }
  assert.equal(roleForPreset("standard"), null);
  assert.equal(roleForPreset(undefined), null);
  assert.equal(roleForPreset(""), null);
  assert.equal(roleForPreset("custom-main"), null);
  assert.equal(roleForPreset("custom-main", { leadPresets: ["custom-main"] }), "req-lead");
  assert.equal(isRequirementPreset("custom-main"), false);
});

test("cordis.patch.yml declares every roster preset (generated from roles.js)", () => {
  const patch = readFileSync(new URL("../cordis.patch.yml", import.meta.url), "utf8");
  for (const entry of ROLES) {
    assert.ok(patch.includes(`id: preset-${entry.preset}`), `cordis.patch.yml misses ${entry.preset}`);
  }
});

test("req_drive resume resets stage budget but keeps the total hard cap unless resetTotal=true", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-role-drive-"));
  writeFileSync(path.join(dir, "package.json"), "{}", "utf8");
  const created = await service.createRequirement(dir, lead, {
    description: "续跑预算测试",
    codeDir: dir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  const state = loadState(dir, id);
  state.autoDrive.paused = true;
  state.autoDrive.continuations = 7;
  state.autoDrive.stageContinuations = 3;
  state.autoDrive.pauseReason = "stage-budget";
  saveState(state);

  await service.driveAction(dir, lead, { requirementId: id, action: "resume" });
  let current = loadState(dir, id);
  assert.equal(current.autoDrive.paused, false);
  assert.equal(current.autoDrive.stageContinuations, 0);
  assert.equal(current.autoDrive.continuations, 7, "resume does not reset the total hard cap");
  assert.equal(current.autoDrive.pauseReason, "");

  await service.driveAction(dir, lead, { requirementId: id, action: "resume", resetTotal: true });
  current = loadState(dir, id);
  assert.equal(current.autoDrive.continuations, 0, "explicit resetTotal clears the total counter");
});
