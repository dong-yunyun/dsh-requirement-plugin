/**
 * Change classification (TODO 91 / §3.6.1): one deterministic, position-based rule table that maps
 * every repository path to `behavior` (product/runtime), `test` (test sources/fixtures/config),
 * `doc` (documentation / repository metadata) or `artifact` (forbidden process/result output).
 *
 * The classifier never trusts an author declaration: there is no parameter or artifact field that
 * can demote `behavior` to `doc`. Only two safe overrides exist:
 *  - operator-configured `runtimePaths` (repository files the project reads at runtime) always
 *    force `behavior`;
 *  - a human-resolved escalation `acceptedItems` entry `change-class:behavior:<path>` upgrades a
 *    path to `behavior`. A `change-class:doc:<path>` entry is rejected (`ERR-CHG-003`) and never
 *    consulted.
 *
 * Unknown/ambiguous paths, deletions, renames and symlinks fall back conservatively to `behavior`.
 */
import { classifyDeliverable } from "./deliverables.js";
import { sha256 } from "./util.js";

export const CHANGE_CLASS_VERSION = "1";

export type ChangeClass = "behavior" | "test" | "doc" | "artifact";

export const CHANGE_CLASSES: ChangeClass[] = ["behavior", "test", "doc", "artifact"];
export const FINGERPRINT_CLASSES = ["behavior", "test", "doc"] as const;
export type FingerprintClass = (typeof FINGERPRINT_CLASSES)[number];

export interface ChangeClassOptions {
  /** Operator-only runtime path list (config `changeClasses.runtimePaths`, never an AI tool arg). */
  runtimePaths?: string[];
  /** Human-resolved `acceptedItems` entries (only `change-class:behavior:<path>` upgrades). */
  acceptedItems?: string[];
}

export interface ChangeRecord {
  path: string;
  /**
   * Git change status: `A`/`M`/`D`/`R`/`C`/`T` etc. Deleted/renamed/symlink changes are treated
   * conservatively as `behavior`.
   */
  status?: string;
  /** Previous path for a rename/copy. */
  oldPath?: string;
  /** True when git reports a symlink (mode 120000). */
  symlink?: boolean;
}

export interface ClassifiedChange {
  path: string;
  changeClass: ChangeClass;
  rule: string;
}

export interface ChangeClassification {
  files: ClassifiedChange[];
  behavior: string[];
  test: string[];
  doc: string[];
  artifact: string[];
  counts: Record<ChangeClass, number>;
  /** `change-class:doc:<path>` attempts found in acceptedItems (rejected, ERR-CHG-003). */
  rejectedDowngrades: Array<{ item: string; path: string }>;
  upgradedByHuman: Array<{ item: string; path: string }>;
  appliedRuntimePaths: string[];
  rulesDigest: string;
  classifierVersion: string;
}

const RUNTIME_ASSET_DIRS = [
  "src",
  "lib",
  "app",
  "public",
  "static",
  "assets",
  "resources",
  "templates",
  "locales",
  "migrations",
  "schemas",
];

const TEST_DIR = /^(tests?|__tests__|spec|e2e)\//;
const TEST_PATH = /(^|\/)(tests?|__tests__|spec)\//;
const TEST_FILE = /\.(test|spec)\.[A-Za-z0-9]+$/;
const TEST_CONFIG_BASENAMES =
  /^(jest\.config\.[A-Za-z0-9]+|vitest\.config\.[A-Za-z0-9]+|playwright\.config\.[A-Za-z0-9]+|cypress\.config\.[A-Za-z0-9]+|pytest\.ini|\.mocharc(\.[A-Za-z0-9]+)?)$/;
