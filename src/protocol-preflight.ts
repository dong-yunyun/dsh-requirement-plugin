/**
 * Unified grammar-level preflight (TODO 89).
 *
 * Read-only: never writes state/files, never appends events, never runs configured commands.
 * `req_preflight`, `req_artifact(dryRun=true)`, real submission and `scripts/protocol-check.mjs`
 * all call this same function so the error set and `rulesDigest` stay identical. All independent
 * problems are collected in one pass (no fail-fast), normalized to PreflightIssue with
 * code/severity/protocol/version/rule/location/expected/received/fixExample + suppressedBy.
 */
import { createHash } from "node:crypto";
import path from "node:path";
import type { ArtifactKind, RequirementState } from "./types.js";
import { issue, type ValidationIssue } from "./issues.js";
import {
  ALL_PROTOCOL_IDS,
  CORE_PROTOCOL_IDS,
  getProtocol,
  protocolDigest,
  protocolVersionOf,
} from "./protocol-registry.js";
import { analyzeSmokeLog } from "./smoke.js";
import { parsePathCell } from "./design-paths.js";
import { validateVerificationCommandsIssues } from "./config-check.js";
import { validateArtifact } from "./validation.js";
import { isWorkflowV2 } from "./workflow-version.js";

export interface PreflightIssue {
  code: string;
  severity: "error" | "warning";
  protocol: string;
  protocolVersion: string;
  rule: string;
  location: string;
  message: string;
  expected: string;
  received?: string;
  fixExample: string;
  suppressedBy?: string;
}

export interface PreflightInput {
  kind?: ArtifactKind;
  content?: string;
  smokeLog?: string;
  fileList?: {
    cell: string;
    directory?: string;
    allowGlob?: boolean;
    source?: string;
    cwd?: string;
  };
  commands?: Record<string, string>;
  protocol?: string;
  requirementId?: string;
}

export interface PreflightContext {
  /** Loaded requirement state (for artifact validation mode / upstream checks). */
  state?: RequirementState;
  /** Code directory used for command/path resolution (defaults to state.codeDir/cwd). */
  codeDir?: string;
  cwd?: string;
}

export interface PreflightReport {
  ok: boolean;
  issues: PreflightIssue[];
  protocols: Array<{ id: string; version: string; digest: string }>;
  rulesDigest: string;
}

export const PREFLIGHT_RULES_REVISION = "protocol-preflight/1";

const ARTIFACT_KINDS: ArtifactKind[] = [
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
];

/** Digest of every protocol definition + preflight rule revision (same across all callers). */
export function preflightRulesDigest(): string {
  const protocols = ALL_PROTOCOL_IDS.map((id) => ({
    id,
    version: protocolVersionOf(id),
    digest: protocolDigest(id),
  }));
  return createHash("sha256")
    .update(JSON.stringify({ revision: PREFLIGHT_RULES_REVISION, protocols }))
    .digest("hex");
}

function defaultProtocolForCode(code: string): string {
  if (code.startsWith("ERR-SMOKE")) return "smoke.log";
  if (code.startsWith("ERR-DES") || code === "ERR-IMPL-001" || code === "ERR-PROTO-020" || code === "ERR-PROTO-021") {
    return "design.filelist";
  }
  if (
    code.startsWith("ERR-EXEC") ||
    code.startsWith("ERR-CFG") ||
    code === "ERR-PROTO-030"
  ) {
    return "verify.commands";
  }
  return "artifact.sections";
}

function protocolMeta(protocolId: string): { protocol: string; protocolVersion: string } {
  return {
    protocol: protocolId,
    protocolVersion: protocolVersionOf(protocolId) ?? "1.0",
  };
}

function validExampleFor(protocolId: string): string {
  const protocol = getProtocol(protocolId);
  const first = protocol?.examples.valid?.[0]?.text;
  return first ?? "按消息修正后重新提交。";
}

