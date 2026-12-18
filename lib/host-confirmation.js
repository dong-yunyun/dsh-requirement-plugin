export class HostConfirmationError extends Error {
    code;
    constructor(code, message){
        super(message);
        this.code = code;
        this.name = "HostConfirmationError";
    }
}
const NO_PROVIDER = /NO_PROVIDER|no provider|no answerer/i;
const DELEGATED = /DELEGATED_CALLER|delegated/i;
function resolveService(source) {
    if (!source || typeof source !== "object") return undefined;
    try {
        const maybeCtx = source;
        if (typeof maybeCtx.get === "function") {
            const service = maybeCtx.get("userQuestions");
            if (service && typeof service === "object") return service;
            return undefined;
        }
    } catch  {
        return undefined;
    }
    return source;
}
export function resolveHostQuestionsBridge(source) {
    const service = resolveService(source);
    return {
        probe () {
            if (!service) return {
                available: false,
                reason: "userQuestions 服务不可用"
            };
            if (typeof service.ask !== "function") {
                return {
                    available: false,
                    reason: "userQuestions 未提供 ask()"
                };
            }
            return {
                available: true
            };
        },
        async ask (input) {
            if (!service || typeof service.ask !== "function") {
                throw new HostConfirmationError("ERR-CONF-007", "Host userQuestions 不可用：缺少 ask()。");
            }
            try {
                const result = await service.ask({
                    questions: input.questions,
                    ...input.agent !== undefined ? {
                        agent: input.agent
                    } : {},
                    ...input.signal !== undefined ? {
                        signal: input.signal
                    } : {},
                    ...input.callId !== undefined ? {
                        wait: {
                            callId: input.callId
                        }
                    } : {}
                });
                const answers = Array.isArray(result?.answers) ? result.answers : [];
                return {
                    answers
                };
            } catch (error) {
                const message = String(error?.message ?? error ?? "unknown error");
                const detail = NO_PROVIDER.test(message) ? "没有已连接的 UI 回答者（NO_PROVIDER）" : DELEGATED.test(message) ? "调用者不是 live root Agent（DELEGATED_CALLER）" : message;
                throw new HostConfirmationError("ERR-CONF-007", `插件发起的 Host UI 问答失败：${detail}`);
            }
        }
    };
}
