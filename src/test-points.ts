/**
 * Deterministic Design Test Point (TDP) catalog built ONLY from design deliverables (TODO 45).
 *
 * Every REQ acceptance criterion, acceptance-semantics row, contract entry, state transition,
 * error boundary, applicable NFR and declared delivery file becomes one stable `TDP-NNN` entry.
 * No code directory, dev-report, test-report or evidence is ever read here.
 */
import {
  buildDesignRegistry,
  CONTRACT_ENTRY_KINDS,
  entriesOfKinds,
  nfrEntries,
  type DesignRegistry,
} from "./design-registry.js";
import type { ExecutionMode } from "./types.js";
import { parseAllTables, parseSections, parseFirstTable, stableStringify, sha256, tableCell } from "./util.js";
import { parseNfrRows } from "./nfr-registry.js";
import { withSectionMode } from "./section-matcher.js";

export type TestDesignPointKind =
  | "acceptance"
  | "acceptance-semantics"
  | "contract"
  | "state-transition"
  | "error-boundary"
  | "nfr"
  | "delivery-file";

export const TEST_DESIGN_POINT_KINDS: TestDesignPointKind[] = [
  "acceptance",
  "acceptance-semantics",
  "contract",
  "state-transition",
  "error-boundary",
  "nfr",
  "delivery-file",
];

export type EvidenceMode = "automated" | "manual" | "review";
export const TDP_ID_FORMAT = /^TDP-\d{3}$/;

export interface TestDesignPoint {
  id: string;
  kind: TestDesignPointKind;
  sourceEntryIds: string[];
  nfrId?: string;
  nfrLabel?: string;
  designStatement: string;
  observableOracle: string;
  boundaryOrNegative: string;
  evidenceMode: EvidenceMode;
  priority: string;
  sourceSection: string;
}

export interface TestDesignPointCatalog {
  version: 1;
  mode: ExecutionMode;
  points: TestDesignPoint[];
  errors: string[];
  warnings: string[];
  counts: Record<TestDesignPointKind, number>;
  digest: string;
}

export interface TestPointBuildInput {
  mode: ExecutionMode;
  clarificationMarkdown?: string;
  p1Markdown?: string;
  p2Markdown?: string;
  simpleDesignMarkdown?: string;
  scope?: "p1" | "full";
  registry?: DesignRegistry;
  nfrIds?: Array<{ id: string; label: string }>;
}

const PLACEHOLDER = /^(无|暂无|待定|待确认|tbd|todo|n\/a|n\/?a|—|-|–|…|不适用|同上|见上|略|通过|正常|ok|okay)$/i;

function isPlaceholder(value: string | undefined): boolean {
  const text = (value ?? "").trim();
  return text.length < 2 || PLACEHOLDER.test(text);
}

function meaningful(value: string | undefined, min = 4): boolean {
  const text = (value ?? "").replace(/[\s，。；、,.;:：\-—_（）()]+/g, "");
  return text.length >= min && !PLACEHOLDER.test((value ?? "").trim());
}

function evidenceModeFrom(text: string): EvidenceMode {
  if (/(人工|走查|人工检查|manual)/i.test(text)) return "manual";
  if (/(代码评审|设计评审|评审|review)/i.test(text)) return "review";
  return "automated";
}

function sectionTitleOf(markdown: string | undefined, names: string[]): string {
  if (!markdown) return "";
  for (const section of parseSections(markdown)) {
    if (names.some((name) => section.normalized.includes(name.toLowerCase()))) {
      return section.title;
    }
  }
  return names[0] ?? "";
}

function semanticsRows(markdown: string | undefined): Array<{ req: string; entry: string; boundary: string; counter: string; owner: string }> {
  if (!markdown) return [];
  const section = parseSections(markdown).find((item) => item.normalized.includes("验收口径语义"));
  if (!section) return [];
  const table = parseFirstTable(section.body);
  if (!table) return [];
  const rows: Array<{ req: string; entry: string; boundary: string; counter: string; owner: string }> = [];
  for (const row of table.rows) {
    const req = tableCell(row, "REQ");
    if (!req) continue;
    rows.push({
      req,
      entry: tableCell(row, "判定入口"),
      boundary: tableCell(row, "边界条件"),
      counter: tableCell(row, "反证条件"),
      owner: tableCell(row, "阈值归属"),
    });
  }
  return rows;
}

export function extractTdpIds(text: string): string[] {
  const ids: string[] = [];
  for (const match of text.matchAll(/\bTDP-\d{3}\b/g)) {
    if (!ids.includes(match[0])) ids.push(match[0]);
  }
  return ids;
}

