/**
 * Structured block <-> Markdown consistency (TODO 19 / OPT-01 F4).
 *
 * The structured payload and the Markdown body are not two independent facts: the Markdown body
 * must carry the same complete semantic model. Any field value difference (acceptance criteria,
 * assertion, producer/transport/consumer, risk acceptance/escalation ID, evidence ID, ...) is
 * `ERR-ART-006` naming the field path — never a mere ID-set comparison. A hand-edited generated
 * region (marker semanticHash changed or body edited) is `ERR-ART-009`.
 */
import type { ArtifactKind, RequirementState } from "./types.js";
import type { ValidationResult } from "./validation.js";
import { pushIssue, issue, type ValidationIssue } from "./issues.js";
import {
  artifactSemanticHash,
  diffArtifactSemantics,
  formatSemanticDiffs,
  parseGeneratedMarkers,
  stripGeneratedMarkers,
  stripStructuredBlocks,
} from "./artifact-parse.js";
import { parseArtifactMarkdown } from "./artifact-legacy-parse.js";
import type { ArtifactPayloadMap } from "./artifact-schema.js";

/** Strip both the structured block and the generated marker before parsing the human body. */
export function bodyWithoutStructuredParts(content: string): string {
  return stripGeneratedMarkers(stripStructuredBlocks(content));
}

function emitIssue(out: ValidationResult, value: ValidationIssue): void {
  if (!out.issues) out.issues = [];
  out.issues.push(value);
  if (value.severity === "warning") out.warnings.push(value.message);
  else out.errors.push(value.message);
}

/**
 * Compare the payload against the full semantic model parsed from the Markdown body.
 * Returns true when consistent.
 */
export function checkArtifactSemanticConsistency<K extends ArtifactKind>(
  kind: K,
  content: string,
  payload: ArtifactPayloadMap[K],
  out: ValidationResult,
  parsedBody?: ArtifactPayloadMap[K],
): boolean {
  const body = bodyWithoutStructuredParts(content);
  const markdownModel =
    parsedBody ?? (parseArtifactMarkdown(kind, body) as unknown as ArtifactPayloadMap[K]);
  const diffs = diffArtifactSemantics(kind, markdownModel, payload);
  if (diffs.length === 0) return true;
  emitIssue(
    out,
    issue(
      "ERR-ART-006",
      { detail: formatSemanticDiffs(diffs) },
      `${kind} 结构块与 Markdown 正文`,
    ),
  );
  return false;
}

/**
 * Verify generated markers against the payload semantic hash (fail-closed on hand edits).
 */
export function checkArtifactGeneratedMarker<K extends ArtifactKind>(
  kind: K,
  content: string,
  payload: ArtifactPayloadMap[K],
  out: ValidationResult,
): boolean {
  const markers = parseGeneratedMarkers(content);
  if (markers.length === 0) return true;
  const expected = artifactSemanticHash(kind, payload);
  let ok = true;
  for (const marker of markers) {
    if (marker.schemaVersion !== 1 || marker.semanticHash !== expected) {
      ok = false;
    }
  }
  if (!ok) {
    emitIssue(
      out,
      issue(
        "ERR-ART-009",
        undefined,
        `${kind} 生成标记`,
      ),
    );
  }
  return ok;
}

export interface ArtifactFormatPolicy {
  format: "auto" | "structured" | "markdown";
  legacyWarning: "off" | "warn" | "error";
}

/** Read the artifact format policy from state config (defaults keep old behavior). */
export function artifactFormatPolicy(state: RequirementState | undefined): ArtifactFormatPolicy {
  const config = (state?.config ?? {}) as RequirementState["config"] & {
    artifactFormat?: string;
    artifactLegacyWarning?: string;
  };
  const format =
    config.artifactFormat === "structured" || config.artifactFormat === "markdown"
      ? config.artifactFormat
      : "auto";
  const legacyWarning =
    config.artifactLegacyWarning === "warn" || config.artifactLegacyWarning === "error"
      ? config.artifactLegacyWarning
      : "off";
  return { format, legacyWarning };
}

/** Legacy-format migration policy: structured mode requires a block; warn/error on missing block. */
export function legacyFormatPolicyIssue<K extends ArtifactKind>(
  kind: K,
  policy: ArtifactFormatPolicy,
  out: ValidationResult,
): void {
  if (policy.format === "structured") {
    pushIssue(out, "ERR-ART-008", { kind }, `${kind} 交付件`);
    return;
  }
  if (policy.format !== "auto" || policy.legacyWarning === "off") return;
  const value = issue("ERR-ART-010", { kind }, `${kind} 交付件`);
  if (policy.legacyWarning === "error") {
    const errorValue: ValidationIssue = { ...value, severity: "error" };
    if (!out.issues) out.issues = [];
    out.issues.push(errorValue);
    out.errors.push(errorValue.message);
  } else {
    if (!out.issues) out.issues = [];
    out.issues.push(value);
    out.warnings.push(value.message);
  }
}
