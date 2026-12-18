/**
 * Path safety helpers (OPT-12).
 *
 * Every path assembled from untrusted or semi-trusted input (design file lists, requirement
 * ids, evidence log paths, review targets, doc mirror paths) goes through `resolveInside` /
 * `safeJoin`: absolute paths, drive letters, UNC prefixes, NUL bytes, `..` traversal and symlink
 * escapes outside the root are rejected with `PathError("ERR-SEC-001")`.
 */
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

export type PathErrorCode = "ERR-SEC-001";
export type PathErrorReason =
  | "absolute"
  | "traversal"
  | "outside-root"
  | "symlink-escape"
  | "nul"
  | "invalid";

export class PathError extends Error {
  code: PathErrorCode = "ERR-SEC-001";
  reason: PathErrorReason;
  candidate: string;
  root: string;

  constructor(reason: PathErrorReason, candidate: string, root: string, detail?: string) {
    super(
      `[ERR-SEC-001] 非法路径（${reason}）：${JSON.stringify(candidate)}（根目录 ${root}${detail ? `；${detail}` : ""}）。路径必须是根目录内的相对路径，不允许绝对路径、盘符/UNC、NUL、.. 或 symlink 逃逸。`,
    );
    this.name = "PathError";
    this.reason = reason;
    this.candidate = candidate;
    this.root = root;
  }
}

export interface ResolvedPath {
  root: string;
  absolute: string;
  relative: string;
  real: string;
}

/** Windows paths compare case-insensitively; POSIX paths are case-sensitive. */
function normalizeForCompare(value: string): string {
  return process.platform === "win32" ? value.toLowerCase() : value;
}

function isAbsLike(value: string): boolean {
  return (
    path.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value) ||
    value.startsWith("/") ||
    value.startsWith("\\")
  );
}

/** Realpath of `target`, or of the nearest existing ancestor with the remaining tail appended. */
function realpathOrNearest(target: string): string {
  const abs = path.resolve(target);
  let probe = abs;
  const tail: string[] = [];
  // Walk up until something exists (the filesystem root always exists).
  while (!existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    tail.unshift(path.basename(probe));
    probe = parent;
  }
  let realBase: string;
  try {
    // `.native` (the OS realpath) resolves Windows directory junctions on Node 22 too; the JS
    // implementation in Node 22 returns the junction path unchanged, which would hide a symlink
    // escape from `resolveInside` (Node 24 resolves junctions in both implementations).
    realBase = realpathSync.native(probe);
  } catch {
    realBase = probe;
  }
  return tail.length > 0 ? path.join(realBase, ...tail) : realBase;
}

function hasTraversalSegment(candidate: string): boolean {
  return candidate.split(/[\\/]+/).some((segment) => segment === "..");
}

/** Whether `child` (resolved) stays inside `rootReal`; case-insensitive on Windows. */
function inside(rootReal: string, child: string): boolean {
  const rel = path.relative(rootReal, child);
  if (rel === "") return true;
  if (path.isAbsolute(rel)) return false;
  return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !rel.startsWith("../");
}

/**
 * Resolve `candidate` inside `root`.
 *
 * Rejects NUL bytes, absolute paths, drive letters, UNC paths, `..` segments and paths whose
 * realpath (or the realpath of the nearest existing ancestor when the target does not exist yet)
 * escapes `root`. Throws `PathError("ERR-SEC-001")` on any violation.
 */
export function resolveInside(
  root: string,
  candidate: string,
  _options: { allowMissing?: boolean } = {},
): ResolvedPath {
  const rootAbs = path.resolve(root);
  const rootReal = realpathOrNearest(rootAbs);
  if (typeof candidate !== "string" || candidate.length === 0) {
    throw new PathError("invalid", String(candidate), rootAbs);
  }
  if (candidate.includes("\0")) {
    throw new PathError("nul", candidate, rootAbs);
  }
  if (isAbsLike(candidate)) {
    throw new PathError("absolute", candidate, rootAbs);
  }
  if (hasTraversalSegment(candidate)) {
    throw new PathError("traversal", candidate, rootAbs);
  }
  // Normalise duplicated separators before resolving.
  const normalized = candidate.replace(/[\\/]+/g, path.sep);
  const absolute = path.resolve(rootAbs, normalized);
  const rel = path.relative(rootAbs, absolute);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new PathError("outside-root", candidate, rootAbs);
  }
  const real = realpathOrNearest(absolute);
  if (!inside(rootReal, real)) {
    throw new PathError("symlink-escape", candidate, rootAbs, `realpath=${real}`);
  }
  return {
    root: rootReal,
    absolute,
    relative: path.relative(rootAbs, absolute).split(path.sep).join("/"),
    real,
  };
}

/** Boolean variant of `resolveInside`: never throws, used for filtering. */
export function isInsideRoot(root: string, candidate: string): boolean {
  try {
    resolveInside(root, candidate);
    return true;
  } catch {
    return false;
  }
}

/**
 * Join single path segments under `root`. Every segment must itself be a plain relative segment:
 * absolute paths, drive letters, separators, `..` and NUL are rejected.
 */
export function safeJoin(root: string, ...segments: string[]): ResolvedPath {
  for (const segment of segments) {
    if (typeof segment !== "string" || segment.length === 0) {
      throw new PathError("invalid", String(segment), path.resolve(root));
    }
    if (segment.includes("\0")) {
      throw new PathError("nul", segment, path.resolve(root));
    }
    if (isAbsLike(segment) || /[\\/]/.test(segment)) {
      throw new PathError("absolute", segment, path.resolve(root));
    }
    if (segment === ".." || segment === ".") {
      throw new PathError("traversal", segment, path.resolve(root));
    }
  }
  return resolveInside(root, segments.join("/"));
}

/** POSIX-style relative path of `absolute` under `root`, validated to stay inside it. */
export function toPosixRelative(root: string, absolute: string): string {
  const resolved = resolveInside(root, path.relative(path.resolve(root), path.resolve(absolute)));
  return resolved.relative;
}

export { normalizeForCompare };
