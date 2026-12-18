// OPT-03: spec/ is the single source for checklists, checklist ranges and key templates.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  compileSpec,
  loadSpec,
  validateSourceRangeTokens,
  validateSpec,
} from "../scripts/spec-compile.mjs";
import { CHECKLIST_RANGES, CHECKLISTS, STAGE_BRIEFS } from "../lib/constants.js";
import { personaFor } from "../roles.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SPEC_DIR = path.join(ROOT, "spec");

function tempSpec() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dsh-spec-"));
  cpSync(SPEC_DIR, dir, { recursive: true });
  return dir;
}

test("real spec compiles byte-for-byte to src/generated and wrappers use generated ranges", () => {
  const spec = loadSpec(SPEC_DIR);
  validateSpec(spec);
  const files = compileSpec(spec);
  assert.equal(
    readFileSync(path.join(ROOT, "src", "generated", "checklists.ts"), "utf8"),
    files["checklists.ts"],
  );
  assert.equal(
    readFileSync(path.join(ROOT, "src", "generated", "templates.ts"), "utf8"),
    files["templates.ts"],
  );
  const wrappers = {};
  for (const relative of ["src/constants.ts", "src/service/common.ts", "roles.js"]) {
    wrappers[relative] = readFileSync(path.join(ROOT, relative), "utf8");
  }
  assert.doesNotThrow(() => validateSourceRangeTokens(wrappers));
  const check = spawnSync(process.execPath, [path.join(ROOT, "scripts", "gen-spec.mjs"), "--check"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(check.status, 0, check.stderr || check.stdout);
});

test("generated checklists, ranges and brief/persona range text match the spec", () => {
  const spec = loadSpec(SPEC_DIR);
  const expected = {};
  for (const row of spec.checklists) {
    if (!expected[row.group]) expected[row.group] = [];
    const entry = { id: row.id, item: row.item };
    for (const flag of ["required", "naAllowed", "naFactKey", "counterProof"]) {
      if (row[flag] !== undefined) entry[flag] = row[flag];
    }
    expected[row.group].push(entry);
  }
  assert.deepEqual(CHECKLISTS, expected);
  assert.equal(CHECKLIST_RANGES.CL, "CL-01..CL-16");
  assert.equal(CHECKLIST_RANGES.TS, "TS-01..TS-22");
  // STAGE_BRIEFS and personas are expanded from the generated ranges at runtime.
  assert.ok(STAGE_BRIEFS.clarification_review.includes(`CL-01..CL-16`));
  assert.ok(STAGE_BRIEFS.code_review.includes(`CR-01..CR-18`));
  assert.ok(STAGE_BRIEFS.test_design.includes(`TS-01..TS-22`));
  assert.ok(personaFor("req-tester").includes(`TS-01..TS-22`));
  assert.ok(personaFor("req-quality-reviewer").includes(`SM-01..SM-14`));
  assert.ok(personaFor("req-code-reviewer").includes(`TR-01..TR-07`));
});

test("adding a checklist item in spec/ propagates to generated ranges and templates", () => {
  const dir = tempSpec();
  const rows = JSON.parse(readFileSync(path.join(dir, "checklists.json"), "utf8"));
  rows.push({ group: "clarification", prefix: "CL", id: "CL-17", item: "新增检查项必须自动出现在范围里" });
  writeFileSync(path.join(dir, "checklists.json"), JSON.stringify(rows, null, 2) + "\n", "utf8");
  writeFileSync(
    path.join(dir, "templates", "extra.md"),
    "# extra\n\n范围：{{checklistRange:CL}}\n\n{{checklistList:CL}}\n",
    "utf8",
  );
  const spec = loadSpec(dir);
  validateSpec(spec);
  const files = compileSpec(spec);
  assert.match(files["checklists.ts"], /"CL": "CL-01\.\.CL-17"/);
  assert.match(files["checklists.ts"], /"id": "CL-17"/);
  assert.match(files["templates.ts"], /范围：CL-01\.\.CL-17/);
  assert.match(files["templates.ts"], /\[CL-17\] 新增检查项必须自动出现在范围里/);
});

test("validateSpec rejects duplicate IDs, non-contiguous numbers and broken placeholders", () => {
  const base = loadSpec(SPEC_DIR);
  const clone = () => ({
    ...base,
    checklists: base.checklists.map((row) => ({ ...row })),
    files: { ...base.files },
    templates: { ...base.templates },
    partials: { ...base.partials },
  });

  const duplicate = clone();
  duplicate.checklists.push({ ...duplicate.checklists[0] });
  assert.throws(() => validateSpec(duplicate), /重复 ID/);

  const nonContiguous = clone();
  const lastCl = nonContiguous.checklists.findLastIndex((row) => row.prefix === "CL");
  nonContiguous.checklists[lastCl].id = "CL-18";
  assert.throws(() => validateSpec(nonContiguous), /编号不连续/);

  const unknownPrefix = clone();
  unknownPrefix.files["briefs/bad.md"] = "范围 {{checklistRange:ZZ}}";
  assert.throws(() => validateSpec(unknownPrefix), /不存在的清单前缀：ZZ/);

  const unknownInclude = clone();
  unknownInclude.files["templates/bad.md"] = "# bad\n{{include:does-not-exist}}\n";
  assert.throws(() => validateSpec(unknownInclude), /未定义的 partial/);

  const cyclic = clone();
  cyclic.partials["a.md"] = "{{include:b}}";
  cyclic.partials["b.md"] = "{{include:a}}";
  cyclic.files["partials/a.md"] = "{{include:b}}";
  cyclic.files["partials/b.md"] = "{{include:a}}";
  assert.throws(() => validateSpec(cyclic), /循环引用/);

  const stale = clone();
  stale.files["briefs/old.md"] = "检查项范围 CL-01..CL-15 已过期";
  assert.throws(() => validateSpec(stale), /CL-01\.\.CL-15.*CL-01\.\.CL-16/);
});

test("validateSourceRangeTokens rejects hard-coded checklist ranges in wrapper sources", () => {
  assert.throws(
    () => validateSourceRangeTokens({ "src/x.ts": "按 TS-01..TS-21 核对" }),
    /硬编码了清单范围 TS-01\.\.TS-21/,
  );
  assert.doesNotThrow(() =>
    validateSourceRangeTokens({ "src/x.ts": "按 {{checklistRange:TS}} 核对；M-01～M-10 固定目录" }),
  );
});
