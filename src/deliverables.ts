// Deliverable hygiene: which repository paths may enter git history, and which are process/result
// artifacts that must stay local.
//
// One rule table is the single source of truth for three consumers:
//   1. `classifyDeliverable` (the classifier) — used by git status cleanliness, staging and audits;
//   2. `DELIVERABLE_PATHSPEC_EXCLUDES` — git pathspec excludes that keep artifacts out of code
//      queries (changed files, fingerprints, diff stat, commit summary, review material);
//   3. `DELIVERABLE_IGNORE_PATTERNS` — patterns appended to `.git/info/exclude` when the workflow
//      initializes a fresh workspace (never the project's `.gitignore`).
//
// Rules match by directory/position, not by bare extension: `tests/evidence/**` is a process
// artifact while `data/golden/**` (including `.png`/`.json` fixtures) stays an ordinary asset.

export type DeliverableCategory =
  | "source"
  | "test"
  | "config"
  | "lockfile"
  | "script"
  | "doc"
  | "process"
  | "output";

export interface DeliverableRule {
  id: string;
  category: "process" | "output";
  label: string;
  /** Globs used by the classifier and emitted as `:(exclude,glob)` git pathspecs. */
  globs: string[];
  /** Patterns appended to `.git/info/exclude` (gitignore syntax). */
  ignore: string[];
}

export interface DeliverableClassification {
  /** Normalised repo-relative path (forward slashes, no trailing slash). */
  path: string;
  kind: DeliverableCategory;
  allowed: boolean;
  category?: "process" | "output";
  rule?: string;
  label?: string;
}

const BINARY_EXTENSIONS = [
  "exe",
  "dll",
  "so",
  "dylib",
  "o",
  "obj",
  "pyc",
  "pyo",
  "class",
  "jar",
  "war",
  "wasm",
];

const ARCHIVE_EXTENSIONS = [
  "zip",
  "tar",
  "gz",
  "tgz",
  "bz2",
  "xz",
  "7z",
  "rar",
  "msi",
  "dmg",
  "pkg",
  "deb",
  "rpm",
  "apk",
  "ipa",
  "nupkg",
  "whl",
];

/**
 * Ordered rule table. Process artifacts are listed before result artifacts so a path such as
 * `tests/evidence/run.log` is attributed to the evidence directory rather than the log extension.
 */
