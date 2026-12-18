import { existsSync } from "node:fs";
import type { ArtifactKind, RequirementState } from "../types.js";
import { ROLE, STAGE_META, AGENTS_MARKER } from "../constants.js";
import { syncRequirementDocs } from "../docsync.js";
import {
  artifactFile,
  loadState,
  nextQuestionId,
  readArtifact,
  resolveRequirementId,
  withState,
  writeArtifact,
  writeGenerated,
} from "../store.js";
import {
  atomicWrite,
  nowIso,
  readText,
  removeFileIfExists,
  sha256,
} from "../util.js";
import { resolveInside } from "../paths.js";
import { testCodeFingerprint } from "../git.js";
import { artifactHash } from "../gates.js";
import {
  formatValidation,
  validateArtifact,
  validateClarification,
  validateFeasibility,
} from "../validation.js";
import { parseNfrRows, nfrCurrentEntries, syncNfrIdLedger } from "../nfr-registry.js";
import { renderArtifact } from "../artifact-render.js";
import { formatPreflightReport, preflightArtifact } from "../protocol-preflight.js";
import { protocolSummaryLine } from "../protocol-registry.js";
import {
  diffArtifactSemantics,
  formatSemanticDiffs,
  parseGeneratedMarkers,
  parseStructuredArtifact,
  parseArtifactMarkdown,
} from "../artifact-parse.js";
import { bodyWithoutStructuredParts } from "../artifact-consistency.js";
import { validatePayloadShape } from "../artifact-schema.js";
import {
  assertLeadSession,
  assertRole,
  assertStage,
  assertStageAuthor,
  qaMarkdown,
  traceabilityMarkdown,
} from "./common.js";

function writeQa(state: RequirementState): void {
  writeGenerated(state.controlDir, state.id, "qa.md", qaMarkdown(state));
}

function writeTraceability(state: RequirementState): void {
  try {
    writeGenerated(
      state.controlDir,
      state.id,
      "traceability.md",
      traceabilityMarkdown(state),
    );
  } catch {
    // Traceability is advisory until the required artifacts exist.
  }
}

export async function questionAction(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: {
    action: "add" | "answer";
    requirementId?: string;
    questions?: Array<{ text: string; why?: string; blocking?: boolean }>;
    answers?: Array<{ questionId: string; answer: string }>;
  },
): Promise<string> {
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  if (input.action === "add") {
    assertRole(context, [ROLE.clarifier]);
    return withState(
      controlDir,
      id,
      { actor: context.agent, action: "clarification.questions.add" },
      (state) => {
        // Simple mode owns no clarifying stage, so a question raised while the merged design is
        // being written must also be recordable there (otherwise it could never be asked).
        assertStage(state, ["clarifying", "clarification_review", "simple_design"]);
        const questions = input.questions ?? [];
        if (questions.length === 0) throw new Error("至少提供一个澄清问题。");
        for (const question of questions) {
          if (!question.text?.trim()) throw new Error("澄清问题不能为空。");
          state.questions.push({
            id: nextQuestionId(state),
            text: question.text.trim(),
            why: question.why?.trim(),
            blocking: question.blocking !== false,
            status: "open",
          });
        }
        const open = state.questions.filter(
          (question) => question.blocking && question.status === "open",
        );
        writeQa(state);
        return [
          `已添加 ${questions.length} 个澄清问题。`,
          `当前未回答的阻塞问题：${open.length}`,
          "下一步：主控向需求提出人提问，并用 req_question(action=answer) 记录回答。",
        ].join("\n");
      },
    );
  }

  assertRole(context, [ROLE.lead]);
  return withState(
    controlDir,
    id,
    { actor: context.agent, action: "clarification.questions.answer" },
    (state) => {
      assertLeadSession(state, context);
      // Answers stay recordable through the simple-mode design/review stages that replaced the
      // clarifying stage; `clarifying` / `clarification_review` are unchanged.
      assertStage(state, [
        "clarifying",
        "clarification_review",
        "simple_design",
        "simple_review",
      ]);
      const answers = input.answers ?? [];
      if (answers.length === 0) throw new Error("至少提供一条回答。");
      const ambiguous = /随便|都行|你定|你们定|按你说的|不知道|不确定|无所谓|看情况/;
      for (const item of answers) {
        const question = state.questions.find((entry) => entry.id === item.questionId);
        if (!question) throw new Error(`澄清问题不存在：${item.questionId}`);
        const answer = item.answer?.trim();
        if (!answer) throw new Error(`问题 ${item.questionId} 的回答不能为空。`);
        if (ambiguous.test(answer)) {
          throw new Error(
            `问题 ${item.questionId} 的回答“${answer}”仍然模糊，请向需求提出人追问具体结论。`,
          );
        }
        question.status = "answered";
        question.answer = answer;
        question.answeredAt = nowIso();
      }
      const open = state.questions.filter(
        (question) => question.blocking && question.status === "open",
      );
      writeQa(state);
      const simpleStage = state.stage === "simple_design" || state.stage === "simple_review";
      return [
        `已记录 ${answers.length} 条回答。`,
        `剩余未回答阻塞问题：${open.length}`,
        open.length === 0
          ? simpleStage
            ? "下一步：设计人（req-designer-p2）按回答更新简易设计（simple-design）并提交；统一评审通过后由主控推进。"
            : "下一步：主控向需求提出人确认范围与约束，然后调用 req_scope_confirm。"
          : "请继续追问剩余问题。",
      ].join("\n");
    },
  );
}

