/**
 * AGENTS.md managed/user-region helpers (TODO 72 / J11).
 *
 * The plugin owns everything outside `<!-- user-notes:start -->…<!-- user-notes:end -->` (plus the
 * generated marker line). The user region is preserved across re-submissions and ignored by the
 * consistency gate, so manual notes never turn into a false mismatch.
 */
import { AGENTS_MARKER, AGENTS_USER_START, AGENTS_USER_END } from "./constants.js";

function pattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function stripAgentsUserRegion(text: string): string {
  const start = pattern(AGENTS_USER_START);
  const end = pattern(AGENTS_USER_END);
  return String(text ?? "")
    .replace(/\r\n/g, "\n")
    .replace(new RegExp(`${start}[\\s\\S]*?${end}`, "g"), "")
    .split("\n")
    .filter((line) => line.trim() !== AGENTS_MARKER)
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n+$/, "");
}

export function extractUserRegions(text: string): Array<{ content: string; raw: string }> {
  const start = pattern(AGENTS_USER_START);
  const end = pattern(AGENTS_USER_END);
  const regex = new RegExp(`${start}([\\s\\S]*?)${end}`, "g");
  const out: Array<{ content: string; raw: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(String(text ?? ""))) !== null) {
    out.push({ content: match[1] ?? "", raw: match[0] });
  }
  return out;
}

export function userRegionHasContent(regions: Array<{ content: string }>): boolean {
  return regions.some((region) => region.content.replace(/<!--[\s\S]*?-->/g, "").trim().length > 0);
}

export function replaceFirstUserRegion(text: string, replacement: string): string {
  const start = pattern(AGENTS_USER_START);
  const end = pattern(AGENTS_USER_END);
  return text.replace(new RegExp(`${start}[\\s\\S]*?${end}`), replacement);
}
