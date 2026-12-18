import { NFR_CHALLENGE_QUESTIONS } from "../lib/nfr-applicability.js";
import { NFR_CATEGORIES } from "../lib/constants.js";
// Shared lifecycle fixtures: the clarification and feasibility artifacts every test needs to move
// a requirement into its first review stage.

export const clarificationMd = `# 需求澄清：增加减法函数

## 1. 背景与目标

目标用户是调用方开发者，需要一个可复用的减法能力。

## 2. 功能需求

| ID | 功能描述 | 验收标准 | 优先级 |
|---|---|---|---|
| REQ-001 | 提供 subtract(a, b) 返回 a - b | 输入 5 和 3 返回 2；输入非数字时抛出 TypeError | P0 |

## 3. 范围内

- REQ-001

## 4. 范围外（明确不做）

- 不实现乘法、除法、取模等相邻算术能力。
- 不做批量操作、数组或矩阵运算。
- 不提供 GUI 或命令行交互界面。
- 不做导入导出、历史版本与结果持久化。
- 不做多用户权限、加密与外部 API 集成。
- 不做跨平台打包与旧版本数据迁移/回滚。

## 5. 假设与依赖

- 调用方传入数字；不处理字符串自动转换。

## 6. 功能原型

### 6.1 入口与角色

调用方通过 Node 命令或代码导入使用，操作者是调用方开发者。

### 6.2 操作步骤

1. 调用方执行命令或导入函数。
2. 系统校验输入并计算差值。
3. 返回结果或抛出错误。

### 6.3 输入/输出示例

输入：
- 命令：node -e "import('./index.js').then(m => console.log(m.subtract(5,3)))"
- 数据：5、3

输出：
- 2

### 6.4 错误与边界示例

- 非数字输入抛出 TypeError；0、负数、小数返回正确差值。

## 7. 非功能指标

### 7.1 NFR 适用性审查表（16 类逐类必填；标准与简易模式同口径）

| 类别 | 适用性 | 影响面与依据 | 依据引用 | 反证/再评估触发条件 | 优先级(适用时) |
|---|---|---|---|---|---|
| 性能/容量 | 适用 | 单次调用的响应时间与计算耗时可观察 | REQ-001；§6.3 输入输出示例；提出人确认阈值 | — | observational |
| 可用性/可靠性 | 适用 | 非法输入导致失败，需稳定抛错且不破坏已有功能 | REQ-001 验收标准；提出人确认阈值 | — | observational |
| 可扩展性 | 不适用 | 单线程/无并发，固定 1 个函数、1 个入口，无扩展点/固定类型 | §4 范围外（不做插件化/规则引擎） | 一旦要求新增类型或插件机制则转为适用 | — |
| 安全 | 适用 | 输入类型校验，拒绝非数字避免隐式转换 | REQ-001；提出人确认阈值 | — | observational |
| 隐私/数据保护 | 不适用 | 仅处理入参数值，无个人/无敏感数据，不采集不落盘，不处理不可信；无批量/不导入/不导出，无鉴权/无权限 | REQ-001；§4 范围外（不做历史持久化） | 一旦处理个人信息或持久化数据则转为适用 | — |
| 合规 | 不适用 | 纯本地函数，无合规/无监管/无审计要求，无敏感数据/不采集 | §10.1 不做项；§4 范围外 | 一旦受法规、合同或审计留痕约束则转为适用 | — |
| 兼容性 | 适用 | 新增函数需兼容当前 Node 22 运行时与既有模块导出方式 | REQ-001；§10 运行环境；提出人确认阈值 | — | observational |
| 可维护性 | 适用 | 单函数模块职责清晰，需保持单函数职责与扩展性 | REQ-001；§5 假设；评审确认 | — | required |
| 可测试性 | 适用 | 纯函数可直接单元测试，无外部依赖 | REQ-001；§6 功能原型；评审确认 | — | required |
| 可观测性 | 适用 | 抛错信息包含函数名与期望类型便于排障 | REQ-001；§6.4 错误与边界示例；评审确认 | — | observational |
| 易用性/可访问性 | 适用 | 错误提示信息说明期望类型（非界面/纯调用方库，无 GUI 界面） | REQ-001；§4 范围外；评审确认 | — | observational |
| 可移植性/部署 | 不适用 | 单机/本地运行，无部署/不打包/无多环境，单一平台固定/无旧版本/无迁移 | §10 运行环境；§4 范围外 | 一旦需要安装器、容器或多环境部署则转为适用 | — |
| 本地化/国际化 | 不适用 | 单语言/仅中文，不涉及多语言与地区格式 | §2 功能需求；§4 范围外 | 一旦面向多语言或多地区用户则转为适用 | — |
| 数据保留/备份 | 不适用 | 无持久化/不落盘/纯内存，无状态数据；无批量/不导入/不导出；无审计留痕 | §4 范围外（不做结果持久化） | 一旦写入文件、数据库或需要备份恢复则转为适用 | — |
| 成本/资源 | 不适用 | 本地计算，无额外成本/无云/无配额 | §10 运行环境；§1 背景 | 一旦引入云资源或第三方计费调用则转为适用 | — |
| 运维/可操作性 | 不适用 | 本地工具，本地运行，无服务/无运维/无告警 | §4 范围外；§6 功能原型 | 一旦需要上线值守、告警或配置管理则转为适用 | — |

> 规则：16 类逐类填写（标准与简易模式同口径）；不适用行必须写影响面、可核查依据引用、反证/再评估触发条件（不得写「无/暂无/不需要/不涉及/待定」等占位）；适用行必须有优先级（release-blocker/required/observational，阈值与级别由需求提出人/评审确认）与指标；零适用写「零适用（经逐类挑战确认…）」并保留 7.1 的 16 行表。预检命中的类别判不适用须给机制级理由。指标表按 NFR-ID 追踪（NFR-NNN 不复用），删除指标须走 CR。

### 7.2 NFR 指标表（仅列适用类别）

| NFR-ID | 类别 | 指标 | 目标值 | 测量方法 | 证据模式 | 依据引用 |
|---|---|---|---|---|---|---|
| NFR-001 | 性能/容量 | 响应时间 | 单次计算小于 10ms | 单元测试计时 | automated | REQ-001；提出人确认 |
| NFR-002 | 可用性/可靠性 | 失败恢复 | 非法输入不破坏已有功能 | 异常用例 | automated | REQ-001；提出人确认 |
| NFR-003 | 安全 | 输入校验 | 非数字被拒绝 | 负面用例 | automated | REQ-001；提出人确认 |
| NFR-004 | 可维护性 | 插件边界 | 单函数职责清晰 | 代码评审 | review | REQ-001；评审确认 |
| NFR-005 | 可测试性 | 可注入依赖 | 纯函数可直接测试 | 测试设计评审 | review | REQ-001；评审确认 |
| NFR-006 | 可观测性 | 阶段结果 | 错误包含函数名与参数类型 | 人工检查 | review | REQ-001；评审确认 |
| NFR-007 | 兼容性 | 运行时版本 | 支持当前 Node 22 | 环境检查 | automated | REQ-001；§10 运行环境；提出人确认 |
| NFR-008 | 易用性/可访问性 | 错误提示 | 错误信息说明期望类型 | 人工检查 | review | REQ-001；评审确认 |

## 8. 澄清角度覆盖（逐项回答或写「不适用：理由」）

| 角度 | 结论与依据 | 提问编号 |
|---|---|---|
| ANG-01 背景与业务目标 | 调用方开发者需要可复用的减法能力；成功判定为差值正确、非法输入抛错 | — |
| ANG-02 用户与干系人 | 使用者与决策人都是调用方开发者，维护人是仓库维护者 | — |
| ANG-03 功能需求与验收 | 见 §2 功能需求表，REQ-001 的验收标准可判定 | Q-001 |
| ANG-04 主流程与状态 | 导入函数、校验输入、返回差值；无持久状态 | — |
| ANG-05 异常与边界 | 非数字抛 TypeError；覆盖 0、负数与小数 | — |
| ANG-06 数据 | 仅处理入参数字，无持久化数据、无隐私数据 | — |
| ANG-07 集成与外部依赖 | 不适用：本需求是纯函数，不接入外部系统 | — |
| ANG-08 范围与非目标 | 见 §4 范围外，不实现乘除与取模 | — |
| ANG-09 非功能指标 | 见 §7 NFR 表，16 类逐类适用性审查 | — |
| ANG-10 环境与部署 | 运行时为 Node 20，随现有包发布，无新增配置项 | — |
| ANG-11 兼容与迁移 | 不适用：新增函数，不修改旧数据或旧接口 | — |
| ANG-12 验收与上线 | 以单测与命令示例验收，仓库维护者确认后发布 | — |
| ANG-13 约束 | 不适用：无合规、许可、预算或时间约束 | — |
| ANG-14 术语与歧义 | 「差值」指 a - b；与既有 sum 函数无同名概念 | — |

本表由澄清人填写；与需求提出人确认后的结论为准。

## 9. 范围框定：候选能力清单

| 候选能力 | 判定（做/不做/下期） | 理由 | 关联（REQ-xxx / ANG-xx / 无） |
|---|---|---|---|
| 导入导出 | 不做 | 本期只做单次计算，不引入文件与批量数据通道 | 无 |
| 批量操作 | 不做 | 单次调用即可，无需批量 | 无 |
| 权限/多用户 | 不做 | 调用方为单用户开发者，无权限模型 | 无 |
| 加密 | 不做 | 仅处理入参数字，无敏感数据落盘 | 无 |
| GUI | 不做 | 以函数/命令方式使用，不做界面 | 无 |
| 外部 API 集成 | 不做 | 无外部系统与第三方对接需求 | 无 |
| 跨平台 | 下期 | 本期随现有运行时发布，跨平台打包下期评估 | 无 |
| 迁移/回滚 | 下期 | 新增能力无旧数据，迁移与回滚下期评估 | 无 |

### 9.1 按角度的不做项（ANG-01～ANG-14）

| 角度 | 明确不做（多条用分号） | 理由 / 不做的替代或影响 |
|---|---|---|
| ANG-01 背景与业务目标 | 不做批量处理与历史数据回放 | 本期只保证单次计算的主路径 |
| ANG-02 用户与干系人 | 不做多用户协作与权限管理 | 调用方为单用户开发者 |
| ANG-03 功能需求与验收 | 不做本需求验收标准以外的增强项 | 避免范围蔓延 |
| ANG-04 主流程与状态 | 不做跨角色审批与状态回退 | 无持久状态，失败重跑即可 |
| ANG-05 异常与边界 | 不做自动重试与故障降级 | 纯函数失败即抛错，由调用方处理 |
| ANG-06 数据 | 不做导入导出、批量操作与历史版本 | 仅处理入参，不落盘 |
| ANG-07 集成与外部依赖 | 不接外部 API 与第三方系统 | 无集成需求 |
| ANG-08 范围与非目标 | 不做本需求以外的相邻能力 | 见 §4 范围外 |
| ANG-09 非功能指标 | 不承诺高并发与大规模容量指标 | 单次本地调用 |
| ANG-10 环境与部署 | 不支持容器化与跨平台安装器 | 随现有运行时发布 |
| ANG-11 兼容与迁移 | 不做旧版本数据迁移与兼容层 | 新增能力，无旧数据 |
| ANG-12 验收与上线 | 不做灰度发布、监控告警与自动回滚 | 单次发布，失败可重跑 |
| ANG-13 约束 | 不申请合规认证与额外预算 | 无外部合规要求 |
| ANG-14 术语与歧义 | 不引入新术语与对外改名 | 沿用既有函数命名 |

## 10. 技术栈与运行环境（需求提出人确认）

- 技术栈：Node.js 22 标准库
- 运行时版本：Node 22
- 关键依赖：无新增依赖
- 确认项：OPT-A
- 确认问题：Q-001
- 确认人：需求提出人
- 确认时间：2026-12-18

## 11. 范围冻结声明

本澄清件经需求提出人确认后冻结；后续变更必须走 CR。

## 12. 验收口径语义

| REQ | 判定入口 | 边界条件 | 反证条件 | 阈值归属 | 来源（提出人/既有契约/评审接受） | 来源凭证 |
|---|---|---|---|---|---|---|
| REQ-001 | 调用 subtract(a, b) 检查返回值 | 输入 5 和 3 返回 2；非数字抛 TypeError | 返回值不是差值或非数字不抛错判不通过 | 阈值归属：单次调用 | 提出人 | Q-001 |
`;
export const feasibilityMd = `# 可行性评估

## 1. 结论

结论枚举：feasible
结论：可行

## 2. 依据

现有实现为纯函数（src/index.js 无外部依赖），技术约束为当前 Node 运行时，新增减法只需复用现有模块导出方式，无新增资源依赖。

## 3. 前置条件

无

## 4. 风险与应对

风险：输入类型不符合预期导致结果错误；应对：类型校验失败抛出 TypeError，并用单元测试覆盖错误分支验证。

## 5. 与现有系统的约束

沿用现有模块导出方式。
`;

