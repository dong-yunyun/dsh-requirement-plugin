/**
 * NFR evidence gates (TODO 51/54/56/57): unified `nfrEvidenceBlockers` for testing/GA, the defect
 * re-verification rules (affectedNfrIds / same-environment comparison / no best-of-N), independent
 * verification (H8) and post-release closure (H8). All evidence selection goes through
 * `evidence-select.ts`; all verdicts are independently recomputed by `nfr-measurement.ts`.
 */
import { existsSync, readFileSync } from "node:fs";
import type {
  Defect,
  Evidence,
  EvidenceEnvironment,
  NfrMeasurementSummary,
  RequirementState,
} from "./types.js";
import {
  evidenceBlocker,
  formatEvidenceBlockers,
  type EvidenceBlocker,
} from "./evidence-model.js";
import { selectEvidence } from "./evidence-select.js";
import {
  nfrApplicabilityEnforced,
  nfrApplicabilityRecordFor,
} from "./nfr-applicability.js";
import { nfrRowsFor, type NfrMetricRow } from "./nfr-registry.js";
import { parseNfrPlan, planTcIds, type NfrPlanContext, type NfrPlanRow } from "./nfr-plan.js";
import {
  evaluateNfrMeasurement,
  planEnvironmentHash,
} from "./nfr-measurement.js";
import { riskDomainForCategory } from "./nfr-domains.js";
import {
  effectiveAcceptedKeys,
  escalationAcceptsKey,
} from "./escalation-match.js";
import { evidenceFreshForSlot, type SlotContext } from "./slot-matrix.js";
import { readArtifact, requirementDir } from "./store.js";
import { findSection, normalizeTitle, parseFirstTable, sha256, tableCell } from "./util.js";
import { resolveInside } from "./paths.js";
import { evidenceBindingBlockers } from "./design-revisions.js";

export interface NfrRequirement {
  nfrId?: string;
  indicator: string;
  category: string;
  priority: string;
  evidenceMode: "automated" | "review" | "manual";
  ref: string;
}

/** Applicable NFR requirements with priority/evidence mode (zero applicability → []). */
export function applicableNfrRequirements(state: RequirementState): {
  zero: boolean;
  unconfirmed: boolean;
  requirements: NfrRequirement[];
} {
  if (nfrApplicabilityEnforced(state)) {
    const current = nfrApplicabilityRecordFor(state);
    if (!current.record) return { zero: false, unconfirmed: true, requirements: [] };
    if (current.record.mode === "zero") return { zero: true, unconfirmed: false, requirements: [] };
    const priorityByCategory = new Map(current.record.rows.map((row) => [row.category, row.priority]));
    const requirements: NfrRequirement[] = current.record.metrics.map((metric) => ({
      nfrId: metric.nfrId,
      indicator: metric.indicator,
      category: metric.category,
      priority: String(priorityByCategory.get(metric.category) ?? "required"),
      evidenceMode: (metric.evidenceMode === "review" ? "review" : "automated") as "automated" | "review",
      ref: metric.nfrId || metric.indicator,
    }));
    return { zero: false, unconfirmed: false, requirements };
  }
  const rows = nfrRowsFor(state).filter((row) => row.applicable !== false && (row.nfrId || row.indicator));
  const requirements: NfrRequirement[] = rows.map((row) => ({
    ...(row.nfrId ? { nfrId: row.nfrId } : {}),
    indicator: row.indicator,
    category: row.category,
    priority: "required",
    // legacy requirements keep the old single nfr-evidence model (no review/manual split)
    evidenceMode: "automated",
    ref: row.nfrId || row.indicator,
  }));
  return { zero: false, unconfirmed: false, requirements };
}

/** Metric rows fed into `parseNfrPlan` (from the applicability record or legacy design table). */
export function nfrPlanMetricRows(state: RequirementState): Array<Pick<NfrMetricRow, "nfrId" | "indicator" | "category"> & { applicable?: boolean }> {
  const { requirements } = applicableNfrRequirements(state);
  return requirements.map((req) => ({
    ...(req.nfrId ? { nfrId: req.nfrId } : {}),
    indicator: req.indicator,
    category: req.category,
    applicable: true,
  }));
}

/** Parse the current test plan's NFR measurement plan. */
export function nfrPlanForState(
  state: RequirementState,
  planMarkdown?: string,
): NfrPlanContext & {
  errors: EvidenceBlocker[];
  warnings: EvidenceBlocker[];
  priorities: Record<string, string>;
  categories: Record<string, string>;
  tcIds: string[];
} {
  const markdown = planMarkdown ?? readArtifact(state.controlDir, state.id, "test-plan") ?? "";
  const { requirements } = applicableNfrRequirements(state);
  const priorities: Record<string, string> = {};
  const categories: Record<string, string> = {};
  for (const req of requirements) {
    if (req.nfrId) {
      priorities[req.nfrId] = req.priority;
      categories[req.nfrId] = req.category;
    }
  }
  const parsed = parseNfrPlan(markdown, nfrPlanMetricRows(state), {
    priorities,
    categories,
    tcIds: planTcIds(markdown),
  });
  return {
    rows: parsed.rows,
    byNfrId: parsed.byNfrId,
    planHashByNfrId: parsed.planHashByNfrId,
    planMarkdownHash: parsed.planMarkdownHash,
    format: parsed.format,
    errors: parsed.errors,
    warnings: parsed.warnings,
    priorities,
    categories,
    tcIds: planTcIds(markdown),
  };
}

