/**
 * TC execution evidence validation (TODO 47): every frozen TC must end as a valid pass, a blocking
 * fail, or an unexecuted item accepted by a human escalation; evidence IDs must exist, be
 * non-baseline, exit 0, current fingerprint and map to the TC (structured result first, human
 * mapping note as fallback). The final verdict is derived from structured state, never a
 * `PASS|通过` substring.
 */
import type {
  Evidence,
  NfrApplicabilityMetricRow,
  RequirementState,
} from "./types.js";
import type { EvidenceMode } from "./test-points.js";
import type { TestDesignPointKind } from "./test-points.js";
import {
  canonicalAcceptanceKey,
  effectiveAcceptedKeys,
  escalationAcceptsKey,
} from "./escalation-match.js";
import { findSection, parseFirstTable, tableCell, normalizeTitle } from "./util.js";
import { tcIdMatches } from "./test-tc-map.js";

export type TcFinal = "pass" | "fail" | "not-run-accepted" | "invalid";

export interface TcEvidenceVerdict {
  tcId: string;
  final: TcFinal;
  evidenceIds: string[];
  reasons: string[];
}

export interface TestCaseEvidenceInput {
  state: RequirementState;
  reportMarkdown: string;
  frozenTcIds: string[];
  currentFingerprint: string | undefined;
  enforced: boolean;
  evidenceModes?: Record<string, EvidenceMode>;
  tdpKindsByTc?: Record<string, TestDesignPointKind[]>;
  /** Applicable NFR evidence indicators (only these require kind="nfr"). */
  nfrEvidenceIndicators?: string[];
}

export interface ParsedEvidenceSummary {
  reliable?: boolean;
  cases?: Array<{ id?: string; name?: string; file?: string; status?: string }>;
}

const TC_EVIDENCE_KINDS = new Set(["functional", "test", "unit", "targeted", "smoke", "nfr"]);
const PLACEHOLDER_NOTE = /^(同上|见上|见文档|见报告|见上文|同前|无|n\/?a|-|—|略|已映射|见证据)$/i;

