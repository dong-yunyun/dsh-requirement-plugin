import { existsSync, renameSync } from "node:fs";
import path from "node:path";
import { runShellCommand } from "../shell-run.js";
import type { Defect, RequirementState, Role, Severity, Stage } from "../types.js";
import { ROLE, STAGE_META } from "../constants.js";
import {
  appendEvent,
  loadState,
  nextDefectId,
  nextEvidenceId,
  requirementFile,
  resolveRequirementId,
  withState,
} from "../store.js";
import { withStateLock } from "../state-lock.js";
import {
  atomicWrite,
  ensureDir,
  nowIso,
  safeFilePart,
  sha256,
  shortId,
  truncate,
} from "../util.js";
import {
  codeFingerprint,
  codeHead,
  createBranch,
  currentBranch,
  git,
  head,
  isGitRepo,
  isWorkingTreeClean,
} from "../git.js";
import { verifyBranchBlocker } from "../flow-gates.js";
import { assertLeadSession, assertRole, assertStage } from "./common.js";
import {
  missingRequiredCommands,
  validateVerificationCommand,
  validateVerificationCommandIssues,
  validateVerificationCommandsIssues,
} from "../config-check.js";
import { probeConfiguredCommands } from "../command-probe.js";
import type { CommandProbeResult } from "../types.js";
import { nfrEvidenceIndicatorsFor } from "../gates.js";
import { tcIdMatches } from "../test-tc-map.js";
import {
  currentDesignRevision,
  designBindingForState,
  hasDesignArtifacts,
  recordImplementationInput,
} from "../design-revisions.js";
import { parseEvidenceText } from "../evidence-adapters.js";
import {
  parseNfrMeasurementResult,
  summarizeNfrMeasurement,
} from "../nfr-measurement.js";
import {
  applicableNfrRequirements,
  defectAffectedNfrIds,
  defectNfrEvidenceBlockers,
  nfrPlanForState,
} from "../nfr-evidence.js";
import { riskDomainForCategory } from "../nfr-domains.js";
import { evidenceActorFor } from "../evidence-model.js";
import { baselineCasesFromParsed, failureSignature } from "../test-determinism.js";
import type {
  EvidenceActor,
  ExecutionSource,
  RerunCategory,
  VerifyPhase,
} from "../types.js";
import { redactSecrets } from "../redact.js";
import type { VerificationCommandName } from "../types.js";
import {
  computeChangeFingerprints,
  type ChangeFingerprints,
} from "../change-fingerprint.js";
import {
  deferredTargetExists,
  makeDeferredRecord,
  mergeDeferredDeclarations,
  syncDeferredBaseline,
  validateDeferredDeclarations,
} from "../baseline-policy.js";
import type { DeferredBaselineRecord, DeferredBaselineTarget } from "../types.js";
import { hotfixEntryBlockers } from "../hotfix.js";
import { escalationAcceptsAnyKey } from "../escalation-match.js";
import { captureRunState, buildCommandIntegrity } from "../evidence-integrity.js";
import { parseContractResultLines } from "../contract-runtime.js";
import { analyzeSmokeLog } from "../smoke.js";
import { syncEvidenceRefreshRequests } from "../external-evidence.js";
import type { Evidence } from "../types.js";
import { isWorkflowV2 } from "../workflow-version.js";
import {
  changeFingerprintMode,
  slotContextForState,
  slotDependencies,
  slotOfEvidenceKind,
  stateChangeClassOptions,
  type SlotContext,
} from "../slot-matrix.js";
import {
  batchGlobalState,
  batchOfDefect,
  closeBatchIfDone,
  closeReworkBatchIfDone,
  collectChangeBatches,
  joinableDefectBatch,
  openOrJoinBatch,
  recordBatchGlobalEvidence,
  recordDefectEvidence,
  executionPathHitText,
  type ChangeBatch,
} from "../change-batch.js";
import { effectivePolicy, type EffectivePolicy, type HostPolicyConfig, type PolicyProfile } from "../policy.js";
import {
  captureCodeSnapshot,
  deriveDefectImpact,
  loadDefectSnapshot,
  saveDefectSnapshot,
} from "../defect-impact.js";

interface CommandResult {
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
}

/**
 * Run one configured command. The host layer installs a runner that goes through the
 * Harness shell service when one is mounted, so this call honours the active sandbox
 * policy; `shell-run.js` keeps a direct-process fallback for profiles without a shell.
 */
async function runShell(
  command: string,
  cwd: string,
  timeoutMs = 20 * 60 * 1000,
): Promise<CommandResult> {
  return runShellCommand(command, cwd, timeoutMs);
}

/**
 * Slots that are safe to execute as part of the `req_dev_start` baseline without extra context.
 * Contextual/heavy slots (`targeted`, `smoke`, `nfr`) are never part of the default baseline;
 * they run only through explicit `req_verify` (or explicit command selection).
 */
export const BASELINE_COMMAND_NAMES: VerificationCommandName[] = ["build", "unit", "functional"];

export function baselineCommandNames(commands: Record<string, string>): string[] {
  return BASELINE_COMMAND_NAMES.filter(
    (name) => typeof commands[name] === "string" && commands[name].trim().length > 0,
  );
}

function appendEventForProbe(
  controlDir: string,
  id: string,
  actor: string,
  state: RequirementState,
  result: CommandProbeResult,
): void {
  appendEvent(controlDir, id, {
    at: result.at,
    actor,
    action: "command.probe",
    stage: state.stage,
    revision: state.revision,
    detail: {
      slot: result.slot ?? null,
      executable: result.command,
      resolvedPath: result.resolvedPath ?? null,
      result: result.probe,
      version: result.version ?? null,
      cached: result.cached === true,
    },
  });
}

interface VerifyRunExtra {
  /** `global` marks a non-targeted command as a global verification (functional/test do too). */
  scope?: "targeted" | "global";
  /** Test paths/names for the targeted command. */
  targets?: string[];
  defectId?: string;
  /** True when the `targeted` slot is being run (command gets targets substituted). */
  targeted?: boolean;
}

