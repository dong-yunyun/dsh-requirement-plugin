import { existsSync } from "node:fs";
import { artifactFile } from "./requirement-paths.js";
import { executionMode } from "./util.js";
const PRIMARY_ORDER = [
    "human_escalation",
    "human_question",
    "human_scope"
];
function artifactExists(state, kind) {
    try {
        return existsSync(artifactFile(state.controlDir, state.id, kind));
    } catch  {
        return false;
    }
}
export function deriveBlockedReasons(state) {
    const reasons = [];
    const openQuestion = (state.questions ?? []).some((question)=>question.blocking && question.status === "open");
    if (openQuestion) reasons.push("human_question");
    const openEscalation = (state.escalations ?? []).some((escalation)=>escalation.status === "open");
    if (openEscalation) reasons.push("human_escalation");
    const standard = executionMode(state) !== "simple";
    const scopeStage = standard && (state.stage === "clarifying" || state.stage === "clarification_review");
    const scopeUnconfirmed = scopeStage && !state.scope?.frozen && artifactExists(state, "clarification") && artifactExists(state, "feasibility");
    const conditionalUnaccepted = state.feasibility?.verdict === "conditional" && state.scope?.feasibilityConditionsAccepted !== true;
    if (scopeUnconfirmed || conditionalUnaccepted) reasons.push("human_scope");
    return reasons;
}
export function primaryBlockedOn(state) {
    const reasons = deriveBlockedReasons(state);
    for (const candidate of PRIMARY_ORDER){
        if (reasons.includes(candidate)) return candidate;
    }
    return reasons[0] ?? null;
}
export function isBlockedOnHuman(state) {
    return deriveBlockedReasons(state).length > 0;
}
export function syncBlockedOn(state) {
    state.blockedOn = primaryBlockedOn(state);
}
