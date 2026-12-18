import { issue } from "./issues.js";
import { getProtocol, protocolRules } from "./protocol-registry.js";
export const COMMAND_RULES = protocolRules("verify.commands");
export const WRAPPERS = COMMAND_RULES.wrappers;
const RULES = COMMAND_RULES;
function fixExampleFor(kind) {
    const protocol = getProtocol("verify.commands");
    const valid = protocol?.examples.valid ?? [];
    const pick = (id)=>valid.find((example)=>example.id === id)?.text;
    const defaults = {
        injection: 'node --test "test/*.test.mjs"（拆成单条命令；复杂流程写进 build 脚本）',
        quote: 'node --test "test/a.test.mjs"',
        control: 'node --test "test/*.test.mjs"',
        targetsSlot: pick("commands.targets") ?? "node --test {targets}",
        targetsQuote: pick("commands.targets") ?? "node --test {targets}",
        wrapperTarget: "npx vitest run",
        headMissing: pick("commands.env-and-node") ?? 'node --test "test/*.test.mjs"'
    };
    return defaults[kind] ?? 'node --test "test/*.test.mjs"';
}
function grammarIssue(name, rule, detail, meta = {}) {
    return issue("ERR-PROTO-030", {
        detail: `验证命令「${name}」${detail}`
    }, "config.commands", {
        rule,
        protocol: "verify.commands",
        protocolVersion: "1.0",
        ...meta
    });
}
function baseName(value) {
    const normalized = value.replace(/\\/g, "/");
    return normalized.slice(normalized.lastIndexOf("/") + 1);
}
export function normalizeToolName(value) {
    return baseName(value).toLowerCase().replace(/\.(exe|cmd|bat|com|ps1)$/i, "");
}
export function splitCommandLine(command, options = {}) {
    const name = options.name ?? "(command)";
    const text = String(command ?? "");
    const tokens = [];
    const issues = [];
    let current = "";
    let raw = "";
    let quoted = false;
    let quote;
    let tokenQuoted = false;
    let quoteUnbalanced = false;
    let sawNonSpace = false;
    const flush = ()=>{
        if (raw.length === 0 && current.length === 0) return;
        tokens.push({
            value: current,
            raw: raw || current,
            quoted: tokenQuoted
        });
        current = "";
        raw = "";
        tokenQuoted = false;
    };
    const pushInjection = (value)=>{
        issues.push(grammarIssue(name, "commands.injection", `含禁止的 shell 操作符/命令替换「${value}」；请拆成单条命令或在 build 脚本中实现（保留 ERR-SEC-002 语义）。`, {
            expected: "单条命令，不含引号外 ; && || | 重定向 反引号 $( ${ 与控制字符",
            received: value,
            fixExample: fixExampleFor("injection")
        }));
    };
    for(let i = 0; i < text.length; i += 1){
        const ch = text[i];
        if (quote) {
            if (ch === quote) {
                quote = undefined;
                raw += ch;
                continue;
            }
            if (quote === '"' && ch === "\\" && text[i + 1] === '"') {
                current += '"';
                raw += '\\"';
                i += 1;
                continue;
            }
            current += ch;
            raw += ch;
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            tokenQuoted = true;
            quoted = true;
            raw += ch;
            continue;
        }
        if (/[ \t]/.test(ch)) {
            flush();
            continue;
        }
        if (/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(ch)) {
            continue;
        }
        const two = text.slice(i, i + 2);
        if (two === "&&" || two === "||" || two === ">>" || two === "<<" || two === "$(" || two === "${") {
            pushInjection(two);
            i += 1;
            continue;
        }
        if (ch === "&") {
            if (!sawNonSpace && RULES.allowLeadingAmpersand) {
                continue;
            }
            pushInjection("&");
            continue;
        }
        if (ch === ";" || ch === "|" || ch === ">" || ch === "<" || ch === "`") {
            pushInjection(ch);
            continue;
        }
        if (ch === "%") {
            const rest = text.slice(i);
            const envMatch = /^%[A-Za-z_][A-Za-z0-9_]*%/.exec(rest);
            if (envMatch) {
                pushInjection(envMatch[0]);
                i += envMatch[0].length - 1;
                continue;
            }
        }
        if (ch === "$" && /[A-Za-z_{(@*#?!$]/.test(text[i + 1] ?? "")) {
            pushInjection(`$${text[i + 1]}`);
            i += 1;
            continue;
        }
        sawNonSpace = true;
        current += ch;
        raw += ch;
    }
    if (quote) {
        quoteUnbalanced = true;
        issues.push(grammarIssue(name, "commands.quote", `引号不配对，无法解析为单行命令（缺少闭合引号 ${quote}）。`, {
            expected: "引号成对；路径含空格时用双引号整体包裹",
            received: text.slice(0, 120),
            fixExample: fixExampleFor("quote")
        }));
    }
    flush();
    void quoted;
    return {
        tokens: quoteUnbalanced ? [] : tokens,
        issues
    };
}
function firstNonOption(args, optionsWithValue = new Set()) {
    for(let i = 0; i < args.length; i += 1){
        const token = args[i];
        if (token.value === "--") continue;
        if (token.value.startsWith("-")) {
            if (optionsWithValue.has(token.value.toLowerCase())) i += 1;
            continue;
        }
        return token;
    }
    return undefined;
}
function analyzeWrapper(base, head, args) {
    const info = (wrapper, target, targetKind, extra = {})=>({
            wrapper: {
                wrapper,
                body: head,
                target,
                targetKind,
                args,
                ...extra
            }
        });
    if (base === "npx" || base === "bunx") {
        const target = firstNonOption(args, new Set([
            "-p",
            "--package"
        ]));
        if (!target) return {
            missing: base
        };
        return info(base, target, "package");
    }
    if (base === "npm") {
        const sub = args[0]?.value;
        if (!sub) return {
            missing: "npm"
        };
        if (sub === "run" || sub === "run-script") {
            const target = args[1];
            if (!target) return {
                missing: "npm run"
            };
            return info("npm run", target, "script-name", {
                scriptName: target.value
            });
        }
        if (sub === "exec" || sub === "x") {
            const target = firstNonOption(args.slice(1), new Set([
                "-p",
                "--package"
            ]));
            if (!target) return {
                missing: "npm exec"
            };
            return info("npm exec", target, "package");
        }
        if (sub === "test" || sub === "start" || sub === "restart" || sub === "stop") {
            return info(`npm ${sub}`, args[0], "script-name", {
                scriptName: sub
            });
        }
        return info("npm", args[0], "package");
    }
    if (base === "pnpm") {
        const sub = args[0]?.value;
        if (!sub) return {
            missing: "pnpm"
        };
        if (sub === "run") {
            const target = args[1];
            if (!target) return {
                missing: "pnpm run"
            };
            return info("pnpm run", target, "script-name", {
                scriptName: target.value
            });
        }
        if (sub === "exec" || sub === "dlx") {
            const target = firstNonOption(args.slice(1));
            if (!target) return {
                missing: `pnpm ${sub}`
            };
            return info(`pnpm ${sub}`, target, "package");
        }
        if (sub === "test") return info("pnpm test", args[0], "script-name", {
            scriptName: "test"
        });
        return info("pnpm", args[0], sub.startsWith("-") ? "none" : "script-name", sub.startsWith("-") ? {} : {
            scriptName: sub
        });
    }
    if (base === "yarn") {
        const sub = args[0]?.value;
        if (!sub) return {
            missing: "yarn"
        };
        if (sub === "run") {
            const target = args[1];
            if (!target) return {
                missing: "yarn run"
            };
            return info("yarn run", target, "script-name", {
                scriptName: target.value
            });
        }
        if (sub === "exec" || sub === "dlx") {
            const target = firstNonOption(args.slice(1));
            if (!target) return {
                missing: `yarn ${sub}`
            };
            return info(`yarn ${sub}`, target, "package");
        }
        if (sub.startsWith("-")) return info("yarn", undefined, "none");
        return info("yarn", args[0], "script-name", {
            scriptName: sub
        });
    }
    if (base === "bun") {
        const sub = args[0]?.value;
        if (!sub) return {
            missing: "bun"
        };
        if (sub === "x") {
            const target = firstNonOption(args.slice(1));
            if (!target) return {
                missing: "bun x"
            };
            return info("bun x", target, "package");
        }
        if (sub === "run") {
            const target = args[1];
            if (!target) return {
                missing: "bun run"
            };
            return info("bun run", target, "script-name", {
                scriptName: target.value
            });
        }
        if (sub.startsWith("-")) return info("bun", undefined, "none");
        return info("bun", args[0], "script-name", {
            scriptName: sub
        });
    }
    if (base === "node") {
        if (args.length === 0) return {
            missing: "node"
        };
        let sawAction = false;
        for(let i = 0; i < args.length; i += 1){
            const token = args[i];
            const value = token.value;
            if (value === "-e" || value === "--eval" || value === "-p" || value === "--print") {
                sawAction = true;
                return info("node", undefined, "inline");
            }
            if (value === "--test" || value.startsWith("--test-")) {
                sawAction = true;
                const target = firstNonOption(args.slice(i + 1));
                return info("node --test", target, target ? "test-pattern" : "none");
            }
            if ([
                "-r",
                "--require",
                "--import",
                "--loader",
                "--experimental-loader"
            ].includes(value)) {
                i += 1;
                sawAction = true;
                continue;
            }
            if (value.startsWith("-")) continue;
            return info("node", token, "local-script");
        }
        if (!sawAction) return info("node", undefined, "none");
        return info("node", undefined, "none");
    }
    if (base === "python" || base === "python3" || base === "py") {
        if (args.length === 0) return {
            missing: base
        };
        for(let i = 0; i < args.length; i += 1){
            const token = args[i];
            if (token.value === "-m") {
                const module = args[i + 1];
                if (!module) return {
                    missing: `${base} -m`
                };
                return info(`${base} -m`, module, "module", {
                    moduleName: module.value
                });
            }
            if (token.value === "-c") {
                if (!args[i + 1]) return {
                    missing: `${base} -c`
                };
                return info(base, undefined, "inline");
            }
            if (token.value.startsWith("-")) continue;
            return info(base, token, "local-script");
        }
        return info(base, undefined, "none");
    }
    if (base === "pwsh" || base === "powershell") {
        if (args.length === 0) return {
            missing: base
        };
        for(let i = 0; i < args.length; i += 1){
            const token = args[i];
            const low = token.value.toLowerCase();
            if (low === "-file" || low === "-f") {
                const target = args[i + 1];
                if (!target) return {
                    missing: `${base} -File`
                };
                return info(`${base} -File`, target, "local-script");
            }
            if (low === "-command" || low === "-c") {
                const target = args[i + 1];
                if (!target) return {
                    missing: `${base} -Command`
                };
                return info(base, target, "command-string");
            }
            if ([
                "-executionpolicy",
                "-ep",
                "-workingdirectory",
                "-wd",
                "-configurationname",
                "-settingsfile"
            ].includes(low)) {
                i += 1;
                continue;
            }
            if (low.startsWith("-")) continue;
            return info(base, token, "local-script");
        }
        return info(base, undefined, "none");
    }
    if (base === "bash" || base === "sh") {
        if (args.length === 0) return {
            missing: base
        };
        const first = args[0];
        if (first.value === "-c") {
            if (!args[1]) return {
                missing: `${base} -c`
            };
            return info(base, args[1], "command-string");
        }
        if (first.value.startsWith("-")) return info(base, undefined, "none");
        return info(base, first, "local-script");
    }
    if (base === "cmd") {
        const sub = args[0]?.value?.toLowerCase();
        if ((sub === "/c" || sub === "/k") && args[1]) {
            return info("cmd /c", args[1], "command-string");
        }
        return {
            missing: "cmd /c"
        };
    }
    if (base === "deno") {
        if (args[0]?.value !== "run") return {
            missing: "deno run"
        };
        const target = firstNonOption(args.slice(1));
        if (!target) return {
            missing: "deno run"
        };
        return info("deno run", target, "local-script");
    }
    if (base === "uv") {
        if (args[0]?.value !== "run") return {
            missing: "uv run"
        };
        const target = firstNonOption(args.slice(1));
        if (!target) return {
            missing: "uv run"
        };
        return info("uv run", target, "package");
    }
    if (base === "poetry") {
        if (args[0]?.value !== "run") return {
            missing: "poetry run"
        };
        const target = firstNonOption(args.slice(1));
        if (!target) return {
            missing: "poetry run"
        };
        return info("poetry run", target, "package");
    }
    if (base === "corepack") {
        const target = args[0];
        if (!target) return {
            missing: "corepack"
        };
        return info("corepack", target, "package");
    }
    return {};
}
export function parseCommandLine(command, options = {}) {
    const name = options.name ?? "(command)";
    const text = String(command ?? "");
    const issues = [];
    const controlMatch = /[\r\n\0-\u0008\u000b\u000c\u000e-\u001f\u007f]/.exec(text);
    if (controlMatch) {
        const label = controlMatch[0] === "\r" || controlMatch[0] === "\n" ? "换行或控制字符" : "控制字符";
        issues.push(grammarIssue(name, "commands.control", `包含${label}，无法解析为单行命令。`, {
            expected: "单行命令，不含换行/控制字符",
            received: JSON.stringify(text.slice(0, 80)),
            fixExample: fixExampleFor("control")
        }));
    }
    const { tokens, issues: splitIssues } = splitCommandLine(text, {
        name
    });
    issues.push(...splitIssues);
    const parsed = {
        ok: false,
        command: text,
        tokens,
        envPrefix: [],
        argv: [],
        targets: {
            present: false,
            quoted: false
        },
        issues
    };
    const envPattern = new RegExp(RULES.envPrefixPattern || "^[A-Za-z_][A-Za-z0-9_]*=");
    let index = 0;
    while(index < tokens.length && envPattern.test(tokens[index].value)){
        parsed.envPrefix.push(tokens[index].value);
        index += 1;
    }
    const remaining = tokens.slice(index);
    if (remaining.length === 0) {
        if (!controlMatch && splitIssues.length === 0) {
            issues.push(grammarIssue(name, "commands.head.missing", "缺少可执行命令名（只有环境变量前缀或为空）。", {
                expected: "环境变量前缀之后必须有可执行命令，例如 PYTHONPATH=src node -e \"process.exit(0)\"",
                received: text.slice(0, 120) || "(空)",
                fixExample: fixExampleFor("headMissing")
            }));
        }
        return parsed;
    }
    parsed.head = remaining[0];
    parsed.argv = remaining.slice(1);
    for (const token of remaining){
        if (!token.value.includes("{targets}")) continue;
        parsed.targets.present = true;
        if (token.quoted) {
            parsed.targets.quoted = true;
            issues.push(grammarIssue(name, "commands.targets.quote", "的 {targets} 位于引号内；{targets} 必须在引号外才能逐目标安全替换。", {
                expected: "targets 占位符位于引号外",
                received: token.raw,
                fixExample: fixExampleFor("targetsQuote")
            }));
        }
        if (options.slot !== undefined && options.slot !== RULES.targetsSlot) {
            issues.push(grammarIssue(name, "commands.targets.slot", `在非 targeted 槽位（${options.slot}）使用了 {targets}；{targets} 只在 ${RULES.targetsSlot} 槽位允许。`, {
                expected: `仅 ${RULES.targetsSlot} 槽位可使用 {targets}`,
                received: `slot=${options.slot}`,
                fixExample: fixExampleFor("targetsSlot")
            }));
        }
    }
    const base = normalizeToolName(parsed.head.value);
    if ((RULES.wrappers ?? []).some((entry)=>entry.split(" ")[0] === base || entry === base)) {
        const wrapperResult = analyzeWrapper(base, parsed.head, parsed.argv);
        if (wrapperResult.missing) {
            issues.push(grammarIssue(name, "commands.wrapper.target", `包装器「${wrapperResult.missing}」缺少目标参数；请补充要运行的脚本/包/模块。`, {
                expected: `${wrapperResult.missing} <目标>（例如 npx vitest run / npm run build / node scripts/check.mjs）`,
                received: text.slice(0, 160),
                fixExample: fixExampleFor("wrapperTarget")
            }));
        }
        if (wrapperResult.wrapper) parsed.wrapper = wrapperResult.wrapper;
    }
    parsed.ok = issues.every((value)=>value.severity !== "error");
    return parsed;
}
