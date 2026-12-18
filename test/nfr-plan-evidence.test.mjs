// TODO 51/53/54/55/57: NFR measurement plans, structured measurements + independent recompute,
// unified NFR evidence blockers, risk-domain profiles, independent verification and post-release.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { NFR_CATEGORIES } from "../lib/constants.js";
import {
  NFR_RISK_DOMAINS,
  riskDomainCategories,
  riskDomainRuleBlockers,
  riskDomainForCategory,
  riskDomainGuidance,
} from "../lib/nfr-domains.js";
import { parseNfrPlan } from "../lib/nfr-plan.js";
import {
  parseNfrMeasurementResult,
  evaluateNfrMeasurement,
  summarizeNfrMeasurement,
  planEnvironmentHash,
} from "../lib/nfr-measurement.js";
import {
  computeEnvironmentHash,
} from "../lib/evidence-model.js";
import {
  nfrEvidenceBlockers,
  independentVerificationBlockers,
  postReleaseRequired,
  postReleaseBlockers,
} from "../lib/nfr-evidence.js";
import { sha256 } from "../lib/util.js";

const PLAN = `# 测试计划

## 3. NFR 验证方案

| NFR-ID | 场景 | 工作负载与数据 | 环境 | 测量口径 | 阈值与基线 | 执行映射 | 证据与判定 |
|---|---|---|---|---|---|---|---|
| NFR-001 | 查询 1000 条记录 | 1k 行、并发 1、热缓存、持续 30s | Node 22/Linux x64/4C8G/本地盘 | ms；p95；warm-up 5 次；30 样本 | <200ms（绝对）；baseline 175ms | TC-003；槽位 nfr；工具 node bench；automated | 原始输出 evidence/EV-xxx-nfr.json；失败即阻断；不可测量转评审并升级 |
| NFR-002 | 结构评审 | 模块职责与依赖方向评审 | 评审环境 | 评审检查项通过 | <= 0 个阻塞问题 | TC-004；槽位 nfr；review | REVIEW:code_review；评审记录；未通过即阻断 |
| NFR-003 | 观察记录 | 观察可用性指标 | — | — | — | TC-005；槽位 nfr；automated | 记录观测值；不阻断 |

## 4. 测试用例

| ID | 对应TP/REQ | 设计测试点 | 正向 oracle | 反向/边界 oracle | 证据模式 | 前置 | 步骤 | 优先级 |
|---|---|---|---|---|---|---|---|---|
| TC-003 | TP-001 / REQ-001 | TDP-001 | 查询返回 200 且耗时 <200ms | 超时返回错误码 | automated | 无 | 执行 | P0 |
| TC-004 | TP-001 / REQ-001 | TDP-002 | 评审结论为通过并记录 | 缺评审记录被阻断 | review | 无 | 评审 | P1 |
| TC-005 | TP-001 / REQ-001 | TDP-003 | 记录观测值 | 缺失记录告警 | automated | 无 | 观察 | P2 |
`;

const REPORT = `# 测试报告

## 4. NFR 验证结果

| NFR-ID | 实测值/分布 | 基线值/差值 | 阈值 | 环境摘要 | 证据ID | 结论 |
|---|---|---|---|---|---|---|
| NFR-001 | 183 ms (p95, n=30) | 175 ms | <200ms | Node 22/Linux x64 | EV-001 | 通过 |
| NFR-002 | 人工评审记录 | — | — | — | REVIEW:code_review | 通过 |
| NFR-003 | 观测记录 | — | — | — | — | 通过 |
`;

const RAW_HASH = sha256('{"samples":[180,183,186]}');

