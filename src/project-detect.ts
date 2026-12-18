/**
 * Project detection (OPT-11): the single source for stack/lockfile/toolchain facts and the
 * verification command auto-detection (`autoDetectCommands` delegates here unchanged).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export type ProjectStack = "node" | "python" | "go" | "rust" | "java" | "generic";

export interface ProjectDetection {
  stack: ProjectStack;
  packageManager?: "npm" | "pnpm" | "yarn" | "bun";
  nodeVersion?: string;
  commands: Record<string, string>;
  hasLockfile: boolean;
  lockfiles: string[];
  toolchainFiles: string[];
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export function stackCommands(stack: ProjectStack, codeDir: string): Record<string, string> {
  const commands: Record<string, string> = {};
  if (stack === "node") {
    const packageJson = path.join(codeDir, "package.json");
    const pkg = readJson<{ scripts?: Record<string, string> }>(packageJson, {});
    const scripts = pkg.scripts ?? {};
    if (scripts.build) commands.build = "npm run build";
    if (scripts["test:unit"]) commands.unit = "npm run test:unit";
    else if (scripts.test) commands.unit = "npm test";
    if (scripts["test:e2e"]) commands.functional = "npm run test:e2e";
    else if (scripts["test:functional"]) commands.functional = "npm run test:functional";
    else if (scripts["test:integration"]) commands.functional = "npm run test:integration";
    else if (scripts.test) commands.functional = "npm test";
    if (scripts.lint) commands.lint = "npm run lint";
    if (scripts["test:targeted"]) commands.targeted = "npm run test:targeted -- {targets}";
    else if (scripts["test:affected"]) commands.targeted = "npm run test:affected -- {targets}";
    if (scripts["test:smoke"]) commands.smoke = "npm run test:smoke";
    else if (scripts.smoke) commands.smoke = "npm run smoke";
    return commands;
  }
  if (stack === "python") {
    commands.unit = "pytest";
    commands.functional = "pytest";
    return commands;
  }
  if (stack === "go") {
    commands.build = "go build ./...";
    commands.unit = "go test ./...";
    commands.functional = "go test ./...";
    return commands;
  }
  if (stack === "rust") {
    commands.build = "cargo build";
    commands.unit = "cargo test";
    commands.functional = "cargo test";
    return commands;
  }
  if (stack === "java") {
    commands.build = "mvn -q package";
    commands.unit = "mvn -q test";
    commands.functional = "mvn -q test";
    return commands;
  }
  return commands;
}

function parseNodeVersion(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const match = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(raw);
  if (!match) return undefined;
  return `${match[1]}.${match[2] ?? "0"}.${match[3] ?? "0"}`;
}

function readTextIfExists(file: string): string | undefined {
  try {
    return existsSync(file) ? readFileSync(file, "utf8").trim() : undefined;
  } catch {
    return undefined;
  }
}

const LOCKFILES: Record<ProjectStack, string[]> = {
  node: ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb", "npm-shrinkwrap.json"],
  python: ["uv.lock", "poetry.lock", "requirements.txt", "Pipfile.lock", "pdm.lock"],
  go: ["go.sum"],
  rust: ["Cargo.lock"],
  java: ["gradle.lockfile", "pom.xml"],
  generic: [],
};

const TOOLCHAIN_FILES: Record<ProjectStack, string[]> = {
  node: [".nvmrc", ".node-version", ".tool-versions"],
  python: [".python-version", "pyproject.toml", ".tool-versions"],
  go: ["go.mod", "go.work"],
  rust: ["rust-toolchain.toml", "rust-toolchain", "Cargo.toml"],
  java: ["pom.xml", "build.gradle", "build.gradle.kts", "gradle.properties"],
  generic: [],
};

export function detectProject(codeDir: string): ProjectDetection {
  let stack: ProjectStack = "generic";
  if (existsSync(path.join(codeDir, "package.json"))) stack = "node";
  else if (
    existsSync(path.join(codeDir, "pyproject.toml")) ||
    existsSync(path.join(codeDir, "requirements.txt"))
  )
    stack = "python";
  else if (existsSync(path.join(codeDir, "go.mod"))) stack = "go";
  else if (existsSync(path.join(codeDir, "Cargo.toml"))) stack = "rust";
  else if (
    existsSync(path.join(codeDir, "pom.xml")) ||
    existsSync(path.join(codeDir, "build.gradle")) ||
    existsSync(path.join(codeDir, "build.gradle.kts"))
  )
    stack = "java";
  else if (existsSync(path.join(codeDir, "Makefile"))) {
    return {
      stack: "generic",
      commands: { unit: "make test", functional: "make test" },
      hasLockfile: false,
      lockfiles: [],
      toolchainFiles: [],
    };
  }

  const commands = stackCommands(stack, codeDir);
  let packageManager: ProjectDetection["packageManager"];
  let nodeVersion: string | undefined;
  if (stack === "node") {
    if (existsSync(path.join(codeDir, "pnpm-lock.yaml"))) packageManager = "pnpm";
    else if (existsSync(path.join(codeDir, "yarn.lock"))) packageManager = "yarn";
    else if (existsSync(path.join(codeDir, "bun.lock")) || existsSync(path.join(codeDir, "bun.lockb")))
      packageManager = "bun";
    else if (existsSync(path.join(codeDir, "package-lock.json"))) packageManager = "npm";
    const pkg = readJson<{ engines?: { node?: string } }>(
      path.join(codeDir, "package.json"),
      {},
    );
    nodeVersion =
      parseNodeVersion(pkg.engines?.node) ??
      parseNodeVersion(readTextIfExists(path.join(codeDir, ".nvmrc"))) ??
      parseNodeVersion(readTextIfExists(path.join(codeDir, ".node-version")));
  }
  if (stack === "python") {
    const pyproject = readTextIfExists(path.join(codeDir, "pyproject.toml")) ?? "";
    const requires = /requires-python\s*=\s*["'][^"']*?(\d+\.\d+)/.exec(pyproject);
    nodeVersion = undefined;
    if (requires) nodeVersion = requires[1];
  }
  const lockfiles = LOCKFILES[stack].filter((name) => existsSync(path.join(codeDir, name)));
  const toolchainFiles = TOOLCHAIN_FILES[stack].filter((name) =>
    existsSync(path.join(codeDir, name)),
  );
  const hasLockfile =
    stack === "node"
      ? lockfiles.some((name) => name.includes("lock") || name === "npm-shrinkwrap.json")
      : stack === "go"
        ? existsSync(path.join(codeDir, "go.mod")) && lockfiles.includes("go.sum")
        : lockfiles.length > 0;
  return {
    stack,
    ...(packageManager ? { packageManager } : {}),
    ...(nodeVersion ? { nodeVersion } : {}),
    commands,
    hasLockfile,
    lockfiles,
    toolchainFiles,
  };
}
