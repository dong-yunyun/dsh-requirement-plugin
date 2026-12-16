/**
 * Mandatory UI/GUI design chapters: low-fidelity diagram + element list (clarification/simple),
 * wireframe/layout + state matrix (design-p1/simple) and element mapping + delivery file list
 * (design-p2/simple). Non-UI requirements are never forced into these chapters.
 */
import type { MarkdownTable } from "./util.js";
import { parseAllTables, tableCell } from "./util.js";
import {
  clarificationUiElementIds,
  extractDesignUiIds,
  extractPathTokens,
  hasHeader,
  isUiRequirement,
  matchingSectionBodies,
  UI_ELEMENT_HEADERS,
  UI_FILE_LIST_HEADERS,
  UI_LAYOUT_KEYWORDS,
  UI_MAPPING_HEADERS,
  UI_STATE_MATRIX_HEADERS,
  uiRequirementDeclaration,
} from "./ui-design.js";

export interface UiValidationOut {
  errors: string[];
  warnings: string[];
}

function present(value: string): boolean {
  return value.trim().length > 0 && !/^(—|-|n\/a|none|\.\.\.|…)$/i.test(value.trim());
}

function tableHasAll(table: MarkdownTable, headers: string[]): boolean {
  return headers.every((header) => hasHeader(table.headers, header));
}

/** A verifiable diagram: a non-empty fenced code block (``` or ~~~) or a Markdown image reference. */
export function hasDiagram(text: string): boolean {
  for (const match of text.matchAll(/(?:```|~~~)[^\n]*\n([\s\S]*?)(?:```|~~~)/g)) {
    if (match[1].trim().length >= 5) return true;
  }
  return /!\[[^\]]*\]\([^)\s]+\)\s*/.test(text);
}

function hasUiDeclarationFlag(markdown: string): boolean {
  return uiRequirementDeclaration(markdown) !== undefined;
}

/**
 * Clarification / simple-design UI chapters: low-fidelity diagram and interface element list.
 * `label` prefixes errors so the clarification and merged design name their own artifact.
 */
export function checkUiElementArtifacts(
  markdown: string,
  label: string,
  out: UiValidationOut,
): void {
  const diagramBodies = matchingSectionBodies(markdown, ["界面示意", "页面流向", "低保真", "界面需求"]);
  if (!diagramBodies.some((body) => hasDiagram(body))) {
    out.errors.push(
      `${label}缺少低保真界面示意图或页面流向图：界面类需求必须提供可验证的图代码块（mermaid/ASCII）或图片引用（如 \`\`\`mermaid / ~~~text / ![示意图](path)）。`,
    );
  }
  const bodies = matchingSectionBodies(markdown, ["界面示意", "界面元素清单", "界面需求", "低保真"]);
  const tables = (bodies.length ? bodies : [markdown]).flatMap((body) => parseAllTables(body));
  const elementTables = tables.filter(
    (table) =>
      hasHeader(table.headers, "元素ID") &&
      (hasHeader(table.headers, "目标视口") || hasHeader(table.headers, "操作路径")),
  );
  if (elementTables.length === 0) {
    out.errors.push(
      `${label}缺少界面元素清单表格：列必须包含 元素ID | 区域 | 必需元素 | 状态 | 操作路径 | 目标视口。`,
    );
    return;
  }
  const seen = new Set<string>();
  for (const table of elementTables) {
    for (const header of UI_ELEMENT_HEADERS) {
      if (!hasHeader(table.headers, header)) {
        out.errors.push(`${label}界面元素清单表格缺少列：${header}`);
      }
    }
    for (const row of table.rows) {
      const id = tableCell(row, "元素ID").trim();
      if (!/^UI-\d{3}$/.test(id)) {
        out.errors.push(`${label}界面元素清单的元素ID非法：「${id || "(空)"}」，期望 UI-001。`);
        continue;
      }
      if (seen.has(id)) {
        out.errors.push(`${label}界面元素清单的元素ID重复：${id}。`);
        continue;
      }
      seen.add(id);
      for (const column of ["区域", "必需元素", "状态", "操作路径", "目标视口"]) {
        const value = tableCell(row, column).trim();
        if (!present(value)) {
          out.errors.push(`${label}界面元素 ${id} 缺少「${column}」。`);
        }
      }
      const viewport = tableCell(row, "目标视口").trim();
      if (present(viewport) && !/\d{3,4}\s*[x×*]\s*\d{3,4}/i.test(viewport)) {
        out.errors.push(
          `${label}界面元素 ${id} 的「目标视口」必须给出明确尺寸（如 1280x800），当前：「${viewport}」。`,
        );
      }
    }
  }
  if (seen.size === 0) {
    out.errors.push(`${label}界面元素清单没有任何 UI-NNN 元素行。`);
  }
}

