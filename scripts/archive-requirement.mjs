#!/usr/bin/env node
// Manually archive one requirement's events/evidence (OPT-05). Idempotent when no new events:
//   node scripts/archive-requirement.mjs <controlDir> <requirementId> [--keep N] [--no-compress-evidence]
import path from "node:path";
import { archiveRequirement } from "../lib/archive.js";

const args = process.argv.slice(2);
const positional = args.filter((arg) => !arg.startsWith("--"));
const keepIndex = args.indexOf("--keep");
const keep = keepIndex >= 0 ? Number(args[keepIndex + 1]) : undefined;
const noCompress = args.includes("--no-compress-evidence");

if (positional.length < 2) {
  console.error(
    "用法：node scripts/archive-requirement.mjs <controlDir> <requirementId> [--keep N] [--no-compress-evidence]",
  );
  process.exit(2);
}

const [controlDir, id] = positional;
const started = Date.now();
try {
  const manifest = archiveRequirement(path.resolve(controlDir), id, {
    ...(Number.isFinite(keep) && keep !== undefined ? { eventsKeepRecent: keep } : {}),
    compressBaselineEvidence: !noCompress,
  });
  console.log(
    JSON.stringify(
      {
        id: manifest.id,
        archivedAt: manifest.archivedAt,
        total: manifest.events.total,
        tailStartIndex: manifest.events.tailStartIndex,
        tailCount: manifest.events.tailCount,
        evidence: manifest.evidence,
        durationMs: Date.now() - started,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(`归档失败：${error?.message ?? error}`);
  process.exit(1);
}
