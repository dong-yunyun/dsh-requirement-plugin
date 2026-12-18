import { effectivePurpose, effectiveScope, evidenceBlocker, evidenceIsFresh, evidenceRunByIsTester } from "./evidence-model.js";
import { tcIdMatches } from "./test-tc-map.js";
import { evidenceFreshForSlot } from "./slot-matrix.js";
function parsedCases(ev) {
    const summary = ev.parsedSummary;
    if (!summary || summary.reliable === false || !Array.isArray(summary.cases)) return [];
    return summary.cases;
}
export function checkEvidence(ev, criterion, ctx = {}) {
    const reasons = [];
    const purposes = Array.isArray(criterion.purpose) ? criterion.purpose : [
        criterion.purpose
    ];
    const purpose = effectivePurpose(ev);
    if (!purposes.includes(purpose)) {
        reasons.push(`purpose=${purpose} 不在允许集合 [${purposes.join(", ")}]`);
    }
    if (criterion.scope && criterion.scope !== "any") {
        const scope = effectiveScope(ev);
        if (scope !== criterion.scope) reasons.push(`scope=${scope} != ${criterion.scope}`);
    }
    if (ev.baseline === true) reasons.push("baseline evidence is never pass evidence");
    if (ev.exitCode !== 0) reasons.push(`exitCode=${ev.exitCode}`);
    if (ev.dirty === true && criterion.allowDirty !== true) reasons.push("dirty workspace evidence");
    const allowedPhases = criterion.allowPhase ?? [
        "after"
    ];
    if (ev.phase && !allowedPhases.includes(ev.phase)) {
        reasons.push(`phase=${ev.phase} 不可作为通过证据`);
    }
    if (criterion.after && ev.at < criterion.after) reasons.push(`at=${ev.at} 早于下界 ${criterion.after}`);
    const current = criterion.fingerprint ?? ctx.currentFingerprint;
    if (current) {
        const slot = criterion.slot ?? (purpose === "unknown" ? undefined : purpose);
        if (ctx.slotCtx && slot && ctx.slotCtx.mode === "slots" && ev.fingerprints) {
            const fresh = evidenceFreshForSlot(ev, slot, ctx.slotCtx);
            if (!fresh.fresh) reasons.push(...fresh.reasons);
        } else if (ctx.slotCtx && ctx.slotCtx.mode === "slots" && !ev.fingerprints) {
            if (ev.fingerprint !== ctx.slotCtx.codeFingerprint) reasons.push("legacy fingerprint does not match current code");
        } else if (ev.fingerprint !== current) {
            reasons.push("fingerprint is not current");
        }
    }
    if (criterion.requireParsed) {
        if (!ev.parsedSummary) reasons.push("缺少结构化测试结果（parsedSummary）");
        else if (ev.parsedSummary.reliable === false) reasons.push("结构化测试结果不可靠（reliable=false）");
        else if (ev.parsedSummary.failed > 0) reasons.push(`结构化结果 failed=${ev.parsedSummary.failed}`);
    }
    if (criterion.requireMeasurement && !ev.measurement) reasons.push("缺少 NFR 实测值摘要（measurement）");
    if (criterion.nfrId) {
        const ids = ev.nfrIds ?? [];
        if (ids.length > 0) {
            if (!ids.includes(criterion.nfrId)) reasons.push(`nfrIds 不含 ${criterion.nfrId}`);
        } else if (criterion.requireNfrId) {
            reasons.push("证据缺少 nfrIds（旧证据无法精确匹配 NFR-ID）");
        }
    }
    if (criterion.tcId) {
        const tc = criterion.tcId;
        const declared = ev.testCases ?? [];
        const structured = parsedCases(ev).some((entry)=>[
                entry.id,
                entry.name,
                entry.file
            ].some((value)=>typeof value === "string" && tcIdMatches(value, tc)));
        if (!declared.includes(tc) && !structured) reasons.push(`未映射到 TC ${tc}`);
    }
    if (criterion.defectId) {
        const ids = [
            ev.defectId,
            ...ev.defectIds ?? [],
            ...ev.coveredDefects ?? []
        ].filter(Boolean);
        if (!ids.includes(criterion.defectId)) reasons.push(`未绑定缺陷 ${criterion.defectId}`);
    }
    if (criterion.batchId && ev.batchId !== criterion.batchId) reasons.push(`未绑定批次 ${criterion.batchId}`);
    if (criterion.mustBeTester && !evidenceRunByIsTester(ev)) reasons.push("非测试角色独立执行（runBy 不是 req-tester）");
    if (criterion.planHash) {
        const actual = ev.measurement?.planHash;
        if (actual && actual !== criterion.planHash) reasons.push("planHash 不一致");
    }
    if (criterion.environmentHash) {
        const actual = ev.environmentHash ?? ev.measurement?.environmentHash;
        if (actual && actual !== criterion.environmentHash) reasons.push("environmentHash 不一致");
    }
    return {
        ok: reasons.length === 0,
        reasons
    };
}
function orderKey(ev) {
    return `${String(ev.at ?? "")}#${String(ev.attempt ?? 1).padStart(4, "0")}#${ev.id}`;
}
export function selectEvidence(state, criterion, ctx = {}) {
    const sorted = [
        ...state.evidence ?? []
    ].sort((a, b)=>orderKey(a).localeCompare(orderKey(b)));
    const candidates = [];
    let selected;
    let purposeMatched = false;
    for (const ev of sorted){
        const result = checkEvidence(ev, criterion, ctx);
        const purposes = Array.isArray(criterion.purpose) ? criterion.purpose : [
            criterion.purpose
        ];
        if (purposes.includes(effectivePurpose(ev))) purposeMatched = true;
        candidates.push({
            evidence: ev,
            admitted: result.ok,
            reasons: result.reasons
        });
        if (result.ok) selected = ev;
    }
    const blockers = [];
    if (!selected) {
        if (!purposeMatched) {
            blockers.push(evidenceBlocker("ERR-EVID-031", `缺少用途为 ${Array.isArray(criterion.purpose) ? criterion.purpose.join("/") : criterion.purpose} 的证据（或证据用途不匹配）。`));
        } else if (candidates.some((item)=>item.admitted === false)) {
            const detail = candidates.filter((item)=>!item.admitted).slice(-1)[0]?.reasons.join("；");
            blockers.push(evidenceBlocker("ERR-EVID-032", `没有满足条件的有效证据${criterion.nfrId ? `（NFR ${criterion.nfrId}）` : criterion.tcId ? `（${criterion.tcId}）` : ""}${detail ? `：${detail}` : ""}。`));
        } else {
            blockers.push(evidenceBlocker("ERR-EVID-030", "缺少满足条件的验证证据。"));
        }
    }
    return {
        selected,
        candidates,
        blockers
    };
}
export function latestAttemptEvidence(state, filter) {
    const list = [
        ...state.evidence ?? []
    ].filter(filter).sort((a, b)=>orderKey(a).localeCompare(orderKey(b)));
    return list[list.length - 1];
}
export function evidenceIsFreshForCriterion(ev, currentFingerprint, opts = {}) {
    return evidenceIsFresh(ev, currentFingerprint, opts);
}
