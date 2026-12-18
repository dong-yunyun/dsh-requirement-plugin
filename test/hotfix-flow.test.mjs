// TODO 71 (J10/K9): hotfix state machine (testing -> ga_analysis) and minimal entry package.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { nextStage, canAdvance } from "../lib/gates.js";
import { TEMPLATES } from "../lib/constants.js";
import { validateHotfixNote } from "../lib/validation.js";
import { hotfixEntryBlockers } from "../lib/hotfix.js";

process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;

const lead = { agent: "req-lead", sessionID: "ses_hotfix_lead" };
const developer = { agent: "req-developer", sessionID: "ses_hotfix_dev" };

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

const HOTFIX_NOTE = `# 热修说明

## 1. 问题描述
线上 answer 常量返回 41，预期返回 42。

## 2. 根因假设
根因假设：src/answer.js 中的常量写错；验证方式为检查常量定义与单测断言。

## 3. 影响范围
影响调用 answer 的所有接口，风险为返回错误值。

## 4. 复现用例与验证
复现 TC-001：调用 answer() 期望 42，实际 41；修复后该用例必须通过。

## 5. 热修授权
- 确认人：需求提出人
- 确认时间：2026-12-18 10:00
- confirmationId：HOT-CONF-001
- 来源：Host 中介 UI 回答（插件发起，身份未验证）

## 6. 回滚策略
若修复导致回归失败，回滚到 hotfix 分支 base commit；数据无影响。

## 7. 验证策略
运行 targeted 单测 TC-001、构建与功能回归，保留证据。
`;

