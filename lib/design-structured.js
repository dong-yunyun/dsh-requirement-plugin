import { findSection, normalizeTitle, parseAllTables } from "./util.js";
import { escalationAcceptsKey } from "./escalation-match.js";
import { isPlaceholderCell, isGenericPlaceholder } from "./design-schema.js";
import { extractDesignIds } from "./design-registry.js";
function cellOf(row, names) {
    for (const name of names){
        const value = row[name];
        if (value !== undefined && String(value).trim()) return String(value).trim();
    }
    for (const [key, value] of Object.entries(row)){
        if (names.some((name)=>normalizeTitle(key).includes(normalizeTitle(name)))) {
            return String(value ?? "").trim();
        }
    }
    return "";
}
function hasColumn(table, name) {
    const target = normalizeTitle(name);
    return table.headers.some((header)=>normalizeTitle(header).includes(target));
}
function idsIn(text, kinds) {
    return extractDesignIds(text).filter((id)=>kinds.includes(id.split("-")[0]));
}
const OPEN_QUESTION_HEADERS = [
    "编号",
    "问题",
    "关联",
    "状态",
    "处置/结论"
];
export function parseOpenQuestions(markdown, location) {
    const result = {
        rows: [],
        issues: [],
        declaredNone: false,
        sectionFound: false
    };
    const section = findSection(markdown, [
        "开放问题"
    ]);
    if (!section) return result;
    result.sectionFound = true;
    const body = section.body.trim();
    if (/^无[。.]?$/.test(body)) {
        result.declaredNone = true;
        return result;
    }
    const tables = parseAllTables(section.body);
    const table = tables.find((item)=>hasColumn(item, "编号") || hasColumn(item, "问题"));
    if (!table) {
        result.issues.push({
            code: "ERR-DES-010",
            detail: "「开放问题」必须是结构化表（编号 | 问题 | 关联（Q-xxx/ESC-xxx） | 状态（已解决/未解决） | 处置/结论）；确无开放问题只能精确写「无」。",
            location
        });
        return result;
    }
    for (const header of OPEN_QUESTION_HEADERS){
        if (!hasColumn(table, header)) {
            result.issues.push({
                code: "ERR-DES-010",
                detail: `开放问题表缺少列：${header}。`,
                location
            });
        }
    }
    const seen = new Set();
    for (const row of table.rows){
        const id = cellOf(row, [
            "编号"
        ]);
        const question = cellOf(row, [
            "问题"
        ]);
        const relatedText = cellOf(row, [
            "关联"
        ]);
        const status = cellOf(row, [
            "状态"
        ]);
        const disposition = cellOf(row, [
            "处置/结论",
            "处置",
            "结论"
        ]);
        if (!id || !question || !relatedText || !status) {
            result.issues.push({
                code: "ERR-DES-010",
                detail: `开放问题存在缺少编号/问题/关联/状态的行：${Object.values(row).join(" | ") || "(空行)"}。`,
                location
            });
            continue;
        }
        if (!/^OQ-\d{3}$/.test(id)) {
            result.issues.push({
                code: "ERR-DES-010",
                detail: `开放问题编号非法：${id}（期望 OQ-001）。`,
                location
            });
        }
        if (seen.has(id)) {
            result.issues.push({
                code: "ERR-DES-010",
                detail: `开放问题编号重复：${id}。`,
                location
            });
        }
        seen.add(id);
        if (isPlaceholderCell(question)) {
            result.issues.push({
                code: "ERR-DES-010",
                detail: `开放问题 ${id} 的问题描述为占位内容。`,
                location
            });
        }
        const related = [
            ...new Set([
                ...relatedText.match(/\bQ-\d{3}\b/g) ?? [],
                ...relatedText.match(/\bESC-\d{3}\b/g) ?? []
            ])
        ];
        if (related.length === 0) {
            result.issues.push({
                code: "ERR-DES-012",
                detail: `开放问题 ${id} 的关联列必须包含 Q-xxx 或 ESC-xxx（不能只写自由文本）。`,
                location
            });
        }
        if (status !== "已解决" && status !== "未解决") {
            result.issues.push({
                code: "ERR-DES-010",
                detail: `开放问题 ${id} 的状态非法「${status}」，只能是「已解决」或「未解决」。`,
                location
            });
        }
        result.rows.push({
            id,
            question,
            related,
            status,
            disposition
        });
    }
    if (result.rows.length === 0 && result.issues.length === 0) {
        result.issues.push({
            code: "ERR-DES-010",
            detail: "开放问题表没有数据行；无开放问题请精确写「无」。",
            location
        });
    }
    return result;
}
export function checkOpenQuestions(markdown, ctx) {
    const parsed = parseOpenQuestions(markdown, ctx.location);
    const issues = [
        ...parsed.issues
    ];
    if (!parsed.sectionFound) return issues;
    if (parsed.declaredNone) return issues;
    const questionById = new Map((ctx.state?.questions ?? []).map((item)=>[
            item.id,
            item
        ]));
    const escalationById = new Map((ctx.state?.escalations ?? []).map((item)=>[
            item.id,
            item
        ]));
    for (const row of parsed.rows){
        if (row.status === "未解决") {
            issues.push({
                code: "ERR-DES-011",
                detail: `开放问题 ${row.id}（${row.question}）状态为「未解决」；未解决的开放问题不得进入开发。`,
                location: ctx.location
            });
        }
        if (row.status === "已解决" && (isPlaceholderCell(row.disposition) || row.disposition.length < 8)) {
            issues.push({
                code: "ERR-DES-012",
                detail: `开放问题 ${row.id} 标记已解决但处置/结论为空、占位或过短（需 ≥8 字的具体结论）。`,
                location: ctx.location
            });
        }
        for (const ref of row.related){
            if (ref.startsWith("Q-")) {
                const question = questionById.get(ref);
                if (!question) {
                    issues.push({
                        code: "ERR-DES-012",
                        detail: `开放问题 ${row.id} 关联的问题 ${ref} 不存在。`,
                        location: ctx.location
                    });
                    continue;
                }
                if (question.status !== "answered" || !String(question.answer ?? "").trim()) {
                    issues.push({
                        code: "ERR-DES-011",
                        detail: `开放问题 ${row.id} 关联的问题 ${ref} 尚未回答（当前 ${question.status}），开放问题未解决。`,
                        location: ctx.location
                    });
                } else if (question.disposition !== undefined && ![
                    "incorporated",
                    "no-impact",
                    "superseded"
                ].includes(question.disposition)) {
                    issues.push({
                        code: "ERR-DES-011",
                        detail: `开放问题 ${row.id} 关联的问题 ${ref} 处置非法（disposition=${question.disposition}）。`,
                        location: ctx.location
                    });
                }
            } else {
                const escalation = escalationById.get(ref);
                if (!escalation) {
                    issues.push({
                        code: "ERR-DES-012",
                        detail: `开放问题 ${row.id} 关联的升级 ${ref} 不存在。`,
                        location: ctx.location
                    });
                    continue;
                }
                if (escalation.status !== "resolved") {
                    issues.push({
                        code: "ERR-DES-011",
                        detail: `开放问题 ${row.id} 关联的升级 ${ref} 尚未由真人解决（当前 ${escalation.status}）。`,
                        location: ctx.location
                    });
                    continue;
                }
                const accepted = escalationAcceptsKey(escalation, `design-open:${row.id}`) || escalationAcceptsKey(escalation, `open:${row.id}`);
                if (!accepted) {
                    issues.push({
                        code: "ERR-DES-011",
                        detail: `开放问题 ${row.id} 关联的升级 ${ref} 已解决但 acceptedItems 未精确接受 design-open:${row.id} 或 open:${row.id}（裁决正文 decision 不参与判定）。`,
                        location: ctx.location
                    });
                }
            }
        }
    }
    const constraintSection = findSection(markdown, [
        "约束继承与新增",
        "约束继承与新增分区"
    ]);
    if (constraintSection) {
        for (const table of parseAllTables(constraintSection.body)){
            for (const row of table.rows){
                const classification = cellOf(row, [
                    "分类"
                ]);
                const source = cellOf(row, [
                    "来源/依据",
                    "来源",
                    "依据"
                ]);
                if (!classification.includes("待定")) continue;
                for (const row2 of parsed.rows){
                    if (row2.status !== "未解决") continue;
                    for (const ref of row2.related){
                        if (!ref.startsWith("ESC-")) continue;
                        if (!source.includes(ref)) continue;
                        const escalation = escalationById.get(ref);
                        if (escalation && escalation.status === "resolved") {
                            issues.push({
                                code: "ERR-DES-012",
                                detail: `开放问题 ${row2.id} 标记未解决，但 §14 约束表依赖同一升级 ${ref} 声称已解决；两处结论矛盾。`,
                                location: ctx.location
                            });
                        }
                    }
                }
            }
        }
    }
    return issues;
}
const RISK_HEADERS = [
    "编号",
    "风险/故障",
    "影响",
    "设计措施",
    "验证方式",
    "适用性"
];
export function checkP1Risks(markdown, location) {
    const result = {
        rows: [],
        issues: []
    };
    const push = (detail)=>{
        result.issues.push({
            code: "ERR-DES-040",
            detail,
            location
        });
    };
    const section = findSection(markdown, [
        "可靠性设计"
    ]);
    if (!section) {
        push("缺少「可靠性设计」章节（需要风险/故障 → 影响 → 设计措施 → 验证表）。");
        return result;
    }
    const table = parseAllTables(section.body).find((item)=>hasColumn(item, "风险") || hasColumn(item, "故障") || hasColumn(item, "编号"));
    if (!table) {
        push("「可靠性设计」缺少结构化风险表（编号 | 风险/故障 | 影响 | 设计措施 | 验证方式 | 适用性）。");
        return result;
    }
    for (const header of RISK_HEADERS){
        if (!hasColumn(table, header)) push(`风险表缺少列：${header}。`);
    }
    if (table.rows.length === 0) push("风险表没有数据行。");
    const seen = new Set();
    for (const row of table.rows){
        const id = cellOf(row, [
            "编号"
        ]);
        if (!/^RISK-\d{3}$/.test(id)) {
            push(`风险编号非法「${id || "(空)"}」（期望 RISK-001）。`);
        } else if (seen.has(id)) {
            push(`风险编号重复：${id}。`);
        }
        seen.add(id);
        const risk = cellOf(row, [
            "风险/故障",
            "风险",
            "故障"
        ]);
        const impact = cellOf(row, [
            "影响"
        ]);
        const measure = cellOf(row, [
            "设计措施",
            "措施"
        ]);
        const verify = cellOf(row, [
            "验证方式",
            "验证"
        ]);
        const applicability = cellOf(row, [
            "适用性"
        ]);
        if (!risk || isPlaceholderCell(risk)) push(`风险 ${id || "(空)"} 缺少风险/故障描述。`);
        if (/^不适用/.test(applicability)) {
            const reason = applicability.replace(/^不适用\s*[:：]?\s*/, "").trim();
            if (reason.length < 8 || isPlaceholderCell(reason) || /^(无|不涉及|暂不需要)$/.test(reason)) {
                push(`风险 ${id || "(空)"} 标记不适用但缺少具体理由（≥8 字，不能写无/不涉及）。`);
            }
            result.rows.push({
                id,
                applicable: false,
                reason
            });
            continue;
        }
        if (!/^适用/.test(applicability)) {
            push(`风险 ${id || "(空)"} 的适用性必须为「适用」或「不适用：<理由>」。`);
        }
        if (!impact || isPlaceholderCell(impact)) push(`风险 ${id || "(空)"} 缺少影响说明。`);
        if (!measure || isPlaceholderCell(measure)) push(`风险 ${id || "(空)"} 缺少设计措施。`);
        if (!verify || isPlaceholderCell(verify)) {
            push(`风险 ${id || "(空)"} 缺少验证方式。`);
        } else if (!/(测试|验证|评审|测量|证据|TP-\d{3}|NFR-\d{3}|WB-\d{3}|DTC-\d{3}|TC-\d{3})/.test(verify)) {
            push(`风险 ${id || "(空)"} 的验证方式必须指向测试/验证/测量（TP/NFR/WB/DTC/TC）。`);
        }
        result.rows.push({
            id,
            applicable: true
        });
    }
    return result;
}
const DFX_DIMENSIONS = [
    {
        label: "可靠性",
        pattern: /可靠性|可用性/
    },
    {
        label: "性能",
        pattern: /性能|容量/
    },
    {
        label: "安全",
        pattern: /安全|隐私/
    },
    {
        label: "可维护性",
        pattern: /可维护性/
    },
    {
        label: "可测试性",
        pattern: /可测试性/
    },
    {
        label: "可观测性",
        pattern: /可观测性/
    },
    {
        label: "兼容性",
        pattern: /兼容性|可移植性/
    }
];
export function checkP1Dfx(markdown, location) {
    const issues = [];
    const push = (detail)=>{
        issues.push({
            code: "ERR-DES-040",
            detail,
            location
        });
    };
    const section = findSection(markdown, [
        "DFX 设计",
        "DFX设计",
        "NFR/DFX 设计"
    ]);
    if (!section) {
        push("缺少「DFX 设计」章节（需要七维度适用性、设计措施、关联 NFR/RISK 与验证方式表）。");
        return issues;
    }
    const table = parseAllTables(section.body).find((item)=>item.headers.some((header)=>normalizeTitle(header).includes(normalizeTitle("维度"))));
    if (!table) {
        push("「DFX 设计」缺少七维度结构化表（维度 | 适用性 | 设计措施 | 关联 NFR-ID 或 RISK-NNN | 验证方式）。");
        return issues;
    }
    for (const header of [
        "维度",
        "适用性",
        "设计措施",
        "关联",
        "验证方式"
    ]){
        if (!hasColumn(table, header)) push(`DFX 表缺少列：${header}。`);
    }
    const found = new Set();
    for (const row of table.rows){
        const dimension = cellOf(row, [
            "维度"
        ]);
        const matched = DFX_DIMENSIONS.find((item)=>item.pattern.test(dimension));
        if (!matched) {
            push(`DFX 行维度非法或缺失「${dimension || "(空)"}」；固定七维度：可靠性/性能/安全/可维护性/可测试性/可观测性/兼容性。`);
            continue;
        }
        if (found.has(matched.label)) push(`DFX 维度重复：${matched.label}。`);
        found.add(matched.label);
        const applicability = cellOf(row, [
            "适用性"
        ]);
        const measure = cellOf(row, [
            "设计措施",
            "措施"
        ]);
        const link = cellOf(row, [
            "关联 NFR-ID 或 RISK-NNN",
            "关联 NFR",
            "关联"
        ]);
        const verify = cellOf(row, [
            "验证方式",
            "验证"
        ]);
        if (/^不适用/.test(applicability)) {
            const reason = applicability.replace(/^不适用\s*[:：]?\s*/, "").trim();
            if (reason.length < 6 || isPlaceholderCell(reason)) {
                push(`DFX 维度「${matched.label}」不适用但缺少具体理由（≥6 字）。`);
            }
            continue;
        }
        if (!/^适用/.test(applicability)) {
            push(`DFX 维度「${matched.label}」适用性必须为「适用」或「不适用：<理由>」。`);
        }
        if (!measure || isPlaceholderCell(measure)) push(`DFX 维度「${matched.label}」缺少设计措施。`);
        if (!link || isPlaceholderCell(link)) {
            push(`DFX 维度「${matched.label}」缺少关联 NFR-ID 或 RISK-NNN。`);
        } else if (!/(NFR-\d{3}|RISK-\d{3}|无直接关联\s*[:：]\s*.{4,})/.test(link)) {
            push(`DFX 维度「${matched.label}」的关联列必须是 NFR-ID/RISK-NNN 或「无直接关联：<理由>」。`);
        }
        if (!verify || isPlaceholderCell(verify)) push(`DFX 维度「${matched.label}」缺少验证方式。`);
    }
    for (const dimension of DFX_DIMENSIONS){
        if (!found.has(dimension.label)) push(`DFX 表缺少固定维度行：${dimension.label}。`);
    }
    return issues;
}
const FLOW_HEADERS = [
    "步骤",
    "输入",
    "动作/处理",
    "结果",
    "副作用/错误"
];
export function checkP2DetailedFlow(markdown, location) {
    const issues = [];
    const push = (detail)=>{
        issues.push({
            code: "ERR-DES-042",
            detail,
            location
        });
    };
    const section = findSection(markdown, [
        "详细流程设计",
        "详细流程"
    ]);
    if (!section) {
        push("缺少「详细流程设计」章节（主流程 + 异常/边界场景结构化表）。");
        return issues;
    }
    const tables = parseAllTables(section.body).filter((table)=>hasColumn(table, "步骤") && (hasColumn(table, "输入") || hasColumn(table, "动作") || hasColumn(table, "结果")));
    if (tables.length === 0) {
        push("「详细流程设计」缺少结构化表（步骤 | 输入 | 动作/处理 | 结果 | 副作用/错误）；主流程 ≥1 表且异常/边界至少一个场景表。");
        return issues;
    }
    let totalRows = 0;
    for (const table of tables){
        for (const header of FLOW_HEADERS){
            if (!hasColumn(table, header)) push(`详细流程表缺少列：${header}。`);
        }
        for (const row of table.rows){
            totalRows += 1;
            const step = cellOf(row, [
                "步骤"
            ]);
            const input = cellOf(row, [
                "输入"
            ]);
            const action = cellOf(row, [
                "动作/处理",
                "动作",
                "处理"
            ]);
            const result = cellOf(row, [
                "结果"
            ]);
            const side = cellOf(row, [
                "副作用/错误",
                "副作用",
                "错误"
            ]);
            for (const [label, value] of [
                [
                    "步骤",
                    step
                ],
                [
                    "输入",
                    input
                ],
                [
                    "动作/处理",
                    action
                ],
                [
                    "结果",
                    result
                ]
            ]){
                if (!value || isPlaceholderCell(value) || isGenericPlaceholder(value)) {
                    push(`详细流程行缺少${label}（不能为空/占位/「无」）。`);
                }
            }
            if (!side || isPlaceholderCell(side) && !/^无$/.test(side)) {
                push("详细流程行缺少副作用/错误（无副作用可写「无」）。");
            }
        }
    }
    if (totalRows === 0) push("详细流程表没有数据行。");
    if (tables.length < 2) {
        push("详细流程必须同时包含主流程表与至少一个异常/边界场景表（结构化表）。");
    }
    return issues;
}
export function checkP2NfrImplementation(markdown, location) {
    const issues = [];
    const push = (detail)=>{
        issues.push({
            code: "ERR-DES-041",
            detail,
            location
        });
    };
    const section = findSection(markdown, [
        "NFR/DFX 实现",
        "NFR/DFX 实现细化",
        "NFR 实现",
        "DFX 实现"
    ]);
    if (!section) {
        push("缺少「NFR/DFX 实现」章节（按 NFR-ID 绑定实现位置与测量方式）。");
        return issues;
    }
    const table = parseAllTables(section.body).find((item)=>hasColumn(item, "NFR-ID") || hasColumn(item, "NFR"));
    if (!table) {
        push("「NFR/DFX 实现」缺少按 NFR-ID 绑定的结构化表。");
        return issues;
    }
    for (const header of [
        "NFR-ID",
        "实现位置",
        "验证方式"
    ]){
        if (!hasColumn(table, header)) push(`NFR/DFX 实现表缺少列：${header}。`);
    }
    for (const row of table.rows){
        const nfrId = cellOf(row, [
            "NFR-ID",
            "NFR"
        ]);
        if (!/^NFR-\d{3}$/.test(nfrId)) {
            push(`NFR/DFX 实现行缺少合法 NFR-ID（当前：${nfrId || "(空)"}）。`);
            continue;
        }
        const locationCell = cellOf(row, [
            "实现位置",
            "实现位置（MOD-ID/文件路径）"
        ]);
        if (!locationCell || isPlaceholderCell(locationCell)) {
            push(`NFR ${nfrId} 的「实现位置」缺失/占位（需绑定 MOD/IF/状态/配置/文件路径）。`);
        } else if (idsIn(locationCell, [
            "MOD",
            "IF",
            "FIELD",
            "FRAME",
            "UI"
        ]).length === 0 && !/(src\/|[\w.-]+\.(?:[cm]?[jt]sx?|py|go|rs|java|kt)|CONFIG|配置|状态|模块)/.test(locationCell)) {
            push(`NFR ${nfrId} 的实现位置未绑定设计条目/文件路径/配置：${locationCell}。`);
        }
        const verify = cellOf(row, [
            "验证方式",
            "测量方式",
            "验证/测量"
        ]);
        if (!verify || isPlaceholderCell(verify)) {
            push(`NFR ${nfrId} 缺少验证/测量方式。`);
        }
    }
    return issues;
}
