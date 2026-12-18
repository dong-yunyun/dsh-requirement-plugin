import { issue } from "./issues.js";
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
function safeGitPath(file) {
    if (!file || file.includes("\0")) return false;
    if (/^[A-Za-z]:/.test(file) || file.startsWith("/") || file.startsWith("\\")) return false;
    return !file.split(/[\\/]/).some((segment)=>segment === "..");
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
        ...new Set(input.changed.map(normalized).filter(Boolean).filter(safeGitPath))
    ].sort();
    const declaredFiles = [
        ...new Set((input.declaredFiles ?? []).map(normalized).filter(Boolean).filter(safeGitPath))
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
    if (state.stage !== "code_review") {
        return {
            blockers: [],
            warnings: []
        };
    }
    let scope;
    try {
        scope = reviewScopeForState(state, "code_review");
    } catch (error) {
        const value = issue("ERR-GIT-004", {
            error: error.message
        }, "review-scope");
        return {
            blockers: [
                value.message
            ],
            warnings: [],
            issues: [
                value
            ]
        };
    }
    const blockers = [];
    const warnings = [];
    const issues = [];
    for (const file of scope.unlisted){
        if (acceptsScopePath(state, file)) {
            const value = issue("ERR-GIT-003", {
                file
            }, "review-scope");
            issues.push(value);
            warnings.push(value.message);
            continue;
        }
        const value = issue("ERR-GIT-002", {
            file,
            declared: scope.declaredFiles.length
        }, "review-scope");
        issues.push(value);
        blockers.push(value.message);
    }
    return issues.length > 0 ? {
        blockers,
        warnings,
        issues
    } : {
        blockers,
        warnings
    };
}