const BUILD_SCRIPT_BASENAMES = /^(makefile|gnumakefile|cmakelists\.txt|dockerfile|justfile)$/i;
const BUILD_SCRIPT_EXT = /\.(sh|ps1|bat|cmd)$/i;
const BUILD_CONFIG_BASENAMES =
  /^(package\.json|pyproject\.toml|cargo\.toml|go\.mod|pom\.xml|build\.gradle(\.kts)?|requirements[^/]*\.txt|tsconfig[^/]*\.json|(vite|webpack|rollup|esbuild|babel)\.config\.[A-Za-z0-9]+|rust-toolchain(\.toml)?|\.nvmrc|\.node-version|\.tool-versions|\.python-version|pnpm-workspace\.yaml)$/;
const LOCKFILE_BASENAMES =
  /^(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|cargo\.lock|go\.sum|poetry\.lock|pipfile\.lock|uv\.lock|composer\.lock|gemfile\.lock|flake\.lock|bun\.lockb?|packages\.lock\.json|paket\.lock|mix\.lock|pubspec\.lock)$/i;
const LOCKFILE_EXT = /\.lock$/i;
const DOC_BASENAMES =
  /^(readme|agents|changelog|changes|contributing|license|licence|notice|authors)(\..*)?$/i;
const DOC_EXT = /\.(md|mdx|rst)$/i;
const DOC_DIRS = ["docs", "doc", "documentation", "guides", "manual"];
const METADATA_DOC_BASENAMES = /^(\.gitignore|\.gitattributes|\.editorconfig)$/;

export function normalizeChangePath(file: string): string {
  return String(file ?? "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/");
}

function pathSegments(file: string): string[] {
  return file.split("/").filter(Boolean);
}

function baseName(file: string): string {
  const segments = pathSegments(file);
  return segments[segments.length - 1] ?? "";
}

function matchesRuntimePath(file: string, runtimePaths: string[]): boolean {
  for (const raw of runtimePaths) {
    const pattern = normalizeChangePath(String(raw ?? "").trim()).replace(/\/+$/, "");
    if (!pattern) continue;
    if (pattern.endsWith("/**")) {
      if (file.startsWith(pattern.slice(0, -3) + "/") || file === pattern.slice(0, -3)) return true;
      continue;
    }
    if (pattern.includes("*")) {
      const regex = new RegExp(
        `^${pattern
          .split("**")
          .map((part) => part.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*"))
          .join(".*")}$`,
      );
      if (regex.test(file)) return true;
      continue;
    }
    if (file === pattern || file.startsWith(`${pattern}/`)) return true;
  }
  return false;
}

function insideDir(file: string, dir: string): boolean {
  return file === dir || file.startsWith(`${dir}/`);
}

/**
 * The pure rule table: first match wins. Rules are evaluated by repository position/name only;
 * `artifact` paths are checked first via the shared deliverable classifier.
 */
