/**
 * State transition table → state graph analysis (TODO 80 L5).
 *
 * Deterministic rules only: declared initial/terminal/abnormal events, deterministic
 * (current,event), terminal absorption / no illegal terminal exit, reachability to a terminal and
 * P1→P2 transition consistency. Text outside structured declarations is never guessed.
 */
import { normalizeTitle, parseAllTables } from "./util.js";
import { isPlaceholderCell, type SchemaIssue } from "./design-schema.js";

export interface StateTransitionRow {
  current: string;
  event: string;
  guard: string;
  next: string;
  action?: string;
  processing?: string;
  sideEffects?: string;
  module?: string;
  nondeterministicNote?: string;
  supplement?: boolean;
}

export interface StateDeclarations {
  initialState?: string;
  terminalStates: string[];
  /** undefined = not declared; [] = explicitly declared `无`. */
  abnormalEvents?: string[];
  abnormalDeclared: boolean;
  terminalPolicies: Array<{ state: string; events: string[] }>;
}

export interface StateGraphInput {
  p1: {
    initialState?: string;
    terminalStates: string[];
    abnormalEvents?: string[];
    abnormalDeclared?: boolean;
    terminalPolicies?: Array<{ state: string; events: string[] }>;
    transitions: StateTransitionRow[];
  };
  p2?: {
    transitions: StateTransitionRow[];
    terminalPolicies?: Array<{ state: string; events: string[] }>;
  };
  mode: "enforced" | "legacy";
  location?: string;
  /** Which side's row fields to validate (P2 validation reuses P1 rows without re-reporting). */
  validateRows?: Array<"p1" | "p2">;
}

export interface StateGraphResult {
  states: string[];
  initial?: string;
  terminals: string[];
  errors: SchemaIssue[];
  warnings: SchemaIssue[];
  reachable: string[];
  canReachTerminal: Record<string, boolean>;
}

function splitNames(text: string): string[] {
  return text
    .split(/[,，、;；|]/)
    .map((item) => item.trim())
    .filter((item) => item && !/^无$/.test(item));
}

function cellOf(row: Record<string, string>, names: string[]): string {
  for (const name of names) {
    const value = row[name];
    if (value !== undefined && String(value).trim()) return String(value).trim();
  }
  for (const [key, value] of Object.entries(row)) {
    if (names.some((name) => normalizeTitle(key).includes(normalizeTitle(name)))) {
      return String(value ?? "").trim();
    }
  }
  return "";
}

/** Parse `初始状态：`, `终态：`, `异常/超时/重复事件：` and `终态策略：` declaration lines. */
export function parseStateDeclarations(text: string): StateDeclarations {
  const result: StateDeclarations = { terminalStates: [], abnormalDeclared: false, terminalPolicies: [] };
  const lines = String(text ?? "").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim().replace(/^[-*]\s*/, "");
    const initial = /^初始状态\s*[:：]\s*(.+)$/.exec(line);
    if (initial) {
      result.initialState = initial[1].trim();
      continue;
    }
    const terminal = /^终态\s*[:：]\s*(.+)$/.exec(line);
    if (terminal) {
      const value = terminal[1].trim();
      if (/^无[。.]?$/.test(value)) {
        result.terminalStates = [];
      } else {
        result.terminalStates = splitNames(value);
      }
      continue;
    }
    const abnormal = /^异常\s*[/／]\s*超时\s*[/／]\s*重复事件\s*[:：]\s*(.+)$/.exec(line);
    if (abnormal) {
      result.abnormalDeclared = true;
      const value = abnormal[1].trim();
      result.abnormalEvents = /^无[。.]?$/.test(value) ? [] : splitNames(value);
      continue;
    }
    const policy = /^终态策略\s*[:：]\s*(.+)$/.exec(line);
    if (policy) {
      const value = policy[1];
      const stateMatch = /^([^\s：:]+)\s/.exec(value);
      const eventsPart = /(?:忽略迟到事件|忽略事件)\s*([^→>-]+)/.exec(value);
      const events = eventsPart ? splitNames(eventsPart[1]) : [];
      if (stateMatch && events.length > 0) {
        result.terminalPolicies.push({ state: stateMatch[1].trim(), events });
      }
    }
  }
  return result;
}