export function strictOutcome(status: string): "pass" | "fail" | "not_run" | "unknown" {
  const text = (status ?? "")
    .replace(/[*_`~]/g, "")
    .replace(/[。.]+$/g, "")
    .trim()
    .toLowerCase();
  if (/^(通过|pass|passed)$/.test(text)) return "pass";
  if (/^(失败|不通过|未通过|fail|failed)$/.test(text)) return "fail";
  if (/^(未执行|未运行|not[- ]?run|not run)$/.test(text)) return "not_run";
  return "unknown";
}

export function parseReportEvidenceCell(cell: string): { evIds: string[]; mappingNote: string } {
  const text = cell ?? "";
  const evIds: string[] = [];
  for (const match of text.matchAll(/\bEV-\d{3}\b/g)) {
    if (!evIds.includes(match[0])) evIds.push(match[0]);
  }
  const mappingNote = text.replace(/\bEV-\d{3}\b/g, " ").replace(/[;；,，|]+/g, " ").trim();
  return { evIds, mappingNote };
}

function parsedSummaryOf(ev: Evidence): ParsedEvidenceSummary | undefined {
  const value = (ev as Evidence & { parsedSummary?: ParsedEvidenceSummary }).parsedSummary;
  return value && typeof value === "object" ? value : undefined;
}

export function evidenceMapsTc(
  ev: Evidence,
  tcId: string,
): "structured-pass" | "structured-fail" | "structured-other" | "unmapped" {
  const summary = parsedSummaryOf(ev);
  if (!summary || summary.reliable === false || !Array.isArray(summary.cases)) return "unmapped";
  const matched = summary.cases.filter((entry) =>
    [entry.id, entry.name, entry.file].some((value) => typeof value === "string" && tcIdMatches(value, tcId)),
  );
  if (matched.length === 0) return "unmapped";
  const statuses = matched.map((entry) => String(entry.status ?? "").toLowerCase());
  if (statuses.every((status) => status === "passed" || status === "pass")) return "structured-pass";
  if (statuses.some((status) => ["failed", "fail", "error", "skipped", "skip", "pending"].includes(status))) {
    return "structured-fail";
  }
  return "structured-other";
}

function meaningfulNote(note: string): boolean {
  const trimmed = note.trim();
  if (trimmed.length < 8) return false;
  if (PLACEHOLDER_NOTE.test(trimmed)) return false;
  // Must reference a concrete test/location/assertion rather than generic prose.
  return /[A-Za-z0-9_.\-/]|断言|返回|抛出|等于|包含|匹配|选择器|路由|错误码/.test(trimmed);
}

interface ReportRow {
  result?: string;
  plan?: string;
  actual?: string;
  evidenceCell: string;
  mappingCell: string;
  escalationCell: string;
  keyCell: string;
}

function parseReportRows(markdown: string): Map<string, ReportRow> {
  const rows = new Map<string, ReportRow>();
  const resultSection = findSection(markdown, ["用例结果"]);
  if (resultSection) {
    const table = parseFirstTable(resultSection.body);
    for (const row of table?.rows ?? []) {
      const tc = tableCell(row, "TC").trim();
      if (!tc) continue;
      const existing = rows.get(tc) ?? { evidenceCell: "", mappingCell: "", escalationCell: "", keyCell: "" };
      existing.result = tableCell(row, "结果").trim();
      rows.set(tc, existing);
    }
  }
  const planSection = findSection(markdown, ["计划 vs 实际执行"]);
  if (planSection) {
    const table = parseFirstTable(planSection.body);
    for (const row of table?.rows ?? []) {
      const tc = tableCell(row, "TC").trim();
      if (!tc) continue;
      const existing = rows.get(tc) ?? { evidenceCell: "", mappingCell: "", escalationCell: "", keyCell: "" };
      existing.plan = tableCell(row, "计划").trim();
      existing.actual = tableCell(row, "实际结果").trim();
      existing.evidenceCell = tableCell(row, "证据ID").trim() || tableCell(row, "证据").trim();
      existing.mappingCell =
        tableCell(row, "证据映射/说明").trim() ||
        tableCell(row, "证据映射").trim() ||
        tableCell(row, "映射/说明").trim();
      existing.escalationCell = tableCell(row, "升级ID").trim();
      existing.keyCell = tableCell(row, "接受项键").trim();
      rows.set(tc, existing);
    }
  }
  return rows;
}

/** TCs covered by a resolved, item-accepting human escalation in the report's uncovered table. */
function acceptedTcsFromReport(markdown: string, state: RequirementState): Set<string> {
  const accepted = new Set<string>();
  const section = findSection(markdown, ["未覆盖/未自动化条目"]);
  const table = section ? parseFirstTable(section.body) : undefined;
  for (const row of table?.rows ?? []) {
    const item = tableCell(row, "条目").trim();
    const escalationCell = tableCell(row, "升级ID").trim();
    const keyCell = tableCell(row, "接受项键").trim();
    const tcIds = [...item.matchAll(/\bTC-\d{3}\b/g)].map((match) => match[0]);
    const escIds = [...escalationCell.matchAll(/\bESC-\d{3}\b/g)].map((match) => match[0]);
    for (const tcId of tcIds) {
      const keyDeclared = !keyCell || /^(—|-|无|n\/?a)$/i.test(keyCell) || keyCell.includes(tcId);
      for (const escId of escIds) {
        const escalation = (state.escalations ?? []).find((entry) => entry.id === escId);
        if (!escalation || escalation.status !== "resolved") continue;
        const parsed = canonicalAcceptanceKey(tcId);
        if (!parsed) continue;
        const keys = effectiveAcceptedKeys(escalation);
        if (keys.includes(parsed.canonical) || escalationAcceptsKey(escalation, tcId)) {
          if (keyDeclared) accepted.add(tcId);
        }
      }
    }
  }
  // Also: per-row escalation directly on the plan-vs-actual row with a key cell naming the TC.
  for (const row of table?.rows ?? []) void row;
  const planSection = findSection(markdown, ["计划 vs 实际执行"]);
  const planTable = planSection ? parseFirstTable(planSection.body) : undefined;
  for (const row of planTable?.rows ?? []) {
    const tcId = tableCell(row, "TC").trim();
    const escIds = [...tableCell(row, "升级ID").matchAll(/\bESC-\d{3}\b/g)].map((match) => match[0]);
    const keyCell = tableCell(row, "接受项键").trim();
    for (const escId of escIds) {
      const escalation = (state.escalations ?? []).find((entry) => entry.id === escId);
      if (!escalation || escalation.status !== "resolved") continue;
      const keyOk = keyCell ? keyCell.includes(tcId) : true;
      if (keyOk && escalationAcceptsKey(escalation, tcId)) accepted.add(tcId);
    }
  }
  return accepted;
}

/**
 * Validate reported results/evidence for every frozen TC. Returns errors/warnings, per-TC
 * verdicts and the structured final verdict.
 */
export function testCaseEvidenceBlockers(input: TestCaseEvidenceInput): {
  errors: string[];
  warnings: string[];
  verdicts: TcEvidenceVerdict[];
  finalVerdict: "pass" | "fail";
} {
  const { state, reportMarkdown, frozenTcIds, currentFingerprint, enforced } = input;
  const errors: string[] = [];
  const warnings: string[] = [];
  const verdicts: TcEvidenceVerdict[] = [];
  const push = (enforcedError: string, legacyWarning?: string) => {
    if (enforced) errors.push(enforcedError);
    else warnings.push(legacyWarning ?? enforcedError);
  };
  const rowMap = parseReportRows(reportMarkdown);
  const accepted = acceptedTcsFromReport(reportMarkdown, state);

  for (const tcId of frozenTcIds) {
    const row = rowMap.get(tcId);
    const reasons: string[] = [];
    const evidenceIds: string[] = [];
    if (!row) {
      push(`[ERR-TEST-033] 测试报告缺少冻结用例 ${tcId} 的用例结果/计划 vs 实际执行行。`);
      verdicts.push({ tcId, final: "invalid", evidenceIds, reasons: ["缺少报告行"] });
      continue;
    }
    const resultOutcome = strictOutcome(row.result ?? "");
    const actualOutcome = strictOutcome(row.actual ?? "");
    if (row.result !== undefined && resultOutcome === "unknown") {
      push(`[ERR-TEST-070] 用例结果 ${tcId} 结果「${row.result}」非严格枚举（通过/失败/未执行）。`);
    }
    if (row.actual !== undefined && actualOutcome === "unknown") {
      push(`[ERR-TEST-070] 计划 vs 实际执行 ${tcId} 实际结果「${row.actual}」非严格枚举（通过/失败/未执行）。`);
    }
    if (resultOutcome === "fail" || actualOutcome === "fail") {
      errors.push(`[ERR-EVID-022] 冻结用例 ${tcId} 实际结果为失败，不能通过。`);
      verdicts.push({ tcId, final: "fail", evidenceIds, reasons: ["实际失败"] });
      continue;
    }
    const isNotRun = resultOutcome === "not_run" || actualOutcome === "not_run";
    if (isNotRun) {
      if (accepted.has(tcId)) {
        verdicts.push({ tcId, final: "not-run-accepted", evidenceIds, reasons: ["未执行但获真人接受"] });
      } else {
        errors.push(`[ERR-TEST-008] 冻结用例 ${tcId} 未执行，且未关联已解决且明确接受该 TC 的升级记录（ESC）。`);
        verdicts.push({ tcId, final: "invalid", evidenceIds, reasons: ["未执行未接受"] });
      }
      continue;
    }
    if (resultOutcome !== "pass" || actualOutcome !== "pass") {
      push(`[ERR-EVID-021] 冻结用例 ${tcId} 未给出通过结果（结果=${row.result ?? "缺"}，实际=${row.actual ?? "缺"}）。`);
      verdicts.push({ tcId, final: "invalid", evidenceIds, reasons: ["无通过结果"] });
      continue;
    }
    // pass: validate evidence + mapping
    const { evIds: cellEvs, mappingNote: cellNote } = parseReportEvidenceCell(row.evidenceCell);
    const mergedEvs = [...new Set([...cellEvs, ...parseReportEvidenceCell(row.mappingCell).evIds])];
    const mappingNote = [cellNote, row.mappingCell.replace(/\bEV-\d{3}\b/g, " ").trim()]
      .filter(Boolean)
      .join("；")
      .trim();
    if (mergedEvs.length === 0) {
      push(`[ERR-EVID-020] 冻结用例 ${tcId} 缺少证据 ID（EV-xxx）。`);
      verdicts.push({ tcId, final: "invalid", evidenceIds, reasons: ["缺少 EV"] });
      continue;
    }
    let passed = true;
    let hasStructuredPass = false;
    let hasNfrEvidence = false;
    const notes: string[] = [];
    for (const evId of mergedEvs) {
      evidenceIds.push(evId);
      const ev = state.evidence.find((item) => item.id === evId);
      if (!ev) {
        push(`[ERR-EVID-020] 冻结用例 ${tcId} 的证据 ${evId} 不存在。`);
        passed = false;
        continue;
      }
      if (ev.baseline) {
        push(`[ERR-EVID-020] 冻结用例 ${tcId} 的证据 ${evId} 是基线证据，不能作为变更后 TC 证据。`);
        passed = false;
      }
      if (ev.exitCode !== 0) {
        push(`[ERR-EVID-020] 冻结用例 ${tcId} 的证据 ${evId} 退出码为 ${ev.exitCode}（非 0）。`);
        passed = false;
      }
      if (currentFingerprint && ev.fingerprint !== currentFingerprint) {
        push(`[ERR-EVID-020] 冻结用例 ${tcId} 的证据 ${evId} 指纹不是当前代码指纹（旧证据）。`);
        passed = false;
      }
      if (!TC_EVIDENCE_KINDS.has(ev.kind)) {
        push(`[ERR-EVID-020] 冻结用例 ${tcId} 的证据 ${evId} 类型 ${ev.kind} 不能作为 TC 执行证据（可用 functional/test/unit/targeted/smoke/nfr）。`);
        passed = false;
      }
      if (ev.kind === "nfr") hasNfrEvidence = true;
      const summary = parsedSummaryOf(ev);
      if (summary && summary.reliable === false) {
        errors.push(`[ERR-EVID-004] 证据 ${evId} 的结构化测试结果不可靠（reliable=false），不能用于判定 TC ${tcId}。`);
        passed = false;
        continue;
      }
      const mapped = evidenceMapsTc(ev, tcId);
      if (mapped === "structured-pass") {
        hasStructuredPass = true;
      } else if (mapped === "structured-fail" || mapped === "structured-other") {
        errors.push(`[ERR-EVID-022] 证据 ${evId} 的结构化结果对 TC ${tcId} 为失败/跳过/其他状态，但报告称通过。`);
        passed = false;
      } else {
        // unmapped: manual mapping note required (enforced)
        if (!meaningfulNote(mappingNote)) {
          push(`[ERR-EVID-021] 冻结用例 ${tcId} 的证据 ${evId} 无结构化匹配，且「证据映射/说明」未写明测试名/断言与 TC 的对应（≥8 字符、非占位）。`);
          passed = false;
        }
      }
    }
    const kinds = input.tdpKindsByTc?.[tcId] ?? [];
    if (kinds.length > 0 && kinds.every((kind) => kind === "nfr")) {
      if (!hasNfrEvidence && !accepted.has(tcId)) {
        push(`[ERR-EVID-020] 冻结用例 ${tcId} 仅映射 NFR 测试点，但缺少有效的 kind="nfr" 证据。`);
        passed = false;
      }
    } else if (input.nfrEvidenceIndicators && input.nfrEvidenceIndicators.length > 0) {
      const modes = input.evidenceModes ?? {};
      if ((modes[tcId] ?? "automated") === "automated" && !hasNfrEvidence) {
        // Non-NFR-only TC may rely on functional evidence for behavior; no extra nfr requirement here.
      }
    }
    const mode = input.evidenceModes?.[tcId];
    if ((mode === "manual" || mode === "review") && !accepted.has(tcId)) {
      push(`[ERR-EVID-021] 证据模式为 ${mode} 的冻结用例 ${tcId} 未列入「未覆盖/未自动化条目」并获得真人 acceptedItems 精确接受。`);
      passed = false;
    }
    if (passed) {
      verdicts.push({
        tcId,
        final: "pass",
        evidenceIds,
        reasons: hasStructuredPass ? ["结构化结果通过"] : ["证据有效且映射说明完整"],
      });
    } else {
      notes.push("证据/映射校验未通过");
      verdicts.push({ tcId, final: "invalid", evidenceIds, reasons: notes });
    }
  }

  const openDefects = state.defects.filter(
    (defect) => defect.status !== "verified" && defect.status !== "rejected",
  );
  const allPass =
    verdicts.length === 0
      ? frozenTcIds.length === 0
      : verdicts.every((verdict) => verdict.final === "pass" || verdict.final === "not-run-accepted");
  const finalVerdict: "pass" | "fail" =
    allPass && openDefects.length === 0 && !verdicts.some((verdict) => verdict.final === "fail" || verdict.final === "invalid")
      ? "pass"
      : "fail";
  return { errors, warnings, verdicts, finalVerdict };
}

/** Validate the `## 12. 实现补充用例` SUP-NNN table (append-only; never replaces frozen TCs). */
export function validateSupplementCases(
  reportMarkdown: string,
  state: RequirementState,
  options: { enforced: boolean; currentFingerprint?: string; frozenTcIds: string[] },
): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const section = findSection(reportMarkdown, ["实现补充用例"]);
  if (!section) return { errors, warnings };
  const body = section.body.trim();
  if (!body || /^(无|暂无|none|—|-)[。.]?$/i.test(body.split("\n").map((line) => line.trim()).find(Boolean) ?? "")) {
    return { errors, warnings };
  }
  const table = parseFirstTable(body);
  if (!table) {
    errors.push("[ERR-TEST-069] 「实现补充用例」必须用 Markdown 表格（补充ID | 来源/触发原因 | 补充内容 | 关联设计条目/测试点 | 执行结果 | 证据），或写「无」。");
    return { errors, warnings };
  }
  for (const header of ["补充ID", "来源/触发原因", "补充内容", "关联设计条目/测试点", "执行结果", "证据"]) {
    if (!table.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
      errors.push(`[ERR-TEST-069] 「实现补充用例」表格缺少列：${header}`);
    }
  }
  const seenIds = new Set<string>();
  table.rows.forEach((row, index) => {
    const id = tableCell(row, "补充ID").trim();
    if (!/^SUP-\d{3}$/.test(id)) {
      errors.push(`[ERR-TEST-069] 实现补充用例第 ${index + 1} 行 ID 非法「${id || "(空)"}」（应为 SUP-3 位数字）。`);
      return;
    }
    if (seenIds.has(id)) {
      errors.push(`[ERR-TEST-069] 实现补充用例 ID 重复：${id}。`);
      return;
    }
    seenIds.add(id);
    const source = tableCell(row, "来源/触发原因").trim();
    if (source.length < 6 || /^(无|待定|暂无|同上|见上|-|—)$/.test(source)) {
      errors.push(`[ERR-TEST-069] 实现补充用例 ${id} 缺少具体的来源/触发原因。`);
    }
    const content = tableCell(row, "补充内容").trim();
    if (content.length < 4 || /^(无|待定|暂无|-|—)$/.test(content)) {
      errors.push(`[ERR-TEST-069] 实现补充用例 ${id} 缺少补充内容。`);
    }
    const linked = tableCell(row, "关联设计条目/测试点").trim();
    if (!/\b(?:REQ|FP|TP|MOD|IF|FIELD|FRAME|UI|TDP)-\d{3}\b/.test(linked)) {
      errors.push(`[ERR-TEST-069] 实现补充用例 ${id} 关联设计条目/测试点缺失或非法（需至少一个 REQ/FP/TP/MOD/IF/FIELD/FRAME/UI/TDP）。`);
    }
    if (linked.includes("TC-")) {
      errors.push(`[ERR-TEST-069] 实现补充用例 ${id} 不能替代/修改冻结 TC（关联列不得引用 TC-）。`);
    }
    const result = strictOutcome(tableCell(row, "执行结果").trim());
    if (result === "unknown") {
      errors.push(`[ERR-TEST-069] 实现补充用例 ${id} 执行结果必须为 通过/失败/未执行。`);
    } else if (result === "fail") {
      errors.push(`[ERR-TEST-069] 实现补充用例 ${id} 执行结果为失败，不能通过。`);
    } else if (result === "pass") {
      const { evIds } = parseReportEvidenceCell(tableCell(row, "证据").trim());
      if (evIds.length === 0) {
        errors.push(`[ERR-TEST-069] 实现补充用例 ${id} 通过但缺少证据 ID（EV-xxx）。`);
      }
      for (const evId of evIds) {
        const ev = state.evidence.find((item) => item.id === evId);
        if (!ev) {
          errors.push(`[ERR-TEST-069] 实现补充用例 ${id} 的证据 ${evId} 不存在。`);
        } else if (ev.baseline || ev.exitCode !== 0 || !TC_EVIDENCE_KINDS.has(ev.kind) || (options.currentFingerprint && ev.fingerprint !== options.currentFingerprint)) {
          errors.push(`[ERR-TEST-069] 实现补充用例 ${id} 的证据 ${evId} 无效（需非 baseline、exit=0、当前指纹、合法 kind）。`);
        }
      }
    } else if (result === "not_run") {
      const escalationCell = tableCell(row, "升级ID").trim();
      const escIds = [...escalationCell.matchAll(/\bESC-\d{3}\b/g)].map((match) => match[0]);
      const accepted = escIds.some((escId) => {
        const escalation = (state.escalations ?? []).find((entry) => entry.id === escId);
        if (!escalation || escalation.status !== "resolved") return false;
        return effectiveAcceptedKeys(escalation).some((key) => key === id || key === "*" || key === "全部");
      });
      if (!accepted) {
        errors.push(`[ERR-TEST-069] 实现补充用例 ${id} 未执行且未关联已解决并接受该 SUP 的升级记录。`);
      }
    }
  });
  return { errors, warnings };
}

/** Required NFR evidence indicators for a state (delegated; zero applicability → []). */
export function nfrEvidenceIndicatorsFromRecord(metrics: NfrApplicabilityMetricRow[]): string[] {
  return metrics
    .filter((row) => row.evidenceMode === "automated")
    .map((row) => row.nfrId || row.indicator);
}
