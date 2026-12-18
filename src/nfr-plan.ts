/**
 * NFR test-plan measurement plan (TODO 53 / H4): parses the 8-column reproducible measurement
 * section (§3) plus the legacy 4/5-column table (kept for legacy/old plans with warnings) and
 * computes the per-NFR `planHash` used by evidence freshness (H5).
 */
import type { NfrMetricRow } from "./nfr-registry.js";
import {
  evidenceBlocker,
  formatEvidenceBlockers,
  type EvidenceBlocker,
} from "./evidence-model.js";
import { riskDomainRuleBlockers } from "./nfr-domains.js";
import { sha256, stableStringify } from "./util.js";
import { findSection, parseFirstTable, tableCell, normalizeTitle } from "./util.js";

export type NfrPlanEvidenceMode = "automated" | "review" | "manual";

export interface NfrPlanRow {
  nfrId: string;
  scenario: string;
  workload: string;
  environment: string;
  measurement: string;
  thresholdAndBaseline: string;
  execution: {
    raw: string;
    tcIds: string[];
    commandSlot: string;
    tool?: string;
    evidenceMode: NfrPlanEvidenceMode;
    environmentSlot?: string;
  };
  evidenceAndJudgment: {
    raw: string;
    rawOutput: string;
    autoOrManual?: NfrPlanEvidenceMode;
    failureHandling: string;
  };
  riskDomain?: string;
  priority?: string;
  legacy?: boolean;
  raw: Record<string, string>;
}

export interface NfrPlanContext {
  rows: NfrPlanRow[];
  byNfrId: Record<string, NfrPlanRow>;
  planHashByNfrId: Record<string, string>;
  planMarkdownHash: string;
  format: "v2" | "legacy";
}

export interface ParseNfrPlanOptions {
  priorities?: Record<string, string>;
  tcIds?: string[];
  enforced?: boolean;
  categories?: Record<string, string>;
}

const PLACEHOLDER = /^(无|待定|tbd|todo|n\/?a|—|-|暂无|略|同上|见上|不适用)$/i;

export function isPlanPlaceholder(value: string | undefined): boolean {
  const text = String(value ?? "").trim();
  if (!text) return true;
  if (PLACEHOLDER.test(text)) return true;
  return text.length < 2;
}

function hasColumn(headers: string[], word: string): boolean {
  const target = normalizeTitle(word);
  return headers.some((header) => normalizeTitle(header).includes(target));
}

/** Whether the §3 table uses the new H4 measurement-plan columns. */
export function isNewNfrPlanHeaders(headers: string[]): boolean {
  return (
    hasColumn(headers, "场景") &&
    (hasColumn(headers, "工作负载与数据") || hasColumn(headers, "工作负载")) &&
    (hasColumn(headers, "测量口径") || hasColumn(headers, "阈值与基线") || hasColumn(headers, "证据与判定"))
  );
}

/** TC ids declared in the test-plan TC table (§4 `测试用例`). */
export function planTcIds(markdown: string): string[] {
  const section = findSection(markdown, ["测试用例", "测试用例清单", "可执行 TC 清单"]);
  const table = section ? parseFirstTable(section.body) : undefined;
  const ids: string[] = [];
  for (const row of table?.rows ?? []) {
    const id = (tableCell(row, "ID") || tableCell(row, "TC") || tableCell(row, "TC-ID") || "").trim();
    if (/^TC-\d{3}$/.test(id) && !ids.includes(id)) ids.push(id);
  }
  // fallback: collect TC ids from the whole plan (legacy tables may name columns differently)
  if (ids.length === 0) {
    for (const match of markdown.matchAll(/\bTC-\d{3}\b/g)) {
      if (!ids.includes(match[0])) ids.push(match[0]);
    }
  }
  return ids;
}

function extractTcIds(text: string, knownTcIds?: string[]): string[] {
  const ids = [...new Set([...String(text ?? "").matchAll(/\bTC-\d{3}\b/g)].map((match) => match[0]))];
  if (knownTcIds && knownTcIds.length > 0) {
    return ids.filter((id) => knownTcIds.includes(id));
  }
  return ids;
}

