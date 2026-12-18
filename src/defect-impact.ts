/**
 * Per-defect impact derivation (TODO 16 / F5).
 *
 * The suggestion is computed from this defect's OWN before/after snapshot diff (never the
 * cumulative `base..HEAD` diff). It is only a suggestion: `local` must be explicitly confirmed by
 * the developer or tester; blocker/contract/shared-state/build-config changes never downgrade;
 * anything uncertain is treated as `global`.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Defect, RequirementState } from "./types.js";
import { git } from "./git.js";
import { sha256, stableStringify } from "./util.js";
import { requirementDir } from "./requirement-paths.js";
import { scanTestTcMapping } from "./test-tc-map.js";

export interface CodeSnapshot {
  at: string;
  head: string;
  files: Record<string, string>;
}

export interface SnapshotDiff {
  added: string[];
  modified: string[];
  deleted: string[];
  files: string[];
}

export interface DefectImpactDerivation {
  suggestedScope: "local" | "global";
  affectedTests: string[];
  reasons: string[];
  uncertain: boolean;
  changedFiles: string[];
  derivedBy: string;
  derivedAt: string;
}

const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", "out", "build", "coverage", "test-results", "vendor", ".venv",
  ".rust", ".toolchain", "__pycache__", ".requirements", ".next", "target", "lib",
]);
const MAX_FILES = 3000;
const MAX_BYTES = 2 * 1024 * 1024;

function listFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    if (out.length >= MAX_FILES) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= MAX_FILES) return;
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(path.relative(root, full).replace(/\\/g, "/"));
    }
  };
  walk(root);
  return out.sort();
}

/** Capture a full-tree content snapshot (process artifact, not committed). */
export function captureCodeSnapshot(codeDir: string): CodeSnapshot {
  const files: Record<string, string> = {};
  let headValue = "";
  try {
    headValue = git(codeDir, ["rev-parse", "HEAD"], true).stdout.trim();
  } catch {
    headValue = "";
  }
  for (const relative of listFiles(codeDir)) {
    try {
      const full = path.join(codeDir, ...relative.split("/"));
      const stat = statSync(full);
      if (!stat.isFile() || stat.size > MAX_BYTES) continue;
      files[relative] = sha256(readFileSync(full));
    } catch {
      // unreadable: skip
    }
  }
  return { at: new Date().toISOString(), head: headValue, files };
}

export function diffCodeSnapshots(before: CodeSnapshot, after: CodeSnapshot): SnapshotDiff {
  const added: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];
  for (const [file, hash] of Object.entries(after.files)) {
    if (!(file in before.files)) added.push(file);
    else if (before.files[file] !== hash) modified.push(file);
  }
  for (const file of Object.keys(before.files)) {
    if (!(file in after.files)) deleted.push(file);
  }
  added.sort();
  modified.sort();
  deleted.sort();
  return { added, modified, deleted, files: [...new Set([...added, ...modified, ...deleted])].sort() };
}

function snapshotFile(controlDir: string, id: string, defectId: string): string {
  return path.join(requirementDir(controlDir, id), "cache", "defect-impact", `${defectId}.json`);
}

export function saveDefectSnapshot(
  controlDir: string,
  id: string,
  defectId: string,
  snapshot: CodeSnapshot,
): void {
  try {
    const file = snapshotFile(controlDir, id, defectId);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(snapshot), "utf8");
  } catch {
    // snapshot capture is best-effort; missing snapshot => impact derivation falls back to global
  }
}

