// Remaining simple-mode minor defects from the read-only audit:
//
// AUD-09 improvement sanitizer must learn the merged design's FP names and file paths;
// AUD-10 the status banner must point at the pending reviewers, not at the stage author;
// AUD-12 the simple-mode change-request hint must name the simple review, not the clarification;
// AUD-13 submitting `simple-design` must regenerate the traceability matrix;
// AUD-14 "material complete" must be judged from the delivery record, not from the current page;
// AUD-15 `qa.md` may only be listed/reported when it exists on disk;
// AUD-16 the execution mode alone selects validation registries (no silent simple-design fallback);
// AUD-17 simple-mode stages must accept clarification questions and answers.
//
// Every case pinning simple-mode behaviour also pins the standard-mode direction where the output
// must not change.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { validateArtifact } from "../lib/validation.js";
import { sensitiveTokens, validateGenericItem } from "../lib/improvements.js";
import { TEMPLATES } from "../lib/constants.js";
import { sha256 } from "../lib/util.js";
import { testPlanCoverage, testPlanTraversal } from "./fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_minor_lead" };
const clarifier = { agent: "req-clarifier", sessionID: "ses_minor_clarifier" };
const designer = { agent: "req-designer-p2", sessionID: "ses_minor_designer" };
const quality = { agent: "req-quality-reviewer", sessionID: "ses_minor_quality" };

const SIMPLE_DESIGN = TEMPLATES["simple-design"];

function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-minor-"));
}

/** A state file accepted by `saveState`/`loadState`. */
function stateFor(dir) {
  return {
    schemaVersion: 1,
    id: "REQ-20261203-001",
    title: "简易模式剩余缺陷",
    description: "简易模式剩余缺陷",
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

function persistenceDir(state) {
  return path.join(state.controlDir, ".requirements", state.id);
}

function save(state) {
  mkdirSync(persistenceDir(state), { recursive: true });
  if (!existsSync(state.codeDir)) mkdirSync(state.codeDir, { recursive: true });
  saveState(state);
  return state;
}

function writeFactSource(state, file, content) {
  const dir = persistenceDir(state);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, file), content, "utf8");
}

function roleLine(status) {
  return status
    .split("\n")
    .find((line) => line.startsWith("- 当前角色："));
}

const SIMPLE_PLAN = `# 测试计划

## 1. 独立设计

从简易设计的 REQ/FP→TP 出发独立设计正常与异常用例。

## 2. 测试范围

引用简易设计。

## 3. NFR 验证方案

| 指标 | 验证方法 | 工具/数据 | 通过标准 |
|---|---|---|---|
| 响应时间 | 计时 | 测试脚本 | 单次 <10ms |
| 输入校验 | 负面用例 | 测试脚本 | 非法输入被拒绝 |
| 模块边界 | 代码评审 | 设计文档 | 职责清晰 |
| 可注入依赖 | 单元测试 | 测试脚本 | 纯函数可测 |
| 失败恢复 | 异常用例 | 测试脚本 | 非法输入抛错且不破坏已有功能 |
| 插件边界 | 代码评审 | 设计文档 | 单函数职责清晰 |
| 阶段结果 | 运行输出检查 | 命令行 | 错误含函数名与类型 |
| 运行时版本 | 环境检查 | package.json | 支持当前 Node 22 |
| 错误提示 | 人工检查 | 测试脚本 | 错误说明期望类型 |

## 4. 测试用例

| ID | 对应TP/REQ | 类型 | 前置 | 步骤 | 预期 | 优先级 |
|---|---|---|---|---|---|---|
| TC-001 | TP-001 / REQ-001 | 功能 | 无 | 调用功能 | 返回结果 | P0 |
| TC-002 | TP-002 / REQ-001 | 异常 | 无 | 传递非法输入 | 抛出错误 | P0 |

## 5. 与 P2 用例差异

简易模式没有 P2 用例，本套与开发用例做差异说明。

${testPlanCoverage({
  entries: [
    ["REQ-001", "REQ / simple-design", "TC-001"],
    ["FP-001", "FP / simple-design", "TC-001"],
    ["TP-001", "TP / simple-design", "TC-001"],
    ["TP-002", "TP / simple-design", "TC-002"],
    ["MOD-001", "MOD / simple-design", "TC-001"],
    ["IF-001", "IF / simple-design", "TC-001"],
    ["FIELD-001", "FIELD / simple-design", "TC-001"],
  ],
  existence: [
    ["FP-001", "功能存在", "调用断言结果", "TC-001"],
    ["MOD-001", "文件存在且可加载", "文件存在性检查 + 导入断言", "TC-001"],
    ["IF-001", "接口存在", "调用断言结果", "TC-001"],
    ["FIELD-001", "字段存在", "断言返回值字段", "TC-001"],
  ],
  contract: [
    ["IF-001", "src/example.js", "函数返回值", "调用方", "TC-001"],
    ["FIELD-001", "src/example.js", "返回值", "调用方断言结果", "TC-001"],
  ],
})}${testPlanTraversal(["TC-001", "TC-002"])}`;

