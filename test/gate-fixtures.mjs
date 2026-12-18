// Shared gate fixtures for the UI deliverables / smoke evidence / reconciliation tests.
//
// Builds a clean git code repository (base commit + feature commit) and a development-stage
// requirement state whose AGENTS.md, dev-report and build/unit/functional evidence are already
// valid, so a test only varies the thing under test (design chapters, smoke evidence, files).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { saveState } from "../lib/store.js";
import { codeFingerprint } from "../lib/git.js";
import { sha256 } from "../lib/util.js";
import { buildToolchainFixture } from "./fixtures.mjs";

export const LEAD = { agent: "req-lead", sessionID: "ses_ui_gate_lead" };

export function makeDir(prefix = "dsh-req-gate-") {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

/** Create a git repo with one base commit, then a feature commit containing `featureFiles`. */
export function makeRepo(baseFiles = {}, featureFiles = {}) {
  const dir = makeDir("dsh-req-repo-");
  git(dir, "init", "-b", "main");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test User");
  const defaults = {
    "package.json": JSON.stringify({ type: "module" }, null, 2),
    "src/core.js": "export function core() {\n  return 1;\n}\n",
    "README.md": "# fixture\n",
  };
  for (const [file, content] of Object.entries({ ...defaults, ...baseFiles })) {
    writeRepoFile(dir, file, content);
  }
  git(dir, "add", ".");
  git(dir, "commit", "-m", "base");
  const baseCommit = git(dir, "rev-parse", "HEAD").trim();
  for (const [file, content] of Object.entries(featureFiles)) {
    writeRepoFile(dir, file, content);
  }
  if (Object.keys(featureFiles).length > 0) {
    git(dir, "add", ".");
    git(dir, "commit", "-m", "feat: feature files");
  }
  return { dir, baseCommit, head: git(dir, "rev-parse", "HEAD").trim() };
}

export function writeRepoFile(dir, file, content) {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

export function writeFact(state, file, content) {
  const dir = path.join(state.controlDir, ".requirements", state.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, file), content, "utf8");
  return path.join(dir, file);
}

export function factPath(state, file) {
  return path.join(state.controlDir, ".requirements", state.id, file);
}

export const DEV_REPORT = `# 开发完成报告

## 1. 变更文件

- src/core.js
- AGENTS.md

## 2. 构建与单测证据

| 证据ID | 命令 | 退出码 | 耗时 | 日志 |
|---|---|---|---|---|
| EV-001 | node --check src/core.js | 0 | 1ms | logs/EV-001.log |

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

- src/core.js 单文件 10 行，最大函数 5 行。

### 7.2 依赖方向

- 无新增反向依赖。

### 7.3 复用清单

- 复用 src/core.js:1 的既有函数。

### 7.4 新增公共逻辑

- 未新增公共逻辑（1 处使用不抽取）。

### 7.5 重复实现检查

- grep -rn "core" src ⇒ 仅 1 处实现。

### 7.6 耦合风险与权衡

- 低耦合，无额外权衡。

${buildToolchainFixture("## 8. 构建与工具链")}`;

export const AGENTS_GUIDE = `# AGENTS.md

## 1. 项目概览

清理过的门禁夹具项目：入口 src/core.js，供开发/代码评审/测试/GA 门禁测试使用。

## 2. 架构与插件契约

核心模块 src/core.js；模块边界与公开导出清晰，不跨层调用；契约以导出的函数接口为准。

## 3. 目录与入口

- src/core.js：模块入口
- package.json：项目配置

## 4. 构建与测试

- 构建：npm run build
- 测试：npm test

## 5. 编码约束

必须保持纯函数与单一职责；禁止引入无关依赖；不得绕过门禁。

## 6. 扩展点与常见修改路径

新增能力时修改 src/core.js 或新增同域模块并补充测试，复用现有导出方式。

${buildToolchainFixture("## 7. 构建与工具链约定")}`;

/**
 * Build a development-stage state.
 *
 * Options:
 *  - mode: "simple" (default) or "standard"
 *  - simpleDesign / clarification / p1 / p2: design artifact markdown on disk
 *  - baseFiles / featureFiles: repo contents (AGENTS.md is written & committed automatically)
 *  - smoke: { log?: string, exitCode?: number, fingerprint?: string } adds a smoke evidence record
 *  - evidence: extra evidence entries to push
 */
export function developmentState(options = {}) {
  const mode = options.mode ?? "simple";
  const { dir, baseCommit } = makeRepo(options.baseFiles, options.featureFiles);
  const controlDir = makeDir("dsh-req-control-");
  const id = "REQ-20261216-001";
  const now = new Date().toISOString();
  const state = {
    schemaVersion: 1,
    id,
    title: "界面需求交付",
    description: "界面需求交付",
    type: "normal",
    mode,
    proposer: "tester",
    controlDir,
    codeDir: dir,
    branch: "main",
    baseCommit,
    createdAt: now,
    updatedAt: now,
    revision: 0,
    stage: "development",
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
    developmentStartedAt: now,
    baselineTriage: { completed: true, configOk: true, failures: [] },
    ...(options.overrides ?? {}),
  };

  const register = (kind, file, content) => {
    state.artifacts[kind] = {
      kind,
      path: factPath(state, file),
      sha256: sha256(content),
      submittedAt: now,
      submittedBy: "fixture",
      version: 1,
    };
  };

  // Design artifacts in the fact source.
  if (mode === "simple") {
    const content = options.simpleDesign ?? NON_UI_SIMPLE_DESIGN;
    writeFact(state, "design-simple.md", content);
    register("simple-design", "design-simple.md", content);
  } else {
    const clarification = options.clarification ?? NON_UI_CLARIFICATION;
    const p1 = options.p1 ?? NON_UI_P1;
    const p2 = options.p2 ?? NON_UI_P2;
    writeFact(state, "clarification.md", clarification);
    writeFact(state, "design-p1.md", p1);
    writeFact(state, "design-p2.md", p2);
    register("clarification", "clarification.md", clarification);
    register("design-p1", "design-p1.md", p1);
    register("design-p2", "design-p2.md", p2);
  }
  const devReport = options.devReport ?? DEV_REPORT;
  const agentsGuide = options.agentsGuide ?? AGENTS_GUIDE;
  writeFact(state, "dev-report.md", devReport);
  writeFact(state, "agents-guide.md", agentsGuide);
  register("dev-report", "dev-report.md", devReport);
  register("agents-guide", "agents-guide.md", agentsGuide);
  writeRepoFile(dir, "AGENTS.md", options.agentsGuide ?? AGENTS_GUIDE);
  git(dir, "add", "AGENTS.md");
  const status = git(dir, "status", "--porcelain");
  if (status.trim()) git(dir, "commit", "-m", "docs: AGENTS.md");

  saveState(state);
  const fingerprint = codeFingerprint(dir, baseCommit);
  const logDir = path.join(controlDir, ".requirements", id, "evidence");
  mkdirSync(logDir, { recursive: true });
  const addEvidence = (entry) => {
    const logPath = path.join(logDir, `${entry.id}-${entry.kind}.log`);
    writeFileSync(logPath, entry.log ?? `# ${entry.kind}\nexitCode: ${entry.exitCode ?? 0}\n`, "utf8");
    state.evidence.push({
      id: entry.id,
      kind: entry.kind,
      command: entry.command ?? `${entry.kind} command`,
      exitCode: entry.exitCode ?? 0,
      durationMs: 5,
      at: now,
      logPath,
      logHash: "0",
      fingerprint: entry.fingerprint ?? fingerprint,
      baseline: entry.baseline ?? false,
      summary: "fixture",
    });
  };
  addEvidence({ id: "EV-001", kind: "build" });
  addEvidence({ id: "EV-002", kind: "unit" });
  addEvidence({ id: "EV-003", kind: "functional" });
  if (options.smoke !== undefined) {
    addEvidence({
      id: "EV-004",
      kind: "smoke",
      log: options.smoke.log,
      exitCode: options.smoke.exitCode,
      fingerprint: options.smoke.fingerprint,
    });
  }
  for (const extra of options.evidence ?? []) addEvidence(extra);
  saveState(state);
  return { state, dir, baseCommit, fingerprint, addEvidence };
}

// ------------------------------------------------------------------------- default non-UI designs
// Minimal valid-ish non-UI design used by fixture tests that only assert smoke/reconcile behavior.

export const NON_UI_SIMPLE_DESIGN = `# 简易设计

信息：界面类需求：否。

## 1. 背景与目标

非界面类需求夹具。

## 2. 功能需求

| ID | 描述 | 验收标准 | 优先级 |
|---|---|---|---|
| REQ-001 | 提供 core 计算能力 | 返回确定值 | P0 |

## 3. 范围外（明确不做）

- 不做界面与页面渲染。
- 不做批量操作。
- 不做导入导出。
- 不做权限与多用户。
- 不做跨平台打包。

## 5. 设计要点

### 5.1 FP→TP 简明表

| ID | 名称 | 对应REQ | 测试点 |
|---|---|---|---|
| FP-001 | 核心计算 | REQ-001 | TP-001 |

### 5.3 模块/文件与接口要点

| 模块ID | 文件/路径 | 职责 | 接口/入口 |
|---|---|---|---|
| MOD-001 | src/core.js | 核心计算 | core() |

契约项（无接口/帧/界面字段时写「不适用」）：

不适用：无接口/帧/界面字段

${buildToolchainFixture("## 14. 构建与工具链")}`;

export const NON_UI_CLARIFICATION = `# 需求澄清

界面类需求：否

## 1. 背景与目标

非界面类需求夹具。

## 2. 功能需求

| ID | 功能描述 | 验收标准 | 优先级 |
|---|---|---|---|
| REQ-001 | 提供 core 计算能力 | 返回确定值 | P0 |
`;

export const NON_UI_P1 = `# 第一阶段设计

## 2. 功能点分解

| ID | 名称 | 对应REQ | 描述 | 验收标准 |
|---|---|---|---|---|
| FP-001 | 核心计算 | REQ-001 | core() | 返回确定值 |

## 8. 功能测试点

| ID | 对应FP | 前置条件 | 步骤 | 预期结果 |
|---|---|---|---|---|
| TP-001 | FP-001 | 无 | core() | 返回确定值 |
`;

export const NON_UI_P2 = `# 第二阶段设计

## 2. 模块与文件清单

| ID | 路径 | 职责 | 对应FP |
|---|---|---|---|
| MOD-001 | src/core.js | 核心计算 | FP-001 |

## 3. 接口设计

| ID | 模块 | 签名 | 入参 | 出参 | 错误码 |
|---|---|---|---|---|---|
| IF-001 | MOD-001 | core() | 无 | number | 无 |

## 3.1 接口契约字段与界面元素清单

不适用：无接口/帧/界面字段

## 4. 代码现状与影响分析

夹具。

## 5. 原流程改造设计

夹具。

## 6. 详细流程设计

夹具。

## 7. 状态转移细化

无状态转移：纯函数。

## 8. NFR/DFX 实现细化

夹具。

## 9. 白盒测试设计

| ID | 模块 | 覆盖点 | 方法 | 预期 |
|---|---|---|---|---|
| WB-001 | MOD-001 | 正常 | 单测 | 返回值 |

## 10. 功能测试设计（开发视角）

| ID | 对应TP | 前置 | 步骤 | 预期 |
|---|---|---|---|---|
| DTC-001 | TP-001 | 无 | core() | 返回确定值 |

${buildToolchainFixture("## 15. 构建与工具链")}`;
