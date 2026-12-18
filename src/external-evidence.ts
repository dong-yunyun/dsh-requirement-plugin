/**
 * TODO 92: external real-render evidence refresh handoff.
 *
 * - `syncEvidenceRefreshRequests` generates/updates a self-contained `EvidenceRefreshRequest`
 *   (idempotent; only service-layer mutations call it; `canAdvance` never writes state).
 * - `applyImportedEvidence` validates a lead-imported external smoke log against the request,
 *   behavior fingerprint and protocol, then writes an Evidence record without touching git or the
 *   code fingerprints or invalidating build/unit/functional evidence.
 * - Capability degradation drafts are only drafts: never auto-open/resolve escalations.
 */
import path from "node:path";
import type { Evidence, RequirementState } from "./types.js";
import { smokeRequirement, analyzeSmokeLog, analyzeSmokeLogForDesign } from "./smoke.js";
import { readArtifact, nextEvidenceId } from "./store.js";
import { slotContextForState, slotOfEvidenceKind, evidenceFreshForSlot } from "./slot-matrix.js";
import { codeFingerprint } from "./git.js";
import { sha256, nowIso } from "./util.js";
import { escalationAcceptsKey } from "./escalation-match.js";
import { detectCapabilities, renderDegradationTemplate, type CapabilityReport } from "./capabilities.js";
import { uiMappingRows } from "./ui-design.js";
import { executionMode } from "./util.js";
import { sectionModeForState, withSectionMode } from "./section-matcher.js";
import { readEvidenceLog } from "./archive.js";

export const SMOKE_PROTOCOL_VERSION = "smoke.log@1.0";
export const SMOKE_BROWSER_ACCEPT_KEY = "smoke:browser";

export interface EvidenceRefreshCommand {
  id: string;
  purpose?: string;
  shell: string;
  cwd: string;
  env: Record<string, string>;
  command: string;
  expectedExitCode: number;
  expectedOutput?: string;
}

export interface EvidenceRefreshRequest {
  requestId: string;
  requirementId: string;
  kind: "browser-render";
  reason: string;
  requiredByStages: string[];
  behaviorFingerprint: string;
  fingerprintMode: "slots" | "legacy";
  protocolVersion: string;
  expectedOutputProtocol: {
    id: string;
    version: string;
    requiredMarkers: string[];
    browserMarkers: string[];
    example: string;
  };
  commands: EvidenceRefreshCommand[];
  expectedExitCode: number;
  environmentHash?: string;
  expiryRule: { kind: string; note: string };
  missingConfig: string[];
  createdAt: string;
  updatedAt?: string;
  createdBy: string;
  status: "open" | "satisfied" | "expired" | "superseded" | "accepted-risk";
  satisfiedBy?: string[];
  satisfiedAt?: string;
  supersededBy?: string;
}

export interface EvidenceGapDraft {
  key: string;
  kind: string;
  reason: string;
  impact: string;
  coveredBy: string;
  suggestedAcceptKey: string;
  status: "open" | "resolved";
  requestId?: string;
  escalationId?: string;
  createdAt: string;
  capabilityChanged?: boolean;
}

export interface ExternalImportInput {
  requirementId?: string;
  requestId: string;
  kind: "smoke" | "smoke-browser";
  file?: string;
  content?: string;
  operator?: string;
  environment?: Record<string, string>;
  durationMs?: number;
  note?: string;
}

export interface ExternalImportResult {
  evidence: Evidence;
  requestId: string;
  warnings: string[];
}

const REQUIRED_STAGES = ["development", "code_review", "test_code_review", "testing", "ga_analysis"];

/** Current behavior fingerprint (slots) or the legacy whole-repo code fingerprint. */
export function behaviorFingerprintOf(state: RequirementState): { fingerprint: string; mode: "slots" | "legacy" } {
  if (state.changeFingerprintMode === "slots") {
    const ctx = slotContextForState(state);
    return { fingerprint: ctx.current.behavior ?? "", mode: "slots" };
  }
  return { fingerprint: codeFingerprint(state.codeDir, state.baseCommit), mode: "legacy" };
}

function hasAcceptedBrowser(state: RequirementState): boolean {
  return (state.escalations ?? []).some(
    (escalation) =>
      escalation.status === "resolved" && escalationAcceptsKey(escalation, SMOKE_BROWSER_ACCEPT_KEY),
  );
}

