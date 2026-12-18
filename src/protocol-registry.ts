/**
 * Protocol registry author views and query helpers (TODO 88).
 *
 * The single hand-written source is `spec/protocols/*.json`; `src/generated/protocols.ts` and
 * `docs/PROTOCOLS.md` are generated from it. Validators read their rule constants through
 * `protocolRules(id)` and authors read the same registry through `req_protocol`, the brief/template
 * appendix rendered here, and `docs/PROTOCOLS.md`.
 */
import { createHash } from "node:crypto";
import { PROTOCOL_IDS, PROTOCOLS } from "./generated/protocols.js";
export { PROTOCOL_IDS, PROTOCOLS } from "./generated/protocols.js";
import type { Role } from "./types.js";
import { isLegacyRequirement, legacyWorkflowWarning } from "./workflow-version.js";
import type { RequirementState } from "./types.js";

export type ProtocolId = (typeof PROTOCOL_IDS)[number];

export interface ProtocolExample {
  id: string;
  title?: string;
  text: string;
  expectCode?: string;
  expectRule?: string;
  explanation?: string;
  slot?: string;
  directory?: string;
  expectContext?: string;
}

export interface ProtocolGrammar {
  rules: Record<string, unknown>;
  lines: string[];
  fieldOrder?: "none" | "fixed";
  lexical?: string[];
}

export interface ProtocolDefinition {
  id: ProtocolId;
  version: string;
  status: "active" | "deprecated";
  deprecatedBy?: string;
  reference?: boolean;
  appliesTo: string[];
  owner: string;
  summary: string;
  grammar: ProtocolGrammar;
  examples: { valid: ProtocolExample[]; invalid: ProtocolExample[] };
  errorCodes: string[];
  sourceValidator: { module: string; symbols: string[]; resolver?: string; probe?: string };
}

const REGISTRY = PROTOCOLS as unknown as Record<string, ProtocolDefinition>;

export const ALL_PROTOCOL_IDS: ProtocolId[] = [...PROTOCOL_IDS] as ProtocolId[];

/** Protocols that carry real grammar/examples (reference-only registrations are excluded). */
export const CORE_PROTOCOL_IDS: ProtocolId[] = ALL_PROTOCOL_IDS.filter(
  (id) => !REGISTRY[id]?.reference,
);

/** Role → protocols the author must satisfy before submitting (TODO 88). */
export const ROLE_PROTOCOLS: Record<Role, ProtocolId[]> = {
  "req-lead": ["artifact.sections", "design.filelist", "verify.commands", "smoke.log"],
  "req-clarifier": ["artifact.sections", "design.filelist"],
  "req-quality-reviewer": ["artifact.sections", "design.filelist"],
  "req-designer-p1": ["artifact.sections", "design.filelist"],
  "req-reviewer-p1": ["artifact.sections", "design.filelist"],
  "req-designer-p2": ["artifact.sections", "design.filelist"],
  "req-reviewer-p2": ["artifact.sections", "design.filelist"],
  "req-developer": ["artifact.sections", "verify.commands", "smoke.log"],
  "req-code-reviewer": ["artifact.sections", "verify.commands", "smoke.log"],
  "req-tester": ["artifact.sections", "verify.commands", "smoke.log"],
  "req-improvement-analyst": ["artifact.sections"],
};

export function isProtocolId(id: string): id is ProtocolId {
  return Object.prototype.hasOwnProperty.call(REGISTRY, id);
}

export function getProtocol(id: string): ProtocolDefinition | undefined {
  return isProtocolId(id) ? REGISTRY[id] : undefined;
}

export function protocolVersionOf(id: string): string | undefined {
  return getProtocol(id)?.version;
}

export function protocolRules<T = Record<string, unknown>>(id: string): T {
  const protocol = getProtocol(id);
  if (!protocol) {
    throw new Error(`[ERR-PROTO-001] 缺失协议：${id}。可用协议：${ALL_PROTOCOL_IDS.join("、")}。`);
  }
  return protocol.grammar.rules as T;
}

export function protocolDigest(id: string): string {
  const protocol = getProtocol(id);
  if (!protocol) return "";
  return createHash("sha256").update(JSON.stringify(protocol)).digest("hex");
}

/** Current active protocols id→version, recorded by new requirements at creation. */
export function activeProtocolVersions(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of ALL_PROTOCOL_IDS) out[id] = REGISTRY[id].version;
  return out;
}

export function protocolsForRole(role: string): ProtocolId[] {
  return [...(ROLE_PROTOCOLS[role as Role] ?? ["artifact.sections"])];
}

