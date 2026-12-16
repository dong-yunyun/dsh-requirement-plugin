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
 * Errors for one command entry; empty means well-formed and resolvable. Pure except for the
 * best-effort PATH / path resolution of the executable head.
 */
export function validateVerificationCommand(
  name: string,
  command: string | undefined,
  cwd: string,
): string[] {
  const errors: string[] = [];
  if (!VERIFICATION_COMMAND_NAMES.includes(name as VerificationCommandName)) {
    errors.push(
      `未知验证命令槽位「${name}」；允许：${VERIFICATION_COMMAND_NAMES.join("、")}。`,
    );
  }
  const text = (command ?? "").trim();
  if (!text) {
    errors.push(`验证命令「${name}」为空，无法解析执行。`);
    return errors;
  }
  if (/[\r\n\0]/.test(text)) {
    errors.push(`验证命令「${name}」包含换行或控制字符，必须是单条可解析命令。`);
    return errors;
  }
  if (/^[|&;<>]/.test(text)) {
    errors.push(`验证命令「${name}」以 shell 操作符开头，无法解析可执行命令。`);
    return errors;
  }
  // Balanced quotes: an unterminated quote cannot be parsed into a command line.
  if ((text.match(/"/g)?.length ?? 0) % 2 !== 0 || (text.match(/'/g)?.length ?? 0) % 2 !== 0) {
    errors.push(`验证命令「${name}」引号不配对，无法解析执行。`);
    return errors;
  }
  const head = executableHead(text);
  if (!head || !firstCommandToken(text)) {
    errors.push(`验证命令「${name}」缺少可执行命令名。`);
    return errors;
  }
  if (/[$`(){}]/.test(head)) {
    errors.push(`验证命令「${name}」的可执行命令名包含未解析的 shell 展开：${head}。`);
    return errors;
  }
  const bare = path.basename(head).toLowerCase().replace(/\.(exe|cmd|bat|com)$/i, "");
  if (SHELL_BUILTINS.has(bare)) return errors;
  if (!hasExecutableOnPath(head, cwd)) {
    errors.push(
      `验证命令「${name}」可执行工具不存在或不可解析：${head}（请确认已在 PATH 中或改用可执行路径）。`,
    );
  }
  return errors;
}

/** Validate every configured command entry; returns all errors (name + format + executable). */
export function validateVerificationCommands(
  commands: Record<string, string>,
  cwd: string,
): string[] {
  const errors: string[] = [];
  for (const [name, command] of Object.entries(commands)) {
    errors.push(...validateVerificationCommand(name, command, cwd));
  }
  if (Object.keys(commands).length === 0) {
    errors.push("没有配置任何验证命令；请由主控调用 req_config(commands={...})。");
  }
  return errors;
}

/** Required-slot errors for `req_dev_start`. */
export function missingRequiredCommands(commands: Record<string, string>): string[] {
  return REQUIRED_VERIFICATION_COMMANDS.filter(
    (name) => !(commands[name] ?? "").trim(),
  ).map((name) => `缺少必需验证命令槽位：${name}。请由主控调用 req_config 配置。`);
}
