# NFR 证据门禁与测试执行证据设计（NFR-TEST-EVIDENCE）

> 关联 TODO 第 51～64 项（H1/H2/H4～H8、I1/I3/I4/I6～I9）。修订日期：2026-12-18。设计基线：当前仓库工作树（源码 HEAD `31671db`，2026-12-18 复核）；实现时以合入时最新 HEAD 为准。
>
> 关联既有设计（先读、直接复用，不重复设计）：
> - `docs/2026-12-18-plugin-optimization-design.md`：OPT-01 结构化交付件、OPT-02 错误码、OPT-07 证据适配器/flaky、OPT-08 变更批次、OPT-09 缓存、OPT-10 nextActions、OPT-12 脱敏；
> - `docs/2026-12-18-nfr-applicability-challenge-design.md`：TODO 50（H3）NFR 零适用挑战与 `nfrEvidenceIndicatorsFor` 接口，`ERR-NFR-001..019` 与 H2 预留 `ERR-NFR-030..039`、H1 预留 `ERR-NFR-020..029`、H4/H5/H7 预留 `ERR-NFR-040..049`；
> - `docs/2026-12-18-test-design-isolation-design.md`：TODO 44～49（I5）测试设计隔离、TDP、计划冻结、TC 身份/证据映射（`src/test-tc-map.ts`、`src/test-evidence.ts`、`ERR-EVID-020..023`、`ERR-TEST-020..032`）。
>
> 本设计只新增设计文档，不改源码、测试、lib；文中接口均为实施草案。错误码统一为 `ERR-<域>-NNN`（`ERR-` 前缀，不复用实体 ID 命名空间：`NFR-001`/`TC-001`/`UI-001`/`CL-01` 等）。已有编号占用与预留见 §3.6.3，合入时以 OPT-02 `ISSUE_CODES` 为单一事实源，域内顺延、永不复用。

## 0. 决策摘要（TL;DR）

1. **先封证据绕过，再增加模板字段**：H1（NFR 证据有效性）、I1（TC↔EV 有效性/严格结论）、I3（testing/GA 当前指纹 build/unit/functional 矩阵）作为第一批门禁修复；I2 不单独立项，并入 TODO 34（global scope 与 purpose 分离），在本设计 §3.2/§3.5 给出统一模型和接口衔接。
2. **执行范围与证据用途分离**：`scope`（targeted/global）只描述运行范围，是否满足 NFR/TC/缺陷全局回归由 `purpose` + 证据类型 + 结构化结果共同决定；`scope="global"` 不再自动把 build/lint/nfr/smoke 变成“全局功能回归”。
3. **统一基础模型一次定义**：`Evidence` v2 可选字段、`effectivePurpose`/legacy 推断、`EvidenceAdapter`（复用 OPT-07）、统一证据选择器 `selectEvidence`、门禁 API `nfrEvidenceBlockers` / `testCaseEvidenceBlockers` / `stageEvidenceBlockers`，testing/GA/缺陷验证/评审共用，禁止各写一套。
4. **NFR 主键改为 `NFR-NNN`**：H2 把 NFR 指标行加入设计注册表，追踪链改为 `NFR-ID → P1 设计响应 → P2 MOD/IF/配置 → test-plan 测量场景 → TC/命令 → EV+原始结果`；说明文字不再用全文 `includes` 判断；指标文本可润色，ID 不复用，删除走 CR。H3 的适用性表继续用 16 类/类别行，`NFR-ID` 挂在**指标行**（§7.2/§6.2），不挂 16 类审查表。
5. **NFR 按优先级与风险域裁剪**：`release-blocker` 未达标/缺证据阻断；`required` 缺证据需真人接受；`observational` 记录不阻断；性能/容量/资源、可靠性、安全/隐私/合规、可维护性/可测试性、可观测性/运维、兼容/部署、易用性/可访问性使用不同测量与证据形态（H4/H6），不统一堆耗时命令。
6. **实测值与独立复算**：H5 定义零依赖 NFR JSON 结果格式；插件依据 `value`+`threshold` 独立计算 verdict，`exitCode` 和自述 verdict 只作辅助；`environmentHash` + `planHash` 使环境/测量方案变化后旧证据失效；原始样本在证据目录，state 只存摘要/哈希。人工/评审型 NFR 引用评审记录或真人接受，不伪造 nfr 命令/EV。
7. **缺陷按 `affectedNfrIds` 重验（H7）**：开发提出、测试确认；`touchesExecutionPath` 只触发性能/资源类 NFR；性能/资源缺陷要求同环境基线值+修复后值+回归预算；保留全部尝试，禁止 best-of-N；零适用 NFR 普通缺陷不触发 nfr 证据（H3），执行路径风险另行处理（不能制造假 NFR-ID）。
8. **独立验证与上线后闭环（H8）**：Evidence 记录 `runBy`/执行上下文；`release-blocker` 默认测试角色独立复测；只汇总开发证据须按 IMP-0047 显式标“仅证据汇总”+范围裁剪授权+残余风险；高风险可靠性/性能/兼容性 NFR 的 GA 增加监控指标/告警阈值/观察期/回滚条件；低风险本地需求（无 release-blocker NFR）豁免。
9. **评审后变更检测（I4）**：`staleReviewBlockers` 在 testing/GA 前按产品/测试范围哈希检查 code_review/test_code_review 批准是否仍匹配；契约/共享状态/blocker-major 修复/断言删除必须 scoped-diff 或完整重审；文档不改范围哈希天然不失效；低风险局部缺陷走 OPT-08 批次策略；test-report 独立评审仅 release-blocker/高风险/带人工豁免按需，普通报告走结构化门禁。
10. **可执行 TC 清单与 red-green（I6/I7）**：I6 复用 TODO 44～49 的 TDP/冻结/TC 映射模块，补齐“计划表列 → 测试代码 → 结构化结果”双向无孤儿；I7 对 blocker/major 或有自动复现条件的缺陷要求修复前失败证据（pre-fix）→ 修复后同一 TC 通过 → 必需全局验证，无法自动复现登记例外并确认，禁止伪造 pre-fix 证据。
11. **I8 部分采纳、I9 执行确定性**：评审清单增加弱 oracle 检查，高风险核心逻辑可选小范围 mutation testing，不设统一覆盖率/变异硬阈值；测试计划记录环境/依赖/数据快照/种子/时区/并发/清理；基线失败按 TC 与失败签名记录；flaky 保留所有尝试并分类，禁止无限重试/quarantine 静默消除。
12. **H9/I10 落地顺序**：先 Evidence v2 基础与 H1/I1/I2→TODO34/I3，再 H2、I4，再 I6/I7，最后 H4/H5/H6/H7/H8/I9/I8；H2 先于 H4/H5/H7 需要的部分；H3（TODO 50）与 I5（TODO 44～49）按各自设计并行，本设计只接接口。

---

## 1. 背景、目标、非目标与原则

### 1.1 背景

第三轮评审 H/I 节指出的核心问题不是“NFR 表行数不够/测试条目不多”，而是**执行证据不可证明**：

- `src/validation.ts:3199-3216` 的 testing NFR 校验只要求报告出现指标文本、NFR 章节出现“通过/达标/pass”、报告 EV 编号在 state 中存在；`src/gates.ts:486-503` 更弱，只检查 NFR 章节出现的 EV 编号存在。借用 build/functional EV、失败 EV、旧指纹 EV、baseline EV、错 nfrId 都不会被拒绝。
- `src/validation.ts:3067-3084,3132-3137` 对通过的 TC 只校验 `EV-\d{3}` 格式，不校验 EV 是否存在/成功/当前代码/能映射到该 TC；`EV-999` 加一份整体通过 functional EV 即可通过。`executionOutcome`（`src/validation.ts:2369-2377`）尚可，但最终结论与 NFR 结论用 `/(通过|达标|pass|passed)/`、`/(PASS|通过)/` 子串（`:3213`、`:3219`），“未通过/不通过/未达标”会被判为通过；`src/service/ga.ts:343` 同样用 `/PASS|通过/` 生成 GA 测试结论。
- `src/gates.ts:438-447` 开发出口要求当前指纹 build/unit/functional；`src/gates.ts:470-509` testing 出口只查 functional/test，缺陷修复在 testing 发生、指纹变化后，旧 build/unit 不再有效但出口不查。`src/service/dev.ts:438-448` 的 `evidenceScope` 只要显式 `scope="global"` 就返回 global，不限制 kind（I2）。
- `src/gates.ts:60-154` 的 `reviewGate` 只在评审阶段运行；`src/service/review.ts:366-388` 已把 `codeFingerprint`/`testCodeFingerprint` 写进提交，但 testing/GA 不再比对评审批准与当前范围哈希（I4）。
- NFR 无注册表，`src/design-registry.ts:29-54` 的 `DesignEntryKind` 没有 NFR；`src/validation.ts:1333-1390,1683-1694,2912-2917` 与 `src/service/common.ts:865-879` 都用指标全文 `includes`；P1 DFX 七关键词（`:1683-1687`）可堆词过门禁（H2）。
- 测试计划 §3 只有 4 列（`src/constants.ts:914-919,1014-1019`），没有可复现测量方案；报告 §4 只有“指标/结果/证据/备注”（`:1123-1128`），没有实测值/分布/阈值/环境；`src/types.ts:200-218` 的 `Evidence` 没有 purpose/runBy/environment/measurement/结构化结果等字段（H4/H5/H8）。
- 缺陷验证（`src/service/dev.ts:639-676`）只要需求有任一 NFR 就要求 nfr EV，过宽；但 `touchesExecutionPath` 与性能回归没有同环境基线/回归预算；失败重跑没有禁止 best-of-N（H7）。
- 缺陷回归只要求修复后 targeted/global（`src/service/dev.ts:520-586`），没有证明修复前红灯；新写一个永远通过的测试也能满足形式（I7）。

### 1.2 目标

1. 为“证据是否证明当前代码/当前测量方案达标”提供**统一、可复算、可复用**的门禁：testing、GA、缺陷验证、评审材料同一事实源。
2. 为 NFR 建立稳定 ID、适用性/优先级、测量方案、实测值与独立复算的闭环，同时按风险裁剪，不制造无意义指标/耗时证据。
3. 把“执行范围”与“证据用途”分开，封住 `scope=global` 伪装、借用 EV、EV-999、旧构建/旧单测、否定结论等绕过。
4. 把评审批准绑定到代码/测试范围哈希，避免评审后修改不重审。
5. 让测试计划、测试代码、执行结果共用 TC 身份；让缺陷回归具有 red-green 证据；让执行环境/失败归因/flaky 可解释。
6. 保持旧 state/旧交付件可加载、旧项目可迁移；默认新需求启用 v2，不提供 AI 可自行降档的开关。

### 1.3 非目标

- 不重做 TODO 44～49 的隔离设计者/TDP/计划冻结/TC 映射模块；本设计只在其上补 H/I 所需接口，并明确复用点。
- 不重做 TODO 50（H3）的 16 类适用性挑战/确认模型；本设计只接 `nfrApplicabilityRowsFor`/`nfrIndicatorsFor`/`nfrEvidenceIndicatorsFor` 与零适用分支。
- 不重做 OPT-01/02/07/08/09/10/12；本设计引用其数据结构与接口，不复制实现。
- 不新增强制命令槽位（不强制每需求跑 environment/mutation）；`environment`/`mutation` 为可选扩展，默认关闭。
- 不设统一覆盖率/变异测试硬阈值；不引入全员重型评审/上线后运维流程；不把可维护性 NFR 强行变成耗时自动证据。
- 不改设计文档；I2 不单独设计条目；I5 左移策略（TODO 49）不在本设计实现；H3/TODO 50 不在本设计实现。
- 不在本任务中运行构建/测试、不修改源码/测试/lib、不 git commit/push。

### 1.4 设计原则

| 原则 | 落地要求 |
|---|---|
| 证据真实可复算 | 门禁从原始/结构化结果按 `value/threshold` 独立计算，不采信报告自述“通过”；失败/未执行/未映射不得默认通过 |
| 执行范围与用途分离 | `scope` 只表示运行范围；`purpose`/证据类型决定用途；未知用途不默认 global |
| 单一证据选择器 | 所有阶段/缺陷/GA 共用 `selectEvidence` + 统一 blocker 函数；同一逻辑只实现一次 |
| 按风险裁剪 | 优先看 NFR 优先级、风险域、缺陷影响面；`observational`、低风险局部、文档改动不触发重型流程 |
| 不做全员重型流程 | 易用性用人工走查+接受；可维护性用评审/架构测试；mutation 仅高风险可选；test-report 评审按需 |
| 向后兼容 | 新字段全部可选；旧 state/旧表/旧报告可加载；旧格式通过映射/警告迁移，不静默放行核心绕过 |
| 默认行为策略开关 | 新需求 `evidencePolicy.mode="v2"`；旧 state 缺省 legacy；v2 不得由 AI 降档，降档需真人 `acceptedItems` |
| 失败封闭 | 证据解析畸形/歧义、未知枚举、缺映射、未验证范围一律 fail-closed，不把“无法判断”当通过 |
| 不重复事实源 | NFR 适用性以 H3 记录为准；NFR-ID 以注册表/ledger 为准；TC 以冻结计划为准；证据以 state.evidence 为准；批次以 OPT-08 为准 |

---

## 2. 总体方案与流程

```
design (clarification / simple-design)
   ├─ H2 NFR-ID registry ── H3 applicability 16 类（记录 nfrId?）
   ├─ H4 test-plan 测量方案（NFR-ID / 场景 / 负载 / 环境 / 口径 / 阈值 / 执行映射）
   └─ H5 报告实测值 + NFR JSON 结果 ──▶ Evidence v2（purpose/measurement/envHash）
                                             │
                    ┌────────────────────────┼───────────────────────────┐
                    ▼                        ▼                           ▼
         selectEvidence / 统一规则    testCaseEvidenceBlockers     staleReviewBlockers
                    │                        │                           │
                    ▼                        ▼                           ▼
          nfrEvidenceBlockers     stageEvidenceBlockers        代码/测试评审有效性
          （H1/H4/H5/H7/H8）      （I3：dev/testing/GA 矩阵）   （I4：评审后差异）
                    │
                    ▼
         testing / GA / 缺陷验证 / 评审材料（同一 blocker 文案与错误码）
```

数据流：

1. **设计阶段**：H2 生成/解析 NFR-ID 并写入 ledger；H3 对 16 类适用性挑战确认；适用指标行带 `NFR-ID`、优先级、证据模式。H4 测试计划为每个必需适用 NFR 写可复现测量方案；H6 按风险域补强制字段。
2. **执行阶段**：`req_verify` 运行命令，记录 exitCode/日志/指纹；若输出结构化测试结果（JUnit/JSON/TAP/pytest/go test）按 OPT-07 解析；若为 nfr 槽位并输出 NFR JSON，按 H5 解析摘要/原始样本/环境哈希；`runBy`/执行上下文随证据写入。
3. **门禁阶段**：`stageEvidenceBlockers` 按矩阵选择当前指纹的 build/unit/functional/smoke/nfr；`nfrEvidenceBlockers` 逐适用 NFR 检查用途/有效性/实测值/环境/方案；`testCaseEvidenceBlockers` 逐 TC 检查 EV 有效性/映射/结论；I4 检查评审批准与当前 scope hash 是否一致；H7/I7 在缺陷 verify/fix 处复用同一选择器。
4. **GA/材料**：GA 复用 testing 矩阵与 `finalVerdict`（不写第二套正则）；评审材料展示 NFR 证据表、实测值/环境摘要、TC 映射、评审差异/重审要求；测试报告独立评审按风险触发。

---

## 3. 统一基础模型（跨条目共用，先定义一次）

### 3.1 `Evidence` v2 schema（`src/types.ts`，全部新增字段可选）

保持 `src/types.ts:200-218` 既有字段不变（id/kind/command/exitCode/durationMs/at/logPath/logHash/fingerprint/baseline/summary/scope/targets/defectId），新增：

```ts
export type EvidencePurpose =
  | "build" | "unit" | "functional" | "test" | "lint"
  | "nfr" | "smoke" | "targeted" | "environment" | "mutation";

/** 运行阶段语义；与 dev_start 的 baseline 标志不同：baseline=true 是基线运行，永远不作为通过证据。 */
export type VerifyPhase = "pre-fix" | "baseline" | "after";

export type ExecutionSource = "developer" | "tester" | "lead" | "human" | "unknown";

export interface EvidenceActor {
  role?: Role | string;        // 执行角色；未知旧记录为 undefined
  agent?: string;              // 当前会话/agent 标识
  sessionID?: string;
  source: ExecutionSource;     // 由角色/入口确定，不信任自由文本
}

export interface EvidenceExecutionContext {
  stage?: Stage;
  commandSlot?: VerificationCommandName; // build/unit/functional/lint/nfr/smoke/targeted/environment/mutation
  source: "req_verify" | "baseline" | "imported";
  sessionID?: string;
}

export interface EvidenceEnvironment {
  os?: string;                 // process.platform + os.release()
  arch?: string;
  runtime?: string;            // node / python / go / ...
  runtimeVersion?: string;
  toolVersions?: Record<string, string>;
  depsHash?: string;           // 锁文件/依赖清单规范化哈希
  scriptHash?: string;         // 测量脚本版本/文件哈希
  loadParams?: Record<string, string | number>; // 并发/数据量/输入分布/持续时间等
  dataSnapshotHash?: string;
  network?: "offline" | "restricted" | "online" | "unknown";
  summary?: string;            // 人类可读摘要（脱敏）
}

export type NfrAggregate = "mean" | "p95" | "p99" | "max" | "min" | "sum" | "ratio" | "count";

export interface NfrThreshold {
  operator: "<" | "<=" | ">" | ">=" | "==";
  value: number;
  unit: string;
}

/** state 中只存摘要；原始样本在 evidence/<EV>-nfr.json，按 rawPath/rawHash 校验。 */
export interface NfrMeasurementSummary {
  schemaVersion: 1;
  nfrId: string;
  scenario: string;
  metric: string;
  value: number;
  unit: string;
  aggregate: NfrAggregate;
  sampleCount: number;
  threshold: NfrThreshold;
  baselineValue?: number;
  baselineEvidenceId?: string;
  environmentHash: string;     // sha256:<64hex>，见 §3.4.2
  planHash: string;            // 当前 test-plan 测量行规范化哈希，见 §3.4.3
  selfVerdict?: "pass" | "fail";
  computedVerdict?: "pass" | "fail";
  rawPath?: string;            // 相对需求目录，默认 evidence/<EV>-nfr.json
  rawHash?: string;
  failureCount?: number;
}

export interface Evidence {
  // ...既有字段保持不变...
  /** 用途；新记录必写；缺省按 §3.2 旧字段规则推断，未知用途不默认 global。 */
  purpose?: EvidencePurpose;
  /** 运行阶段：pre-fix 仅用于 red-green 红灯证据；baseline/after 用于缺陷 NFR 同环境对比。 */
  phase?: VerifyPhase;
  /** 测试套件/框架标识（如 node:test、pytest、go test），用于聚合证明/归因。 */
  suite?: string;
  /** 该证据对应的 NFR-ID（可多个，如一次测量覆盖多个指标；精确匹配）。 */
  nfrIds?: string[];
  /** NFR 风险域/场景域（H4/H6，如 perf-capacity-cost、availability-reliability）。 */
  domain?: string;
  /** 该证据能映射到的 TC-ID（结构化解析或人工映射后写入；可多 TC 共享）。 */
  testCases?: string[];
  /** 执行者/上下文/来源；用于独立验证判定（H8/I9）。 */
  runBy?: EvidenceActor;
  execution?: EvidenceExecutionContext;
  /** 环境快照；state 只存摘要/哈希，完整原始输出在证据目录。 */
  environment?: EvidenceEnvironment;
  environmentHash?: string;
  /** NFR 实测值摘要（H5）；manual/review 型 NFR 不使用此字段伪造测量。 */
  measurement?: NfrMeasurementSummary;
  /** OPT-07 既有字段：结构化测试结果（JUnit/JSON/TAP/pytest/go test）摘要与完整结果文件。 */
  parsedSummary?: ParsedEvidence;
  parsedPath?: string;
  /** OPT-07 既有字段：同槽位+同指纹第几次执行、重跑分类、flaky 标记。 */
  attempt?: number;
  rerunReason?: string;
  rerunCategory?: RerunCategory;
  flaky?: boolean;
  /** I9 扩展：test-instability 进一步归因为产品/测试脚本；环境/配置沿用 rerunCategory。 */
  flakyCause?: "environment" | "product" | "test-script";
  /** 缺陷/批次绑定（OPT-08 已有 batchId/coveredDefects；defectId 已有单数，补多缺陷）。 */
  defectIds?: string[];
  batchId?: string;
  coveredDefects?: string[];
  /** 记录时工作区是否 dirty；最终测试证据应为 false，baseline/开发中证据允许 true。 */
  dirty?: boolean;
}
```

说明：

- `purpose` 是**用途**，`scope` 是**运行范围**；`kind` 保留历史命令槽位名，不新增第二套 kind 常量。`VerificationCommandName` 在 `src/types.ts:304-311` 增加可选 `"environment"`、`"mutation"`（仅测试计划声明/高风险可选时配置，不进入默认基线，见 §4.3/§4.13；`req_config` schema 同步）。
- `Evidence.defectId` 保留（已有），新代码使用 `defectIds` 规范化（单值时两者同步写入），选择器合并读取。
- 写入仍走 `src/service/dev.ts:92` 的 `runConfiguredCommands` 与 `src/store.ts:173` 的 `withState`；不新增旁路写 state。
- 旧 state 无需迁移；所有新增字段可选。

### 3.2 用途/范围分离与 legacy 推断

**规则：`scope` 永不能单独决定用途。** `EvidencePurpose` 是选择器的第一维度；`scope` 只在同一用途内部区分局部/全局运行。`scope="global"` 的 build/lint/nfr/smoke 不得当作 functional/test 全局回归；`purpose="functional"` 且 `scope="global"` 才可能满足缺陷/阶段全局功能回归，且还需满足目标指纹/测试套件/结构化结果等条件。

`effectivePurpose(ev)`（`src/evidence-model.ts`）：

```ts
export function effectivePurpose(ev: Pick<Evidence, "purpose" | "kind">): EvidencePurpose | "unknown" {
  if (ev.purpose && EVIDENCE_PURPOSES.includes(ev.purpose)) return ev.purpose;
  switch (ev.kind) {
    case "build": case "unit": case "functional": case "test":
    case "lint": case "nfr": case "smoke": case "targeted":
    case "environment": case "mutation":
      return ev.kind;
    default: return "unknown"; // 未知/空 kind 不得默认为 functional 或 global（修复 TODO 34/A5.2）
  }
}
```

`effectiveScope(ev)`：

```ts
export function effectiveScope(ev: Pick<Evidence, "scope" | "kind">): VerifyScope | "other" {
  if (ev.scope === "targeted" || ev.scope === "global") return ev.scope;
  if (ev.kind === "targeted") return "targeted";
  if (ev.kind === "functional" || ev.kind === "test") return "global"; // 旧记录兼容
  return "other"; // build/unit/lint/nfr/smoke/未知不推定 global
}
```

兼容对照：

| 旧记录 | 新解释 | 是否可满足 |
|---|---|---|
| `kind=functional, scope=undefined` | purpose=functional，scope=global | 旧 functional 等价；仍需当前指纹/exit=0/非 baseline |
| `kind=test, scope=undefined` | purpose=test，scope=global | 可作为功能测试证据；I6/阶段矩阵接受 |
| `kind=build, scope=global` | purpose=build，scope=global | 只满足 build 要求，**不**满足 functional/缺陷全局回归 |
| `kind=nfr, scope=global` | purpose=nfr，scope=global | 只满足 nfr 要求，不满足缺陷/阶段功能回归 |
| `kind=smoke, scope=global` | purpose=smoke，scope=global | 只满足 smoke；不满足全局功能回归 |
| `kind=undefined, scope=undefined` | purpose=unknown，scope=other | 不满足任何门禁；不再默认 global（TODO 34） |
| `kind=targeted` / `scope=targeted` | purpose=targeted，scope=targeted | 只满足 targeted；不能替代全局 |
| `scope="global"` 但 kind 不在白名单/未配置 | purpose 未知或不允许 | 拒绝；缺陷全局证据白名单由 `STAGE_EVIDENCE_MATRIX`/测试计划声明决定 |

**缺陷全局回归白名单**（I2 并入 TODO 34 的接口）：`functional`/`test`，或测试计划中显式登记为全局套件且结构化结果证明覆盖全部必需 TC 的 `targeted`（仅当计划声明 `suite=full` 且不是局部 targets）；`build`/`lint`/`nfr`/`smoke`/`mutation`/`environment` 标 `global` 一律不满足。批量全局证据通过 OPT-08 的 `batchId`/`coveredDefects` 绑定缺陷集合，并记录套件清单 `Evidence.suite`/`testCases`。

**legacy 不默认 global**：`src/service/dev.ts:438-448` 的旧 `evidenceScope` 返回 `global` 的“两个字段都缺失”分支删除；TODO 34 同步修改 `targetCovers` 为 `tcIdMatches`（精确 token，复用 `src/test-tc-map.ts`），本设计不复制匹配器。

### 3.3 结构化测试结果适配器（复用 OPT-07，不重写）

`EvidenceAdapter`/`ParsedEvidence` 以 OPT-07 §4.7.1 为准：

```ts
// src/evidence-adapters.ts（OPT-07 已定义，直接复用）
export interface ParsedCase {
  id: string; name: string; status: "passed" | "failed" | "skipped";
  durationMs?: number; file?: string; failureMessage?: string;
}
export interface ParsedEvidence {
  format: "junit" | "json" | "tap" | "pytest" | "go-test-json";
  total: number; passed: number; failed: number; skipped: number;
  cases: ParsedCase[]; truncated?: boolean;
  reliable: boolean; parseIssues: string[]; parsedAt: string;
  /** 扩展（可选）：聚合套件/阶段证明；只有能明确输出阶段结果的 runner 才填。 */
  phases?: Array<{ slot: VerificationCommandName; status: "passed" | "failed" | "skipped"; suite?: string }>;
}
export interface EvidenceAdapter {
  id: Exclude<EvidenceFormat, "auto" | "none">;
  detect(text: string): boolean;
  parse(text: string): ParsedEvidence;
}
```

约定：

- 适配器顺序/格式选择/`state.config.evidenceFormat`/`evidenceFormats` 完全沿用 OPT-07；新模块只消费 `Evidence.parsedSummary/parsedPath`，不另写解析器。
- 畸形/歧义 fail-closed：`reliable === false` 时门禁不得采信计数；`ERR-EVID-004`（OPT-07 既有）或 `ERR-EVID-031`（选择器拒绝）阻断，不允许 `exitCode=0` 掩盖。
- `failed>0 && exitCode===0` → `ERR-EVID-002`（既有）；报告称通过但结构化 case 为 failed/skipped → `ERR-EVID-022`（TODO 47）。
- `mapCasesToTestCases(parsed, tcIds)` 的匹配从子串改为精确 token `tcIdMatches`（TODO 34/47 共用），禁止 `TC-0010` 匹配 `TC-001`。
- 目标 TC 证据若没有结构化 `parsedSummary`，必须使用报告中的“证据映射/说明”人工映射；本设计 `testCaseEvidenceBlockers` 复用该规则，不新增第二套人工映射。

### 3.4 NFR 测量 JSON、环境哈希与新鲜度

#### 3.4.1 零依赖 NFR 测量结果格式（原始文件/日志）

```json
{
  "schemaVersion": 1,
  "nfrId": "NFR-001",
  "scenario": "query-1k-records",
  "metric": "response_time_ms",
  "value": 183,
  "unit": "ms",
  "aggregate": "p95",
  "sampleCount": 30,
  "samples": [181, 183, 179, 190],
  "threshold": { "operator": "<", "value": 200, "unit": "ms" },
  "baselineValue": 175,
  "baselineEvidenceId": "EV-012",
  "environmentHash": "sha256:...",
  "verdict": "pass"
}
```

- `samples` 可选；原始文件保留完整样本/报告（`evidence/<EV>-nfr.json`，state 只存 `measurement` 摘要 + `rawHash`）；解析时计算原始文件 hash，`samples` 不进 state。
- JSON 从 `req_verify(names=["nfr"])` 的证据日志/命令输出或显式 `NFR_RESULT_FILE` 读取；解析失败/字段缺失/类型错误/未知 `schemaVersion` → `ERR-NFR-045`（fail-closed），并阻断通过结论。`exitCode!==0` 一律不能作为达标证据。
- 结果必须包含 `nfrId`（精确匹配）、`scenario`、`metric`、`value`、`unit`、`aggregate`、`sampleCount`、`threshold`、`environmentHash`；`threshold.operator`/`value`/`unit`、`aggregate`、`sampleCount` 必须与当前测试计划行一致（H4），否则 `ERR-NFR-046/048`。
- 插件独立计算：`compare(value, operator, threshold)` 得到 `computedVerdict`；`selfVerdict`/`exitCode` 仅辅助。`selfVerdict` 与计算不一致、报告结论与计算不一致、`exitCode=0` 但值超阈值 → 阻断（`ERR-NFR-023/025/027`、`ERR-EVID-002`）。单位只接受固定换算表（ms↔s、bytes↔KB/MB、%），不支持的一律报错，不做猜测。
- 最小样本/聚合口径由 H4 风险域规则决定（§4.3）；默认性能/容量/资源：`mean/max` 至少 5 个样本、`p95` 至少 20、`p99` 至少 100（测试计划可说明理由并由真人 `acceptedItems:["nfr-samples:<NFR-ID>"]` 接受低于默认的最小样本；仅声明不验证，不能静默降低）。

#### 3.4.2 `environmentHash` 定义

```ts
export function computeEnvironmentHash(input: {
  env: EvidenceEnvironment;
  planEnvTokens: string;       // H4 计划行「环境」列规范化文本
  planLoadTokens: string;      // H4 计划行「工作负载与数据」规范化文本
}): string {
  return "sha256:" + sha256(canonicalJson({
    os: input.env.os ?? "unknown",
    arch: input.env.arch ?? "unknown",
    runtime: input.env.runtime ?? "unknown",
    runtimeVersion: input.env.runtimeVersion ?? "unknown",
    toolVersions: sortObject(input.env.toolVersions ?? {}),
    depsHash: input.env.depsHash ?? "",
    scriptHash: input.env.scriptHash ?? "",
    network: input.env.network ?? "unknown",
    loadParams: sortObject(input.env.loadParams ?? {}),
    dataSnapshotHash: input.env.dataSnapshotHash ?? "",
    planEnvTokens: input.planEnvTokens,
    planLoadTokens: input.planLoadTokens,
  }));
}
```

