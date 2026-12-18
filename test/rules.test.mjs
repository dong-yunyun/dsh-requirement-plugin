import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  validateAgentsGuide,
  validateArtifact,
  validateClarification,
  validateP1,
  validateP2,
  validateSimpleDesign,
} from "../lib/validation.js";
import {
  loadIndex,
  sensitiveTokens,
  submitImprovements,
  triageImprovement,
  validateGenericItem,
} from "../lib/improvements.js";
import { AGENTS_MARKER, TEMPLATES } from "../lib/constants.js";
import { buildReviewMaterial } from "../lib/service/review-input.js";
import { canAdvance, nextStage, nfrIndicatorsFor } from "../lib/gates.js";
import { redactSecrets } from "../lib/docsync.js";
import { defectRegressionBlocker } from "../lib/service/dev.js";
import { sha256 } from "../lib/util.js";
import { buildToolchainFixture } from "./fixtures.mjs";

/** The guide body is opaque to the gate: it only compares the artifact with the repository copy. */
const AGENTS_GUIDE_BODY = `# AGENTS.md

## 1. 项目概览

用于门禁测试的最小说明。

## 2. 构建与测试

- 构建：node --check index.js
- 测试：npm test
`;

function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-rules-"));
}

/** Write the agents-guide artifact into the fact-source directory of `state`. */
function writeAgentsGuideArtifact(state, content) {
  const dir = path.join(state.controlDir, ".requirements", state.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "agents-guide.md"), content, "utf8");
}

/** A development-stage state whose only interesting input is the guide pair. */
function developmentState() {
  const dir = makeDir();
  const codeDir = path.join(dir, "repo");
  mkdirSync(codeDir, { recursive: true });
  const state = stateFor(dir);
  state.codeDir = codeDir;
  state.stage = "development";
  state.developmentStartedAt = new Date().toISOString();
  state.baseCommit = "0000000";
  writeAgentsGuideArtifact(state, AGENTS_GUIDE_BODY);
  return state;
}

