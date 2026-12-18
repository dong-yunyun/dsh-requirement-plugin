const PLACEHOLDER_EVIDENCE = /^(通过|合理|已检查|已核对|已确认|无问题|无异常|ok|pass|checked|good|fine|无)[。.!！\s]*$/i;
const LEGACY_EVIDENCE = /[#：:\/]|§\s*\d|第\s*\d+\s*行|\b[\w./-]+\.(?:md|ts|tsx|js|jsx|mjs|cjs|json|ya?ml|txt|ps1|sh)\b|\b(?:sha256|EV-\d{3})\b/i;
const V2_EVIDENCE_TOKENS = [
    /[#§]\s*\S/,
    /第\s*\d+\s*行/,
    /:\d+/,
    /\b[\w./-]+\.(?:md|json|ts|tsx|js|jsx|mjs|cjs|css|html|log|txt|ya?ml|ps1|sh)\b/i,
    /\b(?:REQ|FP|TP|MOD|IF|WB|DTC|TC|EV|UI|F|CL|CR|TR|TS|OBS|ESC|Q|CONF|NFR|ANG)-\d+\b/,
    /\bsha256[:=]?\s*[0-9a-f]{8,}\b/i
];
export function isVerifiableEvidence(evidence, options = {}) {
    const mode = options.mode ?? "legacy";
    const value = String(evidence ?? "").trim();
    if (!value) return {
        ok: false,
        reason: "证据为空"
    };
    if (PLACEHOLDER_EVIDENCE.test(value)) return {
        ok: false,
        reason: "证据是占位词"
    };
    if (mode === "legacy") {
        if (value.length < 8 || !LEGACY_EVIDENCE.test(value)) {
            return {
                ok: false,
                reason: "缺少可核查引用（文件/章节/行号/指纹）"
            };
        }
        return {
            ok: true
        };
    }
    if (value.length < 12) return {
        ok: false,
        reason: "证据过短（至少 12 字符）"
    };
    if (!V2_EVIDENCE_TOKENS.some((pattern)=>pattern.test(value))) {
        return {
            ok: false,
            reason: "必须引用具体文件、章节、行号、实体 ID 或哈希"
        };
    }
    if (options.materialText) {
        const idTokens = [
            ...value.matchAll(/\b((?:REQ|FP|TP|MOD|IF|WB|DTC|TC|EV|UI|CL|CR|TR|TS|OBS|ESC|NFR|ANG)-\d{3})\b/g)
        ].map((match)=>match[1]);
        for (const id of idTokens){
            if (!options.materialText.includes(id)) {
                return {
                    ok: false,
                    reason: `引用了材料中不存在的 ID：${id}`
                };
            }
        }
    }
    return {
        ok: true
    };
}
const NA_PLACEHOLDER = /^(无|暂无|不适用|不需要|没有|none|n\/a|na|不涉及|无相关)[。.!！\s]*$/i;
export function validateNaReason(naReason, applicabilityBasis, ctx) {
    const reason = String(naReason ?? "").trim();
    if (reason.length < 10 || NA_PLACEHOLDER.test(reason)) {
        return {
            ok: false,
            reason: "NA 必须填写具体理由（≥10 字符，非占位词）"
        };
    }
    const basis = String(applicabilityBasis ?? "").trim();
    if (basis.length < 8 || NA_PLACEHOLDER.test(basis)) {
        return {
            ok: false,
            reason: "NA 必须填写适用性依据（≥8 字符，引用结构化事实）"
        };
    }
    const factToken = ctx.naFactKey ? `facts:${ctx.naFactKey}` : "";
    const citesFact = factToken.length > 0 && basis.includes(factToken) || basis.includes(ctx.factsDigest.slice(0, 8)) || /(artifact|payload|registry|H3 record|结构化事实|适用性事实)/i.test(basis);
    if (!citesFact) {
        return {
            ok: false,
            reason: `适用性依据必须引用当前结构化事实（例如 ${factToken}=${ctx.factValue} 或 factsDigest 前缀）`
        };
    }
    if (factToken) {
        const explicit = new RegExp(`${factToken.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[=:：]\\s*([^\\s，,；;（(）)]+)`).exec(basis);
        if (explicit && explicit[1] && explicit[1] !== ctx.factValue) {
            return {
                ok: false,
                reason: `自报事实 ${ctx.naFactKey}=${explicit[1]} 与插件重算值 ${ctx.factValue} 不一致`
            };
        }
    }
    return {
        ok: true
    };
}
export function factValueFor(facts, naFactKey) {
    switch(naFactKey){
        case "uiRequirement":
            return facts.uiRequirement.declared ?? (facts.uiRequirement.isUi ? "yes" : "no");
        case "nfr.applicability":
            return facts.nfr.mode;
        case "availability.reliability":
            return String(facts.availability.reliabilityApplicable ?? "unknown");
        case "uiOrFrontendAsset":
            return facts.uiRequirement.isUi || facts.uiRequirement.hasFrontendAssetChange ? "yes" : "no";
        case "asyncLifecycle":
            return facts.asyncLifecycle.declared ? "true" : "false";
        default:
            return "unknown";
    }
}
