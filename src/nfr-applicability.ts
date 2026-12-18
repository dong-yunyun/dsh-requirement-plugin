/**
 * NFR applicability challenge (TODO 50 / H3): 16-category applicability review table, requirement
 * feature precheck, independent reviewer challenge question bank, zero-applicability evaluation and
 * state binding helpers. Single source for all NFR applicability rules; legacy states are untouched.
 */
import { NFR_CATEGORIES } from "./constants.js";
import type {
  NfrApplicabilityConfirmation,
  NfrApplicabilityDecision,
  NfrApplicabilityMetricRow,
  NfrApplicabilityRecord,
  NfrApplicabilityRow,
  NfrChallengeProfile,
  NfrChallengeRecord,
  NfrEvidenceMode,
  NfrPrecheckResult,
  NfrPrecheckTrigger,
  NfrPriority,
  RequirementState,
  Role,
  Stage,
} from "./types.js";
import {
  findSection,
  normalizeTitle,
  nowIso,
  parseAllTables,
  parseFirstTable,
  parseSections,
  readText,
  sha256,
  tableCell,
} from "./util.js";
import { readArtifact } from "./store.js";
import { executionMode } from "./util.js";
import { nfrRefsFor } from "./nfr-registry.js";

export const NFR_PRIORITIES: NfrPriority[] = ["release-blocker", "required", "observational"];
export const NFR_EVIDENCE_MODES: NfrEvidenceMode[] = ["automated", "review"];
export const NFR_APPLICABILITY_COLUMNS = [
  "类别",
  "适用性",
  "影响面与依据",
  "依据引用",
  "反证/再评估触发条件",
  "优先级(适用时)",
];

export const NFR_TEXT_PLACEHOLDER =
  /^(无|暂无|不需要|不涉及|待定|待确认|再议|未定|视情况|看情况|tbd|todo|n\/?a|none|-|—|–|…|不适用|同上|见上|略)$/i;
const NFR_TEXT_VAGUE =
  /^(无|暂无|不需要|不涉及|待定|待确认|视情况|看情况|应该没有|一般不需要|基本没有|无需考虑)(?:[。.，,；;：:\s]|$)/;