function stateFor(dir) {
  return {
    schemaVersion: 1,
    id: "REQ-20261104-001",
    title: "增加减法函数",
    description: "增加减法函数",
    type: "normal",
    proposer: "tester",
    controlDir: dir,
    codeDir: path.join(dir, "project-name"),
    branch: "req/REQ-20261104-001",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: 0,
    stage: "ga_analysis",
    status: "active",
    blockedOn: null,
    scope: { frozen: true, baselineRequirementIds: ["REQ-001"] },
    feasibility: { conditions: [], confirmedByReviewer: true },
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

const validItem = {
  genericTitle: "详细设计可测试性检查缺失",
  stage: "design_p2",
  category: "testability",
  genericPattern:
    "详细设计未定义可注入的时钟或外部依赖，导致超时与重试场景无法进行确定性测试",
  rootCause: "详细设计模板与评审清单缺少可测试性检查项",
  recommendation: "在详细设计模板增加可测试性章节，并在评审清单增加对应检查项",
  target: "template+rubric",
  priority: "P1",
  maxSeverity: "major",
  occurrences: 1,
};

test("clarification rejects tech stack and ambiguous wording", () => {
  const markdown = `# 需求澄清：测试

## 1. 背景与目标

测试。

## 2. 功能需求

| ID | 功能描述 | 验收标准 | 优先级 |
|---|---|---|---|
| REQ-001 | 使用 React 实现页面 | 待定 | P0 |

## 3. 范围内

- REQ-001

## 4. 范围外（明确不做）

- 无

## 5. 假设与依赖

- 无

## 6. 非功能指标

无

## 7. 范围冻结声明

冻结。
`;
  const result = validateClarification(markdown);
  assert.ok(result.errors.some((item) => item.includes("技术栈")));
  assert.ok(result.errors.some((item) => item.includes("待定")));
  assert.ok(result.errors.some((item) => item.includes("范围外")));
});

test("generic improvement sanitizer rejects project identifiers", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-rules-"));
  const state = stateFor(dir);
  const tokens = sensitiveTokens(state);
  assert.ok(tokens.includes("增加减法函数"));

  const withId = { ...validItem, genericPattern: "REQ-001 的设计缺少可测试性检查" };
  assert.ok(validateGenericItem(withId, tokens).some((item) => item.includes("ID")));

  const withTitle = {
    ...validItem,
    genericPattern: "增加减法函数时详细设计缺少可测试性检查",
  };
  assert.ok(
    validateGenericItem(withTitle, tokens).some((item) => item.includes("敏感词")),
  );

  const valid = validateGenericItem(validItem, tokens);
  assert.deepEqual(valid, []);
});

test("accepts the security improvement category", () => {
  const securityItem = { ...validItem, category: "security", genericTitle: "表达式级静态约束缺失" };
  assert.deepEqual(validateGenericItem(securityItem, []), []);
});

test("improvements deduplicate, count, and reopen done items", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-rules-"));
  process.env.REQ_IMPROVEMENTS_DIR = path.join(dir, "improvements");
  const state = stateFor(dir);

  const first = submitImprovements(state, [validItem]);
  assert.equal(first.failures.length, 0);
  assert.equal(first.accepted.length, 1);
  const id = first.accepted[0].id;
  assert.match(id, /^IMP-\d{4}$/);

  const second = submitImprovements(state, [validItem]);
  assert.equal(second.accepted[0].id, id);
  assert.equal(second.accepted[0].occurrences, 2);
  assert.equal(second.accepted[0].sourceCount, 1, "the same requirement does not inflate sourceCount");
  assert.deepEqual(second.accepted[0].sourceIds, [state.id]);

  triageImprovement(id, "done");
  const third = submitImprovements(state, [validItem]);
  assert.equal(third.accepted[0].status, "proposed");
  assert.equal(third.accepted[0].regressionOf, id);
  assert.equal(third.accepted[0].occurrences, 3);

  const index = loadIndex(path.join(dir, "improvements"));
  assert.equal(index.items.length, 1);
  const markdown = readFileSync(path.join(dir, "improvements", "IMPROVEMENTS.md"), "utf8");
  assert.match(markdown, /IMP-0001/);
  assert.doesNotMatch(markdown, /REQ-20261104-001/);
});

test("sourceCount counts distinct source requirements, not repeated merges", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-rules-"));
  process.env.REQ_IMPROVEMENTS_DIR = path.join(dir, "improvements");
  const state = stateFor(dir);
  const other = { ...state, id: "REQ-20261104-002" };

  const first = submitImprovements(state, [validItem]);
  assert.equal(first.failures.length, 0);
  assert.equal(first.accepted[0].sourceCount, 1);
  const again = submitImprovements(state, [validItem]);
  assert.equal(again.accepted[0].sourceCount, 1);
  const second = submitImprovements(other, [validItem]);
  assert.equal(second.accepted[0].sourceCount, 2);
  assert.deepEqual(second.accepted[0].sourceIds, [state.id, other.id]);
  const repeated = submitImprovements(other, [validItem]);
  assert.equal(repeated.accepted[0].sourceCount, 2, "second requirement merging again stays at 2");
  assert.equal(repeated.accepted[0].occurrences, 4);
});

test("improvement submission is all-or-nothing", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-rules-"));
  process.env.REQ_IMPROVEMENTS_DIR = path.join(dir, "improvements");
  const state = stateFor(dir);
  const bad = { ...validItem, genericPattern: "REQ-001 的设计缺少可测试性检查" };
  const result = submitImprovements(state, [validItem, bad]);
  assert.equal(result.accepted.length, 0);
  assert.equal(result.failures.length, 1);
  const index = loadIndex(path.join(dir, "improvements"));
  assert.equal(index.items.length, 0);
});

