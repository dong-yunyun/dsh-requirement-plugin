// OPT-05 / TODO 23: events archive (gzip + tail + manifest), global-index split formula,
// interruption recovery, fail-closed invariants and evidence log compression.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

import {
  ArchiveError,
  archiveRequirement,
  planEventsArchive,
  readEvidenceLog,
  readEventsFull,
  splitTailEvents,
} from "../lib/archive.js";
import { createRequirementState, loadState, readEvents, saveState } from "../lib/store.js";
import { eventsFile, requirementDir, requirementFile, stateFile } from "../lib/requirement-paths.js";
import { sha256 } from "../lib/util.js";

const ID = "REQ-20261218-020";

function makeDir(prefix = "dsh-archive-") {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function eventLine(index) {
  return JSON.stringify({ seq: index, action: "test.event", at: `2026-12-18T00:00:${String(index % 60).padStart(2, "0")}Z` });
}

function makeRequirement(count = 0) {
  const controlDir = makeDir("dsh-archive-control-");
  const codeDir = makeDir("dsh-archive-code-");
  createRequirementState({
    controlDir,
    codeDir,
    id: ID,
    title: "归档测试",
    description: "归档测试",
    type: "normal",
    proposer: "tester",
    branch: "main",
    autoDrive: false,
  });
  const lines = Array.from({ length: count }, (_, index) => eventLine(index));
  if (count > 0) writeFileSync(eventsFile(controlDir, ID), `${lines.join("\n")}\n`, "utf8");
  return { controlDir, codeDir, lines };
}

function appendLines(controlDir, lines) {
  const file = eventsFile(controlDir, ID);
  const existing = existsSync(file) ? readFileSync(file, "utf8") : "";
  writeFileSync(file, `${existing}${lines.join("\n")}\n`, "utf8");
}

function gzLines(file) {
  const text = gunzipSync(readFileSync(file)).toString("utf8");
  return text.replace(/\n$/, "").split("\n").filter(Boolean);
}

test("first archive keeps the tail and gzip archive; readEvents returns the exact original history", () => {
  const { controlDir, lines } = makeRequirement(1000);
  const manifest = archiveRequirement(controlDir, ID, { eventsKeepRecent: 200 });
  assert.equal(manifest.events.total, 1000);
  assert.equal(manifest.events.tailStartIndex, 800);
  assert.equal(manifest.events.tailCount, 200);
  assert.equal(manifest.events.tailHeadHash, sha256(lines[800]));
  assert.equal(manifest.id, ID);
  assert.ok(manifest.stateSha256);
  assert.ok(manifest.files.some((entry) => entry.path === "events.jsonl.gz"));
  assert.ok(manifest.files.some((entry) => entry.path === "state.json"));
  const tail = readFileSync(eventsFile(controlDir, ID), "utf8").trim().split("\n");
  assert.equal(tail.length, 200);
  assert.deepEqual(tail, lines.slice(800));
  const gzPath = requirementFile(controlDir, ID, "events.jsonl.gz");
  assert.deepEqual(gzLines(gzPath), lines);
  assert.ok(existsSync(requirementFile(controlDir, ID, "archive.json")));
  const events = readEvents(controlDir, ID);
  assert.equal(events.length, 1000);
  assert.deepEqual(events, lines.map((line) => JSON.parse(line)));
  assert.equal(loadState(controlDir, ID).id, ID);
});

test("1000→1003 re-archive uses the global-index split formula (tail.slice(200) not tail.slice(800))", () => {
  const { controlDir, lines } = makeRequirement(1000);
  const first = archiveRequirement(controlDir, ID, { eventsKeepRecent: 200 });
  const tailLines = readFileSync(eventsFile(controlDir, ID), "utf8").trim().split("\n");
  const newLines = [eventLine(1000), eventLine(1001), eventLine(1002)];
  appendLines(controlDir, newLines);
  const currentTail = readFileSync(eventsFile(controlDir, ID), "utf8").trim().split("\n");
  const split = splitTailEvents(first.events, currentTail);
  assert.equal(split.archivedLocal, 200);
  assert.deepEqual(split.newEvents, newLines);
  assert.equal(splitTailEvents(undefined, ["a", "b"]).newEvents.length, 2);
  assert.equal(tailLines.length, 200);

  const before = readEvents(controlDir, ID);
  assert.equal(before.length, 1003);
  assert.deepEqual(before.map((event) => event.seq), Array.from({ length: 1003 }, (_, index) => index));

  const second = archiveRequirement(controlDir, ID, { eventsKeepRecent: 200 });
  assert.equal(second.events.total, 1003);
  assert.equal(second.events.tailStartIndex, 803);
  assert.equal(second.events.tailCount, 200);
  assert.equal(second.events.tailHeadHash, sha256(eventLine(803)));
  assert.equal(gzLines(requirementFile(controlDir, ID, "events.jsonl.gz")).length, 1003);
  const tail = readFileSync(eventsFile(controlDir, ID), "utf8").trim().split("\n");
  assert.equal(tail.length, 200);
  assert.equal(tail[0], eventLine(803));
  const after = readEvents(controlDir, ID);
  assert.equal(after.length, 1003);
  assert.deepEqual(after.map((event) => event.seq), Array.from({ length: 1003 }, (_, index) => index));
});

test("repeated append→archive cycles stay exact and idempotent", () => {
  const { controlDir } = makeRequirement(20);
  archiveRequirement(controlDir, ID, { eventsKeepRecent: 5 });
  let next = 20;
  for (let round = 0; round < 3; round += 1) {
    appendLines(controlDir, [eventLine(next), eventLine(next + 1), eventLine(next + 2)]);
    next += 3;
    archiveRequirement(controlDir, ID, { eventsKeepRecent: 5 });
    const events = readEvents(controlDir, ID);
    assert.equal(events.length, next);
    assert.deepEqual(events.map((event) => event.seq), Array.from({ length: next }, (_, index) => index));
  }
  const manifest = archiveRequirement(controlDir, ID, { eventsKeepRecent: 5 });
  assert.equal(manifest.events.total, next);
  // No new events: the second call returns the same manifest unchanged (idempotent).
  const again = archiveRequirement(controlDir, ID, { eventsKeepRecent: 5 });
  assert.deepEqual(again, manifest);
});

test("keepRecent smaller than appended batch and larger than total both keep min(K,total) tail lines", () => {
  const short = makeRequirement(20);
  archiveRequirement(short.controlDir, ID, { eventsKeepRecent: 5 });
  appendLines(short.controlDir, [eventLine(20), eventLine(21)]);
  const m1 = archiveRequirement(short.controlDir, ID, { eventsKeepRecent: 5 });
  assert.equal(m1.events.total, 22);
  assert.equal(m1.events.tailCount, 5);
  assert.equal(readFileSync(eventsFile(short.controlDir, ID), "utf8").trim().split("\n").length, 5);

  const long = makeRequirement(20);
  archiveRequirement(long.controlDir, ID, { eventsKeepRecent: 5 });
  appendLines(long.controlDir, Array.from({ length: 20 }, (_, index) => eventLine(20 + index)));
  const m2 = archiveRequirement(long.controlDir, ID, { eventsKeepRecent: 5 });
  assert.equal(m2.events.total, 40);
  assert.equal(m2.events.tailCount, 5);
  assert.equal(readEvents(long.controlDir, ID).length, 40);

  const tiny = makeRequirement(3);
  const m3 = archiveRequirement(tiny.controlDir, ID, { eventsKeepRecent: 200 });
  assert.equal(m3.events.total, 3);
  assert.equal(m3.events.tailStartIndex, 0);
  assert.equal(m3.events.tailCount, 3);
  assert.equal(readEvents(tiny.controlDir, ID).length, 3);
});

test("interruption recovery: new gz with old manifest and new gz+manifest with old tail both read complete", () => {
  // Scenario A: gz + manifest written for 1003, but events.jsonl not truncated (still 203 lines).
  const a = makeRequirement(1000);
  archiveRequirement(a.controlDir, ID, { eventsKeepRecent: 200 });
  const gzPath = requirementFile(a.controlDir, ID, "events.jsonl.gz");
  const oldManifest = JSON.parse(readFileSync(requirementFile(a.controlDir, ID, "archive.json"), "utf8"));
  appendLines(a.controlDir, [eventLine(1000), eventLine(1001), eventLine(1002)]);
  const full1003 = Array.from({ length: 1003 }, (_, index) => eventLine(index));
  writeFileSync(gzPath, gzipSync(Buffer.from(`${full1003.join("\n")}\n`, "utf8")));
  // Manifest is still old (1000), tail still 203 lines; readEvents must return 1000 + 3 new.
  assert.equal(readEvents(a.controlDir, ID).length, 1003);
  assert.deepEqual(readEvents(a.controlDir, ID).map((event) => event.seq), Array.from({ length: 1003 }, (_, i) => i));
  const repaired = archiveRequirement(a.controlDir, ID, { eventsKeepRecent: 200 });
  assert.equal(repaired.events.total, 1003);
  assert.equal(readFileSync(eventsFile(a.controlDir, ID), "utf8").trim().split("\n").length, 200);
  assert.equal(oldManifest.events.total, 1000);

  // Scenario B: gz + manifest are new (1003), but the tail file was never truncated (203 lines).
  const b = makeRequirement(1000);
  archiveRequirement(b.controlDir, ID, { eventsKeepRecent: 200 });
  const tail203 = readFileSync(eventsFile(b.controlDir, ID), "utf8");
  appendLines(b.controlDir, [eventLine(1000), eventLine(1001), eventLine(1002)]);
  const tailWithNew = readFileSync(eventsFile(b.controlDir, ID), "utf8");
  archiveRequirement(b.controlDir, ID, { eventsKeepRecent: 200 });
  writeFileSync(eventsFile(b.controlDir, ID), tailWithNew, "utf8");
  assert.equal(readEvents(b.controlDir, ID).length, 1003);
  // Re-archiving is idempotent (the window head locates the new tail start inside the old tail).
  const manifestB = JSON.parse(readFileSync(requirementFile(b.controlDir, ID, "archive.json"), "utf8"));
  assert.equal(archiveRequirement(b.controlDir, ID, { eventsKeepRecent: 200 }).archivedAt, manifestB.archivedAt);
  assert.equal(tail203.trim().split("\n").length, 200);
});

test("archive invariants fail closed with ERR-STORE-004 (truncated gz / bad manifest / missing tail window)", () => {
  const { controlDir } = makeRequirement(30);
  archiveRequirement(controlDir, ID, { eventsKeepRecent: 5 });
  const gzPath = requirementFile(controlDir, ID, "events.jsonl.gz");
  const manifestPath = requirementFile(controlDir, ID, "archive.json");
  const eventsPath = eventsFile(controlDir, ID);
  const goodGz = readFileSync(gzPath);
  const goodManifest = readFileSync(manifestPath, "utf8");
  const goodTail = readFileSync(eventsPath, "utf8");

  // 1) Truncated gz (< total).
  writeFileSync(gzPath, gzipSync(Buffer.from(`${Array.from({ length: 10 }, (_, i) => eventLine(i)).join("\n")}\n`)));
  assert.throws(() => readEventsFull(controlDir, ID), (error) => error instanceof ArchiveError && /ERR-STORE-004/.test(error.message));
  writeFileSync(gzPath, goodGz);

  // 2) Manifest three fields inconsistent (total - tailStartIndex !== tailCount).
  const badManifest = JSON.parse(goodManifest);
  badManifest.events.tailCount += 1;
  writeFileSync(manifestPath, JSON.stringify(badManifest, null, 2));
  assert.throws(() => readEventsFull(controlDir, ID), /ERR-STORE-004/);
  writeFileSync(manifestPath, goodManifest);

  // 3) Tail file truncated before the archived window.
  writeFileSync(eventsPath, `${eventLine(999)}\n`);
  assert.throws(() => readEventsFull(controlDir, ID), /ERR-STORE-004/);
  assert.throws(() => archiveRequirement(controlDir, ID), /ERR-STORE-004/);
  writeFileSync(eventsPath, goodTail);

  // 4) Missing gz while the manifest exists.
  rmSync(gzPath, { force: true });
  assert.throws(() => readEventsFull(controlDir, ID), /ERR-STORE-004/);
  assert.throws(() => archiveRequirement(controlDir, ID), /ERR-STORE-004/);
  writeFileSync(gzPath, goodGz);

  // 5) planEventsArchive refuses a truncated old gz.
  assert.throws(
    () => planEventsArchive(JSON.parse(goodManifest).events, [eventLine(1)], [], 5),
    /ERR-STORE-004/,
  );
  // Restored state still reads fine.
  assert.equal(readEvents(controlDir, ID).length, 30);
});

test("baseline evidence logs are gzipped and readers transparently fall back to .gz", () => {
  const { controlDir, codeDir } = makeRequirement(5);
  const dir = requirementDir(controlDir, ID);
  const evidenceDir = path.join(dir, "evidence");
  mkdirSync(evidenceDir, { recursive: true });
  const baselineLog = path.join(evidenceDir, "EV-001-build.log");
  const liveLog = path.join(evidenceDir, "EV-002-unit.log");
  writeFileSync(baselineLog, "# build\nbaseline log content\n", "utf8");
  writeFileSync(liveLog, "# unit\nlive log content\n", "utf8");
  const state = loadState(controlDir, ID);
  state.evidence = [
    {
      id: "EV-001",
      kind: "build",
      command: "build",
      exitCode: 0,
      durationMs: 1,
      at: new Date().toISOString(),
      logPath: baselineLog,
      logHash: "0",
      fingerprint: "fp",
      baseline: true,
      summary: "",
    },
    {
      id: "EV-002",
      kind: "unit",
      command: "unit",
      exitCode: 0,
      durationMs: 1,
      at: new Date().toISOString(),
      logPath: liveLog,
      logHash: "0",
      fingerprint: "fp",
      baseline: false,
      summary: "",
    },
  ];
  saveState(state);
  const manifest = archiveRequirement(controlDir, ID, { eventsKeepRecent: 5 });
  assert.equal(manifest.evidence.total, 2);
  assert.equal(manifest.evidence.compressed, 1);
  assert.equal(existsSync(baselineLog), false, "baseline .log is replaced by .gz");
  assert.equal(existsSync(`${baselineLog}.gz`), true);
  assert.equal(readEvidenceLog(baselineLog), "# build\nbaseline log content\n");
  assert.equal(existsSync(liveLog), true, "non-baseline logs are not compressed");
  assert.equal(readEvidenceLog(liveLog), "# unit\nlive log content\n");
  assert.ok(manifest.files.some((entry) => entry.path.endsWith("EV-001-build.log.gz")));
  assert.throws(() => readEvidenceLog(path.join(evidenceDir, "missing.log")), /不可读/);
});
