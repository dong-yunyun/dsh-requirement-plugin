// Development-role architecture quality: cohesion / coupling / reuse must be hard requirements the
// developer can satisfy and the code reviewer can judge, not a soft design-stage afterthought.
//
// - the `req-developer` persona and both `development` briefs carry the same four criteria;
// - the dev-report template gains `## 7. 架构与复用` with six evidence sub-items;
// - a missing chapter is an error, while missing line/number or file:line evidence is a warning;
// - the code-review checklist adds CR-11/CR-12/CR-13, and `reviewSubmit` requires all of them;
// - the code-review brief and persona point CR-11～CR-13 at dev-report §7's concrete lines.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";

import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import {
  CHECKLISTS,
  STAGE_BRIEFS,
  STAGE_BRIEFS_SIMPLE,
  TEMPLATES,
  checklistForStage,
} from "../lib/constants.js";
import { validateDevReport } from "../lib/validation.js";
import { personaFor } from "../roles.js";
import { buildToolchainFixture } from "./fixtures.mjs";

const developer = { agent: "req-developer", sessionID: "ses_dev_arch_dev" };
const codeReviewer = { agent: "req-code-reviewer", sessionID: "ses_dev_arch_reviewer" };

const CRITERIA = [
  ["高内聚", /高内聚/],
  ["低耦合", /低耦合/],
  ["高复用", /高复用/],
  ["可评审", /可评审/],
];

const DEV_REPORT_OK = `# 开发完成报告

## 1. 变更文件

- src/service/dev.ts
- test/dev-architecture.test.mjs

## 2. 构建与单测证据

| 证据ID | 命令 | 退出码 | 耗时 | 日志 |
|---|---|---|---|---|
| EV-001 | node --test | 0 | 12ms | logs/EV-001.log |

## 3. 功能自测

开发视角功能测试通过，证据见 EV-001。

## 4. 已知问题

无

## 5. 代码指纹

abc123

## 6. 提交/版本

HEAD 已提交，工作区干净。

## 7. 架构与复用

### 7.1 模块与职责

- src/service/dev.ts 只做开发阶段服务，单文件 210 行，最大函数 38 行。

### 7.2 依赖方向

- 新增 import：src/service/dev.ts → src/util.ts（单向，无反向依赖）。

### 7.3 复用清单

- 复用 src/store.ts:120 的 readArtifact，不自己再写一套读取逻辑。

### 7.4 新增公共逻辑

- 抽取到 src/validation.ts:88，被 src/service/dev.ts 与 src/service/review.ts 两处使用。

### 7.5 重复实现检查

- grep -rn "readArtifact" src ⇒ 仅 1 处实现（src/store.ts:120）。

### 7.6 耦合风险与权衡

- 与 store 层耦合偏高，为复用既有锁机制、压缩范围而接受。

${buildToolchainFixture("## 8. 构建与工具链")}
`;

/** Replace the §7 body while keeping the rest of the report intact. */
function withArchitecture(body) {
  const index = DEV_REPORT_OK.indexOf("## 7. 架构与复用");
  assert.ok(index > 0, "fixture must contain the architecture chapter");
  const buildIndex = DEV_REPORT_OK.indexOf("## 8. 构建与工具链");
  assert.ok(buildIndex > index, "fixture must contain the build/toolchain chapter");
  return `${DEV_REPORT_OK.slice(0, index)}## 7. 架构与复用\n\n${body}\n\n${DEV_REPORT_OK.slice(buildIndex)}`;
}

function makeProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-requirement-dev-arch-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test User");
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module" }, null, 2));
  writeFileSync(path.join(dir, "index.js"), "export const answer = 42;\n");
  git("add", ".");
  git("commit", "-m", "base");
  return dir;
}

/** Persist a code-review state through `saveState`, the same shape other rule tests use. */
function saveCodeReviewState(project) {
  const state = {
    schemaVersion: 1,
    id: "REQ-20261203-001",
    title: "开发架构质量",
    description: "开发架构质量",
    type: "normal",
    proposer: "tester",
    controlDir: project,
    codeDir: project,
    branch: "req/REQ-20261203-001",
    baseCommit: execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: project,
      encoding: "utf8",
    }).trim(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: 0,
    stage: "code_review",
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
  saveState(state);
  return state;
}

