/**
 * Design delivery file-list path model (TODO 90b, protocol `design.filelist`).
 *
 * One parser for: module table 路径 column, UI mapping 文件 column and delivery-file 文件路径 column:
 *  - multiple paths per cell (、，,;； and whitespace; backtick-wrapped token may contain spaces);
 *  - directory column (`目录`/`基目录`/`所在目录`) as explicit base directory;
 *  - same-directory shorthand (`src/ui/a.css, b.css` → src/ui/a.css + src/ui/b.css); multiple
 *    distinct directory prefixes followed by a bare token is ambiguous → ERR-PROTO-020;
 *  - `dir:` / trailing slash directory entries, `glob:` explicit globs (no match → ERR-PROTO-021);
 *  - dotfiles / no-extension / long-extension paths valid;
 *  - absolute/drive/UNC/URL/`..`/control/placeholder paths are kept as rawPath and reported
 *    (ERR-DES-006), never cleaned or truncated.
 */
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { issue, type ValidationIssue } from "./issues.js";
import { protocolRules } from "./protocol-registry.js";

export type DesignPathKind = "file" | "dir" | "glob";
export type DesignPathResolvedFrom =
  | "explicit"
  | "directory-column"
  | "shorthand"
  | "glob"
  | "dir-prefix";

export interface DesignPathEntry {
  /** Author's raw token (backticks stripped). */
  rawPath: string;
  /** Normalized repo-relative path (valid entries only). */
  path?: string;
  kind: DesignPathKind;
  form?: DesignPathResolvedFrom;
  resolvedFrom?: DesignPathResolvedFrom;
  baseDir?: string;
  matches?: string[];
  placeholder?: boolean;
}

export interface PathParseRules {
  separators: string[];
  directoryColumnAliases: string[];
  dirPrefix: string;
  globPrefix: string;
}

const RULES = protocolRules<PathParseRules>("design.filelist");

export interface ParsePathCellOptions {
  /** Explicit base directory from the table's directory column. */
  directory?: string;
  /** legacy = warnings/ignores strictness; enforced = errors (new requirements). */
  mode?: "legacy" | "enforced";
  /** Code directory used to expand `glob:` and check matches. */
  cwd?: string;
  allowGlob?: boolean;
  location?: string;
}

export interface ParsePathCellResult {
  entries: DesignPathEntry[];
  issues: ValidationIssue[];
  warnings: string[];
  /** Number of path-like tokens the cell declared (including invalid/placeholder ones). */
  declaredTokens: number;
}

function pathIssue(
  code: "ERR-DES-006" | "ERR-DES-007" | "ERR-PROTO-020" | "ERR-PROTO-021",
  rule: string,
  detail: string,
  meta: { expected?: string; received?: string; fixExample?: string; location?: string; mode?: "legacy" | "enforced" },
): ValidationIssue {
  const value = issue(code, { detail }, meta.location, {
    rule,
    protocol: "design.filelist",
    protocolVersion: "1.0",
    ...(meta.expected ? { expected: meta.expected } : {}),
    ...(meta.received ? { received: meta.received } : {}),
    ...(meta.fixExample ? { fixExample: meta.fixExample } : {}),
  });
  if ((meta.mode === "legacy" || rule === "filelist.shorthand.root") && value.severity === "error") {
    value.severity = "warning";
  }
  return value;
}

function pushResultIssue(result: ParsePathCellResult, value: ValidationIssue): void {
  result.issues.push(value);
  if (value.severity === "warning") result.warnings.push(value.message);
}

// --------------------------------------------------------------------------- safe path validation

export interface DeclaredPathResult {
  ok: boolean;
  entry?: DesignPathEntry;
  issues: ValidationIssue[];
}

function hasControlChars(value: string): boolean {
  return /[\u0000-\u001f\u007f]/.test(value);
}

