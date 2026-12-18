import type {
  ArtifactKind,
  Escalation,
  ExecutionMode,
  RequirementState,
  Severity,
} from "./types.js";
import {
  AMBIGUITY_TERMS,
  DEFAULT_TECH_STACK_DENYLIST,
  NFR_CATEGORIES,
} from "./constants.js";
import type { MarkdownSection, MarkdownTable } from "./util.js";
import {
  executionMode,
  extractIds,
  findSection,
  normalizeTitle,
  parseAllTables,
  parseFirstTable,
  parseSections,
  tableCell as cell,
  tableRows,
} from "./util.js";
import {
  buildDesignRegistry,
  CONTRACT_ENTRY_KINDS,
  designKindOfId,
  entriesOfKinds,
  EXISTENCE_ENTRY_KINDS,
  extractDesignIds,
  isValidDesignId,
  type DesignRegistry,
} from "./design-registry.js";
import {
  checkDtcRow,
  checkIfRow,
  checkModRow,
  checkWbRow,
  type SchemaIssue,
} from "./design-schema.js";
import {
  checkCompatSection,
  checkContractRows,
  checkIfErrorModels,
} from "./design-contracts.js";
import {
  checkOpenQuestions,
  checkP1Dfx,
  checkP1Risks,
  checkP2DetailedFlow,
  checkP2NfrImplementation,
} from "./design-structured.js";
import {
  analyzeStateGraph,
  checkP1P2StateConsistency,
  parseStateDeclarations,
  parseStateTable,
  type StateTransitionRow,
} from "./state-graph.js";
import { checkCodeRefsForDesign, parseCodeRefTables } from "./code-refs.js";
import {
  buildDesignGraph,
  designRegistryFromGraph,
  diffDesignGraphs,
} from "./design-graph.js";
import { readArtifact, evidenceById } from "./store.js";
import {
  checkUiClarification,
  checkUiP1,
  checkUiP2,
  checkUiSimpleDesign,
} from "./ui-validation.js";
import {
  issue,
  pushIssue,
  type IssueCode,
  type ValidationIssue,
} from "./issues.js";
import {
  canonicalAcceptanceKey,
  describeAcceptableKeys,
  effectiveAcceptedKeys,
  escalationAcceptsAnyKey,
  escalationAcceptsKey,
  escalationAcceptsText as matchAcceptsText,
  parseEscalationRef,
} from "./escalation-match.js";
import {
  parseNfrRows,
  nfrMetricTable,
  nfrLedgerIssues,
  NFR_ID_PATTERN,
  type NfrMetricRow,
} from "./nfr-registry.js";
import {
  buildTestPointCatalog,
  extractTdpIds,
  planIdsFromMarkdown,
  tdpConcreteTokens,
} from "./test-points.js";
import { validateOracle } from "./oracle-validate.js";
import {
  testDesignIsolationEnforced,
  testDesignPhaseFor,
} from "./constants.js";
import {
  checkNfrApplicability,
  nfrApplicabilityEnforced,
  nfrApplicabilityPrecheck,
  nfrApplicabilityRecordFor,
  nfrApplicabilityDesignReviewBlockers,
} from "./nfr-applicability.js";
import { testCaseEvidenceBlockers, validateSupplementCases } from "./test-evidence.js";
import { isWorkflowV2 } from "./workflow-version.js";
import { formatEvidenceBlockers, parseStrictOutcome } from "./evidence-model.js";
import {
  independentVerificationBlockers,
  nfrEvidenceBlockers,
  parseNfrReport,
} from "./evidence-gates.js";
import { nfrPlanMetricRows } from "./nfr-evidence.js";
import { parseNfrPlan, planTcIds } from "./nfr-plan.js";
import {
  baselineCasesForSlot,
  classifyFailure,
  hasStructuredBaseline,
  parseDeterminismSection,
  parseReportFailureClasses,
  quarantineBlockers,
  rerunAuditBlockers,
} from "./test-determinism.js";
import {
  getSectionMode,
  matchSections,
  sectionModeForState,
  sectionNodesMatching,
  withSectionMode,
} from "./section-matcher.js";
import {
  artifactFormatPolicy,
  bodyWithoutStructuredParts,
  checkArtifactGeneratedMarker,
  checkArtifactSemanticConsistency,
  legacyFormatPolicyIssue,
} from "./artifact-consistency.js";
import { parseStructuredArtifact } from "./artifact-parse.js";

export { issue, pushIssue };
export type { ValidationIssue };

export interface ValidationResult {
  errors: string[];
  warnings: string[];
  /** Structured issues for migrated rules; legacy rules may still only populate errors/warnings. */
  issues?: ValidationIssue[];
  data?: Record<string, unknown>;
}

function result(): ValidationResult {
  return { errors: [], warnings: [] };
}

/** Merge a design registry's plain errors + structured parse issues + warnings into one result. */
function mergeDesignRegistry(out: ValidationResult, registry: DesignRegistry): void {
  if (registry.errors.length > 0) out.errors.push(...registry.errors);
  if (registry.issues?.length) {
    if (!out.issues) out.issues = [];
    out.issues.push(...registry.issues);
  }
  if (registry.warnings?.length) {
    out.warnings.push(...registry.warnings);
  }
}

/**
 * Emit structured design-schema issues: errors in enforced mode; warnings in legacy mode unless
 * the issue is a safety invariant (illegal path/reference/cycle — `hard`).
 */
function emitSchemaIssues(
  out: ValidationResult,
  issues: SchemaIssue[],
  mode: "legacy" | "enforced",
  defaultWarning = false,
): void {
  if (issues.length === 0) return;
  if (!out.issues) out.issues = [];
  for (const item of issues) {
    const value = issue(item.code, { detail: item.detail }, item.location);
    if (item.severity === "warning" || defaultWarning || (mode === "legacy" && !item.hard)) {
      value.severity = "warning";
    }
    out.issues.push(value);
    if (value.severity === "warning") out.warnings.push(value.message);
    else out.errors.push(value.message);
  }
}

function designSectionBody(markdown: string, names: string[]): string {
  const section = findSection(markdown, names);
  return section?.body ?? "";
}

function structIssuesToSchema(list: Array<{ code: string; detail: string; location?: string; hard?: boolean }>): SchemaIssue[] {
  return list.map((item) => ({
    code: item.code as IssueCode,
    detail: item.detail,
    ...(item.location ? { location: item.location } : {}),
    ...(item.hard ? { hard: true } : {}),
  }));
}

function hasConfigDeclaration(markdown: string): boolean {
  for (const section of parseSections(markdown)) {
    for (const table of parseAllTables(section.body)) {
      if (
        table.headers.some(
          (header) =>
            normalizeTitle(header).includes(normalizeTitle("配置项")) ||
            normalizeTitle(header).includes(normalizeTitle("环境变量")),
        )
      ) {
        return true;
      }
    }
  }
  return /^\s*[-*]?\s*(?:配置项|环境变量)\s*[:：]\s*\S+/m.test(markdown) || /process\.env\.[A-Za-z_][\w]*/.test(markdown);
}

/**
 * Error text for an NFR category outside the standard catalogue.
 *
 * The allowed list is derived from `NFR_CATEGORIES`, so the message can never drift from the
 * catalogue; an author can align the wording in one attempt instead of guessing category names.
 */
function nfrCategoryError(category: string): string {
  return `NFR 类别「${category || "(空)"}」不在标准目录中；允许的类别：${NFR_CATEGORIES.join("、")}。`;
}

function requireSections(
  markdown: string,
  required: Array<{ label: string; aliases?: string[] }>,
  out: ValidationResult,
  codes?: { missing: IssueCode; empty: IssueCode },
): void {
  if (getSectionMode() === "legacy") {
    for (const item of required) {
      const section = findSection(markdown, [item.label, ...(item.aliases ?? [])]);
      if (!section) {
        if (codes) pushIssue(out, codes.missing, { label: item.label });
        else out.errors.push(`缺少章节：${item.label}`);
        continue;
      }
      if (!section.body.trim()) {
        if (codes) pushIssue(out, codes.empty, { label: item.label });
        else out.errors.push(`章节内容为空：${item.label}`);
      }
    }
    return;
  }
  // Enforced mode (new requirements): heading tree matching with numbering/level tolerance,
  // ambiguity diagnostics (ERR-PROTO-010/011), multi-section merging and all missing sections
  // reported in one pass (no fail-fast).
  const specs = required.map((item) => ({
    key: item.label,
    title: item.label,
    aliases: item.aliases,
    multi: ["功能需求", "基线需求"].includes(item.label),
  }));
  const matched = matchSections(markdown, specs, { mode: "enforced" });
  for (const item of required) {
    const result = matched[item.label];
    for (const protoIssue of result?.issues ?? []) {
      if (!out.issues) out.issues = [];
      out.issues.push(protoIssue);
      if (protoIssue.severity === "warning") out.warnings.push(protoIssue.message);
      else out.errors.push(protoIssue.message);
    }
    const matches = result?.matches ?? [];
    if (matches.length === 0) {
      const meta = {
        rule: "sections.required",
        protocol: "artifact.sections",
        protocolVersion: "1.0",
        expected: `## ${item.label}`,
        received: "(缺失)",
        fixExample: `## ${item.label}`,
      };
      if (codes) pushIssue(out, codes.missing, { label: item.label }, undefined, meta);
      else out.errors.push(`缺少章节：${item.label}`);
      continue;
    }
    for (const match of matches) {
      if (!match.node.body.trim()) {
        const meta = {
          rule: "sections.empty",
          protocol: "artifact.sections",
          protocolVersion: "1.0",
          expected: `${match.node.rawTitle} 下填写非空内容（或「不适用：理由」）`,
          received: "(空)",
          fixExample: `## ${item.label}\n\n（填写本章节内容）`,
        };
        if (codes) pushIssue(out, codes.empty, { label: item.label }, undefined, meta);
        else out.errors.push(`章节内容为空：${item.label}`);
      }
    }
  }
}

/** Section titles accepted for the build & toolchain contract (design / dev-report / AGENTS.md). */
const BUILD_TOOLCHAIN_SECTION_NAMES = ["构建与工具链", "构建与工具链约定", "构建、工具链与运行环境"];

/**
 * The five element groups of the build & toolchain contract (IMP-0045 / TODO #10), each checked
 * against the section text. A section that only has a heading or a placeholder word fails every
 * group, so the author cannot satisfy the validator by writing a bare title.
 */
const BUILD_TOOLCHAIN_ELEMENTS: Array<{ label: string; pattern: (text: string) => boolean }> = [
  {
    label:
      "自研源码与可重建依赖/工具链缓存的分界（源码与构建脚本入库；依赖/工具链构建期下载、本地缓存可复用但不入库；缓存/工具链目录只留本地并按忽略规则处理，已入索引用 git rm --cached 移出不删本地缓存）",
    pattern: (text) => {
      // Require a real source-to-repository statement, not just the word 源码 somewhere else in
      // the section (e.g. "清理不删源码"): either a first-party source name, or 源码 on the same
      // line as 入库/版本库/版本控制.
      const sourceTracked =
        /(自研源码|第一方源码|业务源码)/.test(text) ||
        text
          .split(/\r?\n/)
          .some((line) => /源码/.test(line) && /(入库|纳入版本库|版本库|版本控制)/.test(line));
      return (
        sourceTracked &&
        /缓存/.test(text) &&
        /工具链/.test(text) &&
        /(入库|纳入版本库|版本库|版本控制|提交到\s*git)/.test(text) &&
        /(忽略|\.gitignore|info\/exclude|git rm --cached|移出.*索引)/.test(text)
      );
    },
  },
  {
    label:
      "可复现版本锁定（依赖锁文件入库；git 依赖固定到具体 commit 或 tag；工具链固定版本文件如 .nvmrc / rust-toolchain.toml / .tool-versions）",
    pattern: (text) =>
      /(锁文件|lockfile|package-lock|pnpm-lock|yarn\.lock|Cargo\.lock|go\.sum)/i.test(text) &&
      /(git\s*依赖|固定|锁定|commit|提交|标签|tag)/i.test(text) &&
      /(工具链.*(版本|version)|(版本|version).*工具链|版本固定|\.nvmrc|rust-toolchain|\.tool-versions)/i.test(text),
  },
  {
    label:
      "构建脚本目录与缓存清理命令（仓库根 build/ 集中存放构建脚本并入库，提供 build/<script> -Clean 等价清理命令，清理不删源码与锁文件）",
    pattern: (text) =>
      /(构建脚本目录|build\/|build\\|构建脚本.*目录|脚本目录)/i.test(text) &&
      /(清理|clean)/i.test(text),
  },
  {
    label: "网络边界（构建阶段是否需要网络；运行时是否依赖网络单独说明）",
    pattern: (text) =>
      /网络/.test(text) &&
      /(构建阶段|构建期|构建时|构建)/.test(text) &&
      /(运行时|运行期|运行阶段)/.test(text),
  },
  {
    label:
      "忽略规则与构建/开发文档同步（忽略规则覆盖缓存/工具链目录，README.md / AGENTS.md 等文档已更新）",
    pattern: (text) =>
      /(忽略规则|\.gitignore|info\/exclude|忽略模式|忽略条目)/.test(text) &&
      /(文档|README|AGENTS\.md)/.test(text),
  },
];

const BUILD_TOOLCHAIN_PLACEHOLDER = /^(无|暂无|待定|tbd|todo|n\/a|不适用|—|-|…)[。.\s]*$/i;

/**
 * Validate the build & toolchain section contents against the five element groups.
 *
 * `missing` controls the severity when the whole section is absent (`"error"` for dev-report and
 * design/AGENTS deliverables, `"none"` when an upstream `requireSections` already reported it).
 * A present section with placeholder-only content or a missing element group is always an error.
 */
function checkBuildToolchainSection(
  markdown: string,
  label: string,
  sectionLabel: string,
  out: ValidationResult,
  options: {
    missing?: "error" | "warning";
    missingMessage?: string;
    codes?: { missing?: IssueCode; empty?: IssueCode; element?: IssueCode };
  } = {},
): void {
  const section = findSection(markdown, BUILD_TOOLCHAIN_SECTION_NAMES);
  const missingCode = options.codes?.missing ?? "ERR-DSGN-020";
  const emptyCode = options.codes?.empty ?? "ERR-DSGN-021";
  const elementCode = options.codes?.element ?? "ERR-DSGN-022";
  if (!section) {
    if (options.missingMessage) {
      if (options.missing === "error") out.errors.push(options.missingMessage);
      else if (options.missing === "warning") out.warnings.push(options.missingMessage);
      return;
    }
    if (options.missing === "error") {
      pushIssue(out, missingCode, { label, sectionLabel }, "构建与工具链");
    } else if (options.missing === "warning") {
      const value = issue(missingCode, { label, sectionLabel }, "构建与工具链");
      out.warnings.push(value.message);
    }
    return;
  }
  const body = section.body.trim();
  if (!body || BUILD_TOOLCHAIN_PLACEHOLDER.test(body)) {
    pushIssue(out, emptyCode, { label, sectionLabel }, "构建与工具链");
    return;
  }
  // Headings and blockquotes describe the section; the evidence must be in the actual content
  // (bullets/table rows), otherwise deleting every row would still pass on the heading words.
  const text = body
    .split(/\r?\n/)
    .filter((line) => !/^\s*(#{1,6}\s|>)/.test(line))
    .join("\n");
  for (const element of BUILD_TOOLCHAIN_ELEMENTS) {
    if (!element.pattern(text)) {
      pushIssue(out, elementCode, { label, sectionLabel, element: element.label }, "构建与工具链");
    }
  }
}

function requireTable(
  markdown: string,
  sectionNames: string[],
  requiredHeaders: string[],
  label: string,
  out: ValidationResult,
  codes?: {
    missing?: IssueCode;
    noTable?: IssueCode;
    missingColumn?: IssueCode;
    noRows?: IssueCode;
  },
): Array<Record<string, string>> {
  const section = findSection(markdown, sectionNames);
  if (!section) {
    if (codes?.missing) pushIssue(out, codes.missing, { label });
    else out.errors.push(`缺少章节：${label}`);
    return [];
  }
  const table = parseFirstTable(section.body);
  if (!table) {
    if (codes?.noTable) pushIssue(out, codes.noTable, { label });
    else out.errors.push(`${label} 缺少 Markdown 表格`);
    return [];
  }
  for (const header of requiredHeaders) {
    if (!table.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
      if (codes?.missingColumn) pushIssue(out, codes.missingColumn, { label, header });
      else out.errors.push(`${label} 表格缺少列：${header}`);
    }
  }
  if (table.rows.length === 0) {
    if (codes?.noRows) pushIssue(out, codes.noRows, { label });
    else out.errors.push(`${label} 表格没有数据行`);
  }
  return table.rows;
}

function checkAmbiguity(markdown: string, out: ValidationResult): void {
  const targets = ["功能需求", "范围内", "范围外"];
  const parts = targets
    .map((name) => findSection(markdown, [name])?.body ?? "")
    .join("\n");
  const text = parts || markdown;
  for (const term of AMBIGUITY_TERMS) {
    if (text.toLowerCase().includes(term.toLowerCase())) {
      out.errors.push(`存在模糊表达：“${term}”。请改为明确、可验收的描述。`);
    }
  }
}

/**
 * Markdown with every 「技术栈」 chapter removed.
 *
 * The confirmed stack now belongs in the clarification's 「技术栈与运行环境（需求提出人确认）」chapter,
 * so that chapter is not scanned by the denylist: recording the proposer's stack there is required,
 * while deciding a stack anywhere else is still an error.
 */
function withoutTechStackSections(markdown: string): string {
  const kept: string[] = [];
  let skipping = false;
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    if (/^##\s+/.test(line)) skipping = normalizeTitle(line).includes("技术栈");
    if (!skipping) kept.push(line);
  }
  return kept.join("\n");
}

function checkTechStack(
  markdown: string,
  out: ValidationResult,
  denylist: string[],
): void {
  const scoped = withoutTechStackSections(markdown);
  for (const term of denylist) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = /^[A-Za-z0-9.+#]+$/.test(term)
      ? new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, "i")
      : new RegExp(escaped, "i");
    if (regex.test(scoped)) {
      pushIssue(out, "ERR-CLAR-040", { term }, "技术栈与运行环境");
    }
  }
}

function techStackFields(scope: string): Record<string, string> {
  const grab = (pattern: string): string => {
    const regex = new RegExp(
      `(?:^|[；;\\n])\\s*(?:[-*]\\s*)?(?:${pattern})\\s*[:：]\\s*([^\\n；;]+)`,
      "i",
    );
    const match = regex.exec(scope);
    return match ? match[1].trim().replace(/[。.,，]+$/, "") : "";
  };
  return {
    stack: grab("技术栈(?:（[^）]*）|\\([^)]*\\))?"),
    runtime: grab("运行时版本|运行环境"),
    confirmItem: grab("确认项|选项"),
    question: grab("确认问题").match(/Q-\d{3}/)?.[0] ?? "",
    confirmedBy: grab("确认人"),
    confirmedAt: grab("确认时间|确认日期"),
    confirmationId: grab("confirmationId|确认ID|确认编号"),
  };
}

const PLACEHOLDER_CONFIRMER = /^(主控|lead|ai|agent|assistant|自动|auto|system|系统|-|—|…|无|未知|匿名)$/i;

/**
 * Tech-stack confirmation (J3 / K6 / K8).
 *
 * - v2 (new requirements): the chapter and structured confirmation fields are mandatory errors:
 *   missing chapter → ERR-CLAR-040; missing fields/confirmation record → ERR-CLAR-041; the bound
 *   question/answer/confirmation record mismatch → ERR-CLAR-042.
 * - legacy (v1): warnings only, keeping in-flight requirements and old fixtures working.
 */
function checkTechStackConfirmation(
  markdown: string,
  out: ValidationResult,
  ctx: { v2?: boolean; state?: RequirementState } = {},
): void {
  const section =
    findSection(markdown, ["技术栈与运行环境", "技术栈"]) ??
    (/技术栈（需求提出人确认）|技术栈\(需求提出人确认\)/.test(markdown)
      ? findSection(markdown, ["背景与目标"])
      : undefined);
  if (!ctx.v2) {
    const hasKeyword = /技术栈/.test(markdown);
    if (!section && !hasKeyword) {
      const value = issue("ERR-CLAR-041", undefined, "技术栈与运行环境");
      if (!out.issues) out.issues = [];
      out.issues.push(value);
      out.warnings.push(value.message);
      return;
    }
    const scope = section ? `${section.title}\n${section.body}` : markdown;
    if (!/确认/.test(scope)) {
      const value = issue("ERR-CLAR-042", undefined, "技术栈与运行环境");
      if (!out.issues) out.issues = [];
      out.issues.push(value);
      out.warnings.push(value.message);
    } else if (!/确认人|确认时间|Q-\d{3}/.test(scope)) {
      out.warnings.push(
        "技术栈确认缺少结构化字段（确认人/确认时间/确认问题 Q-NNN）；旧需求按 warning 兼容。",
      );
    }
    return;
  }
  if (!section) {
    out.errors.push(
      "[ERR-CLAR-040] 新需求必须在澄清件/简易设计中记录「技术栈与运行环境（需求提出人确认）」章节（确认人/确认时间/确认问题 Q-NNN/确认项）；未确认时不得进入设计阶段。",
    );
    return;
  }
  const scope = `${section.title}\n${section.body}`;
  const fields = techStackFields(scope);
  const missing: string[] = [];
  if (!fields.stack) missing.push("技术栈");
  if (!fields.confirmedBy || PLACEHOLDER_CONFIRMER.test(fields.confirmedBy)) missing.push("确认人");
  if (!fields.confirmedAt) missing.push("确认时间");
  if (!fields.question) missing.push("确认问题（Q-NNN）");
  if (!fields.confirmItem) missing.push("确认项");
  if (missing.length > 0) {
    out.errors.push(
      `[ERR-CLAR-041] 技术栈确认缺少结构化字段：${missing.join("、")}；新需求必须绑定已回答的技术栈问题与确认记录（不能只写“确认”二字）。`,
    );
    return;
  }
  const state = ctx.state;
  if (!state) return;
  const question = (state.questions ?? []).find((item) => item.id === fields.question);
  if (!question) {
    out.errors.push(
      `[ERR-CLAR-042] 技术栈确认引用的确认问题 ${fields.question} 不存在于问题列表；请先登记并回答技术栈阻塞问题。`,
    );
    return;
  }
  if (question.status !== "answered") {
    out.errors.push(
      `[ERR-CLAR-042] 技术栈确认引用的确认问题 ${fields.question} 尚未回答（status=${question.status}）。`,
    );
  }
  const isTechQuestion =
    question.kind === "tech-stack" || /技术栈/.test(question.text) || /技术栈/.test(question.why ?? "");
  if (!isTechQuestion) {
    out.errors.push(
      `[ERR-CLAR-042] 技术栈确认引用的 ${fields.question} 不是技术栈问题（kind=${question.kind ?? "general"}）；请向提出人提问技术栈并记录回答。`,
    );
  }
  const records = state.confirmations ?? [];
  const linked = records.filter(
    (record) =>
      record.questionId === question.id ||
      record.target.type === "question" && record.target.ref === question.id ||
      record.kind === "tech-stack" && record.questionId === question.id,
  );
  const directId = fields.confirmationId || question.confirmationId;
  const byId = directId
    ? records.find((record) => record.confirmationId === directId)
    : undefined;
  if (directId && !byId) {
    out.errors.push(
      `[ERR-CLAR-042] 技术栈确认引用的 confirmationId=${directId} 不是插件签发的确认记录。`,
    );
  }
  const record = byId ?? linked.at(-1);
  if (!record) {
    out.errors.push(
      `[ERR-CLAR-041] 技术栈确认缺少插件确认记录（ConfirmationRecord）：问题 ${question.id} 的回答必须经 req_question(answer) 记录并带确认凭证。`,
    );
    return;
  }
  const expectedConfirmers = new Set(
    [record.confirmedBy, question.answeredBy, question.answerHistory?.at(-1)?.answeredBy].filter(Boolean),
  );
  if (![...expectedConfirmers].some((value) => value && value === fields.confirmedBy)) {
    out.errors.push(
      `[ERR-CLAR-042] 技术栈确认人「${fields.confirmedBy}」与确认记录不一致（记录：${[...expectedConfirmers].join("、") || "(空)"}）。`,
    );
  }
  const optionId = question.selectedOptionId ?? question.answerHistory?.at(-1)?.optionId;
  if (optionId) {
    const option = question.options?.find((item) => item.optionId === optionId);
    const matches =
      fields.confirmItem.includes(optionId) ||
      (option?.label && fields.confirmItem.includes(option.label));
    if (!matches) {
      out.errors.push(
        `[ERR-CLAR-042] 技术栈确认项「${fields.confirmItem}」与问题 ${question.id} 的回答选项 ${optionId} 不一致。`,
      );
    }
  }
}

function sectionText(markdown: string, names: string[]): string {
  return findSection(markdown, names)?.body ?? "";
}

/** Fixed clarification-angle catalogue (ANG-01 … ANG-14). */
const CLARIFICATION_ANGLE_IDS = Array.from(
  { length: 14 },
  (_, index) => `ANG-${String(index + 1).padStart(2, "0")}`,
);

/** Fixed per-angle scope-bounding catalogue: the "明确不做什么" question for every angle. */
export const SCOPE_ANGLE_IDS = CLARIFICATION_ANGLE_IDS;

export interface ScopeCandidate {
  name: string;
  verdict: string;
  reason: string;
  link: string;
  /** Tolerant match key derived from the capability name. */
  keyword: string;
}

export interface ScopeAngleNotDo {
  angle: string;
  text: string;
  reason: string;
}

export interface ScopeBoundingData {
  candidates: ScopeCandidate[];
  angleRows: ScopeAngleNotDo[];
  angleTableFound: boolean;
}

const SCOPE_VERDICTS = ["做", "不做", "下期"];
const SCOPE_PLACEHOLDER = /^(无|暂无|待定|-|—|…|n\/a|none)$/i;
const SCOPE_SECTION_NAMES = ["范围框定", "候选能力清单"];
const SCOPE_OUT_OF_SCOPE_NAMES = ["范围外", "范围外（明确不做）", "明确不做"];
const SCOPE_DESIGN_NAMES = ["范围外", "范围外（明确不做）", "明确不做", "非目标"];
const SCOPE_MIN_OUT_OF_SCOPE = 5;
const SCOPE_MIN_ENTRY_CHARS = 8;
const SCOPE_MIN_ANGLE_CHARS = 6;

/**
 * Lowercase and strip whitespace/punctuation before a containment test.
 *
 * The clarification may say 「导入/导出」 where the candidate is 「导入导出」; normalising both sides
 * keeps that a match instead of a false error.
 */
function scopeNormalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[，。；、,.;:：!！?？/\\|（）()\[\]{}【】“”"'`]/g, "");
}

/**
 * Tolerant match key of one capability name.
 *
 * The parenthetical note is dropped and only the first segment (≤8 chars) is kept, so
 * 「权限/多用户（管理员）」 matches an out-of-scope line saying 「不做多用户权限」. ASCII identifiers
 * are matched whole (case-insensitively).
 */
export function scopeKeyword(name: string): string {
  const stripped = name
    .replace(/（[^）]*）/g, "")
    .replace(/\([^)]*\)/g, "")
    .trim();
  const base = stripped || name.trim();
  const first = base.split(/[\/\\、,，;；\s]+/).find((part) => part.length > 0) ?? base;
  const key = /^[A-Za-z0-9_.-]+$/.test(first) ? first : first.slice(0, 8);
  return scopeNormalize(key);
}

/**
 * Match keys of a free-text not-do item.
 *
 * The negation prefix is dropped and the sentence is split on separators/connectives, so
 * 「不做导入导出与历史版本」 yields 「导入导出」 and 「历史版本」. Any one of them is enough for the
 * inheritance checks, which keeps synonyms from dominating the warnings.
 */
function scopeItemKeys(item: string): string[] {
  const stripped = item
    .replace(
      /^(?:本期|暂|目前|当前)?(?:不|暂时不)(?:做|实现|提供|支持|接|接入|申请|引入|进行|考虑)/,
      "",
    )
    .trim();
  const base = stripped || item.trim();
  const segments = base
    .split(/[、,，;；\/]|以及|与|和|及/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const source = segments.length > 0 ? segments : [base];
  return [...new Set(source.map((part) => scopeKeyword(part)).filter((key) => key.length >= 2))];
}

function isScopePlaceholder(value: string): boolean {
  return SCOPE_PLACEHOLDER.test(value.trim().replace(/[。；;，,\s]+$/, ""));
}

function findTable(
  markdown: string,
  predicate: (headers: string[]) => boolean,
): MarkdownTable | undefined {
  return parseAllTables(markdown).find((table) => predicate(table.headers));
}

/**
 * One entry per 「范围外」 bullet; when the chapter is prose, one entry per non-empty line.
 *
 * Bullets win when present so a wrapped continuation line is not counted as its own (too short) item.
 */
export function scopeOutOfScopeEntries(markdown: string): string[] {
  const body = sectionText(markdown, SCOPE_OUT_OF_SCOPE_NAMES);
  const lines = body
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith(">"));
  const bullets = lines.filter((line) => /^([-*+]|\d+[.)])\s+/.test(line));
  const source = bullets.length > 0 ? bullets : lines.filter((line) => !line.startsWith("|"));
  return source
    .map((line) => line.replace(/^([-*+]|\d+[.)])\s+/, "").trim())
    .filter((line) => line.length > 0);
}

/**
 * Error-level quality bar for the 「范围外」 chapter (both execution modes).
 *
 * Each item must be concrete (≥8 chars, no 「无/暂无/待定」 placeholder) and at least five items are
 * required, so a clarification cannot pass by naming one convenient non-goal.
 */
export function checkScopeOutOfScopeQuality(
  markdown: string,
  out: ValidationResult,
  options: { v2?: boolean } = {},
): void {
  const entries = scopeOutOfScopeEntries(markdown);
  if (entries.length === 0) return;
  for (const entry of entries) {
    if (isScopePlaceholder(entry)) {
      out.errors.push(
        `范围外条目「${entry}」是占位内容；请写具体的不做项（不能写“无/暂无/待定”）。`,
      );
      continue;
    }
    if (entry.length < SCOPE_MIN_ENTRY_CHARS) {
      out.errors.push(
        `范围外条目「${entry}」过短（至少 ${SCOPE_MIN_ENTRY_CHARS} 个字符）；请写成具体的不做项（含相邻能力）。`,
      );
    }
  }
  // K10: v2 cancels the fixed count threshold (risk-derived scope); legacy keeps the old bar.
  if (!options.v2 && entries.length < SCOPE_MIN_OUT_OF_SCOPE) {
    out.errors.push(
      `范围外至少列出 ${SCOPE_MIN_OUT_OF_SCOPE} 条具体不做项（含相邻能力）；当前 ${entries.length} 条。`,
    );
  }
}

function scopeAngleTable(markdown: string): MarkdownTable | undefined {
  return findTable(
    markdown,
    (headers) =>
      headers.some((header) => normalizeTitle(header).includes("角度")) &&
      headers.some((header) => normalizeTitle(header).includes("明确不做")),
  );
}

function scopeAngleRows(markdown: string): ScopeAngleNotDo[] {
  const table = scopeAngleTable(markdown);
  if (!table) return [];
  return table.rows.map((row) => ({
    angle: cell(row, "角度").trim(),
    text: cell(row, "明确不做").trim(),
    reason: cell(row, "理由").trim() || cell(row, "不做的替代或影响").trim(),
  }));
}

