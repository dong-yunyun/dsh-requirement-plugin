/**
 * Test execution determinism, failure attribution and flaky/rerun audit (TODO 64 / I9).
 * Parses the test-plan `执行环境与确定性` section, defines the single failure-signature function,
 * classifies baseline/current failures and audits rerun attempts (no best-of-N / silent quarantine).
 */
import type {
  BaselineCaseFailure,
  BaselineFailure,
  Evidence,
  ParsedEvidence,
  RequirementState,
} from "./types.js";
import { evidenceBlocker, type EvidenceBlocker } from "./evidence-model.js";
import { effectiveAcceptedKeys } from "./escalation-match.js";
import { findSection, normalizeTitle, parseFirstTable, sha256, tableCell } from "./util.js";

export const DETERMINISM_SECTION = "执行环境与确定性";
export const DETERMINISM_FIELDS = [
  "环境",
  "依赖与版本",
  "数据快照",
  "随机种子",
  "时间/时区/时钟",
  "并发/隔离",
  "独立重跑",
  "清理",
];

const PLACEHOLDER = /^(无|待定|tbd|todo|n\/?a|—|-|暂无|略|同上)$/i;

function meaningful(value: string): boolean {
  const text = value.trim();
  if (text.length < 3) return false;
  if (PLACEHOLDER.test(text)) return false;
  return true;
}

export interface DeterminismParseResult {
  present: boolean;
  fields: Record<string, string>;
  missing: string[];
  blockers: EvidenceBlocker[];
  warnings: EvidenceBlocker[];
}

/** Validate the v2 deterministic-execution section (8 required items, non-placeholder). */
export function parseDeterminismSection(
  markdown: string,
  options: { enforced?: boolean } = {},
): DeterminismParseResult {
  const enforced = options.enforced !== false;
  const blockers: EvidenceBlocker[] = [];
  const warnings: EvidenceBlocker[] = [];
  const section = findSection(markdown, [DETERMINISM_SECTION]);
  const fields: Record<string, string> = {};
  const missing: string[] = [];
  if (!section) {
    const blocker = evidenceBlocker(
      "ERR-TEST-040",
      `测试计划缺少「${DETERMINISM_SECTION}」章节（环境/依赖与版本/数据快照/随机种子/时间/时区/并发隔离/独立重跑/清理 8 项）。`,
    );
    if (enforced) blockers.push(blocker);
    else warnings.push(blocker);
    return { present: false, fields, missing: [...DETERMINISM_FIELDS], blockers, warnings };
  }
  const table = parseFirstTable(section.body);
  if (!table) {
    const blocker = evidenceBlocker("ERR-TEST-040", `「${DETERMINISM_SECTION}」必须使用 Markdown 表格（项 | 值/要求）。`);
    if (enforced) blockers.push(blocker);
    else warnings.push(blocker);
    return { present: true, fields, missing: [...DETERMINISM_FIELDS], blockers, warnings };
  }
  for (const row of table.rows) {
    const key = (tableCell(row, "项") || tableCell(row, "项目") || Object.values(row)[0] || "").trim();
    const value = (tableCell(row, "值/要求") || tableCell(row, "值") || Object.values(row)[1] || "").trim();
    if (!key) continue;
    fields[normalizeTitle(key)] = value;
  }
  for (const field of DETERMINISM_FIELDS) {
    const foundKey = Object.keys(fields).find(
      (key) => key.includes(normalizeTitle(field)) || normalizeTitle(field).includes(key),
    );
    const value = foundKey ? fields[foundKey] : "";
    if (!foundKey || !meaningful(value)) {
      missing.push(field);
      const blocker = evidenceBlocker(
        "ERR-TEST-040",
        `「${DETERMINISM_SECTION}」缺少/${field} 为空或占位（不可固定时须写明不可固定原因与替代断言）。`,
      );
      if (enforced) blockers.push(blocker);
      else warnings.push(blocker);
    }
  }
  return { present: true, fields, missing, blockers, warnings };
}

/** Stable failure signature: test name + error type + first failure line (16 hex chars). */
export function failureSignature(input: {
  name?: string;
  id?: string;
  failureMessage?: string;
  status?: string;
}): string {
  const name = String(input.name || input.id || "unknown").trim();
  const message = String(input.failureMessage ?? "").replace(/\r?\n/g, "\n").trim();
  const firstLine = message.split("\n").map((line) => line.trim()).find(Boolean) ?? "";
  const errorType = /([A-Za-z]*Error|[A-Za-z]+Exception|AssertionError)\b/.exec(firstLine)?.[1] ?? "assertion";
  const normalizedMessage = firstLine
    .replace(/0x[0-9a-f]+/gi, "0x?")
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z?/g, "<time>")
    .replace(/\/[\w./-]+/g, "<path>")
    .slice(0, 160);
  return sha256(`${name}|${errorType}|${normalizedMessage}`).slice(0, 16);
}

