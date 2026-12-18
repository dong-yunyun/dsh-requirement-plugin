import { ISSUE_CODES } from "./issue-codes.js";
import { ISSUE_MESSAGES } from "./issue-messages.js";
export function renderIssueMessage(code, params = {}) {
    const definition = ISSUE_CODES[code];
    const template = ISSUE_MESSAGES[definition.messageKey];
    if (template === undefined) return definition.summary;
    return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, key)=>Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : match);
}
export function issue(code, params, location, meta) {
    const definition = ISSUE_CODES[code];
    const value = {
        code,
        severity: definition.severity,
        message: renderIssueMessage(code, params)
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
            "suppressedBy"
        ]){
            if (meta[key] !== undefined) value[key] = meta[key];
        }
    }
    return value;
}
export function pushIssue(out, code, params, location, meta) {
    const value = issue(code, params, location, meta);
    if (!out.issues) out.issues = [];
    out.issues.push(value);
    if (value.severity === "warning") out.warnings.push(value.message);
    else out.errors.push(value.message);
    return value;
}