/** Safe rendering of one test target argument for a shell command. */
export function formatTarget(target: string): string {
  const value = String(target ?? "").trim();
  if (!value) throw new Error("targeted 的每个测试目标都不能为空。");
  if (/[\r\n\0]/.test(value)) {
    throw new Error(`测试目标包含非法控制字符：${JSON.stringify(value)}`);
  }
  if (value.length > 512) {
    throw new Error(`测试目标过长（>512 字符）：${JSON.stringify(value.slice(0, 40))}…`);
  }
  // A leading dash would be parsed as an option by the test runner (argument injection).
  if (value.startsWith("-")) {
    throw new Error(`测试目标不能以 - 开头（防参数注入）：${JSON.stringify(value)}`);
  }
  if (/^[A-Za-z0-9_./:@\\-]+$/.test(value)) return value;
  if (/["'%^&|<>()`$;!*?{}\[\]]/.test(value)) {
    throw new Error(
      `测试目标包含不安全的 shell 字符：${JSON.stringify(value)}。请只传测试路径/名称。`,
    );
  }
  return `"${value}"`;
}

/** Verify a synthesized targeted command again after target substitution (injection defence). */
export function assertSafeSynthesizedCommand(command: string, cwd: string): void {
  const errors = validateVerificationCommand("targeted", command, cwd);
  if (errors.length > 0) {
    throw new Error(`targeted 合成命令复检未通过：\n- ${errors.join("\n- ")}`);
  }
}

/** Substitute `{targets}` (or append targets when the command has no placeholder). */
export function applyTargets(command: string, targets: string[], cwd?: string): string {
  if (targets.length === 0) {
    throw new Error("scope=targeted 需要非空的 targets（受影响测试路径/名称）。");
  }
  // Report every unsafe target in one pass (no fail-fast), preserving the single-target messages.
  const renderedTargets: string[] = [];
  const targetErrors: string[] = [];
  for (const target of targets) {
    try {
      renderedTargets.push(formatTarget(target));
    } catch (error) {
      targetErrors.push((error as Error).message);
    }
  }
  if (targetErrors.length > 0) {
    throw new Error(
      `targeted 的测试目标存在 ${targetErrors.length} 个非法/不安全项：\n- ${targetErrors.join("\n- ")}`,
    );
  }
  const rendered = renderedTargets.join(" ");
  const synthesized = command.includes("{targets}")
    ? command.split("{targets}").join(rendered)
    : `${command} ${rendered}`;
  assertSafeSynthesizedCommand(synthesized, cwd ?? process.cwd());
  return synthesized;
}

interface CommandPlan {
  name: string;
  kind: string;
  command: string;
  targeted: boolean;
  scope?: "targeted" | "global";
  targets?: string[];
  defectId?: string;
  phase?: VerifyPhase;
  attempt?: number;
  rerunReason?: string;
  rerunCategory?: RerunCategory;
  flaky?: boolean;
  flakyCause?: "environment" | "product" | "test-script";
}

interface ExecutedCommand {
  plan: CommandPlan;
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
  logText: string;
  candidatePath: string;
  /** TODO 86/M5: before/after run state around the command. */
  integrity?: import("../evidence-integrity.js").CommandIntegrity;
  /** TODO 87/M6: parsed structured runtime contract results. */
  contractResults?: NonNullable<Evidence["contractResults"]>;
}

function buildLogText(
  plan: CommandPlan,
  cwd: string,
  baseline: boolean,
  result: CommandResult,
): string {
  return [
    `# ${plan.kind}`,
    `command: ${plan.command}`,
    `cwd: ${cwd}`,
    `scope: ${plan.scope ?? "(未标注)"}`,
    ...(plan.targeted ? [`targets: ${(plan.targets ?? []).join(" ")}`] : []),
    ...(plan.defectId ? [`defectId: ${plan.defectId}`] : []),
    ...(plan.phase ? [`phase: ${plan.phase}`] : []),
    ...(plan.attempt !== undefined ? [`attempt: ${plan.attempt}`] : []),
    ...(plan.rerunReason ? [`rerunReason: ${plan.rerunReason}`] : []),
    ...(plan.rerunCategory ? [`rerunCategory: ${plan.rerunCategory}`] : []),
    `exitCode: ${result.exitCode}`,
    `durationMs: ${result.durationMs}`,
    `baseline: ${baseline}`,
    "",
    "## stdout",
    result.stdout,
    "",
    "## stderr",
    result.stderr,
  ].join("\n");
}

/**
 * Phase 2 of the two-phase verification (long command, no state lock): execute the planned
 * commands outside the lock, writing candidate evidence logs. Identical commands (e.g. `unit` and
 * `functional` both mapped to `npm test`) are executed once and their result is shared.
 */
async function executeCommandPlans(
  controlDir: string,
  id: string,
  codeDir: string,
  plans: CommandPlan[],
  baseline: boolean,
  runState?: Pick<RequirementState, "codeDir" | "baseCommit" | "changeClasses" | "changeFingerprintMode">,
): Promise<ExecutedCommand[]> {
  const cache = new Map<string, CommandResult>();
  const integrityCache = new Map<string, ExecutedCommand["integrity"]>();
  const executed: ExecutedCommand[] = [];
  for (const plan of plans) {
    let result = cache.get(plan.command);
    if (!result) {
      // TODO 86/M5: capture before/after run state around the actual command execution.
      const before = runState ? captureRunState(runState) : undefined;
      result = await runShell(plan.command, codeDir);
      const after = runState ? captureRunState(runState) : undefined;
      if (runState && before && after) {
        integrityCache.set(plan.command, buildCommandIntegrity(runState as RequirementState, before, after));
      }
      cache.set(plan.command, result);
    }
    const integrity = integrityCache.get(plan.command);
    let logText = buildLogText(plan, codeDir, baseline, result);
    if (integrity) {
      logText += [
        "",
        `beforeFingerprint: ${integrity.before.fingerprint}`,
        `afterFingerprint: ${integrity.after.fingerprint}`,
        `beforeHead: ${integrity.before.head}`,
        `afterHead: ${integrity.after.head}`,
        `stable: ${integrity.stable}`,
        `workspaceMutation: ${integrity.mutation.classification}${integrity.mutation.files.length ? ` (${integrity.mutation.files.join(", ")})` : ""}`,
      ].join("\n");
    }
    const contractResults = parseContractResultLines(`${result.stdout}\n${result.stderr}`);
    const candidatePath = requirementFile(
      controlDir,
      id,
      `evidence/.pending-${Date.now()}-${shortId(8)}-${safeFilePart(plan.kind)}.log`,
    );
    atomicWrite(candidatePath, logText);
    executed.push({
      plan,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      stdout: result.stdout,
      stderr: result.stderr,
      logText,
      candidatePath,
      ...(integrity ? { integrity } : {}),
      ...(contractResults.length > 0 ? { contractResults } : {}),
    });
  }
  return executed;
}

/** Current behavior/test/doc fingerprints (best effort; empty strings when git is unavailable). */
function changeFingerprintsOf(state: RequirementState): ChangeFingerprints {
  try {
    return computeChangeFingerprints(
      state.codeDir,
      state.baseCommit,
      stateChangeClassOptions(state),
    );
  } catch {
    return { behavior: "", test: "", doc: "", rulesDigest: "", classifierVersion: "" };
  }
}

/**
 * Two-phase command snapshot: in `slots` mode only behavior+test matter (a doc-only change
 * during the command must not discard valid evidence); legacy requirements keep codeFingerprint.
 */
function verificationSnapshot(state: RequirementState, baseOverride?: string): string {
  if (changeFingerprintMode(state) === "slots") {
    const base = baseOverride ?? state.baseCommit;
    try {
      const fp = computeChangeFingerprints(
        state.codeDir,
        base,
        stateChangeClassOptions(state),
      );
      return sha256(JSON.stringify({ behavior: fp.behavior, test: fp.test }));
    } catch {
      return "";
    }
  }
  return baseOverride
    ? codeFingerprint(state.codeDir, baseOverride)
    : state.baseCommit
      ? codeFingerprint(state.codeDir, state.baseCommit)
      : codeFingerprint(state.codeDir);
}

interface FinalizeOptions {
  phase?: VerifyPhase;
  runBy?: EvidenceActor;
  evidenceFormat?: string;
}

/** Phase 3 (inside the lock): attach executed command results as evidence records. */
function finalizeEvidence(
  state: RequirementState,
  executed: ExecutedCommand[],
  fingerprint: string,
  baseline: boolean,
  fingerprints?: ChangeFingerprints,
  options: FinalizeOptions = {},
): Array<{ id: string; name: string; exitCode: number; command: string }> {
  const fp = fingerprints ?? changeFingerprintsOf(state);
  const results: Array<{ id: string; name: string; exitCode: number; command: string }> = [];
  const binding = designBindingForState(state);
  for (const item of executed) {
    const id = nextEvidenceId(state);
    const gitContext = gitContextOf(state);
    const finalPath = requirementFile(
      state.controlDir,
      state.id,
      `evidence/${id}-${item.plan.kind}.log`,
    );
    ensureDir(path.dirname(finalPath));
    try {
      if (existsSync(item.candidatePath)) renameSync(item.candidatePath, finalPath);
      else atomicWrite(finalPath, item.logText);
    } catch {
      atomicWrite(finalPath, item.logText);
    }
    const output = `${item.stdout}\n${item.stderr}`;
    // OPT-07 structured test output (fail-closed reliability is decided by the gates).
    const format =
      state.config.evidenceFormats?.[item.plan.kind] ??
      state.config.evidenceFormat ??
      options.evidenceFormat ??
      "auto";
    const parsed = parseEvidenceText(output, format as never);
    let parsedSummary;
    let parsedPath: string | undefined;
    if (parsed) {
      const relative = `evidence/${id}-parsed.json`;
      const target = requirementFile(state.controlDir, state.id, relative);
      const cases = parsed.cases.length > 100
        ? [...parsed.cases.slice(0, 50), ...parsed.cases.slice(-50)]
        : parsed.cases;
      const summary = { ...parsed, cases, ...(parsed.cases.length > 100 ? { truncated: true } : {}) };
      atomicWrite(target, redactSecrets(JSON.stringify(parsed, null, 2)));
      parsedSummary = summary;
      parsedPath = relative;
    }
    // H5 NFR measurement JSON (raw samples stay under evidence/, state stores summary only).
    const isNfr = item.plan.kind === "nfr" || item.plan.kind === "environment";
    const nfrPayload: Record<string, unknown> = {};
    if (isNfr && /"nfrId"\s*:/.test(output)) {
      const measurementParse = parseNfrMeasurementResult(output);
      if (measurementParse.result && measurementParse.errors.length === 0) {
        const result = measurementParse.result;
        const rawRelative = `evidence/${id}-nfr.json`;
        const rawTarget = requirementFile(state.controlDir, state.id, rawRelative);
        const rawText = redactSecrets(
          JSON.stringify(
            {
              ...result,
              ...(result.samples ? { samples: result.samples } : {}),
            },
            null,
            2,
          ),
        );
        atomicWrite(rawTarget, rawText);
        const plan = nfrPlanForState(state);
        const planRow = plan.byNfrId[result.nfrId];
        const planHash = plan.planHashByNfrId[result.nfrId];
        nfrPayload.measurement = summarizeNfrMeasurement(result, {
          ...(planHash ? { planHash } : {}),
          rawPath: rawRelative,
          rawHash: sha256(rawText),
        });
        nfrPayload.nfrIds = [result.nfrId];
        nfrPayload.scenario = result.scenario;
        nfrPayload.environmentHash = result.environmentHash;
        nfrPayload.environment = {
          os: process.platform,
          arch: process.arch,
          runtime: "node",
          runtimeVersion: process.version,
          ...(result.scriptHash ? { scriptHash: result.scriptHash } : {}),
          network: "unknown",
          summary: result.tool ?? "nfr-measurement",
        };
        const domain = planRow?.riskDomain;
        if (domain) nfrPayload.domain = domain;
      }
    }
    state.evidence.push({
      id,
      kind: item.plan.kind,
      command: item.plan.command,
      exitCode: item.exitCode,
      durationMs: item.durationMs,
      at: nowIso(),
      logPath: finalPath,
      logHash: sha256(item.logText),
      fingerprint,
      baseline,
      summary: truncate(
        redactSecrets(
          `exit=${item.exitCode} ${item.stdout.slice(-500)} ${item.stderr.slice(-500)}`,
        ),
        1200,
      ),
      purpose: (["build", "unit", "functional", "test", "lint", "nfr", "smoke", "targeted", "environment", "mutation"].includes(item.plan.kind)
        ? item.plan.kind
        : item.plan.scope === "targeted"
          ? "targeted"
          : "functional") as never,
      ...(options.phase ? { phase: options.phase } : {}),
      ...(item.plan.scope ? { scope: item.plan.scope } : {}),
      ...(item.plan.targeted ? { targets: [...new Set(item.plan.targets ?? [])] } : {}),
      ...(item.plan.defectId
        ? { defectId: item.plan.defectId, defectIds: [item.plan.defectId] }
        : {}),
      ...(options.runBy
        ? {
            runBy: options.runBy,
            execution: {
              stage: state.stage,
              commandSlot: item.plan.kind,
              source: baseline ? ("baseline" as const) : ("req_verify" as const),
              ...(options.runBy.sessionID ? { sessionID: options.runBy.sessionID } : {}),
              ...(item.plan.attempt !== undefined ? { attempt: item.plan.attempt } : {}),
              ...(item.plan.rerunReason ? { rerunReason: item.plan.rerunReason } : {}),
            },
          }
        : {}),
      ...(parsedSummary ? { parsedSummary, parsedPath } : {}),
      ...(item.plan.attempt !== undefined ? { attempt: item.plan.attempt } : {}),
      ...(item.plan.rerunReason ? { rerunReason: item.plan.rerunReason } : {}),
      ...(item.plan.rerunCategory ? { rerunCategory: item.plan.rerunCategory } : {}),
      ...(item.plan.flaky !== undefined ? { flaky: item.plan.flaky } : {}),
      ...(item.plan.flakyCause ? { flakyCause: item.plan.flakyCause } : {}),
      ...binding,
      ...nfrPayload,
      ...(gitContext.gitHead ? { gitHead: gitContext.gitHead } : {}),
      ...(gitContext.gitBranch ? { gitBranch: gitContext.gitBranch } : {}),
      ...(gitContext.dirty !== undefined ? { dirty: gitContext.dirty } : {}),
      ...(item.integrity
        ? {
            beforeFingerprint: item.integrity.before.fingerprint,
            afterFingerprint: item.integrity.after.fingerprint,
            beforeHead: item.integrity.before.head,
            afterHead: item.integrity.after.head,
            beforeDirty: item.integrity.before.dirty,
            afterDirty: item.integrity.after.dirty,
            stable: item.integrity.stable,
            workspaceMutation: item.integrity.mutation,
          }
        : {}),
      ...(item.contractResults ? { contractResults: item.contractResults } : {}),
      ...(item.plan.kind === "smoke"
        ? (() => {
            const analysis = analyzeSmokeLog(output);
            return {
              smoke: {
                ...(analysis.pageUrl ? { pageUrl: analysis.pageUrl } : {}),
                ...(analysis.htmlHash ? { htmlHash: analysis.htmlHash } : {}),
                ...(analysis.htmlBytes !== undefined ? { htmlBytes: analysis.htmlBytes } : {}),
                ...(analysis.assetsRecomputed ? { assetsRecomputed: analysis.assetsRecomputed } : {}),
                ...(analysis.assetsAsserted ? { assetsAsserted: analysis.assetsAsserted } : {}),
                ...(analysis.uiAssertions
                  ? {
                      uiAssertions: analysis.uiAssertions.map((entry) => ({
                        id: entry.id,
                        selector: entry.selector,
                        visible: entry.visible,
                        action: entry.action,
                        state: entry.state,
                        result: entry.result,
                      })),
                    }
                  : {}),
                ...(analysis.viewport ? { viewport: analysis.viewport } : {}),
                ...(analysis.interactions ? { interactions: analysis.interactions } : {}),
              },
            };
          })()
        : {}),
      slot: slotOfEvidenceKind(item.plan.kind, item.plan.scope),
      ...(fp.behavior
        ? {
            fingerprints: {
              behavior: fp.behavior,
              test: fp.test,
              doc: fp.doc,
              rulesDigest: fp.rulesDigest,
            },
            changeClassVersion: fp.classifierVersion,
          }
        : {}),
    });
    state.codeFingerprint = fingerprint;
    results.push({
      id,
      name: item.plan.kind,
      exitCode: item.exitCode,
      command: item.plan.command,
    });
  }
  return results;
}

/** Keep candidate logs for diagnosis when the evidence is discarded (not registered). */
function discardCandidates(executed: ExecutedCommand[]): void {
  for (const item of executed) {
    try {
      if (!existsSync(item.candidatePath)) continue;
      const dir = path.dirname(item.candidatePath);
      const name = path.basename(item.candidatePath).replace(/^\.pending-/, "discarded-");
      renameSync(item.candidatePath, path.join(dir, name));
    } catch {
      // Best effort: the candidate log stays where it is.
    }
  }
}

function commandChangedError(what: string): Error {
  return new Error(
    `[ERR-EVID-005] 验证期间${what}发生变化，本次证据已丢弃，请重新运行验证命令。`,
  );
}

export async function startDevelopment(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: {
    requirementId?: string;
    baselineExpectedFailures?: string[];
    baselineReason?: string;
    deferredBaselineCommands?: DeferredBaselineTarget[];
  },
): Promise<string> {
  assertRole(context, [ROLE.developer, ROLE.lead]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);

  // Phase 1 (short, lock held): validate + plan; no long command runs under the lock.
  const pre = await withStateLock(controlDir, id, () => {
    const state = loadState(controlDir, id);
    if (context.agent === ROLE.lead) assertLeadSession(state, context);
    assertStage(state, ["development"]);
    if (!isGitRepo(state.codeDir)) {
      throw new Error(
        `代码目录不是 git 仓库：${state.codeDir}（需求创建时未初始化，请重新创建需求或手动 git init）`,
      );
    }
    if (state.developmentStartedAt) {
      return {
        kind: "already" as const,
        text: [
          `开发已经开始：${state.developmentStartedAt}`,
          `- 分支：${state.branch}`,
          `- base：${state.baseCommit}`,
          "如需重新记录基线，请先确认当前状态。",
        ].join("\n"),
      };
    }
    if (!isWorkingTreeClean(state.codeDir)) {
      throw new Error("工作区不干净。请先提交或清理未提交改动，再开始开发。");
    }
    // TODO 83/M7: enforced requirements must start development against a current design revision
    // (states without any design artifacts keep the legacy/manual fallback).
    if (
      state.designConsistencyMode === "enforced" &&
      state.type !== "hotfix" &&
      ["clarification", "design-p1", "design-p2", "simple-design"].some((kind) =>
        Boolean(state.artifacts?.[kind as keyof typeof state.artifacts]),
      )
    ) {
      const current = currentDesignRevision(state);
      if (!current.revision) {
        throw new Error(
          "[ERR-DES-052] 缺少生效设计版本（DesignRevision）：请先提交设计交付件（clarification/design-p1/design-p2/simple-design），再调用 req_dev_start。",
        );
      }
      if (!current.matches) {
        throw new Error(
          `[ERR-DES-052] 设计交付件已在磁盘上变化，与生效设计版本 ${current.revision.id} 的哈希不一致；禁止手改设计，请通过交付件提交/变更流程更新设计。`,
        );
      }
    }
    // TODO 71: hotfix minimal entry package (hotfix-note + authorization) must exist before
    // development starts; rejected before any baseline command runs.
    if (state.type === "hotfix") {
      const hotfixBlockers = hotfixEntryBlockers(state);
      if (hotfixBlockers.length > 0) {
        throw new Error(
          `热修最小入口包未满足，未运行基线、未开始开发：\n- ${hotfixBlockers.join("\n- ")}`,
        );
      }
    }
    // IMP-0027: self-check verification configuration before running any baseline command.
    const missing = missingRequiredCommands(state.config.commands);
    const configIssues = validateVerificationCommandsIssues(state.config.commands, state.codeDir);
    const configErrors = configIssues
      .filter((entry) => entry.severity === "error")
      .map((entry) => entry.message);
    const configWarnings = configIssues
      .filter((entry) => entry.severity === "warning")
      .map((entry) => entry.message);
    if (missing.length > 0 || configErrors.length > 0) {
      throw new Error(
        `验证配置自检未通过：\n- ${[...missing, ...configErrors, ...configWarnings].join("\n- ")}`,
      );
    }
    let baseCommit = state.baseCommit;
    if (!baseCommit) {
      baseCommit = head(state.codeDir);
      if (state.branch) createBranch(state.codeDir, state.branch);
    } else if (state.branch && currentBranch(state.codeDir) !== state.branch) {
      git(state.codeDir, ["checkout", state.branch]);
    }
    // TODO 94: merge/validate deferred baseline declarations before any baseline runs. Any
    // invalid declaration rejects without writing state or starting development.
    const mergedDeclarations = mergeDeferredDeclarations(state, input.deferredBaselineCommands);
    const declarationCheck = validateDeferredDeclarations(state, mergedDeclarations);
    if (!declarationCheck.ok) {
      throw new Error(
        `基线后置声明非法，未运行基线、未开始开发：\n- ${declarationCheck.issues.join("\n- ")}`,
      );
    }
    const declarations = declarationCheck.normalized;
    const allBaselineNames = baselineCommandNames(state.config.commands);
    const commandNames: string[] = [];
    const deferredPlan: Array<{ declaration: DeferredBaselineTarget; missing: string[] }> = [];
    const baselineWarnings = [...configWarnings];
    for (const name of allBaselineNames) {
      const declaration = declarations.find((entry) => entry.command === name);
      if (!declaration) {
        commandNames.push(name);
        continue;
      }
      const present = declaration.targets.filter((target) =>
        deferredTargetExists(state.codeDir, target),
      );
      if (present.length === 0) {
        deferredPlan.push({ declaration, missing: [...declaration.targets] });
        continue;
      }
      commandNames.push(name);
      baselineWarnings.push(
        `基线后置声明 ${name} 的目标在基线前已存在（${present.join("、")}）：本次按正常基线执行，不自动延后（失败请按 expected 分诊或修正声明）。`,
      );
    }
    for (const declaration of declarations) {
      if (allBaselineNames.includes(declaration.command)) continue;
      const missing = declaration.targets.filter(
        (target) => !deferredTargetExists(state.codeDir, target),
      );
      if (missing.length === declaration.targets.length) {
        deferredPlan.push({ declaration, missing });
      } else {
        baselineWarnings.push(
          `基线后置声明 ${declaration.command} 的目标在基线前已存在：该命令不在默认基线槽位，最终仍须目标存在且证据通过。`,
        );
      }
    }
    // M7: a CR re-opened round reuses the recorded baseline instead of re-running baseline
    // commands (the new implementation must not be treated as the baseline).
    const reuseBaseline = Boolean(
      state.baselineTriage?.completed &&
        (state.implementationInputs ?? []).some((input) => Boolean(input.closedAt)),
    );
    if (reuseBaseline) {
      commandNames.length = 0;
      deferredPlan.length = 0;
    }
    const configSnapshot = Object.fromEntries(
      commandNames.map((name) => [name, state.config.commands[name] ?? ""]),
    );
    const fingerprint = verificationSnapshot({ ...state, baseCommit }, baseCommit);
    const expectedFailures = new Set(
      (input.baselineExpectedFailures ?? [])
        .map((name) => String(name ?? "").trim())
        .filter(Boolean),
    );
    const reason = input.baselineReason?.trim();
    return {
      kind: "run" as const,
      codeDir: state.codeDir,
      branch: state.branch,
      baseCommit,
      commandNames,
      configSnapshot,
      allCommands: { ...state.config.commands },
      previousProbes: state.commandProbes,
      fingerprint,
      expectedFailures: [...expectedFailures],
      reason,
      configWarnings: baselineWarnings,
      deferredPlan,
      declarations,
      reuseBaseline,
    };
  });
  if (pre.kind === "already") return pre.text;

  const recordProbes = (state: RequirementState, probes: CommandProbeResult[]): void => {
    state.commandProbes = { ...(state.commandProbes ?? {}) };
    for (const result of probes) {
      if (result.slot) state.commandProbes[result.slot] = result;
      appendEventForProbe(controlDir, id, context.agent, state, result);
    }
  };

  // TODO 93: safe read-only probe before the baseline runs (never executes the configured command).
  const probes = await probeConfiguredCommands(pre.allCommands, {
    cwd: pre.codeDir,
    previous: pre.previousProbes,
    force: true,
  });
  const failedProbes = probes.filter((result) => result.probe === "failed");
  if (failedProbes.length > 0) {
    const message = await withState(
      controlDir,
      id,
      { actor: context.agent, action: "development.start" },
      (state) => {
        if (context.agent === ROLE.lead) assertLeadSession(state, context);
        recordProbes(state, probes);
        state.baselineTriage = {
          completed: false,
          configOk: false,
          failures: [],
          reason: "命令探针失败（配置不可执行），未运行基线",
          triagedAt: nowIso(),
        };
        return [
          "命令探针失败：配置的验证命令无法安全探测为可执行，未运行基线。",
          ...failedProbes.map(
            (result) =>
              `- [${result.slot ?? "?"}] ${result.command}：${result.error ?? result.probe}`,
          ),
          '请修复命令配置（req_config）或安装工具后重新执行 req_dev_start；可用 req_protocol("verify.commands") 查看文法和示例。',
        ].join("\n");
      },
    );
    throw new Error(message);
  }

  const plans: CommandPlan[] = pre.commandNames.map((name) => ({
    name,
    kind: name,
    command: pre.configSnapshot[name],
    targeted: false,
  }));

  // Phase 2 (long, lock released): run the baseline commands.
  const executed = await executeCommandPlans(controlDir, id, pre.codeDir, plans, true, {
    codeDir: pre.codeDir,
    baseCommit: pre.baseCommit,
  });

  // Phase 3 (short, lock re-acquired): re-validate and write evidence/triage.
  try {
    return await withState(
      controlDir,
      id,
      {
        actor: context.agent,
        action: "development.start",
        detail: (state) => ({
          commands: pre.commandNames,
          baselineCompleted: state.baselineTriage?.completed ?? false,
        }),
      },
      (state) => {
        if (context.agent === ROLE.lead) assertLeadSession(state, context);
        assertStage(state, ["development"]);
        if (state.developmentStartedAt) {
          discardCandidates(executed);
          return `开发已经开始：${state.developmentStartedAt}\n- 分支：${state.branch}\n- base：${state.baseCommit}\n如需重新记录基线，请先确认当前状态。`;
        }
        for (const name of pre.commandNames) {
          if ((state.config.commands[name] ?? "") !== pre.configSnapshot[name]) {
            discardCandidates(executed);
            throw commandChangedError("验证配置");
          }
        }
        recordProbes(state, probes);
        state.baseCommit = state.baseCommit ?? pre.baseCommit;
        const currentSnapshot = verificationSnapshot(state, state.baseCommit);
        if (currentSnapshot !== pre.fingerprint) {
          discardCandidates(executed);
          throw commandChangedError("代码/状态");
        }
        const currentFingerprint = state.baseCommit
          ? codeFingerprint(state.codeDir, state.baseCommit)
          : codeFingerprint(state.codeDir);
        // M7: freeze the implementation input before evidence is recorded so baseline evidence is
        // bound to the same design revision + implementation input as later rounds.
        const implementationInput = recordImplementationInput(state, {
          baseCommit: state.baseCommit ?? pre.baseCommit,
          branch: state.branch,
          startedBy: context.agent,
        });
        const baseline = finalizeEvidence(
          state,
          executed,
          currentFingerprint,
          true,
          changeFingerprintsOf(state),
          {
            runBy: evidenceActorFor(context.agent, context.agent, context.sessionID),
          },
        );
        const now = nowIso();
        const deferredRecords: DeferredBaselineRecord[] = pre.deferredPlan.map((entry) =>
          makeDeferredRecord(entry.declaration, now),
        );
        state.config.baselineDeferred = pre.declarations;
        let failures: NonNullable<RequirementState["baselineTriage"]>["failures"];
        let completed: boolean;
        if (pre.reuseBaseline && state.baselineTriage?.completed) {
          failures = state.baselineTriage.failures ?? [];
          completed = true;
          state.baselineTriage.reusedFromRound = implementationInput.id;
          state.baselineTriage.triagedAt = state.baselineTriage.triagedAt ?? now;
          if (!state.baselineTriage.configOk) state.baselineTriage.configOk = true;
        } else {
          failures = baseline
            .filter((item) => item.exitCode !== 0)
            .map((item) => {
              const expected = pre.expectedFailures.includes(item.name);
              const evidenceRecord = state.evidence.find((entry) => entry.id === item.id);
              const parsed = evidenceRecord?.parsedSummary;
              const cases = baselineCasesFromParsed(parsed);
              return {
                name: item.name,
                exitCode: item.exitCode,
                expected,
                ...(expected
                  ? { reason: pre.reason || "主控标注为预期失败/配置错误" }
                  : {}),
                ...(parsed ? { cases, structured: parsed.reliable !== false } : {}),
              };
            });
          completed = failures.every((item) => item.expected);
          state.baselineTriage = {
            completed,
            configOk: true,
            failures,
            ...(pre.reason ? { reason: pre.reason } : {}),
            triagedAt: now,
            ...(deferredRecords.length > 0 ? { deferred: deferredRecords } : {}),
          };
        }
        for (const entry of pre.deferredPlan) {
          appendEvent(controlDir, id, {
            at: now,
            actor: context.agent,
            action: "baseline.deferred.declared",
            stage: state.stage,
            revision: state.revision,
            detail: {
              command: entry.declaration.command,
              targets: entry.declaration.targets,
              reason: entry.declaration.reason,
              missingAtBaseline: entry.missing,
            },
          });
        }
        if (deferredRecords.length > 0) {
          for (const event of syncDeferredBaseline(state, now)) {
            appendEvent(controlDir, id, {
              at: now,
              actor: context.agent,
              action: event.action,
              stage: state.stage,
              revision: state.revision,
              detail: event.detail,
            });
          }
        }
        if (!completed) {
          return [
            "基线分诊未完成：存在未标注的基线失败。",
            `- 失败命令：${failures.filter((item) => !item.expected).map((item) => `${item.name}(exit=${item.exitCode})`).join("、")}`,
            '请通过 req_dev_start(baselineExpectedFailures=[...], baselineReason="...") 标注预期失败或配置错误后重新执行；开发门禁在基线分诊完成前会阻断。',
            '若该失败是因为本需求才创建的测试/脚本/产物在基线尚不存在，请在 req_dev_start(deferredBaselineCommands=[{command:"unit", targets:["test/..."], reason:"..."}]) 中声明后重试（系统将自动延后该命令，且最终验证必须通过）；不要用 baselineExpectedFailures 标注这类情况。',
            ...deferredRecords.map(
              (record) =>
                `- 已延后（仅基线）${record.command}：目标 ${record.targets.join("、")}（最终验证必须通过）`,
            ),
            ...baseline.map((item) => `- 基线 ${item.id} ${item.name} exit=${item.exitCode}`),
          ].join("\n");
        }
        state.developmentStartedAt = now;
        return [
          `已开始开发。`,
          `- 分支：${state.branch}`,
          `- base commit：${state.baseCommit}`,
          `- 基线命令：${pre.commandNames.length ? pre.commandNames.join("、") : "无（开发门禁会因缺少命令失败）"}`,
          ...(pre.configWarnings.length
            ? ["", "配置警告：", ...pre.configWarnings.map((line) => `- ${line}`)]
            : []),
          ...baseline.map(
            (item) =>
              `- 基线 ${item.id} ${item.name} exit=${item.exitCode}${
                failures.some(
                  (failure) => failure.name === item.name && failure.expected,
                )
                  ? "（预期失败/配置错误已标注）"
                  : ""
              }`,
          ),
          ...(deferredRecords.length > 0
            ? [
                "",
                "基线后置（仅基线跳过；最终验证必须通过，目标必须创建且当前指纹下证据 exit=0，不可豁免）：",
                ...deferredRecords.map(
                  (record) =>
                    `- ${record.command}：目标 ${record.targets.join("、")}（status=${record.status}；原因：${record.reason}）`,
                ),
              ]
            : []),
          "",
          "下一步：实现代码，编写单测与功能测试，然后调用 req_verify。",
        ].join("\n");
      },
    );
  } catch (error) {
    discardCandidates(executed);
    throw error;
  }
}

/**
 * Stages that may produce verification evidence.
 *
 * `code_review` / `test_code_review` are here because rework after a review finding must first
 * re-run the configured commands (the briefs require it before re-submitting the artifact). Those
 * two stages are further restricted to their own author role, so a code review can only be reopened
 * by the developer and a test-code review by the tester.
 */
const VERIFY_STAGES: Stage[] = ["development", "testing", "code_review", "test_code_review"];

/** Blocker text when the caller is not the author whose rework this stage expects; `undefined` is fine. */
function verifyRoleBlocker(state: RequirementState, actor: string): string | undefined {
  if (state.stage !== "code_review" && state.stage !== "test_code_review") return undefined;
  const author = STAGE_META[state.stage].author;
  if (!author || actor === author) return undefined;
  return `阶段 ${state.stage} 的 req_verify 只允许本阶段作者 ${author} 执行；当前是 ${actor}。`;
}

function assertVerifyAccess(
  state: RequirementState,
  context: { agent: string; sessionID: string },
): void {
  assertRole(context, [ROLE.developer, ROLE.tester]);
  assertStage(state, VERIFY_STAGES);
  const blocker = verifyRoleBlocker(state, context.agent);
  if (blocker) throw new Error(blocker);
}

function gitContextOf(state: RequirementState): { gitHead?: string; gitBranch?: string; dirty?: boolean } {
  try {
    if (!isGitRepo(state.codeDir)) return {};
    const gitHead = codeHead(state.codeDir);
    const gitBranch = currentBranch(state.codeDir);
    const dirty = !isWorkingTreeClean(state.codeDir);
    return { gitHead, gitBranch, dirty };
  } catch {
    return {};
  }
}

function fingerprintOf(state: RequirementState): string {
  return state.baseCommit
    ? codeFingerprint(state.codeDir, state.baseCommit)
    : codeFingerprint(state.codeDir);
}

const RERUN_CATEGORIES: RerunCategory[] = [
  "environment",
  "config",
  "service-not-started",
  "test-instability",
];

export interface RerunPlan {
  attempt: number;
  flaky: boolean;
  requiresReason: boolean;
  priorEvidenceIds: string[];
  priorFailureIds: string[];
}

/**
 * OPT-07 rerun audit: count prior runs of the same slot/targets on the same fingerprint and require
 * a reason + category when a prior run failed (no silent "green after rerun").
 */
export function planRerunFor(
  state: Pick<RequirementState, "evidence">,
  plan: { kind: string; scope?: "targeted" | "global"; targets?: string[] },
  fingerprint: string,
): RerunPlan {
  const keyTargets = [...new Set(plan.targets ?? [])].map((item) => normalizeTarget(item)).sort().join("|");
  const sameTargets = (ev: { targets?: string[] }) =>
    [...new Set(ev.targets ?? [])].map((item) => normalizeTarget(item)).sort().join("|") === keyTargets;
  const prior = (state.evidence ?? []).filter(
    (ev) =>
      !ev.baseline &&
      ev.kind === plan.kind &&
      (ev.scope ?? undefined) === (plan.scope ?? undefined) &&
      (plan.kind === "targeted" ? sameTargets(ev) : true) &&
      ev.fingerprint === fingerprint,
  );
  const priorFailureIds = prior.filter((ev) => ev.exitCode !== 0).map((ev) => ev.id);
  return {
    attempt: prior.length + 1,
    flaky: false,
    requiresReason: priorFailureIds.length > 0,
    priorEvidenceIds: prior.map((ev) => ev.id),
    priorFailureIds,
  };
}

export async function verify(
  controlDir: string,
  context: { agent: string; sessionID: string; config?: HostPolicyConfig },
  input: {
    requirementId?: string;
    names?: string[];
    scope?: "targeted" | "global";
    targets?: string[];
    defectId?: string;
    phase?: VerifyPhase;
    rerunReason?: string;
    rerunCategory?: RerunCategory;
    flakyCause?: "environment" | "product" | "test-script";
  },
): Promise<string> {
  assertRole(context, [ROLE.developer, ROLE.tester]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  const names = input.names ?? [];
  const phase: VerifyPhase | undefined = input.phase;

  // Phase 1 (short, lock held): validate every precondition and plan the commands.
  const pre = await withStateLock(controlDir, id, () => {
    const state = loadState(controlDir, id);
    assertVerifyAccess(state, context);
    const branchBlocker = verifyBranchBlocker(state);
    if (branchBlocker) throw new Error(branchBlocker);
    if (input.scope !== undefined && input.scope !== "targeted" && input.scope !== "global") {
      throw new Error(`非法 scope：${input.scope}（只允许 targeted 或 global）。`);
    }
    const targetedRequested = input.scope === "targeted" || names.includes("targeted");
    if (!targetedRequested && names.length === 0) {
      throw new Error("至少提供一个要执行的命令名。");
    }
    if (targetedRequested && names.some((name) => name !== "targeted")) {
      throw new Error(
        `scope="targeted" 与 names 不兼容：names 不能同时包含 ${names.filter((name) => name !== "targeted").join("、")}；局部回归只运行 targeted 槽位（names 省略或 ["targeted"]），全局验证请用 names=["functional"] 或 names=["test"]。`,
      );
    }
    if (input.scope === "global" && names.some((name) => name !== "functional" && name !== "test")) {
      throw new Error(
        `scope="global" 与 names 不兼容：全局证据只接受 functional/test 命令；${names
          .filter((name) => name !== "functional" && name !== "test")
          .map((name) => `"${name}"`)
          .join("、")} 不能标为全局证据（如需执行请不传 scope 或使用对应 names）。`,
      );
    }
    if (input.defectId && !state.defects.some((defect) => defect.id === input.defectId)) {
      throw new Error(`缺陷不存在：${input.defectId}`);
    }
    if (phase !== undefined && !["pre-fix", "baseline", "after"].includes(phase)) {
      throw new Error(`非法 phase：${String(phase)}（只允许 pre-fix / baseline / after）。`);
    }
    if (phase === "pre-fix" && !targetedRequested) {
      throw new Error("[ERR-EVID-034] phase=pre-fix 必须配合 scope=\"targeted\" 运行复现用例（并传 defectId）。");
    }
    if (phase === "pre-fix" && !input.defectId) {
      throw new Error("[ERR-EVID-034] phase=pre-fix 需要缺陷 ID（defectId→缺陷）以关联 red-green 红灯证据。");
    }
    if ((phase === "baseline" || phase === "after") && !input.defectId) {
      throw new Error("[ERR-NFR-052] phase=baseline/after 需要 defectId（缺陷同环境 NFR 对比证据必须绑定缺陷）。");
    }
    if (input.rerunReason !== undefined && input.rerunReason.trim().length < 4) {
      throw new Error("[ERR-EVID-003] rerunReason 至少 4 个字符（说明为何重跑）。");
    }
    if (input.rerunCategory !== undefined && !RERUN_CATEGORIES.includes(input.rerunCategory)) {
      throw new Error(`[ERR-EVID-003] 非法 rerunCategory：${input.rerunCategory}（只允许 environment/config/service-not-started/test-instability）。`);
    }
    if (input.flakyCause !== undefined && !["environment", "product", "test-script"].includes(input.flakyCause)) {
      throw new Error(`[ERR-TEST-042] 非法 flakyCause：${input.flakyCause}（只允许 environment/product/test-script）。`);
    }
    const snapshotFp = verificationSnapshot(state);
    const currentCodeFp = fingerprintOf(state);
    let plans: CommandPlan[];
    let commandNames: string[];
    let willRunGlobal = false;
    let targets: string[] = [];
    if (targetedRequested) {
      if (!state.config.commands.targeted) {
        throw new Error(
          `未配置 targeted 命令。请由主控调用 req_config(commands={targeted:"..."})（命令可含 {targets} 占位，例如 node --test {targets}）。`,
        );
      }
      const defect = input.defectId
        ? state.defects.find((entry) => entry.id === input.defectId)
        : undefined;
      const explicit = (input.targets ?? []).map((target) => target?.trim()).filter(Boolean) as string[];
      const inferred = defect?.affectedTests?.length ? defect.affectedTests : [];
      targets = explicit.length > 0 ? explicit : inferred;
      if (targets.length === 0) {
        throw new Error(
          "scope=targeted 需要非空的 targets（受影响测试路径/名称），或传 defectId 且该缺陷已登记 affectedTests。",
        );
      }
      if (phase === "pre-fix") {
        const hasTcTarget = targets.some((target) => /^TC-\d{3}$/i.test(target.trim()));
        if (!defect?.linkedCase && !hasTcTarget) {
          throw new Error(
            "[ERR-EVID-034] pre-fix 复现证据必须明确复现 TC：请在缺陷登记 linkedCase（TC-ID）或在 targets 中传入 TC-ID。",
          );
        }
      }
      const command = applyTargets(state.config.commands.targeted, targets, state.codeDir);
      assertSafeSynthesizedCommand(command, state.codeDir);
      plans = [
        {
          name: "targeted",
          kind: "targeted",
          command,
          targeted: true,
          scope: "targeted",
          targets,
          defectId: input.defectId,
        },
      ];
      commandNames = ["targeted"];
    } else {
      willRunGlobal =
        input.scope === "global" || names.some((name) => name === "functional" || name === "test");
      if (willRunGlobal) {
        const preflight = globalVerifyPreflightBlocker(
          state,
          currentCodeFp,
          effectivePolicy(state, context.config).defectPolicy,
        );
        if (preflight) throw new Error(preflight);
      }
      plans = names.map((name) => {
        const configured = state.config.commands[name];
        if (!configured) {
          throw new Error(
            [
              `未配置 ${name} 命令。已配置：${Object.keys(state.config.commands).join("、") || "(无)"}。请由主控调用 req_config。`,
              `- 原命令：(缺失)`,
              `- 期望：req_config(commands={${JSON.stringify(name)}:"<单条可解析命令>"})`,
              `- 示例：req_config(commands={${JSON.stringify(name)}:"node --test \\"test/*.test.mjs\\""})`,
              `- 协议：verify.commands@1.0（示例见 req_protocol("verify.commands")）`,
            ].join("\n"),
          );
        }
        if (["build", "unit", "functional", "lint", "nfr", "smoke", "targeted"].includes(name)) {
          for (const issue of validateVerificationCommandIssues(name, configured, state.codeDir)) {
            if (issue.severity !== "error") continue;
            throw new Error(`验证命令不可执行（运行阶段复检）：\n- ${issue.message}`);
          }
        }
        return {
          name,
          kind: name,
          command: configured,
          targeted: false,
          scope: input.scope ?? (name === "functional" || name === "test" ? "global" : undefined),
          ...(input.defectId ? { defectId: input.defectId } : {}),
        };
      });
      commandNames = names;
    }
    const rerunReason = input.rerunReason?.trim();
    const rerunCategory = input.rerunCategory;
    if ((rerunReason && !rerunCategory) || (rerunCategory && !rerunReason)) {
      throw new Error("[ERR-EVID-003] 重跑必须同时提供 rerunReason 与 rerunCategory。");
    }
    const acceptedItemsAll: string[] = [];
    for (const escalation of state.escalations ?? []) {
      if (escalation.status !== "resolved") continue;
      acceptedItemsAll.push(...(escalation.acceptedItems ?? []), ...(escalation.acceptedItemKeys ?? []));
    }
    for (const plan of plans) {
      const decision = planRerunFor(state, plan, currentCodeFp);
      if (decision.requiresReason && (!rerunReason || !rerunCategory)) {
        throw new Error(
          `[ERR-EVID-003] 同一指纹下该槽位此前已有失败证据（${decision.priorFailureIds.join("、")}）：重跑必须提供 rerunReason（≥4 字符）与 rerunCategory（environment/config/service-not-started/test-instability）；请先声明原因再重跑。`,
        );
      }
      if (decision.attempt > 3) {
        const key = `rerun:${plan.kind}:${currentCodeFp}`;
        if (!acceptedItemsAll.some((item) => String(item).trim().toLowerCase() === key.toLowerCase())) {
          throw new Error(
            `[ERR-TEST-042] 槽位 ${plan.kind} 同一指纹已重跑 ${decision.attempt - 1} 次（>3）仍未通过：需真人 acceptedItems 精确包含 ${key} 才能继续重试（禁止无限重试）。`,
          );
        }
      }
      plan.attempt = decision.attempt;
      if (rerunReason) plan.rerunReason = rerunReason;
      if (rerunCategory) plan.rerunCategory = rerunCategory;
      plan.flaky = rerunCategory === "test-instability";
      if (input.flakyCause) plan.flakyCause = input.flakyCause;
      if (phase) plan.phase = phase;
    }
    const configSnapshot = Object.fromEntries(
      commandNames.map((name) => [name, state.config.commands[name] ?? ""]),
    );
    return {
      codeDir: state.codeDir,
      baseCommit: state.baseCommit,
      changeClasses: state.changeClasses,
      changeFingerprintMode: state.changeFingerprintMode,
      plans,
      commandNames,
      configSnapshot,
      targetedRequested,
      willRunGlobal,
      targets,
      snapshotFp,
      currentCodeFp,
      scope: input.scope,
      defectId: input.defectId,
    };
  });

  // Phase 2 (long, lock released): execute once per unique command.
  const executed = await executeCommandPlans(controlDir, id, pre.codeDir, pre.plans, false, {
    codeDir: pre.codeDir,
    baseCommit: pre.baseCommit,
    changeClasses: pre.changeClasses,
    changeFingerprintMode: pre.changeFingerprintMode,
  });

  // Phase 3 (short, lock re-acquired): re-check all write-time constraints and fingerprint.
  try {
    return await withState(
      controlDir,
      id,
      {
        actor: context.agent,
        action: "verify.run",
        detail: {
          names,
          scope: input.scope ?? null,
          targets: input.targets ?? null,
          defectId: input.defectId ?? null,
          phase: input.phase ?? null,
          plans: pre.plans.map((plan) => ({
            kind: plan.kind,
            attempt: plan.attempt ?? null,
            flaky: plan.flaky ?? false,
            rerunReason: plan.rerunReason ?? null,
            rerunCategory: plan.rerunCategory ?? null,
          })),
        },
      },
      (current) => {
        assertVerifyAccess(current, context);
        const branchBlocker = verifyBranchBlocker(current);
        if (branchBlocker) {
          discardCandidates(executed);
          throw new Error(branchBlocker);
        }
        for (const name of pre.commandNames) {
          if ((current.config.commands[name] ?? "") !== pre.configSnapshot[name]) {
            discardCandidates(executed);
            throw commandChangedError("验证配置");
          }
        }
        if (pre.defectId && !current.defects.some((defect) => defect.id === pre.defectId)) {
          discardCandidates(executed);
          throw commandChangedError("缺陷状态");
        }
        const currentFp = fingerprintOf(current);
        const currentSnapshot = verificationSnapshot(current);
        if (currentSnapshot !== pre.snapshotFp) {
          discardCandidates(executed);
          throw commandChangedError("代码/状态");
        }
        if (pre.willRunGlobal) {
          const preflight = globalVerifyPreflightBlocker(
            current,
            currentFp,
            effectivePolicy(current, context.config).defectPolicy,
          );
          if (preflight) {
            discardCandidates(executed);
            throw new Error(preflight);
          }
        }
        if (pre.plans.some((plan) => plan.phase === "pre-fix") && executed.every((item) => item.exitCode === 0)) {
          discardCandidates(executed);
          throw new Error(
            "[ERR-EVID-034] pre-fix 复现命令 exit=0：测试未在未修复代码上失败，不能作为 red-green 红灯证据（禁止伪造 pre-fix 证据）。",
          );
        }
        const results = finalizeEvidence(
          current,
          executed,
          currentFp,
          false,
          changeFingerprintsOf(current),
          {
            phase,
            runBy: evidenceActorFor(context.agent, context.agent, context.sessionID),
          },
        );
        // TODO 26/14: record targeted evidence on the defect's batch; bind batch-level global
        // evidence (batchId + coveredDefects + fingerprint) and complete the batch if it covers the
        // final defect set on the current fingerprint.
        if (pre.targetedRequested && pre.defectId) {
          for (const result of results) recordDefectEvidence(current, pre.defectId, result.id);
        }
        if (pre.willRunGlobal) {
          const defectBatches = collectChangeBatches(current)
            .filter((batch) => batch.kind === "defect")
            .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
          const openBatch =
            defectBatches.find((batch) => !batch.closedAt) ??
            defectBatches.find(
              (batch) =>
                batch.globalFingerprint !== currentFp &&
                batch.items.some(
                  (item) =>
                    item.kind === "defect" &&
                    current.defects.find((defect) => defect.id === item.ref)?.status !== "rejected",
                ),
            );
          if (openBatch) {
            const coveredDefects = openBatch.items
              .filter((item) => item.kind === "defect" && item.status !== "rejected")
              .map((item) => item.ref);
            const globalResults: Array<{ id: string; exitCode: number }> = [];
            for (const result of results) {
              const evidenceRecord = current.evidence.find((entry) => entry.id === result.id);
              if (!evidenceRecord || evidenceScope(evidenceRecord) !== "global") continue;
              evidenceRecord.batchId = openBatch.id;
              evidenceRecord.coveredDefects = [...coveredDefects];
              globalResults.push({ id: result.id, exitCode: result.exitCode });
            }
            const passing = globalResults.find((entry) => entry.exitCode === 0);
            if (passing && globalResults.every((entry) => entry.exitCode === 0)) {
              const wasClosed = Boolean(openBatch.closedAt);
              try {
                recordBatchGlobalEvidence(current, openBatch.id, passing.id, currentFp);
              } catch {
                // Coverage/fingerprint mismatch keeps the batch open for a fresh batch global run.
              }
              if (!wasClosed && openBatch.closedAt) {
                emitBatchEvent(controlDir, id, current, "batch.closed", {
                  batchId: openBatch.id,
                  kind: openBatch.kind,
                  items: openBatch.items.map((entry) => entry.ref),
                });
              }
            }
          }
        }
        if (phase === "pre-fix" && pre.defectId) {
          const defect = current.defects.find((entry) => entry.id === pre.defectId);
          const evidenceId = results.find((item) => item.exitCode !== 0)?.id ?? results[0]?.id;
          const evidenceRecord = current.evidence.find((item) => item.id === evidenceId);
          if (defect && evidenceRecord) {
            const tcFromTargets = (evidenceRecord.targets ?? []).find((target) => /^TC-\d{3}$/i.test(target.trim()));
            const failedCases = (evidenceRecord.parsedSummary?.cases ?? []).filter((item) => item.status === "failed");
            const tcFromCases = failedCases
              .map((item) => /\bTC-\d{3}\b/.exec(`${item.id} ${item.name} ${item.file ?? ""}`)?.[0])
              .find(Boolean);
            const reproTcId = defect.linkedCase || tcFromCases || tcFromTargets?.trim().toUpperCase() || "";
            const failedCase = failedCases.find((item) =>
              [item.id, item.name, item.file].some((value) => typeof value === "string" && tcIdMatches(value, reproTcId)),
            ) ?? failedCases[0];
            defect.redGreen = {
              preFixEvidenceId: evidenceRecord.id,
              preFixFingerprint: evidenceRecord.fingerprint,
              reproTcId,
              ...(failedCase?.file ? { reproTestFiles: [failedCase.file] } : {}),
              failureSignature: failureSignature({
                name: failedCase?.name ?? reproTcId,
                failureMessage: failedCase?.failureMessage ?? evidenceRecord.summary,
              }),
              recordedBy: context.agent as Role,
              recordedAt: nowIso(),
            };
          }
        }
        if ((phase === "baseline" || phase === "after") && pre.defectId) {
          const defect = current.defects.find((entry) => entry.id === pre.defectId);
          const evidenceId = results[0]?.id;
          if (defect && evidenceId) {
            defect.nfrScope = defect.nfrScope ?? {};
            if (phase === "baseline") defect.nfrScope.nfrBaselineEvidenceId = evidenceId;
            else defect.nfrScope.nfrAfterEvidenceId = evidenceId;
          }
        }
        // TODO 94: promote deferred baseline targets once their evidence is current and passing.
        const deferredEvents = syncDeferredBaseline(current, nowIso());
        for (const event of deferredEvents) {
          appendEvent(controlDir, id, {
            at: nowIso(),
            actor: context.agent,
            action: event.action,
            stage: current.stage,
            revision: current.revision,
            detail: event.detail,
          });
        }
        // TODO 92: refresh external-render handoff requests after smoke verification (service-layer
        // mutation only; canAdvance never writes state).
        if (pre.plans.some((plan) => plan.kind === "smoke")) {
          try {
            const sync = syncEvidenceRefreshRequests(current);
            for (const event of sync.events) {
              appendEvent(controlDir, id, {
                at: nowIso(),
                actor: context.agent,
                action: event.action,
                stage: current.stage,
                revision: current.revision,
                detail: event.detail,
              });
            }
          } catch {
            // Handoff refresh is advisory; a failure must not discard recorded evidence.
          }
        }
        const failed = results.filter((item) => item.exitCode !== 0);
        const structuredLines = results.flatMap((item) => {
          const ev = current.evidence.find((entry) => entry.id === item.id);
          const parsed = ev?.parsedSummary;
          if (!parsed) return [];
          return [
            `- 结构化结果：${item.id} passed ${parsed.passed} / failed ${parsed.failed} / skipped ${parsed.skipped}（format=${parsed.format}${parsed.reliable ? "" : "，reliable=false"}）`,
          ];
        });
        if (pre.targetedRequested) {
          return [
            `已执行 ${results.length} 个局部回归命令（目标：${pre.targets.join("、")}）。`,
            ...results.map(
              (item) =>
                `- ${item.id} ${item.name}: exit=${item.exitCode} command=${item.command}`,
            ),
            ...structuredLines,
            failed.length
              ? `失败 ${failed.length} 个，请修复后重新执行局部回归。`
              : "局部回归命令全部通过。",
          ].join("\n");
        }
        return [
          `已执行 ${results.length} 个命令。`,
          ...results.map(
            (item) =>
              `- ${item.id} ${item.name}: exit=${item.exitCode} command=${item.command}`,
          ),
          ...structuredLines,
          failed.length
            ? `失败 ${failed.length} 个，请修复后重新执行。`
            : "全部命令通过。",
        ].join("\n");
      },
    );
  } catch (error) {
    discardCandidates(executed);
    throw error;
  }
}

/** The subset of a defect the regression check needs. */
export interface DefectRegressionSubject {
  id: string;
  fixedAt?: string;
  impactScope?: "local" | "global";
  linkedCase?: string;
  affectedTests?: string[];
  severity?: Severity;
}

/** The subset of a verification evidence record the regression check needs. */
export interface RegressionEvidence {
  id: string;
  exitCode: number;
  fingerprint: string;
  at: string;
  kind?: string;
  scope?: "targeted" | "global";
  targets?: string[];
  defectId?: string;
  baseline?: boolean;
  fingerprints?: { behavior: string; test: string; doc: string; rulesDigest: string };
  slot?: string;
}

/**
 * Slot-aware freshness for the pure regression helpers: with a slots-mode SlotContext an evidence
 * record that carries `fingerprints` is compared on the slot's dependency classes; a legacy-format
 * record (no class fingerprints) falls back to its whole-repository fingerprint. No context keeps
 * the old exact `fingerprint === current` comparison.
 */
function evidenceSlotFresh(
  item: {
    fingerprint: string;
    fingerprints?: { behavior: string; test: string; doc: string; rulesDigest: string };
  },
  slot: string,
  current: string,
  slotCtx?: SlotContext,
): boolean {
  if (!slotCtx) return item.fingerprint === current;
  if (slotCtx.mode === "slots" && item.fingerprints) {
    if (item.fingerprints.rulesDigest !== slotCtx.current.rulesDigest) return false;
    return slotDependencies(slot).every(
      (cls) => item.fingerprints![cls] === slotCtx.current[cls],
    );
  }
  if (slotCtx.mode === "slots") return item.fingerprint === slotCtx.codeFingerprint;
  return item.fingerprint === current;
}

/**
 * Evidence kinds that count as a global regression run. `scope="global"` alone never promotes an
 * arbitrary command (lint/smoke/nfr/unit/build) to global evidence; legacy records without `scope`
 * infer global only from functional/test `kind`, and unknown/missing kinds are never global.
 */
export const GLOBAL_EVIDENCE_KINDS = ["functional", "test"] as const;

/**
 * Semantic scope/purpose of one evidence record. Used for the layered defect regression:
 * targeted = targeted evidence; global = functional/test evidence; other = anything else
 * (build/unit/lint/nfr/smoke or missing/unknown kind), which never satisfies a global regression.
 */
export function evidenceScope(evidence: {
  kind?: string;
  scope?: "targeted" | "global";
}): "targeted" | "global" | "other" {
  if (evidence.scope === "targeted" || evidence.kind === "targeted") return "targeted";
  if (evidence.kind !== undefined && (GLOBAL_EVIDENCE_KINDS as readonly string[]).includes(evidence.kind)) {
    return "global";
  }
  return "other";
}

function normalizeTarget(value: string): string {
  return value
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/$/, "");
}

/**
 * Whether one target argument covers a required test path/TC/name. Exact matching only:
 * - TC IDs compare case-insensitively as complete IDs (`TC-001` never covers `TC-0010`);
 * - paths compare after slash normalization; a directory target (trailing `/`) covers only files
 *   inside that directory boundary (`tests/a/` covers `tests/a/x.test.js`, never `tests/ab/...`);
 * - other names compare as normalized exact strings. No substring matching in either direction.
 */
export function targetCovers(targets: string[], required: string): boolean {
  const want = normalizeTarget(required);
  if (!want) return true;
  const wantTc = /^TC-\d{3}$/i.test(required.trim()) ? required.trim().toUpperCase() : undefined;
  return targets.some((target) => {
    const rawTarget = target.trim().replace(/\\/g, "/");
    const value = normalizeTarget(target);
    if (!value) return false;
    if (wantTc) return tcIdMatches(rawTarget.toUpperCase(), wantTc);
    if (value === want) return true;
    const isDirectory = rawTarget.endsWith("/");
    if (isDirectory && want.startsWith(`${value}/`)) return true;
    return false;
  });
}

function byTime<T extends { at: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.at.localeCompare(b.at));
}

