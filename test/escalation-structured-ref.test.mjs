// TODO #35: unified structured acceptance matcher, exact keys (spec §4.4), structured references
// in test-report / test-plan / constraint tables, escalation resolve canonical keys.
import test from "node:test";
import assert from "node:assert/strict";

import * as service from "../lib/service/index.js";
import {
  canonicalAcceptanceKey,
  canonicalAcceptanceKeys,
  describeAcceptableKeys,
  effectiveAcceptedKeys,
  escalationAcceptsAnyKey,
  escalationAcceptsKey,
  escalationAcceptsKeys,
  escalationAcceptsText,
  parseEscalationRef,
  splitEscalationRefs,
} from "../lib/escalation-match.js";
import {
  validateSimpleDesign,
  validateTestPlan,
  validateTestReport,
  escalationAcceptsText as validationAcceptsText,
} from "../lib/validation.js";
import { TEMPLATES } from "../lib/constants.js";
import { developmentState } from "./gate-fixtures.mjs";
import { simplePlanFor } from "./test-plan-builder.mjs";
import { v2State } from "./structured-fixtures.mjs";
import path from "node:path";

const lead = { agent: "req-lead", sessionID: "ses_esc_struct_lead" };
const NOW = "2026-12-18T10:00:00.000Z";

function resolvedEscalation(id, acceptedItems, extra = {}) {
  return {
    id,
    topic: "接受项",
    context: "",
    options: [],
    status: "resolved",
    decision: `真人决定 ${id}`,
    requirementAction: "continue",
    acceptedItems,
    openedAt: NOW,
    resolvedAt: NOW,
    ...extra,
  };
}

function v2(overrides = {}) {
  return { workflowVersion: 2, escalationRefMode: "structured", ...overrides };
}

// ------------------------------------------------------------------ matcher unit contract

test("canonical acceptance keys: id / namespace / label / wildcard with exact canonical forms", () => {
  assert.deepEqual(canonicalAcceptanceKey("TC-001"), { raw: "TC-001", canonical: "TC-001", kind: "id" });
  assert.deepEqual(canonicalAcceptanceKey("tc-001"), { raw: "tc-001", canonical: "TC-001", kind: "id" });
  assert.deepEqual(canonicalAcceptanceKey("UI-001"), { raw: "UI-001", canonical: "UI-001", kind: "id" });
  assert.deepEqual(canonicalAcceptanceKey("NFR-001"), { raw: "NFR-001", canonical: "NFR-001", kind: "id" });
  assert.deepEqual(canonicalAcceptanceKey("REQ-001"), { raw: "REQ-001", canonical: "REQ-001", kind: "id" });
  assert.equal(canonicalAcceptanceKey("file:src/a.css").canonical, "file:src/a.css");
  assert.equal(canonicalAcceptanceKey("file:./src\\a.css").canonical, "file:src/a.css");
  assert.equal(canonicalAcceptanceKey("file:src/a.css/").canonical, "file:src/a.css");
  assert.equal(canonicalAcceptanceKey("file:src/a.css").kind, "namespace");
  assert.equal(canonicalAcceptanceKey("scope:src/ui/app.ts").canonical, "scope:src/ui/app.ts");
  assert.equal(canonicalAcceptanceKey("smoke:browser").canonical, "smoke:browser");
  assert.equal(canonicalAcceptanceKey("nfr:nfr-001").canonical, "nfr:NFR-001");
  assert.equal(canonicalAcceptanceKey("人工走查").kind, "label");
  assert.equal(canonicalAcceptanceKey(" Smoker  Browser ").canonical, "smoker browser");
  assert.equal(canonicalAcceptanceKey("*").kind, "wildcard");
  assert.equal(canonicalAcceptanceKey("全部").canonical, "*");
  assert.equal(canonicalAcceptanceKey("scope:*").kind, "wildcard");
  assert.equal(canonicalAcceptanceKey("TC-*").kind, "label", "TC-* is a literal label, not a wildcard");
  assert.equal(canonicalAcceptanceKey(""), undefined);
  assert.equal(canonicalAcceptanceKey("  "), undefined);
  assert.equal(canonicalAcceptanceKey("—"), undefined);
  assert.equal(canonicalAcceptanceKey("a"), undefined, "single-character labels are invalid");
  assert.equal(canonicalAcceptanceKeys(["TC-001", "TC-001", "bad?"]).length >= 1, true);
});

