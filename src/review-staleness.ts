/**
 * TODO 60 / I4: post-review change detection (`staleReviewBlockers`).
 *
 * Once `code_review` / `test_code_review` is approved, later testing/GA stages must still match
 * that approval. Scope-hash drift is classified by impact: contract/shared-state changes,
 * assertion deletion/weakening and blocker/major fixes require scoped-diff or full re-review;
 * low-risk local defect batches and docs-only changes do not force a re-review (but stay visible).
 */
import type { RequirementState, ReviewSubmission, Stage } from "./types.js";
import { latestReview } from "./store.js";
import { reviewScopeHash, reviewScopeForState } from "./review-scope.js";
import { codeFingerprint, testCodeFingerprint, git, isGitRepo } from "./git.js";
import { collectChangeRecords } from "./change-fingerprint.js";
import { stateChangeClassOptions } from "./slot-matrix.js";
import { classifyChangePath, type ChangeClassOptions } from "./change-class.js";
import { designRegistryForState } from "./reconcile.js";
import { escalationAcceptsKey } from "./escalation-match.js";
import { evidenceBlocker, type EvidenceBlocker } from "./evidence-model.js";
import { isWorkflowV2 } from "./workflow-version.js";

export type StaleChangeClass =
  | "none"
  | "docs-only"
  | "low-risk-local-batch"
  | "scoped-diff-required"
  | "full-re-review-required";

export interface StaleReviewAssessment {
  source: "code_review" | "test_code_review";
  approvedScopeHash?: string;
  currentScopeHash?: string;
  changed: boolean;
  changedFiles: string[];
  classification: StaleChangeClass;
  reasons: string[];
  requiredReview?: "none" | "scoped-diff" | "full";
  requiredBatchId?: string;
}

function latestApprovedSubmission(state: RequirementState, stage: "code_review" | "test_code_review"): ReviewSubmission | undefined {
  const review = latestReview(state, stage);
  if (!review) return undefined;
  const approved = review.submissions
    .filter((submission) => submission.decision === "approved")
    .sort((a, b) => (a.submittedAt ?? "").localeCompare(b.submittedAt ?? ""));
  return approved[approved.length - 1];
}

function approvalHash(state: RequirementState, stage: "code_review" | "test_code_review"): string | undefined {
  const submission = latestApprovedSubmission(state, stage);
  if (!submission) return undefined;
  if (submission.scopeHash) return submission.scopeHash;
  // Legacy fallback: the whole-library fingerprint recorded with the approval.
  if (stage === "code_review") return submission.codeFingerprint;
  return submission.testCodeFingerprint ?? submission.codeFingerprint;
}

function currentHash(state: RequirementState, stage: "code_review" | "test_code_review"): string | undefined {
  try {
    if (state.baseCommit) return reviewScopeHash(state, stage);
    return codeFingerprint(state.codeDir, state.baseCommit);
  } catch {
    return undefined;
  }
}

