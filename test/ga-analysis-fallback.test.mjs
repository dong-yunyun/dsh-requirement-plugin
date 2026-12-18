// TODO 68 (J5/J11): GA analysis fallback evidence, empty-submission basis, GA document status.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import * as service from "../lib/service/index.js";
import { canAdvance } from "../lib/gates.js";
import { loadState, saveState } from "../lib/store.js";
import { developmentState } from "./gate-fixtures.mjs";
import { v2State } from "./structured-fixtures.mjs";

const lead = { agent: "req-lead", sessionID: "ses_ga_lead" };
const analyst = { agent: "req-improvement-analyst", sessionID: "ses_ga_analyst" };

function freshImprovementsDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-ga-imp-"));
  process.env.REQ_IMPROVEMENTS_DIR = dir;
  return dir;
}

function gaFixture() {
  const fixture = developmentState({
    mode: "simple",
    overrides: { ...v2State(), workflowVersion: 2, stage: "ga_analysis" },
  });
  return fixture.state;
}

async function readAllPages(controlDir, theAnalyst, id) {
  for (let part = 0; part < 64; part += 1) {
    const page = await service.reviewInput(controlDir, theAnalyst, { requirementId: id, part });
    const match = /第 (\d+)\/(\d+) 页/.exec(page);
    if (match && Number(match[1]) >= Number(match[2])) return;
  }
  throw new Error("pagination did not terminate");
}

function toGaAndDeliver(state) {
  const current = loadState(state.controlDir, state.id);
  current.stage = "ga";
  saveState(current);
  return service.deliverGa(state.controlDir, lead, {
    requirementId: state.id,
    version: "1.0.0",
    notes: "fixture",
  });
}

function gaDoc(state) {
  return readFileSync(path.join(state.controlDir, ".requirements", state.id, "ga.md"), "utf8");
}

const GENERIC_ITEM = {
  genericTitle: "详细设计可测试性检查缺失",
  stage: "design_p2",
  category: "testability",
  genericPattern:
    "详细设计未定义可注入的时钟或外部依赖，导致超时与重试场景无法进行确定性测试",
  rootCause: "详细设计模板与评审清单缺少可测试性检查项",
  recommendation: "在详细设计模板增加可测试性章节，并在评审清单增加对应检查项",
  target: "template+rubric",
  priority: "P1",
  maxSeverity: "major",
  occurrences: 1,
};

