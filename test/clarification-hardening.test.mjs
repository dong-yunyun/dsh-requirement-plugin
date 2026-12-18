// TODO 77 (K6/K7/K10): clarification semantic hardening, feasibility verdict, template/quality metrics.
import test from "node:test";
import assert from "node:assert/strict";

import { validateClarification, validateFeasibility, validateSimpleDesign } from "../lib/validation.js";
import { TEMPLATES } from "../lib/constants.js";
import { computeClarificationQuality, clarificationQualityLines } from "../lib/clarification-quality.js";
import { clarificationMd, feasibilityMd } from "./fixtures.mjs";
import { v2State } from "./structured-fixtures.mjs";

// ------------------------------------------------------------------ K7 feasibility

const CONDITIONAL_LEGACY = `# 可行性评估

## 1. 结论

不是不可行，而是有条件可行

## 2. 依据

现有实现可复用，依赖当前运行时。

## 3. 前置条件
- 条件A：完成标准：检查通过

## 4. 风险与应对

风险：运行环境不匹配导致失败；应对：启动前检查版本并回退到旧运行时验证。
`;

const CONDITIONAL_V2 = `# 可行性评估

## 1. 结论
结论枚举：conditional

## 2. 依据
现有实现为纯函数模块 src/core.js，复用现有导出方式，技术约束与资源依赖均在当前运行时内。

## 3. 前置条件
- 条件A：完成标准：node --version 显示 >= 20

## 4. 风险与应对

风险：运行环境不匹配导致行为差异；应对：启动前检查版本并回退到旧运行时验证。
`;

test("feasibility verdict is a strict enum for v2; negation text is no longer misread as not_feasible", () => {
  const legacy = validateFeasibility(CONDITIONAL_LEGACY);
  assert.deepEqual(legacy.errors, []);
  assert.equal(legacy.data.verdict, "conditional", "不是不可行，而是有条件可行 must not become not_feasible");

  const v2NoEnum = validateFeasibility(CONDITIONAL_LEGACY, { v2: true });
  assert.ok(v2NoEnum.errors.some((item) => item.includes("ERR-CLAR-071")));
  assert.equal(v2NoEnum.data.verdict, "conditional", "fallback still classifies correctly, never not_feasible");

  const v2 = validateFeasibility(CONDITIONAL_V2, { v2: true });
  assert.deepEqual(v2.errors, []);
  assert.equal(v2.data.verdict, "conditional");

  const feasible = validateFeasibility(
    CONDITIONAL_V2.replace("结论枚举：conditional", "结论枚举：feasible").replace(
      "## 3. 前置条件\n- 条件A：完成标准：node --version 显示 >= 20",
      "## 3. 前置条件\n无",
    ),
    { v2: true },
  );
  assert.deepEqual(feasible.errors, []);
  assert.equal(feasible.data.verdict, "feasible");

  const legacyPlain = validateFeasibility(
    feasibilityMd.replace("结论枚举：feasible\n结论：可行", "可行"),
  );
  assert.deepEqual(legacyPlain.errors, []);
  assert.equal(legacyPlain.data.verdict, "feasible");
});

test("feasibility bodies and conditional completion criteria are validated for v2 (legacy keeps old rules)", () => {
  const emptyBodies = CONDITIONAL_V2.replace(
    "现有实现为纯函数模块 src/core.js，复用现有导出方式，技术约束与资源依赖均在当前运行时内。",
    "待补充",
  ).replace(
    "风险：运行环境不匹配导致行为差异；应对：启动前检查版本并回退到旧运行时验证。",
    "无",
  );
  const bodies = validateFeasibility(emptyBodies, { v2: true });
  assert.ok(bodies.errors.some((item) => item.includes("ERR-CLAR-072")));
  // Legacy keeps only the title/section presence checks.
  assert.ok(
    validateFeasibility(emptyBodies).errors.every((item) => !item.includes("ERR-CLAR-072")),
  );

  const noCriterion = CONDITIONAL_V2.replace(
    "- 条件A：完成标准：node --version 显示 >= 20",
    "- 条件A",
  );
  const criterion = validateFeasibility(noCriterion, { v2: true });
  assert.ok(criterion.errors.some((item) => item.includes("ERR-CLAR-073")));

  const notFeasible = CONDITIONAL_V2.replace("结论枚举：conditional", "结论枚举：not_feasible");
  assert.equal(validateFeasibility(notFeasible, { v2: true }).data.verdict, "not_feasible");
});

