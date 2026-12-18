import { appendFileSync, copyFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type {
  ArtifactKind,
  Evidence,
  Finding,
  Observation,
  RequirementState,
  Stage,
} from "./types.js";
import { SCHEMA_VERSION } from "./constants.js";
import { copyDocumentAssets } from "./docsync.js";
import {
  assertRequirementId,
  atomicWrite,
  atomicWriteJson,
  ensureDir,
  listDirectories,
  nowIso,
  readText,
  sha256,
} from "./util.js";
import { withStateLock } from "./state-lock.js";
import { StoreError } from "./store-errors.js";
import { migrateState, type StateMigration } from "./migrations.js";
import { primaryBlockedOn, syncBlockedOn } from "./blocked-on.js";
import {
  allocateId,
  allocateReviewRound,
  latestActiveReview,
  normalizeHistoryState,
} from "./history.js";
import { CURRENT_WORKFLOW_VERSION } from "./workflow-version.js";
import { readEventsFull } from "./archive.js";
import { syncDefectReportState } from "./report-render.js";
import { refreshMetrics } from "./metrics.js";
import { syncLeftShiftEligibility } from "./test-design-leftshift.js";
import {
  artifactFile,
  docsArchiveDir,
  eventsFile,
  requirementDir,
  requirementFile,
  requirementsRoot,
  stateFile,
} from "./requirement-paths.js";
import { nextRequirementIdFromDirectory } from "./requirement-ids.js";
import { activeProtocolVersions } from "./protocol-registry.js";

export {
  artifactFile,
  docsArchiveDir,
  eventsFile,
  requirementDir,
  requirementFile,
  requirementsRoot,
  stateFile,
} from "./requirement-paths.js";

const locks = new Map<string, Promise<unknown>>();

export function archiveRequirementDocs(controlDir: string, id: string): string {
  const source = requirementDir(controlDir, id);
  if (!existsSync(source)) return docsArchiveDir(controlDir, id);
  const dest = docsArchiveDir(controlDir, id);
  const state = readJsonState(path.join(source, "state.json"));
  copyDocumentAssets(source, dest, {
    id,
    title: state?.title ?? "",
    stage: state?.stage,
    status: state?.status,
    type: state?.type,
  });
  return dest;
}

function readJsonState(file: string): Partial<RequirementState> | undefined {
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Partial<RequirementState>) : undefined;
  } catch {
    return undefined;
  }
}

export interface LoadStateOptions {
  migrations?: StateMigration[];
}

/**
 * Load and normalize a requirement state.
 *
 * Missing schemaVersion is treated as 1; a state written by a newer plugin fails closed with
 * `ERR-STORE-002`; incomplete legacy states get defaults via `normalizeState` (workflowVersion
 * mapped to 1/legacy, `blockedOn` derived). Loading never writes to disk.
 */
