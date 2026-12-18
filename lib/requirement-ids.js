import { existsSync } from "node:fs";
import path from "node:path";
import { resolveInside } from "./paths.js";
import { atomicWriteJson, listDirectories, readJson, todayStamp } from "./util.js";
export function parseRequirementDirName(name) {
    const match = /^REQ-(\d{8})-(\d{3})$/.exec(name);
    if (!match) return undefined;
    const seq = Number(match[2]);
    if (!Number.isFinite(seq)) return undefined;
    return {
        stamp: match[1],
        seq
    };
}
export function requirementsRootOf(controlDir) {
    return path.join(path.resolve(controlDir), ".requirements");
}
export function sequenceFilePath(controlDir) {
    return resolveInside(requirementsRootOf(controlDir), ".sequence.json").absolute;
}
function readSequence(controlDir) {
    const raw = readJson(sequenceFilePath(controlDir), {});
    const out = {};
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        for (const [key, value] of Object.entries(raw)){
            const number = Number(value);
            if (Number.isFinite(number) && number >= 0) out[key] = Math.floor(number);
        }
    }
    return out;
}
export function maxSequenceForPrefix(controlDir, prefix) {
    const root = requirementsRootOf(controlDir);
    let max = 0;
    for (const name of listDirectories(root)){
        const parsed = parseRequirementDirName(name);
        if (!parsed) continue;
        if (`REQ-${parsed.stamp}` === prefix) max = Math.max(max, parsed.seq);
    }
    const sequence = readSequence(controlDir);
    if (typeof sequence[prefix] === "number") max = Math.max(max, sequence[prefix]);
    return max;
}
export function nextRequirementIdFromDirectory(controlDir) {
    const prefix = `REQ-${todayStamp()}`;
    const next = maxSequenceForPrefix(controlDir, prefix) + 1;
    return `${prefix}-${String(next).padStart(3, "0")}`;
}
export function allocateRequirementId(controlDir) {
    const prefix = `REQ-${todayStamp()}`;
    const next = maxSequenceForPrefix(controlDir, prefix) + 1;
    const id = `${prefix}-${String(next).padStart(3, "0")}`;
    const sequence = readSequence(controlDir);
    sequence[prefix] = next;
    try {
        atomicWriteJson(sequenceFilePath(controlDir), sequence);
    } catch  {}
    return id;
}
export function requirementDirExists(controlDir, id) {
    return existsSync(path.join(requirementsRootOf(controlDir), id));
}
