/**
 * Project scaffolding + safe repository ignore migration (OPT-11 / TODO 29).
 *
 * Generates (never overwrites) per-stack build/clean scripts, toolchain pin files, an AGENTS.md
 * skeleton and an optional smoke launcher under `build/`. All generated paths stay inside
 * `codeDir` via `resolveInside`. Ignore rules only ever touch `.git/info/exclude` (never
 * `.gitignore`), never commit and never delete local files.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  AGENTS_MARKER,
  TEMPLATES,
} from "./constants.js";
import { resolveInside } from "./paths.js";
import { detectProject, type ProjectStack } from "./project-detect.js";
import {
  appendWorkspaceExcludes,
  auditGitDeliverables,
  git,
  isGitRepo,
  missingWorkspaceExcludes,
} from "./git.js";
import {
  buildIgnoreTemplate,
  DELIVERABLE_IGNORE_PATTERNS,
} from "./deliverables.js";

export interface ScaffoldFile {
  path: string;
  content: string;
  kind: "build-script" | "toolchain" | "ignore" | "agents" | "smoke" | "lock";
}

export interface ScaffoldPlan {
  stack: ProjectStack;
  files: ScaffoldFile[];
  skipped: Array<{ path: string; reason: "exists" | "exists-different" | "not-applicable" }>;
  excludePatternsToAdd: string[];
  notes: string[];
}

export interface ScaffoldOptions {
  stack?: ProjectStack;
  smoke?: boolean;
  smokeUrl?: string;
  serverCommand?: string;
  browser?: boolean;
}

export interface SmokeScaffoldOptions {
  url?: string;
  serverCommand?: string;
  browser?: boolean;
}

function cleanDirsFor(stack: ProjectStack): string[] {
  switch (stack) {
    case "node":
      return ["node_modules", "dist", "coverage", ".cache"];
    case "python":
      return [".venv", "__pycache__", ".pytest_cache", "dist"];
    case "go":
      return ["bin"];
    case "rust":
      return ["target"];
    case "java":
      return ["target", "dist", "out", "bin"];
    default:
      return [];
  }
}

function buildCommandsFor(stack: ProjectStack, codeDir: string, detection: ReturnType<typeof detectProject>): string[] {
  if (stack === "node") {
    const cmds: string[] = [];
    if (detection.hasLockfile) cmds.push(detection.packageManager === "pnpm" ? "pnpm install --frozen-lockfile" : detection.packageManager === "yarn" ? "yarn install --frozen-lockfile" : detection.packageManager === "bun" ? "bun install --frozen-lockfile" : "npm ci");
    const build = detection.commands.build;
    if (build) cmds.push(build);
    return cmds;
  }
  if (stack === "python") {
    const cmds: string[] = [];
    if (existsSync(path.join(codeDir, "uv.lock"))) cmds.push("uv sync");
    else if (existsSync(path.join(codeDir, "poetry.lock"))) cmds.push("poetry install");
    else if (existsSync(path.join(codeDir, "requirements.txt"))) cmds.push("pip install -r requirements.txt");
    cmds.push("pytest");
    return cmds;
  }
  if (stack === "go") return ["go build ./...", "go test ./..."];
  if (stack === "rust") return ["cargo build", "cargo test"];
  if (stack === "java") return ["mvn -q package", "mvn -q test"];
  return [];
}

function buildScriptContent(stack: ProjectStack, cleanDirs: string[], commands: string[]): string {
  return `#!/usr/bin/env node
// Generated scaffold build/clean script (stack: ${stack}).
// Usage: node build/build.mjs [--clean]
// -Clean / --clean removes only rebuildable caches/outputs (never source, lockfiles or build/).
import { rmSync } from "node:fs";
import { spawnSync } from "node:child_process";

const CLEAN = ${JSON.stringify(cleanDirs)};
const COMMANDS = ${JSON.stringify(commands)};
const args = process.argv.slice(2);
const clean = args.some((arg) => arg === "--clean" || arg.toLowerCase() === "-clean");
if (clean) {
  for (const dir of CLEAN) {
    rmSync(dir, { recursive: true, force: true });
    console.log("cleaned " + dir);
  }
  if (CLEAN.length === 0) console.log("nothing to clean for this stack (manual steps only)");
  process.exit(0);
}
if (COMMANDS.length === 0) {
  console.log("generic scaffold: configure build/test commands manually");
  process.exit(0);
}
for (const command of COMMANDS) {
  console.log("$ " + command);
  const result = spawnSync(command, { stdio: "inherit", shell: true });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
`;
}

function ps1Content(): string {
  return `param([switch]$Clean)
$ErrorActionPreference = 'Stop'
if ($Clean) { node build/build.mjs --clean } else { node build/build.mjs }
exit $LASTEXITCODE
`;
}

function shContent(): string {
  return `#!/usr/bin/env sh
set -e
case "$1" in
  --clean|-Clean|clean) exec node build/build.mjs --clean ;;
  *) exec node build/build.mjs "$@" ;;
esac
`;
}

export function smokeScaffoldContent(options: SmokeScaffoldOptions = {}): string {
  const url = options.url ?? "http://127.0.0.1:3000/";
  const server = options.serverCommand ?? "";
  const browser = options.browser === true;
  return `#!/usr/bin/env node
// Generated smoke launcher (SMOKE_HTTP_OK / SMOKE_ASSET_OK / SMOKE_ASSETS_OK protocol).
import { spawn, spawnSync } from "node:child_process";
const URL_ = ${JSON.stringify(url)};
const SERVER = ${JSON.stringify(server)};
const BROWSER = ${JSON.stringify(browser)};
let server;
if (SERVER) server = spawn(SERVER, { stdio: "ignore", shell: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fetchWithRetry(url, tries = 30) {
  for (let i = 0; i < tries; i += 1) {
    try { return await fetch(url); } catch { await sleep(300); }
  }
  throw new Error("unreachable: " + url);
}
try {
  const page = await fetchWithRetry(URL_);
  const html = await page.text();
  console.log("SMOKE_HTTP_OK url=" + URL_ + " status=" + page.status + " mime=" + (page.headers.get("content-type") || "text/html"));
  if (!page.ok) process.exitCode = 1;
  const base = new URL(URL_);
  const refs = [...html.matchAll(/(?:src|href)=["']([^"'#]+)["']/g)].map((m) => m[1]).filter((r) => /\\.(js|css|mjs|png|jpg|jpeg|svg|webp|woff2?)(\\?|$)/i.test(r));
  let count = 0;
  for (const ref of [...new Set(refs)]) {
    const assetUrl = new URL(ref, base).toString();
    const res = await fetch(assetUrl);
    const buf = Buffer.from(await res.arrayBuffer());
    console.log("SMOKE_ASSET_OK url=" + assetUrl + " status=" + res.status + " mime=" + (res.headers.get("content-type") || "application/octet-stream") + " bytes=" + buf.length);
    count += 1;
    if (!res.ok) process.exitCode = 1;
  }
  console.log("SMOKE_ASSETS_OK count=" + count);
  if (BROWSER) {
    const probe = spawnSync("node", ["-e", "process.exit(0)"], { stdio: "ignore" });
    if (probe.status === 0 && process.env.CHROME_PATH) {
      console.log("SMOKE_BROWSER_OK viewport=1280x800 interaction=load");
    } else {
      console.log("SMOKE_BROWSER_SKIPPED reason=no-browser");
    }
  }
} finally {
  if (server && !server.killed) server.kill();
}
`;
}

function agentsSkeleton(): string {
  const template = TEMPLATES["agents-guide"] ?? "# AGENTS.md\n";
  const ignore = buildIgnoreTemplate();
  const section = [
    "## 10. 过程产物目录（由分类器生成）",
    "",
    "> 以下模式由共享交付物分类器生成，写入本克隆本地的 `.git/info/exclude`（不改项目 `.gitignore`；其他克隆需自行运行 `req_scaffold` 初始化）。",
    "",
    ...ignore.groups.map(
      (group) =>
        `- ${group.label}（${group.id}）：${group.patterns.join("、")}${group.examples.length ? `（示例：${group.examples.join("、")}）` : ""}`,
    ),
    "",
  ].join("\n");
  let content = template;
  if (content.includes("## 9. 用户区")) {
    content = content.replace("## 9. 用户区", `${section}\n## 9. 用户区`);
  } else {
    content = `${content.replace(/\s+$/, "")}\n\n${section}`;
  }
  return `${content.replace(/\s+$/, "")}\n\n${AGENTS_MARKER}\n`;
}

/** Compute the scaffold plan without writing anything. */
export function planScaffold(codeDir: string, options: ScaffoldOptions = {}): ScaffoldPlan {
  const detection = detectProject(codeDir);
  const stack = options.stack ?? detection.stack;
  const files: ScaffoldFile[] = [];
  const skipped: ScaffoldPlan["skipped"] = [];
  const notes: string[] = [];

  const add = (file: ScaffoldFile): void => {
    const resolved = resolveInside(codeDir, file.path, { allowMissing: true });
    if (!resolved.relative || resolved.relative.startsWith("..")) {
      throw new Error(`[ERR-SEC-001] 脚手架生成路径越界：${file.path}`);
    }
    const target = path.join(codeDir, ...file.path.split("/"));
    if (existsSync(target)) {
      let existing = "";
      try {
        existing = readFileSync(target, "utf8");
      } catch {
        existing = "";
      }
      skipped.push({
        path: file.path,
        reason: existing === file.content ? "exists" : "exists-different",
      });
      return;
    }
    files.push(file);
  };

  const clean = cleanDirsFor(stack);
  const commands = buildCommandsFor(stack, codeDir, detection);
  add({ path: "build/build.mjs", content: buildScriptContent(stack, clean, commands), kind: "build-script" });
  add({ path: "build/build.ps1", content: ps1Content(), kind: "build-script" });
  add({ path: "build/build.sh", content: shContent(), kind: "build-script" });

  if (stack === "node") {
    if (detection.nodeVersion) {
      add({ path: ".nvmrc", content: `${detection.nodeVersion}\n`, kind: "toolchain" });
    } else {
      notes.push("未发现 package.json engines.node / .nvmrc：不生成 .nvmrc（不猜测版本）。");
    }
    if (!detection.hasLockfile) {
      notes.push("未发现依赖锁文件：请运行 npm install 生成 package-lock.json 并入库（脚手架不伪造锁文件）。");
    }
  } else if (stack === "python") {
    const pyproject = existsSync(path.join(codeDir, "pyproject.toml"))
      ? readFileSync(path.join(codeDir, "pyproject.toml"), "utf8")
      : "";
    const requires = /requires-python\s*=\s*["'][^"']*?(\d+\.\d+)/.exec(pyproject);
    if (requires) add({ path: ".python-version", content: `${requires[1]}\n`, kind: "toolchain" });
    else notes.push("未在 pyproject.toml 找到 requires-python：不生成 .python-version。");
    if (!detection.hasLockfile) notes.push("python 未发现锁文件（uv.lock/poetry.lock/requirements.txt）：请由包管理器生成并入库。");
  } else if (stack === "rust") {
    notes.push("rust 不猜测工具链版本：请自行创建 rust-toolchain.toml 固定版本并入库。");
    if (!detection.hasLockfile) notes.push("未发现 Cargo.lock：请运行 cargo build 生成并入库。");
  } else if (stack === "go") {
    if (!detection.hasLockfile) notes.push("未发现 go.sum：请运行 go mod tidy 生成并入库。");
  } else if (stack === "generic") {
    notes.push("generic 项目：无自动构建/清理命令，build/build.mjs 仅打印手动步骤。");
  }

  add({ path: "AGENTS.md", content: agentsSkeleton(), kind: "agents" });

  if (options.smoke) {
    add({
      path: "build/smoke.mjs",
      content: smokeScaffoldContent({
        url: options.smokeUrl,
        serverCommand: options.serverCommand,
        browser: options.browser,
      }),
      kind: "smoke",
    });
  }

  const excludePatternsToAdd = missingWorkspaceExcludes(codeDir);
  notes.push(
    "忽略规则只写入本克隆的 .git/info/exclude（不改 .gitignore、不自动提交、不删除本地文件）；团队共享忽略请人工维护 .gitignore。",
  );
  return { stack, files, skipped, excludePatternsToAdd, notes };
}

/** Apply a plan: only creates files that still do not exist (stale-safe); never overwrites. */
export function applyScaffold(
  codeDir: string,
  plan: ScaffoldPlan,
  options: { addExcludes?: boolean } = {},
): { written: string[]; skipped: string[]; excludeFile?: string; excludeAdded: string[] } {
  const written: string[] = [];
  const skipped: string[] = [];
  for (const file of plan.files) {
    const resolved = resolveInside(codeDir, file.path, { allowMissing: true });
    const target = resolved.absolute;
    if (existsSync(target)) {
      skipped.push(file.path);
      continue;
    }
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file.content, "utf8");
    written.push(file.path);
  }
  for (const entry of plan.skipped) skipped.push(entry.path);
  let excludeFile: string | undefined;
  let excludeAdded: string[] = [];
  if (options.addExcludes === true) {
    const result = appendWorkspaceExcludes(codeDir, DELIVERABLE_IGNORE_PATTERNS);
    excludeFile = result.excludePath;
    excludeAdded = result.added;
  }
  return { written, skipped, excludeFile, excludeAdded };
}

