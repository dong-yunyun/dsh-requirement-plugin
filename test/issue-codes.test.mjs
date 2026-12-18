// OPT-02: issue-code registry, message templates, structured issues and generated docs.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ISSUE_CODES } from "../lib/issue-codes.js";
import { ISSUE_MESSAGES } from "../lib/issue-messages.js";
import { issue, pushIssue } from "../lib/issues.js";
import { formatValidation } from "../lib/validation.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOMAINS = new Set([
  "CLAR",
  "FEAS",
  "DSGN",
  "UI",
  "TEST",
  "DEV",
  "DEF",
  "EVID",
  "GIT",
  "CFG",
  "SEC",
  "STORE",
  "SMOKE",
  "REV",
  "BATCH",
  "ART",
  "POL",
  "ESC",
  "NFR",
  "CHG",
  "CONF",
  "GA",
  "GEN",
  "PROTO",
  "EXEC",
  "DES",
  "IMPL",
  "HOT",
  "ROLE",
  "BASE",
  "IGN",
]);

test("every issue code matches ERR-<DOMAIN>-NNN, its domain and has a message template", () => {
  const entries = Object.entries(ISSUE_CODES);
  assert.ok(entries.length > 20, "the registry must carry the migrated rule codes");
  for (const [code, def] of entries) {
    assert.match(code, /^ERR-[A-Z]+-\d{3}$/, `${code} must use the ERR- namespace`);
    assert.ok(DOMAINS.has(def.domain), `${code} has an unknown domain ${def.domain}`);
    assert.equal(code.split("-")[1], def.domain, `${code} prefix must match its domain`);
    assert.ok(["error", "warning"].includes(def.severity), `${code} severity`);
    assert.equal(typeof def.summary, "string");
    assert.ok(def.summary.length > 0, `${code} summary`);
    assert.ok(
      Object.hasOwn(ISSUE_MESSAGES, def.messageKey),
      `${code} messageKey ${def.messageKey} must exist in ISSUE_MESSAGES`,
    );
    assert.ok(ISSUE_MESSAGES[def.messageKey].length > 0);
  }
});

test("issue codes never occupy deliverable entity-ID namespaces", () => {
  for (const code of Object.keys(ISSUE_CODES)) {
    assert.ok(code.startsWith("ERR-"), `${code} must be prefixed with ERR-`);
    assert.doesNotMatch(code, /^(UI|CL|CR|TC|REQ|FP|TP|MOD|WB|DTC|SM|P1|P2|TR|TS|IM|NFR|ANG)-\d+/);
  }
});

test("issue() fills template placeholders and keeps missing params visible", () => {
  const filled = issue("ERR-CLAR-001", { label: "背景与目标" }, "clarification.md#§1");
  assert.equal(filled.code, "ERR-CLAR-001");
  assert.equal(filled.severity, "error");
  assert.equal(filled.message, "缺少章节：背景与目标");
  assert.equal(filled.location, "clarification.md#§1");
  assert.deepEqual(filled.params, { label: "背景与目标" });

  const missing = issue("ERR-CLAR-001");
  assert.equal(missing.message, "缺少章节：{label}");
  assert.equal(missing.location, undefined);

  const warning = issue("ERR-CLAR-041");
  assert.equal(warning.severity, "warning");
  assert.match(warning.message, /技术栈/);
});

test("pushIssue writes the plain compatibility arrays and the structured list together", () => {
  const out = { errors: [], warnings: [] };
  const error = pushIssue(out, "ERR-CLAR-001", { label: "功能需求" }, "loc");
  const warn = pushIssue(out, "ERR-CLAR-041");
  assert.equal(out.errors.length, 1);
  assert.deepEqual(out.errors, ["缺少章节：功能需求"]);
  assert.equal(out.errors[0].includes("[ERR-"), false, "compat errors stay plain text");
  assert.equal(out.warnings.length, 1);
  assert.deepEqual(out.issues, [error, warn]);
  assert.equal(out.issues[0].code, "ERR-CLAR-001");
  assert.equal(out.issues[1].severity, "warning");
});

test("formatValidation prefixes migrated issues with [CODE] and keeps legacy-only output unchanged", () => {
  const legacy = formatValidation({ errors: ["旧错误"], warnings: ["旧警告"] });
  assert.equal(legacy, "校验失败：\n- 旧错误\n警告：\n- 旧警告");

  const out = { errors: [], warnings: [], issues: [] };
  pushIssue(out, "ERR-CLAR-001", { label: "背景与目标" }, "clarification.md#§1");
  pushIssue(out, "ERR-CLAR-041");
  out.errors.push("未迁移的错误");
  const text = formatValidation(out);
  assert.match(text, /- \[ERR-CLAR-001\] 缺少章节：背景与目标（clarification\.md#§1）/);
  assert.match(text, /- \[ERR-CLAR-041\] /);
  assert.match(text, /- 未迁移的错误/);
});

test("docs/ISSUE-CODES.md is generated from the registry and --check detects drift", () => {
  const doc = path.join(ROOT, "docs", "ISSUE-CODES.md");
  assert.ok(existsSync(doc), "docs/ISSUE-CODES.md must exist");
  const content = readFileSync(doc, "utf8");
  for (const code of Object.keys(ISSUE_CODES)) {
    assert.ok(content.includes(`\`${code}\``), `docs/ISSUE-CODES.md misses ${code}`);
  }
  const result = spawnSync(process.execPath, [path.join(ROOT, "scripts", "gen-issue-docs.mjs"), "--check"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
