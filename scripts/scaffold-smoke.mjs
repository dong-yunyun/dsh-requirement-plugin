#!/usr/bin/env node
// Generate the reusable smoke launcher `build/smoke.mjs` inside a code directory (OPT-07 / TODO 25).
// Usage: node scripts/scaffold-smoke.mjs --code-dir <dir> --url <url> [--server "<cmd>"] [--browser] [--force]
// Existing files are never overwritten unless --force is given.
import path from "node:path";
import { writeSmokeScaffold } from "../lib/smoke-scaffold.js";

const args = process.argv.slice(2);
const valueOf = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};
const codeDir = valueOf("--code-dir") ?? process.cwd();
const url = valueOf("--url");
const server = valueOf("--server");
const browser = args.includes("--browser");
const force = args.includes("--force");

if (!url) {
  console.error("缺少 --url（例如 --url http://127.0.0.1:3000/）");
  process.exit(2);
}
try {
  const result = writeSmokeScaffold(codeDir, {
    url,
    ...(server ? { serverCommand: server } : {}),
    browser,
    force,
  });
  console.log(
    result.written
      ? `wrote ${path.relative(codeDir, result.path)}`
      : `${path.relative(codeDir, result.path)} already exists; use --force to overwrite`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