function inferExpected(value: ValidationIssue, protocolId: string): string {
  const params = value.params ?? {};
  if (typeof params.label === "string") {
    if (value.code.endsWith("-001") || value.code.endsWith("-003") || value.code.endsWith("-005")) {
      return `## ${params.label}`;
    }
    if (value.code.endsWith("-002") || value.code.endsWith("-004") || value.code.endsWith("-006")) {
      return `${params.label} 下填写非空内容`;
    }
    return `包含章节「${params.label}」`;
  }
  if (typeof params.header === "string") return `表头包含列「${params.header}」`;
  if (value.code === "ERR-DEV-005") return "至少一个 EV-NNN 证据 ID";
  if (value.code === "ERR-PROTO-004") return "至少提供一种预检主体（kind+content / smokeLog / fileList / commands）";
  return "符合协议文法与结构要求";
}

function inferFixExample(value: ValidationIssue, protocolId: string, expected: string): string {
  const params = value.params ?? {};
  if (typeof params.label === "string" && expected.startsWith("## ")) {
    return `${expected}\n\n（填写本章节内容）`;
  }
  if (typeof params.header === "string") {
    return `| ${params.header} | ... |\n|---|---|\n| 示例 | ... |`;
  }
  if (value.code === "ERR-DEV-005") {
    return "| EV-001 | 构建/测试命令 | 0 | 1ms | 证据日志 |";
  }
  if (protocolId === "verify.commands") return validExampleFor("verify.commands");
  if (protocolId === "design.filelist") return "src/ui/a.css";
  if (protocolId === "smoke.log") return validExampleFor("smoke.log");
  return validExampleFor("artifact.sections");
}

function toPreflightIssue(
  value: ValidationIssue,
  options: { protocol?: string; location?: string; received?: string } = {},
): PreflightIssue {
  const protocolId = value.protocol ?? options.protocol ?? defaultProtocolForCode(value.code);
  const version = value.protocolVersion ?? protocolVersionOf(protocolId) ?? "1.0";
  const expected = value.expected ?? inferExpected(value, protocolId);
  const fixExample = value.fixExample ?? inferFixExample(value, protocolId, expected);
  const params = value.params;
  const received =
    value.received ??
    options.received ??
    (params && Object.keys(params).length > 0 ? JSON.stringify(params).slice(0, 200) : undefined);
  const issueValue: PreflightIssue = {
    code: value.code,
    severity: value.severity,
    protocol: protocolId,
    protocolVersion: version,
    rule: value.rule ?? `legacy.${value.code}`,
    location: value.location ?? options.location ?? "(artifact)",
    message: value.message,
    expected,
    fixExample,
    ...(received !== undefined ? { received } : {}),
    ...(value.suppressedBy ? { suppressedBy: value.suppressedBy } : {}),
  };
  return issueValue;
}

function syntheticStateFor(kind: ArtifactKind | undefined, ctx: PreflightContext): RequirementState {
  const codeDir = ctx.codeDir ?? ctx.cwd ?? process.cwd();
  const mode = kind === "simple-design" ? "simple" : "standard";
  const stage =
    kind === "clarification" || kind === "feasibility"
      ? "clarifying"
      : kind === "simple-design"
        ? "simple_design"
        : kind === "design-p1"
          ? "design_p1"
          : kind === "design-p2"
            ? "design_p2"
            : kind === "dev-report" || kind === "agents-guide"
              ? "development"
              : kind === "test-plan"
                ? "test_design"
                : kind === "test-report"
                  ? "testing"
                  : "development";
  return {
    schemaVersion: 1,
    workflowVersion: 2,
    escalationRefMode: "structured",
    changeFingerprintMode: "slots",
    protocolVersions: Object.fromEntries(ALL_PROTOCOL_IDS.map((id) => [id, protocolVersionOf(id) ?? "1.0"])),
    id: "REQ-00000000-000",
    title: "preflight",
    description: "preflight",
    type: "normal",
    mode,
    proposer: "preflight",
    controlDir: path.join(codeDir, ".preflight-none"),
    codeDir,
    branch: "",
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    revision: 0,
    stage,
    status: "active",
    blockedOn: null,
    scope: { frozen: false, baselineRequirementIds: [] },
    feasibility: { conditions: [], confirmedByReviewer: false },
    artifacts: {},
    questions: [],
    reviews: [],
    defects: [],
    evidence: [],
    changes: [],
    escalations: [],
    config: { commands: {}, autoDetected: false },
    gaAnalysis: { status: "pending", itemIds: [], attempts: 0 },
    autoDrive: {
      enabled: false,
      paused: false,
      continuations: 0,
      noProgressCount: 0,
      lastRevision: 0,
      lastStage: "",
    },
    history: [],
  } as RequirementState;
}