/** Required reproduction/affected tests for a local defect. */
function localRequiredTests(defect: DefectRegressionSubject): string[] {
  const items = [defect.linkedCase, ...(defect.affectedTests ?? [])]
    .map((item) => item?.trim())
    .filter((item): item is string => Boolean(item));
  return [...new Set(items)];
}

/**
 * Whether a local defect has a passing targeted evidence for the current fix round that covers
 * the defect reproduction case and every affected test. Returns blocker text or undefined.
 */
function localTargetedBlocker(
  defect: DefectRegressionSubject,
  evidence: RegressionEvidence[],
  current: string,
  slotCtx?: SlotContext,
): string | undefined {
  const fixedAt = defect.fixedAt ?? "";
  const required = localRequiredTests(defect);
  if (!required.length) {
    return `缺陷 ${defect.id} 为局部修复但缺少受影响测试清单；请重新 req_defect(action="fix", impactScope="local", affectedTests=[...])。`;
  }
  const targeteds = byTime(
    evidence.filter(
      (item) =>
        !item.baseline &&
        evidenceScope(item) === "targeted" &&
        evidenceSlotFresh(item, "targeted", current, slotCtx) &&
        (!fixedAt || item.at >= fixedAt),
    ),
  );
  if (!targeteds.length) {
    return `缺陷 ${defect.id} 为局部修复：必须先运行局部回归并通过（req_verify(scope="targeted", targets=[${required.join(", ")}])），再执行全局验证。`;
  }
  const local = targeteds[targeteds.length - 1];
  if (local.exitCode !== 0) {
    return `局部回归证据 ${local.id} 退出码为 ${local.exitCode}，请修复后重新运行局部回归（req_verify(scope="targeted", targets=[...])）。`;
  }
  const missing = required.filter((item) => !targetCovers(local.targets ?? [], item));
  if (missing.length > 0) {
    return `局部回归证据 ${local.id} 的目标未覆盖缺陷复现用例/受影响测试：${missing.join("、")}；请重新运行 req_verify(scope="targeted", targets=[...]) 覆盖全部目标。`;
  }
  return undefined;
}

