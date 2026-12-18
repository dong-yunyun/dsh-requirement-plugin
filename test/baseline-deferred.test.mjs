// TODO 94: baseline-deferred targets — auto defer at baseline, mandatory final verification.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import {
  deferredBaselineBlockers,
  validateDeferredDeclarations,
} from "../lib/baseline-policy.js";

process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;

const lead = { agent: "req-lead", sessionID: "ses_bdef_lead" };
const developer = { agent: "req-developer", sessionID: "ses_bdef_dev" };

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

async function makeRequirement() {
  const controlDir = mkdtempSync(path.join(os.tmpdir(), "dsh-bdef-control-"));
  const codeDir = mkdtempSync(path.join(os.tmpdir(), "dsh-bdef-code-"));
  git(codeDir, "init");
  git(codeDir, "config", "user.email", "test@example.com");
  git(codeDir, "config", "user.name", "Test User");
  writeFileSync(path.join(codeDir, "package.json"), JSON.stringify({ type: "module" }), "utf8");
  writeFileSync(path.join(codeDir, "index.js"), "export const answer = 42;\n", "utf8");
  git(codeDir, "add", ".");
  git(codeDir, "commit", "-m", "base");
  const created = await service.createRequirement(controlDir, lead, {
    description: "基线后置目标测试",
    codeDir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  const state = loadState(controlDir, id);
  state.stage = "development";
  saveState(state);
  return { controlDir, codeDir, id };
}

const BASE_COMMANDS = {
  build: 'node -e "process.exit(0)"',
  unit: 'node -e "process.exit(0)"',
  functional: 'node -e "process.exit(0)"',
};

test("declared target missing at baseline: command skipped, triage completes, final gate requires target + evidence", async () => {
  const { controlDir, codeDir, id } = await makeRequirement();
  const target = "test/unit/feature.test.mjs";
  await service.configureCommands(controlDir, lead, {
    requirementId: id,
    commands: {
      ...BASE_COMMANDS,
      unit: `node --test ${target}`,
    },
    baselineDeferred: [
      { command: "unit", targets: [target], reason: "本需求新增单元测试文件，基线时尚不存在", createdBy: "FP-001" },
    ],
  });
  // Duplicate declaration at dev-start for the same command/target is merged/deduped.
  const started = await service.startDevelopment(controlDir, developer, {
    requirementId: id,
    deferredBaselineCommands: [
      { command: "unit", targets: [target], reason: "本需求新增单元测试文件，基线时尚不存在", createdBy: "FP-001" },
    ],
  });
  assert.match(started, /已开始开发/);
  assert.match(started, /基线后置/);
  assert.match(started, /最终验证必须通过/);
  let state = loadState(controlDir, id);
  assert.ok(state.developmentStartedAt, "development starts even though unit was deferred");
  assert.equal(state.baselineTriage.completed, true);
  assert.equal(state.baselineTriage.failures.some((item) => item.name === "unit"), false);
  assert.equal(state.evidence.some((item) => item.baseline && item.kind === "unit"), false);
  assert.equal(state.baselineTriage.deferred.length, 1);
  assert.equal(state.baselineTriage.deferred[0].status, "pending");
  assert.deepEqual(state.baselineTriage.deferred[0].missingTargetsAtBaseline, [target]);
  assert.ok(
    deferredBaselineBlockers(state).some((item) => item.includes("ERR-BASE-002")),
    deferredBaselineBlockers(state).join(" | "),
  );

  // Target created but no current evidence -> ERR-BASE-003.
  mkdirSync(path.join(codeDir, "test", "unit"), { recursive: true });
  writeFileSync(
    path.join(codeDir, target),
    "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('passes', () => assert.equal(1, 1));\n",
    "utf8",
  );
  state = loadState(controlDir, id);
  assert.ok(
    deferredBaselineBlockers(state).some((item) => item.includes("ERR-BASE-003")),
    deferredBaselineBlockers(state).join(" | "),
  );

  // Run unit verification: evidence is current + passing -> promoted to verified; blockers clear.
  const verified = await service.verify(controlDir, developer, { requirementId: id, names: ["unit"] });
  assert.match(verified, /exit=0/);
  state = loadState(controlDir, id);
  assert.equal(state.baselineTriage.deferred[0].status, "verified");
  assert.ok(state.baselineTriage.deferred[0].evidenceId);
  assert.deepEqual(deferredBaselineBlockers(state), []);
  const events = service.readEventsForTest
    ? []
    : [];
  void events;
});

test("target existing at baseline runs normally (failure follows expected triage, never auto-deferred)", async () => {
  const { controlDir, codeDir, id } = await makeRequirement();
  const target = "test/unit/existing.test.mjs";
  mkdirSync(path.join(codeDir, "test", "unit"), { recursive: true });
  writeFileSync(path.join(codeDir, target), "export const x = 1;\n", "utf8");
  git(codeDir, "add", ".");
  git(codeDir, "commit", "-m", "test target already exists");
  await service.configureCommands(controlDir, lead, {
    requirementId: id,
    commands: {
      build: 'node -e "process.exit(0)"',
      unit: 'node -e "process.exit(1)"',
      functional: 'node -e "process.exit(0)"',
    },
    baselineDeferred: [
      { command: "unit", targets: [target], reason: "声明了但其实已存在，应正常执行" },
    ],
  });
  const first = await service.startDevelopment(controlDir, developer, { requirementId: id });
  assert.match(first, /基线分诊未完成/);
  let state = loadState(controlDir, id);
  assert.equal(state.baselineTriage.deferred, undefined, "no deferred record when target exists");
  assert.equal(state.baselineTriage.failures.some((item) => item.name === "unit"), true);
  assert.ok(state.evidence.some((item) => item.baseline && item.kind === "unit"));

  const second = await service.startDevelopment(controlDir, developer, {
    requirementId: id,
    baselineExpectedFailures: ["unit"],
    baselineReason: "真实预期失败",
  });
  assert.match(second, /已开始开发/);
  state = loadState(controlDir, id);
  assert.equal(state.baselineTriage.completed, true);
});

test("deferred declarations are validated (targeted/unconfigured/path/glob/reason/same target two commands)", async () => {
  const { controlDir, id } = await makeRequirement();
  await assert.rejects(
    () =>
      service.configureCommands(controlDir, lead, {
        requirementId: id,
        commands: BASE_COMMANDS,
        baselineDeferred: [{ command: "targeted", targets: ["test/a.mjs"], reason: "x 不可延后" }],
      }),
    /ERR-BASE-004/,
  );
  await assert.rejects(
    () =>
      service.configureCommands(controlDir, lead, {
        requirementId: id,
        commands: BASE_COMMANDS,
        baselineDeferred: [{ command: "smoke", targets: ["test/a.mjs"], reason: "未配置命令" }],
      }),
    /ERR-BASE-001/,
  );
  await assert.rejects(
    () =>
      service.configureCommands(controlDir, lead, {
        requirementId: id,
        commands: BASE_COMMANDS,
        baselineDeferred: [{ command: "unit", targets: ["../escape.mjs"], reason: "非法路径测试" }],
      }),
    /ERR-BASE-001/,
  );
  await assert.rejects(
    () =>
      service.configureCommands(controlDir, lead, {
        requirementId: id,
        commands: BASE_COMMANDS,
        baselineDeferred: [{ command: "unit", targets: ["test/*.test.mjs"], reason: "glob 不支持" }],
      }),
    /ERR-BASE-001/,
  );
  await assert.rejects(
    () =>
      service.configureCommands(controlDir, lead, {
        requirementId: id,
        commands: BASE_COMMANDS,
        baselineDeferred: [{ command: "unit", targets: ["docs/REQ-1/x.md"], reason: "过程目录目标" }],
      }),
    /ERR-BASE-001/,
  );
  await assert.rejects(
    () =>
      service.configureCommands(controlDir, lead, {
        requirementId: id,
        commands: BASE_COMMANDS,
        baselineDeferred: [{ command: "unit", targets: ["test/a.mjs"], reason: "TBD" }],
      }),
    /ERR-BASE-001/,
  );
  await assert.rejects(
    () =>
      service.configureCommands(controlDir, lead, {
        requirementId: id,
        commands: BASE_COMMANDS,
        baselineDeferred: [
          { command: "unit", targets: ["test/a.mjs"], reason: "同一目标声明" },
          { command: "functional", targets: ["test/a.mjs"], reason: "同一目标声明" },
        ],
      }),
    /ERR-BASE-001/,
  );
  const state = loadState(controlDir, id);
  assert.equal(state.config.baselineDeferred, undefined, "invalid declarations never write state");
});

test("legacy states without deferred records have no deferred blockers", () => {
  const state = {
    schemaVersion: 1,
    workflowVersion: 1,
    id: "REQ-20261218-099",
    type: "normal",
    stage: "development",
    controlDir: "/tmp",
    codeDir: "/tmp",
    scope: { frozen: false, baselineRequirementIds: [] },
    feasibility: { conditions: [], confirmedByReviewer: false },
    artifacts: {},
    questions: [],
    reviews: [],
    defects: [],
    evidence: [],
    changes: [],
    escalations: [],
    config: { commands: {}, autoDetected: false },
    gaAnalysis: { status: "pending", itemIds: [], attempts: 0 },
    autoDrive: {
      enabled: false,
      paused: false,
      continuations: 0,
      noProgressCount: 0,
      lastRevision: 0,
      lastStage: "",
    },
    history: [],
  };
  assert.deepEqual(deferredBaselineBlockers(state), []);
  const check = validateDeferredDeclarations(state, undefined);
  assert.equal(check.ok, true);
});