export const DELIVERABLE_RULES: DeliverableRule[] = [
  {
    id: "process.workflow-state",
    category: "process",
    label: "需求流程过程目录",
    globs: ["**/.requirements/**", "**/.opencode/**", "**/.codegraph/**"],
    ignore: [".requirements/", ".opencode/", ".codegraph/"],
  },
  {
    id: "process.requirement-docs",
    category: "process",
    label: "需求文档过程副本",
    globs: ["docs/REQ-*/**"],
    ignore: ["docs/REQ-*/"],
  },
  {
    id: "process.workflow-run-files",
    category: "process",
    label: "需求流程运行状态文件",
    globs: ["**/state.json", "**/events.jsonl", "**/scope-baseline.json"],
    ignore: ["state.json", "events.jsonl", "scope-baseline.json"],
  },
  {
    id: "process.evidence",
    category: "process",
    label: "测试/浏览器证据目录",
    globs: ["**/evidence/**"],
    ignore: ["evidence/", "tests/evidence/", "test/evidence/"],
  },
  {
    id: "process.test-results",
    category: "process",
    label: "测试结果/覆盖率输出目录",
    globs: [
      "**/test-results/**",
      "**/coverage/**",
      "**/htmlcov/**",
      "**/.nyc_output/**",
      "**/playwright-report/**",
      "**/cypress/screenshots/**",
      "**/cypress/videos/**",
    ],
    ignore: [
      "test-results/",
      "coverage/",
      "htmlcov/",
      ".nyc_output/",
      "playwright-report/",
      "cypress/screenshots/",
      "cypress/videos/",
    ],
  },
  {
    id: "process.coverage-reports",
    category: "process",
    label: "生成式覆盖率/测试报告文件",
    globs: ["**/lcov.info", "**/coverage.xml", "**/test-results.xml", "**/junit*.xml"],
    ignore: ["lcov.info", "coverage.xml", "test-results.xml", "junit*.xml"],
  },
  {
    id: "process.caches",
    category: "process",
    label: "依赖/工具链缓存目录",
    globs: [
      "**/node_modules/**",
      ".rust/**",
      ".toolchain/**",
      "vendor/**",
      "**/.cache/**",
      "**/.venv/**",
      "**/__pycache__/**",
      "**/.pytest_cache/**",
      "**/.mypy_cache/**",
    ],
    ignore: [
      "node_modules/",
      "/.rust/",
      "/.toolchain/",
      "/vendor/",
      ".cache/",
      ".venv/",
      "__pycache__/",
      ".pytest_cache/",
      ".mypy_cache/",
    ],
  },
  {
    id: "process.logs-temp",
    category: "process",
    label: "日志/临时文件",
    globs: [
      "**/*.log",
      "**/*.tmp",
      "**/*.temp",
      "**/*.swp",
      "**/*.swo",
      "**/*~",
      "**/.DS_Store",
      "**/.eslintcache",
    ],
    ignore: ["*.log", "*.tmp", "*.temp", "*.swp", "*.swo", "*~", ".DS_Store", ".eslintcache"],
  },
  {
    // Root `build/` is reserved for the build/clean scripts the workflow requires (IMP-0045) and
    // is a tracked source directory; nested `*/build/` trees stay result artifacts. `*/**/build/**`
    // matches any nested build directory but not the root one.
    id: "output.build-dirs",
    category: "output",
    label: "构建/编译输出目录（仓库根 build/ 为构建脚本目录，不计入输出）",
    globs: [
      "**/dist/**",
      "*/**/build/**",
      "**/out/**",
      "**/target/**",
      "**/obj/**",
    ],
    ignore: ["dist/", "*/**/build/", "out/", "target/", "obj/"],
  },
  {
    id: "output.binaries",
    category: "output",
    label: "可执行/二进制产物",
    globs: BINARY_EXTENSIONS.flatMap((ext) => [`**/*.${ext}`, ...(ext === "so" ? ["**/*.so.*"] : [])]),
    ignore: BINARY_EXTENSIONS.flatMap((ext) => [`*.${ext}`, ...(ext === "so" ? ["*.so.*"] : [])]),
  },
  {
    id: "output.archives",
    category: "output",
    label: "安装包/归档产物",
    globs: ARCHIVE_EXTENSIONS.map((ext) => `**/*.${ext}`),
    ignore: ARCHIVE_EXTENSIONS.map((ext) => `*.${ext}`),
  },
];

/**
 * Repository-root `build/` is the build/clean script directory (IMP-0045), not a general
 * generated-output directory: only build/clean scripts (script extensions, or `build.*` /
 * `clean.*` JS modules) may be tracked there. Generated artifacts such as `build/bundle.js` or
 * `build/assets.json` are rejected as result artifacts (TODO #36 / E6).
 */
const ROOT_BUILD_SCRIPT_RULE_ID = "output.build-generated";
const ROOT_BUILD_SCRIPT_RULE_LABEL = "仓库根 build/ 下的生成物（仅白名单构建/清理脚本可入库）";

