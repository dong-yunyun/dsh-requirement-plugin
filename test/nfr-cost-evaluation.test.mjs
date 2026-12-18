// TODO 50 / PR-0: NFR applicability cost metrics events, summary aggregation, pilot config and
// cost report validation (go/no-go decided by independent review + human confirmation, never AI).
import test from "node:test";
import assert from "node:assert/strict";
import {
  NFR_COST_EVENTS,
  collectNfrCostMetrics,
  createCostEvent,
  nfrCostEvent,
  pilotProfileFor,
  summarizeCostReport,
  validatePilotConfig,
} from "../lib/nfr-cost.js";

const state = {
  id: "REQ-20261218-001",
  type: "normal",
  mode: "standard",
  stage: "clarification_review",
  nfrApplicabilityPilot: undefined,
};

test("cost events: structured schema, field whitelist, no sensitive/path payloads", () => {
  const started = createCostEvent(state, "nfr.applicability.review.started", { round: 1, startedAt: "2026-12-18T00:00:00Z" });
  assert.equal(started.schemaVersion, 1);
  assert.equal(started.challengeProfile, "full");
  assert.equal(started.source, "plugin-event");
  const asked = createCostEvent(state, "nfr.applicability.challenge.asked", { category: "安全", questionId: "NFRQ-04-1" });
  assert.equal(asked.category, "安全");
  const verdict = createCostEvent(state, "nfr.applicability.challenge.verdict", { category: "安全", verdict: "upheld", durationMs: 1200 });
  assert.equal(verdict.verdict, "upheld");
  assert.ok(NFR_COST_EVENTS.includes("nfr.applicability.confirmed"));
  assert.throws(() => nfrCostEvent({ event: "nfr.applicability.review.started", requirementId: "R", requirementType: "normal", executionMode: "standard", stage: "clarification_review", source: "plugin-event", extra: "x" }), /ERR-NFR-015/);
  assert.throws(() => createCostEvent(state, "nfr.applicability.confirmed", { note: "password=secret" }), /ERR-NFR-015/);
});

test("cost summary aggregates rounds/challenges/overturned rate and invalidation counts", () => {
  const events = [
    createCostEvent(state, "nfr.applicability.review.started", { round: 1 }),
    createCostEvent(state, "nfr.applicability.challenge.asked", { category: "安全" }),
    createCostEvent(state, "nfr.applicability.challenge.asked", { category: "合规" }),
    createCostEvent(state, "nfr.applicability.challenge.verdict", { category: "安全", verdict: "upheld" }),
    createCostEvent(state, "nfr.applicability.challenge.verdict", { category: "合规", verdict: "overturned" }),
    createCostEvent(state, "nfr.applicability.confirmed", { outcome: "zero", endedAt: "2026-12-18T01:00:00Z" }),
    createCostEvent(state, "nfr.applicability.invalidated", { category: "合规" }),
  ];
  const summary = collectNfrCostMetrics(state, events);
  assert.equal(summary.events, 7);
  assert.equal(summary.zeroRequirements, 1);
  assert.equal(summary.challengeAsked, 2);
  assert.equal(summary.challengeVerdicts, 2);
  assert.equal(summary.overturned, 1);
  assert.equal(summary.overturnedRate, 0.5);
  assert.equal(summary.invalidationCount, 1);
  assert.equal(summary.avgChallengesPerZero, 2);
  assert.equal(summary.lastEventAt, "2026-12-18T01:00:00Z");
});

test("pilot config: default full; sampled-pilot requires approved report with independent review + human confirmation", () => {
  assert.deepEqual(validatePilotConfig(undefined, undefined), { ok: true, errors: [] });
  assert.deepEqual(validatePilotConfig({ mode: "full" }, undefined), { ok: true, errors: [] });
  const config = {
    mode: "sampled-pilot",
    reportId: "COST-001",
    reportDigest: "digest-1",
    approvedBy: "独立评审人",
    approvedAt: "2026-12-18",
  };
  assert.ok(validatePilotConfig(config, undefined).errors.some((e) => e.includes("ERR-NFR-017")));
  const missingHuman = {
    reportId: "COST-001",
    reportDigest: "digest-1",
    decision: "sampled-pilot",
    independentReviewer: "独立评审人",
  };
  assert.ok(validatePilotConfig(config, missingHuman).errors.some((e) => e.includes("ERR-NFR-017")));
  const selfApproved = { ...missingHuman, humanConfirmedBy: "主控", humanConfirmationItem: "nfr-cost:COST-001:sampled-pilot" };
  assert.ok(validatePilotConfig(config, selfApproved).ok, "explicit human confirmation item accepted (identity not verified by plugin)");
  assert.ok(validatePilotConfig(config, { ...selfApproved, humanConfirmationItem: "nfr-cost:COST-001:no-go" }).errors.some((e) => e.includes("ERR-NFR-017")));
  assert.ok(validatePilotConfig(config, { ...selfApproved, reportDigest: "tampered" }).errors.some((e) => e.includes("ERR-NFR-015")));
  assert.deepEqual(pilotProfileFor(config, selfApproved), { profile: "sampled", errors: [] });
  assert.equal(pilotProfileFor(config, undefined).profile, "full");
  assert.ok(pilotProfileFor({ mode: "sampled-pilot" }, undefined).errors.length > 0);
  assert.ok(validatePilotConfig({ mode: "other" }, undefined).errors.some((e) => e.includes("ERR-NFR-015")));
});

test("cost evaluation report: required dimensions, go/no-go decision, independent review and human confirmation item", () => {
  const good = `# 成本评估报告

## 口径
- 样本：20 个零适用需求
## 指标结果
- 挑战项数、轮次、耗时、被推翻率、漏检
## 选项对比
- full vs sampled-pilot vs tiered
## 安全与停止条件
- 阈值与回退
## 决策建议
- decision: sampled-pilot
## 独立评审
- 独立评审人：评审人 B，评审时间 2026-12-18
## 真人确认
- 确认项：nfr-cost:COST-001:sampled-pilot；确认人：提出人
`;
  assert.deepEqual(summarizeCostReport(good).errors, []);
  assert.equal(summarizeCostReport(good).decision, "sampled-pilot");
  assert.ok(summarizeCostReport(good.replace("## 选项对比", "## 其他")).errors.some((e) => e.includes("选项对比")));
  assert.ok(summarizeCostReport(good.replace("nfr-cost:COST-001:sampled-pilot", "无确认项")).errors.some((e) => e.includes("ERR-NFR-017")));
  assert.ok(summarizeCostReport(`${good}\n主控自批：auto-approved`).errors.some((e) => e.includes("ERR-NFR-017")));
});
