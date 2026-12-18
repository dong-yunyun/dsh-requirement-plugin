import { nfrEvidenceIndicatorsForState } from "./nfr-applicability.js";
import { smokeRequirement } from "./smoke.js";
export const STAGE_EVIDENCE_MATRIX_VERSION = "stage-evidence@1";
function smokeRequired(state) {
    try {
        return smokeRequirement(state).required;
    } catch  {
        return false;
    }
}
function nfrRequired(state) {
    try {
        return nfrEvidenceIndicatorsForState(state).length > 0;
    } catch  {
        return false;
    }
}
function defectsPresent(state) {
    return (state.defects ?? []).some((defect)=>defect.status !== "rejected" && (defect.status === "fixed" || defect.status === "verified"));
}
const COMMON_DELIVERY = [
    {
        id: "build",
        label: "当前构建",
        purposes: [
            "build"
        ],
        errorCode: "ERR-EVID-034"
    },
    {
        id: "unit",
        label: "当前单测",
        purposes: [
            "unit"
        ],
        errorCode: "ERR-EVID-034"
    },
    {
        id: "functional",
        label: "当前功能测试",
        purposes: [
            "functional",
            "test"
        ],
        allowAggregate: true,
        errorCode: "ERR-EVID-034"
    },
    {
        id: "smoke",
        label: "界面冒烟",
        purposes: [
            "smoke"
        ],
        condition: smokeRequired,
        errorCode: "ERR-SMOKE-001"
    },
    {
        id: "nfr",
        label: "NFR 实测证据",
        purposes: [
            "nfr"
        ],
        condition: nfrRequired,
        errorCode: "ERR-NFR-020"
    },
    {
        id: "defect-regression",
        label: "缺陷回归证据",
        purposes: [
            "targeted",
            "functional",
            "test"
        ],
        condition: defectsPresent,
        errorCode: "ERR-EVID-030"
    }
];
export const STAGE_EVIDENCE_MATRIX = {
    development: [
        {
            id: "build",
            label: "构建",
            purposes: [
                "build"
            ],
            errorCode: "ERR-EVID-030"
        },
        {
            id: "unit",
            label: "单元测试",
            purposes: [
                "unit"
            ],
            errorCode: "ERR-EVID-030"
        },
        {
            id: "functional",
            label: "功能测试",
            purposes: [
                "functional",
                "test"
            ],
            errorCode: "ERR-EVID-030"
        }
    ],
    testing: [
        ...COMMON_DELIVERY
    ],
    ga_analysis: [
        ...COMMON_DELIVERY
    ],
    ga: [
        ...COMMON_DELIVERY
    ]
};
export function stageEvidenceStageOf(stage) {
    return stage === "development" || stage === "testing" || stage === "ga_analysis" || stage === "ga" ? stage : undefined;
}
export function stageEvidencePlan(state, stage) {
    const key = stageEvidenceStageOf(stage);
    if (!key) return [];
    return STAGE_EVIDENCE_MATRIX[key].filter((requirement)=>{
        try {
            return requirement.condition ? requirement.condition(state) : true;
        } catch  {
            return true;
        }
    });
}
