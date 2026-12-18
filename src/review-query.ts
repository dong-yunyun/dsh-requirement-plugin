/**
 * TODO 24 / OPT-06: reviewer-only, scope-restricted read-only query.
 *
 * Reviewers only get material through `req_review_input`; this module adds a tightly scoped
 * line/search query over files already listed in the current stage's material. Every call
 * (success or denial) is audited with redaction + length caps. No shell, no writes outside the
 * audit record, no whole-repository access.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { ArtifactKind, RequirementState, Role, Stage } from "./types.js";
import { ARTIFACT_FILE, STAGE_META } from "./constants.js";
import { loadState, withState, resolveRequirementId, requirementFile } from "./store.js";
import { reviewScopeForState } from "./review-scope.js";
import { PathError, resolveInside } from "./paths.js";
import { redactSecrets } from "./redact.js";
import { assertRole } from "./service/common.js";
import { nowIso, truncate } from "./util.js";

export interface ReviewQueryInput {
  requirementId?: string;
  path: string;
  startLine?: number;
  endLine?: number;
  search?: string;
  maxMatches?: number;
}

export interface ReviewQueryAudit {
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
}

const MAX_QUERY_LINES = 400;
const MAX_QUERY_BYTES = 1024 * 1024;
const MAX_OUTPUT_CHARS = 24 * 1024;
const AUDIT_LIMIT = 200;

export function sanitizeQueryAudit(audit: ReviewQueryAudit): ReviewQueryAudit {
  const clip = (value: string, max: number): string => redactSecrets(value).slice(0, max);
  const sanitized: ReviewQueryAudit = {
    ...audit,
    path: clip(audit.path ?? "", 256),
    pathLength: (audit.path ?? "").length,
    resultLines: audit.resultLines,
    denied: audit.denied,
  };
  if (audit.search !== undefined) {
    sanitized.search = clip(audit.search, 128);
    sanitized.searchLength = audit.search.length;
  }
  if (audit.reason !== undefined) {
    sanitized.reason = clip(audit.reason, 256);
  }
  return sanitized;
}

function normalized(file: string): string {
  return file.replace(/\\/g, "/").replace(/^\.\//, "");
}

function designArtifactKinds(state: RequirementState): ArtifactKind[] {
  const simple = (state.mode ?? "standard") === "simple";
  return simple ? ["simple-design"] : ["clarification", "feasibility", "design-p1", "design-p2"];
}

/**
 * Files the current stage's reviewer may query. Fail-closed: unknown stages / ga_analysis return
 * an empty list (nothing is readable). Paths are repository-relative (design artifacts use their
 * `.requirements/<id>/<file>` virtual path prefix internally).
 */
export function reviewQueryAllowedFiles(
  state: RequirementState,
  stage: Stage,
  _reviewer: Role,
): string[] {
  const allowed = new Set<string>();
  const addArtifact = (kind: ArtifactKind) => allowed.add(normalized(ARTIFACT_FILE[kind]));
  if (stage === "code_review") {
    try {
      for (const file of reviewScopeForState(state, "code_review").included) {
        allowed.add(normalized(file));
      }
    } catch {
      // Fail-closed: an unparseable design file list yields no repo files.
    }
    addArtifact("dev-report");
    for (const kind of designArtifactKinds(state)) addArtifact(kind);
  } else if (stage === "test_code_review") {
    try {
      for (const file of reviewScopeForState(state, "test_code_review").included) {
        allowed.add(normalized(file));
      }
      for (const file of reviewScopeForState(state, "code_review").included) {
        allowed.add(normalized(file));
      }
    } catch {
      // Fail-closed.
    }
    addArtifact("test-plan");
    for (const kind of designArtifactKinds(state)) addArtifact(kind);
  } else if (
    ["clarification_review", "simple_review", "design_p1_review", "design_p2_review"].includes(stage)
  ) {
    for (const kind of designArtifactKinds(state)) addArtifact(kind);
    if (stage === "clarification_review") addArtifact("feasibility");
    addArtifact("clarification");
  } else {
    return [];
  }
  allowed.add("requirement.md");
  allowed.add("qa.md");
  if (stage === "code_review") allowed.add("AGENTS.md");
  return [...allowed].sort();
}

interface ResolvedQueryTarget {
  absolute?: string;
  display?: string;
}

function resolveTarget(
  state: RequirementState,
  stage: Stage,
  inputPath: string,
): ResolvedQueryTarget {
  const wanted = normalized(inputPath.trim());
  if (!wanted || wanted.includes("\0") || wanted.startsWith("/") || /^[A-Za-z]:/.test(wanted) || wanted.startsWith("..")) {
    return {};
  }
  const artifactFileMatch = Object.values(ARTIFACT_FILE).find((file) => file === wanted);
  if (artifactFileMatch) {
    const reqDir = path.dirname(requirementFile(state.controlDir, state.id, "requirement.md"));
    try {
      const resolved = resolveInside(reqDir, artifactFileMatch);
      return { absolute: resolved.absolute, display: `req:${artifactFileMatch}` };
    } catch {
      return {};
    }
  }
  try {
    const resolved = resolveInside(state.codeDir, wanted);
    return { absolute: resolved.absolute, display: wanted };
  } catch {
    return {};
  }
}

function normalizeTargetKey(state: RequirementState, stage: Stage, displayPath: string): string {
  const wanted = normalized(displayPath);
  if (wanted.startsWith("req:")) return wanted.slice(4);
  if (!state.codeDir) return wanted;
  return wanted;
}

/**
 * Query one allowed file by line range or case-insensitive substring search. Every call is audited
 * (success and denial) in events and `state.reviewQueries` (last 200).
 */
