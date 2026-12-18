import { existsSync } from "node:fs";
import path from "node:path";
import { issue } from "./issues.js";
export const VERIFICATION_COMMAND_NAMES = [
    "build",
    "unit",
    "functional",
    "lint",
    "nfr",
    "smoke",
    "targeted"
];
export const REQUIRED_VERIFICATION_COMMANDS = [
    "build",
    "unit",
    "functional"
];
const SHELL_BUILTINS = new Set([
    "echo",
    "cd",
    "set",
    "export",
    "true",
    "false",
    "type",
    "dir",
    "copy",
    "del",
    "mkdir",
    "rmdir",
    "start",
    "call",
    "exit"
]);
function firstCommandToken(command) {
    const match = /^\s*(?:"([^"]+)"|'([^']+)'|([^\s]+))/.exec(command);
    return (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
}
function executableHead(command) {
    const tokens = command.trim().split(/\s+/);
    for (const token of tokens){
        if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) continue;
        return token.replace(/^["']|["']$/g, "");
    }
    return "";
}
function hasExecutableOnPath(name, cwd) {
    const isWindows = process.platform === "win32";
    const extensions = isWindows ? [
        "",
        ".exe",
        ".cmd",
        ".bat",
        ".com",
        ...(process.env.PATHEXT ?? "").split(";").filter(Boolean)
    ] : [
        ""
    ];
    const candidates = [];
    if (name.includes("/") || name.includes("\\") || /^[A-Za-z]:/.test(name)) {
        const full = path.isAbsolute(name) ? name : path.resolve(cwd, name);
        for (const ext of extensions)candidates.push(ext && !full.toLowerCase().endsWith(ext.toLowerCase()) ? `${full}${ext}` : full);
    } else {
        const pathEnv = process.env.PATH ?? "";
        for (const dir of pathEnv.split(path.delimiter).filter(Boolean)){
            for (const ext of extensions){
                const candidate = path.join(dir, name);
                candidates.push(ext && !candidate.toLowerCase().endsWith(ext.toLowerCase()) ? `${candidate}${ext}` : candidate);
            }
        }
    }
    return candidates.some((candidate)=>{
        try {
            return existsSync(candidate);
        } catch  {
            return false;
        }
    });
}
export function validateVerificationCommandIssues(name, command, cwd) {
    const issues = [];
    const add = (code, params)=>{
        issues.push(issue(code, params, "config.commands"));
    };
    if (!VERIFICATION_COMMAND_NAMES.includes(name)) {
        add("ERR-CFG-001", {
            name,
            allowed: VERIFICATION_COMMAND_NAMES.join("、")
        });
    }
    const text = (command ?? "").trim();
    if (!text) {
        add("ERR-CFG-002", {
            name
        });
        return issues;
    }
    if (/[\r\n\0]/.test(text)) {
        add("ERR-CFG-003", {
            name
        });
        return issues;
    }
    if (/^[|&;<>]/.test(text)) {
        add("ERR-CFG-004", {
            name
        });
        return issues;
    }
    if ((text.match(/"/g)?.length ?? 0) % 2 !== 0 || (text.match(/'/g)?.length ?? 0) % 2 !== 0) {
        add("ERR-CFG-005", {
            name
        });
        return issues;
    }
    const head = executableHead(text);
    if (!head || !firstCommandToken(text)) {
        add("ERR-CFG-006", {
            name
        });
        return issues;
    }
    if (/[$`(){}]/.test(head)) {
        add("ERR-CFG-007", {
            name,
            head
        });
        return issues;
    }
    const bare = path.basename(head).toLowerCase().replace(/\.(exe|cmd|bat|com)$/i, "");
    if (SHELL_BUILTINS.has(bare)) return issues;
    if (!hasExecutableOnPath(head, cwd)) {
        add("ERR-CFG-008", {
            name,
            head
        });
    }
    return issues;
}
export function validateVerificationCommand(name, command, cwd) {
    return validateVerificationCommandIssues(name, command, cwd).map((entry)=>entry.message);
}
export function validateVerificationCommandsIssues(commands, cwd) {
    const issues = [];
    for (const [name, command] of Object.entries(commands)){
        issues.push(...validateVerificationCommandIssues(name, command, cwd));
    }
    if (Object.keys(commands).length === 0) {
        issues.push(issue("ERR-CFG-009", undefined, "config.commands"));
    }
    return issues;
}
export function validateVerificationCommands(commands, cwd) {
    return validateVerificationCommandsIssues(commands, cwd).map((entry)=>entry.message);
}
export function missingRequiredCommandIssues(commands) {
    return REQUIRED_VERIFICATION_COMMANDS.filter((name)=>!(commands[name] ?? "").trim()).map((name)=>issue("ERR-CFG-010", {
            name
        }, "config.commands"));
}
export function missingRequiredCommands(commands) {
    return missingRequiredCommandIssues(commands).map((entry)=>entry.message);
}