const TEST_REPORT = `# 测试报告

## 1. 执行摘要

执行简易模式用例。

## 2. 用例结果

| TC | 结果 | 证据 | 备注 |
|---|---|---|---|
| TC-001 | 通过 | EV-001 | |
| TC-002 | 通过 | EV-001 | |

## 3. 缺陷

无

## 4. NFR 验证结果

| 指标 | 结果 | 证据 | 备注 |
|---|---|---|---|
| 响应时间 | 通过 | EV-001 | 远小于 10ms |
| 失败恢复 | 通过 | EV-001 | 非法输入抛错且不破坏已有功能 |
| 输入校验 | 通过 | EV-001 | 非法输入被拒绝 |
| 插件边界 | 通过 | EV-001 | 职责清晰 |
| 可注入依赖 | 通过 | EV-001 | 纯函数 |
| 阶段结果 | 通过 | EV-001 | 错误含函数名与类型 |
| 运行时版本 | 通过 | EV-001 | 支持当前 Node 22 |
| 错误提示 | 通过 | EV-001 | 错误说明期望类型 |

## 5. 最终结论

PASS

## 6. 代码指纹

abc123

## 7. 计划 vs 实际执行

| TC | 计划 | 实际结果 | 证据ID | 升级ID |
|---|---|---|---|---|
| TC-001 | 通过 | 通过 | EV-001 | — |
| TC-002 | 通过 | 通过 | EV-001 | — |

## 8. 未覆盖/未自动化条目

无。

## 10. 进程清收与泄漏检查

| 资源类型 | 清理结果 | 无残留断言 | 证据/备注 |
|---|---|---|---|
| 子进程 | 已清理 | 无残留进程 | EV-001 |
| 端口 | 已释放 | 端口可重新绑定 | EV-001 |
| 临时文件 | 已删除 | 路径不存在 | EV-001 |

## 11. 异步生命周期与终态守卫

不适用：无连接/会话/异步生命周期。
`;

// ------------------------------------------------------------------------------------- AUD-09

