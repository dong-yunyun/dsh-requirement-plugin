// TODO 66 (J2/J3/K5/K8): confirmation chain, Question v2, tech-stack & acceptance source binding.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { validateClarification } from "../lib/validation.js";
import { clarificationMd, feasibilityMd, seedTechStackConfirmation } from "./fixtures.mjs";
import { v2State } from "./structured-fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_conf_lead" };
const clarifier = { agent: "req-clarifier", sessionID: "ses_conf_clarifier" };
const designer = { agent: "req-designer-p2", sessionID: "ses_conf_designer" };

function makeDir(prefix = "dsh-conf-") {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function approvalBridge(select = "approve") {
  const calls = [];
  return {
    calls,
    probe: () => ({ available: true }),
    ask: async ({ questions }) => {
      calls.push(questions);
      const question = questions[0];
      const labels = (question.options ?? []).map((option) => option.label);
      const approve = labels.find((label) => label.startsWith("Approve:")) ?? labels[0];
      const reject = labels.find((label) => label.startsWith("Reject:")) ?? labels[1];
      return {
        answers: [
          {
            id: question.id,
            selected: [select === "reject" ? reject : approve],
            ...(select === "approve" ? {} : { custom: "" }),
          },
        ],
      };
    },
  };
}

async function makeRequirementWithArtifacts() {
  const dir = makeDir();
  writeFileSync(path.join(dir, "package.json"), "{}", "utf8");
  const created = await service.createRequirement(dir, lead, {
    description: "确认链测试需求",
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
  return { dir, id };
}

test("scope confirmation via the injected Host userQuestions bridge records host-ui-answered with a one-time confirmationId", async () => {
  const { dir, id } = await makeRequirementWithArtifacts();
  const bridge = approvalBridge();
  const hostLead = { ...lead, hostQuestions: bridge, callId: "call-42" };
  const text = await service.confirmScope(dir, hostLead, {
    requirementId: id,
    confirmedBy: "需求提出人",
    note: "确认范围",
    feasibilityConditionsAccepted: true,
  });
  const state = loadState(dir, id);
  assert.equal(state.scope.confirmationTrust, "host-ui-answered");
  assert.equal(state.scope.confirmationSource, "plugin-ask");
  assert.match(state.scope.confirmationId ?? "", /^conf-/);
  const record = state.confirmations.find((item) => item.confirmationId === state.scope.confirmationId);
  assert.ok(record);
  assert.equal(record.kind, "scope");
  assert.equal(record.source, "plugin-ask");
  assert.equal(record.trustLevel, "host-ui-answered");
  assert.equal(record.identityVerified, false);
  assert.equal(record.sessionID, "ses_conf_lead");
  assert.equal(record.callId, "call-42");
  assert.equal(record.highRisk, true);
  assert.ok(record.questionDigest && record.stateDigest && record.nonce && record.policyVersion);
  assert.ok(record.usedAt && record.consumedBy === `scope:${id}`);
  assert.equal(record.answer, "Approve");
  assert.equal(bridge.calls.length, 1);
  assert.match(record.confirmedBy, /UI 客户端（身份未验证）/);
  assert.match(text, /Host 中介的 UI 回答/);
  assert.doesNotMatch(text, /真人已确认|身份已验证/);
});

test("a rejected UI answer, a forged confirmationId and requireHost without a bridge all fail closed", async () => {
  const { dir, id } = await makeRequirementWithArtifacts();
  await assert.rejects(
    () =>
      service.confirmScope(
        dir,
        { ...lead, hostQuestions: approvalBridge("reject"), callId: "call-r" },
        { requirementId: id, confirmedBy: "需求提出人", feasibilityConditionsAccepted: true },
      ),
    /ERR-CONF-002/,
  );
  await assert.rejects(
    () =>
      service.confirmScope(dir, lead, {
        requirementId: id,
        confirmedBy: "需求提出人",
        feasibilityConditionsAccepted: true,
        confirmationId: "conf-forged-by-client",
      }),
    /ERR-CONF-002/,
  );
  // requireHost=true: no bridge → ERR-CONF-004 (both for scope and ordinary actions).
  let state = loadState(dir, id);
  state.config.confirmations = { requireHost: true };
  saveState(state);
  await assert.rejects(
    () =>
      service.confirmScope(dir, lead, {
        requirementId: id,
        confirmedBy: "需求提出人",
        feasibilityConditionsAccepted: true,
      }),
    /ERR-CONF-004/,
  );
  state = loadState(dir, id);
  assert.equal(state.scope.frozen, false, "failed confirmation writes nothing");
  assert.equal((state.confirmations ?? []).some((item) => item.kind === "scope"), false);
});

test("without a Host bridge the confirmation degrades explicitly to lead-attested (never host-ui-answered)", async () => {
  const { dir, id } = await makeRequirementWithArtifacts();
  const text = await service.confirmScope(dir, lead, {
    requirementId: id,
    confirmedBy: "需求提出人",
    feasibilityConditionsAccepted: true,
  });
  const state = loadState(dir, id);
  assert.equal(state.scope.confirmationTrust, "lead-attested");
  assert.equal(state.scope.confirmationSource, "lead-recorded");
  const record = state.confirmations.find((item) => item.kind === "scope");
  assert.ok(record);
  assert.equal(record.trustLevel, "lead-attested");
  assert.equal(record.source, "lead-recorded");
  assert.equal(record.highRisk, true);
  assert.match(record.note ?? "", /未获得 Host UI 确认/);
  assert.match(text, /主控代录/);
  assert.match(service.statusText(state), /主控代录、非独立真人证明/);
});

test("escalation rulings use the confirmation chain and mark high-risk acceptances as residual risk", async () => {
  const { dir, id } = await makeRequirementWithArtifacts();
  await service.escalateAction(dir, lead, {
    requirementId: id,
    action: "open",
    topic: "文件豁免",
    context: "是否接受 file:src/a.css 豁免",
    options: ["接受", "拒绝"],
  });
  const resolved = await service.escalateAction(dir, lead, {
    requirementId: id,
    action: "resolve",
    escalationId: "ESC-001",
    decision: "接受豁免",
    requirementAction: "continue",
    acceptedItems: ["file:src/a.css"],
  });
  let state = loadState(dir, id);
  const esc = state.escalations[0];
  assert.equal(esc.confirmationTrust, "lead-attested");
  assert.equal(esc.confirmationSource, "lead-recorded");
  assert.equal(esc.highRisk, true);
  assert.match(esc.confirmationId ?? "", /^conf-/);
  assert.ok(state.confirmations.some((item) => item.kind === "escalation" && item.highRisk === true));
  assert.match(resolved, /主控代录/);
  assert.match(resolved, /残余风险/);
  assert.match(service.statusText(state), /未独立验证的高风险接受项/);

  // With a Host bridge the same ruling is host-ui-answered when it cites the plugin-issued id.
  await service.escalateAction(dir, lead, {
    requirementId: id,
    action: "open",
    topic: "策略降档",
    context: "policy 豁免",
    options: ["接受"],
  });
  await service.escalateAction(
    dir,
    { ...lead, hostQuestions: approvalBridge(), callId: "call-esc" },
    {
      requirementId: id,
      action: "resolve",
      escalationId: "ESC-002",
      decision: "接受",
      requirementAction: "continue",
      acceptedItems: ["policy:workflow-v2-downgrade"],
    },
  );
  state = loadState(dir, id);
  const esc2 = state.escalations.find((item) => item.id === "ESC-002");
  assert.equal(esc2.confirmationTrust, "host-ui-answered");
  assert.equal(esc2.highRisk, true);

  // requireHost + no bridge fails closed for the ruling.
  state.config.confirmations = { requireHost: true };
  saveState(state);
  await service.escalateAction(dir, lead, {
    requirementId: id,
    action: "open",
    topic: "另一个裁决",
    context: "requireHost 测试",
    options: ["接受"],
  });
  await assert.rejects(
    () =>
      service.escalateAction(dir, lead, {
        requirementId: id,
        action: "resolve",
        escalationId: "ESC-003",
        decision: "接受",
        requirementAction: "continue",
      }),
    /ERR-CONF-004/,
  );
});

test("Question v2: options/recommendation validation, append-only answers, projection and qa.md", async () => {
  const dir = makeDir();
  writeFileSync(path.join(dir, "package.json"), "{}", "utf8");
  const created = await service.createRequirement(dir, lead, {
    description: "问题模型测试",
    codeDir: dir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  await assert.rejects(
    () =>
      service.questionAction(dir, clarifier, {
        requirementId: id,
        action: "add",
        questions: [{ text: "技术栈？", kind: "tech-stack", options: [{ optionId: "OPT-A", label: "A" }] }],
      }),
    /ERR-CLAR-052/,
  );
  await assert.rejects(
    () =>
      service.questionAction(dir, clarifier, {
        requirementId: id,
        action: "add",
        questions: [
          {
            text: "技术栈？",
            kind: "tech-stack",
            options: [
              { optionId: "OPT-A", label: "A" },
              { optionId: "OPT-A", label: "B" },
            ],
          },
        ],
      }),
    /ERR-CLAR-052/,
  );
  await assert.rejects(
    () =>
      service.questionAction(dir, clarifier, {
        requirementId: id,
        action: "add",
        questions: [
          {
            text: "技术栈？",
            kind: "tech-stack",
            options: [
              { optionId: "OPT-A", label: "Node 22" },
              { optionId: "OPT-B", label: "Python 3.11" },
            ],
            recommendedOptionId: "OPT-A",
          },
        ],
      }),
    /ERR-CLAR-052/,
  );
  await service.questionAction(dir, clarifier, {
    requirementId: id,
    action: "add",
    questions: [
      {
        text: "预期编码技术栈是什么？",
        why: "技术栈确认",
        kind: "tech-stack",
        options: [
          { optionId: "OPT-A", label: "Node 22", rationale: "沿用现有技术栈" },
          { optionId: "OPT-B", label: "Python 3.11", rationale: "备选" },
        ],
        recommendedOptionId: "OPT-A",
        recommendedReason: "沿用现有技术栈",
      },
    ],
  });
  await service.questionAction(dir, lead, {
    requirementId: id,
    action: "answer",
    answers: [
      { questionId: "Q-001", answer: "Node 22", optionId: "OPT-A", confirmedBy: "需求提出人" },
    ],
  });
  await service.questionAction(dir, lead, {
    requirementId: id,
    action: "answer",
    answers: [
      { questionId: "Q-001", answer: "Python 3.11", optionId: "OPT-B", confirmedBy: "需求提出人" },
    ],
  });
  await service.questionAction(dir, lead, {
    requirementId: id,
    action: "dispose",
    questionId: "Q-001",
    disposition: "no-impact",
    note: "仅影响表述，不改变范围与验收语义",
    confirmedBy: "需求提出人",
  });
  const state = loadState(dir, id);
  const question = state.questions[0];
  assert.equal(question.answerHistory.length, 2, "old answer is kept (append-only)");
  assert.equal(question.answerHistory[0].answer, "Node 22");
  assert.equal(question.answerHistory[1].answer, "Python 3.11");
  assert.equal(question.answerHistory[1].optionId, "OPT-B");
  assert.equal(question.answer, "Python 3.11", "latest answer is the projection");
  assert.equal(question.answeredBy, "需求提出人");
  assert.equal(question.status, "answered");
  assert.ok(question.confirmationId, "answer references a plugin confirmation record");
  assert.equal(question.disposition, "no-impact");
  assert.equal(state.questionsRevision, 4, "add + 2 answers + dispose");
  const qa = readFileSync(path.join(dir, ".requirements", id, "qa.md"), "utf8");
  assert.match(qa, /回答历史/);
  assert.match(qa, /Node 22/);
  assert.match(qa, /Python 3\.11/);
  assert.match(qa, /未处置|no-impact/);
  assert.match(qa, /OPT-A=Node 22（推荐）/);
});

test("simple mode allows designer-p2/lead to add questions; standard mode still rejects designer-p2 add", async () => {
  const dir = makeDir();
  writeFileSync(path.join(dir, "package.json"), "{}", "utf8");
  const created = await service.createRequirement(dir, lead, {
    description: "简易补问路径",
    codeDir: dir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  await assert.rejects(
    () =>
      service.questionAction(dir, designer, {
        requirementId: id,
        action: "add",
        questions: [{ text: "标准模式设计人不能补问？", blocking: true }],
      }),
    /只有简易模式|此操作要求阶段/,
  );
  await service.setMode(dir, lead, { requirementId: id, action: "set", mode: "simple" });
  const added = await service.questionAction(dir, designer, {
    requirementId: id,
    action: "add",
    questions: [
      {
        text: "预期编码技术栈是什么？",
        why: "简易模式补问",
        kind: "tech-stack",
        options: [
          { optionId: "OPT-A", label: "Node 22", rationale: "沿用现有" },
          { optionId: "OPT-B", label: "Python 3.11", rationale: "备选" },
        ],
        recommendedOptionId: "OPT-A",
        recommendedReason: "沿用现有",
      },
    ],
  });
  assert.match(added, /已添加 1 个澄清问题/);
  const byLead = await service.questionAction(dir, lead, {
    requirementId: id,
    action: "add",
    questions: [{ text: "负数如何处理？", blocking: true }],
  });
  assert.match(byLead, /已添加 1 个澄清问题/);
});

test("tech-stack confirmation and acceptance-source validation are strict errors for v2 (legacy keeps old warnings)", () => {
  const state = v2State();
  assert.deepEqual(validateClarification(clarificationMd, undefined, state).errors, []);

  const noStack = clarificationMd.replace(/## 10\. 技术栈与运行环境[\s\S]*?(?=## 11\.)/, "");
  assert.ok(
    validateClarification(noStack, undefined, state).errors.some((item) => item.includes("ERR-CLAR-040")),
  );
  const noQuestionField = clarificationMd.replace("- 确认问题：Q-001\n", "");
  assert.ok(
    validateClarification(noQuestionField, undefined, state).errors.some((item) =>
      item.includes("ERR-CLAR-041"),
    ),
  );
  const unknownQuestion = clarificationMd.replace("- 确认问题：Q-001", "- 确认问题：Q-999");
  assert.ok(
    validateClarification(unknownQuestion, undefined, state).errors.some((item) =>
      item.includes("ERR-CLAR-042"),
    ),
  );
  const noSourceCols = clarificationMd.replace(
    "| REQ | 判定入口 | 边界条件 | 反证条件 | 阈值归属 | 来源（提出人/既有契约/评审接受） | 来源凭证 |\n|---|---|---|---|---|---|---|\n| REQ-001 | 调用 subtract(a, b) 检查返回值 | 输入 5 和 3 返回 2；非数字抛 TypeError | 返回值不是差值或非数字不抛错判不通过 | 阈值归属：单次调用 | 提出人 | Q-001 |",
    "| REQ | 判定入口 | 边界条件 | 反证条件 | 阈值归属 |\n|---|---|---|---|---|\n| REQ-001 | 调用 subtract(a, b) 检查返回值 | 输入 5 和 3 返回 2；非数字抛 TypeError | 返回值不是差值或非数字不抛错判不通过 | 阈值归属：单次调用 |",
  );
  assert.ok(
    validateClarification(noSourceCols, undefined, state).errors.some((item) =>
      item.includes("ERR-CLAR-075"),
    ),
  );
  const noCredential = clarificationMd.replace("| 提出人 | Q-001 |", "| 提出人 | 无 |");
  assert.ok(
    validateClarification(noCredential, undefined, state).errors.some((item) =>
      item.includes("ERR-CLAR-075"),
    ),
  );
  const badSource = clarificationMd.replace("| 提出人 | Q-001 |", "| 作者自填 | Q-001 |");
  assert.ok(
    validateClarification(badSource, undefined, state).errors.some((item) =>
      item.includes("ERR-CLAR-075"),
    ),
  );
  const existingContract = clarificationMd.replace(
    "| 提出人 | Q-001 |",
    "| 既有契约 | src/core.js#core |",
  );
  assert.deepEqual(
    validateClarification(existingContract, undefined, state).errors.filter((item) =>
      item.includes("ERR-CLAR-075"),
    ),
    [],
  );
  const reviewerAccepted = clarificationMd.replace(
    "| 提出人 | Q-001 |",
    "| 评审接受 | design_p1_review r1 |",
  );
  assert.deepEqual(
    validateClarification(reviewerAccepted, undefined, state).errors.filter((item) =>
      item.includes("ERR-CLAR-075"),
    ),
    [],
  );
  // Legacy remains warning-only.
  const legacy = validateClarification(noQuestionField);
  assert.ok(legacy.errors.every((item) => !item.includes("ERR-CLAR-041")));
});
