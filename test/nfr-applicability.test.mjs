// TODO 50 / H3: zero-applicability NFR must be challengeable; 16-category table, precheck,
// independent challenges/confirmation, binding/invalidation, evidence effect, templates/checklists.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  NFR_CHALLENGE_QUESTIONS,
  NFR_PRIORITIES,
  checkNfrApplicability,
  evaluateNfrApplicability,
  invalidateNfrApplicability,
  nfrApplicabilityEnforced,
  nfrApplicabilityGateBlockers,
  nfrApplicabilityPrecheck,
  nfrApplicabilityRecordFor,
  nfrApplicabilityStatusText,
  precheckHitAddressed,
  validateNfrChallenges,
} from "../lib/nfr-applicability.js";
import { NFR_CATEGORIES } from "../lib/constants.js";
import { clarificationMd, nfrChallengeRecordsFor, NFR_FIXTURE_INAPPLICABLE } from "./fixtures.mjs";
import { nfrEvidenceIndicatorsFor, nfrIndicatorsFor } from "../lib/gates.js";

const EMPTY_PRECHECK = { triggers: [], presumedCategories: [], ignoredSignals: [] };

function zeroTableRows() {
  const rows = [
    ["性能/容量", "纯函数单次本地计算，无批量/并发负载", "REQ-001；§4 范围外", "一旦引入批量/并发/外部服务则转为适用"],
    ["可用性/可靠性", "纯函数，无外部依赖，不会失败", "REQ-001；§6 原型", "一旦引入外部依赖或失败恢复要求则转为适用"],
    ["可扩展性", "单线程/无并发，固定 1 个函数，无扩展", "§4 范围外", "一旦要求新增类型或扩展点则转为适用"],
    ["安全", "无权限/无鉴权；可信输入，不处理不可信", "REQ-001；§4 范围外", "一旦处理不可信输入或权限则转为适用"],
    ["隐私/数据保护", "无个人/无敏感数据，不采集不落盘", "§4 范围外", "一旦处理个人信息则转为适用"],
    ["合规", "无合规/无监管/无审计要求，无敏感数据", "§10 不做项；§4 范围外", "一旦受法规约束则转为适用"],
    ["兼容性", "无旧版本/无迁移，单一平台固定", "§10 运行环境", "一旦兼容旧版本则转为适用"],
    ["可维护性", "无代码/纯文档，由评审与结构测试覆盖", "§4 范围外", "一旦涉及代码变更则转为适用"],
    ["可测试性", "无代码/纯文档，静态检查与结构测试覆盖", "§4 范围外", "一旦涉及可执行代码则转为适用"],
    ["可观测性", "本地工具，无服务/无日志/无告警", "§6 原型", "一旦引入服务或告警则转为适用"],
    ["易用性/可访问性", "非界面/无界面/纯 CLI 库，无前端", "§4 范围外", "一旦提供界面则转为适用"],
    ["可移植性/部署", "单机/本地运行，无部署/不打包/无多环境", "§10 运行环境", "一旦多环境部署则转为适用"],
    ["本地化/国际化", "单语言/仅中文，不涉及多语言", "§2 需求", "一旦多语言则转为适用"],
    ["数据保留/备份", "无持久化/不落盘/纯内存，无状态", "§4 范围外", "一旦写文件或数据库则转为适用"],
    ["成本/资源", "本地计算，无额外成本/无云/无配额", "§10 运行环境", "一旦引入云资源则转为适用"],
    ["运维/可操作性", "本地工具，本地运行，无服务/无运维", "§4 范围外", "一旦需要运维值守则转为适用"],
  ];
  return [
    "| 类别 | 适用性 | 影响面与依据 | 依据引用 | 反证/再评估触发条件 | 优先级(适用时) |",
    "|---|---|---|---|---|---|",
    ...rows.map((row) => `| ${row[0]} | 不适用 | ${row[1]} | ${row[2]} | ${row[3]} | — |`),
  ].join("\n");
}

