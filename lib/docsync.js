import { copyFileSync, existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { STAGE_META } from "./constants.js";
import { assertRequirementId, atomicWrite, ensureDir, readText } from "./util.js";
import { git, identityArgs, isGitRepo } from "./git.js";
const SECRET_PATTERN = /(sk-[A-Za-z0-9_\-]{20,})/g;
export function redactSecrets(text) {
    return text.replace(SECRET_PATTERN, "sk-****");
}
export const DOC_FILES = [
    "requirement.md",
    "qa.md",
    "clarification.md",
    "feasibility.md",
    "design-simple.md",
    "design-p1.md",
    "design-p2.md",
    "traceability.md",
    "dev-report.md",
    "agents-guide.md",
    "test-plan.md",
    "test-report.md",
    "ga.md"
];
export const DOC_SUPPLEMENTS = [
    "design-supplement.md",
    "clarification-v2.md",
    "design-p1-v2.md",
    "design-p2-v2.md",
    "test-plan-v2.md",
    "review-findings.md"
];
const NON_DOCUMENTS = [
    "state.json",
    "events.jsonl",
    "scope-baseline.json",
    "evidence"
];
const DOC_LABELS = {
    "requirement.md": "原始需求与提出人信息",
    "qa.md": "澄清问答记录",
    "clarification.md": "澄清件（范围/验收/约束）",
    "feasibility.md": "可行性评估",
    "design-simple.md": "简易设计（澄清+设计合并，简易模式）",
    "design-p1.md": "一阶段（需求分析）设计",
    "design-p2.md": "二阶段（详细）设计",
    "traceability.md": "REQ→FP→TP 追溯矩阵",
    "dev-report.md": "开发完成报告（含验证证据）",
    "agents-guide.md": "AI 编码参考（同步到代码库根 AGENTS.md）",
    "test-plan.md": "测试计划",
    "test-report.md": "测试报告",
    "ga.md": "GA 交付文档",
    "design-supplement.md": "POST-GA 设计补充",
    "clarification-v2.md": "POST-GA 澄清补充",
    "design-p1-v2.md": "POST-GA 一阶段设计补充",
    "design-p2-v2.md": "POST-GA 二阶段设计补充",
    "test-plan-v2.md": "POST-GA 测试计划补充",
    "review-findings.md": "POST-GA 评审意见补充"
};
export function docsIndexMarkdown(meta, files) {
    const stageLabel = meta.stage ? STAGE_META[meta.stage]?.label : undefined;
    const rows = files.filter((file)=>file !== "README.md").map((file)=>`| \`${file}\` | ${file.startsWith("reviews/") ? "评审记录" : DOC_LABELS[file] ?? "文档"} |`);
    return [
        `# 需求交付文档：${meta.title || meta.id}`,
        "",
        `- 需求 ID：${meta.id}`,
        `- 类型：${meta.type ?? "(未知)"}`,
        `- 阶段：${meta.stage ?? "(未知)"}${stageLabel ? `（${stageLabel}）` : ""}`,
        `- 状态：${meta.status ?? "(未知)"}`,
        `- 事实源（权威）：\`.requirements/${meta.id}/\``,
        `- 本地导出副本（本目录）：\`docs/${meta.id}/\`（过程产物，默认不提交到代码仓库）`,
        "",
        "## 包含文件",
        "",
        "| 文件 | 说明 |",
        "|---|---|",
        ...rows,
        "",
        "## 说明",
        "",
        `本目录是需求文档的**本地导出副本**：\`.requirements/${meta.id}/\` 是插件写入的事实源（权威），`,
        "插件在交付件提交、评审提交与 GA 交付时把文档导出到这里供本地查阅（完整密钥已脱敏）。",
        "",
        "本目录属于**过程产物**，默认不自动提交到代码仓库（也不会产生 `docs(<需求ID>): …` 提交），",
        `避免需求过程文件进入 git 历史。查看权威文档请直接读 \`.requirements/${meta.id}/\`。`,
        "",
        "`state.json`、`events.jsonl`、`scope-baseline.json`、`evidence/**` 是运行状态与证据日志，",
        "不是文档资产，只存在于事实源目录，不进入本目录。",
        ""
    ].join("\n");
}
function copyRedactedFile(from, to) {
    let text;
    try {
        text = readText(from);
    } catch  {
        copyFileSync(from, to);
        return;
    }
    atomicWrite(to, redactSecrets(text));
}
function copyDirectory(source, target, prefix) {
    if (!existsSync(source)) return [];
    const copied = [];
    for (const entry of readdirSync(source, {
        withFileTypes: true
    })){
        const from = path.join(source, entry.name);
        const to = path.join(target, entry.name);
        if (entry.isDirectory()) {
            copied.push(...copyDirectory(from, to, `${prefix}${entry.name}/`));
            continue;
        }
        ensureDir(target);
        copyRedactedFile(from, to);
        copied.push(`${prefix}${entry.name}`);
    }
    return copied;
}
export function copyDocumentAssets(source, target, meta) {
    assertRequirementId(meta.id);
    ensureDir(target);
    for (const entry of NON_DOCUMENTS){
        rmSync(path.join(target, entry), {
            recursive: true,
            force: true
        });
    }
    const files = [];
    for (const file of [
        ...DOC_FILES,
        ...DOC_SUPPLEMENTS
    ]){
        const from = path.join(source, file);
        if (!existsSync(from)) continue;
        copyRedactedFile(from, path.join(target, file));
        files.push(file);
    }
    files.push(...copyDirectory(path.join(source, "reviews"), path.join(target, "reviews"), "reviews/"));
    atomicWrite(path.join(target, "README.md"), redactSecrets(docsIndexMarkdown(meta, [
        "README.md",
        ...files
    ])));
    return {
        target,
        files: [
            "README.md",
            ...files
        ]
    };
}
export function docMetaOf(state) {
    return {
        id: state.id,
        title: state.title,
        stage: state.stage,
        status: state.status,
        type: state.type
    };
}
export function exportRequirementDocs(state) {
    const source = path.join(state.controlDir, ".requirements", state.id);
    const target = path.join(state.codeDir, "docs", state.id);
    return copyDocumentAssets(source, target, docMetaOf(state));
}
export function commitRequirementDocs(state, reason, options = {}) {
    const id = assertRequirementId(state.id);
    if (!options.allowCommit) {
        return {
            skipped: true,
            warning: `需求文档副本 docs/${id}/ 属于过程产物，默认不提交到代码仓库（仅本地导出；事实源 .requirements/${id}/ 为权威副本）。`
        };
    }
    const cwd = state.codeDir;
    const relative = `docs/${id}`;
    try {
        if (!isGitRepo(cwd)) {
            return {
                warning: `代码目录不是 git 仓库，需求文档未提交：${cwd}`
            };
        }
        if (git(cwd, [
            "check-ignore",
            "-q",
            relative
        ], true).code === 0) {
            return {
                warning: `代码仓库忽略了 ${relative}（.gitignore 命中）。请让项目 .gitignore 放行 docs/${id}/；本次需求文档未提交。`
            };
        }
        const changed = git(cwd, [
            "status",
            "--porcelain",
            "--",
            relative
        ], true).stdout.trim();
        if (!changed) return undefined;
        git(cwd, [
            "add",
            "--",
            relative
        ]);
        const staged = git(cwd, [
            "diff",
            "--cached",
            "--name-only",
            "--",
            relative
        ], true).stdout.trim();
        if (!staged) return undefined;
        git(cwd, [
            "-c",
            "commit.gpgsign=false",
            ...identityArgs(cwd),
            "commit",
            "-m",
            `docs(${id}): ${reason}`,
            "--",
            relative
        ]);
        return {
            commit: git(cwd, [
                "rev-parse",
                "--short",
                "HEAD"
            ]).stdout
        };
    } catch (error) {
        return {
            warning: `需求文档提交失败：${error.message}`
        };
    }
}
export function syncRequirementDocs(state, reason, options = {}) {
    try {
        exportRequirementDocs(state);
        const outcome = commitRequirementDocs(state, reason, options);
        if (!outcome) return `- 需求文档无变化：docs/${state.id}`;
        if (outcome.skipped) {
            return `- 需求文档已导出到本地 docs/${state.id}/（过程产物，不提交 git；事实源 .requirements/${state.id}/）`;
        }
        if (outcome.warning) return `- 警告：需求文档未提交 —— ${outcome.warning}`;
        return `- 需求文档已提交 docs/${state.id}（commit ${outcome.commit}）`;
    } catch (error) {
        return `- 警告：需求文档导出失败 —— ${error.message}`;
    }
}
