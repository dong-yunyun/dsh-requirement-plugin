import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
export class PathError extends Error {
    code = "ERR-SEC-001";
    reason;
    candidate;
    root;
    constructor(reason, candidate, root, detail){
        super(`[ERR-SEC-001] 非法路径（${reason}）：${JSON.stringify(candidate)}（根目录 ${root}${detail ? `；${detail}` : ""}）。路径必须是根目录内的相对路径，不允许绝对路径、盘符/UNC、NUL、.. 或 symlink 逃逸。`);
        this.name = "PathError";
        this.reason = reason;
        this.candidate = candidate;
        this.root = root;
    }
}
function normalizeForCompare(value) {
    return process.platform === "win32" ? value.toLowerCase() : value;
}
function isAbsLike(value) {
    return path.isAbsolute(value) || /^[A-Za-z]:/.test(value) || value.startsWith("/") || value.startsWith("\\");
}
function realpathOrNearest(target) {
    const abs = path.resolve(target);
    let probe = abs;
    const tail = [];
    while(!existsSync(probe)){
        const parent = path.dirname(probe);
        if (parent === probe) break;
        tail.unshift(path.basename(probe));
        probe = parent;
    }
    let realBase;
    try {
        realBase = realpathSync.native(probe);
    } catch  {
        realBase = probe;
    }
    return tail.length > 0 ? path.join(realBase, ...tail) : realBase;
}
function hasTraversalSegment(candidate) {
    return candidate.split(/[\\/]+/).some((segment)=>segment === "..");
}
function inside(rootReal, child) {
    const rel = path.relative(rootReal, child);
    if (rel === "") return true;
    if (path.isAbsolute(rel)) return false;
    return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !rel.startsWith("../");
}
export function resolveInside(root, candidate, _options = {}) {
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
        real
    };
}
export function isInsideRoot(root, candidate) {
    try {
        resolveInside(root, candidate);
        return true;
    } catch  {
        return false;
    }
}
export function safeJoin(root, ...segments) {
    for (const segment of segments){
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
export function toPosixRelative(root, absolute) {
    const resolved = resolveInside(root, path.relative(path.resolve(root), path.resolve(absolute)));
    return resolved.relative;
}
export { normalizeForCompare };
