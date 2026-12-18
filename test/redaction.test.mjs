// OPT-12 (TODO 30): unified secret redaction rules and display-surface integration.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  REDACT_MASK,
  RedactConfigError,
  configureRedaction,
  redactObject,
  redactSecrets,
  resetRedaction,
} from "../lib/redact.js";
import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { requirementFile } from "../lib/requirement-paths.js";
import { developmentState } from "./gate-fixtures.mjs";

process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;

const SAMPLES = {
  openai: "sk-" + "A".repeat(32),
  github: "ghp_" + "B".repeat(30),
  aws: "AKIA" + "C".repeat(16),
  slack: "xoxb-" + "D".repeat(24),
  bearer: "Bearer " + "E".repeat(30),
  jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123def456ghi",
  url: "postgres://admin:supersecret@db.example.com:5432/app",
  keyValue: "password: hunter2secret",
  adoSql: "Server=db;Database=app;User Id=sa;Password=SuperSecret123;",
  pem: "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----",
};

test("redactSecrets masks every supported secret shape and keeps harmless short tokens", () => {
  assert.equal(redactSecrets(`key ${SAMPLES.openai}`), "key sk-****");
  for (const [name, sample] of Object.entries(SAMPLES)) {
    const output = redactSecrets(sample);
    assert.ok(output.length > 0, name);
    // No complete secret material survives in any form.
    assert.ok(!output.includes(sample), `${name} leaked: ${output}`);
  }
  assert.match(redactSecrets(SAMPLES.github), /\[REDACTED\]/);
  assert.match(redactSecrets(SAMPLES.aws), /\[REDACTED\]/);
  assert.match(redactSecrets(SAMPLES.slack), /\[REDACTED\]/);
  assert.match(redactSecrets(SAMPLES.bearer), /Bearer \[REDACTED\]/);
  assert.match(redactSecrets(SAMPLES.jwt), /\[REDACTED JWT\]/);
  assert.match(redactSecrets(SAMPLES.url), /postgres:\/\/admin:\[REDACTED\]@/);
  assert.match(redactSecrets(SAMPLES.keyValue), /password: \[REDACTED\]$/);
  assert.match(redactSecrets(SAMPLES.adoSql), /Password=\[REDACTED\];/);
  assert.match(redactSecrets(SAMPLES.pem), /\[REDACTED PEM\]/);
  assert.equal(redactSecrets("-----BEGIN PRIVATE KEY-----"), "[REDACTED PEM]");
  // Short prefixes are documentation, not keys.
  assert.equal(redactSecrets("mention sk-abc prefix"), "mention sk-abc prefix");
  assert.equal(redactSecrets("password=abc"), "password=abc");
});

test("redaction is idempotent and redactObject walks nested structures", () => {
  for (const sample of Object.values(SAMPLES)) {
    const once = redactSecrets(sample);
    assert.equal(redactSecrets(once), once, `not idempotent for ${sample}`);
  }
  const nested = redactObject({
    a: SAMPLES.github,
    b: [SAMPLES.aws, { c: SAMPLES.bearer }],
    count: 2,
  });
  assert.equal(nested.a, "[REDACTED]");
  assert.equal(nested.b[0], "[REDACTED]");
  assert.equal(nested.b[1].c, "Bearer [REDACTED]");
  assert.equal(nested.count, 2);
});

test("custom redactPatterns work and invalid patterns are rejected with ERR-CFG-001", () => {
  try {
    assert.throws(
      () => configureRedaction({ patterns: ["("] }),
      (error) => error instanceof RedactConfigError && error.code === "ERR-CFG-001",
    );
    configureRedaction({ patterns: ["SECRET-\\d{4}"] });
    assert.equal(redactSecrets("x SECRET-1234 y"), "x [REDACTED] y");
    // Explicit options replace the configured patterns for that call.
    assert.equal(redactSecrets("x SECRET-1234 y", { patterns: [] }), "x SECRET-1234 y");
  } finally {
    resetRedaction();
  }
  assert.equal(redactSecrets("x SECRET-1234 y"), "x SECRET-1234 y");
});

test("docs export uses unified redaction (sk-**** kept) while the fact source keeps the original text", () => {
  const { state } = developmentState();
  const source = requirementFile(state.controlDir, state.id, "requirement.md");
  const secretText = `# 需求\n\nkey ${SAMPLES.openai}\ntoken ${SAMPLES.github}\n`;
  writeFileSync(source, secretText, "utf8");
  const exported = service.exportRequirementDocs(state);
  const copy = readFileSync(path.join(exported.target, "requirement.md"), "utf8");
  assert.ok(copy.includes("sk-****"), copy);
  assert.ok(!copy.includes(SAMPLES.openai));
  assert.ok(!copy.includes(SAMPLES.github));
  assert.equal(readFileSync(source, "utf8"), secretText, "fact source must stay raw");
  assert.equal(service.redactSecrets(SAMPLES.openai), "sk-****");
  assert.equal(REDACT_MASK, "[REDACTED]");
});

test("review material and status text redact secrets; fact sources stay raw", () => {
  const { state } = developmentState();
  state.stage = "clarification_review";
  const clarificationFile = requirementFile(state.controlDir, state.id, "clarification.md");
  const clarification = `# 澄清\n\n## 1. 背景与目标\n\nkey ${SAMPLES.openai} and ${SAMPLES.jwt}\n`;
  writeFileSync(clarificationFile, clarification, "utf8");
  writeFileSync(
    requirementFile(state.controlDir, state.id, "requirement.md"),
    `# 需求 ${SAMPLES.github}\n`,
    "utf8",
  );
  const material = service.buildReviewMaterial(state, "clarification_review", "req-quality-reviewer");
  assert.ok(!material.text.includes(SAMPLES.openai));
  assert.ok(!material.text.includes(SAMPLES.jwt));
  assert.ok(!material.text.includes(SAMPLES.github));
  assert.equal(readFileSync(clarificationFile, "utf8"), clarification);

  state.title = `标题含 ${SAMPLES.aws}`;
  const status = service.statusText(state);
  assert.ok(!status.includes(SAMPLES.aws));
  assert.ok(!service.briefText(state, "req-clarifier").includes(SAMPLES.aws));
});

test("evidence summary is redacted while the raw evidence log keeps the original output", async () => {
  const { state } = developmentState();
  state.config.commands = {
    unit: `node -e "console.log('${SAMPLES.github}')"`,
  };
  saveState(state);
  const developer = { agent: "req-developer", sessionID: "ses_redact_dev" };
  await service.verify(state.controlDir, developer, { requirementId: state.id, names: ["unit"] });
  const current = loadState(state.controlDir, state.id);
  const evidence = current.evidence.at(-1);
  assert.equal(evidence.kind, "unit");
  assert.ok(!evidence.summary.includes(SAMPLES.github), evidence.summary);
  assert.ok(evidence.summary.includes("[REDACTED]"));
  const rawLog = readFileSync(evidence.logPath, "utf8");
  assert.ok(rawLog.includes(SAMPLES.github), "raw fact-source log must keep original text");
});
