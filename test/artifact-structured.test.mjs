// TODO 19 (OPT-01): structured artifact block, rendering, deep semantic consistency and the
// req_artifact data/content entry points.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import {
  parseStructuredArtifact,
  serializeStructuredArtifact,
  stripStructuredBlocks,
  stripGeneratedMarkers,
  artifactSemanticHash,
  diffArtifactSemantics,
  parseArtifactMarkdown,
  loadArtifactModel,
  renderMarker,
} from "../lib/artifact-parse.js";
import { renderArtifact } from "../lib/artifact-render.js";
import { validateArtifact, validateClarification, validateP1, validateP2, validateTestPlan, validateDevReport, validateAgentsGuide, validateSimpleDesign } from "../lib/validation.js";
import { writeArtifact } from "../lib/store.js";
import { buildDesignRegistry } from "../lib/design-registry.js";
import { developmentState } from "./gate-fixtures.mjs";
import {
  agentsGuidePayload,
  clarificationPayload,
  designP1Payload,
  designP2Payload,
  devReportPayload,
  rendered,
  simpleDesignPayload,
  testPlanPayload,
  v2State,
} from "./structured-fixtures.mjs";

const strip = (markdown) => stripGeneratedMarkers(stripStructuredBlocks(markdown));

test("structured block parser: no block is legacy, malformed/duplicate/mismatched blocks are ERR-ART-001..005", () => {
  assert.deepEqual(parseStructuredArtifact("# plain", "clarification"), { present: false, issues: [] });
  const badJson = parseStructuredArtifact("```json req-artifact\n{not json}\n```", "clarification");
  assert.equal(badJson.issues[0].code, "ERR-ART-001");
  const two = parseStructuredArtifact(
    "```json req-artifact\n{\"schemaVersion\":1,\"kind\":\"clarification\",\"payload\":{}}\n```\n```json req-artifact\n{}\n```",
    "clarification",
  );
  assert.equal(two.issues[0].code, "ERR-ART-002");
  const wrongKind = parseStructuredArtifact(
    serializeStructuredArtifact("design-p1", designP1Payload()),
    "clarification",
  );
  assert.equal(wrongKind.issues[0].code, "ERR-ART-003");
  const wrongVersion = parseStructuredArtifact(
    "```json req-artifact\n{\"schemaVersion\":9,\"kind\":\"clarification\",\"payload\":{}}\n```",
    "clarification",
  );
  assert.ok(wrongVersion.issues.some((item) => item.code === "ERR-ART-004"));
  const missingField = parseStructuredArtifact(
    "```json req-artifact\n{\"schemaVersion\":1,\"kind\":\"clarification\",\"payload\":{\"requirements\":[]}}\n```",
    "clarification",
  );
  assert.equal(missingField.issues[0].code, "ERR-ART-005");
  assert.match(missingField.issues[0].message, /outOfScope|acceptanceSemantics/);
});

test("renderArtifact output passes legacy validators and parses back to an empty semantic diff", () => {
  const state = v2State();
  const clar = clarificationPayload();
  const clarMd = rendered("clarification", clar);
  assert.deepEqual(validateClarification(strip(clarMd), undefined, state).errors, []);
  assert.deepEqual(diffArtifactSemantics("clarification", parseArtifactMarkdown("clarification", strip(clarMd)), clar), []);

  const p1 = designP1Payload();
  const p1Md = rendered("design-p1", p1);
  assert.deepEqual(validateP1(strip(p1Md), strip(clarMd), state).errors, []);
  assert.deepEqual(diffArtifactSemantics("design-p1", parseArtifactMarkdown("design-p1", strip(p1Md)), p1), []);

  const p2 = designP2Payload();
  const p2Md = rendered("design-p2", p2);
  assert.deepEqual(validateP2(strip(p2Md), strip(p1Md), strip(clarMd), state).errors, []);
  assert.deepEqual(diffArtifactSemantics("design-p2", parseArtifactMarkdown("design-p2", strip(p2Md)), p2), []);

  const plan = testPlanPayload();
  const planMd = rendered("test-plan", plan);
  const planErrors = validateTestPlan(strip(planMd), strip(clarMd), strip(p1Md), strip(p2Md), undefined, "standard", state).errors;
  assert.deepEqual(planErrors, []);
  assert.deepEqual(diffArtifactSemantics("test-plan", parseArtifactMarkdown("test-plan", strip(planMd)), plan), []);

  const dev = devReportPayload();
  const devMd = rendered("dev-report", dev);
  assert.deepEqual(validateDevReport(strip(devMd)).errors, []);
  assert.deepEqual(diffArtifactSemantics("dev-report", parseArtifactMarkdown("dev-report", strip(devMd)), dev), []);

  const guide = agentsGuidePayload();
  const guideMd = rendered("agents-guide", guide);
  assert.deepEqual(validateAgentsGuide(strip(guideMd)).errors, []);
  assert.deepEqual(diffArtifactSemantics("agents-guide", parseArtifactMarkdown("agents-guide", strip(guideMd)), guide), []);

  const simple = simpleDesignPayload();
  const simpleMd = rendered("simple-design", simple);
  assert.deepEqual(validateSimpleDesign(strip(simpleMd), state).errors, []);
  assert.deepEqual(diffArtifactSemantics("simple-design", parseArtifactMarkdown("simple-design", strip(simpleMd)), simple), []);

  const feasibility = {
    verdict: "conditional",
    conditions: ["需先确认环境：完成标准：环境检查通过"],
    rationale: "现有实现为纯函数模块 src/core.js，复用现有导出方式，无阻塞性外部依赖与技术约束冲突。",
  };
  const feasMd = rendered("feasibility", feasibility);
  assert.deepEqual(validateArtifact("feasibility", feasMd, state).errors, []);
});