test("exact matching: no substring, explicit wildcards only, decision never matters", () => {
  const esc = resolvedEscalation("ESC-001", ["TC-001"]);
  assert.equal(escalationAcceptsKey(esc, "TC-001"), true);
  assert.equal(escalationAcceptsKey(esc, "TC-0010"), false);
  assert.equal(escalationAcceptsKey(esc, "XTC-001"), false);
  assert.equal(escalationAcceptsText(esc, "TC-001"), true);
  assert.equal(escalationAcceptsText(esc, "TC-0010"), false);
  assert.equal(validationAcceptsText(esc, "TC-0010"), false);

  const multi = resolvedEscalation("ESC-002", ["UI-001", "NFR-001", "REQ-001"]);
  assert.equal(escalationAcceptsKey(multi, "UI-001"), true);
  assert.equal(escalationAcceptsKey(multi, "NFR-001"), true);
  assert.equal(escalationAcceptsKey(multi, "REQ-001"), true);
  assert.equal(escalationAcceptsKey(multi, "UI-0010"), false);

  const file = resolvedEscalation("ESC-003", ["file:src/a.css"]);
  assert.equal(escalationAcceptsKey(file, "file:src/a.css"), true);
  assert.equal(escalationAcceptsKey(file, "file:src/a.css.bak"), false);
  assert.equal(escalationAcceptsKey(file, "file:src/a.css/child"), false);

  const scope = resolvedEscalation("ESC-004", ["scope:src/ui/app.ts"]);
  assert.equal(escalationAcceptsKey(scope, "scope:src/ui/app.ts"), true);
  assert.equal(escalationAcceptsKey(scope, "scope:src/ui/app.tsx"), false);
  const scopeWildcard = resolvedEscalation("ESC-005", ["scope:*"]);
  assert.equal(escalationAcceptsKey(scopeWildcard, "scope:src/any/file.ts"), true);
  assert.equal(escalationAcceptsKey(scopeWildcard, "file:src/a.css"), false);
  assert.equal(escalationAcceptsKey(scopeWildcard, "smoke:browser"), false);
  assert.equal(escalationAcceptsKey(scopeWildcard, "TC-001"), false);
  const fileWildcard = resolvedEscalation("ESC-006", ["file:*"]);
  assert.equal(escalationAcceptsKey(fileWildcard, "file:src/a.css"), true);
  assert.equal(escalationAcceptsKey(fileWildcard, "scope:src/a.js"), false);

  const smoke = resolvedEscalation("ESC-007", ["smoke:browser"]);
  assert.equal(escalationAcceptsKey(smoke, "smoke:browser"), true);
  assert.equal(escalationAcceptsKey(smoke, "smoke:browserish"), false);

  const star = resolvedEscalation("ESC-008", ["*"]);
  assert.equal(escalationAcceptsKey(star, "TC-001"), true);
  assert.equal(escalationAcceptsKey(star, "smoke:browser"), true);
  const quan = resolvedEscalation("ESC-009", ["全部"]);
  assert.equal(escalationAcceptsKey(quan, "TC-001"), true);

  const label = resolvedEscalation("ESC-010", ["人工走查"]);
  assert.equal(escalationAcceptsKey(label, "人工走查"), true);
  assert.equal(escalationAcceptsText(label, "执行人工走查确认布局"), false, "no substring match");
  assert.equal(escalationAcceptsKey(label, "人工走查项"), false);

  const tstar = resolvedEscalation("ESC-011", ["TC-*"]);
  assert.equal(escalationAcceptsKey(tstar, "TC-001"), false, "TC-* is not a wildcard");

  // keys/any helpers.
  const both = resolvedEscalation("ESC-012", ["TC-001", "UI-002"]);
  assert.equal(escalationAcceptsKeys(both, ["TC-001", "UI-002"]), true);
  assert.equal(escalationAcceptsKeys(both, ["TC-001", "UI-003"]), false);
  assert.equal(escalationAcceptsAnyKey(both, ["UI-003", "UI-002"]), true);
  assert.equal(escalationAcceptsAnyKey(both, ["UI-003"]), false);

  // Unresolved/open or absent escalations accept nothing.
  assert.equal(escalationAcceptsKey(resolvedEscalation("ESC-013", ["TC-001"], { status: "open" }), "TC-001"), false);
  assert.equal(escalationAcceptsKey(undefined, "TC-001"), false);

  // Legacy escalation without acceptedItemKeys canonicalizes acceptedItems on the fly.
  const legacy = resolvedEscalation("ESC-014", ["tc-002"]);
  assert.deepEqual(effectiveAcceptedKeys(legacy), ["TC-002"]);
  assert.equal(escalationAcceptsKey(legacy, "TC-002"), true);

  // decision free text is never consulted.
  const decisionOnly = resolvedEscalation("ESC-015", []);
  decisionOnly.decision = "拒绝待定约束A";
  assert.equal(escalationAcceptsKey(decisionOnly, "待定约束A"), false);
  assert.equal(escalationAcceptsText(decisionOnly, "待定约束A"), false);

  const guidance = describeAcceptableKeys(both, ["TC-009"]);
  assert.match(guidance, /可接受键清单/);
  assert.match(guidance, /TC-001/);
  assert.match(guidance, /TC-009/);
  assert.match(guidance, /acceptedItems/);
});

