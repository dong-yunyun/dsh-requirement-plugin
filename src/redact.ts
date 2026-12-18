/**
 * Unified secret redaction (OPT-12).
 *
 * Single source for every display surface: document export, review material, evidence previews
 * and summaries, status/brief output, GA documents and error messages. Fact sources (raw
 * `.requirements/<id>/evidence/*.log` and internal state logs) keep the original text as the
 * audit trail; only derived/displayed copies are redacted.
 *
 * Rules are ordered and deterministic; `redactSecrets` is idempotent and keeps the legacy
 * `sk-****` output used by `docsync` tests.
 */
export const REDACT_MASK = "[REDACTED]";

export interface RedactOptions {
  /** Extra regular expressions (source strings) configured by the plugin config `redactPatterns`. */
  patterns?: string[];
  mask?: string;
}

export interface RedactRule {
  id: string;
  pattern: RegExp;
  replace: string;
}

export class RedactConfigError extends Error {
  code = "ERR-CFG-001";
  pattern: string;

  constructor(pattern: string, detail: string) {
    super(`[ERR-CFG-001] 脱敏自定义规则不是合法正则：${JSON.stringify(pattern)}（${detail}）。`);
    this.name = "RedactConfigError";
    this.pattern = pattern;
  }
}

/** Default rules in fixed order. */
export const DEFAULT_REDACT_RULES: RedactRule[] = [
  // 1. OpenAI-style keys keep the historical `sk-****` mask (docsync compatibility).
  { id: "openai-key", pattern: /sk-[A-Za-z0-9_-]{20,}/g, replace: "sk-****" },
  // 2. Private key blocks (and a bare header whose body was truncated).
  {
    id: "pem-block",
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    replace: "[REDACTED PEM]",
  },
  {
    id: "pem-header",
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
    replace: "[REDACTED PEM]",
  },
  // 3. Bearer tokens and JWTs.
  { id: "bearer", pattern: /(Bearer\s+)[A-Za-z0-9._~+/=-]{20,}/gi, replace: "Bearer [REDACTED]" },
  {
    id: "jwt",
    pattern: /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
    replace: "[REDACTED JWT]",
  },
  // 4. key: value / key=value credentials (also ADO connection strings `Password=...;`).
  {
    id: "key-value",
    pattern:
      /((?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)\s*[:=]\s*["']?)([^\s"'`;]{6,})/gi,
    replace: "$1" + REDACT_MASK,
  },
  // 5. Provider token formats.
  { id: "github-token", pattern: /gh[pousr]_[A-Za-z0-9]{20,}/g, replace: REDACT_MASK },
  { id: "aws-access-key", pattern: /AKIA[0-9A-Z]{16}/g, replace: REDACT_MASK },
  { id: "slack-token", pattern: /xox[baprs]-[A-Za-z0-9-]{10,}/g, replace: REDACT_MASK },
  // 6. URL userinfo credentials (`postgres://user:pass@host`, `redis://:pass@host`).
  {
    id: "url-userinfo",
    pattern: /([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi,
    replace: "$1$2:[REDACTED]@",
  },
];

interface ModuleRedaction {
  patterns: string[];
  mask: string;
}

let moduleOptions: ModuleRedaction = { patterns: [], mask: REDACT_MASK };

/** Compile and validate custom patterns; throws `RedactConfigError` on invalid syntax. */
export function validateRedactPatterns(patterns: string[] | undefined): RegExp[] {
  if (patterns === undefined) return [];
  if (!Array.isArray(patterns)) {
    throw new RedactConfigError(String(patterns), "必须是正则字符串数组");
  }
  return patterns.map((source) => {
    if (typeof source !== "string" || source.length === 0) {
      throw new RedactConfigError(String(source), "必须是非空正则字符串");
    }
    try {
      return new RegExp(source, "g");
    } catch (error) {
      throw new RedactConfigError(source, (error as Error).message);
    }
  });
}

/** Configure module-level custom redaction rules (plugin `config.redactPatterns`). */
export function configureRedaction(options: RedactOptions = {}): void {
  validateRedactPatterns(options.patterns);
  moduleOptions = {
    patterns: options.patterns ? [...options.patterns] : [],
    mask: options.mask || REDACT_MASK,
  };
}

/** Restore default redaction options (tests). */
export function resetRedaction(): void {
  moduleOptions = { patterns: [], mask: REDACT_MASK };
}

export function getRedactionOptions(): RedactOptions {
  return { patterns: [...moduleOptions.patterns], mask: moduleOptions.mask };
}

function applyRule(text: string, rule: RedactRule): string {
  const fresh = new RegExp(rule.pattern.source, rule.pattern.flags);
  return text.replace(fresh, rule.replace);
}

/**
 * Redact complete secret-shaped tokens in `text`.
 *
 * Idempotent: applying it twice returns the same text. Short fragments such as `sk-abc` are left
 * alone so documentation mentioning a prefix keeps working.
 */
export function redactSecrets(text: string, options?: RedactOptions): string {
  if (typeof text !== "string" || text.length === 0) return text;
  let output = text;
  for (const rule of DEFAULT_REDACT_RULES) {
    output = applyRule(output, rule);
  }
  const custom = validateRedactPatterns(options?.patterns ?? moduleOptions.patterns);
  const mask = options?.mask ?? moduleOptions.mask ?? REDACT_MASK;
  for (const pattern of custom) {
    output = output.replace(pattern, mask);
  }
  return output;
}

/** Recursively redact every string in a value, keeping the structure; does not mutate the input. */
export function redactObject<T>(value: T, options?: RedactOptions): T {
  if (typeof value === "string") return redactSecrets(value, options) as unknown as T;
  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item, options)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = redactObject(entry, options);
    }
    return out as T;
  }
  return value;
}