/**
 * Blocker text for `req_defect(action="verify")` under layered regression:
 *
 * - local fix: a passing targeted evidence covering linkedCase/affectedTests must exist first,
 *   then exactly one passing global evidence after it (same fix round);
 * - global fix: one passing global evidence after the fix (same fingerprint), no targeted needed;
 * - a round (fixedAt + current fingerprint) may contain at most one global evidence.
 *
 * `undefined` means the evidence qualifies. Pure, so ordering/wording are unit-tested directly.
 */
export function defectRegressionLayeredBlocker(
  defect: DefectRegressionSubject,
  evidence: RegressionEvidence[],
  current: string,
  baseCommit?: string,
  slotCtx?: SlotContext,
  policy: PolicyProfile = "strict",
): string | undefined {
  if (!baseCommit) {
    return "缺少 base commit，无法验证回归。请先在开发入口记录基线（req_dev_start）。";
  }
  const fixedAt = defect.fixedAt ?? "";
  const inRound = (item: RegressionEvidence) =>
    !item.baseline &&
    evidenceSlotFresh(item, "functional", current, slotCtx) &&
    (!fixedAt || item.at >= fixedAt);
  // TODO 14/15: under non-strict policies a local (non-blocker) fix only needs targeted
  // evidence for defect verify; the batch-level global run is checked separately (batch evidence
  // at testing exit) and blocker defects keep the strict full suite.
  if (policy !== "strict" && defect.severity !== "blocker") {
    if ((defect.impactScope ?? "global") === "local") {
      return localTargetedBlocker(defect, evidence, current, slotCtx);
    }
    return undefined;
  }
  if ((defect.impactScope ?? "global") === "local") {
    const localBlocker = localTargetedBlocker(defect, evidence, current, slotCtx);
    if (localBlocker) return localBlocker;
    const legal = byTime(evidence.filter((item) => inRound(item)));
    const local = byTime(legal.filter((item) => evidenceScope(item) === "targeted")).at(-1)!;
    const globals = byTime(legal.filter((item) => evidenceScope(item) === "global"));
    if (globals.length > 1) {
      return `缺陷 ${defect.id} 本轮全局验证已执行一次（${globals.map((item) => item.id).join("、")}）；同一修复轮次只允许一次全局验证，拒绝再次验证。全局失败请修复后进入新轮次（req_defect(action="fix")），或等待测试复验。`;
    }
    if (globals.length === 0) {
      return `缺陷 ${defect.id} 局部验证已通过（${local.id}），但缺少之后的全局验证；请运行一次 req_verify(names=["functional"])（同一修复轮次全局验证只执行一次）。`;
    }
    const global = globals[0];
    if (global.at <= local.at) {
      return `全局回归证据 ${global.id} 早于局部回归通过（${local.id}）；必须先局部通过、后执行一次全局验证。请修复后进入新轮次重新执行。`;
    }
    if (global.exitCode !== 0) {
      return `全局回归证据 ${global.id} 退出码为 ${global.exitCode}；本轮全局验证已执行一次，请修复后进入新轮次（req_defect(action="fix")）并重新运行，或等待测试复验。`;
    }
    return undefined;
  }
  const globalsAll = byTime(
    evidence.filter((item) => !item.baseline && evidenceScope(item) === "global"),
  );
  if (globalsAll.length === 0) {
    return `缺陷 ${defect.id} 验证前必须先运行回归：req_verify(names=["functional"])。`;
  }
  const roundGlobals = globalsAll.filter((item) => inRound(item));
  if (roundGlobals.length > 1) {
    return `缺陷 ${defect.id} 本轮全局验证已执行一次（${roundGlobals.map((item) => item.id).join("、")}）；同一修复轮次只允许一次全局验证，拒绝再次验证。全局失败请修复后进入新轮次（req_defect(action="fix")），或等待测试复验。`;
  }
  const latest = globalsAll[globalsAll.length - 1];
  if (latest.exitCode !== 0) {
    return `回归证据 ${latest.id} 退出码为 ${latest.exitCode}，请修复后重新运行。`;
  }
  if (!evidenceSlotFresh(latest, "functional", current, slotCtx)) {
    return `回归证据 ${latest.id} 不是针对当前代码；请提交修复后重新运行 req_verify。`;
  }
  if (defect.fixedAt && latest.at < defect.fixedAt) {
    return `回归证据 ${latest.id} 早于缺陷修复时间；请修复后重新运行 req_verify。`;
  }
  return undefined;
}

