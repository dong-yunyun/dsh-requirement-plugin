/**
 * Plugin-applied Host tool-layer policy for the `design-isolation` assignment (TODO 44).
 *
 * The DSH Host exposes three per-Agent primitives (see docs/2026-12-18-host-capability-probe.md):
 *   - `agent.ctx.tools.restrict({ allow, deny })` — hides/rejects inherited tools (returns a disposer)
 *   - `agent.ctx.tools.guard(fn)` — monotonic execution-layer rejection for scope-registered tools
 *   - `ctx.tools.getAll(agent)` — the actual visible tool set of an Agent
 *
 * There is NO Host-native assignment API, no Host-issued policy digest and no read isolation. The
 * snapshot/digest below is computed by the plugin and explicitly marked as such; it is never
 * presented as a Host-signed proof. When any primitive is unavailable, cannot be applied, or the
 * visible tool set does not match the whitelist, callers must fail closed.
 */
import { TEST_DESIGN_ISOLATION_TOOL_POLICY } from "./constants.js";
import type { AssignmentToolPolicySnapshot } from "./types.js";
import { sha256, stableStringify } from "./util.js";

export const ISOLATION_POLICY_VERSION = 1;
export const POLICY_ATTESTATION = "plugin-applied-host-tool-policy" as const;

export interface IsolationToolPolicy {
  version: number;
  inheritedAllow: string[];
  pluginAllow: string[];
  pluginArtifactKinds?: Record<string, string[]>;
  knownInheritedBlocked: string[];
}

export function isolationToolPolicy(): IsolationToolPolicy {
  const source = TEST_DESIGN_ISOLATION_TOOL_POLICY;
  return {
    version: source.version,
    inheritedAllow: [...source.inheritedAllow],
    pluginAllow: [...source.pluginAllow],
    pluginArtifactKinds: Object.fromEntries(
      Object.entries(source.pluginArtifactKinds).map(([key, value]) => [key, [...value]]),
    ),
    knownInheritedBlocked: [...source.knownInheritedBlocked],
  };
}

export interface IsolationPolicyProbe {
  supported: boolean;
  missing: string[];
  reason?: string;
}

/** Restricted runtime handle returned by `apply`, storing the disposer + pre-apply baseline. */
export interface IsolationPolicyHandle {
  dispose: () => void;
  snapshot: AssignmentToolPolicySnapshot;
  baselineVisibleTools: string[];
}

export interface IsolationPolicyRuntime {
  probe(): IsolationPolicyProbe;
  resolveAgent(sessionID: string): unknown | undefined;
  apply(
    agent: unknown,
    policy: IsolationToolPolicy,
    applyAt?: AssignmentToolPolicySnapshot["applyAt"],
  ): IsolationPolicyHandle;
  release(agent: unknown, handle: IsolationPolicyHandle): {
    released: boolean;
    visibleToolsAfter: string[];
    reason?: string;
  };
  visibleTools(agent: unknown): string[];
}

function toolNameOf(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  for (const key of ["name", "toolName", "tool"]) {
    const hit = record[key];
    if (typeof hit === "string") return hit;
    if (hit && typeof hit === "object") {
      const nested = toolNameOf(hit);
      if (nested) return nested;
    }
  }
  const exec = record.exec;
  if (exec) return toolNameOf(exec);
  const call = record.call;
  if (call) return toolNameOf(call);
  return undefined;
}

function toolNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names: string[] = [];
  for (const item of value) {
    const name = toolNameOf(item);
    if (name) names.push(name);
  }
  return [...new Set(names)].sort();
}

