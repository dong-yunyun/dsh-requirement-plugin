/**
 * TODO 86 / M5: verification command before/after fingerprints and workspace mutation detection.
 *
 * Every configured command captures HEAD/branch/worktree/fingerprint before and after it runs.
 * Product/test source changes during a command make the evidence unstable (must be reviewed or
 * re-run); generated outputs and snapshot updates are classified separately, never lumped in.
 */
import type { RequirementState } from "./types.js";
import {
  codeFingerprint,
  currentBranch,
  git,
  head,
  isGitRepo,
  isWorkingTreeClean,
} from "./git.js";
import { classifyChangePath, type ChangeClassOptions } from "./change-class.js";
import { stateChangeClassOptions } from "./slot-matrix.js";
import { evidenceBlocker, type EvidenceBlocker } from "./evidence-model.js";
import type { Evidence } from "./types.js";

export type MutationClass = "generated" | "snapshot" | "source" | "mixed";

export interface RunStateSnapshot {
  fingerprint: string;
  head: string;
  branch: string;
  dirty: boolean;
  /** Working-tree changed paths at capture time (best effort). */
  changed: string[];
}

export interface WorkspaceMutation {
  files: string[];
  source: string[];
  snapshot: string[];
  generated: string[];
  sourceChanged: boolean;
  snapshotChanged: boolean;
  generatedChanged: boolean;
  classification: MutationClass | "none";
  headChanged: boolean;
  branchChanged: boolean;
}

export interface CommandIntegrity {
  before: RunStateSnapshot;
  after: RunStateSnapshot;
  mutation: WorkspaceMutation;
  stable: boolean;
}

/** Snapshot-file patterns (centralised; `snapshotPaths` can extend them via change classes). */
export const SNAPSHOT_FILE_PATTERNS: RegExp[] = [
  /\.snap$/i,
  /(^|\/)__snapshots__\//,
  /(^|\/)snapshots\//,
  /(^|\/)fixtures\/[^/]*\/expected[^/]*$/i,
];

export function isSnapshotFile(file: string): boolean {
  const normalized = file.replace(/\\/g, "/");
  return SNAPSHOT_FILE_PATTERNS.some((pattern) => pattern.test(normalized));
}

function changedSet(cwd: string): string[] {
  if (!isGitRepo(cwd)) return [];
  try {
    const raw = git(
      cwd,
      ["status", "--porcelain", "-z", "--untracked-files=all"],
      true,
    ).stdout;
    const entries = raw.split("\0").filter(Boolean);
    const files: string[] = [];
    for (const entry of entries) {
      // Porcelain -z entries are `XY path`; rename entries consume an extra original-path token.
      const path = entry.slice(3);
      if (path) files.push(path.replace(/\\/g, "/"));
    }
    return [...new Set(files)].sort();
  } catch {
    return [];
  }
}

/** Capture the current run state (fingerprint, HEAD, branch, dirty flag, changed paths). */
export function captureRunState(
  state: Pick<RequirementState, "codeDir" | "baseCommit">,
  baseOverride?: string,
): RunStateSnapshot {
  const base = baseOverride ?? state.baseCommit;
  let fingerprint = "";
  try {
    fingerprint = codeFingerprint(state.codeDir, base);
  } catch {
    fingerprint = "";
  }
  let headValue = "";
  let branch = "";
  try {
    if (isGitRepo(state.codeDir)) {
      headValue = head(state.codeDir);
      branch = currentBranch(state.codeDir);
    }
  } catch {
    // git unavailable -> leave blank
  }
  let dirty = false;
  try {
    dirty = isGitRepo(state.codeDir) ? !isWorkingTreeClean(state.codeDir) : false;
  } catch {
    dirty = false;
  }
  return { fingerprint, head: headValue, branch, dirty, changed: changedSet(state.codeDir) };
}

function unchanged(entry: string): boolean {
  return /^(tests\/evidence|\.requirements|coverage|test-results)\//.test(entry);
}

