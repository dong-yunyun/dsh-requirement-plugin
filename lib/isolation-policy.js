import { TEST_DESIGN_ISOLATION_TOOL_POLICY } from "./constants.js";
import { sha256, stableStringify } from "./util.js";
export const ISOLATION_POLICY_VERSION = 1;
export const POLICY_ATTESTATION = "plugin-applied-host-tool-policy";
export function isolationToolPolicy() {
    const source = TEST_DESIGN_ISOLATION_TOOL_POLICY;
    return {
        version: source.version,
        inheritedAllow: [
            ...source.inheritedAllow
        ],
        pluginAllow: [
            ...source.pluginAllow
        ],
        pluginArtifactKinds: Object.fromEntries(Object.entries(source.pluginArtifactKinds).map(([key, value])=>[
                key,
                [
                    ...value
                ]
            ])),
        knownInheritedBlocked: [
            ...source.knownInheritedBlocked
        ]
    };
}
function toolNameOf(value) {
    if (typeof value === "string") return value;
    if (!value || typeof value !== "object") return undefined;
    const record = value;
    for (const key of [
        "name",
        "toolName",
        "tool"
    ]){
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
function toolNames(value) {
    if (!Array.isArray(value)) return [];
    const names = [];
    for (const item of value){
        const name = toolNameOf(item);
        if (name) names.push(name);
    }
    return [
        ...new Set(names)
    ].sort();
}
function sameSet(a, b) {
    const left = [
        ...new Set(a)
    ].sort();
    const right = [
        ...new Set(b)
    ].sort();
    return left.length === right.length && left.every((value, index)=>value === right[index]);
}
export function expectedVisibleTools(policy) {
    return [
        ...new Set([
            ...policy.inheritedAllow,
            ...policy.pluginAllow
        ])
    ].sort();
}
export function policyDigestFor(input) {
    return sha256(stableStringify({
        version: input.version,
        inheritedAllow: [
            ...input.inheritedAllow
        ].sort(),
        pluginAllow: [
            ...input.pluginAllow
        ].sort(),
        visibleTools: [
            ...input.visibleTools
        ].sort()
    }));
}
export function visibleToolsMismatch(policy, visible) {
    const allowed = new Set(expectedVisibleTools(policy));
    const problems = [];
    const extras = visible.filter((name)=>!allowed.has(name));
    if (extras.length > 0) problems.push(`出现白名单外工具：${extras.join("、")}`);
    for (const required of [
        "req_test_basis",
        "req_artifact"
    ]){
        if (!visible.includes(required)) problems.push(`缺少白名单工具：${required}`);
    }
    for (const blocked of policy.knownInheritedBlocked){
        if (visible.includes(blocked)) problems.push(`被禁继承工具仍可见：${blocked}`);
    }
    return problems;
}
function rawAgentTools(agent) {
    try {
        const tools = agent?.ctx?.tools;
        return tools && typeof tools === "object" ? tools : undefined;
    } catch  {
        return undefined;
    }
}
export function resolveIsolationPolicyRuntime(input) {
    const hostTools = (()=>{
        try {
            const tools = input.hostCtx?.tools;
            return tools && typeof tools.getAll === "function" ? tools : undefined;
        } catch  {
            return undefined;
        }
    })();
    const getAll = (agent)=>{
        if (!hostTools) throw new Error("[ERR-TEST-073] Host ctx.tools.getAll 不可用");
        return toolNames(hostTools.getAll(agent));
    };
    const resolveAgent = (sessionID)=>{
        if (!sessionID) return undefined;
        try {
            const direct = input.getAgent?.(sessionID);
            if (direct) return direct;
            const registryList = input.hostCtx?.agents?.list;
            if (typeof registryList === "function") {
                const list = registryList.call(input.hostCtx.agents);
                if (Array.isArray(list)) {
                    return list.find((entry)=>entry?.id === sessionID || entry?.session?.id === sessionID);
                }
            }
        } catch  {
            return undefined;
        }
        return undefined;
    };
    const probe = ()=>{
        const missing = [];
        const probeTools = rawAgentTools(input.probeAgent);
        if (typeof probeTools?.restrict !== "function") missing.push("restrict");
        if (typeof probeTools?.guard !== "function") missing.push("guard");
        if (!hostTools) missing.push("getAll");
        if (typeof input.getAgent !== "function") missing.push("resolveAgent");
        return missing.length === 0 ? {
            supported: true,
            missing: []
        } : {
            supported: false,
            missing,
            reason: "Host 缺少工具层隔离原语（agent.ctx.tools.restrict / guard 或 ctx.tools.getAll / live Agent 解析）；未降级为提示词隔离。"
        };
    };
    const apply = (agent, policy, applyAt = "open-assignment")=>{
        const tools = rawAgentTools(agent);
        if (!tools || typeof tools.restrict !== "function") {
            throw new Error("[ERR-TEST-073] 无法对目标 Agent 施加 toolPolicy：agent.ctx.tools.restrict 不可用。");
        }
        if (typeof tools.guard !== "function") {
            throw new Error("[ERR-TEST-073] 无法对目标 Agent 施加 toolPolicy：agent.ctx.tools.guard 不可用。");
        }
        let baseline;
        try {
            baseline = getAll(agent);
        } catch (error) {
            throw new Error(`[ERR-TEST-073] 无法读取目标 Agent 可见工具集：${error.message}`);
        }
        const allowedPlugin = new Set(policy.pluginAllow);
        const guardFn = (call)=>{
            const name = toolNameOf(call);
            if (name && allowedPlugin.has(name)) return true;
            if (name === "todo") return true;
            throw new Error(`[ERR-TEST-072] 隔离 assignment 策略拒绝插件工具${name ? `「${name}」` : ""}：仅允许 ${policy.pluginAllow.join("、")}（策略版本 v${policy.version}）。`);
        };
        let disposeGuard;
        let disposeRestrict;
        const disposeAll = ()=>{
            const errors = [];
            for (const step of [
                disposeRestrict,
                disposeGuard
            ]){
                if (!step) continue;
                try {
                    step();
                } catch (error) {
                    errors.push(error.message);
                }
            }
            disposeRestrict = undefined;
            disposeGuard = undefined;
            if (errors.length > 0) throw new Error(errors.join("；"));
        };
        try {
            const guardHandle = tools.guard(guardFn);
            disposeGuard = typeof guardHandle === "function" ? guardHandle : ()=>{};
            const restrictHandle = tools.restrict({
                allow: [
                    ...policy.inheritedAllow
                ],
                deny: [
                    ...policy.knownInheritedBlocked
                ]
            });
            disposeRestrict = typeof restrictHandle === "function" ? restrictHandle : ()=>{};
        } catch (error) {
            try {
                disposeAll();
            } catch  {}
            throw new Error(`[ERR-TEST-073] 施加工具层隔离策略失败：${error.message}`);
        }
        let visible;
        try {
            visible = getAll(agent);
        } catch (error) {
            try {
                disposeAll();
            } catch  {}
            throw new Error(`[ERR-TEST-073] 施加策略后无法读取可见工具集：${error.message}`);
        }
        const problems = visibleToolsMismatch(policy, visible);
        if (problems.length > 0) {
            try {
                disposeAll();
            } catch  {}
            throw new Error(`[ERR-TEST-073] 隔离可见工具集与策略不符（fail-closed）：${problems.join("；")}`);
        }
        const snapshot = {
            version: policy.version,
            inheritedAllow: policy.inheritedAllow.filter((name)=>visible.includes(name)),
            inheritedBlocked: policy.knownInheritedBlocked.filter((name)=>!visible.includes(name)),
            pluginAllow: policy.pluginAllow.filter((name)=>visible.includes(name)),
            pluginArtifactKinds: policy.pluginArtifactKinds,
            visibleTools: visible,
            policyDigest: policyDigestFor({
                version: policy.version,
                inheritedAllow: policy.inheritedAllow,
                pluginAllow: policy.pluginAllow,
                visibleTools: visible
            }),
            attestation: POLICY_ATTESTATION,
            applyAt,
            appliedAt: new Date().toISOString(),
            baselineVisibleTools: baseline
        };
        return {
            dispose: ()=>{
                disposeAll();
            },
            snapshot,
            baselineVisibleTools: baseline
        };
    };
    const release = (agent, handle)=>{
        let visibleAfter = [];
        try {
            handle.dispose();
        } catch (error) {
            return {
                released: false,
                visibleToolsAfter: visibleAfter,
                reason: `释放隔离策略失败：${error.message}`
            };
        }
        try {
            visibleAfter = getAll(agent);
        } catch (error) {
            return {
                released: false,
                visibleToolsAfter: visibleAfter,
                reason: `释放后无法读取可见工具集：${error.message}`
            };
        }
        if (!sameSet(visibleAfter, handle.baselineVisibleTools)) {
            return {
                released: false,
                visibleToolsAfter: visibleAfter,
                reason: "释放后可见工具集未恢复基线"
            };
        }
        return {
            released: true,
            visibleToolsAfter: visibleAfter
        };
    };
    return {
        probe,
        resolveAgent,
        apply,
        release,
        visibleTools: (agent)=>getAll(agent)
    };
}
