import { existsSync } from "node:fs";
import path from "node:path";
import type { RequirementState, Role } from "../types.js";
import { ROLE, ROLE_LABEL, STAGE_META } from "../constants.js";
import {
  createRequirementState,
  loadState,
  pickActiveRequirement,
  requirementsRoot,
  resolveRequirementId,
  saveState,
  scanStates,
  withState,
  appendEvent,
} from "../store.js";
import { withFileLock } from "../state-lock.js";
import { allocateRequirementId } from "../requirement-ids.js";
import {
  atomicWrite,
  ensureDir,
  readJson,
  nowIso,
} from "../util.js";
import {
  auditAllTrackedDeliverables,
  createBranch,
  currentBranch,
  ensureGitWorkspace,
  head,
  isWorkingTreeClean,
  missingWorkspaceExcludes,
} from "../git.js";
import { buildIgnoreTemplate, renderDeliverableCleanup } from "../deliverables.js";
import { briefText, statusText, assertRole, assertLeadSession } from "./common.js";
import { validateVerificationCommandsIssues } from "../config-check.js";
import { detectProject } from "../project-detect.js";
import { mergeDeferredDeclarations, validateDeferredDeclarations } from "../baseline-policy.js";
import type { DeferredBaselineTarget } from "../types.js";
import { probeConfiguredCommands } from "../command-probe.js";
import type { CommandProbeResult } from "../types.js";

export interface CreateInput {
  description: string;
  title?: string;
  type?: "normal" | "hotfix";
  controlDir?: string;
  codeDir?: string;
  proposer?: string;
  autoDrive?: boolean;
}

export function detectTitle(description: string): string {
  const first = description
    .replace(/\s+/g, " ")
    .split(/[。\n.!?！？]/)[0]
    .trim();
  return (first || "未命名需求").slice(0, 60);
}

/**
 * Auto-detect verification commands from the project.
 *
 * Some ecosystems (and a package.json with only a `test` script) map the same script to both
 * `unit` and `functional`. Both slots stay present because the gate requires them, but command
 * execution de-duplicates identical command strings (`executeCommandPlans` runs each unique
 * command once and shares the result), so the script never runs twice in one baseline/verify.
 */
export function autoDetectCommands(codeDir: string): Record<string, string> {
  return detectProject(codeDir).commands;
}