function artifactIssues(
  state: RequirementState | undefined,
  kind: ArtifactKind,
  content: string,
  ctx: PreflightContext,
): PreflightIssue[] {
  const validationState = state ?? syntheticStateFor(kind, ctx);
  const validation = validateArtifact(kind, content, validationState);
  const issues: PreflightIssue[] = [];
  const messageCounts = new Map<string, number>();
  for (const value of validation.issues ?? []) {
    messageCounts.set(value.message, (messageCounts.get(value.message) ?? 0) + 1);
  }
  for (const value of validation.issues ?? []) {
    issues.push(toPreflightIssue(value, { protocol: "artifact.sections" }));
  }
  // Legacy string-only errors/warnings (not migrated to ValidationIssue) stay visible.
  const unmatched = (list: string[], severity: "error" | "warning"): void => {
    for (const message of list) {
      const remaining = messageCounts.get(message) ?? 0;
      if (remaining > 0) {
        messageCounts.set(message, remaining - 1);
        continue;
      }
      issues.push(
        toPreflightIssue(
          {
            code: "ERR-GEN-001",
            severity,
            message,
          },
          { protocol: "artifact.sections", location: `${kind}.md`, received: message },
        ),
      );
      if (severity === "error") messageCounts.set(message, 0);
    }
  };
  unmatched(validation.errors, "error");
  unmatched(validation.warnings, "warning");
  return issues;
}

function smokeIssues(text: string): PreflightIssue[] {
  const analysis = analyzeSmokeLog(text);
  return analysis.issues.map((value) => toPreflightIssue(value, { protocol: "smoke.log" }));
}

function fileListIssues(
  input: NonNullable<PreflightInput["fileList"]>,
  ctx: PreflightContext,
): PreflightIssue[] {
  const cwd = input.cwd ?? ctx.cwd ?? ctx.codeDir ?? ctx.state?.codeDir ?? process.cwd();
  const parsed = parsePathCell(input.cell, {
    directory: input.directory,
    allowGlob: input.allowGlob,
    mode: "enforced",
    cwd,
    location: input.source ?? "fileList",
  });
  return parsed.issues.map((value) => toPreflightIssue(value, { protocol: "design.filelist" }));
}

function commandIssues(commands: Record<string, string>, ctx: PreflightContext): PreflightIssue[] {
  const cwd = ctx.cwd ?? ctx.codeDir ?? ctx.state?.codeDir ?? process.cwd();
  const issues = validateVerificationCommandsIssues(commands, cwd);
  return issues.map((value) =>
    toPreflightIssue(value, {
      protocol: "verify.commands",
      location: value.location?.startsWith("config.commands")
        ? `commands.${Object.keys(commands)[0] ?? "?"}`
        : value.location,
    }),
  );
}