test("parseEscalationRef / splitEscalationRefs read structured and compact references", () => {
  const parsed = parseEscalationRef("人工走查（ESC-001；接受项键：TC-007、UI-003）");
  assert.deepEqual(parsed.escalationIds, ["ESC-001"]);
  assert.deepEqual(parsed.keys, ["TC-007", "UI-003"]);

  const compact = parseEscalationRef("TC-010 人工走查（ESC-001[TC-010]）");
  assert.deepEqual(compact.escalationIds, ["ESC-001"]);
  assert.deepEqual(compact.keys, ["TC-010"]);

  const refs = splitEscalationRefs("ESC-001[TC-007]；ESC-002, ESC-003；接受项键：UI-003");
  assert.ok(refs.find((ref) => ref.escalationId === "ESC-001")?.keys.includes("TC-007"));
  assert.ok(refs.find((ref) => ref.escalationId === "ESC-002")?.keys.includes("UI-003"));
  assert.ok(refs.find((ref) => ref.escalationId === "ESC-003")?.keys.includes("UI-003"));

  const noKey = parseEscalationRef("人工走查：真实浏览器渲染无法测量（已由真人接受 ESC-001）");
  assert.deepEqual(noKey.escalationIds, ["ESC-001"]);
  assert.deepEqual(noKey.keys, []);
});

// ------------------------------------------------------------------ test-report structured refs

const DESIGN = TEMPLATES["simple-design"];
const NFR_INDICATORS = validateSimpleDesign(DESIGN).data?.nfrIndicators ?? [];
const NFR_ROWS = validateSimpleDesign(DESIGN).data?.nfrRows ?? [];
const NFR_HAS_IDS = NFR_ROWS.some((row) => row.nfrId);
const PLAN = simplePlanFor(DESIGN);

