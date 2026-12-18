/**
 * Unified evidence model (TODO 51/54/57/58/64): purposes/scopes, strict outcome parsing, NFR
 * threshold arithmetic, environment hash and execution-source rules. Single source consumed by
 * every evidence gate -- never re-implement these rules in gates/validation/services.
 */
import os from "node:os";
import type {
  Evidence,
  EvidenceActor,
  EvidenceEnvironment,
  EvidencePurpose,
  ExecutionSource,
  NfrThreshold,
  RequirementState,
  VerifyScope,
} from "./types.js";
import { sha256, stableStringify } from "./util.js";

export const EVIDENCE_PURPOSES: EvidencePurpose[] = [
  "build",
  "unit",
  "functional",
  "test",
  "lint",
  "nfr",
  "smoke",
  "targeted",
  "environment",
  "mutation",
];

/** Evidence kinds that may satisfy a TC pass (never build/lint/environment/mutation). */
export const TC_EVIDENCE_PURPOSES: EvidencePurpose[] = [
  "functional",
  "test",
  "unit",
  "targeted",
  "smoke",
  "nfr",
];

export interface EvidenceBlocker {
  code: string;
  message: string;
  location?: string;
}

/** Render blockers as `[CODE] message` strings (plain compatibility arrays). */
export function formatEvidenceBlockers(blockers: EvidenceBlocker[]): string[] {
  return blockers.map((item) => `[${item.code}] ${item.message}`);
}

export function evidenceBlocker(code: string, message: string, location?: string): EvidenceBlocker {
  return { code, message, ...(location ? { location } : {}) };
}

/** Semantic purpose of one evidence record (never default to functional/global). */
export function effectivePurpose(ev: Pick<Evidence, "purpose" | "kind">): EvidencePurpose | "unknown" {
  if (ev.purpose && (EVIDENCE_PURPOSES as string[]).includes(ev.purpose)) return ev.purpose;
  switch (ev.kind) {
    case "build":
    case "unit":
    case "functional":
    case "test":
    case "lint":
    case "nfr":
    case "smoke":
    case "targeted":
    case "environment":
    case "mutation":
      return ev.kind;
    default:
      return "unknown";
  }
}

/** Semantic scope of one evidence record (scope never promotes a non-functional slot to global). */
export function effectiveScope(ev: Pick<Evidence, "scope" | "kind">): VerifyScope | "other" {
  if (ev.scope === "targeted" || ev.scope === "global") return ev.scope;
  if (ev.kind === "targeted") return "targeted";
  if (ev.kind === "functional" || ev.kind === "test") return "global";
  return "other";
}

export type StrictOutcome = "pass" | "fail" | "not-run" | "invalid";

const TC_PASS = ["通过", "pass", "passed", "ok"];
const TC_FAIL = ["失败", "fail", "failed", "未通过", "不通过", "未达标", "不达标"];
const TC_NOT_RUN = [
  "未执行",
  "未运行",
  "未覆盖",
  "未自动化",
  "not run",
  "not executed",
  "not-run",
  "unexecuted",
  "skipped",
  "pending",
  "todo",
];
const FINAL_PASS = ["pass", "通过"];
const FINAL_FAIL = ["fail", "失败", "不通过", "未通过"];
const NFR_PASS = ["pass", "通过", "达标"];
const NFR_FAIL = ["fail", "失败", "未通过", "不通过", "未达标", "不达标"];

/**
 * Strict outcome enumeration (no substring matching): "未通过/不通过/未达标" is a failure, and
 * explanatory prose such as "部分通过" is invalid rather than pass.
 */