function smokeEvidenceFor(state: RequirementState): Evidence | undefined {
  const ctx = slotContextForState(state);
  const candidates = state.evidence.filter((ev) => !ev.baseline && ev.kind === "smoke");
  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const ev = candidates[index];
    if (ev.exitCode !== 0) continue;
    try {
      if (state.baseCommit && !evidenceFreshForSlot(ev, "smoke", ctx).fresh) continue;
    } catch {
      // ignore
    }
    return ev;
  }
  return undefined;
}

function readLogSafe(ev: Evidence): string | undefined {
  try {
    return readEvidenceLog(ev.logPath);
  } catch {
    return undefined;
  }
}

function hasValidBrowserEvidence(state: RequirementState): boolean {
  const latest = smokeEvidenceFor(state);
  if (latest) {
    const log = readLogSafe(latest);
    if (log && analyzeSmokeLog(log).hasBrowser) return true;
  }
  const ctx = slotContextForState(state);
  return state.evidence.some((ev) => {
    if (ev.baseline || ev.kind !== "smoke-browser" || ev.exitCode !== 0) return false;
    if (ev.source !== "external-refresh") return false;
    if (ev.external?.requestId) {
      const request = (state.externalEvidenceRequests ?? []).find((item) => item.requestId === ev.external?.requestId);
      if (!request || request.status !== "satisfied") return false;
    }
    try {
      if (state.baseCommit && !evidenceFreshForSlot(ev, "smoke", ctx).fresh) return false;
    } catch {
      return false;
    }
    const log = readLogSafe(ev);
    return Boolean(log && analyzeSmokeLog(log).hasBrowser);
  });
}

function buildUiRows(state: RequirementState) {
  const markdown =
    executionMode(state) === "simple"
      ? (readArtifact(state.controlDir, state.id, "simple-design") ?? "")
      : (readArtifact(state.controlDir, state.id, "design-p2") ?? "");
  return withSectionMode(sectionModeForState(state), () => uiMappingRows(markdown));
}

/** Render complete copy-pasteable commands for the external session. */
export function renderRefreshCommands(
  state: RequirementState,
  request: Pick<EvidenceRefreshRequest, "requestId" | "protocolVersion">,
  capabilities?: CapabilityReport,
): { commands: EvidenceRefreshCommand[]; missingConfig: string[] } {
  const settings = state.config.smokeSettings ?? {};
  const missingConfig: string[] = [];
  const smokeCommand = state.config.commands.smoke;
  const scaffolded = state.codeDir ? path.join(state.codeDir, "build", "smoke.mjs") : "";
  let runCommand = "";
  if (smokeCommand) {
    runCommand = smokeCommand;
  } else if (scaffolded && state.codeDir && readArtifact(state.controlDir, state.id, "dev-report") === undefined) {
    runCommand = "node build/smoke.mjs";
  } else if (scaffolded) {
    runCommand = "node build/smoke.mjs";
  } else {
    missingConfig.push('smoke 命令（req_config({commands:{smoke:"node build/smoke.mjs"}})）');
  }
  const startCommand = settings.startCommand;
  if (!startCommand && runCommand && !/smoke\.mjs/.test(runCommand)) {
    // A custom smoke command may still start its own server; surface a hint rather than guessing.
    missingConfig.push('服务启动命令（smokeSettings.startCommand；若 smoke 命令自带服务启动可忽略）');
  }
  const interaction = settings.interaction ?? "";
  if (!interaction) missingConfig.push('关键交互选择器（smokeSettings.interaction 或 commands 中的 SMOKE_INTERACTION_SELECTOR）');
  const env: Record<string, string> = {
    ...(settings.env ?? {}),
    ...(settings.url ? { SMOKE_URL: settings.url } : {}),
    ...(settings.port ? { SMOKE_PORT: String(settings.port) } : {}),
    ...(capabilities?.browser.path || settings.browserPath
      ? { BROWSER_PATH: capabilities?.browser.path ?? settings.browserPath ?? "" }
      : {}),
    ...(interaction ? { SMOKE_INTERACTION_SELECTOR: interaction } : {}),
  };
  const shellPrefix = (shell: "powershell" | "bash" | "cmd", envMap: Record<string, string>): string => {
    const entries = Object.entries(envMap).filter(([, value]) => value);
    if (shell === "powershell") return entries.map(([key, value]) => `$env:${key}="${value}"; `).join("");
    if (shell === "bash") return entries.map(([key, value]) => `export ${key}="${value}"; `).join("");
    return entries.map(([key, value]) => `set ${key}=${value} && `).join("");
  };
  const platformShell = process.platform === "win32" ? "powershell" : "bash";
  const redirect = platformShell === "powershell" ? " *> browser-smoke.log" : " > browser-smoke.log 2>&1";
  const commands: EvidenceRefreshCommand[] = [];
  if (runCommand) {
    commands.push({
      id: "run",
      purpose: "在具备浏览器的外部会话中启动服务并执行 smoke（整段输出保存为 browser-smoke.log）",
      shell: platformShell,
      cwd: state.codeDir,
      env,
      command: `${shellPrefix(platformShell, env)}${runCommand}${redirect}`,
      expectedExitCode: 0,
      expectedOutput: "browser-smoke.log 含 SMOKE_HTTP_OK / SMOKE_ASSET_OK / SMOKE_ASSETS_OK / SMOKE_BROWSER_OK",
    });
  }
  if (startCommand) {
    commands.push({
      id: "start",
      purpose: "启动被验证服务（另一终端/后台；探测/交接不执行该命令）",
      shell: platformShell,
      cwd: state.codeDir,
      env: {},
      command: startCommand,
      expectedExitCode: 0,
      expectedOutput: "服务监听 smokeSettings.url/port",
    });
  }
  commands.push({
    id: "import",
    purpose: "把外部会话产出复制到需求目录 external-inbox 后由主控导入",
    shell: "node",
    cwd: state.codeDir,
    env: {},
    command: `req_evidence_import({ requestId: "${request.requestId}", kind: "smoke", file: "browser-smoke.log", operator: "<外部会话/执行人>" })`,
    expectedExitCode: 0,
  });
  return { commands, missingConfig };
}