- 覆盖：OS/arch、运行时与版本、关键依赖（锁文件/依赖清单 hash）、测量脚本版本、负载生成参数、数据快照、网络条件、H4 计划的环境/负载关键字段。
- 插件在 `req_verify` 执行 nfr 时采集自身可观察的运行时/依赖/脚本快照，并与命令输出结果中的 `environmentHash` 比对；同时把当前计划行的环境/负载规范化后参与重算。任何一项变化 → 旧证据不满足当前新鲜度（`ERR-NFR-024`）。
- 环境不可复现或数据快照无法稳定哈希时，不能伪造稳定 hash；测试计划必须说明并获得评审/真人接受（`ERR-NFR-048`），或改用 `review/manual` 证据模式（不能把不稳定测量写成自动达标）。

#### 3.4.3 `planHash` 与新鲜度

- `planHash` = 当前 test-plan §3 该 NFR-ID 行的规范化字段（`NFR-ID/场景/工作负载与数据/环境/测量口径/阈值与基线/执行映射/证据与判定`）哈希。计划修改任一字段 → `planHash` 改变，旧 NFR 证据失效（`ERR-NFR-024`）。
- 证据新鲜度四要素：`fingerprint === 当前代码指纹`、非 `baseline`、`planHash` 当前、`environmentHash` 当前；另加 `purpose/kind` 匹配、exit=0、`nfrIds` 包含该 NFR-ID、实测值独立复算通过。仅比较代码指纹不够（H5）。
- 同一 `nfrId + scenario + planHash + environmentHash` 的全部尝试都保留；选取**最后一次尝试**判定，若最后一次失败/未分类，不得用更早的一次“通过”覆盖（禁止 best-of-N，见 §4.6/§4.14）。失败尝试必须带 `rerunReason`/`rerunCategory`（OPT-07）或已在报告记录并获接受，否则门禁阻断。

#### 3.4.4 manual/review 证据

- 非自动化 NFR（易用性走查、合规签字、结构评审）允许 `review`/`manual` 证据模式：报告行 `证据ID` 引用 `REVIEW:<stage>:<reviewCycle/提交标识>` 或已 resolved 的 `ESC-xxx`，不得伪造一个 nfr 命令/EV。
- `review` 必须指向当前交付件/评审周期内的具体评审记录（review stage、reviewer、artifactHash/inputDigest 可核）；`manual` 必须指向 resolved 且 `acceptedItems` 精确接受 `nfr:<NFR-ID>:manual` 的真人接受。缺引用或引用过期 → `ERR-NFR-028`。
- 这类指标不要求 `Evidence.purpose="nfr"`；H1 按 H4/H3 的 `evidenceMode` 分支，不强制自动 EV。

### 3.5 统一证据选择器与门禁 API（`src/evidence-select.ts` / `src/evidence-gates.ts`）

```ts
// src/evidence-select.ts
export interface EvidenceCriterion {
  purpose: EvidencePurpose | EvidencePurpose[];
  scope?: VerifyScope | "any";
  fingerprint?: string;            // 缺省取当前指纹；undefined 时由调用方处理
  after?: string;                  // ISO 时间下界（缺陷修复后/某轮次）
  nfrId?: string;                  // 精确 nfrIds 匹配
  tcId?: string;
  defectId?: string;
  batchId?: string;
  requireParsed?: boolean;         // 要求 parsedSummary.reliable===true
  requireMeasurement?: boolean;    // 要求 measurement 且独立复算通过
  planHash?: string;
  environmentHash?: string;
  allowPhase?: VerifyPhase[];      // 默认排除 pre-fix/baseline 作为通过证据
  mustBeTester?: boolean;          // H8 独立验证
  allowBaseCommit?: boolean;
}
export interface EvidenceSelection {
  selected?: Evidence;             // 最新且满足全部条件的证据
  candidates: Array<{ evidence: Evidence; admitted: boolean; reasons: string[] }>;
  blockers: EvidenceBlocker[];
}
export interface EvidenceBlocker { code: string; severity: "error"; message: string; location?: string; }

export function selectEvidence(state: RequirementState, criterion: EvidenceCriterion, ctx?: {
  currentFingerprint?: string; currentEnvironmentHash?: string; plan?: NfrPlanContext;
}): EvidenceSelection;

/** 纯选择器：只判断单个证据是否满足条件，供所有 blocker 复用。 */
export function checkEvidence(ev: Evidence, criterion: EvidenceCriterion, ctx: EvidenceContext): { ok: boolean; reasons: string[] };
export function effectivePurpose(ev: Pick<Evidence, "purpose" | "kind">): EvidencePurpose | "unknown";
export function effectiveScope(ev: Pick<Evidence, "scope" | "kind">): VerifyScope | "other";
export function evidenceRunByIsTester(ev: Evidence): boolean;
export function evidenceIsFresh(ev: Evidence, currentFingerprint: string | undefined, opts?: { allowDirty?: boolean }): boolean;
```

通用规则（所有 blocker 共用，禁止复制）：

1. **存在性**：必须找到满足条件的 EV；没有 → `ERR-EVID-030`/具体域码。
2. **身份/用途**：`effectivePurpose` 必须匹配；借用 build/functional EV、lint/smoke 伪装全局等 → `ERR-EVID-031`。
3. **有效性**：`baseline !== true`、`exitCode === 0`、`fingerprint === 当前代码指纹`、非 `dirty`（最终证据）、`after`（若有）之后、当前 `planHash`/`environmentHash`（NFR）；失败/基线/旧指纹 → `ERR-EVID-032`/`ERR-NFR-021`。
4. **结构化结果**：有 `parsedSummary` 时 `reliable===true`；`failed>0` 不能通过；结构化 failed/skipped 与报告“通过”矛盾 → `ERR-EVID-022`；无结构化结果按人工映射/legacy 规则。
5. **最新尝试**：同一 `purpose+scope+slot+targets+fingerprint` 取最新一次；最新失败/未分类不得用更早通过覆盖；全部尝试保留在 state。
6. **人工接受**：仅 `required`/manual/review/未执行等允许的路径可走 resolved+`acceptedItems` 精确接受；`release-blocker` 的未达标/缺证据不接受普通风险豁免（H3）。
7. **未知不默认**：未知 purpose/kind/scope/枚举、缺失结构字段 → 不通过，不默认 global/通过。

门禁 API（按域拆分，但都调用选择器）：

```ts
// 阶段证据矩阵（I3）：development/testing/ga_analysis/ga
export function stageEvidenceBlockers(
  state: RequirementState, stage: Stage,
  ctx?: { currentFingerprint?: string; plan?: NfrPlanContext; now?: string },
): EvidenceBlocker[];

// NFR 证据（H1/H4/H5/H7/H8）：testing/GA/缺陷验证共用
export function nfrEvidenceBlockers(
  state: RequirementState, reportMarkdown: string, currentFingerprint: string | undefined,
  ctx?: { planMarkdown?: string; plan?: NfrPlanContext; forDefectId?: string; now?: string },
): EvidenceBlocker[];

// TC 证据（I1 / TODO 47，签名以隔离设计 §3.4.3 为准）
export function testCaseEvidenceBlockers(input: TestCaseEvidenceInput): {
  errors: string[]; warnings: string[]; verdicts: TcEvidenceVerdict[];
  finalVerdict: "pass" | "fail";
};

// 缺陷 NFR 重验（H7）
export function defectNfrEvidenceBlockers(
  state: RequirementState, defect: Defect, currentFingerprint: string | undefined,
  ctx?: { plan?: NfrPlanContext; now?: string },
): EvidenceBlocker[];

// 评审后变更（I4）
export function staleReviewBlockers(
  state: RequirementState, targetStage: "testing" | "ga_analysis" | "ga",
  ctx?: { currentFingerprint?: string; testCodeFingerprint?: string },
): EvidenceBlocker[];

// red-green（I7）
export function redGreenBlockers(state: RequirementState, defect: Defect, ctx?: {
  currentFingerprint?: string; plan?: NfrPlanContext;
}): EvidenceBlocker[];

// H8 独立验证/仅证据汇总
export function independentVerificationBlockers(state: RequirementState, reportMarkdown: string): EvidenceBlocker[];
```

入口分工：

- `validateTestReport` 负责报告结构/三方一致/严格结论/TC 证据单元校验，返回 `data.finalVerdict`；需要当前指纹/计划时由 `validateArtifact(kind, content, state, options)` 传入（新增可选 `options?: { currentFingerprint?: string; plan?: NfrPlanContext }`，旧调用方不传仍兼容）。
- `gates.ts` 的 `canAdvance` 调用 `stageEvidenceBlockers`、`nfrEvidenceBlockers`、`staleReviewBlockers`、`redGreenBlockers`（缺陷处）；不直接读日志/做正则。
- `service/dev.ts` 的 `req_defect(fix/verify)` 调用 `redGreenBlockers`/`defectNfrEvidenceBlockers`/`defectBatch`（OPT-08）；`service/ga.ts` 复用同结果，不复制规则；`review-input.ts` 展示 blockers 而不重新判断。
- `nfrApplicabilityRecordFor`/`nfrEvidenceIndicatorsFor`（H3）作为输入：零适用 → 空 NFR 要求；`review` 模式 → 不要求自动 nfr EV，但要评审记录；`observational` → 记录不阻断；`release-blocker`/`required` 按 H1/H4/H5 校验。H3 先落地时接口见其 §3.7；H2 落地后返回 NFR-ID，本设计直接消费，不兼容两套文本匹配。

### 3.6 模块划分、错误码与策略开关

#### 3.6.1 模块职责与行数控制

| 模块（新增/扩展） | 职责 | 依赖方向 |
|---|---|---|
| `src/types.ts`（扩展） | Evidence v2/Defect 扩展/NFR ledger/verificationSummary/review stamps | 无业务依赖 |
| `src/evidence-model.ts`（新，≤220 行） | 枚举、`effectivePurpose/Scope`、legacy 推断、canonical JSON/hash、单位换算、严格结果枚举 | 仅 types/util |
| `src/evidence-adapters.ts`（OPT-07） | JUnit/JSON/TAP/pytest/go-test-json 解析；`reliable` fail-closed | types |
| `src/nfr-registry.ts`（新，≤260 行） | NFR-ID 解析/ledger/唯一/复用检查、NFR 行查找、`NfrRef` 映射（H2） | types/design-registry |
| `src/nfr-plan.ts`（新，≤260 行） | H4 计划 §3 测量行解析/字段校验/风险域应用、TC/槽位映射 | nfr-registry/evidence-model |
| `src/nfr-measurement.ts`（新，≤280 行） | H5 JSON 解析、独立 verdict、threshold/单位/样本校验、摘要/原始样本 hash | evidence-model/nfr-plan |
| `src/nfr-domains.ts`（新，≤220 行） | H6 风险域 profile 与字段规则（单一来源） | constants/types |
| `src/evidence-select.ts`（新，≤260 行） | 统一选择器/有效性/最新尝试/人工接受引用 | evidence-model |
| `src/stage-evidence.ts`（新，≤200 行） | `STAGE_EVIDENCE_MATRIX`、聚合证明、缓存/nextActions 视图（I3） | evidence-select |
| `src/evidence-gates.ts`（新，≤360 行） | `nfrEvidenceBlockers`/`stageEvidenceBlockers`/`defectNfrEvidenceBlockers`/`redGreenBlockers` 组装 | evidence-select/stage-evidence/nfr-* |
| `src/review-staleness.ts`（新，≤240 行） | 评审批准 scope hash/变更分类/scoped 重审判定（I4） | git/review-scope/change-batch |
| `src/test-evidence.ts`（TODO 47） | TC↔EV 校验；本设计只接 H1/严格枚举，不重写 | evidence-model/adapters/nfr-measurement |
| `src/test-tc-map.ts`（TODO 47） | TC 精确匹配/扫描；`targetCovers` 复用其 `tcIdMatches` | fs |
| `src/test-determinism.ts`（新，≤220 行） | I9 计划确定性字段、基线失败签名、失败归因、flaky 分类 | evidence-model/adapters |
| `src/validation.ts`（扩展） | 模板解析改为按 ID/结构化表；替换文本 includes 与子串结论；调用门禁纯函数 | nfr-*/evidence-model |
| `src/gates.ts`（扩展） | 门禁调用统一 blocker；不再自建 EV 存在性/NFR 分支 | evidence-gates |
| `src/service/dev.ts`（扩展） | `req_verify` phase/purpose/runBy/measurement/重复 attempt；缺陷 scope 确认/red-green | evidence-gates/nfr-* |
| `src/service/review.ts`/`review-input.ts`（扩展） | 评审 scopeHash 记录、后置重审材料、test-report 按需评审（I4） | review-staleness |
| `src/service/ga.ts`（扩展） | GA 复用 finalVerdict/证据矩阵/上线后闭环，不写第二套规则 | validation/gates |
| `src/constants.ts`（扩展） | 模板列、检查项、简报范围；不复制业务规则 | nfr-domains 只读 profile 文本 |
| `src/design-registry.ts`（扩展） | 增加 `NFR` kind/抽取 NFR-ID；注册表仍是设计条目唯一来源 | 无 service 反向依赖 |
| `src/service/common.ts`/`roles.js`/`index.js`（扩展） | 展示/指令/schema；不实现判断逻辑 | 调用 gates/helpers |

依赖方向：`types/util ← evidence-model ← adapters/nfr-registry/nfr-plan/nfr-domains ← nfr-measurement/test-evidence ← evidence-select/stage-evidence ← evidence-gates/review-staleness/test-determinism ← gates/validation/services`。禁止低层 import 高层（例如 `nfr-measurement` 不得 import `gates`）；同一规则只在一个模块实现（如 `tcIdMatches` 只在 `test-tc-map.ts`；`RerunDecision` 只用 OPT-07）。

#### 3.6.2 错误码新增表（`ERR-` 前缀；避开已有/预留）

| 域 | 码 | 触发 | 主要位置 |
|---|---|---|---|
| EVID | `ERR-EVID-030` | 缺少满足阶段/用途的当前有效证据 | evidence-gates/stage-evidence |
| EVID | `ERR-EVID-031` | 证据用途/kind 不匹配或不可用于该要求（借用 build/functional、global 标非功能命令、未知 kind） | evidence-select |
| EVID | `ERR-EVID-032` | 证据为 baseline/失败/旧指纹/dirty/早于下界/最新尝试失败 | evidence-select |
| EVID | `ERR-EVID-033` | 聚合证明无效：functional 声称包含 build/unit 但配置/结构化 phases 不满足 | stage-evidence |
| EVID | `ERR-EVID-034` | red-green 修复前证据缺失/无效/测试在未修复代码未失败却声称红灯 | red-green |
| EVID | `ERR-EVID-035` | red-green 修复后未命中同一复现 TC/断言删除/测试被替换或绕过 | red-green |
| EVID | `ERR-EVID-036` | 执行上下文/`runBy`/dirty 等来源信息缺失或与入口不符（H8/I9） | evidence-model |
| EVID | `ERR-EVID-037` | 重跑/尝试未分类、隐藏失败证据或丢弃尝试（best-of-N 辅助） | evidence-select/test-determinism |
| NFR | `ERR-NFR-020` | testing/GA/缺陷缺适用 NFR 证据或报告行无效 | nfrEvidenceBlockers |
| NFR | `ERR-NFR-021` | nfr EV 为 baseline/失败/旧指纹/非 nfr purpose/非当前代码 | nfrEvidenceBlockers |
| NFR | `ERR-NFR-022` | nfr EV 的 nfrId 与报告行/适用集不一致或未知 | nfrEvidenceBlockers |
| NFR | `ERR-NFR-023` | 缺实测值摘要/实测值超阈值/独立复算失败 | nfr-measurement/blocker |
| NFR | `ERR-NFR-024` | environmentHash/planHash 过旧或与当前环境/测量方案不一致；原始样本缺失/hash 不符（H4/H5） | nfr-measurement/evidence-select |
| NFR | `ERR-NFR-025` | 自述 verdict、threshold、aggregate、sampleCount 与独立复算/计划矛盾 | nfr-measurement |
| NFR | `ERR-NFR-026` | 报告 §4 表头/行格式不符合当前模式（legacy 可 warning） | validation |
| NFR | `ERR-NFR-027` | NFR 结论否定/缺失/与独立复算不一致（禁止 `/通过/` 子串） | validation |
| NFR | `ERR-NFR-028` | manual/review NFR 缺评审记录/真人接受引用或引用过期 | evidence-gates |
| NFR | `ERR-NFR-029` | release-blocker/required 缺有效证据且无允许的真人接受（release-blocker 普通豁免不接受） | evidence-gates |
| NFR | `ERR-NFR-030` | NFR-ID 缺失/非法/重复；指标行与适用性矛盾 | nfr-registry/validation |
| NFR | `ERR-NFR-031` | enforced 需求 NFR 表缺 `NFR-ID` 列/旧格式未迁移 | nfr-registry |
| NFR | `ERR-NFR-032` | 同类别指标名重复/歧义名（跨类别同名 warning） | nfr-registry |
| NFR | `ERR-NFR-033` | 复用已 retired 的 NFR-ID/无 CR 改 ID 类别 | nfr-registry |
| NFR | `ERR-NFR-034` | NFR-ID 追踪链缺 P1 设计响应/P2 实现/计划/报告/TC 映射 | validation/nfr-registry |
| NFR | `ERR-NFR-035` | 引用了注册表中不存在/未适用/孤儿的 NFR-ID | validation |
| NFR | `ERR-NFR-040` | H4 测量方案必备字段缺失/占位 | nfr-plan |
| NFR | `ERR-NFR-041` | 性能/容量/资源类缺负载/环境/样本/聚合/预热/重复口径 | nfr-plan |
| NFR | `ERR-NFR-042` | 可靠性类缺故障注入/恢复目标/数据完整性判定 | nfr-plan |
| NFR | `ERR-NFR-043` | 安全/隐私/合规类缺负面/反证场景或人工合规确认 | nfr-plan |
| NFR | `ERR-NFR-044` | 执行映射无效（TC/槽位/工具/证据模式）或 required 优先级缺测量方案 | nfr-plan |
| NFR | `ERR-NFR-045` | NFR 测量 JSON 形态/schema 非法 | nfr-measurement |
| NFR | `ERR-NFR-046` | threshold 操作符/单位/值与计划不一致或不支持的单位 | nfr-measurement |
| NFR | `ERR-NFR-047` | 独立复算结果为 fail（含 exit=0 但值超阈值） | nfr-measurement |
| NFR | `ERR-NFR-048` | sampleCount/aggregate 低于规则或不一致、原始样本缺失/size/hash/脱敏规则失败 | nfr-measurement |
| NFR | `ERR-NFR-049` | NFR 结果环境声明不完整/不可复现且未转 review/manual/接受 | nfr-measurement |
| NFR | `ERR-NFR-050` | 缺陷 `affectedNfrIds` 缺失/未由测试确认（需重验时） | defectNfr |
| NFR | `ERR-NFR-051` | 缺陷 affectedNfrIds 未知/不属于适用集/无依据删除或缩窄 | defectNfr |
| NFR | `ERR-NFR-052` | 性能/资源缺陷缺同环境基线或修复后值；环境不可比 | defectNfr |
| NFR | `ERR-NFR-053` | 回归预算缺失/超预算 | defectNfr |
| NFR | `ERR-NFR-054` | best-of-N/丢弃失败尝试/未分类重跑 | defectNfr |
| NFR | `ERR-NFR-055` | release-blocker NFR 仅开发自测且未按 IMP-0047 标记/授权 | independentVerification |
| NFR | `ERR-NFR-056` | 仅证据汇总缺裁剪范围/授权 ESC/残余风险，或声称等同独立验证通过 | independentVerification |
| NFR | `ERR-NFR-057` | 高风险 NFR 的 GA 上线后监控/告警阈值/观察期/回滚条件缺失（可被对应 acceptedItems 接受） | ga/postRelease |
| REV | `ERR-REV-040` | 评审批准过期：scopeHash 与当前不一致且无有效重审/批次处置 | review-staleness |
| REV | `ERR-REV-041` | 需要 scoped-diff/完整重审但缺重审提交或增量材料 | review/staleness |
| REV | `ERR-REV-042` | 高风险 test-report 需要独立评审而未提交/未批准 | testing/GA |
| TEST | `ERR-TEST-040` | v2 测试计划缺「执行环境与确定性」结构化记录（I9） | test-determinism |
| TEST | `ERR-TEST-041` | 报告失败归因（既有/新增/已修复）与基线/结构化结果不一致 | test-determinism |
| TEST | `ERR-TEST-042` | flaky/quarantine/无限重试未登记分类或未获接受即静默消除 | test-determinism |
| TEST | `ERR-TEST-043` | v2 可执行 TC 计划列缺失/格式非法/定位与代码映射矛盾（I6） | validation/test-tc-map |
| CFG | `ERR-CFG-030` | 新增配置（aggregates/environment/mutation/nfrGuidance）非法值或对 v2 静默降档未授权 | config/gates |

占用与冲突说明：

- 既有/已设计占用：`ERR-EVID-001..005`（OPT-07）、`ERR-EVID-020..023`（TODO 47）、`ERR-TEST-020..032`（TODO 44～49）、`ERR-NFR-001..019`（TODO 50）、`ERR-NFR-020..029/030..039/040..049`（H3 为本设计预留）、`ERR-REV-030/031`（TODO 50）、`ERR-CFG-020`（TODO 44～49）。本表只新增上述号段，**不复用/不改义**；合入时若并行分支已占用某号，按域内下一可用号顺延并同步文档。
- 所有新文案以 `[ERR-...]` 开头便于定位；OPT-02 落地后统一进 `ISSUE_CODES`/`pushIssue`，`errors` 文本兼容层不变。错误码不得占用 `NFR-001`/`TC-001`/`UI-001` 等实体 ID 形态；测试断言 code 必须匹配 `^ERR-[A-Z]+-\d{3}$`。

#### 3.6.3 默认行为策略与兼容开关

```ts
// src/types.ts，RequirementState 新增可选
export interface EvidencePolicy {
  mode: "legacy" | "v2";
  /** 仅记录生效时间/授权来源；不存 AI 自评的“已降档”。 */
  effectiveAt?: string;
  authorizedBy?: string;
  escalationId?: string;
}
```

- 新需求（`createRequirementState`，`src/store.ts:228`）写 `evidencePolicy: { mode: "v2" }`（若实施时已有 `testDesignIsolation`/`nfrApplicabilityMode`，三者同为 enforced/v2；不新增多套互斥开关，路径按各自设计执行）。
- 旧 state 缺省 = `legacy`：字段仍可选、旧表/旧报告可加载。**安全底线规则不因 legacy 关闭**：NFR/TC 所引 EV 必须存在/非 baseline/exit=0/当前指纹/用途匹配；否定结论不得判通过；testing/GA 当前指纹 build/unit/functional 必查；I4 评审后变更必查（旧批准用 `codeFingerprint/testCodeFingerprint` 兜底）。只有**新格式/新流程要求**（NFR-ID 列、H4 八列测量方案、H5 JSON 独立复算、I6 可执行列、I9 确定性记录、H8 独立验证）在 `v2`/对应 enforced 开关下强制；legacy 给出 warning 与迁移指引。
- v2 不得由 AI 降档为 legacy；降档必须有 resolved 且 `acceptedItems` 含 `policy:evidence-v2-downgrade` 的真人裁决（`ERR-CFG-030`），并记录审计事件；升级到 v2 可由主控以记录原因的方式触发。
- 与 H3/test-design-isolation 的开关优先级：`nfrApplicabilityMode="enforced"` 时 H3 的 16 类表/零适用规则生效；`testDesignIsolation="enforced"` 时 TODO 45/46/47 的 TDP/冻结/TC 身份规则生效；本设计 `evidencePolicy.mode="v2"` 时本设计的新格式/新流程生效。新需求三者齐全；不要用一个开关关闭另一个。

---

## 4. 逐条目设计

### 4.1 H1（TODO 51）NFR 证据门禁统一（P0）

#### 目标

每个适用 NFR（优先 NFR-ID；legacy 指标映射）必须有匹配的有效证据：存在、`purpose=nfr`、非 baseline、exit 0、当前代码指纹、当前测量方案/环境、对应 nfrId、有实测值并按阈值独立复算通过；借用 build/functional EV、失败/旧指纹/baseline EV、nfrId 不一致、超阈值均阻断。testing/GA/缺陷验证复用 `nfrEvidenceBlockers`。

#### 现状定位

- `src/validation.ts:3199-3216`：NFR 结果只做指标文本 `includes` + 章节正则 `/(通过|达标|pass|passed)/`；`src/validation.ts:3218-3221` 最终结论 `/PASS|通过/`；`:2369-2377` `executionOutcome` 无否定/未知处理。
- `src/gates.ts:486-504`：只查 NFR 章节 `EV-\d{3}` 在 state 中存在，接受任何 kind/baseline/失败/旧指纹；`:218-240` `evidenceFingerprint` 只看 kind/最新记录。
- `src/service/dev.ts:639-676`：缺陷 NFR 检查较严（kind/exit/fingerprint/after）但只存在性，没有 nfrId/实测值/环境；testing/GA 不复用它。
- 模板 `src/constants.ts:1123-1128` 报告 §4 只有 4 列；`src/constants.ts:914-919,1014-1019` 计划 §3 只有 4 列。

#### 方案与接口

```ts
// src/evidence-gates.ts
export function nfrEvidenceBlockers(
  state: RequirementState,
  reportMarkdown: string,
  currentFingerprint: string | undefined,
  ctx?: { planMarkdown?: string; plan?: NfrPlanContext; forDefectId?: string; now?: string },
): EvidenceBlocker[] {
  // 1) 适用集合：H3 nfrEvidenceIndicatorsFor(state)（零适用=[]）；legacy 回退 nfrIndicatorsFor(state)
  // 2) 读取 NFR 行/优先级/证据模式：nfrApplicabilityRowsFor(state) 或 legacy 表行（§7.2/§6.2）
  // 3) 解析报告 §4 行：NFR-ID | 实测值/分布 | 基线值/差值 | 阈值 | 环境摘要 | 证据ID | 结论
  //    每适用 NFR 必须恰好一行（同一 NFR-ID 重复 error）；多行/缺失 error
  // 4) 每行按 mode 分支：
  //    automated: 必须 EV；selectEvidence({purpose:"nfr", nfrId, requireMeasurement:true, ...})
  //               + H5 evaluateNfrMeasurement(ev.measurement, planRow, env) 复算
  //    review/manual: 不要求自动 EV；校验 REVIEW/ESC 引用与接受（§3.4.4）
  //    observational: 记录/检查趋势；无有效证据不阻断（优先级规则，H3）
  // 5) 结论严格解析：pass={PASS,通过,达标}; fail={FAIL,未通过,不通过,未达标,失败}; 其他 error
  //    禁止子串：未通过/不通过/未达标不能含“通过”而放行
  // 6) 汇总返回；错误 locator 指向 NFR-ID/EV/行
}
```

校验矩阵（每适用 NFR）：

| 条件 | 期望证据 | 缺/错时 |
|---|---|---|
| `release-blocker`，`automated` | 当前指纹、非 baseline、exit=0、purpose=nfr、nfrId 匹配、H4 测量方案、H5 JSON 独立复算 pass、plan/env 新鲜、原始样本可核 | 阻断（`ERR-NFR-020..029`）；不接受普通风险豁免 |
| `required`，`automated` | 同上 | 缺证据可被 resolved+`acceptedItems` 接受该 NFR 残余风险；超阈值/失败仍阻断（`ERR-NFR-023/029`） |
| `review`/`manual` | H3 记录、H4 计划对应、当前评审记录或 ESC 精确接受 | 缺/过期 → `ERR-NFR-028`；release-blocker 不接受无评审/无接受的 manual |
| `observational` | 有则记录，无则不阻断 | 不以“通过”写结论；可出现在报告趋势 |
| 零适用（H3） | 无 NFR 行要求 | 不要求 nfr EV；仍要求功能/DFX/风险接受等（H3 §5.2） |

报告行解析与模板改造：

- **v2 报告** §4 改为 `NFR-ID | 实测值/分布 | 基线值/差值 | 阈值 | 环境摘要 | 证据ID | 结论`。解析器按表头映射，允许“实测值/分布”含 `183 ms (p95, n=30)` 人类摘要，但机器复算以 EV `measurement`/NFR JSON 为准；报告摘要与计算结果矛盾 → `ERR-NFR-025/027`。
- **legacy 报告**（旧 4 列 `指标 | 结果 | 证据 | 备注`）：仅 `legacy` 需求允许；按指标文本映射到适用 NFR（H2 后优先 NFR-ID 精确匹配），仍执行 EV 有效性（存在/nfr/非 baseline/exit/指纹/映射），结构与实测值检查报 warning 并引导迁移；不可用“legacy”绕过借用 EV/失败/旧指纹。
- 证据ID 列允许 `EV-xxx` 或 review/manual 引用；EV 必须在 `state.evidence`，且满足 §3.5 通用规则。多个 EV 时至少一个满足行要求；报告结论与独立复算不一致即 error。

testing/GA 接入：

- `src/gates.ts:470-509` 的 testing 分支：删除 `:486-504` 的自建 NFR 检查，改为调用 `stageEvidenceBlockers`（build/unit/functional/smoke/nfr）+ `nfrEvidenceBlockers(state, report, currentFingerprint, {planMarkdown})`；GA 分支（`:511-526`）同样校验，并复算结果；`deliverGa`（`src/service/ga.ts:313-410`，`:343` 的 `/PASS|通过/`）改为使用 `validateTestReport` 返回的 `finalVerdict`/结构化结论（与 TODO 40 同一实现，不复制）。
- `validateTestReport` 的 `data` 增加 `{ nfrVerdicts?, finalVerdict, verdicts }`（与 TODO 47 一致）；`validateArtifact` 增加可选 `options` 传当前指纹/计划；旧调用不传时只做结构检查并返回 warning，gates 必传。
- 缺陷验证：`defectNfrEvidenceBlocker` 保留兼容壳，内部对单缺陷调用 `nfrEvidenceBlockers(state, "", currentFingerprint, { forDefectId: defect.id, plan })` 的缺陷行等价逻辑（H7 扩展 affectedNfrIds/同环境，见 §4.6）。

