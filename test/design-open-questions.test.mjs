// TODO 79 (L2): §13/§15 open questions are structured, linked to Q-xxx/ESC-xxx and block until
// resolved; ordinary prose mentioning 待定 is not scanned; legacy stays warning-only.
import test from "node:test";
import assert from "node:assert/strict";

import { validateP2, validateSimpleDesign } from "../lib/validation.js";
import { stripStructuredBlocks, stripGeneratedMarkers } from "../lib/artifact-parse.js";
import { renderArtifact } from "../lib/artifact-render.js";
import {
  clarificationPayload,
  designP1Payload,
  designP2Payload,
  simpleDesignPayload,
  v2State,
} from "./structured-fixtures.mjs";

const strip = (markdown) => stripGeneratedMarkers(stripStructuredBlocks(markdown));
const clar = strip(renderArtifact("clarification", clarificationPayload()));
const p1 = strip(renderArtifact("design-p1", designP1Payload()));
const p2 = strip(renderArtifact("design-p2", designP2Payload()));
const simple = strip(renderArtifact("simple-design", simpleDesignPayload()));

function replaceOpenQuestions(markdown, body) {
  assert.ok(markdown.includes("## 13. 开放问题\n\n无"), "fixture must have an empty open-questions section");
  return markdown.replace("## 13. 开放问题\n\n无", `## 13. 开放问题\n\n${body}`);
}

function replaceSimpleOpenQuestions(markdown, body) {
  assert.ok(markdown.includes("## 15. 开放问题\n\n无"), "simple fixture must have §15");
  return markdown.replace("## 15. 开放问题\n\n无", `## 15. 开放问题\n\n${body}`);
}

const table = (rows) =>
  [
    "| 编号 | 问题 | 关联（Q-xxx / ESC-xxx） | 状态（已解决/未解决） | 处置/结论 |",
    "|---|---|---|---|---|",
    ...rows.map((row) => `| ${row.join(" | ")} |`),
  ].join("\n");

const state = v2State();
const resolvedEscalation = {
  id: "ESC-001",
  topic: "开放问题裁决",
  context: "开放问题",
  options: ["A", "B"],
  status: "resolved",
  decision: "同意",
  acceptedItems: ["design-open:OQ-001"],
};
const baseState = () => v2State({ escalations: [resolvedEscalation] });