export interface NfrReportRow {
  key: string;
  nfrId?: string;
  indicator?: string;
  measurementText: string;
  baselineText: string;
  thresholdText: string;
  environmentText: string;
  evidenceCell: string;
  conclusionCell: string;
  raw: Record<string, string>;
}

export interface NfrReportParse {
  format: "v2" | "legacy" | "none";
  rows: NfrReportRow[];
  tableFound: boolean;
}

const EVIDENCE_CELL_COLUMNS = ["证据ID", "证据", "证据/记录"];
const CONCLUSION_COLUMNS = ["结论", "结果"];

function pickColumn(row: Record<string, string>, names: string[]): string {
  for (const name of names) {
    const value = tableCell(row, name);
    if (value) return value.trim();
  }
  return "";
}

/** Parse the report §4 NFR results table (v2 7-column or legacy 4/5-column). */
export function parseNfrReport(markdown: string): NfrReportParse {
  const section = findSection(markdown, ["NFR 验证结果", "NFR验证结果", "NFR 结果"]);
  const table = section ? parseFirstTable(section.body) : undefined;
  if (!table) return { format: "none", rows: [], tableFound: false };
  const headers = table.headers.map((header) => normalizeTitle(header));
  const has = (word: string) => headers.some((header) => header.includes(normalizeTitle(word)));
  const v2 = has("实测值") || has("基线值") || has("环境摘要") || (has("阈值") && has("结论"));
  const rows: NfrReportRow[] = table.rows.map((row) => {
    const nfrIdCell = pickColumn(row, ["NFR-ID", "NFR"]);
    const indicatorCell = pickColumn(row, ["指标"]);
    const nfrId = /^NFR-\d{3}$/.test(nfrIdCell) ? nfrIdCell : undefined;
    const key = nfrId ?? (indicatorCell || nfrIdCell || Object.values(row)[0] || "").trim();
    return {
      key,
      ...(nfrId ? { nfrId } : {}),
      ...(indicatorCell ? { indicator: indicatorCell } : {}),
      measurementText: pickColumn(row, ["实测值/分布", "实测值"]),
      baselineText: pickColumn(row, ["基线值/差值", "基线值", "差值"]),
      thresholdText: pickColumn(row, ["阈值"]),
      environmentText: pickColumn(row, ["环境摘要", "环境"]),
      evidenceCell: pickColumn(row, EVIDENCE_CELL_COLUMNS),
      conclusionCell: pickColumn(row, CONCLUSION_COLUMNS),
      raw: row,
    };
  });
  return { format: v2 ? "v2" : "legacy", rows, tableFound: true };
}

function normalized(text: string): string {
  return String(text ?? "")
    .replace(/\s+/g, "")
    .replace(/[|｜]/g, "")
    .toLowerCase();
}

function rowMatchesRequirement(row: NfrReportRow, req: NfrRequirement): boolean {
  if (req.nfrId) {
    if (row.nfrId) return row.nfrId === req.nfrId;
    return normalized(row.key) === normalized(req.indicator);
  }
  return normalized(row.key) === normalized(req.indicator) || normalized(row.indicator ?? "") === normalized(req.indicator);
}

function acceptedKeysOf(state: RequirementState): string[] {
  const keys: string[] = [];
  for (const escalation of state.escalations ?? []) {
    if (escalation.status !== "resolved") continue;
    keys.push(...effectiveAcceptedKeys(escalation));
    for (const raw of [...(escalation.acceptedItems ?? []), ...(escalation.acceptedItemKeys ?? [])]) {
      const text = String(raw ?? "").trim();
      if (text && !keys.includes(text)) keys.push(text);
    }
  }
  return keys;
}

function acceptsRawItem(state: RequirementState, predicate: (item: string) => boolean): boolean {
  for (const escalation of state.escalations ?? []) {
    if (escalation.status !== "resolved") continue;
    for (const raw of [...(escalation.acceptedItems ?? []), ...(escalation.acceptedItemKeys ?? [])]) {
      const text = String(raw ?? "").trim();
      if (text && predicate(text.toLowerCase())) return true;
    }
  }
  return false;
}

export function humanAcceptsNfr(state: RequirementState, nfrId: string | undefined, key: string): boolean {
  if (!nfrId) return false;
  for (const escalation of state.escalations ?? []) {
    if (escalation.status !== "resolved") continue;
    if (escalationAcceptsKey(escalation, key)) return true;
  }
  return false;
}

function reviewOrHumanAccepted(
  state: RequirementState,
  req: NfrRequirement,
  row: NfrReportRow,
): boolean {
  if (!req.nfrId) return false;
  if (humanAcceptsNfr(state, req.nfrId, `nfr:${req.nfrId}:manual`)) return true;
  if (humanAcceptsNfr(state, req.nfrId, `nfr:${req.nfrId}:review`)) return true;
  // report references a concrete review record: REVIEW:<stage> or an approved review exists
  const reviewRef = /\bREVIEW[:：]\s*([A-Za-z_]+)?/i.exec(row.evidenceCell);
  if (reviewRef) {
    const stage = (reviewRef[1] ?? "").toLowerCase();
    const approved = (state.reviews ?? []).some((review) => {
      const latest = [...(review.submissions ?? [])]
        .sort((a, b) => String(a.submittedAt).localeCompare(String(b.submittedAt)))
        .at(-1);
      if (!latest || latest.decision !== "approved") return false;
      return !stage || review.stage.toLowerCase().includes(stage);
    });
    if (approved) return true;
  }
  // an explicit review-mode human acceptance `nfr:<id>` also covers review evidence
  return false;
}

