/**
 * Host `userQuestions` bridge (J2 / TODO 66).
 *
 * The plugin initiates a blocking UI question through the Host service:
 * `ctx.get('userQuestions').ask({questions, agent, signal, wait:{callId}})`.
 * The Host does not issue a confirmation token: the plugin mints a one-time confirmationId
 * after `ask` returns. `ask` with `agent` requires an exact live root Agent; delegated origins are
 * rejected by the Host (`DELEGATED_CALLER`) and headless sessions return `NO_PROVIDER`.
 *
 * This module is a thin adapter only (no findAnswer/verify API exists on the Host).
 */
export interface HostAskQuestion {
  id: string;
  header?: string;
  question: string;
  options?: Array<{ label: string; description?: string }>;
  multiSelect?: boolean;
}

export interface HostAskAnswer {
  id: string;
  selected: string[];
  custom?: string;
}

export interface HostQuestionsBridge {
  probe(): { available: boolean; reason?: string };
  ask(input: {
    questions: HostAskQuestion[];
    agent?: unknown;
    signal?: AbortSignal;
    callId?: string;
  }): Promise<{ answers: HostAskAnswer[] }>;
}

export class HostConfirmationError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "HostConfirmationError";
  }
}

const NO_PROVIDER = /NO_PROVIDER|no provider|no answerer/i;
const DELEGATED = /DELEGATED_CALLER|delegated/i;

interface AskCapable {
  ask?: (input: Record<string, unknown>) => Promise<{ answers?: HostAskAnswer[] }>;
}

function resolveService(source: unknown): AskCapable | undefined {
  if (!source || typeof source !== "object") return undefined;
  try {
    const maybeCtx = source as { get?: (name: string) => unknown };
    if (typeof maybeCtx.get === "function") {
      const service = maybeCtx.get("userQuestions");
      if (service && typeof service === "object") return service as AskCapable;
      return undefined;
    }
  } catch {
    return undefined;
  }
  return source as AskCapable;
}

/**
 * Resolve a bridge from either a Cordis context (`ctx.get('userQuestions')`) or the
 * `userQuestions` service object itself. Absence is reported by `probe()`, never thrown at load.
 */
export function resolveHostQuestionsBridge(source: unknown): HostQuestionsBridge {
  const service = resolveService(source);
  return {
    probe() {
      if (!service) return { available: false, reason: "userQuestions 服务不可用" };
      if (typeof service.ask !== "function") {
        return { available: false, reason: "userQuestions 未提供 ask()" };
      }
      return { available: true };
    },
    async ask(input) {
      if (!service || typeof service.ask !== "function") {
        throw new HostConfirmationError("ERR-CONF-007", "Host userQuestions 不可用：缺少 ask()。");
      }
      try {
        const result = await service.ask({
          questions: input.questions,
          ...(input.agent !== undefined ? { agent: input.agent } : {}),
          ...(input.signal !== undefined ? { signal: input.signal } : {}),
          ...(input.callId !== undefined ? { wait: { callId: input.callId } } : {}),
        });
        const answers = Array.isArray(result?.answers) ? result.answers : [];
        return { answers };
      } catch (error) {
        const message = String((error as Error)?.message ?? error ?? "unknown error");
        const detail = NO_PROVIDER.test(message)
          ? "没有已连接的 UI 回答者（NO_PROVIDER）"
          : DELEGATED.test(message)
            ? "调用者不是 live root Agent（DELEGATED_CALLER）"
            : message;
        throw new HostConfirmationError(
          "ERR-CONF-007",
          `插件发起的 Host UI 问答失败：${detail}`,
        );
      }
    },
  };
}
