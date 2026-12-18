import { normalizeTitle, parseAllTables, parseSections, tableCell } from "./util.js";
import { extractPathTokens, isUiRequirement, uiDeliveryFileRows, uiMappingRows } from "./ui-design.js";
import { parseNfrRows } from "./nfr-registry.js";
import { parseStructuredArtifact } from "./artifact-parse.js";
import { renderArtifact } from "./artifact-render.js";
function designMarkdown(kind, markdown) {
    if (!markdown || !markdown.includes("```json req-artifact")) return markdown;
    const parsed = parseStructuredArtifact(markdown, kind);
    if (!parsed.envelope) return markdown;
    try {
        return renderArtifact(kind, parsed.envelope.payload, {
            includeStructuredBlock: false
        });
    } catch  {
        return markdown;
    }
}
export const DESIGN_ENTRY_KINDS = [
    "REQ",
    "FP",
    "TP",
    "MOD",
    "IF",
    "WB",
    "DTC",
    "FIELD",
    "FRAME",
    "UI",
    "NFR"
];
export const CONTRACT_ENTRY_KINDS = [
    "IF",
    "FIELD",
    "FRAME",
    "UI"
];
export const EXISTENCE_ENTRY_KINDS = [
    "FP",
    "MOD",
    "IF",
    "FIELD",
    "FRAME",
    "UI"
];
const DESIGN_ID_TOKEN = /\b(REQ|FP|TP|MOD|IF|WB|DTC|FIELD|FRAME|UI|NFR)-(\d+)\b/g;
const DESIGN_ID_FORMAT = /^(REQ|FP|TP|MOD|IF|WB|DTC|FIELD|FRAME|UI|NFR)-\d{3}$/;
const KIND_PREFIXES = new Set(DESIGN_ENTRY_KINDS);
export function extractDesignIds(text) {
    const ids = new Set();
    const cleaned = text.replace(/\bREQ-\d{8}-\d{3}\b/g, "");
    for (const match of cleaned.matchAll(DESIGN_ID_TOKEN)){
        ids.add(`${match[1]}-${match[2]}`);
    }
    return [
        ...ids
    ].sort();
}
export function isValidDesignId(id) {
    return DESIGN_ID_FORMAT.test(id);
}
export function designKindOfId(id) {
    const prefix = id.split("-")[0];
    return KIND_PREFIXES.has(prefix) ? prefix : undefined;
}
function createBuilder() {
    return {
        entries: [],
        files: [],
        fileSeen: new Map(),
        errors: [],
        seen: new Map()
    };
}
function addFile(builder, entry) {
    const normalized = entry.path.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!normalized || normalized.includes("..") || normalized.startsWith("/")) return;
    const existing = builder.fileSeen.get(normalized);
    if (existing) {
        existing.refs = [
            ...new Set([
                ...existing.refs,
                ...entry.refs
            ])
        ];
        return;
    }
    const stored = {
        ...entry,
        path: normalized,
        refs: [
            ...new Set(entry.refs)
        ]
    };
    builder.files.push(stored);
    builder.fileSeen.set(normalized, stored);
}
function addFileRows(builder, rows, columns, source, section, refColumns = []) {
    for (const row of rows){
        let cellText = "";
        for (const column of columns){
            cellText = tableCell(row, column);
            if (cellText.trim()) break;
        }
        const refs = [];
        for (const column of refColumns)refs.push(...extractDesignIds(tableCell(row, column)));
        for (const path of extractPathTokens(cellText)){
            addFile(builder, {
                path,
                source,
                section,
                refs: [
                    ...new Set(refs)
                ]
            });
        }
    }
}
function firstSectionTitle(markdown, names) {
    return matchingSections(markdown, names)[0]?.title ?? names[0];
}
function addModuleFiles(markdown, builder, source, sectionNames, pathColumns) {
    for (const section of matchingSections(markdown, sectionNames)){
        for (const table of parseAllTables(section.body)){
            addFileRows(builder, table.rows, pathColumns, source, section.title);
        }
    }
}
function addUiDesignFiles(markdown, builder, source, uiMode) {
    if (!uiMode) return;
    const mappingSection = firstSectionTitle(markdown, [
        "界面元素映射"
    ]);
    for (const row of uiMappingRows(markdown)){
        if (row.id) {
            addEntry(builder, {
                id: row.id,
                kind: "UI",
                source,
                section: mappingSection,
                refs: []
            });
        }
        for (const file of row.files){
            addFile(builder, {
                path: file,
                source,
                section: mappingSection,
                refs: row.id ? [
                    row.id
                ] : []
            });
        }
    }
    const fileSection = firstSectionTitle(markdown, [
        "交付文件清单"
    ]);
    for (const row of uiDeliveryFileRows(markdown)){
        for (const file of row.paths){
            addFile(builder, {
                path: file,
                source,
                section: fileSection,
                refs: row.refs
            });
        }
    }
}
function addEntry(builder, entry) {
    if (!isValidDesignId(entry.id) || designKindOfId(entry.id) !== entry.kind) {
        builder.errors.push(`设计注册表[${entry.source}] ${entry.section}：条目 ID 非法或无法识别「${entry.id || "(空)"}」，期望 ${entry.kind}-001 形式（3 位数字）。`);
        return;
    }
    const existing = builder.seen.get(entry.id);
    if (existing) {
        builder.errors.push(`设计注册表[${entry.source}] 重复设计条目 ID ${entry.id}（${existing.source}/${existing.section} 与 ${entry.source}/${entry.section}）。`);
        return;
    }
    builder.entries.push(entry);
    builder.seen.set(entry.id, entry);
}
function matchingSections(markdown, names) {
    const wanted = names.map(normalizeTitle);
    return parseSections(markdown).filter((section)=>wanted.some((name)=>section.normalized === name || section.normalized.startsWith(name) || section.normalized.includes(name)));
}
function hasHeader(headers, name) {
    const target = normalizeTitle(name);
    return headers.some((header)=>normalizeTitle(header).includes(target));
}
function checkHeaders(builder, source, label, table, required) {
    for (const header of required){
        if (!hasHeader(table.headers, header)) {
            builder.errors.push(`设计注册表[${source}] ${label} 表格缺少列：${header}`);
        }
    }
}
function registerRows(builder, rows, spec) {
    for (const row of rows){
        let id = "";
        for (const column of spec.idColumns){
            id = tableCell(row, column).trim();
            if (id) break;
        }
        const refs = [];
        for (const column of spec.refColumns ?? []){
            refs.push(...extractDesignIds(tableCell(row, column)));
        }
        addEntry(builder, {
            id,
            kind: spec.kind,
            source: spec.source,
            section: spec.section,
            refs: [
                ...new Set(refs)
            ]
        });
    }
}
function extractRequirementEntries(markdown, source, builder) {
    const sections = parseSections(markdown).filter((section)=>section.normalized.includes("功能需求") || section.normalized.includes("基线") && section.normalized.includes("需求"));
    if (sections.length === 0) {
        builder.errors.push(`设计注册表[${source}] 缺少章节：功能需求（REQ 功能需求表）。`);
        return;
    }
    const tables = sections.flatMap((section)=>parseAllTables(section.body));
    if (tables.length === 0) {
        builder.errors.push(`设计注册表[${source}] 功能需求缺少 Markdown 表格。`);
        return;
    }
    const isRequirementTable = (table)=>hasHeader(table.headers, "ID") && (hasHeader(table.headers, "功能描述") || hasHeader(table.headers, "验收标准") || hasHeader(table.headers, "描述"));
    const matched = tables.filter(isRequirementTable);
    const chosen = matched.length > 0 ? matched : tables;
    for (const table of chosen){
        checkHeaders(builder, source, "功能需求", table, [
            "ID",
            "验收标准"
        ]);
        registerRows(builder, table.rows, {
            source,
            section: sections[0].title,
            kind: "REQ",
            idColumns: [
                "ID"
            ]
        });
    }
}
function extractSectionTable(markdown, builder, spec) {
    const sections = matchingSections(markdown, spec.sectionNames);
    if (sections.length === 0) {
        builder.errors.push(`设计注册表[${spec.source}] 缺少章节：${spec.label}（${spec.sectionNames[0]}）。`);
        return;
    }
    const tables = sections.flatMap((section)=>parseAllTables(section.body));
    if (tables.length === 0) {
        builder.errors.push(`设计注册表[${spec.source}] ${spec.label} 缺少 Markdown 表格。`);
        return;
    }
    for (const table of tables){
        checkHeaders(builder, spec.source, spec.label, table, spec.requiredHeaders);
        registerRows(builder, table.rows, {
            source: spec.source,
            section: sections[0].title,
            kind: spec.kind,
            idColumns: spec.idColumns,
            refColumns: spec.refColumns
        });
    }
}
const CONTRACT_SECTION_NAMES = [
    "接口契约字段与界面元素清单",
    "接口契约字段与界面元素",
    "接口契约字段",
    "契约字段与界面元素",
    "契约清单"
];
const CONTRACT_REQUIRED_HEADERS = [
    "契约项ID",
    "类型",
    "名称",
    "生产端",
    "传输/承载",
    "消费端"
];
function isContractTable(table) {
    return hasHeader(table.headers, "契约项ID") || hasHeader(table.headers, "ID") && hasHeader(table.headers, "类型") && (hasHeader(table.headers, "生产端") || hasHeader(table.headers, "消费端"));
}
function registerContractRows(builder, rows, source, section) {
    for (const row of rows){
        const id = tableCell(row, "契约项ID").trim() || tableCell(row, "ID").trim();
        if (!id) {
            builder.errors.push(`设计注册表[${source}] ${section}：无法识别的契约表格行（缺少契约项ID）：${Object.values(row).join(" | ")}`);
            continue;
        }
        const kind = designKindOfId(id);
        if (!kind || !CONTRACT_ENTRY_KINDS.includes(kind)) {
            builder.errors.push(`设计注册表[${source}] ${section}：契约项 ID 非法「${id}」，期望 IF-001 / FIELD-001 / FRAME-001 / UI-001。`);
            continue;
        }
        addEntry(builder, {
            id,
            kind,
            source,
            section,
            refs: []
        });
    }
}
function hasNotApplicableContractNote(text) {
    return /不适用/.test(text) && /(无接口|无帧|无界面|无契约|无字段)/.test(text);
}
function extractContractTable(markdown, builder, source, sectionNames) {
    const sections = matchingSections(markdown, sectionNames);
    if (sections.length === 0) {
        builder.errors.push(`设计注册表[${source}] 缺少章节：接口契约字段与界面元素清单（${CONTRACT_REQUIRED_HEADERS.join(" | ")}；无契约项须写「不适用：无接口/帧/界面字段」）。`);
        return;
    }
    const tables = sections.flatMap((section)=>parseAllTables(section.body)).filter(isContractTable);
    if (tables.length === 0) {
        const text = sections.map((section)=>section.body).join("\n");
        if (hasNotApplicableContractNote(text)) return;
        builder.errors.push(`设计注册表[${source}] 接口契约字段与界面元素清单缺少 Markdown 表格（无契约项时须显式写「不适用：无接口/帧/界面字段」）。`);
        return;
    }
    for (const table of tables){
        checkHeaders(builder, source, "接口契约字段与界面元素清单", table, CONTRACT_REQUIRED_HEADERS);
        registerContractRows(builder, table.rows, source, sections[0].title);
    }
}
function extractP1(markdown, builder) {
    extractSectionTable(markdown, builder, {
        source: "design-p1",
        sectionNames: [
            "功能点分解"
        ],
        label: "功能点分解",
        kind: "FP",
        requiredHeaders: [
            "ID",
            "对应REQ"
        ],
        idColumns: [
            "ID"
        ],
        refColumns: [
            "对应REQ"
        ]
    });
    extractSectionTable(markdown, builder, {
        source: "design-p1",
        sectionNames: [
            "功能测试点"
        ],
        label: "功能测试点",
        kind: "TP",
        requiredHeaders: [
            "ID",
            "对应FP"
        ],
        idColumns: [
            "ID"
        ],
        refColumns: [
            "对应FP"
        ]
    });
}
function extractP2(markdown, builder, uiMode) {
    extractSectionTable(markdown, builder, {
        source: "design-p2",
        sectionNames: [
            "模块与文件清单"
        ],
        label: "模块与文件清单",
        kind: "MOD",
        requiredHeaders: [
            "ID",
            "路径",
            "对应FP"
        ],
        idColumns: [
            "ID"
        ],
        refColumns: [
            "对应FP"
        ]
    });
    addModuleFiles(markdown, builder, "design-p2", [
        "模块与文件清单"
    ], [
        "路径"
    ]);
    extractSectionTable(markdown, builder, {
        source: "design-p2",
        sectionNames: [
            "接口设计"
        ],
        label: "接口设计",
        kind: "IF",
        requiredHeaders: [
            "ID",
            "模块",
            "签名",
            "入参",
            "出参",
            "错误码"
        ],
        idColumns: [
            "ID"
        ],
        refColumns: [
            "模块"
        ]
    });
    extractSectionTable(markdown, builder, {
        source: "design-p2",
        sectionNames: [
            "白盒测试设计"
        ],
        label: "白盒测试设计",
        kind: "WB",
        requiredHeaders: [
            "ID",
            "模块"
        ],
        idColumns: [
            "ID"
        ],
        refColumns: [
            "模块"
        ]
    });
    extractSectionTable(markdown, builder, {
        source: "design-p2",
        sectionNames: [
            "功能测试设计"
        ],
        label: "功能测试设计",
        kind: "DTC",
        requiredHeaders: [
            "ID",
            "对应TP"
        ],
        idColumns: [
            "ID"
        ],
        refColumns: [
            "对应TP"
        ]
    });
    extractContractTable(markdown, builder, "design-p2", CONTRACT_SECTION_NAMES);
    addUiDesignFiles(markdown, builder, "design-p2", uiMode);
}
function extractSimple(markdown, builder) {
    extractRequirementEntries(markdown, "simple-design", builder);
    const sections = matchingSections(markdown, [
        "设计要点",
        "设计概要"
    ]);
    if (sections.length === 0) {
        builder.errors.push(`设计注册表[simple-design] 缺少章节：设计要点（含 FP→TP、模块/文件与契约表）。`);
        return;
    }
    const sectionTitle = sections[0].title;
    const tables = sections.flatMap((section)=>parseAllTables(section.body));
    const fpTables = tables.filter((table)=>hasHeader(table.headers, "ID") && hasHeader(table.headers, "测试点"));
    if (fpTables.length === 0) {
        builder.errors.push(`设计注册表[simple-design] 设计要点缺少 FP→TP 简明表（ID | 名称 | 对应REQ | 测试点）。`);
    }
    for (const table of fpTables){
        checkHeaders(builder, "simple-design", "FP→TP 简明表", table, [
            "ID",
            "对应REQ",
            "测试点"
        ]);
        for (const row of table.rows){
            const id = tableCell(row, "ID").trim();
            const refs = extractDesignIds(tableCell(row, "对应REQ"));
            const tpRefs = extractDesignIds(tableCell(row, "测试点"));
            const before = builder.entries.length;
            addEntry(builder, {
                id,
                kind: "FP",
                source: "simple-design",
                section: sectionTitle,
                refs
            });
            const known = builder.seen.has(id) || builder.entries.length > before;
            if (known && tpRefs.length === 0) {
                builder.errors.push(`设计注册表[simple-design] 功能点 ${id} 未声明任何测试点（TP-xxx）。`);
            }
            for (const tp of tpRefs){
                addEntry(builder, {
                    id: tp,
                    kind: "TP",
                    source: "simple-design",
                    section: sectionTitle,
                    refs: [
                        id
                    ]
                });
            }
        }
    }
    const modTables = tables.filter((table)=>(hasHeader(table.headers, "模块ID") || hasHeader(table.headers, "ID") && hasHeader(table.headers, "职责")) && (hasHeader(table.headers, "文件/路径") || hasHeader(table.headers, "路径") || hasHeader(table.headers, "文件") && hasHeader(table.headers, "职责")) && hasHeader(table.headers, "职责"));
    if (modTables.length === 0) {
        builder.errors.push(`设计注册表[simple-design] 设计要点缺少模块/文件表（模块ID | 文件/路径 | 职责 | 接口/入口）。`);
    }
    for (const table of modTables){
        checkHeaders(builder, "simple-design", "模块/文件表", table, [
            "模块ID",
            "文件/路径",
            "职责"
        ]);
        registerRows(builder, table.rows, {
            source: "simple-design",
            section: sectionTitle,
            kind: "MOD",
            idColumns: [
                "模块ID",
                "ID"
            ]
        });
        addFileRows(builder, table.rows, [
            "文件/路径",
            "路径",
            "文件路径",
            "文件"
        ], "simple-design", sectionTitle);
    }
    addUiDesignFiles(markdown, builder, "simple-design", isUiRequirement(markdown));
    const contractTables = tables.filter(isContractTable);
    if (contractTables.length === 0) {
        const body = sections.map((section)=>section.body).join("\n");
        if (!hasNotApplicableContractNote(body)) {
            builder.errors.push(`设计注册表[simple-design] 设计要点缺少契约清单（契约项ID | 类型 | 名称 | 生产端 | 传输/承载 | 消费端；无契约项须写「不适用：无接口/帧/界面字段」）。`);
        }
    }
    for (const table of contractTables){
        checkHeaders(builder, "simple-design", "契约清单", table, CONTRACT_REQUIRED_HEADERS);
        registerContractRows(builder, table.rows, "simple-design", sectionTitle);
    }
}
function finalizeRegistry(builder) {
    for (const entry of builder.entries){
        for (const ref of entry.refs){
            if (!isValidDesignId(ref)) {
                builder.errors.push(`设计注册表[${entry.source}] ${entry.id} 引用了非法编号「${ref}」。`);
            } else if (!builder.seen.has(ref)) {
                builder.errors.push(`设计注册表[${entry.source}] ${entry.id} 引用了不存在的设计条目 ${ref}。`);
            }
        }
    }
    const counts = Object.fromEntries(DESIGN_ENTRY_KINDS.map((kind)=>[
            kind,
            builder.entries.filter((entry)=>entry.kind === kind).length
        ]));
    return {
        entries: builder.entries,
        files: builder.files,
        errors: builder.errors,
        counts
    };
}
function extractNfrEntries(markdown, source, kind, builder) {
    const table = parseNfrRows(markdown, kind);
    if (!table.sectionFound || !table.tableFound || !table.hasIdColumn) return;
    for (const row of table.rows){
        if (!row.nfrId) continue;
        addEntry(builder, {
            id: row.nfrId,
            kind: "NFR",
            source,
            section: kind === "clarification" ? "非功能指标" : "NFR 与设计响应",
            refs: [],
            nfr: {
                category: row.category,
                indicator: row.indicator,
                ...row.priority ? {
                    priority: row.priority
                } : {},
                ...row.targetValue ? {
                    targetValue: row.targetValue
                } : {},
                ...row.measureMethod ? {
                    measureMethod: row.measureMethod
                } : {},
                applicable: row.applicable
            }
        });
    }
}
export function buildDesignRegistry(input) {
    const builder = createBuilder();
    if (input.mode === "simple") {
        const simple = designMarkdown("simple-design", input.simpleDesignMarkdown ?? "");
        if (simple.trim()) {
            extractSimple(simple, builder);
            extractNfrEntries(simple, "simple-design", "simple-design", builder);
        }
    } else {
        const clarification = designMarkdown("clarification", input.clarificationMarkdown ?? "");
        const p1 = designMarkdown("design-p1", input.p1Markdown ?? "");
        const p2 = designMarkdown("design-p2", input.p2Markdown ?? "");
        if (clarification.trim()) {
            extractRequirementEntries(clarification, "clarification", builder);
            extractNfrEntries(clarification, "clarification", "clarification", builder);
        }
        if (p1.trim()) extractP1(p1, builder);
        if (p2.trim()) extractP2(p2, builder, isUiRequirement(clarification));
    }
    return finalizeRegistry(builder);
}
export function entriesOfKinds(registry, kinds) {
    return registry.entries.filter((entry)=>kinds.includes(entry.kind));
}
export function nfrEntries(registry) {
    return registry.entries.filter((entry)=>entry.kind === "NFR");
}
