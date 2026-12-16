// IMP-0027 / IMP-0039: verification configuration self-check and baseline triage before development.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { canAdvance } from "../lib/gates.js";
import { developmentState } from "./gate-fixtures.mjs";

process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;

const lead = { agent: "req-lead", sessionID: "ses_triage_lead" };
const developer = { agent: "req-developer", sessionID: "ses_triage_dev" };

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

async function makeRequirementInDevelopment() {
  const controlDir = mkdtempSync(path.join(os.tmpdir(), "dsh-triage-control-"));
  const codeDir = mkdtempSync(path.join(os.tmpdir(), "dsh-triage-code-"));
  git(codeDir, "init");
  git(codeDir, "config", "user.email", "test@example.com");
  git(codeDir, "config", "user.name", "Test User");
  writeFileSync(path.join(codeDir, "package.json"), JSON.stringify({ type: "module" }), "utf8");
  writeFileSync(path.join(codeDir, "index.js"), "export const answer = 42;\n", "utf8");
  git(codeDir, "add", ".");
  git(codeDir, "commit", "-m", "base");
  const created = await service.createRequirement(controlDir, lead, {
    description: "基线分诊需求",
    codeDir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  const state = loadState(controlDir, id);
  state.stage = "development";
  saveState(state);
  return { controlDir, codeDir, id };
}

test("req_config rejects unknown slots, malformed commands and unresolvable executables", async () => {
  const { controlDir, id } = await makeRequirementInDevelopment();
  await assert.rejects(
    () =>
      service.configureCommands(controlDir, lead, {
        requirementId: id,
        commands: { unknownSlot: "echo ok" },
      }),
    /未知验证命令槽位/,
  );
  await assert.rejects(
    () =>
      service.configureCommands(controlDir, lead, {
        requirementId: id,
        commands: { build: "definitely-not-a-real-tool-xyz --version" },
      }),
    /可执行工具不存在或不可解析/,
  );
  await assert.rejects(
    () =>
      service.configureCommands(controlDir, lead, {
        requirementId: id,
        commands: { build: "echo ok\necho extra" },
      }),
    /换行或控制字符/,
  );
  await assert.rejects(
    () =>
      service.configureCommands(controlDir, lead, {
        requirementId: id,
        commands: { build: "echo \"unterminated" },
      }),
    /引号不配对/,
  );
});

test("req_dev_start blocks missing required slots and unparseable commands", async () => {
  const { controlDir, id } = await makeRequirementInDevelopment();
  await service.configureCommands(controlDir, lead, {
    requirementId: id,
    commands: { functional: 'node -e "process.exit(0)"' },
  });
  await assert.rejects(
    () => service.startDevelopment(controlDir, developer, { requirementId: id }),
    /缺少必需验证命令槽位：build/,
  );
  let state = loadState(controlDir, id);
  assert.equal(state.developmentStartedAt, undefined, "configuration failure must not start development");

  state.config.commands = {
    ...state.config.commands,
    build: 'node -e "process.exit(0)"',
    unit: 'node -e "process.exit(0)"',
    functional: "not-a-real-executable-zzz",
  };
  saveState(state);
  await assert.rejects(
    () => service.startDevelopment(controlDir, developer, { requirementId: id }),
    /可执行工具不存在或不可解析/,
  );
  state = loadState(controlDir, id);
  assert.equal(state.developmentStartedAt, undefined);
});

test("an unannotated baseline failure leaves triage incomplete and blocks the development gate; annotating it completes triage", async () => {
  const { controlDir, id } = await makeRequirementInDevelopment();
  await service.configureCommands(controlDir, lead, {
    requirementId: id,
    commands: {
      build: 'node -e "process.exit(0)"',
      unit: 'node -e "process.exit(0)"',
      functional: 'node -e "process.exit(1)"',
    },
  });

  const first = await service.startDevelopment(controlDir, developer, { requirementId: id });
  assert.match(first, /基线分诊未完成/);
  let state = loadState(controlDir, id);
  assert.equal(state.developmentStartedAt, undefined);
  assert.ok(state.baselineTriage);
  assert.equal(state.baselineTriage.completed, false);
  assert.equal(state.baselineTriage.configOk, true);
  const unannotated = state.baselineTriage.failures.find((item) => item.name === "functional");
  assert.ok(unannotated);
  assert.equal(unannotated.expected, false);
  assert.ok(
    canAdvance(state).blockers.some((item) => item.includes("基线分诊未完成")),
    canAdvance(state).blockers.join(" | "),
  );

  const second = await service.startDevelopment(controlDir, developer, {
    requirementId: id,
    baselineExpectedFailures: ["functional"],
    baselineReason: "基线上功能测试尚未建立，属预期失败",
  });
  assert.match(second, /已开始开发/);
  state = loadState(controlDir, id);
  assert.ok(state.developmentStartedAt);
  assert.equal(state.baselineTriage.completed, true);
  assert.equal(state.baselineTriage.configOk, true);
  const annotated = state.baselineTriage.failures.find((item) => item.name === "functional");
  assert.equal(annotated.expected, true);
  assert.match(annotated.reason, /预期失败/);
  assert.ok(
    canAdvance(state).blockers.every((item) => !item.includes("基线分诊")),
    canAdvance(state).blockers.join(" | "),
  );
});

test("legacy states without baselineTriage are treated as not triaged and block development", () => {
  const fixture = developmentState();
  const state = fixture.state;
  delete state.baselineTriage;
  assert.ok(
    canAdvance(state).blockers.some((item) => item.includes("尚未完成基线分诊")),
    canAdvance(state).blockers.join(" | "),
  );

  const incomplete = developmentState({
    overrides: {
      baselineTriage: {
        completed: false,
        configOk: true,
        failures: [{ name: "functional", exitCode: 1, expected: false }],
      },
    },
  }).state;
  assert.ok(
    canAdvance(incomplete).blockers.some((item) => item.includes("基线分诊未完成")),
  );

  const completed = developmentState({
    overrides: {
      baselineTriage: {
        completed: true,
        configOk: true,
        failures: [{ name: "functional", exitCode: 1, expected: true, reason: "预期失败" }],
      },
    },
  }).state;
  assert.equal(canAdvance(completed).ok, true, canAdvance(completed).blockers.join(" | "));
});
