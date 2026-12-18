export type Stage =
  | "clarifying"
  | "clarification_review"
  | "simple_design"
  | "simple_review"
  | "design_p1"
  | "design_p1_review"
  | "design_p2"
  | "design_p2_review"
  | "development"
  | "code_review"
  | "test_design"
  | "test_code_review"
  | "testing"
  | "ga_analysis"
  | "ga"
  | "cancelled";

export type RequirementType = "normal" | "hotfix";

/**
 * Execution mode. `simple` merges clarification and both design stages into one `simple-design`
 * artifact with a single review; `standard` is the full workflow. Absent means `standard`, so old
 * requirement states keep working.
 */
export type ExecutionMode = "standard" | "simple";

export type Role =
  | "req-lead"
  | "req-clarifier"
  | "req-quality-reviewer"
  | "req-designer-p1"
  | "req-reviewer-p1"
  | "req-designer-p2"
  | "req-reviewer-p2"
  | "req-developer"
  | "req-code-reviewer"
  | "req-tester"
  | "req-improvement-analyst";

export type ArtifactKind =
  | "clarification"
  | "feasibility"
  | "simple-design"
  | "design-p1"
  | "design-p2"
  | "dev-report"
  | "agents-guide"
  | "test-plan"
  | "test-report"
  | "hotfix-note"
  | "ga";

export type Severity = "blocker" | "major" | "minor";
export type FindingCategory =
  | "completeness"
  | "ambiguity"
  | "feasibility"
  | "traceability"
  | "reliability"
  | "testability"
  | "security"
  | "maintainability"
  | "nfr"
  | "format"
  | "wording";
export type FindingStatus = "open" | "closed" | "waived" | "disputed" | "superseded";
export type ReviewDecision = "approved" | "changes_requested";
export type ReviewStatus = "pending" | "approved" | "changes_requested";
export type DefectStatus = "open" | "fixed" | "verified" | "rejected";
export type ImprovementStatus = "proposed" | "accepted" | "rejected" | "done";
export type ChangeImpact = "scope" | "wording";

export interface ArtifactRecord {
  kind: ArtifactKind;
  path: string;
  sha256: string;
  submittedAt: string;
  submittedBy: string;
  version: number;
  /** Deliverable format (OPT-01); absent on legacy records means `markdown`. */
  format?: "structured" | "markdown";
  /** Structured payload schema version when `format === "structured"`. */
  schemaVersion?: number;
  /** Generation marker recorded when the plugin rendered the Markdown from payload data. */
  generated?: { schemaVersion: number; semanticHash: string };
  /** Frozen clarification packet version consumed when this deliverable was submitted (v2). */
  inputPacketVersion?: number;
  /** Semantic hash of the frozen packet consumed when submitted (K11 binding). */
  inputSemanticHash?: string;
  packetVersion?: number;
  /** Append-only history (TODO 67): active records are the current entry; superseded stay archived. */
  status?: "active" | "superseded";
  supersededAt?: string;
  supersededBy?: string;
}

export type QuestionDisposition = "incorporated" | "no-impact" | "superseded";

export interface QuestionOption {
  optionId: string;
  label: string;
  rationale?: string;
}

export interface QuestionAnswer {
  answer: string;
  answeredAt: string;
  answeredBy: string;
  recordedBy: string;
  source: "plugin-ask" | "lead-recorded";
  confirmationId?: string;
  questionRevision: number;
  optionId?: string;
}

export interface Question {
  id: string;
  text: string;
  why?: string;
  kind?: "general" | "tech-stack" | "scope" | "acceptance";
  blocking: boolean;
  status: "open" | "answered";
  revision?: number;
  options?: QuestionOption[];
  recommendedOptionId?: string;
  recommendedReason?: string;
  answer?: string;
  answeredAt?: string;
  answeredBy?: string;
  selectedOptionId?: string;
  /** Structured disposition required when a question changes after scope freeze (TODO 73/K1). */
  disposition?: QuestionDisposition;
  dispositionNote?: string;
  dispositionBy?: string;
  dispositionConfirmedBy?: string;
  dispositionAt?: string;
  dispositionRefs?: string[];
  confirmationId?: string;
  /** Append-only answer history (K5); `answer`/`answeredAt`/`answeredBy` are the latest projection. */
  answerHistory?: QuestionAnswer[];
  semantic?: boolean;
}

export type ConfirmationKind =
  | "scope"
  | "feasibility-conditions"
  | "tech-stack"
  | "question-answer"
  | "escalation"
  | "hotfix-authorization"
  | "defect-second-judgment"
  | "policy";

export type ConfirmationSource = "plugin-ask" | "lead-recorded";
export type ConfirmationTrust = "host-ui-answered" | "lead-attested";

export interface ConfirmationRecord {
  id: string;
  kind: ConfirmationKind;
  source: ConfirmationSource;
  trustLevel: ConfirmationTrust;
  confirmationId: string;
  requirementId: string;
  questionId?: string;
  questionDigest: string;
  stateDigest: string;
  nonce: string;
  policyVersion: number;
  answer: string;
  answerHash: string;
  answeredAt: string;
  sessionID?: string;
  callId?: string;
  confirmedBy: string;
  recordedBy: string;
  recordedAt: string;
  expiresAt: string;
  usedAt?: string;
  consumedBy?: string;
  target: {
    type: "scope" | "question" | "escalation" | "hotfix" | "defect" | "packet" | "policy";
    ref: string;
  };
  highRisk?: boolean;
  note?: string;
  identityVerified: false;
}

/** K11 semantic change classification (TODO 74). */
export type PacketChangeClass = "wording-format" | "semantic";
export type PacketChangeDomain =
  | "req-acceptance"
  | "acceptance-semantics"
  | "scope"
  | "constraints"
  | "nfr-applicability"
  | "tech-stack"
  | "feasibility"
  | "questions"
  | "contracts"
  | "design-input"
  | "other";
export type PacketChangeImpactClass = "audit-only" | "domain-scoped" | "full" | "conservative-full";

export interface InvalidationPlan {
  artifacts: Array<{ kind: ArtifactKind; action: "keep" | "reapprove" | "supersede" | "rework" }>;
  reviews: Stage[];
  evidence: {
    mode: "none" | "domain" | "designRevision" | "full";
    domains: PacketChangeDomain[];
    requiresRerun: Array<"build" | "unit" | "functional" | "lint" | "nfr" | "smoke" | "targeted">;
  };
  testPlan: "keep" | "reapprove" | "regenerate";
  testCode: "keep" | "rework";
  implementationRounds: "keep" | "new-round" | "rework";
  textualChecks: string[];
  affectedItems: string[];
}