#### 兼容迁移

- 新需求 v2：报告/计划新列强制；legacy 需求旧列允许（warning），EV 有效性底线仍执行；需同步更新 `test/fixtures.mjs`、`gate-fixtures.mjs` 等旧 NFR 夹具（§6.2）。
- 旧 `nfrIndicators` 返回文本、H2 后返回 NFR-ID：H1 用 `NfrRef` 统一（`nfrId?` / `indicator?`），不要求所有旧调用方立即改；`nfr` EV 无 `nfrIds` 但报告行指标文本能映射且 EV 本身有效的，legacy 允许并 warning（v2 要求 `nfrIds`）。
- H3 零适用：`nfrEvidenceIndicatorsFor(state)` 为空时 `nfrEvidenceBlockers` 直接返回空（不要求 nfr EV）；报告零适用写法按 H3 §5.5。
- baseline 证据：`baseline=true` 永不算通过；开发基线可保留在 state，但门禁跳过。

#### 验收测试（正反例）

- **正例**：v2 需求 NFR-001 release-blocker，计划 H4 行完整，`req_verify(names=["nfr"])` 输出 NFR JSON，`environmentHash/planHash` 匹配、实测 183<200、p95/n=30、exit 0、当前指纹、非 baseline → testing/GA 通过；`required` 缺证据但 ESC acceptedItems 含 `nfr:NFR-001` → 通过并留痕；`observational` 无 EV → 不阻断；零适用 → 无 nfr 要求。
- **反例**（全部阻断并断言错误码）：
  1. 借 `kind=functional` EV 填 NFR 表（即使 exit 0/当前指纹）→ `ERR-EVID-031`/`ERR-NFR-021`；
  2. NFR EV `exitCode=1`、`baseline=true`、旧指纹、`kind=build` → `ERR-NFR-021`；
  3. EV `nfrIds=["NFR-002"]` 而报告/NFR 行是 NFR-001 → `ERR-NFR-022`；
  4. `exitCode=0` 但 `value=250, threshold=200` 且 `verdict="pass"` → `ERR-NFR-047/025`（独立复算不采信自述）；
  5. 报告 NFR 结论写“未通过/不通过/未达标”→ `ERR-NFR-027`，不得按含“通过”放行；
  6. 测试报告缺 NFR 行/缺证据ID/EV-999 → `ERR-NFR-020/023`；
  7. release-blocker 超阈值后申请普通 `acceptedItems` → 仍阻断 `ERR-NFR-029`；
  8. legacy 报告 NFR 行引用不存在/失败 EV → 阻断；legacy 结构缺实测只管 warning（仅未启用 v2 时）。
- **回归**：`test/nfr-evidence-gate.test.mjs`（新建）+ 更新 `test/defect-nfr-evidence.test.mjs`、`lifecycle.test.mjs`、`simple-mode-*`。旧断言“NFR 章节有通过字样/EV 编号存在”必须替换为有效证据断言。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 旧需求/旧夹具被新门禁误伤 | legacy 保留旧列/文本映射 + warning；底线规则只拒绝无效 EV；更新夹具并保留 legacy 专用断言 |
| 报告文本与 JSON 不一致 | 以 EV measurement 为准，报告只做摘要/一致性校验；矛盾即 error，不“以报告为准” |
| 漏掉人工/评审型 NFR | 按 H3 evidenceMode/优先级分支，manual/review 有独立有效引用规则，不伪造 EV |
| 与 TODO 47/50 实现交叉 | 共用 `nfrEvidenceIndicatorsFor`/`testCaseEvidenceBlockers`；H3/H1 谁先落地按 H3 §6.5 接口切换，不并存两套 |

#### 实施步骤/依赖

PR-E0（Evidence v2/选择器/错误码）→ PR-E1（H1）；H3（TODO 50）可并行，若已落地直接读取 `nfrEvidenceIndicatorsFor`/`nfrApplicabilityRowsFor`；若未落地用 legacy 文本行并留好 `NfrRef` 切换点。

---

### 4.2 H2（TODO 52）NFR-ID 注册表（P0/P1）

#### 目标

把 NFR 指标行加入 `design-registry`，使用 `NFR-NNN` 作为稳定主键；追踪链固定为：
`NFR-ID → P1 设计响应 → P2 MOD/IF/配置 → test-plan 测量场景 → TC/命令 → EV + 原始结果`。
去除 P1/P2/计划/报告/状态追踪中的指标全文 `includes`；指标文本可润色、ID 不复用、删除走 CR；旧 NFR 表/在途需求可稳定映射并告警。

#### 现状定位

- `src/design-registry.ts:29-54` `DesignEntryKind` 无 NFR；`DESIGN_ID_TOKEN`/格式（`:101-102`）不含 NFR；`counts`（`:625-630`）无 NFR。
- `src/validation.ts:1333-1390` 澄清 NFR 表解析（6 列：类别/指标/目标值/测量方法/适用性理由/优先级），无 ID；`:2031-2085` 简易 NFR 表；`:1683-1695` P1 DFX 七关键词 + 指标 `includes`；`:1905-1909` P2 指标文本 `includes`；`:2912-2919` 计划指标 `includes`；`:3199-3216` 报告 `includes`。
- `src/service/common.ts:865-879` 追踪表按指标文本渲染；`src/gates.ts:246-255` 的 `nfrIndicatorsFor` 返回文本。

#### 方案与接口

1. **注册表扩展**（`src/design-registry.ts`）：
   - `DesignEntryKind` 增加 `"NFR"`；`DESIGN_ENTRY_KINDS`、`DESIGN_ID_TOKEN`、`DESIGN_ID_FORMAT`、`designKindOfId` 同步增加 `NFR`；`counts` 增加 `NFR`。
   - 仅从**NFR 指标表**（澄清 §7.2、简易 §6.2；H3 落地后同名表）抽取 NFR 行：列含 `NFR-ID`、`类别`、`指标`、`目标值`、`测量方法`（以及优先级/证据模式/设计措施等）。H3 的 16 类适用性表（§7.1/§6.1）不生成 NFR 指标条目；可在行内列出“适用指标ID”但不作为 NFR 主表。
   - `DesignEntry` 扩展可选 `nfr?: { category: string; indicator: string; priority?: NfrPriority; evidenceMode?: NfrEvidenceMode; targetValue?: string; measureMethod?: string }`；`DesignRegistry` 可提供 `nfrEntries` 视图（不另建事实源）。
   - 抽取错误（enforced）：NFR-ID 缺失/非法/重复 → `ERR-NFR-030`；NFR 表缺 `NFR-ID` 列 → `ERR-NFR-031`（legacy 不报，warning）；同类别重复指标名 → `ERR-NFR-032`（跨类别同名 warning + 要求区分）；ID 引用不存在 → `ERR-NFR-035`。

2. **NFR 行/ID 解析与 ledger**（`src/nfr-registry.ts`）：

```ts
export type NfrRef =
  | { kind: "id"; id: string; row: NfrMetricRow }
  | { kind: "legacy-indicator"; indicator: string; row: NfrMetricRow; warning?: string };

export interface NfrIdLedgerEntry {
  id: string;                    // NFR-NNN
  category: string;
  indicatorAliases: string[];    // 文本可润色，保留别名便于追踪/审计
  status: "active" | "retired";
  firstSeenAt: string;
  retiredAt?: string;
  retiredByCr?: string;          // CR-xxx
}
export interface NfrIdLedger { schemaVersion: 1; entries: NfrIdLedgerEntry[]; }

export function nfrRefsFor(state: RequirementState): NfrRef[];
export function nfrRowsFor(state: RequirementState): NfrMetricRow[];      // 适用指标行（含 nfrId?）
export function nfrIdsFor(state: RequirementState): string[];             // v2 为 ID；legacy 为空
export function resolveNfrId(ref: string): { kind: "id"|"legacy"; value: string };
export function syncNfrIdLedger(state: RequirementState, current: Array<{id:string;category:string;indicator:string}>, artifactHash: string): void;
```

   - `RequirementState` 新增可选 `nfrIdLedger?: NfrIdLedger`。写入时机：`req_artifact(clarification/simple-design)` 成功、`reviewSubmit` 批准时在 `withState` 锁内同步（调用 `syncNfrIdLedger`）；校验器只读。缺省（旧 state）=legacy，不做回填、不伪造 ID。
   - 稳定映射：首次出现但无 ledger（迁移场景）可按**当前表中顺序**一次性建立 ledger（仅新需求/显式迁移命令写入）；ID 首次分配后不回退、不重排。已 retired ID 再出现 → `ERR-NFR-033`；同一 ID 类别改变需 CR，否则 `ERR-NFR-033`；指标文本改变允许，旧文本进入 `indicatorAliases`（说明文字变化不破坏追踪）。
   - 删除指标必须走 CR（`req_change(open, scope)`）；CR 重开/重新提交后，ledger 中不再出现的 active ID 标 `retired`，记录 `retiredByCr`；禁止靠删一行静默取消验证（缺失于新设计需 CR 记录，否则 `ERR-NFR-034/033`）。
   - 旧 NFR 表（无 ID 列）：`legacy` 下 `NfrRef.kind="legacy-indicator"`，用规范化 `category + ":" + indicator` 定位，返回 warning；重复指标名按 `ERR-NFR-032`（error 或 legacy warning，按 v2/enforced 区分）。提供一次性迁移脚本/命令（不进本设计范围，可后续 `scripts/migrate-nfr-ids.mjs`：按稳定顺序补 `NFR-001..`、写 ledger、输出映射表），不自动改写旧交付件。

3. **替换全文 `includes`**：
   - `validateClarification`/`validateSimpleDesign` NFR 表要求 ID 列（enforced）并产出 `nfrRows`/`nfrIds`；`data.nfrIndicators` 保留兼容（legacy 文本；v2 可同时返回 ID 列表，新增 `data.nfrIds`，不破坏旧字段）。
   - `validateP1`（`src/validation.ts:1683-1695`）：删除“指标全文在 DFX 中出现即响应”的 `includes` 与七关键词纯子串；改为**结构化 DFX 表**：`维度 | 适用性（适用/不适用+理由） | 设计响应（机制/作用模块/失败与降级/权衡） | 关联 NFR-ID`，7 个 DFX 维度逐行（不适用必须理由，H3 零适用不豁免定性审查）；每个适用 NFR-ID 至少一行响应或明确“不适用：理由 + 评审确认”（release-blocker/required 必须响应机制，不能仅引用词）；`ERR-NFR-034/012`。校验只看 NFR-ID token/表格行，不靠正文说明文字。
   - `validateP2`（`:1905-1909`）：NFR/DFX 实现细化表按 `NFR-ID | 实现位置（MOD-ID/文件路径） | 接口/配置 | 失败/降级行为 | 验证方式` 逐适用 NFR 检查；至少要有关联的 MOD/文件（注册表 `MOD` 或路径 token）和实现机制；缺 NFR-ID/实现位置 → `ERR-NFR-034`。
   - `validateTestPlan`（`:2912-2919`）：§3 按 NFR-ID 精确匹配，不再 `includes(indicator)`；H4 的行解析由 `nfr-plan.ts` 提供。
   - `validateTestReport`（`:3199-3216`）：§4 按 NFR-ID 精确匹配；H1 选择器消费。
   - `src/service/common.ts:865-879`：追踪表改为 `NFR-ID | 指标（可润色） | P1 DFX | P2 实现 | 测试计划 | 当前状态`；`nfrIndicators` 为空（零适用）显示 H3 文案；不按文本 `includes` 填状态。
   - `test-design-isolation` 的 TDP `nfr` kind 使用 `nfrId`（H3 预留）；H2 落地前用行文本，落地后切换，不并存两套匹配。

4. **模板/检查项**：
   - 澄清 §7.2、简易设计 §6.2 的 NFR 指标表增加首列 `NFR-ID`（示例 `NFR-001`）；H3 的 7.1/6.1 适用性表保持 16 类，不重复 ID 列表；可在适用行引用 `NFR-001`。
   - P1 DFX 模板、P2 NFR/DFX 实现模板改为上表；test-plan §3 八列模板（H4）；test-report §4 七列模板（H5）。
   - 检查项：`CL-19`（NFR 指标表 ID 唯一/格式/不与适用性矛盾/名称不歧义）、`SM-17`（同口径）、`P1-16`（DFX 按 NFR-ID 响应，7 维度定性审查不丢）、`P2-16`（实现按 NFR-ID 追踪到 MOD/IF/配置）；`TS-26`（H1/H5 证据）、后续编号见 §5.4。检查项范围文字同步（若 TODO 44～50 并行未合入，使用合并后连续区间，不重号）。

#### 兼容迁移

- `v2`/`enforced` 新需求：NFR-ID 列必填；旧表 error `ERR-NFR-031` 并列出需改列。
- `legacy` 旧需求：无 ID 列可过（warning），追踪仍可按旧文本，但报告/计划证据有效性底线适用；ledger 缺失不阻断；迁移工具可显式补 ID。
- 指标文本润色：同 ID 允许改文本，保留别名；ID 不复用；删除/改类别走 CR；旧证据 `nfrIds` 缺省时，H1 用当前行 ID + 报告行映射，legacy 不能静默匹配错指标。
- H3 并行：`nfrApplicability` record 的 metrics 可先无 `nfrId`，H2 补回填接口（不重写 record 校验）；零适用时 NFR 指标表为空、注册表无 NFR 条目，合法。

#### 验收测试

- **正例**：标准/简易设计 NFR 指标表含 `NFR-001`/`NFR-002` → 注册表 `NFR` 条目、counts 正确；P1/P2/plan/report 均按 ID 追踪通过；改指标文本同 ID 仍通过且保留别名；同 ID 引用在 TDP/TC/EV 中一致。
- **反例**：缺 ID 列（enforced）→ `ERR-NFR-031`；ID 非法/重复 → `ERR-NFR-030`；同类别重复指标名 → `ERR-NFR-032`；retired ID 复用/无 CR 改类别 → `ERR-NFR-033`；P1 DFX 只堆“可靠性/性能/安全”关键词无 NFR-ID 响应 → `ERR-NFR-034`；P2 未映射任何 MOD/文件 → `ERR-NFR-034`；计划/报告引用不存在 NFR-ID → `ERR-NFR-035`；旧表在 legacy 通过并 warning，在 v2 报错。
- **回归**：`test/nfr-registry.test.mjs`（新建）覆盖抽取/ledger/追踪/迁移；`test/design-coverage-gate.test.mjs`、`test/rules.test.mjs`、`test/test-design-framework.test.mjs`、`simple-mode-*` 更新夹具；保留“旧表 legacy 行为不变”断言。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 抽取 NFR 表与 H3 适用性表混淆 | 只从指标表（含 NFR-ID/指标列）抽 NFR；适用性表只提供类别/优先级/模式；模板明确两表职责 |
| ID 维护增加设计负担 | 新需求自动从表抽取，只要求填 ID；旧需求不强制；移除/改类别走既有 CR，不新增流程 |
| 文本润色断链 | 用 ID 作主键、文本存别名；追踪/校验只认 ID；只对“同 ID 类别变化/复用 retired”报错 |
| DFX 结构化表误伤旧设计 | legacy 旧关键词检查保留 warning；v2/enforced 走新表；H3 定性审查仍保留 7 维度 |

#### 实施步骤/依赖

PR-E2；依赖 PR-E0（类型/错误码）；在 H4/H5/H7 之前合入（它们消费 NFR-ID）。与 TODO 50 的并行约束见 H3 §6.5；与 TODO 44～49 的 TDP nfr 行 ID 字段对齐。

---

### 4.3 H4（TODO 53）NFR 测试计划测量方案（P1，按优先级裁剪）

#### 目标

每个适用 NFR 的测试计划从“指标名称”升级为可复现测量方案：NFR-ID/场景、工作负载与数据、环境、测量口径、阈值与基线、执行映射、证据与判定；按优先级/风险域裁剪（release-blocker/required 强制，observational 可轻量），性能/容量/资源类强制负载/环境/样本/聚合口径，单次 `time` 不足；可靠性需故障注入/恢复/数据完整性；安全/隐私需反证/负面场景；不新增固定命令槽位，复用 `nfr` + 证据 domain/scenario，可选 `environment` 槽位；门禁以测试计划声明为准。

#### 现状定位

- 模板 `src/constants.ts:914-919`（标准 test-plan §3）、`:1014-1019`（简易 §3）：4 列 `指标 | 验证方法 | 工具/数据 | 通过标准`，无场景/负载/环境/口径/样本/阈值基线/执行映射/证据与判定。
- `src/validation.ts:2912-2919` 只检查 NFR 指标文本出现在 §3；无字段校验。
- `src/constants.ts:1014-1019` 与 H2 无 NFR-ID；`src/service/dev.ts:304-409` `verify` 只按命令名执行，无 scenario 维度。
- `src/gates.ts:470-509` NFR 证据只存在性，不消费计划声明。

#### 方案与接口

模板 §3 改为（v2；legacy 保留旧 4 列并 warning）：

```markdown
## 3. NFR 验证方案
| NFR-ID | 场景 | 工作负载与数据 | 环境 | 测量口径 | 阈值与基线 | 执行映射 | 证据与判定 |
|---|---|---|---|---|---|---|---|
| NFR-001 | 查询 1000 条记录 | 1k 行、并发 1、热缓存、持续 30s | Node 22/Linux x64/4C8G/本地盘 | ms；p95；warm-up 5 次；30 样本 | <200ms（绝对）；baseline 175ms（EV-012，同环境） | TC-003；槽位 nfr；工具 node bench；automated | 原始输出 evidence/EV-xxx-nfr.json；失败即阻断；不可测量转评审并升级 |
```

字段与 `NfrPlanRow`：

```ts
export type NfrPlanEvidenceMode = "automated" | "review" | "manual"; // 扩展 H3 的 automated/review，兼容旧值
export interface NfrPlanRow {
  nfrId: string; scenario: string;
  workload: string; environment: string; measurement: string;
  thresholdAndBaseline: string;
  execution: {
    tcIds: string[];                    // 必须存在于测试计划 TC 表
    commandSlot: "nfr" | "environment"; // environment 仅可选支持；默认 nfr
    tool?: string;
    evidenceMode: NfrPlanEvidenceMode;
    environmentSlot?: string;           // 可选多环境矩阵标识（计划声明）
  };
  evidenceAndJudgment: {
    rawOutput: string;                  // 原始输出位置/文件名规则
    autoOrManual: NfrPlanEvidenceMode;
    failureHandling: string;            // 失败/不可测量处理
  };
  riskDomain: NfrRiskDomainId;          // H6
  raw: Record<string, string>;
}
export interface NfrPlanContext {
  rows: NfrPlanRow[];
  byNfrId: Record<string, NfrPlanRow>;
  planHashByNfrId: Record<string, string>;
  planMarkdownHash: string;
}
export function parseNfrPlan(markdown: string, nfrRows: NfrMetricRow[]): {
  rows: NfrPlanRow[]; errors: EvidenceBlocker[]; warnings: EvidenceBlocker[];
};
```

校验规则：

1. **行覆盖**：每个适用 NFR（`nfrIndicatorsFor`，H3 零适用则空）必须有且仅有一行；缺行/重复/孤儿行 → `ERR-NFR-040/035`。`release-blocker`/`required` 必须完整；`observational` 可只填场景/执行映射/证据判定，但不得省略 NFR-ID 与观测方式（豁免定量字段）。
2. **必需字段**：`NFR-ID/场景/工作负载与数据/环境/测量口径/阈值与基线/执行映射/证据与判定` 均非空、非占位（`无/待定/TBD/—/n/a` 等）、达到最小信息量；缺任一 → `ERR-NFR-040`。`阈值与基线` 必须含比较符/绝对值或相对预算/基线说明（无基线写“首次无基线”并说明原因）；`执行映射` 必须含 ≥1 个计划 TC-ID（不能只写“功能测试”）、槽位（默认 `nfr`）、证据模式；TC 不存在/孤儿 → `ERR-NFR-044`。
3. **风险域强制项**（由 `nfr-domains.ts` 的 category→domain 决定，H6）：
   - 性能/容量/成本：`automated`；必须写负载（数据量/并发/输入分布/冷热/持续时间）、环境（OS/运行时/硬件或资源/依赖/网络）、测量口径（单位、mean/p95/p99/max、warm-up、重复/采样）、样本数；默认最小样本见 §3.4.1；单次 `time`/无重复/无聚合说明 → `ERR-NFR-041`。
   - 可靠性：故障注入点、超时/重试/断连/进程终止等场景、恢复目标（RTO/重试次数/一致性）、数据完整性判定；缺任一 → `ERR-NFR-042`。
   - 安全/隐私/合规：负面/攻击/越权/脱敏/留存/删除反证场景与判定；必要时人工合规签字（manual/review + 真人接受）；缺 → `ERR-NFR-043`。
   - 可维护性/可测试性：用结构评审、静态检查、架构/依赖方向测试；**不要求耗时自动证据**，不得编造 `nfr` 计时；证据模式 `review`（或按计划明确 static 命令映射到 `build`/`lint` + 评审记录）。
   - 可观测性/运维：日志字段/级别、告警触发/错误定位演练、监控缺失负例；可自动化或评审。
   - 兼容/部署/环境：支持矩阵（OS/运行时/依赖/离线/缓存）与迁移/回滚、缓存失效/损坏场景；按矩阵声明，环境槽位可选。
   - 易用性/可访问性：任务完成/错误提示/键盘/读屏走查；`manual`/`review`，未自动化的残余风险须在报告/验收中由真人 `acceptedItems` 接受（H4 不强制自动化）。
4. **优先级裁剪**：`release-blocker` 必须完整且 `automated` 或经评审确认的 `review/manual`（后者残余风险必须真人接受）；`required` 必须有方案与证据/接受；`observational` 可轻量、不阻断但需记录观测方法；`review` 型不要求 nfr EV，但计划须写出发起评审/结构测试的承接点；`manual` 须写明人工步骤与接受人流程。
5. **执行映射与命令槽位**：不新增固定槽位；默认复用 `nfr`，`req_verify(names=["nfr"])` 按计划 `scenario` 执行/输出；检查 `state.config.commands.nfr` 存在（automated 时）；`environment` 为可选槽位，仅当计划声明 `environmentSlot`/多环境矩阵时要求配置，`environment` 证据只证明环境执行上下文，不替代 `nfr` 通过证据；`mutation` 仅 I8 可选，不作为 NFR 通过证据。
6. **证据与判定**：计划必须声明原始输出位置/格式（NFR JSON 或日志 + 解析）、自动/人工、失败与不可测量处理（转评审/升级而非默认通过）。门禁以计划声明的 `evidenceMode`/`scenario`/`threshold`/`environment` 为事实源；`nfrEvidenceBlockers` 读取 `NfrPlanContext`，不只看固定命令名。

可选 `environment` 槽位：

- `VerificationCommandName` 增 `"environment"`（以及 I8 的 `"mutation"`）；`req_config` 校验；`autoDetectCommands` 不默认探测/不进入 `req_dev_start` 基线（TODO 32 基线安全子集）；`req_verify(names=["environment"])` 记录 `purpose="environment"`，可带 `nfrIds`/`environmentHash`，只作环境矩阵/上下文证明，不满足 H1 的 nfr 通过证据；`stageEvidenceBlockers` 默认不要求。未配置时测试计划不得声明该槽位（`ERR-NFR-044`）。

#### 模板/检查项/门禁改动

- `src/constants.ts`：test-plan/test-plan-simple §3 改为八列；说明按优先级裁剪、零适用写法（H3 §5.5）、`environment` 可选；检查项新增 `TS-27`（NFR 测量方案/风险域字段）；`TS-26`（H1/H5 证据行与实测值）。`test_design` 校验调用 `parseNfrPlan`；`test_code_review` 复用；`nfrEvidenceBlockers` 读取计划行。
- `src/service/common.ts`/`roles.js`：测试设计/执行指令要求逐 NFR-ID 写测量方案、失败与不可测量处理，性能不得用单次 time；范围文字同步。

#### 兼容迁移

- v2 新需求：八列强制；旧 4 列报 `ERR-NFR-040` 并说明迁移。legacy 旧需求：旧 4 列允许（warning），按 H1 有效性底线；一旦要求 H4/H5 证据（v2）必须迁移。
- H3 的 `NfrMetricRow` 已有 `evidenceMode`（automated/review）；H4 扩展 `manual`（旧值不变），如 H3 先落地可在本 PR 扩展联合类型；计划/记录校验兼容旧两值。
- 不要求每个 NFR 都新增 `environment` 命令；计划只声明一个 `nfr` 场景（不同环境用 scenario/环境哈希区分）。

#### 验收测试

- **正例**：性能 NFR 计划含完整负载/环境/p95/30 样本/阈值/基线/TC/槽位/原始输出/失败处理 → 通过；可靠性含故障注入/恢复目标/数据完整性 → 通过；安全含负面反证/合规人工接受 → 通过；可维护性用 review/结构测试不生成耗时证据 → 通过；observational 只写观测方法 → 通过；零适用写 H3 文案 → 不要求计划行。
- **反例**：缺负载/环境/样本/聚合；单次 `time` 无重复；性能写 `automated` 但阈值无比较符/无原始输出；可靠性缺恢复目标/数据完整性；安全缺负面场景；执行映射 TC 不存在/孤儿；`release-blocker` 缺测量方案或只写“功能测试”；计划声明 `environment` 槽位但未配置/该证据被当作 nfr 通过证据；可维护性硬造计时命令但无评审依据（按风险域规则拒绝/警告）。
- **回归**：`test/nfr-plan-measurement.test.mjs`（新建，含 H6 域映射）；更新 `test/test-design-framework.test.mjs`、`test/design-coverage-gate.test.mjs`、`simple-mode-*` 计划夹具；保留 legacy 4 列计划通过（warning）断言。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 模板字段多、写起来重 | 按优先级裁剪；observational/可维护性轻量；模板给示例/校验只查语义必需项，不要求长文 |
| 计划写了但执行不按计划 | 门禁以计划声明为事实源；H5 的 planHash 使计划变化后旧证据失效；执行映射必须绑定 TC/槽位 |
| 新增槽位造成基线/自动探测负担 | `environment`/`mutation` 均为可选、不进默认基线/自动探测；默认只用 `nfr` + scenario |
| 与 H3 表格冲突 | H3 适用性/指标表与 H4 计划表职责分离：H3 定义测什么/为何/优先级，H4 定义怎么测/如何判定 |

#### 实施步骤/依赖

PR-E6（H4+H6）；依赖 H2（NFR-ID）与 H1（门禁选择器）；与 TODO 44～49 的 TC/计划模板改动共用同一测试计划文件但不同章节；H6 profile 先落常量，再应用到 `parseNfrPlan`。

---

### 4.4 H5（TODO 54）NFR 实测值/结构化证据与独立复算（P1）

#### 目标

NFR 报告记录实测值/分布/基线差值/阈值/环境摘要/证据/结论；证据由零依赖 NFR JSON 结果产生；插件独立按 `value`+`threshold` 复算 verdict（exitCode/自述 verdict 只辅助）；原始样本保留证据目录、state 只存摘要/哈希；`environmentHash` 覆盖 OS/运行时/关键依赖/负载/数据快照/脚本版本；新鲜度含环境/方案变化；manual/review 引用评审/真人；脱敏/体积上限；与 OPT-07/H1 共用。

#### 现状定位

- `src/constants.ts:1123-1128` 报告 §4 仅 `指标 | 结果 | 证据 | 备注`；`src/types.ts:200-218` `Evidence` 无 measurement/environmentHash/planHash/parsedSummary；`src/service/dev.ts:92-154` 只写日志/fingerprint；`src/gates.ts:486-503` 只查 EV 存在。
- OPT-07（未实施）提供 `ParsedEvidence`/适配器；本设计复用其字段，不重写适配器。

#### 方案与接口

1. **NFR 测量解析/复算**（`src/nfr-measurement.ts`）：

```ts
export interface NfrMeasurementResult {
  schemaVersion: 1;
  nfrId: string;
  scenario: string;
  metric: string;
  value: number;
  unit: string;
  aggregate: NfrAggregate;
  sampleCount: number;
  samples?: number[];
  threshold: NfrThreshold;
  baselineValue?: number;
  baselineEvidenceId?: string;
  environmentHash: string;
  planHash?: string;
  verdict: "pass" | "fail";
  measuredAt?: string;
  tool?: string;
  scriptHash?: string;
}

export function parseNfrMeasurementResult(
  text: string, expected: { nfrId: string; scenario: string },
): { result?: NfrMeasurementResult; errors: EvidenceBlocker[]; rawHash?: string };

export function evaluateNfrMeasurement(
  result: NfrMeasurementResult, plan: NfrPlanRow, env: NfrEnvContext,
): { verdict: "pass" | "fail" | "invalid"; computed?: "pass" | "fail"; blockers: EvidenceBlocker[] };

export function thresholdSatisfied(value: number, threshold: NfrThreshold): boolean;
export function normalizeUnit(value: number, from: string, to: string): number | undefined;
```

- 读取方式：`req_verify(names=["nfr"])` 后从 `Evidence.logPath`/stdout 提取 NFR JSON，或读取结果文件（`NFR_RESULT_FILE`/约定 `evidence/<EV>-nfr.json`）；JSON 可含 `samples`，解析后计算原始文件 hash，`Evidence.measurement` 只保存 `NfrMeasurementSummary`（含 `rawPath/rawHash`、`planHash`、`computedVerdict`），不保存完整 samples；超过 `NFR_RESULT_MAX_BYTES`（默认 2 MiB）拒绝/截断并记 error，按 OPT-12 脱敏敏感字段/日志。
- 独立复算：`thresholdSatisfied(value, threshold)` 使用固定操作符与单位换算表；比较 `aggregate`/`sampleCount` 是否等于计划（以及最小样本规则）；`result.verdict` 不参与判定；`exitCode` 必须为 0 才能作为通过候选（exit≠0 直接失败/无效）；复算 fail → `ERR-NFR-047`；自述与复算矛盾 → `ERR-NFR-025`；threshold/单位/聚合与计划不符 → `ERR-NFR-046/048`。
- `planHash`：由 `nfr-plan.ts` 规范化当前行计算；EV 存 `measurement.planHash`；门禁重算当前 planHash 比对（计划变化即失效 `ERR-NFR-024`）。`environmentHash` 见 §3.4.2；门禁重算当前运行时/依赖/脚本 + 计划环境/负载 tokens 比对。
- baseline：普通 NFR 可选 `baselineValue`/`baselineEvidenceId`；若计划声明基线，则必须存在同 `environmentHash` 的基线值或明确“首次无基线”理由；H7 性能缺陷的基线规则更严格（§4.6）。

