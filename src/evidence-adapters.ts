/**
 * Evidence output adapters (OPT-07 / TODO 25): parse JUnit XML, jest/vitest JSON, go test -json,
 * TAP and pytest summaries into a structured `ParsedEvidence`. Parsers never throw; malformed or
 * ambiguous output yields `reliable:false` with `parseIssues`, and gates must fail closed on it.
 */
import type { EvidenceFormat, ParsedCase, ParsedEvidence } from "./types.js";
import { tcIdMatches } from "./test-tc-map.js";

const MAX_CASES = 500;

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function attr(attrs: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(attrs);
  if (!match) return undefined;
  return decodeEntities(match[2] ?? match[3] ?? "");
}

function num(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function baseResult(
  format: ParsedEvidence["format"],
  cases: ParsedCase[],
  issues: string[],
): ParsedEvidence {
  const passed = cases.filter((item) => item.status === "passed").length;
  const failed = cases.filter((item) => item.status === "failed").length;
  const skipped = cases.filter((item) => item.status === "skipped").length;
  const total = cases.length;
  const truncated = cases.length > MAX_CASES;
  return {
    format,
    total,
    passed,
    failed,
    skipped,
    cases: truncated ? cases.slice(0, MAX_CASES) : cases,
    ...(truncated ? { truncated: true } : {}),
    reliable: issues.length === 0,
    parseIssues: issues,
    parsedAt: new Date().toISOString(),
  };
}

function validateCounts(
  parsed: ParsedEvidence,
  issues: string[],
  declared: { tests?: number; failures?: number; errors?: number; skipped?: number },
): void {
  const failedDeclared = (declared.failures ?? 0) + (declared.errors ?? 0);
  if (declared.tests !== undefined && declared.tests !== parsed.total) {
    issues.push(`declared tests=${declared.tests} but scanned ${parsed.total} cases`);
  }
  if (
    (declared.failures !== undefined || declared.errors !== undefined) &&
    failedDeclared !== parsed.failed
  ) {
    issues.push(`declared failures/errors=${failedDeclared} but scanned ${parsed.failed} failed cases`);
  }
  if (declared.skipped !== undefined && declared.skipped !== parsed.skipped) {
    issues.push(`declared skipped=${declared.skipped} but scanned ${parsed.skipped} skipped cases`);
  }
}

function parseJunit(text: string): ParsedEvidence {
  const issues: string[] = [];
  if (!/<testsuites?\b/i.test(text)) {
    issues.push("junit: no <testsuite> root");
    return baseResult("junit", [], issues);
  }
  const cases: ParsedCase[] = [];
  const caseRe = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/gi;
  let matched = 0;
  for (const match of text.matchAll(caseRe)) {
    matched += 1;
    const attrs = match[1] ?? "";
    const body = match[2] ?? "";
    const name = attr(attrs, "name") ?? "";
    const className = attr(attrs, "classname") ?? attr(attrs, "class") ?? "";
    const file = attr(attrs, "file");
    const id = className ? `${className}.${name}` : name;
    let status: ParsedCase["status"] = "passed";
    if (/<failure\b|<error\b/i.test(body)) status = "failed";
    else if (/<skipped\b/i.test(body)) status = "skipped";
    const failureMatch = /<failure\b[^>]*>([\s\S]*?)<\/failure>|<error\b[^>]*>([\s\S]*?)<\/error>/i.exec(body);
    const failureMessage = failureMatch
      ? decodeEntities((failureMatch[1] ?? failureMatch[2] ?? "").trim()).slice(0, 500)
      : undefined;
    const time = num(attr(attrs, "time"));
    cases.push({
      id,
      name,
      status,
      ...(time !== undefined ? { durationMs: Math.round(time * 1000) } : {}),
      ...(file || className ? { file: file ?? className } : {}),
      ...(failureMessage ? { failureMessage } : {}),
    });
  }
  const openCount = (text.match(/<testcase\b/gi) ?? []).length;
  if (openCount !== matched) {
    issues.push(`junit: ${openCount - matched} unclosed <testcase> element(s)`);
  }
  const suiteRe = /<testsuite\b([^>]*)>/gi;
  let declaredTests: number | undefined;
  let declaredFailures = 0;
  let declaredErrors = 0;
  let declaredSkipped = 0;
  let sawFailureAttr = false;
  let sawErrorAttr = false;
  let suiteCount = 0;
  for (const match of text.matchAll(suiteRe)) {
    suiteCount += 1;
    const attrs = match[1] ?? "";
    const tests = num(attr(attrs, "tests"));
    const failures = num(attr(attrs, "failures"));
    const errors = num(attr(attrs, "errors"));
    const skipped = num(attr(attrs, "skipped"));
    if (tests !== undefined) declaredTests = (declaredTests ?? 0) + tests;
    if (failures !== undefined) {
      sawFailureAttr = true;
      declaredFailures += failures;
    }
    if (errors !== undefined) {
      sawErrorAttr = true;
      declaredErrors += errors;
    }
    if (skipped !== undefined) declaredSkipped += skipped;
  }
  if (suiteCount === 0) issues.push("junit: no <testsuite> attributes");
  if (matched === 0 && (declaredTests ?? 0) > 0) issues.push("junit: testsuite declares tests but no testcase parsed");
  const parsed = baseResult("junit", cases, []);
  validateCounts(parsed, issues, {
    ...(declaredTests !== undefined ? { tests: declaredTests } : {}),
    ...(sawFailureAttr ? { failures: declaredFailures } : {}),
    ...(sawErrorAttr ? { errors: declaredErrors } : {}),
    ...(declaredSkipped > 0 ? { skipped: declaredSkipped } : {}),
  });
  parsed.parseIssues = issues;
  parsed.reliable = issues.length === 0;
  return parsed;
}

function parseJson(text: string): ParsedEvidence {
  const issues: string[] = [];
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return baseResult("json", [], ["json: malformed JSON"]);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return baseResult("json", [], ["json: root is not an object"]);
  }
  const root = data as Record<string, unknown>;
  const results = root.testResults;
  if (!Array.isArray(results)) {
    return baseResult("json", [], ["json: missing testResults"]);
  }
  const cases: ParsedCase[] = [];
  for (const suite of results) {
    if (!suite || typeof suite !== "object") {
      issues.push("json: testResult entry is not an object");
      continue;
    }
    const suiteObj = suite as Record<string, unknown>;
    const file = typeof suiteObj.name === "string" ? suiteObj.name : undefined;
    const assertions = suiteObj.assertionResults;
    if (!Array.isArray(assertions)) {
      issues.push("json: testResult missing assertionResults");
      continue;
    }
    for (const assertion of assertions) {
      if (!assertion || typeof assertion !== "object") {
        issues.push("json: assertion entry is not an object");
        continue;
      }
      const item = assertion as Record<string, unknown>;
      const ancestors = Array.isArray(item.ancestorTitles) ? item.ancestorTitles.map(String) : [];
      const title = typeof item.title === "string" ? item.title : "";
      const fullName =
        (typeof item.fullName === "string" && item.fullName) || [...ancestors, title].filter(Boolean).join(" ");
      const rawStatus = String(item.status ?? "").toLowerCase();
      let status: ParsedCase["status"];
      if (rawStatus === "passed" || rawStatus === "pass") status = "passed";
      else if (rawStatus === "failed" || rawStatus === "fail" || rawStatus === "error") status = "failed";
      else if (["pending", "todo", "skipped", "skip", "disabled", "pending"].includes(rawStatus)) status = "skipped";
      else {
        issues.push(`json: unknown assertion status "${rawStatus}"`);
        status = "failed";
      }
      const duration = typeof item.duration === "number" ? item.duration : undefined;
      const failureMessages = Array.isArray(item.failureMessages)
        ? item.failureMessages.map(String).join("\n").slice(0, 500)
        : undefined;
      cases.push({
        id: fullName || title,
        name: title || fullName,
        status,
        ...(duration !== undefined ? { durationMs: duration } : {}),
        ...(file ? { file } : {}),
        ...(failureMessages ? { failureMessage: failureMessages } : {}),
      });
    }
  }
  const parsed = baseResult("json", cases, []);
  const declaredTotal = typeof root.numTotalTests === "number" ? root.numTotalTests : undefined;
  const declaredPassed = typeof root.numPassedTests === "number" ? root.numPassedTests : undefined;
  const declaredFailed = typeof root.numFailedTests === "number" ? root.numFailedTests : undefined;
  if (declaredTotal !== undefined && declaredTotal !== parsed.total) {
    issues.push(`json: numTotalTests=${declaredTotal} but scanned ${parsed.total}`);
  }
  if (declaredPassed !== undefined && declaredPassed !== parsed.passed) {
    issues.push(`json: numPassedTests=${declaredPassed} but scanned ${parsed.passed}`);
  }
  if (declaredFailed !== undefined && declaredFailed !== parsed.failed) {
    issues.push(`json: numFailedTests=${declaredFailed} but scanned ${parsed.failed}`);
  }
  parsed.parseIssues = issues;
  parsed.reliable = issues.length === 0;
  return parsed;
}