export function classifyChangePath(file: string, options: ChangeClassOptions = {}): ClassifiedChange {
  const normalized = normalizeChangePath(file);
  const normalizedLower = normalized.toLowerCase();
  // 0. Forbidden process/result artifacts never enter a fingerprint.
  if (classifyDeliverable(normalized).allowed === false) {
    return { path: normalized, changeClass: "artifact", rule: "change.artifact" };
  }
  const runtimePaths = options.runtimePaths ?? [];
  if (runtimePaths.length > 0 && matchesRuntimePath(normalized, runtimePaths)) {
    return { path: normalized, changeClass: "behavior", rule: "operator.runtimePath" };
  }
  const base = baseName(normalized);
  const baseLower = base.toLowerCase();
  // 1. Test directories / __snapshots__.
  if (TEST_DIR.test(normalized) || TEST_PATH.test(normalized) || /(^|\/)__snapshots__\//.test(normalized)) {
    return { path: normalized, changeClass: "test", rule: "change.test.dir" };
  }
  // 2. Test files / fixtures.
  if (TEST_FILE.test(normalized) || baseLower === "conftest.py") {
    return { path: normalized, changeClass: "test", rule: "change.test.file" };
  }
  // 3. Test configuration (only test execution; root or test directory).
  if (TEST_CONFIG_BASENAMES.test(baseLower)) {
    return { path: normalized, changeClass: "test", rule: "change.test.config" };
  }
  // 4. Runtime assets and sources (any extension, including `.md`/`.json` under these dirs).
  for (const dir of RUNTIME_ASSET_DIRS) {
    if (insideDir(normalizedLower, dir)) {
      return { path: normalized, changeClass: "behavior", rule: "change.runtime.asset" };
    }
  }
  // 5. Build/clean scripts.
  if (
    normalizedLower.startsWith("build/") ||
    normalizedLower.startsWith("scripts/") ||
    BUILD_SCRIPT_BASENAMES.test(base) ||
    (BUILD_SCRIPT_EXT.test(base) && !TEST_PATH.test(normalized))
  ) {
    return { path: normalized, changeClass: "behavior", rule: "change.build.script" };
  }
  // 6. Build/config manifests, toolchain version files and lockfiles.
  if (
    BUILD_CONFIG_BASENAMES.test(baseLower) ||
    LOCKFILE_BASENAMES.test(baseLower) ||
    LOCKFILE_EXT.test(baseLower)
  ) {
    return { path: normalized, changeClass: "behavior", rule: "change.build.config" };
  }
  // 7. Documentation and repository metadata.
  if (
    DOC_BASENAMES.test(base) ||
    METADATA_DOC_BASENAMES.test(baseLower) ||
    normalized === ".gitignore" ||
    normalized === ".gitattributes" ||
    normalized === ".editorconfig"
  ) {
    return { path: normalized, changeClass: "doc", rule: "change.doc" };
  }
  if (
    DOC_DIRS.some((dir) => insideDir(normalizedLower, dir)) ||
    normalizedLower.startsWith(".github/")
  ) {
    return { path: normalized, changeClass: "doc", rule: "change.doc" };
  }
  // 8. Standalone markdown/rst documents outside runtime/test directories.
  if (DOC_EXT.test(base)) {
    return { path: normalized, changeClass: "doc", rule: "change.runtime.markdown" };
  }
  // 9. Conservative fallback.
  return { path: normalized, changeClass: "behavior", rule: "change.fallback.behavior" };
}

const CLASS_RANK: Record<ChangeClass, number> = { artifact: 0, doc: 1, test: 2, behavior: 3 };

/**
 * Classify one change record with the conservative special cases: deletions, renames/copies and
 * symlinks are never allowed to lower the class; a rename takes the higher class of old/new path.
 */
export function classifyChangeRecord(
  record: ChangeRecord,
  options: ChangeClassOptions = {},
): ClassifiedChange {
  const status = String(record.status ?? "").toUpperCase();
  const current = classifyChangePath(record.path, options);
  const deleted = status.startsWith("D");
  const renamed = status.startsWith("R") || status.startsWith("C") || Boolean(record.oldPath);
  const conservative =
    deleted || renamed || record.symlink === true || status === "T" || current.changeClass === "artifact";
  if (!conservative) return current;
  if (deleted || record.symlink === true) {
    return { path: current.path, changeClass: "behavior", rule: "change.special.behavior" };
  }
  if (renamed) {
    const old = record.oldPath ? classifyChangePath(record.oldPath, options) : undefined;
    const candidates = [current, ...(old ? [old] : [])].filter(
      (entry) => entry.changeClass !== "artifact",
    );
    if (candidates.length === 0) return current;
    const highest = candidates.reduce((best, entry) =>
      CLASS_RANK[entry.changeClass] > CLASS_RANK[best.changeClass] ? entry : best,
    );
    return {
      path: current.path,
      changeClass: highest.changeClass,
      rule: "change.special.rename",
    };
  }
  return current;
}

