/**
 * Design-entry registry: deterministic extraction of every design item declared upstream.
 *
 * Test design, test execution and review must be checked against what the design *declares*, not
 * against what the implementation happens to contain. This module reads the upstream deliverables
 * (clarification / design-p1 / design-p2 / merged simple-design) with the same table shapes the
 * design validators already enforce and produces one flat list of entries:
 *
 *   { id, kind, source, section, refs }
 *
 * Every table row must carry a stable ID; a missing/malformed ID, a duplicate ID, a missing table
 * or an unknown reference is an error — the extraction never silently drops a row or a table.
 */
import type { ExecutionMode } from "./types.js";
import type { MarkdownSection, MarkdownTable } from "./util.js";
import {
  normalizeTitle,
  parseAllTables,
  tableCell,
} from "./util.js";
import {
  isUiRequirement,
  uiDeliveryFileRows,
  uiMappingRows,
} from "./ui-design.js";
import { sectionNodesMatching } from "./section-matcher.js";
import { withSectionMode } from "./section-modes.js";
import { getSectionMode } from "./section-modes.js";
import {
  parsePathCell,
  validateDeclaredPath,
  type DesignPathEntry,
} from "./design-paths.js";
import type { ValidationIssue } from "./issues.js";
import { parseNfrRows } from "./nfr-registry.js";
import { parseStructuredArtifact } from "./artifact-parse.js";
import { renderArtifact } from "./artifact-render.js";

/**
 * OPT-01: when a design deliverable carries a valid `req-artifact` structured block, the registry
 * is built from the payload-derived canonical Markdown (single source = payload) instead of
 * scraping the hand-written body.
 */
function designMarkdown(kind: "clarification" | "design-p1" | "design-p2" | "simple-design", markdown: string): string {
  if (!markdown || !markdown.includes("```json req-artifact")) return markdown;
  const parsed = parseStructuredArtifact(markdown, kind);
  if (!parsed.envelope) return markdown;
  try {
    return renderArtifact(kind, parsed.envelope.payload as never, {
      includeStructuredBlock: false,
    });
  } catch {
    return markdown;
  }
}

export type DesignEntryKind =
  | "REQ"
  | "FP"
  | "TP"
  | "MOD"
  | "IF"
  | "WB"
  | "DTC"
  | "FIELD"
  | "FRAME"
  | "UI"
  | "NFR";

export type DesignSource = "clarification" | "design-p1" | "design-p2" | "simple-design";

export const DESIGN_ENTRY_KINDS: DesignEntryKind[] = [
  "REQ",
  "FP",
  "TP",
  "MOD",
  "IF",
  "WB",
  "DTC",
  "FIELD",
  "FRAME",
  "UI",
  "NFR",
];

/** Kinds whose wiring is a contract (interface entry, interface field, frame field, UI element). */
export const CONTRACT_ENTRY_KINDS: DesignEntryKind[] = ["IF", "FIELD", "FRAME", "UI"];

/**
 * Kinds that describe something which must *exist* in the implementation. A test plan has to carry
 * an existence/negative test for each of them, so a missing implementation fails the test instead
 * of being quietly omitted.
 */
export const EXISTENCE_ENTRY_KINDS: DesignEntryKind[] = ["FP", "MOD", "IF", "FIELD", "FRAME", "UI"];

export interface DesignEntryNfr {
  category: string;
  indicator: string;
  priority?: string;
  targetValue?: string;
  measureMethod?: string;
  applicable?: boolean;
}

export interface DesignEntry {
  id: string;
  kind: DesignEntryKind;
  source: DesignSource;
  section: string;
  refs: string[];
  /** NFR metric metadata (only for kind === "NFR"). */
  nfr?: DesignEntryNfr;
  /** Original table row (normalized columns) so the design graph can read field-level attributes. */
  row?: Record<string, string>;
}

/**
 * One file the design declares as a required delivery (module table path, UI delivery file list or
 * UI mapping file column). The reconciliation gate checks these against the code directory; the
 * reviewer scope uses them as the declared file list.
 */
