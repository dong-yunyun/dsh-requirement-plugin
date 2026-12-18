// TODO 72 (J11): AGENTS.md user region preservation, overwrite confirmation (ERR-ART-022) and gate.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { canAdvance, agentsGuideBlocker } from "../lib/gates.js";
import { loadState } from "../lib/store.js";
import { AGENTS_MARKER, AGENTS_USER_START, AGENTS_USER_END } from "../lib/constants.js";
import { AGENTS_GUIDE, developmentState } from "./gate-fixtures.mjs";

const developer = { agent: "req-developer", sessionID: "ses_guide_dev" };

const USER_REGION = `\n${AGENTS_USER_START}\n人工备注：保留我的本地说明。\n${AGENTS_USER_END}\n`;

function firstGuide() {
  return `${AGENTS_GUIDE.replace(/\s+$/, "")}\n${USER_REGION}\n${AGENTS_MARKER}\n`;
}

test("agents-guide re-submission preserves the user region and does not fail the consistency gate", async () => {
  const fixture = developmentState({ mode: "simple", agentsGuide: firstGuide() });
  const { state, dir } = fixture;
  const agentsFile = path.join(dir, "AGENTS.md");
  // Simulate a manual edit inside the user region after the last registration.
  writeFileSync(
    agentsFile,
    readFileSync(agentsFile, "utf8").replace("保留我的本地说明。", "人工笔记已更新。"),
    "utf8",
  );
  assert.equal(agentsGuideBlocker(state), undefined, "user-region edits do not break the gate");

  const updated = `${AGENTS_GUIDE.replace("清理过的门禁夹具项目", "更新后的门禁夹具项目").replace(/\s+$/, "")}\n`;
  const text = await service.artifactAction(state.controlDir, developer, {
    requirementId: state.id,
    kind: "agents-guide",
    content: updated,
  });
  assert.match(text, /已提交 agents-guide/);
  const written = readFileSync(agentsFile, "utf8");
  assert.match(written, /人工笔记已更新。/, "existing user notes are preserved");
  assert.match(written, /更新后的门禁夹具项目/, "managed region is updated");
  assert.ok(written.includes(AGENTS_MARKER));
  const current = loadState(state.controlDir, state.id);
  assert.equal(agentsGuideBlocker(current), undefined, "gate passes after merge");
});

test("manual edits in the plugin-managed region require explicit overwrite=replace (ERR-ART-022)", async () => {
  const fixture = developmentState({ mode: "simple", agentsGuide: firstGuide() });
  const { state, dir } = fixture;
  const agentsFile = path.join(dir, "AGENTS.md");
  // Edit the managed region (outside the user region).
  writeFileSync(
    agentsFile,
    readFileSync(agentsFile, "utf8").replace("## 1. 项目概览", "## 1. 项目概览\n\n人工补充的管理区说明。"),
    "utf8",
  );
  const updated = `${AGENTS_GUIDE.replace("清理过的门禁夹具项目", "再次更新项目说明").replace(/\s+$/, "")}\n`;
  await assert.rejects(
    () =>
      service.artifactAction(state.controlDir, developer, {
        requirementId: state.id,
        kind: "agents-guide",
        content: updated,
      }),
    /ERR-ART-022/,
  );
  assert.match(readFileSync(agentsFile, "utf8"), /人工补充的管理区说明。/, "refused write keeps existing file");

  const replaced = await service.artifactAction(state.controlDir, developer, {
    requirementId: state.id,
    kind: "agents-guide",
    content: updated,
    overwrite: "replace",
  });
  assert.match(replaced, /overwrite=replace/);
  const written = readFileSync(agentsFile, "utf8");
  assert.ok(!written.includes("人工补充的管理区说明。"), "explicit replace overwrites the managed region");
  assert.match(written, /再次更新项目说明/);
});

test("the gate ignores the user region but still blocks a managed-region mismatch", () => {
  const fixture = developmentState({ mode: "simple", agentsGuide: firstGuide() });
  const { state, dir } = fixture;
  const agentsFile = path.join(dir, "AGENTS.md");
  writeFileSync(
    agentsFile,
    readFileSync(agentsFile, "utf8").replace("保留我的本地说明。", "另一条人工说明"),
    "utf8",
  );
  assert.equal(agentsGuideBlocker(state), undefined);
  // Managed region mismatch blocks.
  writeFileSync(
    agentsFile,
    readFileSync(agentsFile, "utf8").replace("## 5. 编码约束", "## 5. 编码约束\n\n擅自改动"),
    "utf8",
  );
  assert.match(agentsGuideBlocker(state), /不一致/);
  void canAdvance;
});
