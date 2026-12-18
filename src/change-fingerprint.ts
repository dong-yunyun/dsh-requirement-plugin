/**
 * Behavior / test / doc fingerprints (TODO 91 / §2.7 + §3.6.2).
 *
 * Each class fingerprint hashes only the changes of that class in `base..HEAD` plus the current
 * working-tree content of those same paths (so untracked/modified files are covered without
 * requiring a commit). `codeFingerprint` keeps its old formula unchanged for legacy requirements
 * and audit compatibility.
 */
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readlinkSync } from "node:fs";
import path from "node:path";
import { sha256 } from "./util.js";
import {
  CHANGE_CLASS_VERSION,
  changeClassRulesDigest,
  classifyChangeSet,
  normalizeChangePath,
  type ChangeClass,
  type ChangeClassOptions,
  type ChangeClassification,
  type ChangeRecord,
} from "./change-class.js";

export interface ChangeFingerprints {
  behavior: string;
  test: string;
  doc: string;
  rulesDigest: string;
  classifierVersion: string;
  /** Classified changed files (for batching/audit; not part of the hash). */
  classification?: ChangeClassification;
}

export interface FingerprintOptions extends ChangeClassOptions {
  /** Include the classified file breakdown in the result. */
  includeClassification?: boolean;
}

function gitRaw(cwd: string, args: string[]): { code: number; stdout: string } {
  const proc = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return { code: proc.error ? 127 : (proc.status ?? 1), stdout: proc.stdout ?? "" };
}

function isIgnoredStatusPath(file: string): boolean {
  const normalized = normalizeChangePath(file);
  return (
    normalized === ".requirements" ||
    normalized.startsWith(".requirements/") ||
    normalized === ".opencode" ||
    normalized.startsWith(".opencode/") ||
    normalized === ".codegraph" ||
    normalized.startsWith(".codegraph/")
  );
}

/** Parse `git diff --name-status -z` output into change records (handles R/C triplets). */
function parseNameStatusZ(output: string): ChangeRecord[] {
  const tokens = output.split("\0").filter((token) => token.length > 0);
  const records: ChangeRecord[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const status = tokens[index];
    if (!/^[A-Z]/.test(status)) continue;
    if (status.startsWith("R") || status.startsWith("C")) {
      const oldPath = tokens[index + 1];
      const newPath = tokens[index + 2];
      index += 2;
      if (newPath) records.push({ path: newPath, status, oldPath });
    } else {
      const file = tokens[index + 1];
      index += 1;
      if (file) records.push({ path: file, status });
    }
  }
  return records;
}

/** Parse `git status --porcelain -z --untracked-files=all` output into change records. */
function parseStatusZ(output: string): ChangeRecord[] {
  const tokens = output.split("\0");
  const records: ChangeRecord[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.length < 4) continue;
    const code = token.slice(0, 2);
    const file = token.slice(3);
    if (code.includes("R") || code.includes("C")) {
      const oldPath = tokens[index + 1];
      index += 1;
      records.push({ path: file, status: code.trim(), oldPath });
      continue;
    }
    const letter = code.includes("D") ? "D" : code.includes("?") ? "A" : "M";
    records.push({ path: file, status: letter });
  }
  return records;
}

function worktreeSymlink(cwd: string, file: string): boolean {
  try {
    return lstatSync(path.join(cwd, file)).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Every changed path of the requirement: committed `base..HEAD` changes plus the current working
 * tree (dirty + untracked). Process artifacts and workflow state are excluded up front.
 */
export function collectChangeRecords(cwd: string, base?: string): ChangeRecord[] {
  const byPath = new Map<string, ChangeRecord>();
  if (base) {
    const diff = gitRaw(cwd, ["diff", "--name-status", "-z", `${base}..HEAD`, "--", "."]);
    if (diff.code === 0) {
      for (const record of parseNameStatusZ(diff.stdout)) {
        const normalized = normalizeChangePath(record.path);
        if (!normalized || isIgnoredStatusPath(normalized)) continue;
        byPath.set(normalized, { ...record, path: normalized });
      }
    }
  }
  const status = gitRaw(cwd, ["status", "--porcelain", "-z", "--untracked-files=all"]);
  if (status.code === 0) {
    for (const record of parseStatusZ(status.stdout)) {
      const normalized = normalizeChangePath(record.path);
      if (!normalized || isIgnoredStatusPath(normalized)) continue;
      const existing = byPath.get(normalized);
      if (existing?.status?.startsWith("D") && record.status !== "D") continue;
      byPath.set(normalized, {
        ...record,
        path: normalized,
        ...(record.oldPath ? { oldPath: normalizeChangePath(record.oldPath) } : {}),
      });
    }
  }
  for (const record of byPath.values()) {
    if (record.path && worktreeSymlink(cwd, record.path)) record.symlink = true;
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}

function fileContentHash(cwd: string, file: string): string {
  const full = path.join(cwd, file);
  try {
    const stat = lstatSync(full);
    if (stat.isSymbolicLink()) return sha256(`symlink:${readlinkSync(full)}`);
    if (!stat.isFile()) return "<non-file>";
    return sha256(readFileSync(full));
  } catch {
    return "<absent>";
  }
}

function chunks<T>(items: T[], size = 50): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    out.push(items.slice(index, index + size));
  }
  return out;
}

function classFingerprint(
  cwd: string,
  base: string | undefined,
  files: string[],
): string {
  if (files.length === 0) return sha256("empty");
  const diffHashes: string[] = [];
  if (base) {
    for (const batch of chunks(files)) {
      const diff = gitRaw(cwd, ["diff", "--binary", `${base}..HEAD`, "--", ...batch]);
      diffHashes.push(sha256(diff.code === 0 ? diff.stdout : ""));
    }
  }
  const contents = files.map((file) => [file, fileContentHash(cwd, file)]);
  return sha256(JSON.stringify({ base: base ?? "", files, diffHashes, contents }));
}

/** Compute the three class fingerprints for a requirement repository state. */
export function computeChangeFingerprints(
  cwd: string,
  base?: string,
  options: FingerprintOptions = {},
): ChangeFingerprints {
  const records = collectChangeRecords(cwd, base);
  const classification = classifyChangeSet(records, options);
  const result: ChangeFingerprints = {
    behavior: classFingerprint(cwd, base, classification.behavior),
    test: classFingerprint(cwd, base, classification.test),
    doc: classFingerprint(cwd, base, classification.doc),
    rulesDigest: changeClassRulesDigest(),
    classifierVersion: CHANGE_CLASS_VERSION,
  };
  if (options.includeClassification) result.classification = classification;
  return result;
}

/** Classified changed files by class (for facts / audit / review material). */
export function changedFilesByClass(
  cwd: string,
  base?: string,
  options: ChangeClassOptions = {},
): ChangeClassification {
  return classifyChangeSet(collectChangeRecords(cwd, base), options);
}

export function changedPathsOfClass(
  cwd: string,
  base: string | undefined,
  cls: ChangeClass,
  options: ChangeClassOptions = {},
): string[] {
  const classification = changedFilesByClass(cwd, base, options);
  if (cls === "behavior") return classification.behavior;
  if (cls === "test") return classification.test;
  if (cls === "doc") return classification.doc;
  return classification.artifact;
}

/** Whether a file exists in the working tree (used by integration helpers). */
export function changeFileExists(cwd: string, file: string): boolean {
  return existsSync(path.join(cwd, file));
}
