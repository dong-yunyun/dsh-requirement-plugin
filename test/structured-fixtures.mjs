// Canonical structured payloads + rendered documents shared by the OPT-01 / H2 / J1 tests.
import { renderArtifact } from "../lib/artifact-render.js";

export const buildToolchain = {
  sourceVsCache:
    "自研源码与 build/ 构建脚本入库；依赖与工具链构建阶段下载，本地缓存可复用但不入库；node_modules/ 等缓存按忽略规则排除（git rm --cached 移出索引，不删本地缓存）",
  versionLock: "依赖锁文件 package-lock.json 入库；git 依赖固定 commit/tag；工具链固定版本文件 .nvmrc",
  buildScripts: { dir: "build/", cleanCommand: "build/build.ps1 -Clean" },
  networkBoundary: "构建阶段需要网络下载依赖与工具链；运行时不依赖网络",
  ignoreRulesAndDocs: ".gitignore / .git/info/exclude 覆盖缓存与工具链目录；README.md、AGENTS.md 已同步更新",
};

export const nfrRows = [
  ["NFR-001", "性能/容量", "响应时间", "单次<10ms", "计时", "适用：低延迟", "P1"],
  ["NFR-002", "可用性/可靠性", "失败恢复", "不破坏已有功能", "异常用例", "适用：稳定", "P1"],
  ["NFR-003", "安全", "输入校验", "非数字被拒绝", "负面用例", "适用：安全", "P1"],
  ["NFR-004", "可维护性", "插件边界", "单函数职责清晰", "代码评审", "适用：扩展", "P1"],
  ["NFR-005", "可测试性", "可注入依赖", "纯函数可测试", "测试设计评审", "适用：单测", "P1"],
  ["NFR-006", "可观测性", "阶段结果", "错误含函数名", "人工检查", "适用：排障", "P1"],
  ["NFR-007", "兼容性", "运行时版本", "支持当前 Node", "环境检查", "适用：约束", "P2"],
  ["NFR-008", "易用性/可访问性", "错误提示", "错误说明期望类型", "人工检查", "适用：体验", "P2"],
].map(([nfrId, category, indicator, target, measure, applicability, priority]) => ({
  nfrId,
  category,
  indicator,
  target,
  measure,
  applicability,
  priority,
}));

export const outOfScope = [
  { item: "不实现乘法、除法与取模等相邻算术能力" },
  { item: "不做批量操作与数组矩阵运算" },
  { item: "不提供GUI或命令行交互界面" },
  { item: "不做导入导出与历史版本持久化" },
  { item: "不做多用户权限与加密及外部API集成" },
  { item: "不做跨平台打包与旧版本数据迁移回滚" },
];

export const acceptanceSemantics = [
  {
    reqId: "REQ-001",
    entry: "调用 subtract(a,b) 检查返回值",
    boundary: "5和3返回2；非数字抛 TypeError",
    counterexample: "返回值不对或非数字不抛错判不通过",
    thresholdOwner: "阈值归属：单次调用",
    source: "提出人",
    sourceRef: "Q-001",
  },
];

export const constraints = [
  {
    constraint: "非数字输入抛 TypeError",
    classification: "继承自基线",
    source: "clarification.md#功能需求 REQ-001",
  },
];

export const techStack = {
  confirmedByRequester: true,
  summary: "Python 3.11 标准库",
  confirmedBy: "需求提出人",
  confirmedAt: "2026-01-01",
  questionId: "Q-001",
  optionId: "OPT-A",
  confirmationId: "conf-test-001",
};

export function clarificationPayload(overrides = {}) {
  return {
    title: "增加减法函数",
    isUiRequirement: false,
    requirements: [
      {
        id: "REQ-001",
        description: "提供 subtract(a,b) 返回 a-b",
        acceptance: "输入5和3返回2；非数字抛 TypeError",
        priority: "P0",
      },
    ],
    outOfScope,
    acceptanceSemantics,
    constraints,
    nfr: nfrRows,
    techStack,
    ...overrides,
  };
}

export function designP1Payload(overrides = {}) {
  return {
    fps: [
      {
        id: "FP-001",
        req: "REQ-001",
        name: "减法计算",
        description: "实现 subtract",
        acceptance: "5-3=2；非数字抛错",
      },
    ],
    tps: [
      {
        id: "TP-001",
        fp: "FP-001",
        precondition: "输入数字",
        steps: "调用 subtract(5,3)",
        expected: "返回 2",
      },
    ],
    constraints,
    nfrDesign: nfrRows.map((row) => ({
      nfrId: row.nfrId,
      indicator: row.indicator,
      response: "src/core.js 模块实现机制：常数时间计算，失败返回错误，权衡后不引入缓存",
      verification: "单元测试计时",
    })),
    ...overrides,
  };
}

