// IMP-0017 / IMP-0034: design artifacts must partition inherited constraints from new/pending ones;
// new constraints need provenance, pending ones need a resolved human escalation accepting them.
import test from "node:test";
import assert from "node:assert/strict";

import { TEMPLATES, CHECKLISTS, STAGE_BRIEFS } from "../lib/constants.js";
import { validateP1, validateP2, validateSimpleDesign, validateClarification } from "../lib/validation.js";
import { clarificationMd } from "./fixtures.mjs";

function removeConstraintSection(markdown) {
  return markdown.replace(/## \d+\. 约束继承与新增[\s\S]*?(?=\n## |\s*$)/, "");
}

function replaceConstraintTable(markdown, rows) {
  return markdown.replace(
    /(## \d+\. 约束继承与新增[\s\S]*?\n\n\| 约束 \| 分类（继承自基线\/新增\/待定） \| 来源\/依据 \| 接受项键 \|\n\|---\|---\|---\|---\|\n)(?:\|.*\n?)*/,
    `$1${rows}\n`,
  );
}

test("design templates (P1/P2/simple) contain the mandatory 约束继承与新增 partition", () => {
  for (const key of ["design-p1", "design-p2", "simple-design"]) {
    assert.match(TEMPLATES[key], /## \d+\. 约束继承与新增/);
    assert.match(TEMPLATES[key], /分类（继承自基线\/新增\/待定）/);
  }
  assert.ok(CHECKLISTS["design-p1"].some((item) => item.id === "P1-13"));
  assert.ok(CHECKLISTS["design-p2"].some((item) => item.id === "P2-13"));
  assert.ok(CHECKLISTS["simple-design"].some((item) => item.id === "SM-13"));
  assert.match(STAGE_BRIEFS.design_p1, /P1-13/);
  assert.match(STAGE_BRIEFS.design_p2, /P2-13/);
  assert.match(STAGE_BRIEFS.simple_design, /SM-13/);
});

test("missing 约束继承与新增 section is an error for P1, P2 and simple-design", () => {
  assert.ok(
    validateSimpleDesign(removeConstraintSection(TEMPLATES["simple-design"])).errors.some(
      (error) => error.includes("约束继承与新增"),
    ),
  );
  assert.ok(
    validateP1(removeConstraintSection(TEMPLATES["design-p1"]), clarificationMd).errors.some(
      (error) => error.includes("约束继承与新增"),
    ),
  );
  assert.ok(
    validateP2(
      removeConstraintSection(TEMPLATES["design-p2"]),
      TEMPLATES["design-p1"],
      clarificationMd,
    ).errors.some((error) => error.includes("约束继承与新增")),
  );
});

test("a new constraint without provenance is an error", () => {
  const markdown = replaceConstraintTable(
    TEMPLATES["simple-design"],
    "| 新增约束A | 新增 | 无 | — |",
  );
  const result = validateSimpleDesign(markdown);
  assert.ok(
    result.errors.some((error) => error.includes("新增约束A") && error.includes("来源")),
    result.errors.join(" | "),
  );
});

test("a pending constraint without a resolved accepting escalation is an error", () => {
  const markdown = replaceConstraintTable(
    TEMPLATES["simple-design"],
    "| 待定约束A | 待定 | ESC-001 | 待定约束A |",
  );
  const noState = validateSimpleDesign(markdown);
  assert.ok(
    noState.errors.some((error) => error.includes("待定约束A") && error.includes("未获真人裁决")),
    noState.errors.join(" | "),
  );

  const open = validateSimpleDesign(markdown, {
    escalations: [
      {
        id: "ESC-001",
        topic: "待定约束",
        context: "",
        options: [],
        status: "open",
        openedAt: new Date().toISOString(),
      },
    ],
  });
  assert.ok(open.errors.some((error) => error.includes("待定约束A")));

  const resolvedWithoutAcceptance = validateSimpleDesign(markdown, {
    escalations: [
      {
        id: "ESC-001",
        topic: "待定约束",
        context: "",
        options: [],
        status: "resolved",
        decision: "已决定",
        acceptedItems: [],
        openedAt: new Date().toISOString(),
        resolvedAt: new Date().toISOString(),
      },
    ],
  });
  assert.ok(resolvedWithoutAcceptance.errors.some((error) => error.includes("待定约束A")));
});

test("only acceptedItems exact keys dispose a pending item; free-text decision never does", () => {
  const markdown = replaceConstraintTable(
    TEMPLATES["simple-design"],
    "| 待定约束A | 待定 | ESC-001 | 待定约束A |",
  );
  const withAcceptedItems = validateSimpleDesign(markdown, {
    escalations: [
      {
        id: "ESC-001",
        topic: "待定约束",
        context: "",
        options: [],
        status: "resolved",
        decision: "按方案 A 执行",
        acceptedItems: ["待定约束A"],
        openedAt: new Date().toISOString(),
        resolvedAt: new Date().toISOString(),
      },
    ],
  });
  assert.deepEqual(withAcceptedItems.errors, []);

  // A decision that merely mentions the constraint is never acceptance (E8).
  const withDecision = validateSimpleDesign(markdown, {
    escalations: [
      {
        id: "ESC-001",
        topic: "待定约束",
        context: "",
        options: [],
        status: "resolved",
        decision: "真人裁决：待定约束A 采用方案 A",
        openedAt: new Date().toISOString(),
        resolvedAt: new Date().toISOString(),
      },
    ],
  });
  assert.ok(
    withDecision.errors.some((error) => error.includes("待定约束A")),
    `decision free text must not accept the constraint: ${withDecision.errors.join(" | ")}`,
  );

  // A substring/prefix acceptance does not match either.
  const withPrefix = validateSimpleDesign(markdown, {
    escalations: [
      {
        id: "ESC-001",
        topic: "待定约束",
        context: "",
        options: [],
        status: "resolved",
        decision: "按方案 A 执行",
        acceptedItems: ["待定约束"],
        openedAt: new Date().toISOString(),
        resolvedAt: new Date().toISOString(),
      },
    ],
  });
  assert.ok(withPrefix.errors.some((error) => error.includes("待定约束A")));
});

test("inherited and new constraints with valid provenance pass simple-design validation", () => {
  const markdown = replaceConstraintTable(
    TEMPLATES["simple-design"],
    [
      "| 范围外不做项不得实现 | 继承自基线 | clarification §3 范围外 |",
      "| 返回值类型保持数字 | 新增 | 澄清件 REQ-001 验收标准 |",
    ].join("\n"),
  );
  assert.deepEqual(validateSimpleDesign(markdown).errors, []);
  assert.deepEqual(validateClarification(clarificationMd).errors, []);
});
