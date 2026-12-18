import { ROLE, STAGE_META } from "./constants.js";
const json = (value)=>JSON.stringify(value);
function authorOf(state) {
    return STAGE_META[state.stage].author ?? ROLE.lead;
}
function reviewerOf(state) {
    return (STAGE_META[state.stage].reviewers ?? [
        ROLE.qualityReviewer
    ])[0];
}
export const BLOCKER_ACTION_MAP = [
    {
        match: /ERR-POL-/i,
        role: "req-lead",
        tool: "req_policy",
        argsHint: ()=>json({
                action: "show"
            }),
        summary: "查看/收紧缺陷策略档位；放宽需宿主人工配置或真人 acceptedItems policy:<档位>"
    },
    {
        match: /ERR-SMOKE-|SMOKE_|界面冒烟|smoke/i,
        role: "req-lead",
        tool: "req_verify",
        argsHint: ()=>json({
                names: [
                    "smoke"
                ]
            }),
        summary: "配置/执行界面冒烟并留存当前指纹下通过的 smoke 证据（无浏览器需真人接受 smoke:browser）"
    },
    {
        match: /ERR-CFG-|验证命令|未配置 .*命令|配置值非法/,
        role: "req-lead",
        tool: "req_config",
        argsHint: ()=>json({
                commands: {}
            }),
        summary: "检查/配置验证命令（build/unit/functional/targeted/smoke/nfr）"
    },
    {
        match: /ERR-BATCH-|批次|全局验证已执行一次/,
        role: "req-tester",
        tool: "req_verify",
        argsHint: ()=>json({
                names: [
                    "functional"
                ]
            }),
        summary: "执行/补全批次全局验证证据（覆盖批次缺陷集合与最终代码指纹）"
    },
    {
        match: /ERR-DEF-|BUG-\d+|缺陷.*未|未验证关闭|争议/,
        role: "req-tester",
        tool: "req_defect",
        argsHint: (state, blocker)=>{
            const id = /BUG-\d+/.exec(blocker)?.[0] ?? "<BUG-ID>";
            const defect = state.defects.find((entry)=>entry.id === id);
            if (defect?.status === "fixed") return json({
                action: "verify",
                defectId: id
            });
            if (defect?.status === "open") return json({
                action: "fix",
                defectId: id
            });
            return json({
                action: "verify",
                defectId: id
            });
        },
        summary: "按缺陷状态修复/验证缺陷（局部先 targeted，批次全局由测试/开发执行）"
    },
    {
        match: /ERR-EVID-|证据|req_verify|回归|指纹/,
        role: "req-tester",
        tool: "req_verify",
        argsHint: ()=>json({
                names: [
                    "functional"
                ]
            }),
        summary: "运行/更新当前代码指纹下通过的验证证据"
    },
    {
        match: /ERR-NFR-|NFR|nfr/,
        role: "req-tester",
        tool: "req_artifact",
        argsHint: ()=>json({
                kind: "test-report"
            }),
        summary: "补全 NFR 实测/证据或测试报告中的 NFR 行"
    },
    {
        match: /ERR-REV-.*(输入|材料|分页)|review_input|评审材料/,
        role: "reviewer",
        tool: "req_review_input",
        argsHint: ()=>json({
                part: 0
            }),
        summary: "评审人分页取完全部评审材料后再提交结论"
    },
    {
        match: /ERR-REV-|未批准|评审|finding|F-\d+|意见/,
        role: "reviewer",
        tool: "req_review_submit",
        argsHint: ()=>json({
                stage: "code_review",
                decision: "approved",
                summary: "",
                checklist: []
            }),
        summary: "评审人取材料并提交评审结论/意见；作者用 req_finding(close) 闭环意见"
    },
    {
        match: /OBS-\d+|观察/,
        role: "req-lead",
        tool: "req_finding",
        argsHint: (state, blocker)=>{
            const id = /OBS-\d+/.exec(blocker)?.[0] ?? "OBS-001";
            return json({
                action: "dispose",
                observationId: id,
                note: ""
            });
        },
        summary: "处置非阻塞评审观察（负责人或主控）"
    },
    {
        match: /ERR-GIT-|工作区|提交|分支|dirty|未提交/,
        role: "req-developer",
        tool: "req_status",
        argsHint: ()=>json({}),
        summary: "清理工作区/提交源码（必要时主控 req_escalate 接受 scope:<path>）"
    },
    {
        match: /ERR-STORE-|状态锁|state 损坏|读取需求目录/,
        role: "req-lead",
        tool: "req_status",
        argsHint: ()=>json({}),
        summary: "重试或检查需求目录/状态锁"
    },
    {
        match: /ERR-SEC-|路径|安全/,
        role: "req-lead",
        tool: "req_status",
        argsHint: ()=>json({}),
        summary: "检查路径/配置安全边界"
    },
    {
        match: /ERR-TEST-|测试计划|test-plan|冻结|TC 映射/,
        role: "req-tester",
        tool: "req_artifact",
        argsHint: ()=>json({
                kind: "test-plan"
            }),
        summary: "按测试设计隔离/冻结流程提交测试计划或测试报告"
    },
    {
        match: /ERR-DEV-|dev-report|开发报告|AGENTS\.md/,
        role: "req-developer",
        tool: "req_artifact",
        argsHint: ()=>json({
                kind: "dev-report"
            }),
        summary: "补全开发报告/AGENTS.md 并重跑验证"
    },
    {
        match: /ERR-DSGN-|ERR-UI-|设计件|设计|simple-design|design-p/,
        role: "author",
        tool: "req_artifact",
        argsHint: (state)=>{
            const kind = STAGE_META[state.stage].artifact ?? "simple-design";
            return json({
                kind
            });
        },
        summary: "当前阶段作者修改并重新提交交付件"
    },
    {
        match: /ERR-CLAR-|澄清|question|问题|技术栈|提出人/,
        role: "req-lead",
        tool: "req_question",
        argsHint: ()=>json({
                action: "add"
            }),
        summary: "向需求提出人澄清阻塞问题/技术栈并记录回答"
    }
];
function resolveRole(state, roleSpec) {
    if (roleSpec === "author") return authorOf(state);
    if (roleSpec === "reviewer") return reviewerOf(state);
    return roleSpec;
}
function blockerCodeOf(blocker) {
    return /ERR-[A-Z]+-\d{3}/.exec(blocker)?.[0];
}
export function nextActionsFor(state, check) {
    if (check.ok) {
        return [
            {
                role: ROLE.lead,
                tool: "req_advance",
                argsHint: json({}),
                summary: "门禁已满足，主控调用 req_advance 推进阶段"
            }
        ];
    }
    const actions = [];
    const seen = new Set();
    for (const blocker of check.blockers){
        const code = blockerCodeOf(blocker);
        const pattern = BLOCKER_ACTION_MAP.find((entry)=>{
            if (entry.match.test(blocker)) return true;
            return code !== undefined && entry.match.test(code);
        });
        const action = pattern ? {
            role: resolveRole(state, pattern.role),
            tool: pattern.tool,
            argsHint: pattern.argsHint(state, blocker),
            summary: pattern.summary,
            ...code ? {
                blockerCode: code
            } : {}
        } : {
            role: ROLE.lead,
            tool: "req_status",
            argsHint: json({}),
            summary: "查看需求状态与门禁阻塞详情",
            ...code ? {
                blockerCode: code
            } : {}
        };
        const key = `${action.role}|${action.tool}|${action.blockerCode ?? action.summary}`;
        if (seen.has(key)) continue;
        seen.add(key);
        actions.push(action);
        if (actions.length >= 5) break;
    }
    return actions;
}
export function summarizeNext(state, check, metrics) {
    const nextActions = nextActionsFor(state, check);
    const first = check.blockers[0];
    return {
        stage: state.stage,
        gate: {
            ok: check.ok,
            ...check.to ? {
                to: check.to
            } : {}
        },
        ...first ? {
            topBlocker: {
                code: blockerCodeOf(first) ?? "GATE",
                message: first
            }
        } : {},
        nextActions,
        ...metrics ? {
            metrics
        } : {}
    };
}
export function renderNextActions(summary) {
    const lines = [
        "## 可执行下一步",
        ...summary.nextActions.map((action)=>`- ${action.role} → \`${action.tool}\` ${action.argsHint}${action.blockerCode ? `（${action.blockerCode}）` : ""}：${action.summary}`),
        "```json req-status",
        JSON.stringify(summary),
        "```"
    ];
    return lines.join("\n");
}
