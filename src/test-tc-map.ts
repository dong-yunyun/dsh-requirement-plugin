/**
 * TC identity mapping (TODO 47): scan test source for stable `TC-NNN` references and report
 * missing / orphan / multi-TC / truncated mappings. `tcIdMatches` is the single exact-token matcher
 * shared with evidence mapping and defect target coverage (never a substring test).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { RequirementState } from "./types.js";
import { testDesignIsolationEnforced } from "./constants.js";

export interface TcMapLocation {
  file: string;
  line: number;
  entry: string;
}

export interface TcMapEntry {
  tcId: string;
  locations: TcMapLocation[];
}

export interface TcMappingResult {
  entries: TcMapEntry[];
  errors: string[];
  warnings: string[];
  filesScanned: number;
  truncated: boolean;
}

const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", "out", "build", "coverage", "test-results", "vendor", ".venv",
  ".rust", ".toolchain", "__pycache__", "playwright-report", "evidence", ".requirements", ".next",
  "target", "lib",
]);

const TEST_EXTENSIONS = new Set([
  ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".py", ".go", ".java", ".cs", ".rb", ".php", ".feature",
]);

const MAX_FILE_BYTES = 1024 * 1024;
const MAX_FILES = 2000;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const TC_TOKEN = /(?<![A-Za-z0-9_])TC-\d{3}(?![\dA-Za-z_])/g;

/** Exact TC token match: `TC-001` never matches `TC-0010` or `XTC-001`. */
export function tcIdMatches(text: string, tcId: string): boolean {
  const escaped = tcId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![\\dA-Za-z_])`).test(text);
}

function isTestFile(relative: string, name: string): boolean {
  const ext = path.extname(name).toLowerCase();
  if (!TEST_EXTENSIONS.has(ext)) return false;
  const normalized = relative.replace(/\\/g, "/");
  if (/(^|\/)(test|tests|__tests__|spec)\//.test(normalized)) return true;
  return (
    /\.(test|spec)\.[a-z0-9]+$/i.test(name) ||
    /^test_.*\.py$/.test(name) ||
    /_test\.py$/.test(name) ||
    /_test\.go$/.test(name) ||
    /Test\.java$/.test(name) ||
    /Tests\.cs$/.test(name) ||
    /\.feature$/.test(name)
  );
}

function walk(
  root: string,
  dir: string,
  out: string[],
  state: { files: number; bytes: number; truncated: boolean },
): void {
  if (state.truncated) return;
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (state.truncated) return;
    if (SKIP_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    let stat;
    try {
      stat = statSync(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      walk(root, full, out, state);
    } else if (stat.isFile() && isTestFile(path.relative(root, full).replace(/\\/g, "/"), name)) {
      if (stat.size > MAX_FILE_BYTES) {
        state.truncated = true;
        return;
      }
      if (state.files >= MAX_FILES || state.bytes + stat.size > MAX_TOTAL_BYTES) {
        state.truncated = true;
        return;
      }
      state.files += 1;
      state.bytes += stat.size;
      out.push(full);
    }
  }
}

function declarationName(line: string): string | undefined {
  for (const pattern of [
    /(?:^|[^A-Za-z0-9_])(?:test|it|specify)\s*\(\s*['"`]([^'"`]{2,160})['"`]/,
    /(?:^|[^A-Za-z0-9_])describe\s*\(\s*['"`]([^'"`]{2,160})['"`]/,
    /^\s*def\s+(test_[A-Za-z0-9_]+)/,
    /^\s*func\s+(Test[A-Za-z0-9_]+)/,
    /^\s*(?:public|private|protected|internal)?\s*(?:async\s+)?(?:void|Task)\s+([A-Za-z0-9_]+)\s*\(/,
    /^\s*Scenario:\s*(.+)$/,
    /^\s*@(?:Test|DisplayName\s*\(\s*["']([^"']+)["']\s*\))/,
    /^\s*\[(?:Test|Fact|Theory)(?:\s*\(\s*["']([^"']+)["']\s*\))?\]/,
  ]) {
    const match = pattern.exec(line);
    if (match) return (match[1] ?? "test-declaration").trim();
  }
  return undefined;
}

function isCommentLine(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.startsWith("//") ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("/*") ||
    trimmed.startsWith("*") ||
    trimmed.startsWith("@") ||
    trimmed.startsWith("<!--") ||
    /\/\/\s*TC-\d{3}/.test(trimmed)
  );
}

function entriesFromContent(file: string, content: string): Array<{ tcId: string; location: TcMapLocation }> {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const results: Array<{ tcId: string; location: TcMapLocation }> = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    let matches = [...line.matchAll(TC_TOKEN)].map((match) => match[0]);
    const comment = isCommentLine(line);
    // Find the nearest test declaration in the previous 5 lines (or the same line).
    let entry: string | undefined;
    let declarationLine: string | undefined;
    if (comment) {
      // A TC marker in a comment line typically precedes the test declaration.
      for (let cursor = index; cursor <= Math.min(lines.length - 1, index + 5); cursor += 1) {
        if (cursor === index && !line.includes("//") && !line.startsWith("@")) continue;
        const candidate = declarationName(lines[cursor]);
        if (candidate) {
          entry = candidate;
          declarationLine = lines[cursor];
          break;
        }
      }
    }
    if (!entry) {
      for (let cursor = index; cursor >= Math.max(0, index - 5); cursor -= 1) {
        const candidate = declarationName(lines[cursor]);
        if (candidate) {
          entry = candidate;
          declarationLine = lines[cursor];
          break;
        }
      }
    }
    // Framework conventions where the hyphen is illegal in an identifier
    // (pytest `def test_tc_004_...`, Go `func TestTC005`): derive TC-NNN from the declaration.
    if (matches.length === 0 && declarationLine) {
      const derived = /tc[_-]?(\d{3})(?!\d)/i.exec(entry ?? declarationLine);
      if (derived) matches = [`TC-${derived[1]}`];
    }
    if (matches.length === 0) continue;
    if (!entry && comment) {
      for (let cursor = index + 1; cursor <= Math.min(lines.length - 1, index + 5); cursor += 1) {
        const candidate = declarationName(lines[cursor]);
        if (candidate) {
          entry = candidate;
          break;
        }
      }
    }
    if (!entry) {
      // Fall back to an enclosing describe() block, then file:line.
      for (let cursor = index - 1; cursor >= Math.max(0, index - 40) && !entry; cursor -= 1) {
        const describe = /describe\s*\(\s*['"`]([^'"`]{2,160})['"`]/.exec(lines[cursor]);
        if (describe) entry = describe[1];
      }
    }
    if (!entry) entry = isCommentLine(line) ? `comment@${index + 1}` : `${path.basename(file)}@${index + 1}`;
    for (const tcId of matches) {
      results.push({ tcId, location: { file, line: index + 1, entry: entry.trim() } });
    }
  }
  return results;
}

export function scanTestTcMapping(codeDir: string, frozenTcIds: string[]): TcMappingResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const files: string[] = [];
  const state = { files: 0, bytes: 0, truncated: false };
  if (codeDir && existsSync(codeDir)) walk(codeDir, codeDir, files, state);
  const byTc = new Map<string, TcMapLocation[]>();
  const byTestEntry = new Map<string, Set<string>>();
  let filesScanned = 0;
  for (const file of files) {
    filesScanned += 1;
    let content: string;
    try {
      content = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const relative = path.relative(codeDir, file).replace(/\\/g, "/");
    for (const { tcId, location } of entriesFromContent(relative, content)) {
      const list = byTc.get(tcId) ?? [];
      list.push(location);
      byTc.set(tcId, list);
      const key = `${location.file}::${location.entry}`;
      const set = byTestEntry.get(key) ?? new Set<string>();
      set.add(tcId);
      byTestEntry.set(key, set);
    }
  }
  if (state.truncated) {
    errors.push("[ERR-EVID-023] 测试文件扫描截断（文件数/大小超限），无法确认 TC 映射完整；请减少缓存/产物目录中的测试文件或拆分测试。");
  }
  const frozen = new Set(frozenTcIds);
  const entries: TcMapEntry[] = [...byTc.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([tcId, locations]) => ({ tcId, locations }));
  if (frozenTcIds.length > 0) {
    for (const tcId of frozenTcIds) {
      if (!byTc.has(tcId)) {
        errors.push(`[ERR-EVID-023] 冻结 TC ${tcId} 没有任何测试代码映射（请在测试名/describe/函数名或紧邻注释中写 ${tcId}，或维护 test/tc-map.json）。`);
      }
    }
    for (const entry of entries) {
      if (!frozen.has(entry.tcId)) {
        errors.push(`[ERR-EVID-023] 测试代码引用了不在冻结计划中的 TC ${entry.tcId}（孤儿引用；请删除或重新计划）。`);
      }
    }
  }
  for (const [key, set] of byTestEntry.entries()) {
    if (set.size > 1) {
      errors.push(`[ERR-EVID-023] 同一测试条目映射到多个 TC ${[...set].sort().join("、")}（${key}）；一个测试条目只能有一个主 TC，请拆分断言并分别命名。`);
    }
  }
  // Optional tc-map.json cross-check.
  const mapFile = path.join(codeDir, "test", "tc-map.json");
  if (existsSync(mapFile)) {
    try {
      const declared = JSON.parse(readFileSync(mapFile, "utf8")) as Record<string, string[]>;
      for (const [tcId, targets] of Object.entries(declared)) {
        if (!frozen.has(tcId)) {
          errors.push(`[ERR-EVID-023] test/tc-map.json 声明了不在冻结计划中的 TC ${tcId}。`);
          continue;
        }
        const locations = byTc.get(tcId) ?? [];
        if (!Array.isArray(targets) || targets.length === 0) {
          errors.push(`[ERR-EVID-023] test/tc-map.json 中 ${tcId} 缺少测试条目列表。`);
          continue;
        }
        for (const target of targets) {
          const found = locations.some((location) => `${location.file}::${location.entry}` === target || location.entry === target);
          if (!found) {
            errors.push(`[ERR-EVID-023] test/tc-map.json 声明的映射 ${tcId} → ${target} 在测试代码中未找到对应 TC 标记。`);
          }
        }
      }
    } catch (error) {
      errors.push(`[ERR-EVID-023] test/tc-map.json 无法解析：${(error as Error).message}`);
    }
  }
  return { entries, errors, warnings, filesScanned, truncated: state.truncated };
}

/** Gate/review blocker wrapper: enforced requirements require complete TC mapping. */
export function testTcMappingBlockers(
  state: RequirementState,
  options: { tcIds?: string[] } = {},
): string[] {
  const tcIds = options.tcIds ?? state.testPlanFrozenTcIds ?? [];
  if (!testDesignIsolationEnforced(state)) return [];
  if (tcIds.length === 0) return [];
  const result = scanTestTcMapping(state.codeDir, tcIds);
  return result.errors;
}