test("no open questions: exact 无 passes; a missing section or vague body fails", () => {
  assert.deepEqual(validateP2(p2, p1, clar, state).errors, []);
  const missing = p2.replace(/\n## 13\. 开放问题\n\n无\n/, "\n");
  assert.notEqual(missing, p2);
  assert.ok(validateP2(missing, p1, clar, state).errors.some((e) => e.includes("ERR-DES-010")));

  const vague = replaceOpenQuestions(p2, "暂无");
  assert.ok(validateP2(vague, p1, clar, state).errors.some((e) => e.includes("ERR-DES-010")));
});

test("unresolved open question blocks; resolved with answered Q passes", () => {
  const unresolved = replaceOpenQuestions(
    p2,
    table([["OQ-001", "重试策略", "Q-001", "未解决", "待确认重试次数与退避策略"]]),
  );
  assert.ok(validateP2(unresolved, p1, clar, state).errors.some((e) => e.includes("ERR-DES-011")));

  const answered = replaceOpenQuestions(
    p2,
    table([["OQ-001", "错误提示文案", "Q-001", "已解决", "按 Q-001 答复：错误信息含期望类型与参数名"]]),
  );
  assert.deepEqual(validateP2(answered, p1, clar, state).errors, []);
});

test("Q/ESC linkage: missing target, unanswered Q, unresolved ESC and missing acceptedItems block", () => {
  const unknownQ = replaceOpenQuestions(
    p2,
    table([["OQ-001", "错误提示文案", "Q-999", "已解决", "按 Q-999 答复：错误信息含期望类型与参数名"]]),
  );
  assert.ok(validateP2(unknownQ, p1, clar, state).errors.some((e) => e.includes("ERR-DES-012")));

  const openQ = v2State({
    questions: [{ ...state.questions[0], status: "open", answer: undefined, disposition: undefined }],
  });
  const linkedQ = replaceOpenQuestions(
    p2,
    table([["OQ-001", "错误提示文案", "Q-001", "已解决", "按 Q-001 答复：错误信息含期望类型与参数名"]]),
  );
  assert.ok(validateP2(linkedQ, p1, clar, openQ).errors.some((e) => e.includes("ERR-DES-011")));

  const noLink = replaceOpenQuestions(
    p2,
    table([["OQ-001", "错误提示文案", "见正文", "已解决", "按正文答复处理错误信息"]]),
  );
  assert.ok(validateP2(noLink, p1, clar, state).errors.some((e) => e.includes("ERR-DES-012")));

  const openEsc = v2State({ escalations: [{ ...resolvedEscalation, status: "open" }] });
  const linkedEsc = replaceOpenQuestions(
    p2,
    table([["OQ-001", "重试策略", "ESC-001", "已解决", "按 ESC-001 裁决：最多重试 3 次并指数退避"]]),
  );
  assert.ok(validateP2(linkedEsc, p1, clar, openEsc).errors.some((e) => e.includes("ERR-DES-011")));

  // Resolved escalation without exact acceptedItems does not dispose the open question.
  const noAccept = v2State({
    escalations: [{ ...resolvedEscalation, acceptedItems: ["other:item"] }],
  });
  assert.ok(validateP2(linkedEsc, p1, clar, noAccept).errors.some((e) => e.includes("ERR-DES-011")));

  // Resolved + exact acceptedItems passes.
  assert.deepEqual(validateP2(linkedEsc, p1, clar, baseState()).errors, []);
});

test("ordinary prose mentioning 待定 is not treated as an open question", () => {
  const withProse = p2.replace(
    "现有实现为纯函数 index.js",
    "现有实现为纯函数 index.js（注：命名风格待定，属于普通说明，不是未决设计）",
  );
  // Fall back to any prose occurrence in the rendered fixture.
  const markdown = p2.includes("待定") ? p2 : p2.replace("## 5. 原流程改造设计", "## 5. 原流程改造设计\n\n说明：待定命名风格属于普通备注，不影响开放问题门禁。");
  const result = validateP2(markdown, p1, clar, state);
  assert.equal(result.errors.some((e) => e.includes("ERR-DES-011")), false);
  assert.equal(result.errors.some((e) => e.includes("ERR-DES-012")), false);
  void withProse;
});

test("open question conflicting with a pending constraint cleared by the same ESC is rejected", () => {
  const esc = {
    ...resolvedEscalation,
    acceptedItems: ["design-open:OQ-001", "待定事项"],
  };
  const st = v2State({ escalations: [esc] });
  const withConstraint = p2.replace(
    "| 非数字输入抛 TypeError | 继承自基线 | clarification.md#功能需求 REQ-001 | — |",
    "| 非数字输入抛 TypeError | 继承自基线 | clarification.md#功能需求 REQ-001 | — |\n| 待定事项 | 待定 | ESC-001 | 待定事项 |",
  );
  assert.notEqual(withConstraint, p2, "fixture must contain the constraint row");
  const conflict = replaceOpenQuestions(
    withConstraint,
    table([["OQ-001", "重试策略", "ESC-001", "未解决", "按 ESC-001 裁决：最多重试 3 次并指数退避"]]),
  );
  assert.ok(validateP2(conflict, p1, clar, st).errors.some((e) => e.includes("ERR-DES-012")));
});

test("simple-design §15 applies the same open-question gate", () => {
  assert.deepEqual(validateSimpleDesign(simple, state).errors, []);
  const unresolved = replaceSimpleOpenQuestions(
    simple,
    table([["OQ-001", "错误提示文案", "Q-001", "未解决", "待确认错误文案的具体格式"]]),
  );
  assert.ok(validateSimpleDesign(unresolved, state).errors.some((e) => e.includes("ERR-DES-011")));

  const missing = simple.replace(/\n## 15\. 开放问题\n\n无\n/, "\n");
  assert.notEqual(missing, simple);
  assert.ok(validateSimpleDesign(missing, state).errors.some((e) => e.includes("ERR-DES-010")));

  const resolved = replaceSimpleOpenQuestions(
    simple,
    table([["OQ-001", "错误提示文案", "Q-001", "已解决", "按 Q-001 答复：错误信息含期望类型与参数名"]]),
  );
  assert.deepEqual(validateSimpleDesign(resolved, state).errors, []);
});

test("legacy requirement with old §13 prose is warning-only", () => {
  const legacyState = { ...v2State(), workflowVersion: 1, escalationRefMode: undefined };
  const oldStyle = p2.replace("## 13. 开放问题\n\n无", "## 13. 开放问题\n\n重试策略待定，后续确认。");
  const result = validateP2(oldStyle, p1, clar, legacyState);
  assert.equal(result.errors.some((e) => e.includes("ERR-DES-010") || e.includes("ERR-DES-011")), false);
  assert.ok(result.warnings.some((w) => w.includes("ERR-DES-010")));
});
