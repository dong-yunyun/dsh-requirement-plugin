/**
 * Auto-rendered defect regression report section (TODO 17 / F8).
 *
 * The §9 section is generated one-way from `state.defects` + `state.evidence` (+ batches). It
 * carries a content hash and a render hash; testing gates and review material use the exact same
 * rendering (`renderDefectRegressionSection`). New defects/evidence change the render hash and
 * invalidate validation caches even when the report file on disk is unchanged.
 */
import type { Defect, Evidence, RequirementState } from "./types.js";
import { sha256 } from "./util.js";

export interface RenderedDefectSection {
  markdown: string;
  renderHash: string;
  contentHash: string;
  version: number;
  section: string;
}

const HEADING = "## 9. 回归验证（缺陷回归，自动渲染）";
const MARKER_PREFIX = "<!-- defect-regression:auto";

function esc(value: unknown): string {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n+/g, " ").trim();
}

function evidenceEvidenceOf(state: RequirementState, defect: Defect): {
  local?: Evidence;
  global?: Evidence;
  nfr: Evidence[];
  red: Evidence[];
} {
  const related = (state.evidence ?? []).filter(
    (evidence) =>
      !evidence.baseline &&
      (evidence.defectId === defect.id || (evidence.defectIds ?? []).includes(defect.id)),
  );
  const byTime = [...related].sort((a, b) => a.at.localeCompare(b.at));
  const local = byTime.filter((evidence) => evidence.kind === "targeted" || evidence.scope === "targeted").at(-1);
  const global = byTime
    .filter((evidence) => evidence.kind === "functional" || evidence.kind === "test" || evidence.scope === "global")
    .at(-1);
  const nfr = byTime.filter((evidence) => evidence.kind === "nfr");
  const red = byTime.filter((evidence) => evidence.phase === "pre-fix");
  return {
    ...(local ? { local } : {}),
    ...(global ? { global } : {}),
    nfr,
    red,
  };
}

/** Build the deterministic §9 section content (body without marker) for the current state. */
export function renderDefectRegressionBody(state: RequirementState): string {
  const defects = [...(state.defects ?? [])].sort((a, b) => a.id.localeCompare(b.id));
  const lines: string[] = [
    HEADING,
    "",
    "> 本节由插件从 state.defects + state.evidence（+ 批次）单向自动生成，带内容摘要/版本，禁止手改；testing 门禁与评审使用同一渲染结果。",
    "",
  ];
  if (defects.length === 0) {
    lines.push("无。", "");
  } else {
    lines.push(
      "| 缺陷 | 影响面（local/global） | affected NFR-ID（测试确认） | 局部证据（targeted） | 全局证据（每轮一次） | NFR 证据（基线/修复后/预算/环境） | red-green（复现TC/红灯EV/修复前指纹/绿灯EV/例外与确认） | 说明 |",
      "|---|---|---|---|---|---|---|---|",
    );
    for (const defect of defects) {
      const evidence = evidenceEvidenceOf(state, defect);
      const nfrIds = (defect.nfrScope?.affectedNfrIds ?? defect.affectedNfrIds ?? []).join("、") || "—";
      const local = evidence.local ? `${evidence.local.id}（exit=${evidence.local.exitCode}）` : "—";
      const global = evidence.global
        ? `${evidence.global.id}（exit=${evidence.global.exitCode}${evidence.global.batchId ? `，批次 ${evidence.global.batchId}` : ""}）`
        : "—";
      const nfrText = evidence.nfr.length
        ? evidence.nfr.map((item) => `${item.id}（${item.phase ?? "after"}，exit=${item.exitCode}）`).join("；")
        : "—";
      const redGreen = defect.redGreen
        ? `TC=${defect.redGreen.reproTcId}；红灯 ${defect.redGreen.preFixEvidenceId}（${defect.redGreen.preFixFingerprint.slice(0, 10)}）`
        : defect.redGreenException
          ? `例外：${esc(defect.redGreenException.reason)}（确认人 ${defect.redGreenException.confirmedBy}）`
          : "—";
      const note = [
        defect.title,
        `status=${defect.status}`,
        defect.batchId ? `batch=${defect.batchId}` : "",
        defect.localVerifiedAt ? `局部已验证@${defect.localVerifiedAt}` : "",
        defect.batchGlobalVerifiedAt ? `批次全局完成@${defect.batchGlobalVerifiedAt}` : "",
        defect.impactSuggestion ? `建议影响面=${defect.impactSuggestion.suggestedScope}` : "",
      ]
        .filter(Boolean)
        .join("；");
      lines.push(
        `| ${defect.id} | ${defect.impactScope ?? "global"} | ${nfrIds} | ${local} | ${global} | ${nfrText} | ${redGreen} | ${esc(note)} |`,
      );
    }
    lines.push("");
  }
  const evidence = [...(state.evidence ?? [])]
    .filter((item) => !item.baseline)
    .sort((a, b) => a.id.localeCompare(b.id));
  lines.push(
    "### 9.1 证据汇总（缺陷回归，自动渲染）",
    "",
    evidence.length
      ? "| 证据 | 类型 | 范围 | 退出码 | 指纹 | 缺陷 | 批次 | 覆盖缺陷 | 时间 |"
      : "无。",
  );
  if (evidence.length) {
    lines.push("|---|---|---|---|---|---|---|---|---|");
    for (const item of evidence) {
      lines.push(
        `| ${item.id} | ${esc(item.kind)} | ${esc(item.scope ?? "—")} | ${item.exitCode} | ${item.fingerprint.slice(0, 10)} | ${esc(item.defectId ?? "—")} | ${esc(item.batchId ?? "—")} | ${esc((item.coveredDefects ?? []).join("、") || "—")} | ${esc(item.at)} |`,
      );
    }
  }
  lines.push("");
  return lines.join("\n");
}

