import { SCHEMA_VERSION } from "./constants.js";
import { StoreError } from "./store-errors.js";
import { syncBlockedOn } from "./blocked-on.js";
import { LEGACY_WORKFLOW_VERSION } from "./workflow-version.js";
import { normalizeHistoryState } from "./history.js";
import { normalizeQuestions } from "./question-model.js";
export const CURRENT_SCHEMA_VERSION = SCHEMA_VERSION;
export const STATE_MIGRATIONS = [];
function asObject(value) {
    return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}
function asArray(value) {
    return Array.isArray(value) ? value : [];
}
function schemaVersionOf(raw) {
    const value = raw.schemaVersion;
    return typeof value === "number" && Number.isFinite(value) ? value : 1;
}
export function normalizeState(raw) {
    const state = {
        ...raw
    };
    if (typeof state.schemaVersion !== "number") state.schemaVersion = 1;
    if (state.workflowVersion !== 2 && state.workflowVersion !== 1) {
        state.workflowVersion = LEGACY_WORKFLOW_VERSION;
    }
    if (state.changeFingerprintMode !== "slots" && state.changeFingerprintMode !== "legacy") {
        state.changeFingerprintMode = undefined;
    }
    state.questions = asArray(state.questions);
    state.reviews = asArray(state.reviews);
    state.defects = asArray(state.defects);
    state.evidence = asArray(state.evidence);
    state.changes = asArray(state.changes);
    state.escalations = asArray(state.escalations);
    state.history = asArray(state.history);
    state.confirmations = asArray(state.confirmations);
    state.clarificationPackets = asArray(state.clarificationPackets);
    state.gaAnalysisAttempts = asArray(state.gaAnalysisAttempts);
    const scope = asObject(state.scope) ?? {};
    state.scope = {
        frozen: scope.frozen === true,
        baselineRequirementIds: asArray(scope.baselineRequirementIds),
        ...scope
    };
    const feasibility = asObject(state.feasibility) ?? {};
    state.feasibility = {
        conditions: asArray(feasibility.conditions),
        confirmedByReviewer: feasibility.confirmedByReviewer === true,
        ...feasibility
    };
    const config = asObject(state.config) ?? {};
    state.config = {
        commands: asObject(config.commands) ?? {},
        autoDetected: config.autoDetected === true,
        ...config
    };
    const gaAnalysis = asObject(state.gaAnalysis) ?? {};
    state.gaAnalysis = {
        status: "pending",
        itemIds: [],
        attempts: 0,
        ...gaAnalysis
    };
    const autoDrive = asObject(state.autoDrive) ?? {};
    state.autoDrive = {
        enabled: false,
        paused: false,
        continuations: 0,
        noProgressCount: 0,
        lastRevision: 0,
        lastStage: "",
        stageContinuations: 0,
        stage: "",
        pauseReason: "",
        ...autoDrive
    };
    normalizeHistoryState(state);
    normalizeQuestions(state);
    syncBlockedOn(state);
    return state;
}
export function migrateState(raw, options = {}) {
    const input = asObject(raw);
    if (!input) {
        throw new StoreError("ERR-STORE-002", "需求状态文件损坏：不是 JSON 对象");
    }
    const migrations = options.migrations ?? STATE_MIGRATIONS;
    const from = schemaVersionOf(input);
    const ceiling = migrations.reduce((max, migration)=>Math.max(max, migration.to), CURRENT_SCHEMA_VERSION);
    if (from > ceiling) {
        throw new StoreError("ERR-STORE-002", `状态由更新版本的插件写入（schemaVersion=${from}，当前支持 ${ceiling}），无法读取。`);
    }
    let current = {
        ...input
    };
    let version = from;
    const applied = [];
    for(;;){
        const next = migrations.find((migration)=>migration.from === version && migration.to === version + 1);
        if (!next) break;
        let migrated;
        try {
            migrated = next.migrate({
                ...current
            });
        } catch (error) {
            throw new StoreError("ERR-STORE-002", `状态迁移失败（${next.id}: v${next.from}→v${next.to}）：${error.message}`);
        }
        const migratedObject = asObject(migrated);
        if (!migratedObject) {
            throw new StoreError("ERR-STORE-002", `状态迁移 ${next.id} 未返回对象`);
        }
        current = {
            ...migratedObject,
            schemaVersion: next.to
        };
        version = next.to;
        applied.push(next.id);
    }
    if (applied.length === 0) current.schemaVersion = from;
    const state = normalizeState(current);
    return {
        state,
        from,
        applied,
        migrated: applied.length > 0
    };
}