test("mergeInto merges into an existing item instead of creating a new id", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-rules-"));
  process.env.REQ_IMPROVEMENTS_DIR = path.join(dir, "improvements");
  const state = stateFor(dir);
  const first = submitImprovements(state, [validItem]);
  assert.equal(first.failures.length, 0);
  const id = first.accepted[0].id;

  const differentWording = {
    ...validItem,
    genericTitle: "标题与措辞完全不同的同类问题",
    genericPattern: "完全不同的措辞描述同一种可测试性缺口，没有提及时钟依赖",
    stage: "code_review",
    category: "other",
    target: "gate",
    occurrences: 2,
    mergeInto: id,
  };
  const second = submitImprovements(state, [differentWording]);
  assert.equal(second.failures.length, 0);
  assert.equal(second.accepted.length, 1);
  assert.equal(second.accepted[0].id, id);
  assert.equal(second.accepted[0].occurrences, 3);
  assert.equal(second.accepted[0].sourceCount, 1, "same requirement merging twice is one source");
  assert.match(second.accepted[0].notes, /再次出现/);

  const index = loadIndex(path.join(dir, "improvements"));
  assert.equal(index.items.length, 1);
  assert.equal(index.items[0].id, id);
});

test("mergeInto pointing at a missing id fails the whole batch before any write", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-rules-"));
  process.env.REQ_IMPROVEMENTS_DIR = path.join(dir, "improvements");
  const state = stateFor(dir);
  const result = submitImprovements(state, [
    validItem,
    { ...validItem, genericTitle: "另一条", mergeInto: "IMP-9999" },
  ]);
  assert.equal(result.accepted.length, 0);
  assert.equal(result.failures.length, 1);
  assert.ok(
    result.failures[0].errors.some((item) => item.includes("mergeInto 指向不存在的改进项：IMP-9999")),
  );
  const index = loadIndex(path.join(dir, "improvements"));
  assert.equal(index.items.length, 0);
});

test("GA analysis material lists existing improvements and hashes the full text", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-rules-"));
  process.env.REQ_IMPROVEMENTS_DIR = path.join(dir, "improvements");
  const state = stateFor(dir);
  const first = submitImprovements(state, [validItem]);
  assert.equal(first.failures.length, 0);
  const id = first.accepted[0].id;

  const material = buildReviewMaterial(state, "ga_analysis", "req-improvement-analyst");
  assert.match(material.text, /已有通用改进项（提交前请对照，避免重复）/);
  assert.ok(material.text.includes(id));
  assert.ok(material.text.includes(validItem.genericTitle));
  assert.match(material.text, /mergeInto/);
  assert.equal(material.reviewHash, sha256(material.text));
});

test("clarification requires a functional prototype and a broad NFR table", () => {
  const markdown = `# 需求澄清：测试

## 1. 背景与目标
测试。

## 2. 功能需求
| ID | 功能描述 | 验收标准 | 优先级 |
|---|---|---|---|
| REQ-001 | 测试功能 | 可判定 | P0 |

## 3. 范围内
- REQ-001

## 4. 范围外（明确不做）
- 不做其他功能

## 5. 假设与依赖
- 无

## 6. 非功能指标
| 类别 | 指标 | 目标值 | 测量方法 | 适用性/理由 | 优先级 |
|---|---|---|---|---|---|
| 性能/容量 | 响应时间 | 1s | 计时 | 适用：测试 | P1 |

## 7. 范围冻结声明
冻结。
`;
  const result = validateClarification(markdown);
  assert.ok(result.errors.some((item) => item.includes("功能原型")));
  assert.ok(result.errors.some((item) => item.includes("NFR 分析表至少需要 8 行")));
});

test("P1 requires DFX and flow/state sections", () => {
  const result = validateP1("# 第一阶段需求设计\n", "");
  assert.ok(result.errors.some((item) => item.includes("DFX 设计")));
  assert.ok(result.errors.some((item) => item.includes("流程与状态设计")));
});

test("P1 requires original flow reuse and transformation analysis", () => {
  const result = validateP1("# 第一阶段需求设计\n", "");
  assert.ok(result.errors.some((item) => item.includes("原流程复用与改造分析")));
});

