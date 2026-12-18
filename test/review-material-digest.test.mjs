// TODO 69 (J6): review/GA material digest re-check at submission and material versioning.
import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { clarificationMd, feasibilityMd, seedTechStackConfirmation, nfrApprovalExtras, NFR_FIXTURE_INAPPLICABLE } from "./fixtures.mjs";
import { developmentState } from "./gate-fixtures.mjs";
import { v2State } from "./structured-fixtures.mjs";
import { checklistForStage } from "../lib/constants.js";

const lead = { agent: "req-lead", sessionID: "ses_digest_lead" };
const clarifier = { agent: "req-clarifier", sessionID: "ses_digest_clarifier" };
const quality = { agent: "req-quality-reviewer", sessionID: "ses_digest_quality" };
const analyst = { agent: "req-improvement-analyst", sessionID: "ses_digest_analyst" };

function makeDir(prefix = "dsh-digest-") {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function toClarificationReview() {
  const dir = makeDir();
  writeFileSync(path.join(dir, "package.json"), "{}", "utf8");
  const created = await service.createRequirement(dir, lead, {
    description: "评审材料摘要复核需求",
    codeDir: dir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  await seedTechStackConfirmation(service, dir, lead, clarifier, id);
  await service.artifactAction(dir, clarifier, {
    requirementId: id,
    kind: "clarification",
    content: clarificationMd,
  });
  await service.artifactAction(dir, clarifier, {
    requirementId: id,
    kind: "feasibility",
    content: feasibilityMd,
  });
  await service.confirmScope(dir, lead, {
    requirementId: id,
    confirmedBy: "需求提出人",
    feasibilityConditionsAccepted: true,
  });
  await service.advance(dir, lead, { requirementId: id });
  return { dir, id };
}

async function readAllPages(dir, actor, id, pageChars) {
  for (let part = 0; part < 64; part += 1) {
    const page = await service.reviewInput(dir, actor, {
      requirementId: id,
      part,
      ...(pageChars ? { pageChars } : {}),
    });
    const match = /第 (\d+)\/(\d+) 页/.exec(page);
    assert.ok(match, `missing paging header: ${page.slice(0, 120)}`);
    if (Number(match[1]) >= Number(match[2])) return;
  }
  throw new Error("pagination did not terminate");
}

function checklist(stage = "clarification_review") {
  return checklistForStage(stage, "standard").map((item) => ({
    id: item.id,
    result: "pass",
    evidence: "clarification.md#功能需求",
  }));
}

test("qa.md change after fetching invalidates the delivered material (digest re-check, ERR-REV-060)", async () => {
  const { dir, id } = await toClarificationReview();
  await readAllPages(dir, quality, id);
  const qaFile = path.join(dir, ".requirements", id, "qa.md");
  appendFileSync(qaFile, "\n| Q-999 | 取页后新增内容 | | 否 | | | | | | | |\n", "utf8");
  await assert.rejects(
    () =>
      service.reviewSubmit(dir, quality, {
        requirementId: id,
        stage: "clarification_review",
        decision: "approved",
        summary: "取页后材料变化后仍提交。",
        feasibilityConfirmed: true,
        checklist: checklist(),
        ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
      }),
    /ERR-REV-060/,
  );
  // Re-fetch from part 0 and submit succeeds.
  await readAllPages(dir, quality, id);
  const ok = await service.reviewSubmit(dir, quality, {
    requirementId: id,
    stage: "clarification_review",
    decision: "approved",
    summary: "重新取材料后提交。",
    feasibilityConfirmed: true,
    checklist: checklist(),
        ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
  });
  assert.match(ok, /approved/);
});

test("accepted-items/escalation change after fetching invalidates material even though artifactHash is unchanged", async () => {
  const { dir, id } = await toClarificationReview();
  await readAllPages(dir, quality, id);
  // Adding a resolved escalation changes the material (accepted escalations section) but not the
  // artifact hash or the packet.
  await service.escalateAction(dir, lead, {
    requirementId: id,
    action: "open",
    topic: "材料变化测试",
    context: "是否接受 TC-999",
    options: ["接受", "拒绝"],
  });
  await service.escalateAction(dir, lead, {
    requirementId: id,
    action: "resolve",
    escalationId: "ESC-001",
    decision: "接受",
    requirementAction: "continue",
    acceptedItems: ["TC-999"],
  });
  await assert.rejects(
    () =>
      service.reviewSubmit(dir, quality, {
        requirementId: id,
        stage: "clarification_review",
        decision: "approved",
        summary: "材料已变化。",
        feasibilityConfirmed: true,
        checklist: checklist(),
        ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
      }),
    /ERR-REV-060/,
  );
  await readAllPages(dir, quality, id);
  const ok = await service.reviewSubmit(dir, quality, {
    requirementId: id,
    stage: "clarification_review",
    decision: "approved",
    summary: "重新取材料后通过。",
    feasibilityConfirmed: true,
    checklist: checklist(),
        ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
  });
  assert.match(ok, /approved/);
});

test("delivery records carry materialVersion/packetVersion/questionsRevision; stale pages reset after material change", async () => {
  const { dir, id } = await toClarificationReview();
  await service.reviewInput(dir, quality, { requirementId: id, part: 0, pageChars: 2000 });
  let state = loadState(dir, id);
  const first = state.reviewInputs.find(
    (item) => item.stage === "clarification_review" && item.reviewer === "req-quality-reviewer",
  );
  assert.ok(first?.materialVersion, "materialVersion recorded");
  assert.equal(first.packetVersion, 1);
  assert.equal(typeof first.questionsRevision, "number");
  const oldVersion = first.materialVersion;

  // Change material, then fetch only part 1 with the same page width: a fresh delivery record
  // starts and the old part 0 is no longer considered read.
  await service.escalateAction(dir, lead, {
    requirementId: id,
    action: "open",
    topic: "分页失效测试",
    context: "材料变化",
    options: ["接受"],
  });
  await service.escalateAction(dir, lead, {
    requirementId: id,
    action: "resolve",
    escalationId: "ESC-001",
    decision: "接受",
    requirementAction: "continue",
    acceptedItems: ["TC-777"],
  });
  const page1 = await service.reviewInput(dir, quality, {
    requirementId: id,
    part: 1,
    pageChars: 2000,
  });
  assert.match(page1, /材料版本=/);
  state = loadState(dir, id);
  const fresh = state.reviewInputs.find(
    (item) => item.stage === "clarification_review" && item.reviewer === "req-quality-reviewer",
  );
  assert.notEqual(fresh.materialVersion, oldVersion);
  assert.deepEqual(fresh.partsRead, [1], "old page 0 is invalid after the material changed");
  await assert.rejects(
    () =>
      service.reviewSubmit(dir, quality, {
        requirementId: id,
        stage: "clarification_review",
        decision: "approved",
        summary: "缺第 1 页。",
        feasibilityConfirmed: true,
        checklist: checklist(),
        ...nfrApprovalExtras(NFR_FIXTURE_INAPPLICABLE),
      }),
    /没有取完|缺第 1 页/,
  );
});

test("GA analyst material: digest is enforced; changing the existing improvement list invalidates old pages", async () => {
  const improvementsDir = makeDir("dsh-digest-imp-");
  process.env.REQ_IMPROVEMENTS_DIR = improvementsDir;
  const { state } = developmentState({
    mode: "simple",
    overrides: { ...v2State(), workflowVersion: 2, stage: "ga_analysis" },
  });
  await readAllPages(state.controlDir, analyst, state.id);
  // Change the existing-improvement list the analyst's material was built from.
  mkdirSync(improvementsDir, { recursive: true });
  writeFileSync(
    path.join(improvementsDir, "index.json"),
    JSON.stringify(
      {
        schemaVersion: 1,
        updatedAt: new Date().toISOString(),
        items: [
          {
            id: "IMP-0001",
            genericTitle: "模板缺少检查项",
            stage: "design_p2",
            category: "testability",
            genericPattern: "详细设计模板缺少可测试性检查项，导致超时场景无法确定性测试",
            rootCause: "模板缺项",
            recommendation: "补充模板检查项",
            target: "template",
            priority: "P1",
            maxSeverity: "major",
            occurrences: 1,
            sourceCount: 1,
            firstSeen: "2026-12",
            lastSeen: "2026-12",
            status: "proposed",
            regressionOf: null,
          },
        ],
      },
      null,
      2,
    ),
    "utf8",
  );
  await assert.rejects(
    () =>
      service.improvementAction(state.controlDir, analyst, {
        requirementId: state.id,
        action: "submit",
        items: [],
        rationale: "已逐条核对生命周期摘要与已有改进项清单，未发现可复用的通用模式。",
      }),
    /ERR-REV-060/,
  );
  await readAllPages(state.controlDir, analyst, state.id);
  const ok = await service.improvementAction(state.controlDir, analyst, {
    requirementId: state.id,
    action: "submit",
    items: [],
    rationale: "已逐条核对生命周期摘要与已有改进项清单，未发现可复用的通用模式。",
  });
  assert.match(ok, /未发现与项目无关的通用改进项/);
});

test("GA analysis rejects a legacy delivery record without materialVersion (ERR-REV-062)", async () => {
  process.env.REQ_IMPROVEMENTS_DIR = makeDir("dsh-digest-imp2-");
  const { state } = developmentState({
    mode: "simple",
    overrides: { ...v2State(), workflowVersion: 2, stage: "ga_analysis" },
  });
  const now = new Date().toISOString();
  state.reviewInputs = [
    {
      stage: "ga_analysis",
      reviewer: "req-improvement-analyst",
      artifactHash: "legacy",
      digest: "legacy-digest",
      sources: [],
      totalParts: 1,
      pageChars: 6000,
      partsRead: [0],
      firstDeliveredAt: now,
      lastDeliveredAt: now,
    },
  ];
  saveState(state);
  await assert.rejects(
    () =>
      service.improvementAction(state.controlDir, analyst, {
        requirementId: state.id,
        action: "submit",
        items: [],
        rationale: "已逐条核对生命周期摘要与已有改进项清单，未发现可复用的通用模式。",
      }),
    /ERR-REV-062/,
  );
});
