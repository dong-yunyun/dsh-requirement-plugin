// TODO #3: UI/front-end deliveries need real-entry smoke evidence (HTTP page + every referenced
// static asset + headless browser render/interaction, or a human-accepted smoke:browser waiver).
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

import { TEMPLATES } from "../lib/constants.js";
import { canAdvance } from "../lib/gates.js";
import { analyzeSmokeLog, SMOKE_BROWSER_ACCEPT_ITEM, smokeEvidenceBlockers } from "../lib/smoke.js";
import { autoDetectCommands } from "../lib/service/create.js";
import * as service from "../lib/service/index.js";
import { loadState, saveState } from "../lib/store.js";
import { makeDir } from "./gate-fixtures.mjs";
import { developmentState } from "./gate-fixtures.mjs";
import { mkdirSync, writeFileSync } from "node:fs";

process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;

const UI_SIMPLE_DESIGN = TEMPLATES["simple-design"]
  .replace("界面类需求：否", "界面类需求：是")
  .replaceAll("src/example.js", "src/ui.js");

const UI_FEATURE_FILES = {
  "src/ui.js": "export function render() {}\n",
  "public/index.html":
    "<!doctype html><html><head><link rel=\"stylesheet\" href=\"/style.css\"></head><body><div id=\"result\"></div><script src=\"/app.js\"></script></body></html>\n",
  "public/style.css": "body { margin: 0; }\n",
  "public/app.js": "document.getElementById('result').textContent = 'ok';\n",
};

const VALID_BROWSER_LOG = [
  "SMOKE_HTTP_OK url=/ status=200 mime=text/html",
  "SMOKE_ASSET_OK url=/style.css status=200 mime=text/css bytes=120",
  "SMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=340",
  "SMOKE_ASSETS_OK count=2",
  "SMOKE_BROWSER_OK viewport=1280x800 interaction=click 查询按钮",
].join("\n");

const NO_BROWSER_LOG = VALID_BROWSER_LOG.split("\n").slice(0, 4).join("\n");

function uiDevelopment(options = {}) {
  return developmentState({
    mode: "simple",
    simpleDesign: UI_SIMPLE_DESIGN,
    featureFiles: UI_FEATURE_FILES,
    ...options,
  }).state;
}

function acceptedBrowserEscalation() {
  const now = new Date().toISOString();
  return {
    id: "ESC-001",
    topic: "环境无浏览器，接受真实渲染风险",
    context: "CI 无头浏览器不可用",
    options: ["接受", "不接受"],
    status: "resolved",
    decision: "接受无浏览器环境，前两层冒烟已执行",
    requirementAction: "continue",
    acceptedItems: [SMOKE_BROWSER_ACCEPT_ITEM],
    openedAt: now,
    resolvedAt: now,
  };
}

function hasBlocker(check, needle) {
  return check.blockers.some((item) => item.includes(needle));
}

// ------------------------------------------------------------------- command slot / auto-detect

test("req_config gained the smoke slot and autoDetectCommands detects test:smoke and smoke scripts", () => {
  const withBoth = makeDir("dsh-req-smoke-pkg-");
  writeFileSync(
    path.join(withBoth, "package.json"),
    JSON.stringify({ scripts: { "test:smoke": "node smoke.mjs", smoke: "node other.mjs" } }),
    "utf8",
  );
  assert.equal(autoDetectCommands(withBoth).smoke, "npm run test:smoke");

  const withSmoke = makeDir("dsh-req-smoke-pkg-");
  writeFileSync(
    path.join(withSmoke, "package.json"),
    JSON.stringify({ scripts: { smoke: "node smoke.mjs" } }),
    "utf8",
  );
  assert.equal(autoDetectCommands(withSmoke).smoke, "npm run smoke");

  const withoutSmoke = makeDir("dsh-req-smoke-pkg-");
  writeFileSync(
    path.join(withoutSmoke, "package.json"),
    JSON.stringify({ scripts: { test: "node --test" } }),
    "utf8",
  );
  assert.equal(autoDetectCommands(withoutSmoke).smoke, undefined);
});

// ---------------------------------------------------------------------------- log protocol

