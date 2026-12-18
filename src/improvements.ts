import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type {
  ImprovementIndex,
  ImprovementItem,
  ImprovementStatus,
  ImprovementSubmission,
  RequirementState,
  Severity,
} from "./types.js";
import {
  atomicWriteJson,
  atomicWrite,
  ensureDir,
  findSection,
  monthStamp,
  normalizePattern,
  nowIso,
  pluginRoot,
  readJson,
  readText,
  sha256,
  tableRows,
  truncate,
} from "./util.js";
import { readArtifact } from "./store.js";

export interface ImprovementFailure {
  index: number;
  genericTitle: string;
  errors: string[];
}

/**
 * Stage ids an improvement item may point at.
 *
 * The list covers every real workflow stage (including the merged simple-mode stages) plus the
 * legacy buckets earlier items were filed under, so the analyst is never rejected for naming a
 * stage the plugin actually uses.
 */
const STAGE_VALUES = [
  "clarifying",
  "clarification_review",
  "clarification",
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
  "test_execution",
  "ga_analysis",
  "process",
  "tooling",
];

const STAGES = new Set(STAGE_VALUES);

const CATEGORIES = new Set([
  "requirement_ambiguity",
  "scope",
  "feasibility",
  "nfr",
  "reliability",
  "traceability",
  "testability",
  "security",
  "implementation_deviation",
  "test_coverage",
  "review_quality",
  "defect_root_cause",
  "process_friction",
  "tooling",
  "template",
  "other",
]);

const TARGETS = new Set([
  "agent_prompt",
  "rubric",
  "template",
  "validator",
  "gate",
  "tool",
  "command",
  "docs",
  "process",
  "template+rubric",
  "agent_prompt+rubric",
  "template+validator",
  "gate+tool",
]);

