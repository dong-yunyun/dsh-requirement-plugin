// TODO 90a: heading variants (H2–H4, numbering, no substring matching, ambiguity, fences/quotes).
import test from "node:test";
import assert from "node:assert/strict";

import {
  matchSections,
  normalizeHeadingTitle,
  parseHeadingTree,
  sectionNodesMatching,
  withSectionMode,
} from "../lib/section-matcher.js";
import { findSection, parseSections } from "../lib/util.js";
import { validateArtifact } from "../lib/validation.js";
import { developmentState } from "./gate-fixtures.mjs";
import { buildToolchainFixture } from "./fixtures.mjs";

const FEATURE_SPEC = [{ key: "功能需求", title: "功能需求" }];

test("enforced heading matching accepts H2–H4, numbering, fullwidth, §, Chinese numerals and suffixes", () => {
  for (const line of [
    "## 3. 功能需求",
    "### 3.1 功能需求",
    "#### 3.1.1 功能需求",
    "## 三、功能需求",
    "## §3 功能需求",
    "## §3.1 功能需求",
    "## ３. 功能需求",
    "## 第3章 功能需求",
    "## (3) 功能需求",
    "## 功能需求（含验收）",
  ]) {
    const markdown = `${line}\n\n示例内容\n`;
    const matched = matchSections(markdown, FEATURE_SPEC, { mode: "enforced" });
    assert.equal(matched["功能需求"].matches.length, 1, `${line} must match`);
    assert.equal(matched["功能需求"].issues.length, 0, `${line}: ${matched["功能需求"].issues.map((i) => i.message)}`);
  }
  assert.equal(normalizeHeadingTitle("３.１ 功能需求"), "功能需求");
  assert.equal(normalizeHeadingTitle("7. 架构与复用"), "架构与复用");
});

test("enforced matching never uses arbitrary substring matching (非功能需求 / 范围外说明)", () => {
  const nonFeature = matchSections("## 非功能需求\n\n| NFR-ID | 指标 |\n|---|---|\n| NFR-001 | x |\n", FEATURE_SPEC, {
    mode: "enforced",
  });
  assert.equal(nonFeature["功能需求"].matches.length, 0);
  assert.ok(
    nonFeature["功能需求"].issues.some(
      (item) => item.code === "ERR-PROTO-011" && item.rule === "sections.near-miss",
    ),
  );
  const outOfScope = matchSections("## 范围外说明\n\n不是范围外章节。\n", [
    { key: "范围外", title: "范围外" },
  ], { mode: "enforced" });
  assert.equal(outOfScope["范围外"].matches.length, 0);
  const featureHistory = matchSections("## 功能需求变更历史\n\n历史。\n", FEATURE_SPEC, { mode: "enforced" });
  assert.equal(featureHistory["功能需求"].matches.length, 0);
  // legacy mode keeps the old includes behavior.
  const legacy = matchSections("## 非功能需求\n\n内容\n", FEATURE_SPEC, { mode: "legacy" });
  assert.equal(legacy["功能需求"].matches.length, 1);
});