function makeRequestId(state: RequirementState): string {
  const existing = state.externalEvidenceRequests ?? [];
  let max = 0;
  for (const request of existing) {
    const match = /^EVREQ-(\d+)$/.exec(request.requestId);
    if (match) max = Math.max(max, Number.parseInt(match[1], 10));
  }
  return `EVREQ-${String(max + 1).padStart(3, "0")}`;
}

function buildRequest(
  state: RequirementState,
  id: string,
  behaviorFingerprint: string,
  fingerprintMode: "slots" | "legacy",
  capabilities: CapabilityReport,
  missingConfig: string[],
  commands: EvidenceRefreshCommand[],
  reason: string,
): EvidenceRefreshRequest {
  const now = nowIso();
  return {
    requestId: id,
    requirementId: state.id,
    kind: "browser-render",
    reason,
    requiredByStages: REQUIRED_STAGES,
    behaviorFingerprint,
    fingerprintMode,
    protocolVersion: SMOKE_PROTOCOL_VERSION,
    expectedOutputProtocol: {
      id: "smoke.log",
      version: "1.0",
      requiredMarkers: ["SMOKE_HTTP_OK", "SMOKE_ASSET_OK", "SMOKE_ASSETS_OK"],
      browserMarkers: ["SMOKE_BROWSER_OK"],
      example:
        "SMOKE_HTTP_OK url=http://127.0.0.1:4173/ status=200 mime=text/html\n" +
        "SMOKE_PAGE_HTML_BEGIN sha256=<html sha256>\n<!doctype html>...\nSMOKE_PAGE_HTML_END\n" +
        "SMOKE_ASSET_OK url=/app.css status=200 mime=text/css bytes=120\n" +
        "SMOKE_ASSETS_OK count=1\n" +
        "SMOKE_UI_OK id=UI-001 selector=#result visible=true action=click state=result expect=present\n" +
        "SMOKE_BROWSER_OK viewport=1280x800 interaction=click:#submit->state:result",
    },
    commands,
    expectedExitCode: 0,
    environmentHash: capabilities.environmentHash,
    expiryRule: {
      kind: "behavior-fingerprint+protocol",
      note: "行为指纹或协议版本变化即失效并自动重建；仅改文档/测试不失效（91 槽位）。未设置时间上限。",
    },
    missingConfig,
    createdAt: now,
    updatedAt: now,
    createdBy: "plugin",
    status: "open",
  };
}