export function checkUiClarification(markdown: string, out: UiValidationOut): void {
  if (!isUiRequirement(markdown)) return;
  if (!hasUiDeclarationFlag(markdown)) {
    out.warnings.push(
      "未显式声明「界面类需求：是/否」，已按功能需求/功能原型中的界面关键词判定为界面类需求；建议在澄清件显式声明。",
    );
  }
  checkUiElementArtifacts(markdown, "澄清件", out);
}

function checkLayoutAndState(
  markdown: string,
  label: string,
  out: UiValidationOut,
): void {
  const bodies = matchingSectionBodies(markdown, ["线框", "布局图", "界面布局", "状态矩阵"]);
  if (bodies.length === 0) {
    out.errors.push(
      `${label}缺少详细线框图/布局图与交互流程状态矩阵章节（如「界面线框、布局与状态矩阵」）。`,
    );
    return;
  }
  const text = bodies.join("\n");
  if (!bodies.some((body) => hasDiagram(body))) {
    out.errors.push(
      `${label}缺少详细线框图/布局图：界面类需求必须给出可验证的图代码块（mermaid/ASCII）或图片引用。`,
    );
  }
  for (const keyword of UI_LAYOUT_KEYWORDS) {
    if (!keyword.pattern.test(text)) {
      out.errors.push(`${label}线框/布局图缺少：${keyword.label}（区域位置与层级、固定尺寸或栅格、最小视口、滚动策略、颜色/字体规范、状态样式）。`);
    }
  }
  const tables = bodies.flatMap((body) => parseAllTables(body));
  const stateTables = tables.filter((table) => tableHasAll(table, UI_STATE_MATRIX_HEADERS));
  if (stateTables.length === 0) {
    out.errors.push(
      `${label}缺少交互流程与状态矩阵表格：列必须包含 状态 | 触发 | 界面表现 | 操作 | 下一状态。`,
    );
    return;
  }
  let rows = 0;
  for (const table of stateTables) {
    for (const header of UI_STATE_MATRIX_HEADERS) {
      if (!hasHeader(table.headers, header)) {
        out.errors.push(`${label}状态矩阵表缺少列：${header}`);
      }
    }
    for (const row of table.rows) {
      const state = tableCell(row, "状态").trim();
      if (!present(state)) {
        out.errors.push(`${label}状态矩阵存在缺少「状态」的行。`);
        continue;
      }
      rows += 1;
      for (const column of ["触发", "界面表现", "操作", "下一状态"]) {
        const value = tableCell(row, column).trim();
        if (!present(value) || value.length < 2) {
          out.errors.push(`${label}状态矩阵「${state}」缺少可判定的「${column}」。`);
        }
      }
    }
  }
  if (rows === 0) {
    out.errors.push(`${label}状态矩阵没有数据行。`);
  }
}

export function checkUiP1(markdown: string, clarificationMarkdown: string, out: UiValidationOut): void {
  if (!isUiRequirement(clarificationMarkdown)) return;
  checkLayoutAndState(markdown, "第一阶段设计", out);
}