export function readScopeBounding(markdown: string): ScopeBoundingData {
  const candidates: ScopeCandidate[] = [];
  const section = findSection(markdown, SCOPE_SECTION_NAMES);
  if (section) {
    const candidateTable = parseAllTables(section.body).find((table) =>
      table.headers.some((header) => normalizeTitle(header).includes("候选能力")),
    );
    for (const row of candidateTable?.rows ?? []) {
      const name = cell(row, "候选能力").trim();
      candidates.push({
        name,
        verdict: cell(row, "判定").trim(),
        reason: cell(row, "理由").trim(),
        link: cell(row, "关联").trim(),
        keyword: scopeKeyword(name),
      });
    }
  }
  return {
    candidates,
    angleRows: scopeAngleRows(markdown),
    angleTableFound: scopeAngleTable(markdown) !== undefined,
  };
}

function checkScopeAngleRow(
  id: string,
  row: ScopeAngleNotDo,
  out: ValidationResult,
  options: { v2?: boolean } = {},
): void {
  const sink = options.v2 ? out.errors : out.warnings;
  const prefix = options.v2 ? "[ERR-CLAR-074] " : "";
  const text = row.text.trim();
  if (!text) {
    sink.push(
      `${prefix}角度 ${id} 的「明确不做」为空；请写具体不做项（多条用分号），或写「不适用：理由」。`,
    );
    return;
  }
  if (isScopePlaceholder(text)) {
    sink.push(
      `${prefix}角度 ${id} 的「明确不做」是占位内容（无/暂无/待定）；请写具体不做项，或写「不适用：理由」。`,
    );
    return;
  }
  if (/^不适用/.test(text)) {
    // The reason may sit in the 明确不做 cell or in the 理由/影响 column; accept either.
    const reason = scopeNormalize(`${text.replace(/不适用/g, "")}${row.reason ?? ""}`);
    if (reason.length < 2) {
      sink.push(`${prefix}角度 ${id} 标注不适用但缺少理由；请写「不适用：理由」。`);
    } else if (options.v2 && reason.length < SCOPE_MIN_ANGLE_CHARS) {
      sink.push(`${prefix}角度 ${id} 标注不适用的理由过短（至少 ${SCOPE_MIN_ANGLE_CHARS} 个字符）。`);
    }
    return;
  }
  if (scopeNormalize(text).length < SCOPE_MIN_ANGLE_CHARS) {
    sink.push(
      `${prefix}角度 ${id} 的「明确不做」过短（至少 ${SCOPE_MIN_ANGLE_CHARS} 个字符）：「${text}」；请写具体不做项。`,
    );
  }
}

/**
 * K6: every fixed angle must have a row with a real conclusion or an explicit N/A reason.
 * Legacy keeps warnings (existing fixtures); v2 turns missing/empty rows into errors.
 */
function checkAngleNotDoTable(
  markdown: string,
  out: ValidationResult,
  options: { v2?: boolean } = {},
): void {
  const table = scopeAngleTable(markdown);
  const prefix = options.v2 ? "[ERR-CLAR-074] " : "";
  if (!table) {
    if (options.v2) {
      out.errors.push(
        `${prefix}缺少「按角度的不做项」表（ANG-01～ANG-14 逐行）；新需求必须为每个角度记录明确不做项或「不适用：理由」。`,
      );
    }
    return;
  }
  const rows = scopeAngleRows(markdown);
  const missing: string[] = [];
  for (const id of SCOPE_ANGLE_IDS) {
    const row = rows.find((entry) => entry.angle.includes(id));
    if (!row) {
      missing.push(id);
      continue;
    }
    checkScopeAngleRow(id, row, out, options);
  }
  if (missing.length > 0) {
    (options.v2 ? out.errors : out.warnings).push(
      `${prefix}按角度不做项缺少角度：${missing.join("、")}（必须 ANG-01～ANG-14 全部 14 行）；请补齐或写「不适用：理由」。`,
    );
  }
}

/**
 * The §10 scope-bounding artifact: candidate capabilities + the per-angle not-do table.
 *
 * Errors are the checkable half (missing chapter/table, <8 candidate rows, illegal verdict, a
 * 不做/下期 capability absent from §4). Per-angle rows are a warning when missing/empty/short,
 * because a partially filled table must not erase the work already recorded. Candidate↔angle
 * alignment is also a warning only, and so is "the same capability marked 做 while a §4 line also
 * contains its keyword": the keyword is the first ≤8 characters of the name (「权限/多用户」→「权限」),
 * which is short enough to fire on a legitimate document, so it must not block the clarification.
 */
export function checkScopeBounding(
  markdown: string,
  out: ValidationResult,
  options: { v2?: boolean } = {},
): ScopeBoundingData {
  const data = readScopeBounding(markdown);
  const section = findSection(markdown, SCOPE_SECTION_NAMES);
  if (!section) {
    out.errors.push(
      "缺少章节：§10 范围框定：候选能力清单（候选能力 | 判定（做/不做/下期）| 理由 | 关联）。",
    );
    return data;
  }
  const candidateTable = parseAllTables(section.body).find((table) =>
    table.headers.some((header) => normalizeTitle(header).includes("候选能力")),
  );
  if (!candidateTable) {
    if (options.v2) {
      // K10: v2 can rely on the per-angle table instead of a fixed candidate list.
      out.warnings.push(
        "§10 未提供候选能力表（v2 按风险派生，由 ANG 逐角度表覆盖）；建议补充候选能力表作为展开视图。",
      );
    } else {
      out.errors.push("§10 范围框定缺少候选能力表（列：候选能力 | 判定 | 理由 | 关联）。");
    }
  } else {
    for (const header of ["候选能力", "判定", "理由", "关联"]) {
      if (
        !candidateTable.headers.some((value) =>
          normalizeTitle(value).includes(normalizeTitle(header)),
        )
      ) {
        out.errors.push(`§10 候选能力表缺少列：${header}`);
      }
    }
    if (!options.v2 && candidateTable.rows.length < 8) {
      out.errors.push(
        `§10 候选能力清单至少需要 8 行（当前 ${candidateTable.rows.length} 行）；候选能力由需求原文与 ANG-04/05/06/07/10/11 派生。`,
      );
    }
  }

  const outOfScope = scopeNormalize(sectionText(markdown, SCOPE_OUT_OF_SCOPE_NAMES));
  for (const candidate of data.candidates) {
    if (!candidate.name) {
      out.errors.push("§10 候选能力表存在空的能力名。");
      continue;
    }
    const verdict = candidate.verdict;
    if (!SCOPE_VERDICTS.includes(verdict)) {
      out.errors.push(
        `§10 候选能力「${candidate.name}」的判定「${verdict || "(空)"}」非法；只能是 做/不做/下期。`,
      );
    }
    if (!candidate.reason || isScopePlaceholder(candidate.reason)) {
      out.errors.push(
        `§10 候选能力「${candidate.name}」缺少理由；请写清本期做/不做/下期的原因。`,
      );
    }
    if (!candidate.link) {
      out.errors.push(
        `§10 候选能力「${candidate.name}」缺少关联（REQ-xxx / ANG-xx / 无）。`,
      );
    }
    if (!candidate.keyword) continue;
    if (verdict === "不做" || verdict === "下期") {
      if (!outOfScope.includes(candidate.keyword)) {
        out.errors.push(
          `能力「${candidate.name}」判为${verdict}，但未写入 §4 范围外；请在范围外写上：${candidate.name}。`,
        );
      }
    } else if (verdict === "做" && outOfScope.includes(candidate.keyword)) {
      // Warning, not error: the keyword is only the first ≤8 characters of the capability name, so a
      // legitimate clarification can hit it by accident (e.g. 「权限」 inside 「不做多用户权限」).
      out.warnings.push(
        `能力「${candidate.name}」判定为做，但范围外也出现该表述；请确认归属。`,
      );
    }
  }

  if (!data.angleTableFound) {
    if (options.v2) {
      out.errors.push(
        "[ERR-CLAR-074] 缺少「按角度的不做项」表：新需求必须在 §10 用 ANG-01～ANG-14 逐角度记录需求提出人确认的明确不做项（角度 | 明确不做 | 理由 / 不做的替代或影响）。",
      );
    } else {
      out.errors.push(
        "缺少「按角度的不做项」表：请在 §10 用 ANG-01～ANG-14 逐角度记录需求提出人确认的明确不做项（角度 | 明确不做 | 理由 / 不做的替代或影响）。",
      );
    }
    return data;
  }
  const missingAngles: string[] = [];
  for (const id of SCOPE_ANGLE_IDS) {
    const row = data.angleRows.find((entry) => entry.angle.includes(id));
    if (!row) {
      missingAngles.push(id);
      continue;
    }
    checkScopeAngleRow(id, row, out, options);
  }
  if (missingAngles.length > 0) {
    (options.v2 ? out.errors : out.warnings).push(
      `${options.v2 ? "[ERR-CLAR-074] " : ""}按角度不做项缺少角度：${missingAngles.join("、")}（必须 ANG-01～ANG-14 全部 14 行）；请补齐或写「不适用：理由」。`,
    );
  }
  for (const candidate of data.candidates) {
    if (candidate.verdict !== "不做" && candidate.verdict !== "下期") continue;
    for (const match of candidate.link.matchAll(/ANG-\d{2}\b/g)) {
      const id = match[0];
      const row = data.angleRows.find((entry) => entry.angle.includes(id));
      const text = row ? scopeNormalize(row.text) : "";
      if (!candidate.keyword || !text.includes(candidate.keyword)) {
        out.warnings.push(
          `能力「${candidate.name}」判为${candidate.verdict}，但关联角度 ${id} 的逐角度不做项未提及；请对齐两处（或在关联列写「无」）。`,
        );
      }
    }
  }
  return data;
}

/**
 * Words too generic to be evidence of a scope conflict; they would otherwise fire on every document.
 */
const SCOPE_OVERLAP_STOPWORDS = new Set([
  "功能",
  "函数",
  "数字",
  "输入",
  "输出",
  "返回",
  "提供",
  "支持",
  "实现",
  "使用",
  "调用",
  "结果",
  "系统",
  "用户",
  "处理",
  "数据",
  "内容",
  "需求",
  "设计",
  "测试",
  "时间",
  "方式",
  "一个",
  "两个",
  "可以",
  "需要",
  "以及",
  "进行",
  "通过",
  "相关",
  "主要",
  "当前",
  "本次",
  "能力",
  "场景",
  "示例",
  "错误",
  "边界",
  "参数",
  "类型",
  "方法",
  "说明",
  "描述",
  "定义",
  "要求",
  "标准",
  "范围",
  "目标",
  "the",
  "and",
  "for",
  "with",
]);

/**
 * Chinese bigrams and ASCII identifiers of the in-scope text, minus generic words and IDs.
 *
 * A bigram match is deliberately permissive: this check only warns, and a missed overlap is worse
 * than a warning the author can dismiss.
 */
function scopeInScopeKeywords(text: string): string[] {
  const keys = new Set<string>();
  for (const match of text.matchAll(/[A-Za-z][A-Za-z0-9_.-]{1,}/g)) {
    const token = match[0].toLowerCase();
    if (/^(?:req|fp|tp|mod|wb|dtc|tc|bug|cr|q|ev|ang|fp)-\d+$/.test(token)) continue;
    if (SCOPE_OVERLAP_STOPWORDS.has(token)) continue;
    keys.add(token);
  }
  for (const match of text.matchAll(/[\u4e00-\u9fa5]{2,}/g)) {
    const run = match[0];
    for (let index = 0; index + 2 <= run.length; index += 1) {
      const token = run.slice(index, index + 2);
      if (SCOPE_OVERLAP_STOPWORDS.has(token)) continue;
      keys.add(token);
    }
  }
  return [...keys];
}

/**
 * Soft cross-check between 「范围内」 and 「范围外」.
 *
 * Warning only: Chinese has no reliable noun segmentation here, so the rule reports a shared keyword
 * and asks the author to confirm ownership rather than blocking a document on a synonym.
 */
export function checkScopeOverlap(markdown: string, out: ValidationResult): void {
  const outOfScope = scopeNormalize(sectionText(markdown, SCOPE_OUT_OF_SCOPE_NAMES));
  if (!outOfScope) return;
  const functionTable = findTable(markdown, (headers) =>
    headers.some((header) => normalizeTitle(header).includes("功能描述")),
  );
  const descriptions = (functionTable?.rows ?? []).map((row) => cell(row, "功能描述"));
  const inScope = sectionText(markdown, ["范围内"]);
  const keywords = scopeInScopeKeywords([...descriptions, inScope].join("\n"));
  const hits = keywords.filter((keyword) => keyword.length >= 2 && outOfScope.includes(keyword));
  for (const keyword of [...new Set(hits)]) {
    out.warnings.push(
      `关键词「${keyword}」同时出现在范围内与范围外，请确认归属（是范围内能力，还是范围外的不做项）。`,
    );
  }
}

function designScopeText(markdown: string): string {
  return scopeNormalize(
    SCOPE_DESIGN_NAMES.map((name) => sectionText(markdown, [name])).join("\n"),
  );
}

/**
 * Not-do items of the clarification, preferring the per-angle table when it is present.
 *
 * The angle table is the richer record (addendum: design inheritance should compare against it first);
 * §4 entries are the fallback for designs/legacy clarifications without the table.
 */
function clarificationNotDoItems(markdown: string): string[] {
  const data = readScopeBounding(markdown);
  const angleItems = data.angleRows
    .filter((row) => row.text && !/^不适用/.test(row.text.trim()) && !isScopePlaceholder(row.text))
    .flatMap((row) => row.text.split(/[；;]/))
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (angleItems.length > 0) return [...new Set(angleItems)];
  return scopeOutOfScopeEntries(markdown);
}

/**
 * Warning-level inheritance check for a design artifact.
 *
 * Each clarification not-do item must be re-declared as 不做 in the design's 范围外/不做 chapter, or
 * explicitly accepted with 「本期纳入（附理由）」. `missingSection` chooses the wording: `list`
 * (standard P1) emits one actionable warning per item (max 10); `once` (P2) states the missing
 * chapter once, as the base rule requires.
 */
export function checkDesignScopeInheritance(
  designMarkdown: string,
  clarificationMarkdown: string,
  out: ValidationResult,
  options: { label: string; missingSection: "list" | "once" },
): void {
  const items = clarificationNotDoItems(clarificationMarkdown);
  if (items.length === 0) return;
  const unique = [
    ...new Set(items.map((item) => item.replace(/[。\s]+$/, "").trim()).filter((item) => item.length > 0)),
  ];
  const designText = designScopeText(designMarkdown);
  const designNormalized = scopeNormalize(designMarkdown);
  const included = /本期纳入/.test(designMarkdown);
  const covered = (item: string): boolean => {
    const keys = scopeItemKeys(item);
    if (keys.length === 0) return true;
    if (keys.some((key) => designText.includes(key))) return true;
    return included && keys.some((key) => designNormalized.includes(key));
  };
  const advice = "请在设计件再次声明不做，或注明「本期纳入（附理由）」。";
  if (!designText) {
    if (options.missingSection === "once") {
      out.warnings.push(
        `${options.label}未声明范围外继承：请补「范围外/不做」章节，并逐条说明澄清阶段判为不做/下期的项如何继承，或注明「本期纳入（附理由）」。`,
      );
      return;
    }
    for (const item of unique.slice(0, 10)) {
      out.warnings.push(`${options.label}未继承澄清阶段的不做项「${item}」：${advice}`);
    }
    return;
  }
  for (const item of unique.filter((entry) => !covered(entry)).slice(0, 10)) {
    out.warnings.push(`${options.label}未继承澄清阶段的不做项「${item}」：${advice}`);
  }
}

/**
 * Simple-mode twin of the above: the merged design carries its own per-angle not-do table in §1.1.
 *
 * Warning only. Also flags a not-do capability that leaks into the §5.1 FP names or the §4 prototype,
 * which is the usual sign that the design drifted past the frozen scope.
 */
export function checkSimpleDesignScopeInheritance(
  markdown: string,
  out: ValidationResult,
): void {
  const items = scopeAngleRows(markdown)
    .filter((row) => row.text && !/^不适用/.test(row.text.trim()) && !isScopePlaceholder(row.text))
    .flatMap((row) => row.text.split(/[；;]/))
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (items.length === 0) return;
  const unique = [...new Set(items)];
  const entriesText = scopeNormalize(scopeOutOfScopeEntries(markdown).join("\n"));
  const covered = (item: string): boolean =>
    scopeItemKeys(item).some((key) => entriesText.includes(key));
  if (unique.filter(covered).length === 0) {
    out.warnings.push(
      `简易设计的范围外未覆盖澄清阶段判为不做/下期的能力：${unique.slice(0, 10).join("；")}。请在 §3 范围外逐条补齐，或注明「本期纳入（附理由）」。`,
    );
  }

  const fpNames: string[] = [];
  for (const table of parseAllTables(markdown)) {
    const headers = table.headers.map((header) => normalizeTitle(header));
    if (
      headers.some((header) => header.includes("名称")) &&
      (headers.some((header) => header.toLowerCase().includes("对应req")) ||
        headers.some((header) => header.includes("测试点")))
    ) {
      for (const row of table.rows) fpNames.push(cell(row, "名称"));
    }
  }
  const fpText = scopeNormalize(fpNames.join("\n"));
  const prototype = scopeNormalize(sectionText(markdown, ["功能原型"]));
  for (const item of unique) {
    const keys = scopeItemKeys(item);
    const fpKey = keys.find((key) => fpText.includes(key));
    if (fpKey) {
      out.warnings.push(
        `疑似把范围外能力纳入实现：「${item}」出现在 §5.1 功能点名称（关键词「${fpKey}」）；请确认归属。`,
      );
      continue;
    }
    const prototypeKey = keys.find((key) => prototype.includes(key));
    if (prototypeKey) {
      out.warnings.push(
        `疑似把范围外能力纳入实现：「${item}」出现在 §4 功能原型（关键词「${prototypeKey}」）；请确认归属。`,
      );
    }
  }
}

/**
 * Conclusion text of one angle table row, with the angle label and question refs removed.
 *
 * The angle cell itself is excluded: it always carries the angle name, which would otherwise count as
 * a conclusion. Placeholders such as `…` or `—` normalise to an empty string, so they warn.
 */
function angleConclusionText(row: string): string {
  return row
    .split("|")
    .map((cell) => cell.trim())
    .filter((cell) => cell && !/ANG-\d{2}/.test(cell))
    .join(" ")
    .replace(/Q-\d{3}/g, "")
    .replace(/[\s|：:（）()、，,。.;；—\-…]/g, "");
}

/**
 * Soft check: every fixed clarification angle is covered with a conclusion or an explicit N/A reason.
 *
 * Warning only, never an error: requirements already in flight and the existing fixtures predate the
 * rule. Only table rows are judged for the per-angle conclusion, so prose that merely references an
 * angle ID is not reported.
 */
export function checkClarificationAngles(
  markdown: string,
  out: ValidationResult,
  options: { v2?: boolean } = {},
): void {
  const sink = options.v2 ? out.errors : out.warnings;
  const prefix = options.v2 ? "[ERR-CLAR-074] " : "";
  if (options.v2) {
    // K6: the angle coverage table itself must list all 14 angles with a conclusion or an explicit
    // "不适用：理由" (scanning IDs elsewhere in the document is not enough).
    const coverageTable = parseAllTables(markdown).find(
      (table) =>
        table.headers.some((header) => normalizeTitle(header).includes("角度")) &&
        table.headers.some((header) => normalizeTitle(header).includes("结论")) &&
        !table.headers.some((header) => normalizeTitle(header).includes("明确不做")),
    );
    if (!coverageTable) {
      // Simple mode records the per-angle decisions in the §1.1 not-do table (角度 | 明确不做 |
      // 理由); when that table exists it serves as the coverage table.
      const notDoTable = scopeAngleTable(markdown);
      if (notDoTable) {
        const notDoRows = scopeAngleRows(markdown);
        const ids = notDoRows.map((row) => /ANG-\d{2}/.exec(row.angle)?.[0] ?? "").filter(Boolean);
        const missing = CLARIFICATION_ANGLE_IDS.filter((id) => !ids.includes(id));
        if (missing.length > 0) {
          out.errors.push(
            `${prefix}澄清角度覆盖不完整：缺少 ${missing.join("、")}（应逐项回答或写不适用+理由）。`,
          );
        }
        return;
      }
      out.errors.push(
        `${prefix}缺少澄清角度覆盖表（角度 | 结论与依据 | 提问编号；ANG-01～ANG-14 逐行）。`,
      );
      return;
    }
    const rows = coverageTable.rows.map((row) => ({
      angle: cell(row, "角度").trim(),
      conclusion: (cell(row, "结论与依据") || cell(row, "结论")).trim(),
      raw: Object.values(row).join(" "),
    }));
    const ids = rows.map((row) => /ANG-\d{2}/.exec(row.angle)?.[0] ?? "").filter(Boolean);
    const missing = CLARIFICATION_ANGLE_IDS.filter((id) => !ids.includes(id));
    if (missing.length > 0) {
      out.errors.push(
        `${prefix}澄清角度覆盖表不完整：缺少 ${missing.join("、")}（应逐项回答或写不适用+理由）。`,
      );
    }
    const unknown = ids.filter((id) => !CLARIFICATION_ANGLE_IDS.includes(id));
    if (unknown.length > 0) {
      out.errors.push(`${prefix}澄清角度编号未知：${unknown.join("、")}（有效范围 ANG-01～ANG-14）。`);
    }
    for (const row of rows) {
      const id = /ANG-\d{2}/.exec(row.angle)?.[0] ?? "ANG-??";
      if (!row.conclusion) {
        out.errors.push(`${prefix}${id} 未给出结论或不适合理由。`);
        continue;
      }
      if (/^不适用/.test(row.conclusion)) {
        const reason = scopeNormalize(
          row.conclusion.replace(/不适用/g, "").replace(/Q-\d{3}/g, ""),
        );
        if (reason.length < SCOPE_MIN_ANGLE_CHARS) {
          out.errors.push(
            `${prefix}${id} 标注不适用但缺少具体理由（≥${SCOPE_MIN_ANGLE_CHARS} 字符）。`,
          );
        }
        continue;
      }
      if (scopeNormalize(row.conclusion).length < 2) {
        out.errors.push(`${prefix}${id} 未给出结论或不适合理由。`);
      }
    }
    return;
  }
  const legacyCoverage = parseAllTables(markdown).find(
    (table) =>
      table.headers.some((header) => normalizeTitle(header).includes("角度")) &&
      table.headers.some((header) => normalizeTitle(header).includes("结论")) &&
      !table.headers.some((header) => normalizeTitle(header).includes("明确不做")),
  );
  const found = legacyCoverage
    ? [
        ...new Set(
          legacyCoverage.rows
            .map((row) => /ANG-\d{2}/.exec(cell(row, "角度"))?.[0] ?? "")
            .filter(Boolean),
        ),
      ]
    : [...new Set([...markdown.matchAll(/ANG-\d{2}\b/g)].map((match) => match[0]))];
  if (found.length === 0) {
    sink.push(`${prefix}未提供澄清角度覆盖表（ANG-01～ANG-14）。`);
    return;
  }
  const missing = CLARIFICATION_ANGLE_IDS.filter((id) => !found.includes(id));
  if (missing.length > 0) {
    sink.push(
      `${prefix}澄清角度覆盖不完整：缺少 ${missing.join("、")}（应逐项回答或写不适用+理由）。`,
    );
  }
  const unknown = found.filter((id) => !CLARIFICATION_ANGLE_IDS.includes(id));
  if (unknown.length > 0) {
    sink.push(`${prefix}澄清角度编号未知：${unknown.join("、")}（有效范围 ANG-01～ANG-14）。`);
  }
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    if (!/^\s*\|/.test(line) || !/ANG-\d{2}/.test(line)) continue;
    if (/不适用/.test(line)) continue;
    if (angleConclusionText(line).length < 2) {
      const id = /ANG-\d{2}/.exec(line)?.[0] ?? "ANG-??";
      out.warnings.push(`${prefix}${id} 未给出结论或不适合理由。`);
    }
  }
}

/** Same coverage rule for the merged simple design, where the table may live in §1.1 or §7. */
export function checkSimpleDesignAngles(
  markdown: string,
  out: ValidationResult,
  options: { v2?: boolean } = {},
): void {
  checkClarificationAngles(markdown, out, options);
  checkAngleNotDoTable(markdown, out, options);
  if (options.v2) checkScopeBoundingRisk(markdown, out);
}

/**
 * K10 risk-derived scope coverage (ERR-CLAR-078, v2): dimensions relevant to this requirement
 * (derived from the requirement/prototype text) must carry a substantive conclusion in the angle
 * coverage table — not merely「不适用」with a generic reason.
 */
export function checkScopeBoundingRisk(markdown: string, out: ValidationResult): void {
  const reqSection = findSection(markdown, ["功能需求"]);
  const reqTable = reqSection ? parseFirstTable(reqSection.body) : undefined;
  const requirementText = [
    ...(reqTable?.rows ?? []).map((row) =>
      `${cell(row, "功能描述")} ${cell(row, "描述")} ${cell(row, "验收标准")}`,
    ),
    sectionText(markdown, ["功能原型"]),
    sectionText(markdown, ["技术栈与运行环境", "技术栈"]),
  ].join("\n");
  const relevant = new Set<string>(["ANG-04"]);
  if (/错误|异常|失败|校验|非数字|throw|TypeError|边界/i.test(requirementText)) relevant.add("ANG-05");
  if (/数据|持久|存储|数据库|落盘|导入|导出|缓存/i.test(requirementText)) relevant.add("ANG-06");
  if (/外部\s*API|接口|集成|HTTP|网络|第三方|SDK/i.test(requirementText)) relevant.add("ANG-07");
  if (/用户|权限|角色|登录|认证|多租户/i.test(requirementText)) relevant.add("ANG-02");
  if (/兼容|迁移|旧版本|升级|回滚/i.test(requirementText)) relevant.add("ANG-11");
  if (/部署|环境|运行时|容器|Node|Python|Java|命令/i.test(requirementText)) relevant.add("ANG-10");
  if (/性能|容量|并发|吞吐|延迟|响应时间/i.test(requirementText)) relevant.add("ANG-09");
  if (/界面|页面|UI|GUI|浏览器|前端|DOM|CSS|视口/i.test(requirementText)) relevant.add("ANG-03");
  const coverageTable = parseAllTables(markdown).find(
    (table) =>
      table.headers.some((header) => normalizeTitle(header).includes("角度")) &&
      table.headers.some((header) => normalizeTitle(header).includes("结论")) &&
      !table.headers.some((header) => normalizeTitle(header).includes("明确不做")),
  );
  if (!coverageTable) return;
  for (const id of relevant) {
    const row = coverageTable.rows.find((entry) => cell(entry, "角度").includes(id));
    if (!row) continue;
    const conclusion = cell(row, "结论与依据") || cell(row, "结论");
    const normalized = scopeNormalize(conclusion);
    if (!normalized || isScopePlaceholder(conclusion) || /^不适用/.test(conclusion.trim())) {
      out.errors.push(
        `[ERR-CLAR-078] 与需求相关的维度 ${id} 只写了「不适用」/占位，缺少实质结论；请展开具体结论或明确不做项。`,
      );
    } else if (/^不适用/.test(conclusion.trim()) && normalized.length < 10) {
      out.errors.push(
        `[ERR-CLAR-078] 与需求相关的维度 ${id} 的结论过短，缺少实质内容；请展开具体结论或明确不做项。`,
      );
    }
  }
}

/** Whether the NFR-ID column is mandatory (new v2 requirements) or legacy-compatible. */
function nfrEnforced(state?: RequirementState): boolean {
  return Boolean(state && isWorkflowV2(state));
}

function normalizedNfrHeader(header: string): string {
  return normalizeTitle(header).toLowerCase().replace(/[\s_-]/g, "");
}

function hasNfrIdColumn(table: MarkdownTable): boolean {
  return table.headers.some((header) => {
    const value = normalizedNfrHeader(header);
    return value === "nfrid" || value === "nfr编号" || value === "nfrmetricid" || value === "nfr指标id";
  });
}

function nfrIdOfRow(row: Record<string, string>): string {
  const key = Object.keys(row).find((header) => {
    const value = normalizedNfrHeader(header);
    return value === "nfrid" || value === "nfr编号" || value === "nfrmetricid" || value === "nfr指标id";
  });
  return key ? row[key]?.trim() ?? "" : "";
}

function containsIdToken(text: string, id: string): boolean {
  return new RegExp(`\\b${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text);
}

function unknownNfrIdsIn(text: string, known: string[]): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/\bNFR-\d{3}\b/g)) found.add(match[0]);
  return [...found].filter((id) => !known.includes(id)).sort();
}

/**
 * Validate the NFR metric table ID column/rows and the NFR-ID ledger (TODO 52 / H2).
 *
 * `enforced` (v2 requirements): NFR-ID column, unique well-formed NFR-IDs and unique indicator
 * names per category are errors; `legacy` (old requirements / unit calls without state): the old
 * table passes, missing IDs are warning only when an explicit legacy state is provided. The
 * caller still performs the existing category/target/measure checks on each row.
 */
function checkNfrIdRules(
  markdown: string,
  kind: "clarification" | "simple-design",
  label: string,
  table: MarkdownTable,
  enforced: boolean,
  state: RequirementState | undefined,
  out: ValidationResult,
  applicableIds: string[],
): void {
  const hasIdColumn = hasNfrIdColumn(table);
  if (!hasIdColumn) {
    if (enforced) {
      pushIssue(
        out,
        "ERR-NFR-031",
        { example: "NFR-001" },
        `${label}#NFR 指标表`,
      );
    } else if (state) {
      out.warnings.push(
        `[ERR-NFR-031] 旧 NFR 表缺少 NFR-ID 列（legacy 兼容）：请补「NFR-ID」列（如 NFR-001）以按稳定主键追踪。`,
      );
    }
  }
  const seenIds = new Set<string>();
  const seenIndicators = new Map<string, string>();
  if (hasIdColumn) {
    for (const row of table.rows) {
      const category = cell(row, "类别").trim();
      const indicator = cell(row, "指标").trim();
      const id = nfrIdOfRow(row);
      if (!id) {
        pushIssue(
          out,
          "ERR-NFR-030",
          { detail: `第 ${table.rows.indexOf(row) + 1} 行（类别：${category || "(空)"}）缺少 NFR-ID。` },
          `${label}#NFR 指标表`,
        );
      } else if (!NFR_ID_PATTERN.test(id)) {
        pushIssue(
          out,
          "ERR-NFR-030",
          { detail: `NFR-ID「${id}」非法，期望 NFR-001 形式（NFR-3 位数字）。` },
          `${label}#NFR 指标表`,
        );
      } else if (seenIds.has(id)) {
        pushIssue(
          out,
          "ERR-NFR-030",
          { detail: `NFR-ID ${id} 重复出现。` },
          `${label}#NFR 指标表`,
        );
      } else {
        seenIds.add(id);
        const applicabilityCell =
          cell(row, "适用性/理由").trim() ||
          cell(row, "适用性").trim() ||
          cell(row, "理由").trim();
        const responseCell =
          cell(row, "设计措施").trim() || cell(row, "设计响应").trim();
        const applicable =
          !/不适用/.test(applicabilityCell) &&
          !(kind === "simple-design" && /不适用/.test(responseCell));
        if (applicable) applicableIds.push(id);
      }
      if (indicator) {
        const key = `${category}::${indicator}`;
        if (seenIndicators.has(key)) {
          if (enforced) {
            pushIssue(
              out,
              "ERR-NFR-032",
              { detail: `类别「${category}」重复指标名「${indicator}」；同类别指标名必须唯一。` },
              `${label}#NFR 指标表`,
            );
          } else if (state) {
            out.warnings.push(
              `[ERR-NFR-032] 类别「${category}」重复指标名「${indicator}」（legacy 兼容 warning）。`,
            );
          }
        } else {
          seenIndicators.set(key, id);
        }
      }
    }
  }
  if (state?.nfrIdLedger) {
    const parsed = parseNfrRows(markdown, kind);
    for (const item of nfrLedgerIssues(state, parsed)) {
      if (!out.issues) out.issues = [];
      out.issues.push(item);
      if (item.severity === "warning") out.warnings.push(item.message);
      else out.errors.push(item.message);
    }
  }
}

