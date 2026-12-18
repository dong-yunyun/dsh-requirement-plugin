// Shared test helper: build a validating simple-mode test plan from a simple-design artifact.
// Used by the IMP-0038 (process cleanup) and IMP-0044 (async lifecycle) tests.
import {
  buildDesignRegistry,
  CONTRACT_ENTRY_KINDS,
  entriesOfKinds,
  EXISTENCE_ENTRY_KINDS,
} from "../lib/design-registry.js";
import { buildTestPointCatalog } from "../lib/test-points.js";
import { withSectionMode } from "../lib/section-matcher.js";
import { validateSimpleDesign } from "../lib/validation.js";
import { parseNfrRows } from "../lib/nfr-registry.js";
import { testPlanCoverage, testPlanTraversal } from "./fixtures.mjs";

export const DETERMINISM_SECTION_MD = `## 15. 执行环境与确定性

| 项 | 值/要求 |
|---|---|
| 环境 | Node 22 本地执行 |
| 依赖与版本 | package-lock.json 固定 |
| 数据快照 | 测试内临时数据，每个用例独立生成 |
| 随机种子 | 固定 seed=42 |
| 时间/时区/时钟 | 使用固定时间注入（UTC） |
| 并发/隔离 | 串行执行，独立临时目录，无共享端口 |
| 独立重跑 | 每条 TC 可按单文件 node --test 单独运行 |
| 清理 | 用例结束删除临时目录并断言无残留 |

`;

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
})}${testPlanTraversal(allTcRows.map((row) => row.split("|")[1].trim()))}${DETERMINISM_SECTION_MD}`;
  return options.mutateLifecycleSection
    ? plan.replace(
        "不适用：无连接/会话/异步生命周期。",
        "已覆盖终态入口守卫与迟到/重复/乱序事件（见 TC）。",
      )
    : plan;
}

/**
 * Build a compliant enforced (test-design isolation) test plan: one strong-oracle TC per TDP,
 * 9-column TC table, design-basis three lines, NFR verification table and the existing coverage
 * matrices. Returns the markdown plus the frozen TC/TDP ids for downstream test code/report.
 */
export function buildEnforcedPlan({
  mode = "standard",
  clarificationMd = "",
  p1Md = "",
  p2Md = "",
  simpleDesignMd = "",
  materialDigest = "0".repeat(64),
  nfr = [],
}) {
  const registry = withSectionMode("enforced", () =>
    buildDesignRegistry({
      mode,
      clarificationMarkdown: clarificationMd,
      p1Markdown: p1Md,
      p2Markdown: p2Md,
      simpleDesignMarkdown: simpleDesignMd,
    }),
  );
  const catalog = buildTestPointCatalog({
    mode,
    clarificationMarkdown: clarificationMd,
    p1Markdown: p1Md,
    p2Markdown: p2Md,
    simpleDesignMarkdown: simpleDesignMd,
    registry,
  });
  if (catalog.errors.length > 0) throw new Error("catalog errors: " + catalog.errors.join(" | "));
  const esc = (value) => String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  const entryTc = new Map();
  const rows = [];
  let seq = 0;
  for (const point of catalog.points) {
    seq += 1;
    const tcId = `TC-${String(seq).padStart(3, "0")}`;
    const refs = new Set(point.sourceEntryIds.filter((id) => /^(REQ|TP|FP)-/.test(id)));
    if (refs.size === 0) refs.add("REQ-001");
    rows.push({ tcId, point, refs });
    for (const id of point.sourceEntryIds) if (!entryTc.has(id)) entryTc.set(id, tcId);
  }
  // Every REQ/TP/FP must be referenced by at least one TC.
  const referenced = new Set();
  for (const row of rows) for (const id of row.refs) referenced.add(id);
  const distribute = (ids) => {
    for (const id of ids) {
      if (referenced.has(id)) continue;
      const target = rows.find((row) => row.point.kind === "acceptance") ?? rows[0];
      if (!target) continue;
      target.refs.add(id);
      referenced.add(id);
    }
  };
  distribute(entriesOfKinds(registry, ["REQ"]).map((entry) => entry.id));
  distribute(entriesOfKinds(registry, ["TP"]).map((entry) => entry.id));
  distribute(entriesOfKinds(registry, ["FP"]).map((entry) => entry.id));
  const tcIds = rows.map((row) => row.tcId);
  const tcRows = rows.map(({ tcId, point, refs }) => {
    const positive = `断言 ${point.observableOracle} 成立（返回/显示符合设计，对应 ${point.id} 设计陈述）`;
    const negative = `${point.boundaryOrNegative}；实现缺失或输入非法时断言失败（抛出错误或断言不成立，对应 ${point.id}）`;
    const priority = /^P\d$/.test(point.priority) ? point.priority : "P0";
    const refCell = [...refs].join(" / ");
    return `| ${tcId} | ${esc(refCell)} | ${point.id} | ${esc(positive)} | ${esc(negative)} | ${point.evidenceMode} | 无 | 按 ${point.id} 设计测试点（${esc(point.sourceSection)}）执行并断言正向与反向 oracle | ${priority} |`;
  });
  const allEntries = registry.entries.map((entry) => [
    entry.id,
    `${entry.kind} / ${entry.source}`,
    entryTc.get(entry.id) ?? tcIds[0],
  ]);
  const existence = entriesOfKinds(registry, EXISTENCE_ENTRY_KINDS).map((entry) => [
    entry.id,
    "存在且可观察（缺实现时用例失败）",
    "自动化存在性/负向断言",
    entryTc.get(entry.id) ?? tcIds[0],
  ]);
  const contract = entriesOfKinds(registry, CONTRACT_ENTRY_KINDS).map((entry) => {
    const row = entry.row ?? {};
    const producer = row["生产端"] || row["签名"] || entry.id;
    const transport = row["传输/承载"] || row["传输帧"] || row["传输"] || row["返回值"] || "函数返回值";
    const consumer = row["消费端"] || row["消费/断言"] || row["消费"] || "调用方断言";
    return [entry.id, producer, transport, consumer, entryTc.get(entry.id) ?? tcIds[0]];
  });
  const nfrRows = nfr
    .map((item) => {
      const method = item.evidenceMode === "review" ? `${item.measureMethod}（代码评审/结构测试）` : item.measureMethod;
      return `| ${item.id} | ${esc(item.indicator)} | ${esc(method)} | 测试脚本 | ${esc(item.targetValue)} | ${item.evidenceMode} | ${item.priority ?? "observational"} |`;
    })
    .join("\n");
  const plan = `# 测试计划