export interface PacketChangeAssessment {
  schemaVersion: 1;
  assessmentId: string;
  requirementId: string;
  fromPacketVersion: number | null;
  toPacketVersion: number;
  fromSemanticHash?: string;
  toSemanticHash: string;
  fromModelDigest?: string;
  toModelDigest: string;
  modelSource: "structured-payload" | "canonical-md" | "legacy-unavailable";
  changeClass: PacketChangeClass;
  domains: PacketChangeDomain[];
  changedPaths: string[];
  affectedReqIds: string[];
  affectedItemIds: string[];
  impactClass: PacketChangeImpactClass;
  invalidation: InvalidationPlan;
  ambiguous: boolean;
  reason?: string;
  computedBy: "plugin";
  computedAt: string;
  reported?: { source: "author" | "lead" | "cr-impact"; value?: string };
  confirmedDowngrade?: { by: string; role: Role; confirmationId?: string; at: string; reason: string };
}

export interface PacketVersionRecord {
  packetVersion: number;
  packetHash: string;
  semanticHash: string;
  clarificationHash: string;
  feasibilityHash: string;
  conditionsHash: string;
  questionsRevision: number;
  createdAt: string;
  frozenBy: string;
  frozenAt: string;
  previousPacketVersion: number | null;
  previousSemanticHash?: string;
  changeClass?: PacketChangeClass;
  changeAssessment?: PacketChangeAssessment;
  supersededAt?: string;
  supersededBy?: string;
}

export interface ClarificationPacketRecord {
  currentVersion: number;
  currentHash?: string;
  history: PacketVersionRecord[];
}

export interface ClarificationPacket {
  schemaVersion: 1;
  packetVersion: number;
  requirementId: string;
  mode: ExecutionMode;
  clarificationHash: string;
  feasibilityHash: string;
  conditionsHash: string;
  questionsRevision: number;
  packetHash: string;
  semanticHash: string;
  frozenBy: string;
  frozenAt: string;
  previousPacketVersion: number | null;
  source: {
    rawRequirement: string;
    rawRequirementHash: string;
    proposer: string;
    createdVersion: 1 | 2;
  };
  requirements: Array<{ id: string; description: string; acceptance: string; priority: string }>;
  acceptanceSemantics: Array<{
    reqId: string;
    entry: string;
    boundary: string;
    counterEvidence: string;
    thresholdOwner: string;
    source: "proposer" | "existing-contract" | "reviewer" | "unspecified";
    sourceRef: string;
  }>;
  scope: {
    inScope: string[];
    outOfScope: Array<{ item: string; reason: string; angle?: string }>;
    notDoByAngle: Array<{ angle: string; decision: string; reason: string }>;
    candidateVerdicts: Array<{ name: string; verdict: string; reason: string }>;
  };
  constraints: Array<{ constraint: string; classification: string; source: string }>;
  nfr: {
    applicabilityRecordId?: string;
    indicators: Array<{
      nfrId: string;
      category: string;
      indicator: string;
      target: string;
      measurement: string;
      priority: string;
      applicability?: string;
    }>;
  };
  techStack: {
    stack: string;
    runtime: string;
    sourceQuestionId: string;
    optionId?: string;
    confirmationId: string;
    confirmedBy: string;
    confirmedAt: string;
    trustLevel: ConfirmationTrust;
  };
  feasibility: {
    verdict: "feasible" | "conditional";
    conditions: Array<{ text: string; doneCriterion: string; acceptedBy?: string; confirmedAt?: string }>;
    conditionsAccepted: boolean;
    acceptanceConfirmationId?: string;
    sourceQuestionId?: string;
  };
  questions: Array<{
    id: string;
    text: string;
    answer: string;
    disposition: QuestionDisposition;
    refs: string[];
    answeredBy: string;
    confirmationId?: string;
  }>;
  unresolved: Array<{ kind: "question" | "constraint" | "condition"; ref: string; note: string }>;
  openChangeRequest?: string;
}

/** Persistent monotonic ID / version counters (TODO 67/J4); initialized from existing state. */
export interface IdCounters {
  question: number;
  finding: number;
  observation: number;
  defect: number;
  evidence: number;
  change: number;
  escalation: number;
  confirmation: number;
  packetChange: number;
  reviewRound: Partial<Record<Stage, number>>;
  artifactVersion: Partial<Record<ArtifactKind, number>>;
}

export interface Finding {
  id: string;
  stage: Stage;
  severity: Severity;
  category: FindingCategory;
  location: string;
  description: string;
  suggestion: string;
  ownerRole: Role;
  status: FindingStatus;
  artifactHashAtFinding: string;
  raisedBy: Role;
  raisedAt: string;
  closureNote?: string;
  waivedReason?: string;
  closedBy?: string;
  closedAt?: string;
}

export type ChecklistResult = "pass" | "fail" | "na";

export interface ReviewChecklistItem {
  id: string;
  item: string;
  result: ChecklistResult;
  evidence: string;
  /** Applicability recomputed server-side from structured facts (J1/TODO 65). */
  required?: boolean;
  naReason?: string;
  applicabilityBasis?: string;
  naFactKey?: string;
  factValue?: string;
  factsDigest?: string;
}

export interface ReviewSubmission {
  reviewer: Role;
  decision: ReviewDecision;
  summary: string;
  submittedAt: string;
  artifactHash: string;
  codeFingerprint?: string;
  testCodeFingerprint?: string;
  /** TODO 60/I4: review-scope hash at approval time (code_review=product scope, test_code_review=test scope). */
  scopeHash?: string;
  /** Approval-time commit/branch context for audit. */
  approvedHead?: string;
  reviewRoundKind?: "initial" | "post-approval-scoped" | "post-approval-full";
  /** Files in the delta of a post-approval re-review (server-computed). */
  deltaFiles?: string[];
  feasibilityConfirmed?: boolean;
  findingIds: string[];
  /** Non-blocking observations raised with this submission (IMP-0036). */
  observationIds?: string[];
  checklist: ReviewChecklistItem[];
  /** Digest of the plugin-delivered review material this decision was made from. */
  inputDigest?: string;
  /** Counter-evidence explanation required when approving with zero findings (J1). */
  counterEvidence?: string;
  /** Applicability facts digest the checklist was evaluated against. */
  factsDigest?: string;
  /** Material digest/version the decision was made from (J6). */
  materialVersion?: string;
  packetVersion?: number;
  packetSemanticHash?: string;
  /** NFR applicability challenges submitted by the required reviewer (TODO 50). */
  nfrApplicabilityChallenges?: NfrChallengeRecord[];
  /** Zero-applicability explicit confirmation (clarification/simple review). */
  nfrApplicabilityConfirmed?: boolean;
  /** Applicable NFR thresholds/priorities confirmed by proposer/reviewer. */
  nfrPriorityConfirmed?: boolean;
  /** Challenge profile used when the NFR applicability record was produced. */
  nfrChallengeProfile?: NfrChallengeProfile;
}

/**
 * Non-blocking review observation (IMP-0036).
 *
 * Unlike a finding it never blocks approving a review, but the stage gate refuses to advance while
 * it is still `open`: every observation must carry a structured owner, target stage and a
 * disposition conclusion recorded through `req_finding(action="dispose", observationId=...)`.
 */
