// TODO 49: optional high-risk test-design left shift (§3.7). Default off; risk + high-risk only.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { CONFIG_DEFAULTS } from "../index.js";
import { leftShiftEligible, leftShiftPolicyOf } from "../lib/test-design-leftshift.js";

process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;
const lead = { agent: "req-lead", sessionID: "ses_ls_lead" };
const developer = { agent: "req-developer", sessionID: "ses_ls_dev" };

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}
function writeFile(root, relative, content) {
  const file = path.join(root, ...relative.split("/"));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
}

const SIMPLE_P0 = `# 简易设计

## 1. 功能需求
| ID | 描述 | 优先级 |
|---|---|---|
| REQ-001 | 高风险能力 | P0 |
`;
const SIMPLE_P1 = SIMPLE_P0.replace("| P0 |", "| P1 |");

async function makeReq({ config, type = "normal", simpleDesign = SIMPLE_P0 } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-leftshift-"));
  git(dir, "init");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "T");
  writeFile(dir, "package.json", JSON.stringify({ type: "module" }));
  git(dir, "add", ".");
  git(dir, "commit", "-m", "base");
  const created = await service.createRequirement(
    dir,
    config ? { ...lead, config } : lead,
    { description: "左移测试", codeDir: dir, type, autoDrive: false },
  );
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  const state = loadState(dir, id);
  const designPath = path.join(dir, ".requirements", id, "simple-design.md");
  writeFileSync(designPath, simpleDesign, "utf8");
  state.artifacts["simple-design"] = {
    kind: "simple-design",
    path: designPath,
    sha256: "x",
    submittedAt: new Date().toISOString(),
    submittedBy: "req-designer-p2",
    version: 1,
    format: "markdown",
  };
  state.stage = "development";
  state.developmentStartedAt = undefined;
  state.reviews.push({
    stage: "simple_review",
    round: 1,
    artifactKind: "simple-design",
    artifactHash: "x",
    requiredReviewers: ["req-quality-reviewer"],
    submissions: [],
    findings: [],
    observations: [],
    status: "approved",
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  saveState(state);
  return { dir, id, state: loadState(dir, id) };
}

test("config defaults: testDesignLeftShift off, policy strict", () => {
  assert.equal(CONFIG_DEFAULTS.testDesignLeftShift, "off");
  assert.equal(CONFIG_DEFAULTS.policy, "strict");
});

test("leftShiftEligible: P0 / release-blocker / hotfix only", () => {
  assert.equal(leftShiftEligible({ type: "hotfix", artifacts: {} }), true);
  assert.equal(
    leftShiftEligible({
      type: "normal",
      artifacts: {},
    }),
    false,
  );
});

test("start_left_shift: risk + P0 design approved in pre-development development sets phase/isolation", async () => {
  const project = await makeReq({ config: { testDesignLeftShift: "risk" } });
  const state = loadState(project.dir, project.id);
  assert.equal(leftShiftPolicyOf(state), "risk");
  // Non-lead is rejected.
  await assert.rejects(
    () =>
      service.testDesignAction(project.dir, developer, {
        requirementId: project.id,
        action: "start_left_shift",
        reason: "尝试越权左移",
      }),
    /req-lead|主控|角色/,
  );
  // Reason is required.
  await assert.rejects(
    () =>
      service.testDesignAction(project.dir, lead, {
        requirementId: project.id,
        action: "start_left_shift",
        reason: "x",
      }),
    /ERR-TEST-071/,
  );
  const result = await service.testDesignAction(project.dir, lead, {
    requirementId: project.id,
    action: "start_left_shift",
    reason: "高风险需求左移测试设计",
  });
  assert.match(result, /已开启高风险测试设计左移/);
  const updated = loadState(project.dir, project.id);
  assert.equal(updated.stage, "development");
  assert.equal(updated.testDesignLeftShift, true);
  assert.equal(updated.testDesignPhase, "design-isolation");
  // Repeating is rejected.
  await assert.rejects(
    () =>
      service.testDesignAction(project.dir, lead, {
        requirementId: project.id,
        action: "start_left_shift",
        reason: "重复左移测试",
      }),
    /ERR-TEST-071/,
  );
});

test("start_left_shift: default off, ordinary requirement and development-started are rejected", async () => {
  // Default config = off (creation snapshot).
  const offProject = await makeReq();
  assert.equal(leftShiftPolicyOf(loadState(offProject.dir, offProject.id)), "off");
  await assert.rejects(
    () =>
      service.testDesignAction(offProject.dir, lead, {
        requirementId: offProject.id,
        action: "start_left_shift",
        reason: "默认关闭时尝试左移",
      }),
    /ERR-TEST-071/,
  );
  // risk config but ordinary (P1) requirement is rejected.
  const ordinary = await makeReq({ config: { testDesignLeftShift: "risk" }, simpleDesign: SIMPLE_P1 });
  await assert.rejects(
    () =>
      service.testDesignAction(ordinary.dir, lead, {
        requirementId: ordinary.id,
        action: "start_left_shift",
        reason: "普通需求尝试左移",
      }),
    /ERR-TEST-071/,
  );
  // Development already started -> rejected.
  const started = await makeReq({ config: { testDesignLeftShift: "risk" } });
  const state = loadState(started.dir, started.id);
  state.developmentStartedAt = new Date().toISOString();
  saveState(state);
  await assert.rejects(
    () =>
      service.testDesignAction(started.dir, lead, {
        requirementId: started.id,
        action: "start_left_shift",
        reason: "开发已开始后尝试左移",
      }),
    /ERR-TEST-071/,
  );
  // off behavior stays exactly the default: no left shift / no phase change.
  const finalState = loadState(started.dir, started.id);
  assert.notEqual(finalState.testDesignLeftShift, true);
});
