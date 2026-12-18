/**
 * Real-entry UI smoke evidence: protocol, log parser and the gate checks shared by every stage
 * that must not let a UI/front-end delivery advance on static source assertions alone.
 *
 * Log protocol (written into the templates, README and role briefs):
 *   SMOKE_HTTP_OK url=<url> status=200 mime=<mime>
 *   SMOKE_ASSET_OK url=<asset> status=200 mime=<mime> bytes=<n>      (one per referenced asset)
 *   SMOKE_ASSETS_OK count=<n>                                        (must equal asset lines)
 *   SMOKE_BROWSER_OK viewport=1280x800 interaction=<action>          (headless browser render +
 *                                                                     at least one key interaction)
 *
 * When no browser is available the first two layers must still run; the rendering risk must be
 * explicitly accepted by a resolved human escalation whose `acceptedItems` includes `smoke:browser`.
 */
import path from "node:path";
import type { RequirementState, Stage } from "./types.js";
import { buildDesignRegistry } from "./design-registry.js";
import { changedFiles, isGitRepo } from "./git.js";
import { evidenceFreshForSlot, slotContextForState } from "./slot-matrix.js";
import { readArtifact, requirementDir } from "./store.js";
import { executionMode } from "./util.js";
import { isUiRequirement } from "./ui-design.js";
import { escalationAcceptsKey } from "./escalation-match.js";
import { issue, pushIssue, type IssueMeta, type ValidationIssue } from "./issues.js";
import { getProtocol, protocolRules } from "./protocol-registry.js";
import { sectionModeForState, withSectionMode } from "./section-matcher.js";
import { PathError, resolveInside } from "./paths.js";
import { readEvidenceLog } from "./archive.js";
import { redactSecrets } from "./redact.js";
import {
  analyzeUiAssertions,
  extractSmokeHtml,
  normalizeSmokeUrl,
  parseUiAssertionLine,
  recomputeHtmlAssets,
  type SmokeUiAssertion,
} from "./smoke-html.js";
import { uiMappingRows } from "./ui-design.js";

export const SMOKE_BROWSER_ACCEPT_ITEM = "smoke:browser";

/** Stages that require real-entry smoke evidence before advancing. */
export const SMOKE_GATE_STAGES: Stage[] = [
  "development",
  "code_review",
  "test_code_review",
  "testing",
  "ga_analysis",
];

export interface SmokeLogAnalysis {
  ok: boolean;
  hasBrowser: boolean;
  errors: string[];
  /** Structured protocol violations (ERR-SMOKE-*), parallel to `errors`. */
  issues: ValidationIssue[];
  /** TODO 85/M4: HTML recomputation and per-UI-element assertion summary. */
  pageUrl?: string;
  htmlHash?: string;
  htmlBytes?: number;
  assetsRecomputed?: string[];
  assetsAsserted?: string[];
  uiAssertions?: SmokeUiAssertion[];
  viewport?: { width: number; height: number };
  interactions?: string[];
}

interface SmokeRules {
  markers: { http: string; asset: string; summary: string; browser: string };
  outputSections: string[];
  http: { statusValue: string };
  asset: { statusValue: string; bytesMin: number };
  summary: { countEqualsAssetLines: boolean };
  browser: {
    viewport: { width: number; height: number; fractionSeparators: string[] };
    interactionMinChars: number;
  };
}

const SMOKE_RULES = protocolRules<SmokeRules>("smoke.log");

function markerPattern(marker: string): RegExp {
  return new RegExp(`\\b${marker}\\b`);
}

function outputHeaderPattern(): RegExp {
  const sections = (SMOKE_RULES.outputSections ?? ["stdout", "stderr"]).join("|");
  return new RegExp(`^## (?:${sections})\\s*$`);
}

