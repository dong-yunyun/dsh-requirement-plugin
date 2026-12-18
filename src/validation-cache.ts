/**
 * TODO 27 / OPT-09: deterministic validation result cache.
 *
 * The cache key covers the artifact hash, the relevant upstream artifact hashes, the projected
 * state facts (`validationFactsFor`), the generated rules/文案 digest, the artifact schema version
 * and the execution mode. Cache files live under `<controlDir>/.requirements/<id>/cache/validation/`
 * (excluded from git and from deliverable audits). Persistent caching is opt-in (default off).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { ArtifactKind, RequirementState } from "./types.js";
import { validateArtifact, type ValidationResult } from "./validation.js";
import { ARTIFACT_SCHEMA_VERSION } from "./artifact-schema.js";
import { executionMode, sha256, stableStringify, atomicWriteJson } from "./util.js";
import { readArtifact } from "./store.js";
import { requirementDir } from "./requirement-paths.js";
import { VALIDATION_RULES_DIGEST } from "./generated/validation-rules-digest.js";

export interface ValidationInputs {
  kind: ArtifactKind;
  artifactHash: string;
  upstreamHashes: Record<string, string>;
  factsHash: string;
  rulesDigest: string;
  schemaVersion: number;
  mode: "standard" | "simple";
}

export interface CachedValidation {
  key: string;
  createdAt: string;
  cacheVersion: 1;
  result: ValidationResult;
}

export const ARTIFACT_UPSTREAMS: Record<ArtifactKind, ArtifactKind[]> = {
  clarification: [],
  feasibility: ["clarification"],
  "simple-design": [],
  "design-p1": ["clarification"],
  "design-p2": ["design-p1", "clarification"],
  "dev-report": ["clarification", "design-p1", "design-p2", "simple-design"],
  "agents-guide": ["simple-design", "design-p2", "design-p1"],
  "test-plan": ["clarification", "design-p1", "design-p2", "simple-design"],
  "test-report": ["test-plan"],
  "hotfix-note": [],
  ga: ["test-report", "test-plan"],
};

/** State fact fields the validators may read, per artifact kind (cache-key coverage whitelist). */
export const FACT_FIELDS_BY_KIND: Record<ArtifactKind, string[]> = {
  clarification: ["type", "mode", "workflowVersion", "escalations", "config", "nfrApplicabilityMode", "nfrApplicability"],
  feasibility: ["type", "mode", "workflowVersion", "escalations", "config", "nfrApplicabilityMode", "nfrApplicability"],
  "simple-design": ["type", "mode", "workflowVersion", "escalations", "config", "nfrApplicabilityMode", "nfrApplicability"],
  "design-p1": ["type", "mode", "workflowVersion", "scope", "questionsRevision", "escalations", "config", "nfrApplicabilityMode", "nfrApplicability"],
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
    "activeImplementationInput",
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
    "evidenceReuse",
  ],
  "agents-guide": ["type", "mode", "workflowVersion", "config"],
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
    "evidencePolicy",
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
    "testDesignLeftShiftPolicy",
  ],
  "hotfix-note": ["type", "mode", "workflowVersion", "config", "escalations"],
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
    "policy",
  ],
};

/** Single projection of state facts used by the validators (subset of state, stable JSON). */
export function validationFactsFor(
  state: RequirementState,
  kind: ArtifactKind,
): Record<string, unknown> {
  const facts: Record<string, unknown> = {};
  for (const field of FACT_FIELDS_BY_KIND[kind] ?? []) {
    const value = (state as unknown as Record<string, unknown>)[field];
    if (value !== undefined) facts[field] = value;
  }
  return facts;
}

function hashArtifact(state: RequirementState, kind: ArtifactKind): string {
  const content = readArtifact(state.controlDir, state.id, kind);
  return content === undefined ? "missing" : sha256(content);
}

export function validationInputsFor(state: RequirementState, kind: ArtifactKind): ValidationInputs {
  const upstreamHashes: Record<string, string> = {};
  for (const upstream of ARTIFACT_UPSTREAMS[kind] ?? []) {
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
    mode: executionMode(state),
  };
}

export function validationCacheKey(inputs: ValidationInputs): string {
  return sha256(stableStringify(inputs));
}

const CACHE_VERSION = 1 as const;
const MAX_CACHE_FILES = 200;

function validationCacheDir(controlDir: string, id: string, cacheDir?: string): string {
  return cacheDir ?? path.join(requirementDir(controlDir, id), "cache", "validation");
}

function trimCache(dir: string): void {
  try {
    if (!existsSync(dir)) return;
    const files = readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .map((name) => {
        const full = path.join(dir, name);
        return { full, mtime: statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    for (const entry of files.slice(MAX_CACHE_FILES)) {
      try {
        rmSync(entry.full, { force: true });
      } catch {
        // ignore GC failures
      }
    }
  } catch {
    // ignore
  }
}

export function clearValidationCache(controlDir: string, id: string): void {
  try {
    rmSync(validationCacheDir(controlDir, id), { recursive: true, force: true });
  } catch {
    // ignore
  }
}

/**
 * Validate through the persistent cache when enabled; default disabled (persistent cache is an
 * explicit opt-in). Hit/miss and corruption handling never change the returned result.
 */
export function cachedValidateArtifact(
  state: RequirementState,
  kind: ArtifactKind,
  content: string,
  compute: () => ValidationResult,
  options: { enabled?: boolean; cacheDir?: string } = {},
): ValidationResult {
  const enabled = options.enabled === true;
  if (!enabled) return compute();
  const inputs = validationInputsFor(state, kind);
  // The artifact hash in the key must describe the content being validated, not the disk copy.
  inputs.artifactHash = sha256(content);
  const key = validationCacheKey(inputs);
  const dir = validationCacheDir(state.controlDir, state.id, options.cacheDir);
  const file = path.join(dir, `${key}.json`);
  try {
    if (existsSync(file)) {
      const cached = JSON.parse(readFileSync(file, "utf8")) as CachedValidation;
      if (cached.cacheVersion === CACHE_VERSION && cached.key === key && cached.result && Array.isArray(cached.result.errors)) {
        trimCache(dir);
        return structuredClone(cached.result);
      }
      rmSync(file, { force: true });
    }
  } catch {
    try {
      rmSync(file, { force: true });
    } catch {
      // ignore
    }
  }
  const result = compute();
  try {
    mkdirSync(dir, { recursive: true });
    atomicWriteJson(file, {
      key,
      createdAt: new Date().toISOString(),
      cacheVersion: CACHE_VERSION,
      result,
    } satisfies CachedValidation);
    trimCache(dir);
  } catch {
    // A cache write failure must never change validation semantics.
  }
  return result;
}

/** Deterministic validation entry point used by gate context and services (cache optional). */
export function validateArtifactCached(
  state: RequirementState,
  kind: ArtifactKind,
  content: string,
  options: { enabled?: boolean; cacheDir?: string } = {},
): ValidationResult {
  return cachedValidateArtifact(state, kind, content, () => validateArtifact(kind, content, state), options);
}