test("analyzeSmokeLog accepts the full protocol and rejects missing HTTP/assets/browser details", () => {
  const valid = analyzeSmokeLog(VALID_BROWSER_LOG);
  assert.equal(valid.ok, true, valid.errors.join(" | "));
  assert.equal(valid.hasBrowser, true);

  const noHttp = analyzeSmokeLog(VALID_BROWSER_LOG.replace(/^SMOKE_HTTP_OK.*\n/m, ""));
  assert.equal(noHttp.ok, false);
  assert.ok(noHttp.errors.some((item) => item.includes("SMOKE_HTTP_OK")));

  const noAssetDetail = analyzeSmokeLog(
    VALID_BROWSER_LOG.replace(/^SMOKE_ASSET_OK.*\n/gm, "SMOKE_ASSETS_OK count=0").replace(
      "SMOKE_ASSETS_OK count=2\n",
      "",
    ),
  );
  assert.equal(noAssetDetail.ok, false);
  assert.ok(noAssetDetail.errors.some((item) => item.includes("SMOKE_ASSET_OK")));

  const noSummary = analyzeSmokeLog(VALID_BROWSER_LOG.replace(/^SMOKE_ASSETS_OK.*\n/m, ""));
  assert.equal(noSummary.ok, false);
  assert.ok(noSummary.errors.some((item) => item.includes("SMOKE_ASSETS_OK")));

  const countMismatch = analyzeSmokeLog(VALID_BROWSER_LOG.replace("count=2", "count=3"));
  assert.equal(countMismatch.ok, false);
  assert.ok(countMismatch.errors.some((item) => item.includes("不一致")));

  const emptyAsset = analyzeSmokeLog(VALID_BROWSER_LOG.replace("bytes=120", "bytes=0"));
  assert.equal(emptyAsset.ok, false);
  assert.ok(emptyAsset.errors.some((item) => item.includes("bytes")));

  const wrongStatus = analyzeSmokeLog(VALID_BROWSER_LOG.replace("status=200 mime=text/css", "status=404 mime=text/css"));
  assert.ok(wrongStatus.errors.some((item) => item.includes("不是 200")));

  const badBrowser = analyzeSmokeLog(
    VALID_BROWSER_LOG.replace(
      "SMOKE_BROWSER_OK viewport=1280x800 interaction=click 查询按钮",
      "SMOKE_BROWSER_OK viewport=800x600",
    ),
  );
  assert.equal(badBrowser.hasBrowser, false);
  assert.ok(badBrowser.errors.some((item) => item.includes("1280x800")));
  assert.ok(badBrowser.errors.some((item) => item.includes("interaction")));

  const noBrowser = analyzeSmokeLog(NO_BROWSER_LOG);
  assert.equal(noBrowser.ok, true);
  assert.equal(noBrowser.hasBrowser, false);
});

// -------------------------------------------------------------------- development gate

test("UI development gate blocks without smoke evidence, exit!=0, or missing asset assertions", () => {
  const missing = uiDevelopment();
  const checkMissing = canAdvance(missing);
  assert.equal(checkMissing.ok, false);
  assert.ok(
    checkMissing.blockers.some((item) => item.includes("缺少 smoke 证据")),
    `expected missing smoke blocker, got: ${checkMissing.blockers.join(" | ")}`,
  );

  const failed = uiDevelopment({
    smoke: { log: VALID_BROWSER_LOG, exitCode: 1 },
  });
  const checkFailed = canAdvance(failed);
  assert.equal(checkFailed.ok, false);
  assert.ok(checkFailed.blockers.some((item) => item.includes("退出码为 1")));

  const badLog = uiDevelopment({
    smoke: { log: NO_BROWSER_LOG.replace(/^SMOKE_ASSET_OK.*\n/gm, ""), exitCode: 0 },
  });
  const checkBadLog = canAdvance(badLog);
  assert.equal(checkBadLog.ok, false);
  assert.ok(checkBadLog.blockers.some((item) => item.includes("SMOKE_ASSET_OK")));
  assert.ok(checkBadLog.blockers.some((item) => item.includes("smoke:browser")));
});