export interface ClarificationData {
  requirements: string[];
  nfrIndicators: string[];
  /** Applicable NFR stable IDs (empty for legacy tables without an NFR-ID column). */
  nfrIds: string[];
  nfrRows: NfrMetricRow[];
  /** Capabilities the clarification explicitly judged 不做/下期 (the §10 candidate table). */
  notDoCapabilities: string[];
  /** Per-angle not-do rows of §10.1, the richer source for design inheritance checks. */
  angleNotDo: ScopeAngleNotDo[];
  /** Design-entry registry extracted from this deliverable (shared with downstream validators). */
  designRegistry: DesignRegistry;
}

/** Every §「功能需求」/「基线需求」 section, in document order (multiple tables/sections merge). */
function baselineSections(markdown: string): MarkdownSection[] {
  if (getSectionMode() === "legacy") {
    return parseSections(markdown).filter((section) => {
      const title = section.normalized;
      return title.includes("功能需求") || (title.includes("基线") && title.includes("需求"));
    });
  }
  return sectionNodesMatching(markdown, ["功能需求", "基线需求"], { mode: "enforced" }).map(
    (section) => ({
      title: section.title,
      normalized: section.normalized,
      body: section.body,
    }),
  );
}

function isBaselineTable(table: MarkdownTable): boolean {
  const headers = table.headers.map(normalizeTitle);
  return (
    headers.some((header) => header.includes("ID")) &&
    headers.some((header) => header.includes("功能描述") || header.includes("验收标准"))
  );
}

/**
 * Collect the baseline requirement rows from ALL matching tables in ALL baseline sections.
 *
 * Previously only the first table of the first section was read, so a second table (or a split
 * with an explanatory paragraph/subheading in between) was silently dropped from the frozen scope.
 * Tables that do not look like requirement tables are ignored when at least one requirement table
 * exists; a single malformed table still reports its missing columns.
 */
function collectBaselineRequirementRows(
  markdown: string,
  out: ValidationResult,
): Array<Record<string, string>> {
  const sections = baselineSections(markdown);
  if (sections.length === 0) {
    out.errors.push("缺少章节：功能需求");
    return [];
  }
  const allTables = sections.flatMap((section) => parseAllTables(section.body));
  if (allTables.length === 0) {
    out.errors.push("功能需求 缺少 Markdown 表格");
    return [];
  }
  const matched = allTables.filter(isBaselineTable);
  const tables = matched.length > 0 ? matched : allTables;
  const rows: Array<Record<string, string>> = [];
  for (let index = 0; index < tables.length; index += 1) {
    const table = tables[index];
    const prefix = tables.length > 1 ? `功能需求 第 ${index + 1} 张表` : "功能需求 表格";
    for (const header of ["ID", "功能描述", "验收标准", "优先级"]) {
      if (!table.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
        out.errors.push(`${prefix}缺少列：${header}`);
      }
    }
    if (table.rows.length === 0) {
      out.errors.push(`${prefix}没有数据行`);
    }
    rows.push(...table.rows);
  }
  return rows;
}

const DECLARED_TOTAL_PATTERN = /(?:共|合计|总计|共计|一共)\s*(?:有|为)?\s*[:：]?\s*(\d+)\s*条/g;
const DECLARED_BARE_TOTAL_PATTERN =
  /(?:总数|条数|数量|计数)\s*(?:为|是|共|有)?\s*[:：]?\s*(\d+)\s*条?/g;
const DECLARED_FIELD_PATTERN =
  /(?:需求|需要|基线|功能需求)\s*(?:条数|总数|数量|计数)\s*(?:为|是|共|有)?\s*[:：]?\s*(\d+)/g;
const DECLARED_IDIOM_PATTERN = /(\d+)\s*条(?:功能|基线)?需求/g;

function declaredCountsInLine(line: string, inBaseline: boolean): number[] {
  // Table rows hold requirement descriptions (which may mention 「共 N 条记录」); only prose lines
  // can declare how many baseline requirements the document contains.
  if (/^\s*\|/.test(line)) return [];
  const fieldMatches = [...line.matchAll(DECLARED_FIELD_PATTERN)].map((match) => Number(match[1]));
  if (fieldMatches.length > 0) return fieldMatches;
  const numbers = new Set<number>();
  const mentionsRequirement = /需求|条目|基线/.test(line);
  const trimmed = line.trim().replace(/^(?:[-*+>]|\d+[.)])\s*/, "");
  const startsWithTotal = /^(?:本(?:表|需求|节|文档|澄清件)|共|合计|总计|共计|一共)/.test(trimmed);
  const startsWithBareTotal = /^(?:总数|条数|数量|计数)/.test(trimmed);
  const breakdown = /(?:P0|P1|P2|优先级|其中|每种|各类)/.test(line);
  // Inside a baseline section a bare 「共 N 条」/「总数 N 条」 is a count declaration; outside it we
  // only trust lines that explicitly talk about requirements/baseline (so
  // 「基线验证共 3 条命令」 is ignored).
  if (inBaseline || mentionsRequirement) {
    if (mentionsRequirement || startsWithTotal || startsWithBareTotal) {
      if (!breakdown || startsWithTotal || startsWithBareTotal) {
        for (const match of line.matchAll(DECLARED_TOTAL_PATTERN)) numbers.add(Number(match[1]));
        for (const match of line.matchAll(DECLARED_BARE_TOTAL_PATTERN)) numbers.add(Number(match[1]));
        if (numbers.size > 0) return [...numbers];
      }
    }
    if (mentionsRequirement && !breakdown) {
      for (const match of line.matchAll(DECLARED_IDIOM_PATTERN)) numbers.add(Number(match[1]));
    }
  }
  return [...numbers];
}

/**
 * Verify every declared baseline/requirement count (「共 N 条」「合计 N 条」「需求条数：N」…)
 * agrees with the number of unique requirement IDs parsed from all baseline tables.
 *
 * A mismatch is an error naming the declared count, the parsed count, the parsed IDs and the
 * difference; `validateClarification` is also the gate `confirmScope` runs before freezing.
 */
function checkDeclaredRequirementCounts(
  markdown: string,
  requirements: string[],
  out: ValidationResult,
): void {
  const sections = baselineSections(markdown);
  const baselineTitles = new Set(sections.map((section) => section.normalized));
  const declared = new Set<number>();
  let inBaseline = false;
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) inBaseline = baselineTitles.has(normalizeTitle(heading[1]));
    const relevant = inBaseline || (/基线/.test(line) && /需求/.test(line));
    if (!relevant) continue;
    for (const count of declaredCountsInLine(line, inBaseline)) declared.add(count);
  }
  const actual = requirements.length;
  const ids = requirements.join("、") || "(无)";
  for (const count of declared) {
    if (count === actual) continue;
    const difference =
      count > actual ? `声明比解析多 ${count - actual} 条` : `解析比声明多 ${actual - count} 条`;
    out.errors.push(
      `功能需求声明条数不一致：声明 ${count} 条，实际解析到 ${actual} 条（解析到的唯一 ID：${ids}；${difference}）。请修正计数声明或补全/拆分功能需求表格。`,
    );
  }
}

/** Placeholder values that cannot serve as a decidable acceptance-semantics field (IMP-0021). */
const SEMANTICS_PLACEHOLDER =
  /^(无|暂无|待定|待确认|再议|未定|视情况|看情况|tbd|todo|n\/?a|none|-|—|–|…|\.{2,})$/i;
const SEMANTICS_AMBIGUOUS = /TBD|待定|视情况|看情况|再议/i;
const SEMANTICS_SECTION_NAMES = ["验收口径语义", "验收判定语义"];
const SEMANTICS_COLUMNS = ["判定入口", "边界条件", "反证条件", "阈值归属"] as const;

/** Whether a semantics cell is a real, decidable description rather than a placeholder. */
function isDecidableSemanticsValue(value: string): boolean {
  const text = value.trim();
  if (!text) return false;
  if (SEMANTICS_PLACEHOLDER.test(text)) return false;
  if (SEMANTICS_AMBIGUOUS.test(text)) return false;
  return text.replace(/[\s,，。；;：:、（）()\-—–/\\]/g, "").length >= 2;
}

/**
 * IMP-0021/IMP-0035: every REQ needs the verifiable semantics field group
 * (判定入口 | 边界条件 | 反证条件 | 阈值归属) with decidable values. Missing rows, missing
 * columns or placeholder values are errors so the boundary semantics are frozen at clarification
 * time instead of being re-inferred during design.
 */
function acceptanceSourceColumn(table: { headers: string[] }): { source: string; ref: string } {
  const source =
    table.headers.find((header) => {
      const name = normalizeTitle(header);
      return name.includes("来源") && !name.includes("凭证") && !name.includes("ref");
    }) ?? "";
  const ref =
    table.headers.find((header) => {
      const name = normalizeTitle(header);
      return name.includes("来源凭证") || (name.includes("凭证") && name.includes("来源")) || name === "来源ref";
    }) ?? "";
  return { source, ref };
}

function checkAcceptanceSemantics(
  markdown: string,
  requirements: string[],
  label: string,
  out: ValidationResult,
  ctx: { v2?: boolean; state?: RequirementState } = {},
): void {
  const location = `${label}#验收口径语义`;
  const section = findSection(markdown, SEMANTICS_SECTION_NAMES);
  if (!section) {
    pushIssue(out, "ERR-CLAR-005", { label }, location);
    return;
  }
  const table = parseFirstTable(section.body);
  if (!table) {
    pushIssue(out, "ERR-CLAR-006", { label }, location);
    return;
  }
  for (const header of ["REQ", ...SEMANTICS_COLUMNS]) {
    if (!table.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
      pushIssue(out, "ERR-CLAR-007", { label, header }, location);
    }
  }
  const sourceCols = acceptanceSourceColumn(table);
  if (ctx.v2) {
    if (!sourceCols.source || !sourceCols.ref) {
      const missing = [!sourceCols.source ? "来源" : "", !sourceCols.ref ? "来源凭证" : ""].filter(Boolean);
      out.errors.push(
        `[ERR-CLAR-075] ${label}「验收口径语义」缺少列：${missing.join("、")}；新需求每条 REQ 必须标注验收口径来源（提出人/既有契约/评审接受）与来源凭证。`,
      );
    }
  }
  const seen = new Set<string>();
  for (const row of table.rows) {
    const req = cell(row, "REQ").trim();
    if (!req) {
      pushIssue(out, "ERR-CLAR-008", { label }, location);
      continue;
    }
    if (!/^REQ-\d{3}$/.test(req)) {
      pushIssue(out, "ERR-CLAR-009", { label, req }, location);
      continue;
    }
    if (requirements.length > 0 && !requirements.includes(req)) {
      pushIssue(out, "ERR-CLAR-010", { label, req }, location);
    }
    if (seen.has(req)) {
      pushIssue(out, "ERR-CLAR-011", { label, req }, location);
      continue;
    }
    seen.add(req);
    for (const column of SEMANTICS_COLUMNS) {
      const value = cell(row, column).trim();
      if (!isDecidableSemanticsValue(value)) {
        pushIssue(
          out,
          "ERR-CLAR-012",
          { label, req, column, value: value || "(空)" },
          location,
        );
      }
    }
    if (ctx.v2 && sourceCols.source && sourceCols.ref) {
      const sourceText = cell(row, sourceCols.source).trim();
      const refText = cell(row, sourceCols.ref).trim();
      checkAcceptanceSource(req, sourceText, refText, ctx.state, out);
    }
  }
  for (const req of requirements) {
    if (!seen.has(req)) {
      pushIssue(out, "ERR-CLAR-013", { label, req }, location);
    }
  }
}

const ACCEPTANCE_SOURCE_PLACEHOLDER = /^(无|暂无|待定|待确认|tbd|todo|n\/?a|none|-|—|…)$/i;

/** K8: every REQ's acceptance semantics must declare where it came from and its credential. */
function checkAcceptanceSource(
  req: string,
  sourceText: string,
  refText: string,
  state: RequirementState | undefined,
  out: ValidationResult,
): void {
  if (!sourceText || ACCEPTANCE_SOURCE_PLACEHOLDER.test(sourceText)) {
    out.errors.push(
      `[ERR-CLAR-075] REQ ${req} 的验收口径缺少来源（提出人/既有契约/评审接受）。`,
    );
    return;
  }
  if (!refText || ACCEPTANCE_SOURCE_PLACEHOLDER.test(refText)) {
    out.errors.push(
      `[ERR-CLAR-075] REQ ${req} 的验收口径缺少来源凭证（Q-NNN/文件#符号/IF-xxx/评审阶段+round/ESC-xxx）。`,
    );
    return;
  }
  const proposer = /提出人|proposer/i.test(sourceText);
  const existing = /既有契约|existing/i.test(sourceText);
  const reviewer = /评审|reviewer/i.test(sourceText);
  if (proposer) {
    const questionRefs = [...refText.matchAll(/\bQ-\d{3}\b/g)].map((match) => match[0]);
    const confRefs = [...refText.matchAll(/\bCONF-\d{3}\b/g)].map((match) => match[0]);
    if (questionRefs.length === 0 && confRefs.length === 0) {
      out.errors.push(
        `[ERR-CLAR-075] REQ ${req} 标注来源为提出人，但来源凭证缺少 Q-NNN（提出问题）或 CONF-NNN（确认记录）。`,
      );
      return;
    }
    if (state) {
      for (const id of questionRefs) {
        const question = (state.questions ?? []).find((item) => item.id === id);
        if (!question) {
          out.errors.push(`[ERR-CLAR-075] REQ ${req} 的来源凭证引用了不存在的确认问题 ${id}。`);
        } else if (question.status !== "answered") {
          out.errors.push(`[ERR-CLAR-075] REQ ${req} 的来源凭证引用的 ${id} 尚未回答。`);
        } else if (!["incorporated", "no-impact"].includes(question.disposition ?? "")) {
          out.errors.push(
            `[ERR-CLAR-075] REQ ${req} 的来源凭证引用的 ${id} 尚未处置为 incorporated/no-impact。`,
          );
        }
      }
      for (const id of confRefs) {
        if (!(state.confirmations ?? []).some((record) => record.id === id || record.confirmationId === id)) {
          out.errors.push(`[ERR-CLAR-075] REQ ${req} 的来源凭证引用了不存在的确认记录 ${id}。`);
        }
      }
    }
    return;
  }
  if (existing) {
    if (!/(?:[A-Za-z0-9_./-]+\.[A-Za-z0-9]+#[\w$.-]+|\b(?:IF|FIELD|FRAME|UI|REQ)-\d{3}\b)/.test(refText)) {
      out.errors.push(
        `[ERR-CLAR-075] REQ ${req} 标注来源为既有契约，但来源凭证必须引用真实存在来源（文件#符号 / IF-xxx / 契约项 ID / REQ-xxx）。`,
      );
    }
    return;
  }
  if (reviewer) {
    if (!/(?:clarification_review|simple_review|design_p1_review|design_p2_review|code_review|test_code_review|评审|round|r\d|\bF-\d{3}\b|\bESC-\d{3}\b)/i.test(refText)) {
      out.errors.push(
        `[ERR-CLAR-075] REQ ${req} 标注来源为评审接受，但来源凭证必须引用已批准评审阶段+round 或 finding/ESC ID。`,
      );
      return;
    }
    if (state) {
      const escIds = [...refText.matchAll(/\bESC-\d{3}\b/g)].map((match) => match[0]);
      for (const id of escIds) {
        const escalation = (state.escalations ?? []).find((item) => item.id === id);
        if (!escalation || escalation.status !== "resolved") {
          out.errors.push(`[ERR-CLAR-075] REQ ${req} 的来源凭证引用的 ${id} 不存在或尚未 resolved。`);
        }
      }
    }
    return;
  }
  out.errors.push(
    `[ERR-CLAR-075] REQ ${req} 的验收口径来源「${sourceText}」非法；只能是 提出人 / 既有契约 / 评审接受。`,
  );
}

const CONSTRAINT_SECTION_NAMES = ["约束继承与新增", "约束继承与新增分区"];
const CONSTRAINT_CLASSIFICATIONS = ["继承自基线", "新增", "待定"] as const;
const CONSTRAINT_PLACEHOLDER =
  /^(无|暂无|待定|待确认|tbd|todo|n\/?a|none|-|—|–|…)$/i;

/** Escalation IDs that appear as real `ESC-NNN` tokens in a cell (never a bare `ESC-` substring). */
function escalationIdsOf(text: string): string[] {
  return [...new Set([...text.matchAll(/\bESC-\d{3}\b/g)].map((match) => match[0]))];
}

/** Whether a state uses structured acceptance references (new requirements) or legacy derivation. */
function structuredRefs(state: RequirementState | undefined): boolean {
  return state?.escalationRefMode === "structured";
}

function splitKeyCell(value: string): string[] {
  const keys: string[] = [];
  for (const piece of value.split(/[、,，;；]+/)) {
    const key = canonicalAcceptanceKey(piece);
    if (key && !keys.includes(key.canonical)) keys.push(key.canonical);
  }
  return keys;
}

/**
 * Pending-constraint acceptance (IMP-0017 / TODO #35): only a resolved escalation whose
 * `acceptedItems` exactly accepts the constraint key disposes it. The free-text `decision` is never
 * consulted; the source cell must contain the actual ESC ID that accepts the key.
 */
function pendingConstraintIssue(
  state: RequirementState | undefined,
  constraint: string,
  source: string,
  explicitKeyCell: string | undefined,
  rowHasKeyColumn: boolean,
): { code: "ERR-ESC-001" | "ERR-ESC-002" | "ERR-ESC-004"; id?: string; message: string } | undefined {
  const ids = escalationIdsOf(source);
  if (ids.length === 0) {
    return {
      code: "ERR-ESC-001",
      message: `[ERR-ESC-001] 待定约束「${constraint}」未获真人裁决：来源/依据列必须写出实际 ESC-xxx（如 ESC-001）并接受该项；待定项不得带入下游。`,
    };
  }
  const structured = structuredRefs(state);
  let keys: string[];
  if (explicitKeyCell && explicitKeyCell.trim() && !CONSTRAINT_PLACEHOLDER.test(explicitKeyCell.trim())) {
    keys = splitKeyCell(explicitKeyCell);
  } else if (structured) {
    if (!rowHasKeyColumn || !explicitKeyCell?.trim()) {
      return {
        code: "ERR-ESC-002",
        message: `[ERR-ESC-002] 待定约束「${constraint}」缺少结构化「接受项键」列值：新需求必须在约束表「接受项键」列写出被接受的精确键（默认取约束文本，如 ${constraint}），并在来源列注明 ESC-xxx。`,
      };
    }
    keys = [];
  } else {
    const label = canonicalAcceptanceKey(constraint);
    keys = label ? [label.canonical] : [];
  }
  if (keys.length === 0) {
    const label = canonicalAcceptanceKey(constraint);
    keys = label ? [label.canonical] : [];
  }
  if (keys.length === 0) {
    return {
      code: "ERR-ESC-002",
      message: `[ERR-ESC-002] 待定约束「${constraint}」无法推导接受项键：请在「接受项键」列写明精确键（如 ${constraint}）。`,
    };
  }
  for (const id of ids) {
    const escalation = (state?.escalations ?? []).find((entry) => entry.id === id);
    if (!escalation) {
      return {
        code: "ERR-ESC-001",
        id,
        message: `[ERR-ESC-001] 待定约束「${constraint}」未获真人裁决：引用的升级 ${id} 不存在。`,
      };
    }
    if (escalation.status !== "resolved") {
      return {
        code: "ERR-ESC-001",
        id,
        message: `[ERR-ESC-001] 待定约束「${constraint}」未获真人裁决：引用的升级 ${id} 尚未由真人解决（当前 ${escalation.status}）。`,
      };
    }
  }
  const escalations = ids
    .map((id) => (state?.escalations ?? []).find((entry) => entry.id === id))
    .filter((entry): entry is Escalation => Boolean(entry));
  const acceptedSomewhere = (key: string) =>
    escalations.some((escalation) => escalationAcceptsKey(escalation, key));
  const rejected = keys.filter((key) => !acceptedSomewhere(key));
  if (rejected.length > 0) {
    const first = escalations[0];
    const guidance = describeAcceptableKeys(first, rejected);
    return {
      code: "ERR-ESC-004",
      id: first?.id,
      message: `[ERR-ESC-004] 待定约束「${constraint}」未获真人裁决：引用的升级 ${ids.join("、")} 未接受该项（期望键：${rejected.join("、")}；${guidance}）；待定项不得带入下游。`,
    };
  }
  return undefined;
}

/**
 * IMP-0017/IMP-0034: design artifacts must partition constraints into inherited vs
 * new/pending. New constraints need a provenance source; pending ones must be explicitly disposed
 * by a resolved human escalation before they can enter a downstream stage.
 */
function checkConstraintInheritance(
  markdown: string,
  state: RequirementState | undefined,
  label: string,
  out: ValidationResult,
): void {
  const section = findSection(markdown, CONSTRAINT_SECTION_NAMES);
  if (!section) {
    out.errors.push(
      `${label}缺少「约束继承与新增」章节：必须以分区表列出 约束 | 分类（继承自基线/新增/待定） | 来源/依据。`,
    );
    return;
  }
  const table = parseFirstTable(section.body);
  if (!table) {
    out.errors.push(
      `${label}「约束继承与新增」缺少 Markdown 表格（约束 | 分类（继承自基线/新增/待定） | 来源/依据）。`,
    );
    return;
  }
  for (const header of ["约束", "分类", "来源"]) {
    if (!table.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
      out.errors.push(`${label}「约束继承与新增」表格缺少列：${header}`);
    }
  }
  if (table.rows.length === 0) {
    out.errors.push(`${label}「约束继承与新增」表格没有数据行。`);
    return;
  }
  const hasKeyColumn = table.headers.some((value) =>
    normalizeTitle(value).includes(normalizeTitle("接受项键")),
  );
  if (structuredRefs(state) && !hasKeyColumn) {
    pushIssue(
      out,
      "ERR-ESC-002",
      { label, example: "约束文本或显式键（如 TC-007）" },
      `${label}#约束继承与新增`,
    );
  }
  let legacyKeyWarned = false;
  for (const row of table.rows) {
    const constraint = cell(row, "约束").trim();
    const classification = cell(row, "分类").trim();
    const source =
      cell(row, "来源/依据").trim() ||
      cell(row, "来源").trim() ||
      cell(row, "依据").trim();
    const keyCell = cell(row, "接受项键").trim();
    if (!constraint) {
      out.errors.push(`${label}「约束继承与新增」存在缺少约束内容的行。`);
      continue;
    }
    const kind = CONSTRAINT_CLASSIFICATIONS.find((item) => classification.includes(item));
    if (!kind) {
      out.errors.push(
        `${label}「约束继承与新增」约束「${constraint}」的分类非法或缺失（当前：${classification || "(空)"}）；只能是 继承自基线 / 新增 / 待定。`,
      );
      continue;
    }
    if (kind === "继承自基线") {
      if (!source || CONSTRAINT_PLACEHOLDER.test(source)) {
        out.errors.push(
          `${label}「约束继承与新增」继承约束「${constraint}」缺少来源/依据（如澄清件 REQ-xxx）。`,
        );
      }
      continue;
    }
    if (kind === "新增") {
      if (
        !source ||
        CONSTRAINT_PLACEHOLDER.test(source) ||
        !/(REQ-\d{3}|FP-\d{3}|ANG-\d{2}|Q-\d{3}|ESC-\d{3}|CR-\d{3}|澄清|提出人|确认|基线|文档|规范|既有|评审|一阶段设计|二阶段设计|设计件)/.test(
          source,
        )
      ) {
        out.errors.push(
          `${label}「约束继承与新增」新增约束「${constraint}」必须标明来源（REQ/ANG/Q-/ESC-/澄清件/提出人确认/基线文档）或发起澄清。`,
        );
      }
      continue;
    }
    // Pending constraint: only a resolved escalation whose acceptedItems exactly accept the
    // constraint key, bound to the actual ESC ID written in the source column, disposes it.
    const pendingIssue = pendingConstraintIssue(
      state,
      constraint,
      source,
      keyCell,
      hasKeyColumn,
    );
    if (pendingIssue) {
      const sink: ValidationResult = out;
      const params: Record<string, string | number> = {
        label,
        constraint,
        id: pendingIssue.id ?? "ESC-xxx",
        expected: pendingIssue.message,
        accepted: "（见期望键）",
        example: constraint,
        items: "（见说明）",
      };
      // Emit the structured code; keep the human message carrying the pending-constraint detail.
      if (!out.issues) out.issues = [];
      const structured = issue(pendingIssue.code, params, `${label}#约束继承与新增`);
      structured.message = pendingIssue.message;
      out.issues.push(structured);
      sink.errors.push(pendingIssue.message);
    } else if (!structuredRefs(state) && (!hasKeyColumn || !keyCell) && !legacyKeyWarned) {
      legacyKeyWarned = true;
      out.warnings.push(
        `${label}「约束继承与新增」缺少「接受项键」列（legacy 推导）：请补 接受项键（精确键，默认取约束文本）以使用结构化引用。`,
      );
    }
  }
}

function validateClarificationInMode(
  markdown: string,
  denylist = DEFAULT_TECH_STACK_DENYLIST,
  state?: RequirementState,
): ValidationResult {
  const out = result();
  const enforcedNfr = nfrEnforced(state);
  const v2 = Boolean(state && isWorkflowV2(state));
  requireSections(
    markdown,
    [
      { label: "背景与目标" },
      { label: "功能需求" },
      { label: "范围内" },
      { label: "范围外", aliases: ["范围外（明确不做）", "明确不做"] },
      { label: "假设与依赖" },
      { label: "功能原型" },
      { label: "非功能指标", aliases: ["非功能约束", "非功能需求"] },
      { label: "范围冻结声明" },
    ],
    out,
    { missing: "ERR-CLAR-001", empty: "ERR-CLAR-002" },
  );

  const rows = collectBaselineRequirementRows(markdown, out);
  const requirements: string[] = [];
  const seenReqRows = new Map<string, number>();
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const id = cell(row, "ID").trim();
    if (!/^REQ-\d{3}$/.test(id)) {
      pushIssue(out, "ERR-CLAR-020", { id: id || "(空)" }, "澄清件#功能需求");
    } else if (seenReqRows.has(id)) {
      // TODO 76/K4: duplicate REQ ID is an error even when the declared count equals the unique
      // count (same table or across multiple baseline tables).
      pushIssue(
        out,
        "ERR-CLAR-076",
        { id, first: seenReqRows.get(id)! + 1, duplicate: rowIndex + 1 },
        "澄清件#功能需求",
      );
    } else {
      seenReqRows.set(id, rowIndex);
      requirements.push(id);
    }
    if (!cell(row, "验收标准").trim()) {
      pushIssue(out, "ERR-CLAR-021", { id: id || "(空)" }, "澄清件#功能需求");
    }
    if (!cell(row, "功能描述").trim()) {
      pushIssue(out, "ERR-CLAR-022", { id: id || "(空)" }, "澄清件#功能需求");
    }
  }
  if (requirements.length === 0) {
    pushIssue(out, "ERR-CLAR-023", undefined, "澄清件#功能需求");
  }
  checkAcceptanceSemantics(markdown, requirements, "澄清件", out, { v2, state });
  checkDeclaredRequirementCounts(markdown, requirements, out);

  const outOfScope = sectionText(markdown, ["范围外", "范围外（明确不做）", "明确不做"]).trim();
  const outOfScopeText = outOfScope.replace(/^[-*]\s*/gm, "").trim();
  if (!outOfScopeText || /^(无|暂无|待定|-)+$/.test(outOfScopeText)) {
    pushIssue(out, "ERR-CLAR-024", undefined, "澄清件#范围外");
  }
  checkScopeOutOfScopeQuality(markdown, out, { v2 });
  const scopeBounding = checkScopeBounding(markdown, out, { v2 });
  checkScopeOverlap(markdown, out);

  checkAmbiguity(markdown, out);
  checkTechStack(markdown, out, denylist);
  checkTechStackConfirmation(markdown, out, { v2, state });

  const prototype = sectionText(markdown, ["功能原型"]);
  if (prototype.trim().length < 30) {
    out.errors.push("功能原型内容过少：需要入口、角色、操作步骤、输入/输出示例、错误/边界示例。");
  } else {
    if (!/(输入|命令|请求|操作)/.test(prototype)) {
      out.errors.push("功能原型缺少输入/命令/操作说明。");
    }
    if (!/(输出|响应|结果|预期)/.test(prototype)) {
      out.errors.push("功能原型缺少输出/响应/结果说明。");
    }
    if (!/(```|示例|\$ |输入：|输出：)/.test(prototype)) {
      out.errors.push("功能原型缺少可执行示例（命令块或输入/输出示例）。");
    }
  }

  const nfrSection = findSection(markdown, ["非功能指标", "非功能约束", "非功能需求"]);
  const nfrApplicabilityMode = nfrApplicabilityEnforced(state);
  const h3ApplicabilityTable =
    nfrSection &&
    parseAllTables(nfrSection.body).find((table) => {
      const headers = table.headers.map((header) => normalizeTitle(header));
      return (
        headers.some((header) => header.includes("适用性")) &&
        headers.some((header) => header.includes("反证") || header.includes("触发"))
      );
    });
  const useH3 = nfrApplicabilityMode || Boolean(h3ApplicabilityTable);
  const h3Metric = useH3
    ? nfrMetricTable(markdown, "clarification")
    : { sectionFound: false as const };
  const nfrTable = useH3 ? h3Metric.table : (nfrSection ? parseFirstTable(nfrSection.body) : undefined);
  const nfrIndicators: string[] = [];
  const nfrIds: string[] = [];
  const nfrRows: NfrMetricRow[] = [];
  let nfrApplicabilityData: unknown;
  if (useH3) {
    const precheck = nfrApplicabilityMode
      ? nfrApplicabilityPrecheck({ requirementMarkdown: markdown })
      : { triggers: [], presumedCategories: [], ignoredSignals: [] };
    const checked = checkNfrApplicability(markdown, {
      kind: "clarification",
      mode: "standard",
      requirements,
      precheck,
    });
    out.errors.push(...checked.validation.errors);
    out.warnings.push(...checked.validation.warnings);
    nfrApplicabilityData = checked.decision;
    nfrIndicators.push(...checked.decision.indicators);
    for (const metric of checked.decision.metrics) {
      if (metric.nfrId) nfrIds.push(metric.nfrId);
    }
    if (nfrTable) {
      checkNfrIdRules(markdown, "clarification", "澄清件", nfrTable, enforcedNfr, state, out, nfrIds);
    }
    nfrRows.push(...parseNfrRows(markdown, "clarification").rows);
  } else if (!nfrTable) {
    out.errors.push("NFR 分析表必须使用 Markdown 表格，包含类别、指标、目标值、测量方法、适用性/理由、优先级。");
  } else {
    for (const header of ["类别", "指标", "目标值", "测量方法", "适用性/理由", "优先级"]) {
      if (!nfrTable.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
        out.errors.push(`NFR 分析表缺少列：${header}`);
      }
    }
    checkNfrIdRules(
      markdown,
      "clarification",
      "澄清件",
      nfrTable,
      enforcedNfr,
      state,
      out,
      nfrIds,
    );
    nfrRows.push(...parseNfrRows(markdown, "clarification").rows);
    const catalog = new Set<string>(NFR_CATEGORIES);
    const categories = new Set<string>();
    for (const row of nfrTable.rows) {
      const category = cell(row, "类别").trim();
      const indicator = cell(row, "指标").trim();
      const target = cell(row, "目标值").trim();
      const measure = cell(row, "测量方法").trim();
      const applicability =
        cell(row, "适用性/理由").trim() ||
        cell(row, "适用性").trim() ||
        cell(row, "理由").trim();
      if (!catalog.has(category)) {
        out.errors.push(nfrCategoryError(category));
      } else {
        categories.add(category);
      }
      if (/不适用/.test(applicability)) {
        const reason = applicability
          .replace(/不适用/g, "")
          .replace(/[：:（）()\s]/g, "");
        if (reason.length < 2) {
          out.errors.push(`NFR 类别“${category || "(空)"}”标注不适用但缺少理由。`);
        }
      } else if (/适用/.test(applicability)) {
        if (!indicator) out.errors.push(`NFR 类别“${category || "(空)"}”缺少指标。`);
        if (!target || /^[—\-]+$/.test(target)) {
          out.errors.push(`NFR 指标“${indicator || category || "(空)"}”缺少目标值。`);
        }
        if (!measure || /^[—\-]+$/.test(measure)) {
          out.errors.push(`NFR 指标“${indicator || category || "(空)"}”缺少测量方法。`);
        }
        if (indicator) nfrIndicators.push(indicator);
      } else {
        out.errors.push(
          `NFR 类别“${category || "(空)"}”的适用性必须明确写“适用”或“不适用+理由”。`,
        );
      }
    }
    // K10: v2 removes the fixed row/category/applicable-count thresholds (zero-applicable NFR is
    // allowed; applicability is risk-derived). Legacy keeps the old hard bars.
    if (!v2) {
      if (nfrTable.rows.length < 8) {
        out.errors.push(`NFR 分析表至少需要 8 行（当前 ${nfrTable.rows.length} 行）。`);
      }
      if (categories.size < 6) {
        out.errors.push(`NFR 分析表至少覆盖 6 个标准类别（当前 ${categories.size} 个）。`);
      }
      if (nfrIndicators.length === 0) {
        out.errors.push("至少需要一个适用的 NFR 指标。");
      }
    } else if (nfrTable.rows.length === 0) {
      out.errors.push("NFR 分析表至少需要一行（可为「不适用：理由」的零适用记录）。");
    }
  }

  checkClarificationAngles(markdown, out, { v2 });
  if (v2) checkScopeBoundingRisk(markdown, out);
  checkUiClarification(markdown, out);

  const designRegistry = buildDesignRegistry({ mode: "standard", clarificationMarkdown: markdown });
  // TODO 76/K4: registry errors are merged into the clarification validation itself (never
  // deferred to a later stage).
  mergeDesignRegistry(out, designRegistry);
  if (nfrApplicabilityMode) {
    const catalog = buildTestPointCatalog({
      mode: "standard",
      clarificationMarkdown: markdown,
    });
    for (const error of catalog.errors) out.errors.push(`[ERR-TEST-060] ${error}`);
    (out.data as Record<string, unknown> | undefined) ?? undefined;
    nfrApplicabilityData = (nfrApplicabilityData ?? {}) as Record<string, unknown>;
    (nfrApplicabilityData as Record<string, unknown>).testPointCatalogDigest = catalog.digest;
  }
  out.data = {
    requirements,
    nfrIndicators,
    nfrIds,
    nfrRows,
    ...(nfrApplicabilityMode ? { nfrApplicability: nfrApplicabilityData } : {}),
    notDoCapabilities: scopeBounding.candidates
      .filter((candidate) => candidate.verdict === "不做" || candidate.verdict === "下期")
      .map((candidate) => candidate.name),
    angleNotDo: scopeBounding.angleRows,
    designRegistry,
  } satisfies ClarificationData;
  return out;
}

export interface FeasibilityData {
  verdict: "feasible" | "conditional" | "not_feasible";
  conditions: string[];
}

const FEASIBILITY_VERDICT_MAP: Record<string, FeasibilityData["verdict"]> = {
  feasible: "feasible",
  可行: "feasible",
  conditional: "conditional",
  有条件可行: "conditional",
  not_feasible: "not_feasible",
  不可行: "not_feasible",
};

/** Strict verdict line: `结论枚举：feasible` or `结论：可行` (anchored whole line). */
function strictFeasibilityVerdict(markdown: string): FeasibilityData["verdict"] | undefined {
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const match = /^\s*(?:[-*]\s*)?(?:结论枚举|结论)\s*[:：]\s*`?(feasible|conditional|not_feasible|有条件可行|不可行|可行)`?\s*[。.]?\s*$/i.exec(
      line,
    );
    if (!match) continue;
    const key = match[1].toLowerCase();
    return FEASIBILITY_VERDICT_MAP[key] ?? FEASIBILITY_VERDICT_MAP[match[1]];
  }
  return undefined;
}

/** Negation-aware legacy fallback (`不是不可行，而是有条件可行` must be conditional, not not_feasible). */
function fallbackFeasibilityVerdict(conclusion: string): FeasibilityData["verdict"] | undefined {
  const cleaned = conclusion
    .replace(/(?:不是|并非|并不是|绝非|不会|不排除|不能说是)\s*[^，。；\n]{0,4}?不可行/g, "")
    .replace(/(?:不是|并非)\s*不可行/g, "");
  if (/有条件可行/.test(cleaned)) return "conditional";
  if (/不可行/.test(cleaned)) return "not_feasible";
  if (/可行/.test(cleaned)) return "feasible";
  return undefined;
}

export function validateFeasibility(
  markdown: string,
  options: { v2?: boolean } = {},
): ValidationResult {
  const out = result();
  requireSections(
    markdown,
    [
      { label: "结论" },
      { label: "依据" },
      { label: "风险与应对", aliases: ["风险"] },
    ],
    out,
    { missing: "ERR-FEAS-001", empty: "ERR-FEAS-002" },
  );
  const conclusion = sectionText(markdown, ["结论"]);
  let verdict = strictFeasibilityVerdict(markdown);
  if (!verdict) {
    if (options.v2) {
      out.errors.push(
        "[ERR-CLAR-071] 可行性结论必须使用严格枚举字段（结论枚举：feasible | conditional | not_feasible 或 结论：可行 / 有条件可行 / 不可行 独立行）；不能用自由文本子串判定（如“不是不可行，而是有条件可行”须配合枚举字段）。",
      );
    }
    verdict = fallbackFeasibilityVerdict(conclusion);
  }
  if (!verdict) {
    pushIssue(out, "ERR-FEAS-010", undefined, "可行性#结论");
    verdict = "feasible";
  }

  const conditionText = sectionText(markdown, ["前置条件"]).trim();
  const conditions = conditionText
    .split("\n")
    .map((line) => line.replace(/^[-*]\s*/, "").trim())
    .filter((line) => line && !/^无$/.test(line));
  if (verdict === "conditional" && conditions.length === 0) {
    pushIssue(out, "ERR-FEAS-011", undefined, "可行性#前置条件");
  }
  if (options.v2) {
    const basis = sectionText(markdown, ["依据"]).replace(/[\s>#*`\-|]/g, "");
    const basisHasEvidence =
      /(现有实现|现有代码|代码位置|技术约束|资源|依赖|[\w./-]+\.(?:ts|js|mjs|py|go|java|json|md)|\b(?:REQ|IF|MOD|FIELD)-\d{3}\b)/.test(
        sectionText(markdown, ["依据"]),
      );
    if (basis.length < 30 || !basisHasEvidence || /^(待补充|无|暂无|tbd|todo)/i.test(basis)) {
      out.errors.push(
        "[ERR-CLAR-072] 可行性「依据」必须包含实质内容（≥30 字符）与可核查要素（现有实现/代码位置/技术约束/资源/依赖/文件或 ID 引用），不能只有标题或占位。",
      );
    }
    const riskText = sectionText(markdown, ["风险与应对", "风险"]);
    const riskCompact = riskText.replace(/\s/g, "");
    if (
      riskCompact.length < 20 ||
      !/(应对|缓解|降级|回退|验证|措施|监控|修复)/.test(riskText) ||
      /^(待补充|无|暂无|tbd|todo)/i.test(riskCompact)
    ) {
      out.errors.push(
        "[ERR-CLAR-072] 可行性「风险与应对」必须包含具体风险与应对措施（≥20 字符，含应对/缓解/降级/回退/验证等），不能只有标题或占位。",
      );
    }
    if (verdict === "conditional") {
      const missingCriterion = conditions.filter(
        (line) => !/(?:完成标准|验收)\s*[:：]/.test(line),
      );
      if (missingCriterion.length > 0) {
        out.errors.push(
          `[ERR-CLAR-073] 有条件可行的每条前置条件必须包含可验证完成标准（完成标准：<可判定方式> / 验收：...）；缺少完成标准：${missingCriterion.join("；")}`,
        );
      }
    }
  }
  out.data = { verdict, conditions } satisfies FeasibilityData;
  return out;
}