function viewportPattern(): RegExp {
  const { width, height, fractionSeparators } = SMOKE_RULES.browser.viewport;
  const separators = (fractionSeparators ?? ["x", "×"]).map((sep) => sep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("");
  return new RegExp(`viewport\\s*=\\s*${width}\\s*[${separators}]\\s*${height}`, "i");
}

/** First valid example line for a marker (single source: protocol registry examples). */
function validExampleLine(marker: string): string {
  const examples = getProtocol("smoke.log")?.examples.valid ?? [];
  for (const example of examples) {
    const line = example.text.split("\n").find((item) => item.startsWith(marker));
    if (line) return line;
  }
  return marker;
}

function lineValue(line: string, key: string): string {
  const match = new RegExp(`\\b${key}\\s*=\\s*([^\\s]+)`, "i").exec(line);
  return (match?.[1] ?? "").trim();
}

/**
 * Only the command's actual output counts: the evidence log header repeats the command line, so a
 * command containing marker text must not satisfy its own assertions. When the standard
 * `## stdout` / `## stderr` blocks are present, markers are read from those blocks only.
 */
function outputPortionLines(text: string): Array<{ line: string; lineNo: number }> {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const header = outputHeaderPattern();
  if (!lines.some((line) => header.test(line))) {
    return lines.map((line, index) => ({ line, lineNo: index + 1 }));
  }
  const kept: Array<{ line: string; lineNo: number }> = [];
  let inOutput = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (header.test(line)) {
      inOutput = true;
      continue;
    }
    if (/^##\s+/.test(line)) {
      inOutput = false;
      continue;
    }
    if (inOutput) kept.push({ line, lineNo: index + 1 });
  }
  return kept;
}