/** Input errors (no subject / unknown protocol / unknown kind) — ERR-PROTO-004/003. */
function inputIssues(input: PreflightInput): PreflightIssue[] {
  const issues: PreflightIssue[] = [];
  const add = (code: "ERR-PROTO-004" | "ERR-PROTO-003", detail: string): void => {
    const value = issue(code, { detail }, "preflight", {
      rule: code === "ERR-PROTO-004" ? "preflight.request" : "protocol.unsupported",
      protocol: "artifact.sections",
      protocolVersion: "1.0",
      expected: code === "ERR-PROTO-004" ? "至少提供 kind+content / smokeLog / fileList / commands 之一" : `可用协议：${ALL_PROTOCOL_IDS.join("、")}`,
      fixExample: 'req_preflight({smokeLog: "SMOKE_HTTP_OK ..."})',
    });
    issues.push(toPreflightIssue(value, { protocol: "artifact.sections", location: "preflight" }));
  };
  if (input.protocol && !getProtocol(input.protocol)) {
    add("ERR-PROTO-004", `未知协议：${input.protocol}；可用协议：${ALL_PROTOCOL_IDS.join("、")}`);
  }
  if (input.kind && !ARTIFACT_KINDS.includes(input.kind)) {
    add("ERR-PROTO-004", `未知交付件类型：${String(input.kind)}；允许：${ARTIFACT_KINDS.join("、")}`);
  }
  if (input.kind && typeof input.content !== "string") {
    add("ERR-PROTO-004", "提供了 kind 但没有 content（交付件预检需要 Markdown 内容）");
  }
  const hasSubject =
    (input.kind !== undefined && typeof input.content === "string") ||
    typeof input.smokeLog === "string" ||
    input.fileList !== undefined ||
    input.commands !== undefined;
  if (!hasSubject) {
    add("ERR-PROTO-004", "没有提供任何预检主体（kind+content、smokeLog、fileList、commands 至少一项）");
  }
  return issues;
}

function dedicatedIssueFromProtoCode(
  code: string,
  detail: string,
  protocol: string,
  rule: string,
  expected: string,
  fixExample: string,
  location = "preflight",
): PreflightIssue {
  const value = issue(code as Parameters<typeof issue>[0], { detail }, location, {
    rule,
    protocol,
    protocolVersion: protocolVersionOf(protocol) ?? "1.0",
    expected,
    received: detail,
    fixExample,
  });
  return toPreflightIssue(value, { protocol, location });
}

function sortIssues(issues: PreflightIssue[]): PreflightIssue[] {
  const lineOf = (location: string): number => {
    const match = /L(\d+)/.exec(location);
    return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
  };
  return issues
    .map((value, index) => ({ value, index }))
    .sort((a, b) => {
      const suppressA = a.value.suppressedBy ? 1 : 0;
      const suppressB = b.value.suppressedBy ? 1 : 0;
      if (suppressA !== suppressB) return suppressA - suppressB;
      const lineDiff = lineOf(a.value.location) - lineOf(b.value.location);
      if (lineDiff !== 0) return lineDiff;
      return a.index - b.index;
    })
    .map((entry) => entry.value);
}