function report({
  resultRows = "| TC-001 | 通过 | EV-001 | |\n| TC-002 | 通过 | EV-001 | |",
  planActualRows = "| TC-001 | 通过 | 通过 | EV-001 | — | — |\n| TC-002 | 通过 | 通过 | EV-001 | — | — |",
  uncovered = "无。",
  summary = "执行独立功能用例与 NFR 验证。",
} = {}) {
  const nfrRows = NFR_HAS_IDS
    ? NFR_ROWS.filter((row) => row.applicable)
        .map((row) => `| ${row.nfrId} | ${row.indicator} | 通过 | EV-001 | |`)
        .join("\n")
    : NFR_INDICATORS.map((indicator) => `| ${indicator} | 通过 | EV-001 | |`).join("\n");
  const nfrHeader = NFR_HAS_IDS
    ? "| NFR-ID | 指标 | 结果 | 证据 | 备注 |\n|---|---|---|---|---|"
    : "| 指标 | 结果 | 证据 | 备注 |\n|---|---|---|---|";
  return `# 测试报告

## 1. 执行摘要

${summary}

## 2. 用例结果

| TC | 结果 | 证据 | 备注 |
|---|---|---|---|
${resultRows}

## 3. 缺陷

无

## 4. NFR 验证结果

${nfrHeader}
${nfrRows || "| 无 | 不适用 | — | — |"}

## 5. 最终结论

PASS

## 6. 代码指纹

abc123

## 7. 计划 vs 实际执行

| TC | 计划 | 实际结果 | 证据ID | 升级ID | 接受项键 |
|---|---|---|---|---|---|
${planActualRows}

## 8. 未覆盖/未自动化条目

${uncovered}

## 10. 进程清收与泄漏检查

| 资源类型 | 清理结果 | 无残留断言 | 证据/备注 |
|---|---|---|---|
| 子进程 | 已清理 | 无残留进程 | EV-001 |
| 端口 | 已释放 | 端口可重新绑定 | EV-001 |
| 临时文件 | 已删除 | 路径不存在 | EV-001 |

## 11. 异步生命周期与终态守卫

不适用：无连接/会话/异步生命周期。
`;
}

function stateWith(escalations) {
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: DESIGN,
    overrides: v2({ stage: "testing" }),
  });
  state.escalations = escalations;
  return state;
}