2. **报告表**：

`NFR-ID | 实测值/分布 | 基线值/差值 | 阈值 | 环境摘要 | 证据ID | 结论`

- 行解析器 `parseNfrReportRows`（validation 侧）：required 7 列（v2），legacy 4 列兼容；每适用 NFR 一行；`实测值/分布`、`阈值`、`环境摘要` 非空；`结论` 严格枚举（H1）；`证据ID` 解析 EV/REVIEW/ESC；报告摘要与 EV measurement/计划不一致 → `ERR-NFR-025/027`。
- 报告可附“原始结果位置”（EV.measurement.rawPath），但门禁以 EV/rawHash 为准；state 只存摘要（符合 H5）。
- manual/review 行：`实测值/分布` 写“人工走查/评审记录”+观察结论，`证据ID` 为 `REVIEW:...`/`ESC-xxx`；不能伪造 EV；`ERR-NFR-028` 检查引用与接受。

3. **与 OPT-07/H1 共用**：

- 不新增第二套测试结果适配器；NFR JSON 是**测量结果**格式，测试结果仍走 `evidence-adapters.ts`。若一次 nfr 命令同时输出 JUnit 与 NFR JSON，分别存 `parsedSummary`（测试用例映射）与 `measurement`（指标复算）；互不替代。
- `Evidence.parsedSummary` 与 `Evidence.measurement` 都写入 `Evidence`，`evidence-gates` 只用 `measurement` 做 NFR 达标/阈值，`testCaseEvidenceBlockers` 只用 `parsedSummary`（或人工映射）做 TC 通过；两者都 `reliable`/校验失败则 fail-closed。
- `nfrEvidenceBlockers` 读取 `measurement` 并调用 `evaluateNfrMeasurement`；GA/缺陷复用；报告结构由 `validateTestReport` 校验并与 EV 对账。

#### 兼容迁移

- 字段全部可选；legacy 需求无 measurement：H1 底线（EV 非 baseline/exit 0/当前指纹/purpose nfr/指标映射）仍执行；结构化实测值/环境/独立复算在 v2 强制，legacy 报 warning 并允许迁移。旧报告行可继续用 4 列（warning），不伪造成 7 列。
- 旧证据无 `environmentHash/planHash`：不满足 v2 NFR 通过；legacy 仅 warning（按 H1 底线）；NFR JSON 解析失败不会写半成品 EV，不得让“缺测量”变成通过。
- 原始样本/结果文件属于 evidence 目录（过程产物，不入 git，见 `src/deliverables.ts:88` 等规则）；state 只存摘要/哈希。

#### 验收测试

- **正例**：NFR-001 p95=183ms < 200，n=30，environmentHash/planHash 当前，exit 0，selfVerdict=pass → 复算 pass、门禁通过；value=250 超阈值 → fail 阻断；manual 走查 ESC acceptedItems 精确接受 `nfr:NFR-003:manual` + 评审记录 → 通过；observational 值记录不阻断。
- **反例**：selfVerdict=pass 但 value 超阈值 → `ERR-NFR-047/025`；exit 0 但 JSON 畸形/缺字段 → `ERR-NFR-045`；threshold 操作符/单位与计划不一致 → `ERR-NFR-046`；aggregate/sampleCount 不符合计划/最小值 → `ERR-NFR-048`；environmentHash 或 planHash 变化（改运行时/依赖/负载/计划阈值）→ `ERR-NFR-024`；原始样本文件缺失或 hash 不符 → `ERR-NFR-024/048`；manual 只写“人工走查通过”无 ESC/评审记录 → `ERR-NFR-028`；报告实测值写 180 但 EV JSON 是 250 → `ERR-NFR-025`；原始文件超过大小上限/脱敏失败 → 阻断。
- **回归**：`test/nfr-measurement.test.mjs`（新建，JSON/阈值/单位/样本/环境/hash）；`test/nfr-evidence-gate.test.mjs` 加 H5 反例；更新 `test/defect-nfr-evidence.test.mjs`。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 项目输出不了 NFR JSON | 允许 wrapper 生成零依赖 JSON（无需框架）；manual/review 合法路径；legacy 不强制 |
| 环境哈希不稳定 | 明确输入字段与规范化；无法稳定时要求转 review/manual 或接受；不能用随机/时间字段 |
| 自述 verdict 被信任 | 代码路径只使用 `evaluateNfrMeasurement` 结果；自述仅对照产生矛盾错误；测试正反例锁死 |
| 原始样本体积/敏感数据 | 默认 2 MiB 上限、摘要进 state、原始文件 evidence 目录、OPT-12 脱敏；超限拒绝或只存摘要+hash 并由人工接受 |

#### 实施步骤/依赖

PR-E7；依赖 PR-E2（NFR-ID）、PR-E6（H4 计划行/planHash）、PR-E0（Evidence/错误码）；OPT-07 若未落地，PR-E7 只实现 NFR JSON 解析（不实现测试结果适配器，复用/等待 OPT-07）。

---

### 4.5 H6（TODO 55）按 NFR 风险域裁剪（P2）

#### 目标

把 16 个 NFR 类别映射为 7 个风险域，给出设计时补充、测试/证据重点、强制证据形态；明确哪些是强制证据、哪些走评审/架构测试，不把维护性硬造耗时证据，不把易用性自动化强加给所有需求；作为指导矩阵/检查项/`nfr-domains.ts` profile，而非新增全员硬流程。

#### 现状定位

- `src/constants.ts:1383-1400` `NFR_CATEGORIES` 16 类；P1 DFX 七关键词（`src/validation.ts:1683-1687`）；计划/报告模板仅通用 NFR 表；检查项 `CL-06/SM-04/P1-04/P2-05/TS-04` 只要求“每个适用 NFR 有验证方法与证据”，无风险域区分。

#### 方案与接口

`src/nfr-domains.ts`（单一来源；H4 校验、检查项、简报共用）：

```ts
export type NfrRiskDomainId =
  | "perf-capacity-cost" | "availability-reliability" | "security-privacy-compliance"
  | "maintainability-testability" | "observability-operations"
  | "compatibility-deployment" | "usability-accessibility";

export interface NfrRiskDomainProfile {
  id: NfrRiskDomainId;
  label: string;
  categories: readonly string[];          // 来自 NFR_CATEGORIES，16 类无遗漏/无重复
  requiredEvidence: "automated" | "review" | "manual" | "any";
  planFields: string[];                   // H4 固定必需字段（域特定）
  additionalRule: "minSamples" | "faultInjection" | "negativeProof" | "manualAcceptance" | "none";
  guidance: string[];                     // 简报/模板指导，不进入门禁计数
}
export const NFR_RISK_DOMAINS: readonly NfrRiskDomainProfile[];
export function riskDomainForCategory(category: string): NfrRiskDomainProfile;
export function riskDomainRuleBlockers(row: NfrPlanRow): EvidenceBlocker[]; // H4 调用
```

映射表（与 H4 §4.3 一致）：

| 风险域 | 16 类映射 | 设计时补充 | 测试/证据重点 | 强制证据形态 |
|---|---|---|---|---|
| 性能/容量/成本 | 性能/容量、可扩展性、成本/资源 | 容量包线、资源预算、降级点 | 绝对阈值+同环境基线；p95/p99、持续负载、数据放大、资源峰值；样本/聚合口径 | automated；H4 必需负载/环境/样本/聚合；单次 time 不足 |
| 可用性/可靠性 | 可用性/可靠性、数据保留/备份 | 故障模型、恢复目标、幂等/数据一致性 | 故障注入、超时/重试/断连、恢复时间、长稳/soak、失败后数据正确 | automated（可辅 review）；缺故障注入/恢复/完整性 → 阻断 |
| 安全/隐私/合规 | 安全、隐私/数据保护、合规 | 信任边界、权限矩阵、数据分类、留存/删除 | 越权/攻击反例、脱敏/日志审计、依赖与配置检查；必要时人工合规签字 | automated + 负面反证；合规签字可 review/manual+接受 |
| 可维护性/可测试性 | 可维护性、可测试性 | 模块边界、依赖方向、可替换点 | 结构评审、静态检查、架构/依赖测试；不造耗时自动证据 | review/static；不允许伪造 nfr 计时通过 |
| 可观测性/运维 | 可观测性、运维/可操作性 | 关键事件、指标、告警、排障上下文 | 日志字段/级别断言、告警触发、错误定位演练、监控缺失负例 | automated 或 review（按计划明确） |
| 兼容/部署/环境 | 兼容性、可移植性/部署、本地化/国际化 | 支持矩阵、迁移/回滚、网络与缓存边界 | OS/运行时矩阵、首次获取、缓存命中/失效、离线/受限网络、缓存损坏与重建（承接 IMP-0048） | automated 环境矩阵或 review；`environment` 槽位可选 |
| 易用性/可访问性 | 易用性/可访问性 | 目标用户、关键任务、反馈/可达性标准 | 任务完成率/错误提示检查、键盘/读屏走查；未自动化须显式接受残余风险 | manual/review + 真人 acceptedItems |

- **不新增全员硬流程**：H6 不要求所有需求跑 7 个域命令；`NFR_RISK_DOMAINS` 只决定 H4 的必需字段和检查项提示。维护性/可测试性通过既有评审（CR-11/12/13、P1-03、结构/架构测试）承载；易用性通过人工走查+报告未自动化/人工条目+ESC 接受承载。
- **可配置策略**：风险域映射/profile 为 `spec/` 或常量单一来源（若 OPT-03 已落地走 `spec/` 生成）；`state.config.nfrGuidance?: "full"|"compact"` 只影响模板/简报展示详细程度，**不得**关闭强制字段、降低 release-blocker 或把 `automated` 改成 `manual`；改变映射需代码/spec 变更，不由单需求配置改变。非法值 `ERR-CFG-030`。
- 检查项 `TS-27`（测量方案/风险域）与 H4 校验共享 profile；`CL-19/SM-17/P1-16/P2-16` 只检查各自阶段 NFR/DFX 响应，不重复风险域门禁。

#### 兼容迁移

- 旧需求不新增必填字段；H4 legacy 4 列 warning。v2 需求按 category→domain 自动应用；若 category 不在 16 类（H3 校验已拒）→ 未知类别 error。
- 若某需求把可维护性/易用性写成 `automated`，计划仍可执行，但不得因“没有耗时证据”被制造命令；H4 只要求在 `review/manual` 下写清观察与接受；可维护性 NFR 若列 release-blocker，必须有评审/结构测试证据，不以人工一句“通过”放行。

#### 验收测试

- **正例**：性能 NFR 计划缺样本被 H4 规则拒绝；可靠性缺故障注入拒绝；安全缺负面场景拒绝；可维护性以 `review` + 结构测试证据通过（无 nfr EV）；易用性 `manual` + ESC acceptedItems 精确接受通过；可观测性日志字段断言 automated 通过。
- **反例**：16 类映射遗漏/重复（单测断言覆盖全部 `NFR_CATEGORIES`）；性能单次 `time` 通过；可维护性伪造 nfr timing；易用性人工走查无接受；配置 `nfrGuidance` 试图把 release-blocker 降为 manual（被忽略/`ERR-CFG-030`）。
- **回归**：`test/nfr-risk-domains.test.mjs`（新建，profile 覆盖 16 类、无重复；H4 规则正反例）；`test/nfr-plan-measurement.test.mjs` 共用 profile；模板/检查项文案断言（`TS-27` 等）。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 领域映射过度统一/误伤 | 以 H3 16 类与优先级为准；映射集中在一个常量，测试断言全覆盖；H4 字段规则“必需但可给理由/人工接受” |
| 配置被用来降档 | 只允许展示详细度配置；硬性规则不受需求配置影响；降档需真人升级并记审计 |
| 与 H4 字段重复维护 | 字段规则只在 `nfr-domains.ts` 定义，H4 只调用 `riskDomainRuleBlockers`，模板文案从 profile 生成/对照 |

#### 实施步骤/依赖

PR-E6（与 H4 同 PR 或紧随其后）；依赖 H2 行类别；无新命令槽位；检查项编号与 §5.4 协调。

---

### 4.6 H7（TODO 56）缺陷 `affectedNfrIds` 重验（P1）

#### 目标

用 `affectedNfrIds` 精确触发缺陷 NFR 重验：开发提出、测试确认；无法判定扩为全部相关/适用 NFR；`touchesExecutionPath` 只触发性能/资源类，不代表全部 NFR；性能/资源缺陷要求同环境基线值+修复后值+回归预算，环境不可比重测基线；保留全部尝试并分类，禁止 best-of-N；与 TODO 15/F6、H3 零适用、H1/H5 选择器、OPT-08 批次联动。

#### 现状定位

- `src/service/dev.ts:639-645` `defectRequiresNfrEvidence`：`touchesExecutionPath===true` 或 `nfrIndicatorsFor(state).length>0` → 任一 NFR 就要求；`:651-676` `defectNfrEvidenceBlocker` 只查 kind/exit/fingerprint/after，无 nfrId/实测值/环境/基线/best-of-N。
- `src/types.ts:220-253` `Defect` 无 affectedNfrIds/baseline/budget；`index.js:570-596` req_defect schema 无相关字段；`src/service/dev.ts:520-586` 缺陷回归分层仅检 targeted/global 时序。
- H3 的 `defectRequiresNfrEvidence` 改 `nfrEvidenceIndicatorsFor` 的接口在 §5.3；TODO 15/F6 的触发/影响面策略在 `TODO.md:215-228`；TODO 14/OPT-08 批次在 `docs/...optimization-design.md:1425-1557`。

#### 方案与接口

1. **`Defect` 字段**（`src/types.ts` 可选）：

```ts
export interface DefectNfrScope {
  affectedNfrIds?: string[];       // 开发提出
  affectedNfrBasis?: string;       // 推导依据（diff/模块/执行路径/影响面）
  nfrImpactProposedBy?: Role;
  nfrImpactConfirmedBy?: Role;     // 测试确认
  nfrImpactConfirmedAt?: string;
  /** 性能/资源缺陷回归预算；由开发提出、测试确认。 */
  regressionBudget?: {
    nfrId: string;
    operator: "abs" | "ratio";     // 绝对增量或相对回归比例
    value: number;                 // 如 5 (%) 或 10 (ms)
    basis: string;
  };
  /** 基线证据（phase=baseline，同环境）；若缺，测试确认时要求重测基线。 */
  nfrBaselineEvidenceId?: string;
  nfrAfterEvidenceId?: string;
}
```

`Defect` 扩展上述字段（可直接平铺或 `nfrScope?: DefectNfrScope`；建议 `nfrScope` 聚合，便于旧缺陷缺省）；`affectedNfrIds` 与 `nfrScope.affectedNfrIds` 二选一为兼容旧工具，实际以 `nfrScope` 写入。`index.js` req_defect schema 增加 `affectedNfrIds`、`affectedNfrBasis`、`regressionBudget`（对象/字符串解析明确）、`nfrBaselineEvidenceId`；`req_verify` 增加 `phase?: "pre-fix"|"baseline"|"after"`（I7 也用）。工具 schema 只暴露结构化字段，不靠自由文本解析。

2. **流程（角色/工具/状态）**：

| 步骤 | 调用者 | 字段/动作 | 服务端行为 |
|---|---|---|---|
| 1 提缺陷 | 测试 | `req_defect(add, linkedCase, severity, ...)` | 记录 defect；`nfrScope` 空 |
| 2 开发提出 | 开发 | `req_defect(fix, ..., affectedNfrIds=[...], affectedNfrBasis="...", regressionBudget=...)` | 记录 `nfrImpactProposedBy=developer`；与适用 NFR 交集校验（未知/不适用 → `ERR-NFR-051`）；不要求测试已确认即可 fix，但 verify 前必须确认 |
| 3 测试确认/补全 | 测试 | `req_defect(verify, ..., affectedNfrIds=[...], affectedNfrBasis="...")` 或确认沿用 | 记录 `nfrImpactConfirmedBy=tester`；若开发未提出/测试无法判定 → 服务端扩展为**全部相关适用 NFR**（`required`/`release-blocker`；review 型另列）；扩展/缩窄记录依据；缩窄必须给依据且不能删 release-blocker 触发（否则 `ERR-NFR-051`） |
| 4 修复后验证 | 测试 | `req_defect(verify)` | 调用 `defectNfrEvidenceBlockers`；每个 affected NFR 需有效 nfr EV（H1/H5）；性能/资源类还需同环境 baseline+after+budget；缺 → 拒绝并给具体 NFR-ID/缺失项 |
| 5 批次全局 | 开发/测试 | OPT-08 批次/`req_verify` | affected NFR 证据 + 必需 targeted/global（TODO 14/15/OPT-08），NFR 证据绑定缺陷/批次/指纹；不重复要求全局 |

- **无法判定扩展**：`nfrScope` 缺失、测试未确认、影响面 `impactAnalysis` 不确定、执行路径且未给具体 NFR → 扩为全部适用 `release-blocker`/`required` automated NFR（不包含 observational）；`review` 型 NFR 记录评审证据/人工接受；零适用时见下。
- **`touchesExecutionPath` 收窄**：只触发 `EXECUTION_PATH_NFR_CATEGORIES = ["性能/容量","可扩展性","成本/资源"]`（H6 性能/容量/成本域）。若这些类别有适用 NFR，自动纳入 `affectedNfrIds`（并标注由执行路径推导）；若没有适用 NFR 但执行路径为 true：普通缺陷不制造假 NFR-ID；按 TODO 15/F6 由测试/评审确认影响面，要求额外的性能/资源回归测试或明确走 CR 重评 NFR 适用性，残余风险由真人 `acceptedItems` 接受（零适用不放宽执行路径的风险确认，但不伪造 NFR 证据）。
- **零适用（H3）**：普通缺陷 `nfrEvidenceIndicatorsFor=[]` → 不要求 nfr 证据、不要求 affectedNfrIds；执行路径 true 按上一段处理。H3 的 `touchesExecutionPath` 独立触发保留到 H7 替换；替换点只在 `defectRequiresNfrEvidence`（H3 §5.3），不并存两套触发。

3. **性能/资源缺陷同环境对比**：

- 基线测量：`req_verify(names=["nfr"], defectId, phase="baseline", ...)` 在修复前代码或 `baseCommit` 版本运行，记录 `purpose=nfr`、`phase=baseline`、`measurement`（含 `baselineValue`/阈值/聚合）、`environmentHash`、`fingerprint=preFixFingerprint`；基线 EV 的 `baseline` 布尔仍为 false（它不是 `req_dev_start` 的 baseline 运行），仅 `phase="baseline"` 表示比较基线。`Defect.nfrBaselineEvidenceId` 指向它。
- 修复后：`req_verify(names=["nfr"], defectId, phase="after")`，`phase=after`、`fingerprint=当前修复后指纹`、同 `nfrId/scenario/planHash/environmentHash`；必须晚于 `fixedAt`。
- 比较：同 `environmentHash` 且同 `planHash`（测量方案/环境不可变）才可计算差值；优先用计划阈值/回归预算：`after.value` 满足计划阈值且相对/绝对回归不超过 `regressionBudget`；超预算/不达标 → `ERR-NFR-053/047`。若 `environmentHash` 不一致（机器/负载/依赖/数据/脚本变化）→ `ERR-NFR-052`，必须重测基线，不能用不同环境值算改善/回归。
- 失败后重跑：同 `nfrId/scenario/planHash/environmentHash` 的所有尝试保留；最终结论按**最后一次**尝试且要求所有未分类失败均有原因/处理；禁止只取 best-of-N 或删除失败证据（`ERR-NFR-054`，复用 OPT-07 的 `rerunReason/rerunCategory/attempt`）。报告“缺陷回归验证”/重跑记录必须列出失败尝试与归因。

4. **证据选择与错误**：`defectNfrEvidenceBlockers` 对每个 `affectedNfrIds` 调用 `selectEvidence({purpose:"nfr", nfrId, after: fixedAt, fingerprint: current, requireMeasurement:true, ...})`，再调用 `evaluateNfrMeasurement`；性能/资源域额外校验 baseline/after/budget；`review/manual` 型 NFR 按计划/评审接受。错误码 `ERR-NFR-050..054`；无法确认 scope → `ERR-NFR-050`；未知/删除 → `ERR-NFR-051`；环境和预算 → `ERR-NFR-052/053`；best-of-N → `ERR-NFR-054`。

#### 模板/门禁/评审改动

- `test-report`“缺陷回归验证”章节/报告增加列：缺陷、影响面、affected NFR-ID、局部/全局证据、NFR 证据（基线/修复后/预算/环境）、说明；`src/constants.ts:1149-1159` 同步；`TS-28` 检查项。
- `src/service/dev.ts`：`defectRequiresNfrEvidence` 改为消费 `nfrScope`（方案见上）；`req_defect(fix/verify)` 记录/确认 scope；`req_verify` `phase` 写入 Evidence；`defectAction` 验证前调用 `defectNfrEvidenceBlockers`，不再只用旧的 `kind/exit` 检查。
- `src/gates.ts` testing 缺陷循环/conclude 复用；`review-input` 展示 affectedNfrIds/确认记录/基线/预算，评审人不用自己重算。
- H3 `defectRequiresNfrEvidence` 改 `nfrEvidenceIndicatorsFor` 与本项替换点一致；TODO 15/F6 的 `touchesExecutionPath` 独立角色确认/影响面不确定默认严格仍由 TODO 15 承担，本项仅消费其确认结果。

#### 验收测试

- **正例**：开发 fix 提 `affectedNfrIds=["NFR-001"]`、测试 verify 确认 → NFR-001 有当前/修复后/同环境 measurement+baseline+budget 通过 → 缺陷验证通过；无法判定 → 自动扩为全部适用 NFR，逐一验证；`touchesExecutionPath=false` 且仅无关 NFR → 不要求 NFR 证据；零适用普通缺陷 → 不要求；`observational` 不阻断。
- **反例**：开发提假 NFR-ID/不适用 ID → `ERR-NFR-051`；测试未确认/缺 scope 而需重验 → `ERR-NFR-050`；仅修复后一次通过无同环境基线 → `ERR-NFR-052`；环境不同却用旧基线算改善 → `ERR-NFR-052`；超预算 → `ERR-NFR-053`；先失败后重跑取最好一次/删除失败 EV → `ERR-NFR-054`；`touchesExecutionPath=true` 但只检查一个无关 NFR → 按执行路径域自动纳入/拒绝；零适用却伪造 NFR 证据/指标 → H3/NFR registry 拒绝。
- **回归**：`test/defect-nfr-scope.test.mjs`（新建）；更新 `test/defect-nfr-evidence.test.mjs`、`test/defect-regression-layering.test.mjs`、`test/lifecycle.test.mjs`；与 TODO 14/15/16/OPT-08 的批次/策略回归共用夹具。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 开发/测试 scope 声明主观化 | 测试确认是必需；未知/不确定默认扩为全部相关；缩窄需依据且不能移除执行路径/高风险触发；评审可见依据 |
| 同环境基线采集成本高 | 仅性能/资源类缺陷要求；基线可在修复前采集或按 baseCommit 重测；环境不可比才重测；普通缺陷不要求 |
| 与 TODO 15/F6 冲突 | 本项明确 `touchesExecutionPath` 映射到性能/资源 NFR；TODO 15 负责影响面/独立确认，H7 只消费其结论；不并存两套触发 |
| best-of-N 刷绿 | 最新尝试判定 + 全部尝试保留 + 未分类失败阻断 + 重跑分类复用 OPT-07；测试锁死“删除失败证据/取最好”负例 |

#### 实施步骤/依赖

PR-E8；依赖 PR-E7（H5 实测值/选择器）、TODO 14/15（批次与分层策略）、OPT-08（批次字段）、H3（零适用接口）；`touchesExecutionPath` 在 H3/H7 之前按 H3 §5.3 过渡，之后由本项替换。

---

### 4.7 H8（TODO 57）独立验证与上线后闭环（P1/P2 按风险）

#### 目标

Evidence 增加 `runBy`/执行上下文/来源，区分开发自测与测试独立复测；`release-blocker` 默认测试角色独立复测；只汇总开发证据按 IMP-0047 显式标记“仅证据汇总”、记录范围裁剪授权与残余风险，不得等同独立验证通过；高风险可靠性/性能/兼容性 NFR 的 GA 增加上线后监控指标/告警阈值/观察期/回滚条件，低风险本地需求豁免。

#### 现状定位

- `src/types.ts:200-218` `Evidence` 无 `runBy/environment`；`src/service/dev.ts:304-409` `verify` 不记录角色/执行上下文到 Evidence（只有 `defectId`）；`src/gates.ts:284-540` 无独立验证判断；`src/service/ga.ts:313-410` GA 文档无上线后监控/回滚章节；`src/improvements/index.json:862-878` IMP-0047（仅证据汇总）为 proposed。

#### 方案与接口

1. **执行者/上下文写入**：

- `req_verify` 调用 `verify` 时从 `context`/角色确定 `runBy = { role, agent, sessionID, source: role === "req-tester" ? "tester" : role === "req-developer" ? "developer" : "lead" }`，写 `Evidence.runBy`/`execution`（stage、commandSlot、source="req_verify"）；`startDevelopment` 的 baseline 证据 `execution.source="baseline"`、`runBy.role` 为调用者；导入旧证据无 runBy → `Role` undefined，不猜测为 tester。
- `effectiveRunBy(ev)`：`ev.runBy` 存在则用；旧证据按 `defectId`/保留字段无法确定 → unknown；未知不得自动满足独立验证。

2. **独立验证判定**：

```ts
export function independentVerificationBlockers(
  state: RequirementState, reportMarkdown: string,
): EvidenceBlocker[];
```

- 适用对象：`release-blocker` 的 automated NFR（H3/H4 确认）；I9 的关键/高风险 TC 也复用 `evidenceRunByIsTester` 规则（见 §4.14）。
- `release-blocker` NFR 的通过证据集合中，至少一个当前指纹/环境/方案有效且 `runBy.role === "req-tester"` 的独立复测 EV；仅 `req-developer`/lead/unknown 的 EV 不满足。测试角色执行 `req_verify` 记录即独立复测；开发自测保留但另列。
- 只汇总开发证据（IMP-0047）：报告必须有 `## 验证方式与范围裁剪` 节，声明：
  - `验证方式：仅证据汇总`（不得写“独立验证通过”）；
  - 裁剪范围（未独立复测的 TC/NFR/证据列表）与原因；
  - 授权来源：resolved ESC 的 `acceptedItems` 精确包含 `evidence-summary`（或 `evidence-summary:<NFR-ID>`）及引用 ESC-id；`scope`/`residualRisks` 非空；记录范围/残余风险。
  - `state.verificationSummary?: { mode:"independent"|"evidence-summary"; scope:string[]; authorizationEscalationId?: string; acceptedItems?: string[]; residualRisks:string[]; declaredAt?:string; declaredBy?:Role }`（可选状态快照，由 `req_artifact(test-report)`/评审材料校验；即使不写 state，报告节必须存在）。
- 缺独立测试 EV 且没有“仅证据汇总”+授权/残余风险 → `ERR-NFR-055/056`；`release-blocker` 的普通风险豁免不能替代独立复测（H3 不接受普通风险豁免）；若真的人力决定裁剪，必须走 IMP-0047 的显式“仅证据汇总”定义，不写成独立通过。`validateTestReport` 与 `stageEvidenceBlockers`/GA 共同调用；GA 文档引用该标记，不把它写成“独立验证通过”。

3. **上线后闭环（高风险）**：

- `postReleaseRequired(state)`：存在 `release-blocker` NFR 且其风险域为 **可用性/可靠性、性能/容量/成本、兼容/部署** 之一（H6 映射）→ true；低风险本地需求（无 release-blocker NFR，尤其无上述三类）→ false，不要求。
- GA 文档（`deliverGa`）新增 `## 上线后监控与回滚` 章节（仅 required 时强制）：
  - 指标：监控对象/指标名/采集位置/单位；
  - 告警阈值/触发条件；
  - 观察期（时长/起止条件/样本要求）；
  - 回滚条件/回滚步骤/责任人；
  - 关联 NFR-ID/证据/环境。
- 缺章节/关键字段 → `ERR-NFR-057`；可由 resolved ESC `acceptedItems:["post-release:<NFR-ID>"]` 接受残余风险并记录理由（写 GA 文档的接受记录），但不得静默省略；低风险不适用时 GA 可写“不适用：无 release-blocker 的可靠性/性能/兼容性 NFR”。
- GA 校验复用 `nfrEvidenceBlockers`/`stageEvidenceBlockers`、`staleReviewBlockers`、`independentVerificationBlockers`；`deliverGa` 的结构化结论不写第二套。

#### 模板/评审/门禁改动

- `test-report` 模板新增 `## 验证方式与范围裁剪`（always 可选，summary-only/独立复测时必填）；`test-report` 的结构化结论/最终结论由 `testCaseEvidenceBlockers`/`nfrEvidenceBlockers` 计算；`checklist` 新增 `TS-29`（独立验证/仅证据汇总/上线后）；`ga` 文档模板/生成器新增上线后章节；`src/service/review-input.ts` 展示 runBy、独立复测状态、evidence-summary 授权、上线后要求；`src/service/common.ts`/`roles.js` 指令同步（开发自测 ≠ 独立验证；测试 release-blocker 独立复测；不得把仅证据汇总写成独立通过）。
- `index.js` `req_verify`/`req_defect` schema 增加 `phase`/`runBy`由服务端写入（不信任调用方自报 runBy；调用方只选命令）；`req_artifact(test-report)` 校验 `verificationSummary` 与报告一致；`req_ga`/`deliverGa` 校验上线后章节。

#### 兼容迁移