test("validateArtifact structured path passes with structured upstream artifacts on disk", () => {
  const controlDir = mkdtempSync(path.join(os.tmpdir(), "dsh-artifact-ctl-"));
  const codeDir = mkdtempSync(path.join(os.tmpdir(), "dsh-artifact-code-"));
  const id = "REQ-20260101-001";
  const state = v2State({ id, controlDir, codeDir, stage: "design_p2" });
  const clarMd = rendered("clarification", clarificationPayload());
  const p1Md = rendered("design-p1", designP1Payload());
  const p2Md = rendered("design-p2", designP2Payload());
  writeArtifact(controlDir, id, "clarification", clarMd);
  writeArtifact(controlDir, id, "design-p1", p1Md);
  writeArtifact(controlDir, id, "design-p2", p2Md);
  assert.deepEqual(validateArtifact("clarification", clarMd, state).errors, []);
  assert.deepEqual(validateArtifact("design-p1", p1Md, state).errors, []);
  assert.deepEqual(validateArtifact("design-p2", p2Md, state).errors, []);
  const planMd = rendered("test-plan", testPlanPayload());
  assert.deepEqual(validateArtifact("test-plan", planMd, state).errors, []);
  const guideMd = rendered("agents-guide", agentsGuidePayload());
  assert.deepEqual(validateArtifact("agents-guide", guideMd, state).errors, []);
});

test("semantic consistency compares full field values, not ID sets (acceptance/assertion/producer)", () => {
  const state = v2State({ stage: "clarifying" });
  const clar = clarificationPayload();
  const clarMd = rendered("clarification", clar);
  // Same IDs, different acceptance criterion in the Markdown table only.
  const tampered = clarMd.replace("输入5和3返回2；非数字抛 TypeError", "输入5和3返回3；非数字抛 TypeError");
  const clarRes = validateArtifact("clarification", tampered, state);
  assert.ok(clarRes.errors.some((item) => item.includes("ERR-ART-006") && item.includes("requirements[0].acceptance")));

  const p1Md = rendered("design-p1", designP1Payload());
  const plan = testPlanPayload();
  const planMd = rendered("test-plan", plan);
  const planTampered = planMd.replace("验收标准断言", "随便断言");
  const planState = v2State({ id: "REQ-20260101-001", controlDir: mkdtempSync(path.join(os.tmpdir(), "dsh-a-")), codeDir: mkdtempSync(path.join(os.tmpdir(), "dsh-c-")) });
  writeArtifact(planState.controlDir, planState.id, "clarification", rendered("clarification", clarificationPayload()));
  writeArtifact(planState.controlDir, planState.id, "design-p1", p1Md);
  writeArtifact(planState.controlDir, planState.id, "design-p2", rendered("design-p2", designP2Payload()));
  const planRes = validateArtifact("test-plan", planTampered, planState);
  assert.ok(planRes.errors.some((item) => item.includes("ERR-ART-006") && item.includes("designCoverage[0].assertion")));

  const p2 = designP2Payload({
    contracts: [
      {
        id: "IF-001",
        kind: "接口",
        name: "入口",
        producer: "subtract 返回",
        carrier: "返回值",
        consumer: "调用方",
      },
    ],
  });
  const p2Md = rendered("design-p2", p2);
  const p2Tampered = p2Md.replace("| IF-001 | 接口 | 入口 | IF-001 | subtract 返回 | 返回值 | 调用方 |", "| IF-001 | 接口 | 入口 | IF-001 | 别的生产端 | 返回值 | 调用方 |");
  assert.notEqual(p2Tampered, p2Md);
  const p2State = v2State({ id: "REQ-20260101-001", controlDir: mkdtempSync(path.join(os.tmpdir(), "dsh-a-")), codeDir: mkdtempSync(path.join(os.tmpdir(), "dsh-c-")) });
  writeArtifact(p2State.controlDir, p2State.id, "clarification", rendered("clarification", clarificationPayload()));
  writeArtifact(p2State.controlDir, p2State.id, "design-p1", p1Md);
  const p2Res = validateArtifact("design-p2", p2Tampered, p2State);
  assert.ok(p2Res.errors.some((item) => item.includes("ERR-ART-006") && item.includes("contracts[0].producer")));
});

