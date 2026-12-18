// TODO 72 (J11): blocker/disputed defects require a second judgment before tester verify/reject.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";

const lead = { agent: "req-lead", sessionID: "ses_def2_lead" };
const tester = { agent: "req-tester", sessionID: "ses_def2_tester" };
const developer = { agent: "req-developer", sessionID: "ses_def2_dev" };

async function makeTestingRequirement() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-def2-"));
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module" }), "utf8");
  writeFileSync(path.join(dir, "index.js"), "export const answer = 42;\n", "utf8");
  const created = await service.createRequirement(dir, lead, {
    description: "缺陷第二判断测试",
    codeDir: dir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  const state = loadState(dir, id);
  state.stage = "testing";
  saveState(state);
  return { dir, id };
}

async function addDefect(dir, id, severity) {
  const added = await service.defectAction(dir, tester, {
    requirementId: id,
    action: "add",
    title: `缺陷-${severity}`,
    severity,
    steps: "步骤",
    expected: "预期",
    actual: "实际",
  });
  return /BUG-\d{3}/.exec(added)[0];
}

test("blocker defect requires a second judgment before verify/reject (ERR-DEF-020), accepted by ESC exact key", async () => {
  const { dir, id } = await makeTestingRequirement();
  const blocker = await addDefect(dir, id, "blocker");
  await service.defectAction(dir, developer, {
    requirementId: id,
    action: "fix",
    defectId: blocker,
    impactScope: "global",
  });
  await assert.rejects(
    () => service.defectAction(dir, tester, { requirementId: id, action: "verify", defectId: blocker }),
    /ERR-DEF-020/,
  );
  await assert.rejects(
    () =>
      service.defectAction(dir, tester, {
        requirementId: id,
        action: "reject",
        defectId: blocker,
        rejectionReason: "不是缺陷",
      }),
    /ERR-DEF-020/,
  );

  // An unrelated acceptance item does not satisfy the second judgment.
  const esc = await service.escalateAction(dir, lead, {
    requirementId: id,
    action: "open",
    topic: "缺陷第二判断",
    context: "blocker 缺陷是否验证关闭",
    options: ["接受", "拒绝"],
  });
  const escId = /ESC-\d{3}/.exec(esc)[0];
  await service.escalateAction(dir, lead, {
    requirementId: id,
    action: "resolve",
    escalationId: escId,
    decision: "接受验证",
    requirementAction: "continue",
    acceptedItems: ["TC-999"],
  });
  await assert.rejects(
    () => service.defectAction(dir, tester, { requirementId: id, action: "verify", defectId: blocker }),
    /ERR-DEF-020/,
  );

  // Exact key defect:<id>:reject allows reject and records secondJudgment.
  const esc2 = await service.escalateAction(dir, lead, {
    requirementId: id,
    action: "open",
    topic: "缺陷第二判断2",
    context: "允许拒绝",
    options: ["接受"],
  });
  const esc2Id = /ESC-\d{3}/.exec(esc2)[0];
  await service.escalateAction(dir, lead, {
    requirementId: id,
    action: "resolve",
    escalationId: esc2Id,
    decision: "允许拒绝",
    requirementAction: "continue",
    acceptedItems: [`defect:${blocker}:reject`],
  });
  const rejected = await service.defectAction(dir, tester, {
    requirementId: id,
    action: "reject",
    defectId: blocker,
    rejectionReason: "经提出人确认不是缺陷",
  });
  assert.match(rejected, /已拒绝/);
  const state = loadState(dir, id);
  const defect = state.defects.find((item) => item.id === blocker);
  assert.equal(defect.status, "rejected");
  assert.ok(defect.secondJudgment, "second judgment recorded");
  assert.equal(defect.secondJudgment.escalationId, esc2Id);
});

test("disputed non-blocker also requires a second judgment; non-disputed non-blocker may be rejected by tester", async () => {
  const { dir, id } = await makeTestingRequirement();
  const major = await addDefect(dir, id, "major");
  await service.defectAction(dir, developer, {
    requirementId: id,
    action: "fix",
    defectId: major,
    impactScope: "global",
  });
  const disputed = await service.defectAction(dir, developer, {
    requirementId: id,
    action: "dispute",
    defectId: major,
    note: "该行为符合设计预期，不应算缺陷",
  });
  assert.match(disputed, /已标记争议/);
  await assert.rejects(
    () =>
      service.defectAction(dir, tester, {
        requirementId: id,
        action: "reject",
        defectId: major,
        rejectionReason: "拒绝",
      }),
    /ERR-DEF-020/,
  );

  const plain = await addDefect(dir, id, "minor");
  const rejected = await service.defectAction(dir, tester, {
    requirementId: id,
    action: "reject",
    defectId: plain,
    rejectionReason: "非缺陷",
  });
  assert.match(rejected, /已拒绝/);
  const state = loadState(dir, id);
  assert.equal(state.defects.find((item) => item.id === plain).secondJudgment, undefined);
});

test("dispute requires a note and is restricted to developer/lead", async () => {
  const { dir, id } = await makeTestingRequirement();
  const defect = await addDefect(dir, id, "major");
  await assert.rejects(
    () =>
      service.defectAction(dir, developer, {
        requirementId: id,
        action: "dispute",
        defectId: defect,
      }),
    /ERR-DEF-021/,
  );
  await assert.rejects(
    () =>
      service.defectAction(dir, tester, {
        requirementId: id,
        action: "dispute",
        defectId: defect,
        note: "tester 不能提争议",
      }),
    /只允许/, 
  );
});
