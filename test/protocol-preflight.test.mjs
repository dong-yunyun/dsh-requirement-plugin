// TODO 89: grammar-level preflight with full failure feedback, shared across dry-run/submit/tool/CLI.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  formatPreflightReport,
  preflight,
  preflightArtifact,
  preflightRulesDigest,
} from "../lib/protocol-preflight.js";
import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { developmentState } from "./gate-fixtures.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INVALID_SMOKE = [
  "SMOKE_HTTP_OK url=/ status=204 mime=text/html",
  "SMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=0",
  "SMOKE_ASSETS_OK count=2",
  "SMOKE_BROWSER_OK viewport=1440x900 interaction=x",
].join("\n");

const VALID_SMOKE = [
  "SMOKE_HTTP_OK url=/ status=200 mime=text/html",
  "SMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=10",
  "SMOKE_ASSETS_OK count=1",
].join("\n");

function codes(issues) {
  return issues.filter((item) => item.severity === "error").map((item) => item.code).sort();
}

function errorSet(issues) {
  return issues
    .filter((item) => item.severity === "error")
    .map((item) => `${item.code}|${item.rule}|${item.message}`)
    .sort();
}

function normalizedArtifactErrorSet(report) {
  return report.issues
    .filter((item) => item.severity === "error")
    .map((item) => `${item.code}|${item.rule}|${item.message}`)
    .sort();
}

test("smoke preflight reports every field/count/browser violation in one pass with location/expected/fixExample", () => {
  const report = preflight({ smokeLog: INVALID_SMOKE });
  assert.equal(report.ok, false);
  const found = new Set(report.issues.map((item) => item.code));
  for (const code of ["ERR-SMOKE-011", "ERR-SMOKE-017", "ERR-SMOKE-019", "ERR-SMOKE-020", "ERR-SMOKE-021"]) {
    assert.ok(found.has(code), `expected ${code}, got ${JSON.stringify([...found])}`);
  }
  for (const item of report.issues) {
    assert.equal(typeof item.protocol, "string");
    assert.equal(item.protocol, "smoke.log");
    assert.ok(item.location.startsWith("smoke.log:L"));
    assert.ok(item.expected.length > 0, `${item.code} has expected`);
    assert.ok(item.fixExample.length > 0, `${item.code} has fixExample`);
    assert.ok(item.fixExample.startsWith("SMOKE_"), `${item.code} fixExample is copyable`);
  }
  const text = formatPreflightReport(report);
  assert.match(text, /ERR-SMOKE-011/);
  assert.match(text, /rulesDigest：/);
  assert.match(text, /smoke\.log@1\.0/);

  const valid = preflight({ smokeLog: VALID_SMOKE });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.issues, []);
});

test("file-list preflight reports all invalid/ambiguous/placeholder paths with rawPath and fix examples", () => {
  const report = preflight({
    fileList: {
      cell: "src/ui/a.css, src/api/b.ts, c.ts, ../x.ts, /etc/foo.ts, C:\\x\\y.ts, src/...",
    },
  });
  assert.equal(report.ok, false);
  const found = report.issues.map((item) => item.code);
  assert.ok(found.includes("ERR-PROTO-020"), JSON.stringify(found));
  assert.ok(found.filter((code) => code === "ERR-DES-006").length >= 4, JSON.stringify(found));
  for (const item of report.issues) {
    assert.equal(item.protocol, "design.filelist");
    assert.ok(item.fixExample.length > 0);
    assert.ok(item.message.length > 0);
  }
  const ambiguous = report.issues.find((item) => item.code === "ERR-PROTO-020");
  assert.match(ambiguous.message, /c\.ts/);
  assert.match(ambiguous.fixExample, /src\/(ui|api)\/c\.ts/);
  const text = formatPreflightReport(report);
  assert.match(text, /rawPath=\/etc\/foo\.ts/);
  assert.match(text, /rawPath=\.\.\/x\.ts/);
});

test("command preflight reports multiple independent issues in one call (quote + missing tool + targets slot)", () => {
  const report = preflight({
    commands: {
      build: 'node --test "test/a.test.mjs',
      unit: "definitely-not-a-real-tool-xyz --version",
      functional: "node --test {targets}",
    },
  });
  assert.equal(report.ok, false);
  const found = report.issues.map((item) => item.code);
  assert.ok(found.includes("ERR-PROTO-030"), JSON.stringify(found));
  assert.ok(found.includes("ERR-EXEC-001"), JSON.stringify(found));
  const text = formatPreflightReport(report);
  assert.match(text, /引号不配对/);
  assert.match(text, /可执行工具不存在或不可解析/);
  assert.match(text, /原命令/);
  assert.match(text, /已尝试/);
  assert.match(text, /修复建议/);
  assert.match(text, /verify\.commands@1\.0/);
  assert.match(text, /\{targets\}/);
  for (const item of report.issues) {
    assert.ok(item.expected.length > 0, `${item.code} expected`);
    assert.ok(item.fixExample.length > 0, `${item.code} fixExample`);
  }
});

