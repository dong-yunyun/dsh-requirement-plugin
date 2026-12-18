/**
 * NFR measurement JSON parsing and independent verdict computation (TODO 54 / H5).
 * The plugin recomputes the verdict from the measured value + threshold (exit code and any
 * self-reported verdict are auxiliary only) and checks the plan/environment freshness.
 */
import type {
  EvidenceBlocker,
  } from "./evidence-model.js";
import {
  computeEnvironmentHash,
  evidenceBlocker,
  thresholdSatisfied,
} from "./evidence-model.js";
import type {
  EvidenceEnvironment,
  NfrAggregate,
  NfrMeasurementSummary,
  NfrThreshold,
} from "./types.js";
import type { NfrPlanRow } from "./nfr-plan.js";
import { sha256 } from "./util.js";

export const NFR_RESULT_MAX_BYTES = 2 * 1024 * 1024;
const AGGREGATES: NfrAggregate[] = ["mean", "p95", "p99", "max", "min", "sum", "ratio", "count"];
const OPERATORS = ["<", "<=", ">", ">=", "=="];
const ENV_HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;

export interface NfrMeasurementResult {
  schemaVersion: 1;
  nfrId: string;
  scenario: string;
  metric: string;
  value: number;
  unit: string;
  aggregate: NfrAggregate;
  sampleCount: number;
  samples?: number[];
  threshold: NfrThreshold;
  baselineValue?: number;
  baselineEvidenceId?: string;
  environmentHash: string;
  planHash?: string;
  verdict?: "pass" | "fail";
  measuredAt?: string;
  tool?: string;
  scriptHash?: string;
}

function fail(code: string, message: string): EvidenceBlocker {
  return evidenceBlocker(code, message);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Extract candidate JSON objects that carry an `nfrId` field from a log/stdout text. */
function extractJsonObjects(text: string): unknown[] {
  const trimmed = text.trim();
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return [parsed];
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // fall through to scanning
  }
  const found: unknown[] = [];
  const pushUnique = (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const key = JSON.stringify(value);
    if (!found.some((entry) => JSON.stringify(entry) === key)) found.push(value);
  };
  for (const line of text.split(/\r?\n/)) {
    const trimmedLine = line.trim();
    if (!trimmedLine.startsWith("{") || !trimmedLine.endsWith("}")) continue;
    try {
      pushUnique(JSON.parse(trimmedLine));
    } catch {
      // not a standalone JSON line
    }
  }
  let index = 0;
  while (index < text.length) {
    const start = text.indexOf("{", index);
    if (start < 0) break;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let cursor = start; cursor < text.length; cursor += 1) {
      const ch = text[cursor];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          end = cursor;
          break;
        }
      }
    }
    if (end < 0) break;
    const candidate = text.slice(start, end + 1);
    if (/"(nfrId|schemaVersion)"\s*:/.test(candidate)) {
      try {
        pushUnique(JSON.parse(candidate));
      } catch {
        // malformed fragment
      }
    }
    index = end + 1;
  }
  return found;
}

