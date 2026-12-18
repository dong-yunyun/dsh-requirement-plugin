/**
 * Cross-process requirement state lock (OPT-05).
 *
 * Two layers:
 * 1. In-process fair FIFO promise queue keyed by the resolved lock path, so independent async
 *    calls in the same process never enter the critical section concurrently.
 * 2. Cross-process file lock: `<controlDir>/.requirements/<id>/state.lock` created atomically with
 *    `O_EXCL` (`wx`), carrying pid/host/session/token/acquiredAt. Stale locks (same host + dead
 *    pid, or corrupt beyond `staleMs`) are cleaned; release only removes the lock when the token
 *    matches.
 *
 * Re-entrancy: transparent re-entry is forbidden. `AsyncLocalStorage` recognizes a nested
 * `withStateLock` on the same requirement in the same async call chain and rejects it with
 * `ERR-STORE-005` instead of deadlocking; derived async tasks scheduled after the critical
 * section see `active=false` and queue normally.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { nowIso } from "./util.js";
import { requirementDir } from "./requirement-paths.js";

export interface StateLockOptions {
  /** Total wait budget to acquire the lock (ms); default 60000. */
  timeoutMs?: number;
  /** A corrupt lock file older than this is considered stale (ms); default 300000. */
  staleMs?: number;
  pollMinMs?: number;
  pollMaxMs?: number;
  /** Optional harness session id recorded in the lock owner info. */
  sessionID?: string;
}

export interface LockOwnerInfo {
  pid: number;
  hostname: string;
  sessionID?: string;
  token: string;
  acquiredAt: string;
}

export type StateLockErrorCode = "ERR-STORE-001" | "ERR-STORE-005";

export class StateLockError extends Error {
  code: StateLockErrorCode;
  holder?: LockOwnerInfo;
  lockPath: string;

  constructor(
    code: StateLockErrorCode,
    message: string,
    lockPath: string,
    holder?: LockOwnerInfo,
  ) {
    super(message);
    this.name = "StateLockError";
    this.code = code;
    this.lockPath = lockPath;
    if (holder) this.holder = holder;
  }
}

interface ResolvedLockOptions {
  timeoutMs: number;
  staleMs: number;
  pollMinMs: number;
  pollMaxMs: number;
  sessionID?: string;
}

const DEFAULTS: ResolvedLockOptions = {
  timeoutMs: 60000,
  staleMs: 300000,
  pollMinMs: 25,
  pollMaxMs: 400,
};

let globalOptions: ResolvedLockOptions = { ...DEFAULTS };