test("report §7/§8 structured: exact 接受项键 passes; missing key ERR-ESC-002; wrong key ERR-ESC-004 lists acceptable keys", () => {
  assert.deepEqual(validateTestPlan(PLAN, "", "", "", DESIGN, "simple", stateWith([])).errors, []);

  const state = stateWith([resolvedEscalation("ESC-001", ["TC-002"])]);
  const notRun = {
    resultRows: "| TC-001 | 通过 | EV-001 | |\n| TC-002 | 未执行 | — | 无浏览器自动化 |",
    planActualRows:
      "| TC-001 | 通过 | 通过 | EV-001 | — | — |\n| TC-002 | 通过 | 未执行 | — | ESC-001 | TC-002 |",
    uncovered:
      "| 条目 | 类别/原因 | 升级ID | 接受项键 | 接受结论 |\n|---|---|---|---|---|\n| TC-002 | 未自动化 | ESC-001 | TC-002 | 真人接受继续 |",
  };
  assert.deepEqual(validateTestReport(report(notRun), PLAN, state).errors, []);

  // Missing 接受项键 in structured mode -> ERR-ESC-002 with example.
  const missingKey = {
    ...notRun,
    planActualRows:
      "| TC-001 | 通过 | 通过 | EV-001 | — | — |\n| TC-002 | 通过 | 未执行 | — | ESC-001 |  |",
    uncovered:
      "| 条目 | 类别/原因 | 升级ID | 接受项键 | 接受结论 |\n|---|---|---|---|---|\n| TC-002 | 未自动化 | ESC-001 |  | 真人接受继续 |",
  };
  const missingErrors = validateTestReport(report(missingKey), PLAN, state).errors;
  assert.ok(missingErrors.some((item) => item.includes("ERR-ESC-002")));
  // Not just the TC-ID: a non-TC key is rejected for an unexecuted TC.
  const wrongKeyForTc = {
    ...notRun,
    planActualRows:
      "| TC-001 | 通过 | 通过 | EV-001 | — | — |\n| TC-002 | 通过 | 未执行 | — | ESC-001 | UI-004 |",
    uncovered:
      "| 条目 | 类别/原因 | 升级ID | 接受项键 | 接受结论 |\n|---|---|---|---|---|\n| TC-002 | 未自动化 | ESC-001 | UI-004 | 真人接受继续 |",
  };
  const wrongKeyErrors = validateTestReport(report(wrongKeyForTc), PLAN, state).errors;
  assert.ok(wrongKeyErrors.some((item) => item.includes("ERR-ESC-004") && item.includes("TC-002")));

  // Key not accepted by the escalation -> ERR-ESC-004 with acceptable keys.
  const rejected = {
    ...notRun,
    planActualRows:
      "| TC-001 | 通过 | 通过 | EV-001 | — | — |\n| TC-002 | 通过 | 未执行 | — | ESC-001 | TC-010 |",
    uncovered:
      "| 条目 | 类别/原因 | 升级ID | 接受项键 | 接受结论 |\n|---|---|---|---|---|\n| TC-002 | 未自动化 | ESC-001 | TC-010 | 真人接受继续 |",
  };
  const rejectedErrors = validateTestReport(report(rejected), PLAN, state).errors;
  assert.ok(
    rejectedErrors.some(
      (item) =>
        item.includes("ERR-ESC-004") &&
        item.includes("可接受键清单") &&
        item.includes("TC-002") &&
        item.includes("acceptedItems"),
    ),
    rejectedErrors.join(" | "),
  );

  // Unknown or unresolved escalation -> ERR-ESC-001 keywords.
  const unknownState = stateWith([resolvedEscalation("ESC-002", ["TC-002"])]);
  const unknownErrors = validateTestReport(report(notRun), PLAN, unknownState).errors;
  assert.ok(unknownErrors.some((item) => item.includes("ESC-001") && item.includes("不存在")));
  const openState = stateWith([
    resolvedEscalation("ESC-001", ["TC-002"], { status: "open" }),
  ]);
  const openErrors = validateTestReport(report(notRun), PLAN, openState).errors;
  assert.ok(openErrors.some((item) => item.includes("ESC-001") && item.includes("尚未")));
});

test("report §8 wildcard and explicit keys; TC-* is not a wildcard; legacy column derivation warns but matches exactly", () => {
  // Explicit wildcard: escalation accepts "*" and the key column writes "*".
  const wildcardState = stateWith([resolvedEscalation("ESC-001", ["*"])]);
  const wildcardReport = report({
    uncovered:
      "| 条目 | 类别/原因 | 升级ID | 接受项键 | 接受结论 |\n|---|---|---|---|---|\n| TC-002 | 人工走查 | ESC-001 | * | 真人接受 |",
  });
  assert.deepEqual(validateTestReport(wildcardReport, PLAN, wildcardState).errors, []);

  // TC-* never matches TC-002.
  const tstarState = stateWith([resolvedEscalation("ESC-001", ["TC-*"])]);
  const tstarErrors = validateTestReport(
    report({
      uncovered:
        "| 条目 | 类别/原因 | 升级ID | 接受项键 | 接受结论 |\n|---|---|---|---|---|\n| TC-002 | 人工走查 | ESC-001 | TC-002 | 真人接受 |",
    }),
    PLAN,
    tstarState,
  ).errors;
  assert.ok(tstarErrors.some((item) => item.includes("ERR-ESC-004")));

  // Structured mode missing the 接受项键 column altogether -> ERR-ESC-002.
  const state = stateWith([resolvedEscalation("ESC-001", ["TC-002"])]);
  const legacyReport = report({
    uncovered:
      "| 条目 | 类别/原因 | 升级ID | 接受结论 |\n|---|---|---|---|\n| TC-002 | 人工走查 | ESC-001 | 真人接受 |",
  });
  const structuredErrors = validateTestReport(legacyReport, PLAN, state).errors;
  assert.ok(structuredErrors.some((item) => item.includes("ERR-ESC-002")));

  // Legacy state (missing escalationRefMode) derives the key from the item cell exactly + warning.
  const legacy = { ...state, escalationRefMode: "legacy" };
  const legacyResult = validateTestReport(legacyReport, PLAN, legacy);
  assert.deepEqual(legacyResult.errors, []);
  assert.ok(legacyResult.warnings.some((item) => item.includes("legacy 推导")));

  // Legacy escalation without acceptedItemKeys matches by canonicalized acceptedItems.
  const legacyEsc = { ...state, escalationRefMode: "legacy", escalations: [resolvedEscalation("ESC-001", ["tc-002"])] };
  // tc-002 canonicalizes to id TC-002, while legacy cell item TC-001? item is TC-002 -> accepted.
  assert.deepEqual(
    validateTestReport(
      report({
        uncovered:
          "| 条目 | 类别/原因 | 升级ID | 接受结论 |\n|---|---|---|---|\n| TC-002 | 人工走查 | ESC-001 | 真人接受 |",
      }),
      PLAN,
      legacyEsc,
    ).errors,
    [],
  );
});

