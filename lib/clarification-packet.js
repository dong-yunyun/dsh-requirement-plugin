import { atomicWrite, executionMode, findSection, normalizeTitle, nowIso, parseAllTables, parseFirstTable, sha256, stableStringify, tableCell } from "./util.js";
import { requirementFile } from "./requirement-paths.js";
import { isLegacyRequirement, isWorkflowV2 } from "./workflow-version.js";
import { validateQuestionsModel } from "./question-model.js";
import { validateFeasibility } from "./validation.js";
import { computeConditionsHash } from "./scope-binding.js";
import { buildPacketSemanticModel, classifyPacketChange, packetDomainHashes, semanticModelDigest } from "./packet-change.js";
import { allocateId } from "./history.js";
export class PacketError extends Error {
    code;
    constructor(code, message){
        super(message);
        this.code = code;
        this.name = "PacketError";
    }
}
function normalizeMd(markdown) {
    return String(markdown ?? "").replace(/\r\n/g, "\n").replace(/[ \t]+$/gm, "").replace(/\n+$/, "");
}
function bullets(body) {
    return body.replace(/\r\n/g, "\n").split("\n").map((line)=>line.replace(/^([-*+]|\d+[.)])\s+/, "").trim()).filter((line)=>line.length > 0 && !line.startsWith(">") && !line.startsWith("|"));
}
function firstTableIn(markdown, names) {
    const section = findSection(markdown, names);
    return section ? parseFirstTable(section.body) : undefined;
}
function findTableByHeaders(markdown, needed) {
    return parseAllTables(markdown).find((table)=>needed.every((name)=>table.headers.some((header)=>normalizeTitle(header).includes(normalizeTitle(name)))));
}
function cellOf(row, names) {
    for (const name of names){
        const value = tableCell(row, name);
        if (value.trim()) return value.trim();
    }
    return "";
}
function parseRequirements(markdown, simple) {
    const table = firstTableIn(markdown, [
        "功能需求"
    ]);
    return (table?.rows ?? []).map((row)=>({
            id: cellOf(row, [
                "ID"
            ]),
            description: cellOf(row, simple ? [
                "描述",
                "功能描述"
            ] : [
                "功能描述",
                "描述"
            ]),
            acceptance: cellOf(row, [
                "验收标准"
            ]),
            priority: cellOf(row, [
                "优先级"
            ])
        })).filter((row)=>/^REQ-\d{3}$/.test(row.id));
}
function mapAcceptanceSource(value) {
    const text = value.trim();
    if (/提出人|proposer|需求方确认/i.test(text)) return "proposer";
    if (/既有契约|existing/i.test(text)) return "existing-contract";
    if (/评审|reviewer/i.test(text)) return "reviewer";
    return "unspecified";
}
function parseAcceptanceSemantics(markdown) {
    const section = findSection(markdown, [
        "验收口径语义",
        "验收判定语义"
    ]);
    const table = section ? parseFirstTable(section.body) : undefined;
    if (!table) return [];
    return table.rows.map((row)=>({
            reqId: cellOf(row, [
                "REQ"
            ]),
            entry: cellOf(row, [
                "判定入口"
            ]),
            boundary: cellOf(row, [
                "边界条件"
            ]),
            counterEvidence: cellOf(row, [
                "反证条件"
            ]),
            thresholdOwner: cellOf(row, [
                "阈值归属"
            ]),
            source: mapAcceptanceSource(cellOf(row, [
                "来源",
                "来源（提出人/既有契约/评审接受）"
            ])),
            sourceRef: cellOf(row, [
                "来源凭证"
            ])
        })).filter((row)=>/^REQ-\d{3}$/.test(row.reqId));
}
function parseScope(markdown) {
    const inScope = bullets(findSection(markdown, [
        "范围内"
    ])?.body ?? "");
    const outBody = findSection(markdown, [
        "范围外",
        "范围外（明确不做）",
        "明确不做"
    ])?.body ?? "";
    const outRaw = bullets(outBody);
    const candidateTable = (()=>{
        const section = findSection(markdown, [
            "范围框定",
            "候选能力清单"
        ]);
        if (!section) return undefined;
        return parseAllTables(section.body).find((table)=>table.headers.some((header)=>normalizeTitle(header).includes("候选能力")));
    })();
    const candidateVerdicts = (candidateTable?.rows ?? []).map((row)=>({
            name: cellOf(row, [
                "候选能力"
            ]),
            verdict: cellOf(row, [
                "判定"
            ]),
            reason: cellOf(row, [
                "理由"
            ]),
            link: cellOf(row, [
                "关联"
            ])
        })).filter((row)=>row.name).map(({ name, verdict, reason })=>({
            name,
            verdict,
            reason
        }));
    const candidateDetails = (candidateTable?.rows ?? []).map((row)=>({
            name: cellOf(row, [
                "候选能力"
            ]),
            reason: cellOf(row, [
                "理由"
            ]),
            link: cellOf(row, [
                "关联"
            ])
        }));
    const outOfScope = outRaw.map((item)=>{
        const matched = candidateDetails.find((candidate)=>candidate.name && (item.includes(candidate.name) || candidate.name.includes(item)));
        const angle = matched?.link.match(/ANG-\d{2}/)?.[0];
        return {
            item,
            reason: matched?.reason ?? "",
            ...angle ? {
                angle
            } : {}
        };
    });
    const angleTable = parseAllTables(markdown).find((table)=>table.headers.some((header)=>normalizeTitle(header).includes("角度")) && table.headers.some((header)=>normalizeTitle(header).includes("明确不做")));
    const notDoByAngle = (angleTable?.rows ?? []).map((row)=>({
            angle: cellOf(row, [
                "角度"
            ]),
            decision: cellOf(row, [
                "明确不做"
            ]),
            reason: cellOf(row, [
                "理由",
                "不做的替代或影响",
                "理由 / 不做的替代或影响"
            ])
        })).filter((row)=>row.angle);
    return {
        inScope,
        outOfScope,
        notDoByAngle,
        candidateVerdicts
    };
}
function parseConstraints(markdown) {
    const table = firstTableIn(markdown, [
        "约束继承与新增",
        "约束继承与新增分区"
    ]);
    return (table?.rows ?? []).map((row)=>({
            constraint: cellOf(row, [
                "约束"
            ]),
            classification: cellOf(row, [
                "分类"
            ]),
            source: cellOf(row, [
                "来源/依据",
                "来源",
                "依据"
            ])
        })).filter((row)=>row.constraint);
}
function parseNfr(markdown) {
    const section = findSection(markdown, [
        "非功能指标",
        "非功能约束",
        "非功能需求",
        "NFR 与设计响应",
        "NFR 指标与设计响应",
        "NFR 分析"
    ]);
    const tables = section ? parseAllTables(section.body) : [];
    const metricTable = tables.find((candidate)=>{
        const headers = candidate.headers.map((header)=>normalizeTitle(header));
        return headers.some((header)=>header.includes("指标")) && headers.some((header)=>header.includes("测量方法")) && !headers.some((header)=>header.includes("适用性"));
    });
    const table = metricTable ?? (section ? parseFirstTable(section.body) : undefined);
    const reviewTable = tables.find((candidate)=>{
        const headers = candidate.headers.map((header)=>normalizeTitle(header));
        return headers.some((header)=>header.includes("适用性")) && headers.some((header)=>header.includes("反证") || header.includes("触发"));
    });
    const reviewByCategory = new Map();
    for (const row of reviewTable?.rows ?? []){
        const category = cellOf(row, [
            "类别"
        ]);
        if (!category) continue;
        reviewByCategory.set(category, {
            priority: cellOf(row, [
                "优先级(适用时)",
                "优先级",
                "优先级（适用时）"
            ]),
            applicability: cellOf(row, [
                "适用性"
            ])
        });
    }
    const indicators = (table?.rows ?? []).map((row)=>{
        const category = cellOf(row, [
            "类别"
        ]);
        const review = reviewByCategory.get(category);
        const rawApplicability = cellOf(row, [
            "适用性/理由",
            "适用性",
            "理由"
        ]) || review?.applicability || "";
        return {
            nfrId: cellOf(row, [
                "NFR-ID",
                "NFR",
                "NFR编号"
            ]).match(/NFR-\d{3}/)?.[0] ?? "",
            category,
            indicator: cellOf(row, [
                "指标"
            ]),
            target: cellOf(row, [
                "目标值"
            ]),
            measurement: cellOf(row, [
                "测量方法"
            ]),
            priority: cellOf(row, [
                "优先级"
            ]) || review?.priority || "",
            applicability: rawApplicability
        };
    }).filter((row)=>row.category || row.indicator);
    return {
        indicators
    };
}
const VERDICT_MAP = {
    feasible: "feasible",
    可行: "feasible",
    conditional: "conditional",
    有条件可行: "conditional",
    not_feasible: "not_feasible",
    不可行: "not_feasible"
};
function parseConditions(text) {
    return bullets(text).filter((line)=>!/^无$/.test(line)).map((line)=>{
        const match = /(?:完成标准|验收)\s*[:：]\s*(.+)$/.exec(line);
        return {
            text: line.replace(/(?:完成标准|验收)\s*[:：].*$/, "").replace(/[；;，,\s]+$/, "").trim(),
            doneCriterion: match?.[1]?.trim() ?? ""
        };
    }).filter((item)=>item.text.length > 0);
}
function parseFeasibility(state, feasibilityMd, simpleDesignMd, simple) {
    let verdict = "feasible";
    let conditions = [];
    if (!simple && feasibilityMd !== undefined) {
        const check = validateFeasibility(feasibilityMd, {
            v2: isWorkflowV2(state)
        });
        const data = check.data;
        const mapped = VERDICT_MAP[String(data?.verdict ?? "")];
        verdict = mapped === "conditional" ? "conditional" : "feasible";
        const rawConditions = (data?.conditions ?? []).map((item)=>String(item ?? "").trim()).filter(Boolean);
        conditions = rawConditions.map((line)=>{
            const match = /(?:完成标准|验收)\s*[:：]\s*(.+)$/.exec(line);
            return {
                text: line.replace(/(?:完成标准|验收)\s*[:：].*$/, "").replace(/[；;，,\s]+$/, "").trim(),
                doneCriterion: match?.[1]?.trim() ?? ""
            };
        });
    } else if (simple) {
        const match = /(?:可行性(?:结论|枚举)?|结论枚举)\s*[:：]\s*(feasible|conditional|not_feasible|有条件可行|不可行|可行)/i.exec(simpleDesignMd);
        if (match) {
            const mapped = VERDICT_MAP[match[1].toLowerCase()] ?? VERDICT_MAP[match[1]];
            verdict = mapped === "conditional" ? "conditional" : "feasible";
        }
        const conditionsText = findSection(simpleDesignMd, [
            "前置条件"
        ])?.body ?? "";
        conditions = parseConditions(conditionsText);
    }
    const accepted = state.scope.feasibilityConditionsAccepted === true || verdict === "feasible";
    return {
        verdict,
        conditions,
        conditionsAccepted: accepted,
        ...verdict === "conditional" && (state.scope.conditionsConfirmationId ?? state.scope.confirmationId) ? {
            acceptanceConfirmationId: state.scope.conditionsConfirmationId ?? state.scope.confirmationId
        } : {}
    };
}
function parseTechStack(state, markdown, simple) {
    const scopeText = simple ? findSection(markdown, [
        "背景与目标"
    ])?.body ?? markdown : (()=>{
        const section = findSection(markdown, [
            "技术栈与运行环境",
            "技术栈"
        ]);
        return section ? `${section.title}\n${section.body}` : markdown;
    })();
    const grab = (patterns)=>{
        for (const pattern of patterns){
            const regex = new RegExp(`(?:^|[；;\\n])\\s*(?:[-*]\\s*)?(?:${pattern})\\s*[:：]\\s*([^\\n；;]+)`, "i");
            const match = regex.exec(scopeText);
            if (match && match[1].trim()) return match[1].trim().replace(/[。.,，]+$/, "");
        }
        return "";
    };
    const stack = grab([
        "技术栈(?:（[^）]*）|\\([^)]*\\))?"
    ]);
    const runtime = grab([
        "运行时版本",
        "运行环境"
    ]);
    const sourceQuestionId = grab([
        "确认问题"
    ]).match(/Q-\d{3}/)?.[0] ?? "";
    const confirmItem = grab([
        "确认项",
        "选项"
    ]);
    const confirmedBy = grab([
        "确认人"
    ]);
    const confirmedAt = grab([
        "确认时间",
        "确认日期"
    ]);
    const question = state.questions.find((item)=>item.id === sourceQuestionId);
    const latestAnswer = question?.answerHistory?.at(-1);
    const optionId = question?.selectedOptionId ?? latestAnswer?.optionId ?? confirmItem.match(/^(?:OPT|TECH)-[A-Za-z0-9_-]+/)?.[0];
    const directId = question?.confirmationId ?? latestAnswer?.confirmationId;
    const linkedRecord = (state.confirmations ?? []).filter((record)=>record.kind === "tech-stack" || record.kind === "question-answer" || question && record.questionId === question.id).filter((record)=>question ? record.questionId === question.id : record.target.type === "question").at(-1) ?? (directId ? (state.confirmations ?? []).find((record)=>record.confirmationId === directId) : undefined);
    return {
        stack,
        runtime,
        sourceQuestionId,
        ...optionId ? {
            optionId
        } : {},
        confirmationId: directId ?? linkedRecord?.confirmationId ?? "",
        confirmedBy,
        confirmedAt,
        trustLevel: linkedRecord?.trustLevel ?? (latestAnswer?.source === "plugin-ask" ? "host-ui-answered" : "lead-attested")
    };
}
function compileQuestions(state, markdown, v2, feasibility) {
    const questions = [];
    const unresolved = [];
    for (const question of state.questions ?? []){
        if (question.status !== "answered" && !question.disposition) {
            if (question.blocking) {
                unresolved.push({
                    kind: "question",
                    ref: question.id,
                    note: "未回答的阻塞问题"
                });
            }
            continue;
        }
        const latest = question.answerHistory?.at(-1);
        const disposition = question.disposition ?? (v2 ? undefined : "incorporated");
        const refs = (question.dispositionRefs ?? []).map((item)=>String(item ?? "").trim()).filter(Boolean);
        const answer = question.answer ?? latest?.answer ?? "";
        const answeredBy = question.answeredBy ?? latest?.answeredBy ?? "";
        const confirmationId = question.confirmationId ?? latest?.confirmationId;
        if (!disposition) {
            if (question.blocking) {
                unresolved.push({
                    kind: "question",
                    ref: question.id,
                    note: "已答阻塞问题缺少 disposition（incorporated/no-impact/superseded）"
                });
            }
            continue;
        }
        if (disposition === "incorporated") {
            if (refs.length === 0) {
                unresolved.push({
                    kind: "question",
                    ref: question.id,
                    note: "incorporated 缺少 dispositionRefs"
                });
            } else {
                const missing = refs.filter((ref)=>{
                    if (/^REQ-\d{3}$/.test(ref)) return !new RegExp(`\\b${ref}\\b`).test(markdown);
                    return !markdown.includes(ref.replace(/^#/, ""));
                });
                if (missing.length > 0) {
                    unresolved.push({
                        kind: "question",
                        ref: question.id,
                        note: `incorporated 引用的条目不在冻结澄清件中：${missing.join("、")}`
                    });
                }
            }
        } else if (disposition === "no-impact") {
            if (String(question.dispositionNote ?? "").trim().length < 10) {
                unresolved.push({
                    kind: "question",
                    ref: question.id,
                    note: "no-impact 缺少具体理由（≥10 字符）"
                });
            }
            if (v2 && !String(question.dispositionConfirmedBy ?? "").trim()) {
                unresolved.push({
                    kind: "question",
                    ref: question.id,
                    note: "no-impact 缺少确认人"
                });
            }
        } else if (disposition === "superseded") {
            const match = /\bQ-\d{3}\b/.exec(String(question.dispositionNote ?? ""));
            const replacement = match ? state.questions.find((item)=>item.id === match[0]) : undefined;
            if (!match || !replacement || replacement.status !== "answered") {
                unresolved.push({
                    kind: "question",
                    ref: question.id,
                    note: "superseded 未指向已回答的替代问题"
                });
            }
        }
        questions.push({
            id: question.id,
            text: question.text,
            answer,
            disposition,
            refs,
            answeredBy,
            ...confirmationId ? {
                confirmationId
            } : {}
        });
    }
    for (const questionId of state.scope.pendingQuestionChanges ?? []){
        const question = (state.questions ?? []).find((item)=>item.id === questionId);
        if (question && !question.disposition) {
            unresolved.push({
                kind: "question",
                ref: questionId,
                note: "冻结后变更的问题尚未处置"
            });
        }
    }
    if (feasibility.verdict === "conditional" && !feasibility.conditionsAccepted) {
        unresolved.push({
            kind: "condition",
            ref: "feasibility.conditions",
            note: "有条件可行的前置条件尚未接受"
        });
    }
    return {
        questions,
        unresolved
    };
}
function compilePacket(state, deps, meta) {
    const simple = executionMode(state) === "simple";
    const md = normalizeMd(simple ? deps.simpleDesignMd ?? "" : deps.clarificationMd ?? "");
    if (!md.trim()) {
        throw new PacketError("ERR-CLAR-060", `[ERR-CLAR-060] 无法编译 ClarificationPacket：缺少${simple ? " simple-design" : " clarification"} 内容。`);
    }
    const v2 = isWorkflowV2(state);
    const questionErrors = validateQuestionsModel(state);
    if (v2 && questionErrors.length > 0) {
        throw new PacketError("ERR-CLAR-060", `[ERR-CLAR-060] 问题模型非法，无法编译澄清包：${questionErrors.join("；")}`);
    }
    const requirements = parseRequirements(md, simple);
    const acceptanceSemantics = parseAcceptanceSemantics(md);
    const scope = parseScope(md);
    const constraints = parseConstraints(md);
    const nfr = parseNfr(md);
    const techStack = parseTechStack(state, md, simple);
    const feasibility = parseFeasibility(state, deps.feasibilityMd, md, simple);
    const { questions, unresolved } = compileQuestions(state, md, v2, feasibility);
    if (v2) {
        const missing = [];
        if (!techStack.stack) missing.push("技术栈");
        if (!techStack.sourceQuestionId) missing.push("确认问题 Q-NNN");
        if (!techStack.confirmedBy) missing.push("确认人");
        if (!techStack.confirmedAt) missing.push("确认时间");
        if (missing.length > 0) {
            throw new PacketError("ERR-CLAR-060", `[ERR-CLAR-060] 冻结澄清包编译失败：技术栈确认缺少结构化字段（${missing.join("、")}）。`);
        }
        if (unresolved.length > 0) {
            const questionUnresolved = unresolved.filter((item)=>item.kind === "question");
            if (questionUnresolved.length > 0) {
                throw new PacketError("ERR-CLAR-064", `[ERR-CLAR-064] 已答问题未编译进澄清包或处置不完整，禁止冻结/进入设计：\n- ${questionUnresolved.map((item)=>`${item.ref}：${item.note}`).join("\n- ")}`);
            }
            throw new PacketError("ERR-CLAR-060", `[ERR-CLAR-060] 澄清包仍有未决项，不能冻结：\n- ${unresolved.map((item)=>`${item.kind}:${item.ref}（${item.note}）`).join("\n- ")}`);
        }
    }
    const rawRequirement = `# ${state.title}\n\n${state.description}`;
    const clarificationHash = sha256(md);
    const feasibilityHash = simple ? sha256(stableStringify({
        verdict: feasibility.verdict,
        conditions: feasibility.conditions.map((c)=>c.text)
    })) : sha256(normalizeMd(deps.feasibilityMd ?? ""));
    const conditionsHash = computeConditionsHash(feasibility.verdict, feasibility.conditions.map((item)=>item.text));
    const draft = {
        schemaVersion: 1,
        packetVersion: meta.packetVersion,
        requirementId: state.id,
        mode: executionMode(state),
        clarificationHash,
        feasibilityHash,
        conditionsHash,
        questionsRevision: state.questionsRevision ?? 0,
        packetHash: "",
        semanticHash: "",
        frozenBy: meta.frozenBy,
        frozenAt: meta.frozenAt,
        previousPacketVersion: meta.previousPacketVersion,
        source: {
            rawRequirement,
            rawRequirementHash: sha256(normalizeMd(rawRequirement)),
            proposer: state.proposer,
            createdVersion: isLegacyRequirement(state) ? 1 : 2
        },
        requirements,
        acceptanceSemantics,
        scope,
        constraints,
        nfr,
        techStack,
        feasibility,
        questions,
        unresolved,
        ...state.changes.some((change)=>change.status === "open") ? {
            openChangeRequest: state.changes.find((change)=>change.status === "open")?.id
        } : {}
    };
    const model = buildPacketSemanticModel(draft);
    draft.semanticHash = semanticModelDigest(model);
    const { packetHash: _ignoredHash, packetVersion: _ignoredVersion, previousPacketVersion: _ignoredPrev, frozenAt: _ignoredAt, frozenBy: _ignoredBy, ...content } = draft;
    draft.packetHash = sha256(stableStringify(content));
    return draft;
}
export function buildClarificationPacket(state, deps) {
    return compilePacket(state, deps, {
        packetVersion: Math.max(0, ...(state.clarificationPacket?.history ?? []).map((h)=>h.packetVersion)) + 1,
        previousPacketVersion: currentPacketRecord(state)?.packetVersion ?? null,
        frozenBy: deps.frozenBy ?? "plugin",
        frozenAt: deps.at ?? nowIso()
    });
}
function currentPacketRecord(state) {
    const history = state.clarificationPacket?.history ?? [];
    const active = [
        ...history
    ].reverse().find((entry)=>!entry.supersededAt);
    if (!active) return undefined;
    if (executionMode(state) !== "simple" && !state.scope.frozen) return undefined;
    return active;
}
export function currentPacket(state) {
    return currentPacketRecord(state);
}
export function currentPacketContent(state) {
    const record = currentPacket(state);
    if (!record) return undefined;
    return (state.clarificationPackets ?? []).find((packet)=>packet.packetVersion === record.packetVersion);
}
export function packetPathFor(state) {
    return requirementFile(state.controlDir, state.id, "clarification-packet.json");
}
export function recordClarificationPacket(state, deps = {}) {
    const history = [
        ...state.clarificationPacket?.history ?? []
    ].sort((a, b)=>a.packetVersion - b.packetVersion);
    const active = [
        ...history
    ].reverse().find((entry)=>!entry.supersededAt);
    const lastRecord = history[history.length - 1];
    const prevRecord = active ?? lastRecord;
    const prevPacket = prevRecord ? (state.clarificationPackets ?? []).find((packet)=>packet.packetVersion === prevRecord.packetVersion) : undefined;
    const nextVersion = Math.max(0, ...history.map((entry)=>entry.packetVersion)) + 1;
    const packet = compilePacket(state, deps, {
        packetVersion: nextVersion,
        previousPacketVersion: prevRecord?.packetVersion ?? null,
        frozenBy: deps.frozenBy ?? "plugin",
        frozenAt: deps.at ?? nowIso()
    });
    if (active && active.packetHash === packet.packetHash) {
        state.scope.packetVersion = active.packetVersion;
        state.scope.packetSemanticHash = active.semanticHash;
        state.scope.packetHash = active.packetHash;
        return {
            record: active,
            packet: prevPacket ?? packet,
            changed: false,
            previousPacketVersion: active.previousPacketVersion
        };
    }
    let assessment;
    let changeClass;
    if (prevRecord) {
        assessment = classifyPacketChange(prevPacket, packet, {
            assessmentId: allocateId(state, "packetChange"),
            reported: deps.reported,
            legacyUnavailable: deps.legacyUnavailable === true || !prevPacket
        });
        changeClass = assessment.changeClass;
    }
    const supersededBy = deps.supersededBy;
    if (active) {
        active.supersededAt = deps.at ?? nowIso();
        active.supersededBy = supersededBy ?? `packet-v${nextVersion}`;
    }
    const record = {
        packetVersion: nextVersion,
        packetHash: packet.packetHash,
        semanticHash: packet.semanticHash,
        clarificationHash: packet.clarificationHash,
        feasibilityHash: packet.feasibilityHash,
        conditionsHash: packet.conditionsHash,
        questionsRevision: packet.questionsRevision,
        createdAt: packet.frozenAt,
        frozenBy: packet.frozenBy,
        frozenAt: packet.frozenAt,
        previousPacketVersion: packet.previousPacketVersion,
        previousSemanticHash: prevPacket?.semanticHash,
        ...changeClass ? {
            changeClass
        } : {},
        ...assessment ? {
            changeAssessment: assessment
        } : {}
    };
    history.push(record);
    state.clarificationPacket = {
        currentVersion: nextVersion,
        currentHash: packet.packetHash,
        history
    };
    state.clarificationPackets = state.clarificationPackets ?? [];
    state.clarificationPackets.push(packet);
    state.scope.packetVersion = nextVersion;
    state.scope.packetSemanticHash = packet.semanticHash;
    state.scope.packetHash = packet.packetHash;
    try {
        atomicWrite(packetPathFor(state), `${JSON.stringify(packet, null, 2)}\n`);
    } catch  {}
    return {
        record,
        packet,
        assessment,
        changed: true,
        previousPacketVersion: prevRecord?.packetVersion ?? null
    };
}
export function supersedeCurrentPacket(state, by, at = nowIso()) {
    const active = [
        ...state.clarificationPacket?.history ?? []
    ].reverse().find((entry)=>!entry.supersededAt);
    if (!active) return;
    active.supersededAt = at;
    active.supersededBy = by;
    state.scope.packetVersion = undefined;
    state.scope.packetSemanticHash = undefined;
    state.scope.packetHash = undefined;
}
export function assertPacketCurrent(state, recordedVersion) {
    if (!isWorkflowV2(state)) return undefined;
    const current = currentPacket(state);
    if (!current) {
        throw new PacketError("ERR-CLAR-061", "[ERR-CLAR-061] 缺少当前活动的冻结澄清包（ClarificationPacket）：请先完成范围冻结/简易评审以编译澄清包。");
    }
    if (recordedVersion !== undefined && recordedVersion !== current.packetVersion) {
        throw new PacketError("ERR-CLAR-061", `[ERR-CLAR-061] 交付件消费的 packetVersion=${recordedVersion} 不是当前活动版本 ${current.packetVersion}；请重新读取当前冻结包。`);
    }
    return current;
}
export function assertPacketSemanticCurrent(state, recordedSemanticHash) {
    if (!isWorkflowV2(state)) return undefined;
    const current = currentPacket(state);
    if (!current) {
        throw new PacketError("ERR-CLAR-061", "[ERR-CLAR-061] 缺少当前活动的冻结澄清包（ClarificationPacket）。");
    }
    if (recordedSemanticHash !== undefined && recordedSemanticHash !== current.semanticHash) {
        throw new PacketError("ERR-CLAR-061", "[ERR-CLAR-061] 交付件消费的 packet semanticHash 已变化：需按语义变化域重新消费当前冻结包。");
    }
    return current;
}
export function currentPacketDomainHashes(state) {
    const packet = currentPacketContent(state);
    if (!packet) return undefined;
    return packetDomainHashes(packet);
}
export function latestChangeAssessment(state) {
    const history = state.clarificationPacket?.history ?? [];
    return [
        ...history
    ].reverse().find((entry)=>entry.changeAssessment)?.changeAssessment;
}
export function packetSummaryLine(state) {
    const record = currentPacket(state);
    if (!record) {
        if (isLegacyRequirement(state)) return "旧需求（workflowVersion=1/legacy）无冻结澄清包（可迁移生成）。";
        const prev = [
            ...state.clarificationPacket?.history ?? []
        ].reverse()[0];
        return prev ? `冻结澄清包已失效（最近 packetVersion=v${prev.packetVersion}，${prev.changeClass ?? "初始"}）；需重新冻结。` : "尚无冻结澄清包（ClarificationPacket）。";
    }
    const assessment = latestChangeAssessment(state);
    const change = assessment ? `；最近变更分类=${assessment.changeClass}（${assessment.domains.join("、") || "无域"}，impactClass=${assessment.impactClass}${assessment.ambiguous ? "，ambiguous" : ""}${assessment.reported?.value === "wording" && assessment.changeClass === "semantic" ? "，自报 wording→已升级 semantic" : ""}）` : "";
    return `冻结澄清包 packetVersion=v${record.packetVersion} semanticHash=${record.semanticHash.slice(0, 12)} packetHash=${record.packetHash.slice(0, 12)}（questionsRevision=${record.questionsRevision}${change}）`;
}
