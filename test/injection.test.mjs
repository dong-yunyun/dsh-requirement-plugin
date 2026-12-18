// OPT-12 (TODO 30): command/targets injection hardening and verification-config trust boundary.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { applyTargets, formatTarget } from "../lib/service/dev.js";
import { setShellRunner } from "../lib/shell-run.js";
import { validateVerificationCommand } from "../lib/config-check.js";
import { loadState, saveState } from "../lib/store.js";
import { developmentState } from "./gate-fixtures.mjs";

process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;
const developer = { agent: "req-developer", sessionID: "ses_injection_dev" };

test("formatTarget rejects flag-like, newline, oversized and shell-metacharacter targets", () => {
  assert.throws(() => formatTarget("--test-name-pattern=x"), /不能以 - 开头/);
  assert.throws(() => formatTarget("-x"), /不能以 - 开头/);
  assert.throws(() => formatTarget("a\nb"), /控制字符/);
  assert.throws(() => formatTarget("a\0b"), /控制字符/);
  assert.throws(() => formatTarget("x".repeat(513)), /过长/);
  for (const unsafe of [
    "a; rm -rf /",
    "$(whoami)",
    "`id`",
    "a|cat",
    "a&b",
    "a>b",
    "a\"b",
    "a'b",
    "a$b",
    "a{b}",
  ]) {
    assert.throws(() => formatTarget(unsafe), /不安全/, `expected rejection for ${unsafe}`);
  }
  // Legal targets: plain paths, names with spaces (quoted) and Chinese test names (quoted).
  assert.equal(formatTarget("tests/a.test.mjs"), "tests/a.test.mjs");
  assert.equal(formatTarget("test name with space"), '"test name with space"');
  assert.equal(formatTarget("测试 名称"), '"测试 名称"');
});

test("applyTargets substitutes once, quotes safely, and re-checks the synthesized command", () => {
  assert.equal(
    applyTargets("node --test {targets}", ["tests/a.case", "tests/b.case"]),
    "node --test tests/a.case tests/b.case",
  );
  assert.equal(applyTargets("node --test", ["tests/a.case"]), "node --test tests/a.case");
  assert.throws(() => applyTargets("node --test {targets}", []), /非空/);
  assert.throws(() => applyTargets("node --test {targets}", ["tests/a; rm -rf /"]), /不安全/);
  assert.throws(() => applyTargets("node --test {targets}", ["tests/a\nb"]), /控制字符/);
  const spaced = applyTargets("node --test {targets}", ["tests/a.test.mjs", "测试 用例"]);
  assert.equal(spaced, 'node --test tests/a.test.mjs "测试 用例"');
  // The synthesized command is validated again: an unresolvable executable is refused.
  assert.throws(
    () => applyTargets("definitely-not-a-real-tool-xyz {targets}", ["tests/a.case"]),
    /合成命令|可执行工具/,
  );
});

test("verify rejects injected targets before executing anything", async () => {
  const { state } = developmentState();
  state.config.commands = { targeted: "node --test {targets}" };
  saveState(state);
  const calls = [];
  setShellRunner(async (command, cwd) => {
    calls.push({ command, cwd });
    return { exitCode: 0, durationMs: 1, stdout: "ok", stderr: "" };
  });
  try {
    for (const bad of [
      "--test-name-pattern=x",
      "tests/a; rm -rf /",
      "$(whoami)",
      "`id`",
      "tests/a|cat",
      "tests/a\nb",
    ]) {
      await assert.rejects(
        () =>
          service.verify(state.controlDir, developer, {
            requirementId: state.id,
            scope: "targeted",
            targets: [bad],
          }),
        /不能以 - 开头|不安全|控制字符/,
      );
    }
    assert.equal(calls.length, 0, "no command may run for rejected targets");
    const after = loadState(state.controlDir, state.id);
    assert.equal(after.evidence.length, state.evidence.length, "no evidence may be recorded");
  } finally {
    setShellRunner(undefined);
  }
});

test("verify renders legal targets safely and executes the synthesized command once", async () => {
  const { state } = developmentState();
  state.config.commands = { targeted: "node --test {targets}" };
  saveState(state);
  const calls = [];
  setShellRunner(async (command, cwd) => {
    calls.push({ command, cwd });
    return { exitCode: 0, durationMs: 1, stdout: "ok", stderr: "" };
  });
  try {
    const text = await service.verify(state.controlDir, developer, {
      requirementId: state.id,
      scope: "targeted",
      targets: ["tests/a.test.mjs", "测试 用例"],
    });
    assert.match(text, /局部回归命令全部通过/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].command, 'node --test tests/a.test.mjs "测试 用例"');
    const current = loadState(state.controlDir, state.id);
    const evidence = current.evidence.at(-1);
    assert.equal(evidence.kind, "targeted");
    assert.equal(evidence.scope, "targeted");
    assert.deepEqual(evidence.targets, ["tests/a.test.mjs", "测试 用例"]);
  } finally {
    setShellRunner(undefined);
  }
});

test("verification command self-check and req_config trust boundary", async () => {
  const cwd = process.cwd();
  assert.ok(validateVerificationCommand("build", "echo ok\necho extra", cwd).some((m) => m.includes("换行")));
  assert.ok(validateVerificationCommand("build", 'echo "unterminated', cwd).some((m) => m.includes("引号")));
  assert.ok(validateVerificationCommand("build", "$(x)", cwd).length > 0);

  const { state } = developmentState();
  const { configureCommands } = service;
  await assert.rejects(
    () =>
      configureCommands(state.controlDir, developer, {
        requirementId: state.id,
        commands: { build: "echo ok" },
      }),
    /只允许：req-lead/,
  );
  const lead = { agent: "req-lead", sessionID: "ses_injection_lead" };
  state.leadSessionID = lead.sessionID;
  saveState(state);
  const text = await configureCommands(state.controlDir, lead, {
    requirementId: state.id,
    commands: { targeted: "node --test {targets}" },
  });
  assert.match(text, /targeted/);
});
