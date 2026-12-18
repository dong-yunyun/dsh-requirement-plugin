// IMP-0021 / IMP-0035: clarification and simple-design must freeze decidable acceptance semantics
// (判定入口 | 边界条件 | 反证条件 | 阈值归属) for every REQ; missing/placeholder fields are errors.
import test from "node:test";
import assert from "node:assert/strict";

import { TEMPLATES, CHECKLISTS, STAGE_BRIEFS } from "../lib/constants.js";
import { validateClarification, validateSimpleDesign } from "../lib/validation.js";
import { clarificationMd } from "./fixtures.mjs";

function removeSemantics(markdown) {
  return markdown.replace(/## \d+\. 验收口径语义[\s\S]*?(?=\n## |\s*$)/, "");
}

function replaceSemanticsRows(markdown, rows) {
  return markdown.replace(
    /(## \d+\. 验收口径语义[\s\S]*?\n\n\| REQ \| 判定入口 \| 边界条件 \| 反证条件 \| 阈值归属 \|[^\n]*\n\|(?:---\|)+\n)(?:\|.*\n?)*/,
    `$1${rows}\n`,
  );
}

test("clarification template includes the acceptance-semantics table and checklists/briefs cover it", () => {
  for (const key of ["clarification", "simple-design"]) {
    assert.match(TEMPLATES[key], /## \d+\. 验收口径语义/);
    assert.match(TEMPLATES[key], /\| REQ \| 判定入口 \| 边界条件 \| 反证条件 \| 阈值归属 \|/);
    assert.match(TEMPLATES[key], /\| 来源（提出人\/既有契约\/评审接受） \| 来源凭证 \|/);
  }
  assert.ok(CHECKLISTS.clarification.some((item) => item.id === "CL-16"));
  assert.ok(CHECKLISTS["simple-design"].some((item) => item.id === "SM-14"));
  assert.match(STAGE_BRIEFS.clarification_review, /CL-16/);
  assert.match(STAGE_BRIEFS.simple_design, /SM-14/);
  assert.match(STAGE_BRIEFS.simple_review, /SM-14/);
});

test("clarification: missing semantics section or a missing REQ row is an error", () => {
  assert.ok(
    validateClarification(removeSemantics(clarificationMd)).errors.some((error) =>
      error.includes("验收口径语义"),
    ),
  );

  const twoReqs = clarificationMd.replace(
    "| REQ-001 | 提供 subtract(a, b) 返回 a - b | 输入 5 和 3 返回 2；输入非数字时抛出 TypeError | P0 |",
    [
      "| REQ-001 | 提供 subtract(a, b) 返回 a - b | 输入 5 和 3 返回 2；输入非数字时抛出 TypeError | P0 |",
      "| REQ-002 | 输入非数字时抛出 TypeError | 输入字符串抛出 TypeError | P0 |",
    ].join("\n"),
  );
  const result = validateClarification(twoReqs);
  assert.ok(
    result.errors.some(
      (error) => error.includes("验收口径语义") && error.includes("REQ-002"),
    ),
    result.errors.join(" | "),
  );
});

test("clarification: placeholder or undecidable semantics fields are errors per REQ/column", () => {
  const markdown = replaceSemanticsRows(
    clarificationMd,
    "| REQ-001 | 无 | 待定 | TBD | 视情况 | 提出人 | Q-001 |",
  );
  const result = validateClarification(markdown);
  for (const column of ["判定入口", "边界条件", "反证条件", "阈值归属"]) {
    assert.ok(
      result.errors.some(
        (error) => error.includes("REQ-001") && error.includes(column),
      ),
      `expected placeholder error for ${column}: ${result.errors.join(" | ")}`,
    );
  }
});

test("clarification: complete decidable semantics pass", () => {
  assert.deepEqual(validateClarification(clarificationMd).errors, []);
});

test("simple-design enforces the same semantics contract (missing/placeholder error, complete pass)", () => {
  assert.deepEqual(validateSimpleDesign(TEMPLATES["simple-design"]).errors, []);
  assert.ok(
    validateSimpleDesign(removeSemantics(TEMPLATES["simple-design"])).errors.some((error) =>
      error.includes("验收口径语义"),
    ),
  );
  const placeholder = replaceSemanticsRows(
    TEMPLATES["simple-design"],
    "| REQ-001 | 看情况 | 无 | TBD | 待定 | 提出人 | Q-001 |",
  );
  const result = validateSimpleDesign(placeholder);
  for (const column of ["判定入口", "边界条件", "反证条件", "阈值归属"]) {
    assert.ok(
      result.errors.some((error) => error.includes(column)),
      `expected error for ${column}: ${result.errors.join(" | ")}`,
    );
  }
});
