import { readArtifact } from "./store.js";
import { git, isGitRepo } from "./git.js";
import { reviewScopeForState } from "./review-scope.js";
import { designRegistryForState } from "./reconcile.js";
import { classifyChangePath } from "./change-class.js";
import { slotContextForState, evidenceFreshForSlot, slotOfEvidenceKind } from "./slot-matrix.js";
import { effectiveAcceptedKeys } from "./escalation-match.js";
import { redactSecrets } from "./redact.js";
const NAV_LIMIT = 20;
function numstat(state, files) {
    const result = new Map();
    if (!state.baseCommit || !isGitRepo(state.codeDir) || files.length === 0) return result;
    try {
        const raw = git(state.codeDir, [
            "diff",
            "--numstat",
            state.baseCommit,
            "--",
            ...files
        ], true).stdout;
        for (const line of raw.split("\n")){
            const [added, removed, file] = line.split("\t");
            if (!file) continue;
            result.set(file, {
                added: Number.parseInt(added, 10) || 0,
                removed: Number.parseInt(removed, 10) || 0
            });
        }
    } catch  {}
    return result;
}
function statusMap(state) {
    const result = new Map();
    if (!state.baseCommit || !isGitRepo(state.codeDir)) return result;
    try {
        const raw = git(state.codeDir, [
            "diff",
            "--name-status",
            state.baseCommit,
            "HEAD"
        ], true).stdout;
        for (const line of raw.split("\n")){
            const parts = line.split("\t");
            if (parts.length < 2) continue;
            result.set(parts[parts.length - 1], parts[0].slice(0, 1));
        }
    } catch  {}
    return result;
}
function isConfigPath(file) {
    const normalized = file.replace(/\\/g, "/");
    return normalized === "package.json" || /(^|\/)package-lock\.json$/.test(normalized) || /(^|\/)(pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|go\.sum)$/.test(normalized) || /^build\//.test(normalized) || /^tsconfig.*\.json$/.test(normalized);
}
function inReviewScopeFiles(state, stage) {
    if (stage === "code_review" || stage === "test_code_review") {
        try {
            return reviewScopeForState(state, stage).included;
        } catch  {
            return [];
        }
    }
    return [];
}
export function buildReviewNavigation(state, stage, _reviewer) {
    const included = inReviewScopeFiles(state, stage);
    const testPlan = readArtifact(state.controlDir, state.id, "test-plan") ?? "";
    const registry = designRegistryForState(state);
    const stat = numstat(state, included);
    const status = statusMap(state);
    const declaredFiles = new Set(registry.files.map((entry)=>entry.path.replace(/\\/g, "/")));
    const changedFiles = included.map((file)=>{
        const classification = classifyChangePath(file);
        const mod = registry.entries.find((entry)=>entry.kind === "MOD" && Object.values(entry.row ?? {}).some((value)=>String(value).includes(file)));
        const lines = stat.get(file);
        return {
            path: file,
            category: classification.changeClass === "artifact" ? "artifact" : classification.changeClass,
            purpose: mod ? `MOD ${mod.id}` : "未声明",
            ...lines ? {
                linesAdded: lines.added,
                linesRemoved: lines.removed
            } : {}
        };
    });
    const hotspots = [];
    for (const item of changedFiles){
        const lines = (item.linesAdded ?? 0) + (item.linesRemoved ?? 0);
        if (lines > 300) {
            hotspots.push({
                kind: "large-diff",
                path: item.path,
                detail: `改动 ${lines} 行（新增 ${item.linesAdded ?? 0} / 删除 ${item.linesRemoved ?? 0}）`
            });
        }
        if (status.get(item.path) === "D" && classifyChangePath(item.path).changeClass === "test") {
            hotspots.push({
                kind: "deleted-test",
                path: item.path,
                detail: "删除了测试文件"
            });
        }
        if (status.get(item.path) === "A" && declaredFiles.has(item.path)) {
            hotspots.push({
                kind: "new-contract-file",
                path: item.path,
                detail: "新增了设计声明的交付文件"
            });
        }
    }
    for (const file of state.baseCommit ? safeChanged(state) : []){
        if (!isConfigPath(file)) continue;
        if (!included.includes(file)) continue;
        hotspots.push({
            kind: "config-change",
            path: file,
            detail: "修改了构建/依赖配置"
        });
    }
    for (const entry of registry.entries){
        if (![
            "FP",
            "MOD",
            "IF",
            "FIELD",
            "FRAME",
            "UI"
        ].includes(entry.kind)) continue;
        const covered = testPlan.includes(entry.id);
        if (!covered) {
            hotspots.push({
                kind: "design-gap",
                detail: `设计条目 ${entry.id}（${entry.kind}）在测试计划中无覆盖`
            });
        }
    }
    if (stage === "test_code_review" || stage === "test_design") {
        for (const entry of registry.entries){
            if (entry.kind !== "UI") continue;
            if (!new RegExp(`\\bTC-\\d{3}\\b[^\\n]*${entry.id}|${entry.id}[^\\n]*\\bTC-\\d{3}\\b`).test(testPlan)) {
                hotspots.push({
                    kind: "missing-test",
                    path: entry.id,
                    detail: `UI 元素 ${entry.id} 在测试计划中缺少对应 TC`
                });
            }
        }
    }
    const affectedEntries = registry.entries.filter((entry)=>[
            "REQ",
            "FP",
            "MOD",
            "IF",
            "FIELD",
            "FRAME",
            "UI",
            "NFR"
        ].includes(entry.kind)).map((entry)=>({
            id: entry.id,
            kind: entry.kind,
            source: entry.source,
            coveredByPlan: testPlan.length > 0 ? testPlan.includes(entry.id) : false
        }));
    const missingTests = affectedEntries.filter((entry)=>!entry.coveredByPlan).map((entry)=>({
            entryId: entry.id,
            kind: entry.kind,
            reason: testPlan.length === 0 ? "尚未提交测试计划" : "测试计划未引用该设计条目"
        }));
    const slotCtx = slotContextForState(state);
    const evidenceSummary = state.evidence.slice(-10).map((ev)=>{
        let fresh = !ev.baseline && ev.exitCode === 0;
        if (fresh) {
            try {
                const slot = slotOfEvidenceKind(ev.kind, ev.scope);
                fresh = evidenceFreshForSlot(ev, slot, slotCtx).fresh;
            } catch  {
                fresh = false;
            }
        }
        return {
            id: ev.id,
            kind: ev.kind,
            exitCode: ev.exitCode,
            baseline: ev.baseline,
            fresh,
            ...ev.scope ? {
                scope: ev.scope
            } : {},
            at: ev.at
        };
    });
    const openItems = {
        findings: state.reviews.flatMap((review)=>review.findings ?? []).filter((finding)=>finding.status === "open" || finding.status === "disputed").map((finding)=>finding.id),
        observations: state.reviews.flatMap((review)=>review.observations ?? []).filter((item)=>item.status === "open").map((item)=>item.id),
        defects: state.defects.filter((defect)=>defect.status !== "verified" && defect.status !== "rejected").map((defect)=>defect.id),
        escalations: (state.escalations ?? []).filter((escalation)=>escalation.status === "open" || effectiveAcceptedKeys(escalation).length === 0).map((escalation)=>escalation.id)
    };
    return {
        stage,
        changedFiles: changedFiles.slice(0, 200),
        hotspots: hotspots.slice(0, 200),
        affectedEntries: affectedEntries.slice(0, 200),
        missingTests: missingTests.slice(0, 200),
        evidenceSummary,
        openItems
    };
}
function safeChanged(state) {
    try {
        const raw = git(state.codeDir, [
            "diff",
            "--name-only",
            state.baseCommit ?? "",
            "HEAD"
        ], true).stdout;
        return raw.split("\n").filter(Boolean);
    } catch  {
        return [];
    }
}
function listSection(title, items, render) {
    if (items.length === 0) return [
        `### ${title}`,
        "",
        "- （无）",
        ""
    ];
    const shown = items.slice(0, NAV_LIMIT);
    const lines = [
        `### ${title}`,
        "",
        ...shown.map(render)
    ];
    if (items.length > shown.length) lines.push(`- …等 ${items.length} 个`);
    lines.push("");
    return lines;
}
export function renderReviewNavigation(nav) {
    const lines = [
        "## 审阅导航（自动生成，仅供定位，不替代逐项检查）",
        "",
        `- 评审阶段：${nav.stage}`,
        `- 范围内变更文件：${nav.changedFiles.length} 个；风险热点：${nav.hotspots.length} 个；受影响设计条目：${nav.affectedEntries.length} 个`,
        ""
    ];
    lines.push(...listSection("范围内变更文件（按目的）", nav.changedFiles, (item)=>`- \`${redactSecrets(item.path)}\` [${item.category}] 目的：${redactSecrets(item.purpose)}${item.linesAdded !== undefined ? `（+${item.linesAdded}/-${item.linesRemoved ?? 0}）` : ""}`));
    lines.push(...listSection("风险热点", nav.hotspots, (item)=>`- [${item.kind}] ${item.path ? `\`${redactSecrets(item.path)}\` ` : ""}${redactSecrets(item.detail)}`));
    lines.push(...listSection("受影响设计条目", nav.affectedEntries, (item)=>`- ${item.id}（${item.kind}，来源 ${item.source}）计划覆盖：${item.coveredByPlan ? "是" : "否"}`));
    lines.push(...listSection("缺失测试/未覆盖", nav.missingTests, (item)=>`- ${item.entryId}（${item.kind}）：${redactSecrets(item.reason)}`));
    lines.push(...listSection("验证证据摘要（最近 10 条）", nav.evidenceSummary, (item)=>`- ${item.id} kind=${item.kind} exit=${item.exitCode} baseline=${item.baseline} fresh=${item.fresh}${item.scope ? ` scope=${item.scope}` : ""} at=${item.at}`));
    const openLines = [
        "### 未决项",
        "",
        `- 未闭环评审意见：${nav.openItems.findings.slice(0, NAV_LIMIT).join("、") || "（无）"}`,
        `- 未处置观察：${nav.openItems.observations.slice(0, NAV_LIMIT).join("、") || "（无）"}`,
        `- 未关闭缺陷：${nav.openItems.defects.slice(0, NAV_LIMIT).join("、") || "（无）"}`,
        `- 未决/未接受升级：${nav.openItems.escalations.slice(0, NAV_LIMIT).join("、") || "（无）"}`,
        ""
    ];
    lines.push(...openLines);
    return lines.join("\n");
}