test("duplicate single-value section reports ERR-PROTO-010 with line numbers; multi:true merges", () => {
  const duplicate = "## 功能需求\n\n第一处\n\n## 功能需求\n\n第二处\n";
  const single = matchSections(duplicate, FEATURE_SPEC, { mode: "enforced" });
  assert.equal(single["功能需求"].chosen, undefined);
  const issue = single["功能需求"].issues.find((item) => item.code === "ERR-PROTO-010");
  assert.ok(issue, JSON.stringify(single["功能需求"].issues));
  assert.equal(issue.rule, "sections.ambiguous");
  assert.match(issue.message, /L1/);
  assert.match(issue.message, /L5/);
  assert.match(issue.fixExample, /## 功能需求/);

  const multi = matchSections(duplicate, [{ key: "功能需求", title: "功能需求", multi: true }], {
    mode: "enforced",
  });
  assert.equal(multi["功能需求"].matches.length, 2);
  assert.equal(multi["功能需求"].issues.filter((item) => item.code === "ERR-PROTO-010").length, 0);
  const merged = sectionNodesMatching(duplicate, ["功能需求"], { mode: "enforced" });
  assert.equal(merged.length, 2);
});

test("H1 required heading reports ERR-PROTO-011; section boundaries and nested same-name dedupe", () => {
  const h1 = matchSections("# 功能需求\n\n内容\n", FEATURE_SPEC, { mode: "enforced" });
  assert.equal(h1["功能需求"].matches.length, 0);
  assert.ok(
    h1["功能需求"].issues.some((item) => item.code === "ERR-PROTO-011" && item.rule === "sections.level"),
  );
  const nested = "## 功能需求\n\n父内容\n\n### 功能需求\n\n子内容\n";
  const nestedResult = matchSections(nested, FEATURE_SPEC, { mode: "enforced" });
  assert.equal(nestedResult["功能需求"].matches.length, 1);
  assert.equal(nestedResult["功能需求"].issues.filter((i) => i.code === "ERR-PROTO-010").length, 0);
  // H3 section boundary ends at the next H2/H3; the parent H2 does not swallow a sibling H2.
  const boundary = [
    "## 1. 背景",
    "背景内容",
    "### 1.1 功能需求",
    "功能内容",
    "## 2. 范围外",
    "范围外内容",
  ].join("\n");
  const tree = parseHeadingTree(boundary);
  const h3 = tree.find((node) => node.rawTitle.includes("功能需求"));
  assert.ok(h3);
  assert.ok(h3.body.includes("功能内容"));
  assert.ok(!h3.body.includes("范围外内容"));
  assert.ok(tree[0].body.includes("功能内容"), "H2 body includes its H3 subsection");
});

test("pseudo headings in fences, blockquotes, HTML comments and tables are ignored", () => {
  const markdown = [
    "```markdown",
    "## 功能需求",
    "```",
    "",
    "> ## 功能需求",
    "",
    "<!--",
    "## 功能需求",
    "-->",
    "",
    "| 列 | 值 |",
    "|---|---|",
    "| ## 功能需求 | x |",
    "",
    "~~~",
    "## 功能需求",
    "~~~",
  ].join("\n");
  const result = matchSections(markdown, FEATURE_SPEC, { mode: "enforced" });
  assert.equal(result["功能需求"].matches.length, 0);
  assert.equal(parseHeadingTree(markdown).length, 0);
});

test("legacy mode keeps the old level-2 includes/first-match behavior", () => {
  const h3 = "### 3.1 功能需求\n\n内容\n";
  assert.equal(matchSections(h3, FEATURE_SPEC, { mode: "legacy" })["功能需求"].matches.length, 0);
  const dup = "## 功能需求\n\n一\n\n## 功能需求\n\n二\n";
  const legacy = matchSections(dup, FEATURE_SPEC, { mode: "legacy" });
  assert.ok(legacy["功能需求"].chosen);
  assert.equal(legacy["功能需求"].issues.length, 0);
});

test("util findSection/parseSections follow the active section mode", () => {
  const md = "## 3. 功能需求\n\n| ID | 描述 | 验收标准 |\n|---|---|---|\n| REQ-001 | x | y |\n";
  const enforced = withSectionMode("enforced", () => findSection(md, ["功能需求"]));
  assert.ok(enforced, "enforced matches numbered H2");
  const legacy = withSectionMode("legacy", () => findSection(md, ["功能需求"]));
  assert.ok(legacy, "legacy also matches numbered H2 via includes");
  const h3 = "### 3.1 功能需求\n\n内容\n";
  assert.equal(withSectionMode("enforced", () => findSection(h3, ["功能需求"]))?.body.includes("内容"), true);
  assert.equal(withSectionMode("legacy", () => findSection(h3, ["功能需求"])), undefined);
  const nonFeature = "## 非功能需求\n\n内容\n";
  assert.equal(withSectionMode("enforced", () => findSection(nonFeature, ["功能需求"])), undefined);
  assert.ok(withSectionMode("legacy", () => findSection(nonFeature, ["功能需求"])));
  assert.ok(Array.isArray(withSectionMode("enforced", () => parseSections(md))));
});

test("validateArtifact in v2 mode accepts H3 numbered required sections, reports empty and duplicate ones", () => {
  const { state } = developmentState({ overrides: { workflowVersion: 2 } });
  const content = [
    "# 开发完成报告",
    "",
    "### 1.1 变更文件",
    "",
    "- src/core.js",
    "",
    "### 1.2 构建与单测证据",
    "",
    "| 证据ID | 命令 | 退出码 | 耗时 | 日志 |",
    "|---|---|---|---|---|",
    "| EV-001 | node --check src/core.js | 0 | 1ms | logs/EV-001.log |",
    "",
    "### 1.3 功能自测",
    "",
    "通过。",
    "",
    "### 1.4 已知问题",
    "",
    "无",
    "",
    "### 1.5 代码指纹",
    "",
    "abc123",
    "",
    "### 1.6 架构与复用",
    "",
    "模块 10 行，复用 src/core.js:1。",
    "",
    buildToolchainFixture("### 1.7 构建与工具链"),
  ].join("\n");
  const ok = validateArtifact("dev-report", content, state);
  assert.equal(ok.errors.some((item) => item.includes("缺少章节")), false, ok.errors.join(" | "));
  assert.equal(
    (ok.issues ?? []).some((item) => item.code === "ERR-DEV-001" || item.code === "ERR-DEV-002"),
    false,
  );

  const empty = validateArtifact("dev-report", content.replace("### 1.4 已知问题\n\n无", "### 1.4 已知问题\n"), state);
  assert.ok(
    empty.errors.some((item) => item.includes("章节内容为空：已知问题")),
    empty.errors.join(" | "),
  );

  const duplicate = content.replace(
    "### 1.3 功能自测\n\n通过。",
    "### 1.3 功能自测\n\n通过。\n\n### 1.7 变更文件\n\n- duplicate.js",
  );
  const dup = validateArtifact("dev-report", duplicate, state);
  assert.ok(
    (dup.issues ?? []).some((item) => item.code === "ERR-PROTO-010"),
    JSON.stringify((dup.issues ?? []).map((item) => item.code)),
  );
  // legacy state keeps the old first-match behavior (no ERR-PROTO-010).
  const { state: legacyState } = developmentState();
  const legacyDup = validateArtifact("dev-report", duplicate, legacyState);
  assert.equal(
    (legacyDup.issues ?? []).some((item) => item.code === "ERR-PROTO-010"),
    false,
  );
});