export interface NfrEvidenceContext {
  planMarkdown?: string;
  plan?: NfrPlanContext;
  forDefectId?: string;
  now?: string;
  slotCtx?: SlotContext;
  environment?: EvidenceEnvironment;
  acceptedItems?: string[];
}

function isFreshNfr(
  ev: Evidence,
  currentFingerprint: string | undefined,
  slotCtx: SlotContext | undefined,
): boolean {
  if (ev.baseline || ev.exitCode !== 0) return false;
  if (ev.phase === "pre-fix" || ev.phase === "baseline") return false;
  if (slotCtx && slotCtx.mode === "slots") {
    return evidenceFreshForSlot(ev, "nfr", slotCtx).fresh;
  }
  if (currentFingerprint && ev.fingerprint !== currentFingerprint) return false;
  return true;
}

function rawSampleBlockers(state: RequirementState, measurement: NfrMeasurementSummary): EvidenceBlocker[] {
  const blockers: EvidenceBlocker[] = [];
  if (!measurement.rawPath) return blockers;
  const base = requirementDir(state.controlDir, state.id);
  try {
    const resolved = resolveInside(base, measurement.rawPath, { allowMissing: true });
    if (!existsSync(resolved.absolute)) {
      blockers.push(evidenceBlocker("ERR-NFR-024", `NFR ${measurement.nfrId} 原始结果文件缺失：${measurement.rawPath}。`));
      return blockers;
    }
    if (measurement.rawHash) {
      const content = readFileSync(resolved.absolute);
      if (sha256(content) !== measurement.rawHash) {
        blockers.push(evidenceBlocker("ERR-NFR-024", `NFR ${measurement.nfrId} 原始结果文件哈希不符：${measurement.rawPath}。`));
      }
    }
  } catch (error) {
    blockers.push(evidenceBlocker("ERR-NFR-024", `NFR ${measurement.nfrId} 原始结果路径非法：${(error as Error).message}`));
  }
  return blockers;
}

/** Validate one nfr evidence record against a requirement (shared by report + defect paths). */
export function validateNfrEvidenceRecord(
  state: RequirementState,
  req: NfrRequirement,
  ev: Evidence,
  options: {
    currentFingerprint?: string;
    slotCtx?: SlotContext;
    plan?: NfrPlanContext;
    planRow?: NfrPlanRow;
    environment?: EvidenceEnvironment;
    acceptedItems?: string[];
    requireMeasurement?: boolean;
  },
): EvidenceBlocker[] {
  const blockers: EvidenceBlocker[] = [];
  blockers.push(...evidenceBindingForNfr(state, req, ev));
  if (ev.baseline) {
    blockers.push(evidenceBlocker("ERR-NFR-021", `NFR 证据 ${ev.id} 是基线证据，不能作为达标证据。`));
  }
  if (ev.exitCode !== 0) {
    blockers.push(evidenceBlocker("ERR-NFR-021", `NFR 证据 ${ev.id} 退出码为 ${ev.exitCode}（非 0）。`));
  }
  if (!isFreshNfr(ev, options.currentFingerprint, options.slotCtx)) {
    blockers.push(evidenceBlocker("ERR-NFR-021", `NFR 证据 ${ev.id} 不是当前代码指纹下的有效证据（旧指纹/baseline/pre-fix）。`));
  }
  const purpose = effectivePurposeOf(ev);
  if (purpose !== "nfr") {
    blockers.push(
      evidenceBlocker("ERR-EVID-031", `NFR ${req.ref} 引用的证据 ${ev.id} 用途为 ${purpose}，不能作为 NFR 实测证据（借用 build/functional EV 不允许）。`),
    );
    return blockers;
  }
  const newFormat = options.plan?.format === "v2";
  if (req.nfrId) {
    const ids = ev.nfrIds ?? [];
    if (ids.length > 0) {
      if (!ids.includes(req.nfrId)) {
        blockers.push(evidenceBlocker("ERR-NFR-022", `NFR 证据 ${ev.id} 的 nfrIds=[${ids.join(",")}] 不包含 ${req.nfrId}。`));
      }
    } else if (newFormat) {
      blockers.push(evidenceBlocker("ERR-NFR-022", `NFR 证据 ${ev.id} 缺少 nfrIds，无法精确匹配 ${req.nfrId}。`));
    }
  }
  if (ev.measurement) {
    const evalResult = evaluateNfrMeasurement(ev.measurement, options.planRow, {
      planHash: options.planRow && options.plan ? options.plan.planHashByNfrId[options.planRow.nfrId] : undefined,
      ...(options.environment && options.planRow
        ? { currentEnvironmentHash: planEnvironmentHash(options.environment, options.planRow) }
        : {}),
      acceptedItems: options.acceptedItems ?? [],
    });
    blockers.push(...evalResult.blockers);
    blockers.push(...rawSampleBlockers(state, ev.measurement));
    if (newFormat && !ev.measurement.rawPath) {
      blockers.push(
        evidenceBlocker("ERR-NFR-024", `NFR ${req.ref} 证据 ${ev.id} 缺少原始结果文件（measurement.rawPath），v2 要求原始样本可核。`),
      );
    }
  } else if (newFormat || options.requireMeasurement) {
    blockers.push(
      evidenceBlocker("ERR-NFR-023", `NFR ${req.ref} 证据 ${ev.id} 缺少实测值摘要（measurement）；仅退出码 0 不能证明达标。`),
    );
  }
  return blockers;
}

function effectivePurposeOf(ev: Evidence): string {
  if (ev.purpose) return ev.purpose;
  return ev.kind;
}

