import { issue } from "./issues.js";
import { protocolRules } from "./protocol-registry.js";
import { getSectionMode, withSectionMode } from "./section-modes.js";
export { getSectionMode, withSectionMode };
import { isWorkflowV2 } from "./workflow-version.js";
const RULES = protocolRules("artifact.sections");
function fullwidthToAscii(value) {
    return value.replace(/[０-９]/g, (ch)=>String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/．/g, ".");
}
export function normalizeHeadingTitle(value) {
    let text = fullwidthToAscii(String(value ?? "")).replace(/^#+\s*/, "").replace(/`/g, "").replace(/[*_]/g, "").trim();
    for(let i = 0; i < 3; i += 1){
        const before = text;
        text = text.replace(/^§\s*\d+(?:\.\d+)*\s*[.、:：]?\s*/, "").replace(/^\d+(?:\.\d+)*\s*(?:[.、:：]\s*|\s+)/, "").replace(/^[（(]\s*(?:\d+|[一二三四五六七八九十]+)\s*[）)]\s*/, "").replace(/^第\s*(?:\d+|[一二三四五六七八九十]+)\s*[章节部分]\s*/, "").replace(/^[一二三四五六七八九十]+\s*[、.．]\s*/, "").trim();
        if (text === before) break;
    }
    return text.replace(/[\s:：]/g, "").replace(/[.。]+$/, "").toLowerCase();
}
function legacyNormalizeTitle(value) {
    return value.replace(/^#+\s*/, "").replace(/[0-9]+[.、\s]*/g, "").replace(/[\s:：*_`]/g, "").trim();
}
function parseRawHeadings(markdown, options = {}) {
    const lines = String(markdown ?? "").replace(/\r\n/g, "\n").split("\n");
    const minLevel = options.minLevel ?? 2;
    const maxLevel = options.maxLevel ?? 4;
    const headings = [];
    let fence;
    let inComment = false;
    for(let index = 0; index < lines.length; index += 1){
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
            fence = {
                char: fenceOpen[1][0],
                length: fenceOpen[1].length
            };
            continue;
        }
        if (/^\s{0,3}<!--/.test(line)) {
            if (!line.includes("-->")) inComment = true;
            continue;
        }
        if (/^\s{0,3}>\s?/.test(line)) continue;
        if (/^\s*\|/.test(line)) continue;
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
            normalized: normalizeHeadingTitle(rawTitle)
        });
    }
    return {
        headings,
        lines
    };
}
function buildNodes(markdown, options = {}) {
    const lines = String(markdown ?? "").replace(/\r\n/g, "\n").split("\n");
    const { headings } = parseRawHeadings(markdown, {
        ...options,
        includeH1: false
    });
    const { headings: h1Headings } = parseRawHeadings(markdown, {
        minLevel: 1,
        maxLevel: 1,
        includeH1: true
    });
    const nodes = headings.map((heading)=>({
            ...heading,
            endLine: lines.length,
            body: "",
            children: []
        }));
    for(let i = 0; i < nodes.length; i += 1){
        const node = nodes[i];
        let end = lines.length;
        for(let j = i + 1; j < nodes.length; j += 1){
            if (nodes[j].level <= node.level) {
                end = nodes[j].line - 1;
                break;
            }
        }
        node.endLine = end;
        node.body = lines.slice(node.line, end).join("\n");
        for(let j = i + 1; j < nodes.length && nodes[j].line <= end; j += 1){
            if (nodes[j].level > node.level) {
                node.children.push(nodes[j]);
                break;
            }
        }
    }
    return {
        nodes,
        h1: h1Headings,
        lines
    };
}
export function parseHeadingTree(markdown, opts = {}) {
    const { nodes } = buildNodes(markdown, {
        minLevel: opts.minLevel ?? (RULES.headingMinLevel || 2),
        maxLevel: opts.maxLevel ?? (RULES.headingMaxLevel || 4)
    });
    return nodes;
}
function legacyParseSections(markdown) {
    const lines = String(markdown ?? "").replace(/\r\n/g, "\n").split("\n");
    const sections = [];
    let current;
    for (const line of lines){
        const match = /^##\s+(.+?)\s*$/.exec(line);
        if (match) {
            if (current) sections.push(current);
            current = {
                title: match[1],
                normalized: legacyNormalizeTitle(match[1]),
                body: "",
                level: 2
            };
            continue;
        }
        if (current) current.body += `${line}\n`;
    }
    if (current) sections.push(current);
    return sections;
}
function mergeSpecAliases(spec) {
    const out = new Set(spec.aliases ?? []);
    for (const list of Object.values(RULES.sections ?? {})){
        for (const candidate of list ?? []){
            const sameCanonical = normalizeHeadingTitle(candidate.title) === normalizeHeadingTitle(spec.title) || normalizeHeadingTitle(candidate.key) === normalizeHeadingTitle(spec.key);
            if (sameCanonical) for (const alias of candidate.aliases ?? [])out.add(alias);
        }
    }
    for (const list of Object.values(RULES.sections ?? {})){
        for (const candidate of list ?? []){
            const all = [
                candidate.title,
                candidate.key,
                ...candidate.aliases ?? []
            ].map(normalizeHeadingTitle);
            if (all.includes(normalizeHeadingTitle(spec.title))) {
                for (const alias of candidate.aliases ?? [])out.add(alias);
            }
        }
    }
    return [
        ...out
    ];
}
export function requiredSectionSpecs(kind) {
    return RULES.sections?.[kind] ?? [];
}
function compileSpec(spec) {
    const specNames = [
        spec.title,
        spec.key,
        ...spec.aliases ?? []
    ].map(normalizeHeadingTitle);
    let canonicalTitle = spec.title;
    let multi = spec.multi;
    for (const list of Object.values(RULES.sections ?? {})){
        for (const candidate of list ?? []){
            const candidateNames = [
                candidate.title,
                candidate.key,
                ...candidate.aliases ?? []
            ].map(normalizeHeadingTitle);
            if (specNames.some((name)=>candidateNames.includes(name))) {
                if (normalizeHeadingTitle(candidate.title) === normalizeHeadingTitle(spec.title)) {
                    canonicalTitle = candidate.title;
                } else if (!canonicalTitle || normalizeHeadingTitle(canonicalTitle) === normalizeHeadingTitle(spec.key)) {
                    canonicalTitle = candidate.title;
                }
                if (candidate.multi) multi = true;
            }
        }
    }
    const aliases = mergeSpecAliases({
        ...spec,
        title: canonicalTitle,
        key: canonicalTitle
    }).filter((alias)=>normalizeHeadingTitle(alias) !== normalizeHeadingTitle(canonicalTitle));
    return {
        spec: {
            ...spec,
            title: canonicalTitle,
            ...multi ? {
                multi: true
            } : {}
        },
        canonical: normalizeHeadingTitle(canonicalTitle),
        aliases: aliases.map(normalizeHeadingTitle).filter(Boolean),
        allowSuffix: spec.allowParentheticalSuffix ?? RULES.allowParentheticalSuffix !== false,
        minLevel: spec.minLevel ?? RULES.headingMinLevel ?? 2,
        maxLevel: spec.maxLevel ?? RULES.headingMaxLevel ?? 4
    };
}
function suffixMatches(normalized, base) {
    if (!base || !normalized.startsWith(base)) return false;
    const rest = normalized.slice(base.length);
    if (!rest) return false;
    const opens = rest.startsWith("（") ? "）" : rest.startsWith("(") ? ")" : undefined;
    if (!opens) return false;
    return rest.endsWith(opens);
}
function matchNodeAgainstSpec(node, compiled) {
    if (node.level < compiled.minLevel || node.level > compiled.maxLevel) return undefined;
    if (node.normalized === compiled.canonical) return {
        via: "title",
        score: 3
    };
    if (compiled.aliases.includes(node.normalized)) return {
        via: "alias",
        score: 2
    };
    if (compiled.allowSuffix) {
        if (suffixMatches(node.normalized, compiled.canonical)) return {
            via: "suffix",
            score: 1
        };
        for (const alias of compiled.aliases){
            if (suffixMatches(node.normalized, alias)) return {
                via: "suffix",
                score: 1
            };
        }
    }
    return undefined;
}
function isNestedIn(inner, outer) {
    return inner.line > outer.line && inner.line <= outer.endLine;
}
function sectionIssue(code, rule, location, detail, expected, received, fixExample) {
    return issue(code, {
        detail
    }, location, {
        rule,
        protocol: "artifact.sections",
        protocolVersion: "1.0",
        expected,
        received,
        fixExample
    });
}
export function matchSections(markdown, specs, opts = {}) {
    const mode = opts.mode ?? getSectionMode();
    const out = {};
    if (mode === "legacy") {
        const sections = legacyParseSections(markdown);
        for (const spec of specs){
            const names = [
                spec.title,
                ...spec.aliases ?? []
            ].map(legacyNormalizeTitle);
            const matches = [];
            for (const section of sections){
                if (names.some((name)=>section.normalized === name || section.normalized.startsWith(name) || section.normalized.includes(name))) {
                    const node = {
                        level: 2,
                        line: 0,
                        endLine: 0,
                        rawTitle: section.title,
                        normalized: section.normalized,
                        body: section.body,
                        children: []
                    };
                    matches.push({
                        node,
                        via: "title",
                        score: 3
                    });
                }
            }
            const result = {
                matches,
                issues: []
            };
            if (matches.length > 0) result.chosen = matches[0].node;
            out[spec.key] = result;
        }
        return out;
    }
    const { nodes, h1 } = buildNodes(markdown, {
        minLevel: RULES.headingMinLevel || 2,
        maxLevel: RULES.headingMaxLevel || 4
    });
    const knownSectionTitles = new Set();
    for (const list of Object.values(RULES.sections ?? {})){
        for (const candidate of list ?? []){
            for (const name of [
                candidate.title,
                candidate.key,
                ...candidate.aliases ?? []
            ]){
                if (name) knownSectionTitles.add(normalizeHeadingTitle(name));
            }
        }
    }
    const compiledSpecs = specs.map((spec)=>compileSpec(spec));
    for(let specIndex = 0; specIndex < specs.length; specIndex += 1){
        const spec = specs[specIndex];
        const compiled = compiledSpecs[specIndex];
        const otherCompiled = compiledSpecs.filter((_, index)=>index !== specIndex);
        const ownedByOtherSpec = (node)=>otherCompiled.some((other)=>matchNodeAgainstSpec(node, other) !== undefined);
        const issues = [];
        const rawMatches = [];
        for (const node of nodes){
            const match = matchNodeAgainstSpec(node, compiled);
            if (match) rawMatches.push({
                node,
                ...match
            });
        }
        const top = rawMatches.filter((entry)=>!rawMatches.some((other)=>other !== entry && isNestedIn(entry.node, other.node)));
        const nearMissNames = [
            compiled.canonical
        ].filter(Boolean);
        for (const node of nodes){
            if (matchNodeAgainstSpec(node, compiled)) continue;
            if (knownSectionTitles.has(node.normalized) && ownedByOtherSpec(node)) continue;
            for (const base of nearMissNames){
                if (node.normalized === base || !(base && node.normalized.startsWith(base) || base && node.normalized.endsWith(base))) {
                    continue;
                }
                {
                    if (node.normalized === base) continue;
                    issues.push(sectionIssue(RULES.levelCode || "ERR-PROTO-011", "sections.near-miss", `L${node.line}`, `标题「${node.rawTitle}」疑似想写「${spec.title}」，但不按子串匹配；请改用规范标题 ## ${spec.title}。`, `## ${spec.title}`, node.rawTitle, `## ${spec.title}`));
                    break;
                }
            }
        }
        for (const node of h1){
            const matchesTitle = node.normalized === compiled.canonical || compiled.aliases.includes(node.normalized);
            if (matchesTitle) {
                issues.push(sectionIssue(RULES.levelCode || "ERR-PROTO-011", "sections.level", `L${node.line}`, `必需章节「${spec.title}」写成了 H1（#）；必需章节须使用 ##～####。`, `## ${spec.title}`, `# ${node.rawTitle}`, `## ${spec.title}`));
            }
        }
        const result = {
            matches: top,
            issues
        };
        if (spec.multi) {
            result.chosen = top[0]?.node;
        } else if (top.length > 1) {
            issues.push(sectionIssue(RULES.ambiguousCode || "ERR-PROTO-010", "sections.ambiguous", top.map((entry)=>`L${entry.node.line}`).join(","), `必需章节「${spec.title}」出现多个顶层匹配（${top.map((entry)=>`L${entry.node.line} ${entry.node.rawTitle}`).join("；")}）；请合并为一个 ## ${spec.title} 章节（多张表放在同一章节内）。`, `唯一 ## ${spec.title} 章节`, top.map((entry)=>`L${entry.node.line} ${entry.node.rawTitle}`).join("；"), `## ${spec.title}\n\n（把多处内容合并到本节的多个表格/小节中）`));
        } else {
            result.chosen = top[0]?.node;
        }
        out[spec.key] = result;
    }
    return out;
}
function matchesAnyName(node, compiled) {
    return compiled.some((spec)=>matchNodeAgainstSpec(node, spec) !== undefined);
}
export function sectionNodesMatching(markdown, names, opts = {}) {
    const mode = opts.mode ?? getSectionMode();
    if (mode === "legacy") {
        const wanted = names.map(legacyNormalizeTitle);
        return legacyParseSections(markdown).filter((section)=>wanted.some((name)=>section.normalized === name || section.normalized.startsWith(name) || section.normalized.includes(name)));
    }
    const compiled = names.map((name)=>compileSpec({
            key: name,
            title: name,
            multi: true
        }));
    const { nodes } = buildNodes(markdown, {
        minLevel: RULES.headingMinLevel || 2,
        maxLevel: RULES.headingMaxLevel || 4
    });
    const matched = nodes.filter((node)=>matchesAnyName(node, compiled));
    const top = matched.filter((node)=>!matched.some((other)=>other !== node && isNestedIn(node, other)));
    return top.map((node)=>({
            title: node.rawTitle,
            normalized: node.normalized,
            body: node.body,
            level: node.level,
            line: node.line,
            endLine: node.endLine
        }));
}
export function findSectionMode(markdown, names, opts = {}) {
    const mode = opts.mode ?? getSectionMode();
    if (mode === "legacy") {
        const sections = legacyParseSections(markdown);
        const wanted = names.map(legacyNormalizeTitle);
        return sections.find((section)=>wanted.some((name)=>section.normalized === name || section.normalized.startsWith(name) || section.normalized.includes(name)));
    }
    return sectionNodesMatching(markdown, names, {
        mode
    })[0];
}
export function parseSectionsMode(markdown, opts = {}) {
    const mode = opts.mode ?? getSectionMode();
    if (mode === "legacy") return legacyParseSections(markdown);
    const { nodes } = buildNodes(markdown, {
        minLevel: RULES.headingMinLevel || 2,
        maxLevel: RULES.headingMaxLevel || 4
    });
    return nodes.map((node)=>({
            title: node.rawTitle,
            normalized: node.normalized,
            body: node.body,
            level: node.level,
            line: node.line,
            endLine: node.endLine
        }));
}
export function sectionModeForState(state) {
    return isWorkflowV2(state) ? "enforced" : "legacy";
}