export function designP2Payload(overrides = {}) {
  return {
    mods: [{ id: "MOD-001", path: "src/core.js", fp: "FP-001", responsibility: "减法实现" }],
    ifs: [
      {
        id: "IF-001",
        module: "MOD-001",
        signature: "subtract(a, b) -> number",
        input: "number, number",
        output: "number",
        errorCodes: "TYPE_ERROR",
      },
    ],
    wbs: [{ id: "WB-001", module: "MOD-001", cover: "正常输入", method: "单测断言返回值", expected: "返回差值 2" }],
    dtcs: [
      {
        id: "DTC-001",
        tp: "TP-001",
        precondition: "输入数字",
        steps: "调用 subtract(5,3)",
        expected: "2",
      },
    ],
    contracts: [],
    uiMapping: [],
    deliveryFiles: [],
    constraints,
    nfrImplementation: nfrRows.map((row) => ({
      nfrId: row.nfrId,
      indicator: row.indicator,
      implementation: "常数时间实现",
      location: "MOD-001 / src/core.js",
      interfaceConfig: "subtract 入口",
      degradation: "抛错不降级",
      verification: "单元测试",
    })),
    buildToolchain,
    ...overrides,
  };
}

export function testPlanPayload(overrides = {}) {
  return {
    cases: [
      {
        id: "TC-001",
        tp: "TP-001",
        req: "REQ-001",
        type: "功能",
        precondition: "输入数字",
        steps: "调用 subtract(5,3)",
        expected: "返回 2",
        priority: "P0",
      },
    ],
    designCoverage: [
      { entryId: "REQ-001", kind: "REQ / clarification", tc: "TC-001", assertion: "验收标准断言" },
      { entryId: "FP-001", kind: "FP / design-p1", tc: "TC-001", assertion: "功能点断言" },
      { entryId: "TP-001", kind: "TP / design-p1", tc: "TC-001", assertion: "测试点断言" },
      { entryId: "MOD-001", kind: "MOD / design-p2", tc: "TC-001", assertion: "模块存在" },
      { entryId: "IF-001", kind: "IF / design-p2", tc: "TC-001", assertion: "接口断言" },
      { entryId: "WB-001", kind: "WB / design-p2", tc: "TC-001", assertion: "白盒覆盖" },
      { entryId: "DTC-001", kind: "DTC / design-p2", tc: "TC-001", assertion: "功能用例断言" },
    ],
    existenceTests: [
      { entryId: "FP-001", expected: "功能存在", judge: "调用断言", tc: "TC-001" },
      { entryId: "MOD-001", expected: "文件存在", judge: "存在性检查", tc: "TC-001" },
      { entryId: "IF-001", expected: "接口存在", judge: "调用断言", tc: "TC-001" },
    ],
    contractWiring: [
      {
        contractId: "IF-001",
        producer: "subtract 返回",
        frame: "返回值",
        consumer: "调用方",
        tc: "TC-001 / EV-001",
      },
    ],
    coverage: [
      { req: "REQ-001", acceptance: "输入5和3返回2", tc: "TC-001", evidence: "EV-001" },
    ],
    nfrPlan: nfrRows.map((row) => ({
      nfrId: row.nfrId,
      indicator: row.indicator,
      method: "测量",
      tools: "测试脚本",
      criteria: "通过",
    })),
    exitCriteria: "全部用例执行并有结果；适用 NFR 指标达标；缺陷闭环。",
    cleanup: "测试脚本清理子进程、端口与临时文件并断言无残留。",
    asyncLifecycle: { applicable: false },
    ...overrides,
  };
}

export function devReportPayload(overrides = {}) {
  return {
    changes: [
      { path: "src/core.js", purpose: "实现 subtract" },
      { path: "AGENTS.md", purpose: "更新指南" },
    ],
    architectureReuse: {
      modules: "src/core.js 单文件 10 行，最大函数 5 行",
      dependencyDirection: "无反向依赖",
      reuseList: "复用 src/core.js:1",
      newSharedLogic: "无新增公共逻辑",
      duplicateCheck: "grep 仅一处实现",
      tradeoffs: "低耦合",
    },
    buildToolchain,
    evidenceRefs: ["EV-001"],
    ...overrides,
  };
}

