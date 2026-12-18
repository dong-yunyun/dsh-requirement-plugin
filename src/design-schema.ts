/**
 * Design entity field schema (TODO 78 L1 / TODO 80 L3): one place for the required fields,
 * placeholder detection and observable-assertion checks of MOD / IF / WB / DTC rows.
 *
 * Validators only locate tables and call `check*Row`; every check returns structured
 * `SchemaIssue`s (code + detail) so legacy/enforced severity is decided by the caller.
 */
import { extractDesignIds } from "./design-registry.js";
import { parsePathCell } from "./design-paths.js";
import type { IssueCode } from "./issue-codes.js";

export interface SchemaIssue {
  code: IssueCode;
  detail: string;
  location?: string;
  /** Safety invariant (invalid path/reference) — always an error even in legacy mode. */
  hard?: boolean;
  /** Explicit warning (degraded resolution / compatibility note) — stays a warning in enforced mode. */
  severity?: "warning";
}

const PLACEHOLDER_EXACT =
  /^(?:待定|待确认|tbd|todo|示例|…|\.{3}|—|-|–|n\/?a|none|无|暂无|\{.*\}|<.*>|x{3,}|X{3,})$/i;
const TEMPLATE_WORDS = new Set([
  "模块职责",
  "模块路径",
  "函数签名",
  "入参",
  "出参",
  "错误码",
  "前置条件",
  "前置",
  "测试步骤",
  "步骤",
  "预期结果",
  "预期",
  "测试方法",
  "方法",
  "覆盖点",
  "分支/条件/边界",
  "文件/符号/入口",
  "现有调用链步骤",
  "功能点说明",
  "可判定标准",
  "功能点名称",
  "测试点名称",
  "测试步骤",
]);
const PLACEHOLDER_CONTAINS =
  /(待定|TBD|todo|模板残留|示例内容|占位|见正文|同上|同前|省略|待补充|待确认)/i;

/** Placeholder / empty / template-remnant cell (allows `无` only where callers explicitly permit it). */
export function isPlaceholderCell(value: string): boolean {
  const text = String(value ?? "").trim();
  if (!text) return true;
  if (PLACEHOLDER_EXACT.test(text)) return true;
  if (TEMPLATE_WORDS.has(text)) return true;
  if (/^<[^>]+>$/.test(text) || /^\{[^}]+\}$/.test(text)) return true;
  if (PLACEHOLDER_CONTAINS.test(text)) return true;
  return false;
}

/** Placeholder that also treats `无` as empty (for fields where `无` is not an allowed literal). */
export function isGenericPlaceholder(value: string): boolean {
  return isPlaceholderCell(value) || /^无$/.test(String(value ?? "").trim());
}

const OBSERVABLE_ANCHOR =
  /(\d|[`"'「」『』]|[\w./-]+\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|json|md|css|html)\b|(?:^|\s)[#.][\w-]+|ERR-[A-Z]+-\d{3}|[A-Z][A-Za-z]+(?:Error|Exception)\b|\b[1-5]\d{2}\b|\b(?:true|false|null|undefined)\b|(?:^|\s)\/[\w:{}./-]+|\b(?:REQ|FP|TP|MOD|IF|FIELD|FRAME|UI|WB|DTC|TC|EV|NFR|RISK)-\d{3}\b|状态\s*[:：]|可见|不可见|显示|隐藏)/;
const OBSERVABLE_PREDICATE =
  /(返回|抛|等于|为|包含|不包含|匹配|报错|拒绝|显示|隐藏|不可见|可见|保持|变为|触发|记录|写入|状态|status|==|!=|>=|<=|>|<|通过|失败|增长|减少|存在|不存在|断言|调用|输出|得到|不应|必须|无操作)/;
const LITERAL_ONLY =
  /^(?:-?\d+(?:\.\d+)?|[`"'][^`"']+[`"']|true|false|null|\[[^\]]*\]|\{[^}]*\})$/

/**
 * Observable expectation / counterexample: must carry a concrete anchor (literal, path, selector,
 * error code, status…) and a predicate, or be a bare literal equality target.
 */
