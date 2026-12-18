/**
 * Branch / working-tree / HEAD consistency gates (TODO #33 / J8+N2).
 *
 * - `req_verify` may run while dirty, but only on the requirement branch (ERR-GIT-010).
 * - Review/testing/GA delivery exits require the requirement branch, a clean working tree and
 *   evidence whose recorded HEAD (or legacy code fingerprint) matches the current code (ERR-GIT-011).
 * - Legacy requirements (workflowVersion=1) keep the old behaviour with a warning; new requirements
 *   are blocked. `req_verify` branch checking is a safety baseline and applies to every requirement.
 */
import type { Evidence, RequirementState } from "./types.js";
import { issue, type ValidationIssue } from "./issues.js";
import {
  codeFingerprint,
  codeHead,
  currentBranch,
  isGitRepo,
  isWorkingTreeClean,
} from "./git.js";
import { isLegacyRequirement } from "./workflow-version.js";

export interface FlowGateOptions {
  requireClean?: boolean;
  requireHead?: boolean;
}

export interface FlowGateResult {
  blockers: string[];
  warnings: string[];
  issues?: ValidationIssue[];
}

function latestPassingEvidence(state: RequirementState): Evidence | undefined {
  const passing = state.evidence.filter((item) => !item.baseline && item.exitCode === 0);
  if (passing.length === 0) return undefined;
  // Prefer the latest global regression evidence (functional/test); fall back to any passing
  // evidence so legacy/partial states still compare something.
  const globals = passing.filter((item) => item.kind === "functional" || item.kind === "test");
  const pool = globals.length > 0 ? globals : passing;
  return pool.sort((a, b) => a.at.localeCompare(b.at)).at(-1);
}

export function branchAndCleanBlockers(
  state: RequirementState,
  options: FlowGateOptions = {},
): FlowGateResult {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const issues: ValidationIssue[] = [];
  const legacy = isLegacyRequirement(state);
  const add = (
    code: "ERR-GIT-010" | "ERR-GIT-011",
    params: Record<string, string | number>,
    detail: string,
    location: string,
  ): void => {
    const value = issue(code, params, location);
    issues.push(value);
    if (legacy) warnings.push(`旧需求（legacy）仅提示：${value.message}`);
    else blockers.push(value.message);
    void detail;
  };

  if (!isGitRepo(state.codeDir)) {
    const detail = `代码目录不是 git 仓库，无法校验分支/工作区/HEAD：${state.codeDir}`;
    if (legacy) warnings.push(`旧需求（legacy）仅提示：${detail}`);
    else blockers.push(detail);
    return issues.length > 0 ? { blockers, warnings, issues } : { blockers, warnings };
  }

  const current = currentBranch(state.codeDir);
  if (state.branch && current !== state.branch) {
    add(
      "ERR-GIT-010",
      { current, expected: state.branch },
      "branch mismatch",
      "flow-gates",
    );
  }

  if (options.requireClean && !isWorkingTreeClean(state.codeDir)) {
    add(
      "ERR-GIT-011",
      {
        detail:
          "工作区不干净：存在未提交改动，不能交付/推进；允许 dirty 运行 req_verify，但不允许 dirty 交付；请提交所有变更后重试。",
      },
      "dirty working tree",
      "flow-gates",
    );
  }

  if (options.requireHead) {
    const latest = latestPassingEvidence(state);
    if (latest) {
      let headNow: string | undefined;
      try {
        headNow = codeHead(state.codeDir);
      } catch {
        headNow = undefined;
      }
      // TODO 91: in `slots` mode evidence validity is decided by the slot fingerprints (gates),
      // so a later doc/test/evidence-log commit moving HEAD no longer invalidates delivery; the
      // recorded HEAD is kept for audit. Legacy requirements keep the strict HEAD comparison.
      const slotsMode = state.changeFingerprintMode === "slots";
      if (latest.gitHead) {
        if (slotsMode && headNow && latest.gitHead !== headNow) {
          warnings.push(
            `证据 ${latest.id} 记录的 HEAD（${latest.gitHead.slice(0, 12)}）与当前 HEAD（${headNow.slice(0, 12)}）不同；slots 模式以槽位指纹判定证据有效性（仅记录供审计）。`,
          );
        } else if (!slotsMode && headNow && latest.gitHead !== headNow) {
          add(
            "ERR-GIT-011",
            {
              detail: `证据 ${latest.id} 记录的 HEAD（${latest.gitHead.slice(0, 12)}）与当前代码 HEAD（${headNow.slice(0, 12)}）不一致：证据后代码已变化或未提交提交；请提交后重新运行 req_verify 再交付。`,
            },
            "head mismatch",
            "flow-gates",
          );
        }
      } else {
        // Legacy evidence has no gitHead: fall back to comparing the code fingerprint.
        let currentFp: string;
        try {
          currentFp = state.baseCommit
            ? codeFingerprint(state.codeDir, state.baseCommit)
            : codeFingerprint(state.codeDir);
        } catch {
          currentFp = "";
        }
        if (latest.fingerprint && currentFp && latest.fingerprint !== currentFp) {
          add(
            "ERR-GIT-011",
            {
              detail: `证据 ${latest.id} 的代码指纹与当前代码不一致（证据后代码已变化）；请重新运行 req_verify 再交付。`,
            },
            "fingerprint mismatch",
            "flow-gates",
          );
        } else {
          warnings.push(
            `证据 ${latest.id} 无 gitHead（旧证据）：已回退为代码指纹比较并通过；新证据会记录 gitHead/gitBranch。`,
          );
        }
      }
    }
  }

  return issues.length > 0 ? { blockers, warnings, issues } : { blockers, warnings };
}

/** Blocker text for `req_verify` entry: the command must run on the requirement branch. */
export function verifyBranchBlocker(state: RequirementState): string | undefined {
  if (!isGitRepo(state.codeDir)) return undefined;
  if (!state.branch) return undefined;
  let current: string;
  try {
    current = currentBranch(state.codeDir);
  } catch {
    return undefined;
  }
  if (current === state.branch) return undefined;
  return `[ERR-GIT-010] 当前分支 ${current} 不是需求分支 ${state.branch}；请切回需求分支后再执行 req_verify。`;
}
