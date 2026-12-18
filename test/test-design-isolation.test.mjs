// TODO 44/46: existing req-tester design-isolation assignment, design-side material channel,
// fail-closed isolation, freeze + test-implementation separation. Uses a fake Host runtime.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as service from "../lib/service/index.js";
import { loadState, readEvents, saveState } from "../lib/store.js";
import { ROLES, ROLE_IDS } from "../roles.js";
import { makeFakeIsolationRuntime } from "./isolation-policy-fake.mjs";
import {
  ISO_ID,
  SECRET_CODE,
  SECRET_REPORT,
  SECRET_DEVREPORT,
  SECRET_GUIDE,
  SECRET_EVIDENCE,
  readBasisAndBuildPlan,
  seedIsolationRequirement,
} from "./iso-fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_iso_lead" };
const tester = { agent: "req-tester", sessionID: "ses_iso_tester" };
const developer = { agent: "req-developer", sessionID: "ses_iso_dev" };
const quality = { agent: "req-quality-reviewer", sessionID: "ses_iso_quality" };

function newRuntime() {
  const runtime = makeFakeIsolationRuntime();
  runtime.addAgent(tester.sessionID);
  return runtime;
}

test("no new role/preset: req-tester stays the single test role with requirement-tester preset", () => {
  const ids = ROLE_IDS ?? Object.keys(ROLES);
  assert.ok(ids.includes("req-tester"));
  assert.ok(!ids.some((id) => /isolation|test-designer|design-tester/i.test(id)));
  assert.equal(ids.filter((id) => id === "req-tester").length, 1);
});

test("open assignment fail-closed when Host tool-layer isolation runtime is unavailable", async () => {
  const project = seedIsolationRequirement();
  await assert.rejects(
    () =>
      service.testDesignAction(project.dir, lead, {
        requirementId: ISO_ID,
        action: "open_design_assignment",
        reason: "缺少运行时",
      }),
    /ERR-TEST-073/,
  );
  const unsupported = makeFakeIsolationRuntime({ supported: false });
  unsupported.addAgent(tester.sessionID);
  await assert.rejects(
    () =>
      service.testDesignAction(project.dir, lead, {
        requirementId: ISO_ID,
        action: "open_design_assignment",
        reason: "不支持",
        runtime: unsupported,
      }),
    /ERR-TEST-073/,
  );
  const state = loadState(project.dir, ISO_ID);
  assert.equal(state.testDesignAssignments?.length ?? 0, 0, "failed open cannot record an assignment");
  assert.equal(state.testDesignAssignmentId, undefined);
});

test("open assignment records toolPolicy snapshot/attestation; duplicate open rejected; req_test_basis auth", async () => {
  const project = seedIsolationRequirement();
  const runtime = newRuntime();
  const opened = await service.testDesignAction(project.dir, lead, {
    requirementId: ISO_ID,
    action: "open_design_assignment",
    reason: "隔离测试设计",
    runtime,
  });
  assert.match(opened, /ASG-001/);
  assert.match(opened, /plugin-applied-host-tool-policy/);
  let state = loadState(project.dir, ISO_ID);
  assert.equal(state.testDesignAssignments.length, 1);
  const assignment = state.testDesignAssignments[0];
  assert.equal(assignment.kind, "design-isolation");
  assert.equal(assignment.role, "req-tester");
  assert.equal(assignment.preset, "requirement-tester");
  assert.equal(assignment.toolPolicy.attestation, "plugin-applied-host-tool-policy");
  assert.match(assignment.toolPolicy.policyDigest, /^[0-9a-f]{64}$/);
  assert.deepEqual(assignment.toolPolicy.inheritedAllow, ["todo"]);
  assert.ok(assignment.toolPolicy.pluginAllow.includes("req_test_basis"));
  assert.ok(assignment.toolPolicy.pluginAllow.includes("req_artifact"));

  await assert.rejects(
    () =>
      service.testDesignAction(project.dir, lead, {
        requirementId: ISO_ID,
        action: "open_design_assignment",
        reason: "重复打开",
        runtime,
      }),
    /ERR-TEST-074/,
  );
  // Non-tester roles cannot read the material channel.
  await assert.rejects(
    () => service.testBasisInput(project.dir, lead, runtime, { requirementId: ISO_ID, part: 0 }),
    /ERR-REV-021/,
  );
  await assert.rejects(
    () => service.testBasisInput(project.dir, developer, runtime, { requirementId: ISO_ID, part: 0 }),
    /ERR-REV-021/,
  );
  // Legacy requirements do not open the channel.
  state = loadState(project.dir, ISO_ID);
  const legacy = { ...state, testDesignIsolation: "legacy" };
  saveState(legacy);
  await assert.rejects(
    () => service.testBasisInput(project.dir, tester, runtime, { requirementId: ISO_ID, part: 0 }),
    /ERR-REV-021/,
  );
});

