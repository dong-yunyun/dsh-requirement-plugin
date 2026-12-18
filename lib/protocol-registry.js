import { createHash } from "node:crypto";
import { PROTOCOL_IDS, PROTOCOLS } from "./generated/protocols.js";
export { PROTOCOL_IDS, PROTOCOLS } from "./generated/protocols.js";
import { isLegacyRequirement, legacyWorkflowWarning } from "./workflow-version.js";
const REGISTRY = PROTOCOLS;
export const ALL_PROTOCOL_IDS = [
    ...PROTOCOL_IDS
];
export const CORE_PROTOCOL_IDS = ALL_PROTOCOL_IDS.filter((id)=>!REGISTRY[id]?.reference);
export const ROLE_PROTOCOLS = {
    "req-lead": [
        "artifact.sections",
        "design.filelist",
        "verify.commands",
        "smoke.log"
    ],
    "req-clarifier": [
        "artifact.sections",
        "design.filelist"
    ],
    "req-quality-reviewer": [
        "artifact.sections",
        "design.filelist"
    ],
    "req-designer-p1": [
        "artifact.sections",
        "design.filelist"
    ],
    "req-reviewer-p1": [
        "artifact.sections",
        "design.filelist"
    ],
    "req-designer-p2": [
        "artifact.sections",
        "design.filelist"
    ],
    "req-reviewer-p2": [
        "artifact.sections",
        "design.filelist"
    ],
    "req-developer": [
        "artifact.sections",
        "verify.commands",
        "smoke.log"
    ],
    "req-code-reviewer": [
        "artifact.sections",
        "verify.commands",
        "smoke.log"
    ],
    "req-tester": [
        "artifact.sections",
        "verify.commands",
        "smoke.log"
    ],
    "req-improvement-analyst": [
        "artifact.sections"
    ]
};
export function isProtocolId(id) {
    return Object.prototype.hasOwnProperty.call(REGISTRY, id);
}
export function getProtocol(id) {
    return isProtocolId(id) ? REGISTRY[id] : undefined;
}
export function protocolVersionOf(id) {
    return getProtocol(id)?.version;
}
export function protocolRules(id) {
    const protocol = getProtocol(id);
    if (!protocol) {
        throw new Error(`[ERR-PROTO-001] 缺失协议：${id}。可用协议：${ALL_PROTOCOL_IDS.join("、")}。`);
    }
    return protocol.grammar.rules;
}
export function protocolDigest(id) {
    const protocol = getProtocol(id);
    if (!protocol) return "";
    return createHash("sha256").update(JSON.stringify(protocol)).digest("hex");
}
export function activeProtocolVersions() {
    const out = {};
    for (const id of ALL_PROTOCOL_IDS)out[id] = REGISTRY[id].version;
    return out;
}
export function protocolsForRole(role) {
    return [
        ...ROLE_PROTOCOLS[role] ?? [
            "artifact.sections"
        ]
    ];
}
export function renderProtocolQuickRef(id, options = {}) {
    const protocol = getProtocol(id);
    if (!protocol) {
        return `- [ERR-PROTO-001] 缺失协议：${id}。可用协议：${ALL_PROTOCOL_IDS.join("、")}。`;
    }
    const includeExamples = options.includeExamples !== false;
    const includeInvalid = options.includeInvalid !== false;
    const lines = [];
    lines.push(`### ${protocol.id}@${protocol.version}（${protocol.status === "deprecated" ? `已废弃${protocol.deprecatedBy ? `，改用 ${protocol.deprecatedBy}` : ""}` : "active"}）`);
    lines.push(`- 适用：${protocol.appliesTo.join("；")}`);
    lines.push(`- 摘要：${protocol.summary}`);
    for (const line of protocol.grammar.lines)lines.push(`- ${line}`);
    for (const line of protocol.grammar.lexical ?? [])lines.push(`- ${line}`);
    lines.push(`- 校验器：${protocol.sourceValidator.module}（${protocol.sourceValidator.symbols.join("、")}）`);
    lines.push(`- 错误码：${protocol.errorCodes.join("、")}`);
    if (includeExamples && protocol.examples.valid.length > 0) {
        lines.push(`- 逐字 valid 示例（可直接复制）：`);
        for (const example of protocol.examples.valid){
            lines.push("```text", example.text, "```");
            if (example.explanation) lines.push(`  ${example.explanation}`);
        }
    }
    if (includeInvalid && protocol.examples.invalid.length > 0) {
        lines.push(`- 逐字 invalid 示例（会被拒绝）与期望错误码/规则：`);
        for (const example of protocol.examples.invalid){
            lines.push(`  - ${example.id}：${example.expectCode} / ${example.expectRule}；${example.explanation ?? ""}`);
        }
    }
    if (options.verbose) {
        lines.push(`- grammar.rules：\`${JSON.stringify(protocol.grammar.rules)}\``);
    }
    lines.push(`- 完整文法/更多示例：\`req_protocol(id="${protocol.id}")\`；提交前可用 \`req_preflight\` 一次列出全部问题。`);
    return lines.join("\n");
}
export function renderProtocolAppendix(ids) {
    const unique = [
        ...new Set(ids)
    ];
    const lines = [
        "## 机器校验协议（作者速查）",
        "",
        "> 以下内容由 `spec/protocols/*.json` 单一来源渲染；提交前可调用 `req_preflight` 一次列出全部文法/结构问题。",
        ""
    ];
    for (const id of unique){
        const protocol = getProtocol(id);
        if (!protocol) {
            lines.push(renderProtocolQuickRef(id, {
                includeExamples: false,
                includeInvalid: false
            }), "");
            continue;
        }
        lines.push(`- 需要满足：\`${protocol.id}@${protocol.version}\`（${protocol.status}）。完整文法/更多示例调用 \`req_protocol(id="${protocol.id}")\`。`);
    }
    lines.push("");
    for (const id of unique){
        const protocol = getProtocol(id);
        if (!protocol) continue;
        lines.push(renderProtocolQuickRef(id), "");
    }
    return lines.join("\n").trimEnd();
}
export function protocolStateNotices(state) {
    const warnings = [];
    const legacy = isLegacyRequirement(state);
    if (legacy) {
        const warning = legacyWorkflowWarning(state);
        if (warning) warnings.push(warning);
    }
    const recorded = state?.protocolVersions;
    if (!legacy) {
        if (!recorded || Object.keys(recorded).length === 0) {
            warnings.push("[ERR-PROTO-001] 需求缺少 protocolVersions 记录：按当前注册表协议校验；如需追溯旧协议版本请重新创建需求或显式迁移。");
        } else {
            for (const id of ALL_PROTOCOL_IDS){
                const current = REGISTRY[id].version;
                const old = recorded[id];
                if (!old) {
                    warnings.push(`[ERR-PROTO-003] 新协议已加入但该需求未记录：${id}@${current}；新提交按当前协议校验。`);
                } else if (old !== current) {
                    const [oldMajor] = old.split(".");
                    const [newMajor] = current.split(".");
                    warnings.push(oldMajor !== newMajor ? `[ERR-PROTO-003] 协议 ${id} 已升级 major：${old} → ${current}；新提交按新版本校验，请调用 req_protocol(id="${id}") 查看示例差异。` : `协议 ${id} 已升级 minor：${old} → ${current}；新提交按当前版本校验（向后兼容放宽）。`);
                }
            }
        }
    }
    return {
        legacy,
        warnings
    };
}
export function protocolDirectoryStatus() {
    const lines = [];
    lines.push(`- 协议注册表：${ALL_PROTOCOL_IDS.length} 个（核心 ${CORE_PROTOCOL_IDS.length}）`);
    for (const id of ALL_PROTOCOL_IDS){
        const protocol = REGISTRY[id];
        lines.push(`  - ${protocol.id}@${protocol.version} ${protocol.status}${protocol.reference ? "（引用登记）" : ""}：${protocol.errorCodes.length} 错误码 / ${protocol.examples.valid.length} valid / ${protocol.examples.invalid.length} invalid`);
    }
    return lines;
}
export function protocolSummaryLine(ids) {
    return [
        ...new Set(ids)
    ].map((id)=>{
        const protocol = getProtocol(id);
        return protocol ? `${protocol.id}@${protocol.version}` : `${id}@缺失`;
    }).join("、");
}
