// Follow-ups to the AUD-03 fix (`code_review` must accept a re-submitted `agents-guide`, so a CR-10
// finding about the repository guide is closable inside the stage that made it):
//
// - the fix widened the case that `test_design` / `test_code_review` / `testing` shared, which let
//   two stages without any AGENTS.md consistency gate re-submit the guide as well. The allow-list is
//   split per stage now: only `testing` (which does gate AGENTS.md) keeps the escape hatch;
// - the code-review checklist handed to the reviewer named "二阶段设计" even in simple mode, where
//   that deliverable never exists. The wording now follows `executionMode`, and standard mode keeps
//   its exact old text.
//
// Both directions (standard and simple) are pinned in every case, since the stage machine is shared.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import path from "node:path";
import os from "node:os";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { buildToolchainFixture } from "./fixtures.mjs";

const developer = { agent: "req-developer", sessionID: "ses_followup_dev" };
const tester = { agent: "req-tester", sessionID: "ses_followup_tester" };

const MODES = ["standard", "simple"];

const AGENTS_GUIDE = `# AGENTS.md

## 1. 项目概览

这是一个最小 JavaScript 代码生成 harness，入口为 index.js，运行时为 Node 20+，主要能力是导出纯函数并提供测试。

## 2. 架构与插件契约

核心为纯函数模块；扩展契约包括插件 id、hooks、order、dependencies、setup/teardown。新增能力应通过模块导出与测试接入，不修改无关模块。

## 3. 目录与入口

- index.js：模块入口
- test/：测试目录
- package.json：构建与测试命令

## 4. 构建与测试

- 构建：npm run build（node --check index.js）
- 测试：npm test（node --test）
- 回归：先跑 npm test，再检查 test/ 下新增用例。

## 5. 编码约束

必须保持纯函数、无副作用；禁止修改无关模块；错误必须显式抛出；不要引入第三方依赖。

## 6. 扩展点与常见修改路径

新增函数时修改 index.js 并在 test/ 增加测试；复用现有导出方式；修改流程时同步更新调用方与回归测试。

${buildToolchainFixture("## 7. 构建与工具链约定")}
`;

function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-followup-"));
}

/** A state accepted by `saveState`/`loadState`; each case moves it to its stage and mode. */
function stateFor(dir) {
  return {
    schemaVersion: 1,
    id: "REQ-20261203-001",
    title: "收尾回归",
    description: "收尾回归",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: path.join(dir, "project"),
    branch: "req/REQ-20261203-001",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: 0,
    stage: "clarifying",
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
}

function save(state) {
  const dir = path.join(state.controlDir, ".requirements", state.id);
  mkdirSync(dir, { recursive: true });
  if (!existsSync(state.codeDir)) mkdirSync(state.codeDir, { recursive: true });
  saveState(state);
  return state;
}

/** The `## 检查清单` items of a brief, keyed by checklist ID. */
function checklistLines(brief) {
  const entries = brief
    .split("\n")
    .map((line) => /^\d+\. \[([A-Z]{2}-\d{2})\] (.*)$/.exec(line))
    .filter(Boolean)
    .map((match) => [match[1], match[2]]);
  return new Map(entries);
}

// --------------------------------------------------------------------------- agents-guide allow-list

test("agents-guide re-submission is limited to the stages that gate AGENTS.md consistency", async () => {
  for (const mode of MODES) {
    // `test_design` and `test_code_review` produce and review the test artifacts only; no AGENTS.md
    // gate runs there, so the guide must stay out of their allow-list.
    for (const stage of ["test_design", "test_code_review"]) {
      const dir = makeDir();
      const state = save({ ...stateFor(dir), mode, stage });
      await assert.rejects(
        () =>
          service.artifactAction(dir, tester, {
            requirementId: state.id,
            kind: "agents-guide",
            content: AGENTS_GUIDE,
          }),
        /只允许提交：test-plan、test-report；收到 agents-guide/,
        `${mode}/${stage} must reject agents-guide and name what it does allow`,
      );
      assert.equal(
        loadState(dir, state.id).artifacts["agents-guide"],
        undefined,
        `${mode}/${stage} must not register the guide`,
      );
      assert.ok(
        !existsSync(path.join(state.codeDir, "AGENTS.md")),
        `${mode}/${stage} must not write a repository guide`,
      );
    }

    // `testing` runs the AGENTS.md consistency gate (CR-10) itself, so the re-submission is the only
    // way to close such a finding inside that stage.
    {
      const dir = makeDir();
      const state = save({ ...stateFor(dir), mode, stage: "testing" });
      const text = await service.artifactAction(dir, tester, {
        requirementId: state.id,
        kind: "agents-guide",
        content: AGENTS_GUIDE,
      });
      assert.match(text, /已提交 agents-guide/, `${mode}/testing must accept the guide`);
      assert.equal(loadState(dir, state.id).artifacts["agents-guide"].version, 1);
      assert.ok(existsSync(path.join(state.codeDir, "AGENTS.md")));
    }

    // The AUD-03 behaviour stays: a CR-10 finding in `code_review` is closable by the developer.
    {
      const dir = makeDir();
      const state = save({ ...stateFor(dir), mode, stage: "code_review" });
      const text = await service.artifactAction(dir, developer, {
        requirementId: state.id,
        kind: "agents-guide",
        content: AGENTS_GUIDE,
      });
      assert.match(text, /已提交 agents-guide/, `${mode}/code_review must accept the guide`);
      assert.equal(loadState(dir, state.id).artifacts["agents-guide"].version, 1);
    }
  }
});

// ------------------------------------------------------------------------- code-review checklist

test("the code-review checklist is worded for the execution mode", () => {
  const standardDir = makeDir();
  const standardState = save({ ...stateFor(standardDir), stage: "code_review" });
  const standardBrief = service.briefText(standardState, "req-code-reviewer");
  assert.match(
    standardBrief,
    /^\d+\. \[CR-01\] 代码实现二阶段设计与需求$/m,
    "standard mode keeps its exact CR-01 wording",
  );

  const simpleDir = makeDir();
  const simpleState = save({ ...stateFor(simpleDir), mode: "simple", stage: "code_review" });
  const simpleBrief = service.briefText(simpleState, "req-code-reviewer");
  assert.match(
    simpleBrief,
    /^\d+\. \[CR-01\] 代码实现简易设计件（design-simple\.md）与需求$/m,
    "simple mode names the deliverable it actually has",
  );
  assert.ok(
    !simpleBrief.split("\n").some((line) => /^\d+\. \[CR-\d+\]/.test(line) && line.includes("二阶段设计")),
    "no checklist item may name the standard-mode design in simple mode",
  );

  // Only CR-01 differs: same IDs, same order, every other item byte-identical.
  const standardItems = checklistLines(standardBrief);
  const simpleItems = checklistLines(simpleBrief);
  assert.deepEqual([...simpleItems.keys()], [...standardItems.keys()]);
  assert.equal(standardItems.size, 18);
  for (const [id, text] of standardItems) {
    if (id === "CR-01") {
      assert.notEqual(simpleItems.get(id), text);
    } else {
      assert.equal(simpleItems.get(id), text, `${id} must keep its standard-mode text`);
    }
  }
});