export interface Observation {
  id: string;
  /** Review stage that raised the observation. */
  stage: Stage;
  /** Role accountable for disposing it. */
  ownerRole: Role;
  /** Stage that owns the follow-up work; absent/current stage means close it now. */
  ownerStage?: Stage;
  location: string;
  description: string;
  suggestion: string;
  status: "open" | "disposed" | "superseded";
  supersededAt?: string;
  supersededBy?: string;
  disposition?: string;
  disposedBy?: string;
  disposedAt?: string;
  raisedBy: Role;
  raisedAt: string;
}

/**
 * One review input delivery: proof that the plugin handed a reviewer the only material it is
 * allowed to see, and which pages of it the reviewer actually fetched.
 */
export interface ReviewInputDelivery {
  stage: Stage;
  reviewer: Role;
  /** Review hash the material was built from; a changed artifact or code fingerprint invalidates it. */
  artifactHash: string;
  /** sha256 of the complete delivered material. */
  digest: string;
  /** Names of the local sources the material was assembled from. */
  sources: string[];
  totalParts: number;
  /** Page width the material was split with; mixing widths mid-delivery is refused. */
  pageChars?: number;
  /** Material version (digest/packet/revision combo) bound to this delivery (J6). */
  materialVersion?: string;
  packetVersion?: number;
  questionsRevision?: number;
  partsRead: number[];
  firstDeliveredAt: string;
  lastDeliveredAt: string;
}

export interface ReviewCycle {
  stage: Stage;
  round: number;
  artifactKind: ArtifactKind;
  artifactHash: string;
  requiredReviewers: Role[];
  submissions: ReviewSubmission[];
  findings: Finding[];
  /** Non-blocking observations raised in this review cycle (absent on legacy reviews). */
  observations?: Observation[];
  status: ReviewStatus;
  startedAt: string;
  updatedAt: string;
  /** Append-only history (TODO 67/J4): superseded reviews stay for audit, gates pick active ones. */
  superseded?: boolean;
  supersededAt?: string;
  supersededBy?: string;
  supersededReason?: string;
  questionsRevision?: number;
  feasibilityHash?: string;
  conditionsHash?: string;
}

/**
 * Structured applicability facts (TODO 65 / J1): deterministically derived by the plugin from
 * structured deliverable payloads, the design registry and structured state fields — never from
 * Markdown keywords or reviewer free text.
 */
export interface ApplicabilityFacts {
  schemaVersion: 1;
  requirementId: string;
  workflowVersion: 1 | 2;
  mode: "standard" | "simple";
  requirementType: "normal" | "hotfix";
  stage: Stage;
  reviewStage?: Stage;
  source: "structured" | "legacy-markdown";
  sourceRefs: string[];
  missingStructured: string[];
  factsDigest: string;
  uiRequirement: {
    declared: "yes" | "no" | undefined;
    isUi: boolean;
    applicableKnown: boolean;
    uiElementIds: string[];
    hasFrontendAssetChange: boolean;
    frontendAssetRefs: string[];
  };
  scope: {
    requirementCount: number;
    reqIds: string[];
    inScopeCount: number;
    outOfScopeCount: number;
    notDoByAngleCount: number;
    openChangeRequest?: string;
  };
  contracts: {
    ifCount: number;
    fieldCount: number;
    frameCount: number;
    uiCount: number;
    total: number;
    entryIds: string[];
    from: "registry" | "design-graph" | "structured-payload" | "none";
    digest: string;
  };
  nfr: {
    mode: "legacy" | "zero" | "some" | "unknown";
    confirmed: boolean;
    zeroConfirmed: boolean;
    applicableCount: number;
    evidenceIndicatorsCount: number;
    recordHash?: string;
    priorityConfirmed?: boolean;
  };
  asyncLifecycle: {
    declared: boolean;
    refs: string[];
    known: boolean;
  };
  buildToolchain: {
    declared: boolean;
    hasBuildScript: boolean;
    hasLockfile: boolean;
    refs: string[];
  };
  manualReview: {
    requiredCount: number;
    acceptedItems: string[];
    allAccepted: boolean;
  };
  improvements: { count: number; gaAnalysisKind?: "analyst" | "failed_recorded" | "no-findings" };
  availability: {
    hasPersistence: boolean;
    hasExternalInterface: boolean;
    hasConcurrency: boolean;
    reliabilityApplicable?: boolean;
  };
  unknownFacts: string[];
}

export type VerifyScope = "targeted" | "global";

/** Evidence purpose (Evidence v2): `kind` keeps the historical slot name; purpose is the semantic use. */
export type EvidencePurpose =
  | "build"
  | "unit"
  | "functional"
  | "test"
  | "lint"
  | "nfr"
  | "smoke"
  | "targeted"
  | "environment"
  | "mutation";

/** Run phase: `pre-fix` is red-green red-light evidence; `baseline`/`after` are defect NFR comparisons. */
export type VerifyPhase = "pre-fix" | "baseline" | "after";
export type ExecutionSource = "developer" | "tester" | "lead" | "human" | "unknown";
export type RerunCategory = "environment" | "config" | "service-not-started" | "test-instability";
export type EvidenceFormat = "auto" | "junit" | "json" | "tap" | "pytest" | "go-test-json" | "none";

export interface ParsedCase {
  id: string;
  name: string;
  status: "passed" | "failed" | "skipped";
  durationMs?: number;
  file?: string;
  failureMessage?: string;
}

export interface ParsedEvidence {
  format: "junit" | "json" | "tap" | "pytest" | "go-test-json";
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  cases: ParsedCase[];
  truncated?: boolean;
  reliable: boolean;
  parseIssues: string[];
  parsedAt: string;
  phases?: Array<{ slot: string; status: "passed" | "failed" | "skipped"; suite?: string }>;
}

export type NfrAggregate = "mean" | "p95" | "p99" | "max" | "min" | "sum" | "ratio" | "count";

export interface NfrThreshold {
  operator: "<" | "<=" | ">" | ">=" | "==";
  value: number;
  unit: string;
}

/** NFR measurement summary stored on state; raw samples/report stay under the evidence directory. */
export interface NfrMeasurementSummary {
  schemaVersion: 1;
  nfrId: string;
  scenario: string;
  metric: string;
  value: number;
  unit: string;
  aggregate: NfrAggregate;
  sampleCount: number;
  threshold: NfrThreshold;
  baselineValue?: number;
  baselineEvidenceId?: string;
  environmentHash: string;
  planHash?: string;
  selfVerdict?: "pass" | "fail";
  computedVerdict?: "pass" | "fail";
  rawPath?: string;
  rawHash?: string;
  failureCount?: number;
}

export interface EvidenceActor {
  role?: Role | string;
  agent?: string;
  sessionID?: string;
  source: ExecutionSource;
}

export interface EvidenceExecutionContext {
  stage?: Stage;
  commandSlot?: string;
  source: "req_verify" | "baseline" | "imported";
  sessionID?: string;
  attempt?: number;
  rerunReason?: string;
}

export interface EvidenceEnvironment {
  os?: string;
  arch?: string;
  runtime?: string;
  runtimeVersion?: string;
  toolVersions?: Record<string, string>;
  depsHash?: string;
  scriptHash?: string;
  loadParams?: Record<string, string | number>;
  dataSnapshotHash?: string;
  network?: "offline" | "restricted" | "online" | "unknown";
  summary?: string;
}