test("AUD-09: simple-mode sensitive tokens include the merged design's FP names and file paths", () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "simple_design" });
  const design = SIMPLE_DESIGN.replace("| FP-001 | 功能点 |", "| FP-001 | 减法功能 |").replace(
    "`src/example.js`",
    "`src/subtract.js`",
  );
  writeFactSource(state, "design-simple.md", design);

  const tokens = sensitiveTokens(loadState(dir, state.id));
  assert.ok(tokens.includes("减法功能"), `FP name from §5.1 missing: ${tokens.join(" | ")}`);
  assert.ok(tokens.includes("src/subtract.js"), `file path from §5.3 missing: ${tokens.join(" | ")}`);

  // The sanitizer actually rejects a generic item that leaks them.
  const item = {
    genericTitle: "合并设计缺少可测试性检查",
    stage: "simple_design",
    category: "testability",
    genericPattern: "减法功能的设计没有说明依赖注入方式，导致确定性测试难以编写",
    rootCause: "合并设计模板缺少可测试性小节",
    recommendation: "在合并设计模板增加可测试性检查项与证据要求",
    target: "template",
    priority: "P1",
    maxSeverity: "major",
    occurrences: 1,
  };
  assert.ok(
    validateGenericItem(item, tokens).some((error) => error.includes("敏感词")),
    "a leaked FP name must be rejected",
  );

  // Standard mode keeps its old token sources (design-p1 names / design-p2 paths) unchanged.
  const standardDir = makeDir();
  const standard = save({ ...stateFor(standardDir), stage: "design_p1" });
  writeFactSource(
    standard,
    "design-p1.md",
    "# 第一阶段设计\n\n## 1. 功能点分解\n\n| ID | 名称 | 对应REQ |\n|---|---|---|\n| FP-001 | 减法能力 | REQ-001 |\n",
  );
  writeFactSource(
    standard,
    "design-p2.md",
    "# 第二阶段设计\n\n## 1. 模块与文件清单\n\n| ID | 路径 | 对应FP |\n|---|---|---|\n| MOD-001 | src/standard.js | FP-001 |\n",
  );
  const standardTokens = sensitiveTokens(loadState(standardDir, standard.id));
  assert.ok(standardTokens.includes("减法能力"));
  assert.ok(standardTokens.includes("src/standard.js"));
});

// ------------------------------------------------------------------------------------- AUD-10

test("AUD-10: the status banner points at pending reviewers during review stages", () => {
  // No submission yet: the reviewer has to work, the author must not be suggested.
  const dir = makeDir();
  const state = save({ ...stateFor(dir), stage: "clarification_review" });
  const clarification = "# 需求澄清\n\n## 1. 背景与目标\n\n测试。\n";
  writeFactSource(state, "clarification.md", clarification);
  const pendingStatus = service.statusText(loadState(dir, state.id));
  assert.match(roleLine(pendingStatus), /req-quality-reviewer（需求质量评审人）/);
  assert.ok(!roleLine(pendingStatus).includes("req-clarifier"), "the author is not next");
  assert.match(
    pendingStatus.split("## 下一步")[1],
    /req-quality-reviewer/,
    "the next step must name the pending reviewer",
  );

  // Two reviewers: both are listed when neither has submitted.
  const multiDir = makeDir();
  const multi = save({ ...stateFor(multiDir), stage: "design_p1_review" });
  writeFactSource(multi, "design-p1.md", "# 第一阶段设计\n\n内容。\n");
  const multiStatus = service.statusText(loadState(multiDir, multi.id));
  assert.match(roleLine(multiStatus), /req-clarifier（需求澄清人）/);
  assert.match(roleLine(multiStatus), /req-reviewer-p1（第一阶段需求设计评审人）/);
  assert.ok(!roleLine(multiStatus).includes("req-designer-p1"), "the designer is not next");

  // Approved but an open finding remains: the author must do the rework.
  const reworkDir = makeDir();
  const rework = save({ ...stateFor(reworkDir), stage: "clarification_review" });
  const reworkText = "# 需求澄清\n\n## 1. 背景与目标\n\n返工。\n";
  writeFactSource(rework, "clarification.md", reworkText);
  const hash = sha256(reworkText);
  const now = new Date().toISOString();
  rework.reviews.push({
    stage: "clarification_review",
    round: 1,
    artifactKind: "clarification",
    artifactHash: hash,
    requiredReviewers: ["req-quality-reviewer"],
    submissions: [
      {
        reviewer: "req-quality-reviewer",
        decision: "approved",
        summary: "已批准，但有一处需要返工。",
        submittedAt: now,
        artifactHash: hash,
        feasibilityConfirmed: true,
        findingIds: ["F-001"],
        checklist: [],
      },
    ],
    findings: [
      {
        id: "F-001",
        stage: "clarification_review",
        severity: "major",
        category: "completeness",
        location: "clarification.md#背景与目标",
        description: "背景缺少目标用户。",
        suggestion: "补充目标用户。",
        ownerRole: "req-clarifier",
        status: "open",
        artifactHashAtFinding: "stale",
        raisedBy: "req-quality-reviewer",
        raisedAt: now,
      },
    ],
    status: "approved",
    startedAt: now,
    updatedAt: now,
  });
  saveState(rework);
  const reworkStatus = service.statusText(loadState(reworkDir, rework.id));
  assert.match(roleLine(reworkStatus), /req-clarifier（需求澄清人）/);
  assert.ok(!roleLine(reworkStatus).includes("req-quality-reviewer"));

  // Fully approved with no open findings: nothing is "next" except the lead advancing.
  const doneDir = makeDir();
  const done = save({ ...stateFor(doneDir), stage: "clarification_review" });
  const doneText = "# 需求澄清\n\n## 1. 背景与目标\n\n通过。\n";
  writeFactSource(done, "clarification.md", doneText);
  const doneHash = sha256(doneText);
  done.reviews.push({
    stage: "clarification_review",
    round: 1,
    artifactKind: "clarification",
    artifactHash: doneHash,
    requiredReviewers: ["req-quality-reviewer"],
    submissions: [
      {
        reviewer: "req-quality-reviewer",
        decision: "approved",
        summary: "全部通过。",
        submittedAt: now,
        artifactHash: doneHash,
        feasibilityConfirmed: true,
        findingIds: [],
        checklist: [],
      },
    ],
    findings: [],
    status: "approved",
    startedAt: now,
    updatedAt: now,
  });
  saveState(done);
  const doneStatus = service.statusText(loadState(doneDir, done.id));
  assert.match(roleLine(doneStatus), /等待主控推进/);
  assert.match(doneStatus.split("## 下一步")[1], /req_advance/);

  // Non-review stages keep the exact previous author sentence.
  const devDir = makeDir();
  const dev = save({ ...stateFor(devDir), stage: "development" });
  assert.match(
    service.statusText(dev),
    /- 当前角色：req-developer（代码开发）[\s\S]*调用 req_brief 获取 req-developer 的角色简报；完成后由主控调用 req_advance。/,
  );
});