test("risk lines require explicit keys (or compact refs) in structured mode and never match free text", () => {
  const planWithRisk = (riskLine) =>
    PLAN.replace("### 10.5 回归范围依据", `### 10.5 回归范围依据\n${riskLine}\n\n### 10.5b 其余`);
  const state = stateWith([resolvedEscalation("ESC-001", ["TC-002", "人工走查"])]);
  const okPlan = planWithRisk("人工走查：真实浏览器渲染（ESC-001；接受项键：TC-002）。");
  assert.deepEqual(validateTestPlan(okPlan, "", "", "", DESIGN, "simple", state).errors, []);
  const compactPlan = planWithRisk("人工走查：真实浏览器渲染（ESC-001[人工走查]）。");
  assert.deepEqual(validateTestPlan(compactPlan, "", "", "", DESIGN, "simple", state).errors, []);

  // Missing key -> ERR-ESC-002.
  const noKey = validateTestPlan(
    planWithRisk("人工走查：真实浏览器渲染（已由真人接受 ESC-001）。"),
    "",
    "",
    "",
    DESIGN,
    "simple",
    state,
  );
  assert.ok(noKey.errors.some((item) => item.includes("ERR-ESC-002")), noKey.errors.join(" | "));

  // Key not accepted -> ERR-ESC-004 with acceptable keys.
  const wrongKey = validateTestPlan(
    planWithRisk("人工走查：真实浏览器渲染（ESC-001；接受项键：policy:other）。"),
    "",
    "",
    "",
    DESIGN,
    "simple",
    state,
  );
  assert.ok(
    wrongKey.errors.some((item) => item.includes("ERR-ESC-004") && item.includes("可接受键清单")),
    wrongKey.errors.join(" | "),
  );

  // Two ESCs where each accepts one of the keys -> passes; one accepts none -> error.
  const twoEstado = stateWith([
    resolvedEscalation("ESC-001", ["TC-001"]),
    resolvedEscalation("ESC-002", ["TC-002"]),
  ]);
  const multiOk = validateTestPlan(
    planWithRisk("人工走查：真实浏览器（ESC-001, ESC-002；接受项键：TC-001、TC-002）。"),
    "",
    "",
    "",
    DESIGN,
    "simple",
    twoEstado,
  );
  assert.deepEqual(multiOk.errors, [], multiOk.errors.join(" | "));
  const multiBad = validateTestPlan(
    planWithRisk("人工走查：真实浏览器（ESC-001, ESC-002；接受项键：TC-001）。"),
    "",
    "",
    "",
    DESIGN,
    "simple",
    twoEstado,
  );
  assert.ok(multiBad.errors.some((item) => item.includes("ESC-002") && item.includes("ERR-ESC-004")));

  // No ESC at all -> ERR-TEST-051.
  const noEsc = validateTestPlan(
    planWithRisk("人工走查：真实浏览器渲染无法测量。"),
    "",
    "",
    "",
    DESIGN,
    "simple",
    state,
  );
  assert.ok(noEsc.errors.some((item) => item.includes("未关联已解决且明确接受的升级记录")));

  // Report body risk line: ESC without key in structured -> ERR-ESC-002; explicit key passes.
  const riskyReport = report({
    summary: "执行独立功能用例与 NFR 验证；人工走查：真实浏览器渲染无法测量（ESC-001）。",
  });
  const structuredErrors = validateTestReport(riskyReport, PLAN, state).errors;
  assert.ok(structuredErrors.some((item) => item.includes("ERR-ESC-002")), structuredErrors.join(" | "));
  const acceptedReport = report({
    summary: "执行独立功能用例与 NFR 验证；人工走查：真实浏览器渲染无法测量（ESC-001；接受项键：人工走查）。",
  });
  assert.deepEqual(validateTestReport(acceptedReport, PLAN, state).errors, []);
});