test("lead cannot self-report failed_recorded without analyst attempt evidence or concrete error detail", async () => {
  freshImprovementsDir();
  const state = gaFixture();
  await readAllPages(state.controlDir, analyst, state.id);

  await assert.rejects(
    () => service.improvementAction(state.controlDir, lead, { requirementId: state.id, action: "fail" }),
    /ERR-GA-001/,
  );
  await assert.rejects(
    () =>
      service.improvementAction(state.controlDir, lead, {
        requirementId: state.id,
        action: "fail",
        failureKind: "analyst-failed",
        errorDetail: "短",
      }),
    /ERR-GA-001/,
  );
  // Analyst read the complete material but no analyst attempt record: attemptedAt is required.
  await assert.rejects(
    () =>
      service.improvementAction(state.controlDir, lead, {
        requirementId: state.id,
        action: "fail",
        failureKind: "analyst-failed",
        errorDetail: "analyst 调用超时，未能完成生命周期摘要分析",
      }),
    /ERR-GA-001/,
  );
  let current = loadState(state.controlDir, state.id);
  assert.equal(current.gaAnalysis.status, "pending", "rejected self-fail writes nothing");

  const failed = await service.improvementAction(state.controlDir, lead, {
    requirementId: state.id,
    action: "fail",
    failureKind: "timeout",
    errorDetail: "analyst 会话 30s 超时，未能返回生命周期摘要分析结果",
    attemptedAt: "2026-12-18T10:00:00.000Z",
  });
  assert.match(failed, /failed_recorded/);
  current = loadState(state.controlDir, state.id);
  assert.equal(current.gaAnalysis.status, "failed_recorded");
  assert.equal(current.gaAnalysis.failure?.kind, "timeout");
  assert.match(current.gaAnalysis.failure?.error ?? "", /超时/);
  assert.equal(current.gaAnalysis.failure?.recordedBy, "req-lead");
  assert.equal(current.gaAnalysis.attempts, 1);
  assert.ok(current.gaAnalysisAttempts.some((item) => item.source === "lead-recorded" && item.outcome === "failed"));

  await toGaAndDeliver(current);
  const doc = gaDoc(current);
  assert.match(doc, /## GA 通用改进分析/);
  assert.match(doc, /状态：failed_recorded/);
  assert.match(doc, /尝试次数：1/);
  assert.match(doc, /失败类型：timeout/);
  assert.match(doc, /错误详情：analyst 会话 30s 超时/);
  assert.match(doc, /残余风险/);
  assert.match(doc, /分析未完成/);
});

test("an analyst failed attempt recorded by validation failure binds a later lead fail without attemptedAt", async () => {
  freshImprovementsDir();
  const state = gaFixture();
  await readAllPages(state.controlDir, analyst, state.id);
  await assert.rejects(
    () =>
      service.improvementAction(state.controlDir, analyst, {
        requirementId: state.id,
        action: "submit",
        items: [{ ...GENERIC_ITEM, stage: "not-a-stage" }],
      }),
    /未通过脱敏\/结构校验/,
  );
  let current = loadState(state.controlDir, state.id);
  assert.ok(
    current.gaAnalysisAttempts.some((item) => item.source === "analyst" && item.outcome === "failed"),
    "the failed analyst attempt must be persisted even though the call rejected",
  );
  const failed = await service.improvementAction(state.controlDir, lead, {
    requirementId: state.id,
    action: "fail",
    failureKind: "validation-failed",
    errorDetail: "analyst 提交的改进项字段非法（非法 stage），未通过结构校验",
  });
  assert.match(failed, /failed_recorded/);
  current = loadState(state.controlDir, state.id);
  assert.equal(current.gaAnalysis.status, "failed_recorded");
  assert.equal(current.gaAnalysis.attempts, 2);
  assert.ok(current.gaAnalysisAttempts.some((item) => item.source === "analyst"));
});

test("empty submission requires a rationale bound to the material digest; no-findings basis is recorded and shown in GA", async () => {
  freshImprovementsDir();
  const state = gaFixture();
  await readAllPages(state.controlDir, analyst, state.id);
  await assert.rejects(
    () =>
      service.improvementAction(state.controlDir, analyst, {
        requirementId: state.id,
        action: "submit",
        items: [],
      }),
    /ERR-GA-002/,
  );
  let current = loadState(state.controlDir, state.id);
  assert.equal(current.gaAnalysis.status, "pending");
  assert.ok(current.gaAnalysisAttempts.some((item) => item.outcome === "failed"));

  await assert.rejects(
    () =>
      service.improvementAction(state.controlDir, analyst, {
        requirementId: state.id,
        action: "submit",
        items: [],
        rationale: "已逐条核对生命周期摘要与已有改进项清单，未发现可复用的通用模式。",
        materialDigest: "f".repeat(64),
      }),
    /ERR-GA-002/,
  );

  const empty = await service.improvementAction(state.controlDir, analyst, {
    requirementId: state.id,
    action: "submit",
    items: [],
    rationale: "已逐条核对生命周期摘要与已有改进项清单，未发现可复用的通用模式。",
  });
  assert.match(empty, /未发现与项目无关的通用改进项/);
  current = loadState(state.controlDir, state.id);
  assert.equal(current.gaAnalysis.status, "completed");
  assert.ok(current.gaAnalysis.noFindingsBasis?.rationale.includes("逐条核对"));
  const delivery = current.reviewInputs.find(
    (item) => item.stage === "ga_analysis" && item.reviewer === "req-improvement-analyst",
  );
  assert.equal(current.gaAnalysis.noFindingsBasis?.materialDigest, delivery.digest);
  assert.equal(current.gaAnalysis.materialDigest, delivery.digest);
  assert.equal(current.gaAnalysis.attempts, 3);

  await toGaAndDeliver(current);
  const doc = gaDoc(current);
  assert.match(doc, /状态：completed/);
  assert.match(doc, /无改进项判断依据：已逐条核对/);
  assert.match(doc, new RegExp(`素材摘要 sha256：${delivery.digest}`));
  assert.doesNotMatch(doc, /状态：failed_recorded/);
});

test("fallback pending items are marked as not yet in the official index in the GA document", async () => {
  const blocked = mkdtempSync(path.join(os.tmpdir(), "dsh-ga-blocked-"));
  const notADirectory = path.join(blocked, "blocked");
  writeFileSync(notADirectory, "x", "utf8");
  process.env.REQ_IMPROVEMENTS_DIR = path.join(notADirectory, "improvements");
  const state = gaFixture();
  await readAllPages(state.controlDir, analyst, state.id);
  const submitted = await service.improvementAction(state.controlDir, analyst, {
    requirementId: state.id,
    action: "submit",
    items: [GENERIC_ITEM],
  });
  assert.match(submitted, /尚未入正式索引/);
  const current = loadState(state.controlDir, state.id);
  assert.equal(current.gaAnalysis.status, "completed");
  assert.equal(current.gaAnalysis.fallbackPending, true);
  assert.equal(current.gaAnalysis.fallbackItemIds.length, 1);
  await toGaAndDeliver(current);
  const doc = gaDoc(current);
  assert.match(doc, /尚未入正式索引/);
  assert.match(doc, /fallback/);
});

test("ga_analysis gate rejects contradictory analysis status records (ERR-GA-004)", () => {
  const state = gaFixture();
  state.gaAnalysis = {
    status: "completed",
    itemIds: [],
    attempts: 1,
    materialDigest: "0".repeat(64),
    noFindingsBasis: { rationale: "已核对生命周期摘要与已有改进项清单，未发现通用模式。", materialDigest: "0".repeat(64) },
    failure: { kind: "timeout", error: "矛盾记录：completed 却有 failure", recordedBy: "req-lead", at: new Date().toISOString() },
  };
  const check = canAdvance(state);
  assert.ok(check.blockers.some((item) => item.includes("ERR-GA-004")));
});
