/**
 * Read-only preflight service entry (TODO 89): shared by `req_preflight` and the CLI.
 * Never writes state/files/events and never executes configured commands.
 */
import { loadState, resolveRequirementId } from "../store.js";
import {
  formatPreflightReport,
  preflight,
  type PreflightContext,
  type PreflightInput,
} from "../protocol-preflight.js";
import {
  getProtocol,
  protocolDirectoryStatus,
  protocolStateNotices,
  protocolsForRole,
  renderProtocolAppendix,
  renderProtocolQuickRef,
} from "../protocol-registry.js";
import { ALL_PROTOCOL_IDS } from "../protocol-registry.js";

/** `req_protocol` query: full author view for one protocol id or the protocol directory. */
export function protocolView(id?: string, requirementId?: string, controlDir?: string): string {
  if (!id || !id.trim()) {
    const lines = ["# 机器校验协议目录", ""];
    lines.push(...protocolDirectoryStatus());
    lines.push("");
    for (const protocolId of ALL_PROTOCOL_IDS) {
      const protocol = getProtocol(protocolId);
      if (!protocol) continue;
      lines.push(
        `- \`${protocol.id}@${protocol.version}\`（${protocol.status}${protocol.reference ? "，引用登记" : ""}）：${protocol.summary}`,
      );
    }
    lines.push("", '调用 req_protocol(id="smoke.log") 查看完整文法、逐字 valid/invalid 示例、错误码与校验器位置。');
    return lines.join("\n");
  }
  const protocol = getProtocol(id.trim());
  if (!protocol) {
    return [
      `[ERR-PROTO-003] 协议不存在：${id}。可用协议：${ALL_PROTOCOL_IDS.join("、")}。`,
      "调用 req_protocol（不传 id）列出目录。",
    ].join("\n");
  }
  const lines = [renderProtocolQuickRef(protocol.id, { verbose: true })];
  if (protocol.deprecatedBy) {
    lines.push("", `⚠ 该协议已废弃，请改用 ${protocol.deprecatedBy}（迁移前请核对示例差异）。`);
  }
  if (requirementId && controlDir) {
    try {
      const state = loadState(controlDir, requirementId);
      const notices = protocolStateNotices(state);
      if (notices.warnings.length) {
        lines.push("", "## 当前需求的协议版本提示", ...notices.warnings.map((item) => `- ${item}`));
      }
    } catch {
      // Query must stay read-only and tolerant of an unknown requirement id.
    }
  }
  return lines.join("\n");
}

/** `req_preflight` tool implementation: read-only unified preflight report text. */
export function preflightAction(controlDir: string, input: PreflightInput & { requirementId?: string }): string {
  let state: ReturnType<typeof loadState> | undefined;
  if (input.requirementId) {
    try {
      const id = resolveRequirementId(controlDir, input.requirementId);
      state = loadState(controlDir, id);
    } catch {
      state = undefined;
    }
  }
  const ctx: PreflightContext = {
    state,
    codeDir: state?.codeDir,
    cwd: state?.codeDir,
  };
  const report = preflight(input, ctx);
  return formatPreflightReport(report);
}

/** Artifact template/brief appendix for one role's protocols (same registry rendering). */
export function roleProtocolAppendix(role: string): string {
  return renderProtocolAppendix(protocolsForRole(role));
}