export function computeDefectRenderHash(state: RequirementState): string {
  return sha256(renderDefectRegressionBody(state));
}

/** Render the §9 section with its auto marker (content hash + render hash + version). */
export function renderDefectRegressionSection(state: RequirementState): RenderedDefectSection {
  const body = renderDefectRegressionBody(state);
  const contentHash = sha256(body);
  const renderHash = contentHash;
  const version = state.defectReportVersion ?? 1;
  const marker = `${MARKER_PREFIX} version=${version} renderHash=${renderHash} contentHash=${contentHash} -->`;
  const [heading, ...rest] = body.split("\n");
  const section = [heading, marker, ...rest].join("\n").trimEnd() + "\n";
  return { markdown: section, renderHash, contentHash, version, section };
}

/** Extract the §9 section from a report (heading containing 缺陷回归验证 until the next `## `). */
export function extractDefectRegressionSection(report: string): { text: string; start: number; end: number } | undefined {
  const lines = report.split("\n");
  let start = -1;
  let end = report.length;
  let offset = 0;
  const startIndexes: Array<{ offset: number }> = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const lineStart = offset;
    offset += line.length + 1;
    if (/^##\s+9\./.test(line) && /回归验证/.test(line)) {
      start = lineStart;
      startIndexes.push({ offset: lineStart });
    } else if (start >= 0 && /^##\s+/.test(line)) {
      end = lineStart;
      break;
    }
  }
  if (start < 0) return undefined;
  return { text: report.slice(start, end).trimEnd() + "\n", start, end };
}

/** Parse the auto marker (version/renderHash/contentHash) from a §9 section, if present. */
export function parseDefectSectionMarker(section: string): {
  version?: number;
  renderHash?: string;
  contentHash?: string;
} | undefined {
  const match = /<!-- defect-regression:auto([^>]*)-->/.exec(section);
  if (!match) return undefined;
  const attrs = match[1];
  const version = /version=(\d+)/.exec(attrs)?.[1];
  const renderHash = /renderHash=([a-f0-9]+)/i.exec(attrs)?.[1];
  const contentHash = /contentHash=([a-f0-9]+)/i.exec(attrs)?.[1];
  return {
    ...(version ? { version: Number(version) } : {}),
    ...(renderHash ? { renderHash } : {}),
    ...(contentHash ? { contentHash } : {}),
  };
}

/** Replace (or append) the §9 section with the current auto-rendered content. */
export function applyDefectRegressionSection(
  report: string,
  state: RequirementState,
): { markdown: string; rendered: RenderedDefectSection } {
  const rendered = renderDefectRegressionSection(state);
  const existing = extractDefectRegressionSection(report);
  if (existing) {
    const before = report.slice(0, existing.start);
    const after = report.slice(existing.end);
    return {
      markdown: `${before}${rendered.section}${after ? `\n${after.replace(/^\n+/, "")}` : ""}`.trimEnd() + "\n",
      rendered,
    };
  }
  return {
    markdown: `${report.trimEnd()}\n\n${rendered.section}`.trimEnd() + "\n",
    rendered,
  };
}

/** Test-report validators/gates use this view so §9 always matches the state rendering. */
export function effectiveTestReportForState(report: string, state: RequirementState): string {
  if (!report) return report;
  return applyDefectRegressionSection(report, state).markdown;
}

/**
 * Auto-section integrity blockers (F8): a hand-edited auto section has a contentHash mismatch;
 * a state change simply changes renderHash and is allowed (gate/review re-render from state).
 */
export function defectSectionIntegrityBlockers(state: RequirementState, report: string): string[] {
  const blockers: string[] = [];
  const existing = extractDefectRegressionSection(report);
  if (!existing) return blockers;
  const marker = parseDefectSectionMarker(existing.text);
  if (!marker) return blockers;
  const body = existing.text
    .split("\n")
    .filter((line) => !line.trim().startsWith(MARKER_PREFIX))
    .join("\n")
    .trimEnd();
  const contentHash = sha256(`${body}\n`);
  if (marker.contentHash && marker.contentHash !== contentHash) {
    blockers.push(
      `[ERR-ART-023] 测试报告 §9「缺陷回归验证」为自动生成章节，内容与声明摘要不一致（疑似手改）；请由插件重新渲染（禁止手改自动区）。`,
    );
  }
  return blockers;
}

/** Sync the state's report render hash/version; version increments only on semantic change. */
export function syncDefectReportState(state: RequirementState): void {
  if (state.workflowVersion !== 2) return;
  const renderHash = computeDefectRenderHash(state);
  if (state.defectReportRenderHash === renderHash) return;
  state.defectReportRenderHash = renderHash;
  state.defectReportVersion = (state.defectReportVersion ?? 0) + 1;
}
