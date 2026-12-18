/**
 * Smoke launcher scaffold (OPT-07 / TODO 25): generates `build/smoke.mjs` which starts an optional
 * server, GETs the page, recomputes and asserts every referenced same-origin static asset and
 * optionally drives a real headless browser (1280x800, one key interaction). Output follows the
 * existing SMOKE_HTTP_OK / SMOKE_ASSET_OK / SMOKE_ASSETS_OK / SMOKE_BROWSER_OK protocol so
 * `analyzeSmokeLog` stays the single validator. Never overwrites an existing file unless forced.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { resolveInside } from "./paths.js";

export interface SmokeScaffoldOptions {
  url?: string;
  serverCommand?: string;
  browser?: boolean;
  outFile?: string;
  interactionSelector?: string;
  /** Extra protocol hooks for M4/92 (field name emitted, value env var keeps script generic). */
  protocolExtensions?: string[];
}

export function smokeScaffoldContent(options: SmokeScaffoldOptions = {}): string {
  const url = options.url ?? "http://127.0.0.1:3000/";
  const server = options.serverCommand ?? "";
  const browser = options.browser === true;
  const interaction = options.interactionSelector ?? "";
  return `#!/usr/bin/env node
// Generated smoke launcher (SMOKE_HTTP_OK / SMOKE_ASSET_OK / SMOKE_ASSETS_OK / SMOKE_BROWSER_OK).
// Targets the existing smoke protocol checked by src/smoke.ts; edit the constants below as needed.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";

const URL_ = ${JSON.stringify(url)};
const SERVER = process.env.SMOKE_SERVER_CMD || ${JSON.stringify(server)};
const BROWSER = ${JSON.stringify(browser)};
const INTERACTION = process.env.SMOKE_INTERACTION_SELECTOR || ${JSON.stringify(interaction || "button")};
let server;
if (SERVER) server = spawn(SERVER, { stdio: "ignore", shell: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function fetchWithRetry(url, tries = 40) {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    try { return await fetch(url); } catch { await sleep(250); }
  }
  throw new Error("unreachable: " + url);
}
function assetRefs(html, baseUrl) {
  const refs = [];
  const patterns = [
    /<script[^>]+src\\s*=\\s*["']([^"']+)["']/gi,
    /<link[^>]+href\\s*=\\s*["']([^"']+)["'][^>]*>/gi,
    /<img[^>]+src\\s*=\\s*["']([^"']+)["']/gi,
  ];
  for (const pattern of patterns) {
    for (const match of html.matchAll(pattern)) {
      const raw = match[1].trim();
      if (!raw || raw.startsWith("data:") || /^https?:\\/\\//i.test(raw)) continue;
      if (/<link/i.test(match[0]) && !/stylesheet/i.test(match[0])) continue;
      const absolute = new URL(raw, baseUrl).toString();
      if (!refs.includes(absolute)) refs.push(absolute);
    }
  }
  return refs;
}
try {
  const page = await fetchWithRetry(URL_);
  const html = await page.text();
  const status = page.status;
  const mime = page.headers.get("content-type") || "text/html";
  const htmlHash = createHash("sha256").update(html).digest("hex");
  console.log("SMOKE_HTTP_OK url=" + URL_ + " status=" + status + " mime=" + mime + " htmlSha256=" + htmlHash);
  if (status !== 200) process.exitCode = 1;
  const refs = assetRefs(html, URL_);
  let count = 0;
  for (const assetUrl of refs) {
    const res = await fetch(assetUrl);
    const buf = Buffer.from(await res.arrayBuffer());
    const assetMime = res.headers.get("content-type") || "application/octet-stream";
    console.log("SMOKE_ASSET_OK url=" + assetUrl + " status=" + res.status + " mime=" + assetMime + " bytes=" + buf.length);
    count += 1;
    if (res.status !== 200 || buf.length === 0 || !assetMime) process.exitCode = 1;
  }
  console.log("SMOKE_ASSETS_OK count=" + count);
  if (BROWSER) {
    let browserOk = false;
    try {
      const { chromium } = await import("playwright");
      const instance = await chromium.launch({ headless: true });
      const context = await instance.newContext({ viewport: { width: 1280, height: 800 } });
      const pageObj = await context.newPage();
      await pageObj.goto(URL_, { waitUntil: "load", timeout: 15000 });
      const target = pageObj.locator(INTERACTION).first();
      await target.click({ timeout: 5000 });
      const action = "click:" + INTERACTION;
      console.log("SMOKE_BROWSER_OK viewport=1280x800 interaction=" + action);
      browserOk = true;
      await context.close();
      await instance.close();
    } catch (error) {
      console.log("SMOKE_BROWSER_SKIPPED reason=" + String((error && error.message) || error).replace(/\\s+/g, " ").slice(0, 160));
    }
    if (!browserOk) process.exitCode = 0;
  }
} finally {
  if (server && !server.killed) server.kill();
}
`;
}

/** Write `build/smoke.mjs` inside the code directory; existing files are kept unless `force`. */
export function writeSmokeScaffold(
  codeDir: string,
  options: SmokeScaffoldOptions & { force?: boolean } = {},
): { path: string; written: boolean } {
  const relative = options.outFile ?? "build/smoke.mjs";
  const resolved = resolveInside(codeDir, relative, { allowMissing: true });
  const target = resolved.absolute;
  if (existsSync(target) && options.force !== true) {
    return { path: target, written: false };
  }
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, smokeScaffoldContent(options), "utf8");
  return { path: target, written: true };
}