function makeState({ evidence = [], escalations = [], reviews = [], verificationSummary, rawFile = '{"samples":[180,183,186]}' } = {}) {
  const controlDir = mkdtempSync(path.join(os.tmpdir(), "dsh-nfr-ctl-"));
  const codeDir = mkdtempSync(path.join(os.tmpdir(), "dsh-nfr-code-"));
  const id = "REQ-20260101-001";
  const dir = path.join(controlDir, ".requirements", id);
  mkdirSync(path.join(dir, "evidence"), { recursive: true });
  const design = "# 简易设计\n\n## 6. NFR 与设计响应\n\n| NFR-ID | 类别 | 指标 | 目标值 | 测量方法 | 设计措施 | 证据模式 | 依据引用 |\n|---|---|---|---|---|---|---|---|\n";
  writeFileSync(path.join(dir, "design-simple.md"), design, "utf8");
  if (rawFile !== undefined) {
    writeFileSync(path.join(dir, "evidence", "EV-001-nfr.json"), rawFile, "utf8");
  }
  const artifact = {
    kind: "simple-design",
    path: "design-simple.md",
    sha256: sha256(design),
    submittedAt: "2026-01-01T00:00:00.000Z",
    submittedBy: "fixture",
    version: 1,
  };
  const rows = [
    { category: "性能/容量", status: "applicable", rationale: "性能可测", priority: "release-blocker", impactSurface: "查询接口" },
    { category: "可维护性", status: "applicable", rationale: "结构可评审", priority: "required", impactSurface: "模块边界" },
    { category: "可观测性", status: "applicable", rationale: "需观测", priority: "observational", impactSurface: "日志" },
  ];
  const metrics = [
    { category: "性能/容量", indicator: "查询响应时间", targetValue: "p95 <200ms", measureMethod: "基准测量", evidenceMode: "automated", nfrId: "NFR-001" },
    { category: "可维护性", indicator: "模块边界", targetValue: "结构评审通过", measureMethod: "评审", evidenceMode: "review", nfrId: "NFR-002" },
    { category: "可观测性", indicator: "日志可观测", targetValue: "有观测记录", measureMethod: "观察", evidenceMode: "automated", nfrId: "NFR-003" },
  ];
  const state = {
    schemaVersion: 1,
    id,
    title: "NFR 证据",
    description: "NFR 证据",
    type: "normal",
    mode: "simple",
    workflowVersion: 2,
    proposer: "tester",
    controlDir,
    codeDir,
    branch: "main",
    baseCommit: "abc",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    revision: 0,
    stage: "testing",
    status: "active",
    blockedOn: null,
    scope: { frozen: true, baselineRequirementIds: ["REQ-001"] },
    feasibility: { conditions: [], confirmedByReviewer: true },
    artifacts: { "simple-design": artifact },
    questions: [],
    reviews,
    defects: [],
    evidence,
    changes: [],
    escalations,
    config: { commands: {}, autoDetected: false },
    gaAnalysis: { status: "pending", itemIds: [], attempts: 0 },
    autoDrive: { enabled: false, paused: false, continuations: 0, noProgressCount: 0, lastRevision: 0, lastStage: "" },
    history: [],
    developmentStartedAt: "2026-01-01T00:00:00.000Z",
    baselineTriage: { completed: true, configOk: true, failures: [] },
    nfrApplicabilityMode: "enforced",
    evidencePolicy: { mode: "v2" },
    nfrApplicability: {
      schemaVersion: 1,
      sourceMode: "simple",
      artifactKind: "simple-design",
      artifactHash: sha256(design),
      artifactVersion: 1,
      mode: "some",
      challengeProfile: "full",
      rows,
      metrics,
      precheck: { triggered: [], triggers: [], hits: [] },
      challenges: [],
      confirmation: {
        confirmedBy: "req-tester",
        confirmedAt: "2026-01-01T00:00:00.000Z",
        artifactKind: "simple-design",
        artifactHash: sha256(design),
        artifactVersion: 1,
        schemaVersion: 1,
        mode: "some",
      },
      status: "confirmed",
      confirmedAt: "2026-01-01T00:00:00.000Z",
    },
    codeFingerprint: "fp",
    ...(verificationSummary ? { verificationSummary } : {}),
  };
  return state;
}