export async function confirmScope(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: {
    requirementId?: string;
    confirmedBy?: string;
    note?: string;
    feasibilityConditionsAccepted?: boolean;
  },
): Promise<string> {
  assertRole(context, [ROLE.lead]);
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  return withState(
    controlDir,
    id,
    { actor: context.agent, action: "scope.confirm" },
    (state) => {
      assertLeadSession(state, context);
      assertStage(state, ["clarifying", "clarification_review"]);
      const clarification = readArtifact(state.controlDir, state.id, "clarification");
      const feasibility = readArtifact(state.controlDir, state.id, "feasibility");
      if (!clarification) throw new Error("缺少 clarification.md，不能冻结范围。");
      if (!feasibility) throw new Error("缺少 feasibility.md，不能冻结范围。");
      const open = state.questions.filter(
        (question) => question.blocking && question.status === "open",
      );
      if (open.length > 0) {
        throw new Error(
          `仍有 ${open.length} 个阻塞澄清问题未回答，不能冻结范围：${open.map((q) => q.id).join("、")}`,
        );
      }
      const clarificationCheck = validateClarification(clarification, undefined, state);
      if (clarificationCheck.errors.length > 0) {
        throw new Error(`澄清件未通过校验：\n${formatValidation(clarificationCheck)}`);
      }
      const feasibilityCheck = validateFeasibility(feasibility);
      if (feasibilityCheck.errors.length > 0) {
        throw new Error(`可行性文件未通过校验：\n${formatValidation(feasibilityCheck)}`);
      }
      const data = clarificationCheck.data as
        | { requirements?: string[] }
        | undefined;
      const requirements = data?.requirements ?? [];
      const verdict = (feasibilityCheck.data?.verdict ?? "feasible") as
        | "feasible"
        | "conditional"
        | "not_feasible";
      if (verdict === "not_feasible") {
        throw new Error("可行性结论为不可行，不能冻结范围；请升级真人决定取消或修订。");
      }
      if (verdict === "conditional" && input.feasibilityConditionsAccepted !== true) {
        throw new Error("有条件可行的前置条件尚未被需求提出人接受。");
      }
      const hash = artifactHash(state, "clarification");
      if (!hash) throw new Error("无法计算澄清件哈希。");
      state.scope = {
        frozen: true,
        baselineRequirementIds: requirements,
        clarificationHash: hash,
        confirmedAt: nowIso(),
        confirmedBy: input.confirmedBy?.trim() || state.proposer,
        feasibilityConditionsAccepted:
          verdict === "conditional"
            ? input.feasibilityConditionsAccepted === true
            : true,
      };
      state.feasibility = {
        verdict,
        conditions: (feasibilityCheck.data?.conditions as string[] | undefined) ?? [],
        confirmedByReviewer: false,
      };
      writeGenerated(
        state.controlDir,
        state.id,
        "scope-baseline.json",
        `${JSON.stringify(
          {
            frozenAt: state.scope.confirmedAt,
            confirmedBy: state.scope.confirmedBy,
            note: input.note ?? "",
            requirements,
            clarificationHash: hash,
            feasibilityVerdict: verdict,
            feasibilityConditionsAccepted: state.scope.feasibilityConditionsAccepted,
          },
          null,
          2,
        )}\n`,
      );
      return [
        `范围已冻结（${requirements.length} 条需求）：${requirements.join("、")}`,
        `澄清件哈希：${hash.slice(0, 16)}`,
        `可行性：${verdict}`,
        "下一步：主控调用 req_advance 进入澄清评审。",
      ].join("\n");
    },
  );
}

