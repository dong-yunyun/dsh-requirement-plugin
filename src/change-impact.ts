/**
 * Single invalidation matrix (K11 / TODO 74 §4.10.4).
 *
 * One table maps packet semantic domains to the minimal set of invalidated artifacts, reviews,
 * evidence slots, test plan/code and implementation rounds. K11 / CR / M1 / TODO 91 / TODO 60 / TODO
 * 83 / OPT-08 all consume this same classification result; no second "is it semantic?" check.
 */
import type {
  ArtifactKind,
  PacketChangeAssessment,
  PacketChangeDomain,
  RequirementState,
  Stage,
} from "./types.js";
import { sha256 } from "./util.js";
import { markReviewSuperseded, supersedeArtifact } from "./history.js";

export const CHANGE_IMPACT_VERSION = "1";

type RerunSlot = "build" | "unit" | "functional" | "lint" | "nfr" | "smoke" | "targeted";

interface DomainRule {
  artifacts: Array<{ kind: ArtifactKind; action: "keep" | "reapprove" | "supersede" | "rework" }>;
  reviews: Stage[];
  evidence: { mode: "none" | "domain" | "designRevision" | "full"; requiresRerun: RerunSlot[] };
  testPlan: "keep" | "reapprove" | "regenerate";
  testCode: "keep" | "rework";
  implementationRounds: "keep" | "new-round" | "rework";
  textualChecks?: string[];
}

const ALL_SLOTS: RerunSlot[] = ["build", "unit", "functional", "lint", "nfr", "smoke", "targeted"];
const SOURCE_REVIEWS: Stage[] = ["clarification_review", "simple_review"];
const DESIGN_ARTIFACTS: Array<{ kind: ArtifactKind; action: "reapprove" }> = [
  { kind: "design-p1", action: "reapprove" },
  { kind: "design-p2", action: "reapprove" },
  { kind: "simple-design", action: "reapprove" },
];

