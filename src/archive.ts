/**
 * Events archive / compression and evidence log access (OPT-05).
 *
 * Design invariants (revised F1):
 * - `ArchiveEventsMeta.tailStartIndex` is a GLOBAL event index. The tail file is a contiguous window
 *   `[tailStartIndex, ...)`; `total - tailStartIndex === tailCount` is the overlap of the tail file
 *   with the gzip archive.
 * - `splitTailEvents` is the single formula used by `readEventsFull`, re-archiving and manifest
 *   updates. `tailHeadHash` locates the tail window after an interrupted truncation.
 * - Write order is gz → manifest → truncate events; a failure before the last step never loses
 *   events. Any inconsistency (truncated gz, bad manifest, missing tail window) fails closed with
 *   `ERR-STORE-004`.
 * - Baseline evidence logs may be gzipped (`<log>.gz` + removal of `.log`); every reader goes
 *   through `readEvidenceLog`, which falls back to the `.gz` sibling.
 */
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { RequirementState } from "./types.js";
import { nowIso, sha256, shortId } from "./util.js";
import {
  eventsFile,
  requirementDir,
  requirementFile,
  stateFile,
} from "./requirement-paths.js";

export class ArchiveError extends Error {
  code = "ERR-STORE-004";

  constructor(message: string) {
    super(`[ERR-STORE-004] ${message}`);
    this.name = "ArchiveError";
  }
}

export interface ArchiveEventsMeta {
  total: number;
  tailStartIndex: number;
  tailCount: number;
  tailHeadHash: string;
  gzBytes: number;
}

export interface ArchiveManifest {
  id: string;
  archivedAt: string;
  finalStage: string;
  finalRevision: number;
  stateSha256: string;
  events: ArchiveEventsMeta;
  evidence: { total: number; compressed: number };
  files: Array<{ path: string; bytes: number; sha256: string }>;
}

export interface ArchiveOptions {
  /** Tail lines kept in `events.jsonl` for direct reading; full history lives in `.gz`. */
  eventsKeepRecent?: number;
  /** Gzip baseline evidence logs (default true). */
  compressBaselineEvidence?: boolean;
}

export interface TailSplit {
  /** Local tail lines already covered by the old archive. */
  archivedLocal: number;
  /** New, not-yet-archived event lines. */
  newEvents: string[];
}

function splitLines(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((line) => line.length > 0);
}

function readLines(file: string): string[] {
  if (!existsSync(file)) return [];
  return splitLines(readFileSync(file, "utf8"));
}

function gzipLinesBuffer(lines: string[]): Buffer {
  const text = lines.length > 0 ? `${lines.join("\n")}\n` : "";
  return gzipSync(Buffer.from(text, "utf8"));
}

function gunzipLines(buffer: Buffer): string[] {
  return splitLines(gunzipSync(buffer).toString("utf8"));
}

function atomicWriteFsync(file: string, content: string | Buffer): void {
  const tmp = `${file}.tmp-${process.pid}-${shortId()}`;
  try {
    writeFileSync(tmp, content);
    const fd = openSync(tmp, "r+");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, file);
  } catch (error) {
    try {
      if (existsSync(tmp)) unlinkSync(tmp);
    } catch {
      // ignore cleanup failure
    }
    throw error;
  }
}

/**
 * Split the local tail file into already-archived lines and new events. Single formula shared by
 * readers and re-archiving.
 */
export function splitTailEvents(meta: ArchiveEventsMeta | undefined, tail: string[]): TailSplit {
  if (!meta) return { archivedLocal: 0, newEvents: tail };
  if (meta.tailCount < 0 || meta.total < 0 || meta.tailStartIndex < 0) {
    throw new ArchiveError("archive manifest tailCount/total/tailStartIndex 不一致");
  }
  const expectedLocal = meta.total - meta.tailStartIndex;
  if (expectedLocal !== meta.tailCount) {
    throw new ArchiveError("archive manifest tailCount/total/tailStartIndex 不一致");
  }
  if (meta.tailCount === 0) {
    return { archivedLocal: 0, newEvents: tail };
  }
  const offset = meta.tailHeadHash
    ? tail.findIndex((line) => sha256(line) === meta.tailHeadHash)
    : -1;
  if (offset === -1 || tail.length < offset + meta.tailCount) {
    throw new ArchiveError("events.jsonl 与归档窗口不一致（尾文件被截断/损坏）");
  }
  return {
    archivedLocal: offset + meta.tailCount,
    newEvents: tail.slice(offset + meta.tailCount),
  };
}

