import { existsSync, readdirSync, statSync } from "node:fs";
import { buildDesignRegistry } from "./design-registry.js";
import { readArtifact } from "./store.js";
import { executionMode } from "./util.js";
import { escalationAcceptsKey } from "./escalation-match.js";
import { issue } from "./issues.js";
import { PathError, resolveInside } from "./paths.js";
export const RECONCILE_STAGES = [
    "development",
    "code_review",
    "test_design",
    "test_code_review",
    "testing",
    "ga_analysis"
];
export function designRegistryForState(state) {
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
    const result = {
        blockers: [],
        warnings: []
    };
    if (!RECONCILE_STAGES.includes(state.stage)) return result;
    const registry = designRegistryForState(state);
    if (registry.files.length === 0) return result;
    const issues = [];
    const addBlocker = (code, params, location)=>{
        const value = issue(code, params, location);
        issues.push(value);
        result.blockers.push(value.message);
    };
    for (const entry of registry.files){
        const location = `${entry.source}/${entry.section}`;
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
        addBlocker(status === "missing" ? "ERR-DEV-021" : "ERR-DEV-022", {
            path: entry.path,
            source: entry.source,
            section: entry.section
        }, location);
    }
    if (issues.length > 0) result.issues = issues;
    return result;
}