function dedupeIssues(issues: PreflightIssue[]): PreflightIssue[] {
  const seen = new Set<string>();
  const out: PreflightIssue[] = [];
  for (const value of issues) {
    const key = `${value.code}|${value.rule}|${value.location}|${value.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

function finalize(issues: PreflightIssue[], protocolIds: string[]): PreflightReport {
  const ids = [...new Set(protocolIds)];
  const normalized = sortIssues(dedupeIssues(issues));
  const ok = normalized.every((value) => value.severity !== "error");
  const protocols = ids
    .filter((id) => getProtocol(id))
    .map((id) => ({
      id,
      version: protocolVersionOf(id) ?? "1.0",
      digest: protocolDigest(id),
    }));
  return { ok, issues: normalized, protocols, rulesDigest: preflightRulesDigest() };
}

/** Preflight one artifact (same implementation as real submission / dry-run). */
export function preflightArtifact(
  state: RequirementState | undefined,
  kind: ArtifactKind,
  content: string,
  ctx: PreflightContext = {},
): PreflightReport {
  const issues: PreflightIssue[] = [];
  if (!ARTIFACT_KINDS.includes(kind)) {
    issues.push(
      dedicatedIssueFromProtoCode(
        "ERR-PROTO-004",
        `未知交付件类型：${String(kind)}`,
        "artifact.sections",
        "preflight.kind",
        `允许：${ARTIFACT_KINDS.join("、")}`,
        "req_preflight({kind:\"dev-report\", content:\"...\"})",
      ),
    );
    return finalize(issues, ["artifact.sections"]);
  }
  if (typeof content !== "string") {
    issues.push(
      dedicatedIssueFromProtoCode(
        "ERR-PROTO-004",
        "缺少 content",
        "artifact.sections",
        "preflight.content",
        "提供 kind + content（Markdown 全文）",
        'req_preflight({kind:"dev-report", content:"# 开发完成报告\\n..."})',
      ),
    );
    return finalize(issues, ["artifact.sections"]);
  }
  issues.push(...artifactIssues(state, kind, content, ctx));
  const used = ["artifact.sections"];
  if (kind === "design-p2" || kind === "simple-design") used.push("design.filelist");
  return finalize(issues, used);
}

/** Unified preflight over all supported subject types (read-only). */
export function preflight(input: PreflightInput, ctx: PreflightContext = {}): PreflightReport {
  const issues: PreflightIssue[] = [];
  const used: string[] = [];
  issues.push(...inputIssues(input));
  if (input.protocol) used.push(input.protocol);
  if (input.kind && typeof input.content === "string" && ARTIFACT_KINDS.includes(input.kind)) {
    const state = ctx.state ?? undefined;
    const report = preflightArtifact(state, input.kind, input.content, ctx);
    issues.push(...report.issues);
    used.push("artifact.sections");
    if (input.kind === "design-p2" || input.kind === "simple-design") used.push("design.filelist");
  }
  if (typeof input.smokeLog === "string") {
    issues.push(...smokeIssues(input.smokeLog));
    used.push("smoke.log");
  }
  if (input.fileList !== undefined) {
    if (typeof input.fileList.cell !== "string") {
      issues.push(
        dedicatedIssueFromProtoCode(
          "ERR-PROTO-004",
          "fileList.cell 必须是字符串",
          "design.filelist",
          "preflight.fileList",
          "fileList: {cell: \"src/ui/a.css, b.css\"}",
          'req_preflight({fileList:{cell:"src/ui/a.css, b.css"}})',
        ),
      );
    } else {
      issues.push(...fileListIssues(input.fileList, ctx));
      used.push("design.filelist");
    }
  }
  if (input.commands !== undefined) {
    if (!input.commands || typeof input.commands !== "object" || Array.isArray(input.commands)) {
      issues.push(
        dedicatedIssueFromProtoCode(
          "ERR-PROTO-004",
          "commands 必须是 {槽位: 命令字符串} 对象",
          "verify.commands",
          "preflight.commands",
          "commands: {\"unit\":\"node --test\"}",
          'req_preflight({commands:{"unit":"node --test"}})',
        ),
      );
    } else {
      issues.push(...commandIssues(input.commands, ctx));
      used.push("verify.commands");
    }
  }
  if (used.length === 0) used.push("artifact.sections");
  return finalize(issues, used);
}

/** Human-readable report used by dry-run, submit errors, req_preflight and the CLI. */
export function formatPreflightReport(
  report: PreflightReport,
  opts: { compact?: boolean } = {},
): string {
  const errors = report.issues.filter((value) => value.severity === "error");
  const warnings = report.issues.filter((value) => value.severity === "warning");
  const lines: string[] = [];
  if (errors.length === 0) {
    lines.push(`预检通过（共 ${report.issues.length} 项提示/警告）。`);
  } else {
    lines.push(`预检未通过（共 ${errors.length} 项错误${warnings.length ? `、${warnings.length} 项警告` : ""}）：`);
  }
  for (const value of report.issues) {
    const label = value.severity === "warning" ? "[警告] " : "";
    lines.push(
      `${label}[${value.code}] (${value.protocol}@${value.protocolVersion}, ${value.rule}) ${value.location}：${value.message}`,
    );
    if (!opts.compact) {
      if (value.expected) lines.push(`  期望：${value.expected}`);
      if (value.received !== undefined) lines.push(`  收到：${value.received}`);
      if (value.fixExample) lines.push(`  示例：${value.fixExample}`);
      if (value.suppressedBy) lines.push(`  抑制：依赖 ${value.suppressedBy} 未满足，本条为派生问题`);
    }
  }
  lines.push("");
  lines.push(
    `协议：${report.protocols.map((entry) => `${entry.id}@${entry.version}`).join("、") || "(无)"}`,
  );
  lines.push(`rulesDigest：${report.rulesDigest}`);
  return lines.join("\n");
}

export { CORE_PROTOCOL_IDS };
