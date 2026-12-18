/**
 * NFR-ID registry and traceability helpers (TODO 52 / H2).
 *
 * The NFR metric table's `NFR-ID` column is the stable tracking key:
 *   NFR-ID -> P1 DFX response -> P2 MOD/IF/config -> test-plan measurement -> TC/command -> EV.
 * Indicator text may be polished (old text is kept as an alias in the ledger); IDs are never
 * reused and an active ID may only disappear after a CR.
 */
import type { NfrIdLedger, RequirementState } from "./types.js";
import { findSection, normalizeTitle, parseAllTables, parseFirstTable, tableCell, type MarkdownTable } from "./util.js";
import { issue, type ValidationIssue } from "./issues.js";
import { readArtifact } from "./store.js";

export interface NfrMetricRow {
  nfrId?: string;
  category: string;
  indicator: string;
  targetValue: string;
  measureMethod: string;
  applicability: string;
  priority: string;
  /** Simple design's design measure / P1 DFX response column. */
  response: string;
  applicable: boolean;
  raw: Record<string, string>;
}

export interface NfrTableParse {
  sectionFound: boolean;
  tableFound: boolean;
  hasIdColumn: boolean;
  rows: NfrMetricRow[];
}

export type NfrArtifactKind = "clarification" | "simple-design";

const NFR_SECTION_NAMES: Record<NfrArtifactKind, string[]> = {
  clarification: ["非功能指标", "非功能约束", "非功能需求"],
  "simple-design": ["NFR 与设计响应", "NFR 指标与设计响应", "非功能指标", "NFR 分析"],
};

export const NFR_ID_PATTERN = /^NFR-\d{3}$/;

/** Whether one header row has an NFR-ID column (tolerant of case, spacing and `编号` wording). */
export function hasNfrIdHeader(headers: string[]): boolean {
  return headers.some((header) => {
    const normalized = normalizeTitle(header).toLowerCase().replace(/[\s_-]/g, "");
    return (
      normalized === "nfrid" ||
      normalized === "nfr编号" ||
      normalized === "nfrmetricid" ||
      normalized === "nfr指标id"
    );
  });
}

function nfrIdCell(row: Record<string, string>): string {
  const key = Object.keys(row).find((header) => {
    const normalized = normalizeTitle(header).toLowerCase().replace(/[\s_-]/g, "");
    return normalized === "nfrid" || normalized === "nfr编号" || normalized === "nfrmetricid" || normalized === "nfr指标id";
  });
  return key ? row[key]?.trim() ?? "" : "";
}

/**
 * The NFR metric table of a deliverable: new-format (H3) sections carry an applicability review
 * table plus a metric table (headers include 指标 + 测量方法 and not 适用性); legacy sections have a
 * single combined table and fall back to the first table.
 */
export function nfrMetricTable(
  markdown: string,
  kind: NfrArtifactKind,
): { sectionFound: boolean; table?: MarkdownTable } {
  const section = findSection(markdown, NFR_SECTION_NAMES[kind]);
  if (!section) return { sectionFound: false };
  const tables = parseAllTables(section.body);
  const metricTable =
    tables.find((candidate) => {
      const headers = candidate.headers.map((header) => normalizeTitle(header));
      return (
        headers.some((header) => header.includes("指标")) &&
        headers.some((header) => header.includes("测量方法")) &&
        !headers.some((header) => header.includes("适用性"))
      );
    }) ?? parseFirstTable(section.body);
  return { sectionFound: true, ...(metricTable ? { table: metricTable } : {}) };
}

