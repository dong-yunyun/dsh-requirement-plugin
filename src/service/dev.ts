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
import { isWorkflowV2 } from "../workflow-version.js";
import {
  changeFingerprintMode,
  slotContextForState,
  slotDependencies,
  slotOfEvidenceKind,
  stateChangeClassOptions,
  type SlotContext,
} from "../slot-matrix.js";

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
}

interface ExecutedCommand {
  plan: CommandPlan;
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
  logText: string;
  candidatePath: string;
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
): Promise<ExecutedCommand[]> {
  const cache = new Map<string, CommandResult>();
  const executed: ExecutedCommand[] = [];
  for (const plan of plans) {
    let result = cache.get(plan.command);
    if (!result) {
      result = await runShell(plan.command, codeDir);
      cache.set(plan.command, result);
    }
    const logText = buildLogText(plan, codeDir, baseline, result);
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

/** Phase 3 (inside the lock): attach executed command results as evidence records. */
function finalizeEvidence(
  state: RequirementState,
  executed: ExecutedCommand[],
  fingerprint: string,
  baseline: boolean,
  fingerprints?: ChangeFingerprints,
): Array<{ id: string; name: string; exitCode: number; command: string }> {
  const fp = fingerprints ?? changeFingerprintsOf(state);
  const results: Array<{ id: string; name: string; exitCode: number; command: string }> = [];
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
      ...(item.plan.scope ? { scope: item.plan.scope } : {}),
      ...(item.plan.targeted ? { targets: [...new Set(item.plan.targets ?? [])] } : {}),
      ...(item.plan.defectId ? { defectId: item.plan.defectId } : {}),
      ...(gitContext.gitHead ? { gitHead: gitContext.gitHead } : {}),
      ...(gitContext.gitBranch ? { gitBranch: gitContext.gitBranch } : {}),
      ...(gitContext.dirty !== undefined ? { dirty: gitContext.dirty } : {}),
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
  const executed = await executeCommandPlans(controlDir, id, pre.codeDir, plans, true);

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
        const baseline = finalizeEvidence(
          state,
          executed,
          currentFingerprint,
          true,
          changeFingerprintsOf(state),
        );
        const failures = baseline
          .filter((item) => item.exitCode !== 0)
          .map((item) => {
            const expected = pre.expectedFailures.includes(item.name);
            return {
              name: item.name,
              exitCode: item.exitCode,
              expected,
              ...(expected
                ? { reason: pre.reason || "主控标注为预期失败/配置错误" }
                : {}),
            };
          });
        const completed = failures.every((item) => item.expected);
        const now = nowIso();
        const deferredRecords: DeferredBaselineRecord[] = pre.deferredPlan.map((entry) =>
          makeDeferredRecord(entry.declaration, now),
        );
        state.config.baselineDeferred = pre.declarations;
        state.baselineTriage = {
          completed,
          configOk: true,
          failures,
          ...(pre.reason ? { reason: pre.reason } : {}),
          triagedAt: now,
          ...(deferredRecords.length > 0 ? { deferred: deferredRecords } : {}),
        };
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

export async function verify(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: {
    requirementId?: string;
    names?: string[];
    scope?: "targeted" | "global";
    targets?: string[];
    defectId?: string;
  },
): Promise<string> {
  assertRole(context, [ROLE.developer, ROLE.tester]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  const names = input.names ?? [];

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
        const preflight = globalVerifyPreflightBlocker(state, currentCodeFp);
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
    const configSnapshot = Object.fromEntries(
      commandNames.map((name) => [name, state.config.commands[name] ?? ""]),
    );
    return {
      codeDir: state.codeDir,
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
  const executed = await executeCommandPlans(controlDir, id, pre.codeDir, pre.plans, false);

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
          const preflight = globalVerifyPreflightBlocker(current, currentFp);
          if (preflight) {
            discardCandidates(executed);
            throw new Error(preflight);
          }
        }
        const results = finalizeEvidence(
          current,
          executed,
          currentFp,
          false,
          changeFingerprintsOf(current),
        );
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
        const failed = results.filter((item) => item.exitCode !== 0);
        if (pre.targetedRequested) {
          return [
            `已执行 ${results.length} 个局部回归命令（目标：${pre.targets.join("、")}）。`,
            ...results.map(
              (item) =>
                `- ${item.id} ${item.name}: exit=${item.exitCode} command=${item.command}`,
            ),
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
): string | undefined {
  if (!baseCommit) {
    return "缺少 base commit，无法验证回归。请先在开发入口记录基线（req_dev_start）。";
  }
  const fixedAt = defect.fixedAt ?? "";
  const inRound = (item: RegressionEvidence) =>
    !item.baseline &&
    evidenceSlotFresh(item, "functional", current, slotCtx) &&
    (!fixedAt || item.at >= fixedAt);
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
): string | undefined {
  let slotCtx: SlotContext | undefined;
  try {
    slotCtx = changeFingerprintMode(state) === "slots" ? slotContextForState(state) : undefined;
  } catch {
    slotCtx = undefined;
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

/** Whether verifying this defect requires a post-fix NFR evidence (IMP-0038). */
export function defectRequiresNfrEvidence(
  state: RequirementState,
  defect: Pick<Defect, "touchesExecutionPath">,
): boolean {
  if (defect.touchesExecutionPath === true) return true;
  return nfrEvidenceIndicatorsFor(state).length > 0;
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

export async function defectAction(
  controlDir: string,
  context: { agent: string; sessionID: string },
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
        const affectedTests = [
          ...new Set(
            (input.affectedTests ?? [])
              .map((item) => (typeof item === "string" ? item.trim() : ""))
              .filter(Boolean),
          ),
        ];
        const impactScope = input.impactScope ?? "global";
        if (impactScope === "local" && affectedTests.length === 0) {
          throw new Error(
            "局部修复（impactScope=local）必须提供非空 affectedTests（受影响测试路径/名称清单）。",
          );
        }
        if (input.touchesExecutionPath !== undefined && typeof input.touchesExecutionPath !== "boolean") {
          throw new Error("touchesExecutionPath 必须是布尔值。");
        }
        defect.impactScope = impactScope;
        if (affectedTests.length > 0) defect.affectedTests = affectedTests;
        if (input.impactAnalysis !== undefined) defect.impactAnalysis = input.impactAnalysis.trim();
        if (input.touchesExecutionPath !== undefined) {
          defect.touchesExecutionPath = input.touchesExecutionPath;
        } else if (input.impactAnalysis && /(执行路径|关键路径|性能|热路径)/.test(input.impactAnalysis)) {
          defect.touchesExecutionPath = true;
        }
        defect.status = "fixed";
        defect.fixedBy = context.agent;
        defect.fixNote = input.note?.trim();
        defect.fixedAt = nowIso();
        defect.verifiedBy = undefined;
        defect.verifiedAt = undefined;
        return `缺陷 ${defect.id} 已标记修复（影响面：${impactScope === "local" ? `局部，受影响测试 ${affectedTests.join("、")}` : "全局"}），等待测试验证。`;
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
        const blocker = defectRegressionLayeredBlocker(
          defect,
          state.evidence,
          current,
          baseCommit,
          slotCtx,
        );
        if (blocker) throw new Error(blocker);
        const nfrBlocker = defectNfrEvidenceBlocker(
          defect,
          state.evidence,
          current,
          defectRequiresNfrEvidence(state, defect),
          slotCtx,
        );
        if (nfrBlocker) throw new Error(nfrBlocker);
        defect.status = "verified";
        defect.verifiedBy = context.agent;
        defect.verifiedAt = nowIso();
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
        return `缺陷 ${defect.id} 已验证关闭（${defect.impactScope === "local" ? `局部证据 ${local?.id ?? "无"}，` : ""}全局证据 ${global?.id ?? "无"}）。`;
      }
      if (!input.rejectionReason?.trim()) {
        throw new Error("拒绝缺陷必须填写理由。");
      }
      defect.status = "rejected";
      defect.rejectionReason = input.rejectionReason.trim();
      defect.verifiedBy = context.agent;
      defect.verifiedAt = nowIso();
      return `缺陷 ${defect.id} 已拒绝，理由已记录。`;
    },
  );
}
