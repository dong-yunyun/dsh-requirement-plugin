/**
 * TODO 87 / M6: contract producer → carrier → consumer runtime result binding.
 *
 * Test/adaptor output prints one `REQ_CONTRACT_RESULT {json}` line per contract result. The plugin
 * parses those lines into Evidence.contractResults and the testing/GA gate checks every contract
 * item (IF/FIELD/FRAME/UI/ERRBRANCH) has a passing, current-fingerprint result with all three
 * endpoints verified and negative coverage for field/frame/UI contracts.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { RequirementState } from "./types.js";
import {
  buildDesignGraph,
  type DesignGraph,
} from "./design-graph.js";
import { readArtifact } from "./store.js";
import { executionMode } from "./util.js";
import { sectionModeForState, withSectionMode } from "./section-matcher.js";
import { resolveSymbol } from "./symbol-resolve.js";
import { evidenceBlocker, type EvidenceBlocker } from "./evidence-model.js";
import { slotContextForState, evidenceFreshForSlot, slotOfEvidenceKind } from "./slot-matrix.js";
import { currentDesignRevision } from "./design-revisions.js";
import { isWorkflowV2 } from "./workflow-version.js";

export interface ContractEndpointProof {
  file?: string;
  symbol?: string;
  field?: string;
  selector?: string;
  entry?: string;
  verified: boolean;
  observed?: string;
  tcId?: string;
}

export interface ContractRuntimeResult {
  schemaVersion: 1;
  contractId: string;
  tcIds: string[];
  result: "pass" | "fail";
  producer: ContractEndpointProof;
  carrier: ContractEndpointProof & { kind?: string };
  consumer: ContractEndpointProof;
  carrierKind?: "http" | "function-call" | "frame" | "event" | "ipc" | "dom";
  negative?: Array<{ case: string; tcId: string; result: "pass" | "fail" }>;
  codeFingerprint?: string;
  designRevision?: string;
}

const CARRIER_KINDS = ["http", "function-call", "frame", "event", "ipc", "dom"];
const REQUIRED_NEGATIVES = ["carrier-missing", "consumer-not-read"];

export interface ContractParseResult {
  results: ContractRuntimeResult[];
  errors: string[];
}

/** Parse `REQ_CONTRACT_RESULT {json}` lines from command output (fail-closed on malformed JSON). */
export function parseContractResults(text: string): ContractParseResult {
  const results: ContractRuntimeResult[] = [];
  const errors: string[] = [];
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("REQ_CONTRACT_RESULT ")) continue;
    const payload = trimmed.slice("REQ_CONTRACT_RESULT ".length).trim();
    if (payload.length > 20000) {
      errors.push("[ERR-IMPL-030] REQ_CONTRACT_RESULT 行过长（>20000 字符）。");
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      errors.push("[ERR-IMPL-030] REQ_CONTRACT_RESULT 不是合法 JSON。");
      continue;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      errors.push("[ERR-IMPL-030] REQ_CONTRACT_RESULT 必须是 JSON 对象。");
      continue;
    }
    const value = parsed as Record<string, unknown>;
    if (value.schemaVersion !== 1) {
      errors.push("[ERR-IMPL-030] REQ_CONTRACT_RESULT schemaVersion 必须为 1。");
      continue;
    }
    if (typeof value.contractId !== "string" || !value.contractId.trim()) {
      errors.push("[ERR-IMPL-030] REQ_CONTRACT_RESULT 缺少 contractId。");
      continue;
    }
    if (!Array.isArray(value.tcIds) || value.tcIds.some((tc) => typeof tc !== "string")) {
      errors.push("[ERR-IMPL-030] REQ_CONTRACT_RESULT tcIds 必须为字符串数组。");
      continue;
    }
    if (value.result !== "pass" && value.result !== "fail") {
      errors.push("[ERR-IMPL-030] REQ_CONTRACT_RESULT result 必须为 pass 或 fail。");
      continue;
    }
    for (const end of ["producer", "carrier", "consumer"] as const) {
      const endpoint = value[end];
      if (!endpoint || typeof endpoint !== "object" || typeof (endpoint as { verified?: unknown }).verified !== "boolean") {
        errors.push(`[ERR-IMPL-030] REQ_CONTRACT_RESULT ${value.contractId} 缺少 ${end} 验证端（需 verified 布尔）。`);
      }
    }
    results.push(value as unknown as ContractRuntimeResult);
  }
  return { results, errors };
}

