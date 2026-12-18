import { sha256 } from "./util.js";
import { markReviewSuperseded, supersedeArtifact } from "./history.js";
export const CHANGE_IMPACT_VERSION = "1";
const ALL_SLOTS = [
    "build",
    "unit",
    "functional",
    "lint",
    "nfr",
    "smoke",
    "targeted"
];
const SOURCE_REVIEWS = [
    "clarification_review",
    "simple_review"
];
const DESIGN_ARTIFACTS = [
    {
        kind: "design-p1",
        action: "reapprove"
    },
    {
        kind: "design-p2",
        action: "reapprove"
    },
    {
        kind: "simple-design",
        action: "reapprove"
    }
];
const MATRIX = {
    "req-acceptance": {
        artifacts: [
            ...DESIGN_ARTIFACTS,
            {
                kind: "test-plan",
                action: "rework"
            },
            {
                kind: "test-report",
                action: "rework"
            }
        ],
        reviews: [
            "clarification_review",
            "simple_review",
            "design_p1_review",
            "design_p2_review",
            "test_code_review"
        ],
        evidence: {
            mode: "domain",
            requiresRerun: [
                "functional",
                "targeted",
                "nfr"
            ]
        },
        testPlan: "reapprove",
        testCode: "rework",
        implementationRounds: "keep"
    },
    "acceptance-semantics": {
        artifacts: [
            ...DESIGN_ARTIFACTS,
            {
                kind: "test-plan",
                action: "rework"
            },
            {
                kind: "test-report",
                action: "rework"
            }
        ],
        reviews: [
            "clarification_review",
            "simple_review",
            "test_code_review"
        ],
        evidence: {
            mode: "domain",
            requiresRerun: [
                "functional",
                "targeted",
                "nfr"
            ]
        },
        testPlan: "reapprove",
        testCode: "rework",
        implementationRounds: "keep"
    },
    scope: {
        artifacts: [
            {
                kind: "design-p1",
                action: "rework"
            },
            {
                kind: "design-p2",
                action: "rework"
            },
            {
                kind: "simple-design",
                action: "rework"
            },
            {
                kind: "dev-report",
                action: "rework"
            },
            {
                kind: "agents-guide",
                action: "rework"
            },
            {
                kind: "test-plan",
                action: "rework"
            },
            {
                kind: "test-report",
                action: "rework"
            }
        ],
        reviews: [
            ...SOURCE_REVIEWS,
            "design_p1_review",
            "design_p2_review",
            "code_review",
            "test_code_review"
        ],
        evidence: {
            mode: "full",
            requiresRerun: ALL_SLOTS
        },
        testPlan: "regenerate",
        testCode: "rework",
        implementationRounds: "new-round"
    },
    constraints: {
        artifacts: [
            {
                kind: "design-p1",
                action: "reapprove"
            },
            {
                kind: "design-p2",
                action: "reapprove"
            },
            {
                kind: "simple-design",
                action: "reapprove"
            },
            {
                kind: "test-plan",
                action: "rework"
            }
        ],
        reviews: [
            ...SOURCE_REVIEWS,
            "design_p1_review",
            "design_p2_review",
            "test_code_review"
        ],
        evidence: {
            mode: "domain",
            requiresRerun: [
                "functional",
                "targeted",
                "nfr"
            ]
        },
        testPlan: "reapprove",
        testCode: "rework",
        implementationRounds: "keep"
    },
    "nfr-applicability": {
        artifacts: [
            {
                kind: "design-p1",
                action: "reapprove"
            },
            {
                kind: "design-p2",
                action: "reapprove"
            },
            {
                kind: "simple-design",
                action: "reapprove"
            },
            {
                kind: "test-plan",
                action: "rework"
            },
            {
                kind: "test-report",
                action: "rework"
            }
        ],
        reviews: [
            ...SOURCE_REVIEWS,
            "design_p1_review",
            "design_p2_review",
            "test_code_review"
        ],
        evidence: {
            mode: "domain",
            requiresRerun: [
                "nfr",
                "functional"
            ]
        },
        testPlan: "reapprove",
        testCode: "keep",
        implementationRounds: "keep"
    },
    "tech-stack": {
        artifacts: [
            {
                kind: "design-p1",
                action: "rework"
            },
            {
                kind: "design-p2",
                action: "rework"
            },
            {
                kind: "simple-design",
                action: "rework"
            },
            {
                kind: "dev-report",
                action: "rework"
            },
            {
                kind: "test-plan",
                action: "rework"
            },
            {
                kind: "test-report",
                action: "rework"
            }
        ],
        reviews: [
            ...SOURCE_REVIEWS,
            "design_p1_review",
            "design_p2_review",
            "code_review",
            "test_code_review"
        ],
        evidence: {
            mode: "full",
            requiresRerun: ALL_SLOTS
        },
        testPlan: "regenerate",
        testCode: "rework",
        implementationRounds: "new-round"
    },
    feasibility: {
        artifacts: [
            {
                kind: "design-p1",
                action: "reapprove"
            },
            {
                kind: "design-p2",
                action: "reapprove"
            },
            {
                kind: "simple-design",
                action: "reapprove"
            },
            {
                kind: "test-plan",
                action: "rework"
            }
        ],
        reviews: [
            ...SOURCE_REVIEWS,
            "design_p1_review",
            "design_p2_review"
        ],
        evidence: {
            mode: "domain",
            requiresRerun: [
                "functional",
                "targeted"
            ]
        },
        testPlan: "reapprove",
        testCode: "rework",
        implementationRounds: "keep"
    },
    questions: {
        artifacts: DESIGN_ARTIFACTS,
        reviews: [
            ...SOURCE_REVIEWS
        ],
        evidence: {
            mode: "none",
            requiresRerun: []
        },
        testPlan: "keep",
        testCode: "keep",
        implementationRounds: "keep"
    },
    contracts: {
        artifacts: [
            {
                kind: "design-p2",
                action: "rework"
            },
            {
                kind: "simple-design",
                action: "rework"
            },
            {
                kind: "dev-report",
                action: "rework"
            },
            {
                kind: "test-plan",
                action: "rework"
            },
            {
                kind: "test-report",
                action: "rework"
            }
        ],
        reviews: [
            "design_p2_review",
            "simple_review",
            "code_review",
            "test_code_review"
        ],
        evidence: {
            mode: "domain",
            requiresRerun: [
                "functional",
                "targeted",
                "nfr"
            ]
        },
        testPlan: "regenerate",
        testCode: "rework",
        implementationRounds: "new-round"
    },
    "design-input": {
        artifacts: [
            {
                kind: "design-p1",
                action: "rework"
            },
            {
                kind: "design-p2",
                action: "rework"
            },
            {
                kind: "simple-design",
                action: "rework"
            },
            {
                kind: "dev-report",
                action: "rework"
            },
            {
                kind: "test-plan",
                action: "rework"
            },
            {
                kind: "test-report",
                action: "rework"
            }
        ],
        reviews: [
            "design_p1_review",
            "design_p2_review",
            "simple_review",
            "code_review",
            "test_code_review"
        ],
        evidence: {
            mode: "designRevision",
            requiresRerun: ALL_SLOTS
        },
        testPlan: "regenerate",
        testCode: "rework",
        implementationRounds: "new-round"
    },
    other: {
        artifacts: [
            {
                kind: "design-p1",
                action: "rework"
            },
            {
                kind: "design-p2",
                action: "rework"
            },
            {
                kind: "simple-design",
                action: "rework"
            },
            {
                kind: "dev-report",
                action: "rework"
            },
            {
                kind: "agents-guide",
                action: "rework"
            },
            {
                kind: "test-plan",
                action: "rework"
            },
            {
                kind: "test-report",
                action: "rework"
            }
        ],
        reviews: [
            ...SOURCE_REVIEWS,
            "design_p1_review",
            "design_p2_review",
            "code_review",
            "test_code_review"
        ],
        evidence: {
            mode: "full",
            requiresRerun: ALL_SLOTS
        },
        testPlan: "regenerate",
        testCode: "rework",
        implementationRounds: "rework"
    }
};
const AUDIT_ONLY_PLAN = {
    artifacts: [
        {
            kind: "clarification",
            action: "reapprove"
        },
        {
            kind: "simple-design",
            action: "reapprove"
        }
    ],
    reviews: [],
    evidence: {
        mode: "none",
        domains: [],
        requiresRerun: []
    },
    testPlan: "keep",
    testCode: "keep",
    implementationRounds: "keep",
    textualChecks: [
        "doc-export",
        "doc-copy"
    ],
    affectedItems: []
};
const ARTIFACT_RANK = {
    keep: 0,
    reapprove: 1,
    rework: 2,
    supersede: 3
};
const TEST_PLAN_RANK = {
    keep: 0,
    reapprove: 1,
    regenerate: 2
};
const TEST_CODE_RANK = {
    keep: 0,
    rework: 1
};
const ROUNDS_RANK = {
    keep: 0,
    "new-round": 1,
    rework: 2
};
function pickRanked(current, next, rank) {
    return (rank[next] ?? 0) > (rank[current] ?? 0) ? next : current;
}
export function evaluateChangeImpact(assessment, context = {}) {
    if (assessment.changeClass === "wording-format" || assessment.impactClass === "audit-only" || context.auditOnly === true) {
        return {
            ...AUDIT_ONLY_PLAN,
            affectedItems: [
                ...assessment.affectedItemIds ?? []
            ]
        };
    }
    const domains = assessment.domains.length === 0 || assessment.domains.includes("other") || assessment.impactClass === "conservative-full" ? [
        "other"
    ] : assessment.domains;
    const artifactMap = new Map();
    const reviews = new Set();
    let evidenceMode = "none";
    const evidenceDomains = new Set();
    const requiresRerun = new Set();
    let testPlan = "keep";
    let testCode = "keep";
    let implementationRounds = "keep";
    const textualChecks = new Set();
    for (const domain of domains){
        const rule = MATRIX[domain];
        for (const artifact of rule.artifacts){
            const current = artifactMap.get(artifact.kind) ?? "keep";
            artifactMap.set(artifact.kind, pickRanked(current, artifact.action, ARTIFACT_RANK));
        }
        for (const review of rule.reviews)reviews.add(review);
        if (rule.evidence.mode === "full" || evidenceMode === "full") evidenceMode = "full";
        else if (rule.evidence.mode === "designRevision" || evidenceMode === "designRevision") {
            evidenceMode = "designRevision";
        } else if (rule.evidence.mode === "domain") evidenceMode = "domain";
        for (const slot of rule.evidence.requiresRerun)requiresRerun.add(slot);
        if (rule.evidence.mode !== "none") evidenceDomains.add(domain);
        testPlan = pickRanked(testPlan, rule.testPlan, TEST_PLAN_RANK);
        testCode = pickRanked(testCode, rule.testCode, TEST_CODE_RANK);
        implementationRounds = pickRanked(implementationRounds, rule.implementationRounds, ROUNDS_RANK);
        for (const check of rule.textualChecks ?? [])textualChecks.add(check);
    }
    return {
        artifacts: [
            ...artifactMap.entries()
        ].map(([kind, action])=>({
                kind,
                action
            })),
        reviews: [
            ...reviews
        ].sort(),
        evidence: {
            mode: evidenceMode,
            domains: [
                ...evidenceDomains
            ],
            requiresRerun: [
                ...requiresRerun
            ]
        },
        testPlan,
        testCode,
        implementationRounds,
        textualChecks: [
            ...textualChecks
        ],
        affectedItems: [
            ...assessment.affectedItemIds ?? []
        ]
    };
}
export function applyChangeInvalidationPlan(state, plan, changeId, at) {
    const supersededArtifacts = [];
    for (const entry of plan.artifacts){
        if (entry.action !== "supersede" && entry.action !== "rework") continue;
        if (entry.kind === "clarification" || entry.kind === "simple-design") continue;
        const superseded = supersedeArtifact(state, entry.kind, changeId, at);
        if (superseded) {
            supersededArtifacts.push({
                kind: entry.kind,
                version: superseded.version,
                sha256: superseded.sha256,
                supersededAt: at
            });
        }
    }
    const supersededReviewRounds = [];
    for (const review of state.reviews){
        if (review.superseded) continue;
        if (!plan.reviews.includes(review.stage)) continue;
        if (review.stage === "clarification_review" || review.stage === "simple_review") continue;
        markReviewSuperseded(state, review, changeId, `change impact ${changeId}`, at);
        supersededReviewRounds.push({
            stage: review.stage,
            round: review.round,
            supersededAt: at
        });
    }
    let gaAnalysisReset = false;
    if (plan.evidence.mode !== "none" || plan.testPlan !== "keep" || plan.testCode !== "keep" || plan.implementationRounds !== "keep") {
        state.gaAnalysis = {
            status: "pending",
            itemIds: [],
            attempts: state.gaAnalysis.attempts
        };
        gaAnalysisReset = true;
    }
    if (plan.evidence.mode !== "none") {
        state.codeFingerprint = undefined;
        state.testCodeFingerprint = undefined;
    }
    return {
        supersededArtifacts,
        supersededReviewRounds,
        gaAnalysisReset
    };
}
export function applyAssessmentToOpenChange(state, assessment, options = {}) {
    const at = options.at ?? new Date().toISOString();
    const change = [
        ...state.changes
    ].reverse().find((entry)=>entry.status === "open");
    const applied = applyChangeInvalidationPlan(state, assessment.invalidation, change?.id ?? "packet-change", at);
    if (!change) return {
        applied
    };
    change.packetChange = assessment;
    change.packetVersionAfter = assessment.toPacketVersion;
    change.affectedDomains = assessment.domains;
    if (change.reportedImpact === "wording" && assessment.changeClass === "semantic") {
        change.effectiveImpact = "scope";
    } else if (assessment.changeClass === "wording-format" || assessment.impactClass === "audit-only") {
        change.effectiveImpact = "wording";
    } else {
        change.effectiveImpact = "scope";
    }
    const semantic = change.effectiveImpact === "scope";
    if (semantic) {
        const firstInvalidated = earliestInvalidatedStage(assessment);
        change.resumeStage = firstInvalidated ?? options.resumeBeforeStage ?? change.resumeStage ?? "development";
    } else {
        change.resumeStage = options.resumeBeforeStage ?? change.resumeStage ?? "development";
    }
    return {
        resumeStage: change.resumeStage,
        applied
    };
}
const STAGE_ORDER = [
    "clarifying",
    "clarification_review",
    "simple_design",
    "simple_review",
    "design_p1",
    "design_p1_review",
    "design_p2",
    "design_p2_review",
    "development",
    "code_review",
    "test_design",
    "test_code_review",
    "testing",
    "ga_analysis",
    "ga"
];
function earliestInvalidatedStage(assessment) {
    const stages = new Set();
    for (const entry of assessment.invalidation.artifacts){
        if (entry.action === "keep" || entry.action === "reapprove") continue;
        if (entry.kind === "simple-design") stages.add("simple_design");
        else if (entry.kind === "design-p1") stages.add("design_p1");
        else if (entry.kind === "design-p2") stages.add("design_p2");
        else if (entry.kind === "dev-report") stages.add("development");
        else if (entry.kind === "test-plan") stages.add("test_design");
        else if (entry.kind === "test-report") stages.add("testing");
    }
    if (stages.size === 0) return undefined;
    return [
        ...stages
    ].sort((a, b)=>STAGE_ORDER.indexOf(a) - STAGE_ORDER.indexOf(b))[0];
}
export function domainsAffectingReview(stage) {
    return Object.keys(MATRIX).filter((domain)=>MATRIX[domain].reviews.includes(stage));
}
export function changeImpactRulesDigest() {
    return sha256(JSON.stringify({
        version: 1,
        domains: Object.keys(MATRIX).sort(),
        matrix: MATRIX,
        auditOnly: AUDIT_ONLY_PLAN
    }));
}
export { MATRIX as INVALIDATION_MATRIX };
