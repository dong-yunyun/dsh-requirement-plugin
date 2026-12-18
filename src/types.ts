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
  /** Append-only history (TODO 67): active records are the current entry; superseded stay archived. */
  status?: "active" | "superseded";
  supersededAt?: string;
  supersededBy?: string;
}

export type QuestionDisposition = "incorporated" | "no-impact" | "superseded";

export interface Question {
  id: string;
  text: string;
  why?: string;
  blocking: boolean;
  status: "open" | "answered";
  answer?: string;
  answeredAt?: string;
  /** Structured disposition required when a question changes after scope freeze (TODO 73/K1). */
  disposition?: QuestionDisposition;
  dispositionNote?: string;
  dispositionBy?: string;
  dispositionConfirmedBy?: string;
  dispositionAt?: string;
  dispositionRefs?: string[];
  confirmationId?: string;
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

export interface Defect {
  id: string;
  title: string;
  severity: Severity;
  status: DefectStatus;
  steps: string;
  expected: string;
  actual: string;
  linkedCase?: string;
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
  | "targeted";

export interface RequirementConfig {
  commands: Record<string, string>;
  autoDetected: boolean;
  /** OPT-01 deliverable format policy (`auto` default keeps legacy Markdown working). */
  artifactFormat?: "auto" | "structured" | "markdown";
  /** OPT-01 migration warning policy for legacy deliverables without a structured block. */
  artifactLegacyWarning?: "off" | "warn" | "error";
  /** Baseline deferred targets declared before development starts (TODO 94). */
  baselineDeferred?: DeferredBaselineTarget[];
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

export interface GaAnalysis {
  status: "pending" | "completed" | "failed_recorded";
  submittedAt?: string;
  itemIds: string[];
  attempts: number;
}

/** One baseline command result together with its triage disposition (IMP-0027). */
export interface BaselineFailure {
  name: string;
  exitCode: number;
  /** True when the operator explicitly annotated this failure as expected/config error. */
  expected: boolean;
  reason?: string;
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
  };
  /** Question-set revision (TODO 73/K1); absent on legacy states maps to 0. */
  questionsRevision?: number;
  /** Persistent monotonic ID/version counters (TODO 67/J4). */
  counters?: IdCounters;
  /** Append-only artifact history per kind (TODO 67/J4). */
  artifactHistory?: Partial<Record<ArtifactKind, ArtifactRecord[]>>;
  /** Hotfix authorization (TODO 71/J10). */
  hotfixAuthorization?: HotfixAuthorization;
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
  gaAnalysis: GaAnalysis;
  autoDrive: AutoDriveState;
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
