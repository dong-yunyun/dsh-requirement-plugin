// IMP-0036: non-blocking review observations are structured (owner/stage/status/disposition),
// do not block approving a review, but do block stage advancement until disposed.
import test from "node:test";
import assert from "node:assert/strict";

import * as service from "../lib/service/index.js";
import { canAdvance } from "../lib/gates.js";
import { loadState, saveState } from "../lib/store.js";
import { checklistForStage } from "../lib/constants.js";
import { developmentState } from "./gate-fixtures.mjs";

const QUALITY = { agent: "req-quality-reviewer", sessionID: "ses_obs_quality" };
const DEVELOPER = { agent: "req-developer", sessionID: "ses_obs_dev" };
const LEAD = { agent: "req-lead", sessionID: "ses_obs_lead" };

async function readAllInput(project, actor, requirementId) {
  let part = 0;
  for (;;) {
    const page = await service.reviewInput(project, actor, { requirementId, part });
    const match = /第 (\d+)\/(\d+) 页/.exec(page);
    if (!match) throw new Error("评审材料缺少分页头：" + page.slice(0, 120));
    if (Number(match[1]) >= Number(match[2])) return page;
    part += 1;
    if (part > 64) throw new Error("评审材料分页异常");
  }
}

function simpleReviewChecklist() {
  return checklistForStage("simple_review", "simple").map((item) => ({
    id: item.id,
    result: "pass",
    evidence: "test fixture: design-simple.md#约束继承与新增",
  }));
}

function reviewState() {
  const fixture = developmentState();
  const state = fixture.state;
  state.stage = "simple_review";
  state.developmentStartedAt = undefined;
  state.baselineTriage = undefined;
  state.reviews = [];
  state.artifacts = { "simple-design": state.artifacts["simple-design"] };
  saveState(state);
  return { ...fixture, state };
}

test("observations can be submitted with an approved review and block advancement until disposed", async () => {
  const project = reviewState();
  const id = project.state.id;
  await readAllInput(project.state.controlDir, QUALITY, id);

  const submitted = await service.reviewSubmit(project.state.controlDir, QUALITY, {
    requirementId: id,
    stage: "simple_review",
    decision: "approved",
    feasibilityConfirmed: true,
    summary: "统一评审通过，附两条非阻塞观察。",
    checklist: simpleReviewChecklist(),
    observations: [
      {
        location: "src/core.js:1",
        description: "后续可拆分 core 的辅助函数",
        suggestion: "在后续需求中评估拆分",
        ownerRole: "req-developer",
        ownerStage: "development",
      },
    ],
  });
  assert.match(submitted, /非阻塞观察：OBS-001/);

  let state = loadState(project.state.controlDir, id);
  const observation = state.reviews[0].observations.find((item) => item.id === "OBS-001");
  assert.ok(observation, "observation is stored on the review cycle");
  assert.equal(observation.status, "open");
  assert.equal(observation.ownerRole, "req-developer");
  assert.equal(observation.ownerStage, "development");

  // Non-blocking: review approval succeeded. The observation's ownerStage is still ahead
  // (development), so advancing simple_review -> development is allowed (carried forward).
  assert.equal(state.reviews[0].status, "approved");
  let check = canAdvance(state);
  assert.ok(
    check.blockers.every((item) => !item.includes("OBS-001")),
    `a future ownerStage must not block the advance to that stage: ${check.blockers.join(" | ")}`,
  );

  // Once the requirement reaches the owner stage, leaving it is blocked until disposed.
  const atOwner = loadState(project.state.controlDir, id);
  atOwner.stage = "development";
  saveState(atOwner);
  const ownerCheck = canAdvance(loadState(project.state.controlDir, id));
  assert.ok(
    ownerCheck.blockers.some((item) => item.includes("OBS-001") && item.includes("未处置")),
    `ownerStage=development must block leaving development: ${ownerCheck.blockers.join(" | ")}`,
  );
  const restored = loadState(project.state.controlDir, id);
  restored.stage = "simple_review";
  saveState(restored);
  state = restored;

  // Review material lists the observation for later reviewers.
  const material = service.buildReviewMaterial(
    loadState(project.state.controlDir, id),
    "simple_review",
    QUALITY,
  );
  assert.match(material.text, /既有非阻塞评审观察/);
  assert.match(material.text, /OBS-001/);

  // Disposing requires the owner role (or lead) and a disposition conclusion.
  await assert.rejects(
    () =>
      service.findingAction(project.state.controlDir, QUALITY, {
        requirementId: id,
        action: "dispose",
        observationId: "OBS-001",
        note: "非负责人不能处置",
      }),
    /负责人/,
  );
  await assert.rejects(
    () =>
      service.findingAction(project.state.controlDir, DEVELOPER, {
        requirementId: id,
        action: "dispose",
        observationId: "OBS-001",
        note: " ",
      }),
    /处置结论/,
  );

  const disposed = await service.findingAction(project.state.controlDir, DEVELOPER, {
    requirementId: id,
    action: "dispose",
    observationId: "OBS-001",
    note: "已登记到后续需求，不阻塞本次交付",
  });
  assert.match(disposed, /已处置观察 OBS-001/);

  state = loadState(project.state.controlDir, id);
  const after = state.reviews[0].observations.find((item) => item.id === "OBS-001");
  assert.equal(after.status, "disposed");
  assert.match(after.disposition, /不阻塞本次交付/);
  assert.equal(after.disposedBy, "req-developer");

  check = canAdvance(state);
  assert.ok(
    check.blockers.every((item) => !item.includes("非阻塞评审观察")),
    check.blockers.join(" | "),
  );
});

