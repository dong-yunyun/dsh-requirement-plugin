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
    "wasm"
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
    "whl"
];
export const DELIVERABLE_RULES = [
    {
        id: "process.workflow-state",
        category: "process",
        label: "需求流程过程目录",
        globs: [
            "**/.requirements/**",
            "**/.opencode/**",
            "**/.codegraph/**"
        ],
        ignore: [
            ".requirements/",
            ".opencode/",
            ".codegraph/"
        ]
    },
    {
        id: "process.requirement-docs",
        category: "process",
        label: "需求文档过程副本",
        globs: [
            "docs/REQ-*/**"
        ],
        ignore: [
            "docs/REQ-*/"
        ]
    },
    {
        id: "process.workflow-run-files",
        category: "process",
        label: "需求流程运行状态文件",
        globs: [
            "**/state.json",
            "**/events.jsonl",
            "**/scope-baseline.json"
        ],
        ignore: [
            "state.json",
            "events.jsonl",
            "scope-baseline.json"
        ]
    },
    {
        id: "process.evidence",
        category: "process",
        label: "测试/浏览器证据目录",
        globs: [
            "**/evidence/**"
        ],
        ignore: [
            "evidence/",
            "tests/evidence/",
            "test/evidence/"
        ]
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
            "**/cypress/videos/**"
        ],
        ignore: [
            "test-results/",
            "coverage/",
            "htmlcov/",
            ".nyc_output/",
            "playwright-report/",
            "cypress/screenshots/",
            "cypress/videos/"
        ]
    },
    {
        id: "process.coverage-reports",
        category: "process",
        label: "生成式覆盖率/测试报告文件",
        globs: [
            "**/lcov.info",
            "**/coverage.xml",
            "**/test-results.xml",
            "**/junit*.xml"
        ],
        ignore: [
            "lcov.info",
            "coverage.xml",
            "test-results.xml",
            "junit*.xml"
        ]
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
            "**/.mypy_cache/**"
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
            ".mypy_cache/"
        ]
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
            "**/.eslintcache"
        ],
        ignore: [
            "*.log",
            "*.tmp",
            "*.temp",
            "*.swp",
            "*.swo",
            "*~",
            ".DS_Store",
            ".eslintcache"
        ]
    },
    {
        id: "output.build-dirs",
        category: "output",
        label: "构建/编译输出目录（仓库根 build/ 为构建脚本目录，不计入输出）",
        globs: [
            "**/dist/**",
            "*/**/build/**",
            "**/out/**",
            "**/target/**",
            "**/obj/**"
        ],
        ignore: [
            "dist/",
            "*/**/build/",
            "out/",
            "target/",
            "obj/"
        ]
    },
    {
        id: "output.binaries",
        category: "output",
        label: "可执行/二进制产物",
        globs: BINARY_EXTENSIONS.flatMap((ext)=>[
                `**/*.${ext}`,
                ...ext === "so" ? [
                    "**/*.so.*"
                ] : []
            ]),
        ignore: BINARY_EXTENSIONS.flatMap((ext)=>[
                `*.${ext}`,
                ...ext === "so" ? [
                    "*.so.*"
                ] : []
            ])
    },
    {
        id: "output.archives",
        category: "output",
        label: "安装包/归档产物",
        globs: ARCHIVE_EXTENSIONS.map((ext)=>`**/*.${ext}`),
        ignore: ARCHIVE_EXTENSIONS.map((ext)=>`*.${ext}`)
    }
];
const ROOT_BUILD_SCRIPT_RULE_ID = "output.build-generated";
const ROOT_BUILD_SCRIPT_RULE_LABEL = "仓库根 build/ 下的生成物（仅白名单构建/清理脚本可入库）";
function isAllowedRootBuildScript(file) {
    if (!/^build\//.test(file)) return false;
    const rest = file.slice("build/".length);
    if (!rest || rest.includes("/")) return false;
    if (/\.(sh|ps1|bat|cmd)$/i.test(rest)) return true;
    return /^(build|clean|rebuild)([.-][\w-]+)?\.(mjs|js)$/i.test(rest);
}
const ROOT_BUILD_GENERATED_RULE = {
    id: ROOT_BUILD_SCRIPT_RULE_ID,
    category: "output",
    label: ROOT_BUILD_SCRIPT_RULE_LABEL,
    globs: [],
    ignore: []
};
export const DELIVERABLE_PATHSPEC_EXCLUDES = DELIVERABLE_RULES.flatMap((rule)=>rule.globs.map((glob)=>`:(exclude,glob)${glob}`));
export const DELIVERABLE_IGNORE_PATTERNS = [
    ...new Set(DELIVERABLE_RULES.flatMap((rule)=>rule.ignore))
];
function globToRegExp(glob) {
    let source = "";
    for(let index = 0; index < glob.length; index += 1){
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
const COMPILED_RULES = DELIVERABLE_RULES.map((rule)=>({
        rule,
        regexes: rule.globs.map(globToRegExp)
    }));
function normalizePath(file) {
    return file.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "").replace(/\/+$/, "");
}
function matchingRule(file) {
    const normalized = normalizePath(file);
    if (!normalized) return undefined;
    const base = file.endsWith("/") ? `${normalized}/__dir__` : normalized;
    if (/^build\//.test(base) && !isAllowedRootBuildScript(base)) {
        return ROOT_BUILD_GENERATED_RULE;
    }
    const candidates = file.endsWith("/") ? [
        `${normalized}/__dir__`
    ] : [
        normalized
    ];
    for (const { rule, regexes } of COMPILED_RULES){
        if (candidates.some((candidate)=>regexes.some((regex)=>regex.test(candidate)))) {
            return rule;
        }
    }
    return undefined;
}
export function isForbiddenDeliverable(file) {
    return matchingRule(file) !== undefined;
}
export function isAllowedDeliverable(file) {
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
    "pubspec.lock"
]);
const DOC_BASENAMES = /^(readme|agents|changelog|changes|license|licence|contributing|notice|authors)(\..*)?$/i;
const SCRIPT_BASENAMES = /^(makefile|gnumakefile|cmakelists\.txt|dockerfile|justfile|rakefile)$/i;
const SCRIPT_EXTENSIONS = /\.(sh|ps1|bat|cmd)$/i;
const CONFIG_EXTENSIONS = /\.(json|jsonc|yaml|yml|toml|ini|cfg|conf|xml|properties)$/i;
const DOC_EXTENSIONS = /\.(md|mdx|rst)$/i;
function allowedKind(file) {
    const normalized = normalizePath(file);
    const base = normalized.split("/").pop() ?? normalized;
    const lower = base.toLowerCase();
    if (LOCKFILE_NAMES.has(lower) || lower.endsWith(".lock")) return "lockfile";
    if (/(^|\/)(tests?|__tests__|spec)\//.test(normalized) || /\.(test|spec)\.[a-zA-Z0-9]+$/.test(normalized)) {
        return "test";
    }
    if (normalized.startsWith("docs/") || normalized.startsWith(".github/") || DOC_BASENAMES.test(base) || DOC_EXTENSIONS.test(base)) {
        return "doc";
    }
    if (normalized.startsWith("scripts/") || /^build\//.test(normalized) || SCRIPT_BASENAMES.test(base) || SCRIPT_EXTENSIONS.test(base)) {
        return "script";
    }
    if (CONFIG_EXTENSIONS.test(base) || base === ".gitignore" || base === ".gitattributes") {
        return "config";
    }
    return "source";
}
export function classifyDeliverable(file) {
    const normalized = normalizePath(file);
    const rule = matchingRule(file);
    if (rule) {
        return {
            path: normalized,
            kind: rule.category,
            allowed: false,
            category: rule.category,
            rule: rule.id,
            label: rule.label
        };
    }
    return {
        path: normalized,
        kind: allowedKind(normalized),
        allowed: true
    };
}
export function deliverableCategoryLabel(category) {
    return category === "process" ? "过程产物" : "结果产物";
}
export function buildIgnoreTemplate() {
    const groups = DELIVERABLE_RULES.map((rule)=>({
            id: rule.id,
            label: rule.label,
            patterns: [
                ...rule.ignore
            ],
            category: rule.category,
            examples: rule.globs.map((glob)=>glob.replace(/^\*\*\//, "").replace(/\*\*\//g, "").replace(/\*/g, "sample")).slice(0, 3)
        }));
    return {
        groups,
        patterns: [
            ...DELIVERABLE_IGNORE_PATTERNS
        ]
    };
}
export function renderDeliverableCleanup(violations = [], _codeDir) {
    const paths = [
        ...new Set(violations.map((item)=>item.path).filter((p)=>Boolean(p)))
    ];
    const rmLine = paths.length > 0 ? `git rm --cached -- ${paths.map((p)=>`"${p}"`).join(" ")}` : 'git rm --cached -- "<path>"';
    return [
        "可复制清理：",
        '  # 1) 追加本机忽略规则（只写 .git/info/exclude，不改 .gitignore，不删本地文件）',
        '  req_scaffold({ mode: "migrate-ignore", apply: true, confirm: true })',
        "  # 2) 或手动移出索引（保留工作区文件）",
        `  ${rmLine}`,
        '  # 3) 一次性清理提交（不自动 commit/add -A；历史不自动改写）',
        '  git commit -m "chore: stop tracking process artifacts"',
        "  # 4) 验收",
        "  req_doctor({ full: true })        # 期望：无禁止入库的跟踪路径"
    ].join("\n");
}
