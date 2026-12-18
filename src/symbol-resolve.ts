/**
 * Symbol / entry resolver (TODO 81 L6).
 *
 * Capability levels (recorded, never silently upgraded):
 *  - `ast`: project provides a resolvable TypeScript compiler (optional, never a plugin dependency);
 *  - `heuristic`: built-in text scan of exports / declarations / routes for JS/TS/Python/Go/Java/Shell;
 *  - `file`: unsupported language — file exists and the entry string appears in the file.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

export type ResolverLevel = "ast" | "heuristic" | "file";

export interface SymbolResolution {
  ok: boolean;
  level: ResolverLevel;
  message?: string;
  exported?: boolean;
}

export interface ParserAvailability {
  level: ResolverLevel;
  typescript: boolean;
  degrade?: string;
}

const IGNORED_DIRS = new Set(["node_modules", ".git", "dist", "build", "lib", ".requirements"]);

function safeRead(codeDir: string, relativePath: string): string | undefined {
  const full = path.join(codeDir, relativePath);
  if (!existsSync(full)) return undefined;
  try {
    return readFileSync(full, "utf8");
  } catch {
    return undefined;
  }
}

let tsCache: { codeDir: string; ts: unknown } | undefined;

function loadTypeScript(codeDir: string): unknown | undefined {
  if (tsCache && tsCache.codeDir === codeDir) return tsCache.ts;
  try {
    const req = createRequire(path.join(codeDir, "package.json"));
    const resolved = req.resolve("typescript");
    const loaded = req(resolved) as { createSourceFile?: unknown };
    if (loaded && typeof loaded.createSourceFile === "function") {
      tsCache = { codeDir, ts: loaded };
      return loaded;
    }
  } catch {
    // optional: project has no TypeScript compiler
  }
  return undefined;
}

/** Whether an AST-capable parser is available in the code directory (or heuristic/file fallback). */
export function parserAvailability(codeDir: string): ParserAvailability {
  if (loadTypeScript(codeDir)) {
    return { level: "ast", typescript: true };
  }
  return {
    level: "heuristic",
    typescript: false,
    degrade: "代码仓未提供可解析的 TypeScript 编译器：符号解析降级为文本启发式（level=heuristic）。",
  };
}

interface ExportInfo {
  name: string;
  exported: boolean;
  params?: number;
  kind: "function" | "class" | "const" | "route" | "method" | "type";
}

function extensionOf(relativePath: string): string {
  return path.extname(relativePath).toLowerCase();
}