export function parseContractResultLines(text: string): NonNullable<import("./types.js").Evidence["contractResults"]> {
  const parsed = parseContractResults(text);
  return parsed.results.map((result) => ({
    contractId: result.contractId,
    tcIds: result.tcIds,
    result: result.result,
    ...(result.producer ? { producer: result.producer } : {}),
    ...(result.carrier ? { carrier: result.carrier } : {}),
    ...(result.consumer ? { consumer: result.consumer } : {}),
    ...(result.carrierKind ? { carrierKind: result.carrierKind } : {}),
    ...(result.negative ? { negative: result.negative } : {}),
    ...(result.codeFingerprint ? { codeFingerprint: result.codeFingerprint } : {}),
    ...(result.designRevision ? { designRevision: result.designRevision } : {}),
  }));
}

export function buildStateDesignGraph(state: RequirementState): DesignGraph {
  const mode = executionMode(state);
  const sectionMode = sectionModeForState(state);
  return withSectionMode(sectionMode, () =>
    buildDesignGraph({
      mode,
      sectionMode,
      legacy: false,
      ...(mode === "simple"
        ? { simpleDesignMarkdown: readArtifact(state.controlDir, state.id, "simple-design") ?? "" }
        : {
            clarificationMarkdown: readArtifact(state.controlDir, state.id, "clarification") ?? "",
            p1Markdown: readArtifact(state.controlDir, state.id, "design-p1") ?? "",
            p2Markdown: readArtifact(state.controlDir, state.id, "design-p2") ?? "",
          }),
    }),
  );
}

function endpointExists(codeDir: string, endpoint: ContractEndpointProof): string | undefined {
  if (endpoint.file) {
    const normalized = endpoint.file.replace(/\\/g, "/");
    const full = path.resolve(codeDir, normalized);
    if (!full.startsWith(path.resolve(codeDir))) return `端点文件越界：${endpoint.file}`;
    if (!existsSync(full)) return `端点文件不存在：${endpoint.file}`;
    if (endpoint.symbol) {
      try {
        const resolved = resolveSymbol(codeDir, normalized, endpoint.symbol);
        if (!resolved.ok) return `端点符号未解析到：${endpoint.file}#${endpoint.symbol}（${resolved.message ?? resolved.level}）`;
      } catch {
        // Resolver unavailable for this language: file existence is the best static check.
      }
    }
  }
  return undefined;
}

interface ContractNodeInfo {
  id: string;
  kind: string;
  parent?: string;
  errorBranch?: string;
}

function contractNodesFromGraph(graph: DesignGraph): ContractNodeInfo[] {
  const nodes: ContractNodeInfo[] = [];
  for (const node of graph.nodes) {
    if (["IF", "FIELD", "FRAME", "UI"].includes(node.kind)) {
      const refs = node.attrs.refs ? node.attrs.refs.split(",") : [];
      const parent = graph.edges.find(
        (edge) => edge.from === node.id && ["FIELD_IF", "FRAME_PARENT", "UI_FIELD_FRAME", "IF_MOD"].includes(edge.kind),
      )?.to;
      nodes.push({ id: node.id, kind: node.kind, parent: parent ?? refs[0] });
    }
    if (node.kind === "ERRBRANCH") {
      nodes.push({
        id: node.id,
        kind: "ERRBRANCH",
        parent: node.attrs.ifId,
        errorBranch: node.attrs.code,
      });
    }
  }
  return nodes;
}