test("P2 requires original flow transformation design", () => {
  const result = validateP2("# 第二阶段需求设计\n", "# 第一阶段需求设计\n", "");
  assert.ok(result.errors.some((item) => item.includes("原流程改造设计")));
});

test("AGENTS guide requires concrete project sections", () => {
  const result = validateAgentsGuide("# AGENTS.md\n");
  assert.ok(result.errors.some((item) => item.includes("项目概览")));
  assert.ok(result.errors.some((item) => item.includes("架构与插件契约")));
  assert.ok(result.errors.some((item) => item.includes("构建与测试")));
});

test("AGENTS guide accepts a complete project guide", () => {
  const guide = `# AGENTS.md

## 1. 项目概览

这是一个用于代码生成的最小项目，运行时为 Node 20+，入口为 index.js，主要能力是导出纯函数并提供测试。

## 2. 架构与插件契约

核心模块为 index.js；插件契约包括 id、hooks、order、dependencies、setup/teardown。扩展能力必须通过插件或模块导出接入，不修改无关模块。

## 3. 目录与入口

- index.js：模块入口
- test/：测试目录
- package.json：构建与测试命令

## 4. 构建与测试

- 构建：npm run build
- 测试：npm test
- 回归：先运行 npm test，再检查 test/ 下新增用例。

## 5. 编码约束

必须保持纯函数、无副作用；禁止修改无关模块；错误必须显式抛出；不要引入第三方依赖。

## 6. 扩展点与常见修改路径

新增函数时修改 index.js 并在 test/ 增加测试；复用现有导出方式；修改流程时同步更新调用方与回归测试。

## 7. 构建与工具链约定

${buildToolchainFixture("## 7. 构建与工具链约定").replace(/^## 7\. 构建与工具链约定\n\n/, "")}
`;
  const result = validateAgentsGuide(guide);
  assert.deepEqual(result.errors, []);
});

test("P2 requires detailed flow and state refinement sections", () => {
  const result = validateP2("# 第二阶段需求设计\n", "# 第一阶段需求设计\n", "");
  assert.ok(result.errors.some((item) => item.includes("详细流程设计")));
  assert.ok(result.errors.some((item) => item.includes("状态转移细化")));
});

test("development gate blocks a repository AGENTS.md that differs from the guide artifact", () => {
  const state = developmentState();
  writeFileSync(
    path.join(state.codeDir, "AGENTS.md"),
    `${AGENTS_GUIDE_BODY}\n## 9. 本地私自新增\n\n未同步回交付件。\n`,
    "utf8",
  );

  const check = canAdvance(state);
  assert.ok(
    check.blockers.some((item) => item.includes("AGENTS.md 与 agents-guide 交付件不一致")),
    `expected a mismatch blocker, got: ${check.blockers.join(" | ")}`,
  );
});

test("development gate accepts a repository AGENTS.md that matches the artifact", () => {
  const state = developmentState();
  // The plugin appends its marker to the generated file; the comparison ignores that line.
  writeFileSync(
    path.join(state.codeDir, "AGENTS.md"),
    `${AGENTS_GUIDE_BODY.replace(/\s+$/, "")}\n\n${AGENTS_MARKER}\n`,
    "utf8",
  );

  const check = canAdvance(state);
  assert.ok(
    check.blockers.every((item) => !item.includes("AGENTS.md")),
    `no AGENTS.md blocker expected, got: ${check.blockers.join(" | ")}`,
  );
});

test("development gate reports a missing repository AGENTS.md", () => {
  const state = developmentState();
  const check = canAdvance(state);
  assert.ok(
    check.blockers.some((item) => item.includes("代码目录根缺少 AGENTS.md")),
    `expected a missing-file blocker, got: ${check.blockers.join(" | ")}`,
  );
});

