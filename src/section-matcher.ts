/**
 * Section heading parser/matcher (TODO 90a, protocol `artifact.sections`).
 *
 * Enforced mode (new requirements, workflowVersion=2):
 *  - recognizes ATX headings H2–H4 with optional leading numbering (`3.`, `3.1`, `§3`, `三、`,
 *    `第3章`, fullwidth digits) and emphasis/backticks;
 *  - ignores headings inside fenced code blocks, blockquotes, HTML comments and table rows;
 *  - matches only the canonical title, declared aliases or an allowed parenthetical suffix;
 *    arbitrary substring matching is forbidden (`非功能需求` never matches `功能需求`);
 *  - section body ends at the next heading of the same or higher level;
 *  - single-value sections with multiple top-level matches report ERR-PROTO-010; H1/level or
 *    near-miss headings report ERR-PROTO-011.
 *
 * Legacy mode keeps the old level-2 `includes` first-match behavior.
 */
import { issue, type ValidationIssue } from "./issues.js";
import { protocolRules } from "./protocol-registry.js";
import { getSectionMode, withSectionMode, type SectionMode } from "./section-modes.js";
export { getSectionMode, withSectionMode };
import { isWorkflowV2 } from "./workflow-version.js";
import type { RequirementState } from "./types.js";

export interface HeadingNode {
  level: number;
  line: number;
  /** 1-based last line contained by this heading (before the next same-or-higher heading). */
  endLine: number;
  rawTitle: string;
  normalized: string;
  body: string;
  children: HeadingNode[];
}

export interface SectionSpec {
  key: string;
  title: string;
  aliases?: string[];
  multi?: boolean;
  minLevel?: number;
  maxLevel?: number;
  allowParentheticalSuffix?: boolean;
}

export interface SectionMatch {
  node: HeadingNode;
  via: "title" | "alias" | "suffix";
  score: number;
}

export interface SectionMatchResult {
  matches: SectionMatch[];
  chosen?: HeadingNode;
  issues: ValidationIssue[];
}

export interface SectionLike {
  title: string;
  normalized: string;
  body: string;
  level?: number;
  line?: number;
  endLine?: number;
}

interface SectionRules {
  headingMinLevel: number;
  headingMaxLevel: number;
  allowParentheticalSuffix: boolean;
  ambiguousCode: string;
  levelCode: string;
  sections: Record<string, SectionSpec[]>;
}

const RULES = protocolRules<SectionRules>("artifact.sections");

// --------------------------------------------------------------------------- normalization

function fullwidthToAscii(value: string): string {
  return value.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/．/g, ".");
}

/** Normalize a heading title: strip leading numbering/marks but never internal digits. */
export function normalizeHeadingTitle(value: string): string {
  let text = fullwidthToAscii(String(value ?? ""))
    .replace(/^#+\s*/, "")
    .replace(/`/g, "")
    .replace(/[*_]/g, "")
    .trim();
  // Leading numbering may appear in several forms; strip up to three stacked prefixes.
  for (let i = 0; i < 3; i += 1) {
    const before = text;
    text = text
      .replace(/^§\s*\d+(?:\.\d+)*\s*[.、:：]?\s*/, "")
      .replace(/^\d+(?:\.\d+)*\s*(?:[.、:：]\s*|\s+)/, "")
      .replace(/^[（(]\s*(?:\d+|[一二三四五六七八九十]+)\s*[）)]\s*/, "")
      .replace(/^第\s*(?:\d+|[一二三四五六七八九十]+)\s*[章节部分]\s*/, "")
      .replace(/^[一二三四五六七八九十]+\s*[、.．]\s*/, "")
      .trim();
    if (text === before) break;
  }
  return text
    .replace(/[\s:：]/g, "")
    .replace(/[.。]+$/, "")
    .toLowerCase();
}

function legacyNormalizeTitle(value: string): string {
  return value
    .replace(/^#+\s*/, "")
    .replace(/[0-9]+[.、\s]*/g, "")
    .replace(/[\s:：*_`]/g, "")
    .trim();
}

// --------------------------------------------------------------------------- heading tree

interface ParseOptions {
  minLevel?: number;
  maxLevel?: number;
  includeH1?: boolean;
}

