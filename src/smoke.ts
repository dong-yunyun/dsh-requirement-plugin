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
import { issue, pushIssue, type ValidationIssue } from "./issues.js";
import { PathError, resolveInside } from "./paths.js";
import { readEvidenceLog } from "./archive.js";
import { redactSecrets } from "./redact.js";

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
function outputPortion(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (!lines.some((line) => /^## (?:stdout|stderr)\s*$/.test(line))) return lines.join("\n");
  const kept: string[] = [];
  let inOutput = false;
  for (const line of lines) {
    if (/^## (?:stdout|stderr)\s*$/.test(line)) {
      inOutput = true;
      continue;
    }
    if (/^##\s+/.test(line)) {
      inOutput = false;
      continue;
    }
    if (inOutput) kept.push(line);
  }
  return kept.join("\n");
}

/** Parse one smoke evidence log and report every protocol violation deterministically. */
export function analyzeSmokeLog(text: string): SmokeLogAnalysis {
  const sink: { errors: string[]; warnings: string[]; issues: ValidationIssue[] } = {
    errors: [],
    warnings: [],
    issues: [],
  };
  const add = (code: Parameters<typeof issue>[0], params?: Record<string, string | number>): void => {
    pushIssue(sink, code, params, "smoke 日志");
  };
  const errors = sink.errors;
  const lines = outputPortion(text).split("\n");

  const httpLines = lines.filter((line) => /\bSMOKE_HTTP_OK\b/.test(line));
  if (httpLines.length === 0) add("ERR-SMOKE-010");
  for (const line of httpLines) {
    const status = lineValue(line, "status");
    const mime = lineValue(line, "mime");
    const excerpt = redactSecrets(line.trim().slice(0, 120));
    if (status !== "200") add("ERR-SMOKE-011", { line: excerpt });
    if (!mime) add("ERR-SMOKE-012", { line: excerpt });
  }

  const assetLines = lines.filter((line) => /\bSMOKE_ASSET_OK\b/.test(line));
  const summaryLines = lines.filter((line) => /\bSMOKE_ASSETS_OK\b/.test(line));
  if (summaryLines.length === 0) add("ERR-SMOKE-013");
  if (assetLines.length === 0) add("ERR-SMOKE-014");
  for (const line of assetLines) {
    const status = lineValue(line, "status");
    const mime = lineValue(line, "mime");
    const bytes = Number.parseInt(lineValue(line, "bytes"), 10);
    const excerpt = redactSecrets(line.trim().slice(0, 120));
    if (status !== "200") add("ERR-SMOKE-015", { line: excerpt });
    if (!mime) add("ERR-SMOKE-016", { line: excerpt });
    if (!Number.isFinite(bytes) || bytes <= 0) add("ERR-SMOKE-017", { line: excerpt });
  }
  for (const line of summaryLines) {
    const count = Number.parseInt(lineValue(line, "count"), 10);
    const excerpt = redactSecrets(line.trim().slice(0, 120));
    if (!Number.isFinite(count)) {
      add("ERR-SMOKE-018", { line: excerpt });
    } else if (count !== assetLines.length) {
      add("ERR-SMOKE-019", { count, lines: assetLines.length });
    }
  }

  const browserLines = lines.filter((line) => /\bSMOKE_BROWSER_OK\b/.test(line));
  let validBrowser = 0;
  for (const line of browserLines) {
    const viewportOk = /viewport\s*=\s*1280\s*[x×]\s*800/i.test(line);
    const interaction = /\binteraction\s*=\s*(\S.*)$/i.exec(line)?.[1]?.trim() ?? "";
    const excerpt = redactSecrets(line.trim().slice(0, 120));
    if (!viewportOk) add("ERR-SMOKE-020", { line: excerpt });
    if (interaction.length < 2) add("ERR-SMOKE-021", { line: excerpt });
    if (viewportOk && interaction.length >= 2) validBrowser += 1;
  }

  return {
    ok: errors.length === 0,
    hasBrowser: validBrowser > 0,
    errors,
    issues: sink.issues,
  };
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

function designRegistryForState(state: RequirementState) {
  const mode = executionMode(state);
  if (mode === "simple") {
    return buildDesignRegistry({
      mode,
      simpleDesignMarkdown: readArtifact(state.controlDir, state.id, "simple-design") ?? "",
    });
  }
  return buildDesignRegistry({
    mode,
    clarificationMarkdown: readArtifact(state.controlDir, state.id, "clarification") ?? "",
    p1Markdown: readArtifact(state.controlDir, state.id, "design-p1") ?? "",
    p2Markdown: readArtifact(state.controlDir, state.id, "design-p2") ?? "",
  });
}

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
  const analysis = analyzeSmokeLog(log);
  for (const error of analysis.errors) {
    add("ERR-SMOKE-035", { base, id: latest.id, error });
  }
  if (!analysis.hasBrowser) {
    const accepted = (state.escalations ?? []).some(
      (escalation) =>
        escalation.status === "resolved" &&
        escalationAcceptsKey(escalation, SMOKE_BROWSER_ACCEPT_ITEM),
    );
    if (!accepted) add("ERR-SMOKE-002", { base });
  }
  return sink.issues;
}

/** Plain-text blockers for the smoke evidence gate (compatibility wrapper around the issue list). */
export function smokeEvidenceBlockers(state: RequirementState): string[] {
  return smokeEvidenceIssues(state).map((entry) => entry.message);
}
