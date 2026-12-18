/**
 * State schema migration chain + normalization (OPT-05).
 *
 * `CURRENT_SCHEMA_VERSION` stays 1 when the framework is introduced; it only bumps when a real
 * breaking schema change lands. Migrations are applied in order, are deterministic/idempotent,
 * and never write to disk (`loadState` is read-only; `saveState` performs the one-time backup of
 * the legacy file before writing).
 */
import type { RequirementState } from "./types.js";
import { SCHEMA_VERSION } from "./constants.js";
import { StoreError } from "./store-errors.js";
import { syncBlockedOn } from "./blocked-on.js";
import { LEGACY_WORKFLOW_VERSION } from "./workflow-version.js";
import { normalizeHistoryState } from "./history.js";
import { normalizeQuestions } from "./question-model.js";

export const CURRENT_SCHEMA_VERSION = SCHEMA_VERSION;

export interface StateMigration {
  id: string;
  from: number;
  to: number;
  describe: string;
  migrate(raw: Record<string, unknown>): Record<string, unknown>;
}

/** Production migration chain. Empty while the schema is still v1. */
export const STATE_MIGRATIONS: StateMigration[] = [];

export interface MigrateResult {
  state: RequirementState;
  from: number;
  applied: string[];
  migrated: boolean;
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function schemaVersionOf(raw: Record<string, unknown>): number {
  const value = raw.schemaVersion;
  return typeof value === "number" && Number.isFinite(value) ? value : 1;
}

/**
 * Fill the default arrays/objects of a state without changing any field meaning.
 *
 * Legacy states without `workflowVersion` map to 1 (legacy); `blockedOn` is derived from the
 * current sources (open questions/escalations/scope) rather than an independent stored value.
 */
export function normalizeState(raw: Record<string, unknown>): RequirementState {
  const state = { ...raw } as unknown as RequirementState;
  if (typeof state.schemaVersion !== "number") state.schemaVersion = 1;
  if (state.workflowVersion !== 2 && state.workflowVersion !== 1) {
    state.workflowVersion = LEGACY_WORKFLOW_VERSION;
  }
  // TODO 91: absent changeFingerprintMode keeps the legacy whole-repository fingerprint rule.
  if (state.changeFingerprintMode !== "slots" && state.changeFingerprintMode !== "legacy") {
    state.changeFingerprintMode = undefined;
  }
  state.questions = asArray(state.questions);
  state.reviews = asArray(state.reviews);
  state.defects = asArray(state.defects);
  state.evidence = asArray(state.evidence);
  state.changes = asArray(state.changes);
  state.escalations = asArray(state.escalations);
  state.history = asArray(state.history);
  state.confirmations = asArray(state.confirmations);
  state.clarificationPackets = asArray(state.clarificationPackets);
  state.gaAnalysisAttempts = asArray(state.gaAnalysisAttempts);
  const scope = asObject(state.scope) ?? {};
  state.scope = {
    frozen: scope.frozen === true,
    baselineRequirementIds: asArray<string>(scope.baselineRequirementIds),
    ...scope,
  } as RequirementState["scope"];
  const feasibility = asObject(state.feasibility) ?? {};
  state.feasibility = {
    conditions: asArray<string>(feasibility.conditions),
    confirmedByReviewer: feasibility.confirmedByReviewer === true,
    ...feasibility,
  } as RequirementState["feasibility"];
  const config = asObject(state.config) ?? {};
  state.config = {
    commands: asObject(config.commands) ?? {},
    autoDetected: config.autoDetected === true,
    ...config,
  } as RequirementState["config"];
  const gaAnalysis = asObject(state.gaAnalysis) ?? {};
  state.gaAnalysis = {
    status: "pending",
    itemIds: [],
    attempts: 0,
    ...gaAnalysis,
  } as RequirementState["gaAnalysis"];
  const autoDrive = asObject(state.autoDrive) ?? {};
  state.autoDrive = {
    enabled: false,
    paused: false,
    continuations: 0,
    noProgressCount: 0,
    lastRevision: 0,
    lastStage: "",
    stageContinuations: 0,
    stage: "",
    pauseReason: "",
    ...autoDrive,
  } as RequirementState["autoDrive"];
  normalizeHistoryState(state);
  normalizeQuestions(state);
  syncBlockedOn(state);
  return state;
}

/**
 * Apply the migration chain from the raw state's schemaVersion up to the latest applicable
 * migration, then normalize defaults. Read-only and idempotent.
 */
export function migrateState(
  raw: unknown,
  options: { migrations?: StateMigration[] } = {},
): MigrateResult {
  const input = asObject(raw);
  if (!input) {
    throw new StoreError("ERR-STORE-002", "需求状态文件损坏：不是 JSON 对象");
  }
  const migrations = options.migrations ?? STATE_MIGRATIONS;
  const from = schemaVersionOf(input);
  // The supported ceiling is the production schema version, or the highest target of an injected
  // test migration chain (tests inject e.g. 1→2 while the production constant stays 1).
  const ceiling = migrations.reduce(
    (max, migration) => Math.max(max, migration.to),
    CURRENT_SCHEMA_VERSION,
  );
  if (from > ceiling) {
    throw new StoreError(
      "ERR-STORE-002",
      `状态由更新版本的插件写入（schemaVersion=${from}，当前支持 ${ceiling}），无法读取。`,
    );
  }
  let current: Record<string, unknown> = { ...input };
  let version = from;
  const applied: string[] = [];
  for (;;) {
    const next = migrations.find((migration) => migration.from === version && migration.to === version + 1);
    if (!next) break;
    let migrated: Record<string, unknown>;
    try {
      migrated = next.migrate({ ...current });
    } catch (error) {
      throw new StoreError(
        "ERR-STORE-002",
        `状态迁移失败（${next.id}: v${next.from}→v${next.to}）：${(error as Error).message}`,
      );
    }
    const migratedObject = asObject(migrated);
    if (!migratedObject) {
      throw new StoreError("ERR-STORE-002", `状态迁移 ${next.id} 未返回对象`);
    }
    current = { ...migratedObject, schemaVersion: next.to };
    version = next.to;
    applied.push(next.id);
  }
  if (applied.length === 0) current.schemaVersion = from;
  const state = normalizeState(current);
  return {
    state,
    from,
    applied,
    migrated: applied.length > 0,
  };
}
