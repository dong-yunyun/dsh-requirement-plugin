import { existsSync } from "node:fs";
import { ROLE, STAGE_META, AGENTS_MARKER } from "../constants.js";
import { syncRequirementDocs } from "../docsync.js";
import { artifactFile, loadState, nextQuestionId, readArtifact, resolveRequirementId, withState, writeArtifact, writeGenerated } from "../store.js";
import { atomicWrite, nowIso, readText, removeFileIfExists, sha256 } from "../util.js";
import { resolveInside } from "../paths.js";
import { testCodeFingerprint } from "../git.js";
import { artifactHash } from "../gates.js";
import { formatValidation, validateArtifact, validateClarification, validateFeasibility } from "../validation.js";
import { parseNfrRows, nfrCurrentEntries, syncNfrIdLedger } from "../nfr-registry.js";
import { renderArtifact } from "../artifact-render.js";
import { formatPreflightReport, preflightArtifact } from "../protocol-preflight.js";
import { protocolSummaryLine } from "../protocol-registry.js";
import { diffArtifactSemantics, formatSemanticDiffs, parseGeneratedMarkers, parseStructuredArtifact, parseArtifactMarkdown } from "../artifact-parse.js";
import { bodyWithoutStructuredParts } from "../artifact-consistency.js";
import { validatePayloadShape } from "../artifact-schema.js";
import { assertLeadSession, assertRole, assertStage, assertStageAuthor, qaMarkdown, traceabilityMarkdown } from "./common.js";
function writeQa(state) {
    writeGenerated(state.controlDir, state.id, "qa.md", qaMarkdown(state));
}
function writeTraceability(state) {
    try {
        writeGenerated(state.controlDir, state.id, "traceability.md", traceabilityMarkdown(state));
    } catch  {}
}
export async function questionAction(controlDir, context, input) {
    const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
    if (input.action === "add") {
        assertRole(context, [
            ROLE.clarifier
        ]);
        return withState(controlDir, id, {
            actor: context.agent,
            action: "clarification.questions.add"
        }, (state)=>{
            assertStage(state, [
                "clarifying",
                "clarification_review",
                "simple_design"
            ]);
            const questions = input.questions ?? [];
            if (questions.length === 0) throw new Error("至少提供一个澄清问题。");
            for (const question of questions){
                if (!question.text?.trim()) throw new Error("澄清问题不能为空。");
                state.questions.push({
                    id: nextQuestionId(state),
                    text: question.text.trim(),
                    why: question.why?.trim(),
                    blocking: question.blocking !== false,
                    status: "open"
                });
            }
            const open = state.questions.filter((question)=>question.blocking && question.status === "open");
            writeQa(state);
            return [
                `已添加 ${questions.length} 个澄清问题。`,
                `当前未回答的阻塞问题：${open.length}`,
                "下一步：主控向需求提出人提问，并用 req_question(action=answer) 记录回答。"
            ].join("\n");
        });
    }
    assertRole(context, [
        ROLE.lead
    ]);
    return withState(controlDir, id, {
        actor: context.agent,
        action: "clarification.questions.answer"
    }, (state)=>{
        assertLeadSession(state, context);
        assertStage(state, [
            "clarifying",
            "clarification_review",
            "simple_design",
            "simple_review"
        ]);
        const answers = input.answers ?? [];
        if (answers.length === 0) throw new Error("至少提供一条回答。");
        const ambiguous = /随便|都行|你定|你们定|按你说的|不知道|不确定|无所谓|看情况/;
        for (const item of answers){
            const question = state.questions.find((entry)=>entry.id === item.questionId);
            if (!question) throw new Error(`澄清问题不存在：${item.questionId}`);
            const answer = item.answer?.trim();
            if (!answer) throw new Error(`问题 ${item.questionId} 的回答不能为空。`);
            if (ambiguous.test(answer)) {
                throw new Error(`问题 ${item.questionId} 的回答“${answer}”仍然模糊，请向需求提出人追问具体结论。`);
            }
            question.status = "answered";
            question.answer = answer;
            question.answeredAt = nowIso();
        }
        const open = state.questions.filter((question)=>question.blocking && question.status === "open");
        writeQa(state);
        const simpleStage = state.stage === "simple_design" || state.stage === "simple_review";
        return [
            `已记录 ${answers.length} 条回答。`,
            `剩余未回答阻塞问题：${open.length}`,
            open.length === 0 ? simpleStage ? "下一步：设计人（req-designer-p2）按回答更新简易设计（simple-design）并提交；统一评审通过后由主控推进。" : "下一步：主控向需求提出人确认范围与约束，然后调用 req_scope_confirm。" : "请继续追问剩余问题。"
        ].join("\n");
    });
}
export async function confirmScope(controlDir, context, input) {
    assertRole(context, [
        ROLE.lead
    ]);
    const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
    return withState(controlDir, id, {
        actor: context.agent,
        action: "scope.confirm"
    }, (state)=>{
        assertLeadSession(state, context);
        assertStage(state, [
            "clarifying",
            "clarification_review"
        ]);
        const clarification = readArtifact(state.controlDir, state.id, "clarification");
        const feasibility = readArtifact(state.controlDir, state.id, "feasibility");
        if (!clarification) throw new Error("缺少 clarification.md，不能冻结范围。");
        if (!feasibility) throw new Error("缺少 feasibility.md，不能冻结范围。");
        const open = state.questions.filter((question)=>question.blocking && question.status === "open");
        if (open.length > 0) {
            throw new Error(`仍有 ${open.length} 个阻塞澄清问题未回答，不能冻结范围：${open.map((q)=>q.id).join("、")}`);
        }
        const clarificationCheck = validateClarification(clarification, undefined, state);
        if (clarificationCheck.errors.length > 0) {
            throw new Error(`澄清件未通过校验：\n${formatValidation(clarificationCheck)}`);
        }
        const feasibilityCheck = validateFeasibility(feasibility);
        if (feasibilityCheck.errors.length > 0) {
            throw new Error(`可行性文件未通过校验：\n${formatValidation(feasibilityCheck)}`);
        }
        const data = clarificationCheck.data;
        const requirements = data?.requirements ?? [];
        const verdict = feasibilityCheck.data?.verdict ?? "feasible";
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
            feasibilityConditionsAccepted: verdict === "conditional" ? input.feasibilityConditionsAccepted === true : true
        };
        state.feasibility = {
            verdict,
            conditions: feasibilityCheck.data?.conditions ?? [],
            confirmedByReviewer: false
        };
        writeGenerated(state.controlDir, state.id, "scope-baseline.json", `${JSON.stringify({
            frozenAt: state.scope.confirmedAt,
            confirmedBy: state.scope.confirmedBy,
            note: input.note ?? "",
            requirements,
            clarificationHash: hash,
            feasibilityVerdict: verdict,
            feasibilityConditionsAccepted: state.scope.feasibilityConditionsAccepted
        }, null, 2)}\n`);
        return [
            `范围已冻结（${requirements.length} 条需求）：${requirements.join("、")}`,
            `澄清件哈希：${hash.slice(0, 16)}`,
            `可行性：${verdict}`,
            "下一步：主控调用 req_advance 进入澄清评审。"
        ].join("\n");
    });
}
export function writeAgentsGuide(state, content) {
    const file = resolveInside(state.codeDir, "AGENTS.md").absolute;
    if (existsSync(file)) {
        const existing = readText(file);
        const isOurs = existing.includes(AGENTS_MARKER);
        if (!isOurs && existing.trim().length > 0 && existing.trim() !== content.trim()) {
            throw new Error(`AGENTS.md 已存在且不是本插件生成：${file}。请先把现有内容合并进交付件，或重命名现有文件后重试。`);
        }
    }
    const body = content.includes(AGENTS_MARKER) ? content : `${content.replace(/\s+$/, "")}\n\n${AGENTS_MARKER}\n`;
    atomicWrite(file, body);
    return file;
}
function allowedArtifacts(stage) {
    switch(stage){
        case "clarifying":
        case "clarification_review":
            return [
                "clarification",
                "feasibility"
            ];
        case "simple_design":
        case "simple_review":
            return [
                "simple-design"
            ];
        case "design_p1":
        case "design_p1_review":
            return [
                "design-p1"
            ];
        case "design_p2":
        case "design_p2_review":
            return [
                "design-p2"
            ];
        case "development":
            return [
                "dev-report",
                "agents-guide",
                "hotfix-note"
            ];
        case "code_review":
            return [
                "dev-report",
                "agents-guide"
            ];
        case "test_design":
        case "test_code_review":
            return [
                "test-plan",
                "test-report"
            ];
        case "testing":
            return [
                "test-plan",
                "test-report",
                "agents-guide"
            ];
        default:
            return [];
    }
}
function validateSubmission(state, context, input) {
    const author = STAGE_META[state.stage].author;
    if (!author) throw new Error(`当前阶段 ${state.stage} 不接收交付件。`);
    assertRole(context, [
        author
    ]);
    assertStageAuthor(state, context.agent);
    const allowed = allowedArtifacts(state.stage);
    if (!allowed.includes(input.kind)) {
        throw new Error(`当前阶段 ${state.stage} 只允许提交：${allowed.join("、") || "(无)"}；收到 ${input.kind}。`);
    }
    const hasData = input.data !== undefined && input.data !== null;
    const hasContent = typeof input.content === "string" && input.content.trim().length > 0;
    if (!hasData && !hasContent) {
        throw new Error("[ERR-ART-007] 交付件必须提供 content（Markdown）或 data（结构化 payload）至少一个。");
    }
    if (hasData && (typeof input.data !== "object" || Array.isArray(input.data))) {
        throw new Error("[ERR-ART-005] data 必须是结构化 payload 对象（对应 kind 的 payload）。");
    }
    let content = hasContent ? input.content : "";
    if (hasData) {
        const data = input.data;
        if (hasContent) {
            const block = parseStructuredArtifact(content, input.kind);
            if (block.present && block.issues.length > 0) {
                throw new Error(`[${block.issues[0].code}] ${block.issues[0].message}`);
            }
            const contentModel = block.envelope ? block.envelope.payload : parseArtifactMarkdown(input.kind, bodyWithoutStructuredParts(content));
            const diffs = diffArtifactSemantics(input.kind, contentModel, data);
            if (diffs.length > 0) {
                throw new Error(`[ERR-ART-007] data 与 content 语义不一致（比较完整语义模型，非仅 ID）：${formatSemanticDiffs(diffs)}`);
            }
        } else {
            const shape = validatePayloadShape(input.kind, data);
            if (shape.length > 0) {
                throw new Error(`[ERR-ART-005] data 形状非法：${shape.join("；")}`);
            }
            content = renderArtifact(input.kind, data);
        }
    }
    const validation = validateArtifact(input.kind, content, state);
    return {
        validation,
        content
    };
}
export async function artifactAction(controlDir, context, input) {
    const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
    const entry = loadState(controlDir, id);
    if (input.dryRun) {
        const prepared = validateSubmission(entry, context, input);
        const structured = parseStructuredArtifact(prepared.content, input.kind).present;
        const report = preflightArtifact(entry, input.kind, prepared.content, {
            state: entry
        });
        if (!report.ok) {
            const errors = report.issues.filter((item)=>item.severity === "error").length;
            const body = formatPreflightReport(report).split("\n").slice(1).join("\n");
            return `预检未通过（dry-run，未写入，共 ${errors} 项）：\n${body}`;
        }
        return [
            "校验通过（dry-run，未写入）。",
            `- 格式：${structured ? "structured（payload schemaVersion=1）" : "markdown（遗留）"}`,
            formatValidation(prepared.validation),
            "",
            `协议：${protocolSummaryLine(report.protocols.map((item)=>item.id))}`,
            `rulesDigest：${report.rulesDigest}`,
            ...report.issues.length ? [
                "提示：",
                ...report.issues.map((item)=>`- [${item.code}] ${item.message}`)
            ] : []
        ].join("\n");
    }
    const entryStage = entry.stage;
    let rollback;
    try {
        return await withState(controlDir, id, {
            actor: context.agent,
            action: "artifact.submit",
            detail: {
                kind: input.kind
            }
        }, (current)=>{
            if (current.stage !== entryStage && !allowedArtifacts(current.stage).includes(input.kind)) {
                throw new Error(`[ERR-ART-021] 交付件提交阶段已变化：入口阶段 ${entryStage}，当前阶段 ${current.stage}，交付件 ${input.kind} 在当前阶段不被接受。`);
            }
            const prepared = validateSubmission(current, context, input);
            const { validation, content } = prepared;
            const report = preflightArtifact(current, input.kind, prepared.content, {
                state: current
            });
            if (!report.ok) {
                throw new Error(formatPreflightReport(report));
            }
            if (input.kind === "clarification" && current.scope.frozen && current.scope.clarificationHash) {
                const hash = sha256(content);
                const openChange = current.changes.some((change)=>change.status === "open");
                if (hash !== current.scope.clarificationHash && !openChange) {
                    throw new Error("范围已冻结，澄清件内容发生变化。请先由主控发起变更请求（req_change），再修改澄清件。");
                }
            }
            const artifactPath = artifactFile(current.controlDir, current.id, input.kind);
            const previousArtifact = existsSync(artifactPath) ? readText(artifactPath) : undefined;
            const agentsGuidePath = resolveInside(current.codeDir, "AGENTS.md").absolute;
            const previousAgents = input.kind === "agents-guide" && existsSync(agentsGuidePath) ? readText(agentsGuidePath) : undefined;
            const restoreFiles = ()=>{
                try {
                    if (previousArtifact !== undefined) atomicWrite(artifactPath, previousArtifact);
                    else removeFileIfExists(artifactPath);
                } catch  {}
                if (input.kind === "agents-guide") {
                    try {
                        if (previousAgents !== undefined) atomicWrite(agentsGuidePath, previousAgents);
                        else removeFileIfExists(agentsGuidePath);
                    } catch  {}
                }
            };
            rollback = restoreFiles;
            let written;
            let writtenGuide;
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
                    ...parsedBlock.present ? {
                        schemaVersion: 1
                    } : {},
                    ...marker ? {
                        generated: {
                            schemaVersion: marker.schemaVersion,
                            semanticHash: marker.semanticHash
                        }
                    } : {}
                };
                if (input.kind === "clarification" || input.kind === "simple-design") {
                    const nfrKind = input.kind === "simple-design" ? "simple-design" : "clarification";
                    const nfrTable = parseNfrRows(content, nfrKind);
                    if (nfrTable.hasIdColumn) {
                        syncNfrIdLedger(current, nfrCurrentEntries(nfrTable.rows));
                    }
                }
                if (input.kind === "test-plan" && current.baseCommit) {
                    try {
                        current.testCodeFingerprint = testCodeFingerprint(current.codeDir, current.baseCommit);
                    } catch  {
                        current.testCodeFingerprint = "no-test-code";
                    }
                }
                if (input.kind === "design-p1" || input.kind === "design-p2" || input.kind === "simple-design" || input.kind === "test-plan") {
                    writeTraceability(current);
                }
            } catch (error) {
                restoreFiles();
                throw error;
            }
            const version = current.artifacts[input.kind]?.version ?? 1;
            const docLine = syncRequirementDocs(current);
            return [
                `已提交 ${input.kind}。`,
                `- 路径：${written.path}`,
                `- 哈希：${written.sha256}`,
                `- 版本：${version}`,
                `- 格式：${parseStructuredArtifact(content, input.kind).present ? "structured（payload schemaVersion=1）" : "markdown（遗留）"}`,
                current.stage !== entryStage ? `- 阶段已变化：${entryStage} → ${current.stage}（已按当前阶段重新校验）` : "",
                writtenGuide ? `- 已写入代码目录根：${writtenGuide}` : "",
                writtenGuide ? "- 请提交 AGENTS.md 后再运行 req_verify。" : "",
                docLine,
                validation.warnings.length ? `- 警告：\n${validation.warnings.map((item)=>`  - ${item}`).join("\n")}` : ""
            ].filter(Boolean).join("\n");
        });
    } catch (error) {
        rollback?.();
        throw error;
    }
}