export async function createRequirement(
  contextControlDir: string,
  context: { agent: string; sessionID: string; config?: { testDesignLeftShift?: string } },
  input: CreateInput,
): Promise<string> {
  assertRole(context, [ROLE.lead]);
  const controlDir = path.resolve(input.controlDir ?? contextControlDir);
  const codeDir = path.resolve(input.codeDir ?? controlDir);
  const description = input.description?.trim();
  if (!description) throw new Error("需求描述不能为空。");
  ensureDir(controlDir);
  if (!existsSync(codeDir)) throw new Error(`代码目录不存在：${codeDir}`);
  // The whole workflow (clean tree, `head()`, branch creation, base..HEAD diffs) assumes a git
  // workspace, so create one instead of demanding one.
  const type = input.type === "hotfix" ? "hotfix" : "normal";
  if (type === "hotfix" && !isWorkingTreeClean(codeDir)) {
    throw new Error("热修入口要求代码目录工作区干净；请先提交或清理未提交改动。");
  }
  // Cross-process control-directory lock: ID allocation (directory names + persistent sequence)
  // and creation are atomic, so two concurrent req_create calls never collide or overwrite.
  return withFileLock(
    path.join(requirementsRoot(controlDir), ".create.lock"),
    { sessionID: context.sessionID },
    async () => {
      const gitInfo = ensureGitWorkspace(codeDir);
      const scanBefore = scanStates(controlDir);
      const id = allocateRequirementId(controlDir);
      const branch = type === "hotfix" ? `hotfix/${id}` : `req/${id}`;
      let baseCommit: string | undefined;
      if (type === "hotfix") {
        baseCommit = head(codeDir);
        createBranch(codeDir, branch);
      }
      const commands = autoDetectCommands(codeDir);
      const state = createRequirementState({
        controlDir,
        codeDir,
        id,
        title: input.title?.trim() || detectTitle(description),
        description,
        type,
        proposer: input.proposer?.trim() || "user",
        branch,
        autoDrive: input.autoDrive !== false,
      });
      state.leadSessionID = context.sessionID;
      // TODO 49: snapshot the host left-shift policy at creation; later config changes do not
      // affect this requirement.
      state.testDesignLeftShiftPolicy =
        context.config?.testDesignLeftShift === "risk" ? "risk" : "off";
      state.defectReportVersion = state.defectReportVersion ?? 1;
      state.config.commands = commands;
      state.config.autoDetected = true;
      if (baseCommit) state.baseCommit = baseCommit;
      if (type === "hotfix") {
        state.developmentStartedAt = undefined;
      }
      saveState(state);
      appendEvent(controlDir, id, {
        at: nowIso(),
        actor: context.agent,
        action: "requirement.configured",
        stage: state.stage,
        revision: state.revision,
        detail: {
          commands,
          branch,
          baseCommit: baseCommit ?? null,
          ...(scanBefore.corrupted.length
            ? {
                corrupted: scanBefore.corrupted.map((entry) => ({
                  id: entry.id,
                  code: entry.code,
                  error: entry.error,
                })),
              }
            : {}),
          git: {
            initialized: gitInfo.initialized,
            baselineCommit: gitInfo.baselineCommit ?? null,
          },
        },
      });
      const corruptedLines = scanBefore.corrupted.map(
        (entry) => `- ⚠ 无法读取：${entry.id}（${entry.code}: ${entry.error}）`,
      );
      const ignoreTemplate = buildIgnoreTemplate();
      const missingExcludes = missingWorkspaceExcludes(codeDir);
      const trackedAudit = gitInfo.baselineCommit || !gitInfo.initialized
        ? auditAllTrackedDeliverables(codeDir)
        : { violations: [] as Array<{ path: string }> };
      const cleanupBlock =
        trackedAudit.violations.length > 0
          ? renderDeliverableCleanup(trackedAudit.violations, codeDir)
          : "";
      return [
        `已创建需求 ${id}（${state.title}）。`,
        `- 类型：${type}`,
        `- 阶段：${state.stage}`,
        `- 流程版本：v${state.workflowVersion ?? 1}`,
        `- 控制目录：${controlDir}`,
        `- 代码目录：${codeDir}`,
        `- 分支：${branch}`,
        `- 基线提交：${baseCommit ?? "(开发入口创建分支时记录)"}`,
        `- git 工作区：${gitInfo.initialized ? "已初始化" : "已有"}${gitInfo.baselineCommit ? `（基线提交 ${gitInfo.baselineCommit.slice(0, 12)}）` : ""}`,
        ...(gitInfo.excluded?.length
          ? [
              `- 警告：以下过程/结果产物未进入基线提交（保留在本地）：${gitInfo.excluded.slice(0, 10).join("、")}${gitInfo.excluded.length > 10 ? ` 等 ${gitInfo.excluded.length} 个` : ""}`,
            ]
          : []),
        `- 忽略规则分组（${ignoreTemplate.groups.length} 组 / ${ignoreTemplate.patterns.length} 条；写入 .git/info/exclude，仅本克隆本地设置，不改 .gitignore、不删本地文件；团队共享忽略请人工维护 .gitignore）：`,
        ...ignoreTemplate.groups.map(
          (group) => `  - ${group.label}：${group.patterns.join("、")}`,
        ),
        ...(missingExcludes.length > 0 && !gitInfo.baselineCommit
          ? [
              `- 检测到已有仓库：默认未修改忽略规则（.git/info/exclude 尚缺 ${missingExcludes.length} 条）；如需初始化过程产物忽略并清理索引，调用 req_scaffold({mode:"migrate-ignore", apply:false}) 预览 / 带 confirm:true 执行。`,
            ]
          : []),
        ...(trackedAudit.violations.length > 0
          ? [
              `- 警告：仓库已追踪 ${trackedAudit.violations.length} 个禁止入库产物；清理（保留本地文件、不改写历史）：`,
              cleanupBlock,
            ]
          : []),
        ...(corruptedLines.length
          ? [
              "- 警告：存在无法读取的需求目录（未参与 ID 复用、不会被覆盖；请修复或恢复）：",
              ...corruptedLines,
            ]
          : []),
        `- 构建/测试命令：${JSON.stringify(commands)}`,
        "",
        type === "normal"
          ? '下一步：询问需求提出人是否使用简易模式（ask_user_question），然后调用 req_mode(action="set", mode="simple"|"standard")；随后按阶段调用 req_brief 并用 subagent 调起作者角色。'
          : "下一步：调用 req_brief 获取当前角色简报；热修从开发阶段开始，不支持简易模式。",
      ].join("\n");
    },
  );
}

