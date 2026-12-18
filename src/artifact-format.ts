/**
 * Shared Markdown formatters for structured payload rows. Both the renderer and the legacy
 * Markdown parser use these so a rendered document parses back to the same semantic model.
 */
import type { BuildToolchainPayload } from "./artifact-schema.js";

export function formatOutOfScopeRow(row: { item: string; reason?: string }): string {
  const item = String(row.item ?? "").trim();
  const reason = String(row.reason ?? "").trim();
  return reason ? `${item}：${reason}` : item;
}

export function formatBuildToolchainSection(
  payload: BuildToolchainPayload,
  heading = "## 构建与工具链",
): string {
  const scripts =
    typeof payload.buildScripts === "string"
      ? payload.buildScripts
      : `${payload.buildScripts.dir}（清理命令：${payload.buildScripts.cleanCommand}）`;
  return [
    heading,
    "",
    "| 项目 | 约定 |",
    "|---|---|",
    `| 自研源码 vs 缓存 | ${payload.sourceVsCache} |`,
    `| 版本锁定 | ${payload.versionLock} |`,
    `| 构建脚本与清理 | ${scripts} |`,
    `| 网络边界 | ${payload.networkBoundary} |`,
    `| 忽略规则与文档 | ${payload.ignoreRulesAndDocs} |`,
  ].join("\n");
}

export function formatChangeImpactSection(rows: Array<{
  target: string;
  before: string;
  after: string;
  compatibility: string;
  testsToUpdate: string;
}>): string {
  return [
    "## 变更影响",
    "",
    "| 受影响条目 | 既有内容摘要 | 变更后内容 | 兼容性 | 需更新的既有测试 |",
    "|---|---|---|---|---|",
    ...rows.map(
      (row) =>
        `| ${row.target} | ${row.before} | ${row.after} | ${row.compatibility} | ${row.testsToUpdate} |`,
    ),
  ].join("\n");
}