test("testing gate also blocks a repository AGENTS.md that no longer matches", () => {
  const state = developmentState();
  state.stage = "testing";
  state.artifacts["test-report"] = {
    kind: "test-report",
    path: path.join(state.controlDir, ".requirements", state.id, "test-report.md"),
    sha256: "0",
    submittedAt: new Date().toISOString(),
    submittedBy: "req-tester",
    version: 1,
  };
  writeFileSync(path.join(state.codeDir, "AGENTS.md"), "# AGENTS.md\n\n与交付件不一致。\n", "utf8");

  const check = canAdvance(state);
  assert.ok(
    check.blockers.some((item) => item.includes("AGENTS.md 与 agents-guide 交付件不一致")),
    `expected the testing gate to compare the guide, got: ${check.blockers.join(" | ")}`,
  );
});

test("redactSecrets masks complete sk- tokens but leaves short fragments alone", () => {
  const key = `sk-${"0123456789abcdef".repeat(2)}`; // sk- + 32 key characters
  assert.equal(redactSecrets(`api-key为：${key} 结束`), "api-key为：sk-**** 结束");
  assert.equal(redactSecrets("前缀 sk-abc 不是密钥"), "前缀 sk-abc 不是密钥");
  assert.equal(redactSecrets(`已脱敏 sk-**** 保持`), "已脱敏 sk-**** 保持");
  assert.equal(redactSecrets(`两次都脱敏 ${key} / ${key}`), "两次都脱敏 sk-**** / sk-****");
  assert.doesNotMatch(redactSecrets(`x ${key} y`), new RegExp(key));
});

/** Replace one `## n.` chapter of the merged design template with `replacement`. */
function replaceChapter(markdown, number, replacement) {
  const lines = markdown.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`## ${number}.`));
  assert.ok(start >= 0, `template chapter ${number} not found`);
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^## \d+\./.test(lines[index])) {
      end = index;
      break;
    }
  }
  return [...lines.slice(0, start), ...replacement.split("\n"), "", ...lines.slice(end)].join("\n");
}

test("the lightweight simple design template validates and requires every chapter", () => {
  const template = TEMPLATES["simple-design"];
  assert.deepEqual(validateSimpleDesign(template).errors, []);
  assert.equal(
    validateArtifact("simple-design", template, { controlDir: makeDir(), id: "REQ-20261201-001" }).errors.length,
    0,
  );
  // The lightweight template stays short: the merged design is not a full standard-mode design.
  assert.ok(template.split("\n").length <= 240, `template must stay lightweight (${template.split("\n").length} lines)`);

  const noNfr = replaceChapter(template, 6, "");
  assert.ok(
    validateSimpleDesign(noNfr).errors.some((item) => item.includes("NFR 与设计响应")),
    "a missing NFR chapter must be rejected",
  );

  const emptyScope = replaceChapter(template, 3, "## 3. 范围外（明确不做）\n\n- 无");
  assert.ok(validateSimpleDesign(emptyScope).errors.some((item) => item.includes("范围外")));

  const shortNfr = replaceChapter(
    template,
    6,
    [
      "## 6. NFR 与设计响应",
      "",
      "| 类别 | 指标 | 目标值 | 测量方法 | 设计措施 |",
      "|---|---|---|---|---|",
      "| 性能/容量 | 响应时间 | 1s | 计时 | 纯计算 |",
    ].join("\n"),
  );
  assert.ok(
    validateSimpleDesign(shortNfr).errors.some((item) => item.includes("至少需要 4 行")),
    "an NFR table with fewer than four rows must be rejected",
  );

  const noReqTable = replaceChapter(template, 2, "## 2. 功能需求\n\n（缺少表格）");
  assert.ok(
    validateSimpleDesign(noReqTable).errors.some(
      (item) => item.includes("缺少 Markdown 表格") || item.includes("至少需要一条功能需求"),
    ),
    "a missing REQ table must be rejected",
  );

  const noTrace = replaceChapter(template, 8, "## 8. 追踪与冻结声明\n\n- 只有 REQ-001，没有映射。");
  assert.ok(
    validateSimpleDesign(noTrace).errors.some((item) => item.includes("必须包含 REQ→FP→TP")),
    "a traceability gap must be rejected",
  );
  assert.ok(
    validateSimpleDesign(noTrace).errors.some((item) => item.includes("冻结声明")),
    "a missing freeze declaration must be rejected",
  );
});