/** Split a normalized token into path segments; empty/unsafe returns an error code/rule. */
function analyzePathShape(
  raw: string,
): { ok: true; normalized: string; kind: DesignPathKind } | { ok: false; code: "ERR-DES-006"; rule: string; reason: string } {
  if (!raw) return { ok: false, code: "ERR-DES-006", rule: "filelist.empty", reason: "路径为空" };
  if (hasControlChars(raw)) {
    return { ok: false, code: "ERR-DES-006", rule: "filelist.control", reason: "路径含控制字符/NUL" };
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || /^www\./i.test(raw) || /^[a-z][a-z0-9+.-]*:(?!\\)/i.test(raw)) {
    return { ok: false, code: "ERR-DES-006", rule: "filelist.url", reason: "URL 不是仓库相对路径" };
  }
  if (/^[A-Za-z]:/.test(raw)) {
    return { ok: false, code: "ERR-DES-006", rule: "filelist.drive", reason: "盘符绝对路径不允许" };
  }
  if (/^(?:\\\\|\/\/)/.test(raw)) {
    return { ok: false, code: "ERR-DES-006", rule: "filelist.unc", reason: "UNC 共享路径不允许" };
  }
  if (/^[\\/]/.test(raw)) {
    return { ok: false, code: "ERR-DES-006", rule: "filelist.absolute", reason: "绝对路径不允许" };
  }
  if (/[. ]$/.test(raw)) {
    return { ok: false, code: "ERR-DES-006", rule: "filelist.trailing", reason: "路径不能以点或空白结尾" };
  }
  let text = raw.replace(/\\/g, "/");
  const isDir = text.endsWith("/");
  if (isDir) text = text.replace(/\/+$/, "");
  text = text.replace(/^(?:\.\/)+/, "");
  if (!text) return { ok: false, code: "ERR-DES-006", rule: "filelist.empty", reason: "路径为空" };
  const segments = text.split("/");
  if (segments.some((segment) => segment === ".." || segment === ".")) {
    return { ok: false, code: "ERR-DES-006", rule: "filelist.outside", reason: "路径包含 . 或 .. 段（禁止逃逸仓库）" };
  }
  if (segments.some((segment) => segment === "")) {
    return { ok: false, code: "ERR-DES-006", rule: "filelist.empty-segment", reason: "路径包含空段" };
  }
  return { ok: true, normalized: segments.join("/"), kind: isDir ? "dir" : "file" };
}

/** Validate one declared repo-relative path (single token, no shorthand inference). */
export function validateDeclaredPath(
  raw: string,
  options: { mode?: "legacy" | "enforced"; kind?: DesignPathKind; location?: string } = {},
): DeclaredPathResult {
  const mode = options.mode ?? "enforced";
  const issues: ValidationIssue[] = [];
  const text = String(raw ?? "").trim();
  const shape = analyzePathShape(text);
  if (!shape.ok) {
    issues.push(
      pathIssue(shape.code, shape.rule, `rawPath=${text}：${shape.reason}；请改为仓库内相对路径（例如 src/ui/a.css）。`, {
        expected: "仓库内相对路径（例如 src/ui/a.css）",
        received: text,
        fixExample: "src/ui/a.css",
        location: options.location,
        mode,
      }),
    );
    return { ok: false, issues };
  }
  const kind = options.kind ?? shape.kind;
  return {
    ok: true,
    entry: { rawPath: text, path: shape.normalized, kind, form: kind === "dir" ? "dir-prefix" : "explicit", resolvedFrom: "explicit" },
    issues,
  };
}

// --------------------------------------------------------------------------- glob

function globToRegExp(pattern: string): RegExp {
  const segments = pattern.split("/");
  let regex = "^";
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];
    if (segment === "**") {
      regex += i === segments.length - 1 ? "(?:.*)" : "(?:.*/)?";
      continue;
    }
    const part = segment
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, "[^/]*")
      .replace(/\?/g, "[^/]");
    regex += part;
    if (i < segments.length - 1) regex += "/";
  }
  regex += "$";
  return new RegExp(regex);
}

/** Expand a repo-relative glob inside `cwd` (files only; symlinks are not followed). */
export function expandGlob(cwd: string, pattern: string): string[] {
  const normalized = pattern.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!cwd || !existsSync(cwd) || !normalized) return [];
  const matcher = globToRegExp(normalized);
  const matches: string[] = [];
  const visited = new Set<string>();
  const walk = (relativeDir: string): void => {
    if (visited.size > 20_000) return;
    const absoluteDir = relativeDir ? path.join(cwd, relativeDir) : cwd;
    let entries;
    try {
      entries = readdirSync(absoluteDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      if (entry.isSymbolicLink()) continue;
      const relative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      visited.add(relative);
      if (entry.isDirectory()) walk(relative);
      else if (entry.isFile() && matcher.test(relative)) matches.push(relative);
    }
  };
  walk("");
  return matches.sort();
}

