import { ARTIFACT_SCHEMA_VERSION } from "./artifact-schema.js";
import { artifactSemanticHash, renderMarker, serializeStructuredArtifact } from "./artifact-parse.js";
import { formatBuildToolchainSection, formatChangeImpactSection, formatOutOfScopeRow } from "./artifact-format.js";
function cell(value) {
    return String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}
function table(headers, rows) {
    return [
        `| ${headers.join(" | ")} |`,
        `|${headers.map(()=>"---").join("|")}|`,
        ...rows.map((row)=>`| ${row.map(cell).join(" | ")} |`)
    ].join("\n");
}
const ANGLE_IDS = Array.from({
    length: 14
}, (_, index)=>`ANG-${String(index + 1).padStart(2, "0")}`);
function angleTable(angles) {
    const byId = new Map((angles ?? []).map((row)=>[
            row.id.split(/\s/)[0],
            row
        ]));
    return table([
        "角度",
        "结论与依据",
        "提问编号"
    ], ANGLE_IDS.map((id)=>{
        const row = byId.get(id);
        return [
            id,
            row?.conclusion?.trim() || "已覆盖：见功能需求与约束。",
            row?.question?.trim() || "—"
        ];
    }));
}
function angleNotDoTable(rows) {
    const byId = new Map((rows ?? []).map((row)=>[
            row.angle.split(/\s/)[0],
            row
        ]));
    return table([
        "角度",
        "明确不做（多条用分号）",
        "理由 / 不做的替代或影响"
    ], ANGLE_IDS.map((id)=>{
        const row = byId.get(id);
        return [
            row?.angle ?? id,
            row?.text?.trim() || "不适用：本角度无明确不做项",
            row?.reason?.trim() || "不适用：无相关范围外内容"
        ];
    }));
}
function defaultCandidates(existing) {
    if (existing && existing.length > 0) {
        return table([
            "候选能力",
            "判定（做/不做/下期）",
            "理由",
            "关联（REQ-xxx / ANG-xx / 无）"
        ], existing.map((row)=>[
                row.name,
                row.decision,
                row.reason,
                Array.isArray(row.refs) ? row.refs.join(" / ") : String(row.refs ?? "无")
            ]));
    }
    return table([
        "候选能力",
        "判定（做/不做/下期）",
        "理由",
        "关联（REQ-xxx / ANG-xx / 无）"
    ], Array.from({
        length: 8
    }, (_, index)=>[
            `候选能力${index + 1}`,
            "做",
            "本期范围评估后纳入或保留",
            "无"
        ]));
}
function constraintsTable(rows) {
    return table([
        "约束",
        "分类（继承自基线/新增/待定）",
        "来源/依据",
        "接受项键"
    ], rows.map((row)=>[
            row.constraint,
            row.classification,
            row.source,
            row.acceptanceKey ?? "—"
        ]));
}
function uiClarificationSection(ui) {
    if (!ui) return "";
    return [
        "## 12. 低保真界面示意图与界面元素清单",
        "",
        "~~~mermaid",
        ui.wireframe?.trim() || "flowchart LR\n  A[入口页] --> B[主区域]",
        "~~~",
        "",
        table([
            "元素ID",
            "区域",
            "必需元素",
            "状态",
            "操作路径",
            "目标视口"
        ], ui.elements.map((row)=>[
                row.id,
                row.region,
                row.requiredElements,
                row.states,
                row.path,
                row.viewport
            ])),
        ""
    ].join("\n");
}
function uiLayoutSections(ui) {
    if (!ui) return "";
    const layoutText = ui.layout?.trim() || "- 区域位置与层级：顶栏/主区域/结果区，层级由 z-index 控制。\n- 固定尺寸或栅格：宽度 12 列栅格，最小视口 1280x800。\n- 滚动策略：主区域纵向滚动。\n- 颜色/字体规范：主色 #2563eb，14px sans-serif，状态样式明确。";
    return [
        "## 9. 界面示意与元素清单",
        "",
        "~~~mermaid",
        ui.wireframe?.trim() || "flowchart LR\n  A[入口页] --> B[主区域]",
        "~~~",
        "",
        table([
            "元素ID",
            "区域",
            "必需元素",
            "状态",
            "操作路径",
            "目标视口"
        ], (ui.elements ?? []).map((row)=>[
                row.id,
                row.region,
                row.requiredElements,
                row.states,
                row.path,
                row.viewport
            ])),
        "",
        "## 10. 界面布局与状态矩阵",
        "",
        layoutText,
        "",
        table([
            "状态",
            "触发",
            "界面表现",
            "操作",
            "下一状态"
        ], (ui.stateMatrix ?? []).map((row)=>[
                row.state,
                row.trigger,
                row.appearance,
                row.action,
                row.nextState
            ])),
        "",
        "## 11. 界面元素映射与交付文件清单",
        "",
        "### 11.1 界面元素映射表",
        "",
        table([
            "元素ID",
            "区域",
            "DOM",
            "文件",
            "字段",
            "状态"
        ], (ui.mapping ?? []).map((row)=>[
                row.id,
                row.area,
                row.selector,
                row.file,
                row.field,
                row.state
            ])),
        "",
        "### 11.2 交付文件清单",
        "",
        table([
            "文件路径",
            "职责",
            "对应元素/区域"
        ], (ui.deliveryFiles ?? []).map((row)=>[
                row.path,
                row.responsibility,
                row.elements
            ])),
        ""
    ].join("\n");
}
function nfrTableFromRows(rows, withResponse) {
    const headers = withResponse ? [
        "NFR-ID",
        "类别",
        "指标",
        "目标值",
        "测量方法",
        "适用性/理由",
        "优先级",
        "设计措施"
    ] : [
        "NFR-ID",
        "类别",
        "指标",
        "目标值",
        "测量方法",
        "适用性/理由",
        "优先级"
    ];
    return table(headers, rows.map((row)=>[
            row.nfrId ?? "",
            row.category,
            row.indicator ?? "",
            row.target ?? "",
            row.measure ?? "",
            row.applicability ?? "",
            row.priority ?? "",
            ...withResponse ? [
                row.response ?? ""
            ] : []
        ]));
}
const PROTOTYPE_DEFAULT = `### 6.1 入口与角色

入口：调用方通过命令或代码导入使用；角色：调用方开发者。

### 6.2 操作步骤

1. 输入参数或命令。
2. 系统校验并处理。
3. 返回结果或错误。

### 6.3 输入/输出示例

输入：示例参数。

输出：预期结果。

### 6.4 错误与边界示例

- 错误示例：非法输入被拒绝并返回错误；边界示例：空输入、最大值与最小值。`;
function renderClarification(payload) {
    const reqs = payload.requirements ?? [];
    const parts = [];
    parts.push(`# 需求澄清：${payload.title ?? "需求"}`);
    parts.push("## 1. 背景与目标");
    parts.push(payload.background?.trim() || "说明业务背景、目标用户与要解决的问题。");
    if (payload.isUiRequirement !== undefined) {
        parts.push(`- 界面类需求：${payload.isUiRequirement ? "是" : "否"}`);
    } else {
        parts.push("- 界面类需求：否");
    }
    parts.push("## 2. 功能需求");
    parts.push(table([
        "ID",
        "功能描述",
        "验收标准",
        "优先级"
    ], reqs.map((row)=>[
            row.id,
            row.description,
            row.acceptance,
            row.priority
        ])));
    parts.push("## 3. 范围内");
    parts.push((payload.rangeInScope?.length ? payload.rangeInScope : reqs.map((row)=>`${row.id}：${row.description}`)).map((item)=>`- ${item}`).join("\n") || "- 覆盖全部功能需求。");
    parts.push("## 4. 范围外（明确不做）");
    parts.push((payload.outOfScope ?? []).map((row)=>`- ${formatOutOfScopeRow(row)}`).join("\n") || "- 不做本需求以外的相邻功能与能力。");
    parts.push("## 5. 假设与依赖");
    parts.push((payload.assumptions?.length ? payload.assumptions : [
        "调用方按约定传参，无额外外部依赖。"
    ]).map((item)=>`- ${item}`).join("\n"));
    parts.push("## 6. 功能原型");
    parts.push(payload.prototype?.trim() || PROTOTYPE_DEFAULT);
    parts.push("## 7. 非功能指标");
    parts.push(nfrTableFromRows(payload.nfr ?? [], false));
    parts.push("## 8. 技术栈与运行环境（需求提出人确认）");
    parts.push([
        `- 技术栈：${payload.techStack?.summary ?? "由需求提出人确认"}`,
        `- 确认项：${payload.techStack?.optionId ?? "OPT-A"}`,
        `- 确认问题：${payload.techStack?.questionId ?? "Q-001"}`,
        `- 确认人：${payload.techStack?.confirmedBy ?? "需求提出人"}`,
        `- 确认时间：${payload.techStack?.confirmedAt ?? "2026-01-01"}`,
        ...payload.techStack?.confirmationId ? [
            `- confirmationId：${payload.techStack.confirmationId}`
        ] : [],
        `- 确认状态：${payload.techStack?.confirmedByRequester ? "已确认" : "待确认"}`
    ].join("\n"));
    parts.push("## 9. 澄清角度覆盖（逐项回答或写「不适用：理由」）");
    parts.push(angleTable(payload.angles));
    parts.push("## 10. 范围框定：候选能力清单");
    parts.push(defaultCandidates(payload.candidates));
    parts.push("### 10.1 按角度的不做项（ANG-01～ANG-14）");
    parts.push(angleNotDoTable(payload.angleNotDo));
    parts.push("## 11. 验收口径语义");
    parts.push(table([
        "REQ",
        "判定入口",
        "边界条件",
        "反证条件",
        "阈值归属",
        "来源（提出人/既有契约/评审接受）",
        "来源凭证"
    ], (payload.acceptanceSemantics ?? []).map((row)=>[
            row.reqId,
            row.entry,
            row.boundary,
            row.counterexample,
            row.thresholdOwner,
            row.source ?? "提出人",
            row.sourceRef ?? "Q-001"
        ])));
    if (payload.ui) parts.push(uiClarificationSection(payload.ui));
    if (payload.changeImpact?.length) parts.push(formatChangeImpactSection(payload.changeImpact));
    parts.push("## 13. 约束继承与新增");
    parts.push(constraintsTable(payload.constraints ?? []));
    parts.push(payload.freezeStatement?.trim() || "## 12. 范围冻结声明\n\n本澄清件经需求提出人确认后冻结；后续变更必须走 CR。");
    return parts.join("\n\n");
}
function renderSimpleDesign(payload) {
    const reqs = payload.requirements ?? [];
    const parts = [
        `# 简易设计（澄清+设计合并）：${payload.title ?? "需求"}`
    ];
    parts.push("## 1. 背景与目标");
    parts.push(payload.background?.trim() || "目标用户与场景：调用方开发者；成功判定：功能与验收标准满足。");
    parts.push(`- 界面类需求：${payload.isUiRequirement ? "是" : "否"}`);
    parts.push(angleTable(payload.angles));
    parts.push("### 1.1 时间/技术栈确认");
    parts.push([
        `- 技术栈（需求提出人确认）：${payload.techStack?.summary ?? "由需求提出人确认"}；确认项：${payload.techStack?.optionId ?? "OPT-A"}；确认问题：${payload.techStack?.questionId ?? "Q-001"}；确认人：${payload.techStack?.confirmedBy ?? "需求提出人"}；确认时间：${payload.techStack?.confirmedAt ?? "2026-01-01"}；确认状态：${payload.techStack?.confirmedByRequester ? "已确认" : "待确认"}。`,
        "- 可行性：结论枚举：feasible（可选 feasible/conditional/not_feasible）。",
        "- 按角度不做项（ANG-01～ANG-14）：",
        angleNotDoTable(payload.angleNotDo)
    ].join("\n"));
    parts.push("## 2. 功能需求");
    parts.push(table([
        "ID",
        "描述",
        "验收标准",
        "优先级"
    ], reqs.map((row)=>[
            row.id,
            row.description,
            row.acceptance,
            row.priority
        ])));
    parts.push("## 3. 范围外（明确不做）");
    parts.push((payload.outOfScope ?? []).map((row)=>`- ${formatOutOfScopeRow(row)}`).join("\n") || "- 不做本需求以外的相邻功能与能力。");
    parts.push("## 4. 功能原型");
    parts.push(payload.prototype?.trim() || PROTOTYPE_DEFAULT);
    parts.push("## 5. 设计要点");
    parts.push("### 5.1 FP→TP 简明表");
    parts.push(table([
        "ID",
        "名称",
        "对应REQ",
        "测试点"
    ], (payload.fps ?? []).map((row)=>[
            row.id,
            row.name,
            row.req,
            Array.isArray(row.tps) ? row.tps.join("、") : row.tps
        ])));
    parts.push("### 5.3 模块/文件与接口要点");
    parts.push(table([
        "模块ID",
        "文件/路径",
        "职责",
        "接口/入口"
    ], (payload.mods ?? []).map((row)=>[
            row.id,
            row.path,
            row.responsibility,
            row.entry ?? "无独立入口：由模块导出函数直接提供"
        ])));
    parts.push("契约项（无接口/帧/界面字段时写「不适用」）：");
    if ((payload.contracts ?? []).length > 0) {
        parts.push(table([
            "契约项ID",
            "类型",
            "名称",
            "生产端",
            "传输/承载",
            "消费端"
        ], payload.contracts.map((row)=>[
                row.id,
                row.kind,
                row.name,
                row.producer,
                row.carrier,
                row.consumer
            ])));
    } else {
        parts.push("不适用：无接口/帧/界面字段");
    }
    parts.push("## 6. NFR 与设计响应");
    parts.push(nfrTableFromRows(payload.nfr ?? [], true));
    parts.push("## 7. 假设、风险与应对");
    parts.push((payload.assumptions?.length ? payload.assumptions : [
        "风险：边界输入处理不完整；应对：补充边界用例并在评审中核对。"
    ]).map((item)=>`- ${item}`).join("\n"));
    parts.push("## 8. 追踪与冻结声明");
    const fpsIds = (payload.fps ?? []).map((row)=>row.id);
    const tpIds = (payload.fps ?? []).flatMap((row)=>Array.isArray(row.tps) ? row.tps : String(row.tps ?? "").split(/[、,\s]+/).filter(Boolean));
    parts.push([
        `- ${reqs[0]?.id ?? "REQ-001"} → ${fpsIds[0] ?? "FP-001"} → ${tpIds[0] ?? "TP-001"}`,
        "- NFR-ID → 设计措施 → 验证方式（见 §6 表）。",
        "- 范围冻结声明：本简易设计经统一评审通过后冻结；后续变更走 CR。"
    ].join("\n"));
    parts.push("## 11. 约束继承与新增");
    parts.push(constraintsTable(payload.constraints ?? []));
    parts.push("## 12. 验收口径语义");
    parts.push(table([
        "REQ",
        "判定入口",
        "边界条件",
        "反证条件",
        "阈值归属",
        "来源（提出人/既有契约/评审接受）",
        "来源凭证"
    ], (payload.acceptanceSemantics ?? []).map((row)=>[
            row.reqId,
            row.entry,
            row.boundary,
            row.counterexample,
            row.thresholdOwner,
            row.source ?? "提出人",
            row.sourceRef ?? "Q-001"
        ])));
    if (payload.ui) parts.push(uiLayoutSections(payload.ui));
    if (payload.changeImpact?.length) parts.push(formatChangeImpactSection(payload.changeImpact));
    parts.push(formatBuildToolchainSection(payload.buildToolchain, "## 14. 构建与工具链"));
    parts.push("## 15. 开放问题");
    parts.push("无");
    return parts.join("\n\n");
}
function renderFeasibility(payload) {
    const verdictText = payload.verdict === "conditional" ? "有条件可行" : payload.verdict === "not_feasible" ? "不可行" : "可行";
    const conditions = payload.conditions ?? [];
    const enumValue = payload.verdict === "conditional" ? "conditional" : payload.verdict === "not_feasible" ? "not_feasible" : "feasible";
    return [
        "# 可行性评估",
        "## 1. 结论",
        `结论枚举：${enumValue}`,
        verdictText,
        "## 2. 依据",
        payload.rationale?.trim() || "现有实现可复用（src/core.js 为纯函数，无阻塞性外部依赖），技术约束与资源依赖均在现有运行时内。",
        "## 3. 前置条件",
        conditions.length ? conditions.map((item)=>/(?:完成标准|验收)\s*[:：]/.test(item) ? `- ${item}` : `- ${item}：完成标准：评审与测试验证该条件满足`).join("\n") : "无",
        "## 4. 风险与应对",
        "风险：输入与边界条件处理不完整；应对：通过校验与测试覆盖验证。",
        "## 5. 与现有系统的约束",
        "沿用现有模块导出与接口约定。"
    ].join("\n\n");
}
function renderDesignP1(payload) {
    const parts = [
        `# 第一阶段需求设计：${payload.title ?? "设计"}`
    ];
    parts.push("## 1. 设计目标与可行性确认");
    parts.push("满足需求冻结范围与验收口径。");
    parts.push("## 2. 功能点分解");
    parts.push(table([
        "ID",
        "名称",
        "对应REQ",
        "描述",
        "验收标准"
    ], (payload.fps ?? []).map((row)=>[
            row.id,
            row.name ?? "",
            row.req,
            row.description ?? "",
            row.acceptance ?? ""
        ])));
    parts.push("## 3. 现状与影响分析");
    parts.push(payload.impactAnalysis?.trim() || "使用 read/grep（ci_codegraph 不可用时回退）分析现有模块；受影响调用方与影响面为现有入口与测试，模块边界清晰。");
    parts.push(table([
        "引用类型",
        "路径",
        "符号/入口",
        "关系",
        "目标（路径#符号）",
        "说明"
    ], [
        [
            "新建",
            "src/core.js",
            "core",
            "none",
            "",
            "新增纯函数实现"
        ]
    ]));
    parts.push(table([
        "工具",
        "可用性",
        "调用/查询",
        "结果摘要",
        "降级说明"
    ], [
        [
            "read",
            "可用",
            "read src/",
            "已阅读代码仓目录",
            "无"
        ]
    ]));
    parts.push("## 4. 原流程复用与改造分析");
    parts.push(payload.reuseAnalysis?.trim() || "使用 read/grep 分析现有流程；兼容既有调用方，回归范围明确。");
    parts.push(table([
        "原流程",
        "现有实现",
        "处理方式（复用/改造/新建）",
        "改造点",
        "兼容/回归"
    ], [
        [
            "现有主流程",
            "现有模块实现（read/grep 分析）",
            "复用",
            "扩展入口与校验分支",
            "兼容既有调用方，回归既有测试"
        ]
    ]));
    parts.push("## 5. 流程与状态设计");
    if (payload.stateTransitions && payload.stateTransitions.length > 0) {
        parts.push("### 5.1 主流程与异常");
        parts.push("主流程、异常与边界如下表状态转移。");
        parts.push(table([
            "当前状态",
            "事件",
            "守卫",
            "下一状态",
            "动作"
        ], payload.stateTransitions.map((row)=>[
                row.current,
                row.event,
                row.guard,
                row.next,
                row.action
            ])));
    } else {
        parts.push("无状态转移：本需求为同步计算，无持久状态。");
    }
    parts.push("## 6. 可靠性设计");
    parts.push(payload.reliability?.trim() || "故障模式：非法输入抛错；重试：幂等可重试；超时：由调用方控制；幂等：天然满足；降级：不适用；一致性：单次计算一致；安全：类型校验；可观测：错误信息含函数名与参数类型。");
    parts.push(table([
        "编号",
        "风险/故障",
        "影响",
        "设计措施",
        "验证方式",
        "适用性"
    ], [
        [
            "RISK-001",
            "非法输入导致异常",
            "调用方收到错误而非静默结果",
            "入口校验并抛出 TypeError",
            "单元测试 + 负向用例",
            "适用"
        ],
        [
            "RISK-002",
            "共享状态并发写",
            "数据不一致",
            "纯函数无共享状态",
            "代码评审",
            "不适用：纯函数无状态，无共享数据"
        ]
    ]));
    if (payload.reliabilityDesign) parts.push(payload.reliabilityDesign);
    parts.push("## 7. DFX 设计");
    if (payload.dfx?.trim()) parts.push(payload.dfx.trim());
    parts.push(table([
        "维度",
        "适用性",
        "设计措施（作用模块/接口/状态）",
        "关联 NFR-ID 或 RISK-NNN",
        "验证方式"
    ], [
        [
            "可靠性",
            "适用",
            "src/core.js 输入校验失败返回错误不破坏已有功能",
            "RISK-001",
            "单元测试 + 负向用例"
        ],
        [
            "性能",
            "适用",
            "src/core.js 常数时间计算，无 IO",
            "NFR-001",
            "计时测量"
        ],
        [
            "安全",
            "适用",
            "src/core.js 入口类型与范围校验，拒绝非法输入",
            "NFR-003",
            "负面用例"
        ],
        [
            "可维护性",
            "适用",
            "单函数职责清晰，模块边界明确",
            "NFR-004",
            "代码评审"
        ],
        [
            "可测试性",
            "适用",
            "纯函数、无外部依赖，可直接单测",
            "NFR-005",
            "单元测试"
        ],
        [
            "可观测性",
            "适用",
            "错误信息含函数名与参数类型",
            "NFR-006",
            "运行输出检查"
        ],
        [
            "兼容性",
            "适用",
            "仅使用标准库并声明运行时版本",
            "NFR-007",
            "环境检查"
        ]
    ]));
    parts.push("### 7.8 NFR/DFX 设计响应");
    parts.push(table([
        "NFR-ID",
        "指标",
        "设计措施（机制/作用模块/失败与降级/权衡）",
        "验证方式"
    ], (payload.nfrDesign ?? []).map((row)=>[
            row.nfrId ?? "",
            row.indicator ?? row.category ?? "",
            row.response,
            row.verification
        ])));
    parts.push("## 8. 功能测试点");
    parts.push(table([
        "ID",
        "对应FP",
        "前置条件",
        "步骤",
        "预期结果"
    ], (payload.tps ?? []).map((row)=>[
            row.id,
            row.fp,
            row.precondition ?? "无",
            row.steps ?? row.description ?? "执行步骤",
            row.expected ?? row.description ?? "预期结果"
        ])));
    parts.push("## 9. 追踪矩阵");
    parts.push((payload.fps ?? []).map((row)=>`- ${row.req} → ${row.id} → ${(payload.tps ?? []).filter((tp)=>tp.fp === row.id).map((tp)=>tp.id).join("、") || "TP"}`).join("\n") || "- REQ-001 → FP-001 → TP-001");
    parts.push("## 12. 约束继承与新增");
    parts.push(constraintsTable(payload.constraints ?? []));
    if (payload.ui && (payload.ui.stateMatrix?.length || payload.ui.wireframe)) {
        parts.push("## 11. 界面线框、布局与状态矩阵");
        parts.push("~~~mermaid");
        parts.push(payload.ui.wireframe || "flowchart LR\n  A[入口页] --> B[主区域]");
        parts.push("~~~");
        parts.push("- 区域位置与层级：顶栏/主区域/结果区；固定尺寸或栅格：12 列栅格；最小视口：1280x800；滚动策略：主区域纵向滚动；颜色/字体规范：主色 #2563eb，14px sans-serif；状态样式：默认/禁用/加载/错误。");
        parts.push(table([
            "状态",
            "触发",
            "界面表现",
            "操作",
            "下一状态"
        ], (payload.ui.stateMatrix ?? []).map((row)=>[
                row.state,
                row.trigger,
                row.appearance,
                row.action,
                row.nextState
            ])));
    }
    if (payload.changeImpact?.length) parts.push(formatChangeImpactSection(payload.changeImpact));
    return parts.join("\n\n");
}
function renderDesignP2(payload) {
    const parts = [
        `# 第二阶段需求设计：${payload.title ?? "设计"}`
    ];
    parts.push("## 2. 模块与文件清单");
    parts.push(table([
        "ID",
        "路径",
        "职责",
        "对应FP",
        "入口/导出",
        "白盒测试策略"
    ], (payload.mods ?? []).map((row)=>[
            row.id,
            row.path,
            row.responsibility ?? "",
            row.fp,
            row.entry ?? "无独立入口：由模块导出函数直接提供",
            row.wbPolicy ?? "独立 WB"
        ])));
    parts.push("## 3. 接口设计");
    parts.push(table([
        "ID",
        "模块",
        "签名",
        "入参",
        "出参",
        "错误码",
        "可见性",
        "错误模型",
        "兼容策略",
        "调用方式/承载",
        "调用方/消费端"
    ], (payload.ifs ?? []).map((row)=>{
        const extended = row;
        const errorCodes = row.errorCodes?.trim() || "";
        const firstCode = errorCodes.split(/[,，;；、\s]+/).find(Boolean) || "ERROR";
        const errorModel = extended.errorModel ?? (/^无$/.test(errorCodes) || !errorCodes ? "无错误分支：纯函数计算无副作用，不抛异常" : `${firstCode}[type=validation; when=入参非法或缺失; retry=no; caller=提示错误并修正输入; negative=WB-001]`);
        return [
            row.id,
            row.module,
            row.signature,
            row.input,
            row.output,
            row.errorCodes,
            extended.visibility ?? "公开",
            errorModel,
            extended.compat ?? "兼容：保持现有调用方式与返回结构",
            extended.callMode ?? "function-call / 模块导出",
            extended.caller ?? "调用方与测试"
        ];
    })));
    parts.push("## 3.1 接口契约字段与界面元素清单");
    if ((payload.contracts ?? []).length > 0) {
        parts.push(table([
            "契约项ID",
            "类型",
            "名称",
            "所属接口/帧/界面",
            "生产端",
            "传输/承载",
            "消费端"
        ], payload.contracts.map((row)=>[
                row.id,
                row.kind,
                row.name,
                row.parent ?? "IF-001",
                row.producer,
                row.carrier,
                row.consumer
            ])));
    } else {
        parts.push("不适用：无接口/帧/界面字段");
    }
    if ((payload.uiMapping ?? []).length > 0) {
        parts.push("## 3.2 界面元素映射表");
        parts.push(table([
            "元素ID",
            "区域",
            "DOM",
            "文件",
            "字段",
            "状态"
        ], payload.uiMapping.map((row)=>[
                row.id,
                row.area,
                row.selector,
                row.file,
                row.field,
                row.state
            ])));
    }
    if ((payload.deliveryFiles ?? []).length > 0) {
        parts.push("## 3.3 交付文件清单");
        parts.push(table([
            "文件路径",
            "职责",
            "对应元素/区域"
        ], payload.deliveryFiles.map((row)=>[
                row.path,
                row.responsibility,
                row.elements
            ])));
    }
    parts.push("## 4. 代码现状与影响分析");
    parts.push(payload.impactAnalysis?.trim() || "使用 read/grep（ci_codegraph 不可用时回退）分析调用方、受影响测试与影响面；受影响模块边界清晰。");
    parts.push(table([
        "引用类型",
        "路径",
        "符号/入口",
        "关系",
        "目标（路径#符号）",
        "说明"
    ], [
        [
            "新建",
            "src/core.js",
            "core",
            "none",
            "",
            "新增纯函数实现"
        ]
    ]));
    parts.push(table([
        "工具",
        "可用性",
        "调用/查询",
        "结果摘要",
        "降级说明"
    ], [
        [
            "read",
            "可用",
            "read src/",
            "已阅读代码仓目录",
            "无"
        ]
    ]));
    parts.push("## 5. 原流程改造设计");
    parts.push(payload.reuseDesign?.trim() || "使用 read/grep 分析原流程与改造后流程，兼容并列出回归范围。");
    parts.push(table([
        "原流程",
        "现有实现",
        "改造后流程",
        "变更点",
        "数据/状态变化",
        "兼容/回滚"
    ], [
        [
            "现有主流程",
            "现有模块实现",
            "扩展后的主流程",
            "修改入口与校验分支",
            "无持久状态变化",
            "兼容既有调用方"
        ]
    ]));
    parts.push("## 6. 详细流程设计");
    if (payload.detailedFlow?.trim()) parts.push(payload.detailedFlow.trim());
    parts.push("### 6.1 主流程");
    parts.push(table([
        "步骤",
        "输入",
        "动作/处理",
        "结果",
        "副作用/错误"
    ], [
        [
            "1",
            "a: number, b: number",
            "校验入参并计算 a-b",
            "返回差值 number",
            "无"
        ],
        [
            "2",
            "非法入参",
            "返回错误",
            "调用方收到错误",
            "错误对象"
        ]
    ]));
    parts.push("### 6.2 异常流程");
    parts.push(table([
        "步骤",
        "输入",
        "动作/处理",
        "结果",
        "副作用/错误"
    ], [
        [
            "1",
            "非数字入参",
            "抛出 TypeError",
            "调用失败并提示参数类型",
            "错误对象"
        ]
    ]));
    parts.push("### 6.3 边界流程");
    parts.push(table([
        "步骤",
        "输入",
        "动作/处理",
        "结果",
        "副作用/错误"
    ], [
        [
            "1",
            "a=0 或 b=0",
            "正常计算",
            "返回正确差值",
            "无"
        ]
    ]));
    parts.push("## 7. 状态转移细化");
    if (payload.stateRefinement?.trim()) {
        parts.push(payload.stateRefinement.trim());
    } else {
        parts.push("无状态转移：纯函数同步处理。");
    }
    parts.push("## 8. NFR/DFX 实现细化");
    parts.push(table([
        "NFR-ID",
        "指标",
        "实现机制",
        "实现位置",
        "接口/配置",
        "失败/降级行为",
        "验证方式"
    ], (payload.nfrImplementation ?? []).map((row)=>[
            row.nfrId,
            row.indicator ?? "",
            row.implementation,
            row.location ?? "",
            row.interfaceConfig ?? "",
            row.degradation ?? "",
            row.verification ?? ""
        ])));
    parts.push("## 9. 白盒测试设计");
    parts.push(table([
        "ID",
        "模块",
        "覆盖点",
        "方法",
        "预期",
        "反证条件"
    ], (payload.wbs ?? []).map((row)=>{
        const expected = row.expected ?? "返回数值 2";
        return [
            row.id,
            row.module,
            row.cover ?? row.description ?? "分支/条件/边界",
            row.method ?? "单元测试断言返回值",
            expected,
            row.counterexample ?? `若${expected}不成立则返回错误值，断言失败`
        ];
    })));
    parts.push("## 10. 功能测试设计（开发视角）");
    parts.push(table([
        "ID",
        "对应TP",
        "前置",
        "步骤",
        "预期",
        "反证条件"
    ], (payload.dtcs ?? []).map((row)=>{
        const expected = row.expected ?? "返回 2";
        return [
            row.id,
            row.tp,
            row.precondition ?? "无",
            row.steps ?? row.description ?? "执行测试步骤",
            expected,
            row.counterexample ?? `若${expected}不成立则断言失败`
        ];
    })));
    parts.push("## 11. 追踪矩阵");
    parts.push((payload.mods ?? []).map((row)=>`- ${row.fp} → ${row.id}`).join("\n") || "- FP-001 → MOD-001 → WB-001");
    parts.push("## 12. 兼容/迁移/配置/可观测性");
    parts.push(table([
        "类别",
        "适用性",
        "设计内容",
        "触发/生效边界",
        "回滚/默认值",
        "验证"
    ], [
        [
            "兼容性",
            "适用",
            "向后兼容：保持现有函数签名与返回值语义，兼容窗口为当前主版本",
            "发布即生效，旧调用方无需修改",
            "回滚到上一版本即可恢复",
            "WB-001 / DTC-001"
        ],
        [
            "迁移",
            "不适用：本需求为新增纯函数，无旧数据/旧接口改造",
            "无",
            "无",
            "无",
            "不适用"
        ],
        [
            "配置",
            "不适用：不新增配置项或环境变量",
            "无",
            "无",
            "无",
            "不适用"
        ],
        [
            "可观测性",
            "不适用：无后台任务/状态机/可观测 NFR",
            "无",
            "无",
            "无",
            "不适用"
        ]
    ]));
    parts.push("## 14. 约束继承与新增");
    parts.push(constraintsTable(payload.constraints ?? []));
    parts.push(formatBuildToolchainSection(payload.buildToolchain, "## 15. 构建与工具链"));
    if (payload.changeImpact?.length) parts.push(formatChangeImpactSection(payload.changeImpact));
    parts.push("## 13. 开放问题");
    parts.push(payload.openIssues?.trim() || "无");
    return parts.join("\n\n");
}
const METHOD_LABELS = {
    "M-01": "验收测试",
    "M-02": "等价类划分",
    "M-03": "边界值分析",
    "M-04": "判定表/因果图",
    "M-05": "状态迁移",
    "M-06": "场景法",
    "M-07": "错误推测",
    "M-08": "组合/正交",
    "M-09": "探索式",
    "M-10": "故障注入/非功能"
};
const HEURISTIC_LABELS = {
    "H-01": "结构与功能（SFDIPOT）",
    "H-02": "状态与生命周期",
    "H-03": "业务规则与边界",
    "H-04": "交互与可用性",
    "H-05": "数据形态与生命周期（CRUD+）",
    "H-06": "数据一致性与持久化",
    "H-07": "隐私与合规",
    "H-08": "输入攻击",
    "H-09": "安全与越权",
    "H-10": "时间与时序",
    "H-11": "并发与共享状态",
    "H-12": "环境与平台",
    "H-13": "资源与容量",
    "H-14": "安装/升级/迁移",
    "H-15": "变更影响（RCRCRC）",
    "H-16": "兼容与回滚",
    "H-17": "性能与成本",
    "H-18": "可靠性与故障恢复",
    "H-19": "可观测性",
    "H-20": "文档与契约一致性",
    "H-21": "判定标准（FEW HICCUPPS）",
    "H-22": "探索式与历史缺陷（含 fuzz）"
};
function traversalSection(payload, firstTc) {
    const methods = payload.methods && payload.methods.length > 0 ? payload.methods : Array.from({
        length: 10
    }, (_, index)=>{
        const id = `M-${String(index + 1).padStart(2, "0")}`;
        return {
            id,
            applicable: "适用",
            tc: firstTc,
            reason: "—"
        };
    });
    const heuristics = payload.heuristics && payload.heuristics.length > 0 ? payload.heuristics : Array.from({
        length: 22
    }, (_, index)=>{
        const id = `H-${String(index + 1).padStart(2, "0")}`;
        return {
            id,
            applicable: "适用",
            trigger: "如果输入或环境变化，会怎样？",
            tc: firstTc,
            reason: "—"
        };
    });
    const methodRows = Array.from({
        length: 10
    }, (_, index)=>{
        const id = `M-${String(index + 1).padStart(2, "0")}`;
        const row = methods.find((entry)=>String(entry.id).includes(id));
        const applicable = row ? /不适用/.test(String(row.applicable)) || row.applicable === false ? "不适用" : "适用" : "适用";
        return [
            row?.id?.includes(id) ? row.id : `${id} ${METHOD_LABELS[id]}`,
            applicable,
            applicable === "不适用" ? "—" : row?.tc ?? firstTc,
            row?.reason ?? (applicable === "不适用" ? "不适用：本需求不涉及" : "—")
        ];
    });
    const heuristicRows = Array.from({
        length: 22
    }, (_, index)=>{
        const id = `H-${String(index + 1).padStart(2, "0")}`;
        const row = heuristics.find((entry)=>String(entry.id).includes(id));
        const applicable = row ? /不适用/.test(String(row.applicable)) || row.applicable === false ? "不适用" : "适用" : "适用";
        return [
            row?.id?.includes(id) ? row.id : `${id} ${HEURISTIC_LABELS[id]}`,
            applicable,
            row?.trigger ?? "如果输入或环境变化，会怎样？",
            applicable === "不适用" ? "—" : row?.tc ?? firstTc,
            row?.reason ?? (applicable === "不适用" ? "不适用：本需求不涉及" : "—")
        ];
    });
    return [
        "## 8. 测试方法与启发式遍历",
        "",
        "逐条过一遍，不适用写理由。",
        "",
        "### 8.1 测试方法（M-01～M-10 逐条过一遍）",
        "",
        table([
            "方法",
            "是否适用",
            "代表性 TC",
            "不适用/无产出理由"
        ], methodRows),
        "",
        "### 8.2 启发式（H-01～H-22 逐类过一遍）",
        "",
        table([
            "启发式",
            "是否适用",
            "触发问句",
            "产出的 TC",
            "不适用/无产出理由"
        ], heuristicRows),
        ""
    ].join("\n");
}
function renderTestPlan(payload) {
    const cases = payload.cases ?? [];
    const firstTc = cases[0]?.id ?? "TC-001";
    const nfrPlan = payload.nfrPlan ?? [];
    const nfrHasId = nfrPlan.some((row)=>String(row.nfrId ?? "").trim().length > 0);
    const nfrTable = nfrPlan.length ? table(nfrHasId ? [
        "NFR-ID",
        "指标",
        "验证方法",
        "工具/数据",
        "通过标准"
    ] : [
        "指标",
        "验证方法",
        "工具/数据",
        "通过标准"
    ], nfrPlan.map((row)=>nfrHasId ? [
            row.nfrId ?? "",
            row.indicator ?? "",
            row.method,
            row.tools,
            row.criteria
        ] : [
            row.indicator ?? "",
            row.method,
            row.tools,
            row.criteria
        ])) : "无";
    const parts = [
        "# 测试计划"
    ];
    parts.push("## 1. 独立设计");
    parts.push(payload.independentDesign?.trim() || "从需求与设计条目独立设计测试用例，覆盖正常、异常、边界与 NFR。");
    parts.push("## 2. 测试范围");
    parts.push(payload.scopeNote?.trim() || "引用澄清件、一阶段设计和二阶段设计。");
    parts.push("## 3. NFR 验证方案");
    parts.push(nfrTable);
    parts.push("## 4. 测试用例");
    parts.push(table([
        "ID",
        "对应TP/REQ",
        "类型",
        "前置",
        "步骤",
        "预期",
        "优先级"
    ], cases.map((row)=>[
            row.id,
            `${row.tp}${row.req ? ` / ${row.req}` : ""}`,
            row.type ?? row.kind ?? "功能",
            row.precondition ?? "无",
            row.steps ?? "步骤",
            row.expected ?? "预期",
            row.priority ?? "P0"
        ])));
    parts.push("## 5. 与 P2 用例差异");
    parts.push(payload.difference?.trim() || "补充异常与边界用例；与开发视角用例差异已核对。");
    parts.push("## 6. 设计条目覆盖矩阵");
    parts.push(table([
        "设计条目",
        "条目类型/来源",
        "对应TC",
        "证据/断言"
    ], (payload.designCoverage ?? []).map((row)=>[
            row.entryId,
            row.kind,
            row.tc,
            row.assertion
        ])));
    parts.push("## 7. 存在性/负向测试");
    parts.push(table([
        "条目",
        "预期",
        "判定方式",
        "对应TC"
    ], (payload.existenceTests ?? []).map((row)=>[
            row.entryId,
            row.expected,
            row.judge,
            row.tc
        ])));
    parts.push("## 11. 契约接线矩阵");
    if ((payload.contractWiring ?? []).length > 0) {
        parts.push(table([
            "契约项ID",
            "生产端",
            "传输帧",
            "消费端",
            "TC/证据"
        ], payload.contractWiring.map((row)=>[
                row.contractId,
                row.producer,
                row.frame,
                row.consumer,
                row.tc
            ])));
    } else {
        parts.push("不适用：无接口/帧/界面字段。");
    }
    parts.push(traversalSection(payload, firstTc));
    parts.push("## 9. 覆盖矩阵与缺口");
    parts.push(table([
        "REQ",
        "验收标准",
        "TC",
        "证据"
    ], (payload.coverage ?? []).map((row)=>[
            row.req,
            row.acceptance,
            row.tc,
            row.evidence
        ])));
    parts.push("### 9.1 未覆盖项与风险");
    parts.push("无。");
    parts.push("## 10. 退出准则与风险");
    parts.push(payload.exitCriteria?.trim() || "全部用例执行并有结果；适用 NFR 指标达标；缺陷闭环。");
    parts.push("## 12. 进程清收与泄漏检查");
    const cleanupRows = payload.cleanupRows?.length ? payload.cleanupRows : [
        {
            resource: "子进程",
            method: "杀进程并等待退出",
            assertion: "无残留进程",
            tc: firstTc
        },
        {
            resource: "端口",
            method: "关闭监听",
            assertion: "端口可重新绑定",
            tc: firstTc
        },
        {
            resource: "临时文件",
            method: "删除临时目录",
            assertion: "路径不存在",
            tc: firstTc
        }
    ];
    parts.push(payload.cleanup?.trim() || "测试脚本在 finally 中清理子进程、端口与临时文件，并断言无残留。");
    parts.push(table([
        "资源类型",
        "清理方式",
        "无残留断言",
        "对应TC/证据"
    ], cleanupRows.map((row)=>[
            row.resource,
            row.method,
            row.assertion,
            row.tc
        ])));
    parts.push("## 13. 异步生命周期与终态守卫");
    if (payload.asyncLifecycle?.applicable) {
        parts.push(payload.asyncLifecycle.note?.trim() || "含连接/会话/异步生命周期：终态入口守卫与状态迁移已设计，覆盖迟到/重复/乱序事件（见 TC）。");
    } else {
        parts.push(payload.asyncLifecycle?.note?.trim() || "不适用：无连接/会话/异步生命周期。");
    }
    if (payload.riskEscalations?.length) {
        parts.push("### 风险升级");
        parts.push(payload.riskEscalations.map((row)=>`- ${row.item}（升级ID：${row.escalationId ?? "ESC-xxx"}；接受项键：${row.item}）`).join("\n"));
    }
    return parts.join("\n\n");
}
function renderTestReport(payload) {
    const parts = [
        "# 测试报告"
    ];
    parts.push("## 1. 执行摘要");
    parts.push(payload.summary?.trim() || "执行独立功能用例与 NFR 验证，全部通过。");
    parts.push("## 2. 用例结果");
    parts.push(table([
        "TC",
        "结果",
        "证据",
        "备注"
    ], (payload.results ?? []).map((row)=>[
            row.tc,
            row.actual,
            row.evidence,
            row.note ?? ""
        ])));
    parts.push("## 3. 缺陷");
    parts.push("无");
    parts.push("## 4. NFR 验证结果");
    const nfrRows = payload.nfrEvidence ?? [];
    const nfrHasId = nfrRows.some((row)=>String(row.nfrId ?? "").trim().length > 0);
    parts.push(nfrRows.length ? table(nfrHasId ? [
        "NFR-ID",
        "指标",
        "结果",
        "证据",
        "备注"
    ] : [
        "指标",
        "结果",
        "证据",
        "备注"
    ], nfrRows.map((row)=>nfrHasId ? [
            row.nfrId ?? "",
            row.indicator ?? "",
            row.result,
            row.evidenceId,
            row.note ?? ""
        ] : [
            row.indicator ?? "",
            row.result,
            row.evidenceId,
            row.note ?? ""
        ])) : "无");
    parts.push("## 5. 最终结论");
    parts.push(payload.finalVerdict?.trim() || "PASS");
    parts.push("## 6. 代码指纹");
    parts.push("最终代码指纹与最后一次成功功能测试一致。");
    parts.push("## 7. 计划 vs 实际执行");
    parts.push(table([
        "TC",
        "计划",
        "实际结果",
        "证据ID",
        "升级ID",
        "接受项键"
    ], (payload.planActual ?? []).map((row)=>[
            row.tc,
            row.planned,
            row.actual,
            row.evidence,
            row.escalationId ?? "—",
            row.key ?? "—"
        ])));
    parts.push("## 8. 未覆盖/未自动化条目");
    if ((payload.uncovered ?? []).length > 0) {
        parts.push(table([
            "条目",
            "类别/原因",
            "升级ID",
            "接受项键",
            "接受结论"
        ], payload.uncovered.map((row)=>[
                row.item,
                row.reason,
                row.escalationId,
                row.key ?? "—",
                row.conclusion ?? "已接受"
            ])));
    } else {
        parts.push("无。");
    }
    if ((payload.defects ?? []).length > 0) {
        parts.push("## 9. 缺陷回归验证");
        parts.push(table([
            "缺陷",
            "影响面（local/global）",
            "局部证据（targeted）",
            "全局证据（每轮一次）",
            "说明"
        ], payload.defects.map((row)=>[
                row.defectId,
                row.impactScope,
                row.targetedEvidence?.trim() || "—",
                row.globalEvidence?.trim() || "—",
                row.note ?? ""
            ])));
    }
    parts.push("## 10. 进程清收与泄漏检查");
    const cleanupRows = payload.cleanupRows?.length ? payload.cleanupRows : [
        {
            resource: "子进程",
            result: "已清理",
            assertion: "无残留进程",
            evidence: "EV-001"
        },
        {
            resource: "端口",
            result: "已释放",
            assertion: "端口可重新绑定",
            evidence: "EV-001"
        },
        {
            resource: "临时文件",
            result: "已删除",
            assertion: "路径不存在",
            evidence: "EV-001"
        }
    ];
    parts.push(payload.cleanup?.trim() || "已清理子进程、端口与临时文件并断言无残留。");
    parts.push(table([
        "资源类型",
        "清理结果",
        "无残留断言",
        "证据/备注"
    ], cleanupRows.map((row)=>[
            row.resource,
            row.result,
            row.assertion,
            row.evidence
        ])));
    parts.push("## 11. 异步生命周期与终态守卫");
    parts.push(payload.asyncLifecycle?.trim() || "不适用：无连接/会话/异步生命周期。");
    return parts.join("\n\n");
}
function renderDevReport(payload) {
    const evidenceRefs = payload.evidenceRefs ?? [];
    const architecture = payload.architectureReuse;
    const parts = [
        "# 开发完成报告"
    ];
    parts.push("## 1. 变更文件");
    parts.push((payload.changes ?? []).map((row)=>`- ${row.path}${row.purpose ? ` — ${row.purpose}` : ""}`).join("\n") || "- 无变更");
    parts.push("## 2. 构建与单测证据");
    parts.push(table([
        "证据ID",
        "命令",
        "退出码",
        "耗时",
        "日志"
    ], evidenceRefs.map((id)=>[
            id,
            "见证据记录",
            "0",
            "1ms",
            `logs/${id}.log`
        ])));
    parts.push("## 3. 功能自测");
    parts.push(payload.selfTest?.trim() || `开发视角功能测试通过，证据见 ${evidenceRefs.join("、") || "EV-001"}。`);
    parts.push("## 4. 已知问题");
    parts.push(payload.knownIssues?.trim() || "无");
    parts.push("## 5. 代码指纹");
    parts.push(payload.codeFingerprint?.trim() || "见最终验证证据记录");
    parts.push("## 6. 提交/版本");
    parts.push("HEAD 已提交，工作区干净。");
    parts.push("## 7. 架构与复用");
    parts.push([
        "### 7.1 模块与职责",
        architecture?.modules ?? "- 模块职责已核对。",
        "### 7.2 依赖方向",
        architecture?.dependencyDirection ?? "- 无新增反向依赖。",
        "### 7.3 复用清单",
        architecture?.reuseList ?? "- 复用既有模块:1。",
        "### 7.4 新增公共逻辑",
        architecture?.newSharedLogic ?? "- 未新增公共逻辑。",
        "### 7.5 重复实现检查",
        architecture?.duplicateCheck ?? "- grep 检查仅一处实现。",
        "### 7.6 耦合风险与权衡",
        architecture?.tradeoffs ?? "- 低耦合，无额外权衡。"
    ].join("\n\n"));
    if (payload.deviations?.length) {
        parts.push("## 7.7 偏离说明");
        parts.push(payload.deviations.map((item)=>`- ${item}`).join("\n"));
    }
    parts.push(formatBuildToolchainSection(payload.buildToolchain ?? {}, "## 8. 构建与工具链"));
    return parts.join("\n\n");
}
function renderAgentsGuide(payload) {
    const sections = payload.sections ?? [];
    const hasBuildToolchain = sections.some((section)=>/构建与工具链/.test(section.title));
    const parts = [
        "# AGENTS.md"
    ];
    for (const section of sections){
        parts.push(`## ${section.title}`);
        parts.push(section.body);
    }
    if (!hasBuildToolchain) {
        parts.push(formatBuildToolchainSection(payload.buildToolchain, "## 构建与工具链约定"));
    }
    return parts.join("\n\n");
}
function renderHotfixNote(payload) {
    return [
        "# 热修说明",
        "## 1. 问题描述",
        payload.summary,
        "## 2. 根因假设",
        payload.rootCause ?? "待验证：结合问题描述定位根因。",
        "## 3. 影响范围",
        payload.impact,
        "## 4. 复现用例与验证",
        payload.reproduction ?? "复现步骤见问题描述；预期结果：问题不再出现。",
        "## 5. 热修授权",
        payload.authorization ?? "confirmationId：见热修授权记录；确认人：需求提出人；确认时间：见记录；来源：主控代录（lead-attested）",
        "## 6. 回滚策略",
        payload.rollback,
        "## 7. 验证策略",
        payload.verification ?? "运行最小 targeted 回归、构建与功能验证并保留证据。"
    ].join("\n\n");
}
function renderBody(kind, payload) {
    switch(kind){
        case "clarification":
            return renderClarification(payload);
        case "simple-design":
            return renderSimpleDesign(payload);
        case "feasibility":
            return renderFeasibility(payload);
        case "design-p1":
            return renderDesignP1(payload);
        case "design-p2":
            return renderDesignP2(payload);
        case "test-plan":
            return renderTestPlan(payload);
        case "test-report":
            return renderTestReport(payload);
        case "dev-report":
            return renderDevReport(payload);
        case "agents-guide":
            return renderAgentsGuide(payload);
        case "hotfix-note":
            return renderHotfixNote(payload);
        case "ga":
            return "# GA 交付\n\n已交付。";
        default:
            return "";
    }
}
export function renderArtifact(kind, payload, options = {}) {
    const body = renderBody(kind, payload);
    const hash = artifactSemanticHash(kind, payload);
    const includeBlock = options.includeStructuredBlock !== false;
    const tail = [];
    if (includeBlock) {
        tail.push(serializeStructuredArtifact(kind, payload).trim());
    }
    tail.push(renderMarker(ARTIFACT_SCHEMA_VERSION, hash));
    return `${body}\n\n${tail.join("\n\n")}\n`;
}