function evidenceBindingForNfr(state: RequirementState, req: NfrRequirement, ev: Evidence): EvidenceBlocker[] {
  if (state.designConsistencyMode !== "enforced") return [];
  return evidenceBindingBlockers(state, ev, { requiredRefs: [`NFR:${req.nfrId ?? req.indicator}`] });
}

/**
 * Unified NFR evidence blockers for testing / GA (TODO 51 / H1).
 * Checks every applicable NFR against the report §4 rows: evidence existence/purpose/freshness,
 * nfrId match, measurement recomputation, plan/environment freshness, strict conclusions and
 * review/manual human acceptance.
 */
export function nfrEvidenceBlockers(
  state: RequirementState,
  reportMarkdown: string,
  currentFingerprint: string | undefined,
  ctx: NfrEvidenceContext = {},
): EvidenceBlocker[] {
  const blockers: EvidenceBlocker[] = [];
  const applicable = applicableNfrRequirements(state);
  if (applicable.unconfirmed) return blockers; // NFR-011 is reported by applicability gates
  if (applicable.zero || applicable.requirements.length === 0) return blockers;
  const plan = ctx.plan ?? nfrPlanForState(state, ctx.planMarkdown);
  const report = parseNfrReport(reportMarkdown);
  const acceptedItems = ctx.acceptedItems ?? acceptedKeysOf(state);
  const newFormat = plan.format === "v2" || report.format === "v2";
  for (const req of applicable.requirements) {
    const row = report.rows.find((item) => rowMatchesRequirement(item, req));
    if (req.priority === "observational") {
      if (row) {
        const outcome = parseNfrConclusion(row.conclusionCell);
        if (outcome === "fail") {
          blockers.push(evidenceBlocker("ERR-NFR-027", `NFR ${req.ref} 为 observational 但结论为失败（${row.conclusionCell}）。`));
        }
      }
      continue;
    }
    if (!row) {
      if (req.evidenceMode !== "automated" && req.nfrId && reviewOrHumanAccepted(state, req, { key: req.ref, evidenceCell: "", conclusionCell: "" } as NfrReportRow)) {
        continue;
      }
      if (req.priority === "required" && req.nfrId && humanAcceptsNfr(state, req.nfrId, `nfr:${req.nfrId}`)) {
        blockers.push(evidenceBlocker("ERR-NFR-020", `NFR ${req.ref} 缺少报告结果行（已有人工风险接受，仅记录）。`));
        continue;
      }
      blockers.push(evidenceBlocker("ERR-NFR-020", `测试报告 §4 缺少适用 NFR ${req.ref} 的结果行。`));
      continue;
    }
    const outcome = parseNfrConclusion(row.conclusionCell);
    if (outcome === "fail") {
      blockers.push(evidenceBlocker("ERR-NFR-027", `NFR ${req.ref} 结论为未通过/不达标（「${row.conclusionCell}」），测试报告不能放行。`));
    } else if (outcome === "invalid") {
      blockers.push(evidenceBlocker("ERR-NFR-027", `NFR ${req.ref} 结论「${row.conclusionCell}」必须为严格枚举（通过/达标/pass 或 未通过/不通过/未达标/fail）。`));
    }
    if (req.evidenceMode === "review" || req.evidenceMode === "manual") {
      const evIds = extractEvIds(row.evidenceCell);
      if (evIds.length > 0) {
        // review/manual evidence may still cite a valid measurement; invalid/cross-purpose EV is rejected
        const anyValid = evIds.some((id) => {
          const ev = state.evidence.find((item) => item.id === id);
          if (!ev) return false;
          return validateNfrEvidenceRecord(state, req, ev, {
            currentFingerprint,
            slotCtx: ctx.slotCtx,
            plan,
            planRow: req.nfrId ? plan.byNfrId[req.nfrId] : undefined,
            environment: ctx.environment,
            acceptedItems,
            requireMeasurement: newFormat,
          }).length === 0;
        });
        if (!anyValid) {
          blockers.push(
            evidenceBlocker("ERR-NFR-028", `NFR ${req.ref}（${req.evidenceMode}）引用的证据 ${evIds.join("、")} 无效；review/manual 型须引用当前评审记录或真人 acceptedItems 精确接受，不得伪造 nfr 证据。`),
          );
        }
        continue;
      }
      if (!reviewOrHumanAccepted(state, req, row)) {
        blockers.push(
          evidenceBlocker(
            "ERR-NFR-028",
            `NFR ${req.ref}（${req.evidenceMode}）缺少当前评审记录或真人 acceptedItems 精确接受（nfr:${req.nfrId ?? req.ref}:${req.evidenceMode}）。`,
          ),
        );
      }
      if (req.priority === "release-blocker" && !reviewOrHumanAccepted(state, req, row)) {
        blockers.push(evidenceBlocker("ERR-NFR-029", `NFR ${req.ref} 为 release-blocker，${req.evidenceMode} 证据必须有评审记录与真人精确接受。`));
      }
      continue;
    }
    // automated
    const evIds = extractEvIds(row.evidenceCell);
    if (evIds.length === 0) {
      if (req.priority === "required" && req.nfrId && humanAcceptsNfr(state, req.nfrId, `nfr:${req.nfrId}`)) {
        blockers.push(evidenceBlocker("ERR-NFR-020", `NFR ${req.ref} 缺少证据（已有人工 acceptedItems 风险接受，仅记录）。`));
      } else {
        blockers.push(evidenceBlocker("ERR-NFR-020", `NFR ${req.ref} 通过结论缺少证据 ID（EV-xxx 或 REVIEW/ESC 引用）。`));
      }
      continue;
    }
    let satisfied = false;
    const specific: EvidenceBlocker[] = [];
    for (const id of evIds) {
      const ev = state.evidence.find((item) => item.id === id);
      if (!ev) {
        specific.push(evidenceBlocker("ERR-NFR-020", `NFR ${req.ref} 引用的证据 ${id} 不存在。`));
        continue;
      }
      const evBlockers = validateNfrEvidenceRecord(state, req, ev, {
        currentFingerprint,
        slotCtx: ctx.slotCtx,
        plan,
        planRow: req.nfrId ? plan.byNfrId[req.nfrId] : undefined,
        environment: ctx.environment,
        acceptedItems,
        requireMeasurement: newFormat,
      });
      if (evBlockers.length === 0) {
        satisfied = true;
        // report summary vs measurement contradiction (numeric check)
        if (ev.measurement && newFormat) {
          const reportValue = firstReportValue(row.measurementText);
          if (reportValue !== undefined && Math.abs(reportValue - ev.measurement.value) > 1e-6 * Math.max(1, Math.abs(ev.measurement.value))) {
            blockers.push(
              evidenceBlocker(
                "ERR-NFR-025",
                `NFR ${req.ref} 报告实测值（${reportValue}）与证据 ${ev.id} 的实测值（${ev.measurement.value} ${ev.measurement.unit}）不一致。`,
              ),
            );
          }
        }
      } else {
        specific.push(...evBlockers);
      }
    }
    if (satisfied) continue;
    // acceptance rules: only missing-evidence can be accepted for `required`; failures/超阈值 never
    if (specific.length > 0) {
      blockers.push(...specific);
      if (req.priority === "release-blocker") {
        blockers.push(evidenceBlocker("ERR-NFR-029", `NFR ${req.ref} 为 release-blocker：证据无效/超阈值不接受普通风险豁免，必须重新测量或转评审。`));
      }
      continue;
    }
    if (req.priority === "required" && req.nfrId && humanAcceptsNfr(state, req.nfrId, `nfr:${req.nfrId}`)) {
      blockers.push(evidenceBlocker("ERR-NFR-020", `NFR ${req.ref} 缺少有效证据（已有人工 acceptedItems 风险接受，仅记录）。`));
      continue;
    }
    blockers.push(evidenceBlocker("ERR-NFR-021", `NFR ${req.ref} 缺少当前有效的 nfr 证据。`));
    if (req.priority === "release-blocker") {
      blockers.push(evidenceBlocker("ERR-NFR-029", `NFR ${req.ref} 为 release-blocker，不能以普通风险豁免替代有效证据。`));
    }
  }
  return dedupeBlockers(blockers);
}

