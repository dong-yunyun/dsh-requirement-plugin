import { existsSync } from "node:fs";
import path from "node:path";
import { AGENTS_MARKER, REVIEW_STAGES, STAGE_META } from "./constants.js";
import { latestReview, openFindings, openObservations, readArtifact } from "./store.js";
import { executionMode, readText, sha256 } from "./util.js";
import { validateArtifact, validateClarification, validateSimpleDesign } from "./validation.js";
import { auditGitDeliverables, codeFingerprint, isGitRepo, isWorkingTreeClean } from "./git.js";
import { smokeEvidenceBlockers } from "./smoke.js";
import { reconciliationBlockers } from "./reconcile.js";
import { reviewScopeBlockers, reviewScopeHash } from "./review-scope.js";
import { deriveBlockedReasons } from "./blocked-on.js";
import { branchAndCleanBlockers } from "./flow-gates.js";
import { slotContextForState, slotEvidenceBlockers } from "./slot-matrix.js";
import { rejectedChangeClassDowngrades } from "./change-class.js";
import { assertFactsBoundToCurrentArtifacts, checklistItemApplicability, deriveApplicabilityFacts } from "./applicability-facts.js";
import { isWorkflowV2 } from "./workflow-version.js";
import { computeFeasibilityHashes, scopeFreezeBlockers } from "./scope-binding.js";
import { stripAgentsUserRegion } from "./agents-guide.js";
import { deferredBaselineBlockers } from "./baseline-policy.js";
import { domainsAffectingReview } from "./change-impact.js";
import { assertPacketCurrent, currentPacket, currentPacketContent } from "./clarification-packet.js";
import { packetDomainHashes } from "./packet-change.js";
import { validateGaAnalysisRecord } from "./ga-analysis.js";
import { designIsolationAssignmentBlockers, frozenPlanBlockers, testDesignLegacyWarning } from "./test-design-state.js";
import { testTcMappingBlockers } from "./test-tc-map.js";
import { testDesignIsolationEnforced } from "./constants.js";
import { nfrApplicabilityEnforced, nfrApplicabilityGateBlockers, nfrApplicabilityLegacyWarning, nfrApplicabilityRecordFor, nfrEvidenceIndicatorsForState } from "./nfr-applicability.js";
import { independentVerificationBlockers, stageEvidenceBlockers } from "./evidence-gates.js";
import { implementationInputBlockers } from "./design-revisions.js";
import { formatEvidenceBlockers } from "./evidence-model.js";
import { createGateContext, withContext } from "./gate-context.js";
import { currentGateContext } from "./gate-context-holder.js";
import { staleReviewBlockers } from "./review-staleness.js";
import { unstableEvidenceBlockers } from "./evidence-integrity.js";
import { contractRuntimeBlockers } from "./contract-runtime.js";
import { contentReconciliationBlockers } from "./implementation-reconcile.js";
import { buildImplementationMatrix, implementationMatrixBlockers } from "./implementation-matrix.js";
import { validateDevReportFacts } from "./dev-facts.js";
import { batchGlobalEvidenceBlockers } from "./change-batch.js";
import { nextActionsFor } from "./next-actions.js";
import { defectSectionIntegrityBlockers, effectiveTestReportForState } from "./report-render.js";
import { leftShiftInProgress } from "./test-design-leftshift.js";
export { executionMode };
export function nextStage(state) {
    const stage = state.stage;
    if (stage === "clarifying") {
        return executionMode(state) === "simple" ? "simple_design" : "clarification_review";
    }
    if (stage === "simple_review") {
        return "development";
    }
    if (stage === "testing") {
        return "ga_analysis";
    }
    return STAGE_META[stage].next;
}
export function artifactHash(state, kind) {
    const content = readArtifact(state.controlDir, state.id, kind);
    if (!content) return undefined;
    return sha256(content);
}
export function currentReviewHash(state, stage, artifactKind) {
    const artifact = artifactHash(state, artifactKind);
    if (!artifact) return undefined;
    if (isWorkflowV2(state)) {
        const packet = currentPacketContent(state);
        if (packet) {
            if (stage === "clarification_review" || stage === "simple_review") {
                let feasibilityHash = state.scope.feasibilityHash ?? "";
                let conditionsHash = state.scope.conditionsHash ?? "";
                if (stage === "clarification_review") {
                    const feasibility = readArtifact(state.controlDir, state.id, "feasibility");
                    if (feasibility !== undefined) {
                        const current = computeFeasibilityHashes(feasibility);
                        feasibilityHash = current.feasibilityHash;
                        conditionsHash = current.conditionsHash;
                    }
                }
                return `${artifact}:${packet.semanticHash}:${feasibilityHash}:${conditionsHash}:${state.questionsRevision ?? 0}`;
            }
            const hashes = packetDomainHashes(packet);
            const domainPart = domainsAffectingReview(stage).map((domain)=>`${domain}:${hashes[domain]}`).join(",");
            if (stage === "code_review") {
                try {
                    const scopePart = state.baseCommit ? reviewScopeHash(state, "code_review") : codeFingerprint(state.codeDir, state.baseCommit);
                    return `${artifact}:${scopePart}:${domainPart}`;
                } catch  {
                    return undefined;
                }
            }
            if (stage === "test_code_review") {
                try {
                    const scopePart = state.baseCommit ? reviewScopeHash(state, "test_code_review") : "no-test-code";
                    return `${artifact}:${scopePart}:${domainPart}`;
                } catch  {
                    return `${artifact}:no-test-code:${domainPart}`;
                }
            }
            return `${artifact}:${domainPart}`;
        }
    }
    if (isWorkflowV2(state) && (stage === "clarification_review" || stage === "simple_review")) {
        let feasibilityHash = state.scope.feasibilityHash ?? "";
        let conditionsHash = state.scope.conditionsHash ?? "";
        if (stage === "clarification_review") {
            const feasibility = readArtifact(state.controlDir, state.id, "feasibility");
            if (feasibility !== undefined) {
                const current = computeFeasibilityHashes(feasibility);
                feasibilityHash = current.feasibilityHash;
                conditionsHash = current.conditionsHash;
            }
        }
        return `${artifact}:${feasibilityHash}:${conditionsHash}:${state.questionsRevision ?? 0}`;
    }
    if (stage === "code_review") {
        try {
            if (state.baseCommit) {
                return `${artifact}:${reviewScopeHash(state, "code_review")}`;
            }
            const code = codeFingerprint(state.codeDir, state.baseCommit);
            return `${artifact}:${code}`;
        } catch  {
            return undefined;
        }
    }
    if (stage === "test_code_review") {
        try {
            if (state.baseCommit) {
                return `${artifact}:${reviewScopeHash(state, "test_code_review")}`;
            }
            return `${artifact}:no-test-code`;
        } catch  {
            return `${artifact}:no-test-code`;
        }
    }
    return artifact;
}
function reviewGate(state, stage, out) {
    const meta = STAGE_META[stage];
    const artifactKind = meta.artifact;
    const requiredReviewers = meta.reviewers ?? [];
    if (!artifactKind) {
        out.blockers.push(`阶段 ${stage} 未配置被评审交付件。`);
        return;
    }
    const currentHash = currentReviewHash(state, stage, artifactKind);
    if (!currentHash) {
        out.blockers.push(`缺少被评审交付件：${artifactKind}`);
        return;
    }
    const review = latestReview(state, stage);
    if (!review) {
        out.blockers.push(`尚未提交 ${stage} 评审。`);
        return;
    }
    if (review.artifactHash !== currentHash) {
        out.blockers.push(`交付件在 ${stage} 评审后已变化，已有批准失效；请重新提交评审。`);
    }
    for (const reviewer of requiredReviewers){
        const submissions = review.submissions.filter((submission)=>submission.reviewer === reviewer).sort((a, b)=>a.submittedAt.localeCompare(b.submittedAt));
        const latest = submissions[submissions.length - 1];
        if (!latest) {
            out.blockers.push(`评审人 ${reviewer} 尚未提交评审。`);
            continue;
        }
        if (latest.decision !== "approved") {
            out.blockers.push(`评审人 ${reviewer} 尚未批准。`);
        }
        if (latest.artifactHash !== currentHash) {
            out.blockers.push(`评审人 ${reviewer} 的批准不是针对当前交付件。`);
        }
        if ((stage === "clarification_review" || stage === "simple_review") && !latest.feasibilityConfirmed) {
            out.blockers.push(stage === "simple_review" ? "简易评审人尚未确认可行性。" : "澄清评审人尚未确认可行性。");
        }
    }
    for (const finding of openFindings(state, stage)){
        out.blockers.push(`评审意见 ${finding.id} 未闭环（${finding.status}，${finding.severity}）。`);
    }
    if (stage === "clarification_review" && !state.feasibility.confirmedByReviewer) {
        out.blockers.push("可行性尚未由澄清评审人确认。");
    }
    if ((stage === "clarification_review" || stage === "simple_review") && nfrApplicabilityEnforced(state)) {
        const current = nfrApplicabilityRecordFor(state);
        if (!current.record) {
            out.blockers.push(current.staleReason ?? "[ERR-NFR-011] NFR 适用性结论尚未由必需评审人逐类挑战并确认。");
        }
    }
    if (isWorkflowV2(state)) {
        let facts;
        try {
            facts = deriveApplicabilityFacts(state);
            assertFactsBoundToCurrentArtifacts(facts, state);
        } catch (error) {
            out.blockers.push(error.message);
            return;
        }
        for (const reviewer of requiredReviewers){
            const submissions = review.submissions.filter((submission)=>submission.reviewer === reviewer).sort((a, b)=>a.submittedAt.localeCompare(b.submittedAt));
            const latest = submissions[submissions.length - 1];
            if (!latest || latest.decision !== "approved") continue;
            for (const item of latest.checklist ?? []){
                if (item.result === "na") {
                    if (!item.naReason || !item.applicabilityBasis) {
                        out.blockers.push(`[ERR-REV-051] 检查项 ${item.id} 批准记录中的 NA 缺少理由或适用性依据。`);
                    } else if (checklistItemApplicability(item.id, facts) === "required") {
                        out.blockers.push(`[ERR-REV-056] 检查项 ${item.id} 批准记录中的 NA 与当前结构化事实矛盾（事实要求该项必需）；请重新评审提交。`);
                    }
                }
                if (item.required === true && item.result !== "pass") {
                    out.blockers.push(`[ERR-REV-052] 检查项 ${item.id} 为 required 但结果不是 pass（${item.result}）。`);
                }
            }
        }
    }
}
function readArtifactForGate(state, kind) {
    const active = currentGateContext();
    if (active) return active.readArtifact(kind);
    return readArtifact(state.controlDir, state.id, kind);
}
function codeFingerprintForGate(state) {
    const active = currentGateContext();
    if (active) return active.codeFingerprint();
    return codeFingerprint(state.codeDir, state.baseCommit);
}
function requireArtifact(state, kind, out) {
    const content = readArtifactForGate(state, kind);
    if (!content) {
        out.blockers.push(`缺少交付件：${kind}`);
        return undefined;
    }
    if (executionMode(state) === "simple" && !state.artifacts[kind]) {
        out.blockers.push(`交付件 ${kind} 已失效：磁盘文件存在但不在交付件注册表中（变更请求后旧版本失效）。请作者重新提交 req_artifact(kind=${kind})。`);
    }
    return content;
}
function normalizeGuide(text) {
    return stripAgentsUserRegion(text);
}
export function agentsGuideBlocker(state) {
    const guide = readArtifact(state.controlDir, state.id, "agents-guide");
    if (!guide) return undefined;
    const file = path.join(state.codeDir, "AGENTS.md");
    if (!existsSync(file)) {
        return `代码目录根缺少 AGENTS.md：${file}。请用 req_artifact(kind=agents-guide) 提交。`;
    }
    if (normalizeGuide(readText(file)) !== normalizeGuide(guide)) {
        return `代码目录根 AGENTS.md 与 agents-guide 交付件不一致：${file}。请同步后重新提交 agents-guide。`;
    }
    return undefined;
}
function agentsGuideConsistency(state, out) {
    if (!readArtifact(state.controlDir, state.id, "agents-guide")) {
        out.blockers.push("缺少交付件：agents-guide");
        return;
    }
    const blocker = agentsGuideBlocker(state);
    if (blocker) out.blockers.push(blocker);
}
function evidenceFingerprint(state, kinds, _current, out) {
    const slot = kinds.includes("functional") || kinds.includes("test") ? "functional" : kinds[0];
    if (!slot) return;
    const result = slotEvidenceBlockers(state, [
        slot
    ], {
        ctx: slotContextForState(state)
    });
    out.blockers.push(...result.blockers);
    out.warnings.push(...result.warnings);
}
function stageEvidenceCheck(state, stage, out, extra = {}) {
    const slotCtx = slotContextForState(state);
    const current = extra.currentFingerprint ?? slotCtx.codeFingerprint;
    const blockers = stageEvidenceBlockers(state, stage, {
        currentFingerprint: current,
        slotCtx,
        ...extra
    });
    out.blockers.push(...formatEvidenceBlockers(blockers));
}
export function nfrIndicatorsFor(state) {
    if (nfrApplicabilityEnforced(state)) {
        const record = nfrApplicabilityRecordFor(state).record;
        return record ? record.metrics.map((row)=>row.indicator).filter(Boolean) : [];
    }
    if (executionMode(state) === "simple") {
        const simpleDesign = readArtifact(state.controlDir, state.id, "simple-design") ?? "";
        const validation = validateSimpleDesign(simpleDesign);
        return validation.data?.nfrIndicators ?? [];
    }
    const clarification = readArtifact(state.controlDir, state.id, "clarification") ?? "";
    const validation = validateClarification(clarification, undefined, state);
    return validation.data?.nfrIndicators ?? [];
}
export function nfrEvidenceIndicatorsFor(state) {
    return nfrEvidenceIndicatorsForState(state);
}
const DELIVERABLE_AUDIT_STAGES = [
    "development",
    "code_review",
    "test_code_review",
    "testing",
    "ga_analysis",
    "ga"
];
const DELIVERY_EXIT_STAGES = [
    "code_review",
    "test_code_review",
    "testing",
    "ga_analysis",
    "ga"
];
export function stagesAfter(state) {
    const stages = [];
    const seen = new Set();
    let cursor = nextStage(state);
    while(cursor && !seen.has(cursor)){
        stages.push(cursor);
        seen.add(cursor);
        cursor = nextStage({
            ...state,
            stage: cursor
        });
    }
    return stages;
}
export function blockingObservations(state) {
    return openObservations(state, stagesAfter(state));
}
function deliverableAuditGate(state, out) {
    if (!DELIVERABLE_AUDIT_STAGES.includes(state.stage)) return;
    if (!isGitRepo(state.codeDir)) return;
    try {
        const audit = auditGitDeliverables(state.codeDir, state.baseCommit);
        out.blockers.push(...audit.blockers);
        out.warnings.push(...audit.warnings);
    } catch (error) {
        out.blockers.push(`无法审计 git 交付产物：${error.message}`);
    }
}
export function canAdvance(state, options = {}) {
    const ctx = createGateContext(state, {
        cache: options.cache
    });
    return withContext(ctx, ()=>canAdvanceWithContext(state, ctx, options));
}
export function canAdvanceWithContext(state, _ctx, _options = {}) {
    return canAdvanceInner(state);
}
function canAdvanceInner(state) {
    const out = {
        ok: false,
        to: nextStage(state),
        blockers: [],
        warnings: []
    };
    if (state.status !== "active") {
        out.blockers.push(`需求状态不是 active：${state.status}`);
        return out;
    }
    for (const reason of deriveBlockedReasons(state)){
        out.blockers.push(`当前等待真人处理：${reason}`);
    }
    for (const escalation of state.escalations ?? []){
        for (const rejected of rejectedChangeClassDowngrades(escalation.acceptedItems ?? [])){
            out.blockers.push(`[ERR-CHG-003] 拒绝将路径降级为文档类：${rejected.item}（${rejected.path}）；需求级接受项不能把 behavior 降为 doc，只能使用 change-class:behavior:<path> 升级。`);
        }
    }
    deliverableAuditGate(state, out);
    if (state.stage !== "clarifying") {
        for (const blocker of scopeFreezeBlockers(state))out.blockers.push(blocker);
    }
    if (testDesignIsolationEnforced(state) && state.stage === "test_design") {
        out.blockers.push(...designIsolationAssignmentBlockers(state));
        out.blockers.push(...frozenPlanBlockers(state));
        out.blockers.push(...testTcMappingBlockers(state));
    }
    if (testDesignIsolationEnforced(state) && state.stage === "test_code_review") {
        out.blockers.push(...frozenPlanBlockers(state));
        out.blockers.push(...testTcMappingBlockers(state));
    }
    if (testDesignIsolationEnforced(state) && state.stage === "testing") {
        out.blockers.push(...frozenPlanBlockers(state));
    }
    if (testDesignIsolationEnforced(state) && state.stage === "ga_analysis") {
        out.blockers.push(...frozenPlanBlockers(state));
    }
    if ([
        "test_design",
        "test_code_review",
        "testing"
    ].includes(state.stage)) {
        const legacy = testDesignLegacyWarning(state);
        if (legacy) out.warnings.push(legacy);
    }
    if (nfrApplicabilityEnforced(state)) {
        out.blockers.push(...nfrApplicabilityGateBlockers(state, state.stage));
    } else if ([
        "clarification_review",
        "simple_review",
        "design_p1",
        "design_p2",
        "test_design",
        "testing"
    ].includes(state.stage)) {
        const warning = nfrApplicabilityLegacyWarning(state);
        if (warning) out.warnings.push(warning);
    }
    if (isWorkflowV2(state) && [
        "clarification_review",
        "design_p1",
        "design_p1_review",
        "design_p2",
        "design_p2_review"
    ].includes(state.stage)) {
        try {
            assertPacketCurrent(state);
        } catch (error) {
            out.blockers.push(error.message);
        }
    }
    if (DELIVERY_EXIT_STAGES.includes(state.stage)) {
        const flow = branchAndCleanBlockers(state, {
            requireClean: true,
            requireHead: true
        });
        out.blockers.push(...flow.blockers);
        out.warnings.push(...flow.warnings);
    }
    if ([
        "development",
        "code_review",
        "test_code_review",
        "testing",
        "ga_analysis",
        "ga"
    ].includes(state.stage)) {
        const inputCheck = implementationInputBlockers(state, [
            state.stage
        ]);
        out.blockers.push(...inputCheck.blockers);
        out.warnings.push(...inputCheck.warnings);
    }
    for (const blocker of smokeEvidenceBlockers(state))out.blockers.push(blocker);
    out.blockers.push(...formatEvidenceBlockers(unstableEvidenceBlockers(state)));
    if (state.stage === "testing" || state.stage === "ga_analysis") {
        out.blockers.push(...formatEvidenceBlockers(contractRuntimeBlockers(state)));
    }
    if (state.implementationMatrixMode === "enforced") {
        const content = contentReconciliationBlockers(state);
        out.blockers.push(...content.blockers);
        try {
            const matrix = buildImplementationMatrix(state);
            out.blockers.push(...implementationMatrixBlockers(state, matrix));
        } catch (error) {
            out.blockers.push(`[ERR-IMPL-021] 无法生成实现矩阵：${error.message}`);
        }
    }
    if (state.stage === "development" || state.stage === "testing" || state.stage === "ga_analysis") {
        out.blockers.push(...deferredBaselineBlockers(state));
    }
    const reconciled = reconciliationBlockers(state);
    out.blockers.push(...reconciled.blockers);
    out.warnings.push(...reconciled.warnings);
    const reviewScope = reviewScopeBlockers(state);
    out.blockers.push(...reviewScope.blockers);
    out.warnings.push(...reviewScope.warnings);
    const crExemptStages = executionMode(state) === "simple" ? [
        "clarifying",
        "clarification_review",
        "simple_design",
        "simple_review"
    ] : [
        "clarifying",
        "clarification_review"
    ];
    if (state.changes.some((change)=>change.status === "open") && !crExemptStages.includes(state.stage)) {
        out.blockers.push("存在未关闭的变更请求 CR。");
    }
    for (const observation of blockingObservations(state)){
        out.blockers.push(`非阻塞评审观察 ${observation.id} 未处置（${observation.description}；承接阶段：${observation.ownerStage ?? "未指定（当前阶段）"}）；请通过 req_finding(action="dispose", observationId="${observation.id}", note="<处置结论>") 记录处置结论后再离开当前阶段。`);
    }
    switch(state.stage){
        case "clarifying":
            {
                requireArtifact(state, "clarification", out);
                requireArtifact(state, "feasibility", out);
                for (const question of state.questions.filter((item)=>item.blocking && item.status === "open")){
                    out.blockers.push(`澄清问题 ${question.id} 尚未回答：${question.text}`);
                }
                if (!state.scope.frozen) out.blockers.push("范围尚未由需求提出人确认冻结。");
                if (!state.feasibility.verdict) out.blockers.push("缺少可行性结论。");
                if (state.feasibility.verdict === "not_feasible") {
                    out.blockers.push("可行性结论为不可行；请升级真人决定取消或修订。");
                }
                if (state.feasibility.verdict === "conditional" && !state.scope.feasibilityConditionsAccepted) {
                    out.blockers.push("有条件可行的前置条件尚未被需求提出人接受。");
                }
                const clarification = readArtifact(state.controlDir, state.id, "clarification") ?? "";
                const check = validateClarification(clarification, undefined, state);
                out.blockers.push(...check.errors);
                out.warnings.push(...check.warnings);
                break;
            }
        case "clarification_review":
            {
                requireArtifact(state, "clarification", out);
                requireArtifact(state, "feasibility", out);
                reviewGate(state, state.stage, out);
                break;
            }
        case "simple_design":
            {
                const content = requireArtifact(state, "simple-design", out);
                if (content) {
                    const check = validateSimpleDesign(content, state);
                    out.blockers.push(...check.errors);
                    out.warnings.push(...check.warnings);
                }
                break;
            }
        case "simple_review":
            {
                requireArtifact(state, "simple-design", out);
                reviewGate(state, state.stage, out);
                break;
            }
        case "design_p1":
            {
                const content = requireArtifact(state, "design-p1", out);
                if (content) {
                    const check = validateArtifact("design-p1", content, state);
                    out.blockers.push(...check.errors);
                    out.warnings.push(...check.warnings);
                }
                break;
            }
        case "design_p1_review":
            {
                requireArtifact(state, "design-p1", out);
                reviewGate(state, state.stage, out);
                break;
            }
        case "design_p2":
            {
                const content = requireArtifact(state, "design-p2", out);
                if (content) {
                    const check = validateArtifact("design-p2", content, state);
                    out.blockers.push(...check.errors);
                    out.warnings.push(...check.warnings);
                }
                break;
            }
        case "design_p2_review":
            {
                requireArtifact(state, "design-p2", out);
                reviewGate(state, state.stage, out);
                break;
            }
        case "development":
            {
                if (!state.developmentStartedAt) out.blockers.push("尚未调用 req_dev_start 开始开发。");
                if (testDesignIsolationEnforced(state) && (state.testPlanFrozenHash || leftShiftInProgress(state))) {
                    out.blockers.push(...frozenPlanBlockers(state));
                }
                if (state.implementationMatrixMode === "enforced") {
                    const report = readArtifactForGate(state, "dev-report");
                    if (report !== undefined) {
                        const facts = validateDevReportFacts(report, state);
                        out.blockers.push(...facts.errors);
                        out.warnings.push(...facts.warnings);
                    }
                }
                if (!state.baseCommit) out.blockers.push("缺少 base commit。");
                if (!state.baselineTriage) {
                    out.blockers.push("尚未完成基线分诊：请调用 req_dev_start 记录配置自检与基线结果（IMP-0027）。");
                } else if (state.baselineTriage.configOk === false) {
                    out.blockers.push("验证配置自检未通过（baselineTriage.configOk=false），请修复配置后重新开始开发。");
                } else if (!state.baselineTriage.completed) {
                    const pending = state.baselineTriage.failures.filter((item)=>!item.expected).map((item)=>`${item.name}(exit=${item.exitCode})`).join("、");
                    out.blockers.push(`基线分诊未完成：存在未标注的基线失败${pending ? `（${pending}）` : ""}；请通过 req_dev_start(baselineExpectedFailures=[...], baselineReason="...") 标注预期失败/配置错误后重新开始开发（IMP-0027）。`);
                }
                agentsGuideConsistency(state, out);
                const content = requireArtifact(state, "dev-report", out);
                if (content) {
                    const check = validateArtifact("dev-report", content, state);
                    out.blockers.push(...check.errors);
                    out.warnings.push(...check.warnings);
                }
                if (!isGitRepo(state.codeDir)) {
                    out.blockers.push(`代码目录不是 git 仓库：${state.codeDir}`);
                } else if (!isWorkingTreeClean(state.codeDir)) {
                    out.blockers.push("开发完成后工作区不干净；请提交所有变更后再推进。");
                }
                if (state.baseCommit) {
                    try {
                        const current = codeFingerprintForGate(state);
                        stageEvidenceCheck(state, "development", out, {
                            currentFingerprint: current
                        });
                    } catch (error) {
                        out.blockers.push(`无法计算代码指纹：${error.message}`);
                    }
                }
                break;
            }
        case "code_review":
            {
                requireArtifact(state, "dev-report", out);
                agentsGuideConsistency(state, out);
                reviewGate(state, state.stage, out);
                break;
            }
        case "test_design":
            {
                const content = requireArtifact(state, "test-plan", out);
                if (content) {
                    const check = validateArtifact("test-plan", content, state);
                    out.blockers.push(...check.errors);
                    out.warnings.push(...check.warnings);
                }
                break;
            }
        case "test_code_review":
            {
                requireArtifact(state, "test-plan", out);
                reviewGate(state, state.stage, out);
                break;
            }
        case "testing":
            {
                agentsGuideConsistency(state, out);
                out.blockers.push(...formatEvidenceBlockers(staleReviewBlockers(state, "testing")));
                const rawContent = requireArtifact(state, "test-report", out);
                const content = rawContent ? effectiveTestReportForState(rawContent, state) : rawContent;
                if (rawContent) {
                    out.blockers.push(...defectSectionIntegrityBlockers(state, rawContent));
                }
                if (content) {
                    const check = validateArtifact("test-report", content, state);
                    out.blockers.push(...check.errors);
                    out.warnings.push(...check.warnings);
                }
                for (const defect of state.defects){
                    if (defect.status !== "verified" && defect.status !== "rejected") {
                        out.blockers.push(`缺陷 ${defect.id} 未验证关闭（${defect.status}）。`);
                    }
                    if (defect.status === "rejected" && !defect.rejectionReason) {
                        out.blockers.push(`缺陷 ${defect.id} 被拒绝但缺少理由。`);
                    }
                }
                if (state.baseCommit) {
                    try {
                        const current = codeFingerprintForGate(state);
                        out.blockers.push(...batchGlobalEvidenceBlockers(state, current));
                        stageEvidenceCheck(state, "testing", out, {
                            currentFingerprint: current,
                            includeSmoke: false,
                            reportMarkdown: content ?? undefined,
                            planMarkdown: readArtifact(state.controlDir, state.id, "test-plan") ?? undefined
                        });
                        const report = content ?? "";
                        if (report.trim()) {
                            const independent = independentVerificationBlockers(state, report, {
                                currentFingerprint: current
                            });
                            out.blockers.push(...formatEvidenceBlockers(independent));
                        }
                    } catch (error) {
                        out.blockers.push(`无法计算代码指纹：${error.message}`);
                    }
                }
                break;
            }
        case "ga_analysis":
            {
                out.blockers.push(...formatEvidenceBlockers(staleReviewBlockers(state, "ga_analysis")));
                if (state.gaAnalysis.status !== "completed" && state.gaAnalysis.status !== "failed_recorded") {
                    out.blockers.push("GA 通用改进分析尚未完成。请调用 req-improvement-analyst。");
                } else if (isWorkflowV2(state)) {
                    out.blockers.push(...validateGaAnalysisRecord(state));
                }
                const reportRaw = requireArtifact(state, "test-report", out);
                if (reportRaw) {
                    out.blockers.push(...defectSectionIntegrityBlockers(state, reportRaw));
                }
                const report = reportRaw ? effectiveTestReportForState(reportRaw, state) : reportRaw;
                if (report) {
                    const check = validateArtifact("test-report", report, state);
                    out.blockers.push(...check.errors);
                    out.warnings.push(...check.warnings);
                }
                try {
                    const current = codeFingerprintForGate(state);
                    out.blockers.push(...batchGlobalEvidenceBlockers(state, current));
                    stageEvidenceCheck(state, "ga_analysis", out, {
                        currentFingerprint: current,
                        includeSmoke: false,
                        reportMarkdown: report ?? undefined,
                        planMarkdown: readArtifact(state.controlDir, state.id, "test-plan") ?? undefined
                    });
                    if (report?.trim()) {
                        const independent = independentVerificationBlockers(state, report, {
                            currentFingerprint: current
                        });
                        out.blockers.push(...formatEvidenceBlockers(independent));
                    }
                } catch (error) {
                    out.blockers.push(`无法计算代码指纹/证据（GA 分析）：${error.message}`);
                }
                break;
            }
        case "ga":
            out.blockers.push("需求已 GA，无需推进。");
            break;
        case "cancelled":
            out.blockers.push("需求已取消。");
            break;
        default:
            out.blockers.push(`未知阶段：${state.stage}`);
    }
    out.ok = out.blockers.length === 0;
    return out;
}
export function formatAdvanceCheck(check, state) {
    if (check.ok) {
        return `门禁通过，可以推进到 ${check.to ?? "(终态)"}。`;
    }
    const lines = [
        `门禁未通过，目标阶段 ${check.to ?? "(无)"}：`
    ];
    for (const blocker of check.blockers)lines.push(`- ${blocker}`);
    for (const warning of check.warnings)lines.push(`- 警告：${warning}`);
    if (state) {
        const actions = nextActionsFor(state, check);
        lines.push("下一步：");
        for (const action of actions){
            lines.push(`- ${action.role} → \`${action.tool}\` ${action.argsHint}${action.blockerCode ? `（${action.blockerCode}）` : ""}：${action.summary}`);
        }
    }
    return lines.join("\n");
}
export function isReviewStage(stage) {
    return REVIEW_STAGES.includes(stage);
}
export function requiredReviewersFor(stage) {
    return STAGE_META[stage].reviewers ?? [];
}
