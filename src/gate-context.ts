/**
 * TODO 27 / OPT-09: single-call memo context for gate evaluation.
 *
 * One `canAdvance` run builds each design registry / reads each artifact / computes the code
 * fingerprint / validates each artifact at most once. The memo is process-local and never shared
 * across calls (no stale state across independent evaluations).
 */
import type { ArtifactKind, RequirementState } from "./types.js";
import type { ValidationResult } from "./validation.js";
import type { DesignRegistry } from "./design-registry.js";
import { buildDesignRegistry } from "./design-registry.js";
import { artifactFile } from "./requirement-paths.js";
import { readText } from "./util.js";
import { existsSync } from "node:fs";
import { codeFingerprint, isWorkingTreeClean } from "./git.js";
import { reviewScopeForState, type ReviewScope, type ReviewScopeStage } from "./review-scope.js";
import { readEvidenceLog } from "./archive.js";
import { sectionModeForState, withSectionMode } from "./section-matcher.js";
import { executionMode } from "./util.js";
import { ARTIFACT_FILE } from "./constants.js";
import { validateArtifactCached } from "./validation-cache.js";
import {
  currentGateContext,
  runWithGateContext,
  type ActiveGateContext,
} from "./gate-context-holder.js";

export interface GateContext extends ActiveGateContext {
  memo<T>(key: string, compute: () => T): T;
  readArtifact(kind: ArtifactKind): string | undefined;
  validation(kind: ArtifactKind, content: string): ValidationResult;
  registry(): DesignRegistry;
  artifactHashes(): Record<string, string>;
  codeFingerprint(): string;
  reviewScope(stage: ReviewScopeStage): ReviewScope;
  evidenceLog(id: string): string | undefined;
  isGitClean(): boolean | undefined;
}

function buildRegistry(state: RequirementState): DesignRegistry {
  const mode = executionMode(state);
  const sectionMode = sectionModeForState(state);
  const build = () =>
    mode === "simple"
      ? buildDesignRegistry({
          mode,
          sectionMode,
          simpleDesignMarkdown: readArtifactRaw(state, "simple-design") ?? "",
        })
      : buildDesignRegistry({
          mode,
          sectionMode,
          clarificationMarkdown: readArtifactRaw(state, "clarification") ?? "",
          p1Markdown: readArtifactRaw(state, "design-p1") ?? "",
          p2Markdown: readArtifactRaw(state, "design-p2") ?? "",
        });
  return withSectionMode(sectionMode, build);
}

function readArtifactRaw(state: RequirementState, kind: ArtifactKind): string | undefined {
  const file = artifactFile(state.controlDir, state.id, kind);
  if (!existsSync(file)) return undefined;
  return readText(file);
}

export function createGateContext(
  state: RequirementState,
  options: { cache?: boolean; cacheDir?: string } = {},
): GateContext {
  const memoStore = new Map<string, unknown>();
  const artifacts = new Map<ArtifactKind, string | undefined>();
  const validationStore = new Map<string, ValidationResult>();
  const memo = <T>(key: string, compute: () => T): T => {
    if (memoStore.has(key)) return memoStore.get(key) as T;
    const value = compute();
    memoStore.set(key, value);
    return value;
  };
  const ctx: GateContext = {
    memo,
    readArtifact(kind) {
      if (artifacts.has(kind)) return artifacts.get(kind);
      const content = readArtifactRaw(state, kind);
      artifacts.set(kind, content);
      return content;
    },
    validation(kind, content) {
      const key = `${kind}:${content.length}:${content.slice(0, 64)}:${content.slice(-64)}`;
      const existing = validationStore.get(key);
      if (existing) return existing;
      const result = memo(`validation:${key}`, () =>
        validateArtifactCached(state, kind, content, options.cacheDir ? { enabled: options.cache === true, cacheDir: options.cacheDir } : { enabled: options.cache === true }),
      );
      validationStore.set(key, result);
      return result;
    },
    registry() {
      return memo("registry", () => buildRegistry(state));
    },
    artifactHashes() {
      return memo("artifactHashes", () => {
        const out: Record<string, string> = {};
        for (const kind of Object.keys(ARTIFACT_FILE) as ArtifactKind[]) {
          const content = ctx.readArtifact(kind);
          if (content !== undefined) out[kind] = content;
        }
        return out;
      });
    },
    codeFingerprint() {
      return memo("codeFingerprint", () => codeFingerprint(state.codeDir, state.baseCommit));
    },
    reviewScope(stage) {
      return memo(`reviewScope:${stage}`, () => reviewScopeForState(state, stage));
    },
    evidenceLog(id) {
      return memo(`evidenceLog:${id}`, () => {
        const ev = state.evidence.find((item) => item.id === id);
        if (!ev) return undefined;
        try {
          return readEvidenceLog(ev.logPath);
        } catch {
          return undefined;
        }
      });
    },
    isGitClean() {
      return memo("isGitClean", () => isWorkingTreeClean(state.codeDir));
    },
  };
  return ctx;
}

/** Run a gate body with `ctx` active (nested reconciles/smoke share the same memo). */
export function withContext<T>(ctx: GateContext, fn: () => T): T {
  return runWithGateContext(ctx, fn);
}

export function activeGateContext(): ActiveGateContext | undefined {
  return currentGateContext();
}
