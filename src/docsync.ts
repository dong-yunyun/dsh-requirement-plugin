// Requirement documents are local derived copies, not repository deliverables.
//
// The plugin writes the authoritative copies into `<controlDir>/.requirements/<id>/`; this module
// mirrors the documents into `<codeDir>/docs/<id>/` for local reading. That mirror is a process
// artifact: it is NEVER committed to the code repository, so document history never enters git
// (`docs/REQ-*/` is also a forbidden deliverable in `deliverables.ts`). `commitRequirementDocs`
// always returns `{ skipped: true, warning }`; there is no opt-in commit path. `state.json`,
// `events.jsonl` and `evidence/**` are run state and logs, never documents, and are deliberately
// left out.
//
// The fact source keeps the original text (it is the audit trail); the derived copy is written
// with complete secret-shaped tokens masked, because it may be read alongside a repository that
// must stay free of credentials (requirement REQ-010: zero complete keys in repository-controlled
// files).
//
// The mirror is deterministic (no timestamps in the generated index), so re-exporting unchanged
// documents produces no diff.

import { copyFileSync, existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import type { RequirementState } from "./types.js";
import { STAGE_META } from "./constants.js";
import { assertRequirementId, atomicWrite, ensureDir, readText } from "./util.js";
import { redactSecrets } from "./redact.js";
import { resolveInside } from "./paths.js";
import { requirementDir } from "./requirement-paths.js";

// Compatibility re-export: the unified redaction rules live in `redact.ts`; the `sk-****` output
// contract is preserved for existing callers/tests.
export { redactSecrets };

/** The document assets the workflow produces, in reading order. */
export const DOC_FILES = [
  "requirement.md",
  "qa.md",
  "clarification.md",
  "feasibility.md",
  "design-simple.md",
  "design-p1.md",
  "design-p2.md",
  "traceability.md",
  "dev-report.md",
  "agents-guide.md",
  "test-plan.md",
  "test-report.md",
  "ga.md",
];

/**
 * POST-GA supplements the project may add next to the artifacts. They are documents too, so a
 * versioned copy keeps them even though the workflow itself never writes them.
 */
export const DOC_SUPPLEMENTS = [
  "design-supplement.md",
  "clarification-v2.md",
  "design-p1-v2.md",
  "design-p2-v2.md",
  "test-plan-v2.md",
  "review-findings.md",
];

/** Entries a full snapshot may contain but a document copy must never carry. */
const NON_DOCUMENTS = ["state.json", "events.jsonl", "scope-baseline.json", "evidence"];

const DOC_LABELS: Record<string, string> = {
  "requirement.md": "原始需求与提出人信息",
  "qa.md": "澄清问答记录",
  "clarification.md": "澄清件（范围/验收/约束）",
  "feasibility.md": "可行性评估",
  "design-simple.md": "简易设计（澄清+设计合并，简易模式）",
  "design-p1.md": "一阶段（需求分析）设计",
  "design-p2.md": "二阶段（详细）设计",
  "traceability.md": "REQ→FP→TP 追溯矩阵",
  "dev-report.md": "开发完成报告（含验证证据）",
  "agents-guide.md": "AI 编码参考（同步到代码库根 AGENTS.md）",
  "test-plan.md": "测试计划",
  "test-report.md": "测试报告",
  "ga.md": "GA 交付文档",
  "design-supplement.md": "POST-GA 设计补充",
  "clarification-v2.md": "POST-GA 澄清补充",
  "design-p1-v2.md": "POST-GA 一阶段设计补充",
  "design-p2-v2.md": "POST-GA 二阶段设计补充",
  "test-plan-v2.md": "POST-GA 测试计划补充",
  "review-findings.md": "POST-GA 评审意见补充",
};

export interface DocExport {
  /** The versioned copy directory. */
  target: string;
  /** Relative paths copied into it (reviews included). */
  files: string[];
}

export interface DocMeta {
  id: string;
  title: string;
  stage?: string;
  status?: string;
  type?: string;
}

export interface DocCommitOutcome {
  /** Human-readable reason the documents were not committed. */
  warning?: string;
  /** Always true: the document mirror is a process artifact and never enters git. */
  skipped?: boolean;
}

/** The index page of a versioned copy; deterministic so an unchanged copy has no diff. */
export function docsIndexMarkdown(meta: DocMeta, files: string[]): string {
  const stageLabel = meta.stage ? STAGE_META[meta.stage as keyof typeof STAGE_META]?.label : undefined;
  const rows = files
    .filter((file) => file !== "README.md")
    .map(
      (file) =>
        `| \`${file}\` | ${file.startsWith("reviews/") ? "评审记录" : DOC_LABELS[file] ?? "文档"} |`,
    );
  return [
    `# 需求交付文档：${meta.title || meta.id}`,
    "",
    `- 需求 ID：${meta.id}`,
    `- 类型：${meta.type ?? "(未知)"}`,
    `- 阶段：${meta.stage ?? "(未知)"}${stageLabel ? `（${stageLabel}）` : ""}`,
    `- 状态：${meta.status ?? "(未知)"}`,
    `- 事实源（权威）：\`.requirements/${meta.id}/\``,
    `- 本地导出副本（本目录）：\`docs/${meta.id}/\`（过程产物，默认不提交到代码仓库）`,
    "",
    "## 包含文件",
    "",
    "| 文件 | 说明 |",
    "|---|---|",
    ...rows,
    "",
    "## 说明",
    "",
    `本目录是需求文档的**本地导出副本**：\`.requirements/${meta.id}/\` 是插件写入的事实源（权威），`,
    "插件在交付件提交、评审提交与 GA 交付时把文档导出到这里供本地查阅（完整密钥已脱敏）。",
    "",
    "本目录属于**过程产物**，默认不自动提交到代码仓库（也不会产生 `docs(<需求ID>): …` 提交），",
    `避免需求过程文件进入 git 历史。查看权威文档请直接读 \`.requirements/${meta.id}/\`。`,
    "",
    "`state.json`、`events.jsonl`、`scope-baseline.json`、`evidence/**` 是运行状态与证据日志，",
    "不是文档资产，只存在于事实源目录，不进入本目录。",
    "",
  ].join("\n");
}

/**
 * Copy one document into the versioned copy with complete secrets masked.
 *
 * Documents are Markdown; a non-text file still copies byte for byte so an unexpected binary does
 * not corrupt the copy.
 */
function copyRedactedFile(from: string, to: string): void {
  let text: string;
  try {
    text = readText(from);
  } catch {
    copyFileSync(from, to);
    return;
  }
  atomicWrite(to, redactSecrets(text));
}

function copyDirectory(source: string, target: string, prefix: string): string[] {
  if (!existsSync(source)) return [];
  const copied: string[] = [];
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    // Both sides are validated to stay inside their roots (symlink/.. escapes -> ERR-SEC-001).
    const from = resolveInside(source, entry.name).absolute;
    const to = resolveInside(target, entry.name).absolute;
    if (entry.isDirectory()) {
      copied.push(...copyDirectory(from, to, `${prefix}${entry.name}/`));
      continue;
    }
    ensureDir(target);
    copyRedactedFile(from, to);
    copied.push(`${prefix}${entry.name}`);
  }
  return copied;
}

