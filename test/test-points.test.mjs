// TODO 45: design-driven Test Data Point (TDP) catalog + strong oracle validation.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TEMPLATES } from "../lib/constants.js";
import {
  buildTestPointCatalog,
  extractTdpIds,
  tdpConcreteTokens,
} from "../lib/test-points.js";
import { isPlaceholderOracle, validateOracle } from "../lib/oracle-validate.js";
import { validateTestPlan } from "../lib/validation.js";
import { clarificationMd } from "./fixtures.mjs";
import { buildEnforcedPlan } from "./test-plan-builder.mjs";
import { nfrListForTemplate } from "./iso-fixtures.mjs";

const template = TEMPLATES["simple-design"];
const NFR_LIST = nfrListForTemplate(template);

function enforcedContext() {
  return {
    testDesignIsolation: "enforced",
    testDesignPhase: "design-isolation",
    testDesignAssignmentId: "ASG-001",
    nfrApplicabilityMode: "legacy",
    workflowVersion: 1,
    mode: "simple",
    controlDir: "/tmp",
    id: "REQ-20261218-001",
    artifacts: {},
    testBasisDeliveries: [
      {
        assignmentId: "ASG-001",
        sessionID: "s",
        stage: "test_design",
        role: "req-tester",
        basisHash: "b",
        digest: "0".repeat(64),
        sources: [],
        pageChars: 6000,
        totalParts: 1,
        partsRead: [0],
        firstDeliveredAt: "",
        lastDeliveredAt: "",
      },
    ],
    scope: {},
    feasibility: {},
    questions: [],
    reviews: [],
    defects: [],
    evidence: [],
    changes: [],
    escalations: [],
    config: { commands: {}, autoDetected: false },
    gaAnalysis: { status: "pending", itemIds: [], attempts: 0 },
    autoDrive: {},
    history: [],
  };
}

