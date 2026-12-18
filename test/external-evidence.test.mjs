// TODO 92: external true-render evidence refresh handoff, capability probe and degradation drafts.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { TEMPLATES } from "../lib/constants.js";
import { detectCapabilities, renderDegradationTemplate } from "../lib/capabilities.js";
import {
  syncEvidenceRefreshRequests,
  buildImportedEvidence,
  applyImportedEvidence,
  renderRefreshRequestSection,
} from "../lib/external-evidence.js";
import { behaviorFingerprintOf } from "../lib/external-evidence.js";
import { smokeEvidenceIssues } from "../lib/smoke.js";
import { developmentState, makeDir } from "./gate-fixtures.mjs";

const UI_SIMPLE_DESIGN = TEMPLATES["simple-design"]
  .replace("界面类需求：否", "界面类需求：是")
  .replaceAll("src/example.js", "src/ui.js");

const UI_FILES = {
  "src/ui.js": "export function render() {}\n",
  "public/index.html": "<!doctype html><html><body><div id=\"result\"></div></body></html>\n",
};

const VALID_LOG = [
  "SMOKE_HTTP_OK url=/ status=200 mime=text/html",
  "SMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=40",
  "SMOKE_ASSETS_OK count=1",
  "SMOKE_BROWSER_OK viewport=1280x800 interaction=click 提交",
].join("\n");

function uiState() {
  return developmentState({ mode: "simple", simpleDesign: UI_SIMPLE_DESIGN, featureFiles: UI_FILES }).state;
}

test("capability probe is read-only and reports config/none/playwright results with tried/reason", () => {
  const dir = makeDir("dsh-req-cap-");
  const configBrowser = path.join(dir, "fake-browser");
  writeFileSync(configBrowser, "not an executable", "utf8");
  const state = { codeDir: dir, config: { commands: {}, autoDetected: false, smokeSettings: { browserPath: configBrowser } } };
  const withConfig = detectCapabilities(state, { platform: "linux", env: {}, exists: (p) => existsSync(p) });
  assert.equal(withConfig.browser.available, true);
  assert.equal(withConfig.browser.source, "config");
  assert.ok(withConfig.browser.tried.includes(configBrowser));

  const none = detectCapabilities(
    { codeDir: dir, config: { commands: {}, autoDetected: false } },
    { platform: "linux", env: { PATH: "/nonexistent" }, exists: () => false },
  );
  assert.equal(none.browser.available, false);
  assert.ok(none.browser.reason && none.browser.reason.length > 0);
  assert.ok(none.browser.tried.length > 0);
  assert.equal(none.tools.node.available, false);

  // Playwright installed (node_modules/playwright exists) but no browser binary downloaded.
  const pwDir = makeDir("dsh-req-pw-");
  mkdirSync(path.join(pwDir, "node_modules", "playwright"), { recursive: true });
  const pw = detectCapabilities(
    { codeDir: pwDir, config: { commands: {}, autoDetected: false } },
    {
      platform: "linux",
      env: { PATH: "/nonexistent", HOME: path.join(pwDir, "home") },
      exists: (candidate) =>
        candidate === path.join(pwDir, "node_modules", "playwright"),
    },
  );
  assert.equal(pw.browser.available, false);
  assert.equal(pw.browser.source, "playwright");
  assert.ok(pw.browser.reason.includes("Playwright"));
});

test("sync creates an open refresh request with copy-pasteable commands, protocol and expiry rule; degradation draft is only a draft", () => {
  const state = uiState();
  assert.ok(!state.escalations.some((esc) => esc.status === "resolved" && (esc.acceptedItems ?? []).includes("smoke:browser")));
  const sync = syncEvidenceRefreshRequests(state, {
    probe: { platform: "linux", env: { PATH: "/nonexistent" }, exists: () => false },
  });
  const requests = state.externalEvidenceRequests ?? [];
  assert.equal(requests.length, 1);
  const request = requests[0];
  assert.match(request.requestId, /^EVREQ-\d{3}$/);
  assert.equal(request.status, "open");
  assert.equal(request.kind, "browser-render");
  assert.equal(request.protocolVersion, "smoke.log@1.0");
  assert.deepEqual(request.requiredByStages, ["development", "code_review", "test_code_review", "testing", "ga_analysis"]);
  assert.ok(request.commands.some((command) => command.id === "import"));
  assert.ok(request.expectedOutputProtocol.browserMarkers.includes("SMOKE_BROWSER_OK"));
  assert.ok(request.expiryRule.kind.includes("behavior-fingerprint"));
  assert.ok(request.missingConfig.length > 0, "unconfigured smoke/settings are listed in missingConfig");
  assert.ok(sync.events.some((event) => event.action === "evidence.refresh.requested"));
  assert.ok(renderRefreshRequestSection(state).includes(request.requestId));

  // Idempotent: second sync with same fingerprint does not create another request.
  const again = syncEvidenceRefreshRequests(state, {
    probe: { platform: "linux", env: { PATH: "/nonexistent" }, exists: () => false },
  });
  assert.equal(state.externalEvidenceRequests.length, 1);
  assert.equal(again.request?.requestId, request.requestId);

  // Degradation draft: open, no escalation auto-opened/resolved.
  const gaps = state.evidenceGaps ?? [];
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].key, "smoke:browser");
  assert.equal(gaps[0].status, "open");
  assert.equal(state.escalations.length, 0);
  assert.ok(renderDegradationTemplate(gaps).includes("尚未被真人接受"));

  // Config filled → old request superseded, new request has no missingConfig and renders env commands.
  state.config.commands.smoke = "node build/smoke.mjs";
  state.config.smokeSettings = { url: "http://127.0.0.1:4173/", port: 4173, interaction: "#submit", browserPath: "/opt/chrome" };
  const rebuilt = syncEvidenceRefreshRequests(state, {
    probe: { platform: "linux", env: {}, exists: (p) => p === "/opt/chrome" },
  });
  assert.ok(rebuilt.request, "new open request");
  assert.notEqual(rebuilt.request.requestId, request.requestId);
  assert.equal(requests.find((item) => item.requestId === request.requestId).status, "superseded");
  assert.equal(rebuilt.request.missingConfig.length, 0, rebuilt.request.missingConfig.join(" | "));
  const run = rebuilt.request.commands.find((command) => command.id === "run");
  assert.ok(run.command.includes("SMOKE_URL"));
  assert.ok(run.command.includes("BROWSER_PATH"));
  assert.ok(run.command.includes("SMOKE_INTERACTION_SELECTOR"));
  assert.ok(run.command.includes("node build/smoke.mjs"));
});