function corruptedLines(corrupted: Array<{ id: string; code: string; error: string }>): string[] {
  return corrupted.map((entry) => `- ⚠ 无法读取：${entry.id}（${entry.code}: ${entry.error}）`);
}

export async function listRequirements(controlDir: string): Promise<string> {
  const scan = scanStates(controlDir);
  const warnings = corruptedLines(scan.corrupted);
  if (scan.states.length === 0 && warnings.length === 0) return "当前项目还没有需求。";
  const lines: string[] = [];
  if (scan.states.length > 0) {
    lines.push(
      "# 需求列表",
      "",
      "| ID | 标题 | 类型 | 阶段 | 状态 | 分支 | 更新时间 |",
      "|---|---|---|---|---|---|---|",
    );
    for (const state of scan.states) {
      lines.push(
        `| ${state.id} | ${state.title.replace(/\|/g, "\\|")} | ${state.type} | ${state.stage} | ${state.status} | ${state.branch} | ${state.updatedAt} |`,
      );
    }
    lines.push("");
  }
  if (warnings.length > 0) {
    lines.push(
      "## 无法读取的需求目录（ERR-STORE-010）",
      "",
      ...warnings,
      "",
      "请手动修复/恢复损坏的 state.json；插件不会跳过它们重新分配或覆盖同名需求。",
      "",
    );
  }
  return lines.join("\n");
}

export function getStatus(
  controlDir: string,
  id: string | undefined,
  sessionID?: string,
  _config?: Record<string, unknown>,
): string {
  if (id) return statusText(loadState(controlDir, id));
  const scan = scanStates(controlDir);
  const active = pickActiveRequirement(scan.states, sessionID);
  const warnings = corruptedLines(scan.corrupted);
  if (active) {
    const text = statusText(active);
    if (warnings.length === 0) return text;
    return [
      text,
      "",
      "## 无法读取的需求目录（ERR-STORE-010）",
      "",
      ...warnings,
    ].join("\n");
  }
  return listRequirementsSync(controlDir);
}

function listRequirementsSync(controlDir: string): string {
  const scan = scanStates(controlDir);
  const warnings = corruptedLines(scan.corrupted);
  if (scan.states.length === 0 && warnings.length === 0) return "当前项目还没有需求。";
  const lines: string[] = [];
  if (scan.states.length > 0) {
    lines.push("# 需求列表", "", "| ID | 标题 | 阶段 | 状态 |", "|---|---|---|---|");
    for (const state of scan.states) {
      lines.push(`| ${state.id} | ${state.title.replace(/\|/g, "\\|")} | ${state.stage} | ${state.status} |`);
    }
    lines.push("");
  }
  if (warnings.length > 0) {
    lines.push("## 无法读取的需求目录（ERR-STORE-010）", "", ...warnings, "");
  }
  return lines.join("\n");
}

export function getBrief(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: { requirementId?: string; role?: string; batchId?: string },
): string {
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  const state = loadState(controlDir, id);
  const meta = STAGE_META[state.stage];
  const requested = (input.role as Role | undefined) ?? meta.author ?? ROLE.lead;
  if (context.agent !== ROLE.lead && context.agent !== requested) {
    throw new Error(
      `当前 Agent 是 ${context.agent}，不能获取 ${requested} 的简报。请由主控获取并转交。`,
    );
  }
  return briefText(state, requested, input.batchId ? { batchId: input.batchId } : undefined);
}

