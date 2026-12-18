/**
 * Structured artifact block parser, semantic model/hash and deep diff (TODO 19 / OPT-01).
 *
 * Block format (one per deliverable, anywhere in the Markdown):
 *   ```json req-artifact
 *   {"schemaVersion":1,"kind":"test-plan","payload":{...}}
 *   ```
 * No block is NOT an error: legacy Markdown deliverables keep working (migration warning is a
 * separate policy in `artifactFormat`/`artifactLegacyWarning`). Multiple blocks, invalid JSON,
 * wrong kind/version or a payload missing required fields are `ERR-ART-001..005`.
 */
import type { ArtifactKind } from "./types.js";
import { sha256 } from "./util.js";
import { issue, type ValidationIssue } from "./issues.js";
import {
  ARTIFACT_BLOCK_FENCE,
  ARTIFACT_SCHEMA_VERSION,
  REQUIRED_PAYLOAD_FIELDS,
  validatePayloadShape,
  type ArtifactModelMap,
  type ArtifactPayloadMap,
  type StructuredEnvelope,
} from "./artifact-schema.js";
import {
  parseArtifactMarkdown as parseArtifactMarkdownInternal,
  normalizePayloadForSemantics,
} from "./artifact-legacy-parse.js";

export const parseArtifactMarkdown = parseArtifactMarkdownInternal as <K extends ArtifactKind>(
  kind: K,
  markdown: string,
) => ArtifactPayloadMap[K];

export interface ParsedArtifact<K extends ArtifactKind = ArtifactKind> {
  /** Whether a `req-artifact` fenced block exists. */
  present: boolean;
  envelope?: StructuredEnvelope<K>;
  /** Structured block violations (ERR-ART-001..005). */
  issues: ValidationIssue[];
}

const FENCE_OPEN = /^\s*```json\s+req-artifact\s*$/;
const FENCE_CLOSE = /^\s*```\s*$/;
const MARKER_PATTERN =
  /<!--\s*req-artifact-generated\s+schemaVersion=(\d+)\s+semanticHash=([0-9a-f]+)\s*-->/g;

interface RawBlock {
  body: string;
  startLine: number;
}

function extractBlocks(markdown: string): RawBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: RawBlock[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!FENCE_OPEN.test(lines[index])) continue;
    const startLine = index + 1;
    const bodyLines: string[] = [];
    index += 1;
    while (index < lines.length && !FENCE_CLOSE.test(lines[index])) {
      bodyLines.push(lines[index]);
      index += 1;
    }
    blocks.push({ body: bodyLines.join("\n"), startLine });
  }
  return blocks;
}

export function parseStructuredArtifact<K extends ArtifactKind>(
  markdown: string,
  expectedKind?: K,
): ParsedArtifact<K> {
  const blocks = extractBlocks(markdown);
  const issues: ValidationIssue[] = [];
  if (blocks.length === 0) return { present: false, issues };
  if (blocks.length > 1) {
    issues.push(
      issue(
        "ERR-ART-002",
        { count: blocks.length },
        `req-artifact 结构块（第 ${blocks.map((block) => block.startLine).join("、")} 行）`,
      ),
    );
    return { present: true, issues };
  }
  const block = blocks[0];
  let parsed: unknown;
  try {
    parsed = JSON.parse(block.body);
  } catch (error) {
    issues.push(
      issue(
        "ERR-ART-001",
        { detail: (error as Error).message },
        `req-artifact 结构块（第 ${block.startLine} 行）`,
      ),
    );
    return { present: true, issues };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    issues.push(
      issue(
        "ERR-ART-001",
        { detail: "顶层必须是 JSON 对象" },
        `req-artifact 结构块（第 ${block.startLine} 行）`,
      ),
    );
    return { present: true, issues };
  }
  const record = parsed as Record<string, unknown>;
  if (record.schemaVersion !== ARTIFACT_SCHEMA_VERSION) {
    issues.push(
      issue(
        "ERR-ART-004",
        { found: String(record.schemaVersion ?? "(缺失)"), expected: ARTIFACT_SCHEMA_VERSION },
        `req-artifact 结构块（第 ${block.startLine} 行）`,
      ),
    );
  }
  const kind = record.kind;
  if (typeof kind !== "string" || (expectedKind && kind !== expectedKind)) {
    issues.push(
      issue(
        "ERR-ART-003",
        { found: String(kind ?? "(缺失)"), expected: expectedKind ?? "(任意交付件类型)" },
        `req-artifact 结构块（第 ${block.startLine} 行）`,
      ),
    );
  }
  const payload = record.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    issues.push(
      issue(
        "ERR-ART-005",
        { detail: "payload 缺失或不是 JSON 对象" },
        `req-artifact 结构块（第 ${block.startLine} 行）`,
      ),
    );
  } else if (typeof kind === "string" && expectedKind && kind === expectedKind) {
    const shapeErrors = validatePayloadShape(expectedKind, payload);
    if (shapeErrors.length > 0) {
      issues.push(
        issue(
          "ERR-ART-005",
          { detail: shapeErrors.slice(0, 20).join("；") },
          `req-artifact 结构块（第 ${block.startLine} 行）`,
        ),
      );
    }
  } else if (typeof kind === "string" && !expectedKind) {
    const shapeErrors = validatePayloadShape(kind as ArtifactKind, payload);
    if (shapeErrors.length > 0) {
      issues.push(
        issue(
          "ERR-ART-005",
          { detail: shapeErrors.slice(0, 20).join("；") },
          `req-artifact 结构块（第 ${block.startLine} 行）`,
        ),
      );
    }
  }
  if (issues.length > 0) {
    return { present: true, issues };
  }
  return {
    present: true,
    issues,
    envelope: {
      schemaVersion: ARTIFACT_SCHEMA_VERSION,
      kind: (kind as K) ?? (expectedKind as K),
      payload: payload as ArtifactPayloadMap[K],
    },
  };
}

