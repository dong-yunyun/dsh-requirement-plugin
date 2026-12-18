/**
 * Review scope: which changed files a review stage actually reviews.
 *
 * `code_review` reviews first-party product source deliverables only; `test_code_review` reviews
 * test source deliverables only. Everything else (third-party dependency trees, lock files, build
 * scripts/outputs, tests in a code review, product source in a test-code review, evidence, docs,
 * process artifacts) is excluded but never silently dropped: the excluded list is rendered in the
 * review material with path, category and reason.
 *
 * Review hashes are derived from the included files only (see `reviewScopeHash`), so a change to a
 * third-party or process artifact cannot invalidate an existing review; a change to an included
 * deliverable always does. Evidence/full code fingerprints keep their original scope so lock-file
 * and build-script changes still invalidate verification evidence.
 */
import type { RequirementState } from "./types.js";
import { issue, type ValidationIssue } from "./issues.js";
import type { DeliverableClassification } from "./deliverables.js";
import { classifyDeliverable } from "./deliverables.js";
import { buildDesignRegistry } from "./design-registry.js";
import { readArtifact } from "./store.js";
import { executionMode } from "./util.js";
import { changedFilesAll, isGitRepo, reviewScopeFingerprint } from "./git.js";

export type ReviewScopeStage = "code_review" | "test_code_review";

export interface ExcludedReviewFile {
  path: string;
  /** Stable machine category: third_party / process / output / test / source / lockfile / script / config / doc. */
  category: string;
  reason: string;
}

export interface ReviewScope {
  stage: ReviewScopeStage;
  /** Files inside the stage's review target, sorted. */
  included: string[];
  /** Changed files outside the review target, with path, category and reason. */
  excluded: ExcludedReviewFile[];
  /** Design-declared delivery files (MOD paths, UI mapping files, delivery list) when available. */
  declaredFiles: string[];
  /** `code_review` product source files not declared by the design (scope creep candidates). */
  unlisted: string[];
}

export interface ReviewScopeInput {
  stage: ReviewScopeStage;
  changed: string[];
  declaredFiles?: string[];
}

/** Third-party dependency / toolchain cache trees that are never first-party review targets. */
const THIRD_PARTY_SEGMENTS = /(^|\/)(node_modules|vendor|\.rust|\.toolchain|\.venv|third_party|third-party|bower_components)(\/|$)/;

const KIND_REASONS: Record<string, string> = {
  test: "测试源码，不属于代码评审的检视目标（在 test_code_review 阶段检视）",
  source: "产品源码，不属于测试代码评审的检视目标（在 code_review 阶段检视）",
  lockfile: "锁文件/依赖版本固定文件，属于允许入库的依赖声明但非源码检视目标",
  script: "构建/工具脚本，非产品源码交付件",
  config: "配置文件，非源码检视目标",
  doc: "文档，非源码检视目标",
};

