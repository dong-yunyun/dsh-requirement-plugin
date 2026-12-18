import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { normalizeTitle, parseAllTables, parseFirstTable, sha256, tableCell, findSection } from "./util.js";
import { validateDeclaredPath } from "./design-paths.js";
import { isPlaceholderCell } from "./design-schema.js";
import { parserAvailability, resolveRelation, resolveSymbol } from "./symbol-resolve.js";
const RELATION_MAP = {
    calls: "calls",
    call: "calls",
    调用: "calls",
    imports: "imports",
    import: "imports",
    导入: "imports",
    implements: "implements",
    implement: "implements",
    实现: "implements",
    references: "references",
    reference: "references",
    引用: "references",
    none: "none",
    无: "none",
    "—": "none",
    "-": "none"
};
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
function hasHeader(table, name) {
    const target = normalizeTitle(name);
    return table.headers.some((header)=>normalizeTitle(header).includes(target));
}
function isCodeRefTable(table) {
    return (hasHeader(table, "引用类型") || hasHeader(table, "类型")) && hasHeader(table, "路径") && (hasHeader(table, "符号") || hasHeader(table, "入口"));
}
function isToolTable(table) {
    return hasHeader(table, "工具") && (hasHeader(table, "可用性") || hasHeader(table, "可用"));
}
function parseTargetCell(value) {
    const text = value.trim();
    if (!text || isPlaceholderCell(text) || /^无$/.test(text)) return undefined;
    const [pathPart, symbolPart] = text.split("#");
    const cleanPath = pathPart.trim();
    if (!cleanPath) return undefined;
    return {
        path: cleanPath,
        ...symbolPart && symbolPart.trim() ? {
            symbol: symbolPart.trim()
        } : {}
    };
}
export function parseCodeRefTables(markdown, sectionNames) {
    const result = {
        refs: [],
        tools: [],
        issues: [],
        hasRefTable: false,
        hasToolTable: false,
        sectionText: ""
    };
    const sections = sectionNames ? sectionNames.map((name)=>findSection(markdown, [
            name
        ])).filter((item)=>Boolean(item)) : [];
    const sectionBody = sections.map((section)=>section.body).join("\n\n");
    result.sectionText = sectionBody;
    const scope = sectionNames ? sectionBody : markdown;
    const tables = parseAllTables(scope);
    for (const table of tables){
        if (isCodeRefTable(table)) {
            result.hasRefTable = true;
            for (const row of table.rows){
                const kindRaw = cellOf(row, [
                    "引用类型",
                    "类型"
                ]).trim();
                const refPath = cellOf(row, [
                    "路径"
                ]).trim();
                const symbol = cellOf(row, [
                    "符号/入口",
                    "符号",
                    "入口"
                ]).trim();
                const relationRaw = cellOf(row, [
                    "关系"
                ]).trim();
                const targetRaw = cellOf(row, [
                    "目标（路径#符号）",
                    "目标"
                ]).trim();
                const note = cellOf(row, [
                    "说明",
                    "备注"
                ]).trim();
                const kind = /^(existing|现有|已有)$/i.test(kindRaw) ? "existing" : /^(new|新建|新增)$/i.test(kindRaw) ? "new" : undefined;
                if (!kind) {
                    result.issues.push({
                        code: "ERR-DES-043",
                        detail: `代码引用表的引用类型必须为「现有」或「新建」（当前：${kindRaw || "(空)"}）。`
                    });
                    continue;
                }
                if (!refPath || isPlaceholderCell(refPath)) {
                    result.issues.push({
                        code: "ERR-DES-043",
                        detail: `代码引用表存在缺少路径的行（引用类型=${kindRaw}）。`
                    });
                    continue;
                }
                const relation = RELATION_MAP[relationRaw.toLowerCase()] ?? RELATION_MAP[relationRaw] ?? "none";
                if (relationRaw && !(relationRaw.toLowerCase() in RELATION_MAP) && !(relationRaw in RELATION_MAP)) {
                    result.issues.push({
                        code: "ERR-DES-043",
                        detail: `代码引用关系非法「${relationRaw}」；允许 calls/imports/implements/references/none。`
                    });
                }
                const target = parseTargetCell(targetRaw);
                if ((relation === "calls" || relation === "imports" || relation === "implements") && !target) {
                    result.issues.push({
                        code: "ERR-DES-047",
                        detail: `代码引用 ${refPath} 的关系为 ${relation}，但缺少目标（路径#符号）。`
                    });
                }
                result.refs.push({
                    kind,
                    path: refPath,
                    ...symbol && !/^无$/.test(symbol) ? {
                        symbol
                    } : {},
                    relation,
                    ...target ? {
                        target
                    } : {},
                    note
                });
            }
        } else if (isToolTable(table)) {
            result.hasToolTable = true;
            for (const row of table.rows){
                const tool = cellOf(row, [
                    "工具"
                ]).trim();
                const availability = cellOf(row, [
                    "可用性",
                    "可用"
                ]).trim();
                if (!tool) continue;
                const available = /^(可用|available|yes|true|是)$/i.test(availability);
                result.tools.push({
                    tool,
                    available,
                    query: cellOf(row, [
                        "调用/查询",
                        "调用",
                        "查询"
                    ]),
                    summary: cellOf(row, [
                        "结果摘要",
                        "结果"
                    ]),
                    degrade: cellOf(row, [
                        "降级说明",
                        "降级"
                    ])
                });
            }
        }
    }
    if (!result.hasRefTable) {
        const none = /(?:无现有实现|无复用|无改造|全新需求|没有现有实现)[：:]\s*([^\n]{6,})/.exec(scope);
        if (none) result.noneReason = none[1].trim();
        else if (/(无现有实现|无复用|无改造|全新需求|没有现有实现)/.test(scope)) {
            const matched = /(无现有实现|无复用|无改造|全新需求|没有现有实现)([^\n]*)/.exec(scope);
            const rest = matched ? matched[2].replace(/^[，,：:\s]+/, "").trim() : "";
            if (rest.length >= 6) result.noneReason = rest;
        }
    }
    return result;
}
export function verifyCodeRefs(input) {
    const errors = [];
    const warnings = [];
    const warn = (value)=>{
        warnings.push({
            ...value,
            severity: "warning"
        });
    };
    const results = [];
    const availability = parserAvailability(input.codeDir);
    const hasDegradeRecord = input.tools.some((tool)=>!tool.available && tool.degrade && !isPlaceholderCell(tool.degrade));
    let resolver = availability.level;
    let degrade = availability.degrade;
    if (!input.codeDir || !existsSync(input.codeDir)) {
        resolver = "file";
        degrade = "代码目录不可用（未提供或不存在）：无法校验代码引用存在性，已记录降级，需人工评审核对。";
        warn({
            code: "ERR-DES-047",
            detail: degrade
        });
        for (const ref of input.refs){
            results.push({
                ref,
                status: "degraded",
                level: "file",
                message: degrade
            });
        }
        return {
            refs: results,
            errors,
            warnings,
            resolver,
            degrade,
            digest: digestVerification(results, input, resolver)
        };
    }
    if (availability.degrade) warn({
        code: "ERR-DES-047",
        detail: availability.degrade
    });
    const fileExists = (relative)=>{
        const full = path.join(input.codeDir, relative);
        if (!existsSync(full)) return false;
        try {
            return statSync(full).isFile() || statSync(full).isDirectory();
        } catch  {
            return false;
        }
    };
    for (const ref of input.refs){
        const declared = validateDeclaredPath(ref.path, {
            mode: "enforced"
        });
        if (!declared.ok) {
            const issue = declared.issues[0];
            const detail = `代码引用路径非法 rawPath=${ref.path}：${issue?.message ?? "非法路径"}。`;
            errors.push({
                code: "ERR-DES-044",
                detail,
                hard: true
            });
            results.push({
                ref,
                status: "invalid",
                level: resolver,
                message: detail
            });
            continue;
        }
        const normalized = declared.entry?.path ?? ref.path;
        const exists = fileExists(normalized);
        if (ref.kind === "existing") {
            if (!exists) {
                const detail = `代码引用声明为现有实现，但代码仓不存在文件：${ref.path}（ERR-DES-044）。`;
                errors.push({
                    code: "ERR-DES-044",
                    detail,
                    hard: true
                });
                results.push({
                    ref,
                    status: "invalid",
                    level: resolver,
                    message: detail
                });
                continue;
            }
            if (ref.symbol) {
                const resolved = resolveSymbol(input.codeDir, normalized, ref.symbol);
                if (!resolved.ok) {
                    const detail = `代码引用 ${ref.path} 的符号/入口「${ref.symbol}」不存在：${resolved.message ?? ""}（ERR-DES-045）。`;
                    errors.push({
                        code: "ERR-DES-045",
                        detail,
                        hard: true
                    });
                    results.push({
                        ref,
                        status: "invalid",
                        level: resolved.level,
                        message: detail
                    });
                    continue;
                }
                if (resolved.level !== "ast") {
                    warn({
                        code: "ERR-DES-045",
                        detail: `符号解析 ${ref.path}#${ref.symbol} 使用 ${resolved.level} 级别（非 AST），需评审核对。`
                    });
                    results.push({
                        ref,
                        status: "degraded",
                        level: resolved.level
                    });
                    resolver = resolver === "ast" ? "ast" : resolved.level;
                } else {
                    results.push({
                        ref,
                        status: "verified",
                        level: "ast"
                    });
                }
            } else {
                results.push({
                    ref,
                    status: "verified",
                    level: "file"
                });
            }
            if (ref.relation && ref.relation !== "none" && ref.target) {
                const targetPath = ref.target.path;
                if (!fileExists(targetPath)) {
                    const detail = `代码引用 ${ref.path} 的关系目标文件不存在：${targetPath}（ERR-DES-044）。`;
                    errors.push({
                        code: "ERR-DES-044",
                        detail,
                        hard: true
                    });
                    results.push({
                        ref,
                        status: "invalid",
                        level: resolver,
                        message: detail
                    });
                    continue;
                }
                if (ref.target.symbol) {
                    const targetResolved = resolveSymbol(input.codeDir, targetPath, ref.target.symbol);
                    if (!targetResolved.ok) {
                        const detail = `关系目标符号不存在：${targetPath}#${ref.target.symbol}（ERR-DES-045）。`;
                        errors.push({
                            code: "ERR-DES-045",
                            detail,
                            hard: true
                        });
                        results.push({
                            ref,
                            status: "invalid",
                            level: targetResolved.level,
                            message: detail
                        });
                        continue;
                    }
                }
                const relation = resolveRelation(input.codeDir, normalized, ref.relation, ref.target);
                if (!relation.verified) {
                    const detail = `调用/影响关系未验证：${ref.path} ${ref.relation} ${targetPath}${ref.target.symbol ? `#${ref.target.symbol}` : ""}；${relation.message ?? ""}`;
                    if (relation.degraded && hasDegradeRecord) {
                        warn({
                            code: "ERR-DES-047",
                            detail
                        });
                        results.push({
                            ref,
                            status: "degraded",
                            level: relation.level,
                            message: detail
                        });
                    } else {
                        errors.push({
                            code: "ERR-DES-047",
                            detail,
                            hard: true
                        });
                        results.push({
                            ref,
                            status: "invalid",
                            level: relation.level,
                            message: detail
                        });
                    }
                } else if (relation.degraded) {
                    warn({
                        code: "ERR-DES-047",
                        detail: relation.message ?? "关系为启发式验证，需评审核对。"
                    });
                    results.push({
                        ref,
                        status: "degraded",
                        level: relation.level,
                        message: relation.message
                    });
                } else {
                    results.push({
                        ref,
                        status: "verified",
                        level: relation.level
                    });
                }
            }
        } else {
            if (exists) {
                const detail = `代码引用 ${ref.path} 声明为「新建」，但文件已存在：应标为现有（existing）或走改造表说明（ERR-DES-046）。`;
                errors.push({
                    code: "ERR-DES-046",
                    detail,
                    hard: true
                });
                results.push({
                    ref,
                    status: "invalid",
                    level: resolver,
                    message: detail
                });
                continue;
            }
            if (ref.target) {
                if (!fileExists(ref.target.path)) {
                    const detail = `新建引用 ${ref.path} 的目标文件不存在：${ref.target.path}（ERR-DES-044）。`;
                    errors.push({
                        code: "ERR-DES-044",
                        detail,
                        hard: true
                    });
                    results.push({
                        ref,
                        status: "invalid",
                        level: resolver,
                        message: detail
                    });
                    continue;
                }
                if (ref.target.symbol) {
                    const targetResolved = resolveSymbol(input.codeDir, ref.target.path, ref.target.symbol);
                    if (!targetResolved.ok) {
                        const detail = `新建引用的目标符号不存在：${ref.target.path}#${ref.target.symbol}（ERR-DES-045）。`;
                        errors.push({
                            code: "ERR-DES-045",
                            detail,
                            hard: true
                        });
                        results.push({
                            ref,
                            status: "invalid",
                            level: targetResolved.level,
                            message: detail
                        });
                        continue;
                    }
                }
            }
            results.push({
                ref,
                status: "verified",
                level: "file"
            });
        }
    }
    for (const tool of input.tools){
        if (!tool.available && (!tool.degrade || isPlaceholderCell(tool.degrade))) {
            warn({
                code: "ERR-DES-047",
                detail: `工具 ${tool.tool} 标记为不可用但缺少降级说明。`
            });
        }
    }
    return {
        refs: results,
        errors,
        warnings,
        resolver,
        ...degrade ? {
            degrade
        } : {},
        digest: digestVerification(results, input, resolver)
    };
}
function digestVerification(results, input, resolver) {
    const canonical = JSON.stringify({
        refs: results.map((item)=>({
                ref: item.ref,
                status: item.status,
                level: item.level
            })),
        tools: input.tools,
        resolver
    });
    return sha256(canonical);
}
export function checkCodeRefsForDesign(markdown, ctx) {
    const issues = [];
    const parsed = parseCodeRefTables(markdown, ctx.sectionNames);
    for (const value of parsed.issues){
        issues.push({
            ...value,
            location: value.location ?? ctx.location
        });
    }
    if (!parsed.hasRefTable) {
        if (parsed.noneReason) {
            if (ctx.mode === "enforced" && parsed.noneReason.length < 6) {
                issues.push({
                    code: "ERR-DES-043",
                    detail: "「无现有实现」理由过短，需说明为何不需要结构化引用。",
                    location: ctx.location
                });
            }
            return {
                issues
            };
        }
        if (ctx.mode === "enforced" || parsed.sectionText.includes("代码现状引用表")) {
            issues.push({
                code: "ERR-DES-043",
                detail: "缺少结构化代码现状/复用引用表（引用类型 | 路径 | 符号/入口 | 关系 | 目标（路径#符号） | 说明）；只写 grep/codegraph/read 工具名不再通过；确无现有实现须写明「无现有实现：<理由>」。",
                location: ctx.location
            });
        } else {
            issues.push({
                code: "ERR-DES-043",
                detail: "未提供结构化代码现状/复用引用表（legacy 兼容提示）。",
                location: ctx.location
            });
        }
        return {
            issues
        };
    }
    if (ctx.requireToolTable !== false && !parsed.hasToolTable) {
        issues.push({
            code: "ERR-DES-043",
            detail: "缺少结构化「工具与降级表」（工具 | 可用性 | 调用/查询 | 结果摘要 | 降级说明）；工具名本身不能作为证据。",
            location: ctx.location
        });
    }
    const verification = verifyCodeRefs({
        refs: parsed.refs,
        tools: parsed.tools,
        codeDir: ctx.codeDir ?? "",
        ...ctx.baseCommit ? {
            baseCommit: ctx.baseCommit
        } : {},
        mode: ctx.mode
    });
    issues.push(...verification.errors, ...verification.warnings);
    return {
        issues,
        verification
    };
}