export function hasObservableAnchor(value: string): boolean {
  const text = String(value ?? "").trim();
  if (!text || isPlaceholderCell(text)) return false;
  if (LITERAL_ONLY.test(text)) return true;
  if (/(通过|正常|OK|符合预期|无异常)$/i.test(text) && !OBSERVABLE_ANCHOR.test(text)) return false;
  return OBSERVABLE_ANCHOR.test(text) && OBSERVABLE_PREDICATE.test(text);
}

function cellOf(row: Record<string, string>, names: string[]): string {
  for (const name of names) {
    const value = row[name];
    if (value !== undefined && String(value).trim() !== "") return String(value).trim();
  }
  return "";
}

function findCell(row: Record<string, string>, names: string[]): { key: string; value: string } {
  for (const name of names) {
    for (const [key, value] of Object.entries(row)) {
      if (key.trim() === name || normalizeKey(key) === normalizeKey(name)) {
        return { key, value: String(value ?? "").trim() };
      }
    }
  }
  for (const name of names) {
    for (const [key, value] of Object.entries(row)) {
      if (key.includes(name)) return { key, value: String(value ?? "").trim() };
    }
  }
  return { key: names[0], value: "" };
}

function normalizeKey(key: string): string {
  return key.replace(/\s+/g, "").toLowerCase();
}

export function refsOfKinds(text: string, kinds: string[]): string[] {
  return extractDesignIds(text).filter((id) => kinds.includes(id.split("-")[0]));
}

export interface RowContext {
  mode: "legacy" | "enforced";
  location: string;
}

function push(out: SchemaIssue[], code: IssueCode, detail: string, ctx: RowContext, hard = false): void {
  out.push({ code, detail, location: ctx.location, ...(hard ? { hard: true } : {}) });
}

export function checkModRow(
  row: Record<string, string>,
  ctx: RowContext,
  options: { requireFp?: boolean } = {},
): SchemaIssue[] {
  const out: SchemaIssue[] = [];
  const id = cellOf(row, ["ID", "模块ID"]).trim();
  const pathCell = cellOf(row, ["路径", "文件/路径", "文件路径", "文件"]);
  if (!pathCell || isPlaceholderCell(pathCell)) {
    push(out, "ERR-DES-001", `模块 ${id || "(空)"} 缺少合法路径（必须写真实仓库相对文件或目录）。`, ctx);
  } else {
    const parsed = parsePathCell(pathCell, { mode: ctx.mode });
    if (parsed.entries.length === 0 && parsed.issues.length === 0) {
      push(out, "ERR-DES-001", `模块 ${id || "(空)"} 的路径无法解析：${pathCell}。`, ctx, true);
    }
  }
  const duty = cellOf(row, ["职责", "模块职责"]);
  if (!duty || duty.length < 4 || isPlaceholderCell(duty)) {
    push(out, "ERR-DES-001", `模块 ${id || "(空)"} 缺少实质职责说明（非占位、≥4 字）。`, ctx);
  }
  if (options.requireFp !== false) {
    const fpRefs = refsOfKinds(cellOf(row, ["对应FP", "对应 FP", "FP"]), ["FP"]);
    if (fpRefs.length === 0) {
      push(out, "ERR-DES-001", `模块 ${id || "(空)"} 未关联任何 FP-xxx。`, ctx);
    }
  }
  // Entry/export: required when the row has the column (new template); an explicit 无独立入口 reason
  // is allowed. Pure-declarative MOD with IF is additionally checked by the graph/contract rules.
  const hasEntryColumn = Object.keys(row).some((key) => /入口|导出/.test(key));
  if (hasEntryColumn) {
    const entry = findCell(row, ["入口/导出", "入口", "导出"]).value;
    const exempt = /^无独立入口\s*[:：]\s*(.+)$/.test(entry) && !isPlaceholderCell(entry.replace(/^无独立入口\s*[:：]\s*/, ""));
    if (!entry || (!exempt && isPlaceholderCell(entry))) {
      push(out, "ERR-DES-001", `模块 ${id || "(空)"} 缺少「入口/导出」或「无独立入口：<理由>」。`, ctx);
    } else if (/^无独立入口/.test(entry) && !exempt) {
      push(out, "ERR-DES-001", `模块 ${id || "(空)"} 的「无独立入口」缺少可核查理由。`, ctx);
    }
  }
  return out;
}