function zeroClarification() {
  return clarificationMd
    .replace(/### 7\.1 NFR 适用性审查表[\s\S]*?(?=### 7\.2)/, `### 7.1 NFR 适用性审查表（16 类逐类必填；标准与简易模式同口径）\n\n${zeroTableRows()}\n\n`)
    .replace(/### 7\.2 NFR 指标表[\s\S]*?(?=## 8\.)/, "### 7.2 NFR 指标表（仅列适用类别）\n\n零适用（经逐类挑战确认）。\n\n");
}

const artifactHash = "a".repeat(64);

function norm(challenges) {
  const res = validateNfrChallenges({
    stage: "clarification_review",
    reviewer: "req-quality-reviewer",
    requiredReviewers: ["req-quality-reviewer"],
    artifactHash,
    challenges,
    decision: "approved",
    rows: [],
    mode: "zero",
  });
  if (res.errors.length > 0) throw new Error(res.errors.join(" | "));
  return res.normalized;
}

function recordForState(record) {
  return {
    id: "REQ-20261218-001",
    mode: "standard",
    workflowVersion: 2,
    nfrApplicabilityMode: "enforced",
    artifacts: {
      clarification: { kind: "clarification", path: "x", sha256: artifactHash, submittedAt: "", submittedBy: "req-clarifier", version: 1 },
    },
    nfrApplicability: record,
  };
}

test("16-category applicability table: some mode passes with 8 applicable; evidenceIndicators excludes review/observational", () => {
  const checked = checkNfrApplicability(clarificationMd, {
    kind: "clarification",
    mode: "standard",
    requirements: ["REQ-001"],
    precheck: EMPTY_PRECHECK,
  });
  assert.deepEqual(checked.validation.errors, [], checked.validation.errors.join(" | "));
  assert.equal(checked.decision.mode, "some");
  assert.equal(checked.decision.rows.length, 16);
  assert.deepEqual(checked.decision.rows.map((r) => r.category), [...NFR_CATEGORIES]);
  assert.equal(checked.decision.metrics.length, 8);
  assert.deepEqual(checked.decision.evidenceIndicators, [], "automated metrics here are observational and review ones excluded");
  for (const category of NFR_CATEGORIES) {
    assert.ok((NFR_CHALLENGE_QUESTIONS[category] ?? []).length >= 1, `question bank for ${category}`);
  }
  assert.deepEqual(NFR_PRIORITIES, ["release-blocker", "required", "observational"]);
});

test("zero applicability: missing/partial challenges, overturned, bad question and self-confirmation are blocked; complete 16 upheld + confirmation produces zero record", () => {
  const md = zeroClarification();
  const checked = checkNfrApplicability(md, {
    kind: "clarification",
    mode: "standard",
    requirements: ["REQ-001"],
    precheck: EMPTY_PRECHECK,
  });
  assert.deepEqual(checked.validation.errors, [], checked.validation.errors.join(" | "));
  assert.equal(checked.decision.mode, "zero");
  assert.deepEqual(checked.decision.indicators, []);
  assert.deepEqual(checked.decision.evidenceIndicators, []);

  const base = {
    artifactKind: "clarification",
    artifactMarkdown: md,
    artifactHash,
    artifactVersion: 1,
    sourceMode: "standard",
    requirements: ["REQ-001"],
    precheck: EMPTY_PRECHECK,
    reviewerRole: "req-quality-reviewer",
    confirmation: { nfrApplicabilityConfirmed: true },
  };
  const noChallenges = evaluateNfrApplicability({ ...base, challenges: [] });
  assert.ok(noChallenges.errors.some((e) => e.includes("ERR-NFR-009")));
  assert.equal(noChallenges.record, undefined);

  const all = norm(nfrChallengeRecordsFor(NFR_CATEGORIES));
  const complete = evaluateNfrApplicability({ ...base, challenges: all });
  assert.deepEqual(complete.errors, [], complete.errors.join(" | "));
  assert.equal(complete.record.mode, "zero");
  assert.equal(complete.record.confirmation.mode, "zero");
  assert.equal(complete.record.confirmation.applicabilityConfirmed, true);
  assert.equal(complete.record.rows.length, 16);
  assert.equal(complete.record.challenges.length, 16);
  assert.match(nfrApplicabilityStatusText(recordForState(complete.record)), /已确认-零适用/);

  // missing one category.
  const missing = all.filter((item) => item.category !== "安全");
  const missingRes = evaluateNfrApplicability({ ...base, challenges: missing });
  assert.ok(missingRes.errors.some((e) => e.includes("ERR-NFR-009")), missingRes.errors.join(" | "));

  // overturned category → must become applicable/补指标.
  const overturned = all.map((item, index) => (index === 0 ? { ...item, verdict: "overturned" } : item));
  const overRes = evaluateNfrApplicability({ ...base, challenges: overturned });
  assert.ok(overRes.errors.some((e) => e.includes("ERR-NFR-009") && e.includes("推翻")), overRes.errors.join(" | "));

  // question not in bank → ERR-NFR-010.
  const badQuestion = all.map((item, index) => (index === 0 ? { ...item, question: "随便问一个不在问句库的问题" } : item));
  const badQ = evaluateNfrApplicability({ ...base, challenges: badQuestion });
  assert.ok(badQ.errors.some((e) => e.includes("ERR-NFR-010")), badQ.errors.join(" | "));

  // author/other role cannot confirm → ERR-REV-030.
  const selfConfirm = evaluateNfrApplicability({ ...base, challenges: all, reviewerRole: "req-clarifier" });
  assert.ok(selfConfirm.errors.some((e) => e.includes("ERR-REV-030")), selfConfirm.errors.join(" | "));

  // missing explicit confirmation → ERR-NFR-009.
  const noConfirm = evaluateNfrApplicability({ ...base, challenges: all, confirmation: {} });
  assert.ok(noConfirm.errors.some((e) => e.includes("ERR-NFR-009")), noConfirm.errors.join(" | "));

  // validateNfrChallenges normalizes reviewer/time/hash and rejects placeholder answer/reason.
  const normalized = validateNfrChallenges({
    stage: "clarification_review",
    reviewer: "req-quality-reviewer",
    requiredReviewers: ["req-quality-reviewer"],
    artifactHash,
    challenges: all.slice(0, 2),
    decision: "approved",
    rows: [],
    mode: "zero",
  });
  assert.deepEqual(normalized.errors, []);
  assert.equal(normalized.normalized[0].challengedBy, "req-quality-reviewer");
  assert.equal(normalized.normalized[0].artifactHash, artifactHash);
  const bad = validateNfrChallenges({
    stage: "clarification_review",
    reviewer: "req-quality-reviewer",
    requiredReviewers: ["req-quality-reviewer"],
    artifactHash,
    challenges: [{ ...all[0], answer: "无", reason: "同意" }],
    decision: "approved",
    rows: [],
    mode: "zero",
  });
  assert.ok(bad.errors.some((e) => e.includes("ERR-NFR-010")));
});

test("some mode needs inapplicable challenges + nfrPriorityConfirmed; toggled applicability and thresholds confirmed", () => {
  const base = {
    artifactKind: "clarification",
    artifactMarkdown: clarificationMd,
    artifactHash,
    artifactVersion: 1,
    sourceMode: "standard",
    requirements: ["REQ-001"],
    precheck: EMPTY_PRECHECK,
    reviewerRole: "req-quality-reviewer",
  };
  const challenges = norm(nfrChallengeRecordsFor(NFR_FIXTURE_INAPPLICABLE));
  const noPriority = evaluateNfrApplicability({ ...base, challenges, confirmation: {} });
  assert.ok(noPriority.errors.some((e) => e.includes("ERR-NFR-007")), noPriority.errors.join(" | "));
  const ok = evaluateNfrApplicability({ ...base, challenges, confirmation: { nfrPriorityConfirmed: true } });
  assert.deepEqual(ok.errors, [], ok.errors.join(" | "));
  assert.equal(ok.record.mode, "some");
  assert.equal(ok.record.confirmation.priorityConfirmed, true);
  assert.equal(ok.record.metrics.length, 8);
  const missingChallenges = evaluateNfrApplicability({ ...base, challenges: [], confirmation: { nfrPriorityConfirmed: true } });
  assert.ok(missingChallenges.errors.some((e) => e.includes("ERR-NFR-009")));
});

test("table errors: placeholder/short reason, missing category, missing trigger, precheck hit without mechanism-level refutation", () => {
  const shortRow = clarificationMd.replace(
    /\| 可扩展性 \| 不适用 \| [^|]+ \|/,
    "| 可扩展性 | 不适用 | 无 |",
  );
  const shortRes = checkNfrApplicability(shortRow, { kind: "clarification", mode: "standard", requirements: ["REQ-001"], precheck: EMPTY_PRECHECK });
  assert.ok(shortRes.validation.errors.some((e) => e.includes("ERR-NFR-004")), shortRes.validation.errors.join(" | "));

  const missingTrigger = clarificationMd.replace(
    /\| 合规 \| 不适用 \| ([^|]+) \| ([^|]+) \| [^|]+ \|/,
    "| 合规 | 不适用 | $1 | $2 | — |",
  );
  const triggerRes = checkNfrApplicability(missingTrigger, { kind: "clarification", mode: "standard", requirements: ["REQ-001"], precheck: EMPTY_PRECHECK });
  assert.ok(triggerRes.validation.errors.some((e) => e.includes("ERR-NFR-004")), triggerRes.validation.errors.join(" | "));

  const missingRow = clarificationMd.replace(/\| 运维\/可操作性 \| 不适用 \|[^\n]*\n/, "");
  const missingRes = checkNfrApplicability(missingRow, { kind: "clarification", mode: "standard", requirements: ["REQ-001"], precheck: EMPTY_PRECHECK });
  assert.ok(missingRes.validation.errors.some((e) => e.includes("ERR-NFR-002")), missingRes.validation.errors.join(" | "));

  // Precheck hit FEAT-UI but usability row judged inapplicable without a refutation token.
  const md = `## 2. 功能需求\n\n界面类需求：是；提供页面渲染与交互。\n\n## 7. 非功能指标\n\n### 7.1 NFR 适用性审查表\n\n${zeroTableRows().replace(
    "| 易用性/可访问性 | 不适用 | 非界面/无界面/纯 CLI 库，无前端 |",
    "| 易用性/可访问性 | 不适用 | 本期产品仅实现基础计算与查询能力 |",
  )}\n\n### 7.2 NFR 指标表\n\n零适用（经逐类挑战确认）。\n`;
  const precheck = nfrApplicabilityPrecheck({ requirementMarkdown: md });
  assert.ok(precheck.presumedCategories.includes("易用性/可访问性"));
  const precheckRes = checkNfrApplicability(md, { kind: "clarification", mode: "standard", requirements: ["REQ-001"], precheck });
  assert.ok(precheckRes.validation.errors.some((e) => e.includes("ERR-NFR-008")), precheckRes.validation.errors.join(" | "));
  assert.equal(precheckHitAddressed({ category: "易用性/可访问性", status: "inapplicable", impactSurface: "非界面/无界面/纯 CLI 库", rationale: "", basisRefs: [] }, { feature: "FEAT-UI", label: "界面", source: "x", strength: "keyword", presumedCategories: ["易用性/可访问性"], evidence: "界面" }), true);
});

test("record binding/invalidation, zero applicability releases nfr evidence requirement, gates show blockers/legacy warning", () => {
  const md = zeroClarification();
  const checked = checkNfrApplicability(md, { kind: "clarification", mode: "standard", requirements: ["REQ-001"], precheck: EMPTY_PRECHECK });
  const evaluated = evaluateNfrApplicability({
    artifactKind: "clarification",
    artifactMarkdown: md,
    artifactHash,
    artifactVersion: 1,
    sourceMode: "standard",
    requirements: ["REQ-001"],
    precheck: EMPTY_PRECHECK,
    challenges: norm(nfrChallengeRecordsFor(NFR_CATEGORIES)),
    reviewerRole: "req-quality-reviewer",
    confirmation: { nfrApplicabilityConfirmed: true },
  });
  void checked;
  assert.ok(evaluated.record);
  const state = recordForState(evaluated.record);
  assert.equal(nfrApplicabilityRecordFor(state).record.mode, "zero");
  assert.deepEqual(nfrIndicatorsFor(state), []);
  assert.deepEqual(nfrEvidenceIndicatorsFor(state), []);
  assert.deepEqual(nfrApplicabilityGateBlockers(state, "testing"), []);

  // Artifact hash/version change invalidates the confirmed record.
  const changed = recordForState(evaluated.record);
  changed.artifacts.clarification.version = 2;
  assert.match(nfrApplicabilityRecordFor(changed).staleReason, /ERR-NFR-011/);
  assert.ok(nfrApplicabilityGateBlockers(changed, "design_p1").some((item) => item.includes("ERR-NFR-011")));

  const invalidated = recordForState({ ...evaluated.record });
  invalidateNfrApplicability(invalidated, "change-request", "2026-12-18T00:00:00Z");
  assert.match(nfrApplicabilityRecordFor(invalidated).staleReason, /ERR-NFR-011/);

  // Legacy requirement: no NFR applicability gate; warning only.
  const legacy = { workflowVersion: 1, nfrApplicabilityMode: undefined };
  assert.equal(nfrApplicabilityEnforced(legacy), false);
  assert.deepEqual(nfrApplicabilityGateBlockers(legacy, "testing"), []);

  // Some mode with an automated required metric requires nfr evidence.
  const someEval = evaluateNfrApplicability({
    artifactKind: "clarification",
    artifactMarkdown: clarificationMd,
    artifactHash,
    artifactVersion: 1,
    sourceMode: "standard",
    requirements: ["REQ-001"],
    precheck: EMPTY_PRECHECK,
    challenges: norm(nfrChallengeRecordsFor(NFR_FIXTURE_INAPPLICABLE)),
    reviewerRole: "req-quality-reviewer",
    confirmation: { nfrPriorityConfirmed: true },
  });
  const someRecord = someEval.record;
  someRecord.rows = someRecord.rows.map((row) => (row.category === "安全" ? { ...row, priority: "required" } : row));
  const someState = recordForState(someRecord);
  assert.ok(nfrEvidenceIndicatorsFor(someState).includes("NFR-003"), "automated required metric requires nfr evidence");
  assert.ok(!nfrEvidenceIndicatorsFor(someState).includes("NFR-004"), "review metric never requires nfr evidence");
});

test("templates/checklists/briefs/persona carry the H3 NFR and test-design-isolation requirements", async () => {
  const { CHECKLISTS, checklistForStage, STAGE_BRIEFS, TEMPLATES } = await import("../lib/constants.js");
  const ids = (group) => CHECKLISTS[group].map((item) => item.id);
  assert.ok(ids("clarification").includes("CL-17"));
  assert.ok(ids("clarification").includes("CL-18"));
  assert.ok(ids("design-p1").includes("P1-16"));
  assert.ok(ids("design-p1").includes("P1-17"));
  assert.ok(ids("design-p2").includes("P2-18"));
  assert.ok(ids("design-p2").includes("P2-19"));
  assert.ok(ids("simple-design").includes("SM-17"));
  assert.ok(ids("simple-design").includes("SM-18"));
  for (const id of ["TS-23", "TS-24", "TS-25"]) assert.ok(ids("test").includes(id), id);
  for (const id of ["TR-08", "TR-09"]) assert.ok(ids("test-code-review").includes(id), id);
  assert.ok(checklistForStage("clarification_review", "standard").some((item) => item.id === "CL-18"));
  assert.match(STAGE_BRIEFS.test_design, /TS-23|TS-24|TS-25/);
  assert.match(TEMPLATES["clarification"], /NFR 适用性审查表/);
  assert.match(TEMPLATES["simple-design"], /NFR 适用性审查表/);
  assert.match(TEMPLATES["test-plan"], /零适用/);
  assert.match(TEMPLATES["test-report"], /零适用/);
  const { personaFor } = await import("../roles.js");
  assert.match(personaFor("req-tester"), /TS-01\.\.TS-25/);
  assert.match(personaFor("req-quality-reviewer"), /nfrApplicabilityChallenges|适用性挑战|NFR 适用性/);
  const spec = readFileSync(path.resolve(import.meta.dirname, "..", "docs", "SPEC.md"), "utf8");
  assert.match(spec, /NFR 适用性|适用性挑战|test-design-isolation|测试设计隔离/);
});