function parseRawHeadings(
  markdown: string,
  options: ParseOptions = {},
): { headings: Omit<HeadingNode, "children" | "body" | "endLine">[]; lines: string[] } {
  const lines = String(markdown ?? "").replace(/\r\n/g, "\n").split("\n");
  const minLevel = options.minLevel ?? 2;
  const maxLevel = options.maxLevel ?? 4;
  const headings: Omit<HeadingNode, "children" | "body" | "endLine">[] = [];
  let fence: { char: string; length: number } | undefined;
  let inComment = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (fence) {
      const close = new RegExp(`^\\s{0,3}${fence.char === "`" ? "`" : "~"}{${fence.length},}\\s*$`);
      if (close.test(line)) fence = undefined;
      continue;
    }
    if (inComment) {
      if (line.includes("-->")) inComment = false;
      continue;
    }
    const fenceOpen = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceOpen) {
      fence = { char: fenceOpen[1][0], length: fenceOpen[1].length };
      continue;
    }
    if (/^\s{0,3}<!--/.test(line)) {
      if (!line.includes("-->")) inComment = true;
      continue;
    }
    if (/^\s{0,3}>\s?/.test(line)) continue; // blockquote pseudo heading
    if (/^\s*\|/.test(line)) continue; // table row pseudo heading
    const match = /^( {0,3})(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const level = match[2].length;
    if (level === 1 && !options.includeH1) continue;
    if (level < minLevel || level > maxLevel) continue;
    const rawTitle = match[3].trim();
    headings.push({
      level,
      line: index + 1,
      rawTitle,
      normalized: normalizeHeadingTitle(rawTitle),
    });
  }
  return { headings, lines };
}

function buildNodes(
  markdown: string,
  options: ParseOptions = {},
): {
  nodes: HeadingNode[];
  h1: Array<Omit<HeadingNode, "children" | "body" | "endLine">>;
  lines: string[];
} {
  const lines = String(markdown ?? "").replace(/\r\n/g, "\n").split("\n");
  const { headings } = parseRawHeadings(markdown, { ...options, includeH1: false });
  const { headings: h1Headings } = parseRawHeadings(markdown, {
    minLevel: 1,
    maxLevel: 1,
    includeH1: true,
  });
  const nodes: HeadingNode[] = headings.map((heading) => ({
    ...heading,
    endLine: lines.length,
    body: "",
    children: [],
  }));
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    let end = lines.length;
    for (let j = i + 1; j < nodes.length; j += 1) {
      if (nodes[j].level <= node.level) {
        end = nodes[j].line - 1;
        break;
      }
    }
    node.endLine = end;
    node.body = lines.slice(node.line, end).join("\n");
    // children: nearest following headings with greater level inside the node range
    for (let j = i + 1; j < nodes.length && nodes[j].line <= end; j += 1) {
      if (nodes[j].level > node.level) {
        node.children.push(nodes[j]);
        break;
      }
    }
  }
  return { nodes, h1: h1Headings, lines };
}

export function parseHeadingTree(markdown: string, opts: ParseOptions = {}): HeadingNode[] {
  const { nodes } = buildNodes(markdown, {
    minLevel: opts.minLevel ?? (RULES.headingMinLevel || 2),
    maxLevel: opts.maxLevel ?? (RULES.headingMaxLevel || 4),
  });
  return nodes;
}

// --------------------------------------------------------------------------- legacy parser

function legacyParseSections(markdown: string): SectionLike[] {
  const lines = String(markdown ?? "").replace(/\r\n/g, "\n").split("\n");
  const sections: SectionLike[] = [];
  let current: SectionLike | undefined;
  for (const line of lines) {
    const match = /^##\s+(.+?)\s*$/.exec(line);
    if (match) {
      if (current) sections.push(current);
      current = {
        title: match[1],
        normalized: legacyNormalizeTitle(match[1]),
        body: "",
        level: 2,
      };
      continue;
    }
    if (current) current.body += `${line}\n`;
  }
  if (current) sections.push(current);
  return sections;
}

// --------------------------------------------------------------------------- specs & matching

function mergeSpecAliases(spec: SectionSpec): string[] {
  const out = new Set<string>(spec.aliases ?? []);
  for (const list of Object.values(RULES.sections ?? {})) {
    for (const candidate of list ?? []) {
      const sameCanonical =
        normalizeHeadingTitle(candidate.title) === normalizeHeadingTitle(spec.title) ||
        normalizeHeadingTitle(candidate.key) === normalizeHeadingTitle(spec.key);
      if (sameCanonical) for (const alias of candidate.aliases ?? []) out.add(alias);
    }
  }
  // Also when the call site passes an alias as title (e.g. legacy call sites), adopt canonical's aliases.
  for (const list of Object.values(RULES.sections ?? {})) {
    for (const candidate of list ?? []) {
      const all = [candidate.title, candidate.key, ...(candidate.aliases ?? [])].map(normalizeHeadingTitle);
      if (all.includes(normalizeHeadingTitle(spec.title))) {
        for (const alias of candidate.aliases ?? []) out.add(alias);
      }
    }
  }
  return [...out];
}

