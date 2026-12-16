// TODO #10 / IMP-0045: the build/toolchain contract must also reach the people who do the work —
// checklist items (CR-18 / TS-22), stage briefs, role instructions and personas.
import test from "node:test";
import assert from "node:assert/strict";

import * as service from "../lib/service/index.js";
import {
  CHECKLISTS,
  STAGE_BRIEFS,
  STAGE_BRIEFS_SIMPLE,
  TEMPLATES,
  checklistForStage,
} from "../lib/constants.js";
import { personaFor } from "../roles.js";
import { developmentState } from "./gate-fixtures.mjs";

test("code-review CR-18 and test TS-22 are present in both execution modes and in briefs", () => {
  const cr18 = CHECKLISTS["code-review"].find((item) => item.id === "CR-18");
  assert.ok(cr18, "code-review checklist must include CR-18");
  for (const pattern of [
    /自研源码/,
    /缓存/,
    /锁文件/,
    /固定/,
    /build\//,
    /清理/,
    /网络/,
    /忽略规则/,
    /文档/,
    /dev-report §8/,
  ]) {
    assert.match(cr18.item, pattern);
  }
  for (const mode of ["standard", "simple"]) {
    const ids = checklistForStage("code_review", mode).map((item) => item.id);
    assert.ok(ids.includes("CR-18"), `${mode} code_review must require CR-18`);
    assert.ok(ids.includes("CR-17"), `${mode} code_review keeps CR-17`);
  }
  assert.match(STAGE_BRIEFS.code_review, /CR-01\.\.CR-18/);
  assert.match(STAGE_BRIEFS.code_review, /CR-18/);

  const ts22 = CHECKLISTS.test.find((item) => item.id === "TS-22");
  assert.ok(ts22, "test checklist must include TS-22");
  for (const pattern of [/清理/, /重新构建|可复现构建/, /锁文件/, /工具链/, /网络/, /忽略规则|git 索引/, /文档/]) {
    assert.match(ts22.item, pattern);
  }
  for (const stage of ["test_design", "testing"]) {
    for (const mode of ["standard", "simple"]) {
      const ids = checklistForStage(stage, mode).map((item) => item.id);
      assert.ok(ids.includes("TS-22"), `${mode} ${stage} must require TS-22`);
    }
  }
  assert.match(STAGE_BRIEFS.test_design, /TS-01\.\.TS-22/);
  assert.match(STAGE_BRIEFS.test_design, /TS-22/);
  assert.match(STAGE_BRIEFS.testing, /TS-01\.\.TS-22/);
  assert.match(STAGE_BRIEFS.testing, /TS-22/);
  assert.match(STAGE_BRIEFS_SIMPLE.test_design, /TS-22/);
  assert.match(STAGE_BRIEFS_SIMPLE.development, /构建与工具链原则/);
  assert.match(STAGE_BRIEFS.development, /构建与工具链原则/);
  assert.match(STAGE_BRIEFS.development, /## 8\. 构建与工具链|§8「构建与工具链」/);
  assert.match(STAGE_BRIEFS.design_p2, /§15「构建与工具链」/);
  assert.match(STAGE_BRIEFS.simple_design, /§14「构建与工具链」/);
});

test("developer/designer/tester personas and role briefs carry the build/toolchain principles", () => {
  const developer = personaFor("req-developer");
  assert.match(developer, /## 构建与工具链（硬性要求，IMP-0045）/);
  for (const pattern of [/自研源码/, /缓存/, /git rm --cached/, /锁文件/, /commit/, /\.nvmrc/, /build\//, /-Clean/, /网络/, /忽略规则/, /§8「构建与工具链」/, /CR-18/, /TS-22/]) {
    assert.match(developer, pattern);
  }

  const designer = personaFor("req-designer-p2");
  assert.match(designer, /§15「构建与工具链」/);
  assert.match(designer, /§14「构建与工具链」/);
  for (const pattern of [/自研源码/, /缓存/, /锁文件/, /git rm --cached/, /build\//, /-Clean/, /网络/, /忽略规则/, /CR-18/, /TS-22/]) {
    assert.match(designer, pattern);
  }

  const tester = personaFor("req-tester");
  for (const pattern of [/TS-01\.\.TS-22/, /TS-22/, /清理命令/, /重新构建/, /锁文件/, /缓存/, /网络/]) {
    assert.match(tester, pattern);
  }

  const reviewer = personaFor("req-code-reviewer");
  assert.match(reviewer, /CR-18/);
  assert.match(reviewer, /构建与工具链/);

  const state = developmentState().state;
  const developerBrief = service.briefText(state, "req-developer");
  assert.match(developerBrief, /§8「构建与工具链」/);
  assert.match(developerBrief, /CR-18/);
  assert.match(developerBrief, /TS-22/);
  const testerBrief = service.briefText(state, "req-tester");
  assert.match(testerBrief, /TS-22/);

  const reviewState = developmentState({ overrides: { stage: "code_review" } }).state;
  const reviewerBrief = service.briefText(reviewState, "req-code-reviewer");
  assert.match(reviewerBrief, /CR-18/);
  assert.ok(reviewerBrief.includes("[CR-18]"));

  const designState = developmentState({
    overrides: { stage: "simple_design" },
    simpleDesign: TEMPLATES["simple-design"],
  }).state;
  const designerBrief = service.briefText(designState, "req-designer-p2");
  assert.match(designerBrief, /§14「构建与工具链」/);
});
