/**
 * TODO 27 / OPT-09: process-local holder for the single-call gate memo context.
 *
 * Kept in its own tiny module so `reconcile.ts`/`smoke.ts` can read the active context without
 * importing the full gate context (no import cycle).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { ArtifactKind } from "./types.js";
import type { DesignRegistry } from "./design-registry.js";

export interface ActiveGateContext {
  registry(): DesignRegistry;
  readArtifact(kind: ArtifactKind): string | undefined;
  codeFingerprint(): string;
}

const storage = new AsyncLocalStorage<ActiveGateContext>();

export function currentGateContext(): ActiveGateContext | undefined {
  return storage.getStore();
}

export function runWithGateContext<T>(context: ActiveGateContext, fn: () => T): T {
  return storage.run(context, fn);
}
