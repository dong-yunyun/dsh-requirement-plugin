// TODO #10 / IMP-0045: generated repositories must separate first-party source from rebuildable
// dependency/toolchain caches, pin reproducible versions, centralize build scripts in the root
// build/ directory with a cache-clean command, declare the build/runtime network boundary and keep
// ignore rules + build/development docs in sync.
//
// This file covers the templates and validators (design-p2 §15, simple-design §14, dev-report §8,
// AGENTS.md §7). Checklist/brief/persona wiring lives in build-toolchain-guidance.test.mjs; the
// deliverable classifier and git initialization live in build-toolchain-deliverables.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { TEMPLATES } from "../lib/constants.js";
import {
  validateAgentsGuide,
  validateArtifact,
  validateDevReport,
  validateP2,
  validateSimpleDesign,
} from "../lib/validation.js";
import { buildToolchainFixture, clarificationMd } from "./fixtures.mjs";

/** Replace one `## n. Title` section (up to the next `## ` heading) with `replacement`. */
function replaceSection(markdown, heading, replacement) {
  const start = markdown.indexOf(heading);
  assert.ok(start >= 0, `fixture must contain ${heading}`);
  let end = markdown.indexOf("\n## ", start + heading.length);
  if (end < 0) end = markdown.length;
  return `${markdown.slice(0, start)}${replacement}${markdown.slice(end)}`;
}

function removeSection(markdown, heading) {
  const start = markdown.indexOf(heading);
  assert.ok(start >= 0, `fixture must contain ${heading}`);
  let end = markdown.indexOf("\n## ", start + heading.length);
  if (end < 0) end = markdown.length;
  return `${markdown.slice(0, start)}${markdown.slice(end)}`.replace(/\n{3,}/g, "\n\n");
}

function dropRow(section, pattern) {
  const kept = section.split("\n").filter((line) => !pattern.test(line));
  assert.ok(kept.length < section.split("\n").length, `fixture row ${pattern} must exist`);
  return kept.join("\n");
}

const REPORT_HEADING = "## 8. 构建与工具链";
// The template's §8 ends at EOF (it is the final chapter); keep it as a standalone section.
function sectionOf(markdown, heading) {
  const start = markdown.indexOf(heading);
  assert.ok(start >= 0, `fixture must contain ${heading}`);
  let end = markdown.indexOf("\n## ", start + heading.length);
  if (end < 0) end = markdown.length;
  return markdown.slice(start, end);
}

// ------------------------------------------------------------------ templates and design validators

test("design templates require the build/toolchain chapter with every element", () => {
  for (const [key, heading] of [
    ["design-p2", "## 15. 构建与工具链"],
    ["simple-design", "## 14. 构建与工具链"],
  ]) {
    const template = TEMPLATES[key];
    assert.ok(template.includes(heading), `${key} must include ${heading}`);
    const section = sectionOf(template, heading);
    for (const needle of [
      "自研源码",
      "缓存",
      "工具链",
      "锁文件",
      "commit",
      ".nvmrc",
      "rust-toolchain.toml",
      "build/",
      "-Clean",
      "网络",
      "构建阶段",
      "运行时",
      "忽略规则",
      "README.md",
      "AGENTS.md",
    ]) {
      assert.ok(section.includes(needle), `${key} ${heading} must mention ${needle}`);
    }
  }
  assert.deepEqual(validateSimpleDesign(TEMPLATES["simple-design"]).errors, []);
  assert.deepEqual(
    validateArtifact("simple-design", TEMPLATES["simple-design"], {
      controlDir: mkdtempSync(path.join(os.tmpdir(), "dsh-req-build-doc-")),
      id: "REQ-20261216-900",
    }).errors,
    [],
  );
});

test("simple-design and design-p2 reject a missing or placeholder build/toolchain chapter", () => {
  const simpleMissing = validateSimpleDesign(removeSection(TEMPLATES["simple-design"], "## 14. 构建与工具链"));
  assert.ok(
    simpleMissing.errors.some((item) => item.includes("构建与工具链")),
    `missing simple-design build chapter must error, got: ${simpleMissing.errors.join(" | ")}`,
  );

  const simplePlaceholder = validateSimpleDesign(
    replaceSection(TEMPLATES["simple-design"], "## 14. 构建与工具链", "## 14. 构建与工具链\n\n无\n"),
  );
  assert.ok(
    simplePlaceholder.errors.some((item) => item.includes("占位") && item.includes("构建与工具链")),
    `placeholder simple-design build chapter must error, got: ${simplePlaceholder.errors.join(" | ")}`,
  );

  const simpleIncomplete = validateSimpleDesign(
    replaceSection(
      TEMPLATES["simple-design"],
      "## 14. 构建与工具链",
      "## 14. 构建与工具链\n\n源码入库，缓存忽略。\n",
    ),
  );
  assert.ok(
    simpleIncomplete.errors.some((item) => item.includes("缺少关键要素")),
    `incomplete simple-design build chapter must error, got: ${simpleIncomplete.errors.join(" | ")}`,
  );

  const p2Missing = validateP2(
    removeSection(TEMPLATES["design-p2"], "## 15. 构建与工具链"),
    TEMPLATES["design-p1"],
    clarificationMd,
  );
  assert.ok(
    p2Missing.errors.some((item) => item.includes("构建与工具链")),
    `missing design-p2 build chapter must error, got: ${p2Missing.errors.join(" | ")}`,
  );
});

