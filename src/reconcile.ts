/**
 * Design <-> implementation reconciliation.
 *
 * The design artifacts declare the files and contract items that must be delivered. This module
 * extracts that declaration from the shared design-entry registry and checks every declared file
 * against the code directory: a missing/empty file blocks the gate unless a resolved human
 * escalation explicitly accepted `file:<path>` (or the design was changed through the CR flow).
 * Interface elements (UI-NNN) and interface entries are covered by the registry-driven test-plan
 * gates; their implementation files are the declared files checked here.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import type { RequirementState, Stage } from "./types.js";
import { buildDesignRegistry, type DesignRegistry } from "./design-registry.js";
import { readArtifact } from "./store.js";
import { executionMode } from "./util.js";
import { escalationAcceptsKey } from "./escalation-match.js";
import { issue, type ValidationIssue } from "./issues.js";
import { PathError, resolveInside } from "./paths.js";

/** Stages whose gate reconciles the design declaration against the code directory. */
export const RECONCILE_STAGES: Stage[] = [
  "development",
  "code_review",
  "test_design",
  "test_code_review",
  "testing",
  "ga_analysis",
];

/** Build the registry of the requirement's execution mode from the artifacts currently on disk. */
export function designRegistryForState(state: RequirementState): DesignRegistry {
  const mode = executionMode(state);
  if (mode === "simple") {
    return buildDesignRegistry({
      mode,
      simpleDesignMarkdown: readArtifact(state.controlDir, state.id, "simple-design") ?? "",
    });
  }
  return buildDesignRegistry({
    mode,
    clarificationMarkdown: readArtifact(state.controlDir, state.id, "clarification") ?? "",
    p1Markdown: readArtifact(state.controlDir, state.id, "design-p1") ?? "",
    p2Markdown: readArtifact(state.controlDir, state.id, "design-p2") ?? "",
  });
}

function fileState(codeDir: string, relative: string): "ok" | "missing" | "empty" {
  // `resolveInside` rejects absolute paths, drive/UNC, NUL, `..` and symlink escapes.
  const full = resolveInside(codeDir, relative).absolute;
  if (!existsSync(full)) return "missing";
  try {
    const stat = statSync(full);
    if (stat.isDirectory()) return readdirSync(full).length > 0 ? "ok" : "empty";
    return stat.size > 0 ? "ok" : "empty";
  } catch {
    return "missing";
  }
}

export interface ReconciliationResult {
  blockers: string[];
  warnings: string[];
  issues?: ValidationIssue[];
}

/** Check every file the design declares against the code directory (or human-accepted omission). */
export function reconciliationBlockers(state: RequirementState): ReconciliationResult {
  const result: ReconciliationResult = { blockers: [], warnings: [] };
  if (!RECONCILE_STAGES.includes(state.stage)) return result;
  const registry = designRegistryForState(state);
  if (registry.files.length === 0) return result;
  const issues: ValidationIssue[] = [];
  const addBlocker = (
    code: Parameters<typeof issue>[0],
    params: Record<string, string>,
    location: string,
  ): void => {
    const value = issue(code, params, location);
    issues.push(value);
    result.blockers.push(value.message);
  };
  for (const entry of registry.files) {
    const location = `${entry.source}/${entry.section}`;
    let status: "ok" | "missing" | "empty";
    try {
      status = fileState(state.codeDir, entry.path);
    } catch (error) {
      if (!(error instanceof PathError)) throw error;
      addBlocker("ERR-SEC-001", { candidate: entry.path }, location);
      continue;
    }
    if (status === "ok") continue;
    const acceptText = `file:${entry.path}`;
    const accepted = (state.escalations ?? []).some(
      (escalation) => escalation.status === "resolved" && escalationAcceptsKey(escalation, acceptText),
    );
    if (accepted) {
      const value = issue(
        "ERR-DEV-023",
        { path: entry.path, status: status === "missing" ? "缺失" : "为空", acceptText },
        location,
      );
      issues.push(value);
      result.warnings.push(value.message);
      continue;
    }
    addBlocker(
      status === "missing" ? "ERR-DEV-021" : "ERR-DEV-022",
      { path: entry.path, source: entry.source, section: entry.section },
      location,
    );
  }
  if (issues.length > 0) result.issues = issues;
  return result;
}
