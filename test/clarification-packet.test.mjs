// TODO 74 (K2/K11): ClarificationPacket single facts source + semantic change classification.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { canAdvance } from "../lib/gates.js";
import {
  classifyPacketChange,
  clonePacketWithVersion,
  packetDomainHashes,
} from "../lib/packet-change.js";
import {
  CHANGE_IMPACT_VERSION,
  evaluateChangeImpact,
} from "../lib/change-impact.js";
import { clarificationMd, feasibilityMd, seedTechStackConfirmation, nfrApprovalExtras, NFR_FIXTURE_INAPPLICABLE } from "./fixtures.mjs";
import { TEMPLATES, checklistForStage } from "../lib/constants.js";

const lead = { agent: "req-lead", sessionID: "ses_packet_lead" };
const clarifier = { agent: "req-clarifier", sessionID: "ses_packet_clarifier" };
const quality = { agent: "req-quality-reviewer", sessionID: "ses_packet_quality" };
const designer = { agent: "req-designer-p2", sessionID: "ses_packet_designer" };

function makeDir(prefix = "dsh-packet-") {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function makeRequirement(content = clarificationMd, feasibility = feasibilityMd) {
  const dir = makeDir();
  writeFileSync(path.join(dir, "package.json"), "{}", "utf8");
  const created = await service.createRequirement(dir, lead, {
    description: "范围冻结与澄清包测试需求",
    codeDir: dir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  await seedTechStackConfirmation(service, dir, lead, clarifier, id);
  await service.artifactAction(dir, clarifier, {
    requirementId: id,
    kind: "clarification",
    content,
  });
  await service.artifactAction(dir, clarifier, {
    requirementId: id,
    kind: "feasibility",
    content: feasibility,
  });
  return { dir, id };
}

async function freeze(dir, id) {
  await service.confirmScope(dir, lead, {
    requirementId: id,
    confirmedBy: "需求提出人",
    note: "初始冻结",
    feasibilityConditionsAccepted: true,
  });
}

function addActiveArtifact(state, kind, file) {
  const content = `# ${kind}\n\nactive artifact\n`;
  writeFileSync(path.join(state.controlDir, ".requirements", state.id, file), content, "utf8");
  const record = {
    kind,
    path: path.join(state.controlDir, ".requirements", state.id, file),
    sha256: "0".repeat(64),
    submittedAt: new Date().toISOString(),
    submittedBy: "fixture",
    version: 1,
    status: "active",
  };
  state.artifacts[kind] = record;
  state.artifactHistory = state.artifactHistory ?? {};
  state.artifactHistory[kind] = [{ ...record }];
}

test("freeze compiles a deterministic packet v1; re-freezing unchanged content keeps the version", async () => {
  const { dir, id } = await makeRequirement();
  await freeze(dir, id);
  let state = loadState(dir, id);
  assert.equal(state.clarificationPacket.currentVersion, 1);
  const v1 = state.clarificationPackets[0];
  assert.equal(v1.packetVersion, 1);
  assert.equal(v1.previousPacketVersion, null);
  assert.match(v1.packetHash, /^[0-9a-f]{64}$/);
  assert.match(v1.semanticHash, /^[0-9a-f]{64}$/);
  assert.equal(v1.questions[0].id, "Q-001");
  assert.equal(v1.questions[0].disposition, "incorporated");
  assert.equal(v1.techStack.sourceQuestionId, "Q-001");
  assert.equal(v1.techStack.optionId, "OPT-A");
  assert.equal(v1.techStack.trustLevel, "lead-attested");
  assert.equal(state.scope.packetVersion, 1);
  assert.equal(state.scope.packetSemanticHash, v1.semanticHash);
  assert.ok(canAdvance(state).blockers.every((item) => !item.includes("ERR-CLAR-061")));

  await freeze(dir, id);
  state = loadState(dir, id);
  assert.equal(state.clarificationPacket.currentVersion, 1, "same packet hash → no new version");
  assert.equal(state.clarificationPacket.history.length, 1);
});

test("an answered question without disposition blocks clarification/design entry", async () => {
  const dir = makeDir();
  writeFileSync(path.join(dir, "package.json"), "{}", "utf8");
  const created = await service.createRequirement(dir, lead, {
    description: "未处置回答阻断测试",
    codeDir: dir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  await service.questionAction(dir, clarifier, {
    requirementId: id,
    action: "add",
    questions: [
      {
        text: "预期编码技术栈是什么？",
        why: "技术栈确认",
        blocking: true,
        kind: "tech-stack",
        options: [
          { optionId: "OPT-A", label: "Node.js 22 标准库", rationale: "沿用现有" },
          { optionId: "OPT-B", label: "Python 3.11 标准库", rationale: "备选" },
        ],
        recommendedOptionId: "OPT-A",
        recommendedReason: "沿用现有",
      },
    ],
  });
  await service.questionAction(dir, lead, {
    requirementId: id,
    action: "answer",
    answers: [
      { questionId: "Q-001", answer: "Node.js 22 标准库", optionId: "OPT-A", confirmedBy: "需求提出人" },
    ],
  });
  await assert.rejects(
    () =>
      service.artifactAction(dir, clarifier, {
        requirementId: id,
        kind: "clarification",
        content: clarificationMd,
      }),
    /ERR-CLAR-075|未处置|处置/,
    "the answer is only in qa.md and has not been incorporated into the clarification",
  );
  await service.artifactAction(dir, clarifier, {
    requirementId: id,
    kind: "feasibility",
    content: feasibilityMd,
  });
  // Even when the acceptance-source credential is an existing contract (so the clarification can
  // be submitted), an answered blocking question without a disposition blocks the packet compile.
  const existingContract = clarificationMd.replace(
    "| 提出人 | Q-001 |",
    "| 既有契约 | src/core.js#core |",
  );
  await service.artifactAction(dir, clarifier, {
    requirementId: id,
    kind: "clarification",
    content: existingContract,
  });
  await assert.rejects(
    () => service.confirmScope(dir, lead, { requirementId: id, confirmedBy: "需求提出人" }),
    /ERR-CLAR-064|ERR-CLAR-060/,
  );
});

test("CR wording-format change creates packet v2 with audit-only invalidation (downstream stays valid)", async () => {
  const { dir, id } = await makeRequirement();
  await freeze(dir, id);
  await service.advance(dir, lead, { requirementId: id });
  let state = loadState(dir, id);
  addActiveArtifact(state, "design-p2", "design-p2.md");
  addActiveArtifact(state, "test-plan", "test-plan.md");
  saveState(state);

  const opened = await service.changeAction(dir, lead, {
    requirementId: id,
    action: "open",
    description: "仅措辞修正",
    impact: "wording",
  });
  assert.match(opened, /实际分类在新 packet 冻结时计算/);
  state = loadState(dir, id);
  assert.ok(state.artifacts["design-p2"], "open no longer unconditionally invalidates downstream");
  assert.equal(state.changes[0].status, "open");

  // Pure wording edit: paragraph in the background section (outside the semantic model).
  const wordingOnly = clarificationMd.replace(
    "目标用户是调用方开发者，需要一个可复用的减法能力。",
    "目标用户是调用方开发者，需要一个可复用的减法能力（表述已更新）。",
  );
  await service.artifactAction(dir, clarifier, {
    requirementId: id,
    kind: "clarification",
    content: wordingOnly,
  });
  const refrozen = await service.confirmScope(dir, lead, {
    requirementId: id,
    confirmedBy: "需求提出人",
    feasibilityConditionsAccepted: true,
  });
  assert.match(refrozen, /packetVersion=v2/);
  state = loadState(dir, id);
  const history = state.clarificationPacket.history;
  assert.equal(history.length, 2);
  const v2 = history[1];
  assert.equal(v2.packetVersion, 2);
  assert.equal(v2.previousPacketVersion, 1);
  assert.equal(v2.changeClass, "wording-format");
  assert.equal(v2.semanticHash, history[0].semanticHash, "semanticHash unchanged");
  assert.notEqual(v2.packetHash, history[0].packetHash, "packetHash changes");
  const assessment = v2.changeAssessment;
  assert.equal(assessment.changeClass, "wording-format");
  assert.deepEqual(assessment.domains, []);
  assert.equal(assessment.impactClass, "audit-only");
  assert.deepEqual(assessment.changedPaths, []);
  assert.equal(state.artifacts["design-p2"].status ?? "active", "active", "design stays active");
  assert.ok(state.artifacts["test-plan"], "test plan stays active");
  assert.equal(state.changes[0].effectiveImpact, "wording");
  assert.equal(state.changes[0].resumeStage, "clarification_review");
  assert.match(history[0].supersededBy ?? "", /CR-001|packet-v2/);
});

test("semantic change invalidates only affected domains and reports ERR-CLAR-066 on self-reported wording", async () => {
  const { dir, id } = await makeRequirement();
  await freeze(dir, id);
  await service.advance(dir, lead, { requirementId: id });
  let state = loadState(dir, id);
  addActiveArtifact(state, "design-p2", "design-p2.md");
  addActiveArtifact(state, "test-plan", "test-plan.md");
  addActiveArtifact(state, "test-report", "test-report.md");
  saveState(state);

  await service.changeAction(dir, lead, {
    requirementId: id,
    action: "open",
    description: "验收标准变化（自报 wording，实际语义变化）",
    impact: "wording",
  });
  const semantic = clarificationMd.replace(
    "| REQ-001 | 提供 subtract(a, b) 返回 a - b | 输入 5 和 3 返回 2；输入非数字时抛出 TypeError | P0 |",
    "| REQ-001 | 提供 subtract(a, b) 返回 a - b | 输入 5 和 3 返回 2；输入非数字或空串时抛出 TypeError | P0 |",
  );
  await service.artifactAction(dir, clarifier, {
    requirementId: id,
    kind: "clarification",
    content: semantic,
  });
  const refrozen = await service.confirmScope(dir, lead, {
    requirementId: id,
    confirmedBy: "需求提出人",
    feasibilityConditionsAccepted: true,
  });
  assert.match(refrozen, /ERR-CLAR-066/);
  state = loadState(dir, id);
  const v2 = state.clarificationPacket.history[1];
  const assessment = v2.changeAssessment;
  assert.equal(assessment.changeClass, "semantic");
  assert.ok(assessment.domains.includes("req-acceptance"));
  assert.equal(assessment.reported?.value, "wording");
  assert.equal(assessment.impactClass, "domain-scoped");
  assert.ok(assessment.changedPaths.some((item) => item.includes("requirements[REQ-001]")));
  assert.deepEqual(assessment.invalidation.evidence.requiresRerun.includes("build"), false);
  assert.ok(assessment.invalidation.evidence.requiresRerun.includes("functional"));
  assert.equal(state.changes[0].effectiveImpact, "scope");
  assert.equal(state.changes[0].packetVersionAfter, 2);
  assert.ok(state.changes[0].affectedDomains.includes("req-acceptance"));
  assert.ok(state.artifacts["design-p2"], "design-p2 reapprove keeps the active artifact");
  assert.equal(state.artifacts["test-plan"], undefined, "test-plan is superseded");
  assert.equal(state.artifacts["test-report"], undefined, "test-report is superseded");
  const history = state.artifactHistory["test-plan"];
  assert.equal(history.at(-1).status, "superseded");
});

test("nfr-applicability change invalidates nfr/test artifacts and nfr evidence only (not build)", async () => {
  const { dir, id } = await makeRequirement();
  await freeze(dir, id);
  await service.advance(dir, lead, { requirementId: id });
  let state = loadState(dir, id);
  addActiveArtifact(state, "design-p2", "design-p2.md");
  addActiveArtifact(state, "test-plan", "test-plan.md");
  saveState(state);
  await service.changeAction(dir, lead, {
    requirementId: id,
    action: "open",
    description: "NFR 目标值变化",
    impact: "scope",
  });
  const nfrChanged = clarificationMd.replace(
    "| NFR-001 | 性能/容量 | 响应时间 | 单次计算小于 10ms | 单元测试计时 | automated | REQ-001；提出人确认 |",
    "| NFR-001 | 性能/容量 | 响应时间 | 单次计算小于 5ms | 单元测试计时 | automated | REQ-001；提出人确认 |",
  );
  await service.artifactAction(dir, clarifier, {
    requirementId: id,
    kind: "clarification",
    content: nfrChanged,
  });
  await service.confirmScope(dir, lead, {
    requirementId: id,
    confirmedBy: "需求提出人",
    feasibilityConditionsAccepted: true,
  });
  state = loadState(dir, id);
  const assessment = state.clarificationPacket.history[1].changeAssessment;
  assert.equal(assessment.changeClass, "semantic");
  assert.ok(assessment.domains.includes("nfr-applicability"));
  assert.deepEqual(assessment.domains, ["nfr-applicability"]);
  assert.ok(assessment.invalidation.evidence.requiresRerun.includes("nfr"));
  assert.equal(assessment.invalidation.evidence.requiresRerun.includes("build"), false);
  assert.ok(state.artifacts["design-p2"], "design artifact reapprove stays active");
  assert.equal(state.artifacts["test-plan"], undefined);
});

test("simple-mode unified review approval freezes a ClarificationPacket for downstream consumption", async () => {
  const dir = makeDir();
  writeFileSync(path.join(dir, "package.json"), "{}", "utf8");
  const created = await service.createRequirement(dir, lead, {
    description: "简易模式冻结澄清包",
    codeDir: dir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  await service.setMode(dir, lead, { requirementId: id, action: "set", mode: "simple" });
  await seedTechStackConfirmation(service, dir, lead, clarifier, id);
  await service.artifactAction(dir, designer, {
    requirementId: id,
    kind: "simple-design",
    content: TEMPLATES["simple-design"],
  });
  await service.advance(dir, lead, { requirementId: id });
  for (let part = 0; part < 64; part += 1) {
    const page = await service.reviewInput(dir, quality, { requirementId: id, part });
    const match = /第 (\d+)\/(\d+) 页/.exec(page);
    if (match && Number(match[1]) >= Number(match[2])) break;
  }
  const checklist = checklistForStage("simple_review", "simple").map((item) => ({
    id: item.id,
    result: "pass",
    evidence: "design-simple.md#§1.1",
  }));
  await service.reviewSubmit(dir, quality, {
    requirementId: id,
    stage: "simple_review",
    decision: "approved",
    checklist,
    ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
    summary: "统一评审通过，冻结澄清包。",
    feasibilityConfirmed: true,
  });
  const state = loadState(dir, id);
  assert.equal(state.clarificationPacket.currentVersion, 1);
  assert.equal(state.clarificationPackets[0].mode, "simple");
  assert.equal(state.scope.packetVersion, 1);
  assert.match(service.statusText(state), /冻结澄清包 packetVersion=v1/);
});

// ------------------------------------------------------------------ K11 pure classification

function basePacketFixture() {
  return {
    schemaVersion: 1,
    packetVersion: 1,
    requirementId: "REQ-20261218-001",
    mode: "standard",
    clarificationHash: "c1",
    feasibilityHash: "f1",
    conditionsHash: "x1",
    questionsRevision: 1,
    packetHash: "p1",
    semanticHash: "s1",
    frozenBy: "req-lead",
    frozenAt: "2026-12-18T00:00:00.000Z",
    previousPacketVersion: null,
    source: { rawRequirement: "r", rawRequirementHash: "rh", proposer: "tester", createdVersion: 2 },
    requirements: [
      { id: "REQ-001", description: "提供 subtract", acceptance: "5-3=2", priority: "P0" },
    ],
    acceptanceSemantics: [
      {
        reqId: "REQ-001",
        entry: "调用 subtract",
        boundary: "非数字抛错",
        counterEvidence: "返回值错误判不通过",
        thresholdOwner: "单次调用",
        source: "proposer",
        sourceRef: "Q-001",
      },
    ],
    scope: {
      inScope: ["REQ-001"],
      outOfScope: [{ item: "不做批量", reason: "单次调用" }],
      notDoByAngle: [{ angle: "ANG-01", decision: "不做批量", reason: "单次调用" }],
      candidateVerdicts: [{ name: "批量", verdict: "不做", reason: "单次调用" }],
    },
    constraints: [{ constraint: "纯函数", classification: "继承自基线", source: "REQ-001" }],
    nfr: {
      indicators: [
        { nfrId: "NFR-001", category: "性能/容量", indicator: "响应时间", target: "10ms", measurement: "计时", priority: "P1", applicability: "适用" },
      ],
    },
    techStack: {
      stack: "Node 22",
      runtime: "Node 22",
      sourceQuestionId: "Q-001",
      optionId: "OPT-A",
      confirmationId: "conf-1",
      confirmedBy: "需求提出人",
      confirmedAt: "2026-12-18",
      trustLevel: "lead-attested",
    },
    feasibility: {
      verdict: "feasible",
      conditions: [],
      conditionsAccepted: true,
    },
    questions: [
      {
        id: "Q-001",
        text: "技术栈？",
        answer: "Node 22",
        disposition: "incorporated",
        refs: ["REQ-001"],
        answeredBy: "需求提出人",
        confirmationId: "conf-1",
      },
    ],
    unresolved: [],
  };
}

test("classifyPacketChange: wording-format vs semantic domains vs conservative fallback (never trusts self-report)", () => {
  const prev = basePacketFixture();
  const wording = clonePacketWithVersion(prev, 2, { clarificationHash: "c2", packetHash: "p2" });
  const w = classifyPacketChange(prev, wording, { assessmentId: "PCA-001" });
  assert.equal(w.changeClass, "wording-format");
  assert.equal(w.impactClass, "audit-only");
  assert.deepEqual(w.domains, []);
  assert.equal(w.invalidation.evidence.mode, "none");

  const acceptance = clonePacketWithVersion(prev, 2, {
    packetHash: "p3",
    requirements: [{ ...prev.requirements[0], acceptance: "5-3=2；非数字抛 TypeError" }],
  });
  const a = classifyPacketChange(prev, acceptance, {
    assessmentId: "PCA-002",
    reported: { source: "cr-impact", value: "wording" },
  });
  assert.equal(a.changeClass, "semantic");
  assert.deepEqual(a.domains, ["req-acceptance"]);
  assert.equal(a.impactClass, "domain-scoped");
  assert.equal(a.reported?.value, "wording");
  assert.match(a.reason ?? "", /ERR-CLAR-066/);
  assert.ok(a.changedPaths.includes("requirements[REQ-001].acceptance"));
  assert.deepEqual(a.affectedReqIds, ["REQ-001"]);
  assert.equal(a.invalidation.evidence.requiresRerun.includes("build"), false);
  assert.ok(a.invalidation.evidence.requiresRerun.includes("functional"));
  assert.ok(a.invalidation.reviews.includes("test_code_review"));

  const nfr = clonePacketWithVersion(prev, 2, {
    packetHash: "p4",
    nfr: { indicators: [{ ...prev.nfr.indicators[0], target: "5ms" }] },
  });
  const n = classifyPacketChange(prev, nfr, { assessmentId: "PCA-003" });
  assert.deepEqual(n.domains, ["nfr-applicability"]);
  assert.ok(n.changedPaths.some((item) => item.startsWith("nfr.indicators[NFR-001]")));
  assert.ok(n.invalidation.evidence.requiresRerun.includes("nfr"));
  assert.equal(n.invalidation.evidence.requiresRerun.includes("build"), false);

  const tech = clonePacketWithVersion(prev, 2, {
    packetHash: "p5",
    techStack: { ...prev.techStack, stack: "Python 3.11" },
  });
  const t = classifyPacketChange(prev, tech, { assessmentId: "PCA-004" });
  assert.deepEqual(t.domains, ["tech-stack"]);
  assert.equal(t.invalidation.evidence.mode, "full");
  assert.ok(t.invalidation.evidence.requiresRerun.includes("build"));

  const qNoImpact = clonePacketWithVersion(prev, 2, {
    packetHash: "p6",
    questions: [
      ...prev.questions,
      {
        id: "Q-002",
        text: "展示细节？",
        answer: "不展示",
        disposition: "no-impact",
        refs: [],
        answeredBy: "需求提出人",
      },
    ],
  });
  const q = classifyPacketChange(prev, qNoImpact, { assessmentId: "PCA-005" });
  assert.equal(q.changeClass, "semantic");
  assert.equal(q.impactClass, "audit-only");
  assert.equal(q.invalidation.evidence.mode, "none");

  const ambiguous = clonePacketWithVersion(prev, 2, {
    packetHash: "p7",
    unresolved: [{ kind: "constraint", ref: "C-1", note: "未决约束" }],
  });
  const amb = classifyPacketChange(prev, ambiguous, { assessmentId: "PCA-006" });
  assert.equal(amb.changeClass, "semantic");
  assert.equal(amb.impactClass, "conservative-full");
  assert.equal(amb.ambiguous, true);
  assert.ok(amb.domains.includes("other"));
  assert.equal(amb.invalidation.evidence.mode, "full");

  const legacy = classifyPacketChange(undefined, prev, { assessmentId: "PCA-007", legacyUnavailable: true });
  assert.equal(legacy.changeClass, "semantic");
  assert.equal(legacy.modelSource, "legacy-unavailable");
  assert.equal(legacy.impactClass, "conservative-full");
  assert.equal(legacy.ambiguous, true);
});

test("invalidation matrix is a single source and wording-format generates no validation slots", () => {
  const prev = basePacketFixture();
  const wording = clonePacketWithVersion(prev, 2, { clarificationHash: "c2", packetHash: "p2" });
  const w = classifyPacketChange(prev, wording, { assessmentId: "PCA-008" });
  assert.deepEqual(w.invalidation.evidence.requiresRerun, []);
  assert.equal(w.invalidation.testPlan, "keep");
  assert.equal(w.invalidation.testCode, "keep");
  assert.equal(w.invalidation.implementationRounds, "keep");
  assert.ok(w.invalidation.textualChecks.length > 0);
  assert.equal(typeof CHANGE_IMPACT_VERSION, "string");

  // Domain hashes are deterministic and change only for the affected domain.
  const hashes = packetDomainHashes(prev);
  const techChanged = { ...prev, techStack: { ...prev.techStack, stack: "Python 3.11" } };
  const hashes2 = packetDomainHashes(techChanged);
  assert.equal(hashes["req-acceptance"], hashes2["req-acceptance"]);
  assert.notEqual(hashes["tech-stack"], hashes2["tech-stack"]);
  const plan = evaluateChangeImpact({
    changeClass: "semantic",
    domains: ["tech-stack"],
    impactClass: "domain-scoped",
    affectedItemIds: [],
  });
  assert.ok(plan.evidence.requiresRerun.includes("build"));
});