// --------------------------------------------------------------------------- cell splitting

function splitCellTokens(cell: string): Array<{ token: string; quoted: boolean }> {
  const text = String(cell ?? "");
  const separators = new Set([..."、，,;； ", "\t", "\n", "\r"]);
  const tokens: Array<{ token: string; quoted: boolean }> = [];
  let current = "";
  let quotedToken = false;
  let inQuote = false;
  const flush = (): void => {
    const value = current.trim();
    if (value) tokens.push({ token: value, quoted: quotedToken });
    current = "";
    quotedToken = false;
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "`") {
      if (inQuote) {
        inQuote = false;
        flush();
      } else {
        flush();
        inQuote = true;
        quotedToken = true;
      }
      continue;
    }
    if (inQuote) {
      current += ch;
      continue;
    }
    if (separators.has(ch)) {
      flush();
      continue;
    }
    current += ch;
  }
  flush();
  return tokens;
}

function looksLikePath(token: string, quoted: boolean): boolean {
  if (quoted) return true;
  if (/^(?:dir:|glob:)/i.test(token)) return true;
  if (/^[A-Za-z]:|^[\\/]/.test(token)) return true;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(token) || /^www\./i.test(token)) return true;
  if (token.includes("/") || token.includes("\\")) return true;
  if (token === "..." || token.includes("<") || token.includes("*") || token.includes("?")) return true;
  if (/^\.[A-Za-z0-9]/.test(token)) return true; // dotfile
  if (/\.[A-Za-z0-9]{1,32}$/.test(token)) return true; // has an extension (any length ≤ 32)
  if (/^[A-Z][A-Za-z0-9_-]*$/.test(token)) return true; // Dockerfile / Makefile style
  return false;
}

function isPlaceholderToken(token: string): boolean {
  if (/^(?:\.\.\.|<[^>]+>|\*|\*\*|\?)$/.test(token)) return true;
  if (/\/\.\.\.$/.test(token)) return true;
  if (/<[^>]+>/.test(token)) return true;
  if (/[*?]/.test(token)) return true;
  if (/\$\{[^}]+\}/.test(token)) return true;
  return false;
}

/**
 * Parse one path cell (or file-list cell) into entries + issues.
 * Shorthand resolution is deterministic; ambiguous/unsafe input is reported, never guessed.
 */
