/**
 * TODO 92: `req_evidence_import` service (lead-only). Imports an externally executed smoke log
 * from the requirement's `external-inbox/` directory (or inline content), validates it against the
 * open refresh request + protocol + current behavior fingerprint, and writes an Evidence record
 * under the control directory (never into the code repository, never a commit).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROLE } from "../constants.js";
import { appendEvent, loadState, resolveRequirementId, withState } from "../store.js";
import { requirementDir, requirementFile } from "../requirement-paths.js";
import { PathError, resolveInside } from "../paths.js";
import { atomicWrite, ensureDir, nowIso } from "../util.js";
import { assertRole } from "./common.js";
import { applyImportedEvidence, type ExternalImportInput } from "../external-evidence.js";

const MAX_SMOKE_BYTES = 1024 * 1024;
const MAX_BROWSER_BYTES = 256 * 1024;

export async function evidenceImport(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: ExternalImportInput,
): Promise<string> {
  assertRole(context, [ROLE.lead]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  if (!input.requestId?.trim()) throw new Error("[ERR-EVEXT-001] 需要 requestId（EVREQ-NNN）。");
  if (input.kind !== "smoke" && input.kind !== "smoke-browser") {
    throw new Error('[ERR-EVEXT-005] kind 只允许 "smoke" 或 "smoke-browser"。');
  }
  const maxBytes = input.kind === "smoke-browser" ? MAX_BROWSER_BYTES : MAX_SMOKE_BYTES;
  let content: string | undefined;
  if (input.file !== undefined) {
    if (!input.file || input.file.includes("\0")) {
      throw new Error("[ERR-EVEXT-004] file 路径非法（拒绝控制字符/空路径）。");
    }
    let resolved: string;
    try {
      // Files are read strictly from <requirementDir>/external-inbox/ (no ../, absolute, symlink escape).
      const inbox = path.join(requirementDir(controlDir, id), "external-inbox");
      resolved = resolveInside(inbox, input.file).absolute;
    } catch (error) {
      if (error instanceof PathError) throw new Error(`[ERR-EVEXT-004] file 路径越界/非法：${input.file}`);
      throw error;
    }
    if (!existsSync(resolved)) {
      throw new Error(`[ERR-EVEXT-004] 外部证据文件不存在：external-inbox/${input.file}（请先把外部会话输出复制到该目录）。`);
    }
    const buffer = readFileSync(resolved);
    if (buffer.byteLength > maxBytes) {
      throw new Error(`[ERR-EVEXT-004] 外部证据文件超过 ${maxBytes} 字节上限（${buffer.byteLength}）。`);
    }
    content = buffer.toString("utf8");
  } else if (input.content !== undefined) {
    if (Buffer.byteLength(input.content, "utf8") > maxBytes) {
      throw new Error(`[ERR-EVEXT-004] 外部证据内容超过 ${maxBytes} 字节上限。`);
    }
    content = input.content;
  } else {
    throw new Error("[ERR-EVEXT-004] 需要 file（external-inbox 相对路径）或 content。");
  }
  const text = content;
  try {
    const result = await withState(
      controlDir,
      id,
      {
        actor: context.agent,
        action: "evidence.refresh.import",
        detail: { requestId: input.requestId, kind: input.kind, file: input.file ?? null },
      },
      (state) => {
        let applied;
        try {
          applied = applyImportedEvidence(state, input, text);
        } catch (error) {
          appendEvent(controlDir, id, {
            at: nowIso(),
            actor: context.agent,
            action: "evidence.refresh.import.rejected",
            stage: state.stage,
            revision: state.revision,
            detail: { requestId: input.requestId, kind: input.kind, reason: (error as Error).message },
          });
          throw error;
        }
        const logPath = requirementFile(state.controlDir, state.id, `evidence/${applied.evidence.id}-${input.kind}.log`);
        ensureDir(path.dirname(logPath));
        atomicWrite(logPath, text);
        for (const event of applied.events) {
          appendEvent(controlDir, id, {
            at: nowIso(),
            actor: context.agent,
            action: event.action,
            stage: state.stage,
            revision: state.revision,
            detail: event.detail,
          });
        }
        return applied;
      },
    );
    const warnings = result.warnings.length ? `\n- 警告：${result.warnings.join("；")}` : "";
    return [
      `已导入外部证据 ${result.evidence.id}（kind=${result.evidence.kind}，request=${result.requestId}，source=external-refresh，trust=human-attested）。`,
      `- 行为指纹未改变；build/unit/functional 既有证据不受影响；未在代码目录写文件、未产生 git 提交。`,
      `- 评审材料/状态将标注来源与协议版本（${result.evidence.external?.protocolVersion}）；该证据为人工声明，非密码学证明。${warnings}`,
      "- 下一步：req_status 查看门禁；如已处于门禁阶段可直接 req_advance。",
    ].join("\n");
  } catch (error) {
    throw error;
  }
}