/** Contract / shared-state implementation files declared by the design graph. */
function contractFiles(state: RequirementState, options: ChangeClassOptions): Set<string> {
  const files = new Set<string>();
  try {
    const registry = designRegistryForState(state);
    const declared = new Map(registry.entries.map((entry) => [entry.id, entry]));
    const addRowFiles = (row: Record<string, string> | undefined) => {
      if (!row) return;
      for (const key of Object.keys(row)) {
        if (!/文件|路径|入口|模块/.test(key)) continue;
        for (const token of String(row[key] ?? "").split(/[,\s、;|]+/)) {
          const cleaned = token.replace(/`/g, "").trim();
          if (!cleaned || cleaned.length < 3) continue;
          if (/[\/\\]/.test(cleaned) || /\.\w+$/.test(cleaned)) files.add(cleaned.replace(/\\/g, "/"));
        }
      }
    };
    for (const entry of registry.entries) {
      if (!["MOD", "IF", "FIELD", "FRAME", "UI"].includes(entry.kind)) continue;
      addRowFiles(entry.row);
      // An IF/contract entry ties to its module's declared file when the row has no file column.
      const refs = entry.kind === "IF" ? entry.refs : [];
      for (const ref of refs) {
        const mod = declared.get(ref);
        if (mod?.kind === "MOD") addRowFiles(mod.row);
      }
    }
  } catch {
    // A design file list that cannot be parsed stays fail-closed: callers treat changed files as
    // contract-affecting only when the list is unavailable via the conservative branch below.
    void options;
  }
  return files;
}

function assertWeakened(state: RequirementState, testFiles: string[]): string[] {
  if (!state.baseCommit || !isGitRepo(state.codeDir)) return [];
  const scope = testFiles.length > 0 ? testFiles : ["."];
  let diff = "";
  try {
    diff = git(
      state.codeDir,
      ["diff", "-U0", `${state.baseCommit}..HEAD`, "--", ...scope],
      true,
    ).stdout;
    // Also account for uncommitted changes in the working tree.
    diff += `\n${git(state.codeDir, ["diff", "-U0", "--", ...scope], true).stdout}`;
  } catch {
    return [];
  }
  const removed: string[] = [];
  const added: string[] = [];
  let currentFile = "";
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ b/")) currentFile = line.slice(6);
    if (line.startsWith("---")) continue;
    if (line.startsWith("+")) added.push(`${currentFile}:${line.slice(1)}`);
    else if (line.startsWith("-")) removed.push(`${currentFile}:${line.slice(1)}`);
  }
  const assertionPattern = /\b(assert|expect|should|throws|toBe|toEqual|toMatch|toContain|toThrow)\b|\.ok\(/;
  const removedAssertions = removed.filter((line) => assertionPattern.test(line));
  const addedAssertions = added.filter((line) => assertionPattern.test(line));
  const removedTests = removed.filter((line) => /\b(test|it|describe)\s*\(/.test(line));
  const skipped = added.filter((line) => /\.(skip|only|todo)\s*\(|\btest\.skip\b|\bxit\b|\bxdescribe\b/.test(line));
  const reasons: string[] = [];
  if (removedAssertions.length > addedAssertions.length) {
    reasons.push(`删除了断言（- ${removedAssertions.length} / + ${addedAssertions.length}）`);
  }
  if (removedTests.length > 0) reasons.push(`删除了测试用例（${removedTests.length} 个）`);
  if (skipped.length > 0) reasons.push(`新增跳过/仅运行标记（${skipped.length} 处）`);
  return reasons;
}

/**
 * Assess whether each prior review approval still matches the current scope hash. Pure read:
 * results are deterministic for the same state and working tree.
 */
export function assessReviewStaleness(
  state: RequirementState,
  ctx: { currentProductScopeHash?: string; currentTestScopeHash?: string } = {},
): StaleReviewAssessment[] {
  const results: StaleReviewAssessment[] = [];
  const options: ChangeClassOptions = stateChangeClassOptions(state);
  for (const source of ["code_review", "test_code_review"] as const) {
    const approved = approvalHash(state, source);
    if (!approved) continue;
    const current =
      source === "code_review"
        ? (ctx.currentProductScopeHash ?? currentHash(state, source))
        : (ctx.currentTestScopeHash ?? currentHash(state, source));
    const assessment: StaleReviewAssessment = {
      source,
      approvedScopeHash: approved,
      ...(current ? { currentScopeHash: current } : {}),
      changed: current !== undefined && current !== approved,
      changedFiles: [],
      classification: "none",
      reasons: [],
      requiredReview: "none",
    };
    if (!assessment.changed) {
      results.push(assessment);
      continue;
    }
    // Determine changed files of the class this review covers.
    const records = state.baseCommit ? collectChangeRecords(state.codeDir, state.baseCommit) : [];
    const classified = records
      .map((record) => ({
        file: record.path,
        status: record.status,
        changeClass: classifyChangePath(record.path, options).changeClass,
      }))
      .filter((entry) => entry.changeClass !== "artifact");
    const wantedClass = source === "code_review" ? "behavior" : "test";
    const relevant = classified.filter((entry) => entry.changeClass === wantedClass);
    const docsOnly = classified.every((entry) => entry.changeClass === "doc");
    assessment.changedFiles = relevant.map((entry) => entry.file);
    if (relevant.length === 0 || docsOnly) {
      assessment.classification = "docs-only";
      assessment.reasons.push("批准的范围内没有产品/测试源码变化（仅文档/过程产物）");
      results.push(assessment);
      continue;
    }
    // Contract / shared-state files -> full re-review (fail-closed when the design list is unparsable).
    const declaredContract = contractFiles(state, options);
    const contractChanged = relevant.filter((entry) => {
      const file = entry.file.replace(/\\/g, "/");
      if (declaredContract.has(file)) return true;
      return false;
    });
    const contractRegistryOk = (() => {
      try {
        return designRegistryForState(state).errors.length === 0;
      } catch {
        return false;
      }
    })();
    if (contractChanged.length > 0) {
      assessment.classification = "full-re-review-required";
      assessment.requiredReview = "full";
      assessment.reasons.push(`契约/共享状态实现文件变化：${contractChanged.map((entry) => entry.file).join("、")}`);
      results.push(assessment);
      continue;
    }
    if (!contractRegistryOk && relevant.length > 0) {
      assessment.reasons.push("设计文件清单解析失败（fail-closed，按完整重审处理）");
      assessment.classification = "full-re-review-required";
      assessment.requiredReview = "full";
      results.push(assessment);
      continue;
    }
    // Assertion deletion / weakening -> full re-review.
    if (source === "test_code_review" || relevant.some((entry) => /test|spec|__tests__/.test(entry.file))) {
      const weakened = assertWeakened(
        state,
        relevant.map((entry) => entry.file),
      );
      if (weakened.length > 0) {
        assessment.classification = "full-re-review-required";
        assessment.requiredReview = "full";
        assessment.reasons.push(...weakened);
        results.push(assessment);
        continue;
      }
    }
    // Defect fixes after the approval.
    const submission = latestApprovedSubmission(state, source);
    const approvedAt = submission?.submittedAt ?? "";
    const fixedAfter = state.defects.filter(
      (defect) =>
        defect.fixedAt !== undefined &&
        defect.fixedAt > approvedAt &&
        (defect.status === "fixed" || defect.status === "verified"),
    );
    const severe = fixedAfter.filter((defect) => defect.severity === "blocker" || defect.severity === "major");
    if (severe.length > 0) {
      const blockerFix = severe.some(
        (defect) => defect.severity === "blocker" || defect.impactScope === "global",
      );
      assessment.classification = blockerFix ? "full-re-review-required" : "scoped-diff-required";
      assessment.requiredReview = blockerFix ? "full" : "scoped-diff";
      assessment.reasons.push(
        `批准后修复了 ${severe.map((defect) => `${defect.id}(${defect.severity})`).join("、")}${blockerFix ? "（blocker/跨模块必须完整重审）" : "（major 至少 scoped-diff 重审）"}`,
      );
      results.push(assessment);
      continue;
    }
    // Low-risk local defect batch: minor + impactScope=local + batch recorded + tester evidence.
    const batches = (state as unknown as { changeBatches?: Array<{ id: string; kind: string; closedAt?: string; evidenceIds?: string[]; scopeImpact?: string }> }).changeBatches ?? [];
    const minorLocal = fixedAfter.length > 0 && fixedAfter.every((defect) => defect.severity === "minor" && defect.impactScope === "local");
    const batch = batches.find(
      (item) =>
        item.kind === "defect" &&
        fixedAfter.some((defect) => (item.evidenceIds ?? []).includes(defect.id) || item.id === defect.id),
    );
    const hasEvidence = fixedAfter.every((defect) =>
      state.evidence.some(
        (ev) =>
          !ev.baseline &&
          ev.exitCode === 0 &&
          (ev.kind === "targeted" || ev.scope === "targeted") &&
          ((ev.defectId && [defect.id].includes(ev.defectId)) || (ev.targets ?? []).some((target) => (defect.affectedTests ?? []).includes(target))),
      ),
    );
    if (minorLocal && hasEvidence) {
      assessment.classification = "low-risk-local-batch";
      assessment.requiredReview = "none";
      assessment.reasons.push("批准后仅低风险 local minor 修复，已有 targeted 证据（按批次策略不要求重审）");
      if (batch) assessment.requiredBatchId = batch.id;
      results.push(assessment);
      continue;
    }
    assessment.classification = "scoped-diff-required";
    assessment.requiredReview = "scoped-diff";
    assessment.reasons.push("批准后产品/测试源码仍有变化，需 scoped-diff 或完整重审");
    results.push(assessment);
  }
  return results;
}

/**
 * Gate blockers for testing/ga_analysis/GA: a stale approval blocks unless it was re-reviewed
 * (latest approved scopeHash matches current) or is a low-risk local batch / docs-only change.
 */
export function staleReviewBlockers(
  state: RequirementState,
  targetStage: "testing" | "ga_analysis" | "ga" | Stage,
  ctx?: { currentProductScopeHash?: string; currentTestScopeHash?: string },
): EvidenceBlocker[] {
  const stages = ["testing", "ga_analysis", "ga"];
  if (!stages.includes(targetStage) && !stages.includes(state.stage)) return [];
  if (!isWorkflowV2(state) && !state.baseCommit) return [];
  const blockers: EvidenceBlocker[] = [];
  for (const assessment of assessReviewStaleness(state, ctx)) {
    if (!assessment.changed) continue;
    if (
      assessment.classification === "none" ||
      assessment.classification === "docs-only" ||
      assessment.classification === "low-risk-local-batch"
    ) {
      continue;
    }
    const code = assessment.classification === "full-re-review-required" ? "ERR-REV-041" : "ERR-REV-040";
    const action =
      assessment.classification === "full-re-review-required"
        ? "必须完整重审（req_review_input/review_submit，reReview=true）"
        : "必须 scoped-diff 重审或完整重审（req_review_input/review_submit，reReview=true）";
    blockers.push(
      evidenceBlocker(
        code,
        `[${code}] 审批后在 ${assessment.source} 范围内发生变化（${assessment.changedFiles.slice(0, 8).join("、") || "见原因"}）：${assessment.reasons.join("；")}；${action}，使最新批准匹配当前范围哈希（批准 ${String(assessment.approvedScopeHash ?? "").slice(0, 16)}…，当前 ${String(assessment.currentScopeHash ?? "").slice(0, 16)}…）。`,
      ),
    );
  }
  // Accept an explicit human acceptance of the stale-review requirement only via exact key.
  return blockers.filter(
    (blocker) =>
      !(state.escalations ?? []).some(
        (escalation) =>
          escalation.status === "resolved" &&
          (escalationAcceptsKey(escalation, "stale-review") ||
            escalationAcceptsKey(escalation, blocker.code ?? "")),
      ),
  );
}