function sameSet(a: string[], b: string[]): boolean {
  const left = [...new Set(a)].sort();
  const right = [...new Set(b)].sort();
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export function expectedVisibleTools(policy: IsolationToolPolicy): string[] {
  return [...new Set([...policy.inheritedAllow, ...policy.pluginAllow])].sort();
}

export function policyDigestFor(input: {
  version: number;
  inheritedAllow: string[];
  pluginAllow: string[];
  visibleTools: string[];
}): string {
  return sha256(
    stableStringify({
      version: input.version,
      inheritedAllow: [...input.inheritedAllow].sort(),
      pluginAllow: [...input.pluginAllow].sort(),
      visibleTools: [...input.visibleTools].sort(),
    }),
  );
}

/** Verify the actual visible tool set matches the policy whitelist exactly (no extras, no missing). */
export function visibleToolsMismatch(
  policy: IsolationToolPolicy,
  visible: string[],
): string[] {
  const allowed = new Set(expectedVisibleTools(policy));
  const problems: string[] = [];
  const extras = visible.filter((name) => !allowed.has(name));
  if (extras.length > 0) problems.push(`出现白名单外工具：${extras.join("、")}`);
  for (const required of ["req_test_basis", "req_artifact"]) {
    if (!visible.includes(required)) problems.push(`缺少白名单工具：${required}`);
  }
  for (const blocked of policy.knownInheritedBlocked) {
    if (visible.includes(blocked)) problems.push(`被禁继承工具仍可见：${blocked}`);
  }
  return problems;
}

interface RawHostTools {
  restrict?: (options: { allow: string[]; deny: string[] }) => unknown;
  guard?: (fn: (input: unknown) => unknown) => unknown;
}

function rawAgentTools(agent: unknown): RawHostTools | undefined {
  try {
    const tools = (agent as { ctx?: { tools?: RawHostTools } } | undefined)?.ctx?.tools;
    return tools && typeof tools === "object" ? tools : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Build a runtime from Host objects. `input.probeAgent` is any live Agent whose scope exposes the
 * per-Agent primitives; `hostTools.getAll` is the Host tool service; `getAgent` resolves a live
 * Agent by session id. Missing anything makes `probe()` report `supported: false`.
 */
export function resolveIsolationPolicyRuntime(input: {
  hostCtx?: unknown;
  probeAgent?: unknown;
  getAgent?: (sessionID: string) => unknown | undefined;
}): IsolationPolicyRuntime {
  const hostTools = (() => {
    try {
      const tools = (input.hostCtx as { tools?: { getAll?: unknown } } | undefined)?.tools;
      return tools && typeof tools.getAll === "function" ? (tools as { getAll: (agent: unknown) => unknown }) : undefined;
    } catch {
      return undefined;
    }
  })();
  const getAll = (agent: unknown): string[] => {
    if (!hostTools) throw new Error("[ERR-TEST-073] Host ctx.tools.getAll 不可用");
    return toolNames(hostTools.getAll(agent));
  };
  const resolveAgent = (sessionID: string): unknown | undefined => {
    if (!sessionID) return undefined;
    try {
      const direct = input.getAgent?.(sessionID);
      if (direct) return direct;
      const registryList = (input.hostCtx as { agents?: { list?: () => unknown[] } } | undefined)?.agents?.list;
      if (typeof registryList === "function") {
        const list = registryList.call((input.hostCtx as { agents: unknown }).agents);
        if (Array.isArray(list)) {
          return list.find(
            (entry) =>
              (entry as { id?: string; session?: { id?: string } })?.id === sessionID ||
              (entry as { session?: { id?: string } })?.session?.id === sessionID,
          );
        }
      }
    } catch {
      return undefined;
    }
    return undefined;
  };
  const probe = (): IsolationPolicyProbe => {
    const missing: string[] = [];
    const probeTools = rawAgentTools(input.probeAgent);
    if (typeof probeTools?.restrict !== "function") missing.push("restrict");
    if (typeof probeTools?.guard !== "function") missing.push("guard");
    if (!hostTools) missing.push("getAll");
    if (typeof input.getAgent !== "function") missing.push("resolveAgent");
    return missing.length === 0
      ? { supported: true, missing: [] }
      : {
          supported: false,
          missing,
          reason:
            "Host 缺少工具层隔离原语（agent.ctx.tools.restrict / guard 或 ctx.tools.getAll / live Agent 解析）；未降级为提示词隔离。",
        };
  };
  const apply = (
    agent: unknown,
    policy: IsolationToolPolicy,
    applyAt: AssignmentToolPolicySnapshot["applyAt"] = "open-assignment",
  ): IsolationPolicyHandle => {
    const tools = rawAgentTools(agent);
    if (!tools || typeof tools.restrict !== "function") {
      throw new Error("[ERR-TEST-073] 无法对目标 Agent 施加 toolPolicy：agent.ctx.tools.restrict 不可用。");
    }
    if (typeof tools.guard !== "function") {
      throw new Error("[ERR-TEST-073] 无法对目标 Agent 施加 toolPolicy：agent.ctx.tools.guard 不可用。");
    }
    let baseline: string[];
    try {
      baseline = getAll(agent);
    } catch (error) {
      throw new Error(`[ERR-TEST-073] 无法读取目标 Agent 可见工具集：${(error as Error).message}`);
    }
    const allowedPlugin = new Set(policy.pluginAllow);
    const guardFn = (call: unknown): boolean => {
      const name = toolNameOf(call);
      if (name && allowedPlugin.has(name)) return true;
      if (name === "todo") return true;
      throw new Error(
        `[ERR-TEST-072] 隔离 assignment 策略拒绝插件工具${name ? `「${name}」` : ""}：仅允许 ${policy.pluginAllow.join("、")}（策略版本 v${policy.version}）。`,
      );
    };
    let disposeGuard: (() => void) | undefined;
    let disposeRestrict: (() => void) | undefined;
    const disposeAll = (): void => {
      const errors: string[] = [];
      for (const step of [disposeRestrict, disposeGuard]) {
        if (!step) continue;
        try {
          step();
        } catch (error) {
          errors.push((error as Error).message);
        }
      }
      disposeRestrict = undefined;
      disposeGuard = undefined;
      if (errors.length > 0) throw new Error(errors.join("；"));
    };
    try {
      const guardHandle = tools.guard(guardFn);
      disposeGuard = typeof guardHandle === "function" ? (guardHandle as () => void) : () => {};
      const restrictHandle = tools.restrict({
        allow: [...policy.inheritedAllow],
        deny: [...policy.knownInheritedBlocked],
      });
      disposeRestrict = typeof restrictHandle === "function" ? (restrictHandle as () => void) : () => {};
    } catch (error) {
      try {
        disposeAll();
      } catch {
        // compensation best effort
      }
      throw new Error(`[ERR-TEST-073] 施加工具层隔离策略失败：${(error as Error).message}`);
    }
    let visible: string[];
    try {
      visible = getAll(agent);
    } catch (error) {
      try {
        disposeAll();
      } catch {
        /* ignore */
      }
      throw new Error(`[ERR-TEST-073] 施加策略后无法读取可见工具集：${(error as Error).message}`);
    }
    const problems = visibleToolsMismatch(policy, visible);
    if (problems.length > 0) {
      try {
        disposeAll();
      } catch {
        /* ignore */
      }
      throw new Error(`[ERR-TEST-073] 隔离可见工具集与策略不符（fail-closed）：${problems.join("；")}`);
    }
    const snapshot: AssignmentToolPolicySnapshot = {
      version: policy.version,
      inheritedAllow: policy.inheritedAllow.filter((name) => visible.includes(name)),
      inheritedBlocked: policy.knownInheritedBlocked.filter((name) => !visible.includes(name)),
      pluginAllow: policy.pluginAllow.filter((name) => visible.includes(name)),
      pluginArtifactKinds: policy.pluginArtifactKinds,
      visibleTools: visible,
      policyDigest: policyDigestFor({
        version: policy.version,
        inheritedAllow: policy.inheritedAllow,
        pluginAllow: policy.pluginAllow,
        visibleTools: visible,
      }),
      attestation: POLICY_ATTESTATION,
      applyAt,
      appliedAt: new Date().toISOString(),
      baselineVisibleTools: baseline,
    };
    return {
      dispose: () => {
        disposeAll();
      },
      snapshot,
      baselineVisibleTools: baseline,
    };
  };
  const release = (
    agent: unknown,
    handle: IsolationPolicyHandle,
  ): { released: boolean; visibleToolsAfter: string[]; reason?: string } => {
    let visibleAfter: string[] = [];
    try {
      handle.dispose();
    } catch (error) {
      return {
        released: false,
        visibleToolsAfter: visibleAfter,
        reason: `释放隔离策略失败：${(error as Error).message}`,
      };
    }
    try {
      visibleAfter = getAll(agent);
    } catch (error) {
      return {
        released: false,
        visibleToolsAfter: visibleAfter,
        reason: `释放后无法读取可见工具集：${(error as Error).message}`,
      };
    }
    if (!sameSet(visibleAfter, handle.baselineVisibleTools)) {
      return {
        released: false,
        visibleToolsAfter: visibleAfter,
        reason: "释放后可见工具集未恢复基线",
      };
    }
    return { released: true, visibleToolsAfter: visibleAfter };
  };
  return {
    probe,
    resolveAgent,
    apply,
    release,
    visibleTools: (agent) => getAll(agent),
  };
}