export interface StateTransition {
  current: string;
  event: string;
  guard: string;
  next: string;
  action: string;
}

function validateReuseAnalysis(
  section: string,
  label: string,
  requiredHeaders: string[],
  mode: "p1" | "p2",
  out: ValidationResult,
): void {
  const text = section.trim();
  const table = parseFirstTable(section);
  const noExisting =
    /(无复用|无改造|不涉及现有|无现有流程|没有现有流程|全新需求)/.test(text);
  if (!table) {
    if (noExisting && text.length >= 40) return;
    out.errors.push(
      `${label}需要 Markdown 表格（${requiredHeaders.join("、")}）；若确实无复用/改造，请明确说明并给出理由。`,
    );
    return;
  }
  for (const header of requiredHeaders) {
    if (!table.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
      out.errors.push(`${label}表格缺少列：${header}`);
    }
  }
  if (table.rows.length === 0) {
    out.errors.push(`${label}表格没有数据行。`);
    return;
  }
  const placeholder =
    /现有调用链步骤|文件\/符号\/入口|需要改动的文件或符号|改造后的调用顺序|数据\/状态如何变化|兼容性与回滚方式/;
  const meaningfulRows = table.rows.filter(
    (row) => !placeholder.test(Object.values(row).join(" ")),
  );
  if (meaningfulRows.length === 0) {
    out.errors.push(`${label}表格仍是模板占位内容，请填入真实的流程、文件/符号与改造点。`);
  }
  if (!/(ci_codegraph|codegraph|ast_search|grep|read)/i.test(text)) {
    out.errors.push(`${label}缺少工具证据（ci_codegraph_*、ci_ast_search 或回退说明）。`);
  }
  if (!/(兼容|回归|影响)/.test(text)) {
    out.errors.push(`${label}缺少兼容/回归/影响说明。`);
  }
  const rows = meaningfulRows.length > 0 ? meaningfulRows : table.rows;
  if (mode === "p1") {
    if (!rows.some((row) => /复用|改造|新建/.test(cell(row, "处理方式")))) {
      out.errors.push(`${label}至少一行需要明确“复用/改造/新建”的处理方式。`);
    }
    if (!rows.some((row) => cell(row, "改造点").trim().length > 0)) {
      out.errors.push(`${label}至少一行需要写明改造点。`);
    }
  } else {
    if (!rows.some((row) => cell(row, "改造后流程").trim().length > 0)) {
      out.errors.push(`${label}至少一行需要写明改造后流程。`);
    }
    if (!rows.some((row) => cell(row, "变更点").trim().length > 0)) {
      out.errors.push(`${label}至少一行需要写明变更点（文件/符号）。`);
    }
  }
}

export interface P1Data {
  fps: string[];
  tps: string[];
  nfrIndicators: string[];
  nfrIds: string[];
  stateTransitions: StateTransition[];
  designRegistry: DesignRegistry;
}

function validateP1InMode(
  markdown: string,
  clarificationMarkdown: string,
  state?: RequirementState,
): ValidationResult {
  const out = result();
  const mode = getSectionMode();
  requireSections(
    markdown,
    [
      { label: "功能点分解" },
      { label: "现状与影响分析" },
      { label: "原流程复用与改造分析", aliases: ["复用与改造分析"] },
      { label: "流程与状态设计", aliases: ["流程与状态"] },
      { label: "可靠性设计" },
      { label: "DFX 设计", aliases: ["DFX设计", "NFR/DFX 设计"] },
      { label: "功能测试点" },
      { label: "追踪矩阵" },
    ],
    out,
    { missing: "ERR-DSGN-001", empty: "ERR-DSGN-002" },
  );

  const clarification = validateClarification(
    clarificationMarkdown,
    DEFAULT_TECH_STACK_DENYLIST,
    state,
  );
  const requirements =
    (clarification.data?.requirements as string[] | undefined) ?? [];
  const nfrIndicators =
    (clarification.data?.nfrIndicators as string[] | undefined) ?? [];
  const nfrIds = (clarification.data?.nfrIds as string[] | undefined) ?? [];

  const fpRows = requireTable(
    markdown,
    ["功能点分解"],
    ["ID", "名称", "对应REQ", "描述", "验收标准"],
    "功能点分解",
    out,
    { missing: "ERR-DSGN-001", noTable: "ERR-DSGN-010", missingColumn: "ERR-DSGN-011", noRows: "ERR-DSGN-012" },
  );
  const fps: string[] = [];
  const fpToReqs = new Map<string, string[]>();
  for (const row of fpRows) {
    const id = cell(row, "ID").trim();
    if (!/^FP-\d{3}$/.test(id)) {
      out.errors.push(`功能点 ID 非法：${id || "(空)"}，期望 FP-001。`);
      continue;
    }
    fps.push(id);
    const refs = extractIds(cell(row, "对应REQ"), "REQ");
    fpToReqs.set(id, refs);
    if (refs.length === 0) {
      out.errors.push(`功能点 ${id} 未关联任何 REQ。`);
    }
    for (const ref of refs) {
      if (!requirements.includes(ref)) {
        out.errors.push(`功能点 ${id} 引用了不存在的需求 ${ref}。`);
      }
    }
    if (!cell(row, "验收标准").trim()) {
      out.errors.push(`功能点 ${id} 缺少验收标准。`);
    }
  }
  for (const req of requirements) {
    if (![...fpToReqs.values()].some((refs) => refs.includes(req))) {
      out.errors.push(`需求 ${req} 没有被任何功能点覆盖。`);
    }
  }

  const tpRows = requireTable(
    markdown,
    ["功能测试点"],
    ["ID", "对应FP", "前置条件", "步骤", "预期结果"],
    "功能测试点",
    out,
    { missing: "ERR-DSGN-001", noTable: "ERR-DSGN-010", missingColumn: "ERR-DSGN-011", noRows: "ERR-DSGN-012" },
  );
  const tps: string[] = [];
  const tpToFps = new Map<string, string[]>();
  for (const row of tpRows) {
    const id = cell(row, "ID").trim();
    if (!/^TP-\d{3}$/.test(id)) {
      out.errors.push(`测试点 ID 非法：${id || "(空)"}，期望 TP-001。`);
      continue;
    }
    tps.push(id);
    const refs = extractIds(cell(row, "对应FP"), "FP");
    tpToFps.set(id, refs);
    if (refs.length === 0) {
      out.errors.push(`测试点 ${id} 未关联任何 FP。`);
    }
    for (const ref of refs) {
      if (!fps.includes(ref)) {
        out.errors.push(`测试点 ${id} 引用了不存在的功能点 ${ref}。`);
      }
    }
    if (!cell(row, "预期结果").trim()) {
      out.errors.push(`测试点 ${id} 缺少预期结果。`);
    }
  }
  for (const fp of fps) {
    if (![...tpToFps.values()].some((refs) => refs.includes(fp))) {
      out.errors.push(`功能点 ${fp} 没有被任何测试点覆盖。`);
    }
  }

  const reliability = sectionText(markdown, ["可靠性设计"]);
  for (const keyword of ["故障模式", "重试", "超时", "幂等", "降级", "一致性", "安全", "可观测"]) {
    if (!reliability.includes(keyword)) {
      out.errors.push(`可靠性设计缺少内容：${keyword}`);
    }
  }

  const impact = sectionText(markdown, ["现状与影响分析"]);
  if (impact.trim().length < 30) {
    out.errors.push("现状与影响分析内容过少：需要现有架构、相关模块、受影响调用方/测试与工具结论。");
  } else {
    if (!/(ci_codegraph|codegraph|ast_search|grep|read)/i.test(impact)) {
      out.errors.push("现状与影响分析缺少工具证据（ci_codegraph_*、ci_ast_search 或回退说明）。");
    }
    if (!/(调用方|影响面|受影响|模块)/.test(impact)) {
      out.errors.push("现状与影响分析缺少受影响调用方/模块/影响面说明。");
    }
  }

  const reuse = sectionText(markdown, ["原流程复用与改造分析", "复用与改造分析"]);
  validateReuseAnalysis(
    reuse,
    "原流程复用与改造分析",
    ["原流程", "现有实现", "处理方式", "改造点", "兼容"],
    "p1",
    out,
  );

  const stateSection = sectionText(markdown, ["流程与状态设计", "流程与状态"]);
  const stateTransitions: StateTransition[] = [];
  if (!stateSection.trim()) {
    out.errors.push("缺少流程与状态设计内容。");
  } else {
    const stateTable = parseFirstTable(stateSection);
    if (!stateTable) {
      if (!/无状态转移/.test(stateSection) || stateSection.trim().length < 20) {
        out.errors.push(
          "流程与状态设计需要状态转移表（当前状态、事件、守卫、下一状态、动作），或明确说明“无状态转移”及理由。",
        );
      }
    } else {
      for (const header of ["当前状态", "事件", "守卫", "下一状态", "动作"]) {
        if (!stateTable.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
          out.errors.push(`状态转移表缺少列：${header}`);
        }
      }
      for (const row of stateTable.rows) {
        const current = cell(row, "当前状态").trim();
        const event = cell(row, "事件").trim();
        stateTransitions.push({
          current,
          event,
          guard: cell(row, "守卫").trim(),
          next: cell(row, "下一状态").trim(),
          action: cell(row, "动作").trim(),
        });
        if (!current || !event || !cell(row, "下一状态").trim()) {
          out.errors.push("状态转移表的每一行都需要当前状态、事件、下一状态。");
        }
      }
      if (stateTransitions.length === 0) {
        out.errors.push("状态转移表没有数据行。");
      }
    }
  }

  // State graph semantics (TODO 80 L5): declarations, determinism, reachability, terminal rules.
  const p1StateDeclarations = parseStateDeclarations(stateSection);
  const p1StateTable = parseStateTable(stateSection);
  if (p1StateTable.found) {
    const graphRows: StateTransitionRow[] = p1StateTable.rows.map((row) => ({
      current: row.current,
      event: row.event,
      guard: row.guard,
      next: row.next,
      action: row.action ?? "",
      ...(row.nondeterministicNote ? { nondeterministicNote: row.nondeterministicNote } : {}),
    }));
    const analysis = analyzeStateGraph({
      p1: {
        initialState: p1StateDeclarations.initialState,
        terminalStates: p1StateDeclarations.terminalStates,
        abnormalEvents: p1StateDeclarations.abnormalEvents,
        abnormalDeclared: p1StateDeclarations.abnormalDeclared,
        terminalPolicies: p1StateDeclarations.terminalPolicies,
        transitions: graphRows,
      },
      mode,
      location: "第一阶段设计#流程与状态设计",
    });
    emitSchemaIssues(out, analysis.errors, mode);
    emitSchemaIssues(out, analysis.warnings, mode, true);
  }
  // else: explicit 无状态转移 (or missing-table error above already explains the requirement)

  const dfx = sectionText(markdown, ["DFX 设计", "DFX设计", "NFR/DFX 设计"]);
  if (nfrEnforced(state) && nfrIds.length > 0) {
    // H2: only NFR-ID tokens count as a response (indicator text in prose no longer satisfies).
    // Read the NFR response table (not the DFX seven-dimension table, which also links NFR IDs).
    const dfxSection = findSection(markdown, ["DFX 设计", "DFX设计", "NFR/DFX 设计"]);
    const dfxResponseTable = dfxSection
      ? parseAllTables(dfxSection.body).find(
          (table) =>
            table.headers.some((header) => {
              const value = normalizeTitle(header);
              return (value.includes("nfr-id") && !value.includes("关联")) || value === "指标";
            }) &&
            table.headers.some((header) => /设计措施|设计响应|响应/.test(normalizeTitle(header))),
        )
      : undefined;
    const dfxResponseText = dfxResponseTable
      ? dfxResponseTable.rows.map((row) => Object.values(row).join(" | ")).join("\n")
      : "";
    for (const id of nfrIds) {
      if (!containsIdToken(dfxResponseText, id)) {
        pushIssue(
          out,
          "ERR-NFR-034",
          {
            detail: `第一阶段设计 DFX 设计未按 NFR-ID 响应 ${id}；每条适用 NFR 须写明实现机制、作用模块、失败/降级行为、权衡与验证方式。`,
          },
          "第一阶段设计#DFX 设计",
        );
        continue;
      }
      const responseLine = dfxResponseText
        .split(/\r?\n/)
        .find((line) => containsIdToken(line, id));
      if (!responseLine || responseLine.replace(new RegExp(`\\b${id}\\b`, "g"), "").trim().length < 8) {
        pushIssue(
          out,
          "ERR-NFR-034",
          {
            detail: `NFR ${id} 只有 ID 引用、没有实现机制/作用模块/失败降级/权衡/验证方式的设计响应。`,
          },
          "第一阶段设计#DFX 设计",
        );
      }
      const responseText = responseLine ?? "";
      if (
        !/(机制|模块|降级|失败|权衡|验证|实现)/.test(responseText) ||
        !/(MOD-\d{3}|[\w./-]+\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|md)|模块|文件)/.test(responseText)
      ) {
        pushIssue(
          out,
          "ERR-NFR-034",
          {
            detail: `NFR ${id} 的 DFX 响应需写明作用模块/文件、失败或降级行为、权衡与验证方式。`,
          },
          "第一阶段设计#DFX 设计",
        );
      }
    }
    for (const unknown of unknownNfrIdsIn(markdown, nfrIds)) {
      pushIssue(
        out,
        "ERR-NFR-035",
        { detail: `第一阶段设计引用了澄清件中不存在的 NFR-ID ${unknown}。` },
        "第一阶段设计#NFR 追踪",
      );
    }
  } else {
    for (const keyword of ["可靠性", "性能", "安全", "可维护性", "可测试性", "可观测性", "兼容性"]) {
      if (!dfx.includes(keyword)) {
        out.errors.push(`DFX 设计缺少维度：${keyword}`);
      }
    }
    if (nfrIndicators.length > 0) {
      for (const indicator of nfrIndicators) {
        if (!dfx.includes(indicator)) {
          out.errors.push(`NFR 指标“${indicator}”未在 DFX 设计中明确响应。`);
        }
      }
    }
  }

  // Structured risk / DFX / code references (TODO 78 L6, TODO 80 L7): errors in enforced mode,
  // warnings in legacy mode.
  const riskResult = checkP1Risks(markdown, "第一阶段设计#可靠性设计");
  emitSchemaIssues(out, riskResult.issues, mode);
  emitSchemaIssues(out, checkP1Dfx(markdown, "第一阶段设计#DFX 设计"), mode);
  const p1CodeRefs = checkCodeRefsForDesign(markdown, {
    location: "第一阶段设计#现状与复用引用",
    sectionNames: ["现状与影响分析", "原流程复用与改造分析", "复用与改造分析"],
    ...(state?.codeDir ? { codeDir: state.codeDir } : {}),
    ...(state?.baseCommit ? { baseCommit: state.baseCommit } : {}),
    mode,
  });
  emitSchemaIssues(out, p1CodeRefs.issues, mode);

  checkDesignScopeInheritance(markdown, clarificationMarkdown, out, {
    label: "第一阶段设计",
    missingSection: "list",
  });
  checkConstraintInheritance(markdown, state, "第一阶段设计", out);
  checkUiP1(markdown, clarificationMarkdown, out);

  const designGraph = buildDesignGraph({
    mode: "standard",
    clarificationMarkdown,
    p1Markdown: markdown,
    legacy: mode !== "enforced",
  });
  const designRegistry = designRegistryFromGraph(designGraph);
  mergeDesignRegistry(out, designRegistry);
  emitSchemaIssues(out, designGraph.errors, mode);
  emitSchemaIssues(out, designGraph.warnings, mode, true);
  if (testDesignIsolationEnforced(state)) {
    const catalog = buildTestPointCatalog({
      mode: "standard",
      clarificationMarkdown,
      p1Markdown: markdown,
      scope: "p1",
    });
    for (const error of catalog.errors) out.errors.push(`[ERR-TEST-060] ${error}`);
  }
  if (nfrApplicabilityEnforced(state)) {
    for (const blocker of nfrApplicabilityDesignReviewBlockers(state!, markdown, "design-p1")) {
      out.errors.push(blocker);
    }
  }
  out.data = {
    fps,
    tps,
    nfrIndicators,
    nfrIds,
    stateTransitions,
    designRegistry,
  } satisfies P1Data;
  return out;
}

export interface P2Data {
  mods: string[];
  wbs: string[];
  dtcs: string[];
  nfrIndicators: string[];
  nfrIds: string[];
  designRegistry: DesignRegistry;
}

