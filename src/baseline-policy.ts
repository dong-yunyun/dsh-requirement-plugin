/**
 * Baseline-deferred validation targets (TODO 94 / efficiency-followup §3.4 + §4.3).
 *
 * A new requirement often creates the very test files / scripts / build outputs its configured
 * verification commands run. Those targets don't exist at baseline time, so the author declares
 * them explicitly as deferred: the baseline skips the command instead of failing, and once the
 * target exists the command becomes a mandatory current-fingerprint verification (never waived by
 * `completed`, `expected` or `acceptedItems`).
 */
import { existsSync, statSync } from "node:fs";
import type {
  BaselineTriage,
  DeferredBaselineRecord,
  DeferredBaselineTarget,
  RequirementState,
} from "./types.js";
import { resolveInside } from "./paths.js";
import { classifyDeliverable } from "./deliverables.js";
import { VERIFICATION_COMMAND_NAMES } from "./config-check.js";
import {
  evidenceFreshForSlot,
  latestSlotEvidence,
  slotContextForState,
} from "./slot-matrix.js";

export interface DeferredValidationResult {
  ok: boolean;
  issues: string[];
  normalized: DeferredBaselineTarget[];
}

const PLACEHOLDER_REASON = /^(无|暂无|待定|tbd|todo|n\/?a|none|unknown|待补充|稍后|…|\.{2,}|-+)$/i;

/** Validate one repository-relative target path (safe relative path, not a process/result artifact). */
function validateTargetPath(
  codeDir: string,
  raw: string,
): { path?: string; error?: string } {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return { error: "targets 含空路径" };
  }
  const value = raw.trim();
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return { error: `目标路径包含 NUL/控制字符：${JSON.stringify(value)}` };
  }
  if (value.length > 400) return { error: `目标路径过长：${value.slice(0, 40)}…` };
  if (/[*?[\]{}]/.test(value)) {
    return { error: `目标路径不支持 glob（${value}）；请列出具体文件或目录路径` };
  }
  const normalized = value.replace(/\\/g, "/").replace(/^\.\//, "");
  if (
    normalized.startsWith("/") ||
    /^[A-Za-z]:/.test(normalized) ||
    normalized.startsWith("//") ||
    value.startsWith("\\")
  ) {
    return { error: `目标路径不得是绝对路径/盘符/UNC：${value}` };
  }
  const segments = normalized.split("/").filter((segment) => segment.length > 0);
  if (segments.length === 0 || segments.some((segment) => segment === ".." || segment === ".")) {
    return { error: `目标路径不得包含 .. 或 . 段：${value}` };
  }
  if (segments[0] === ".requirements" || segments.includes(".requirements")) {
    return { error: `目标路径不得指向流程过程目录 .requirements/：${value}` };
  }
  if (/^docs\/REQ-/i.test(normalized)) {
    return { error: `目标路径不得指向需求文档过程副本 docs/REQ-*：${value}` };
  }
  if (segments.some((segment) => /^evidence$/i.test(segment))) {
    return { error: `目标路径不得指向证据目录 evidence/：${value}` };
  }
  const classification = classifyDeliverable(value.endsWith("/") ? value : normalized);
  if (!classification.allowed) {
    return {
      error: `目标路径不得是过程/结果产物（${classification.label ?? classification.rule ?? "禁止入库"}）：${value}`,
    };
  }
  try {
    resolveInside(codeDir, normalized, { allowMissing: true });
  } catch (error) {
    return { error: `目标路径越界或不安全：${value}（${(error as Error).message}）` };
  }
  return { path: value.endsWith("/") ? `${normalized.replace(/\/+$/, "")}/` : normalized };
}

