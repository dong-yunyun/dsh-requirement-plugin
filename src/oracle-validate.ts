/**
 * Strong-oracle validation (TODO 45): rejects placeholder/vague oracles, requires an observable
 * anchor + predicate for automated oracles, and requires a failure signal for negative/boundary
 * oracles. Heuristic by design; TS-23/TR-08 human review backs it up.
 */
import type { EvidenceMode } from "./test-points.js";

export type OracleKind = "positive" | "negative";
export interface OracleCheck { ok: boolean; errors: string[]; warnings: string[]; }

export const ORACLE_PLACEHOLDER_LEXICON: string[] = [
  "通过", "正常", "正确", "成功", "可用", "工作", "已实现", "完成", "验证", "验证通过",
  "测试通过", "符合预期", "结果正确", "无异常", "无错误", "正常返回", "功能正常", "满足要求",
  "达标", "ok", "okay", "pass", "passed", "success", "works", "working", "done", "tbd", "todo",
  "n/a", "无", "待定", "—", "-", "略", "同上", "见上",
];

export const ORACLE_ANCHOR_PATTERNS: RegExp[] = [
  /\d/,
  /[=<>!±%]|<=|>=|!=|ms\b|px\b/,
  /["'`“”「」][^"'`“”「」]+["'`“”「」]/,
  /(?:src|test|lib|tests)\/[\w./-]+|[\w./-]+\.(?:js|mjs|cjs|ts|tsx|jsx|json|css|html|md|py|go|java|cs|rb|php)\b|\/api\/[\w/.-]+|#[\w-]+|\.[A-Za-z][\w-]+/,
  /\b(?:POST|GET|PUT|DELETE|PATCH)\s+\/[^\s，。]+/,
  /\b(?:REQ|FP|TP|MOD|IF|FIELD|FRAME|UI|WB|DTC|TDP|TC|SUP|NFR|ERR|EV|ESC)-\d{3}\b/,
  /\b(?:TypeError|Error|throw|reject|status\s*[=:]?\s*\d+|HTTP\s*\d{3}|exit\s*[=:]?\s*\d+|true|false|null|undefined|\[\]|\{\})\b/i,
];

export const ORACLE_PREDICATE_PATTERN =
  /返回|抛出|输出|显示|隐藏|渲染|写入|创建|删除|更新|调用|触发|跳转|包含|不包含|不含|存在|不存在|等于|大于|小于|匹配|满足|为|得到|记录|发送|接收|响应|报错|失败|拒绝|接受|退出码|状态为|变为|保持|断言|可见|不可见|可点击|returns|throws|renders|accepts|rejects|equals|contains|visible|hidden/i;

export const ORACLE_FAILURE_SIGNAL_PATTERN =
  /失败|报错|抛|throw|reject|404|400|403|500|不存在|缺失|不可见|未找到|不包含|拒绝|无效|非法|error|exit\s*[=:]?\s*[1-9]|不通过|count=0/i;

function normalize(text: string): string {
  return text
    .replace(/[\s\u3000]+/g, " ")
    .replace(/[，。；：！？（）【】「」“”]/g, (ch) => ({ "，": ",", "。": ".", "；": ";", "：": ":", "！": "!", "？": "?", "（": "(", "）": ")", "【": "[", "】": "]", "「": "\"", "」": "\"", "“": "\"", "”": "\"" })[ch] ?? ch)
    .replace(/[*_`~]/g, "")
    .trim();
}

/**
 * Weak-oracle heuristics (TODO 63 / I8, partial adoption): warning-level only. `expect(true)` /
 * `assert(true)` are flagged as constant-true assertions; call-only / existence-only / truthy-only
 * checks without a business expectation are surfaced for human TR-10/CR-19 review.
 */
