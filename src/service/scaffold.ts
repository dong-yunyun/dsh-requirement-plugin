/**
 * `req_scaffold` service (OPT-11 / TODO 29): init scaffolding and ignore-rule migration.
 * Only the lead may call it. `preview` (default) never writes; `apply` requires `confirm:true`.
 */
import path from "node:path";
import { ROLE } from "../constants.js";
import {
  appendEvent,
  loadState,
  resolveRequirementId,
} from "../store.js";
import { nowIso } from "../util.js";
import type { ProjectStack } from "../project-detect.js";
import {
  applyIgnoreMigration,
  applyScaffold,
  planIgnoreMigration,
  planScaffold,
} from "../scaffold.js";
import { assertRole } from "./common.js";

export interface ScaffoldActionInput {
  mode?: "init" | "migrate-ignore";
  apply?: boolean;
  action?: "preview" | "apply";
  confirm?: boolean;
  stack?: ProjectStack;
  smoke?: boolean;
  smokeUrl?: string;
  serverCommand?: string;
  browser?: boolean;
  addExcludes?: boolean;
  paths?: string[];
  reason?: string;
  requirementId?: string;
  codeDir?: string;
}

export async function scaffoldAction(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: ScaffoldActionInput,
): Promise<string> {
  assertRole(context, [ROLE.lead]);
  let requirementId: string | undefined;
  let codeDir: string | undefined = input.codeDir ? path.resolve(input.codeDir) : undefined;
  try {
    requirementId = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
    const state = loadState(controlDir, requirementId);
    codeDir = state.codeDir;
  } catch {
    // No active requirement: allow explicit codeDir (CLI/pre-requirement scaffolding).
  }
  if (!codeDir) {
    throw new Error(
      "req_scaffold 需要当前在途需求或显式 codeDir 才能确定代码目录；请先创建需求或传入 codeDir。",
    );
  }
  const mode = input.mode === "migrate-ignore" ? "migrate-ignore" : "init";
  const apply = input.apply === true || input.action === "apply";
  if (apply && input.confirm !== true) {
    throw new Error(
      "[ERR-IGN-002] req_scaffold 的 apply 需要显式 confirm=true（preview 不写盘）；未确认时拒绝任何写入。",
    );
  }
  if (mode === "migrate-ignore") {
    if (!apply) {
      const plan = planIgnoreMigration(codeDir);
      return [
        "# ignore 规则迁移预览（只读，未写盘）",
        `- 代码目录：${codeDir}`,
        `- .git/info/exclude：${plan.excludePath}`,
        `- 缺失忽略模式（${plan.missingPatterns.length}）：${plan.missingPatterns.join("、") || "无"}`,
        `- 已追踪的禁止入库产物（${plan.trackedForbidden.length}）：`,
        ...plan.trackedForbidden.map((entry) => `  - ${entry.path}（${entry.label}；规则 ${entry.rule}）`),
        "",
        "可复制命令：",
        `  - 执行迁移：${plan.commands.excludes}`,
        `  - 移出索引（保留本地文件）：${plan.commands.rmCached}`,
        `  - 一次性提交（不自动执行）：${plan.commands.commit}`,
        `  - 验收：${plan.commands.verify}`,
        "- 历史 blob 不会被自动改写；如历史曾包含敏感信息，请人工评估（filter-repo/BFG 不在本流程自动执行）。",
        "- 迁移只写 .git/info/exclude（本克隆本地；不改 .gitignore、不提交、不删除本地文件）。",
      ].join("\n");
    }
    const result = applyIgnoreMigration(codeDir, {
      confirm: input.confirm === true,
      paths: input.paths,
    });
    if (requirementId) {
      try {
        appendEvent(controlDir, requirementId, {
          at: nowIso(),
          actor: context.agent,
          action: "ignore.migrated",
          stage: "development",
          revision: 0,
          detail: {
            addedPatterns: result.applied,
            removedFromIndex: result.removedFromIndex,
            paths: result.removedFromIndex,
            reason: input.reason?.trim() || "migrate-ignore",
            confirmedBy: context.agent,
          },
        });
      } catch {
        // Audit event is best-effort (no active requirement state is also valid).
      }
    }
    return [
      "# ignore 规则迁移已执行",
      `- 追加忽略模式 ${result.applied.length} 条（.git/info/exclude，未改 .gitignore）`,
      `- 已移出索引 ${result.removedFromIndex.length} 个路径（本地文件保留）：${result.removedFromIndex.join("、") || "无"}`,
      "- 未自动 commit / add -A；历史未改写。",
      `- 一次性清理提交：${result.commands.commit}`,
      `- 验收：${result.commands.verify}`,
      `- ${result.historyNote}`,
      requirementId ? "- 已记录 ignore.migrated 事件。" : "- 没有在途需求：未写 events（仅返回结果）。",
    ].join("\n");
  }

  const plan = planScaffold(codeDir, {
    stack: input.stack,
    smoke: input.smoke,
    smokeUrl: input.smokeUrl,
    serverCommand: input.serverCommand,
    browser: input.browser,
  });
  if (!apply) {
    return [
      "# 脚手架预览（只读，未写盘；apply=true 且 confirm=true 才写入）",
      `- 代码目录：${codeDir}`,
      `- 技术栈：${plan.stack}`,
      `- 将创建（${plan.files.length}）：${plan.files.map((file) => file.path).join("、") || "无"}`,
      ...plan.files.map((file) => `  - ${file.path}（${file.kind}）`),
      `- 跳过（${plan.skipped.length}）：${plan.skipped.map((item) => `${item.path}(${item.reason})`).join("、") || "无"}`,
      `- 将追加的 .git/info/exclude 模式（${plan.excludePatternsToAdd.length}）：${plan.excludePatternsToAdd.join("、") || "无"}`,
      ...(plan.notes.length ? ["说明：", ...plan.notes.map((note) => `- ${note}`)] : []),
    ].join("\n");
  }
  const result = applyScaffold(codeDir, plan, { addExcludes: input.addExcludes === true });
  if (requirementId) {
    try {
      appendEvent(controlDir, requirementId, {
        at: nowIso(),
        actor: context.agent,
        action: "scaffold.applied",
        stage: "development",
        revision: 0,
        detail: {
          stack: plan.stack,
          written: result.written,
          skipped: result.skipped,
          excludeAdded: result.excludeAdded,
        },
      });
    } catch {
      // best-effort
    }
  }
  return [
    "# 脚手架已应用",
    `- 技术栈：${plan.stack}`,
    `- 写入 ${result.written.length} 个文件：${result.written.join("、") || "无"}`,
    `- 跳过 ${result.skipped.length} 个已存在文件（不覆盖）：${result.skipped.join("、") || "无"}`,
    ...(result.excludeFile
      ? [
          `- 已向 ${result.excludeFile} 追加 ${result.excludeAdded.length} 条忽略模式（不改 .gitignore、不提交、不删本地文件）`,
        ]
      : ["- 未改 .git/info/exclude（如需追加请传 addExcludes:true）"]),
    ...(plan.notes.length ? ["说明：", ...plan.notes.map((note) => `- ${note}`)] : []),
  ].join("\n");
}