export function writeAgentsGuide(state: RequirementState, content: string): string {
  const file = resolveInside(state.codeDir, "AGENTS.md").absolute;
  if (existsSync(file)) {
    const existing = readText(file);
    const isOurs = existing.includes(AGENTS_MARKER);
    if (!isOurs && existing.trim().length > 0 && existing.trim() !== content.trim()) {
      throw new Error(
        `AGENTS.md 已存在且不是本插件生成：${file}。请先把现有内容合并进交付件，或重命名现有文件后重试。`,
      );
    }
  }
  const body = content.includes(AGENTS_MARKER)
    ? content
    : `${content.replace(/\s+$/, "")}\n\n${AGENTS_MARKER}\n`;
  atomicWrite(file, body);
  return file;
}

function allowedArtifacts(stage: RequirementState["stage"]): ArtifactKind[] {
  switch (stage) {
    case "clarifying":
    case "clarification_review":
      return ["clarification", "feasibility"];
    case "simple_design":
    case "simple_review":
      // A review round that asks for changes is closed by re-submitting the merged design version
      // it reviews; without this the author cannot change the hash the findings are bound to.
      return ["simple-design"];
    case "design_p1":
    case "design_p1_review":
      return ["design-p1"];
    case "design_p2":
    case "design_p2_review":
      return ["design-p2"];
    case "development":
      return ["dev-report", "agents-guide", "hotfix-note"];
    case "code_review":
      // Rework after a code-review finding updates the development report in place, and a CR-10
      // finding about the repository guide must be closable by re-submitting agents-guide here.
      return ["dev-report", "agents-guide"];
    case "test_design":
    case "test_code_review":
      // Neither stage gates AGENTS.md consistency, so the guide has nothing to rework here: the
      // allow-list stays exactly the test deliverables the stage authors.
      return ["test-plan", "test-report"];
    case "testing":
      // `testing` also runs the AGENTS.md consistency gate (CR-10), so the same re-submission rule
      // applies there: an out-of-sync guide would otherwise be unfixable inside the stage.
      return ["test-plan", "test-report", "agents-guide"];
    default:
      return [];
  }
}

/**
 * Validate author, stage allow-list, content/data and the artifact validator for a state.
 *
 * OPT-01 branches:
 * - only `content`: validated as-is (a structured block triggers deep consistency + marker checks);
 * - only `data`: validated as a payload and rendered Markdown+block by the plugin;
 * - both: the full semantic model of `content` (structured block payload, or legacy Markdown parse)
 *   is deep-compared with `data` (`ERR-007`), not just ID sets.
 */
function validateSubmission(
  state: RequirementState,
  context: { agent: string; sessionID: string },
  input: { kind: ArtifactKind; content?: string; data?: unknown },
): { validation: ReturnType<typeof validateArtifact>; content: string } {
  const author = STAGE_META[state.stage].author;
  if (!author) throw new Error(`当前阶段 ${state.stage} 不接收交付件。`);
  assertRole(context, [author]);
  assertStageAuthor(state, context.agent as typeof author);
  const allowed = allowedArtifacts(state.stage);
  if (!allowed.includes(input.kind)) {
    throw new Error(
      `当前阶段 ${state.stage} 只允许提交：${allowed.join("、") || "(无)"}；收到 ${input.kind}。`,
    );
  }
  const hasData = input.data !== undefined && input.data !== null;
  const hasContent = typeof input.content === "string" && input.content.trim().length > 0;
  if (!hasData && !hasContent) {
    throw new Error(
      "[ERR-ART-007] 交付件必须提供 content（Markdown）或 data（结构化 payload）至少一个。",
    );
  }
  if (hasData && (typeof input.data !== "object" || Array.isArray(input.data))) {
    throw new Error("[ERR-ART-005] data 必须是结构化 payload 对象（对应 kind 的 payload）。");
  }
  let content = hasContent ? (input.content as string) : "";
  if (hasData) {
    const data = input.data as Record<string, unknown>;
    if (hasContent) {
      const block = parseStructuredArtifact(content, input.kind);
      if (block.present && block.issues.length > 0) {
        throw new Error(
          `[${block.issues[0].code}] ${block.issues[0].message}`,
        );
      }
      const contentModel = block.envelope
        ? block.envelope.payload
        : parseArtifactMarkdown(input.kind, bodyWithoutStructuredParts(content));
      const diffs = diffArtifactSemantics(
        input.kind,
        contentModel as never,
        data as never,
      );
      if (diffs.length > 0) {
        throw new Error(
          `[ERR-ART-007] data 与 content 语义不一致（比较完整语义模型，非仅 ID）：${formatSemanticDiffs(diffs)}`,
        );
      }
    } else {
      const shape = validatePayloadShape(input.kind, data);
      if (shape.length > 0) {
        throw new Error(`[ERR-ART-005] data 形状非法：${shape.join("；")}`);
      }
      content = renderArtifact(input.kind, data as never);
    }
  }
  const validation = validateArtifact(input.kind, content, state);
  return { validation, content };
}