function planFor(state, planMarkdown = PLAN) {
  const priorities = { "NFR-001": "release-blocker", "NFR-002": "required", "NFR-003": "observational" };
  const categories = { "NFR-001": "性能/容量", "NFR-002": "可维护性", "NFR-003": "可观测性" };
  return parseNfrPlan(planMarkdown, [
    { nfrId: "NFR-001", indicator: "查询响应时间", category: "性能/容量", applicable: true },
    { nfrId: "NFR-002", indicator: "模块边界", category: "可维护性", applicable: true },
    { nfrId: "NFR-003", indicator: "日志可观测", category: "可观测性", applicable: true },
  ], { priorities, categories, tcIds: ["TC-003", "TC-004", "TC-005"] });
}

function makeEvidence(state, overrides = {}) {
  const plan = planFor(state);
  const planHash = plan.planHashByNfrId["NFR-001"];
  const envHash = "sha256:" + "a".repeat(64);
  return {
    id: "EV-001",
    kind: "nfr",
    purpose: "nfr",
    command: "node bench",
    exitCode: 0,
    durationMs: 10,
    at: "2026-01-02T00:00:00.000Z",
    logPath: "",
    logHash: "0",
    fingerprint: "fp",
    baseline: false,
    summary: "nfr",
    nfrIds: ["NFR-001"],
    measurement: {
      schemaVersion: 1,
      nfrId: "NFR-001",
      scenario: "查询 1000 条记录",
      metric: "response_time_ms",
      value: 183,
      unit: "ms",
      aggregate: "p95",
      sampleCount: 30,
      threshold: { operator: "<", value: 200, unit: "ms" },
      environmentHash: envHash,
      planHash,
      selfVerdict: "pass",
      computedVerdict: "pass",
      rawPath: "evidence/EV-001-nfr.json",
      rawHash: RAW_HASH,
    },
    environmentHash: envHash,
    ...overrides,
  };
}

const RULE_ESC = {
  id: "ESC-001",
  topic: "review",
  context: "review",
  options: ["接受", "拒绝"],
  status: "resolved",
  decision: "接受 review 证据",
  requirementAction: "continue",
  acceptedItems: ["nfr:NFR-002:review"],
  openedAt: "2026-01-01T00:00:00.000Z",
  resolvedAt: "2026-01-01T00:00:00.000Z",
};

test("risk-domain profiles cover all 16 categories without overlap and give guidance + rules", () => {
  const categories = riskDomainCategories();
  assert.equal(categories.length, NFR_CATEGORIES.length);
  assert.deepEqual([...categories].sort(), [...NFR_CATEGORIES].sort());
  assert.equal(riskDomainForCategory("性能/容量").id, "perf-capacity-cost");
  assert.equal(riskDomainForCategory("可用性/可靠性").id, "availability-reliability");
  assert.equal(riskDomainForCategory("安全").id, "security-privacy-compliance");
  assert.equal(riskDomainForCategory("可维护性").id, "maintainability-testability");
  assert.equal(riskDomainForCategory("可观测性").id, "observability-operations");
  assert.equal(riskDomainForCategory("兼容性").id, "compatibility-deployment");
  assert.equal(riskDomainForCategory("易用性/可访问性").id, "usability-accessibility");
  // guidance is per present domain only
  const guidance = riskDomainGuidance(["性能/容量", "可维护性"]);
  assert.ok(guidance.some((line) => line.includes("性能/容量/成本")));
  assert.ok(guidance.some((line) => line.includes("可维护性/可测试性")));
  assert.ok(!guidance.some((line) => line.includes("易用性/可访问性")));

  const perfMissing = riskDomainRuleBlockers({ nfrId: "NFR-001", category: "性能/容量", workload: "1k 行", environment: "Node 22", measurement: "单次 time", thresholdAndBaseline: "<200ms" });
  assert.ok(perfMissing.some((item) => item.code === "ERR-NFR-041"));
  const relMissing = riskDomainRuleBlockers({ nfrId: "NFR-002", category: "可用性/可靠性", measurement: "正常运行" });
  assert.ok(relMissing.some((item) => item.code === "ERR-NFR-042"));
  const secMissing = riskDomainRuleBlockers({ nfrId: "NFR-003", category: "安全", measurement: "检查配置" });
  assert.ok(secMissing.some((item) => item.code === "ERR-NFR-043"));
  const manualMissing = riskDomainRuleBlockers({ nfrId: "NFR-004", category: "易用性/可访问性", measurement: "检查界面", execution: { evidenceMode: "automated" } });
  assert.ok(manualMissing.some((item) => item.code === "ERR-NFR-043"));
});