function modeOf(text: string): NfrPlanEvidenceMode | undefined {
  const lower = text.toLowerCase();
  if (/manual|人工/.test(lower)) return "manual";
  if (/review|评审/.test(lower)) return "review";
  if (/automated|自动/.test(lower)) return "automated";
  return undefined;
}

function slotOf(text: string): string {
  if (/槽位\s*environment|slot\s*[:=]?\s*environment|environment\s*槽位/i.test(text)) return "environment";
  if (/槽位\s*nfr|slot\s*[:=]?\s*nfr|\bnfr\b/i.test(text)) return "nfr";
  if (/槽位\s*None|槽位\s*([A-Za-z]+)/.exec(text)) return /槽位\s*([A-Za-z]+)/.exec(text)![1];
  return "nfr";
}

function rowPlanHash(row: Omit<NfrPlanRow, "raw" | "legacy">): string {
  return sha256(
    stableStringify({
      nfrId: row.nfrId,
      scenario: row.scenario,
      workload: row.workload,
      environment: row.environment,
      measurement: row.measurement,
      thresholdAndBaseline: row.thresholdAndBaseline,
      execution: row.execution.raw,
      evidenceAndJudgment: row.evidenceAndJudgment.raw,
    }),
  );
}

/** Parse the test-plan §3 NFR measurement plan. */
export function parseNfrPlan(
  markdown: string,
  nfrRows: Array<Pick<NfrMetricRow, "nfrId" | "indicator" | "category"> & { applicable?: boolean }>,
  options: ParseNfrPlanOptions = {},
): {
  rows: NfrPlanRow[];
  byNfrId: Record<string, NfrPlanRow>;
  planHashByNfrId: Record<string, string>;
  planMarkdownHash: string;
  errors: EvidenceBlocker[];
  warnings: EvidenceBlocker[];
  format: "v2" | "legacy";
} {
  const errors: EvidenceBlocker[] = [];
  const warnings: EvidenceBlocker[] = [];
  const section = findSection(markdown, ["NFR 验证方案", "NFR验证", "非功能验证"]);
  const table = section ? parseFirstTable(section.body) : undefined;
  const planMarkdownHash = sha256(stableStringify(markdown));
  const rows: NfrPlanRow[] = [];
  const byNfrId: Record<string, NfrPlanRow> = {};
  const planHashByNfrId: Record<string, string> = {};
  if (!table) {
    return { rows, byNfrId, planHashByNfrId, planMarkdownHash, errors, warnings, format: "legacy" };
  }
  const newFormat = isNewNfrPlanHeaders(table.headers);
  const applicable = nfrRows.filter((row) => row.applicable !== false && (row.nfrId || row.indicator));
  const knownTcIds = options.tcIds && options.tcIds.length > 0 ? options.tcIds : planTcIds(markdown);
  for (const row of table.rows) {
    const idCell = (tableCell(row, "NFR-ID") || tableCell(row, "ID") || Object.values(row)[0] || "").trim();
    const nfrId = /^NFR-\d{3}$/.test(idCell) ? idCell : "";
    const scenario = tableCell(row, "场景").trim();
    const workload = tableCell(row, "工作负载与数据").trim() || tableCell(row, "工作负载").trim();
    const environment = tableCell(row, "环境").trim();
    const measurement = tableCell(row, "测量口径").trim();
    const thresholdAndBaseline =
      tableCell(row, "阈值与基线").trim() || tableCell(row, "阈值").trim();
    const executionRaw =
      tableCell(row, "执行映射").trim() ||
      [tableCell(row, "验证方法").trim(), tableCell(row, "工具/数据").trim()].filter(Boolean).join("；");
    const evidenceRaw =
      tableCell(row, "证据与判定").trim() ||
      [tableCell(row, "证据模式").trim(), tableCell(row, "通过标准").trim()].filter(Boolean).join("；");
    const priority = (nfrId && options.priorities?.[nfrId]) || tableCell(row, "优先级").trim() || undefined;
    const category =
      (nfrId && options.categories?.[nfrId]) ||
      nfrRows.find((item) => item.nfrId === nfrId || item.indicator === idCell)?.category ||
      tableCell(row, "类别").trim();
    const declaredMode = modeOf(evidenceRaw) ?? modeOf(executionRaw);
    const evidenceMode = declaredMode ?? (newFormat ? undefined : "automated");
    const effectiveRow: NfrPlanRow = {
      nfrId: nfrId || idCell,
      scenario: scenario || (newFormat ? "" : tableCell(row, "验证方法").trim()),
      workload,
      environment,
      measurement: measurement || (newFormat ? "" : tableCell(row, "工具/数据").trim()),
      thresholdAndBaseline: thresholdAndBaseline || (newFormat ? "" : tableCell(row, "通过标准").trim()),
      execution: {
        raw: executionRaw,
        tcIds: extractTcIds(executionRaw, options.tcIds && options.tcIds.length > 0 ? options.tcIds : undefined),
        commandSlot: slotOf(executionRaw),
        tool: tableCell(row, "工具/数据").trim() || undefined,
        evidenceMode: evidenceMode ?? "automated",
        ...(slotOf(executionRaw) === "environment" ? { environmentSlot: "environment" } : {}),
      },
      evidenceAndJudgment: {
        raw: evidenceRaw,
        rawOutput: evidenceRaw,
        ...(evidenceMode ? { autoOrManual: evidenceMode } : {}),
        failureHandling: /失败|阻断|评审|升级|不可测/.test(evidenceRaw) ? evidenceRaw : "",
      },
      ...(category ? { riskDomain: category } : {}),
      ...(priority ? { priority } : {}),
      ...(newFormat ? {} : { legacy: true }),
      raw: row,
      ...(declaredMode ? { declaredMode } : {}),
    } as NfrPlanRow & { declaredMode?: NfrPlanEvidenceMode };
    if (nfrId && byNfrId[nfrId]) {
      if (newFormat) errors.push(evidenceBlocker("ERR-NFR-040", `NFR ${nfrId} 在测试计划 §3 出现重复行。`));
      continue;
    }
    if (nfrId) {
      byNfrId[nfrId] = effectiveRow;
      planHashByNfrId[nfrId] = rowPlanHash(effectiveRow);
    }
    rows.push(effectiveRow);
  }
  if (!newFormat) {
    warnings.push(
      evidenceBlocker(
        "ERR-NFR-040",
        "测试计划 §3 使用旧列格式（指标|验证方法|工具/数据|通过标准）：legacy 兼容并告警；新需求请升级为八列测量方案（NFR-ID|场景|工作负载与数据|环境|测量口径|阈值与基线|执行映射|证据与判定）。",
      ),
    );
    return { rows, byNfrId, planHashByNfrId, planMarkdownHash, errors, warnings, format: "legacy" };
  }
  // row coverage: every applicable NFR must have exactly one row
  for (const metric of applicable) {
    const id = metric.nfrId ?? "";
    if (!id) continue;
    if (!byNfrId[id]) {
      errors.push(evidenceBlocker("ERR-NFR-040", `测试计划 §3 缺少适用 NFR ${id} 的测量方案行。`));
    }
  }
  for (const row of rows) {
    if (/^NFR-\d{3}$/.test(row.nfrId) && !applicable.some((metric) => metric.nfrId === row.nfrId)) {
      errors.push(evidenceBlocker("ERR-NFR-035", `测试计划 §3 引用了不适用/不存在的 NFR-ID ${row.nfrId}。`));
    }
  }
  for (const row of rows) {
    const priority = row.priority ?? options.priorities?.[row.nfrId] ?? "required";
    const observational = priority === "observational";
    const required: Array<[string, string]> = observational
      ? [
          ["场景", row.scenario],
          ["执行映射", row.execution.raw],
          ["证据与判定", row.evidenceAndJudgment.raw],
        ]
      : [
          ["场景", row.scenario],
          ["工作负载与数据", row.workload],
          ["环境", row.environment],
          ["测量口径", row.measurement],
          ["阈值与基线", row.thresholdAndBaseline],
          ["执行映射", row.execution.raw],
          ["证据与判定", row.evidenceAndJudgment.raw],
        ];
    for (const [label, value] of required) {
      if (isPlanPlaceholder(value)) {
        errors.push(evidenceBlocker("ERR-NFR-040", `NFR ${row.nfrId} 测量方案缺少/占位字段：${label}。`));
      }
    }
    if (!observational) {
      const threshold = row.thresholdAndBaseline;
      const hasOperator = /(<=|>=|<|>|==|≤|≥)\s*\d/.test(threshold);
      const noBaselineWithReason = /首次无基线/.test(threshold) && threshold.length >= 10;
      const relativeBudget = /(允许|相对|回归|预算).*(%|ms|倍|差值)/.test(threshold);
      if (!hasOperator && !relativeBudget && !noBaselineWithReason) {
        errors.push(
          evidenceBlocker("ERR-NFR-040", `NFR ${row.nfrId}「阈值与基线」必须含比较符与绝对阈值，或相对回归预算，或写明「首次无基线」理由。`),
        );
      }
    }
    // execution mapping
    const tcIds = row.execution.tcIds;
    if (tcIds.length === 0) {
      errors.push(evidenceBlocker("ERR-NFR-044", `NFR ${row.nfrId} 执行映射必须绑定至少一个测试计划 TC-ID（不能只写“功能测试”）。`));
    } else if (knownTcIds.length > 0) {
      for (const tcId of tcIds) {
        if (!knownTcIds.includes(tcId)) {
          errors.push(evidenceBlocker("ERR-NFR-044", `NFR ${row.nfrId} 执行映射引用了测试计划中不存在的 TC ${tcId}。`));
        }
      }
    }
    if (!newFormat || (!/自动化|自动|review|评审|manual|人工|槽位|nfr|environment/i.test(row.execution.raw))) {
      errors.push(evidenceBlocker("ERR-NFR-044", `NFR ${row.nfrId} 执行映射缺少槽位/证据模式。`));
    }
    if (!observational && !(row as NfrPlanRow & { declaredMode?: string }).declaredMode) {
      errors.push(evidenceBlocker("ERR-NFR-044", `NFR ${row.nfrId} 执行映射缺少证据模式（automated/review/manual）。`));
    }
    if (row.execution.commandSlot === "environment" && !/environment/.test(row.execution.raw)) {
      errors.push(evidenceBlocker("ERR-NFR-044", `NFR ${row.nfrId} environment 槽位声明无效。`));
    }
    if (!observational && priority === "release-blocker" && row.execution.evidenceMode === "manual") {
      const accepted = /ESC|接受/.test(row.evidenceAndJudgment.raw);
      if (!accepted) {
        errors.push(
          evidenceBlocker("ERR-NFR-040", `NFR ${row.nfrId} 为 release-blocker 且 manual 证据模式：必须写明残余风险由真人 ESC 接受。`),
        );
      }
    }
    if (!observational) {
      const domainCategory = options.categories?.[row.nfrId] ?? (row.riskDomain ?? "");
      const domainBlockers = riskDomainRuleBlockers({
        nfrId: row.nfrId,
        category: domainCategory,
        workload: row.workload,
        environment: row.environment,
        measurement: row.measurement,
        thresholdAndBaseline: row.thresholdAndBaseline,
        evidenceAndJudgment: row.evidenceAndJudgment.raw,
        execution: row.execution,
        text: Object.values(row.raw).join(" "),
      });
      errors.push(...domainBlockers);
    }
  }
  return { rows, byNfrId, planHashByNfrId, planMarkdownHash, errors, warnings, format: "v2" };
}

/** Convenience wrapper: format blockers as plain strings (validation/gate compatibility layer). */
export function nfrPlanBlockerStrings(errors: EvidenceBlocker[]): string[] {
  return formatEvidenceBlockers(errors);
}
