/**
 * Requirement process metrics (TODO 28 / OPT-10, shared with TODO 18).
 *
 * `buildMetrics` is the authoritative pure derivation from state + events; `metrics.json` (under
 * `<controlDir>/.requirements/<id>/`, excluded from git) is only a best-effort cache.
 */
import { existsSync, mkdirSync, readFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import type { RequirementState, Stage } from "./types.js";
import { requirementDir, eventsFile } from "./requirement-paths.js";
import { readEventsFull } from "./archive.js";
import { atomicWriteJson, nowIso } from "./util.js";

export interface RequirementMetrics {
  schemaVersion: 1;
  updatedAt: string;
  stageDurationsMs: Partial<Record<Stage, number>>;
  reviewRounds: Record<string, number>;
  rework: {
    findingsRaised: number;
    findingsClosed: number;
    observationDisposed: number;
    defectFixRounds: number;
  };
  gateBlocks: Record<string, number>;
  defects: Record<
    string,
    { commands: number; globalRuns: number; roleTurns: number; fixToVerifyMs?: number }
  >;
  verification: Record<string, number>;
  commandRuns: number;
}

function eventDetail(event: Record<string, unknown>): Record<string, unknown> {
  const detail = event.detail;
  return detail && typeof detail === "object" ? (detail as Record<string, unknown>) : {};
}

function isGlobalVerifyEvent(detail: Record<string, unknown>): boolean {
  if (detail.scope === "global") return true;
  const names = Array.isArray(detail.names) ? detail.names.map(String) : [];
  return names.includes("functional") || names.includes("test");
}

export function buildMetrics(
  state: RequirementState,
  eventsInput?: Array<Record<string, unknown>>,
): RequirementMetrics {
  let events = eventsInput;
  if (!events) {
    try {
      events = readEventsFull(state.controlDir, state.id);
    } catch {
      events = [];
    }
  }
  const stageDurationsMs: Partial<Record<Stage, number>> = {};
  const history = state.history ?? [];
  for (let index = 0; index < history.length; index += 1) {
    const entry = history[index];
    if (!entry.to) continue;
    const next = history[index + 1];
    const start = Date.parse(entry.at);
    const end = next ? Date.parse(next.at) : Date.parse(state.updatedAt || nowIso());
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
    stageDurationsMs[entry.to as Stage] =
      (stageDurationsMs[entry.to as Stage] ?? 0) + (end - start);
  }
  const reviewRounds: Record<string, number> = {};
  for (const review of state.reviews ?? []) {
    reviewRounds[review.stage] = (reviewRounds[review.stage] ?? 0) + 1;
  }
  let findingsRaised = 0;
  let findingsClosed = 0;
  let observationDisposed = 0;
  for (const review of state.reviews ?? []) {
    findingsRaised += review.findings?.length ?? 0;
    findingsClosed += (review.findings ?? []).filter(
      (finding) => finding.status === "closed" || finding.status === "waived",
    ).length;
    observationDisposed += (review.observations ?? []).filter(
      (observation) => observation.status === "disposed",
    ).length;
  }
  const gateBlocks: Record<string, number> = {};
  const verification: Record<string, number> = {};
  const defects: RequirementMetrics["defects"] = {};
  let commandRuns = 0;
  let defectFixRounds = 0;
  const ensureDefect = (id: string) => {
    defects[id] = defects[id] ?? { commands: 0, globalRuns: 0, roleTurns: 0 };
    return defects[id];
  };
  for (const defect of state.defects ?? []) {
    const record = ensureDefect(defect.id);
    const turns: string[] = [];
    if (defect.raisedBy) turns.push(defect.raisedBy);
    if (defect.fixedBy) turns.push(defect.fixedBy);
    if (defect.verifiedBy) turns.push(defect.verifiedBy);
    let switches = 0;
    for (let index = 1; index < turns.length; index += 1) {
      if (turns[index] !== turns[index - 1]) switches += 1;
    }
    record.roleTurns = switches;
    if (defect.fixedAt && defect.verifiedAt) {
      const ms = Date.parse(defect.verifiedAt) - Date.parse(defect.fixedAt);
      if (Number.isFinite(ms) && ms >= 0) record.fixToVerifyMs = ms;
    }
  }
  for (const event of events) {
    const action = String(event.action ?? "");
    const detail = eventDetail(event);
    if (action === "gate.blocked") {
      const codes = Array.isArray(detail.codes)
        ? detail.codes.map(String)
        : [String(detail.code ?? "GATE")];
      for (const code of codes.length ? codes : ["GATE"]) {
        gateBlocks[code] = (gateBlocks[code] ?? 0) + 1;
      }
    } else if (action === "defect.fix") {
      defectFixRounds += 1;
      if (detail.defectId) ensureDefect(String(detail.defectId)).commands += 1;
    } else if (action === "verify.run") {
      commandRuns += 1;
      const plans = Array.isArray(detail.plans) ? detail.plans : [];
      const slots = plans.length
        ? plans.map((plan) => String((plan as Record<string, unknown>).kind ?? ""))
        : Array.isArray(detail.names)
          ? detail.names.map(String)
          : [];
      for (const slot of slots) {
        if (!slot) continue;
        verification[slot] = (verification[slot] ?? 0) + 1;
      }
      if (detail.defectId) {
        const record = ensureDefect(String(detail.defectId));
        record.commands += 1;
        if (isGlobalVerifyEvent(detail)) record.globalRuns += 1;
      }
    } else if (action === "finding.close" || action === "finding.waive") {
      // Counted from state above; events kept for traceability.
    }
  }
  // Fallback when events are absent (legacy states / fixtures): derive from evidence.
  if (commandRuns === 0 && (state.evidence ?? []).length > 0) {
    for (const evidence of state.evidence) {
      if (evidence.baseline) continue;
      verification[evidence.kind] = (verification[evidence.kind] ?? 0) + 1;
      commandRuns += 1;
      if (evidence.defectId) {
        const record = ensureDefect(evidence.defectId);
        record.commands += 1;
        if (evidence.kind === "functional" || evidence.kind === "test" || evidence.scope === "global") {
          record.globalRuns += 1;
        }
      }
    }
  }
  if (defectFixRounds === 0) {
    defectFixRounds = (state.defects ?? []).filter((defect) => Boolean(defect.fixedAt)).length;
  }
  return {
    schemaVersion: 1,
    updatedAt: nowIso(),
    stageDurationsMs,
    reviewRounds,
    rework: { findingsRaised, findingsClosed, observationDisposed, defectFixRounds },
    gateBlocks,
    defects,
    verification,
    commandRuns,
  };
}

function metricsPath(controlDir: string, id: string): string {
  return path.join(requirementDir(controlDir, id), "metrics.json");
}

export function readMetrics(
  controlDir: string,
  id: string,
  state: RequirementState,
): RequirementMetrics {
  const file = metricsPath(controlDir, id);
  try {
    if (existsSync(file)) {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as RequirementMetrics;
      if (parsed && parsed.schemaVersion === 1) return parsed;
    }
  } catch {
    // Corrupt cache: rebuild below.
  }
  return buildMetrics(state);
}

/** Best-effort write of the derived metrics cache; never throws into the caller path. */
export function refreshMetrics(controlDir: string, state: RequirementState): void {
  try {
    const metrics = buildMetrics(state);
    const dir = requirementDir(controlDir, state.id);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    atomicWriteJson(metricsPath(controlDir, state.id), metrics);
  } catch {
    // Metrics are advisory; a failure must not break the main flow.
  }
}

/** Append one metric-relevant event to events.jsonl (process artifact, not in git). */
export function recordMetricEvent(
  controlDir: string,
  id: string,
  event: string,
  detail: Record<string, unknown>,
): void {
  try {
    const file = eventsFile(controlDir, id);
    mkdirSync(path.dirname(file), { recursive: true });
    appendFileSync(
      file,
      `${JSON.stringify({ at: nowIso(), action: event, detail })}\n`,
      "utf8",
    );
  } catch {
    // best-effort
  }
}

/** Compact metrics summary for req_status (3–5 lines). */
export function renderMetricsSummary(metrics: RequirementMetrics): string {
  const stages = Object.entries(metrics.stageDurationsMs)
    .map(([stage, ms]) => `${stage}=${Math.round((ms ?? 0) / 100) / 10}s`)
    .join("、") || "无";
  const topBlocks = Object.entries(metrics.gateBlocks)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([code, count]) => `${code}×${count}`)
    .join("、") || "无";
  const verifications = Object.entries(metrics.verification)
    .map(([slot, count]) => `${slot}×${count}`)
    .join("、") || "无";
  const defectCost = Object.entries(metrics.defects)
    .map(
      ([id, item]) =>
        `${id}：命令 ${item.commands} 次/全局 ${item.globalRuns} 次/往返 ${item.roleTurns}${item.fixToVerifyMs !== undefined ? `/修复耗时 ${item.fixToVerifyMs}ms` : ""}`,
    )
    .join("；") || "无";
  return [
    "## 度量摘要",
    `- 阶段耗时：${stages}`,
    `- 评审轮次：${Object.entries(metrics.reviewRounds).map(([stage, count]) => `${stage}×${count}`).join("、") || "无"}；返工：缺陷修复 ${metrics.rework.defectFixRounds} 轮/意见 ${metrics.rework.findingsRaised}/${metrics.rework.findingsClosed} 闭环/观察处置 ${metrics.rework.observationDisposed}`,
    `- 门禁失败 Top：${topBlocks}；验证命令次数：${verifications}`,
    `- 缺陷修复成本：${defectCost}`,
  ].join("\n");
}