function validateP2InMode(
  markdown: string,
  p1Markdown: string,
  clarificationMarkdown: string,
  state?: RequirementState,
): ValidationResult {
  const out = result();
  const mode = getSectionMode();
  const enforced = mode === "enforced";
  requireSections(
    markdown,
    [
      { label: "模块与文件清单" },
      { label: "接口设计" },
      { label: "代码现状与影响分析", aliases: ["现状与影响分析"] },
      { label: "原流程改造设计", aliases: ["原流程复用与改造设计"] },
      { label: "详细流程设计", aliases: ["详细流程"] },
      { label: "状态转移细化", aliases: ["状态转移"] },
      { label: "NFR/DFX 实现", aliases: ["NFR 实现", "DFX 实现"] },
      { label: "白盒测试设计" },
      { label: "功能测试设计", aliases: ["功能测试设计（开发视角）"] },
      { label: "追踪矩阵" },
    ],
    out,
    { missing: "ERR-DSGN-003", empty: "ERR-DSGN-004" },
  );
  const p1 = validateP1(p1Markdown, clarificationMarkdown, state);
  const fps = (p1.data?.fps as string[] | undefined) ?? [];
  const tps = (p1.data?.tps as string[] | undefined) ?? [];
  const nfrIndicators = (p1.data?.nfrIndicators as string[] | undefined) ?? [];
  const nfrIds = (p1.data?.nfrIds as string[] | undefined) ?? [];
  const p1Transitions = (p1.data?.stateTransitions as StateTransition[] | undefined) ?? [];

  const modRows = requireTable(
    markdown,
    ["模块与文件清单"],
    ["ID", "路径", "职责", "对应FP"],
    "模块与文件清单",
    out,
    { missing: "ERR-DSGN-003", noTable: "ERR-DSGN-010", missingColumn: "ERR-DSGN-011", noRows: "ERR-DSGN-012" },
  );
  const mods: string[] = [];
  const modToFps = new Map<string, string[]>();
  for (const row of modRows) {
    const id = cell(row, "ID").trim();
    if (!/^MOD-\d{3}$/.test(id)) {
      out.errors.push(`模块 ID 非法：${id || "(空)"}，期望 MOD-001。`);
      continue;
    }
    mods.push(id);
    const refs = extractIds(cell(row, "对应FP"), "FP");
    modToFps.set(id, refs);
    if (refs.length === 0) out.errors.push(`模块 ${id} 未关联任何 FP。`);
    for (const ref of refs) {
      if (!fps.includes(ref)) out.errors.push(`模块 ${id} 引用了不存在的功能点 ${ref}。`);
    }
  }
  for (const fp of fps) {
    if (![...modToFps.values()].some((refs) => refs.includes(fp))) {
      out.errors.push(`功能点 ${fp} 没有被任何模块覆盖。`);
    }
  }
  {
    const modTable = parseFirstTable(sectionText(markdown, ["模块与文件清单"]));
    if (enforced && modTable && !modTable.headers.some((header) => /入口|导出/.test(header))) {
      emitSchemaIssues(
        out,
        [
          {
            code: "ERR-DES-001",
            detail: "模块与文件清单缺少列「入口/导出」（新需求 v2 必填；无独立入口须写「无独立入口：<理由>」）。",
            location: "第二阶段设计#模块与文件清单",
          },
        ],
        mode,
      );
    }
    for (const row of modRows) {
      emitSchemaIssues(out, checkModRow(row, { mode, location: "第二阶段设计#模块与文件清单" }), mode);
    }
  }

  const interfaceSection = sectionText(markdown, ["接口设计"]);
  if (!interfaceSection.trim()) out.errors.push("接口设计不能为空。");
  const ifTable = parseFirstTable(interfaceSection);
  if (!ifTable) out.errors.push("接口设计缺少表格。");
  else if (ifTable.rows.length === 0) out.errors.push("接口设计表格没有数据行。");
  const ifRows = ifTable?.rows ?? [];
  if (ifTable) {
    for (const row of ifRows) {
      emitSchemaIssues(out, checkIfRow(row, { mode, location: "第二阶段设计#接口设计" }), mode);
    }
    const requiredIfColumns = [
      ["可见性", "ERR-DES-002"],
      ["错误模型", "ERR-DES-002"],
      ["兼容策略", "ERR-DES-026"],
      ["调用方式/承载", "ERR-DES-002"],
      ["调用方/消费端", "ERR-DES-002"],
    ] as const;
    if (enforced) {
      for (const [column, code] of requiredIfColumns) {
        const present = ifTable.headers.some((header) =>
          column === "调用方式/承载"
            ? /调用方式|承载/.test(header)
            : column === "调用方/消费端"
              ? /调用方|消费端/.test(header)
              : header.includes(column),
        );
        if (!present) {
          emitSchemaIssues(
            out,
            [{ code, detail: `接口设计缺少列「${column}」（新需求 v2 必填）。`, location: "第二阶段设计#接口设计" }],
            mode,
          );
        }
      }
    }
  }

  const wbRows = requireTable(
    markdown,
    ["白盒测试设计"],
    ["ID", "模块", "覆盖点", "方法", "预期"],
    "白盒测试设计",
    out,
    { missing: "ERR-DSGN-003", noTable: "ERR-DSGN-010", missingColumn: "ERR-DSGN-011", noRows: "ERR-DSGN-012" },
  );
  const wbs: string[] = [];
  const wbModules = new Set<string>();
  for (const row of wbRows) {
    const id = cell(row, "ID").trim();
    if (!/^WB-\d{3}$/.test(id)) {
      out.errors.push(`白盒用例 ID 非法：${id || "(空)"}，期望 WB-001。`);
      continue;
    }
    wbs.push(id);
    const modRefs = extractIds(cell(row, "模块"), "MOD");
    for (const ref of modRefs) {
      wbModules.add(ref);
      if (!mods.includes(ref)) out.errors.push(`白盒用例 ${id} 引用了不存在的模块 ${ref}。`);
    }
    if (modRefs.length === 0) out.errors.push(`白盒用例 ${id} 未关联模块。`);
  }
  for (const mod of mods) {
    if (!enforced && !wbModules.has(mod)) out.errors.push(`模块 ${mod} 没有被任何白盒用例覆盖。`);
  }
  {
    const wbTable = parseFirstTable(sectionText(markdown, ["白盒测试设计"]));
    if (enforced && wbTable && !wbTable.headers.some((header) => header.includes("反证"))) {
      emitSchemaIssues(
        out,
        [
          {
            code: "ERR-DES-003",
            detail: "白盒测试设计缺少列「反证条件」（新需求 v2 必填）。",
            location: "第二阶段设计#白盒测试设计",
          },
        ],
        mode,
      );
    }
    for (const row of wbRows) {
      emitSchemaIssues(out, checkWbRow(row, { mode, location: "第二阶段设计#白盒测试设计" }), mode);
    }
  }

  const dtcRows = requireTable(
    markdown,
    ["功能测试设计", "功能测试设计（开发视角）"],
    ["ID", "对应TP", "前置", "步骤", "预期"],
    "功能测试设计",
    out,
    { missing: "ERR-DSGN-003", noTable: "ERR-DSGN-010", missingColumn: "ERR-DSGN-011", noRows: "ERR-DSGN-012" },
  );
  const dtcs: string[] = [];
  const dtcTps = new Set<string>();
  for (const row of dtcRows) {
    const id = cell(row, "ID").trim();
    if (!/^DTC-\d{3}$/.test(id)) {
      out.errors.push(`开发功能用例 ID 非法：${id || "(空)"}，期望 DTC-001。`);
      continue;
    }
    dtcs.push(id);
    const refs = extractIds(cell(row, "对应TP"), "TP");
    for (const ref of refs) {
      dtcTps.add(ref);
      if (!tps.includes(ref)) out.errors.push(`开发功能用例 ${id} 引用了不存在的测试点 ${ref}。`);
    }
    if (refs.length === 0) out.errors.push(`开发功能用例 ${id} 未关联测试点。`);
  }
  for (const tp of tps) {
    if (!dtcTps.has(tp)) out.errors.push(`测试点 ${tp} 没有被任何开发功能用例覆盖。`);
  }
  {
    const dtcTable = parseFirstTable(sectionText(markdown, ["功能测试设计", "功能测试设计（开发视角）"]));
    if (enforced && dtcTable && !dtcTable.headers.some((header) => header.includes("反证"))) {
      emitSchemaIssues(
        out,
        [
          {
            code: "ERR-DES-004",
            detail: "功能测试设计缺少列「反证条件」（新需求 v2 必填）。",
            location: "第二阶段设计#功能测试设计",
          },
        ],
        mode,
      );
    }
    for (const row of dtcRows) {
      emitSchemaIssues(out, checkDtcRow(row, { mode, location: "第二阶段设计#功能测试设计" }), mode);
    }
  }
  // Error model + error-branch negative mapping (TODO 78 L9).
  {
    const wbModules = new Map<string, string[]>();
    for (const row of wbRows) {
      const id = cell(row, "ID").trim();
      const modsOfWb = extractDesignIds(cell(row, "模块")).filter((ref) => designKindOfId(ref) === "MOD");
      if (id) wbModules.set(id, modsOfWb);
    }
    const dtcTpsMap = new Map<string, string[]>();
    for (const row of dtcRows) {
      const id = cell(row, "ID").trim();
      if (id) dtcTpsMap.set(id, extractDesignIds(cell(row, "对应TP")));
    }
    const ifErrors = checkIfErrorModels(ifRows, {
      location: "第二阶段设计#接口设计",
      wbModules,
      dtcTps: dtcTpsMap,
      ifs: ifRows.map((row) => ({
        id: cell(row, "ID").trim(),
        module: extractDesignIds(cell(row, "模块")).filter((ref) => designKindOfId(ref) === "MOD"),
        errorCodes: cell(row, "错误码"),
        errorModel: cell(row, "错误模型"),
      })),
    });
    emitSchemaIssues(out, ifErrors, mode);
  }

  const p2Impact = sectionText(markdown, ["代码现状与影响分析", "现状与影响分析"]);
  if (p2Impact.trim().length < 30) {
    out.errors.push("代码现状与影响分析内容过少：需要调用方、被调用方、受影响测试与影响面结论。");
  } else {
    if (!/(ci_codegraph|codegraph|ast_search|grep|read)/i.test(p2Impact)) {
      out.errors.push("代码现状与影响分析缺少工具证据（ci_codegraph_impact/ci_ast_search 或回退说明）。");
    }
    if (!/(调用方|受影响测试|影响面)/.test(p2Impact)) {
      out.errors.push("代码现状与影响分析缺少调用方/受影响测试/影响面说明。");
    }
  }

  const reuseDesign = sectionText(markdown, ["原流程改造设计", "原流程复用与改造设计"]);
  validateReuseAnalysis(
    reuseDesign,
    "原流程改造设计",
    ["原流程", "现有实现", "改造后流程", "变更点", "数据", "兼容"],
    "p2",
    out,
  );

  const detailedFlow = sectionText(markdown, ["详细流程设计", "详细流程"]);
  if (!detailedFlow.trim()) {
    out.errors.push("详细流程设计不能为空。");
  } else if (enforced) {
    emitSchemaIssues(out, checkP2DetailedFlow(markdown, "第二阶段设计#详细流程设计"), mode);
  } else {
    const dimensions = ["主流程", "异常", "边界", "调用", "数据流", "时序"];
    const hits = dimensions.filter((dimension) => detailedFlow.includes(dimension));
    if (hits.length < 3) {
      out.errors.push(
        "详细流程设计至少覆盖主流程、异常、边界、调用、数据流、时序中的 3 个维度。",
      );
    }
    emitSchemaIssues(out, checkP2DetailedFlow(markdown, "第二阶段设计#详细流程设计"), mode);
  }

  const p2StateSection = sectionText(markdown, ["状态转移细化", "状态转移"]);
  const p2StateTable = p2StateSection ? parseFirstTable(p2StateSection) : undefined;
  if (p1Transitions.length > 0) {
    if (!p2StateTable) {
      out.errors.push("P1 存在状态转移，P2 必须提供状态转移细化表。");
    } else {
      for (const header of ["当前状态", "事件", "守卫", "处理", "下一状态", "副作用/错误"]) {
        if (!p2StateTable.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
          out.errors.push(`状态转移细化表缺少列：${header}`);
        }
      }
      const rows = p2StateTable.rows.map((row) => ({
        current: cell(row, "当前状态").trim(),
        event: cell(row, "事件").trim(),
      }));
      for (const transition of p1Transitions) {
        if (
          !rows.some(
            (row) => row.current === transition.current && row.event === transition.event,
          )
        ) {
          out.errors.push(
            `P2 状态转移细化缺少 P1 的状态/事件：${transition.current || "(空)"} / ${transition.event || "(空)"}`,
          );
        }
      }
    }
  } else if (!/无状态转移/.test(p2StateSection) && !p2StateTable) {
    out.errors.push("P2 需要状态转移细化表，或明确说明“无状态转移”及理由。");
  }
  {
    const p1StateBody = designSectionBody(p1Markdown, ["流程与状态设计", "流程与状态"]);
    const p1Decls = parseStateDeclarations(p1StateBody);
    const p1Parsed = parseStateTable(p1StateBody);
    const p2Parsed = parseStateTable(p2StateSection);
    const p1Rows: StateTransitionRow[] =
      p1Parsed.rows.length > 0
        ? p1Parsed.rows.map((row) => ({
            current: row.current,
            event: row.event,
            guard: row.guard,
            next: row.next,
            action: row.action ?? "",
          }))
        : p1Transitions.map((row) => ({
            current: row.current,
            event: row.event,
            guard: row.guard,
            next: row.next,
            action: row.action,
          }));
    if (p2Parsed.found) {
      const hasModuleColumn = p2Parsed.headers.some((header) => header.includes("所属模块") || normalizeTitle(header).includes("模块"));
      if (enforced && !hasModuleColumn) {
        emitSchemaIssues(
          out,
          [
            {
              code: "ERR-DES-021",
              detail: "状态转移细化表缺少列「所属模块」（MOD 引用，新需求 v2 必填）。",
              location: "第二阶段设计#状态转移细化",
            },
          ],
          mode,
        );
      }
      if (enforced && hasModuleColumn) {
        for (const row of p2Parsed.rows) {
          const moduleCell = row.module ?? "";
          const moduleIds = extractDesignIds(moduleCell);
          if (moduleIds.length === 0) {
            emitSchemaIssues(
              out,
              [
                {
                  code: "ERR-DES-021",
                  detail: `状态迁移 ${row.current || "(空)"}/${row.event || "(空)"} 未声明所属模块 MOD-xxx。`,
                  location: "第二阶段设计#状态转移细化",
                },
              ],
              mode,
            );
            continue;
          }
          for (const modId of moduleIds) {
            if (designKindOfId(modId) !== "MOD") {
              emitSchemaIssues(
                out,
                [
                  {
                    code: "ERR-DES-020",
                    detail: `状态迁移 ${row.current}/${row.event} 的所属模块 ${modId} 类型错误（必须为 MOD-xxx）。`,
                    location: "第二阶段设计#状态转移细化",
                    hard: true,
                  },
                ],
                mode,
              );
            } else if (!mods.includes(modId)) {
              emitSchemaIssues(
                out,
                [
                  {
                    code: "ERR-DES-021",
                    detail: `状态迁移 ${row.current}/${row.event} 引用了未声明的模块 ${modId}。`,
                    location: "第二阶段设计#状态转移细化",
                  },
                ],
                mode,
              );
            }
          }
        }
      }
    }
    if (p1Rows.length > 0 || p2Parsed.rows.length > 0) {
      const analysis = analyzeStateGraph({
        p1: {
          initialState: p1Decls.initialState,
          terminalStates: p1Decls.terminalStates,
          abnormalEvents: p1Decls.abnormalEvents,
          abnormalDeclared: p1Decls.abnormalDeclared,
          terminalPolicies: p1Decls.terminalPolicies,
          transitions: p1Rows,
        },
        p2: {
          transitions: p2Parsed.rows.map((row) => ({
            current: row.current,
            event: row.event,
            guard: row.guard,
            next: row.next,
            action: row.action ?? "",
            processing: row.processing ?? "",
            sideEffects: row.sideEffects ?? "",
            module: row.module ?? "",
            nondeterministicNote: row.nondeterministicNote ?? "",
          })),
        },
        mode,
        location: "第二阶段设计#状态转移细化",
        validateRows: ["p2"],
      });
      emitSchemaIssues(out, analysis.errors, mode);
      emitSchemaIssues(out, analysis.warnings, mode, true);
      if (p1Rows.length > 0 && p2Parsed.found) {
        const states = [
          ...new Set([
            ...analysis.states,
            ...p1Rows.flatMap((row) => [row.current, row.next]),
            ...p2Parsed.rows.flatMap((row) => [row.current, row.next]),
          ]),
        ].filter(Boolean);
        const events = [
          ...new Set([
            ...p1Rows.map((row) => row.event),
            ...(p1Decls.abnormalEvents ?? []),
          ]),
        ].filter(Boolean);
        emitSchemaIssues(
          out,
          checkP1P2StateConsistency(p1Rows, p2Parsed.rows, {
            states,
            events,
            mode,
            location: "第二阶段设计#状态转移细化",
          }),
          mode,
        );
      }
    }
  }

  const nfrImplementation = sectionText(markdown, ["NFR/DFX 实现", "NFR 实现", "DFX 实现"]);
  if (nfrEnforced(state) && nfrIds.length > 0) {
    for (const id of nfrIds) {
      if (!containsIdToken(nfrImplementation, id)) {
        pushIssue(
          out,
          "ERR-NFR-034",
          {
            detail: `第二阶段设计 NFR/DFX 实现细化缺少 NFR ${id} 的实现映射（MOD-ID/文件路径、接口/配置、失败/降级行为、验证方式）。`,
          },
          "第二阶段设计#NFR/DFX 实现",
        );
        continue;
      }
      const line = nfrImplementation
        .split(/\r?\n/)
        .find((item) => containsIdToken(item, id));
      if (
        !line ||
        !/(MOD-\d{3}|[\w./-]+\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|md)|模块|文件|接口|配置)/.test(line)
      ) {
        pushIssue(
          out,
          "ERR-NFR-034",
          {
            detail: `NFR ${id} 的实现细化未关联任何 MOD/文件路径或接口/配置。`,
          },
          "第二阶段设计#NFR/DFX 实现",
        );
      }
    }
    for (const unknown of unknownNfrIdsIn(markdown, nfrIds)) {
      pushIssue(
        out,
        "ERR-NFR-035",
        { detail: `第二阶段设计引用了不存在的 NFR-ID ${unknown}。` },
        "第二阶段设计#NFR 追踪",
      );
    }
  } else {
    for (const indicator of nfrIndicators) {
      if (!nfrImplementation.includes(indicator)) {
        out.errors.push(`NFR/DFX 实现细化缺少适用指标：“${indicator}”。`);
      }
    }
  }
  emitSchemaIssues(out, checkP2NfrImplementation(markdown, "第二阶段设计#NFR/DFX 实现"), mode);

  // §13 open questions (TODO 79 L2) and §12 compatibility/migration/config (TODO 78 L9).
  {
    const openSection = findSection(markdown, ["开放问题"]);
    if (!openSection) {
      emitSchemaIssues(
        out,
        [
          {
            code: "ERR-DES-010",
            detail: "缺少「开放问题」章节：必须用结构化表逐行关联 Q-xxx/ESC-xxx，确无开放问题精确写「无」。",
            location: "第二阶段设计#开放问题",
          },
        ],
        mode,
      );
    } else {
      emitSchemaIssues(
        out,
        checkOpenQuestions(markdown, { state, location: "第二阶段设计#开放问题" }),
        mode,
      );
    }
    const p2CodeRefs = parseCodeRefTables(markdown, [
      "代码现状与影响分析",
      "现状与影响分析",
      "原流程改造设计",
      "原流程复用与改造设计",
    ]);
    const reuseSection = sectionText(markdown, ["原流程改造设计", "原流程复用与改造设计"]);
    const existingRefs = p2CodeRefs.refs.filter((ref) => ref.kind === "existing");
    const reuseTouchesExisting = /(?:现有实现|既有模块)[^\n|]*\|[^\n|]*[A-Za-z0-9_./-]+\.(?:[a-z0-9]{1,8})/.test(reuseSection);
    const requiresMigration =
      existingRefs.length > 0 ||
      reuseTouchesExisting ||
      ifRows.some((row) => /^破坏性变更/.test(cell(row, "兼容策略").trim()));
    const compatIssues = checkCompatSection(markdown, {
      location: "第二阶段设计#兼容/迁移/配置/可观测性",
      requiresMigration,
      ifCompat: ifRows.map((row) => ({
        id: cell(row, "ID").trim(),
        strategy: cell(row, "兼容策略"),
      })),
    });
    if (hasConfigDeclaration(markdown)) {
      const configTable = parseAllTables(
        designSectionBody(markdown, ["兼容/迁移/配置/可观测性", "兼容/迁移/配置", "兼容性与迁移"]),
      ).find((table) => table.headers.some((header) => header.includes("类别")));
      const configRow = configTable?.rows.find((row) => cell(row, "类别").includes("配置"));
      if (configRow && /^不适用/.test(cell(configRow, "适用性").trim())) {
        compatIssues.push({
          code: "ERR-DES-026",
          detail: "设计声明了新配置项/环境变量，但 §12 配置行写「不适用」；涉及配置时必须为适用并写默认值/生效边界/非法值处理。",
          location: "第二阶段设计#兼容/迁移/配置/可观测性",
        });
      }
    }
    emitSchemaIssues(out, compatIssues, mode);
    const p2CodeRefResult = checkCodeRefsForDesign(markdown, {
      location: "第二阶段设计#代码引用",
      sectionNames: [
        "代码现状与影响分析",
        "现状与影响分析",
        "原流程改造设计",
        "原流程复用与改造设计",
      ],
      ...(state?.codeDir ? { codeDir: state.codeDir } : {}),
      ...(state?.baseCommit ? { baseCommit: state.baseCommit } : {}),
      mode,
      requireToolTable: enforced,
    });
    emitSchemaIssues(out, p2CodeRefResult.issues, mode);
    if (enforced && existingRefs.length > 0) {
      const impactText =
        sectionText(markdown, ["代码现状与影响分析", "现状与影响分析"]) + "\n" + reuseSection;
      if (!/(受影响(?:的)?(?:既有)?测试|既有测试|回归测试)/.test(impactText)) {
        emitSchemaIssues(
          out,
          [
            {
              code: "ERR-DES-047",
              detail: "设计涉及现有代码改造，但影响分析未记录受影响的既有测试（需列出测试文件/TC 或说明无受影响既有测试的理由）。",
              location: "第二阶段设计#代码现状与影响分析",
            },
          ],
          mode,
        );
      }
    }
  }

  checkDesignScopeInheritance(markdown, clarificationMarkdown, out, {
    label: "第二阶段设计",
    missingSection: "once",
  });
  checkConstraintInheritance(markdown, state, "第二阶段设计", out);
  checkUiP2(markdown, clarificationMarkdown, out);
  checkBuildToolchainSection(markdown, "第二阶段设计", "构建与工具链", out, { missing: "error" });

  const designGraph = buildDesignGraph({
    mode: "standard",
    clarificationMarkdown,
    p1Markdown,
    p2Markdown: markdown,
    legacy: !enforced,
  });
  const designRegistry = designRegistryFromGraph(designGraph);
  mergeDesignRegistry(out, designRegistry);
  emitSchemaIssues(out, designGraph.errors, mode);
  emitSchemaIssues(out, designGraph.warnings, mode, true);
  {
    const contractSection = findSection(markdown, [
      "接口契约字段与界面元素清单",
      "接口契约字段与界面元素",
      "接口契约字段",
      "契约字段与界面元素",
      "契约清单",
    ]);
    if (contractSection) {
      const declaredIds = new Set(designRegistry.entries.map((entry) => entry.id));
      const declaredFiles = new Set(designRegistry.files.map((entry) => entry.path));
      for (const table of parseAllTables(contractSection.body)) {
        const isContract =
          table.headers.some((header) => normalizeTitle(header).toLowerCase().includes("契约项id")) ||
          (table.headers.some((header) => normalizeTitle(header).toLowerCase() === "id") &&
            table.headers.some((header) => normalizeTitle(header).includes("生产端")));
        if (!isContract) continue;
        emitSchemaIssues(
          out,
          checkContractRows(table.rows, {
            location: "第二阶段设计#接口契约字段与界面元素清单",
            declaredIds,
            declaredFiles,
            strictParent: enforced,
          }),
          mode,
        );
      }
    }
  }
  if (testDesignIsolationEnforced(state)) {
    const catalog = buildTestPointCatalog({
      mode: "standard",
      clarificationMarkdown,
      p1Markdown,
      p2Markdown: markdown,
    });
    for (const error of catalog.errors) out.errors.push(`[ERR-TEST-060] ${error}`);
  }
  if (nfrApplicabilityEnforced(state)) {
    for (const blocker of nfrApplicabilityDesignReviewBlockers(state!, markdown, "design-p2")) {
      out.errors.push(blocker);
    }
  }
  out.data = { mods, wbs, dtcs, nfrIndicators, nfrIds, designRegistry } satisfies P2Data;
  return out;
}

export interface DevReportData {
  evidenceIds: string[];
}

export interface SimpleDesignData {
  requirements: string[];
  fps: string[];
  tps: string[];
  nfrIndicators: string[];
  nfrIds: string[];
  nfrRows: NfrMetricRow[];
  designRegistry: DesignRegistry;
}

/**
 * Validate the lightweight simple-mode design (`simple-design`).
 *
 * Deliberately shallow: it checks the eight chapters a small requirement needs before coding
 * (background, REQ table, out-of-scope, prototype, minimal design notes, >=4 NFR rows with design
 * responses, assumptions/risks, traceability + freeze declaration) and nothing more. Standard-mode
 * depth (DFX breakdown, WB/DTC case sets, per-interface error codes, a full state-machine table) is
 * explicitly NOT required. The tech stack is not the designer's choice: it is the proposer-confirmed
 * stack recorded in §1.1, and a missing/unconfirmed record is a warning (never an error).
 */
function validateSimpleDesignInMode(
  markdown: string,
  state?: RequirementState,
): ValidationResult {
  const out = result();
  const mode = getSectionMode();
  const enforced = mode === "enforced";
  const v2 = Boolean(state && isWorkflowV2(state));
  requireSections(
    markdown,
    [
      { label: "背景与目标" },
      { label: "功能需求" },
      { label: "范围外", aliases: ["范围外（明确不做）", "明确不做"] },
      { label: "功能原型" },
      { label: "设计要点", aliases: ["设计概要"] },
      { label: "NFR 与设计响应", aliases: ["NFR 指标与设计响应", "非功能指标", "NFR 分析"] },
      { label: "假设、风险与应对", aliases: ["假设与风险", "风险与应对", "假设、风险"] },
      { label: "追踪与冻结声明", aliases: ["追踪矩阵", "范围冻结声明"] },
    ],
    out,
    { missing: "ERR-DSGN-005", empty: "ERR-DSGN-006" },
  );

  const rows = requireTable(
    markdown,
    ["功能需求"],
    ["ID", "描述", "验收标准", "优先级"],
    "功能需求",
    out,
    { missing: "ERR-DSGN-005", noTable: "ERR-DSGN-010", missingColumn: "ERR-DSGN-011", noRows: "ERR-DSGN-012" },
  );
  const requirements: string[] = [];
  for (const row of rows) {
    const id = cell(row, "ID").trim();
    if (!/^REQ-\d{3}$/.test(id)) {
      out.errors.push(`功能需求 ID 非法：${id || "(空)"}，期望 REQ-001。`);
    } else if (!requirements.includes(id)) {
      requirements.push(id);
    }
    if (!(cell(row, "描述").trim() || cell(row, "功能描述").trim())) {
      out.errors.push(`功能需求 ${id || "(空)"} 缺少描述。`);
    }
    if (!cell(row, "验收标准").trim()) {
      out.errors.push(`功能需求 ${id || "(空)"} 缺少验收标准。`);
    }
    if (!cell(row, "优先级").trim()) {
      out.errors.push(`功能需求 ${id || "(空)"} 缺少优先级。`);
    }
  }
  if (requirements.length === 0) {
    out.errors.push("至少需要一条功能需求。");
  }
  checkAcceptanceSemantics(markdown, requirements, "简易设计", out, { v2, state });

  const outOfScope = sectionText(markdown, ["范围外", "范围外（明确不做）", "明确不做"]).trim();
  const outOfScopeText = outOfScope.replace(/^[-*]\s*/gm, "").trim();
  if (!outOfScopeText || /^(无|暂无|待定|-)+$/.test(outOfScopeText)) {
    pushIssue(out, "ERR-CLAR-024", undefined, "简易设计#范围外");
  }
  checkScopeOutOfScopeQuality(markdown, out, { v2 });

  const prototype = sectionText(markdown, ["功能原型"]);
  const prototypeChecks: Array<[string, RegExp]> = [
    ["入口与角色", /入口|角色/],
    ["操作步骤", /步骤/],
    ["输入/输出示例", /(输入|示例)/],
    ["输出/结果说明", /(输出|结果)/],
    ["错误与边界示例", /(错误|边界)/],
  ];
  for (const [label, pattern] of prototypeChecks) {
    if (!pattern.test(prototype)) {
      out.errors.push(`功能原型缺少：${label}。`);
    }
  }

  const nfrSection = findSection(markdown, [
    "NFR 与设计响应",
    "NFR 指标与设计响应",
    "非功能指标",
    "NFR 分析",
  ]);
  const simpleNfrApplicability = nfrApplicabilityEnforced(state);
  const simpleH3ApplicabilityTable =
    nfrSection &&
    parseAllTables(nfrSection.body).find((table) => {
      const headers = table.headers.map((header) => normalizeTitle(header));
      return (
        headers.some((header) => header.includes("适用性")) &&
        headers.some((header) => header.includes("反证") || header.includes("触发"))
      );
    });
  const useSimpleH3 = simpleNfrApplicability || Boolean(simpleH3ApplicabilityTable);
  const simpleH3Metric = useSimpleH3
    ? nfrMetricTable(markdown, "simple-design")
    : { sectionFound: false as const };
  const nfrTable = useSimpleH3
    ? simpleH3Metric.table
    : nfrSection
      ? parseFirstTable(nfrSection.body)
      : undefined;
  const nfrIndicators: string[] = [];
  const nfrIds: string[] = [];
  const nfrRows: NfrMetricRow[] = [];
  let simpleNfrApplicabilityData: unknown;
  if (useSimpleH3) {
    const precheck = simpleNfrApplicability
      ? nfrApplicabilityPrecheck({ requirementMarkdown: markdown })
      : { triggers: [], presumedCategories: [], ignoredSignals: [] };
    const checked = checkNfrApplicability(markdown, {
      kind: "simple-design",
      mode: "simple",
      requirements,
      precheck,
    });
    out.errors.push(...checked.validation.errors);
    out.warnings.push(...checked.validation.warnings);
    simpleNfrApplicabilityData = checked.decision;
    nfrIndicators.push(...checked.decision.indicators);
    for (const metric of checked.decision.metrics) {
      if (metric.nfrId) nfrIds.push(metric.nfrId);
    }
    if (nfrTable) {
      checkNfrIdRules(markdown, "simple-design", "简易设计", nfrTable, nfrEnforced(state), state, out, nfrIds);
    }
    nfrRows.push(...parseNfrRows(markdown, "simple-design").rows);
  } else if (!nfrTable) {
    out.errors.push("NFR 与设计响应必须使用 Markdown 表格，包含类别、指标、目标值、测量方法、设计措施。");
  } else {
    for (const header of ["类别", "指标", "目标值", "测量方法", "设计措施"]) {
      if (!nfrTable.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
        out.errors.push(`NFR 与设计响应表缺少列：${header}`);
      }
    }
    checkNfrIdRules(
      markdown,
      "simple-design",
      "简易设计",
      nfrTable,
      nfrEnforced(state),
      state,
      out,
      nfrIds,
    );
    nfrRows.push(...parseNfrRows(markdown, "simple-design").rows);
    const catalog = new Set<string>(NFR_CATEGORIES);
    const categories = new Set<string>();
    for (const row of nfrTable.rows) {
      const category = cell(row, "类别").trim();
      const indicator = cell(row, "指标").trim();
      const target = cell(row, "目标值").trim();
      const measure = cell(row, "测量方法").trim();
      const response = cell(row, "设计措施").trim() || cell(row, "设计响应").trim();
      const applicability =
        cell(row, "适用性/理由").trim() ||
        cell(row, "适用性").trim() ||
        cell(row, "理由").trim();
      const notApplicable = /不适用/.test(applicability) || /不适用/.test(response);
      if (!catalog.has(category)) {
        out.errors.push(nfrCategoryError(category));
      } else {
        categories.add(category);
      }
      if (notApplicable) {
        const reason = `${applicability} ${response}`.replace(/不适用/g, "").replace(/[：:（）()\s]/g, "");
        if (reason.length < 2) {
          out.errors.push(`NFR 类别“${category || "(空)"}”标注不适用但缺少理由。`);
        }
      } else {
        if (!indicator) out.errors.push(`NFR 类别“${category || "(空)"}”缺少指标。`);
        if (!target || /^[—\-]+$/.test(target)) {
          out.errors.push(`NFR 指标“${indicator || category || "(空)"}”缺少目标值。`);
        }
        if (!measure || /^[—\-]+$/.test(measure)) {
          out.errors.push(`NFR 指标“${indicator || category || "(空)"}”缺少测量方法。`);
        }
        if (!response || /^[—\-]+$/.test(response)) {
          out.errors.push(`NFR 指标“${indicator || category || "(空)"}”缺少设计措施。`);
        }
        if (indicator) nfrIndicators.push(indicator);
      }
    }
    if (!v2) {
      if (nfrTable.rows.length < 4) {
        out.errors.push(`NFR 与设计响应表至少需要 4 行（当前 ${nfrTable.rows.length} 行）。`);
      }
      if (categories.size < 4) {
        out.errors.push(`NFR 与设计响应表至少覆盖 4 个标准类别（当前 ${categories.size} 个）。`);
      }
      if (nfrIndicators.length === 0) {
        out.errors.push("至少需要一个适用的 NFR 指标。");
      }
    } else if (nfrTable.rows.length === 0) {
      out.errors.push("NFR 与设计响应表至少需要一行（可为「不适用：理由」的零适用记录）。");
    }
  }

  const trace = sectionText(markdown, ["追踪与冻结声明", "追踪矩阵", "范围冻结声明"]);
  if (!/REQ-\d{3}/.test(trace) || !/FP-\d{3}/.test(trace) || !/TP-\d{3}/.test(trace)) {
    out.errors.push("追踪与冻结声明必须包含 REQ→FP→TP 的映射。");
  }
  if (!/冻结/.test(trace)) {
    out.errors.push("追踪与冻结声明必须包含范围冻结声明。");
  }

  const assumptions = sectionText(markdown, ["假设、风险与应对", "假设与风险", "风险与应对"]);
  if (!/风险/.test(assumptions)) {
    out.errors.push("假设、风险与应对必须包含风险与应对说明。");
  }

  checkTechStackConfirmation(markdown, out, { v2, state });
  checkSimpleDesignAngles(markdown, out, { v2 });
  checkSimpleDesignScopeInheritance(markdown, out);
  checkConstraintInheritance(markdown, state, "简易设计", out);
  checkUiSimpleDesign(markdown, out);
  checkBuildToolchainSection(markdown, "简易设计", "构建与工具链", out, { missing: "error" });

  // Simple-design module fields / contracts / open questions (TODO 78/79/80, simple-trimmed).
  const simpleDesignBody = designSectionBody(markdown, ["设计要点", "设计概要"]);
  const simpleTables = parseAllTables(simpleDesignBody);
  const simpleModTable = simpleTables.find(
    (table) =>
      (table.headers.some((header) => normalizeTitle(header).includes("模块id")) ||
        (table.headers.some((header) => normalizeTitle(header) === "id") &&
          table.headers.some((header) => normalizeTitle(header) === "职责"))) &&
      table.headers.some((header) => /文件|路径/.test(normalizeTitle(header))),
  );
  if (simpleModTable) {
    if (enforced && !simpleModTable.headers.some((header) => /入口|导出/.test(header))) {
      emitSchemaIssues(
        out,
        [
          {
            code: "ERR-DES-001",
            detail: "简易设计模块/文件表缺少列「入口/导出」（新需求 v2 必填；无独立入口须写「无独立入口：<理由>」）。",
            location: "简易设计#设计要点",
          },
        ],
        mode,
      );
    }
    for (const row of simpleModTable.rows) {
      emitSchemaIssues(
        out,
        checkModRow(row, { mode, location: "简易设计#模块/文件表" }, { requireFp: false }),
        mode,
      );
    }
  }
  const simpleContractTable = simpleTables.find(
    (table) =>
      table.headers.some((header) => normalizeTitle(header).toLowerCase().includes("契约项id")) ||
      (table.headers.some((header) => normalizeTitle(header).toLowerCase() === "id") &&
        table.headers.some((header) => normalizeTitle(header) === "类型") &&
        table.headers.some((header) => /生产端|消费端/.test(normalizeTitle(header)))),
  );
  if (!findSection(markdown, ["开放问题"])) {
    emitSchemaIssues(
      out,
      [
        {
          code: "ERR-DES-010",
          detail: "缺少「开放问题」章节（§15）：必须用结构化表逐行关联 Q-xxx/ESC-xxx，确无开放问题精确写「无」。",
          location: "简易设计#开放问题",
        },
      ],
      mode,
    );
  } else {
    emitSchemaIssues(
      out,
      checkOpenQuestions(markdown, { state, location: "简易设计#开放问题" }),
      mode,
    );
  }

  const designGraph = buildDesignGraph({
    mode: "simple",
    simpleDesignMarkdown: markdown,
    legacy: !enforced,
  });
  const designRegistry = designRegistryFromGraph(designGraph);
  if (simpleContractTable) {
    const declaredIds = new Set(designRegistry.entries.map((entry) => entry.id));
    const declaredFiles = new Set(designRegistry.files.map((entry) => entry.path));
    emitSchemaIssues(
      out,
      checkContractRows(simpleContractTable.rows, {
        location: "简易设计#契约清单",
        declaredIds,
        declaredFiles,
        strictParent: false,
      }),
      mode,
    );
  }
  mergeDesignRegistry(out, designRegistry);
  emitSchemaIssues(out, designGraph.errors, mode);
  emitSchemaIssues(out, designGraph.warnings, mode, true);
  if (testDesignIsolationEnforced(state)) {
    const catalog = buildTestPointCatalog({
      mode: "simple",
      simpleDesignMarkdown: markdown,
    });
    for (const error of catalog.errors) out.errors.push(`[ERR-TEST-060] ${error}`);
    simpleNfrApplicabilityData = {
      ...((simpleNfrApplicabilityData as Record<string, unknown> | undefined) ?? {}),
      testPointCatalogDigest: catalog.digest,
    };
  }
  out.data = {
    requirements,
    fps: extractIds(markdown, "FP"),
    tps: extractIds(markdown, "TP"),
    nfrIndicators,
    nfrIds,
    nfrRows,
    designRegistry,
    ...(simpleNfrApplicability ? { nfrApplicability: simpleNfrApplicabilityData } : {}),
  } satisfies SimpleDesignData;
  return out;
}

