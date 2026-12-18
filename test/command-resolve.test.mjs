// TODO 93: command resolution aliases/wrappers/candidates/unified feedback (no execution).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { parseCommandLine, splitCommandLine } from "../lib/command-grammar.js";
import { resolveCommand } from "../lib/command-resolve.js";
import {
  validateVerificationCommand,
  validateVerificationCommandIssues,
  validateVerificationCommandsIssues,
} from "../lib/config-check.js";

function tempDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(root, relative, content = "") {
  const full = path.join(root, relative);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
  return full;
}

function fakeTool(dir, name, content = "@exit /b 0\n") {
  if (process.platform === "win32") {
    writeFileSync(path.join(dir, `${name}.cmd`), content, "utf8");
    return path.join(dir, `${name}.cmd`);
  }
  const file = path.join(dir, name);
  writeFileSync(file, `#!/bin/sh\n${content}\n`, "utf8");
  import("node:fs").then(() => {});
  return file;
}

test("win32 alias resolution: powershell -> pwsh.exe preferred, .ps1 target existence checked", () => {
  const bin = tempDir("dsh-resolve-bin-");
  const cwd = tempDir("dsh-resolve-cwd-");
  writeFile(bin, "pwsh.exe", "");
  writeFile(cwd, "build/check.ps1", "Write-Host hi\n");
  const env = {
    PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
    PATHEXT: ".COM;.EXE;.BAT;.CMD",
    ComSpec: process.env.ComSpec ?? "cmd.exe",
  };
  const resolved = resolveCommand("powershell -File build/check.ps1", {
    cwd,
    platform: "win32",
    env,
    slot: "build",
  });
  assert.equal(resolved.ok, true, resolved.errors.map((e) => e.message).join(" | "));
  assert.ok(resolved.head);
  assert.equal(resolved.head.aliasOf, "pwsh");
  assert.match(resolved.head.resolvedPath, /pwsh\.exe$/);
  assert.equal(resolved.head.resolution, "alias");
  assert.equal(resolved.head.wrapperChain[0].name, "powershell -File");
  assert.equal(resolved.head.wrapperChain[0].targetExists, true);

  const missing = resolveCommand("powershell -File build/missing.ps1", {
    cwd,
    platform: "win32",
    env,
    slot: "build",
  });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some((item) => item.code === "ERR-EXEC-003"));
});

test("posix alias: python resolves python3 and records aliasOf; python -m pytest is best-effort", () => {
  const bin = tempDir("dsh-resolve-posix-");
  const cwd = tempDir("dsh-resolve-cwd2-");
  writeFile(bin, "python3", "");
  const env = { PATH: bin, HOME: tempDir("dsh-home-") };
  const resolved = resolveCommand("python -m pytest", { cwd, platform: "linux", env, slot: "unit" });
  assert.equal(resolved.ok, true, resolved.errors.map((e) => e.message).join(" | "));
  assert.equal(resolved.head.aliasOf, "python3");
  assert.equal(resolved.head.resolution, "alias");
  assert.equal(resolved.head.wrapperChain[0].name, "python -m");
  assert.equal(resolved.head.wrapperChain[0].target, "pytest");
});