/**
 * Blocker text for `req_defect(action="verify")`. Kept for the single-evidence contract and
 * forwarding to the layered check when more evidence is supplied.
 */
export function defectRegressionBlocker(
  defect: DefectRegressionSubject,
  latest: RegressionEvidence | undefined,
  current: string,
  baseCommit?: string,
  slotCtx?: SlotContext,
): string | undefined {
  return defectRegressionLayeredBlocker(
    defect,
    latest ? [latest] : [],
    current,
    baseCommit,
    slotCtx,
  );
}

/**
 * Pre-run guard for a global `req_verify`: a local fix must pass targeted evidence first, and the
 * same fix round (fixedAt + current fingerprint) allows only one global run.
 */
export function globalVerifyPreflightBlocker(
  state: RequirementState,
  current: string,
  policy: PolicyProfile = "strict",
): string | undefined {
  let slotCtx: SlotContext | undefined;
  try {
    slotCtx = changeFingerprintMode(state) === "slots" ? slotContextForState(state) : undefined;
  } catch {
    slotCtx = undefined;
  }
  if (policy !== "strict") {
    // Balanced: the batch global run waits until every local defect in the open batch has a
    // passing targeted evidence for the current fingerprint. Light: no per-batch preflight (the
    // global evidence is required at the testing exit).
    if (policy === "balanced") {
      const batch = joinableDefectBatch(state, state.stage);
      if (batch) {
        for (const item of batch.items) {
          if (item.kind !== "defect") continue;
          const defect = state.defects.find((entry) => entry.id === item.ref);
          if (!defect || defect.status !== "fixed") continue;
          if ((defect.impactScope ?? "global") !== "local") continue;
          const subject: DefectRegressionSubject = {
            id: defect.id,
            fixedAt: defect.fixedAt,
            impactScope: defect.impactScope,
            linkedCase: defect.linkedCase,
            affectedTests: defect.affectedTests,
            severity: defect.severity,
          };
          const localBlocker = localTargetedBlocker(subject, state.evidence, current, slotCtx);
          if (localBlocker) {
            return `批次 ${batch.id} 尚有局部缺陷未完成 targeted 验证（${defect.id}）：${localBlocker}；请先完成批次内全部局部 targeted 通过后，再执行一次批次全局验证。`;
          }
        }
      }
    }
    // Blocker defects keep the strict per-defect global rule even under balanced/light.
    for (const defect of state.defects) {
      if (defect.severity !== "blocker" || defect.status !== "fixed" || !defect.fixedAt) continue;
      const globals = state.evidence.filter(
        (item) =>
          !item.baseline &&
          evidenceScope(item) === "global" &&
          evidenceSlotFresh(item, "functional", current, slotCtx) &&
          item.at >= defect.fixedAt!,
      );
      if (globals.length > 0) {
        return `blocker 缺陷 ${defect.id} 本轮全局验证已执行一次（${globals.map((item) => item.id).join("、")}，修复时间 ${defect.fixedAt}）；拒绝重复执行全局验证。`;
      }
    }
    return undefined;
  }
  for (const defect of state.defects) {
    if (defect.status !== "fixed" || !defect.fixedAt) continue;
    const subject: DefectRegressionSubject = {
      id: defect.id,
      fixedAt: defect.fixedAt,
      impactScope: defect.impactScope,
      linkedCase: defect.linkedCase,
      affectedTests: defect.affectedTests,
    };
    if ((defect.impactScope ?? "global") === "local") {
      const localBlocker = localTargetedBlocker(subject, state.evidence, current, slotCtx);
      if (localBlocker) {
        return `缺陷 ${defect.id} 为局部修复，尚不能执行全局验证：${localBlocker}`;
      }
    }
    const globals = state.evidence.filter(
      (item) =>
        !item.baseline &&
        evidenceScope(item) === "global" &&
        evidenceSlotFresh(item, "functional", current, slotCtx) &&
        item.at >= defect.fixedAt!,
    );
    if (globals.length > 0) {
      return `缺陷 ${defect.id} 本轮全局验证已执行一次（${globals.map((item) => item.id).join("、")}，修复时间 ${defect.fixedAt}）；拒绝重复执行全局验证。若全局失败请修复后进入新轮次（req_defect(action="fix")），或等待测试复验。`;
    }
  }
  return undefined;
}