/** Parse the NFR metric table of a clarification / simple-design deliverable. */
export function parseNfrRows(markdown: string, kind: NfrArtifactKind): NfrTableParse {
  const located = nfrMetricTable(markdown, kind);
  if (!located.sectionFound) {
    return { sectionFound: false, tableFound: false, hasIdColumn: false, rows: [] };
  }
  const table = located.table;
  if (!table) {
    return { sectionFound: true, tableFound: false, hasIdColumn: false, rows: [] };
  }
  const hasIdColumn = hasNfrIdHeader(table.headers);
  const rows: NfrMetricRow[] = table.rows.map((row) => {
    const category = tableCell(row, "类别").trim();
    const indicator = tableCell(row, "指标").trim();
    const targetValue = tableCell(row, "目标值").trim();
    const measureMethod = tableCell(row, "测量方法").trim();
    const applicability =
      tableCell(row, "适用性/理由").trim() ||
      tableCell(row, "适用性").trim() ||
      tableCell(row, "理由").trim();
    const priority = tableCell(row, "优先级").trim();
    const response = tableCell(row, "设计措施").trim() || tableCell(row, "设计响应").trim();
    const notApplicable =
      /不适用/.test(applicability) || (kind === "simple-design" && /不适用/.test(response));
    const nfrId = hasIdColumn ? nfrIdCell(row) : "";
    return {
      ...(nfrId ? { nfrId } : {}),
      category,
      indicator,
      targetValue,
      measureMethod,
      applicability,
      priority,
      response,
      applicable: !notApplicable,
      raw: row,
    };
  });
  return { sectionFound: true, tableFound: true, hasIdColumn, rows };
}

export function nfrArtifactKindForState(state: RequirementState): NfrArtifactKind {
  return state.mode === "simple" ? "simple-design" : "clarification";
}

/** Parse the NFR table of the requirement's current design artifact (clarification / simple). */
export function nfrTableForState(state: RequirementState): NfrTableParse {
  const kind = nfrArtifactKindForState(state);
  const markdown = readArtifact(state.controlDir, state.id, kind) ?? "";
  if (!markdown.trim()) {
    return { sectionFound: false, tableFound: false, hasIdColumn: false, rows: [] };
  }
  return parseNfrRows(markdown, kind);
}

export type NfrRef =
  | { kind: "id"; id: string; row: NfrMetricRow }
  | { kind: "legacy-indicator"; indicator: string; row: NfrMetricRow; warning?: string };

/** All applicable NFR rows as references: ID refs when present, legacy indicator refs otherwise. */
export function nfrRefsFor(state: RequirementState): NfrRef[] {
  const table = nfrTableForState(state);
  const refs: NfrRef[] = [];
  for (const row of table.rows) {
    if (!row.applicable) continue;
    if (row.nfrId) {
      refs.push({ kind: "id", id: row.nfrId, row });
    } else if (row.indicator) {
      refs.push({
        kind: "legacy-indicator",
        indicator: row.indicator,
        row,
        warning: "旧 NFR 表无 NFR-ID（legacy）：请补充 NFR-ID 以使用稳定追踪主键。",
      });
    }
  }
  return refs;
}

export function nfrRowsFor(state: RequirementState): NfrMetricRow[] {
  return nfrTableForState(state).rows;
}

/** Applicable NFR IDs of the current design (empty for legacy tables / zero applicable). */
export function nfrIdsFor(state: RequirementState): string[] {
  const table = nfrTableForState(state);
  if (!table.hasIdColumn) return [];
  return table.rows.filter((row) => row.applicable && row.nfrId).map((row) => row.nfrId!);
}

/** Applicable NFR indicator texts (legacy compatible `nfrIndicators` data). */
export function nfrIndicatorsFor(state: RequirementState): string[] {
  const table = nfrTableForState(state);
  return table.rows
    .filter((row) => row.applicable && row.indicator)
    .map((row) => row.indicator);
}

/** Classify a reference string as a stable NFR-ID or a legacy indicator text. */
export function resolveNfrId(ref: string): { kind: "id" | "legacy"; value: string } {
  const value = String(ref ?? "").trim();
  return NFR_ID_PATTERN.test(value)
    ? { kind: "id", value }
    : { kind: "legacy", value };
}

export interface NfrCurrentEntry {
  id: string;
  category: string;
  indicator: string;
}

/** Current rows that carry a well-formed NFR-ID. */
export function nfrCurrentEntries(rows: NfrMetricRow[]): NfrCurrentEntry[] {
  const seen = new Set<string>();
  const entries: NfrCurrentEntry[] = [];
  for (const row of rows) {
    if (!row.nfrId || !NFR_ID_PATTERN.test(row.nfrId) || seen.has(row.nfrId)) continue;
    seen.add(row.nfrId);
    entries.push({ id: row.nfrId, category: row.category, indicator: row.indicator });
  }
  return entries;
}