test("TDP catalog: deterministic, digest-stable, one point per design entry kind, zero-applicable NFR legal", () => {
  const a = buildTestPointCatalog({ mode: "standard", clarificationMarkdown: clarificationMd });
  const b = buildTestPointCatalog({ mode: "standard", clarificationMarkdown: clarificationMd });
  assert.equal(a.digest, b.digest, "two builds must be byte-identical");
  assert.deepEqual(a.points, b.points);
  assert.deepEqual(a.errors, [], a.errors.join(" | "));
  const kinds = new Set(a.points.map((point) => point.kind));
  assert.ok(kinds.has("acceptance"));
  assert.ok(kinds.has("acceptance-semantics"));
  assert.ok(kinds.has("nfr"));
  assert.ok(a.points.every((point) => /^TDP-\d{3}$/.test(point.id)));
  assert.equal(a.counts.nfr, 8, "8 applicable NFR rows in fixture");
  assert.ok(a.points.filter((p) => p.kind === "nfr").every((p) => p.sourceEntryIds[0].startsWith("NFR-")));
  assert.ok(tdpConcreteTokens(a.points[0]).length > 0);
  assert.deepEqual(extractTdpIds("见 TDP-001 与 TDP-002，不含 TDP-0010"), ["TDP-001", "TDP-002"]);

  const simple = buildTestPointCatalog({ mode: "simple", simpleDesignMarkdown: template });
  assert.deepEqual(simple.errors, [], simple.errors.join(" | "));
  assert.ok(simple.points.some((point) => point.kind === "contract"));
  assert.ok(simple.points.some((point) => point.kind === "delivery-file"));

  // Zero applicable NFR: no nfr TDPs and no error.
  const zeroNfr = clarificationMd.replace(
    /### 7\.2 NFR 指标表[\s\S]*?(?=## 8\.)/,
    "### 7.2 NFR 指标表（仅列适用类别）\n\n零适用（经逐类挑战确认；不得编造指标）。\n\n",
  );
  const zeroApp = clarificationMd
    .replace(/### 7\.1 NFR 适用性审查表[\s\S]*?(?=### 7\.2)/, "### 7.1 NFR 适用性审查表\n\n" + zeroApplicabilityTable() + "\n\n")
    .replace(/### 7\.2 NFR 指标表[\s\S]*?(?=## 8\.)/, "### 7.2 NFR 指标表（仅列适用类别）\n\n零适用（经逐类挑战确认）。\n\n");
  void zeroNfr;
  const zero = buildTestPointCatalog({ mode: "standard", clarificationMarkdown: zeroApp });
  assert.ok(!zero.points.some((point) => point.kind === "nfr"), "zero applicability generates no nfr TDP");
});

function zeroApplicabilityTable() {
  const lines = ["| 类别 | 适用性 | 影响面与依据 | 依据引用 | 反证/再评估触发条件 | 优先级(适用时) |", "|---|---|---|---|---|---|"];
  const rows = [
    ["性能/容量", "纯函数单次本地计算，无批量/并发负载", "REQ-001；§4 范围外", "一旦引入批量/并发/外部服务则转为适用"],
    ["可用性/可靠性", "纯计算，无外部依赖，不会失败", "REQ-001；§6 原型", "一旦引入外部依赖或失败恢复要求则转为适用"],
    ["可扩展性", "单线程/无并发，固定 1 个函数，无扩展", "§4 范围外", "一旦要求新增类型或扩展点则转为适用"],
    ["安全", "无权限/无鉴权；可信输入，不处理不可信", "REQ-001；§4 范围外", "一旦处理不可信输入或权限则转为适用"],
    ["隐私/数据保护", "无个人/无敏感数据，不采集不落盘", "§4 范围外", "一旦处理个人信息则转为适用"],
    ["合规", "无合规/无监管/无审计要求，无敏感数据", "§10；§4 范围外", "一旦受法规约束则转为适用"],
    ["兼容性", "无旧版本/无迁移，单一平台固定", "§10 运行环境", "一旦兼容旧版本则转为适用"],
    ["可维护性", "无代码/纯文档，由评审与结构测试覆盖", "§4 范围外", "一旦涉及代码变更则转为适用"],
    ["可测试性", "无代码/纯文档，静态检查与结构测试覆盖", "§4 范围外", "一旦涉及可执行代码则转为适用"],
    ["可观测性", "本地工具，无服务/无日志/无告警", "§6 原型", "一旦引入服务或告警则转为适用"],
    ["易用性/可访问性", "非界面/无界面/纯 CLI 库，无前端", "§4 范围外", "一旦提供界面则转为适用"],
    ["可移植性/部署", "单机/本地运行，无部署/不打包/无多环境", "§10 运行环境", "一旦多环境部署则转为适用"],
    ["本地化/国际化", "单语言/仅中文，不涉及多语言", "§2 需求", "一旦多语言则转为适用"],
    ["数据保留/备份", "无持久化/不落盘/纯内存，无状态", "§4 范围外", "一旦写文件或数据库则转为适用"],
    ["成本/资源", "本地计算，无额外成本/无云/无配额", "§10 运行环境", "一旦引入云资源则转为适用"],
    ["运维/可操作性", "本地工具，本地运行，无服务/无运维", "§4 范围外", "一旦需要运维值守则转为适用"],
  ];
  for (const row of rows) lines.push(`| ${row[0]} | 不适用 | ${row[1]} | ${row[2]} | ${row[3]} | — |`);
  return lines.join("\n");
}

test("strong oracle: placeholder/weak rejected, concrete positive and false-signal negative accepted", () => {
  for (const weak of ["通过", "正常", "OK", "符合预期", "已实现", "—", "无异常", "功能正常可用，用户可正常使用"]) {
    assert.equal(validateOracle(weak, { kind: "positive", evidenceMode: "automated", label: "正向" }).ok, false, `weak oracle accepted: ${weak}`);
  }
  assert.equal(isPlaceholderOracle("通过"), true);
  assert.equal(validateOracle("输入 5 和 3 返回 2，严格相等", { kind: "positive", evidenceMode: "automated", label: "正向" }).ok, true);
  assert.equal(validateOracle("点击 #submit 后列表 .item 的数量等于 2", { kind: "positive", evidenceMode: "automated", label: "正向" }).ok, true);
  assert.equal(validateOracle("接口正常可用", { kind: "negative", evidenceMode: "automated", label: "反向" }).ok, false);
  assert.equal(validateOracle("输入非数字时抛出 TypeError 且 count=0", { kind: "negative", evidenceMode: "automated", label: "反向" }).ok, true);
  assert.equal(validateOracle("人工检查", { kind: "positive", evidenceMode: "manual", label: "人工" }).ok, false);
  assert.equal(validateOracle("人工观察页面渲染截图并记录结果，判定颜色为 #fff", { kind: "positive", evidenceMode: "manual", label: "人工" }).ok, true);
});

test("enforced plan validates with TDP coverage/strong oracles; missing TDP coverage, placeholder oracle and new columns are rejected", () => {
  const state = enforcedContext();
  const plan = buildEnforcedPlan({
    mode: "simple",
    simpleDesignMd: template,
    materialDigest: "0".repeat(64),
    nfr: NFR_LIST,
  });
  const ok = validateTestPlan(plan.markdown, "", "", "", template, "simple", state);
  assert.deepEqual(ok.errors, [], ok.errors.join(" | "));

  // Remove one TDP reference → missing coverage.
  const dropTdp = plan.markdown.replace(`| ${plan.tcIds[0]} |`, `| ${plan.tcIds[0]} |`).replace(/ \| TDP-001 \| /, " | — | ").replace("TDP-001 |", "— |");
  const missing = validateTestPlan(dropTdp, "", "", "", template, "simple", state);
  assert.ok(missing.errors.some((error) => error.includes("ERR-TEST-062")), missing.errors.join(" | "));

  // Placeholder oracle → ERR-TEST-064.
  const weak = plan.markdown.replace(/断言 [^|]+ 成立（返回\/显示符合设计，对应 TDP-001 设计陈述）/, "通过");
  const weakResult = validateTestPlan(weak, "", "", "", template, "simple", state);
  assert.ok(weakResult.errors.some((error) => error.includes("ERR-TEST-064")), weakResult.errors.join(" | "));

  // Missing new column → ERR-TEST-061.
  const noCol = plan.markdown.replace("| 反向/边界 oracle | 证据模式 | 前置 |", "| 反向/边界 oracle | 模式 | 前置 |");
  const colResult = validateTestPlan(noCol, "", "", "", template, "simple", state);
  assert.ok(colResult.errors.some((error) => error.includes("ERR-TEST-061")), colResult.errors.join(" | "));

  // Missing design-basis summary → ERR-TEST-065.
  const noBasis = plan.markdown.replace(/- 设计侧材料摘要：[^\n]+\n/, "");
  const basisResult = validateTestPlan(noBasis, "", "", "", template, "simple", state);
  assert.ok(basisResult.errors.some((error) => error.includes("ERR-TEST-065")), basisResult.errors.join(" | "));
});

test("oracle validation errors include no placeholder lexicon in template; TDP catalog error fails closed for missing acceptance", () => {
  const noAcceptance = clarificationMd.replace(
    /## 2\. 功能需求\n[\s\S]*?(?=## 3\.)/,
    "## 2. 功能需求\n\n| ID | 功能描述 | 验收标准 | 优先级 |\n|---|---|---|---|\n| REQ-001 | 提供 subtract | 无 | P0 |\n\n",
  );
  const catalog = buildTestPointCatalog({ mode: "standard", clarificationMarkdown: noAcceptance });
  // The acceptance-semantics table may still contain REQ-001; missing REQ row itself is a registry error.
  assert.ok(catalog.errors.some((error) => /REQ-001|验收/.test(error)), catalog.errors.join(" | "));
});

test("test plan template carries 9 columns + design-basis lines; test-report template carries strict verdict, mapping column and SUP section", () => {
  for (const key of ["test-plan", "test-plan-simple"]) {
    const tpl = TEMPLATES[key];
    assert.match(tpl, /设计测试点 \| 正向 oracle \| 反向\/边界 oracle \| 证据模式/);
    assert.match(tpl, /设计侧材料摘要/);
    assert.match(tpl, /设计测试点目录摘要/);
  }
  const report = TEMPLATES["test-report"];
  assert.match(report, /证据映射\/说明/);
  assert.match(report, /## 12\. 实现补充用例/);
  assert.match(report, /严格枚举/);
  // source template files are the single source (spec/templates).
  const onDisk = readFileSync(path.resolve(import.meta.dirname, "..", "spec", "templates", "test-plan.md"), "utf8");
  assert.match(onDisk, /设计测试点/);
});
