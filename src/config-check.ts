/**
 * Verification-command self-check (IMP-0027 / IMP-0039).
 *
 * Before development starts the configured commands must be resolvable: a known command slot, a
 * well-formed single command line, and (when it can be determined) an existing executable/tool.
 * `req_config` rejects bad entries immediately; `req_dev_start` re-checks the full configuration and
 * reports `configOk`/`completed` into the requirement state's baseline triage.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import type { VerificationCommandName } from "./types.js";
import { issue, type IssueCode, type ValidationIssue } from "./issues.js";

export const VERIFICATION_COMMAND_NAMES: VerificationCommandName[] = [
  "build",
  "unit",
  "functional",
  "lint",
  "nfr",
  "smoke",
  "targeted",
];

/** Slots the development gate needs evidence for; `req_dev_start` refuses to run without them. */
export const REQUIRED_VERIFICATION_COMMANDS: VerificationCommandName[] = [
  "build",
  "unit",
  "functional",
];

/** Shell builtins that are resolvable without a file on PATH. */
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
  "exit",
]);

function firstCommandToken(command: string): string {
  const match = /^\s*(?:"([^"]+)"|'([^']+)'|([^\s]+))/.exec(command);
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
}

/** Strip leading `VAR=value` environment prefixes before resolving the executable. */
function executableHead(command: string): string {
  const tokens = command.trim().split(/\s+/);
  for (const token of tokens) {
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) continue;
    return token.replace(/^["']|["']$/g, "");
  }
  return "";
}

function hasExecutableOnPath(name: string, cwd: string): boolean {
  const isWindows = process.platform === "win32";
  const extensions = isWindows
    ? ["", ".exe", ".cmd", ".bat", ".com", ...(process.env.PATHEXT ?? "").split(";").filter(Boolean)]
    : [""];
  const candidates: string[] = [];
  if (name.includes("/") || name.includes("\\") || /^[A-Za-z]:/.test(name)) {
    const full = path.isAbsolute(name) ? name : path.resolve(cwd, name);
    for (const ext of extensions) candidates.push(ext && !full.toLowerCase().endsWith(ext.toLowerCase()) ? `${full}${ext}` : full);
  } else {
    const pathEnv = process.env.PATH ?? "";
    for (const dir of pathEnv.split(path.delimiter).filter(Boolean)) {
      for (const ext of extensions) {
        const candidate = path.join(dir, name);
        candidates.push(ext && !candidate.toLowerCase().endsWith(ext.toLowerCase()) ? `${candidate}${ext}` : candidate);
      }
    }
  }
  return candidates.some((candidate) => {
    try {
      return existsSync(candidate);
    } catch {
      return false;
    }
  });
}

/**
 * Structured issues for one command entry; empty means well-formed and resolvable. Pure except for
 * the best-effort PATH / path resolution of the executable head.
 */
export function validateVerificationCommandIssues(
  name: string,
  command: string | undefined,
  cwd: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (code: IssueCode, params?: Record<string, string | number>): void => {
    issues.push(issue(code, params, "config.commands"));
  };
  if (!VERIFICATION_COMMAND_NAMES.includes(name as VerificationCommandName)) {
    add("ERR-CFG-001", { name, allowed: VERIFICATION_COMMAND_NAMES.join("、") });
  }
  const text = (command ?? "").trim();
  if (!text) {
    add("ERR-CFG-002", { name });
    return issues;
  }
  if (/[\r\n\0]/.test(text)) {
    add("ERR-CFG-003", { name });
    return issues;
  }
  if (/^[|&;<>]/.test(text)) {
    add("ERR-CFG-004", { name });
    return issues;
  }
  // Balanced quotes: an unterminated quote cannot be parsed into a command line.
  if ((text.match(/"/g)?.length ?? 0) % 2 !== 0 || (text.match(/'/g)?.length ?? 0) % 2 !== 0) {
    add("ERR-CFG-005", { name });
    return issues;
  }
  const head = executableHead(text);
  if (!head || !firstCommandToken(text)) {
    add("ERR-CFG-006", { name });
    return issues;
  }
  if (/[$`(){}]/.test(head)) {
    add("ERR-CFG-007", { name, head });
    return issues;
  }
  const bare = path.basename(head).toLowerCase().replace(/\.(exe|cmd|bat|com)$/i, "");
  if (SHELL_BUILTINS.has(bare)) return issues;
  if (!hasExecutableOnPath(head, cwd)) {
    add("ERR-CFG-008", { name, head });
  }
  return issues;
}

/** Errors for one command entry; empty means well-formed and resolvable. */
export function validateVerificationCommand(
  name: string,
  command: string | undefined,
  cwd: string,
): string[] {
  return validateVerificationCommandIssues(name, command, cwd).map((entry) => entry.message);
}

/** Structured issues for every configured command entry. */
export function validateVerificationCommandsIssues(
  commands: Record<string, string>,
  cwd: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const [name, command] of Object.entries(commands)) {
    issues.push(...validateVerificationCommandIssues(name, command, cwd));
  }
  if (Object.keys(commands).length === 0) {
    issues.push(issue("ERR-CFG-009", undefined, "config.commands"));
  }
  return issues;
}

/** Validate every configured command entry; returns all errors (name + format + executable). */
export function validateVerificationCommands(
  commands: Record<string, string>,
  cwd: string,
): string[] {
  return validateVerificationCommandsIssues(commands, cwd).map((entry) => entry.message);
}

/** Structured required-slot issues for `req_dev_start`. */
export function missingRequiredCommandIssues(commands: Record<string, string>): ValidationIssue[] {
  return REQUIRED_VERIFICATION_COMMANDS.filter((name) => !(commands[name] ?? "").trim()).map((name) =>
    issue("ERR-CFG-010", { name }, "config.commands"),
  );
}

/** Required-slot errors for `req_dev_start`. */
export function missingRequiredCommands(commands: Record<string, string>): string[] {
  return missingRequiredCommandIssues(commands).map((entry) => entry.message);
}
