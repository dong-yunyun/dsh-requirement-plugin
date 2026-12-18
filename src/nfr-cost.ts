/**
 * NFR applicability cost evaluation events (TODO 50 / PR-0): collect-only metrics for cost analysis
 * (`nfr.applicability.*` events, summary computation) and pilot config validation. These metrics
 * NEVER drive gates (except pilot config/report validation); default profile is `full`.
 */
import type {
  NfrApplicabilityPilot,
  NfrChallengeProfile,
  RequirementState,
  Stage,
  Role,
} from "./types.js";

export interface NfrCostEvent {
  schemaVersion: 1;
  event:
    | "nfr.applicability.review.started"
    | "nfr.applicability.challenge.asked"
    | "nfr.applicability.challenge.answered"
    | "nfr.applicability.challenge.verdict"
    | "nfr.applicability.confirmed"
    | "nfr.applicability.invalidated"
    | "nfr.applicability.cost.sampled"
    | "nfr.applicability.pilot.started"
    | "nfr.applicability.pilot.ended"
    | "nfr.applicability.cost.summary";
  requirementId: string;
  requirementType: "normal" | "hotfix";
  executionMode: "standard" | "simple";
  stage: Stage;
  round?: number;
  challengeProfile: NfrChallengeProfile;
  actor?: string;
  reviewerRole?: Role;
  authorRole?: Role;
  category?: string;
  questionId?: string;
  verdict?: "upheld" | "overturned";
  outcome?: "zero" | "some" | "confirmed" | "invalidated" | "applied" | "suspended";
  startedAt?: string;
  endedAt?: string;
  durationMs?: number;
  turns?: { reviewer?: number; author?: number; lead?: number };
  tokens?: { input?: number; output?: number; total?: number };
  fill?: { chars?: number; durationMs?: number; fields?: number };
  sampling?: {
    reportId: string;
    sampledCategories: string[];
    excludedCategories: string[];
    precheckHitCovered: boolean;
    minPerRequirement?: number;
  };
  gateBlockedMs?: number;
  blockedStages?: Stage[];
  source: "plugin-event" | "manual-sample" | "host-usage";
  note?: string;
}

export const NFR_COST_EVENT_SCHEMA = 1;
export const NFR_COST_EVENTS: NfrCostEvent["event"][] = [
  "nfr.applicability.review.started",
  "nfr.applicability.challenge.asked",
  "nfr.applicability.challenge.answered",
  "nfr.applicability.challenge.verdict",
  "nfr.applicability.confirmed",
  "nfr.applicability.invalidated",
  "nfr.applicability.cost.sampled",
  "nfr.applicability.pilot.started",
  "nfr.applicability.pilot.ended",
  "nfr.applicability.cost.summary",
];

const ALLOWED_FIELDS = new Set([
  "schemaVersion", "event", "requirementId", "requirementType", "executionMode", "stage", "round",
  "challengeProfile", "actor", "reviewerRole", "authorRole", "category", "questionId", "verdict",
  "outcome", "startedAt", "endedAt", "durationMs", "turns", "tokens", "fill", "sampling",
  "gateBlockedMs", "blockedStages", "source", "note",
]);

/** Validate and normalize a cost event; rejects unknown fields or sensitive body-like payloads. */
export function nfrCostEvent(input: Partial<NfrCostEvent>): NfrCostEvent {
  const errors: string[] = [];
  if (!input.event || !NFR_COST_EVENTS.includes(input.event)) errors.push("event 非法");
  if (!input.requirementId) errors.push("缺少 requirementId");
  if (!input.requirementType) errors.push("缺少 requirementType");
  if (!input.executionMode) errors.push("缺少 executionMode");
  if (!input.stage) errors.push("缺少 stage");
  if (!input.source) errors.push("缺少 source");
  for (const key of Object.keys(input)) {
    if (!ALLOWED_FIELDS.has(key)) errors.push(`未知字段：${key}`);
  }
  if (input.note && /(?:^|\s)(?:sk-|Bearer\s|password|token=)|[A-Za-z]:\\|\/home\//.test(input.note)) {
    errors.push("note 含敏感/路径内容（OPT-12 脱敏要求）");
  }
  if (errors.length > 0) throw new Error(`[ERR-NFR-015] nfr 成本事件非法：${errors.join("；")}`);
  return {
    ...input,
    schemaVersion: NFR_COST_EVENT_SCHEMA,
    challengeProfile: input.challengeProfile ?? "full",
  } as NfrCostEvent;
}

