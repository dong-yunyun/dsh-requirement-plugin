// TODO 65 (J1): structured ApplicabilityFacts, required/NA derivation and review checklist gating.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { CHECKLISTS } from "../lib/constants.js";
import {
  assertFactsBoundToCurrentArtifacts,
  checklistItemApplicability,
  deriveApplicabilityFacts,
} from "../lib/applicability-facts.js";
import { normalizeChecklist } from "../lib/service/review.js";
import { validateSimpleDesign } from "../lib/validation.js";
import { writeArtifact } from "../lib/store.js";
import { sha256 } from "../lib/util.js";
import { canAdvance } from "../lib/gates.js";
import { stripGeneratedMarkers, stripStructuredBlocks } from "../lib/artifact-parse.js";
import {
  rendered,
  simpleDesignPayload,
  v2State,
} from "./structured-fixtures.mjs";

const strip = (markdown) => stripGeneratedMarkers(stripStructuredBlocks(markdown));
const SIMPLE_ITEMS = CHECKLISTS["simple-design"];
const evidence = "design-simple.md#§1 已核对";

function simpleProject(payload = simpleDesignPayload(), overrides = {}) {
  const controlDir = mkdtempSync(path.join(os.tmpdir(), "dsh-facts-ctl-"));
  const codeDir = mkdtempSync(path.join(os.tmpdir(), "dsh-facts-code-"));
  mkdirSync(path.join(codeDir, "src"), { recursive: true });
  writeFileSync(path.join(codeDir, "src", "core.js"), "export function subtract(a, b) { return a - b; }\n", "utf8");
  const id = "REQ-20260101-001";
  const content = rendered("simple-design", payload);
  writeArtifact(controlDir, id, "simple-design", content);
  const state = v2State({
    id,
    controlDir,
    codeDir,
    mode: "simple",
    stage: "simple_review",
    status: "active",
    scope: { frozen: true, baselineRequirementIds: ["REQ-001"] },
    feasibility: { verdict: "feasible", conditions: [], confirmedByReviewer: false },
    ...overrides,
  });
  return { state, content, controlDir, codeDir, id };
}

function submitted(overrides = {}) {
  return SIMPLE_ITEMS.map((item) => ({
    id: item.id,
    result: "pass",
    evidence,
    ...(overrides[item.id] ?? {}),
  }));
}

test("facts are derived from structured artifacts: non-UI no-contract facts allow conditional NA", () => {
  const { state } = simpleProject();
  const facts = deriveApplicabilityFacts(state, { changedFiles: [] });
  assert.equal(facts.source, "structured");
  assert.equal(facts.uiRequirement.declared, "no");
  assert.equal(facts.uiRequirement.isUi, false);
  assert.equal(facts.uiRequirement.applicableKnown, true);
  assert.equal(facts.contracts.total, 0);
  assert.equal(facts.contracts.from, "none");
  assert.equal(facts.asyncLifecycle.known, true);
  assert.equal(facts.asyncLifecycle.declared, false);
  assert.deepEqual(facts.missingStructured, []);
  assert.equal(typeof facts.factsDigest, "string");

  for (const id of ["CL-15", "P1-12", "P2-12", "SM-12", "CR-15", "TS-18", "TS-21"]) {
    assert.equal(checklistItemApplicability(id, facts), "naAllowed", id);
  }
  for (const id of ["CL-01", "CR-01", "P1-01", "P1-04", "P2-05", "SM-04", "P1-06"]) {
    assert.equal(checklistItemApplicability(id, facts), "required", id);
  }
  // Deterministic: the same input yields the same digest.
  assert.equal(deriveApplicabilityFacts(state, { changedFiles: [] }).factsDigest, facts.factsDigest);
  // Digest is bound to the current artifact; a changed artifact invalidates it.
  assert.doesNotThrow(() => assertFactsBoundToCurrentArtifacts(facts, state, { "simple-design": state ? rendered("simple-design", simpleDesignPayload()) : "" }));
  assert.throws(
    () => assertFactsBoundToCurrentArtifacts(facts, state, { "simple-design": "changed" }),
    /ERR-REV-055/,
  );
});

