// TODO 82 (L11) + L8: retain dual review and risk-based design depth: pure forwarder/declarative
// modules may declare 无独立 WB with a reason (low-risk only), FP/TP/contract coverage stays
// mandatory, P1/P2 review focus is separated, and WB means white-box test (not work package).
import test from "node:test";
import assert from "node:assert/strict";

import { validateP2 } from "../lib/validation.js";
import { CHECKLISTS, STAGE_META, STAGE_BRIEFS, TEMPLATES, checklistForStage } from "../lib/constants.js";
import { personaFor } from "../roles.js";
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
const p1 = strip(renderArtifact("design-p1", designP1Payload()));
const p2 = strip(renderArtifact("design-p2", designP2Payload()));
const state = v2State();

const MOD_TABLE = `| ID | 路径 | 职责 | 对应FP | 入口/导出 | 白盒测试策略 |
|---|---|---|---|---|---|
| MOD-001 | src/core.js | 减法实现 | FP-001 | subtract(a, b) -> number | 独立 WB |
| MOD-002 | src/util.js | 纯参数重排转发 | FP-001 | 无独立入口：纯转发由导出函数承载 | 无独立 WB：纯参数重排转发，逻辑在 MOD-001 的校验 WB 中覆盖 |`;

function p2WithModTable(table = MOD_TABLE) {
  return p2.replace(
    /\| ID \| 路径 \| 职责 \| 对应FP \| 入口\/导出 \| 白盒测试策略 \|\n\|---\|---\|---\|---\|---\|---\|\n\| MOD-001[^\n]*\n/,
    `${table}\n`,
  );
}

test("WB means white-box test across persona/template/checklist (not work package)", () => {
  const persona = personaFor("req-designer-p2");
  assert.ok(persona.includes("白盒测试"));
  assert.ok(persona.includes("不是工作包"));
  assert.ok(!persona.includes("工作包 WB"));
  assert.ok(TEMPLATES["design-p2"].includes("白盒测试设计"));
  assert.ok(TEMPLATES["design-p2"].includes("反证条件"));
  const p2Checklist = checklistForStage("design_p2_review", "standard");
  const wbItem = p2Checklist.find((item) => item.id === "P2-06");
  assert.ok(wbItem.item.includes("白盒测试"));
  assert.ok(wbItem.item.includes("不是工作包"));
  assert.ok(p2Checklist.some((item) => item.id === "P2-16" && item.item.includes("无独立 WB")));
});

test("low-risk pure forwarder module may declare 无独立 WB with reason and passes", () => {
  const errors = validateP2(p2WithModTable(), p1, clar, state).errors;
  assert.deepEqual(errors, [], errors.join(" | "));
});

test("high-risk module (contract endpoint / IF error branch / state owner / route) cannot be exempt", () => {
  const contractTable = `| 契约项ID | 类型 | 名称 | 所属接口/帧/界面 | 生产端 | 传输/承载 | 消费端 |
|---|---|---|---|---|---|---|
| FIELD-001 | 接口字段 | 返回值 | IF-001 | MOD-001 / subtract | IF-001 / 响应字段 | MOD-002 / 调用方 |`;
  const withContract = p2WithModTable().replace("不适用：无接口/帧/界面字段", contractTable);
  const errors = validateP2(withContract, p1, clar, state).errors;
  assert.ok(errors.some((e) => e.includes("ERR-DES-060")), errors.join(" | "));

  const routeTable = MOD_TABLE.replace(
    "无独立入口：纯转发由导出函数承载 | 无独立 WB：",
    "router.get('/api/orders', handler) | 无独立 WB：",
  );
  assert.ok(
    validateP2(p2WithModTable(routeTable), p1, clar, state).errors.some((e) => e.includes("ERR-DES-060")),
  );

  // IF error branch owned by MOD-002 makes it high-risk.
  const withSecondIf = p2WithModTable().replace(
    /(\| IF-001 \|[^\n]*\n)/,
    "$1| IF-002 | MOD-002 | helper(a) -> number | a: number | number | BAD_INPUT | 公开 | BAD_INPUT[type=validation; when=入参非法; retry=no; caller=提示错误; negative=WB-001] | 兼容：新增接口 | function-call / 模块导出 | 调用方与测试 |\n",
  );
  assert.ok(
    validateP2(withSecondIf, p1, clar, state).errors.some((e) => e.includes("ERR-DES-060")),
  );
});

