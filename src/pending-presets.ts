/**
 * Bounded cache of preset selections that arrived before their Agent existed.
 *
 * A blank session can switch to a requirement preset before `agent/created` publishes the Agent;
 * the host keeps that selection until the Agent shows up. The cache is bounded by entry count and
 * a TTL so a session that never produces an Agent cannot leak memory forever, and entries are
 * explicitly deleted when the matching Agent mounts or is disposed.
 */
export interface PendingPresetCacheOptions {
  /** Maximum entries retained; oldest entries are evicted first. */
  limit?: number;
  /** Entry lifetime in milliseconds; expired entries are pruned lazily. */
  ttlMs?: number;
  /** Clock seam for tests. */
  now?: () => number;
}

export interface PendingPresetCache {
  set(id: string, preset: string): void;
  get(id: string): string | undefined;
  delete(id: string): void;
  clear(): void;
  size(): number;
}

export const PENDING_PRESET_LIMIT = 100;
export const PENDING_PRESET_TTL_MS = 10 * 60 * 1000;

interface Entry {
  preset: string;
  at: number;
}

export function createPendingPresetCache(options: PendingPresetCacheOptions = {}): PendingPresetCache {
  const limit = Math.max(1, Math.floor(Number(options.limit) || PENDING_PRESET_LIMIT));
  const ttlMs = Math.max(0, Number(options.ttlMs ?? PENDING_PRESET_TTL_MS));
  const now = options.now ?? (() => Date.now());
  const entries = new Map<string, Entry>();

  const prune = (): void => {
    if (ttlMs <= 0) return;
    const cutoff = now() - ttlMs;
    for (const [id, entry] of entries) {
      if (entry.at <= cutoff) entries.delete(id);
    }
  };

  return {
    set(id: string, preset: string): void {
      prune();
      // Re-insert so the entry becomes the most recent for eviction order.
      entries.delete(id);
      while (entries.size >= limit) {
        const oldest = entries.keys().next().value as string | undefined;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
      entries.set(id, { preset, at: now() });
    },
    get(id: string): string | undefined {
      prune();
      return entries.get(id)?.preset;
    },
    delete(id: string): void {
      entries.delete(id);
    },
    clear(): void {
      entries.clear();
    },
    size(): number {
      prune();
      return entries.size;
    },
  };
}
