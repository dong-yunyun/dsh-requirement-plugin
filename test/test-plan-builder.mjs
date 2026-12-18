// Shared test helper: build a validating simple-mode test plan from a simple-design artifact.
// Used by the IMP-0038 (process cleanup) and IMP-0044 (async lifecycle) tests.
import {
  buildDesignRegistry,
  CONTRACT_ENTRY_KINDS,
  entriesOfKinds,
  EXISTENCE_ENTRY_KINDS,
} from "../lib/design-registry.js";
import { validateSimpleDesign } from "../lib/validation.js";
import { parseNfrRows } from "../lib/nfr-registry.js";
import { testPlanCoverage, testPlanTraversal } from "./fixtures.mjs";

export function simplePlanFor(design, options = {}) {
  const registry = buildDesignRegistry({ mode: "simple", simpleDesignMarkdown: design });
  const entries = registry.entries.map((entry) => entry.id);
  const tps = entriesOfKinds(registry, ["TP"]).map((entry) => entry.id);
  const reqs = entriesOfKinds(registry, ["REQ"]).map((entry) => entry.id);
  const nfrIndicators = validateSimpleDesign(design).data?.nfrIndicators ?? [];
  const tcRows = [];
  const coverageRows = [];
  tps.forEach((tp, index) => {
    const tc = `TC-${String(index + 1).padStart(3, "0")}`;
    const req = reqs[0] ?? "";
    tcRows.push(`| ${tc} | ${tp} / ${req} | 功能 | 无 | 执行 ${tp} | 符合预期 | P0 |`);
    coverageRows.push([tp, `TP / simple-design`, tc]);
  });
  if (tcRows.length === 0) {
    tcRows.push("| TC-001 | REQ-001 | 功能 | 无 | 执行主路径 | 符合预期 | P0 |");
  }
  for (const req of reqs) {
    if (!tcRows.some((row) => row.includes(`/ ${req}`) || row.includes(` ${req} `))) {
      tcRows.push(`| TC-${String(tcRows.length + 1).padStart(3, "0")} | ${req} | 验收 | 无 | 验收 ${req} | 符合预期 | P0 |`);
    }
  }
  const extraRows = options.extraTcRows ?? [];
  const allTcRows = [...tcRows, ...extraRows];
  const firstTc = "TC-001";
  const entriesCoverage = entries.map((id) =>
    coverageRows.find((row) => row[0] === id) ?? [id, "设计条目 / simple-design", firstTc],
  );
  const existence = entriesOfKinds(registry, EXISTENCE_ENTRY_KINDS).map((entry) => entry.id);
  const contract = entriesOfKinds(registry, CONTRACT_ENTRY_KINDS).map((entry) => entry.id);
  const nfrTable = parseNfrRows(design, "simple-design");
  const nfrApplicable = nfrTable.rows.filter((row) => row.applicable);
  const nfrHeader = nfrTable.hasIdColumn
    ? "| NFR-ID | 指标 | 验证方法 | 工具/数据 | 通过标准 |\n|---|---|---|---|---|"
    : "| 指标 | 验证方法 | 工具/数据 | 通过标准 |\n|---|---|---|---|";
  const nfrRows = nfrTable.hasIdColumn
    ? nfrApplicable
        .map((row) => `| ${row.nfrId} | ${row.indicator} | 测量 | 测试脚本 | 通过 |`)
        .join("\n")
    : nfrIndicators
        .map((indicator) => `| ${indicator} | 测量 | 测试脚本 | 通过 |`)
        .join("\n");
  const plan = `# 测试计划

## 1. 独立设计

从简易设计条目独立设计用例。

## 2. 测试范围

引用简易设计 design-simple.md。

## 3. NFR 验证方案

${nfrHeader}
${nfrRows || "| 无 | 不适用：无 NFR | — | — |"}

## 4. 测试用例

| ID | 对应TP/REQ | 类型 | 前置 | 步骤 | 预期 | 优先级 |
|---|---|---|---|---|---|---|
${allTcRows.join("\n")}

## 5. 与 P2 用例差异

简易模式无 P2 用例，本套用例补充异常与边界。

${testPlanCoverage({
  entries: entriesCoverage,
  existence,
  contract,
  tc: firstTc,
  evidence: "EV-001",
})}${testPlanTraversal(allTcRows.map((row) => row.split("|")[1].trim()))}`;
  return options.mutateLifecycleSection
    ? plan.replace(
        "不适用：无连接/会话/异步生命周期。",
        "已覆盖终态入口守卫与迟到/重复/乱序事件（见 TC）。",
      )
    : plan;
}