## 1. 独立设计

- 设计依据：设计件版本与 sha256 前缀（${mode} 模式，由设计件确定性构建）
- 设计测试点目录摘要：sha256=${catalog.digest.slice(0, 16)}
- 设计侧材料摘要：sha256=${materialDigest.slice(0, 16)}

从设计侧材料（req_test_basis 交付）与设计测试点目录独立设计；不引用实现。

## 2. 测试范围

引用澄清件/设计件与设计测试点目录（TDP）。

## 3. NFR 验证方案

${nfrRows ? `| NFR-ID | 指标 | 验证方法 | 工具/数据 | 通过标准 | 证据模式 | 优先级 |\n|---|---|---|---|---|---|---|\n${nfrRows}` : "零适用（经逐类挑战确认；记录见 state.nfrApplicability）"}

## 4. 测试用例

| ID | 对应TP/REQ | 设计测试点 | 正向 oracle | 反向/边界 oracle | 证据模式 | 前置 | 步骤 | 优先级 |
|---|---|---|---|---|---|---|---|---|
${tcRows.join("\n")}

## 5. 与 P2 用例差异

独立按 TDP 设计，补充反向/边界与存在性断言。

${testPlanCoverage({
  entries: allEntries,
  existence,
  contract,
  tc: tcIds[0],
  evidence: "EV-001",
})}${testPlanTraversal(tcIds)}
${DETERMINISM_SECTION_MD}## 14. 冻结与变更

本计划提交后即冻结；测试实现者不得修改；重新计划由主控调用 req_test_design(reopen_plan)。
`;
  return {
    markdown: plan,
    tcIds,
    tdpIds: catalog.points.map((point) => point.id),
    catalogDigest: catalog.digest,
    points: catalog.points,
  };
}
