import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { nowIso } from "./util.js";
import { requirementDir } from "./requirement-paths.js";
export class StateLockError extends Error {
    code;
    holder;
    lockPath;
    constructor(code, message, lockPath, holder){
        super(message);
        this.name = "StateLockError";
        this.code = code;
        this.lockPath = lockPath;
        if (holder) this.holder = holder;
    }
}
const DEFAULTS = {
    timeoutMs: 60000,
    staleMs: 300000,
    pollMinMs: 25,
    pollMaxMs: 400
};
let globalOptions = {
    ...DEFAULTS
};
function positive(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : fallback;
}
export function setStateLockOptions(options) {
    globalOptions = {
        timeoutMs: options.timeoutMs !== undefined ? positive(options.timeoutMs, DEFAULTS.timeoutMs) : globalOptions.timeoutMs,
        staleMs: options.staleMs !== undefined ? positive(options.staleMs, DEFAULTS.staleMs) : globalOptions.staleMs,
        pollMinMs: options.pollMinMs !== undefined ? positive(options.pollMinMs, DEFAULTS.pollMinMs) : globalOptions.pollMinMs,
        pollMaxMs: options.pollMaxMs !== undefined ? positive(options.pollMaxMs, DEFAULTS.pollMaxMs) : globalOptions.pollMaxMs,
        sessionID: options.sessionID ?? globalOptions.sessionID
    };
}
export function getStateLockOptions() {
    return {
        ...globalOptions
    };
}
export function resetStateLockOptions() {
    globalOptions = {
        ...DEFAULTS
    };
}
function resolveOptions(options) {
    return {
        timeoutMs: options?.timeoutMs !== undefined ? positive(options.timeoutMs, globalOptions.timeoutMs) : globalOptions.timeoutMs,
        staleMs: options?.staleMs !== undefined ? positive(options.staleMs, globalOptions.staleMs) : globalOptions.staleMs,
        pollMinMs: options?.pollMinMs !== undefined ? positive(options.pollMinMs, globalOptions.pollMinMs) : globalOptions.pollMinMs,
        pollMaxMs: options?.pollMaxMs !== undefined ? positive(options.pollMaxMs, globalOptions.pollMaxMs) : globalOptions.pollMaxMs,
        sessionID: options?.sessionID ?? globalOptions.sessionID
    };
}
function sleep(ms) {
    return new Promise((resolve)=>setTimeout(resolve, ms));
}
function isPidAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        const code = error.code;
        return code !== "ESRCH";
    }
}
function readOwner(lockPath) {
    try {
        const parsed = JSON.parse(readFileSync(lockPath, "utf8"));
        if (typeof parsed?.pid !== "number" || typeof parsed?.token !== "string") return undefined;
        return {
            pid: parsed.pid,
            hostname: typeof parsed.hostname === "string" ? parsed.hostname : "",
            sessionID: typeof parsed.sessionID === "string" ? parsed.sessionID : undefined,
            token: parsed.token,
            acquiredAt: typeof parsed.acquiredAt === "string" ? parsed.acquiredAt : ""
        };
    } catch  {
        return undefined;
    }
}
function unlinkQuiet(lockPath) {
    try {
        unlinkSync(lockPath);
    } catch  {}
}
function tryCreateLock(lockPath, owner) {
    let fd;
    try {
        fd = openSync(lockPath, "wx");
    } catch (error) {
        if (error.code === "EEXIST") return false;
        throw error;
    }
    try {
        writeSync(fd, `${JSON.stringify(owner)}\n`);
        fsyncSync(fd);
    } catch (error) {
        try {
            closeSync(fd);
        } catch  {}
        unlinkQuiet(lockPath);
        throw error;
    }
    closeSync(fd);
    return true;
}
function formatHolder(holder) {
    if (!holder) return "持有者未知（锁文件内容无法解析）";
    return `pid=${holder.pid}（session=${holder.sessionID ?? "(无)"}，自 ${holder.acquiredAt || "(未知时间)"}，host=${holder.hostname || "(未知)"}）`;
}
function timeoutMessage(lockPath, holder, timeoutMs) {
    const id = path.basename(path.dirname(lockPath));
    return [
        `状态锁等待超时（ERR-STORE-001）：需求 ${id} 当前由 ${formatHolder(holder)} 持有；锁路径：${lockPath}；等待上限 ${timeoutMs}ms。`,
        "请确认持有进程未在执行长命令（长命令应在锁外执行），稍后用 req_status 重试或重新执行 req_verify/req_advance；不要手工删除 state.lock，陈旧锁会在持有者退出后自动清理。"
    ].join("");
}
export async function withFileLock(lockPath, owner, fn, options) {
    const absoluteLockPath = path.resolve(lockPath);
    const opts = resolveOptions(options);
    const key = absoluteLockPath;
    const startedAt = Date.now();
    let timedOut = false;
    const queued = ()=>{
        if (timedOut) {
            const holder = readOwner(absoluteLockPath);
            return Promise.reject(new StateLockError("ERR-STORE-001", timeoutMessage(absoluteLockPath, holder, opts.timeoutMs), absoluteLockPath, holder));
        }
        return acquireAndRun(absoluteLockPath, owner, fn, opts, startedAt);
    };
    const previous = fileQueues.get(key) ?? Promise.resolve();
    const run = previous.then(queued, queued);
    fileQueues.set(key, run.then(()=>undefined, ()=>undefined));
    let timer;
    const timeoutPromise = new Promise((_resolve, reject)=>{
        timer = setTimeout(()=>{
            timedOut = true;
            const holder = readOwner(absoluteLockPath);
            reject(new StateLockError("ERR-STORE-001", timeoutMessage(absoluteLockPath, holder, opts.timeoutMs), absoluteLockPath, holder));
        }, opts.timeoutMs);
    });
    try {
        return await Promise.race([
            run,
            timeoutPromise
        ]);
    } finally{
        if (timer) clearTimeout(timer);
        const tail = fileQueues.get(key);
        if (tail) {
            void tail.finally(()=>{
                if (fileQueues.get(key) === tail) fileQueues.delete(key);
            });
        }
    }
}
const fileQueues = new Map();
async function acquireAndRun(lockPath, owner, fn, options, startedAt) {
    mkdirSync(path.dirname(lockPath), {
        recursive: true
    });
    const token = randomUUID();
    const info = {
        pid: process.pid,
        hostname: os.hostname(),
        sessionID: owner.sessionID,
        token,
        acquiredAt: nowIso()
    };
    const deadline = startedAt + options.timeoutMs;
    let attempt = 0;
    let holder;
    for(;;){
        if (tryCreateLock(lockPath, info)) break;
        const existing = readOwner(lockPath);
        holder = existing;
        const hostname = os.hostname();
        if (existing && existing.hostname === hostname && !isPidAlive(existing.pid)) {
            unlinkQuiet(lockPath);
            continue;
        }
        if (!existing) {
            try {
                const mtime = statSync(lockPath).mtimeMs;
                if (Date.now() - mtime > options.staleMs) {
                    unlinkQuiet(lockPath);
                    continue;
                }
            } catch  {
                continue;
            }
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
            throw new StateLockError("ERR-STORE-001", timeoutMessage(lockPath, holder, options.timeoutMs), lockPath, holder);
        }
        const backoff = Math.min(options.pollMaxMs, options.pollMinMs * Math.pow(2, Math.min(attempt, 6)));
        const jitter = Math.floor(Math.random() * Math.max(1, options.pollMinMs));
        attempt += 1;
        await sleep(Math.min(remaining, backoff + jitter));
    }
    try {
        return await fn();
    } finally{
        const current = readOwner(lockPath);
        if (current && current.token === token) unlinkQuiet(lockPath);
    }
}
const heldContext = new AsyncLocalStorage();
export async function withStateLock(controlDir, id, fn, options) {
    const key = `${path.resolve(controlDir)}:${id}`;
    const parent = heldContext.getStore();
    if (parent && parent.key === key && parent.active) {
        throw new StateLockError("ERR-STORE-005", `[ERR-STORE-005] 检测到同一异步调用链对需求 ${id} 的状态锁重复获取（key=${key}）。禁止透明重入：请把 loadState→修改→saveState 合并到同一个 withState/withStateLock 临界区，或把内部函数改为接收已加载的 state 参数（不要重复取锁）。`, "");
    }
    const lockPath = path.join(requirementDir(controlDir, id), "state.lock");
    const token = randomUUID();
    return withFileLock(lockPath, {
        sessionID: options?.sessionID
    }, async ()=>{
        const context = {
            key,
            token,
            active: true
        };
        try {
            return await heldContext.run(context, ()=>Promise.resolve(fn()));
        } finally{
            context.active = false;
        }
    }, options);
}