export function requiredSectionSpecs(kind: string): SectionSpec[] {
  return RULES.sections?.[kind] ?? [];
}

interface CompiledSpec {
  spec: SectionSpec;
  canonical: string;
  aliases: string[];
  allowSuffix: boolean;
  minLevel: number;
  maxLevel: number;
}

function compileSpec(spec: SectionSpec): CompiledSpec {
  const specNames = [spec.title, spec.key, ...(spec.aliases ?? [])].map(normalizeHeadingTitle);
  // Adopt the protocol's canonical title when the call site names a declared alias/key
  // (e.g. "范围框定" -> "范围框定：候选能力清单", "界面示意" -> "界面示意图与界面元素清单").
  let canonicalTitle = spec.title;
  let multi = spec.multi;
  for (const list of Object.values(RULES.sections ?? {})) {
    for (const candidate of list ?? []) {
      const candidateNames = [
        candidate.title,
        candidate.key,
        ...(candidate.aliases ?? []),
      ].map(normalizeHeadingTitle);
      if (specNames.some((name) => candidateNames.includes(name))) {
        if (normalizeHeadingTitle(candidate.title) === normalizeHeadingTitle(spec.title)) {
          canonicalTitle = candidate.title;
        } else if (!canonicalTitle || normalizeHeadingTitle(canonicalTitle) === normalizeHeadingTitle(spec.key)) {
          canonicalTitle = candidate.title;
        }
        if (candidate.multi) multi = true;
      }
    }
  }
  const aliases = mergeSpecAliases({ ...spec, title: canonicalTitle, key: canonicalTitle }).filter(
    (alias) => normalizeHeadingTitle(alias) !== normalizeHeadingTitle(canonicalTitle),
  );
  return {
    spec: { ...spec, title: canonicalTitle, ...(multi ? { multi: true } : {}) },
    canonical: normalizeHeadingTitle(canonicalTitle),
    aliases: aliases.map(normalizeHeadingTitle).filter(Boolean),
    allowSuffix: spec.allowParentheticalSuffix ?? RULES.allowParentheticalSuffix !== false,
    minLevel: spec.minLevel ?? RULES.headingMinLevel ?? 2,
    maxLevel: spec.maxLevel ?? RULES.headingMaxLevel ?? 4,
  };
}

function suffixMatches(normalized: string, base: string): boolean {
  if (!base || !normalized.startsWith(base)) return false;
  const rest = normalized.slice(base.length);
  if (!rest) return false;
  const opens = rest.startsWith("（") ? "）" : rest.startsWith("(") ? ")" : undefined;
  if (!opens) return false;
  return rest.endsWith(opens);
}

function matchNodeAgainstSpec(
  node: HeadingNode,
  compiled: CompiledSpec,
): { via: "title" | "alias" | "suffix"; score: number } | undefined {
  if (node.level < compiled.minLevel || node.level > compiled.maxLevel) return undefined;
  if (node.normalized === compiled.canonical) return { via: "title", score: 3 };
  if (compiled.aliases.includes(node.normalized)) return { via: "alias", score: 2 };
  if (compiled.allowSuffix) {
    if (suffixMatches(node.normalized, compiled.canonical)) return { via: "suffix", score: 1 };
    for (const alias of compiled.aliases) {
      if (suffixMatches(node.normalized, alias)) return { via: "suffix", score: 1 };
    }
  }
  return undefined;
}

function isNestedIn(inner: HeadingNode, outer: HeadingNode): boolean {
  return inner.line > outer.line && inner.line <= outer.endLine;
}

function sectionIssue(
  code: string,
  rule: string,
  location: string,
  detail: string,
  expected: string,
  received: string,
  fixExample: string,
): ValidationIssue {
  return issue(code as Parameters<typeof issue>[0], { detail }, location, {
    rule,
    protocol: "artifact.sections",
    protocolVersion: "1.0",
    expected,
    received,
    fixExample,
  });
}

