import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { ARTIFACT_FILE, STAGE_META } from "./constants.js";
import { loadState, withState, resolveRequirementId, requirementFile } from "./store.js";
import { reviewScopeForState } from "./review-scope.js";
import { PathError, resolveInside } from "./paths.js";
import { redactSecrets } from "./redact.js";
import { assertRole } from "./service/common.js";
import { nowIso, truncate } from "./util.js";
const MAX_QUERY_LINES = 400;
const MAX_QUERY_BYTES = 1024 * 1024;
const MAX_OUTPUT_CHARS = 24 * 1024;
const AUDIT_LIMIT = 200;
export function sanitizeQueryAudit(audit) {
    const clip = (value, max)=>redactSecrets(value).slice(0, max);
    const sanitized = {
        ...audit,
        path: clip(audit.path ?? "", 256),
        pathLength: (audit.path ?? "").length,
        resultLines: audit.resultLines,
        denied: audit.denied
    };
    if (audit.search !== undefined) {
        sanitized.search = clip(audit.search, 128);
        sanitized.searchLength = audit.search.length;
    }
    if (audit.reason !== undefined) {
        sanitized.reason = clip(audit.reason, 256);
    }
    return sanitized;
}
function normalized(file) {
    return file.replace(/\\/g, "/").replace(/^\.\//, "");
}
function designArtifactKinds(state) {
    const simple = (state.mode ?? "standard") === "simple";
    return simple ? [
        "simple-design"
    ] : [
        "clarification",
        "feasibility",
        "design-p1",
        "design-p2"
    ];
}
export function reviewQueryAllowedFiles(state, stage, _reviewer) {
    const allowed = new Set();
    const addArtifact = (kind)=>allowed.add(normalized(ARTIFACT_FILE[kind]));
    if (stage === "code_review") {
        try {
            for (const file of reviewScopeForState(state, "code_review").included){
                allowed.add(normalized(file));
            }
        } catch  {}
        addArtifact("dev-report");
        for (const kind of designArtifactKinds(state))addArtifact(kind);
    } else if (stage === "test_code_review") {
        try {
            for (const file of reviewScopeForState(state, "test_code_review").included){
                allowed.add(normalized(file));
            }
            for (const file of reviewScopeForState(state, "code_review").included){
                allowed.add(normalized(file));
            }
        } catch  {}
        addArtifact("test-plan");
        for (const kind of designArtifactKinds(state))addArtifact(kind);
    } else if ([
        "clarification_review",
        "simple_review",
        "design_p1_review",
        "design_p2_review"
    ].includes(stage)) {
        for (const kind of designArtifactKinds(state))addArtifact(kind);
        if (stage === "clarification_review") addArtifact("feasibility");
        addArtifact("clarification");
    } else {
        return [];
    }
    allowed.add("requirement.md");
    allowed.add("qa.md");
    if (stage === "code_review") allowed.add("AGENTS.md");
    return [
        ...allowed
    ].sort();
}
function resolveTarget(state, stage, inputPath) {
    const wanted = normalized(inputPath.trim());
    if (!wanted || wanted.includes("\0") || wanted.startsWith("/") || /^[A-Za-z]:/.test(wanted) || wanted.startsWith("..")) {
        return {};
    }
    const artifactFileMatch = Object.values(ARTIFACT_FILE).find((file)=>file === wanted);
    if (artifactFileMatch) {
        const reqDir = path.dirname(requirementFile(state.controlDir, state.id, "requirement.md"));
        try {
            const resolved = resolveInside(reqDir, artifactFileMatch);
            return {
                absolute: resolved.absolute,
                display: `req:${artifactFileMatch}`
            };
        } catch  {
            return {};
        }
    }
    try {
        const resolved = resolveInside(state.codeDir, wanted);
        return {
            absolute: resolved.absolute,
            display: wanted
        };
    } catch  {
        return {};
    }
}
function normalizeTargetKey(state, stage, displayPath) {
    const wanted = normalized(displayPath);
    if (wanted.startsWith("req:")) return wanted.slice(4);
    if (!state.codeDir) return wanted;
    return wanted;
}
export async function reviewQuery(controlDir, context, input) {
    const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
    const state = loadState(controlDir, id);
    const stage = state.stage;
    const reviewer = context.agent;
    const reviewers = stage === "ga_analysis" ? [] : STAGE_META[stage]?.reviewers ?? [];
    const roleError = reviewers.includes(reviewer) ? undefined : `当前 Agent 是 ${context.agent}，阶段 ${stage} 的评审材料查询只允许评审人：${reviewers.join("、") || "（无）"}。`;
    const rawPath = String(input.path ?? "");
    const rawSearch = input.search === undefined ? undefined : String(input.search);
    const baseAudit = {
        at: nowIso(),
        stage,
        reviewer,
        path: rawPath,
        resultLines: 0,
        denied: false,
        ...input.startLine !== undefined ? {
            startLine: Math.trunc(input.startLine)
        } : {},
        ...input.endLine !== undefined ? {
            endLine: Math.trunc(input.endLine)
        } : {},
        ...rawSearch !== undefined ? {
            search: rawSearch
        } : {}
    };
    const record = async (audit)=>{
        const sanitized = sanitizeQueryAudit(audit);
        await withState(controlDir, id, {
            actor: context.agent,
            action: audit.denied ? "review.query.denied" : "review.query",
            detail: {
                ...sanitized
            }
        }, (current)=>{
            const list = current.reviewQueries ?? [];
            list.push(sanitized);
            current.reviewQueries = list.slice(-AUDIT_LIMIT);
        });
    };
    if (roleError) {
        await record({
            ...baseAudit,
            denied: true,
            reason: roleError
        });
        throw new Error(roleError);
    }
    const allowed = reviewQueryAllowedFiles(state, stage, reviewer);
    const resolved = resolveTarget(state, stage, rawPath);
    const allowedKey = resolved.display ? normalizeTargetKey(state, stage, resolved.display) : "";
    const repoRelative = resolved.absolute ? path.relative(state.codeDir, resolved.absolute).replace(/\\/g, "/") : "";
    const artifactRelative = resolved.display?.startsWith("req:") ? resolved.display.slice(4) : "";
    const permitted = Boolean(resolved.absolute) && (allowed.includes(normalized(repoRelative)) || allowed.includes(artifactRelative) || allowed.includes(normalized(allowedKey)));
    if (!permitted) {
        const reason = `[ERR-SEC-003] 查询路径不在当前阶段材料允许集合内：${rawPath}`;
        await record({
            ...baseAudit,
            denied: true,
            reason
        });
        throw new Error(reason);
    }
    const absolute = resolved.absolute;
    if (!existsSync(absolute)) {
        const reason = `查询文件不存在：${rawPath}`;
        await record({
            ...baseAudit,
            denied: true,
            reason
        });
        throw new Error(reason);
    }
    let stat;
    try {
        stat = statSync(absolute);
    } catch  {
        const reason = `查询文件不可读：${rawPath}`;
        await record({
            ...baseAudit,
            denied: true,
            reason
        });
        throw new Error(reason);
    }
    if (!stat.isFile()) {
        const reason = `查询目标是目录，不能读取：${rawPath}`;
        await record({
            ...baseAudit,
            denied: true,
            reason
        });
        throw new Error(reason);
    }
    let text = readFileSync(absolute, "utf8");
    let truncated = false;
    if (Buffer.byteLength(text, "utf8") > MAX_QUERY_BYTES) {
        text = text.slice(0, MAX_QUERY_BYTES);
        truncated = true;
    }
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    const out = [
        `# 受限查询结果（${resolved.display}）`,
        `- 允许范围：当前阶段材料清单（${stage}）；只读；已留痕。`
    ];
    let resultLines = 0;
    if (rawSearch !== undefined && rawSearch.length > 0) {
        const maxMatches = Math.min(50, Math.max(1, Math.trunc(input.maxMatches ?? 20)));
        const needle = rawSearch.toLowerCase();
        const matches = [];
        for(let index = 0; index < lines.length; index += 1){
            if (!lines[index].toLowerCase().includes(needle)) continue;
            matches.push(`${index + 1}: ${lines[index]}`);
            if (matches.length >= maxMatches) break;
        }
        resultLines = matches.length;
        out.push(`## 搜索「${redactSecrets(rawSearch)}」匹配 ${matches.length} 条（最多 ${maxMatches} 条）`, "");
        out.push(...matches.length > 0 ? matches : [
            "（无匹配）"
        ]);
    } else {
        const start = Math.max(1, Math.trunc(input.startLine ?? 1));
        const requestedEnd = Math.trunc(input.endLine ?? start + 199);
        const end = Math.min(lines.length, requestedEnd, start + MAX_QUERY_LINES - 1);
        const slice = end >= start ? lines.slice(start - 1, end) : [];
        resultLines = slice.length;
        out.push(`## 行 ${start}–${Math.min(end, lines.length)}（文件共 ${lines.length} 行，单次最多 ${MAX_QUERY_LINES} 行）`, "");
        slice.forEach((line, offset)=>out.push(`${start + offset}: ${line}`));
    }
    if (truncated) out.push("", "（文件超过 1MB，已截断）");
    const output = truncate(out.join("\n"), MAX_OUTPUT_CHARS);
    await record({
        ...baseAudit,
        resultLines,
        denied: false
    });
    return output;
}