test("python3 script existence: existing script ok, missing script ERR-EXEC-003 with sample", () => {
  const bin = tempDir("dsh-resolve-py-");
  const cwd = tempDir("dsh-resolve-pycwd-");
  if (process.platform === "win32") writeFile(bin, "python.exe", "");
  else writeFile(bin, "python3", "");
  writeFile(cwd, "script.py", "print('ok')\n");
  const env = { PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`, HOME: cwd };
  const platform = process.platform;
  const commandName = process.platform === "win32" ? "python" : "python3";
  const ok = resolveCommand(`${commandName} script.py`, { cwd, platform, env, slot: "unit" });
  assert.equal(ok.ok, true, ok.errors.map((e) => e.message).join(" | "));
  const missing = resolveCommand(`${commandName} missing.py`, { cwd, platform, env, slot: "unit" });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some((item) => item.code === "ERR-EXEC-003"));
  assert.match(missing.errors[0].message, /missing\.py/);
  assert.match(missing.errors[0].message, /fix|示例|修复/);
});

test("wrapper body resolution: package runners only resolve the wrapper body; npm run checks package.json scripts", () => {
  const bin = tempDir("dsh-resolve-wrap-");
  const cwd = tempDir("dsh-resolve-wrapcwd-");
  const npmPath = fakeTool(bin, "npm", "exit 0");
  assert.ok(npmPath);
  const env = { PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`, HOME: cwd, ComSpec: process.env.ComSpec };
  writeFile(cwd, "package.json", JSON.stringify({ scripts: { build: "node -e 0", test: "node -e 0" } }));
  const build = resolveCommand("npm run build", { cwd, platform: process.platform, env, slot: "build" });
  assert.equal(build.ok, true, build.errors.map((e) => e.message).join(" | "));
  assert.equal(build.head.resolution, "wrapper");
  assert.equal(build.head.wrapperChain[0].name, "npm run");
  assert.equal(build.head.wrapperChain[0].targetExists, true);
  const test = resolveCommand("npm test", { cwd, platform: process.platform, env, slot: "unit" });
  assert.equal(test.ok, true, test.errors.map((e) => e.message).join(" | "));

  const missingScript = resolveCommand("npm run missing", { cwd, platform: process.platform, env, slot: "build" });
  assert.equal(missingScript.ok, false);
  const issue = missingScript.errors.find((item) => item.code === "ERR-EXEC-004");
  assert.ok(issue, missingScript.errors.map((e) => e.code).join(","));
  assert.match(issue.message, /build/);
  assert.match(issue.message, /test/);

  // npx only needs the wrapper body; target package is not statically asserted.
  fakeTool(bin, "npx", "exit 0");
  const npx = resolveCommand("npx vitest run", { cwd, platform: process.platform, env, slot: "unit" });
  assert.equal(npx.ok, true, npx.errors.map((e) => e.message).join(" | "));
  assert.equal(npx.head.wrapperChain[0].targetExists, undefined);

  // uv run / poetry run only resolve the wrapper body (virtualenv tools not asserted).
  fakeTool(bin, "uv", "exit 0");
  const uv = resolveCommand("uv run pytest", { cwd, platform: process.platform, env, slot: "unit" });
  assert.equal(uv.ok, true, uv.errors.map((e) => e.message).join(" | "));
  assert.equal(uv.head.wrapperChain[0].targetExists, undefined);
});

test("wrapper body missing -> ERR-EXEC-002; cmd on posix -> ERR-EXEC-005", () => {
  const cwd = tempDir("dsh-resolve-missing-");
  const emptyBin = tempDir("dsh-resolve-emptybin-");
  const env = { PATH: emptyBin, HOME: cwd, ComSpec: "cmd.exe" };
  const pnpm = resolveCommand("pnpm exec vitest run", { cwd, platform: "linux", env, slot: "unit" });
  assert.equal(pnpm.ok, false);
  assert.ok(pnpm.errors.some((item) => item.code === "ERR-EXEC-002"), pnpm.errors.map((e) => e.code).join(","));
  const cmd = resolveCommand("cmd /c ver", { cwd, platform: "linux", env, slot: "build" });
  assert.equal(cmd.ok, false);
  assert.ok(cmd.errors.some((item) => item.code === "ERR-EXEC-005"));
});