test("simple mode changes the stage machine", () => {
  const state = stateFor(makeDir());
  state.stage = "clarifying";
  state.mode = "simple";
  assert.equal(nextStage(state), "simple_design");
  state.stage = "simple_review";
  assert.equal(nextStage(state), "development");
  state.mode = undefined;
  state.stage = "clarifying";
  assert.equal(nextStage(state), "clarification_review");
});

test("simple_review gate requires the merged design, an approved review and feasibility confirmation", () => {
  const state = stateFor(makeDir());
  state.mode = "simple";
  state.stage = "simple_review";
  state.scope = { frozen: false, baselineRequirementIds: [] };
  state.feasibility = { conditions: [], confirmedByReviewer: false };
  const design = TEMPLATES["simple-design"];
  const requirementDir = path.join(state.controlDir, ".requirements", state.id);
  mkdirSync(requirementDir, { recursive: true });
  writeFileSync(path.join(requirementDir, "design-simple.md"), design, "utf8");
  const artifactHash = sha256(design);
  const now = new Date().toISOString();
  // Simple-mode gates also require the artifact to be registered: a file that was never submitted
  // (or was invalidated by a change request) must not pass the gate. Register it like the plugin does.
  state.artifacts["simple-design"] = {
    kind: "simple-design",
    path: path.join(requirementDir, "design-simple.md"),
    sha256: artifactHash,
    submittedAt: now,
    submittedBy: "req-designer-p2",
    version: 1,
  };

  // No review yet, and the scope is not frozen: only the review is missing.
  let check = canAdvance(state);
  assert.ok(check.blockers.some((item) => item.includes("尚未提交 simple_review 评审")));
  assert.equal(
    check.blockers.some((item) => item.includes("范围尚未") || item.includes("冻结")),
    false,
    "simple_review must not require a scope freeze",
  );

  state.reviews = [
    {
      stage: "simple_review",
      round: 1,
      artifactKind: "simple-design",
      artifactHash,
      requiredReviewers: ["req-quality-reviewer"],
      submissions: [
        {
          reviewer: "req-quality-reviewer",
          decision: "approved",
          summary: "统一评审通过",
          submittedAt: now,
          artifactHash,
          feasibilityConfirmed: false,
          findingIds: [],
          checklist: [],
        },
      ],
      findings: [],
      status: "approved",
      startedAt: now,
      updatedAt: now,
    },
  ];
  check = canAdvance(state);
  assert.ok(
    check.blockers.some((item) => item.includes("尚未确认可行性")),
    `expected a feasibility blocker, got: ${check.blockers.join(" | ")}`,
  );

  state.reviews[0].submissions[0].feasibilityConfirmed = true;
  check = canAdvance(state);
  assert.equal(check.blockers.length, 0, `expected the gate to pass: ${check.blockers.join(" | ")}`);
});

test("testing gate reads NFR indicators from the merged simple design", () => {
  const dir = makeDir();
  const simple = stateFor(dir);
  simple.mode = "simple";
  const requirementDir = path.join(dir, ".requirements", simple.id);
  mkdirSync(requirementDir, { recursive: true });
  writeFileSync(path.join(requirementDir, "design-simple.md"), TEMPLATES["simple-design"], "utf8");
  const indicators = nfrIndicatorsFor(simple);
  assert.ok(indicators.length >= 4, `expected merged-design indicators, got: ${indicators.join(",")}`);
  assert.ok(indicators.includes("响应时间"));

  // Standard mode never reads the merged design, even if such a file exists.
  const standard = stateFor(makeDir());
  const standardDir = path.join(standard.controlDir, ".requirements", standard.id);
  mkdirSync(standardDir, { recursive: true });
  writeFileSync(path.join(standardDir, "design-simple.md"), TEMPLATES["simple-design"], "utf8");
  assert.deepEqual(nfrIndicatorsFor(standard), [], "standard mode reads the clarification artifact");
});

