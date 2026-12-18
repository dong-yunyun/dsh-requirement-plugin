import path from "node:path";
import { buildDesignRegistry } from "./design-registry.js";
import { changedFiles, isGitRepo } from "./git.js";
import { evidenceFreshForSlot, slotContextForState } from "./slot-matrix.js";
import { readArtifact, requirementDir } from "./store.js";
import { executionMode } from "./util.js";
import { isUiRequirement } from "./ui-design.js";
import { escalationAcceptsKey } from "./escalation-match.js";
import { issue, pushIssue } from "./issues.js";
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
function lineValue(line, key) {
    const match = new RegExp(`\\b${key}\\s*=\\s*([^\\s]+)`, "i").exec(line);
    return (match?.[1] ?? "").trim();
}
function outputPortion(text) {
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    if (!lines.some((line)=>/^## (?:stdout|stderr)\s*$/.test(line))) return lines.join("\n");
    const kept = [];
    let inOutput = false;
    for (const line of lines){
        if (/^## (?:stdout|stderr)\s*$/.test(line)) {
            inOutput = true;
            continue;
        }
        if (/^##\s+/.test(line)) {
            inOutput = false;
            continue;
        }
        if (inOutput) kept.push(line);
    }
    return kept.join("\n");
}
export function analyzeSmokeLog(text) {
    const sink = {
        errors: [],
        warnings: [],
        issues: []
    };
    const add = (code, params)=>{
        pushIssue(sink, code, params, "smoke 日志");
    };
    const errors = sink.errors;
    const lines = outputPortion(text).split("\n");
    const httpLines = lines.filter((line)=>/\bSMOKE_HTTP_OK\b/.test(line));
    if (httpLines.length === 0) add("ERR-SMOKE-010");
    for (const line of httpLines){
        const status = lineValue(line, "status");
        const mime = lineValue(line, "mime");
        const excerpt = redactSecrets(line.trim().slice(0, 120));
        if (status !== "200") add("ERR-SMOKE-011", {
            line: excerpt
        });
        if (!mime) add("ERR-SMOKE-012", {
            line: excerpt
        });
    }
    const assetLines = lines.filter((line)=>/\bSMOKE_ASSET_OK\b/.test(line));
    const summaryLines = lines.filter((line)=>/\bSMOKE_ASSETS_OK\b/.test(line));
    if (summaryLines.length === 0) add("ERR-SMOKE-013");
    if (assetLines.length === 0) add("ERR-SMOKE-014");
    for (const line of assetLines){
        const status = lineValue(line, "status");
        const mime = lineValue(line, "mime");
        const bytes = Number.parseInt(lineValue(line, "bytes"), 10);
        const excerpt = redactSecrets(line.trim().slice(0, 120));
        if (status !== "200") add("ERR-SMOKE-015", {
            line: excerpt
        });
        if (!mime) add("ERR-SMOKE-016", {
            line: excerpt
        });
        if (!Number.isFinite(bytes) || bytes <= 0) add("ERR-SMOKE-017", {
            line: excerpt
        });
    }
    for (const line of summaryLines){
        const count = Number.parseInt(lineValue(line, "count"), 10);
        const excerpt = redactSecrets(line.trim().slice(0, 120));
        if (!Number.isFinite(count)) {
            add("ERR-SMOKE-018", {
                line: excerpt
            });
        } else if (count !== assetLines.length) {
            add("ERR-SMOKE-019", {
                count,
                lines: assetLines.length
            });
        }
    }
    const browserLines = lines.filter((line)=>/\bSMOKE_BROWSER_OK\b/.test(line));
    let validBrowser = 0;
    for (const line of browserLines){
        const viewportOk = /viewport\s*=\s*1280\s*[x×]\s*800/i.test(line);
        const interaction = /\binteraction\s*=\s*(\S.*)$/i.exec(line)?.[1]?.trim() ?? "";
        const excerpt = redactSecrets(line.trim().slice(0, 120));
        if (!viewportOk) add("ERR-SMOKE-020", {
            line: excerpt
        });
        if (interaction.length < 2) add("ERR-SMOKE-021", {
            line: excerpt
        });
        if (viewportOk && interaction.length >= 2) validBrowser += 1;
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
    if (mode === "simple") {
        return buildDesignRegistry({
            mode,
            simpleDesignMarkdown: readArtifact(state.controlDir, state.id, "simple-design") ?? ""
        });
    }
    return buildDesignRegistry({
        mode,
        clarificationMarkdown: readArtifact(state.controlDir, state.id, "clarification") ?? "",
        p1Markdown: readArtifact(state.controlDir, state.id, "design-p1") ?? "",
        p2Markdown: readArtifact(state.controlDir, state.id, "design-p2") ?? ""
    });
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