const MATRIX: Record<PacketChangeDomain, DomainRule> = {
  "req-acceptance": {
    artifacts: [
      ...DESIGN_ARTIFACTS,
      { kind: "test-plan", action: "rework" },
      { kind: "test-report", action: "rework" },
    ],
    reviews: ["clarification_review", "simple_review", "design_p1_review", "design_p2_review", "test_code_review"],
    evidence: { mode: "domain", requiresRerun: ["functional", "targeted", "nfr"] },
    testPlan: "reapprove",
    testCode: "rework",
    implementationRounds: "keep",
  },
  "acceptance-semantics": {
    artifacts: [
      ...DESIGN_ARTIFACTS,
      { kind: "test-plan", action: "rework" },
      { kind: "test-report", action: "rework" },
    ],
    reviews: ["clarification_review", "simple_review", "test_code_review"],
    evidence: { mode: "domain", requiresRerun: ["functional", "targeted", "nfr"] },
    testPlan: "reapprove",
    testCode: "rework",
    implementationRounds: "keep",
  },
  scope: {
    artifacts: [
      { kind: "design-p1", action: "rework" },
      { kind: "design-p2", action: "rework" },
      { kind: "simple-design", action: "rework" },
      { kind: "dev-report", action: "rework" },
      { kind: "agents-guide", action: "rework" },
      { kind: "test-plan", action: "rework" },
      { kind: "test-report", action: "rework" },
    ],
    reviews: [
      ...SOURCE_REVIEWS,
      "design_p1_review",
      "design_p2_review",
      "code_review",
      "test_code_review",
    ],
    evidence: { mode: "full", requiresRerun: ALL_SLOTS },
    testPlan: "regenerate",
    testCode: "rework",
    implementationRounds: "new-round",
  },
  constraints: {
    artifacts: [
      { kind: "design-p1", action: "reapprove" },
      { kind: "design-p2", action: "reapprove" },
      { kind: "simple-design", action: "reapprove" },
      { kind: "test-plan", action: "rework" },
    ],
    reviews: [...SOURCE_REVIEWS, "design_p1_review", "design_p2_review", "test_code_review"],
    evidence: { mode: "domain", requiresRerun: ["functional", "targeted", "nfr"] },
    testPlan: "reapprove",
    testCode: "rework",
    implementationRounds: "keep",
  },
  "nfr-applicability": {
    artifacts: [
      { kind: "design-p1", action: "reapprove" },
      { kind: "design-p2", action: "reapprove" },
      { kind: "simple-design", action: "reapprove" },
      { kind: "test-plan", action: "rework" },
      { kind: "test-report", action: "rework" },
    ],
    reviews: [...SOURCE_REVIEWS, "design_p1_review", "design_p2_review", "test_code_review"],
    evidence: { mode: "domain", requiresRerun: ["nfr", "functional"] },
    testPlan: "reapprove",
    testCode: "keep",
    implementationRounds: "keep",
  },
  "tech-stack": {
    artifacts: [
      { kind: "design-p1", action: "rework" },
      { kind: "design-p2", action: "rework" },
      { kind: "simple-design", action: "rework" },
      { kind: "dev-report", action: "rework" },
      { kind: "test-plan", action: "rework" },
      { kind: "test-report", action: "rework" },
    ],
    reviews: [
      ...SOURCE_REVIEWS,
      "design_p1_review",
      "design_p2_review",
      "code_review",
      "test_code_review",
    ],
    evidence: { mode: "full", requiresRerun: ALL_SLOTS },
    testPlan: "regenerate",
    testCode: "rework",
    implementationRounds: "new-round",
  },
  feasibility: {
    artifacts: [
      { kind: "design-p1", action: "reapprove" },
      { kind: "design-p2", action: "reapprove" },
      { kind: "simple-design", action: "reapprove" },
      { kind: "test-plan", action: "rework" },
    ],
    reviews: [...SOURCE_REVIEWS, "design_p1_review", "design_p2_review"],
    evidence: { mode: "domain", requiresRerun: ["functional", "targeted"] },
    testPlan: "reapprove",
    testCode: "rework",
    implementationRounds: "keep",
  },
  questions: {
    artifacts: DESIGN_ARTIFACTS,
    reviews: [...SOURCE_REVIEWS],
    evidence: { mode: "none", requiresRerun: [] },
    testPlan: "keep",
    testCode: "keep",
    implementationRounds: "keep",
  },
  contracts: {
    artifacts: [
      { kind: "design-p2", action: "rework" },
      { kind: "simple-design", action: "rework" },
      { kind: "dev-report", action: "rework" },
      { kind: "test-plan", action: "rework" },
      { kind: "test-report", action: "rework" },
    ],
    reviews: ["design_p2_review", "simple_review", "code_review", "test_code_review"],
    evidence: { mode: "domain", requiresRerun: ["functional", "targeted", "nfr"] },
    testPlan: "regenerate",
    testCode: "rework",
    implementationRounds: "new-round",
  },
  "design-input": {
    artifacts: [
      { kind: "design-p1", action: "rework" },
      { kind: "design-p2", action: "rework" },
      { kind: "simple-design", action: "rework" },
      { kind: "dev-report", action: "rework" },
      { kind: "test-plan", action: "rework" },
      { kind: "test-report", action: "rework" },
    ],
    reviews: [
      "design_p1_review",
      "design_p2_review",
      "simple_review",
      "code_review",
      "test_code_review",
    ],
    evidence: { mode: "designRevision", requiresRerun: ALL_SLOTS },
    testPlan: "regenerate",
    testCode: "rework",
    implementationRounds: "new-round",
  },
  other: {
    artifacts: [
      { kind: "design-p1", action: "rework" },
      { kind: "design-p2", action: "rework" },
      { kind: "simple-design", action: "rework" },
      { kind: "dev-report", action: "rework" },
      { kind: "agents-guide", action: "rework" },
      { kind: "test-plan", action: "rework" },
      { kind: "test-report", action: "rework" },
    ],
    reviews: [
      ...SOURCE_REVIEWS,
      "design_p1_review",
      "design_p2_review",
      "code_review",
      "test_code_review",
    ],
    evidence: { mode: "full", requiresRerun: ALL_SLOTS },
    testPlan: "regenerate",
    testCode: "rework",
    implementationRounds: "rework",
  },
};

const AUDIT_ONLY_PLAN = {
  artifacts: [
    { kind: "clarification" as ArtifactKind, action: "reapprove" as const },
    { kind: "simple-design" as ArtifactKind, action: "reapprove" as const },
  ],
  reviews: [] as Stage[],
  evidence: { mode: "none" as const, domains: [] as PacketChangeDomain[], requiresRerun: [] as RerunSlot[] },
  testPlan: "keep" as const,
  testCode: "keep" as const,
  implementationRounds: "keep" as const,
  textualChecks: ["doc-export", "doc-copy"],
  affectedItems: [] as string[],
};

