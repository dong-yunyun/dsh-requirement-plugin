import { parseAllTables, tableCell } from "./util.js";
import { pushIssue } from "./issues.js";
import { clarificationUiElementIds, extractDesignUiIds, extractPathTokens, hasHeader, isUiRequirement, matchingSectionBodies, UI_ELEMENT_HEADERS, UI_FILE_LIST_HEADERS, UI_LAYOUT_KEYWORDS, UI_MAPPING_HEADERS, UI_STATE_MATRIX_HEADERS, uiRequirementDeclaration } from "./ui-design.js";
function present(value) {
    return value.trim().length > 0 && !/^(—|-|n\/a|none|\.\.\.|…)$/i.test(value.trim());
}
function tableHasAll(table, headers) {
    return headers.every((header)=>hasHeader(table.headers, header));
}
export function hasDiagram(text) {
    for (const match of text.matchAll(/(?:```|~~~)[^\n]*\n([\s\S]*?)(?:```|~~~)/g)){
        if (match[1].trim().length >= 5) return true;
    }
    return /!\[[^\]]*\]\([^)\s]+\)\s*/.test(text);
}
function hasUiDeclarationFlag(markdown) {
    return uiRequirementDeclaration(markdown) !== undefined;
}
export function checkUiElementArtifacts(markdown, label, out) {
    const diagramBodies = matchingSectionBodies(markdown, [
        "界面示意",
        "页面流向",
        "低保真",
        "界面需求"
    ]);
    if (!diagramBodies.some((body)=>hasDiagram(body))) {
        pushIssue(out, "ERR-UI-001", {
            label
        }, `${label}#界面示意`);
    }
    const bodies = matchingSectionBodies(markdown, [
        "界面示意",
        "界面元素清单",
        "界面需求",
        "低保真"
    ]);
    const tables = (bodies.length ? bodies : [
        markdown
    ]).flatMap((body)=>parseAllTables(body));
    const elementTables = tables.filter((table)=>hasHeader(table.headers, "元素ID") && (hasHeader(table.headers, "目标视口") || hasHeader(table.headers, "操作路径")));
    if (elementTables.length === 0) {
        pushIssue(out, "ERR-UI-002", {
            label
        }, `${label}#界面元素清单`);
        return;
    }
    const seen = new Set();
    for (const table of elementTables){
        for (const header of UI_ELEMENT_HEADERS){
            if (!hasHeader(table.headers, header)) {
                pushIssue(out, "ERR-UI-003", {
                    label,
                    header
                }, `${label}#界面元素清单`);
            }
        }
        for (const row of table.rows){
            const id = tableCell(row, "元素ID").trim();
            if (!/^UI-\d{3}$/.test(id)) {
                pushIssue(out, "ERR-UI-004", {
                    label,
                    id: id || "(空)"
                }, `${label}#界面元素清单`);
                continue;
            }
            if (seen.has(id)) {
                pushIssue(out, "ERR-UI-005", {
                    label,
                    id
                }, `${label}#界面元素清单`);
                continue;
            }
            seen.add(id);
            for (const column of [
                "区域",
                "必需元素",
                "状态",
                "操作路径",
                "目标视口"
            ]){
                const value = tableCell(row, column).trim();
                if (!present(value)) {
                    pushIssue(out, "ERR-UI-006", {
                        label,
                        id,
                        column
                    }, `${label}#界面元素清单`);
                }
            }
            const viewport = tableCell(row, "目标视口").trim();
            if (present(viewport) && !/\d{3,4}\s*[x×*]\s*\d{3,4}/i.test(viewport)) {
                pushIssue(out, "ERR-UI-007", {
                    label,
                    id,
                    viewport
                }, `${label}#界面元素清单`);
            }
        }
    }
    if (seen.size === 0) {
        pushIssue(out, "ERR-UI-008", {
            label
        }, `${label}#界面元素清单`);
    }
}
export function checkUiClarification(markdown, out) {
    if (!isUiRequirement(markdown)) return;
    if (!hasUiDeclarationFlag(markdown)) {
        pushIssue(out, "ERR-UI-010", undefined, "澄清件#界面类需求声明");
    }
    checkUiElementArtifacts(markdown, "澄清件", out);
}
function checkLayoutAndState(markdown, label, out) {
    const bodies = matchingSectionBodies(markdown, [
        "线框",
        "布局图",
        "界面布局",
        "状态矩阵"
    ]);
    if (bodies.length === 0) {
        pushIssue(out, "ERR-UI-020", {
            label
        }, `${label}#界面线框与状态矩阵`);
        return;
    }
    const text = bodies.join("\n");
    if (!bodies.some((body)=>hasDiagram(body))) {
        pushIssue(out, "ERR-UI-021", {
            label
        }, `${label}#界面线框与状态矩阵`);
    }
    for (const keyword of UI_LAYOUT_KEYWORDS){
        if (!keyword.pattern.test(text)) {
            pushIssue(out, "ERR-UI-022", {
                label,
                keyword: keyword.label
            }, `${label}#界面线框与状态矩阵`);
        }
    }
    const tables = bodies.flatMap((body)=>parseAllTables(body));
    const stateTables = tables.filter((table)=>tableHasAll(table, UI_STATE_MATRIX_HEADERS));
    if (stateTables.length === 0) {
        pushIssue(out, "ERR-UI-023", {
            label
        }, `${label}#状态矩阵`);
        return;
    }
    let rows = 0;
    for (const table of stateTables){
        for (const header of UI_STATE_MATRIX_HEADERS){
            if (!hasHeader(table.headers, header)) {
                pushIssue(out, "ERR-UI-024", {
                    label,
                    header
                }, `${label}#状态矩阵`);
            }
        }
        for (const row of table.rows){
            const state = tableCell(row, "状态").trim();
            if (!present(state)) {
                pushIssue(out, "ERR-UI-025", {
                    label
                }, `${label}#状态矩阵`);
                continue;
            }
            rows += 1;
            for (const column of [
                "触发",
                "界面表现",
                "操作",
                "下一状态"
            ]){
                const value = tableCell(row, column).trim();
                if (!present(value) || value.length < 2) {
                    pushIssue(out, "ERR-UI-026", {
                        label,
                        state,
                        column
                    }, `${label}#状态矩阵`);
                }
            }
        }
    }
    if (rows === 0) {
        pushIssue(out, "ERR-UI-027", {
            label
        }, `${label}#状态矩阵`);
    }
}
export function checkUiP1(markdown, clarificationMarkdown, out) {
    if (!isUiRequirement(clarificationMarkdown)) return;
    checkLayoutAndState(markdown, "第一阶段设计", out);
}
function checkMappingAndFiles(markdown, elementListMarkdown, label, out) {
    const elementIds = clarificationUiElementIds(elementListMarkdown);
    const mappingBodies = matchingSectionBodies(markdown, [
        "界面元素映射"
    ]);
    const mappingTables = mappingBodies.flatMap((body)=>parseAllTables(body));
    const mappingTable = mappingTables.find((table)=>hasHeader(table.headers, "元素ID") && hasHeader(table.headers, "DOM"));
    const mappingIds = new Set();
    const mappingFiles = new Set();
    if (!mappingTable) {
        pushIssue(out, "ERR-UI-030", {
            label
        }, `${label}#界面元素映射表`);
    } else {
        for (const header of UI_MAPPING_HEADERS){
            if (!hasHeader(mappingTable.headers, header)) {
                pushIssue(out, "ERR-UI-031", {
                    label,
                    header
                }, `${label}#界面元素映射表`);
            }
        }
        const seen = new Set();
        for (const row of mappingTable.rows){
            const id = tableCell(row, "元素ID").trim();
            if (!/^UI-\d{3}$/.test(id)) {
                pushIssue(out, "ERR-UI-032", {
                    label,
                    id: id || "(空)"
                }, `${label}#界面元素映射表`);
                continue;
            }
            if (seen.has(id)) {
                pushIssue(out, "ERR-UI-033", {
                    label,
                    id
                }, `${label}#界面元素映射表`);
                continue;
            }
            seen.add(id);
            mappingIds.add(id);
            const fileCell = tableCell(row, "文件") || tableCell(row, "文件路径");
            const files = extractPathTokens(fileCell);
            if (files.length === 0) {
                pushIssue(out, "ERR-UI-034", {
                    label,
                    id
                }, `${label}#界面元素映射表`);
            }
            for (const file of files)mappingFiles.add(file);
            const dom = tableCell(row, "DOM") || tableCell(row, "选择器") || tableCell(row, "CSS");
            if (!present(dom)) {
                pushIssue(out, "ERR-UI-035", {
                    label,
                    id
                }, `${label}#界面元素映射表`);
            }
            const fields = tableCell(row, "接口字段") || tableCell(row, "帧字段") || tableCell(row, "字段");
            if (!present(fields)) {
                pushIssue(out, "ERR-UI-036", {
                    label,
                    id
                }, `${label}#界面元素映射表`);
            }
        }
        if (seen.size === 0) {
            pushIssue(out, "ERR-UI-037", {
                label
            }, `${label}#界面元素映射表`);
        }
    }
    const fileBodies = matchingSectionBodies(markdown, [
        "交付文件清单"
    ]);
    const fileTables = fileBodies.flatMap((body)=>parseAllTables(body));
    const fileTable = fileTables.find((table)=>hasHeader(table.headers, "文件路径") || hasHeader(table.headers, "路径"));
    const filePaths = new Set();
    const fileRefs = new Set();
    if (!fileTable) {
        pushIssue(out, "ERR-UI-040", {
            label
        }, `${label}#交付文件清单`);
    } else {
        for (const header of UI_FILE_LIST_HEADERS){
            if (!hasHeader(fileTable.headers, header)) {
                pushIssue(out, "ERR-UI-041", {
                    label,
                    header: header === "对应元素" ? "对应元素/区域" : header
                }, `${label}#交付文件清单`);
            }
        }
        for (const row of fileTable.rows){
            const pathCell = tableCell(row, "文件路径") || tableCell(row, "路径") || tableCell(row, "文件");
            const paths = extractPathTokens(pathCell);
            if (paths.length === 0) {
                pushIssue(out, "ERR-UI-042", {
                    label,
                    path: pathCell || "(空)"
                }, `${label}#交付文件清单`);
            }
            for (const file of paths)filePaths.add(file);
            const pathLabel = paths.join("、") || "(空)";
            if (tableCell(row, "职责").trim().length < 2) {
                pushIssue(out, "ERR-UI-043", {
                    label,
                    paths: pathLabel
                }, `${label}#交付文件清单`);
            }
            const refText = tableCell(row, "对应元素") || tableCell(row, "对应区域") || tableCell(row, "区域") || "";
            if (refText.trim().length < 2) {
                pushIssue(out, "ERR-UI-044", {
                    label,
                    paths: pathLabel
                }, `${label}#交付文件清单`);
            }
            for (const id of extractDesignUiIds(refText))fileRefs.add(id);
        }
        if (filePaths.size === 0) {
            pushIssue(out, "ERR-UI-045", {
                label
            }, `${label}#交付文件清单`);
        }
    }
    const missingMapping = elementIds.filter((id)=>!mappingIds.has(id));
    if (missingMapping.length > 0) {
        pushIssue(out, "ERR-UI-050", {
            label,
            ids: missingMapping.join("、")
        }, `${label}#界面元素映射表`);
    }
    const notInFileList = elementIds.filter((id)=>!fileRefs.has(id));
    if (notInFileList.length > 0) {
        pushIssue(out, "ERR-UI-051", {
            label,
            ids: notInFileList.join("、")
        }, `${label}#交付文件清单`);
    }
    const missingFromFileList = [
        ...mappingFiles
    ].filter((file)=>!filePaths.has(file));
    if (missingFromFileList.length > 0) {
        pushIssue(out, "ERR-UI-052", {
            label,
            files: missingFromFileList.join("、")
        }, `${label}#交付文件清单`);
    }
}
export function checkUiP2(markdown, clarificationMarkdown, out) {
    if (!isUiRequirement(clarificationMarkdown)) return;
    checkMappingAndFiles(markdown, clarificationMarkdown, "第二阶段设计", out);
}
export function checkUiSimpleDesign(markdown, out) {
    if (!isUiRequirement(markdown)) return;
    if (!hasUiDeclarationFlag(markdown)) {
        pushIssue(out, "ERR-UI-011", undefined, "简易设计#界面类需求声明");
    }
    checkUiElementArtifacts(markdown, "简易设计", out);
    checkLayoutAndState(markdown, "简易设计", out);
    checkMappingAndFiles(markdown, markdown, "简易设计", out);
}