function gapDraftFor(
  state: RequirementState,
  capabilities: CapabilityReport,
  requestId: string | undefined,
  existing?: EvidenceGapDraft,
): EvidenceGapDraft {
  const acceptance = (state.escalations ?? []).find(
    (escalation) =>
      escalation.status === "resolved" && escalationAcceptsKey(escalation, SMOKE_BROWSER_ACCEPT_KEY),
  );
  const tried = capabilities.browser.tried.slice(0, 6).join("；") || "(未尝试)";
  const covered = state.evidence
    .filter((ev) => !ev.baseline && ev.exitCode === 0 && ev.kind === "smoke")
    .map((ev) => ev.id)
    .slice(-3)
    .join("、");
  return {
    key: SMOKE_BROWSER_ACCEPT_KEY,
    kind: "真实渲染",
    reason: capabilities.browser.available
      ? "本机已探测到浏览器，但当前行为指纹尚无有效浏览器渲染证据"
      : `本机未探测到可用浏览器（${capabilities.browser.reason ?? "原因未知"}；已尝试：${tried}）`,
    impact: "真实布局/几何/视觉/交互未在本机自动验证",
    coveredBy: `smoke HTTP/资源/UI DOM 断言${covered ? `（${covered}）` : ""}；functional/unit 证据`,
    suggestedAcceptKey: SMOKE_BROWSER_ACCEPT_KEY,
    status: acceptance ? "resolved" : "open",
    ...(requestId ? { requestId } : {}),
    ...(acceptance ? { escalationId: acceptance.id } : {}),
    createdAt: existing?.createdAt ?? nowIso(),
    ...(existing?.capabilityChanged ? { capabilityChanged: true } : {}),
  };
}

/**
 * Idempotent refresh-request / degradation-draft synchronization. Mutates `state` in place; call
 * only from service-layer mutations (never from `canAdvance`/status rendering).
 */
