/**
 * TODO 84 / M3: automatic dev-report facts and validation.
 *
 * Changed files come from git diff, the evidence table from `state.evidence`, and module/fingerprint
 * facts from the repository config — never hand-filled. Author-written mapping/exclusion sections
 * stay editable; the auto block (`<!-- REQ-AUTO dev-facts:START -->`) is compared against freshly
 * computed facts.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { RequirementState } from "./types.js";
import { collectChangeRecords } from "./change-fingerprint.js";
import { stateChangeClassOptions } from "./slot-matrix.js";
import { classifyChangePath } from "./change-class.js";
import { computeChangeFingerprints } from "./change-fingerprint.js";
import { slotContextForState, evidenceFreshForSlot, slotOfEvidenceKind } from "./slot-matrix.js";
import { codeFingerprint, currentBranch, head, isGitRepo } from "./git.js";
import { sha256, stableStringify } from "./util.js";
import { readArtifact } from "./store.js";
import { buildImplementationMatrix, renderImplementationMatrix } from "./implementation-matrix.js";

export interface ActualChangedFile {
  path: string;
  status: string;
  changeClass: string;
  excluded: boolean;
}

export interface DevFactsEvidenceRow {
  id: string;
  kind: string;
  exitCode: number;
  baseline: boolean;
  fresh: boolean;
  slot?: string;
  fingerprint: string;
}

export interface DevFacts {
  changedFiles: ActualChangedFile[];
  productSourceFiles: string[];
  testFiles: string[];
  docsFiles: string[];
  evidence: DevFactsEvidenceRow[];
  fingerprint: { code: string; behavior: string; test: string; doc: string };
  head: string;
  branch: string;
  matrixDigest: string;
  matrixMarkdown: string;
  factsHash: string;
}

export function computeDevFacts(state: RequirementState): DevFacts {
  const options = stateChangeClassOptions(state);
  const records = state.baseCommit ? collectChangeRecords(state.codeDir, state.baseCommit) : [];
  const changedFiles: ActualChangedFile[] = records
    .map((record) => {
      const changeClass = classifyChangePath(record.path, options).changeClass;
      return {
        path: record.path.replace(/\\/g, "/"),
        status: record.status ?? "M",
        changeClass,
        excluded: changeClass === "artifact" || changeClass === "doc",
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
  const slotCtx = slotContextForState(state);
  let fingerprints = { behavior: "", test: "", doc: "" };
  try {
    fingerprints = computeChangeFingerprints(state.codeDir, state.baseCommit, options);
  } catch {
    // git unavailable -> empty fingerprints
  }
  const code = slotCtx.codeFingerprint || (state.baseCommit ? "" : "");
  let changedCode = code;
  if (!changedCode && isGitRepo(state.codeDir)) {
    try {
      changedCode = codeFingerprint(state.codeDir, state.baseCommit);
    } catch {
      changedCode = "";
    }
  }
  const evidence: DevFactsEvidenceRow[] = state.evidence.map((ev) => {
    let fresh = !ev.baseline && ev.exitCode === 0;
    if (fresh) {
      try {
        const slot = slotOfEvidenceKind(ev.kind, ev.scope);
        fresh = evidenceFreshForSlot(ev, slot, slotCtx).fresh;
      } catch {
        fresh = false;
      }
    }
    return {
      id: ev.id,
      kind: ev.kind,
      exitCode: ev.exitCode,
      baseline: ev.baseline,
      fresh,
      ...(slotOfEvidenceKind(ev.kind, ev.scope) ? { slot: slotOfEvidenceKind(ev.kind, ev.scope) } : {}),
      fingerprint: ev.fingerprint,
    };
  });
  let matrix;
  try {
    matrix = buildImplementationMatrix(state, undefined);
  } catch {
    matrix = undefined;
  }
  const facts: DevFacts = {
    changedFiles,
    productSourceFiles: changedFiles.filter((file) => file.changeClass === "behavior").map((file) => file.path),
    testFiles: changedFiles.filter((file) => file.changeClass === "test").map((file) => file.path),
    docsFiles: changedFiles.filter((file) => file.changeClass === "doc").map((file) => file.path),
    evidence,
    fingerprint: {
      code: changedCode,
      behavior: fingerprints.behavior ?? "",
      test: fingerprints.test ?? "",
      doc: fingerprints.doc ?? "",
    },
    head: isGitRepo(state.codeDir) ? head(state.codeDir) : "",
    branch: isGitRepo(state.codeDir) ? currentBranch(state.codeDir) : state.branch,
    matrixDigest: matrix?.digest ?? "",
    matrixMarkdown: matrix ? renderImplementationMatrix(matrix) : "（无实现矩阵）",
    factsHash: "",
  };
  const hashable = {
    changedFiles: facts.changedFiles,
    evidence: facts.evidence.map((row) => ({ id: row.id, kind: row.kind, exitCode: row.exitCode, baseline: row.baseline, fresh: row.fresh, fingerprint: row.fingerprint })),
    fingerprint: facts.fingerprint,
    head: facts.head,
    branch: facts.branch,
    matrixMarkdown: facts.matrixMarkdown,
  };
  facts.factsHash = sha256(stableStringify(hashable));
  return facts;
}

const AUTO_START = "<!-- REQ-AUTO dev-facts:START -->";
const AUTO_END = "<!-- REQ-AUTO dev-facts:END -->";

export function renderDevFactsBlock(facts: DevFacts): string {
  const lines = [
    AUTO_START,
    "",
    "### 自动事实（插件生成，禁止手改）",
    "",
    `- 代码指纹：${facts.fingerprint.code}`,
    `- 行为/测试/文档指纹：${facts.fingerprint.behavior} / ${facts.fingerprint.test} / ${facts.fingerprint.doc}`,
    `- HEAD：${facts.head}；分支：${facts.branch}`,
    `- 事实哈希：${facts.factsHash}`,
    "",
    "#### 实际变更文件（git diff 自动生成）",
    "| 文件 | 状态 | 类别 | 自动列入排除清单 |",
    "|---|---|---|---|",
    ...facts.changedFiles.map(
      (file) => `| ${file.path} | ${file.status} | ${file.changeClass} | ${file.excluded ? "是" : "否"} |`,
    ),
    "",
    "#### 证据表（state.evidence 自动渲染）",
    "| 证据ID | 类型 | 退出码 | baseline | 当前有效 | 槽位 | 指纹 |",
    "|---|---|---|---|---|---|---|",
    ...facts.evidence.map(
      (ev) =>
        `| ${ev.id} | ${ev.kind} | ${ev.exitCode} | ${ev.baseline} | ${ev.fresh} | ${ev.slot ?? "—"} | ${ev.fingerprint} |`,
    ),
    "",
    "#### 实现矩阵（自动生成）",
    facts.matrixMarkdown,
    "",
    AUTO_END,
  ];
  return lines.join("\n");
}

function stripAutoBlock(markdown: string): string {
  const start = markdown.indexOf(AUTO_START);
  if (start < 0) return markdown;
  const end = markdown.indexOf(AUTO_END, start);
  if (end < 0) return markdown;
  return `${markdown.slice(0, start)}${markdown.slice(end + AUTO_END.length)}`;
}

/** Compile the report: replace the auto block (or append one for legacy reports). */
export function compileDevReport(content: string, facts: DevFacts): string {
  const block = renderDevFactsBlock(facts);
  const start = content.indexOf(AUTO_START);
  if (start >= 0) {
    const end = content.indexOf(AUTO_END, start);
    if (end >= 0) return `${content.slice(0, start)}${block}${content.slice(end + AUTO_END.length)}`;
  }
  return `${content.trimEnd()}\n\n${block}\n`;
}