// ------------------------------------------------------------------------------------- AUD-12

test("AUD-12: a simple-mode change request points at the merged design and the simple review", async () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "simple_review" });
  const text = await service.changeAction(dir, lead, {
    requirementId: state.id,
    action: "open",
    description: "范围调整：补充负数示例。",
    impact: "scope",
  });
  assert.match(text, /设计人（req-designer-p2）更新简易设计/);
  assert.match(text, /简易评审（simple_review）后由主控关闭 CR/);
  assert.ok(!text.includes("澄清人更新澄清件"), "simple mode must not name the clarification hint");

  // Standard mode keeps the original sentence word for word.
  const standardDir = makeDir();
  const standard = save({ ...stateFor(standardDir), stage: "clarifying" });
  const standardText = await service.changeAction(standardDir, lead, {
    requirementId: standard.id,
    action: "open",
    description: "范围调整。",
    impact: "scope",
  });
  assert.ok(
    standardText.includes("下一步：澄清人更新澄清件，完成澄清评审后由主控关闭 CR。"),
    standardText,
  );
});

// ------------------------------------------------------------------------------------- AUD-13

test("AUD-13: submitting simple-design generates the traceability matrix from it", async () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "simple_design" });
  const submitted = await service.artifactAction(dir, designer, {
    requirementId: state.id,
    kind: "simple-design",
    content: SIMPLE_DESIGN,
  });
  assert.match(submitted, /已提交 simple-design/);

  const traceFile = path.join(persistenceDir(loadState(dir, state.id)), "traceability.md");
  assert.ok(existsSync(traceFile), "submitting simple-design must write traceability.md");
  const matrix = readFileSync(traceFile, "utf8");
  assert.match(matrix, /\| REQ-001 \| FP-001 \| TP-001 \| \(缺口\) \|/);
  assert.match(matrix, /\| REQ-001 \| FP-001 \| TP-002 \| \(缺口\) \|/);
  assert.match(matrix, /- REQ：1 \/ FP：1 \/ TP：2/);
  assert.match(matrix, /简易模式不产出 MOD\/WB/);
});