// ---------------------------------------------------------------------------- AGENTS guide

const AGENTS_GUIDE_COMPLETE = `# AGENTS.md

## 1. 项目概览

这是一个用于构建与工具链门禁测试的最小 JavaScript 项目，运行时为 Node 20+，入口为 index.js，主要能力是导出纯函数并提供测试。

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

- 自研源码（含仓库根 build/ 下的构建脚本）纳入版本库；有官方来源的依赖与工具链在构建阶段下载，本地缓存可复用但不入库；node_modules/、.rust/、.toolchain/、.venv/ 等缓存/工具链目录只留本地并按忽略规则排除（已入索引用 git rm --cached 移出索引，不删除本地缓存）。
- 版本锁定：依赖锁文件 package-lock.json 入库；git 依赖固定到 commit/tag；工具链固定版本文件 .nvmrc / rust-toolchain.toml。
- 构建脚本目录：仓库根 build/ 存放构建与清理脚本并入库；缓存清理命令 build/build.ps1 -Clean（清理不删源码与锁文件）。
- 网络边界：构建阶段需要网络下载依赖与工具链；运行时不依赖网络。
- 忽略规则与文档：.gitignore 覆盖缓存/工具链目录；README.md、AGENTS.md 已同步更新。
`;

test("AGENTS.md template and validator require the build/toolchain conventions chapter", () => {
  assert.ok(TEMPLATES["agents-guide"].includes("## 7. 构建与工具链约定"));
  assert.ok(TEMPLATES["agents-guide"].includes("忽略规则"));
  assert.deepEqual(validateAgentsGuide(AGENTS_GUIDE_COMPLETE).errors, []);

  const missing = validateAgentsGuide(
    removeSection(AGENTS_GUIDE_COMPLETE, "## 7. 构建与工具链约定"),
  );
  assert.ok(
    missing.errors.some((item) => item.includes("构建与工具链约定")),
    `missing AGENTS build chapter must error, got: ${missing.errors.join(" | ")}`,
  );

  const placeholder = validateAgentsGuide(
    replaceSection(AGENTS_GUIDE_COMPLETE, "## 7. 构建与工具链约定", "## 7. 构建与工具链约定\n\n待定\n"),
  );
  assert.ok(
    placeholder.errors.some((item) => item.includes("占位") && item.includes("构建与工具链")),
    `placeholder AGENTS build chapter must error, got: ${placeholder.errors.join(" | ")}`,
  );
});

// ------------------------------------------------------------------------------ dev-report §8

test("dev-report template carries the mandatory build/toolchain chapter and validates", () => {
  const template = TEMPLATES["dev-report"];
  assert.ok(template.includes(REPORT_HEADING));
  for (const heading of [
    "### 8.1 自研源码与可重建依赖/工具链缓存",
    "### 8.2 可复现版本锁定",
    "### 8.3 构建脚本目录与缓存清理",
    "### 8.4 网络边界",
    "### 8.5 忽略规则与文档同步",
  ]) {
    assert.ok(template.includes(heading), `dev-report template must include ${heading}`);
  }
  assert.deepEqual(validateDevReport(template).errors, []);
});

test("validateDevReport rejects a missing or placeholder build/toolchain chapter", () => {
  const report = TEMPLATES["dev-report"];
  const missing = validateDevReport(removeSection(report, REPORT_HEADING));
  assert.ok(
    missing.errors.some((item) => item === "缺少章节：8. 构建与工具链"),
    `missing §8 must error, got: ${missing.errors.join(" | ")}`,
  );

  for (const placeholder of ["无", "待定", "-"]) {
    const result = validateDevReport(
      replaceSection(report, REPORT_HEADING, `${REPORT_HEADING}\n\n${placeholder}\n`),
    );
    assert.ok(
      result.errors.some((item) => item.includes("占位") && item.includes("构建与工具链")),
      `placeholder §8 (${placeholder}) must error, got: ${result.errors.join(" | ")}`,
    );
  }
});

test("validateDevReport reports each missing build/toolchain element as an error", () => {
  const validSection = buildToolchainFixture(REPORT_HEADING);
  const fullReport = replaceSection(TEMPLATES["dev-report"], REPORT_HEADING, validSection);
  assert.deepEqual(validateDevReport(fullReport).errors, [], "the table form must validate too");

  const cases = [
    [/自研源码 vs 缓存/, "自研源码与可重建依赖/工具链缓存"],
    [/版本锁定/, "可复现版本锁定"],
    [/构建脚本与清理/, "构建脚本目录与缓存清理命令"],
    [/网络边界/, "网络边界"],
    [/忽略规则与文档/, "忽略规则与构建/开发文档同步"],
  ];
  for (const [rowPattern, errorLabel] of cases) {
    const broken = dropRow(validSection, rowPattern);
    const result = validateDevReport(replaceSection(TEMPLATES["dev-report"], REPORT_HEADING, broken));
    assert.ok(
      result.errors.some((item) => item.includes("缺少关键要素") && item.includes(errorLabel)),
      `removing ${rowPattern} must report ${errorLabel}, got: ${result.errors.join(" | ")}`,
    );
  }
});
