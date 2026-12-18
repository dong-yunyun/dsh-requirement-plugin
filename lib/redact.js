export const REDACT_MASK = "[REDACTED]";
export class RedactConfigError extends Error {
    code = "ERR-CFG-001";
    pattern;
    constructor(pattern, detail){
        super(`[ERR-CFG-001] 脱敏自定义规则不是合法正则：${JSON.stringify(pattern)}（${detail}）。`);
        this.name = "RedactConfigError";
        this.pattern = pattern;
    }
}
export const DEFAULT_REDACT_RULES = [
    {
        id: "openai-key",
        pattern: /sk-[A-Za-z0-9_-]{20,}/g,
        replace: "sk-****"
    },
    {
        id: "pem-block",
        pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
        replace: "[REDACTED PEM]"
    },
    {
        id: "pem-header",
        pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
        replace: "[REDACTED PEM]"
    },
    {
        id: "bearer",
        pattern: /(Bearer\s+)[A-Za-z0-9._~+/=-]{20,}/gi,
        replace: "Bearer [REDACTED]"
    },
    {
        id: "jwt",
        pattern: /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
        replace: "[REDACTED JWT]"
    },
    {
        id: "key-value",
        pattern: /((?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)\s*[:=]\s*["']?)([^\s"'`;]{6,})/gi,
        replace: "$1" + REDACT_MASK
    },
    {
        id: "github-token",
        pattern: /gh[pousr]_[A-Za-z0-9]{20,}/g,
        replace: REDACT_MASK
    },
    {
        id: "aws-access-key",
        pattern: /AKIA[0-9A-Z]{16}/g,
        replace: REDACT_MASK
    },
    {
        id: "slack-token",
        pattern: /xox[baprs]-[A-Za-z0-9-]{10,}/g,
        replace: REDACT_MASK
    },
    {
        id: "url-userinfo",
        pattern: /([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi,
        replace: "$1$2:[REDACTED]@"
    }
];
let moduleOptions = {
    patterns: [],
    mask: REDACT_MASK
};
export function validateRedactPatterns(patterns) {
    if (patterns === undefined) return [];
    if (!Array.isArray(patterns)) {
        throw new RedactConfigError(String(patterns), "必须是正则字符串数组");
    }
    return patterns.map((source)=>{
        if (typeof source !== "string" || source.length === 0) {
            throw new RedactConfigError(String(source), "必须是非空正则字符串");
        }
        try {
            return new RegExp(source, "g");
        } catch (error) {
            throw new RedactConfigError(source, error.message);
        }
    });
}
export function configureRedaction(options = {}) {
    validateRedactPatterns(options.patterns);
    moduleOptions = {
        patterns: options.patterns ? [
            ...options.patterns
        ] : [],
        mask: options.mask || REDACT_MASK
    };
}
export function resetRedaction() {
    moduleOptions = {
        patterns: [],
        mask: REDACT_MASK
    };
}
export function getRedactionOptions() {
    return {
        patterns: [
            ...moduleOptions.patterns
        ],
        mask: moduleOptions.mask
    };
}
function applyRule(text, rule) {
    const fresh = new RegExp(rule.pattern.source, rule.pattern.flags);
    return text.replace(fresh, rule.replace);
}
export function redactSecrets(text, options) {
    if (typeof text !== "string" || text.length === 0) return text;
    let output = text;
    for (const rule of DEFAULT_REDACT_RULES){
        output = applyRule(output, rule);
    }
    const custom = validateRedactPatterns(options?.patterns ?? moduleOptions.patterns);
    const mask = options?.mask ?? moduleOptions.mask ?? REDACT_MASK;
    for (const pattern of custom){
        output = output.replace(pattern, mask);
    }
    return output;
}
export function redactObject(value, options) {
    if (typeof value === "string") return redactSecrets(value, options);
    if (Array.isArray(value)) {
        return value.map((item)=>redactObject(item, options));
    }
    if (value && typeof value === "object") {
        const out = {};
        for (const [key, entry] of Object.entries(value)){
            out[key] = redactObject(entry, options);
        }
        return out;
    }
    return value;
}