/** Serialize one structured block with a leading/trailing newline. */
export function serializeStructuredArtifact<K extends ArtifactKind>(
  kind: K,
  payload: ArtifactPayloadMap[K],
): string {
  const envelope: StructuredEnvelope<K> = {
    schemaVersion: ARTIFACT_SCHEMA_VERSION,
    kind,
    payload,
  };
  return `\n\`\`\`json ${ARTIFACT_BLOCK_FENCE}\n${JSON.stringify(envelope)}\n\`\`\`\n`;
}

/** Remove every `req-artifact` fenced block from a Markdown document (idempotent). */
export function stripStructuredBlocks(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!FENCE_OPEN.test(lines[index])) {
      kept.push(lines[index]);
      continue;
    }
    index += 1;
    while (index < lines.length && !FENCE_CLOSE.test(lines[index])) index += 1;
  }
  return kept.join("\n");
}

export interface GeneratedMarker {
  schemaVersion: number;
  semanticHash: string;
}

export function renderMarker(schemaVersion: number, semanticHash: string): string {
  return `<!-- req-artifact-generated schemaVersion=${schemaVersion} semanticHash=${semanticHash} -->`;
}

/** Remove every generated marker comment line (used before parsing the human-read body). */
export function stripGeneratedMarkers(markdown: string): string {
  return markdown
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((line) => !/^\s*<!--\s*req-artifact-generated\b/.test(line))
    .join("\n");
}

export function parseGeneratedMarkers(markdown: string): GeneratedMarker[] {
  const markers: GeneratedMarker[] = [];
  for (const match of markdown.matchAll(MARKER_PATTERN)) {
    markers.push({ schemaVersion: Number(match[1]), semanticHash: match[2] });
  }
  return markers;
}

/** Machine-checked semantic fields per kind (presentation-only prose is excluded from comparison). */
export const SEMANTIC_FIELDS: Record<ArtifactKind, string[]> = {
  clarification: [
    "isUiRequirement",
    "requirements",
    "outOfScope",
    "acceptanceSemantics",
    "constraints",
    "nfr",
    "ui",
  ],
  feasibility: ["verdict", "conditions"],
  "simple-design": [
    "isUiRequirement",
    "requirements",
    "outOfScope",
    "acceptanceSemantics",
    "constraints",
    "nfr",
    "fps",
    "mods",
    "contracts",
    "ui",
  ],
  "design-p1": ["fps", "tps", "constraints", "nfrDesign"],
  "design-p2": [
    "mods",
    "ifs",
    "wbs",
    "dtcs",
    "contracts",
    "uiMapping",
    "deliveryFiles",
    "constraints",
    "nfrImplementation",
  ],
  "dev-report": ["changes", "evidenceRefs"],
  "agents-guide": ["sections"],
  "test-plan": [
    "cases",
    "designCoverage",
    "existenceTests",
    "contractWiring",
    "coverage",
    "nfrPlan",
  ],
  "test-report": ["results", "planActual", "uncovered", "nfrEvidence", "defects"],
  "hotfix-note": ["summary", "impact", "rollback"],
  ga: ["version", "knownLimitations"],
};

