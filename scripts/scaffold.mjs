#!/usr/bin/env node
// CLI equivalent of req_scaffold (OPT-11 / TODO 29).
// Usage: node scripts/scaffold.mjs --code-dir <dir> [--apply] [--confirm] [--stack node]
//        [--smoke] [--smoke-url <url>] [--server <cmd>] [--browser] [--exclude]
//        [--mode init|migrate-ignore] [--paths a,b] [--reason <text>] [--json]
import { resolve } from "node:path";
import {
  applyIgnoreMigration,
  applyScaffold,
  planIgnoreMigration,
  planScaffold,
} from "../lib/scaffold.js";

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] && !args[index + 1].startsWith("--")
    ? args[index + 1]
    : fallback;
};
const codeDirArg = value("code-dir", process.cwd());
const codeDir = resolve(codeDirArg);
const apply = flag("apply");
const confirm = flag("confirm");
const json = flag("json");
const mode = value("mode", "init");

try {
  if (mode === "migrate-ignore") {
    if (!apply) {
      const plan = planIgnoreMigration(codeDir);
      console.log(json ? JSON.stringify(plan, null, 2) : JSON.stringify(plan, null, 2));
    } else {
      if (!confirm) {
        console.error("[ERR-IGN-002] --apply requires --confirm");
        process.exit(2);
      }
      const paths = value("paths", "");
      const result = applyIgnoreMigration(codeDir, {
        confirm: true,
        ...(paths ? { paths: paths.split(",").map((item) => item.trim()).filter(Boolean) } : {}),
      });
      console.log(JSON.stringify(result, null, 2));
    }
  } else {
    const plan = planScaffold(codeDir, {
      stack: value("stack", undefined),
      smoke: flag("smoke"),
      smokeUrl: value("smoke-url", undefined),
      serverCommand: value("server", undefined),
      browser: flag("browser"),
    });
    if (!apply) {
      console.log(JSON.stringify(plan, null, 2));
    } else {
      if (!confirm) {
        console.error("[ERR-IGN-002] --apply requires --confirm");
        process.exit(2);
      }
      const result = applyScaffold(codeDir, plan, { addExcludes: flag("exclude") });
      console.log(JSON.stringify(result, null, 2));
    }
  }
} catch (error) {
  console.error(error?.message ?? String(error));
  process.exit(1);
}
