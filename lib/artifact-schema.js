export const ARTIFACT_SCHEMA_VERSION = 1;
export const ARTIFACT_BLOCK_FENCE = "req-artifact";
export const STRUCTURED_ARTIFACT_KINDS = [
    "clarification",
    "feasibility",
    "simple-design",
    "design-p1",
    "design-p2",
    "dev-report",
    "agents-guide",
    "test-plan",
    "test-report",
    "hotfix-note",
    "ga"
];
export const REQUIRED_PAYLOAD_FIELDS = {
    clarification: [
        "requirements",
        "outOfScope",
        "acceptanceSemantics",
        "constraints",
        "nfr",
        "techStack"
    ],
    feasibility: [
        "verdict",
        "conditions"
    ],
    "simple-design": [
        "requirements",
        "outOfScope",
        "acceptanceSemantics",
        "constraints",
        "nfr",
        "techStack",
        "fps",
        "mods",
        "contracts",
        "buildToolchain"
    ],
    "design-p1": [
        "fps",
        "tps",
        "constraints",
        "nfrDesign"
    ],
    "design-p2": [
        "mods",
        "ifs",
        "wbs",
        "dtcs",
        "contracts",
        "uiMapping",
        "deliveryFiles",
        "constraints",
        "buildToolchain"
    ],
    "dev-report": [
        "changes",
        "architectureReuse",
        "buildToolchain"
    ],
    "agents-guide": [
        "sections",
        "buildToolchain"
    ],
    "test-plan": [
        "cases",
        "designCoverage",
        "existenceTests",
        "contractWiring",
        "coverage",
        "exitCriteria",
        "cleanup"
    ],
    "test-report": [
        "results",
        "uncovered",
        "nfrEvidence",
        "defects",
        "cleanup"
    ],
    "hotfix-note": [
        "summary",
        "impact",
        "rollback"
    ],
    ga: []
};
const BUILD_TOOLCHAIN_FIELDS = [
    "sourceVsCache",
    "versionLock",
    "buildScripts",
    "networkBoundary",
    "ignoreRulesAndDocs"
];
function isRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function checkBuildToolchain(value, pathPrefix, errors) {
    if (!isRecord(value)) {
        errors.push(`${pathPrefix} 必须是对象`);
        return;
    }
    for (const field of BUILD_TOOLCHAIN_FIELDS){
        const fieldValue = value[field];
        if (typeof fieldValue === "string") {
            if (!fieldValue.trim()) errors.push(`${pathPrefix}.${field} 不能为空`);
        } else if (field === "buildScripts" && isRecord(fieldValue)) {
            if (!String(fieldValue.dir ?? "").trim() || !String(fieldValue.cleanCommand ?? "").trim()) {
                errors.push(`${pathPrefix}.buildScripts 需要 dir 与 cleanCommand`);
            }
        } else {
            errors.push(`${pathPrefix}.${field} 缺失或类型非法`);
        }
    }
}
export function validatePayloadShape(kind, payload) {
    const errors = [];
    if (!isRecord(payload)) {
        return [
            "payload 必须是 JSON 对象"
        ];
    }
    for (const field of REQUIRED_PAYLOAD_FIELDS[kind] ?? []){
        if (!(field in payload) || payload[field] === undefined || payload[field] === null) {
            errors.push(`缺少必填字段 payload.${field}`);
        }
    }
    for (const [field, value] of Object.entries(payload)){
        if (value === undefined || value === null) continue;
        if (field === "buildToolchain") {
            checkBuildToolchain(value, `payload.${field}`, errors);
            continue;
        }
        const expectedArray = [
            "requirements",
            "outOfScope",
            "acceptanceSemantics",
            "constraints",
            "nfr",
            "fps",
            "tps",
            "mods",
            "ifs",
            "wbs",
            "dtcs",
            "contracts",
            "uiMapping",
            "deliveryFiles",
            "nfrDesign",
            "nfrImplementation",
            "cases",
            "designCoverage",
            "existenceTests",
            "contractWiring",
            "coverage",
            "methods",
            "heuristics",
            "results",
            "uncovered",
            "risks",
            "nfrEvidence",
            "defects",
            "changes",
            "sections",
            "conditions",
            "candidates",
            "angles",
            "angleNotDo",
            "uiMapping",
            "nfrPlan"
        ].includes(field);
        if (expectedArray && !Array.isArray(value)) {
            errors.push(`payload.${field} 必须是数组`);
        }
        if (field === "techStack" && !isRecord(value)) {
            errors.push("payload.techStack 必须是对象");
        }
        if (field === "architectureReuse" && !isRecord(value)) {
            errors.push("payload.architectureReuse 必须是对象");
        }
    }
    return errors;
}