function isAllowedRootBuildScript(file: string): boolean {
  if (!/^build\//.test(file)) return false;
  const rest = file.slice("build/".length);
  if (!rest || rest.includes("/")) return false;
  if (/\.(sh|ps1|bat|cmd)$/i.test(rest)) return true;
  return /^(build|clean|rebuild)([.-][\w-]+)?\.(mjs|js)$/i.test(rest);
}

const ROOT_BUILD_GENERATED_RULE: DeliverableRule = {
  id: ROOT_BUILD_SCRIPT_RULE_ID,
  category: "output",
  label: ROOT_BUILD_SCRIPT_RULE_LABEL,
  globs: [],
  ignore: [],
};

/** Git pathspec entries that exclude every forbidden deliverable from code-oriented queries. */
export const DELIVERABLE_PATHSPEC_EXCLUDES: string[] = DELIVERABLE_RULES.flatMap((rule) =>
  rule.globs.map((glob) => `:(exclude,glob)${glob}`),
);

/** Patterns appended to `.git/info/exclude` when the workflow initializes a fresh workspace. */
export const DELIVERABLE_IGNORE_PATTERNS: string[] = [
  ...new Set(DELIVERABLE_RULES.flatMap((rule) => rule.ignore)),
];

/** Convert one simple glob (`**`, `*`, `?`) into an anchored regular expression. */
function globToRegExp(glob: string): RegExp {
  let source = "";
  for (let index = 0; index < glob.length; index += 1) {
    const ch = glob[index];
    if (ch === "*") {
      if (glob[index + 1] === "*") {
        index += 1;
        if (glob[index + 1] === "/") {
          index += 1;
          source += "(?:.*/)?";
        } else {
          source += ".*";
        }
      } else {
        source += "[^/]*";
      }
    } else if (ch === "?") {
      source += "[^/]";
    } else {
      source += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}

const COMPILED_RULES = DELIVERABLE_RULES.map((rule) => ({
  rule,
  regexes: rule.globs.map(globToRegExp),
}));

function normalizePath(file: string): string {
  return file
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
}

function matchingRule(file: string): DeliverableRule | undefined {
  const normalized = normalizePath(file);
  if (!normalized) return undefined;
  const base = file.endsWith("/") ? `${normalized}/__dir__` : normalized;
  if (/^build\//.test(base) && !isAllowedRootBuildScript(base)) {
    return ROOT_BUILD_GENERATED_RULE;
  }
  // A directory entry from `git status` (`node_modules/`, `tests/evidence/`) is tested as if it
  // contained a child so directory-shaped rules also match the directory itself.
  const candidates = file.endsWith("/")
    ? [`${normalized}/__dir__`]
    : [normalized];
  for (const { rule, regexes } of COMPILED_RULES) {
    if (candidates.some((candidate) => regexes.some((regex) => regex.test(candidate)))) {
      return rule;
    }
  }
  return undefined;
}

/** True when the path must never enter git history (process or result artifact). */
export function isForbiddenDeliverable(file: string): boolean {
  return matchingRule(file) !== undefined;
}

/** True when the path is an allowed repository deliverable. */
export function isAllowedDeliverable(file: string): boolean {
  return !isForbiddenDeliverable(file);
}

const LOCKFILE_NAMES = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "cargo.lock",
  "poetry.lock",
  "pipfile.lock",
  "uv.lock",
  "go.sum",
  "composer.lock",
  "gemfile.lock",
  "flake.lock",
  "bun.lock",
  "bun.lockb",
  "packages.lock.json",
  "paket.lock",
  "mix.lock",
  "pubspec.lock",
]);

const DOC_BASENAMES = /^(readme|agents|changelog|changes|license|licence|contributing|notice|authors)(\..*)?$/i;
const SCRIPT_BASENAMES = /^(makefile|gnumakefile|cmakelists\.txt|dockerfile|justfile|rakefile)$/i;
const SCRIPT_EXTENSIONS = /\.(sh|ps1|bat|cmd)$/i;
const CONFIG_EXTENSIONS = /\.(json|jsonc|yaml|yml|toml|ini|cfg|conf|xml|properties)$/i;
const DOC_EXTENSIONS = /\.(md|mdx|rst)$/i;

function allowedKind(file: string): DeliverableCategory {
  const normalized = normalizePath(file);
  const base = normalized.split("/").pop() ?? normalized;
  const lower = base.toLowerCase();
  if (LOCKFILE_NAMES.has(lower) || lower.endsWith(".lock")) return "lockfile";
  if (
    /(^|\/)(tests?|__tests__|spec)\//.test(normalized) ||
    /\.(test|spec)\.[a-zA-Z0-9]+$/.test(normalized)
  ) {
    return "test";
  }
  if (
    normalized.startsWith("docs/") ||
    normalized.startsWith(".github/") ||
    DOC_BASENAMES.test(base) ||
    DOC_EXTENSIONS.test(base)
  ) {
    return "doc";
  }
  if (
    normalized.startsWith("scripts/") ||
    // Only whitelisted repository-root build/ scripts reach here (see matchingRule): they are
    // source, not generated build output.
    /^build\//.test(normalized) ||
    SCRIPT_BASENAMES.test(base) ||
    SCRIPT_EXTENSIONS.test(base)
  ) {
    return "script";
  }
  if (CONFIG_EXTENSIONS.test(base) || base === ".gitignore" || base === ".gitattributes") {
    return "config";
  }
  return "source";
}

/** Classify one repo-relative path as allowed deliverable or forbidden artifact. */
export function classifyDeliverable(file: string): DeliverableClassification {
  const normalized = normalizePath(file);
  const rule = matchingRule(file);
  if (rule) {
    return {
      path: normalized,
      kind: rule.category,
      allowed: false,
      category: rule.category,
      rule: rule.id,
      label: rule.label,
    };
  }
  return { path: normalized, kind: allowedKind(normalized), allowed: true };
}

/** Human label of an artifact category used in gate messages. */
export function deliverableCategoryLabel(category: "process" | "output"): string {
  return category === "process" ? "过程产物" : "结果产物";
}

export interface IgnoreTemplateGroup {
  id: string;
  label: string;
  patterns: string[];
  category: "process" | "output";
  examples: string[];
}

/**
 * Grouped ignore template rendered from the single deliverable rule table (TODO 29 / OPT-11).
 * Never introduces a second pattern table: `patterns` is exactly `DELIVERABLE_IGNORE_PATTERNS`.
 */
export function buildIgnoreTemplate(): { groups: IgnoreTemplateGroup[]; patterns: string[] } {
  const groups: IgnoreTemplateGroup[] = DELIVERABLE_RULES.map((rule) => ({
    id: rule.id,
    label: rule.label,
    patterns: [...rule.ignore],
    category: rule.category,
    examples: rule.globs
      .map((glob) => glob.replace(/^\*\*\//, "").replace(/\*\*\//g, "").replace(/\*/g, "sample"))
      .slice(0, 3),
  }));
  return { groups, patterns: [...DELIVERABLE_IGNORE_PATTERNS] };
}

/**
 * Single copy-paste cleanup block for forbidden tracked artifacts (TODO 29/13/36). Used by
 * `auditGitDeliverables`, `req_create` and gate blockers.
 */
export function renderDeliverableCleanup(
  violations: Array<{ path?: string }> = [],
  _codeDir?: string,
): string {
  const paths = [...new Set(violations.map((item) => item.path).filter((p): p is string => Boolean(p)))];
  const rmLine =
    paths.length > 0
      ? `git rm --cached -- ${paths.map((p) => `"${p}"`).join(" ")}`
      : 'git rm --cached -- "<path>"';
  return [
    "可复制清理：",
    '  # 1) 追加本机忽略规则（只写 .git/info/exclude，不改 .gitignore，不删本地文件）',
    '  req_scaffold({ mode: "migrate-ignore", apply: true, confirm: true })',
    "  # 2) 或手动移出索引（保留工作区文件）",
    `  ${rmLine}`,
    '  # 3) 一次性清理提交（不自动 commit/add -A；历史不自动改写）',
    '  git commit -m "chore: stop tracking process artifacts"',
    "  # 4) 验收",
    "  req_doctor({ full: true })        # 期望：无禁止入库的跟踪路径",
  ].join("\n");
}