test("missing or too-short exemption reason is rejected; missing WB without policy is rejected", () => {
  const shortReason = MOD_TABLE.replace(
    "无独立 WB：纯参数重排转发，逻辑在 MOD-001 的校验 WB 中覆盖",
    "无独立 WB：转发",
  );
  assert.ok(
    validateP2(p2WithModTable(shortReason), p1, clar, state).errors.some((e) => e.includes("ERR-DES-060")),
  );

  const noPolicy = MOD_TABLE.replace(
    "| 无独立入口：纯转发由导出函数承载 | 无独立 WB：纯参数重排转发，逻辑在 MOD-001 的校验 WB 中覆盖 |",
    "| 无独立入口：纯转发由导出函数承载 | 独立 WB |",
  );
  const errors = validateP2(p2WithModTable(noPolicy), p1, clar, state).errors;
  assert.ok(errors.some((e) => e.includes("ERR-DES-021") && e.includes("MOD-002")), errors.join(" | "));
});

test("FP/TP coverage stays mandatory even with exemptions", () => {
  const p1TwoTps = p1.replace(
    "| TP-001 | FP-001 | 输入数字 | 调用 subtract(5,3) | 返回 2 |",
    "| TP-001 | FP-001 | 输入数字 | 调用 subtract(5,3) | 返回 2 |\n| TP-002 | FP-001 | 输入非数字 | 调用 subtract(\"a\",1) | 抛出 TypeError |",
  );
  const errors = validateP2(p2, p1TwoTps, clar, state).errors;
  assert.ok(errors.some((e) => e.includes("TP-002")), errors.join(" | "));
});

test("dual review structure and P1/P2 review focus remain distinct", () => {
  assert.equal(STAGE_META.design_p1.author, "req-designer-p1");
  assert.deepEqual(STAGE_META.design_p1_review.reviewers, ["req-clarifier", "req-reviewer-p1"]);
  assert.equal(STAGE_META.design_p2.author, "req-designer-p2");
  assert.deepEqual(STAGE_META.design_p2_review.reviewers, ["req-designer-p1", "req-reviewer-p2"]);

  const p1Ids = CHECKLISTS["design-p1"].map((item) => item.id);
  const p2Ids = CHECKLISTS["design-p2"].map((item) => item.id);
  assert.ok(p1Ids.includes("P1-14") && p1Ids.includes("P1-15"));
  assert.ok(p2Ids.includes("P2-14") && p2Ids.includes("P2-15") && p2Ids.includes("P2-16") && p2Ids.includes("P2-17"));
  const p1Text = CHECKLISTS["design-p1"].map((item) => item.item).join("\n");
  const p2Text = CHECKLISTS["design-p2"].map((item) => item.item).join("\n");
  assert.ok(p1Text.includes("行为") || p1Text.includes("状态图"));
  assert.ok(!p1Text.includes("错误模型"));
  assert.ok(p2Text.includes("错误模型"));
  assert.ok(p2Text.includes("契约父子"));

  const reviewerP1 = personaFor("req-reviewer-p1");
  const reviewerP2 = personaFor("req-reviewer-p2");
  assert.ok(reviewerP1.includes("行为完整性"));
  assert.ok(reviewerP1.includes("不要求代码级"));
  assert.ok(reviewerP2.includes("真实模块/接口/状态可实现性"));
  assert.ok(reviewerP2.includes("不复核一阶段已冻结的行为覆盖"));
  assert.ok(STAGE_BRIEFS.design_p1_review.includes("P1-14"));
  assert.ok(STAGE_BRIEFS.design_p2_review.includes("P2-14"));
});