test("facts change automatically: adding UI/contracts makes conditional items required again", () => {
  const uiPayload = simpleDesignPayload({
    isUiRequirement: true,
    ui: {
      wireframe: "flowchart LR\n  A[入口页] --> B[主区域]",
      elements: [
        { id: "UI-001", region: "主区域", requiredElements: "标题与结果区", states: "默认", path: "打开→操作", viewport: "1280x800" },
      ],
      layout: "- 区域位置与层级：顶栏/主区域；栅格 12 列；最小视口 1280x800；滚动策略：纵向；颜色 #2563eb；字体 14px；状态样式明确",
      stateMatrix: [{ state: "默认", trigger: "打开", appearance: "显示结果区", action: "操作", nextState: "完成" }],
      mapping: [{ id: "UI-001", area: "主区域", selector: ".result", file: "src/ui/app.css", field: "result", state: "默认" }],
      deliveryFiles: [{ path: "src/ui/app.css", responsibility: "界面样式", elements: "UI-001" }],
    },
  });
  const { state } = simpleProject(uiPayload);
  const facts = deriveApplicabilityFacts(state, { changedFiles: ["src/ui/app.css"] });
  assert.equal(facts.uiRequirement.declared, "yes");
  assert.equal(facts.uiRequirement.isUi, true);
  assert.equal(facts.uiRequirement.hasFrontendAssetChange, true);
  for (const id of ["CL-15", "P1-12", "P2-12", "SM-12", "CR-15", "TS-18"]) {
    assert.equal(checklistItemApplicability(id, facts), "required", id);
  }
});

test("structured facts missing fail closed for v2; legacy requirements are explicitly legacy-markdown", () => {
  const controlDir = mkdtempSync(path.join(os.tmpdir(), "dsh-facts-empty-"));
  const codeDir = mkdtempSync(path.join(os.tmpdir(), "dsh-facts-empty-code-"));
  const state = v2State({ id: "REQ-20260101-002", controlDir, codeDir, mode: "simple", stage: "simple_review" });
  const facts = deriveApplicabilityFacts(state, { changedFiles: [] });
  assert.ok(facts.missingStructured.length > 0);
  assert.throws(() => assertFactsBoundToCurrentArtifacts(facts, state), /ERR-REV-055/);
  assert.equal(checklistItemApplicability("SM-12", facts), "required");

  const legacy = { ...state, workflowVersion: 1 };
  const legacyFacts = deriveApplicabilityFacts(legacy, { changedFiles: [] });
  assert.equal(legacyFacts.source, "legacy-markdown");
  assert.deepEqual(legacyFacts.missingStructured, []);
  // Tampered digest fails closed.
  assert.throws(
    () => assertFactsBoundToCurrentArtifacts({ ...facts, factsDigest: "tampered" }, state),
    /ERR-REV-055/,
  );
});