function parseGoTestJson(text: string): ParsedEvidence {
  const issues: string[] = [];
  const finals = new Map<string, { name: string; status: ParsedCase["status"]; package?: string; elapsed?: number }>();
  let events = 0;
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  for (const line of lines) {
    let entry: Record<string, unknown>;
    try {
      const parsed = JSON.parse(line);
      if (!parsed || typeof parsed !== "object") {
        issues.push("go-test-json: non-object line");
        continue;
      }
      entry = parsed as Record<string, unknown>;
    } catch {
      issues.push("go-test-json: malformed/truncated line");
      continue;
    }
    const action = typeof entry.Action === "string" ? entry.Action : "";
    if (action === "output" || action === "start" || !action) continue;
    const test = typeof entry.Test === "string" ? entry.Test : "";
    if (!test) continue;
    events += 1;
    if (action !== "pass" && action !== "fail" && action !== "skip") continue;
    const pkg = typeof entry.Package === "string" ? entry.Package : "";
    const key = `${pkg}::${test}`;
    const status: ParsedCase["status"] = action === "pass" ? "passed" : action === "fail" ? "failed" : "skipped";
    const existing = finals.get(key);
    if (existing && existing.status !== status) {
      issues.push(`go-test-json: conflicting terminal states for ${key}`);
      continue;
    }
    finals.set(key, {
      name: test,
      status,
      ...(pkg ? { package: pkg } : {}),
      ...(typeof entry.Elapsed === "number" ? { elapsed: entry.Elapsed } : {}),
    });
  }
  if (events === 0) issues.push("go-test-json: no test events");
  const cases: ParsedCase[] = [...finals.entries()].map(([key, item]) => ({
    id: key,
    name: item.name,
    status: item.status,
    ...(item.package ? { file: item.package } : {}),
    ...(item.elapsed !== undefined ? { durationMs: Math.round(item.elapsed * 1000) } : {}),
  }));
  return baseResult("go-test-json", cases, issues);
}