test("H4 plan parser: valid 8-column plan passes; missing/placeholder/domain fields blocked; observational light; legacy warns", () => {
  const state = makeState();
  const good = planFor(state);
  assert.equal(good.format, "v2");
  assert.deepEqual(good.errors, []);
  assert.ok(good.planHashByNfrId["NFR-001"]);

  const noWorkload = PLAN.replace("| 1k 行、并发 1、热缓存、持续 30s |", "| 待定 |");
  const e1 = planFor(state, noWorkload);
  assert.ok(e1.errors.some((item) => item.code === "ERR-NFR-040" && item.message.includes("NFR-001")));

  const singleTime = PLAN.replace("ms；p95；warm-up 5 次；30 样本", "单次 time");
  const e2 = planFor(state, singleTime);
  assert.ok(e2.errors.some((item) => item.code === "ERR-NFR-041"));

  const missingTc = PLAN.replace("TC-003；槽位 nfr；工具 node bench；automated", "槽位 nfr；automated");
  const e3 = planFor(state, missingTc);
  assert.ok(e3.errors.some((item) => item.code === "ERR-NFR-044"));

  const orphanTc = PLAN.replace("TC-003；槽位 nfr；工具 node bench；automated", "TC-999；槽位 nfr；automated");
  const e4 = planFor(state, orphanTc);
  assert.ok(e4.errors.some((item) => item.code === "ERR-NFR-044"));

  // observational may be light (scenario / execution / evidence only)
  const light = PLAN.replace("| NFR-003 | 观察记录 | 观察可用性指标 | — | — | — | TC-005；槽位 nfr；automated | 记录观测值；不阻断 |", "| NFR-003 | 观察记录 | — | — | — | — | TC-005；槽位 nfr；automated | 记录观测值；不阻断 |");
  assert.deepEqual(planFor(state, light).errors, []);

  // legacy 5-column format → warnings only (migration), hash still available
  const legacyPlan = PLAN.replace(/## 3\. NFR 验证方案[\s\S]*?## 4\./, `## 3. NFR 验证方案\n\n| NFR-ID | 指标 | 验证方法 | 工具/数据 | 通过标准 |\n|---|---|---|---|---|\n| NFR-001 | 查询响应时间 | 测量 | 测试脚本 | <200ms |\n| NFR-002 | 模块边界 | 评审 | 评审 | 通过 |\n| NFR-003 | 日志 | 观察 | 日志 | 记录 |\n\n## 4.`);
  const legacy = planFor(state, legacyPlan);
  assert.equal(legacy.format, "legacy");
  assert.deepEqual(legacy.errors, []);
  assert.ok(legacy.warnings.some((item) => item.code === "ERR-NFR-040"));
});

test("H5 measurement JSON: parse, independent verdict, unit/threshold/sample/environment checks", () => {
  const resultJson = {
    schemaVersion: 1,
    nfrId: "NFR-001",
    scenario: "查询 1000 条记录",
    metric: "response_time_ms",
    value: 183,
    unit: "ms",
    aggregate: "p95",
    sampleCount: 30,
    samples: [180, 183, 186],
    threshold: { operator: "<", value: 200, unit: "ms" },
    baselineValue: 175,
    environmentHash: "sha256:" + "b".repeat(64),
    verdict: "pass",
  };
  const text = `bench noise\n${JSON.stringify(resultJson)}\n`;
  const parsed = parseNfrMeasurementResult(text, { nfrId: "NFR-001", scenario: "查询 1000 条记录" });
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.result.value, 183);
  assert.ok(parsed.rawHash);

  const summary = summarizeNfrMeasurement(parsed.result, { planHash: "plan-hash", rawPath: "evidence/EV-001-nfr.json", rawHash: parsed.rawHash });
  assert.equal(summary.computedVerdict, "pass");
  assert.equal(summary.samples, undefined, "samples are never stored in the state summary");

  // exit code 0 / self verdict pass cannot override an above-threshold value
  const over = { ...parsed.result, value: 250, verdict: "pass" };
  const overEval = evaluateNfrMeasurement(over, undefined, {});
  assert.equal(overEval.verdict, "fail");
  assert.ok(overEval.blockers.some((item) => item.code === "ERR-NFR-047"));
  assert.ok(overEval.blockers.some((item) => item.code === "ERR-NFR-025"));

  // malformed / missing fields → ERR-NFR-045
  const bad = parseNfrMeasurementResult('{"nfrId":"NFR-001"}');
  assert.ok(bad.errors.some((item) => item.code === "ERR-NFR-045"));
  assert.ok(parseNfrMeasurementResult("no json at all").errors.some((item) => item.code === "ERR-NFR-045"));
  const badEnv = parseNfrMeasurementResult(JSON.stringify({ ...resultJson, environmentHash: "nope" }));
  assert.ok(badEnv.errors.some((item) => item.code === "ERR-NFR-049"));

  const state = makeState();
  const plan = planFor(state);
  const planRow = plan.byNfrId["NFR-001"];
  // threshold mismatch vs plan
  const wrongThreshold = { ...parsed.result, threshold: { operator: "<", value: 500, unit: "ms" } };
  const tEval = evaluateNfrMeasurement(wrongThreshold, planRow, {});
  assert.ok(tEval.blockers.some((item) => item.code === "ERR-NFR-046"));
  // aggregate / sample count mismatch vs plan
  const wrongAgg = evaluateNfrMeasurement({ ...parsed.result, aggregate: "p99" }, planRow, {});
  assert.ok(wrongAgg.blockers.some((item) => item.code === "ERR-NFR-048"));
  const lowSamples = evaluateNfrMeasurement({ ...parsed.result, sampleCount: 5 }, planRow, {});
  assert.ok(lowSamples.blockers.some((item) => item.code === "ERR-NFR-048"));
  // p95 needs ≥20 samples unless accepted via acceptedItems
  const lowNoPlan = evaluateNfrMeasurement({ ...parsed.result, sampleCount: 10 }, undefined, {});
  assert.ok(lowNoPlan.blockers.some((item) => item.code === "ERR-NFR-048"));
  const acceptedLow = evaluateNfrMeasurement({ ...parsed.result, sampleCount: 10 }, undefined, {
    acceptedItems: ["nfr-samples:NFR-001"],
  });
  assert.ok(!acceptedLow.blockers.some((item) => item.code === "ERR-NFR-048"));
  // planHash / environmentHash stale
  const staleHash = evaluateNfrMeasurement(summary, planRow, {
    planHash: "different-plan",
    environmentHash: "sha256:" + "c".repeat(64),
  });
  assert.ok(staleHash.blockers.filter((item) => item.code === "ERR-NFR-024").length >= 2);
  // environment hash changes when environment/plan tokens change
  const env = { os: "linux", arch: "x64", runtime: "node", runtimeVersion: "v22" };
  const h = planEnvironmentHash(env, planRow);
  assert.equal(computeEnvironmentHash({ env, planEnvTokens: planRow.environment, planLoadTokens: `${planRow.workload}|${planRow.measurement}` }), h);
});

