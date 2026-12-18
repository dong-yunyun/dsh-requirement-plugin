/**
 * Structured deliverable model (TODO 19 / OPT-01). Types, version constants and shape checks only.
 *
 * A deliverable Markdown file may carry one fenced `json req-artifact` block:
 *   ```json req-artifact
 *   {"schemaVersion":1,"kind":"<kind>","payload":{...}}
 *   ```
 * The payload carries the machine-checked fields of the deliverable; the Markdown body remains
 * the human-readable rendering and must stay semantically consistent with it.
 */
import type { ArtifactKind } from "./types.js";

export const ARTIFACT_SCHEMA_VERSION = 1 as const;
export const ARTIFACT_BLOCK_FENCE = "req-artifact";

export interface StructuredEnvelope<K extends ArtifactKind = ArtifactKind> {
  schemaVersion: 1;
  kind: K;
  payload: ArtifactPayloadMap[K];
}

export interface RequirementRow {
  id: string;
  description: string;
  acceptance: string;
  priority: string;
}

export interface AcceptanceSemanticsRow {
  reqId: string;
  entry: string;
  boundary: string;
  counterexample: string;
  thresholdOwner: string;
  /** K8: acceptance-semantics provenance (proposer / existing-contract / reviewer) + credential. */
  source?: string;
  sourceRef?: string;
}

export interface ConstraintRow {
  constraint: string;
  classification: "继承自基线" | "新增" | "待定" | string;
  source: string;
  acceptanceKey?: string;
}

export interface NfrRow {
  nfrId?: string;
  category: string;
  indicator?: string;
  target?: string;
  measure?: string;
  applicability: string;
  priority?: string;
  response?: string;
}

export interface OutOfScopeRow {
  item: string;
  reason?: string;
}

export interface CandidateRow {
  name: string;
  decision: "做" | "不做" | "下期" | string;
  reason: string;
  refs: string[] | string;
}

export interface AngleRow {
  id: string;
  conclusion: string;
  question?: string;
}

export interface AngleNotDoRow {
  angle: string;
  text: string;
  reason?: string;
}

export interface UiElementRow {
  id: string;
  region: string;
  requiredElements: string;
  states: string;
  path: string;
  viewport: string;
}

export interface UiStateRow {
  state: string;
  trigger: string;
  appearance: string;
  action: string;
  nextState: string;
}

export interface UiMappingRow {
  id: string;
  area: string;
  selector: string;
  file: string;
  field: string;
  state: string;
}

export interface DeliveryFileRow {
  path: string;
  responsibility: string;
  elements: string;
}

export interface ContractRow {
  id: string;
  kind: "IF" | "FIELD" | "FRAME" | "UI" | string;
  name: string;
  producer: string;
  carrier: string;
  consumer: string;
}

export interface BuildToolchainPayload {
  sourceVsCache: string;
  versionLock: string;
  buildScripts: { dir: string; cleanCommand: string } | string;
  networkBoundary: string;
  ignoreRulesAndDocs: string;
}

export interface ChangeImpactRow {
  target: string;
  before: string;
  after: string;
  compatibility: "兼容" | "破坏" | string;
  testsToUpdate: string;
}

export interface ClarificationPayload {
  title?: string;
  isUiRequirement?: boolean;
  background?: string;
  requirements: RequirementRow[];
  outOfScope: OutOfScopeRow[];
  candidates?: CandidateRow[];
  angles?: AngleRow[];
  angleNotDo?: AngleNotDoRow[];
  acceptanceSemantics: AcceptanceSemanticsRow[];
  constraints: ConstraintRow[];
  nfr: NfrRow[];
  techStack: {
    confirmedByRequester: boolean;
    summary: string;
    confirmedBy?: string;
    confirmedAt?: string;
    /** J3: answered question + selected option + plugin confirmation record (v2). */
    questionId?: string;
    optionId?: string;
    confirmationId?: string;
  };
  prototype?: string;
  assumptions?: string[];
  rangeInScope?: string[];
  freezeStatement?: string;
  ui?: { wireframe: string; elements: UiElementRow[] };
  changeImpact?: ChangeImpactRow[];
}

export interface FeasibilityPayload {
  verdict: "feasible" | "conditional" | "not_feasible" | string;
  conditions: string[];
  rationale?: string;
}

export interface P1NfrDesignRow {
  nfrId?: string;
  category?: string;
  indicator?: string;
  response: string;
  verification: string;
  module?: string;
  degradation?: string;
  tradeoff?: string;
}