- `Evidence.runBy` 可选；legacy 证据无 runBy → 对 release-blocker 若 H8 已启用则不能证明独立复测，只能走“仅证据汇总”+ESC；legacy 需求不追溯旧已交付 GA；新 fix/新 testing 适用。
- 旧测试报告无 `验证方式与范围裁剪`：legacy 无 release-blocker 可 warning；v2/release-blocker 强制。低风险本地需求无上线后章节不报错。
- 与 I9 共享 `runBy`/独立执行规则，不重复定义；与 TODO 44～49 的隔离测试角色（`req-test-designer`/`req-tester`）兼容：独立执行者为 tester，不是设计者。

#### 验收测试

- **正例**：release-blocker NFR 由 `req-tester` 调 `req_verify(names=["nfr"])` 产出有效 EV → 独立验证通过；仅 developer EV + 报告 `验证方式：仅证据汇总` + 范围/残余风险 + resolved ESC acceptedItems `evidence-summary` → 允许汇总但不标注独立验证通过；低风险本地需求（无 release-blocker）GA 无上线后章节 → 通过；高风险 release-blocker 有监控/告警/观察期/回滚 → 通过；有 `post-release:<ID>` ESC 接受 → 通过并记录。
- **反例**：release-blocker 仅 developer EV 且无 summary 标记/ESC → `ERR-NFR-055/056`；summary 标记缺裁剪范围/授权/残余风险 → `ERR-NFR-056`；summary 写成“独立验证通过” → 阻断；高风险缺监控/告警/观察期/回滚任一 → `ERR-NFR-057`；低风险需求被强加上线后流程（按条件应不适用，测试确保不误报）；legacy 证据伪造 tester runBy（服务端按入口角色写入，不采信调用方自由文本）。
- **回归**：`test/independent-verification.test.mjs`（新建）；`test/defect-nfr-evidence.test.mjs`、`test/lifecycle.test.mjs`、`test/plugin.test.mjs` 更新；GA 文档/章节测试。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 所有 NFR 都被要求独立/上线后，流程过重 | 仅 release-blocker NFR 强制独立；上线后仅高风险三域+release-blocker；低风险豁免；summary 授权路径保留人工裁剪空间 |
| “仅证据汇总”变相放行 | IMP-0047 显式标记+范围/授权/残余风险缺一阻断；GA 不得等同独立验证；`release-blocker` 不能用普通豁免替代独立复测 |
| runBy 被伪造 | 由服务端入口角色/上下文写入，不接收调用方填 runBy；evidence 审计事件记录；测试断言按入口 |
| 与 TODO 40/OPT-01 结构化报告冲突 | `finalVerdict`/`verificationSummary` 作为同一结构化模型的字段；`ga.ts` 不写第二套正则；旧报告兼容 warning |

#### 实施步骤/依赖

PR-E9（与 I9 同 PR 或先 I9 后 H8）；依赖 PR-E0（Evidence/选择器）、PR-E1（testing 门禁）、PR-E7（release-blocker 判定/实测值）；IMP-0047 为本文引用，不新建改进项。

---

### 4.8 I1（TODO 58）TC↔EV 校验与严格结论（P0）

#### 目标

每个计划 TC 最终状态只能是：有效执行通过 / 有效执行失败并阻断 / 未执行且该 TC 已真人接受；EV 必须存在、非 baseline、exit 0、当前指纹、用途可满足、结构化或人工映射到该 TC；拒绝 EV-999、借用 build EV；报告「用例结果」「计划 vs 实际」「结构化结果」三方一致；`executionOutcome`/最终结论严格枚举，禁止 `/通过/` 子串（“未通过/不通过”不通过）；与 H1 共用选择器。

#### 现状定位

- `src/validation.ts:3067-3084` 用例结果只要求结果非 pass/not_run 报错；`:3132-3137` 通过 TC 的 `证据ID` 只匹配 `/EV-\d{3}/`；`:3086-3165` 计划 vs 实际只做存在/结果字段/未执行升级（且升级只查 resolved 未精确检查 acceptedItems 匹配 TC）；`:3218-3221` 最终结论 `/PASS|通过/`；`:3213` NFR 结论子串。
- `src/validation.ts:2369-2377` `executionOutcome` 已按整串枚举但缺“未通过/不通过/未达标”为 fail 的显式规则/未知拒绝（当前会 unknown；需统一严格解析）。
- TODO 47 已在 `src/test-evidence.ts`/`src/test-tc-map.ts` 设计 `testCaseEvidenceBlockers`/`evidenceMapsTc`/`parseReportEvidenceCell` 与 `ERR-EVID-020..023`；本项复用该实现与签名，**不新建平行模块**。
- `src/service/ga.ts:343` 的测试结论正则（TODO 40）也需改结构化。

#### 方案与接口

复用 TODO 47 §3.4.3 的 `testCaseEvidenceBlockers(input)`、`evidenceMapsTc`、`parseReportEvidenceCell`、`tcIdMatches`；本项只补以下明确行为（如隔离设计已实现则直接接收，不重复写）：

1. **TC 最终状态三选一**（每计划 TC）：
   - `pass`：实际结果=通过 + 至少一个有效 EV + 结构化/人工映射到该 TC；
   - `fail`：实际结果=失败 → 阻断（保留失败记录/失败原因，不得被“未执行/接受”覆盖）；
   - `not-run-accepted`：实际结果=未执行 + 该 TC 被 resolved ESC 的 `acceptedItems` **精确**接受（按 TODO 35 的精确匹配器，不接受 `TC-001` 匹配 `TC-0010`、`*` 仅显式通配）；否则 `ERR-TEST-008`/`ERR-EVID-021`；
   - 其他/未知 → error，不默认 pass/not_run。
2. **EV 有效性**（所有声称 pass 的 TC）：存在（`ERR-EVID-020`）；`baseline!==true`、`exitCode===0`、`fingerprint===当前指纹`（否则 `ERR-EVID-020`/`ERR-EVID-032`）；`effectivePurpose` ∈ 允许集合：通常 `functional|test|targeted|unit|smoke|nfr`；`build`/`lint` 不可作 TC 执行证据（`ERR-EVID-031`）；纯 `scope="global"` 但 purpose=build 不满足；EV 是 `pre-fix`/失败不得满足通过（`ERR-EVID-032`）；`release-blocker` NFR 的 TC 还需满足 H8 独立规则（若 TC 映射 `nfr` TDP）；多 TC 共享一份 functional EV 时每个 TC 必须有各自映射，不能只填同一 EV 编号。
3. **映射**：
   - 优先 `Evidence.parsedSummary`（`reliable===false` → `ERR-EVID-004`；`evidenceMapsTc` 用 `tcIdMatches` 精确匹配 case id/name/file）：存在匹配且 case passed → `structured-pass`；匹配 failed/skipped 而报告称通过 → `ERR-EVID-022`；无匹配 → `unmapped`。
   - 无结构化结果/无匹配：报告 §7 `证据映射/说明` 必须给出测试名/断言的对应（非占位、≥8 字符，含具体测试名/断言），`ERR-EVID-021`（legacy warning）；同一 EV 多 TC 各自有说明；只填 EV 编号不算映射。TODO 44～49 的 `tc-map.json` 映射与扫描结果同样可用。
   - `manual/review` TC：须列入「未覆盖/未自动化条目」并有精确接受该 TC 的 ESC（与计划 `证据模式` 一致），不依赖风险关键词；不得用自动 EV 冒充 manual 完成。
4. **三方一致**：
   - `validateTestReport` 读取计划 TC 集合（冻结 TC 若 TODO 46 已落地；否则计划 TC）；每 TC 必须有 §2 用例结果、§7 计划vs实际；两者结果一致（现有比较保留但使用严格枚举）；结构化结果（有则）与两者一致；`结果`/`实际结果` 与 `最终结论`/`finalVerdict` 一致 → `ERR-TEST-030`（TODO 47 既有）。
   - 最终 `finalVerdict` = 所有计划 TC 均 `pass`（无未接受 not-run、无 fail、无 open 缺陷、无 NFR 失败/缺证据，且 H3 zero 分支）；由 `testCaseEvidenceBlockers`/`nfrEvidenceBlockers` 联合计算；报告结论与计算不一致 → `ERR-TEST-030`。
5. **严格结论解析**（`src/evidence-model.ts` 单一函数，validation 与 GA 共用）：

```ts
export type StrictOutcome = "pass" | "fail" | "not-run" | "invalid";
export function parseStrictOutcome(raw: string, kind: "tc-result" | "final-conclusion" | "nfr-conclusion"): StrictOutcome {
  const s = raw.trim().toLowerCase();
  if (kind === "tc-result") {
    if (["通过", "pass", "passed", "ok"].includes(s)) return "pass";
    if (["失败", "fail", "failed", "未通过", "不通过"].includes(s)) return "fail";
    if (["未执行", "未运行", "未覆盖", "未自动化", "not run", "not executed", "unexecuted", "skipped", "pending", "todo"].includes(s)) return "not-run";
    return "invalid";
  }
  if (kind === "final-conclusion") {
    if (["pass", "通过"].includes(s)) return "pass";
    if (["fail", "失败", "不通过", "未通过"].includes(s)) return "fail";
    return "invalid";
  }
  // nfr-conclusion
  if (["pass", "通过", "达标"].includes(s)) return "pass";
  if (["fail", "失败", "未通过", "不通过", "未达标"].includes(s)) return "fail";
  return "invalid";
}
```

   - **禁止使用 `String.includes`/正则子串**判断通过/失败；`未通过`、`不通过`、`未达标`、`通过但有风险`、`部分通过` 均不得为 pass（`部分通过`→ invalid/fail，不能放行）。`executionOutcome` 改为调用 `parseStrictOutcome`，并在 `validateTestReport` 中显式将“未通过/不通过/未达标”判 fail；NFR 章节/最终结论同函数。
   - `src/service/ga.ts:343` 删除 `/PASS|通过/`，改用 `validateTestReport(...).data.finalVerdict`（TODO 40），报告失败/否定时 GA 测试结论写“未通过/见测试报告”，不写“通过”。

#### 模板/门禁/评审改动

- `test-report`模板 §5 最终结论说明只允许 `PASS`/`通过` 或 `FAIL`/`不通过`/`未通过`/`失败`，禁止在结论中写解释性句子；§4 NFR 结论同严格枚举；§7 `证据映射/说明` 列（TODO 47）；`TS-24` 文案补 I1 证据有效性/否定结论。
- `validateTestReport` 调用 `testCaseEvidenceBlockers`（传入当前指纹/计划/结构化字段）；`validateArtifact` 的 options；`gates.ts` testing/GA 消费返回的 `finalVerdict`；`review-input` 展示 TC↔EV 结论/缺失项。
- `src/service/review.ts` 的 test_code_review 提交前校验复用；`test-report` 独立评审（I4）仅按风险启用。

#### 兼容迁移

- 旧报告/旧 TC 结果：`executionOutcome` 兼容旧 `passed/ok/failed/skipped` 枚举，但否定词不再判 pass；legacy 报告无 `证据映射/说明` 且无结构化结果时，I1 底线仍校验 EV 存在/有效/当前指纹/用途，映射缺失仅 warning（TODO 47 legacy 规则）；v2/enforced 必须映射。
- 旧 evidence 无 `purpose/parsedSummary`：按 §3.2 推断 purpose；无 parsed 走人工映射/legacy warning；`baseline=true`、exit≠0、旧指纹一律阻断（不再只看格式）。
- TODO 47 先落地：直接使用其 `testCaseEvidenceBlockers`；本项只需更新 validation 调用、严格解析函数与 GA 结论；不并存两个 `testCaseEvidenceBlockers`。
- `SUP-NNN` 按 TODO 46 单独校验，不进入冻结 TC 集合；I1 不改其语义。

#### 验收测试

- **正例**：计划 TC-001/TC-002，共享当前 functional EV 且 parsedSummary 分别映射通过（或各自人工说明）→ 通过；TC 未执行但 ESC acceptedItems 精确含 `TC-003` → not-run-accepted 通过；失败 TC 对应 fail → 门禁阻断；结构化 passed 且报告通过、三方一致 → finalVerdict pass；`PASS`/`通过` 严格通过；`FAIL/未通过` 被识别 fail。
- **反例**：报告 EV-999 不存在 → `ERR-EVID-020`；借用 build EV（即使当前指纹/exit 0）→ `ERR-EVID-031`；baseline/exit=1/旧指纹 EV → `ERR-EVID-020/032`；共享 functional EV 只填编号无映射 → `ERR-EVID-021`；结构化 case failed/skipped 但报告通过 → `ERR-EVID-022`；人工映射占位“见测试” → `ERR-EVID-021`；未执行未接受/接受不精确（TC-001 vs TC-0010）→ `ERR-TEST-008`；用例结果、计划vs实际、结构化结果不一致 → error；最终结论写“未通过/不通过”被当通过（回归断言）→ 必须不是 pass；最终结论写“通过（部分）” → invalid；finalVerdict 与报告结论矛盾 → `ERR-TEST-030`；GA 文档把未通过写通过 → 阻断。
- **回归**：`test/tc-evidence-strict.test.mjs`（或扩展 `test/test-tc-evidence.test.mjs`）；`test/defect-regression-layering.test.mjs`、`test/lifecycle.test.mjs`、`test/simple-mode-*`、`test/design-coverage-gate.test.mjs` 更新；`test/ga` 结论测试（TODO 40 协作）。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 与 TODO 47 重复实现 | 引用 `test-evidence.ts`/`test-tc-map.ts`，本项仅改校验接入/严格解析/模板；`tcIdMatches` 单一实现 |
| 旧报告因无映射被大量阻断 | legacy 映射 warning、底线 EV 有效仍阻断；v2/新需求 strict；夹具更新并保留 legacy 断言 |
| 多 EV/多 TC 映射歧义 | 每 TC 必须结构化匹配或独立人工说明；共享 EV 不能只凭编号；`evidenceMapsTc` 返回逐 TC 判定 |
| 严格枚举误伤合法表述 | 模板限定枚举；非枚举/解释性文字报 error 提示改写；不接受“部分通过/通过但有风险” |

#### 实施步骤/依赖

PR-E1（与 H1/严格结论/I3 同 PR 或紧随 PR-E0）；依赖 TODO 47 的模块（若尚未实施，先落 TODO 47 的 `test-evidence.ts`/`test-tc-map.ts` 最小实现，PR 顺序可把 TODO 47 作为 PR-E1 前置）；H1 的 `nfrEvidenceBlockers` 与 `testCaseEvidenceBlockers` 共用 `selectEvidence`/`nfr-measurement`，不复制 EV 检查。

---

### 4.9 I3（TODO 59）统一阶段证据矩阵（P0）

#### 目标

定义单一事实源 `STAGE_EVIDENCE_MATRIX`/`stageEvidenceBlockers`：development 已有 build/unit/functional；testing/GA 至少当前指纹 build、unit、functional，并按需求适用 smoke、NFR、缺陷 targeted/批次 global 等；若 functional 聚合 build/unit 必须配置+结构化结果显式证明，不能靠命令名；矩阵供门禁、缓存（OPT-09）、nextActions（OPT-10）共用；legacy 兼容迁移。

#### 现状定位

- `src/gates.ts:438-447` development 自建 `evidenceFingerprint(state, ["build"], ...)` 等；`:470-509` testing 只查 functional/test + 自建 NFR EV 存在性；`:511-526` ga_analysis 只校验 test-report，不查 build/unit/functional/smoke/NFR 当前证据。
- `src/gates.ts:218-240` `evidenceFingerprint` 取 `state.evidence` 中该 kind 最新记录，不检查 purpose/useScope/结构化/尝试顺序；其他模块（cache/nextActions）各自推断证据需求。
- `src/service/dev.ts:438-448` `evidenceScope` 的旧规则会误把非功能标 global；TODO 32 基线安全子集、TODO 33 工作区干净、OPT-09 缓存、OPT-10 nextActions 均需共享证据需求视图。

#### 方案与接口

`src/stage-evidence.ts` + `src/evidence-gates.ts`：

```ts
export type EvidenceStage = "development" | "testing" | "ga_analysis" | "ga";

export interface StageEvidenceRequirement {
  id: string;                         // 稳定 key，供缓存/nextActions/错误定位
  label: string;
  purposes: EvidencePurpose[];        // 任一满足；如 ["functional","test"]
  condition?: (state: RequirementState, ctx: StageEvidenceContext) => boolean;
  allowAggregate?: boolean;           // functional 可聚合 build/unit 时
  allowManualAcceptance?: boolean;    // 仅 required/人工类型
  errorCode: string;
}

export const STAGE_EVIDENCE_MATRIX: Record<EvidenceStage, readonly StageEvidenceRequirement[]> = {
  development: [
    { id: "build", purposes: ["build"], label: "构建", errorCode: "ERR-EVID-030" },
    { id: "unit", purposes: ["unit"], label: "单元测试", errorCode: "ERR-EVID-030" },
    { id: "functional", purposes: ["functional", "test"], label: "功能测试", errorCode: "ERR-EVID-030" },
  ],
  testing: [
    { id: "build", purposes: ["build"], label: "当前构建", errorCode: "ERR-EVID-034" },
    { id: "unit", purposes: ["unit"], label: "当前单测", errorCode: "ERR-EVID-034" },
    { id: "functional", purposes: ["functional", "test"], label: "当前功能测试", errorCode: "ERR-EVID-034", allowAggregate: true },
    { id: "smoke", purposes: ["smoke"], label: "界面冒烟", condition: smokeRequired, errorCode: "ERR-SMOKE-001" }, // 既有 smoke blocker 仍为权威 protocol 检查
    { id: "nfr", purposes: ["nfr"], label: "NFR 实测", condition: nfrRequired, errorCode: "ERR-NFR-020" },
    { id: "defect-regression", purposes: ["targeted", "functional", "test"], label: "缺陷回归", condition: defectsOpen, errorCode: "ERR-DEF-002/ERR-EVID-030" },
  ],
  ga_analysis: [/* 同 testing：当前指纹 build/unit/functional/smoke/nfr/defect 证据全部仍须有效 */],
  ga: [/* 同 testing：交付前再次确认 */],
};
export function stageEvidenceBlockers(state, stage, ctx?): EvidenceBlocker[];
export function stageEvidencePlan(state, stage): StageEvidenceRequirement[]; // 只返回适用项，供 brief/nextActions/缓存
```

- **矩阵内容**：development 保持现有三项（但改走选择器/矩阵，不再自写 `evidenceFingerprint`）；testing/GA 必须 build/unit/functional 当前指纹有效；smoke 条件 = 既有 `smokeRequirement`/`smokeEvidenceBlockers`（不重写 smoke 协议）；NFR 条件读取 `nfrEvidenceIndicatorsFor`/计划声明（H3 零适用=不适用；review/manual 型由 nfrEvidenceBlockers 分支，不要求 nfr EV；矩阵只列自动型）；缺陷条件由 `state.defects` 与 OPT-08 批次状态决定（局部/批次全局证据由 `defectRegressionLayeredBlocker`/批次函数判定，矩阵给出“存在未闭环缺陷时执行”的入口，不复制缺陷时序规则）。
- **functional 聚合 build/unit 的证明**：默认不聚合；仅当 `state.config.commands.functional` 被显式配置在 `state.config.aggregates.functional` 且其 `parsedSummary.phases` 明确覆盖 `build`/`unit` 且全部 passed，或 `parsedSummary` 结构化结果包含对应 phase/suite 证明（`OPT-07` 扩展 `phases`，或显式聚合 runner JSON）；否则缺 build/unit 即阻断（`ERR-EVID-033`）。命令名含“build/test”不算证明。配置 schema 新增可选：
  ```ts
  interface RequirementConfig {
    // 既有 commands/autoDetected...
    aggregates?: Record<string, { includes: Array<"build" | "unit">; proof: "structured" }>;
    /** 可选：更高层证据格式/槽位配置沿用 OPT-07。 */
  }
  ```
  `req_config` 校验；aggregates 只允许声明 `functional` 包含 `build`/`unit`（不允许声明 nfr/smoke）；`proof` 固定 `structured`；非法 `ERR-CFG-030`。`stageEvidenceBlockers` 对每个被聚合槽位要求 `parsedSummary.reliable===true` 且 phases 中有对应 slot passed；否则报 `ERR-EVID-033`。
- **最新/全部尝试**：每个 requirement 用 `selectEvidence` 取最新满足；`state.evidence` 同 purpose/scope/slot/fingerprint 的最新一次失败不被更早成功覆盖；失败证据需重跑/修复；不按 `kind` 简单 `find`。
- **共享**：`stageEvidencePlan(state, stage)` 为 OPT-09 缓存提供 FACT（规则 key 含 `STAGE_EVIDENCE_MATRIX` 版本、当前指纹、config aggregate、适用条件输入）；OPT-10 的 `nextActions`/brief 使用同一 plan 生成“还需运行 build/unit/functional/nfr”提示，不再各写一套。`req_status` 展示 blockers 也消费同一函数。
- **当前阶段映射**：`canAdvance` 的 development/testing/ga_analysis 调用 `stageEvidenceBlockers`；`deliverGa` 在 ga 阶段调用；`code_review`/`test_code_review` 不要求运行证据（artifact/评审哈希由 I4 处理）；smoke 协议检查仍走 `smokeEvidenceBlockers`（`gates.ts:301` 公共区），矩阵只指向它，避免重复错误文案。
- **基线**：`baseline=true` 永远不计入矩阵；`pre-fix`/`phase=baseline`（除 H7 基线比较由缺陷函数读取）不计入通过；`dirty` 证据不计入最终出口。

#### 兼容迁移

- 矩阵是门禁收口：旧 testing 只查 functional 的绕过被修复（安全底线，legacy 也查）；现有夹具若缺当前 build/unit 证据，需在夹具中补 `req_verify` 或等效证据（§6.2），不保留“测试阶段可不查 build/unit”的旧断言。
- `functional` 默认不聚合（保守）；确有单命令聚合的项目在 `req_config` 声明 `aggregates` + 提供结构化 phases，否则必须分别运行 build/unit。legacy 旧 state 没有 aggregates 配置 → 不聚合。
- 矩阵版本写入缓存 key（OPT-09 若已落地）；未落地时 `stageEvidencePlan` 仍为 brief/status 单一来源，后续 OPT-09/10 直接接。

#### 验收测试

- **正例**：testing 有当前指纹 build/unit/functional 通过、非 baseline → 通过；缺 build 但 functional 配置 `aggregates.functional={includes:["build","unit"],proof:"structured"}` 且 parsedSummary.phases 显示 build/unit passed → 通过；smoke 条件触发且当前 smoke 通过 → 通过；NFR 非零适用按 H1 通过；零适用 → nfr 项不要求 nfr EV；ga_analysis 同样检查；缓存/nextActions 返回同一 plan/缺项。
- **反例**：testing 只有 functional 通过、无当前 build/unit → `ERR-EVID-034`；build/unit 是旧指纹/失败/baseline → 阻断；只改 `scope="global"` 的 build/lint/nfr/smoke 不能满足 functional/缺陷全局回归 → `ERR-EVID-031`；functional 命令名含 test 但未配置 aggregate/phases → 缺 build/unit 阻断 `ERR-EVID-033`；aggregate 声明了但 parsedSummary.reliable=false / phases 缺 unit → `ERR-EVID-033`；ga_analysis 缺当前 functional/unit/build → 阻断；缺陷修复后测试出口旧 build/unit 被旧实例放过（回归）。
- **回归**：`test/stage-evidence-matrix.test.mjs`（新建）；更新 `test/lifecycle.test.mjs`、`simple-mode-*`、`ui-smoke-gate.test.mjs`、`cache-pathspec.test.mjs`（若缓存）与 `test/plugin.test.mjs` 文案。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 现有夹具大量缺 build/unit | 夹具补证据/统一 helper；保留“旧证据不满足”的安全语义；PR 单独提交并全量回归 |
| functional 聚合配置增加复杂度 | 默认关闭；必须结构化 phases；不允许靠命令名；无法证明就分别运行 |
| 矩阵与 smoke/缺陷/NFR 规则重复 | 矩阵只列入口/条件，具体协议/时序/NFR 判定委托 `smokeEvidenceBlockers`/缺陷函数/`nfrEvidenceBlockers`；错误不重复输出 |
| 与 OPT-09/10 接口漂移 | 只导出 `STAGE_EVIDENCE_MATRIX`/`stageEvidencePlan`；缓存 key 含矩阵版本；nextActions 读同一函数；测试断言两者一致 |

#### 实施步骤/依赖

PR-E0（选择器/类型）→ PR-E1（矩阵+门禁接入）；依赖 H1/I1 共享选择器；OPT-09/OPT-10 若并行，仅通过 `stageEvidencePlan` 接入；TODO 32 基线安全子集/TODO 33 工作区干净由各自 PR 保证（矩阵不重复）。

---

### 4.10 I4（TODO 60）评审后变更检测（P1）

#### 目标

跨阶段检测 code_review/test_code_review 批准是否匹配当前范围哈希/测试哈希；testing/GA 进入前检查；契约/共享状态/blocker-major 修复/断言删除必须 scoped-diff 或完整重审；文档/低风险局部修复走批次策略（OPT-08/第 26 项、TODO 14～18）；test-report 独立评审仅 release-blocker/高风险/带人工豁免按需，普通报告结构化门禁，避免重型化。

#### 现状定位

- `src/gates.ts:60-91` `currentReviewHash` 在 code_review 返回 `${artifactHash}:${reviewScopeHash(...)}`，test_code_review 类似；`reviewGate`（`:93-154`）只在当前评审阶段运行。`src/service/review.ts:208` 提交时算 currentHash，`:366-388` 将 `codeFingerprint`/`testCodeFingerprint` 写入 Submission。`src/gates.ts:450-526` testing/GA 不检查评审批准是否与当前哈希一致。
- `src/review-scope.ts` 提供 `reviewScopeHash`/`reviewScopeBlockers`；`src/git.ts:304-355` 提供 `codeFingerprint`/`reviewScopeFingerprint`/`testCodeFingerprint`；`src/service/review-input.ts:531` 材料 reviewHash；`src/constants.ts` 的 `CHECKLISTS` 有 CR/TR 检查项。
- test-report 当前无独立评审；`src/service/ga.ts:343` 结论正则需结构化（TODO 40）。

#### 方案与接口

1. **记录批准时的范围哈希**（新增可选字段，旧 state 兼容）：

```ts
// ReviewSubmission 新增
export interface ReviewSubmission {
  // ...既有...
  /** 提交时对应评审范围的指纹（code_review=产品源码范围；test_code_review=测试源码范围）。 */
  scopeHash?: string;
  /** 完整指纹沿用既有 codeFingerprint/testCodeFingerprint；批准时的提交/分支上下文用于审计。 */
  approvedHead?: string;
  reviewRoundKind?: "initial" | "post-approval-scoped" | "post-approval-full";
  /** post-approval-scoped：相对上次批准 scopeHash 的增量文件（由服务端计算，不信任调用方） */
  deltaFiles?: string[];
}
```

- `reviewSubmit` 在锁内保存 `scopeHash = reviewScopeHash(state, stage)`（若 `state.baseCommit` 缺失则按旧逻辑/记录无法证明，不阻断旧流程但 I4 标记）；`test_code_review` 保存测试范围 hash；`approvedHead` 仅审计。旧提交缺 `scopeHash`：用既有 `codeFingerprint`/`testCodeFingerprint` 作为 legacy 兜底（`:366-388` 已写），两者也没有时 warning（legacy）或阻断（v2 新批准必有）。

2. **`staleReviewBlockers`**（`src/review-staleness.ts`）：

```ts
export type StaleChangeClass =
  | "none" | "docs-only" | "low-risk-local-batch"
  | "scoped-diff-required" | "full-re-review-required";

export interface StaleReviewAssessment {
  source: "code_review" | "test_code_review";
  approvedScopeHash?: string;
  currentScopeHash?: string;
  changed: boolean;
  changedFiles: string[];
  classification: StaleChangeClass;
  reasons: string[];
  requiredReview?: "none" | "scoped-diff" | "full";
  requiredBatchId?: string;
}
export function assessReviewStaleness(state: RequirementState, ctx?: {
  currentProductScopeHash?: string; currentTestScopeHash?: string;
}): StaleReviewAssessment[];
export function staleReviewBlockers(state: RequirementState, targetStage: "testing"|"ga_analysis"|"ga", ctx?): EvidenceBlocker[];
```

判定流程：

1. 在 testing/ga_analysis/ga 前，找到 code_review 与 test_code_review 的最新 **approved** 提交（按 reviewer 最新提交/ReviewCycle 状态），取其 `scopeHash`（旧用 `codeFingerprint/testCodeFingerprint`）与当前 `reviewScopeHash(state,"code_review"/"test_code_review")` 比较；若仍有 open finding/未闭环观察等既有门禁已阻断，不重复。
2. 相同 → 不变；若有差异 → 调 `assessReviewStaleness` 分类：
   - **changedFiles** 来自 `reviewScopeForState` 对应阶段 + `git diff` 自批准 commit（若提交记录无 `approvedHead`，用 base..HEAD 当前范围文件与批准 hash 对比；无法定位 delta 时保守按当前范围文件全部）。
   - **docs-only**：变更文件不在产品/测试评审范围内（如 docs、evidence 日志、交付件本身）→ `none`（不阻断；评审材料不需要重取；但若 dev-report artifact hash 变化，仍按现有 artifact 规则处理）。
   - **断言删除/测试弱化**（test_code_review 或产品代码内测试）：test diff 中出现删除/注释掉断言（`assert|expect|should|throws` 行删除）、删除测试用例/跳过标记（`skip|todo|only`）而没有等价替换 → `full-re-review-required`（不允许仅 scoped）。
   - **契约/共享状态**：变更文件属于设计声明的契约/接口/字段/帧/UI/状态机实现文件（从注册表/设计文件清单解析，解析失败按 fail-closed 处理，不吞错）→ `full-re-review-required`（或 scoped-diff 若仅局部兼容补充？本设计保守：契约/共享状态变更至少 scoped-diff；涉及语义变化/接口字段增删 → full；由规则函数判定，写入 reasons）。
   - **blocker/major 修复**：批准后该范围有 `blocker`/`major` 缺陷修复且 fixedAt 晚于批准 → 至少 `scoped-diff-required`；`blocker` 或跨模块/契约 → `full`（由 OPT-08 `reworkRequirement`/严重级别判定）。
   - **低风险 local 缺陷批次**：变更在 OPT-08 的 defect 批次内、`impactScope=local`、非 blocker/major、不触契约/共享状态/构建配置、已有当前 targeted+批次 global 证据、测试角色已确认 scope → `low-risk-local-batch`：不要求重审，但必须记录处置（批次 ID、测试确认、验证证据），并在测试报告/GA 说明“评审后按 local 批次策略修改”；依赖 `ChangeBatch`（旧 state 无批次 → 不允许此通道，保守 scoped-diff）。
   - 其余源码/测试变更 → `scoped-diff-required`（reviewer 只看增量）。