test("an unknown NFR category lists the allowed catalogue", () => {
  const clarification = `# 需求澄清：测试

## 1. 背景与目标
测试。

## 2. 功能需求
| ID | 功能描述 | 验收标准 | 优先级 |
|---|---|---|---|
| REQ-001 | 测试功能 | 可判定 | P0 |

## 3. 范围内
- REQ-001

## 4. 范围外（明确不做）
- 不做其他

## 5. 假设与依赖
- 无

## 6. 功能原型
入口与角色：调用方导入函数。
步骤：1. 输入；2. 返回。
输入：5、3。
输出：2。

## 7. 非功能指标
| 类别 | 指标 | 目标值 | 测量方法 | 适用性/理由 | 优先级 |
|---|---|---|---|---|---|
| 性能 | 响应时间 | 1s | 计时 | 适用：测试 | P1 |

## 8. 范围冻结声明
冻结。
`;
  const clarificationError = validateClarification(clarification).errors.find((item) =>
    item.includes("NFR 类别"),
  );
  assert.ok(clarificationError, "expected a clarification NFR category error");
  assert.match(clarificationError, /允许的类别/);
  assert.ok(clarificationError.includes("性能/容量"));
  assert.ok(clarificationError.includes("运维/可操作性"));

  const design = replaceChapter(
    TEMPLATES["simple-design"],
    6,
    [
      "## 6. NFR 与设计响应",
      "",
      "| 类别 | 指标 | 目标值 | 测量方法 | 设计措施 |",
      "|---|---|---|---|---|",
      "| 性能 | 响应时间 | 1s | 计时 | 纯计算 |",
      "| 性能 | 失败恢复 | 不破坏状态 | 异常用例 | 校验前置 |",
      "| 性能 | 输入校验 | 拒绝非法 | 负面用例 | 前置校验 |",
      "| 性能 | 模块边界 | 职责清晰 | 代码评审 | 拆分 |",
    ].join("\n"),
  );
  const designError = validateSimpleDesign(design).errors.find((item) => item.includes("NFR 类别"));
  assert.ok(designError, "expected a simple-design NFR category error");
  assert.match(designError, /允许的类别/);
  assert.ok(designError.includes("性能/容量"));
  assert.ok(designError.includes("运维/可操作性"));
});

test("defect verify requires regression evidence taken after the fix", () => {
  const defect = { id: "BUG-001", fixedAt: "2026-12-01T10:00:00.000Z" };
  const current = "fp-current";
  const base = "base-commit";

  assert.match(
    defectRegressionBlocker(defect, undefined, current, base),
    /必须先运行回归/,
  );
  assert.match(
    defectRegressionBlocker(defect, undefined, current, undefined),
    /缺少 base commit/,
  );
  assert.match(
    defectRegressionBlocker(
      defect,
      { id: "EV-001", kind: "functional", exitCode: 1, fingerprint: current, at: "2026-12-01T10:01:00.000Z" },
      current,
      base,
    ),
    /退出码为 1/,
  );
  assert.match(
    defectRegressionBlocker(
      defect,
      { id: "EV-002", kind: "functional", exitCode: 0, fingerprint: "stale-fp", at: "2026-12-01T10:01:00.000Z" },
      current,
      base,
    ),
    /不是针对当前代码/,
  );
  assert.match(
    defectRegressionBlocker(
      defect,
      { id: "EV-003", kind: "functional", exitCode: 0, fingerprint: current, at: "2026-12-01T09:59:00.000Z" },
      current,
      base,
    ),
    /早于缺陷修复时间/,
  );
  assert.equal(
    defectRegressionBlocker(
      defect,
      { id: "EV-004", kind: "functional", exitCode: 0, fingerprint: current, at: "2026-12-01T10:01:00.000Z" },
      current,
      base,
    ),
    undefined,
  );
});