export interface EvidenceReuseRecord {
  id: string;
  evidenceIds: string[];
  fromDesignRevision?: string;
  toDesignRevision: string;
  covers: Array<{ kind: "evidence-kind" | "TC" | "NFR" | "design-item" | "slot"; ref: string }>;
  basis: string;
  recordedBy: string;
  recordedAt: string;
  crId?: string;
}

export interface DesignRevision {
  id: string;
  designHash: string;
  packetVersion?: string;
  inputHashes: { clarification?: string; p1?: string; p2?: string; simple?: string };
  designGraphDigest?: string;
  createdAt: string;
  createdBy: string;
  artifactVersions?: Partial<Record<ArtifactKind, number>>;
  supersededAt?: string;
  supersededBy?: string;
}

export interface ImplementationInput {
  id: string;
  designRevision?: string;
  designHash?: string;
  packetVersion?: string;
  testPlanHash?: string;
  baseCommit?: string;
  branch?: string;
  startedAt: string;
  startedBy: string;
  closedAt?: string;
  closedBy?: string;
  closeReason?: "change-request" | "review-rework" | "cancelled";
  crId?: string;
  legacy?: boolean;
}

export interface SmokeEvidenceSummary {
  pageUrl?: string;
  htmlHash?: string;
  htmlBytes?: number;
  assetsRecomputed?: string[];
  assetsAsserted?: string[];
  uiAssertions?: Array<{ id: string; selector: string; visible: boolean; action: string; state: string; result: "ok" | "fail" }>;
  viewport?: { width: number; height: number };
  interactions?: string[];
}

export interface Evidence {
  id: string;
  kind: string;
  command: string;
  exitCode: number;
  durationMs: number;
  at: string;
  logPath: string;
  logHash: string;
  fingerprint: string;
  baseline: boolean;
  summary: string;
  /** Evidence v2 semantic purpose; absent on legacy records (inferred from kind). */
  purpose?: EvidencePurpose;
  phase?: VerifyPhase;
  suite?: string;
  nfrIds?: string[];
  domain?: string;
  scenario?: string;
  testCases?: string[];
  runBy?: EvidenceActor;
  execution?: EvidenceExecutionContext;
  environment?: EvidenceEnvironment;
  environmentHash?: string;
  measurement?: NfrMeasurementSummary;
  parsedSummary?: ParsedEvidence;
  parsedPath?: string;
  attempt?: number;
  rerunReason?: string;
  rerunCategory?: RerunCategory;
  flaky?: boolean;
  flakyCause?: "environment" | "product" | "test-script";
  defectIds?: string[];
  batchId?: string;
  coveredDefects?: string[];
  /** Design/implementation binding (TODO 83). */
  designRevision?: string;
  designHash?: string;
  packetVersion?: string;
  testPlanHash?: string;
  implementationInputId?: string;
  /** Before/after verification fingerprints (TODO 86 compatible). */
  beforeFingerprint?: string;
  afterFingerprint?: string;
  beforeHead?: string;
  afterHead?: string;
  beforeDirty?: boolean;
  afterDirty?: boolean;
  stable?: boolean;
  /** TODO 86/M5: workspace mutation classification observed around the command. */
  workspaceMutation?: {
    files: string[];
    source: string[];
    snapshot: string[];
    generated: string[];
    sourceChanged: boolean;
    snapshotChanged: boolean;
    generatedChanged: boolean;
    classification: "none" | "generated" | "snapshot" | "source" | "mixed";
    headChanged: boolean;
    branchChanged: boolean;
  };
  /** TODO 92: evidence produced outside the sandbox (human-attested) and imported by lead. */
  source?: string;
  external?: {
    trust: "human-attested";
    requestId: string;
    protocolVersion: string;
    behaviorFingerprint: string;
    operator?: string;
    importedAt: string;
    sourceHash: string;
    environment?: Record<string, string>;
    warnings?: string[];
  };
  /** TODO 87/M6: structured runtime contract results parsed from the command output. */
  contractResults?: Array<{
    contractId: string;
    tcIds: string[];
    result: "pass" | "fail";
    producer?: { file?: string; symbol?: string; entry?: string; verified: boolean; tcId?: string };
    carrier?: { kind?: string; file?: string; field?: string; selector?: string; verified: boolean; tcId?: string };
    consumer?: { file?: string; symbol?: string; selector?: string; verified: boolean; tcId?: string };
    carrierKind?: string;
    negative?: Array<{ case: string; tcId: string; result: "pass" | "fail" }>;
    codeFingerprint?: string;
    designRevision?: string;
  }>;
  smoke?: SmokeEvidenceSummary;
  /** Layered regression scope; absent on legacy evidence (inferred from `kind`). */
  scope?: VerifyScope;
  /** Test paths/names passed to the targeted command (targeted scope only). */
  targets?: string[];
  /** Defect this verification was run for, when provided. */
  defectId?: string;
  /** Git commit HEAD when the evidence was recorded (J8/evidence v2); absent on legacy records. */
  gitHead?: string;
  /** Git branch when the evidence was recorded (J8/evidence v2); absent on legacy records. */
  gitBranch?: string;
  /** True when the working tree was dirty while the evidence was recorded (allowed for tests). */
  dirty?: boolean;
  /** Behavior/test/doc fingerprints at generation time (TODO 91, slots mode). */
  fingerprints?: {
    behavior: string;
    test: string;
    doc: string;
    rulesDigest: string;
  };
  /** Canonical verification slot the evidence belongs to. */
  slot?: string;
  /** Change classifier version recorded with the evidence. */
  changeClassVersion?: string;
}

/** Safe read-only command probe result (TODO 93); stored per slot on the state. */
export interface CommandProbeResult {
  slot?: string;
  command: string;
  /** Resolved executable path (or undefined when the command did not resolve). */
  resolvedPath?: string;
  executableExists: boolean;
  probe: "ok" | "best-effort" | "failed" | "skipped" | "timeout";
  probeArg?: string;
  version?: string;
  durationMs: number;
  at: string;
  output?: string;
  error?: string;
  cached?: boolean;
  notes?: string[];
}

/** NFR-ID ledger entry (TODO 52 / H2): IDs are never reused, indicator text may be polished. */
export interface NfrIdLedgerEntry {
  id: string;
  category: string;
  indicatorAliases: string[];
  status: "active" | "retired";
  firstSeenAt: string;
  retiredAt?: string;
  retiredByCr?: string;
}

export interface NfrIdLedger {
  schemaVersion: 1;
  entries: NfrIdLedgerEntry[];
}

