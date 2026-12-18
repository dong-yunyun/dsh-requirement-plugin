/**
 * Structured validation issues (OPT-02).
 *
 * `errors` / `warnings` stay the plain-text compatibility layer; every migrated rule also emits a
 * `ValidationIssue` with an `ERR-<DOMAIN>-<NNN>` code so callers, tests and status output can key
 * on the code without parsing Chinese prose. The human message is rendered from the separate
 * template table in `issue-messages.ts`.
 */
import { ISSUE_CODES, type IssueCode, type IssueSeverity } from "./issue-codes.js";
import { ISSUE_MESSAGES } from "./issue-messages.js";

export type { IssueCode, IssueSeverity };
export type IssueParams = Record<string, string | number>;

export interface IssueMeta {
  rule?: string;
  protocol?: string;
  protocolVersion?: string;
  location?: string;
  expected?: string;
  received?: string;
  fixExample?: string;
  suppressedBy?: string;
}

export interface ValidationIssue extends IssueMeta {
  code: string;
  severity: IssueSeverity;
  message: string;
  location?: string;
  params?: IssueParams;
}

/** Minimal sink accepted by `pushIssue`; `ValidationResult` and UI validation results fit it. */
export interface IssueSink {
  errors: string[];
  warnings: string[];
  issues?: ValidationIssue[];
}

export function renderIssueMessage(code: IssueCode, params: IssueParams = {}): string {
  const definition = ISSUE_CODES[code];
  const template = ISSUE_MESSAGES[definition.messageKey];
  if (template === undefined) return definition.summary;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : match,
  );
}

/** Build one structured issue; missing template params stay visible as `{name}`. */
export function issue(
  code: IssueCode,
  params?: IssueParams,
  location?: string,
  meta?: IssueMeta,
): ValidationIssue {
  const definition = ISSUE_CODES[code];
  const value: ValidationIssue = {
    code,
    severity: definition.severity,
    message: renderIssueMessage(code, params),
  };
  if (location) value.location = location;
  if (params && Object.keys(params).length > 0) value.params = params;
  if (meta) {
    for (const key of [
      "rule",
      "protocol",
      "protocolVersion",
      "location",
      "expected",
      "received",
      "fixExample",
      "suppressedBy",
    ] as const) {
      if (meta[key] !== undefined) value[key] = meta[key];
    }
  }
  return value;
}

/**
 * Emit one issue into the compatibility arrays and the structured list. The message pushed into
 * `errors`/`warnings` is the final text without `[CODE]`, so existing assertions keep working.
 */
export function pushIssue(
  out: IssueSink,
  code: IssueCode,
  params?: IssueParams,
  location?: string,
  meta?: IssueMeta,
): ValidationIssue {
  const value = issue(code, params, location, meta);
  if (!out.issues) out.issues = [];
  out.issues.push(value);
  if (value.severity === "warning") out.warnings.push(value.message);
  else out.errors.push(value.message);
  return value;
}
