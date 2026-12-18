/**
 * TODO 84 / M8: implementation matrix (design item × required content × actual file/symbol/entry ×
 * diff evidence × TC/runtime evidence × status), derived from the DesignGraph, content-level
 * reconciliation, git diff and current evidence. Used as dev-report main body, code-review
 * navigation and testing re-check source.
 */
import type { RequirementState } from "./types.js";
import { buildStateDesignGraph } from "./contract-runtime.js";
import { reconcileDesignContent, type ContentReconcileItem } from "./implementation-reconcile.js";
import { collectChangeRecords } from "./change-fingerprint.js";
import { stateChangeClassOptions } from "./slot-matrix.js";
import { classifyChangePath } from "./change-class.js";
import { slotContextForState, evidenceFreshForSlot, slotOfEvidenceKind } from "./slot-matrix.js";
import { sha256, stableStringify } from "./util.js";
import { readArtifact } from "./store.js";
import { currentDesignRevision } from "./design-revisions.js";
import { escalationAcceptsKey } from "./escalation-match.js";
import type { DesignGraph } from "./design-graph.js";

export type MatrixStatus =
  | "complete"
  | "missing"
  | "partial"
  | "pending-runtime"
  | "deviation-approved"
  | "deviation-pending"
  | "no-code-change";

export interface ImplementationMatrixRow {
  designItem: string;
  kind: "MOD" | "IF" | "UI" | "FIELD" | "FRAME" | "ERRBRANCH" | "STATE" | "NFR_RESPONSE";
  requiredContent: string[];
  actual: Array<{ file: string; symbol?: string; entry?: string; level: string }>;
  diffEvidence: Array<{ file: string; fingerprint: string; status: string }>;
  testEvidence: Array<{ tcId?: string; wbId?: string; dtcId?: string; evidenceId?: string; kind?: string; exitCode?: number; result?: string }>;
  status: MatrixStatus;
  reasons: string[];
}

export interface ImplementationMatrix {
  rows: ImplementationMatrixRow[];
  digest: string;
  blockers: string[];
  generatedAt: string;
  designRevision: string;
  implementationInputId: string;
}

function devReportRows(state: RequirementState): Map<string, { handling: string; reason: string; replacement?: string }> {
  const out = new Map<string, { handling: string; reason: string; replacement?: string }>();
  const report = readArtifact(state.controlDir, state.id, "dev-report") ?? "";
  for (const line of report.split(/\r?\n/)) {
    if (!line.includes("|")) continue;
    const cells = line.split("|").map((cell) => cell.trim());
    if (cells.length < 5) continue;
    const itemCell = cells.find((cell) => /\b(REQ|FP|MOD|IF|FIELD|FRAME|UI|ERRBRANCH|STATE|TRANSITION|NFR)-\d+\b|\berr:/.test(cell));
    if (!itemCell) continue;
    const match = /\b(REQ|FP|MOD|IF|FIELD|FRAME|UI|NFR)-\d{3}\b/.exec(itemCell)?.[0];
    if (!match) continue;
    const handlingCell = cells.find((cell) => /处理|实现|无代码|偏差/.test(cell)) ?? "";
    if (/无代码变更|无代码变化/.test(handlingCell) || /无代码变更|无代码变化/.test(line)) {
      const stripped = handlingCell
        .replace(/^处理[:：]?\s*/, "")
        .replace(/^无代码(?:变更|变化)[:：]?\s*/, "")
        .trim();
      const explicit = /(?:理由|说明)[:：]\s*([^|]+)/.exec(line)?.[1]?.trim() ?? "";
      const reason = explicit || stripped;
      out.set(match, { handling: "no-code-change", reason });
    } else if (/偏差/.test(handlingCell) || /处理[:：]?\s*偏差/.test(line)) {
      const stripped = handlingCell
        .replace(/^处理[:：]?\s*/, "")
        .replace(/^偏差[:：]?\s*/, "")
        .trim();
      const explicit = /(?:理由|说明)[:：]\s*([^|]+)/.exec(line)?.[1]?.trim() ?? "";
      const reason = explicit || stripped;
      const replacement = /(?:替代关系|替代)[:：]?\s*([^|]+)/.exec(line)?.[1]?.trim();
      out.set(match, { handling: "deviation", reason, ...(replacement ? { replacement } : {}) });
    }
  }
  return out;
}