export interface DesignFileEntry {
  /** Resolved repo-relative path (file or directory). */
  path: string;
  source: DesignSource;
  section: string;
  refs: string[];
  /** Author's original spelling when it differs / is retained for diagnostics (TODO 90b). */
  rawPath?: string;
  kind?: "file" | "dir" | "glob";
  form?: string;
  resolvedFrom?: string;
  baseDir?: string;
  matches?: string[];
}

export interface DesignRegistry {
  entries: DesignEntry[];
  files: DesignFileEntry[];
  errors: string[];
  counts: Record<DesignEntryKind, number>;
  /** Structured parse issues parallel to `errors` (TODO 89/90b). */
  issues?: ValidationIssue[];
  warnings?: string[];
  /** Invalid path entries (retained raw/form for diagnostics; never silently dropped). */
  invalidFiles?: Array<{ rawPath: string; path?: string; kind?: string; source: DesignSource; section: string; issues: ValidationIssue[] }>;
  /** True when a module/file list, mapping file column or delivery file list declared paths. */
  fileListDeclared?: boolean;
  /** True when the design explicitly says there are no delivery files (不适用). */
  fileListNotApplicable?: boolean;
}

export interface DesignRegistryInput {
  mode: ExecutionMode;
  clarificationMarkdown?: string;
  p1Markdown?: string;
  p2Markdown?: string;
  simpleDesignMarkdown?: string;
  sectionMode?: "legacy" | "enforced";
}

const DESIGN_ID_TOKEN = /\b(REQ|FP|TP|MOD|IF|WB|DTC|FIELD|FRAME|UI|NFR)-(\d+)\b/g;
const DESIGN_ID_FORMAT = /^(REQ|FP|TP|MOD|IF|WB|DTC|FIELD|FRAME|UI|NFR)-\d{3}$/;
const KIND_PREFIXES = new Set<string>(DESIGN_ENTRY_KINDS);

/** All design-ID-shaped tokens in a piece of text (malformed digit counts are kept so callers can reject them). */
export function extractDesignIds(text: string): string[] {
  const ids = new Set<string>();
  // Requirement IDs (`REQ-YYYYMMDD-NNN`) are not design-entry IDs; strip them before matching.
  const cleaned = text.replace(/\bREQ-\d{8}-\d{3}\b/g, "");
  for (const match of cleaned.matchAll(DESIGN_ID_TOKEN)) {
    ids.add(`${match[1]}-${match[2]}`);
  }
  return [...ids].sort();
}

/** Whether one token is a well-formed design entry ID (`KIND-3 digits`). */
export function isValidDesignId(id: string): boolean {
  return DESIGN_ID_FORMAT.test(id);
}

/** Kind implied by an ID's prefix, or undefined when the prefix is not a design kind. */
export function designKindOfId(id: string): DesignEntryKind | undefined {
  const prefix = id.split("-")[0];
  return KIND_PREFIXES.has(prefix) ? (prefix as DesignEntryKind) : undefined;
}

interface RegistryBuilder {
  entries: DesignEntry[];
  files: DesignFileEntry[];
  fileSeen: Map<string, DesignFileEntry>;
  errors: string[];
  issues: ValidationIssue[];
  warnings: string[];
  invalidFiles: DesignRegistry["invalidFiles"];
  fileListDeclared: boolean;
  seenNotApplicable: boolean;
  seen: Map<string, DesignEntry>;
}

function createBuilder(): RegistryBuilder {
  return {
    entries: [],
    files: [],
    fileSeen: new Map(),
    errors: [],
    issues: [],
    warnings: [],
    invalidFiles: [],
    fileListDeclared: false,
    seenNotApplicable: false,
    seen: new Map(),
  };
}

function recordRegistryIssue(
  builder: RegistryBuilder,
  value: ValidationIssue,
  source: DesignSource,
  section: string,
  rawPath?: string,
): void {
  if (value.severity === "warning") {
    builder.warnings.push(value.message);
    return;
  }
  builder.errors.push(value.message);
  builder.issues.push(value);
  if (rawPath !== undefined) {
    if (!builder.invalidFiles) builder.invalidFiles = [];
    builder.invalidFiles.push({
      rawPath,
      kind: value.rule,
      source,
      section,
      issues: [value],
    });
  }
}

