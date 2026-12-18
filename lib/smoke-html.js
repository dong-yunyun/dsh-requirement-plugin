import { sha256 } from "./util.js";
export const SMOKE_HTML_MAX_BYTES = 512 * 1024;
export function extractSmokeHtml(text) {
    const errors = [];
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    let start = -1;
    let end = -1;
    let declaredHash;
    for(let index = 0; index < lines.length; index += 1){
        const line = lines[index].trim();
        if (line.startsWith("SMOKE_PAGE_HTML_BEGIN")) {
            start = index;
            const hashMatch = /\bsha256\s*=\s*([a-f0-9]+)/i.exec(line);
            if (hashMatch) declaredHash = hashMatch[1].toLowerCase();
            break;
        }
    }
    if (start < 0) return {
        errors
    };
    for(let index = start + 1; index < lines.length; index += 1){
        if (lines[index].trim() === "SMOKE_PAGE_HTML_END" || lines[index].trim().startsWith("SMOKE_PAGE_HTML_END")) {
            end = index;
            break;
        }
    }
    if (end < 0) {
        errors.push("[ERR-SMOKE-040] 捕获页面 HTML 缺少结束标记 SMOKE_PAGE_HTML_END。");
        return {
            errors,
            ...declaredHash ? {
                declaredHash
            } : {}
        };
    }
    const html = lines.slice(start + 1, end).join("\n");
    const bytes = Buffer.byteLength(html, "utf8");
    if (bytes > SMOKE_HTML_MAX_BYTES) {
        errors.push(`[ERR-SMOKE-040] 捕获页面 HTML 超过 ${SMOKE_HTML_MAX_BYTES} 字节上限（${bytes}）。`);
        return {
            html,
            declaredHash,
            htmlBytes: bytes,
            errors,
            ...declaredHash ? {
                htmlHash: sha256(html)
            } : {}
        };
    }
    const htmlHash = sha256(html);
    if (declaredHash && declaredHash !== htmlHash) {
        errors.push(`[ERR-SMOKE-041] 捕获页面 HTML 的 sha256 与自报值不一致（实际 ${htmlHash.slice(0, 16)}…，自报 ${declaredHash.slice(0, 16)}…）。`);
    }
    return {
        html,
        ...declaredHash ? {
            declaredHash
        } : {},
        htmlBytes: bytes,
        htmlHash,
        errors
    };
}
export function normalizeSmokeUrl(raw, pageUrl, baseUrl) {
    return normalizeUrl(raw, pageUrl, baseUrl);
}
function normalizeUrl(raw, pageUrl, baseUrl) {
    const cleaned = raw.trim().replace(/^['"]|['"]$/g, "");
    if (!cleaned) return undefined;
    if (/^(data|blob|javascript|mailto|tel):/i.test(cleaned) || cleaned.startsWith("#")) return undefined;
    try {
        const absolutePage = /^https?:\/\//i.test(pageUrl) ? pageUrl : `http://127.0.0.1${pageUrl.startsWith("/") ? pageUrl : `/${pageUrl}`}`;
        let absoluteBase = baseUrl;
        if (absoluteBase && !/^https?:\/\//i.test(absoluteBase)) {
            absoluteBase = new URL(absoluteBase, absolutePage).href;
        }
        const resolved = new URL(cleaned, absoluteBase ?? absolutePage);
        const page = new URL(absolutePage);
        if (resolved.origin === page.origin) {
            return `${resolved.pathname}${resolved.search}`;
        }
        return resolved.href;
    } catch  {
        if (/^https?:\/\//i.test(cleaned)) return cleaned;
        return undefined;
    }
}
function collectCssUrls(css) {
    const out = [];
    for (const match of css.matchAll(/url\(\s*([^)]+?)\s*\)/gi)){
        if (match[1]) out.push(match[1]);
    }
    for (const match of css.matchAll(/@import\s+(?:url\()?\s*["']?([^"')]+)["']?\s*\)?/gi)){
        if (match[1]) out.push(match[1]);
    }
    return out;
}
export function recomputeHtmlAssets(html, pageUrl) {
    const assets = new Set();
    const add = (raw, baseUrl)=>{
        if (!raw) return;
        const normalized = normalizeUrl(raw, pageUrl, baseUrl);
        if (normalized) assets.add(normalized);
    };
    const body = html.replace(/<!--[\s\S]*?-->/g, "");
    for (const match of body.matchAll(/<script\b[^>]*\bsrc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)[^>]*>/gi)){
        add(match[1]);
    }
    for (const match of body.matchAll(/<link\b[^>]*>/gi)){
        const tag = match[0];
        const rel = /\brel\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i.exec(tag)?.[1]?.replace(/['"]/g, "").toLowerCase() ?? "";
        const href = /\bhref\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i.exec(tag)?.[1];
        if (/(stylesheet|preload|icon|modulepreload|manifest)/.test(rel) || /\bhref\b/i.test(tag)) {
            if (/(stylesheet|preload|icon|modulepreload|manifest)/.test(rel)) add(href);
        }
    }
    for (const match of body.matchAll(/<(?:img|source|video|audio|iframe|embed)\b[^>]*\bsrc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)[^>]*>/gi)){
        add(match[1]);
    }
    for (const match of body.matchAll(/<(?:img|source)\b[^>]*\bsrcset\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)[^>]*>/gi)){
        const value = match[1]?.replace(/['"]/g, "") ?? "";
        for (const part of value.split(",")){
            const url = part.trim().split(/\s+/)[0];
            add(url);
        }
    }
    for (const match of body.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)){
        for (const url of collectCssUrls(match[1] ?? ""))add(url);
    }
    for (const match of body.matchAll(/\bstyle\s*=\s*("[^"]*"|'[^']*')/gi)){
        for (const url of collectCssUrls(match[1]?.replace(/^['"]|['"]$/g, "") ?? ""))add(url);
    }
    return [
        ...assets
    ].sort();
}
export function parseUiAssertionLine(line, lineNo) {
    const trimmed = line.trim();
    const kind = trimmed.startsWith("SMOKE_UI_OK") ? "ok" : trimmed.startsWith("SMOKE_UI_NEG") ? "neg" : undefined;
    if (!kind) return {};
    const value = (key)=>new RegExp(`\\b${key}\\s*=\\s*([^\\s]+)`, "i").exec(trimmed)?.[1]?.replace(/^['"]|['"]$/g, "") ?? "";
    const id = value("id");
    const selector = value("selector");
    const visibleRaw = value("visible").toLowerCase();
    const action = value("action");
    const state = value("state");
    const expect = value("expect") || "present";
    const result = value("result") || "ok";
    if (!/^UI-\d{3}$/.test(id)) {
        return {
            error: `[ERR-SMOKE-042] SMOKE_UI 行缺少合法 id=UI-NNN（第 ${lineNo} 行）。`
        };
    }
    if (!selector) {
        return {
            error: `[ERR-SMOKE-042] ${kind === "ok" ? "SMOKE_UI_OK" : "SMOKE_UI_NEG"} ${id} 缺少 selector（第 ${lineNo} 行）。`
        };
    }
    if (visibleRaw !== "true" && visibleRaw !== "false") {
        return {
            error: `[ERR-SMOKE-042] ${id} 的 visible 必须为 true/false（第 ${lineNo} 行）。`
        };
    }
    if (![
        "present",
        "absent"
    ].includes(expect)) {
        return {
            error: `[ERR-SMOKE-042] ${id} 的 expect 必须为 present/absent（第 ${lineNo} 行）。`
        };
    }
    if (![
        "ok",
        "fail"
    ].includes(result)) {
        return {
            error: `[ERR-SMOKE-042] ${id} 的 result 必须为 ok/fail（第 ${lineNo} 行）。`
        };
    }
    if (!action) {
        return {
            error: `[ERR-SMOKE-042] ${id} 缺少 action（第 ${lineNo} 行）。`
        };
    }
    if (!state) {
        return {
            error: `[ERR-SMOKE-042] ${id} 缺少 state（第 ${lineNo} 行）。`
        };
    }
    const visible = visibleRaw === "true";
    if (expect === "present" && !visible) {
        return {
            error: `[ERR-SMOKE-043] ${id} expect=present 但 visible=false（第 ${lineNo} 行）。`
        };
    }
    if (expect === "absent" && visible) {
        return {
            error: `[ERR-SMOKE-043] ${id} expect=absent 但 visible=true（第 ${lineNo} 行）。`
        };
    }
    return {
        assertion: {
            kind,
            id,
            selector,
            visible,
            action,
            state,
            expect,
            result: result,
            line: lineNo
        }
    };
}
export function normalizeSelector(selector) {
    return selector.replace(/["'`]/g, "").replace(/\s+/g, " ").trim();
}
export function analyzeUiAssertions(assertions, rows) {
    const errors = [];
    const declared = new Map(rows.filter((row)=>/^UI-\d{3}$/.test(row.id)).map((row)=>[
            row.id,
            row
        ]));
    for (const assertion of assertions){
        if (assertion.result !== "ok") {
            errors.push(`[ERR-SMOKE-044] UI 断言 ${assertion.id} 结果为 fail（第 ${assertion.line} 行）。`);
        }
        const row = declared.get(assertion.id);
        if (!row) {
            errors.push(`[ERR-SMOKE-044] UI 断言 id=${assertion.id} 不在设计界面元素映射表中。`);
            continue;
        }
        const candidates = row.dom.split("|").map((item)=>normalizeSelector(item)).filter(Boolean);
        if (candidates.length > 0 && !candidates.includes(normalizeSelector(assertion.selector))) {
            errors.push(`[ERR-SMOKE-045] UI 断言 ${assertion.id} selector=${assertion.selector} 不在设计声明的候选选择器（${row.dom}）中。`);
        }
    }
    for (const row of declared.values()){
        const passing = assertions.filter((item)=>item.id === row.id && item.result === "ok");
        if (passing.length === 0) {
            errors.push(`[ERR-SMOKE-044] 设计声明的界面元素 ${row.id} 缺少通过的 SMOKE_UI_OK 断言。`);
            continue;
        }
        for (const state of row.states){
            if (state === "—" || state === "-") continue;
            const observedState = passing.some((item)=>normalizeSelector(item.state) === normalizeSelector(state));
            if (!observedState) {
                errors.push(`[ERR-SMOKE-046] 界面元素 ${row.id} 的设计状态「${state}」未被任何通过的断言观察到。`);
            }
        }
        for (const action of row.actions){
            const normalizedAction = normalizeSelector(action);
            if (!normalizedAction || normalizedAction === "—" || normalizedAction === "-") continue;
            const [verb, target] = normalizedAction.split(":");
            const matched = passing.some((item)=>{
                if (normalizeSelector(item.action) === normalizedAction) return true;
                if (target) {
                    return normalizeSelector(item.action) === normalizeSelector(verb) && normalizeSelector(item.selector) === normalizeSelector(target);
                }
                return normalizeSelector(item.action) === normalizedAction;
            });
            if (!matched) {
                errors.push(`[ERR-SMOKE-047] 界面元素 ${row.id} 的关键操作「${action}」未被执行（缺少对应 SMOKE_UI_OK 断言）。`);
            }
        }
        const counter = row.counterexamples.join(" ").trim();
        if (counter) {
            const notApplicable = /^(反例[：:]\s*)?不适用[：:]/.test(counter) || /不适用/.test(counter);
            if (!notApplicable) {
                const negativeCovered = assertions.some((item)=>item.id === row.id && (item.kind === "neg" && item.result === "ok" || item.expect === "absent" && item.result === "ok"));
                if (!negativeCovered) {
                    errors.push(`[ERR-SMOKE-048] 界面元素 ${row.id} 声明的反例（${counter}）缺少通过的 SMOKE_UI_NEG/expect=absent 断言。`);
                }
            }
        }
    }
    return {
        assertions,
        errors
    };
}
