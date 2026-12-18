import { AGENTS_MARKER, AGENTS_USER_START, AGENTS_USER_END } from "./constants.js";
function pattern(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
export function stripAgentsUserRegion(text) {
    const start = pattern(AGENTS_USER_START);
    const end = pattern(AGENTS_USER_END);
    return String(text ?? "").replace(/\r\n/g, "\n").replace(new RegExp(`${start}[\\s\\S]*?${end}`, "g"), "").split("\n").filter((line)=>line.trim() !== AGENTS_MARKER).map((line)=>line.replace(/[ \t]+$/, "")).join("\n").replace(/\n+$/, "");
}
export function extractUserRegions(text) {
    const start = pattern(AGENTS_USER_START);
    const end = pattern(AGENTS_USER_END);
    const regex = new RegExp(`${start}([\\s\\S]*?)${end}`, "g");
    const out = [];
    let match;
    while((match = regex.exec(String(text ?? ""))) !== null){
        out.push({
            content: match[1] ?? "",
            raw: match[0]
        });
    }
    return out;
}
export function userRegionHasContent(regions) {
    return regions.some((region)=>region.content.replace(/<!--[\s\S]*?-->/g, "").trim().length > 0);
}
export function replaceFirstUserRegion(text, replacement) {
    const start = pattern(AGENTS_USER_START);
    const end = pattern(AGENTS_USER_END);
    return text.replace(new RegExp(`${start}[\\s\\S]*?${end}`), replacement);
}