3. `staleReviewBlockers` 返回：
   - 分类 `none` 或 `low-risk-local-batch` 且有处置记录 → 无 blocker（后者产生 warning/审计事件）；
   - `scoped-diff-required` → `ERR-REV-040/041`，要求对对应评审阶段做后置 scoped-diff 重审（提交/材料见下）或完整重审；
   - `full-re-review-required` → `ERR-REV-040/041`，要求完整重审（新批准匹配当前 scopeHash）。
4. **后置重审机制（不新增 Stage）**：复用现有 `req_review_input`/`req_review_submit`，新增 `reReview` 目标能力（在 `testing`/`ga_analysis`/`ga` 阶段允许 `stage=code_review|test_code_review`）：
   - `req_review_input(stage=code_review|test_code_review, reReview=true)`：材料由 `review-input.ts` 构造，保留当前完整范围 diff（满足“仍分页取完”）+ 顶部「评审后增量（上次批准以来 changedFiles/delta diff）+ 上次批准摘要」；材料记录仍按 `ReviewInputDelivery` 写入，`artifactHash` 使用当前 `currentReviewHash`（scope 变了哈希也变）；只有该阶段必需评审人可取。
   - `req_review_submit(stage=code_review|test_code_review, reReview=true, decision, checklist, ...)`：锁内复核当前 scopeHash 与材料 digest；批准写入新的 `ReviewSubmission`（`reviewRoundKind="post-approval-scoped"|"post-approval-full"`、`scopeHash`、`deltaFiles`、`inputDigest`、`approvedHead`）；`full` 重审仍走完整材料/全部检查项，`scoped-diff` 的检查项聚焦变更+关联 CR/回归；finding 归属仍用该 stage/ownerRole；不新增 `STAGE_META`/不改变正常阶段推进。
   - `staleReviewBlockers` 认可“最新 approved 提交的 scopeHash === 当前 scopeHash”即可（无论是初次还是后置重审）；因此复审后 gate 放行；若复审时 scope 又变，继续阻断。
   - 可选 `req_review_submit(..., reReview)` 仅在 testing/ga_analysis/ga 且存在 staleness 时启用；正常评审阶段不受影响。`index.js` schema 加 `reReview?: boolean`（默认 false）。

3. **test-report 按需独立评审**：
   - 触发 `testReportReviewRequired(state, report)`：`release-blocker` NFR；高风险 NFR/关键 TC；报告包含任何 `acceptedItems` 人工豁免/未自动化风险；或 `state.type=hotfix` 的 release-blocker；普通报告（无上述）不要求，继续由结构化门禁（testCaseEvidenceBlockers/nfrEvidenceBlockers/stageEvidenceBlockers）把关。
   - 评审记录 `TestReportReview`（不新增 Stage）：
     ```ts
     export interface TestReportReview {
       id: string;                    // TRR-001（新的审计实体；与 TR 检查项编号不同形态，避免冲突；由服务端生成）
       artifactHash: string;          // test-report sha256
       reportVersion?: number;
       reviewer: Role;                // req-quality-reviewer
       decision: "approved" | "changes_requested";
       summary: string;
       checklist: ReviewChecklistItem[];
       inputDigest?: string;
       submittedAt: string;
     }
     RequirementState.testReportReviews?: TestReportReview[];
     ```
   - 工具复用 `req_review_input(target="test-report")` / `req_review_submit(target="test-report")` 还是新工具？为减少变化，设计为扩展现有工具可选 `target?: "artifact"|"test-report"`，默认 artifact；`target="test-report"` 仅在 testing/ga_analysis/ga、当前 stage 允许，评审人为 `req-quality-reviewer`（材料由 `review-input.ts` 提供：test-report、计划、证据摘要、接受记录，不含无关实现解释）；可在 `req_review_submit` 的 `stage` 保持 `testing`（该目标不进入 `STAGE_META`），服务端按 `target` 分支校验并写 `testReportReviews`；`req_artifact(test-report)` 之后、testing 门禁前完成；缺/未批准且 required → `ERR-REV-042`。
   - `testReportReviewRequired=false` 时无记录要求，不跑评审；文档/模板写明“按需，不新增全员会议”。
   - （若架构评审认为扩展现有评审工具 `target` 复杂，可等价新增轻量 `req_report_review`；本设计推荐复用 `review-input`/`review` 实现，不复制材料分页/校验逻辑。）

#### 模板/门禁/评审改动

- `src/constants.ts` 模板/简报加“评审后修改必须按影响面重审/批次处置”；`TS-31`（评审后变更/按需报告评审）；`review-input` 材料头部增量与上次批准信息；`checklist` 对 scoped-diff 重审仍要求必要 CR/TR 项（不弱化）。
- `src/gates.ts` testing/ga_analysis 调 `staleReviewBlockers`；`deliverGa` 同样；`reviewGate` 保持当前阶段原有功能。
- `src/service/review.ts` 保存 scopeHash；`src/service/review-input.ts` 计算 delta；`src/review-staleness.ts` 分类；`src/service/ga.ts` 保存/校验 test-report review；`index.js` schema 加 `reReview`/`target`；`src/service/common.ts`/`roles.js` 文案。

#### 兼容迁移

- 旧批准无 `scopeHash`：用 `codeFingerprint`/`testCodeFingerprint` 兜底；再无则 legacy warning（不追溯旧已交付）；新批准必写 `scopeHash`。
- 旧 state 无 `changeBatches`：低风险 local 批次通道不可用（按 scoped-diff 保守处理）；OPT-08 落地后启用。
- docs 变更不在范围哈希内（`reviewScopeHash` 只含 scope.included），不触发重审；但 dev-report/test-report artifact 变更走原 artifact 哈希规则。
- 后置重审不改变阶段；需要完整重审时仍在当前阶段用 `reReview` 提交，不要求回退状态机；若当前阶段不允许（如 ga 已完成），走 CR/重新打开流程由现有工具处理。

#### 验收测试

- **正例**：批准后只改 docs/evidence → `none` 放行；批准后通过后置 scoped 重审（reviewer 取增量材料并批准，scopeHash 匹配当前）→ testing/GA 放行；低风险 local 缺陷在 OPT-08 批次内、非 blocker/major、无契约/共享状态、tester 确认并有 targeted/global 证据 → 按批次策略放行并记录 warning/处置；普通报告无 test-report review → 通过；release-blocker 报告经 `req-quality-reviewer` 按需批准 → 通过；断言删除触发 full 重审后通过。
- **反例**：code_review 批准后修改源码，无重审/无批次处置 → testing `ERR-REV-040/041`；test_code_review 后改测试（或删断言）未重审 → 阻断（full）；只改文件名/路径匹配相似但哈希不同 → 阻断；契约/共享状态/blocker-major 修复只做普通 local 通道 → 拒绝（full/scoped 必选）；低风险批次缺 batch/tester 确认/targeted 证据 → 阻断；summary-only/高豁免报告无 test-report review → `ERR-REV-042`；后置重审材料取的不是增量/未取完整 → 失败；复审后 scope 再次变化 → 仍阻断。
- **回归**：`test/stale-review.test.mjs`（新建）；更新 `test/review-scope.test.mjs`、`test/lifecycle.test.mjs`、`test/change-extension.test.mjs`、`test/defect-*`；保留“docs 不使 code_review 失效”的既有测试并补 testing 场景。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 把正常返工搞成重型重审 | 低风险 local 走 OPT-08 批次；docs 不触发；scoped-diff 只审 delta；test-report 仅高风险按需；完整重审限契约/共享状态/断言删除/blocker |
| 后置重审绕过原评审角色/材料 | 复用 `req_review_input` 完整分页/角色/材料 digest；服务端计算 scopeHash/delta，不信任调用方；缺材料拒绝 |
| legacy 无 scopeHash 误判 | 用既有 codeFingerprint/testCodeFingerprint 兜底；缺失仅 legacy warning；新 state 必写 |
| 与 OPT-08/第 26 项语义冲突 | 低风险通道读取 OPT-08 `ChangeBatch`/`reworkRequirement`，不另造批次模型；默认 strict 下可配置为必须重审（策略同 TODO 18） |

#### 实施步骤/依赖

PR-E3；依赖 PR-E0（证据/类型）/PR-E1（测试门禁）；OPT-08 批次落地前低风险通道关闭（保守 scoped-diff）；test-report 按需评审可在 PR-E3 后置子 PR，普通报告门禁不受影响。

---

### 4.11 I6（TODO 61）可执行 TC 清单与映射（P1）

#### 目标

TC 字段/模板：`TC-ID | 设计/NFR 条目 | 测试文件+测试名 | 级别 | 风险/优先级 | 前置与数据 | 操作 | 正向 oracle | 反向 oracle | 证据模式`；测试代码稳定 TC-ID 命名/注释映射；结构化执行输出 JUnit/JSON/TAP；插件校验 TC-ID 唯一、计划↔测试代码↔结果双向无孤儿；新模板/启用结构化证据后缺失映射、重复 TC、skipped/xfail、声称通过但结果缺失必须 error 或已接受升级；旧项目 warning；与 TODO 44～49 冻结计划/TC 身份、OPT-01/07 共用模型。

#### 现状定位

- 计划模板 TC 表 7 列（`src/constants.ts:921-924`、`:1021-1024`）；`validateTestPlan`（`src/validation.ts:2627-2671`）校验 TC ID 格式/唯一/引用 TP/REQ/FP 与预期非空，但没有测试文件+测试名、正/反 oracle、证据模式列；`validateTestReport` EV 只做格式/存在性（I1 修复）。
- TODO 45/47（未实施）已在 `test-design-isolation` §3.2/§3.4 定义 TDP、冻结 TC、`src/test-tc-map.ts`（扫描 TC-ID 映射，`tcIdMatches` 精确 token）、`src/test-evidence.ts`（`testCaseEvidenceBlockers`/`evidenceMapsTc`）、`ERR-EVID-020..023`；OPT-07（未实施）定义 JUnit/JSON/TAP/pytest/go-test 适配器。本项**不重写上述模块**。
- `src/service/dev.ts:455-469` `targetCovers` 双向子串（TODO 34 修复）；`src/constants.ts` test-code-review 检查项 TR-01..07（TODO 48 扩 TR-08/09）。

#### 方案与接口

1. **可执行 TC 计划表（v2 模板/解析）**：

| 列 | 要求 |
|---|---|
| TC-ID | `TC-\d{3}` 唯一；不得与 `SUP-NNN`/其它前缀混用；冻结集（TODO 46）为权威 |
| 设计/NFR 条目 | 覆盖的 TDP/设计条目（REQ/FP/TP/MOD/IF/字段/帧/UI/NFR-ID）非空，无孤儿；NFR 用 NFR-ID |
| 测试文件+测试名 | 测试代码中的稳定定位，如 `test/add.test.js > "TC-001 returns 2"`，与 `test-tc-map.ts`/`tc-map.json` 一致；多个用分隔符列出 |
| 级别 | 单元/集成/端到端/人工等（枚举或明确值；不替代证据模式） |
| 风险/优先级 | P0/P1/P2 或高/中/低；决定独立验证/H8/I9 关键用例（至少 P0/高风险） |
| 前置与数据 | 前置条件/数据快照/种子/环境；可引用计划确定性节 |
| 操作 | 步骤/命令/路径 |
| 正向 oracle | 可观察、可判定断言（非“通过/正常”占位；复用 TODO 45 强 oracle 规则） |
| 反向 oracle | 失败/边界/错误断言（存在性/契约/错误边界 TDP 必填失败信号） |
| 证据模式 | `automated`/`manual`/`review`；manual/review 须走未覆盖/人工接受 |

解析器 `parseExecutableTcTable(markdown)` 返回 `TcPlanRow[]`；v2 强制 10 列，legacy 7 列允许并 warning（旧列映射：ID/对应TP/REQ/类型/前置/步骤/预期/优先级）。重复 TC、缺列、占位 oracle、测试定位缺失 → `ERR-TEST-040`? 本项不新增测试计划错误码，复用 `ERR-EVID-023`（TC 映射/扫描）与 `ERR-TEST-040`? `ERR-TEST-040` 已分配给 I9 确定性节；避免冲突：v2 计划列缺失用 `ERR-EVID-020`/`ERR-EVID-023` 或新增 `ERR-TEST-043`（可预留；合入时登记）。建议：执行清单列缺失 `ERR-TEST-043`，TC 映射缺失/孤儿/重复 `ERR-EVID-023`（TODO 47），结果映射失败 `ERR-EVID-020..022`。错误码表补充：`ERR-TEST-043` = 可执行 TC 计划列缺失/格式非法（与 TODO 47 的 `ERR-EVID-023` 分工：计划结构 vs 代码/结果映射）。

2. **计划 ↔ 测试代码 ↔ 结果**：

- **代码映射**：复用 `src/test-tc-map.ts` 的 `scanTestTcMapping(codeDir, frozenTcIds)`；命名约定（测试标题/describe/函数名/紧邻注释含 `TC-xxx`；pytest `test_tc_001_`、Go `TestTC001`）与 `test/tc-map.json` 由 TODO 47 定义；本项只要求计划新增“测试文件+测试名”列与扫描结果交叉核对：计划中的定位必须能在扫描结果/映射中找到（v2/enforced）；缺失/孤儿/一测试多 TC/扫描截断 → `ERR-EVID-023`；legacy warning。
- **结果映射**：OPT-07 适配器解析 JUnit/JSON/TAP/pytest/go-test 输出；`mapCasesToTestCases(parsed, tcIds)` 用 `tcIdMatches` 精确 token；`testCaseEvidenceBlockers` 校验每个冻结/计划 TC 的结果：通过必须有结构化 passed 或人工映射；skipped/xfail/pending/todo/未运行不能算 pass；报告声称通过但结构化结果缺失/failed/skipped → `ERR-EVID-022`；声称通过但结果中完全没有该 TC 且无人工映射 → `ERR-EVID-021`；计划有 TC、代码无映射、结果无该 case → 双向孤儿 error（v2）或 legacy warning。
- **唯一/双向**：TC-ID 在计划唯一；代码扫描孤儿（代码中出现未计划 TC）error；结果中出现未计划/重复冲突 TC error；计划 TC 缺代码/结果/映射 error；`testCases` 写入 Evidence（可选）由服务端从 `parsedSummary`+人工映射计算，不信任报告自填。`SUP-NNN` 补充用例单独校验，不进入冻结 TC 集合。
- **证据模式**：计划 `证据模式=manual/review` 的 TC 必须列入报告 §8 未覆盖/未自动化条目并有精确接受 ESC；不能由自动 EV 冒充；`automated` 的 TC 缺结果/缺映射 error（v2）。

3. **与 TODO 44～49/OPT-01/07 分工**：

- 若 TODO 44～49 已落地：本项只做（a）计划模板补“测试文件+测试名/正反 oracle/级别/风险”等可执行列（TODO 45 已补部分列，合并为最终 10 列）；（b）计划↔代码定位列与 `test-tc-map` 交叉核对；（c）结果输出提示/分支（适配器沿用 OPT-07）；（d）`ERR-TEST-043`。不新建 `test-tc-map.ts`/`test-evidence.ts`/适配器。
- 若 TODO 44～49 尚未落地：PR-E4 以 TODO 47 的 `test-tc-map.ts`/`test-evidence.ts` 为前置；无法前置时仅实现计划列/legacy 校验，不实现第二套扫描/证据映射（避免平行模块）。
- OPT-01 结构化交付件落地：可执行 TC 表/结果作为 TestPlan/TestReport payload 字段，校验优先读 payload，Markdown 解析与 payload 一致（`ERR-ART-006`），不复制规则。

#### 模板/检查项改动

- test-plan/test-plan-simple §4 TC 表（v2 10 列）；§1/§2 注设计依据/TDP；`TS-23/TS-24`（TODO 48）文案补“可执行列/结果映射”；新增 `TS-43`? 不；§5.4 将 `TS-01..TS-34` 统一，避免新增 I6 重复项（用 TS-23/24）。
- test-report §7 `证据映射/说明`（TODO 47）；§2 结果严格；`test_code_review` 的 TR-09（TODO 48）补计划-代码-结果双向无孤儿。
- `index.js` `req_verify` 描述提示用 JUnit/JSON/TAP 输出；`req_config` evidenceFormat(s) 沿用 OPT-07；`AGENTS`/简报约定 TC-ID 命名（TODO 47/48）。

#### 验收测试

- **正例**：计划 TC-001/T-002（10 列完整），测试代码 `test("TC-001 ...")`、`test("TC-002 ...")`，JUnit 输出 passed 且报告映射 → 通过；多 TC 共享 EV 各有 structured case 匹配 → 通过；`test/tc-map.json` 与扫描一致 → 通过；manual TC 列入未覆盖并有精确 ESC → 通过；legacy 7 列计划 warning 通过（映射缺失 warning）。
- **反例**：缺“测试文件+测试名/反向 oracle/证据模式”列（v2）→ `ERR-TEST-043`；TC 重复/非法 → error；计划 TC 代码无映射/代码孤儿 TC/结果孤儿 TC → `ERR-EVID-023`；skipped/xfail/pending 报告称通过 → `ERR-EVID-022`；报告通过但结果缺该 TC 且无人工映射 → `ERR-EVID-021`；`TC-0010` 不匹配 `TC-001`；计划定位与 `tc-map.json` 矛盾 → error；一测试映射多 TC → `ERR-EVID-023`；扫描截断 → fail-closed。
- **回归**：`test/executable-tc.test.mjs`（新建或扩展 `test/test-tc-evidence.test.mjs`）；更新 `test/design-coverage-gate.test.mjs`、`test/test-plan-builder.mjs`、`test/test-design-framework.test.mjs`、`simple-mode-*`；保留 legacy 7 列计划断言。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 与 TODO 47 重复 | 强制复用 `test-tc-map.ts`/`test-evidence.ts`/适配器；本项只加计划列/交叉核对；PR 依赖 TODO 44～49 |
| 计划填写测试名维护成本高 | 可用 `tc-map.json` 集中维护；扫描/映射默认按测试名/注释约定；模板给示例；legacy warning |
| 结构化输出框架差异/缺 xfail 表示 | 适配器 fail-closed；skipped/xfail 不判 pass；无结构化结果走人工映射（v2 要求说明）；不支持的框架可用 JSON/JUnit 标准格式 |
| 与旧项目不兼容 | legacy 7 列/无映射 warning；v2 新需求强制；迁移文档/模板提供对照表 |

#### 实施步骤/依赖

PR-E4；依赖 TODO 44～49（尤其 TODO 45 计划新列、TODO 47 TC 映射/证据、OPT-07 适配器）；若 TODO 44～49 未合并，PR-E4 排在它们之后，不并行写第二套；与 I7 共享 `tcIdMatches`/复现 TC 身份。

---

### 4.12 I7（TODO 62）缺陷 red-green 链（P1）

#### 目标

blocker/major 或有自动复现条件的缺陷记录 `preFixFingerprint + 复现 TC 失败证据 → fix → 同一 TC + affectedTests 通过 → 必需全局验证`；新增 pre-fix 证据采集流程/工具字段（`req_verify(phase="pre-fix")` + defectId + failing evidence + 复现 TC-ID，在 fix 前记录），证明失败；无法自动复现登记原因/最小复现步骤/人工确认，禁止伪造 pre-fix 证据；缺陷关闭确认断言针对原根因、未绕过/删除场景；回归测试进入长期测试集；与 TODO 14～18、31～35、44～49 联动。

#### 现状定位

- `src/service/dev.ts:520-586` 缺陷回归只要求修复后 targeted/global；`req_defect(fix)` 之前不要求失败证据；`src/types.ts:220-253` `Defect` 无 red-green/preFix 字段；`req_verify`（`src/service/dev.ts:304-409`）无 `phase`/pre-fix 语义；`src/service/dev.ts:455-469` `targetCovers` 子串匹配；TODO 47 提供精确 TC 映射。

#### 方案与接口

1. **缺陷字段**（`src/types.ts` 可选）：

```ts
export interface RedGreenRecord {
  preFixEvidenceId: string;       // pre-fix 失败证据 ID
  preFixFingerprint: string;      // 修复前代码指纹
  reproTcId: string;              // 复现 TC-ID（计划/测试代码可定位）
  reproTestFiles?: string[];      // 复现测试文件
  reproTestHash?: string;         // 复现测试内容哈希（防止修复后删除/弱化）
  failureSignature?: string;      // 失败签名（测试名/错误摘要规范化）
  recordedBy?: Role;              // 记录者（测试优先）
  recordedAt?: string;
}
export interface RedGreenException {
  reason: string;                 // 无法自动复现原因
  minimalSteps: string;           // 最小复现步骤
  confirmedBy: Role;              // 测试/人工确认
  confirmedAt: string;
  humanAcceptedEscalationId?: string; // blocker 无自动复现时真人接受（acceptedItems 含 defect:<id>:red-green-exception）
  residualRisk?: string;
}
export interface Defect {
  // ...既有 + H7 nfrScope...
  redGreen?: RedGreenRecord;
  redGreenException?: RedGreenException;
}
```

2. **采集与校验流程**：

- **新 `req_verify` 参数**：`phase?: "pre-fix" | "baseline" | "after"`，`req_verify(scope="targeted", targets=[repro...], defectId="BUG-001", phase="pre-fix")` 仅由测试/开发在修复前执行；服务端记录 `Evidence.phase="pre-fix"`、`purpose="targeted"`、`defectIds`、当前 `fingerprint`（即 `preFixFingerprint`）、`exitCode`（期望非 0）、`parsedSummary`（若有）、`runBy`、`targets`；若命令 exit 0 → 不是有效红灯，`ERR-EVID-034`（测试未复现，不写入合格 preFix；可写证据但标记无效/不关联）。
- **缺陷 add/修复前**：测试 `req_defect(add)` 登记缺陷和 `linkedCase`（复现 TC-ID，可为空若无法自动复现）；随后在修复前写/选复现测试并运行 `req_verify(phase="pre-fix")`；服务端成功后写 `defect.redGreen = { preFixEvidenceId, preFixFingerprint, reproTcId: linkedCase, reproTestFiles/Hash, ... }`（锁内；依据证据映射确认失败的 case 对应复现 TC；无结构化映射时按人工说明/测试确认，但 pre-fix 失败必须真实 exit≠0/失败签名）。
- **开发者 fix**：`req_defect(fix)` 时服务端检查：
  - blocker/major 或 `linkedCase` 有自动可执行测试条件（有可定位测试/目标）→ 必须有合格 `redGreen`；没有则不接受 fix（`ERR-EVID-034`），提示先由测试采集 pre-fix；或提交 `redGreenException`（见下）。
  - 修复后 targeted（`phase` 缺省/after）通过：同一复现 TC 必须映射为 passed（`tcIdMatches`/结构化结果），且 `affectedTests` 覆盖；pre-fix 证据 `exitCode!==0`、`fingerprint===preFixFingerprint`、`phase="pre-fix"`；修复后 `fingerprint===当前`、晚于 `fixedAt`；同一 TC 的 `reproTestHash`/内容未删除/弱化（对比修复前测试文件内容/哈希；允许新增测试，不得删除/注释断言、不得把断言改成恒真；实质变化由测试确认并说明仍针对原根因）。缺失/伪造/不匹配 → `ERR-EVID-035/037`。
  - 测试 verify 前/缺陷关闭：检查 red-green 链完整（H7 的 NFR 链并行）；回归测试仍存在于长期测试集（计划/测试代码包含该 TC；不因修复删除场景），报告“缺陷回归验证”记录复现 TC/红灯证据/绿灯证据；测试角色确认断言针对原根因（评审记录/检查项）；缺陷关闭后该 TC 保留在测试计划/测试集，后续设计/影响面映射可引用。
- **无法自动复现**：
  - `redGreenException = { reason, minimalSteps, confirmedBy, confirmedAt, humanAcceptedEscalationId? }`；`minimalSteps` 非空具体；`confirmedBy` 必须为 `req-tester`（或真人？角色模型用测试）；blocker 必须增加 resolved ESC 且 `acceptedItems` 含 `defect:<id>:red-green-exception`，记录 `humanAcceptedEscalationId`；major 至少测试确认 + reason/steps；无自动复现不能伪造 pre-fix EV（服务端查 `Evidence.phase="pre-fix"` 的 exit/fingerprint/映射；伪造/借用 → `ERR-EVID-034/035`）。
  - `redGreenException` 不免除修复后 targeted/affectedTests/全局验证；只证明“红灯无法自动获得”的例外，并在报告/GA 可见残余风险。
- **角色/工具**：`req_verify`/`req_defect` schema 增加 `phase`；`req_defect(add)` 可带 `linkedCase`（TC-ID）；`req_defect(fix)` 服务端拒绝无 red-green/例外的 blocker/major；`req_defect(verify)` 检查链；`index.js` schema 更新。所有写操作走 `withState` 锁内重校验（与 TODO 31 一致）。
- **错误码**：pre-fix 缺失/无效/声称失败却 exit 0 → `ERR-EVID-034`；修复后未复用同一 TC/测试变化/断言删除/伪造 → `ERR-EVID-035`；测试/证据映射失败复用 `ERR-EVID-020..023`；例外必填/人工接受缺失用 `ERR-EVID-034`（文案区分）。

#### 模板/门禁/评审改动

- `test-report`“缺陷回归验证”/报告新增 red-green 列（复现 TC/修复前红灯证据/修复前指纹/修复后绿灯证据/测试文件 hash/例外与确认）；`test-report` 模板/`TS-32` 检查项；`TS-19` 补充。
- `src/service/dev.ts` `defectAction`：fix 前置校验 red-green/例外；verify 调用 `redGreenBlockers`；`req_verify` 记录 `phase` 并写 Evidence；`src/validation.ts` 报告校验调用 `redGreenBlockers`；`src/gates.ts` testing 缺陷循环复用；`src/service/review-input.ts` 展示红灯/绿灯链；`src/service/common.ts`/`roles.js` 指令更新（测试先采 pre-fix、再开发 fix、再测试 verify；不得伪造）。
- `test-plan` 的缺陷复现 TC 映射/`linkedCase` 在 TODO 47 的 TC 身份内；长期回归 TC 留在计划/测试集（I6）。
- 与 TODO 14～18：批次模型只影响“必需全局验证”的时机/范围，不改变 red-green 红灯证据要求；TODO 15 影响面策略不豁免 blocker/major 的 red-green（除非显式例外且通过风险确认）；TODO 16 自动推导只做建议，不替代真实 pre-fix；TODO 31～35 的状态锁/匹配器/接受匹配复用；TODO 44～49 的 TC 身份/计划冻结提供稳定复现 TC。

#### 验收测试

- **正例**：测试在未修复代码运行复现 TC 失败（exit 1/结构化 failed、preFixFingerprint 记录）→ 开发 fix → 同 TC/affectedTests targeted 通过（当前指纹、同一复现 TC）→ 必需全局通过 → verify 成功；测试文件仅新增测试未改原断言 → 通过；redGreenException 有具体 reason/minimalSteps/tester 确认（blocker 另有真人 ESC acceptedItems）→ fix/verify 允许且报告显示例外；修复后回归 TC 保留在长期测试集 → 通过。
- **反例**：无 pre-fix 证据直接 fix（blocker/major/可自动复现）→ `ERR-EVID-034`；pre-fix 命令 exit 0 却声称红灯 → `ERR-EVID-034`；pre-fix 失败 TC 与修复后验证不是同一 TC → `ERR-EVID-035`；修复后删除复现测试/断言/改恒真/消除场景 → `ERR-EVID-035`；伪造/借用其他缺陷/旧指纹 pre-fix EV → `ERR-EVID-034/035`；无法自动复现但无例外/无最小步骤/无确认；blocker 例外无真人接受 → 阻断；例外后跳过修复后 targeted/全局 → 阻断。
- **回归**：`test/defect-red-green.test.mjs`（新建）；更新 `test/defect-regression-layering.test.mjs`、`test/defect-nfr-evidence.test.mjs`、`test/lifecycle.test.mjs`、`test/plugin.test.mjs` schema；保留现有局部/全局分层断言（红线链是增量，不替代）。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 修复前红灯采集流程增加往返 | 测试在 add 后、fix 前即可采集；仅 blocker/major/可自动复现强制；低风险 minor 不强制；例外路径允许人工确认 |
| 测试“永远失败”伪造红灯 | 红灯证据必须失败且后续同一 TC 当前指纹 passed；测试文件 hash/断言变化检查；测试/评审确认原根因 |
| 修复后修改测试规避断言 | 对比测试内容/哈希、检查删除/弱化；测试角色确认；不在测试集删除场景；评审可见 |
| 与 H7/批次/隔离设计冲突 | 复用 TC 身份/选择器/批次；red-green 只定义“红→绿”证据，NFR 阈值/批次全局由 H7/TODO 14/OPT-08 各自规则；不并存两套 |

#### 实施步骤/依赖

PR-E5；依赖 PR-E1（选择器/TC 证据）、PR-E4/I6（稳定 TC 身份/映射）、TODO 47（若先落地）；与 H7 共享缺陷流程但不互相替代。

---

### 4.13 I8（TODO 63）oracle 强度与风险削减（P2，部分采纳）

#### 目标

评审清单增加断言强度/弱 oracle 检查（`expect(true)`、只查调用/文件存在、只查构造函数）；高风险核心逻辑可选小范围 mutation testing（注入边界反转/状态覆盖/字段缺失等）；不设统一覆盖率/变异硬阈值；行/分支覆盖率仅辅助；探索式/人工测试结构化记录；与测试计划/评审/TR 等检查项编号协调。

#### 现状定位

