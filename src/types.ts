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
export type FindingStatus = "open" | "closed" | "waived" | "disputed";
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
}

export interface Question {
  id: string;
  text: string;
  why?: string;
  blocking: boolean;
  status: "open" | "answered";
  answer?: string;
  answeredAt?: string;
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
  status: "open" | "disposed";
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
    confirmedAt?: string;
    confirmedBy?: string;
    feasibilityConditionsAccepted?: boolean;
  };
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
