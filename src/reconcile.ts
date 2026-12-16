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
import path from "node:path";
import type { RequirementState, Stage } from "./types.js";
import { buildDesignRegistry, type DesignRegistry } from "./design-registry.js";
import { readArtifact } from "./store.js";
import { executionMode } from "./util.js";
import { escalationAcceptsText } from "./validation.js";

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

function isSafeRelativePath(value: string): boolean {
  if (!value || /^[A-Za-z]:/.test(value) || value.startsWith("/") || value.startsWith("\\")) {
    return false;
  }
  return !value.split("/").includes("..");
}

function fileState(codeDir: string, relative: string): "ok" | "missing" | "empty" {
  const full = path.join(codeDir, relative);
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
}

/** Check every file the design declares against the code directory (or human-accepted omission). */
export function reconciliationBlockers(state: RequirementState): ReconciliationResult {
  const result: ReconciliationResult = { blockers: [], warnings: [] };
  if (!RECONCILE_STAGES.includes(state.stage)) return result;
  const registry = designRegistryForState(state);
  if (registry.files.length === 0) return result;
  for (const entry of registry.files) {
    if (!isSafeRelativePath(entry.path)) {
      result.blockers.push(
        `设计声明的交付文件路径非法（必须是代码目录内的相对路径）：${entry.path}（来源 ${entry.source}/${entry.section}）。`,
      );
      continue;
    }
    const status = fileState(state.codeDir, entry.path);
    if (status === "ok") continue;
    const acceptText = `file:${entry.path}`;
    const accepted = (state.escalations ?? []).some(
      (escalation) => escalation.status === "resolved" && escalationAcceptsText(escalation, acceptText),
    );
    if (accepted) {
      result.warnings.push(
        `设计声明的交付文件 ${entry.path} ${status === "missing" ? "缺失" : "为空"}，已由真人升级记录明确接受（${acceptText}）。`,
      );
      continue;
    }
    result.blockers.push(
      `设计声明的必需交付文件在代码目录${status === "missing" ? "缺失" : "为空（0 字节）"}：${entry.path}（来源 ${entry.source}/${entry.section}）。请实现并提交该文件；如确认不交付，须通过 req_escalate(action="resolve", acceptedItems=["${acceptText}"]) 由真人明确接受，或走变更流程更新设计文件清单，否则不得推进。`,
    );
  }
  return result;
}