/** Concrete tokens of a TDP used for undifferentiated-coverage detection. */
export function tdpConcreteTokens(point: TestDesignPoint): string[] {
  const tokens = new Set<string>();
  for (const id of point.sourceEntryIds) tokens.add(id);
  const text = `${point.designStatement} ${point.observableOracle}`;
  for (const match of text.matchAll(/\b[A-Z]{2,5}-\d{3}\b/g)) tokens.add(match[0]);
  for (const match of text.matchAll(/(?:^|[^\w.])(\d+(?:\.\d+)?)/g)) {
    const value = match[1];
    if (value.length >= 1) tokens.add(value);
  }
  for (const match of text.matchAll(/["'`“”「」]([^"'`“”「」]{1,60})["'`“”「」]/g)) {
    if (match[1].trim().length >= 2) tokens.add(match[1].trim());
  }
  for (const match of text.matchAll(/(?:[\w.-]+\/)+[\w.-]+|#[\w-]+|\.[A-Za-z][\w-]+/g)) tokens.add(match[0]);
  for (const match of text.matchAll(/\b(?:POST|GET|PUT|DELETE)\s+\/[^\s，。]+/g)) tokens.add(match[0]);
  for (const match of text.matchAll(/(?:TypeError|Error|throw|reject|true|false|null|undefined|exit\s*[=:]?\s*\d+|status\s*[=:]?\s*\d+|HTTP\s*\d{3})/g)) {
    tokens.add(match[0]);
  }
  return [...tokens].filter((token) => token.trim().length >= 1);
}

export function designBasisDigest(input: {
  mode: ExecutionMode;
  clarificationMarkdown?: string;
  p1Markdown?: string;
  p2Markdown?: string;
  simpleDesignMarkdown?: string;
}): string {
  const hash = (value?: string) => sha256(value ?? "");
  return sha256(
    stableStringify({
      mode: input.mode,
      clarification: hash(input.clarificationMarkdown),
      p1: hash(input.p1Markdown),
      p2: hash(input.p2Markdown),
      simpleDesign: hash(input.simpleDesignMarkdown),
    }),
  );
}

export function buildTestPointCatalog(input: TestPointBuildInput): TestDesignPointCatalog {
  // Design TDP catalogs are always extracted with the enforced heading matcher so the digest is
  // stable across validation, design checks, material delivery and frozen-plan verification.
  return withSectionMode("enforced", () => buildTestPointCatalogInner(input));
}

function buildTestPointCatalogInner(input: TestPointBuildInput): TestDesignPointCatalog {
  const scope = input.scope ?? "full";
  const mode = input.mode;
  const registry =
    input.registry ??
    buildDesignRegistry({
      mode,
      clarificationMarkdown: input.clarificationMarkdown,
      p1Markdown: input.p1Markdown,
      p2Markdown: input.p2Markdown,
      simpleDesignMarkdown: input.simpleDesignMarkdown,
    });
  const errors: string[] = [...registry.errors];
  const warnings: string[] = [];
  const points: TestDesignPoint[] = [];
  const push = (
    kind: TestDesignPointKind,
    partial: Omit<TestDesignPoint, "id" | "kind">,
  ) => {
    points.push({
      id: `TDP-${String(points.length + 1).padStart(3, "0")}`,
      kind,
      ...partial,
    });
  };

  const designDoc = mode === "simple" ? "design-simple.md" : null;
  const semantics = semanticsRows(
    mode === "simple" ? input.simpleDesignMarkdown : input.clarificationMarkdown,
  );
  const semanticsByReq = new Map(semantics.map((row) => [row.req, row]));

  // ---- acceptance (REQ acceptance criteria)
  for (const entry of entriesOfKinds(registry, ["REQ"])) {
    if (!entry.row) continue;
    const acceptance = tableCell(entry.row, "验收标准").trim();
    const description = (tableCell(entry.row, "功能描述") || tableCell(entry.row, "描述")).trim();
    if (!meaningful(acceptance, 4)) {
      errors.push(`${entry.id} 验收标准为空或占位，无法生成验收测试点（TDP）。`);
      continue;
    }
    const sem = semanticsByReq.get(entry.id);
    const boundary = sem
      ? `${sem.boundary}；反证：${sem.counter}`
      : "";
    if (!sem || isPlaceholder(sem.boundary) || isPlaceholder(sem.counter) || isPlaceholder(sem.entry)) {
      errors.push(`${entry.id} 缺少可判定的验收口径语义（判定入口/边界条件/反证条件），无法生成验收测试点（TDP）。`);
      continue;
    }
    const priority = tableCell(entry.row, "优先级").trim() || "P2";
    const oracle = acceptance.replace(/^验收标准[:：]\s*/, "");
    push("acceptance", {
      sourceEntryIds: [entry.id],
      designStatement: `${description}；验收标准：${acceptance}`,
      observableOracle: oracle,
      boundaryOrNegative: boundary,
      evidenceMode: evidenceModeFrom(`${acceptance} ${boundary}`),
      priority,
      sourceSection: `${designDoc ?? "clarification.md"}#§功能需求`,
    });
  }

  // ---- acceptance-semantics
  for (const row of semantics) {
    if (isPlaceholder(row.entry) || isPlaceholder(row.boundary) || isPlaceholder(row.counter) || isPlaceholder(row.owner)) {
      errors.push(`${row.req} 验收口径语义存在占位/缺失项（判定入口/边界条件/反证条件/阈值归属须齐全可判定）。`);
      continue;
    }
    push("acceptance-semantics", {
      sourceEntryIds: [row.req],
      designStatement: `${row.req} 判定入口：${row.entry}；边界条件：${row.boundary}；反证条件：${row.counter}；阈值归属：${row.owner}`,
      observableOracle: row.entry,
      boundaryOrNegative: `${row.boundary}；反证：${row.counter}`,
      evidenceMode: evidenceModeFrom(`${row.entry} ${row.counter}`),
      priority: "P2",
      sourceSection: `${designDoc ?? "clarification.md"}#§验收口径语义`,
    });
  }

  // ---- contract entries (IF/FIELD/FRAME/UI)
  for (const entry of entriesOfKinds(registry, CONTRACT_ENTRY_KINDS)) {
    const row = entry.row ?? {};
    const cells = Object.entries(row)
      .filter(([, value]) => value && value.trim())
      .map(([key, value]) => `${key}: ${value.trim()}`)
      .join("；");
    const endpoints = ["生产端", "传输/承载", "传输帧", "消费端"]
      .map((name) => tableCell(row, name).trim())
      .filter(Boolean);
    const wiring = endpoints.length > 0 ? `；链路：${endpoints.join(" → ")}` : "";
    const oracle =
      entry.kind === "UI"
        ? `${entry.id} 元素按映射文件/选择器可见并可操作${wiring}`
        : `${entry.id} ${tableCell(row, "名称") || tableCell(row, "签名") || entry.id} 在生产端输出并在消费端断言（${cells || entry.id}）`;
    const errorCode = tableCell(row, "错误码").trim();
    const negative = `端点缺失/字段缺失/元素不可见时必须失败（断言失败或抛错）${errorCode && !isPlaceholder(errorCode) ? `，错误码 ${errorCode}` : ""}`;
    push("contract", {
      sourceEntryIds: [entry.id],
      designStatement: cells || entry.id,
      observableOracle: oracle,
      boundaryOrNegative: negative,
      evidenceMode: "automated",
      priority: "P2",
      sourceSection: `${entry.source}.md#${entry.section}`,
    });
  }

  if (scope === "full") {
    // ---- state-transition rows from state tables in any design source
    const docs: Array<{ name: string; markdown: string }> = [
      { name: "clarification.md", markdown: input.clarificationMarkdown ?? "" },
      { name: "design-p1.md", markdown: input.p1Markdown ?? "" },
      { name: "design-p2.md", markdown: input.p2Markdown ?? "" },
      { name: "design-simple.md", markdown: input.simpleDesignMarkdown ?? "" },
    ].filter((doc) => doc.markdown.trim().length > 0);
    for (const doc of docs) {
      for (const section of parseSections(doc.markdown)) {
        if (!section.normalized.includes("状态")) continue;
        const tables = parseAllTables(section.body);
        const stateTables = tables.filter((table) => {
          const headers = table.headers.map((header) => header.trim());
          return (
            headers.some((header) => header.includes("状态")) &&
            headers.some((header) => /触发|事件/.test(header)) &&
            headers.some((header) => /下一状态|状态/.test(header) && header.includes("状态"))
          );
        });
        if (stateTables.length === 0) {
          if (/状态(矩阵|迁移|转移)/.test(section.title) && !/(无状态|不适用|无状态机)/.test(section.body)) {
            errors.push(`${doc.name}#${section.title} 状态表无法解析（需含 状态/触发或事件/下一状态 列）；请补表或写明「无状态：理由」。`);
          }
          continue;
        }
        for (const table of stateTables) {
          for (const row of table.rows) {
            const state = tableCell(row, "状态").trim();
            if (!state) continue;
            const trigger =
              tableCell(row, "事件/触发").trim() ||
              tableCell(row, "触发").trim() ||
              tableCell(row, "事件").trim();
            const next = tableCell(row, "下一状态").trim();
            const guard = tableCell(row, "守卫").trim();
            const display = tableCell(row, "界面表现").trim() || tableCell(row, "动作").trim();
            if (!trigger || !next) {
              errors.push(`${doc.name}#${section.title} 状态行缺少触发或下一状态（状态「${state}」）。`);
              continue;
            }
            const statement = Object.entries(row)
              .filter(([, value]) => value && value.trim())
              .map(([key, value]) => `${key}: ${value.trim()}`)
              .join("；");
            push("state-transition", {
              sourceEntryIds: [],
              designStatement: statement,
              observableOracle: `状态「${state}」在触发「${trigger}」${guard ? `（守卫：${guard}）` : ""}下变为「${next}」${display ? `（${display}）` : ""}`,
              boundaryOrNegative: `在「${state}」收到非法/迟到/重复/乱序事件不得进入「${next}」（必须无操作/保持原状态或按守卫拒绝）`,
              evidenceMode: "automated",
              priority: "P2",
              sourceSection: `${doc.name}#${section.title}`,
            });
          }
        }
        // ---- error-boundary tables (exception/error/boundary rows)
        const errorTables = tables.filter((table) => {
          const headers = table.headers.map((header) => header.trim());
          return (
            headers.some((header) => /异常|错误|边界/.test(header)) &&
            headers.some((header) => /触发|条件/.test(header)) &&
            headers.some((header) => /预期|处理|响应/.test(header))
          );
        });
        for (const table of errorTables) {
          for (const row of table.rows) {
            const trigger =
              tableCell(row, "触发").trim() ||
              tableCell(row, "触发条件").trim() ||
              tableCell(row, "条件").trim();
            const expected =
              tableCell(row, "预期").trim() ||
              tableCell(row, "预期结果").trim() ||
              tableCell(row, "处理").trim() ||
              tableCell(row, "响应").trim();
            if (!trigger && !expected) continue;
            if (isPlaceholder(trigger) || isPlaceholder(expected)) {
              errors.push(`${doc.name}#${section.title} 异常/边界行缺少可判定的触发或预期结果。`);
              continue;
            }
            const statement = Object.entries(row)
              .filter(([, value]) => value && value.trim())
              .map(([key, value]) => `${key}: ${value.trim()}`)
              .join("；");
            push("error-boundary", {
              sourceEntryIds: [],
              designStatement: statement,
              observableOracle: expected,
              boundaryOrNegative: trigger,
              evidenceMode: evidenceModeFrom(`${expected} ${trigger}`),
              priority: "P2",
              sourceSection: `${doc.name}#${section.title}`,
            });
          }
        }
      }
    }
    // ---- error-boundary (IF declared error codes)
    for (const entry of entriesOfKinds(registry, ["IF"])) {
      const row = entry.row ?? {};
      const errorCode = tableCell(row, "错误码").trim();
      if (!errorCode || /^(无|—|-|n\/a)$/i.test(errorCode)) continue;
      const input = tableCell(row, "入参").trim() || tableCell(row, "参数").trim();
      const signature = tableCell(row, "签名").trim() || entry.id;
      push("error-boundary", {
        sourceEntryIds: [entry.id],
        designStatement: `${entry.id}（${signature}）错误码：${errorCode}`,
        observableOracle: `输入触发错误条件时返回/抛出 ${errorCode}，状态码/退出码符合声明且不产生副作用`,
        boundaryOrNegative: `非法输入${input ? `（不满足 ${input}）` : ""}时返回/抛出 ${errorCode} 且不产生副作用`,
        evidenceMode: "automated",
        priority: "P2",
        sourceSection: `${entry.source}.md#${entry.section}`,
      });
    }
  }

  // ---- NFR applicable metrics (zero applicable is valid)
  const nfrMarkdown = mode === "simple" ? input.simpleDesignMarkdown : input.clarificationMarkdown;
  const nfrRows = nfrMarkdown
    ? parseNfrRows(nfrMarkdown, mode === "simple" ? "simple-design" : "clarification").rows
    : [];
  const nfrRegistryEntries = nfrEntries(registry);
  for (const row of nfrRows) {
    if (!row.applicable) continue;
    if (isPlaceholder(row.indicator) || isPlaceholder(row.targetValue) || isPlaceholder(row.measureMethod)) {
      errors.push(`NFR 适用行（${row.category || "(空)"}）缺少可测的指标/目标值/测量方法，无法生成 NFR 测试点（TDP）。`);
      continue;
    }
    const nfrId =
      row.nfrId ||
      input.nfrIds?.find((item) => item.label.includes(row.indicator) || row.indicator.includes(item.label))?.id ||
      nfrRegistryEntries.find((entry) => entry.nfr?.indicator === row.indicator)?.id;
    const modeHint = evidenceModeFrom(`${row.measureMethod} ${row.response}`);
    push("nfr", {
      sourceEntryIds: nfrId ? [nfrId] : [],
      ...(nfrId ? { nfrId } : {}),
      nfrLabel: `${row.category}/${row.indicator}`,
      designStatement: `${row.category}｜${row.indicator}｜目标值 ${row.targetValue}｜测量 ${row.measureMethod}`,
      observableOracle: `目标值：${row.targetValue}；测量方法：${row.measureMethod}`,
      boundaryOrNegative: "未达标时不得判定通过，必须失败并记录实际测量值（不得编造通过）",
      evidenceMode: modeHint,
      priority: row.priority || "P2",
      sourceSection: `${designDoc ?? "clarification.md"}#§NFR`,
    });
  }

  // ---- delivery files
  const seenPaths = new Set<string>();
  for (const file of registry.files) {
    if (seenPaths.has(file.path)) continue;
    seenPaths.add(file.path);
    push("delivery-file", {
      sourceEntryIds: [...file.refs],
      designStatement: `${file.path}（必需交付文件，来源 ${file.source}#${file.section}）`,
      observableOracle: `代码目录下 ${file.path} 存在且非空（目录非空），可被加载/引用`,
      boundaryOrNegative: "文件缺失或为空时存在性测试必须失败（不得跳过）",
      evidenceMode: "automated",
      priority: "P2",
      sourceSection: `${file.source}.md#${file.section}`,
    });
  }

  const counts = Object.fromEntries(
    TEST_DESIGN_POINT_KINDS.map((kind) => [kind, points.filter((point) => point.kind === kind).length]),
  ) as Record<TestDesignPointKind, number>;
  const digest = sha256(stableStringify(points));
  return { version: 1, mode, points, errors, warnings, counts, digest };
}