test("generation marker tamper, artifactFormat and artifactLegacyWarning policy", () => {
  const state = v2State({ stage: "clarifying" });
  const clarMd = rendered("clarification", clarificationPayload());
  const hash = artifactSemanticHash("clarification", clarificationPayload());
  assert.ok(clarMd.includes(renderMarker(1, hash)));
  const tamperedMarker = clarMd.replace(hash, "0".repeat(64));
  const res = validateArtifact("clarification", tamperedMarker, state);
  assert.ok(res.errors.some((item) => item.includes("ERR-ART-009")));

  const legacyMd = strip(clarMd);
  const structuredState = v2State({ stage: "clarifying", config: { commands: {}, autoDetected: false, artifactFormat: "structured" } });
  assert.ok(validateArtifact("clarification", legacyMd, structuredState).errors.some((item) => item.includes("ERR-ART-008")));
  const warnState = v2State({ stage: "clarifying", config: { commands: {}, autoDetected: false, artifactFormat: "auto", artifactLegacyWarning: "warn" } });
  const warnRes = validateArtifact("clarification", legacyMd, warnState);
  assert.ok(warnRes.warnings.some((item) => item.includes("ERR-ART-010")));
  const errorState = v2State({ stage: "clarifying", config: { commands: {}, autoDetected: false, artifactFormat: "auto", artifactLegacyWarning: "error" } });
  assert.ok(validateArtifact("clarification", legacyMd, errorState).errors.some((item) => item.includes("ERR-ART-010")));
});

test("req_artifact data/content: data-only renders and passes; data+content compares full semantics; tampered data/content rejected", async () => {
  const fixture = developmentState({ mode: "simple", overrides: { workflowVersion: 2 } });
  const developer = { agent: "req-developer", sessionID: "ses_art_dev" };
  const payload = devReportPayload();
  const dataOnly = await service.artifactAction(fixture.state.controlDir, developer, {
    requirementId: fixture.state.id,
    kind: "dev-report",
    data: payload,
    dryRun: true,
  });
  assert.match(dataOnly, /structured（payload schemaVersion=1）/);
  const content = renderArtifact("dev-report", payload);
  const both = await service.artifactAction(fixture.state.controlDir, developer, {
    requirementId: fixture.state.id,
    kind: "dev-report",
    data: payload,
    content,
    dryRun: true,
  });
  assert.match(both, /校验通过/);
  const changed = { ...payload, changes: [{ path: "src/core.js", purpose: "不同的目的" }] };
  await assert.rejects(
    () =>
      service.artifactAction(fixture.state.controlDir, developer, {
        requirementId: fixture.state.id,
        kind: "dev-report",
        data: changed,
        content,
        dryRun: true,
      }),
    /ERR-ART-007/,
  );
  await assert.rejects(
    () =>
      service.artifactAction(fixture.state.controlDir, developer, {
        requirementId: fixture.state.id,
        kind: "dev-report",
        dryRun: true,
      }),
    /ERR-ART-007/,
  );
});

test("design registry prefers the structured payload when the block is present", () => {
  const clar = clarificationPayload();
  const md = rendered("clarification", clar);
  // Corrupt only the human Markdown table (block still carries REQ-001).
  const corruptedBody = strip(md).replace("| REQ-001 |", "| REQ-999 |");
  const fromStructured = buildDesignRegistry({
    mode: "standard",
    clarificationMarkdown: `${corruptedBody}\n\n${serializeStructuredArtifact("clarification", clar).trim()}`,
  });
  assert.deepEqual(fromStructured.errors, []);
  assert.ok(fromStructured.entries.some((entry) => entry.id === "REQ-001"));
  assert.equal(fromStructured.entries.some((entry) => entry.id === "REQ-999"), false);
});

test("loadArtifactModel reads the structured payload when present and falls back to legacy Markdown", () => {
  const clar = clarificationPayload();
  const md = rendered("clarification", clar);
  const loaded = loadArtifactModel("clarification", md);
  assert.equal(loaded.source, "structured");
  assert.deepEqual(loaded.parseIssues, []);
  assert.deepEqual(loaded.model.requirements, clar.requirements);
  const legacy = loadArtifactModel("clarification", strip(md));
  assert.equal(legacy.source, "markdown");
  assert.deepEqual(legacy.model.requirements, clar.requirements);
});
