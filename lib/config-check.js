import { issue } from "./issues.js";
import { resolveCommand } from "./command-resolve.js";
export const VERIFICATION_COMMAND_NAMES = [
    "build",
    "unit",
    "functional",
    "lint",
    "nfr",
    "smoke",
    "targeted",
    "environment",
    "mutation"
];
export const REQUIRED_VERIFICATION_COMMANDS = [
    "build",
    "unit",
    "functional"
];
export function formatCommandIssue(value) {
    return value.message;
}
function toValidationIssue(value, location) {
    const result = {
        code: value.code,
        severity: value.severity,
        message: value.message,
        location
    };
    if (value.rule) result.rule = value.rule;
    result.protocol = "verify.commands";
    result.protocolVersion = "1.0";
    if (value.expected) result.expected = value.expected;
    if (value.fixExample) result.fixExample = value.fixExample;
    if (value.detail?.tried) result.received = value.detail.tried.slice(0, 8).join("、");
    return result;
}
export function validateVerificationCommandIssues(name, command, cwd, options = {}) {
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
    const resolution = resolveCommand(text, {
        cwd,
        platform: options.platform,
        env: options.env,
        slot: name,
        name
    });
    for (const entry of [
        ...resolution.errors,
        ...resolution.warnings
    ]){
        issues.push(toValidationIssue(entry, "config.commands"));
    }
    return issues;
}
export function validateVerificationCommand(name, command, cwd, options = {}) {
    return validateVerificationCommandIssues(name, command, cwd, options).filter((entry)=>entry.severity === "error").map((entry)=>entry.message);
}
export function validateVerificationCommandsIssues(commands, cwd, options = {}) {
    const issues = [];
    for (const [name, command] of Object.entries(commands)){
        issues.push(...validateVerificationCommandIssues(name, command, cwd, options));
    }
    if (Object.keys(commands).length === 0) {
        issues.push(issue("ERR-CFG-009", undefined, "config.commands"));
    }
    return issues;
}
export function validateVerificationCommands(commands, cwd, options = {}) {
    return validateVerificationCommandsIssues(commands, cwd, options).filter((entry)=>entry.severity === "error").map((entry)=>entry.message);
}
export function missingRequiredCommandIssues(commands) {
    return REQUIRED_VERIFICATION_COMMANDS.filter((name)=>!(commands[name] ?? "").trim()).map((name)=>issue("ERR-CFG-010", {
            name
        }, "config.commands"));
}
export function missingRequiredCommands(commands) {
    return missingRequiredCommandIssues(commands).map((entry)=>entry.message);
}