// ------------------------------------------------------------------ constraint inheritance

function replaceConstraintRows(rows) {
  return TEMPLATES["simple-design"].replace(
    /(## \d+\. 约束继承与新增[\s\S]*?\n\n\| 约束 \| 分类（继承自基线\/新增\/待定） \| 来源\/依据 \| 接受项键 \|\n\|---\|---\|---\|---\|\n)(?:\|.*\n?)*/,
    `$1${rows}\n`,
  );
}

test("constraint table binds pending constraints to the actual ESC ID + 接受项键; decision and wrong ESC never pass", () => {
  const markdown = replaceConstraintRows(
    "| 待定约束A | 待定 | ESC-001（真人裁决） | 待定约束A |",
  );
  const good = {
    ...v2State(),
    escalations: [resolvedEscalation("ESC-001", ["待定约束A"])],
  };
  assert.deepEqual(validateSimpleDesign(markdown, good).errors, []);

  // Source contains only "ESC-" (no actual ESC-\d{3}) -> ERR-ESC-001.
  const noRealId = replaceConstraintRows("| 待定约束A | 待定 | ESC-（见裁决） | 待定约束A |");
  const noRealIdErrors = validateSimpleDesign(noRealId, good).errors;
  assert.ok(noRealIdErrors.some((item) => item.includes("ERR-ESC-001")));

  // Source references a different ESC than the one that accepts -> blocked.
  const wrongEsc = {
    ...good,
    escalations: [
      resolvedEscalation("ESC-001", ["别的约束"]),
      resolvedEscalation("ESC-002", ["待定约束A"]),
    ],
  };
  const wrongErrors = validateSimpleDesign(markdown, wrongEsc).errors;
  assert.ok(
    wrongErrors.some((item) => item.includes("ESC-001") && item.includes("ERR-ESC-004")),
    wrongErrors.join(" | "),
  );

  // Decision text alone never accepts.
  const decisionOnly = {
    ...v2State(),
    escalations: [resolvedEscalation("ESC-001", [], { decision: "真人裁决：接受待定约束A" })],
  };
  assert.ok(validateSimpleDesign(markdown, decisionOnly).errors.some((item) => item.includes("ERR-ESC-004")));

  // Structured mode without 接受项键 column -> ERR-ESC-002.
  const noColumn = TEMPLATES["simple-design"].replace(
    /(\| 约束 \| 分类（继承自基线\/新增\/待定） \| 来源\/依据 \| 接受项键 \|\n\|---\|---\|---\|---\|\n)(?:\|.*\n?)*/,
    "| 约束 | 分类（继承自基线/新增/待定） | 来源/依据 |\n|---|---|---|\n| 待定约束A | 待定 | ESC-001 |\n",
  );
  assert.notEqual(noColumn, TEMPLATES["simple-design"]);
  const noColumnErrors = validateSimpleDesign(noColumn, good).errors;
  assert.ok(noColumnErrors.some((item) => item.includes("ERR-ESC-002")), noColumnErrors.join(" | "));
});

// ------------------------------------------------------------------ req_escalate / GA / material

test("req_escalate resolve validates acceptedItems, stores originals + canonical keys, and echoes them", async () => {
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: DESIGN,
    overrides: v2({ stage: "design_p2", leadSessionID: lead.sessionID }),
  });
  state.escalations = [
    {
      id: "ESC-001",
      topic: "接受项",
      context: "",
      options: [],
      status: "open",
      openedAt: NOW,
    },
  ];
  // Save through the store (developmentState already saved, re-save updated copy).
  const { saveState, loadState } = await import("../lib/store.js");
  saveState(state);

  const text = await service.escalateAction(state.controlDir, lead, {
    requirementId: state.id,
    action: "resolve",
    escalationId: "ESC-001",
    decision: "接受",
    acceptedItems: ["tc-002", "file:./src/a.css", "人工走查", "人工走查"],
  });
  const current = loadState(state.controlDir, state.id);
  const esc = current.escalations[0];
  assert.deepEqual(esc.acceptedItems, ["tc-002", "file:./src/a.css", "人工走查"]);
  assert.deepEqual(esc.acceptedItemKeys, ["TC-002", "file:src/a.css", "人工走查"]);
  assert.match(text, /canonical 键：TC-002、file:src\/a\.css、人工走查/);

  // Invalid/empty/single-character items are rejected with ERR-ESC-003 and never written.
  const second = developmentState({
    mode: "simple",
    simpleDesign: DESIGN,
    overrides: v2({ stage: "design_p2", leadSessionID: lead.sessionID }),
  });
  second.state.escalations = [
    { id: "ESC-001", topic: "接受项", context: "", options: [], status: "open", openedAt: NOW },
  ];
  saveState(second.state);
  await assert.rejects(
    () =>
      service.escalateAction(second.state.controlDir, lead, {
        requirementId: second.state.id,
        action: "resolve",
        escalationId: "ESC-001",
        decision: "接受",
        acceptedItems: ["TC-002", "—", "a"],
      }),
    /ERR-ESC-003/,
  );
  const untouched = loadState(second.state.controlDir, second.state.id);
  assert.equal(untouched.escalations[0].status, "open", "invalid items leave the escalation open");
  assert.equal(untouched.escalations[0].acceptedItems, undefined);
});

