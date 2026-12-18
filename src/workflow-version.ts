/**
 * Workflow rule version (user-confirmed legacy policy).
 *
 * - New requirements are created with `workflowVersion: 2` and follow the current (new) rules.
 * - In-flight requirements created before this field existed load as legacy (`workflowVersion: 1`)
 *   and keep legacy compatibility + an explicit warning; migration is explicit, never implicit.
 * - `isWorkflowV2` is the single switch for strict rules added after this field existed.
 */
import type { RequirementState } from "./types.js";

export const LEGACY_WORKFLOW_VERSION = 1 as const;
export const CURRENT_WORKFLOW_VERSION = 2 as const;

export type WorkflowVersion = typeof LEGACY_WORKFLOW_VERSION | typeof CURRENT_WORKFLOW_VERSION;

/** Effective workflow version of a state; missing/unknown values map to legacy (1). */
export function workflowVersionOf(state: Pick<RequirementState, "workflowVersion"> | undefined): WorkflowVersion {
  return state?.workflowVersion === CURRENT_WORKFLOW_VERSION
    ? CURRENT_WORKFLOW_VERSION
    : LEGACY_WORKFLOW_VERSION;
}

/** True for new requirements created under the current rule version. */
export function isWorkflowV2(state: Pick<RequirementState, "workflowVersion"> | undefined): boolean {
  return workflowVersionOf(state) === CURRENT_WORKFLOW_VERSION;
}

/** True for in-flight requirements created before workflowVersion existed (mapped to v1). */
export function isLegacyRequirement(state: Pick<RequirementState, "workflowVersion"> | undefined): boolean {
  return workflowVersionOf(state) === LEGACY_WORKFLOW_VERSION;
}

/** Human-readable warning shown for legacy states; undefined for current (v2) requirements. */
export function legacyWorkflowWarning(
  state: Pick<RequirementState, "workflowVersion"> | undefined,
): string | undefined {
  if (!isLegacyRequirement(state)) return undefined;
  return `旧需求（workflowVersion=1/legacy）：按旧规则兼容运行，新增严格规则不追溯；如需新规则请显式迁移（req_doctor --migrate / 迁移链）。`;
}