test("H1 unified nfrEvidenceBlockers: valid evidence passes, every design negative case blocks", () => {
  const state = makeState({ escalations: [RULE_ESC] });
  const ev = makeEvidence(state);
  state.evidence = [ev];
  const blockers = nfrEvidenceBlockers(state, REPORT, "fp", { planMarkdown: PLAN });
  assert.deepEqual(blockers, [], `expected clean NFR evidence, got: ${blockers.map((b) => b.message).join(" | ")}`);

  const run = (overrideEvidence, report = REPORT, extraState = {}) => {
    const s = makeState({ escalations: [RULE_ESC], ...extraState });
    s.evidence = overrideEvidence ? [makeEvidence(s, typeof overrideEvidence === "function" ? overrideEvidence(s) : overrideEvidence)] : [];
    return nfrEvidenceBlockers(s, report, "fp", { planMarkdown: PLAN });
  };

  // 1. borrowed functional/build EV
  const borrowed = run((s) => ({ ...makeEvidence(s), kind: "functional", purpose: "functional", measurement: undefined, nfrIds: undefined }));
  assert.ok(borrowed.some((item) => item.code === "ERR-EVID-031"));
  // 2. baseline / failed / stale
  assert.ok(run({ baseline: true }).some((item) => item.code === "ERR-NFR-021"));
  assert.ok(run({ exitCode: 1 }).some((item) => item.code === "ERR-NFR-021"));
  assert.ok(run({ fingerprint: "old" }).some((item) => item.code === "ERR-NFR-021"));
  // 3. nfrId mismatch
  assert.ok(run((s) => ({ ...makeEvidence(s), nfrIds: ["NFR-002"] })).some((item) => item.code === "ERR-NFR-022"));
  // 4. exit 0 but over threshold with self-reported pass
  const over = run((s) => {
    const base = makeEvidence(s);
    return { ...base, measurement: { ...base.measurement, value: 250, selfVerdict: "pass", computedVerdict: "pass" } };
  });
  assert.ok(over.some((item) => item.code === "ERR-NFR-047"));
  assert.ok(over.some((item) => item.code === "ERR-NFR-025"));
  // 5. report conclusion negative / invalid
  const negative = run(undefined, REPORT.replace("| EV-001 | 通过 |", "| EV-001 | 未通过 |"));
  assert.ok(negative.some((item) => item.code === "ERR-NFR-027"));
  const partial = run(undefined, REPORT.replace("| EV-001 | 通过 |", "| EV-001 | 部分通过 |"));
  assert.ok(partial.some((item) => item.code === "ERR-NFR-027"));
  // 6. missing report row / unknown EV
  const missingRow = run(undefined, REPORT.replace(/^\| NFR-001 \|.*\n/m, ""));
  assert.ok(missingRow.some((item) => item.code === "ERR-NFR-020"));
  const unknownEv = run(undefined, REPORT.replace("EV-001", "EV-999"));
  assert.ok(unknownEv.some((item) => item.code === "ERR-NFR-020"));
  // 7. release-blocker cannot be waived by ordinary risk acceptance
  const waive = makeState({ escalations: [{ ...RULE_ESC, acceptedItems: ["nfr:NFR-001"] }] });
  waive.evidence = [makeEvidence(waive, { exitCode: 1 })];
  const waived = nfrEvidenceBlockers(waive, REPORT, "fp", { planMarkdown: PLAN });
  assert.ok(waived.some((item) => item.code === "ERR-NFR-029"));
  // 8. missing raw result file / raw hash mismatch
  const sRaw = makeState({ escalations: [RULE_ESC], rawFile: "different content" });
  sRaw.evidence = [makeEvidence(sRaw)];
  assert.ok(nfrEvidenceBlockers(sRaw, REPORT, "fp", { planMarkdown: PLAN }).some((item) => item.code === "ERR-NFR-024"));
  // review NFR requires a review record or exact human acceptance
  const noReview = makeState();
  noReview.evidence = [makeEvidence(noReview)];
  assert.ok(nfrEvidenceBlockers(noReview, REPORT, "fp", { planMarkdown: PLAN }).some((item) => item.code === "ERR-NFR-028"));
  // observational row missing does not block
  const noObservational = makeState({ escalations: [RULE_ESC] });
  noObservational.evidence = [makeEvidence(noObservational)];
  const obsBlockers = nfrEvidenceBlockers(noObservational, REPORT.replace(/^\| NFR-003 \|.*\n/m, ""), "fp", { planMarkdown: PLAN });
  assert.deepEqual(obsBlockers, []);
});

