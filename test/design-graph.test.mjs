// TODO 80 (L3/L10): unified DesignGraph nodes/edges, typed parent rules, derivation, diff with
// downstream impact, registry adapter and cycle detection.
import test from "node:test";
import assert from "node:assert/strict";

import {
  buildDesignGraph,
  detectParentCycles,
  designRegistryFromGraph,
  deriveFileReconciliation,
  deriveTestCoverage,
  deriveTraceability,
  diffDesignGraphs,
} from "../lib/design-graph.js";
import { buildDesignRegistry } from "../lib/design-registry.js";
import { validateP2 } from "../lib/validation.js";
import { stripStructuredBlocks, stripGeneratedMarkers } from "../lib/artifact-parse.js";
import { renderArtifact } from "../lib/artifact-render.js";
import {
  clarificationPayload,
  designP1Payload,
  designP2Payload,
  v2State,
} from "./structured-fixtures.mjs";

const strip = (markdown) => stripGeneratedMarkers(stripStructuredBlocks(markdown));
const clar = strip(renderArtifact("clarification", clarificationPayload()));
const p1 = strip(renderArtifact("design-p1", designP1Payload()));
const p2 = strip(renderArtifact("design-p2", designP2Payload()));
const state = v2State();

function replaceOnce(markdown, from, to) {
  assert.ok(markdown.includes(from), `fixture must contain: ${from}`);
  return markdown.replace(from, to);
}

function graphFor(p2Markdown, p1Markdown = p1, clarificationMarkdown = clar) {
  return buildDesignGraph({
    mode: "standard",
    clarificationMarkdown,
    p1Markdown,
    p2Markdown,
    legacy: false,
  });
}

const CONTRACT_TABLE = `| 契约项ID | 类型 | 名称 | 所属接口/帧/界面 | 生产端 | 传输/承载 | 消费端 |
|---|---|---|---|---|---|---|
| FIELD-001 | 接口字段 | 返回值 | IF-001 | MOD-001 / subtract | IF-001 / 响应字段 | MOD-001 / 调用方 |`;

function p2WithContract(table = CONTRACT_TABLE) {
  return replaceOnce(p2, "不适用：无接口/帧/界面字段", table);
}

test("graph builds typed nodes/edges and its registry view matches buildDesignRegistry", () => {
  const graph = graphFor(p2);
  assert.deepEqual(graph.errors, []);
  const kinds = new Set(graph.nodes.map((node) => node.kind));
  for (const kind of ["FP", "TP", "MOD", "IF", "WB", "DTC", "REQ", "NFR"]) {
    assert.ok(kinds.has(kind), `missing node kind ${kind}`);
  }
  const traceability = deriveTraceability(graph);
  assert.ok(traceability.some((row) => row.rule.startsWith("EDGE.MOD_FP")));
  assert.ok(traceability.some((row) => row.rule.startsWith("EDGE.WB_MOD")));
  assert.ok(traceability.some((row) => row.rule.startsWith("EDGE.DTC_TP")));
  assert.ok(traceability.some((row) => row.rule.startsWith("EDGE.IF_MOD")));
  assert.ok(traceability.some((row) => row.from === "WB-001" && row.to.includes("MOD-001")));

  const registry = designRegistryFromGraph(graph);
  assert.equal(registry.entries.length, graph.registry.entries.length);
  assert.deepEqual(deriveFileReconciliation(graph).map((f) => f.path), registry.files.map((f) => f.path));
  const direct = buildDesignRegistry({
    mode: "standard",
    clarificationMarkdown: clar,
    p1Markdown: p1,
    p2Markdown: p2,
  });
  assert.deepEqual(registry.entries.map((e) => e.id), direct.entries.map((e) => e.id));
  assert.equal(graph.schemaVersion, 1);
  assert.match(graph.digest, /^[0-9a-f]{64}$/);
  assert.match(graph.inputHashes.p1, /^[0-9a-f]{64}$/);
  const changedHash = graphFor(p2, `${p1}\n\n补充说明。`);
  assert.notEqual(changedHash.inputHashes.p1, graph.inputHashes.p1);
  assert.notEqual(changedHash.digest, graph.digest);
});

test("typed edge rules: IF→FP type error, WB→FP type error, missing parents", () => {
  const badIf = replaceOnce(p2, "| IF-001 | MOD-001 |", "| IF-001 | FP-001 |");
  const ifGraph = graphFor(badIf);
  assert.ok(ifGraph.errors.some((e) => e.code === "ERR-DES-020"), JSON.stringify(ifGraph.errors));
  assert.ok(validateP2(badIf, p1, clar, state).errors.some((e) => e.includes("ERR-DES-020")));

  const badWb = replaceOnce(p2, "| WB-001 | MOD-001 |", "| WB-001 | FP-001 |");
  const wbGraph = graphFor(badWb);
  assert.ok(wbGraph.errors.some((e) => e.code === "ERR-DES-020" && e.detail.includes("WB-001")));

  const noFp = replaceOnce(p1, "| FP-001 | 减法计算 | REQ-001 | 实现 subtract | 5-3=2；非数字抛错 |", "| FP-001 | 减法计算 | REQ-001 | 实现 subtract | 5-3=2；非数字抛错 |\n| FP-002 | 空壳 | REQ-001 | 无 | 无 |");
  const emptyFpGraph = buildDesignGraph({ mode: "standard", clarificationMarkdown: clar, p1Markdown: noFp, p2Markdown: p2, legacy: false });
  assert.ok(emptyFpGraph.errors.some((e) => e.code === "ERR-DES-021" && e.detail.includes("FP-002")));
});

