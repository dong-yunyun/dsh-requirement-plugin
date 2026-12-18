import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { resolveCommand } from "./command-resolve.js";
import { normalizeToolName } from "./command-grammar.js";
import { issue } from "./issues.js";
import { nowIso } from "./util.js";
const DEFAULT_TIMEOUT_MS = 5000;
export function probeArgsFor(tool) {
    const stem = normalizeToolName(tool);
    if (stem === "go") return [
        [
            "version"
        ],
        [
            "--version"
        ],
        [
            "--help"
        ]
    ];
    if (stem === "cmd") return [
        [
            "/c",
            "ver"
        ],
        [
            "/?"
        ]
    ];
    if ([
        "make",
        "mvn",
        "gradle",
        "pytest",
        "vitest",
        "jest"
    ].includes(stem)) {
        return [
            [
                "--version"
            ],
            [
                "-version"
            ],
            [
                "-v"
            ],
            [
                "--help"
            ]
        ];
    }
    if ([
        "node",
        "npm",
        "npx",
        "pnpm",
        "yarn",
        "bun",
        "deno",
        "cargo",
        "rustc",
        "pwsh",
        "powershell",
        "bash",
        "sh",
        "python",
        "python3",
        "py",
        "uv",
        "poetry",
        "git"
    ].includes(stem)) {
        return [
            [
                "--version"
            ],
            [
                "version"
            ],
            [
                "--help"
            ]
        ];
    }
    return [
        [
            "--version"
        ],
        [
            "--help"
        ]
    ];
}
function runExecutable(executable, args, opts) {
    return new Promise((resolve)=>{
        let settled = false;
        let stdout = "";
        let stderr = "";
        let timer;
        const finish = (value)=>{
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            resolve(value);
        };
        const isCmdShim = opts.platform === "win32" && /\.(cmd|bat)$/i.test(executable);
        const command = isCmdShim ? opts.env.ComSpec || "cmd.exe" : executable;
        const commandArgs = isCmdShim ? [
            "/d",
            "/s",
            "/c",
            `"${executable}" ${args.join(" ")}`
        ] : args;
        let child;
        try {
            child = spawn(command, commandArgs, {
                shell: false,
                cwd: opts.cwd,
                env: opts.env,
                windowsHide: true,
                ...isCmdShim ? {
                    windowsVerbatimArguments: true
                } : {},
                stdio: [
                    "ignore",
                    "pipe",
                    "pipe"
                ]
            });
        } catch (error) {
            finish({
                exitCode: null,
                stdout,
                stderr,
                error: error.message
            });
            return;
        }
        child.stdout?.on("data", (chunk)=>{
            if (stdout.length < 4096) stdout += String(chunk);
        });
        child.stderr?.on("data", (chunk)=>{
            if (stderr.length < 4096) stderr += String(chunk);
        });
        child.on("error", (error)=>{
            finish({
                exitCode: null,
                stdout,
                stderr,
                error: error.message,
                code: error.code
            });
        });
        child.on("close", (code)=>{
            finish({
                exitCode: code,
                stdout,
                stderr
            });
        });
        timer = setTimeout(()=>{
            try {
                if (opts.platform === "win32" && child.pid) {
                    spawnSync("taskkill", [
                        "/pid",
                        String(child.pid),
                        "/T",
                        "/F"
                    ], {
                        stdio: "ignore",
                        windowsHide: true
                    });
                } else {
                    child.kill("SIGKILL");
                }
            } catch  {}
            finish({
                exitCode: null,
                stdout,
                stderr,
                timedOut: true,
                error: "probe timeout"
            });
        }, opts.timeoutMs);
    });
}
function firstLine(value) {
    return value.split(/\r?\n/).map((line)=>line.trim()).find((line)=>line.length > 0)?.slice(0, 200) ?? "";
}
function truncateOutput(value, max = 500) {
    return value.length <= max ? value : `${value.slice(0, max)}…`;
}
function baseResult(command, slot, resolution) {
    const head = resolution.head;
    const executableExists = Boolean(head && (head.resolvedPath !== undefined || head.resolution === "builtin"));
    return {
        ...slot ? {
            slot
        } : {},
        command,
        resolvedPath: head?.resolvedPath,
        executableExists,
        probe: "skipped",
        durationMs: 0,
        at: nowIso()
    };
}
export async function probeCommand(command, options) {
    const platform = options.platform ?? process.platform;
    const env = options.env ?? process.env;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const started = Date.now();
    const resolution = resolveCommand(command, {
        cwd: options.cwd,
        platform,
        env,
        slot: options.slot,
        name: options.slot
    });
    const result = baseResult(command, options.slot, resolution);
    const head = resolution.head;
    if (!resolution.ok || !head) {
        result.probe = "skipped";
        result.error = resolution.errors[0]?.message ?? "命令未解析，无法探针";
        result.durationMs = Date.now() - started;
        return result;
    }
    if (head.resolution === "builtin") {
        result.probe = "skipped";
        result.notes = [
            "builtin：无需探针"
        ];
        result.durationMs = Date.now() - started;
        return result;
    }
    const executable = head.resolvedPath;
    if (!executable) {
        result.probe = "failed";
        result.error = "未解析到可执行文件路径";
        result.durationMs = Date.now() - started;
        return result;
    }
    const toolStem = normalizeToolName(executable);
    const argSets = probeArgsFor(toolStem);
    const notes = [];
    if (resolution.head?.wrapperChain.some((entry)=>entry.targetExists === true)) {
        notes.push("script-exists");
    }
    let lastOutput = "";
    let lastArg = "";
    for (const args of argSets){
        lastArg = args.join(" ");
        const spawned = await runExecutable(executable, args, {
            cwd: options.cwd,
            env,
            timeoutMs,
            platform
        });
        lastOutput = `${spawned.stdout}\n${spawned.stderr}`.trim();
        if (spawned.timedOut) {
            result.probe = "timeout";
            result.probeArg = lastArg;
            result.output = truncateOutput(lastOutput);
            result.error = "探针超时（只读版本参数未在超时内返回）";
            result.durationMs = Date.now() - started;
            if (notes.length) result.notes = notes;
            return result;
        }
        if (spawned.error && spawned.exitCode === null) {
            result.probe = "failed";
            result.probeArg = lastArg;
            result.output = truncateOutput(lastOutput);
            result.error = `${spawned.code ?? "spawn-error"}: ${spawned.error}`;
            result.durationMs = Date.now() - started;
            result.notes = [
                `${issue("ERR-EXEC-010", {
                    detail: `${toolStem} ${lastArg}：${spawned.code}`
                }).message}`,
                ...notes.length ? notes : []
            ];
            return result;
        }
        if (spawned.exitCode === 0) {
            result.probe = "ok";
            result.probeArg = lastArg;
            result.version = firstLine(spawned.stdout || spawned.stderr);
            result.output = truncateOutput(lastOutput);
            result.durationMs = Date.now() - started;
            if (notes.length) result.notes = notes;
            return result;
        }
    }
    result.probe = "best-effort";
    result.probeArg = lastArg;
    result.output = truncateOutput(lastOutput);
    result.error = `${issue("ERR-EXEC-011", {
        detail: `${toolStem} 所有只读版本参数均返回非 0（工具存在但无法确认版本）`
    }).message}`;
    result.durationMs = Date.now() - started;
    if (notes.length) result.notes = notes;
    return result;
}
export async function probeConfiguredCommands(commands, options) {
    const results = [];
    const names = options.slots ?? Object.keys(commands);
    for (const slot of names){
        const command = commands[slot];
        if (typeof command !== "string" || !command.trim()) continue;
        if (!options.force && options.previous?.[slot]) {
            const previous = options.previous[slot];
            if (previous.command === command && previous.probe === "ok") {
                const resolution = resolveCommand(command, {
                    cwd: options.cwd,
                    platform: options.platform,
                    env: options.env,
                    slot,
                    name: slot
                });
                if (resolution.ok && resolution.head?.resolvedPath === previous.resolvedPath) {
                    results.push({
                        ...previous,
                        slot,
                        cached: true,
                        at: nowIso()
                    });
                    continue;
                }
            }
        }
        results.push(await probeCommand(command, {
            ...options,
            slot
        }));
    }
    return results;
}