const FORBIDDEN_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: "需求/评审/缺陷/用例 ID",
    regex: /\b(?:REQ|FP|TP|MOD|WB|DTC|TC|BUG|CR|Q|F)-\d{3,}\b/i,
  },
  { label: "文件路径", regex: /(^|\s)(?:\/|\.{1,2}\/|[A-Za-z]:\\)/ },
  { label: "代码围栏", regex: /```/ },
  { label: "URL", regex: /https?:\/\//i },
  { label: "邮箱", regex: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i },
  { label: "IP 地址", regex: /\b\d{1,3}(?:\.\d{1,3}){3}\b/ },
];

export function improvementsDir(): string {
  if (process.env.REQ_IMPROVEMENTS_DIR) {
    return path.resolve(process.env.REQ_IMPROVEMENTS_DIR);
  }
  return path.join(pluginRoot(), "improvements");
}

function fallbackDir(controlDir: string): string {
  return path.join(controlDir, ".requirements", "improvements-pending");
}

function resolveDir(controlDir: string): { dir: string; fallback: boolean } {
  const preferred = improvementsDir();
  try {
    ensureDir(preferred);
    return { dir: preferred, fallback: false };
  } catch {
    const dir = fallbackDir(controlDir);
    ensureDir(dir);
    return { dir, fallback: true };
  }
}

export function indexPath(dir = improvementsDir()): string {
  return path.join(dir, "index.json");
}

export function markdownPath(dir = improvementsDir()): string {
  return path.join(dir, "IMPROVEMENTS.md");
}

export function eventsPath(dir = improvementsDir()): string {
  return path.join(dir, "events.jsonl");
}

export function loadIndex(dir = improvementsDir()): ImprovementIndex {
  const file = indexPath(dir);
  if (!existsSync(file)) {
    return { schemaVersion: 1, updatedAt: nowIso(), items: [] };
  }
  return readJson<ImprovementIndex>(file, {
    schemaVersion: 1,
    updatedAt: nowIso(),
    items: [],
  });
}

function saveIndex(index: ImprovementIndex, dir: string): void {
  index.updatedAt = nowIso();
  atomicWriteJson(indexPath(dir), index);
  atomicWrite(markdownPath(dir), renderMarkdown(index));
}

function appendEvent(
  dir: string,
  event: Record<string, unknown>,
): void {
  ensureDir(dir);
  appendFileSync(eventsPath(dir), `${JSON.stringify(event)}\n`, "utf8");
}

function priorityRank(priority: "P0" | "P1" | "P2"): number {
  return priority === "P0" ? 3 : priority === "P1" ? 2 : 1;
}

function maxPriority(
  a: "P0" | "P1" | "P2",
  b: "P0" | "P1" | "P2",
): "P0" | "P1" | "P2" {
  return priorityRank(a) >= priorityRank(b) ? a : b;
}

function computePriority(item: {
  maxSeverity: Severity;
  occurrences: number;
  sourceCount: number;
  proposed?: "P0" | "P1" | "P2";
}): "P0" | "P1" | "P2" {
  let priority: "P0" | "P1" | "P2" = "P2";
  if (item.maxSeverity === "blocker" || item.occurrences >= 3 || item.sourceCount >= 3) {
    priority = "P0";
  } else if (item.maxSeverity === "major" || item.occurrences >= 2 || item.sourceCount >= 2) {
    priority = "P1";
  }
  if (item.proposed) priority = maxPriority(priority, item.proposed);
  return priority;
}

function severityRank(value: Severity): number {
  return value === "blocker" ? 3 : value === "major" ? 2 : 1;
}

function maxSeverity(a: Severity, b: Severity): Severity {
  return severityRank(a) >= severityRank(b) ? a : b;
}

function extractTableColumn(
  markdown: string | undefined,
  section: string[],
  column: string,
): string[] {
  if (!markdown) return [];
  return tableRows(markdown, section)
    .map((row) => {
      const key = Object.keys(row).find(
        (header) => header.replace(/[\s*_`]/g, "").includes(column.replace(/[\s*_`]/g, "")),
      );
      return key ? row[key].trim() : "";
    })
    .filter((value) => value && value !== "无" && value.length >= 2);
}

/**
 * File paths named in the merged design's design-notes section (§5.3), e.g. `src/subtract.js`.
 *
 * Simple mode writes module/file notes as a bullet list rather than a table, so paths are picked
 * from backticked tokens and from bare `src/…`-shaped words. Only path-shaped tokens qualify, so
 * prose and code snippets such as `func(a, b)` are not turned into sensitive words.
 */
function extractSimpleDesignPaths(markdown: string | undefined): string[] {
  if (!markdown) return [];
  const section = findSection(markdown, ["设计要点"]);
  if (!section) return [];
  const filePath = /^(?:[A-Za-z]:)?[\\/]?(?:[\w@.$-]+[\\/])+[\w@.$-]*\.[A-Za-z0-9]+$/;
  const directoryPath = /^(?:[\w@.$-]+[\\/])+(?:\*\*?)?$/;
  const paths = new Set<string>();
  for (const match of section.body.matchAll(/`([^`\n]{2,160})`/g)) {
    const token = match[1].trim();
    if (filePath.test(token) || directoryPath.test(token)) paths.add(token);
  }
  // The notes are prose, so a path may also be written without backticks.
  for (const match of section.body.matchAll(
    /(?:^|[\s（(、,:：])((?:[A-Za-z]:)?(?:\.{0,2}[\\/])?(?:src|tests?|lib|app|docs|scripts)[\\/][\w@.$\\/-]*\.[A-Za-z0-9]+)/g,
  )) {
    paths.add(match[1].trim());
  }
  return [...paths];
}

/**
 * Sensitive, project-specific words that must never appear in a generic improvement item.
 *
 * Standard mode harvests feature names from `design-p1` and file paths from `design-p2`. Simple
 * mode has neither: the merged `simple-design` carries the FP names (§5.1) and the file paths
 * (§5.3), so those are added there. Existence (not the mode flag) decides, which keeps the
 * standard-mode token set unchanged.
 */
export function sensitiveTokens(state: RequirementState): string[] {
  const tokens = new Set<string>();
  const add = (value?: string) => {
    const trimmed = (value ?? "").trim();
    if (trimmed.length >= 2) tokens.add(trimmed);
  };
  add(state.id);
  add(state.title);
  add(path.basename(state.codeDir));
  if (state.proposer && state.proposer !== "user") add(state.proposer);
  const p1 = readArtifact(state.controlDir, state.id, "design-p1");
  for (const name of extractTableColumn(p1, ["功能点分解"], "名称")) add(name);
  const p2 = readArtifact(state.controlDir, state.id, "design-p2");
  for (const file of extractTableColumn(p2, ["模块与文件清单"], "路径")) add(file);
  const simpleDesign = readArtifact(state.controlDir, state.id, "simple-design");
  for (const name of extractTableColumn(simpleDesign, ["设计要点"], "名称")) add(name);
  for (const file of extractSimpleDesignPaths(simpleDesign)) add(file);
  const clarification = readArtifact(state.controlDir, state.id, "clarification");
  if (clarification) {
    for (const req of [...clarification.matchAll(/\bREQ-\d{3}\b/g)]) add(req[0]);
  }
  return [...tokens].sort((a, b) => b.length - a.length);
}

export function validateGenericItem(
  item: ImprovementSubmission,
  tokens: string[],
): string[] {
  const errors: string[] = [];
  const required: Array<keyof ImprovementSubmission> = [
    "genericTitle",
    "stage",
    "category",
    "genericPattern",
    "rootCause",
    "recommendation",
    "target",
  ];
  for (const key of required) {
    const value = item[key];
    if (typeof value !== "string" || !value.trim()) {
      errors.push(`缺少字段：${key}`);
    }
  }
  if (!STAGES.has(item.stage)) {
    errors.push(`非法 stage：${item.stage}；允许的值：${STAGE_VALUES.join("、")}`);
  }
  if (!CATEGORIES.has(item.category)) errors.push(`非法 category：${item.category}`);
  if (!TARGETS.has(item.target)) errors.push(`非法 target：${item.target}`);

  const text = [
    item.genericTitle,
    item.genericPattern,
    item.rootCause,
    item.recommendation,
  ]
    .filter(Boolean)
    .join("\n");

  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.regex.test(text)) {
      errors.push(`通用总结中不允许出现${pattern.label}`);
    }
  }
  for (const token of tokens) {
    if (token && text.toLowerCase().includes(token.toLowerCase())) {
      errors.push(`通用总结中命中了项目敏感词：“${token}”`);
    }
  }
  if (item.genericPattern && item.genericPattern.trim().length < 12) {
    errors.push("genericPattern 太短，不能说明一个通用模式");
  }
  return errors;
}

/**
 * Validate an explicit `mergeInto` reference against the current index.
 *
 * Kept in the first validation pass so an unknown target rejects the whole batch before any item
 * (or event) is written — submissions stay all-or-nothing.
 */
function mergeIntoErrors(
  item: ImprovementSubmission,
  index: ImprovementIndex,
): string[] {
  if (item.mergeInto === undefined) return [];
  const target = typeof item.mergeInto === "string" ? item.mergeInto.trim() : String(item.mergeInto);
  if (!/^IMP-\d{4}$/.test(target)) {
    return [`非法 mergeInto：${target}（应为形如 IMP-0001 的改进项 ID）`];
  }
  if (!index.items.some((entry) => entry.id === target)) {
    return [`mergeInto 指向不存在的改进项：${target}`];
  }
  return [];
}

/** Add one occurrence to an existing item (exact-match dedup and explicit `mergeInto` share this). */
function mergeOccurrence(
  existing: ImprovementItem,
  submission: ImprovementSubmission,
  occurrences: number,
  severity: Severity,
  month: string,
  dir: string,
  sourceId: string,
): ImprovementItem {
  existing.occurrences += occurrences;
  // `sourceCount` counts distinct source requirements: merging the same requirement twice (or
  // several times in one batch) must not inflate it. Legacy items have no `sourceIds`; the first
  // merge records the id and keeps counting as before, later merges from that same id do not.
  const knownIds = existing.sourceIds ?? [];
  if (!knownIds.includes(sourceId)) {
    existing.sourceIds = [...knownIds, sourceId];
    existing.sourceCount =
      knownIds.length === 0
        ? existing.sourceCount + 1
        : Math.max(existing.sourceCount, existing.sourceIds.length);
  }
  existing.lastSeen = month;
  existing.maxSeverity = maxSeverity(existing.maxSeverity, severity);
  existing.priority = computePriority({
    maxSeverity: existing.maxSeverity,
    occurrences: existing.occurrences,
    sourceCount: existing.sourceCount,
    proposed: existing.priority,
  });
  if (existing.status === "done") {
    existing.status = "proposed";
    existing.regressionOf = existing.id;
  }
  existing.notes = [existing.notes, `再次出现：${nowIso()}`].filter(Boolean).join("\n");
  appendEvent(dir, {
    at: nowIso(),
    action: "merged",
    itemId: existing.id,
    occurrences: existing.occurrences,
    sourceCount: existing.sourceCount,
  });
  return existing;
}

function nextImprovementId(index: ImprovementIndex): string {
  const values = index.items
    .map((item) => Number(item.id.replace(/^IMP-/, "")))
    .filter((value) => Number.isFinite(value));
  const next = (values.length ? Math.max(...values) : 0) + 1;
  return `IMP-${String(next).padStart(4, "0")}`;
}

export function submitImprovements(
  state: RequirementState,
  submissions: ImprovementSubmission[],
): {
  accepted: ImprovementItem[];
  failures: ImprovementFailure[];
  dir: string;
  fallback: boolean;
} {
  const { dir, fallback } = resolveDir(state.controlDir);
  const index = loadIndex(dir);
  const tokens = sensitiveTokens(state);
  const accepted: ImprovementItem[] = [];
  const failures: ImprovementFailure[] = [];
  const month = monthStamp();

  if (submissions.length > 10) {
    throw new Error("每次 GA 最多新增 10 条改进项。请先合并或删减。");
  }

  const invalid: ImprovementFailure[] = [];
  submissions.forEach((submission, position) => {
    const errors = [
      ...validateGenericItem(submission, tokens),
      ...mergeIntoErrors(submission, index),
    ];
    if (errors.length > 0) {
      invalid.push({
        index: position,
        genericTitle: submission.genericTitle ?? "",
        errors,
      });
    }
  });
  if (invalid.length > 0) {
    return { accepted: [], failures: invalid, dir, fallback };
  }

  submissions.forEach((submission, position) => {
    // Validation already completed all-or-nothing in the pass above; this pass only mutates.
    const occurrences = Math.max(1, submission.occurrences ?? 1);
    const severity = submission.maxSeverity ?? "major";

    // An explicit mergeInto wins over the exact-match lookup: the analyst identified the existing
    // pattern even though its wording differs. No similarity heuristic is involved.
    if (submission.mergeInto) {
      const targetId = submission.mergeInto.trim();
      const target = index.items.find((item) => item.id === targetId);
      if (!target) return; // unreachable: the validation pass rejected unknown mergeInto targets
      accepted.push(mergeOccurrence(target, submission, occurrences, severity, month, dir, state.id));
      return;
    }

    const normalized = normalizePattern(submission.genericPattern);
    const existing = index.items.find(
      (item) =>
        item.stage === submission.stage &&
        item.category === submission.category &&
        item.target === submission.target &&
        normalizePattern(item.genericPattern) === normalized,
    );

    if (existing) {
      accepted.push(mergeOccurrence(existing, submission, occurrences, severity, month, dir, state.id));
      return;
    }

    const item: ImprovementItem = {
      id: nextImprovementId(index),
      genericTitle: submission.genericTitle.trim(),
      stage: submission.stage,
      category: submission.category,
      genericPattern: submission.genericPattern.trim(),
      rootCause: submission.rootCause.trim(),
      recommendation: submission.recommendation.trim(),
      target: submission.target,
      priority: computePriority({
        maxSeverity: severity,
        occurrences,
        sourceCount: 1,
        proposed: submission.priority,
      }),
      maxSeverity: severity,
      occurrences,
      sourceCount: 1,
      sourceIds: [state.id],
      firstSeen: month,
      lastSeen: month,
      status: "proposed",
      regressionOf: null,
    };
    index.items.push(item);
    accepted.push(item);
    appendEvent(dir, {
      at: nowIso(),
      action: "created",
      itemId: item.id,
      occurrences: item.occurrences,
      sourceCount: item.sourceCount,
    });
  });

  saveIndex(index, dir);
  return { accepted, failures, dir, fallback };
}

export function markGaAnalysis(
  state: RequirementState,
  status: "completed" | "failed_recorded",
  itemIds: string[],
  extra: Partial<RequirementState["gaAnalysis"]> = {},
): void {
  state.gaAnalysis = {
    ...state.gaAnalysis,
    status,
    itemIds,
    submittedAt: nowIso(),
    ...extra,
  };
}

export function listImprovements(options: {
  status?: ImprovementStatus;
  stage?: string;
  priority?: "P0" | "P1" | "P2";
}): ImprovementItem[] {
  const index = loadIndex();
  return index.items
    .filter((item) => (options.status ? item.status === options.status : true))
    .filter((item) => (options.stage ? item.stage === options.stage : true))
    .filter((item) => (options.priority ? item.priority === options.priority : true))
    .sort((a, b) => {
      const rank = priorityRank(b.priority) - priorityRank(a.priority);
      if (rank !== 0) return rank;
      return b.occurrences - a.occurrences;
    });
}

export function triageImprovement(
  itemId: string,
  status: ImprovementStatus,
  note?: string,
): ImprovementItem {
  const dir = improvementsDir();
  const index = loadIndex(dir);
  const item = index.items.find((entry) => entry.id === itemId);
  if (!item) throw new Error(`改进项不存在：${itemId}`);
  item.status = status;
  if (note) item.notes = [item.notes, note].filter(Boolean).join("\n");
  saveIndex(index, dir);
  appendEvent(dir, { at: nowIso(), action: "triaged", itemId, status, note: note ?? "" });
  return item;
}

export function renderMarkdown(index: ImprovementIndex): string {
  const counts = {
    proposed: index.items.filter((item) => item.status === "proposed").length,
    accepted: index.items.filter((item) => item.status === "accepted").length,
    done: index.items.filter((item) => item.status === "done").length,
    rejected: index.items.filter((item) => item.status === "rejected").length,
  };
  const lines = [
    "# 插件通用改进项",
    "",
    `> 自动生成。仅包含与项目无关的通用总结；不包含项目名、需求 ID、评审/缺陷 ID、文件路径或代码。`,
    "",
    `- 更新时间：${index.updatedAt}`,
    `- proposed：${counts.proposed} / accepted：${counts.accepted} / done：${counts.done} / rejected：${counts.rejected}`,
    "",
    "| ID | 优先级 | 阶段 | 类别 | 通用问题 | 出现次数 | 来源数 | 目标 | 状态 |",
    "|---|---|---|---|---|---|---|---|---|",
  ];
  const items = [...index.items].sort((a, b) => {
    const rank = priorityRank(b.priority) - priorityRank(a.priority);
    if (rank !== 0) return rank;
    return b.occurrences - a.occurrences;
  });
  for (const item of items) {
    lines.push(
      `| ${item.id} | ${item.priority} | ${item.stage} | ${item.category} | ${item.genericTitle} | ${item.occurrences} | ${item.sourceCount} | ${item.target} | ${item.status} |`,
    );
  }
  lines.push("");
  lines.push("## 详情");
  for (const item of items) {
    lines.push("");
    lines.push(`### ${item.id} ${item.genericTitle}`);
    lines.push("");
    lines.push(`- 通用模式：${item.genericPattern}`);
    lines.push(`- 根因：${item.rootCause}`);
    lines.push(`- 建议：${item.recommendation}`);
    lines.push(`- 目标：${item.target}`);
    lines.push(`- 优先级：${item.priority}（最高严重级别 ${item.maxSeverity}）`);
    lines.push(`- 出现：${item.occurrences} 次 / ${item.sourceCount} 个来源`);
    if (item.regressionOf) lines.push(`- 回归自：${item.regressionOf}`);
    if (item.notes) lines.push(`- 备注：${item.notes}`);
  }
  lines.push("");
  return lines.join("\n");
}

export function improvementSummary(): string {
  const dir = improvementsDir();
  if (!existsSync(dir)) return "尚无通用改进项。";
  const index = loadIndex(dir);
  if (index.items.length === 0) return "尚无通用改进项。";
  const markdown = readText(markdownPath(dir));
  return truncate(markdown, 6000);
}

export function improvementDigest(): string {
  const index = loadIndex();
  const top = index.items
    .filter((item) => item.status === "proposed" || item.status === "accepted")
    .sort((a, b) => b.occurrences - a.occurrences)
    .slice(0, 5);
  if (top.length === 0) return "无待处理通用改进项。";
  return top
    .map(
      (item) =>
        `${item.id} [${item.priority}] ${item.genericTitle}（${item.occurrences} 次）`,
    )
    .join("\n");
}