/** Convert structured failed/skipped cases into baseline case records. */
export function baselineCasesFromParsed(parsed: ParsedEvidence | undefined): BaselineCaseFailure[] {
  if (!parsed || parsed.reliable === false || !Array.isArray(parsed.cases)) return [];
  const out: BaselineCaseFailure[] = [];
  for (const item of parsed.cases) {
    if (item.status === "passed") continue;
    const tcMatch = /\bTC-\d{3}\b/.exec(`${item.id} ${item.name} ${item.file ?? ""}`);
    const name = item.id || item.name;
    out.push({
      name,
      ...(tcMatch ? { tcId: tcMatch[0] } : {}),
      status: item.status === "skipped" ? "skipped" : "failed",
      signature: failureSignature({ name, failureMessage: item.failureMessage, status: item.status }),
      ...(item.failureMessage ? { failureMessage: item.failureMessage.slice(0, 300) } : {}),
    });
  }
  return out;
}

/** Baseline cases of one command slot from state.baselineTriage (legacy absent → []). */
export function baselineCasesForSlot(
  state: Pick<RequirementState, "baselineTriage">,
  slot: string,
): BaselineCaseFailure[] {
  const failure = state.baselineTriage?.failures?.find((item) => item.name === slot);
  return failure?.cases ?? [];
}

export function hasStructuredBaseline(state: Pick<RequirementState, "baselineTriage">): boolean {
  return Boolean(state.baselineTriage?.failures?.some((item: BaselineFailure) => Array.isArray(item.cases)));
}

export type FailureClass = "既有失败" | "新增失败" | "已修复失败" | "—" | "未执行";

/** Classify one TC's current result against baseline/current structured cases. */
export function classifyFailure(input: {
  tcId: string;
  result: "pass" | "fail" | "not-run" | "invalid";
  baselineCases: BaselineCaseFailure[];
  currentCases: Array<{ tcId?: string; name: string; status: string; failureMessage?: string }>;
}): FailureClass {
  const { tcId, result, baselineCases, currentCases } = input;
  const matchesTc = (name: string, id?: string) =>
    id === tcId || new RegExp(`\\b${tcId}\\b`).test(name);
  const baseline = baselineCases.filter((item) => matchesTc(item.name, item.tcId) && item.status !== "skipped");
  const current = currentCases.filter((item) => matchesTc(item.name, item.tcId));
  if (result === "not-run") return "未执行";
  if (result === "pass") {
    return baseline.length > 0 ? "已修复失败" : "—";
  }
  if (result === "fail") {
    if (baseline.length === 0) return "新增失败";
    const currentSigs = current
      .filter((item) => item.status !== "passed")
      .map((item) => failureSignature({ name: item.name, failureMessage: item.failureMessage }));
    const baselineSigs = baseline.map((item) => item.signature);
    if (currentSigs.length > 0 && currentSigs.some((sig) => baselineSigs.includes(sig))) return "既有失败";
    return "新增失败";
  }
  return "未执行";
}

/** Parse the report §7 `失败分类` column: TC → declared class. */
export function parseReportFailureClasses(reportMarkdown: string): Record<string, string> {
  const out: Record<string, string> = {};
  const section = findSection(reportMarkdown, ["计划 vs 实际执行"]);
  const table = section ? parseFirstTable(section.body) : undefined;
  if (!table) return out;
  for (const row of table.rows) {
    const tc = tableCell(row, "TC").trim();
    const value = tableCell(row, "失败分类").trim();
    if (tc && value) out[tc] = value;
  }
  return out;
}

// --------------------------------------------------------------------------- flaky / rerun audit

export interface RerunAuditResult {
  blockers: EvidenceBlocker[];
  warnings: EvidenceBlocker[];
  attemptGroups: number;
}

function rerunKey(ev: Evidence): string {
  const targets = (ev.targets ?? []).join(",");
  return `${ev.kind}|${ev.fingerprint}|${ev.scope ?? ""}|${targets}|${ev.defectId ?? ""}`;
}

/**
 * Audit rerun/flaky evidence: all attempts preserved and classified, report lists every rerun
 * evidence, test-instability further attributed, and attempts > 3 need a human acceptance.
 */