export async function artifactAction(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: {
    requirementId?: string;
    kind: ArtifactKind;
    content?: string;
    data?: unknown;
    dryRun?: boolean;
  },
): Promise<string> {
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  const entry = loadState(controlDir, id);
  if (input.dryRun) {
    // dry-run is read-only: validate against the current state without taking the write lock.
    // Never fail-fast: failures return the full preflight report (same implementation as submit).
    const prepared = validateSubmission(entry, context, input);
    const structured = parseStructuredArtifact(prepared.content, input.kind).present;
    const report = preflightArtifact(entry, input.kind, prepared.content, { state: entry });
    if (!report.ok) {
      const errors = report.issues.filter((item) => item.severity === "error").length;
      const body = formatPreflightReport(report).split("\n").slice(1).join("\n");
      return `预检未通过（dry-run，未写入，共 ${errors} 项）：\n${body}`;
    }
    return [
      "校验通过（dry-run，未写入）。",
      `- 格式：${structured ? "structured（payload schemaVersion=1）" : "markdown（遗留）"}`,
      formatValidation(prepared.validation),
      "",
      `协议：${protocolSummaryLine(report.protocols.map((item) => item.id))}`,
      `rulesDigest：${report.rulesDigest}`,
      ...(report.issues.length
        ? ["提示：", ...report.issues.map((item) => `- [${item.code}] ${item.message}`)]
        : []),
    ].join("\n");
  }
  const entryStage = entry.stage;
  let rollback: (() => void) | undefined;
  try {
    return await withState(
      controlDir,
      id,
      {
        actor: context.agent,
        action: "artifact.submit",
        detail: { kind: input.kind },
      },
      (current) => {
      // Everything that depends on mutable state is re-checked inside the lock: a concurrent
      // review/advance (or CR) may have changed the stage, author, upstream artifacts or the
      // frozen clarification hash while this submission was waiting.
      if (current.stage !== entryStage && !allowedArtifacts(current.stage).includes(input.kind)) {
        throw new Error(
          `[ERR-ART-021] 交付件提交阶段已变化：入口阶段 ${entryStage}，当前阶段 ${current.stage}，交付件 ${input.kind} 在当前阶段不被接受。`,
        );
      }
      const prepared = validateSubmission(current, context, input);
      const { validation, content } = prepared;
      const report = preflightArtifact(current, input.kind, prepared.content, { state: current });
      if (!report.ok) {
        throw new Error(formatPreflightReport(report));
      }
      if (
        input.kind === "clarification" &&
        current.scope.frozen &&
        current.scope.clarificationHash
      ) {
        const hash = sha256(content);
        const openChange = current.changes.some((change) => change.status === "open");
        if (hash !== current.scope.clarificationHash && !openChange) {
          throw new Error(
            "范围已冻结，澄清件内容发生变化。请先由主控发起变更请求（req_change），再修改澄清件。",
          );
        }
      }
      // Write artifact first, then AGENTS.md, then register in state. On any failure restore the
      // previous files (best effort) so the disk and the state registration stay consistent.
      const artifactPath = artifactFile(current.controlDir, current.id, input.kind);
      const previousArtifact = existsSync(artifactPath) ? readText(artifactPath) : undefined;
      const agentsGuidePath = resolveInside(current.codeDir, "AGENTS.md").absolute;
      const previousAgents =
        input.kind === "agents-guide" && existsSync(agentsGuidePath)
          ? readText(agentsGuidePath)
          : undefined;
      // `restoreFiles` undoes the file writes both on an in-callback failure and if the state save
      // itself fails after the callback returned (the caller's catch invokes it).
      const restoreFiles = (): void => {
        try {
          if (previousArtifact !== undefined) atomicWrite(artifactPath, previousArtifact);
          else removeFileIfExists(artifactPath);
        } catch {
          // best-effort rollback
        }
        if (input.kind === "agents-guide") {
          try {
            if (previousAgents !== undefined) atomicWrite(agentsGuidePath, previousAgents);
            else removeFileIfExists(agentsGuidePath);
          } catch {
            // best-effort rollback
          }
        }
      };
      rollback = restoreFiles;
      let written: { path: string; sha256: string };
      let writtenGuide: string | undefined;
      try {
        written = writeArtifact(current.controlDir, current.id, input.kind, content);
        if (input.kind === "agents-guide") {
          writtenGuide = writeAgentsGuide(current, content);
        }
        const old = current.artifacts[input.kind];
        const parsedBlock = parseStructuredArtifact(content, input.kind);
        const marker = parseGeneratedMarkers(content)[0];
        current.artifacts[input.kind] = {
          kind: input.kind,
          path: written.path,
          sha256: written.sha256,
          submittedAt: nowIso(),
          submittedBy: context.agent,
          version: (old?.version ?? 0) + 1,
          format: parsedBlock.present ? "structured" : "markdown",
          ...(parsedBlock.present ? { schemaVersion: 1 } : {}),
          ...(marker
            ? {
                generated: {
                  schemaVersion: marker.schemaVersion,
                  semanticHash: marker.semanticHash,
                },
              }
            : {}),
        };
        if (input.kind === "clarification" || input.kind === "simple-design") {
          // TODO 52: sync the NFR-ID ledger under the same lock (IDs are never reused; indicator
          // text changes extend aliases; deletions without a CR stay active and fail validation).
          const nfrKind = input.kind === "simple-design" ? "simple-design" : "clarification";
          const nfrTable = parseNfrRows(content, nfrKind);
          if (nfrTable.hasIdColumn) {
            syncNfrIdLedger(current, nfrCurrentEntries(nfrTable.rows));
          }
        }
        if (input.kind === "test-plan" && current.baseCommit) {
          try {
            current.testCodeFingerprint = testCodeFingerprint(
              current.codeDir,
              current.baseCommit,
            );
          } catch {
            current.testCodeFingerprint = "no-test-code";
          }
        }
        if (
          input.kind === "design-p1" ||
          input.kind === "design-p2" ||
          input.kind === "simple-design" ||
          input.kind === "test-plan"
        ) {
          writeTraceability(current);
        }
      } catch (error) {
        restoreFiles();
        throw error;
      }
      // Documents are process artifacts: mirror them locally under docs/<id>/ for reading only.
      // They are never committed to git.
      const version = current.artifacts[input.kind]?.version ?? 1;
      const docLine = syncRequirementDocs(current);
      return [
        `已提交 ${input.kind}。`,
        `- 路径：${written.path}`,
        `- 哈希：${written.sha256}`,
        `- 版本：${version}`,
        `- 格式：${parseStructuredArtifact(content, input.kind).present ? "structured（payload schemaVersion=1）" : "markdown（遗留）"}`,
        current.stage !== entryStage
          ? `- 阶段已变化：${entryStage} → ${current.stage}（已按当前阶段重新校验）`
          : "",
        writtenGuide ? `- 已写入代码目录根：${writtenGuide}` : "",
        writtenGuide ? "- 请提交 AGENTS.md 后再运行 req_verify。" : "",
        docLine,
        validation.warnings.length
          ? `- 警告：\n${validation.warnings.map((item) => `  - ${item}`).join("\n")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n");
      },
    );
  } catch (error) {
    // If the state save failed after the files were written, restore them so the disk does not
    // claim a registration that never happened.
    rollback?.();
    throw error;
  }
}
