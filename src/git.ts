import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sha256 } from "./util.js";

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface GitWorkspaceInfo {
  initialized: boolean;
  baselineCommit?: string;
}

export function git(cwd: string, args: string[], allowFailure = false): GitResult {
  const proc = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  const result: GitResult = {
    code: proc.error ? 127 : (proc.status ?? 1),
    stdout: (proc.stdout ?? "").trim(),
    stderr: (proc.error?.message ?? proc.stderr ?? "").trim(),
  };
  if (!allowFailure && result.code !== 0) {
    throw new Error(`git ${args.join(" ")} 失败：${result.stderr || result.stdout}`);
  }
  return result;
}


function gitRaw(cwd: string, args: string[]): string {
  const proc = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return proc.stdout ?? "";
}

export function isGitRepo(cwd: string): boolean {
  try {
    return git(cwd, ["rev-parse", "--is-inside-work-tree"]).stdout === "true";
  } catch {
    return false;
  }
}

export function hasHead(cwd: string): boolean {
  return git(cwd, ["rev-parse", "--verify", "--quiet", "HEAD"], true).code === 0;
}

/** Directories the workflow writes that must never enter the baseline commit. */
const WORKSPACE_EXCLUDES = [".requirements/", ".opencode/", ".codegraph/", "node_modules/"];

/**
 * Keep workflow-generated directories out of the baseline commit without touching `.gitignore`.
 * `.git/info/exclude` is per-clone and local, so an existing project's tracked ignore rules stay
 * the project owner's business.
 */
function excludeWorkspaceOutputs(cwd: string): void {
  const infoDir = path.join(cwd, ".git", "info");
  mkdirSync(infoDir, { recursive: true });
  const excludePath = path.join(infoDir, "exclude");
  const existing = existsSync(excludePath) ? readFileSync(excludePath, "utf8") : "";
  const present = new Set(existing.split(/\r?\n/).map((line) => line.trim()));
  const missing = WORKSPACE_EXCLUDES.filter((entry) => !present.has(entry));
  if (missing.length === 0) return;
  const separator = existing.length > 0 && !existing.endsWith("\n") ? "\n" : "";
  writeFileSync(excludePath, `${existing}${separator}${missing.join("\n")}\n`, "utf8");
}

/**
 * Make `cwd` a usable git workspace for the workflow: initialize the repository when absent, and
 * create one baseline commit when it has no HEAD so `head()`, `createBranch()` and `base..HEAD`
 * diffs work. An existing repository with commits is left untouched.
 */
export function ensureGitWorkspace(cwd: string): GitWorkspaceInfo {
  let initialized = false;
  if (!isGitRepo(cwd)) {
    git(cwd, ["init"]);
    initialized = true;
  }
  if (hasHead(cwd)) return { initialized };
  excludeWorkspaceOutputs(cwd);
  git(cwd, ["add", "-A"]);
  git(cwd, [
    "-c",
    "commit.gpgsign=false",
    ...identityArgs(cwd),
    "commit",
    "--allow-empty",
    "-m",
    "chore: initialize git workspace for requirement workflow",
  ]);
  return { initialized: true, baselineCommit: head(cwd) };
}

/** Pathspec that keeps the versioned document copy out of every code-oriented git query. */
const CODE_PATHSPEC = ["--", ".", ":(exclude)docs"];

/**
 * Extra `-c` arguments supplying a fallback commit identity when the repository (and the user's git
 * config) name no author. Both halves are required: an email without a name still fails the commit.
 */
export function identityArgs(cwd: string): string[] {
  const name = git(cwd, ["config", "user.name"], true).stdout;
  const email = git(cwd, ["config", "user.email"], true).stdout;
  return name && email
    ? []
    : ["-c", "user.name=DSH Requirement", "-c", "user.email=requirement@dsh.local"];
}

/**
 * The last commit that touched a non-document path.
 *
 * `docs/<id>/` commits are document versions, so they must not move the code identity: otherwise a
 * document commit would invalidate every recorded code fingerprint and every code review.
 */
export function codeHead(cwd: string): string {
  const head = git(cwd, ["log", "-1", "--format=%H", ...CODE_PATHSPEC], true).stdout;
  return head || git(cwd, ["rev-parse", "HEAD"]).stdout;
}

function significantStatus(cwd: string): string {
  return gitRaw(cwd, ["status", "--porcelain"])
    .split("\n")
    .filter((line) => {
      const file = line.slice(3).trim();
      return (
        file !== ".requirements" &&
        !file.startsWith(".requirements/") &&
        file !== ".opencode" &&
        !file.startsWith(".opencode/") &&
        file !== "docs" &&
        file !== "docs/" &&
        !file.startsWith("docs/") &&
        file !== ".codegraph" &&
        file !== ".codegraph/" &&
        !file.startsWith(".codegraph/")
      );
    })
    .join("\n")
    .trim();
}

export function isWorkingTreeClean(cwd: string): boolean {
  return significantStatus(cwd).length === 0;
}

export function head(cwd: string): string {
  return git(cwd, ["rev-parse", "HEAD"]).stdout;
}

export function currentBranch(cwd: string): string {
  return git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]).stdout;
}

export function branchExists(cwd: string, branch: string): boolean {
  return git(cwd, ["rev-parse", "--verify", "--quiet", branch], true).code === 0;
}

export function createBranch(cwd: string, branch: string): void {
  if (!isGitRepo(cwd)) throw new Error(`代码目录不是 git 仓库：${cwd}`);
  if (!isWorkingTreeClean(cwd)) {
    throw new Error("代码目录工作区不干净。请先提交或清理未提交改动，再创建需求分支。");
  }
  if (branchExists(cwd, branch)) {
    throw new Error(`分支已存在：${branch}`);
  }
  git(cwd, ["checkout", "-b", branch]);
}

export function changedFiles(cwd: string, base: string): string[] {
  const output = git(cwd, ["diff", "--name-only", `${base}..HEAD`, ...CODE_PATHSPEC]).stdout;
  return output.split("\n").map((line) => line.trim()).filter(Boolean);
}

export function codeFingerprint(cwd: string, base?: string): string {
  const currentHead = codeHead(cwd);
  const branch = currentBranch(cwd);
  const diff = base
    ? git(cwd, ["diff", "--binary", `${base}..HEAD`, ...CODE_PATHSPEC], true).stdout
    : "";
  const dirty = significantStatus(cwd);
  return sha256(JSON.stringify({ currentHead, branch, base: base ?? "", diff, dirty }));
}

export function baseFingerprint(cwd: string): string {
  return codeFingerprint(cwd);
}

function isTestPath(file: string): boolean {
  const normalized = file.replace(/\\/g, "/");
  return (
    /(^|\/)(tests?|__tests__|spec)\//.test(normalized) ||
    /\.(test|spec)\.[a-zA-Z0-9]+$/.test(normalized)
  );
}

export function testCodeFingerprint(cwd: string, base: string): string {
  const files = changedFiles(cwd, base).filter(isTestPath);
  if (files.length === 0) return "no-test-code";
  const chunks = files.map((file) => {
    const content = git(cwd, ["show", `HEAD:${file}`], true).stdout;
    return `${file}\n${content}`;
  });
  return sha256(chunks.join("\n---\n"));
}

export function diffStat(cwd: string, base: string): string {
  return git(cwd, ["diff", "--stat", `${base}..HEAD`, ...CODE_PATHSPEC], true).stdout;
}

export function commitSummary(cwd: string, base: string): string {
  return git(cwd, ["log", "--oneline", `${base}..HEAD`, ...CODE_PATHSPEC], true).stdout;
}