test("artifact preflight lists every missing section in one pass (no fail-fast) with expected/fixExample", () => {
  const content = "# 开发完成报告\n\n## 1. 变更文件\n\n- src/core.js\n";
  const report = preflight({ kind: "dev-report", content });
  assert.equal(report.ok, false);
  const missing = report.issues.filter((item) => item.code === "ERR-DEV-001");
  assert.ok(missing.length >= 3, `expected multiple missing sections, got ${missing.length}`);
  for (const item of missing) {
    assert.ok(item.expected.startsWith("## "), item.expected);
    assert.ok(item.fixExample.includes(item.expected), item.fixExample);
  }
});

test("req_artifact dryRun returns a full preflight report (not the first error) and real submit uses the same report", async () => {
  const fixture = developmentState({ overrides: { workflowVersion: 2 } });
  const developer = { agent: "req-developer", sessionID: "ses_preflight_dev" };
  const content = "# 开发完成报告\n\n## 1. 变更文件\n\n- src/core.js\n";
  const stateBefore = readFileSync(
    path.join(fixture.state.controlDir, ".requirements", fixture.state.id, "state.json"),
    "utf8",
  );
  const filesBefore = readdirSync(
    path.join(fixture.state.controlDir, ".requirements", fixture.state.id),
  ).sort();
  const dryRun = await service.artifactAction(fixture.state.controlDir, developer, {
    requirementId: fixture.state.id,
    kind: "dev-report",
    content,
    dryRun: true,
  });
  assert.match(dryRun, /^预检未通过（dry-run，未写入，共 \d+ 项）：/);
  assert.match(dryRun, /ERR-DEV-001/);
  assert.ok((dryRun.match(/ERR-DEV-001/g) ?? []).length >= 3);
  assert.match(dryRun, /rulesDigest：/);

  // dry-run has no side effects.
  const stateAfter = readFileSync(
    path.join(fixture.state.controlDir, ".requirements", fixture.state.id, "state.json"),
    "utf8",
  );
  assert.equal(stateAfter, stateBefore);
  assert.deepEqual(
    readdirSync(path.join(fixture.state.controlDir, ".requirements", fixture.state.id)).sort(),
    filesBefore,
  );

  let thrown;
  await assert.rejects(
    () =>
      service.artifactAction(fixture.state.controlDir, developer, {
        requirementId: fixture.state.id,
        kind: "dev-report",
        content,
      }),
    (error) => {
      thrown = error.message;
      return true;
    },
  );
  assert.match(thrown, /ERR-DEV-001/);
  const stateAfterReject = readFileSync(
    path.join(fixture.state.controlDir, ".requirements", fixture.state.id, "state.json"),
    "utf8",
  );
  assert.equal(stateAfterReject, stateBefore, "rejected submit must not write state");

  const serviceReportText = service.preflightAction(fixture.state.controlDir, {
    requirementId: fixture.state.id,
    kind: "dev-report",
    content,
  });
  assert.match(serviceReportText, /rulesDigest：/);
  for (const code of ["ERR-DEV-001", "ERR-DEV-002", "ERR-GEN-001"]) {
    // codes that occur in the preflight report must occur in both dry-run and submit messages
    if (serviceReportText.includes(`[${code}]`)) {
      assert.ok(dryRun.includes(`[${code}]`), `${code} appears in dry-run`);
      assert.ok(thrown.includes(`[${code}]`), `${code} appears in submit error`);
    }
  }
  const digest = preflightRulesDigest();
  assert.ok(dryRun.includes(digest));
  assert.ok(serviceReportText.includes(digest));
  const artifactReport = preflightArtifact(fixture.state, "dev-report", content);
  assert.equal(artifactReport.rulesDigest, digest);
});

