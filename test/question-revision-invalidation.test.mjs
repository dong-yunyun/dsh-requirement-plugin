// TODO 73 (K1) + TODO 75 (K3): questionsRevision invalidates frozen scope/reviews and scope binds
// feasibility/conditions hashes.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState } from "../lib/store.js";
import { canAdvance } from "../lib/gates.js";
import { clarificationMd, feasibilityMd, seedTechStackConfirmation } from "./fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_qrev_lead" };
const clarifier = { agent: "req-clarifier", sessionID: "ses_qrev_clarifier" };

function makeDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

const CONDITIONAL_FEASIBILITY = `# 可行性评估

## 1. 结论

结论枚举：conditional
结论：有条件可行

## 2. 依据

现有实现为纯函数，但运行环境需要满足 Node 版本要求；技术约束与资源依赖为当前 Node 运行时与可执行的测试命令。

## 3. 前置条件
- 需要 Node 20 运行时：完成标准：node --version 显示 >= 20
- 需要测试命令可执行：完成标准：npm test 返回 0

## 4. 风险与应对

风险：环境版本不匹配导致行为差异；应对：启动前检查 Node 版本并验证测试命令可执行。
`;

const CONDITIONAL_FEASIBILITY_CHANGED = CONDITIONAL_FEASIBILITY.replace(
  "- 需要 Node 20 运行时：完成标准：node --version 显示 >= 20",
  "- 需要 Node 22 运行时：完成标准：node --version 显示 >= 22",
);

async function makeRequirement(feasibility = feasibilityMd) {
  const dir = makeDir("dsh-qrev-");
  writeFileSync(path.join(dir, "package.json"), "{}", "utf8");
  const created = await service.createRequirement(dir, lead, {
    description: "范围冻结与问题版本测试需求",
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
    content: feasibility,
  });
  return { dir, id, state: loadState(dir, id) };
}

test("adding/answering a question after freeze invalidates scope; disposition + re-freeze restores it", async () => {
  const { dir, id } = await makeRequirement();
  await service.confirmScope(dir, lead, {
    requirementId: id,
    confirmedBy: "需求提出人",
    note: "初始冻结",
  });
  let state = loadState(dir, id);
  assert.equal(state.scope.frozen, true);
  assert.equal(state.scope.questionsRevision, state.questionsRevision);

  const advanced = await service.advance(dir, lead, { requirementId: id });
  assert.match(advanced, /clarification_review/);

  // A blocking question added after freeze invalidates the frozen scope.
  await service.questionAction(dir, clarifier, {
    requirementId: id,
    action: "add",
    questions: [{ text: "输入是否允许小数？", why: "影响验收语义", blocking: true }],
  });
  state = loadState(dir, id);
  assert.equal(state.scope.frozen, false, "frozen scope invalidated by question add");
  assert.ok(state.scope.pendingQuestionChanges.includes("Q-002"));
  assert.ok(state.questionsRevision >= 1);
  assert.ok(
    canAdvance(state).blockers.some((item) => item.includes("ERR-CLAR-050")),
    canAdvance(state).blockers.join(" | "),
  );
  // Re-freeze while the blocking question is still unanswered is rejected.
  await assert.rejects(
    () => service.confirmScope(dir, lead, { requirementId: id, confirmedBy: "提出人" }),
    /未回答|未处置|阻塞|ERR-CLAR-0(50|51)/,
  );

  // Answering the question also bumps questionsRevision and keeps it pending until disposed.
  await service.questionAction(dir, lead, {
    requirementId: id,
    action: "answer",
    answers: [{ questionId: "Q-002", answer: "允许小数，结果按原样返回。" }],
  });
  state = loadState(dir, id);
  assert.ok(state.scope.pendingQuestionChanges.includes("Q-002"));
  await assert.rejects(
    () => service.confirmScope(dir, lead, { requirementId: id, confirmedBy: "提出人" }),
    /尚未全部处置|未处置|ERR-CLAR-05[01]/,
  );

  // no-impact needs a reason + confirmation.
  await assert.rejects(
    () =>
      service.questionAction(dir, lead, {
        requirementId: id,
        action: "dispose",
        questionId: "Q-002",
        disposition: "no-impact",
        note: "太短",
        confirmedBy: "提出人",
      }),
    /ERR-CLAR-051/,
  );
  await assert.rejects(
    () =>
      service.questionAction(dir, lead, {
        requirementId: id,
        action: "dispose",
        questionId: "Q-002",
        disposition: "no-impact",
        note: "该问题只影响展示细节，不改变范围与验收语义",
      }),
    /确认人/,
  );
  await service.questionAction(dir, lead, {
    requirementId: id,
    action: "dispose",
    questionId: "Q-002",
    disposition: "no-impact",
    note: "该问题只影响展示细节，不改变范围与验收语义",
    confirmedBy: "需求提出人",
  });
  const refrozen = await service.confirmScope(dir, lead, {
    requirementId: id,
    confirmedBy: "需求提出人",
    note: "no-impact 后重新冻结",
  });
  assert.match(refrozen, /范围已冻结/);
  state = loadState(dir, id);
  assert.equal(state.scope.frozen, true);
  assert.equal(state.scope.questionsRevision, state.questionsRevision);
  assert.equal(state.scope.pendingQuestionChanges, undefined);
  assert.ok(
    canAdvance(state).blockers.every((item) => !item.includes("ERR-CLAR-050")),
    canAdvance(state).blockers.join(" | "),
  );
});