function validateResultShape(value: unknown): { result?: NfrMeasurementResult; errors: EvidenceBlocker[] } {
  const errors: EvidenceBlocker[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { errors: [fail("ERR-NFR-045", "NFR 测量结果不是 JSON 对象。")] };
  }
  const raw = value as Record<string, unknown>;
  if (raw.schemaVersion !== 1) {
    errors.push(fail("ERR-NFR-045", `NFR 测量结果 schemaVersion 必须为 1（当前 ${String(raw.schemaVersion)}）。`));
  }
  const nfrId = typeof raw.nfrId === "string" ? raw.nfrId.trim() : "";
  if (!/^NFR-\d{3}$/.test(nfrId)) errors.push(fail("ERR-NFR-045", `NFR 测量结果 nfrId 非法：「${nfrId || "(空)"}」。`));
  const scenario = typeof raw.scenario === "string" ? raw.scenario.trim() : "";
  if (!scenario) errors.push(fail("ERR-NFR-045", "NFR 测量结果缺少 scenario。"));
  const metric = typeof raw.metric === "string" ? raw.metric.trim() : "";
  if (!metric) errors.push(fail("ERR-NFR-045", "NFR 测量结果缺少 metric。"));
  const unit = typeof raw.unit === "string" ? raw.unit.trim() : "";
  if (!unit) errors.push(fail("ERR-NFR-045", "NFR 测量结果缺少 unit。"));
  if (!isFiniteNumber(raw.value)) errors.push(fail("ERR-NFR-045", "NFR 测量结果 value 必须为有限数值。"));
  const aggregate = String(raw.aggregate ?? "") as NfrAggregate;
  if (!AGGREGATES.includes(aggregate)) {
    errors.push(fail("ERR-NFR-045", `NFR 测量结果 aggregate 非法：「${String(raw.aggregate)}」。`));
  }
  if (!isFiniteNumber(raw.sampleCount) || raw.sampleCount < 1 || !Number.isInteger(raw.sampleCount)) {
    errors.push(fail("ERR-NFR-045", "NFR 测量结果 sampleCount 必须为正整数。"));
  }
  const thresholdRaw = raw.threshold;
  let threshold: NfrThreshold | undefined;
  if (!thresholdRaw || typeof thresholdRaw !== "object" || Array.isArray(thresholdRaw)) {
    errors.push(fail("ERR-NFR-045", "NFR 测量结果缺少 threshold。"));
  } else {
    const t = thresholdRaw as Record<string, unknown>;
    const operator = String(t.operator ?? "");
    if (!OPERATORS.includes(operator)) {
      errors.push(fail("ERR-NFR-046", `NFR 阈值操作符不受支持：「${operator}」。`));
    }
    if (!isFiniteNumber(t.value)) errors.push(fail("ERR-NFR-046", "NFR 阈值 value 必须为数值。"));
    const unitText = typeof t.unit === "string" ? t.unit.trim() : "";
    if (!unitText) errors.push(fail("ERR-NFR-046", "NFR 阈值缺少 unit。"));
    if (OPERATORS.includes(operator) && isFiniteNumber(t.value) && unitText) {
      threshold = { operator: operator as NfrThreshold["operator"], value: t.value, unit: unitText };
    }
  }
  const environmentHash = typeof raw.environmentHash === "string" ? raw.environmentHash.trim() : "";
  if (!ENV_HASH_PATTERN.test(environmentHash)) {
    errors.push(fail("ERR-NFR-049", "NFR 测量结果缺少/非法 environmentHash（需 sha256:<64hex>）。"));
  }
  if (raw.verdict !== undefined && raw.verdict !== "pass" && raw.verdict !== "fail") {
    errors.push(fail("ERR-NFR-025", `NFR 测量结果 verdict 非 pass/fail：「${String(raw.verdict)}」。`));
  }
  if (raw.samples !== undefined) {
    if (!Array.isArray(raw.samples) || raw.samples.some((entry) => !isFiniteNumber(entry))) {
      errors.push(fail("ERR-NFR-045", "NFR 测量结果 samples 必须为数值数组。"));
    }
  }
  if (raw.baselineValue !== undefined && !isFiniteNumber(raw.baselineValue)) {
    errors.push(fail("ERR-NFR-045", "NFR 测量结果 baselineValue 必须为数值。"));
  }
  if (errors.length > 0) return { errors };
  const result: NfrMeasurementResult = {
    schemaVersion: 1,
    nfrId,
    scenario,
    metric,
    value: raw.value as number,
    unit,
    aggregate,
    sampleCount: raw.sampleCount as number,
    ...(Array.isArray(raw.samples) ? { samples: raw.samples as number[] } : {}),
    threshold: threshold!,
    ...(typeof raw.baselineValue === "number" ? { baselineValue: raw.baselineValue } : {}),
    ...(typeof raw.baselineEvidenceId === "string" ? { baselineEvidenceId: raw.baselineEvidenceId } : {}),
    environmentHash,
    ...(typeof raw.planHash === "string" ? { planHash: raw.planHash } : {}),
    ...(raw.verdict === "pass" || raw.verdict === "fail" ? { verdict: raw.verdict } : {}),
    ...(typeof raw.measuredAt === "string" ? { measuredAt: raw.measuredAt } : {}),
    ...(typeof raw.tool === "string" ? { tool: raw.tool } : {}),
    ...(typeof raw.scriptHash === "string" ? { scriptHash: raw.scriptHash } : {}),
  };
  return { result, errors: [] };
}

