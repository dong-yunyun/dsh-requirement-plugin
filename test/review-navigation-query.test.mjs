// TODO 24 / OPT-06: review navigation + scope-restricted query.
import test from "node:test";
import assert from "node:assert/strict";

import { TEMPLATES } from "../lib/constants.js";
import { buildReviewNavigation, renderReviewNavigation } from "../lib/review-navigation.js";
import { reviewQueryAllowedFiles, reviewQuery, sanitizeQueryAudit } from "../lib/review-query.js";
import { buildReviewMaterial } from "../lib/service/review-input.js";
import { loadState, saveState } from "../lib/store.js";
import { developmentState } from "./gate-fixtures.mjs";

const UI_SIMPLE_DESIGN = TEMPLATES["simple-design"]
  .replace("界面类需求：否", "界面类需求：是")
  .replaceAll("src/example.js", "src/ui.js");

function codeReviewState() {
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: UI_SIMPLE_DESIGN,
    featureFiles: { "src/ui.js": "export function render() {}\n" },
  });
  state.stage = "code_review";
  saveState(state);
  return state;
}

test("navigation renders changed files, hotspots, design entries and evidence deterministically", () => {
  const state = codeReviewState();
  const nav = buildReviewNavigation(state, "code_review", "req-code-reviewer");
  const rendered = renderReviewNavigation(nav);
  assert.match(rendered, /审阅导航/);
  assert.match(rendered, /范围内变更文件/);
  assert.match(rendered, /风险热点/);
  assert.match(rendered, /受影响设计条目/);
  assert.match(rendered, /验证证据摘要/);
  assert.equal(renderReviewNavigation(buildReviewNavigation(state, "code_review", "req-code-reviewer")), rendered);
  const material = buildReviewMaterial(state, "code_review", "req-code-reviewer");
  assert.match(material.text, /审阅导航（自动生成/);
  assert.ok(material.text.indexOf("审阅导航") < material.text.indexOf("评审纪律") + 2000);
});

test("allowed files are scope-restricted per stage and ga_analysis has no query access", () => {
  const state = codeReviewState();
  const codeAllowed = reviewQueryAllowedFiles(state, "code_review", "req-code-reviewer");
  assert.ok(codeAllowed.includes("AGENTS.md"));
  assert.ok(codeAllowed.includes("dev-report.md"));
  assert.ok(codeAllowed.includes("src/ui.js"));
  assert.equal(reviewQueryAllowedFiles(state, "ga_analysis", "req-quality-reviewer").length, 0);
});

test("reviewQuery reads allowed delivery file lines and searches; denies out-of-scope and traversal paths with audit", async () => {
  const state = codeReviewState();
  const ctx = { agent: "req-code-reviewer", sessionID: "ses_review_query" };
  const out = await reviewQuery(state.controlDir, ctx, {
    requirementId: state.id,
    path: "dev-report.md",
    startLine: 1,
    endLine: 5,
  });
  assert.match(out, /受限查询结果/);
  assert.match(out, /1:/);

  const search = await reviewQuery(state.controlDir, ctx, {
    requirementId: state.id,
    path: "dev-report.md",
    search: "开发完成报告",
  });
  assert.match(search, /搜索/);

  await assert.rejects(
    () => reviewQuery(state.controlDir, ctx, { requirementId: state.id, path: "../../secret.txt" }),
    /ERR-SEC-003/,
  );
  await assert.rejects(
    () => reviewQuery(state.controlDir, ctx, { requirementId: state.id, path: "/etc/passwd" }),
    /ERR-SEC-003/,
  );
  const saved = loadState(state.controlDir, state.id);
  const audits = saved.reviewQueries ?? [];
  assert.ok(audits.length >= 4);
  const denied = audits.filter((item) => item.denied);
  assert.ok(denied.some((item) => /ERR-SEC-003/.test(item.reason ?? "")));
});

test("non-reviewer role is rejected and audited; audit entries redact secrets and truncate lengths", async () => {
  const state = codeReviewState();
  await assert.rejects(
    () =>
      reviewQuery(state.controlDir, { agent: "req-developer", sessionID: "ses_dev" }, {
        requirementId: state.id,
        path: "dev-report.md",
      }),
    /只允许评审人/,
  );
  const saved = loadState(state.controlDir, state.id);
  assert.ok((saved.reviewQueries ?? []).some((item) => item.denied && item.reviewer === "req-developer"));

  const secret = "sk-1234567890abcdefghijklmnop";
  const sanitized = sanitizeQueryAudit({
    at: new Date().toISOString(),
    stage: "code_review",
    reviewer: "req-code-reviewer",
    path: `x/${"a".repeat(300)}`,
    startLine: 1,
    endLine: 2,
    search: `token=${secret} ${"b".repeat(200)}`,
    resultLines: 0,
    denied: true,
    reason: `bad ${secret} ${"c".repeat(400)}`,
  });
  assert.ok(!sanitized.path.includes("a".repeat(257)));
  assert.equal(sanitized.pathLength, 302);
  assert.ok(!sanitized.search.includes(secret));
  assert.ok(sanitized.search.length <= 128);
  assert.ok(sanitized.searchLength >= 200);
  assert.ok(!sanitized.reason.includes(secret));
  assert.ok(sanitized.reason.length <= 256);
});
