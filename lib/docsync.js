import { copyFileSync, existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { STAGE_META } from "./constants.js";
import { assertRequirementId, atomicWrite, ensureDir, readText } from "./util.js";
import { redactSecrets } from "./redact.js";
import { resolveInside } from "./paths.js";
import { requirementDir } from "./requirement-paths.js";
export { redactSecrets };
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
        const from = resolveInside(source, entry.name).absolute;
        const to = resolveInside(target, entry.name).absolute;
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
    const sourceRoot = resolveInside(source, ".").real;
    const targetRoot = resolveInside(target, ".").absolute;
    ensureDir(targetRoot);
    for (const entry of NON_DOCUMENTS){
        rmSync(resolveInside(targetRoot, entry).absolute, {
            recursive: true,
            force: true
        });
    }
    const files = [];
    for (const file of [
        ...DOC_FILES,
        ...DOC_SUPPLEMENTS
    ]){
        const from = resolveInside(sourceRoot, file).absolute;
        if (!existsSync(from)) continue;
        copyRedactedFile(from, resolveInside(targetRoot, file).absolute);
        files.push(file);
    }
    files.push(...copyDirectory(resolveInside(sourceRoot, "reviews").absolute, resolveInside(targetRoot, "reviews").absolute, "reviews/"));
    atomicWrite(resolveInside(targetRoot, "README.md").absolute, redactSecrets(docsIndexMarkdown(meta, [
        "README.md",
        ...files
    ])));
    return {
        target: targetRoot,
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
    const source = requirementDir(state.controlDir, state.id);
    const target = resolveInside(state.codeDir, `docs/${state.id}`).absolute;
    return copyDocumentAssets(source, target, docMetaOf(state));
}
export function commitRequirementDocs(state) {
    const id = assertRequirementId(state.id);
    return {
        skipped: true,
        warning: `需求文档副本 docs/${id}/ 属于过程产物，永不提交到代码仓库（仅本地导出；事实源 .requirements/${id}/ 为权威副本）。`
    };
}
export function syncRequirementDocs(state) {
    try {
        exportRequirementDocs(state);
        commitRequirementDocs(state);
        return `- 需求文档已导出到本地 docs/${state.id}/（过程产物，不提交 git；事实源 .requirements/${state.id}/）`;
    } catch (error) {
        return `- 警告：需求文档导出失败 —— ${error.message}`;
    }
}