/**
 * Seed the answered + disposed tech-stack question that the v2 clarification fixture references
 * (Q-001, OPT-A). Uses the real service so the ConfirmationRecord (lead-attested) exists too.
 */
export async function seedTechStackConfirmation(service, project, lead, clarifier, id) {
  await service.questionAction(project, clarifier, {
    requirementId: id,
    action: "add",
    questions: [
      {
        text: "预期编码技术栈是什么？",
        why: "技术栈必须由需求提出人确认，决定运行环境与依赖",
        blocking: true,
        kind: "tech-stack",
        options: [
          { optionId: "OPT-A", label: "Node.js 22 标准库", rationale: "沿用代码目录现有技术栈" },
          { optionId: "OPT-B", label: "Python 3.11 标准库", rationale: "备选，需要新增运行时" },
        ],
        recommendedOptionId: "OPT-A",
        recommendedReason: "沿用代码目录现有技术栈，无新增依赖",
      },
    ],
  });
  await service.questionAction(project, lead, {
    requirementId: id,
    action: "answer",
    answers: [
      {
        questionId: "Q-001",
        answer: "Node.js 22 标准库",
        optionId: "OPT-A",
        confirmedBy: "需求提出人",
      },
    ],
  });
  await service.questionAction(project, lead, {
    requirementId: id,
    action: "dispose",
    questionId: "Q-001",
    disposition: "incorporated",
    refs: ["REQ-001"],
  });
  return "Q-001";
}