export interface DefectNfrScope {
  affectedNfrIds?: string[];
  affectedNfrBasis?: string;
  nfrImpactProposedBy?: Role;
  nfrImpactProposedAt?: string;
  nfrImpactConfirmedBy?: Role;
  nfrImpactConfirmedAt?: string;
  /** Performance/resource regression budget (proposed by developer, confirmed by tester). */
  regressionBudget?: {
    nfrId: string;
    operator: "abs" | "ratio";
    value: number;
    basis: string;
  };
  /** Same-environment baseline evidence (phase=baseline) for performance/resource defects. */
  nfrBaselineEvidenceId?: string;
  nfrAfterEvidenceId?: string;
  executionPathDerived?: boolean;
  expanded?: boolean;
}

export interface RedGreenRecord {
  preFixEvidenceId: string;
  preFixFingerprint: string;
  reproTcId: string;
  reproTestFiles?: string[];
  reproTestHash?: string;
  failureSignature?: string;
  recordedBy?: Role;
  recordedAt?: string;
}

export interface RedGreenException {
  reason: string;
  minimalSteps: string;
  confirmedBy: Role;
  confirmedAt: string;
  humanAcceptedEscalationId?: string;
  residualRisk?: string;
}

export interface Defect {
  id: string;
  title: string;
  severity: Severity;
  status: DefectStatus;
  steps: string;
  expected: string;
  actual: string;
  linkedCase?: string;
  /** Affected NFR scope (TODO 56/H7). */
  nfrScope?: DefectNfrScope;
  affectedNfrIds?: string[];
  affectedNfrBasis?: string;
  /** Red-green evidence chain (TODO 62/I7). */
  redGreen?: RedGreenRecord;
  redGreenException?: RedGreenException;
  /**
   * Regression impact scope supplied on `req_defect(action="fix")`: `local` requires targeted
   * evidence first and then one global run; `global` requires one global run only. Absent on
   * legacy defects means `global`.
   */
  impactScope?: "local" | "global";
  /** Affected test paths/names for a local fix (required when impactScope is `local`). */
  affectedTests?: string[];
  /** Free-text impact analysis for the fix. */
  impactAnalysis?: string;
  /** Fix batch this defect is attached to (TODO 26/14). */
  batchId?: string;
  /** Targeted-only verification timestamp (defect state: local-verified) under batch regression. */
  localVerifiedAt?: string;
  /** Timestamp the batch global evidence covered this defect (defect state: globally-verified). */
  batchGlobalVerifiedAt?: string;
  /**
   * Suggested impact derived from this defect's own fix diff (TODO 16/F5). Suggestion only: a
   * `local` suggestion never takes effect until the developer or tester explicitly confirms it.
   */
  impactSuggestion?: {
    suggestedScope: "local" | "global";
    affectedTests: string[];
    reasons: string[];
    uncertain?: boolean;
    changedFiles?: string[];
    derivedBy?: string;
    derivedAt: string;
  };
  impactConfirmedBy?: string;
  impactConfirmedAt?: string;
  /** Independent confirmation of the execution-path NFR scope (TODO 15/F6). */
  executionPathConfirmedBy?: string;
  executionPathConfirmedAt?: string;
  executionPathConfirmed?: boolean;
  /** Per-defect pre-fix snapshot id (process artifact under .requirements/<id>/cache, TODO 16). */
  snapshotId?: string;
  /** Files changed by this defect's own fix diff (not base..HEAD cumulative). */
  changedFiles?: string[];
  /**
   * Whether the fix touches a critical execution path (performance/资源敏感). When true (or when
   * the requirement declares NFR indicators) a passing post-fix `nfr` evidence is required before
   * the defect can be verified (IMP-0038).
   */
  touchesExecutionPath?: boolean;
  raisedBy: Role;
  raisedAt: string;
  fixedBy?: string;
  fixNote?: string;
  fixedAt?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  /** Dispute raised by the developer/lead on a defect (TODO 72/J11). */
  disputed?: { by: Role; at: string; note: string };
  /** Second judgment required for blocker/disputed defects before tester verify/reject (TODO 72). */
  secondJudgment?: {
    kind: "human-acceptance" | "quality-review";
    escalationId?: string;
    confirmationId?: string;
    by: string;
    at: string;
    note: string;
  };
}

export interface ChangeRequest {
  id: string;
  description: string;
  impact: ChangeImpact;
  requirementIds: string[];
  status: "open" | "closed";
  openedAt: string;
  closedAt?: string;
  note?: string;
  /** Append-only supersede chain (TODO 67/J4). */
  reportedImpact?: ChangeImpact;
  effectiveImpact?: ChangeImpact;
  /** Source guard captured when a CR opens (TODO 26/F10): wording shortcut only while unchanged. */
  guard?: import("./change-batch.js").ChangeRequestGuard;
  supersededPacketVersion?: number;
  packetVersionAfter?: number;
  packetChange?: PacketChangeAssessment;
  affectedDomains?: PacketChangeDomain[];
  resumeStage?: Stage;
  supersededArtifacts?: Array<{ kind: ArtifactKind; version: number; sha256: string; supersededAt: string }>;
  supersededReviewRounds?: Array<{ stage: Stage; round: number; supersededAt: string }>;
}

export interface Escalation {
  id: string;
  topic: string;
  context: string;
  options: string[];
  status: "open" | "resolved";
  decision?: string;
  note?: string;
  /**
   * Structured disposition of the resolved ruling: `cancel` is the only value that cancels the
   * requirement. Absent (legacy state files) means `continue`; free-text `decision` never drives
   * the requirement status.
   */
  requirementAction?: "continue" | "cancel";
  /**
   * Items the human ruling explicitly accepted/waived when resolving this escalation (for example
   * uncovered/unautomated test items or manual-walkthrough risks). Absent/empty (legacy state) means
   * nothing was explicitly accepted, so gates keep blocking on those items.
   */
  acceptedItems?: string[];
  /**
   * Canonical acceptance keys derived from `acceptedItems` (structured matching). Absent on legacy
   * states: canonicalized on the fly from `acceptedItems`.
   */
  acceptedItemKeys?: string[];
  /** Confirmation chain (J2): one-time plugin-issued confirmation consumed for this ruling. */
  confirmationId?: string;
  confirmationSource?: ConfirmationSource;
  confirmationTrust?: ConfirmationTrust;
  confirmedBy?: string;
  highRisk?: boolean;
  openedAt: string;
  resolvedAt?: string;
}

export interface AutoDriveState {
  enabled: boolean;
  paused: boolean;
  continuations: number;
  noProgressCount: number;
  lastRevision: number;
  lastStage: Stage | "";
  /** Per-stage continuation budget (TODO 72/J11); reset when the stage changes. */
  stageContinuations?: number;
  /** Stage the stageContinuations counter belongs to. */
  stage?: Stage | "";
  pauseReason?: "total-budget" | "stage-budget" | "no-progress" | "manual" | "";
}

/**
 * Verification command slots configured through `req_config`. `smoke` is the real-entry UI smoke
 * command (HTTP page + referenced static assets + headless browser render/interaction); its
 * evidence is recorded with `kind: "smoke"`.
 */
export type VerificationCommandName =
  | "build"
  | "unit"
  | "functional"
  | "lint"
  | "nfr"
  | "smoke"
  | "targeted"
  | "environment"
  | "mutation";