function trimString(value: unknown): unknown {
  return typeof value === "string" ? value.trim() : value;
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => canonicalValue(entry));
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry === undefined) continue;
      out[key] = canonicalValue(entry);
    }
    return out;
  }
  return trimString(value);
}

/** Canonical semantic model for hashing/deep comparison (stable key order, trimmed strings). */
export function semanticModel<K extends ArtifactKind>(
  kind: K,
  payload: ArtifactPayloadMap[K],
): ArtifactPayloadMap[K] {
  const fields = SEMANTIC_FIELDS[kind] ?? [];
  const raw = (payload ?? {}) as Record<string, unknown>;
  const source = normalizePayloadForSemantics(kind, raw);
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    if (source[field] !== undefined) out[field] = canonicalValue(source[field]);
  }
  return out as unknown as ArtifactPayloadMap[K];
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function artifactSemanticHash<K extends ArtifactKind>(
  kind: K,
  payload: ArtifactPayloadMap[K],
): string {
  return sha256(stableStringify(semanticModel(kind, payload)));
}

export interface SemanticDiff {
  path: string;
  markdown: unknown;
  payload: unknown;
}

function describeValue(value: unknown): string {
  if (value === undefined) return "(缺失)";
  if (typeof value === "string") return `"${value}"`;
  return JSON.stringify(value);
}

function diffValues(
  a: unknown,
  b: unknown,
  path: string,
  out: SemanticDiff[],
  maxDiffs: number,
): void {
  if (out.length >= maxDiffs) return;
  if (a === b) return;
  if (a === undefined || b === undefined || a === null || b === null) {
    if (!(a === null && b === undefined) && !(a === undefined && b === null)) {
      out.push({ path, markdown: a, payload: b });
    }
    return;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) {
      out.push({ path, markdown: a, payload: b });
      return;
    }
    const length = Math.max(a.length, b.length);
    for (let index = 0; index < length; index += 1) {
      if (out.length >= maxDiffs) return;
      diffValues(a[index], b[index], `${path}[${index}]`, out, maxDiffs);
    }
    return;
  }
  if (typeof a === "object" && typeof b === "object") {
    const recordA = a as Record<string, unknown>;
    const recordB = b as Record<string, unknown>;
    const keys = [...new Set([...Object.keys(recordA), ...Object.keys(recordB)])].sort();
    for (const key of keys) {
      if (out.length >= maxDiffs) return;
      diffValues(recordA[key], recordB[key], path ? `${path}.${key}` : key, out, maxDiffs);
    }
    return;
  }
  out.push({ path, markdown: a, payload: b });
}

/**
 * Deep semantic comparison of two payloads over all machine-checked fields. Compares field values
 * (acceptance criteria, assertions, producer/transport/consumer, risk escalation IDs, evidence IDs,
 * ...), never just the set of IDs.
 */
export function diffArtifactSemantics<K extends ArtifactKind>(
  kind: K,
  a: ArtifactPayloadMap[K],
  b: ArtifactPayloadMap[K],
  maxDiffs = 20,
): SemanticDiff[] {
  const out: SemanticDiff[] = [];
  diffValues(
    semanticModel(kind, a),
    semanticModel(kind, b),
    "",
    out,
    Math.max(1, maxDiffs),
  );
  return out;
}

export function formatSemanticDiffs(diffs: SemanticDiff[]): string {
  return diffs
    .slice(0, 20)
    .map((diff) => `${diff.path || "(root)"}: Markdown=${describeValue(diff.markdown)} / payload=${describeValue(diff.payload)}`)
    .join("；");
}

export function emptyPayload<K extends ArtifactKind>(kind: K): ArtifactPayloadMap[K] {
  const out: Record<string, unknown> = {};
  for (const field of REQUIRED_PAYLOAD_FIELDS[kind] ?? []) out[field] = [];
  return out as unknown as ArtifactPayloadMap[K];
}

export function loadArtifactModel<K extends ArtifactKind>(
  kind: K,
  markdown: string,
): { model: ArtifactModelMap[K]; source: "structured" | "markdown"; parseIssues: ValidationIssue[] } {
  const parsed = parseStructuredArtifact(markdown, kind);
  if (parsed.present) {
    if (parsed.issues.length > 0 || !parsed.envelope) {
      return {
        model: emptyPayload(kind),
        source: "structured",
        parseIssues: parsed.issues,
      };
    }
    return {
      model: parsed.envelope.payload as unknown as ArtifactPayloadMap[K],
      source: "structured",
      parseIssues: [],
    };
  }
  return {
    model: parseArtifactMarkdownInternal(kind, markdown) as unknown as ArtifactPayloadMap[K],
    source: "markdown",
    parseIssues: [],
  };
}