/** Validate and normalize deferred declarations (merge same command, reject conflicting targets). */
export function validateDeferredDeclarations(
  state: RequirementState,
  input: DeferredBaselineTarget[] | undefined,
): DeferredValidationResult {
  const issues: string[] = [];
  const normalized: DeferredBaselineTarget[] = [];
  if (input === undefined) return { ok: true, issues, normalized };
  if (!Array.isArray(input)) {
    issues.push("[ERR-BASE-001] baselineDeferred/deferredBaselineCommands 必须是数组。");
    return { ok: false, issues, normalized };
  }
  const configured = state.config?.commands ?? {};
  const targetCommand = new Map<string, string>();
  for (const raw of input) {
    if (!raw || typeof raw !== "object") {
      issues.push("[ERR-BASE-001] deferred 条目必须是对象 {command, targets, reason}。");
      continue;
    }
    const command = String((raw as DeferredBaselineTarget).command ?? "").trim();
    if (!command) {
      issues.push("[ERR-BASE-001] deferred 条目缺少 command。");
      continue;
    }
    if (command === "targeted") {
      issues.push(
        '[ERR-BASE-004] targeted 不接受基线后置声明（targeted 不进入基线，走缺陷局部回归 req_verify(scope="targeted")）。',
      );
      continue;
    }
    if (!VERIFICATION_COMMAND_NAMES.includes(command as (typeof VERIFICATION_COMMAND_NAMES)[number])) {
      issues.push(
        `[ERR-BASE-001] 未知命令槽位：${command}；允许：${VERIFICATION_COMMAND_NAMES.filter((name) => name !== "targeted").join("、")}。`,
      );
      continue;
    }
    if (!String(configured[command] ?? "").trim()) {
      issues.push(
        `[ERR-BASE-001] 声明 deferred 的命令未配置：${command}；请先用 req_config 配置命令（目标尚不存在只影响基线跳过，不能未配置命令）。`,
      );
      continue;
    }
    const rawTargets = (raw as DeferredBaselineTarget).targets;
    if (!Array.isArray(rawTargets) || rawTargets.length === 0) {
      issues.push(
        `[ERR-BASE-001] deferred 声明 ${command} 的 targets 必须是非空数组（≤20 项，仓库相对路径，例如 ["test/unit/feature.test.mjs"]）。`,
      );
      continue;
    }
    if (rawTargets.length > 20) {
      issues.push(`[ERR-BASE-001] deferred 声明 ${command} 的 targets 超过 20 项。`);
      continue;
    }
    const targets: string[] = [];
    for (const item of rawTargets) {
      const checked = validateTargetPath(state.codeDir, item);
      if (checked.error) {
        issues.push(`[ERR-BASE-001] deferred 声明 ${command}：${checked.error}`);
        continue;
      }
      const target = checked.path!;
      const owner = targetCommand.get(target);
      if (owner && owner !== command) {
        issues.push(
          `[ERR-BASE-001] 同一 target 不得声明给两个 command：${target}（${owner} 与 ${command}）。`,
        );
        continue;
      }
      targetCommand.set(target, command);
      if (!targets.includes(target)) targets.push(target);
    }
    const reason = String((raw as DeferredBaselineTarget).reason ?? "").trim();
    if (reason.length < 4 || PLACEHOLDER_REASON.test(reason)) {
      issues.push(
        `[ERR-BASE-001] deferred 声明 ${command} 的 reason 必须是非占位说明（≥4 字符，说明为何本需求才创建这些目标）。`,
      );
      continue;
    }
    const createdBy =
      typeof (raw as DeferredBaselineTarget).createdBy === "string"
        ? (raw as DeferredBaselineTarget).createdBy!.trim() || undefined
        : undefined;
    if (targets.length === 0) continue;
    const existing = normalized.find((entry) => entry.command === command);
    if (existing) {
      for (const target of targets) {
        if (!existing.targets.includes(target)) existing.targets.push(target);
      }
    } else {
      normalized.push({
        command,
        targets,
        reason,
        ...(createdBy ? { createdBy } : {}),
      });
    }
  }
  return { ok: issues.length === 0, issues, normalized };
}

/** Merge config-level and dev-start declarations (dev-start wins for the same command). */
export function mergeDeferredDeclarations(
  state: RequirementState,
  fromStart: DeferredBaselineTarget[] | undefined,
): DeferredBaselineTarget[] {
  const configDecls = Array.isArray(state.config?.baselineDeferred)
    ? state.config!.baselineDeferred!
    : [];
  const merged: DeferredBaselineTarget[] = configDecls.map((entry) => ({
    command: String(entry.command ?? ""),
    targets: Array.isArray(entry.targets) ? [...entry.targets] : [],
    reason: String(entry.reason ?? ""),
    ...(entry.createdBy ? { createdBy: entry.createdBy } : {}),
  }));
  if (!Array.isArray(fromStart)) return merged;
  for (const entry of fromStart) {
    if (!entry || typeof entry !== "object") {
      // Keep malformed entries for the validator to report.
      merged.push(entry as DeferredBaselineTarget);
      continue;
    }
    const command = String(entry.command ?? "").trim();
    const index = merged.findIndex((item) => item.command === command);
    const next: DeferredBaselineTarget = {
      command,
      targets: Array.isArray(entry.targets) ? [...entry.targets] : [],
      reason: String(entry.reason ?? ""),
      ...(entry.createdBy ? { createdBy: entry.createdBy } : {}),
    };
    if (index >= 0) merged[index] = next;
    else merged.push(next);
  }
  return merged;
}

