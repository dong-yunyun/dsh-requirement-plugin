import { nowIso, sha256, stableStringify } from "./util.js";
import { evaluateChangeImpact } from "./change-impact.js";
function sortedBy(items, key) {
    return [
        ...items
    ].sort((a, b)=>key(a).localeCompare(key(b)));
}
export function buildPacketSemanticModel(packet) {
    return {
        requirements: sortedBy(packet.requirements, (item)=>item.id).map((item)=>({
                id: item.id,
                description: item.description,
                acceptance: item.acceptance,
                priority: item.priority
            })),
        acceptanceSemantics: sortedBy(packet.acceptanceSemantics, (item)=>item.reqId).map((item)=>({
                reqId: item.reqId,
                entry: item.entry,
                boundary: item.boundary,
                counterEvidence: item.counterEvidence,
                thresholdOwner: item.thresholdOwner,
                source: item.source,
                sourceRef: item.sourceRef
            })),
        scope: {
            inScope: [
                ...packet.scope.inScope
            ].map((item)=>item.trim()).filter(Boolean).sort(),
            outOfScope: sortedBy(packet.scope.outOfScope.map((item)=>({
                    item: item.item.trim(),
                    reason: (item.reason ?? "").trim(),
                    angle: item.angle ?? ""
                })), (item)=>`${item.item}|${item.angle}`),
            notDoByAngle: sortedBy(packet.scope.notDoByAngle.map((item)=>({
                    angle: item.angle.trim(),
                    decision: item.decision.trim(),
                    reason: (item.reason ?? "").trim()
                })), (item)=>item.angle),
            candidateVerdicts: sortedBy(packet.scope.candidateVerdicts.map((item)=>({
                    name: item.name.trim(),
                    verdict: item.verdict.trim(),
                    reason: (item.reason ?? "").trim()
                })), (item)=>item.name)
        },
        constraints: sortedBy(packet.constraints ?? [], (item)=>item.constraint).map((item)=>({
                constraint: item.constraint.trim(),
                classification: item.classification.trim(),
                source: item.source.trim()
            })),
        nfr: {
            applicabilityRecordId: packet.nfr.applicabilityRecordId ?? "",
            indicators: sortedBy(packet.nfr.indicators, (item)=>item.nfrId || item.indicator).map((item)=>({
                    nfrId: item.nfrId,
                    category: item.category,
                    indicator: item.indicator,
                    target: item.target,
                    measurement: item.measurement,
                    priority: item.priority,
                    applicability: item.applicability ?? ""
                }))
        },
        techStack: {
            stack: packet.techStack.stack.trim(),
            runtime: packet.techStack.runtime.trim(),
            sourceQuestionId: packet.techStack.sourceQuestionId.trim(),
            optionId: packet.techStack.optionId ?? ""
        },
        feasibility: {
            verdict: packet.feasibility.verdict,
            conditions: sortedBy(packet.feasibility.conditions, (item)=>item.text).map((item)=>({
                    text: item.text.trim(),
                    doneCriterion: (item.doneCriterion ?? "").trim()
                })),
            conditionsAccepted: packet.feasibility.conditionsAccepted === true,
            sourceQuestionId: packet.feasibility.sourceQuestionId ?? ""
        },
        questions: sortedBy(packet.questions, (item)=>item.id).map((item)=>({
                id: item.id,
                text: item.text.trim(),
                answer: item.answer.trim(),
                disposition: item.disposition,
                refs: [
                    ...item.refs ?? []
                ].map((ref)=>ref.trim()).sort()
            })),
        contracts: [],
        designInput: [],
        unresolved: sortedBy(packet.unresolved ?? [], (item)=>`${item.kind}|${item.ref}`).map((item)=>({
                kind: item.kind,
                ref: item.ref,
                note: (item.note ?? "").trim()
            }))
    };
}
export function semanticModelDigest(model) {
    return sha256(stableStringify(model));
}
const DOMAIN_MODEL_KEYS = {
    "req-acceptance": [
        "requirements"
    ],
    "acceptance-semantics": [
        "acceptanceSemantics"
    ],
    scope: [
        "scope"
    ],
    constraints: [
        "constraints"
    ],
    "nfr-applicability": [
        "nfr"
    ],
    "tech-stack": [
        "techStack"
    ],
    feasibility: [
        "feasibility"
    ],
    questions: [
        "questions"
    ],
    contracts: [
        "contracts"
    ],
    "design-input": [
        "designInput"
    ],
    other: [
        "unresolved"
    ]
};
export function packetDomainHashes(packet) {
    const model = buildPacketSemanticModel(packet);
    const out = {};
    for (const [domain, keys] of Object.entries(DOMAIN_MODEL_KEYS)){
        const slice = {};
        for (const key of keys)slice[key] = model[key];
        out[domain] = sha256(stableStringify(slice));
    }
    return out;
}
const KEYED_COLLECTIONS = {
    requirements: (item)=>String(item.id ?? ""),
    acceptanceSemantics: (item)=>String(item.reqId ?? ""),
    notDoByAngle: (item)=>String(item.angle ?? ""),
    candidateVerdicts: (item)=>String(item.name ?? ""),
    constraints: (item)=>String(item.constraint ?? ""),
    indicators: (item)=>String(item.nfrId || item.indicator || ""),
    conditions: (item)=>String(item.text ?? ""),
    questions: (item)=>String(item.id ?? "")
};
export function diffPacketSemantics(prev, next) {
    const changedPaths = [];
    const changedKeys = {};
    const recordKey = (collection, key)=>{
        if (!changedKeys[collection]) changedKeys[collection] = [];
        if (!changedKeys[collection].includes(key)) changedKeys[collection].push(key);
    };
    const walk = (a, b, path, collection)=>{
        if (stableStringify(a) === stableStringify(b)) return;
        if (Array.isArray(a) && Array.isArray(b)) {
            const collectionName = path.split(".").pop() ?? "";
            const effectiveCollection = collection ?? (KEYED_COLLECTIONS[collectionName] ? collectionName : undefined);
            const collectionNameSafe = effectiveCollection ?? "";
            const keyFn = effectiveCollection ? KEYED_COLLECTIONS[effectiveCollection] : undefined;
            if (keyFn) {
                const aMap = new Map(a.map((item)=>[
                        keyFn(item),
                        item
                    ]));
                const bMap = new Map(b.map((item)=>[
                        keyFn(item),
                        item
                    ]));
                const keys = [
                    ...new Set([
                        ...aMap.keys(),
                        ...bMap.keys()
                    ])
                ].sort();
                for (const key of keys){
                    const av = aMap.get(key);
                    const bv = bMap.get(key);
                    const itemPath = `${path}[${key}]`;
                    if (!av || !bv) {
                        changedPaths.push(itemPath);
                        recordKey(collectionNameSafe, key);
                        continue;
                    }
                    walk(av, bv, itemPath, effectiveCollection);
                    if (changedPaths.some((entry)=>entry === itemPath || entry.startsWith(`${itemPath}.`))) {
                        recordKey(collectionNameSafe, key);
                    }
                }
                return;
            }
            changedPaths.push(path);
            if (effectiveCollection) recordKey(effectiveCollection, "*");
            return;
        }
        if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
            const keys = [
                ...new Set([
                    ...Object.keys(a),
                    ...Object.keys(b)
                ])
            ].sort();
            for (const key of keys){
                walk(a[key], b[key], path ? `${path}.${key}` : key, collection);
            }
            return;
        }
        changedPaths.push(path);
    };
    walk(prev, next, "");
    for (const key of Object.keys(prev)){
        if (stableStringify(prev[key]) !== stableStringify(next[key])) {
            recordKey(key, "*");
        }
    }
    return {
        changedPaths: [
            ...new Set(changedPaths)
        ].sort(),
        changedKeys
    };
}
const TOP_LEVEL_DOMAINS = {
    requirements: "req-acceptance",
    acceptanceSemantics: "acceptance-semantics",
    scope: "scope",
    constraints: "constraints",
    nfr: "nfr-applicability",
    techStack: "tech-stack",
    feasibility: "feasibility",
    questions: "questions",
    contracts: "contracts",
    designInput: "design-input",
    unresolved: "other",
    openChangeRequest: "other"
};
export function classifyPacketChange(prev, next, options) {
    const nextModel = buildPacketSemanticModel(next);
    const toModelDigest = semanticModelDigest(nextModel);
    const base = {
        schemaVersion: 1,
        assessmentId: options.assessmentId,
        requirementId: next.requirementId,
        fromPacketVersion: prev?.packetVersion ?? null,
        toPacketVersion: next.packetVersion,
        fromSemanticHash: prev?.semanticHash,
        toSemanticHash: next.semanticHash,
        toModelDigest,
        computedBy: "plugin",
        computedAt: nowIso()
    };
    const applyReported = (assessment)=>{
        if (options.reported && options.reported.value === "wording" && assessment.changeClass === "semantic") {
            assessment.reported = options.reported;
            assessment.reason = assessment.reason ? `${assessment.reason}；自报 wording 与结构化语义 diff 不一致，已自动升级为 semantic（ERR-CLAR-066）` : "自报 wording 与结构化语义 diff 不一致，已自动升级为 semantic（ERR-CLAR-066）";
        } else if (options.reported) {
            assessment.reported = options.reported;
        }
        if (options.confirmedDowngrade) assessment.confirmedDowngrade = options.confirmedDowngrade;
        return assessment;
    };
    if (options.legacyUnavailable || !prev) {
        const assessment = {
            ...base,
            fromModelDigest: undefined,
            modelSource: "legacy-unavailable",
            changeClass: "semantic",
            domains: [
                "other"
            ],
            changedPaths: [
                "legacy.unavailable"
            ],
            affectedReqIds: [],
            affectedItemIds: [],
            impactClass: "conservative-full",
            invalidation: evaluateChangeImpact({
                changeClass: "semantic",
                domains: [
                    "other"
                ],
                impactClass: "conservative-full",
                affectedItemIds: []
            }),
            ambiguous: true,
            reason: "无结构化 packet 语义模型/旧文档：不能判定为 wording，按保守旧规则（任何变化全失效）+ 告警"
        };
        return applyReported(assessment);
    }
    const prevModel = buildPacketSemanticModel(prev);
    const fromModelDigest = semanticModelDigest(prevModel);
    if (fromModelDigest === toModelDigest) {
        const assessment = {
            ...base,
            fromModelDigest,
            modelSource: "canonical-md",
            changeClass: "wording-format",
            domains: [],
            changedPaths: [],
            affectedReqIds: [],
            affectedItemIds: [],
            impactClass: "audit-only",
            invalidation: evaluateChangeImpact({
                changeClass: "wording-format",
                domains: [],
                impactClass: "audit-only",
                affectedItemIds: []
            }, {}),
            ambiguous: false
        };
        return applyReported(assessment);
    }
    const diff = diffPacketSemantics(prevModel, nextModel);
    const topChanged = Object.keys(prevModel).filter((key)=>stableStringify(prevModel[key]) !== stableStringify(nextModel[key]));
    const domains = new Set();
    let ambiguous = false;
    for (const key of topChanged){
        const domain = TOP_LEVEL_DOMAINS[key];
        if (!domain || domain === "other") {
            domains.add("other");
            ambiguous = true;
        } else {
            domains.add(domain);
        }
    }
    for (const path of diff.changedPaths){
        const top = path.split(".")[0].split("[")[0];
        if (!TOP_LEVEL_DOMAINS[top]) {
            domains.add("other");
            ambiguous = true;
        }
    }
    const affectedReqIds = [
        ...new Set([
            ...diff.changedKeys.requirements ?? [],
            ...diff.changedKeys.acceptanceSemantics ?? [],
            ...topChanged.includes("questions") ? diff.changedPaths.filter((path)=>path.startsWith("questions[")).map((path)=>/^questions\[([^\]]+)\]/.exec(path)?.[1] ?? "").filter(Boolean).flatMap((questionId)=>{
                const question = next.questions.find((item)=>item.id === questionId);
                return (question?.refs ?? []).filter((ref)=>/^REQ-\d{3}$/.test(ref));
            }) : []
        ])
    ].filter((id)=>/^REQ-\d{3}$/.test(id));
    let questionsAuditOnly = false;
    if (domains.size === 1 && domains.has("questions")) {
        const changedQuestionIds = new Set((diff.changedKeys.questions ?? []).filter((id)=>id !== "*"));
        const allPathsQuestion = diff.changedPaths.every((path)=>path.startsWith("questions[") || path === "questions");
        const allNoImpact = [
            ...changedQuestionIds
        ].every((id)=>{
            if (id === "*") return false;
            const before = prev.questions.find((item)=>item.id === id);
            const after = next.questions.find((item)=>item.id === id);
            return after?.disposition === "no-impact" || before?.disposition === "no-impact";
        });
        if (allPathsQuestion && changedQuestionIds.size > 0 && allNoImpact) {
            questionsAuditOnly = true;
        } else if (allPathsQuestion) {
            for (const id of changedQuestionIds){
                const question = next.questions.find((item)=>item.id === id);
                for (const ref of question?.refs ?? []){
                    if (/^REQ-\d{3}$/.test(ref)) domains.add("req-acceptance");
                    else if (/^NFR-\d{3}$/.test(ref)) domains.add("nfr-applicability");
                    else domains.add("other");
                }
            }
            domains.delete("questions");
            const remaining = [
                ...domains
            ];
            if (remaining.length === 0) domains.add("other");
        }
    }
    let impactClass = ambiguous || domains.has("other") ? "conservative-full" : "domain-scoped";
    if (questionsAuditOnly) impactClass = "audit-only";
    if (!prev || !next || !prevModel) impactClass = "conservative-full";
    const invalidation = evaluateChangeImpact({
        changeClass: "semantic",
        domains: [
            ...domains
        ],
        impactClass,
        affectedItemIds: []
    }, {
        auditOnly: questionsAuditOnly
    });
    const assessment = {
        ...base,
        fromModelDigest,
        modelSource: "canonical-md",
        changeClass: "semantic",
        domains: [
            ...domains
        ],
        changedPaths: diff.changedPaths,
        affectedReqIds,
        affectedItemIds: [],
        impactClass,
        invalidation,
        ambiguous,
        ...ambiguous ? {
            reason: "语义 diff 无法唯一归类到已知域，按保守 conservative-full 处理"
        } : {}
    };
    return applyReported(assessment);
}
export function reportMismatch(assessment) {
    if (assessment.reported?.value === "wording" && assessment.changeClass === "semantic") {
        return {
            reported: "wording",
            effective: "semantic",
            message: "[ERR-CLAR-066] 自报 wording 但结构化语义 diff 为 semantic：插件已自动升级为 semantic（effectiveImpact=semantic），不得按 wording 放行。"
        };
    }
    return undefined;
}
export function clonePacketWithVersion(packet, version, overrides = {}) {
    return {
        ...packet,
        ...overrides,
        packetVersion: version
    };
}