export const WEAK_ORACLE_RULES: Array<{ id: string; label: string; pattern: RegExp }> = [
  { id: "constant-true", label: "恒真断言 expect(true)/assert(true)", pattern: /\b(?:expect|assert)\s*\(\s*true\s*\)/i },
  { id: "call-only", label: "只检查被调用（toHaveBeenCalled / toBeCalled）无结果断言", pattern: /toHaveBeenCalled|toBeCalled\b|spyOn\([^)]*\)\s*;?\s*(?:expect\([^)]*\)\.)?toHaveBeenCalled/i },
  { id: "truthy-only", label: "只检查 truthy/defined（toBeTruthy/toBeDefined）", pattern: /\.(?:toBeTruthy|toBeDefined)\s*\(/i },
  { id: "exists-only", label: "只检查文件存在（existsSync/access）无内容断言", pattern: /\b(?:existsSync|fs\.existsSync|access)\s*\(/i },
  { id: "constructor-only", label: "只检查构造/类型（toBeInstanceOf/typeof）", pattern: /\.toBeInstanceOf\s*\(|\btypeof\s+[^=!]+\s*===?\s*["']object["']/i },
  { id: "no-assert", label: "只执行断言占位（assert.ok(true)）", pattern: /\bassert\.(?:ok|equal)\s*\(\s*true\s*(?:,\s*true)?\s*\)/i },
];

export function weakOracleSignals(text: string): string[] {
  const value = String(text ?? "");
  const signals: string[] = [];
  for (const rule of WEAK_ORACLE_RULES) {
    if (rule.pattern.test(value)) signals.push(`${rule.id}（${rule.label}）`);
  }
  return signals;
}

export function isPlaceholderOracle(text: string): boolean {
  const normalized = normalize(text).toLowerCase();
  if (!normalized) return true;
  const stripped = normalized.replace(/[\s.,;:/\\|!?()\[\]{}"'-]+/g, "");
  if (!stripped) return true;
  const lexicon = ORACLE_PLACEHOLDER_LEXICON.map((word) => word.toLowerCase().replace(/\s+/g, ""));
  if (lexicon.includes(stripped)) return true;
  // lexicon words joined by separators (e.g. "通过、正常")
  const parts = normalized
    .split(/[、/,;，；\s]+/)
    .map((part) => part.replace(/[.?!]/g, ""))
    .filter(Boolean);
  if (parts.length > 0 && parts.every((part) => lexicon.includes(part.toLowerCase()))) return true;
  return false;
}

export function hasConcreteAnchor(text: string): boolean {
  return ORACLE_ANCHOR_PATTERNS.some((pattern) => pattern.test(text));
}

export function validateOracle(
  text: string,
  options: { kind: OracleKind; evidenceMode: EvidenceMode; label: string },
): OracleCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const label = options.label;
  const raw = (text ?? "").trim();
  const normalized = normalize(raw);
  if (!normalized) {
    return { ok: false, errors: [`[ERR-TEST-064] ${label} 为空：必须写明可观察的判定结果。`], warnings };
  }
  if (isPlaceholderOracle(raw)) {
    return {
      ok: false,
      errors: [`[ERR-TEST-064] ${label} 为占位/空泛表达（当前：${raw}）；请写具体可观察结果（如返回值/错误码/元素/文件/状态）。`],
      warnings,
    };
  }
  if (options.evidenceMode === "manual" || options.evidenceMode === "review") {
    const meaningful = raw.replace(/[\s，。；、,.;:：\-_]+/g, "").length;
    if (!/(观察|走查|检查|截图|人工|评审|复核|记录|确认)/.test(raw) || meaningful < 8) {
      errors.push(`[ERR-TEST-064] ${label}（${options.evidenceMode}）必须写清观察流程与判定标准（含 观察/走查/检查/截图/人工/评审/复核/记录/确认 之一，且 ≥8 有效字符）。`);
    } else if (!hasConcreteAnchor(raw)) {
      warnings.push(`${label}（人工/评审证据）缺少可观察锚点，建议写明观察对象与判定标准以便评审复核。`);
    }
  } else {
    if (!hasConcreteAnchor(raw) || !ORACLE_PREDICATE_PATTERN.test(raw)) {
      errors.push(`[ERR-TEST-064] ${label} 缺少可观察判定：请写具体值/状态/元素/路由/文件/行为/错误码/边界条件之一（当前：${raw}）。`);
    }
  }
  if (options.kind === "negative" && !ORACLE_FAILURE_SIGNAL_PATTERN.test(raw)) {
    errors.push(`[ERR-TEST-064] ${label} 必须写清实现缺失或非法输入时的失败信号（断言会失败/抛错/返回错误码）。`);
  }
  // weak-oracle warnings (non-blocking, for TS-23/TR-08 review)
  if (/(存在|存在性|文件)/.test(raw) && !/(返回|输出|显示|渲染|写入|抛出|包含|等于|大于|小于|调用|断言)/.test(raw)) {
    warnings.push(`${label} 仅断言文件存在，强度偏弱，需评审确认（建议补充行为断言）。`);
  }
  if (/(内部函数|实现细节|调用次数|源码包含|grep)/.test(raw)) {
    warnings.push(`${label} 断言实现细节，需评审确认（应断言可观察行为而非实现内部）。`);
  }
  if (/(调用了|called)/i.test(raw) && !/(返回|输出|显示|渲染|写入|抛出|包含|等于|大于|小于|状态)/.test(raw)) {
    warnings.push(`${label} 仅断言调用，强度偏弱，需评审确认。`);
  }
  // TODO 63 / I8: heuristic weak-oracle signals (warning only; TR-10/CR-19 human review backs it up).
  for (const signal of weakOracleSignals(raw)) {
    if (/constant-true|no-assert/.test(signal)) {
      errors.push(`[ERR-TEST-064] ${label} 使用恒真断言（${signal}）：必须断言可观察业务结果。`);
    } else {
      warnings.push(`${label} 弱 oracle 信号：${signal}；请补充业务结果断言或说明为何足够（TR-10/CR-19）。`);
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}
