import { existsSync, readdirSync, statSync } from "node:fs";
import { buildDesignRegistry } from "./design-registry.js";
import { readArtifact } from "./store.js";
import { executionMode } from "./util.js";
import { escalationAcceptsKey } from "./escalation-match.js";
import { issue } from "./issues.js";
import { PathError, resolveInside } from "./paths.js";
import { sectionModeForState, withSectionMode } from "./section-matcher.js";
import { expandGlob } from "./design-paths.js";
import { currentGateContext } from "./gate-context-holder.js";
export const RECONCILE_STAGES = [
    "development",
    "code_review",
    "test_design",
    "test_code_review",
    "testing",
    "ga_analysis"
];
export function designRegistryForState(state) {
    const active = currentGateContext();
    if (active) return active.registry();
    return buildRegistryForState(state);
}
export function buildRegistryForState(state) {
    const mode = executionMode(state);
    const sectionMode = sectionModeForState(state);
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
}
function fileState(codeDir, relative) {
    const full = resolveInside(codeDir, relative).absolute;
    if (!existsSync(full)) return "missing";
    try {
        const stat = statSync(full);
        if (stat.isDirectory()) return readdirSync(full).length > 0 ? "ok" : "empty";
        return stat.size > 0 ? "ok" : "empty";
    } catch  {
        return "missing";
    }
}
export function reconciliationBlockers(state) {
    return withSectionMode(sectionModeForState(state), ()=>reconciliationBlockersInMode(state));
}
function reconciliationBlockersInMode(state) {
    const result = {
        blockers: [],
        warnings: []
    };
    if (!RECONCILE_STAGES.includes(state.stage)) return result;
    const registry = designRegistryForState(state);
    const issues = [];
    const addBlocker = (code, params, location)=>{
        const value = issue(code, params, location);
        issues.push(value);
        result.blockers.push(value.message);
    };
    for (const invalid of registry.invalidFiles ?? []){
        for (const value of invalid.issues){
            if (value.severity !== "error") continue;
            issues.push(value);
            result.blockers.push(value.message);
        }
    }
    if (registry.fileListDeclared && registry.files.length === 0 && !registry.fileListNotApplicable) {
        addBlocker("ERR-IMPL-001", {
            detail: "设计声明了交付文件清单，但没有解析出任何合法路径，且未声明不适用（请写真实仓库相对路径，或显式写「无交付文件 / 不适用：无交付文件」）。"
        }, "design.filelist");
    }
    if (registry.files.length === 0) {
        if (issues.length > 0) result.issues = issues;
        return result;
    }
    for (const entry of registry.files){
        const location = `${entry.source}/${entry.section}`;
        if (entry.kind === "glob") {
            const matches = expandGlob(state.codeDir, entry.path);
            if (matches.length === 0) {
                addBlocker("ERR-PROTO-021", {
                    detail: `通配 ${entry.path} 在代码目录未匹配到任何文件（rawPath: ${entry.rawPath ?? entry.path}）`
                }, location);
            }
            continue;
        }
        let status;
        try {
            status = fileState(state.codeDir, entry.path);
        } catch (error) {
            if (!(error instanceof PathError)) throw error;
            addBlocker("ERR-SEC-001", {
                candidate: entry.path
            }, location);
            continue;
        }
        if (status === "ok") continue;
        const acceptText = `file:${entry.path}`;
        const accepted = (state.escalations ?? []).some((escalation)=>escalation.status === "resolved" && escalationAcceptsKey(escalation, acceptText));
        if (accepted) {
            const value = issue("ERR-DEV-023", {
                path: entry.path,
                status: status === "missing" ? "缺失" : "为空",
                acceptText
            }, location);
            issues.push(value);
            result.warnings.push(value.message);
            continue;
        }
        const displayPath = entry.rawPath && entry.rawPath !== entry.path ? `${entry.path}（原始写法：${entry.rawPath}）` : entry.path;
        addBlocker(status === "missing" ? "ERR-DEV-021" : "ERR-DEV-022", {
            path: displayPath,
            source: entry.source,
            section: entry.section
        }, location);
    }
    if (issues.length > 0) result.issues = issues;
    return result;
}
