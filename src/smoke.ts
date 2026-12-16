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
import type { RequirementState, Stage } from "./types.js";
import { buildDesignRegistry } from "./design-registry.js";
import { changedFiles, codeFingerprint, isGitRepo } from "./git.js";
import { readArtifact } from "./store.js";
import { executionMode, readText } from "./util.js";
import { isUiRequirement } from "./ui-design.js";
import { escalationAcceptsText } from "./validation.js";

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
  const errors: string[] = [];
  const lines = outputPortion(text).split("\n");

  const httpLines = lines.filter((line) => /\bSMOKE_HTTP_OK\b/.test(line));
  if (httpLines.length === 0) {
    errors.push(
      "缺少页面 GET 断言标记 SMOKE_HTTP_OK（格式：SMOKE_HTTP_OK url=<url> status=200 mime=<mime>）。",
    );
  }
  for (const line of httpLines) {
    const status = lineValue(line, "status");
    const mime = lineValue(line, "mime");
    if (status !== "200") {
      errors.push(`SMOKE_HTTP_OK 页面断言状态不是 200：${line.trim().slice(0, 120)}`);
    }
    if (!mime) {
      errors.push(`SMOKE_HTTP_OK 页面断言缺少 MIME：${line.trim().slice(0, 120)}`);
    }
  }

  const assetLines = lines.filter((line) => /\bSMOKE_ASSET_OK\b/.test(line));
  const summaryLines = lines.filter((line) => /\bSMOKE_ASSETS_OK\b/.test(line));
  if (summaryLines.length === 0) {
    errors.push(
      "缺少静态资源汇总标记 SMOKE_ASSETS_OK（格式：SMOKE_ASSETS_OK count=<资源数>）。",
    );
  }
  if (assetLines.length === 0) {
    errors.push(
      "未输出任何静态资源断言明细 SMOKE_ASSET_OK（页面引用的每个静态资源都须断言 HTTP 状态/MIME/非空）。",
    );
  }
  for (const line of assetLines) {
    const status = lineValue(line, "status");
    const mime = lineValue(line, "mime");
    const bytes = Number.parseInt(lineValue(line, "bytes"), 10);
    if (status !== "200") {
      errors.push(`SMOKE_ASSET_OK 资源断言状态不是 200：${line.trim().slice(0, 120)}`);
    }
    if (!mime) {
      errors.push(`SMOKE_ASSET_OK 资源断言缺少 MIME：${line.trim().slice(0, 120)}`);
    }
    if (!Number.isFinite(bytes) || bytes <= 0) {
      errors.push(`SMOKE_ASSET_OK 资源断言缺少非空字节数 bytes=<n>（n>0）：${line.trim().slice(0, 120)}`);
    }
  }
  for (const line of summaryLines) {
    const count = Number.parseInt(lineValue(line, "count"), 10);
    if (!Number.isFinite(count)) {
      errors.push(`SMOKE_ASSETS_OK 缺少 count=<n>：${line.trim().slice(0, 120)}`);
    } else if (count !== assetLines.length) {
      errors.push(
        `SMOKE_ASSETS_OK count=${count} 与 SMOKE_ASSET_OK 明细行数 ${assetLines.length} 不一致（必须逐个断言页面引用的全部静态资源）。`,
      );
    }
  }

  const browserLines = lines.filter((line) => /\bSMOKE_BROWSER_OK\b/.test(line));
  let validBrowser = 0;
  for (const line of browserLines) {
    const viewportOk = /viewport\s*=\s*1280\s*[x×]\s*800/i.test(line);
    const interaction = /\binteraction\s*=\s*(\S.*)$/i.exec(line)?.[1]?.trim() ?? "";
    if (!viewportOk) {
      errors.push(`SMOKE_BROWSER_OK 必须按 1280x800 视口渲染（viewport=1280x800）：${line.trim().slice(0, 120)}`);
    }
    if (interaction.length < 2) {
      errors.push(
        `SMOKE_BROWSER_OK 必须至少驱动一次关键交互并写明 interaction=<动作>：${line.trim().slice(0, 120)}`,
      );
    }
    if (viewportOk && interaction.length >= 2) validBrowser += 1;
  }

  return { ok: errors.length === 0, hasBrowser: validBrowser > 0, errors };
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
 * Blockers for the smoke evidence gate: current-fingerprint, exit 0, the three log layers, and the
 * browser-or-human-acceptance requirement. Empty when no smoke is needed or the evidence qualifies.
 */
export function smokeEvidenceBlockers(state: RequirementState): string[] {
  if (!SMOKE_GATE_STAGES.includes(state.stage)) return [];
  const need = smokeRequirement(state);
  if (!need.required) return [];
  const base = `界面类交付需要真实入口冒烟证据（原因：${need.reasons.slice(0, 3).join("；")}）`;
  const blockers: string[] = [];
  const latest = state.evidence
    .filter((item) => !item.baseline && item.kind === "smoke")
    .at(-1);
  if (!latest) {
    blockers.push(
      `${base}：缺少 smoke 证据。请由主控用 req_config(commands={smoke:"..."}) 配置界面冒烟命令（package.json 的 test:smoke/smoke 会自动探测），再调用 req_verify(names=["smoke"]) 产出当前代码指纹下 exit=0 的证据。`,
    );
    return blockers;
  }
  if (latest.exitCode !== 0) {
    blockers.push(
      `${base}：smoke 证据 ${latest.id} 退出码为 ${latest.exitCode}；修复页面/资源/交互后重新运行 req_verify(names=["smoke"])。`,
    );
  }
  if (state.baseCommit) {
    try {
      const current = codeFingerprint(state.codeDir, state.baseCommit);
      if (latest.fingerprint !== current) {
        blockers.push(
          `${base}：smoke 证据 ${latest.id} 不是针对当前代码指纹；请提交后重新运行 req_verify(names=["smoke"])。`,
        );
      }
    } catch (error) {
      blockers.push(`${base}：无法计算代码指纹：${(error as Error).message}`);
    }
  }
  let log = "";
  try {
    log = readText(latest.logPath);
  } catch {
    blockers.push(`${base}：smoke 证据 ${latest.id} 的日志不可读（${latest.logPath}）。`);
    return blockers;
  }
  const analysis = analyzeSmokeLog(log);
  for (const error of analysis.errors) {
    blockers.push(`${base}：smoke 证据 ${latest.id} 日志不合格——${error}`);
  }
  if (!analysis.hasBrowser) {
    const accepted = (state.escalations ?? []).some(
      (escalation) =>
        escalation.status === "resolved" &&
        escalationAcceptsText(escalation, SMOKE_BROWSER_ACCEPT_ITEM),
    );
    if (!accepted) {
      blockers.push(
        `${base}：缺少无头浏览器渲染/关键交互证据（SMOKE_BROWSER_OK viewport=1280x800 interaction=<动作>）；环境无浏览器时须由真人通过 req_escalate(action="resolve", acceptedItems=["${SMOKE_BROWSER_ACCEPT_ITEM}"]) 明确接受真实渲染风险。`,
      );
    }
  }
  return blockers;
}