/** Parse one smoke evidence log and report every protocol violation deterministically. */
export function analyzeSmokeLog(text: string): SmokeLogAnalysis {
  const sink: { errors: string[]; warnings: string[]; issues: ValidationIssue[] } = {
    errors: [],
    warnings: [],
    issues: [],
  };
  const markers = SMOKE_RULES.markers;
  const validLines = {
    http: validExampleLine(markers.http),
    asset: validExampleLine(markers.asset),
    summary: validExampleLine(markers.summary),
    browser: validExampleLine(markers.browser),
  };
  const rawText = text.replace(/\r\n/g, "\n");
  const lowerMarkers = [markers.http, markers.asset, markers.summary, markers.browser]
    .map((marker) => marker.toLowerCase())
    .filter((marker) => new RegExp(`\\b${marker}\\b`).test(rawText));
  const headerOnly =
    rawText !== outputPortionLines(text).map((entry) => entry.line).join("\n") &&
    [markers.http, markers.asset, markers.summary].some((marker) => markerPattern(marker).test(rawText));
  const missingRule = (): string =>
    lowerMarkers.length > 0 ? "smoke.marker.case" : headerOnly ? "smoke.output.section" : "";
  const add = (
    code: Parameters<typeof issue>[0],
    params?: Record<string, string | number>,
    meta?: IssueMeta,
  ): void => {
    pushIssue(sink, code, params, "smoke 日志", {
      protocol: "smoke.log",
      protocolVersion: "1.0",
      ...(meta ?? {}),
    });
  };
  const lineLocation = (lineNo: number): string => `smoke.log:L${lineNo}`;
  const errors = sink.errors;
  const output = outputPortionLines(text);
  const lines = output.map((entry) => entry.line);
  const lineNumbers = new Map<string, number>();
  for (const entry of output) {
    if (!lineNumbers.has(entry.line)) lineNumbers.set(entry.line, entry.lineNo);
  }
  const locationOf = (line: string): string => lineLocation(lineNumbers.get(line) ?? 0);

  const httpLines = lines.filter((line) => markerPattern(markers.http).test(line));
  if (httpLines.length === 0) {
    add("ERR-SMOKE-010", undefined, {
      rule: missingRule() || "smoke.http.missing",
      expected: `至少一行 ${markers.http}`,
      received: "(未找到)",
      fixExample: validLines.http,
    });
  }
  for (const line of httpLines) {
    const status = lineValue(line, "status");
    const mime = lineValue(line, "mime");
    const excerpt = redactSecrets(line.trim().slice(0, 120));
    if (status !== SMOKE_RULES.http.statusValue) {
      add(
        "ERR-SMOKE-011",
        { line: excerpt },
        {
          rule: "smoke.http.status",
          location: locationOf(line),
          expected: `status=${SMOKE_RULES.http.statusValue}（字段值不得带引号）`,
          received: status || "(缺失)",
          fixExample: validLines.http,
        },
      );
    }
    if (!mime) {
      add(
        "ERR-SMOKE-012",
        { line: excerpt },
        {
          rule: "smoke.http.mime",
          location: locationOf(line),
          expected: "mime=<非空 MIME 类型>",
          received: "(缺失)",
          fixExample: validLines.http,
        },
      );
    }
  }

  const assetLines = lines.filter((line) => markerPattern(markers.asset).test(line));
  const summaryLines = lines.filter((line) => markerPattern(markers.summary).test(line));
  if (summaryLines.length === 0) {
    add("ERR-SMOKE-013", undefined, {
      rule: missingRule() || "smoke.summary.missing",
      expected: `至少一行 ${markers.summary}`,
      received: "(未找到)",
      fixExample: validLines.summary,
    });
  }
  // TODO 38 (E9): an inline-only page has no external assets and explicitly reports
  // `SMOKE_ASSETS_OK count=0`; that is valid (the browser layer is still required by the gate).
  const zeroSummary = summaryLines.some((line) => lineValue(line, "count") === "0");
  if (assetLines.length === 0 && !zeroSummary) {
    add("ERR-SMOKE-014", undefined, {
      rule: missingRule() || "smoke.asset.missing",
      expected: `至少一行 ${markers.asset}，或页面无外部资源时显式 ${markers.summary} count=0`,
      received: "(未找到)",
      fixExample: validLines.asset,
    });
  }
  for (const line of assetLines) {
    const status = lineValue(line, "status");
    const mime = lineValue(line, "mime");
    const bytesRaw = lineValue(line, "bytes");
    const bytes = Number.parseInt(bytesRaw, 10);
    const excerpt = redactSecrets(line.trim().slice(0, 120));
    if (status !== SMOKE_RULES.asset.statusValue) {
      add(
        "ERR-SMOKE-015",
        { line: excerpt },
        {
          rule: "smoke.asset.status",
          location: locationOf(line),
          expected: `status=${SMOKE_RULES.asset.statusValue}`,
          received: status || "(缺失)",
          fixExample: validLines.asset,
        },
      );
    }
    if (!mime) {
      add(
        "ERR-SMOKE-016",
        { line: excerpt },
        {
          rule: "smoke.asset.mime",
          location: locationOf(line),
          expected: "mime=<非空 MIME 类型>",
          received: "(缺失)",
          fixExample: validLines.asset,
        },
      );
    }
    if (!Number.isFinite(bytes) || bytes < (SMOKE_RULES.asset.bytesMin ?? 1)) {
      add(
        "ERR-SMOKE-017",
        { line: excerpt },
        {
          rule: "smoke.asset.bytes",
          location: locationOf(line),
          expected: `bytes=<整数 ≥ ${SMOKE_RULES.asset.bytesMin ?? 1}>`,
          received: bytesRaw || "(缺失)",
          fixExample: validLines.asset,
        },
      );
    }
  }
  for (const line of summaryLines) {
    const count = Number.parseInt(lineValue(line, "count"), 10);
    const excerpt = redactSecrets(line.trim().slice(0, 120));
    if (!Number.isFinite(count)) {
      add(
        "ERR-SMOKE-018",
        { line: excerpt },
        {
          rule: "smoke.summary.count",
          location: locationOf(line),
          expected: "count=<n>",
          received: "(缺失)",
          fixExample: validLines.summary,
        },
      );
    } else if (SMOKE_RULES.summary.countEqualsAssetLines && count !== assetLines.length) {
      add(
        "ERR-SMOKE-019",
        { count, lines: assetLines.length },
        {
          rule: "smoke.summary.count",
          location: locationOf(line),
          expected: `count=${assetLines.length}（与 ${markers.asset} 明细行数一致）`,
          received: `count=${count}`,
          fixExample: validLines.summary,
        },
      );
    }
  }

  // TODO 85/M4: HTML-captured asset recomputation (only when the log carries a captured page).
  const pageUrl = lineValue(httpLines[0] ?? "", "url") || "/";
  const htmlExtraction = extractSmokeHtml(text);
  const assetsAsserted = assetLines
    .map((line) => normalizeSmokeUrl(lineValue(line, "url"), pageUrl) ?? lineValue(line, "url"))
    .filter(Boolean)
    .sort();
  let assetsRecomputed: string[] | undefined;
  if (htmlExtraction.html !== undefined) {
    for (const error of htmlExtraction.errors) {
      errors.push(error);
      sink.issues.push(
        issue("ERR-SMOKE-034", { base: error }, "smoke 日志", { protocol: "smoke.log", protocolVersion: "1.0" }),
      );
    }
    if (htmlExtraction.htmlHash && htmlExtraction.errors.length === 0) {
      const recomputed = recomputeHtmlAssets(htmlExtraction.html, pageUrl);
      assetsRecomputed = recomputed;
      const missing = recomputed.filter((url) => !assetsAsserted.includes(url));
      if (missing.length > 0) {
        const message = `[ERR-SMOKE-049] 捕获 HTML 引用的资源未在 SMOKE_ASSET_OK 中断言：${missing.join("、")}`;
        errors.push(message);
        sink.issues.push(
          issue("ERR-SMOKE-034", { base: message }, "smoke 日志", { protocol: "smoke.log", protocolVersion: "1.0" }),
        );
      }
      for (const line of summaryLines) {
        const count = Number.parseInt(lineValue(line, "count"), 10);
        if (Number.isFinite(count) && count !== recomputed.length) {
          const message = `[ERR-SMOKE-049] SMOKE_ASSETS_OK count=${count} 与捕获 HTML 重算的应请求资源数 ${recomputed.length} 不一致。`;
          errors.push(message);
          sink.issues.push(
            issue("ERR-SMOKE-034", { base: message }, "smoke 日志", { protocol: "smoke.log", protocolVersion: "1.0" }),
          );
        }
      }
    }
  }

  // TODO 85/M4: per-UI-element assertions (`SMOKE_UI_OK` / `SMOKE_UI_NEG`).
  const uiAssertions: SmokeUiAssertion[] = [];
  for (let index = 0; index < output.length; index += 1) {
    const entry = output[index];
    if (!/^\s*SMOKE_UI_(OK|NEG)\b/.test(entry.line)) continue;
    const parsed = parseUiAssertionLine(entry.line, entry.lineNo);
    if (parsed.error) {
      errors.push(parsed.error);
      sink.issues.push(
        issue("ERR-SMOKE-034", { base: parsed.error }, locationOf(entry.line), { protocol: "smoke.log", protocolVersion: "1.0" }),
      );
    }
    if (parsed.assertion) uiAssertions.push(parsed.assertion);
  }

  const browserLines = lines.filter((line) => markerPattern(markers.browser).test(line));
  const viewportRe = viewportPattern();
  const viewport = {
    width: SMOKE_RULES.browser.viewport.width,
    height: SMOKE_RULES.browser.viewport.height,
  };
  const interactions: string[] = [];
  let validBrowser = 0;
  for (const line of browserLines) {
    const viewportOk = viewportRe.test(line);
    const interaction = /\binteraction\s*=\s*(\S.*)$/i.exec(line)?.[1]?.trim() ?? "";
    const excerpt = redactSecrets(line.trim().slice(0, 120));
    if (!viewportOk) {
      add(
        "ERR-SMOKE-020",
        { line: excerpt },
        {
          rule: "smoke.browser.viewport",
          location: locationOf(line),
          expected: `viewport=${SMOKE_RULES.browser.viewport.width}x${SMOKE_RULES.browser.viewport.height}`,
          received: lineValue(line, "viewport") || "(缺失)",
          fixExample: validLines.browser,
        },
      );
    }
    if (interaction.length < (SMOKE_RULES.browser.interactionMinChars ?? 2)) {
      add(
        "ERR-SMOKE-021",
        { line: excerpt },
        {
          rule: "smoke.browser.interaction",
          location: locationOf(line),
          expected: `interaction=<至少 ${SMOKE_RULES.browser.interactionMinChars ?? 2} 个字符的动作>`,
          received: interaction || "(缺失)",
          fixExample: validLines.browser,
        },
      );
    }
    if (viewportOk && interaction.length >= (SMOKE_RULES.browser.interactionMinChars ?? 2)) {
      validBrowser += 1;
      interactions.push(interaction);
    }
  }
  // UI assertions must cover the browser interaction (not just an unrelated button click).
  if (uiAssertions.length > 0) {
    const passing = uiAssertions.filter((item) => item.result === "ok");
    for (const interaction of interactions) {
      const norm = interaction.toLowerCase();
      const matched = passing.some((item) => {
        const action = item.action.toLowerCase();
        const state = item.state.toLowerCase();
        const selector = item.selector.toLowerCase();
        return norm.includes(action) || norm.includes(state) || norm.includes(selector);
      });
      if (!matched) {
        const message = `[ERR-SMOKE-050] SMOKE_BROWSER_OK interaction=${interaction} 未对应任何通过的 SMOKE_UI_OK 断言（不能只点无关按钮）。`;
        errors.push(message);
      }
    }
  }

  return {
    ok: errors.length === 0,
    hasBrowser: validBrowser > 0,
    errors,
    issues: sink.issues,
    ...(pageUrl ? { pageUrl } : {}),
    ...(htmlExtraction.htmlHash ? { htmlHash: htmlExtraction.htmlHash } : {}),
    ...(htmlExtraction.htmlBytes !== undefined ? { htmlBytes: htmlExtraction.htmlBytes } : {}),
    ...(assetsRecomputed ? { assetsRecomputed } : {}),
    assetsAsserted,
    ...(uiAssertions.length > 0 ? { uiAssertions } : {}),
    viewport,
    interactions,
  };
}