function writeFact(state, file, content) {
  const dir = path.join(state.controlDir, ".requirements", state.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, file), content, "utf8");
}

async function readAllPages(project, requirementId) {
  for (let part = 0; part < 64; part += 1) {
    const page = await service.reviewInput(project, codeReviewer, { requirementId, part });
    const match = /第 (\d+)\/(\d+) 页/.exec(page);
    assert.ok(match, `missing paging header: ${page.slice(0, 120)}`);
    if (Number(match[1]) >= Number(match[2])) return;
  }
  throw new Error("pagination did not terminate");
}

// ------------------------------------------------------------------ 1. developer persona

test("req-developer persona states the four architecture-quality criteria with executable rules", () => {
  const persona = personaFor("req-developer");
  assert.match(persona, /## 架构质量（硬性要求）/);
  for (const [label, pattern] of CRITERIA) {
    assert.match(persona, pattern, `the persona must state ${label}`);
  }
  // Executable criteria, not slogans: size threshold, reverse-dependency ban, reuse threshold.
  assert.match(persona, /300 行/);
  assert.match(persona, /60 行/);
  assert.match(persona, /反向依赖/);
  assert.match(persona, /≥2 处/);
  assert.match(persona, /文件:行号/);
  assert.match(persona, /CR-11\/CR-12\/CR-13/);
});

// --------------------------------------------------------------------- 2. standard brief

test("the standard development brief carries the same architecture requirements", () => {
  const brief = STAGE_BRIEFS.development;
  assert.match(brief, /## 架构质量（硬性要求）/);
  for (const [label, pattern] of CRITERIA) {
    assert.match(brief, pattern, `the standard brief must state ${label}`);
  }
  assert.match(brief, /300 行/);
  assert.match(brief, /反向依赖/);
  assert.match(brief, /≥2 处/);
  assert.match(brief, /CR-11\/CR-12\/CR-13/);
  assert.doesNotMatch(brief, /详见 persona/, "the brief must be self-contained");
});

// ------------------------------------------------------------------- 3. simple-mode brief

test("the simple-mode development brief carries the same architecture requirements", () => {
  const brief = STAGE_BRIEFS_SIMPLE.development;
  assert.ok(brief, "simple mode must keep its development override");
  assert.match(brief, /## 架构质量（硬性要求）/);
  for (const [label, pattern] of CRITERIA) {
    assert.match(brief, pattern, `the simple brief must state ${label}`);
  }
  assert.match(brief, /300 行/);
  assert.match(brief, /反向依赖/);
  assert.match(brief, /≥2 处/);
  assert.match(brief, /CR-11\/CR-12\/CR-13/);
});

// ------------------------------------------------------------- 4. dev-report template §7

test("the dev-report template includes §7 with six evidence sub-items", () => {
  const template = TEMPLATES["dev-report"];
  assert.match(template, /## 7\. 架构与复用/);
  const subItems = [
    "### 7.1 模块与职责",
    "### 7.2 依赖方向",
    "### 7.3 复用清单",
    "### 7.4 新增公共逻辑",
    "### 7.5 重复实现检查",
    "### 7.6 耦合风险与权衡",
  ];
  for (const item of subItems) {
    assert.ok(template.includes(item), `the template must include ${item}`);
  }
  // The template must itself demonstrate the evidence shape it asks for.
  assert.match(template, /行数/);
  assert.match(template, /文件:行号/);
  assert.match(template, /grep/);
  // A template copied verbatim is structurally valid (warnings are about missing evidence only).
  assert.deepEqual(validateDevReport(template).errors, []);
});

// -------------------------------------------- 5. missing architecture chapter is an error

test("validateDevReport rejects a report without the architecture chapter", () => {
  const index = DEV_REPORT_OK.indexOf("## 7. 架构与复用");
  const result = validateDevReport(DEV_REPORT_OK.slice(0, index));
  assert.ok(
    result.errors.some((item) => /缺少章节：7\. 架构与复用/.test(item)),
    `missing chapter must error, got: ${JSON.stringify(result.errors)}`,
  );
});

// -------------------------------------- 6. no line/number evidence is a soft warning only

test("an architecture chapter without line/number evidence only warns", () => {
  const result = validateDevReport(withArchitecture("- 复用 src/store.ts 的读取能力，模块职责清晰。"));
  assert.deepEqual(result.errors, []);
  assert.ok(
    result.warnings.some((item) => item.includes("架构与复用未给出行数/数量证据")),
    `expected the line/number warning, got: ${JSON.stringify(result.warnings)}`,
  );
});

// ------------------------------------- 7. a reuse list without file:line only warns

test("a reuse list without file references only warns", () => {
  const result = validateDevReport(
    withArchitecture("- 复用既有模块 3 个，均为内部调用，未记录具体位置。"),
  );
  assert.deepEqual(result.errors, []);
  assert.ok(
    result.warnings.some((item) => item.includes("复用清单未给出具体文件/位置")),
    `expected the file-reference warning, got: ${JSON.stringify(result.warnings)}`,
  );
});

// -------------------------------------------------- 8. checklist CR-11/12/13 + brief

test("the code-review checklist and brief add CR-11/CR-12/CR-13", () => {
  const items = CHECKLISTS["code-review"];
  const expectations = [
    ["CR-11", /内聚/],
    ["CR-12", /耦合/],
    ["CR-13", /复用/],
  ];
  for (const [id, pattern] of expectations) {
    const item = items.find((entry) => entry.id === id);
    assert.ok(item, `${id} must be in the code-review checklist`);
    assert.match(item.item, pattern);
  }
  for (const mode of ["standard", "simple"]) {
    const ids = checklistForStage("code_review", mode).map((item) => item.id);
    for (const id of ["CR-11", "CR-12", "CR-13", "CR-15", "CR-16"]) {
      assert.ok(ids.includes(id), `${mode} mode must require ${id}`);
    }
  }
  assert.match(STAGE_BRIEFS.code_review, /CR-01\.\.CR-19/);
  assert.match(STAGE_BRIEFS.code_review, /dev-report §7/);
});

// ------------------------------------- 9. reviewer persona points at dev-report §7

test("the code reviewer persona demands per-item evidence and dev-report §7 lines", () => {
  const persona = personaFor("req-code-reviewer");
  assert.match(persona, /CR-11/);
  assert.match(persona, /CR-12/);
  assert.match(persona, /CR-13/);
  assert.match(persona, /dev-report §7/);
  assert.match(persona, /具体行/);
  assert.match(persona, /合理\/已检查/);
});

// ------------------------------- 10. reviewSubmit enforces CR-11/12/13 coverage

test("reviewSubmit requires CR-11..CR-13 and accepts a complete checklist", async () => {
  const project = makeProject();
  const state = saveCodeReviewState(project);
  writeFact(state, "requirement.md", "# 原始需求\n\n开发角色架构质量。\n");
  writeFact(state, "dev-report.md", DEV_REPORT_OK);

  const complete = checklistForStage("code_review", "standard").map((item) => ({
    id: item.id,
    result: "pass",
    evidence: "dev-report.md#§7 架构与复用",
  }));
  assert.ok(complete.some((item) => item.id === "CR-13"));

  await assert.rejects(
    () =>
      service.reviewSubmit(project, codeReviewer, {
        requirementId: state.id,
        stage: "code_review",
        decision: "approved",
        summary: "缺少架构质量检查项",
        checklist: complete.filter((item) => item.id !== "CR-12"),
      }),
    /缺少检查项 CR-12/,
  );

  await readAllPages(project, state.id);
  const result = await service.reviewSubmit(project, codeReviewer, {
    requirementId: state.id,
    stage: "code_review",
    decision: "approved",
    summary: "实现符合设计，CR-11～CR-13 已按 dev-report §7 逐项核对。",
    checklist: complete,
  });
  assert.match(result, /approved/);

  const saved = loadState(project, state.id);
  const review = saved.reviews.find((entry) => entry.stage === "code_review");
  assert.ok(review, "the review must be recorded");
  const ids = review.submissions.at(-1).checklist.map((item) => item.id);
  for (const id of ["CR-11", "CR-12", "CR-13"]) {
    assert.ok(ids.includes(id), `the stored checklist must contain ${id}`);
  }
});