export interface ParsedStateTable {
  found: boolean;
  rows: StateTransitionRow[];
  headers: string[];
}

/** Locate the state transition table inside a section body and parse its rows. */
export function parseStateTable(body: string): ParsedStateTable {
  const table = parseAllTables(body).find(
    (item) =>
      item.headers.some((header) => normalizeTitle(header).includes(normalizeTitle("当前状态"))) &&
      item.headers.some((header) => normalizeTitle(header).includes(normalizeTitle("事件"))),
  );
  if (!table) return { found: false, rows: [], headers: [] };
  const rows = table.rows.map((row) => ({
    current: cellOf(row, ["当前状态"]),
    event: cellOf(row, ["事件"]),
    guard: cellOf(row, ["守卫"]),
    next: cellOf(row, ["下一状态"]),
    action: cellOf(row, ["动作"]),
    processing: cellOf(row, ["处理"]),
    sideEffects: cellOf(row, ["副作用/错误", "副作用", "错误"]),
    module: cellOf(row, ["所属模块", "模块"]),
    nondeterministicNote: cellOf(row, ["非确定说明", "非确定性说明"]),
  }));
  return { found: true, rows, headers: table.headers };
}

function isNoGuard(value: string): boolean {
  return /^无守卫\s*[:：]\s*\S{2,}/.test(value.trim());
}
function isNoAction(value: string): boolean {
  return /^无动作\s*[:：]\s*\S{2,}/.test(value.trim());
}
function isNoProcessing(value: string): boolean {
  return /^无处理\s*[:：]\s*\S{2,}/.test(value.trim());
}
function isNoSideEffects(value: string): boolean {
  return /^无副作用\s*[:：]\s*\S{2,}/.test(value.trim());
}

function rowFieldIssues(
  rows: StateTransitionRow[],
  stage: "p1" | "p2",
  mode: "enforced" | "legacy",
  location: string,
): SchemaIssue[] {
  const out: SchemaIssue[] = [];
  const push = (detail: string): void => {
    out.push({ code: "ERR-DES-035", detail, location, ...(mode === "legacy" ? {} : { hard: true }) });
  };
  for (const row of rows) {
    const label = `${row.current || "(空)"}/${row.event || "(空)"}`;
    for (const [name, value] of [
      ["当前状态", row.current],
      ["事件", row.event],
      ["下一状态", row.next],
    ] as const) {
      if (!value.trim() || isPlaceholderCell(value)) push(`状态迁移 ${label} 缺少${name}。`);
    }
    const guard = row.guard.trim();
    if (!guard) {
      push(`状态迁移 ${label} 的守卫为空；无守卫须写「无守卫：<理由>」。`);
    } else if (/^无守卫/.test(guard) && !isNoGuard(guard)) {
      push(`状态迁移 ${label} 的「无守卫」缺少可核查理由。`);
    } else if (/^守卫变更/.test(guard) && !/^守卫变更\s*[:：]\s*\S{4,}/.test(guard)) {
      push(`状态迁移 ${label} 的守卫变更缺少理由。`);
    }
    const hasReason = (value: string, prefix: RegExp): boolean =>
      !prefix.test(value) || new RegExp(`^${prefix.source.slice(1)}\\s*[:：]\\s*\\S{2,}`).test(value);
    if (stage === "p1") {
      const action = (row.action ?? "").trim();
      if (!action) {
        push(`状态迁移 ${label} 的动作为空；无动作须写「无动作：<理由>」。`);
      } else if (!/^无操作/.test(action) && !hasReason(action, /^无动作/)) {
        push(`状态迁移 ${label} 的「无动作」缺少可核查理由。`);
      }
    } else {
      const processing = (row.processing ?? "").trim();
      if (!processing) {
        push(`状态迁移 ${label} 的处理为空；无处理须写「无处理：<理由>」。`);
      } else if (!/^无操作/.test(processing) && !hasReason(processing, /^无处理/)) {
        push(`状态迁移 ${label} 的「无处理」缺少可核查理由。`);
      }
      const side = (row.sideEffects ?? "").trim();
      if (!side) {
        push(`状态迁移 ${label} 的副作用/错误为空；无副作用须写「无副作用：<理由>」。`);
      } else if (!/^无$/.test(side) && !/^无操作/.test(side) && !hasReason(side, /^无副作用/) && isPlaceholderCell(side)) {
        push(`状态迁移 ${label} 的副作用/错误为占位内容。`);
      }
    }
  }
  return out;
}