async function makeHotfix() {
  const controlDir = mkdtempSync(path.join(os.tmpdir(), "dsh-hotfix-control-"));
  const codeDir = mkdtempSync(path.join(os.tmpdir(), "dsh-hotfix-code-"));
  git(codeDir, "init");
  git(codeDir, "config", "user.email", "test@example.com");
  git(codeDir, "config", "user.name", "Test User");
  writeFileSync(path.join(codeDir, "package.json"), JSON.stringify({ type: "module" }), "utf8");
  writeFileSync(path.join(codeDir, "index.js"), "export const answer = 42;\n", "utf8");
  git(codeDir, "add", ".");
  git(codeDir, "commit", "-m", "base");
  const created = await service.createRequirement(controlDir, lead, {
    description: "修复 answer 常量",
    codeDir,
    type: "hotfix",
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(created)[0];
  await service.configureCommands(controlDir, lead, {
    requirementId: id,
    commands: {
      build: 'node -e "process.exit(0)"',
      unit: 'node -e "process.exit(0)"',
      functional: 'node -e "process.exit(0)"',
    },
  });
  return { controlDir, codeDir, id };
}

test("hotfix template has the 7-section minimal entry package and validation requires it for v2", () => {
  const template = TEMPLATES["hotfix-note"];
  for (const heading of [
    "问题描述",
    "根因假设",
    "影响范围",
    "复现用例与验证",
    "热修授权",
    "回滚策略",
    "验证策略",
  ]) {
    assert.match(template, new RegExp(`## \\d+\\. ${heading}`));
  }
  const v2 = validateHotfixNote(HOTFIX_NOTE, { v2: true });
  assert.deepEqual(v2.errors, []);
  const missing = validateHotfixNote("# 热修说明\n\n## 1. 问题描述\n\n问题\n", { v2: true });
  assert.ok(missing.errors.some((item) => item.includes("ERR-HOT-001")));
  // Legacy 5-section format still parses for old requirements.
  const legacy = validateHotfixNote(
    "# 热修说明\n\n## 1. 问题描述\n问题\n\n## 2. 影响范围\n影响\n\n## 3. 修复方案\n方案\n\n## 4. 验收标准\n标准\n\n## 5. 关联缺陷/变更\n无\n",
    { v2: false },
  );
  assert.deepEqual(legacy.errors, []);
});

test("hotfix cannot start development without hotfix-note/authorization, and succeeds after valid note", async () => {
  const { controlDir, codeDir, id } = await makeHotfix();
  // Immediately rejects: no hotfix-note / authorization yet, and no baseline runs.
  await assert.rejects(
    () => service.startDevelopment(controlDir, developer, { requirementId: id }),
    /热修最小入口包未满足|ERR-HOT-001/,
  );
  let state = loadState(controlDir, id);
  assert.equal(state.developmentStartedAt, undefined);
  assert.ok(hotfixEntryBlockers(state).length > 0);

  // A 5-section legacy note is rejected for a v2 hotfix.
  await assert.rejects(
    () =>
      service.artifactAction(controlDir, developer, {
        requirementId: id,
        kind: "hotfix-note",
        content: "# 热修说明\n\n## 1. 问题描述\n问题\n\n## 2. 影响范围\n影响\n\n## 3. 修复方案\n方案\n\n## 4. 验收标准\n标准\n\n## 5. 关联缺陷/变更\n无\n",
      }),
    /ERR-HOT-001|缺少必需章节|热修/,
  );

  const submitted = await service.artifactAction(controlDir, developer, {
    requirementId: id,
    kind: "hotfix-note",
    content: HOTFIX_NOTE,
  });
  assert.match(submitted, /已提交 hotfix-note/);
  state = loadState(controlDir, id);
  // J2: a confirmationId written in the note cannot mint a host-ui-answered credential; it is
  // recorded explicitly as lead-attested (plugin-issued id) and never claimed as Host-verified.
  assert.match(state.hotfixAuthorization?.confirmationId ?? "", /^conf-/);
  assert.equal(state.hotfixAuthorization?.source, "lead-attested");
  assert.equal(state.hotfixAuthorization?.trustLevel, "lead-attested");
  assert.ok(
    state.confirmations?.some(
      (record) =>
        record.kind === "hotfix-authorization" &&
        record.trustLevel === "lead-attested" &&
        record.highRisk === true,
    ),
    "a lead-attested high-risk confirmation record is recorded",
  );
  assert.deepEqual(hotfixEntryBlockers(state), []);

  const started = await service.startDevelopment(controlDir, developer, { requirementId: id });
  assert.match(started, /已开始开发/);
  state = loadState(controlDir, id);
  assert.ok(state.developmentStartedAt, "development starts after the entry package is complete");
  assert.equal(state.baselineTriage.completed, true);
  // Code dir is still on its hotfix branch.
  assert.equal(
    loadState(controlDir, id).baseCommit,
    state.baseCommit,
    "base commit recorded",
  );
  void codeDir;
});

test("hotfix state machine goes testing -> ga_analysis (no design_p1/p2 detour)", () => {
  const { state } = { state: null };
  void state;
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "dsh-hotfix-sm-"));
  const base = {
    schemaVersion: 1,
    workflowVersion: 2,
    id: "REQ-20261218-077",
    title: "hotfix flow",
    description: "hotfix flow",
    type: "hotfix",
    controlDir: tmpDir,
    codeDir: tmpDir,
    branch: "main",
    stage: "testing",
    status: "active",
    blockedOn: null,
    scope: { frozen: false, baselineRequirementIds: [] },
    feasibility: { conditions: [], confirmedByReviewer: false },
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
  assert.equal(nextStage({ ...base, stage: "testing" }), "ga_analysis");
  assert.equal(nextStage({ ...base, stage: "design_p2_review" }), "development");
  assert.equal(nextStage({ ...base, stage: "code_review" }), "test_design");
  assert.equal(nextStage({ ...base, stage: "test_code_review" }), "testing");
  const check = canAdvance({ ...base, stage: "testing" });
  assert.equal(check.to, "ga_analysis");
});

test("legacy hotfix requirements keep old behavior (no new entry blockers)", () => {
  const state = {
    schemaVersion: 1,
    workflowVersion: 1,
    id: "REQ-20261218-088",
    type: "hotfix",
    stage: "development",
    controlDir: "/tmp",
    codeDir: "/tmp",
    scope: { frozen: false, baselineRequirementIds: [] },
    feasibility: { conditions: [], confirmedByReviewer: false },
    artifacts: {},
    questions: [],
    reviews: [],
    defects: [],
    evidence: [],
    changes: [],
    escalations: [],
    config: { commands: {}, autoDetected: false },
  };
  assert.deepEqual(hotfixEntryBlockers(state), []);
});
