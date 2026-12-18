import { findSection, normalizeTitle, parseAllTables, tableCell } from "./util.js";
import { extractDesignIds, designKindOfId } from "./design-registry.js";
import { isPlaceholderCell, isGenericPlaceholder } from "./design-schema.js";
export const IF_ERROR_TYPES = [
    "validation",
    "not_found",
    "conflict",
    "timeout",
    "dependency",
    "permission",
    "internal",
    "unknown"
];
export const IF_RETRY_VALUES = [
    "yes",
    "no",
    "idempotent"
];
const ERROR_CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,31}$/;
const ERROR_BRANCH_NONE = /^无错误分支\s*[:：]\s*(.+)$/;
export function parseIfErrorModel(cellText) {
    const text = String(cellText ?? "").trim();
    const result = {
        entries: [],
        errors: []
    };
    if (!text) return result;
    const none = ERROR_BRANCH_NONE.exec(text);
    if (none) {
        if (none[1].trim().length < 4 || isPlaceholderCell(none[1])) {
            result.errors.push(`「无错误分支」缺少可核查理由（当前：${text}）。`);
        } else {
            result.noneReason = none[1].trim();
        }
        return result;
    }
    const entryPattern = /(?:([A-Z]+-\d{3}):)?([A-Z][A-Z0-9_]{1,31})\s*\[([^\]]*)\]/g;
    for (const match of text.matchAll(entryPattern)){
        const raw = match[0];
        const scope = match[1];
        const code = match[2];
        const body = match[3];
        const entry = {
            ...scope ? {
                scope
            } : {},
            code,
            negative: [],
            raw
        };
        for (const piece of body.split(/[;；]/)){
            const trimmed = piece.trim();
            if (!trimmed) continue;
            const eq = trimmed.indexOf("=");
            if (eq < 0) {
                result.errors.push(`错误模型条目 ${raw} 含非法字段「${trimmed}」（应为 key=value）。`);
                continue;
            }
            const key = trimmed.slice(0, eq).trim().toLowerCase();
            const value = trimmed.slice(eq + 1).trim();
            if (key === "type") entry.type = value;
            else if (key === "when") entry.when = value;
            else if (key === "retry") entry.retry = value;
            else if (key === "caller") entry.caller = value;
            else if (key === "negative") {
                entry.negative = value.split(/[,，、\s]+/).map((item)=>item.trim()).filter(Boolean);
            } else if (key === "compat") entry.compat = value;
            else result.errors.push(`错误模型条目 ${raw} 含未知字段「${key}」。`);
        }
        result.entries.push(entry);
    }
    if (result.entries.length === 0 && !/^\s*$/.test(text)) {
        result.errors.push(`错误模型无法解析（期望 CODE[type=...; when=...; retry=...; caller=...; negative=...]）：${text}。`);
    }
    return result;
}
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
function parseCodeList(cell) {
    const text = cell.trim();
    const codes = [];
    if (!text || /^无$/.test(text)) return {
        none: true,
        codes
    };
    for (const token of text.split(/[,，;；、\s]+/).map((item)=>item.trim()).filter(Boolean)){
        const scoped = /^([A-Z]+-\d{3}):([A-Z][A-Z0-9_]{1,31})$/.exec(token);
        if (scoped) {
            codes.push({
                scope: scoped[1],
                code: scoped[2],
                raw: token
            });
        } else if (ERROR_CODE_PATTERN.test(token)) {
            codes.push({
                code: token,
                raw: token
            });
        } else {
            codes.push({
                code: "",
                raw: token
            });
        }
    }
    return {
        none: false,
        codes
    };
}
export function checkIfErrorModels(rows, ctx) {
    const out = [];
    const push = (code, detail)=>{
        out.push({
            code,
            detail,
            location: ctx.location
        });
    };
    const ifIds = new Set(ctx.ifs.map((item)=>item.id));
    const ifById = new Map(ctx.ifs.map((item)=>[
            item.id,
            item
        ]));
    const bareModels = new Map();
    for (const row of rows){
        const id = cellOf(row, [
            "ID"
        ]);
        const errorCodes = cellOf(row, [
            "错误码"
        ]);
        const errorModelText = cellOf(row, [
            "错误模型"
        ]);
        const visible = cellOf(row, [
            "可见性"
        ]) || "公开";
        const moduleRefs = extractDesignIds(cellOf(row, [
            "模块"
        ])).filter((ref)=>designKindOfId(ref) === "MOD");
        const model = parseIfErrorModel(errorModelText);
        for (const message of model.errors)push("ERR-DES-024", `接口 ${id || "(空)"}：${message}`);
        if (model.noneReason) {
            if (!/^无$/.test(errorCodes) && errorCodes.trim()) {
                push("ERR-DES-024", `接口 ${id || "(空)"} 声明了错误码「${errorCodes}」但错误模型写「无错误分支」。`);
            }
            continue;
        }
        if (!errorModelText.trim()) {
            if (visible === "公开") {
                push("ERR-DES-026", `公开接口 ${id || "(空)"} 缺少「错误模型」列内容。`);
            }
            continue;
        }
        const seenCodes = new Map();
        for (const entry of model.entries){
            const key = entry.code;
            const previous = seenCodes.get(key);
            if (previous) {
                push("ERR-DES-024", `接口 ${id || "(空)"} 的错误码 ${key} 定义了多条模型（${previous.raw} / ${entry.raw}）。`);
            }
            seenCodes.set(key, entry);
            for (const [field, value] of [
                [
                    "type",
                    entry.type
                ],
                [
                    "when",
                    entry.when
                ],
                [
                    "retry",
                    entry.retry
                ],
                [
                    "caller",
                    entry.caller
                ]
            ]){
                if (!value || isPlaceholderCell(value)) {
                    push("ERR-DES-024", `接口 ${id || "(空)"} 错误模型 ${entry.code} 缺少必填字段 ${field}。`);
                }
            }
            if (entry.type && !IF_ERROR_TYPES.includes(entry.type)) {
                push("ERR-DES-024", `接口 ${id || "(空)"} 错误模型 ${entry.code} 的 type 非法：${entry.type}。`);
            }
            if (entry.retry && !IF_RETRY_VALUES.includes(entry.retry)) {
                push("ERR-DES-024", `接口 ${id || "(空)"} 错误模型 ${entry.code} 的 retry 非法：${entry.retry}。`);
            }
            if (entry.negative.length === 0) {
                push("ERR-DES-025", `接口 ${id || "(空)"} 错误分支 ${entry.code} 未映射负向 WB/DTC。`);
            }
            for (const neg of entry.negative){
                const kind = designKindOfId(neg);
                if (kind === "WB") {
                    if (!ctx.wbModules.has(neg)) {
                        push("ERR-DES-025", `接口 ${id || "(空)"} 错误分支 ${entry.code} 引用了不存在的白盒用例 ${neg}。`);
                    } else if (moduleRefs.length > 0) {
                        const mods = ctx.wbModules.get(neg) ?? [];
                        if (!mods.some((mod)=>moduleRefs.includes(mod))) {
                            push("ERR-DES-025", `接口 ${id || "(空)"} 错误分支 ${entry.code} 的负向用例 ${neg} 不属于同一模块。`);
                        }
                    }
                } else if (kind === "DTC") {
                    if (!ctx.dtcTps.has(neg)) {
                        push("ERR-DES-025", `接口 ${id || "(空)"} 错误分支 ${entry.code} 引用了不存在的功能用例 ${neg}。`);
                    }
                } else {
                    push("ERR-DES-025", `接口 ${id || "(空)"} 错误分支 ${entry.code} 的负向引用 ${neg} 必须是 WB-NNN 或 DTC-NNN。`);
                }
            }
            if (entry.scope) {
                if (!ifIds.has(entry.scope)) {
                    push("ERR-DES-024", `接口 ${id || "(空)"} 引用了不存在的错误码作用域 ${entry.scope}。`);
                } else {
                    const owner = ifById.get(entry.scope);
                    if (owner && !parseCodeList(owner.errorCodes).codes.some((item)=>item.code === entry.code)) {
                        push("ERR-DES-024", `接口 ${id || "(空)"} 引用的 ${entry.scope}:${entry.code} 未在 ${entry.scope} 声明。`);
                    }
                }
            } else {
                const signature = JSON.stringify([
                    entry.type,
                    entry.when,
                    entry.retry,
                    entry.caller,
                    [
                        ...entry.negative
                    ].sort()
                ]);
                const prior = bareModels.get(entry.code);
                if (prior && prior.signature !== signature && prior.ifId !== id) {
                    push("ERR-DES-024", `错误码 ${entry.code} 在 ${prior.ifId} 与 ${id} 均以未限定方式定义且模型不同；共享错误须由拥有者 IF 声明，另一方用 <IF-xxx>:${entry.code} 引用。`);
                } else if (!prior) {
                    bareModels.set(entry.code, {
                        signature,
                        ifId: id
                    });
                }
            }
        }
        const declared = parseCodeList(errorCodes);
        for (const declaredCode of declared.codes){
            if (!declaredCode.code) {
                push("ERR-DES-024", `接口 ${id || "(空)"} 的错误码「${declaredCode.raw}」非法（需大写字母/数字/下划线，或 <IF-xxx>:<CODE>）。`);
                continue;
            }
            if (declaredCode.scope && declaredCode.scope !== id && !ifIds.has(declaredCode.scope)) {
                push("ERR-DES-024", `接口 ${id || "(空)"} 的错误码作用域 ${declaredCode.scope} 不存在。`);
                continue;
            }
            const owned = declaredCode.scope && declaredCode.scope !== id;
            const hasModel = owned ? true : model.entries.some((entry)=>entry.code === declaredCode.code && (!entry.scope || entry.scope === id));
            if (!hasModel) {
                push("ERR-DES-024", `接口 ${id || "(空)"} 声明的错误码 ${declaredCode.raw} 缺少对应错误模型条目。`);
            }
        }
    }
    return out;
}
const COMPAT_HEADERS = [
    "类别",
    "适用性",
    "设计内容",
    "触发/生效边界",
    "回滚/默认值",
    "验证"
];
export const COMPAT_CATEGORIES = [
    "兼容性",
    "迁移",
    "配置",
    "可观测性"
];
function applies(value) {
    const text = value.trim();
    if (/^适用/.test(text) && !/^不适用/.test(text)) return "yes";
    if (/^不适用/.test(text) || /^不适用\s*[:：]/.test(text)) return "no";
    return "invalid";
}
function reasonAfterNotApplicable(value) {
    return value.replace(/^不适用\s*[:：]?\s*/, "").trim();
}
export function checkCompatSection(markdown, ctx) {
    const out = [];
    const push = (code, detail)=>{
        out.push({
            code,
            detail,
            location: ctx.location
        });
    };
    const section = findSection(markdown, [
        "兼容/迁移/配置/可观测性",
        "兼容/迁移/配置",
        "兼容性与迁移",
        "兼容、迁移与配置"
    ]);
    if (!section) {
        push("ERR-DES-026", "缺少「兼容/迁移/配置/可观测性」章节（类别固定为 兼容性/迁移/配置/可观测性）。");
        return out;
    }
    const tables = parseAllTables(section.body);
    const table = tables.find((item)=>item.headers.some((header)=>header.includes("类别")));
    if (!table) {
        const text = section.body.trim();
        if (/^逐项说明[。.]?$/.test(text) || /^无$/.test(text) || !text) {
            push("ERR-DES-026", "「兼容/迁移/配置/可观测性」必须是结构化表（类别 | 适用性 | 设计内容 | 触发/生效边界 | 回滚/默认值 | 验证）。");
        } else {
            push("ERR-DES-026", "「兼容/迁移/配置/可观测性」缺少结构化表（类别 | 适用性 | 设计内容 | 触发/生效边界 | 回滚/默认值 | 验证）。");
        }
        return out;
    }
    for (const header of COMPAT_HEADERS){
        if (!table.headers.some((item)=>normalizeTitle(item).includes(normalizeTitle(header)))) {
            push("ERR-DES-026", `兼容/迁移/配置表缺少列：${header}。`);
        }
    }
    const rows = new Map();
    for (const row of table.rows){
        const category = cellOf(row, [
            "类别"
        ]);
        const matched = COMPAT_CATEGORIES.find((item)=>category.includes(item));
        if (!matched) {
            push("ERR-DES-026", `兼容/迁移/配置表类别非法「${category || "(空)"}」，只能是 ${COMPAT_CATEGORIES.join("/")}。`);
            continue;
        }
        if (rows.has(matched)) {
            push("ERR-DES-026", `兼容/迁移/配置表类别重复：${matched}。`);
        }
        rows.set(matched, row);
    }
    for (const category of COMPAT_CATEGORIES){
        if (!rows.has(category)) push("ERR-DES-026", `兼容/迁移/配置表缺少类别行：${category}。`);
    }
    const compatRow = rows.get("兼容性");
    if (compatRow) {
        const applicability = cellOf(compatRow, [
            "适用性"
        ]);
        if (applies(applicability) !== "yes") {
            push("ERR-DES-026", "兼容性始终必填且适用性必须为「适用」。");
        }
        if (!cellOf(compatRow, [
            "设计内容"
        ]).trim() || isPlaceholderCell(cellOf(compatRow, [
            "设计内容"
        ]))) {
            push("ERR-DES-026", "兼容性行缺少设计内容（向后兼容/破坏性变更/兼容窗口）。");
        }
        if (!cellOf(compatRow, [
            "验证"
        ]).trim() || isPlaceholderCell(cellOf(compatRow, [
            "验证"
        ]))) {
            push("ERR-DES-026", "兼容性行缺少可验证的验证方式。");
        }
    }
    const migrationRow = rows.get("迁移");
    if (migrationRow) {
        const applicability = cellOf(migrationRow, [
            "适用性"
        ]);
        const kind = applies(applicability);
        if (kind === "invalid") {
            push("ERR-DES-026", "迁移行适用性必须为「适用」或「不适用：<理由>」。");
        } else if (kind === "yes") {
            for (const [label, column] of [
                [
                    "设计内容",
                    "设计内容"
                ],
                [
                    "触发/生效边界",
                    "触发/生效边界"
                ],
                [
                    "回滚/默认值",
                    "回滚/默认值"
                ],
                [
                    "验证",
                    "验证"
                ]
            ]){
                const value = cellOf(migrationRow, [
                    column
                ]);
                if (!value || isPlaceholderCell(value)) {
                    push("ERR-DES-026", `迁移行缺少${label}。`);
                }
            }
        } else if (ctx.requiresMigration) {
            push("ERR-DES-026", "设计涉及旧数据/旧接口/既有模块改造，迁移必须为「适用」并写迁移步骤、回滚、数据校验与生效边界。");
        } else if (reasonAfterNotApplicable(applicability).length < 4) {
            push("ERR-DES-026", "迁移行「不适用」缺少具体理由。");
        }
    }
    const configRow = rows.get("配置");
    if (configRow) {
        const applicability = cellOf(configRow, [
            "适用性"
        ]);
        const kind = applies(applicability);
        if (kind === "invalid") {
            push("ERR-DES-026", "配置行适用性必须为「适用」或「不适用：<理由>」。");
        } else if (kind === "yes") {
            const content = cellOf(configRow, [
                "设计内容"
            ]);
            if (!content || isPlaceholderCell(content) || !/(默认值|default)/i.test(content)) {
                push("ERR-DES-026", "配置行适用时必须写明配置项与默认值（配置项 | 默认值 | 生效边界 | 非法值处理）。");
            }
            const boundary = cellOf(configRow, [
                "触发/生效边界"
            ]);
            if (!boundary || isPlaceholderCell(boundary)) {
                push("ERR-DES-026", "配置行适用时必须写生效边界。");
            }
            const rollback = cellOf(configRow, [
                "回滚/默认值"
            ]);
            if (!rollback || isPlaceholderCell(rollback)) {
                push("ERR-DES-026", "配置行适用时必须写回滚/默认值。");
            }
            const verify = cellOf(configRow, [
                "验证"
            ]);
            if (!verify || isPlaceholderCell(verify)) {
                push("ERR-DES-026", "配置行适用时必须写验证方式。");
            }
        } else if (reasonAfterNotApplicable(applicability).length < 4) {
            push("ERR-DES-026", "配置行「不适用」缺少具体理由。");
        }
    }
    const observabilityRow = rows.get("可观测性");
    if (observabilityRow) {
        const applicability = cellOf(observabilityRow, [
            "适用性"
        ]);
        const kind = applies(applicability);
        if (kind === "invalid") {
            push("ERR-DES-026", "可观测性行适用性必须为「适用」或「不适用：<理由>」。");
        } else if (kind === "yes") {
            for (const column of [
                "设计内容",
                "验证"
            ]){
                const value = cellOf(observabilityRow, [
                    column
                ]);
                if (!value || isPlaceholderCell(value)) {
                    push("ERR-DES-026", `可观测性行缺少${column}。`);
                }
            }
        } else if (reasonAfterNotApplicable(applicability).length < 4) {
            push("ERR-DES-026", "可观测性行「不适用」缺少具体理由。");
        }
    }
    const compatContent = compatRow ? cellOf(compatRow, [
        "设计内容"
    ]) : "";
    for (const item of ctx.ifCompat){
        const strategy = item.strategy.trim();
        if (!strategy || isPlaceholderCell(strategy)) continue;
        if (!/^(兼容|破坏性变更)/.test(strategy)) {
            push("ERR-DES-026", `接口 ${item.id} 的兼容策略非法「${strategy}」；必须是「兼容」或「破坏性变更」+具体策略。`);
            continue;
        }
        if (/^破坏性变更/.test(strategy)) {
            if (strategy.replace(/^破坏性变更\s*/, "").length < 4) {
                push("ERR-DES-026", `接口 ${item.id} 声明破坏性变更但未写具体策略（版本/适配/迁移窗口）。`);
            }
            if (!/破坏性|不兼容|breaking/i.test(compatContent)) {
                push("ERR-DES-026", `接口 ${item.id} 声明破坏性变更，但 §12 兼容性行未声明破坏性变更/兼容窗口（与 IF 兼容策略冲突）。`);
            }
            const mig = rows.get("迁移");
            if (mig && applies(cellOf(mig, [
                "适用性"
            ])) !== "yes") {
                push("ERR-DES-026", `接口 ${item.id} 声明破坏性变更，但 §12 迁移行未标为适用（破坏性变更必须联动迁移/兼容行）。`);
            }
        }
    }
    return out;
}
const ENDPOINT_COLUMNS = [
    {
        label: "生产端",
        column: "生产端",
        allowedKinds: [
            "MOD"
        ]
    },
    {
        label: "传输/承载",
        column: "传输/承载",
        allowedKinds: [
            "IF",
            "FRAME",
            "FG"
        ]
    },
    {
        label: "消费端",
        column: "消费端",
        allowedKinds: [
            "MOD",
            "UI"
        ]
    }
];
export function checkContractRows(rows, ctx) {
    const out = [];
    const push = (code, detail, hard = false)=>{
        out.push({
            code,
            detail,
            location: ctx.location,
            ...hard ? {
                hard: true
            } : {}
        });
    };
    for (const row of rows){
        const id = tableCell(row, "契约项ID").trim() || tableCell(row, "ID").trim();
        const kind = designKindOfId(id);
        if (!id) continue;
        if (kind === "FIELD" || kind === "FRAME") {
            if (ctx.strictParent) {
                const parentCell = cellOf(row, [
                    "所属接口/帧/界面",
                    "所属接口",
                    "所属帧",
                    "所属界面",
                    "父接口",
                    "父"
                ]) || "";
                const parentIds = extractDesignIds(parentCell).filter((ref)=>{
                    const refKind = designKindOfId(ref);
                    return refKind === "IF" || refKind === "FRAME" || ref.startsWith("FG-");
                });
                if (parentIds.length === 0) {
                    push("ERR-DES-021", `契约项 ${id} 缺少父引用（所属接口/帧/界面必须是 IF-xxx 或已声明 FG-xxx）。`);
                } else if (parentIds.length > 1) {
                    push("ERR-DES-021", `契约项 ${id} 必须恰好有一个父引用（当前：${parentIds.join("、")}）。`);
                } else {
                    const parent = parentIds[0];
                    const parentKind = kind === "FIELD" ? [
                        "IF"
                    ] : [
                        "IF",
                        "FRAME"
                    ];
                    const parentIncluded = parent.startsWith("FG-") && kind === "FRAME";
                    if (!parentIncluded && !parentKind.includes(designKindOfId(parent) ?? "")) {
                        push("ERR-DES-020", `契约项 ${id} 的父引用 ${parent} 类型错误：${kind} 只能挂在 ${parentKind.join("/")}${kind === "FRAME" ? "/FRAME_GROUP" : ""} 下。`, true);
                    }
                    if (!ctx.declaredIds.has(parent) && !parent.startsWith("FG-")) {
                        push("ERR-DES-023", `契约项 ${id} 的父引用 ${parent} 未声明。`, true);
                    } else if (parent.startsWith("FG-") && !ctx.declaredIds.has(parent) && !/帧组/.test(parentCell)) {
                        push("ERR-DES-023", `契约项 ${id} 的帧组父引用 ${parent} 未声明。`, true);
                    }
                }
            }
            for (const endpoint of ENDPOINT_COLUMNS){
                const value = cellOf(row, [
                    endpoint.column
                ]);
                if (!value || isPlaceholderCell(value) || isGenericPlaceholder(value) || /^无$/.test(value)) {
                    push("ERR-DES-023", `契约项 ${id} 的${endpoint.label}为空/占位；必须写明具体生产端/承载/消费端。`);
                    continue;
                }
                const ids = extractDesignIds(value);
                for (const ref of ids){
                    if (!ctx.declaredIds.has(ref)) {
                        push("ERR-DES-023", `契约项 ${id} 的${endpoint.label}引用了不存在的设计条目 ${ref}。`, true);
                    } else {
                        const refKind = designKindOfId(ref);
                        if (refKind && !endpoint.allowedKinds.includes(refKind)) {
                            push("ERR-DES-020", `契约项 ${id} 的${endpoint.label}引用 ${ref} 类型错误（允许：${endpoint.allowedKinds.join("/")}）。`, true);
                        }
                    }
                }
                if (ids.length === 0 && !ctx.declaredFiles.has(value) && value.length < 4) {
                    push("ERR-DES-023", `契约项 ${id} 的${endpoint.label}必须引用已声明设计条目/交付文件，或具体到字段/函数/文件的文字。`);
                }
            }
        }
    }
    return out;
}
export function designIdsIn(value) {
    return extractDesignIds(value);
}
export function isWellFormedErrorCode(value) {
    return ERROR_CODE_PATTERN.test(value);
}