export function parseStrictOutcome(
  raw: string,
  kind: "tc-result" | "final-conclusion" | "nfr-conclusion",
): StrictOutcome {
  const s = String(raw ?? "")
    .replace(/[*_`~]/g, "")
    .replace(/[。.]+$/g, "")
    .trim()
    .toLowerCase();
  if (kind === "tc-result") {
    if (TC_PASS.includes(s)) return "pass";
    if (TC_FAIL.includes(s)) return "fail";
    if (TC_NOT_RUN.includes(s)) return "not-run";
    return "invalid";
  }
  if (kind === "final-conclusion") {
    if (FINAL_PASS.includes(s)) return "pass";
    if (FINAL_FAIL.includes(s)) return "fail";
    return "invalid";
  }
  if (NFR_PASS.includes(s)) return "pass";
  if (NFR_FAIL.includes(s)) return "fail";
  return "invalid";
}

export function canonicalJson(value: unknown): string {
  return stableStringify(value);
}

export function sha256Hex(value: string | Buffer): string {
  return sha256(value);
}

// --------------------------------------------------------------------------- thresholds / units

const UNIT_TABLE: Record<string, { base: string; factor: number }> = {
  ms: { base: "time-s", factor: 0.001 },
  s: { base: "time-s", factor: 1 },
  sec: { base: "time-s", factor: 1 },
  us: { base: "time-s", factor: 0.000001 },
  bytes: { base: "bytes", factor: 1 },
  b: { base: "bytes", factor: 1 },
  kb: { base: "bytes", factor: 1024 },
  mb: { base: "bytes", factor: 1024 * 1024 },
  gb: { base: "bytes", factor: 1024 * 1024 * 1024 },
  "%": { base: "percent", factor: 1 },
  percent: { base: "percent", factor: 1 },
  ratio: { base: "ratio", factor: 1 },
  count: { base: "count", factor: 1 },
  "": { base: "unitless", factor: 1 },
};

/** Convert a value between compatible units; unknown or incompatible units return undefined. */
export function normalizeUnit(value: number, from: string, to: string): number | undefined {
  const a = UNIT_TABLE[String(from ?? "").trim().toLowerCase()];
  const b = UNIT_TABLE[String(to ?? "").trim().toLowerCase()];
  if (!a || !b || a.base !== b.base) return undefined;
  return (value * a.factor) / b.factor;
}

/** Independent threshold evaluation (never trusts a self-reported verdict). */
export function thresholdSatisfied(value: number, threshold: NfrThreshold): boolean | undefined {
  if (!Number.isFinite(value) || !threshold || typeof threshold.value !== "number" || !Number.isFinite(threshold.value)) {
    return undefined;
  }
  const converted = normalizeUnit(value, threshold.unit || "", threshold.unit || "");
  if (converted === undefined) return undefined;
  switch (threshold.operator) {
    case "<":
      return converted < threshold.value;
    case "<=":
      return converted <= threshold.value;
    case ">":
      return converted > threshold.value;
    case ">=":
      return converted >= threshold.value;
    case "==":
      return converted === threshold.value;
    default:
      return undefined;
  }
}

// --------------------------------------------------------------------------- environment

function sortObject<T>(value: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const key of Object.keys(value).sort()) out[key] = value[key];
  return out;
}

/** Canonical environment hash: OS/arch/runtime/deps/script/load/data/network + plan tokens. */
export function computeEnvironmentHash(input: {
  env: EvidenceEnvironment;
  planEnvTokens?: string;
  planLoadTokens?: string;
}): string {
  const env = input.env ?? {};
  return (
    "sha256:" +
    sha256(
      canonicalJson({
        os: env.os ?? "unknown",
        arch: env.arch ?? "unknown",
        runtime: env.runtime ?? "unknown",
        runtimeVersion: env.runtimeVersion ?? "unknown",
        toolVersions: sortObject(env.toolVersions ?? {}),
        depsHash: env.depsHash ?? "",
        scriptHash: env.scriptHash ?? "",
        network: env.network ?? "unknown",
        loadParams: sortObject(env.loadParams ?? {}),
        dataSnapshotHash: env.dataSnapshotHash ?? "",
        planEnvTokens: input.planEnvTokens ?? "",
        planLoadTokens: input.planLoadTokens ?? "",
      }),
    )
  );
}

/** Observable runtime environment snapshot (the plugin's own process facts). */
export function collectProcessEnvironment(): EvidenceEnvironment {
  return {
    os: `${process.platform}`,
    arch: process.arch,
    runtime: "node",
    runtimeVersion: process.version,
    network: "unknown",
    summary: `${process.platform}/${process.arch} node ${process.version}`,
  };
}

// --------------------------------------------------------------------------- actors / freshness

export function sourceForRole(role: string | undefined): ExecutionSource {
  if (role === "req-tester") return "tester";
  if (role === "req-developer") return "developer";
  if (role === "req-lead") return "lead";
  if (role === "human") return "human";
  return "unknown";
}

export function evidenceActorFor(role: string | undefined, agent?: string, sessionID?: string): EvidenceActor {
  return {
    ...(role ? { role } : {}),
    ...(agent ? { agent } : {}),
    ...(sessionID ? { sessionID } : {}),
    source: sourceForRole(role),
  };
}

/** Whether the record was executed independently by the tester role (unknown/legacy never counts). */
export function evidenceRunByIsTester(ev: Pick<Evidence, "runBy">): boolean {
  const runBy = ev.runBy;
  if (!runBy) return false;
  if (runBy.role === "req-tester" || runBy.source === "tester") return true;
  return false;
}

/** Simple freshness: current fingerprint, non-baseline, exit 0, non-dirty. */
export function evidenceIsFresh(
  ev: Pick<Evidence, "fingerprint" | "baseline" | "exitCode" | "dirty">,
  currentFingerprint: string | undefined,
  opts: { allowDirty?: boolean } = {},
): boolean {
  if (ev.baseline) return false;
  if (ev.exitCode !== 0) return false;
  if (ev.dirty === true && opts.allowDirty !== true) return false;
  if (currentFingerprint && ev.fingerprint !== currentFingerprint) return false;
  return true;
}

/** Whether a state uses the strict Evidence v2 new-format rules (new requirements). */
export function evidencePolicyMode(state: Pick<RequirementState, "evidencePolicy"> | undefined): "legacy" | "v2" {
  return state?.evidencePolicy?.mode === "v2" ? "v2" : "legacy";
}

/** Whether a state is in evidence-summary (`仅证据汇总`) mode. */
export function verificationSummaryMode(
  state: Pick<RequirementState, "verificationSummary">,
): "independent" | "evidence-summary" {
  return state.verificationSummary?.mode === "evidence-summary" ? "evidence-summary" : "independent";
}
