// TODO 80 (L5): state table → graph semantics: declarations, deterministic transitions,
// reachability/terminal absorption, illegal terminal exit and P1→P2 consistency.
import test from "node:test";
import assert from "node:assert/strict";

import { validateP1, validateP2 } from "../lib/validation.js";
import { analyzeStateGraph } from "../lib/state-graph.js";
import { stripStructuredBlocks, stripGeneratedMarkers } from "../lib/artifact-parse.js";
import { renderArtifact } from "../lib/artifact-render.js";
import {
  clarificationPayload,
  designP1Payload,
  designP2Payload,
  v2State,
} from "./structured-fixtures.mjs";

const strip = (markdown) => stripGeneratedMarkers(stripStructuredBlocks(markdown));
const clar = strip(renderArtifact("clarification", clarificationPayload()));
const baseP1 = strip(renderArtifact("design-p1", designP1Payload()));
const baseP2 = strip(renderArtifact("design-p2", designP2Payload()));
const state = v2State();

const DECLARATIONS = `初始状态：初始
终态：完成, 失败
异常/超时/重复事件：超时
终态策略：完成 忽略迟到事件 开始, 成功, 失败, 超时 → 无操作（记录）
终态策略：失败 忽略迟到事件 开始, 成功, 失败, 超时 → 无操作（记录）`;

const P1_TABLE = `| 当前状态 | 事件 | 守卫 | 下一状态 | 动作 |
|---|---|---|---|---|
| 初始 | 开始 | 输入已提供 | 处理中 | 初始化处理 |
| 处理中 | 成功 | 校验通过 | 完成 | 输出结果 |
| 处理中 | 失败 | 校验失败 | 失败 | 返回错误 |`;

const P2_TABLE = `| 当前状态 | 事件 | 守卫 | 处理 | 下一状态 | 副作用/错误 | 所属模块 | 非确定说明 |
|---|---|---|---|---|---|---|---|
| 初始 | 开始 | 输入已提供 | 初始化处理 | 处理中 | 无 | MOD-001 | — |
| 处理中 | 成功 | 校验通过 | 输出结果 | 完成 | 写结果 | MOD-001 | — |
| 处理中 | 失败 | 校验失败 | 返回错误 | 失败 | 错误对象 | MOD-001 | — |`;

function p1With(stateBlock, tableBlock = P1_TABLE) {
  return baseP1.replace("无状态转移：本需求为同步计算，无持久状态。", `${stateBlock}\n\n${tableBlock}`);
}

function p2With(tableBlock = P2_TABLE) {
  return baseP2.replace("无状态转移：纯函数同步处理。", `${DECLARATIONS}\n\n${tableBlock}`);
}

test("valid state graph with declarations and terminal policy passes P1 and P2", () => {
  const p1 = p1With(DECLARATIONS);
  const p2 = p2With();
  assert.deepEqual(validateP1(p1, clar, state).errors, []);
  assert.deepEqual(validateP2(p2, p1, clar, state).errors, []);
});

test("duplicate current+event transitions are errors unless documented deterministic", () => {
  const duplicateSameNext = `${P1_TABLE}\n| 处理中 | 成功 | 校验通过 | 完成 | 重复动作 |`;
  const errors = validateP1(p1With(DECLARATIONS, duplicateSameNext), clar, state).errors;
  assert.ok(errors.some((e) => e.includes("ERR-DES-031")), errors.join(" | "));

  const conflictNoNote = `${P1_TABLE}\n| 处理中 | 成功 | 备用分支 | 失败 | 返回错误 |`;
  const conflictErrors = validateP1(p1With(DECLARATIONS, conflictNoNote), clar, state).errors;
  assert.ok(conflictErrors.some((e) => e.includes("ERR-DES-031")), conflictErrors.join(" | "));

  // 非确定说明 is a column in the state table; two documented rows pass.
  const tableWithNote = `| 当前状态 | 事件 | 守卫 | 下一状态 | 动作 | 非确定说明 |
|---|---|---|---|---|---|
| 初始 | 开始 | 输入已提供 | 处理中 | 初始化处理 | — |
| 处理中 | 成功 | 校验通过 | 完成 | 输出结果 | 校验通过优先，其余情况进入失败分支 |
| 处理中 | 成功 | 备用分支 | 失败 | 返回错误 | 守卫互斥：校验通过优先，备用分支仅在降级开关开启且校验不通过时触发 |
| 处理中 | 失败 | 校验失败 | 失败 | 返回错误 | — |`;
  assert.deepEqual(validateP1(p1With(DECLARATIONS, tableWithNote), clar, state).errors, []);
});