function parseHumanUpgrades(options: ChangeClassOptions): {
  upgradePaths: string[];
  rejected: Array<{ item: string; path: string }>;
  upgrades: Array<{ item: string; path: string }>;
} {
  const upgradePaths: string[] = [];
  const rejected: Array<{ item: string; path: string }> = [];
  const upgrades: Array<{ item: string; path: string }> = [];
  for (const raw of options.acceptedItems ?? []) {
    const item = String(raw ?? "").trim();
    if (item.startsWith("change-class:behavior:")) {
      const path = normalizeChangePath(item.slice("change-class:behavior:".length));
      if (path) {
        upgradePaths.push(path);
        upgrades.push({ item, path });
      }
    } else if (item.startsWith("change-class:doc:")) {
      const path = normalizeChangePath(item.slice("change-class:doc:".length));
      rejected.push({ item, path });
    }
  }
  return { upgradePaths, rejected, upgrades };
}

/** Reject `change-class:doc:*` attempts found in structured escalation acceptances. */
export function rejectedChangeClassDowngrades(
  acceptedItems: string[],
): Array<{ item: string; path: string }> {
  return parseHumanUpgrades({ acceptedItems }).rejected;
}

/** Classify a set of change records deterministically (sorted by path). */
export function classifyChangeSet(
  records: Array<string | ChangeRecord>,
  options: ChangeClassOptions = {},
): ChangeClassification {
  const { upgradePaths, rejected, upgrades } = parseHumanUpgrades(options);
  const mergeOptions: ChangeClassOptions = {
    runtimePaths: options.runtimePaths ?? [],
    acceptedItems: options.acceptedItems ?? [],
  };
  const byPath = new Map<string, ClassifiedChange>();
  for (const input of records) {
    const record: ChangeRecord = typeof input === "string" ? { path: input } : input;
    const normalized = normalizeChangePath(record.path);
    if (!normalized) continue;
    let classified = classifyChangeRecord({ ...record, path: normalized }, mergeOptions);
    if (
      classified.changeClass !== "artifact" &&
      upgradePaths.some((path) => normalized === path || normalized.startsWith(`${path}/`))
    ) {
      classified = { ...classified, changeClass: "behavior", rule: "human.upgrade" };
    }
    const existing = byPath.get(normalized);
    if (!existing || CLASS_RANK[classified.changeClass] > CLASS_RANK[existing.changeClass]) {
      byPath.set(normalized, classified);
    }
  }
  const files = [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
  const picks = (cls: ChangeClass) =>
    files.filter((entry) => entry.changeClass === cls).map((entry) => entry.path);
  const counts: Record<ChangeClass, number> = {
    behavior: 0,
    test: 0,
    doc: 0,
    artifact: 0,
  };
  for (const entry of files) counts[entry.changeClass] += 1;
  return {
    files,
    behavior: picks("behavior"),
    test: picks("test"),
    doc: picks("doc"),
    artifact: picks("artifact"),
    counts,
    rejectedDowngrades: rejected,
    upgradedByHuman: upgrades,
    appliedRuntimePaths: options.runtimePaths ?? [],
    rulesDigest: changeClassRulesDigest(),
    classifierVersion: CHANGE_CLASS_VERSION,
  };
}

/**
 * Digest of the classification rule source context. Written into evidence; a mismatch in `slots`
 * mode marks old evidence as needing re-verification (rules changed).
 */
export function changeClassRulesDigest(): string {
  return sha256(
    JSON.stringify({
      version: CHANGE_CLASS_VERSION,
      runtimeAssetDirs: RUNTIME_ASSET_DIRS,
      testDir: TEST_DIR.source,
      testPath: TEST_PATH.source,
      testFile: TEST_FILE.source,
      testConfig: TEST_CONFIG_BASENAMES.source,
      buildScriptBasenames: BUILD_SCRIPT_BASENAMES.source,
      buildScriptExt: BUILD_SCRIPT_EXT.source,
      buildConfig: BUILD_CONFIG_BASENAMES.source,
      lockfiles: LOCKFILE_BASENAMES.source,
      lockExt: LOCKFILE_EXT.source,
      docBasenames: DOC_BASENAMES.source,
      docExt: DOC_EXT.source,
      docDirs: DOC_DIRS,
      metadataDoc: METADATA_DOC_BASENAMES.source,
      special: "deleted/rename/symlink=>behavior",
    }),
  );
}