export function loadDefectSnapshot(
  controlDir: string,
  id: string,
  defectId: string,
): CodeSnapshot | undefined {
  try {
    const file = snapshotFile(controlDir, id, defectId);
    if (!existsSync(file)) return undefined;
    const parsed = JSON.parse(readFileSync(file, "utf8")) as CodeSnapshot;
    return parsed && parsed.files && typeof parsed.files === "object" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

const SHARED_OR_CONTRACT = /(^|\/)(shared|common|contracts?|api|types?|schema|schemas|config|configs|contract|state|store|router|routes|db|database|migrations?|models?|domain)(\/|\.|-)/i;
const BUILD_OR_CONFIG_FILE =
  /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|tsconfig.*\.json|Cargo\.(toml|lock)|go\.(mod|sum)|requirements.*\.txt|pyproject\.toml|Makefile|build\/|scripts\/|bin\/|\.nvmrc|\.tool-versions|rust-toolchain\.toml|\.github\/)/i;
const ROOT_OR_ENTRY = /^[^/]+\.(json|js|mjs|cjs|ts|toml|ya?ml|lock)$/i;

function isSourceChange(file: string): boolean {
  if (/(^|\/)(node_modules|dist|out|coverage|\.git)\//.test(file)) return false;
  return true;
}

function moduleKey(file: string): string {
  const parts = file.split("/");
  return parts.length <= 1 ? "." : parts.slice(0, -1).join("/");
}

function testFileReference(file: string, testContent: string): boolean {
  const base = path.basename(file).replace(/\.[^.]+$/, "");
  const normalized = file.replace(/\.[^.]+$/, "");
  if (!base || base.length < 2) return false;
  const importRe = new RegExp(
    `(import[^;\\n]*from\\s*["'][^"']*(?:${escapeRegExp(base)}|${escapeRegExp(normalized)})[^"']*["']|require\\(\\s*["'][^"']*(?:${escapeRegExp(base)}|${escapeRegExp(normalized)})[^"']*["']\\s*\\))`,
  );
  return importRe.test(testContent) || testContent.includes(`${base}.`) || testContent.includes(normalized);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Suggest affected test targets from the changed files + TC mapping (cross-checked). */
export function suggestAffectedTests(
  state: RequirementState,
  changedFiles: string[],
  linkedCase?: string,
  reasons: string[] = [],
): { tests: string[]; uncertain: boolean } {
  const tests: string[] = [];
  const add = (value: string) => {
    const text = String(value ?? "").trim();
    if (text && !tests.includes(text)) tests.push(text);
  };
  if (linkedCase) {
    const text = linkedCase.trim();
    if (/^TC-\d{3}$/i.test(text) || /[./\\]/.test(text)) {
      add(text);
      reasons.push(`linkedCase 作为默认复现用例目标：${text}`);
    }
  }
  let testFiles: string[] = [];
  try {
    testFiles = listFiles(state.codeDir).filter(
      (file) => /(^|\/)(tests?|__tests__|spec)\//.test(file) || /\.(test|spec)\.[a-z0-9]+$/i.test(file),
    );
  } catch {
    testFiles = [];
  }
  const contents = new Map<string, string>();
  for (const file of testFiles.slice(0, 400)) {
    try {
      const full = path.join(state.codeDir, ...file.split("/"));
      if (statSync(full).size > 512 * 1024) continue;
      contents.set(file, readFileSync(full, "utf8"));
    } catch {
      // skip
    }
  }
  // TC mapping: linkedCase TC-ID → test file.
  if (linkedCase && /^TC-\d{3}$/i.test(linkedCase.trim())) {
    try {
      const mapping = scanTestTcMapping(state.codeDir, []);
      const entry = mapping.entries.find(
        (item) => item.tcId.toUpperCase() === linkedCase.trim().toUpperCase(),
      );
      for (const location of entry?.locations ?? []) {
        add(location.file);
        reasons.push(`TC 映射 ${entry!.tcId} → ${location.file}`);
      }
    } catch {
      // ignore mapping errors; suggestion only
    }
  }
  // Import / call dependency: test source referencing changed modules.
  for (const file of changedFiles) {
    if (!isSourceChange(file)) continue;
    for (const [testFile, content] of contents) {
      if (testFileReference(file, content)) {
        if (!tests.includes(testFile)) {
          tests.push(testFile);
          reasons.push(`测试文件 ${testFile} 引用/导入变更模块 ${file}`);
        }
      }
    }
  }
  // Test files changed by this fix are affected too.
  for (const file of changedFiles) {
    if (/(^|\/)(tests?|__tests__|spec)\//.test(file) || /\.(test|spec)\.[a-z0-9]+$/i.test(file)) {
      add(file);
      reasons.push(`修复 diff 直接修改了测试文件 ${file}`);
    }
  }
  const capped = tests.slice(0, 20);
  return { tests: capped, uncertain: capped.length === 0 };
}

/**
 * Derive an impact suggestion for one defect from its own snapshot diff. Never auto-applies
 * `local`; blocker/contract/shared-state/build-config/uncertain changes are always `global`.
 */
export function deriveDefectImpact(input: {
  state: RequirementState;
  defect: Pick<Defect, "id" | "severity" | "linkedCase" | "affectedTests">;
  before?: CodeSnapshot;
  after?: CodeSnapshot;
  diff?: SnapshotDiff;
  derivedBy?: string;
}): DefectImpactDerivation {
  const reasons: string[] = [];
  const { state, defect } = input;
  const derivedAt = new Date().toISOString();
  const derivedBy = input.derivedBy ?? "system";
  if (!input.before && !input.diff) {
    return {
      suggestedScope: "global",
      affectedTests: [
        ...new Set([
          ...(defect.affectedTests ?? []),
          ...(defect.linkedCase ? [defect.linkedCase] : []),
        ]),
      ],
      reasons: ["缺少本缺陷修复前快照，无法证明影响面（不使用 base..HEAD 累计 diff）→ 归 global"],
      uncertain: true,
      changedFiles: [],
      derivedBy,
      derivedAt,
    };
  }
  const diff = input.diff ?? diffCodeSnapshots(input.before!, input.after ?? captureCodeSnapshot(state.codeDir));
  const isProcessPath = (file: string): boolean =>
    file.startsWith(".requirements/") ||
    file === ".runtime.log" ||
    file.startsWith(`docs/${state.id}/`) ||
    file.startsWith("improvements/") ||
    /(^|\/)evidence\//.test(file);
  const changedFiles = diff.files
    .map((file) => file.replace(/\\/g, "/"))
    .filter((file) => !isProcessPath(file));
  let uncertain = false;
  if (changedFiles.length === 0) {
    reasons.push("本缺陷修复 diff 为空，无法证明影响面 → 归 global");
    uncertain = true;
  }
  if (defect.severity === "blocker") {
    reasons.push("blocker 缺陷不得自动降档 → global");
  }
  const sourceFiles = changedFiles.filter(isSourceChange);
  const suspicious = sourceFiles.filter(
    (file) => SHARED_OR_CONTRACT.test(file) || BUILD_OR_CONFIG_FILE.test(file) || ROOT_OR_ENTRY.test(file),
  );
  if (suspicious.length > 0) {
    reasons.push(`命中契约/共享状态/构建配置/入口文件，不得自动降档：${suspicious.join("、")}`);
  }
  const modules = new Set(sourceFiles.map(moduleKey));
  if (modules.size > 1) {
    reasons.push(`修复 diff 跨多个模块（${[...modules].join("、")}），非单模块局部 → global`);
  }
  if (sourceFiles.length > 3) {
    reasons.push(`修复 diff 修改 ${sourceFiles.length} 个源码文件，影响面无法证明局部 → global`);
  }
  const tests = suggestAffectedTests(state, changedFiles, defect.linkedCase, reasons);
  if (tests.uncertain) {
    uncertain = true;
    reasons.push("无法从测试计划映射/导入依赖交叉确认受影响测试 → 归 global");
  }
  const local =
    suspicious.length === 0 &&
    defect.severity !== "blocker" &&
    modules.size <= 1 &&
    sourceFiles.length > 0 &&
    sourceFiles.length <= 3 &&
    !tests.uncertain &&
    changedFiles.length > 0;
  if (local) reasons.push("本缺陷修复 diff 为单模块局部改动，建议 local（须由开发/测试显式确认后才生效）");
  return {
    suggestedScope: local ? "local" : "global",
    affectedTests: tests.tests,
    reasons,
    uncertain,
    changedFiles,
    derivedBy,
    derivedAt,
  };
}

/** Stable hash helper for snapshot identity (used in tests/debug). */
export function snapshotDigest(snapshot: CodeSnapshot): string {
  return sha256(stableStringify(snapshot.files));
}