test("H8 independent verification + evidence-summary authorization + post-release closure", () => {
  const devEv = (state) => makeEvidence(state, { runBy: { role: "req-developer", agent: "req-developer", source: "developer" } });
  const testerEv = (state) => makeEvidence(state, { runBy: { role: "req-tester", agent: "req-tester", source: "tester" } });

  const devState = makeState({ escalations: [RULE_ESC] });
  devState.evidence = [devEv(devState)];
  const noSummary = independentVerificationBlockers(devState, REPORT, { currentFingerprint: "fp" });
  assert.ok(noSummary.some((item) => item.code === "ERR-NFR-055"));

  const summaryReport = `${REPORT}\n## 13. 验证方式与范围裁剪\n\n验证方式：仅证据汇总\n裁剪范围：NFR-001 未由测试独立复测，仅汇总开发证据\n残余风险：性能回归未被独立复测，观察期监控兜底\n授权来源：ESC-002\n`;
  // missing ESC acceptedItems evidence-summary
  assert.ok(independentVerificationBlockers(devState, summaryReport, { currentFingerprint: "fp" }).some((item) => item.code === "ERR-NFR-056"));
  const summaryEsc = { ...RULE_ESC, id: "ESC-002", acceptedItems: ["nfr:NFR-002:review", "evidence-summary"] };
  const authorized = makeState({ escalations: [summaryEsc] });
  authorized.evidence = [devEv(authorized)];
  assert.deepEqual(independentVerificationBlockers(authorized, summaryReport, { currentFingerprint: "fp" }), []);

  // claiming 独立验证通过 in summary mode is blocked
  const claim = summaryReport.replace("验证方式：仅证据汇总", "验证方式：仅证据汇总（独立验证通过）");
  assert.ok(
    independentVerificationBlockers(authorized, claim, { currentFingerprint: "fp" }).some((item) => item.code === "ERR-NFR-056"),
  );
  // missing residual risk / scope
  const incomplete = `${REPORT}\n## 13. 验证方式与范围裁剪\n\n验证方式：仅证据汇总\n授权来源：ESC-002\n`;
  assert.ok(independentVerificationBlockers(authorized, incomplete, { currentFingerprint: "fp" }).length > 0);

  const testerState = makeState({ escalations: [RULE_ESC] });
  testerState.evidence = [testerEv(testerState)];
  assert.deepEqual(independentVerificationBlockers(testerState, REPORT, { currentFingerprint: "fp" }), []);

  // post-release closure for high-risk release-blocker NFRs
  const high = makeState({ escalations: [RULE_ESC] });
  assert.equal(postReleaseRequired(high).required, true);
  assert.ok(postReleaseRequired(high).nfrIds.includes("NFR-001"));
  assert.ok(postReleaseBlockers(high, "# GA\n\n## 测试结论\n通过\n").some((item) => item.code === "ERR-NFR-057"));
  assert.deepEqual(postReleaseBlockers(high, "## 上线后监控与回滚\n\n- 监控指标：查询 p95\n- 告警阈值：p95 > 200ms 持续 5 分钟\n- 观察期：上线后 7 天\n- 回滚条件：错误率 >1% 时回滚"), []);
  const accepted = makeState({ escalations: [{ ...RULE_ESC, acceptedItems: ["nfr:NFR-002:review", "post-release:NFR-001"] }] });
  assert.deepEqual(postReleaseBlockers(accepted, "# GA\n\n无章节\n"), []);
  // low-risk (only required/observational NFRs) does not require post-release
  const low = makeState();
  low.nfrApplicability = { ...low.nfrApplicability, rows: low.nfrApplicability.rows.map((row) => ({ ...row, priority: "required" })) };
  assert.equal(postReleaseRequired(low).required, false);
  assert.deepEqual(postReleaseBlockers(low, "# GA\n"), []);
});
