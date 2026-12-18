// TODO 44: plugin-applied Host tool-layer isolation policy (fake runtime; no new roles/presets).
import test from "node:test";
import assert from "node:assert/strict";
import {
  POLICY_ATTESTATION,
  isolationToolPolicy,
  policyDigestFor,
  resolveIsolationPolicyRuntime,
  visibleToolsMismatch,
} from "../lib/isolation-policy.js";
import { TEST_DESIGN_ISOLATION_TOOL_POLICY } from "../lib/constants.js";
import { makeFakeIsolationRuntime } from "./isolation-policy-fake.mjs";

test("single-source policy: inherited allow only todo, plugin allow req_test_basis/req_artifact, no wildcard", () => {
  const policy = isolationToolPolicy();
  assert.deepEqual(policy.inheritedAllow, ["todo"]);
  assert.ok(policy.pluginAllow.includes("req_test_basis"));
  assert.ok(policy.pluginAllow.includes("req_artifact"));
  assert.ok(!policy.inheritedAllow.includes("*"));
  for (const blocked of ["read", "read_image", "write", "edit", "glob", "grep", "pwsh", "bash", "shell", "jobs", "ask_user_question", "subagent"]) {
    assert.ok(policy.knownInheritedBlocked.includes(blocked), `must list blocked ${blocked}`);
  }
  assert.ok(policy.knownInheritedBlocked.includes("read"));
  assert.notEqual(POLICY_ATTESTATION, "host-signed");
  assert.equal(TEST_DESIGN_ISOLATION_TOOL_POLICY.version, 1);
});

test("fake runtime: apply verifies visible tool set, guard rejects non-whitelisted plugin tools, release restores baseline", () => {
  const runtime = makeFakeIsolationRuntime();
  const agent = runtime.addAgent("ses_tester");
  const policy = isolationToolPolicy();
  const handle = runtime.apply(agent, policy, "open-assignment");
  assert.equal(handle.snapshot.attestation, "plugin-applied-host-tool-policy");
  assert.equal(handle.snapshot.policyDigest.length, 64);
  assert.deepEqual(handle.snapshot.visibleTools, ["req_artifact", "req_test_basis", "todo"]);
  assert.deepEqual(runtime.calls.restrict[0].allow, ["todo"]);
  // guard allows whitelist and rejects everything else (monotonic rejection).
  assert.equal(runtime.callTool(agent, "req_test_basis").allowed, true);
  assert.equal(runtime.callTool(agent, "req_artifact").allowed, true);
  assert.equal(runtime.callTool(agent, "todo").allowed, true);
  for (const denied of ["req_status", "req_escalate", "req_question", "req_scope_confirm", "req_brief"]) {
    const res = runtime.callTool(agent, denied);
    assert.equal(res.allowed, false, `${denied} must be rejected by guard`);
    assert.match(res.error, /ERR-TEST-072/);
  }
  // release disposes and restores baseline.
  const released = runtime.release(agent, handle);
  assert.equal(released.released, true);
  assert.ok(released.visibleToolsAfter.includes("read"));
  assert.equal(runtime.callTool(agent, "req_status").allowed, true);
});

test("visible set mismatch (extra read tool) and missing whitelist tool fail closed", () => {
  const policy = isolationToolPolicy();
  assert.ok(visibleToolsMismatch(policy, ["todo", "req_test_basis", "req_artifact", "read"]).some((p) => p.includes("read")));
  assert.ok(visibleToolsMismatch(policy, ["todo", "req_test_basis"]).some((p) => p.includes("req_artifact")));
  assert.deepEqual(visibleToolsMismatch(policy, ["todo", "req_test_basis", "req_artifact"]), []);
  // Real runtime path: restrict leaves an extra inherited tool visible → apply fails closed.
  const hostCtx = {
    tools: { getAll: (agent) => [...(visible.get(agent.id) ?? [])].map((name) => ({ name })) },
    agents: { get: () => agent },
  };
  const visible = new Map();
  const agent = {
    id: "tester",
    ctx: {
      tools: {
        restrict: () => {
          visible.set("tester", ["todo", "req_test_basis", "req_artifact", "read"]);
          return () => visible.delete("tester");
        },
        guard: () => () => {},
      },
    },
  };
  const real = resolveIsolationPolicyRuntime({ hostCtx, probeAgent: agent, getAgent: () => agent });
  assert.throws(() => real.apply(agent, policy), /ERR-TEST-073/);
  assert.equal(visible.has("tester"), false, "failed apply must dispose the partial restrict");
  const digest = policyDigestFor({ version: 1, inheritedAllow: ["todo"], pluginAllow: ["req_test_basis", "req_artifact"], visibleTools: ["todo", "req_test_basis", "req_artifact"] });
  assert.equal(digest.length, 64);
});

test("resolveIsolationPolicyRuntime reports unsupported without Host primitives and works with stubs", () => {
  const bare = resolveIsolationPolicyRuntime({ hostCtx: {}, probeAgent: { id: "a", ctx: {} } });
  const probe = bare.probe();
  assert.equal(probe.supported, false);
  assert.ok(probe.missing.includes("restrict"));
  assert.ok(probe.missing.includes("guard"));
  assert.ok(probe.missing.includes("getAll"));
  assert.ok(probe.missing.includes("resolveAgent"));

  // Build Host-like stubs: agent.ctx.tools.restrict/guard + ctx.tools.getAll + ctx.agents.get.
  const registeredTools = new Set(["todo", "read", "req_test_basis", "req_artifact", "req_status"]);
  const visible = new Map();
  const hostCtx = {
    tools: { getAll: (agent) => [...(visible.get(agent.id) ?? registeredTools)].map((name) => ({ name })) },
    agents: { get: (id) => (id === "tester" ? agent : undefined) },
  };
  const agent = {
    id: "tester",
    ctx: {
      tools: {
        restrict: (options) => {
          visible.set(agent.id, [...registeredTools].filter((name) => options.allow.includes(name) && !["req_test_basis", "req_artifact", "req_status"].includes(name)).concat(["req_test_basis", "req_artifact"]));
          return () => visible.delete(agent.id);
        },
        guard: () => () => {},
      },
    },
  };
  const runtime = resolveIsolationPolicyRuntime({
    hostCtx,
    probeAgent: agent,
    getAgent: (id) => (id === "tester" ? agent : undefined),
  });
  assert.equal(runtime.probe().supported, true);
  assert.equal(runtime.resolveAgent("tester"), agent);
  const handle = runtime.apply(agent, isolationToolPolicy(), "agent-created");
  assert.deepEqual(handle.snapshot.visibleTools, ["req_artifact", "req_test_basis", "todo"]);
  const released = runtime.release(agent, handle);
  assert.equal(released.released, true);
  assert.ok(released.visibleToolsAfter.includes("read"));
});