test("quoted path with spaces, environment prefix and PowerShell & prefix parse/resolve", () => {
  const cwd = tempDir("dsh-resolve-space-");
  const bin = tempDir("dsh-resolve spaces-");
  const nodeExe = path.join(bin, process.platform === "win32" ? "node.exe" : "node");
  writeFileSync(nodeExe, "", "utf8");
  writeFile(cwd, "scripts/check.mjs", "console.log(1)\n");
  const env = { PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`, HOME: cwd, ComSpec: process.env.ComSpec };
  const platform = process.platform;
  const quoted = `"${nodeExe}" scripts/check.mjs`;
  const resolved = resolveCommand(quoted, { cwd, platform, env, slot: "build" });
  assert.equal(resolved.ok, true, resolved.errors.map((e) => e.message).join(" | "));
  assert.equal(resolved.head.resolution, "absolute");
  const envPrefix = `NODE_ENV=test "${nodeExe}" scripts/check.mjs`;
  assert.equal(resolveCommand(envPrefix, { cwd, platform, env, slot: "build" }).ok, true);
  const amp = `& "${nodeExe}" scripts/check.mjs`;
  assert.equal(resolveCommand(amp, { cwd, platform, env, slot: "build" }).ok, true);

  const tools = resolveCommand("definitely-not-a-tool-xyz --version", {
    cwd,
    platform: "win32",
    env: { ...env, PATH: "C:\\Users\\alice\\bin" },
    slot: "unit",
  });
  assert.equal(tools.ok, false);
  const message = tools.errors.map((e) => e.message).join("\n");
  assert.match(message, /可执行工具不存在或不可解析/);
  assert.match(message, /原命令：definitely-not-a-tool-xyz --version/);
  assert.match(message, /已尝试（共 \d+ 项/);
  assert.match(message, /可能原因/);
  assert.match(message, /修复建议/);
  assert.match(message, /verify\.commands@1\.0/);
  assert.match(message, /req_protocol\("verify\.commands"\)/);
  assert.equal(message.includes("alice"), false, "user home directory is redacted");
  assert.match(message, /<user>/);
});

test("injection/quote/targets rules mirror protocol examples and never execute anything", () => {
  for (const [command, rule] of [
    ["npm test; rm -rf /", "commands.injection"],
    ["node x | tee log", "commands.injection"],
    ["node x > out.txt", "commands.injection"],
    ["$(which node) x.js", "commands.injection"],
    ["node --test \"test/a.test.mjs", "commands.quote"],
    ["PYTHONPATH=src", "commands.head.missing"],
    ["npx", "commands.wrapper.target"],
  ]) {
    const parsed = parseCommandLine(command, { name: "unit", slot: "unit" });
    assert.equal(parsed.ok, false, command);
    assert.ok(
      parsed.issues.some((item) => item.code === "ERR-PROTO-030" && item.rule === rule),
      `${command}: ${JSON.stringify(parsed.issues.map((i) => [i.code, i.rule]))}`,
    );
  }
  const targetsWrongSlot = parseCommandLine("node test.mjs {targets}", { name: "unit", slot: "unit" });
  assert.ok(targetsWrongSlot.issues.some((i) => i.rule === "commands.targets.slot"));
  const targetsQuoted = parseCommandLine('node test.mjs "{targets}"', { name: "targeted", slot: "targeted" });
  assert.ok(targetsQuoted.issues.some((i) => i.rule === "commands.targets.quote"));
  const tokens = splitCommandLine('node --test "test/a b.test.mjs"');
  assert.ok(tokens.tokens.some((token) => token.value === "test/a b.test.mjs" && token.quoted));
  // control chars
  assert.ok(parseCommandLine("echo ok\nrm -rf /", { name: "build" }).issues.some((i) => i.rule === "commands.control"));
});

test("validateVerificationCommand* keeps legacy keywords/codes and reports all independent issues", () => {
  const cwd = tempDir("dsh-cfg-");
  assert.equal(validateVerificationCommandIssues("nope", "echo hi", cwd)[0].code, "ERR-CFG-001");
  const empty = validateVerificationCommandIssues("build", "  ", cwd);
  assert.equal(empty[0].code, "ERR-CFG-002");
  assert.equal(empty[0].message, "验证命令「build」为空，无法解析执行。");
  assert.equal(validateVerificationCommandIssues("build", "echo hi", cwd).length, 0);
  assert.ok(
    validateVerificationCommand("build", "echo ok\necho extra", cwd).some((message) => message.includes("换行")),
  );
  assert.ok(
    validateVerificationCommand("build", 'echo "unterminated', cwd).some((message) => message.includes("引号不配对")),
  );
  assert.ok(validateVerificationCommand("build", "$(x)", cwd).length > 0);
  const multiple = validateVerificationCommandsIssues(
    { build: 'node --test "a', unit: "missing-tool-xyz", functional: "echo ok; rm -rf /" },
    cwd,
  );
  const codes = multiple.filter((i) => i.severity === "error").map((i) => i.code);
  assert.ok(codes.includes("ERR-PROTO-030"));
  assert.ok(codes.includes("ERR-EXEC-001"));
  assert.ok(codes.filter((code) => code === "ERR-PROTO-030").length >= 2, "quote + injection both reported");
});
