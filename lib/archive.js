import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { nowIso, sha256, shortId } from "./util.js";
import { eventsFile, requirementDir, requirementFile, stateFile } from "./requirement-paths.js";
export class ArchiveError extends Error {
    code = "ERR-STORE-004";
    constructor(message){
        super(`[ERR-STORE-004] ${message}`);
        this.name = "ArchiveError";
    }
}
function splitLines(text) {
    return text.replace(/\r\n/g, "\n").split("\n").filter((line)=>line.length > 0);
}
function readLines(file) {
    if (!existsSync(file)) return [];
    return splitLines(readFileSync(file, "utf8"));
}
function gzipLinesBuffer(lines) {
    const text = lines.length > 0 ? `${lines.join("\n")}\n` : "";
    return gzipSync(Buffer.from(text, "utf8"));
}
function gunzipLines(buffer) {
    return splitLines(gunzipSync(buffer).toString("utf8"));
}
function atomicWriteFsync(file, content) {
    const tmp = `${file}.tmp-${process.pid}-${shortId()}`;
    try {
        writeFileSync(tmp, content);
        const fd = openSync(tmp, "r+");
        try {
            fsyncSync(fd);
        } finally{
            closeSync(fd);
        }
        renameSync(tmp, file);
    } catch (error) {
        try {
            if (existsSync(tmp)) unlinkSync(tmp);
        } catch  {}
        throw error;
    }
}
export function splitTailEvents(meta, tail) {
    if (!meta) return {
        archivedLocal: 0,
        newEvents: tail
    };
    if (meta.tailCount < 0 || meta.total < 0 || meta.tailStartIndex < 0) {
        throw new ArchiveError("archive manifest tailCount/total/tailStartIndex 不一致");
    }
    const expectedLocal = meta.total - meta.tailStartIndex;
    if (expectedLocal !== meta.tailCount) {
        throw new ArchiveError("archive manifest tailCount/total/tailStartIndex 不一致");
    }
    if (meta.tailCount === 0) {
        return {
            archivedLocal: 0,
            newEvents: tail
        };
    }
    const offset = meta.tailHeadHash ? tail.findIndex((line)=>sha256(line) === meta.tailHeadHash) : -1;
    if (offset === -1 || tail.length < offset + meta.tailCount) {
        throw new ArchiveError("events.jsonl 与归档窗口不一致（尾文件被截断/损坏）");
    }
    return {
        archivedLocal: offset + meta.tailCount,
        newEvents: tail.slice(offset + meta.tailCount)
    };
}
export function planEventsArchive(oldMeta, oldGzLines, tailLines, keepRecent) {
    if (oldMeta && oldGzLines.length < oldMeta.total) {
        throw new ArchiveError("events.jsonl.gz 被截断");
    }
    const archived = oldMeta ? oldGzLines.slice(0, oldMeta.total) : [];
    const { newEvents } = splitTailEvents(oldMeta, tailLines);
    const fullLines = archived.concat(newEvents);
    const keep = Math.max(0, Math.floor(Number(keepRecent) || 0));
    const K = Math.min(keep, fullLines.length);
    const newTailLines = fullLines.slice(fullLines.length - K);
    const nextMeta = {
        total: fullLines.length,
        tailStartIndex: fullLines.length - K,
        tailCount: K,
        tailHeadHash: newTailLines.length > 0 ? sha256(newTailLines[0]) : "",
        gzBytes: gzipLinesBuffer(fullLines).byteLength
    };
    return {
        fullLines,
        newTailLines,
        nextMeta
    };
}
function parseEventLines(lines) {
    return lines.map((line)=>{
        try {
            return JSON.parse(line);
        } catch  {
            return {
                raw: line
            };
        }
    });
}
function validateMeta(meta) {
    const value = meta;
    if (!value || typeof value.total !== "number" || typeof value.tailStartIndex !== "number" || typeof value.tailCount !== "number" || typeof value.tailHeadHash !== "string" || typeof value.gzBytes !== "number") {
        throw new ArchiveError("archive manifest 缺少必需的 events 字段");
    }
    return {
        total: value.total,
        tailStartIndex: value.tailStartIndex,
        tailCount: value.tailCount,
        tailHeadHash: value.tailHeadHash,
        gzBytes: value.gzBytes
    };
}
function manifestPathOf(controlDir, id) {
    return requirementFile(controlDir, id, "archive.json");
}
function readManifestOrUndefined(controlDir, id) {
    const file = manifestPathOf(controlDir, id);
    if (!existsSync(file)) return undefined;
    let parsed;
    try {
        parsed = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
        throw new ArchiveError(`archive.json 损坏：${error.message}`);
    }
    const value = parsed;
    if (!value || typeof value !== "object") {
        throw new ArchiveError("archive.json 损坏：不是对象");
    }
    return {
        ...value,
        events: validateMeta(value.events)
    };
}
function compressBaselineEvidence(dir, state, enabled) {
    const files = [];
    if (!enabled) return {
        compressed: 0,
        files
    };
    let compressed = 0;
    for (const item of state.evidence ?? []){
        if (!item.baseline || !item.logPath || item.logPath.endsWith(".gz")) continue;
        const gzPath = `${item.logPath}.gz`;
        try {
            if (existsSync(item.logPath)) {
                const gz = gzipSync(readFileSync(item.logPath));
                atomicWriteFsync(gzPath, gz);
                unlinkSync(item.logPath);
                compressed += 1;
            }
        } catch  {
            continue;
        }
        if (existsSync(gzPath)) {
            try {
                const gz = readFileSync(gzPath);
                files.push({
                    path: path.relative(dir, gzPath).split(path.sep).join("/"),
                    bytes: gz.byteLength,
                    sha256: sha256(gz)
                });
            } catch  {}
        }
    }
    return {
        compressed,
        files
    };
}
export function archiveRequirement(controlDir, id, options = {}) {
    const keepRecent = options.eventsKeepRecent ?? 200;
    const dir = requirementDir(controlDir, id);
    const sFile = stateFile(controlDir, id);
    if (!existsSync(sFile)) {
        throw new ArchiveError(`需求状态文件不存在：${id}`);
    }
    const stateText = readFileSync(sFile, "utf8");
    let state;
    try {
        state = JSON.parse(stateText);
    } catch (error) {
        throw new ArchiveError(`需求状态文件损坏：${error.message}`);
    }
    const manifestFile = manifestPathOf(controlDir, id);
    const eventsPath = eventsFile(controlDir, id);
    const gzPath = requirementFile(controlDir, id, "events.jsonl.gz");
    const oldManifest = readManifestOrUndefined(controlDir, id);
    if (oldManifest && !existsSync(gzPath)) {
        throw new ArchiveError("archive manifest 存在但 events.jsonl.gz 缺失");
    }
    const oldGzLines = existsSync(gzPath) ? gunzipLines(readFileSync(gzPath)) : [];
    const tailLines = readLines(eventsPath);
    const split = splitTailEvents(oldManifest?.events, tailLines);
    const plan = planEventsArchive(oldManifest?.events, oldGzLines, tailLines, keepRecent);
    if (oldManifest && split.newEvents.length === 0) {
        return oldManifest;
    }
    const evidence = compressBaselineEvidence(dir, state, options.compressBaselineEvidence !== false);
    const gzBuffer = gzipLinesBuffer(plan.fullLines);
    atomicWriteFsync(gzPath, gzBuffer);
    const stateBuffer = Buffer.from(stateText, "utf8");
    const files = [
        {
            path: path.relative(dir, gzPath).split(path.sep).join("/"),
            bytes: gzBuffer.byteLength,
            sha256: sha256(gzBuffer)
        },
        {
            path: "state.json",
            bytes: stateBuffer.byteLength,
            sha256: sha256(stateBuffer)
        },
        ...evidence.files
    ];
    const manifest = {
        id,
        archivedAt: nowIso(),
        finalStage: state.stage,
        finalRevision: state.revision,
        stateSha256: sha256(stateText),
        events: plan.nextMeta,
        evidence: {
            total: (state.evidence ?? []).length,
            compressed: evidence.compressed
        },
        files
    };
    atomicWriteFsync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
    atomicWriteFsync(eventsPath, plan.newTailLines.length > 0 ? `${plan.newTailLines.join("\n")}\n` : "");
    return manifest;
}
export function readEventsFull(controlDir, id) {
    const manifest = readManifestOrUndefined(controlDir, id);
    const tailLines = readLines(eventsFile(controlDir, id));
    if (!manifest) return parseEventLines(tailLines);
    const gzPath = requirementFile(controlDir, id, "events.jsonl.gz");
    if (!existsSync(gzPath)) {
        throw new ArchiveError("archive manifest 存在但 events.jsonl.gz 缺失");
    }
    const gzLines = gunzipLines(readFileSync(gzPath));
    if (gzLines.length < manifest.events.total) {
        throw new ArchiveError("events.jsonl.gz 被截断");
    }
    const archived = gzLines.slice(0, manifest.events.total);
    const { newEvents } = splitTailEvents(manifest.events, tailLines);
    return parseEventLines(archived.concat(newEvents));
}
export function readEvidenceLog(logPath) {
    if (existsSync(logPath)) return readFileSync(logPath, "utf8");
    const gzPath = logPath.endsWith(".gz") ? logPath : `${logPath}.gz`;
    if (existsSync(gzPath)) return gunzipSync(readFileSync(gzPath)).toString("utf8");
    throw new Error(`证据日志不可读：${logPath}`);
}
export function readArchiveManifest(controlDir, id) {
    return readManifestOrUndefined(controlDir, id);
}
