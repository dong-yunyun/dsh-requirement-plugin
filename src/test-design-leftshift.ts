/**
 * Optional high-risk test-design left shift (TODO 49 / test-design-isolation §3.7).
 *
 * Disabled by default (`testDesignLeftShift: "off"`). When the host config was `risk` at creation
 * and the requirement is high-risk (P0 REQ, release-blocker NFR, or hotfix), the lead may call
 * `req_test_design(action="start_left_shift")` after design approval and before development
 * starts, running the existing isolation assignment / test-plan freeze flow inside `development`.
 */
import { existsSync, readFileSync } from "node:fs";
import type { RequirementState } from "./types.js";

export function leftShiftPolicyOf(state: Pick<RequirementState, "testDesignLeftShiftPolicy">): "off" | "risk" {
  return state.testDesignLeftShiftPolicy === "risk" ? "risk" : "off";
}

function artifactMarkdown(state: RequirementState, kind: "clarification" | "simple-design"): string {
  const path = state.artifacts?.[kind]?.path;
  if (!path || !existsSync(path)) return "";
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

export function leftShiftDesignText(state: RequirementState): string {
  return [
    artifactMarkdown(state, "simple-design"),
    artifactMarkdown(state, "clarification"),
  ].join("\n");
}

/** High-risk eligibility: P0 REQ, release-blocker NFR row, or hotfix type. */
export function leftShiftEligible(state: RequirementState): boolean {
  if (state.type === "hotfix") return true;
  const text = leftShiftDesignText(state);
  if (!text) return false;
  if (/release-blocker/i.test(text)) return true;
  if (/^\|\s*REQ-\d+\s*\|[^\n]*\|\s*P0\s*\|/m.test(text)) return true;
  return false;
}

export function leftShiftActive(state: RequirementState): boolean {
  return state.testDesignLeftShift === true;
}

/** Whether the requirement is currently in the optional left-shift isolation phase. */
export function leftShiftInProgress(state: RequirementState): boolean {
  return (
    leftShiftActive(state) &&
    state.stage === "development" &&
    state.testDesignPhase === "design-isolation"
  );
}

/**
 * Refresh `state.testDesignLeftShift` from the creation-time policy snapshot and current design.
 * Never clears an already-enabled left shift once started.
 */
export function syncLeftShiftEligibility(state: RequirementState): void {
  if (leftShiftActive(state)) return;
  if (leftShiftPolicyOf(state) !== "risk") return;
  if (!leftShiftEligible(state)) return;
  state.testDesignLeftShift = true;
}