test("protocol-check CLI shares the same implementation/rulesDigest and exit codes", async () => {
  const fixture = developmentState({ overrides: { workflowVersion: 2 } });
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-preflight-cli-"));
  const contentFile = path.join(dir, "dev-report.md");
  const content = "# 开发完成报告\n\n## 1. 变更文件\n\n- src/core.js\n";
  writeFileSync(contentFile, content, "utf8");
  const args = [
    path.join(ROOT, "scripts", "protocol-check.mjs"),
    "--kind",
    "dev-report",
    "--content",
    contentFile,
    "--requirement-id",
    fixture.state.id,
    "--control-dir",
    fixture.state.controlDir,
    "--format",
    "json",
  ];
  const run = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8" });
  assert.equal(run.status, 1, run.stderr || run.stdout);
  const json = JSON.parse(run.stdout);
  assert.equal(json.ok, false);
  assert.equal(json.rulesDigest, preflightRulesDigest());
  const serviceReport = preflightArtifact(fixture.state, "dev-report", content);
  assert.deepEqual(errorSet(json.issues), errorSet(serviceReport.issues));

  const smokeFile = path.join(dir, "smoke.log");
  writeFileSync(smokeFile, VALID_SMOKE, "utf8");
  const okRun = spawnSync(
    process.execPath,
    [path.join(ROOT, "scripts", "protocol-check.mjs"), "--smoke-log", smokeFile, "--format", "json"],
    { cwd: ROOT, encoding: "utf8" },
  );
  assert.equal(okRun.status, 0, okRun.stderr || okRun.stdout);
  assert.equal(JSON.parse(okRun.stdout).ok, true);

  const usage = spawnSync(process.execPath, [path.join(ROOT, "scripts", "protocol-check.mjs")], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(usage.status, 2);
});

test("req_preflight / preflight request validation: unknown protocol / no subject returns ERR-PROTO-004", () => {
  const empty = preflight({});
  assert.equal(empty.ok, false);
  assert.ok(empty.issues.some((item) => item.code === "ERR-PROTO-004"));
  const unknown = preflight({ protocol: "no.such", smokeLog: VALID_SMOKE });
  assert.equal(unknown.ok, false);
  assert.ok(unknown.issues.some((item) => item.code === "ERR-PROTO-004"));
  const lead = { agent: "req-lead", sessionID: "ses_preflight_lead" };
  const fixture = developmentState({ overrides: { workflowVersion: 2 } });
  const controlDir = fixture.state.controlDir;
  const statePath = path.join(controlDir, ".requirements", fixture.state.id, "state.json");
  const before = readFileSync(statePath, "utf8");
  const text = service.preflightAction(controlDir, { requirementId: fixture.state.id, smokeLog: INVALID_SMOKE });
  assert.match(text, /ERR-SMOKE-011/);
  assert.equal(readFileSync(statePath, "utf8"), before, "preflight must stay read-only");
  void lead;
});

test("req_config rejects invalid commands without writing state; all issues reported at once", async () => {
  const { state } = developmentState();
  const lead = { agent: "req-lead", sessionID: "ses_preflight_cfg_lead" };
  state.stage = "development";
  state.leadSessionID = lead.sessionID;
  saveState(state);
  const statePath = path.join(state.controlDir, ".requirements", state.id, "state.json");
  const before = readFileSync(statePath, "utf8");
  await assert.rejects(
    () =>
      service.configureCommands(state.controlDir, lead, {
        requirementId: state.id,
        commands: {
          build: 'node --test "test/a.test.mjs',
          unit: "definitely-not-a-real-tool-xyz --version",
          functional: "echo ok; rm -rf /",
        },
      }),
    (error) => {
      assert.match(error.message, /引号不配对/);
      assert.match(error.message, /可执行工具不存在或不可解析/);
      assert.match(error.message, /禁止的 shell 操作符/);
      return true;
    },
  );
  assert.equal(readFileSync(statePath, "utf8"), before, "invalid config must not mutate state");
});

test("req_dev_start reports missing required slots and all command issues in one error", async () => {
  const { state } = developmentState();
  state.branch = "";
  state.developmentStartedAt = undefined;
  delete state.baselineTriage;
  state.config.commands = {
    build: 'node --test "test/a.test.mjs',
    unit: "definitely-not-a-real-tool-xyz --version",
    functional: "",
  };
  saveState(state);
  const developer = { agent: "req-developer", sessionID: "ses_preflight_dev2" };
  await assert.rejects(
    () => service.startDevelopment(state.controlDir, developer, { requirementId: state.id }),
    (error) => {
      assert.match(error.message, /缺少必需验证命令槽位：functional/);
      assert.match(error.message, /引号不配对/);
      assert.match(error.message, /可执行工具不存在或不可解析/);
      return true;
    },
  );
});

test("preflight errors are stable (dedupe + deterministic order) and every issue carries the protocol fields", () => {
  const a = preflight({ smokeLog: INVALID_SMOKE });
  const b = preflight({ smokeLog: INVALID_SMOKE });
  assert.deepEqual(a.issues, b.issues);
  assert.equal(a.rulesDigest, b.rulesDigest);
  for (const item of a.issues) {
    for (const field of ["code", "severity", "protocol", "protocolVersion", "rule", "location", "message", "expected", "fixExample"]) {
      assert.ok(item[field] !== undefined && item[field] !== "", `${field} missing on ${item.code}`);
    }
  }
});
