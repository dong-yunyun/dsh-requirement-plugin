/**
 * User-facing message templates for issue codes (OPT-02).
 *
 * Keys are the `messageKey` values referenced by `ISSUE_CODES`; placeholders use `{name}` and are
 * filled by `issue(code, params, location)`. Keeping text here (separate from the code registry)
 * means an i18n catalogue can be added later without touching the registry.
 */
export const ISSUE_MESSAGES: Record<string, string> = {
  // ---------------------------------------------------------------- generic sections / tables
  "clar.sectionMissing": "缺少章节：{label}",
  "clar.sectionEmpty": "章节内容为空：{label}",
  "tbl.noTable": "{label} 缺少 Markdown 表格",
  "tbl.missingColumn": "{label} 表格缺少列：{header}",
  "tbl.noRows": "{label} 表格没有数据行",
  "gen.unknown": "校验错误：{message}",

  // ---------------------------------------------------------------- clarification
  "clar.acceptanceMissing":
    "{label}缺少「验收口径语义」章节：每个 REQ 必须填写 判定入口 | 边界条件 | 反证条件 | 阈值归属（可判定、非占位）。",
  "clar.acceptanceNoTable":
    "{label}「验收口径语义」缺少 Markdown 表格（REQ | 判定入口 | 边界条件 | 反证条件 | 阈值归属）。",
  "clar.acceptanceMissingColumn": "{label}「验收口径语义」表格缺少列：{header}",
  "clar.acceptanceEmptyReq": "{label}「验收口径语义」存在缺少 REQ 的行。",
  "clar.acceptanceBadReq": "{label}「验收口径语义」REQ 编号非法：{req}。",
  "clar.acceptanceUnknownReq": "{label}「验收口径语义」引用了不存在的需求 {req}。",
  "clar.acceptanceDuplicateReq": "{label}「验收口径语义」需求 {req} 存在重复行。",
  "clar.acceptanceValue":
    "{label}「验收口径语义」{req} 的「{column}」缺失、为占位或不可判定（当前：{value}）；必须填写可验证的判定口径。",
  "clar.acceptanceMissingReq":
    "{label}「验收口径语义」缺少需求 {req} 的判定口径（判定入口/边界条件/反证条件/阈值归属）。",
  "clar.reqBadId": "功能需求 ID 非法：{id}，期望 REQ-001。",
  "clar.reqMissingAcceptance": "功能需求 {id} 缺少验收标准。",
  "clar.reqMissingDescription": "功能需求 {id} 缺少功能描述。",
  "clar.reqNone": "至少需要一条功能需求。",
  "clar.outOfScopeEmpty": "范围外必须明确列出本次不做的内容，不能写“无”或留空。",
  "clar.techStackDenied":
    "澄清阶段不得自行替需求提出人决定技术栈；技术栈应记录在 §技术栈与运行环境（需求提出人确认）。命中：“{term}”。",
  "clar.techStackMissing": "未记录需求提出人确认的技术栈；请先向需求提出人补问并记录后再进入设计。",
  "clar.techStackUnconfirmed":
    "技术栈小节存在，但没有「确认」记录（确认人/确认时间）；请先向需求提出人补问再进入设计。",
  "clar.staleQuestions":
    "问题集在范围冻结后发生变化（questionsRevision 不一致或存在未处置问题）；请更新澄清件后重新冻结范围，或登记 no-impact 处置。",
  "clar.badDisposition":
    "问题处置缺失或非法（incorporated 需 dispositionRefs；no-impact 需 ≥10 字符理由与确认人；superseded 需指出替代 Q-ID）。",
  "clar.scopeBindingMismatch":
    "范围冻结绑定的 feasibilityHash/conditionsHash/questionsRevision 与当前内容不一致；请重新冻结范围并重新评审。",
  "clar.feasibilityBlocked":
    "当前可行性结论为不可行，或有条件可行的前置条件已变化且未重新接受；阻断推进。",
  "clar.duplicateReq":
    "功能需求 {id} 重复出现（首次第 {first} 行，重复第 {duplicate} 行）；同一 REQ ID 不得在多张基线表/多行重复声明。",
  "clar.registryError": "设计注册表解析/校验错误：{message}",
  "art.agentsOverwrite":
    "AGENTS.md 插件管理区存在人工修改且新提交未包含这些修改；请把人工内容移入用户区，或显式 overwrite=\"replace\" 覆盖。",
  "hot.entryMissing": "热修缺少最小入口包（hotfix-note/授权/复现/回滚/验证策略）：{message}",
  "def.secondJudgmentMissing":
    "缺陷 {id} 为 blocker 或存在争议：tester verify/reject 前需要第二判断（resolved ESC 接受项精确含 defect:{id}，含 :verify/:reject 变体）。",
  "def.badDispute": "缺陷争议或第二判断记录非法：{message}",
  "role.unknownPreset":
    "当前 preset 不属于需求流程角色，也未列入 leadPresets；拒绝访问需求工具（fail-closed）。",
  "base.badDeclaration": "基线后置声明非法：{message}",
  "base.targetMissing": "基线后置目标未创建：{message}",
  "base.evidenceMissing": "基线后置目标已创建但缺少当前指纹通过证据：{message}",
  "base.targetedRejected":
    "targeted 不接受基线后置声明（不进入基线，走缺陷局部回归 req_verify(scope=\"targeted\")）。",
  "ign.writeFailed": "忽略规则初始化写入失败：{message}",
  "ign.notConfirmed": "忽略规则迁移需要 lead 显式 apply=true 且 confirm=true；未确认时拒绝任何写入。",
  "ign.trackedForbidden": "全仓索引仍有禁止入库产物：{message}",
  "store.counterBehind":
    "持久计数器低于历史最大编号（{kind}：counter={counter}，max={max}）；已按最大值修正，不回退、不复用。",

  // ---------------------------------------------------------------- feasibility
  "feas.badVerdict": "可行性结论必须是“可行 / 有条件可行 / 不可行”之一。",
  "feas.conditionalNoConditions": "有条件可行必须列出前置条件。",

  // ---------------------------------------------------------------- design / build toolchain
  "dsgn.buildToolchainMissing":
    "{label}缺少「{sectionLabel}」章节：须写清自研源码与可重建依赖/工具链缓存边界、依赖锁文件/git 依赖固定/工具链固定版本文件、仓库根构建脚本目录与缓存清理命令、构建阶段与运行时网络边界、忽略规则与构建/开发文档更新（IMP-0045）。",
  "dsgn.buildToolchainEmpty":
    "{label}「{sectionLabel}」章节为空或只有占位内容：必须填写五个要素——源码/缓存边界、版本锁定、构建脚本目录与清理命令、网络边界、忽略规则与文档更新（IMP-0045）。",
  "dsgn.buildToolchainElement": "{label}「{sectionLabel}」缺少关键要素：{element}。",

  // ---------------------------------------------------------------- UI design
  "ui.missingDiagram":
    "{label}缺少低保真界面示意图或页面流向图：界面类需求必须提供可验证的图代码块（mermaid/ASCII）或图片引用（如 ```mermaid / ~~~text / ![示意图](path)）。",
  "ui.missingElementTable":
    "{label}缺少界面元素清单表格：列必须包含 元素ID | 区域 | 必需元素 | 状态 | 操作路径 | 目标视口。",
  "ui.elementTableColumn": "{label}界面元素清单表格缺少列：{header}",
  "ui.elementBadId": "{label}界面元素清单的元素ID非法：「{id}」，期望 UI-001。",
  "ui.elementDuplicateId": "{label}界面元素清单的元素ID重复：{id}。",
  "ui.elementMissingField": "{label}界面元素 {id} 缺少「{column}」。",
  "ui.elementBadViewport":
    "{label}界面元素 {id} 的「目标视口」必须给出明确尺寸（如 1280x800），当前：「{viewport}」。",
  "ui.elementNone": "{label}界面元素清单没有任何 UI-NNN 元素行。",
  "ui.noDeclarationClarification":
    "未显式声明「界面类需求：是/否」，已按功能需求/功能原型中的界面关键词判定为界面类需求；建议在澄清件显式声明。",
  "ui.noDeclarationSimple":
    "未显式声明「界面类需求：是/否」，已按功能需求/功能原型中的界面关键词判定为界面类需求；建议在 §1.1 显式声明。",
  "ui.layoutMissingSection":
    "{label}缺少详细线框图/布局图与交互流程状态矩阵章节（如「界面线框、布局与状态矩阵」）。",
  "ui.layoutMissingDiagram":
    "{label}缺少详细线框图/布局图：界面类需求必须给出可验证的图代码块（mermaid/ASCII）或图片引用。",
  "ui.layoutMissingKeyword":
    "{label}线框/布局图缺少：{keyword}（区域位置与层级、固定尺寸或栅格、最小视口、滚动策略、颜色/字体规范、状态样式）。",
  "ui.stateMissingTable":
    "{label}缺少交互流程与状态矩阵表格：列必须包含 状态 | 触发 | 界面表现 | 操作 | 下一状态。",
  "ui.stateTableColumn": "{label}状态矩阵表缺少列：{header}",
  "ui.stateMissingState": "{label}状态矩阵存在缺少「状态」的行。",
  "ui.stateMissingValue": "{label}状态矩阵「{state}」缺少可判定的「{column}」。",
  "ui.stateNoRows": "{label}状态矩阵没有数据行。",
  "ui.mappingMissingTable":
    "{label}缺少界面元素映射表：列为 元素ID | 区域/元素 | DOM选择器/CSS | 文件 | 接口字段/帧字段 | 状态，且每个界面元素必须分配稳定 UI-NNN。",
  "ui.mappingTableColumn": "{label}界面元素映射表缺少列：{header}",
  "ui.mappingBadId": "{label}界面元素映射表的元素ID非法：「{id}」，期望 UI-001。",
  "ui.mappingDuplicateId": "{label}界面元素映射表的元素ID重复：{id}。",
  "ui.mappingMissingFile":
    "{label}界面元素映射表 {id} 缺少可识别的实现文件路径（相对路径，如 src/ui.js）。",
  "ui.mappingMissingDom": "{label}界面元素映射表 {id} 缺少 DOM 选择器/CSS 映射。",
  "ui.mappingMissingField":
    "{label}界面元素映射表 {id} 缺少接口字段/帧字段映射（无字段写「无」）。",
  "ui.mappingNoRows": "{label}界面元素映射表没有任何 UI-NNN 元素行。",
  "ui.filesMissingTable":
    "{label}缺少交付文件清单：列为 文件路径 | 职责 | 对应元素/区域（列出必须交付的真实前端/界面相对路径）。",
  "ui.filesTableColumn": "{label}交付文件清单缺少列：{header}",
  "ui.filesMissingPath":
    "{label}交付文件清单存在缺少可识别相对文件路径的行：「{path}」。",
  "ui.filesMissingResponsibility": "{label}交付文件清单 {paths} 缺少「职责」。",
  "ui.filesMissingElements": "{label}交付文件清单 {paths} 缺少「对应元素/区域」。",
  "ui.filesNoRows": "{label}交付文件清单没有任何文件行。",
  "ui.mappingMissingElements":
    "{label}界面元素映射表缺少界面元素清单中的元素：{ids}。界面元素清单中的每个 UI-NNN 都必须映射到 DOM/文件/接口字段/帧字段。",
  "ui.fileListMissingElements":
    "{label}交付文件清单没有覆盖界面元素清单中的元素：{ids}。请在「对应元素/区域」列引用对应 UI-NNN。",
  "ui.mappingFileUnlisted":
    "{label}界面元素映射表引用的实现文件未列入交付文件清单：{files}。",

  // ---------------------------------------------------------------- structured acceptance
  "esc.refInvalid":
    "[ERR-ESC-001] {label} 引用的升级 {id} 不存在或尚未由真人解决（当前 {status}）；请检查升级 ID 并通过 req_escalate(action=\"resolve\", acceptedItems=[...]) 获取真人裁决。",
  "esc.missingKey":
    "[ERR-ESC-002] {label} 缺少结构化「接受项键」：新需求必须在表列或正文行内写出被接受的精确键（如 ESC-001；接受项键：{example}，或紧凑写法 ESC-001[{example}]）；正文说明不参与判定。",
  "esc.invalidItem":
    "[ERR-ESC-003] acceptedItems 含无效/空项：{items}；每个接受项必须是精确键（ID 如 TC-001，命名空间/路径如 file:src/a.css、scope:src/a.js、smoke:browser，或规范化 label ≥2 字符；通配仅完整项 \"*\"/\"全部\"）。",
  "esc.notAccepted":
    "[ERR-ESC-004] {label} 引用的升级 {id} 未接受该项。期望键：{expected}；该升级已接受（acceptedItems，canonical）：{accepted}；可接受键清单：{accepted}；如需接受，请由真人裁决后由主控调用 req_escalate(action=\"resolve\", escalationId:\"{id}\", decision:\"<真人决定>\", requirementAction:\"continue\", acceptedItems:[\"{example}\"])。说明：接受项按精确键匹配（ID/路径/命名空间/label 全等；不使用正文措辞；通配仅显式 \"*\"/\"全部\"/\"scope:*\"）。",
  "git.branchMismatch":
    "[ERR-GIT-010] 当前分支 {current} 不是需求分支 {expected}；请切回需求分支（或重新开始开发记录正确的分支）后再执行。",
  "git.deliverDirtyOrHead":
    "[ERR-GIT-011] {detail}",

  // ---------------------------------------------------------------- tests
  "test.coverageMissingEntries":
    "设计条目覆盖矩阵缺少设计条目：{ids}。每条设计条目（REQ/FP/TP/MOD/IF/WB/DTC/字段/帧/UI）至少一个测试用例/证据，缺项阻断；不得只覆盖已实现部分。",
  "test.coverageCountMismatch":
    "设计条目覆盖计数不一致：注册表共 {total} 条，覆盖矩阵有效覆盖 {covered} 条（{missing} 条未覆盖）。",
  "test.coverageNoTable":
    "设计条目覆盖矩阵 缺少 Markdown 表格（设计条目 | 条目类型/来源 | 对应TC | 证据/断言）。",
  "test.coverageColumn": "设计条目覆盖矩阵 表格缺少列：{header}",
  "test.coverageRowNoId":
    "设计条目覆盖矩阵 第 {row} 行缺少可识别的设计条目 ID（{entry}）。",
  "test.coverageRowNoType": "设计条目覆盖矩阵 {ids} 缺少条目类型/来源。",
  "test.coverageRowNoTc": "设计条目覆盖矩阵 {ids} 缺少对应 TC。",
  "test.coverageRowUnknownTc": "设计条目覆盖矩阵 引用了不存在的测试用例 {tc}。",
  "test.coverageRowNoAssertion": "设计条目覆盖矩阵 {ids} 缺少证据/断言。",
  "test.coverageRowBadId": "设计条目覆盖矩阵 编号格式非法：{id}。",
  "test.coverageRowOrphan": "设计条目覆盖矩阵 引用了不存在的设计条目 {id}（孤儿引用）。",
  "test.existenceNoTable":
    "存在性/负向测试 缺少 Markdown 表格（条目 | 预期 | 判定方式 | 对应TC）。",
  "test.existenceColumn": "存在性/负向测试 表格缺少列：{header}",
  "test.existenceRowNoId":
    "存在性/负向测试 第 {row} 行缺少可识别的设计条目 ID（{entry}）。",
  "test.existenceMissing":
    "存在性/负向测试缺少条目：{ids}。设计存在但当前实现可能缺失的条目（文件/模块、路由/接口、资源、字段/帧字段、界面元素、点击响应等）必须设计存在性/负向测试；缺实现时测试必须失败。",
  "test.contractMissing":
    "契约接线矩阵缺少契约项：{ids}。每个接口/字段/帧字段/界面元素至少一行生产端→传输帧→消费端断言/证据，并对应已有 TC。",
  "test.uncoveredNotAccepted":
    "测试用例 {tc} 为未执行/未覆盖/未自动化，但未在「未覆盖/未自动化条目」中关联已由真人明确接受该项的升级记录（ESC-xxx 已 resolved 且 acceptedItems 含 {tc}）。不得只写进风险或转嫁验收人。",
  "test.tpUncovered": "测试点 {tp} 没有被任何测试用例覆盖。",
  "test.reqUncovered": "需求 {req} 没有被任何测试用例覆盖。",
  "test.fpUncovered": "功能点 {fp} 没有被任何测试用例覆盖（直接引用 FP 或经 TP 覆盖）。",
  "test.tcBadId": "测试用例 ID 非法：{id}，期望 TC-001。",
  "test.tcDuplicateId": "测试用例 ID 重复：{id}。",
  "test.tcMissingExpected": "测试用例 {id} 缺少预期结果。",
  "test.tcNoLink": "测试用例 {id} 未关联 TP 或 REQ。",
  "test.caseFailed": "用例 {tc} 结果为“{status}”，未通过。",
  "test.reportMissingCase": "测试报告缺少用例 {tc} 的结果。",
  "test.planActualMissingCase": "计划 vs 实际执行缺少用例 {tc} 的记录。",
  "test.resultMismatch":
    "用例 {tc} 在「用例结果」与「计划 vs 实际执行」中的结果不一致（{result} vs {actual}）。",
  "test.planActualNoTable":
    "计划 vs 实际执行 缺少 Markdown 表格（TC | 计划 | 实际结果 | 证据ID | 升级ID）。",
  "test.conclusionNotPass": "最终结论必须是 PASS / 通过。",
  "test.reportNoFingerprint": "测试报告缺少代码指纹。",
  "test.planCleanupMissing":
    "测试计划「进程清收与泄漏检查」缺少{keyword}的清理方式/无残留断言（IMP-0038/TS-20）。",
  "test.planCleanupConclusion":
    "测试计划「进程清收与泄漏检查」缺少清理方式或无残留断言（IMP-0038/TS-20）。",
  "test.reportCleanupMissing":
    "测试报告「进程清收与泄漏检查」缺少清理结果或无残留结论（IMP-0038/TS-20）。",
  "test.nfrReportMissing": "NFR 验证结果缺少指标“{indicator}”。",
  "test.nfrReportNoPass": "NFR 验证结果没有通过结论。",
  "test.nfrPlanMissing": "NFR 指标“{indicator}”缺少验证方案。",
  "test.planNoDifference":
    "必须说明与开发视角用例的差异（标准模式 P2 用例 / 简易模式简易设计的 FP→TP），证明独立设计。",
  "test.lifecycleGuardMissing":
    "需求含连接/会话/异步生命周期：测试计划必须有覆盖迟到/重复/乱序事件与终态入口守卫的对应 TC（IMP-0044/TS-21）。",
  "test.lifecycleNotApplicable":
    "需求含连接/会话/异步生命周期，不能在「异步生命周期与终态守卫」中写「不适用」（IMP-0044/TS-21）。",
  "test.riskNoEscalation":
    "{label}包含未自动验证/人工走查/无法测量等风险条目但未关联已解决且明确接受的升级记录（ESC-xxx）：{line}。风险不得默认转嫁验收人；请先通过 req_escalate(action=\"resolve\", acceptedItems=[...]) 由真人明确接受该项。",
  "test.riskNotAccepted":
    "{label}关联的升级 {id} 未在 resolved 时通过 acceptedItems 明确接受该项：{line}。",
  "test.escalationMissing": "{label} 引用的升级 {id} 不存在。",
  "test.escalationUnresolved": "{label} 引用的升级 {id} 尚未由真人解决（当前 {status}）。",
  "test.escalationNotAccepted":
    "{label} 关联的升级 {id} 未在 resolved 时通过 acceptedItems 明确接受该项；请在 req_escalate(action=\"resolve\", acceptedItems=[...]) 中列出被接受的条目，否则不得放行：{item}",
  "test.riskEscalationMissing": "{label}引用的升级 {id} 不存在。",
  "test.riskEscalationUnresolved": "{label}引用的升级 {id} 尚未由真人解决（当前 {status}）。",

  // ---------------------------------------------------------------- development / reconcile
  "dev.noEvidenceId": "开发报告必须引用至少一个证据 ID（EV-001）。",
  "dev.buildToolchainMissing": "缺少章节：8. 构建与工具链",
  "dev.reconcileBadPath":
    "设计声明的交付文件路径非法（必须是代码目录内的相对路径）：{path}（来源 {source}/{section}）。",
  "dev.reconcileMissing":
    "设计声明的必需交付文件在代码目录缺失：{path}（来源 {source}/{section}）。请实现并提交该文件；如确认不交付，须通过 req_escalate(action=\"resolve\", acceptedItems=[\"file:{path}\"]) 由真人明确接受，或走变更流程更新设计文件清单，否则不得推进。",
  "dev.reconcileEmpty":
    "设计声明的必需交付文件在代码目录为空（0 字节）：{path}（来源 {source}/{section}）。请实现并提交该文件；如确认不交付，须通过 req_escalate(action=\"resolve\", acceptedItems=[\"file:{path}\"]) 由真人明确接受，或走变更流程更新设计文件清单，否则不得推进。",
  "dev.reconcileAccepted":
    "设计声明的交付文件 {path} {status}，已由真人升级记录明确接受（{acceptText}）。",
  "dev.evidence": "验证证据缺失/过期/失败。",
  "evid.command": "验证命令未配置或不可解析。",

  // ---------------------------------------------------------------- config check
  "cfg.unknownSlot": "未知验证命令槽位「{name}」；允许：{allowed}。",
  "cfg.empty": "验证命令「{name}」为空，无法解析执行。",
  "cfg.controlChars": "验证命令「{name}」包含换行或控制字符，必须是单条可解析命令。",
  "cfg.shellOperator": "验证命令「{name}」以 shell 操作符开头，无法解析可执行命令。",
  "cfg.unbalancedQuotes": "验证命令「{name}」引号不配对，无法解析执行。",
  "cfg.noExecutableName": "验证命令「{name}」缺少可执行命令名。",
  "cfg.shellExpansion": "验证命令「{name}」的可执行命令名包含未解析的 shell 展开：{head}。",
  "cfg.executableMissing":
    "验证命令「{name}」可执行工具不存在或不可解析：{head}（请确认已在 PATH 中或改用可执行路径）。",
  "cfg.noCommands": "没有配置任何验证命令；请由主控调用 req_config(commands={...})。",
  "cfg.missingRequired": "缺少必需验证命令槽位：{name}。请由主控调用 req_config 配置。",

  // ---------------------------------------------------------------- git / review scope
  "git.deliverables":
    "git 交付产物不合规：{where}禁止入库的{categoryLabel} {file}（{label}；规则 {rule}）。请执行 git rm --cached {file}（保留本地文件）并提交移除；过程/结果产物不得进入 git 历史，已进入历史的部分不自动改写，需人工裁决。",
  "git.scopeCreep":
    "代码评审范围蔓延：产品源码改动 {file} 未在设计的交付文件清单中声明（已声明 {declared} 个文件）。请移除该改动、补齐设计（走变更流程/重新设计），或由真人 req_escalate(action=\"resolve\", acceptedItems=[\"scope:{file}\"]) 明确接受。",
  "git.scopeCreepAccepted":
    "代码评审范围蔓延已由真人接受：{file} 不在设计交付文件清单中（acceptedItems scope:{file}）。",
  "git.scopeUnresolved": "无法解析评审范围：{error}",

  // ---------------------------------------------------------------- smoke
  "smoke.protocol": "smoke 日志协议不合格：{detail}",
  "smoke.missingHttp":
    "缺少页面 GET 断言标记 SMOKE_HTTP_OK（格式：SMOKE_HTTP_OK url=<url> status=200 mime=<mime>）。",
  "smoke.httpStatus": "SMOKE_HTTP_OK 页面断言状态不是 200：{line}",
  "smoke.httpMime": "SMOKE_HTTP_OK 页面断言缺少 MIME：{line}",
  "smoke.missingSummary":
    "缺少静态资源汇总标记 SMOKE_ASSETS_OK（格式：SMOKE_ASSETS_OK count=<资源数>）。",
  "smoke.missingAssetDetail":
    "未输出任何静态资源断言明细 SMOKE_ASSET_OK（页面引用的每个静态资源都须断言 HTTP 状态/MIME/非空）。",
  "smoke.assetStatus": "SMOKE_ASSET_OK 资源断言状态不是 200：{line}",
  "smoke.assetMime": "SMOKE_ASSET_OK 资源断言缺少 MIME：{line}",
  "smoke.assetBytes":
    "SMOKE_ASSET_OK 资源断言缺少非空字节数 bytes=<n>（n>0）：{line}",
  "smoke.summaryMissingCount": "SMOKE_ASSETS_OK 缺少 count=<n>：{line}",
  "smoke.summaryCountMismatch":
    "SMOKE_ASSETS_OK count={count} 与 SMOKE_ASSET_OK 明细行数 {lines} 不一致（必须逐个断言页面引用的全部静态资源）。",
  "smoke.browserViewport":
    "SMOKE_BROWSER_OK 必须按 1280x800 视口渲染（viewport=1280x800）：{line}",
  "smoke.browserInteraction":
    "SMOKE_BROWSER_OK 必须至少驱动一次关键交互并写明 interaction=<动作>：{line}",
  "smoke.browserNotAccepted":
    "{base}：缺少无头浏览器渲染/关键交互证据（SMOKE_BROWSER_OK viewport=1280x800 interaction=<动作>）；环境无浏览器时须由真人通过 req_escalate(action=\"resolve\", acceptedItems=[\"smoke:browser\"]) 明确接受真实渲染风险。",
  "smoke.evidenceMissing":
    "{base}：缺少 smoke 证据。请由主控用 req_config(commands={smoke:\"...\"}) 配置界面冒烟命令（package.json 的 test:smoke/smoke 会自动探测），再调用 req_verify(names=[\"smoke\"]) 产出当前代码指纹下 exit=0 的证据。",
  "smoke.evidenceFailed":
    "{base}：smoke 证据 {id} 退出码为 {exitCode}；修复页面/资源/交互后重新运行 req_verify(names=[\"smoke\"])。",
  "smoke.evidenceStale":
    "{base}：smoke 证据 {id} 不是针对当前代码指纹；请提交后重新运行 req_verify(names=[\"smoke\"])。",
  "smoke.fingerprintError": "{base}：无法计算代码指纹：{error}",
  "smoke.logUnreadable": "{base}：smoke 证据 {id} 的日志不可读（{path}）。",
  "smoke.logInvalid": "{base}：smoke 证据 {id} 日志不合格——{error}",

  // ---------------------------------------------------------------- storage / lock / security
  "store.lockTimeout":
    "状态锁等待超时（ERR-STORE-001）：锁路径 {lockPath}。请确认持有进程未在执行长命令（长命令应在锁外执行），稍后用 req_status 重试或重新执行 req_verify/req_advance；不要手工删除 state.lock，陈旧锁会在持有者退出后自动清理。",
  "store.schema": "需求状态 schema 版本不兼容或迁移失败：{detail}",
  "store.revision": "需求状态 revision 不一致（期望 {expected}，磁盘 {actual}）：请重新读取状态后再写入。",
  "store.archive": "events 归档不一致（ERR-STORE-004）：{detail}",
  "store.reentry":
    "同异步调用链重复获取状态锁（ERR-STORE-005）：{key}。请把 loadState→修改→saveState 合并到同一个 withState/withStateLock 临界区，或把内部函数改为接收已加载的 state 参数。",
  "store.corrupted": "需求状态文件损坏：{id}（{error}）",
  "store.dirExists": "需求目录已存在，拒绝覆盖：{id}",
  "sec.path":
    "非法路径（ERR-SEC-001）：{candidate}。路径必须是根目录内的相对路径，不允许绝对路径、盘符/UNC、NUL、.. 或 symlink 逃逸。",
  "evid.changedDuringRun":
    "验证期间代码/状态发生变化（ERR-EVID-005），本次证据已丢弃，请重新运行验证命令。",
  "art.consistency":
    "交付件文件与状态注册不一致（ERR-ART-020）：{kind}。请重新提交该交付件（req_artifact）以恢复一致。",
  "art.stageChanged":
    "交付件提交阶段已变化（ERR-ART-021）：入口阶段 {from}，当前阶段 {to}，交付件 {kind} 在当前阶段不被接受。",
  "rev.stageChanged": "评审提交期间阶段或材料发生变化（ERR-REV-061）：请重新取材料后提交。",

  // ---------------------------------------------------------------- structured artifacts (OPT-01)
  "art.badJson": "req-artifact 结构块不是合法 JSON 对象（ERR-ART-001）：{detail}",
  "art.duplicateBlock": "交付件含 {count} 个 req-artifact 结构块（ERR-ART-002）：只能保留唯一一个。",
  "art.kindMismatch": "req-artifact 结构块 kind=「{found}」与交付件类型「{expected}」不符（ERR-ART-003）。",
  "art.versionMismatch": "req-artifact 结构块 schemaVersion={found} 不受支持（ERR-ART-004）：当前只支持 {expected}。",
  "art.payloadShape": "req-artifact 结构块 payload 形状非法（ERR-ART-005）：{detail}",
  "art.semanticMismatch": "req-artifact 结构块与 Markdown 语义不一致（ERR-ART-006）：{detail}",
  "art.dataContentMismatch": "data 与 content 语义不一致或两者都未提供（ERR-ART-007）：{detail}",
  "art.blockRequired": "structured 模式下交付件「{kind}」缺少 req-artifact 结构块（ERR-ART-008）。",
  "art.generatedTampered": "生成区被手改：生成标记 semanticHash 与 payload 重算结果不一致（ERR-ART-009）。",
  "art.legacyWarning": "遗留交付件「{kind}」未带 req-artifact 结构块（ERR-ART-010）：新需求将要求结构化块。",

  // ---------------------------------------------------------------- review applicability (J1)
  "rev.naNotAllowedCore": "检查项 {id} 为核心项，不允许 NA（ERR-REV-050）：{item}",
  "rev.naReasonMissing": "检查项 {id} 填 NA 但缺少具体理由或结构化事实依据（ERR-REV-051）：{detail}",
  "rev.requiredNotPass": "批准时以下 required 检查项未 pass（ERR-REV-052）：{ids}",
  "rev.evidenceUnverifiable": "检查项 {id} 缺少可核查证据（ERR-REV-053）：请引用文件、章节、行号、实体 ID 或指纹。",
  "rev.counterEvidenceMissing": "批准且零发现时缺少高风险反证说明（ERR-REV-054）：{detail}",
  "rev.factsMissing": "结构化适用性事实缺失或与当前交付件不一致（ERR-REV-055）：{detail}",
  "rev.naForbiddenByFacts": "按当前结构化事实检查项 {id} 为必需，不允许 NA（ERR-REV-056）：{detail}",
  "rev.factsMismatch": "提交自报的适用性依据与插件重算的事实不一致（ERR-REV-057）：{detail}",

  // ---------------------------------------------------------------- NFR-ID registry (H2)
  "nfr.badId": "NFR-ID 缺失/非法/重复（ERR-NFR-030）：{detail}",
  "nfr.missingIdColumn": "NFR 指标表缺少 NFR-ID 列（ERR-NFR-031）：新需求必须为每个 NFR 指标分配 NFR-NNN，例如 {example}。",
  "nfr.duplicateIndicator": "同类别存在重复 NFR 指标名（ERR-NFR-032）：{detail}",
  "nfr.idReuse": "NFR-ID 复用/类别变更/已退役 ID 重现（ERR-NFR-033）：{detail}",
  "nfr.missingResponse": "NFR 追踪不完整（ERR-NFR-034）：{detail}",
  "nfr.unknownId": "引用了不存在的 NFR-ID（ERR-NFR-035）：{detail}",

  // ---------------------------------------------------------------- change classification (TODO 91)
  "chg.rulesDigest": "变更分类规则摘要已变化（ERR-CHG-001）：{detail}",
  "chg.downgradeRejected": "拒绝以需求级接受项把行为类路径降级为文档类（ERR-CHG-003）：{detail}",
  "chg.missingFingerprints": "slots 模式证据缺少槽位指纹（ERR-CHG-004）：{detail}",

  // ---------------------------------------------------------------- protocol registry / preflight (TODO 88/89/90)
  "proto.missing": "协议定义缺失或非法（ERR-PROTO-001）：{detail}",
  "proto.drift": "协议示例与校验器行为不一致（ERR-PROTO-002）：{detail}",
  "proto.unsupported": "协议/协议版本不支持或已废弃（ERR-PROTO-003）：{detail}",
  "proto.badRequest": "预检请求非法（ERR-PROTO-004）：{detail}",
  "proto.inconsistent": "预检结果与提交/门禁结果不一致（ERR-PROTO-005）：{detail}",
  "proto.sectionAmbiguous": "必需章节存在多重匹配/歧义（ERR-PROTO-010）：{detail}",
  "proto.sectionUnrecognized": "标题层级/编号无法识别（ERR-PROTO-011）：{detail}",
  "proto.filelistAmbiguous": "文件清单简写基目录歧义（ERR-PROTO-020）：{detail}",
  "proto.filelistNoMatch": "文件清单目录/通配项无匹配（ERR-PROTO-021）：{detail}",
  "proto.commandGrammar": "验证命令文法不可解析（ERR-PROTO-030）：{detail}",

  // ---------------------------------------------------------------- design file-list paths (TODO 78/90b)
  "des.badPath": "设计交付文件路径非法/越界/占位（ERR-DES-006）：{detail}",
  "des.pathType": "设计交付文件路径类型冲突（ERR-DES-007）：{detail}",
  "des.modFields": "[ERR-DES-001] MOD 字段缺失/占位或对应 FP 无效：{detail}",
  "des.ifFields": "[ERR-DES-002] IF 字段缺失/占位：{detail}",
  "des.wbFields": "[ERR-DES-003] 白盒测试用例字段缺失/占位/缺反证条件：{detail}",
  "des.dtcFields": "[ERR-DES-004] 功能测试用例字段缺失/占位/缺反证条件：{detail}",
  "des.placeholder": "[ERR-DES-005] 字段为占位/空泛/模板残留：{detail}",
  "des.openQuestionShape": "[ERR-DES-010] 开放问题表结构非法：{detail}",
  "des.openQuestionUnresolved": "[ERR-DES-011] 开放问题未解决或关联 Q/ESC 未决：{detail}",
  "des.openQuestionInvalid": "[ERR-DES-012] 开放问题关联无效/缺理由/与约束继承矛盾：{detail}",
  "des.edgeKind": "[ERR-DES-020] 设计引用 kind 错误：{detail}",
  "des.edgeOrphan": "[ERR-DES-021] 父引用缺失/孤儿引用：{detail}",
  "des.edgeCycle": "[ERR-DES-022] 父子引用环：{detail}",
  "des.contractEndpoint": "[ERR-DES-023] 契约端点为空/占位或引用不存在：{detail}",
  "des.errorCode": "[ERR-DES-024] 错误码作用域/冲突/未声明引用非法：{detail}",
  "des.errorNegative": "[ERR-DES-025] 错误分支未映射 WB/DTC 或映射类型错误：{detail}",
  "des.compatSection": "[ERR-DES-026] 兼容/迁移/配置结构缺失、应适用未适用或与 IF 兼容策略冲突：{detail}",
  "des.stateRef": "[ERR-DES-030] 状态/事件引用未声明：{detail}",
  "des.stateDeterminism": "[ERR-DES-031] 重复或非确定的 (current,event) 迁移：{detail}",
  "des.stateReachability": "[ERR-DES-032] 无终态/不可达状态/死路：{detail}",
  "des.stateTerminal": "[ERR-DES-033] 非法离开终态或终态迟到事件无无操作声明：{detail}",
  "des.stateConsistency": "[ERR-DES-034] P1/P2 状态迁移不一致或补充迁移非法：{detail}",
  "des.stateGuard": "[ERR-DES-035] 守卫/动作/处理/副作用为空且无理由：{detail}",
  "des.riskDfx": "[ERR-DES-040] 风险/DFX 结构缺失、空壳或不适用无理由：{detail}",
  "des.nfrResponse": "[ERR-DES-041] NFR 设计响应未绑定 NFR-ID/实现位置/测量：{detail}",
  "des.detailedFlow": "[ERR-DES-042] 详细流程缺主流程/异常或边界场景或字段不全：{detail}",
  "des.codeRefTable": "[ERR-DES-043] 现状/复用分析缺少结构化引用表：{detail}",
  "des.codeRefMissing": "[ERR-DES-044] 引用的现有文件不存在：{detail}",
  "des.symbolMissing": "[ERR-DES-045] 引用符号/入口不存在：{detail}",
  "des.codeRefKind": "[ERR-DES-046] new/existing 分类矛盾：{detail}",
  "des.codeRefRelation": "[ERR-DES-047] 调用/影响关系未验证且无降级记录：{detail}",
  "des.graphMismatch": "[ERR-DES-050] DesignGraph 与设计件不一致或派生失败：{detail}",
  "des.graphRemoved": "[ERR-DES-051] 删除节点仍有下游引用或未展示下游影响：{detail}",
  "des.upstreamHash": "[ERR-DES-052] 上游设计哈希过期或设计产物被手改未提交：{detail}",
  "des.wbExemption": "[ERR-DES-060] 无独立 WB 豁免不合规或模块结构判定为高风险：{detail}",
  "impl.noValidFiles": "设计声明了文件清单但无可解析的合法文件（ERR-IMPL-001）：{detail}",
  "impl.modEntry": "[ERR-IMPL-002] MOD 入口/导出未声明、未找到或格式非法：{detail}",
  "impl.ifSignature": "[ERR-IMPL-003] IF 符号/签名未实现或与设计不一致：{detail}",
  "impl.errorBranch": "[ERR-IMPL-004] 错误分支未实现或缺少负向证据：{detail}",

  // ---------------------------------------------------------------- command resolution / probe (TODO 93)
  "exec.notFound": "[ERR-EXEC-001] 验证命令「{name}」可执行工具未解析：{head}（可执行工具不存在或不可解析；请确认已在 PATH 中或改用可执行路径）。",
  "exec.wrapperNotFound": "[ERR-EXEC-002] 验证命令「{name}」的包装器本体未解析：{wrapper}（可执行工具不存在或不可解析；请确认已在 PATH 中或改用可执行路径）。",
  "exec.scriptMissing": "[ERR-EXEC-003] 验证命令「{name}」的本地脚本不存在：{target}（相对代码目录 {cwd}）。",
  "exec.scriptNameMissing": "[ERR-EXEC-004] 验证命令「{name}」引用的 package.json script 不存在：{script}；可用 scripts：{available}。",
  "exec.aliasUnavailable": "[ERR-EXEC-005] 验证命令「{name}」的 shell/应用别名不可用或平台不支持：{detail}。",
  "exec.probeFailed": "[ERR-EXEC-010] 命令探针失败（无法 spawn/不可执行）：{detail}。",
  "exec.probeBestEffort": "[ERR-EXEC-011] 命令探针为 best-effort（超时或工具不支持版本参数）：{detail}。",
  "exec.hardcodedShell": "[ERR-EXEC-020] 配置命令或生成脚本硬编码了具体 shell 可执行路径（{path}）；建议改用可解析别名（pwsh/powershell）或 Node 入口/独立脚本（node build/...），通过 ComSpec/SHELL 探测跨平台入口。",

  // ---------------------------------------------------------------- role flow / packet / confirmations / GA analysis (TODO 66/68/69/74/77)
  "clar.packetCompile": "[ERR-CLAR-060] 冻结时 ClarificationPacket 编译失败：{detail}",
  "clar.packetStale": "[ERR-CLAR-061] 下游消费的 packetVersion/semanticHash 不是当前活动版本：{detail}",
  "clar.packetQuestionUnresolved": "[ERR-CLAR-064] 已答问题未编译进澄清包或处置不完整：{detail}",
  "clar.packetModelMissing": "[ERR-CLAR-065] 结构化 packet 语义模型缺失或解析失败：{detail}",
  "clar.wordingUpgraded": "[ERR-CLAR-066] 自报 wording 与结构化语义 diff 不一致，已自动升级为 semantic：{detail}",
  "clar.changeClassConflict": "[ERR-CLAR-067] 变更分类/失效矩阵出现第二套判断：{detail}",
  "clar.feasibilityVerdict": "[ERR-CLAR-071] 可行性结论必须使用严格枚举字段（feasible/conditional/not_feasible）。",
  "clar.feasibilityBodies": "[ERR-CLAR-072] 可行性「依据」「风险与应对」必须包含实质内容与可核查要素：{detail}",
  "clar.feasibilityCriterion": "[ERR-CLAR-073] 有条件可行的每条前置条件必须包含可验证完成标准与确认记录：{detail}",
  "clar.anglesIncomplete": "[ERR-CLAR-074] 澄清角度/逐角度不做项缺行、无结论、占位或过短：{detail}",
  "clar.acceptanceSource": "[ERR-CLAR-075] 验收口径缺少来源/来源凭证，或作者推导未获评审接受：{detail}",
  "clar.scopeRiskCoverage": "[ERR-CLAR-078] 与需求相关的维度只写「不适用」/占位，缺少实质结论：{detail}",
  "rev.materialDigestMismatch": "[ERR-REV-060] 材料在取页后已变化（digest 不一致）：请重新调用 req_review_input 从 part 0 取最新材料后再提交。",
  "rev.materialVersionMissing": "[ERR-REV-062] 分页投递记录缺少材料版本或与当前不一致：请重新取材料。",
  "conf.missing": "[ERR-CONF-001] 缺少必须的确认记录：{detail}",
  "conf.invalidId": "[ERR-CONF-002] confirmationId 校验失败：{detail}",
  "conf.highRiskMissing": "[ERR-CONF-003] 高风险动作/接受未获得插件发起的 UI 确认：{detail}",
  "conf.hostUnavailable": "[ERR-CONF-004] requireHost=true 但 Host userQuestions 不可用：{detail}",
  "conf.targetMismatch": "[ERR-CONF-005] 确认记录与目标绑定不一致：{detail}",
  "conf.missingConfirmer": "[ERR-CONF-006] 确认人/确认时间缺失或占位：{detail}",
  "conf.askFailed": "[ERR-CONF-007] 插件发起的 UI 问答失败：{detail}",
  "ga.failNoAttempt": "[ERR-GA-001] failed_recorded 缺少真实 analyst 尝试记录或具体错误详情：{detail}",
  "ga.emptyNoBasis": "[ERR-GA-002] 空改进项提交缺少 rationale 或素材摘要绑定：{detail}",
  "ga.docMissingState": "[ERR-GA-003] GA 文档缺少 gaAnalysis 状态/尝试/错误/残余风险/fallback 标注：{detail}",
  "ga.stateMismatch": "[ERR-GA-004] ga_analysis 状态/尝试/失败详情与记录矛盾：{detail}",

  // ---------------------------------------------------------------- test design isolation / TDP / freeze / TC mapping (TODO 44-48)
  "test2.tdpCatalog": "[ERR-TEST-060] 设计测试点目录（TDP）生成失败：{detail}",
  "test2.planColumns": "[ERR-TEST-061] enforced 测试计划缺少必需列/设计依据：{detail}",
  "test2.tdpMapping": "[ERR-TEST-062] TDP 映射错误：{detail}",
  "test2.tdpUndifferentiated": "[ERR-TEST-063] 空泛覆盖/复制 TC：{detail}",
  "test2.oracle": "[ERR-TEST-064] oracle 校验失败：{detail}",
  "test2.designBasis": "[ERR-TEST-065] 测试计划设计依据不一致：{detail}",
  "test2.frozenMissing": "[ERR-TEST-066] 测试计划冻结状态不满足：{detail}",
  "test2.frozenModified": "[ERR-TEST-067] 测试计划冻结后被修改：{detail}",
  "test2.designChanged": "[ERR-TEST-068] 设计材料/TDP 与冻结时不一致：{detail}",
  "test2.sup": "[ERR-TEST-069] 实现补充用例 SUP 违规：{detail}",
  "test2.finalVerdict": "[ERR-TEST-070] 测试报告最终结论不符合严格枚举或与结构化判定不一致：{detail}",
  "test2.testDesignAction": "[ERR-TEST-071] req_test_design 操作被拒绝：{detail}",
  "test2.assignmentIdentity": "[ERR-TEST-072] 隔离 assignment 身份/阶段/会话不匹配：{detail}",
  "test2.isolationUnavailable": "[ERR-TEST-073] 隔离能力不可用或无法校验（fail-closed）：{detail}",
  "test2.assignmentLifecycle": "[ERR-TEST-074] assignment 生命周期违规：{detail}",
  "test2.planSubmitNotIsolated": "[ERR-TEST-075] 非 design-isolation assignment 提交 test-plan 或材料未取完：{detail}",
  "evid2.invalidEvidence": "[ERR-EVID-020] 冻结 TC 的证据无效：{detail}",
  "evid2.unmapped": "[ERR-EVID-021] 证据无法映射到 TC：{detail}",
  "evid2.contradiction": "[ERR-EVID-022] 证据映射矛盾：{detail}",
  "evid2.tcMap": "[ERR-EVID-023] 测试代码 TC-ID 映射错误：{detail}",
  "rev2.basisPaging": "[ERR-REV-020] req_test_basis 分页参数非法或材料已过期：{detail}",
  "rev2.basisAuth": "[ERR-REV-021] req_test_basis 越权：{detail}",
  "rev2.nfrChallengeAuth": "[ERR-REV-030] 仅 clarification_review/simple_review 的必需评审人可提交 NFR 挑战/确认：{detail}",
  "rev2.nfrNotEstablished": "[ERR-REV-031] NFR 适用性结论未成立，不能批准：{detail}",

  // ---------------------------------------------------------------- NFR applicability challenge (TODO 50)
  "nfr2.missingTable": "[ERR-NFR-001] enforced 下缺少 NFR 适用性审查表（16 类）或表列缺失/旧格式：{detail}",
  "nfr2.categories": "[ERR-NFR-002] NFR 适用性审查表 16 类不齐全/重复/未知类别：{detail}",
  "nfr2.status": "[ERR-NFR-003] NFR 适用性取值非法（必须为 适用/不适用）：{detail}",
  "nfr2.meaningless": "[ERR-NFR-004] NFR 不适用行缺影响面/依据/反证或为占位/空泛/过短：{detail}",
  "nfr2.basisRef": "[ERR-NFR-005] NFR 依据引用缺失或不可核查：{detail}",
  "nfr2.metricMismatch": "[ERR-NFR-006] NFR 适用行与指标表矛盾（适用行缺指标/不适用行有指标/零适用却列指标）：{detail}",
  "nfr2.priority": "[ERR-NFR-007] NFR 优先级/阈值确认不合规：{detail}",
  "nfr2.precheckUnaddressed": "[ERR-NFR-008] 需求特征预检命中但判不适用且未给机制级理由：{detail}",
  "nfr2.notEstablished": "[ERR-NFR-009] 零适用 NFR 结论不成立：{detail}",
  "nfr2.badChallenge": "[ERR-NFR-010] NFR 挑战记录非法/不完整：{detail}",
  "nfr2.staleRecord": "[ERR-NFR-011] NFR 适用性记录已失效（绑定哈希/版本/模式不一致）：{detail}",
  "nfr2.designMismatch": "[ERR-NFR-012] 设计与 NFR 适用性结论不一致：{detail}",
  "nfr2.planReportMismatch": "[ERR-NFR-013] 测试计划/报告与 NFR 适用性结论不符：{detail}",
  "nfr2.newPrecheckHit": "[ERR-NFR-014] 预检新命中导致已确认 NFR 结论失效，请走 CR 重新确认：{detail}",
  "nfr2.pilotInvalid": "[ERR-NFR-015] 试点/抽样配置非法或报告未获批准：{detail}",
  "nfr2.sampleInsufficient": "[ERR-NFR-016] sampled 档案抽样/确认覆盖不足：{detail}",
  "nfr2.costReportMissing": "[ERR-NFR-017] 成本评估报告缺失/未获独立评审与真人确认：{detail}",
  "cfg2.invalidValue": "[ERR-CFG-020] 配置值非法：{detail}",

  // ---------------------------------------------------------------- evidence v2 / NFR gates / design revision (3A)
  "evid3.missing": "[ERR-EVID-030] 缺少满足条件的有效证据：{detail}",
  "evid3.purpose": "[ERR-EVID-031] 证据用途不匹配（借用 build/functional EV 不允许）：{detail}",
  "evid3.stale": "[ERR-EVID-032] 证据为基线/失败/旧指纹/dirty/最新尝试失败：{detail}",
  "evid3.aggregate": "[ERR-EVID-033] functional 聚合 build/unit 缺少结构化 phases 证明：{detail}",
  "evid3.redGreenPre": "[ERR-EVID-034] red-green 修复前证据缺失/无效：{detail}",
  "evid3.redGreenPost": "[ERR-EVID-035] red-green 修复后未命中同一复现 TC/测试被绕过：{detail}",
  "evid3.context": "[ERR-EVID-036] 执行上下文/runBy 来源缺失或不符：{detail}",
  "evid3.attempts": "[ERR-EVID-037] 重跑尝试未分类/丢弃失败证据：{detail}",
  "evid3.designBinding": "[ERR-EVID-040] 证据设计版本绑定缺失或旧设计版本未登记复用：{detail}",
  "evid3.reuse": "[ERR-EVID-041] 证据复用记录无效：{detail}",
  "evid3.implInput": "[ERR-EVID-052] 证据实现输入不是当前开发轮次：{detail}",
  "nfr3.missing": "[ERR-NFR-020] 缺少适用 NFR 结果行或证据 ID：{detail}",
  "nfr3.invalidEvidence": "[ERR-NFR-021] nfr 证据为基线/失败/旧指纹/非 nfr 用途：{detail}",
  "nfr3.idMismatch": "[ERR-NFR-022] nfr 证据 nfrId 与报告行/适用集不一致：{detail}",
  "nfr3.measurement": "[ERR-NFR-023] 缺少实测值摘要或独立复算失败：{detail}",
  "nfr3.freshness": "[ERR-NFR-024] environmentHash/planHash 过旧或原始样本校验失败：{detail}",
  "nfr3.contradiction": "[ERR-NFR-025] 自述 verdict/报告摘要与独立复算矛盾：{detail}",
  "nfr3.tableFormat": "[ERR-NFR-026] 报告 NFR 表头/行格式不符合当前模式：{detail}",
  "nfr3.conclusion": "[ERR-NFR-027] NFR 结论否定/缺失/非严格枚举：{detail}",
  "nfr3.manual": "[ERR-NFR-028] manual/review NFR 缺评审记录或真人精确接受：{detail}",
  "nfr3.blocker": "[ERR-NFR-029] release-blocker/required 缺有效证据且无允许的真人接受：{detail}",
  "nfr3.planFields": "[ERR-NFR-040] 测量方案必备字段缺失/占位：{detail}",
  "nfr3.planPerf": "[ERR-NFR-041] 性能/容量/资源类缺负载/环境/样本/聚合/预热口径：{detail}",
  "nfr3.planReliability": "[ERR-NFR-042] 可靠性类缺故障注入/恢复目标/数据完整性：{detail}",
  "nfr3.planSecurity": "[ERR-NFR-043] 安全/隐私/合规类缺负面反证或人工接受：{detail}",
  "nfr3.planExecution": "[ERR-NFR-044] NFR 执行映射无效：{detail}",
  "nfr3.measureJson": "[ERR-NFR-045] NFR 测量 JSON 非法：{detail}",
  "nfr3.threshold": "[ERR-NFR-046] 阈值与计划不一致或不支持：{detail}",
  "nfr3.computedFail": "[ERR-NFR-047] NFR 独立复算不达标：{detail}",
  "nfr3.samples": "[ERR-NFR-048] 样本数/聚合口径不合规或原始样本校验失败：{detail}",
  "nfr3.env": "[ERR-NFR-049] NFR 环境声明不完整/不可复现：{detail}",
  "nfr3.defectScope": "[ERR-NFR-050] 缺陷 affectedNfrIds 缺失/未由测试确认：{detail}",
  "nfr3.defectScopeInvalid": "[ERR-NFR-051] 缺陷 affectedNfrIds 未知/不适用/无依据缩窄：{detail}",
  "nfr3.defectEnv": "[ERR-NFR-052] 性能/资源缺陷缺同环境基线/修复后值：{detail}",
  "nfr3.defectBudget": "[ERR-NFR-053] 回归预算缺失/超预算：{detail}",
  "nfr3.bestOfN": "[ERR-NFR-054] 禁止 best-of-N/丢弃失败尝试：{detail}",
  "nfr3.independent": "[ERR-NFR-055] release-blocker NFR 缺测试独立复测且未标记仅证据汇总：{detail}",
  "nfr3.summary": "[ERR-NFR-056] 仅证据汇总缺范围/授权/残余风险或声称独立验证通过：{detail}",
  "nfr3.postRelease": "[ERR-NFR-057] 高风险 NFR 缺 GA 上线后监控/告警/观察期/回滚：{detail}",
  "test3.flaky": "[ERR-TEST-042] flaky/quarantine/无限重试未登记分类或未获接受：{detail}",
  "des3.staleDesign": "[ERR-DES-052] 设计交付件已变化未走提交/变更流程：{detail}",
  "impl3.binding": "[ERR-IMPL-040] 实现输入/设计版本绑定不一致：{detail}",
  "pol.denied": "[ERR-POL-001] 策略档位变更被拒：{detail}",
  "batch.invalid": "[ERR-BATCH-001] 变更批次状态非法：{detail}",
  "art.defectAutoTampered": "[ERR-ART-023] 自动生成的缺陷回归章节与声明摘要不一致（禁止手改）：{detail}",
};
