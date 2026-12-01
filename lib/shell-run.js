import { spawn } from "node:child_process";
const MAX_CAPTURE = 8 * 1024 * 1024;
export function directRunner(command, cwd, timeoutMs) {
    const started = Date.now();
    return new Promise((resolve)=>{
        const child = spawn(command, {
            cwd,
            shell: true,
            env: {
                ...process.env,
                GIT_TERMINAL_PROMPT: "0"
            }
        });
        let stdout = "";
        let stderr = "";
        let settled = false;
        const append = (current, chunk)=>{
            if (current.length >= MAX_CAPTURE) return current;
            return (current + chunk.toString("utf8")).slice(0, MAX_CAPTURE);
        };
        const finish = (result)=>{
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(result);
        };
        const timer = setTimeout(()=>{
            child.kill();
            finish({
                exitCode: 124,
                durationMs: Date.now() - started,
                stdout,
                stderr: `${stderr}\n命令被超时终止（${timeoutMs}ms）`
            });
        }, timeoutMs);
        child.stdout?.on("data", (chunk)=>{
            stdout = append(stdout, chunk);
        });
        child.stderr?.on("data", (chunk)=>{
            stderr = append(stderr, chunk);
        });
        child.on("error", (error)=>{
            finish({
                exitCode: 1,
                durationMs: Date.now() - started,
                stdout,
                stderr: `${stderr}\n${error.message}`
            });
        });
        child.on("close", (code, signal)=>{
            finish({
                exitCode: typeof code === "number" ? code : 1,
                durationMs: Date.now() - started,
                stdout,
                stderr: signal ? `${stderr}\n[killed by signal: ${signal}]` : stderr
            });
        });
    });
}
let activeRunner = directRunner;
export function setShellRunner(runner) {
    activeRunner = runner ?? directRunner;
}
export function runShellCommand(command, cwd, timeoutMs) {
    return activeRunner(command, cwd, timeoutMs);
}