function itemStatus(
  state: RequirementState,
  item: ContentReconcileItem,
  declaredFiles: string[],
  changedFiles: Set<string>,
  mappings: Map<string, { handling: string; reason: string; replacement?: string }>,
): { status: MatrixStatus; reasons: string[] } {
  const mapping = mappings.get(item.entryId);
  if (mapping?.handling === "no-code-change") {
    const touched = declaredFiles.filter((file) => changedFiles.has(file));
    if (!mapping.reason || mapping.reason.length < 4) {
      return { status: "partial", reasons: [`[ERR-IMPL-043] ${item.entryId} 声明无代码变更但缺少理由。`] };
    }
    if (touched.length > 0) {
      return { status: "partial", reasons: [`[ERR-IMPL-043] ${item.entryId} 声明无代码变更但 diff 修改了其声明文件：${touched.join("、")}。`] };
    }
    return { status: "no-code-change", reasons: [`无代码变更：${mapping.reason}`] };
  }
  const approved = (state.designDeviations ?? []).some(
    (deviation) => deviation.designItem === item.entryId && deviation.approved,
  );
  if (mapping?.handling === "deviation") {
    return {
      status: approved ? "deviation-approved" : "deviation-pending",
      reasons: [
        `${approved ? "偏差已批准" : "偏差待评审批准"}：${mapping.reason || "（未填写理由）"}${mapping.replacement ? `；替代关系：${mapping.replacement}` : ""}`,
      ],
    };
  }
  if (item.status === "missing") return { status: "missing", reasons: item.reasons };
  if (item.status === "partial") return { status: "partial", reasons: item.reasons };
  if (item.status === "complete") return { status: "complete", reasons: item.reasons };
  // Static verification only: runtime/test evidence still required.
  return { status: "pending-runtime", reasons: item.reasons };
}

