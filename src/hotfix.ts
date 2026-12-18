/**
 * Hotfix minimal entry package (TODO 71 / J10 + K9).
 *
 * A hotfix bypasses clarification, but cannot enter development without the minimal entry package:
 * a submitted, valid `hotfix-note` (problem, root-cause hypothesis, impact, reproduction/verification,
 * authorization, rollback, verification strategy) plus an authorization record (a plugin-issued
 * confirmationId / lead-attested record in the note, or a resolved escalation accepting `hotfix:<id>`).
 * Legacy hotfix requirements keep the old behaviour (warning only).
 */
import type { RequirementState } from "./types.js";
import { readArtifact } from "./store.js";
import { validateHotfixNote } from "./validation.js";
import { escalationAcceptsAnyKey } from "./escalation-match.js";
import { isWorkflowV2 } from "./workflow-version.js";

/** Whether a resolved escalation explicitly accepts this hotfix. */
export function hotfixEscalationAccepted(state: RequirementState): boolean {
  const keys = [`hotfix:${state.id}`, `hotfix:${state.id}:authorization`];
  return (state.escalations ?? []).some(
    (escalation) =>
      escalation.status === "resolved" && escalationAcceptsAnyKey(escalation, keys),
  );
}

/** Blockers for entering development on a hotfix requirement. */
export function hotfixEntryBlockers(state: RequirementState): string[] {
  if (state.type !== "hotfix") return [];
  if (!isWorkflowV2(state)) return [];
  const blockers: string[] = [];
  const registered = state.artifacts["hotfix-note"];
  if (!registered || registered.status === "superseded") {
    blockers.push(
      "[ERR-HOT-001] 热修入口要求先提交 hotfix-note（问题描述/根因假设/影响范围/复现用例与验证/热修授权/回滚策略/验证策略）：请先由开发者提交 req_artifact(kind=\"hotfix-note\")。",
    );
  } else {
    const content = readArtifact(state.controlDir, state.id, "hotfix-note") ?? "";
    const check = validateHotfixNote(content, { state });
    for (const error of check.errors) blockers.push(`[ERR-HOT-001] ${error}`);
    if (content && !/confirmationId|ESC-\d{3}|确认编号/i.test(content)) {
      blockers.push(
        "[ERR-HOT-001] hotfix-note 的「热修授权」节缺少 confirmationId（插件签发）或 ESC-NNN 引用。",
      );
    }
  }
  const auth = state.hotfixAuthorization;
  const authOk =
    Boolean(auth) &&
    String(auth!.confirmationId ?? "").trim().length > 0 &&
    String(auth!.confirmedBy ?? "").trim().length > 0;
  if (!authOk && !hotfixEscalationAccepted(state)) {
    blockers.push(
      "[ERR-HOT-001] 热修缺少授权：需要 hotfix-note 中记录的 confirmationId（Host 中介 UI 回答（插件发起）或显式标注的主控代录 lead-attested），或 resolved 的 ESC 接受项精确含 \"hotfix:<需求ID>\"。",
    );
  }
  return blockers;
}