export function syncEvidenceRefreshRequests(
  state: RequirementState,
  options: { probe?: Parameters<typeof detectCapabilities>[1]; now?: string } = {},
): { request?: EvidenceRefreshRequest; changed: boolean; events: Array<{ action: string; detail: Record<string, unknown> }> } {
  const events: Array<{ action: string; detail: Record<string, unknown> }> = [];
  const need = smokeRequirement(state);
  if (!need.required) return { changed: false, events };
  const { fingerprint, mode } = behaviorFingerprintOf(state);
  const capabilities = detectCapabilities(state, options.probe);
  const previousCapabilities = state.capabilities;
  const capabilityChanged = !previousCapabilities || previousCapabilities.signature !== capabilities.signature;
  if (!previousCapabilities || capabilityChanged) {
    state.capabilities = capabilities;
    events.push({ action: "evidence.capability.changed", detail: { signature: capabilities.signature, available: capabilities.browser.available } });
  }
  let changed = false;
  const requests = state.externalEvidenceRequests ?? [];
  const hasBrowserEvidence = hasValidBrowserEvidence(state);
  const accepted = hasAcceptedBrowser(state);
  const markSatisfied = (request: EvidenceRefreshRequest, by?: string) => {
    if (request.status === "satisfied") return;
    request.status = "satisfied";
    request.satisfiedBy = by ? [by] : request.satisfiedBy ?? [];
    request.satisfiedAt = nowIso();
    request.updatedAt = nowIso();
    changed = true;
    events.push({ action: "evidence.refresh.satisfied", detail: { requestId: request.requestId, satisfiedBy: request.satisfiedBy } });
  };
  if (hasBrowserEvidence) {
    const browserEvidence = smokeEvidenceFor(state);
    for (const request of requests) {
      if (request.status === "open") markSatisfied(request, browserEvidence?.id);
    }
  } else if (accepted) {
    for (const request of requests) {
      if (request.status === "open" && request.behaviorFingerprint === fingerprint) {
        request.status = "accepted-risk";
        request.updatedAt = nowIso();
        changed = true;
      }
    }
  } else {
    // Expire/supersede stale requests (behavior fingerprint or protocol changed).
    for (const request of requests) {
      if (request.status !== "open") continue;
      if (request.behaviorFingerprint === fingerprint && request.protocolVersion === SMOKE_PROTOCOL_VERSION) continue;
      request.status = "superseded";
      request.updatedAt = nowIso();
      changed = true;
    }
    let currentOpen = requests.find(
      (request) =>
        request.status === "open" &&
        request.behaviorFingerprint === fingerprint &&
        request.protocolVersion === SMOKE_PROTOCOL_VERSION,
    );
    if (currentOpen) {
      // Config/capability changes rebuild the handoff commands (old request superseded).
      const desired = renderRefreshCommands(state, currentOpen, capabilities);
      const sameCommands =
        JSON.stringify(currentOpen.commands.map((c) => [c.id, c.command, c.env])) ===
        JSON.stringify(desired.commands.map((c) => [c.id, c.command, c.env]));
      const sameMissing =
        JSON.stringify(currentOpen.missingConfig) === JSON.stringify(desired.missingConfig);
      if (!sameCommands || !sameMissing) {
        currentOpen.status = "superseded";
        currentOpen.updatedAt = nowIso();
        changed = true;
        events.push({ action: "evidence.refresh.superseded", detail: { requestId: currentOpen.requestId, reason: "config-changed" } });
        currentOpen = undefined;
      }
    }
    if (!currentOpen) {
      // Only generate when the current behavior fingerprint lacks browser evidence; otherwise
      // waiting requests are not needed.
      const draftCommands = renderRefreshCommands(state, { requestId: "EVREQ-000", protocolVersion: SMOKE_PROTOCOL_VERSION }, capabilities);
      const requestId = makeRequestId(state);
      const reason = capabilities.browser.available
        ? "当前行为指纹无有效浏览器证据（本机已探测到浏览器，请在具备浏览器的环境执行或直接运行 smoke）"
        : `本机未探测到可用浏览器（${capabilities.browser.reason ?? "原因未知"}）；当前行为指纹无有效浏览器证据`;
      const { commands, missingConfig } = renderRefreshCommands(state, { requestId, protocolVersion: SMOKE_PROTOCOL_VERSION }, capabilities);
      void draftCommands;
      const request = buildRequest(state, requestId, fingerprint, mode, capabilities, missingConfig, commands, reason);
      for (const old of requests) {
        if (old.status === "open") {
          old.status = "superseded";
          old.supersededBy = request.requestId;
          old.updatedAt = nowIso();
          events.push({ action: "evidence.refresh.superseded", detail: { requestId: old.requestId, supersededBy: request.requestId } });
        }
      }
      requests.push(request);
      state.externalEvidenceRequests = requests;
      changed = true;
      events.push({ action: "evidence.refresh.requested", detail: { requestId: request.requestId, behaviorFingerprint: fingerprint, missingConfig } });
    }
  }
  // Degradation draft (never auto-accepted; only resolved via human escalation).
  const openRequest = requests.find((request) => request.status === "open");
  const existingGap = (state.evidenceGaps ?? []).find((gap) => gap.key === SMOKE_BROWSER_ACCEPT_KEY);
  const nextGap = gapDraftFor(state, capabilities, openRequest?.requestId, existingGap);
  if (capabilityChanged && nextGap.status === "open" && !nextGap.capabilityChanged) {
    nextGap.capabilityChanged = true;
  }
  if (!existingGap) {
    state.evidenceGaps = [...(state.evidenceGaps ?? []), nextGap];
    changed = true;
    events.push({ action: "evidence.gap.created", detail: { key: nextGap.key, requestId: nextGap.requestId ?? null } });
  } else if (existingGap.status !== nextGap.status || existingGap.requestId !== nextGap.requestId || existingGap.escalationId !== nextGap.escalationId) {
    if (existingGap.status === "open" && nextGap.status === "resolved") {
      events.push({ action: "evidence.gap.accepted", detail: { key: nextGap.key, escalationId: nextGap.escalationId ?? null } });
    }
    Object.assign(existingGap, nextGap);
    changed = true;
  }
  state.externalEvidenceRequests = requests;
  return { request: openRequest, changed, events };
}

function parseEnvironmentHashValue(environment: Record<string, string> | undefined): string | undefined {
  if (!environment) return undefined;
  return environment.environmentHash;
}

/**
 * Validate a lead-imported external log and build the Evidence record (pure; returns write data).
 * Throws with ERR-EVEXT-* messages on failure (caller must not write evidence then).
 */
