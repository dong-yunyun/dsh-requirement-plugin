/**
 * Confirmation chain (J2 / TODO 66).
 *
 * Host capability facts (docs/2026-12-18-host-capability-probe.md): `ask_user_question` returns no
 * confirmation token, and the Host does not authenticate the answerer. The plugin itself initiates
 * a blocking `userQuestions.ask` from the tool execute (live root Agent) and mints a one-time
 * `confirmationId` afterwards. Two trust levels exist:
 *  - `host-ui-answered` (`source: "plugin-ask"`): Host-mediated UI answer; does NOT prove the
 *    answerer is the proposer (identityVerified is always false).
 *  - `lead-attested` (`source: "lead-recorded"`): the lead recorded the confirmation; NOT an
 *    independent human proof. High-risk items recorded this way stay as residual risk in GA.
 *
 * `leadSessionID` is a routing binding only — never an authorization credential.
 */
import { randomUUID } from "node:crypto";
import type {
  ConfirmationKind,
  ConfirmationRecord,
  ConfirmationTrust,
  RequirementState,
} from "./types.js";
import { nowIso, sha256, stableStringify } from "./util.js";
import { allocateId } from "./history.js";
import {
  HostConfirmationError,
  type HostAskQuestion,
  type HostQuestionsBridge,
} from "./host-confirmation.js";

export const CONFIRMATION_POLICY_VERSION = 1;
export const CONFIRMATION_TTL_MS = 30 * 60 * 1000;

/** Prefixes of accepted-item keys treated as high-risk acceptances (single source). */
export const HIGH_RISK_ACCEPTANCE_PREFIXES = [
  "policy:",
  "smoke:browser",
  "scope:",
  "file:",
  "risk:",
  "defect:",
  "hotfix:",
] as const;

export const HOST_UI_TRUST_LABEL = "Host 中介的 UI 回答（插件发起；不验证回答者身份）";
export const LEAD_ATTESTED_TRUST_LABEL = "主控代录、非独立真人证明";

export class ConfirmationError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "ConfirmationError";
  }
}

