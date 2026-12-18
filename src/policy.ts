/**
 * Defect/rework policy profiles (TODO 18 / OPT-10).
 *
 * The default profile is `strict`, which preserves the pre-policy behaviour. Any loosening
 * (including the first `strict -> balanced` / `strict -> light` transition) requires a trusted
 * human host configuration or a resolved human escalation whose acceptedItems contain the exact
 * `policy:<profile>` key. AI roles may only tighten the policy.
 */
import type { RequirementState } from "./types.js";

export type PolicyProfile = "light" | "balanced" | "strict";

export const POLICY_PROFILES: readonly PolicyProfile[] = ["light", "balanced", "strict"];

export interface RequirementPolicy {
  defectPolicy: PolicyProfile;
  gateProfile?: PolicyProfile;
  setBy: string;
  setAt: string;
  escalationId?: string;
  reason?: string;
}

export interface EffectivePolicy {
  defectPolicy: PolicyProfile;
  gateProfile: PolicyProfile;
  source: "state" | "config" | "default";
}

export interface HostPolicyConfig {
  policy?: PolicyProfile | string;
  defectPolicy?: PolicyProfile | string;
}

export function isPolicyProfile(value: unknown): value is PolicyProfile {
  return typeof value === "string" && (POLICY_PROFILES as readonly string[]).includes(value);
}

export function policyRank(profile: PolicyProfile): 0 | 1 | 2 {
  if (profile === "light") return 0;
  if (profile === "balanced") return 1;
  return 2;
}

/** True when `next` is looser than `current`. */
export function policyViolation(current: PolicyProfile, next: PolicyProfile): boolean {
  return policyRank(next) < policyRank(current);
}

/** The exact acceptedItems key required to loosen `current` to `next`; null when not a loosening. */
export function policyLooseningRequirement(current: PolicyProfile, next: PolicyProfile): string | null {
  return policyViolation(current, next) ? `policy:${next}` : null;
}

export function effectivePolicy(
  state: Pick<RequirementState, "policy"> | undefined,
  config?: HostPolicyConfig,
): EffectivePolicy {
  const configured = config?.defectPolicy ?? config?.policy;
  if (state?.policy && isPolicyProfile(state.policy.defectPolicy)) {
    return {
      defectPolicy: state.policy.defectPolicy,
      gateProfile: isPolicyProfile(state.policy.gateProfile) ? state.policy.gateProfile : "strict",
      source: "state",
    };
  }
  if (isPolicyProfile(configured)) {
    return { defectPolicy: configured, gateProfile: "strict", source: "config" };
  }
  return { defectPolicy: "strict", gateProfile: "strict", source: "default" };
}

/** Short human/status representation (e.g. `strict（default）`). */
export function policySummary(effective: EffectivePolicy): string {
  return `${effective.defectPolicy}（来源：${effective.source}；gate=${effective.gateProfile}）`;
}

/** Raw acceptedItems exactly matching `item` on resolved escalations (trim only, no substring). */
export function escalationAcceptedExact(
  state: Pick<RequirementState, "escalations">,
  item: string,
  escalationId?: string,
): { escalationId: string } | undefined {
  const want = item.trim();
  for (const escalation of state.escalations ?? []) {
    if (escalation.status !== "resolved") continue;
    if (escalationId && escalation.id !== escalationId) continue;
    const items = [...(escalation.acceptedItems ?? []), ...(escalation.acceptedItemKeys ?? [])];
    if (items.some((entry) => String(entry ?? "").trim() === want)) {
      return { escalationId: escalation.id };
    }
  }
  return undefined;
}