function checkMappingAndFiles(
  markdown: string,
  elementListMarkdown: string,
  label: string,
  out: UiValidationOut,
): void {
  const elementIds = clarificationUiElementIds(elementListMarkdown);

  // ---- interface element mapping table
  const mappingBodies = matchingSectionBodies(markdown, ["界面元素映射"]);
  const mappingTables = mappingBodies.flatMap((body) => parseAllTables(body));
  const mappingTable = mappingTables.find(
    (table) => hasHeader(table.headers, "元素ID") && hasHeader(table.headers, "DOM"),
  );
  const mappingIds = new Set<string>();
  const mappingFiles = new Set<string>();
  if (!mappingTable) {
    out.errors.push(
      `${label}缺少界面元素映射表：列为 元素ID | 区域/元素 | DOM选择器/CSS | 文件 | 接口字段/帧字段 | 状态，且每个界面元素必须分配稳定 UI-NNN。`,
    );
  } else {
    for (const header of UI_MAPPING_HEADERS) {
      if (!hasHeader(mappingTable.headers, header)) {
        out.errors.push(`${label}界面元素映射表缺少列：${header}`);
      }
    }
    const seen = new Set<string>();
    for (const row of mappingTable.rows) {
      const id = tableCell(row, "元素ID").trim();
      if (!/^UI-\d{3}$/.test(id)) {
        out.errors.push(`${label}界面元素映射表的元素ID非法：「${id || "(空)"}」，期望 UI-001。`);
        continue;
      }
      if (seen.has(id)) {
        out.errors.push(`${label}界面元素映射表的元素ID重复：${id}。`);
        continue;
      }
      seen.add(id);
      mappingIds.add(id);
      const fileCell = tableCell(row, "文件") || tableCell(row, "文件路径");
      const files = extractPathTokens(fileCell);
      if (files.length === 0) {
        out.errors.push(`${label}界面元素映射表 ${id} 缺少可识别的实现文件路径（相对路径，如 src/ui.js）。`);
      }
      for (const file of files) mappingFiles.add(file);
      const dom = tableCell(row, "DOM") || tableCell(row, "选择器") || tableCell(row, "CSS");
      if (!present(dom)) {
        out.errors.push(`${label}界面元素映射表 ${id} 缺少 DOM 选择器/CSS 映射。`);
      }
      const fields = tableCell(row, "接口字段") || tableCell(row, "帧字段") || tableCell(row, "字段");
      if (!present(fields)) {
        out.errors.push(`${label}界面元素映射表 ${id} 缺少接口字段/帧字段映射（无字段写「无」）。`);
      }
    }
    if (seen.size === 0) {
      out.errors.push(`${label}界面元素映射表没有任何 UI-NNN 元素行。`);
    }
  }

  // ---- delivery file list
  const fileBodies = matchingSectionBodies(markdown, ["交付文件清单"]);
  const fileTables = fileBodies.flatMap((body) => parseAllTables(body));
  const fileTable = fileTables.find(
    (table) => hasHeader(table.headers, "文件路径") || hasHeader(table.headers, "路径"),
  );
  const filePaths = new Set<string>();
  const fileRefs = new Set<string>();
  if (!fileTable) {
    out.errors.push(
      `${label}缺少交付文件清单：列为 文件路径 | 职责 | 对应元素/区域（列出必须交付的真实前端/界面相对路径）。`,
    );
  } else {
    for (const header of UI_FILE_LIST_HEADERS) {
      if (!hasHeader(fileTable.headers, header)) {
        out.errors.push(`${label}交付文件清单缺少列：${header === "对应元素" ? "对应元素/区域" : header}`);
      }
    }
    for (const row of fileTable.rows) {
      const pathCell = tableCell(row, "文件路径") || tableCell(row, "路径") || tableCell(row, "文件");
      const paths = extractPathTokens(pathCell);
      if (paths.length === 0) {
        out.errors.push(`${label}交付文件清单存在缺少可识别相对文件路径的行：「${pathCell || "(空)"}」。`);
      }
      for (const file of paths) filePaths.add(file);
      if (tableCell(row, "职责").trim().length < 2) {
        out.errors.push(`${label}交付文件清单 ${paths.join("、") || "(空)"} 缺少「职责」。`);
      }
      const refText =
        tableCell(row, "对应元素") || tableCell(row, "对应区域") || tableCell(row, "区域") || "";
      if (refText.trim().length < 2) {
        out.errors.push(`${label}交付文件清单 ${paths.join("、") || "(空)"} 缺少「对应元素/区域」。`);
      }
      for (const id of extractDesignUiIds(refText)) fileRefs.add(id);
    }
    if (filePaths.size === 0) {
      out.errors.push(`${label}交付文件清单没有任何文件行。`);
    }
  }

  // ---- element list -> mapping -> delivery file list
  const missingMapping = elementIds.filter((id) => !mappingIds.has(id));
  if (missingMapping.length > 0) {
    out.errors.push(
      `${label}界面元素映射表缺少界面元素清单中的元素：${missingMapping.join("、")}。界面元素清单中的每个 UI-NNN 都必须映射到 DOM/文件/接口字段/帧字段。`,
    );
  }
  const notInFileList = elementIds.filter((id) => !fileRefs.has(id));
  if (notInFileList.length > 0) {
    out.errors.push(
      `${label}交付文件清单没有覆盖界面元素清单中的元素：${notInFileList.join("、")}。请在「对应元素/区域」列引用对应 UI-NNN。`,
    );
  }
  const missingFromFileList = [...mappingFiles].filter((file) => !filePaths.has(file));
  if (missingFromFileList.length > 0) {
    out.errors.push(
      `${label}界面元素映射表引用的实现文件未列入交付文件清单：${missingFromFileList.join("、")}。`,
    );
  }
}

export function checkUiP2(markdown: string, clarificationMarkdown: string, out: UiValidationOut): void {
  if (!isUiRequirement(clarificationMarkdown)) return;
  checkMappingAndFiles(markdown, clarificationMarkdown, "第二阶段设计", out);
}

/** Merged simple design carries the same UI chapters as clarification + P1 + P2, at top level. */
export function checkUiSimpleDesign(markdown: string, out: UiValidationOut): void {
  if (!isUiRequirement(markdown)) return;
  if (!hasUiDeclarationFlag(markdown)) {
    out.warnings.push(
      "未显式声明「界面类需求：是/否」，已按功能需求/功能原型中的界面关键词判定为界面类需求；建议在 §1.1 显式声明。",
    );
  }
  checkUiElementArtifacts(markdown, "简易设计", out);
  checkLayoutAndState(markdown, "简易设计", out);
  checkMappingAndFiles(markdown, markdown, "简易设计", out);
}