/** Validate one runtime result against the design graph, planned TC ids and code dir. */
export function validateContractResult(
  state: RequirementState,
  result: ContractRuntimeResult,
  graph: DesignGraph,
  plannedTcIds: Set<string>,
): string[] {
  const problems: string[] = [];
  const nodes = contractNodesFromGraph(graph);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const node = byId.get(result.contractId);
  if (!node) {
    problems.push(`[ERR-IMPL-030] contractId ${result.contractId} 不是当前设计图中的契约节点。`);
    return problems;
  }
  if (result.result !== "pass") {
    problems.push(`[ERR-IMPL-031] 契约 ${result.contractId} 运行时结果不是 pass。`);
  }
  if (!Array.isArray(result.tcIds) || result.tcIds.length === 0) {
    problems.push(`[ERR-IMPL-031] 契约 ${result.contractId} 缺少映射 TC（tcIds 为空）。`);
  } else {
    for (const tc of result.tcIds) {
      if (!/^TC-\d{3}$/.test(tc)) {
        problems.push(`[ERR-IMPL-030] 契约 ${result.contractId} 的 TC 格式非法：${tc}。`);
      } else if (plannedTcIds.size > 0 && !plannedTcIds.has(tc)) {
        problems.push(`[ERR-IMPL-031] 契约 ${result.contractId} 的 TC ${tc} 不在已计划/冻结的测试用例中。`);
      }
    }
  }
  for (const end of ["producer", "carrier", "consumer"] as const) {
    const endpoint = result[end];
    if (!endpoint || endpoint.verified !== true) {
      problems.push(`[ERR-IMPL-031] 契约 ${result.contractId} 的 ${end} 端未验证（verified!==true）。`);
      continue;
    }
    const missing = endpointExists(state.codeDir, endpoint);
    if (missing) problems.push(`[ERR-IMPL-031] 契约 ${result.contractId} ${end} 端：${missing}。`);
    if (endpoint.tcId && !result.tcIds.includes(endpoint.tcId)) {
      problems.push(`[ERR-IMPL-031] 契约 ${result.contractId} 的 ${end} 端 tcId ${endpoint.tcId} 不在 tcIds 中。`);
    }
  }
  const carrierKind = result.carrierKind ?? result.carrier?.kind;
  if (!carrierKind || !CARRIER_KINDS.includes(carrierKind)) {
    problems.push(`[ERR-IMPL-031] 契约 ${result.contractId} 缺少合法 carrierKind（${CARRIER_KINDS.join("/")}）。`);
  }
  if (["FIELD", "FRAME", "UI"].includes(node.kind)) {
    if (!result.carrier?.field && !result.carrier?.selector) {
      problems.push(`[ERR-IMPL-031] 契约 ${result.contractId}（${node.kind}）的 carrier 端缺少字段/选择器证明（帧/响应中未出现字段）。`);
    }
    const negatives = result.negative ?? [];
    for (const required of REQUIRED_NEGATIVES) {
      const found = negatives.find((item) => item.case === required && item.result === "pass");
      if (!found) {
        problems.push(`[ERR-IMPL-031] 契约 ${result.contractId}（${node.kind}）缺少负例 ${required}（通过）。`);
      }
    }
  }
  if (node.kind === "IF") {
    const branches = nodes.filter((item) => item.kind === "ERRBRANCH" && item.parent === node.id);
    for (const branch of branches) {
      const code = branch.errorBranch ?? branch.id.split("/").pop() ?? "";
      const covered = (result.negative ?? []).some(
        (item) =>
          item.result === "pass" &&
          (item.case === code || item.case === branch.id || item.case === `err:${node.id}/${code}`),
      );
      const direct = (result.negative ?? []).some(
        (item) => item.result === "pass" && (item.tcId ?? "").length > 0 && item.case === code,
      );
      if (!covered && !direct) {
        problems.push(`[ERR-IMPL-031] 契约 ${node.id} 错误分支 ${code} 缺少通过的负例运行时结果。`);
      }
    }
  }
  return problems;
}

/** All current evidence contract results (latest per evidence id). */
function currentContractResults(state: RequirementState): Array<{ ev: import("./types.js").Evidence; result: ContractRuntimeResult }> {
  const slotCtx = slotContextForState(state);
  const out: Array<{ ev: import("./types.js").Evidence; result: ContractRuntimeResult }> = [];
  for (const ev of state.evidence) {
    if (ev.baseline || ev.exitCode !== 0 || !ev.contractResults) continue;
    try {
      const slot = slotOfEvidenceKind(ev.kind, ev.scope);
      if (!evidenceFreshForSlot(ev, slot, slotCtx).fresh && state.baseCommit) continue;
    } catch {
      continue;
    }
    for (const result of ev.contractResults) {
      out.push({ ev, result: result as unknown as ContractRuntimeResult });
    }
  }
  return out;
}

