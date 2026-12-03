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

async function runConfiguredCommands(
  state: RequirementState,
  names: string[],
  baseline: boolean,
): Promise<Array<{ id: string; name: string; exitCode: number; command: string }>> {
  const results: Array<{ id: string; name: string; exitCode: number; command: string }> = [];
  for (const name of names) {
    const command = state.config.commands[name];
    if (!command) {
      throw new Error(
        `未配置 ${name} 命令。已配置：${Object.keys(state.config.commands).join("、") || "(无)"}。请由主控调用 req_config。`,
      );
    }
    const id = nextEvidenceId(state);
    const result = await runShell(command, state.codeDir);
    const fingerprint = state.baseCommit
      ? codeFingerprint(state.codeDir, state.baseCommit)
      : codeFingerprint(state.codeDir);
    const logPath = path.join(requirementDir(state.controlDir, state.id), "evidence", `${id}-${name}.log`);
    const log = [
      `# ${name}`,
      `command: ${command}`,
      `cwd: ${state.codeDir}`,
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
      kind: name,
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
    });
    state.codeFingerprint = fingerprint;
    results.push({ id, name, exitCode: result.exitCode, command });
  }
  return results;
}

export async function startDevelopment(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: { requirementId?: string },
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
      if (!state.baseCommit) {
        state.baseCommit = head(state.codeDir);
        if (state.branch) createBranch(state.codeDir, state.branch);
      } else if (state.branch && currentBranch(state.codeDir) !== state.branch) {
        git(state.codeDir, ["checkout", state.branch]);
      }
      state.developmentStartedAt = nowIso();
      const commands = Object.keys(state.config.commands);
      const baseline = commands.length
        ? await runConfiguredCommands(state, commands, true)
        : [];
      return [
        `已开始开发。`,
        `- 分支：${state.branch}`,
        `- base commit：${state.baseCommit}`,
        `- 基线命令：${commands.length ? commands.join("、") : "无（开发门禁会因缺少命令失败）"}`,
        ...baseline.map(
          (item) => `- 基线 ${item.id} ${item.name} exit=${item.exitCode}`,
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
  input: { requirementId?: string; names: string[] },
): Promise<string> {
  assertRole(context, [ROLE.developer, ROLE.tester]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  const state = loadState(controlDir, id);
  assertVerifyAccess(state, context);
  if (!input.names?.length) throw new Error("至少提供一个要执行的命令名。");
  return withState(
    controlDir,
    id,
    {
      actor: context.agent,
      action: "verify.run",
      detail: { names: input.names },
    },
    async (current) => {
      assertVerifyAccess(current, context);
      const results = await runConfiguredCommands(current, input.names, false);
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
}

/** The subset of a verification evidence record the regression check needs. */
export interface RegressionEvidence {
  id: string;
  exitCode: number;
  fingerprint: string;
  at: string;
}

/**
 * Blocker text for `req_defect(action="verify")`.
 *
 * A fixed defect may only be verified after a functional/test run that (a) exists, (b) exited 0,
 * (c) was taken from the current code fingerprint, and (d) happened after the fix. The checks are
 * ordered so the caller reports the first actionable problem; `undefined` means the evidence
 * qualifies. Pure, so the ordering and wording are unit-tested directly.
 */
export function defectRegressionBlocker(
  defect: DefectRegressionSubject,
  latest: RegressionEvidence | undefined,
  current: string,
  baseCommit?: string,
): string | undefined {
  if (!baseCommit) {
    return "缺少 base commit，无法验证回归。请先在开发入口记录基线（req_dev_start）。";
  }
  if (!latest) {
    return `缺陷 ${defect.id} 验证前必须先运行回归：req_verify(names=["functional"])。`;
  }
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
        if (defect.status !== "open") {
          throw new Error(`缺陷 ${defect.id} 当前状态是 ${defect.status}，不能标记修复。`);
        }
        defect.status = "fixed";
        defect.fixedBy = context.agent;
        defect.fixNote = input.note?.trim();
        defect.fixedAt = nowIso();
        return `缺陷 ${defect.id} 已标记修复，等待测试验证。`;
      }
      if (input.action === "verify") {
        if (defect.status !== "fixed") {
          throw new Error(`缺陷 ${defect.id} 当前状态是 ${defect.status}，不能验证。`);
        }
        // A fix is not a fix until the regression suite has been re-run against the current code:
        // the latest post-fix functional/test evidence must exist, pass, and match the fingerprint.
        const baseCommit = state.baseCommit;
        let current = "";
        if (baseCommit) {
          try {
            current = codeFingerprint(state.codeDir, baseCommit);
          } catch (error) {
            throw new Error(`无法计算代码指纹，不能验证回归：${(error as Error).message}`);
          }
        }
        const latest = state.evidence
          .filter((item) => !item.baseline && (item.kind === "functional" || item.kind === "test"))
          .at(-1);
        const blocker = defectRegressionBlocker(defect, latest, current, baseCommit);
        if (blocker) throw new Error(blocker);
        defect.status = "verified";
        defect.verifiedBy = context.agent;
        defect.verifiedAt = nowIso();
        return `缺陷 ${defect.id} 已验证关闭（回归证据 ${latest?.id ?? "无"}）。`;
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