function addPathEntry(
  builder: RegistryBuilder,
  entry: DesignPathEntry,
  source: DesignSource,
  section: string,
  refs: string[],
): void {
  if (entry.placeholder || !entry.path) return;
  addFile(builder, {
    path: entry.path,
    rawPath: entry.rawPath,
    kind: entry.kind,
    form: entry.form,
    resolvedFrom: entry.resolvedFrom,
    baseDir: entry.baseDir,
    ...(entry.matches ? { matches: entry.matches } : {}),
    source,
    section,
    refs,
  });
}

function addFile(builder: RegistryBuilder, entry: DesignFileEntry): void {
  const rawPath = entry.rawPath ?? entry.path;
  // Legacy mode keeps old warnings-only behavior; new requirements fail closed on invalid paths.
  const validation = validateDeclaredPath(entry.path, { mode: getSectionMode() });
  if (!validation.ok) {
    for (const value of validation.issues) {
      recordRegistryIssue(builder, value, entry.source, entry.section, rawPath);
    }
    return;
  }
  const normalized = validation.entry?.path ?? entry.path.replace(/\\/g, "/").replace(/^\.\//, "");
  const existing = builder.fileSeen.get(normalized);
  if (existing) {
    existing.refs = [...new Set([...existing.refs, ...entry.refs])];
    return;
  }
  const stored: DesignFileEntry = {
    ...entry,
    path: normalized,
    rawPath,
    refs: [...new Set(entry.refs)],
  };
  builder.files.push(stored);
  builder.fileSeen.set(normalized, stored);
}

function directoryColumnOf(row: Record<string, string>): string {
  return (
    tableCell(row, "目录") || tableCell(row, "基目录") || tableCell(row, "所在目录") || ""
  ).trim();
}

/** Register the file paths of one parsed table column (a cell may hold several paths). */
function addFileRows(
  builder: RegistryBuilder,
  rows: Array<Record<string, string>>,
  columns: string[],
  source: DesignSource,
  section: string,
  refColumns: string[] = [],
): void {
  for (const row of rows) {
    let cellText = "";
    for (const column of columns) {
      cellText = tableCell(row, column);
      if (cellText.trim()) break;
    }
    const directory = directoryColumnOf(row);
    const refs: string[] = [];
    for (const column of refColumns) refs.push(...extractDesignIds(tableCell(row, column)));
    const parsed = parsePathCell(cellText, { directory, mode: getSectionMode() });
    if (cellText.trim() || directory) builder.fileListDeclared = true;
    for (const value of parsed.issues) {
      recordRegistryIssue(builder, value, source, section, value.received);
    }
    for (const entry of parsed.entries) {
      addPathEntry(builder, entry, source, section, [...new Set(refs)]);
    }
  }
}

function firstSectionTitle(markdown: string, names: string[]): string {
  return matchingSections(markdown, names)[0]?.title ?? names[0];
}

function addModuleFiles(
  markdown: string,
  builder: RegistryBuilder,
  source: DesignSource,
  sectionNames: string[],
  pathColumns: string[],
): void {
  for (const section of matchingSections(markdown, sectionNames)) {
    for (const table of parseAllTables(section.body)) {
      addFileRows(builder, table.rows, pathColumns, source, section.title);
    }
  }
}

/**
 * UI mapping table + delivery file list: register every UI-NNN as a UI design entry (so the test
 * plan must cover it) and every mapped/declared file as a required delivery file.
 */
function addUiDesignFiles(
  markdown: string,
  builder: RegistryBuilder,
  source: DesignSource,
  uiMode: boolean,
): void {
  if (!uiMode) return;
  const mappingSection = firstSectionTitle(markdown, ["界面元素映射"]);
  for (const row of uiMappingRows(markdown)) {
    if (row.id) {
      addEntry(builder, {
        id: row.id,
        kind: "UI",
        source,
        section: mappingSection,
        refs: extractDesignIds(row.fields),
        row: row.raw,
      });
    }
    if (row.fileCell.trim()) builder.fileListDeclared = true;
    for (const value of row.pathIssues ?? []) {
      recordRegistryIssue(builder, value, source, mappingSection, value.received);
    }
    for (const entry of row.pathEntries ?? []) {
      addPathEntry(builder, entry, source, mappingSection, row.id ? [row.id] : []);
    }
  }
  const fileSection = firstSectionTitle(markdown, ["交付文件清单"]);
  for (const row of uiDeliveryFileRows(markdown)) {
    if (row.pathCell.trim()) builder.fileListDeclared = true;
    for (const value of row.pathIssues ?? []) {
      recordRegistryIssue(builder, value, source, fileSection, value.received);
    }
    for (const entry of row.pathEntries ?? []) {
      addPathEntry(builder, entry, source, fileSection, row.refs);
    }
  }
}

function addEntry(builder: RegistryBuilder, entry: DesignEntry): void {
  if (!isValidDesignId(entry.id) || designKindOfId(entry.id) !== entry.kind) {
    builder.errors.push(
      `设计注册表[${entry.source}] ${entry.section}：条目 ID 非法或无法识别「${entry.id || "(空)"}」，期望 ${entry.kind}-001 形式（3 位数字）。`,
    );
    return;
  }
  const existing = builder.seen.get(entry.id);
  if (existing) {
    builder.errors.push(
      `设计注册表[${entry.source}] 重复设计条目 ID ${entry.id}（${existing.source}/${existing.section} 与 ${entry.source}/${entry.section}）。`,
    );
    return;
  }
  builder.entries.push(entry);
  builder.seen.set(entry.id, entry);
}

function matchingSections(markdown: string, names: string[]): MarkdownSection[] {
  return sectionNodesMatching(markdown, names).map((section) => ({
    title: section.title,
    normalized: section.normalized,
    body: section.body,
  }));
}

function hasHeader(headers: string[], name: string): boolean {
  const target = normalizeTitle(name);
  return headers.some((header) => normalizeTitle(header).includes(target));
}

function checkHeaders(
  builder: RegistryBuilder,
  source: DesignSource,
  label: string,
  table: MarkdownTable,
  required: string[],
): void {
  for (const header of required) {
    if (!hasHeader(table.headers, header)) {
      builder.errors.push(`设计注册表[${source}] ${label} 表格缺少列：${header}`);
    }
  }
}

interface RowRegistration {
  source: DesignSource;
  section: string;
  kind: DesignEntryKind;
  idColumns: string[];
  refColumns?: string[];
}

function registerRows(
  builder: RegistryBuilder,
  rows: Array<Record<string, string>>,
  spec: RowRegistration,
): void {
  for (const row of rows) {
    let id = "";
    for (const column of spec.idColumns) {
      id = tableCell(row, column).trim();
      if (id) break;
    }
    const refs: string[] = [];
    for (const column of spec.refColumns ?? []) {
      refs.push(...extractDesignIds(tableCell(row, column)));
    }
    addEntry(builder, {
      id,
      kind: spec.kind,
      source: spec.source,
      section: spec.section,
      refs: [...new Set(refs)],
      row,
    });
  }
}

function extractRequirementEntries(
  markdown: string,
  source: DesignSource,
  builder: RegistryBuilder,
): void {
  const sections = sectionNodesMatching(markdown, ["功能需求", "基线需求"]).map(
    (section) => ({
      title: section.title,
      normalized: section.normalized,
      body: section.body,
    }),
  );
  if (sections.length === 0) {
    builder.errors.push(`设计注册表[${source}] 缺少章节：功能需求（REQ 功能需求表）。`);
    return;
  }
  const tables = sections.flatMap((section) => parseAllTables(section.body));
  if (tables.length === 0) {
    builder.errors.push(`设计注册表[${source}] 功能需求缺少 Markdown 表格。`);
    return;
  }
  const isRequirementTable = (table: MarkdownTable) =>
    hasHeader(table.headers, "ID") &&
    (hasHeader(table.headers, "功能描述") ||
      hasHeader(table.headers, "验收标准") ||
      hasHeader(table.headers, "描述"));
  const matched = tables.filter(isRequirementTable);
  const chosen = matched.length > 0 ? matched : tables;
  for (const table of chosen) {
    checkHeaders(builder, source, "功能需求", table, ["ID", "验收标准"]);
    registerRows(builder, table.rows, {
      source,
      section: sections[0].title,
      kind: "REQ",
      idColumns: ["ID"],
    });
  }
}

interface SectionTableSpec {
  source: DesignSource;
  sectionNames: string[];
  label: string;
  kind: DesignEntryKind;
  requiredHeaders: string[];
  idColumns: string[];
  refColumns?: string[];
}

function extractSectionTable(
  markdown: string,
  builder: RegistryBuilder,
  spec: SectionTableSpec,
): void {
  const sections = matchingSections(markdown, spec.sectionNames);
  if (sections.length === 0) {
    builder.errors.push(
      `设计注册表[${spec.source}] 缺少章节：${spec.label}（${spec.sectionNames[0]}）。`,
    );
    return;
  }
  const tables = sections.flatMap((section) => parseAllTables(section.body));
  if (tables.length === 0) {
    builder.errors.push(`设计注册表[${spec.source}] ${spec.label} 缺少 Markdown 表格。`);
    return;
  }
  for (const table of tables) {
    checkHeaders(builder, spec.source, spec.label, table, spec.requiredHeaders);
    registerRows(builder, table.rows, {
      source: spec.source,
      section: sections[0].title,
      kind: spec.kind,
      idColumns: spec.idColumns,
      refColumns: spec.refColumns,
    });
  }
}

const CONTRACT_SECTION_NAMES = [
  "接口契约字段与界面元素清单",
  "接口契约字段与界面元素",
  "接口契约字段",
  "契约字段与界面元素",
  "契约清单",
];

const CONTRACT_REQUIRED_HEADERS = ["契约项ID", "类型", "名称", "生产端", "传输/承载", "消费端"];

function isContractTable(table: MarkdownTable): boolean {
  return (
    hasHeader(table.headers, "契约项ID") ||
    (hasHeader(table.headers, "ID") &&
      hasHeader(table.headers, "类型") &&
      (hasHeader(table.headers, "生产端") || hasHeader(table.headers, "消费端")))
  );
}

function registerContractRows(
  builder: RegistryBuilder,
  rows: Array<Record<string, string>>,
  source: DesignSource,
  section: string,
): void {
  for (const row of rows) {
    const id = tableCell(row, "契约项ID").trim() || tableCell(row, "ID").trim();
    if (!id) {
      builder.errors.push(
        `设计注册表[${source}] ${section}：无法识别的契约表格行（缺少契约项ID）：${Object.values(row).join(" | ")}`,
      );
      continue;
    }
    const kind = designKindOfId(id);
    if (!kind || !CONTRACT_ENTRY_KINDS.includes(kind)) {
      builder.errors.push(
        `设计注册表[${source}] ${section}：契约项 ID 非法「${id}」，期望 IF-001 / FIELD-001 / FRAME-001 / UI-001。`,
      );
      continue;
    }
    // Parent reference (所属接口/帧/界面) + three endpoints enter the registry refs so their
    // existence is checked with the same rule as every other reference (TODO 80 L3).
    const parentCell =
      tableCell(row, "所属接口/帧/界面") ||
      tableCell(row, "所属接口") ||
      tableCell(row, "所属帧") ||
      tableCell(row, "所属界面") ||
      tableCell(row, "父接口") ||
      tableCell(row, "父");
    const refs = [
      ...extractDesignIds(parentCell),
      ...extractDesignIds(tableCell(row, "生产端")),
      ...extractDesignIds(tableCell(row, "传输/承载")),
      ...extractDesignIds(tableCell(row, "消费端")),
    ];
    addEntry(builder, {
      id,
      kind,
      source,
      section,
      refs: [...new Set(refs)],
      row,
    });
  }
}

function hasNotApplicableContractNote(text: string): boolean {
  return /不适用/.test(text) && /(无接口|无帧|无界面|无契约|无字段)/.test(text);
}

function extractContractTable(
  markdown: string,
  builder: RegistryBuilder,
  source: DesignSource,
  sectionNames: string[],
): void {
  const sections = matchingSections(markdown, sectionNames);
  if (sections.length === 0) {
    builder.errors.push(
      `设计注册表[${source}] 缺少章节：接口契约字段与界面元素清单（${CONTRACT_REQUIRED_HEADERS.join(" | ")}；无契约项须写「不适用：无接口/帧/界面字段」）。`,
    );
    return;
  }
  const tables = sections
    .flatMap((section) => parseAllTables(section.body))
    .filter(isContractTable);
  if (tables.length === 0) {
    const text = sections.map((section) => section.body).join("\n");
    if (hasNotApplicableContractNote(text)) return;
    builder.errors.push(
      `设计注册表[${source}] 接口契约字段与界面元素清单缺少 Markdown 表格（无契约项时须显式写「不适用：无接口/帧/界面字段」）。`,
    );
    return;
  }
  for (const table of tables) {
    checkHeaders(builder, source, "接口契约字段与界面元素清单", table, CONTRACT_REQUIRED_HEADERS);
    registerContractRows(builder, table.rows, source, sections[0].title);
  }
}

function extractP1(markdown: string, builder: RegistryBuilder): void {
  extractSectionTable(markdown, builder, {
    source: "design-p1",
    sectionNames: ["功能点分解"],
    label: "功能点分解",
    kind: "FP",
    requiredHeaders: ["ID", "对应REQ"],
    idColumns: ["ID"],
    refColumns: ["对应REQ"],
  });
  extractSectionTable(markdown, builder, {
    source: "design-p1",
    sectionNames: ["功能测试点"],
    label: "功能测试点",
    kind: "TP",
    requiredHeaders: ["ID", "对应FP"],
    idColumns: ["ID"],
    refColumns: ["对应FP"],
  });
}

function extractP2(markdown: string, builder: RegistryBuilder, uiMode: boolean): void {
  extractSectionTable(markdown, builder, {
    source: "design-p2",
    sectionNames: ["模块与文件清单"],
    label: "模块与文件清单",
    kind: "MOD",
    requiredHeaders: ["ID", "路径", "对应FP"],
    idColumns: ["ID"],
    refColumns: ["对应FP"],
  });
  addModuleFiles(markdown, builder, "design-p2", ["模块与文件清单"], ["路径"]);
  extractSectionTable(markdown, builder, {
    source: "design-p2",
    sectionNames: ["接口设计"],
    label: "接口设计",
    kind: "IF",
    requiredHeaders: ["ID", "模块", "签名", "入参", "出参", "错误码"],
    idColumns: ["ID"],
    refColumns: ["模块"],
  });
  extractSectionTable(markdown, builder, {
    source: "design-p2",
    sectionNames: ["白盒测试设计"],
    label: "白盒测试设计",
    kind: "WB",
    requiredHeaders: ["ID", "模块"],
    idColumns: ["ID"],
    refColumns: ["模块"],
  });
  extractSectionTable(markdown, builder, {
    source: "design-p2",
    sectionNames: ["功能测试设计"],
    label: "功能测试设计",
    kind: "DTC",
    requiredHeaders: ["ID", "对应TP"],
    idColumns: ["ID"],
    refColumns: ["对应TP"],
  });
  extractContractTable(markdown, builder, "design-p2", CONTRACT_SECTION_NAMES);
  addUiDesignFiles(markdown, builder, "design-p2", uiMode);
}

function extractSimple(markdown: string, builder: RegistryBuilder): void {
  extractRequirementEntries(markdown, "simple-design", builder);
  const sections = matchingSections(markdown, ["设计要点", "设计概要"]);
  if (sections.length === 0) {
    builder.errors.push(`设计注册表[simple-design] 缺少章节：设计要点（含 FP→TP、模块/文件与契约表）。`);
    return;
  }
  const sectionTitle = sections[0].title;
  const tables = sections.flatMap((section) => parseAllTables(section.body));

  const fpTables = tables.filter(
    (table) => hasHeader(table.headers, "ID") && hasHeader(table.headers, "测试点"),
  );
  if (fpTables.length === 0) {
    builder.errors.push(
      `设计注册表[simple-design] 设计要点缺少 FP→TP 简明表（ID | 名称 | 对应REQ | 测试点）。`,
    );
  }
  for (const table of fpTables) {
    checkHeaders(builder, "simple-design", "FP→TP 简明表", table, ["ID", "对应REQ", "测试点"]);
    for (const row of table.rows) {
      const id = tableCell(row, "ID").trim();
      const refs = extractDesignIds(tableCell(row, "对应REQ"));
      const tpRefs = extractDesignIds(tableCell(row, "测试点"));
      const before = builder.entries.length;
      addEntry(builder, { id, kind: "FP", source: "simple-design", section: sectionTitle, refs });
      const known = builder.seen.has(id) || builder.entries.length > before;
      if (known && tpRefs.length === 0) {
        builder.errors.push(
          `设计注册表[simple-design] 功能点 ${id} 未声明任何测试点（TP-xxx）。`,
        );
      }
      for (const tp of tpRefs) {
        addEntry(builder, { id: tp, kind: "TP", source: "simple-design", section: sectionTitle, refs: [id] });
      }
    }
  }

  const modTables = tables.filter(
    (table) =>
      (hasHeader(table.headers, "模块ID") ||
        (hasHeader(table.headers, "ID") && hasHeader(table.headers, "职责"))) &&
      (hasHeader(table.headers, "文件/路径") ||
        hasHeader(table.headers, "路径") ||
        (hasHeader(table.headers, "文件") && hasHeader(table.headers, "职责"))) &&
      hasHeader(table.headers, "职责"),
  );
  if (modTables.length === 0) {
    builder.errors.push(
      `设计注册表[simple-design] 设计要点缺少模块/文件表（模块ID | 文件/路径 | 职责 | 接口/入口）。`,
    );
  }
  for (const table of modTables) {
    checkHeaders(builder, "simple-design", "模块/文件表", table, ["模块ID", "文件/路径", "职责"]);
    registerRows(builder, table.rows, {
      source: "simple-design",
      section: sectionTitle,
      kind: "MOD",
      idColumns: ["模块ID", "ID"],
    });
    addFileRows(
      builder,
      table.rows,
      ["文件/路径", "路径", "文件路径", "文件"],
      "simple-design",
      sectionTitle,
    );
  }
  addUiDesignFiles(markdown, builder, "simple-design", isUiRequirement(markdown));

  const contractTables = tables.filter(isContractTable);
  if (contractTables.length === 0) {
    const body = sections.map((section) => section.body).join("\n");
    if (!hasNotApplicableContractNote(body)) {
      builder.errors.push(
        `设计注册表[simple-design] 设计要点缺少契约清单（契约项ID | 类型 | 名称 | 生产端 | 传输/承载 | 消费端；无契约项须写「不适用：无接口/帧/界面字段」）。`,
      );
    }
  }
  for (const table of contractTables) {
    checkHeaders(builder, "simple-design", "契约清单", table, CONTRACT_REQUIRED_HEADERS);
    registerContractRows(builder, table.rows, "simple-design", sectionTitle);
  }
}

function finalizeRegistry(builder: RegistryBuilder): DesignRegistry {
  for (const entry of builder.entries) {
    for (const ref of entry.refs) {
      if (!isValidDesignId(ref)) {
        builder.errors.push(
          `设计注册表[${entry.source}] ${entry.id} 引用了非法编号「${ref}」。`,
        );
      } else if (!builder.seen.has(ref)) {
        builder.errors.push(
          `设计注册表[${entry.source}] ${entry.id} 引用了不存在的设计条目 ${ref}。`,
        );
      }
    }
  }
  const counts = Object.fromEntries(
    DESIGN_ENTRY_KINDS.map((kind) => [
      kind,
      builder.entries.filter((entry) => entry.kind === kind).length,
    ]),
  ) as Record<DesignEntryKind, number>;
  return {
    entries: builder.entries,
    files: builder.files,
    errors: builder.errors,
    counts,
    ...(builder.issues.length > 0 ? { issues: builder.issues } : {}),
    ...(builder.warnings.length > 0 ? { warnings: builder.warnings } : {}),
    ...(builder.invalidFiles && builder.invalidFiles.length > 0
      ? { invalidFiles: builder.invalidFiles }
      : {}),
    fileListDeclared: builder.fileListDeclared,
    fileListNotApplicable: builder.seenNotApplicable,
  };
}

/**
 * Register NFR metric rows that carry an NFR-ID (TODO 52 / H2). Legacy tables without the ID
 * column register nothing here; the NFR validators report the missing column with the proper
 * legacy/enforced mode policy.
 */
function extractNfrEntries(
  markdown: string,
  source: DesignSource,
  kind: "clarification" | "simple-design",
  builder: RegistryBuilder,
): void {
  const table = parseNfrRows(markdown, kind);
  if (!table.sectionFound || !table.tableFound || !table.hasIdColumn) return;
  for (const row of table.rows) {
    if (!row.nfrId) continue;
    addEntry(builder, {
      id: row.nfrId,
      kind: "NFR",
      source,
      section: kind === "clarification" ? "非功能指标" : "NFR 与设计响应",
      refs: [],
      nfr: {
        category: row.category,
        indicator: row.indicator,
        ...(row.priority ? { priority: row.priority } : {}),
        ...(row.targetValue ? { targetValue: row.targetValue } : {}),
        ...(row.measureMethod ? { measureMethod: row.measureMethod } : {}),
        applicable: row.applicable,
      },
    });
  }
}

/** Build the design-entry registry for one mode from the upstream deliverables present. */
export function buildDesignRegistry(input: DesignRegistryInput): DesignRegistry {
  const sectionMode = input.sectionMode ?? getSectionMode();
  return withSectionMode(sectionMode, () => {
    const builder = createBuilder();
    const allMarkdown = [
      input.clarificationMarkdown ?? "",
      input.p1Markdown ?? "",
      input.p2Markdown ?? "",
      input.simpleDesignMarkdown ?? "",
    ].join("\n");
    builder.seenNotApplicable = /(?:无交付文件|无文件交付|交付文件[^\n]{0,6}不适用|不适用[^\n]{0,12}(?:无交付文件|无文件|交付文件))/.test(
      allMarkdown,
    );
    if (input.mode === "simple") {
      const simple = designMarkdown("simple-design", input.simpleDesignMarkdown ?? "");
      if (simple.trim()) {
        extractSimple(simple, builder);
        extractNfrEntries(simple, "simple-design", "simple-design", builder);
      }
    } else {
      const clarification = designMarkdown("clarification", input.clarificationMarkdown ?? "");
      const p1 = designMarkdown("design-p1", input.p1Markdown ?? "");
      const p2 = designMarkdown("design-p2", input.p2Markdown ?? "");
      if (clarification.trim()) {
        extractRequirementEntries(clarification, "clarification", builder);
        extractNfrEntries(clarification, "clarification", "clarification", builder);
      }
      if (p1.trim()) extractP1(p1, builder);
      if (p2.trim()) extractP2(p2, builder, isUiRequirement(clarification));
    }
    return finalizeRegistry(builder);
  });
}

/** Registry entries whose kind is in the given list, in extraction order. */
export function entriesOfKinds(
  registry: DesignRegistry,
  kinds: DesignEntryKind[],
): DesignEntry[] {
  return registry.entries.filter((entry) => kinds.includes(entry.kind));
}

/** NFR entries view (H2): the same entries array filtered to kind NFR (no second source). */
export function nfrEntries(registry: DesignRegistry): DesignEntry[] {
  return registry.entries.filter((entry) => entry.kind === "NFR");
}
