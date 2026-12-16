import path from "node:path";
import { runShellCommand } from "../shell-run.js";
import type { Defect, RequirementState, Role, Severity, Stage } from "../types.js";
import { ROLE, STAGE_META } from "../constants.js";
import {
  loadState,
  nextDefectId,
  nextEvidenceId,
  requirementDir,
  resolveRequirementId,
  withState,
} from "../store.js";
import {
  atomicWrite,
  nowIso,
  sha256,
  truncate,
} from "../util.js";
import {
  codeFingerprint,
  createBranch,
  currentBranch,
  git,
  head,
  isGitRepo,
  isWorkingTreeClean,
} from "../git.js";
import { assertLeadSession, assertRole, assertStage } from "./common.js";
import {
  missingRequiredCommands,
  validateVerificationCommands,
} from "../config-check.js";
import { nfrIndicatorsFor } from "../gates.js";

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
function formatTarget(target: string): string {
  const value = target.trim();
  if (!value) throw new Error("targeted 的每个测试目标都不能为空。");
  if (/[\r\n\0]/.test(value)) {
    throw new Error(`测试目标包含非法控制字符：${JSON.stringify(value)}`);
  }
  if (/^[A-Za-z0-9_./:@\\-]+$/.test(value)) return value;
  if (/["%^&|<>()`$;!*?{}\[\]]/.test(value)) {
    throw new Error(
      `测试目标包含不安全的 shell 字符：${JSON.stringify(value)}。请只传测试路径/名称。`,
    );
  }
  return `"${value}"`;
}

/** Substitute `{targets}` (or append targets when the command has no placeholder). */
export function applyTargets(command: string, targets: string[]): string {
  if (targets.length === 0) {
    throw new Error("scope=targeted 需要非空的 targets（受影响测试路径/名称）。");
  }
  const rendered = targets.map(formatTarget).join(" ");
  return command.includes("{targets}")
    ? command.split("{targets}").join(rendered)
    : `${command} ${rendered}`;
}

async function runConfiguredCommands(
  state: RequirementState,
  names: string[],
  baseline: boolean,
  extra: VerifyRunExtra = {},
): Promise<Array<{ id: string; name: string; exitCode: number; command: string }>> {
  const results: Array<{ id: string; name: string; exitCode: number; command: string }> = [];
  for (const name of names) {
    const configured = state.config.commands[name];
    if (!configured) {
      throw new Error(
        `未配置 ${name} 命令。已配置：${Object.keys(state.config.commands).join("、") || "(无)"}。请由主控调用 req_config。`,
      );
    }
    const targeted = extra.targeted === true || name === "targeted";
    const command = targeted ? applyTargets(configured, extra.targets ?? []) : configured;
    const id = nextEvidenceId(state);
    const result = await runShell(command, state.codeDir);
    const fingerprint = state.baseCommit
      ? codeFingerprint(state.codeDir, state.baseCommit)
      : codeFingerprint(state.codeDir);
    const kind = targeted ? "targeted" : name;
    const scope: "targeted" | "global" | undefined = targeted
      ? "targeted"
      : extra.scope ?? (name === "functional" || name === "test" ? "global" : undefined);
    const logPath = path.join(requirementDir(state.controlDir, state.id), "evidence", `${id}-${kind}.log`);
    const log = [
      `# ${kind}`,
      `command: ${command}`,
      `cwd: ${state.codeDir}`,
      `scope: ${scope ?? "(未标注)"}`,
      ...(targeted ? [`targets: ${(extra.targets ?? []).join(" ")}`] : []),
      ...(extra.defectId ? [`defectId: ${extra.defectId}`] : []),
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
    atomicWrite(logPath, log);
    state.evidence.push({
      id,
      kind,
      command,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      at: nowIso(),
      logPath,
      logHash: sha256(log),
      fingerprint,
      baseline,
      summary: truncate(
        `exit=${result.exitCode} ${result.stdout.slice(-500)} ${result.stderr.slice(-500)}`,
        1200,
      ),
      ...(scope ? { scope } : {}),
      ...(targeted ? { targets: [...new Set(extra.targets ?? [])] } : {}),
      ...(extra.defectId ? { defectId: extra.defectId } : {}),
    });
    state.codeFingerprint = fingerprint;
    results.push({ id, name: kind, exitCode: result.exitCode, command });
  }
  return results;
}

export async function startDevelopment(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: {
    requirementId?: string;
    baselineExpectedFailures?: string[];
    baselineReason?: string;
  },
): Promise<string> {
  assertRole(context, [ROLE.developer, ROLE.lead]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  return withState(
    controlDir,
    id,
    { actor: context.agent, action: "development.start" },
    async (state) => {
      if (context.agent === ROLE.lead) assertLeadSession(state, context);
      assertStage(state, ["development"]);
      if (!isGitRepo(state.codeDir)) {
        throw new Error(
          `代码目录不是 git 仓库：${state.codeDir}（需求创建时未初始化，请重新创建需求或手动 git init）`,
        );
      }
      if (state.developmentStartedAt) {
        return [
          `开发已经开始：${state.developmentStartedAt}`,
          `- 分支：${state.branch}`,
          `- base：${state.baseCommit}`,
          "如需重新记录基线，请先确认当前状态。",
        ].join("\n");
      }
      if (!isWorkingTreeClean(state.codeDir)) {
        throw new Error("工作区不干净。请先提交或清理未提交改动，再开始开发。");
      }
      // IMP-0027: self-check verification configuration before running any baseline command.
      const missing = missingRequiredCommands(state.config.commands);
      const configErrors = validateVerificationCommands(state.config.commands, state.codeDir);
      if (missing.length > 0 || configErrors.length > 0) {
        state.baselineTriage = {
          completed: false,
          configOk: false,
          failures: [],
          reason: [...missing, ...configErrors].join("；"),
          triagedAt: nowIso(),
        };
        throw new Error(
          `验证配置自检未通过：\n- ${[...missing, ...configErrors].join("\n- ")}`,
        );
      }
      if (!state.baseCommit) {
        state.baseCommit = head(state.codeDir);
        if (state.branch) createBranch(state.codeDir, state.branch);
      } else if (state.branch && currentBranch(state.codeDir) !== state.branch) {
        git(state.codeDir, ["checkout", state.branch]);
      }
      const expectedFailures = new Set(
        (input.baselineExpectedFailures ?? [])
          .map((name) => String(name ?? "").trim())
          .filter(Boolean),
      );
      const reason = input.baselineReason?.trim();
      const commands = Object.keys(state.config.commands);
      const baseline = await runConfiguredCommands(state, commands, true);
      const failures = baseline
        .filter((item) => item.exitCode !== 0)
        .map((item) => {
          const expected = expectedFailures.has(item.name);
          return {
            name: item.name,
            exitCode: item.exitCode,
            expected,
            ...(expected
              ? { reason: reason || "主控标注为预期失败/配置错误" }
              : {}),
          };
        });
      const completed = failures.every((item) => item.expected);
      state.baselineTriage = {
        completed,
        configOk: true,
        failures,
        ...(reason ? { reason } : {}),
        triagedAt: nowIso(),
      };
      if (!completed) {
        return [
          "基线分诊未完成：存在未标注的基线失败。",
          `- 失败命令：${failures.filter((item) => !item.expected).map((item) => `${item.name}(exit=${item.exitCode})`).join("、")}`,
          '请通过 req_dev_start(baselineExpectedFailures=[...], baselineReason="...") 标注预期失败或配置错误后重新执行；开发门禁在基线分诊完成前会阻断。',
          ...baseline.map(
            (item) => `- 基线 ${item.id} ${item.name} exit=${item.exitCode}`,
          ),
        ].join("\n");
      }
      state.developmentStartedAt = nowIso();
      return [
        `已开始开发。`,
        `- 分支：${state.branch}`,
        `- base commit：${state.baseCommit}`,
        `- 基线命令：${commands.length ? commands.join("、") : "无（开发门禁会因缺少命令失败）"}`,
        ...baseline.map(
          (item) =>
            `- 基线 ${item.id} ${item.name} exit=${item.exitCode}${
              failures.some((failure) => failure.name === item.name && failure.expected)
                ? "（预期失败/配置错误已标注）"
                : ""
            }`,
        ),
        "",
        "下一步：实现代码，编写单测与功能测试，然后调用 req_verify。",
      ].join("\n");
    },
  );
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
  const state = loadState(controlDir, id);
  assertVerifyAccess(state, context);
  if (input.scope !== undefined && input.scope !== "targeted" && input.scope !== "global") {
    throw new Error(`非法 scope：${input.scope}（只允许 targeted 或 global）。`);
  }
  const names = input.names ?? [];
  const targetedRequested = input.scope === "targeted" || names.includes("targeted");
  if (!targetedRequested && names.length === 0) {
    throw new Error("至少提供一个要执行的命令名。");
  }
  if (input.defectId) {
    if (!state.defects.some((defect) => defect.id === input.defectId)) {
      throw new Error(`缺陷不存在：${input.defectId}`);
    }
  }
  return withState(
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
    async (current) => {
      assertVerifyAccess(current, context);
      if (targetedRequested) {
        if (!current.config.commands.targeted) {
          throw new Error(
            `未配置 targeted 命令。请由主控调用 req_config(commands={targeted:"..."})（命令可含 {targets} 占位，例如 node --test {targets}）。`,
          );
        }
        const defect = input.defectId
          ? current.defects.find((entry) => entry.id === input.defectId)
          : undefined;
        const explicit = (input.targets ?? []).map((target) => target?.trim()).filter(Boolean) as string[];
        const inferred = defect?.affectedTests?.length ? defect.affectedTests : [];
        const targets = explicit.length > 0 ? explicit : inferred;
        if (targets.length === 0) {
          throw new Error(
            "scope=targeted 需要非空的 targets（受影响测试路径/名称），或传 defectId 且该缺陷已登记 affectedTests。",
          );
        }
        const results = await runConfiguredCommands(current, ["targeted"], false, {
          scope: "targeted",
          targets,
          defectId: input.defectId,
          targeted: true,
        });
        const failed = results.filter((item) => item.exitCode !== 0);
        return [
          `已执行 ${results.length} 个局部回归命令（目标：${targets.join("、")}）。`,
          ...results.map(
            (item) =>
              `- ${item.id} ${item.name}: exit=${item.exitCode} command=${item.command}`,
          ),
          failed.length
            ? `失败 ${failed.length} 个，请修复后重新执行局部回归。`
            : "局部回归命令全部通过。",
        ].join("\n");
      }
      const willRunGlobal =
        input.scope === "global" ||
        names.some((name) => name === "functional" || name === "test");
      if (willRunGlobal) {
        const fingerprint = current.baseCommit
          ? codeFingerprint(current.codeDir, current.baseCommit)
          : codeFingerprint(current.codeDir);
        const preflight = globalVerifyPreflightBlocker(current, fingerprint);
        if (preflight) throw new Error(preflight);
      }
      const results = await runConfiguredCommands(current, names, false, {
        scope: input.scope,
        defectId: input.defectId,
      });
      const failed = results.filter((item) => item.exitCode !== 0);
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
}

/**
 * Semantic scope of one evidence record. Legacy records (no `scope`) infer it from `kind`:
 * functional/test are global; targeted is targeted; records without either field are treated as
 * legacy global evidence (the pre-layering contract).
 */
export function evidenceScope(evidence: {
  kind?: string;
  scope?: "targeted" | "global";
}): "targeted" | "global" | "other" {
  if (evidence.scope === "targeted" || evidence.kind === "targeted") return "targeted";
  if (evidence.scope === "global" || evidence.kind === "functional" || evidence.kind === "test") {
    return "global";
  }
  if (evidence.scope === undefined && evidence.kind === undefined) return "global";
  return "other";
}

function normalizeTarget(value: string): string {
  return value.trim().replace(/\\/g, "/").replace(/^\.\//, "");
}

/** Whether one target argument covers a required test path/name. */
export function targetCovers(targets: string[], required: string): boolean {
  const want = normalizeTarget(required);
  if (!want) return true;
  return targets.some((target) => {
    const value = normalizeTarget(target);
    if (!value) return false;
    return (
      value === want ||
      value.endsWith(`/${want}`) ||
      want.endsWith(`/${value}`) ||
      value.includes(want) ||
      want.includes(value)
    );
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
        item.fingerprint === current &&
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
): string | undefined {
  if (!baseCommit) {
    return "缺少 base commit，无法验证回归。请先在开发入口记录基线（req_dev_start）。";
  }
  const fixedAt = defect.fixedAt ?? "";
  const inRound = (item: RegressionEvidence) =>
    !item.baseline &&
    item.fingerprint === current &&
    (!fixedAt || item.at >= fixedAt);
  if ((defect.impactScope ?? "global") === "local") {
    const localBlocker = localTargetedBlocker(defect, evidence, current);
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
  if (latest.fingerprint !== current) {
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
): string | undefined {
  return defectRegressionLayeredBlocker(defect, latest ? [latest] : [], current, baseCommit);
}

/**
 * Pre-run guard for a global `req_verify`: a local fix must pass targeted evidence first, and the
 * same fix round (fixedAt + current fingerprint) allows only one global run.
 */
export function globalVerifyPreflightBlocker(
  state: RequirementState,
  current: string,
): string | undefined {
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
      const localBlocker = localTargetedBlocker(subject, state.evidence, current);
      if (localBlocker) {
        return `缺陷 ${defect.id} 为局部修复，尚不能执行全局验证：${localBlocker}`;
      }
    }
    const globals = state.evidence.filter(
      (item) =>
        !item.baseline &&
        evidenceScope(item) === "global" &&
        item.fingerprint === current &&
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
  return nfrIndicatorsFor(state).length > 0;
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
  }>,
  current: string,
  required: boolean,
): string | undefined {
  if (!required) return undefined;
  const fixedAt = defect.fixedAt ?? "";
  const valid = evidence.filter(
    (item) =>
      !item.baseline &&
      item.kind === "nfr" &&
      item.exitCode === 0 &&
      item.fingerprint === current &&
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
    action: "add" | "fix" | "verify" | "reject";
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
        const blocker = defectRegressionLayeredBlocker(defect, state.evidence, current, baseCommit);
        if (blocker) throw new Error(blocker);
        const nfrBlocker = defectNfrEvidenceBlocker(
          defect,
          state.evidence,
          current,
          defectRequiresNfrEvidence(state, defect),
        );
        if (nfrBlocker) throw new Error(nfrBlocker);
        defect.status = "verified";
        defect.verifiedBy = context.agent;
        defect.verifiedAt = nowIso();
        const all = [...state.evidence]
          .filter(
            (item) =>
              !item.baseline &&
              item.fingerprint === current &&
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