test("missing declarations, unreachable state, dead end and no terminal are rejected", () => {
  const noDeclarations = validateP1(p1With(""), clar, state).errors;
  assert.ok(noDeclarations.some((e) => e.includes("ERR-DES-032")));
  assert.ok(noDeclarations.some((e) => e.includes("ERR-DES-033")));

  const noTerminal = DECLARATIONS.replace("终态：完成, 失败\n", "");
  const terminalErrors = validateP1(p1With(noTerminal), clar, state).errors;
  assert.ok(terminalErrors.some((e) => e.includes("ERR-DES-032")));

  const unreachableTable = `${P1_TABLE}\n| 孤儿 | 事件 | 守卫 | 完成 | 动作 |`;
  const unreachableDecl = DECLARATIONS.replace("异常/超时/重复事件：超时", "异常/超时/重复事件：超时, 事件");
  const unreachable = validateP1(p1With(unreachableDecl, unreachableTable), clar, state).errors;
  assert.ok(unreachable.some((e) => e.includes("ERR-DES-032") && e.includes("孤儿")), unreachable.join(" | "));

  const deadEndTable = `${P1_TABLE}\n| 处理中 | 挂起 | 校验失败 | 挂起态 | 动作 |`;
  const deadEndDecl = DECLARATIONS.replace("终态：完成, 失败", "终态：完成, 失败").replace("异常/超时/重复事件：超时", "异常/超时/重复事件：超时, 挂起");
  const deadEnd = validateP1(p1With(deadEndDecl, deadEndTable), clar, state).errors;
  assert.ok(deadEnd.some((e) => e.includes("ERR-DES-032")), deadEnd.join(" | "));
});

test("illegal terminal exit and late events without absorption are rejected", () => {
  const exitTable = `${P1_TABLE}\n| 完成 | 重开 | 无守卫：业务重开 | 处理中 | 重新处理 |`;
  const exitErrors = validateP1(p1With(DECLARATIONS, exitTable), clar, state).errors;
  assert.ok(exitErrors.some((e) => e.includes("ERR-DES-033")), exitErrors.join(" | "));

  const noPolicy = DECLARATIONS.split("\n").filter((line) => !line.startsWith("终态策略：")).join("\n");
  const lateErrors = validateP1(p1With(noPolicy), clar, state).errors;
  assert.ok(lateErrors.some((e) => e.includes("ERR-DES-033")), lateErrors.join(" | "));

  // Explicit terminal self-loop (无操作 + 记录) for the single abnormal event is accepted.
  const loopDoc = `初始状态：初始
终态：完成
异常/超时/重复事件：超时

| 当前状态 | 事件 | 守卫 | 下一状态 | 动作 |
|---|---|---|---|---|
| 初始 | 开始 | 输入已提供 | 完成 | 输出结果 |
| 完成 | 超时 | 无守卫：终态不再处理请求 | 完成 | 无操作：记录迟到事件 |

| 当前状态 | 事件 | 守卫 | 下一状态 | 动作 | 非确定说明 |
|---|---|---|---|---|---|
| 初始 | 开始 | 输入已提供 | 完成 | 输出结果 | — |
| 完成 | 超时 | 无守卫：终态不再处理请求 | 完成 | 无操作：记录迟到事件 | — |`;
  // 终态 完成 还会收到业务事件 开始；用策略覆盖业务事件，自环覆盖超时。
  const policyDoc = `初始状态：初始
终态：完成
异常/超时/重复事件：超时
终态策略：完成 忽略迟到事件 开始 → 无操作（记录）

| 当前状态 | 事件 | 守卫 | 下一状态 | 动作 |
|---|---|---|---|---|
| 初始 | 开始 | 输入已提供 | 完成 | 输出结果 |
| 完成 | 超时 | 无守卫：终态不再处理请求 | 完成 | 无操作：记录迟到事件 |`;
  const selfLoopDeclarations = `初始状态：初始
终态：完成
异常/超时/重复事件：超时
终态策略：完成 忽略迟到事件 开始 → 无操作（记录）`;
  const selfLoopTable = `| 当前状态 | 事件 | 守卫 | 下一状态 | 动作 |
|---|---|---|---|---|
| 初始 | 开始 | 输入已提供 | 完成 | 输出结果 |
| 完成 | 超时 | 无守卫：终态不再处理请求 | 完成 | 无操作：记录迟到事件 |`;
  const selfLoopErrors = validateP1(p1With(selfLoopDeclarations, selfLoopTable), clar, state).errors;
  assert.equal(selfLoopErrors.some((e) => e.includes("ERR-DES-033")), false, selfLoopErrors.join(" | "));
  void loopDoc;
  void policyDoc;
});

