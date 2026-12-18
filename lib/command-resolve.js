import { existsSync, readFileSync, statSync, readdirSync } from "node:fs";
import path from "node:path";
import { parseCommandLine, normalizeToolName } from "./command-grammar.js";
import { redactSecrets } from "./redact.js";
import { issue } from "./issues.js";
import { protocolRules } from "./protocol-registry.js";
const RESOLVE_RULES = protocolRules("verify.commands");
const WRAPPER_TOOLS = new Set([
    "npx",
    "npm",
    "pnpm",
    "yarn",
    "bunx",
    "bun",
    "node",
    "deno",
    "python",
    "python3",
    "py",
    "pwsh",
    "powershell",
    "bash",
    "sh",
    "cmd",
    "corepack",
    "uv",
    "poetry"
]);
function redactPath(value) {
    const masked = String(value ?? "").replace(/((?:[A-Za-z]:)?[\\/](?:Users|home)[\\/])[^\\/\s]+/gi, "$1<user>");
    return redactSecrets(masked);
}
function fileInfo(file) {
    try {
        if (!existsSync(file)) return {
            exists: false,
            isFile: false,
            size: 0
        };
        const stat = statSync(file);
        return {
            exists: true,
            isFile: stat.isFile(),
            size: stat.size
        };
    } catch  {
        return {
            exists: false,
            isFile: false,
            size: 0
        };
    }
}
function isWindowsAppsPath(file, platform) {
    if (platform !== "win32") return false;
    return /microsoft[\\/]windowsapps[\\/]/i.test(file);
}
function pathDelimiter(platform) {
    return platform === "win32" ? ";" : ":";
}
function pathEnv(env, platform) {
    if (platform === "win32") return env.PATH ?? env.Path ?? env.path ?? "";
    return env.PATH ?? env.path ?? "";
}
function extensionsFor(env, platform, name) {
    if (platform !== "win32") return [
        ""
    ];
    if (/\.(exe|cmd|bat|com)$/i.test(name)) return [
        ""
    ];
    const pathext = (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").map((ext)=>ext.trim().toLowerCase()).filter(Boolean);
    return [
        ...new Set([
            "",
            ".exe",
            ".cmd",
            ".bat",
            ".com",
            ...pathext
        ])
    ];
}
function isAbsForPlatform(value, platform) {
    if (platform === "win32") return /^[A-Za-z]:[\\/]/.test(value) || /^[\\/]{1,2}/.test(value);
    return value.startsWith("/");
}
function windowsAppsDir(env) {
    const local = env.LOCALAPPDATA;
    return local ? path.join(local, "Microsoft", "WindowsApps") : undefined;
}
function commonLocationCandidates(tool, env, platform) {
    const out = [];
    const local = env.LOCALAPPDATA ?? "";
    const programFiles = env.ProgramFiles ?? env.PROGRAMFILES ?? "";
    const programFilesX86 = env["ProgramFiles(x86)"] ?? "";
    const userProfile = env.USERPROFILE ?? env.HOME ?? "";
    const home = env.HOME ?? userProfile;
    if (platform === "win32") {
        if (tool === "node" || tool === "npm" || tool === "npx") {
            const dir = path.dirname(process.execPath);
            out.push(path.join(dir, `${tool}.exe`), path.join(dir, `${tool}.cmd`));
        }
        if (tool === "python" || tool === "python3" || tool === "py") {
            out.push(path.join(local, "Programs", "Python", "Launcher", "py.exe"));
            for (const base of [
                path.join(local, "Programs", "Python"),
                path.join(programFiles, "Python"),
                programFilesX86 ? path.join(programFilesX86, "Python") : ""
            ].filter(Boolean)){
                try {
                    for (const name of readdirSync(base)){
                        if (/^Python3/i.test(name)) {
                            out.push(path.join(base, name, "python.exe"), path.join(base, name, "python3.exe"));
                        }
                    }
                } catch  {}
            }
            const winApps = windowsAppsDir(env);
            if (winApps) out.push(path.join(winApps, `${tool}.exe`));
        }
        if (tool === "pwsh") {
            out.push(path.join(programFiles, "PowerShell", "7", "pwsh.exe"), path.join(programFiles, "PowerShell", "7-preview", "pwsh.exe"));
        }
        if (tool === "powershell") {
            out.push(path.join(env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"));
        }
        if (tool === "cmd") {
            if (env.ComSpec) out.push(env.ComSpec);
            out.push(path.join(env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"));
        }
        if (tool === "bash") {
            out.push(path.join(programFiles, "Git", "bin", "bash.exe"), path.join(programFiles, "Git", "usr", "bin", "bash.exe"), path.join(programFilesX86, "Git", "bin", "bash.exe"));
        }
        if (tool === "git") out.push(path.join(programFiles, "Git", "cmd", "git.exe"));
        if (tool === "go") out.push(path.join(programFiles, "Go", "bin", "go.exe"));
        if (tool === "cargo" || tool === "rustc") out.push(path.join(userProfile, ".cargo", "bin", `${tool}.exe`));
        if (tool === "uv" || tool === "poetry" || tool === "bun" || tool === "deno") {
            out.push(path.join(userProfile, ".local", "bin", `${tool}.exe`), path.join(userProfile, ".cargo", "bin", `${tool}.exe`), path.join(local, "Programs", tool, `${tool}.exe`));
        }
    } else {
        if (tool === "node" || tool === "npm" || tool === "npx") {
            const dir = path.dirname(process.execPath);
            out.push(path.join(dir, tool));
        }
        if (tool === "python" || tool === "python3") out.push("/usr/local/bin/python3", "/usr/bin/python3", "/usr/bin/python");
        if (tool === "pwsh") out.push("/usr/local/bin/pwsh", "/usr/bin/pwsh");
        if (tool === "bash") out.push("/bin/bash", "/usr/bin/bash");
        if (tool === "git") out.push("/usr/bin/git", "/usr/local/bin/git");
        if (tool === "go") out.push("/usr/local/go/bin/go", "/usr/bin/go");
        if (tool === "cargo" || tool === "rustc") out.push(path.join(home, ".cargo", "bin", tool));
        if (tool === "uv" || tool === "poetry" || tool === "bun" || tool === "deno") {
            out.push(path.join(home, ".local", "bin", tool), path.join(home, ".cargo", "bin", tool));
        }
        if (tool === "make") out.push("/usr/bin/make", "/usr/local/bin/make");
    }
    return out.filter(Boolean);
}
function aliasCandidates(requested, platform, env) {
    const stem = normalizeToolName(requested);
    const map = platform === "win32" ? {
        powershell: [
            "pwsh.exe",
            "powershell.exe"
        ],
        pwsh: [
            "pwsh.exe"
        ],
        cmd: [
            env.ComSpec ? path.basename(env.ComSpec) : "cmd.exe",
            "cmd.exe"
        ],
        bash: [
            "bash.exe"
        ],
        python: [
            "python.exe",
            "py.exe",
            "python3.exe"
        ],
        python3: [
            "python3.exe",
            "python.exe"
        ],
        py: [
            "py.exe"
        ],
        node: [
            "node.exe"
        ],
        npx: [
            "npx.cmd",
            "npx.exe",
            "npx"
        ],
        npm: [
            "npm.cmd",
            "npm.exe",
            "npm"
        ],
        pnpm: [
            "pnpm.cmd",
            "pnpm.exe",
            "pnpm"
        ],
        yarn: [
            "yarn.cmd",
            "yarn.exe",
            "yarn"
        ],
        bunx: [
            "bunx.exe",
            "bunx.cmd",
            "bunx"
        ],
        bun: [
            "bun.exe",
            "bun"
        ],
        uv: [
            "uv.exe",
            "uv"
        ],
        poetry: [
            "poetry.exe",
            "poetry"
        ],
        deno: [
            "deno.exe",
            "deno"
        ],
        git: [
            "git.exe",
            "git"
        ],
        go: [
            "go.exe",
            "go"
        ],
        cargo: [
            "cargo.exe",
            "cargo"
        ],
        mvn: [
            "mvn.cmd",
            "mvn.bat",
            "mvn"
        ],
        make: [
            "make.exe",
            "make"
        ]
    } : {
        python: [
            "python",
            "python3",
            "py"
        ],
        python3: [
            "python3",
            "python"
        ],
        py: [
            "py"
        ],
        powershell: [
            "pwsh"
        ],
        node: [
            "node"
        ],
        npx: [
            "npx"
        ],
        npm: [
            "npm"
        ],
        pnpm: [
            "pnpm"
        ],
        yarn: [
            "yarn"
        ],
        bunx: [
            "bunx"
        ],
        bun: [
            "bun"
        ],
        uv: [
            "uv"
        ],
        poetry: [
            "poetry"
        ],
        deno: [
            "deno"
        ],
        git: [
            "git"
        ],
        go: [
            "go"
        ],
        cargo: [
            "cargo"
        ],
        mvn: [
            "mvn"
        ],
        make: [
            "make"
        ]
    };
    const listed = map[stem] ?? [];
    const original = requested.toLowerCase();
    const hasExt = /\.[a-z0-9]+$/i.test(original);
    const list = [
        ...listed
    ];
    if (!list.some((item)=>item.toLowerCase() === original)) list.push(original);
    if (!hasExt && platform === "win32") {
        for (const ext of [
            ".exe",
            ".cmd",
            ".bat",
            ".com"
        ]){
            if (!list.some((item)=>item.toLowerCase().endsWith(ext))) list.push(`${original}${ext}`);
        }
    }
    return [
        ...new Set(list)
    ];
}
function findExecutable(requested, options) {
    const { platform, env } = options;
    const tried = [];
    const triedSet = new Set();
    const addTried = (value)=>{
        if (!triedSet.has(value)) {
            triedSet.add(value);
            tried.push(value);
        }
    };
    const candidates = aliasCandidates(requested, platform, env);
    const rawPathEnv = pathEnv(env, platform);
    const delimiter = pathDelimiter(platform);
    let splitDelimiter = delimiter;
    if (delimiter === ":" && /[A-Za-z]:[\\/]/.test(rawPathEnv)) splitDelimiter = ";";
    if (delimiter === ";" && !rawPathEnv.includes(";") && /(^|:)\//.test(rawPathEnv)) splitDelimiter = ":";
    const pathDirs = rawPathEnv.split(splitDelimiter).filter(Boolean);
    const requestedStem = normalizeToolName(requested);
    let aliasHit;
    const inspect = (candidatePath)=>{
        addTried(candidatePath);
        const info = fileInfo(candidatePath);
        if (!info.exists || !info.isFile) return undefined;
        const isWinApp = isWindowsAppsPath(candidatePath, platform) && info.size === 0;
        if (isWinApp) {
            if (!aliasHit) aliasHit = {
                path: candidatePath,
                windowsAppAlias: true
            };
            return undefined;
        }
        return {
            path: candidatePath,
            windowsAppAlias: false
        };
    };
    for (const candidateName of candidates){
        const exts = extensionsFor(env, platform, candidateName);
        for (const dir of pathDirs){
            for (const ext of exts){
                const candidate = path.join(dir, candidateName.endsWith(ext) ? candidateName : `${candidateName}${ext}`);
                const hit = inspect(candidate);
                if (hit) {
                    const candidateStem = normalizeToolName(candidateName);
                    return {
                        hit,
                        tried,
                        candidates,
                        ...candidateStem !== requestedStem ? {
                            aliasOf: candidateStem
                        } : {},
                        direct: candidateStem === requestedStem
                    };
                }
            }
        }
        const toolStem = normalizeToolName(candidateName);
        for (const common of commonLocationCandidates(toolStem, env, platform)){
            const hit = inspect(common);
            if (hit) {
                return {
                    hit,
                    tried,
                    candidates,
                    ...toolStem !== requestedStem ? {
                        aliasOf: toolStem
                    } : {},
                    direct: toolStem === requestedStem
                };
            }
        }
    }
    if (aliasHit) {
        return {
            hit: aliasHit,
            tried,
            candidates,
            direct: true
        };
    }
    return {
        tried,
        candidates,
        direct: true
    };
}
function suggestionsFor(requested, platform) {
    const stem = normalizeToolName(requested);
    const out = [];
    if (platform === "win32") {
        out.push(`"C:\\完整路径\\${requested}.exe" ...（改用可解析的完整路径）`);
    } else {
        out.push(`/完整路径/${requested} ...（改用可解析的完整路径）`);
    }
    if ([
        "pytest",
        "vitest",
        "jest",
        "mypy",
        "ruff"
    ].includes(stem)) {
        out.push(`${platform === "win32" ? "python" : "python3"} -m ${stem} ...`, `uv run ${stem} ...`, `poetry run ${stem} ...`);
    } else {
        out.push(`使用允许的包装器：${stem} 的脚本入口，例如 node scripts/check.mjs / npx ${stem} ...`);
    }
    out.push("确认已安装后重试；可用 req_config(probe=true) 确认可执行（插件不会自动安装）");
    return out;
}
function formatTried(tried) {
    const shown = tried.slice(0, 8).map(redactPath).join("、");
    return tried.length > 8 ? `${shown} …（共 ${tried.length} 项）` : shown || "(无)";
}
function resolutionError(code, severity, rule, headline, context) {
    const detailTried = context.tried ?? [];
    const lines = [
        headline
    ];
    lines.push(`  原命令：${context.command}`);
    if (context.head) {
        lines.push(`  解析到的命令：${context.command}（可执行头：${context.head}${context.resolvedPath ? ` → ${redactPath(context.resolvedPath)}` : "；未找到可执行文件"}）`);
    }
    if (detailTried.length > 0) lines.push(`  已尝试（共 ${detailTried.length} 项，显示前 8）：${formatTried(detailTried)}`);
    if (context.candidates?.length) lines.push(`  候选/别名：${context.candidates.map(redactPath).join("、")}`);
    if (context.reason) lines.push(`  可能原因：${context.reason}`);
    if (context.suggestions?.length) {
        lines.push("  修复建议：");
        context.suggestions.forEach((line, index)=>lines.push(`    ${index + 1}) ${line}`));
    }
    const protocolRef = 'verify.commands@1.0（示例见 req_protocol("verify.commands")）';
    if (context.expected) lines.push(`  期望：${context.expected}`);
    if (context.fixExample) lines.push(`  示例：${context.fixExample}`);
    lines.push(`  协议：${protocolRef}`);
    return {
        code,
        severity,
        rule,
        message: redactSecrets(lines.join("\n")),
        expected: context.expected,
        fixExample: context.fixExample,
        detail: {
            rawCommand: context.command,
            parsedHead: context.head,
            resolvedPath: context.resolvedPath,
            tried: context.tried,
            candidates: context.candidates,
            reason: context.reason,
            sample: context.fixExample,
            protocol: "verify.commands@1.0"
        }
    };
}
function grammarIssueToResolution(value, command, head) {
    const extra = [
        value.message,
        `  原命令：${command}`,
        ...head ? [
            `  可执行头：${head}`
        ] : [],
        ...value.expected ? [
            `  期望：${value.expected}`
        ] : [],
        ...value.fixExample ? [
            `  示例：${value.fixExample}`
        ] : [],
        '  协议：verify.commands@1.0（示例见 req_protocol("verify.commands")）'
    ];
    return {
        code: value.code,
        severity: value.severity,
        rule: value.rule,
        message: redactSecrets(extra.join("\n")),
        expected: value.expected,
        fixExample: value.fixExample,
        detail: {
            rawCommand: command,
            parsedHead: head,
            reason: value.rule,
            sample: value.fixExample,
            protocol: "verify.commands@1.0"
        }
    };
}
function readPackageScripts(cwd) {
    const file = path.join(cwd, "package.json");
    if (!existsSync(file)) return {
        readable: false,
        scripts: {}
    };
    try {
        const parsed = JSON.parse(readFileSync(file, "utf8"));
        return {
            readable: true,
            scripts: parsed.scripts ?? {}
        };
    } catch  {
        return {
            readable: false,
            scripts: {}
        };
    }
}
export function resolveCommand(command, options) {
    const cwd = options.cwd;
    const platform = options.platform ?? process.platform;
    const env = options.env ?? process.env;
    const slotName = options.name ?? options.slot ?? "(command)";
    const parsed = parseCommandLine(command, {
        name: slotName,
        slot: options.slot
    });
    const commandLine = String(command ?? "");
    const errors = [];
    const warnings = [];
    const allIssues = [];
    const headNameRaw = parsed.head?.value ?? "";
    for (const value of parsed.issues){
        if (!parsed.head && value.rule === "commands.targets.slot") continue;
        const converted = grammarIssueToResolution(value, commandLine, headNameRaw || undefined);
        allIssues.push(converted);
    }
    const head = {
        raw: parsed.head?.raw ?? headNameRaw,
        name: normalizeToolName(headNameRaw) || headNameRaw,
        resolution: "path",
        wrapperChain: [],
        candidatesTried: []
    };
    if (!parsed.head || parsed.tokens.length === 0) {
        const result = {
            ok: false,
            commandLine,
            cwd,
            head: parsed.head ? head : undefined,
            errors: allIssues.filter((entry)=>entry.severity === "error"),
            warnings: allIssues.filter((entry)=>entry.severity === "warning")
        };
        return result;
    }
    const pushIssue = (value)=>{
        allIssues.push(value);
    };
    const baseStem = normalizeToolName(headNameRaw);
    const isWrapper = Boolean(parsed.wrapper) || WRAPPER_TOOLS.has(baseStem);
    const isBuiltin = (RESOLVE_RULES.shellBuiltins ?? []).includes(baseStem) && !parsed.wrapper;
    let resolved = false;
    if (isBuiltin) {
        head.resolution = "builtin";
        head.resolvedPath = undefined;
        resolved = true;
    } else {
        const rawHead = headNameRaw;
        const looksPath = /[\\/]/.test(rawHead) || platform === "win32" && /^[A-Za-z]:/.test(rawHead);
        if (rawHead.toLowerCase().endsWith(".ps1")) {
            const targetPath = isAbsForPlatform(rawHead, platform) ? rawHead : path.resolve(cwd, rawHead.replace(/\\/g, path.sep));
            const targetInfo = fileInfo(targetPath);
            head.candidatesTried.push(targetPath);
            if (!targetInfo.exists || !targetInfo.isFile) {
                pushIssue(resolutionError("ERR-EXEC-001", "error", "exec.ps1.script", `[ERR-EXEC-001] 验证命令「${slotName}」的脚本不存在：${redactPath(targetPath)}（可执行工具不存在或不可解析）。`, {
                    command: commandLine,
                    name: slotName,
                    head: rawHead,
                    resolvedPath: targetPath,
                    tried: [
                        targetPath
                    ],
                    reason: "指定的 .ps1 脚本不存在",
                    suggestions: [
                        '改用存在脚本的完整/相对路径，例如 pwsh -File build/check.ps1'
                    ],
                    expected: "存在的 .ps1 脚本，且 PATH 上有 pwsh 或 powershell",
                    fixExample: "pwsh -File build/check.ps1"
                }));
            } else {
                const shell = findExecutable("pwsh", {
                    cwd,
                    platform,
                    env
                });
                const shellHit = shell.hit && !shell.hit.windowsAppAlias ? {
                    name: "pwsh",
                    hit: shell.hit
                } : undefined;
                const fallback = shellHit ? shellHit : (()=>{
                    const ps = findExecutable("powershell", {
                        cwd,
                        platform,
                        env
                    });
                    return ps.hit && !ps.hit.windowsAppAlias ? {
                        name: "powershell",
                        hit: ps.hit
                    } : undefined;
                })();
                head.candidatesTried.push(...shell.tried);
                if (!fallback) {
                    pushIssue(resolutionError("ERR-EXEC-005", "error", "exec.ps1.shell", `[ERR-EXEC-005] 验证命令「${slotName}」的 .ps1 脚本需要 pwsh 或 powershell，但两者都未解析到；可执行工具不存在或不可解析。`, {
                        command: commandLine,
                        name: slotName,
                        head: rawHead,
                        tried: head.candidatesTried,
                        candidates: shell.candidates,
                        reason: "找不到可用的 PowerShell 解释器（pwsh/powershell）",
                        suggestions: [
                            "安装 PowerShell 7（pwsh）或使用完整路径调用 pwsh/powershell",
                            "安装后运行 req_config(probe=true) 确认可执行"
                        ],
                        expected: "PATH 上可用的 pwsh 或 powershell",
                        fixExample: "pwsh -File build/check.ps1"
                    }));
                } else {
                    head.resolution = "alias";
                    head.aliasOf = fallback.name;
                    head.resolvedPath = fallback.hit.path;
                    head.wrapperChain.push({
                        name: fallback.name,
                        resolvedPath: fallback.hit.path,
                        target: rawHead,
                        targetExists: true
                    });
                    resolved = true;
                }
            }
        } else if (looksPath) {
            const normalizedRaw = rawHead.replace(/\\/g, path.sep);
            const basePath = isAbsForPlatform(rawHead, platform) ? normalizedRaw : path.resolve(cwd, normalizedRaw);
            const exts = extensionsFor(env, platform, rawHead);
            let hitPath;
            for (const ext of exts){
                const candidate = rawHead.endsWith(ext) ? basePath : `${basePath}${ext}`;
                head.candidatesTried.push(candidate);
                const info = fileInfo(candidate);
                if (info.exists && info.isFile) {
                    hitPath = candidate;
                    break;
                }
            }
            if (hitPath) {
                const winApp = isWindowsAppsPath(hitPath, platform);
                const info = fileInfo(hitPath);
                if (winApp && info.size === 0) {
                    head.resolution = "windows-app-alias";
                    head.resolvedPath = hitPath;
                    head.verified = false;
                    pushIssue(resolutionError("ERR-EXEC-005", "error", "exec.alias.windowsapps", `[ERR-EXEC-005] 验证命令「${slotName}」命中了 WindowsApps 0 字节执行别名：${redactPath(hitPath)}（可执行工具不存在或不可解析）。`, {
                        command: commandLine,
                        name: slotName,
                        head: rawHead,
                        resolvedPath: hitPath,
                        tried: head.candidatesTried,
                        reason: "WindowsApps 执行别名指向未安装/未注册的应用",
                        suggestions: [
                            "改用真实安装路径的完整路径，或安装对应工具后重试"
                        ],
                        expected: "真实可执行文件路径",
                        fixExample: "C:\\完整路径\\tool.exe ..."
                    }));
                } else {
                    head.resolution = isAbsForPlatform(rawHead, platform) ? "absolute" : "relative";
                    head.resolvedPath = hitPath;
                    resolved = true;
                }
            } else {
                const code = isWrapper ? "ERR-EXEC-002" : "ERR-EXEC-001";
                pushIssue(resolutionError(code, "error", "exec.head.notFound", `[${code}] 验证命令「${slotName}」可执行工具不存在或不可解析：${redactPath(rawHead)}（请确认已在 PATH 中或改用可执行路径）。`, {
                    command: commandLine,
                    name: slotName,
                    head: rawHead,
                    tried: head.candidatesTried,
                    reason: "路径/相对路径处不存在可执行文件",
                    suggestions: suggestionsFor(normalizeToolName(rawHead), platform),
                    expected: "存在的可执行文件路径（相对代码目录或绝对路径）",
                    fixExample: "node scripts/check.mjs"
                }));
            }
        } else if (platform !== "win32" && baseStem === "cmd") {
            pushIssue(resolutionError("ERR-EXEC-005", "error", "exec.cmd.platform", `[ERR-EXEC-005] 验证命令「${slotName}」使用了 cmd，但当前平台（${platform}）不支持 cmd；可执行工具不存在或不可解析。`, {
                command: commandLine,
                name: slotName,
                head: rawHead,
                reason: "cmd 是 Windows 专有 shell，posix 平台不适用",
                suggestions: [
                    "改用 bash/sh/node 入口（如 node scripts/check.mjs）或跨平台脚本"
                ],
                expected: "跨平台可执行入口（node/npm/bash 等）",
                fixExample: "node scripts/check.mjs"
            }));
        } else {
            const found = findExecutable(rawHead, {
                cwd,
                platform,
                env
            });
            head.candidatesTried.push(...found.tried);
            if (found.hit && !found.hit.windowsAppAlias) {
                head.resolvedPath = found.hit.path;
                head.resolution = isWrapper ? "wrapper" : "path";
                if (found.aliasOf && found.aliasOf !== baseStem) {
                    head.resolution = "alias";
                    head.aliasOf = found.aliasOf;
                }
                resolved = true;
            } else if (found.hit?.windowsAppAlias) {
                head.resolution = "windows-app-alias";
                head.resolvedPath = found.hit.path;
                head.verified = false;
                pushIssue(resolutionError("ERR-EXEC-005", "error", "exec.alias.windowsapps", `[ERR-EXEC-005] 验证命令「${slotName}」命中了 WindowsApps 0 字节执行别名：${redactPath(found.hit.path)}（可执行工具不存在或不可解析）。`, {
                    command: commandLine,
                    name: slotName,
                    head: rawHead,
                    resolvedPath: found.hit.path,
                    tried: found.tried,
                    candidates: found.candidates,
                    reason: "WindowsApps 执行别名指向未安装/未注册的应用，且 PATH/常见安装位置未找到真实可执行文件",
                    suggestions: suggestionsFor(normalizeToolName(rawHead), platform),
                    expected: "真实可执行文件路径或已安装的工具",
                    fixExample: platform === "win32" ? '"C:\\完整路径\\python.exe" -m pytest' : "/usr/bin/python3 -m pytest"
                }));
            } else {
                const code = isWrapper ? "ERR-EXEC-002" : "ERR-EXEC-001";
                const rule = isWrapper ? "exec.wrapper.notFound" : "exec.head.notFound";
                pushIssue(resolutionError(code, "error", rule, `[${code}] 验证命令「${slotName}」可执行工具不存在或不可解析：${rawHead}（请确认已在 PATH 中或改用可执行路径）。`, {
                    command: commandLine,
                    name: slotName,
                    head: rawHead,
                    tried: found.tried,
                    candidates: found.candidates,
                    reason: isWrapper ? `包装器本体 ${rawHead} 未找到（未安装或不在 PATH/常见安装位置）` : "PATH 与常见安装位置均未找到该可执行文件",
                    suggestions: suggestionsFor(normalizeToolName(rawHead), platform),
                    expected: "PATH 上可解析的可执行工具（或允许的包装器/完整路径）",
                    fixExample: "node scripts/check.mjs"
                }));
            }
        }
    }
    if (parsed.wrapper) {
        const wrapper = parsed.wrapper;
        const chain = {
            name: wrapper.wrapper,
            resolvedPath: resolved ? head.resolvedPath : undefined,
            target: wrapper.target?.value
        };
        const targetValue = wrapper.target?.value ?? "";
        if (wrapper.targetKind === "local-script" && targetValue) {
            const skipStatic = targetValue.includes("{targets}") || /[*?]/.test(targetValue) || targetValue.startsWith("-") || /^(?:https?|file):/i.test(targetValue);
            if (!skipStatic) {
                const targetPath = isAbsForPlatform(targetValue, platform) ? targetValue.replace(/\\/g, path.sep) : path.resolve(cwd, targetValue.replace(/\\/g, path.sep));
                const info = fileInfo(targetPath);
                chain.targetExists = info.exists && info.isFile;
                if (!chain.targetExists) {
                    pushIssue(resolutionError("ERR-EXEC-003", "error", "exec.script.missing", `[ERR-EXEC-003] 验证命令「${slotName}」的包装器本地脚本不存在：${redactPath(targetValue)}（相对代码目录 ${redactPath(cwd)}）。`, {
                        command: commandLine,
                        name: slotName,
                        head: headNameRaw,
                        resolvedPath: targetPath,
                        tried: [
                            targetPath
                        ],
                        reason: `包装器 ${wrapper.wrapper} 要执行的本地脚本不存在`,
                        suggestions: [
                            `创建该脚本文件（相对代码目录）：${targetValue}`,
                            "或把命令改为指向已存在的脚本/入口"
                        ],
                        expected: `存在的本地脚本：${targetValue}`,
                        fixExample: "node scripts/check.mjs"
                    }));
                }
            }
        } else if (wrapper.targetKind === "script-name" && wrapper.scriptName) {
            const pkg = readPackageScripts(cwd);
            if (!pkg.readable) {
                pushIssue({
                    code: "ERR-EXEC-004",
                    severity: "warning",
                    rule: "exec.scriptName.unreadable",
                    message: `[ERR-EXEC-004] 验证命令「${slotName}」引用的 package.json 不可读，跳过 scripts 存在性检查（best-effort）；原命令：${commandLine}`,
                    detail: {
                        rawCommand: commandLine,
                        parsedHead: headNameRaw,
                        reason: "package.json 不存在或不是合法 JSON",
                        protocol: "verify.commands@1.0"
                    }
                });
            } else if (!Object.prototype.hasOwnProperty.call(pkg.scripts, wrapper.scriptName)) {
                const available = Object.keys(pkg.scripts).sort();
                chain.targetExists = false;
                pushIssue(resolutionError("ERR-EXEC-004", "error", "exec.scriptName.missing", `[ERR-EXEC-004] 验证命令「${slotName}」引用的 package.json script 不存在：${wrapper.scriptName}；可用 scripts：${available.join("、") || "(无)"}。`, {
                    command: commandLine,
                    name: slotName,
                    head: headNameRaw,
                    reason: `package.json 的 scripts 中没有 "${wrapper.scriptName}"`,
                    candidates: available.map((name)=>`npm run ${name}`),
                    suggestions: available.length ? [
                        `改用已有脚本：npm run ${available[0]}`
                    ] : [
                        "在 package.json 的 scripts 中添加该脚本，或改用 node 脚本入口"
                    ],
                    expected: `package.json scripts 含 "${wrapper.scriptName}"`,
                    fixExample: available.length ? `npm run ${available[0]}` : "node scripts/check.mjs"
                }));
            } else {
                chain.targetExists = true;
            }
        }
        head.wrapperChain = [
            chain
        ];
    }
    const absShell = head.resolvedPath !== undefined && (/^[A-Za-z]:[\\/]/.test(headNameRaw) || headNameRaw.startsWith("/") || headNameRaw.startsWith("\\")) && (RESOLVE_RULES.hardcodedShellBasenames ?? []).includes(path.basename(head.resolvedPath).toLowerCase());
    if (absShell && head.resolvedPath) {
        const value = issue("ERR-EXEC-020", {
            path: redactPath(head.resolvedPath)
        }, "config.commands", {
            rule: "commands.shell.hardcoded",
            protocol: "verify.commands",
            protocolVersion: "1.0",
            expected: "可解析别名（pwsh/powershell）或 Node 入口（node build/...）",
            fixExample: "node scripts/check.mjs"
        });
        pushIssue({
            code: value.code,
            severity: value.severity,
            message: value.message,
            rule: value.rule,
            expected: value.expected,
            fixExample: value.fixExample,
            detail: {
                rawCommand: commandLine,
                parsedHead: headNameRaw,
                protocol: "verify.commands@1.0"
            }
        });
    }
    for (const entry of allIssues){
        if (entry.severity === "warning") warnings.push(entry);
        else errors.push(entry);
    }
    const dedupe = (list)=>{
        const seen = new Set();
        return list.filter((entry)=>{
            const key = `${entry.code}|${entry.rule ?? ""}|${entry.message}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    };
    const finalErrors = dedupe(errors);
    const finalWarnings = dedupe(warnings);
    if (finalErrors.length === 0 && !resolved && !isBuiltin) {
        finalErrors.push(resolutionError("ERR-EXEC-001", "error", "exec.head.notFound", `[ERR-EXEC-001] 验证命令「${slotName}」可执行工具不存在或不可解析：${headNameRaw || "(空)"}（请确认已在 PATH 中或改用可执行路径）。`, {
            command: commandLine,
            name: slotName,
            head: headNameRaw,
            tried: head.candidatesTried,
            suggestions: suggestionsFor(normalizeToolName(headNameRaw), platform),
            expected: "PATH 上可解析的可执行工具（或允许的包装器/完整路径）",
            fixExample: "node scripts/check.mjs"
        }));
    }
    const candidatesSuggested = finalErrors.length ? suggestionsFor(normalizeToolName(headNameRaw), platform) : undefined;
    if (candidatesSuggested) head.candidatesSuggested = candidatesSuggested;
    return {
        ok: finalErrors.length === 0,
        commandLine,
        cwd,
        head,
        errors: finalErrors,
        warnings: finalWarnings
    };
}
export { WRAPPER_TOOLS };
