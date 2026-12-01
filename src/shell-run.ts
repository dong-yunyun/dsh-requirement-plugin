/**
 * The one place a requirement gate runs a shell command.
 *
 * The host layer (`index.js`) installs a runner backed by the Harness shell service when the
 * profile mounts one, so evidence-producing commands inherit the active sandbox policy. Without
 * a shell service the fallback below keeps the plugin usable in a bare profile.
 */
import { spawn } from "node:child_process";

export interface ShellCommandResult {
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
}

export type ShellRunner = (
  command: string,
  cwd: string,
  timeoutMs: number,
) => Promise<ShellCommandResult>;

const MAX_CAPTURE = 8 * 1024 * 1024;

export function directRunner(
  command: string,
  cwd: string,
  timeoutMs: number,
): Promise<ShellCommandResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const append = (current: string, chunk: Buffer): string => {
      if (current.length >= MAX_CAPTURE) return current;
      return (current + chunk.toString("utf8")).slice(0, MAX_CAPTURE);
    };
    const finish = (result: ShellCommandResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({
        exitCode: 124,
        durationMs: Date.now() - started,
        stdout,
        stderr: `${stderr}\n命令被超时终止（${timeoutMs}ms）`,
      });
    }, timeoutMs);
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout = append(stdout, chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = append(stderr, chunk);
    });
    child.on("error", (error: Error) => {
      finish({
        exitCode: 1,
        durationMs: Date.now() - started,
        stdout,
        stderr: `${stderr}\n${error.message}`,
      });
    });
    child.on("close", (code: number | null, signal: NodeJS.Signals | null) => {
      finish({
        exitCode: typeof code === "number" ? code : 1,
        durationMs: Date.now() - started,
        stdout,
        stderr: signal ? `${stderr}\n[killed by signal: ${signal}]` : stderr,
      });
    });
  });
}

let activeRunner: ShellRunner = directRunner;

export function setShellRunner(runner: ShellRunner | undefined): void {
  activeRunner = runner ?? directRunner;
}

export function runShellCommand(
  command: string,
  cwd: string,
  timeoutMs: number,
): Promise<ShellCommandResult> {
  return activeRunner(command, cwd, timeoutMs);
}