// ------------------------------------------------------------------ K6 angle coverage

test("v2 requires all 14 angle rows with conclusions and per-angle not-do rows (legacy stays warning-only)", () => {
  const state = v2State();
  assert.deepEqual(validateClarification(clarificationMd, undefined, state).errors, []);

  const missingCoverageRow = clarificationMd.replace(
    "| ANG-14 术语与歧义 | 「差值」指 a - b；与既有 sum 函数无同名概念 | — |\n",
    "",
  );
  const missing = validateClarification(missingCoverageRow, undefined, state);
  assert.ok(missing.errors.some((item) => item.includes("ERR-CLAR-074")));
  const legacyMissing = validateClarification(missingCoverageRow);
  assert.ok(legacyMissing.errors.every((item) => !item.includes("ERR-CLAR-074")));
  assert.ok(legacyMissing.warnings.some((item) => item.includes("ANG-14")));

  const noConclusion = clarificationMd.replace(
    "| ANG-07 集成与外部依赖 | 不适用：本需求是纯函数，不接入外部系统 | — |",
    "| ANG-07 集成与外部依赖 | — | — |",
  );
  assert.ok(
    validateClarification(noConclusion, undefined, state).errors.some((item) =>
      item.includes("ERR-CLAR-074"),
    ),
  );

  const missingNotDoRow = clarificationMd.replace(
    "| ANG-14 术语与歧义 | 不引入新术语与对外改名 | 沿用既有函数命名 |\n",
    "",
  );
  assert.ok(
    validateClarification(missingNotDoRow, undefined, state).errors.some((item) =>
      item.includes("ERR-CLAR-074"),
    ),
  );

  // Per-angle not-do placeholder/empty reason is an error for v2.
  const placeholderNotDo = clarificationMd.replace(
    "| ANG-01 背景与业务目标 | 不做批量处理与历史数据回放 | 本期只保证单次计算的主路径 |",
    "| ANG-01 背景与业务目标 | 无 | 待定 |",
  );
  const placeholder = validateClarification(placeholderNotDo, undefined, state);
  assert.ok(placeholder.errors.some((item) => item.includes("ERR-CLAR-074")));
});

// ------------------------------------------------------------------ K10 risk-derived scope & counts

test("K10: v2 drops the fixed candidate/out-of-scope/NFR count thresholds; risk-relevant dimensions cannot be NA-only", () => {
  const state = v2State();
  const minimal = clarificationMd
    .replace(
      /(\| 候选能力 \| 判定（做\/不做\/下期） \| 理由 \| 关联（REQ-xxx \/ ANG-xx \/ 无） \|\n\|---\|---\|---\|---\|\n)(?:\|.*\n?)+/,
      "| 候选能力 | 判定（做/不做/下期） | 理由 | 关联（REQ-xxx / ANG-xx / 无） |\n|---|---|---|---|\n| 单次减法 | 做 | 本期只做单次计算 | REQ-001 |\n| 批量操作 | 不做 | 单次调用即可，无需批量 | ANG-06 |\n",
    )
    .replace(
      /## 4\. 范围外（明确不做）\n\n(?:- .*\n)+/,
      "## 4. 范围外（明确不做）\n\n- 不做批量操作、数组或矩阵运算。\n- 不做导入导出、历史版本与结果持久化。\n",
    )
    .replace(
      /(\| NFR-ID \| 类别 \| 指标 \| 目标值 \| 测量方法 \| 适用性\/理由 \| 优先级 \|\n\|---\|---\|---\|---\|---\|---\|---\|\n)(?:\|.*\n?)+/,
      "| NFR-ID | 类别 | 指标 | 目标值 | 测量方法 | 适用性/理由 | 优先级 |\n|---|---|---|---|---|---|---|\n| NFR-001 | 性能/容量 | — | — | — | 不适用：纯函数单次计算无性能容量压力 | P1 |\n| NFR-002 | 安全 | — | — | — | 不适用：只处理入参数字无敏感数据 | P2 |\n",
    );
  const v2 = validateClarification(minimal, undefined, state);
  assert.deepEqual(v2.errors, [], v2.errors.join(" | "));
  const legacy = validateClarification(minimal);
  assert.ok(legacy.errors.some((item) => item.includes("至少需要 8 行")));
  assert.ok(legacy.errors.some((item) => item.includes("范围外至少列出 5 条")));
  assert.ok(legacy.errors.some((item) => item.includes("至少需要一个适用的 NFR 指标")));

  const riskMissing = clarificationMd.replace(
    "| ANG-05 异常与边界 | 非数字抛 TypeError；覆盖 0、负数与小数 | — |",
    "| ANG-05 异常与边界 | 不适用：本需求不涉及异常流程处理 | — |",
  );
  const risk = validateClarification(riskMissing, undefined, state);
  assert.ok(risk.errors.some((item) => item.includes("ERR-CLAR-078")));
  // Legacy does not apply the risk-derived coverage rule.
  assert.ok(
    validateClarification(riskMissing).errors.every((item) => !item.includes("ERR-CLAR-078")),
  );
});

