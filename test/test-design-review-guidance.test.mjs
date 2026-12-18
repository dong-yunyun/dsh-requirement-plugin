// TODO 48: test-code review material, checklists, briefs and personas for isolation/freeze/TC-ID.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import * as service from "../lib/service/index.js";
import { loadState } from "../lib/store.js";
import { CHECKLISTS, STAGE_BRIEFS, TEST_DESIGN_ISOLATION_BRIEF, TEST_DESIGN_IMPLEMENTATION_BRIEF } from "../lib/constants.js";
import { personaFor } from "../roles.js";
import { makeFakeIsolationRuntime } from "./isolation-policy-fake.mjs";
import { ISO_ID, readBasisAndBuildPlan, seedIsolationRequirement } from "./iso-fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_iso_lead" };
const tester = { agent: "req-tester", sessionID: "ses_iso_tester" };

test("checklists carry TR-08/TR-09 and TS-23/24/25 with frozen-plan/TDP/oracle/TC-map rules", () => {
  const tr = CHECKLISTS["test-code-review"].map((item) => item.id);
  assert.ok(tr.includes("TR-08"));
  assert.ok(tr.includes("TR-09"));
  const tr08 = CHECKLISTS["test-code-review"].find((item) => item.id === "TR-08").item;
  assert.match(tr08, /冻结|oracle/);
  const tr09 = CHECKLISTS["test-code-review"].find((item) => item.id === "TR-09").item;
  assert.match(tr09, /TC/);
  const ts = CHECKLISTS.test;
  const get = (id) => ts.find((item) => item.id === id).item;
  assert.match(get("TS-23"), /隔离|工具层/);
  assert.match(get("TS-24"), /冻结|TC-ID|SUP/);
  assert.match(get("TS-25"), /零适用|NFR 适用性/);
  // stage briefs include the new ranges (generated from spec).
  assert.match(STAGE_BRIEFS.test_code_review, /TR-01\.\.TR-09/);
  assert.match(STAGE_BRIEFS.testing, /TS-01\.\.TS-25/);
});

test("briefs/persona: isolation assignment does not list local paths or 'see all material'; implementation brief honors frozen plan", async () => {
  const project = seedIsolationRequirement();
  const state = loadState(project.dir, ISO_ID);
  const isoBrief = service.briefText(state, "req-tester");
  assert.match(isoBrief, /req_test_basis/);
  assert.match(isoBrief, /design-isolation/);
  assert.match(isoBrief, /TDP/);
  assert.doesNotMatch(isoBrief, /可以先看全部材料/);
  assert.doesNotMatch(isoBrief, /- 代码目录：/);
  assert.doesNotMatch(isoBrief, /- 控制目录：/);
  assert.match(TEST_DESIGN_ISOLATION_BRIEF, /restrict|工具层/);
  assert.match(TEST_DESIGN_IMPLEMENTATION_BRIEF, /冻结|TC-ID/);
  // Implementation phase brief.
  const runtime = makeFakeIsolationRuntime();
  runtime.addAgent(tester.sessionID);
  const { plan } = await readBasisAndBuildPlan(project, lead, tester, runtime);
  await service.artifactAction(project.dir, tester, {
    requirementId: ISO_ID,
    kind: "test-plan",
    content: plan.markdown,
    runtime,
  });
  const frozen = loadState(project.dir, ISO_ID);
  const implBrief = service.briefText(frozen, "req-tester");
  assert.match(implBrief, /test-implementation/);
  assert.match(implBrief, /TC-ID|冻结/);
  assert.doesNotMatch(implBrief, /可以先看全部材料/);
  assert.match(implBrief, /不得修改 test-plan/);
  assert.doesNotMatch(implBrief, /先调用 req_test_basis 取完全部页面/);
  assert.match(personaFor("req-tester"), /design-isolation|隔离/);
  assert.match(personaFor("req-tester"), /TC-ID/);
  assert.match(personaFor("req-quality-reviewer"), /nfrApplicabilityChallenges/);
});

test("test_code_review material includes frozen plan/TDP catalog/TDP→TC coverage/TC-ID mapping and not dev-report or evidence", async () => {
  const project = seedIsolationRequirement();
  const runtime = makeFakeIsolationRuntime();
  runtime.addAgent(tester.sessionID);
  const { plan, materialDigest } = await readBasisAndBuildPlan(project, lead, tester, runtime);
  await service.artifactAction(project.dir, tester, {
    requirementId: ISO_ID,
    kind: "test-plan",
    content: plan.markdown,
    runtime,
  });
  const state = loadState(project.dir, ISO_ID);
  const material = service.buildReviewMaterial(state, "test_code_review", "req-code-reviewer");
  assert.match(material.text, /冻结测试计划与 TC 身份映射/);
  assert.match(material.text, /设计测试点目录（TDP/);
  assert.match(material.text, /TDP→TC 覆盖与 TC-ID 映射/);
  assert.match(material.text, /冻结哈希/);
  assert.match(material.text, /冻结者：req-tester/);
  assert.match(material.text, new RegExp(plan.tcIds[0]));
  assert.match(material.text, new RegExp(plan.catalogDigest));
  assert.ok(material.sources.includes("frozen-test-plan"));
  assert.ok(material.sources.includes("tdp-catalog"));
  assert.ok(material.sources.includes("tc-id-mapping"));
  // Not implementation-side material.
  assert.ok(!material.text.includes("SECRET_DEVREPORT_MARKER_5b3e"));
  assert.ok(!material.text.includes("SECRET_EVIDENCE_MARKER_6a4c"));
  assert.ok(!material.text.includes("SECRET_CODE_MARKER_9f2a"));
  // sources: no dev-report/evidence source names
  assert.ok(!material.sources.some((source) => /dev-report|test-report|evidence/.test(source)));
  void materialDigest;
});

test("legacy requirements keep old briefing text (no isolation wording) and old checklist ranges remain accessible", () => {
  const legacy = {
    id: "REQ-20261218-009",
    title: "legacy",
    mode: "standard",
    stage: "test_design",
    workflowVersion: 1,
    testDesignIsolation: undefined,
    artifacts: {},
    questions: [],
    escalations: [],
    defects: [],
    evidence: [],
    changes: [],
    reviews: [],
    config: { commands: {}, autoDetected: false },
    scope: { frozen: false, baselineRequirementIds: [] },
    feasibility: { conditions: [], confirmedByReviewer: false },
    history: [],
    controlDir: "/tmp/none",
    codeDir: "/tmp/none",
    branch: "b",
    createdAt: "",
    updatedAt: "",
    revision: 0,
    status: "active",
    blockedOn: null,
    proposer: "p",
    description: "d",
    type: "normal",
    gaAnalysis: { status: "pending", itemIds: [], attempts: 0 },
    autoDrive: {},
  };
  const brief = service.briefText(legacy, "req-tester");
  assert.doesNotMatch(brief, /design-isolation assignment 期间|先调用 req_test_basis/);
  assert.match(brief, /TS-01\.\.TS-25/);
  assert.doesNotMatch(brief, /可以先看全部材料/);
  // spec source has no '可以先看全部材料' instruction anywhere in the plugin sources.
  const common = readFileSync(path.resolve(import.meta.dirname, "..", "src", "service", "common.ts"), "utf8");
  assert.ok(!common.includes("可以先看全部材料"));
});
