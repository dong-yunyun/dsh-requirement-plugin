// TODO #5: the design's declared delivery file list must be reconciled with the code directory
// (and with the test-plan coverage via the shared design registry). A missing/empty declared file
// blocks development/code-review/test/GA gates unless a resolved human escalation explicitly
// accepts `file:<path>` (or the design is changed through the CR flow).
import test from "node:test";
import assert from "node:assert/strict";

import { TEMPLATES } from "../lib/constants.js";
import { canAdvance } from "../lib/gates.js";
import { reconciliationBlockers } from "../lib/reconcile.js";
import { validateSimpleDesign } from "../lib/validation.js";
import { developmentState, NON_UI_P2, NON_UI_SIMPLE_DESIGN } from "./gate-fixtures.mjs";

const UI_SIMPLE_DESIGN = TEMPLATES["simple-design"]
  .replace("界面类需求：否", "界面类需求：是")
  .replaceAll("src/example.js", "src/ui.js");

function acceptedEscalation(item) {
  const now = new Date().toISOString();
  return {
    id: "ESC-001",
    topic: `接受缺失项 ${item}`,
    context: "设计声明的交付文件确认不交付",
    options: ["接受", "不接受"],
    status: "resolved",
    decision: "接受该缺失项并继续",
    requirementAction: "continue",
    acceptedItems: [item],
    openedAt: now,
    resolvedAt: now,
  };
}

// --------------------------------------------------------- simple mode: missing file blocks

test("a design declaring layout.css blocks the development gate while the file is missing", () => {
  const design = NON_UI_SIMPLE_DESIGN.replaceAll("src/core.js", "layout.css");
  const { state } = developmentState({ mode: "simple", simpleDesign: design });
  const check = canAdvance(state);
  assert.equal(check.ok, false);
  assert.ok(
    check.blockers.some(
      (item) => item.includes("设计声明的必需交付文件在代码目录缺失：layout.css") && item.includes("file:layout.css"),
    ),
    `expected layout.css reconciliation blocker, got: ${check.blockers.join(" | ")}`,
  );
  const direct = reconciliationBlockers(state);
  assert.ok(direct.blockers.some((item) => item.includes("layout.css")));
});

test("the same missing file passes once a resolved escalation accepts file:<path>", () => {
  const design = NON_UI_SIMPLE_DESIGN.replaceAll("src/core.js", "src/helper.js");
  const { state } = developmentState({ mode: "simple", simpleDesign: design });
  state.escalations = [acceptedEscalation("file:src/helper.js")];
  const check = canAdvance(state);
  assert.equal(check.ok, true, `accepted missing file must pass: ${check.blockers.join(" | ")}`);
  const direct = reconciliationBlockers(state);
  assert.deepEqual(direct.blockers, []);
  assert.ok(direct.warnings.some((item) => item.includes("src/helper.js")));
});

test("an unrelated escalation does not accept the missing file", () => {
  const design = NON_UI_SIMPLE_DESIGN.replaceAll("src/core.js", "src/helper.js");
  const { state } = developmentState({ mode: "simple", simpleDesign: design });
  state.escalations = [acceptedEscalation("TC-002")];
  const check = canAdvance(state);
  assert.equal(check.ok, false);
  assert.ok(check.blockers.some((item) => item.includes("src/helper.js")));
});

test("a declared file that exists and is non-empty passes; an empty file blocks", () => {
  const design = NON_UI_SIMPLE_DESIGN.replaceAll("src/core.js", "src/helper.js");
  const exists = developmentState({
    mode: "simple",
    simpleDesign: design,
    featureFiles: { "src/helper.js": "export const ok = true;\n" },
  }).state;
  const checkExists = canAdvance(exists);
  assert.equal(checkExists.ok, true, `existing src/helper.js must pass: ${checkExists.blockers.join(" | ")}`);

  const empty = developmentState({
    mode: "simple",
    simpleDesign: design,
    featureFiles: { "src/helper.js": "" },
  }).state;
  const checkEmpty = canAdvance(empty);
  assert.equal(checkEmpty.ok, false);
  assert.ok(checkEmpty.blockers.some((item) => item.includes("src/helper.js") && item.includes("为空")));
});

// ------------------------------------------------------------- standard mode also reconciled

test("standard-mode design-p2 module paths are reconciled too", () => {
  const p2 = NON_UI_P2.replace("src/core.js", "layout.css");
  const { state } = developmentState({ mode: "standard", p2 });
  const blockers = reconciliationBlockers(state).blockers;
  assert.ok(blockers.some((item) => item.includes("layout.css")));
  const check = canAdvance(state);
  assert.ok(check.blockers.some((item) => item.includes("layout.css")));

  const exists = developmentState({
    mode: "standard",
    p2,
    featureFiles: { "layout.css": "body {}\n" },
  }).state;
  assert.ok(!reconciliationBlockers(exists).blockers.some((item) => item.includes("layout.css")));
});

// --------------------------------------------- UI mapping file + element/test coverage gates

test("a UI mapping file that is not delivered blocks the development gate", () => {
  const { state } = developmentState({
    mode: "simple",
    simpleDesign: UI_SIMPLE_DESIGN,
    featureFiles: {
      "public/index.html": "<div id=\"result\"></div>\n",
      "public/style.css": "body {}\n",
    },
    smoke: {
      log: [
        "SMOKE_HTTP_OK url=/ status=200 mime=text/html",
        "SMOKE_ASSET_OK url=/style.css status=200 mime=text/css bytes=20",
        "SMOKE_ASSETS_OK count=1",
        "SMOKE_BROWSER_OK viewport=1280x800 interaction=click button",
      ].join("\n"),
      exitCode: 0,
    },
  });
  const check = canAdvance(state);
  assert.equal(check.ok, false);
  assert.ok(
    check.blockers.some((item) => item.includes("src/ui.js")),
    `expected missing mapped file blocker, got: ${check.blockers.join(" | ")}`,
  );

  state.escalations = [acceptedEscalation("file:src/ui.js")];
  const accepted = canAdvance(state);
  assert.equal(accepted.ok, true, `accepted missing mapped file must pass: ${accepted.blockers.join(" | ")}`);
});

test("a UI element without mapping is rejected by the design validator", () => {
  const unmapped = UI_SIMPLE_DESIGN.replace("| UI-001 | 主区域/结果区 |", "| UI-009 | 主区域/结果区 |");
  assert.notEqual(unmapped, UI_SIMPLE_DESIGN, "fixture must contain the mapping row");
  const result = validateSimpleDesign(unmapped);
  assert.ok(
    result.errors.some((item) => item.includes("缺少界面元素清单中的元素") && item.includes("UI-001")),
    `expected missing mapping error, got: ${result.errors.join(" | ")}`,
  );
});
