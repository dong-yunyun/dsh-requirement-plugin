export const PENDING_PRESET_LIMIT = 100;
export const PENDING_PRESET_TTL_MS = 10 * 60 * 1000;
export function createPendingPresetCache(options = {}) {
    const limit = Math.max(1, Math.floor(Number(options.limit) || PENDING_PRESET_LIMIT));
    const ttlMs = Math.max(0, Number(options.ttlMs ?? PENDING_PRESET_TTL_MS));
    const now = options.now ?? (()=>Date.now());
    const entries = new Map();
    const prune = ()=>{
        if (ttlMs <= 0) return;
        const cutoff = now() - ttlMs;
        for (const [id, entry] of entries){
            if (entry.at <= cutoff) entries.delete(id);
        }
    };
    return {
        set (id, preset) {
            prune();
            entries.delete(id);
            while(entries.size >= limit){
                const oldest = entries.keys().next().value;
                if (oldest === undefined) break;
                entries.delete(oldest);
            }
            entries.set(id, {
                preset,
                at: now()
            });
        },
        get (id) {
            prune();
            return entries.get(id)?.preset;
        },
        delete (id) {
            entries.delete(id);
        },
        clear () {
            entries.clear();
        },
        size () {
            prune();
            return entries.size;
        }
    };
}