/**
 * A valid build & toolchain section (IMP-0045) with the caller's heading: §8 of a dev-report,
 * §14 of simple-design, §15 of design-p2, or §7 of AGENTS.md. Keeps every shared fixture on the
 * same contract the validator checks (source/cache boundary, version pinning, build scripts and
 * cache-clean command, network boundary, ignore rules/docs).
 */
export const buildToolchainFixture = (
  heading = "## 8. 构建与工具链",
  sectionLabel = "构建与工具链",
) => `${heading}

| 项目 | ${sectionLabel}约定 |
|---|---|
| 自研源码 vs 缓存 | 自研源码与 build/ 构建脚本入库；有官方来源的依赖与工具链在构建阶段下载，本地缓存可复用但不入库；node_modules/、.rust/、.toolchain/、.venv/ 等缓存/工具链目录只留本地并按忽略规则排除（已入索引用 git rm --cached 移出索引，不删本地缓存） |
| 版本锁定 | 依赖锁文件 package-lock.json 入库；git 依赖固定到 commit/tag；工具链固定版本文件 .nvmrc / rust-toolchain.toml |
| 构建脚本与清理 | 仓库根 build/ 存放构建脚本；缓存清理命令 build/build.ps1 -Clean（清理不删源码与锁文件） |
| 网络边界 | 构建阶段需要网络下载依赖与工具链；运行时不依赖网络 |
| 忽略规则与文档 | .gitignore / .git/info/exclude 覆盖缓存/工具链目录；README.md、AGENTS.md 已同步更新 |
`;