function parseTap(text: string): ParsedEvidence {
  const issues: string[] = [];
  const cases: ParsedCase[] = [];
  const seen = new Map<number, ParsedCase["status"]>();
  let plan: number | undefined;
  let sawTap = /TAP\s+version\s+\d+/i.test(text);
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    const planMatch = /^1\.\.(\d+)\s*$/.exec(line);
    if (planMatch) {
      plan = Number(planMatch[1]);
      continue;
    }
    const resultMatch = /^(not ok|ok)\s+(\d+)\s*(?:-\s*)?(.*)$/.exec(line);
    if (!resultMatch) continue;
    sawTap = true;
    const ok = resultMatch[1] === "ok";
    const number = Number(resultMatch[2]);
    let name = resultMatch[3] ?? "";
    let status: ParsedCase["status"] = ok ? "passed" : "failed";
    const directive = /#\s*(SKIP|TODO)\b(.*)$/i.exec(name);
    if (directive) {
      status = "skipped";
      name = name.slice(0, directive.index).trim();
    }
    const existing = seen.get(number);
    if (existing && existing !== status) {
      issues.push(`tap: conflicting status for test #${number}`);
    }
    seen.set(number, status);
    cases.push({ id: `tap:${number}`, name: name || `test ${number}`, status });
  }
  if (!sawTap) issues.push("tap: no TAP plan or test lines");
  if (plan !== undefined && plan !== cases.length) {
    issues.push(`tap: plan 1..${plan} but parsed ${cases.length} test lines`);
  }
  return baseResult("tap", cases, issues);
}