export interface RequirementConfig {
  commands: Record<string, string>;
  autoDetected: boolean;
  /** OPT-01 deliverable format policy (`auto` default keeps legacy Markdown working). */
  artifactFormat?: "auto" | "structured" | "markdown";
  /** OPT-01 migration warning policy for legacy deliverables without a structured block. */
  artifactLegacyWarning?: "off" | "warn" | "error";
  /** Baseline deferred targets declared before development starts (TODO 94). */
  baselineDeferred?: DeferredBaselineTarget[];
  /**
   * Operator-only confirmation policy (J2). `requireHost=true` makes host-UI confirmations
   * mandatory (missing UserQuestions capability fails closed with ERR-CONF-004/007).
   */
  confirmations?: { requireHost?: boolean };
  /** Structured test result format policy (OPT-07); default `auto`. */
  evidenceFormat?: EvidenceFormat;
  /** Per-slot format override (e.g. `{ functional: "junit" }`). */
  evidenceFormats?: Record<string, EvidenceFormat>;
  /** Aggregate proof: `functional` may include build/unit only when declared here AND proven by structured phases. */
  aggregates?: Record<string, { includes: Array<"build" | "unit">; proof: "structured" }>;
  /** Presentation detail of NFR risk-domain guidance only (`full` default); never relaxes gates. */
  nfrGuidance?: "full" | "compact";
  /** TODO 92: smoke refresh handoff settings (validated before write). */
  smokeSettings?: {
    url?: string;
    port?: number;
    startCommand?: string;
    stopCommand?: string;
    readyTimeoutMs?: number;
    env?: Record<string, string>;
    browserPath?: string;
    browserChannel?: string;
    interaction?: string;
  };
}

/** Baseline-deferred target declaration (TODO 94 §3.4). */
export interface DeferredBaselineTarget {
  command: string;
  targets: string[];
  reason: string;
  createdBy?: string;
}

export interface DeferredBaselineRecord extends DeferredBaselineTarget {
  status: "pending" | "created" | "verified" | "missing";
  missingTargetsAtBaseline: string[];
  declaredAt: string;
  promotedAt?: string;
  verifiedAt?: string;
  evidenceId?: string;
}

/** Hotfix authorization record (TODO 71; J2 confirmation chain may replace/extend this). */
export interface HotfixAuthorization {
  confirmationId: string;
  source: "plugin-ask" | "lead-attested";
  trustLevel: "host-ui-answered" | "lead-attested";
  confirmedBy: string;
  confirmedAt: string;
  questionId?: string;
}

export interface GaAnalysisAttempt {
  attempt: number;
  at: string;
  by: string;
  source: "analyst" | "lead-recorded";
  outcome: "submitted" | "empty" | "failed";
  error?: string;
  materialDigest?: string;
  materialVersion?: string;
}

export interface GaAnalysis {
  status: "pending" | "completed" | "failed_recorded";
  submittedAt?: string;
  itemIds: string[];
  attempts: number;
  rationale?: string;
  materialDigest?: string;
  failure?: {
    kind: "analyst-unavailable" | "analyst-failed" | "timeout" | "validation-failed" | "other";
    error: string;
    recordedBy: string;
    at: string;
    confirmationId?: string;
  };
  fallbackPending?: boolean;
  fallbackItemIds?: string[];
  noFindingsBasis?: {
    rationale: string;
    materialDigest: string;
    materialVersion?: string;
    questionsScreened?: number;
  };
}

export interface BaselineCaseFailure {
  name: string;
  tcId?: string;
  status: "failed" | "error" | "skipped" | "unknown";
  signature: string;
  failureMessage?: string;
}

/** One baseline command result together with its triage disposition (IMP-0027). */
export interface BaselineFailure {
  name: string;
  exitCode: number;
  /** True when the operator explicitly annotated this failure as expected/config error. */
  expected: boolean;
  reason?: string;
  /** Structured per-case failures from the baseline output (OPT-07 / TODO 64); absent on legacy states. */
  cases?: BaselineCaseFailure[];
  structured?: boolean;
}

/**
 * Baseline triage recorded by `req_dev_start` (IMP-0027): verification commands were checked for
 * resolvability before running, and every non-zero baseline result was either explicitly annotated
 * as expected/config error or leaves `completed=false` (which blocks the development gate).
 */
export interface BaselineTriage {
  completed: boolean;
  configOk: boolean;
  failures: BaselineFailure[];
  reason?: string;
  triagedAt?: string;
  /** Baseline-deferred commands (TODO 94); absent on legacy states. */
  deferred?: DeferredBaselineRecord[];
  /** CR re-open round reused the recorded baseline instead of re-running it (M7). */
  reusedFromRound?: string;
}

export interface VerificationSummary {
  mode: "independent" | "evidence-summary";
  scope: string[];
  authorizationEscalationId?: string;
  acceptedItems?: string[];
  residualRisks: string[];
  declaredAt?: string;
  declaredBy?: Role;
}

// ------------------------------------------------------- test design isolation (TODO 44/46)
export type TestDesignIsolation = "enforced" | "legacy";
export type TestDesignPhase = "design-isolation" | "test-implementation";

export interface AssignmentToolPolicySnapshot {
  version: number;
  inheritedAllow: string[];
  inheritedBlocked: string[];
  pluginAllow: string[];
  pluginArtifactKinds?: Record<string, string[]>;
  visibleTools: string[];
  policyDigest: string;
  attestation: "plugin-applied-host-tool-policy";
  applyAt: "agent-created" | "preset-restore" | "open-assignment" | "create-agent-setup";
  appliedAt: string;
  baselineVisibleTools?: string[];
}

export interface TestDesignAssignment {
  assignmentId: string;
  requirementId: string;
  kind: "design-isolation" | "test-implementation";
  stage: Stage;
  role: "req-tester";
  preset: "requirement-tester";
  toolPolicy: AssignmentToolPolicySnapshot;
  basisHash: string;
  inputsDigest?: string;
  status: "active" | "closed" | "aborted";
  openedBy: string;
  openedAt: string;
  sessionID?: string;
  boundAt?: string;
  strategyAppliedAt?: string;
  lastActivityAt?: string;
  closedAt?: string;
  closedReason?: "frozen" | "reopened" | "cancelled" | "error";
  exitVerified?: boolean;
  exitAt?: string;
  exitNote?: string;
}

export interface TestPlanReopen {
  at: string;
  by: string;
  reason: string;
  previousFrozenHash: string;
  previousVersion: number;
  previousAssignmentId?: string;
  newAssignmentId?: string;
}

export interface TestBasisDelivery {
  assignmentId: string;
  sessionID: string;
  stage: Stage;
  role: Role;
  basisHash: string;
  digest: string;
  sources: string[];
  pageChars: number;
  totalParts: number;
  partsRead: number[];
  firstDeliveredAt: string;
  lastDeliveredAt: string;
}

export interface TestDesignIsolationFallback {
  escalationId: string;
  acceptedItem: "test-design:isolation-unavailable";
  at: string;
  by: string;
}

