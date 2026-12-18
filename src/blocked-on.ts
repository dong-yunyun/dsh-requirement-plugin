/**
 * Derived `blockedOn` (TODO 31 / A2).
 *
 * `blockedOn` used to be a single field written and cleared by several services, so concurrent
 * blockers overwrote each other and `review.advance` cleared an unrelated block. It is now derived
 * from the source-of-truth state:
 *
 * - open blocking questions       → human_question
 * - open human escalations        → human_escalation
 * - scope waiting for the human   → human_scope (standard clarification with both artifacts ready
 *                                    and scope not frozen, or conditional feasibility unaccepted)
 *
 * The legacy `state.blockedOn` field is kept for old state files / display compatibility, but it
 * is only ever written by the centralized normalization (`syncBlockedOn`), never by services.
 */
import { existsSync } from "node:fs";
import type { RequirementState } from "./types.js";
import { artifactFile } from "./requirement-paths.js";
import { executionMode } from "./util.js";

export type BlockedReason = "human_question" | "human_escalation" | "human_scope";

const PRIMARY_ORDER: BlockedReason[] = ["human_escalation", "human_question", "human_scope"];

function artifactExists(state: RequirementState, kind: "clarification" | "feasibility"): boolean {
  try {
    return existsSync(artifactFile(state.controlDir, state.id, kind));
  } catch {
    return false;
  }
}

/** Every reason the requirement is currently waiting on a human, derived from state. */
export function deriveBlockedReasons(state: RequirementState): BlockedReason[] {
  const reasons: BlockedReason[] = [];
  const openQuestion = (state.questions ?? []).some(
    (question) => question.blocking && question.status === "open",
  );
  if (openQuestion) reasons.push("human_question");
  const openEscalation = (state.escalations ?? []).some(
    (escalation) => escalation.status === "open",
  );
  if (openEscalation) reasons.push("human_escalation");

  const standard = executionMode(state) !== "simple";
  const scopeStage = standard && (state.stage === "clarifying" || state.stage === "clarification_review");
  const scopeUnconfirmed =
    scopeStage &&
    !state.scope?.frozen &&
    artifactExists(state, "clarification") &&
    artifactExists(state, "feasibility");
  const conditionalUnaccepted =
    state.feasibility?.verdict === "conditional" &&
    state.scope?.feasibilityConditionsAccepted !== true;
  if (scopeUnconfirmed || conditionalUnaccepted) reasons.push("human_scope");
  return reasons;
}

/** Primary derived value for the legacy `blockedOn` field; null when nothing blocks. */
export function primaryBlockedOn(state: RequirementState): BlockedReason | null {
  const reasons = deriveBlockedReasons(state);
  for (const candidate of PRIMARY_ORDER) {
    if (reasons.includes(candidate)) return candidate;
  }
  return reasons[0] ?? null;
}

export function isBlockedOnHuman(state: RequirementState): boolean {
  return deriveBlockedReasons(state).length > 0;
}

/** Centralized write of the legacy compatibility field (called from normalize/save only). */
export function syncBlockedOn(state: RequirementState): void {
  state.blockedOn = primaryBlockedOn(state);
}
