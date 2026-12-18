import { existsSync, readFileSync } from "node:fs";
export function leftShiftPolicyOf(state) {
    return state.testDesignLeftShiftPolicy === "risk" ? "risk" : "off";
}
function artifactMarkdown(state, kind) {
    const path = state.artifacts?.[kind]?.path;
    if (!path || !existsSync(path)) return "";
    try {
        return readFileSync(path, "utf8");
    } catch  {
        return "";
    }
}
export function leftShiftDesignText(state) {
    return [
        artifactMarkdown(state, "simple-design"),
        artifactMarkdown(state, "clarification")
    ].join("\n");
}
export function leftShiftEligible(state) {
    if (state.type === "hotfix") return true;
    const text = leftShiftDesignText(state);
    if (!text) return false;
    if (/release-blocker/i.test(text)) return true;
    if (/^\|\s*REQ-\d+\s*\|[^\n]*\|\s*P0\s*\|/m.test(text)) return true;
    return false;
}
export function leftShiftActive(state) {
    return state.testDesignLeftShift === true;
}
export function leftShiftInProgress(state) {
    return leftShiftActive(state) && state.stage === "development" && state.testDesignPhase === "design-isolation";
}
export function syncLeftShiftEligibility(state) {
    if (leftShiftActive(state)) return;
    if (leftShiftPolicyOf(state) !== "risk") return;
    if (!leftShiftEligible(state)) return;
    state.testDesignLeftShift = true;
}
