import { pushIssue, issue } from "./issues.js";
import { artifactSemanticHash, diffArtifactSemantics, formatSemanticDiffs, parseGeneratedMarkers, stripGeneratedMarkers, stripStructuredBlocks } from "./artifact-parse.js";
import { parseArtifactMarkdown } from "./artifact-legacy-parse.js";
export function bodyWithoutStructuredParts(content) {
    return stripGeneratedMarkers(stripStructuredBlocks(content));
}
function emitIssue(out, value) {
    if (!out.issues) out.issues = [];
    out.issues.push(value);
    if (value.severity === "warning") out.warnings.push(value.message);
    else out.errors.push(value.message);
}
export function checkArtifactSemanticConsistency(kind, content, payload, out, parsedBody) {
    const body = bodyWithoutStructuredParts(content);
    const markdownModel = parsedBody ?? parseArtifactMarkdown(kind, body);
    const diffs = diffArtifactSemantics(kind, markdownModel, payload);
    if (diffs.length === 0) return true;
    emitIssue(out, issue("ERR-ART-006", {
        detail: formatSemanticDiffs(diffs)
    }, `${kind} 结构块与 Markdown 正文`));
    return false;
}
export function checkArtifactGeneratedMarker(kind, content, payload, out) {
    const markers = parseGeneratedMarkers(content);
    if (markers.length === 0) return true;
    const expected = artifactSemanticHash(kind, payload);
    let ok = true;
    for (const marker of markers){
        if (marker.schemaVersion !== 1 || marker.semanticHash !== expected) {
            ok = false;
        }
    }
    if (!ok) {
        emitIssue(out, issue("ERR-ART-009", undefined, `${kind} 生成标记`));
    }
    return ok;
}
export function artifactFormatPolicy(state) {
    const config = state?.config ?? {};
    const format = config.artifactFormat === "structured" || config.artifactFormat === "markdown" ? config.artifactFormat : "auto";
    const legacyWarning = config.artifactLegacyWarning === "warn" || config.artifactLegacyWarning === "error" ? config.artifactLegacyWarning : "off";
    return {
        format,
        legacyWarning
    };
}
export function legacyFormatPolicyIssue(kind, policy, out) {
    if (policy.format === "structured") {
        pushIssue(out, "ERR-ART-008", {
            kind
        }, `${kind} 交付件`);
        return;
    }
    if (policy.format !== "auto" || policy.legacyWarning === "off") return;
    const value = issue("ERR-ART-010", {
        kind
    }, `${kind} 交付件`);
    if (policy.legacyWarning === "error") {
        const errorValue = {
            ...value,
            severity: "error"
        };
        if (!out.issues) out.issues = [];
        out.issues.push(errorValue);
        out.errors.push(errorValue.message);
    } else {
        if (!out.issues) out.issues = [];
        out.issues.push(value);
        out.warnings.push(value.message);
    }
}
