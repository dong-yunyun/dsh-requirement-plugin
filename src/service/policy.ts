/**
 * `req_policy` service (TODO 18 / OPT-10): show and set the requirement policy profile.
 *
 * Default is `strict`. Tightening or setting the same value is allowed for the lead with a reason;
 * any loosening (including the first `strict -> balanced/light`) requires a resolved human
 * escalation whose acceptedItems contain the exact `policy:<profile>` key (or host config for the
 * baseline). AI roles can never loosen the policy on their own.
 */
import { ROLE } from "../constants.js";
import { loadState, resolveRequirementId, withStateDecision } from "../store.js";
import { nowIso } from "../util.js";
import {
  effectivePolicy,
  escalationAcceptedExact,
  isPolicyProfile,
  policyLooseningRequirement,
  policySummary,
  type HostPolicyConfig,
  type PolicyProfile,
  type RequirementPolicy,
} from "../policy.js";
import { assertLeadSession, assertRole } from "./common.js";

export interface PolicyActionInput {
  requirementId?: string;
  action: "show" | "set";
  defectPolicy?: string;
  gateProfile?: string;
  escalationId?: string;
  reason?: string;
}

export async function policyAction(
  controlDir: string,
  context: { agent: string; sessionID: string; config?: HostPolicyConfig },
  input: PolicyActionInput,
): Promise<string> {
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  if (input.action === "show") {
    const state = loadState(controlDir, id);
    const effective = effectivePolicy(state, context.config);
    const policy = state.policy;
    return [
      `# 缺陷/返工策略（${state.id}）`,
      `- 当前有效档位：${policySummary(effective)}`,
      `- 缺陷策略：${effective.defectPolicy}；门禁档位：${effective.gateProfile}；来源：${effective.source}`,
      ...(policy
        ? [
            `- 最近设置：by=${policy.setBy} at=${policy.setAt} reason=${policy.reason ?? "（无）"}${policy.escalationId ? ` escalationId=${policy.escalationId}` : ""}`,
          ]
        : ["- 最近设置：尚无需求级设置（使用宿主配置/默认 strict）"]),
      `- 默认档位：strict（=旧行为）；任何放宽（含首次 strict→balanced/light）必须由受信任的宿主人工配置或已 resolved 且 acceptedItems 精确包含 policy:<新档位> 的真人升级授权；AI 不得自行放宽。`,
    ].join("\n");
  }
  assertRole(context, [ROLE.lead]);
  const reason = String(input.reason ?? "").trim();
  if (reason.length < 4) {
    throw new Error("[ERR-POL-001] req_policy(set) 必须提供 reason（≥4 字符）说明设置档位的原因。");
  }
  const entry = loadState(controlDir, id);
  assertLeadSession(entry, context);
  let eventDetail: Record<string, unknown> = {};
  return withStateDecision(
    controlDir,
    id,
    {
      actor: context.agent,
      action: "policy.changed",
      detail: () => eventDetail,
    },
    (state) => {
      const current = effectivePolicy(state, context.config);
      if (input.defectPolicy !== undefined && !isPolicyProfile(input.defectPolicy)) {
        throw new Error(
          `[ERR-POL-001] 非法 defectPolicy：${String(input.defectPolicy)}（只允许 light / balanced / strict）。`,
        );
      }
      if (input.gateProfile !== undefined && !isPolicyProfile(input.gateProfile)) {
        throw new Error(
          `[ERR-POL-001] 非法 gateProfile：${String(input.gateProfile)}（只允许 light / balanced / strict）。`,
        );
      }
      if (input.defectPolicy === undefined && input.gateProfile === undefined) {
        throw new Error("[ERR-POL-001] req_policy(set) 至少提供 defectPolicy 或 gateProfile。");
      }
      const nextDefect: PolicyProfile = (input.defectPolicy as PolicyProfile | undefined) ?? current.defectPolicy;
      const nextGate: PolicyProfile =
        (input.gateProfile as PolicyProfile | undefined) ?? (state.policy?.gateProfile ?? current.gateProfile);
      let escalationId = input.escalationId;
      for (const [field, from, to] of [
        ["defectPolicy", current.defectPolicy, nextDefect],
        ["gateProfile", current.gateProfile, nextGate],
      ] as const) {
        const need = policyLooseningRequirement(from, to);
        if (!need) continue;
        const accepted = escalationAcceptedExact(state, need, input.escalationId);
        if (!accepted) {
          throw new Error(
            `[ERR-POL-001] 拒绝放宽 ${field}：当前档位 ${from}，目标档位 ${to}；放宽（含首次 strict→balanced/light）需要受信任的宿主人工配置，或已 resolved 且 acceptedItems 精确包含 "${need}" 的真人升级授权${input.escalationId ? `（指定 escalationId=${input.escalationId} 未满足）` : ""}。AI/主控不得自行降档。`,
          );
        }
        escalationId = escalationId ?? accepted.escalationId;
      }
      if (nextDefect === current.defectPolicy && nextGate === current.gateProfile) {
        return {
          commit: false,
          result: `策略档位未变化（defectPolicy=${nextDefect}；gateProfile=${nextGate}），未写入变更事件；来源：${current.source}。`,
        };
      }
      eventDetail = {
        from: current.defectPolicy,
        to: nextDefect,
        gateFrom: current.gateProfile,
        gateTo: nextGate,
        escalationId: escalationId ?? null,
        reason,
        setBy: context.agent,
      };
      const policy: RequirementPolicy = {
        defectPolicy: nextDefect,
        gateProfile: nextGate,
        setBy: context.agent,
        setAt: nowIso(),
        ...(escalationId ? { escalationId } : {}),
        reason,
      };
      state.policy = policy;
      return {
        result: [
          `已设置策略档位：defectPolicy=${current.defectPolicy}→${nextDefect}；gateProfile=${current.gateProfile}→${nextGate}。`,
          `- 原因：${reason}${escalationId ? `；授权升级：${escalationId}` : "（收紧/同档，无需真人升级）"}`,
          `- 有效档位来源：state（setBy=${context.agent} at=${policy.setAt}）；已记录审计事件 policy.changed。`,
        ].join("\n"),
      };
    },
  );
}