- `src/constants.ts:1471-1479` test-code-review 只有 TR-01..07（TODO 48 预留 TR-08/09）；`src/validation.ts` 已校验 TC 覆盖/存在性/契约接线，但没有弱 oracle/断言强度检查；`TODO.md:45`/设计 isolation §3.2 的 `src/oracle-validate.ts`（TODO 45）只校验占位/无锚点；`test-plan` 无 mutation 计划字段。
- 无覆盖率/变异命令槽位。

#### 方案与接口

1. **评审清单（强制人工检查，机械辅助 warning）**：
   - `test-code-review` 新增 `TR-10`：断言强度/弱 oracle 检查——正常+异常+边界断言；禁止/标记 `expect(true)`、`assert(true)`、仅检查“函数被调用/文件存在/构造函数被调用/返回 truthy”而无业务结果断言；关键状态/错误码/数据一致性必须有具体期望；存在性/负向断言能区分“实现缺失”与“实现存在但错误”；高风险核心逻辑说明反例/变异思路；发现弱 oracle 须给 finding 或说明为何该断言足够。
   - `test` 清单新增 `TS-34`：关键断言可区分正确/错误实现；弱 oracle 清单核对；高风险项按计划做可选 mutation/对抗式审查；覆盖率/变异数据仅辅助，不得替代需求覆盖/断言质量。
   - `oracle-validate.ts`（TODO 45 的强 oracle 校验）增加**启发式 warning**（不单独作为 error，除非 `expect(true)`/`assert(true)` 明确常真或 TODO 45 的占位词）：如仅 `toHaveBeenCalled`/`toBeTruthy()`/`existsSync`/`readFileSync` 无内容断言/仅 `typeof`/仅构造；检查结果带入评审材料，由 `TR-10` 人工判定；避免正则误伤，规则表维护在 `src/oracle-validate.ts` 单一来源。
2. **可选小范围 mutation testing**：
   - 不设统一覆盖率/变异硬阈值；不要求所有项目/所有逻辑执行。触发建议：核心计价、状态机、权限、数据一致性等高风险逻辑（由测试计划/评审标注 `mutation` 范围）；由测试/评审选择小范围（函数/分支）。
   - 可选命令槽位 `mutation`（`VerificationCommandName` 增，`req_config.commands.mutation`；不进默认基线/自动探测）；证据 `purpose="mutation"`，可由 `req_verify(names=["mutation"])` 记录；不参与 `stageEvidenceBlockers` 的必需矩阵；不在 H1/I1 的通过证据集合。若无命令/工具，可用人工/评审记录变异思路与结果（不伪造自动证据）。
   - 最小计划字段（写在 test-plan 可选节 `Mutation 计划（可选）`）：范围（文件/函数/逻辑类型）、变异算符（边界反转、状态覆盖、字段缺失、错误分支等）、测试集、时间盒、预期杀死/存活处理；报告记录存活变异→ finding/补充断言/接受残余风险（不设固定 kill rate 阈值，不因低于某百分比直接失败；但存活变异不能静默忽略）。
3. **覆盖率辅助**：
   - 行/分支覆盖率只作发现未测区域辅助：报告/评审可附（来自工具的真实输出/证据）；不作为门禁通过条件，不设置统一阈值；不得用高覆盖率替代需求覆盖/断言质量；报告覆盖率数据须可核（文件/命令/证据），不得编造。
4. **探索式/人工测试结构化记录**：
   - 模板/计划可列探索式会话：`会话ID | 时间盒 | 目标/模型 | 输入/数据 | 观察/发现 | 后续 TC/BUG | 证据/记录`；人工走查/评审同样记录操作/观察/结论/接受；`manual/review` TC 必须走未覆盖/人工接受（I6/TODO 45）并关联 ESC；不得把“探索式”当作无证据默认放行。
   - 探索发现的新场景转 TC（冻结计划后只走 TODO 46 的 `SUP-NNN` 补充用例，不能改冻结 TC）；转缺陷按 I7/H7 流程。

#### 模板/检查项/评审改动

- `src/constants.ts`：`TR-10`、`TS-34`；若 TODO 44～50 并行检查项编号合并后调整；`test-plan` 可选 Mutation/探索式记录说明；`test-report` 可选 `覆盖率/变异辅助数据`/探索式记录（非必需门禁章节，报告有则校验不伪造）。
- `roles.js`/`brief`：测试代码评审人要求检查弱 oracle，不把“覆盖条数”当质量；测试/开发简报说明 mutation 可选，不设阈值。
- 评审材料：`review-input.ts` 的 TR-10 证据提示、可选 mutation 结果；普通需求不强制。

#### 兼容迁移

- 全部为可选/按风险；旧项目无 mutation/覆盖率/探索记录不阻塞；`TR-10` 为评审清单新增项，旧评审记录不追溯；`oracle-validate` 弱 oracle 仅 warning，不影响既有测试；`TS-34` 在新评审中适用。
- 新增可选 `mutation` 槽位不影响旧 `req_config`/基线；不配置则不出现；旧测试断言范围文字需同步（`TR-01..TR-10`、`TS-01..TS-34`，合并时实际最大号）。

#### 验收测试

- **正例**：关键逻辑有结果/错误码断言（不仅调用）→ TR-10 通过；高风险计价函数可选 mutation 计划+结果，存活变异转 finding 并补充断言 → 通过（无阈值要求）；易用性人工走查结构化记录+ESC 接受 → 通过；覆盖率仅作为报告辅助 → 不阻断/不替代覆盖。
- **反例**：`expect(true)`/`assert(true)`/仅 `toHaveBeenCalled`/仅 `existsSync`/仅构造且在核心逻辑无业务断言 → `oracle-validate` warning + TR-10 finding（评审不得批准无说明的弱 oracle）；删除关键断言以“覆盖率达标”替代 → 评审/断言差异检查阻断；mutation 声明为必需但只有人工口述无记录 → 不满足；覆盖率未执行却报数字 → 证据不可核；探索式发现不转 TC/BUG 且无记录 → 不能作为覆盖证据；`mutation` 槽位存在但被配置进基线 → 配置拒绝/基线安全子集排除。
- **回归**：`test/oracle-strength.test.mjs`（新建，弱断言正反例、TR-10/TS-34 文案、mutation 可选）；更新 `test/test-design-framework.test.mjs`、`test/plugin.test.mjs` 范围文字；既有 TODO 45 的强 oracle 测试不回归。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 变成“覆盖率/变异率”KPI | 不设阈值、不作为门禁通过条件；只做风险选择与评审发现；报告存活变异处理即可 |
| 弱 oracle 启发式误报 | 仅 warning + 人工 TR-10；规则可维护、白名单/说明；TODO 45 的强 oracle 机械校验并行不重复 |
| 可选 mutation 增加成本/依赖 | 默认关闭、只在计划/评审选定高风险范围；可无工具时人工记录；不进基线 |
| 探索式记录形式化负担 | 模板轻量，只要求有实质观察与后续；与未覆盖/人工接受/RM 边界对齐 |

#### 实施步骤/依赖

PR-E10（最后）；依赖 PR-E4/I6、PR-E6/H4（风险域/计划）、PR-E9/I9（执行记录）；与 TODO 45 的 `oracle-validate.ts` 扩展同一模块，不新建平行校验器。

---

### 4.14 I9（TODO 64）执行层确定性/隔离/归因（P1）

#### 目标

测试计划记录环境/依赖/数据快照/随机种子/时间时区/并发/清理；用例可独立重跑；基线失败按 TC 与失败签名记录（非仅命令名/exit code）；报告区分既有/新增/已修复失败；flaky 保留所有尝试并分类环境/产品/测试脚本原因，禁无限重试/quarantine 静默消除；Evidence 加 runBy/执行上下文（与 H8 共用）；关键/高风险用例默认测试角色独立执行，复用开发证据按 IMP-0047 标记（与 H8 共用）；与 I6/H5 共用 Evidence schema。

#### 现状定位

- `src/constants.ts` 测试计划 §8.2 H-12/H-13/§12 清理有环境/数据/清理提示，但不是结构化确定性记录；TC 前置/步骤没有种子/时区/并发/数据快照字段；`src/types.ts:325-345` `BaselineTriage`/`BaselineFailure` 只有 name/exitCode/expected/reason，没有 TC/签名；`src/service/dev.ts:161-292` `startDevelopment` 基线失败只汇总命令级 exitCode；`src/validation.ts:3086-3165` 报告只比较计划/实际/升级，不区分既有/新增/已修复；OPT-07 已设计 `attempt/rerunReason/rerunCategory/flaky` 与 `test-report` §12 重跑记录（未实施）；`Evidence` 无 runBy/context（本设计 §3.1 增加）。

#### 方案与接口

1. **测试计划确定性节（v2 强制，名字 `执行环境与确定性`，legacy warning）**：

```markdown
## 执行环境与确定性
| 项 | 值/要求 |
|---|---|
| 环境 | OS/运行时/关键依赖/硬件限制 |
| 依赖与版本 | 锁文件/版本固定/服务依赖 |
| 数据快照 | 数据集/生成方式/快照 hash/重置方式 |
| 随机种子 | 固定 seed（例 42）或说明不可固定原因 |
| 时间/时区/时钟 | 固定时间/时区/时钟注入/不可固定原因 |
| 并发/隔离 | 并发数、工作目录/端口/数据库隔离、清理与恢复 |
| 独立重跑 | 每条 TC 可单独执行的命令/前置；不依赖执行顺序/上一用例 |
| 清理 | 引用 §12 进程清收/临时目录/端口/数据恢复（与 TS-20 一致） |
```

- 解析/校验 `test-determinism.ts`：v2 要求 8 项非空；随机/时间不可固定的项须写不可固定原因与替代断言（不能空）；TC `前置与数据` 可引用该节；清理与既有 §12（进程清收）/TS-20 对齐，不重复两套；缺节/字段/占位 → `ERR-TEST-040`。
- 执行器（`req_verify`/测试脚本）应使用计划声明的种子/时区/数据快照；证据可记录 `environment`/`execution`（H5/H8）；测试脚本保证用例独立重跑（不依赖顺序/残留），文档/检查项（TS-33）要求；不在本设计实现测试框架，只校验声明与报告。

2. **基线失败按 TC + 失败签名**：

- `BaselineFailure` 扩展（`src/types.ts:325-345`）：
  ```ts
  export interface BaselineCaseFailure {
    name: string;                 // 测试名/ID（结构化 case name/id）
    tcId?: string;                // 能映射到 TC-ID 时填
    status: "failed" | "error" | "skipped" | "unknown";
    signature: string;            // 规范化失败签名（测试名 + 错误类型/断言摘要的 hash 或稳定字符串）
    failureMessage?: string;      // 截断/脱敏
  }
  export interface BaselineFailure {
    name: string;                 // 命令槽位名（既有）
    exitCode: number;
    expected: boolean;
    reason?: string;
    cases?: BaselineCaseFailure[]; // 新增：结构化解析出的逐 TC/用例失败
  }
  ```
- `startDevelopment`（`src/service/dev.ts:161-292`）在基线运行时保存 `Evidence.parsedSummary`（OPT-07；若有输出），把失败 cases 归一化为 `cases` + 签名；无结构化输出时至少保留命令级 `name/exitCode`，`cases` 可空并标记“未结构化”（不能伪造 TC）；`baselineTriage` 的 `expected` 仍按命令标注（TODO 32 基线安全子集保持），但报告/归因读取 `cases/signatures`。基线日志/证据仍在 evidence 目录；状态只存摘要（与 OPT-07/OPT-12 脱敏）。
- 失败签名定义：`signature = normalize(testName + "|" + errorType + "|" + firstFailureMessageLine)` 的 SHA-256 前 16 位（或稳定字符串）；相同签名用于判断“既有失败”；不把整段日志/时间戳/路径作为签名。`test-determinism.ts` 提供 `failureSignature(case)`，基线/报告/重跑共用。

3. **报告失败归因**：

- `test-report` §7 计划 vs 实际表增加 `失败分类` 列（v2；legacy warning），取值 `—（通过）/ 既有失败 / 新增失败 / 已修复失败 / 未执行`（未执行走既有接受）；报告必须列出与基线/当前结构化结果一致的分类：
  - `既有失败`：当前仍失败且签名匹配基线失败；
  - `已修复失败`：基线失败、当前通过；
  - `新增失败`：当前失败但基线无匹配签名；当前通过且基线无失败 → `—`；
  - 当前失败但报告的 TC 结果“通过”/最终结论通过 → 已有 error（I1/ `ERR-EVID-022`）；分类缺失/与结果矛盾 → `ERR-TEST-041`。
- 校验器 `validateTestReport` 读取 `state.baselineTriage.failures[].cases` + 当前 EV `parsedSummary` + 报告 TC 结果，校验分类；无基线结构化数据（legacy/无 cases）→ warning（不能编造）；报告需有覆盖既有/新增/已修复的汇总（可在 §7 或执行摘要）；零/无失败写“无失败”/“—”。
- `test-report` 的结果/最终结论仍按 I1 严格枚举；失败归因不改变门禁通过条件（有未接受失败仍阻断），只保证归因准确。

4. **flaky / 重跑 / quarantine**：

- 复用 OPT-07：`attempt/rerunReason/rerunCategory/flaky`、`planRerun`、`test-report` 重跑记录（其设计的 §12，若与 TODO 46 的 §12 实现补充用例冲突，按合并后模板编号顺延，章节名称 `重跑记录` 保持不变）；本设计扩展 `flakyCause`：`test-instability` 必须进一步归因 `flakyCause: "product" | "test-script"`（产品/测试脚本），环境/配置/服务未启动沿用 `rerunCategory`（不是产品 flaky）；报告重跑记录增加 `失败签名/前次证据/归因` 列；`ERR-EVID-003/011` 沿用（OPT-07），错误归因/缺列用 `ERR-TEST-042`。
- 保留全部尝试：state.evidence 不删除失败/旧尝试；选择器取最新，门禁/报告不得只引用最后一次；H7 性能 best-of-N 禁令见 §4.6。重试上限：同一 `fingerprint+slot+targets` 自动/手动重跑超过默认 3 次（`attempt > 3`）且仍未通过 → 需 resolved ESC `acceptedItems` 含 `rerun:<slot>:<fingerprint>` 才能继续（`ERR-TEST-042`），避免无限重试；修复产生新指纹后计数重置（OPT-07 语义）。
- quarantine 不得静默消除：任何 `skip/quarantine` 的 TC 必须列入报告「未覆盖/未自动化条目」，状态为未执行，并由 resolved ESC 精确接受该 TC（`acceptedItems` 含 TC-ID/`quarantine:<TC-ID>`，I6/I1 规则）；不进入长期测试集前必须修复或保留为已接受风险；禁止用 `quarantine` 把失败变通过/删除失败证据。检查项 `TS-33`。

5. **独立执行（与 H8 共用）**：

- `Evidence.runBy`/`execution` 记录（§4.7）；关键/高风险 TC：计划 `风险/优先级` P0 或映射 `release-blocker` NFR 的 TC 默认由测试角色独立执行（`runBy.role=req-tester`，当前指纹；`testCaseEvidenceBlockers` 检查）；若复用开发证据，报告必须走 H8 的“仅证据汇总”+ESC/范围/残余风险，不得自动等同独立执行；测试角色本身执行开发无法替代（测试执行时记录）。
- 判定函数复用 `evidenceRunByIsTester`（不复制）；普通 TC 不强制独立执行，避免全员重跑。
- H5 共用 `Evidence`/`environmentHash`/`testCases`；I6 共用 TC 身份；H8 共用 `runBy`/`verificationSummary`。

#### 模板/检查项/改动

- `test-plan` 新增/扩展 `执行环境与确定性` 节 + TC 前置/数据引用；`test-report` §7 `失败分类` 列；重跑记录章节（OPT-07，名称不重号）+ `flakyCause`/失败签名/归因；`基线聚合` 字段；`TS-33` 检查项；`test-report` 模板 §12 编号以合并后为准（TODO 46 §12 实现补充用例、OPT-07 重跑记录；按实际合并顺序顺延，`requireSections` 使用章节名，不依赖编号）。
- `src/service/dev.ts` 基线解析/保存 cases；`src/validation.ts` 报告失败分类校验；`src/evidence-model.ts`/`test-determinism.ts` 签名/分类；`src/gates.ts` 复用；`src/service/common.ts`/`roles.js`/`README`/`SPEC` 同步；`index.js` `req_verify` 重跑字段沿 OPT-07、`req_config` 可选重试上限？默认 3 常量，无需新配置；若提供配置走 CFG 校验且不得静默关闭上限。
- `test-report` 独立评审按 I4 风险触发（release-blocker/高风险/人工豁免）。

#### 兼容迁移

- `BaselineFailure.cases` 可选；旧 state 无 cases → 报告失败归因 legacy warning，不编造既有/新增；新 baseline（v2）写 cases。
- 旧证据无 runBy/attempt → 独立执行/重跑规则不追溯；新 fix/新 testing 适用；旧报告无 `执行环境与确定性` legacy warning；v2 强制。
- `flakyCause` 可选；OPT-07 旧字段语义保留；重跑记录章节命名不重复，编号按合并后模板处理；`quarantine` 旧记录若未列入未覆盖，新门禁按现状未接受阻断并要求补列。
- 与 OPT-07 关系：本项复用其 `RerunDecision`/`rerunReason/attempt`/重跑记录，只扩展 `flakyCause`/失败签名/分类；不重写 `planRerun`。

#### 验收测试

- **正例**：计划确定性节 8 项齐全、TC 独立可重跑（按单独命令执行通过）、清理断言通过 → 通过；基线 functional 失败含 TC-003 签名，修复后 TC-003 通过且报告标“已修复失败” → 通过；当前失败 TC-004 与基线同签名标“既有失败” → 报告准确（但未接受失败仍阻断，除非按规则接受缺陷/豁免）；flaky 重跑带 `rerunReason/rerunCategory=test-instability` + `flakyCause=test-script`、报告列所有尝试 → 通过；P0 TC 由 tester 独立执行、developer 证据另有 summary 标记 → 通过；quarantine TC 列入未覆盖+精确 ESC → 通过。
- **反例**：v2 缺确定性节/字段占位/seed 不可固定未说明 → `ERR-TEST-040`；基线无结构化 cases 却报告编造既有/新增分类 → `ERR-TEST-041`（或无数据时 warning 但不得编造）；报告分类与结构化结果/基线矛盾 → `ERR-TEST-041`；flaky 无原因/类别/`flakyCause` 缺、删除失败尝试、重试超 3 次无接受、quarantine 未列入未覆盖/无接受 → `ERR-TEST-042`/`ERR-EVID-003`；关键 TC 仅 developer 证据且无 H8 summary/ESC → 阻断；清理/端口/数据残留 → 已有 TS-20/TS-21 门禁阻断；`test-report` 把失败归因为“环境”却无原因/证据 → 阻断。
- **回归**：`test/test-determinism-attribution.test.mjs`（新建）；更新 `test/baseline-triage.test.mjs`、`test/lifecycle.test.mjs`、`test/defect-regression-layering.test.mjs`、`test/plugin.test.mjs`；与 OPT-07 的 flaky 测试（未实施则本 PR 需一并落其最小字段）协调，不重复实现。

#### 风险与缓解

| 风险 | 缓解 |
|---|---|
| 确定性节/归因字段加重编写 | 模板轻量表格；字段按 v2 强制、legacy warning；允许“不适用/不可固定原因”但必须具体；与 §12 清理复用 |
| 基线/当前结构化结果格式不统一 | 复用 OPT-07 适配器 + `failureSignature` 单一函数；无结构化结果时声明 warning、不编造 |
| flaky 分类争议/误伤 | 复用 OPT-07 `rerunCategory`，只对 `test-instability` 要求 `flakyCause`；环境/配置/服务类不算产品 flaky；报告保留全部尝试；测试覆盖分类 |
| 重试上限/quarantine 仍被绕过 | 上限需真人接受才能继续；quarantine 必须列为未执行+ESC；检查项+失败证据保留+审计事件；选择器最新尝试规则 |
| 与 H8/OPT-07 重复 | `runBy`/summary 与 H8 共用；重跑/flaky 与 OPT-07 共用；本项只加确定性/签名/归因/flakyCause；PR 依赖明确 |

#### 实施步骤/依赖

PR-E9；依赖 PR-E0（Evidence）、PR-E1（选择器/门禁）、PR-E4/I6（TC 身份）、PR-E7（H5 环境/摘要）、OPT-07（适配器/flaky，若未实施先落最小字段）；H8 与 I9 共享 `runBy`/独立执行，可同 PR 或按 H9/I10 先 I9 后 H8；最后 PR-E10 I8。

---

## 5. 路线图、依赖与 PR 拆分（H9/I10）

### 5.1 实施顺序与依赖图

遵循 H9（先证据误判 → NFR-ID/选择器 → 计划/报告/实测值 → 风险域/缺陷/独立验证）与 I10（先封执行证据绕过 → 评审后变化 → TC 清单/red-green → 左移/质量度量）：

```
PR-E0 Evidence v2 基础（types/evidence-model/evidence-select 骨架/错误码/适配器接入点）
   ├─▶ PR-E1 H1 + I1 + I3 + 严格结论 + I2→TODO34 接口（P0 封绕过）
   │       ├─▶ PR-E2 H2 NFR-ID 注册表/追踪（须先于 H4/H5/H7）
   │       │       ├─▶ PR-E6 H4 + H6 测量方案/风险域
   │       │       │       └─▶ PR-E7 H5 NFR JSON/独立复算
   │       │       │               └─▶ PR-E8 H7 affectedNfrIds/同环境/best-of-N
   │       │       └─▶ PR-E9 I9 确定性/归因/flaky + H8 独立验证/上线后
   │       ├─▶ PR-E3 I4 评审后变更 + test-report 按需评审
   │       └─▶ PR-E4 I6 可执行 TC 清单（依赖 TODO 44～49/OPT-07）
   │               └─▶ PR-E5 I7 red-green（依赖 I6/TC 身份）
   └─▶ PR-E10 I8 oracle 强度/可选 mutation（最后，依赖 E4/E6/E9）
```

- H3（TODO 50）零适用与 I5（TODO 44～49）按各自设计并行实现；本设计只消费其接口：
  - H3 先落地：`nfrEvidenceIndicatorsFor`/`nfrApplicabilityRowsFor`/`nfrApplicabilityRecordFor` 提供适用集与零适用；H1 用该函数；H2 填 `nfrId`；H4/H5/H7/H8 使用其优先级/证据模式。
  - I5/TODO 44～49 先落地：I6 复用 TDP/冻结计划/TC 映射/`test-evidence.ts`；I1 复用 `testCaseEvidenceBlockers`；I7 复用 `tcIdMatches`/计划冻结的 TC 身份；不新建平行模块。
- I2（TODO 34）不单独立项：`effectivePurpose/Scope`、global 白名单、`targetCovers→tcIdMatches` 作为 PR-E1 的前置/同批修改；TODO 34 的 `designDeclaredFiles` fail-closed（E3）、`scope=targeted` 的 names 处理（A5.2）、`evidenceScope` 缺失不默认 global 由 TODO 34 完成，本设计 §3.2/§3.5 接口与其对齐。
- H9/I10 顺序映射：Phase 1 = PR-E0/E1/E2（可 E2 并行但 H4 前合入）；Phase 2 = PR-E3；Phase 3 = PR-E4/E5；Phase 4 = PR-E6/E7/E8/E9/E10（H9 要求 H4/H5 在 H6/H7 前，E6/E7/E8 顺序满足；I10 要求 I5/I8/I9 最后，I5 由 TODO 44～49、I8 最后 E10、I9 E9）。

### 5.2 PR 任务卡

| PR | 范围/入口 | 改动文件（建议） | 接口/门禁 | 依赖 | 验收测试 |
|---|---|---|---|---|---|
| **PR-E0** | Evidence v2 基础/统一选择器/错误码 | `src/types.ts`、`src/evidence-model.ts`（新）、`src/evidence-select.ts`（新）、`src/evidence-adapters.ts`（复用/若未落 OPT-07 则只落最小 `ParsedEvidence` 接口与适配器接入点，不复制）、`src/issue-codes.ts`/`src/issue-messages.ts`（或现有错误常量，按 OPT-02 状态）、`index.js`（后续 schema 预留） | `Evidence` 新字段、`effectivePurpose/Scope`、`checkEvidence/selectEvidence`、`evidenceIsFresh`、严格枚举、canonical JSON/env hash helper；不改变现有门禁行为 | 无（OPT-02 若未落，临时 `ERR-*` 常量带前缀） | `test/evidence-v2.test.mjs`（新）：legacy 推断、未知不 global、scope/purpose 分离、baseline/exit/指纹/最新尝试、严格枚举、hash 规范化；现有 33 个测试文件全绿（旧行为不变） |
| **PR-E1** | H1 + I1 + I3 + I2→TODO34 接口 + 严格结论（P0） | `src/validation.ts`（3199-3221、3067-3165、2369-2377 接入；`validateArtifact` options）、`src/gates.ts`（218-240/438-526 改调用）、`src/service/dev.ts`（`evidenceScope`/`defectNfr` 调选择器；`evidenceScope` 与 TODO34 对齐）、`src/constants.ts`（报告/计划 NFR 表头、结论说明、检查项 TS-24/26/30）、`src/service/ga.ts:343`、`src/service/review-input.ts`（展示）、`src/evidence-gates.ts`/`src/stage-evidence.ts`（新） | `nfrEvidenceBlockers`、`testCaseEvidenceBlockers` 接入、`stageEvidenceBlockers`、`testCaseEvidenceBlockers` 严格结论；测试/GA 门禁；I2 global 用途限制与 `tcIdMatches` 复用 | PR-E0；TODO 34 的匹配器/解析修复同批；TODO 47 模块若未落，先落其最小 `test-evidence.ts`/`test-tc-map.ts` | `test/nfr-evidence-gate.test.mjs`、`test/tc-evidence-strict.test.mjs`、`test/stage-evidence-matrix.test.mjs`（新）+ 更新 lifecycle/simple/defect-nfr/ga 相关；覆盖 §6.1 全部 H1/I1/I3 反例 |
| **PR-E2** | H2 NFR-ID 注册表/追踪 | `src/design-registry.ts`（NFR kind/抽取）、`src/nfr-registry.ts`（新）、`src/validation.ts`（1683-1695、1905-1909、2912-2919、3199-3216 按 ID；NFR 表解析/ledger）、`src/service/common.ts`（865-879）、`src/constants.ts`（NFR 表 ID 列/P1/P2 模板/检查项 CL-19/SM-17/P1-16/P2-16）、`src/service/review-input.ts`（材料）、`src/types.ts`（ledger）、`index.js`（如需工具字段） | NFR 注册表/ledger/`nfrRefsFor/nfrRowsFor`；追踪链按 ID；旧表 legacy；删除走 CR | PR-E0/E1；H3 表结构（若已落地）对齐 `nfrId?`；TODO 44～49 TDP nfr 行字段 | `test/nfr-registry.test.mjs`（新）+ 更新 `rules`/`design-coverage-gate`/`test-design-framework`/`simple-mode-*`；旧表 legacy 断言保留 |
| **PR-E3** | I4 评审后变更/按需报告评审 | `src/review-staleness.ts`（新）、`src/service/review.ts`（scopeHash/后置重审）、`src/service/review-input.ts`（增量材料/target）、`src/gates.ts`（testing/GA 调用）、`src/types.ts`（ReviewSubmission/testReportReviews）、`src/constants.ts`（TS-31/模板）、`index.js`（reReview/target schema）、`src/service/ga.ts`（报告评审） | `staleReviewBlockers`/`assessReviewStaleness`、后置 scoped/full 重审、低风险批次/文档判定、`testReportReviewRequired` | PR-E0/E1；OPT-08 批次（未落地低风险通道关闭）；TODO 40（GA 结构化结论）可并行 | `test/stale-review.test.mjs`（新）+ 更新 review-scope/lifecycle/change-extension；覆盖 §6.1 I4 正反例 |
| **PR-E4** | I6 可执行 TC 清单/映射 | `src/validation.ts`/测试计划解析（可执行列/10 列）、`src/constants.ts`（计划模板/检查项 TS-23/24/TR-09）、复用 `src/test-tc-map.ts`/`src/test-evidence.ts`、`src/service/common.ts`/`roles.js`（约定）、`index.js`（提示） | 计划↔代码↔结果双向无孤儿；`ERR-TEST-043`/`ERR-EVID-020..023`；结构化输出复用 OPT-07 | TODO 44～49（至少 TODO 47 计划/TC 身份）与 OPT-07；PR-E1；H2（NFR TC 映射可选） | `test/executable-tc.test.mjs`（新或扩展 `test-tc-evidence`）+ 更新计划夹具；legacy 7 列断言保留 |
| **PR-E5** | I7 red-green 链 | `src/types.ts`（Defect redGreen/Exception）、`src/service/dev.ts`（req_verify phase/pre-fix、defectAction fix/verify、锁内校验）、`src/service/common.ts`/`roles.js`（流程）、`src/validation.ts`（报告缺陷回归/red-green 校验）、`src/constants.ts`（test-report/TS-32）、`index.js`（schema phase）、`src/evidence-gates.ts`/`src/red-green.ts`（新） | `redGreenBlockers`、`req_verify(phase="pre-fix")`、例外确认、同一 TC 绿灯/测试 hash、长期回归 TC 保留 | PR-E1/E4；TODO 47（TC 身份/精确匹配）；TODO 14～18 批次不替代红灯；H3/H7 不冲突 | `test/defect-red-green.test.mjs`（新）+ 更新 defect-regression/defect-nfr/lifecycle/plugin；覆盖伪造/无 pre-fix/异常等反例 |
| **PR-E6** | H4 + H6 测量方案/风险域 | `src/nfr-plan.ts`（新）、`src/nfr-domains.ts`（新）、`src/validation.ts`（test-plan §3 解析/校验）、`src/constants.ts`（test-plan/test-plan-simple §3 八列、TS-27 等、简报）、`src/service/common.ts`/`roles.js`、`index.js`（req_config environment/mutation 可选） | `parseNfrPlan`/`riskDomainRuleBlockers`/`NfrPlanRow`；优先级裁剪/风险域字段；零适用接 H3；可选 environment 槽位 | PR-E2（NFR-ID）；H3（优先级/证据模式/零适用）；PR-E1（门禁选择器） | `test/nfr-plan-measurement.test.mjs`、`test/nfr-risk-domains.test.mjs`（新）；更新计划夹具/TS 文案；legacy 4 列 warning 断言 |
| **PR-E7** | H5 NFR JSON/独立复算 | `src/nfr-measurement.ts`（新）、`src/service/dev.ts`（nfr 结果读取/measurement 摘要/原始文件/hash/脱敏）、`src/evidence-select.ts`/`src/evidence-gates.ts`（planHash/envHash/复算）、`src/validation.ts`（报告 §4 七列/行解析）、`src/constants.ts`（报告 §4、TS-26）、`src/types.ts`（measurement 已 E0） | `parseNfrMeasurementResult`/`evaluateNfrMeasurement`/threshold 单位/样本/环境/planHash；manual/review；state 摘要/原始样本 | PR-E2（H2）、PR-E6（计划）、OPT-07（解析器/脱敏；若未落按最小字段）；PR-E1 | `test/nfr-measurement.test.mjs`（新）+ H1 反例；更新 `nfr-evidence-gate`/defect-nfr；legacy 警告断言 |
| **PR-E8** | H7 affectedNfrIds/同环境/best-of-N | `src/types.ts`（Defect nfrScope/baseline/budget）、`src/service/dev.ts`（fix/verify scope 确认、phase baseline/after、defectNfrBlockers、批次联动）、`src/evidence-gates.ts`（defectNfrEvidenceBlockers）、`src/validation.ts`/`src/constants.ts`（报告缺陷 NFR 列/TS-28）、`index.js`（req_defect/req_verify schema）、`src/service/common.ts`/`roles.js` | `DefectNfrScope`、同环境 baseline/after/budget、扩展全部相关、零适用处理、禁止 best-of-N | PR-E7、H3、TODO 14/15（批次/分层）、OPT-08；与 TODO 15 的 `touchesExecutionPath` 独立确认对齐 | `test/defect-nfr-scope.test.mjs`（新）+ 更新 defect-nfr/defect-regression/lifecycle/change-batch 相关；覆盖 §6.1 H7 正反例 |
| **PR-E9** | I9 确定性/归因/flaky + H8 独立验证/上线后 | `src/types.ts`（BaselineCaseFailure/flakyCause/verificationSummary）、`src/test-determinism.ts`（新）、`src/service/dev.ts`（baseline cases/parsing/runBy/phase）、`src/service/ga.ts`（GA 结论/上线后章节）、`src/validation.ts`（报告确定性/失败分类/验证方式）、`src/constants.ts`（计划/报告/GA 模板/TS-29/33）、`src/evidence-gates.ts`（independentVerificationBlockers）、`src/service/review-input.ts`、`index.js`（schema）、`README`/`SPEC` | 确定性节、失败签名/分类、flakyCause/重试上限/quarantine、runBy/独立验证/仅证据汇总、上线后监控闭环 | PR-E0/E1/E4/E7；OPT-07（flaky 最小字段）；H8/I9 同 PR 内可拆子 PR（先 I9 后 H8） | `test/test-determinism-attribution.test.mjs`、`test/independent-verification.test.mjs`（新）+ 更新 baseline-triage/lifecycle/plugin/缺陷相关；覆盖 §6.1 I9/H8 反例 |
| **PR-E10** | I8 oracle 强度/可选 mutation/探索记录 | `src/constants.ts`（TR-10/TS-34/模板/简报）、`src/oracle-validate.ts`（TODO 45 的模块扩展弱 oracle warning）、可选 `src/evidence-adapters.ts`/`index.js`（mutation 槽位/配置）、`roles.js`/`common.ts`（评审指导）、`README`/`SPEC` | 弱 oracle 清单/启发式 warning、mutation 可选计划/证据（无阈值）、覆盖率仅辅助、探索式结构化记录 | PR-E4（I6）、PR-E6（H4 风险域）、PR-E9（I9 记录）；TODO 45（oracle-validate） | `test/oracle-strength.test.mjs`（新）+ 更新 test-design-framework/plugin；不设覆盖率/变异阈值断言 |

