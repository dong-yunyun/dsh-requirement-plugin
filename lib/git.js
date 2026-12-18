import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sha256 } from "./util.js";
import { buildIgnoreTemplate, classifyDeliverable, DELIVERABLE_IGNORE_PATTERNS, DELIVERABLE_PATHSPEC_EXCLUDES, deliverableCategoryLabel, isForbiddenDeliverable, renderDeliverableCleanup } from "./deliverables.js";
import { issue } from "./issues.js";
export function git(cwd, args, allowFailure = false) {
    const proc = spawnSync("git", args, {
        cwd,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        env: {
            ...process.env,
            GIT_TERMINAL_PROMPT: "0"
        }
    });
    const result = {
        code: proc.error ? 127 : proc.status ?? 1,
        stdout: (proc.stdout ?? "").trim(),
        stderr: (proc.error?.message ?? proc.stderr ?? "").trim()
    };
    if (!allowFailure && result.code !== 0) {
        throw new Error(`git ${args.join(" ")} 失败：${result.stderr || result.stdout}`);
    }
    return result;
}
function gitRaw(cwd, args) {
    const proc = spawnSync("git", args, {
        cwd,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        env: {
            ...process.env,
            GIT_TERMINAL_PROMPT: "0"
        }
    });
    return proc.stdout ?? "";
}
export function isGitRepo(cwd) {
    try {
        return git(cwd, [
            "rev-parse",
            "--is-inside-work-tree"
        ]).stdout === "true";
    } catch  {
        return false;
    }
}
export function hasHead(cwd) {
    return git(cwd, [
        "rev-parse",
        "--verify",
        "--quiet",
        "HEAD"
    ], true).code === 0;
}
export function appendWorkspaceExcludes(cwd, patterns = DELIVERABLE_IGNORE_PATTERNS) {
    const infoDir = path.join(cwd, ".git", "info");
    mkdirSync(infoDir, {
        recursive: true
    });
    const excludePath = path.join(infoDir, "exclude");
    const existing = existsSync(excludePath) ? readFileSync(excludePath, "utf8") : "";
    const present = new Set(existing.split(/\r?\n/).map((line)=>line.trim()));
    const wanted = [
        ...new Set(patterns)
    ];
    const added = wanted.filter((entry)=>!present.has(entry));
    const already = wanted.filter((entry)=>present.has(entry));
    if (added.length > 0) {
        const separator = existing.length > 0 && !existing.endsWith("\n") ? "\n" : "";
        writeFileSync(excludePath, `${existing}${separator}${added.join("\n")}\n`, "utf8");
    }
    return {
        added,
        already,
        excludePath
    };
}
export function ignoreTemplateSummary() {
    const template = buildIgnoreTemplate();
    return template.groups.map((group)=>`- ${group.label}（${group.id}）：${group.patterns.join("、")}${group.examples.length ? `（示例：${group.examples.join("、")}）` : ""}`).join("\n");
}
export function missingWorkspaceExcludes(cwd) {
    const excludePath = path.join(cwd, ".git", "info", "exclude");
    const existing = existsSync(excludePath) ? readFileSync(excludePath, "utf8") : "";
    const present = new Set(existing.split(/\r?\n/).map((line)=>line.trim()));
    return DELIVERABLE_IGNORE_PATTERNS.filter((entry)=>!present.has(entry));
}
function excludeWorkspaceOutputs(cwd) {
    appendWorkspaceExcludes(cwd);
}
function listZ(cwd, args) {
    return gitRaw(cwd, [
        ...args,
        "-z"
    ]).split("\0").filter((entry)=>entry.length > 0);
}
function chunks(items, size = 200) {
    const out = [];
    for(let index = 0; index < items.length; index += size){
        out.push(items.slice(index, index + size));
    }
    return out;
}
function collectExcludedDeliverables(cwd) {
    const found = [];
    const walk = (relativeDir)=>{
        const absolute = relativeDir ? path.join(cwd, relativeDir) : cwd;
        let entries;
        try {
            entries = readdirSync(absolute, {
                withFileTypes: true
            });
        } catch  {
            return;
        }
        for (const entry of entries){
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
export function ensureGitWorkspace(cwd) {
    let initialized = false;
    if (!isGitRepo(cwd)) {
        git(cwd, [
            "init"
        ]);
        initialized = true;
    }
    if (hasHead(cwd)) return {
        initialized
    };
    excludeWorkspaceOutputs(cwd);
    const trackedForbidden = listZ(cwd, [
        "ls-files"
    ]).filter(isForbiddenDeliverable);
    for (const batch of chunks(trackedForbidden)){
        git(cwd, [
            "rm",
            "--cached",
            "-r",
            "-q",
            "--ignore-unmatch",
            "--",
            ...batch
        ], true);
    }
    const candidates = listZ(cwd, [
        "ls-files",
        "-c",
        "-o",
        "--exclude-standard"
    ]);
    const allowed = candidates.filter((file)=>!isForbiddenDeliverable(file));
    for (const batch of chunks(allowed)){
        git(cwd, [
            "add",
            "-A",
            "--",
            ...batch
        ]);
    }
    const excluded = collectExcludedDeliverables(cwd);
    git(cwd, [
        "-c",
        "commit.gpgsign=false",
        ...identityArgs(cwd),
        "commit",
        "--allow-empty",
        "-m",
        "chore: initialize git workspace for requirement workflow"
    ]);
    return {
        initialized: true,
        baselineCommit: head(cwd),
        excluded
    };
}
const CODE_PATHSPEC = [
    "--",
    ".",
    ":(exclude)docs",
    ":(exclude).rust",
    ":(exclude)vendor",
    ...DELIVERABLE_PATHSPEC_EXCLUDES
];
export function identityArgs(cwd) {
    const name = git(cwd, [
        "config",
        "user.name"
    ], true).stdout;
    const email = git(cwd, [
        "config",
        "user.email"
    ], true).stdout;
    return name && email ? [] : [
        "-c",
        "user.name=DSH Requirement",
        "-c",
        "user.email=requirement@dsh.local"
    ];
}
export function codeHead(cwd) {
    const head = git(cwd, [
        "log",
        "-1",
        "--format=%H",
        ...CODE_PATHSPEC
    ], true).stdout;
    return head || git(cwd, [
        "rev-parse",
        "HEAD"
    ]).stdout;
}
function isIgnoredStatusPath(file) {
    const normalized = file.replace(/\\/g, "/");
    if (normalized === ".requirements" || normalized.startsWith(".requirements/") || normalized === ".opencode" || normalized.startsWith(".opencode/") || normalized === "docs" || normalized === "docs/" || normalized.startsWith("docs/") || normalized === ".codegraph" || normalized === ".codegraph/" || normalized.startsWith(".codegraph/")) {
        return true;
    }
    return isForbiddenDeliverable(normalized);
}
function statusEntriesZ(output) {
    const tokens = output.split("\0");
    const entries = [];
    for(let index = 0; index < tokens.length; index += 1){
        const token = tokens[index];
        if (token.length < 4) continue;
        const code = token.slice(0, 2);
        entries.push({
            code,
            path: token.slice(3)
        });
        if (code.includes("R") || code.includes("C")) index += 1;
    }
    return entries;
}
function significantStatus(cwd) {
    return statusEntriesZ(gitRaw(cwd, [
        "status",
        "--porcelain",
        "-z",
        "--untracked-files=all"
    ])).filter((entry)=>!isIgnoredStatusPath(entry.path)).map((entry)=>`${entry.code} ${entry.path}`).join("\n").trim();
}
export function isWorkingTreeClean(cwd) {
    return significantStatus(cwd).length === 0;
}
export function head(cwd) {
    return git(cwd, [
        "rev-parse",
        "HEAD"
    ]).stdout;
}
export function currentBranch(cwd) {
    return git(cwd, [
        "rev-parse",
        "--abbrev-ref",
        "HEAD"
    ]).stdout;
}
export function branchExists(cwd, branch) {
    return git(cwd, [
        "rev-parse",
        "--verify",
        "--quiet",
        branch
    ], true).code === 0;
}
export function createBranch(cwd, branch) {
    if (!isGitRepo(cwd)) throw new Error(`代码目录不是 git 仓库：${cwd}`);
    if (!isWorkingTreeClean(cwd)) {
        throw new Error("代码目录工作区不干净。请先提交或清理未提交改动，再创建需求分支。");
    }
    if (branchExists(cwd, branch)) {
        throw new Error(`分支已存在：${branch}`);
    }
    git(cwd, [
        "checkout",
        "-b",
        branch
    ]);
}
export function changedFiles(cwd, base) {
    const output = git(cwd, [
        "diff",
        "--name-only",
        `${base}..HEAD`,
        ...CODE_PATHSPEC
    ]).stdout;
    return output.split("\n").map((line)=>line.trim()).filter(Boolean);
}
export function changedFilesAll(cwd, base) {
    const result = git(cwd, [
        "diff",
        "--name-only",
        "-z",
        "--diff-filter=ACMR",
        `${base}..HEAD`,
        "--",
        "."
    ], true);
    if (result.code !== 0) return [];
    return result.stdout.split("\0").map((file)=>file.trim()).filter(Boolean);
}
export function codeFingerprint(cwd, base) {
    const currentHead = codeHead(cwd);
    const branch = currentBranch(cwd);
    const diff = base ? git(cwd, [
        "diff",
        "--binary",
        `${base}..HEAD`,
        ...CODE_PATHSPEC
    ], true).stdout : "";
    const dirty = significantStatus(cwd);
    return sha256(JSON.stringify({
        currentHead,
        branch,
        base: base ?? "",
        diff,
        dirty
    }));
}
export function baseFingerprint(cwd) {
    return codeFingerprint(cwd);
}
function isTestPath(file) {
    const normalized = file.replace(/\\/g, "/");
    return /(^|\/)(tests?|__tests__|spec)\//.test(normalized) || /\.(test|spec)\.[a-zA-Z0-9]+$/.test(normalized);
}
export function reviewScopeFingerprint(cwd, base, files) {
    const sorted = [
        ...new Set(files)
    ].sort();
    if (sorted.length === 0) return "no-review-scope";
    const entries = sorted.map((file)=>{
        const diff = git(cwd, [
            "diff",
            "--binary",
            `${base}..HEAD`,
            "--",
            file
        ], true).stdout;
        let content;
        try {
            content = readFileSync(path.join(cwd, file), "utf8");
        } catch  {
            content = "<absent>";
        }
        return `${file}\n${sha256(diff)}\n${sha256(content)}`;
    });
    return sha256(entries.join("\n---\n"));
}
export function testCodeFingerprint(cwd, base) {
    const files = changedFiles(cwd, base).filter(isTestPath);
    if (files.length === 0) return "no-test-code";
    const chunks = files.map((file)=>{
        const content = git(cwd, [
            "show",
            `HEAD:${file}`
        ], true).stdout;
        return `${file}\n${content}`;
    });
    return sha256(chunks.join("\n---\n"));
}
export function diffStat(cwd, base) {
    return git(cwd, [
        "diff",
        "--stat",
        `${base}..HEAD`,
        ...CODE_PATHSPEC
    ], true).stdout;
}
export function commitSummary(cwd, base) {
    return git(cwd, [
        "log",
        "--oneline",
        `${base}..HEAD`,
        ...CODE_PATHSPEC
    ], true).stdout;
}
export function auditGitDeliverables(codeDir, baseCommit, options = {}) {
    const full = options.full === true;
    const found = new Map();
    const warnings = [];
    const add = (file, source)=>{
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
            sources: new Set([
                source
            ])
        });
    };
    if (!isGitRepo(codeDir)) {
        return {
            violations: [],
            blockers: [],
            warnings,
            full
        };
    }
    if (baseCommit) {
        const diff = git(codeDir, [
            "diff",
            "--name-only",
            "-z",
            "--diff-filter=ACMR",
            `${baseCommit}..HEAD`,
            "--",
            "."
        ], true);
        if (diff.code !== 0) {
            warnings.push(`无法读取 base..HEAD 变更以审计交付产物：${diff.stderr || diff.stdout}`);
        } else {
            for (const file of diff.stdout.split("\0").filter(Boolean))add(file, "diff");
        }
    }
    const staged = git(codeDir, [
        "diff",
        "--cached",
        "--name-only",
        "-z",
        "--diff-filter=ACMR"
    ], true);
    if (staged.code === 0) {
        for (const file of staged.stdout.split("\0").filter(Boolean))add(file, "staged");
    }
    if (full) {
        for (const file of listZ(codeDir, [
            "ls-files"
        ]))add(file, "tracked");
    }
    const violations = [];
    const blockers = [];
    const issues = [];
    for (const [file, entry] of found){
        const categoryLabel = deliverableCategoryLabel(entry.category);
        const where = [
            entry.sources.has("diff") ? "base..HEAD 改动包含" : "",
            entry.sources.has("staged") ? "已暂存（index）" : "",
            entry.sources.has("tracked") ? "仓库已追踪" : ""
        ].filter(Boolean).join("且");
        const value = issue("ERR-GIT-001", {
            where,
            categoryLabel,
            file,
            label: entry.label,
            rule: entry.rule
        }, file);
        const baseMessage = value.message;
        const violation = {
            path: file,
            category: entry.category,
            categoryLabel,
            label: entry.label,
            rule: entry.rule,
            sources: [
                ...entry.sources
            ].sort(),
            message: baseMessage
        };
        violations.push(violation);
        issues.push(value);
        blockers.push(violation.message);
    }
    const cleanup = renderDeliverableCleanup(violations, codeDir);
    for(let index = 0; index < violations.length; index += 1){
        const violation = violations[index];
        const original = issues[index];
        const message = `${violation.message}\n${cleanup}`;
        violation.message = message;
        blockers[index] = message;
        if (original) {
            original.message = `${original.message}\n${cleanup}`;
        }
    }
    return issues.length > 0 ? {
        violations,
        blockers,
        warnings,
        issues,
        full
    } : {
        violations,
        blockers,
        warnings,
        full
    };
}
export function auditAllTrackedDeliverables(codeDir) {
    return auditGitDeliverables(codeDir, undefined, {
        full: true
    });
}