/** Parse an NFR measurement JSON result from a command output/log text. */
export function parseNfrMeasurementResult(
  text: string,
  expected: { nfrId?: string; scenario?: string } = {},
): { result?: NfrMeasurementResult; errors: EvidenceBlocker[]; rawHash?: string } {
  const bytes = Buffer.byteLength(text ?? "", "utf8");
  if (bytes > NFR_RESULT_MAX_BYTES) {
    return {
      errors: [
        fail("ERR-NFR-048", `NFR 原始结果超过体积上限 ${NFR_RESULT_MAX_BYTES} 字节（实际 ${bytes}）；请截断样本或仅保留摘要。`),
      ],
    };
  }
  const rawHash = sha256(text ?? "");
  const candidates = extractJsonObjects(text ?? "").filter(
    (entry) => entry && typeof entry === "object" && "nfrId" in (entry as Record<string, unknown>),
  );
  if (candidates.length === 0) {
    return { errors: [fail("ERR-NFR-045", "NFR 命令输出中没有可解析的测量结果 JSON（需含 nfrId/schemaVersion）。")], rawHash };
  }
  const parsed = candidates.map((value) => validateResultShape(value));
  const valid = parsed.filter((entry) => entry.result);
  if (valid.length === 0) {
    return { errors: parsed.flatMap((entry) => entry.errors), rawHash };
  }
  const distinct = new Map(valid.map((entry) => [JSON.stringify(entry.result), entry.result!]));
  if (distinct.size > 1) {
    return {
      errors: [fail("ERR-NFR-045", "命令输出包含多个相互矛盾的 NFR 测量结果 JSON，无法确定采用哪一次测量。")],
      rawHash,
    };
  }
  const result = [...distinct.values()][0];
  const errors: EvidenceBlocker[] = [];
  if (expected.nfrId && result.nfrId !== expected.nfrId) {
    errors.push(fail("ERR-NFR-046", `NFR 测量结果 nfrId=${result.nfrId} 与期望 ${expected.nfrId} 不一致。`));
  }
  if (expected.scenario && result.scenario !== expected.scenario) {
    errors.push(fail("ERR-NFR-046", `NFR 测量结果 scenario=${result.scenario} 与计划 ${expected.scenario} 不一致。`));
  }
  return { result, errors, rawHash };
}

/** Build the state-side summary (samples are never stored in state). */
export function summarizeNfrMeasurement(
  result: NfrMeasurementResult,
  extra: { planHash?: string; rawPath?: string; rawHash?: string },
): NfrMeasurementSummary {
  const computed = thresholdSatisfied(result.value, result.threshold);
  return {
    schemaVersion: 1,
    nfrId: result.nfrId,
    scenario: result.scenario,
    metric: result.metric,
    value: result.value,
    unit: result.unit,
    aggregate: result.aggregate,
    sampleCount: result.sampleCount,
    threshold: result.threshold,
    ...(result.baselineValue !== undefined ? { baselineValue: result.baselineValue } : {}),
    ...(result.baselineEvidenceId ? { baselineEvidenceId: result.baselineEvidenceId } : {}),
    environmentHash: result.environmentHash,
    ...(extra.planHash || result.planHash ? { planHash: extra.planHash ?? result.planHash } : {}),
    ...(result.verdict ? { selfVerdict: result.verdict } : {}),
    ...(computed === undefined ? {} : { computedVerdict: computed ? "pass" : "fail" }),
    ...(extra.rawPath ? { rawPath: extra.rawPath } : {}),
    ...(extra.rawHash ? { rawHash: extra.rawHash } : {}),
  };
}

function planThreshold(plan: NfrPlanRow): NfrThreshold | undefined {
  const text = `${plan.thresholdAndBaseline} ${plan.measurement}`;
  const match = /(<=|>=|<|>|==|≤|≥)\s*([0-9]+(?:\.[0-9]+)?)\s*([A-Za-z%]+)?/.exec(text);
  if (!match) return undefined;
  const operator = match[1] === "≤" ? "<=" : match[1] === "≥" ? ">=" : match[1];
  const unitMatch = /(<=|>=|<|>|==|≤|≥)\s*[0-9]+(?:\.[0-9]+)?\s*([A-Za-z%]+)/.exec(text);
  return {
    operator: operator as NfrThreshold["operator"],
    value: Number(match[2]),
    unit: unitMatch?.[2] ?? "",
  };
}

