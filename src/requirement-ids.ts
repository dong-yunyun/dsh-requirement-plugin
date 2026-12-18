/**
 * Requirement ID allocation (J9 / TODO 70).
 *
 * IDs are allocated from requirement directory names plus a persistent sequence file
 * (`.requirements/.sequence.json`) — never from parsing `state.json` — so a corrupted state file
 * can never cause an existing ID to be reused/overwritten. Callers serialize allocation with the
 * control-directory create lock (`withFileLock(<root>/.create.lock, ...)`); `nextRequirementId`
 * and `allocateRequirementId` themselves are deterministic helpers over that locked view.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { resolveInside } from "./paths.js";
import {
  atomicWriteJson,
  listDirectories,
  readJson,
  todayStamp,
} from "./util.js";

export interface ParsedRequirementDirName {
  stamp: string;
  seq: number;
}

export function parseRequirementDirName(name: string): ParsedRequirementDirName | undefined {
  const match = /^REQ-(\d{8})-(\d{3})$/.exec(name);
  if (!match) return undefined;
  const seq = Number(match[2]);
  if (!Number.isFinite(seq)) return undefined;
  return { stamp: match[1], seq };
}

export function requirementsRootOf(controlDir: string): string {
  return path.join(path.resolve(controlDir), ".requirements");
}

export function sequenceFilePath(controlDir: string): string {
  return resolveInside(requirementsRootOf(controlDir), ".sequence.json").absolute;
}

function readSequence(controlDir: string): Record<string, number> {
  const raw = readJson<Record<string, unknown>>(sequenceFilePath(controlDir), {});
  const out: Record<string, number> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      const number = Number(value);
      if (Number.isFinite(number) && number >= 0) out[key] = Math.floor(number);
    }
  }
  return out;
}

/** Largest sequence number seen either in directory names or in the persistent sequence file. */
export function maxSequenceForPrefix(controlDir: string, prefix: string): number {
  const root = requirementsRootOf(controlDir);
  let max = 0;
  for (const name of listDirectories(root)) {
    const parsed = parseRequirementDirName(name);
    if (!parsed) continue;
    if (`REQ-${parsed.stamp}` === prefix) max = Math.max(max, parsed.seq);
  }
  const sequence = readSequence(controlDir);
  if (typeof sequence[prefix] === "number") max = Math.max(max, sequence[prefix]);
  return max;
}

/** Next free ID for today computed from directory names + persistent sequence (no state parsing). */
export function nextRequirementIdFromDirectory(controlDir: string): string {
  const prefix = `REQ-${todayStamp()}`;
  const next = maxSequenceForPrefix(controlDir, prefix) + 1;
  return `${prefix}-${String(next).padStart(3, "0")}`;
}

/**
 * Allocate today's next requirement ID and persist the sequence file (best effort: if the write
 * fails the directory names still bound the next allocation).
 *
 * Must be called while holding the create lock (`<root>/.create.lock`) so two processes cannot
 * receive the same ID.
 */
export function allocateRequirementId(controlDir: string): string {
  const prefix = `REQ-${todayStamp()}`;
  const next = maxSequenceForPrefix(controlDir, prefix) + 1;
  const id = `${prefix}-${String(next).padStart(3, "0")}`;
  const sequence = readSequence(controlDir);
  sequence[prefix] = next;
  try {
    atomicWriteJson(sequenceFilePath(controlDir), sequence);
  } catch {
    // Best effort: directory names still bound the next allocation safely.
  }
  return id;
}

export function requirementDirExists(controlDir: string, id: string): boolean {
  return existsSync(path.join(requirementsRootOf(controlDir), id));
}