export function parsePathCell(cell: string, options: ParsePathCellOptions = {}): ParsePathCellResult {
  const mode = options.mode ?? "enforced";
  const location = options.location;
  const result: ParsePathCellResult = { entries: [], issues: [], warnings: [], declaredTokens: 0 };
  const tokens = splitCellTokens(cell);
  const seenDirs = new Set<string>();
  let currentDir: string | undefined;
  let directoryBase: string | undefined;

  if (options.directory !== undefined && options.directory.trim()) {
    const dirRaw = options.directory.trim();
    const dirShape = analyzePathShape(dirRaw.replace(/[\\/]$/, ""));
    if (!dirShape.ok) {
      pushResultIssue(
        result,
        pathIssue(dirShape.code, dirShape.rule, `列「目录」rawPath=${dirRaw}：${dirShape.reason}；目录也必须是仓库内相对目录。`, {
          expected: "仓库内相对目录（例如 src/ui）",
          received: dirRaw,
          fixExample: "src/ui",
          location,
          mode,
        }),
      );
    } else {
      directoryBase = dirShape.normalized;
      seenDirs.add(directoryBase);
      result.entries.push({
        rawPath: dirRaw,
        path: directoryBase,
        kind: "dir",
        form: "dir-prefix",
        resolvedFrom: "directory-column",
      });
    }
  }

  for (const { token, quoted } of tokens) {
    if (!looksLikePath(token, quoted)) continue;
    result.declaredTokens += 1;
    const rawPath = token;
    const prefixOffset = 0;
    let body = token;

    // Explicit glob
    if (new RegExp(`^${RULES.globPrefix || "glob:"}`, "i").test(token)) {
      const patternRaw = token.replace(new RegExp(`^${RULES.globPrefix || "glob:"}`, "i"), "").trim();
      if (options.allowGlob === false) {
        pushResultIssue(
          result,
          pathIssue("ERR-DES-006", "filelist.glob.disabled", `rawPath=${rawPath}：该字段不允许 glob: 通配；请列出明确路径。`, {
            expected: "明确文件/目录相对路径",
            received: rawPath,
            fixExample: "src/ui/a.css",
            location,
            mode,
          }),
        );
        continue;
      }
      const shape = analyzePathShape(patternRaw);
      if (!shape.ok) {
        pushResultIssue(
          result,
          pathIssue(shape.code, shape.rule, `rawPath=${rawPath}：${shape.reason}；glob 必须基于仓库内相对路径。`, {
            expected: "glob:src/ui/*.css",
            received: rawPath,
            fixExample: "glob:src/ui/*.css",
            location,
            mode,
          }),
        );
        continue;
      }
      if (/\*/.test(shape.normalized) === false && /\?/.test(shape.normalized) === false) {
        // A glob without wildcard is still a valid explicit pattern; keep as glob with exact match.
      }
      const entry: DesignPathEntry = {
        rawPath,
        path: shape.normalized,
        kind: "glob",
        form: "glob",
        resolvedFrom: "glob",
        matches: undefined,
      };
      if (options.cwd) {
        const matches = expandGlob(options.cwd, shape.normalized);
        entry.matches = matches;
        if (matches.length === 0) {
          pushResultIssue(
            result,
            pathIssue("ERR-PROTO-021", "filelist.glob.match", `rawPath=${rawPath}：通配在代码目录未匹配到任何文件；请修正（例如 ${repairGlobExample(shape.normalized)}）。`, {
              expected: "至少匹配 1 个仓库内文件",
              received: rawPath,
              fixExample: repairGlobExample(shape.normalized),
              location,
              mode,
            }),
          );
        }
      }
      // Register the directory prefix in seenDirs (e.g. glob:src/ui/*.css -> src/ui).
      const dirPart = path.posix.dirname(shape.normalized);
      if (dirPart && dirPart !== "." && !/[?*]/.test(dirPart)) {
        seenDirs.add(dirPart);
        currentDir = dirPart;
      }
      result.entries.push(entry);
      continue;
    }

    // Explicit dir: prefix
    if (new RegExp(`^${RULES.dirPrefix || "dir:"}`, "i").test(token)) {
      body = token.replace(new RegExp(`^${RULES.dirPrefix || "dir:"}`, "i"), "").trim();
      const shape = analyzePathShape(body.replace(/[\\/]$/, ""));
      if (!shape.ok) {
        pushResultIssue(
          result,
          pathIssue(shape.code, shape.rule, `rawPath=${rawPath}：${shape.reason}；目录项必须是仓库内相对目录。`, {
            expected: "dir:src/ui/",
            received: rawPath,
            fixExample: "dir:src/ui/",
            location,
            mode,
          }),
        );
        continue;
      }
      const dirValue = shape.normalized;
      seenDirs.add(dirValue);
      currentDir = dirValue;
      result.entries.push({
        rawPath,
        path: dirValue,
        kind: "dir",
        form: "dir-prefix",
        resolvedFrom: "dir-prefix",
      });
      continue;
    }

    // Placeholders (must be checked before generic wildcard/URL handling).
    if (isPlaceholderToken(token)) {
      const value = pathIssue("ERR-DES-006", "filelist.placeholder", `rawPath=${rawPath}：路径占位符不得静默通过；请替换为真实仓库相对路径（如 src/ui/a.css；需要通配请写 glob:src/ui/*.css）。`, {
        expected: "真实仓库相对路径或 glob:src/ui/*.css",
        received: rawPath,
        fixExample: "src/ui/a.css",
        location,
        mode,
      });
      pushResultIssue(result, value);
      result.entries.push({ rawPath, kind: "file", placeholder: true });
      continue;
    }

    // URL / absolute / drive / dotdot / control etc.
    const shape = analyzePathShape(body);
    if (!shape.ok) {
      pushResultIssue(
        result,
        pathIssue(shape.code, shape.rule, `rawPath=${rawPath}：${shape.reason}；请改为仓库内相对路径（例如 src/ui/a.css），不会清洗/截断原路径。`, {
          expected: "仓库内相对路径（例如 src/ui/a.css）",
          received: rawPath,
          fixExample: "src/ui/a.css",
          location,
          mode,
        }),
      );
      continue;
    }

    let resolvedKind: DesignPathKind = shape.kind;
    let resolvedFrom: DesignPathResolvedFrom;
    let resolvedPath: string;
    let baseDir: string | undefined;
    const hasDirSegment = token.replace(/\\/g, "/").replace(/^\.\//, "").includes("/");
    const dotRelative = /^\.\.?[\\/]/.test(token);

    if (resolvedKind === "dir") {
      resolvedPath = shape.normalized;
      resolvedFrom = "dir-prefix";
      seenDirs.add(resolvedPath);
      currentDir = resolvedPath;
    } else if (hasDirSegment || dotRelative) {
      // Explicit full path (including ./b.css).
      resolvedPath = shape.normalized;
      resolvedFrom = dotRelative && !hasDirSegment ? "shorthand" : "explicit";
      if (dotRelative && (directoryBase || currentDir)) {
        const base = directoryBase ?? currentDir!;
        const leaf = resolvedPath;
        if (!leaf.startsWith(`${base}/`)) {
          resolvedPath = base ? `${base}/${leaf}` : leaf;
          baseDir = base;
          resolvedFrom = directoryBase ? "directory-column" : "shorthand";
        }
      }
      const dirPart = path.posix.dirname(resolvedPath);
      if (dirPart && dirPart !== ".") {
        seenDirs.add(dirPart);
        currentDir = dirPart;
      }
    } else {
      // Bare token (no directory segment): directory column > single-directory shorthand > root.
      const leaf = shape.normalized;
      if (directoryBase) {
        resolvedPath = `${directoryBase}/${leaf}`;
        baseDir = directoryBase;
        resolvedFrom = "directory-column";
      } else if (seenDirs.size > 1) {
        const candidates = [...seenDirs].sort();
        const sample = `${candidates[0]}/${leaf}`;
        pushResultIssue(
          result,
          pathIssue("ERR-PROTO-020", "filelist.shorthand.base", `rawPath=${rawPath}：同一路径单元格出现多个目录限定（${candidates.join("、")}）后使用了裸文件名「${leaf}」，基目录不唯一；请写完整相对路径（如 ${candidates.map((dir) => `${dir}/${leaf}`).join(" 或 ")}）。`, {
            expected: `完整相对路径（例如 ${candidates.map((dir) => `${dir}/${leaf}`).join(" 或 ")}）`,
            received: rawPath,
            fixExample: sample,
            location,
            mode,
          }),
        );
        continue;
      } else if (currentDir) {
        resolvedPath = `${currentDir}/${leaf}`;
        baseDir = currentDir;
        resolvedFrom = "shorthand";
      } else {
        resolvedPath = leaf;
        resolvedFrom = "shorthand";
        if (mode === "enforced") {
          pushResultIssue(
            result,
            pathIssue("ERR-DES-006", "filelist.shorthand.root", `rawPath=${rawPath}：未出现目录限定且无目录列，按仓库根解析为 ${resolvedPath}；如非根文件请写完整相对路径。`, {
              expected: `仓库根路径 ${resolvedPath}（或写完整相对路径如 src/ui/${leaf}）`,
              received: rawPath,
              fixExample: resolvedPath,
              location,
              mode,
            }),
          );
        }
      }
    }

    result.entries.push({
      rawPath,
      path: resolvedPath,
      kind: resolvedKind,
      form: resolvedFrom,
      resolvedFrom,
      ...(baseDir ? { baseDir } : {}),
    });
    void prefixOffset;
  }
  return result;
}

function repairGlobExample(pattern: string): string {
  if (pattern.includes("**")) return pattern;
  const first = pattern.split("/")[0];
  return first ? `${first}/**/*` : "src/**/*";
}

/** Compatibility wrapper: resolved repo-relative file paths from one cell (no dir/glob/placeholder). */
export function extractPathTokens(
  text: string,
  options: { mode?: "legacy" | "enforced"; cwd?: string } = {},
): string[] {
  const result = parsePathCell(text, { mode: options.mode ?? "legacy", cwd: options.cwd });
  const paths = result.entries
    .filter((entry) => entry.path && !entry.placeholder && entry.kind === "file")
    .map((entry) => entry.path as string);
  return [...new Set(paths)];
}