export function rerunAuditBlockers(state: RequirementState, reportMarkdown: string): RerunAuditResult {
  const blockers: EvidenceBlocker[] = [];
  const warnings: EvidenceBlocker[] = [];
  const rerunEvidence = (state.evidence ?? []).filter(
    (ev) => ev.rerunCategory || ev.rerunReason || ev.flaky === true || (ev.attempt ?? 1) > 1,
  );
  const acceptedItems: string[] = [];
  for (const escalation of state.escalations ?? []) {
    if (escalation.status !== "resolved") continue;
    acceptedItems.push(...effectiveAcceptedKeys(escalation));
  }
  // attempt continuity per slot/fingerprint/targets chain (dropped attempts are forbidden)
  const groups = new Map<string, Evidence[]>();
  for (const ev of state.evidence ?? []) {
    if (ev.baseline) continue;
    const key = rerunKey(ev);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(ev);
  }
  for (const [key, list] of groups) {
    const attempts = list.map((ev) => ev.attempt ?? 1).sort((a, b) => a - b);
    const unique = [...new Set(attempts)];
    for (let index = 0; index < unique.length; index += 1) {
      if (unique[index] !== index + 1) {
        blockers.push(
          evidenceBlocker(
            "ERR-EVID-037",
            `重跑尝试序列不连续（${key}：attempt=${unique.join(",")}）；不得删除/丢弃失败尝试（禁止 best-of-N）。`,
          ),
        );
        break;
      }
    }
  }
  if (rerunEvidence.length === 0) return { blockers, warnings, attemptGroups: groups.size };
  const section = findSection(reportMarkdown, ["重跑记录"]);
  const table = section ? parseFirstTable(section.body) : undefined;
  const listed = new Set<string>();
  const rowTextById = new Map<string, string>();
  for (const row of table?.rows ?? []) {
    const idCell = Object.values(row).join(" ");
    const ids = [...idCell.matchAll(/\bEV-\d{3}\b/g)].map((match) => match[0]);
    for (const id of ids) {
      listed.add(id);
      rowTextById.set(id, Object.values(row).join(" "));
    }
  }
  for (const ev of rerunEvidence) {
    if (!listed.has(ev.id)) {
      blockers.push(
        evidenceBlocker(
          "ERR-TEST-042",
          `测试报告「重跑记录」未列出重跑证据 ${ev.id}（${ev.kind}，attempt=${ev.attempt ?? 1}，类别=${ev.rerunCategory ?? "未分类"}）；必须保留并列出全部尝试。`,
        ),
      );
      continue;
    }
    if (!ev.rerunCategory) {
      blockers.push(evidenceBlocker("ERR-TEST-042", `重跑证据 ${ev.id} 缺少 rerunCategory 分类。`));
    }
    if (ev.rerunCategory === "test-instability") {
      const rowText = rowTextById.get(ev.id) ?? "";
      const attributed = Boolean(ev.flakyCause) || /产品|测试脚本|product|test-script/.test(rowText);
      if (!attributed) {
        blockers.push(
          evidenceBlocker(
            "ERR-TEST-042",
            `flaky 重跑证据 ${ev.id}（test-instability）缺少进一步归因（产品 product / 测试脚本 test-script）。`,
          ),
        );
      }
    }
    const attempt = ev.attempt ?? 1;
    if (attempt > 3) {
      const key = `rerun:${ev.slot ?? ev.kind}:${ev.fingerprint}`;
      if (!acceptedItems.includes(key)) {
        blockers.push(
          evidenceBlocker(
            "ERR-TEST-042",
            `证据 ${ev.id} 重跑次数已达 ${attempt}（>3）仍无通过结论：需真人 acceptedItems 含 ${key} 才能继续重试，禁止无限重试。`,
          ),
        );
      }
    }
  }
  return { blockers, warnings, attemptGroups: groups.size };
}

/** Quarantine/skip must be listed as uncovered with an exact human acceptance (never silent). */
export function quarantineBlockers(state: RequirementState, reportMarkdown: string): EvidenceBlocker[] {
  const blockers: EvidenceBlocker[] = [];
  const section = findSection(reportMarkdown, ["未覆盖/未自动化条目"]);
  const body = section?.body ?? "";
  for (const ev of state.evidence ?? []) {
    if (!ev.parsedSummary || ev.parsedSummary.reliable === false) continue;
    for (const item of ev.parsedSummary.cases ?? []) {
      if (item.status !== "skipped") continue;
      const label = `${item.name} ${item.id}`;
      if (!/quarantine|跳过|skip/i.test(label)) continue;
      const mention = /\bTC-\d{3}\b/.exec(label)?.[0];
      if (!mention) continue;
      if (!body.includes(mention)) {
        blockers.push(
          evidenceBlocker(
            "ERR-TEST-042",
            `被 quarantine/skip 的用例 ${mention}（证据 ${ev.id}）未列入「未覆盖/未自动化条目」并取得真人精确接受；禁止用 quarantine 静默消除失败。`,
          ),
        );
      }
    }
  }
  return blockers;
}