// ------------------------------------------------------------------------------------- AUD-14

test("AUD-14: out-of-order paging reports the smallest missing page and only claims completion when complete", async () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "simple_review" });
  writeFactSource(state, "requirement.md", `# 原始需求\n\n${"背景说明。".repeat(900)}\n`);
  writeFactSource(state, "design-simple.md", SIMPLE_DESIGN);

  // Read page 3 first: pages 1 and 2 are still missing, so the next page must be 1 (part 0).
  const third = await service.reviewInput(dir, quality, {
    requirementId: state.id,
    part: 2,
    pageChars: 2000,
  });
  const total = Number(/第 3\/(\d+) 页/.exec(third)[1]);
  assert.ok(total >= 3, `fixture must span at least three pages, got ${total}`);
  assert.match(third, /- 已取页：3$/m);
  assert.match(third, /- 继续取：req_review_input\(\{"part": 0\}\)/);
  assert.ok(!third.includes("材料已取完"), "two pages are still unread");

  const first = await service.reviewInput(dir, quality, {
    requirementId: state.id,
    part: 0,
    pageChars: 2000,
  });
  assert.match(first, /- 继续取：req_review_input\(\{"part": 1\}\)/);
  assert.ok(!first.includes("材料已取完"));

  const second = await service.reviewInput(dir, quality, {
    requirementId: state.id,
    part: 1,
    pageChars: 2000,
  });
  if (total === 3) {
    assert.match(second, /- 材料已取完，可以开始评审/);
  } else {
    // Pages 1, 2 and 3 were read; page 4 is the next gap (not page 3, which is already read).
    assert.match(second, /- 继续取：req_review_input\(\{"part": 3\}\)/);
    assert.ok(!second.includes("材料已取完"));
  }

  let last = second;
  for (let part = 2; part < total; part += 1) {
    last = await service.reviewInput(dir, quality, {
      requirementId: state.id,
      part,
      pageChars: 2000,
    });
  }
  assert.match(last, /- 材料已取完，可以开始评审/);
  assert.match(last, new RegExp(`已取页：${Array.from({ length: total }, (_, index) => index + 1).join("、")}`));
});

// ------------------------------------------------------------------------------------- AUD-15

