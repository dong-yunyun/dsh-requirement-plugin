import { existsSync } from "node:fs";
import { ROLE } from "../constants.js";
import { artifactFile, resolveRequirementId, withState } from "../store.js";
import { nowIso } from "../util.js";
import { assertLeadSession, assertRole } from "./common.js";
const SIMPLE_SELECTED = "已选择简易模式：澄清+设计合并，统一评审后直接开发。请调用 req_brief 取 designer-p2 简报。";
const STANDARD_SELECTED = "使用标准模式：完整澄清 + 两阶段设计 + 双评审。请调用 req_brief 取澄清人简报。";
export async function setMode(controlDir, context, input) {
    assertRole(context, [
        ROLE.lead
    ]);
    if (input.action !== "set") {
        throw new Error(`不支持的模式操作：${String(input.action)}；只支持 action="set"。`);
    }
    const mode = input.mode;
    if (mode !== "simple" && mode !== "standard") {
        throw new Error(`非法模式：${String(mode)}；只能是 "simple" 或 "standard"。`);
    }
    const id = resolveRequirementId(controlDir, input.requirementId, context.sessionID);
    return withState(controlDir, id, {
        actor: context.agent,
        action: "mode.set",
        detail: {
            mode
        }
    }, (state)=>{
        assertLeadSession(state, context);
        if (state.status !== "active") {
            throw new Error(`需求状态不是 active（${state.status}），不能设置执行模式。`);
        }
        if (state.type === "hotfix") {
            throw new Error("热修需求不支持简易模式；req_mode 只用于普通需求。");
        }
        const current = state.mode ?? "standard";
        if (current === mode) {
            return mode === "simple" ? SIMPLE_SELECTED : STANDARD_SELECTED;
        }
        if (mode === "simple") {
            const open = state.questions.filter((question)=>question.blocking && question.status === "open");
            if (open.length > 0) {
                throw new Error(`仍有 ${open.length} 个阻塞澄清问题未回答（${open.map((question)=>question.id).join("、")}），不能切换到简易模式。请先调用 req_question(action="answer") 回答全部阻塞问题，再调用 req_mode(action="set", mode="simple")。`);
            }
        }
        if (state.artifacts.clarification || state.artifacts.feasibility) {
            throw new Error("已提交澄清件或可行性，不能切换执行模式。");
        }
        if (mode === "standard") {
            const designFile = artifactFile(state.controlDir, state.id, "simple-design");
            if (state.artifacts["simple-design"] || existsSync(designFile)) {
                throw new Error("已提交简易设计（simple-design），不能回退到标准模式：模式在设计工作开始后冻结。如需调整范围或验收语义，请由主控发起 req_change。");
            }
            if (state.stage !== "simple_design") {
                throw new Error(`只有尚未开工的简易设计阶段（simple_design）可以回退到标准模式；当前阶段是 ${state.stage}。模式一旦开始工作就不能中途切换。`);
            }
            const from = state.stage;
            state.mode = "standard";
            state.stage = "clarifying";
            state.history.push({
                at: nowIso(),
                from,
                to: "clarifying",
                actor: context.agent,
                reason: "simple mode reverted before work started"
            });
            return "已回退到标准模式：简易设计尚未提交，澄清阶段重新开始。请调用 req_brief 取澄清人简报。";
        }
        if (state.stage !== "clarifying") {
            throw new Error(`只有澄清阶段（clarifying）可以设置执行模式；当前阶段是 ${state.stage}。模式一旦开始工作就不能中途切换。`);
        }
        const from = state.stage;
        state.mode = mode;
        state.stage = "simple_design";
        state.history.push({
            at: nowIso(),
            from,
            to: "simple_design",
            actor: context.agent,
            reason: "simple mode selected"
        });
        return SIMPLE_SELECTED;
    });
}