export function loadState(
  controlDir: string,
  id: string,
  options: LoadStateOptions = {},
): RequirementState {
  const file = stateFile(controlDir, id);
  if (!existsSync(file)) {
    throw new Error(`需求不存在：${id}（缺少 ${file}）`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new Error(`需求状态文件损坏：${file}`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`需求状态文件损坏：${file}`);
  }
  const result = migrateState(raw, { migrations: options.migrations });
  return result.state;
}

export interface SaveStateOptions {
  /** Optimistic concurrency check: disk revision must equal this value. */
  expectedRevision?: number;
}

/**
 * Persist a requirement state atomically.
 *
 * Before writing, if the file on disk has an older schema version than the state being written,
 * the old file is backed up once as `state.json.bak-v<old>` (idempotent). `blockedOn` is synced
 * from its derived sources as the centralized write point.
 */
export function saveState(state: RequirementState, options: SaveStateOptions = {}): void {
  const file = stateFile(state.controlDir, state.id);
  if (options.expectedRevision !== undefined && existsSync(file)) {
    const disk = readJsonState(file);
    const actual = typeof disk?.revision === "number" ? disk.revision : undefined;
    if (actual !== options.expectedRevision) {
      throw new StoreError(
        "ERR-STORE-003",
        `需求状态 revision 不一致（期望 ${options.expectedRevision}，磁盘 ${actual ?? "(未知)"}）：请重新读取状态后再写入。`,
      );
    }
  }
  if (existsSync(file)) {
    const diskRaw = readJsonState(file);
    const diskVersion =
      typeof diskRaw?.schemaVersion === "number" ? diskRaw.schemaVersion : 1;
    const targetVersion = Math.max(
      SCHEMA_VERSION,
      typeof state.schemaVersion === "number" ? state.schemaVersion : SCHEMA_VERSION,
    );
    if (diskVersion < targetVersion) {
      const backup = `${file}.bak-v${diskVersion}`;
      if (!existsSync(backup)) {
        try {
          copyFileSync(file, backup);
        } catch {
          // Backup is best-effort; the write itself must not fail because of it.
        }
      }
    }
  }
  syncBlockedOn(state);
  atomicWriteJson(file, state);
}

export interface CorruptedState {
  id: string;
  dir: string;
  error: string;
  code: "ERR-STORE-010";
}

export interface StateScan {
  states: RequirementState[];
  corrupted: CorruptedState[];
  /** Directories in `.requirements/` that are not requirement ids (ignored for ids/listing). */
  otherDirs: string[];
}

const REQUIREMENT_DIR_NAME = /^REQ-\d{8}-\d{3}$/;

/**
 * Scan all requirement directories. Corrupted states are never silently skipped: each one is
 * reported in `corrupted` with `ERR-STORE-010` while readable states are returned normally.
 */
export function scanStates(controlDir: string): StateScan {
  const root = requirementsRoot(controlDir);
  if (!existsSync(root)) return { states: [], corrupted: [], otherDirs: [] };
  const states: RequirementState[] = [];
  const corrupted: CorruptedState[] = [];
  const otherDirs: string[] = [];
  for (const name of listDirectories(root)) {
    if (!REQUIREMENT_DIR_NAME.test(name)) {
      otherDirs.push(name);
      continue;
    }
    try {
      states.push(loadState(controlDir, name));
    } catch (error) {
      corrupted.push({
        id: name,
        dir: path.join(root, name),
        error: (error as Error).message,
        code: "ERR-STORE-010",
      });
    }
  }
  states.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  corrupted.sort((a, b) => a.id.localeCompare(b.id));
  return { states, corrupted, otherDirs };
}

/** Backwards-compatible list of readable states; use `scanStates` to also surface corruption. */
export function listStates(controlDir: string): RequirementState[] {
  return scanStates(controlDir).states;
}

/** Pick the active requirement from an already-scanned state list. */
export function pickActiveRequirement(
  states: RequirementState[],
  sessionID?: string,
): RequirementState | undefined {
  const active = states.filter((state) => state.status === "active");
  if (sessionID) {
    const bySession = active.find((state) => state.leadSessionID === sessionID);
    if (bySession) return bySession;
  }
  if (active.length === 1) return active[0];
  return undefined;
}

export function findActiveRequirement(
  controlDir: string,
  sessionID?: string,
): RequirementState | undefined {
  return pickActiveRequirement(scanStates(controlDir).states, sessionID);
}

export function resolveRequirementId(
  controlDir: string,
  id?: string,
  sessionID?: string,
): string {
  if (id) {
    assertRequirementId(id);
    return id;
  }
  const scan = scanStates(controlDir);
  const state = pickActiveRequirement(scan.states, sessionID);
  if (!state) {
    const corrupted = scan.corrupted.length
      ? `存在无法读取的需求目录：${scan.corrupted.map((entry) => entry.id).join("、")}（ERR-STORE-010）；请先修复/恢复，不要重新创建同名需求。`
      : "";
    throw new Error(
      `无法确定当前需求。请显式传入 requirementId，或确保当前项目只有一条在途需求。${corrupted ? `\n${corrupted}` : ""}`,
    );
  }
  return state.id;
}

export function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  locks.set(
    key,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

export interface MutationEvent {
  actor: string;
  action: string;
  detail?: Record<string, unknown> | ((state: RequirementState) => Record<string, unknown>);
}

export interface StateDecision<T> {
  result: T;
  /** When false, nothing is saved and no revision/event is recorded (used for auto-drive skips). */
  commit?: boolean;
}

/**
 * Unified state mutation entry: holds the cross-process state lock, loads state, runs `fn`, then
 * (unless `commit === false`) bumps revision, saves, appends one event and mirrors documents.
 * Rejects nested mutations of the same requirement via the state lock's `ERR-STORE-005`.
 */
export async function withStateDecision<T>(
  controlDir: string,
  id: string,
  event: MutationEvent,
  fn: (state: RequirementState) => Promise<StateDecision<T>> | StateDecision<T>,
  options: LoadStateOptions = {},
): Promise<T> {
  assertRequirementId(id);
  return withStateLock(controlDir, id, async () => {
    const state = loadState(controlDir, id, options);
    const decision = await fn(state);
    if (decision.commit === false) return decision.result;
    state.revision += 1;
    state.updatedAt = nowIso();
    syncBlockedOn(state);
    // TODO 17/F8: refresh the auto-rendered defect-report semantic hash/version before saving.
    try {
      if (state.workflowVersion === 2) syncDefectReportState(state);
      syncLeftShiftEligibility(state);
    } catch {
      // advisory: report rendering must not block state saves
    }
    saveState(state);
    // TODO 28/OPT-10: best-effort metrics cache under .requirements/<id>/metrics.json (not in git).
    try {
      refreshMetrics(controlDir, state);
    } catch {
      // advisory cache only
    }
    const detail =
      typeof event.detail === "function" ? event.detail(state) : (event.detail ?? {});
    appendEvent(controlDir, id, {
      at: nowIso(),
      actor: event.actor,
      action: event.action,
      stage: state.stage,
      revision: state.revision,
      detail,
    });
    try {
      archiveRequirementDocs(controlDir, id);
    } catch {
      // Archiving is best-effort; the requirement state remains authoritative.
    }
    return decision.result;
  });
}

export async function withState<T>(
  controlDir: string,
  id: string,
  event: MutationEvent,
  fn: (state: RequirementState) => Promise<T> | T,
  options: LoadStateOptions = {},
): Promise<T> {
  return withStateDecision(
    controlDir,
    id,
    event,
    async (state) => ({ result: await fn(state), commit: true }),
    options,
  );
}

export function appendEvent(
  controlDir: string,
  id: string,
  event: Record<string, unknown>,
): void {
  const file = eventsFile(controlDir, id);
  ensureDir(path.dirname(file));
  appendFileSync(file, `${JSON.stringify(event)}\n`, "utf8");
}

/** Full event history (gzip archive + unarchived tail); unchanged shape for old states. */
export function readEvents(controlDir: string, id: string): Array<Record<string, unknown>> {
  return readEventsFull(controlDir, id);
}

export function createRequirementState(input: {
  controlDir: string;
  codeDir: string;
  id: string;
  title: string;
  description: string;
  type: "normal" | "hotfix";
  proposer: string;
  branch: string;
  autoDrive: boolean;
}): RequirementState {
  assertRequirementId(input.id);
  const now = nowIso();
  const dir = requirementDir(input.controlDir, input.id);
  if (existsSync(dir)) {
    throw new StoreError(
      "ERR-STORE-011",
      `需求目录已存在，拒绝覆盖：${input.id}（${dir}）`,
    );
  }
  ensureDir(dir);
  ensureDir(path.join(dir, "evidence"));
  ensureDir(path.join(dir, "reviews"));
  const state: RequirementState = {
    schemaVersion: SCHEMA_VERSION,
    workflowVersion: CURRENT_WORKFLOW_VERSION,
    escalationRefMode: "structured",
    changeFingerprintMode: "slots",
    testDesignIsolation: "enforced",
    nfrApplicabilityMode: "enforced",
    evidencePolicy: { mode: "v2", effectiveAt: nowIso() },
    designConsistencyMode: "enforced",
    testDesignAssignments: [],
    testBasisDeliveries: [],
    testPlanReopens: [],
    protocolVersions: activeProtocolVersions(),
    id: input.id,
    title: input.title,
    description: input.description,
    type: input.type,
    proposer: input.proposer,
    controlDir: input.controlDir,
    codeDir: input.codeDir,
    branch: input.branch,
    createdAt: now,
    updatedAt: now,
    revision: 0,
    stage: input.type === "hotfix" ? "development" : "clarifying",
    status: "active",
    blockedOn: null,
    questionsRevision: 0,
    artifactHistory: {},
    scope: {
      frozen: false,
      baselineRequirementIds: [],
    },
    feasibility: {
      conditions: [],
      confirmedByReviewer: false,
    },
    artifacts: {},
    questions: [],
    reviews: [],
    defects: [],
    evidence: [],
    changes: [],
    escalations: [],
    config: {
      commands: {},
      autoDetected: false,
    },
    gaAnalysis: {
      status: "pending",
      itemIds: [],
      attempts: 0,
    },
    autoDrive: {
      enabled: input.autoDrive,
      paused: false,
      continuations: 0,
      noProgressCount: 0,
      lastRevision: 0,
      lastStage: "",
      stageContinuations: 0,
      stage: "",
      pauseReason: "",
    },
    history: [
      {
        at: now,
        from: "",
        to: input.type === "hotfix" ? "development" : "clarifying",
        actor: "system",
        reason: "requirement created",
      },
    ],
  };
  normalizeHistoryState(state);
  state.blockedOn = primaryBlockedOn(state);
  atomicWrite(
    path.join(dir, "requirement.md"),
    `# ${input.title}\n\n- 需求 ID：${input.id}\n- 类型：${input.type}\n- 提出人：${input.proposer}\n- 创建时间：${now}\n- 代码目录：${input.codeDir}\n\n## 原始需求描述\n\n${input.description}\n`,
  );
  atomicWriteJson(stateFile(input.controlDir, input.id), state);
  appendEvent(input.controlDir, input.id, {
    at: now,
    actor: "system",
    action: "requirement.created",
    stage: state.stage,
    revision: 0,
    detail: {
      type: input.type,
      controlDir: input.controlDir,
      codeDir: input.codeDir,
      branch: input.branch,
      workflowVersion: state.workflowVersion,
    },
  });
  try {
    archiveRequirementDocs(input.controlDir, input.id);
  } catch {
    // Archiving is best-effort; the requirement state remains authoritative.
  }
  return state;
}

/** Next free requirement id for today, from directory names + persistent sequence only. */
export function nextRequirementId(controlDir: string): string {
  return nextRequirementIdFromDirectory(controlDir);
}

export function readArtifact(
  controlDir: string,
  id: string,
  kind: ArtifactKind,
): string | undefined {
  const file = artifactFile(controlDir, id, kind);
  if (!existsSync(file)) return undefined;
  return readText(file);
}

export function writeArtifact(
  controlDir: string,
  id: string,
  kind: ArtifactKind,
  content: string,
): { path: string; sha256: string } {
  const file = artifactFile(controlDir, id, kind);
  atomicWrite(file, content);
  return { path: file, sha256: sha256(content) };
}

export function writeGenerated(
  controlDir: string,
  id: string,
  fileName: string,
  content: string,
): string {
  // Nested relative names such as `reviews/<stage>-r<n>.md` are used by review records; the path
  // is still validated to stay inside the requirement directory (ERR-SEC-001 on escape).
  const file = requirementFile(controlDir, id, fileName);
  atomicWrite(file, content);
  return file;
}

export function nextQuestionId(state: RequirementState): string {
  return allocateId(state, "question");
}

export function nextFindingId(state: RequirementState): string {
  return allocateId(state, "finding");
}

/** Next non-blocking observation id, unique across all review cycles (OBS-NNN). */
export function nextObservationId(state: RequirementState): string {
  return allocateId(state, "observation");
}

export function nextDefectId(state: RequirementState): string {
  return allocateId(state, "defect");
}

export function nextEvidenceId(state: RequirementState): string {
  return allocateId(state, "evidence");
}

export function nextChangeId(state: RequirementState): string {
  return allocateId(state, "change");
}

export function nextEscalationId(state: RequirementState): string {
  return allocateId(state, "escalation");
}

export function nextReviewRound(state: RequirementState, stage: Stage): number {
  return allocateReviewRound(state, stage);
}

export function openFindings(state: RequirementState, stage?: Stage): Finding[] {
  return state.reviews
    .flatMap((review) => review.findings)
    .filter((finding) => (stage ? finding.stage === stage : true))
    .filter((finding) => finding.status === "open" || finding.status === "disputed");
}

/**
 * Open non-blocking review observations that must be disposed before leaving the current stage.
 *
 * `ownerStage` semantics (TODO #37 / E7): an observation may be carried forward while its owner
 * stage is still ahead (`reachableStages` lists the stages strictly after the current one). It
 * blocks as soon as the current stage is the owner stage (or the owner stage has already been
 * passed / is unreachable), and observations raised before `ownerStage` existed (missing) or
 * pointing at the current stage block immediately.
 */
export function openObservations(
  state: RequirementState,
  reachableStages: Stage[] = [],
): Observation[] {
  return state.reviews
    .flatMap((review) => review.observations ?? [])
    .filter((observation) => observation.status === "open")
    .filter((observation) => {
      const owner = observation.ownerStage;
      if (!owner || owner === state.stage) return true;
      return !reachableStages.includes(owner);
    });
}

export function latestReview(
  state: RequirementState,
  stage: Stage,
): (RequirementState["reviews"][number] | undefined) {
  return latestActiveReview(state, stage);
}

export function evidenceById(state: RequirementState, id: string): Evidence | undefined {
  return state.evidence.find((item) => item.id === id);
}

export function stageHistory(state: RequirementState, from: Stage, to: Stage, actor: string, reason: string): void {
  state.history.push({ at: nowIso(), from, to, actor, reason });
}