test("AUD-15: qa.md is only listed in review material when it exists", () => {
  // Standard clarification review without a Q&A record.
  const dir = makeDir();
  const state = save({ ...stateFor(dir), stage: "clarification_review" });
  writeFactSource(state, "requirement.md", "# 原始需求\n\n测试。\n");
  writeFactSource(
    state,
    "clarification.md",
    "# 需求澄清\n\n## 1. 背景与目标\n\n测试。\n",
  );
  writeFactSource(state, "feasibility.md", "# 可行性评估\n\n## 1. 结论\n\n可行。\n");
  const material = service.buildReviewMaterial(
    loadState(dir, state.id),
    "clarification_review",
    "req-quality-reviewer",
  );
  assert.match(material.text, /- 材料清单：原始需求、（无澄清问答）、澄清件、可行性评估/);
  assert.deepEqual(material.sources, [
    "state.json",
    "requirement.md",
    "clarification.md",
    "feasibility.md",
    "docs/<需求ID>/",
  ]);
  assert.ok(!material.text.includes("qa.md：未归档"), "a non-existent qa.md must not be reported");
  assert.ok(!material.sources.includes("qa.md"));

  // Simple mode: the merged design review has no Q&A record either.
  const simpleDir = makeDir();
  const simple = save({ ...stateFor(simpleDir), mode: "simple", stage: "simple_review" });
  writeFactSource(simple, "requirement.md", "# 原始需求\n\n测试。\n");
  writeFactSource(simple, "design-simple.md", SIMPLE_DESIGN);
  const simpleMaterial = service.buildReviewMaterial(
    loadState(simpleDir, simple.id),
    "simple_review",
    "req-quality-reviewer",
  );
  assert.match(simpleMaterial.text, /- 材料清单：原始需求、（无澄清问答）、简易设计/);
  assert.ok(!simpleMaterial.text.includes("qa.md：未归档"));
  assert.ok(!simpleMaterial.sources.includes("qa.md"));

  // When the record exists, the old header and source list are restored exactly.
  const qaDir = makeDir();
  const qaState = save({ ...stateFor(qaDir), stage: "clarification_review" });
  writeFactSource(qaState, "requirement.md", "# 原始需求\n\n测试。\n");
  writeFactSource(qaState, "qa.md", "# 澄清问答\n\n| ID | 问题 |\n|---|---|\n| Q-001 | 输入？ |\n");
  writeFactSource(qaState, "clarification.md", "# 需求澄清\n\n## 1. 背景与目标\n\n测试。\n");
  writeFactSource(qaState, "feasibility.md", "# 可行性评估\n\n## 1. 结论\n\n可行。\n");
  const qaMaterial = service.buildReviewMaterial(
    loadState(qaDir, qaState.id),
    "clarification_review",
    "req-quality-reviewer",
  );
  assert.match(qaMaterial.text, /- 材料清单：原始需求、澄清问答、澄清件、可行性评估/);
  assert.ok(qaMaterial.sources.includes("qa.md"));
});

// ------------------------------------------------------------------------------------- AUD-16

test("AUD-16: validation registries follow executionMode, never file presence", () => {
  // Standard mode with its own deliverables missing but a stray simple-design on disk: it must fail
  // loudly instead of validating against the merged design.
  const dir = makeDir();
  const state = save({ ...stateFor(dir), stage: "test_design" });
  writeFactSource(state, "design-simple.md", SIMPLE_DESIGN);
  const plan = validateArtifact("test-plan", SIMPLE_PLAN, state);
  assert.ok(
    plan.errors.some((error) => error.includes("缺少标准交付件")),
    `standard mode must name the missing standard artifact: ${plan.errors.join(" | ")}`,
  );
  assert.ok(
    plan.errors.some((error) => error.includes("引用了不存在的测试点 TP-001")),
    "the merged design must not feed the standard registry",
  );
  const report = validateArtifact("test-report", TEST_REPORT, state);
  assert.ok(
    report.errors.some((error) => error.includes("缺少标准交付件")),
    `standard test-report must fail too: ${report.errors.join(" | ")}`,
  );

  // The traceability matrix also follows the mode: no REQ/FP rows from the stray merged design.
  const matrix = service.traceabilityMarkdown(loadState(dir, state.id));
  assert.ok(!matrix.includes("| REQ-001 | FP-001 |"), "simple-design rows must not leak");
  assert.match(matrix, /- REQ：0 \/ FP：0 \/ TP：0 \/ NFR：0/);

  // Simple mode still takes the merged design as the registry.
  const simpleDir = makeDir();
  const simple = save({ ...stateFor(simpleDir), mode: "simple", stage: "test_design" });
  writeFactSource(simple, "design-simple.md", SIMPLE_DESIGN);
  writeFactSource(simple, "test-plan.md", SIMPLE_PLAN);
  assert.deepEqual(validateArtifact("test-plan", SIMPLE_PLAN, simple).errors, []);
  assert.ok(
    validateArtifact("test-report", TEST_REPORT, simple).errors.length === 0,
    "the simple-mode test report is checked against the merged design",
  );

  // Simple mode without the merged design names the missing simple artifact.
  const emptySimpleDir = makeDir();
  const emptySimple = save({ ...stateFor(emptySimpleDir), mode: "simple", stage: "test_design" });
  assert.ok(
    validateArtifact("test-plan", SIMPLE_PLAN, emptySimple).errors.some((error) =>
      error.includes("缺少简易设计交付件"),
    ),
  );
});