test("guard/action/processing empty without reason is rejected", () => {
  const emptyGuard = P1_TABLE.replace("输入已提供", "");
  const errors = validateP1(p1With(DECLARATIONS, emptyGuard), clar, state).errors;
  assert.ok(errors.some((e) => e.includes("ERR-DES-035")), errors.join(" | "));

  const emptyAction = P1_TABLE.replace("初始化处理", "");
  const actionErrors = validateP1(p1With(DECLARATIONS, emptyAction), clar, state).errors;
  assert.ok(actionErrors.some((e) => e.includes("ERR-DES-035")), actionErrors.join(" | "));

  const reasonDoc = emptyAction.replace("| 初始 | 开始 | 输入已提供 | 处理中 |  |", "| 初始 | 开始 | 输入已提供 | 处理中 | 无动作：初始化无需处理 |");
  assert.equal(validateP1(p1With(DECLARATIONS, reasonDoc), clar, state).errors.some((e) => e.includes("ERR-DES-035")), false);
});

test("P1→P2 consistency: missing/changed/extra transitions and missing module are rejected", () => {
  const p1 = p1With(DECLARATIONS);
  assert.deepEqual(validateP2(p2With(), p1, clar, state).errors, []);

  const changedNext = p2With(P2_TABLE.replace("| 处理中 | 成功 | 校验通过 | 输出结果 | 完成 |", "| 处理中 | 成功 | 校验通过 | 输出结果 | 失败 |"));
  assert.ok(validateP2(changedNext, p1, clar, state).errors.some((e) => e.includes("ERR-DES-034")));

  const missingRow = p2With(P2_TABLE.replace("\n| 处理中 | 失败 | 校验失败 | 返回错误 | 失败 | 错误对象 | MOD-001 | — |", ""));
  assert.ok(validateP2(missingRow, p1, clar, state).errors.some((e) => e.includes("ERR-DES-034")));

  const extraRow = p2With(`${P2_TABLE}\n| 处理中 | 未知事件 | 守卫 | 处理 | 完成 | 无 | MOD-001 | — |`);
  assert.ok(validateP2(extraRow, p1, clar, state).errors.some((e) => e.includes("ERR-DES-034")));

  const guardChanged = p2With(P2_TABLE.replace("| 初始 | 开始 | 输入已提供 |", "| 初始 | 开始 | 另一条件 |"));
  assert.ok(validateP2(guardChanged, p1, clar, state).errors.some((e) => e.includes("ERR-DES-034")));

  const noModule = p2With(P2_TABLE.replaceAll("MOD-001", ""));
  assert.ok(validateP2(noModule, p1, clar, state).errors.some((e) => e.includes("ERR-DES-021")));
});

test("legacy requirements get warnings, not errors, for missing state declarations", () => {
  const legacyState = { ...v2State(), workflowVersion: 1, escalationRefMode: undefined };
  const legacyP1 = p1With("");
  const result = validateP1(legacyP1, clar, legacyState);
  assert.equal(result.errors.some((e) => e.includes("ERR-DES-032") || e.includes("ERR-DES-033")), false);
  assert.ok(result.warnings.some((w) => w.includes("ERR-DES-032")));

  const analysis = analyzeStateGraph({
    p1: {
      terminalStates: [],
      abnormalDeclared: true,
      abnormalEvents: [],
      transitions: [{ current: "a", event: "e", guard: "g", next: "b", action: "x" }],
    },
    mode: "legacy",
  });
  assert.ok(analysis.warnings.length > 0);
  assert.equal(analysis.errors.length, 0);
});