/**
 * §6/§7/§11 of a test plan: design-entry coverage matrix, existence/negative tests and the
 * contract wiring matrix. `entries` / `existence` / `contract` accept a bare ID or a tuple whose
 * last element can override the referenced TC.
 */
export function testPlanCoverage({
  entries = [],
  existence = [],
  contract = [],
  tc = "TC-001",
  evidence = "EV-001",
} = {}) {
  const entryRows = entries.map((entry) => {
    const [id, kindSource = "设计条目", entryTc = tc] = Array.isArray(entry)
      ? entry
      : [entry, "设计条目"];
    return `| ${id} | ${kindSource} | ${entryTc} | ${evidence} 断言覆盖 ${id} |`;
  });
  const existenceRows = existence.map((row) => {
    if (Array.isArray(row)) {
      const [id, expected = "存在且可观察", method = "自动化断言", rowTc = tc] = row;
      return `| ${id} | ${expected} | ${method} | ${rowTc} |`;
    }
    return `| ${row} | 存在且可观察（缺实现时用例失败） | 自动化存在性/负向断言 | ${tc} |`;
  });
  const contractRows = contract.map((row) => {
    if (Array.isArray(row)) {
      const [id, producer = "生产端", transport = "传输帧", consumer = "消费端", rowTc = tc] =
        row;
      return `| ${id} | ${producer} | ${transport} | ${consumer} | ${rowTc} / ${evidence} |`;
    }
    return `| ${row} | 生产端 | 传输帧 | 消费端 | ${tc} / ${evidence} |`;
  });
  return [
    "## 6. 设计条目覆盖矩阵",
    "",
    "| 设计条目 | 条目类型/来源 | 对应TC | 证据/断言 |",
    "|---|---|---|---|",
    ...entryRows,
    "",
    "## 7. 存在性/负向测试",
    "",
    "| 条目 | 预期 | 判定方式 | 对应TC |",
    "|---|---|---|---|",
    ...existenceRows,
    "",
    "## 11. 契约接线矩阵",
    "",
    ...(contractRows.length
      ? ["| 契约项ID | 生产端 | 传输帧 | 消费端 | TC/证据 |", "|---|---|---|---|---|", ...contractRows]
      : ["不适用：无接口/帧/界面字段。"]),
    "",
  ].join("\n");
}

