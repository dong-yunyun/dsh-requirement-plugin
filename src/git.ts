import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sha256 } from "./util.js";
import {
  buildIgnoreTemplate,
  classifyDeliverable,
  DELIVERABLE_IGNORE_PATTERNS,
  DELIVERABLE_PATHSPEC_EXCLUDES,
  deliverableCategoryLabel,
  isForbiddenDeliverable,
  renderDeliverableCleanup,
} from "./deliverables.js";
import { issue, type ValidationIssue } from "./issues.js";

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface GitWorkspaceInfo {
  initialized: boolean;
  baselineCommit?: string;
  /** Process/result artifacts found before the baseline commit; kept local, never committed. */
  excluded?: string[];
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

/**
 * Keep workflow-generated process/result artifacts out of the baseline commit without touching the
 * project's `.gitignore`. `.git/info/exclude` is per-clone and local; the pattern list comes from
 * the shared deliverable classifier (one source of truth for staging, status and audits).
 */
/**
 * Safely append ignore patterns (default: the classifier's patterns) to `<cwd>/.git/info/exclude`.
 * Idempotent, never touches `.gitignore`, never stages/commits and never deletes local files.
 * Works for existing repositories too when called explicitly (req_scaffold / migrate-ignore).
 */
export function appendWorkspaceExcludes(
  cwd: string,
  patterns: string[] = DELIVERABLE_IGNORE_PATTERNS,
): { added: string[]; already: string[]; excludePath: string } {
  const infoDir = path.join(cwd, ".git", "info");
  mkdirSync(infoDir, { recursive: true });
  const excludePath = path.join(infoDir, "exclude");
  const existing = existsSync(excludePath) ? readFileSync(excludePath, "utf8") : "";
  const present = new Set(existing.split(/\r?\n/).map((line) => line.trim()));
  const wanted = [...new Set(patterns)];
  const added = wanted.filter((entry) => !present.has(entry));
  const already = wanted.filter((entry) => present.has(entry));
  if (added.length > 0) {
    const separator = existing.length > 0 && !existing.endsWith("\n") ? "\n" : "";
    writeFileSync(excludePath, `${existing}${separator}${added.join("\n")}\n`, "utf8");
  }
  return { added, already, excludePath };
}

/** Grouped template summary for output/AGENTS (single source: DELIVERABLE_RULES). */
export function ignoreTemplateSummary(): string {
  const template = buildIgnoreTemplate();
  return template.groups
    .map(
      (group) =>
        `- ${group.label}（${group.id}）：${group.patterns.join("、")}${group.examples.length ? `（示例：${group.examples.join("、")}）` : ""}`,
    )
    .join("\n");
}

/** `.git/info/exclude` patterns that are still missing for this repository (read-only). */
export function missingWorkspaceExcludes(cwd: string): string[] {
  const excludePath = path.join(cwd, ".git", "info", "exclude");
  const existing = existsSync(excludePath) ? readFileSync(excludePath, "utf8") : "";
  const present = new Set(existing.split(/\r?\n/).map((line) => line.trim()));
  return DELIVERABLE_IGNORE_PATTERNS.filter((entry) => !present.has(entry));
}

function excludeWorkspaceOutputs(cwd: string): void {
  appendWorkspaceExcludes(cwd);
}

function listZ(cwd: string, args: string[]): string[] {
  return gitRaw(cwd, [...args, "-z"])
    .split("\0")
    .filter((entry) => entry.length > 0);
}

function chunks<T>(items: T[], size = 200): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    out.push(items.slice(index, index + size));
  }
  return out;
}

/**
 * Walk the working tree and report pre-existing forbidden deliverables. Matched directories are
 * not descended into, so a huge `node_modules/` or `tests/evidence/` stays cheap.
 */