/**
 * Whether verifying this defect requires a post-fix NFR evidence.
 *
 * `strict` (default) preserves the legacy rule (touchesExecutionPath, explicit affectedNfrIds or
 * the requirement having any NFR indicator). Non-strict policies apply F6: NFR is triggered by
 * touchesExecutionPath / execution-path impact analysis, never by the mere existence of
 * requirement NFR indicators; when the execution path cannot be determined it defaults to
 * requiring NFR evidence (and an independent tester confirmation is expected). A local defect with
 * a concrete non-execution-path impact analysis can be exempted.
 */
export function defectRequiresNfrEvidence(
  state: RequirementState,
  defect: Pick<
    Defect,
    | "touchesExecutionPath"
    | "nfrScope"
    | "affectedNfrIds"
    | "impactScope"
    | "impactAnalysis"
    | "executionPathConfirmed"
    | "executionPathConfirmedBy"
    | "changedFiles"
  >,
  policy: PolicyProfile = "strict",
): boolean {
  if (defect.touchesExecutionPath === true) return true;
  const explicit = defect.nfrScope?.affectedNfrIds ?? defect.affectedNfrIds;
  if (policy === "strict") {
    if (Array.isArray(explicit)) return explicit.length > 0;
    return nfrEvidenceIndicatorsFor(state).length > 0;
  }
  if (Array.isArray(explicit) && explicit.length > 0) return true;
  if (defect.executionPathConfirmed === true) return true;
  if (defect.executionPathConfirmed === false) return false;
  const analysis = defect.impactAnalysis ?? "";
  if (executionPathHitText(analysis)) return true;
  const files = defect.changedFiles ?? [];
  if (files.some((file) => /(执行路径|关键路径|热路径|性能|吞吐|延迟|内存|CPU|资源敏感)/.test(file))) return true;
  // Local with a concrete non-execution-path analysis is judged not to touch execution paths;
  // everything else (global/unknown/missing analysis) conservatively requires NFR evidence.
  if ((defect.impactScope ?? "global") === "local" && analysis.trim().length > 0) return false;
  return true;
}

function acceptedRawItems(state: RequirementState): string[] {
  const out: string[] = [];
  for (const escalation of state.escalations ?? []) {
    if (escalation.status !== "resolved") continue;
    for (const item of [...(escalation.acceptedItems ?? []), ...(escalation.acceptedItemKeys ?? [])]) {
      const text = String(item ?? "").trim();
      if (text) out.push(text);
    }
  }
  return out;
}

function normalizeNfrScopeIds(state: RequirementState, ids: string[]): { ids: string[]; unknown: string[] } {
  const applicable = applicableNfrRequirements(state);
  const refs = new Map<string, string>();
  for (const req of applicable.requirements) {
    if (req.nfrId) refs.set(req.nfrId.toUpperCase(), req.nfrId);
    refs.set(req.indicator.trim().toLowerCase(), req.nfrId ?? req.indicator);
    refs.set(req.ref.toUpperCase(), req.nfrId ?? req.ref);
  }
  const normalized: string[] = [];
  const unknown: string[] = [];
  for (const raw of ids) {
    const key = String(raw ?? "").trim();
    if (!key) continue;
    const found = refs.get(key.toUpperCase()) ?? refs.get(key.toLowerCase());
    if (!found) unknown.push(key);
    else if (!normalized.includes(found)) normalized.push(found);
  }
  return { ids: normalized, unknown };
}

function deriveExecutionPathNfrIds(state: RequirementState): string[] {
  const applicable = applicableNfrRequirements(state);
  return applicable.requirements
    .filter((req) => riskDomainForCategory(req.category).id === "perf-capacity-cost")
    .map((req) => req.nfrId || req.indicator);
}

/**
 * Blocker text when a defect needs NFR evidence but no passing, current, post-fix `nfr` evidence
 * exists. Exported so the rule is unit-tested independently of the service wrapper.
 */
export function defectNfrEvidenceBlocker(
  defect: { id: string; fixedAt?: string },
  evidence: Array<{
    kind?: string;
    exitCode: number;
    fingerprint: string;
    at: string;
    baseline?: boolean;
    fingerprints?: { behavior: string; test: string; doc: string; rulesDigest: string };
    slot?: string;
  }>,
  current: string,
  required: boolean,
  slotCtx?: SlotContext,
): string | undefined {
  if (!required) return undefined;
  const fixedAt = defect.fixedAt ?? "";
  const valid = evidence.filter(
    (item) =>
      !item.baseline &&
      item.kind === "nfr" &&
      item.exitCode === 0 &&
      evidenceSlotFresh(item, "nfr", current, slotCtx) &&
      (!fixedAt || item.at >= fixedAt),
  );
  if (valid.length === 0) {
    return `缺陷 ${defect.id} 触及执行路径或需求存在 NFR 指标：缺陷验证前必须有当前代码指纹下通过、修复后的 nfr 证据；请运行 req_verify(names=["nfr"])（IMP-0038）。`;
  }
  return undefined;
}

function emitBatchEvent(
  controlDir: string,
  id: string,
  state: RequirementState,
  action: string,
  detail: Record<string, unknown>,
): void {
  appendEvent(controlDir, id, {
    at: nowIso(),
    actor: "system",
    action,
    stage: state.stage,
    revision: state.revision,
    detail,
  });
}

function defectBatchItem(defect: Defect, status: ChangeBatch["items"][number]["status"], at: string) {
  return {
    ref: defect.id,
    kind: "defect" as const,
    status,
    addedAt: at,
    ...(defect.impactScope ? { suggestedScope: defect.impactScope } : {}),
    ...(defect.affectedTests ? { affectedTests: defect.affectedTests } : {}),
  };
}

function joinDefectBatch(
  state: RequirementState,
  defect: Defect,
  context: { agent: string },
  controlDir: string,
  id: string,
): ChangeBatch {
  const before = collectChangeBatches(state).find(
    (batch) => batch.kind === "defect" && !batch.closedAt && !batch.globalCompletedAt,
  );
  const batch = openOrJoinBatch(
    state,
    "defect",
    state.stage,
    [defectBatchItem(defect, "fixed", nowIso())],
    defect.impactScope ?? "global",
    context.agent,
  );
  defect.batchId = batch.id;
  if (!before || before.id !== batch.id) {
    emitBatchEvent(controlDir, id, state, "batch.opened", {
      batchId: batch.id,
      kind: "defect",
      items: [defect.id],
    });
  } else {
    emitBatchEvent(controlDir, id, state, "batch.item-added", {
      batchId: batch.id,
      kind: "defect",
      items: [defect.id],
    });
  }
  return batch;
}