/**
 * File-style reference used by the reuse checklist (path with a source extension, e.g. `src/dev.ts`).
 * Line numbers are optional: the report may cite `src/service/dev.ts:42` or just the file.
 */
const REUSE_FILE_REFERENCE = /[A-Za-z0-9_./-]+\.(?:py|js|ts|go|java)\b/;

export function validateDevReport(markdown: string): ValidationResult {
  const out = result();
  requireSections(
    markdown,
    [
      { label: "变更文件" },
      { label: "构建与单测证据" },
      { label: "功能自测" },
      { label: "已知问题" },
      { label: "代码指纹" },
      { label: "7. 架构与复用" },
    ],
    out,
    { missing: "ERR-DEV-001", empty: "ERR-DEV-002" },
  );
  const evidenceIds = extractIds(markdown, "EV");
  if (evidenceIds.length === 0) {
    pushIssue(out, "ERR-DEV-005", undefined, "开发报告#证据");
  }
  const knownIssues = sectionText(markdown, ["已知问题"]).trim();
  if (knownIssues && !/^(无|0|none|没有)$/i.test(knownIssues) && !/BUG-\d{3}/.test(knownIssues)) {
    out.warnings.push("已知问题不是“无”，也没有关联 BUG ID，请确认是否阻塞交付。");
  }
  if (!/AGENTS\.md/.test(markdown)) {
    out.warnings.push("开发报告未提及 AGENTS.md；请确认已在代码目录根交付并提交。");
  }
  const architecture = sectionText(markdown, ["7. 架构与复用", "架构与复用"]).trim();
  if (architecture) {
    // Soft checks: the chapter is required (error above), but the evidence inside it is graded.
    if (!/\d/.test(architecture) && !/行/.test(architecture)) {
      out.warnings.push(
        "架构与复用未给出行数/数量证据；请写单文件行数、最大函数行数、复用次数等具体数字。",
      );
    }
    if (/复用/.test(architecture) && !REUSE_FILE_REFERENCE.test(architecture)) {
      out.warnings.push(
        "复用清单未给出具体文件/位置；请写「文件:行号」（例如 src/service/dev.ts:42）。",
      );
    }
  }
  checkBuildToolchainSection(markdown, "开发报告", "构建与工具链", out, {
    missing: "error",
    codes: { missing: "ERR-DEV-006", empty: "ERR-DSGN-021", element: "ERR-DSGN-022" },
  });
  out.data = { evidenceIds } satisfies DevReportData;
  return out;
}

export interface TestPlanData {
  tcs: string[];
  coveredTps: string[];
  coveredReqs: string[];
  coveredFps: string[];
  designRegistry: DesignRegistry;
}

interface TestRegistry {
  requirements: string[];
  tps: string[];
  nfrIndicators: string[];
  nfrIds: string[];
  registry: DesignRegistry;
}

/**
 * The REQ/TP/NFR registry plus the full design-entry registry a test artifact is checked against,
 * chosen by execution mode alone.
 *
 * Standard mode derives it from `clarification` (REQ + NFR), `design-p1` (FP/TP) and `design-p2`
 * (MOD/IF/WB/DTC/contract items). Simple mode has none of those files: the merged `simple-design`
 * carries the REQ table, the FP→TP table, the module table and the contract table, so it is the
 * registry source there. The mode is passed in from `executionMode(state)`; it is never inferred
 * from which file happens to exist.
 */
function testRegistry(
  clarificationMarkdown: string,
  p1Markdown: string,
  p2Markdown: string,
  simpleDesignMarkdown: string | undefined,
  mode: ExecutionMode,
  state?: RequirementState,
): TestRegistry {
  const registry = buildDesignRegistry({
    mode,
    clarificationMarkdown,
    p1Markdown,
    p2Markdown,
    simpleDesignMarkdown,
  });
  const requirements = entriesOfKinds(registry, ["REQ"]).map((entry) => entry.id);
  const tps = entriesOfKinds(registry, ["TP"]).map((entry) => entry.id);
  let nfrIndicators: string[] = [];
  let nfrIds: string[] = [];
  if (mode === "simple") {
    const simple = validateSimpleDesign(simpleDesignMarkdown ?? "", state);
    nfrIndicators = (simple.data?.nfrIndicators as string[] | undefined) ?? [];
    nfrIds = (simple.data?.nfrIds as string[] | undefined) ?? [];
  } else {
    const clarification = validateClarification(
      clarificationMarkdown,
      DEFAULT_TECH_STACK_DENYLIST,
      state,
    );
    nfrIndicators = (clarification.data?.nfrIndicators as string[] | undefined) ?? [];
    nfrIds = (clarification.data?.nfrIds as string[] | undefined) ?? [];
  }
  return { requirements, tps, nfrIndicators, nfrIds, registry };
}

/**
 * Error texts when one of the mode's registry deliverables is missing.
 *
 * Standard mode must fail loudly instead of quietly validating against a stray `simple-design`;
 * simple mode must say which merged design is absent. Returns an empty list when all sources exist.
 */
function missingRegistrySources(
  mode: ExecutionMode,
  clarificationMarkdown: string,
  p1Markdown: string,
  p2Markdown: string,
  simpleDesignMarkdown: string | undefined,
): string[] {
  if (mode === "simple") {
    return (simpleDesignMarkdown ?? "").trim().length > 0
      ? []
      : ["缺少简易设计交付件（simple-design），无法确定测试注册表。"];
  }
  const missing: string[] = [];
  if (!clarificationMarkdown.trim()) {
    missing.push("缺少标准交付件：clarification（功能需求表）；标准模式不能改用 simple-design 充当测试注册表。");
  }
  if (!p1Markdown.trim()) {
    missing.push("缺少标准交付件：design-p1（功能点/测试点表）；标准模式不能改用 simple-design 充当测试注册表。");
  }
  if (!p2Markdown.trim()) {
    missing.push("缺少标准交付件：design-p2（模块/接口/白盒/契约条目表）；标准模式不能改用 simple-design 充当测试注册表。");
  }
  if (missing.length === 3) {
    return [
      "缺少标准交付件（clarification / design-p1 / design-p2）：标准模式不能改用 simple-design 充当测试注册表。",
    ];
  }
  return missing;
}

/** Human-accepted escalation helpers shared by test-report validation, gates and review material. */
const RISK_KEYWORD_PATTERN =
  /未自动化|未自动验证|人工走查|无法测量|待人工确认|人工确认|人工验收|人工核验|无浏览器/;

/**
 * TODO 38 (E9): a line that *negates* a risk ("无需人工确认", "不存在未自动化项") is not a risk
 * declaration and must not require a human acceptance. Lines that carry a structured escalation
 * reference (`ESC-NNN` / `接受项键`) are always treated as risk rows (structured risk table wins).
 */
export function riskLineRequiresAcceptance(line: string): boolean {
  if (!RISK_KEYWORD_PATTERN.test(line)) return false;
  if (/\bESC-\d{3}\b|接受项键|升级ID/.test(line)) return true;
  // Table headers / structural separator rows never declare risks.
  if (/^\s*\|?\s*[-:|\s]+\|?\s*$/.test(line)) return false;
  let text = line.replace(/\|/g, " ");
  // Remove negated risk clauses; if a *real* risk keyword remains, the line still requires
  // acceptance (e.g. "无需人工确认，但存在人工走查风险").
  text = text
    .replace(/(?:无需|不需要|无须)(?:任何)?(?:人工确认|人工验收|人工走查|人工核验|人工)/g, " ")
    .replace(/不存在(?:任何)?(?:未自动化|人工走查|人工确认|未覆盖|未自动验证)/g, " ")
    .replace(/不涉及(?:人工走查|人工确认|人工验收|人工核验)/g, " ")
    .replace(/无(?:人工走查|未自动化|未自动验证|人工确认|人工验收|人工核验|无浏览器)/g, " ")
    .replace(/(?:全部|均已|均为|皆已?)(?:自动|自动化|自动验证)/g, " ");
  return RISK_KEYWORD_PATTERN.test(text);
}

/**
 * TODO 38 (E9): lifecycle/session/async detection uses explicit design statements only; a line
 * that negates them ("不涉及用户会话") must not force terminal-state guard test cases.
 */
export function lifecycleSourceLines(source: string): string[] {
  return source
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .filter(
      (line) =>
        !/(不涉及|不包含|无(连接|会话|异步|长连接|用户会话|断线|订阅)|不适用|非实时|没有(连接|会话|异步))/.test(line),
    );
}

/**
 * Whether one resolved escalation explicitly accepts the given item/risk text.
 *
 * Compatibility wrapper around the unified matcher: derive keys from the text (explicit tokens or
 * an `接受项键` segment) and match exactly; a text without any key is treated as one canonical
 * label. `decision` free text and substring matching are never used.
 */
export function escalationAcceptsText(
  escalation: Escalation | undefined,
  text: string,
): boolean {
  return matchAcceptsText(escalation, text);
}

/** Resolved escalations that carry at least one explicitly accepted (valid) item. */
export function acceptedEscalations(state: RequirementState): Escalation[] {
  return (state.escalations ?? []).filter(
    (escalation) =>
      escalation.status === "resolved" && effectiveAcceptedKeys(escalation).length > 0,
  );
}

function escalationIdsIn(text: string): string[] {
  return [...new Set([...text.matchAll(/\bESC-\d{3}\b/g)].map((match) => match[0]))];
}

/** Legacy derivation for a table cell: explicit key tokens, else the whole cell as one label. */
function deriveCellKeys(text: string): string[] {
  const explicit = parseEscalationRef(text).keys;
  if (explicit.length > 0) return explicit;
  const label = canonicalAcceptanceKey(text);
  return label ? [label.canonical] : [];
}

/**
 * Validate one group of referenced escalation IDs against the exact acceptance keys:
 * every ESC must exist and be resolved; every key must be accepted by at least one referenced
 * escalation. Returns the resolved escalations when the group is valid.
 */
function checkReferenceGroup(
  state: RequirementState | undefined,
  ids: string[],
  keys: string[],
  label: string,
  location: string,
  out: ValidationResult,
): Escalation[] {
  const resolved: Escalation[] = [];
  let ok = true;
  for (const id of ids) {
    const escalation = (state?.escalations ?? []).find((entry) => entry.id === id);
    if (!escalation) {
      pushIssue(
        out,
        "ERR-ESC-001",
        { label, id, status: "不存在" },
        location,
      );
      ok = false;
      continue;
    }
    if (escalation.status !== "resolved") {
      pushIssue(
        out,
        "ERR-ESC-001",
        { label, id, status: escalation.status },
        location,
      );
      ok = false;
      continue;
    }
    resolved.push(escalation);
  }
  if (keys.length === 0) {
    pushIssue(out, "ERR-ESC-002", { label, example: "TC-007" }, location);
    return [];
  }
  if (resolved.length === 0) return [];
  const acceptedSomewhere = (key: string) =>
    resolved.some((escalation) => escalationAcceptsKey(escalation, key));
  const rejected = keys.filter((key) => !acceptedSomewhere(key));
  if (rejected.length > 0) {
    ok = false;
    const primary = resolved[0];
    const accepted = effectiveAcceptedKeys(primary);
    pushIssue(
      out,
      "ERR-ESC-004",
      {
        label,
        id: primary.id,
        expected: rejected.join("、"),
        accepted: accepted.length > 0 ? accepted.join("、") : "（无）",
        example: rejected[0] ?? "TC-001",
      },
      location,
    );
  }
  // A referenced escalation that accepts none of the row's keys is an invalid reference.
  for (const escalation of rejected.length === 0 ? resolved : []) {
    if (!keys.some((key) => escalationAcceptsKey(escalation, key))) {
      ok = false;
      const accepted = effectiveAcceptedKeys(escalation);
      pushIssue(
        out,
        "ERR-ESC-004",
        {
          label,
          id: escalation.id,
          expected: keys.join("、"),
          accepted: accepted.length > 0 ? accepted.join("、") : "（无）",
          example: keys[0] ?? "TC-001",
        },
        location,
      );
    }
  }
  return ok ? resolved : [];
}

/**
 * Any line mentioning an unautomated / manual-walkthrough / unmeasurable risk needs a resolved
 * escalation whose accepted keys explicitly include the line's key. Structured requirements must
 * write `接受项键：<keys>` (or `ESC-001[<key>]`); legacy lines may derive the key from explicit
 * tokens or the phrase before the ESC ID (exact label only) with a warning.
 */
function checkRiskEscalationLine(
  state: RequirementState | undefined,
  line: string,
  label: string,
  out: ValidationResult,
): void {
  const ids = escalationIdsIn(line);
  if (ids.length === 0) {
    pushIssue(
      out,
      "ERR-TEST-051",
      { label, line: line.trim().slice(0, 120) },
      "风险升级",
    );
    return;
  }
  const parsed = parseEscalationRef(line);
  let keys = parsed.keys;
  if (keys.length === 0 && !structuredRefs(state)) {
    const index = line.search(/\bESC-\d{3}\b/);
    const phrase = line
      .slice(0, index < 0 ? 0 : index)
      .replace(/[（(]\s*(?:已由|由|真人|已)?\s*(?:接受|裁决|确认)?\s*$/, "")
      .replace(/[（(；;，,\s]+$/, "")
      .trim();
    const labelKey = canonicalAcceptanceKey(phrase);
    if (labelKey) {
      keys = [labelKey.canonical];
      const accepted = ids.some((id) => {
        const escalation = (state?.escalations ?? []).find((entry) => entry.id === id);
        return escalation ? escalationAcceptsKey(escalation, labelKey.canonical) : false;
      });
      if (accepted) {
        out.warnings.push(
          `${label}风险行缺少「接受项键」（legacy 推导）：已按 ESC 之前短语的精确 label「${labelKey.canonical}」推导；请补 接受项键：<key> 以使用结构化引用。`,
        );
      }
    }
  }
  if (keys.length === 0) {
    pushIssue(
      out,
      "ERR-ESC-002",
      { label, example: "TC-007" },
      "风险升级",
    );
    return;
  }
  checkReferenceGroup(state, ids, keys, label, "风险升级", out);
}

type ExecutionOutcome = "pass" | "fail" | "not_run" | "unknown";

function executionOutcome(status: string): ExecutionOutcome {
  const parsed = parseStrictOutcome(status, "tc-result");
  if (parsed === "not-run") return "not_run";
  return parsed === "invalid" ? "unknown" : parsed;
}

/** Lines of a report outside the given level-2 sections. */
function linesOutsideSections(markdown: string, sectionNames: string[]): string[] {
  const wanted = sectionNames.map(normalizeTitle);
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  let skipping = false;
  for (const line of lines) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      const normalized = normalizeTitle(heading[1]);
      skipping = wanted.some(
        (name) =>
          normalized === name ||
          normalized.startsWith(name) ||
          normalized.includes(name),
      );
      continue;
    }
    if (!skipping) kept.push(line);
  }
  return kept;
}

/** Fixed test-method catalogue (§8.1): every method must appear in the traversal table. */
const TEST_METHOD_IDS = Array.from(
  { length: 10 },
  (_, index) => `M-${String(index + 1).padStart(2, "0")}`,
);

/** Fixed heuristic catalogue (§8.2): every heuristic must appear in the traversal table. */
const TEST_HEURISTIC_IDS = Array.from(
  { length: 22 },
  (_, index) => `H-${String(index + 1).padStart(2, "0")}`,
);

/** All cells of one parsed row, joined, so an ID can be found wherever the author puts it. */
function rowText(row: Record<string, string>): string {
  return Object.values(row).join(" | ");
}

/** Human-readable row label: the first column (方法 / 启发式) or the row number. */
function rowLabel(row: Record<string, string>, index: number): string {
  const first = Object.values(row)[0]?.trim();
  return first ? first : `第 ${index + 1} 行`;
}

/**
 * Body of one `### x.y` subsection inside a `##` chapter body.
 *
 * `parseSections` splits only level-2 headings, so §8.1/§8.2 live in the same body as §8; the
 * tables are located here by their sub-heading number or a keyword in the heading.
 */
function subsectionBody(body: string, markers: string[]): string | undefined {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  let start = -1;
  let end = lines.length;
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^###\s+/.test(lines[index])) continue;
    if (start < 0) {
      const heading = lines[index].replace(/^###\s+/, "").trim();
      if (markers.some((marker) => heading.includes(marker))) start = index + 1;
    } else {
      end = index;
      break;
    }
  }
  return start < 0 ? undefined : lines.slice(start, end).join("\n");
}

/**
 * §8.1: M-01 … M-10 must each appear in the method table — a missing row is an error ("不允许跳行").
 *
 * Row-level gaps are warnings only: an empty 「是否适用」 or a row with neither a TC nor a
 * 「不适用/无产出」 reason still needs completing, but the chapter structure is sound.
 */
function checkMethodTraversal(body: string, out: ValidationResult): void {
  const table = parseFirstTable(subsectionBody(body, ["8.1", "测试方法"]) ?? "");
  if (!table) {
    out.errors.push("§8.1 缺少测试方法表格（M-01～M-10 逐条过一遍）。");
    return;
  }
  const found = new Set<string>();
  table.rows.forEach((row, index) => {
    const text = rowText(row);
    for (const id of TEST_METHOD_IDS) {
      if (text.includes(id)) found.add(id);
    }
    const label = rowLabel(row, index);
    const position = `§8.1 第 ${index + 1} 行（${label}）`;
    if (!cell(row, "是否适用").trim()) {
      out.warnings.push(`${position}缺少「是否适用」判断。`);
    }
    const tc = cell(row, "TC");
    const reason = cell(row, "理由");
    if (!/TC-\d{3}/.test(tc) && !/不适用|无产出/.test(reason)) {
      out.warnings.push(`${position}既没有代表性 TC，也没有「不适用/无产出」理由。`);
    }
  });
  for (const id of TEST_METHOD_IDS) {
    if (!found.has(id)) out.errors.push(`§8.1 缺少方法 ${id}。`);
  }
}

/**
 * §8.2: H-01 … H-22 must each appear in the heuristic table — a missing row is an error.
 *
 * Row-level gaps are warnings only: empty 「是否适用」 / no TC and no 「不适用/无产出」 reason /
 * empty 「触发问句」. The heuristic is a thinking prompt, so an empty trigger question means the row
 * was never actually thought through even though the ID is present.
 */
function checkHeuristicTraversal(body: string, out: ValidationResult): void {
  const table = parseFirstTable(subsectionBody(body, ["8.2", "启发式"]) ?? "");
  if (!table) {
    out.errors.push("§8.2 缺少启发式表格（H-01～H-22 逐类过一遍）。");
    return;
  }
  const found = new Set<string>();
  table.rows.forEach((row, index) => {
    const text = rowText(row);
    for (const id of TEST_HEURISTIC_IDS) {
      if (text.includes(id)) found.add(id);
    }
    const label = rowLabel(row, index);
    const position = `§8.2 第 ${index + 1} 行（${label}）`;
    if (!cell(row, "是否适用").trim()) {
      out.warnings.push(`${position}缺少「是否适用」判断。`);
    }
    const tc = cell(row, "TC");
    const reason = cell(row, "理由");
    if (!/TC-\d{3}/.test(tc) && !/不适用|无产出/.test(reason)) {
      out.warnings.push(`${position}既没有产出 TC，也没有「不适用/无产出」理由。`);
    }
    if (!cell(row, "触发问句").trim()) {
      out.warnings.push(`${position}缺少「触发问句」。`);
    }
  });
  for (const id of TEST_HEURISTIC_IDS) {
    if (!found.has(id)) out.errors.push(`§8.2 缺少启发式 ${id}。`);
  }
}