/** Plan the next archive: merge old gz prefix with new events and compute the next manifest. */
export function planEventsArchive(
  oldMeta: ArchiveEventsMeta | undefined,
  oldGzLines: string[],
  tailLines: string[],
  keepRecent: number,
): { fullLines: string[]; newTailLines: string[]; nextMeta: ArchiveEventsMeta } {
  if (oldMeta && oldGzLines.length < oldMeta.total) {
    throw new ArchiveError("events.jsonl.gz 被截断");
  }
  const archived = oldMeta ? oldGzLines.slice(0, oldMeta.total) : [];
  const { newEvents } = splitTailEvents(oldMeta, tailLines);
  const fullLines = archived.concat(newEvents);
  const keep = Math.max(0, Math.floor(Number(keepRecent) || 0));
  const K = Math.min(keep, fullLines.length);
  const newTailLines = fullLines.slice(fullLines.length - K);
  const nextMeta: ArchiveEventsMeta = {
    total: fullLines.length,
    tailStartIndex: fullLines.length - K,
    tailCount: K,
    tailHeadHash: newTailLines.length > 0 ? sha256(newTailLines[0]) : "",
    gzBytes: gzipLinesBuffer(fullLines).byteLength,
  };
  return { fullLines, newTailLines, nextMeta };
}

function parseEventLines(lines: string[]): Array<Record<string, unknown>> {
  return lines.map((line) => {
    try {
      return JSON.parse(line) as Record<string, unknown>;
    } catch {
      return { raw: line };
    }
  });
}

function validateMeta(meta: unknown): ArchiveEventsMeta {
  const value = meta as Partial<ArchiveEventsMeta> | undefined;
  if (
    !value ||
    typeof value.total !== "number" ||
    typeof value.tailStartIndex !== "number" ||
    typeof value.tailCount !== "number" ||
    typeof value.tailHeadHash !== "string" ||
    typeof value.gzBytes !== "number"
  ) {
    throw new ArchiveError("archive manifest 缺少必需的 events 字段");
  }
  return {
    total: value.total,
    tailStartIndex: value.tailStartIndex,
    tailCount: value.tailCount,
    tailHeadHash: value.tailHeadHash,
    gzBytes: value.gzBytes,
  };
}

function manifestPathOf(controlDir: string, id: string): string {
  return requirementFile(controlDir, id, "archive.json");
}

function readManifestOrUndefined(controlDir: string, id: string): ArchiveManifest | undefined {
  const file = manifestPathOf(controlDir, id);
  if (!existsSync(file)) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new ArchiveError(`archive.json 损坏：${(error as Error).message}`);
  }
  const value = parsed as Partial<ArchiveManifest> | undefined;
  if (!value || typeof value !== "object") {
    throw new ArchiveError("archive.json 损坏：不是对象");
  }
  return {
    ...(value as ArchiveManifest),
    events: validateMeta(value.events),
  };
}

function compressBaselineEvidence(
  dir: string,
  state: RequirementState,
  enabled: boolean,
): { compressed: number; files: Array<{ path: string; bytes: number; sha256: string }> } {
  const files: Array<{ path: string; bytes: number; sha256: string }> = [];
  if (!enabled) return { compressed: 0, files };
  let compressed = 0;
  for (const item of state.evidence ?? []) {
    if (!item.baseline || !item.logPath || item.logPath.endsWith(".gz")) continue;
    const gzPath = `${item.logPath}.gz`;
    try {
      if (existsSync(item.logPath)) {
        const gz = gzipSync(readFileSync(item.logPath));
        atomicWriteFsync(gzPath, gz);
        unlinkSync(item.logPath);
        compressed += 1;
      }
    } catch {
      // Evidence compression is best-effort; the original log stays readable.
      continue;
    }
    if (existsSync(gzPath)) {
      try {
        const gz = readFileSync(gzPath);
        files.push({
          path: path.relative(dir, gzPath).split(path.sep).join("/"),
          bytes: gz.byteLength,
          sha256: sha256(gz),
        });
      } catch {
        // ignore manifest detail for an unreadable compressed tail
      }
    }
  }
  return { compressed, files };
}

/**
 * Archive one requirement: compress events into `events.jsonl.gz`, write `archive.json`, keep only
 * the recent tail in `events.jsonl`, and (optionally) gzip baseline evidence logs. Idempotent when
 * no new events arrived.
 */
