/**
 * Unified structured acceptance matcher (TODO #35 / E8+N3+A5.5).
 *
 * A human ruling accepts items through `Escalation.acceptedItems`; every consumer (validation,
 * review scope, reconciliation, smoke, review material) matches through this single matcher.
 * Matching is exact on canonical keys:
 *   - `id`: TC-001 / REQ-001 / UI-001 / NFR-001 ... (uppercase, full equality, never substring)
 *   - `namespace`: smoke:browser / file:<path> / scope:<path> / nfr:<id> (path-normalised, exact;
 *     `scope:*` / `file:*` are explicit namespace wildcards)
 *   - `label`: normalized text (ASCII lowercase, collapsed whitespace, NFKC punctuation), exact
 *   - `wildcard`: the whole item `*` or `全部` only
 * Free text (`decision`) never participates in matching.
 */
import type { Escalation } from "./types.js";

export type AcceptanceKeyKind = "id" | "namespace" | "label" | "wildcard";

export interface AcceptanceKey {
  raw: string;
  canonical: string;
  kind: AcceptanceKeyKind;
}

export interface EscalationRef {
  /** Single referenced escalation (`ESC-NNN`). */
  escalationId: string;
  /** Canonical acceptance keys referenced for that escalation. */
  keys: string[];
  raw?: string;
}

export interface ParsedEscalationRef {
  escalationIds: string[];
  keys: string[];
}

const ID_PATTERN = /^[A-Z]{2,6}-\d{2,4}$/;
const NAMESPACE_PATTERN = /^([a-z][a-z0-9-]*):(.*)$/i;
const ESC_ID_PATTERN = /\bESC-\d{3}\b/g;
const ID_TOKEN_PATTERN = /\b[A-Z]{2,6}-\d{2,4}\b/g;
const NAMESPACE_TOKEN_PATTERN = /\b([a-z][a-z0-9-]*):(\*|[^\s、,，;；|（）()\[\]]+)/gi;
const COMPACT_REF_PATTERN = /ESC-(\d{3})\s*\[([^\]]+)\]/g;
const ACCEPT_SEGMENT_PATTERN = /(?:接受项键|accepts)\s*[:：]\s*([^）)\n|]+)/gi;
const KEY_SPLIT = /[、,，;；]+/;

const PATH_NAMESPACES = new Set(["file", "scope"]);
const ID_NAMESPACES = new Set(["nfr"]);