function normalizeGuard(value: string): string {
  return value.replace(/\s+/g, "").replace(/[，,;；。]/g, "");
}

/** Analyze the P1/P2 state tables as a graph. */
export function analyzeStateGraph(input: StateGraphInput): StateGraphResult {
  const mode = input.mode;
  const location = input.location ?? "design";
  const errors: SchemaIssue[] = [];
  const warnings: SchemaIssue[] = [];
  const pushIssue = (code: SchemaIssue["code"], detail: string, legacyOnlyWarning = false): void => {
    const value: SchemaIssue = { code, detail, location };
    if (mode === "enforced" && !legacyOnlyWarning) errors.push(value);
    else warnings.push(value);
  };
  const p1Rows = input.p1.transitions ?? [];
  const p2Rows = input.p2?.transitions ?? [];
  const p1TerminalStates = input.p1.terminalStates ?? [];
  const p1AbnormalEvents = input.p1.abnormalEvents ?? [];
  errors.push(...rowFieldIssues(p1Rows, "p1", mode, location));
  errors.push(...rowFieldIssues(p2Rows, "p2", mode, location));
  if (input.validateRows) {
    const allowed = new Set(input.validateRows);
    // Keep only issues from the requested side by re-running each side independently.
    const kept = [
      ...(allowed.has("p1") ? rowFieldIssues(p1Rows, "p1", mode, location) : []),
      ...(allowed.has("p2") ? rowFieldIssues(p2Rows, "p2", mode, location) : []),
    ];
    errors.splice(0, errors.length, ...kept);
  }

  const states: string[] = [];
  const addState = (name: string): void => {
    const value = name.trim();
    if (value && !states.includes(value)) states.push(value);
  };
  for (const row of [...p1Rows, ...p2Rows]) {
    addState(row.current);
    addState(row.next);
  }
  if (input.p1.initialState) addState(input.p1.initialState);
  for (const terminal of p1TerminalStates) addState(terminal);

  let initial = input.p1.initialState?.trim() || undefined;
  let terminals = [...new Set(p1TerminalStates.map((item) => item.trim()).filter(Boolean))];
  if (mode === "enforced") {
    if (!initial) {
      pushIssue("ERR-DES-032", "状态图缺少「初始状态：<名称>」声明（新需求 v2 必填）。");
    }
    if (terminals.length === 0) {
      pushIssue("ERR-DES-032", "状态图缺少「终态：<名称…>」声明（至少一个终态）。");
    }
    if (!input.p1.abnormalDeclared) {
      pushIssue("ERR-DES-033", "状态图缺少「异常/超时/重复事件：<事件…>」或「无」声明。");
    }
  } else {
    if (!initial && p1Rows.length > 0) {
      const incoming = new Set(p1Rows.map((row) => row.next));
      initial = states.find((state) => !incoming.has(state));
      if (initial) warnings.push({ code: "ERR-DES-032", detail: `legacy 推断初始状态为 ${initial}。`, location });
    }
    if (terminals.length === 0 && p1Rows.length > 0) {
      const outgoing = new Set(p1Rows.map((row) => row.current));
      terminals = states.filter((state) => !outgoing.has(state));
      if (terminals.length > 0) {
        warnings.push({ code: "ERR-DES-032", detail: `legacy 推断终态为 ${terminals.join("、")}。`, location });
      }
    }
  }

  // Determinism: group by (current,event).
  const byEvent = new Map<string, StateTransitionRow[]>();
  for (const row of p1Rows) {
    const key = `${row.current}\u0000${row.event}`;
    if (!byEvent.has(key)) byEvent.set(key, []);
    byEvent.get(key)!.push(row);
  }
  for (const [key, rows] of byEvent) {
    const [current, event] = key.split("\u0000");
    const label = `${current}/${event}`;
    const triples = new Set<string>();
    for (const row of rows) {
      const triple = `${row.current}\u0000${row.event}\u0000${normalizeGuard(row.guard)}`;
      if (triples.has(triple)) {
        pushIssue("ERR-DES-031", `状态迁移 (${label}) 的 (当前状态,事件,守卫) 完全重复，必须合并。`);
      }
      triples.add(triple);
    }
    if (rows.length > 1) {
      const nexts = new Set(rows.map((row) => row.next));
      if (nexts.size === 1) {
        pushIssue("ERR-DES-031", `状态迁移 (${label}) 存在多行且下一状态相同，重复行必须合并。`);
      } else {
        const documented = rows.every(
          (row) =>
            row.guard.trim() &&
            !isNoGuard(row.guard) &&
            row.nondeterministicNote &&
            !isPlaceholderCell(row.nondeterministicNote) &&
            row.nondeterministicNote.length >= 6,
        );
        if (!documented) {
          pushIssue(
            "ERR-DES-031",
            `状态迁移 (${label}) 同 current+event 出现不同下一状态，但缺少结构化守卫和非确定说明（说明守卫互斥/优先级及 runtime 仍确定）。`,
          );
        }
      }
    }
  }

  // Reachability from initial.
  const reachable: string[] = [];
  if (initial) {
    const queue = [initial];
    while (queue.length > 0) {
      const state = queue.shift()!;
      if (reachable.includes(state)) continue;
      reachable.push(state);
      for (const row of p1Rows) {
        if (row.current === state && row.next && !reachable.includes(row.next)) queue.push(row.next);
      }
    }
  }
  const reverse = new Map<string, string[]>();
  for (const row of p1Rows) {
    if (!reverse.has(row.next)) reverse.set(row.next, []);
    reverse.get(row.next)!.push(row.current);
  }
  const canReachTerminal: Record<string, boolean> = {};
  const mark = (state: string): void => {
    if (canReachTerminal[state]) return;
    canReachTerminal[state] = true;
    for (const previous of reverse.get(state) ?? []) mark(previous);
  };
  for (const terminal of terminals) mark(terminal);
  for (const state of states) {
    if (!(state in canReachTerminal)) canReachTerminal[state] = false;
  }
  if (initial) {
    for (const state of reachable) {
      if (!terminals.includes(state) && !canReachTerminal[state]) {
        pushIssue("ERR-DES-032", `状态 ${state} 是死路：从该状态无法到达任何终态。`);
      }
    }
    if (p1Rows.length > 0) {
      for (const state of states) {
        if (!reachable.includes(state)) {
          pushIssue("ERR-DES-032", `状态 ${state} 从初始状态 ${initial} 不可达。`);
        }
      }
      if (terminals.length > 0 && !terminals.some((terminal) => reachable.includes(terminal))) {
        pushIssue("ERR-DES-032", `没有任何终态可从初始状态 ${initial} 到达。`);
      }
    }
  }

  // Terminal rules: no illegal exit; late/abnormal events must be absorbed.
  for (const row of p1Rows) {
    if (terminals.includes(row.current) && row.next !== row.current) {
      pushIssue("ERR-DES-033", `终态 ${row.current} 不得迁出到 ${row.next}（如业务需重开，请把该状态建模为非终态）。`);
    }
  }
  const events = [
    ...new Set([
      ...p1Rows.map((row) => row.event).filter(Boolean),
      ...p1AbnormalEvents,
    ]),
  ];
  const p2RowsForTerminal = p2Rows.length > 0 ? p2Rows : p1Rows;
  const policies = [
    ...(input.p1.terminalPolicies ?? []),
    ...(input.p2?.terminalPolicies ?? []),
  ];
  const policyCovers = (state: string, event: string): boolean =>
    policies.some((policy) => policy.state === state && policy.events.includes(event));
  for (const terminal of terminals) {
    for (const event of events) {
      const selfLoop = [...p1Rows, ...p2RowsForTerminal].find(
        (row) =>
          row.current === terminal &&
          row.event === event &&
          row.next === terminal &&
          /^无操作/.test((row.action ?? row.processing ?? "").trim()),
      );
      if (!selfLoop && !policyCovers(terminal, event)) {
        pushIssue(
          "ERR-DES-033",
          `终态 ${terminal} 收到迟到/异常事件「${event}」没有显式自环（无操作+记录）或终态策略声明。`,
        );
      }
    }
  }

  return { states, initial, terminals, errors, warnings, reachable, canReachTerminal };
}

