import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { buildStateDesignGraph } from "./contract-runtime.js";
import { listExports, resolveSymbol, parserAvailability } from "./symbol-resolve.js";
import { readArtifact } from "./store.js";
import { executionMode } from "./util.js";
import { sectionModeForState, withSectionMode } from "./section-matcher.js";
import { uiMappingRows } from "./ui-design.js";
import { parseIfErrorModel } from "./design-contracts.js";
function safeInside(codeDir, relative) {
    const normalized = relative.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!normalized || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized) || normalized.split("/").includes("..")) {
        return undefined;
    }
    const full = path.resolve(codeDir, normalized);
    if (!full.startsWith(path.resolve(codeDir))) return undefined;
    return full;
}
function readCode(codeDir, relative) {
    const full = safeInside(codeDir, relative);
    if (!full || !existsSync(full)) return undefined;
    try {
        if (statSync(full).isDirectory()) return undefined;
        return readFileSync(full, "utf8");
    } catch  {
        return undefined;
    }
}
function attr(node, names) {
    for (const [key, value] of Object.entries(node.attrs)){
        if (!String(value ?? "").trim()) continue;
        if (names.some((pattern)=>pattern.test(key))) return String(value).trim();
    }
    return "";
}
function splitTokens(value) {
    return value.replace(/`/g, "").split(/[,，、;；|\s]+/).map((item)=>item.trim()).filter((item)=>item.length > 0 && !/^(—|-|无|n\/a)$/i.test(item));
}
function resolveModFile(codeDir, declared) {
    const cleaned = declared.replace(/`/g, "").replace(/^\.\//, "").trim();
    if (!cleaned) return {
        level: "file"
    };
    const full = safeInside(codeDir, cleaned);
    if (!full || !existsSync(full)) return {
        level: "file"
    };
    try {
        if (statSync(full).isDirectory()) {
            for (const name of readdirSync(full)){
                const candidate = `${cleaned.replace(/\/$/, "")}/${name}`;
                const candidateFull = safeInside(codeDir, candidate);
                if (candidateFull && existsSync(candidateFull) && statSync(candidateFull).isFile()) {
                    return {
                        file: candidate,
                        level: "file"
                    };
                }
            }
            return {
                level: "file"
            };
        }
    } catch  {
        return {
            level: "file"
        };
    }
    return {
        file: cleaned.replace(/\\/g, "/"),
        level: "file"
    };
}
const CALLABLE_SIGNATURE = /^([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/;
export function reconcileDesignContent(state, graph) {
    const items = [];
    const blockers = [];
    const warnings = [];
    const designGraph = graph ?? buildStateDesignGraph(state);
    const codeDir = state.codeDir;
    const parser = parserAvailability(codeDir);
    const modNodes = designGraph.nodes.filter((node)=>node.kind === "MOD");
    const modFileById = new Map();
    for (const mod of modNodes){
        const declared = attr(mod, [
            /路径/,
            /文件/
        ]);
        const resolved = resolveModFile(codeDir, declared);
        if (resolved.file) modFileById.set(mod.id, resolved.file);
    }
    const ifByModule = new Map();
    for (const node of designGraph.nodes){
        if (node.kind !== "IF") continue;
        const refs = (node.attrs.refs ?? "").split(",").filter(Boolean);
        const moduleId = refs[0] ?? "";
        const list = ifByModule.get(moduleId) ?? [];
        list.push(node);
        ifByModule.set(moduleId, list);
    }
    for (const mod of modNodes){
        const declared = attr(mod, [
            /路径/,
            /文件/
        ]);
        const resolved = resolveModFile(codeDir, declared);
        const expected = [];
        if (declared) expected.push(`文件:${declared}`);
        const entryCell = attr(mod, [
            /入口\/导出/,
            /导出/,
            /入口/
        ]);
        if (entryCell) expected.push(`入口/导出:${entryCell}`);
        const item = {
            entryId: mod.id,
            kind: "MOD",
            expected,
            actual: [],
            status: "unverified",
            reasons: [],
            verificationLevel: "none"
        };
        if (!declared) {
            item.status = "partial";
            item.reasons.push(`[ERR-IMPL-002] MOD ${mod.id} 未声明文件/路径。`);
        } else if (!resolved.file) {
            item.status = "missing";
            item.reasons.push(`[ERR-IMPL-002] MOD ${mod.id} 声明的文件不存在：${declared}。`);
        } else {
            const modFile = resolved.file;
            item.actual.push({
                file: modFile,
                level: "file"
            });
            const exports = splitTokens(entryCell);
            if (exports.length > 0) {
                if (parser.level === "file") {
                    item.reasons.push(`[ERR-IMPL-003] 当前语言不支持符号解析（level=file），${mod.id} 的入口/导出需真实入口/运行时证据证明：${entryCell}。`);
                    item.status = "unverified";
                } else {
                    const fileExports = listExports(codeDir, modFile).map((entry)=>entry.name);
                    const missing = exports.filter((name)=>!fileExports.some((exp)=>exp === name || exp.endsWith(`.${name}`)) && !resolveSymbol(codeDir, modFile, name).ok);
                    if (missing.length > 0) {
                        item.status = "missing";
                        item.reasons.push(`[ERR-IMPL-003] MOD ${mod.id} 声明的入口/导出未在 ${modFile} 找到：${missing.join("、")}。`);
                    } else {
                        const levels = exports.map((name)=>resolveSymbol(codeDir, modFile, name).level);
                        const level = levels.includes("ast") ? "ast" : levels.includes("heuristic") ? "heuristic" : "file";
                        item.actual[0] = {
                            file: modFile,
                            symbol: exports.join(","),
                            level
                        };
                        item.verificationLevel = level === "ast" ? "ast" : level === "heuristic" ? "heuristic" : "file";
                        item.status = "unverified";
                        item.reasons.push("静态找到入口/导出，但行为仍需运行时/测试证据证明（unverified）。");
                    }
                }
            } else if (!ifByModule.has(mod.id)) {
                const declarative = /无独立入口|声明式|无需入口/.test(JSON.stringify(mod.attrs));
                if (!declarative) {
                    item.status = "partial";
                    item.reasons.push(`[ERR-IMPL-003] MOD ${mod.id} 未声明入口/导出，且不是 IF 模块或显式声明式模块（请补「入口/导出」或「无独立入口：理由」）。`);
                }
            }
        }
        if (item.status === "missing" || item.status === "partial") {
            blockers.push(...item.reasons.filter((reason)=>/ERR-IMPL/.test(reason)));
        }
        items.push(item);
    }
    for (const node of designGraph.nodes.filter((item)=>item.kind === "IF")){
        const moduleId = (node.attrs.refs ?? "").split(",")[0] ?? "";
        const file = modFileById.get(moduleId);
        const signature = attr(node, [
            /签名/
        ]);
        const errorCell = attr(node, [
            /错误模型/,
            /错误码/
        ]);
        const expected = [];
        if (signature) expected.push(`签名:${signature}`);
        if (errorCell) expected.push(`错误模型:${errorCell}`);
        const item = {
            entryId: node.id,
            kind: "IF",
            expected,
            actual: [],
            status: "unverified",
            reasons: [],
            verificationLevel: "none"
        };
        if (!file) {
            item.status = "missing";
            item.reasons.push(`[ERR-IMPL-003] IF ${node.id} 所属模块 ${moduleId || "(未声明)"} 未找到实现文件。`);
        } else {
            const content = readCode(codeDir, file);
            if (content === undefined) {
                item.status = "missing";
                item.reasons.push(`[ERR-IMPL-003] IF ${node.id} 的模块文件不存在：${file}。`);
            } else {
                const symbolMatch = CALLABLE_SIGNATURE.exec(signature.replace(/`/g, ""));
                const symbol = symbolMatch?.[1] ?? "";
                if (symbol && parser.level !== "file") {
                    const resolution = resolveSymbol(codeDir, file, symbol);
                    if (!resolution.ok) {
                        item.status = "missing";
                        item.reasons.push(`[ERR-IMPL-003] IF ${node.id} 的签名符号 ${symbol} 未在 ${file} 找到（${resolution.message ?? resolution.level}）。`);
                    } else {
                        item.actual.push({
                            file,
                            symbol,
                            level: resolution.level === "ast" ? "ast" : resolution.level === "file" ? "file" : "heuristic"
                        });
                        item.verificationLevel = resolution.level === "ast" ? "ast" : resolution.level === "file" ? "file" : "heuristic";
                        if (symbolMatch) {
                            const declaredParams = symbolMatch[2].trim();
                            const declaredCount = declaredParams ? declaredParams.split(",").length : 0;
                            const defLine = new RegExp(`(?:function\\s+${symbol}|const\\s+${symbol}\\s*=|${symbol}\\s*[:=]\\s*(?:async\\s*)?\\(|\\b${symbol}\\s*\\()`).exec(content)?.[0];
                            if (defLine && /\($/.test(defLine) === false) {
                                const actualParams = /\(([^)]*)\)/.exec(new RegExp(`(?:function\\s+${symbol}\\s*|const\\s+${symbol}\\s*=\\s*(?:async\\s*)?)\\x28([^)]*)\\x29`).exec(content)?.[0] ?? "")?.[1];
                                if (actualParams !== undefined) {
                                    const actualCount = actualParams.trim() ? actualParams.split(",").length : 0;
                                    if (actualCount !== declaredCount) {
                                        item.status = "partial";
                                        item.reasons.push(`[ERR-IMPL-003] IF ${node.id} 签名参数数量不一致（声明 ${declaredCount}，实现 ${actualCount}）。`);
                                    }
                                }
                            }
                        }
                    }
                } else if (symbol && parser.level === "file") {
                    const found = content.includes(symbol);
                    if (found) {
                        item.actual.push({
                            file,
                            symbol,
                            level: "file"
                        });
                        item.reasons.push(`[ERR-IMPL-003] 不支持符号解析，IF ${node.id} 需真实入口/运行时证据证明 ${symbol}。`);
                    } else {
                        item.status = "unverified";
                        item.reasons.push(`[ERR-IMPL-003] 文件级解析未能确认 ${symbol}（level=file），需真实入口/运行时证据证明。`);
                    }
                }
            }
        }
        if (item.status !== "missing") {
            const model = parseIfErrorModel(errorCell);
            const codes = [
                ...(model.entries ?? []).map((entry)=>entry.code),
                ...splitTokens(errorCell).filter((token)=>/^[A-Z][A-Z0-9_]{1,31}$/.test(token))
            ];
            const content = file ? readCode(codeDir, file) : undefined;
            if (content !== undefined && codes.length > 0) {
                const missingCodes = [
                    ...new Set(codes)
                ].filter((code)=>!content.includes(code));
                if (missingCodes.length > 0) {
                    item.status = "partial";
                    item.reasons.push(`[ERR-IMPL-003] IF ${node.id} 的错误分支 / 错误码未在实现中找到：${missingCodes.join("、")}（需错误类型/throw/return 分支 + 运行证据）。`);
                } else if (item.status === "unverified") {
                    item.reasons.push(`错误分支/错误码静态存在，仍待 WB/DTC + 运行证据证明（unverified）。`);
                }
            }
        }
        if (item.status === "missing" || item.status === "partial") {
            blockers.push(...item.reasons.filter((reason)=>/ERR-IMPL/.test(reason)));
        }
        items.push(item);
    }
    for (const node of designGraph.nodes.filter((item)=>item.kind === "ERRBRANCH")){
        const ifId = node.attrs.ifId ?? "";
        const ifNode = designGraph.nodes.find((item)=>item.id === ifId);
        const moduleId = (ifNode?.attrs.refs ?? "").split(",")[0] ?? "";
        const file = modFileById.get(moduleId);
        const code = node.attrs.code ?? node.id.split("/").pop() ?? "";
        const content = file ? readCode(codeDir, file) : undefined;
        const item = {
            entryId: node.id,
            kind: "ERRBRANCH",
            expected: [
                `错误分支:${ifId}/${code}`
            ],
            actual: [],
            status: "unverified",
            reasons: [],
            verificationLevel: "none"
        };
        if (!content) {
            item.status = "missing";
            item.reasons.push(`[ERR-IMPL-003] 错误分支 ${node.id} 所属模块文件不存在。`);
        } else if (content.includes(code)) {
            item.actual.push({
                file: file,
                symbol: code,
                level: "heuristic"
            });
            item.verificationLevel = "heuristic";
            item.reasons.push(`错误分支 ${code} 静态存在，需负例运行证据证明（unverified）。`);
        } else {
            item.status = "partial";
            item.reasons.push(`[ERR-IMPL-003] 错误分支 ${node.id} 的 ${code} 未在 ${file} 找到实现。`);
        }
        if (item.status === "missing" || item.status === "partial") {
            blockers.push(...item.reasons.filter((reason)=>/ERR-IMPL/.test(reason)));
        }
        items.push(item);
    }
    const designMarkdown = executionMode(state) === "simple" ? readArtifact(state.controlDir, state.id, "simple-design") ?? "" : readArtifact(state.controlDir, state.id, "design-p2") ?? "";
    const uiRows = withSectionMode(sectionModeForState(state), ()=>uiMappingRows(designMarkdown));
    for (const row of uiRows){
        if (!/^UI-\d{3}$/.test(row.id)) continue;
        const selectors = row.dom.split("|").map((item)=>item.trim()).filter(Boolean);
        const item = {
            entryId: row.id,
            kind: "UI",
            expected: [
                ...row.files.length ? [
                    `文件:${row.files.join(",")}`
                ] : [],
                ...selectors.length ? [
                    `选择器:${selectors.join("|")}`
                ] : []
            ],
            actual: [],
            status: "unverified",
            reasons: [],
            verificationLevel: "none"
        };
        if (row.files.length === 0) {
            item.status = "missing";
            item.reasons.push(`[ERR-IMPL-002] UI ${row.id} 未声明实现文件。`);
        } else {
            const files = row.files.filter((file)=>readCode(codeDir, file) !== undefined);
            if (files.length === 0) {
                item.status = "missing";
                item.reasons.push(`[ERR-IMPL-002] UI ${row.id} 的声明文件不存在：${row.files.join("、")}。`);
            } else {
                item.actual.push({
                    file: files[0],
                    level: "heuristic"
                });
                const selectorTokens = selectors.flatMap((selector)=>selector.split(",").map((part)=>part.trim()).flatMap((part)=>{
                        const id = /^#([\w-]+)$/.exec(part)?.[1];
                        const cls = /^\.([\w-]+)$/.exec(part)?.[1];
                        const attrName = /^\[([\w-]+)/.exec(part)?.[1];
                        return [
                            id,
                            cls,
                            attrName,
                            part
                        ].filter((value)=>Boolean(value));
                    }));
                const contents = files.map((file)=>readCode(codeDir, file) ?? "").join("\n");
                const found = selectorTokens.some((token)=>new RegExp(`[#.]${token}\\b|\\b${token}\\b\\s*[=\\]:]|["'\`]${token}["'\`]`).test(contents) || contents.includes(token));
                if (!found) {
                    item.status = "missing";
                    item.reasons.push(`[ERR-IMPL-002] UI ${row.id} 声明的选择器未在实现文件中找到：${row.dom}（${files.join("、")}）。`);
                } else {
                    item.verificationLevel = "heuristic";
                    item.reasons.push(`选择器静态存在，最终 complete 需 M4 的 SMOKE_UI_OK 当前证据（unverified）。`);
                }
            }
        }
        if (item.status === "missing" || item.status === "partial") {
            blockers.push(...item.reasons.filter((reason)=>/ERR-IMPL/.test(reason)));
        }
        items.push(item);
    }
    for (const node of designGraph.nodes.filter((item)=>item.kind === "FIELD" || item.kind === "FRAME")){
        const refs = (node.attrs.refs ?? "").split(",").filter(Boolean);
        let moduleId = "";
        for (const ref of refs){
            if (modFileById.has(ref)) moduleId = ref;
            else if (ref.startsWith("IF-")) {
                const ifNode = designGraph.nodes.find((item)=>item.id === ref);
                const modRef = (ifNode?.attrs.refs ?? "").split(",")[0] ?? "";
                if (modFileById.has(modRef)) moduleId = modRef;
            } else if (ref.startsWith("FRAME-")) {
                const frameNode = designGraph.nodes.find((item)=>item.id === ref);
                const frameRefs = (frameNode?.attrs.refs ?? "").split(",");
                const candidate = frameRefs.find((item)=>modFileById.has(item));
                if (candidate) moduleId = candidate;
            }
        }
        const file = modFileById.get(moduleId);
        const fieldName = attr(node, [
            /字段名/,
            /字段/,
            /名称/
        ]) || node.id.replace(/^(FIELD|FRAME)-/, "");
        const item = {
            entryId: node.id,
            kind: node.kind,
            expected: [
                `字段:${fieldName}`
            ],
            actual: [],
            status: "unverified",
            reasons: [],
            verificationLevel: "none"
        };
        if (!file) {
            item.status = "partial";
            item.reasons.push(`[ERR-IMPL-003] 契约 ${node.id} 找不到所属实现文件，无法静态确认字段 ${fieldName}。`);
        } else {
            const content = readCode(codeDir, file);
            if (content !== undefined && content.includes(fieldName)) {
                item.actual.push({
                    file,
                    symbol: fieldName,
                    level: "heuristic"
                });
                item.verificationLevel = "heuristic";
                item.reasons.push(`字段 ${fieldName} 静态出现，生产→帧→消费运行时证据需 M6 REQ_CONTRACT_RESULT（unverified）。`);
            } else if (content !== undefined) {
                item.status = "partial";
                item.reasons.push(`[ERR-IMPL-003] 契约 ${node.id} 的字段 ${fieldName} 未在 ${file} 找到。`);
            }
        }
        if (item.status === "missing" || item.status === "partial") {
            blockers.push(...item.reasons.filter((reason)=>/ERR-IMPL/.test(reason)));
        }
        items.push(item);
    }
    for (const node of designGraph.nodes.filter((item)=>item.kind === "STATE" || item.kind === "TRANSITION")){
        const name = attr(node, [
            /状态/,
            /事件/,
            /名称/
        ]) || node.id;
        const moduleCell = attr(node, [
            /所属模块/,
            /模块/
        ]);
        const moduleId = splitTokens(moduleCell)[0] ?? "";
        const file = modFileById.get(moduleId);
        const item = {
            entryId: node.id,
            kind: "STATE",
            expected: [
                `状态/事件:${name}`
            ],
            actual: [],
            status: "unverified",
            reasons: [],
            verificationLevel: "none"
        };
        if (!file) {
            item.status = "partial";
            item.reasons.push(`[ERR-IMPL-003] ${node.kind} ${node.id} 找不到所属模块实现文件。`);
        } else {
            const content = readCode(codeDir, file);
            if (content !== undefined && content.includes(name)) {
                item.actual.push({
                    file,
                    symbol: name,
                    level: "heuristic"
                });
                item.verificationLevel = "heuristic";
                item.reasons.push(`状态/事件分支静态存在，最终由 WB/TC 执行证明（unverified）。`);
            } else if (content !== undefined) {
                item.status = "partial";
                item.reasons.push(`[ERR-IMPL-003] ${node.kind} ${node.id} 的「${name}」未在 ${file} 找到状态/事件处理分支。`);
            }
        }
        if (item.status === "missing" || item.status === "partial") {
            blockers.push(...item.reasons.filter((reason)=>/ERR-IMPL/.test(reason)));
        }
        items.push(item);
    }
    return {
        items,
        blockers,
        warnings
    };
}
export function contentReconciliationBlockers(state) {
    if (state.implementationMatrixMode !== "enforced") return {
        blockers: [],
        warnings: [],
        items: []
    };
    try {
        const result = reconcileDesignContent(state);
        return {
            blockers: result.blockers,
            warnings: result.warnings,
            items: result.items
        };
    } catch (error) {
        return {
            blockers: [
                `[ERR-IMPL-002] 内容级对账失败：${error.message}`
            ],
            warnings: [],
            items: []
        };
    }
}
