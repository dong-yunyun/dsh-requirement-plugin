/**
 * Verification-command self-check (IMP-0027 / IMP-0039 / TODO 90c / TODO 93).
 *
 * Delegates grammar + static resolution to `command-grammar.ts` / `command-resolve.ts`; keeps the
 * historical slot/empty/required-slot codes and message keywords while adding structured
 * ERR-PROTO-030 / ERR-EXEC-* issues with tried candidates, fixes and the protocol reference.
 */
import type { VerificationCommandName } from "./types.js";
import { issue, type IssueCode, type ValidationIssue } from "./issues.js";
import { resolveCommand, type CommandResolutionIssue } from "./command-resolve.js";

export const VERIFICATION_COMMAND_NAMES: VerificationCommandName[] = [
  "build",
  "unit",
  "functional",
  "lint",
  "nfr",
  "smoke",
  "targeted",
  "environment",
  "mutation",
];

/** Slots the development gate needs evidence for; `req_dev_start` refuses to run without them. */
export const REQUIRED_VERIFICATION_COMMANDS: VerificationCommandName[] = [
  "build",
  "unit",
  "functional",
];

export function formatCommandIssue(value: CommandResolutionIssue): string {
  return value.message;
}

function toValidationIssue(value: CommandResolutionIssue, location: string): ValidationIssue {
  const result: ValidationIssue = {
    code: value.code,
    severity: value.severity,
    message: value.message,
    location,
  };
  if (value.rule) result.rule = value.rule;
  result.protocol = "verify.commands";
  result.protocolVersion = "1.0";
  if (value.expected) result.expected = value.expected;
  if (value.fixExample) result.fixExample = value.fixExample;
  if (value.detail?.tried) result.received = value.detail.tried.slice(0, 8).join("、");
  return result;
}

export interface CommandCheckOptions {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
}

/**
 * Structured issues for one command entry (errors + warnings); empty means well-formed and
 * resolvable. Pure except for best-effort PATH/filesystem resolution; never executes the command.
 */
export function validateVerificationCommandIssues(
  name: string,
  command: string | undefined,
  cwd: string,
  options: CommandCheckOptions = {},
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
  const resolution = resolveCommand(text, {
    cwd,
    platform: options.platform,
    env: options.env,
    slot: name,
    name,
  });
  for (const entry of [...resolution.errors, ...resolution.warnings]) {
    issues.push(toValidationIssue(entry, "config.commands"));
  }
  return issues;
}

/** Errors for one command entry; empty means well-formed and resolvable. */
export function validateVerificationCommand(
  name: string,
  command: string | undefined,
  cwd: string,
  options: CommandCheckOptions = {},
): string[] {
  return validateVerificationCommandIssues(name, command, cwd, options)
    .filter((entry) => entry.severity === "error")
    .map((entry) => entry.message);
}

/** Structured issues for every configured command entry (errors + warnings). */
export function validateVerificationCommandsIssues(
  commands: Record<string, string>,
  cwd: string,
  options: CommandCheckOptions = {},
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const [name, command] of Object.entries(commands)) {
    issues.push(...validateVerificationCommandIssues(name, command, cwd, options));
  }
  if (Object.keys(commands).length === 0) {
    issues.push(issue("ERR-CFG-009", undefined, "config.commands"));
  }
  return issues;
}

/** Validate every configured command entry; returns all error messages (warnings excluded). */
export function validateVerificationCommands(
  commands: Record<string, string>,
  cwd: string,
  options: CommandCheckOptions = {},
): string[] {
  return validateVerificationCommandsIssues(commands, cwd, options)
    .filter((entry) => entry.severity === "error")
    .map((entry) => entry.message);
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