function planAggregate(plan: NfrPlanRow): NfrAggregate | undefined {
  const text = `${plan.measurement} ${plan.thresholdAndBaseline}`.toLowerCase();
  if (/\bp99\b/.test(text)) return "p99";
  if (/\bp95\b/.test(text)) return "p95";
  if (/\bmean\b|\bavg\b|均值|平均/.test(text)) return "mean";
  if (/\bmax\b|最大/.test(text)) return "max";
  if (/\bmin\b|最小/.test(text)) return "min";
  if (/\bsum\b|总和/.test(text)) return "sum";
  if (/\bratio\b|比率|比例/.test(text)) return "ratio";
  if (/\bcount\b|计数/.test(text)) return "count";
  return undefined;
}

function planSampleCount(plan: NfrPlanRow): number | undefined {
  const text = `${plan.measurement} ${plan.workload}`;
  const patterns: RegExp[] = [
    /\b(\d+)\s*(?:个)?\s*(?:样本|samples?)/i,
    /(?:样本|samples?)[^0-9]{0,6}(\d+)/i,
    /\bn\s*=\s*(\d+)/i,
    /(?:重复|repeats?|采样)[^0-9]{0,6}(\d+)/i,
    /\b(\d+)\s*次/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value) && value > 0) return value;
  }
  return undefined;
}

const MIN_SAMPLES: Partial<Record<NfrAggregate, number>> = { p99: 100, p95: 20, mean: 5, max: 5, min: 5 };

export interface NfrEnvContext {
  environmentHash?: string;
  planHash?: string;
  acceptedItems?: string[];
  /** Current environment facts, when the caller wants the hash recomputed from `computeEnvironmentHash`. */
  currentEnvironmentHash?: string;
}

export interface NfrEvaluation {
  verdict: "pass" | "fail" | "invalid";
  computed?: "pass" | "fail";
  blockers: EvidenceBlocker[];
  planHash?: string;
}