/**
 * P1 → P2 state transition consistency: P2 must cover every P1 (current,event) exactly once with the
 * same `next` (or document `守卫变更：<理由>`), and may only add supplementary transitions on
 * declared states/events.
 */
export function checkP1P2StateConsistency(
  p1Rows: StateTransitionRow[],
  p2Rows: StateTransitionRow[],
  options: { states: string[]; events: string[]; mode: "enforced" | "legacy"; location: string },
): SchemaIssue[] {
  const out: SchemaIssue[] = [];
  const push = (detail: string): void => {
    out.push({
      code: "ERR-DES-034",
      detail,
      location: options.location,
      ...(options.mode === "legacy" ? { hard: false } : { hard: true }),
    });
  };
  for (const p1 of p1Rows) {
    const matches = p2Rows.filter((row) => row.current === p1.current && row.event === p1.event);
    if (matches.length === 0) {
      push(`P2 状态转移细化缺少 P1 的状态/事件：${p1.current} / ${p1.event}。`);
      continue;
    }
    if (matches.length > 1) {
      push(`P2 状态转移细化对 ${p1.current} / ${p1.event} 出现多行（必须恰好覆盖一次）。`);
    }
    for (const match of matches) {
      if (match.next !== p1.next) {
        push(`P2 状态转移 ${p1.current}/${p1.event} 的下一状态与 P1 不一致（P1=${p1.next}，P2=${match.next}）；改设计需走 CR。`);
      }
      const p1Guard = p1.guard.trim();
      const p2Guard = match.guard.trim();
      if (isNoGuard(p1Guard)) {
        if (p2Guard && !isNoGuard(p2Guard)) {
          push(`P1 对 ${p1.current}/${p1.event} 声明无守卫，P2 却填写了具体守卫「${p2Guard}」。`);
        }
      } else if (!p2Guard || isNoGuard(p2Guard)) {
        push(`P1 对 ${p1.current}/${p1.event} 有具体守卫，P2 守卫为空。`);
      } else if (!/^守卫变更\s*[:：]\s*\S{4,}/.test(p2Guard)) {
        const a = normalizeGuard(p1Guard);
        const b = normalizeGuard(p2Guard);
        const tokens = p1Guard.split(/[^\p{L}\p{N}_]+/u).filter((token) => token.length >= 1);
        const contained = b.includes(a) || a.includes(b) || tokens.every((token) => b.includes(token));
        if (!contained) {
          push(`P2 对 ${p1.current}/${p1.event} 的守卫「${p2Guard}」未保持 P1 守卫「${p1Guard}」语义（如确需变更请写「守卫变更：<理由>」并在评审说明）。`);
        }
      }
    }
  }
  for (const p2 of p2Rows) {
    const exists = p1Rows.some((row) => row.current === p2.current && row.event === p2.event);
    if (exists) continue;
    const declaredState = options.states.includes(p2.current);
    const declaredEvent = options.events.includes(p2.event);
    if (!declaredState || !declaredEvent) {
      push(`P2 新增了 P1 未声明的状态/事件迁移：${p2.current}/${p2.event}（补充迁移只能使用 P1 已声明状态与事件）。`);
    }
  }
  return out;
}