/** Real-time existence check of one declared target inside `codeDir`. */
export function deferredTargetExists(codeDir: string, target: string): boolean {
  try {
    const cleaned = target.endsWith("/") ? target.replace(/\/+$/, "") : target;
    const resolved = resolveInside(codeDir, cleaned, { allowMissing: true });
    if (!existsSync(resolved.absolute)) return false;
    // A trailing-slash directory target must exist as a directory.
    if (target.endsWith("/")) {
      try {
        return statSync(resolved.absolute).isDirectory();
      } catch {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function missingTargets(state: RequirementState, record: DeferredBaselineTarget): string[] {
  return record.targets.filter((target) => !deferredTargetExists(state.codeDir, target));
}

function evidenceStatus(
  state: RequirementState,
  command: string,
): { ok: boolean; evidenceId?: string; reason: string } {
  let ctx;
  try {
    ctx = slotContextForState(state);
  } catch {
    ctx = undefined;
  }
  const latest = latestSlotEvidence(state, command);
  if (!latest) {
    return { ok: false, reason: `缺少当前 ${command} 的非 baseline 证据（请运行 req_verify(names=["${command}"])）` };
  }
  if (latest.exitCode !== 0) {
    return {
      ok: false,
      evidenceId: latest.id,
      reason: `最新 ${command} 证据 ${latest.id} 退出码为 ${latest.exitCode}`,
    };
  }
  if (!ctx) {
    return { ok: false, evidenceId: latest.id, reason: "无法计算当前槽位指纹" };
  }
  const freshness = evidenceFreshForSlot(latest, command, ctx);
  if (!freshness.fresh) {
    return {
      ok: false,
      evidenceId: latest.id,
      reason: `最新 ${command} 证据 ${latest.id} 已过期或失败（${freshness.reasons.join("；") || "指纹变化"}）`,
    };
  }
  return { ok: true, evidenceId: latest.id, reason: "" };
}

/**
 * Real-time blockers for deferred baseline targets (never mutates state).
 * - any target missing -> ERR-BASE-002 (even if baseline completed / expected / acceptedItems)
 * - targets all exist -> must have current-fingerprint passing evidence for the command -> else ERR-BASE-003
 */
export function deferredBaselineBlockers(state: RequirementState): string[] {
  const records = state.baselineTriage?.deferred ?? [];
  if (records.length === 0) return [];
  const blockers: string[] = [];
  for (const record of records) {
    const missing = missingTargets(state, record);
    if (missing.length > 0) {
      blockers.push(
        `[ERR-BASE-002] 基线后置目标未创建：${record.command}（缺失目标：${missing.join("、")}；来源：${record.createdBy ?? "未注明"}；原因：${record.reason}）。基线时已延后该命令，但最终验证要求目标必须存在；请在代码目录创建并提交目标后运行 req_verify。`,
      );
      continue;
    }
    const evidence = evidenceStatus(state, record.command);
    if (!evidence.ok) {
      blockers.push(
        `[ERR-BASE-003] 基线后置命令 ${record.command} 的目标已创建（${record.targets.join("、")}），但最终验证未通过：${evidence.reason}。请运行 req_verify(names=["${record.command}"]) 产出当前指纹下 exit=0 的证据；completed/expected/acceptedItems 均不可豁免。`,
      );
    }
  }
  return blockers;
}

export interface DeferredBaselineEvent {
  action: "baseline.deferred.promoted" | "baseline.deferred.missing";
  detail: Record<string, unknown>;
}

/**
 * Recompute deferred statuses inside a state mutation (pending -> created -> verified / missing),
 * recording evidenceId/promotedAt/verifiedAt and returning audit events to append.
 */
export function syncDeferredBaseline(
  state: RequirementState,
  now: string,
): DeferredBaselineEvent[] {
  const records = state.baselineTriage?.deferred;
  if (!records || records.length === 0) return [];
  const events: DeferredBaselineEvent[] = [];
  const leavingDevelopment = state.stage !== "development";
  for (const record of records) {
    const previous = record.status;
    const missing = missingTargets(state, record);
    let next: DeferredBaselineRecord["status"];
    let evidenceId = record.evidenceId;
    if (missing.length > 0) {
      if (leavingDevelopment) next = "missing";
      else if (missing.length === record.targets.length) next = "pending";
      else next = "created";
    } else {
      const evidence = evidenceStatus(state, record.command);
      if (evidence.ok) {
        next = "verified";
        evidenceId = evidence.evidenceId;
      } else {
        next = "created";
      }
    }
    record.status = next;
    if (next !== "pending" && !record.promotedAt) record.promotedAt = now;
    if (next === "verified") {
      record.verifiedAt = record.verifiedAt ?? now;
      if (evidenceId) record.evidenceId = evidenceId;
    } else if (evidenceId) {
      record.evidenceId = evidenceId;
    }
    if (
      (next === "created" || next === "verified") &&
      previous !== next &&
      (previous === "pending" || previous === "created")
    ) {
      events.push({
        action: "baseline.deferred.promoted",
        detail: {
          command: record.command,
          targets: record.targets,
          status: next,
          validation: next === "verified" ? "verified" : "created",
          ...(record.evidenceId ? { evidenceId: record.evidenceId } : {}),
        },
      });
    }
    if (next === "missing" && previous !== "missing") {
      events.push({
        action: "baseline.deferred.missing",
        detail: {
          command: record.command,
          targets: record.targets,
          missingTargets: missing,
          stage: state.stage,
        },
      });
    }
  }
  return events;
}

/** Build a triage record for one command deferred at baseline. */
export function makeDeferredRecord(
  declaration: DeferredBaselineTarget,
  now: string,
): DeferredBaselineRecord {
  return {
    ...declaration,
    status: "pending",
    missingTargetsAtBaseline: [...declaration.targets],
    declaredAt: now,
  };
}

/** Ensure `baselineTriage` exists with deferred array intact. */
export function attachDeferred(
  triage: BaselineTriage,
  records: DeferredBaselineRecord[],
): BaselineTriage {
  return { ...triage, ...(records.length > 0 ? { deferred: records } : {}) };
}
