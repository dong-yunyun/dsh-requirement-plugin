export const POLICY_PROFILES = [
    "light",
    "balanced",
    "strict"
];
export function isPolicyProfile(value) {
    return typeof value === "string" && POLICY_PROFILES.includes(value);
}
export function policyRank(profile) {
    if (profile === "light") return 0;
    if (profile === "balanced") return 1;
    return 2;
}
export function policyViolation(current, next) {
    return policyRank(next) < policyRank(current);
}
export function policyLooseningRequirement(current, next) {
    return policyViolation(current, next) ? `policy:${next}` : null;
}
export function effectivePolicy(state, config) {
    const configured = config?.defectPolicy ?? config?.policy;
    if (state?.policy && isPolicyProfile(state.policy.defectPolicy)) {
        return {
            defectPolicy: state.policy.defectPolicy,
            gateProfile: isPolicyProfile(state.policy.gateProfile) ? state.policy.gateProfile : "strict",
            source: "state"
        };
    }
    if (isPolicyProfile(configured)) {
        return {
            defectPolicy: configured,
            gateProfile: "strict",
            source: "config"
        };
    }
    return {
        defectPolicy: "strict",
        gateProfile: "strict",
        source: "default"
    };
}
export function policySummary(effective) {
    return `${effective.defectPolicy}（来源：${effective.source}；gate=${effective.gateProfile}）`;
}
export function escalationAcceptedExact(state, item, escalationId) {
    const want = item.trim();
    for (const escalation of state.escalations ?? []){
        if (escalation.status !== "resolved") continue;
        if (escalationId && escalation.id !== escalationId) continue;
        const items = [
            ...escalation.acceptedItems ?? [],
            ...escalation.acceptedItemKeys ?? []
        ];
        if (items.some((entry)=>String(entry ?? "").trim() === want)) {
            return {
                escalationId: escalation.id
            };
        }
    }
    return undefined;
}