/**
 * §8–§10 of a test plan: method/heuristic traversal, coverage matrix and exit criteria.
 *
 * Shared by every test-plan fixture so the §8–§10 contract lives in one place. `tcs` only feeds the
 * illustrative TC references, and every row carries either a TC or a 「不适用」 reason, so the block
 * itself never produces row-level warnings.
 */
export function testPlanTraversal(tcs = ["TC-001", "TC-002", "TC-003"]) {
  const tc = (index) => tcs[index % tcs.length];
  const boundary = tc(Math.min(2, tcs.length - 1));
  const last = tc(tcs.length - 1);
  return `## 8. 测试方法与启发式遍历

逐条过一遍，不适用写理由。

### 8.1 测试方法（M-01～M-10 逐条过一遍）

| 方法 | 是否适用 | 代表性 TC | 不适用/无产出理由 |
|---|---|---|---|
| M-01 验收测试 | 适用 | ${tc(0)} | — |
| M-02 等价类划分 | 适用 | ${tc(0)} | — |
| M-03 边界值分析 | 适用 | ${boundary} | — |
| M-04 判定表/因果图 | 不适用 | — | 不适用：条件组合少，判定表无额外收益 |
| M-05 状态迁移 | 不适用 | — | 不适用：纯函数无状态与状态迁移 |
| M-06 场景法 | 适用 | ${tc(0)} | — |
| M-07 错误推测 | 适用 | ${tc(1)} | — |
| M-08 组合/正交 | 不适用 | — | 不适用：单维度输入，组合无额外覆盖 |
| M-09 探索式 | 适用 | ${tc(1)} | — |
| M-10 故障注入/非功能 | 适用 | ${last} | — |

### 8.2 启发式（H-01～H-22 逐类过一遍）

| 启发式 | 是否适用 | 触发问句 | 产出的 TC | 不适用/无产出理由 |
|---|---|---|---|---|
| H-01 结构与功能（SFDIPOT） | 适用 | 如果结构或接口变化会怎样？ | ${tc(0)} | — |
| H-02 状态与生命周期 | 不适用 | 如果对象有状态错乱会怎样？ | — | 不适用：无持久状态 |
| H-03 业务规则与边界 | 适用 | 如果边界值被触发会怎样？ | ${boundary} | — |
| H-04 交互与可用性 | 适用 | 如果误操作或看不到反馈会怎样？ | ${tc(1)} | — |
| H-05 数据形态与生命周期（CRUD+） | 不适用 | 如果数据被增删改会怎样？ | — | 不适用：只处理入参 |
| H-06 数据一致性与持久化 | 不适用 | 如果写入一半失败会怎样？ | — | 不适用：无持久化 |
| H-07 隐私与合规 | 不适用 | 如果含个人信息会怎样？ | — | 不适用：无隐私数据 |
| H-08 输入攻击 | 适用 | 如果输入超长或注入串会怎样？ | ${tc(1)} | — |
| H-09 安全与越权 | 不适用 | 如果低权限调用会怎样？ | — | 不适用：无权限模型 |
| H-10 时间与时序 | 不适用 | 如果跨时区或时钟回拨会怎样？ | — | 不适用：不依赖时间 |
| H-11 并发与共享状态 | 适用 | 如果两个调用同时执行会怎样？ | ${tc(0)} | — |
| H-12 环境与平台 | 适用 | 如果换运行时或系统会怎样？ | ${last} | — |
| H-13 资源与容量 | 适用 | 如果量级放大 10 倍会怎样？ | ${last} | — |
| H-14 安装/升级/迁移 | 不适用 | 如果升级或迁移旧数据会怎样？ | — | 不适用：无旧数据 |
| H-15 变更影响（RCRCRC） | 适用 | 如果相邻功能被改动会怎样？ | ${tc(0)} | — |
| H-16 兼容与回滚 | 不适用 | 如果回滚上一版本会怎样？ | — | 不适用：无持久状态 |
| H-17 性能与成本 | 适用 | 如果高频调用耗时如何？ | ${last} | — |
| H-18 可靠性与故障恢复 | 适用 | 如果依赖失败会怎样？ | ${tc(1)} | — |
| H-19 可观测性 | 适用 | 如果出错能否定位原因？ | ${tc(1)} | — |
| H-20 文档与契约一致性 | 适用 | 如果文档与实现不一致会怎样？ | ${tc(0)} | — |
| H-21 判定标准（FEW HICCUPPS） | 适用 | 如果结果与预期不符会怎样？ | ${tc(0)} | — |
| H-22 探索式与历史缺陷（含 fuzz） | 适用 | 如果历史缺陷重现会怎样？ | ${tc(1)} | — |

## 9. 覆盖矩阵与缺口

| REQ | 验收标准 | TC | 证据 |
|---|---|---|---|
| REQ-001 | 输入 5 和 3 返回 2；非数字抛 TypeError | ${tc(0)} | EV-001 |

### 9.1 未覆盖项与风险

无。

## 10. 退出准则与风险

### 10.1 进入准则

设计件冻结、用例已评审、环境与数据就绪。

### 10.2 退出准则

全部用例执行并有结果，缺陷闭环，NFR 达标。

### 10.3 暂停与恢复条件

环境不可用或需求歧义时暂停，解决后从暂停点恢复。

### 10.4 缺陷分级标准

blocker 立即停止并全量回归；major 修复后回归受影响范围；minor 记录并在退出前闭环。

### 10.5 回归范围依据

按需求影响面（REQ→FP→MOD→接口/状态/数据）确定回归范围，不照抄 TP 列表。

## 12. 进程清收与泄漏检查

| 资源类型 | 清理方式 | 无残留断言 | 对应TC/证据 |
|---|---|---|---|
| 子进程 | 杀进程并等待退出 | 无残留进程 | ${tc(0)} |
| 端口 | 关闭监听 | 端口可重新绑定 | ${tc(0)} |
| 临时文件 | 删除临时目录 | 路径不存在 | ${tc(0)} |

## 13. 异步生命周期与终态守卫

不适用：无连接/会话/异步生命周期。
`;
}