export function buildImportedEvidence(
  state: RequirementState,
  input: ExternalImportInput,
  content: string,
): ExternalImportResult {
  if (input.kind !== "smoke" && input.kind !== "smoke-browser") {
    throw new Error(`[ERR-EVEXT-005] 非法 kind：${String(input.kind)}（只允许 smoke 或 smoke-browser）。`);
  }
  const requests = state.externalEvidenceRequests ?? [];
  const request = requests.find((item) => item.requestId === input.requestId);
  if (!request || request.status !== "open" || request.kind !== "browser-render") {
    throw new Error(
      `[ERR-EVEXT-001] 交接请求 ${input.requestId} 不存在、已关闭/已满足或类型不符（需 status=open 的 browser-render 请求；请调用 req_brief 获取最新请求）。`,
    );
  }
  if (request.protocolVersion !== SMOKE_PROTOCOL_VERSION) {
    throw new Error(`[ERR-EVEXT-001] 请求协议版本 ${request.protocolVersion} 与当前 ${SMOKE_PROTOCOL_VERSION} 不一致；请调用 req_brief 重建请求。`);
  }
  const { fingerprint, mode } = behaviorFingerprintOf(state);
  if (request.behaviorFingerprint !== fingerprint) {
    throw new Error(
      `[ERR-EVEXT-002] 源码/行为指纹已变化（请求 ${request.behaviorFingerprint.slice(0, 16)}…，当前 ${fingerprint.slice(0, 16)}…）；请调用 req_brief 获取新请求后重跑外部会话。`,
    );
  }
  if (input.kind === "smoke-browser") {
    const maxBytes = 256 * 1024;
    if (Buffer.byteLength(content, "utf8") > maxBytes) {
      throw new Error(`[ERR-EVEXT-004] smoke-browser 外部日志超过 ${maxBytes} 字节上限。`);
    }
    const browserAnalysis = analyzeSmokeLog(content);
    if (browserAnalysis.errors.some((error) => !error.includes("SMOKE_HTTP_OK") && !error.includes("SMOKE_ASSET_OK") && !error.includes("SMOKE_ASSETS_OK")) && !browserAnalysis.hasBrowser) {
      throw new Error(`[ERR-EVEXT-003] smoke-browser 日志协议不合格：${browserAnalysis.errors.slice(0, 3).join("；")}`);
    }
    if (!browserAnalysis.hasBrowser) {
      throw new Error("[ERR-EVEXT-005] smoke-browser 日志缺少合法 SMOKE_BROWSER_OK（viewport=1280x800 + interaction）。");
    }
  } else {
    const maxBytes = 1024 * 1024;
    if (Buffer.byteLength(content, "utf8") > maxBytes) {
      throw new Error(`[ERR-EVEXT-004] 完整 smoke 日志超过 ${maxBytes} 字节上限。`);
    }
    const rows = buildUiRows(state);
    const enforcedUi = state.smokeUiMode === "enforced" || /SMOKE_PAGE_HTML_BEGIN|SMOKE_UI_OK/.test(content);
    const analysis = analyzeSmokeLogForDesign(content, { enforced: enforcedUi, uiRows: rows });
    if (!analysis.ok) {
      throw new Error(`[ERR-EVEXT-003] 外部 smoke 日志协议不合格：${analysis.errors.slice(0, 3).join("；")}`);
    }
    if (!analysis.hasBrowser) {
      throw new Error("[ERR-EVEXT-005] 完整 smoke 日志缺少 SMOKE_BROWSER_OK；若只有浏览器层请改用 kind=\"smoke-browser\"，或让外部会话输出浏览器行。");
    }
  }
  const warnings: string[] = [];
  const incomingEnvHash = parseEnvironmentHashValue(input.environment);
  if (request.environmentHash && incomingEnvHash && request.environmentHash !== incomingEnvHash) {
    warnings.push(`外部环境哈希与发起环境不同：${incomingEnvHash}（请求环境 ${request.environmentHash}）`);
  }
  const id = nextEvidenceId(state);
  const sourceHash = sha256(content);
  const logPath = path.join(state.controlDir, ".requirements", state.id, "evidence", `${id}-${input.kind}.log`);
  const slotCtx = slotContextForState(state);
  const code = state.baseCommit ? codeFingerprint(state.codeDir, state.baseCommit) : "";
  const evidence: Evidence = {
    id,
    kind: input.kind,
    command: `external:browser-render (${request.requestId})`,
    exitCode: 0,
    durationMs: input.durationMs ?? 0,
    at: nowIso(),
    logPath,
    logHash: sourceHash,
    fingerprint: code,
    baseline: false,
    summary: `external human-attested ${input.kind} from ${request.requestId}${input.operator ? ` by ${input.operator}` : ""}`,
    source: "external-refresh",
    external: {
      trust: "human-attested",
      requestId: request.requestId,
      protocolVersion: request.protocolVersion,
      behaviorFingerprint: fingerprint,
      ...(input.operator ? { operator: input.operator } : {}),
      importedAt: nowIso(),
      sourceHash,
      ...(input.environment ? { environment: input.environment } : {}),
      ...(warnings.length > 0 ? { warnings } : {}),
    },
    ...(slotCtx.current.behavior
      ? {
          fingerprints: {
            behavior: slotCtx.current.behavior,
            test: slotCtx.current.test,
            doc: slotCtx.current.doc,
            rulesDigest: slotCtx.current.rulesDigest,
          },
        }
      : {}),
    slot: slotOfEvidenceKind(input.kind, undefined),
    ...(mode === "legacy" && code ? {} : {}),
  };
  return { evidence, requestId: request.requestId, warnings };
}