test("scope records feasibilityHash/conditionsHash/questionsRevision and rejects not_feasible/conditional changes", async () => {
  const { dir, id } = await makeRequirement(CONDITIONAL_FEASIBILITY);
  const confirmed = await service.confirmScope(dir, lead, {
    requirementId: id,
    confirmedBy: "需求提出人",
    feasibilityConditionsAccepted: true,
    conditionsConfirmationId: "COND-001",
  });
  assert.match(confirmed, /feasibilityHash=/);
  let state = loadState(dir, id);
  assert.ok(state.scope.feasibilityHash);
  assert.ok(state.scope.conditionsHash);
  assert.equal(typeof state.scope.questionsRevision, "number");

  await service.advance(dir, lead, { requirementId: id });

  // Conditional conditions changed on disk after freeze: gate blocks until re-accepted + re-frozen.
  const feasibilityFile = path.join(dir, ".requirements", id, "feasibility.md");
  writeFileSync(feasibilityFile, CONDITIONAL_FEASIBILITY_CHANGED, "utf8");
  state = loadState(dir, id);
  assert.ok(
    canAdvance(state).blockers.some(
      (item) => item.includes("ERR-CLAR-062") || item.includes("ERR-CLAR-063"),
    ),
    canAdvance(state).blockers.join(" | "),
  );
  await assert.rejects(
    () =>
      service.confirmScope(dir, lead, {
        requirementId: id,
        confirmedBy: "提出人",
        feasibilityConditionsAccepted: false,
      }),
    /ERR-CLAR-063|重新|接受/,
  );
  await service.confirmScope(dir, lead, {
    requirementId: id,
    confirmedBy: "提出人",
    feasibilityConditionsAccepted: true,
    conditionsConfirmationId: "COND-002",
  });
  state = loadState(dir, id);
  const feasibleHash = state.scope.feasibilityHash;
  assert.notEqual(feasibleHash, undefined);

  // Current feasibility changed to not_feasible: blocks even with old frozen state.
  writeFileSync(
    feasibilityFile,
    "# 可行性评估\n\n## 1. 结论\n\n不可行\n\n## 2. 依据\n\n依赖不可用。\n\n## 3. 风险与应对\n\n风险：无法交付。\n",
    "utf8",
  );
  state = loadState(dir, id);
  assert.equal(state.feasibility.verdict, "conditional", "state still holds the old value");
  assert.ok(
    canAdvance(state).blockers.some((item) => item.includes("ERR-CLAR-063")),
    "gate re-reads feasibility.md rather than trusting stale state",
  );
  await assert.rejects(
    () => service.confirmScope(dir, lead, { requirementId: id, confirmedBy: "提出人" }),
    /不可行/,
  );

  // Re-submitting feasibility via req_artifact while frozen invalidates the scope.
  writeFileSync(feasibilityFile, CONDITIONAL_FEASIBILITY, "utf8");
  await service.confirmScope(dir, lead, {
    requirementId: id,
    confirmedBy: "提出人",
    feasibilityConditionsAccepted: true,
  });
  const changed = await service.artifactAction(dir, clarifier, {
    requirementId: id,
    kind: "feasibility",
    content: CONDITIONAL_FEASIBILITY_CHANGED,
  });
  assert.match(changed, /范围冻结与已有评审已失效/);
  state = loadState(dir, id);
  assert.equal(state.scope.frozen, false);
  assert.equal(state.scope.staleReason, "feasibility-changed");
});

test("legacy requirement without hash fields keeps old compatibility checks", () => {
  const dir = makeDir("dsh-qrev-legacy-");
  const now = new Date().toISOString();
  const state = {
    schemaVersion: 1,
    workflowVersion: 1,
    id: "REQ-20261218-099",
    title: "legacy",
    description: "legacy",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: dir,
    branch: "main",
    createdAt: now,
    updatedAt: now,
    revision: 0,
    stage: "design_p1",
    status: "active",
    blockedOn: null,
    scope: { frozen: true, baselineRequirementIds: ["REQ-001"] },
    feasibility: { verdict: "feasible", conditions: [], confirmedByReviewer: true },
    artifacts: {},
    questions: [],
    reviews: [],
    defects: [],
    evidence: [],
    changes: [],
    escalations: [],
    config: { commands: {}, autoDetected: false },
    gaAnalysis: { status: "pending", itemIds: [], attempts: 0 },
    autoDrive: {
      enabled: false,
      paused: false,
      continuations: 0,
      noProgressCount: 0,
      lastRevision: 0,
      lastStage: "",
    },
    history: [],
  };
  // Write via a real requirement directory so loadState can read it.
  const reqDir = path.join(dir, ".requirements", state.id);
  mkdirSync(reqDir, { recursive: true });
  writeFileSync(path.join(reqDir, "state.json"), JSON.stringify(state), "utf8");
  const loaded = loadState(dir, state.id);
  const blockers = canAdvance(loaded).blockers;
  assert.ok(
    blockers.every((item) => !item.includes("ERR-CLAR-062") && !item.includes("ERR-CLAR-050")),
    blockers.join(" | "),
  );
});
