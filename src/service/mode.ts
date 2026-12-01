import type { ExecutionMode } from "../types.js";
import { ROLE } from "../constants.js";
import { resolveRequirementId, withState } from "../store.js";
import { nowIso } from "../util.js";
import { assertLeadSession, assertRole } from "./common.js";

/**
 * Select the execution mode of a freshly created requirement.
 *
 * The choice is asked once, right after `req_create`, and is frozen as soon as work starts: only a
 * `clarifying` requirement that has not yet submitted its clarification or feasibility artifact may
 * switch. Choosing `simple` moves the stage to `simple_design` (clarification and both design
 * stages collapse into one `simple-design` artifact reviewed once); `standard` leaves the stage at
 * `clarifying` and the workflow unchanged. `hotfix` requirements do not support simple mode.
 */
export async function setMode(
  controlDir: string,
  context: { agent: string; sessionID: string },
  input: { action: "set"; mode: ExecutionMode; requirementId?: string },
): Promise<string> {
  assertRole(context, [ROLE.lead]);
  if (input.action !== "set") {
    throw new Error(`不支持的模式操作：${String(input.action)}；只支持 action="set"。`);
  }
  const mode = input.mode;
  if (mode !== "simple" && mode !== "standard") {
    throw new Error(`非法模式：${String(mode)}；只能是 "simple" 或 "standard"。`);
  }
  const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
  return withState(
    controlDir,
    id,
    { actor: context.agent, action: "mode.set", detail: { mode } },
    (state) => {
      assertLeadSession(state, context);
      if (state.status !== "active") {
        throw new Error(`需求状态不是 active（${state.status}），不能设置执行模式。`);
      }
      if (state.type === "hotfix") {
        throw new Error("热修需求不支持简易模式；req_mode 只用于普通需求。");
      }
      if (state.stage !== "clarifying") {
        throw new Error(
          `只有澄清阶段（clarifying）可以设置执行模式；当前阶段是 ${state.stage}。模式一旦开始工作就不能中途切换。`,
        );
      }
      if (state.artifacts.clarification || state.artifacts.feasibility) {
        throw new Error("已提交澄清件或可行性，不能切换执行模式。");
      }
      const current = state.mode ?? "standard";
      if (current === mode) {
        return mode === "simple"
          ? "已选择简易模式：澄清+设计合并，统一评审后直接开发。请调用 req_brief 取 designer-p2 简报。"
          : "使用标准模式：完整澄清 + 两阶段设计 + 双评审。请调用 req_brief 取澄清人简报。";
      }
      state.mode = mode;
      if (mode === "simple") {
        const from = state.stage;
        state.stage = "simple_design";
        state.history.push({
          at: nowIso(),
          from,
          to: "simple_design",
          actor: context.agent,
          reason: "simple mode selected",
        });
        return "已选择简易模式：澄清+设计合并，统一评审后直接开发。请调用 req_brief 取 designer-p2 简报。";
      }
      return "使用标准模式：完整澄清 + 两阶段设计 + 双评审。请调用 req_brief 取澄清人简报。";
    },
  );
}
