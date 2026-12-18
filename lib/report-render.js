import { sha256 } from "./util.js";
const HEADING = "## 9. 回归验证（缺陷回归，自动渲染）";
const MARKER_PREFIX = "<!-- defect-regression:auto";
function esc(value) {
    return String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n+/g, " ").trim();
}
function evidenceEvidenceOf(state, defect) {
    const related = (state.evidence ?? []).filter((evidence)=>!evidence.baseline && (evidence.defectId === defect.id || (evidence.defectIds ?? []).includes(defect.id)));
    const byTime = [
        ...related
    ].sort((a, b)=>a.at.localeCompare(b.at));
    const local = byTime.filter((evidence)=>evidence.kind === "targeted" || evidence.scope === "targeted").at(-1);
    const global = byTime.filter((evidence)=>evidence.kind === "functional" || evidence.kind === "test" || evidence.scope === "global").at(-1);
    const nfr = byTime.filter((evidence)=>evidence.kind === "nfr");
    const red = byTime.filter((evidence)=>evidence.phase === "pre-fix");
    return {
        ...local ? {
            local
        } : {},
        ...global ? {
            global
        } : {},
        nfr,
        red
    };
}
export function renderDefectRegressionBody(state) {
    const defects = [
        ...state.defects ?? []
    ].sort((a, b)=>a.id.localeCompare(b.id));
    const lines = [
        HEADING,
        "",
        "> 本节由插件从 state.defects + state.evidence（+ 批次）单向自动生成，带内容摘要/版本，禁止手改；testing 门禁与评审使用同一渲染结果。",
        ""
    ];
    if (defects.length === 0) {
        lines.push("无。", "");
    } else {
        lines.push("| 缺陷 | 影响面（local/global） | affected NFR-ID（测试确认） | 局部证据（targeted） | 全局证据（每轮一次） | NFR 证据（基线/修复后/预算/环境） | red-green（复现TC/红灯EV/修复前指纹/绿灯EV/例外与确认） | 说明 |", "|---|---|---|---|---|---|---|---|");
        for (const defect of defects){
            const evidence = evidenceEvidenceOf(state, defect);
            const nfrIds = (defect.nfrScope?.affectedNfrIds ?? defect.affectedNfrIds ?? []).join("、") || "—";
            const local = evidence.local ? `${evidence.local.id}（exit=${evidence.local.exitCode}）` : "—";
            const global = evidence.global ? `${evidence.global.id}（exit=${evidence.global.exitCode}${evidence.global.batchId ? `，批次 ${evidence.global.batchId}` : ""}）` : "—";
            const nfrText = evidence.nfr.length ? evidence.nfr.map((item)=>`${item.id}（${item.phase ?? "after"}，exit=${item.exitCode}）`).join("；") : "—";
            const redGreen = defect.redGreen ? `TC=${defect.redGreen.reproTcId}；红灯 ${defect.redGreen.preFixEvidenceId}（${defect.redGreen.preFixFingerprint.slice(0, 10)}）` : defect.redGreenException ? `例外：${esc(defect.redGreenException.reason)}（确认人 ${defect.redGreenException.confirmedBy}）` : "—";
            const note = [
                defect.title,
                `status=${defect.status}`,
                defect.batchId ? `batch=${defect.batchId}` : "",
                defect.localVerifiedAt ? `局部已验证@${defect.localVerifiedAt}` : "",
                defect.batchGlobalVerifiedAt ? `批次全局完成@${defect.batchGlobalVerifiedAt}` : "",
                defect.impactSuggestion ? `建议影响面=${defect.impactSuggestion.suggestedScope}` : ""
            ].filter(Boolean).join("；");
            lines.push(`| ${defect.id} | ${defect.impactScope ?? "global"} | ${nfrIds} | ${local} | ${global} | ${nfrText} | ${redGreen} | ${esc(note)} |`);
        }
        lines.push("");
    }
    const evidence = [
        ...state.evidence ?? []
    ].filter((item)=>!item.baseline).sort((a, b)=>a.id.localeCompare(b.id));
    lines.push("### 9.1 证据汇总（缺陷回归，自动渲染）", "", evidence.length ? "| 证据 | 类型 | 范围 | 退出码 | 指纹 | 缺陷 | 批次 | 覆盖缺陷 | 时间 |" : "无。");
    if (evidence.length) {
        lines.push("|---|---|---|---|---|---|---|---|---|");
        for (const item of evidence){
            lines.push(`| ${item.id} | ${esc(item.kind)} | ${esc(item.scope ?? "—")} | ${item.exitCode} | ${item.fingerprint.slice(0, 10)} | ${esc(item.defectId ?? "—")} | ${esc(item.batchId ?? "—")} | ${esc((item.coveredDefects ?? []).join("、") || "—")} | ${esc(item.at)} |`);
        }
    }
    lines.push("");
    return lines.join("\n");
}
export function computeDefectRenderHash(state) {
    return sha256(renderDefectRegressionBody(state));
}
export function renderDefectRegressionSection(state) {
    const body = renderDefectRegressionBody(state);
    const contentHash = sha256(body);
    const renderHash = contentHash;
    const version = state.defectReportVersion ?? 1;
    const marker = `${MARKER_PREFIX} version=${version} renderHash=${renderHash} contentHash=${contentHash} -->`;
    const [heading, ...rest] = body.split("\n");
    const section = [
        heading,
        marker,
        ...rest
    ].join("\n").trimEnd() + "\n";
    return {
        markdown: section,
        renderHash,
        contentHash,
        version,
        section
    };
}
export function extractDefectRegressionSection(report) {
    const lines = report.split("\n");
    let start = -1;
    let end = report.length;
    let offset = 0;
    const startIndexes = [];
    for(let index = 0; index < lines.length; index += 1){
        const line = lines[index];
        const lineStart = offset;
        offset += line.length + 1;
        if (/^##\s+9\./.test(line) && /回归验证/.test(line)) {
            start = lineStart;
            startIndexes.push({
                offset: lineStart
            });
        } else if (start >= 0 && /^##\s+/.test(line)) {
            end = lineStart;
            break;
        }
    }
    if (start < 0) return undefined;
    return {
        text: report.slice(start, end).trimEnd() + "\n",
        start,
        end
    };
}
export function parseDefectSectionMarker(section) {
    const match = /<!-- defect-regression:auto([^>]*)-->/.exec(section);
    if (!match) return undefined;
    const attrs = match[1];
    const version = /version=(\d+)/.exec(attrs)?.[1];
    const renderHash = /renderHash=([a-f0-9]+)/i.exec(attrs)?.[1];
    const contentHash = /contentHash=([a-f0-9]+)/i.exec(attrs)?.[1];
    return {
        ...version ? {
            version: Number(version)
        } : {},
        ...renderHash ? {
            renderHash
        } : {},
        ...contentHash ? {
            contentHash
        } : {}
    };
}
export function applyDefectRegressionSection(report, state) {
    const rendered = renderDefectRegressionSection(state);
    const existing = extractDefectRegressionSection(report);
    if (existing) {
        const before = report.slice(0, existing.start);
        const after = report.slice(existing.end);
        return {
            markdown: `${before}${rendered.section}${after ? `\n${after.replace(/^\n+/, "")}` : ""}`.trimEnd() + "\n",
            rendered
        };
    }
    return {
        markdown: `${report.trimEnd()}\n\n${rendered.section}`.trimEnd() + "\n",
        rendered
    };
}
export function effectiveTestReportForState(report, state) {
    if (!report) return report;
    return applyDefectRegressionSection(report, state).markdown;
}
export function defectSectionIntegrityBlockers(state, report) {
    const blockers = [];
    const existing = extractDefectRegressionSection(report);
    if (!existing) return blockers;
    const marker = parseDefectSectionMarker(existing.text);
    if (!marker) return blockers;
    const body = existing.text.split("\n").filter((line)=>!line.trim().startsWith(MARKER_PREFIX)).join("\n").trimEnd();
    const contentHash = sha256(`${body}\n`);
    if (marker.contentHash && marker.contentHash !== contentHash) {
        blockers.push(`[ERR-ART-023] 测试报告 §9「缺陷回归验证」为自动生成章节，内容与声明摘要不一致（疑似手改）；请由插件重新渲染（禁止手改自动区）。`);
    }
    return blockers;
}
export function syncDefectReportState(state) {
    if (state.workflowVersion !== 2) return;
    const renderHash = computeDefectRenderHash(state);
    if (state.defectReportRenderHash === renderHash) return;
    state.defectReportRenderHash = renderHash;
    state.defectReportVersion = (state.defectReportVersion ?? 0) + 1;
}