export async function defectAction(
  controlDir: string,
  context: { agent: string; sessionID: string; config?: HostPolicyConfig },
  input: {
    requirementId?: string;
    action: "add" | "fix" | "verify" | "reject" | "dispute";
    defectId?: string;
    title?: string;
    severity?: Severity;
    steps?: string;
    expected?: string;
    actual?: string;
    linkedCase?: string;
    note?: string;
    rejectionReason?: string;
    impactScope?: "local" | "global";
    affectedTests?: string[];
    impactAnalysis?: string;
    touchesExecutionPath?: boolean;
    confirmImpact?: boolean;
    executionPathConfirmed?: boolean;
    affectedNfrIds?: string[];
    affectedNfrBasis?: string;
    regressionBudget?: {
      nfrId: string;
      operator: "abs" | "ratio";
      value: number;
      basis: string;
    };
    redGreenException?: {
      reason: string;
      minimalSteps: string;
      confirmedBy?: string;
      residualRisk?: string;
    };
  },
): Promise<string> {
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  if (input.action === "add") {
    assertRole(context, [ROLE.tester]);
  } else if (input.action === "fix") {
    assertRole(context, [ROLE.developer]);
  } else if (input.action === "dispute") {
    assertRole(context, [ROLE.developer, ROLE.lead]);
  } else {
    assertRole(context, [ROLE.tester]);
  }
  return withState(
    controlDir,
    id,
    {
      actor: context.agent,
      action: `defect.${input.action}`,
      detail: { defectId: input.defectId ?? null },
    },
    (state) => {
      assertStage(state, ["testing"]);
      if (input.action === "add") {
        if (!input.title?.trim()) throw new Error("缺陷标题不能为空。");
        if (!input.severity) throw new Error("缺陷严重级别不能为空。");
        if (!["blocker", "major", "minor"].includes(input.severity)) {
          throw new Error(`非法严重级别：${input.severity}`);
        }
        const defect: Defect = {
          id: nextDefectId(state),
          title: input.title.trim(),
          severity: input.severity,
          status: "open",
          steps: input.steps?.trim() ?? "",
          expected: input.expected?.trim() ?? "",
          actual: input.actual?.trim() ?? "",
          linkedCase: input.linkedCase?.trim(),
          raisedBy: context.agent as Role,
          raisedAt: nowIso(),
        };
        // TODO 16/F5: capture this defect's own pre-fix snapshot; later impact derivation only
        // diffs this snapshot against the post-fix snapshot (never base..HEAD).
        saveDefectSnapshot(controlDir, id, defect.id, captureCodeSnapshot(state.codeDir));
        defect.snapshotId = defect.id;
        state.defects.push(defect);
        return `已新增缺陷 ${defect.id}（${defect.severity}）：${defect.title}`;
      }
      const defect = state.defects.find((entry) => entry.id === input.defectId);
      if (!defect) throw new Error(`缺陷不存在：${input.defectId}`);
      if (input.action === "dispute") {
        if (defect.status === "verified" || defect.status === "rejected") {
          throw new Error(`缺陷 ${defect.id} 当前状态是 ${defect.status}，不能提出争议。`);
        }
        if (!input.note?.trim()) throw new Error("[ERR-DEF-021] 缺陷争议必须填写理由（note）。");
        defect.disputed = {
          by: context.agent as Role,
          at: nowIso(),
          note: input.note.trim(),
        };
        return `缺陷 ${defect.id} 已标记争议（${context.agent}）；tester 验证/拒绝前需要第二判断（resolved ESC 接受项精确含 defect:${defect.id}）。`;
      }
      if (input.action === "verify" || input.action === "reject") {
        if (defect.disputed) {
          if (
            !defect.disputed.by ||
            !defect.disputed.at ||
            !String(defect.disputed.note ?? "").trim()
          ) {
            throw new Error(`[ERR-DEF-021] 缺陷 ${defect.id} 的争议记录非法（缺少提出人/时间/理由）。`);
          }
        }
        const needsSecondJudgment = defect.severity === "blocker" || Boolean(defect.disputed);
        if (needsSecondJudgment) {
          if (defect.secondJudgment && (!defect.secondJudgment.at || !defect.secondJudgment.kind)) {
            throw new Error(`[ERR-DEF-021] 缺陷 ${defect.id} 的第二判断记录非法。`);
          }
          const keys = [
            `defect:${defect.id}`,
            `defect:${defect.id}:${input.action}`,
          ];
          const accepted = state.escalations.find(
            (escalation) =>
              escalation.status === "resolved" &&
              escalationAcceptsAnyKey(escalation, keys),
          );
          if (!accepted) {
            throw new Error(
              `[ERR-DEF-020] 缺陷 ${defect.id} 为 blocker 或存在争议：tester ${input.action} 前必须有第二判断（提出人验收或质量评审）。请由主控以 req_escalate(action="resolve", acceptedItems=["defect:${defect.id}"]) 记录精确接受项后重试。`,
            );
          }
          defect.secondJudgment = {
            kind: "human-acceptance",
            escalationId: accepted.id,
            by: context.agent,
            at: nowIso(),
            note: accepted.decision ?? `accepted defect:${defect.id}`,
          };
        }
      }
      if (input.action === "fix") {
        if (defect.status !== "open" && defect.status !== "fixed") {
          throw new Error(`缺陷 ${defect.id} 当前状态是 ${defect.status}，不能标记修复。`);
        }
        if (
          input.impactScope !== undefined &&
          input.impactScope !== "local" &&
          input.impactScope !== "global"
        ) {
          throw new Error(`非法 impactScope：${input.impactScope}（只允许 local 或 global）。`);
        }
        if (input.affectedTests !== undefined && !Array.isArray(input.affectedTests)) {
          throw new Error("affectedTests 必须是字符串数组。");
        }
        let affectedTests = [
          ...new Set(
            (input.affectedTests ?? [])
              .map((item) => (typeof item === "string" ? item.trim() : ""))
              .filter(Boolean),
          ),
        ];
        if (input.touchesExecutionPath !== undefined && typeof input.touchesExecutionPath !== "boolean") {
          throw new Error("touchesExecutionPath 必须是布尔值。");
        }
        // TODO 16/F5: per-defect snapshot diff derivation (never base..HEAD cumulative). The result
        // is a suggestion only; `local` takes effect only after explicit confirmation.
        const beforeSnapshot = loadDefectSnapshot(controlDir, id, defect.id);
        const afterSnapshot = captureCodeSnapshot(state.codeDir);
        const derivation = deriveDefectImpact({
          state,
          defect: {
            id: defect.id,
            severity: defect.severity,
            linkedCase: defect.linkedCase,
            affectedTests: defect.affectedTests,
          },
          before: beforeSnapshot,
          after: afterSnapshot,
          derivedBy: context.agent,
        });
        defect.impactSuggestion = {
          suggestedScope: derivation.suggestedScope,
          affectedTests: derivation.affectedTests,
          reasons: derivation.reasons,
          uncertain: derivation.uncertain,
          changedFiles: derivation.changedFiles,
          derivedBy: derivation.derivedBy,
          derivedAt: derivation.derivedAt,
        };
        defect.changedFiles = derivation.changedFiles;
        let impactScope: "local" | "global";
        if (input.impactScope === undefined) {
          if (input.confirmImpact === true && derivation.suggestedScope === "local") {
            impactScope = "local";
            if (affectedTests.length === 0) affectedTests = [...derivation.affectedTests];
            defect.impactConfirmedBy = context.agent;
            defect.impactConfirmedAt = nowIso();
          } else {
            impactScope = "global";
            if (input.confirmImpact === true) {
              defect.impactConfirmedBy = context.agent;
              defect.impactConfirmedAt = nowIso();
            }
          }
        } else {
          impactScope = input.impactScope;
          if (impactScope === "local") {
            if (input.confirmImpact === true && affectedTests.length === 0) {
              affectedTests = [...derivation.affectedTests];
            }
            if (affectedTests.length === 0) {
              throw new Error(
                "局部修复（impactScope=local）必须提供非空 affectedTests（受影响测试路径/名称清单），或用 confirmImpact=true 确认自动推导的受影响测试建议。",
              );
            }
            defect.impactConfirmedBy = context.agent;
            defect.impactConfirmedAt = nowIso();
          }
        }
        if (impactScope === "local" && affectedTests.length === 0) {
          throw new Error(
            "局部修复（impactScope=local）必须提供非空 affectedTests（受影响测试路径/名称清单）。",
          );
        }
        defect.impactScope = impactScope;
        if (affectedTests.length > 0) defect.affectedTests = affectedTests;
        if (input.impactAnalysis !== undefined) defect.impactAnalysis = input.impactAnalysis.trim();
        if (input.touchesExecutionPath !== undefined) {
          defect.touchesExecutionPath = input.touchesExecutionPath;
        } else if (input.impactAnalysis && executionPathHitText(input.impactAnalysis)) {
          defect.touchesExecutionPath = true;
        }
        // H7: affected NFR scope proposed by the developer (tester confirms on verify).
        if (input.affectedNfrIds !== undefined) {
          if (!Array.isArray(input.affectedNfrIds)) {
            throw new Error("affectedNfrIds 必须是 NFR-ID 字符串数组。");
          }
          const normalized = normalizeNfrScopeIds(state, input.affectedNfrIds);
          if (normalized.unknown.length > 0) {
            throw new Error(
              `[ERR-NFR-051] 缺陷 ${defect.id} 的 affectedNfrIds 含未知/不适用 NFR：${normalized.unknown.join("、")}。`,
            );
          }
          defect.affectedNfrIds = normalized.ids;
          defect.nfrScope = {
            ...(defect.nfrScope ?? {}),
            affectedNfrIds: normalized.ids,
            ...(input.affectedNfrBasis ? { affectedNfrBasis: input.affectedNfrBasis.trim() } : {}),
            nfrImpactProposedBy: context.agent as Role,
            nfrImpactProposedAt: nowIso(),
          };
        } else if (defect.touchesExecutionPath === true) {
          const derived = deriveExecutionPathNfrIds(state);
          defect.nfrScope = {
            ...(defect.nfrScope ?? {}),
            affectedNfrIds: derived,
            affectedNfrBasis:
              input.affectedNfrBasis?.trim() ||
              "由 touchesExecutionPath 映射到性能/容量/成本域 NFR",
            nfrImpactProposedBy: context.agent as Role,
            nfrImpactProposedAt: nowIso(),
            executionPathDerived: true,
          };
          defect.affectedNfrIds = derived;
        }
        if (input.regressionBudget !== undefined) {
          const budget = input.regressionBudget;
          if (
            !budget ||
            typeof budget !== "object" ||
            !["abs", "ratio"].includes(budget.operator) ||
            typeof budget.value !== "number" ||
            !Number.isFinite(budget.value) ||
            budget.value <= 0 ||
            typeof budget.basis !== "string" ||
            budget.basis.trim().length < 4
          ) {
            throw new Error(
              `[ERR-NFR-053] 缺陷 ${defect.id} 的 regressionBudget 非法（需 {nfrId, operator: abs|ratio, value>0, basis}）。`,
            );
          }
          const normalized = normalizeNfrScopeIds(state, [budget.nfrId]);
          if (normalized.unknown.length > 0) {
            throw new Error(`[ERR-NFR-053] 缺陷 ${defect.id} 的 regressionBudget.nfrId 未知/不适用：${budget.nfrId}。`);
          }
          const scopeIds = defect.nfrScope?.affectedNfrIds ?? [];
          if (scopeIds.length > 0 && !scopeIds.includes(normalized.ids[0])) {
            throw new Error(
              `[ERR-NFR-053] 缺陷 ${defect.id} 的 regressionBudget.nfrId=${normalized.ids[0]} 不在 affectedNfrIds 内。`,
            );
          }
          defect.nfrScope = {
            ...(defect.nfrScope ?? {}),
            regressionBudget: {
              nfrId: normalized.ids[0],
              operator: budget.operator,
              value: budget.value,
              basis: budget.basis.trim(),
            },
          };
        }
        // I7: blocker/major defects on workflow v2 (with a real design flow) need a red-green chain
        // or an explicit exception; manual/artifact-less fixtures keep the legacy flow.
        if (
          isWorkflowV2(state) &&
          hasDesignArtifacts(state) &&
          (defect.severity === "blocker" || defect.severity === "major")
        ) {
          const redGreen = defect.redGreen;
          let validChain = false;
          if (redGreen) {
            const pre = state.evidence.find((entry) => entry.id === redGreen.preFixEvidenceId);
            const linked =
              pre && (pre.defectId === defect.id || (pre.defectIds ?? []).includes(defect.id));
            const sameTc = !defect.linkedCase || redGreen.reproTcId === defect.linkedCase;
            validChain = Boolean(
              pre &&
                linked &&
                pre.phase === "pre-fix" &&
                pre.exitCode !== 0 &&
                pre.fingerprint === redGreen.preFixFingerprint &&
                redGreen.reproTcId &&
                sameTc,
            );
            if (pre && !validChain) {
              throw new Error(
                `[ERR-EVID-034] 缺陷 ${defect.id} 的 red-green 红灯证据无效（需 phase=pre-fix、exit≠0、指纹=preFixFingerprint、绑定该缺陷且复现 TC 与 linkedCase 一致）。`,
              );
            }
          }
          if (!validChain) {
            let exception = defect.redGreenException;
            if (input.redGreenException) {
              const candidate = input.redGreenException;
              const reason = String(candidate.reason ?? "").trim();
              const steps = String(candidate.minimalSteps ?? "").trim();
              const confirmedBy = String(candidate.confirmedBy ?? "req-tester").trim();
              if (reason.length < 8 || steps.length < 8) {
                throw new Error(
                  `[ERR-EVID-034] 缺陷 ${defect.id} 的 redGreenException 需要具体 reason（≥8 字符）与 minimalSteps（≥8 字符）。`,
                );
              }
              if (confirmedBy !== "req-tester") {
                throw new Error(`[ERR-EVID-034] redGreenException 必须由测试角色（req-tester）确认。`);
              }
              exception = {
                reason,
                minimalSteps: steps,
                confirmedBy: "req-tester",
                confirmedAt: nowIso(),
                ...(candidate.residualRisk ? { residualRisk: candidate.residualRisk.trim() } : {}),
              };
              defect.redGreenException = exception;
            }
            if (exception) {
              if (defect.severity === "blocker") {
                const accepted = acceptedRawItems(state).some(
                  (item) => item.toLowerCase() === `defect:${defect.id}:red-green-exception`.toLowerCase(),
                );
                if (!accepted) {
                  throw new Error(
                    `[ERR-EVID-034] blocker 缺陷 ${defect.id} 无法自动复现：需真人 resolved ESC acceptedItems 精确包含 defect:${defect.id}:red-green-exception。`,
                  );
                }
              }
            } else {
              throw new Error(
                `[ERR-EVID-034] 缺陷 ${defect.id}（${defect.severity}）缺少 red-green 链：请先由测试在修复前运行 req_verify(scope="targeted", targets=[${defect.linkedCase ?? "TC-xxx"}], defectId="${defect.id}", phase="pre-fix") 采集红灯证据，或提交 redGreenException（reason/minimalSteps/req-tester 确认）。`,
              );
            }
          }
        }
        defect.status = "fixed";
        defect.fixedBy = context.agent;
        defect.fixNote = input.note?.trim();
        defect.fixedAt = nowIso();
        defect.verifiedBy = undefined;
        defect.verifiedAt = undefined;
        defect.localVerifiedAt = undefined;
        defect.batchGlobalVerifiedAt = undefined;
        // Update the per-defect snapshot to the post-fix state for the next repair round.
        saveDefectSnapshot(controlDir, id, defect.id, afterSnapshot);
        joinDefectBatch(state, defect, context, controlDir, id);
        const suggestionLine = defect.impactSuggestion
          ? `；影响面建议：${defect.impactSuggestion.suggestedScope}${defect.impactConfirmedBy ? "（已确认）" : "（仅建议，未确认不生效）"}`
          : "";
        return `缺陷 ${defect.id} 已标记修复（影响面：${impactScope === "local" ? `局部，受影响测试 ${affectedTests.join("、")}` : "全局"}${suggestionLine}），等待测试验证。`;
      }
      if (input.action === "verify") {
        if (defect.status !== "fixed") {
          throw new Error(`缺陷 ${defect.id} 当前状态是 ${defect.status}，不能验证。`);
        }
        // Layered regression: local fixes need targeted evidence first then one global run; global
        // fixes need one passing global run; a fix round allows at most one global evidence.
        const baseCommit = state.baseCommit;
        let current = "";
        if (baseCommit) {
          try {
            current = codeFingerprint(state.codeDir, baseCommit);
          } catch (error) {
            throw new Error(`无法计算代码指纹，不能验证回归：${(error as Error).message}`);
          }
        }
        let slotCtx: SlotContext | undefined;
        try {
          slotCtx = changeFingerprintMode(state) === "slots" ? slotContextForState(state) : undefined;
        } catch {
          slotCtx = undefined;
        }
        const effective = effectivePolicy(state, context.config);
        // TODO 15/F6: touchesExecutionPath cannot rest on developer self-report; the independent
        // tester confirmation recorded on verify decides when execution-path scope is uncertain.
        if (input.executionPathConfirmed !== undefined) {
          if (typeof input.executionPathConfirmed !== "boolean") {
            throw new Error("executionPathConfirmed 必须是布尔值。");
          }
          defect.executionPathConfirmed = input.executionPathConfirmed;
          defect.executionPathConfirmedBy = context.agent;
          defect.executionPathConfirmedAt = nowIso();
          if (input.executionPathConfirmed === true) defect.touchesExecutionPath = true;
        }
        if (input.impactAnalysis !== undefined) defect.impactAnalysis = input.impactAnalysis.trim();
        // TODO 16: tester may also confirm an automatically suggested local scope.
        if (
          input.confirmImpact === true &&
          !defect.impactConfirmedBy &&
          defect.impactSuggestion?.suggestedScope === "local" &&
          (defect.impactScope ?? "global") === "global"
        ) {
          defect.impactScope = "local";
          if ((defect.affectedTests ?? []).length === 0) {
            defect.affectedTests = [...defect.impactSuggestion.affectedTests];
          }
          defect.impactConfirmedBy = context.agent;
          defect.impactConfirmedAt = nowIso();
        }
        const blocker = defectRegressionLayeredBlocker(
          defect,
          state.evidence,
          current,
          baseCommit,
          slotCtx,
          effective.defectPolicy,
        );
        if (blocker) throw new Error(blocker);
        // H7: test role confirms (or expands) the affected NFR scope before NFR evidence is checked.
        const applicable = applicableNfrRequirements(state);
        const proposed = defect.nfrScope?.affectedNfrIds ?? defect.affectedNfrIds;
        let confirmedIds: string[];
        let confirmedBasis = input.affectedNfrBasis?.trim();
        if (input.affectedNfrIds !== undefined) {
          if (!Array.isArray(input.affectedNfrIds)) {
            throw new Error("affectedNfrIds 必须是 NFR-ID 字符串数组。");
          }
          const normalized = normalizeNfrScopeIds(state, input.affectedNfrIds);
          if (normalized.unknown.length > 0) {
            throw new Error(
              `[ERR-NFR-051] 缺陷 ${defect.id} 的 affectedNfrIds 含未知/不适用 NFR：${normalized.unknown.join("、")}。`,
            );
          }
          if (proposed && proposed.length > 0) {
            const lost = proposed.filter((id) => !normalized.ids.includes(id));
            const lostReleaseBlocker = lost.filter((id) => {
              const req = applicable.requirements.find((item) => (item.nfrId || item.indicator) === id);
              return req?.priority === "release-blocker";
            });
            if (lostReleaseBlocker.length > 0) {
              throw new Error(
                `[ERR-NFR-051] 缺陷 ${defect.id} 测试确认不能删除 release-blocker 触发（${lostReleaseBlocker.join("、")}）。`,
              );
            }
            if (lost.length > 0 && !confirmedBasis) {
              throw new Error(
                `[ERR-NFR-051] 缺陷 ${defect.id} 缩窄 affectedNfrIds（移除 ${lost.join("、")}）必须提供 affectedNfrBasis 依据。`,
              );
            }
          }
          confirmedIds = normalized.ids;
        } else if (proposed) {
          confirmedIds = proposed;
        } else {
          const scope = defectAffectedNfrIds(state, defect);
          confirmedIds = scope.ids;
          if (scope.expanded) confirmedBasis = confirmedBasis || "无法判定：扩展为全部相关/适用 NFR";
        }
        if (!confirmedBasis && defect.nfrScope?.affectedNfrBasis) {
          confirmedBasis = defect.nfrScope.affectedNfrBasis;
        }
        defect.affectedNfrIds = confirmedIds;
        defect.nfrScope = {
          ...(defect.nfrScope ?? {}),
          affectedNfrIds: confirmedIds,
          ...(confirmedBasis ? { affectedNfrBasis: confirmedBasis } : {}),
          nfrImpactConfirmedBy: context.agent as Role,
          nfrImpactConfirmedAt: nowIso(),
        };
        const nfrBlockers = defectNfrEvidenceBlockers(state, defect, current, { slotCtx });
        if (nfrBlockers.length > 0) {
          throw new Error(nfrBlockers.map((item) => `[${item.code}] ${item.message}`).join("\n"));
        }
        // TODO 15/F6 (non-strict): NFR is triggered by execution-path impact or an undetermined
        // scope (not by any requirement NFR indicator); require a passing post-fix nfr evidence.
        if (
          effective.defectPolicy !== "strict" &&
          defectRequiresNfrEvidence(state, defect, effective.defectPolicy) &&
          confirmedIds.length === 0
        ) {
          const nfrBlocker = defectNfrEvidenceBlocker(defect, state.evidence, current, true, slotCtx);
          if (nfrBlocker) throw new Error(`[ERR-NFR-021] ${nfrBlocker}`);
        }
        // I7: red-green chain verification (workflow v2 with a real design flow).
        if (isWorkflowV2(state) && hasDesignArtifacts(state)) {
          const chain = defect.redGreen;
          if (chain) {
            const pre = state.evidence.find((entry) => entry.id === chain.preFixEvidenceId);
            if (
              !pre ||
              pre.phase !== "pre-fix" ||
              pre.exitCode === 0 ||
              pre.fingerprint !== chain.preFixFingerprint ||
              (pre.defectId !== defect.id && !(pre.defectIds ?? []).includes(defect.id))
            ) {
              throw new Error(
                `[ERR-EVID-034] 缺陷 ${defect.id} 的 red-green 红灯证据无效（不存在/非 pre-fix/exit=0/指纹不符/未绑定本缺陷）。`,
              );
            }
            const tcId = chain.reproTcId;
            const mapsTcPass = (ev: (typeof state.evidence)[number]) =>
              (ev.testCases ?? []).includes(tcId) ||
              (ev.parsedSummary?.cases ?? []).some(
                (item) =>
                  [item.id, item.name, item.file].some(
                    (value) => typeof value === "string" && tcIdMatches(value, tcId),
                  ) && item.status === "passed",
              );
            const green = state.evidence.filter(
              (ev) =>
                !ev.baseline &&
                ev.exitCode === 0 &&
                evidenceScope(ev) === "targeted" &&
                (!defect.fixedAt || ev.at >= defect.fixedAt) &&
                evidenceSlotFresh(ev, "targeted", current, slotCtx) &&
                (targetCovers(ev.targets ?? [], tcId) || mapsTcPass(ev)),
            );
            if (green.length === 0) {
              throw new Error(
                `[ERR-EVID-035] 缺陷 ${defect.id} red-green 链缺少修复后同一复现 TC ${tcId} 的通过证据（targeted、当前指纹、覆盖该 TC）。`,
              );
            }
            if (state.testPlanFrozenTcIds?.length && !state.testPlanFrozenTcIds.includes(tcId)) {
              throw new Error(
                `[ERR-EVID-035] 缺陷 ${defect.id} 的复现 TC ${tcId} 不在冻结测试计划中：回归测试必须保留在长期测试集。`,
              );
            }
          } else if (defect.redGreenException) {
            const exception = defect.redGreenException;
            if (!exception.reason?.trim() || !exception.minimalSteps?.trim() || exception.confirmedBy !== "req-tester") {
              throw new Error(`[ERR-EVID-034] 缺陷 ${defect.id} 的 redGreenException 不完整（reason/minimalSteps/req-tester 确认）。`);
            }
            if (
              defect.severity === "blocker" &&
              !acceptedRawItems(state).some(
                (item) => item.toLowerCase() === `defect:${defect.id}:red-green-exception`.toLowerCase(),
              )
            ) {
              throw new Error(
                `[ERR-EVID-034] blocker 缺陷 ${defect.id} 的无法复现例外缺少真人 acceptedItems defect:${defect.id}:red-green-exception。`,
              );
            }
          } else if (defect.severity === "blocker" || defect.severity === "major") {
            throw new Error(`[ERR-EVID-034] 缺陷 ${defect.id} 缺少 red-green 链或无法复现例外。`);
          }
        }
        defect.status = "verified";
        defect.verifiedBy = context.agent;
        defect.verifiedAt = nowIso();
        // TODO 14: record defect-level batch state: local-verified (targeted passed) vs
        // globally-verified (batch global evidence covered this defect + final fingerprint).
        let batch = batchOfDefect(state, defect.id);
        if (!batch) {
          batch = joinDefectBatch(state, defect, context, controlDir, id);
        }
        defect.localVerifiedAt = nowIso();
        defect.batchId = batch.id;
        const item = batch.items.find((entry) => entry.ref === defect.id && entry.kind === "defect");
        if (item) {
          item.localVerifiedAt = defect.localVerifiedAt;
          const coveredGlobally =
            Boolean(batch.globalCompletedAt) &&
            batch.globalFingerprint === current &&
            (batch.coveredDefectIds ?? []).includes(defect.id);
          if (coveredGlobally) {
            item.status = "globally-verified";
            item.globalVerifiedAt = batch.globalCompletedAt;
            defect.batchGlobalVerifiedAt = batch.globalCompletedAt;
          } else {
            item.status = "local-verified";
          }
        }
        if (batch.globalCompletedAt && batch.globalFingerprint === current) {
          closeBatchIfDone(state, batch);
        }
        const all = [...state.evidence]
          .filter(
            (item) =>
              !item.baseline &&
              evidenceSlotFresh(
                item,
                evidenceScope(item) === "targeted" ? "targeted" : "functional",
                current,
                slotCtx,
              ) &&
              (!defect.fixedAt || item.at >= defect.fixedAt),
          )
          .sort((a, b) => a.at.localeCompare(b.at));
        const local = all.filter((item) => evidenceScope(item) === "targeted").at(-1);
        const global = all.filter((item) => evidenceScope(item) === "global").at(-1);
        defect.localVerifiedAt = defect.localVerifiedAt ?? nowIso();
        return `缺陷 ${defect.id} 已验证关闭（${defect.impactScope === "local" ? `局部证据 ${local?.id ?? "无"}，` : ""}全局证据 ${global?.id ?? "无"}；批次 ${batch.id} 状态：${defect.batchGlobalVerifiedAt ? "批次全局完成" : "局部已验证"}）。`;
      }
      if (!input.rejectionReason?.trim()) {
        throw new Error("拒绝缺陷必须填写理由。");
      }
      defect.status = "rejected";
      defect.rejectionReason = input.rejectionReason.trim();
      defect.verifiedBy = context.agent;
      defect.verifiedAt = nowIso();
      {
        const batch = batchOfDefect(state, defect.id);
        const item = batch?.items.find((entry) => entry.ref === defect.id && entry.kind === "defect");
        if (item) item.status = "rejected";
        if (batch) closeBatchIfDone(state, batch);
        if (batch?.closedAt) {
          emitBatchEvent(controlDir, id, state, "batch.closed", {
            batchId: batch.id,
            kind: batch.kind,
            items: batch.items.map((entry) => entry.ref),
          });
        }
      }
      return `缺陷 ${defect.id} 已拒绝，理由已记录。`;
    },
  );
}