function validateTestPlanInMode(
  markdown: string,
  clarificationMarkdown: string,
  p1Markdown: string,
  p2Markdown: string,
  simpleDesignMarkdown: string | undefined,
  mode: ExecutionMode,
  state?: RequirementState,
): ValidationResult {
  const out = result();
  requireSections(
    markdown,
    [
      { label: "独立设计" },
      { label: "NFR 验证方案", aliases: ["NFR验证", "非功能验证"] },
      { label: "测试用例" },
      { label: "与开发视角用例差异", aliases: ["与 P2 用例差异", "与P2用例差异", "与开发用例差异"] },
      { label: "测试方法与启发式遍历" },
      { label: "覆盖矩阵与缺口" },
      { label: "退出准则与风险" },
      { label: "设计条目覆盖矩阵" },
      { label: "存在性/负向测试" },
      { label: "契约接线矩阵" },
      { label: "进程清收与泄漏检查" },
      { label: "异步生命周期与终态守卫" },
    ],
    out,
    { missing: "ERR-TEST-001", empty: "ERR-TEST-002" },
  );
  // IMP-0038: test scripts must clean up child processes/ports/temp files and assert no residue.
  const cleanup = sectionText(markdown, ["进程清收与泄漏检查"]);
  if (cleanup.trim()) {
    for (const keyword of ["子进程", "端口", "临时文件"]) {
      if (!cleanup.includes(keyword)) {
        pushIssue(out, "ERR-TEST-042", { keyword }, "测试计划#进程清收与泄漏检查");
      }
    }
    if (!/(无残留|清理|释放|删除|回收)/.test(cleanup)) {
      pushIssue(out, "ERR-TEST-043", undefined, "测试计划#进程清收与泄漏检查");
    }
  }
  // IMP-0044: requirements with connection/session/async lifecycle need terminal-state guard TCs
  // covering late/duplicate/out-of-order events.
  const lifecycleSource = lifecycleSourceLines(
    [clarificationMarkdown, p1Markdown, p2Markdown, simpleDesignMarkdown ?? ""].join("\n"),
  ).join("\n");
  const hasLifecycle = /(断线|断连|重连|连接层|连接事件|长连接|连接状态|连接关闭事件|关闭事件|websocket|socket|TCP|订阅事件|异步生命周期|会话生命周期|用户会话|会话状态|会话超时)/i.test(
    lifecycleSource,
  );
  if (hasLifecycle) {
    const lifecycleSection = sectionText(markdown, ["异步生命周期与终态守卫"]);
    const tcRows = tableRows(markdown, ["测试用例"]);
    const rowTexts = tcRows.map((row) => Object.values(row).join(" "));
    const hasGuardTc = rowTexts.some(
      (text) =>
        /TC-\d{3}/.test(text) &&
        /(迟到|重复|乱序|终态)/.test(text) &&
        /(连接|会话|关闭|断线|回调|定时器|超时|状态|事件)/.test(text),
    );
    if (!hasGuardTc) {
      pushIssue(out, "ERR-TEST-048", undefined, "测试计划#异步生命周期与终态守卫");
    }
    if (lifecycleSection.trim() && /不适用/.test(lifecycleSection) && !hasGuardTc) {
      pushIssue(out, "ERR-TEST-049", undefined, "测试计划#异步生命周期与终态守卫");
    }
  }
  // §8.1/§8.2 are graded separately: a missing chapter is already an error above, so the traversal
  // tables are only inspected when the chapter exists (avoids ten duplicate "missing method" errors).
  const traversal = findSection(markdown, ["测试方法与启发式遍历"]);
  if (traversal) {
    checkMethodTraversal(traversal.body, out);
    checkHeuristicTraversal(traversal.body, out);
  }
  for (const message of missingRegistrySources(
    mode,
    clarificationMarkdown,
    p1Markdown,
    p2Markdown,
    simpleDesignMarkdown,
  )) {
    out.errors.push(message);
  }
  const registryResult = testRegistry(
    clarificationMarkdown,
    p1Markdown,
    p2Markdown,
    simpleDesignMarkdown,
    mode,
    state,
  );
  const designRegistry = registryResult.registry;
  mergeDesignRegistry(out, designRegistry);
  const requirements = registryResult.requirements;
  const nfrIndicators = registryResult.nfrIndicators;
  const nfrIds = registryResult.nfrIds;
  const tps = registryResult.tps;
  const fps = entriesOfKinds(designRegistry, ["FP"]).map((entry) => entry.id);
  const registryIds = new Set(designRegistry.entries.map((entry) => entry.id));

  const enforcedPlan = testDesignIsolationEnforced(state);
  const rows = enforcedPlan
    ? requireTable(
        markdown,
        ["测试用例"],
        ["ID", "对应TP/REQ", "设计测试点", "正向 oracle", "反向/边界 oracle", "证据模式", "前置", "步骤", "优先级"],
        "测试用例",
        out,
        { missing: "ERR-TEST-001", noTable: "ERR-TEST-020", missingColumn: "ERR-TEST-061", noRows: "ERR-TEST-022" },
      )
    : requireTable(
        markdown,
        ["测试用例"],
        ["ID", "对应TP/REQ", "类型", "前置", "步骤", "预期", "优先级"],
        "测试用例",
        out,
        { missing: "ERR-TEST-001", noTable: "ERR-TEST-020", missingColumn: "ERR-TEST-021", noRows: "ERR-TEST-022" },
      );
  const tcs: string[] = [];
  const tcSet = new Set<string>();
  const coveredTps: string[] = [];
  const coveredReqs: string[] = [];
  const coveredFps: string[] = [];
  interface EnforcedTcRow {
    id: string;
    tdpIds: string[];
    positive: string;
    negative: string;
    evidenceMode: string;
    verdict: string;
    stepText: string;
    rowText: string;
  }
  const enforcedTcRows: EnforcedTcRow[] = [];
  const catalogPoints = enforcedPlan
    ? buildTestPointCatalog({
        mode,
        clarificationMarkdown,
        p1Markdown,
        p2Markdown,
        simpleDesignMarkdown,
      })
    : undefined;
  if (enforcedPlan && catalogPoints) {
    for (const error of catalogPoints.errors) out.errors.push(`[ERR-TEST-060] ${error}`);
  }
  const catalogPointById = new Map((catalogPoints?.points ?? []).map((point) => [point.id, point]));
  const normalizedMode = (value: string): "automated" | "manual" | "review" | undefined => {
    const text = value.trim().toLowerCase();
    if (/^(automated|自动)$/.test(text)) return "automated";
    if (/^(manual|人工)$/.test(text)) return "manual";
    if (/^(review|评审)$/.test(text)) return "review";
    return undefined;
  };
  const tokenMentioned = (text: string, token: string): boolean => {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (/^[A-Za-z0-9_.-]+$/.test(token)) {
      return new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`).test(text);
    }
    return text.includes(token);
  };
  const tcSignatureSeen = new Map<string, string>();
  for (const row of rows) {
    const id = cell(row, "ID").trim();
    if (!/^TC-\d{3}$/.test(id)) {
      pushIssue(out, "ERR-TEST-026", { id: id || "(空)" }, "测试计划#测试用例");
      continue;
    }
    if (tcSet.has(id)) {
      pushIssue(out, "ERR-TEST-027", { id }, "测试计划#测试用例");
      continue;
    }
    tcSet.add(id);
    tcs.push(id);
    const refs = cell(row, "对应TP/REQ") || cell(row, "对应TP/REQ/FP");
    const tpRefs = extractIds(refs, "TP");
    const reqRefs = extractIds(refs, "REQ");
    const fpRefs = extractIds(refs, "FP");
    coveredTps.push(...tpRefs);
    coveredReqs.push(...reqRefs);
    coveredFps.push(...fpRefs);
    if (tpRefs.length === 0 && reqRefs.length === 0 && fpRefs.length === 0) {
      pushIssue(out, "ERR-TEST-029", { id }, "测试计划#测试用例");
    }
    for (const ref of tpRefs) {
      if (!tps.includes(ref)) out.errors.push(`测试用例 ${id} 引用了不存在的测试点 ${ref}。`);
    }
    for (const ref of reqRefs) {
      if (!requirements.includes(ref)) out.errors.push(`测试用例 ${id} 引用了不存在的需求 ${ref}。`);
    }
    for (const ref of fpRefs) {
      if (!fps.includes(ref)) out.errors.push(`测试用例 ${id} 引用了不存在的功能点 ${ref}。`);
    }
    if (!enforcedPlan && !cell(row, "预期").trim()) {
      pushIssue(out, "ERR-TEST-028", { id }, "测试计划#测试用例");
    }
    if (enforcedPlan) {
      const tdpCell = cell(row, "设计测试点");
      if (!tdpCell.trim() || /全部|所有|\*|TDP-\*/.test(tdpCell)) {
        pushIssue(out, "ERR-TEST-062", { detail: `TC ${id} 的设计测试点列缺失或使用通配符（必须列出具体 TDP-NNN）。` }, "测试计划#测试用例");
      }
      const tdpIds = extractTdpIds(tdpCell);
      if (tdpIds.length === 0) {
        pushIssue(out, "ERR-TEST-062", { detail: `TC ${id} 未映射任何设计测试点（TDP-NNN）。` }, "测试计划#测试用例");
      }
      for (const tdpId of tdpIds) {
        if (!catalogPointById.has(tdpId)) {
          pushIssue(out, "ERR-TEST-062", { detail: `TC ${id} 引用了不存在的设计测试点 ${tdpId}（孤儿引用/设计已变化）。` }, "测试计划#测试用例");
        }
      }
      const positive = cell(row, "正向 oracle").trim();
      const negative = cell(row, "反向/边界 oracle").trim();
      const modeText = cell(row, "证据模式").trim();
      const evidenceMode = normalizedMode(modeText);
      if (!evidenceMode) {
        pushIssue(out, "ERR-TEST-064", { detail: `TC ${id} 证据模式非法「${modeText}」（必须为 automated/自动、manual/人工 或 review/评审）。` }, "测试计划#测试用例");
      }
      const posCheck = validateOracle(positive, {
        kind: "positive",
        evidenceMode: evidenceMode ?? "automated",
        label: `TC ${id} 正向 oracle`,
      });
      for (const error of posCheck.errors) out.errors.push(error);
      for (const warning of posCheck.warnings) out.warnings.push(warning);
      const negCheck = validateOracle(negative, {
        kind: "negative",
        evidenceMode: evidenceMode ?? "automated",
        label: `TC ${id} 反向/边界 oracle`,
      });
      for (const error of negCheck.errors) out.errors.push(error);
      for (const warning of negCheck.warnings) out.warnings.push(warning);
      const stepText = `${cell(row, "步骤")} ${positive} ${negative}`;
      enforcedTcRows.push({
        id,
        tdpIds,
        positive,
        negative,
        evidenceMode: evidenceMode ?? modeText,
        verdict: "ok",
        stepText,
        rowText: `${cell(row, "步骤")} ${positive} ${negative}`,
      });
      // Undifferentiated coverage: a TC mapping >=2 TDPs must mention each TDP's source/token.
      const distinctPoints = tdpIds.map((tdpId) => catalogPointById.get(tdpId)).filter((point) => point !== undefined);
      if (tdpIds.length >= 2) {
        for (const point of distinctPoints) {
          const tokens = [...point.sourceEntryIds, ...tdpConcreteTokens(point)];
          if (!tokens.some((token) => tokenMentioned(stepText, token))) {
            pushIssue(
              out,
              "ERR-TEST-063",
              { detail: `TC ${id} 无区分地覆盖多个设计测试点：TDP ${point.id} 的来源/具体 token 未出现在该 TC 的步骤/oracle 文本中。` },
              "测试计划#测试用例",
            );
          }
        }
      }
      const signature = `${cell(row, "步骤")}|${positive}|${negative}`.replace(/\s+/g, " ").trim();
      const previous = tcSignatureSeen.get(signature);
      const tdpSet = [...tdpIds].sort().join(",");
      if (previous !== undefined && previous !== tdpSet) {
        pushIssue(out, "ERR-TEST-063", { detail: `TC ${id} 与另一 TC 的步骤+正反向 oracle 完全相同但 TDP 集合不同（复制空泛 TC）。` }, "测试计划#测试用例");
      }
      if (previous === undefined) tcSignatureSeen.set(signature, tdpSet);
    }
  }
  if (enforcedPlan && catalogPoints && catalogPoints.points.length > 0) {
    const coveredTdp = new Set<string>();
    for (const row of enforcedTcRows) {
      for (const tdpId of row.tdpIds) if (catalogPointById.has(tdpId)) coveredTdp.add(tdpId);
    }
    for (const point of catalogPoints.points) {
      if (!coveredTdp.has(point.id)) {
        pushIssue(
          out,
          "ERR-TEST-062",
          { detail: `设计测试点 ${point.id}（${point.kind}，来源 ${point.sourceEntryIds.join("、") || "无"}）未被任何 TC 覆盖。` },
          "测试计划#设计测试点覆盖",
        );
      }
    }
  }
  if (enforcedPlan && state) {
    const independent = sectionText(markdown, ["独立设计"]);
    const materialDigest = /材料摘要[^\n]*?sha256\s*[=:]\s*([0-9a-fA-F]{8,64})/.exec(independent)?.[1];
    const tdpDigest = /(?:TDP\s*目录摘要|设计测试点目录摘要)[^\n]*?sha256\s*[=:]\s*([0-9a-fA-F]{8,64})/.exec(independent)?.[1];
    if (!materialDigest) {
      pushIssue(out, "ERR-TEST-065", { detail: "测试计划 §1「独立设计」缺少「设计侧材料摘要 sha256=...」声明。" }, "测试计划#独立设计");
    }
    if (!tdpDigest) {
      pushIssue(out, "ERR-TEST-065", { detail: "测试计划 §1「独立设计」缺少「设计测试点目录摘要 sha256=...」声明。" }, "测试计划#独立设计");
    }
    if (tdpDigest && catalogPoints) {
      const matches = catalogPoints.digest.toLowerCase().startsWith(tdpDigest.toLowerCase()) || catalogPoints.digest.toLowerCase() === tdpDigest.toLowerCase();
      if (!matches) {
        pushIssue(out, "ERR-TEST-065", { detail: `TDP 目录摘要 ${tdpDigest} 与当前 catalog digest ${catalogPoints.digest.slice(0, 16)}… 不一致（设计已变化）。` }, "测试计划#独立设计");
      }
    }
    if (materialDigest) {
      const assignmentId = state.testPlanFrozenAssignmentId ?? state.testDesignAssignmentId;
      const delivery = (state.testBasisDeliveries ?? []).find(
        (item) => item.role === "req-tester" && (!assignmentId || item.assignmentId === assignmentId),
      );
      if (!delivery) {
        pushIssue(out, "ERR-TEST-065", { detail: "测试计划设计依据缺少对应的设计侧材料投递记录（req_test_basis 未取完或旧 assignment）。" }, "测试计划#独立设计");
      } else if (!delivery.digest.toLowerCase().startsWith(materialDigest.toLowerCase())) {
        pushIssue(out, "ERR-TEST-065", { detail: `材料摘要 ${materialDigest} 与当前 design-isolation assignment 的投递 digest ${delivery.digest.slice(0, 16)}… 不一致。` }, "测试计划#独立设计");
      }
    }
  }
  for (const tp of tps) {
    if (!coveredTps.includes(tp)) pushIssue(out, "ERR-TEST-023", { tp }, "测试计划#覆盖");
  }
  for (const req of requirements) {
    if (!coveredReqs.includes(req)) pushIssue(out, "ERR-TEST-024", { req }, "测试计划#覆盖");
  }
  // FP coverage: a direct TC reference to the FP, or a covered TP that points at the FP.
  const coveredFpSet = new Set(coveredFps);
  for (const tp of coveredTps) {
    const tpEntry = designRegistry.entries.find((entry) => entry.id === tp);
    for (const ref of tpEntry?.refs ?? []) {
      if (fps.includes(ref)) coveredFpSet.add(ref);
    }
  }
  for (const fp of fps) {
    if (!coveredFpSet.has(fp)) {
      pushIssue(out, "ERR-TEST-025", { fp }, "测试计划#覆盖");
    }
  }

  // --------------------------------------------------- §6 design-entry coverage matrix
  const matrixSection = findSection(markdown, ["设计条目覆盖矩阵"]);
  if (matrixSection) {
    const table = parseFirstTable(matrixSection.body);
    if (!table) {
      pushIssue(out, "ERR-TEST-005", undefined, "测试计划#设计条目覆盖矩阵");
    } else {
      for (const header of ["设计条目", "条目类型/来源", "对应TC", "证据/断言"]) {
        if (!table.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
          pushIssue(out, "ERR-TEST-006", { header }, "测试计划#设计条目覆盖矩阵");
        }
      }
      const covered = new Set<string>();
      table.rows.forEach((row, index) => {
        const entryText = cell(row, "设计条目");
        const entryIds = extractDesignIds(entryText);
        if (entryIds.length === 0) {
          pushIssue(
            out,
            "ERR-TEST-007",
            { row: index + 1, entry: entryText || "(空)" },
            "测试计划#设计条目覆盖矩阵",
          );
          return;
        }
        if (!cell(row, "条目类型/来源").trim()) {
          pushIssue(out, "ERR-TEST-011", { ids: entryIds.join("、") }, "测试计划#设计条目覆盖矩阵");
        }
        const tcRefs = extractIds(cell(row, "对应TC"), "TC");
        if (tcRefs.length === 0) {
          pushIssue(out, "ERR-TEST-012", { ids: entryIds.join("、") }, "测试计划#设计条目覆盖矩阵");
        }
        for (const tc of tcRefs) {
          if (!tcSet.has(tc)) {
            pushIssue(out, "ERR-TEST-013", { tc }, "测试计划#设计条目覆盖矩阵");
          }
        }
        if (cell(row, "证据/断言").trim().length < 2) {
          pushIssue(out, "ERR-TEST-014", { ids: entryIds.join("、") }, "测试计划#设计条目覆盖矩阵");
        }
        for (const id of entryIds) {
          if (!isValidDesignId(id)) {
            pushIssue(out, "ERR-TEST-015", { id }, "测试计划#设计条目覆盖矩阵");
            continue;
          }
          if (!registryIds.has(id)) {
            pushIssue(out, "ERR-TEST-016", { id }, "测试计划#设计条目覆盖矩阵");
            continue;
          }
          covered.add(id);
        }
      });
      // NFR entries are tracked by NFR-ID in §3 (measurement plan), not by this generic matrix.
      const matrixEntries = designRegistry.entries.filter((entry) => entry.kind !== "NFR");
      const matrixIds = new Set(matrixEntries.map((entry) => entry.id));
      const coveredMatrix = new Set([...covered].filter((id) => matrixIds.has(id)));
      const missingEntries = matrixEntries.filter((entry) => !covered.has(entry.id));
      if (missingEntries.length > 0) {
        pushIssue(
          out,
          "ERR-TEST-003",
          { ids: missingEntries.map((entry) => entry.id).join("、") },
          "测试计划#设计条目覆盖矩阵",
        );
      }
      if (coveredMatrix.size !== matrixEntries.length) {
        pushIssue(
          out,
          "ERR-TEST-004",
          {
            total: matrixEntries.length,
            covered: coveredMatrix.size,
            missing: matrixEntries.length - coveredMatrix.size,
          },
          "测试计划#设计条目覆盖矩阵",
        );
      }
    }
  }

  // ------------------------------------------- §7 existence / negative test matrix
  const existenceSection = findSection(markdown, ["存在性/负向测试"]);
  if (existenceSection) {
    const table = parseFirstTable(existenceSection.body);
    if (!table) {
      pushIssue(out, "ERR-TEST-017", undefined, "测试计划#存在性/负向测试");
    } else {
      for (const header of ["条目", "预期", "判定方式", "对应TC"]) {
        if (!table.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
          pushIssue(out, "ERR-TEST-018", { header }, "测试计划#存在性/负向测试");
        }
      }
      const coveredExistence = new Set<string>();
      table.rows.forEach((row, index) => {
        const entryIds = extractDesignIds(cell(row, "条目"));
        if (entryIds.length === 0) {
          pushIssue(
            out,
            "ERR-TEST-019",
            { row: index + 1, entry: cell(row, "条目") || "(空)" },
            "测试计划#存在性/负向测试",
          );
          return;
        }
        if (cell(row, "预期").trim().length < 2) {
          out.errors.push(`存在性/负向测试 ${entryIds.join("、")} 缺少预期结果。`);
        }
        if (cell(row, "判定方式").trim().length < 2) {
          out.errors.push(`存在性/负向测试 ${entryIds.join("、")} 缺少判定方式。`);
        }
        const tcRefs = extractIds(cell(row, "对应TC"), "TC");
        if (tcRefs.length === 0) {
          out.errors.push(`存在性/负向测试 ${entryIds.join("、")} 缺少对应 TC。`);
        }
        for (const tc of tcRefs) {
          if (!tcSet.has(tc)) {
            out.errors.push(`存在性/负向测试 引用了不存在的测试用例 ${tc}。`);
          }
        }
        for (const id of entryIds) {
          if (!isValidDesignId(id)) {
            out.errors.push(`存在性/负向测试 编号格式非法：${id}。`);
            continue;
          }
          if (!registryIds.has(id)) {
            out.errors.push(`存在性/负向测试 引用了不存在的设计条目 ${id}（孤儿引用）。`);
            continue;
          }
          coveredExistence.add(id);
        }
      });
      const requiredExistence = entriesOfKinds(designRegistry, EXISTENCE_ENTRY_KINDS).filter(
        (entry) => entry.kind !== "NFR",
      );
      const missingExistence = requiredExistence.filter((entry) => !coveredExistence.has(entry.id));
      if (missingExistence.length > 0) {
        pushIssue(
          out,
          "ERR-TEST-009",
          { ids: missingExistence.map((entry) => entry.id).join("、") },
          "测试计划#存在性/负向测试",
        );
      }
    }
  }

  // --------------------------------------------- §11 contract wiring matrix
  const contractEntries = entriesOfKinds(designRegistry, CONTRACT_ENTRY_KINDS);
  const contractSection = findSection(markdown, ["契约接线矩阵"]);
  if (contractSection) {
    if (contractEntries.length === 0) {
      if (
        !/不适用/.test(contractSection.body) ||
        !/(无接口|无帧|无界面|无契约)/.test(contractSection.body)
      ) {
        out.errors.push(
          "契约接线矩阵：设计要求未声明任何接口/字段/帧/界面元素时，必须显式写「不适用：无接口/帧/界面字段」。",
        );
      }
    } else {
      const table = parseFirstTable(contractSection.body);
      if (!table) {
        out.errors.push(
          "契约接线矩阵 缺少 Markdown 表格（契约项ID | 生产端 | 传输帧 | 消费端 | TC/证据）。",
        );
      } else {
        for (const header of ["契约项ID", "生产端", "传输帧", "消费端", "TC/证据"]) {
          if (!table.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
            out.errors.push(`契约接线矩阵 表格缺少列：${header}`);
          }
        }
        const coveredContract = new Set<string>();
        table.rows.forEach((row, index) => {
          const id =
            cell(row, "契约项ID").trim() || cell(row, "ID").trim();
          if (!id) {
            out.errors.push(`契约接线矩阵 第 ${index + 1} 行缺少契约项 ID。`);
            return;
          }
          if (!isValidDesignId(id)) {
            out.errors.push(`契约接线矩阵 编号格式非法：${id}。`);
            return;
          }
          const entry = designRegistry.entries.find((item) => item.id === id);
          if (!entry || !CONTRACT_ENTRY_KINDS.includes(entry.kind)) {
            out.errors.push(`契约接线矩阵 引用了不存在的契约项 ${id}（孤儿引用）。`);
            return;
          }
          const endpoints: Array<[string, string]> = [
            ["生产端", cell(row, "生产端").trim()],
            ["传输帧", cell(row, "传输帧").trim()],
            ["消费端", cell(row, "消费端").trim()],
          ];
          for (const [label, value] of endpoints) {
            if (!value || /^(—|-|无|待定|n\/a)$/i.test(value)) {
              out.errors.push(
                `契约接线矩阵 ${id} 缺少${label}；必须断言生产端→传输帧→消费端的端到端链路，仅测构造函数/纯函数不算覆盖。`,
              );
            }
          }
          const tcRefs = extractIds(cell(row, "TC/证据"), "TC");
          if (tcRefs.length === 0) {
            out.errors.push(`契约接线矩阵 ${id} 缺少对应 TC（TC/证据列必须引用测试用例）。`);
          }
          for (const tc of tcRefs) {
            if (!tcSet.has(tc)) {
              out.errors.push(`契约接线矩阵 ${id} 引用了不存在的测试用例 ${tc}。`);
            }
          }
          coveredContract.add(id);
        });
        const missingContract = contractEntries.filter((entry) => !coveredContract.has(entry.id));
        if (missingContract.length > 0) {
          pushIssue(
            out,
            "ERR-TEST-010",
            { ids: missingContract.map((entry) => entry.id).join("、") },
            "测试计划#契约接线矩阵",
          );
        }
      }
    }
  }

  // IMP-0024 mechanical precheck: no orphan IDs and no malformed IDs anywhere in the plan.
  for (const rawId of extractDesignIds(markdown)) {
    if (!isValidDesignId(rawId)) {
      out.errors.push(`测试计划引用了编号格式非法的设计条目：${rawId}（应为 前缀-3 位数字）。`);
    } else if (!registryIds.has(rawId)) {
      out.errors.push(`测试计划引用了不存在的设计条目 ${rawId}（孤儿引用）。`);
    }
  }
  const tcTokens = new Set<string>();
  for (const match of markdown.matchAll(/\bTC-\d+\b/g)) tcTokens.add(match[0]);
  for (const id of tcTokens) {
    if (!/^TC-\d{3}$/.test(id)) {
      out.errors.push(`测试计划引用了编号格式非法的测试用例：${id}（应为 TC-3 位数字）。`);
    } else if (!tcSet.has(id)) {
      out.errors.push(`测试计划引用了不存在的测试用例 ${id}（孤儿引用）。`);
    }
  }

  // Risks that say "unautomated / manual walkthrough" must be accepted by a human escalation.
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    if (!riskLineRequiresAcceptance(line)) continue;
    checkRiskEscalationLine(state, line, "测试计划", out);
  }

  const nfrPlan = sectionText(markdown, ["NFR 验证方案", "NFR验证", "非功能验证"]);
  if (state && nfrApplicabilityEnforced(state)) {
    const current = nfrApplicabilityRecordFor(state);
    if (!current.record) {
      pushIssue(out, "ERR-NFR-011", { detail: current.staleReason ?? "NFR 适用性结论未确认/已失效" }, "测试计划#NFR验证方案");
    } else if (current.record.mode === "zero") {
      const hash12 = current.record.confirmation.artifactHash.slice(0, 12);
      if (!/零适用/.test(nfrPlan) || !/逐类挑战确认/.test(nfrPlan) || !nfrPlan.includes(hash12) || !/nfrApplicability/.test(nfrPlan)) {
        pushIssue(out, "ERR-NFR-013", { detail: `NFR 结论为零适用：测试计划 §3 必须写「零适用（经逐类挑战确认；确认记录哈希 ${hash12}；记录见 state.nfrApplicability）」且不得列指标。` }, "测试计划#NFR验证方案");
      }
      const dataRows = parseAllTables(nfrPlan).flatMap((table) => table.rows).filter((row) => Object.values(row).some((value) => value.trim().length > 0));
      if (dataRows.length > 0) {
        pushIssue(out, "ERR-NFR-013", { detail: "零适用结论下测试计划 §3 不得列出任何 NFR 指标行。" }, "测试计划#NFR验证方案");
      }
    } else {
      for (const metric of current.record.metrics) {
        if (metric.evidenceMode === "review" && !/(评审|结构测试|静态检查)/.test(nfrPlan)) {
          pushIssue(out, "ERR-NFR-013", { detail: `review 类 NFR 指标「${metric.indicator}」需在计划 §3 写评审/结构测试/静态检查验证口径。` }, "测试计划#NFR验证方案");
        }
      }
    }
  }
  if (nfrEnforced(state) && nfrIds.length > 0) {
    for (const id of nfrIds) {
      if (!containsIdToken(nfrPlan, id)) {
        pushIssue(
          out,
          "ERR-NFR-034",
          { detail: `测试计划 §NFR 验证方案缺少适用 NFR ${id} 的测量场景。` },
          "测试计划#NFR验证方案",
        );
      }
    }
    for (const unknown of unknownNfrIdsIn(markdown, nfrIds)) {
      pushIssue(
        out,
        "ERR-NFR-035",
        { detail: `测试计划引用了不存在的 NFR-ID ${unknown}。` },
        "测试计划#NFR验证方案",
      );
    }
  } else if (nfrIndicators.length > 0) {
    for (const indicator of nfrIndicators) {
      if (!nfrPlan.includes(indicator)) {
        pushIssue(out, "ERR-TEST-046", { indicator }, "测试计划#NFR验证方案");
      }
    }
  }

  // H4 (TODO 53): the 8-column measurement plan is validated when present; legacy old-column plans
  // keep working with warnings (migration).
  if (state && state.id && state.controlDir) {
    const priorities: Record<string, string> = {};
    const categories: Record<string, string> = {};
    if (nfrApplicabilityEnforced(state)) {
      const current = nfrApplicabilityRecordFor(state);
      const record = current.record;
      if (record) {
        const priorityByCategory = new Map(record.rows.map((row) => [row.category, String(row.priority ?? "required")]));
        for (const metric of record.metrics) {
          if (!metric.nfrId) continue;
          priorities[metric.nfrId] = priorityByCategory.get(metric.category) ?? "required";
          categories[metric.nfrId] = metric.category;
        }
      }
    }
    const tcIds = planTcIds(markdown);
    const parsedPlan = parseNfrPlan(markdown, nfrPlanMetricRows(state), {
      priorities,
      categories,
      tcIds: tcIds.length > 0 ? tcIds : tcs,
    });
    const planErrors = formatEvidenceBlockers(parsedPlan.errors);
    const planWarnings = formatEvidenceBlockers(parsedPlan.warnings);
    if (parsedPlan.format === "v2") {
      out.errors.push(...planErrors);
      out.warnings.push(...planWarnings);
    } else {
      out.warnings.push(...planErrors, ...planWarnings);
    }
    // I9 (TODO 64): deterministic execution section for new requirements.
    const determinism = parseDeterminismSection(markdown, {
      enforced: state.evidencePolicy?.mode === "v2",
    });
    if (determinism.blockers.length > 0 || determinism.warnings.length > 0) {
      const messages = [
        ...formatEvidenceBlockers(determinism.blockers),
        ...formatEvidenceBlockers(determinism.warnings),
      ];
      if (determinism.blockers.length > 0) out.errors.push(...messages);
      else out.warnings.push(...messages);
    }
  }

  const difference = sectionText(markdown, [
    "与 P2 用例差异",
    "与P2用例差异",
    "与开发视角用例差异",
    "与开发用例差异",
  ]).trim();
  if (!difference) {
    pushIssue(out, "ERR-TEST-047", undefined, "测试计划#与开发视角用例差异");
  }

  out.data = {
    tcs,
    coveredTps: [...new Set(coveredTps)],
    coveredReqs: [...new Set(coveredReqs)],
    coveredFps: [...new Set(coveredFpSet)],
    designRegistry,
  } satisfies TestPlanData;
  return out;
}

function validateTestReportInMode(
  markdown: string,
  testPlanMarkdown: string,
  state: RequirementState,
): ValidationResult {
  const out = result();
  requireSections(
    markdown,
    [
      { label: "执行摘要" },
      { label: "用例结果" },
      { label: "缺陷" },
      { label: "NFR 验证结果" },
      { label: "最终结论" },
      { label: "代码指纹" },
      { label: "计划 vs 实际执行" },
      { label: "未覆盖/未自动化条目" },
      { label: "进程清收与泄漏检查" },
      { label: "异步生命周期与终态守卫" },
    ],
    out,
    { missing: "ERR-TEST-030", empty: "ERR-TEST-031" },
  );
  const reportCleanup = sectionText(markdown, ["进程清收与泄漏检查"]);
  if (reportCleanup.trim() && !/(清理|无残留|释放|删除|通过)/.test(reportCleanup)) {
    pushIssue(out, "ERR-TEST-050", undefined, "测试报告#进程清收与泄漏检查");
  }

  // The execution mode decides the registry source; a standard-mode report may never be checked
  // against a stray merged design, and a simple-mode one never against absent standard artifacts.
  const mode = executionMode(state);
  const clarificationMarkdown =
    mode === "simple"
      ? ""
      : (readArtifact(state.controlDir, state.id, "clarification") ?? "");
  const p1Markdown =
    mode === "simple" ? "" : (readArtifact(state.controlDir, state.id, "design-p1") ?? "");
  const p2Markdown =
    mode === "simple" ? "" : (readArtifact(state.controlDir, state.id, "design-p2") ?? "");
  const simpleDesignMarkdown =
    mode === "simple"
      ? (readArtifact(state.controlDir, state.id, "simple-design") ?? undefined)
      : undefined;
  for (const message of missingRegistrySources(
    mode,
    clarificationMarkdown,
    p1Markdown,
    p2Markdown,
    simpleDesignMarkdown,
  )) {
    out.errors.push(message);
  }
  const testPlan = validateTestPlan(
    testPlanMarkdown,
    clarificationMarkdown,
    p1Markdown,
    p2Markdown,
    simpleDesignMarkdown,
    mode,
    state,
  );
  const tcs = (testPlan.data?.tcs as string[] | undefined) ?? [];
  const acceptedTcs = new Set<string>();

  // ------------------------------ 未覆盖/未自动化条目: each row needs a human-accepted escalation
  const uncoveredSection = findSection(markdown, ["未覆盖/未自动化条目"]);
  if (uncoveredSection) {
    const body = uncoveredSection.body.trim();
    const firstLine = body.split("\n").map((line) => line.trim()).find(Boolean) ?? "";
    const table = parseFirstTable(body);
    const emptyBody =
      !body || (!body.includes("|") && /^(无|暂无|none|—|-)[。.]?$/i.test(firstLine));
    if (!table && !emptyBody) {
      out.errors.push(
        "未覆盖/未自动化条目 必须用 Markdown 表格逐条列出（条目 | 类别/原因 | 升级ID | 接受项键 | 接受结论），或写「无」。",
      );
    } else if (table) {
      const hasKeyColumn = table.headers.some((value) =>
        normalizeTitle(value).includes(normalizeTitle("接受项键")),
      );
      for (const header of ["条目", "升级ID", "接受结论"]) {
        if (!table.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
          out.errors.push(`未覆盖/未自动化条目 表格缺少列：${header}`);
        }
      }
      if (structuredRefs(state) && !hasKeyColumn) {
        pushIssue(
          out,
          "ERR-ESC-002",
          { label: "未覆盖/未自动化条目", example: "TC-007" },
          "测试报告#未覆盖/未自动化条目",
        );
      }
      table.rows.forEach((row, index) => {
        const item = cell(row, "条目").trim();
        const reason =
          cell(row, "类别/原因").trim() ||
          cell(row, "类别").trim() ||
          cell(row, "原因").trim();
        const acceptance = cell(row, "接受结论").trim();
        const escIds = escalationIdsIn(cell(row, "升级ID"));
        const keyCell = cell(row, "接受项键").trim();
        if (!item) {
          out.errors.push(`未覆盖/未自动化条目 第 ${index + 1} 行缺少条目。`);
          return;
        }
        if (!reason) {
          out.errors.push(`未覆盖/未自动化条目「${item}」缺少类别/原因。`);
        }
        if (!acceptance || /未接受|待确认|待定|拒绝|pending/i.test(acceptance)) {
          out.errors.push(`未覆盖/未自动化条目「${item}」缺少明确的真人接受结论。`);
        }
        if (escIds.length === 0) {
          out.errors.push(
            `未覆盖/未自动化条目「${item}」缺少 升级ID（ESC-xxx）；未覆盖/未自动化/人工走查条目必须由真人通过 req_escalate(action="resolve", acceptedItems=[...]) 明确接受，否则 testing/GA 门禁阻断。`,
          );
          return;
        }
        let keys: string[];
        if (keyCell && !/^(—|-|无|n\/?a)$/i.test(keyCell)) {
          keys = splitKeyCell(keyCell);
        } else if (structuredRefs(state)) {
          pushIssue(
            out,
            "ERR-ESC-002",
            { label: `未覆盖/未自动化条目「${item}」`, example: "TC-007" },
            "测试报告#未覆盖/未自动化条目",
          );
          return;
        } else {
          keys = deriveCellKeys(item);
          out.warnings.push(
            `未覆盖/未自动化条目「${item}」缺少「接受项键」列（legacy 推导）：已按条目中的精确键「${keys.join("、") || "（无法推导）"}」校验；请补 接受项键 以使用结构化引用。`,
          );
        }
        const resolved = checkReferenceGroup(
          state,
          escIds,
          keys,
          `未覆盖/未自动化条目「${item}」`,
          "测试报告#升级",
          out,
        );
        for (const key of keys) {
          const parsed = canonicalAcceptanceKey(key);
          if (!parsed || parsed.kind !== "id" || !/^TC-\d{3}$/.test(parsed.canonical)) continue;
          if (resolved.some((escalation) => escalationAcceptsKey(escalation, parsed.canonical))) {
            acceptedTcs.add(parsed.canonical);
          }
        }
      });
    }
  }

  // ---------------------------------------------------------------- 用例结果
  const resultRows = tableRows(markdown, ["用例结果"]);
  const resultOutcome = new Map<string, ExecutionOutcome>();
  const seen = new Set<string>();
  for (const row of resultRows) {
    const tc = cell(row, "TC").trim();
    const status = cell(row, "结果").trim();
    if (!tc) continue;
    seen.add(tc);
    const outcome = executionOutcome(status);
    resultOutcome.set(tc, outcome);
    if (outcome !== "pass" && outcome !== "not_run") {
      pushIssue(out, "ERR-TEST-032", { tc, status }, "测试报告#用例结果");
    }
  }
  for (const tc of tcs) {
    if (!seen.has(tc)) pushIssue(out, "ERR-TEST-033", { tc }, "测试报告#用例结果");
  }

  // ------------------------------------------------------- 计划 vs 实际执行
  const planActualSection = findSection(markdown, ["计划 vs 实际执行"]);
  const planActualOutcome = new Map<string, ExecutionOutcome>();
  if (planActualSection) {
    const table = parseFirstTable(planActualSection.body);
    if (!table) {
      pushIssue(out, "ERR-TEST-036", undefined, "测试报告#计划 vs 实际执行");
    } else {
      for (const header of ["TC", "计划", "实际结果", "证据ID"]) {
        if (!table.headers.some((value) => normalizeTitle(value).includes(normalizeTitle(header)))) {
          out.errors.push(`计划 vs 实际执行 表格缺少列：${header}`);
        }
      }
      const seenActual = new Set<string>();
      table.rows.forEach((row, index) => {
        const tc = cell(row, "TC").trim();
        if (!tc) {
          out.errors.push(`计划 vs 实际执行 第 ${index + 1} 行缺少 TC。`);
          return;
        }
        if (!/^TC-\d{3}$/.test(tc)) {
          out.errors.push(`计划 vs 实际执行 用例编号格式非法：${tc}。`);
        }
        if (!tcs.includes(tc)) {
          out.errors.push(`计划 vs 实际执行 引用了测试计划中不存在的测试用例 ${tc}。`);
        }
        if (seenActual.has(tc)) {
          out.errors.push(`计划 vs 实际执行 用例 ${tc} 重复。`);
        }
        seenActual.add(tc);
        if (!cell(row, "计划").trim()) {
          out.errors.push(`计划 vs 实际执行 用例 ${tc} 缺少计划结果。`);
        }
        const actualText = cell(row, "实际结果").trim();
        const actual = executionOutcome(actualText);
        planActualOutcome.set(tc, actual);
        if (actual === "unknown") {
          out.errors.push(
            `计划 vs 实际执行 用例 ${tc} 实际结果非法：「${actualText}」，应为 通过/失败/未执行。`,
          );
        }
        if (actual === "fail") {
          out.errors.push(`计划 vs 实际执行 用例 ${tc} 实际结果为失败。`);
        }
        const evidence = cell(row, "证据ID").trim() || cell(row, "证据").trim();
        if (!evidence) {
          out.errors.push(`计划 vs 实际执行 用例 ${tc} 缺少证据 ID。`);
        }
        if (actual === "pass" && !/EV-\d{3}/.test(evidence)) {
          out.errors.push(`计划 vs 实际执行 用例 ${tc} 缺少证据 ID（EV-xxx）。`);
        }
        if (actual === "not_run") {
          const escIds = escalationIdsIn(cell(row, "升级ID"));
          if (escIds.length === 0) {
            out.errors.push(
              `计划 vs 实际执行 用例 ${tc} 未执行，但未关联已解决且明确接受的升级记录（ESC-xxx）；请列入「未覆盖/未自动化条目」并取得真人接受。`,
            );
          } else {
            const keyCell = cell(row, "接受项键").trim();
            let keys: string[];
            if (keyCell && !/^(—|-|无|n\/?a)$/i.test(keyCell)) {
              keys = splitKeyCell(keyCell);
            } else if (structuredRefs(state)) {
              pushIssue(
                out,
                "ERR-ESC-002",
                { label: `计划 vs 实际执行 用例 ${tc}`, example: tc },
                "测试报告#计划 vs 实际执行",
              );
              keys = [];
            } else {
              const tcKey = canonicalAcceptanceKey(tc)?.canonical ?? tc;
              keys = [tcKey];
              out.warnings.push(
                `计划 vs 实际执行 用例 ${tc} 缺少「接受项键」列（legacy 推导）：已按 TC 精确键「${tcKey}」校验；请补 接受项键 以使用结构化引用。`,
              );
            }
            if (keys.length > 0) {
              const tcKey = canonicalAcceptanceKey(tc)?.canonical ?? tc;
              if (!keys.includes(tcKey)) {
                const primary = state.escalations?.find((entry) => entry.id === escIds[0]);
                const accepted = effectiveAcceptedKeys(primary);
                pushIssue(
                  out,
                  "ERR-ESC-004",
                  {
                    label: `计划 vs 实际执行 用例 ${tc}`,
                    id: primary?.id ?? escIds[0],
                    expected: tcKey,
                    accepted: accepted.length > 0 ? accepted.join("、") : "（无）",
                    example: tcKey,
                  },
                  "测试报告#计划 vs 实际执行",
                );
              } else {
                const resolved = checkReferenceGroup(
                  state,
                  escIds,
                  keys,
                  `计划 vs 实际执行 用例 ${tc}`,
                  "测试报告#计划 vs 实际执行",
                  out,
                );
                if (resolved.length > 0) acceptedTcs.add(tc);
              }
            }
          }
        }
      });
      for (const tc of tcs) {
        if (!seenActual.has(tc)) {
          pushIssue(out, "ERR-TEST-034", { tc }, "测试报告#计划 vs 实际执行");
        }
      }
    }
  }

  // Uncovered / unexecuted cases may only pass with a resolved, item-accepting human escalation.
  for (const tc of tcs) {
    const result = resultOutcome.get(tc);
    const actual = planActualOutcome.get(tc);
    if ((result === "not_run" || actual === "not_run") && !acceptedTcs.has(tc)) {
      pushIssue(out, "ERR-TEST-008", { tc }, "测试报告#未覆盖/未自动化条目");
    }
    if (result && actual && result !== actual) {
      pushIssue(out, "ERR-TEST-035", { tc, result, actual }, "测试报告#计划 vs 实际执行");
    }
  }

  // Any remaining risk line in the report (outside the uncovered table) must also point at an
  // accepted escalation; a risk sentence alone never passes the gate.
  for (const line of linesOutsideSections(markdown, ["未覆盖/未自动化条目"])) {
    if (!riskLineRequiresAcceptance(line)) continue;
    const lineTcs = extractIds(line, "TC");
    if (lineTcs.some((tc) => acceptedTcs.has(tc))) continue;
    checkRiskEscalationLine(state, line, "测试报告", out);
  }

  const openDefects = state.defects.filter(
    (defect) => defect.status !== "verified" && defect.status !== "rejected",
  );
  for (const defect of openDefects) {
    out.errors.push(`缺陷 ${defect.id} 未验证关闭（当前 ${defect.status}）。`);
  }

  const testRegistryData = testRegistry(
    clarificationMarkdown,
    p1Markdown,
    p2Markdown,
    simpleDesignMarkdown,
    mode,
    state,
  );
  const nfrIndicators = testRegistryData.nfrIndicators;
  const nfrIds = testRegistryData.nfrIds;
  const nfrSection = sectionText(markdown, ["NFR 验证结果"]);
  if (nfrEnforced(state) && nfrIds.length > 0) {
    for (const id of nfrIds) {
      if (!containsIdToken(nfrSection, id)) {
        pushIssue(
          out,
          "ERR-NFR-034",
          { detail: `测试报告 NFR 验证结果缺少 NFR ${id} 的结果行。` },
          "测试报告#NFR验证结果",
        );
      }
    }
    for (const unknown of unknownNfrIdsIn(nfrSection, nfrIds)) {
      pushIssue(
        out,
        "ERR-NFR-035",
        { detail: `测试报告 NFR 验证结果引用了不存在的 NFR-ID ${unknown}。` },
        "测试报告#NFR验证结果",
      );
    }
  } else if (nfrIndicators.length > 0) {
    for (const indicator of nfrIndicators) {
      if (!nfrSection.includes(indicator)) {
        pushIssue(out, "ERR-TEST-044", { indicator }, "测试报告#NFR验证结果");
      }
    }
  }
  // H1/H5 (TODO 51/54): strict NFR conclusions (no substring pass; 未通过/不通过/未达标 are failures).
  const nfrReport = parseNfrReport(markdown);
  if (nfrReport.rows.length > 0) {
    for (const row of nfrReport.rows) {
      const outcome = parseStrictOutcome(row.conclusionCell, "nfr-conclusion");
      if (outcome === "fail") {
        pushIssue(
          out,
          "ERR-NFR-027",
          { detail: `NFR ${row.nfrId ?? row.key} 结论为未通过/不达标（「${row.conclusionCell}」），不能放行。` },
          "测试报告#NFR验证结果",
        );
      } else if (outcome === "invalid") {
        pushIssue(
          out,
          "ERR-NFR-027",
          { detail: `NFR ${row.nfrId ?? row.key} 结论「${row.conclusionCell}」必须为严格枚举（通过/达标/pass 或 未通过/不通过/未达标/fail）。` },
          "测试报告#NFR验证结果",
        );
      }
    }
  } else {
    if (/未通过|不通过|未达标|不达标/.test(nfrSection)) {
      pushIssue(out, "ERR-NFR-027", { detail: "NFR 结论包含否定表述（未通过/不通过/未达标），不得按通过放行。" }, "测试报告#NFR验证结果");
    } else if (!/(通过|达标|pass|passed)/i.test(nfrSection)) {
      pushIssue(out, "ERR-TEST-045", undefined, "测试报告#NFR验证结果");
    }
  }
  const nfrGateNeeded =
    state.evidencePolicy?.mode === "v2" ||
    nfrReport.format === "v2" ||
    state.nfrApplicabilityMode === "enforced";
  const nfrGateBlockers = nfrGateNeeded
    ? nfrEvidenceBlockers(state, markdown, state.codeFingerprint, {
        planMarkdown: testPlanMarkdown,
      })
    : [];
  out.errors.push(...formatEvidenceBlockers(nfrGateBlockers));

  const enforcedReport = testDesignIsolationEnforced(state);
  let finalVerdictData: { finalVerdict: "pass" | "fail"; verdicts: unknown[]; frozenTcIds: string[] } | undefined;
  if (enforcedReport) {
    const frozenTcIds =
      state.testPlanFrozenTcIds && state.testPlanFrozenTcIds.length > 0
        ? state.testPlanFrozenTcIds
        : tcs;
    const planSection = findSection(testPlanMarkdown, ["测试用例"]);
    const planTable = planSection ? parseFirstTable(planSection.body) : undefined;
    const evidenceModes: Record<string, "automated" | "manual" | "review"> = {};
    const tdpIdsByTc: Record<string, string[]> = {};
    for (const row of planTable?.rows ?? []) {
      const id = cell(row, "ID").trim();
      if (!id) continue;
      const rawMode = cell(row, "证据模式").trim().toLowerCase();
      evidenceModes[id] = /manual|人工/.test(rawMode) ? "manual" : /review|评审/.test(rawMode) ? "review" : "automated";
      tdpIdsByTc[id] = extractTdpIds(cell(row, "设计测试点"));
    }
    const catalog = buildTestPointCatalog(
      mode === "simple"
        ? { mode, simpleDesignMarkdown, scope: "full" }
        : { mode, clarificationMarkdown, p1Markdown, p2Markdown, scope: "full" },
    );
    const kindByPoint = new Map(catalog.points.map((point) => [point.id, point.kind]));
    const tdpKindsByTc: Record<string, Array<typeof catalog.points[number]["kind"]>> = {};
    for (const [tcId, tdpIds] of Object.entries(tdpIdsByTc)) {
      tdpKindsByTc[tcId] = tdpIds
        .map((tdpId) => kindByPoint.get(tdpId))
        .filter((kind): kind is typeof catalog.points[number]["kind"] => Boolean(kind));
    }
    const recordCurrent = nfrApplicabilityEnforced(state) ? nfrApplicabilityRecordFor(state) : undefined;
    const nfrEvidenceIndicators =
      recordCurrent?.record && recordCurrent.record.mode === "some"
        ? recordCurrent.record.metrics
            .filter(
              (metric) =>
                metric.evidenceMode === "automated" &&
                (recordCurrent.record!.rows.find((row) => row.category === metric.category)?.priority === "release-blocker" ||
                  recordCurrent.record!.rows.find((row) => row.category === metric.category)?.priority === "required"),
            )
            .map((metric) => metric.nfrId || metric.indicator)
        : [];
    const evidenceCheck = testCaseEvidenceBlockers({
      state,
      reportMarkdown: markdown,
      frozenTcIds,
      currentFingerprint: state.codeFingerprint,
      enforced: true,
      evidenceModes,
      tdpKindsByTc,
      nfrEvidenceIndicators,
    });
    out.errors.push(...evidenceCheck.errors);
    out.warnings.push(...evidenceCheck.warnings);
    const independentBlockers =
      state.evidencePolicy?.mode === "v2"
        ? independentVerificationBlockers(state, markdown, {
            currentFingerprint: state.codeFingerprint,
          })
        : [];
    out.errors.push(...formatEvidenceBlockers(independentBlockers));
    const structuredVerdict: "pass" | "fail" =
      evidenceCheck.finalVerdict === "pass" &&
      nfrGateBlockers.length === 0 &&
      independentBlockers.length === 0
        ? "pass"
        : "fail";
    finalVerdictData = {
      finalVerdict: structuredVerdict,
      verdicts: evidenceCheck.verdicts,
      frozenTcIds,
    };
    const sup = validateSupplementCases(markdown, state, {
      enforced: true,
      currentFingerprint: state.codeFingerprint,
      frozenTcIds,
    });
    out.errors.push(...sup.errors);
    out.warnings.push(...sup.warnings);
    const conclusionSection = sectionText(markdown, ["最终结论"])
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.replace(/[\s*_`#]/g, "").replace(/[。.]$/, "").trim())
      .find(Boolean) ?? "";
    const strictConclusion = parseStrictOutcome(conclusionSection, "final-conclusion");
    const declared: "pass" | "fail" | "invalid" =
      strictConclusion === "pass" ? "pass" : strictConclusion === "fail" ? "fail" : "invalid";
    if (declared === "invalid") {
      pushIssue(out, "ERR-TEST-070", { detail: `最终结论必须为严格枚举 PASS/通过 或 FAIL/不通过/未通过/失败（当前：「${conclusionSection}」）。` }, "测试报告#最终结论");
    } else if (declared !== structuredVerdict) {
      pushIssue(out, "ERR-TEST-070", { detail: `报告最终结论 ${declared} 与结构化判定 ${structuredVerdict} 不一致。` }, "测试报告#最终结论");
    }
    if (structuredVerdict !== "pass") {
      out.errors.push("[ERR-TEST-070] 测试报告结构化判定未通过（存在未通过/未接受未执行/无效证据的冻结 TC、NFR 证据无效或有未关闭缺陷）。");
    }
  } else {
    const conclusion = sectionText(markdown, ["最终结论"]);
    const strictConclusion = parseStrictOutcome(conclusion.trim(), "final-conclusion");
    if (strictConclusion !== "pass") {
      pushIssue(out, "ERR-TEST-040", { detail: "最终结论必须为严格枚举 PASS/通过（未通过/不通过/否定表述不得判为通过）。" }, "测试报告#最终结论");
    }
    const sup = validateSupplementCases(markdown, state, {
      enforced: false,
      currentFingerprint: state.codeFingerprint,
      frozenTcIds: tcs,
    });
    out.warnings.push(...sup.errors);
  }
  if (finalVerdictData) {
    out.data = { ...(out.data ?? {}), ...finalVerdictData };
  }
  if (nfrApplicabilityEnforced(state)) {
    const current = nfrApplicabilityRecordFor(state);
    if (!current.record) {
      pushIssue(out, "ERR-NFR-011", { detail: current.staleReason ?? "NFR 适用性结论未确认/已失效" }, "测试报告#NFR验证结果");
    } else if (current.record.mode === "zero") {
      const hash12 = current.record.confirmation.artifactHash.slice(0, 12);
      if (!/零适用/.test(nfrSection) || !/逐类挑战确认/.test(nfrSection) || !nfrSection.includes(hash12) || !/nfrApplicability/.test(nfrSection)) {
        pushIssue(out, "ERR-NFR-013", { detail: `零适用结论下测试报告 §4 必须写「零适用（经逐类挑战确认；哈希 ${hash12}；记录见 state.nfrApplicability）」且不得列指标。` }, "测试报告#NFR验证结果");
      }
      const dataRows = parseAllTables(nfrSection).flatMap((table) => table.rows).filter((row) => Object.values(row).some((value) => value.trim().length > 0));
      if (dataRows.length > 0) {
        pushIssue(out, "ERR-NFR-013", { detail: "零适用结论下测试报告 §4 不得列出任何 NFR 指标行。" }, "测试报告#NFR验证结果");
      }
    } else {
      for (const metric of current.record.metrics) {
        if (metric.evidenceMode === "review" && !/(评审|结构测试|静态检查)/.test(nfrSection)) {
          pushIssue(out, "ERR-NFR-013", { detail: `review 类 NFR 指标「${metric.indicator}」需在报告 §4 写评审/结构测试/静态检查结果。` }, "测试报告#NFR验证结果");
        }
      }
    }
  }
  if (!/代码指纹/.test(markdown)) {
    pushIssue(out, "ERR-TEST-041", undefined, "测试报告#代码指纹");
  }
  // I9 (TODO 64): rerun/flaky audit, quarantine acceptance and baseline failure attribution.
  const rerunAudit = rerunAuditBlockers(state, markdown);
  out.errors.push(...formatEvidenceBlockers(rerunAudit.blockers));
  out.errors.push(...formatEvidenceBlockers(quarantineBlockers(state, markdown)));
  if (hasStructuredBaseline(state)) {
    const baselineCases = (state.baselineTriage?.failures ?? []).flatMap((failure) => failure.cases ?? []);
    const currentCases = state.evidence
      .filter((ev) => !ev.baseline && ev.parsedSummary && ev.parsedSummary.reliable !== false)
      .flatMap((ev) =>
        (ev.parsedSummary?.cases ?? []).map((item) => ({
          name: item.name || item.id,
          status: item.status,
          ...(item.failureMessage ? { failureMessage: item.failureMessage } : {}),
        })),
      );
    const declaredClasses = parseReportFailureClasses(markdown);
    for (const tcId of tcs) {
      const res = resultOutcome.get(tcId);
      const act = planActualOutcome.get(tcId);
      const result: "pass" | "fail" | "not-run" | "invalid" =
        res === "pass" && (act === undefined || act === "pass")
          ? "pass"
          : res === "fail" || act === "fail"
            ? "fail"
            : res === "not_run" || act === "not_run"
              ? "not-run"
              : "invalid";
      const expected = classifyFailure({ tcId, result, baselineCases, currentCases });
      const declared = (declaredClasses[tcId] ?? "").trim();
      if (!declared) {
        pushIssue(
          out,
          "ERR-TEST-041",
          { detail: `测试报告缺少 TC ${tcId} 的「失败分类」列值（基线/当前结构化结果可判定应为 ${expected}）。` },
          "测试报告#计划 vs 实际执行",
        );
        continue;
      }
      const normalizedDeclared = declared.replace(/^—$|^-$|^无$/, "—");
      const acceptedNone = expected === "—" && /^(—|-|无|无失败|通过)$/.test(declared);
      if (!acceptedNone && normalizedDeclared !== expected) {
        pushIssue(
          out,
          "ERR-TEST-041",
          { detail: `测试报告 TC ${tcId} 的失败分类「${declared}」与基线/当前结构化结果不一致（应为 ${expected}）。` },
          "测试报告#计划 vs 实际执行",
        );
      }
    }
  }
  return out;
}

export function validateAgentsGuide(markdown: string): ValidationResult {
  const out = result();
  requireSections(
    markdown,
    [
      { label: "项目概览", aliases: ["项目定位"] },
      { label: "架构与插件契约", aliases: ["架构", "插件契约"] },
      { label: "目录与入口", aliases: ["目录结构", "入口"] },
      { label: "构建与测试", aliases: ["构建/测试", "测试命令"] },
      { label: "编码约束", aliases: ["约束", "编码规范"] },
      { label: "扩展点与常见修改路径", aliases: ["扩展点", "常见修改"] },
    ],
    out,
    { missing: "ERR-DEV-003", empty: "ERR-DEV-004" },
  );
  if (markdown.trim().length < 400) {
    out.errors.push("AGENTS.md 内容过少：需要项目概览、架构/契约、目录入口、构建测试、编码约束与扩展点。");
  }
  const overview = sectionText(markdown, ["项目概览", "项目定位"]);
  if (overview.trim().length < 20) {
    out.errors.push("AGENTS.md 的项目概览内容过少。");
  }
  const arch = sectionText(markdown, ["架构与插件契约", "架构", "插件契约"]);
  if (!/(插件|模块|文件|类|函数)/.test(arch) || !/(契约|接口|边界|hook|导出|调用)/i.test(arch)) {
    out.errors.push("AGENTS.md 的架构与插件契约需要说明模块/插件边界与契约。");
  }
  const dir = sectionText(markdown, ["目录与入口", "目录结构", "入口"]);
  if (!/(src\/|plugins\/|test\/|[\w./-]+\.(?:js|ts|tsx|jsx|mjs|cjs|py|go|rs|java|kt|md))/.test(dir)) {
    out.errors.push("AGENTS.md 的目录与入口需要给出真实路径或入口文件。");
  }
  const build = sectionText(markdown, ["构建与测试", "构建/测试", "测试命令"]);
  if (!/(npm|pnpm|yarn|node|pytest|cargo|go test|mvn|make|gradle)/i.test(build) || !/(test|测试)/i.test(build)) {
    out.errors.push("AGENTS.md 的构建与测试需要给出可执行命令。");
  }
  const constraints = sectionText(markdown, ["编码约束", "约束", "编码规范"]);
  if (!/(必须|禁止|不要|避免|约束|不得)/.test(constraints)) {
    out.errors.push("AGENTS.md 的编码约束需要明确必须/禁止事项。");
  }
  const extension = sectionText(markdown, ["扩展点与常见修改路径", "扩展点", "常见修改"]);
  if (!/(新增|扩展|修改|复用|入口|文件|模块)/.test(extension)) {
    out.errors.push("AGENTS.md 的扩展点与常见修改路径需要说明改哪里、复用哪些模块。");
  }
  checkBuildToolchainSection(markdown, "AGENTS.md", "构建与工具链约定", out, {
    missing: "error",
    missingMessage: "缺少章节：构建与工具链约定",
  });
  return out;
}

const HOTFIX_REQUIRED_SECTIONS = [
  "问题描述",
  "根因假设",
  "影响范围",
  "复现用例与验证",
  "热修授权",
  "回滚策略",
  "验证策略",
];

const HOTFIX_LEGACY_SECTIONS = ["问题描述", "影响范围", "修复方案", "验收标准", "关联缺陷/变更"];

export function validateHotfixNote(
  markdown: string,
  options: { state?: RequirementState; v2?: boolean } = {},
): ValidationResult {
  const out = result();
  const v2 = options.v2 === true || (options.state ? isWorkflowV2(options.state) : false);
  if (!v2) {
    // Legacy hotfix notes keep the old 5-section contract with a migration warning when the new
    // entry package sections are absent.
    requireSections(
      markdown,
      HOTFIX_LEGACY_SECTIONS.map((label) => ({ label })),
      out,
    );
    if (!HOTFIX_REQUIRED_SECTIONS.some((label) => findSection(markdown, [label]))) {
      out.warnings.push(
        "旧热修说明（5 节 legacy）：新需求需按 7 节最小入口包（问题/根因假设/影响范围/复现用例与验证/热修授权/回滚策略/验证策略）提交。",
      );
    }
    return out;
  }
  for (const label of HOTFIX_REQUIRED_SECTIONS) {
    const section = findSection(markdown, [label]);
    if (!section) {
      out.errors.push(`[ERR-HOT-001] 热修说明缺少必需章节：${label}`);
      continue;
    }
    const body = section.body.replace(/\s+/g, " ").trim();
    if (body.length < 6 || /^(待补充|待定|tbd|todo|无|暂无|…|\.{2,}|-+)$/i.test(body)) {
      out.errors.push(`[ERR-HOT-001] 热修说明章节「${label}」为空或占位内容。`);
    }
  }
  const authSection = findSection(markdown, ["热修授权"]);
  if (authSection) {
    const text = authSection.body;
    if (!/confirmationId|确认编号|\bESC-\d{3}\b/i.test(text)) {
      out.errors.push(
        "[ERR-HOT-001] 「热修授权」必须填写插件签发的 confirmationId，或关联已 resolved 的 ESC-NNN（acceptedItems 精确含 hotfix:<id>）。",
      );
    }
    if (!/确认人|confirmedBy|来源|主控代录|UI 回答/.test(text)) {
      out.errors.push(
        "[ERR-HOT-001] 「热修授权」必须标注确认人/来源（Host 中介 UI 回答（插件发起）或主控代录 lead-attested）。",
      );
    }
  }
  const repro = findSection(markdown, ["复现用例与验证"]);
  if (repro && !/(TC-\d{3}|复现步骤|步骤|预期)/.test(repro.body)) {
    out.errors.push("[ERR-HOT-001] 「复现用例与验证」必须给出复现 TC-ID 或复现步骤与预期结果。");
  }
  const rollback = findSection(markdown, ["回滚策略"]);
  if (rollback && !/(回滚|步骤|条件|数据)/.test(rollback.body)) {
    out.errors.push("[ERR-HOT-001] 「回滚策略」必须说明回滚条件/步骤/数据影响。");
  }
  return out;
}

/** Section titles accepted for the CR change-impact matrix of a design artifact. */
const CHANGE_IMPACT_SECTION_NAMES = ["变更影响", "变更影响分析", "变更影响矩阵"];

const CHANGE_IMPACT_MISSING_WARNING =
  "CR 打开但设计件缺少『变更影响』小节：请补「## 变更影响」矩阵（受影响条目 | 既有内容摘要 | 变更后内容 | 兼容性 | 需更新的既有测试）。";
const CHANGE_IMPACT_IDS_WARNING =
  "变更影响未列出受影响的 REQ/FP/MOD：请在「变更影响」矩阵中逐条写明受影响的既有条目。";
const CHANGE_IMPACT_EXTEND_WARNING =
  "变更影响未说明既有模块如何被扩展：请写明受影响的既有 MOD/文件如何就地修改/扩展（接口签名、字段、状态、错误分支、数据表）。";

/**
 * Soft check for the CR scenario: an open change request must be reflected in the design artifact.
 *
 * Warning only, and only while a change request is open: requirements without a CR are completely
 * unaffected (zero warnings), so already-frozen designs stay valid. The caller decides the artifact
 * kind; this function is applied to design deliverables only (`design-p1` / `design-p2` /
 * `simple-design`).
 */
export function checkChangeImpact(
  markdown: string,
  state: RequirementState,
  out: ValidationResult,
): void {
  const changes = state.changes ?? [];
  if (!changes.some((change) => change.status === "open")) return;
  const section = findSection(markdown, CHANGE_IMPACT_SECTION_NAMES);
  if (!section) {
    out.warnings.push(CHANGE_IMPACT_MISSING_WARNING);
    return;
  }
  const text = `${section.title}\n${section.body}`;
  if (!/\b(?:REQ|FP|MOD)-\d{3}\b/.test(text)) {
    out.warnings.push(CHANGE_IMPACT_IDS_WARNING);
    return;
  }
  const touchesModule =
    /\bMOD-\d{3}\b/.test(text) ||
    /[\w.-]+\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|md)\b/.test(text) ||
    /\bsrc[\\/]/.test(text);
  if (touchesModule && !/(就地|修改|扩展)/.test(text)) {
    out.warnings.push(CHANGE_IMPACT_EXTEND_WARNING);
  }
}