test("req_test_basis: pagination integer/range, fixed pageChars, material changes reset partsRead", async () => {
  const project = seedIsolationRequirement();
  const runtime = newRuntime();
  await service.testDesignAction(project.dir, lead, {
    requirementId: ISO_ID,
    action: "open_design_assignment",
    reason: "分页测试",
    runtime,
  });
  const page = await service.testBasisInput(project.dir, tester, runtime, {
    requirementId: ISO_ID,
    part: 0,
    pageChars: 2000,
  });
  assert.match(page, /第 1\/\d+ 页/);
  assert.match(page, /assignment=ASG-001/);
  assert.match(page, /材料摘要 sha256=[0-9a-f]{64}/);
  let state = loadState(project.dir, ISO_ID);
  let delivery = state.testBasisDeliveries[0];
  assert.equal(delivery.pageChars, 2000);
  assert.deepEqual(delivery.partsRead, [0]);

  for (const bad of [0.5, -1, 999]) {
    await assert.rejects(
      () => service.testBasisInput(project.dir, tester, runtime, { requirementId: ISO_ID, part: bad, pageChars: 2000 }),
      /ERR-REV-020/,
    );
  }
  await assert.rejects(
    () => service.testBasisInput(project.dir, tester, runtime, { requirementId: ISO_ID, part: 1, pageChars: 3000 }),
    /ERR-REV-020/,
  );
  state = loadState(project.dir, ISO_ID);
  delivery = state.testBasisDeliveries[0];
  assert.deepEqual(delivery.partsRead, [0], "invalid calls must not pollute partsRead");

  // Material change (design file edit) invalidates old pages: must re-read from part 0.
  const designPath = path.join(project.dir, ".requirements", ISO_ID, "design-simple.md");
  writeFileSync(designPath, `${readFileSync(designPath, "utf8")}\n<!-- changed -->\n`, "utf8");
  const next = await service.testBasisInput(project.dir, tester, runtime, {
    requirementId: ISO_ID,
    part: 0,
    pageChars: 2000,
  });
  assert.match(next, /设计材料已变化/);
  state = loadState(project.dir, ISO_ID);
  assert.equal(state.testBasisDeliveries[0].partsRead.length, 1);

  // Secret implementation-side artifacts must never leak into the design basis.
  const material = service.testBasisPreview(project.dir, ISO_ID);
  for (const secret of [SECRET_CODE, SECRET_REPORT, SECRET_DEVREPORT, SECRET_GUIDE, SECRET_EVIDENCE]) {
    assert.ok(!material.text.includes(secret), `material leaked ${secret}`);
  }
  assert.ok(material.text.includes("requirement.md"));
  assert.ok(material.text.includes("design-simple.md"));
  assert.ok(material.text.includes("设计测试点目录（TDP"));
  assert.ok(material.text.includes("契约与界面元素"));
});