function openCrId(state: RequirementState): string | undefined {
  return (state.changes ?? []).find((change) => change.status === "open")?.id;
}

/**
 * Sync the NFR-ID ledger inside the state lock after a successful clarification / simple-design
 * submission (or review approval). IDs are added once and never renumbered; indicator text changes
 * only extend aliases. When a CR is open, IDs missing from the new table are marked retired with
 * the CR id; without a CR they stay active so validation reports the unapproved deletion.
 */
export function syncNfrIdLedger(
  state: RequirementState,
  current: NfrCurrentEntry[],
  options: { crId?: string; now?: string } = {},
): { changed: boolean; ledger: NfrIdLedger } {
  const now = options.now ?? new Date().toISOString();
  const ledger: NfrIdLedger = state.nfrIdLedger ?? { schemaVersion: 1, entries: [] };
  const changedRef = { value: false };
  const crId = options.crId ?? openCrId(state);
  for (const entry of current) {
    const existing = ledger.entries.find((item) => item.id === entry.id);
    if (!existing) {
      ledger.entries.push({
        id: entry.id,
        category: entry.category,
        indicatorAliases: entry.indicator ? [entry.indicator] : [],
        status: "active",
        firstSeenAt: now,
      });
      changedRef.value = true;
      continue;
    }
    if (existing.status === "retired") continue;
    if (entry.indicator && !existing.indicatorAliases.includes(entry.indicator)) {
      existing.indicatorAliases.push(entry.indicator);
      changedRef.value = true;
    }
    if (existing.category !== entry.category && crId) {
      existing.category = entry.category;
      changedRef.value = true;
    }
  }
  if (crId) {
    const currentIds = new Set(current.map((entry) => entry.id));
    for (const existing of ledger.entries) {
      if (existing.status === "active" && !currentIds.has(existing.id)) {
        existing.status = "retired";
        existing.retiredAt = now;
        existing.retiredByCr = crId;
        changedRef.value = true;
      }
    }
  }
  if (changedRef.value || state.nfrIdLedger !== ledger) {
    state.nfrIdLedger = ledger;
    return { changed: changedRef.value, ledger };
  }
  return { changed: false, ledger };
}

/**
 * Ledger consistency checks: retired ID reuse, category change and deletion of an active ID without
 * an open CR. Pure over the state + current parsed table.
 */
export function nfrLedgerIssues(state: RequirementState, table: NfrTableParse): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const ledger = state.nfrIdLedger;
  if (!ledger || !table.hasIdColumn) return issues;
  const current = new Map<string, NfrMetricRow>();
  for (const row of table.rows) {
    if (row.nfrId && NFR_ID_PATTERN.test(row.nfrId) && !current.has(row.nfrId)) {
      current.set(row.nfrId, row);
    }
  }
  const cr = openCrId(state);
  for (const entry of ledger.entries) {
    const row = current.get(entry.id);
    if (entry.status === "retired") {
      if (row) {
        issues.push(
          issue(
            "ERR-NFR-033",
            {
              detail: `已退役的 ${entry.id} 再次出现（retiredByCr=${entry.retiredByCr ?? "未知"}）；NFR-ID 不复用，请分配新 ID。`,
            },
            "NFR-ID 台账",
          ),
        );
      }
      continue;
    }
    if (!row) {
      if (!cr) {
        issues.push(
          issue(
            "ERR-NFR-034",
            {
              detail: `NFR ${entry.id}（${entry.category}）从设计表中删除但未走 CR；删除 NFR 指标必须先由主控发起 req_change(open, impact="scope")。`,
            },
            "NFR-ID 台账",
          ),
        );
      }
      continue;
    }
    if (row.category && entry.category && row.category !== entry.category && !cr) {
      issues.push(
        issue(
          "ERR-NFR-033",
          {
            detail: `${entry.id} 的类别从「${entry.category}」变为「${row.category}」但未走 CR；类别改变须先发起变更请求。`,
          },
          "NFR-ID 台账",
        ),
      );
    }
  }
  return issues;
}