export interface DesignP1Payload {
  title?: string;
  fps: Array<{ id: string; req: string; name?: string; description?: string; acceptance?: string }>;
  tps: Array<{
    id: string;
    fp: string;
    description?: string;
    precondition?: string;
    steps?: string;
    expected?: string;
  }>;
  constraints: ConstraintRow[];
  changeImpact?: ChangeImpactRow[];
  nfrDesign: P1NfrDesignRow[];
  reliability?: string;
  dfx?: string;
  stateTransitions?: Array<{
    current: string;
    event: string;
    guard: string;
    next: string;
    action: string;
  }>;
  ui?: { wireframe: string; stateMatrix: UiStateRow[] };
  reliabilityDesign?: string;
  impactAnalysis?: string;
  reuseAnalysis?: string;
}

export interface DesignP2Payload {
  title?: string;
  mods: Array<{ id: string; path: string; fp: string; responsibility?: string }>;
  ifs: Array<{
    id: string;
    module: string;
    signature: string;
    input: string;
    output: string;
    errorCodes: string;
  }>;
  wbs: Array<{ id: string; module: string; cover?: string; method?: string; expected?: string; description?: string }>;
  dtcs: Array<{
    id: string;
    tp: string;
    precondition?: string;
    steps?: string;
    expected?: string;
    description?: string;
  }>;
  contracts: ContractRow[];
  uiMapping: UiMappingRow[];
  deliveryFiles: DeliveryFileRow[];
  constraints: ConstraintRow[];
  changeImpact?: ChangeImpactRow[];
  nfrImplementation?: Array<{
    nfrId: string;
    indicator?: string;
    implementation: string;
    location?: string;
    interfaceConfig?: string;
    degradation?: string;
    verification?: string;
  }>;
  buildToolchain: BuildToolchainPayload;
  impactAnalysis?: string;
  reuseDesign?: string;
  detailedFlow?: string;
  stateRefinement?: string;
  openIssues?: string;
}

export interface SimpleDesignPayload extends Omit<ClarificationPayload, "ui"> {
  fps: Array<{ id: string; name: string; req: string; tps: string[] | string }>;
  mods: Array<{ id: string; path: string; responsibility: string; entry?: string }>;
  contracts: ContractRow[];
  ui?: {
    wireframe: string;
    elements: UiElementRow[];
    layout: string;
    stateMatrix: UiStateRow[];
    mapping: UiMappingRow[];
    deliveryFiles: DeliveryFileRow[];
  };
  buildToolchain: BuildToolchainPayload;
  changeImpact?: ChangeImpactRow[];
}

export interface TestPlanPayload {
  independentDesign?: string;
  scopeNote?: string;
  difference?: string;
  cases: Array<{
    id: string;
    tp: string;
    req: string;
    type?: string;
    precondition?: string;
    steps?: string;
    expected?: string;
    priority?: string;
    title?: string;
    kind?: string;
  }>;
  designCoverage: Array<{ entryId: string; kind: string; tc: string; assertion: string }>;
  existenceTests: Array<{ entryId: string; expected: string; judge: string; tc: string }>;
  contractWiring: Array<{
    contractId: string;
    producer: string;
    frame: string;
    consumer: string;
    tc: string;
  }>;
  methods?: Array<{ id: string; applicable: string | boolean; tc: string; reason: string }>;
  heuristics?: Array<{
    id: string;
    applicable: string | boolean;
    trigger: string;
    tc: string;
    reason: string;
  }>;
  coverage: Array<{ req: string; acceptance: string; tc: string; evidence: string }>;
  nfrPlan?: Array<{ nfrId?: string; indicator?: string; method: string; tools: string; criteria: string }>;
  exitCriteria: string;
  cleanup: string;
  cleanupRows?: Array<{ resource: string; method: string; assertion: string; tc: string }>;
  asyncLifecycle?: { applicable: boolean; tcs?: string[]; note?: string };
  riskEscalations?: Array<{ item: string; escalationId?: string }>;
  traversalNotes?: string;
}

