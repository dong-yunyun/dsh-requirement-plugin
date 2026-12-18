// TODO 43: bounded pending preset cache (capacity + TTL + delete on mount/dispose).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  createPendingPresetCache,
  PENDING_PRESET_LIMIT,
  PENDING_PRESET_TTL_MS,
} from "../lib/pending-presets.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("pending preset cache evicts the oldest entry beyond its capacity limit", () => {
  const cache = createPendingPresetCache({ limit: 2, ttlMs: 60_000, now: () => 0 });
  cache.set("s1", "requirement-lead");
  cache.set("s2", "requirement-developer");
  cache.set("s3", "requirement-tester");
  assert.equal(cache.size(), 2);
  assert.equal(cache.get("s1"), undefined, "oldest entry is evicted");
  assert.equal(cache.get("s2"), "requirement-developer");
  assert.equal(cache.get("s3"), "requirement-tester");
  // Re-setting an existing key refreshes its position and value.
  cache.set("s2", "requirement-clarifier");
  cache.set("s4", "requirement-lead");
  assert.equal(cache.get("s3"), undefined);
  assert.equal(cache.get("s2"), "requirement-clarifier");
  assert.equal(cache.size(), 2);
});

test("pending preset cache expires entries after its TTL and supports delete/clear", () => {
  let now = 0;
  const cache = createPendingPresetCache({ limit: 10, ttlMs: 100, now: () => now });
  cache.set("s1", "requirement-lead");
  now = 50;
  assert.equal(cache.get("s1"), "requirement-lead");
  now = 99;
  assert.equal(cache.size(), 1, "entry is still valid just before the TTL boundary");
  now = 100;
  assert.equal(cache.get("s1"), undefined, "entry expires at the TTL boundary");
  assert.equal(cache.size(), 0);

  cache.set("s2", "requirement-lead");
  cache.delete("s2");
  assert.equal(cache.get("s2"), undefined);
  cache.set("s3", "requirement-lead");
  cache.clear();
  assert.equal(cache.size(), 0);
});

test("defaults are bounded and the plugin wires the cache (including dispose cleanup)", () => {
  assert.ok(PENDING_PRESET_LIMIT > 0 && PENDING_PRESET_LIMIT <= 1000);
  assert.ok(PENDING_PRESET_TTL_MS > 0 && PENDING_PRESET_TTL_MS <= 60 * 60 * 1000);
  const index = readFileSync(path.join(ROOT, "index.js"), "utf8");
  assert.match(index, /createPendingPresetCache\(/);
  assert.match(index, /pendingPresetLimit/);
  assert.match(index, /pendingPresetTtlMs/);
  assert.match(index, /agent\/disposed[\s\S]{0,160}pendingPresets\.delete/);
});