function normalized(file: string): string {
  return file.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

/**
 * Defence in depth for paths coming from git: git returns repository-relative paths, but a
 * repository containing malicious file names must never smuggle an absolute path, `..` traversal
 * or NUL into a diff command or review material.
 */
function safeGitPath(file: string): boolean {
  if (!file || file.includes("\0")) return false;
  if (/^[A-Za-z]:/.test(file) || file.startsWith("/") || file.startsWith("\\")) return false;
  return !file.split(/[\\/]/).some((segment) => segment === "..");
}

function reasonFor(classification: DeliverableClassification): string {
  if (!classification.allowed) {
    const label = classification.category === "output" ? "结果产物" : "过程产物";
    return `${label}（${classification.label ?? classification.rule ?? "禁止入库"}；规则 ${classification.rule ?? "unknown"}），不属于源码交付检视目标`;
  }
  const base = KIND_REASONS[classification.kind] ?? "非本阶段源码交付检视目标";
  if (classification.kind === "test" && classification.allowed) {
    return base;
  }
  return base;
}

/** Resolve which changed files enter the review target and which are excluded. Pure. */
export function resolveReviewScope(input: ReviewScopeInput): ReviewScope {
  const stage = input.stage;
  const changed = [...new Set(input.changed.map(normalized).filter(Boolean).filter(safeGitPath))].sort();
  const declaredFiles = [
    ...new Set((input.declaredFiles ?? []).map(normalized).filter(Boolean).filter(safeGitPath)),
  ];
  const declared = new Set(declaredFiles);
  const included: string[] = [];
  const excluded: ExcludedReviewFile[] = [];
  for (const file of changed) {
    if (THIRD_PARTY_SEGMENTS.test(file)) {
      excluded.push({
        path: file,
        category: "third_party",
        reason: "第三方依赖/工具链缓存（非第一方源码交付件）",
      });
      continue;
    }
    const classification = classifyDeliverable(file);
    const allowedInStage =
      classification.allowed &&
      ((stage === "code_review" && classification.kind === "source") ||
        (stage === "test_code_review" && classification.kind === "test"));
    if (allowedInStage) {
      included.push(file);
    } else {
      excluded.push({
        path: file,
        category: classification.allowed ? classification.kind : classification.category ?? "process",
        reason: reasonFor(classification),
      });
    }
  }
  const unlisted =
    stage === "code_review" && declaredFiles.length > 0
      ? included.filter((file) => !declared.has(file))
      : [];
  return { stage, included, excluded, declaredFiles, unlisted };
}

/**
 * Design-declared delivery file list for the requirement (whitelist for code-review scope).
 * Empty when no design artifact is present or it declares no file paths.
 */
export function designDeclaredFiles(state: RequirementState): string[] {
  try {
    const simple = executionMode(state) === "simple";
    const read = (kind: Parameters<typeof readArtifact>[2]) =>
      readArtifact(state.controlDir, state.id, kind) ?? undefined;
    const registry = simple
      ? buildDesignRegistry({ mode: "simple", simpleDesignMarkdown: read("simple-design") })
      : buildDesignRegistry({
          mode: "standard",
          clarificationMarkdown: read("clarification"),
          p1Markdown: read("design-p1"),
          p2Markdown: read("design-p2"),
        });
    return [...new Set(registry.files.map((file) => normalized(file.path)).filter(Boolean))];
  } catch {
    return [];
  }
}

/**
 * Changed files of the requirement branch, including forbidden/process deliverables so they can be
 * reported in the excluded list (never silently dropped from the material).
 */
function requirementChangedFiles(state: RequirementState): string[] {
  if (!state.baseCommit || !isGitRepo(state.codeDir)) return [];
  return changedFilesAll(state.codeDir, state.baseCommit);
}

/** Resolve the review scope for the current requirement state. */
export function reviewScopeForState(
  state: RequirementState,
  stage: ReviewScopeStage,
): ReviewScope {
  return resolveReviewScope({
    stage,
    changed: requirementChangedFiles(state),
    declaredFiles: designDeclaredFiles(state),
  });
}

/** Review-scope fingerprint: hash over the files inside the review target only. */
export function reviewScopeHash(state: RequirementState, stage: ReviewScopeStage): string {
  if (!state.baseCommit) return "no-base-review-scope";
  const scope = reviewScopeForState(state, stage);
  if (scope.included.length === 0) return "no-review-scope";
  return reviewScopeFingerprint(state.codeDir, state.baseCommit, scope.included);
}

/** True when a resolved human escalation explicitly accepts `scope:<path>` (or `scope:*`). */
function acceptsScopePath(state: RequirementState, file: string): boolean {
  const wanted = `scope:${file}`;
  return (state.escalations ?? []).some(
    (escalation) =>
      escalation.status === "resolved" &&
      (escalation.acceptedItems ?? []).some(
        (item) => item.trim() === wanted || item.trim() === "scope:*" || item.trim() === "*" || item.trim() === "全部",
      ),
  );
}

/**
 * Gate blockers/warnings for review scope creep: product source files changed in `code_review`
 * that the design delivery file list does not declare. Accepted through a resolved escalation
 * `scope:<path>` (turns into a warning); otherwise a blocker.
 */
export function reviewScopeBlockers(state: RequirementState): {
  blockers: string[];
  warnings: string[];
  issues?: ValidationIssue[];
} {
  // `test_code_review` deliberately does NOT run the scope-creep (unlisted product source) check:
  // that review inspects only test sources, while the product-source diff is listed separately for
  // TR-03. Every other stage returns empty as well.
  if (state.stage !== "code_review") {
    return { blockers: [], warnings: [] };
  }
  let scope: ReviewScope;
  try {
    scope = reviewScopeForState(state, "code_review");
  } catch (error) {
    const value = issue("ERR-GIT-004", { error: (error as Error).message }, "review-scope");
    return {
      blockers: [value.message],
      warnings: [],
      issues: [value],
    };
  }
  const blockers: string[] = [];
  const warnings: string[] = [];
  const issues: ValidationIssue[] = [];
  for (const file of scope.unlisted) {
    if (acceptsScopePath(state, file)) {
      const value = issue("ERR-GIT-003", { file }, "review-scope");
      issues.push(value);
      warnings.push(value.message);
      continue;
    }
    const value = issue(
      "ERR-GIT-002",
      { file, declared: scope.declaredFiles.length },
      "review-scope",
    );
    issues.push(value);
    blockers.push(value.message);
  }
  return issues.length > 0 ? { blockers, warnings, issues } : { blockers, warnings };
}
