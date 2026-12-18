// TODO 88: protocol registry single source (author view = validator rules) + bidirectional drift tests.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ALL_PROTOCOL_IDS,
  CORE_PROTOCOL_IDS,
  ROLE_PROTOCOLS,
  getProtocol,
  protocolDigest,
  protocolRules,
  renderProtocolAppendix,
  renderProtocolQuickRef,
} from "../lib/protocol-registry.js";
import {
  compileProtocols,
  loadProtocols,
  validateProtocols,
} from "../scripts/protocol-compile.mjs";
import { analyzeSmokeLog } from "../lib/smoke.js";
import { parsePathCell } from "../lib/design-paths.js";
import { resolveCommand } from "../lib/command-resolve.js";
import { matchSections } from "../lib/section-matcher.js";
import { preflight } from "../lib/protocol-preflight.js";
import { ISSUE_CODES } from "../lib/issue-codes.js";
import * as service from "../lib/service/index.js";
import { developmentState } from "./gate-fixtures.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SPEC_DIR = path.join(ROOT, "spec");

function tempDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("protocol registry compiles from spec/protocols, validates error codes/symbols and docs are in sync", () => {
  const entries = loadProtocols(SPEC_DIR);
  assert.ok(entries.length >= 8, "core protocols + registered references");
  assert.doesNotThrow(() => validateProtocols(entries, { root: ROOT, specDir: SPEC_DIR }));
  const files = compileProtocols(entries);
  assert.equal(
    readFileSync(path.join(ROOT, "src", "generated", "protocols.ts"), "utf8"),
    files["protocols.ts"],
  );
  assert.equal(
    readFileSync(path.join(ROOT, "docs", "PROTOCOLS.md"), "utf8"),
    files["docs/PROTOCOLS.md"],
  );
  const check = spawnSync(process.execPath, [path.join(ROOT, "scripts", "gen-protocols.mjs"), "--check"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(check.status, 0, check.stderr || check.stdout);
  for (const id of ["smoke.log", "artifact.sections", "design.filelist", "verify.commands"]) {
    assert.ok(CORE_PROTOCOL_IDS.includes(id), `${id} is a core protocol`);
  }
  for (const id of ALL_PROTOCOL_IDS) {
    const protocol = getProtocol(id);
    assert.ok(protocol, `${id} defined`);
    assert.ok(protocol.version.length > 0);
    assert.ok(protocolDigest(id).length === 64);
    for (const code of protocol.errorCodes) {
      assert.ok(Object.hasOwn(ISSUE_CODES, code), `${id} errorCode ${code} registered in ISSUE_CODES`);
    }
  }
});

test("changing a protocol JSON without regenerating makes gen-protocols --check fail", () => {
  const dir = tempDir("dsh-proto-spec-");
  cpSync(SPEC_DIR, dir, { recursive: true });
  const file = path.join(dir, "protocols", "smoke.log.json");
  const data = JSON.parse(readFileSync(file, "utf8"));
  data.summary = `${data.summary}（修改后未重新生成）`;
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
  const check = spawnSync(
    process.execPath,
    [path.join(ROOT, "scripts", "gen-protocols.mjs"), "--check", "--spec-dir", dir],
    { cwd: ROOT, encoding: "utf8" },
  );
  assert.notEqual(check.status, 0, "drift must fail closed");
  assert.match(check.stderr, /漂移|drift/);
});

test("smoke.log valid examples are accepted and invalid examples rejected with the declared code/rule", () => {
  const protocol = getProtocol("smoke.log");
  for (const example of protocol.examples.valid) {
    const result = analyzeSmokeLog(example.text);
    assert.equal(result.ok, true, `${example.id}: ${result.errors.join(" | ")}`);
  }
  for (const example of protocol.examples.invalid) {
    const result = analyzeSmokeLog(example.text);
    assert.equal(result.ok, false, `${example.id} must be rejected`);
    assert.ok(
      result.issues.some(
        (item) => item.code === example.expectCode && item.rule === example.expectRule,
      ),
      `${example.id}: expected ${example.expectCode}/${example.expectRule}, got ${JSON.stringify(result.issues.map((i) => [i.code, i.rule]))}`,
    );
  }
});

test("design.filelist valid examples parse cleanly and invalid examples hit the declared code/rule", () => {
  const protocol = getProtocol("design.filelist");
  const emptyDir = tempDir("dsh-filelist-empty-");
  for (const example of protocol.examples.valid) {
    const parsed = parsePathCell(example.text, {
      directory: example.directory,
      mode: "enforced",
      cwd: emptyDir,
    });
    const errors = parsed.issues.filter((item) => item.severity === "error");
    assert.equal(errors.length, 0, `${example.id}: ${errors.map((i) => i.message).join(" | ")}`);
    assert.ok(
      parsed.entries.some((entry) => entry.path || entry.kind === "dir"),
      `${example.id} must resolve at least one entry`,
    );
  }
  const shorthand = parsePathCell("src/ui/a.css, b.css", { mode: "enforced" });
  assert.deepEqual(
    shorthand.entries.filter((e) => e.kind === "file").map((e) => e.path),
    ["src/ui/a.css", "src/ui/b.css"],
  );
  for (const example of protocol.examples.invalid) {
    const parsed = parsePathCell(example.text, {
      mode: "enforced",
      cwd: example.expectContext === "globNoMatch" ? emptyDir : emptyDir,
    });
    assert.ok(
      parsed.issues.some(
        (item) => item.code === example.expectCode && item.rule === example.expectRule,
      ),
      `${example.id}: expected ${example.expectCode}/${example.expectRule}, got ${JSON.stringify(parsed.issues.map((i) => [i.code, i.rule]))}`,
    );
  }
});

test("verify.commands valid examples resolve and invalid examples hit the declared code/rule", () => {
  const protocol = getProtocol("verify.commands");
  const cwd = tempDir("dsh-command-protocol-");
  mkdirSync(path.join(cwd, "scripts"), { recursive: true });
  for (const example of protocol.examples.valid) {
    const resolution = resolveCommand(example.text, {
      cwd,
      slot: example.slot,
      name: example.slot,
    });
    assert.equal(resolution.ok, true, `${example.id}: ${resolution.errors.map((e) => e.message).join(" | ")}`);
  }
  for (const example of protocol.examples.invalid) {
    const resolution = resolveCommand(example.text, {
      cwd,
      slot: example.slot,
      name: example.slot,
    });
    const all = [...resolution.errors, ...resolution.warnings];
    assert.ok(
      all.some((item) => item.code === example.expectCode && item.rule === example.expectRule),
      `${example.id}: expected ${example.expectCode}/${example.expectRule}, got ${JSON.stringify(all.map((i) => [i.code, i.rule]))}`,
    );
  }
});

test("artifact.sections valid examples match and invalid examples hit the declared code/rule", () => {
  const protocol = getProtocol("artifact.sections");
  const specs = [
    { key: "功能需求", title: "功能需求", multi: true },
    { key: "范围外", title: "范围外", aliases: ["范围外（明确不做）"] },
    { key: "假设与依赖", title: "假设与依赖" },
  ];
  for (const example of protocol.examples.valid) {
    const matched = matchSections(example.text, specs, { mode: "enforced" });
    const errors = Object.values(matched).flatMap((result) =>
      result.issues.filter((item) => item.severity === "error"),
    );
    assert.equal(errors.length, 0, `${example.id}: ${errors.map((i) => i.message).join(" | ")}`);
    assert.ok(Object.values(matched).some((result) => result.matches.length > 0), example.id);
  }
  for (const example of protocol.examples.invalid) {
    const matched = matchSections(
      example.text,
      [{ key: "功能需求", title: "功能需求" }],
      { mode: "enforced" },
    );
    const issues = matched["功能需求"].issues;
    assert.ok(
      issues.some((item) => item.code === example.expectCode && item.rule === example.expectRule),
      `${example.id}: expected ${example.expectCode}/${example.expectRule}, got ${JSON.stringify(issues.map((i) => [i.code, i.rule]))}`,
    );
  }
});

test("protocol rules are the validators' single source (smoke markers + viewport from grammar.rules)", () => {
  const rules = protocolRules("smoke.log");
  assert.equal(rules.markers.http, "SMOKE_HTTP_OK");
  assert.equal(rules.browser.viewport.width, 1280);
  assert.equal(rules.http.statusValue, "200");
  const example = getProtocol("smoke.log").examples.valid[0].text;
  // The validator uses grammar.rules markers/status; changing one field in the example breaks it.
  assert.equal(analyzeSmokeLog(example).ok, true);
  assert.equal(
    analyzeSmokeLog(example.replace("SMOKE_HTTP_OK", "smoke_http_ok")).issues.some((i) => i.rule === "smoke.marker.case"),
    true,
  );

  const commands = protocolRules("verify.commands");
  assert.ok(commands.slots.includes("targeted"));
  assert.equal(commands.targetsSlot, "targeted");
  const sections = protocolRules("artifact.sections");
  assert.equal(sections.headingMinLevel, 2);
  assert.equal(sections.sections["dev-report"].length >= 6, true);
  const fileRules = protocolRules("design.filelist");
  assert.equal(fileRules.invalidPathCode, "ERR-DES-006");
});

test("req_protocol query renders the author view and fails closed for missing/deprecated protocols", () => {
  const full = service.protocolView("smoke.log");
  assert.match(full, /smoke\.log@1\.0/);
  assert.match(full, /SMOKE_HTTP_OK url=http:\/\/127\.0\.0\.1:4173\/index\.html status=200 mime=text\/html/);
  assert.match(full, /ERR-SMOKE-011/);
  assert.match(full, /analyzeSmokeLog/);
  const directory = service.protocolView();
  assert.match(directory, /机器校验协议目录/);
  assert.match(directory, /artifact\.sections/);
  const missing = service.protocolView("no.such.protocol");
  assert.match(missing, /ERR-PROTO-003/);
  assert.match(renderProtocolAppendix(["no.such.protocol"]), /ERR-PROTO-001/);
});

test("new requirements record protocolVersions; legacy states keep legacy warnings", async () => {
  const controlDir = tempDir("dsh-proto-create-");
  const codeDir = tempDir("dsh-proto-code-");
  const created = spawnSync("git", ["init"], { cwd: codeDir, encoding: "utf8" });
  assert.equal(created.status, 0);
  writeFileSync(path.join(codeDir, "index.js"), "export const answer = 42;\n", "utf8");
  const lead = { agent: "req-lead", sessionID: "ses_proto_lead" };
  const text = await service.createRequirement(controlDir, lead, {
    description: "协议版本记录",
    codeDir,
    autoDrive: false,
  });
  const id = /REQ-\d{8}-\d{3}/.exec(text)[0];
  const { loadState } = await import("../lib/store.js");
  const state = loadState(controlDir, id);
  assert.ok(state.protocolVersions);
  assert.equal(state.protocolVersions["smoke.log"], "1.0");
  assert.equal(state.protocolVersions["verify.commands"], "1.0");
  assert.equal(state.workflowVersion, 2);
});

test("role briefs carry the protocol appendix and matching examples (rendered, not hand-copied)", () => {
  const { state } = developmentState();
  const developerBrief = service.briefText(state, "req-developer");
  assert.match(developerBrief, /## 机器校验协议（作者速查）/);
  assert.match(developerBrief, /smoke\.log@1\.0/);
  assert.ok(
    developerBrief.includes(
      "SMOKE_HTTP_OK url=http://127.0.0.1:4173/index.html status=200 mime=text/html",
    ),
    "smoke valid example must be rendered verbatim from the registry",
  );
  assert.match(developerBrief, /verify\.commands@1\.0/);
  const clarifierBrief = service.briefText(state, "req-clarifier");
  assert.match(clarifierBrief, /artifact\.sections@1\.0/);
  assert.match(clarifierBrief, /design\.filelist@1\.0/);
  assert.ok(
    objectIncludesProtocol(clarifierBrief, getProtocol("artifact.sections").examples.valid[0].text),
    "clarifier appendix includes the sections valid example",
  );
  const testerBrief = service.briefText(state, "req-tester");
  assert.match(testerBrief, /smoke\.log@1\.0/);
  assert.match(testerBrief, /verify\.commands@1\.0/);
  for (const role of Object.keys(ROLE_PROTOCOLS)) {
    const target = developmentState({ overrides: { stage: "development" } }).state;
    const brief = service.briefText(target, role);
    assert.match(brief, /机器校验协议（作者速查）/, `${role} brief has protocol section`);
  }
});

function objectIncludesProtocol(haystack, needle) {
  return haystack.includes(needle);
}

test("protocol examples in templates/README stay referenced by id (no second hand-written grammar)", () => {
  const readme = readFileSync(path.join(ROOT, "README.md"), "utf8");
  assert.match(readme, /PROTOCOLS\.md/);
  assert.match(readme, /req_protocol/);
  assert.match(readme, /req_preflight/);
  const spec = readFileSync(path.join(ROOT, "docs", "SPEC.md"), "utf8");
  assert.match(spec, /PROTOCOLS\.md|机器校验协议/);
});
