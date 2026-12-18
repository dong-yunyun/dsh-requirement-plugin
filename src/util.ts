import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { RequirementState } from "./types.js";
import { findSectionMode, parseSectionsMode } from "./section-matcher.js";

/**
 * Execution mode of a requirement; states created before the field existed are standard.
 *
 * Kept in `util` (instead of `gates`) so both the gate layer and the validator can branch on it
 * without a circular import; `gates` re-exports it for its existing callers.
 */
export function executionMode(state: RequirementState): "standard" | "simple" {
  return state.mode === "simple" ? "simple" : "standard";
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function todayStamp(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

export function monthStamp(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export function shortId(length = 6): string {
  return randomBytes(Math.ceil(length / 2)).toString("hex").slice(0, length);
}

export function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true });
}

export function readText(file: string): string {
  return readFileSync(file, "utf8");
}

export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export function atomicWrite(file: string, content: string): void {
  ensureDir(path.dirname(file));
  const tmp = `${file}.tmp-${process.pid}-${shortId()}`;
  writeFileSync(tmp, content, "utf8");
  renameSync(tmp, file);
}

export function atomicWriteJson(file: string, value: unknown): void {
  atomicWrite(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function removeFileIfExists(file: string): void {
  if (existsSync(file)) rmSync(file, { force: true });
}

export function listDirectories(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

export function isPathInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export function assertRequirementId(id: string): string {
  if (!/^REQ-[0-9]{8}-[0-9]{3}$/.test(id)) {
    throw new Error(`非法需求 ID：${id}。期望格式 REQ-YYYYMMDD-NNN。`);
  }
  return id;
}

export function normalizeTitle(value: string): string {
  return value
    .replace(/^#+\s*/, "")
    .replace(/[0-9]+[.、\s]*/g, "")
    .replace(/[\s:：*_`]/g, "")
    .trim();
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface MarkdownSection {
  title: string;
  normalized: string;
  body: string;
}

/**
 * Parse sections in the active section mode (TODO 90a):
 * - legacy (default): old level-2 `##` sections with the old normalizer;
 * - enforced: H2–H4 heading tree with numbering/fence/blockquote handling (see section-matcher).
 */
export function parseSections(markdown: string): MarkdownSection[] {
  return parseSectionsMode(markdown) as MarkdownSection[];
}

/** Find one section in the active section mode (legacy substring first-match vs enforced exact). */
export function findSection(
  markdown: string,
  names: string[],
): MarkdownSection | undefined {
  return findSectionMode(markdown, names) as MarkdownSection | undefined;
}

export interface MarkdownTable {
  headers: string[];
  rows: Array<Record<string, string>>;
  raw: string[];
}

export function parseFirstTable(sectionBody: string): MarkdownTable | undefined {
  const lines = sectionBody.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((line) => line.trim().startsWith("|"));
  if (start < 0) return undefined;
  const tableLines: string[] = [];
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith("|")) break;
    tableLines.push(line);
  }
  if (tableLines.length < 2) return undefined;
  const split = (line: string) =>
    line
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());
  const headers = split(tableLines[0]);
  const rows = tableLines
    .slice(2)
    .filter((line) => !/^\|?\s*:?-{2,}/.test(line))
    .map((line) => {
      const cells = split(line);
      const row: Record<string, string> = {};
      headers.forEach((header, index) => {
        row[header] = cells[index] ?? "";
      });
      return row;
    });
  return { headers, rows, raw: tableLines };
}

export function tableRows(
  markdown: string,
  sectionNames: string[],
): Array<Record<string, string>> {
  const section = findSection(markdown, sectionNames);
  if (!section) return [];
  const table = parseFirstTable(section.body);
  return table?.rows ?? [];
}

/** Every Markdown table in a body, in document order (used where multiple tables share a chapter). */
export function parseAllTables(body: string): MarkdownTable[] {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const tables: MarkdownTable[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!lines[index].trim().startsWith("|")) continue;
    const start = index;
    while (index < lines.length && lines[index].trim().startsWith("|")) index += 1;
    const table = parseFirstTable(lines.slice(start, index).join("\n"));
    if (table) tables.push(table);
  }
  return tables;
}

/** One row's cell matched by a header name (normalized, substring match). */
export function tableCell(row: Record<string, string>, name: string): string {
  const key = Object.keys(row).find(
    (header) => normalizeTitle(header).includes(normalizeTitle(name)),
  );
  return key ? row[key] : "";
}

export function extractIds(text: string, prefix: string): string[] {
  const regex = new RegExp(`\\b${escapeRegExp(prefix)}-(\\d{3,})\\b`, "g");
  const ids = new Set<string>();
  for (const match of text.matchAll(regex)) {
    ids.add(`${prefix}-${match[1]}`);
  }
  return [...ids].sort();
}

export function collectText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(collectText).join("\n");
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>)
      .map(collectText)
      .join("\n");
  }
  return "";
}

export function normalizePattern(value: string): string {
  return value
    .toLowerCase()
    .replace(/[`*_#>]/g, "")
    .replace(/\b(?:req|fp|tp|mod|wb|dtc|tc|bug|f|cr|q)-\d{3,}\b/g, "")
    .replace(/[，。；、,.!?！？:：;；()[\]{}"'“”‘’]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function maxSeverity(
  a: "blocker" | "major" | "minor",
  b: "blocker" | "major" | "minor",
): "blocker" | "major" | "minor" {
  const rank = { minor: 0, major: 1, blocker: 2 } as const;
  return rank[a] >= rank[b] ? a : b;
}

export function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

export function truncate(value: string, max = 4000): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}\n...[truncated ${value.length - max} chars]`;
}

export function pluginRoot(): string {
  return path.resolve(import.meta.dirname, "..");
}

export function safeFilePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
}

/**
 * Deterministic JSON for hashing/digests: object keys sorted recursively, undefined fields omitted,
 * arrays kept in order. Used for confirmation state digests, packet hashes and semantic models.
 */
export function stableStringify(value: unknown): string {
  const normalize = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map((item) => normalize(item));
    if (input && typeof input === "object") {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(input as Record<string, unknown>).sort()) {
        const entry = (input as Record<string, unknown>)[key];
        if (entry === undefined) continue;
        out[key] = normalize(entry);
      }
      return out;
    }
    return input;
  };
  return JSON.stringify(normalize(value));
}