export async function configureCommands(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: {
    requirementId?: string;
    commands?: Record<string, string>;
    redetect?: boolean;
    probe?: boolean | "auto";
    baselineDeferred?: DeferredBaselineTarget[];
    evidenceFormat?: string;
    evidenceFormats?: Record<string, string>;
    aggregates?: Record<string, { includes?: string[]; proof?: string }>;
    nfrGuidance?: string;
  },
): Promise<string> {
  assertRole(context, [ROLE.lead]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  const entry = loadState(controlDir, id);
  assertLeadSession(entry, context);
  const submitted = input.commands ?? {};
  // OPT-07 / I3 / H6 configuration validation (fail closed with ERR-CFG-030).
  const EVIDENCE_FORMATS = ["auto", "junit", "json", "tap", "pytest", "go-test-json", "none"];
  if (input.evidenceFormat !== undefined && !EVIDENCE_FORMATS.includes(String(input.evidenceFormat))) {
    throw new Error(`[ERR-CFG-030] 非法 evidenceFormat：${input.evidenceFormat}（允许：${EVIDENCE_FORMATS.join("、")}）。`);
  }
  if (input.evidenceFormats !== undefined) {
    if (!input.evidenceFormats || typeof input.evidenceFormats !== "object") {
      throw new Error("[ERR-CFG-030] evidenceFormats 必须是按槽位的格式映射对象。");
    }
    for (const [slot, format] of Object.entries(input.evidenceFormats)) {
      if (!EVIDENCE_FORMATS.includes(String(format))) {
        throw new Error(`[ERR-CFG-030] evidenceFormats.${slot} 非法格式：${String(format)}。`);
      }
    }
  }
  if (input.aggregates !== undefined) {
    const aggregates = input.aggregates;
    if (!aggregates || typeof aggregates !== "object") {
      throw new Error("[ERR-CFG-030] aggregates 必须是对象（仅允许 functional 聚合 build/unit）。");
    }
    for (const [slot, entryValue] of Object.entries(aggregates)) {
      if (slot !== "functional") {
        throw new Error(`[ERR-CFG-030] aggregates 只允许声明 functional 包含 build/unit（不允许 ${slot}）。`);
      }
      const includes = entryValue?.includes;
      if (
        !Array.isArray(includes) ||
        includes.length === 0 ||
        includes.some((item) => item !== "build" && item !== "unit")
      ) {
        throw new Error("[ERR-CFG-030] aggregates.functional.includes 只允许 build/unit 且非空。");
      }
      if (entryValue?.proof !== "structured") {
        throw new Error("[ERR-CFG-030] aggregates.functional.proof 必须为 structured（不能靠命令名推断聚合）。");
      }
    }
  }
  if (input.nfrGuidance !== undefined && input.nfrGuidance !== "full" && input.nfrGuidance !== "compact") {
    throw new Error(`[ERR-CFG-030] 非法 nfrGuidance：${String(input.nfrGuidance)}（只允许 full/compact，且只影响展示详细度，不改变门禁）。`);
  }
  let probeResults: CommandProbeResult[] = [];
  let warnings: string[] = [];
  // TODO 94: validate deferred declarations against the prospective command set BEFORE writing.
  let normalizedDeferred = entry.config.baselineDeferred;
  if (input.baselineDeferred !== undefined) {
    const prospectiveCommands = input.redetect
      ? autoDetectCommands(entry.codeDir)
      : { ...entry.config.commands, ...submitted };
    const probeState = {
      ...entry,
      config: { ...entry.config, commands: prospectiveCommands },
    } as typeof entry;
    const merged = mergeDeferredDeclarations(
      { ...probeState, config: { ...probeState.config, baselineDeferred: entry.config.baselineDeferred } },
      input.baselineDeferred,
    );
    const declarationCheck = validateDeferredDeclarations(probeState, merged);
    if (!declarationCheck.ok) {
      throw new Error(
        `基线后置声明非法（未写入配置）：\n- ${declarationCheck.issues.join("\n- ")}`,
      );
    }
    normalizedDeferred = declarationCheck.normalized;
  }
  if (!input.redetect) {
    for (const [name, command] of Object.entries(submitted)) {
      if (!name.trim() || !String(command ?? "").trim()) {
        throw new Error("命令名和命令内容不能为空。");
      }
    }
    // TODO 93: validate grammar + static resolution BEFORE any state mutation/write.
    const issues = validateVerificationCommandsIssues(submitted, entry.codeDir);
    const errors = issues.filter((entry) => entry.severity === "error");
    warnings = issues.filter((entry) => entry.severity === "warning").map((entry) => entry.message);
    if (errors.length > 0) {
      throw new Error(`验证配置自检未通过：\n- ${errors.map((item) => item.message).join("\n- ")}`);
    }
    // Optional safe read-only probe (req_config(probe=true)): failed -> reject and write nothing;
    // best-effort/timeout are warnings and still written.
    if (input.probe === true || input.probe === "auto") {
      probeResults = await probeConfiguredCommands(submitted, {
        cwd: entry.codeDir,
        previous: entry.commandProbes,
      });
      const failed = probeResults.filter((result) => result.probe === "failed");
      if (failed.length > 0) {
        throw new Error(
          `命令探针失败（未写入配置）：\n- ${failed
            .map((result) => `[${result.slot}] ${result.error ?? "无法执行"}`)
            .join("\n- ")}`,
        );
      }
      warnings.push(
        ...probeResults
          .filter((result) => result.probe === "best-effort" || result.probe === "timeout")
          .map((result) => `[${result.slot}] 探针 best-effort：${result.error ?? result.probe}`),
      );
    }
  }
  return withState(
    controlDir,
    id,
    { actor: context.agent, action: "config.commands" },
    (state) => {
      assertLeadSession(state, context);
      if (input.evidenceFormat !== undefined) {
        state.config.evidenceFormat = input.evidenceFormat as RequirementState["config"]["evidenceFormat"];
      }
      if (input.evidenceFormats !== undefined) {
        state.config.evidenceFormats = {
          ...(state.config.evidenceFormats ?? {}),
          ...(input.evidenceFormats as Record<string, never>),
        };
      }
      if (input.aggregates !== undefined) {
        state.config.aggregates = input.aggregates as RequirementState["config"]["aggregates"];
      }
      if (input.nfrGuidance !== undefined) {
        state.config.nfrGuidance = input.nfrGuidance as "full" | "compact";
      }
      if (input.redetect) {
        state.config.commands = autoDetectCommands(state.codeDir);
        state.config.autoDetected = true;
      } else {
        for (const [name, command] of Object.entries(submitted)) {
          state.config.commands[name] = command.trim();
        }
        state.config.autoDetected = false;
        if (normalizedDeferred !== undefined) {
          state.config.baselineDeferred = normalizedDeferred;
        }
        if (probeResults.length > 0) {
          state.commandProbes = { ...(state.commandProbes ?? {}) };
          for (const result of probeResults) {
            if (result.slot) state.commandProbes[result.slot] = result;
            appendEvent(controlDir, id, {
              at: result.at,
              actor: context.agent,
              action: "command.probe",
              stage: state.stage,
              revision: state.revision,
              detail: {
                slot: result.slot ?? null,
                executable: result.command,
                resolvedPath: result.resolvedPath ?? null,
                result: result.probe,
                version: result.version ?? null,
                cached: result.cached === true,
              },
            });
          }
        }
      }
      return [
        `已更新构建/测试命令：`,
        JSON.stringify(state.config.commands, null, 2),
        ...(warnings.length ? ["", "警告：", ...warnings.map((line) => `- ${line}`)] : []),
        ...(probeResults.length
          ? [
              "",
              "命令探针：",
              ...probeResults.map(
                (result) =>
                  `- ${result.slot ?? "(command)"}：${result.probe}${result.version ? ` version=${result.version}` : ""}${result.cached ? "（缓存）" : ""}`,
              ),
            ]
          : []),
      ].join("\n");
    },
  );
}