/** Strip display markup, fold full-width punctuation and collapse whitespace. */
function baseForm(raw: string): string {
  let value = String(raw ?? "")
    .replace(/`/g, "")
    .trim();
  const bold = /^(\*\*|__)(.+)\1$/.exec(value);
  if (bold) value = bold[2].trim();
  value = value.normalize("NFKC").replace(/\s+/g, " ").trim();
  return value;
}

function normalizeNamespaceValue(namespace: string, value: string): string | undefined {
  const ns = namespace.toLowerCase();
  let rest = value.trim();
  if (rest === "*") return "*";
  if (PATH_NAMESPACES.has(ns)) {
    rest = rest.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "").replace(/\/+$/, "");
  }
  if (ID_NAMESPACES.has(ns)) rest = rest.toUpperCase();
  if (!rest) return undefined;
  return rest;
}

/** Canonicalize one acceptance item; `undefined` for empty/invalid items. */
export function canonicalAcceptanceKey(item: string): AcceptanceKey | undefined {
  const raw = String(item ?? "");
  const base = baseForm(raw);
  if (!base) return undefined;

  // Complete-item wildcard only: `*` or `全部`.
  if (base === "*" || base === "全部") {
    return { raw, canonical: "*", kind: "wildcard" };
  }

  // ID keys: uppercase, equality only (never substring/prefix).
  const upper = base.toUpperCase();
  if (ID_PATTERN.test(upper)) {
    return { raw, canonical: upper, kind: "id" };
  }

  // Namespace keys: smoke:browser / file:<path> / scope:<path> / nfr:<id> ...
  const namespace = NAMESPACE_PATTERN.exec(base);
  if (namespace) {
    const ns = namespace[1].toLowerCase();
    const value = normalizeNamespaceValue(ns, namespace[2]);
    if (value !== undefined) {
      const canonical = `${ns}:${value}`;
      if (value === "*") {
        return { raw, canonical, kind: "wildcard" };
      }
      return { raw, canonical, kind: "namespace" };
    }
    return undefined;
  }

  // Label: normalized text, at least two non-punctuation characters, equality only.
  const label = base.replace(/[A-Z]/g, (ch) => ch.toLowerCase());
  const meaningful = label.replace(/[\s\p{P}\p{S}]/gu, "");
  if (meaningful.length < 2) return undefined;
  return { raw, canonical: label, kind: "label" };
}

/** Canonicalize a list of acceptance items, dropping invalid entries. */
export function canonicalAcceptanceKeys(items: string[] | undefined): AcceptanceKey[] {
  const out: AcceptanceKey[] = [];
  for (const item of items ?? []) {
    const key = canonicalAcceptanceKey(item);
    if (key) out.push(key);
  }
  return out;
}

/** Split an "接受项键：" segment value into canonical keys. */
function parseKeySegment(segment: string): string[] {
  const keys: string[] = [];
  for (const piece of segment.split(KEY_SPLIT)) {
    const key = canonicalAcceptanceKey(piece);
    if (key && !keys.includes(key.canonical)) keys.push(key.canonical);
  }
  return keys;
}

/** Explicit key tokens in free text: IDs (except ESC refs), namespaces and compact brackets. */
function explicitTokens(text: string): string[] {
  const keys: string[] = [];
  const push = (key: AcceptanceKey | undefined): void => {
    if (key && !keys.includes(key.canonical)) keys.push(key.canonical);
  };
  for (const match of text.matchAll(COMPACT_REF_PATTERN)) {
    for (const piece of match[2].split(KEY_SPLIT)) push(canonicalAcceptanceKey(piece));
  }
  for (const match of text.matchAll(ID_TOKEN_PATTERN)) {
    if (match[0].startsWith("ESC-")) continue;
    const key = canonicalAcceptanceKey(match[0]);
    if (key && key.kind === "id") push(key);
  }
  for (const match of text.matchAll(NAMESPACE_TOKEN_PATTERN)) {
    const key = canonicalAcceptanceKey(`${match[1]}:${match[2]}`);
    if (key && key.kind !== "label") push(key);
  }
  return keys;
}

function acceptSegments(text: string): string[] {
  const segments: string[] = [];
  for (const match of text.matchAll(ACCEPT_SEGMENT_PATTERN)) segments.push(match[1]);
  return segments;
}

/** Extract referenced escalation IDs and acceptance keys from one line/cell. */
export function parseEscalationRef(text: string): ParsedEscalationRef {
  const escalationIds = [
    ...new Set([...text.matchAll(ESC_ID_PATTERN)].map((match) => match[0])),
  ];
  const segments = acceptSegments(text);
  const keys: string[] = [];
  if (segments.length > 0) {
    for (const segment of segments) {
      for (const key of parseKeySegment(segment)) {
        if (!keys.includes(key)) keys.push(key);
      }
    }
  } else {
    for (const key of explicitTokens(text)) {
      if (!keys.includes(key)) keys.push(key);
    }
  }
  return { escalationIds, keys };
}

/** Ordered ID → keys pairing view (compact `ESC-001[TC-007]` or shared `接受项键` segment). */
export function splitEscalationRefs(text: string): EscalationRef[] {
  const refs: EscalationRef[] = [];
  const seen = new Set<string>();
  const add = (escalationId: string, keys: string[], raw?: string): void => {
    const id = escalationId.toUpperCase();
    const existing = refs.find((ref) => ref.escalationId === id);
    if (existing) {
      for (const key of keys) if (!existing.keys.includes(key)) existing.keys.push(key);
      return;
    }
    if (seen.has(id)) return;
    seen.add(id);
    refs.push({ escalationId: id, keys: [...new Set(keys)], ...(raw ? { raw } : {}) });
  };

  const compactIds = new Set<string>();
  for (const match of text.matchAll(COMPACT_REF_PATTERN)) {
    const id = `ESC-${match[1]}`;
    compactIds.add(id);
    const keys: string[] = [];
    for (const piece of match[2].split(KEY_SPLIT)) {
      const key = canonicalAcceptanceKey(piece);
      if (key && !keys.includes(key.canonical)) keys.push(key.canonical);
    }
    add(id, keys, match[0]);
  }
  const remainder = text.replace(COMPACT_REF_PATTERN, " ");
  const segments = acceptSegments(remainder);
  let sharedKeys: string[] = [];
  if (segments.length > 0) {
    for (const segment of segments) {
      for (const key of parseKeySegment(segment)) {
        if (!sharedKeys.includes(key)) sharedKeys.push(key);
      }
    }
  } else {
    sharedKeys = explicitTokens(remainder);
  }
  const remainingIds = [
    ...new Set([...remainder.matchAll(ESC_ID_PATTERN)].map((match) => match[0])),
  ];
  if (remainingIds.length > 0) {
    for (const id of remainingIds) add(id, sharedKeys);
  } else if (refs.length > 0 && sharedKeys.length > 0) {
    for (const ref of refs) {
      for (const key of sharedKeys) if (!ref.keys.includes(key)) ref.keys.push(key);
    }
  }
  return refs;
}

/** Effective canonical acceptance keys of one escalation (legacy: canonicalize on the fly). */
export function effectiveAcceptedKeys(escalation: Escalation | undefined): string[] {
  if (!escalation) return [];
  const stored = escalation.acceptedItemKeys;
  const source =
    Array.isArray(stored) && stored.length > 0 ? stored : escalation.acceptedItems ?? [];
  const keys: string[] = [];
  for (const item of source) {
    const key = canonicalAcceptanceKey(String(item));
    if (key && !keys.includes(key.canonical)) keys.push(key.canonical);
  }
  return keys;
}

function matchesAcceptedKey(accepted: string, wanted: string): boolean {
  if (accepted === "*") return true;
  if (accepted === wanted) return true;
  if (accepted === "scope:*" && wanted.startsWith("scope:")) return true;
  if (accepted === "file:*" && wanted.startsWith("file:")) return true;
  return false;
}

/** Whether one resolved escalation explicitly accepts one key (exact canonical match). */
export function escalationAcceptsKey(
  escalation: Escalation | undefined,
  key: string,
): boolean {
  if (!escalation || escalation.status !== "resolved") return false;
  const wanted = canonicalAcceptanceKey(key);
  if (!wanted) return false;
  const accepted = effectiveAcceptedKeys(escalation);
  if (accepted.length === 0) return false;
  return accepted.some((item) => matchesAcceptedKey(item, wanted.canonical));
}

/** Whether one resolved escalation accepts every key in the list. */
export function escalationAcceptsKeys(
  escalation: Escalation | undefined,
  keys: string[],
): boolean {
  if (!escalation || escalation.status !== "resolved") return false;
  if (keys.length === 0) return false;
  return keys.every((key) => escalationAcceptsKey(escalation, key));
}

/** Whether one resolved escalation accepts at least one of the keys. */
export function escalationAcceptsAnyKey(
  escalation: Escalation | undefined,
  keys: string[],
): boolean {
  if (!escalation || escalation.status !== "resolved") return false;
  if (keys.length === 0) return false;
  return keys.some((key) => escalationAcceptsKey(escalation, key));
}

/**
 * Compatibility wrapper: derive keys from text (`parseEscalationRef`, explicit or `接受项键`
 * segment) and match any of them; when no key can be derived the whole text is treated as one
 * canonical key. Exact matching only — legacy substring acceptance is gone.
 */
export function escalationAcceptsText(
  escalation: Escalation | undefined,
  text: string,
): boolean {
  if (!escalation || escalation.status !== "resolved") return false;
  const parsed = parseEscalationRef(text);
  let keys = parsed.keys;
  if (keys.length === 0) {
    const label = canonicalAcceptanceKey(text);
    if (label) keys = [label.canonical];
  }
  if (keys.length === 0) return false;
  return escalationAcceptsAnyKey(escalation, keys);
}

/**
 * Human-readable acceptance guidance: expected keys, the canonical keys the escalation already
 * accepts, the acceptable-key list and a ready-to-use `req_escalate(resolve, acceptedItems=[...])`
 * example.
 */
export function describeAcceptableKeys(
  escalation: Escalation | undefined,
  expected: string[] = [],
): string {
  const accepted = effectiveAcceptedKeys(escalation);
  const expectedCanonical = [
    ...new Set(
      expected
        .map((item) => canonicalAcceptanceKey(item)?.canonical)
        .filter((item): item is string => Boolean(item)),
    ),
  ];
  const exampleKey = expectedCanonical[0] ?? "TC-001";
  const acceptedText = accepted.length > 0 ? accepted.join("、") : "（无）";
  return [
    `期望键：${expectedCanonical.length > 0 ? expectedCanonical.join("、") : "（未能从文档推导出键）"}`,
    `该升级已接受（acceptedItems，canonical）：${acceptedText}`,
    `可接受键清单：${acceptedText}`,
    `若需接受，请由真人裁决后由主控调用：req_escalate({action:"resolve", escalationId:"${escalation?.id ?? "ESC-001"}", decision:"<真人决定>", requirementAction:"continue", acceptedItems:["${exampleKey}"]})`,
    "说明：接受项按精确键匹配（ID/路径/命名空间/label 全等；不使用正文措辞；通配仅显式 \"*\"/\"全部\"/\"scope:*\"）。",
  ].join("；");
}
