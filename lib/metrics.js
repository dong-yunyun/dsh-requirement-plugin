import { existsSync, mkdirSync, readFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import { requirementDir, eventsFile } from "./requirement-paths.js";
import { readEventsFull } from "./archive.js";
import { atomicWriteJson, nowIso } from "./util.js";
function eventDetail(event) {
    const detail = event.detail;
    return detail && typeof detail === "object" ? detail : {};
}
function isGlobalVerifyEvent(detail) {
    if (detail.scope === "global") return true;
    const names = Array.isArray(detail.names) ? detail.names.map(String) : [];
    return names.includes("functional") || names.includes("test");
}
export function buildMetrics(state, eventsInput) {
    let events = eventsInput;
    if (!events) {
        try {
            events = readEventsFull(state.controlDir, state.id);
        } catch  {
            events = [];
        }
    }
    const stageDurationsMs = {};
    const history = state.history ?? [];
    for(let index = 0; index < history.length; index += 1){
        const entry = history[index];
        if (!entry.to) continue;
        const next = history[index + 1];
        const start = Date.parse(entry.at);
        const end = next ? Date.parse(next.at) : Date.parse(state.updatedAt || nowIso());
        if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
        stageDurationsMs[entry.to] = (stageDurationsMs[entry.to] ?? 0) + (end - start);
    }
    const reviewRounds = {};
    for (const review of state.reviews ?? []){
        reviewRounds[review.stage] = (reviewRounds[review.stage] ?? 0) + 1;
    }
    let findingsRaised = 0;
    let findingsClosed = 0;
    let observationDisposed = 0;
    for (const review of state.reviews ?? []){
        findingsRaised += review.findings?.length ?? 0;
        findingsClosed += (review.findings ?? []).filter((finding)=>finding.status === "closed" || finding.status === "waived").length;
        observationDisposed += (review.observations ?? []).filter((observation)=>observation.status === "disposed").length;
    }
    const gateBlocks = {};
    const verification = {};
    const defects = {};
    let commandRuns = 0;
    let defectFixRounds = 0;
    const ensureDefect = (id)=>{
        defects[id] = defects[id] ?? {
            commands: 0,
            globalRuns: 0,
            roleTurns: 0
        };
        return defects[id];
    };
    for (const defect of state.defects ?? []){
        const record = ensureDefect(defect.id);
        const turns = [];
        if (defect.raisedBy) turns.push(defect.raisedBy);
        if (defect.fixedBy) turns.push(defect.fixedBy);
        if (defect.verifiedBy) turns.push(defect.verifiedBy);
        let switches = 0;
        for(let index = 1; index < turns.length; index += 1){
            if (turns[index] !== turns[index - 1]) switches += 1;
        }
        record.roleTurns = switches;
        if (defect.fixedAt && defect.verifiedAt) {
            const ms = Date.parse(defect.verifiedAt) - Date.parse(defect.fixedAt);
            if (Number.isFinite(ms) && ms >= 0) record.fixToVerifyMs = ms;
        }
    }
    for (const event of events){
        const action = String(event.action ?? "");
        const detail = eventDetail(event);
        if (action === "gate.blocked") {
            const codes = Array.isArray(detail.codes) ? detail.codes.map(String) : [
                String(detail.code ?? "GATE")
            ];
            for (const code of codes.length ? codes : [
                "GATE"
            ]){
                gateBlocks[code] = (gateBlocks[code] ?? 0) + 1;
            }
        } else if (action === "defect.fix") {
            defectFixRounds += 1;
            if (detail.defectId) ensureDefect(String(detail.defectId)).commands += 1;
        } else if (action === "verify.run") {
            commandRuns += 1;
            const plans = Array.isArray(detail.plans) ? detail.plans : [];
            const slots = plans.length ? plans.map((plan)=>String(plan.kind ?? "")) : Array.isArray(detail.names) ? detail.names.map(String) : [];
            for (const slot of slots){
                if (!slot) continue;
                verification[slot] = (verification[slot] ?? 0) + 1;
            }
            if (detail.defectId) {
                const record = ensureDefect(String(detail.defectId));
                record.commands += 1;
                if (isGlobalVerifyEvent(detail)) record.globalRuns += 1;
            }
        } else if (action === "finding.close" || action === "finding.waive") {}
    }
    if (commandRuns === 0 && (state.evidence ?? []).length > 0) {
        for (const evidence of state.evidence){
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
        defectFixRounds = (state.defects ?? []).filter((defect)=>Boolean(defect.fixedAt)).length;
    }
    return {
        schemaVersion: 1,
        updatedAt: nowIso(),
        stageDurationsMs,
        reviewRounds,
        rework: {
            findingsRaised,
            findingsClosed,
            observationDisposed,
            defectFixRounds
        },
        gateBlocks,
        defects,
        verification,
        commandRuns
    };
}
function metricsPath(controlDir, id) {
    return path.join(requirementDir(controlDir, id), "metrics.json");
}
export function readMetrics(controlDir, id, state) {
    const file = metricsPath(controlDir, id);
    try {
        if (existsSync(file)) {
            const parsed = JSON.parse(readFileSync(file, "utf8"));
            if (parsed && parsed.schemaVersion === 1) return parsed;
        }
    } catch  {}
    return buildMetrics(state);
}
export function refreshMetrics(controlDir, state) {
    try {
        const metrics = buildMetrics(state);
        const dir = requirementDir(controlDir, state.id);
        if (!existsSync(dir)) mkdirSync(dir, {
            recursive: true
        });
        atomicWriteJson(metricsPath(controlDir, state.id), metrics);
    } catch  {}
}
export function recordMetricEvent(controlDir, id, event, detail) {
    try {
        const file = eventsFile(controlDir, id);
        mkdirSync(path.dirname(file), {
            recursive: true
        });
        appendFileSync(file, `${JSON.stringify({
            at: nowIso(),
            action: event,
            detail
        })}\n`, "utf8");
    } catch  {}
}
export function renderMetricsSummary(metrics) {
    const stages = Object.entries(metrics.stageDurationsMs).map(([stage, ms])=>`${stage}=${Math.round((ms ?? 0) / 100) / 10}s`).join("、") || "无";
    const topBlocks = Object.entries(metrics.gateBlocks).sort((a, b)=>b[1] - a[1]).slice(0, 3).map(([code, count])=>`${code}×${count}`).join("、") || "无";
    const verifications = Object.entries(metrics.verification).map(([slot, count])=>`${slot}×${count}`).join("、") || "无";
    const defectCost = Object.entries(metrics.defects).map(([id, item])=>`${id}：命令 ${item.commands} 次/全局 ${item.globalRuns} 次/往返 ${item.roleTurns}${item.fixToVerifyMs !== undefined ? `/修复耗时 ${item.fixToVerifyMs}ms` : ""}`).join("；") || "无";
    return [
        "## 度量摘要",
        `- 阶段耗时：${stages}`,
        `- 评审轮次：${Object.entries(metrics.reviewRounds).map(([stage, count])=>`${stage}×${count}`).join("、") || "无"}；返工：缺陷修复 ${metrics.rework.defectFixRounds} 轮/意见 ${metrics.rework.findingsRaised}/${metrics.rework.findingsClosed} 闭环/观察处置 ${metrics.rework.observationDisposed}`,
        `- 门禁失败 Top：${topBlocks}；验证命令次数：${verifications}`,
        `- 缺陷修复成本：${defectCost}`
    ].join("\n");
}
