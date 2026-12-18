import { existsSync } from "node:fs";
import { buildDesignRegistry, entriesOfKinds, CONTRACT_ENTRY_KINDS } from "./design-registry.js";
import { readArtifact, requirementFile } from "./store.js";
import { buildTestPointCatalog, designBasisDigest as designBasisDigestOfInput, renderTestPointCatalog } from "./test-points.js";
import { executionMode, parseFirstTable, parseSections, sha256, stableStringify } from "./util.js";
import { readText } from "./util.js";
import { withSectionMode } from "./section-matcher.js";
export const DEFAULT_BASIS_PAGE_CHARS = 6000;
export const TEST_BASIS_MIN_PAGE_CHARS = 2000;
export const TEST_BASIS_MAX_PAGE_CHARS = 20000;
export function designBasisInput(state) {
    const read = (file)=>{
        const full = requirementFile(state.controlDir, state.id, file);
        return existsSync(full) ? readText(full) : "";
    };
    const mode = executionMode(state);
    const input = {
        mode,
        requirementMarkdown: read("requirement.md"),
        qaMarkdown: read("qa.md"),
        feasibilityMarkdown: read("feasibility.md")
    };
    if (mode === "simple") {
        input.simpleDesignMarkdown = read("design-simple.md");
    } else {
        input.clarificationMarkdown = read("clarification.md");
        input.p1Markdown = read("design-p1.md");
        input.p2Markdown = read("design-p2.md");
    }
    return input;
}
export function designFilesDigest(input) {
    return designBasisDigestOfInput({
        mode: input.mode,
        clarificationMarkdown: input.clarificationMarkdown,
        p1Markdown: input.p1Markdown,
        p2Markdown: input.p2Markdown,
        simpleDesignMarkdown: input.simpleDesignMarkdown
    });
}
export function designBasisDigest(state) {
    const input = designBasisInput(state);
    const catalog = buildCatalog(input);
    return sha256(stableStringify({
        design: designFilesDigest(input),
        requirement: sha256(input.requirementMarkdown),
        qa: sha256(input.qaMarkdown),
        feasibility: sha256(input.feasibilityMarkdown),
        catalogDigest: catalog.digest
    }));
}
export function buildCatalog(input) {
    return buildTestPointCatalog({
        mode: input.mode,
        clarificationMarkdown: input.clarificationMarkdown,
        p1Markdown: input.p1Markdown,
        p2Markdown: input.p2Markdown,
        simpleDesignMarkdown: input.simpleDesignMarkdown
    });
}
function sectionBody(markdown, keywords) {
    const section = parseSections(markdown).find((item)=>keywords.some((keyword)=>item.normalized.includes(keyword.toLowerCase())));
    return section?.body.trim();
}
function sectionTableText(markdown, keywords) {
    const body = sectionBody(markdown, keywords);
    if (!body) return undefined;
    const table = parseFirstTable(body);
    if (!table) return undefined;
    return [
        table.headers.join(" | "),
        ...table.rows.map((row)=>table.headers.map((h)=>row[h] ?? "").join(" | "))
    ].join("\n");
}
function registryText(registry) {
    const lines = [
        "| ID | 类型 | 来源 | 章节 | 引用 |",
        "|---|---|---|---|---|"
    ];
    for (const entry of registry.entries){
        lines.push(`| ${entry.id} | ${entry.kind} | ${entry.source} | ${entry.section} | ${entry.refs.join("、") || "—"} |`);
    }
    const files = registry.files.map((file)=>`- ${file.path}（${file.source}；来源 ${file.section}）`);
    lines.push("", `条目计数：${JSON.stringify(registry.counts)}`, "", "必需交付文件：", ...files.length ? files : [
        "- （无）"
    ]);
    if (registry.errors.length > 0) {
        lines.push("", "注册表错误：", ...registry.errors.map((error)=>`- ${error}`));
    }
    return lines.join("\n");
}
const DESIGN_INPUT_KEYS = new Set([
    "requirement.md",
    "qa.md",
    "feasibility.md",
    "clarification.md",
    "design-p1.md",
    "design-p2.md",
    "design-simple.md"
]);
export function buildTestBasisMaterial(state) {
    return withSectionMode("enforced", ()=>buildTestBasisMaterialInner(state));
}
function buildTestBasisMaterialInner(state) {
    const input = designBasisInput(state);
    const mode = input.mode;
    const registry = buildDesignRegistry({
        mode,
        clarificationMarkdown: input.clarificationMarkdown,
        p1Markdown: input.p1Markdown,
        p2Markdown: input.p2Markdown,
        simpleDesignMarkdown: input.simpleDesignMarkdown
    });
    const catalog = buildTestPointCatalog({
        mode,
        clarificationMarkdown: input.clarificationMarkdown,
        p1Markdown: input.p1Markdown,
        p2Markdown: input.p2Markdown,
        simpleDesignMarkdown: input.simpleDesignMarkdown,
        registry
    });
    if (catalog.errors.length > 0 || registry.errors.length > 0) {
        const all = [
            ...new Set([
                ...registry.errors,
                ...catalog.errors
            ])
        ];
        throw new Error(`[ERR-TEST-060] 设计测试点目录（TDP）生成失败，材料不可提交（fail-closed）；请由主控推进设计修正：\n${all.map((item)=>`- ${item}`).join("\n")}`);
    }
    const designMarkdown = mode === "simple" ? input.simpleDesignMarkdown ?? "" : input.clarificationMarkdown ?? "";
    const nfrSection = sectionBody(designMarkdown, [
        "非功能指标",
        "NFR 与设计响应",
        "NFR 指标与设计响应"
    ]);
    const semanticsSection = sectionTableText(designMarkdown, [
        "验收口径语义"
    ]);
    const constraintsSection = sectionTableText(designMarkdown, [
        "约束继承与新增"
    ]);
    const outOfScopeSection = sectionBody(designMarkdown, [
        "范围外"
    ]);
    const techStackSection = sectionBody(designMarkdown, [
        "技术栈与运行环境",
        "技术栈"
    ]);
    const contractEntries = entriesOfKinds(registry, CONTRACT_ENTRY_KINDS);
    const contractLines = contractEntries.map((entry)=>{
        const cells = entry.row ? Object.entries(entry.row).filter(([, value])=>value && value.trim()).map(([key, value])=>`${key}=${value.trim()}`).join("；") : "";
        return `- ${entry.id}（${entry.kind}，${entry.source}）：${cells}`;
    });
    const reopen = state.testPlanReopens?.at(-1);
    const sources = [
        "requirement.md",
        ...input.qaMarkdown.trim() ? [
            "qa.md"
        ] : [],
        "feasibility.md",
        ...mode === "simple" ? [
            "design-simple.md"
        ] : [
            "clarification.md",
            "design-p1.md",
            "design-p2.md"
        ],
        "design-registry",
        "tdp-catalog",
        "acceptance-semantics",
        "nfr",
        "contracts-ui",
        "constraints",
        "out-of-scope",
        "tech-stack",
        "design-freeze-status",
        ...reopen ? [
            "reopen-note"
        ] : []
    ];
    const lines = [
        "# 测试设计材料（插件生成）",
        "",
        "> 硬约束：你没有任何文件、搜索、命令、写入、提问或子代理工具；本材料是你唯一信息源（仅设计侧）。",
        "> 本材料不含源码/测试代码/git diff/dev-report/agents-guide/证据/test-report/缺陷记录/代码目录内容。",
        `> 需求：${state.id}；执行模式：${mode}；阶段：${state.stage}`,
        "",
        "## 原始需求 requirement.md",
        input.requirementMarkdown.trim() || "（该来源不存在：缺失本身是设计问题）",
        "",
        "## 澄清问答 qa.md",
        input.qaMarkdown.trim() || "（该来源不存在：缺失本身是设计问题）",
        "",
        "## 可行性 feasibility.md",
        input.feasibilityMarkdown.trim() || "（该来源不存在：缺失本身是设计问题）",
        "",
        "## 设计件（clarification / design-p1 / design-p2 或 design-simple）",
        ...mode === "simple" ? [
            "### design-simple.md",
            input.simpleDesignMarkdown?.trim() || "（该来源不存在）"
        ] : [
            "### clarification.md",
            input.clarificationMarkdown?.trim() || "（该来源不存在）",
            "",
            "### design-p1.md",
            input.p1Markdown?.trim() || "（该来源不存在）",
            "",
            "### design-p2.md",
            input.p2Markdown?.trim() || "（该来源不存在）"
        ],
        "",
        "## 设计条目注册表（插件生成）",
        registryText(registry),
        "",
        "## 设计测试点目录（TDP，插件生成）",
        `catalogDigest=${catalog.digest}`,
        renderTestPointCatalog(catalog),
        "",
        "## 验收口径语义（插件生成提取）",
        semanticsSection ?? "（缺失）",
        "",
        "## NFR（插件生成提取）",
        nfrSection ?? "（缺失）",
        "",
        "## 契约与界面元素（插件生成提取）",
        contractLines.length ? contractLines.join("\n") : "（无契约/界面条目）",
        "",
        "## 约束继承与新增（插件生成提取）",
        constraintsSection ?? "（缺失）",
        "",
        "## 范围外",
        outOfScopeSection ?? "（缺失）",
        "",
        "## 技术栈",
        techStackSection ?? "（缺失）",
        "",
        "## 设计冻结状态（只读元数据）",
        `- 设计件 sha256：${designFilesDigest(input)}`,
        `- 设计条目注册表 digest：${`sha256=${sha256(JSON.stringify(registry.entries))}`}`,
        `- TDP 目录 digest：${catalog.digest}`,
        ""
    ];
    if (reopen) {
        lines.push("## 重开说明", `- 时间：${reopen.at}；原因：${reopen.reason}；上一冻结版本：v${reopen.previousVersion}；上一冻结哈希：${reopen.previousFrozenHash}`, "- （不提供旧计划全文或实现信息；请仅依据当前设计材料设计，不得降低设计 oracle。）", "");
    }
    const text = lines.join("\n");
    const basisHash = sha256(stableStringify({
        design: designFilesDigest(input),
        requirement: sha256(input.requirementMarkdown),
        qa: sha256(input.qaMarkdown),
        feasibility: sha256(input.feasibilityMarkdown),
        catalogDigest: catalog.digest
    }));
    const digest = sha256(text);
    return {
        text,
        sources: sources.filter((item)=>item !== "qa.md" || input.qaMarkdown.trim().length > 0),
        basisHash,
        digest,
        catalog
    };
}
export function testBasisPageCount(text, pageChars) {
    if (text.length === 0) return 1;
    return Math.max(1, Math.ceil(text.length / pageChars));
}
export function testBasisPage(text, part, pageChars) {
    const total = testBasisPageCount(text, pageChars);
    if (!Number.isInteger(part) || part < 0 || part >= total) {
        throw new Error(`[ERR-REV-020] part=${String(part)} 超出范围：本次材料共 ${total} 页（有效页码 0–${total - 1}）。`);
    }
    return text.slice(part * pageChars, (part + 1) * pageChars);
}
export function testBasisBlockers(state, role, assignmentId) {
    const blockers = [];
    if (role !== "req-tester") {
        blockers.push("[ERR-REV-021] 仅 req-tester 可读取测试设计材料。");
        return blockers;
    }
    if (state.testDesignIsolation !== "enforced") {
        blockers.push("[ERR-REV-021] 旧需求（legacy）不启用隔离 assignment 与 req_test_basis。");
        return blockers;
    }
    const activeId = assignmentId ?? state.testDesignAssignmentId ?? state.testDesignAssignments?.filter((item)=>item.kind === "design-isolation" && item.status === "active").at(-1)?.assignmentId;
    if (!activeId) {
        blockers.push("[ERR-TEST-072] 当前没有 active 的 design-isolation assignment，不能提交 test-plan。");
        return blockers;
    }
    const delivery = (state.testBasisDeliveries ?? []).find((item)=>item.assignmentId === activeId && item.role === "req-tester");
    if (!delivery) {
        blockers.push("[ERR-TEST-075] 尚未取完设计侧材料（请先调用 req_test_basis 取完全部页面）。");
        return blockers;
    }
    let material;
    try {
        material = buildTestBasisMaterial(state);
    } catch (error) {
        blockers.push(error.message);
        return blockers;
    }
    if (delivery.basisHash !== material.basisHash || delivery.digest !== material.digest) {
        blockers.push("[ERR-REV-020] 设计材料已变化（basisHash/digest 不一致），请从 part 0 重新取材料。");
        return blockers;
    }
    const expectedParts = testBasisPageCount(material.text, delivery.pageChars);
    if (expectedParts !== delivery.totalParts) {
        blockers.push("[ERR-REV-020] 材料页数已变化，请重新取材料。");
        return blockers;
    }
    const missing = [];
    for(let part = 0; part < expectedParts; part += 1){
        if (!delivery.partsRead.includes(part)) missing.push(part);
    }
    if (missing.length > 0) {
        blockers.push(`[ERR-TEST-075] 设计侧材料尚未取完：缺少第 ${missing.join("、")} 页（共 ${expectedParts} 页）。`);
    }
    return blockers;
}