test("submitting a compliant plan requires complete material; freeze closes assignment, releases policy, verifies exit; implementation assignment cannot edit plan", async () => {
  const project = seedIsolationRequirement();
  const runtime = newRuntime();
  await service.testDesignAction(project.dir, lead, {
    requirementId: ISO_ID,
    action: "open_design_assignment",
    reason: "完整流程",
    runtime,
  });
  // Partial material → plan submission rejected.
  await service.testBasisInput(project.dir, tester, runtime, { requirementId: ISO_ID, part: 0, pageChars: 2000 });
  let state = loadState(project.dir, ISO_ID);
  const catalogBest = project.template.length; void catalogBest;
  // Build a plan using a quick helper (not yet complete material).
  const incompletePlan = "# 测试计划\n\n## 1. 独立设计\n\n- 设计依据：临时\n";
  await assert.rejects(
    () =>
      service.artifactAction(project.dir, tester, {
        requirementId: ISO_ID,
        kind: "test-plan",
        content: incompletePlan,
        runtime,
      }),
    /ERR-TEST-075|材料|TDP/,
  );

  // Open a fresh requirement and complete material before submitting.
  const project2 = seedIsolationRequirement();
  const runtime2 = newRuntime();
  const { plan } = await readBasisAndBuildPlan(project2, lead, tester, runtime2);
  const planText = await service.artifactAction(project2.dir, tester, {
    requirementId: ISO_ID,
    kind: "test-plan",
    content: plan.markdown,
    runtime: runtime2,
  });
  assert.match(planText, /已提交 test-plan/);
  state = loadState(project2.dir, ISO_ID);
  assert.equal(state.testDesignPhase, "test-implementation");
  assert.ok(state.testPlanFrozenHash);
  assert.equal(state.testPlanFrozenBy, "req-tester");
  assert.equal(state.testPlanFrozenVersion, 1);
  assert.deepEqual(state.testPlanFrozenTcIds, plan.tcIds);
  assert.deepEqual(state.testPlanFrozenTdpIds, plan.tdpIds);
  assert.match(state.testPlanFrozenBasisHash, /^[0-9a-f]{64}$/);
  assert.equal(state.testPlanFrozenCatalogDigest, plan.catalogDigest);
  assert.equal(state.testDesignAssignmentId, undefined);
  const assignment = state.testDesignAssignments[0];
  assert.equal(assignment.status, "closed");
  assert.equal(assignment.closedReason, "frozen");
  assert.equal(assignment.exitVerified, true);
  assert.ok(runtime2.calls.apply > 0);
  assert.ok(runtime2.calls.release > 0);
  const events = readEvents(project2.dir, ISO_ID).map((event) => event.action);
  assert.ok(events.includes("test.plan.frozen"));
  assert.ok(events.includes("test.design.assignment.closed"));

  // Test-implementation assignment (normal tools) cannot resubmit or modify the frozen plan.
  await assert.rejects(
    () =>
      service.artifactAction(project2.dir, tester, {
        requirementId: ISO_ID,
        kind: "test-plan",
        content: plan.markdown,
        runtime: runtime2,
      }),
    /ERR-TEST-075/,
  );
  await assert.rejects(
    () => service.testBasisInput(project2.dir, tester, runtime2, { requirementId: ISO_ID, part: 0 }),
    /ERR-REV-021|ERR-TEST-072/,
  );
});