test("a review without observations leaves the advancement gate untouched", () => {
  const fixture = developmentState();
  const state = fixture.state;
  state.stage = "simple_review";
  const check = canAdvance(state);
  assert.ok(check.blockers.every((item) => !item.includes("非阻塞评审观察")));
});

test("ownerStage missing/current blocks now; a disposed observation never blocks; legacy observations still load", () => {
  const fixture = developmentState();
  const state = fixture.state;
  state.stage = "simple_review";
  state.reviews = [
    {
      stage: "simple_review",
      round: 1,
      artifactKind: "simple-design",
      artifactHash: "hash",
      requiredReviewers: ["req-quality-reviewer"],
      submissions: [],
      findings: [],
      observations: [
        {
          id: "OBS-001",
          stage: "simple_review",
          ownerRole: "req-developer",
          location: "src/core.js:1",
          description: "无 ownerStage 的旧观察",
          suggestion: "当前阶段闭环",
          status: "open",
          raisedBy: "req-quality-reviewer",
          raisedAt: new Date().toISOString(),
        },
      ],
      status: "approved",
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];
  let check = canAdvance(state);
  assert.ok(
    check.blockers.some((item) => item.includes("OBS-001") && item.includes("未处置")),
    "missing ownerStage closes in the current stage",
  );

  // ownerStage = current stage also blocks now.
  state.reviews[0].observations[0].ownerStage = "simple_review";
  check = canAdvance(state);
  assert.ok(check.blockers.some((item) => item.includes("OBS-001") && item.includes("未处置")));

  // Disposed observations never block.
  state.reviews[0].observations[0].status = "disposed";
  state.reviews[0].observations[0].disposition = "已完成";
  check = canAdvance(state);
  assert.ok(check.blockers.every((item) => !item.includes("OBS-001")));
});

test("a future ownerStage=testing allows advancing through intervening stages and blocks leaving testing", () => {
  const fixture = developmentState();
  const state = fixture.state;
  state.stage = "development";
  state.reviews = [
    {
      stage: "simple_review",
      round: 1,
      artifactKind: "simple-design",
      artifactHash: "hash",
      requiredReviewers: ["req-quality-reviewer"],
      submissions: [],
      findings: [],
      observations: [
        {
          id: "OBS-009",
          stage: "simple_review",
          ownerRole: "req-tester",
          ownerStage: "testing",
          location: "tests/app.test.js:1",
          description: "承接到测试阶段",
          suggestion: "在 testing 处置",
          status: "open",
          raisedBy: "req-quality-reviewer",
          raisedAt: new Date().toISOString(),
        },
      ],
      status: "approved",
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];
  for (const stage of ["development", "code_review", "test_design", "test_code_review"]) {
    state.stage = stage;
    const check = canAdvance(state);
    assert.ok(
      check.blockers.every((item) => !item.includes("OBS-009")),
      `ownerStage=testing must not block at ${stage}: ${check.blockers.join(" | ")}`,
    );
  }
  state.stage = "testing";
  const check = canAdvance(state);
  assert.ok(
    check.blockers.some((item) => item.includes("OBS-009") && item.includes("未处置")),
    `leaving testing must be blocked while OBS-009 is open: ${check.blockers.join(" | ")}`,
  );
});