function collectExcludedDeliverables(cwd: string): string[] {
  const found: string[] = [];
  const walk = (relativeDir: string): void => {
    const absolute = relativeDir ? path.join(cwd, relativeDir) : cwd;
    let entries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
    try {
      entries = readdirSync(absolute, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const relative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      if (relative === ".git") continue;
      if (entry.isDirectory()) {
        if (isForbiddenDeliverable(`${relative}/`)) {
          found.push(`${relative}/`);
          continue;
        }
        walk(relative);
      } else if (entry.isFile() && isForbiddenDeliverable(relative)) {
        found.push(relative);
      }
    }
  };
  walk("");
  return found.sort();
}

/**
 * Make `cwd` a usable git workspace for the workflow: initialize the repository when absent, and
 * create one baseline commit when it has no HEAD so `head()`, `createBranch()` and `base..HEAD`
 * diffs work. An existing repository with commits is left untouched.
 *
 * The baseline only stages files the deliverable classifier allows: pre-existing process/result
 * artifacts (evidence, coverage, logs, node_modules, build outputs, ...) stay on disk but are kept
 * out of the index and reported through `excluded`.
 */
export function ensureGitWorkspace(cwd: string): GitWorkspaceInfo {
  let initialized = false;
  if (!isGitRepo(cwd)) {
    git(cwd, ["init"]);
    initialized = true;
  }
  if (hasHead(cwd)) return { initialized };
  excludeWorkspaceOutputs(cwd);

  // Tracked/index entries that are forbidden are unstaged rather than deleted from disk.
  const trackedForbidden = listZ(cwd, ["ls-files"]).filter(isForbiddenDeliverable);
  for (const batch of chunks(trackedForbidden)) {
    git(cwd, ["rm", "--cached", "-r", "-q", "--ignore-unmatch", "--", ...batch], true);
  }
  // Untracked non-ignored files plus index entries; only classifier-allowed paths are staged.
  const candidates = listZ(cwd, ["ls-files", "-c", "-o", "--exclude-standard"]);
  const allowed = candidates.filter((file) => !isForbiddenDeliverable(file));
  for (const batch of chunks(allowed)) {
    git(cwd, ["add", "-A", "--", ...batch]);
  }
  const excluded = collectExcludedDeliverables(cwd);
  git(cwd, [
    "-c",
    "commit.gpgsign=false",
    ...identityArgs(cwd),
    "commit",
    "--allow-empty",
    "-m",
    "chore: initialize git workspace for requirement workflow",
  ]);
  return { initialized: true, baselineCommit: head(cwd), excluded };
}

/**
 * Pathspec that keeps process/result artifacts out of every code-oriented git query.
 *
 * Besides the requirement document mirror (`docs/<id>/` and the whole `docs/` tree), root-level
 * `.rust/`/`vendor/` caches and every classifier-forbidden path (test evidence, coverage, logs,
 * node_modules, build outputs, ...) are excluded. Root `.rust`/`vendor` only: a nested
 * `foo/vendor/...` path is still ordinary code. Consequence: a commit that only touches forbidden
 * deliverables is invisible to `changedFiles`, `codeHead`, `codeFingerprint`, `diffStat` and
 * `commitSummary`; only real deliverables move the code fingerprint.
 */
const CODE_PATHSPEC = [
  "--",
  ".",
  ":(exclude)docs",
  ":(exclude).rust",
  ":(exclude)vendor",
  ...DELIVERABLE_PATHSPEC_EXCLUDES,
];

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

/** Paths that never count as dirty code: docs, workflow state and forbidden deliverables. */
function isIgnoredStatusPath(file: string): boolean {
  const normalized = file.replace(/\\/g, "/");
  if (
    normalized === ".requirements" ||
    normalized.startsWith(".requirements/") ||
    normalized === ".opencode" ||
    normalized.startsWith(".opencode/") ||
    normalized === "docs" ||
    normalized === "docs/" ||
    normalized.startsWith("docs/") ||
    normalized === ".codegraph" ||
    normalized === ".codegraph/" ||
    normalized.startsWith(".codegraph/")
  ) {
    return true;
  }
  return isForbiddenDeliverable(normalized);
}

/**
 * Parse `git status --porcelain -z` output into `{ code, path }` entries.
 *
 * `-z` disables `core.quotePath` escaping entirely: paths are emitted verbatim (UTF-8, spaces and
 * special characters included) separated by NUL, so non-ASCII names such as `src/中文.ts` are
 * compared against the classifier without octal unescaping. Rename/copy entries carry the new path
 * in the status field and the original path in the next NUL token.
 */
function statusEntriesZ(output: string): Array<{ code: string; path: string }> {
  const tokens = output.split("\0");
  const entries: Array<{ code: string; path: string }> = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.length < 4) continue;
    const code = token.slice(0, 2);
    entries.push({ code, path: token.slice(3) });
    if (code.includes("R") || code.includes("C")) index += 1;
  }
  return entries;
}

