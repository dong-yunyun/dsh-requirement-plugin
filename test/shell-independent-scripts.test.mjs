// TODO 93: generated scripts/autoDetect/templates stay shell-independent; hardcoded shell path warning.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { autoDetectCommands } from "../lib/service/create.js";
import { TEMPLATES } from "../lib/constants.js";
import {
  validateVerificationCommand,
  validateVerificationCommandIssues,
} from "../lib/config-check.js";

function tempDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(root, relative, content = "") {
  const full = path.join(root, relative);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
  return full;
}

const SHELL_ABSOLUTE = /powershell\.exe|pwsh\.exe|cmd\.exe|\/bin\/bash|\/usr\/bin\/bash/i;

test("autoDetectCommands outputs stay unchanged and never hardcode a shell executable path", () => {
  const cases = [
    [
      { "package.json": JSON.stringify({ scripts: { build: "b", test: "t", "test:smoke": "s" } }) },
      { build: "npm run build", unit: "npm test", functional: "npm test", smoke: "npm run test:smoke" },
    ],
    [{ "pyproject.toml": "[project]\n" }, { unit: "pytest", functional: "pytest" }],
    [{ "go.mod": "module x\n" }, { build: "go build ./...", unit: "go test ./...", functional: "go test ./..." }],
    [{ "Cargo.toml": "[package]\n" }, { build: "cargo build", unit: "cargo test", functional: "cargo test" }],
    [{ "pom.xml": "<project/>\n" }, { build: "mvn -q package", unit: "mvn -q test", functional: "mvn -q test" }],
    [{ Makefile: "test:\n" }, { unit: "make test", functional: "make test" }],
  ];
  for (const [files, expected] of cases) {
    const dir = tempDir("dsh-autodetect-");
    for (const [file, content] of Object.entries(files)) write(dir, file, content);
    const commands = autoDetectCommands(dir);
    assert.deepEqual(commands, expected);
    for (const command of Object.values(commands)) {
      assert.equal(SHELL_ABSOLUTE.test(command), false, `${command} must not hardcode a shell path`);
    }
  }
});

test("templates carry the shell-independent convention (Node entry or ComSpec/SHELL probe)", () => {
  for (const key of ["simple-design", "design-p2"]) {
    const template = TEMPLATES[key];
    assert.match(template, /ComSpec/, `${key} mentions ComSpec`);
    assert.match(template, /SHELL/, `${key} mentions SHELL`);
    assert.match(template, /Node|node/, `${key} mentions Node entry`);
    assert.match(template, /-Clean|--clean/, `${key} keeps a cache clean command`);
  }
  const agents = TEMPLATES["agents-guide"];
  assert.match(agents, /ComSpec/);
  assert.match(agents, /SHELL/);
  assert.match(agents, /Node/);
  const devReport = TEMPLATES["dev-report"];
  assert.match(devReport, /req_protocol|req_preflight/);
});

test("validateVerificationCommand warns ERR-EXEC-020 (non-blocking) on an absolute shell path", () => {
  const dir = tempDir("dsh-shell-warn-");
  const isWin = process.platform === "win32";
  const shellPath = write(dir, isWin ? "powershell.exe" : "bash", "");
  if (!isWin) {
    // no chmod needed for resolution (file existence only)
  }
  if (isWin) write(dir, "build/check.ps1", "Write-Host hi\n");
  else write(dir, "build/check.sh", "echo hi\n");
  const command = isWin
    ? `"${shellPath}" -File build/check.ps1`
    : `"${shellPath}" build/check.sh`;
  const issues = validateVerificationCommandIssues("build", command, dir);
  const warning = issues.find((item) => item.code === "ERR-EXEC-020");
  assert.ok(warning, JSON.stringify(issues.map((i) => [i.code, i.severity, i.message])));
  assert.equal(warning.severity, "warning");
  assert.match(warning.message, /硬编码|shell/);
  assert.deepEqual(validateVerificationCommand("build", command, dir), [], "warning must not block");
});
