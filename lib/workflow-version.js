export const LEGACY_WORKFLOW_VERSION = 1;
export const CURRENT_WORKFLOW_VERSION = 2;
export function workflowVersionOf(state) {
    return state?.workflowVersion === CURRENT_WORKFLOW_VERSION ? CURRENT_WORKFLOW_VERSION : LEGACY_WORKFLOW_VERSION;
}
export function isWorkflowV2(state) {
    return workflowVersionOf(state) === CURRENT_WORKFLOW_VERSION;
}
export function isLegacyRequirement(state) {
    return workflowVersionOf(state) === LEGACY_WORKFLOW_VERSION;
}
export function legacyWorkflowWarning(state) {
    if (!isLegacyRequirement(state)) return undefined;
    return `旧需求（workflowVersion=1/legacy）：按旧规则兼容运行，新增严格规则不追溯；如需新规则请显式迁移（req_doctor --migrate / 迁移链）。`;
}