test("UI development gate passes with browser evidence, or with no-browser log plus human acceptance", () => {
  const withBrowser = uiDevelopment({ smoke: { log: VALID_BROWSER_LOG, exitCode: 0 } });
  const checkBrowser = canAdvance(withBrowser);
  assert.equal(checkBrowser.ok, true, `expected browser smoke to pass, got: ${checkBrowser.blockers.join(" | ")}`);

  const noBrowser = uiDevelopment({ smoke: { log: NO_BROWSER_LOG, exitCode: 0 } });
  const checkNoBrowser = canAdvance(noBrowser);
  assert.equal(checkNoBrowser.ok, false);
  assert.ok(checkNoBrowser.blockers.some((item) => item.includes("smoke:browser")));
  assert.ok(noBrowser.evidence.some((item) => item.kind === "smoke"));

  noBrowser.escalations = [acceptedBrowserEscalation()];
  const checkAccepted = canAdvance(noBrowser);
  assert.equal(checkAccepted.ok, true, `accepted smoke:browser must pass, got: ${checkAccepted.blockers.join(" | ")}`);

  // A resolved escalation that does NOT list smoke:browser accepts nothing.
  const unrelated = uiDevelopment({ smoke: { log: NO_BROWSER_LOG, exitCode: 0 } });
  unrelated.escalations = [
    { ...acceptedBrowserEscalation(), acceptedItems: ["TC-002", "人工走查"] },
  ];
  const checkUnrelated = canAdvance(unrelated);
  assert.equal(checkUnrelated.ok, false);
  assert.ok(checkUnrelated.blockers.some((item) => item.includes("smoke:browser")));
});

test("smoke evidence must match the current code fingerprint and be non-baseline", () => {
  const stale = uiDevelopment({
    smoke: { log: VALID_BROWSER_LOG, exitCode: 0, fingerprint: "stale-fingerprint" },
  });
  const checkStale = canAdvance(stale);
  assert.equal(checkStale.ok, false);
  assert.ok(checkStale.blockers.some((item) => item.includes("不是针对当前代码指纹")));

  // Baseline smoke evidence never counts.
  const baseline = developmentState({
    mode: "simple",
    simpleDesign: UI_SIMPLE_DESIGN,
    featureFiles: UI_FEATURE_FILES,
  });
  baseline.state.evidence = baseline.state.evidence.filter((item) => item.kind !== "smoke");
  baseline.addEvidence({
    id: "EV-004",
    kind: "smoke",
    log: VALID_BROWSER_LOG,
    exitCode: 0,
    baseline: true,
  });
  const checkBaseline = canAdvance(baseline.state);
  assert.equal(checkBaseline.ok, false);
  assert.ok(checkBaseline.blockers.some((item) => item.includes("缺少 smoke 证据")));
});

test("non-UI backend delivery is not forced to run smoke", () => {
  const state = developmentState().state;
  assert.deepEqual(smokeEvidenceBlockers(state), []);
  const check = canAdvance(state);
  assert.equal(check.ok, true, `non-UI development gate should pass without smoke: ${check.blockers.join(" | ")}`);
});

// ---------------------------------------------------------------- req_verify names=["smoke"]

test("req_verify(names=[\"smoke\"]) records a kind=smoke evidence with the current fingerprint", async () => {
  const state = uiDevelopment();
  const developer = { agent: "req-developer", sessionID: "ses_smoke_dev" };
  state.config.commands.smoke = `node -e "console.log('SMOKE_HTTP_OK url=/ status=200 mime=text/html');console.log('SMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=10');console.log('SMOKE_ASSETS_OK count=1');console.log('SMOKE_BROWSER_OK viewport=1280x800 interaction=click button');"`;
  saveState(state);
  const text = await service.verify(state.controlDir, developer, {
    requirementId: state.id,
    names: ["smoke"],
  });
  assert.match(text, /smoke/);
  const saved = loadState(state.controlDir, state.id);
  const smoke = saved.evidence.filter((item) => item.kind === "smoke").at(-1);
  assert.ok(smoke, "smoke evidence must be recorded");
  assert.equal(smoke.exitCode, 0);
  assert.match(smoke.logPath, /smoke\.log$/);
  const check = canAdvance(saved);
  assert.equal(check.ok, true, `fresh smoke evidence should pass the gate: ${check.blockers.join(" | ")}`);
});

test("smoke gate applies at testing/code-review/GA stages as well (helper returns blockers there)", () => {
  for (const stage of ["code_review", "test_code_review", "testing", "ga_analysis"]) {
    const state = uiDevelopment();
    state.stage = stage;
    const blockers = smokeEvidenceBlockers(state);
    assert.ok(
      blockers.some((item) => item.includes("smoke")),
      `${stage} must require smoke evidence, got: ${blockers.join(" | ")}`,
    );
  }
});