/**
 * Mirror the document assets of one fact-source directory into `target`, then (re)write the index.
 *
 * @param source - `<controlDir>/.requirements/<id>/`
 * @param target - `<controlDir|codeDir>/docs/<id>/`
 * @param meta - identity used by the index page; `id` is validated here.
 * @returns the target directory and the relative files copied into it.
 */
export function copyDocumentAssets(source: string, target: string, meta: DocMeta): DocExport {
  assertRequirementId(meta.id);
  // Both roots are resolved and every copied path is validated against them (ERR-SEC-001).
  const sourceRoot = resolveInside(source, ".").real;
  const targetRoot = resolveInside(target, ".").absolute;
  ensureDir(targetRoot);
  // A legacy full snapshot (or an earlier run) may have mirrored state and logs here; a document
  // copy must not commit them, so they are removed before anything is staged.
  for (const entry of NON_DOCUMENTS) {
    rmSync(resolveInside(targetRoot, entry).absolute, { recursive: true, force: true });
  }
  const files: string[] = [];
  for (const file of [...DOC_FILES, ...DOC_SUPPLEMENTS]) {
    const from = resolveInside(sourceRoot, file).absolute;
    if (!existsSync(from)) continue;
    copyRedactedFile(from, resolveInside(targetRoot, file).absolute);
    files.push(file);
  }
  files.push(
    ...copyDirectory(
      resolveInside(sourceRoot, "reviews").absolute,
      resolveInside(targetRoot, "reviews").absolute,
      "reviews/",
    ),
  );
  // The index echoes the requirement title, so it is masked too.
  atomicWrite(
    resolveInside(targetRoot, "README.md").absolute,
    redactSecrets(docsIndexMarkdown(meta, ["README.md", ...files])),
  );
  return { target: targetRoot, files: ["README.md", ...files] };
}

/** The document meta of one live requirement state. */
export function docMetaOf(state: RequirementState): DocMeta {
  return {
    id: state.id,
    title: state.title,
    stage: state.stage,
    status: state.status,
    type: state.type,
  };
}

/** Mirror `<controlDir>/.requirements/<id>/` into `<codeDir>/docs/<id>/`. */
export function exportRequirementDocs(state: RequirementState): DocExport {
  const source = requirementDir(state.controlDir, state.id);
  const target = resolveInside(state.codeDir, `docs/${state.id}`).absolute;
  return copyDocumentAssets(source, target, docMetaOf(state));
}

/**
 * Explain why the local mirror is not committed: `docs/<id>/` is a process artifact and never enters
 * git (the `docs/REQ-` directory family is a forbidden deliverable; no opt-in commit path exists).
 * Always returns `{ skipped: true, warning }` and never creates a `docs(<id>): …` commit.
 */
export function commitRequirementDocs(state: RequirementState): DocCommitOutcome {
  const id = assertRequirementId(state.id);
  return {
    skipped: true,
    warning: `需求文档副本 docs/${id}/ 属于过程产物，永不提交到代码仓库（仅本地导出；事实源 .requirements/${id}/ 为权威副本）。`,
  };
}

/**
 * Export the documents of one requirement locally and return the line to append to the tool's
 * answer. Never throws: a documents failure is a warning, not a gate failure.
 */
export function syncRequirementDocs(state: RequirementState): string {
  try {
    exportRequirementDocs(state);
    commitRequirementDocs(state);
    return `- 需求文档已导出到本地 docs/${state.id}/（过程产物，不提交 git；事实源 .requirements/${state.id}/）`;
  } catch (error) {
    return `- 警告：需求文档导出失败 —— ${(error as Error).message}`;
  }
}