const ARTIFACT_RANK: Record<string, number> = { keep: 0, reapprove: 1, rework: 2, supersede: 3 };
const TEST_PLAN_RANK: Record<string, number> = { keep: 0, reapprove: 1, regenerate: 2 };
const TEST_CODE_RANK: Record<string, number> = { keep: 0, rework: 1 };
const ROUNDS_RANK: Record<string, number> = { keep: 0, "new-round": 1, rework: 2 };

function pickRanked<T extends string>(current: T, next: T, rank: Record<string, number>): T {
  return (rank[next] ?? 0) > (rank[current] ?? 0) ? next : current;
}

export interface EvaluateContext {
  /** False when only no-impact question dispositions changed (audit-only despite semantic hash). */
  auditOnly?: boolean;
}

export function evaluateChangeImpact(
  assessment: Pick<PacketChangeAssessment, "changeClass" | "domains" | "impactClass" | "affectedItemIds">,
  context: EvaluateContext = {},
): PacketChangeAssessment["invalidation"] {
  if (
    assessment.changeClass === "wording-format" ||
    assessment.impactClass === "audit-only" ||
    context.auditOnly === true
  ) {
    return { ...AUDIT_ONLY_PLAN, affectedItems: [...(assessment.affectedItemIds ?? [])] };
  }
  const domains =
    assessment.domains.length === 0 ||
    assessment.domains.includes("other") ||
    assessment.impactClass === "conservative-full"
      ? (["other"] as PacketChangeDomain[])
      : assessment.domains;

  const artifactMap = new Map<ArtifactKind, "keep" | "reapprove" | "supersede" | "rework">();
  const reviews = new Set<Stage>();
  let evidenceMode: "none" | "domain" | "designRevision" | "full" = "none";
  const evidenceDomains = new Set<PacketChangeDomain>();
  const requiresRerun = new Set<RerunSlot>();
  let testPlan: "keep" | "reapprove" | "regenerate" = "keep";
  let testCode: "keep" | "rework" = "keep";
  let implementationRounds: "keep" | "new-round" | "rework" = "keep";
  const textualChecks = new Set<string>();

  for (const domain of domains) {
    const rule = MATRIX[domain];
    for (const artifact of rule.artifacts) {
      const current = artifactMap.get(artifact.kind) ?? "keep";
      artifactMap.set(
        artifact.kind,
        pickRanked(current, artifact.action, ARTIFACT_RANK) as
          | "keep"
          | "reapprove"
          | "supersede"
          | "rework",
      );
    }
    for (const review of rule.reviews) reviews.add(review);
    if (rule.evidence.mode === "full" || evidenceMode === "full") evidenceMode = "full";
    else if (rule.evidence.mode === "designRevision" || evidenceMode === "designRevision") {
      evidenceMode = "designRevision";
    } else if (rule.evidence.mode === "domain") evidenceMode = "domain";
    for (const slot of rule.evidence.requiresRerun) requiresRerun.add(slot);
    if (rule.evidence.mode !== "none") evidenceDomains.add(domain);
    testPlan = pickRanked(testPlan, rule.testPlan, TEST_PLAN_RANK);
    testCode = pickRanked(testCode, rule.testCode, TEST_CODE_RANK);
    implementationRounds = pickRanked(implementationRounds, rule.implementationRounds, ROUNDS_RANK);
    for (const check of rule.textualChecks ?? []) textualChecks.add(check);
  }

  return {
    artifacts: [...artifactMap.entries()].map(([kind, action]) => ({ kind, action })),
    reviews: [...reviews].sort(),
    evidence: {
      mode: evidenceMode,
      domains: [...evidenceDomains],
      requiresRerun: [...requiresRerun],
    },
    testPlan,
    testCode,
    implementationRounds,
    textualChecks: [...textualChecks],
    affectedItems: [...(assessment.affectedItemIds ?? [])],
  };
}

export interface AppliedInvalidation {
  supersededArtifacts: Array<{ kind: ArtifactKind; version: number; sha256: string; supersededAt: string }>;
  supersededReviewRounds: Array<{ stage: Stage; round: number; supersededAt: string }>;
  gaAnalysisReset: boolean;
}

