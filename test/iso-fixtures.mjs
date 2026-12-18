// Shared fixtures for the enforced test-design isolation / freeze / TC-evidence / review-guidance
// tests. Builds a requirement already at `test_design(design-isolation)` with a valid simple design.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequirementState, saveState, writeArtifact, writeGenerated } from "../lib/store.js";
import { artifactFile } from "../lib/store.js";
import { TEMPLATES } from "../lib/constants.js";
import { parseNfrRows } from "../lib/nfr-registry.js";
import { buildEnforcedPlan } from "./test-plan-builder.mjs";

export const ISO_ID = "REQ-20261218-001";
export const SECRET_CODE = "SECRET_CODE_MARKER_9f2a";
export const SECRET_REPORT = "SECRET_REPORT_MARKER_7c1d";
export const SECRET_DEVREPORT = "SECRET_DEVREPORT_MARKER_5b3e";
export const SECRET_GUIDE = "SECRET_GUIDE_MARKER_2d8f";
export const SECRET_EVIDENCE = "SECRET_EVIDENCE_MARKER_6a4c";

export function makeDir() {
  return mkdtempSync(path.join(os.tmpdir(), "dsh-iso-"));
}

export function seedIsolationRequirement(options = {}) {
  const dir = options.dir ?? makeDir();
  const codeDir = path.join(dir, "project");
  mkdirSync(codeDir, { recursive: true });
  mkdirSync(path.join(codeDir, "test"), { recursive: true });
  writeFileSync(path.join(codeDir, "index.js"), `// ${SECRET_CODE}\nexport const answer = 42;\n`, "utf8");
  writeFileSync(
    path.join(codeDir, "test", "sample.test.js"),
    'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { answer } from "../index.js";\n\ntest("TC-001 answer", () => {\n  assert.equal(answer, 42);\n});\n',
    "utf8",
  );
  const state = createRequirementState({
    controlDir: dir,
    codeDir,
    id: ISO_ID,
    title: "测试设计隔离样例",
    description: "验证 enforcement 的样例需求",
    type: "normal",
    proposer: "tester",
    branch: "req/iso",
    autoDrive: false,
  });
  state.mode = "simple";
  state.workflowVersion = 1;
  state.stage = "test_design";
  state.testDesignIsolation = "enforced";
  state.nfrApplicabilityMode = "legacy";
  state.testDesignPhase = "design-isolation";
  state.testDesignAssignmentId = undefined;
  const template = TEMPLATES["simple-design"];
  const written = writeArtifact(dir, ISO_ID, "simple-design", template);
  state.artifacts["simple-design"] = {
    kind: "simple-design",
    path: written.path,
    sha256: written.sha256,
    submittedAt: new Date().toISOString(),
    submittedBy: "req-designer-p2",
    version: 1,
  };
  // Decoy implementation-side artifacts that must never leak into the design basis.
  writeGenerated(dir, ISO_ID, "dev-report.md", `# 开发报告\n\n${SECRET_DEVREPORT}\n`);
  writeGenerated(dir, ISO_ID, "agents-guide.md", `# AGENTS.md\n\n${SECRET_GUIDE}\n`);
  writeGenerated(dir, ISO_ID, "test-report.md", `# 测试报告\n\n${SECRET_REPORT}\n`);
  writeFileSync(path.join(dir, ".requirements", ISO_ID, "evidence", "EV-001.log"), `${SECRET_EVIDENCE}\n`, "utf8");
  writeGenerated(dir, ISO_ID, "events.jsonl", `{"secret":"${SECRET_EVIDENCE}"}\n`);
  if (options.beforeSave) options.beforeSave(state);
  saveState(state);
  return { dir, codeDir, state, template };
}

export function nfrListForTemplate(template) {
  return parseNfrRows(template, "simple-design")
    .rows.filter((row) => row.applicable)
    .map((row) => ({
      id: row.nfrId,
      indicator: row.indicator,
      targetValue: row.targetValue,
      measureMethod: row.measureMethod,
      evidenceMode: "automated",
      priority: "observational",
    }));
}

/** Open the isolation assignment, read every basis page and return material digest+plan. */
export async function readBasisAndBuildPlan(project, lead, tester, runtime) {
  const service = await import("../lib/service/index.js");
  const opened = await service.testDesignAction(project.dir, lead, {
    requirementId: ISO_ID,
    action: "open_design_assignment",
    reason: "测试设计隔离",
    runtime,
  });
  const assignmentId = /ASG-\d{3}/.exec(opened)?.[0];
  let materialDigest = "";
  let fullMaterial = "";
  for (let part = 0; part < 64; part += 1) {
    const page = await service.testBasisInput(project.dir, tester, runtime, {
      requirementId: ISO_ID,
      part,
    });
    fullMaterial += page;
    if (part === 0) {
      materialDigest = /材料摘要 sha256=([0-9a-f]{64})/.exec(page)?.[1] ?? "";
    }
    const match = /第 (\d+)\/(\d+) 页/.exec(page);
    if (match && Number(match[1]) >= Number(match[2])) break;
  }
  const plan = buildEnforcedPlan({
    mode: "simple",
    simpleDesignMd: project.template,
    materialDigest,
    nfr: nfrListForTemplate(project.template),
  });
  return { assignmentId, materialDigest, fullMaterial, plan };
}

export { artifactFile };