export function normalizeConfirmationText(text: string): string {
  return String(text ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function questionDigest(questions: HostAskQuestion[]): string {
  const normalized = questions.map((question) => ({
    id: question.id,
    header: question.header ?? "",
    question: normalizeConfirmationText(question.question),
    options: (question.options ?? []).map((option) => ({
      label: normalizeConfirmationText(option.label),
      description: normalizeConfirmationText(option.description ?? ""),
    })),
  }));
  return sha256(stableStringify(normalized));
}

export function confirmationStateDigest(input: {
  requirementId: string;
  kind: ConfirmationKind;
  targetRef: string;
  questionsRevision?: number;
  scopeFrozen?: boolean;
  clarificationHash?: string;
  feasibilityHash?: string;
  conditionsHash?: string;
  nonce?: string;
  policyVersion?: number;
  targetStateDigest?: string;
}): string {
  return sha256(
    stableStringify({
      requirementId: input.requirementId,
      kind: input.kind,
      targetRef: input.targetRef,
      questionsRevision: input.questionsRevision ?? 0,
      scopeFrozen: input.scopeFrozen === true,
      clarificationHash: input.clarificationHash ?? "",
      feasibilityHash: input.feasibilityHash ?? "",
      conditionsHash: input.conditionsHash ?? "",
      nonce: input.nonce ?? "",
      policyVersion: input.policyVersion ?? CONFIRMATION_POLICY_VERSION,
      targetStateDigest: input.targetStateDigest ?? "",
    }),
  );
}

/** Digest of the state fields that the confirmation is bound to (recomputed at consume time). */
export function stateDigestFor(
  state: RequirementState,
  kind: ConfirmationKind,
  targetRef: string,
  extra: { nonce?: string; targetStateDigest?: string } = {},
): string {
  return confirmationStateDigest({
    requirementId: state.id,
    kind,
    targetRef,
    questionsRevision: state.questionsRevision ?? 0,
    scopeFrozen: state.scope?.frozen === true,
    clarificationHash: state.scope?.clarificationHash,
    feasibilityHash: state.scope?.feasibilityHash,
    conditionsHash: state.scope?.conditionsHash,
    nonce: extra.nonce,
    targetStateDigest: extra.targetStateDigest,
  });
}

export function isHighRiskAcceptanceItem(item: string): boolean {
  const value = String(item ?? "").trim();
  return HIGH_RISK_ACCEPTANCE_PREFIXES.some((prefix) => value.startsWith(prefix));
}

export function classifyAcceptanceItems(items: string[]): { highRisk: string[]; normal: string[] } {
  const highRisk: string[] = [];
  const normal: string[] = [];
  for (const raw of items ?? []) {
    const item = String(raw ?? "").trim();
    if (!item) continue;
    if (isHighRiskAcceptanceItem(item)) highRisk.push(item);
    else normal.push(item);
  }
  return { highRisk, normal };
}

export function isHighRiskConfirmationAction(
  kind: ConfirmationKind,
  target?: { type?: string; ref?: string },
  acceptedItems?: string[],
): boolean {
  if (
    kind === "scope" ||
    kind === "escalation" ||
    kind === "hotfix-authorization" ||
    kind === "defect-second-judgment" ||
    kind === "policy"
  ) {
    return true;
  }
  if (kind === "feasibility-conditions") return true;
  if (acceptedItems?.some((item) => isHighRiskAcceptanceItem(item))) return true;
  if (target?.type === "policy" || target?.type === "hotfix") return true;
  return false;
}

export function confirmationTrustLabel(record: Pick<ConfirmationRecord, "trustLevel" | "confirmationId">): string {
  if (record.trustLevel === "host-ui-answered") {
    return `${HOST_UI_TRUST_LABEL}（confirmationId=${record.confirmationId}）`;
  }
  return `${LEAD_ATTESTED_TRUST_LABEL}（confirmationId=${record.confirmationId}）`;
}

const PLACEHOLDER_CONFIRMER = /^(主控|lead|ai|agent|assistant|自动|auto|system|系统|-|—|…|无|未知|匿名)$/i;

export function validConfirmedBy(value: string | undefined): boolean {
  const text = String(value ?? "").trim();
  if (!text) return false;
  return !PLACEHOLDER_CONFIRMER.test(text);
}

export interface ConfirmationInput {
  kind: ConfirmationKind;
  target: ConfirmationRecord["target"];
  highRisk?: boolean;
  questionId?: string;
  summary: string;
  /** Options offered to the UI (Approve/Reject are always appended). */
  options?: Array<{ optionId?: string; label: string }>;
  /** Explicit answer for the lead-attested fallback path. */
  answer?: string;
  confirmedBy?: string;
  questionDigest?: string;
  extra?: { nonce?: string; targetStateDigest?: string };
}

export interface PreparedConfirmation {
  mode: "ask" | "lead" | "reference";
  kind: ConfirmationKind;
  target: ConfirmationRecord["target"];
  highRisk: boolean;
  summary: string;
  questionId?: string;
  questionDigest: string;
  stateDigest: string;
  nonce: string;
  answer: string;
  confirmedBy: string;
  answeredAt: string;
  sessionID?: string;
  callId?: string;
  questionsDigest?: string;
  confirmationId?: string;
  identityVerified: false;
  note?: string;
}

export interface ConfirmationContext {
  agent: string;
  sessionID: string;
  callId?: string;
  hostQuestions?: HostQuestionsBridge;
}

export function requireHostMode(state: RequirementState): boolean {
  return state.config?.confirmations?.requireHost === true;
}

/**
 * Build the plugin-generated question from trusted state. The UI answer alone is accepted; any
 * caller-supplied answer is ignored on the ask path.
 */
export function buildConfirmationQuestion(
  state: RequirementState,
  input: ConfirmationInput,
  nonce: string,
): HostAskQuestion {
  const approveId = `Approve:${input.kind}:${input.target.ref}`;
  const rejectId = `Reject:${input.kind}:${input.target.ref}`;
  const lines = [
    `需求 ${state.id} 请求确认：${input.summary}`,
    `动作：${input.kind}；目标：${input.target.type}:${input.target.ref}`,
    `state：questionsRevision=${state.questionsRevision ?? 0}，范围冻结=${state.scope?.frozen === true ? "是" : "否"}，packetVersion=${state.clarificationPacket?.currentVersion ?? 0}`,
    `一次性 nonce：${nonce}`,
  ];
  if (input.options?.length) {
    lines.push(`可选项：${input.options.map((item) => `${item.optionId ? `${item.optionId}=` : ""}${item.label}`).join("；")}`);
  }
  return {
    id: "confirm",
    header: "需求流程确认",
    question: lines.join("\n"),
    options: [
      { label: approveId, description: "Approve / 同意" },
      { label: rejectId, description: "Reject / 拒绝" },
      ...(input.options ?? []).map((item) => ({
        label: item.label,
        ...(item.optionId ? { description: item.optionId } : {}),
      })),
    ],
    multiSelect: false,
  };
}

function selectedAnswer(
  answers: Array<{ id: string; selected: string[]; custom?: string }>,
  kind: ConfirmationKind,
  targetRef: string,
): { approved: boolean; text: string } {
  const answer = answers.find((item) => item.id === "confirm") ?? answers[0];
  if (!answer) return { approved: false, text: "" };
  const selected = answer.selected ?? [];
  const approveId = `Approve:${kind}:${targetRef}`;
  const rejectId = `Reject:${kind}:${targetRef}`;
  const approved = selected.includes(approveId);
  const rejected = selected.includes(rejectId);
  const other = selected.filter((item) => item !== approveId && item !== rejectId);
  const text = answer.custom?.trim() || other.join("；");
  if (rejected || (!approved && !text)) return { approved: false, text: text || "Reject" };
  return { approved: approved || text.length > 0, text: text || "Approve" };
}

/**
 * Prepare a confirmation before the state lock: either reference an existing plugin-issued
 * confirmationId, ask the Host UI, or fall back to lead-attested (only when allowed).
 */
export async function prepareConfirmation(
  state: RequirementState,
  context: ConfirmationContext,
  input: ConfirmationInput & { confirmationId?: string },
): Promise<PreparedConfirmation> {
  const highRisk =
    input.highRisk === true || isHighRiskConfirmationAction(input.kind, input.target);
  const requireHost = requireHostMode(state);
  if (input.confirmationId?.trim()) {
    return {
      mode: "reference",
      kind: input.kind,
      target: input.target,
      highRisk,
      summary: input.summary,
      questionId: input.questionId,
      questionDigest: input.questionDigest ?? "",
      stateDigest: stateDigestFor(state, input.kind, input.target.ref),
      nonce: "",
      answer: "",
      confirmedBy: "",
      answeredAt: nowIso(),
      confirmationId: input.confirmationId.trim(),
      identityVerified: false,
    };
  }
  const nonce = randomUUID();
  const question = buildConfirmationQuestion(state, input, nonce);
  const digest = questionDigest([question]);
  const base: Omit<PreparedConfirmation, "mode" | "answer" | "confirmedBy" | "answeredAt"> = {
    kind: input.kind,
    target: input.target,
    highRisk,
    summary: input.summary,
    questionId: input.questionId,
    questionDigest: digest,
    stateDigest: stateDigestFor(state, input.kind, input.target.ref, {
      nonce,
      targetStateDigest: input.extra?.targetStateDigest,
    }),
    nonce,
    sessionID: context.sessionID,
    callId: context.callId,
    identityVerified: false,
  };
  const bridge = context.hostQuestions;
  let askError: string | undefined;
  if (bridge) {
    const probe = bridge.probe();
    if (probe.available) {
      try {
        const result = await bridge.ask({
          questions: [question],
          callId: context.callId,
        });
        const picked = selectedAnswer(result.answers ?? [], input.kind, input.target.ref);
        if (!picked.approved) {
          throw new ConfirmationError(
            "ERR-CONF-002",
            `[ERR-CONF-002] Host UI 问答未选择 Approve（${picked.text || "Reject/空"}）：${input.summary}`,
          );
        }
        return {
          ...base,
          mode: "ask",
          answer: picked.text,
          confirmedBy: "UI 客户端（身份未验证）",
          answeredAt: nowIso(),
        };
      } catch (error) {
        if (error instanceof ConfirmationError) throw error;
        askError = (error as Error)?.message ?? String(error);
      }
    } else {
      askError = probe.reason ?? "userQuestions 不可用";
    }
  } else {
    askError = "当前调用没有注入 Host userQuestions 桥";
  }
  if (requireHost) {
    throw new ConfirmationError(
      "ERR-CONF-004",
      `[ERR-CONF-004] 配置 requireHost=true，但 Host UI 确认不可用：${askError ?? "未知原因"}。`,
    );
  }
  // Default (requireHost=false): ordinary actions and degraded high-risk actions are recorded
  // explicitly as lead-attested (never claimed as host-ui-answered).
  const note = highRisk
    ? `高风险动作 ${input.kind} 未获得 Host UI 确认，已按主控代录（lead-attested）降级记录并计入 GA 残余风险：${askError ?? ""}`
    : undefined;
  const answer = String(input.answer ?? "").trim() || input.summary;
  const confirmedBy = String(input.confirmedBy ?? "").trim() || "主控代录（非独立真人证明）";
  return {
    ...base,
    mode: "lead",
    answer,
    confirmedBy,
    answeredAt: nowIso(),
    note,
  };
}

function recordFromPending(
  state: RequirementState,
  context: { agent: string; sessionID: string },
  pending: PreparedConfirmation,
  consumedBy: string,
): ConfirmationRecord {
  const id = allocateId(state, "confirmation");
  const confirmationId = `conf-${randomUUID()}`;
  const now = nowIso();
  const record: ConfirmationRecord = {
    id,
    kind: pending.kind,
    source: pending.mode === "ask" ? "plugin-ask" : "lead-recorded",
    trustLevel: pending.mode === "ask" ? "host-ui-answered" : "lead-attested",
    confirmationId,
    requirementId: state.id,
    ...(pending.questionId ? { questionId: pending.questionId } : {}),
    questionDigest: pending.questionDigest,
    stateDigest: pending.stateDigest,
    nonce: pending.nonce,
    policyVersion: CONFIRMATION_POLICY_VERSION,
    answer: pending.answer,
    answerHash: sha256(normalizeConfirmationText(pending.answer)),
    answeredAt: pending.answeredAt,
    ...(pending.mode === "ask" ? { sessionID: pending.sessionID, callId: pending.callId } : {}),
    confirmedBy: pending.confirmedBy,
    recordedBy: context.agent,
    recordedAt: now,
    expiresAt: new Date(Date.now() + CONFIRMATION_TTL_MS).toISOString(),
    usedAt: now,
    consumedBy,
    target: pending.target,
    highRisk: pending.highRisk === true,
    identityVerified: false,
    ...(pending.note ? { note: pending.note } : {}),
  };
  state.confirmations = state.confirmations ?? [];
  state.confirmations.push(record);
  return record;
}

/** Validate and consume an existing plugin-issued confirmationId (one-time, bound). */
export function consumeConfirmation(
  state: RequirementState,
  confirmationId: string,
  input: { kind: ConfirmationKind; target: ConfirmationRecord["target"]; consumedBy?: string },
): ConfirmationRecord {
  const record = (state.confirmations ?? []).find(
    (entry) => entry.confirmationId === confirmationId,
  );
  if (!record) {
    throw new ConfirmationError(
      "ERR-CONF-002",
      `[ERR-CONF-002] confirmationId=${confirmationId} 不是插件签发的确认记录（或已被清理）：拒绝使用自填/伪造凭证。`,
    );
  }
  if (record.usedAt) {
    throw new ConfirmationError(
      "ERR-CONF-002",
      `[ERR-CONF-002] confirmationId=${confirmationId} 已被使用（一次性记录，usedAt=${record.usedAt}）。`,
    );
  }
  if (Date.parse(record.expiresAt) < Date.now()) {
    throw new ConfirmationError(
      "ERR-CONF-002",
      `[ERR-CONF-002] confirmationId=${confirmationId} 已过期（expiresAt=${record.expiresAt}）。`,
    );
  }
  if (record.kind !== input.kind || record.target.type !== input.target.type || record.target.ref !== input.target.ref) {
    throw new ConfirmationError(
      "ERR-CONF-005",
      `[ERR-CONF-005] confirmationId=${confirmationId} 绑定目标不一致：记录为 ${record.kind}:${record.target.type}:${record.target.ref}，本次为 ${input.kind}:${input.target.type}:${input.target.ref}。`,
    );
  }
  const expectedDigest = stateDigestFor(state, input.kind, input.target.ref, {
    nonce: record.nonce,
  });
  if (record.stateDigest && record.stateDigest !== expectedDigest) {
    throw new ConfirmationError(
      "ERR-CONF-002",
      `[ERR-CONF-002] confirmationId=${confirmationId} 绑定的 state 版本/摘要已变化，需重新发起确认。`,
    );
  }
  record.usedAt = nowIso();
  record.consumedBy = input.consumedBy ?? `${input.kind}:${input.target.ref}`;
  return record;
}

/**
 * Materialize the prepared confirmation inside the state lock: reference → consume existing,
 * ask/lead → create and consume a fresh one.
 */
export function finalizeConfirmation(
  state: RequirementState,
  context: { agent: string; sessionID: string },
  pending: PreparedConfirmation,
  consumedBy: string,
): ConfirmationRecord {
  if (pending.mode === "reference") {
    return consumeConfirmation(state, pending.confirmationId ?? "", {
      kind: pending.kind,
      target: pending.target,
      consumedBy,
    });
  }
  if (pending.mode === "ask") {
    const currentDigest = stateDigestFor(state, pending.kind, pending.target.ref, {
      nonce: pending.nonce,
    });
    if (pending.stateDigest && currentDigest !== pending.stateDigest) {
      throw new ConfirmationError(
        "ERR-CONF-002",
        "[ERR-CONF-002] 确认问答期间需求状态已变化（state 摘要不一致）；请重新发起确认。",
      );
    }
  }
  return recordFromPending(state, context, pending, consumedBy);
}

export function findConfirmation(
  state: RequirementState,
  kind: ConfirmationKind,
  ref?: string,
): ConfirmationRecord | undefined {
  return [...(state.confirmations ?? [])]
    .reverse()
    .find((record) => record.kind === kind && (ref === undefined || record.target.ref === ref));
}

/** High-risk acceptances that were never backed by a Host UI confirmation (GA residual risk). */
export function highRiskAcceptanceWithoutHost(state: RequirementState): Array<{
  escalationId: string;
  item: string;
  trustLevel: ConfirmationTrust | "none";
}> {
  const out: Array<{ escalationId: string; item: string; trustLevel: ConfirmationTrust | "none" }> = [];
  for (const escalation of state.escalations ?? []) {
    if (escalation.status !== "resolved") continue;
    const { highRisk } = classifyAcceptanceItems(escalation.acceptedItems ?? []);
    for (const item of highRisk) {
      const trust =
        escalation.confirmationTrust ??
        findConfirmation(state, "escalation", escalation.id)?.trustLevel ??
        "none";
      if (trust !== "host-ui-answered") out.push({ escalationId: escalation.id, item, trustLevel: trust });
    }
  }
  return out;
}

export { HostConfirmationError };