export function renderTestPointCatalog(catalog: TestDesignPointCatalog): string {
  const lines = [
    `### 设计测试点目录（TDP） digest=${catalog.digest}（共 ${catalog.points.length} 条）`,
    "",
    "| TDP | 类型 | 来源条目 | 设计陈述 | 可观察 oracle | 边界/反证 | 证据模式 | 优先级 | 章节 |",
    "|---|---|---|---|---|---|---|---|---|",
  ];
  for (const point of catalog.points) {
    const cell = (value: string) => value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
    lines.push(
      `| ${point.id} | ${point.kind} | ${point.sourceEntryIds.join("、") || "—"} | ${cell(point.designStatement)} | ${cell(point.observableOracle)} | ${cell(point.boundaryOrNegative)} | ${point.evidenceMode} | ${point.priority} | ${cell(point.sourceSection)} |`,
    );
  }
  if (catalog.points.length === 0) lines.push("| （无设计测试点） | — | — | — | — | — | — | — | — |");
  return lines.join("\n");
}

/** Parse the TC ids and TDP ids declared in a test-plan markdown. */
export function planIdsFromMarkdown(markdown: string): { tcIds: string[]; tdpIds: string[] } {
  return withSectionMode("enforced", () => {
  const section = parseSections(markdown).find((item) => item.normalized.includes("测试用例"));
  const tcIds: string[] = [];
  const tdpIds: string[] = [];
  if (section) {
    const table = parseFirstTable(section.body);
    if (table) {
      for (const row of table.rows) {
        const id = tableCell(row, "ID").trim();
        if (/^TC-\d{3}$/.test(id) && !tcIds.includes(id)) tcIds.push(id);
        const tdpCell = tableCell(row, "设计测试点");
        for (const tdp of extractTdpIds(tdpCell)) if (!tdpIds.includes(tdp)) tdpIds.push(tdp);
      }
    }
  }
  return { tcIds, tdpIds };
  });
}