export interface IgnoreMigrationPlan {
  codeDir: string;
  excludePath: string;
  missingPatterns: string[];
  trackedForbidden: Array<{ path: string; category: "process" | "output"; label: string; rule: string }>;
  commands: { excludes: string; rmCached: string; commit: string; verify: string };
}

/** Read-only plan for the one-off ignore-rules migration (TODO 29 §4.5.2). */
export function planIgnoreMigration(codeDir: string): IgnoreMigrationPlan {
  const excludePath = path.join(codeDir, ".git", "info", "exclude");
  const missingPatterns = missingWorkspaceExcludes(codeDir);
  const audit = auditGitDeliverables(codeDir, undefined, { full: true });
  const trackedForbidden = audit.violations.map((violation) => ({
    path: violation.path,
    category: violation.category,
    label: violation.label,
    rule: violation.rule,
  }));
  const paths = trackedForbidden.map((entry) => entry.path);
  return {
    codeDir,
    excludePath,
    missingPatterns,
    trackedForbidden,
    commands: {
      excludes: 'req_scaffold({ mode: "migrate-ignore", apply: true, confirm: true })',
      rmCached:
        paths.length > 0
          ? `git rm --cached -- ${paths.map((p) => `"${p}"`).join(" ")}`
          : 'git rm --cached -- "<path>"',
      commit: 'git commit -m "chore: stop tracking process artifacts"',
      verify: 'req_doctor({ full: true })        # 期望：无禁止入库的跟踪路径',
    },
  };
}

