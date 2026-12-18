import { codeFingerprint, currentBranch, git, head, isGitRepo, isWorkingTreeClean } from "./git.js";
import { classifyChangePath } from "./change-class.js";
import { stateChangeClassOptions } from "./slot-matrix.js";
import { evidenceBlocker } from "./evidence-model.js";
export const SNAPSHOT_FILE_PATTERNS = [
    /\.snap$/i,
    /(^|\/)__snapshots__\//,
    /(^|\/)snapshots\//,
    /(^|\/)fixtures\/[^/]*\/expected[^/]*$/i
];
export function isSnapshotFile(file) {
    const normalized = file.replace(/\\/g, "/");
    return SNAPSHOT_FILE_PATTERNS.some((pattern)=>pattern.test(normalized));
}
function changedSet(cwd) {
    if (!isGitRepo(cwd)) return [];
    try {
        const raw = git(cwd, [
            "status",
            "--porcelain",
            "-z",
            "--untracked-files=all"
        ], true).stdout;
        const entries = raw.split("\0").filter(Boolean);
        const files = [];
        for (const entry of entries){
            const path = entry.slice(3);
            if (path) files.push(path.replace(/\\/g, "/"));
        }
        return [
            ...new Set(files)
        ].sort();
    } catch  {
        return [];
    }
}
export function captureRunState(state, baseOverride) {
    const base = baseOverride ?? state.baseCommit;
    let fingerprint = "";
    try {
        fingerprint = codeFingerprint(state.codeDir, base);
    } catch  {
        fingerprint = "";
    }
    let headValue = "";
    let branch = "";
    try {
        if (isGitRepo(state.codeDir)) {
            headValue = head(state.codeDir);
            branch = currentBranch(state.codeDir);
        }
    } catch  {}
    let dirty = false;
    try {
        dirty = isGitRepo(state.codeDir) ? !isWorkingTreeClean(state.codeDir) : false;
    } catch  {
        dirty = false;
    }
    return {
        fingerprint,
        head: headValue,
        branch,
        dirty,
        changed: changedSet(state.codeDir)
    };
}
function unchanged(entry) {
    return /^(tests\/evidence|\.requirements|coverage|test-results)\//.test(entry);
}
export function classifyWorkspaceMutation(before, after, options = {}) {
    const beforeSet = new Set(before.changed);
    const afterSet = new Set(after.changed);
    const changed = [
        ...new Set([
            ...before.changed,
            ...after.changed
        ])
    ].filter((file)=>beforeSet.has(file) !== afterSet.has(file) || !unchanged(file)).sort();
    const source = [];
    const snapshot = [];
    const generated = [];
    for (const file of changed){
        if (isSnapshotFile(file)) {
            snapshot.push(file);
            continue;
        }
        const changeClass = classifyChangePath(file, options).changeClass;
        if (changeClass === "behavior" || changeClass === "test") source.push(file);
        else generated.push(file);
    }
    const sourceChanged = source.length > 0;
    const snapshotChanged = snapshot.length > 0;
    const generatedChanged = generated.length > 0;
    const present = [
        sourceChanged,
        snapshotChanged,
        generatedChanged
    ].filter(Boolean).length;
    const classification = present === 0 ? "none" : present > 1 ? "mixed" : sourceChanged ? "source" : snapshotChanged ? "snapshot" : "generated";
    return {
        files: changed,
        source,
        snapshot,
        generated,
        sourceChanged,
        snapshotChanged,
        generatedChanged,
        classification,
        headChanged: before.head !== after.head,
        branchChanged: before.branch !== after.branch
    };
}
export function buildCommandIntegrity(state, before, after) {
    const options = stateChangeClassOptions(state);
    const mutation = classifyWorkspaceMutation(before, after, options);
    const stable = before.fingerprint === after.fingerprint && mutation.headChanged === false && mutation.branchChanged === false;
    return {
        before,
        after,
        mutation,
        stable
    };
}
export function evidenceRunIntegrityBlocker(ev) {
    if (ev.stable === undefined && ev.beforeFingerprint === undefined && ev.afterFingerprint === undefined) {
        return undefined;
    }
    const mutation = ev.workspaceMutation;
    const sourceChanged = mutation?.sourceChanged === true;
    const snapshotChanged = mutation?.snapshotChanged === true;
    const fingerprintChanged = ev.beforeFingerprint !== undefined && ev.afterFingerprint !== undefined && ev.beforeFingerprint !== ev.afterFingerprint;
    if (ev.stable === false || fingerprintChanged || sourceChanged || snapshotChanged) {
        const files = [
            ...mutation?.source ?? [],
            ...mutation?.snapshot ?? []
        ];
        return evidenceBlocker("ERR-EVID-050", `证据 ${ev.id} 对应命令执行期间源码/快照发生变化${files.length ? `（${files.slice(0, 8).join("、")}）` : ""}，不能作为当前有效证据；请提交/回滚后重新运行。`);
    }
    const headChanged = ev.beforeHead !== undefined && ev.afterHead !== undefined && ev.beforeHead !== ev.afterHead;
    if (headChanged || mutation?.headChanged === true || mutation?.branchChanged === true) {
        return evidenceBlocker("ERR-EVID-051", `证据 ${ev.id} 对应命令执行期间 HEAD/分支发生变化（命令自行提交或切分支），需重新运行并人工复核。`);
    }
    return undefined;
}
export function unstableEvidenceBlockers(state) {
    const latestByKind = new Map();
    for (const ev of state.evidence){
        if (ev.baseline) continue;
        latestByKind.set(ev.kind, ev);
    }
    const blockers = [];
    for (const ev of latestByKind.values()){
        const blocker = evidenceRunIntegrityBlocker(ev);
        if (blocker) blockers.push(blocker);
    }
    return blockers;
}