/** Independently evaluate a measurement against its plan row and environment context. */
export function evaluateNfrMeasurement(
  result:
    | NfrMeasurementResult
    | NfrMeasurementSummary
    | undefined,
  plan: NfrPlanRow | undefined,
  env: NfrEnvContext = {},
): NfrEvaluation {
  const blockers: EvidenceBlocker[] = [];
  if (!result) {
    return { verdict: "invalid", blockers: [fail("ERR-NFR-023", "缺少 NFR 实测值摘要。")] };
  }
  const threshold = result.threshold;
  const computedPass = thresholdSatisfied(result.value, threshold);
  if (computedPass === undefined) {
    blockers.push(fail("ERR-NFR-046", `NFR ${result.nfrId} 阈值/单位无法计算（value=${result.value} ${result.unit}，threshold=${threshold?.operator} ${threshold?.value} ${threshold?.unit}）。`));
    return { verdict: "invalid", blockers };
  }
  const computed = computedPass ? "pass" : "fail";
  if (!computedPass) {
    blockers.push(
      fail("ERR-NFR-047", `NFR ${result.nfrId} 独立复算不达标：实测 ${result.value} ${result.unit}（${result.aggregate}）不满足 ${threshold.operator} ${threshold.value} ${threshold.unit}${"selfVerdict" in result && result.selfVerdict === "pass" ? "（自述 pass 与复算矛盾）" : ""}。`),
    );
  }
  if ("selfVerdict" in result && result.selfVerdict && result.selfVerdict !== computed) {
    blockers.push(
      fail("ERR-NFR-025", `NFR ${result.nfrId} 自述 verdict=${result.selfVerdict} 与独立复算 ${computed} 矛盾。`),
    );
  }
  if ("verdict" in result && result.verdict && result.verdict !== computed) {
    blockers.push(
      fail("ERR-NFR-025", `NFR ${result.nfrId} 自述 verdict=${result.verdict} 与独立复算 ${computed} 矛盾。`),
    );
  }
  if ("computedVerdict" in result && result.computedVerdict && result.computedVerdict !== computed) {
    blockers.push(
      fail("ERR-NFR-025", `NFR ${result.nfrId} 存储的复算结论 ${result.computedVerdict} 与当前独立复算 ${computed} 矛盾。`),
    );
  }
  if (!ENV_HASH_PATTERN.test(result.environmentHash ?? "")) {
    blockers.push(fail("ERR-NFR-049", `NFR ${result.nfrId} 缺少/非法 environmentHash。`));
  }
  if (env.environmentHash && result.environmentHash && env.environmentHash !== result.environmentHash) {
    blockers.push(
      fail("ERR-NFR-024", `NFR ${result.nfrId} 的 environmentHash 与当前环境/测量方案不一致（环境、依赖、负载或数据快照变化）：旧证据失效，需重新测量。`),
    );
  }
  if (env.currentEnvironmentHash && result.environmentHash && env.currentEnvironmentHash !== result.environmentHash) {
    blockers.push(
      fail("ERR-NFR-024", `NFR ${result.nfrId} 的 environmentHash 与当前运行时/依赖/计划重算值不一致：旧证据失效。`),
    );
  }
  if (env.planHash && "planHash" in result && result.planHash && env.planHash !== result.planHash) {
    blockers.push(fail("ERR-NFR-024", `NFR ${result.nfrId} 的 planHash 与当前测试计划测量方案不一致：计划变化使旧证据失效。`));
  }
  if (plan && !plan.legacy) {
    const expected = planThreshold(plan);
    if (expected) {
      if (
        expected.operator !== threshold.operator ||
        Math.abs(expected.value - threshold.value) > 1e-9 ||
        (expected.unit && expected.unit.toLowerCase() !== String(threshold.unit ?? "").toLowerCase())
      ) {
        blockers.push(
          fail("ERR-NFR-046", `NFR ${result.nfrId} 阈值与计划不一致（计划 ${expected.operator}${expected.value}${expected.unit ?? ""}，结果 ${threshold.operator}${threshold.value}${threshold.unit}）。`),
        );
      }
    }
    const aggregate = planAggregate(plan);
    if (aggregate && aggregate !== result.aggregate) {
      blockers.push(
        fail("ERR-NFR-048", `NFR ${result.nfrId} aggregate=${result.aggregate} 与计划口径 ${aggregate} 不一致。`),
      );
    }
    const samples = planSampleCount(plan);
    if (samples !== undefined && result.sampleCount !== samples) {
      blockers.push(
        fail("ERR-NFR-048", `NFR ${result.nfrId} sampleCount=${result.sampleCount} 与计划声明 ${samples} 不一致。`),
      );
    }
  }
  const minSamples = MIN_SAMPLES[result.aggregate];
  if (minSamples && result.sampleCount < minSamples) {
    const accepted = (env.acceptedItems ?? []).includes(`nfr-samples:${result.nfrId}`);
    if (!accepted) {
      blockers.push(
        fail("ERR-NFR-048", `NFR ${result.nfrId} aggregate=${result.aggregate} 需要至少 ${minSamples} 个样本（当前 ${result.sampleCount}）；低于默认须由真人 acceptedItems 精确接受 nfr-samples:${result.nfrId}。`),
      );
    }
  }
  const verdict = blockers.some((item) => item.code.startsWith("ERR-NFR-0") && ["ERR-NFR-023", "ERR-NFR-024", "ERR-NFR-025", "ERR-NFR-046", "ERR-NFR-047", "ERR-NFR-048", "ERR-NFR-049"].includes(item.code))
    ? computed === "fail"
      ? "fail"
      : "invalid"
    : computed;
  return { verdict, computed, blockers };
}

/** Recompute the environment hash for a plan row given the current environment facts. */
export function planEnvironmentHash(env: EvidenceEnvironment, plan: NfrPlanRow | undefined): string {
  return computeEnvironmentHash({
    env,
    planEnvTokens: plan?.environment ?? "",
    planLoadTokens: `${plan?.workload ?? ""}|${plan?.measurement ?? ""}`,
  });
}