export const NFR_FIXTURE_APPLICABLE = ["性能/容量", "可用性/可靠性", "安全", "兼容性", "可维护性", "可测试性", "可观测性", "易用性/可访问性"];
export const NFR_FIXTURE_INAPPLICABLE = ["可扩展性", "隐私/数据保护", "合规", "可移植性/部署", "本地化/国际化", "数据保留/备份", "成本/资源", "运维/可操作性"];

/** NFR 挑战记录夹具：为指定「不适用」类别按问句库生成合规挑战（客户端只填结构化字段）。 */
export function nfrChallengeRecordsFor(inapplicableCategories, options = {}) {
  const answer = options.answer ?? "交付件已给出影响面/可核查依据/反证触发条件，风险面客观不存在";
  const reason = options.reason ?? "影响面与依据充分，反证触发条件明确，维持不适用";
  const verdict = options.verdict ?? "upheld";
  return inapplicableCategories.map((category) => {
    const bank = NFR_CHALLENGE_QUESTIONS[category] ?? [];
    const question = bank[0]?.question ?? "";
    return {
      category,
      ...(bank[0]?.id ? { questionId: bank[0].id } : {}),
      question,
      answer,
      verdict,
      reason,
    };
  });
}

/** 评审提交的 NFR 确认字段（some 模式：不适用类挑战 + nfrPriorityConfirmed=true）。 */
export function nfrApprovalExtras(inapplicableCategories) {
  return {
    nfrApplicabilityChallenges: nfrChallengeRecordsFor(inapplicableCategories),
    nfrPriorityConfirmed: true,
  };
}

/** 零适用模式：16 类逐类挑战 + 显式确认。 */
export function nfrZeroApprovalExtras(categories = NFR_CATEGORIES) {
  return {
    nfrApplicabilityChallenges: nfrChallengeRecordsFor(categories),
    nfrApplicabilityConfirmed: true,
  };
}