export function archiveRequirement(
  controlDir: string,
  id: string,
  options: ArchiveOptions = {},
): ArchiveManifest {
  const keepRecent = options.eventsKeepRecent ?? 200;
  const dir = requirementDir(controlDir, id);
  const sFile = stateFile(controlDir, id);
  if (!existsSync(sFile)) {
    throw new ArchiveError(`需求状态文件不存在：${id}`);
  }
  const stateText = readFileSync(sFile, "utf8");
  let state: RequirementState;
  try {
    state = JSON.parse(stateText) as RequirementState;
  } catch (error) {
    throw new ArchiveError(`需求状态文件损坏：${(error as Error).message}`);
  }
  const manifestFile = manifestPathOf(controlDir, id);
  const eventsPath = eventsFile(controlDir, id);
  const gzPath = requirementFile(controlDir, id, "events.jsonl.gz");
  const oldManifest = readManifestOrUndefined(controlDir, id);
  if (oldManifest && !existsSync(gzPath)) {
    throw new ArchiveError("archive manifest 存在但 events.jsonl.gz 缺失");
  }
  const oldGzLines = existsSync(gzPath) ? gunzipLines(readFileSync(gzPath)) : [];
  const tailLines = readLines(eventsPath);
  // Validate everything before touching files on disk.
  const split = splitTailEvents(oldManifest?.events, tailLines);
  const plan = planEventsArchive(oldManifest?.events, oldGzLines, tailLines, keepRecent);
  if (oldManifest && split.newEvents.length === 0) {
    // No new events: keep the existing archive untouched (idempotent).
    return oldManifest;
  }

  const evidence = compressBaselineEvidence(
    dir,
    state,
    options.compressBaselineEvidence !== false,
  );

  // 1) gzip archive first (atomic replace).
  const gzBuffer = gzipLinesBuffer(plan.fullLines);
  atomicWriteFsync(gzPath, gzBuffer);
  const stateBuffer = Buffer.from(stateText, "utf8");
  const files: Array<{ path: string; bytes: number; sha256: string }> = [
    {
      path: path.relative(dir, gzPath).split(path.sep).join("/"),
      bytes: gzBuffer.byteLength,
      sha256: sha256(gzBuffer),
    },
    { path: "state.json", bytes: stateBuffer.byteLength, sha256: sha256(stateBuffer) },
    ...evidence.files,
  ];

  // 2) manifest next (only after gz is durable).
  const manifest: ArchiveManifest = {
    id,
    archivedAt: nowIso(),
    finalStage: state.stage,
    finalRevision: state.revision,
    stateSha256: sha256(stateText),
    events: plan.nextMeta,
    evidence: { total: (state.evidence ?? []).length, compressed: evidence.compressed },
    files,
  };
  atomicWriteFsync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);

  // 3) truncate events last; an interruption before this step never loses events.
  atomicWriteFsync(
    eventsPath,
    plan.newTailLines.length > 0 ? `${plan.newTailLines.join("\n")}\n` : "",
  );
  return manifest;
}

/** Read the complete event history: gzip archive prefix + still-unarchived tail events. */
export function readEventsFull(
  controlDir: string,
  id: string,
): Array<Record<string, unknown>> {
  const manifest = readManifestOrUndefined(controlDir, id);
  const tailLines = readLines(eventsFile(controlDir, id));
  if (!manifest) return parseEventLines(tailLines);
  const gzPath = requirementFile(controlDir, id, "events.jsonl.gz");
  if (!existsSync(gzPath)) {
    throw new ArchiveError("archive manifest 存在但 events.jsonl.gz 缺失");
  }
  const gzLines = gunzipLines(readFileSync(gzPath));
  if (gzLines.length < manifest.events.total) {
    throw new ArchiveError("events.jsonl.gz 被截断");
  }
  const archived = gzLines.slice(0, manifest.events.total);
  const { newEvents } = splitTailEvents(manifest.events, tailLines);
  return parseEventLines(archived.concat(newEvents));
}

/** Read an evidence log: original path first, then its `.gz` sibling (transparent gunzip). */
export function readEvidenceLog(logPath: string): string {
  if (existsSync(logPath)) return readFileSync(logPath, "utf8");
  const gzPath = logPath.endsWith(".gz") ? logPath : `${logPath}.gz`;
  if (existsSync(gzPath)) return gunzipSync(readFileSync(gzPath)).toString("utf8");
  throw new Error(`证据日志不可读：${logPath}`);
}

/** Read the archive manifest if present (for status/listing); undefined when never archived. */
export function readArchiveManifest(
  controlDir: string,
  id: string,
): ArchiveManifest | undefined {
  return readManifestOrUndefined(controlDir, id);
}