/** Apply an imported external evidence record to the state (request → satisfied, events noted). */
export function applyImportedEvidence(
  state: RequirementState,
  input: ExternalImportInput,
  content: string,
): ExternalImportResult & { events: Array<{ action: string; detail: Record<string, unknown> }> } {
  const result = buildImportedEvidence(state, input, content);
  state.evidence.push(result.evidence);
  const request = (state.externalEvidenceRequests ?? []).find((item) => item.requestId === result.requestId);
  if (request) {
    request.status = "satisfied";
    request.satisfiedBy = [...(request.satisfiedBy ?? []), result.evidence.id];
    request.satisfiedAt = nowIso();
    request.updatedAt = nowIso();
  }
  return {
    ...result,
    events: [
      { action: "evidence.refresh.imported", detail: { evidenceId: result.evidence.id, requestId: result.requestId, kind: result.evidence.kind } },
      { action: "evidence.refresh.satisfied", detail: { requestId: result.requestId, satisfiedBy: [result.evidence.id] } },
    ],
  };
}

/** Render the handoff section appended to briefs/status (deterministic). */
export function renderRefreshRequestSection(state: RequirementState): string {
  const requests = state.externalEvidenceRequests ?? [];
  const open = requests.filter((request) => request.status === "open");
  const gaps = state.evidenceGaps ?? [];
  if (requests.length === 0 && gaps.length === 0) return "";
  const lines = ["## 外部真实渲染证据交接（系统生成，非人工接受）", ""];
  for (const request of requests.slice(-3)) {
    lines.push(
      `- 请求：${request.requestId}（${request.status}，行为指纹 ${request.behaviorFingerprint.slice(0, 16)}…，协议 ${request.protocolVersion}）`,
      `- 原因：${request.reason}`,
      `- 范围：${request.requiredByStages.join("/")} 出口需要；导入不改变行为指纹，也不使 build/unit/functional 证据失效`,
    );
    for (const command of request.commands.filter((item) => item.id === "run" || item.id === "import")) {
      lines.push(`- 命令（${command.id}）：\`${command.command}\``);
    }
    if (request.missingConfig.length > 0) {
      lines.push(`- 待补配置：${request.missingConfig.join("；")}`);
    }
  }
  if (gaps.length > 0) {
    lines.push("", renderDegradationTemplate(gaps));
  }
  if (open.length > 0) {
    lines.push("", "- 何时需要：界面类需求 / 含前端静态资源变更；现有 smoke 证据无 SMOKE_BROWSER_OK 且未被真人接受风险。");
  }
  return lines.join("\n");
}

/** Status rendering helper for state display (read-only). */
export function renderCapabilitiesSection(state: RequirementState): string {
  const capabilities = state.capabilities;
  if (!capabilities) return "";
  const browser = capabilities.browser;
  return [
    "### 环境能力与降级",
    `- 浏览器：${browser.available ? `可用（${browser.path ?? browser.source}）` : `不可用（${browser.reason ?? "原因未知"}）`}；已尝试 ${browser.tried.length} 个候选`,
    `- 工具：${Object.entries(capabilities.tools).map(([name, tool]) => `${name}=${tool.available ? "可用" : "缺失"}`).join("，")}`,
    `- 降级草稿：${(state.evidenceGaps ?? []).map((gap) => `${gap.key}:${gap.status}${gap.escalationId ? `（${gap.escalationId}）` : ""}`).join("、") || "（无）"}`,
  ].join("\n");
}