test("contract parent/kind/endpoint rules: FIELD parent IF exactly one, FRAME parent IF/FG", () => {
  const goodGraph = graphFor(p2WithContract());
  assert.deepEqual(goodGraph.errors, [], JSON.stringify(goodGraph.errors));

  const wrongParent = p2WithContract(
    CONTRACT_TABLE.replace("| FIELD-001 | 接口字段 | 返回值 | IF-001 |", "| FIELD-001 | 接口字段 | 返回值 | FP-001 |"),
  );
  const wrongGraph = graphFor(wrongParent);
  assert.ok(wrongGraph.errors.some((e) => e.code === "ERR-DES-020" && e.detail.includes("FIELD-001")));
  assert.ok(validateP2(wrongParent, p1, clar, state).errors.some((e) => e.includes("ERR-DES-020")));

  const missingParent = p2WithContract(
    CONTRACT_TABLE.replace("| FIELD-001 | 接口字段 | 返回值 | IF-001 |", "| FIELD-001 | 接口字段 | 返回值 |  |"),
  );
  assert.ok(graphFor(missingParent).errors.some((e) => e.code === "ERR-DES-021" && e.detail.includes("FIELD-001")));

  const undeclaredFrameGroup = p2WithContract(
    `${CONTRACT_TABLE}\n| FRAME-001 | 帧字段 | orderId | FG-001 | MOD-001 / 组装 | FRAME-001 / 帧字段 | MOD-001 / 读取 |`,
  );
  assert.ok(
    graphFor(undeclaredFrameGroup).errors.some((e) => e.code === "ERR-DES-021" && e.detail.includes("FG-001")),
  );

  const emptyEndpoint = p2WithContract(
    CONTRACT_TABLE.replace("| MOD-001 / 调用方 |", "|  |"),
  );
  assert.ok(validateP2(emptyEndpoint, p1, clar, state).errors.some((e) => e.includes("ERR-DES-023")));
});

test("UI→FIELD/FRAME references must exist; 静态：reason is allowed", () => {
  const withUi = (fieldCell) =>
    replaceOnce(
      p2,
      "## 4. 代码现状与影响分析",
      `## 3.2 界面元素映射表\n\n| 元素ID | 区域/元素 | DOM选择器/CSS | 文件 | 接口字段/帧字段 | 状态 | 关键操作 | 反例 |\n|---|---|---|---|---|---|---|---|\n| UI-001 | 主区域 | #result | src/ui.js | ${fieldCell} | 默认/有结果 | click:#result | 反例：不适用：静态展示无失败态 |\n\n## 4. 代码现状与影响分析`,
    );
  const uiClar = /界面类需求：/.test(clar)
    ? clar.replace(/界面类需求：否/g, "界面类需求：是")
    : `${clar}\n界面类需求：是`;
  const missing = graphFor(withUi("FIELD-999"), p1, uiClar);
  assert.ok(
    missing.errors.some((e) => e.code === "ERR-DES-021" && e.detail.includes("FIELD-999")),
    JSON.stringify(missing.errors),
  );
  const staticUi = graphFor(withUi("静态：本地渲染无接口字段"), p1, uiClar);
  assert.equal(staticUi.errors.some((e) => e.code === "ERR-DES-021" && e.detail.includes("UI-001")), false);
});

test("diffDesignGraphs reports removed nodes and downstream referrers", () => {
  const prev = graphFor(p2);
  const withoutMod = p2.replace(/\| MOD-001 \|[^\n]*\n/, "");
  const next = graphFor(withoutMod);
  const diff = diffDesignGraphs(prev, next);
  assert.ok(diff.removed.includes("MOD-001"));
  const removed = diff.removedDownstream.find((item) => item.nodeId === "MOD-001");
  assert.ok(removed, JSON.stringify(diff.removedDownstream));
  assert.ok(removed.referrers.includes("WB-001"));
  assert.ok(removed.referrers.includes("IF-001"));
  assert.ok(removed.note.includes("WB-001"));
  assert.equal(diff.added.length, 0);

  const added = diffDesignGraphs(null, prev);
  assert.ok(added.added.includes("MOD-001"));
});

test("parent cycle detection (DAG rule)", () => {
  const issues = detectParentCycles(
    [{ id: "A" }, { id: "B" }],
    [
      { kind: "FIELD_IF", from: "A", to: "B" },
      { kind: "IF_MOD", from: "B", to: "A" },
    ],
  );
  assert.ok(issues.some((issue) => issue.code === "ERR-DES-022"));
});

test("deriveTestCoverage joins graph nodes with plan designCoverage", () => {
  const graph = graphFor(p2);
  const rows = deriveTestCoverage(graph, {
    designCoverage: [{ entryId: "FP-001", tc: "TC-001" }],
  });
  const fp = rows.find((row) => row.entryId === "FP-001");
  const mod = rows.find((row) => row.entryId === "MOD-001");
  assert.deepEqual(fp.tc, ["TC-001"]);
  assert.deepEqual(mod.tc, []);
});
