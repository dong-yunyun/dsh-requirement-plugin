import { normalizeTitle, parseAllTables, tableCell } from "./util.js";
import { sectionNodesMatching } from "./section-matcher.js";
import { getSectionMode } from "./section-modes.js";
import { extractPathTokens as extractDesignPathTokens, parsePathCell } from "./design-paths.js";
export const UI_REQUIREMENT_FLAG_PATTERN = /^\s*(?:[-*]\s*)?界面类需求\s*[:：]\s*(是|否)/m;
export const UI_KEYWORD_PATTERN = /前端|GUI|页面|界面|浏览器|DOM|CSS|视口|线框图|低保真/i;
export const UI_ID_PATTERN = /\bUI-\d{3}\b/g;
export const UI_ELEMENT_HEADERS = [
    "元素ID",
    "区域",
    "必需元素",
    "状态",
    "操作路径",
    "目标视口"
];
export const UI_LAYOUT_KEYWORDS = [
    {
        label: "区域位置",
        pattern: /(区域|位置)/
    },
    {
        label: "层级",
        pattern: /(层级|z-index|上下层)/i
    },
    {
        label: "固定尺寸或栅格",
        pattern: /(尺寸|栅格|width|height|px)/i
    },
    {
        label: "最小视口",
        pattern: /视口/
    },
    {
        label: "滚动策略",
        pattern: /滚动/
    },
    {
        label: "颜色/字体规范",
        pattern: /(颜色|配色)/
    },
    {
        label: "字体规范",
        pattern: /字体/
    },
    {
        label: "状态样式",
        pattern: /(状态样式|状态风格)/
    }
];
export const UI_STATE_MATRIX_HEADERS = [
    "状态",
    "触发",
    "界面表现",
    "操作",
    "下一状态"
];
export const UI_MAPPING_HEADERS = [
    "元素ID",
    "DOM",
    "文件",
    "字段"
];
export const UI_FILE_LIST_HEADERS = [
    "文件路径",
    "职责",
    "对应元素"
];
export function uiRequirementDeclaration(markdown) {
    const match = UI_REQUIREMENT_FLAG_PATTERN.exec(markdown);
    if (!match) return undefined;
    return match[1] === "是" ? "yes" : "no";
}
function functionalSectionsText(markdown) {
    const sections = sectionNodesMatching(markdown, [
        "功能需求",
        "功能原型"
    ]);
    return sections.length > 0 ? sections.map((section)=>section.body).join("\n") : "";
}
export const UI_SECTION_NAMES = [
    "界面示意",
    "界面元素清单",
    "界面元素映射表",
    "界面需求",
    "线框图",
    "页面流向图",
    "低保真"
];
export function isUiRequirement(markdown) {
    const declaration = uiRequirementDeclaration(markdown);
    if (declaration === "yes") return true;
    if (declaration === "no") return false;
    const declaredElements = [
        ...clarificationUiElementIds(markdown)
    ];
    for (const row of uiMappingRows(markdown)){
        if (/^UI-\d{3}$/.test(row.id)) declaredElements.push(row.id);
    }
    if (declaredElements.length > 0) return true;
    if (/\bUI-\d{3}\b/.test(functionalSectionsText(markdown))) return true;
    const uiSections = sectionNodesMatching(markdown, UI_SECTION_NAMES).filter((section)=>{
        const body = section.body.trim();
        return body.length > 0 && !/^(不适用|非界面类需求|无[:：。]?)/.test(body);
    });
    if (uiSections.length > 0) return true;
    return UI_KEYWORD_PATTERN.test(functionalSectionsText(markdown));
}
export function hasHeader(headers, name) {
    const target = normalizeTitle(name);
    return headers.some((header)=>normalizeTitle(header).includes(target));
}
export function matchingSectionBodies(markdown, names) {
    return sectionNodesMatching(markdown, names).map((section)=>section.body);
}
export function uiElementListRows(markdown) {
    const sectionBodies = matchingSectionBodies(markdown, [
        "界面示意",
        "界面元素清单",
        "界面需求",
        "低保真"
    ]);
    const tables = sectionBodies.length ? sectionBodies.flatMap((body)=>parseAllTables(body)) : parseAllTables(markdown);
    const matched = tables.filter((table)=>hasHeader(table.headers, "元素ID") && (hasHeader(table.headers, "目标视口") || hasHeader(table.headers, "操作路径")));
    return matched.flatMap((table)=>table.rows);
}
export function clarificationUiElementIds(markdown) {
    const ids = new Set();
    for (const row of uiElementListRows(markdown)){
        const id = tableCell(row, "元素ID").trim();
        if (/^UI-\d{3}$/.test(id)) ids.add(id);
    }
    return [
        ...ids
    ].sort();
}
function splitCellList(value) {
    return value.split(/[\/、,，;；]+/).map((item)=>item.trim()).filter((item)=>item.length > 0);
}
function directoryColumnOf(row) {
    return (tableCell(row, "目录") || tableCell(row, "基目录") || tableCell(row, "所在目录") || "").trim();
}
export function uiMappingRows(markdown) {
    const bodies = matchingSectionBodies(markdown, [
        "界面元素映射"
    ]);
    const tables = bodies.length ? bodies.flatMap((body)=>parseAllTables(body)) : parseAllTables(markdown).filter((table)=>hasHeader(table.headers, "元素ID") && (hasHeader(table.headers, "DOM") || hasHeader(table.headers, "选择器")));
    return tables.flatMap((table)=>table.rows.map((row)=>{
            const fileCell = tableCell(row, "文件") || tableCell(row, "文件路径") || tableCell(row, "实现文件");
            const parsed = parsePathCell(fileCell, {
                directory: directoryColumnOf(row),
                mode: getSectionMode()
            });
            const actionCell = tableCell(row, "关键操作") || tableCell(row, "操作") || "";
            const counterCell = tableCell(row, "反例") || "";
            return {
                id: tableCell(row, "元素ID").trim(),
                fileCell,
                files: parsed.entries.filter((entry)=>entry.path && !entry.placeholder && entry.kind !== "dir").map((entry)=>entry.path),
                pathEntries: parsed.entries,
                pathIssues: parsed.issues,
                dom: tableCell(row, "DOM") || tableCell(row, "选择器") || tableCell(row, "CSS"),
                fields: tableCell(row, "接口字段") || tableCell(row, "帧字段") || tableCell(row, "字段"),
                states: splitCellList(tableCell(row, "状态") || tableCell(row, "状态矩阵") || ""),
                actions: splitCellList(actionCell),
                counterexamples: counterCell.trim() ? [
                    counterCell.trim()
                ] : [],
                raw: row
            };
        }));
}
export function uiDeliveryFileRows(markdown) {
    const bodies = matchingSectionBodies(markdown, [
        "交付文件清单"
    ]);
    const tables = bodies.flatMap((body)=>parseAllTables(body));
    return tables.flatMap((table)=>table.rows.map((row)=>{
            const pathCell = tableCell(row, "文件路径") || tableCell(row, "路径") || tableCell(row, "文件");
            const refText = tableCell(row, "对应元素") || tableCell(row, "对应区域") || tableCell(row, "区域") || "";
            const parsed = parsePathCell(pathCell, {
                directory: directoryColumnOf(row),
                mode: getSectionMode()
            });
            return {
                pathCell,
                paths: parsed.entries.filter((entry)=>entry.path && !entry.placeholder && entry.kind !== "dir").map((entry)=>entry.path),
                pathEntries: parsed.entries,
                pathIssues: parsed.issues,
                duty: tableCell(row, "职责"),
                refs: extractDesignUiIds(refText),
                raw: row
            };
        }));
}
export function extractDesignUiIds(text) {
    const ids = new Set();
    for (const match of text.matchAll(UI_ID_PATTERN))ids.add(match[0]);
    return [
        ...ids
    ].sort();
}
export function extractPathTokens(text) {
    return extractDesignPathTokens(text, {
        mode: getSectionMode()
    });
}