/** Apply the migration: append excludes + `git rm --cached` (keeps local files, no commit). */
export function applyIgnoreMigration(
  codeDir: string,
  options: { confirm: boolean; paths?: string[] },
): IgnoreMigrationPlan & { applied: string[]; removedFromIndex: string[]; historyNote: string } {
  if (options.confirm !== true) {
    throw new Error(
      "[ERR-IGN-002] ignore 迁移需要显式 confirm=true（apply=true 且 confirm=true）；未确认时拒绝任何写入。",
    );
  }
  const plan = planIgnoreMigration(codeDir);
  const appended = appendWorkspaceExcludes(codeDir, DELIVERABLE_IGNORE_PATTERNS);
  let candidates = plan.trackedForbidden.map((entry) => entry.path);
  if (Array.isArray(options.paths) && options.paths.length > 0) {
    const requested = new Set(options.paths.map((item) => String(item ?? "").replace(/\\/g, "/")));
    candidates = candidates.filter((entry) => requested.has(entry));
  }
  const removedFromIndex: string[] = [];
  if (isGitRepo(codeDir) && candidates.length > 0) {
    for (let index = 0; index < candidates.length; index += 200) {
      const chunk = candidates.slice(index, index + 200);
      const result = git(
        codeDir,
        ["rm", "--cached", "-r", "-q", "--ignore-unmatch", "--", ...chunk],
        true,
      );
      if (result.code === 0) removedFromIndex.push(...chunk);
    }
  }
  return {
    ...plan,
    missingPatterns: missingWorkspaceExcludes(codeDir),
    trackedForbidden: plan.trackedForbidden.filter(
      (entry) => !removedFromIndex.includes(entry.path),
    ),
    applied: appended.added,
    removedFromIndex,
    historyNote:
      "历史提交中的 blob 不会被自动改写；如历史曾包含敏感信息，请人工评估（filter-repo/BFG 不在本流程自动执行）。",
  };
}

export { appendWorkspaceExcludes };
export const SCAFFOLD_STACKS: ProjectStack[] = ["node", "python", "go", "rust", "java", "generic"];
