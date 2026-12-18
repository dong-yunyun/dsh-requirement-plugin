import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { validateArtifact } from "./validation.js";
import { ARTIFACT_SCHEMA_VERSION } from "./artifact-schema.js";
import { executionMode, sha256, stableStringify, atomicWriteJson } from "./util.js";
import { readArtifact } from "./store.js";
import { requirementDir } from "./requirement-paths.js";
import { VALIDATION_RULES_DIGEST } from "./generated/validation-rules-digest.js";
export const ARTIFACT_UPSTREAMS = {
    clarification: [],
    feasibility: [
        "clarification"
    ],
    "simple-design": [],
    "design-p1": [
        "clarification"
    ],
    "design-p2": [
        "design-p1",
        "clarification"
    ],
    "dev-report": [
        "clarification",
        "design-p1",
        "design-p2",
        "simple-design"
    ],
    "agents-guide": [
        "simple-design",
        "design-p2",
        "design-p1"
    ],
    "test-plan": [
        "clarification",
        "design-p1",
        "design-p2",
        "simple-design"
    ],
    "test-report": [
        "test-plan"
    ],
    "hotfix-note": [],
    ga: [
        "test-report",
        "test-plan"
    ]
};
export const FACT_FIELDS_BY_KIND = {
    clarification: [
        "type",
        "mode",
        "workflowVersion",
        "escalations",
        "config",
        "nfrApplicabilityMode",
        "nfrApplicability"
    ],
    feasibility: [
        "type",
        "mode",
        "workflowVersion",
        "escalations",
        "config",
        "nfrApplicabilityMode",
        "nfrApplicability"
    ],
    "simple-design": [
        "type",
        "mode",
        "workflowVersion",
        "escalations",
        "config",
        "nfrApplicabilityMode",
        "nfrApplicability"
    ],
    "design-p1": [
        "type",
        "mode",
        "workflowVersion",
        "scope",
        "questionsRevision",
        "escalations",
        "config",
        "nfrApplicabilityMode",
        "nfrApplicability"
    ],
    "design-p2": [
        "type",
        "mode",
        "workflowVersion",
        "scope",
        "questionsRevision",
        "escalations",
        "config",
        "nfrApplicabilityMode",
        "nfrApplicability",
        "designRevisions",
        "activeDesignRevision",
        "implementationInputs",
        "activeImplementationInput"
    ],
    "dev-report": [
        "type",
        "mode",
        "workflowVersion",
        "evidence",
        "defects",
        "escalations",
        "config",
        "baseCommit",
        "codeFingerprint",
        "changeFingerprintMode",
        "designRevisions",
        "activeDesignRevision",
        "implementationInputs",
        "activeImplementationInput",
        "designConsistencyMode",
        "evidenceReuse"
    ],
    "agents-guide": [
        "type",
        "mode",
        "workflowVersion",
        "config"
    ],
    "test-plan": [
        "type",
        "mode",
        "workflowVersion",
        "scope",
        "questionsRevision",
        "escalations",
        "defects",
        "config",
        "testDesignIsolation",
        "testDesignPhase",
        "testPlanFrozenHash",
        "testPlanFrozenTcIds",
        "nfrApplicabilityMode",
        "nfrApplicability",
        "designRevisions",
        "activeDesignRevision",
        "implementationInputs",
        "activeImplementationInput",
        "evidencePolicy"
    ],
    "test-report": [
        "type",
        "mode",
        "workflowVersion",
        "evidence",
        "defects",
        "escalations",
        "config",
        "baseCommit",
        "codeFingerprint",
        "testCodeFingerprint",
        "testDesignIsolation",
        "testDesignPhase",
        "testPlanFrozenHash",
        "testPlanFrozenTcIds",
        "evidencePolicy",
        "nfrApplicabilityMode",
        "nfrApplicability",
        "designRevisions",
        "activeDesignRevision",
        "implementationInputs",
        "activeImplementationInput",
        "changeBatches",
        "defectReportRenderHash",
        "defectReportVersion",
        "defectReportRender",
        "policy",
        "testDesignLeftShift",
        "testDesignLeftShiftPolicy"
    ],
    "hotfix-note": [
        "type",
        "mode",
        "workflowVersion",
        "config",
        "escalations"
    ],
    ga: [
        "type",
        "mode",
        "workflowVersion",
        "evidence",
        "defects",
        "escalations",
        "gaAnalysis",
        "config",
        "changeBatches",
        "defectReportRenderHash",
        "defectReportVersion",
        "defectReportRender",
        "policy"
    ]
};
export function validationFactsFor(state, kind) {
    const facts = {};
    for (const field of FACT_FIELDS_BY_KIND[kind] ?? []){
        const value = state[field];
        if (value !== undefined) facts[field] = value;
    }
    return facts;
}
function hashArtifact(state, kind) {
    const content = readArtifact(state.controlDir, state.id, kind);
    return content === undefined ? "missing" : sha256(content);
}
export function validationInputsFor(state, kind) {
    const upstreamHashes = {};
    for (const upstream of ARTIFACT_UPSTREAMS[kind] ?? []){
        if (executionMode(state) === "simple" && (upstream === "clarification" || upstream.startsWith("design-"))) {
            continue;
        }
        upstreamHashes[upstream] = hashArtifact(state, upstream);
    }
    return {
        kind,
        artifactHash: hashArtifact(state, kind),
        upstreamHashes,
        factsHash: sha256(stableStringify(validationFactsFor(state, kind))),
        rulesDigest: VALIDATION_RULES_DIGEST,
        schemaVersion: ARTIFACT_SCHEMA_VERSION,
        mode: executionMode(state)
    };
}
export function validationCacheKey(inputs) {
    return sha256(stableStringify(inputs));
}
const CACHE_VERSION = 1;
const MAX_CACHE_FILES = 200;
function validationCacheDir(controlDir, id, cacheDir) {
    return cacheDir ?? path.join(requirementDir(controlDir, id), "cache", "validation");
}
function trimCache(dir) {
    try {
        if (!existsSync(dir)) return;
        const files = readdirSync(dir).filter((name)=>name.endsWith(".json")).map((name)=>{
            const full = path.join(dir, name);
            return {
                full,
                mtime: statSync(full).mtimeMs
            };
        }).sort((a, b)=>b.mtime - a.mtime);
        for (const entry of files.slice(MAX_CACHE_FILES)){
            try {
                rmSync(entry.full, {
                    force: true
                });
            } catch  {}
        }
    } catch  {}
}
export function clearValidationCache(controlDir, id) {
    try {
        rmSync(validationCacheDir(controlDir, id), {
            recursive: true,
            force: true
        });
    } catch  {}
}
export function cachedValidateArtifact(state, kind, content, compute, options = {}) {
    const enabled = options.enabled === true;
    if (!enabled) return compute();
    const inputs = validationInputsFor(state, kind);
    inputs.artifactHash = sha256(content);
    const key = validationCacheKey(inputs);
    const dir = validationCacheDir(state.controlDir, state.id, options.cacheDir);
    const file = path.join(dir, `${key}.json`);
    try {
        if (existsSync(file)) {
            const cached = JSON.parse(readFileSync(file, "utf8"));
            if (cached.cacheVersion === CACHE_VERSION && cached.key === key && cached.result && Array.isArray(cached.result.errors)) {
                trimCache(dir);
                return structuredClone(cached.result);
            }
            rmSync(file, {
                force: true
            });
        }
    } catch  {
        try {
            rmSync(file, {
                force: true
            });
        } catch  {}
    }
    const result = compute();
    try {
        mkdirSync(dir, {
            recursive: true
        });
        atomicWriteJson(file, {
            key,
            createdAt: new Date().toISOString(),
            cacheVersion: CACHE_VERSION,
            result
        });
        trimCache(dir);
    } catch  {}
    return result;
}
export function validateArtifactCached(state, kind, content, options = {}) {
    return cachedValidateArtifact(state, kind, content, ()=>validateArtifact(kind, content, state), options);
}
