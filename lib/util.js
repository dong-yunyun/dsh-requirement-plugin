import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
export function executionMode(state) {
    return state.mode === "simple" ? "simple" : "standard";
}
export function nowIso() {
    return new Date().toISOString();
}
export function todayStamp() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}${m}${day}`;
}
export function monthStamp() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
export function sha256(value) {
    return createHash("sha256").update(value).digest("hex");
}
export function shortId(length = 6) {
    return randomBytes(Math.ceil(length / 2)).toString("hex").slice(0, length);
}
export function ensureDir(dir) {
    mkdirSync(dir, {
        recursive: true
    });
}
export function readText(file) {
    return readFileSync(file, "utf8");
}
export function readJson(file, fallback) {
    try {
        return JSON.parse(readFileSync(file, "utf8"));
    } catch  {
        return fallback;
    }
}
export function atomicWrite(file, content) {
    ensureDir(path.dirname(file));
    const tmp = `${file}.tmp-${process.pid}-${shortId()}`;
    writeFileSync(tmp, content, "utf8");
    renameSync(tmp, file);
}
export function atomicWriteJson(file, value) {
    atomicWrite(file, `${JSON.stringify(value, null, 2)}\n`);
}
export function removeFileIfExists(file) {
    if (existsSync(file)) rmSync(file, {
        force: true
    });
}
export function listDirectories(dir) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, {
        withFileTypes: true
    }).filter((entry)=>entry.isDirectory()).map((entry)=>entry.name);
}
export function isPathInside(parent, child) {
    const rel = path.relative(parent, child);
    return rel === "" || !rel.startsWith("..") && !path.isAbsolute(rel);
}
export function assertRequirementId(id) {
    if (!/^REQ-[0-9]{8}-[0-9]{3}$/.test(id)) {
        throw new Error(`非法需求 ID：${id}。期望格式 REQ-YYYYMMDD-NNN。`);
    }
    return id;
}
export function normalizeTitle(value) {
    return value.replace(/^#+\s*/, "").replace(/[0-9]+[.、\s]*/g, "").replace(/[\s:：*_`]/g, "").trim();
}
export function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
export function parseSections(markdown) {
    const lines = markdown.replace(/\r\n/g, "\n").split("\n");
    const sections = [];
    let current;
    for (const line of lines){
        const match = /^##\s+(.+?)\s*$/.exec(line);
        if (match) {
            if (current) sections.push(current);
            current = {
                title: match[1],
                normalized: normalizeTitle(match[1]),
                body: ""
            };
            continue;
        }
        if (current) current.body += `${line}\n`;
    }
    if (current) sections.push(current);
    return sections;
}
export function findSection(markdown, names) {
    const sections = parseSections(markdown);
    const normalizedNames = names.map(normalizeTitle);
    return sections.find((section)=>normalizedNames.some((name)=>section.normalized === name || section.normalized.startsWith(name) || section.normalized.includes(name)));
}
export function parseFirstTable(sectionBody) {
    const lines = sectionBody.replace(/\r\n/g, "\n").split("\n");
    const start = lines.findIndex((line)=>line.trim().startsWith("|"));
    if (start < 0) return undefined;
    const tableLines = [];
    for(let i = start; i < lines.length; i += 1){
        const line = lines[i].trim();
        if (!line.startsWith("|")) break;
        tableLines.push(line);
    }
    if (tableLines.length < 2) return undefined;
    const split = (line)=>line.replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell)=>cell.trim());
    const headers = split(tableLines[0]);
    const rows = tableLines.slice(2).filter((line)=>!/^\|?\s*:?-{2,}/.test(line)).map((line)=>{
        const cells = split(line);
        const row = {};
        headers.forEach((header, index)=>{
            row[header] = cells[index] ?? "";
        });
        return row;
    });
    return {
        headers,
        rows,
        raw: tableLines
    };
}
export function tableRows(markdown, sectionNames) {
    const section = findSection(markdown, sectionNames);
    if (!section) return [];
    const table = parseFirstTable(section.body);
    return table?.rows ?? [];
}
export function parseAllTables(body) {
    const lines = body.replace(/\r\n/g, "\n").split("\n");
    const tables = [];
    for(let index = 0; index < lines.length; index += 1){
        if (!lines[index].trim().startsWith("|")) continue;
        const start = index;
        while(index < lines.length && lines[index].trim().startsWith("|"))index += 1;
        const table = parseFirstTable(lines.slice(start, index).join("\n"));
        if (table) tables.push(table);
    }
    return tables;
}
export function tableCell(row, name) {
    const key = Object.keys(row).find((header)=>normalizeTitle(header).includes(normalizeTitle(name)));
    return key ? row[key] : "";
}
export function extractIds(text, prefix) {
    const regex = new RegExp(`\\b${escapeRegExp(prefix)}-(\\d{3,})\\b`, "g");
    const ids = new Set();
    for (const match of text.matchAll(regex)){
        ids.add(`${prefix}-${match[1]}`);
    }
    return [
        ...ids
    ].sort();
}
export function collectText(value) {
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return value.map(collectText).join("\n");
    if (value && typeof value === "object") {
        return Object.values(value).map(collectText).join("\n");
    }
    return "";
}
export function normalizePattern(value) {
    return value.toLowerCase().replace(/[`*_#>]/g, "").replace(/\b(?:req|fp|tp|mod|wb|dtc|tc|bug|f|cr|q)-\d{3,}\b/g, "").replace(/[，。；、,.!?！？:：;；()[\]{}"'“”‘’]/g, " ").replace(/\s+/g, " ").trim();
}
export function maxSeverity(a, b) {
    const rank = {
        minor: 0,
        major: 1,
        blocker: 2
    };
    return rank[a] >= rank[b] ? a : b;
}
export function unique(values) {
    return [
        ...new Set(values)
    ];
}
export function truncate(value, max = 4000) {
    if (value.length <= max) return value;
    return `${value.slice(0, max)}\n...[truncated ${value.length - max} chars]`;
}
export function pluginRoot() {
    return path.resolve(import.meta.dirname, "..");
}
export function safeFilePart(value) {
    return value.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
}