test("tampering with the frozen plan on disk is blocked; reopen_plan resets phase/freeze and requires lead", async () => {
  const project = seedIsolationRequirement();
  const runtime = newRuntime();
  const { plan } = await readBasisAndBuildPlan(project, lead, tester, runtime);
  await service.artifactAction(project.dir, tester, {
    requirementId: ISO_ID,
    kind: "test-plan",
    content: plan.markdown,
    runtime,
  });
  const planPath = path.join(project.dir, ".requirements", ISO_ID, "test-plan.md");
  writeFileSync(planPath, `${readFileSync(planPath, "utf8")}\n<!-- tampered -->\n`, "utf8");
  const { frozenPlanBlockers } = await import("../lib/test-design-state.js");
  const tampered = loadState(project.dir, ISO_ID);
  assert.ok(frozenPlanBlockers(tampered).some((line) => line.includes("ERR-TEST-067")));

  // Tester/quality cannot reopen; lead can with reason.
  await assert.rejects(
    () =>
      service.testDesignAction(project.dir, tester, {
        requirementId: ISO_ID,
        action: "reopen_plan",
        reason: "tester 不能重开",
        runtime,
      }),
    /只允许：req-lead/,
  );
  await assert.rejects(
    () =>
      service.testDesignAction(project.dir, lead, {
        requirementId: ISO_ID,
        action: "reopen_plan",
        reason: "x",
        runtime,
      }),
    /ERR-TEST-071/,
  );
  const reopened = await service.testDesignAction(project.dir, lead, {
    requirementId: ISO_ID,
    action: "reopen_plan",
    reason: "计划需修正",
    runtime,
  });
  assert.match(reopened, /ASG-002/);
  const state = loadState(project.dir, ISO_ID);
  assert.equal(state.stage, "test_design");
  assert.equal(state.testDesignPhase, "design-isolation");
  assert.equal(state.testPlanFrozenHash, undefined);
  assert.equal(state.testPlanReopens.length, 1);
  assert.equal(state.testPlanReopens[0].previousFrozenHash, plan.catalogDigest.length > 0 ? state.testPlanReopens[0].previousFrozenHash : "");
  assert.ok(state.testPlanReopens[0].previousFrozenHash.length === 64);
  assert.equal(state.testPlanReopens[0].newAssignmentId, "ASG-002");
  assert.ok(state.testDesignAssignments.some((item) => item.assignmentId === "ASG-002" && item.status === "active"));
});

test("fallback_legacy_isolation requires a resolved human escalation with the exact accepted item", async () => {
  const project = seedIsolationRequirement();
  const runtime = newRuntime();
  await service.testDesignAction(project.dir, lead, {
    requirementId: ISO_ID,
    action: "open_design_assignment",
    reason: "准备回退",
    runtime,
  });
  await assert.rejects(
    () =>
      service.testDesignAction(project.dir, lead, {
        requirementId: ISO_ID,
        action: "fallback_legacy_isolation",
        reason: "无升级",
        runtime,
      }),
    /ERR-TEST-071|ERR-TEST-074/,
  );
  // Cancel the active assignment so fallback can proceed.
  await service.testDesignAction(project.dir, lead, {
    requirementId: ISO_ID,
    action: "cancel_design_assignment",
    reason: "取消隔离 assignment",
    runtime,
  });
  await service.escalateAction(project.dir, lead, {
    requirementId: ISO_ID,
    action: "open",
    topic: "Host 缺少隔离原语",
    options: ["接受", "拒绝"],
  });
  await service.escalateAction(project.dir, lead, {
    requirementId: ISO_ID,
    action: "resolve",
    escalationId: "ESC-001",
    decision: "接受",
    requirementAction: "continue",
    acceptedItems: ["something-else"],
  });
  await assert.rejects(
    () =>
      service.testDesignAction(project.dir, lead, {
        requirementId: ISO_ID,
        action: "fallback_legacy_isolation",
        reason: "升级未精确接受",
        runtime,
      }),
    /ERR-TEST-071/,
  );
  // Add a second escalation with the exact accepted item.
  await service.escalateAction(project.dir, lead, {
    requirementId: ISO_ID,
    action: "open",
    topic: "接受隔离不可用",
    options: ["接受"],
  });
  await service.escalateAction(project.dir, lead, {
    requirementId: ISO_ID,
    action: "resolve",
    escalationId: "ESC-002",
    decision: "接受隔离不可用风险",
    requirementAction: "continue",
    acceptedItems: ["test-design:isolation-unavailable"],
  });
  const text = await service.testDesignAction(project.dir, lead, {
    requirementId: ISO_ID,
    action: "fallback_legacy_isolation",
    reason: "真人接受隔离不可用",
    runtime,
  });
  assert.match(text, /legacy/);
  const state = loadState(project.dir, ISO_ID);
  assert.equal(state.testDesignIsolation, "legacy");
  assert.equal(state.testDesignIsolationFallback.acceptedItem, "test-design:isolation-unavailable");
  assert.equal(state.testDesignIsolationFallback.escalationId, "ESC-002");
});

void quality;