export function isMeaningfulNfrText(text: string | undefined, min = 8): boolean {
  const raw = (text ?? "").trim();
  if (!raw) return false;
  if (NFR_TEXT_PLACEHOLDER.test(raw) || NFR_TEXT_VAGUE.test(raw)) return false;
  const effective = raw.replace(/[\s，。；、,.;:：\-_—–()（）[\]【】"']/g, "");
  return effective.length >= min;
}

export interface NfrChallengeQuestion {
  id: string;
  question: string;
}

const QUESTION_TEXTS: Record<string, string[]> = {
  "性能/容量": [
    "本需求是否有可量化的响应时间、吞吐量、并发量或内存/磁盘上限？对应的 REQ 或范围外条目是什么？",
    "输入规模放大（如 10 倍数据量、批量或连续调用）时是否仍满足性能要求？有无容量包线或降级点？",
    "目标值、测量口径与阈值归属（单次/每轮/持续）由需求提出人或评审确认了吗，还是设计者自行设定？",
  ],
  "可用性/可靠性": [
    "本需求是否存在失败、超时、重试、断连、崩溃恢复或数据一致性风险？依赖失败时业务是否必须降级或恢复？",
    "是否存在幂等、重复提交、部分失败或进程重启后恢复的要求？失败后数据是否可能损坏或不一致？",
  ],
  可扩展性: [
    "本需求未来是否会持续新增类型、数据源、规则或插件？是否要求预留扩展点或不改核心即可扩展？",
    "容量、并发或使用范围预期增长时，当前结构是否会成为瓶颈？",
  ],
  安全: [
    "本需求是否处理不可信输入、文件/命令/查询/网络数据？是否存在注入、路径穿越、越权、提权或拒绝服务风险？",
    "是否存在权限/角色/认证/授权边界，或需要验证越权反例与攻击场景？",
  ],
  "隐私/数据保护": [
    "本需求是否收集、存储、传输、展示或导出个人信息、账号凭证或其他敏感数据？是否涉及脱敏、最小化、加密或删除？",
    "日志、错误信息、评审材料或缓存中是否会残留敏感数据？",
  ],
  合规: [
    "本需求是否受法律法规、行业标准、合同、审计留痕、数据留存期限或开源许可证约束？",
    "是否需要合规审查、签字或可追溯审计记录？",
  ],
  兼容性: [
    "本需求是否必须兼容既有接口、数据格式、配置文件、运行时/平台版本或旧调用方行为？",
    "变更后旧数据/旧版本/旧调用方是否会被破坏？是否需要版本兼容矩阵或回滚方案？",
  ],
  可维护性: [
    "本需求是否新增或修改代码模块/函数/脚本，是否存在重复实现、职责混杂、反向依赖或超大文件风险？由哪个评审项或结构测试覆盖？",
    "若判不适用，为什么不存在代码结构变更，或者可维护性如何由评审（CR-11/CR-12/CR-13）与结构测试覆盖，而不是仅因没有量化指标？",
  ],
  可测试性: [
    "本需求是否有可观测的输出/行为以形成自动或人工可判定的测试？是否存在无法注入、依赖真实环境或难以复现的验证点？",
    "若判不适用，为什么不存在需要测试的代码/行为，或者可测试性如何由测试设计、结构测试与评审覆盖？",
  ],
  可观测性: [
    "本需求是否需要日志、指标、错误码或告警来定位失败？出错时能否区分原因与定位输入？",
  ],
  "易用性/可访问性": [
    "本需求是否有用户交互界面、命令/API 可用性、错误提示、键盘/读屏或视口/可访问性要求？",
    "目标用户是否依赖操作反馈、默认值、撤销或可访问性标准？",
  ],
  "可移植性/部署": [
    "本需求是否需要跨操作系统/运行时/硬件部署，或包含安装、升级、迁移、回滚、容器/脚本部署步骤？",
    "是否存在构建/运行环境差异（网络、依赖、权限）需要覆盖？",
  ],
  "本地化/国际化": [
    "本需求是否面向多语言/多地区用户，涉及文本外部化、日期/时间/时区/数字/货币格式或翻译？",
  ],
  "数据保留/备份": [
    "本需求是否产生需要保留、归档、备份、恢复或定期清理的数据？保留期限与删除方式是什么？",
  ],
  "成本/资源": [
    "本需求是否产生云资源、第三方 API 调用、配额、许可或持续运行成本？是否需要约束成本？",
  ],
  "运维/可操作性": [
    "本需求是否需要值班/运维操作、配置管理、告警处置、灰度/回滚或运行手册？上线后如何监控与恢复？",
  ],
};

export const NFR_CHALLENGE_QUESTIONS: Record<string, NfrChallengeQuestion[]> = Object.fromEntries(
  NFR_CATEGORIES.map((category, index) => [
    category,
    (QUESTION_TEXTS[category] ?? []).map((question, qIndex) => ({
      id: `NFRQ-${String(index + 1).padStart(2, "0")}-${qIndex + 1}`,
      question,
    })),
  ]),
);

function normalizeQuestion(text: string): string {
  return (text ?? "")
    .replace(/\s+/g, "")
    .replace(/[，。；：！？、（）【】「」“”"'`]/g, "");
}

// --------------------------------------------------------------------------------------- parsing

export interface NfrApplicabilityCheckContext {
  kind: "clarification" | "simple-design";
  mode: "standard" | "simple";
  requirements: string[];
  precheck?: NfrPrecheckResult;
}

export interface ParsedNfrModel {
  rows: NfrApplicabilityRow[];
  metrics: NfrApplicabilityMetricRow[];
  zeroDeclared: boolean;
  tableFound: boolean;
}

const NFR_SECTION_NAMES: Record<string, string[]> = {
  clarification: ["非功能指标", "非功能约束", "非功能需求"],
  "simple-design": ["NFR 与设计响应", "NFR 指标与设计响应", "NFR 分析"],
};

function splitRefs(cellText: string): string[] {
  return (cellText ?? "")
    .split(/[；;、,，]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function basisRefsValid(refs: string[], requirements: string[]): string[] {
  const errors: string[] = [];
  if (!refs || refs.length === 0) {
    errors.push("缺少依据引用（至少一条可核查引用，如 REQ-001 / §章节 / 技术栈 / 范围外）。");
    return errors;
  }
  for (const ref of refs) {
    if (ref.length < 2 || NFR_TEXT_PLACEHOLDER.test(ref)) {
      errors.push(`依据引用「${ref}」为占位或过短。`);
      continue;
    }
    const reqIds = [...ref.matchAll(/\bREQ-\d{3}\b/g)].map((match) => match[0]);
    for (const reqId of reqIds) {
      if (!requirements.includes(reqId)) errors.push(`依据引用 ${reqId} 不是当前需求的 REQ。`);
    }
    const angIds = [...ref.matchAll(/\bANG-(\d{2})\b/g)].map((match) => Number(match[1]));
    for (const ang of angIds) {
      if (ang < 1 || ang > 14) errors.push(`依据引用 ANG-${String(ang).padStart(2, "0")} 超出 ANG-01..14。`);
    }
    const checkable =
      /REQ-\d{3}|ANG-\d{2}|§|#|file:|范围外|不做|技术栈|运行方式|运行环境|非界面|无状态|纯函数|本地|离线|CLI|脚本|权限|数据|接口|构建|单测|提出人确认|澄清|评审确认|评审核认|基准|REQ|§/;
    if (!checkable.test(ref)) {
      errors.push(`依据引用「${ref}」不可核查（需引用 REQ/ANG/§章节/范围外/技术栈/运行方式/设计文件/确认来源等）。`);
    }
  }
  return errors;
}

function findNfrBody(markdown: string, kind: string): string | undefined {
  const section = findSection(markdown, NFR_SECTION_NAMES[kind] ?? NFR_SECTION_NAMES.clarification);
  return section?.body;
}

export function parseNfrApplicabilityModel(
  markdown: string,
  kind: "clarification" | "simple-design",
): ParsedNfrModel {
  const body = findNfrBody(markdown, kind);
  if (!body) return { rows: [], metrics: [], zeroDeclared: false, tableFound: false };
  const tables = parseAllTables(body);
  const applicabilityTable = tables.find((table) => {
    const headers = table.headers.map((header) => normalizeTitle(header));
    return (
      headers.some((header) => header.includes("适用性")) &&
      headers.some((header) => header.includes("反证") || header.includes("触发"))
    );
  });
  const metricTable = tables.find((table) => {
    const headers = table.headers.map((header) => normalizeTitle(header));
    return (
      headers.some((header) => header.includes("指标")) &&
      headers.some((header) => header.includes("测量方法")) &&
      !headers.some((header) => header.includes("适用性"))
    );
  });
  const rows: NfrApplicabilityRow[] = [];
  if (applicabilityTable) {
    for (const row of applicabilityTable.rows) {
      const category = tableCell(row, "类别").trim();
      if (!category) continue;
      const rawStatus = tableCell(row, "适用性").trim().toLowerCase();
      const status: NfrApplicabilityRow["status"] = /^(适用|applicable)$/.test(rawStatus)
        ? "applicable"
        : /^(不适用|inapplicable)$/.test(rawStatus)
          ? "inapplicable"
          : (rawStatus as NfrApplicabilityRow["status"]);
      const impact =
        tableCell(row, "影响面与依据").trim() ||
        tableCell(row, "影响面").trim() ||
        tableCell(row, "适用性/理由").trim();
      const refs = splitRefs(tableCell(row, "依据引用").trim());
      const trigger = tableCell(row, "反证/再评估触发条件").trim() || tableCell(row, "反证触发条件").trim() || tableCell(row, "反证").trim();
      const priority = tableCell(row, "优先级(适用时)").trim() || tableCell(row, "优先级").trim() || tableCell(row, "优先级（适用时）").trim();
      rows.push({
        category,
        status,
        impactSurface: impact,
        basisRefs: refs,
        rationale: impact,
        falsificationTrigger: trigger && !/^(—|-)$/.test(trigger) ? trigger : undefined,
        priority: priority && !/^(—|-|无)$/.test(priority) ? (priority as NfrPriority) : undefined,
      });
    }
  }
  const metrics: NfrApplicabilityMetricRow[] = [];
  if (metricTable) {
    for (const row of metricTable.rows) {
      const category = tableCell(row, "类别").trim();
      const indicator = tableCell(row, "指标").trim();
      if (!category && !indicator) continue;
      const evidenceModeRaw = (tableCell(row, "证据模式").trim() || "automated").toLowerCase();
      const nfrId = tableCell(row, "NFR-ID").trim() || tableCell(row, "NFR").trim();
      metrics.push({
        category,
        indicator,
        targetValue: tableCell(row, "目标值").trim(),
        measureMethod: tableCell(row, "测量方法").trim(),
        designMeasure: tableCell(row, "设计措施").trim() || tableCell(row, "设计响应").trim() || undefined,
        evidenceMode: (/review|评审/.test(evidenceModeRaw) ? "review" : evidenceModeRaw as NfrEvidenceMode),
        basisRefs: splitRefs(tableCell(row, "依据引用").trim()),
        ...(nfrId ? { nfrId } : {}),
      });
    }
  }
  const zeroDeclared = /零适用/.test(body);
  return { rows, metrics, zeroDeclared, tableFound: Boolean(applicabilityTable) };
}

// ---------------------------------------------------------------------------------------- precheck

interface FeatureSpec {
  feature: string;
  label: string;
  pattern: RegExp;
  presumedCategories: string[];
  refutation: RegExp;
}

export const NFR_PRECHECK_FEATURES: FeatureSpec[] = [
  { feature: "FEAT-UI", label: "界面/前端", pattern: /界面类需求\s*[:：]\s*是|前端|GUI|页面|界面|浏览器|DOM|CSS|视口|UI-\d{3}/, presumedCategories: ["易用性/可访问性", "兼容性", "性能/容量"], refutation: /非界面|无界面|不做界面|纯\s*(CLI|命令行|脚本|库)|无前端/ },
  { feature: "FEAT-NET", label: "外部接口/网络", pattern: /外部接口|外部服务|第三方|HTTP|HTTPS|REST|WebSocket|网络请求|远程调用|API|SLA/, presumedCategories: ["可用性/可靠性", "安全", "兼容性", "性能/容量", "可观测性"], refutation: /无外部接口|不联网|离线|仅本地|纯函数|不经网络|无网络/ },
  { feature: "FEAT-PERSIST", label: "持久化/存储", pattern: /数据库|持久化|写入文件|落盘|本地存储|缓存|保存状态|SQLite|JSON 文件/, presumedCategories: ["可用性/可靠性", "数据保留/备份", "性能/容量", "隐私/数据保护"], refutation: /无持久化|不落盘|不写文件|纯内存|仅临时文件|无状态/ },
  { feature: "FEAT-PRIVACY", label: "隐私/敏感数据", pattern: /个人|隐私|账号|密码|凭证|token|敏感|脱敏|加密|身份证|手机号|邮箱|生物特征|日志.*用户/, presumedCategories: ["隐私/数据保护", "安全", "合规"], refutation: /无个人|不含个人|无敏感|不采集|匿名|不落日志/ },
  { feature: "FEAT-SEC", label: "安全/权限", pattern: /权限|角色|鉴权|认证|登录|越权|注入|上传|下载|路径穿越|执行外部命令|不可信输入|输入校验/, presumedCategories: ["安全", "隐私/数据保护"], refutation: /无权限|无鉴权|可信输入|不处理不可信|无外部输入|纯常量输入/ },
  { feature: "FEAT-CONCURRENCY", label: "并发/定时/异步", pattern: /并发|并行|异步|定时|队列|重试|锁|多进程|多线程|会话|断线|重连|顺序|幂等|定时器/, presumedCategories: ["可用性/可靠性", "性能/容量", "可扩展性"], refutation: /单线程|无并发|单进程|不涉及并发|同步顺序|无会话/ },
  { feature: "FEAT-AVAIL", label: "失败/恢复", pattern: /失败|重试|超时|降级|恢复|回滚|崩溃|幂等|一致性|容错|断连/, presumedCategories: ["可用性/可靠性"], refutation: /无故障|无重试|无外部依赖|纯计算|不会失败/ },
  { feature: "FEAT-SCALE", label: "可扩展性", pattern: /插件|扩展点|新类型|多数据源|规则引擎|可配置|未来.*扩展/, presumedCategories: ["可扩展性"], refutation: /无扩展|单场景|固定类型|不新增类型/ },
  { feature: "FEAT-COMPAT", label: "兼容性", pattern: /兼容|旧版本|旧数据|旧接口|迁移|向后兼容|运行时版本|平台|操作系统/, presumedCategories: ["兼容性", "可移植性/部署"], refutation: /不兼容旧|无旧版本|全新|无迁移|单一平台固定/ },
  { feature: "FEAT-DEPLOY", label: "部署/多环境", pattern: /部署|安装|打包|容器|Docker|CI|多环境|发布|升级|回滚|构建脚本|可执行文件/, presumedCategories: ["可移植性/部署", "兼容性", "运维/可操作性"], refutation: /单机|本地运行|无部署|不打包|无多环境/ },
  { feature: "FEAT-I18N", label: "本地化/国际化", pattern: /多语言|国际化|i18n|本地化|时区|地区|翻译|货币/, presumedCategories: ["本地化/国际化", "兼容性"], refutation: /单语言|仅中文|不涉及多语言/ },
  { feature: "FEAT-REG", label: "合规", pattern: /合规|法规|监管|审计|留痕|许可证|License|保留期|等保|合同/, presumedCategories: ["合规", "数据保留/备份"], refutation: /无合规|不涉及合规|无监管|无审计/ },
  { feature: "FEAT-COST", label: "成本/资源", pattern: /成本|费用|计费|配额|云资源|内存|磁盘|资源上限|大规模|调用次数/, presumedCategories: ["成本/资源", "性能/容量"], refutation: /无额外成本|免费|本地|无云|无配额/ },
  { feature: "FEAT-OPS", label: "运维/可观测", pattern: /服务|守护|后台任务|监控|告警|日志|指标|运维|值班|健康检查/, presumedCategories: ["可观测性", "运维/可操作性", "可用性/可靠性"], refutation: /无服务|本地工具|无运维|无告警|无日志/ },
  { feature: "FEAT-DATA", label: "数据导入导出/批量", pattern: /导入|导出|批量|批处理|数据量|放大|全量|增量/, presumedCategories: ["性能/容量", "数据保留/备份", "隐私/数据保护"], refutation: /无批量|不导入|不导出|单条/ },
  { feature: "FEAT-CODE", label: "代码/结构变更", pattern: /模块|函数|类|脚本|接口|实现|重构|文件/, presumedCategories: ["可维护性", "可测试性"], refutation: /无代码|纯文档|仅配置|不涉及代码|评审|结构测试|静态检查|代码评审|CR-11|CR-12|CR-13/ },
];

const NEGATION_LINE = /不涉及|无需|不做|不支持|不会|非界面|不含|没有|排除|不提供|不引用|不处理|不采集|不联网|不落盘|无持久化|不接|不申请|不承诺|不编造|不新增|不使用|不依赖|不适用/;
const IGNORED_SECTION =
  /范围外|不做|非目标|范围框定|非功能指标|非功能约束|非功能需求|NFR 与设计响应|NFR 指标与设计响应|NFR 分析/;

function scanText(text: string): string[] {
  if (!text) return [];
  const sections = parseSections(text);
  const kept: string[] = [];
  if (sections.length === 0) kept.push(text);
  for (const section of sections) {
    if (IGNORED_SECTION.test(section.title)) continue;
    kept.push(section.body);
  }
  const rawLines = kept
    .join("\n")
    .replace(/```[\s\S]*?```/g, (match) => match.replace(/[^\n]/g, " "))
    .split("\n");
  const lines: string[] = [];
  for (let index = 0; index < rawLines.length; index += 1) {
    const line = rawLines[index];
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("#")) continue;
    if (/^\|?\s*:?-{2,}/.test(trimmed)) continue;
    // Skip markdown table header rows (a pipe row immediately followed by a separator row).
    if (trimmed.startsWith("|")) {
      const next = rawLines[index + 1]?.trim() ?? "";
      if (/^\|?\s*:?-{2,}/.test(next)) continue;
    }
    lines.push(line);
  }
  return lines;
}

export interface NfrPrecheckInput {
  requirementMarkdown: string;
  clarificationMarkdown?: string;
  simpleDesignMarkdown?: string;
  designP1Markdown?: string;
  designP2Markdown?: string;
  designEntries?: { kinds: string[]; ids: string[] };
}

export function nfrApplicabilityPrecheck(input: NfrPrecheckInput): NfrPrecheckResult {
  const sources: Array<{ name: string; text: string }> = [
    { name: "requirement.md", text: input.requirementMarkdown ?? "" },
    { name: "clarification.md", text: input.clarificationMarkdown ?? "" },
    { name: "design-simple.md", text: input.simpleDesignMarkdown ?? "" },
    { name: "design-p1.md", text: input.designP1Markdown ?? "" },
    { name: "design-p2.md", text: input.designP2Markdown ?? "" },
  ].filter((source) => source.text.trim().length > 0);
  const triggers: NfrPrecheckTrigger[] = [];
  const ignoredSignals: Array<{ feature: string; reason: string }> = [];
  const allText = sources.map((source) => source.text).join("\n");
  const pureDoc = /纯文档|仅配置|不涉及代码/.test(allText);
  for (const spec of NFR_PRECHECK_FEATURES) {
    if (spec.feature === "FEAT-CODE") {
      if (pureDoc) continue;
      // normal/hotfix requirements touch code by default
      triggers.push({
        feature: spec.feature,
        label: spec.label,
        source: "requirement.md",
        strength: "structured",
        presumedCategories: [...spec.presumedCategories],
        evidence: "需求默认涉及代码/结构变更（normal/hotfix）",
      });
      continue;
    }
    let hit: { source: string; line: string } | undefined;
    let ignored = false;
    for (const source of sources) {
      // structured UI declaration / UI entries handled by the pattern (UI-\d{3}, 界面类需求：是)
      for (const line of scanText(source.text)) {
        if (!spec.pattern.test(line)) continue;
        if (spec.feature === "FEAT-UI" && /界面类需求\s*[:：]\s*是/.test(line)) {
          hit = { source: source.name, line };
          break;
        }
        if (NEGATION_LINE.test(line)) {
          ignored = true;
          continue;
        }
        hit = { source: source.name, line };
        break;
      }
      if (hit) break;
    }
    if (input.designEntries?.kinds?.length) {
      const structuredKinds: Record<string, string[]> = {
        "FEAT-NET": ["IF", "FIELD", "FRAME"],
        "FEAT-PERSIST": ["MOD"],
        "FEAT-UI": ["UI"],
      };
      const kinds = structuredKinds[spec.feature];
      if (kinds && input.designEntries.kinds.some((kind) => kinds.includes(kind))) {
        hit = { source: "design-registry", line: `设计注册表包含 ${kinds.join("/")} 条目` };
      }
    }
    if (hit) {
      triggers.push({
        feature: spec.feature,
        label: spec.label,
        source: hit.source,
        strength: hit.source === "design-registry" ? "structured" : "keyword",
        presumedCategories: [...spec.presumedCategories],
        evidence: hit.line.trim().slice(0, 160),
      });
    } else if (ignored) {
      ignoredSignals.push({ feature: spec.feature, reason: "仅出现在否定/排除语境或范围外章节" });
    }
  }
  const presumedCategories = [...new Set(triggers.flatMap((trigger) => trigger.presumedCategories))];
  return { triggers, presumedCategories, ignoredSignals };
}

export function precheckHitAddressed(row: NfrApplicabilityRow, trigger: NfrPrecheckTrigger): boolean {
  const spec = NFR_PRECHECK_FEATURES.find((item) => item.feature === trigger.feature);
  if (!spec) return false;
  const text = `${row.impactSurface ?? ""} ${row.rationale ?? ""} ${(row.basisRefs ?? []).join(" ")}`;
  return spec.refutation.test(text);
}

// -------------------------------------------------------------------------------------- checking

export interface NfrValidationResult {
  errors: string[];
  warnings: string[];
}

function checkStatusValue(status: string): boolean {
  return status === "applicable" || status === "inapplicable";
}

export function checkNfrApplicability(
  markdown: string,
  context: NfrApplicabilityCheckContext,
): { validation: NfrValidationResult; decision: NfrApplicabilityDecision } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const mode = context.mode;
  const simple = context.kind === "simple-design";
  const min = simple ? 6 : 8;
  const parsed = parseNfrApplicabilityModel(markdown, context.kind);
  if (!parsed.tableFound) {
    errors.push(
      "[ERR-NFR-001] enforced 下缺少 NFR 适用性审查表（16 类逐类填写；需含 类别|适用性|影响面与依据|依据引用|反证/再评估触发条件|优先级(适用时)）；旧格式单表不再接受。",
    );
    const precheck = context.precheck ?? { triggers: [], presumedCategories: [], ignoredSignals: [] };
    return {
      validation: { errors, warnings },
      decision: {
        mode: "legacy",
        sourceMode: mode,
        rows: [],
        metrics: [],
        challenges: [],
        zeroApplicability: false,
        indicators: [],
        evidenceIndicators: [],
        precheck,
        blockers: errors,
        warnings,
      },
    };
  }
  const body = findNfrBody(markdown, context.kind) ?? "";
  const allTables = parseAllTables(body);
  const metricTable = allTables.find((table) => {
    const headers = table.headers.map((header) => normalizeTitle(header));
    return headers.some((header) => header.includes("指标")) && headers.some((header) => header.includes("测量方法")) && !headers.some((header) => header.includes("适用性"));
  });
  const rowByCategory = new Map<string, NfrApplicabilityRow>();
  for (const row of parsed.rows) {
    if (!(NFR_CATEGORIES as readonly string[]).includes(row.category)) {
      errors.push(`[ERR-NFR-002] 未知 NFR 类别「${row.category}」；必须使用 16 个标准类别名之一。`);
      continue;
    }
    if (rowByCategory.has(row.category)) {
      errors.push(`[ERR-NFR-002] NFR 类别「${row.category}」重复出现（每类恰好一行）。`);
      continue;
    }
    rowByCategory.set(row.category, row);
  }
  const missingCategories = NFR_CATEGORIES.filter((category) => !rowByCategory.has(category));
  if (missingCategories.length > 0) {
    errors.push(`[ERR-NFR-002] NFR 适用性审查表 16 类不齐全，缺少：${missingCategories.join("、")}。`);
  }
  for (const category of NFR_CATEGORIES) {
    const row = rowByCategory.get(category);
    if (!row) continue;
    if (!checkStatusValue(row.status)) {
      errors.push(`[ERR-NFR-003] NFR 类别「${category}」适用性取值非法（必须为 适用 或 不适用）。`);
      continue;
    }
    const refsErrors = basisRefsValid(row.basisRefs ?? [], context.requirements);
    if (refsErrors.length > 0) {
      errors.push(`[ERR-NFR-005] NFR 类别「${category}」依据引用不合规：${refsErrors.join("；")}`);
    }
    if (row.status === "inapplicable") {
      if (!isMeaningfulNfrText(row.impactSurface, min)) {
        errors.push(`[ERR-NFR-004] NFR 类别「${category}」判不适用，但影响面/理由缺失、占位或过短（需 ≥${min} 有效字符）。`);
      }
      if (!isMeaningfulNfrText(row.falsificationTrigger, min)) {
        errors.push(`[ERR-NFR-004] NFR 类别「${category}」判不适用，但缺少反证/再评估触发条件（需 ≥${min} 有效字符，说明出现什么情况必须转为适用）。`);
      }
      if (row.priority) {
        errors.push(`[ERR-NFR-007] NFR 类别「${category}」判不适用，不得填写优先级（当前：${row.priority}）。`);
      }
    } else {
      if (!isMeaningfulNfrText(row.impactSurface, min)) {
        errors.push(`[ERR-NFR-004] NFR 类别「${category}」适用行的影响面/理由缺失、占位或过短。`);
      }
      if (!row.priority || !NFR_PRIORITIES.includes(row.priority as NfrPriority)) {
        errors.push(`[ERR-NFR-007] NFR 类别「${category}」适用行缺少合法优先级（release-blocker/required/observational）。`);
      }
      if (!/REQ-|提出人确认|澄清|评审确认|评审核认|基准/.test((row.basisRefs ?? []).join(" "))) {
        errors.push(`[ERR-NFR-007] NFR 类别「${category}」适用行依据引用未标明阈值/级别的确认来源（REQ/提出人确认/评审确认等），不得由设计者自填。`);
      }
    }
  }
  const applicableCategories = new Set(
    [...rowByCategory.values()].filter((row) => row.status === "applicable").map((row) => row.category),
  );
  const zero = applicableCategories.size === 0 && missingCategories.length === 0 && parsed.rows.length >= 16;
  if (zero) {
    const hasMetricRows = (metricTable?.rows.length ?? 0) > 0;
    if (hasMetricRows) {
      errors.push("[ERR-NFR-006] 零适用 NFR 时指标表不得包含指标行（不得编造指标）。");
    }
    if (!/零适用/.test(body)) {
      errors.push("[ERR-NFR-006] 零适用 NFR 时 NFR 章节必须明确写「零适用（经逐类挑战确认…）」。");
    }
  } else {
    if (applicableCategories.size > 0 && !metricTable) {
      errors.push("[ERR-NFR-006] 存在适用 NFR 类别，但缺少 NFR 指标表（类别|指标|目标值|测量方法|证据模式|依据引用）。");
    }
    if (metricTable) {
      for (const row of parsed.metrics) {
        if (!applicableCategories.has(row.category)) {
          errors.push(`[ERR-NFR-006] 指标行类别「${row.category}」不是适用类别（不适用类别不得列指标）。`);
        }
        if (!isMeaningfulNfrText(row.indicator, 2) || !isMeaningfulNfrText(row.targetValue, 2) || !isMeaningfulNfrText(row.measureMethod, 2)) {
          errors.push(`[ERR-NFR-006] NFR 指标行（${row.category || "空类别"}）缺少指标/目标值/测量方法或为占位。`);
        }
        if (!NFR_EVIDENCE_MODES.includes(row.evidenceMode)) {
          errors.push(`[ERR-NFR-006] NFR 指标行（${row.category || "空类别"}）证据模式非法（automated/review）。`);
        }
        if (simple && !isMeaningfulNfrText(row.designMeasure, 2)) {
          errors.push(`[ERR-NFR-006] 简易设计 NFR 指标行（${row.category || "空类别"}）缺少设计措施。`);
        }
      }
      for (const category of applicableCategories) {
        if (!parsed.metrics.some((row) => row.category === category)) {
          errors.push(`[ERR-NFR-006] 适用 NFR 类别「${category}」缺少指标行（适用行必须至少一条指标）。`);
        }
      }
    }
    for (const row of rowByCategory.values()) {
      if (row.status === "applicable" && !parsed.metrics.some((metric) => metric.category === row.category)) {
        // reported above when metricTable exists; when no metric table, reported above too
      }
    }
  }
  // precheck consistency
  const precheck = context.precheck ?? nfrApplicabilityPrecheck({ requirementMarkdown: markdown });
  for (const trigger of precheck.triggers) {
    for (const category of trigger.presumedCategories) {
      const row = rowByCategory.get(category);
      if (!row || row.status !== "inapplicable") continue;
      if (!precheckHitAddressed(row, trigger)) {
        errors.push(
          `[ERR-NFR-008] 需求特征预检命中 ${trigger.feature}（${trigger.label}，来源 ${trigger.source}），但 NFR 类别「${category}」判不适用且未给机制级反驳理由/依据；请说明该风险面为何客观不存在（示例：${trigger.feature === "FEAT-UI" ? "非界面/无界面/纯 CLI" : trigger.feature === "FEAT-NET" ? "无外部接口/离线/纯函数" : trigger.feature === "FEAT-CODE" ? "无代码/纯文档/评审+结构测试覆盖" : "具体机制级理由"}）。`,
        );
      }
    }
  }
  if (zero) {
    warnings.push("零适用 NFR 不等于跳过 DFX 定性审查（可靠性/性能/安全/可维护性/可测试性/可观测性/兼容性仍需评审与定性设计响应）。");
  }
  const priorityByCategory = new Map(
    [...rowByCategory.values()].map((row) => [row.category, row.priority ?? "P2"]),
  );
  const indicators = [...new Set(parsed.metrics.map((row) => row.indicator).filter(Boolean))];
  const evidenceIndicators = [
    ...new Set(
      parsed.metrics
        .filter((row) => {
          const priority = priorityByCategory.get(row.category);
          return (
            row.evidenceMode === "automated" &&
            (priority === "release-blocker" || priority === "required")
          );
        })
        .map((row) => row.indicator)
        .filter(Boolean),
    ),
  ];
  const decision: NfrApplicabilityDecision = {
    mode: zero ? "zero" : "some",
    sourceMode: mode,
    rows: NFR_CATEGORIES.map((category) => rowByCategory.get(category)).filter(
      (row): row is NfrApplicabilityRow => Boolean(row),
    ),
    metrics: parsed.metrics,
    challenges: [],
    zeroApplicability: zero,
    indicators,
    evidenceIndicators,
    precheck,
    blockers: errors,
    warnings,
  };
  return { validation: { errors, warnings }, decision };
}

// ------------------------------------------------------------------------------------- evaluate

export interface EvaluateNfrApplicabilityInput {
  artifactKind: "clarification" | "simple-design";
  artifactMarkdown: string;
  artifactHash: string;
  artifactVersion: number;
  sourceMode: "standard" | "simple";
  requirements: string[];
  precheck: NfrPrecheckResult;
  challenges: NfrChallengeRecord[];
  reviewerRole?: Role;
  confirmation?: {
    nfrApplicabilityConfirmed?: boolean;
    nfrPriorityConfirmed?: boolean;
  };
  challengeProfile?: NfrChallengeProfile;
}

export interface EvaluateNfrApplicabilityResult {
  decision: NfrApplicabilityDecision;
  record?: NfrApplicabilityRecord;
  errors: string[];
  warnings: string[];
}

function latestChallengesByCategory(challenges: NfrChallengeRecord[]): Map<string, NfrChallengeRecord> {
  const map = new Map<string, NfrChallengeRecord>();
  for (const challenge of challenges) {
    const existing = map.get(challenge.category);
    if (!existing || challenge.challengedAt >= existing.challengedAt) map.set(challenge.category, challenge);
  }
  return map;
}

function challengeQuestionMatches(category: string, question: string, questionId?: string): boolean {
  const bank = NFR_CHALLENGE_QUESTIONS[category] ?? [];
  const normalized = normalizeQuestion(question);
  const hit = bank.find((item) => normalizeQuestion(item.question) === normalized);
  if (!hit) return false;
  if (questionId && questionId !== hit.id) return false;
  return true;
}

export function evaluateNfrApplicability(
  input: EvaluateNfrApplicabilityInput,
): EvaluateNfrApplicabilityResult {
  const checked = checkNfrApplicability(input.artifactMarkdown, {
    kind: input.artifactKind,
    mode: input.sourceMode,
    requirements: input.requirements,
    precheck: input.precheck,
  });
  const errors = [...checked.validation.errors];
  const warnings = [...checked.validation.warnings];
  const decision = checked.decision;
  if (errors.length > 0 || decision.mode === "legacy") {
    return { decision, errors, warnings };
  }
  const min = input.sourceMode === "simple" ? 6 : 8;
  const reviewer = input.reviewerRole;
  if (reviewer !== "req-quality-reviewer") {
    errors.push("[ERR-REV-030] NFR 挑战/确认只能由澄清评审/简易评审的必需评审人 req-quality-reviewer 提交（作者/主控自确认无效）。");
  }
  const latest = latestChallengesByCategory(input.challenges);
  for (const challenge of input.challenges) {
    if (!(NFR_CATEGORIES as readonly string[]).includes(challenge.category)) {
      errors.push(`[ERR-NFR-010] 挑战记录类别非法：「${challenge.category}」。`);
      continue;
    }
    if (!challengeQuestionMatches(challenge.category, challenge.question, challenge.questionId)) {
      errors.push(`[ERR-NFR-010] 挑战记录问题不属于类别「${challenge.category}」的问句库（问题：${challenge.question}）。`);
    }
    if (!isMeaningfulNfrText(challenge.answer, min)) {
      errors.push(`[ERR-NFR-010] 类别「${challenge.category}」的挑战答辩缺失、占位或过短（需 ≥${min} 有效字符）。`);
    }
    if (!isMeaningfulNfrText(challenge.reason, min)) {
      errors.push(`[ERR-NFR-010] 类别「${challenge.category}」的裁定理由缺失、占位或过短（需 ≥${min} 有效字符）。`);
    }
    if (challenge.verdict !== "upheld" && challenge.verdict !== "overturned") {
      errors.push(`[ERR-NFR-010] 类别「${challenge.category}」的裁定必须为 upheld 或 overturned。`);
    }
    if (challenge.artifactHash !== input.artifactHash) {
      errors.push(`[ERR-NFR-011] 类别「${challenge.category}」的挑战记录绑定的交付件哈希不是当前哈希。`);
    }
    if (challenge.challengedBy !== reviewer) {
      errors.push(`[ERR-NFR-010] 类别「${challenge.category}」的挑战人必须是当前必需评审人 ${reviewer ?? "(无)"}。`);
    }
  }
  const rowByCategory = new Map(decision.rows.map((row) => [row.category, row]));
  for (const row of decision.rows) {
    if (row.status !== "inapplicable") continue;
    const challenges = latest.get(row.category);
    if (!challenges) {
      errors.push(
        decision.mode === "zero"
          ? `[ERR-NFR-009] 零适用结论不成立：类别「${row.category}」缺少评审挑战记录。`
          : `[ERR-NFR-009] 类别「${row.category}」判不适用，但缺少评审挑战记录（需至少一条 upheld）。`,
      );
      continue;
    }
    if (challenges.verdict === "overturned") {
      errors.push(`[ERR-NFR-009] 类别「${row.category}」挑战被推翻（overturned）：必须改为适用并补 NFR 指标后重新提交/确认。`);
    }
  }
  if (decision.mode === "zero") {
    for (const category of NFR_CATEGORIES) {
      const row = rowByCategory.get(category);
      if (row && row.status === "inapplicable" && !latest.has(category)) {
        errors.push(`[ERR-NFR-009] 零适用结论要求全部 16 类逐类挑战 upheld，缺少类别「${category}」。`);
      }
    }
    if (input.confirmation?.nfrApplicabilityConfirmed !== true) {
      errors.push("[ERR-NFR-009] 零适用结论要求评审人显式确认（nfrApplicabilityConfirmed=true）。");
    }
  } else if (input.confirmation?.nfrPriorityConfirmed !== true) {
    errors.push("[ERR-NFR-007] 存在适用 NFR 时，评审批准须显式确认阈值与优先级（nfrPriorityConfirmed=true）。");
  }
  if (errors.length > 0 || !reviewer) {
    return { decision, errors, warnings };
  }
  const challengeSnapshots = [...latest.values()];
  const rows: NfrApplicabilityRow[] = decision.rows.map((row) => {
    const challenge = latest.get(row.category);
    return challenge
      ? {
          ...row,
          challenge: {
            verdict: challenge.verdict,
            questionId: challenge.questionId,
            question: challenge.question,
            answer: challenge.answer,
            reason: challenge.reason,
            challengedBy: challenge.challengedBy,
            challengedAt: challenge.challengedAt,
          },
        }
      : row;
  });
  const confirmedAt = nowIso();
  const confirmation: NfrApplicabilityConfirmation = {
    confirmedBy: reviewer,
    confirmedAt,
    artifactKind: input.artifactKind,
    artifactHash: input.artifactHash,
    artifactVersion: input.artifactVersion,
    schemaVersion: 1,
    mode: decision.mode,
    applicabilityConfirmed: true,
    priorityConfirmed: decision.mode === "some" ? true : false,
  };
  const record: NfrApplicabilityRecord = {
    schemaVersion: 1,
    sourceMode: input.sourceMode,
    artifactKind: input.artifactKind,
    artifactHash: input.artifactHash,
    artifactVersion: input.artifactVersion,
    mode: decision.mode,
    challengeProfile: input.challengeProfile ?? "full",
    rows,
    metrics: decision.metrics,
    precheck: input.precheck,
    challenges: challengeSnapshots,
    confirmation,
    status: "confirmed",
    confirmedAt,
  };
  return { decision: { ...decision, rows, challenges: challengeSnapshots }, record, errors, warnings };
}

// ----------------------------------------------------------------------- submission validation

export function validateNfrChallenges(input: {
  stage: Stage;
  reviewer: Role;
  requiredReviewers: Role[];
  artifactHash: string;
  challenges: Array<Partial<NfrChallengeRecord>>;
  decision: "approved" | "changes_requested";
  rows: NfrApplicabilityRow[];
  mode: "zero" | "some";
}): { normalized: NfrChallengeRecord[]; errors: string[] } {
  const errors: string[] = [];
  const normalized: NfrChallengeRecord[] = [];
  const min = 6;
  const at = nowIso();
  if (input.challenges.length > 0) {
    if (!(input.stage === "clarification_review" || input.stage === "simple_review")) {
      errors.push("[ERR-REV-030] 仅 clarification_review/simple_review 可提交 NFR 挑战字段。");
    }
    if (!input.requiredReviewers.includes(input.reviewer)) {
      errors.push("[ERR-REV-030] 只有当前评审阶段的必需评审人可提交 NFR 挑战/确认（作者/主控自确认无效）。");
    }
  }
  for (const raw of input.challenges) {
    const category = String(raw.category ?? "").trim();
    const question = String(raw.question ?? "").trim();
    const answer = String(raw.answer ?? "").trim();
    const reason = String(raw.reason ?? "").trim();
    const verdict = raw.verdict;
    const questionId = raw.questionId ? String(raw.questionId).trim() : undefined;
    if (!(NFR_CATEGORIES as readonly string[]).includes(category)) {
      errors.push(`[ERR-NFR-010] 挑战类别非法：${category || "(空)"}。`);
      continue;
    }
    if (!challengeQuestionMatches(category, question, questionId)) {
      errors.push(`[ERR-NFR-010] 类别「${category}」的挑战问题不在问句库中（questionId=${questionId ?? "未提供"}）。`);
    }
    if (!isMeaningfulNfrText(answer, min)) {
      errors.push(`[ERR-NFR-010] 类别「${category}」的挑战答辩缺失或占位。`);
    }
    if (!isMeaningfulNfrText(reason, min)) {
      errors.push(`[ERR-NFR-010] 类别「${category}」的裁定理由缺失或占位。`);
    }
    if (verdict !== "upheld" && verdict !== "overturned") {
      errors.push(`[ERR-NFR-010] 类别「${category}」的裁定必须为 upheld 或 overturned。`);
      continue;
    }
    normalized.push({
      category,
      ...(questionId ? { questionId } : {}),
      question,
      answer,
      verdict,
      reason,
      challengedBy: input.reviewer,
      challengedAt: at,
      artifactHash: input.artifactHash,
    });
  }
  return { normalized, errors };
}

// ------------------------------------------------------------------------------- state helpers

export function nfrApplicabilityEnforced(
  state: Pick<RequirementState, "nfrApplicabilityMode"> | undefined,
): boolean {
  return state?.nfrApplicabilityMode === "enforced";
}

export function nfrApplicabilityRecordFor(state: RequirementState): {
  record?: NfrApplicabilityRecord;
  staleReason?: string;
  mode: "legacy" | "zero" | "some" | "unconfirmed";
} {
  if (!nfrApplicabilityEnforced(state)) return { mode: "legacy" };
  const record = state.nfrApplicability;
  if (!record) return { mode: "unconfirmed", staleReason: "[ERR-NFR-011] NFR 适用性结论尚未确认。" };
  const expectedKind = executionMode(state) === "simple" ? "simple-design" : "clarification";
  if (record.artifactKind !== expectedKind) {
    return {
      mode: "unconfirmed",
      staleReason: `[ERR-NFR-011] NFR 适用性记录的交付件类型（${record.artifactKind}）与当前模式（${expectedKind}）不一致。`,
    };
  }
  const artifact = state.artifacts[record.artifactKind];
  if (!artifact) {
    return { mode: "unconfirmed", staleReason: `[ERR-NFR-011] NFR 适用性记录绑定的交付件 ${record.artifactKind} 不存在。` };
  }
  if (artifact.sha256 !== record.artifactHash || artifact.version !== record.artifactVersion) {
    return {
      mode: "unconfirmed",
      staleReason: "[ERR-NFR-011] NFR 适用性记录与当前交付件哈希/版本不一致，旧结论已失效，需重新挑战确认。",
    };
  }
  if (record.status !== "confirmed") {
    return {
      mode: "unconfirmed",
      staleReason: `[ERR-NFR-011] NFR 适用性记录已失效（${record.invalidatedReason ?? "invalidated"}），需重新挑战确认。`,
    };
  }
  if (record.sourceMode !== executionMode(state) || record.schemaVersion !== 1) {
    return { mode: "unconfirmed", staleReason: "[ERR-NFR-011] NFR 适用性记录模式/schema 与当前状态不一致。" };
  }
  return { mode: record.mode, record };
}

export function nfrApplicabilityGateBlockers(state: RequirementState, stage: Stage): string[] {
  const blockers: string[] = [];
  if (!nfrApplicabilityEnforced(state)) return blockers;
  const stagesNeedingRecord: Stage[] = [
    "clarification_review",
    "simple_review",
    "design_p1",
    "design_p1_review",
    "design_p2",
    "design_p2_review",
    "development",
    "code_review",
    "test_design",
    "test_code_review",
    "testing",
    "ga_analysis",
    "ga",
  ];
  if (!stagesNeedingRecord.includes(stage)) return blockers;
  const current = nfrApplicabilityRecordFor(state);
  if (current.mode === "unconfirmed" || !current.record) {
    blockers.push(
      current.staleReason ??
        "[ERR-NFR-011] NFR 适用性结论待确认：须在 clarification_review/simple_review 由必需评审人逐类挑战并显式确认。",
    );
  }
  return blockers;
}

/**
 * NFR indicators that require an `nfr` evidence run: enforced mode → automated metrics with
 * priority release-blocker/required (zero applicability → []); legacy → all applicable indicators.
 * Single source consumed by stage-evidence, gates and the defect NFR rules.
 */
export function nfrEvidenceIndicatorsForState(state: RequirementState): string[] {
  if (!nfrApplicabilityEnforced(state)) {
    return nfrRefsFor(state).map((ref) => (ref.kind === "id" ? ref.id : ref.indicator));
  }
  const record = nfrApplicabilityRecordFor(state).record;
  if (!record) return [];
  const priorityByCategory = new Map(record.rows.map((row) => [row.category, row.priority]));
  return record.metrics
    .filter((row) => {
      const priority = priorityByCategory.get(row.category);
      return row.evidenceMode === "automated" && (priority === "release-blocker" || priority === "required");
    })
    .map((row) => row.nfrId || row.indicator)
    .filter(Boolean);
}

/** Legacy warning is a real warning (not blocker); exposed so gates can put it in warnings. */
export function nfrApplicabilityLegacyWarning(state: RequirementState): string | undefined {
  if (nfrApplicabilityEnforced(state)) return undefined;
  return "[ERR-NFR-011] 旧需求未启用 16 类 NFR 适用性逐类挑战（legacy）：沿用旧 NFR 规则与输出。";
}

export function nfrApplicabilityStatusText(state: RequirementState): string {
  if (!nfrApplicabilityEnforced(state)) return "legacy（旧需求未启用逐类挑战；旧 NFR 规则）";
  const current = nfrApplicabilityRecordFor(state);
  if (!current.record) return `待确认（${current.staleReason ?? "需在 clarification_review/simple_review 逐类挑战并确认"}）`;
  const record = current.record;
  const hash = record.confirmation.artifactHash.slice(0, 12);
  if (record.mode === "zero") {
    return `已确认-零适用（哈希 ${hash}，确认人 ${record.confirmation.confirmedBy}，${record.confirmation.confirmedAt}；挑战 ${record.challenges.length}/16 upheld；档位 ${record.challengeProfile}）`;
  }
  const categories = record.rows.filter((row) => row.status === "applicable").map((row) => row.category);
  return `已确认-适用 ${categories.length} 类（${categories.join("、")}；指标：${record.metrics.map((row) => row.indicator).join("、")}；确认人 ${record.confirmation.confirmedBy}，哈希 ${hash}）`;
}

export function nfrApplicabilityMaterialSection(state: RequirementState): string {
  if (!nfrApplicabilityEnforced(state)) {
    return "## NFR 适用性结论（继承）\n\nlegacy（旧需求未启用 16 类逐类挑战；沿用旧 NFR 规则）\n";
  }
  const current = nfrApplicabilityRecordFor(state);
  if (!current.record) {
    return `## NFR 适用性结论（继承）\n\n${current.staleReason ?? "尚未确认（需在澄清/简易评审逐类挑战并确认）"}\n`;
  }
  const record = current.record;
  const lines = [
    "## NFR 适用性结论（继承）",
    "",
    `- 结论：${record.mode === "zero" ? "零适用（经逐类挑战确认）" : `适用 ${record.rows.filter((row) => row.status === "applicable").length} 类`}`,
    `- 确认记录：确认人 ${record.confirmation.confirmedBy}；确认时间 ${record.confirmation.confirmedAt}；交付件哈希 sha256=${record.artifactHash.slice(0, 12)}；版本 v${record.artifactVersion}；schemaVersion=${record.schemaVersion}；档位 ${record.challengeProfile}`,
    `- 不适用类别 ${record.rows.filter((row) => row.status === "inapplicable").length} 个；挑战 ${record.challenges.length} 条；overturned ${record.challenges.filter((item) => item.verdict === "overturned").length} 条`,
    "",
    "| 类别 | 适用性 | 优先级 | 影响面与依据 | 依据引用 | 反证/再评估触发条件 | 挑战裁定 |",
    "|---|---|---|---|---|---|---|",
    ...record.rows.map(
      (row) =>
        `| ${row.category} | ${row.status} | ${row.priority ?? "—"} | ${(row.impactSurface ?? "").replace(/\|/g, "\\|")} | ${(row.basisRefs ?? []).join("、")} | ${(row.falsificationTrigger ?? "—").replace(/\|/g, "\\|")} | ${row.challenge ? `${row.challenge.verdict}（${row.challenge.challengedBy}）` : "—"} |`,
    ),
  ];
  if (record.mode === "some") {
    lines.push("", "适用指标：", ...record.metrics.map((row) => `- ${row.category}/${row.indicator}：${row.targetValue}（${row.measureMethod}，${row.evidenceMode}）`));
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Design-stage inheritance check: valid bound record, design declares the confirmation hash, and no
 * new precheck feature hits an inapplicable category. Returns blockers (`ERR-NFR-011/012/014`).
 */
export function nfrApplicabilityDesignReviewBlockers(
  state: RequirementState,
  content: string,
  designKind: "design-p1" | "design-p2" | "simple-design",
): string[] {
  if (!nfrApplicabilityEnforced(state)) return [];
  const blockers: string[] = [];
  const current = nfrApplicabilityRecordFor(state);
  if (!current.record) {
    blockers.push(
      current.staleReason ??
        "[ERR-NFR-011] NFR 适用性结论未确认/已失效，不能进入设计阶段；请先在澄清/简易评审逐类挑战确认。",
    );
    return blockers;
  }
  const record = current.record;
  const hash12 = record.artifactHash.slice(0, 12);
  if (!content.includes(hash12) || !/NFR\s*适用性/.test(content)) {
    blockers.push(
      `[ERR-NFR-012] 设计件缺少 NFR 适用性结论继承声明（须引用当前确认记录哈希 ${hash12}，如「NFR 适用性结论：…（哈希 ${hash12}）；未新增未确认 NFR」）。`,
    );
  }
  // New precheck feature hits an inapplicable category?
  const input = {
    requirementMarkdown: safeReadRequirement(state),
    clarificationMarkdown: designKind === "design-p1" || designKind === "design-p2"
      ? (readArtifact(state.controlDir, state.id, "clarification") ?? "")
      : undefined,
    simpleDesignMarkdown: designKind === "simple-design" ? content : undefined,
    designP1Markdown: designKind === "design-p1" ? content : designKind === "design-p2" || designKind === "simple-design" ? (readArtifact(state.controlDir, state.id, "design-p1") ?? "") : undefined,
    designP2Markdown: designKind === "design-p2" ? content : undefined,
  };
  const precheck = nfrApplicabilityPrecheck(input);
  const oldFeatures = new Set(record.precheck.triggers.map((trigger) => trigger.feature));
  const inapplicable = new Set(record.rows.filter((row) => row.status === "inapplicable").map((row) => row.category));
  // Only high-signal feature hits invalidate a confirmed record at design stage; generic DFX
  // vocabulary (failure/retry/privacy headings) must not trip re-evaluation on every design.
  const HIGH_SIGNAL: Record<string, RegExp> = {
    "FEAT-UI": /界面类需求\s*[:：]\s*是|UI-\d{3}|前端页面|浏览器渲染/,
    "FEAT-NET": /外部接口|外部服务|第三方|HTTP|HTTPS|REST|WebSocket|网络请求|远程调用/,
    "FEAT-PERSIST": /数据库|持久化|写入文件|落盘|本地存储|SQLite/,
    "FEAT-PRIVACY": /个人信息|隐私数据|敏感数据|账号|密码|凭证|身份证|手机号|邮箱|生物特征/,
    "FEAT-CONCURRENCY": /并发|多线程|多进程|异步任务|定时器|消息队列/,
  };
  for (const trigger of precheck.triggers) {
    if (oldFeatures.has(trigger.feature)) continue;
    const pattern = HIGH_SIGNAL[trigger.feature];
    if (!pattern || !pattern.test(trigger.evidence)) continue;
    for (const category of trigger.presumedCategories) {
      if (inapplicable.has(category)) {
        blockers.push(
          `[ERR-NFR-014] 预检新命中 ${trigger.feature}（${trigger.label}，${trigger.source}）推定类别「${category}」在已确认结论中为不适用；旧结论已失效，须开 CR 重新确认，不得在设计评审直接覆盖。`,
        );
      }
    }
  }
  return blockers;
}

function safeReadRequirement(state: RequirementState): string {
  try {
    return readText(`${state.controlDir}/.requirements/${state.id}/requirement.md`);
  } catch {
    return "";
  }
}

/** Record invalidation on artifact re-submission (clarify.ts) — returns true when cleared. */
export function invalidateNfrApplicability(
  state: RequirementState,
  reason: string,
  at: string,
): boolean {
  if (!state.nfrApplicability) return false;
  state.nfrApplicability = {
    ...state.nfrApplicability,
    status: "invalidated",
    invalidatedAt: at,
    invalidatedReason: reason,
  };
  return true;
}