// ------------------------------------------------------------------------------------- AUD-17

test("AUD-17: simple-mode stages accept clarification questions and answers", async () => {
  const dir = makeDir();
  const state = save({ ...stateFor(dir), mode: "simple", stage: "simple_design" });

  const added = await service.questionAction(dir, clarifier, {
    requirementId: state.id,
    action: "add",
    questions: [{ text: "输入是否允许负数？", why: "决定边界用例", blocking: true }],
  });
  assert.match(added, /已添加 1 个澄清问题/);
  let current = loadState(dir, state.id);
  assert.equal(current.questions.length, 1);
  assert.equal(current.blockedOn, "human_question");
  const qaFile = path.join(persistenceDir(current), "qa.md");
  assert.ok(existsSync(qaFile), "the answer channel must persist to qa.md");
  assert.match(readFileSync(qaFile, "utf8"), /输入是否允许负数/);

  // Roles are still enforced.
  await assert.rejects(
    () =>
      service.questionAction(dir, lead, {
        requirementId: state.id,
        action: "add",
        questions: [{ text: "主控不能提问。", blocking: true }],
      }),
    /只允许：req-clarifier/,
  );

  const answered = await service.questionAction(dir, lead, {
    requirementId: state.id,
    action: "answer",
    answers: [{ questionId: "Q-001", answer: "允许负数；-3 - 2 = -5。" }],
  });
  assert.match(answered, /已记录 1 条回答/);
  assert.match(answered, /简易设计/);
  current = loadState(dir, state.id);
  assert.equal(current.questions[0].status, "answered");
  assert.equal(current.blockedOn, null);
  assert.match(readFileSync(qaFile, "utf8"), /允许负数/);

  // Answers are also accepted in simple_review; a new question is not.
  await service.questionAction(dir, clarifier, {
    requirementId: state.id,
    action: "add",
    questions: [{ text: "负数结果是否格式化？", why: "决定输出", blocking: true }],
  });
  current = loadState(dir, state.id);
  current.stage = "simple_review";
  saveState(current);
  const reviewedAnswer = await service.questionAction(dir, lead, {
    requirementId: state.id,
    action: "answer",
    answers: [{ questionId: "Q-002", answer: "不格式化，直接返回数值。" }],
  });
  assert.match(reviewedAnswer, /已记录 1 条回答/);
  // Simple-mode review stages also accept supplementary questions (designer-p2/lead/clarifier).
  const lateAdded = await service.questionAction(dir, clarifier, {
    requirementId: state.id,
    action: "add",
    questions: [{ text: "评审阶段补充问题：是否需要尾随换行？", blocking: true }],
  });
  assert.match(lateAdded, /已添加 1 个澄清问题/);
  await assert.rejects(
    () =>
      service.questionAction(dir, qualifier(), {
        requirementId: state.id,
        action: "answer",
        answers: [{ questionId: "Q-002", answer: "越权回答。" }],
      }),
    /只允许：req-lead/,
  );

  // Clarifying behaviour is unchanged: same channel, same next-step hint.
  const clarifyingDir = makeDir();
  const clarifying = save({ ...stateFor(clarifyingDir), stage: "clarifying" });
  await service.questionAction(clarifyingDir, clarifier, {
    requirementId: clarifying.id,
    action: "add",
    questions: [{ text: "目标用户是谁？", blocking: true }],
  });
  const clarifyingAnswer = await service.questionAction(clarifyingDir, lead, {
    requirementId: clarifying.id,
    action: "answer",
    answers: [{ questionId: "Q-001", answer: "调用方开发者。" }],
  });
  assert.match(clarifyingAnswer, /调用 req_scope_confirm/);
});

function qualifier() {
  return { agent: "req-quality-reviewer", sessionID: "ses_minor_quality_2" };
}
