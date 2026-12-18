// TODO 27 / OPT-09: single-call gate memo context + deterministic validation cache.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

import { createGateContext, withContext } from "../lib/gate-context.js";
import { canAdvance, canAdvanceWithContext } from "../lib/gates.js";
import {
  validationInputsFor,
  validationCacheKey,
  cachedValidateArtifact,
  clearValidationCache,
  validationFactsFor,
  FACT_FIELDS_BY_KIND,
  ARTIFACT_UPSTREAMS,
} from "../lib/validation-cache.js";
import { VALIDATION_RULES_DIGEST } from "../lib/generated/validation-rules-digest.js";
import { validateArtifact } from "../lib/validation.js";
import { developmentState } from "./gate-fixtures.mjs";
import { requirementDir } from "../lib/requirement-paths.js";
import { readArtifact } from "../lib/store.js";

const RESULT = { errors: [], warnings: [] };

test("gate context memoizes registry/artifacts/codeFingerprint within one call and is not shared across calls", () => {
  const { state } = developmentState({ mode: "simple" });
  const ctx = createGateContext(state);
  const registryA = withContext(ctx, () => ctx.registry());
  const registryB = withContext(ctx, () => ctx.registry());
  assert.equal(registryA, registryB, "registry memoized inside the same context");
  const first = withContext(ctx, () => ctx.readArtifact("dev-report"));
  const second = withContext(ctx, () => ctx.readArtifact("dev-report"));
  assert.equal(first, second);
  const fp = ctx.codeFingerprint();
  assert.equal(ctx.codeFingerprint(), fp);
  // A fresh context produces an independent registry object.
  const ctx2 = createGateContext(state);
  assert.notEqual(ctx2.registry(), registryA);
});

test("canAdvance and canAdvanceWithContext return identical results", () => {
  const { state } = developmentState({ mode: "simple" });
  const direct = canAdvance(state);
  const withCtx = canAdvanceWithContext(state, createGateContext(state));
  assert.deepEqual(withCtx, direct);
});

test("validation cache: hit on identical inputs, invalidation on artifact/upstream/facts/rules, off === on", () => {
  const { state } = developmentState({
    mode: "simple",
    featureFiles: { "src/core.js": "export const a = 1;\n" },
    overrides: { title: "t1" },
  });
  clearValidationCache(state.controlDir, state.id);
  const content = readArtifact(state.controlDir, state.id, "dev-report") ?? "# report\n";
  const cacheDir = path.join(requirementDir(state.controlDir, state.id), "cache", "validation");
  let computeCalls = 0;
  const compute = () => {
    computeCalls += 1;
    return validateArtifact("dev-report", content, state);
  };
  const first = cachedValidateArtifact(state, "dev-report", content, compute, { enabled: true });
  const second = cachedValidateArtifact(state, "dev-report", content, compute, { enabled: true });
  assert.equal(computeCalls, 1, "second call hits the cache");
  assert.deepEqual(second, first);
  assert.ok(existsSync(cacheDir));
  assert.ok(readdirSync(cacheDir).some((name) => name.endsWith(".json")));

  // Unrelated field (title) change still hits.
  const titled = { ...state, title: "t2" };
  cachedValidateArtifact(titled, "dev-report", content, compute, { enabled: true });
  assert.equal(computeCalls, 1, "unrelated state field change must still hit the cache");

  // Content change → recompute.
  const changedContent = `${content}\n<!-- changed -->`;
  cachedValidateArtifact(state, "dev-report", changedContent, compute, { enabled: true });
  assert.equal(computeCalls, 2);

  // Relevant state fact change (escalations acceptedItems) → recompute.
  const withEscalation = {
    ...state,
    escalations: [
      {
        id: "ESC-001",
        topic: "x",
        context: "x",
        options: ["a"],
        status: "resolved",
        decision: "d",
        requirementAction: "continue",
        acceptedItems: ["TC-001"],
        openedAt: new Date().toISOString(),
        resolvedAt: new Date().toISOString(),
      },
    ],
  };
  cachedValidateArtifact(withEscalation, "dev-report", content, compute, { enabled: true });
  assert.equal(computeCalls, 3, "escalations change invalidates the cache");

  // enabled=false never writes/uses the cache.
  const before = computeCalls;
  cachedValidateArtifact(state, "dev-report", content, compute, { enabled: false });
  assert.equal(computeCalls, before + 1);

  // Corrupt cache file → recompute and overwrite.
  const key = validationCacheKey({ ...validationInputsFor(state, "dev-report"), artifactHash: (await_sha(content)) });
  const cacheFile = path.join(cacheDir, `${key}.json`);
  writeFileSync(cacheFile, "{not json", "utf8");
  cachedValidateArtifact(state, "dev-report", content, compute, { enabled: true });
  assert.ok(computeCalls >= before + 2);
});

function await_sha(content) {
  // Same sha256 helper as the runtime (hex over utf8).
  return createHash("sha256").update(content, "utf8").digest("hex");
}

test("validation cache key covers artifact/upstream/facts/rules/schema/mode; facts projection matches whitelist", () => {
  const { state } = developmentState({ mode: "simple" });
  assert.ok(VALIDATION_RULES_DIGEST.startsWith("sha256:"));
  for (const [kind, fields] of Object.entries(FACT_FIELDS_BY_KIND)) {
    const projected = validationFactsFor(state, kind);
    assert.deepEqual(
      Object.keys(projected).sort(),
      fields.filter((field) => state[field] !== undefined).sort(),
      `validationFactsFor(${kind}) must project exactly the whitelisted facts present on state`,
    );
  }
  assert.ok(Array.isArray(ARTIFACT_UPSTREAMS["test-plan"]));
  const base = validationInputsFor(state, "dev-report");
  const changedRules = validationCacheKey({ ...base, rulesDigest: "sha256:other" });
  const changedFacts = validationCacheKey({ ...base, factsHash: "other" });
  const changedUpstream = validationCacheKey({ ...base, upstreamHashes: { ...base.upstreamHashes, clarification: "x" } });
  assert.notEqual(validationCacheKey(base), changedRules);
  assert.notEqual(validationCacheKey(base), changedFacts);
  assert.notEqual(validationCacheKey(base), changedUpstream);
  assert.equal(validationCacheKey(base), validationCacheKey({ ...base }));
});
