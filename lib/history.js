import { nowIso } from "./util.js";
const PREFIX = {
    question: "Q",
    finding: "F",
    observation: "OBS",
    defect: "BUG",
    evidence: "EV",
    change: "CR",
    escalation: "ESC",
    confirmation: "CONF",
    packetChange: "PCA"
};
function maxIdNumber(values, prefix) {
    const pattern = new RegExp(`^${prefix}-(\\d+)$`);
    let max = 0;
    for (const value of values){
        const match = pattern.exec(String(value ?? ""));
        if (match) max = Math.max(max, Number(match[1]));
    }
    return max;
}
function emptyCounters() {
    return {
        question: 0,
        finding: 0,
        observation: 0,
        defect: 0,
        evidence: 0,
        change: 0,
        escalation: 0,
        confirmation: 0,
        packetChange: 0,
        reviewRound: {},
        artifactVersion: {}
    };
}
export function maxExistingId(state, kind) {
    const prefix = PREFIX[kind];
    switch(kind){
        case "question":
            return maxIdNumber(state.questions.map((item)=>item.id), prefix);
        case "finding":
            return maxIdNumber(state.reviews.flatMap((review)=>review.findings.map((item)=>item.id)), prefix);
        case "observation":
            return maxIdNumber(state.reviews.flatMap((review)=>(review.observations ?? []).map((item)=>item.id)), prefix);
        case "defect":
            return maxIdNumber(state.defects.map((item)=>item.id), prefix);
        case "evidence":
            return maxIdNumber(state.evidence.map((item)=>item.id), prefix);
        case "change":
            return maxIdNumber(state.changes.map((item)=>item.id), prefix);
        case "escalation":
            return maxIdNumber(state.escalations.map((item)=>item.id), prefix);
        case "confirmation":
            return maxIdNumber((state.confirmations ?? []).map((item)=>item.id), prefix);
        case "packetChange":
            return maxIdNumber((state.clarificationPacket?.history ?? []).map((entry)=>entry.changeAssessment?.assessmentId ?? "").filter(Boolean), prefix);
    }
}
export function normalizeHistoryState(state) {
    if (typeof state.questionsRevision !== "number" || !Number.isFinite(state.questionsRevision)) {
        state.questionsRevision = 0;
    }
    if (!state.artifactHistory || typeof state.artifactHistory !== "object") {
        state.artifactHistory = {};
    }
    for (const [kind, record] of Object.entries(state.artifacts ?? {})){
        if (!record) continue;
        const key = kind;
        const list = state.artifactHistory[key] ?? [];
        if (typeof record.status !== "string") record.status = "active";
        if (!list.some((entry)=>entry.version === record.version && entry.sha256 === record.sha256)) {
            list.push({
                ...record
            });
        }
        state.artifactHistory[key] = list;
    }
    const current = state.counters && typeof state.counters === "object" ? state.counters : emptyCounters();
    const next = {
        question: Number(current.question) || 0,
        finding: Number(current.finding) || 0,
        observation: Number(current.observation) || 0,
        defect: Number(current.defect) || 0,
        evidence: Number(current.evidence) || 0,
        change: Number(current.change) || 0,
        escalation: Number(current.escalation) || 0,
        confirmation: Number(current.confirmation) || 0,
        packetChange: Number(current.packetChange) || 0,
        reviewRound: {
            ...current.reviewRound ?? {}
        },
        artifactVersion: {
            ...current.artifactVersion ?? {}
        }
    };
    for (const kind of Object.keys(PREFIX)){
        next[kind] = Math.max(next[kind], maxExistingId(state, kind));
    }
    for (const review of state.reviews){
        const stage = review.stage;
        const round = Number(review.round) || 0;
        next.reviewRound[stage] = Math.max(next.reviewRound[stage] ?? 0, round);
    }
    for (const [kind, list] of Object.entries(state.artifactHistory)){
        const key = kind;
        let max = next.artifactVersion[key] ?? 0;
        for (const record of list ?? [])max = Math.max(max, Number(record.version) || 0);
        if (list && list.length > 0) next.artifactVersion[key] = max;
    }
    for (const [kind, record] of Object.entries(state.artifacts ?? {})){
        if (!record) continue;
        const key = kind;
        next.artifactVersion[key] = Math.max(next.artifactVersion[key] ?? 0, Number(record.version) || 0);
    }
    state.counters = next;
}
export function peekNextId(state, kind) {
    normalizeHistoryState(state);
    const value = Math.max((state.counters?.[kind] ?? 0) + 1, maxExistingId(state, kind) + 1);
    return `${PREFIX[kind]}-${String(value).padStart(3, "0")}`;
}
export function allocateId(state, kind) {
    normalizeHistoryState(state);
    const value = Math.max((state.counters?.[kind] ?? 0) + 1, maxExistingId(state, kind) + 1);
    state.counters[kind] = value;
    return `${PREFIX[kind]}-${String(value).padStart(3, "0")}`;
}
export function allocateReviewRound(state, stage) {
    normalizeHistoryState(state);
    const maxReview = state.reviews.filter((review)=>review.stage === stage).reduce((max, review)=>Math.max(max, Number(review.round) || 0), 0);
    const value = Math.max(state.counters.reviewRound[stage] ?? 0, maxReview) + 1;
    state.counters.reviewRound[stage] = value;
    return value;
}
export function allocateArtifactVersion(state, kind) {
    normalizeHistoryState(state);
    const historyMax = (state.artifactHistory?.[kind] ?? []).reduce((max, record)=>Math.max(max, Number(record.version) || 0), 0);
    const activeVersion = Number(state.artifacts[kind]?.version) || 0;
    const value = Math.max(state.counters.artifactVersion[kind] ?? 0, historyMax, activeVersion) + 1;
    state.counters.artifactVersion[kind] = value;
    return value;
}
export function appendArtifactRecord(state, record) {
    normalizeHistoryState(state);
    const active = {
        ...record,
        status: "active",
        supersededAt: undefined,
        supersededBy: undefined
    };
    const list = state.artifactHistory?.[record.kind] ?? [];
    list.push({
        ...active
    });
    state.artifactHistory[record.kind] = list;
    state.artifacts[record.kind] = active;
}
export function supersedeArtifact(state, kind, by, at = nowIso()) {
    const active = state.artifacts[kind];
    if (!active) return undefined;
    const superseded = {
        ...active,
        status: "superseded",
        supersededAt: at,
        supersededBy: by
    };
    const list = state.artifactHistory?.[kind] ?? [];
    const index = list.findIndex((entry)=>entry.version === active.version && entry.sha256 === active.sha256);
    if (index >= 0) list[index] = superseded;
    else list.push(superseded);
    state.artifactHistory[kind] = list;
    delete state.artifacts[kind];
    return superseded;
}
export function artifactRecordsOf(state, kind) {
    if (state.artifactHistory?.[kind]?.length) return [
        ...state.artifactHistory[kind]
    ];
    const active = state.artifacts[kind];
    return active ? [
        active
    ] : [];
}
export function markReviewSuperseded(state, review, by, reason, at = nowIso()) {
    if (review.superseded) return;
    review.superseded = true;
    review.supersededAt = at;
    review.supersededBy = by;
    review.supersededReason = reason;
    for (const finding of review.findings){
        if (finding.status === "open" || finding.status === "disputed") {
            finding.status = "superseded";
            finding.closureNote = finding.closureNote ?? `superseded by ${by}: ${reason}`;
            finding.closedBy = finding.closedBy ?? by;
            finding.closedAt = finding.closedAt ?? at;
        }
    }
    for (const observation of review.observations ?? []){
        if (observation.status === "open") {
            observation.status = "superseded";
            observation.supersededAt = at;
            observation.supersededBy = by;
        }
    }
}
export function latestActiveReview(state, stage) {
    return [
        ...state.reviews
    ].reverse().find((review)=>review.stage === stage && !review.superseded);
}
export function isActiveArtifact(record) {
    return Boolean(record) && record.status !== "superseded";
}
export const DOWNSTREAM_ARTIFACT_KINDS = [
    "simple-design",
    "design-p1",
    "design-p2",
    "dev-report",
    "agents-guide",
    "test-plan",
    "test-report",
    "ga"
];
export function invalidateDownstreamAppendOnly(state, changeId, options = {}) {
    const at = options.at ?? nowIso();
    const reason = options.reason ?? `change request ${changeId}`;
    const kinds = options.kinds ?? DOWNSTREAM_ARTIFACT_KINDS;
    const supersededArtifacts = [];
    const supersededReviewRounds = [];
    for (const kind of kinds){
        const superseded = supersedeArtifact(state, kind, changeId, at);
        if (superseded) {
            supersededArtifacts.push({
                kind,
                version: superseded.version,
                sha256: superseded.sha256,
                supersededAt: at
            });
        }
    }
    for (const review of state.reviews){
        if (review.superseded) continue;
        if (review.stage === "clarification_review") continue;
        markReviewSuperseded(state, review, changeId, reason, at);
        supersededReviewRounds.push({
            stage: review.stage,
            round: review.round,
            supersededAt: at
        });
    }
    state.feasibility.confirmedByReviewer = false;
    state.scope.frozen = false;
    state.scope.staleReason = reason;
    state.gaAnalysis = {
        status: "pending",
        itemIds: [],
        attempts: state.gaAnalysis.attempts
    };
    state.codeFingerprint = undefined;
    state.testCodeFingerprint = undefined;
    return {
        supersededArtifacts,
        supersededReviewRounds
    };
}
