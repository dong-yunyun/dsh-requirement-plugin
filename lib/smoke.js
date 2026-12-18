import path from "node:path";
import { buildDesignRegistry } from "./design-registry.js";
import { changedFiles, isGitRepo } from "./git.js";
import { evidenceFreshForSlot, slotContextForState } from "./slot-matrix.js";
import { readArtifact, requirementDir } from "./store.js";
import { executionMode } from "./util.js";
import { isUiRequirement } from "./ui-design.js";
import { escalationAcceptsKey } from "./escalation-match.js";
import { issue, pushIssue } from "./issues.js";
import { getProtocol, protocolRules } from "./protocol-registry.js";
import { sectionModeForState, withSectionMode } from "./section-matcher.js";
import { PathError, resolveInside } from "./paths.js";
import { readEvidenceLog } from "./archive.js";
import { redactSecrets } from "./redact.js";
export const SMOKE_BROWSER_ACCEPT_ITEM = "smoke:browser";
export const SMOKE_GATE_STAGES = [
    "development",
    "code_review",
    "test_code_review",
    "testing",
    "ga_analysis"
];
const SMOKE_RULES = protocolRules("smoke.log");
function markerPattern(marker) {
    return new RegExp(`\\b${marker}\\b`);
}
function outputHeaderPattern() {
    const sections = (SMOKE_RULES.outputSections ?? [
        "stdout",
        "stderr"
    ]).join("|");
    return new RegExp(`^## (?:${sections})\\s*$`);
}
function viewportPattern() {
    const { width, height, fractionSeparators } = SMOKE_RULES.browser.viewport;
    const separators = (fractionSeparators ?? [
        "x",
        "×"
    ]).map((sep)=>sep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("");
    return new RegExp(`viewport\\s*=\\s*${width}\\s*[${separators}]\\s*${height}`, "i");
}
function validExampleLine(marker) {
    const examples = getProtocol("smoke.log")?.examples.valid ?? [];
    for (const example of examples){
        const line = example.text.split("\n").find((item)=>item.startsWith(marker));
        if (line) return line;
    }
    return marker;
}
function lineValue(line, key) {
    const match = new RegExp(`\\b${key}\\s*=\\s*([^\\s]+)`, "i").exec(line);
    return (match?.[1] ?? "").trim();
}
function outputPortionLines(text) {
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    const header = outputHeaderPattern();
    if (!lines.some((line)=>header.test(line))) {
        return lines.map((line, index)=>({
                line,
                lineNo: index + 1
            }));
    }
    const kept = [];
    let inOutput = false;
    for(let index = 0; index < lines.length; index += 1){
        const line = lines[index];
        if (header.test(line)) {
            inOutput = true;
            continue;
        }
        if (/^##\s+/.test(line)) {
            inOutput = false;
            continue;
        }
        if (inOutput) kept.push({
            line,
            lineNo: index + 1
        });
    }
    return kept;
}
export function analyzeSmokeLog(text) {
    const sink = {
        errors: [],
        warnings: [],
        issues: []
    };
    const markers = SMOKE_RULES.markers;
    const validLines = {
        http: validExampleLine(markers.http),
        asset: validExampleLine(markers.asset),
        summary: validExampleLine(markers.summary),
        browser: validExampleLine(markers.browser)
    };
    const rawText = text.replace(/\r\n/g, "\n");
    const lowerMarkers = [
        markers.http,
        markers.asset,
        markers.summary,
        markers.browser
    ].map((marker)=>marker.toLowerCase()).filter((marker)=>new RegExp(`\\b${marker}\\b`).test(rawText));
    const headerOnly = rawText !== outputPortionLines(text).map((entry)=>entry.line).join("\n") && [
        markers.http,
        markers.asset,
        markers.summary
    ].some((marker)=>markerPattern(marker).test(rawText));
    const missingRule = ()=>lowerMarkers.length > 0 ? "smoke.marker.case" : headerOnly ? "smoke.output.section" : "";
    const add = (code, params, meta)=>{
        pushIssue(sink, code, params, "smoke 日志", {
            protocol: "smoke.log",
            protocolVersion: "1.0",
            ...meta ?? {}
        });
    };
    const lineLocation = (lineNo)=>`smoke.log:L${lineNo}`;
    const errors = sink.errors;
    const output = outputPortionLines(text);
    const lines = output.map((entry)=>entry.line);
    const lineNumbers = new Map();
    for (const entry of output){
        if (!lineNumbers.has(entry.line)) lineNumbers.set(entry.line, entry.lineNo);
    }
    const locationOf = (line)=>lineLocation(lineNumbers.get(line) ?? 0);
    const httpLines = lines.filter((line)=>markerPattern(markers.http).test(line));
    if (httpLines.length === 0) {
        add("ERR-SMOKE-010", undefined, {
            rule: missingRule() || "smoke.http.missing",
            expected: `至少一行 ${markers.http}`,
            received: "(未找到)",
            fixExample: validLines.http
        });
    }
    for (const line of httpLines){
        const status = lineValue(line, "status");
        const mime = lineValue(line, "mime");
        const excerpt = redactSecrets(line.trim().slice(0, 120));
        if (status !== SMOKE_RULES.http.statusValue) {
            add("ERR-SMOKE-011", {
                line: excerpt
            }, {
                rule: "smoke.http.status",
                location: locationOf(line),
                expected: `status=${SMOKE_RULES.http.statusValue}（字段值不得带引号）`,
                received: status || "(缺失)",
                fixExample: validLines.http
            });
        }
        if (!mime) {
            add("ERR-SMOKE-012", {
                line: excerpt
            }, {
                rule: "smoke.http.mime",
                location: locationOf(line),
                expected: "mime=<非空 MIME 类型>",
                received: "(缺失)",
                fixExample: validLines.http
            });
        }
    }
    const assetLines = lines.filter((line)=>markerPattern(markers.asset).test(line));
    const summaryLines = lines.filter((line)=>markerPattern(markers.summary).test(line));
    if (summaryLines.length === 0) {
        add("ERR-SMOKE-013", undefined, {
            rule: missingRule() || "smoke.summary.missing",
            expected: `至少一行 ${markers.summary}`,
            received: "(未找到)",
            fixExample: validLines.summary
        });
    }
    if (assetLines.length === 0) {
        add("ERR-SMOKE-014", undefined, {
            rule: missingRule() || "smoke.asset.missing",
            expected: `至少一行 ${markers.asset}`,
            received: "(未找到)",
            fixExample: validLines.asset
        });
    }
    for (const line of assetLines){
        const status = lineValue(line, "status");
        const mime = lineValue(line, "mime");
        const bytesRaw = lineValue(line, "bytes");
        const bytes = Number.parseInt(bytesRaw, 10);
        const excerpt = redactSecrets(line.trim().slice(0, 120));
        if (status !== SMOKE_RULES.asset.statusValue) {
            add("ERR-SMOKE-015", {
                line: excerpt
            }, {
                rule: "smoke.asset.status",
                location: locationOf(line),
                expected: `status=${SMOKE_RULES.asset.statusValue}`,
                received: status || "(缺失)",
                fixExample: validLines.asset
            });
        }
        if (!mime) {
            add("ERR-SMOKE-016", {
                line: excerpt
            }, {
                rule: "smoke.asset.mime",
                location: locationOf(line),
                expected: "mime=<非空 MIME 类型>",
                received: "(缺失)",
                fixExample: validLines.asset
            });
        }
        if (!Number.isFinite(bytes) || bytes < (SMOKE_RULES.asset.bytesMin ?? 1)) {
            add("ERR-SMOKE-017", {
                line: excerpt
            }, {
                rule: "smoke.asset.bytes",
                location: locationOf(line),
                expected: `bytes=<整数 ≥ ${SMOKE_RULES.asset.bytesMin ?? 1}>`,
                received: bytesRaw || "(缺失)",
                fixExample: validLines.asset
            });
        }
    }
    for (const line of summaryLines){
        const count = Number.parseInt(lineValue(line, "count"), 10);
        const excerpt = redactSecrets(line.trim().slice(0, 120));
        if (!Number.isFinite(count)) {
            add("ERR-SMOKE-018", {
                line: excerpt
            }, {
                rule: "smoke.summary.count",
                location: locationOf(line),
                expected: "count=<n>",
                received: "(缺失)",
                fixExample: validLines.summary
            });
        } else if (SMOKE_RULES.summary.countEqualsAssetLines && count !== assetLines.length) {
            add("ERR-SMOKE-019", {
                count,
                lines: assetLines.length
            }, {
                rule: "smoke.summary.count",
                location: locationOf(line),
                expected: `count=${assetLines.length}（与 ${markers.asset} 明细行数一致）`,
                received: `count=${count}`,
                fixExample: validLines.summary
            });
        }
    }
    const browserLines = lines.filter((line)=>markerPattern(markers.browser).test(line));
    const viewportRe = viewportPattern();
    let validBrowser = 0;
    for (const line of browserLines){
        const viewportOk = viewportRe.test(line);
        const interaction = /\binteraction\s*=\s*(\S.*)$/i.exec(line)?.[1]?.trim() ?? "";
        const excerpt = redactSecrets(line.trim().slice(0, 120));
        if (!viewportOk) {
            add("ERR-SMOKE-020", {
                line: excerpt
            }, {
                rule: "smoke.browser.viewport",
                location: locationOf(line),
                expected: `viewport=${SMOKE_RULES.browser.viewport.width}x${SMOKE_RULES.browser.viewport.height}`,
                received: lineValue(line, "viewport") || "(缺失)",
                fixExample: validLines.browser
            });
        }
        if (interaction.length < (SMOKE_RULES.browser.interactionMinChars ?? 2)) {
            add("ERR-SMOKE-021", {
                line: excerpt
            }, {
                rule: "smoke.browser.interaction",
                location: locationOf(line),
                expected: `interaction=<至少 ${SMOKE_RULES.browser.interactionMinChars ?? 2} 个字符的动作>`,
                received: interaction || "(缺失)",
                fixExample: validLines.browser
            });
        }
        if (viewportOk && interaction.length >= (SMOKE_RULES.browser.interactionMinChars ?? 2)) validBrowser += 1;
    }
    return {
        ok: errors.length === 0,
        hasBrowser: validBrowser > 0,
        errors,
        issues: sink.issues
    };
}
export function isFrontendAssetPath(file) {
    const normalized = file.replace(/\\/g, "/").toLowerCase();
    if (/\.(html?|css|scss|sass|less|vue|svelte|jsx|tsx)$/.test(normalized)) return true;
    if (/\.(m?js|cjs|ts)$/.test(normalized)) {
        return /(^|\/)(public|static|assets|web|frontend|client|ui|www)\//.test(normalized);
    }
    return false;
}
function designRegistryForState(state) {
    const mode = executionMode(state);
    const sectionMode = sectionModeForState(state);
    const build = ()=>{
        if (mode === "simple") {
            return buildDesignRegistry({
                mode,
                sectionMode,
                simpleDesignMarkdown: readArtifact(state.controlDir, state.id, "simple-design") ?? ""
            });
        }
        return buildDesignRegistry({
            mode,
            sectionMode,
            clarificationMarkdown: readArtifact(state.controlDir, state.id, "clarification") ?? "",
            p1Markdown: readArtifact(state.controlDir, state.id, "design-p1") ?? "",
            p2Markdown: readArtifact(state.controlDir, state.id, "design-p2") ?? ""
        });
    };
    return withSectionMode(sectionMode, build);
}
export function smokeRequirement(state) {
    const reasons = [];
    const mode = executionMode(state);
    if (mode === "simple") {
        const simple = readArtifact(state.controlDir, state.id, "simple-design") ?? "";
        if (isUiRequirement(simple)) reasons.push("界面类需求（简易设计声明/界面关键词）");
    } else {
        const clarification = readArtifact(state.controlDir, state.id, "clarification") ?? "";
        if (isUiRequirement(clarification)) reasons.push("界面类需求（澄清件声明/界面关键词）");
    }
    const registry = designRegistryForState(state);
    for (const file of registry.files){
        if (isFrontendAssetPath(file.path)) {
            reasons.push(`设计声明的交付文件属于前端/静态资源：${file.path}`);
        }
    }
    if (state.baseCommit && isGitRepo(state.codeDir)) {
        try {
            for (const file of changedFiles(state.codeDir, state.baseCommit)){
                if (isFrontendAssetPath(file)) reasons.push(`本次 diff 含前端/静态资源文件：${file}`);
            }
        } catch  {}
    }
    const unique = [
        ...new Set(reasons)
    ];
    return {
        required: unique.length > 0,
        reasons: unique
    };
}
export function smokeEvidenceIssues(state) {
    if (!SMOKE_GATE_STAGES.includes(state.stage)) return [];
    const need = smokeRequirement(state);
    if (!need.required) return [];
    const sink = {
        errors: [],
        warnings: [],
        issues: []
    };
    const add = (code, params)=>{
        pushIssue(sink, code, params, "smoke");
    };
    const base = `界面类交付需要真实入口冒烟证据（原因：${need.reasons.slice(0, 3).join("；")}）`;
    const latest = state.evidence.filter((item)=>!item.baseline && item.kind === "smoke").at(-1);
    if (!latest) {
        add("ERR-SMOKE-030", {
            base
        });
        return sink.issues;
    }
    if (latest.exitCode !== 0) {
        add("ERR-SMOKE-031", {
            base,
            id: latest.id,
            exitCode: latest.exitCode
        });
    }
    if (state.baseCommit) {
        try {
            const ctx = slotContextForState(state);
            if (!evidenceFreshForSlot(latest, "smoke", ctx).fresh) {
                add("ERR-SMOKE-032", {
                    base,
                    id: latest.id
                });
            }
        } catch (error) {
            add("ERR-SMOKE-033", {
                base,
                error: error.message
            });
        }
    }
    let log = "";
    let safeLogPath;
    try {
        const reqDir = requirementDir(state.controlDir, state.id);
        safeLogPath = resolveInside(reqDir, path.relative(reqDir, latest.logPath)).absolute;
    } catch (error) {
        if (error instanceof PathError) {
            add("ERR-SEC-001", {
                candidate: latest.logPath
            });
        } else {
            add("ERR-SMOKE-034", {
                base,
                id: latest.id,
                path: latest.logPath
            });
        }
        return sink.issues;
    }
    try {
        log = readEvidenceLog(safeLogPath);
    } catch  {
        add("ERR-SMOKE-034", {
            base,
            id: latest.id,
            path: latest.logPath
        });
        return sink.issues;
    }
    const analysis = analyzeSmokeLog(log);
    for (const error of analysis.errors){
        add("ERR-SMOKE-035", {
            base,
            id: latest.id,
            error
        });
    }
    if (!analysis.hasBrowser) {
        const accepted = (state.escalations ?? []).some((escalation)=>escalation.status === "resolved" && escalationAcceptsKey(escalation, SMOKE_BROWSER_ACCEPT_ITEM));
        if (!accepted) add("ERR-SMOKE-002", {
            base
        });
    }
    return sink.issues;
}
export function smokeEvidenceBlockers(state) {
    return smokeEvidenceIssues(state).map((entry)=>entry.message);
}
