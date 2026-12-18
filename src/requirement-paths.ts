/**
 * Requirement directory/path helpers, all validated through the path-safety assistant
 * (`paths.ts`: ERR-SEC-001). Kept in a small module so `archive.ts`/`state-lock.ts` can use them
 * without importing the whole state store (no circular dependency).
 */
import path from "node:path";
import type { ArtifactKind } from "./types.js";
import { ARTIFACT_FILE } from "./constants.js";
import { resolveInside } from "./paths.js";
import { assertRequirementId } from "./util.js";

export function requirementsRoot(controlDir: string): string {
  return path.join(path.resolve(controlDir), ".requirements");
}

export function requirementDir(controlDir: string, id: string): string {
  assertRequirementId(id);
  return resolveInside(requirementsRoot(controlDir), id).absolute;
}

export function requirementFile(controlDir: string, id: string, file: string): string {
  return resolveInside(requirementDir(controlDir, id), file).absolute;
}

export function stateFile(controlDir: string, id: string): string {
  return requirementFile(controlDir, id, "state.json");
}

export function eventsFile(controlDir: string, id: string): string {
  return requirementFile(controlDir, id, "events.jsonl");
}

export function artifactFile(controlDir: string, id: string, kind: ArtifactKind): string {
  return requirementFile(controlDir, id, ARTIFACT_FILE[kind]);
}

export function docsArchiveDir(controlDir: string, id: string): string {
  assertRequirementId(id);
  return resolveInside(path.join(path.resolve(controlDir), "docs"), id).absolute;
}