export interface TestReportPayload {
  summary?: string;
  results: Array<{ tc: string; actual: string; evidence: string; note?: string }>;
  uncovered: Array<{ item: string; reason: string; escalationId: string; key?: string; conclusion?: string }>;
  risks: Array<{ item: string; escalationId?: string; key?: string }>;
  nfrEvidence: Array<{
    nfrId?: string;
    indicator?: string;
    result: string;
    evidenceId: string;
    note?: string;
  }>;
  defects: Array<{
    defectId: string;
    impactScope: "local" | "global" | string;
    targetedEvidence?: string;
    globalEvidence?: string;
    note?: string;
  }>;
  flakyReruns?: Array<{ evidenceId: string; reason: string }>;
  cleanup: string;
  cleanupRows?: Array<{ resource: string; result: string; assertion: string; evidence: string }>;
  asyncLifecycle?: string;
  planActual?: Array<{
    tc: string;
    planned: string;
    actual: string;
    evidence: string;
    escalationId?: string;
    key?: string;
  }>;
  finalVerdict?: string;
}

export interface DevReportPayload {
  changes: Array<{ path: string; purpose: string }>;
  architectureReuse: {
    modules: string;
    dependencyDirection: string;
    reuseList: string;
    newSharedLogic: string;
    duplicateCheck: string;
    tradeoffs: string;
  };
  buildToolchain: BuildToolchainPayload;
  evidenceRefs?: string[];
  deviations?: string[];
  knownIssues?: string;
  selfTest?: string;
  codeFingerprint?: string;
}

export interface AgentsGuidePayload {
  overview?: string;
  architecture?: string;
  entries?: string;
  buildAndTest?: string;
  constraints?: string;
  extensions?: string;
  sections: Array<{ title: string; body: string }>;
  buildToolchain: BuildToolchainPayload;
}

export interface HotfixNotePayload {
  summary: string;
  impact: string;
  rollback: string;
  rootCause?: string;
  reproduction?: string;
  authorization?: string;
  verification?: string;
}

export interface GaPayload {
  version?: string;
  knownLimitations?: string;
}

export interface ArtifactPayloadMap {
  clarification: ClarificationPayload;
  feasibility: FeasibilityPayload;
  "simple-design": SimpleDesignPayload;
  "design-p1": DesignP1Payload;
  "design-p2": DesignP2Payload;
  "dev-report": DevReportPayload;
  "agents-guide": AgentsGuidePayload;
  "test-plan": TestPlanPayload;
  "test-report": TestReportPayload;
  "hotfix-note": HotfixNotePayload;
  ga: GaPayload;
}

export type ArtifactModelMap = { [K in ArtifactKind]: ArtifactPayloadMap[K] };

export const STRUCTURED_ARTIFACT_KINDS: ArtifactKind[] = [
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
  "ga",
];

export const REQUIRED_PAYLOAD_FIELDS: Record<ArtifactKind, string[]> = {
  clarification: [
    "requirements",
    "outOfScope",
    "acceptanceSemantics",
    "constraints",
    "nfr",
    "techStack",
  ],
  feasibility: ["verdict", "conditions"],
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
    "buildToolchain",
  ],
  "design-p1": ["fps", "tps", "constraints", "nfrDesign"],
  "design-p2": [
    "mods",
    "ifs",
    "wbs",
    "dtcs",
    "contracts",
    "uiMapping",
    "deliveryFiles",
    "constraints",
    "buildToolchain",
  ],
  "dev-report": ["changes", "architectureReuse", "buildToolchain"],
  "agents-guide": ["sections", "buildToolchain"],
  "test-plan": [
    "cases",
    "designCoverage",
    "existenceTests",
    "contractWiring",
    "coverage",
    "exitCriteria",
    "cleanup",
  ],
  "test-report": ["results", "uncovered", "nfrEvidence", "defects", "cleanup"],
  "hotfix-note": ["summary", "impact", "rollback"],
  ga: [],
};

const BUILD_TOOLCHAIN_FIELDS = [
  "sourceVsCache",
  "versionLock",
  "buildScripts",
  "networkBoundary",
  "ignoreRulesAndDocs",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function checkBuildToolchain(value: unknown, pathPrefix: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${pathPrefix} 必须是对象`);
    return;
  }
  for (const field of BUILD_TOOLCHAIN_FIELDS) {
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

/**
 * Mechanical payload shape check: required top-level fields, arrays/objects where expected and
 * the build & toolchain element object. Returns human-readable field paths (empty = valid shape).
 */
export function validatePayloadShape(kind: ArtifactKind, payload: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(payload)) {
    return ["payload 必须是 JSON 对象"];
  }
  for (const field of REQUIRED_PAYLOAD_FIELDS[kind] ?? []) {
    if (!(field in payload) || payload[field] === undefined || payload[field] === null) {
      errors.push(`缺少必填字段 payload.${field}`);
    }
  }
  for (const [field, value] of Object.entries(payload)) {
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
      "nfrPlan",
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