test("review material and GA document display canonical accepted keys", async () => {
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: DESIGN,
    overrides: v2({ stage: "ga", leadSessionID: lead.sessionID }),
  });
  state.escalations = [resolvedEscalation("ESC-001", ["TC-002", "人工走查"])];
  state.gaAnalysis = {
    status: "completed",
    itemIds: [],
    attempts: 1,
    materialDigest: "0".repeat(64),
    noFindingsBasis: {
      rationale: "生命周期摘要与已有改进项清单均已核对，未发现与项目无关的通用模式。",
      materialDigest: "0".repeat(64),
    },
  };
  state.gaAnalysisAttempts = [
    { attempt: 1, at: new Date().toISOString(), by: "req-improvement-analyst", source: "analyst", outcome: "empty", materialDigest: "0".repeat(64) },
  ];
  const { saveState } = await import("../lib/store.js");
  saveState(state);
  const material = service.buildReviewMaterial(state, "code_review", "req-code-reviewer");
  assert.match(material.text, /接受项键（canonical）/);
  assert.match(material.text, /TC-002、人工走查/);
  const ga = await service.deliverGa(state.controlDir, lead, {
    requirementId: state.id,
    version: "1.0.0",
    notes: "none",
  });
  assert.match(ga, /已 GA 交付/);
  const { readFileSync } = await import("node:fs");
  const gaDoc = readFileSync(path.join(state.controlDir, ".requirements", state.id, "ga.md"), "utf8");
  assert.match(gaDoc, /接受项键（canonical）.*TC-002、人工走查/);
});