// ------------------------------------------------------- NFR applicability challenge (TODO 50)
export type NfrApplicabilityMode = "enforced" | "legacy";
export type NfrApplicabilityStatus = "applicable" | "inapplicable";
export type NfrPriority = "release-blocker" | "required" | "observational";
export type NfrEvidenceMode = "automated" | "review";
export type NfrChallengeProfile = "full" | "sampled";

export interface NfrApplicabilityPilot {
  mode: "full" | "sampled-pilot";
  reportId?: string;
  reportDigest?: string;
  approvedBy?: string;
  approvedAt?: string;
  cohort?: { from?: string; requirementIds?: string[] };
  samplePolicy?: { minPerRequirement?: number; mustIncludePrecheckHits?: boolean; riskStratified?: boolean };
  startedAt?: string;
  endedAt?: string;
}

export interface NfrApplicabilityRow {
  category: string;
  status: NfrApplicabilityStatus;
  impactSurface?: string;
  basisRefs?: string[];
  rationale: string;
  falsificationTrigger?: string;
  priority?: NfrPriority;
  challenge?: {
    verdict: "upheld" | "overturned";
    questionId?: string;
    question: string;
    answer: string;
    reason: string;
    challengedBy: Role;
    challengedAt: string;
  };
  nfrId?: string;
}

export interface NfrApplicabilityMetricRow {
  category: string;
  indicator: string;
  targetValue: string;
  measureMethod: string;
  designMeasure?: string;
  evidenceMode: NfrEvidenceMode;
  basisRefs?: string[];
  nfrId?: string;
}

export interface NfrChallengeRecord {
  category: string;
  questionId?: string;
  question: string;
  answer: string;
  verdict: "upheld" | "overturned";
  reason: string;
  challengedBy: Role;
  challengedAt: string;
  artifactHash: string;
}

export interface NfrApplicabilityConfirmation {
  confirmedBy: Role;
  confirmedAt: string;
  artifactKind: "clarification" | "simple-design";
  artifactHash: string;
  artifactVersion: number;
  schemaVersion: 1;
  mode: "zero" | "some";
  applicabilityConfirmed: boolean;
  priorityConfirmed: boolean;
}

export interface NfrPrecheckTrigger {
  feature: string;
  label: string;
  source: string;
  strength: "structured" | "keyword";
  presumedCategories: string[];
  evidence: string;
}

export interface NfrPrecheckResult {
  triggers: NfrPrecheckTrigger[];
  presumedCategories: string[];
  ignoredSignals: Array<{ feature: string; reason: string }>;
}

export interface NfrApplicabilityDecision {
  mode: "zero" | "some" | "legacy";
  sourceMode: "standard" | "simple";
  rows: NfrApplicabilityRow[];
  metrics: NfrApplicabilityMetricRow[];
  challenges: NfrChallengeRecord[];
  zeroApplicability: boolean;
  indicators: string[];
  evidenceIndicators: string[];
  precheck: NfrPrecheckResult;
  blockers: string[];
  warnings: string[];
}

export interface NfrApplicabilityRecord {
  schemaVersion: 1;
  sourceMode: "standard" | "simple";
  artifactKind: "clarification" | "simple-design";
  artifactHash: string;
  artifactVersion: number;
  mode: "zero" | "some";
  challengeProfile: NfrChallengeProfile;
  sampleAudit?: {
    sampledCategories: string[];
    policy: string;
    excludedCategories: string[];
    reason: string;
    precheckHitCovered: boolean;
  };
  pilot?: { mode: "sampled-pilot"; reportId: string; reportDigest: string };
  rows: NfrApplicabilityRow[];
  metrics: NfrApplicabilityMetricRow[];
  precheck: NfrPrecheckResult;
  challenges: NfrChallengeRecord[];
  confirmation: NfrApplicabilityConfirmation;
  status: "confirmed" | "invalidated";
  confirmedAt: string;
  invalidatedAt?: string;
  invalidatedReason?: string;
}

