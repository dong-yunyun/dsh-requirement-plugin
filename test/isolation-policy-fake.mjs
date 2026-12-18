// Fake Host tool-layer runtime for tests (stubs agent.ctx.tools.restrict/guard + ctx.tools.getAll).
// It never pretends to be a Host-issued proof; it records what the plugin asked for so tests can
// assert policy application, visible-set verification, fail-closed behaviour and release recovery.
import { sha256, stableStringify } from "../lib/util.js";

export const INHERITED_TOOLS = [
  "todo", "read", "read_image", "write", "edit", "glob", "grep", "pwsh", "bash", "shell", "jobs",
  "ask_user_question", "subagent",
];
export const PLUGIN_TOOLS = [
  "req_test_basis", "req_artifact", "req_status", "req_brief", "req_escalate", "req_question",
  "req_scope_confirm", "req_review_input", "req_review_submit", "req_verify", "req_advance",
];

export function makeFakeIsolationRuntime(options = {}) {
  const agents = new Map();
  const stateByAgent = new WeakMap();
  const calls = { restrict: [], guard: [], apply: 0, release: 0, releases: [], guardRejections: [] };
  const config = {
    supported: options.supported !== false,
    missing: options.missing ?? [],
    applyThrows: options.applyThrows ?? false,
    releaseThrows: options.releaseThrows ?? false,
    visibleAfterApply: options.visibleAfterApply,
    visibleAfterRelease: options.visibleAfterRelease,
    extraVisible: options.extraVisible ?? [],
  };
  const addAgent = (id) => {
    const agent = {
      id,
      ctx: {
        tools: {
          restrict: (opts) => {
            calls.restrict.push({ id, allow: opts.allow, deny: opts.deny });
            return () => {
              const s = stateByAgent.get(agent);
              if (s) s.restricted = false;
            };
          },
          guard: (fn) => {
            calls.guard.push({ id });
            const s = stateByAgent.get(agent);
            if (s) s.guardFn = fn;
            return () => {
              const s = stateByAgent.get(agent);
              if (s) s.guardFn = undefined;
            };
          },
        },
      },
    };
    agents.set(id, agent);
    return agent;
  };
  const baselineVisible = options.baselineVisible ?? [...INHERITED_TOOLS, ...PLUGIN_TOOLS];
  const runtime = {
    calls,
    agents,
    addAgent,
    config,
    policy: options.policy,
    probe: () => {
      if (!config.supported) {
        return { supported: false, missing: config.missing.length ? config.missing : ["restrict"], reason: "fake unsupported" };
      }
      return { supported: true, missing: [] };
    },
    resolveAgent: (sessionID) => agents.get(sessionID),
    apply: (agent, policy, applyAt = "open-assignment") => {
      calls.apply += 1;
      if (config.applyThrows) throw new Error("fake apply failure");
      const s = stateByAgent.get(agent) ?? {};
      stateByAgent.set(agent, s);
      const fakeHandle = {
        dispose: () => {
          if (config.releaseThrows) throw new Error("fake release failure");
          try {
            s.restrictDispose?.();
            s.guardDispose?.();
          } catch {
            /* ignore */
          }
          s.restricted = false;
          s.guardFn = undefined;
          s.restrictDispose = undefined;
          s.guardDispose = undefined;
        },
      };
      let visible;
      if (typeof config.visibleAfterApply === "function") visible = config.visibleAfterApply(policy);
      else if (Array.isArray(config.visibleAfterApply)) visible = [...config.visibleAfterApply];
      else visible = [...new Set([...policy.inheritedAllow, ...policy.pluginAllow, ...config.extraVisible])].sort();
      s.restricted = true;
      s.visible = [...visible];
      const guardFn = (call) => {
        const name = typeof call === "string" ? call : call?.name;
        if (name && (policy.pluginAllow.includes(name) || name === "todo")) return true;
        throw new Error(`[ERR-TEST-072] 隔离 assignment 策略拒绝插件工具${name ? `「${name}」` : ""}`);
      };
      s.guardDispose = agent.ctx.tools.guard(guardFn);
      s.restrictDispose = agent.ctx.tools.restrict({ allow: [...policy.inheritedAllow], deny: [...policy.knownInheritedBlocked] });
      s.guardFn = guardFn;
      const snapshot = {
        version: policy.version,
        inheritedAllow: policy.inheritedAllow.filter((name) => visible.includes(name)),
        inheritedBlocked: policy.knownInheritedBlocked.filter((name) => !visible.includes(name)),
        pluginAllow: policy.pluginAllow.filter((name) => visible.includes(name)),
        pluginArtifactKinds: policy.pluginArtifactKinds,
        visibleTools: [...visible].sort(),
        policyDigest: sha256(
          stableStringify({
            version: policy.version,
            inheritedAllow: [...policy.inheritedAllow].sort(),
            pluginAllow: [...policy.pluginAllow].sort(),
            visibleTools: [...visible].sort(),
          }),
        ),
        attestation: "plugin-applied-host-tool-policy",
        applyAt,
        appliedAt: new Date().toISOString(),
        baselineVisibleTools: [...baselineVisible],
      };
      return { dispose: fakeHandle.dispose, snapshot, baselineVisibleTools: [...baselineVisible] };
    },
    release: (agent, handle) => {
      calls.release += 1;
      try {
        handle.dispose();
      } catch (error) {
        calls.releases.push({ error: error.message });
        return { released: false, visibleToolsAfter: runtime.visibleTools(agent), reason: error.message };
      }
      const s = stateByAgent.get(agent);
      if (s) s.visible = [...baselineVisible];
      const after = runtime.visibleTools(agent);
      const restored = after.join(",") === [...baselineVisible].sort().join(",");
      calls.releases.push({ restored });
      return restored
        ? { released: true, visibleToolsAfter: after }
        : { released: false, visibleToolsAfter: after, reason: "可见工具集未恢复基线" };
    },
    visibleTools: (agent) => {
      const override = config.visibleAfterApply;
      const s = stateByAgent.get(agent);
      if (config.visibleAfterRelease !== undefined && config.releaseThrows) {
        return Array.isArray(config.visibleAfterRelease) ? [...config.visibleAfterRelease] : [...baselineVisible];
      }
      if (s?.restricted && Array.isArray(override)) return [...override];
      if (s?.restricted && s.visible) return [...s.visible].sort();
      return [...baselineVisible].sort();
    },
    /** Simulate a tool call against the current guard state (for policy-rejection assertions). */
    callTool: (agent, name) => {
      const s = stateByAgent.get(agent);
      if (s?.restricted && s.guardFn) {
        try {
          return { allowed: Boolean(s.guardFn({ name })) };
        } catch (error) {
          calls.guardRejections.push({ agentId: agent.id, name, error: error.message });
          return { allowed: false, error: error.message };
        }
      }
      return { allowed: true };
    },
  };
  return runtime;
}