export function createCostEvent(
  state: RequirementState,
  event: NfrCostEvent["event"],
  extra: Partial<NfrCostEvent> = {},
): NfrCostEvent {
  return nfrCostEvent({
    event,
    requirementId: state.id,
    requirementType: state.type,
    executionMode: state.mode === "simple" ? "simple" : "standard",
    stage: state.stage,
    challengeProfile: state.nfrApplicabilityPilot?.mode === "sampled-pilot" ? "sampled" : "full",
    actor: extra.actor,
    source: "plugin-event",
    ...extra,
  });
}

export interface NfrCostSummary {
  events: number;
  requirements: number;
  zeroRequirements: number;
  someRequirements: number;
  challengeAsked: number;
  challengeVerdicts: number;
  overturned: number;
  overturnedRate: number;
  invalidationCount: number;
  avgChallengesPerZero: number;
  lastEventAt?: string;
  byEvent: Record<string, number>;
}

/** Aggregate cost metrics from a raw event list (only counting; no gate influence). */
export function collectNfrCostMetrics(state: RequirementState, events: NfrCostEvent[]): NfrCostSummary {
  const list = events.filter((event) => event.requirementId === state.id);
  const byEvent: Record<string, number> = {};
  for (const event of list) byEvent[event.event] = (byEvent[event.event] ?? 0) + 1;
  const confirmed = list.filter((event) => event.event === "nfr.applicability.confirmed");
  const zeroRequirements = confirmed.filter((event) => event.outcome === "zero").length;
  const someRequirements = confirmed.filter((event) => event.outcome === "some").length;
  const verdicts = list.filter((event) => event.event === "nfr.applicability.challenge.verdict");
  const overturned = verdicts.filter((event) => event.verdict === "overturned").length;
  const last = list.map((event) => event.endedAt ?? event.startedAt ?? "").filter(Boolean).sort().at(-1);
  const challengeAsked = list.filter((event) => event.event === "nfr.applicability.challenge.asked").length;
  return {
    events: list.length,
    requirements: new Set(list.map((event) => event.requirementId)).size,
    zeroRequirements,
    someRequirements,
    challengeAsked,
    challengeVerdicts: verdicts.length,
    overturned,
    overturnedRate: verdicts.length === 0 ? 0 : Math.round((overturned / verdicts.length) * 1000) / 1000,
    invalidationCount: byEvent["nfr.applicability.invalidated"] ?? 0,
    avgChallengesPerZero: zeroRequirements === 0 ? 0 : Math.round((challengeAsked / zeroRequirements) * 100) / 100,
    ...(last ? { lastEventAt: last } : {}),
    byEvent,
  };
}

export interface CostReportSampleSummary {
  reportId: string;
  decision: "full" | "sampled-pilot" | "tiered" | "adjust" | "no-go";
  independentReviewer?: string;
  humanConfirmedBy?: string;
  humanConfirmationItem?: string;
  reportDigest?: string;
  reviewedAt?: string;
  confirmedAt?: string;
}

/**
 * Validate the operator pilot configuration against the approved cost-evaluation report (PR-0).
 * Default (no config) = full; `sampled-pilot` requires an approved report reference. AI/lead
 * self-approval is not accepted: independentReviewer must exist and the human confirmation item
 * must match `nfr-cost:<reportId>:<decision>`.
 */