export async function reviewQuery(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: ReviewQueryInput,
): Promise<string> {
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  const state = loadState(controlDir, id);
  const stage = state.stage;
  const reviewer = context.agent as Role;
  const reviewers = stage === "ga_analysis" ? [] : (STAGE_META[stage]?.reviewers ?? []);
  const roleError = reviewers.includes(reviewer)
    ? undefined
    : `当前 Agent 是 ${context.agent}，阶段 ${stage} 的评审材料查询只允许评审人：${reviewers.join("、") || "（无）"}。`;

  const rawPath = String(input.path ?? "");
  const rawSearch = input.search === undefined ? undefined : String(input.search);
  const baseAudit: ReviewQueryAudit = {
    at: nowIso(),
    stage,
    reviewer,
    path: rawPath,
    resultLines: 0,
    denied: false,
    ...(input.startLine !== undefined ? { startLine: Math.trunc(input.startLine) } : {}),
    ...(input.endLine !== undefined ? { endLine: Math.trunc(input.endLine) } : {}),
    ...(rawSearch !== undefined ? { search: rawSearch } : {}),
  };

  const record = async (audit: ReviewQueryAudit): Promise<void> => {
    const sanitized = sanitizeQueryAudit(audit);
    await withState(
      controlDir,
      id,
      {
        actor: context.agent,
        action: audit.denied ? "review.query.denied" : "review.query",
        detail: { ...sanitized },
      },
      (current) => {
        const list = current.reviewQueries ?? [];
        list.push(sanitized);
        current.reviewQueries = list.slice(-AUDIT_LIMIT);
      },
    );
  };

  if (roleError) {
    await record({ ...baseAudit, denied: true, reason: roleError });
    throw new Error(roleError);
  }

  const allowed = reviewQueryAllowedFiles(state, stage, reviewer);
  const resolved = resolveTarget(state, stage, rawPath);
  const allowedKey = resolved.display ? normalizeTargetKey(state, stage, resolved.display) : "";
  // A repo path is checked against the allowed repository-relative paths; design artifacts are
  // matched by their `.requirements/<id>/<file>` representation or their plain file name.
  const repoRelative = resolved.absolute
    ? path.relative(state.codeDir, resolved.absolute).replace(/\\/g, "/")
    : "";
  const artifactRelative = resolved.display?.startsWith("req:") ? resolved.display.slice(4) : "";
  const permitted =
    Boolean(resolved.absolute) &&
    (allowed.includes(normalized(repoRelative)) ||
      allowed.includes(artifactRelative) ||
      allowed.includes(normalized(allowedKey)));
  if (!permitted) {
    const reason = `[ERR-SEC-003] 查询路径不在当前阶段材料允许集合内：${rawPath}`;
    await record({ ...baseAudit, denied: true, reason });
    throw new Error(reason);
  }
  const absolute = resolved.absolute as string;
  if (!existsSync(absolute)) {
    const reason = `查询文件不存在：${rawPath}`;
    await record({ ...baseAudit, denied: true, reason });
    throw new Error(reason);
  }
  let stat;
  try {
    stat = statSync(absolute);
  } catch {
    const reason = `查询文件不可读：${rawPath}`;
    await record({ ...baseAudit, denied: true, reason });
    throw new Error(reason);
  }
  if (!stat.isFile()) {
    const reason = `查询目标是目录，不能读取：${rawPath}`;
    await record({ ...baseAudit, denied: true, reason });
    throw new Error(reason);
  }
  let text = readFileSync(absolute, "utf8");
  let truncated = false;
  if (Buffer.byteLength(text, "utf8") > MAX_QUERY_BYTES) {
    text = text.slice(0, MAX_QUERY_BYTES);
    truncated = true;
  }
  const lines = text.replace(/\r\n/g, "\n").split("\n");

  const out: string[] = [
    `# 受限查询结果（${resolved.display}）`,
    `- 允许范围：当前阶段材料清单（${stage}）；只读；已留痕。`,
  ];
  let resultLines = 0;
  if (rawSearch !== undefined && rawSearch.length > 0) {
    const maxMatches = Math.min(50, Math.max(1, Math.trunc(input.maxMatches ?? 20)));
    const needle = rawSearch.toLowerCase();
    const matches: string[] = [];
    for (let index = 0; index < lines.length; index += 1) {
      if (!lines[index].toLowerCase().includes(needle)) continue;
      matches.push(`${index + 1}: ${lines[index]}`);
      if (matches.length >= maxMatches) break;
    }
    resultLines = matches.length;
    out.push(`## 搜索「${redactSecrets(rawSearch)}」匹配 ${matches.length} 条（最多 ${maxMatches} 条）`, "");
    out.push(...(matches.length > 0 ? matches : ["（无匹配）"]));
  } else {
    const start = Math.max(1, Math.trunc(input.startLine ?? 1));
    const requestedEnd = Math.trunc(input.endLine ?? start + 199);
    const end = Math.min(lines.length, requestedEnd, start + MAX_QUERY_LINES - 1);
    const slice = end >= start ? lines.slice(start - 1, end) : [];
    resultLines = slice.length;
    out.push(`## 行 ${start}–${Math.min(end, lines.length)}（文件共 ${lines.length} 行，单次最多 ${MAX_QUERY_LINES} 行）`, "");
    slice.forEach((line, offset) => out.push(`${start + offset}: ${line}`));
  }
  if (truncated) out.push("", "（文件超过 1MB，已截断）");
  const output = truncate(out.join("\n"), MAX_OUTPUT_CHARS);
  await record({ ...baseAudit, resultLines, denied: false });
  return output;
}
