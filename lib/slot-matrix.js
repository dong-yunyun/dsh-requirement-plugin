import { codeFingerprint, isGitRepo } from "./git.js";
import { computeChangeFingerprints } from "./change-fingerprint.js";
export const SLOT_DEPENDENCIES = {
    build: [
        "behavior"
    ],
    unit: [
        "behavior",
        "test"
    ],
    functional: [
        "behavior",
        "test"
    ],
    test: [
        "behavior",
        "test"
    ],
    lint: [
        "behavior",
        "test"
    ],
    smoke: [
        "behavior"
    ],
    nfr: [
        "behavior",
        "test"
    ],
    targeted: [
        "behavior",
        "test"
    ]
};
export function slotDependencies(slot) {
    return SLOT_DEPENDENCIES[slot] ?? [
        "behavior",
        "test"
    ];
}
export function slotOfEvidenceKind(kind, scope) {
    if (kind === "targeted" || scope === "targeted") return "targeted";
    if (kind === "test" || kind === "functional") return "functional";
    return kind ?? "";
}
export function evidenceKindsForSlot(slot) {
    if (slot === "functional") return [
        "functional",
        "test"
    ];
    if (slot === "targeted") return [
        "targeted"
    ];
    return [
        slot
    ];
}
export function changeFingerprintMode(state) {
    return state.changeFingerprintMode === "slots" ? "slots" : "legacy";
}
export function stateChangeClassOptions(state) {
    const runtimePaths = state.changeClasses?.runtimePaths ?? [];
    const acceptedItems = [];
    for (const escalation of state.escalations ?? []){
        if (escalation.status !== "resolved") continue;
        for (const item of escalation.acceptedItems ?? [])acceptedItems.push(item);
    }
    return {
        runtimePaths,
        acceptedItems
    };
}
export function computeStateFingerprints(state) {
    if (!isGitRepo(state.codeDir)) {
        const empty = computeChangeFingerprints(state.codeDir, undefined, stateChangeClassOptions(state));
        return {
            ...empty
        };
    }
    return computeChangeFingerprints(state.codeDir, state.baseCommit, stateChangeClassOptions(state));
}
export function currentCodeFingerprint(state) {
    try {
        return state.baseCommit ? codeFingerprint(state.codeDir, state.baseCommit) : codeFingerprint(state.codeDir);
    } catch  {
        return "";
    }
}
export function slotContextForState(state) {
    const mode = changeFingerprintMode(state);
    if (mode === "legacy") {
        return {
            mode,
            current: {
                behavior: "",
                test: "",
                doc: "",
                rulesDigest: "",
                classifierVersion: ""
            },
            codeFingerprint: currentCodeFingerprint(state)
        };
    }
    return {
        mode,
        current: computeStateFingerprints(state),
        codeFingerprint: currentCodeFingerprint(state)
    };
}
export function evidenceFreshForSlot(evidence, slot, ctx) {
    const reasons = [];
    const changedClasses = [];
    if (evidence.baseline) {
        return {
            fresh: false,
            reasons: [
                "baseline evidence is never current"
            ],
            changedClasses,
            missingFingerprints: false
        };
    }
    if (evidence.exitCode !== 0) {
        reasons.push(`exitCode=${evidence.exitCode}`);
    }
    if (ctx.mode === "slots" && evidence.fingerprints) {
        if (evidence.fingerprints.rulesDigest !== ctx.current.rulesDigest) {
            reasons.push("change-class rules digest changed (ERR-CHG-001)");
        }
        for (const cls of slotDependencies(slot)){
            if (evidence.fingerprints[cls] !== ctx.current[cls]) {
                changedClasses.push(cls);
                reasons.push(`${cls} fingerprint changed`);
            }
        }
        return {
            fresh: reasons.length === 0,
            reasons,
            changedClasses,
            missingFingerprints: false
        };
    }
    if (ctx.mode === "slots") {
        if (!ctx.codeFingerprint || evidence.fingerprint !== ctx.codeFingerprint) {
            reasons.push("legacy fingerprint does not match current code");
        }
        return {
            fresh: reasons.length === 0,
            reasons,
            changedClasses,
            missingFingerprints: true
        };
    }
    if (ctx.codeFingerprint && evidence.fingerprint !== ctx.codeFingerprint) {
        changedClasses.push("behavior");
        reasons.push("code fingerprint changed");
    }
    return {
        fresh: reasons.length === 0,
        reasons,
        changedClasses,
        missingFingerprints: false
    };
}
export function latestSlotEvidence(state, slot) {
    const kinds = evidenceKindsForSlot(slot);
    return state.evidence.filter((item)=>!item.baseline && (kinds.includes(item.kind) || slot === "targeted" && item.scope === "targeted" || item.slot !== undefined && item.slot === slot)).sort((a, b)=>String(a.at).localeCompare(String(b.at))).at(-1);
}
export function slotEvidenceBlockers(state, slots, options = {}) {
    const ctx = options.ctx ?? slotContextForState(state);
    const blockers = [];
    const warnings = [];
    for (const slot of slots){
        const latest = latestSlotEvidence(state, slot);
        if (!latest) {
            blockers.push(`缺少证据：${slot}。请调用 req_verify。`);
            continue;
        }
        const freshness = evidenceFreshForSlot(latest, slot, ctx);
        if (freshness.fresh) {
            if (ctx.mode === "slots" && freshness.missingFingerprints) {
                warnings.push(`证据 ${latest.id}（${slot}）缺少槽位指纹（旧格式）：已按旧代码指纹兼容判定；新需求证据会记录槽位指纹。`);
            }
            continue;
        }
        if (latest.exitCode !== 0) {
            blockers.push(`证据 ${latest.id}（${latest.kind}）退出码为 ${latest.exitCode}。`);
            continue;
        }
        if (freshness.reasons.some((reason)=>reason.includes("ERR-CHG-001"))) {
            blockers.push(`[ERR-CHG-001] 证据 ${latest.id}（${slot}）基于旧变更分类规则（rulesDigest 不一致）：请重新运行 req_verify 以当前规则复核。`);
            continue;
        }
        if (freshness.changedClasses.length > 0) {
            const detail = options.describeChanged?.(freshness.changedClasses);
            blockers.push(`证据 ${latest.id}（${latest.kind}）不是针对当前代码：槽位 ${slot} 依赖 [${slotDependencies(slot).join(", ")}]，过期类别 [${freshness.changedClasses.join(", ")}]${detail ? `（变化文件：${detail}）` : ""}；请重新运行 req_verify(names=[${JSON.stringify(slot)}])。`);
            continue;
        }
        blockers.push(`证据 ${latest.id}（${latest.kind}）不是针对当前代码；请重新运行 req_verify。`);
    }
    return {
        blockers,
        warnings,
        ctx
    };
}
export function evidenceIsCurrentForSlot(state, evidence, slot, ctx) {
    return evidenceFreshForSlot(evidence, slot, ctx ?? slotContextForState(state)).fresh;
}
