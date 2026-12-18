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
import { sectionModeForState, withSectionMode } from "./section-matcher.js";
import { expandGlob } from "./design-paths.js";
import { currentGateContext } from "./gate-context-holder.js";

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
  // TODO 27 / OPT-09: reuse the single-call gate memo when a gate context is active.
  const active = currentGateContext();
  if (active) return active.registry();
  return buildRegistryForState(state);
}

/** Uncached registry build (used by the gate-context memo). */
export function buildRegistryForState(state: RequirementState): DesignRegistry {
  const mode = executionMode(state);
  const sectionMode = sectionModeForState(state);
  if (mode === "simple") {
    return buildDesignRegistry({
      mode,
      sectionMode,
      simpleDesignMarkdown: readArtifact(state.controlDir, state.id, "simple-design") ?? "",
    });
  }
  return buildDesignRegistry({
    mode,
    sectionMode,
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
  return withSectionMode(sectionModeForState(state), () =>
    reconciliationBlockersInMode(state),
  );
}

function reconciliationBlockersInMode(state: RequirementState): ReconciliationResult {
  const result: ReconciliationResult = { blockers: [], warnings: [] };
  if (!RECONCILE_STAGES.includes(state.stage)) return result;
  const registry = designRegistryForState(state);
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
  // Invalid declared paths are fail-closed (never silently dropped).
  for (const invalid of registry.invalidFiles ?? []) {
    for (const value of invalid.issues) {
      if (value.severity !== "error") continue;
      issues.push(value);
      result.blockers.push(value.message);
    }
  }
  // A design that declares a file list but yields no valid path (and did not state 不适用) must
  // not pass silently (ERR-IMPL-001).
  if (
    registry.fileListDeclared &&
    registry.files.length === 0 &&
    !registry.fileListNotApplicable
  ) {
    addBlocker(
      "ERR-IMPL-001",
      {
        detail: "设计声明了交付文件清单，但没有解析出任何合法路径，且未声明不适用（请写真实仓库相对路径，或显式写「无交付文件 / 不适用：无交付文件」）。",
      },
      "design.filelist",
    );
  }
  if (registry.files.length === 0) {
    if (issues.length > 0) result.issues = issues;
    return result;
  }
  for (const entry of registry.files) {
    const location = `${entry.source}/${entry.section}`;
    if (entry.kind === "glob") {
      const matches = expandGlob(state.codeDir, entry.path);
      if (matches.length === 0) {
        addBlocker(
          "ERR-PROTO-021",
          {
            detail: `通配 ${entry.path} 在代码目录未匹配到任何文件（rawPath: ${entry.rawPath ?? entry.path}）`,
          },
          location,
        );
      }
      continue;
    }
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
    const displayPath =
      entry.rawPath && entry.rawPath !== entry.path
        ? `${entry.path}（原始写法：${entry.rawPath}）`
        : entry.path;
    addBlocker(
      status === "missing" ? "ERR-DEV-021" : "ERR-DEV-022",
      { path: displayPath, source: entry.source, section: entry.section },
      location,
    );
  }
  if (issues.length > 0) result.issues = issues;
  return result;
}