export function buildImplementationMatrix(
  state: RequirementState,
  graph?: DesignGraph,
): ImplementationMatrix {
  const designGraph = graph ?? buildStateDesignGraph(state);
  const reconcile = reconcileDesignContent(state, designGraph);
  const mappings = devReportRows(state);
  const options = stateChangeClassOptions(state);
  const records = state.baseCommit ? collectChangeRecords(state.codeDir, state.baseCommit) : [];
  const changedFiles = new Set(records.map((record) => record.path.replace(/\\/g, "/")));
  const changedStatus = new Map(records.map((record) => [record.path.replace(/\\/g, "/"), record.status ?? "M"]));
  const slotCtx = slotContextForState(state);
  const behaviorFp = slotCtx.current.behavior ?? slotCtx.codeFingerprint ?? state.codeFingerprint ?? "";
  const declaredByEntry = new Map<string, string[]>();
  for (const entry of designGraph.registry?.entries ?? []) {
    const files = new Set<string>();
    for (const [key, value] of Object.entries(entry.row ?? {})) {
      if (!/文件|路径/.test(key)) continue;
      for (const token of String(value ?? "").split(/[,\s、;|]+/)) {
        const cleaned = token.replace(/`/g, "").trim();
        if (cleaned && (/[\/\\]/.test(cleaned) || /\.\w+$/.test(cleaned))) files.add(cleaned.replace(/\\/g, "/"));
      }
    }
    declaredByEntry.set(entry.id, [...files]);
  }
  const currentEvidence = state.evidence
    .filter((ev) => !ev.baseline && ev.exitCode === 0)
    .filter((ev) => {
      try {
        const slot = slotOfEvidenceKind(ev.kind, ev.scope);
        return evidenceFreshForSlot(ev, slot, slotCtx).fresh;
      } catch {
        return false;
      }
    })
    .slice(-20);
  const rows: ImplementationMatrixRow[] = [];
  for (const item of reconcile.items) {
    const { status, reasons } = itemStatus(
      state,
      item,
      declaredByEntry.get(item.entryId) ?? item.actual.map((entry) => entry.file),
      changedFiles,
      mappings,
    );
    const files = [...new Set(item.actual.map((entry) => entry.file))];
    rows.push({
      designItem: item.entryId,
      kind: item.kind,
      requiredContent: item.expected,
      actual: item.actual.map((entry) => ({
        file: entry.file,
        ...(entry.symbol ? { symbol: entry.symbol } : {}),
        ...(entry.symbol ? { entry: entry.symbol } : {}),
        level: entry.level,
      })),
      diffEvidence: files.map((file) => ({
        file,
        fingerprint: behaviorFp,
        status: changedStatus.get(file) ?? "unchanged",
      })),
      testEvidence: currentEvidence.map((ev) => ({
        ...(ev.targets?.find((target) => /^TC-\d{3}$/.test(target)) ? { tcId: ev.targets.find((target) => /^TC-\d{3}$/.test(target)) } : {}),
        evidenceId: ev.id,
        kind: ev.kind,
        exitCode: ev.exitCode,
        result: "pass",
      })),
      status,
      reasons,
    });
  }
  // NFR response rows (static only; NFR evidence is tracked by the NFR gate).
  for (const node of designGraph.nodes.filter((entry) => entry.kind === "NFR")) {
    rows.push({
      designItem: node.id,
      kind: "NFR_RESPONSE",
      requiredContent: [node.title ?? node.id],
      actual: [],
      diffEvidence: [],
      testEvidence: currentEvidence
        .filter((ev) => ev.kind === "nfr")
        .map((ev) => ({ evidenceId: ev.id, kind: ev.kind, exitCode: ev.exitCode, result: "pass" })),
      status: "pending-runtime",
      reasons: ["NFR 响应由 NFR 证据门禁核验（待运行证据）。"],
    });
  }
  const digest = `sha256:${sha256(stableStringify(rows))}`;
  const matrix: ImplementationMatrix = {
    rows,
    digest,
    blockers: [],
    generatedAt: new Date().toISOString(),
    designRevision: currentDesignRevision(state).revision?.id ?? state.activeDesignRevision ?? "",
    implementationInputId: state.activeImplementationInput ?? "",
  };
  matrix.blockers = implementationMatrixBlockers(state, matrix);
  return matrix;
}

export function implementationMatrixBlockers(
  state: RequirementState,
  matrix: ImplementationMatrix,
): string[] {
  const blockers: string[] = [];
  const acceptedDeviation = (item: string): boolean =>
    (state.escalations ?? []).some(
      (escalation) =>
        escalation.status === "resolved" &&
        (escalationAcceptsKey(escalation, `deviation:${item}`) || escalationAcceptsKey(escalation, `no-code-change:${item}`)),
    );
  for (const row of matrix.rows) {
    if (row.kind === "NFR_RESPONSE") continue;
    if (row.status === "missing" || row.status === "partial") {
      if (!acceptedDeviation(row.designItem)) {
        blockers.push(
          `[ERR-IMPL-021] 实现矩阵 ${row.designItem}（${row.kind}）状态=${row.status}：${row.reasons.slice(0, 2).join("；") || "实现内容缺失/不一致"}。`,
        );
      }
      continue;
    }
    if (row.status === "deviation-pending") {
      if (state.stage === "code_review" || state.stage === "testing" || state.stage === "ga_analysis") {
        blockers.push(
          `[ERR-IMPL-042] 实现矩阵 ${row.designItem} 偏离待评审批准（缺 code_review 的 implementationDeviations 批准或真人接受）：${row.reasons.join("；")}。`,
        );
      }
      continue;
    }
    if (row.status === "pending-runtime") {
      if (state.stage === "testing" || state.stage === "ga_analysis") {
        blockers.push(
          `[ERR-IMPL-021] 实现矩阵 ${row.designItem}（${row.kind}）仍为 pending-runtime：testing/GA 前必须有通过的 TC/运行证据（M4 逐 UI 元素 / M6 契约三端）或已批准偏离/无代码变更。`,
        );
      }
      continue;
    }
    if (row.status === "deviation-approved") continue;
  }
  return blockers;
}

/** Markdown render of the matrix (deterministic excluding generatedAt). */
export function renderImplementationMatrix(matrix: ImplementationMatrix): string {
  const lines = [
    "| 设计条目 | 必须实现的内容 | 实际文件/符号/入口 | diff 证据 | TC/运行证据 | 状态 |",
    "|---|---|---|---|---|---|",
  ];
  for (const row of matrix.rows) {
    const actual = row.actual.map((entry) => `${entry.file}${entry.symbol ? `#${entry.symbol}` : ""}（${entry.level}）`).join("; ") || "—";
    const diff = row.diffEvidence.map((entry) => `${entry.file}:${entry.fingerprint.slice(0, 12)}`).join("; ") || "—";
    const tests = row.testEvidence
      .slice(0, 5)
      .map((entry) => `${entry.tcId ?? ""}${entry.evidenceId ?? ""}${entry.kind ? `(${entry.kind})` : ""}`)
      .filter(Boolean)
      .join("; ") || "—";
    lines.push(
      `| ${row.designItem} | ${row.requiredContent.join("; ").replace(/\|/g, "\\|") || "—"} | ${actual.replace(/\|/g, "\\|")} | ${diff.replace(/\|/g, "\\|")} | ${tests.replace(/\|/g, "\\|")} | ${row.status} |`,
    );
  }
  lines.push("", `- 矩阵 digest：${matrix.digest}；设计版本：${matrix.designRevision || "—"}；实现轮次：${matrix.implementationInputId || "—"}`);
  return lines.join("\n");
}