/** Match required section specs against one markdown document. */
export function matchSections(
  markdown: string,
  specs: SectionSpec[],
  opts: { mode?: SectionMode } = {},
): Record<string, SectionMatchResult> {
  const mode = opts.mode ?? getSectionMode();
  const out: Record<string, SectionMatchResult> = {};
  if (mode === "legacy") {
    const sections = legacyParseSections(markdown);
    for (const spec of specs) {
      const names = [spec.title, ...(spec.aliases ?? [])].map(legacyNormalizeTitle);
      const matches: SectionMatch[] = [];
      for (const section of sections) {
        if (names.some((name) => section.normalized === name || section.normalized.startsWith(name) || section.normalized.includes(name))) {
          const node: HeadingNode = {
            level: 2,
            line: 0,
            endLine: 0,
            rawTitle: section.title,
            normalized: section.normalized,
            body: section.body,
            children: [],
          };
          matches.push({ node, via: "title", score: 3 });
        }
      }
      const result: SectionMatchResult = { matches, issues: [] };
      if (matches.length > 0) result.chosen = matches[0].node;
      out[spec.key] = result;
    }
    return out;
  }

  const { nodes, h1 } = buildNodes(markdown, {
    minLevel: RULES.headingMinLevel || 2,
    maxLevel: RULES.headingMaxLevel || 4,
  });
  // Titles that are legitimate canonical/alias names of *other* protocol sections (e.g.
  // 非功能需求 is an alias of 非功能指标) are never reported as near-miss of 功能需求.
  const knownSectionTitles = new Set<string>();
  for (const list of Object.values(RULES.sections ?? {})) {
    for (const candidate of list ?? []) {
      for (const name of [candidate.title, candidate.key, ...(candidate.aliases ?? [])]) {
        if (name) knownSectionTitles.add(normalizeHeadingTitle(name));
      }
    }
  }
  const compiledSpecs = specs.map((spec) => compileSpec(spec));
  for (let specIndex = 0; specIndex < specs.length; specIndex += 1) {
    const spec = specs[specIndex];
    const compiled = compiledSpecs[specIndex];
    const otherCompiled = compiledSpecs.filter((_, index) => index !== specIndex);
    const ownedByOtherSpec = (node: HeadingNode): boolean =>
      otherCompiled.some((other) => matchNodeAgainstSpec(node, other) !== undefined);
    const issues: ValidationIssue[] = [];
    const rawMatches: SectionMatch[] = [];
    for (const node of nodes) {
      const match = matchNodeAgainstSpec(node, compiled);
      if (match) rawMatches.push({ node, ...match });
    }
    // Nested same-name matches are not counted as a second match.
    const top = rawMatches.filter(
      (entry) => !rawMatches.some((other) => other !== entry && isNestedIn(entry.node, other.node)),
    );
    // Near-miss diagnostic: headings that contain the canonical title as a strict substring/prefix
    // but are not exact/alias/suffix matches (e.g. 非功能需求 vs 功能需求).
    // Only the canonical title is used for near-miss hints; alias prefixes are legitimate subsection
    // names (e.g. "NFR/DFX 设计响应" under "DFX 设计") and must not be flagged.
    const nearMissNames = [compiled.canonical].filter(Boolean);
    for (const node of nodes) {
      if (matchNodeAgainstSpec(node, compiled)) continue;
      // A heading that is a legitimate title/alias of another *required* section in this document
      // (e.g. 非功能需求 when 非功能指标 is also required) is not a near-miss.
      if (knownSectionTitles.has(node.normalized) && ownedByOtherSpec(node)) continue;
      for (const base of nearMissNames) {
        if (
          node.normalized === base ||
          !(
            (base && node.normalized.startsWith(base)) ||
            (base && node.normalized.endsWith(base))
          )
        ) {
          continue;
        }
        {
          if (node.normalized === base) continue;
          issues.push(
            sectionIssue(
              RULES.levelCode || "ERR-PROTO-011",
              "sections.near-miss",
              `L${node.line}`,
              `标题「${node.rawTitle}」疑似想写「${spec.title}」，但不按子串匹配；请改用规范标题 ## ${spec.title}。`,
              `## ${spec.title}`,
              node.rawTitle,
              `## ${spec.title}`,
            ),
          );
          break;
        }
      }
    }
    // H1 diagnostic.
    for (const node of h1) {
      const matchesTitle =
        node.normalized === compiled.canonical || compiled.aliases.includes(node.normalized);
      if (matchesTitle) {
        issues.push(
          sectionIssue(
            RULES.levelCode || "ERR-PROTO-011",
            "sections.level",
            `L${node.line}`,
            `必需章节「${spec.title}」写成了 H1（#）；必需章节须使用 ##～####。`,
            `## ${spec.title}`,
            `# ${node.rawTitle}`,
            `## ${spec.title}`,
          ),
        );
      }
    }
    const result: SectionMatchResult = { matches: top, issues };
    if (spec.multi) {
      result.chosen = top[0]?.node;
    } else if (top.length > 1) {
      issues.push(
        sectionIssue(
          RULES.ambiguousCode || "ERR-PROTO-010",
          "sections.ambiguous",
          top.map((entry) => `L${entry.node.line}`).join(","),
          `必需章节「${spec.title}」出现多个顶层匹配（${top.map((entry) => `L${entry.node.line} ${entry.node.rawTitle}`).join("；")}）；请合并为一个 ## ${spec.title} 章节（多张表放在同一章节内）。`,
          `唯一 ## ${spec.title} 章节`,
          top.map((entry) => `L${entry.node.line} ${entry.node.rawTitle}`).join("；"),
          `## ${spec.title}\n\n（把多处内容合并到本节的多个表格/小节中）`,
        ),
      );
    } else {
      result.chosen = top[0]?.node;
    }
    out[spec.key] = result;
  }
  return out;
}

