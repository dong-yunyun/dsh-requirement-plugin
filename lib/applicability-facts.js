import { CHECKLISTS } from "./constants.js";
import { executionMode, sha256, findSection } from "./util.js";
import { isWorkflowV2, workflowVersionOf } from "./workflow-version.js";
import { sectionModeForState } from "./section-matcher.js";
import { readArtifact } from "./store.js";
import { buildDesignRegistry, entriesOfKinds } from "./design-registry.js";
import { parseStructuredArtifact, stableStringify, stripGeneratedMarkers, stripStructuredBlocks } from "./artifact-parse.js";
import { parseNfrRows } from "./nfr-registry.js";
import { changedFilesByClass } from "./change-fingerprint.js";
import { stateChangeClassOptions } from "./slot-matrix.js";
import { isFrontendAssetPath } from "./smoke.js";
import { uiRequirementDeclaration } from "./ui-design.js";
const REVIEW_STAGES = [
    "clarification_review",
    "simple_review",
    "design_p1_review",
    "design_p2_review",
    "code_review",
    "test_code_review"
];
const DESIGN_KINDS = [
    "clarification",
    "design-p1",
    "design-p2",
    "simple-design",
    "test-plan",
    "test-report",
    "dev-report",
    "agents-guide"
];
function stripParts(markdown) {
    return stripGeneratedMarkers(stripStructuredBlocks(markdown));
}
function readDesignArtifacts(state, deps) {
    if (deps.artifacts) return deps.artifacts;
    const out = {};
    for (const kind of DESIGN_KINDS){
        const content = readArtifact(state.controlDir, state.id, kind);
        if (content !== undefined) out[kind] = content;
    }
    return out;
}
function structuredPayloadsOf(artifacts, deps) {
    const out = {};
    for (const kind of [
        "clarification",
        "design-p1",
        "design-p2",
        "simple-design"
    ]){
        const override = deps.structuredPayloads?.[kind];
        if (override && typeof override === "object") {
            out[kind] = override;
            continue;
        }
        const markdown = artifacts[kind];
        if (!markdown) continue;
        const parsed = parseStructuredArtifact(markdown, kind);
        if (parsed.envelope?.payload && typeof parsed.envelope.payload === "object") {
            out[kind] = parsed.envelope.payload;
        }
    }
    return out;
}
export function factsDigestOf(facts) {
    const { factsDigest: _ignored, ...rest } = facts;
    return sha256(stableStringify(rest));
}
function flattenChecklistItems() {
    return Object.values(CHECKLISTS).flat();
}
export function deriveApplicabilityFacts(state, deps = {}) {
    const artifacts = readDesignArtifacts(state, deps);
    const payloads = structuredPayloadsOf(artifacts, deps);
    const payloadKinds = Object.keys(payloads);
    const stripped = {};
    for (const [kind, content] of Object.entries(artifacts)){
        stripped[kind] = stripParts(content);
    }
    const mode = executionMode(state);
    const registry = deps.registry ?? buildDesignRegistry({
        mode,
        sectionMode: sectionModeForState(state),
        clarificationMarkdown: stripped.clarification,
        p1Markdown: stripped["design-p1"],
        p2Markdown: stripped["design-p2"],
        simpleDesignMarkdown: stripped["simple-design"]
    });
    const registryAvailable = registry.entries.length > 0;
    const designMarkdown = mode === "simple" ? stripped["simple-design"] ?? "" : stripped.clarification ?? "";
    const explicitDeclared = uiRequirementDeclaration(designMarkdown);
    const payloadDeclared = payloads.clarification?.isUiRequirement ?? payloads["simple-design"]?.isUiRequirement;
    const declared = payloadDeclared === true ? "yes" : payloadDeclared === false ? "no" : explicitDeclared;
    const uiElementIds = new Set();
    for (const entry of entriesOfKinds(registry, [
        "UI"
    ]))uiElementIds.add(entry.id);
    for (const payload of Object.values(payloads)){
        const ui = payload?.ui;
        for (const element of ui?.elements ?? []){
            if (element?.id) uiElementIds.add(String(element.id));
        }
    }
    const changedFiles = (()=>{
        if (deps.changedFiles) return deps.changedFiles;
        try {
            return changedFilesByClass(state.codeDir, state.baseCommit, stateChangeClassOptions(state)).files.map((entry)=>entry.path);
        } catch  {
            return [];
        }
    })();
    const frontendAssetRefs = new Set();
    for (const file of changedFiles){
        if (isFrontendAssetPath(file)) frontendAssetRefs.add(file);
    }
    for (const file of registry.files){
        if (isFrontendAssetPath(file.path)) frontendAssetRefs.add(file.path);
    }
    const isUi = declared === "yes" || uiElementIds.size > 0;
    const applicableKnown = declared !== undefined || uiElementIds.size > 0;
    const requirements = entriesOfKinds(registry, [
        "REQ"
    ]).map((entry)=>entry.id);
    const outOfScope = (()=>{
        const payload = payloads.clarification ?? payloads["simple-design"];
        if (Array.isArray(payload?.outOfScope)) return payload.outOfScope.length;
        return 0;
    })();
    const angleNotDo = (()=>{
        const payload = payloads.clarification ?? payloads["simple-design"];
        return Array.isArray(payload?.angleNotDo) ? payload.angleNotDo.length : 0;
    })();
    const contractKinds = [
        "IF",
        "FIELD",
        "FRAME",
        "UI"
    ];
    const contractEntries = entriesOfKinds(registry, [
        ...contractKinds
    ]).map((entry)=>entry.id);
    for (const payload of Object.values(payloads)){
        const contracts = payload?.contracts ?? [];
        for (const contract of contracts){
            if (contract?.id && !contractEntries.includes(contract.id)) contractEntries.push(contract.id);
        }
    }
    contractEntries.sort();
    const contractCount = (kind)=>registry.entries.filter((entry)=>entry.kind === kind).length;
    const nfr = (()=>{
        const payload = payloads.clarification ?? payloads["simple-design"];
        const rows = Array.isArray(payload?.nfr) ? payload.nfr : parseNfrRows(designMarkdown, mode === "simple" ? "simple-design" : "clarification").rows;
        const applicableCount = rows.filter((row)=>!/不适用/.test(String(row.applicability ?? "")) && String(row.indicator ?? "").trim().length > 0).length;
        return {
            mode: rows.length === 0 ? "unknown" : applicableCount > 0 ? "some" : "zero",
            confirmed: false,
            zeroConfirmed: false,
            applicableCount,
            evidenceIndicatorsCount: applicableCount
        };
    })();
    const stateTransitions = (()=>{
        for (const payload of Object.values(payloads)){
            const transitions = payload?.stateTransitions;
            if (Array.isArray(transitions) && transitions.length > 0) return transitions.length;
        }
        return 0;
    })();
    const asyncLifecycle = {
        declared: stateTransitions > 0,
        refs: stateTransitions > 0 ? [
            `state-transitions:${stateTransitions}`
        ] : [],
        known: registryAvailable || payloadKinds.length > 0
    };
    const buildToolchainPayloads = Object.values(payloads).filter((payload)=>payload?.buildToolchain && typeof payload.buildToolchain === "object");
    const buildSection = findSection(stripped["dev-report"] ?? "", [
        "构建与工具链"
    ]) ?? undefined;
    const buildRefs = [];
    if (buildToolchainPayloads.length > 0) buildRefs.push(`structured:buildToolchain:${buildToolchainPayloads.length}`);
    if (buildSection) buildRefs.push("dev-report:构建与工具链");
    const buildToolchain = {
        declared: buildToolchainPayloads.length > 0 || Boolean(buildSection),
        hasBuildScript: changedFiles.some((file)=>/^build\//.test(file) || /\.(sh|ps1|bat|cmd)$/i.test(file)) || buildToolchainPayloads.some((payload)=>{
            const tc = payload.buildToolchain;
            return Boolean(tc?.buildScripts);
        }),
        hasLockfile: changedFiles.some((file)=>/(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|cargo\.lock|go\.sum|requirements[^/]*\.txt)$/i.test(file)),
        refs: buildRefs
    };
    const acceptedItems = (state.escalations ?? []).filter((escalation)=>escalation.status === "resolved").flatMap((escalation)=>escalation.acceptedItems ?? []);
    const unknownFacts = [];
    if (!nfr.confirmed) unknownFacts.push("nfr.applicability");
    if (!uiRequirementKnown(applicableKnown, isUi, declared, uiElementIds.size)) {
        unknownFacts.push("uiRequirement");
    }
    unknownFacts.push("availability.reliability");
    if (!asyncLifecycle.known) unknownFacts.push("asyncLifecycle");
    const missingStructured = [];
    if (isWorkflowV2(state) && !registryAvailable && payloadKinds.length === 0) {
        missingStructured.push("design-artifacts");
    }
    const sourceRefs = [];
    for (const [kind, content] of Object.entries(artifacts)){
        sourceRefs.push(`artifact:${kind}:${sha256(content)}`);
    }
    if (registryAvailable) {
        sourceRefs.push(`registry:${sha256(registry.entries.map((entry)=>entry.id).join(","))}`);
    }
    for (const kind of payloadKinds)sourceRefs.push(`payload:${kind}`);
    sourceRefs.push(`state:${state.stage}:${state.workflowVersion ?? 1}:${state.type}`);
    const base = {
        schemaVersion: 1,
        requirementId: state.id,
        workflowVersion: workflowVersionOf(state),
        mode,
        requirementType: state.type,
        stage: state.stage,
        ...REVIEW_STAGES.includes(state.stage) ? {
            reviewStage: state.stage
        } : {},
        source: isWorkflowV2(state) ? "structured" : "legacy-markdown",
        sourceRefs,
        missingStructured,
        uiRequirement: {
            declared,
            isUi,
            applicableKnown,
            uiElementIds: [
                ...uiElementIds
            ].sort(),
            hasFrontendAssetChange: frontendAssetRefs.size > 0,
            frontendAssetRefs: [
                ...frontendAssetRefs
            ].sort()
        },
        scope: {
            requirementCount: requirements.length,
            reqIds: requirements,
            inScopeCount: requirements.length,
            outOfScopeCount: outOfScope,
            notDoByAngleCount: angleNotDo,
            ...state.changes.find((change)=>change.status === "open") ? {
                openChangeRequest: state.changes.find((change)=>change.status === "open").id
            } : {}
        },
        contracts: {
            ifCount: contractCount("IF"),
            fieldCount: contractCount("FIELD"),
            frameCount: contractCount("FRAME"),
            uiCount: contractCount("UI"),
            total: contractEntries.length,
            entryIds: contractEntries,
            from: contractEntries.length === 0 ? "none" : registryAvailable ? "registry" : Object.values(payloads).some((payload)=>Array.isArray(payload.contracts) && payload.contracts.length > 0 || payload.ui) ? "structured-payload" : "none",
            digest: sha256(contractEntries.join(","))
        },
        nfr,
        asyncLifecycle,
        buildToolchain,
        manualReview: {
            requiredCount: 0,
            acceptedItems,
            allAccepted: true
        },
        improvements: {
            count: 0,
            ...state.gaAnalysis.status === "completed" ? {
                gaAnalysisKind: state.gaAnalysis.itemIds.length > 0 ? "analyst" : "no-findings"
            } : state.gaAnalysis.status === "failed_recorded" ? {
                gaAnalysisKind: "failed_recorded"
            } : {}
        },
        availability: {
            hasPersistence: false,
            hasExternalInterface: contractEntries.length > 0,
            hasConcurrency: false
        },
        unknownFacts: [
            ...new Set(unknownFacts)
        ]
    };
    return {
        ...base,
        factsDigest: factsDigestOf(base)
    };
}
function uiRequirementKnown(applicableKnown, isUi, declared, uiElementCount) {
    if (declared === "yes" || declared === "no") return true;
    return applicableKnown && (isUi || uiElementCount === 0);
}
export function checklistItemApplicability(itemId, facts) {
    const item = flattenChecklistItems().find((entry)=>entry.id === itemId);
    if (!item || item.naAllowed !== true || !item.naFactKey) return "required";
    switch(item.naFactKey){
        case "uiRequirement":
            {
                const ui = facts.uiRequirement;
                if (ui.declared === "no" && facts.source === "structured") return "naAllowed";
                if (ui.applicableKnown && !ui.isUi && ui.uiElementIds.length === 0) return "naAllowed";
                return "required";
            }
        case "nfr.applicability":
            return facts.nfr.mode === "zero" && facts.nfr.zeroConfirmed && facts.nfr.confirmed ? "naAllowed" : "required";
        case "availability.reliability":
            {
                const a = facts.availability;
                return a.reliabilityApplicable === false && !a.hasPersistence && !a.hasExternalInterface && !a.hasConcurrency ? "naAllowed" : "required";
            }
        case "uiOrFrontendAsset":
            {
                const ui = facts.uiRequirement;
                return ui.applicableKnown && !ui.isUi && !ui.hasFrontendAssetChange ? "naAllowed" : "required";
            }
        case "asyncLifecycle":
            return facts.asyncLifecycle.known && facts.asyncLifecycle.declared === false ? "naAllowed" : "required";
        default:
            return "required";
    }
}
export function assertFactsBoundToCurrentArtifacts(facts, state, artifacts) {
    if (facts.requirementId !== state.id) {
        throw new Error(`[ERR-REV-055] 结构化适用性事实不属于当前需求：${facts.requirementId}（当前 ${state.id}）。`);
    }
    if (facts.factsDigest !== factsDigestOf(facts)) {
        throw new Error("[ERR-REV-055] 结构化适用性事实摘要不一致：factsDigest 与内容不符。");
    }
    if (isWorkflowV2(state) && facts.missingStructured.length > 0) {
        throw new Error(`[ERR-REV-055] 新需求结构化适用性事实来源缺失：${facts.missingStructured.join("、")}；请提交带结构化结构块的交付件后重新评审。`);
    }
    if (artifacts) {
        for (const [kind, content] of Object.entries(artifacts)){
            const ref = `artifact:${kind}:${sha256(content)}`;
            if (!facts.sourceRefs.includes(ref)) {
                throw new Error(`[ERR-REV-055] 结构化适用性事实未绑定当前交付件（${kind} 已变化）；请重新取材料并重算事实。`);
            }
        }
    }
}