function positive(value: unknown, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

export function setStateLockOptions(options: StateLockOptions): void {
  globalOptions = {
    timeoutMs: options.timeoutMs !== undefined ? positive(options.timeoutMs, DEFAULTS.timeoutMs) : globalOptions.timeoutMs,
    staleMs: options.staleMs !== undefined ? positive(options.staleMs, DEFAULTS.staleMs) : globalOptions.staleMs,
    pollMinMs: options.pollMinMs !== undefined ? positive(options.pollMinMs, DEFAULTS.pollMinMs) : globalOptions.pollMinMs,
    pollMaxMs: options.pollMaxMs !== undefined ? positive(options.pollMaxMs, DEFAULTS.pollMaxMs) : globalOptions.pollMaxMs,
    sessionID: options.sessionID ?? globalOptions.sessionID,
  };
}

export function getStateLockOptions(): StateLockOptions {
  return { ...globalOptions };
}

/** Restore defaults (tests). */
export function resetStateLockOptions(): void {
  globalOptions = { ...DEFAULTS };
}

function resolveOptions(options?: StateLockOptions): ResolvedLockOptions {
  return {
    timeoutMs: options?.timeoutMs !== undefined ? positive(options.timeoutMs, globalOptions.timeoutMs) : globalOptions.timeoutMs,
    staleMs: options?.staleMs !== undefined ? positive(options.staleMs, globalOptions.staleMs) : globalOptions.staleMs,
    pollMinMs: options?.pollMinMs !== undefined ? positive(options.pollMinMs, globalOptions.pollMinMs) : globalOptions.pollMinMs,
    pollMaxMs: options?.pollMaxMs !== undefined ? positive(options.pollMaxMs, globalOptions.pollMaxMs) : globalOptions.pollMaxMs,
    sessionID: options?.sessionID ?? globalOptions.sessionID,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // EPERM means the process exists but belongs to another user.
    return code !== "ESRCH";
  }
}

function readOwner(lockPath: string): LockOwnerInfo | undefined {
  try {
    const parsed = JSON.parse(readFileSync(lockPath, "utf8")) as Partial<LockOwnerInfo>;
    if (typeof parsed?.pid !== "number" || typeof parsed?.token !== "string") return undefined;
    return {
      pid: parsed.pid,
      hostname: typeof parsed.hostname === "string" ? parsed.hostname : "",
      sessionID: typeof parsed.sessionID === "string" ? parsed.sessionID : undefined,
      token: parsed.token,
      acquiredAt: typeof parsed.acquiredAt === "string" ? parsed.acquiredAt : "",
    };
  } catch {
    return undefined;
  }
}

function unlinkQuiet(lockPath: string): void {
  try {
    unlinkSync(lockPath);
  } catch {
    // Already gone or another process won the race.
  }
}

function tryCreateLock(lockPath: string, owner: LockOwnerInfo): boolean {
  let fd: number;
  try {
    fd = openSync(lockPath, "wx");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
  try {
    writeSync(fd, `${JSON.stringify(owner)}\n`);
    fsyncSync(fd);
  } catch (error) {
    try {
      closeSync(fd);
    } catch {
      // ignore
    }
    unlinkQuiet(lockPath);
    throw error;
  }
  closeSync(fd);
  return true;
}

function formatHolder(holder?: LockOwnerInfo): string {
  if (!holder) return "持有者未知（锁文件内容无法解析）";
  return `pid=${holder.pid}（session=${holder.sessionID ?? "(无)"}，自 ${holder.acquiredAt || "(未知时间)"}，host=${holder.hostname || "(未知)"}）`;
}

function timeoutMessage(
  lockPath: string,
  holder: LockOwnerInfo | undefined,
  timeoutMs: number,
): string {
  const id = path.basename(path.dirname(lockPath));
  return [
    `状态锁等待超时（ERR-STORE-001）：需求 ${id} 当前由 ${formatHolder(holder)} 持有；锁路径：${lockPath}；等待上限 ${timeoutMs}ms。`,
    "请确认持有进程未在执行长命令（长命令应在锁外执行），稍后用 req_status 重试或重新执行 req_verify/req_advance；不要手工删除 state.lock，陈旧锁会在持有者退出后自动清理。",
  ].join("");
}

/**
 * Acquire `lockPath` and run `fn` while holding it. Same-process calls are serialized through a
 * fair FIFO queue keyed by the resolved lock path; cross-process exclusion uses the file lock.
 */
export async function withFileLock<T>(
  lockPath: string,
  owner: { sessionID?: string },
  fn: () => Promise<T> | T,
  options?: StateLockOptions,
): Promise<T> {
  const absoluteLockPath = path.resolve(lockPath);
  const opts = resolveOptions(options);
  const key = absoluteLockPath;
  const startedAt = Date.now();
  let timedOut = false;
  const queued = () => {
    if (timedOut) {
      const holder = readOwner(absoluteLockPath);
      return Promise.reject(
        new StateLockError(
          "ERR-STORE-001",
          timeoutMessage(absoluteLockPath, holder, opts.timeoutMs),
          absoluteLockPath,
          holder,
        ),
      );
    }
    return acquireAndRun(absoluteLockPath, owner, fn, opts, startedAt);
  };
  const previous = fileQueues.get(key) ?? Promise.resolve();
  const run = previous.then(queued, queued);
  fileQueues.set(
    key,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      // The shared timeout covers both waiting in the in-process queue and the file lock retry
      // loop; a queued task that wakes after this point refuses to enter the critical section.
      timedOut = true;
      const holder = readOwner(absoluteLockPath);
      reject(
        new StateLockError(
          "ERR-STORE-001",
          timeoutMessage(absoluteLockPath, holder, opts.timeoutMs),
          absoluteLockPath,
          holder,
        ),
      );
    }, opts.timeoutMs);
  });
  try {
    return await Promise.race([run, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    const tail = fileQueues.get(key);
    if (tail) {
      void tail.finally(() => {
        if (fileQueues.get(key) === tail) fileQueues.delete(key);
      });
    }
  }
}

const fileQueues = new Map<string, Promise<unknown>>();

async function acquireAndRun<T>(
  lockPath: string,
  owner: { sessionID?: string },
  fn: () => Promise<T> | T,
  options: ResolvedLockOptions,
  startedAt: number,
): Promise<T> {
  mkdirSync(path.dirname(lockPath), { recursive: true });
  const token = randomUUID();
  const info: LockOwnerInfo = {
    pid: process.pid,
    hostname: os.hostname(),
    sessionID: owner.sessionID,
    token,
    acquiredAt: nowIso(),
  };
  const deadline = startedAt + options.timeoutMs;
  let attempt = 0;
  let holder: LockOwnerInfo | undefined;
  for (;;) {
    if (tryCreateLock(lockPath, info)) break;
    const existing = readOwner(lockPath);
    holder = existing;
    const hostname = os.hostname();
    if (existing && existing.hostname === hostname && !isPidAlive(existing.pid)) {
      // Owner process is gone on this host: remove the stale lock and retry immediately.
      unlinkQuiet(lockPath);
      continue;
    }
    if (!existing) {
      // Corrupt lock content is only treated as stale after `staleMs`.
      try {
        const mtime = statSync(lockPath).mtimeMs;
        if (Date.now() - mtime > options.staleMs) {
          unlinkQuiet(lockPath);
          continue;
        }
      } catch {
        // The lock vanished between read and stat; retry.
        continue;
      }
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new StateLockError(
        "ERR-STORE-001",
        timeoutMessage(lockPath, holder, options.timeoutMs),
        lockPath,
        holder,
      );
    }
    const backoff = Math.min(
      options.pollMaxMs,
      options.pollMinMs * Math.pow(2, Math.min(attempt, 6)),
    );
    const jitter = Math.floor(Math.random() * Math.max(1, options.pollMinMs));
    attempt += 1;
    await sleep(Math.min(remaining, backoff + jitter));
  }
  try {
    return await fn();
  } finally {
    const current = readOwner(lockPath);
    // Only the holder that still owns this token may remove the lock file.
    if (current && current.token === token) unlinkQuiet(lockPath);
  }
}

interface HeldContext {
  key: string;
  token: string;
  active: boolean;
}

const heldContext = new AsyncLocalStorage<HeldContext>();

/**
 * Requirement-state mutual exclusion: in-process fair FIFO queue + cross-process file lock +
 * forbidden transparent re-entry (`ERR-STORE-005`).
 */
export async function withStateLock<T>(
  controlDir: string,
  id: string,
  fn: () => Promise<T> | T,
  options?: StateLockOptions,
): Promise<T> {
  const key = `${path.resolve(controlDir)}:${id}`;
  const parent = heldContext.getStore();
  if (parent && parent.key === key && parent.active) {
    throw new StateLockError(
      "ERR-STORE-005",
      `[ERR-STORE-005] 检测到同一异步调用链对需求 ${id} 的状态锁重复获取（key=${key}）。禁止透明重入：请把 loadState→修改→saveState 合并到同一个 withState/withStateLock 临界区，或把内部函数改为接收已加载的 state 参数（不要重复取锁）。`,
      "",
    );
  }
  const lockPath = path.join(requirementDir(controlDir, id), "state.lock");
  const token = randomUUID();
  return withFileLock(
    lockPath,
    { sessionID: options?.sessionID },
    async () => {
      const context: HeldContext = { key, token, active: true };
      try {
        return await heldContext.run(context, () => Promise.resolve(fn()));
      } finally {
        // Derived async tasks inherit this object; flipping active=false before releasing the lock
        // keeps them queueing normally instead of being misreported as re-entry.
        context.active = false;
      }
    },
    options,
  );
}
