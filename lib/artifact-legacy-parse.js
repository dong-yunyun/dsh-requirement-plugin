import { findSection, normalizeTitle, parseAllTables, parseFirstTable, parseSections, tableCell } from "./util.js";
import { formatBuildToolchainSection, formatOutOfScopeRow } from "./artifact-format.js";
function text(markdown, names) {
    return findSection(markdown, names)?.body ?? "";
}
function firstTable(markdown, names) {
    const section = findSection(markdown, names);
    return section ? parseFirstTable(section.body) : undefined;
}
function tokens(value, prefix) {
    return [
        ...new Set([
            ...value.matchAll(new RegExp(`\\b${prefix}-\\d{3}\\b`, "g"))
        ].map((m)=>m[0]))
    ].sort();
}
function designTokens(value) {
    return [
        ...new Set([
            ...value.matchAll(/\b(REQ|FP|TP|MOD|IF|WB|DTC|FIELD|FRAME|UI|NFR)-\d{3}\b/g)
        ].map((m)=>`${m[1]}-${m[2]}`))
    ].sort();
}
function cleanCell(value) {
    const textValue = String(value ?? "").trim();
    return /^(—|-|无|n\/a)$/i.test(textValue) ? "" : textValue;
}
function parseRequirementRows(markdown) {
    const sections = parseSections(markdown).filter((section)=>section.normalized.includes("功能需求") || section.normalized.includes("基线") && section.normalized.includes("需求"));
    const rows = [];
    for (const section of sections){
        for (const table of parseAllTables(section.body)){
            if (!table.headers.some((h)=>normalizeTitle(h) === "ID") || !table.headers.some((h)=>/功能描述|描述/.test(normalizeTitle(h)) || normalizeTitle(h).includes("验收标准"))) {
                continue;
            }
            for (const row of table.rows){
                const id = tableCell(row, "ID").trim();
                if (!id) continue;
                rows.push({
                    id,
                    description: tableCell(row, "功能描述") || tableCell(row, "描述"),
                    acceptance: tableCell(row, "验收标准"),
                    priority: tableCell(row, "优先级")
                });
            }
        }
    }
    return rows;
}
function parseAcceptanceSemantics(markdown) {
    const table = firstTable(markdown, [
        "验收口径语义",
        "验收判定语义"
    ]);
    if (!table) return [];
    return table.rows.map((row)=>{
        const sourceHeader = table.headers.find((header)=>{
            const name = header.replace(/\s/g, "");
            return name.includes("来源") && !name.includes("凭证");
        });
        const refHeader = table.headers.find((header)=>header.replace(/\s/g, "").includes("来源凭证"));
        return {
            reqId: tableCell(row, "REQ").trim(),
            entry: tableCell(row, "判定入口").trim(),
            boundary: tableCell(row, "边界条件").trim(),
            counterexample: tableCell(row, "反证条件").trim(),
            thresholdOwner: tableCell(row, "阈值归属").trim(),
            ...sourceHeader ? {
                source: (row[sourceHeader] ?? "").trim()
            } : {},
            ...refHeader ? {
                sourceRef: (row[refHeader] ?? "").trim()
            } : {}
        };
    }).filter((row)=>row.reqId);
}
function parseConstraints(markdown) {
    const table = firstTable(markdown, [
        "约束继承与新增",
        "约束继承与新增分区"
    ]);
    if (!table) return [];
    const hasKey = table.headers.some((h)=>normalizeTitle(h).includes(normalizeTitle("接受项键")));
    return table.rows.map((row)=>{
        const constraint = tableCell(row, "约束").trim();
        const classification = tableCell(row, "分类").trim();
        const source = tableCell(row, "来源/依据").trim() || tableCell(row, "来源").trim() || tableCell(row, "依据").trim();
        const key = hasKey ? cleanCell(tableCell(row, "接受项键")) : "";
        return {
            constraint,
            classification,
            source,
            ...key ? {
                acceptanceKey: key
            } : {}
        };
    }).filter((row)=>row.constraint);
}
function parseOutOfScope(markdown) {
    const body = text(markdown, [
        "范围外",
        "范围外（明确不做）",
        "明确不做"
    ]);
    const lines = body.replace(/\r\n/g, "\n").split("\n").map((line)=>line.trim()).filter((line)=>line.length > 0 && !line.startsWith(">"));
    const bullets = lines.filter((line)=>/^([-*+]|\d+[.)])\s+/.test(line));
    const source = bullets.length > 0 ? bullets : lines.filter((line)=>!line.startsWith("|"));
    return source.map((line)=>line.replace(/^([-*+]|\d+[.)])\s+/, "").trim()).filter(Boolean).map((line)=>({
            item: line
        }));
}
function parseNfrRows(markdown, kind) {
    const table = firstTable(markdown, kind === "clarification" ? [
        "非功能指标",
        "非功能约束",
        "非功能需求"
    ] : [
        "NFR 与设计响应",
        "NFR 指标与设计响应",
        "非功能指标",
        "NFR 分析"
    ]);
    if (!table) return [];
    const hasId = table.headers.some((h)=>{
        const value = normalizeTitle(h).toLowerCase().replace(/[\s_-]/g, "");
        return value === "nfrid" || value === "nfr编号" || value === "nfrmetricid" || value === "nfr指标id";
    });
    const idKey = hasId ? table.headers.find((h)=>{
        const value = normalizeTitle(h).toLowerCase().replace(/[\s_-]/g, "");
        return value === "nfrid" || value === "nfr编号" || value === "nfrmetricid" || value === "nfr指标id";
    }) : undefined;
    return table.rows.map((row)=>{
        const nfrId = idKey ? row[idKey]?.trim() ?? "" : "";
        return {
            ...nfrId ? {
                nfrId
            } : {},
            category: tableCell(row, "类别").trim(),
            indicator: tableCell(row, "指标").trim(),
            target: tableCell(row, "目标值").trim(),
            measure: tableCell(row, "测量方法").trim(),
            applicability: tableCell(row, "适用性/理由").trim() || tableCell(row, "适用性").trim() || tableCell(row, "理由").trim(),
            priority: tableCell(row, "优先级").trim()
        };
    });
}
function parseUiElements(markdown) {
    const sections = parseSections(markdown).filter((section)=>section.normalized.includes("界面") || section.normalized.includes("线框") || section.normalized.includes("低保真"));
    for (const section of sections){
        for (const table of parseAllTables(section.body)){
            if (!table.headers.some((h)=>normalizeTitle(h).includes("元素ID") || normalizeTitle(h).includes("元素"))) {
                continue;
            }
            const rows = table.rows.map((row)=>({
                    id: tableCell(row, "元素ID").trim() || tableCell(row, "元素").trim() || tableCell(row, "ID").trim(),
                    region: tableCell(row, "区域").trim(),
                    requiredElements: tableCell(row, "必需元素").trim(),
                    states: tableCell(row, "状态").trim(),
                    path: tableCell(row, "操作路径").trim() || tableCell(row, "路径").trim(),
                    viewport: tableCell(row, "目标视口").trim() || tableCell(row, "视口").trim()
                })).filter((row)=>/^UI-\d{3}$/.test(row.id));
            if (rows.length > 0) return rows;
        }
    }
    return undefined;
}
function parseIsUi(markdown) {
    const declared = /界面类需求\s*[：:]\s*(是|否)/.exec(markdown);
    if (declared) return declared[1] === "是";
    return undefined;
}
function parseClarification(markdown) {
    const isUiRequirement = parseIsUi(markdown);
    const uiElements = parseUiElements(markdown);
    return {
        ...isUiRequirement !== undefined ? {
            isUiRequirement
        } : {},
        requirements: parseRequirementRows(markdown),
        outOfScope: parseOutOfScope(markdown),
        acceptanceSemantics: parseAcceptanceSemantics(markdown),
        constraints: parseConstraints(markdown),
        nfr: parseNfrRows(markdown, "clarification"),
        ...uiElements ? {
            ui: {
                elements: uiElements
            }
        } : {}
    };
}
function parseSimpleDesign(markdown) {
    const isUiRequirement = parseIsUi(markdown);
    const fpTable = parseAllTables(text(markdown, [
        "设计要点",
        "设计概要"
    ])).find((table)=>table.headers.some((h)=>normalizeTitle(h) === "ID") && table.headers.some((h)=>normalizeTitle(h).includes("测试点")));
    const fps = (fpTable?.rows ?? []).map((row)=>({
            id: tableCell(row, "ID").trim(),
            name: tableCell(row, "名称").trim(),
            req: tableCell(row, "对应REQ").trim(),
            tps: tableCell(row, "测试点").trim()
        })).filter((row)=>row.id);
    const modTable = parseAllTables(text(markdown, [
        "设计要点",
        "设计概要"
    ])).find((table)=>(table.headers.some((h)=>normalizeTitle(h).includes("模块ID")) || table.headers.some((h)=>normalizeTitle(h) === "ID") && table.headers.some((h)=>normalizeTitle(h) === "职责")) && table.headers.some((h)=>/文件|路径/.test(normalizeTitle(h))));
    const mods = (modTable?.rows ?? []).map((row)=>({
            id: tableCell(row, "模块ID").trim() || tableCell(row, "ID").trim(),
            path: /文件/.test(tableCell(row, "文件路径")) ? "" : "",
            responsibility: tableCell(row, "职责").trim()
        })).map((row, index)=>({
            ...row,
            path: tableCell((modTable?.rows ?? [])[index], "文件/路径").trim() || tableCell((modTable?.rows ?? [])[index], "路径").trim() || tableCell((modTable?.rows ?? [])[index], "文件路径").trim() || tableCell((modTable?.rows ?? [])[index], "文件").trim()
        })).filter((row)=>row.id);
    const contractTable = parseAllTables(text(markdown, [
        "设计要点",
        "设计概要"
    ])).find((table)=>table.headers.some((h)=>normalizeTitle(h).includes("契约项ID")) || table.headers.some((h)=>normalizeTitle(h) === "ID") && table.headers.some((h)=>normalizeTitle(h) === "类型") && table.headers.some((h)=>/生产端|消费端/.test(normalizeTitle(h))));
    const contracts = (contractTable?.rows ?? []).map(parseContractRow).filter(Boolean);
    const uiElements = parseUiElements(markdown);
    return {
        ...isUiRequirement !== undefined ? {
            isUiRequirement
        } : {},
        requirements: parseRequirementRows(markdown),
        outOfScope: parseOutOfScope(markdown),
        acceptanceSemantics: parseAcceptanceSemantics(markdown),
        constraints: parseConstraints(markdown),
        nfr: parseNfrRows(markdown, "simple-design"),
        fps,
        mods,
        contracts,
        ...uiElements ? {
            ui: {
                elements: uiElements
            }
        } : {}
    };
}
function parseContractRow(row) {
    const id = tableCell(row, "契约项ID").trim() || tableCell(row, "ID").trim();
    if (!id) return undefined;
    return {
        id,
        kind: tableCell(row, "类型").trim(),
        name: tableCell(row, "名称").trim(),
        producer: tableCell(row, "生产端").trim(),
        carrier: tableCell(row, "传输/承载").trim() || tableCell(row, "传输帧").trim() || tableCell(row, "传输").trim(),
        consumer: tableCell(row, "消费端").trim()
    };
}
function parseP1(markdown) {
    const fpTable = firstTable(markdown, [
        "功能点分解"
    ]);
    const fps = (fpTable?.rows ?? []).map((row)=>({
            id: tableCell(row, "ID").trim(),
            req: tableCell(row, "对应REQ").trim(),
            name: tableCell(row, "名称").trim(),
            description: tableCell(row, "描述").trim(),
            acceptance: tableCell(row, "验收标准").trim()
        })).filter((row)=>row.id);
    const tpTable = firstTable(markdown, [
        "功能测试点"
    ]);
    const tps = (tpTable?.rows ?? []).map((row)=>({
            id: tableCell(row, "ID").trim(),
            fp: tableCell(row, "对应FP").trim()
        })).filter((row)=>row.id);
    const nfrTable = firstTable(markdown, [
        "DFX 设计",
        "DFX设计",
        "NFR/DFX 设计"
    ])?.rows;
    const dfxSection = findSection(markdown, [
        "DFX 设计",
        "DFX设计",
        "NFR/DFX 设计"
    ]);
    const responseTable = dfxSection ? parseAllTables(dfxSection.body).find((table)=>table.headers.some((h)=>{
            const header = normalizeTitle(h);
            return header.includes("nfr-id") && !header.includes("关联") || header === "指标";
        }) && table.headers.some((h)=>/设计措施|设计响应|响应/.test(normalizeTitle(h))) && table.headers.some((h)=>/验证/.test(normalizeTitle(h)))) : undefined;
    const nfrDesign = (responseTable?.rows ?? []).map((row)=>({
            nfrId: tableCell(row, "NFR-ID").trim() || undefined,
            indicator: tableCell(row, "指标").trim() || undefined,
            response: tableCell(row, "设计措施").trim() || tableCell(row, "设计响应").trim() || tableCell(row, "响应").trim(),
            verification: tableCell(row, "验证方式").trim() || tableCell(row, "验证").trim()
        }));
    void nfrTable;
    return {
        fps,
        tps,
        constraints: parseConstraints(markdown),
        nfrDesign
    };
}
function parseP2(markdown) {
    const modTable = firstTable(markdown, [
        "模块与文件清单"
    ]);
    const mods = (modTable?.rows ?? []).map((row)=>({
            id: tableCell(row, "ID").trim(),
            path: tableCell(row, "路径").trim(),
            fp: tableCell(row, "对应FP").trim(),
            responsibility: tableCell(row, "职责").trim()
        })).filter((row)=>row.id);
    const ifTable = firstTable(markdown, [
        "接口设计"
    ]);
    const ifs = (ifTable?.rows ?? []).map((row)=>({
            id: tableCell(row, "ID").trim(),
            module: tableCell(row, "模块").trim(),
            signature: tableCell(row, "签名").trim(),
            input: tableCell(row, "入参").trim(),
            output: tableCell(row, "出参").trim(),
            errorCodes: tableCell(row, "错误码").trim()
        })).filter((row)=>row.id);
    const wbTable = firstTable(markdown, [
        "白盒测试设计"
    ]);
    const wbs = (wbTable?.rows ?? []).map((row)=>({
            id: tableCell(row, "ID").trim(),
            module: tableCell(row, "模块").trim(),
            cover: tableCell(row, "覆盖点").trim(),
            method: tableCell(row, "方法").trim(),
            expected: tableCell(row, "预期").trim()
        })).filter((row)=>row.id);
    const dtcTable = firstTable(markdown, [
        "功能测试设计",
        "功能测试设计（开发视角）"
    ]);
    const dtcs = (dtcTable?.rows ?? []).map((row)=>({
            id: tableCell(row, "ID").trim(),
            tp: tableCell(row, "对应TP").trim(),
            precondition: tableCell(row, "前置").trim(),
            steps: tableCell(row, "步骤").trim(),
            expected: tableCell(row, "预期").trim()
        })).filter((row)=>row.id);
    const contractSection = findSection(markdown, [
        "接口契约字段与界面元素清单",
        "接口契约字段与界面元素",
        "接口契约字段",
        "契约字段与界面元素",
        "契约清单"
    ]);
    const contracts = [];
    if (contractSection) {
        for (const table of parseAllTables(contractSection.body)){
            if (!(table.headers.some((h)=>normalizeTitle(h).includes("契约项ID")) || table.headers.some((h)=>normalizeTitle(h) === "ID") && table.headers.some((h)=>/生产端|消费端/.test(normalizeTitle(h))))) {
                continue;
            }
            for (const row of table.rows){
                const contract = parseContractRow(row);
                if (contract) contracts.push(contract);
            }
        }
    }
    const mappingSection = findSection(markdown, [
        "界面元素映射"
    ]);
    const uiMapping = (mappingSection ? parseAllTables(mappingSection.body) : []).flatMap((table)=>table.rows.map((row)=>({
                id: tableCell(row, "元素ID").trim() || tableCell(row, "元素").trim() || tableCell(row, "ID").trim(),
                area: tableCell(row, "区域").trim(),
                selector: tableCell(row, "选择器").trim() || tableCell(row, "DOM").trim() || tableCell(row, "CSS").trim(),
                file: tableCell(row, "文件").trim() || tableCell(row, "文件路径").trim() || tableCell(row, "实现文件").trim(),
                field: tableCell(row, "字段").trim() || tableCell(row, "接口字段").trim() || tableCell(row, "帧字段").trim(),
                state: tableCell(row, "状态").trim()
            })).filter((row)=>row.id));
    const deliverySection = findSection(markdown, [
        "交付文件清单"
    ]);
    const deliveryFiles = (deliverySection ? parseAllTables(deliverySection.body) : []).flatMap((table)=>table.rows.map((row)=>({
                path: tableCell(row, "文件路径").trim() || tableCell(row, "路径").trim() || tableCell(row, "文件").trim(),
                responsibility: tableCell(row, "职责").trim(),
                elements: tableCell(row, "对应元素").trim() || tableCell(row, "对应元素/区域").trim() || tableCell(row, "对应区域").trim() || tableCell(row, "区域").trim()
            })).filter((row)=>row.path));
    const implSection = findSection(markdown, [
        "NFR/DFX 实现",
        "NFR 实现",
        "DFX 实现"
    ]);
    const implTable = implSection ? parseAllTables(implSection.body).find((table)=>table.headers.some((h)=>normalizeTitle(h).includes("NFR-ID") || normalizeTitle(h) === "指标")) : undefined;
    const nfrImplementation = (implTable?.rows ?? []).map((row)=>({
            nfrId: tableCell(row, "NFR-ID").trim(),
            indicator: tableCell(row, "指标").trim(),
            implementation: tableCell(row, "实现机制").trim() || tableCell(row, "实现措施").trim() || tableCell(row, "实现位置").trim(),
            location: tableCell(row, "实现位置").trim(),
            interfaceConfig: tableCell(row, "接口/配置").trim(),
            degradation: tableCell(row, "失败/降级行为").trim() || tableCell(row, "失败/降级").trim(),
            verification: tableCell(row, "验证方式").trim()
        }));
    return {
        mods,
        ifs,
        wbs,
        dtcs,
        contracts,
        uiMapping,
        deliveryFiles,
        constraints: parseConstraints(markdown),
        nfrImplementation
    };
}
function parseTestPlan(markdown) {
    const caseTable = firstTable(markdown, [
        "测试用例"
    ]);
    const cases = (caseTable?.rows ?? []).map((row)=>{
        const ref = tableCell(row, "对应TP/REQ") || tableCell(row, "对应TP/REQ/FP");
        return {
            id: tableCell(row, "ID").trim(),
            tp: tokens(ref, "TP").join(","),
            req: tokens(ref, "REQ").join(","),
            type: tableCell(row, "类型").trim(),
            precondition: tableCell(row, "前置").trim(),
            steps: tableCell(row, "步骤").trim(),
            expected: tableCell(row, "预期").trim(),
            priority: tableCell(row, "优先级").trim()
        };
    }).filter((row)=>row.id);
    const coverageTable = firstTable(markdown, [
        "设计条目覆盖矩阵"
    ]);
    const designCoverage = (coverageTable?.rows ?? []).map((row)=>({
            entryId: designTokens(tableCell(row, "设计条目")).join(","),
            kind: tableCell(row, "条目类型/来源").trim(),
            tc: tokens(tableCell(row, "对应TC"), "TC").join(","),
            assertion: tableCell(row, "证据/断言").trim()
        }));
    const existenceTable = firstTable(markdown, [
        "存在性/负向测试"
    ]);
    const existenceTests = (existenceTable?.rows ?? []).map((row)=>({
            entryId: designTokens(tableCell(row, "条目")).join(","),
            expected: tableCell(row, "预期").trim(),
            judge: tableCell(row, "判定方式").trim(),
            tc: tokens(tableCell(row, "对应TC"), "TC").join(",")
        }));
    const contractTable = firstTable(markdown, [
        "契约接线矩阵"
    ]);
    const contractWiring = contractTable ? contractTable.rows.filter((row)=>tableCell(row, "契约项ID").trim() || tableCell(row, "ID").trim()).map((row)=>({
            contractId: tableCell(row, "契约项ID").trim() || tableCell(row, "ID").trim(),
            producer: tableCell(row, "生产端").trim(),
            frame: tableCell(row, "传输帧").trim(),
            consumer: tableCell(row, "消费端").trim(),
            tc: tableCell(row, "TC/证据").trim()
        })) : [];
    const coverTable = firstTable(markdown, [
        "覆盖矩阵与缺口"
    ]);
    const coverage = (coverTable?.rows ?? []).filter((row)=>tableCell(row, "REQ").trim() || tableCell(row, "验收标准").trim() || tableCell(row, "TC").trim()).map((row)=>({
            req: tableCell(row, "REQ").trim(),
            acceptance: tableCell(row, "验收标准").trim(),
            tc: tokens(tableCell(row, "TC"), "TC").join(","),
            evidence: tokens(tableCell(row, "证据"), "EV").join(",") || tableCell(row, "证据").trim()
        }));
    const nfrPlanTable = firstTable(markdown, [
        "NFR 验证方案",
        "NFR验证",
        "非功能验证"
    ]);
    const nfrHasId = Boolean(nfrPlanTable?.headers.some((h)=>normalizeTitle(h).toLowerCase().replace(/[\s_-]/g, "") === "nfrid"));
    const nfrPlan = (nfrPlanTable?.rows ?? []).map((row)=>({
            nfrId: nfrHasId ? tableCell(row, "NFR-ID").trim() : "",
            indicator: tableCell(row, "指标").trim(),
            method: tableCell(row, "验证方法").trim(),
            tools: tableCell(row, "工具/数据").trim(),
            criteria: tableCell(row, "通过标准").trim()
        }));
    return {
        cases,
        designCoverage,
        existenceTests,
        contractWiring,
        coverage,
        nfrPlan
    };
}
function parseTestReport(markdown) {
    const resultTable = firstTable(markdown, [
        "用例结果"
    ]);
    const results = (resultTable?.rows ?? []).map((row)=>({
            tc: tableCell(row, "TC").trim(),
            actual: tableCell(row, "结果").trim(),
            evidence: tableCell(row, "证据").trim(),
            note: tableCell(row, "备注").trim()
        })).filter((row)=>row.tc);
    const planTable = firstTable(markdown, [
        "计划 vs 实际执行"
    ]);
    const planActual = (planTable?.rows ?? []).map((row)=>({
            tc: tableCell(row, "TC").trim(),
            planned: tableCell(row, "计划").trim(),
            actual: tableCell(row, "实际结果").trim(),
            evidence: tableCell(row, "证据ID").trim() || tableCell(row, "证据").trim(),
            escalationId: cleanCell(tableCell(row, "升级ID")),
            key: cleanCell(tableCell(row, "接受项键"))
        })).filter((row)=>row.tc);
    const uncoveredSection = findSection(markdown, [
        "未覆盖/未自动化条目"
    ]);
    const uncoveredTable = uncoveredSection ? parseFirstTable(uncoveredSection.body) : undefined;
    const uncovered = (uncoveredTable?.rows ?? []).map((row)=>({
            item: tableCell(row, "条目").trim(),
            reason: tableCell(row, "类别/原因").trim() || tableCell(row, "类别").trim() || tableCell(row, "原因").trim(),
            escalationId: cleanCell(tableCell(row, "升级ID")),
            key: cleanCell(tableCell(row, "接受项键")),
            conclusion: tableCell(row, "接受结论").trim()
        }));
    const nfrTable = firstTable(markdown, [
        "NFR 验证结果"
    ]);
    const nfrHasId = Boolean(nfrTable?.headers.some((h)=>normalizeTitle(h).toLowerCase().replace(/[\s_-]/g, "") === "nfrid"));
    const nfrEvidence = (nfrTable?.rows ?? []).map((row)=>({
            nfrId: nfrHasId ? tableCell(row, "NFR-ID").trim() : "",
            indicator: tableCell(row, "指标").trim(),
            result: tableCell(row, "结果").trim(),
            evidenceId: tableCell(row, "证据").trim() || tableCell(row, "证据ID").trim(),
            note: tableCell(row, "备注").trim()
        }));
    const defectTable = firstTable(markdown, [
        "缺陷回归验证"
    ]);
    const defects = (defectTable?.rows ?? []).map((row)=>({
            defectId: tableCell(row, "缺陷").trim() || tableCell(row, "缺陷ID").trim() || tableCell(row, "BUG").trim(),
            impactScope: tableCell(row, "影响面（local/global）").trim() || tableCell(row, "影响面").trim(),
            targetedEvidence: cleanCell(tableCell(row, "局部证据（targeted）") || tableCell(row, "局部证据")),
            globalEvidence: cleanCell(tableCell(row, "全局证据（每轮一次）") || tableCell(row, "全局证据")),
            note: tableCell(row, "说明").trim()
        })).filter((row)=>row.defectId);
    return {
        results,
        planActual,
        uncovered,
        nfrEvidence,
        defects
    };
}
function parseDevReport(markdown) {
    const changesBody = text(markdown, [
        "变更文件"
    ]);
    const changes = [];
    for (const rawLine of changesBody.replace(/\r\n/g, "\n").split("\n")){
        const line = rawLine.trim();
        if (!/^([-*+]|\d+[.)])\s+/.test(line)) continue;
        const inner = line.replace(/^([-*+]|\d+[.)])\s+/, "").trim();
        if (!inner) continue;
        const split = inner.split(" — ");
        changes.push(split.length > 1 ? {
            path: split[0].trim(),
            purpose: split.slice(1).join(" — ").trim()
        } : {
            path: inner,
            purpose: ""
        });
    }
    const evidenceRefs = tokens(markdown, "EV");
    return {
        changes,
        evidenceRefs
    };
}
function parseAgentsGuide(markdown) {
    const sections = parseSections(markdown).map((section)=>({
            title: section.title.trim(),
            body: section.body.trim()
        })).filter((section)=>section.title);
    return {
        sections
    };
}
function parseFeasibility(markdown) {
    const verdictText = text(markdown, [
        "结论"
    ]).trim();
    const verdict = /有条件可行|有条件/.test(verdictText) ? "conditional" : /不可行|不可/.test(verdictText) ? "not_feasible" : "feasible";
    const conditionsText = text(markdown, [
        "前置条件"
    ]).trim();
    const conditions = !conditionsText || /^(无|暂无|none|-)$/i.test(conditionsText) ? [] : conditionsText.split(/\r?\n/).map((line)=>line.replace(/^([-*+]|\d+[.)])\s+/, "").trim()).filter(Boolean);
    return {
        verdict,
        conditions
    };
}
function parseByKind(kind, markdown) {
    switch(kind){
        case "clarification":
            return parseClarification(markdown);
        case "simple-design":
            return parseSimpleDesign(markdown);
        case "design-p1":
            return parseP1(markdown);
        case "design-p2":
            return parseP2(markdown);
        case "test-plan":
            return parseTestPlan(markdown);
        case "test-report":
            return parseTestReport(markdown);
        case "dev-report":
            return parseDevReport(markdown);
        case "agents-guide":
            return parseAgentsGuide(markdown);
        case "feasibility":
            return parseFeasibility(markdown);
        case "hotfix-note":
            {
                return {
                    summary: text(markdown, [
                        "问题描述"
                    ]).trim(),
                    impact: text(markdown, [
                        "影响范围"
                    ]).trim(),
                    rollback: text(markdown, [
                        "回滚策略",
                        "修复方案"
                    ]).trim(),
                    rootCause: text(markdown, [
                        "根因假设"
                    ]).trim(),
                    reproduction: text(markdown, [
                        "复现用例与验证"
                    ]).trim(),
                    authorization: text(markdown, [
                        "热修授权"
                    ]).trim(),
                    verification: text(markdown, [
                        "验证策略"
                    ]).trim()
                };
            }
        default:
            return {};
    }
}
export function parseArtifactMarkdown(kind, markdown) {
    return parseByKind(kind, markdown);
}
export const parseArtifactMarkdownInternal = parseArtifactMarkdown;
export function normalizePayloadForSemantics(kind, payload) {
    const out = {
        ...payload
    };
    const asArray = (value)=>Array.isArray(value) ? value : [];
    if (kind === "clarification" || kind === "simple-design") {
        out.requirements = asArray(payload.requirements).map((row)=>({
                id: String(row.id ?? ""),
                description: String(row.description ?? ""),
                acceptance: String(row.acceptance ?? ""),
                priority: String(row.priority ?? "")
            }));
        out.outOfScope = asArray(payload.outOfScope).map((row)=>({
                item: formatOutOfScopeRow({
                    item: String(row.item ?? ""),
                    reason: row.reason === undefined ? undefined : String(row.reason)
                })
            }));
        out.acceptanceSemantics = asArray(payload.acceptanceSemantics).map((row)=>({
                reqId: String(row.reqId ?? ""),
                entry: String(row.entry ?? ""),
                boundary: String(row.boundary ?? ""),
                counterexample: String(row.counterexample ?? ""),
                thresholdOwner: String(row.thresholdOwner ?? "")
            }));
        out.constraints = asArray(payload.constraints).map((row)=>({
                constraint: String(row.constraint ?? ""),
                classification: String(row.classification ?? ""),
                source: String(row.source ?? ""),
                ...row.acceptanceKey ? {
                    acceptanceKey: String(row.acceptanceKey)
                } : {}
            }));
        out.nfr = asArray(payload.nfr).map((row)=>({
                ...row.nfrId ? {
                    nfrId: String(row.nfrId)
                } : {},
                category: String(row.category ?? ""),
                indicator: String(row.indicator ?? ""),
                target: String(row.target ?? ""),
                measure: String(row.measure ?? ""),
                applicability: String(row.applicability ?? ""),
                priority: String(row.priority ?? "")
            }));
        if (payload.ui !== undefined) {
            const ui = payload.ui;
            out.ui = {
                elements: asArray(ui.elements).map((row)=>({
                        id: String(row.id ?? ""),
                        region: String(row.region ?? ""),
                        requiredElements: String(row.requiredElements ?? ""),
                        states: String(row.states ?? ""),
                        path: String(row.path ?? ""),
                        viewport: String(row.viewport ?? "")
                    }))
            };
        }
    }
    if (kind === "simple-design") {
        out.fps = asArray(payload.fps).map((row)=>({
                id: String(row.id ?? ""),
                name: String(row.name ?? ""),
                req: String(row.req ?? ""),
                tps: Array.isArray(row.tps) ? row.tps.join?.(",") : String(row.tps ?? "")
            }));
        out.mods = asArray(payload.mods).map((row)=>({
                id: String(row.id ?? ""),
                path: String(row.path ?? ""),
                responsibility: String(row.responsibility ?? "")
            }));
        out.contracts = asArray(payload.contracts).map(normalizeContractRow);
    }
    if (kind === "design-p1") {
        out.fps = asArray(payload.fps).map((row)=>({
                id: String(row.id ?? ""),
                req: String(row.req ?? ""),
                name: String(row.name ?? ""),
                description: String(row.description ?? ""),
                acceptance: String(row.acceptance ?? "")
            }));
        out.tps = asArray(payload.tps).map((row)=>({
                id: String(row.id ?? ""),
                fp: String(row.fp ?? "")
            }));
        out.constraints = asArray(payload.constraints).map((row)=>({
                constraint: String(row.constraint ?? ""),
                classification: String(row.classification ?? ""),
                source: String(row.source ?? ""),
                ...row.acceptanceKey ? {
                    acceptanceKey: String(row.acceptanceKey)
                } : {}
            }));
        out.nfrDesign = asArray(payload.nfrDesign).map((row)=>({
                ...row.nfrId ? {
                    nfrId: String(row.nfrId)
                } : {},
                ...row.indicator ? {
                    indicator: String(row.indicator)
                } : {},
                response: String(row.response ?? ""),
                verification: String(row.verification ?? "")
            }));
    }
    if (kind === "design-p2") {
        out.mods = asArray(payload.mods).map((row)=>({
                id: String(row.id ?? ""),
                path: String(row.path ?? ""),
                fp: String(row.fp ?? ""),
                responsibility: String(row.responsibility ?? "")
            }));
        out.ifs = asArray(payload.ifs).map((row)=>({
                id: String(row.id ?? ""),
                module: String(row.module ?? ""),
                signature: String(row.signature ?? ""),
                input: String(row.input ?? ""),
                output: String(row.output ?? ""),
                errorCodes: String(row.errorCodes ?? "")
            }));
        out.wbs = asArray(payload.wbs).map((row)=>({
                id: String(row.id ?? ""),
                module: String(row.module ?? ""),
                cover: String(row.cover ?? row.description ?? "覆盖点"),
                method: String(row.method ?? "方法"),
                expected: String(row.expected ?? "预期")
            }));
        out.dtcs = asArray(payload.dtcs).map((row)=>({
                id: String(row.id ?? ""),
                tp: String(row.tp ?? ""),
                precondition: String(row.precondition ?? "无"),
                steps: String(row.steps ?? row.description ?? "步骤"),
                expected: String(row.expected ?? "预期")
            }));
        out.contracts = asArray(payload.contracts).map(normalizeContractRow);
        out.uiMapping = asArray(payload.uiMapping).map((row)=>({
                id: String(row.id ?? ""),
                area: String(row.area ?? ""),
                selector: String(row.selector ?? ""),
                file: String(row.file ?? ""),
                field: String(row.field ?? ""),
                state: String(row.state ?? "")
            }));
        out.deliveryFiles = asArray(payload.deliveryFiles).map((row)=>({
                path: String(row.path ?? ""),
                responsibility: String(row.responsibility ?? ""),
                elements: String(row.elements ?? "")
            }));
        out.constraints = asArray(payload.constraints).map((row)=>({
                constraint: String(row.constraint ?? ""),
                classification: String(row.classification ?? ""),
                source: String(row.source ?? ""),
                ...row.acceptanceKey ? {
                    acceptanceKey: String(row.acceptanceKey)
                } : {}
            }));
        out.nfrImplementation = asArray(payload.nfrImplementation).map((row)=>({
                nfrId: String(row.nfrId ?? ""),
                indicator: String(row.indicator ?? ""),
                implementation: String(row.implementation ?? ""),
                location: String(row.location ?? ""),
                interfaceConfig: String(row.interfaceConfig ?? ""),
                degradation: String(row.degradation ?? ""),
                verification: String(row.verification ?? "")
            }));
    }
    if (kind === "test-plan") {
        out.cases = asArray(payload.cases).map((row)=>({
                id: String(row.id ?? ""),
                tp: tokens(String(row.tp ?? ""), "TP").join(",") || String(row.tp ?? ""),
                req: tokens(String(row.req ?? ""), "REQ").join(",") || String(row.req ?? ""),
                type: String(row.type ?? row.kind ?? "功能"),
                precondition: String(row.precondition ?? "无"),
                steps: String(row.steps ?? row.description ?? "步骤"),
                expected: String(row.expected ?? "预期"),
                priority: String(row.priority ?? "P0")
            }));
        out.designCoverage = asArray(payload.designCoverage).map((row)=>({
                entryId: designTokens(String(row.entryId ?? "")).join(",") || String(row.entryId ?? ""),
                kind: String(row.kind ?? ""),
                tc: tokens(String(row.tc ?? ""), "TC").join(",") || String(row.tc ?? ""),
                assertion: String(row.assertion ?? "")
            }));
        out.existenceTests = asArray(payload.existenceTests).map((row)=>({
                entryId: designTokens(String(row.entryId ?? "")).join(",") || String(row.entryId ?? ""),
                expected: String(row.expected ?? ""),
                judge: String(row.judge ?? ""),
                tc: tokens(String(row.tc ?? ""), "TC").join(",") || String(row.tc ?? "")
            }));
        out.contractWiring = asArray(payload.contractWiring).map((row)=>({
                contractId: String(row.contractId ?? ""),
                producer: String(row.producer ?? ""),
                frame: String(row.frame ?? ""),
                consumer: String(row.consumer ?? ""),
                tc: String(row.tc ?? "")
            }));
        out.coverage = asArray(payload.coverage).map((row)=>({
                req: String(row.req ?? ""),
                acceptance: String(row.acceptance ?? ""),
                tc: tokens(String(row.tc ?? ""), "TC").join(",") || String(row.tc ?? ""),
                evidence: tokens(String(row.evidence ?? ""), "EV").join(",") || String(row.evidence ?? "")
            }));
        out.nfrPlan = asArray(payload.nfrPlan).map((row)=>({
                nfrId: String(row.nfrId ?? ""),
                indicator: String(row.indicator ?? ""),
                method: String(row.method ?? ""),
                tools: String(row.tools ?? ""),
                criteria: String(row.criteria ?? "")
            }));
    }
    if (kind === "test-report") {
        out.results = asArray(payload.results).map((row)=>({
                tc: String(row.tc ?? ""),
                actual: String(row.actual ?? ""),
                evidence: String(row.evidence ?? ""),
                note: String(row.note ?? "")
            }));
        out.planActual = asArray(payload.planActual).map((row)=>({
                tc: String(row.tc ?? ""),
                planned: String(row.planned ?? ""),
                actual: String(row.actual ?? ""),
                evidence: String(row.evidence ?? ""),
                escalationId: String(row.escalationId ?? ""),
                key: String(row.key ?? "")
            }));
        out.uncovered = asArray(payload.uncovered).map((row)=>({
                item: String(row.item ?? ""),
                reason: String(row.reason ?? ""),
                escalationId: String(row.escalationId ?? ""),
                key: String(row.key ?? ""),
                conclusion: String(row.conclusion ?? "")
            }));
        out.nfrEvidence = asArray(payload.nfrEvidence).map((row)=>({
                nfrId: String(row.nfrId ?? ""),
                indicator: String(row.indicator ?? ""),
                result: String(row.result ?? ""),
                evidenceId: String(row.evidenceId ?? ""),
                note: String(row.note ?? "")
            }));
        out.defects = asArray(payload.defects).map((row)=>({
                defectId: String(row.defectId ?? ""),
                impactScope: String(row.impactScope ?? ""),
                targetedEvidence: String(row.targetedEvidence ?? ""),
                globalEvidence: String(row.globalEvidence ?? ""),
                note: String(row.note ?? "")
            }));
    }
    if (kind === "dev-report") {
        out.changes = asArray(payload.changes).map((row)=>({
                path: String(row.path ?? ""),
                purpose: String(row.purpose ?? "")
            }));
        out.evidenceRefs = [
            ...new Set((Array.isArray(payload.evidenceRefs) ? payload.evidenceRefs : []).flatMap((entry)=>tokens(String(entry), "EV")))
        ].sort();
    }
    if (kind === "agents-guide") {
        const sections = asArray(payload.sections).map((row)=>({
                title: String(row.title ?? ""),
                body: String(row.body ?? "")
            }));
        if (payload.buildToolchain && !sections.some((section)=>/构建与工具链/.test(section.title))) {
            const rendered = formatBuildToolchainSection(payload.buildToolchain, "## 构建与工具链约定");
            for (const section of parseSections(rendered)){
                sections.push({
                    title: section.title.trim(),
                    body: section.body.trim()
                });
            }
        }
        out.sections = sections;
    }
    if (kind === "feasibility") {
        out.verdict = String(payload.verdict ?? "");
        out.conditions = Array.isArray(payload.conditions) ? payload.conditions.map((entry)=>String(entry)) : [];
    }
    return out;
}
function normalizeContractRow(row) {
    return {
        id: String(row.id ?? ""),
        kind: String(row.kind ?? ""),
        name: String(row.name ?? ""),
        producer: String(row.producer ?? ""),
        carrier: String(row.carrier ?? ""),
        consumer: String(row.consumer ?? "")
    };
}