export function validatePilotConfig(
  config: NfrApplicabilityPilot | undefined,
  report: CostReportSampleSummary | undefined,
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!config || config.mode === "full") return { ok: true, errors };
  if (config.mode !== "sampled-pilot") {
    errors.push(`[ERR-NFR-015] nfrApplicabilityPilot.mode 非法：${String(config.mode)}（仅 full / sampled-pilot）。`);
    return { ok: false, errors };
  }
  if (!config.reportId || !config.reportDigest) {
    errors.push("[ERR-NFR-015] sampled-pilot 必须引用已批准的《成本评估报告》（reportId + reportDigest）。");
  }
  if (!report) {
    errors.push("[ERR-NFR-017] 成本评估报告缺失，不能启用 sampled-pilot（默认 full）。");
    return { ok: false, errors };
  }
  if (config.reportId !== report.reportId) errors.push("[ERR-NFR-015] 报告 ID 与配置不一致。");
  if (config.reportDigest && report.reportDigest && config.reportDigest !== report.reportDigest) {
    errors.push("[ERR-NFR-015] 报告摘要与配置不一致（报告被篡改或过期）。");
  }
  if (report.decision !== "sampled-pilot" && report.decision !== "tiered" && report.decision !== "full") {
    errors.push(`[ERR-NFR-015] 报告决策为 ${report.decision}，不允许启用 sampled-pilot。`);
  }
  if (!report.independentReviewer || !report.humanConfirmedBy) {
    errors.push("[ERR-NFR-017] 成本评估报告缺少独立评审意见或真人确认（不由主控/AI 自批）。");
  }
  if (
    report.humanConfirmationItem !== `nfr-cost:${report.reportId}:${report.decision}` ||
    report.humanConfirmationItem !== `nfr-cost:${config.reportId}:${report.decision}`
  ) {
    errors.push(`[ERR-NFR-017] 真人确认记录未精确接受 nfr-cost:${config.reportId}:${report.decision}。`);
  }
  if (config.endedAt && config.endedAt < (config.startedAt ?? "")) {
    errors.push("[ERR-NFR-015] 试点已到期（endedAt 早于 startedAt），新建需求回 full。");
  }
  return { ok: errors.length === 0, errors };
}

/** Gate-relevant profile resolution: default full; sampled only with valid approved report. */
export function pilotProfileFor(
  config: NfrApplicabilityPilot | undefined,
  report: CostReportSampleSummary | undefined,
): { profile: NfrChallengeProfile; errors: string[] } {
  if (!config || config.mode === "full") return { profile: "full", errors: [] };
  const check = validatePilotConfig(config, report);
  if (!check.ok) return { profile: "full", errors: check.errors };
  return { profile: "sampled", errors: [] };
}

/**
 * Summarize a cost-evaluation report markdown: requires the dimensions section, option comparison,
 * go/no-go decision, independent review and human confirmation record.
 */
export function summarizeCostReport(markdown: string): {
  ok: boolean;
  errors: string[];
  decision?: string;
} {
  const errors: string[] = [];
  for (const keyword of ["口径", "样本", "指标结果", "选项对比", "安全", "停止条件", "决策建议", "独立评审", "真人确认"]) {
    if (!markdown.includes(keyword)) errors.push(`《成本评估报告》缺少必备内容：${keyword}`);
  }
  const decision =
    /decision\s*[:：]\s*(full|sampled-pilot|tiered|adjust|no-go)/i.exec(markdown)?.[1] ??
    /(?:决策建议|结论)[^\n]*?(full|sampled-pilot|tiered|adjust|no-go)/.exec(markdown)?.[1] ??
    /(full|sampled-pilot|tiered|adjust|no-go)/.exec(markdown)?.[1];
  if (!decision) errors.push("[ERR-NFR-017] 《成本评估报告》缺少 go/no-go 决策（full/sampled-pilot/tiered/adjust/no-go）。");
  if (!/nfr-cost:[A-Za-z0-9_.-]+:(full|sampled-pilot|tiered|adjust|no-go)/.test(markdown)) {
    errors.push("[ERR-NFR-017] 《成本评估报告》缺少真人确认项 nfr-cost:<reportId>:<decision>。");
  }
  if (!/独立评审/.test(markdown) || /主控自批|AI 自批|auto-approved/.test(markdown)) {
    errors.push("[ERR-NFR-017] 成本评估报告未记录独立评审，或出现自批标记。");
  }
  return { ok: errors.length === 0, errors, ...(decision ? { decision } : {}) };
}