/**
 * Extended analysis against the design's UI mapping rows and the requirement's strict mode.
 * When `enforced` (state.smokeUiMode === "enforced" or the log carries M4 markers), captured HTML
 * and per-UI assertions are mandatory; legacy requirements keep the old protocol.
 */
export function analyzeSmokeLogForDesign(
  text: string,
  options: { enforced?: boolean; uiRows?: Array<import("./ui-design.js").UiMappingRow> } = {},
): SmokeLogAnalysis {
  const base = analyzeSmokeLog(text);
  const errors = [...base.errors];
  const issues = [...base.issues];
  const push = (message: string) => {
    errors.push(message);
    issues.push(issue("ERR-SMOKE-034", { base: message }, "smoke 日志", { protocol: "smoke.log", protocolVersion: "1.0" }));
  };
  const hasHtml = base.htmlHash !== undefined;
  const hasUi = (base.uiAssertions?.length ?? 0) > 0;
  if (options.enforced) {
    if (!hasHtml && !/SMOKE_PAGE_HTML_BEGIN/.test(text)) {
      push("[ERR-SMOKE-040] 需要捕获页面 HTML（SMOKE_PAGE_HTML_BEGIN/END）以重算应请求资源。");
    }
    const rows = (options.uiRows ?? []).filter((row) => /^UI-\d{3}$/.test(row.id));
    if (rows.length > 0 && !hasUi) {
      push(`[ERR-SMOKE-044] 需要逐 UI 元素断言（SMOKE_UI_OK/SMOKE_UI_NEG）；设计声明了：${rows.map((row) => row.id).join("、")}。`);
    }
  }
  if (hasUi) {
    const rows = options.uiRows ?? [];
    if (rows.length > 0) {
      const analysis = analyzeUiAssertions(base.uiAssertions ?? [], rows);
      for (const error of analysis.errors) push(error);
    }
  }
  return { ...base, ok: errors.length === 0, errors, issues };
}