export function agentsGuidePayload(overrides = {}) {
  return {
    sections: [
      {
        title: "1. 项目概览",
        body: "清理过的门禁夹具项目：入口 src/core.js，供开发、评审、测试与 GA 门禁测试使用，目标清晰。",
      },
      {
        title: "2. 架构与插件契约",
        body: "核心模块 src/core.js；模块边界与公开导出清晰，不跨层调用；契约以导出的函数接口为准，调用方只经公开接口交互。",
      },
      { title: "3. 目录与入口", body: "- src/core.js：模块入口\n- package.json：项目配置" },
      { title: "4. 构建与测试", body: "- 构建：npm run build\n- 测试：npm test" },
      {
        title: "5. 编码约束",
        body: "必须保持纯函数与单一职责；禁止引入无关依赖；不得绕过门禁。",
      },
      {
        title: "6. 扩展点与常见修改路径",
        body: "新增能力时修改 src/core.js 或新增同域模块并补充测试，复用现有导出方式。",
      },
    ],
    buildToolchain,
    ...overrides,
  };
}

export function simpleDesignPayload(overrides = {}) {
  return {
    title: "减法简易设计",
    isUiRequirement: false,
    requirements: [
      {
        id: "REQ-001",
        description: "提供 subtract(a,b)",
        acceptance: "5-3=2；非数字抛错",
        priority: "P0",
      },
    ],
    outOfScope,
    acceptanceSemantics,
    constraints,
    nfr: nfrRows.slice(0, 4).map((row) => ({
      ...row,
      response: "纯函数计算，无 IO，失败抛错",
    })),
    techStack,
    fps: [{ id: "FP-001", name: "减法计算", req: "REQ-001", tps: ["TP-001"] }],
    mods: [{ id: "MOD-001", path: "src/core.js", responsibility: "减法实现" }],
    contracts: [],
    buildToolchain,
    ...overrides,
  };
}

export function v2State(overrides = {}) {
  const now = "2026-01-01T00:00:00.000Z";
  return {
    mode: "standard",
    workflowVersion: 2,
    escalationRefMode: "structured",
    config: {},
    questions: [
      {
        id: "Q-001",
        text: "预期编码技术栈是什么？",
        why: "技术栈必须由需求提出人确认",
        kind: "tech-stack",
        blocking: true,
        status: "answered",
        revision: 1,
        options: [
          { optionId: "OPT-A", label: "Python 3.11 标准库", rationale: "沿用现有技术栈" },
          { optionId: "OPT-B", label: "Node.js 22", rationale: "备选运行时" },
        ],
        recommendedOptionId: "OPT-A",
        recommendedReason: "沿用现有技术栈",
        selectedOptionId: "OPT-A",
        answer: "Python 3.11 标准库",
        answeredAt: now,
        answeredBy: "需求提出人",
        confirmationId: "conf-test-001",
        disposition: "incorporated",
        dispositionRefs: ["REQ-001"],
        dispositionBy: "req-lead",
        dispositionAt: now,
        answerHistory: [
          {
            answer: "Python 3.11 标准库",
            answeredAt: now,
            answeredBy: "需求提出人",
            recordedBy: "req-lead",
            source: "lead-recorded",
            confirmationId: "conf-test-001",
            questionRevision: 1,
            optionId: "OPT-A",
          },
        ],
      },
    ],
    confirmations: [
      {
        id: "CONF-001",
        kind: "question-answer",
        source: "lead-recorded",
        trustLevel: "lead-attested",
        confirmationId: "conf-test-001",
        requirementId: "REQ-00000000-000",
        questionId: "Q-001",
        questionDigest: "q",
        stateDigest: "s",
        nonce: "n",
        policyVersion: 1,
        answer: "Python 3.11 标准库",
        answerHash: "h",
        answeredAt: now,
        confirmedBy: "需求提出人",
        recordedBy: "req-lead",
        recordedAt: now,
        expiresAt: "2099-01-01T00:00:00.000Z",
        target: { type: "question", ref: "Q-001" },
        identityVerified: false,
      },
    ],
    changes: [],
    escalations: [],
    defects: [],
    evidence: [],
    artifacts: {},
    gaAnalysis: { status: "pending", itemIds: [], attempts: 0 },
    ...overrides,
  };
}

export function rendered(kind, payload) {
  return renderArtifact(kind, payload);
}