function scanJavaScript(text: string): ExportInfo[] {
  const out: ExportInfo[] = [];
  const add = (name: string, exported: boolean, kind: ExportInfo["kind"], params?: number): void => {
    const clean = name.trim();
    if (clean && !out.some((item) => item.name === clean && item.kind === kind)) {
      out.push({ name: clean, exported, kind, ...(params !== undefined ? { params } : {}) });
    }
  };
  for (const match of text.matchAll(
    /export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/g,
  )) {
    add(match[1], true, "function", match[2].trim() ? match[2].split(",").length : 0);
  }
  for (const match of text.matchAll(/(?:^|\n)\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/g)) {
    add(match[1], /\bexport\b/.test(match[0]), "function", match[2].trim() ? match[2].split(",").length : 0);
  }
  for (const match of text.matchAll(/export\s+(?:default\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)) {
    add(match[1], true, "const");
  }
  for (const match of text.matchAll(/(?:^|\n)\s*(?:export\s+)?(?:default\s+)?class\s+([A-Za-z_$][\w$]*)/g)) {
    add(match[1], /\bexport\b/.test(match[0]), "class");
  }
  for (const match of text.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const piece of match[1].split(",")) {
      const name = piece.trim().split(/\s+as\s+/).pop()?.trim();
      if (name) add(name, true, "const");
    }
  }
  for (const match of text.matchAll(/module\.exports(?:\.([A-Za-z_$][\w$]*))?\s*=/g)) {
    if (match[1]) add(match[1], true, "function");
    else add("module.exports", true, "const");
    const objectMatch = /module\.exports\s*=\s*\{([\s\S]*?)\}/.exec(text);
    if (objectMatch) {
      for (const name of objectMatch[1].matchAll(/([A-Za-z_$][\w$]*)\s*[:,(]/g)) add(name[1], true, "const");
    }
  }
  for (const match of text.matchAll(/exports\.([A-Za-z_$][\w$]*)\s*=/g)) add(match[1], true, "const");
  for (const match of text.matchAll(
    /\b(?:app|router|server|fastify|koa)\s*\.\s*(get|post|put|delete|patch|all|use)\s*\(\s*['"`]([^'"`]+)['"`]/g,
  )) {
    add(`${match[1].toUpperCase()} ${match[2]}`, true, "route");
    add(match[2], true, "route");
  }
  for (const match of text.matchAll(/(?:^|\n)\s*(?:export\s+)?(?:interface|type)\s+([A-Za-z_$][\w$]*)/g)) {
    add(match[1], /\bexport\b/.test(match[0]), "type");
  }
  return out;
}

function scanPython(text: string): ExportInfo[] {
  const out: ExportInfo[] = [];
  for (const match of text.matchAll(/^\s*(?:async\s+)?def\s+([A-Za-z_][\w]*)\s*\(([^)]*)\)/gm)) {
    out.push({ name: match[1], exported: !match[1].startsWith("_"), kind: "function", params: match[2].trim() ? match[2].split(",").length : 0 });
  }
  for (const match of text.matchAll(/^\s*class\s+([A-Za-z_][\w]*)/gm)) {
    out.push({ name: match[1], exported: !match[1].startsWith("_"), kind: "class" });
  }
  return out;
}

function scanGo(text: string): ExportInfo[] {
  const out: ExportInfo[] = [];
  for (const match of text.matchAll(/^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_][\w]*)\s*\(/gm)) {
    out.push({ name: match[1], exported: /^[A-Z]/.test(match[1]), kind: "function" });
  }
  for (const match of text.matchAll(/^\s*type\s+([A-Za-z_][\w]*)\s+/gm)) {
    out.push({ name: match[1], exported: /^[A-Z]/.test(match[1]), kind: "type" });
  }
  return out;
}

function scanJava(text: string): ExportInfo[] {
  const out: ExportInfo[] = [];
  for (const match of text.matchAll(/\b(?:class|interface|enum|record)\s+([A-Za-z_][\w]*)/g)) {
    out.push({ name: match[1], exported: true, kind: "class" });
  }
  for (const match of text.matchAll(/\b(?:public|protected)\s+(?:static\s+)?(?:final\s+)?[\w<>\[\]]+\s+([A-Za-z_][\w]*)\s*\(/g)) {
    out.push({ name: match[1], exported: true, kind: "method" });
  }
  return out;
}

function scanShell(text: string): ExportInfo[] {
  const out: ExportInfo[] = [];
  for (const match of text.matchAll(/^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\s*\)\s*\{/gm)) {
    out.push({ name: match[1], exported: true, kind: "function" });
  }
  return out;
}

function levelForExtension(ext: string): ResolverLevel | undefined {
  if ([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts"].includes(ext)) return "heuristic";
  if (ext === ".py" || ext === ".go" || ext === ".java" || ext === ".kt" || ext === ".sh" || ext === ".ps1") return "heuristic";
  return undefined;
}

function scanFor(level: ResolverLevel, text: string, ext: string): ExportInfo[] {
  if (level === "file") return [];
  if ([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts"].includes(ext)) return scanJavaScript(text);
  if (ext === ".py") return scanPython(text);
  if (ext === ".go") return scanGo(text);
  if (ext === ".java" || ext === ".kt") return scanJava(text);
  if (ext === ".sh") return scanShell(text);
  if (ext === ".ps1") return scanShell(text);
  return [];
}

function stripSymbolSuffix(symbol: string): string {
  return symbol.trim().replace(/\(\)$/, "").replace(/^#/, "");
}

/** Optional TypeScript AST scan (used only when the code directory resolves `typescript`). */
function scanTypeScriptAst(ts: any, fileName: string, text: string): ExportInfo[] | undefined {
  try {
    const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
    if (!sf || sf.statements.length === 0) return undefined;
    const out: ExportInfo[] = [];
    const add = (name: string, exported: boolean, kind: ExportInfo["kind"], params?: number): void => {
      if (!name || out.some((item) => item.name === name && item.kind === kind)) return;
      out.push({ name, exported, kind, ...(params !== undefined ? { params } : {}) });
    };
    const hasExport = (node: any): boolean => {
      const modifiers = node.modifiers ?? node.modifier;
      if (!modifiers) return false;
      return [...modifiers].some((modifier: any) => modifier.kind === ts.SyntaxKind.ExportKeyword);
    };
    for (const stmt of sf.statements) {
      if (ts.isFunctionDeclaration(stmt) && stmt.name) {
        add(stmt.name.text, hasExport(stmt), "function", stmt.parameters?.length ?? 0);
      } else if (ts.isClassDeclaration(stmt) && stmt.name) {
        add(stmt.name.text, hasExport(stmt), "class");
      } else if (ts.isVariableStatement(stmt)) {
        const exported = hasExport(stmt);
        for (const declaration of stmt.declarationList?.declarations ?? []) {
          if (declaration.name && ts.isIdentifier(declaration.name)) add(declaration.name.text, exported, "const");
        }
      } else if ((ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt)) && stmt.name) {
        add(stmt.name.text, hasExport(stmt), "type");
      } else if (ts.isExportDeclaration(stmt) && stmt.exportClause) {
        if (ts.isNamedExports(stmt.exportClause)) {
          for (const element of stmt.exportClause.elements ?? []) add(element.name?.text, true, "const");
        }
      }
    }
    return out;
  } catch {
    return undefined;
  }
}

function astDeclarations(codeDir: string, relativePath: string, text: string): ExportInfo[] | undefined {
  const ts = loadTypeScript(codeDir);
  if (!ts) return undefined;
  const ext = extensionOf(relativePath);
  if (![".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts"].includes(ext)) return undefined;
  return scanTypeScriptAst(ts as any, relativePath, text);
}

/** Resolve a declared symbol/entry inside a repo-relative file. */
export function resolveSymbol(codeDir: string, relativePath: string, symbol: string): SymbolResolution {
  const text = safeRead(codeDir, relativePath);
  if (text === undefined) {
    return { ok: false, level: "file", message: `文件不存在：${relativePath}` };
  }
  const ext = extensionOf(relativePath);
  const level = levelForExtension(ext) ?? "file";
  const wanted = stripSymbolSuffix(symbol);
  if (level === "file") {
    const found = text.includes(wanted);
    return {
      ok: found,
      level,
      exported: found,
      ...(found ? {} : { message: `文件级解析未找到入口字符串「${symbol}」（${relativePath}）。` }),
    };
  }
  const declarations = scanFor(level, text, ext);
  const ast = astDeclarations(codeDir, relativePath, text);
  if (ast) {
    const directAst = ast.find((item) => item.name === wanted);
    if (directAst) return { ok: true, level: "ast", exported: directAst.exported };
    const memberAst = wanted.split(".").pop() ?? wanted;
    if (memberAst !== wanted && ast.some((item) => item.name === memberAst)) {
      return { ok: true, level: "ast", exported: true };
    }
  }
  const direct = declarations.find((item) => item.name === wanted);
  if (direct) return { ok: true, level, exported: direct.exported };
  // `Class.method` and `path#symbol` style references.
  const member = wanted.split(".").pop() ?? wanted;
  if (member !== wanted && declarations.some((item) => item.name === member)) {
    return { ok: true, level, exported: true };
  }
  const routeLike = declarations.find((item) => item.kind === "route" && item.name.includes(wanted));
  if (routeLike) return { ok: true, level, exported: true };
  if (ast) {
    return { ok: false, level: "ast", message: `未在 ${relativePath} 找到符号/入口「${symbol}」。` };
  }
  return { ok: false, level, message: `未在 ${relativePath} 找到符号/入口「${symbol}」（启发式文本扫描）。` };
}

/** Export/declaration list for a file (used by review summaries/tests). */
export function listExports(codeDir: string, relativePath: string): ExportInfo[] {
  const text = safeRead(codeDir, relativePath);
  if (text === undefined) return [];
  const ext = extensionOf(relativePath);
  const level = levelForExtension(ext) ?? "file";
  if (level === "file") return [];
  const ast = astDeclarations(codeDir, relativePath, text);
  if (ast && ast.length > 0) return ast;
  return scanFor(level, text, ext);
}

export interface RelationResolution {
  verified: boolean;
  level: ResolverLevel;
  degraded: boolean;
  message?: string;
}

/** Check a calls/imports/implements relation between two files (heuristic unless AST is available). */
export function resolveRelation(
  codeDir: string,
  sourcePath: string,
  relation: "calls" | "imports" | "implements" | "references",
  target: { path: string; symbol?: string },
): RelationResolution {
  const sourceText = safeRead(codeDir, sourcePath);
  if (sourceText === undefined) {
    return { verified: false, level: "file", degraded: false, message: `源文件不存在：${sourcePath}` };
  }
  const ext = extensionOf(sourcePath);
  const level = levelForExtension(ext) ?? "file";
  const targetBase = target.path.replace(/\\/g, "/");
  const targetNoExt = targetBase.replace(/\.[a-z0-9]+$/i, "");
  const symbol = target.symbol?.trim();
  let matched = false;
  if (relation === "imports" || relation === "references") {
    matched =
      sourceText.includes(targetBase) ||
      sourceText.includes(targetNoExt) ||
      (symbol ? new RegExp(`\\b${symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(sourceText) : false);
  } else {
    matched = symbol
      ? new RegExp(`\\b${symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(sourceText)
      : sourceText.includes(targetBase);
  }
  if (!matched) {
    return {
      verified: false,
      level,
      degraded: true,
      message: `未在 ${sourcePath} 观察到到 ${target.path}${symbol ? `#${symbol}` : ""} 的 ${relation} 关系（文本启发式，需评审核对）。`,
    };
  }
  return {
    verified: true,
    level,
    degraded: level !== "ast",
    ...(level !== "ast" ? { message: `关系由 ${level} 文本匹配验证，未使用 AST，需评审核对。` } : {}),
  };
}

/** Walk repo-relative files (bounded) for tests/impact helpers. */
export function listRepoFiles(codeDir: string, limit = 5000): string[] {
  const out: string[] = [];
  const walk = (relativeDir: string): void => {
    if (out.length >= limit) return;
    const full = relativeDir ? path.join(codeDir, relativeDir) : codeDir;
    let entries;
    try {
      entries = readdirSync(full, { withFileTypes: true }) as Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= limit) return;
      if (IGNORED_DIRS.has(entry.name)) continue;
      const relative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(relative);
      else if (entry.isFile()) out.push(relative);
    }
  };
  walk("");
  return out;
}
