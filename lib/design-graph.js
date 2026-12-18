import { findSection, normalizeTitle, parseAllTables, sha256, tableCell } from "./util.js";
import { buildDesignRegistry, designKindOfId, extractDesignIds } from "./design-registry.js";
import { isPlaceholderCell } from "./design-schema.js";
import { parseIfErrorModel } from "./design-contracts.js";
import { parseStateDeclarations, parseStateTable } from "./state-graph.js";
export const ALL_NODE_KINDS = [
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
    "NFR",
    "STATE",
    "TRANSITION",
    "RISK",
    "DESIGN_RESPONSE",
    "CONFIG",
    "ERRBRANCH",
    "FRAME_GROUP"
];
function sourceVersionOf(source) {
    if (source === "design-p1") return "p1";
    if (source === "design-p2") return "p2";
    if (source === "simple-design") return "simple";
    return "clarification";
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
function sectionBody(markdown, names) {
    const section = findSection(markdown, names);
    return section?.body ?? "";
}
const PARENT_EDGE_KINDS = [
    "FP_REQ",
    "TP_FP",
    "MOD_FP",
    "IF_MOD",
    "FIELD_IF",
    "FRAME_PARENT",
    "UI_FIELD_FRAME",
    "WB_MOD",
    "DTC_TP"
];
export function buildDesignGraph(input) {
    const legacy = Boolean(input.legacy);
    const registry = buildDesignRegistry({
        mode: input.mode,
        clarificationMarkdown: input.clarificationMarkdown,
        p1Markdown: input.p1Markdown,
        p2Markdown: input.p2Markdown,
        simpleDesignMarkdown: input.simpleDesignMarkdown,
        ...input.sectionMode ? {
            sectionMode: input.sectionMode
        } : {}
    });
    const nodes = [];
    const nodeById = new Map();
    const edges = [];
    const edgeKeys = new Set();
    const errors = [];
    const warnings = [];
    const emit = (issue)=>{
        if (legacy && !issue.hard) warnings.push(issue);
        else errors.push(issue);
    };
    const addNode = (id, kind, source, section, attrs = {}, title)=>{
        const existing = nodeById.get(id);
        if (existing) {
            existing.attrs = {
                ...existing.attrs,
                ...attrs
            };
            return existing;
        }
        const contentHash = sha256(JSON.stringify({
            kind,
            attrs: Object.fromEntries(Object.entries(attrs).sort(([a], [b])=>a.localeCompare(b)))
        }));
        const node = {
            id,
            kind,
            source,
            section,
            sourceVersion: sourceVersionOf(source),
            ...title ? {
                title
            } : {},
            attrs,
            contentHash
        };
        nodes.push(node);
        nodeById.set(id, node);
        return node;
    };
    const addEdge = (kind, from, to, requiredBy)=>{
        const key = `${kind}\u0000${from}\u0000${to}`;
        if (edgeKeys.has(key)) return;
        edgeKeys.add(key);
        edges.push({
            kind,
            from,
            to,
            requiredBy
        });
    };
    for (const entry of registry.entries){
        addNode(entry.id, entry.kind, entry.source, entry.section, {
            ...entry.refs.length ? {
                refs: entry.refs.join(",")
            } : {},
            ...entry.row ?? {}
        });
    }
    const p1 = input.p1Markdown ?? "";
    const p2 = input.p2Markdown ?? "";
    const simple = input.simpleDesignMarkdown ?? "";
    const hasP2 = input.mode !== "simple" && Boolean(p2.trim());
    const stateSections = [];
    if (input.mode === "simple") {
        stateSections.push({
            markdown: simple,
            names: [
                "设计要点",
                "设计概要"
            ],
            source: "simple-design"
        });
    } else {
        stateSections.push({
            markdown: p1,
            names: [
                "流程与状态设计",
                "流程与状态"
            ],
            source: "design-p1"
        });
        stateSections.push({
            markdown: p2,
            names: [
                "状态转移细化",
                "状态转移"
            ],
            source: "design-p2"
        });
    }
    for (const item of stateSections){
        const body = sectionBody(item.markdown, item.names);
        if (!body) continue;
        const declarations = parseStateDeclarations(body);
        const parsed = parseStateTable(body);
        if (!parsed.found) continue;
        for (const state of [
            declarations.initialState,
            ...declarations.terminalStates,
            ...parsed.rows.map((row)=>row.current),
            ...parsed.rows.map((row)=>row.next)
        ]){
            if (state && state.trim()) {
                addNode(`state:${state.trim()}`, "STATE", item.source, item.names[0], {
                    name: state.trim()
                });
            }
        }
        for (const row of parsed.rows){
            if (!row.current || !row.event) continue;
            const guardKey = row.guard.trim() || "无守卫";
            let transitionId = `transition:${row.current}#${row.event}#${guardKey}`;
            if (nodeById.has(transitionId)) transitionId = `${transitionId}#2`;
            const attrs = {
                current: row.current,
                event: row.event,
                guard: row.guard,
                next: row.next,
                ...row.processing ? {
                    processing: row.processing
                } : {},
                ...row.action ? {
                    action: row.action
                } : {},
                ...row.sideEffects ? {
                    sideEffects: row.sideEffects
                } : {},
                ...row.module ? {
                    module: row.module
                } : {},
                ...row.nondeterministicNote ? {
                    nondeterministicNote: row.nondeterministicNote
                } : {}
            };
            addNode(transitionId, "TRANSITION", item.source, item.names[0], attrs);
            if (row.current) addEdge("STATE_TRANSITION", transitionId, `state:${row.current}`, "EDGE.STATE_TRANSITION");
            if (row.next) addEdge("STATE_TRANSITION", transitionId, `state:${row.next}`, "EDGE.STATE_TRANSITION");
        }
    }
    const riskBody = sectionBody(p1, [
        "可靠性设计"
    ]);
    if (riskBody) {
        const table = parseAllTables(riskBody).find((item)=>item.headers.some((header)=>normalizeTitle(header).includes("风险")) || item.headers.some((header)=>normalizeTitle(header).includes("编号")));
        if (table) {
            table.rows.forEach((row, index)=>{
                const riskId = cellOf(row, [
                    "编号"
                ]);
                const key = /^RISK-\d{3}$/.test(riskId) ? riskId.replace("RISK-", "") : String(index + 1).padStart(3, "0");
                addNode(`risk:${key}`, "RISK", "design-p1", "可靠性设计", {
                    riskId: riskId || `RISK-${key}`,
                    risk: cellOf(row, [
                        "风险/故障",
                        "风险",
                        "故障"
                    ]),
                    applicability: cellOf(row, [
                        "适用性"
                    ])
                });
            });
        }
    }
    const nfrResponseRows = [];
    const dfxBody = sectionBody(p1, [
        "DFX 设计",
        "DFX设计",
        "NFR/DFX 设计"
    ]);
    if (dfxBody) {
        for (const table of parseAllTables(dfxBody)){
            const headers = table.headers.map((header)=>normalizeTitle(header).toLowerCase());
            if (headers.some((header)=>header.includes("nfr-id") && !header.includes("关联")) && headers.some((header)=>header.includes("设计措施") || header.includes("设计响应"))) {
                for (const row of table.rows){
                    const nfrId = cellOf(row, [
                        "NFR-ID",
                        "NFR"
                    ]);
                    if (!/^NFR-\d{3}$/.test(nfrId)) continue;
                    const response = cellOf(row, [
                        "设计措施",
                        "设计响应",
                        "响应"
                    ]);
                    const verify = cellOf(row, [
                        "验证方式",
                        "验证"
                    ]);
                    const respId = `resp:${nfrId}`;
                    addNode(respId, "DESIGN_RESPONSE", "design-p1", "DFX 设计", {
                        nfrId,
                        response,
                        verification: verify
                    });
                    if (nodeById.has(nfrId)) addEdge("NFR_RESPONSE", nfrId, respId, "EDGE.NFR_RESPONSE");
                    nfrResponseRows.push({
                        nfrId,
                        location: response,
                        source: "design-p1",
                        section: "DFX 设计"
                    });
                }
            } else if (headers.some((header)=>header.includes("维度"))) {
                for (const row of table.rows){
                    const link = cellOf(row, [
                        "关联 NFR-ID 或 RISK-NNN",
                        "关联"
                    ]);
                    for (const nfrId of link.match(/\bNFR-\d{3}\b/g) ?? []){
                        const respId = `resp:${nfrId}`;
                        addNode(respId, "DESIGN_RESPONSE", "design-p1", "DFX 设计", {
                            nfrId
                        });
                        if (nodeById.has(nfrId)) addEdge("NFR_RESPONSE", nfrId, respId, "EDGE.NFR_RESPONSE");
                    }
                    for (const riskId of link.match(/\bRISK-\d{3}\b/g) ?? []){
                        const riskNodeId = `risk:${riskId.replace("RISK-", "")}`;
                        const respId = `resp:risk:${riskId}`;
                        addNode(respId, "DESIGN_RESPONSE", "design-p1", "DFX 设计", {
                            riskId
                        });
                        if (nodeById.has(riskNodeId)) {
                            addEdge("RISK_RESPONSE", riskNodeId, respId, "EDGE.RISK_RESPONSE");
                        }
                    }
                }
            }
        }
    }
    const p2NfrBody = sectionBody(p2, [
        "NFR/DFX 实现",
        "NFR/DFX 实现细化",
        "NFR 实现",
        "DFX 实现"
    ]);
    if (p2NfrBody) {
        const table = parseAllTables(p2NfrBody).find((item)=>item.headers.some((header)=>normalizeTitle(header).toLowerCase().includes("nfr")));
        if (table) {
            for (const row of table.rows){
                const nfrId = cellOf(row, [
                    "NFR-ID",
                    "NFR"
                ]);
                if (!/^NFR-\d{3}$/.test(nfrId)) continue;
                const location = cellOf(row, [
                    "实现位置",
                    "实现位置（MOD-ID/文件路径）"
                ]);
                const verification = cellOf(row, [
                    "验证方式",
                    "测量方式"
                ]);
                const respId = `resp:${nfrId}`;
                addNode(respId, "DESIGN_RESPONSE", "design-p2", "NFR/DFX 实现", {
                    nfrId,
                    location,
                    verification
                });
                if (nodeById.has(nfrId)) addEdge("NFR_RESPONSE", nfrId, respId, "EDGE.NFR_RESPONSE");
                nfrResponseRows.push({
                    nfrId,
                    location,
                    source: "design-p2",
                    section: "NFR/DFX 实现"
                });
            }
        }
    }
    for (const link of nfrResponseRows){
        for (const id of extractDesignIds(link.location)){
            if ([
                "MOD",
                "IF",
                "FIELD",
                "FRAME",
                "UI",
                "FIELD"
            ].includes(designKindOfId(id) ?? "")) {
                addEdge("RESPONSE_IMPL", `resp:${link.nfrId}`, id, "EDGE.RESPONSE_IMPL");
            }
        }
    }
    const contractEntries = registry.entries.filter((entry)=>[
            "FIELD",
            "FRAME",
            "UI"
        ].includes(entry.kind));
    const contractTableRows = [];
    const collectContractRows = (markdown, source, sectionNames)=>{
        for (const name of sectionNames){
            const body = sectionBody(markdown, [
                name
            ]);
            if (!body) continue;
            for (const table of parseAllTables(body)){
                const isContract = table.headers.some((header)=>normalizeTitle(header).toLowerCase().includes("契约项id")) || table.headers.some((header)=>normalizeTitle(header).toLowerCase() === "id") && table.headers.some((header)=>normalizeTitle(header).includes("生产端"));
                if (!isContract) continue;
                for (const row of table.rows){
                    const id = tableCell(row, "契约项ID").trim() || tableCell(row, "ID").trim();
                    if (!id) continue;
                    contractTableRows.push({
                        row,
                        source,
                        section: name
                    });
                    if (/^FG-\d{3}$/.test(id)) {
                        addNode(id, "FRAME_GROUP", source, name, {
                            ...row
                        });
                    }
                }
            }
        }
    };
    if (input.mode === "simple") {
        collectContractRows(simple, "simple-design", [
            "设计要点",
            "设计概要"
        ]);
    } else {
        collectContractRows(p2, "design-p2", [
            "接口契约字段与界面元素清单",
            "接口契约字段与界面元素",
            "接口契约字段",
            "契约字段与界面元素",
            "契约清单"
        ]);
    }
    const parentIdsOf = (row)=>{
        const text = cellOf(row, [
            "所属接口/帧/界面",
            "所属接口",
            "所属帧",
            "所属界面",
            "父接口",
            "父"
        ]) || "";
        const ids = [
            ...extractDesignIds(text),
            ...text.match(/\bFG-\d{3}\b/g) ?? []
        ];
        return [
            ...new Set(ids)
        ];
    };
    const hasParentColumn = (row)=>Object.keys(row).some((key)=>/(所属|父接口|^父$)/.test(key));
    const simpleSkipsParent = input.mode === "simple";
    for (const entry of contractEntries){
        if (entry.kind !== "FIELD" && entry.kind !== "FRAME") continue;
        if (simpleSkipsParent && !hasParentColumn(entry.row ?? {})) continue;
        const parentIds = parentIdsOf(entry.row ?? {});
        if (parentIds.length === 0) {
            emit({
                code: "ERR-DES-021",
                detail: `契约项 ${entry.id} 缺少父引用（所属接口/帧/界面）。`,
                location: entry.section
            });
            continue;
        }
        if (parentIds.length > 1) {
            emit({
                code: "ERR-DES-021",
                detail: `契约项 ${entry.id} 必须恰好有一个父引用（当前：${parentIds.join("、")}）。`,
                location: entry.section
            });
            continue;
        }
        const parent = parentIds[0];
        const parentKind = designKindOfId(parent);
        const allowed = [
            "IF"
        ];
        if (parent.startsWith("FG-")) {
            if (entry.kind !== "FRAME") {
                emit({
                    code: "ERR-DES-020",
                    detail: `契约项 ${entry.id}（${entry.kind}）不能挂在帧组 ${parent} 下。`,
                    location: entry.section,
                    hard: true
                });
            } else if (!nodeById.has(parent)) {
                emit({
                    code: "ERR-DES-021",
                    detail: `帧字段 ${entry.id} 引用了未声明的帧组 ${parent}。`,
                    location: entry.section
                });
            } else {
                addEdge("FRAME_PARENT", entry.id, parent, "EDGE.FRAME_PARENT.exactly1");
            }
            continue;
        }
        if (!parentKind || !allowed.includes(parentKind)) {
            emit({
                code: "ERR-DES-020",
                detail: `契约项 ${entry.id} 的父引用 ${parent} 类型错误（${entry.kind} 允许 ${allowed.join("/")}）。`,
                location: entry.section,
                hard: true
            });
            continue;
        }
        if (!nodeById.has(parent)) {
            emit({
                code: "ERR-DES-021",
                detail: `契约项 ${entry.id} 的父引用 ${parent} 未声明。`,
                location: entry.section
            });
            continue;
        }
        addEdge(entry.kind === "FIELD" ? "FIELD_IF" : "FRAME_PARENT", entry.id, parent, "EDGE.FIELD_IF.exactly1");
    }
    for (const entry of registry.entries){
        if (entry.kind !== "IF") continue;
        const model = parseIfErrorModel(cellOf(entry.row ?? {}, [
            "错误模型"
        ]));
        for (const branch of model.entries){
            const branchId = `err:${entry.id}/${branch.code}`;
            addNode(branchId, "ERRBRANCH", entry.source, entry.section, {
                ifId: entry.id,
                code: branch.code,
                type: branch.type ?? "",
                when: branch.when ?? "",
                retry: branch.retry ?? "",
                caller: branch.caller ?? ""
            });
            addEdge("ERR_IF", branchId, entry.id, "EDGE.ERR_IF.exactly1");
            for (const negative of branch.negative){
                if (nodeById.has(negative)) {
                    addEdge("ERR_NEGATIVE", branchId, negative, "EDGE.ERR_NEGATIVE.atLeast1");
                } else {
                    emit({
                        code: "ERR-DES-025",
                        detail: `错误分支 ${entry.id}/${branch.code} 引用的负向用例 ${negative} 不存在。`,
                        location: entry.section,
                        hard: true
                    });
                }
            }
            if (branch.negative.length === 0) {
                emit({
                    code: "ERR-DES-025",
                    detail: `错误分支 ${entry.id}/${branch.code} 未映射 WB/DTC 负向用例。`,
                    location: entry.section
                });
            }
        }
    }
    const entriesByKind = new Map();
    for (const entry of registry.entries){
        if (!entriesByKind.has(entry.kind)) entriesByKind.set(entry.kind, []);
        entriesByKind.get(entry.kind).push(entry);
    }
    const expectedKindForRef = {
        FP: [
            "REQ"
        ],
        TP: [
            "FP"
        ],
        MOD: [
            "FP"
        ],
        IF: [
            "MOD"
        ],
        WB: [
            "MOD"
        ],
        DTC: [
            "TP"
        ],
        UI: [
            "FIELD",
            "FRAME"
        ]
    };
    const edgeKindFor = {
        FP: "FP_REQ",
        TP: "TP_FP",
        MOD: "MOD_FP",
        IF: "IF_MOD",
        WB: "WB_MOD",
        DTC: "DTC_TP",
        UI: "UI_FIELD_FRAME"
    };
    const edgeRuleFor = {
        FP: "EDGE.FP_REQ.atLeast1",
        TP: "EDGE.TP_FP.atLeast1",
        MOD: "EDGE.MOD_FP.atLeast1",
        IF: "EDGE.IF_MOD.exactly1",
        WB: "EDGE.WB_MOD.atLeast1",
        DTC: "EDGE.DTC_TP.atLeast1",
        UI: "EDGE.UI_FIELD_FRAME.atLeast1"
    };
    for (const entry of registry.entries){
        if (simpleSkipsParent && input.mode === "simple" && entry.kind === "MOD") continue;
        const expected = expectedKindForRef[entry.kind];
        if (!expected) continue;
        for (const ref of entry.refs){
            const kind = designKindOfId(ref);
            if (!kind || !expected.includes(kind)) {
                emit({
                    code: "ERR-DES-020",
                    detail: `${entry.kind} ${entry.id} 引用了 ${ref}（类型 ${kind ?? "未知"} 错误；允许 ${expected.join("/")}）。`,
                    location: entry.section,
                    hard: true
                });
                continue;
            }
            if (nodeById.has(ref)) {
                addEdge(edgeKindFor[entry.kind], entry.id, ref, edgeRuleFor[entry.kind]);
            } else {
                emit({
                    code: "ERR-DES-021",
                    detail: `${entry.kind} ${entry.id} 引用的设计条目 ${ref} 未声明。`,
                    location: entry.section,
                    ...entry.kind === "UI" ? {
                        hard: true
                    } : {}
                });
            }
        }
        if (entry.kind === "UI") {
            const fieldCell = cellOf(entry.row ?? {}, [
                "接口字段/帧字段",
                "字段",
                "接口字段",
                "帧字段"
            ]);
            const staticDeclared = /^静态\s*[:：]\s*\S{4,}/.test(fieldCell);
            if (entry.refs.length === 0 && !staticDeclared) {
                emit({
                    code: "ERR-DES-021",
                    detail: `UI ${entry.id} 未引用任何 FIELD/FRAME；静态界面须写「静态：<具体理由>」。`,
                    location: entry.section
                });
            }
        }
    }
    const requireParent = (kind, edgeKind, requiredBy)=>{
        for (const entry of entriesByKind.get(kind) ?? []){
            const has = edges.some((edge)=>edge.kind === edgeKind && edge.from === entry.id);
            if (!has) {
                emit({
                    code: "ERR-DES-021",
                    detail: `${kind} ${entry.id} 缺少父引用/未关联上游条目（${edgeRuleFor[kind] ?? requiredBy}）。`,
                    location: entry.section
                });
            }
        }
    };
    if (input.mode !== "simple") {
        requireParent("FP", "FP_REQ", "EDGE.FP_REQ.atLeast1");
        requireParent("TP", "TP_FP", "EDGE.TP_FP.atLeast1");
        requireParent("MOD", "MOD_FP", "EDGE.MOD_FP.atLeast1");
        requireParent("IF", "IF_MOD", "EDGE.IF_MOD.exactly1");
        requireParent("DTC", "DTC_TP", "EDGE.DTC_TP.atLeast1");
    } else {
        requireParent("FP", "FP_REQ", "EDGE.FP_REQ.atLeast1");
        requireParent("TP", "TP_FP", "EDGE.TP_FP.atLeast1");
    }
    if (input.mode !== "simple") {
        for (const wb of entriesByKind.get("WB") ?? []){
            if (!edges.some((edge)=>edge.kind === "WB_MOD" && edge.from === wb.id)) {
                emit({
                    code: "ERR-DES-021",
                    detail: `白盒用例 ${wb.id} 未关联任何模块。`,
                    location: wb.section
                });
            }
        }
        const wbByMod = new Map();
        for (const edge of edges.filter((item)=>item.kind === "WB_MOD")){
            if (!wbByMod.has(edge.to)) wbByMod.set(edge.to, []);
            wbByMod.get(edge.to).push(edge.from);
        }
        const stateModules = new Set();
        for (const item of stateSections){
            const body = sectionBody(item.markdown, item.names);
            if (!body) continue;
            const parsed = parseStateTable(body);
            for (const row of parsed.rows){
                for (const id of extractDesignIds(row.module ?? ""))stateModules.add(id);
            }
        }
        const contractModules = new Set();
        for (const entry of contractEntries){
            if (entry.kind !== "FIELD" && entry.kind !== "FRAME") continue;
            for (const column of [
                "生产端",
                "传输/承载",
                "消费端"
            ]){
                for (const id of extractDesignIds(cellOf(entry.row ?? {}, [
                    column
                ]))){
                    if (designKindOfId(id) === "MOD") contractModules.add(id);
                }
            }
        }
        const ifsByMod = new Map();
        for (const ifEntry of entriesByKind.get("IF") ?? []){
            for (const mod of ifEntry.refs){
                if (!ifsByMod.has(mod)) ifsByMod.set(mod, []);
                ifsByMod.get(mod).push(ifEntry);
            }
        }
        for (const mod of entriesByKind.get("MOD") ?? []){
            if (wbByMod.has(mod.id)) continue;
            const row = mod.row ?? {};
            const policy = cellOf(row, [
                "白盒测试策略",
                "白盒策略"
            ]);
            const exemption = /^无独立\s*WB\s*[:：]\s*(.+)$/.exec(policy.trim());
            if (exemption) {
                const reason = exemption[1].trim();
                let highRisk = false;
                const reasons = [];
                if (reason.length < 8 || isPlaceholderCell(reason)) {
                    emit({
                        code: "ERR-DES-060",
                        detail: `模块 ${mod.id} 的「无独立 WB」理由缺失、占位或过短（需 ≥8 字并说明为何无分支/逻辑）。`,
                        location: mod.section
                    });
                    continue;
                }
                for (const ifEntry of ifsByMod.get(mod.id) ?? []){
                    const model = parseIfErrorModel(cellOf(ifEntry.row ?? {}, [
                        "错误模型"
                    ]));
                    const codes = cellOf(ifEntry.row ?? {}, [
                        "错误码"
                    ]).trim();
                    if (model.entries.length > 0 || codes && !/^无/.test(codes) && codes.length > 0) {
                        highRisk = true;
                        reasons.push(`承担接口 ${ifEntry.id} 的错误分支`);
                    }
                }
                if (contractModules.has(mod.id)) {
                    highRisk = true;
                    reasons.push("是契约端点（生产/承载/消费端）");
                }
                if (stateModules.has(mod.id)) {
                    highRisk = true;
                    reasons.push("拥有状态迁移");
                }
                const entryCell = cellOf(row, [
                    "入口/导出",
                    "入口",
                    "导出"
                ]);
                if (/(router|route|handler|command|cli|app\.|GET\s+\/|POST\s+\/)/i.test(entryCell)) {
                    highRisk = true;
                    reasons.push("入口/导出是路由/命令处理器");
                }
                if (highRisk) {
                    emit({
                        code: "ERR-DES-060",
                        detail: `模块 ${mod.id} 不允许「无独立 WB」豁免：${reasons.join("；")}。高风险模块必须有独立白盒用例。`,
                        location: mod.section
                    });
                }
                continue;
            }
            if (policy.trim() && !/^独立\s*WB/.test(policy.trim())) {
                emit({
                    code: "ERR-DES-060",
                    detail: `模块 ${mod.id} 的「白盒测试策略」非法「${policy}」；只能是「独立 WB」或「无独立 WB：<理由>」。`,
                    location: mod.section
                });
                continue;
            }
            emit({
                code: "ERR-DES-021",
                detail: `模块 ${mod.id} 没有被任何白盒用例覆盖（纯转发/声明式模块可在「白盒测试策略」写「无独立 WB：<理由>」）。`,
                location: mod.section
            });
        }
        if (hasP2) {
            for (const tp of entriesByKind.get("TP") ?? []){
                if (!edges.some((edge)=>edge.kind === "DTC_TP" && edge.to === tp.id)) {
                    emit({
                        code: "ERR-DES-021",
                        detail: `测试点 ${tp.id} 没有被任何功能用例 DTC 覆盖。`,
                        location: tp.section
                    });
                }
            }
        }
    }
    if (input.mode !== "simple") {
        for (const fp of entriesByKind.get("FP") ?? []){
            if (!edges.some((edge)=>edge.kind === "TP_FP" && edge.to === fp.id)) {
                emit({
                    code: "ERR-DES-021",
                    detail: `功能点 ${fp.id} 没有被任何测试点 TP 覆盖。`,
                    location: fp.section
                });
            }
            if (hasP2 && !edges.some((edge)=>edge.kind === "MOD_FP" && edge.to === fp.id)) {
                emit({
                    code: "ERR-DES-021",
                    detail: `功能点 ${fp.id} 没有被任何模块 MOD 覆盖。`,
                    location: fp.section
                });
            }
        }
        for (const req of entriesByKind.get("REQ") ?? []){
            if (!edges.some((edge)=>edge.kind === "FP_REQ" && edge.to === req.id)) {
                emit({
                    code: "ERR-DES-021",
                    detail: `需求 ${req.id} 没有被任何功能点 FP 覆盖。`,
                    location: req.section
                });
            }
        }
    }
    for (const cycleIssue of detectParentCycles(nodes, edges)){
        emit(cycleIssue);
    }
    const counts = Object.fromEntries(ALL_NODE_KINDS.map((kind)=>[
            kind,
            nodes.filter((node)=>node.kind === kind).length
        ]));
    const inputHashes = {};
    if (input.clarificationMarkdown) inputHashes.clarification = sha256(input.clarificationMarkdown);
    if (input.p1Markdown) inputHashes.p1 = sha256(input.p1Markdown);
    if (input.p2Markdown) inputHashes.p2 = sha256(input.p2Markdown);
    if (input.simpleDesignMarkdown) inputHashes.simple = sha256(input.simpleDesignMarkdown);
    const digest = sha256(JSON.stringify({
        nodes: nodes.map((node)=>({
                id: node.id,
                kind: node.kind,
                contentHash: node.contentHash
            })).sort((a, b)=>a.id.localeCompare(b.id)),
        edges: edges.map((edge)=>({
                kind: edge.kind,
                from: edge.from,
                to: edge.to
            })).sort((a, b)=>`${a.kind}${a.from}${a.to}`.localeCompare(`${b.kind}${b.from}${b.to}`)),
        files: registry.files.map((file)=>({
                path: file.path,
                kind: file.kind
            })).sort((a, b)=>a.path.localeCompare(b.path)),
        inputHashes
    }));
    return {
        schemaVersion: 1,
        mode: input.mode,
        legacy,
        nodes,
        edges,
        files: registry.files,
        invalidFiles: registry.invalidFiles ?? [],
        registry,
        errors,
        warnings,
        counts,
        inputHashes,
        digest
    };
}
export function designRegistryFromGraph(graph) {
    return graph.registry;
}
export function detectParentCycles(nodes, edges) {
    const issues = [];
    const adjacency = new Map();
    for (const edge of edges){
        if (!PARENT_EDGE_KINDS.includes(edge.kind)) continue;
        if (!adjacency.has(edge.from)) adjacency.set(edge.from, []);
        adjacency.get(edge.from).push(edge.to);
    }
    const visiting = new Set();
    const visited = new Set();
    const stack = [];
    const walk = (nodeId)=>{
        if (visited.has(nodeId)) return;
        if (visiting.has(nodeId)) {
            const index = stack.indexOf(nodeId);
            const cycle = [
                ...stack.slice(index),
                nodeId
            ].join(" → ");
            issues.push({
                code: "ERR-DES-022",
                detail: `父子引用出现环：${cycle}。`,
                location: "design-graph",
                hard: true
            });
            return;
        }
        visiting.add(nodeId);
        stack.push(nodeId);
        for (const next of adjacency.get(nodeId) ?? [])walk(next);
        stack.pop();
        visiting.delete(nodeId);
        visited.add(nodeId);
    };
    for (const node of nodes)walk(node.id);
    return issues;
}
export function deriveTraceability(graph) {
    const grouped = new Map();
    for (const edge of graph.edges){
        const key = `${edge.from}\u0000${edge.requiredBy}`;
        if (!grouped.has(key)) grouped.set(key, {
            from: edge.from,
            rule: edge.requiredBy,
            to: []
        });
        const item = grouped.get(key);
        if (!item.to.includes(edge.to)) item.to.push(edge.to);
    }
    return [
        ...grouped.values()
    ];
}
export function deriveFileReconciliation(graph) {
    return graph.files;
}
export function deriveTestCoverage(graph, plan) {
    const map = new Map();
    for (const row of plan.designCoverage ?? []){
        if (!map.has(row.entryId)) map.set(row.entryId, new Set());
        map.get(row.entryId).add(row.tc);
    }
    return graph.nodes.filter((node)=>[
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
        ].includes(node.kind)).map((node)=>({
            entryId: node.id,
            kind: node.kind,
            tc: [
                ...map.get(node.id) ?? []
            ].sort()
        }));
}
export function diffDesignGraphs(prev, next) {
    const prevNodes = new Map((prev?.nodes ?? []).map((node)=>[
            node.id,
            node
        ]));
    const nextNodes = new Map(next.nodes.map((node)=>[
            node.id,
            node
        ]));
    const added = [];
    const removed = [];
    const changed = [];
    for (const [id, node] of nextNodes){
        const prior = prevNodes.get(id);
        if (!prior) added.push(id);
        else if (prior.contentHash !== node.contentHash || prior.kind !== node.kind) changed.push(id);
    }
    for (const [id, node] of prevNodes){
        if (nextNodes.has(id)) continue;
        removed.push(id);
    }
    added.sort();
    removed.sort();
    changed.sort();
    const removedDownstream = [];
    for (const id of removed){
        const referrers = new Set();
        for (const edge of prev?.edges ?? []){
            if (edge.to === id && edge.from !== id) referrers.add(edge.from);
            if (edge.from === id && edge.to !== id) referrers.add(edge.to);
        }
        for (const node of next.nodes){
            if (node.attrs.refs?.split(",").includes(id)) referrers.add(node.id);
        }
        const priorNode = prevNodes.get(id);
        removedDownstream.push({
            nodeId: id,
            referrers: [
                ...referrers
            ].sort(),
            sourceArtifact: priorNode ? priorNode.source : "unknown",
            note: referrers.size > 0 ? `删除 ${id} 影响下游：${[
                ...referrers
            ].join("、")}` : `删除 ${id} 无下游引用`
        });
    }
    return {
        added,
        removed,
        changed,
        removedDownstream
    };
}
