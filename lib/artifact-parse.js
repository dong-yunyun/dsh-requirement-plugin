import { sha256 } from "./util.js";
import { issue } from "./issues.js";
import { ARTIFACT_BLOCK_FENCE, ARTIFACT_SCHEMA_VERSION, REQUIRED_PAYLOAD_FIELDS, validatePayloadShape } from "./artifact-schema.js";
import { parseArtifactMarkdown as parseArtifactMarkdownInternal, normalizePayloadForSemantics } from "./artifact-legacy-parse.js";
export const parseArtifactMarkdown = parseArtifactMarkdownInternal;
const FENCE_OPEN = /^\s*```json\s+req-artifact\s*$/;
const FENCE_CLOSE = /^\s*```\s*$/;
const MARKER_PATTERN = /<!--\s*req-artifact-generated\s+schemaVersion=(\d+)\s+semanticHash=([0-9a-f]+)\s*-->/g;
function extractBlocks(markdown) {
    const lines = markdown.replace(/\r\n/g, "\n").split("\n");
    const blocks = [];
    for(let index = 0; index < lines.length; index += 1){
        if (!FENCE_OPEN.test(lines[index])) continue;
        const startLine = index + 1;
        const bodyLines = [];
        index += 1;
        while(index < lines.length && !FENCE_CLOSE.test(lines[index])){
            bodyLines.push(lines[index]);
            index += 1;
        }
        blocks.push({
            body: bodyLines.join("\n"),
            startLine
        });
    }
    return blocks;
}
export function parseStructuredArtifact(markdown, expectedKind) {
    const blocks = extractBlocks(markdown);
    const issues = [];
    if (blocks.length === 0) return {
        present: false,
        issues
    };
    if (blocks.length > 1) {
        issues.push(issue("ERR-ART-002", {
            count: blocks.length
        }, `req-artifact 结构块（第 ${blocks.map((block)=>block.startLine).join("、")} 行）`));
        return {
            present: true,
            issues
        };
    }
    const block = blocks[0];
    let parsed;
    try {
        parsed = JSON.parse(block.body);
    } catch (error) {
        issues.push(issue("ERR-ART-001", {
            detail: error.message
        }, `req-artifact 结构块（第 ${block.startLine} 行）`));
        return {
            present: true,
            issues
        };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        issues.push(issue("ERR-ART-001", {
            detail: "顶层必须是 JSON 对象"
        }, `req-artifact 结构块（第 ${block.startLine} 行）`));
        return {
            present: true,
            issues
        };
    }
    const record = parsed;
    if (record.schemaVersion !== ARTIFACT_SCHEMA_VERSION) {
        issues.push(issue("ERR-ART-004", {
            found: String(record.schemaVersion ?? "(缺失)"),
            expected: ARTIFACT_SCHEMA_VERSION
        }, `req-artifact 结构块（第 ${block.startLine} 行）`));
    }
    const kind = record.kind;
    if (typeof kind !== "string" || expectedKind && kind !== expectedKind) {
        issues.push(issue("ERR-ART-003", {
            found: String(kind ?? "(缺失)"),
            expected: expectedKind ?? "(任意交付件类型)"
        }, `req-artifact 结构块（第 ${block.startLine} 行）`));
    }
    const payload = record.payload;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        issues.push(issue("ERR-ART-005", {
            detail: "payload 缺失或不是 JSON 对象"
        }, `req-artifact 结构块（第 ${block.startLine} 行）`));
    } else if (typeof kind === "string" && expectedKind && kind === expectedKind) {
        const shapeErrors = validatePayloadShape(expectedKind, payload);
        if (shapeErrors.length > 0) {
            issues.push(issue("ERR-ART-005", {
                detail: shapeErrors.slice(0, 20).join("；")
            }, `req-artifact 结构块（第 ${block.startLine} 行）`));
        }
    } else if (typeof kind === "string" && !expectedKind) {
        const shapeErrors = validatePayloadShape(kind, payload);
        if (shapeErrors.length > 0) {
            issues.push(issue("ERR-ART-005", {
                detail: shapeErrors.slice(0, 20).join("；")
            }, `req-artifact 结构块（第 ${block.startLine} 行）`));
        }
    }
    if (issues.length > 0) {
        return {
            present: true,
            issues
        };
    }
    return {
        present: true,
        issues,
        envelope: {
            schemaVersion: ARTIFACT_SCHEMA_VERSION,
            kind: kind ?? expectedKind,
            payload: payload
        }
    };
}
export function serializeStructuredArtifact(kind, payload) {
    const envelope = {
        schemaVersion: ARTIFACT_SCHEMA_VERSION,
        kind,
        payload
    };
    return `\n\`\`\`json ${ARTIFACT_BLOCK_FENCE}\n${JSON.stringify(envelope)}\n\`\`\`\n`;
}
export function stripStructuredBlocks(markdown) {
    const lines = markdown.replace(/\r\n/g, "\n").split("\n");
    const kept = [];
    for(let index = 0; index < lines.length; index += 1){
        if (!FENCE_OPEN.test(lines[index])) {
            kept.push(lines[index]);
            continue;
        }
        index += 1;
        while(index < lines.length && !FENCE_CLOSE.test(lines[index]))index += 1;
    }
    return kept.join("\n");
}
export function renderMarker(schemaVersion, semanticHash) {
    return `<!-- req-artifact-generated schemaVersion=${schemaVersion} semanticHash=${semanticHash} -->`;
}
export function stripGeneratedMarkers(markdown) {
    return markdown.replace(/\r\n/g, "\n").split("\n").filter((line)=>!/^\s*<!--\s*req-artifact-generated\b/.test(line)).join("\n");
}
export function parseGeneratedMarkers(markdown) {
    const markers = [];
    for (const match of markdown.matchAll(MARKER_PATTERN)){
        markers.push({
            schemaVersion: Number(match[1]),
            semanticHash: match[2]
        });
    }
    return markers;
}
export const SEMANTIC_FIELDS = {
    clarification: [
        "isUiRequirement",
        "requirements",
        "outOfScope",
        "acceptanceSemantics",
        "constraints",
        "nfr",
        "ui"
    ],
    feasibility: [
        "verdict",
        "conditions"
    ],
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
        "ui"
    ],
    "design-p1": [
        "fps",
        "tps",
        "constraints",
        "nfrDesign"
    ],
    "design-p2": [
        "mods",
        "ifs",
        "wbs",
        "dtcs",
        "contracts",
        "uiMapping",
        "deliveryFiles",
        "constraints",
        "nfrImplementation"
    ],
    "dev-report": [
        "changes",
        "evidenceRefs"
    ],
    "agents-guide": [
        "sections"
    ],
    "test-plan": [
        "cases",
        "designCoverage",
        "existenceTests",
        "contractWiring",
        "coverage",
        "nfrPlan"
    ],
    "test-report": [
        "results",
        "planActual",
        "uncovered",
        "nfrEvidence",
        "defects"
    ],
    "hotfix-note": [
        "summary",
        "impact",
        "rollback"
    ],
    ga: [
        "version",
        "knownLimitations"
    ]
};
function trimString(value) {
    return typeof value === "string" ? value.trim() : value;
}
function canonicalValue(value) {
    if (Array.isArray(value)) return value.map((entry)=>canonicalValue(entry));
    if (value && typeof value === "object") {
        const record = value;
        const out = {};
        for (const key of Object.keys(record).sort()){
            const entry = record[key];
            if (entry === undefined) continue;
            out[key] = canonicalValue(entry);
        }
        return out;
    }
    return trimString(value);
}
export function semanticModel(kind, payload) {
    const fields = SEMANTIC_FIELDS[kind] ?? [];
    const raw = payload ?? {};
    const source = normalizePayloadForSemantics(kind, raw);
    const out = {};
    for (const field of fields){
        if (source[field] !== undefined) out[field] = canonicalValue(source[field]);
    }
    return out;
}
export function stableStringify(value) {
    if (Array.isArray(value)) return `[${value.map((entry)=>stableStringify(entry)).join(",")}]`;
    if (value && typeof value === "object") {
        const record = value;
        return `{${Object.keys(record).sort().map((key)=>`${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
    }
    return JSON.stringify(value ?? null);
}
export function artifactSemanticHash(kind, payload) {
    return sha256(stableStringify(semanticModel(kind, payload)));
}
function describeValue(value) {
    if (value === undefined) return "(缺失)";
    if (typeof value === "string") return `"${value}"`;
    return JSON.stringify(value);
}
function diffValues(a, b, path, out, maxDiffs) {
    if (out.length >= maxDiffs) return;
    if (a === b) return;
    if (a === undefined || b === undefined || a === null || b === null) {
        if (!(a === null && b === undefined) && !(a === undefined && b === null)) {
            out.push({
                path,
                markdown: a,
                payload: b
            });
        }
        return;
    }
    if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b)) {
            out.push({
                path,
                markdown: a,
                payload: b
            });
            return;
        }
        const length = Math.max(a.length, b.length);
        for(let index = 0; index < length; index += 1){
            if (out.length >= maxDiffs) return;
            diffValues(a[index], b[index], `${path}[${index}]`, out, maxDiffs);
        }
        return;
    }
    if (typeof a === "object" && typeof b === "object") {
        const recordA = a;
        const recordB = b;
        const keys = [
            ...new Set([
                ...Object.keys(recordA),
                ...Object.keys(recordB)
            ])
        ].sort();
        for (const key of keys){
            if (out.length >= maxDiffs) return;
            diffValues(recordA[key], recordB[key], path ? `${path}.${key}` : key, out, maxDiffs);
        }
        return;
    }
    out.push({
        path,
        markdown: a,
        payload: b
    });
}
export function diffArtifactSemantics(kind, a, b, maxDiffs = 20) {
    const out = [];
    diffValues(semanticModel(kind, a), semanticModel(kind, b), "", out, Math.max(1, maxDiffs));
    return out;
}
export function formatSemanticDiffs(diffs) {
    return diffs.slice(0, 20).map((diff)=>`${diff.path || "(root)"}: Markdown=${describeValue(diff.markdown)} / payload=${describeValue(diff.payload)}`).join("；");
}
export function emptyPayload(kind) {
    const out = {};
    for (const field of REQUIRED_PAYLOAD_FIELDS[kind] ?? [])out[field] = [];
    return out;
}
export function loadArtifactModel(kind, markdown) {
    const parsed = parseStructuredArtifact(markdown, kind);
    if (parsed.present) {
        if (parsed.issues.length > 0 || !parsed.envelope) {
            return {
                model: emptyPayload(kind),
                source: "structured",
                parseIssues: parsed.issues
            };
        }
        return {
            model: parsed.envelope.payload,
            source: "structured",
            parseIssues: []
        };
    }
    return {
        model: parseArtifactMarkdownInternal(kind, markdown),
        source: "markdown",
        parseIssues: []
    };
}