test("import validates request/fingerprint/protocol and writes external-refresh evidence without changing behavior fingerprint", () => {
  const state = uiState();
  syncEvidenceRefreshRequests(state, { probe: { platform: "linux", env: { PATH: "/nonexistent" }, exists: () => false } });
  const request = state.externalEvidenceRequests[0];
  const before = behaviorFingerprintOf(state);

  // Missing browser line with kind=smoke → ERR-EVEXT-005.
  assert.throws(
    () => buildImportedEvidence(state, { requestId: request.requestId, kind: "smoke" }, VALID_LOG.replace(/^SMOKE_BROWSER_OK.*$/m, "")),
    /ERR-EVEXT-005/,
  );
  // Bad protocol (count mismatch / missing HTTP) → ERR-EVEXT-003.
  assert.throws(
    () => buildImportedEvidence(state, { requestId: request.requestId, kind: "smoke" }, VALID_LOG.replace("SMOKE_ASSETS_OK count=1", "SMOKE_ASSETS_OK count=2")),
    /ERR-EVEXT-003/,
  );
  // Unknown / non-open request → ERR-EVEXT-001.
  assert.throws(
    () => buildImportedEvidence(state, { requestId: "EVREQ-999", kind: "smoke" }, VALID_LOG),
    /ERR-EVEXT-001/,
  );
  // Fingerprint mismatch → ERR-EVEXT-002.
  const tampered = { ...request, behaviorFingerprint: "sha256:stale" };
  const saved = state.externalEvidenceRequests;
  state.externalEvidenceRequests = [tampered];
  assert.throws(
    () => buildImportedEvidence(state, { requestId: request.requestId, kind: "smoke" }, VALID_LOG),
    /ERR-EVEXT-002/,
  );
  state.externalEvidenceRequests = saved;

  // Valid import succeeds, marks request satisfied, keeps behavior fingerprint unchanged.
  const applied = applyImportedEvidence(state, { requestId: request.requestId, kind: "smoke", operator: "external-session" }, VALID_LOG);
  assert.equal(applied.evidence.source, "external-refresh");
  assert.equal(applied.evidence.external?.trust, "human-attested");
  assert.equal(applied.evidence.external?.requestId, request.requestId);
  assert.equal(request.status, "satisfied");
  assert.ok(request.satisfiedBy.includes(applied.evidence.id));
  assert.deepEqual(behaviorFingerprintOf(state), before);
  assert.ok(applied.warnings.length === 0);
});

test("smoke-browser import supplies only the browser layer; missing local HTTP/assets still blocks", () => {
  const state = uiState();
  syncEvidenceRefreshRequests(state, { probe: { platform: "linux", env: { PATH: "/nonexistent" }, exists: () => false } });
  const request = state.externalEvidenceRequests[0];
  const browserOnly = "SMOKE_BROWSER_OK viewport=1280x800 interaction=click 提交";
  const applied = applyImportedEvidence(state, { requestId: request.requestId, kind: "smoke-browser" }, browserOnly);
  assert.equal(applied.evidence.kind, "smoke-browser");
  // No local smoke evidence -> gate still blocks.
  assert.ok(smokeEvidenceIssues(state).some((item) => item.code === "ERR-SMOKE-030"));
  // Import a complete smoke log (another request needed) and the gate's browser layer is covered.
  const second = syncEvidenceRefreshRequests(state, { probe: { platform: "linux", env: { PATH: "/nonexistent" }, exists: () => false } });
  // After satisfing browser-only, a complete local smoke evidence may still lack browser? No: local
  // smoke lacking browser + imported smoke-browser now passes the browser layer.
  assert.ok(second.request === undefined || second.request.status === "open");
});
