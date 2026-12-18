import { findSection, normalizeTitle, parseAllTables, parseFirstTable, tableCell } from "./util.js";
import { issue } from "./issues.js";
import { readArtifact } from "./store.js";
const NFR_SECTION_NAMES = {
    clarification: [
        "非功能指标",
        "非功能约束",
        "非功能需求"
    ],
    "simple-design": [
        "NFR 与设计响应",
        "NFR 指标与设计响应",
        "非功能指标",
        "NFR 分析"
    ]
};
export const NFR_ID_PATTERN = /^NFR-\d{3}$/;
export function hasNfrIdHeader(headers) {
    return headers.some((header)=>{
        const normalized = normalizeTitle(header).toLowerCase().replace(/[\s_-]/g, "");
        return normalized === "nfrid" || normalized === "nfr编号" || normalized === "nfrmetricid" || normalized === "nfr指标id";
    });
}
function nfrIdCell(row) {
    const key = Object.keys(row).find((header)=>{
        const normalized = normalizeTitle(header).toLowerCase().replace(/[\s_-]/g, "");
        return normalized === "nfrid" || normalized === "nfr编号" || normalized === "nfrmetricid" || normalized === "nfr指标id";
    });
    return key ? row[key]?.trim() ?? "" : "";
}
export function nfrMetricTable(markdown, kind) {
    const section = findSection(markdown, NFR_SECTION_NAMES[kind]);
    if (!section) return {
        sectionFound: false
    };
    const tables = parseAllTables(section.body);
    const metricTable = tables.find((candidate)=>{
        const headers = candidate.headers.map((header)=>normalizeTitle(header));
        return headers.some((header)=>header.includes("指标")) && headers.some((header)=>header.includes("测量方法")) && !headers.some((header)=>header.includes("适用性"));
    }) ?? parseFirstTable(section.body);
    return {
        sectionFound: true,
        ...metricTable ? {
            table: metricTable
        } : {}
    };
}
export function parseNfrRows(markdown, kind) {
    const located = nfrMetricTable(markdown, kind);
    if (!located.sectionFound) {
        return {
            sectionFound: false,
            tableFound: false,
            hasIdColumn: false,
            rows: []
        };
    }
    const table = located.table;
    if (!table) {
        return {
            sectionFound: true,
            tableFound: false,
            hasIdColumn: false,
            rows: []
        };
    }
    const hasIdColumn = hasNfrIdHeader(table.headers);
    const rows = table.rows.map((row)=>{
        const category = tableCell(row, "类别").trim();
        const indicator = tableCell(row, "指标").trim();
        const targetValue = tableCell(row, "目标值").trim();
        const measureMethod = tableCell(row, "测量方法").trim();
        const applicability = tableCell(row, "适用性/理由").trim() || tableCell(row, "适用性").trim() || tableCell(row, "理由").trim();
        const priority = tableCell(row, "优先级").trim();
        const response = tableCell(row, "设计措施").trim() || tableCell(row, "设计响应").trim();
        const notApplicable = /不适用/.test(applicability) || kind === "simple-design" && /不适用/.test(response);
        const nfrId = hasIdColumn ? nfrIdCell(row) : "";
        return {
            ...nfrId ? {
                nfrId
            } : {},
            category,
            indicator,
            targetValue,
            measureMethod,
            applicability,
            priority,
            response,
            applicable: !notApplicable,
            raw: row
        };
    });
    return {
        sectionFound: true,
        tableFound: true,
        hasIdColumn,
        rows
    };
}
export function nfrArtifactKindForState(state) {
    return state.mode === "simple" ? "simple-design" : "clarification";
}
export function nfrTableForState(state) {
    const kind = nfrArtifactKindForState(state);
    const markdown = readArtifact(state.controlDir, state.id, kind) ?? "";
    if (!markdown.trim()) {
        return {
            sectionFound: false,
            tableFound: false,
            hasIdColumn: false,
            rows: []
        };
    }
    return parseNfrRows(markdown, kind);
}
export function nfrRefsFor(state) {
    const table = nfrTableForState(state);
    const refs = [];
    for (const row of table.rows){
        if (!row.applicable) continue;
        if (row.nfrId) {
            refs.push({
                kind: "id",
                id: row.nfrId,
                row
            });
        } else if (row.indicator) {
            refs.push({
                kind: "legacy-indicator",
                indicator: row.indicator,
                row,
                warning: "旧 NFR 表无 NFR-ID（legacy）：请补充 NFR-ID 以使用稳定追踪主键。"
            });
        }
    }
    return refs;
}
export function nfrRowsFor(state) {
    return nfrTableForState(state).rows;
}
export function nfrIdsFor(state) {
    const table = nfrTableForState(state);
    if (!table.hasIdColumn) return [];
    return table.rows.filter((row)=>row.applicable && row.nfrId).map((row)=>row.nfrId);
}
export function nfrIndicatorsFor(state) {
    const table = nfrTableForState(state);
    return table.rows.filter((row)=>row.applicable && row.indicator).map((row)=>row.indicator);
}
export function resolveNfrId(ref) {
    const value = String(ref ?? "").trim();
    return NFR_ID_PATTERN.test(value) ? {
        kind: "id",
        value
    } : {
        kind: "legacy",
        value
    };
}
export function nfrCurrentEntries(rows) {
    const seen = new Set();
    const entries = [];
    for (const row of rows){
        if (!row.nfrId || !NFR_ID_PATTERN.test(row.nfrId) || seen.has(row.nfrId)) continue;
        seen.add(row.nfrId);
        entries.push({
            id: row.nfrId,
            category: row.category,
            indicator: row.indicator
        });
    }
    return entries;
}
function openCrId(state) {
    return (state.changes ?? []).find((change)=>change.status === "open")?.id;
}
export function syncNfrIdLedger(state, current, options = {}) {
    const now = options.now ?? new Date().toISOString();
    const ledger = state.nfrIdLedger ?? {
        schemaVersion: 1,
        entries: []
    };
    const changedRef = {
        value: false
    };
    const crId = options.crId ?? openCrId(state);
    for (const entry of current){
        const existing = ledger.entries.find((item)=>item.id === entry.id);
        if (!existing) {
            ledger.entries.push({
                id: entry.id,
                category: entry.category,
                indicatorAliases: entry.indicator ? [
                    entry.indicator
                ] : [],
                status: "active",
                firstSeenAt: now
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
        const currentIds = new Set(current.map((entry)=>entry.id));
        for (const existing of ledger.entries){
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
        return {
            changed: changedRef.value,
            ledger
        };
    }
    return {
        changed: false,
        ledger
    };
}
export function nfrLedgerIssues(state, table) {
    const issues = [];
    const ledger = state.nfrIdLedger;
    if (!ledger || !table.hasIdColumn) return issues;
    const current = new Map();
    for (const row of table.rows){
        if (row.nfrId && NFR_ID_PATTERN.test(row.nfrId) && !current.has(row.nfrId)) {
            current.set(row.nfrId, row);
        }
    }
    const cr = openCrId(state);
    for (const entry of ledger.entries){
        const row = current.get(entry.id);
        if (entry.status === "retired") {
            if (row) {
                issues.push(issue("ERR-NFR-033", {
                    detail: `已退役的 ${entry.id} 再次出现（retiredByCr=${entry.retiredByCr ?? "未知"}）；NFR-ID 不复用，请分配新 ID。`
                }, "NFR-ID 台账"));
            }
            continue;
        }
        if (!row) {
            if (!cr) {
                issues.push(issue("ERR-NFR-034", {
                    detail: `NFR ${entry.id}（${entry.category}）从设计表中删除但未走 CR；删除 NFR 指标必须先由主控发起 req_change(open, impact="scope")。`
                }, "NFR-ID 台账"));
            }
            continue;
        }
        if (row.category && entry.category && row.category !== entry.category && !cr) {
            issues.push(issue("ERR-NFR-033", {
                detail: `${entry.id} 的类别从「${entry.category}」变为「${row.category}」但未走 CR；类别改变须先发起变更请求。`
            }, "NFR-ID 台账"));
        }
    }
    return issues;
}