/**
 * Legacy Markdown validation (unchanged for deliverables without a structured block).
 */
function legacyValidateArtifact(
  kind: ArtifactKind,
  content: string,
  state: RequirementState,
): ValidationResult {
  let out: ValidationResult;
  switch (kind) {
    case "clarification":
      out = validateClarification(content, DEFAULT_TECH_STACK_DENYLIST, state);
      break;
    case "feasibility":
      out = validateFeasibility(content, { v2: isWorkflowV2(state) });
      break;
    case "simple-design":
      out = validateSimpleDesign(content, state);
      break;
    case "design-p1":
      out = validateP1(
        content,
        readArtifact(state.controlDir, state.id, "clarification") ?? "",
        state,
      );
      break;
    case "design-p2":
      out = validateP2(
        content,
        readArtifact(state.controlDir, state.id, "design-p1") ?? "",
        readArtifact(state.controlDir, state.id, "clarification") ?? "",
        state,
      );
      break;
    case "dev-report":
      out = validateDevReport(content);
      break;
    case "agents-guide":
      out = validateAgentsGuide(content);
      break;
    case "test-plan": {
      // The execution mode alone selects the registry source (never simple-design as a fallback for
      // a standard-mode requirement that is missing its own deliverables).
      const mode = executionMode(state);
      const clarification =
        mode === "simple" ? "" : (readArtifact(state.controlDir, state.id, "clarification") ?? "");
      const p1 =
        mode === "simple" ? "" : (readArtifact(state.controlDir, state.id, "design-p1") ?? "");
      const p2 =
        mode === "simple" ? "" : (readArtifact(state.controlDir, state.id, "design-p2") ?? "");
      const simpleDesign =
        mode === "simple"
          ? (readArtifact(state.controlDir, state.id, "simple-design") ?? undefined)
          : undefined;
      out = validateTestPlan(content, clarification, p1, p2, simpleDesign, mode, state);
      break;
    }
    case "test-report":
      out = validateTestReport(
        content,
        readArtifact(state.controlDir, state.id, "test-plan") ?? "",
        state,
      );
      break;
    case "hotfix-note":
      out = validateHotfixNote(content, { state });
      break;
    case "ga":
      out = { errors: [], warnings: [] };
      break;
    default:
      out = { errors: [`未知交付件类型：${kind}`], warnings: [] };
  }
  // The CR-scenario soft check is scoped to the design stages; every other artifact and every
  // requirement without an open CR is untouched.
  if (kind === "design-p1" || kind === "design-p2" || kind === "simple-design") {
    checkChangeImpact(content, state, out);
  }
  return out;
}

/**
 * State-aware exported validator wrappers: new requirements (workflowVersion=2) use enforced
 * section matching even when the validator is called directly; legacy states keep legacy mode.
 * Calls without a state inherit the active section mode (validateArtifact already scopes it).
 */
export function validateClarification(
  markdown: string,
  denylist = DEFAULT_TECH_STACK_DENYLIST,
  state?: RequirementState,
): ValidationResult {
  return state
    ? withSectionMode(sectionModeForState(state), () =>
        validateClarificationInMode(markdown, denylist, state),
      )
    : validateClarificationInMode(markdown, denylist, state);
}

export function validateP1(
  markdown: string,
  clarificationMarkdown: string,
  state?: RequirementState,
): ValidationResult {
  return state
    ? withSectionMode(sectionModeForState(state), () =>
        validateP1InMode(markdown, clarificationMarkdown, state),
      )
    : validateP1InMode(markdown, clarificationMarkdown, state);
}

export function validateP2(
  markdown: string,
  p1Markdown: string,
  clarificationMarkdown: string,
  state?: RequirementState,
): ValidationResult {
  return state
    ? withSectionMode(sectionModeForState(state), () =>
        validateP2InMode(markdown, p1Markdown, clarificationMarkdown, state),
      )
    : validateP2InMode(markdown, p1Markdown, clarificationMarkdown, state);
}

export function validateSimpleDesign(
  markdown: string,
  state?: RequirementState,
): ValidationResult {
  return state
    ? withSectionMode(sectionModeForState(state), () => validateSimpleDesignInMode(markdown, state))
    : validateSimpleDesignInMode(markdown, state);
}

export function validateTestPlan(
  markdown: string,
  clarificationMarkdown: string,
  p1Markdown: string,
  p2Markdown: string,
  simpleDesignMarkdown: string | undefined,
  mode: ExecutionMode,
  state?: RequirementState,
): ValidationResult {
  return state
    ? withSectionMode(sectionModeForState(state), () =>
        validateTestPlanInMode(
          markdown,
          clarificationMarkdown,
          p1Markdown,
          p2Markdown,
          simpleDesignMarkdown,
          mode,
          state,
        ),
      )
    : validateTestPlanInMode(
        markdown,
        clarificationMarkdown,
        p1Markdown,
        p2Markdown,
        simpleDesignMarkdown,
        mode,
        state,
      );
}

export function validateTestReport(
  markdown: string,
  testPlanMarkdown: string,
  state: RequirementState,
): ValidationResult {
  return withSectionMode(sectionModeForState(state), () =>
    validateTestReportInMode(markdown, testPlanMarkdown, state),
  );
}

/**
 * Validate one artifact (OPT-01 dual track):
 * - no structured block: legacy Markdown validation (plus artifactFormat/legacyWarning policy);
 * - structured block present: validate the human Markdown body with the legacy rules, run the
 *   complete semantic consistency check against the payload (`ERR-ART-006`) and verify the
 *   generation marker (`ERR-ART-009`); parse errors are `ERR-ART-001..005`.
 */
export function validateArtifact(
  kind: ArtifactKind,
  content: string,
  state: RequirementState,
): ValidationResult {
  return withSectionMode(sectionModeForState(state), () =>
    validateArtifactInMode(kind, content, state),
  );
}

function validateArtifactInMode(
  kind: ArtifactKind,
  content: string,
  state: RequirementState,
): ValidationResult {
  const policy = artifactFormatPolicy(state);
  if (policy.format === "markdown") {
    return legacyValidateArtifact(kind, content, state);
  }
  const parsed = parseStructuredArtifact(content, kind);
  if (!parsed.present) {
    const out = legacyValidateArtifact(kind, content, state);
    legacyFormatPolicyIssue(kind, policy, out);
    return out;
  }
  const body = bodyWithoutStructuredParts(content);
  const out = legacyValidateArtifact(kind, body, state);
  for (const value of parsed.issues) {
    if (!out.issues) out.issues = [];
    out.issues.push(value);
    if (value.severity === "warning") out.warnings.push(value.message);
    else out.errors.push(value.message);
  }
  if (parsed.envelope) {
    checkArtifactSemanticConsistency(kind, content, parsed.envelope.payload, out);
    checkArtifactGeneratedMarker(kind, content, parsed.envelope.payload, out);
  }
  return out;
}

export function formatValidation(out: ValidationResult): string {
  const lines: string[] = [];
  const issues = out.issues ?? [];
  const used = new Set<number>();
  const render = (message: string, severity: "error" | "warning"): string => {
    const index = issues.findIndex(
      (item, position) =>
        !used.has(position) && item.severity === severity && item.message === message,
    );
    if (index < 0) return `- ${message}`;
    used.add(index);
    const item = issues[index];
    const prefix = item.message.startsWith(`[${item.code}]`) ? "" : `[${item.code}] `;
    return `- ${prefix}${item.message}${item.location ? `（${item.location}）` : ""}`;
  };
  if (out.errors.length) {
    lines.push("校验失败：");
    for (const error of out.errors) lines.push(render(error, "error"));
  }
  if (out.warnings.length) {
    lines.push("警告：");
    for (const warning of out.warnings) lines.push(render(warning, "warning"));
  }
  if (!lines.length) lines.push("校验通过。");
  return lines.join("\n");
}