/**
 * Testing/GA analysis gate: every contract node needs a valid passing runtime result. Enforced
 * for design-consistency-enforced requirements; legacy requirements return no blockers.
 */
export function contractRuntimeBlockers(state: RequirementState): EvidenceBlocker[] {
  // Strict mode is enabled for design-consistency-enforced requirements once the requirement opts
  // in via `contractRuntimeMode` or has any structured contract results; legacy requirements keep
  // the old (Markdown-only) behaviour.
  const hasContractResults = state.evidence.some(
    (ev) => !ev.baseline && (ev.contractResults?.length ?? 0) > 0,
  );
  const strict =
    state.contractRuntimeMode === "enforced" ||
    (state.designConsistencyMode === "enforced" && hasContractResults);
  if (!strict) return [];
  let graph: DesignGraph;
  try {
    graph = buildStateDesignGraph(state);
  } catch {
    return [];
  }
  const contractNodes = contractNodesFromGraph(graph).filter((node) => node.kind !== "ERRBRANCH");
  if (contractNodes.length === 0) return [];
  const plannedTcIds = new Set<string>();
  try {
    const testPlan = readArtifact(state.controlDir, state.id, "test-plan") ?? "";
    for (const match of testPlan.matchAll(/\bTC-\d{3}\b/g)) plannedTcIds.add(match[0]);
    for (const tc of state.testPlanFrozenTcIds ?? []) plannedTcIds.add(tc);
  } catch {
    // Planned TC set stays empty; per-result validation still checks TC format.
  }
  const results = currentContractResults(state);
  const designRevision = currentDesignRevision(state).revision?.id;
  const blockers: EvidenceBlocker[] = [];
  for (const node of contractNodes) {
    const matches = results.filter((entry) => entry.result.contractId === node.id);
    if (matches.length === 0) {
      blockers.push(
        evidenceBlocker(
          "ERR-IMPL-031",
          `[ERR-IMPL-031] 契约 ${node.id}（${node.kind}）缺少运行时结果（REQ_CONTRACT_RESULT：contractId/TC/生产端/传输帧/消费端/负例）；只在 Markdown 契约矩阵写一行不再满足门禁。`,
        ),
      );
      continue;
    }
    let valid = false;
    for (const entry of matches) {
      const problems = validateContractResult(state, entry.result, graph, plannedTcIds);
      if (state.baseCommit) {
        try {
          const slot = slotOfEvidenceKind(entry.ev.kind, entry.ev.scope);
          if (!evidenceFreshForSlot(entry.ev, slot, slotContextForState(state)).fresh) {
            problems.push(`[ERR-IMPL-033] 契约 ${node.id} 的运行时证据不是当前代码指纹。`);
          }
        } catch {
          // ignore freshness errors (evidence gate reports them)
        }
      }
      if (entry.result.codeFingerprint && entry.ev.fingerprint && entry.result.codeFingerprint !== entry.ev.fingerprint) {
        problems.push(`[ERR-IMPL-033] 契约 ${node.id} 自报 codeFingerprint 与证据指纹不一致。`);
      }
      if (entry.result.designRevision && designRevision && entry.result.designRevision !== designRevision) {
        problems.push(`[ERR-IMPL-033] 契约 ${node.id} 自报 designRevision 与当前设计版本不一致。`);
      }
      if (problems.length === 0) {
        valid = true;
        break;
      }
      // Report problems from the first matching result (dedup).
      if (entry === matches[0]) {
        blockers.push(...problems.map((message) => evidenceBlocker("ERR-IMPL-031", message)));
      }
    }
    if (valid) continue;
  }
  return blockers;
}

/** Read a contract result JSON file (for adapters writing standard files to evidence dir). */
export function readContractResultFile(file: string): ContractParseResult {
  try {
    return parseContractResults(readFileSync(file, "utf8"));
  } catch (error) {
    return { results: [], errors: [`[ERR-IMPL-030] 读取契约结果文件失败：${file}（${(error as Error).message}）`] };
  }
}