test("normalizeChecklist: core NA rejected, conditional NA needs structured fact + reason + basis, evidence verified", () => {
  const { state } = simpleProject();
  const facts = deriveApplicabilityFacts(state, { changedFiles: [] });
  const ctx = { mode: "v2", facts };

  // A complete legal pass checklist goes through.
  const ok = normalizeChecklist(SIMPLE_ITEMS, submitted(), ctx);
  assert.equal(ok.length, SIMPLE_ITEMS.length);
  assert.equal(ok.find((item) => item.id === "SM-01").required, true);
  assert.equal(ok.find((item) => item.id === "SM-12").required, false, "conditional item not required when fact says N/A");

  // Core item NA -> ERR-REV-050.
  assert.throws(
    () =>
      normalizeChecklist(
        SIMPLE_ITEMS,
        submitted({ "SM-01": { result: "na", naReason: "本需求不涉及该检查内容", applicabilityBasis: "facts:uiRequirement=no" } }),
        ctx,
      ),
    /ERR-REV-050/,
  );
  // Conditional NA allowed by facts but fact requires it (NFR some) -> ERR-REV-056.
  assert.throws(
    () =>
      normalizeChecklist(
        SIMPLE_ITEMS,
        submitted({ "SM-04": { result: "na", naReason: "本需求不涉及非功能指标", applicabilityBasis: "facts:nfr.applicability=zero" } }),
        ctx,
      ),
    /ERR-REV-056/,
  );
  // Conditional NA with facts (non-UI) passes with reason + fact-citing basis.
  const na = normalizeChecklist(
    SIMPLE_ITEMS,
    submitted({
      "SM-12": {
        result: "na",
        naReason: "需求明确声明非界面类且无 UI 元素映射",
        applicabilityBasis: "facts:uiRequirement=no（结构化澄清声明）",
      },
    }),
    ctx,
  );
  const sm12 = na.find((item) => item.id === "SM-12");
  assert.equal(sm12.result, "na");
  assert.equal(sm12.required, false);
  assert.equal(sm12.naFactKey, "uiRequirement");
  assert.equal(sm12.factValue, "no");
  assert.equal(sm12.factsDigest, facts.factsDigest);

  // Missing reason/basis -> ERR-REV-051.
  assert.throws(
    () =>
      normalizeChecklist(
        SIMPLE_ITEMS,
        submitted({ "SM-12": { result: "na", naReason: "", applicabilityBasis: "" } }),
        ctx,
      ),
    /ERR-REV-051/,
  );
  // A basis that claims the opposite fact -> ERR-REV-057.
  assert.throws(
    () =>
      normalizeChecklist(
        SIMPLE_ITEMS,
        submitted({
          "SM-12": {
            result: "na",
            naReason: "需求声明为非界面类且无 UI 元素",
            applicabilityBasis: "facts:uiRequirement=yes",
          },
        }),
        ctx,
      ),
    /ERR-REV-057/,
  );
  // Evidence that is merely a placeholder word is rejected in v2.
  assert.throws(
    () =>
      normalizeChecklist(
        SIMPLE_ITEMS,
        submitted({ "SM-01": { evidence: "recommend" } }),
        ctx,
      ),
    /ERR-REV-053/,
  );
  // Legacy mode keeps the old error text for unverifiable evidence.
  assert.throws(
    () =>
      normalizeChecklist(
        SIMPLE_ITEMS,
        submitted({ "SM-01": { evidence: "recommend" } }),
        { mode: "legacy" },
      ),
    /缺少可核查证据/,
  );
});

test("reviewGate re-checks stored approvals: stale NA against current facts blocks advancement", () => {
  const { state, content, id } = simpleProject();
  const hash = sha256(content);
  const facts = deriveApplicabilityFacts(state, { changedFiles: [] });
  const checklist = submitted({
    "SM-12": {
      result: "na",
      naReason: "需求声明为非界面类且无 UI 元素",
      applicabilityBasis: "facts:uiRequirement=no",
    },
  }).map((item) => {
    if (item.id !== "SM-12") return { ...item, required: true };
    return {
      ...item,
      naReason: item.naReason,
      applicabilityBasis: item.applicabilityBasis,
      naFactKey: "uiRequirement",
      factValue: "no",
      factsDigest: facts.factsDigest,
      required: false,
    };
  });
  state.reviews = [
    {
      stage: "simple_review",
      round: 1,
      artifactKind: "simple-design",
      artifactHash: hash,
      requiredReviewers: ["req-quality-reviewer"],
      submissions: [
        {
          reviewer: "req-quality-reviewer",
          decision: "approved",
          summary: "ok",
          submittedAt: new Date().toISOString(),
          artifactHash: hash,
          feasibilityConfirmed: true,
          findingIds: [],
          checklist,
          factsDigest: facts.factsDigest,
        },
      ],
      findings: [],
      observations: [],
      status: "approved",
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];
  state.artifacts = {
    "simple-design": {
      kind: "simple-design",
      path: "",
      sha256: hash,
      submittedAt: new Date().toISOString(),
      submittedBy: "fixture",
      version: 1,
    },
  };
  // Baseline: the approved review is consistent with the current non-UI facts.
  const before = canAdvance(state);
  assert.equal(
    before.blockers.some((item) => item.includes("ERR-REV-05")),
    false,
    before.blockers.join(" | "),
  );
  // Replace one stored approved item with a required item that is not pass.
  state.reviews[0].submissions[0].checklist = checklist.map((item) =>
    item.id === "SM-01" ? { ...item, result: "na", required: true } : item,
  );
  const after = canAdvance(state);
  assert.ok(
    after.blockers.some((item) => item.includes("ERR-REV-052") || item.includes("ERR-REV-050")),
    after.blockers.join(" | "),
  );
  void id;
  void validateSimpleDesign;
  void strip;
});
