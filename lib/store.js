import { appendFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ARTIFACT_FILE, SCHEMA_VERSION } from "./constants.js";
import { copyDocumentAssets } from "./docsync.js";
import { assertRequirementId, atomicWrite, atomicWriteJson, ensureDir, isPathInside, listDirectories, nowIso, readJson, readText, sha256, todayStamp } from "./util.js";
const locks = new Map();
export function requirementsRoot(controlDir) {
    return path.join(controlDir, ".requirements");
}
export function requirementDir(controlDir, id) {
    assertRequirementId(id);
    const dir = path.join(requirementsRoot(controlDir), id);
    if (!isPathInside(requirementsRoot(controlDir), dir)) {
        throw new Error(`非法需求目录：${dir}`);
    }
    return dir;
}
export function requirementFile(controlDir, id, file) {
    return path.join(requirementDir(controlDir, id), file);
}
export function stateFile(controlDir, id) {
    return requirementFile(controlDir, id, "state.json");
}
export function eventsFile(controlDir, id) {
    return requirementFile(controlDir, id, "events.jsonl");
}
export function artifactFile(controlDir, id, kind) {
    return requirementFile(controlDir, id, ARTIFACT_FILE[kind]);
}
export function docsArchiveDir(controlDir, id) {
    return path.join(controlDir, "docs", id);
}
export function archiveRequirementDocs(controlDir, id) {
    const source = requirementDir(controlDir, id);
    if (!existsSync(source)) return docsArchiveDir(controlDir, id);
    const dest = docsArchiveDir(controlDir, id);
    const state = readJson(path.join(source, "state.json"), undefined);
    copyDocumentAssets(source, dest, {
        id,
        title: state?.title ?? "",
        stage: state?.stage,
        status: state?.status,
        type: state?.type
    });
    return dest;
}
export function loadState(controlDir, id) {
    const file = stateFile(controlDir, id);
    if (!existsSync(file)) {
        throw new Error(`需求不存在：${id}（缺少 ${file}）`);
    }
    const state = readJson(file, undefined);
    if (!state) throw new Error(`需求状态文件损坏：${file}`);
    if (state.schemaVersion !== SCHEMA_VERSION) {
        throw new Error(`需求状态 schema 版本不兼容：${state.schemaVersion}`);
    }
    return state;
}
export function saveState(state) {
    atomicWriteJson(stateFile(state.controlDir, state.id), state);
}
export function listStates(controlDir) {
    const root = requirementsRoot(controlDir);
    if (!existsSync(root)) return [];
    return listDirectories(root).map((name)=>{
        try {
            return loadState(controlDir, name);
        } catch  {
            return undefined;
        }
    }).filter((value)=>Boolean(value)).sort((a, b)=>b.createdAt.localeCompare(a.createdAt));
}
export function findActiveRequirement(controlDir, sessionID) {
    const active = listStates(controlDir).filter((state)=>state.status === "active");
    if (sessionID) {
        const bySession = active.find((state)=>state.leadSessionID === sessionID);
        if (bySession) return bySession;
    }
    if (active.length === 1) return active[0];
    return undefined;
}
export function resolveRequirementId(controlDir, id, sessionID) {
    if (id) {
        assertRequirementId(id);
        return id;
    }
    const state = findActiveRequirement(controlDir, sessionID);
    if (!state) {
        throw new Error("无法确定当前需求。请显式传入 requirementId，或确保当前项目只有一条在途需求。");
    }
    return state.id;
}
export function withLock(key, fn) {
    const previous = locks.get(key) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    locks.set(key, run.then(()=>undefined, ()=>undefined));
    return run;
}
export async function withState(controlDir, id, event, fn) {
    assertRequirementId(id);
    return withLock(`${controlDir}:${id}`, async ()=>{
        const state = loadState(controlDir, id);
        const result = await fn(state);
        state.revision += 1;
        state.updatedAt = nowIso();
        saveState(state);
        appendEvent(controlDir, id, {
            at: nowIso(),
            actor: event.actor,
            action: event.action,
            stage: state.stage,
            revision: state.revision,
            detail: event.detail ?? {}
        });
        try {
            archiveRequirementDocs(controlDir, id);
        } catch  {}
        return result;
    });
}
export function appendEvent(controlDir, id, event) {
    const file = eventsFile(controlDir, id);
    ensureDir(path.dirname(file));
    appendFileSync(file, `${JSON.stringify(event)}\n`, "utf8");
}
export function readEvents(controlDir, id) {
    const file = eventsFile(controlDir, id);
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8").split("\n").filter(Boolean).map((line)=>{
        try {
            return JSON.parse(line);
        } catch  {
            return {
                raw: line
            };
        }
    });
}
export function createRequirementState(input) {
    assertRequirementId(input.id);
    const now = nowIso();
    const dir = requirementDir(input.controlDir, input.id);
    ensureDir(dir);
    ensureDir(path.join(dir, "evidence"));
    ensureDir(path.join(dir, "reviews"));
    const state = {
        schemaVersion: SCHEMA_VERSION,
        id: input.id,
        title: input.title,
        description: input.description,
        type: input.type,
        proposer: input.proposer,
        controlDir: input.controlDir,
        codeDir: input.codeDir,
        branch: input.branch,
        createdAt: now,
        updatedAt: now,
        revision: 0,
        stage: input.type === "hotfix" ? "development" : "clarifying",
        status: "active",
        blockedOn: null,
        scope: {
            frozen: false,
            baselineRequirementIds: []
        },
        feasibility: {
            conditions: [],
            confirmedByReviewer: false
        },
        artifacts: {},
        questions: [],
        reviews: [],
        defects: [],
        evidence: [],
        changes: [],
        escalations: [],
        config: {
            commands: {},
            autoDetected: false
        },
        gaAnalysis: {
            status: "pending",
            itemIds: [],
            attempts: 0
        },
        autoDrive: {
            enabled: input.autoDrive,
            paused: false,
            continuations: 0,
            noProgressCount: 0,
            lastRevision: 0,
            lastStage: ""
        },
        history: [
            {
                at: now,
                from: "",
                to: input.type === "hotfix" ? "development" : "clarifying",
                actor: "system",
                reason: "requirement created"
            }
        ]
    };
    atomicWrite(path.join(dir, "requirement.md"), `# ${input.title}\n\n- 需求 ID：${input.id}\n- 类型：${input.type}\n- 提出人：${input.proposer}\n- 创建时间：${now}\n- 代码目录：${input.codeDir}\n\n## 原始需求描述\n\n${input.description}\n`);
    atomicWriteJson(stateFile(input.controlDir, input.id), state);
    appendEvent(input.controlDir, input.id, {
        at: now,
        actor: "system",
        action: "requirement.created",
        stage: state.stage,
        revision: 0,
        detail: {
            type: input.type,
            controlDir: input.controlDir,
            codeDir: input.codeDir,
            branch: input.branch
        }
    });
    try {
        archiveRequirementDocs(input.controlDir, input.id);
    } catch  {}
    return state;
}
export function nextRequirementId(controlDir) {
    const stamp = todayStamp();
    const prefix = `REQ-${stamp}-`;
    const existing = listStates(controlDir).map((state)=>state.id).filter((id)=>id.startsWith(prefix)).map((id)=>Number(id.slice(prefix.length))).filter((value)=>Number.isFinite(value));
    const next = (existing.length ? Math.max(...existing) : 0) + 1;
    return `${prefix}${String(next).padStart(3, "0")}`;
}
export function readArtifact(controlDir, id, kind) {
    const file = artifactFile(controlDir, id, kind);
    if (!existsSync(file)) return undefined;
    return readText(file);
}
export function writeArtifact(controlDir, id, kind, content) {
    const file = artifactFile(controlDir, id, kind);
    atomicWrite(file, content);
    return {
        path: file,
        sha256: sha256(content)
    };
}
export function writeGenerated(controlDir, id, fileName, content) {
    const file = requirementFile(controlDir, id, fileName);
    atomicWrite(file, content);
    return file;
}
export function nextQuestionId(state) {
    return `Q-${String(state.questions.length + 1).padStart(3, "0")}`;
}
export function nextFindingId(state) {
    const count = state.reviews.reduce((total, review)=>total + review.findings.length, 0);
    return `F-${String(count + 1).padStart(3, "0")}`;
}
export function nextObservationId(state) {
    const count = state.reviews.reduce((total, review)=>total + (review.observations?.length ?? 0), 0);
    return `OBS-${String(count + 1).padStart(3, "0")}`;
}
export function nextDefectId(state) {
    return `BUG-${String(state.defects.length + 1).padStart(3, "0")}`;
}
export function nextEvidenceId(state) {
    return `EV-${String(state.evidence.length + 1).padStart(3, "0")}`;
}
export function nextChangeId(state) {
    return `CR-${String(state.changes.length + 1).padStart(3, "0")}`;
}
export function nextEscalationId(state) {
    return `ESC-${String(state.escalations.length + 1).padStart(3, "0")}`;
}
export function nextReviewRound(state, stage) {
    return state.reviews.filter((review)=>review.stage === stage).length + 1;
}
export function openFindings(state, stage) {
    return state.reviews.flatMap((review)=>review.findings).filter((finding)=>stage ? finding.stage === stage : true).filter((finding)=>finding.status === "open" || finding.status === "disputed");
}
export function openObservations(state) {
    return state.reviews.flatMap((review)=>review.observations ?? []).filter((observation)=>observation.status === "open");
}
export function latestReview(state, stage) {
    return [
        ...state.reviews
    ].reverse().find((review)=>review.stage === stage);
}
export function evidenceById(state, id) {
    return state.evidence.find((item)=>item.id === id);
}
export function stageHistory(state, from, to, actor, reason) {
    state.history.push({
        at: nowIso(),
        from,
        to,
        actor,
        reason
    });
}