### 5.3 统一 Evidence schema v2 的落地方式

- **先落 PR-E0**：只新增可选字段/纯函数/错误码常量，不改现有门禁判定；旧 state/旧证据 100% 可加载；用单测锁死 legacy 推断/未知不默认 global/严格枚举。后续 PR 只消费 `selectEvidence`，不得各自新增 `Evidence` 字段或复制有效性判断。
- **字段归属**：H1/I1/I3 在 PR-E1 启用底线；H2 只新增加 `NfrRef`/ledger；H4/H5/H7/H8/I6/I9 只填本设计已定义的字段（若需追加字段，先在本文件更新“字段表”并写迁移/兼容，不允许隐式私有字段）。`Evidence.parsedSummary/parsedPath/attempt/rerun*` 以 OPT-07 定义为准；`batchId/coveredDefects` 以 OPT-08 为准；`testCases` 与 `tc-map.json` 以 TODO 47 为准。
- **不并存两套**：`evidenceScope` 旧函数在 PR-E1 改为调用 `effectivePurpose/effectiveScope` 的兼容壳或删除（TODO 34 同步）；`defectNfrEvidenceBlocker`、`nfrIndicatorsFor` 等旧导出保留兼容但内部转调新模块，禁止新规则再写第二份。
- **回滚**：每个 PR 独立可回滚；回滚 PR-E1 恢复旧门禁时保留 PR-E0 可选字段无影响；v2/legacy 开关不静默降档；数据迁移只增不改旧字段。

### 5.4 检查项/模板编号协调

避免与 TODO 44～50 预留冲突：截至本设计，H3 已使用 `CL-18/SM-16/P1-15/P2-15/TS-25`，TODO 44～49 已预留 `CL-17/P1-14/P2-14/SM-15/TS-23/TS-24/TR-08/TR-09`；本设计建议新增（合并时按实际最大号顺延，**不重用**）：

| 清单 | 新增/扩展 | 内容 |
|---|---|---|
| clarification | `CL-19` | NFR 指标表 NFR-ID 唯一/格式/与适用性一致/指标名不歧义；旧表 enforced 报错 |
| simple-design | `SM-17` | 同上（简易模式） |
| design-p1 | `P1-16` | DFX 7 维度逐行 + 按 NFR-ID 响应/机制/模块/降级/权衡；不靠关键词堆砌 |
| design-p2 | `P2-16` | NFR/DFX 实现按 NFR-ID 映射 MOD/文件/接口/配置/降级/验证；不丢适用 NFR |
| test | `TS-26` / `TS-27` / `TS-28` / `TS-29` / `TS-30` / `TS-31` / `TS-32` / `TS-33` / `TS-34` | 26 NFR 证据与实测值（H1/H5）；27 测量方案/风险域（H4/H6）；28 缺陷 affectedNfrIds/同环境（H7）；29 独立验证/仅证据汇总/上线后（H8）；30 阶段证据矩阵（I3）；31 评审后变更/报告按需评审（I4）；32 red-green（I7）；33 执行确定性/失败归因/flaky（I9）；34 oracle 强度/弱断言/可选变异（I8） |
| test-code-review | `TR-10` | 断言强度/弱 oracle/关键反例/可选变异说明（I8） |
| test | 修订 `TS-23/TS-24` | 在 TODO 48 基础上补 I1 证据有效性/严格结论、I6 可执行列/计划↔代码↔结果无孤儿；不重号 |

- 范围文字最终为 `CL-01..CL-19`、`SM-01..SM-17`、`P1-01..P1-16`、`P2-01..P2-16`、`TS-01..TS-34`、`TR-01..TR-10`、`CR-01..CR-18`；若合并时已有 `CL-19` 等被占用，顺延并同步 `src/constants.ts`/brief/roles/README/SPEC/测试断言（OPT-03 落地后走 `spec/` 生成，不手改生成物）。

---

## 6. 总体验收测试清单

### 6.1 正反例验收矩阵（按条目）

> 每条均为纯函数/服务集成测试的正反例；错误码断言匹配 `^ERR-` 新码或既有码；旧/legacy 兼容用例独立保留。测试命令：`npm run build` 后 `node --test test/*.test.mjs`（本设计不执行）。

| 条目 | 正例（必须通过） | 反例（必须阻断，断言码/行为） |
|---|---|---|
| **H1** | 适用 NFR 有当前/nfr/非 baseline/exit 0/nfrId 匹配/实测达标/环境方案新鲜的 EV；required 缺证据但 ESC 精确接受；observational 不阻断；零适用无 nfr 要求 | 借 build/functional EV（`ERR-EVID-031`/`NFR-021`）；失败 EV、旧指纹、baseline EV（`ERR-NFR-021`/`ERR-EVID-032`）；错 nfrId（`NFR-022`）；exit 0 超阈值（`NFR-047`）；报告“未通过/不通过/未达标”不算通过（`NFR-027`）；EV-999/缺行（`NFR-020`）；release-blocker 普通豁免仍阻断（`NFR-029`） |
| **H2** | NFR-ID 从指标表抽取；P1/P2/plan/report/TDP/TC 按 ID 追踪；文本润色同 ID 保留别名；legacy 旧表 warning；删除走 CR 后 retired | 缺 ID/非法/重复（`NFR-030/031`）；重复指标名（`NFR-032`）；复用 retired/无 CR 改类别（`NFR-033`）；DFX 只堆关键词无 ID 响应、P2 无 MOD/文件、计划/报告孤儿（`NFR-034/035`）；旧表 enforced 报错；文本 `includes` 不再被当响应 |
| **H4** | 性能/容量/资源：完整负载/环境/p95/样本/阈值/基线/执行映射/证据判定；可靠性：故障注入/恢复/完整性；安全：负面/反证；可维护性 review/结构；易用性 manual+接受；observational 轻量；零适用按 H3；可选 environment 槽位声明且配置 | 缺任一 H4 字段（`NFR-040`）；性能单次 time/缺负载/样本/聚合（`NFR-041`）；可靠性缺恢复/完整性（`NFR-042`）；安全缺负面（`NFR-043`）；执行映射 TC 不存在/槽位未配置/required 缺方案（`NFR-044`）；计划声明 environment 但未配置/以 environment 替代 nfr 通过；可维护性伪造计时 |
| **H5** | NFR JSON 解析；独立复算 pass；manual/review 引用评审/ESC 精确接受；state 只存摘要/原始文件 hash 正确；plan/env 未变即有效 | JSON 畸形/缺字段（`NFR-045`）；阈值/单位与计划不一致（`NFR-046`）；自述 pass 但复算 fail/超阈值（`NFR-047/025`）；样本/聚合不符/原始文件缺失 hash 错（`NFR-048`）；环境/计划变化后旧证据（`NFR-024`）；manual 无评审/ESC（`NFR-028`）；报告值与 EV 矛盾 |
| **H6** | 7 风险域覆盖 16 类无遗漏/重复；性能/可靠性/安全强制字段；可维护性不强制耗时；易用性人工接受；`nfrGuidance` 仅展示 | 类别映射缺失/重复（单测）；性能缺样本；可维护性伪造 nfr timing；易用性无接受；配置试图降档被拒/无效（`ERR-CFG-030`）；`automated` 被配置成 manual 不生效 |
| **H7** | 开发提出/测试确认 affectedNfrIds；无法判定扩为全部相关；性能/资源同环境 baseline+after+budget 通过；所有尝试保留分类；零适用普通缺陷不要求；执行路径映射性能/资源 NFR | 缺 scope/未确认（`NFR-050`）；未知/不适用 ID/无依据缩窄（`NFR-051`）；缺同环境基线/环境不可比（`NFR-052`）；超预算（`NFR-053`）；best-of-N/删除失败尝试/未分类（`NFR-054`）；执行路径只查无关 NFR；零适用伪造指标/证据 |
| **H8** | release-blocker NFR 有 tester 当前独立 EV；仅 developer EV + 仅证据汇总标记/范围/ESC/残余风险（不称独立验证通过）；低风险无 release-blocker 无上线后章节；高风险有监控/告警/观察期/回滚；`post-release:<ID>` 接受生效 | 仅 developer EV 无 summary/ESC（`NFR-055/056`）；summary 缺范围/授权/残余风险或写独立验证通过（`NFR-056`）；高风险缺任一上线后字段（`NFR-057`）；低风险被误要求（不报错）；伪造 runBy（服务端按角色写，不采用输入） |
| **I1** | 每 TC 有效通过/失败阻断/未执行+精确接受；EV 存在/当前/exit 0/非 baseline/用途匹配；共享 EV 每 TC 有结构化或人工映射；三方一致；`通过`/`PASS` 严格 pass；`FAIL/未通过` 精确 fail | EV-999/不存在（`EVID-020`）；借 build EV（`EVID-031`）；失败/base/旧指纹（`EVID-020/032`）；缺映射（`EVID-021`）；struct failed/skipped 报告通过（`EVID-022`）；未执行未接受/精确匹配失败（`TEST-008`）；结果/计划/结构化不一致；最终“未通过/不通过”不判 pass；`通过（部分）` invalid；finalVerdict 与报告矛盾（`TEST-030`）；GA 把未通过写通过 |
| **I3** | testing 当前 build/unit/functional 通过；functional 有配置+phases 聚合证明；smoke 条件；NFR 按 H1；ga_analysis/ga 同样；矩阵/nextActions/缓存共用 | 缺当前 build/unit（`EVID-034`）；旧/失败/base 证据；global 标 build/lint/nfr/smoke 不能满足（`EVID-031`）；未配置/无 phases 聚合（`EVID-033`）；ga_analysis 缺当前功能/单测/构建；缺陷修复后带旧 build/unit 通过（回归） |
| **I4** | 批准后 docs 改动不失效；后置 scoped/full 重审后放行；低风险 local 批次（非 blocker/major/无契约/已 targeted+global/测试确认）记录后放行；普通报告无需评审；高风险报告经按需评审 | 批准后改源码无重审/无批次处置（`REV-040/041`）；test_code_review 后改测试/删断言未重审；契约/共享状态/blocker-major 只走 local（拒绝）；低风险批次缺 batch/确认/证据；高风险 summary/人工豁免无 test-report 评审（`REV-042`）；后置重审材料非增量/未取完；复审后又变仍阻断 |
| **I6** | 10 列可执行 TC 计划；代码稳定映射；JUnit/JSON/TAP 结果；计划↔代码↔结果双向一致；manual 列入未覆盖+精确 ESC；legacy 7 列 warning | 缺列/重复 TC（`TEST-043`）；代码缺映射/孤儿/一测多 TC/扫描截断（`EVID-023`）；skipped/xfail/pending 报告通过（`EVID-022`）；报告通过但结果缺失且无人工映射（`EVID-021`）；`TC-0010` 误配；计划定位与 `tc-map.json` 矛盾；manual 无接受 |
| **I7** | pre-fix 失败证据 + 同一 TC 修复后 passed + 必需全局；测试文件未删断言；例外原因/步骤/确认/blocker 真人接受；回归 TC 留长期集 | 无 pre-fix（`EVID-034`）；pre-fix exit 0/伪造/旧指纹/借证据（`EVID-034/035`）；修复后不同 TC/删测试/改恒真/消除场景（`EVID-035`）；例外缺原因/步骤/确认/接受；例外后跳过 targeted/全局；回归 TC 被删 |
| **I8** | 具体结果/错误码断言；弱 oracle 被 TR-10 提出；高风险可选 mutation 结果/存活转 finding（无阈值）；覆盖率仅辅助；探索式记录完整 | 常真断言/仅调用/仅错误内容/仅构造无业务断言且无说明（warning+finding/阻断批准）；用覆盖率替代覆盖/断言；mutation 人工口述无记录；覆盖率/变异数据不可核；探索发现不转 TC/BUG；mutation 进基线 |
| **I9** | 确定性节 8 项齐全、TC 独立重跑、清理；基线 cases/signature；报告既有/新增/已修复分类正确；flaky 全尝试+原因+类别+flakyCause；关键 TC tester 独立；quarantine 列未覆盖+ESC；重试不超限 | 缺/占位确定性（`TEST-040`）；归因与基线/结果矛盾或编造（`TEST-041`）；flaky 无原因/类别/归因、删失败尝试、超 3 次无接受、quarantine 静默（`TEST-042`/`EVID-003`）；关键 TC 仅 developer 且无 H8 summary/ESC；清理残留（TS-20/21）；把环境类重跑一律记产品 flaky |

### 6.2 对既有 278+ 测试/夹具的影响与迁移策略

- 当前仓库 33 个 `test/*.test.mjs`（2026-12-18），既有用例 278+；本设计新增/改造会触发以下夹具更新（逐 PR 更新，不一次性大改）：
  - 共享夹具：`test/fixtures.mjs`（NFR 表加 `NFR-ID`/优先级/证据模式/计划八列/报告七列/可执行 TC 列/确定性节）、`test/gate-fixtures.mjs`（证据/state 用 v2 字段，补当前 build/unit/functional/nfr/smoke 证据，legacy helper 保留）、`test/test-plan-builder.mjs`（NFR 行、TC 列、计划 §3 八列、零适用写法）。
  - 受影响测试文件：`lifecycle.test.mjs`、`simple-mode-p0/minor/handoff.test.mjs`、`design-coverage-gate.test.mjs`、`test-design-framework.test.mjs`、`defect-nfr-evidence.test.mjs`、`defect-regression-layering.test.mjs`、`ui-smoke-gate.test.mjs`、`design-implementation-reconcile.test.mjs`、`rules.test.mjs`、`plugin.test.mjs`、`audit-followup.test.mjs`、`dev-architecture.test.mjs`、`review-scope.test.mjs`、`build-toolchain-guidance.test.mjs`、`baseline-triage.test.mjs`、`clarification-baseline.test.mjs`、`acceptance-semantics.test.mjs` 等（以实际合并后测试为准；H3/TODO 44～49 已有对应夹具更新清单，合并去重）。
  - 新增测试文件：`evidence-v2.test.mjs`、`nfr-evidence-gate.test.mjs`、`nfr-registry.test.mjs`、`nfr-plan-measurement.test.mjs`、`nfr-risk-domains.test.mjs`、`nfr-measurement.test.mjs`、`defect-nfr-scope.test.mjs`、`tc-evidence-strict.test.mjs`、`stage-evidence-matrix.test.mjs`、`stale-review.test.mjs`、`executable-tc.test.mjs`、`defect-red-green.test.mjs`、`oracle-strength.test.mjs`、`test-determinism-attribution.test.mjs`、`independent-verification.test.mjs`。
- 迁移原则：
  1. **只改因格式/新门禁必需的部分，不削弱旧语义断言**；每条旧规则保留至少一条 legacy 用例（旧表/旧报告/旧 state 可加载）。
  2. **分类迁移**：`legacy` 夹具（无 v2 字段）保留并通过旧断言（必要处 warning）；`v2` 新夹具使用完整新格式/证据；新增负例单独文件覆盖 §6.1。
  3. **夹具 helper**：`evidenceV2Fixture`/`nfrPlanFixture`/`nfrMeasurementFixture`/`nfrReportFixture`/`deterministicPlanFixture` 等集中放 `test/fixtures.mjs`，避免散落构造造成漂移；`legacyState`/`v2State` helper 明确开关。
  4. **迁移顺序**：PR-E0 不改变旧断言；PR-E1 更新 testing/GA 证据/NFR/TC/严格结论夹具与旧断言；PR-E2 更新 NFR 表夹具；PR-E3 更新 review scope 夹具；PR-E4～E10 各自更新计划/报告/缺陷/GA 夹具；每 PR 全量 `npm test` 通过再合入。
  5. **旧交付件**：不自动改写；`legacy` 可加载；新需求模板/校验默认 v2；旧项目迁移按文档指引（NFR-ID 迁移脚本可选、模板对照表），不强制一次性迁移。

### 6.3 验证命令（实施时执行）

```powershell
npm run build
node --test "test/*.test.mjs"
# 或 npm test / npm run check（含 build + gen:patch + test）
```

本设计任务不执行上述命令（遵守任务约束），以上为实施 PR 的验收命令；所有新测试从 `../lib/*.js` 导入（现有约定），构建产物由 `scripts/build-lib.mjs` 生成。

---

## 7. 风险与缓解

| 风险 | 影响 | 缓解 | 残留/监控 |
|---|---|---|---|
| 证据门禁过严导致旧项目/夹具大量失败 | 交付中断 | legacy 映射/warning；安全底线仅拒绝真实绕过；夹具逐 PR 更新并保留 legacy 断言 | 观察 legacy 阻断分布；迁移文档 |
| 多套设计并行（OPT/H3/隔离）字段/编号冲突 | 重复实现/代码冲突 | 统一复用模块（类型/选择器/TC 身份/错误码预留表）；§3.6/§5.4 明确编号与归属；合入时域内顺延不复用；先 PR-E0 统一 Evidence | 建一个错误码/字段登记检查测试；代码评审 CR-12/13 |
| NFR 字段/测量方案负担过重 | 设计者编造/仓促填写 | 优先级裁剪（observational/required）、可维护性/易用性轻量路径、模板示例、H4 域规则只要求必要字段、H6 不新增全员命令 | 评审抽样；度量模板字段填写耗时（不进入 git/state 审计） |
| 环境哈希不可复现/测量噪音 | 误判达标/阻断 | 固定输入字段/规范化；无稳定环境转 review/manual 或人工接受；重测基线；禁用 best-of-N；样本/聚合规则 | 评审关注环境字段/原始样本 |
| 自述 verdict/报告文本被信任 | 假通过 | 单一独立复算函数；报告仅摘要；矛盾即 error；子串判断全局移除（测试断言无 `includes` 通过判断） | 新增负例锁死；评审 CR-14/测试 TS-26 |
| 后置重审/批次通道变相绕过 | 弱化断言/契约变更不审 | 契约/共享状态/blocker-major/断言删除强制 scoped/full；低风险通道需 OPT-08 批次+测试确认+证据+记录；服务端算 hash/delta；缺材料拒绝 | 审计事件；GA/报告显示；评审抽查 |
| red-green 流程增加往返 | 修复变慢 | 仅 blocker/major/可自动复现新增 fix 强制；例外路径（测试/人工确认）；minor/低风险不强制；测试在 fix 前一次采集 | 观察 defective fix 周期（不进 git）；评审确认例外 |
| 基线/失败分类结构化结果缺失 | 无法归因 | 复用 OPT-07 适配器；无结构化则声明 warning、不编造；基线 cases 可选；失败签名统一函数 | 报告归因检查；legacy 提示 |
| 覆盖率/mutation 被 KPI 化 | 虚高指标替代质量 | 不设阈值、不做门禁条件；仅高风险可选；存活变异转 finding；TR-10 人工 | 评审检查项；不纳入 GA 通过条件 |
| 新增错误码/实体 ID 冲突 | 程序化处理/测试不稳定 | 只使用 `ERR-` 前缀；登记表；避开已有/预留；测试断言正则；合入时顺延 | `ISSUE_CODES` 一致性测试；`docs/ISSUE-CODES.md`（OPT-02） |
| 运行 NFR 测量/环境矩阵成本 | 开发/测试时间 | 仅必需 NFR/高风险缺陷/高风险 GA；`environment` 可选；同环境复用基线；低风险本地豁免 | 评审裁剪；优先自动化 |

---

## 8. 与已有 TODO/OPT/设计文档关系表及不做项

### 8.1 关系表

| 本设计条目 | TODO | 关联设计/条目 | 关系（复用/接口） |
|---|---|---|---|
| H1 | TODO 51 | OPT-07 `ParsedEvidence`/适配器；H3 `nfrEvidenceIndicatorsFor`；TODO 40 finalVerdict；I1 | 复用选择器/适配器；H1 提供 `nfrEvidenceBlockers` 供 testing/GA/缺陷；不重写 H3/OPT-07 |
| H2 | TODO 52 | `src/design-registry.ts`；TODO 44～49 TDP nfr；H3 `NfrMetricRow.nfrId?`；OPT-01/03 | 扩展现有注册表；H3 只预留字段；TDP/计划/报告按 ID 匹配；不新建第二注册表 |
| H4 | TODO 53 | H2、H3（优先级/证据模式/零适用）、H6、IMP-0048（环境槽位概念）、OPT-07（evidenceFormat） | 测试计划 §3 测量方案；复用 `nfr` + scenario；可选 `environment`；门禁以计划声明为准 |
| H5 | TODO 54 | OPT-07（适配器/parsed）、OPT-12（脱敏/大小）、H1、H4、H8 | 新 `nfr-measurement.ts` 只解析 NFR JSON；原始样本 evidence 目录；不复用/覆盖测试结果适配器 |
| H6 | TODO 55 | `NFR_CATEGORIES`、H4、H3（16 类/优先级）、`P1-03` 等 DFX 检查项 | 作为 `nfr-domains.ts` profile/检查项指导；不新增全员流程/命令 |
| H7 | TODO 56 | TODO 14/15/16/18、OPT-08 批次、H1/H5、H3 零适用、F6 | 复用缺陷/批次/选择器；只替换 NFR 触发源并加同环境/预算；`touchesExecutionPath` 独立确认仍由 TODO 15 |
| H8 | TODO 57 | IMP-0047、H1/H5/H7、I9、OPT-12（脱敏）、GA/评审 | `runBy`/`verificationSummary` 与 I9 共用；上线后章节依赖 GA 文档；不重写 IMP-0047 |
| I1 | TODO 58 | TODO 47 `testCaseEvidenceBlockers`/`evidenceMapsTc`、TODO 40、H1 | 复用 TODO 47 模块/码；只补严格解析/接入/模板；不新建 TC 证据模块 |
| I2（并入） | TODO 34 | `src/service/dev.ts:438-448`、`evidenceScope`、`targetCovers`、E4/N1/A5.2 | 本设计 §3.2/§3.5 提供 purpose/scope 模型与接口；TODO 34 完成 `evidenceScope`/`targetCovers`/配置白名单修改；不单独立项 |
| I3 | TODO 59 | `src/gates.ts`、TODO 32 基线安全、TODO 33 干净、OPT-09 缓存、OPT-10 nextActions、H3 零适用 | `STAGE_EVIDENCE_MATRIX`/`stageEvidencePlan` 为单一来源；缓存/nextActions 读同一函数；不复制 smoke/缺陷/NFR 规则 |
| I4 | TODO 60 | `reviewGate`/`reviewScopeHash`/`reviewScope`、TODO 14～18、OPT-08 批次、OPT-07 重跑、TODO 40 | 复用 scope hash/评审材料/批次；后置重审扩展现有工具不新增 Stage；test-report 按需评审 |
| I5（不设计） | TODO 44～49 | `docs/2026-12-18-test-design-isolation-design.md` | 已有设计；本设计 I6/I7/I1 复用其 TDP/冻结/TC 身份；不重做左移策略（TODO 49） |
| I6 | TODO 61 | TODO 44～49（尤其 45/47）、OPT-01/07、I1/I7 | 复用 `test-tc-map.ts`/`test-evidence.ts`/适配器；本项只补可执行列/交叉核对；不平行实现 |
| I7 | TODO 62 | TODO 14～18、31～35、44～49、H7、I1/I6 | 复用 TC 身份/精确匹配/状态锁/选择器；red-green 只加红灯链；不复制批次/NFR 规则 |
| I8 | TODO 63 | TODO 45 `oracle-validate.ts`、TR/TS 检查项、I4（报告评审） | 清单+启发式 warning+可选 mutation/覆盖率辅助；不设阈值；最后实施 |
| I9 | TODO 64 | OPT-07 flaky、OPT-12、H5/H8、I6、H8、基线/报告章节 | `runBy`/重跑字段/适配器复用；扩展确定性/签名/归因/flakyCause；不重写 `planRerun` |
| H9/I10 | 路线图 | 本设计 §5、H3 §6.5、isolation §3.8 | 实施顺序：E0→E1→E2/E3→E4/E5→E6/E7/E8→E9→E10；H3/I5 并行接口 |

### 8.2 不做的部分（明确边界）

1. **I2 不单独设计**：并入 TODO 34；本设计只在 Evidence 模型/选择器/缺陷全局白名单给接口与规则，不修改 TODO 34 的 `designDeclaredFiles` fail-closed、`scope=targeted` names、`targetCovers` 实现本身（由 TODO 34 完成）。
2. **I5 不在本设计**：测试设计隔离/TDP/冻结/左移（TODO 44～49）已有设计；本设计 I6/I7/I1 复用其模块与接口；TODO 49 左移策略可选，不在本设计范围。
3. **H3/TODO 50 不重做**：16 类适用性挑战、零适用确认、`nfrApplicability` 记录/失效由 H3 设计负责；本设计只消费 `nfrEvidenceIndicatorsFor`/`nfrApplicabilityRowsFor`/`nfrApplicabilityRecordFor`，不重写挑战问句/评审字段。
4. **不设统一覆盖率/变异硬阈值**：I8 部分采纳；不把 coverage/mutation 作为门禁通过条件；不要求所有需求做 mutation。
5. **不新增强制命令槽位/全员流程**：`environment`/`mutation` 可选；test-report 独立评审仅高风险按需；低风险本地需求不加上线后/独立复测等重型要求。
6. **不重做 OPT-01/07/08/09/10/12**：结构化交付件、证据适配器/flaky、批次、缓存、nextActions、脱敏均引用其设计；若尚未实施，相关 PR 只落本设计所需最小接口/字段，不复制整套实现。
7. **不改源码/测试/lib、不运行构建/测试、不 git commit/push**：本任务只新增本设计文档。
8. **不自动迁移旧交付件**：legacy 加载/映射/警告；NFR-ID 迁移工具、模板迁移指引作为可选后续，不在本设计强制实施。

---

## 9. 结论

本设计将第三轮 H/I 仍未落盘的条目收敛为一条主线：**Evidence v2 统一模型 + 统一选择器/阶段矩阵 + NFR-ID 注册表 + 按风险裁剪的测量方案/实测值与独立复算 + 缺陷影响面/red-green/评审后变更/独立验证/执行归因**。关键是先用 H1/I1/I3（及 I2→TODO 34）封住“借用 EV、EV-999、旧指纹、无 build/unit、否定结论”等证据绕过，再补 NFR-ID/测量/缺陷/评审/执行层能力；所有规则在单一模块实现，H3（零适用）、I5（隔离设计/TDP/TC 身份）、OPT 系列只做接口复用，不产生第二套事实源。实施按 §5 的 PR-E0→E10 顺序，保留 legacy 兼容与安全底线，不引入全员重型流程或统一覆盖率/变异硬指标。