/** Files that make a delivery a front-end / static-asset delivery. */
export function isFrontendAssetPath(file: string): boolean {
  const normalized = file.replace(/\\/g, "/").toLowerCase();
  if (/\.(html?|css|scss|sass|less|vue|svelte|jsx|tsx)$/.test(normalized)) return true;
  // Plain JS/TS only counts as front-end when it lives in a web/static directory; backend JS does
  // not force a browser smoke run.
  if (/\.(m?js|cjs|ts)$/.test(normalized)) {
    return /(^|\/)(public|static|assets|web|frontend|client|ui|www)\//.test(normalized);
  }
  return false;
}

// TODO 27 / OPT-09: one registry implementation shared with reconcile.ts (was duplicated here).
import { designRegistryForState } from "./reconcile.js";

export interface SmokeRequirement {
  required: boolean;
  reasons: string[];
}

/** Why the current requirement needs a real-entry smoke run (empty reasons = not required). */
export function smokeRequirement(state: RequirementState): SmokeRequirement {
  const reasons: string[] = [];
  const mode = executionMode(state);
  if (mode === "simple") {
    const simple = readArtifact(state.controlDir, state.id, "simple-design") ?? "";
    if (isUiRequirement(simple)) reasons.push("界面类需求（简易设计声明/界面关键词）");
  } else {
    const clarification = readArtifact(state.controlDir, state.id, "clarification") ?? "";
    if (isUiRequirement(clarification)) reasons.push("界面类需求（澄清件声明/界面关键词）");
  }
  const registry = designRegistryForState(state);
  for (const file of registry.files) {
    if (isFrontendAssetPath(file.path)) {
      reasons.push(`设计声明的交付文件属于前端/静态资源：${file.path}`);
    }
  }
  if (state.baseCommit && isGitRepo(state.codeDir)) {
    try {
      for (const file of changedFiles(state.codeDir, state.baseCommit)) {
        if (isFrontendAssetPath(file)) reasons.push(`本次 diff 含前端/静态资源文件：${file}`);
      }
    } catch {
      // A missing/unreadable git state is reported by the stage's own git gate; the UI requirement
      // itself still forces the smoke check.
    }
  }
  const unique = [...new Set(reasons)];
  return { required: unique.length > 0, reasons: unique };
}