export interface RequirementState {
  schemaVersion: number;
  id: string;
  title: string;
  description: string;
  type: RequirementType;
  /**
   * Workflow rule version recorded at creation: 2 for new requirements, absent/1 for in-flight
   * legacy requirements (mapped to 1 by `workflowVersionOf`). See `workflow-version.ts`.
   */
  workflowVersion?: 1 | 2;
  /** Execution mode; absent means `standard` for states created before this field existed. */
  mode?: ExecutionMode;
  /**
   * Acceptance reference mode: new requirements are `structured` (documents must carry the
   * `接受项键` column / explicit keys); absent/legacy means legacy derivation with warnings.
   * Matching is exact in both modes.
   */
  escalationRefMode?: "legacy" | "structured";
  proposer: string;
  controlDir: string;
  codeDir: string;
  branch: string;
  baseCommit?: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  stage: Stage;
  status: "active" | "delivered" | "cancelled";
  /**
   * Legacy compatibility field derived from the open questions/escalations/scope state (see
   * `blocked-on.ts`); services never assign it directly. Old state files may carry it.
   */
  blockedOn: null | "human_question" | "human_scope" | "human_escalation";
  leadSessionID?: string;
  scope: {
    frozen: boolean;
    baselineRequirementIds: string[];
    clarificationHash?: string;
    feasibilityHash?: string;
    conditionsHash?: string;
    questionsRevision?: number;
    pendingQuestionChanges?: string[];
    staleReason?: string;
    confirmedAt?: string;
    confirmedBy?: string;
    feasibilityConditionsAccepted?: boolean;
    conditionsConfirmedAt?: string;
    confirmationId?: string;
    conditionsConfirmationId?: string;
    confirmationSource?: ConfirmationSource;
    confirmationTrust?: ConfirmationTrust;
    packetVersion?: number;
    packetSemanticHash?: string;
    packetHash?: string;
  };
  /** Question-set revision (TODO 73/K1); absent on legacy states maps to 0. */
  questionsRevision?: number;
  /** Persistent monotonic ID/version counters (TODO 67/J4). */
  counters?: IdCounters;
  /** Append-only artifact history per kind (TODO 67/J4). */
  artifactHistory?: Partial<Record<ArtifactKind, ArtifactRecord[]>>;
  /** Hotfix authorization (TODO 71/J10). */
  hotfixAuthorization?: HotfixAuthorization;
  /** Plugin-issued confirmation records (J2); append-only, one-time consumption. */
  confirmations?: ConfirmationRecord[];
  /** Frozen clarification packet record (K2): current version pointer + append-only history. */
  clarificationPacket?: ClarificationPacketRecord;
  /** Append-only compiled packet snapshots (K2/K11). */
  clarificationPackets?: ClarificationPacket[];
  /** Append-only GA analysis attempts (J5). */
  gaAnalysisAttempts?: GaAnalysisAttempt[];
  feasibility: {
    verdict?: "feasible" | "conditional" | "not_feasible";
    conditions: string[];
    confirmedByReviewer: boolean;
  };
  artifacts: Partial<Record<ArtifactKind, ArtifactRecord>>;
  questions: Question[];
  reviews: ReviewCycle[];
  /** Latest review-input delivery per (stage, reviewer); absent until a reviewer fetches material. */
  reviewInputs?: ReviewInputDelivery[];
  /** TODO 24 / OPT-06: recent reviewer scoped-query audit entries (last 200, redacted + truncated). */
  reviewQueries?: Array<{
    at: string;
    stage: Stage;
    reviewer: Role;
    path: string;
    pathLength?: number;
    startLine?: number;
    endLine?: number;
    search?: string;
    searchLength?: number;
    resultLines: number;
    denied: boolean;
    reason?: string;
  }>;
  defects: Defect[];
  evidence: Evidence[];
  changes: ChangeRequest[];
  escalations: Escalation[];
  config: RequirementConfig;
  /** Baseline command self-check + triage; absent on legacy states means "not triaged". */
  baselineTriage?: BaselineTriage;
  developmentStartedAt?: string;
  codeFingerprint?: string;
  testCodeFingerprint?: string;
  /**
   * Evidence fingerprint mode (TODO 91): `slots` = behavior/test/doc fingerprints per slot (new
   * requirements); absent/`legacy` keeps the old whole-repository codeFingerprint comparison.
   */
  changeFingerprintMode?: "legacy" | "slots";
  /** Operator-only change classification overrides (never written by AI tools). */
  changeClasses?: { runtimePaths?: string[] };
  /** Protocol id→version recorded at creation (TODO 88); absent on legacy requirements. */
  protocolVersions?: Record<string, string>;
  /** Latest safe command probe per slot (TODO 93); absent until a probe runs. */
  commandProbes?: Record<string, CommandProbeResult>;
  /** NFR-ID ledger (TODO 52); absent on legacy states = legacy indicator matching. */
  nfrIdLedger?: NfrIdLedger;
  /** Test design isolation (TODO 44/46); absent = legacy. Written as `enforced` for new requirements. */
  testDesignIsolation?: TestDesignIsolation;
  testDesignPhase?: TestDesignPhase;
  testDesignAssignmentId?: string;
  testDesignAssignments?: TestDesignAssignment[];
  testPlanFrozenHash?: string;
  testPlanFrozenAt?: string;
  testPlanFrozenBy?: Role;
  testPlanFrozenAssignmentId?: string;
  testPlanFrozenVersion?: number;
  testPlanFrozenBasisHash?: string;
  testPlanFrozenCatalogDigest?: string;
  testPlanFrozenTdpIds?: string[];
  testPlanFrozenTcIds?: string[];
  testPlanReopens?: TestPlanReopen[];
  testBasisDeliveries?: TestBasisDelivery[];
  testDesignIsolationFallback?: TestDesignIsolationFallback;
  testDesignLeftShift?: boolean;
  /** Policy snapshot captured at creation (TODO 49): later host config changes do not affect it. */
  testDesignLeftShiftPolicy?: "off" | "risk";
  /** Requirement-level policy profile (TODO 18/28); absent = host config or `strict`. */
  policy?: import("./policy.js").RequirementPolicy;
  /** Change batches (TODO 26/14): absent on legacy states, synthesized read-only when needed. */
  changeBatches?: import("./change-batch.js").ChangeBatch[];
  /** Auto-rendered defect regression report (TODO 17/F8): hash+version of the generated section. */
  defectReportRenderHash?: string;
  defectReportVersion?: number;
  defectReportRender?: {
    artifactHash?: string;
    sectionHash: string;
    renderHash: string;
    version: number;
    at: string;
  };
  /** NFR applicability challenge mode (TODO 50); absent = legacy. Written `enforced` for new requirements. */
  nfrApplicabilityMode?: NfrApplicabilityMode;
  nfrApplicability?: NfrApplicabilityRecord;
  nfrApplicabilityPilot?: NfrApplicabilityPilot;
  nfrCostMetrics?: { events: number; lastEventAt?: string };
  gaAnalysis: GaAnalysis;
  autoDrive: AutoDriveState;
  /** Evidence v2 policy (TODO 51/54/58/59): new requirements are `v2`; absent = legacy. */
  evidencePolicy?: { mode: "legacy" | "v2"; effectiveAt?: string; authorizedBy?: string; escalationId?: string };
  /** Design/implementation binding mode (TODO 83); new requirements are `enforced`. */
  designConsistencyMode?: "legacy" | "enforced";
  /** TODO 87/M6: require runtime contract results (REQ_CONTRACT_RESULT) for every contract node. */
  contractRuntimeMode?: "legacy" | "enforced";
  /** TODO 85/M4: require captured HTML asset recomputation + per-UI-element assertions (new UI reqs). */
  smokeUiMode?: "legacy" | "enforced";
  /** TODO 84/M2/M8: content-level reconciliation + implementation matrix enforcement. */
  implementationMatrixMode?: "legacy" | "enforced";
  /** TODO 84/M8: structured implementation deviations approved by the code-review reviewer. */
  designDeviations?: Array<{
    designItem: string;
    actual?: string;
    replacement?: string;
    reason?: string;
    approved?: boolean;
    reviewer?: string;
    approvedAt?: string;
  }>;
  /** TODO 92: external true-render evidence refresh requests / capability gaps / capability probe. */
  externalEvidenceRequests?: import("./external-evidence.js").EvidenceRefreshRequest[];
  evidenceGaps?: import("./external-evidence.js").EvidenceGapDraft[];
  capabilities?: import("./capabilities.js").CapabilityReport;
  /** TODO 92: smoke settings (url/port/startCommand/browserPath/...). */
  /** stored under config.smokeSettings */
  designRevisions?: DesignRevision[];
  activeDesignRevision?: string;
  implementationInputs?: ImplementationInput[];
  activeImplementationInput?: string;
  evidenceReuse?: EvidenceReuseRecord[];
  verificationSummary?: VerificationSummary;
  history: Array<{
    at: string;
    from: Stage | "";
    to: Stage | "";
    actor: string;
    reason: string;
  }>;
}

export interface ImprovementItem {
  id: string;
  genericTitle: string;
  stage: string;
  category: string;
  genericPattern: string;
  rootCause: string;
  recommendation: string;
  target: string;
  priority: "P0" | "P1" | "P2";
  maxSeverity: Severity;
  occurrences: number;
  sourceCount: number;
  /** Distinct source requirement ids that contributed to this item (legacy items may omit it). */
  sourceIds?: string[];
  firstSeen: string;
  lastSeen: string;
  status: ImprovementStatus;
  regressionOf: string | null;
  notes?: string;
  owner?: string;
}

export interface ImprovementIndex {
  schemaVersion: 1;
  updatedAt: string;
  items: ImprovementItem[];
}

export interface ImprovementSubmission {
  genericTitle: string;
  stage: string;
  category: string;
  genericPattern: string;
  rootCause: string;
  recommendation: string;
  target: string;
  priority?: "P0" | "P1" | "P2";
  maxSeverity?: Severity;
  occurrences?: number;
  /** 与已有改进项同属一个通用模式时合并到该 ID（如 IMP-0001），不新建条目。 */
  mergeInto?: string;
}
