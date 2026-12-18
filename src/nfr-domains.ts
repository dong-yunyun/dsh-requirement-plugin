/**
 * NFR risk-domain profiles (TODO 55 / H6): maps the 16 NFR categories to 7 risk domains and
 * carries the guidance used by templates/briefs/checklists. This is a guidance matrix plus the
 * domain-specific plan-field rules consumed by H4 -- never a global hard gate or new command slot.
 */
import type { EvidenceBlocker } from "./evidence-model.js";
import { evidenceBlocker } from "./evidence-model.js";

export type NfrRiskDomainId =
  | "perf-capacity-cost"
  | "availability-reliability"
  | "security-privacy-compliance"
  | "maintainability-testability"
  | "observability-operations"
  | "compatibility-deployment"
  | "usability-accessibility";

export interface NfrRiskDomainProfile {
  id: NfrRiskDomainId;
  label: string;
  categories: readonly string[];
  requiredEvidence: "automated" | "review" | "manual" | "any";
  planFields: string[];
  additionalRule: "minSamples" | "faultInjection" | "negativeProof" | "manualAcceptance" | "none";
  guidance: string[];
}

export const NFR_RISK_DOMAINS: readonly NfrRiskDomainProfile[] = [
  {
    id: "perf-capacity-cost",
    label: "性能/容量/成本",
    categories: ["性能/容量", "可扩展性", "成本/资源"],
    requiredEvidence: "automated",
    planFields: ["工作负载与数据", "环境", "测量口径", "阈值与基线"],
    additionalRule: "minSamples",
    guidance: [
      "设计时应补充：容量包线、资源预算、降级点",
      "测试/证据重点：绝对阈值+同环境基线；p95/p99、持续负载、数据放大、资源峰值；样本与聚合口径（单次 time 不足以结论）",
    ],
  },
  {
    id: "availability-reliability",
    label: "可用性/可靠性",
    categories: ["可用性/可靠性", "数据保留/备份"],
    requiredEvidence: "automated",
    planFields: ["工作负载与数据", "环境", "测量口径", "阈值与基线", "证据与判定"],
    additionalRule: "faultInjection",
    guidance: [
      "设计时应补充：故障模型、恢复目标、幂等/数据一致性",
      "测试/证据重点：故障注入、超时/重试/断连、恢复时间、长稳/soak、失败后数据正确性",
    ],
  },
  {
    id: "security-privacy-compliance",
    label: "安全/隐私/合规",
    categories: ["安全", "隐私/数据保护", "合规"],
    requiredEvidence: "automated",
    planFields: ["工作负载与数据", "阈值与基线", "执行映射", "证据与判定"],
    additionalRule: "negativeProof",
    guidance: [
      "设计时应补充：信任边界、权限矩阵、数据分类、留存/删除",
      "测试/证据重点：越权/攻击反例、脱敏/日志审计、依赖与配置检查；必要时人工合规签字（manual/review + 真人接受）",
    ],
  },
  {
    id: "maintainability-testability",
    label: "可维护性/可测试性",
    categories: ["可维护性", "可测试性"],
    requiredEvidence: "review",
    planFields: ["场景", "测量口径", "执行映射", "证据与判定"],
    additionalRule: "none",
    guidance: [
      "设计时应补充：模块边界、依赖方向、可替换点",
      "测试/证据重点：结构评审、静态检查、架构/依赖方向测试；不硬造耗时自动证据（不允许伪造 nfr 计时通过）",
    ],
  },
  {
    id: "observability-operations",
    label: "可观测性/运维",
    categories: ["可观测性", "运维/可操作性"],
    requiredEvidence: "any",
    planFields: ["场景", "测量口径", "执行映射", "证据与判定"],
    additionalRule: "none",
    guidance: [
      "设计时应补充：关键事件、指标、告警、排障上下文",
      "测试/证据重点：日志字段/级别断言、告警触发、错误定位演练、监控缺失负例",
    ],
  },
  {
    id: "compatibility-deployment",
    label: "兼容/部署/环境",
    categories: ["兼容性", "可移植性/部署", "本地化/国际化"],
    requiredEvidence: "any",
    planFields: ["场景", "环境", "执行映射", "证据与判定"],
    additionalRule: "none",
    guidance: [
      "设计时应补充：支持矩阵、迁移/回滚、网络与缓存边界",
      "测试/证据重点：OS/运行时矩阵、首次获取、缓存命中/失效、离线/受限网络、缓存损坏与重建（承接 IMP-0048）；environment 槽位可选",
    ],
  },
  {
    id: "usability-accessibility",
    label: "易用性/可访问性",
    categories: ["易用性/可访问性"],
    requiredEvidence: "manual",
    planFields: ["场景", "执行映射", "证据与判定"],
    additionalRule: "manualAcceptance",
    guidance: [
      "设计时应补充：目标用户、关键任务、反馈与可达性标准",
      "测试/证据重点：任务完成率/错误提示、键盘/读屏走查；未自动化须显式接受残余风险（ESC acceptedItems）",
    ],
  },
];

/** Category list the profile table must cover (tested against NFR_CATEGORIES). */
export function riskDomainCategories(): string[] {
  return NFR_RISK_DOMAINS.flatMap((profile) => [...profile.categories]);
}

export function findRiskDomain(category: string): NfrRiskDomainProfile | undefined {
  const text = String(category ?? "").trim();
  return NFR_RISK_DOMAINS.find((profile) => profile.categories.includes(text));
}