function parsePytest(text: string): ParsedEvidence {
  const issues: string[] = [];
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  let summary: string | undefined;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim();
    if (/\b\d+\s+(passed|failed|error|errors|skipped|xfailed|xpassed)\b/i.test(line) && !/^=+$/.test(line)) {
      summary = line;
      break;
    }
  }
  if (!summary) return baseResult("pytest", [], ["pytest: no summary line"]);
  const count = (word: RegExp) => {
    const match = word.exec(summary!);
    return match ? Number(match[1]) : 0;
  };
  const passed = count(/(\d+)\s+passed\b/i) + count(/(\d+)\s+xpassed\b/i);
  const failed = count(/(\d+)\s+failed\b/i) + count(/(\d+)\s+error(?:s)?\b/i);
  const skipped = count(/(\d+)\s+skipped\b/i) + count(/(\d+)\s+xfailed\b/i);
  const total = passed + failed + skipped;
  const declared = (summary.match(/\d+/g) ?? []).map(Number);
  if (declared.some((value) => value < 0)) issues.push("pytest: negative count");
  const parsed = baseResult("pytest", [], []);
  parsed.total = total;
  parsed.passed = passed;
  parsed.failed = failed;
  parsed.skipped = skipped;
  parsed.parseIssues = issues;
  parsed.reliable = issues.length === 0;
  return parsed;
}

function parseWith(format: Exclude<EvidenceFormat, "auto" | "none">, text: string): ParsedEvidence {
  try {
    if (format === "junit") return parseJunit(text);
    if (format === "json") return parseJson(text);
    if (format === "go-test-json") return parseGoTestJson(text);
    if (format === "tap") return parseTap(text);
    if (format === "pytest") return /<testsuite\b/i.test(text) ? parseJunit(text) : parsePytest(text);
  } catch (error) {
    return baseResult(format === "pytest" ? "pytest" : format, [], [`${format}: parser error ${(error as Error).message}`]);
  }
  return baseResult("pytest", [], ["unknown format"]);
}

export interface EvidenceAdapter {
  id: Exclude<EvidenceFormat, "auto" | "none">;
  detect(text: string): boolean;
  parse(text: string): ParsedEvidence;
}

function tryJson(text: string): boolean {
  try {
    const data = JSON.parse(text);
    return Boolean(data && typeof data === "object" && !Array.isArray(data) && Array.isArray((data as { testResults?: unknown }).testResults));
  } catch {
    return false;
  }
}

function looksGoTestJson(text: string): boolean {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().startsWith("{"));
  if (lines.length === 0) return false;
  for (const line of lines.slice(0, 20)) {
    try {
      const entry = JSON.parse(line) as { Action?: unknown; Test?: unknown };
      if (typeof entry.Action === "string" && (entry.Test !== undefined || entry.Action === "output")) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export const EVIDENCE_ADAPTERS: EvidenceAdapter[] = [
  { id: "json", detect: tryJson, parse: parseJson },
  { id: "go-test-json", detect: looksGoTestJson, parse: parseGoTestJson },
  { id: "junit", detect: (text) => /<testsuites?\b/i.test(text), parse: parseJunit },
  { id: "tap", detect: (text) => /TAP\s+version\s+\d+/i.test(text) || /(^|\n)1\.\.\d+\s*(\n|$)/.test(text), parse: parseTap },
  { id: "pytest", detect: (text) => /\b\d+\s+(passed|failed|skipped)\b/i.test(text), parse: parsePytest },
];

export function detectEvidenceFormat(text: string): Exclude<EvidenceFormat, "auto"> | "none" {
  if (!text || !text.trim()) return "none";
  for (const adapter of EVIDENCE_ADAPTERS) {
    try {
      if (adapter.detect(text)) return adapter.id;
    } catch {
      // detection must never throw
    }
  }
  return "none";
}

/** Parse evidence output with explicit or auto-detected format; undefined when unrecognized. */
export function parseEvidenceText(text: string, format: EvidenceFormat = "auto"): ParsedEvidence | undefined {
  if (!text || !text.trim()) return undefined;
  if (format === "none") return undefined;
  if (format !== "auto") return parseWith(format, text);
  const detected = detectEvidenceFormat(text);
  if (detected === "none") return undefined;
  return parseWith(detected, text);
}

/** Group structured cases by exact TC-ID token (TC-001 never matches TC-0010). */
export function mapCasesToTestCases(parsed: ParsedEvidence, tcIds: string[]): Record<string, ParsedCase[]> {
  const out: Record<string, ParsedCase[]> = {};
  if (!parsed || parsed.reliable === false || !Array.isArray(parsed.cases)) return out;
  for (const tcId of tcIds) {
    const matched = parsed.cases.filter((entry) =>
      [entry.id, entry.name, entry.file].some((value) => typeof value === "string" && tcIdMatches(value, tcId)),
    );
    if (matched.length > 0) out[tcId] = matched;
  }
  return out;
}