function significantStatus(cwd: string): string {
  // `--untracked-files=all` keeps nested evidence paths visible instead of collapsing them to a
  // parent directory such as `?? tests/`, so the classifier can ignore them precisely. `-z` keeps
  // non-ASCII / special-character paths verbatim instead of git's quoted octal escapes.
  return statusEntriesZ(gitRaw(cwd, ["status", "--porcelain", "-z", "--untracked-files=all"]))
    .filter((entry) => !isIgnoredStatusPath(entry.path))
    .map((entry) => `${entry.code} ${entry.path}`)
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

/**
 * Every path changed in `base..HEAD` (added/copied/modified/renamed), without the code pathspec.
 * Used by review scope so excluded third-party/process/result deliverables can be listed in the
 * review material's excluded section instead of silently disappearing.
 */
export function changedFilesAll(cwd: string, base: string): string[] {
  const result = git(
    cwd,
    ["diff", "--name-only", "-z", "--diff-filter=ACMR", `${base}..HEAD`, "--", "."],
    true,
  );
  if (result.code !== 0) return [];
  return result.stdout
    .split("\0")
    .map((file) => file.trim())
    .filter(Boolean);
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

/**
 * Fingerprint of an explicit file set: committed diff against `base` plus the current working-tree
 * content. Used for review-scope hashes so changes outside the review target (third-party, lock
 * files, evidence, docs, tests in a code review) never invalidate an existing review, while any
 * change inside the target does.
 */
export function reviewScopeFingerprint(cwd: string, base: string, files: string[]): string {
  const sorted = [...new Set(files)].sort();
  if (sorted.length === 0) return "no-review-scope";
  const entries = sorted.map((file) => {
    const diff = git(cwd, ["diff", "--binary", `${base}..HEAD`, "--", file], true).stdout;
    let content: string;
    try {
      content = readFileSync(path.join(cwd, file), "utf8");
    } catch {
      content = "<absent>";
    }
    return `${file}\n${sha256(diff)}\n${sha256(content)}`;
  });
  return sha256(entries.join("\n---\n"));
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

export interface DeliverableViolation {
  /** Repo-relative path of the forbidden artifact. */
  path: string;
  category: "process" | "output";
  /** Human label of the artifact category (过程产物 / 结果产物). */
  categoryLabel: string;
  label: string;
  rule: string;
  /** Where the artifact was found: committed diff, staged index and/or tracked file (full audit). */
  sources: Array<"diff" | "staged" | "tracked">;
  message: string;
}

export interface DeliverableAudit {
  violations: DeliverableViolation[];
  blockers: string[];
  warnings: string[];
  issues?: ValidationIssue[];
  /** True when the audit covered the whole repository (`req_doctor --full` / migration). */
  full?: boolean;
}

/**
 * Audit the repository for forbidden deliverables.
 *
 * Default (gate) scope is requirement-scoped (TODO #36 / E5): only paths changed in `base..HEAD`
 * (full, unfiltered diff — never the code pathspec) and paths staged in the index are inspected.
 * Historical artifacts committed before `base` no longer block unrelated requirements; the
 * whole-repository `git ls-files` hygiene audit is explicit (`full: true`, used by
 * `req_doctor --full` and one-off migration commands).
 *
 * Committed history is never rewritten: findings are blockers that tell the caller to
 * `git rm --cached` the artifact (keeping the local file) and flag history cleanup for human
 * arbitration. A deleted artifact is not reported again by the diff (deletions are filtered) once
 * it leaves the index.
 */
export function auditGitDeliverables(
  codeDir: string,
  baseCommit?: string,
  options: { full?: boolean } = {},
): DeliverableAudit {
  const full = options.full === true;
  const found = new Map<
    string,
    {
      category: "process" | "output";
      label: string;
      rule: string;
      sources: Set<"diff" | "staged" | "tracked">;
    }
  >();
  const warnings: string[] = [];

  const add = (file: string, source: "diff" | "staged" | "tracked"): void => {
    const classification = classifyDeliverable(file);
    if (classification.allowed) return;
    const existing = found.get(classification.path);
    if (existing) {
      existing.sources.add(source);
      return;
    }
    found.set(classification.path, {
      category: classification.category ?? "process",
      label: classification.label ?? "过程产物",
      rule: classification.rule ?? "unknown",
      sources: new Set([source]),
    });
  };

  if (!isGitRepo(codeDir)) {
    return { violations: [], blockers: [], warnings, full };
  }

  if (baseCommit) {
    const diff = git(
      codeDir,
      ["diff", "--name-only", "-z", "--diff-filter=ACMR", `${baseCommit}..HEAD`, "--", "."],
      true,
    );
    if (diff.code !== 0) {
      warnings.push(`无法读取 base..HEAD 变更以审计交付产物：${diff.stderr || diff.stdout}`);
    } else {
      for (const file of diff.stdout.split("\0").filter(Boolean)) add(file, "diff");
    }
  }
  // Staged (index) changes not yet committed are new content of this requirement too.
  const staged = git(codeDir, ["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"], true);
  if (staged.code === 0) {
    for (const file of staged.stdout.split("\0").filter(Boolean)) add(file, "staged");
  }
  if (full) {
    for (const file of listZ(codeDir, ["ls-files"])) add(file, "tracked");
  }

  const violations: DeliverableViolation[] = [];
  const blockers: string[] = [];
  const issues: ValidationIssue[] = [];
  for (const [file, entry] of found) {
    const categoryLabel = deliverableCategoryLabel(entry.category);
    const where = [
      entry.sources.has("diff") ? "base..HEAD 改动包含" : "",
      entry.sources.has("staged") ? "已暂存（index）" : "",
      entry.sources.has("tracked") ? "仓库已追踪" : "",
    ]
      .filter(Boolean)
      .join("且");
    const value = issue(
      "ERR-GIT-001",
      { where, categoryLabel, file, label: entry.label, rule: entry.rule },
      file,
    );
    const baseMessage = value.message;
    const violation: DeliverableViolation = {
      path: file,
      category: entry.category,
      categoryLabel,
      label: entry.label,
      rule: entry.rule,
      sources: [...entry.sources].sort(),
      message: baseMessage,
    };
    violations.push(violation);
    issues.push(value);
    blockers.push(violation.message);
  }
  // Append the unified copy-paste cleanup block once per violation (single text source).
  const cleanup = renderDeliverableCleanup(violations, codeDir);
  for (let index = 0; index < violations.length; index += 1) {
    const violation = violations[index];
    const original = issues[index];
    const message = `${violation.message}\n${cleanup}`;
    violation.message = message;
    blockers[index] = message;
    if (original) {
      original.message = `${original.message}\n${cleanup}`;
    }
  }
  return issues.length > 0
    ? { violations, blockers, warnings, issues, full }
    : { violations, blockers, warnings, full };
}

/** Whole-repository tracked-deliverable hygiene audit (`req_doctor --full` / migration). */
export function auditAllTrackedDeliverables(codeDir: string): DeliverableAudit {
  return auditGitDeliverables(codeDir, undefined, { full: true });
}