// --------------------------------------------------------------------------- mode-aware helpers

function matchesAnyName(node: HeadingNode, compiled: CompiledSpec[]): boolean {
  return compiled.some((spec) => matchNodeAgainstSpec(node, spec) !== undefined);
}

/**
 * All sections matching any of `names` in the active mode (top-level matches only: a nested
 * same-name section is not counted twice). Used by UI/design-registry extraction.
 */
export function sectionNodesMatching(
  markdown: string,
  names: string[],
  opts: { mode?: SectionMode } = {},
): SectionLike[] {
  const mode = opts.mode ?? getSectionMode();
  if (mode === "legacy") {
    const wanted = names.map(legacyNormalizeTitle);
    return legacyParseSections(markdown).filter((section) =>
      wanted.some(
        (name) =>
          section.normalized === name ||
          section.normalized.startsWith(name) ||
          section.normalized.includes(name),
      ),
    );
  }
  const compiled = names.map((name) => compileSpec({ key: name, title: name, multi: true }));
  const { nodes } = buildNodes(markdown, {
    minLevel: RULES.headingMinLevel || 2,
    maxLevel: RULES.headingMaxLevel || 4,
  });
  const matched = nodes.filter((node) => matchesAnyName(node, compiled));
  const top = matched.filter(
    (node) => !matched.some((other) => other !== node && isNestedIn(node, other)),
  );
  return top.map((node) => ({
    title: node.rawTitle,
    normalized: node.normalized,
    body: node.body,
    level: node.level,
    line: node.line,
    endLine: node.endLine,
  }));
}

/** Single section lookup in the active mode (legacy first-match vs enforced exact/no-substring). */
export function findSectionMode(
  markdown: string,
  names: string[],
  opts: { mode?: SectionMode } = {},
): SectionLike | undefined {
  const mode = opts.mode ?? getSectionMode();
  if (mode === "legacy") {
    const sections = legacyParseSections(markdown);
    const wanted = names.map(legacyNormalizeTitle);
    return sections.find((section) =>
      wanted.some(
        (name) =>
          section.normalized === name ||
          section.normalized.startsWith(name) ||
          section.normalized.includes(name),
      ),
    );
  }
  return sectionNodesMatching(markdown, names, { mode })[0];
}

/** Flattened sections in the active mode (all H2–H4 for enforced; old H2 list for legacy). */
export function parseSectionsMode(markdown: string, opts: { mode?: SectionMode } = {}): SectionLike[] {
  const mode = opts.mode ?? getSectionMode();
  if (mode === "legacy") return legacyParseSections(markdown);
  const { nodes } = buildNodes(markdown, {
    minLevel: RULES.headingMinLevel || 2,
    maxLevel: RULES.headingMaxLevel || 4,
  });
  return nodes.map((node) => ({
    title: node.rawTitle,
    normalized: node.normalized,
    body: node.body,
    level: node.level,
    line: node.line,
    endLine: node.endLine,
  }));
}

/** Mode for a requirement state: new requirements enforced, legacy requirements legacy. */
export function sectionModeForState(
  state: Pick<RequirementState, "workflowVersion"> | undefined,
): SectionMode {
  return isWorkflowV2(state) ? "enforced" : "legacy";
}
