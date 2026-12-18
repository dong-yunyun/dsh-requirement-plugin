import { buildDesignRegistry } from "./design-registry.js";
import { artifactFile } from "./requirement-paths.js";
import { readText } from "./util.js";
import { existsSync } from "node:fs";
import { codeFingerprint, isWorkingTreeClean } from "./git.js";
import { reviewScopeForState } from "./review-scope.js";
import { readEvidenceLog } from "./archive.js";
import { sectionModeForState, withSectionMode } from "./section-matcher.js";
import { executionMode } from "./util.js";
import { ARTIFACT_FILE } from "./constants.js";
import { validateArtifactCached } from "./validation-cache.js";
import { currentGateContext, runWithGateContext } from "./gate-context-holder.js";
function buildRegistry(state) {
    const mode = executionMode(state);
    const sectionMode = sectionModeForState(state);
    const build = ()=>mode === "simple" ? buildDesignRegistry({
            mode,
            sectionMode,
            simpleDesignMarkdown: readArtifactRaw(state, "simple-design") ?? ""
        }) : buildDesignRegistry({
            mode,
            sectionMode,
            clarificationMarkdown: readArtifactRaw(state, "clarification") ?? "",
            p1Markdown: readArtifactRaw(state, "design-p1") ?? "",
            p2Markdown: readArtifactRaw(state, "design-p2") ?? ""
        });
    return withSectionMode(sectionMode, build);
}
function readArtifactRaw(state, kind) {
    const file = artifactFile(state.controlDir, state.id, kind);
    if (!existsSync(file)) return undefined;
    return readText(file);
}
export function createGateContext(state, options = {}) {
    const memoStore = new Map();
    const artifacts = new Map();
    const validationStore = new Map();
    const memo = (key, compute)=>{
        if (memoStore.has(key)) return memoStore.get(key);
        const value = compute();
        memoStore.set(key, value);
        return value;
    };
    const ctx = {
        memo,
        readArtifact (kind) {
            if (artifacts.has(kind)) return artifacts.get(kind);
            const content = readArtifactRaw(state, kind);
            artifacts.set(kind, content);
            return content;
        },
        validation (kind, content) {
            const key = `${kind}:${content.length}:${content.slice(0, 64)}:${content.slice(-64)}`;
            const existing = validationStore.get(key);
            if (existing) return existing;
            const result = memo(`validation:${key}`, ()=>validateArtifactCached(state, kind, content, options.cacheDir ? {
                    enabled: options.cache === true,
                    cacheDir: options.cacheDir
                } : {
                    enabled: options.cache === true
                }));
            validationStore.set(key, result);
            return result;
        },
        registry () {
            return memo("registry", ()=>buildRegistry(state));
        },
        artifactHashes () {
            return memo("artifactHashes", ()=>{
                const out = {};
                for (const kind of Object.keys(ARTIFACT_FILE)){
                    const content = ctx.readArtifact(kind);
                    if (content !== undefined) out[kind] = content;
                }
                return out;
            });
        },
        codeFingerprint () {
            return memo("codeFingerprint", ()=>codeFingerprint(state.codeDir, state.baseCommit));
        },
        reviewScope (stage) {
            return memo(`reviewScope:${stage}`, ()=>reviewScopeForState(state, stage));
        },
        evidenceLog (id) {
            return memo(`evidenceLog:${id}`, ()=>{
                const ev = state.evidence.find((item)=>item.id === id);
                if (!ev) return undefined;
                try {
                    return readEvidenceLog(ev.logPath);
                } catch  {
                    return undefined;
                }
            });
        },
        isGitClean () {
            return memo("isGitClean", ()=>isWorkingTreeClean(state.codeDir));
        }
    };
    return ctx;
}
export function withContext(ctx, fn) {
    return runWithGateContext(ctx, fn);
}
export function activeGateContext() {
    return currentGateContext();
}
