import os from "node:os";
import { sha256, stableStringify } from "./util.js";
export const EVIDENCE_PURPOSES = [
    "build",
    "unit",
    "functional",
    "test",
    "lint",
    "nfr",
    "smoke",
    "targeted",
    "environment",
    "mutation"
];
export const TC_EVIDENCE_PURPOSES = [
    "functional",
    "test",
    "unit",
    "targeted",
    "smoke",
    "nfr"
];
export function formatEvidenceBlockers(blockers) {
    return blockers.map((item)=>`[${item.code}] ${item.message}`);
}
export function evidenceBlocker(code, message, location) {
    return {
        code,
        message,
        ...location ? {
            location
        } : {}
    };
}
export function effectivePurpose(ev) {
    if (ev.purpose && EVIDENCE_PURPOSES.includes(ev.purpose)) return ev.purpose;
    switch(ev.kind){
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
export function effectiveScope(ev) {
    if (ev.scope === "targeted" || ev.scope === "global") return ev.scope;
    if (ev.kind === "targeted") return "targeted";
    if (ev.kind === "functional" || ev.kind === "test") return "global";
    return "other";
}
const TC_PASS = [
    "通过",
    "pass",
    "passed",
    "ok"
];
const TC_FAIL = [
    "失败",
    "fail",
    "failed",
    "未通过",
    "不通过",
    "未达标",
    "不达标"
];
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
    "todo"
];
const FINAL_PASS = [
    "pass",
    "通过"
];
const FINAL_FAIL = [
    "fail",
    "失败",
    "不通过",
    "未通过"
];
const NFR_PASS = [
    "pass",
    "通过",
    "达标"
];
const NFR_FAIL = [
    "fail",
    "失败",
    "未通过",
    "不通过",
    "未达标",
    "不达标"
];
export function parseStrictOutcome(raw, kind) {
    const s = String(raw ?? "").replace(/[*_`~]/g, "").replace(/[。.]+$/g, "").trim().toLowerCase();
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
export function canonicalJson(value) {
    return stableStringify(value);
}
export function sha256Hex(value) {
    return sha256(value);
}
const UNIT_TABLE = {
    ms: {
        base: "time-s",
        factor: 0.001
    },
    s: {
        base: "time-s",
        factor: 1
    },
    sec: {
        base: "time-s",
        factor: 1
    },
    us: {
        base: "time-s",
        factor: 0.000001
    },
    bytes: {
        base: "bytes",
        factor: 1
    },
    b: {
        base: "bytes",
        factor: 1
    },
    kb: {
        base: "bytes",
        factor: 1024
    },
    mb: {
        base: "bytes",
        factor: 1024 * 1024
    },
    gb: {
        base: "bytes",
        factor: 1024 * 1024 * 1024
    },
    "%": {
        base: "percent",
        factor: 1
    },
    percent: {
        base: "percent",
        factor: 1
    },
    ratio: {
        base: "ratio",
        factor: 1
    },
    count: {
        base: "count",
        factor: 1
    },
    "": {
        base: "unitless",
        factor: 1
    }
};
export function normalizeUnit(value, from, to) {
    const a = UNIT_TABLE[String(from ?? "").trim().toLowerCase()];
    const b = UNIT_TABLE[String(to ?? "").trim().toLowerCase()];
    if (!a || !b || a.base !== b.base) return undefined;
    return value * a.factor / b.factor;
}
export function thresholdSatisfied(value, threshold) {
    if (!Number.isFinite(value) || !threshold || typeof threshold.value !== "number" || !Number.isFinite(threshold.value)) {
        return undefined;
    }
    const converted = normalizeUnit(value, threshold.unit || "", threshold.unit || "");
    if (converted === undefined) return undefined;
    switch(threshold.operator){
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
function sortObject(value) {
    const out = {};
    for (const key of Object.keys(value).sort())out[key] = value[key];
    return out;
}
export function computeEnvironmentHash(input) {
    const env = input.env ?? {};
    return "sha256:" + sha256(canonicalJson({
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
        planLoadTokens: input.planLoadTokens ?? ""
    }));
}
export function collectProcessEnvironment() {
    return {
        os: `${process.platform}`,
        arch: process.arch,
        runtime: "node",
        runtimeVersion: process.version,
        network: "unknown",
        summary: `${process.platform}/${process.arch} node ${process.version}`
    };
}
export function sourceForRole(role) {
    if (role === "req-tester") return "tester";
    if (role === "req-developer") return "developer";
    if (role === "req-lead") return "lead";
    if (role === "human") return "human";
    return "unknown";
}
export function evidenceActorFor(role, agent, sessionID) {
    return {
        ...role ? {
            role
        } : {},
        ...agent ? {
            agent
        } : {},
        ...sessionID ? {
            sessionID
        } : {},
        source: sourceForRole(role)
    };
}
export function evidenceRunByIsTester(ev) {
    const runBy = ev.runBy;
    if (!runBy) return false;
    if (runBy.role === "req-tester" || runBy.source === "tester") return true;
    return false;
}
export function evidenceIsFresh(ev, currentFingerprint, opts = {}) {
    if (ev.baseline) return false;
    if (ev.exitCode !== 0) return false;
    if (ev.dirty === true && opts.allowDirty !== true) return false;
    if (currentFingerprint && ev.fingerprint !== currentFingerprint) return false;
    return true;
}
export function evidencePolicyMode(state) {
    return state?.evidencePolicy?.mode === "v2" ? "v2" : "legacy";
}
export function verificationSummaryMode(state) {
    return state.verificationSummary?.mode === "evidence-summary" ? "evidence-summary" : "independent";
}