/** Conservative fallback for unknown categories (validation rejects unknown categories separately). */
export function riskDomainForCategory(category: string): NfrRiskDomainProfile {
  return (
    findRiskDomain(category) ?? {
      id: "observability-operations",
      label: "未知类别",
      categories: [],
      requiredEvidence: "any",
      planFields: [],
      additionalRule: "none",
      guidance: ["未知 NFR 类别：请在设计中登记到 16 类标准目录"],
    }
  );
}

export interface RiskDomainPlanRowShape {
  nfrId: string;
  category?: string;
  workload?: string;
  environment?: string;
  measurement?: string;
  thresholdAndBaseline?: string;
  evidenceAndJudgment?: string;
  execution?: { evidenceMode?: string; commandSlot?: string; tcIds?: string[] };
  text?: string;
}

const MIN_SAMPLES_PATTERN = /\d+\s*(?:个)?\s*(?:样本|次|samples?)|n\s*=\s*\d+/i;
const AGGREGATE_PATTERN = /(?:mean|avg|average|均值|p95|p99|max|最大|min|最小|sum|总和|ratio)/i;
const WARMUP_PATTERN = /warm[-\s]?up|预热|重复|repeat/i;
const FAULT_PATTERN = /故障|超时|重试|断连|终止|注入|timeout|retry|kill|fault/i;
const RECOVERY_PATTERN = /恢复|RTO|RPO|一致性|重试次数|recover|consistency/i;
const INTEGRITY_PATTERN = /完整性|数据正确|数据一致|integrity/i;
const NEGATIVE_PATTERN = /负面|反例|越权|攻击|拒绝|脱敏|负面场景|未授权|forbidden|negative|unauthor/i;
const MANUAL_PATTERN = /走查|键盘|读屏|任务完成|人工|评审|观察|接受|ESC/i;

/** Domain-specific plan-field blockers (H4/H6); guidance only, no new slots. */
export function riskDomainRuleBlockers(row: RiskDomainPlanRowShape): EvidenceBlocker[] {
  const resolved = findRiskDomain(row.category ?? "") ?? riskDomainForCategory("");
  const blockers: EvidenceBlocker[] = [];
  const combined = [row.workload, row.environment, row.measurement, row.thresholdAndBaseline, row.evidenceAndJudgment, row.text]
    .filter(Boolean)
    .join(" ");
  if (resolved.additionalRule === "minSamples") {
    if (!AGGREGATE_PATTERN.test(combined) || !/(p95|p99|均值|mean|max|最大)/i.test(combined)) {
      blockers.push(
        evidenceBlocker("ERR-NFR-041", `NFR ${row.nfrId} 属性能/容量/资源域：测量口径必须写明聚合方式（mean/p95/p99/max）与样本。`),
      );
    }
    if (!MIN_SAMPLES_PATTERN.test(combined)) {
      blockers.push(
        evidenceBlocker("ERR-NFR-041", `NFR ${row.nfrId} 属性能/容量/资源域：必须写明样本数/重复次数（单次 time 不足以结论）。`),
      );
    }
    if (!WARMUP_PATTERN.test(combined)) {
      blockers.push(evidenceBlocker("ERR-NFR-041", `NFR ${row.nfrId} 属性能/容量/资源域：必须写明 warm-up/预热或重复采样口径。`));
    }
  } else if (resolved.additionalRule === "faultInjection") {
    if (!FAULT_PATTERN.test(combined)) {
      blockers.push(evidenceBlocker("ERR-NFR-042", `NFR ${row.nfrId} 属可靠性域：必须写故障注入点/超时/重试/断连场景。`));
    }
    if (!RECOVERY_PATTERN.test(combined)) {
      blockers.push(evidenceBlocker("ERR-NFR-042", `NFR ${row.nfrId} 属可靠性域：必须写恢复目标（RTO/重试次数/一致性）。`));
    }
    if (!INTEGRITY_PATTERN.test(combined)) {
      blockers.push(evidenceBlocker("ERR-NFR-042", `NFR ${row.nfrId} 属可靠性域：必须写数据完整性判定。`));
    }
  } else if (resolved.additionalRule === "negativeProof") {
    if (!NEGATIVE_PATTERN.test(combined)) {
      blockers.push(evidenceBlocker("ERR-NFR-043", `NFR ${row.nfrId} 属安全/隐私/合规域：必须有负面/反证场景与判定。`));
    }
  } else if (resolved.additionalRule === "manualAcceptance") {
    const mode = row.execution?.evidenceMode ?? "";
    if (!/(manual|review)/.test(mode)) {
      blockers.push(evidenceBlocker("ERR-NFR-043", `NFR ${row.nfrId} 属易用性/可访问性域：证据模式应为 manual 或 review 并记录人工走查。`));
    }
    if (!MANUAL_PATTERN.test(combined)) {
      blockers.push(evidenceBlocker("ERR-NFR-043", `NFR ${row.nfrId} 属易用性/可访问性域：必须写人工走查步骤与接受人流程。`));
    }
  }
  return blockers;
}

/** Presentation guidance for templates/briefs: only domains present in a category list. */
export function riskDomainGuidance(categories: string[], mode: "full" | "compact" = "full"): string[] {
  const seen = new Set<NfrRiskDomainId>();
  const lines: string[] = [];
  for (const category of categories) {
    const profile = findRiskDomain(category);
    if (!profile || seen.has(profile.id)) continue;
    seen.add(profile.id);
    if (mode === "compact") {
      lines.push(`- ${profile.label}：${profile.guidance[1] ?? profile.guidance[0]}`);
    } else {
      lines.push(`- ${profile.label}（${profile.id}）：`, ...profile.guidance.map((line) => `  - ${line}`));
    }
  }
  return lines;
}
