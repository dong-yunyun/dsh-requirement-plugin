import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readlinkSync } from "node:fs";
import path from "node:path";
import { sha256 } from "./util.js";
import { CHANGE_CLASS_VERSION, changeClassRulesDigest, classifyChangeSet, normalizeChangePath } from "./change-class.js";
function gitRaw(cwd, args) {
    const proc = spawnSync("git", args, {
        cwd,
        encoding: "utf8",
        maxBuffer: 128 * 1024 * 1024,
        env: {
            ...process.env,
            GIT_TERMINAL_PROMPT: "0"
        }
    });
    return {
        code: proc.error ? 127 : proc.status ?? 1,
        stdout: proc.stdout ?? ""
    };
}
function isIgnoredStatusPath(file) {
    const normalized = normalizeChangePath(file);
    return normalized === ".requirements" || normalized.startsWith(".requirements/") || normalized === ".opencode" || normalized.startsWith(".opencode/") || normalized === ".codegraph" || normalized.startsWith(".codegraph/");
}
function parseNameStatusZ(output) {
    const tokens = output.split("\0").filter((token)=>token.length > 0);
    const records = [];
    for(let index = 0; index < tokens.length; index += 1){
        const status = tokens[index];
        if (!/^[A-Z]/.test(status)) continue;
        if (status.startsWith("R") || status.startsWith("C")) {
            const oldPath = tokens[index + 1];
            const newPath = tokens[index + 2];
            index += 2;
            if (newPath) records.push({
                path: newPath,
                status,
                oldPath
            });
        } else {
            const file = tokens[index + 1];
            index += 1;
            if (file) records.push({
                path: file,
                status
            });
        }
    }
    return records;
}
function parseStatusZ(output) {
    const tokens = output.split("\0");
    const records = [];
    for(let index = 0; index < tokens.length; index += 1){
        const token = tokens[index];
        if (token.length < 4) continue;
        const code = token.slice(0, 2);
        const file = token.slice(3);
        if (code.includes("R") || code.includes("C")) {
            const oldPath = tokens[index + 1];
            index += 1;
            records.push({
                path: file,
                status: code.trim(),
                oldPath
            });
            continue;
        }
        const letter = code.includes("D") ? "D" : code.includes("?") ? "A" : "M";
        records.push({
            path: file,
            status: letter
        });
    }
    return records;
}
function worktreeSymlink(cwd, file) {
    try {
        return lstatSync(path.join(cwd, file)).isSymbolicLink();
    } catch  {
        return false;
    }
}
export function collectChangeRecords(cwd, base) {
    const byPath = new Map();
    if (base) {
        const diff = gitRaw(cwd, [
            "diff",
            "--name-status",
            "-z",
            `${base}..HEAD`,
            "--",
            "."
        ]);
        if (diff.code === 0) {
            for (const record of parseNameStatusZ(diff.stdout)){
                const normalized = normalizeChangePath(record.path);
                if (!normalized || isIgnoredStatusPath(normalized)) continue;
                byPath.set(normalized, {
                    ...record,
                    path: normalized
                });
            }
        }
    }
    const status = gitRaw(cwd, [
        "status",
        "--porcelain",
        "-z",
        "--untracked-files=all"
    ]);
    if (status.code === 0) {
        for (const record of parseStatusZ(status.stdout)){
            const normalized = normalizeChangePath(record.path);
            if (!normalized || isIgnoredStatusPath(normalized)) continue;
            const existing = byPath.get(normalized);
            if (existing?.status?.startsWith("D") && record.status !== "D") continue;
            byPath.set(normalized, {
                ...record,
                path: normalized,
                ...record.oldPath ? {
                    oldPath: normalizeChangePath(record.oldPath)
                } : {}
            });
        }
    }
    for (const record of byPath.values()){
        if (record.path && worktreeSymlink(cwd, record.path)) record.symlink = true;
    }
    return [
        ...byPath.values()
    ].sort((a, b)=>a.path.localeCompare(b.path));
}
function fileContentHash(cwd, file) {
    const full = path.join(cwd, file);
    try {
        const stat = lstatSync(full);
        if (stat.isSymbolicLink()) return sha256(`symlink:${readlinkSync(full)}`);
        if (!stat.isFile()) return "<non-file>";
        return sha256(readFileSync(full));
    } catch  {
        return "<absent>";
    }
}
function chunks(items, size = 50) {
    const out = [];
    for(let index = 0; index < items.length; index += size){
        out.push(items.slice(index, index + size));
    }
    return out;
}
function classFingerprint(cwd, base, files) {
    if (files.length === 0) return sha256("empty");
    const diffHashes = [];
    if (base) {
        for (const batch of chunks(files)){
            const diff = gitRaw(cwd, [
                "diff",
                "--binary",
                `${base}..HEAD`,
                "--",
                ...batch
            ]);
            diffHashes.push(sha256(diff.code === 0 ? diff.stdout : ""));
        }
    }
    const contents = files.map((file)=>[
            file,
            fileContentHash(cwd, file)
        ]);
    return sha256(JSON.stringify({
        base: base ?? "",
        files,
        diffHashes,
        contents
    }));
}
export function computeChangeFingerprints(cwd, base, options = {}) {
    const records = collectChangeRecords(cwd, base);
    const classification = classifyChangeSet(records, options);
    const result = {
        behavior: classFingerprint(cwd, base, classification.behavior),
        test: classFingerprint(cwd, base, classification.test),
        doc: classFingerprint(cwd, base, classification.doc),
        rulesDigest: changeClassRulesDigest(),
        classifierVersion: CHANGE_CLASS_VERSION
    };
    if (options.includeClassification) result.classification = classification;
    return result;
}
export function changedFilesByClass(cwd, base, options = {}) {
    return classifyChangeSet(collectChangeRecords(cwd, base), options);
}
export function changedPathsOfClass(cwd, base, cls, options = {}) {
    const classification = changedFilesByClass(cwd, base, options);
    if (cls === "behavior") return classification.behavior;
    if (cls === "test") return classification.test;
    if (cls === "doc") return classification.doc;
    return classification.artifact;
}
export function changeFileExists(cwd, file) {
    return existsSync(path.join(cwd, file));
}