/** Classify the files that changed between two snapshots. */
export function classifyWorkspaceMutation(
  before: RunStateSnapshot,
  after: RunStateSnapshot,
  options: ChangeClassOptions = {},
): WorkspaceMutation {
  const beforeSet = new Set(before.changed);
  const afterSet = new Set(after.changed);
  const changed = [...new Set([...before.changed, ...after.changed])]
    .filter((file) => beforeSet.has(file) !== afterSet.has(file) || !unchanged(file))
    .sort();
  const source: string[] = [];
  const snapshot: string[] = [];
  const generated: string[] = [];
  for (const file of changed) {
    if (isSnapshotFile(file)) {
      snapshot.push(file);
      continue;
    }
    const changeClass = classifyChangePath(file, options).changeClass;
    if (changeClass === "behavior" || changeClass === "test") source.push(file);
    else generated.push(file);
  }
  const sourceChanged = source.length > 0;
  const snapshotChanged = snapshot.length > 0;
  const generatedChanged = generated.length > 0;
  const present = [sourceChanged, snapshotChanged, generatedChanged].filter(Boolean).length;
  const classification: WorkspaceMutation["classification"] =
    present === 0
      ? "none"
      : present > 1
        ? "mixed"
        : sourceChanged
          ? "source"
          : snapshotChanged
            ? "snapshot"
            : "generated";
  return {
    files: changed,
    source,
    snapshot,
    generated,
    sourceChanged,
    snapshotChanged,
    generatedChanged,
    classification,
    headChanged: before.head !== after.head,
    branchChanged: before.branch !== after.branch,
  };
}

/** Capture before/after around one command and derive stability. */
export function buildCommandIntegrity(
  state: Pick<RequirementState, "codeDir" | "baseCommit" | "changeClasses" | "changeFingerprintMode">,
  before: RunStateSnapshot,
  after: RunStateSnapshot,
): CommandIntegrity {
  const options = stateChangeClassOptions(state as RequirementState) as ChangeClassOptions;
  const mutation = classifyWorkspaceMutation(before, after, options);
  const stable =
    before.fingerprint === after.fingerprint &&
    mutation.headChanged === false &&
    mutation.branchChanged === false;
  return { before, after, mutation, stable };
}

/**
 * Gate blocker when an evidence record is not stable: the command changed source/snapshots or
 * HEAD/branch while running, so it cannot be treated as valid for the current code. Legacy
 * records without before/after fields are accepted (old evidence compatibility).
 */
export function evidenceRunIntegrityBlocker(ev: Evidence): EvidenceBlocker | undefined {
  if (ev.stable === undefined && ev.beforeFingerprint === undefined && ev.afterFingerprint === undefined) {
    return undefined;
  }
  const mutation = ev.workspaceMutation;
  const sourceChanged = mutation?.sourceChanged === true;
  const snapshotChanged = mutation?.snapshotChanged === true;
  const fingerprintChanged =
    ev.beforeFingerprint !== undefined &&
    ev.afterFingerprint !== undefined &&
    ev.beforeFingerprint !== ev.afterFingerprint;
  if (ev.stable === false || fingerprintChanged || sourceChanged || snapshotChanged) {
    const files = [
      ...(mutation?.source ?? []),
      ...(mutation?.snapshot ?? []),
    ];
    return evidenceBlocker(
      "ERR-EVID-050",
      `证据 ${ev.id} 对应命令执行期间源码/快照发生变化${files.length ? `（${files.slice(0, 8).join("、")}）` : ""}，不能作为当前有效证据；请提交/回滚后重新运行。`,
    );
  }
  const headChanged =
    ev.beforeHead !== undefined && ev.afterHead !== undefined && ev.beforeHead !== ev.afterHead;
  if (headChanged || mutation?.headChanged === true || mutation?.branchChanged === true) {
    return evidenceBlocker(
      "ERR-EVID-051",
      `证据 ${ev.id} 对应命令执行期间 HEAD/分支发生变化（命令自行提交或切分支），需重新运行并人工复核。`,
    );
  }
  return undefined;
}

/** Integrity blockers for current (latest-per-kind) non-baseline evidence records. */
export function unstableEvidenceBlockers(state: RequirementState): EvidenceBlocker[] {
  const latestByKind = new Map<string, Evidence>();
  for (const ev of state.evidence) {
    if (ev.baseline) continue;
    latestByKind.set(ev.kind, ev);
  }
  const blockers: EvidenceBlocker[] = [];
  for (const ev of latestByKind.values()) {
    const blocker = evidenceRunIntegrityBlocker(ev);
    if (blocker) blockers.push(blocker);
  }
  return blockers;
}