export function checkIfRow(row: Record<string, string>, ctx: RowContext): SchemaIssue[] {
  const out: SchemaIssue[] = [];
  const id = cellOf(row, ["ID"]).trim();
  const moduleRefs = refsOfKinds(cellOf(row, ["模块"]), ["MOD"]);
  if (moduleRefs.length === 0) {
    push(out, "ERR-DES-002", `接口 ${id || "(空)"} 必须关联恰好一个父模块 MOD-xxx。`, ctx);
  }
  const signature = cellOf(row, ["签名"]);
  const signatureLooksValid =
    /^[A-Za-z_$][\w$.#-]*\s*(?:<[^>]*>)?\s*\([^)]*\)/.test(signature) ||
    /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\/\S+/i.test(signature) ||
    /^\/[\w:{}./-]+/.test(signature);
  if (!signature || isPlaceholderCell(signature) || !signatureLooksValid) {
    push(out, "ERR-DES-002", `接口 ${id || "(空)"} 的签名缺失/占位或无法解析（需 name(...) / 路由形式）。`, ctx);
  }
  for (const [label, names, hint] of [
    ["入参", ["入参", "输入"], "入参"],
    ["出参", ["出参", "输出", "返回"], "出参"],
  ] as const) {
    const value = cellOf(row, [...names]);
    if (!value || isPlaceholderCell(value)) {
      push(out, "ERR-DES-002", `接口 ${id || "(空)"} 缺少${label}（不能为空/占位/${hint}）。`, ctx);
    }
  }
  const errorCodes = cellOf(row, ["错误码"]);
  const errorModel = findCell(row, ["错误模型"]).value;
  if (!errorCodes) {
    if (!/^无错误分支\s*[:：]\s*.{4,}/.test(errorModel)) {
      push(out, "ERR-DES-002", `接口 ${id || "(空)"} 缺少错误码（纯函数无错误须在错误模型写「无错误分支：<理由>」）。`, ctx);
    }
  } else if (/^无$/.test(errorCodes)) {
    if (!/^无错误分支\s*[:：]\s*\S{4,}/.test(errorModel)) {
      push(out, "ERR-DES-002", `接口 ${id || "(空)"} 错误码写「无」但错误模型未写「无错误分支：<理由>」。`, ctx);
    }
  } else if (isPlaceholderCell(errorCodes)) {
    push(out, "ERR-DES-002", `接口 ${id || "(空)"} 错误码为占位内容。`, ctx);
  }
  // New columns: enforced requires them; legacy validates them only when present.
  const fieldColumns: Array<[string, string[], RegExp]> = [
    ["可见性", ["可见性"], /^(公开|内部)$/],
    ["调用方式/承载", ["调用方式/承载", "调用方式", "承载"], /^[\w-]+(?:\s*[/（(].*)?$/],
  ];
  for (const [label, names, pattern] of fieldColumns) {
    const present = Object.keys(row).some((key) => names.some((name) => key.includes(name)));
    const value = findCell(row, names).value;
    if (!present) {
      if (ctx.mode === "enforced") {
        push(out, "ERR-DES-002", `接口设计缺少列「${label}」（新需求 v2 必填）。`, ctx);
      }
      continue;
    }
    if (!value || !pattern.test(value)) {
      push(out, "ERR-DES-002", `接口 ${id || "(空)"} 的「${label}」缺失或非法（当前：${value || "(空)"}）。`, ctx);
    }
  }
  const callerColumnPresent = Object.keys(row).some((key) => /调用方|消费端/.test(key));
  if (!callerColumnPresent && ctx.mode === "enforced") {
    push(out, "ERR-DES-002", "接口设计缺少列「调用方/消费端」（新需求 v2 必填）。", ctx);
  } else if (callerColumnPresent) {
    const caller = findCell(row, ["调用方/消费端", "调用方", "消费端"]).value;
    const visible = findCell(row, ["可见性"]).value;
    if (visible === "公开" || !visible) {
      if (!caller || isPlaceholderCell(caller)) {
        push(out, "ERR-DES-002", `接口 ${id || "(空)"} 缺少调用方/消费端。`, ctx);
      }
    }
  }
  return out;
}

function checkCounterexample(
  out: SchemaIssue[],
  code: IssueCode,
  label: string,
  expected: string,
  counter: string,
  hasColumn: boolean,
  ctx: RowContext,
): void {
  if (!hasColumn) {
    if (ctx.mode === "enforced") {
      push(out, code, `${label} 缺少「反证条件」列（新需求 v2 必填）。`, ctx);
    }
    return;
  }
  if (!counter || isPlaceholderCell(counter)) {
    push(out, code, `${label} 缺少反证条件（必须给出可观察的失败输入/状态/错误码）。`, ctx);
    return;
  }
  if (counter === expected) {
    push(out, code, `${label} 的反证条件不能与预期相同。`, ctx);
    return;
  }
  if (!hasObservableAnchor(counter)) {
    push(out, code, `${label} 的反证条件不可判定（需包含可观察锚点与谓词）：${counter}。`, ctx);
  }
}

export function checkWbRow(row: Record<string, string>, ctx: RowContext): SchemaIssue[] {
  const out: SchemaIssue[] = [];
  const id = cellOf(row, ["ID"]).trim();
  const moduleRefs = refsOfKinds(cellOf(row, ["模块"]), ["MOD"]);
  if (moduleRefs.length === 0) {
    push(out, "ERR-DES-003", `白盒用例 ${id || "(空)"} 未关联任何模块 MOD-xxx。`, ctx);
  }
  const cover = cellOf(row, ["覆盖点", "覆盖"]);
  if (!cover || isPlaceholderCell(cover)) {
    push(out, "ERR-DES-003", `白盒用例 ${id || "(空)"} 缺少覆盖点。`, ctx);
  } else if (
    !/(分支|条件|边界|异常|错误|空|非法|超时|重复|并发|正常|成功|失败|throw|return|>=|<=|===|!=|\d|[A-Za-z_][\w.]*\()/.test(
      cover,
    )
  ) {
    push(out, "ERR-DES-003", `白盒用例 ${id || "(空)"} 的覆盖点必须指出分支/条件/边界/异常/错误分支或具体符号。`, ctx);
  }
  const method = cellOf(row, ["方法", "测试方法"]);
  if (!method || isPlaceholderCell(method) || method.length < 2) {
    push(out, "ERR-DES-003", `白盒用例 ${id || "(空)"} 缺少测试方法。`, ctx);
  }
  const expected = cellOf(row, ["预期", "预期结果"]);
  if (!expected || !hasObservableAnchor(expected)) {
    push(out, "ERR-DES-003", `白盒用例 ${id || "(空)"} 的预期不可判定（需可观察锚点+谓词）：${expected || "(空)"}。`, ctx);
  }
  const hasCounterColumn = Object.keys(row).some((key) => key.includes("反证"));
  const counter = findCell(row, ["反证条件", "反证"]).value;
  checkCounterexample(out, "ERR-DES-003", `白盒用例 ${id || "(空)"}`, expected, counter, hasCounterColumn, ctx);
  return out;
}

export function checkDtcRow(row: Record<string, string>, ctx: RowContext): SchemaIssue[] {
  const out: SchemaIssue[] = [];
  const id = cellOf(row, ["ID"]).trim();
  const tpRefs = refsOfKinds(cellOf(row, ["对应TP", "对应 TP", "TP"]), ["TP"]);
  if (tpRefs.length === 0) {
    push(out, "ERR-DES-004", `功能用例 ${id || "(空)"} 未关联任何测试点 TP-xxx。`, ctx);
  }
  const precondition = cellOf(row, ["前置", "前置条件"]);
  if (!precondition) {
    push(out, "ERR-DES-004", `功能用例 ${id || "(空)"} 缺少前置条件（无前置须写「无」）。`, ctx);
  }
  const steps = cellOf(row, ["步骤", "测试步骤"]);
  if (!steps || isPlaceholderCell(steps) || /^无$/.test(steps)) {
    push(out, "ERR-DES-004", `功能用例 ${id || "(空)"} 缺少测试步骤。`, ctx);
  }
  const expected = cellOf(row, ["预期", "预期结果"]);
  if (!expected || !hasObservableAnchor(expected)) {
    push(out, "ERR-DES-004", `功能用例 ${id || "(空)"} 的预期不可判定（需可观察锚点+谓词）：${expected || "(空)"}。`, ctx);
  }
  const hasCounterColumn = Object.keys(row).some((key) => key.includes("反证"));
  const counter = findCell(row, ["反证条件", "反证"]).value;
  checkCounterexample(out, "ERR-DES-004", `功能用例 ${id || "(空)"}`, expected, counter, hasCounterColumn, ctx);
  return out;
}