/**
 * Structured blockers for the smoke evidence gate: current-fingerprint, exit 0, the three log
 * layers, and the browser-or-human-acceptance requirement. Empty when no smoke is needed or the
 * evidence qualifies.
 */
export function smokeEvidenceIssues(state: RequirementState): ValidationIssue[] {
  if (!SMOKE_GATE_STAGES.includes(state.stage)) return [];
  const need = smokeRequirement(state);
  if (!need.required) return [];
  const sink: { errors: string[]; warnings: string[]; issues: ValidationIssue[] } = {
    errors: [],
    warnings: [],
    issues: [],
  };
  const add = (code: Parameters<typeof issue>[0], params?: Record<string, string | number>): void => {
    pushIssue(sink, code, params, "smoke");
  };
  const base = `界面类交付需要真实入口冒烟证据（原因：${need.reasons.slice(0, 3).join("；")}）`;
  const latest = state.evidence
    .filter((item) => !item.baseline && item.kind === "smoke")
    .at(-1);
  if (!latest) {
    add("ERR-SMOKE-030", { base });
    return sink.issues;
  }
  if (latest.exitCode !== 0) {
    add("ERR-SMOKE-031", { base, id: latest.id, exitCode: latest.exitCode });
  }
  if (state.baseCommit) {
    try {
      // TODO 91: smoke slot depends on the behavior fingerprint only; a doc/test change must not
      // invalidate it. Legacy requirements/evidence fall back to the code fingerprint comparison.
      const ctx = slotContextForState(state);
      if (!evidenceFreshForSlot(latest, "smoke", ctx).fresh) {
        add("ERR-SMOKE-032", { base, id: latest.id });
      }
    } catch (error) {
      add("ERR-SMOKE-033", { base, error: (error as Error).message });
    }
  }
  let log = "";
  let safeLogPath: string;
  try {
    // The evidence log path must live inside the requirement directory (ERR-SEC-001 otherwise).
    const reqDir = requirementDir(state.controlDir, state.id);
    safeLogPath = resolveInside(reqDir, path.relative(reqDir, latest.logPath)).absolute;
  } catch (error) {
    if (error instanceof PathError) {
      add("ERR-SEC-001", { candidate: latest.logPath });
    } else {
      add("ERR-SMOKE-034", { base, id: latest.id, path: latest.logPath });
    }
    return sink.issues;
  }
  try {
    log = readEvidenceLog(safeLogPath);
  } catch {
    add("ERR-SMOKE-034", { base, id: latest.id, path: latest.logPath });
    return sink.issues;
  }
  // TODO 85/M4: recompute HTML assets and compare per-UI assertions against the design mapping.
  const designMarkdown =
    executionMode(state) === "simple"
      ? (readArtifact(state.controlDir, state.id, "simple-design") ?? "")
      : (readArtifact(state.controlDir, state.id, "design-p2") ?? "");
  const uiRows = withSectionMode(sectionModeForState(state), () => uiMappingRows(designMarkdown));
  const enforcedUi =
    state.smokeUiMode === "enforced" ||
    /SMOKE_PAGE_HTML_BEGIN|SMOKE_UI_OK/.test(log);
  const analysis = analyzeSmokeLogForDesign(log, { enforced: enforcedUi, uiRows });
  for (const error of analysis.errors) {
    add("ERR-SMOKE-035", { base, id: latest.id, error });
  }
  if (!analysis.hasBrowser) {
    const accepted = (state.escalations ?? []).some(
      (escalation) =>
        escalation.status === "resolved" &&
        escalationAcceptsKey(escalation, SMOKE_BROWSER_ACCEPT_ITEM),
    );
    // TODO 92: external smoke-browser evidence imported by lead can supply the browser layer when
    // its request is satisfied and the behavior fingerprint matches the current one.
    const slotCtx = slotContextForState(state);
    const externalBrowser = state.evidence.some((ev) => {
      if (ev.baseline || ev.kind !== "smoke-browser" || ev.exitCode !== 0) return false;
      if (ev.source !== "external-refresh") return false;
      const request = (state.externalEvidenceRequests ?? []).find(
        (item) => item.requestId === ev.external?.requestId,
      );
      if (!request || request.status !== "satisfied") return false;
      if (state.changeFingerprintMode === "slots") {
        if (!ev.fingerprints || ev.fingerprints.behavior !== slotCtx.current.behavior) return false;
      } else if (latest && ev.fingerprint !== latest.fingerprint) {
        return false;
      }
      try {
        const log = readEvidenceLog(ev.logPath);
        return analyzeSmokeLog(log).hasBrowser;
      } catch {
        return false;
      }
    });
    if (!accepted && !externalBrowser) add("ERR-SMOKE-002", { base });
  }
  return sink.issues;
}

/** Plain-text blockers for the smoke evidence gate (compatibility wrapper around the issue list). */
export function smokeEvidenceBlockers(state: RequirementState): string[] {
  return smokeEvidenceIssues(state).map((entry) => entry.message);
}