/**
 * Apply an invalidation plan to state (service-side application; pure module — no service import).
 * Supersede keeps history (J4 append-only); `keep`/`reapprove` never remove active artifacts.
 */
export function applyChangeInvalidationPlan(
  state: RequirementState,
  plan: PacketChangeAssessment["invalidation"],
  changeId: string,
  at: string,
): AppliedInvalidation {
  const supersededArtifacts: AppliedInvalidation["supersededArtifacts"] = [];
  for (const entry of plan.artifacts) {
    if (entry.action !== "supersede" && entry.action !== "rework") continue;
    if (entry.kind === "clarification" || entry.kind === "simple-design") continue;
    const superseded = supersedeArtifact(state, entry.kind, changeId, at);
    if (superseded) {
      supersededArtifacts.push({
        kind: entry.kind,
        version: superseded.version,
        sha256: superseded.sha256,
        supersededAt: at,
      });
    }
  }
  const supersededReviewRounds: AppliedInvalidation["supersededReviewRounds"] = [];
  for (const review of state.reviews) {
    if (review.superseded) continue;
    if (!plan.reviews.includes(review.stage)) continue;
    if (review.stage === "clarification_review" || review.stage === "simple_review") continue;
    markReviewSuperseded(state, review, changeId, `change impact ${changeId}`, at);
    supersededReviewRounds.push({ stage: review.stage, round: review.round, supersededAt: at });
  }
  let gaAnalysisReset = false;
  if (
    plan.evidence.mode !== "none" ||
    plan.testPlan !== "keep" ||
    plan.testCode !== "keep" ||
    plan.implementationRounds !== "keep"
  ) {
    state.gaAnalysis = {
      status: "pending",
      itemIds: [],
      attempts: state.gaAnalysis.attempts,
    };
    gaAnalysisReset = true;
  }
  if (plan.evidence.mode !== "none") {
    state.codeFingerprint = undefined;
    state.testCodeFingerprint = undefined;
  }
  return { supersededArtifacts, supersededReviewRounds, gaAnalysisReset };
}

/**
 * Bind a computed packet-change assessment to the open change request and apply its minimal
 * invalidation plan. Returns the stage the requirement should resume at when the CR closes.
 */
export function applyAssessmentToOpenChange(
  state: RequirementState,
  assessment: PacketChangeAssessment,
  options: { resumeBeforeStage?: Stage; at?: string } = {},
): { resumeStage?: Stage; applied: AppliedInvalidation } {
  const at = options.at ?? new Date().toISOString();
  const change = [...state.changes].reverse().find((entry) => entry.status === "open");
  const applied = applyChangeInvalidationPlan(state, assessment.invalidation, change?.id ?? "packet-change", at);
  if (!change) return { applied };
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
  return { resumeStage: change.resumeStage, applied };
}

const STAGE_ORDER: Stage[] = [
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
  "ga",
];

function earliestInvalidatedStage(assessment: PacketChangeAssessment): Stage | undefined {
  const stages = new Set<Stage>();
  for (const entry of assessment.invalidation.artifacts) {
    if (entry.action === "keep" || entry.action === "reapprove") continue;
    if (entry.kind === "simple-design") stages.add("simple_design");
    else if (entry.kind === "design-p1") stages.add("design_p1");
    else if (entry.kind === "design-p2") stages.add("design_p2");
    else if (entry.kind === "dev-report") stages.add("development");
    else if (entry.kind === "test-plan") stages.add("test_design");
    else if (entry.kind === "test-report") stages.add("testing");
  }
  if (stages.size === 0) return undefined;
  return [...stages].sort((a, b) => STAGE_ORDER.indexOf(a) - STAGE_ORDER.indexOf(b))[0];
}

/** Domains whose invalidation matrix marks `stage` as needing re-review (single source). */
export function domainsAffectingReview(stage: Stage): PacketChangeDomain[] {
  return (Object.keys(MATRIX) as PacketChangeDomain[]).filter((domain) =>
    MATRIX[domain].reviews.includes(stage),
  );
}

export function changeImpactRulesDigest(): string {
  return sha256(
    JSON.stringify({
      version: 1,
      domains: Object.keys(MATRIX).sort(),
      matrix: MATRIX,
      auditOnly: AUDIT_ONLY_PLAN,
    }),
  );
}

export { MATRIX as INVALIDATION_MATRIX };