function firstReportValue(text: string): number | undefined {
  const cleaned = text.replace(/\bn\s*=\s*\d+/gi, " ").replace(/样本\s*\d+/g, " ");
  const match = /-?\d+(?:\.\d+)?/.exec(cleaned);
  if (!match) return undefined;
  const value = Number(match[0]);
  return Number.isFinite(value) ? value : undefined;
}

function parseNfrConclusion(raw: string): "pass" | "fail" | "invalid" {
  const text = String(raw ?? "")
    .replace(/[*_`~]/g, "")
    .replace(/[。.]+$/g, "")
    .trim()
    .toLowerCase();
  if (["pass", "通过", "达标"].includes(text)) return "pass";
  if (["fail", "失败", "未通过", "不通过", "未达标", "不达标"].includes(text)) return "fail";
  return "invalid";
}

function extractEvIds(cell: string): string[] {
  return [...new Set([...String(cell ?? "").matchAll(/\bEV-\d{3}\b/g)].map((match) => match[0]))];
}

function dedupeBlockers(blockers: EvidenceBlocker[]): EvidenceBlocker[] {
  const seen = new Set<string>();
  const out: EvidenceBlocker[] = [];
  for (const item of blockers) {
    const key = `${item.code}|${item.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

// --------------------------------------------------------------------------- defect NFR scope (H7)

export function defectAffectedNfrIds(
  state: RequirementState,
  defect: Pick<Defect, "nfrScope" | "affectedNfrIds" | "touchesExecutionPath">,
): { ids: string[]; expanded: boolean; explicit: boolean } {
  const applicable = applicableNfrRequirements(state);
  const all = applicable.requirements;
  const declared = defect.nfrScope?.affectedNfrIds ?? defect.affectedNfrIds;
  const requiredAutomated = all
    .filter((req) => req.evidenceMode === "automated" && (req.priority === "release-blocker" || req.priority === "required"))
    .map((req) => req.nfrId || req.indicator);
  if (Array.isArray(declared)) {
    let ids = declared.filter(Boolean);
    if (ids.length === 0 && defect.touchesExecutionPath === true) {
      // execution-path trigger only maps to performance/resource/capacity NFRs
      const perf = all
        .filter((req) => riskDomainForCategory(req.category).id === "perf-capacity-cost")
        .map((req) => req.nfrId || req.indicator);
      return { ids: [...new Set(perf)], expanded: false, explicit: true };
    }
    return { ids: [...new Set(ids)], expanded: false, explicit: true };
  }
  // execution-path trigger maps only to performance/resource/capacity NFRs
  if (defect.touchesExecutionPath === true) {
    const perf = all
      .filter((req) => riskDomainForCategory(req.category).id === "perf-capacity-cost")
      .map((req) => req.nfrId || req.indicator);
    if (perf.length > 0) return { ids: perf, expanded: false, explicit: false };
  }
  // unable to determine: expand to all applicable required/release-blocker automated NFRs
  if (requiredAutomated.length > 0) {
    return { ids: requiredAutomated, expanded: true, explicit: false };
  }
  return { ids: [], expanded: false, explicit: false };
}

export interface DefectNfrContext {
  slotCtx?: SlotContext;
  plan?: NfrPlanContext;
  environment?: EvidenceEnvironment;
  acceptedItems?: string[];
}

/**
 * Defect NFR re-verification blockers (TODO 56 / H7): affectedNfrIds scope, per-NFR valid
 * evidence, same-environment baseline/after comparison + regression budget, and no best-of-N.
 */
export function defectNfrEvidenceBlockers(
  state: RequirementState,
  defect: Defect,
  currentFingerprint: string | undefined,
  ctx: DefectNfrContext & { evidence?: Evidence[] } = {},
): EvidenceBlocker[] {
  const blockers: EvidenceBlocker[] = [];
  const evidence = ctx.evidence ?? state.evidence;
  const plan = ctx.plan ?? nfrPlanForState(state);
  const applicable = applicableNfrRequirements(state);
  const scope = defectAffectedNfrIds(state, defect);
  const acceptedItems = ctx.acceptedItems ?? acceptedKeysOf(state);
  const touchedNoNfr =
    scope.ids.length === 0 &&
    defect.touchesExecutionPath === true &&
    applicable.requirements.length === 0;
  if (scope.ids.length === 0 && !touchedNoNfr) {
    return blockers;
  }
  const stateView = { ...state, evidence };
  const after = defect.fixedAt ?? "";
  const ids = scope.ids.length > 0 ? scope.ids : [""]; // legacy execution-path fallback: any nfr evidence
  for (const id of ids) {
    const req = applicable.requirements.find((item) => (item.nfrId || item.indicator) === id);
    if (id && !req) {
      blockers.push(evidenceBlocker("ERR-NFR-051", `缺陷 ${defect.id} 的 affectedNfrIds 含未知/不适用 NFR：${id}。`));
      continue;
    }
    if (!req) {
      // touchesExecutionPath with zero applicable NFR: require a valid nfr evidence (legacy contract)
      const selection = selectEvidence(
        stateView,
        {
          purpose: "nfr",
          fingerprint: currentFingerprint,
          after,
          requireMeasurement: plan.format === "v2",
          ...(ctx.slotCtx ? { slot: "nfr" } : {}),
        },
        { currentFingerprint, slotCtx: ctx.slotCtx },
      );
      if (!selection.selected) {
        blockers.push(
          evidenceBlocker("ERR-NFR-021", `缺陷 ${defect.id} 触及执行路径：缺陷验证前必须有当前代码指纹下通过、修复后的 nfr 证据。`),
        );
      }
      continue;
    }
    if (req.evidenceMode !== "automated") {
      if (!reviewOrHumanAccepted(state, req, { key: req.ref, evidenceCell: "", conclusionCell: "" } as NfrReportRow)) {
        blockers.push(
          evidenceBlocker("ERR-NFR-028", `缺陷 ${defect.id} 的 ${req.evidenceMode} 型 NFR ${req.ref} 缺少当前评审记录或真人精确接受。`),
        );
      }
      continue;
    }
    const planRow = req.nfrId ? plan.byNfrId[req.nfrId] : undefined;
    const nfrIdForSelect = req.nfrId ?? req.indicator;
    // latest-attempt rule: never allow an earlier pass to override a later failure
    const attempts = evidence
      .filter(
        (ev) =>
          !ev.baseline &&
          ev.kind === "nfr" &&
          (ev.nfrIds ?? []).includes(nfrIdForSelect) &&
          (!after || ev.at >= after) &&
          (planRow ? !ev.measurement?.planHash || ev.measurement.planHash === plan.planHashByNfrId[nfrIdForSelect] : true),
      )
      .sort((a, b) => String(a.at).localeCompare(String(b.at)));
    for (const ev of attempts) {
      if ((ev.attempt ?? 1) > 1 && (!ev.rerunReason || !ev.rerunCategory)) {
        blockers.push(
          evidenceBlocker("ERR-NFR-054", `NFR 证据 ${ev.id} 为第 ${ev.attempt} 次尝试但缺少 rerunReason/rerunCategory 分类；禁止未分类重跑或 best-of-N。`),
        );
      }
    }
    const latest = attempts.at(-1);
    const selection = selectEvidence(
      stateView,
      {
        purpose: "nfr",
        nfrId: nfrIdForSelect,
        requireNfrId: plan.format === "v2" || state.evidencePolicy?.mode === "v2",
        fingerprint: currentFingerprint,
        after,
        ...(plan.format === "v2" ? { requireMeasurement: true } : {}),
        ...(ctx.slotCtx ? { slot: "nfr" } : {}),
      },
      { currentFingerprint, slotCtx: ctx.slotCtx },
    );
    if (!selection.selected) {
      blockers.push(
        evidenceBlocker(
          "ERR-NFR-021",
          `缺陷 ${defect.id} 的受影响 NFR ${req.ref} 缺少当前指纹、修复后有效的 nfr 证据（${selection.blockers.map((item) => item.message).join("；")}）。`,
        ),
      );
      continue;
    }
    const selected = selection.selected;
    if (latest && latest.id !== selected.id) {
      blockers.push(
        evidenceBlocker(
          "ERR-NFR-054",
          `缺陷 ${defect.id} 的 NFR ${req.ref} 最新尝试 ${latest.id} 未通过/未分类，不能用更早的 ${selected.id} 覆盖（禁止 best-of-N）。`,
        ),
      );
    }
    blockers.push(
      ...validateNfrEvidenceRecord(state, req, selected, {
        currentFingerprint,
        slotCtx: ctx.slotCtx,
        plan,
        planRow,
        environment: ctx.environment,
        acceptedItems,
        requireMeasurement: plan.format === "v2",
      }),
    );
    // performance/resource defects need same-environment baseline + after + regression budget
    const domain = riskDomainForCategory(req.category);
    // Same-environment baseline/budget comparison is enforced for Evidence v2 requirements; legacy
    // states keep the historical "any valid nfr evidence" contract.
    const needsComparison = domain.id === "perf-capacity-cost" && state.evidencePolicy?.mode === "v2";
    if (needsComparison) {
      const budget = defect.nfrScope?.regressionBudget;
      const baselineId = defect.nfrScope?.nfrBaselineEvidenceId;
      const baselineEv = baselineId ? evidence.find((ev) => ev.id === baselineId) : undefined;
      const afterMeasurement = selected.measurement;
      if (!baselineEv) {
        blockers.push(
          evidenceBlocker("ERR-NFR-052", `缺陷 ${defect.id} 属性能/资源域（${req.ref}）：缺少同环境基线证据（phase=baseline，nfrBaselineEvidenceId）；环境不可比时须重测基线。`),
        );
      } else {
        const baselineMeasurement = baselineEv.measurement;
        if (baselineEv.phase !== "baseline") {
          blockers.push(evidenceBlocker("ERR-NFR-052", `缺陷 ${defect.id} 的基线证据 ${baselineEv.id} 未标记 phase=baseline。`));
        }
        if (!baselineMeasurement || !afterMeasurement) {
          blockers.push(evidenceBlocker("ERR-NFR-052", `缺陷 ${defect.id} 缺少基线或修复后的 NFR 实测值摘要。`));
        } else {
          if (baselineMeasurement.environmentHash !== afterMeasurement.environmentHash) {
            blockers.push(
              evidenceBlocker("ERR-NFR-052", `缺陷 ${defect.id} 的基线与修复后 environmentHash 不一致（环境不可比）：必须重测基线，不能跨环境计算改善/回归。`),
            );
          }
          if (
            baselineMeasurement.planHash &&
            afterMeasurement.planHash &&
            baselineMeasurement.planHash !== afterMeasurement.planHash
          ) {
            blockers.push(evidenceBlocker("ERR-NFR-052", `缺陷 ${defect.id} 的基线与修复后 planHash 不一致：测量方案变化，需重测基线。`));
          }
          if (!budget) {
            blockers.push(
              evidenceBlocker("ERR-NFR-053", `缺陷 ${defect.id} 属性能/资源域（${req.ref}）：缺少 regressionBudget（同环境基线值/修复后值/回归预算）。`),
            );
          } else if (budget.nfrId !== (req.nfrId ?? req.indicator)) {
            blockers.push(evidenceBlocker("ERR-NFR-053", `缺陷 ${defect.id} 的 regressionBudget.nfrId=${budget.nfrId} 与受影响 ${req.ref} 不一致。`));
          } else {
            const baselineValue = baselineMeasurement.value;
            const afterValue = afterMeasurement.value;
            const exceeded =
              budget.operator === "ratio"
                ? baselineValue > 0 && ((afterValue - baselineValue) / baselineValue) * 100 > budget.value
                : afterValue - baselineValue > budget.value;
            if (exceeded) {
              blockers.push(
                evidenceBlocker(
                  "ERR-NFR-053",
                  `缺陷 ${defect.id} 的 ${req.ref} 修复后 ${afterValue}${afterMeasurement.unit} 相对基线 ${baselineValue}${baselineMeasurement.unit} 超过回归预算（${budget.operator} ${budget.value}，依据：${budget.basis}）。`,
                ),
              );
            }
          }
        }
      }
    }
  }
  return dedupeBlockers(blockers);
}

// --------------------------------------------------------------------------- independent verification (H8)

export function independentVerificationBlockers(
  state: RequirementState,
  reportMarkdown: string,
  ctx: { currentFingerprint?: string; slotCtx?: SlotContext } = {},
): EvidenceBlocker[] {
  const blockers: EvidenceBlocker[] = [];
  const applicable = applicableNfrRequirements(state);
  if (applicable.unconfirmed || applicable.zero) return blockers;
  const plan = nfrPlanForState(state);
  const releaseBlockers = applicable.requirements.filter(
    (req) => req.priority === "release-blocker" && req.evidenceMode === "automated",
  );
  if (releaseBlockers.length === 0) return blockers;
  const acceptedItems = acceptedKeysOf(state);
  const section = findSection(reportMarkdown, ["验证方式与范围裁剪"]);
  const body = section?.body ?? "";
  const summaryMode = /仅证据汇总/.test(body);
  const claimsIndependent = /独立验证通过/.test(body) && !/不得.*独立验证|不.*等同.*独立验证|未.*独立验证通过/.test(body);
  for (const req of releaseBlockers) {
    const key = req.nfrId ?? req.indicator;
    const selection = selectEvidence(
      state,
      {
        purpose: "nfr",
        nfrId: key,
        requireNfrId: false,
        fingerprint: ctx.currentFingerprint,
        ...(plan.format === "v2" ? { requireMeasurement: true } : {}),
      },
      { currentFingerprint: ctx.currentFingerprint, slotCtx: ctx.slotCtx },
    );
    const testerEv = state.evidence.find(
      (ev) =>
        ev.id === selection.selected?.id &&
        ev.runBy?.role === "req-tester" &&
        !ev.baseline &&
        ev.exitCode === 0,
    );
    if (testerEv) continue;
    // no independent tester evidence
    if (!summaryMode) {
      blockers.push(
        evidenceBlocker(
          "ERR-NFR-055",
          `release-blocker NFR ${key} 仅由开发/未知角色执行：需测试角色独立复测（req_verify），或在报告「验证方式与范围裁剪」显式声明「仅证据汇总」并登记授权与残余风险。`,
        ),
      );
      continue;
    }
    if (claimsIndependent) {
      blockers.push(evidenceBlocker("ERR-NFR-056", `报告声明「仅证据汇总」却同时声称「独立验证通过」：不得把汇总等同独立验证通过。`));
    }
    const scopeLine = /(裁剪范围|范围)[:：]\s*(.+)/.exec(body)?.[2]?.trim() ?? "";
    const residualLine = /(残余风险|residual)[:：]\s*(.+)/.exec(body)?.[2]?.trim() ?? "";
    if (!scopeLine || scopeLine.length < 4) {
      blockers.push(evidenceBlocker("ERR-NFR-056", `仅证据汇总报告缺少裁剪范围（未独立复测的 TC/NFR/证据列表）。`));
    }
    if (!residualLine || residualLine.length < 4) {
      blockers.push(evidenceBlocker("ERR-NFR-056", `仅证据汇总报告缺少残余风险说明。`));
    }
    const authorized =
      acceptsRawItem(state, (item) => item === "evidence-summary" || item === `evidence-summary:${key.toLowerCase()}`) ||
      acceptedItems.includes("evidence-summary") ||
      acceptedItems.includes(`evidence-summary:${key}`);
    if (!authorized) {
      blockers.push(
        evidenceBlocker(
          "ERR-NFR-056",
          `仅证据汇总缺少真人授权：resolved ESC acceptedItems 须精确包含 evidence-summary 或 evidence-summary:${key}。`,
        ),
      );
    }
    if (state.verificationSummary) {
      if (state.verificationSummary.mode !== "evidence-summary") {
        blockers.push(evidenceBlocker("ERR-NFR-056", "state.verificationSummary.mode 与报告「仅证据汇总」不一致。"));
      }
      if ((state.verificationSummary.scope ?? []).length === 0) {
        blockers.push(evidenceBlocker("ERR-NFR-056", "state.verificationSummary 缺少裁剪范围 scope。"));
      }
      if ((state.verificationSummary.residualRisks ?? []).length === 0) {
        blockers.push(evidenceBlocker("ERR-NFR-056", "state.verificationSummary 缺少残余风险 residualRisks。"));
      }
      if (!state.verificationSummary.authorizationEscalationId) {
        blockers.push(evidenceBlocker("ERR-NFR-056", "state.verificationSummary 缺少授权 ESC 引用。"));
      }
    }
    return dedupeBlockers(blockers);
  }
  return dedupeBlockers(blockers);
}

// --------------------------------------------------------------------------- post-release closure (H8)

/** High-risk post-release requirements: release-blocker NFR in reliability/performance/compatibility. */
export function postReleaseRequired(state: RequirementState): { required: boolean; nfrIds: string[] } {
  const applicable = applicableNfrRequirements(state);
  const nfrIds: string[] = [];
  for (const req of applicable.requirements) {
    if (req.priority !== "release-blocker") continue;
    const domain = riskDomainForCategory(req.category).id;
    if (
      domain === "availability-reliability" ||
      domain === "perf-capacity-cost" ||
      domain === "compatibility-deployment"
    ) {
      nfrIds.push(req.nfrId ?? req.indicator);
    }
  }
  return { required: nfrIds.length > 0, nfrIds };
}

/** GA post-release section blockers (monitoring / alert threshold / observation window / rollback). */
export function postReleaseBlockers(state: RequirementState, gaMarkdown: string): EvidenceBlocker[] {
  const required = postReleaseRequired(state);
  if (!required.required) return [];
  const fullyAccepted = required.nfrIds.every((id) =>
    acceptsRawItem(state, (item) => item === `post-release:${id.toLowerCase()}` || item === `post-release:${id.toLowerCase()}:accepted`),
  );
  const section = findSection(gaMarkdown, ["上线后监控与回滚", "上线后监控"]);
  const body = section?.body ?? "";
  if (fullyAccepted) return [];
  if (!section) {
    return [
      evidenceBlocker(
        "ERR-NFR-057",
        "高风险可靠性/性能/兼容性 release-blocker NFR 的 GA 文档缺少「上线后监控与回滚」章节（监控指标/告警阈值/观察期/回滚条件）。",
      ),
    ];
  }
  const checks: Array<[string, RegExp]> = [
    ["监控指标", /监控|指标|采集/],
    ["告警阈值", /告警|阈值|触发条件/],
    ["观察期", /观察期|观察窗口|时长/],
    ["回滚条件", /回滚/],
  ];
  const blockers: EvidenceBlocker[] = [];
  for (const [label, pattern] of checks) {
    if (!pattern.test(body)) {
      blockers.push(
        evidenceBlocker("ERR-NFR-057", `GA「上线后监控与回滚」缺少${label}（关联 NFR：${required.nfrIds.join("、")}）；低风险/无 release-blocker 不要求。`),
      );
    }
  }
  return blockers;
}

export { formatEvidenceBlockers };