/**
 * Validate the dev report against freshly computed facts:
 *  - auto block must exist for compiled reports and equal freshly rendered facts;
 *  - every referenced EV-NNN exists in state.evidence;
 *  - actual product-source changes must be described by the author (not silently missing);
 *  - product source cannot be hidden in the exclusion list.
 */
export function validateDevReportFacts(
  markdown: string,
  state: RequirementState,
  facts?: DevFacts,
): { errors: string[]; warnings: string[] } {
  const actual = facts ?? computeDevFacts(state);
  const errors: string[] = [];
  const warnings: string[] = [];
  const start = markdown.indexOf(AUTO_START);
  if (start < 0) {
    warnings.push("dev-report 未包含自动事实区（REQ-AUTO dev-facts）；legacy 报告按旧规则校验。");
  } else {
    const end = markdown.indexOf(AUTO_END, start);
    if (end < 0) {
      errors.push("[ERR-IMPL-013] dev-report 自动事实区缺少结束标记 REQ-AUTO dev-facts:END。");
    } else {
      const expected = renderDevFactsBlock(actual);
      const current = markdown.slice(start, end + AUTO_END.length);
      if (current.trim() !== expected.trim()) {
        errors.push("[ERR-IMPL-013] dev-report 自动事实区与当前仓库/证据不一致（被手改或已过期）；请重新运行插件编译/更新后提交。");
      }
    }
  }
  // Every EV reference must exist; hand-filled EV-999 is rejected.
  const knownEvidence = new Set(state.evidence.map((ev) => ev.id));
  const referenced = new Set<string>();
  for (const match of markdown.matchAll(/\bEV-\d{3}\b/g)) referenced.add(match[0]);
  for (const id of referenced) {
    if (!knownEvidence.has(id)) {
      errors.push(`[ERR-IMPL-012] dev-report 引用了不存在的证据编号 ${id}（禁止手填不存在/伪造的证据）。`);
    }
  }
  const author = stripAutoBlock(markdown);
  // Product source changes must be mapped in the author's report.
  for (const file of actual.productSourceFiles) {
    const mentions = author.includes(file);
    if (!mentions) {
      errors.push(`[ERR-IMPL-010] dev-report 漏报实际改动的产品源码文件：${file}（请在 §1.1 设计条目映射或 §1.2 排除清单中说明）。`);
    }
  }
  for (const line of author.split(/\r?\n/)) {
    for (const file of actual.productSourceFiles) {
      if (!line.includes(file)) continue;
      if (/\|\s*排除\s*\|/.test(line) || /排除清单/.test(line) && /behavior|产品源码|源码/.test(line)) {
        errors.push(`[ERR-IMPL-011] 产品源码不能列入排除清单：${file}（排除仅限 test/build/config/docs/generated，且需理由）。`);
      }
    }
  }
  // Declared fingerprint / HEAD in author text must match current facts.
  for (const match of author.matchAll(/(?:代码指纹|codeFingerprint)\s*[:：]\s*`?([A-Za-z0-9:_-]{8,})`?/g)) {
    const declared = match[1];
    if (actual.fingerprint.code && !actual.fingerprint.code.startsWith(declared) && !declared.startsWith(actual.fingerprint.code.slice(0, 8))) {
      errors.push(`[ERR-IMPL-014] dev-report 声明的代码指纹 ${declared} 与当前指纹 ${actual.fingerprint.code.slice(0, 16)}… 不一致。`);
    }
  }
  for (const match of author.matchAll(/(?:HEAD|提交)\s*[:：]\s*`?([0-9a-f]{7,40})`?/g)) {
    const declared = match[1];
    if (actual.head && !actual.head.startsWith(declared)) {
      errors.push(`[ERR-IMPL-014] dev-report 声明的 HEAD ${declared} 与当前 HEAD ${actual.head.slice(0, 12)} 不一致。`);
    }
  }
  return { errors, warnings };
}

/** AGENTS.md ↔ agents-guide fact summary (read-only; no gate import cycle). */
export function agentsFactSummary(state: RequirementState): string {
  const guide = readArtifact(state.controlDir, state.id, "agents-guide");
  const file = path.join(state.codeDir, "AGENTS.md");
  if (!guide && !existsSync(file)) return "AGENTS.md 与 agents-guide 均未生成";
  if (!existsSync(file)) return "代码目录根缺少 AGENTS.md";
  if (!guide) return "尚未提交 agents-guide 交付件";
  try {
    const content = readFileSync(file, "utf8");
    return content.trim() === guide.trim() ? "AGENTS.md 与 agents-guide 一致" : "AGENTS.md 与 agents-guide 不一致";
  } catch {
    return "AGENTS.md 无法读取";
  }
}