/** One author-facing quick reference. Missing id is rendered fail-closed (ERR-PROTO-001). */
export function renderProtocolQuickRef(
  id: string,
  options: { verbose?: boolean; includeExamples?: boolean; includeInvalid?: boolean } = {},
): string {
  const protocol = getProtocol(id);
  if (!protocol) {
    return `- [ERR-PROTO-001] 缺失协议：${id}。可用协议：${ALL_PROTOCOL_IDS.join("、")}。`;
  }
  const includeExamples = options.includeExamples !== false;
  const includeInvalid = options.includeInvalid !== false;
  const lines: string[] = [];
  lines.push(`### ${protocol.id}@${protocol.version}（${protocol.status === "deprecated" ? `已废弃${protocol.deprecatedBy ? `，改用 ${protocol.deprecatedBy}` : ""}` : "active"}）`);
  lines.push(`- 适用：${protocol.appliesTo.join("；")}`);
  lines.push(`- 摘要：${protocol.summary}`);
  for (const line of protocol.grammar.lines) lines.push(`- ${line}`);
  for (const line of protocol.grammar.lexical ?? []) lines.push(`- ${line}`);
  lines.push(`- 校验器：${protocol.sourceValidator.module}（${protocol.sourceValidator.symbols.join("、")}）`);
  lines.push(`- 错误码：${protocol.errorCodes.join("、")}`);
  if (includeExamples && protocol.examples.valid.length > 0) {
    lines.push(`- 逐字 valid 示例（可直接复制）：`);
    for (const example of protocol.examples.valid) {
      lines.push("```text", example.text, "```");
      if (example.explanation) lines.push(`  ${example.explanation}`);
    }
  }
  if (includeInvalid && protocol.examples.invalid.length > 0) {
    lines.push(`- 逐字 invalid 示例（会被拒绝）与期望错误码/规则：`);
    for (const example of protocol.examples.invalid) {
      lines.push(`  - ${example.id}：${example.expectCode} / ${example.expectRule}；${example.explanation ?? ""}`);
    }
  }
  if (options.verbose) {
    lines.push(`- grammar.rules：\`${JSON.stringify(protocol.grammar.rules)}\``);
  }
  lines.push(`- 完整文法/更多示例：\`req_protocol(id="${protocol.id}")\`；提交前可用 \`req_preflight\` 一次列出全部问题。`);
  return lines.join("\n");
}

/** Brief/template appendix for a list of protocol ids. Never silently omits a missing id. */
export function renderProtocolAppendix(ids: string[]): string {
  const unique = [...new Set(ids)];
  const lines = [
    "## 机器校验协议（作者速查）",
    "",
    "> 以下内容由 `spec/protocols/*.json` 单一来源渲染；提交前可调用 `req_preflight` 一次列出全部文法/结构问题。",
    "",
  ];
  for (const id of unique) {
    const protocol = getProtocol(id);
    if (!protocol) {
      lines.push(renderProtocolQuickRef(id, { includeExamples: false, includeInvalid: false }), "");
      continue;
    }
    lines.push(
      `- 需要满足：\`${protocol.id}@${protocol.version}\`（${protocol.status}）。完整文法/更多示例调用 \`req_protocol(id="${protocol.id}")\`。`,
    );
  }
  lines.push("");
  for (const id of unique) {
    const protocol = getProtocol(id);
    if (!protocol) continue;
    lines.push(renderProtocolQuickRef(id), "");
  }
  return lines.join("\n").trimEnd();
}

export interface ProtocolStateNotice {
  legacy: boolean;
  warnings: string[];
}

/**
 * Protocol version status for a state:
 * - legacy requirements keep legacy parsing and get an explicit warning;
 * - new requirements record protocolVersions at creation; a missing record or a major/minor upgrade
 *   is surfaced (fail-closed hint) rather than silently ignored.
 */
export function protocolStateNotices(
  state: Pick<RequirementState, "workflowVersion" | "protocolVersions"> | undefined,
): ProtocolStateNotice {
  const warnings: string[] = [];
  const legacy = isLegacyRequirement(state);
  if (legacy) {
    const warning = legacyWorkflowWarning(state);
    if (warning) warnings.push(warning);
  }
  const recorded = state?.protocolVersions;
  if (!legacy) {
    if (!recorded || Object.keys(recorded).length === 0) {
      warnings.push(
        "[ERR-PROTO-001] 需求缺少 protocolVersions 记录：按当前注册表协议校验；如需追溯旧协议版本请重新创建需求或显式迁移。",
      );
    } else {
      for (const id of ALL_PROTOCOL_IDS) {
        const current = REGISTRY[id].version;
        const old = recorded[id];
        if (!old) {
          warnings.push(`[ERR-PROTO-003] 新协议已加入但该需求未记录：${id}@${current}；新提交按当前协议校验。`);
        } else if (old !== current) {
          const [oldMajor] = old.split(".");
          const [newMajor] = current.split(".");
          warnings.push(
            oldMajor !== newMajor
              ? `[ERR-PROTO-003] 协议 ${id} 已升级 major：${old} → ${current}；新提交按新版本校验，请调用 req_protocol(id="${id}") 查看示例差异。`
              : `协议 ${id} 已升级 minor：${old} → ${current}；新提交按当前版本校验（向后兼容放宽）。`,
          );
        }
      }
    }
  }
  return { legacy, warnings };
}

/** Protocol directory status for req_doctor. */
export function protocolDirectoryStatus(): string[] {
  const lines: string[] = [];
  lines.push(`- 协议注册表：${ALL_PROTOCOL_IDS.length} 个（核心 ${CORE_PROTOCOL_IDS.length}）`);
  for (const id of ALL_PROTOCOL_IDS) {
    const protocol = REGISTRY[id];
    lines.push(
      `  - ${protocol.id}@${protocol.version} ${protocol.status}${protocol.reference ? "（引用登记）" : ""}：${protocol.errorCodes.length} 错误码 / ${protocol.examples.valid.length} valid / ${protocol.examples.invalid.length} invalid`,
    );
  }
  return lines;
}

/** One-line protocol header used in artifact submit/dry-run feedback. */
export function protocolSummaryLine(ids: string[]): string {
  return [...new Set(ids)]
    .map((id) => {
      const protocol = getProtocol(id);
      return protocol ? `${protocol.id}@${protocol.version}` : `${id}@缺失`;
    })
    .join("、");
}