test("simple-design v2 applies the same angle/acceptance/tech-stack rules", () => {
  const state = v2State();
  assert.deepEqual(validateSimpleDesign(TEMPLATES["simple-design"], state).errors, []);
  const noAngles = TEMPLATES["simple-design"].replace(/## 1\.1[\s\S]*?(?=## 2\.)/, (part) =>
    part.replace(/\| ANG-\d{2}[^\n]*\n/g, ""),
  );
  assert.ok(
    validateSimpleDesign(noAngles, state).errors.some((item) => item.includes("ERR-CLAR-074")),
  );
  const noTech = TEMPLATES["simple-design"].replace(
    /- 技术栈（需求提出人确认）：[^\n]*/,
    "- 技术栈（需求提出人确认）：未确认",
  );
  assert.ok(
    validateSimpleDesign(noTech, state).errors.some((item) => item.includes("ERR-CLAR-041")),
  );
});

// ------------------------------------------------------------------ K10 quality metrics

test("clarification quality metrics count open semantics, unincorporated answers, post-freeze changes and downstream findings", () => {
  const base = {
    questions: [
      { id: "Q-001", blocking: true, status: "open", text: "未答" },
      { id: "Q-002", blocking: true, status: "answered", answer: "x", text: "未处置" },
    ],
    scope: { frozen: true, questionsRevision: 1, pendingQuestionChanges: ["Q-003"] },
    questionsRevision: 2,
    changes: [{ id: "CR-001", status: "open" }],
    reviews: [
      {
        stage: "design_p1_review",
        round: 1,
        findings: [
          { category: "ambiguity" },
          { category: "completeness" },
          { category: "format" },
        ],
      },
      { stage: "clarification_review", round: 2, findings: [] },
    ],
  };
  const metrics = computeClarificationQuality(base);
  assert.equal(metrics.openSemanticQuestions, 1);
  assert.equal(metrics.unincorporatedAnswers, 1);
  assert.equal(metrics.postFreezeChanges, 3, "frozen revision mismatch 1 + pending 1 + open changes 1");
  assert.equal(metrics.downstreamStructuralFindings, 2);
  assert.equal(metrics.clarificationRounds, 2);

  const zeroOpen = {
    ...base,
    questions: [
      { id: "Q-002", blocking: true, status: "answered", answer: "x", text: "已处置", disposition: "incorporated", dispositionRefs: ["REQ-001"] },
    ],
    scope: { frozen: false, questionsRevision: 1, pendingQuestionChanges: [] },
    questionsRevision: 1,
  };
  const hint = computeClarificationQuality(zeroOpen);
  assert.equal(hint.openSemanticQuestions, 0);
  assert.match(hint.reviewHint ?? "", /质量复查/);
  assert.ok(clarificationQualityLines(zeroOpen).some((line) => line.includes("澄清质量度量")));
});
