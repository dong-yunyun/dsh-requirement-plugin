import { classifyDeliverable } from "./deliverables.js";
import { buildDesignRegistry } from "./design-registry.js";
import { readArtifact } from "./store.js";
import { executionMode } from "./util.js";
import { changedFilesAll, isGitRepo, reviewScopeFingerprint } from "./git.js";
const THIRD_PARTY_SEGMENTS = /(^|\/)(node_modules|vendor|\.rust|\.toolchain|\.venv|third_party|third-party|bower_components)(\/|$)/;
const KIND_REASONS = {
    test: "测试源码，不属于代码评审的检视目标（在 test_code_review 阶段检视）",
    source: "产品源码，不属于测试代码评审的检视目标（在 code_review 阶段检视）",
    lockfile: "锁文件/依赖版本固定文件，属于允许入库的依赖声明但非源码检视目标",
    script: "构建/工具脚本，非产品源码交付件",
    config: "配置文件，非源码检视目标",
    doc: "文档，非源码检视目标"
};
function normalized(file) {
    return file.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
}
function reasonFor(classification) {
    if (!classification.allowed) {
        const label = classification.category === "output" ? "结果产物" : "过程产物";
        return `${label}（${classification.label ?? classification.rule ?? "禁止入库"}；规则 ${classification.rule ?? "unknown"}），不属于源码交付检视目标`;
    }
    const base = KIND_REASONS[classification.kind] ?? "非本阶段源码交付检视目标";
    if (classification.kind === "test" && classification.allowed) {
        return base;
    }
    return base;
}
export function resolveReviewScope(input) {
    const stage = input.stage;
    const changed = [
        ...new Set(input.changed.map(normalized).filter(Boolean))
    ].sort();
    const declaredFiles = [
        ...new Set((input.declaredFiles ?? []).map(normalized).filter(Boolean))
    ];
    const declared = new Set(declaredFiles);
    const included = [];
    const excluded = [];
    for (const file of changed){
        if (THIRD_PARTY_SEGMENTS.test(file)) {
            excluded.push({
                path: file,
                category: "third_party",
                reason: "第三方依赖/工具链缓存（非第一方源码交付件）"
            });
            continue;
        }
        const classification = classifyDeliverable(file);
        const allowedInStage = classification.allowed && (stage === "code_review" && classification.kind === "source" || stage === "test_code_review" && classification.kind === "test");
        if (allowedInStage) {
            included.push(file);
        } else {
            excluded.push({
                path: file,
                category: classification.allowed ? classification.kind : classification.category ?? "process",
                reason: reasonFor(classification)
            });
        }
    }
    const unlisted = stage === "code_review" && declaredFiles.length > 0 ? included.filter((file)=>!declared.has(file)) : [];
    return {
        stage,
        included,
        excluded,
        declaredFiles,
        unlisted
    };
}
export function designDeclaredFiles(state) {
    try {
        const simple = executionMode(state) === "simple";
        const read = (kind)=>readArtifact(state.controlDir, state.id, kind) ?? undefined;
        const registry = simple ? buildDesignRegistry({
            mode: "simple",
            simpleDesignMarkdown: read("simple-design")
        }) : buildDesignRegistry({
            mode: "standard",
            clarificationMarkdown: read("clarification"),
            p1Markdown: read("design-p1"),
            p2Markdown: read("design-p2")
        });
        return [
            ...new Set(registry.files.map((file)=>normalized(file.path)).filter(Boolean))
        ];
    } catch  {
        return [];
    }
}
function requirementChangedFiles(state) {
    if (!state.baseCommit || !isGitRepo(state.codeDir)) return [];
    return changedFilesAll(state.codeDir, state.baseCommit);
}
export function reviewScopeForState(state, stage) {
    return resolveReviewScope({
        stage,
        changed: requirementChangedFiles(state),
        declaredFiles: designDeclaredFiles(state)
    });
}
export function reviewScopeHash(state, stage) {
    if (!state.baseCommit) return "no-base-review-scope";
    const scope = reviewScopeForState(state, stage);
    if (scope.included.length === 0) return "no-review-scope";
    return reviewScopeFingerprint(state.codeDir, state.baseCommit, scope.included);
}
function acceptsScopePath(state, file) {
    const wanted = `scope:${file}`;
    return (state.escalations ?? []).some((escalation)=>escalation.status === "resolved" && (escalation.acceptedItems ?? []).some((item)=>item.trim() === wanted || item.trim() === "scope:*" || item.trim() === "*" || item.trim() === "全部"));
}
export function reviewScopeBlockers(state) {
    if (state.stage !== "code_review" && state.stage !== "test_code_review") {
        return {
            blockers: [],
            warnings: []
        };
    }
    if (state.stage !== "code_review") return {
        blockers: [],
        warnings: []
    };
    let scope;
    try {
        scope = reviewScopeForState(state, "code_review");
    } catch (error) {
        return {
            blockers: [
                `无法解析评审范围：${error.message}`
            ],
            warnings: []
        };
    }
    const blockers = [];
    const warnings = [];
    for (const file of scope.unlisted){
        if (acceptsScopePath(state, file)) {
            warnings.push(`代码评审范围蔓延已由真人接受：${file} 不在设计交付文件清单中（acceptedItems scope:${file}）。`);
            continue;
        }
        blockers.push(`代码评审范围蔓延：产品源码改动 ${file} 未在设计的交付文件清单中声明（已声明 ${scope.declaredFiles.length} 个文件）。` + `请移除该改动、补齐设计（走变更流程/重新设计），或由真人 req_escalate(action="resolve", acceptedItems=["scope:${file}"]) 明确接受。`);
    }
    return {
        blockers,
        warnings
    };
}
