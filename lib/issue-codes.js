export const ISSUE_CODES = {
    "ERR-CLAR-001": {
        domain: "CLAR",
        severity: "error",
        summary: "澄清件缺少必需章节",
        messageKey: "clar.sectionMissing"
    },
    "ERR-CLAR-002": {
        domain: "CLAR",
        severity: "error",
        summary: "澄清件章节内容为空",
        messageKey: "clar.sectionEmpty"
    },
    "ERR-CLAR-005": {
        domain: "CLAR",
        severity: "error",
        summary: "澄清件缺少验收口径语义章节",
        messageKey: "clar.acceptanceMissing"
    },
    "ERR-CLAR-006": {
        domain: "CLAR",
        severity: "error",
        summary: "验收口径语义缺少表格",
        messageKey: "clar.acceptanceNoTable"
    },
    "ERR-CLAR-007": {
        domain: "CLAR",
        severity: "error",
        summary: "验收口径语义表格缺少列",
        messageKey: "clar.acceptanceMissingColumn"
    },
    "ERR-CLAR-008": {
        domain: "CLAR",
        severity: "error",
        summary: "验收口径语义行缺少 REQ",
        messageKey: "clar.acceptanceEmptyReq"
    },
    "ERR-CLAR-009": {
        domain: "CLAR",
        severity: "error",
        summary: "验收口径语义 REQ 编号非法",
        messageKey: "clar.acceptanceBadReq"
    },
    "ERR-CLAR-010": {
        domain: "CLAR",
        severity: "error",
        summary: "验收口径语义引用不存在的需求",
        messageKey: "clar.acceptanceUnknownReq"
    },
    "ERR-CLAR-011": {
        domain: "CLAR",
        severity: "error",
        summary: "验收口径语义需求重复行",
        messageKey: "clar.acceptanceDuplicateReq"
    },
    "ERR-CLAR-012": {
        domain: "CLAR",
        severity: "error",
        summary: "验收口径语义缺项/占位",
        messageKey: "clar.acceptanceValue"
    },
    "ERR-CLAR-013": {
        domain: "CLAR",
        severity: "error",
        summary: "验收口径语义缺少某需求的判定口径",
        messageKey: "clar.acceptanceMissingReq"
    },
    "ERR-CLAR-020": {
        domain: "CLAR",
        severity: "error",
        summary: "功能需求 ID 非法",
        messageKey: "clar.reqBadId"
    },
    "ERR-CLAR-021": {
        domain: "CLAR",
        severity: "error",
        summary: "功能需求缺少验收标准",
        messageKey: "clar.reqMissingAcceptance"
    },
    "ERR-CLAR-022": {
        domain: "CLAR",
        severity: "error",
        summary: "功能需求缺少功能描述",
        messageKey: "clar.reqMissingDescription"
    },
    "ERR-CLAR-023": {
        domain: "CLAR",
        severity: "error",
        summary: "没有功能需求",
        messageKey: "clar.reqNone"
    },
    "ERR-CLAR-024": {
        domain: "CLAR",
        severity: "error",
        summary: "范围外为空",
        messageKey: "clar.outOfScopeEmpty"
    },
    "ERR-CLAR-040": {
        domain: "CLAR",
        severity: "error",
        summary: "澄清阶段自行决定技术栈",
        messageKey: "clar.techStackDenied"
    },
    "ERR-CLAR-041": {
        domain: "CLAR",
        severity: "warning",
        summary: "未记录需求提出人确认的技术栈",
        messageKey: "clar.techStackMissing"
    },
    "ERR-CLAR-042": {
        domain: "CLAR",
        severity: "warning",
        summary: "技术栈缺少确认记录",
        messageKey: "clar.techStackUnconfirmed"
    },
    "ERR-FEAS-001": {
        domain: "FEAS",
        severity: "error",
        summary: "可行性评估缺少必需章节",
        messageKey: "clar.sectionMissing"
    },
    "ERR-FEAS-002": {
        domain: "FEAS",
        severity: "error",
        summary: "可行性评估章节内容为空",
        messageKey: "clar.sectionEmpty"
    },
    "ERR-FEAS-010": {
        domain: "FEAS",
        severity: "error",
        summary: "可行性结论非法",
        messageKey: "feas.badVerdict"
    },
    "ERR-FEAS-011": {
        domain: "FEAS",
        severity: "error",
        summary: "有条件可行缺少前置条件",
        messageKey: "feas.conditionalNoConditions"
    },
    "ERR-DSGN-001": {
        domain: "DSGN",
        severity: "error",
        summary: "一阶段设计缺少必需章节",
        messageKey: "clar.sectionMissing"
    },
    "ERR-DSGN-002": {
        domain: "DSGN",
        severity: "error",
        summary: "一阶段设计章节内容为空",
        messageKey: "clar.sectionEmpty"
    },
    "ERR-DSGN-003": {
        domain: "DSGN",
        severity: "error",
        summary: "二阶段设计缺少必需章节",
        messageKey: "clar.sectionMissing"
    },
    "ERR-DSGN-004": {
        domain: "DSGN",
        severity: "error",
        summary: "二阶段设计章节内容为空",
        messageKey: "clar.sectionEmpty"
    },
    "ERR-DSGN-005": {
        domain: "DSGN",
        severity: "error",
        summary: "简易设计缺少必需章节",
        messageKey: "clar.sectionMissing"
    },
    "ERR-DSGN-006": {
        domain: "DSGN",
        severity: "error",
        summary: "简易设计章节内容为空",
        messageKey: "clar.sectionEmpty"
    },
    "ERR-DSGN-010": {
        domain: "DSGN",
        severity: "error",
        summary: "设计表格章节缺少 Markdown 表格",
        messageKey: "tbl.noTable"
    },
    "ERR-DSGN-011": {
        domain: "DSGN",
        severity: "error",
        summary: "设计表格缺少列",
        messageKey: "tbl.missingColumn"
    },
    "ERR-DSGN-012": {
        domain: "DSGN",
        severity: "error",
        summary: "设计表格没有数据行",
        messageKey: "tbl.noRows"
    },
    "ERR-DSGN-020": {
        domain: "DSGN",
        severity: "error",
        summary: "设计件缺少构建与工具链章节",
        messageKey: "dsgn.buildToolchainMissing"
    },
    "ERR-DSGN-021": {
        domain: "DSGN",
        severity: "error",
        summary: "构建与工具链章节为空或占位",
        messageKey: "dsgn.buildToolchainEmpty"
    },
    "ERR-DSGN-022": {
        domain: "DSGN",
        severity: "error",
        summary: "构建与工具链章节缺少关键要素",
        messageKey: "dsgn.buildToolchainElement"
    },
    "ERR-UI-001": {
        domain: "UI",
        severity: "error",
        summary: "界面类需求缺示意图/元素清单",
        messageKey: "ui.missingDiagram"
    },
    "ERR-UI-002": {
        domain: "UI",
        severity: "error",
        summary: "缺少界面元素清单表",
        messageKey: "ui.missingElementTable"
    },
    "ERR-UI-003": {
        domain: "UI",
        severity: "error",
        summary: "界面元素清单表缺少列",
        messageKey: "ui.elementTableColumn"
    },
    "ERR-UI-004": {
        domain: "UI",
        severity: "error",
        summary: "界面元素 ID 非法",
        messageKey: "ui.elementBadId"
    },
    "ERR-UI-005": {
        domain: "UI",
        severity: "error",
        summary: "界面元素 ID 重复",
        messageKey: "ui.elementDuplicateId"
    },
    "ERR-UI-006": {
        domain: "UI",
        severity: "error",
        summary: "界面元素缺少字段",
        messageKey: "ui.elementMissingField"
    },
    "ERR-UI-007": {
        domain: "UI",
        severity: "error",
        summary: "界面元素目标视口不明确",
        messageKey: "ui.elementBadViewport"
    },
    "ERR-UI-008": {
        domain: "UI",
        severity: "error",
        summary: "界面元素清单没有元素行",
        messageKey: "ui.elementNone"
    },
    "ERR-UI-010": {
        domain: "UI",
        severity: "warning",
        summary: "未显式声明界面类需求（澄清件）",
        messageKey: "ui.noDeclarationClarification"
    },
    "ERR-UI-011": {
        domain: "UI",
        severity: "warning",
        summary: "未显式声明界面类需求（简易设计）",
        messageKey: "ui.noDeclarationSimple"
    },
    "ERR-UI-020": {
        domain: "UI",
        severity: "error",
        summary: "缺少线框/布局图与状态矩阵章节",
        messageKey: "ui.layoutMissingSection"
    },
    "ERR-UI-021": {
        domain: "UI",
        severity: "error",
        summary: "缺少详细线框图/布局图",
        messageKey: "ui.layoutMissingDiagram"
    },
    "ERR-UI-022": {
        domain: "UI",
        severity: "error",
        summary: "线框/布局图缺少要素",
        messageKey: "ui.layoutMissingKeyword"
    },
    "ERR-UI-023": {
        domain: "UI",
        severity: "error",
        summary: "缺少状态矩阵表",
        messageKey: "ui.stateMissingTable"
    },
    "ERR-UI-024": {
        domain: "UI",
        severity: "error",
        summary: "状态矩阵表缺少列",
        messageKey: "ui.stateTableColumn"
    },
    "ERR-UI-025": {
        domain: "UI",
        severity: "error",
        summary: "状态矩阵行缺少状态",
        messageKey: "ui.stateMissingState"
    },
    "ERR-UI-026": {
        domain: "UI",
        severity: "error",
        summary: "状态矩阵缺少可判定值",
        messageKey: "ui.stateMissingValue"
    },
    "ERR-UI-027": {
        domain: "UI",
        severity: "error",
        summary: "状态矩阵没有数据行",
        messageKey: "ui.stateNoRows"
    },
    "ERR-UI-030": {
        domain: "UI",
        severity: "error",
        summary: "缺少界面元素映射表",
        messageKey: "ui.mappingMissingTable"
    },
    "ERR-UI-031": {
        domain: "UI",
        severity: "error",
        summary: "界面元素映射表缺少列",
        messageKey: "ui.mappingTableColumn"
    },
    "ERR-UI-032": {
        domain: "UI",
        severity: "error",
        summary: "映射表元素 ID 非法",
        messageKey: "ui.mappingBadId"
    },
    "ERR-UI-033": {
        domain: "UI",
        severity: "error",
        summary: "映射表元素 ID 重复",
        messageKey: "ui.mappingDuplicateId"
    },
    "ERR-UI-034": {
        domain: "UI",
        severity: "error",
        summary: "映射表缺少实现文件路径",
        messageKey: "ui.mappingMissingFile"
    },
    "ERR-UI-035": {
        domain: "UI",
        severity: "error",
        summary: "映射表缺少 DOM/CSS",
        messageKey: "ui.mappingMissingDom"
    },
    "ERR-UI-036": {
        domain: "UI",
        severity: "error",
        summary: "映射表缺少接口/帧字段",
        messageKey: "ui.mappingMissingField"
    },
    "ERR-UI-037": {
        domain: "UI",
        severity: "error",
        summary: "映射表没有元素行",
        messageKey: "ui.mappingNoRows"
    },
    "ERR-UI-040": {
        domain: "UI",
        severity: "error",
        summary: "缺少交付文件清单",
        messageKey: "ui.filesMissingTable"
    },
    "ERR-UI-041": {
        domain: "UI",
        severity: "error",
        summary: "交付文件清单缺少列",
        messageKey: "ui.filesTableColumn"
    },
    "ERR-UI-042": {
        domain: "UI",
        severity: "error",
        summary: "交付文件清单行缺少路径",
        messageKey: "ui.filesMissingPath"
    },
    "ERR-UI-043": {
        domain: "UI",
        severity: "error",
        summary: "交付文件清单缺少职责",
        messageKey: "ui.filesMissingResponsibility"
    },
    "ERR-UI-044": {
        domain: "UI",
        severity: "error",
        summary: "交付文件清单缺少对应元素",
        messageKey: "ui.filesMissingElements"
    },
    "ERR-UI-045": {
        domain: "UI",
        severity: "error",
        summary: "交付文件清单没有文件行",
        messageKey: "ui.filesNoRows"
    },
    "ERR-UI-050": {
        domain: "UI",
        severity: "error",
        summary: "映射表未覆盖元素清单",
        messageKey: "ui.mappingMissingElements"
    },
    "ERR-UI-051": {
        domain: "UI",
        severity: "error",
        summary: "交付文件清单未覆盖元素清单",
        messageKey: "ui.fileListMissingElements"
    },
    "ERR-UI-052": {
        domain: "UI",
        severity: "error",
        summary: "映射文件未列入交付文件清单",
        messageKey: "ui.mappingFileUnlisted"
    },
    "ERR-TEST-001": {
        domain: "TEST",
        severity: "error",
        summary: "测试计划缺少必需章节",
        messageKey: "clar.sectionMissing"
    },
    "ERR-TEST-002": {
        domain: "TEST",
        severity: "error",
        summary: "测试计划章节内容为空",
        messageKey: "clar.sectionEmpty"
    },
    "ERR-TEST-003": {
        domain: "TEST",
        severity: "error",
        summary: "测试计划缺设计条目覆盖",
        messageKey: "test.coverageMissingEntries"
    },
    "ERR-TEST-004": {
        domain: "TEST",
        severity: "error",
        summary: "设计条目覆盖计数不一致",
        messageKey: "test.coverageCountMismatch"
    },
    "ERR-TEST-005": {
        domain: "TEST",
        severity: "error",
        summary: "设计条目覆盖矩阵缺少表格",
        messageKey: "test.coverageNoTable"
    },
    "ERR-TEST-006": {
        domain: "TEST",
        severity: "error",
        summary: "设计条目覆盖矩阵缺少列",
        messageKey: "test.coverageColumn"
    },
    "ERR-TEST-007": {
        domain: "TEST",
        severity: "error",
        summary: "设计条目覆盖行缺少条目 ID",
        messageKey: "test.coverageRowNoId"
    },
    "ERR-TEST-008": {
        domain: "TEST",
        severity: "error",
        summary: "未覆盖/未自动化项未获真人接受",
        messageKey: "test.uncoveredNotAccepted"
    },
    "ERR-TEST-009": {
        domain: "TEST",
        severity: "error",
        summary: "存在性/负向测试缺条目",
        messageKey: "test.existenceMissing"
    },
    "ERR-TEST-010": {
        domain: "TEST",
        severity: "error",
        summary: "契约接线矩阵缺契约项",
        messageKey: "test.contractMissing"
    },
    "ERR-TEST-011": {
        domain: "TEST",
        severity: "error",
        summary: "覆盖行缺少条目类型/来源",
        messageKey: "test.coverageRowNoType"
    },
    "ERR-TEST-012": {
        domain: "TEST",
        severity: "error",
        summary: "覆盖行缺少对应 TC",
        messageKey: "test.coverageRowNoTc"
    },
    "ERR-TEST-013": {
        domain: "TEST",
        severity: "error",
        summary: "覆盖行引用不存在的 TC",
        messageKey: "test.coverageRowUnknownTc"
    },
    "ERR-TEST-014": {
        domain: "TEST",
        severity: "error",
        summary: "覆盖行缺少证据/断言",
        messageKey: "test.coverageRowNoAssertion"
    },
    "ERR-TEST-015": {
        domain: "TEST",
        severity: "error",
        summary: "覆盖行编号格式非法",
        messageKey: "test.coverageRowBadId"
    },
    "ERR-TEST-016": {
        domain: "TEST",
        severity: "error",
        summary: "覆盖行引用不存在的设计条目",
        messageKey: "test.coverageRowOrphan"
    },
    "ERR-TEST-017": {
        domain: "TEST",
        severity: "error",
        summary: "存在性/负向测试缺少表格",
        messageKey: "test.existenceNoTable"
    },
    "ERR-TEST-018": {
        domain: "TEST",
        severity: "error",
        summary: "存在性/负向测试缺少列",
        messageKey: "test.existenceColumn"
    },
    "ERR-TEST-019": {
        domain: "TEST",
        severity: "error",
        summary: "存在性/负向测试行缺少条目 ID",
        messageKey: "test.existenceRowNoId"
    },
    "ERR-TEST-020": {
        domain: "TEST",
        severity: "error",
        summary: "测试计划表格缺少 Markdown 表格",
        messageKey: "tbl.noTable"
    },
    "ERR-TEST-021": {
        domain: "TEST",
        severity: "error",
        summary: "测试计划表格缺少列",
        messageKey: "tbl.missingColumn"
    },
    "ERR-TEST-022": {
        domain: "TEST",
        severity: "error",
        summary: "测试计划表格没有数据行",
        messageKey: "tbl.noRows"
    },
    "ERR-TEST-023": {
        domain: "TEST",
        severity: "error",
        summary: "测试点未被任何用例覆盖",
        messageKey: "test.tpUncovered"
    },
    "ERR-TEST-024": {
        domain: "TEST",
        severity: "error",
        summary: "需求未被任何用例覆盖",
        messageKey: "test.reqUncovered"
    },
    "ERR-TEST-025": {
        domain: "TEST",
        severity: "error",
        summary: "功能点未被任何用例覆盖",
        messageKey: "test.fpUncovered"
    },
    "ERR-TEST-026": {
        domain: "TEST",
        severity: "error",
        summary: "测试用例 ID 非法",
        messageKey: "test.tcBadId"
    },
    "ERR-TEST-027": {
        domain: "TEST",
        severity: "error",
        summary: "测试用例 ID 重复",
        messageKey: "test.tcDuplicateId"
    },
    "ERR-TEST-028": {
        domain: "TEST",
        severity: "error",
        summary: "测试用例缺少预期结果",
        messageKey: "test.tcMissingExpected"
    },
    "ERR-TEST-029": {
        domain: "TEST",
        severity: "error",
        summary: "测试用例未关联 TP/REQ/FP",
        messageKey: "test.tcNoLink"
    },
    "ERR-TEST-030": {
        domain: "TEST",
        severity: "error",
        summary: "测试报告缺少必需章节",
        messageKey: "clar.sectionMissing"
    },
    "ERR-TEST-031": {
        domain: "TEST",
        severity: "error",
        summary: "测试报告章节内容为空",
        messageKey: "clar.sectionEmpty"
    },
    "ERR-TEST-032": {
        domain: "TEST",
        severity: "error",
        summary: "用例结果为未通过",
        messageKey: "test.caseFailed"
    },
    "ERR-TEST-033": {
        domain: "TEST",
        severity: "error",
        summary: "测试报告缺少用例结果",
        messageKey: "test.reportMissingCase"
    },
    "ERR-TEST-034": {
        domain: "TEST",
        severity: "error",
        summary: "计划 vs 实际执行缺少用例记录",
        messageKey: "test.planActualMissingCase"
    },
    "ERR-TEST-035": {
        domain: "TEST",
        severity: "error",
        summary: "用例结果与计划 vs 实际不一致",
        messageKey: "test.resultMismatch"
    },
    "ERR-TEST-036": {
        domain: "TEST",
        severity: "error",
        summary: "计划 vs 实际执行缺少表格",
        messageKey: "test.planActualNoTable"
    },
    "ERR-TEST-040": {
        domain: "TEST",
        severity: "error",
        summary: "最终结论不是 PASS/通过",
        messageKey: "test.conclusionNotPass"
    },
    "ERR-TEST-041": {
        domain: "TEST",
        severity: "error",
        summary: "测试报告缺少代码指纹",
        messageKey: "test.reportNoFingerprint"
    },
    "ERR-TEST-042": {
        domain: "TEST",
        severity: "error",
        summary: "测试计划进程清收缺要素",
        messageKey: "test.planCleanupMissing"
    },
    "ERR-TEST-043": {
        domain: "TEST",
        severity: "error",
        summary: "测试计划进程清收缺结论",
        messageKey: "test.planCleanupConclusion"
    },
    "ERR-TEST-044": {
        domain: "TEST",
        severity: "error",
        summary: "NFR 验证结果缺少指标",
        messageKey: "test.nfrReportMissing"
    },
    "ERR-TEST-045": {
        domain: "TEST",
        severity: "error",
        summary: "NFR 验证结果没有通过结论",
        messageKey: "test.nfrReportNoPass"
    },
    "ERR-TEST-046": {
        domain: "TEST",
        severity: "error",
        summary: "测试计划缺少 NFR 验证方案",
        messageKey: "test.nfrPlanMissing"
    },
    "ERR-TEST-047": {
        domain: "TEST",
        severity: "error",
        summary: "测试计划缺少与开发视角差异",
        messageKey: "test.planNoDifference"
    },
    "ERR-TEST-048": {
        domain: "TEST",
        severity: "error",
        summary: "生命周期需求缺少终态守卫 TC",
        messageKey: "test.lifecycleGuardMissing"
    },
    "ERR-TEST-049": {
        domain: "TEST",
        severity: "error",
        summary: "生命周期需求不得写不适用",
        messageKey: "test.lifecycleNotApplicable"
    },
    "ERR-TEST-050": {
        domain: "TEST",
        severity: "error",
        summary: "测试报告进程清收缺结论",
        messageKey: "test.reportCleanupMissing"
    },
    "ERR-TEST-051": {
        domain: "TEST",
        severity: "error",
        summary: "风险行未关联接受升级",
        messageKey: "test.riskNoEscalation"
    },
    "ERR-TEST-052": {
        domain: "TEST",
        severity: "error",
        summary: "风险行升级未明确接受该项",
        messageKey: "test.riskNotAccepted"
    },
    "ERR-TEST-053": {
        domain: "TEST",
        severity: "error",
        summary: "升级不存在",
        messageKey: "test.escalationMissing"
    },
    "ERR-TEST-054": {
        domain: "TEST",
        severity: "error",
        summary: "升级尚未解决",
        messageKey: "test.escalationUnresolved"
    },
    "ERR-TEST-055": {
        domain: "TEST",
        severity: "error",
        summary: "升级未明确接受该项",
        messageKey: "test.escalationNotAccepted"
    },
    "ERR-TEST-056": {
        domain: "TEST",
        severity: "error",
        summary: "风险行引用的升级不存在",
        messageKey: "test.riskEscalationMissing"
    },
    "ERR-TEST-057": {
        domain: "TEST",
        severity: "error",
        summary: "风险行引用的升级尚未解决",
        messageKey: "test.riskEscalationUnresolved"
    },
    "ERR-DEV-001": {
        domain: "DEV",
        severity: "error",
        summary: "开发报告缺少必需章节",
        messageKey: "clar.sectionMissing"
    },
    "ERR-DEV-002": {
        domain: "DEV",
        severity: "error",
        summary: "开发报告章节内容为空",
        messageKey: "clar.sectionEmpty"
    },
    "ERR-DEV-003": {
        domain: "DEV",
        severity: "error",
        summary: "AGENTS.md 缺少必需章节",
        messageKey: "clar.sectionMissing"
    },
    "ERR-DEV-004": {
        domain: "DEV",
        severity: "error",
        summary: "AGENTS.md 章节内容为空",
        messageKey: "clar.sectionEmpty"
    },
    "ERR-DEV-005": {
        domain: "DEV",
        severity: "error",
        summary: "开发报告缺少证据 ID",
        messageKey: "dev.noEvidenceId"
    },
    "ERR-DEV-006": {
        domain: "DEV",
        severity: "error",
        summary: "开发报告缺少构建与工具链章节",
        messageKey: "dev.buildToolchainMissing"
    },
    "ERR-DEV-020": {
        domain: "DEV",
        severity: "error",
        summary: "设计声明的交付文件路径非法",
        messageKey: "dev.reconcileBadPath"
    },
    "ERR-DEV-021": {
        domain: "DEV",
        severity: "error",
        summary: "设计声明的交付文件缺失",
        messageKey: "dev.reconcileMissing"
    },
    "ERR-DEV-022": {
        domain: "DEV",
        severity: "error",
        summary: "设计声明的交付文件为空",
        messageKey: "dev.reconcileEmpty"
    },
    "ERR-DEV-023": {
        domain: "DEV",
        severity: "warning",
        summary: "交付文件缺失已获真人接受",
        messageKey: "dev.reconcileAccepted"
    },
    "ERR-EVID-001": {
        domain: "EVID",
        severity: "error",
        summary: "验证命令未配置/不可解析",
        messageKey: "evid.command"
    },
    "ERR-CFG-001": {
        domain: "CFG",
        severity: "error",
        summary: "验证命令槽位未知",
        messageKey: "cfg.unknownSlot"
    },
    "ERR-CFG-002": {
        domain: "CFG",
        severity: "error",
        summary: "验证命令为空",
        messageKey: "cfg.empty"
    },
    "ERR-CFG-003": {
        domain: "CFG",
        severity: "error",
        summary: "验证命令包含换行/控制字符",
        messageKey: "cfg.controlChars"
    },
    "ERR-CFG-004": {
        domain: "CFG",
        severity: "error",
        summary: "验证命令以 shell 操作符开头",
        messageKey: "cfg.shellOperator"
    },
    "ERR-CFG-005": {
        domain: "CFG",
        severity: "error",
        summary: "验证命令引号不配对",
        messageKey: "cfg.unbalancedQuotes"
    },
    "ERR-CFG-006": {
        domain: "CFG",
        severity: "error",
        summary: "验证命令缺少可执行命令名",
        messageKey: "cfg.noExecutableName"
    },
    "ERR-CFG-007": {
        domain: "CFG",
        severity: "error",
        summary: "验证命令包含未解析的 shell 展开",
        messageKey: "cfg.shellExpansion"
    },
    "ERR-CFG-008": {
        domain: "CFG",
        severity: "error",
        summary: "验证命令可执行工具不可解析",
        messageKey: "cfg.executableMissing"
    },
    "ERR-CFG-009": {
        domain: "CFG",
        severity: "error",
        summary: "没有配置任何验证命令",
        messageKey: "cfg.noCommands"
    },
    "ERR-CFG-010": {
        domain: "CFG",
        severity: "error",
        summary: "缺少必需验证命令槽位",
        messageKey: "cfg.missingRequired"
    },
    "ERR-GIT-001": {
        domain: "GIT",
        severity: "error",
        summary: "git 交付产物卫生命中断",
        messageKey: "git.deliverables"
    },
    "ERR-GIT-002": {
        domain: "GIT",
        severity: "error",
        summary: "代码评审范围蔓延",
        messageKey: "git.scopeCreep"
    },
    "ERR-GIT-003": {
        domain: "GIT",
        severity: "warning",
        summary: "代码评审范围蔓延已获真人接受",
        messageKey: "git.scopeCreepAccepted"
    },
    "ERR-GIT-004": {
        domain: "GIT",
        severity: "error",
        summary: "无法解析评审范围",
        messageKey: "git.scopeUnresolved"
    },
    "ERR-GIT-010": {
        domain: "GIT",
        severity: "error",
        summary: "当前分支不是需求分支",
        messageKey: "git.branchMismatch"
    },
    "ERR-GIT-011": {
        domain: "GIT",
        severity: "error",
        summary: "交付出口工作区不干净或 HEAD 与证据不一致",
        messageKey: "git.deliverDirtyOrHead"
    },
    "ERR-ESC-001": {
        domain: "ESC",
        severity: "error",
        summary: "升级引用不存在或未 resolved",
        messageKey: "esc.refInvalid"
    },
    "ERR-ESC-002": {
        domain: "ESC",
        severity: "error",
        summary: "缺少结构化接受项键",
        messageKey: "esc.missingKey"
    },
    "ERR-ESC-003": {
        domain: "ESC",
        severity: "error",
        summary: "acceptedItems 含无效/空项",
        messageKey: "esc.invalidItem"
    },
    "ERR-ESC-004": {
        domain: "ESC",
        severity: "error",
        summary: "引用键未被该升级接受",
        messageKey: "esc.notAccepted"
    },
    "ERR-SMOKE-001": {
        domain: "SMOKE",
        severity: "error",
        summary: "smoke 日志协议不合格",
        messageKey: "smoke.protocol"
    },
    "ERR-SMOKE-002": {
        domain: "SMOKE",
        severity: "error",
        summary: "无浏览器渲染风险未获真人接受",
        messageKey: "smoke.browserNotAccepted"
    },
    "ERR-SMOKE-010": {
        domain: "SMOKE",
        severity: "error",
        summary: "缺少页面 GET 断言",
        messageKey: "smoke.missingHttp"
    },
    "ERR-SMOKE-011": {
        domain: "SMOKE",
        severity: "error",
        summary: "页面断言语义状态不是 200",
        messageKey: "smoke.httpStatus"
    },
    "ERR-SMOKE-012": {
        domain: "SMOKE",
        severity: "error",
        summary: "页面断言缺少 MIME",
        messageKey: "smoke.httpMime"
    },
    "ERR-SMOKE-013": {
        domain: "SMOKE",
        severity: "error",
        summary: "缺少静态资源汇总标记",
        messageKey: "smoke.missingSummary"
    },
    "ERR-SMOKE-014": {
        domain: "SMOKE",
        severity: "error",
        summary: "缺少静态资源明细标记",
        messageKey: "smoke.missingAssetDetail"
    },
    "ERR-SMOKE-015": {
        domain: "SMOKE",
        severity: "error",
        summary: "资源断言状态不是 200",
        messageKey: "smoke.assetStatus"
    },
    "ERR-SMOKE-016": {
        domain: "SMOKE",
        severity: "error",
        summary: "资源断言缺少 MIME",
        messageKey: "smoke.assetMime"
    },
    "ERR-SMOKE-017": {
        domain: "SMOKE",
        severity: "error",
        summary: "资源断言缺少非空字节数",
        messageKey: "smoke.assetBytes"
    },
    "ERR-SMOKE-018": {
        domain: "SMOKE",
        severity: "error",
        summary: "资源汇总缺少 count",
        messageKey: "smoke.summaryMissingCount"
    },
    "ERR-SMOKE-019": {
        domain: "SMOKE",
        severity: "error",
        summary: "资源汇总计数不一致",
        messageKey: "smoke.summaryCountMismatch"
    },
    "ERR-SMOKE-020": {
        domain: "SMOKE",
        severity: "error",
        summary: "浏览器证据视口不是 1280x800",
        messageKey: "smoke.browserViewport"
    },
    "ERR-SMOKE-021": {
        domain: "SMOKE",
        severity: "error",
        summary: "浏览器证据缺少关键交互",
        messageKey: "smoke.browserInteraction"
    },
    "ERR-SMOKE-030": {
        domain: "SMOKE",
        severity: "error",
        summary: "缺少 smoke 证据",
        messageKey: "smoke.evidenceMissing"
    },
    "ERR-SMOKE-031": {
        domain: "SMOKE",
        severity: "error",
        summary: "smoke 证据退出码非 0",
        messageKey: "smoke.evidenceFailed"
    },
    "ERR-SMOKE-032": {
        domain: "SMOKE",
        severity: "error",
        summary: "smoke 证据不是当前代码指纹",
        messageKey: "smoke.evidenceStale"
    },
    "ERR-SMOKE-033": {
        domain: "SMOKE",
        severity: "error",
        summary: "无法计算代码指纹",
        messageKey: "smoke.fingerprintError"
    },
    "ERR-SMOKE-034": {
        domain: "SMOKE",
        severity: "error",
        summary: "smoke 证据日志不可读",
        messageKey: "smoke.logUnreadable"
    },
    "ERR-SMOKE-035": {
        domain: "SMOKE",
        severity: "error",
        summary: "smoke 证据日志不合格",
        messageKey: "smoke.logInvalid"
    },
    "ERR-STORE-001": {
        domain: "STORE",
        severity: "error",
        summary: "状态锁等待超时",
        messageKey: "store.lockTimeout"
    },
    "ERR-STORE-002": {
        domain: "STORE",
        severity: "error",
        summary: "状态 schema 版本不兼容或迁移失败",
        messageKey: "store.schema"
    },
    "ERR-STORE-003": {
        domain: "STORE",
        severity: "error",
        summary: "状态 revision 不一致",
        messageKey: "store.revision"
    },
    "ERR-STORE-004": {
        domain: "STORE",
        severity: "error",
        summary: "events 归档不一致",
        messageKey: "store.archive"
    },
    "ERR-STORE-005": {
        domain: "STORE",
        severity: "error",
        summary: "同异步调用链重复获取状态锁",
        messageKey: "store.reentry"
    },
    "ERR-STORE-010": {
        domain: "STORE",
        severity: "error",
        summary: "需求状态文件损坏",
        messageKey: "store.corrupted"
    },
    "ERR-STORE-011": {
        domain: "STORE",
        severity: "error",
        summary: "需求目录已存在，拒绝覆盖",
        messageKey: "store.dirExists"
    },
    "ERR-SEC-001": {
        domain: "SEC",
        severity: "error",
        summary: "路径越界或非法",
        messageKey: "sec.path"
    },
    "ERR-EVID-005": {
        domain: "EVID",
        severity: "error",
        summary: "验证期间代码/状态变化，证据已丢弃",
        messageKey: "evid.changedDuringRun"
    },
    "ERR-ART-001": {
        domain: "ART",
        severity: "error",
        summary: "req-artifact 结构块不是合法 JSON 或非对象",
        messageKey: "art.badJson"
    },
    "ERR-ART-002": {
        domain: "ART",
        severity: "error",
        summary: "交付件含多个 req-artifact 结构块",
        messageKey: "art.duplicateBlock"
    },
    "ERR-ART-003": {
        domain: "ART",
        severity: "error",
        summary: "结构块 kind 与交付件类型不符",
        messageKey: "art.kindMismatch"
    },
    "ERR-ART-004": {
        domain: "ART",
        severity: "error",
        summary: "结构块 schemaVersion 不受支持",
        messageKey: "art.versionMismatch"
    },
    "ERR-ART-005": {
        domain: "ART",
        severity: "error",
        summary: "结构块 payload 缺少必填字段或形状非法",
        messageKey: "art.payloadShape"
    },
    "ERR-ART-006": {
        domain: "ART",
        severity: "error",
        summary: "结构块与 Markdown 语义不一致",
        messageKey: "art.semanticMismatch"
    },
    "ERR-ART-007": {
        domain: "ART",
        severity: "error",
        summary: "data 与 content 语义不一致或两者都缺失",
        messageKey: "art.dataContentMismatch"
    },
    "ERR-ART-008": {
        domain: "ART",
        severity: "error",
        summary: "structured 模式下交付件缺少 req-artifact 结构块",
        messageKey: "art.blockRequired"
    },
    "ERR-ART-009": {
        domain: "ART",
        severity: "error",
        summary: "生成区被手改（生成标记语义哈希不一致）",
        messageKey: "art.generatedTampered"
    },
    "ERR-ART-010": {
        domain: "ART",
        severity: "warning",
        summary: "遗留交付件未带 req-artifact 结构块",
        messageKey: "art.legacyWarning"
    },
    "ERR-ART-020": {
        domain: "ART",
        severity: "error",
        summary: "交付件文件与状态注册不一致",
        messageKey: "art.consistency"
    },
    "ERR-ART-021": {
        domain: "ART",
        severity: "error",
        summary: "交付件提交阶段已变化",
        messageKey: "art.stageChanged"
    },
    "ERR-REV-050": {
        domain: "REV",
        severity: "error",
        summary: "核心检查项不允许 NA",
        messageKey: "rev.naNotAllowedCore"
    },
    "ERR-REV-051": {
        domain: "REV",
        severity: "error",
        summary: "NA 缺少理由或结构化事实依据",
        messageKey: "rev.naReasonMissing"
    },
    "ERR-REV-052": {
        domain: "REV",
        severity: "error",
        summary: "批准时存在 required 项未 pass",
        messageKey: "rev.requiredNotPass"
    },
    "ERR-REV-053": {
        domain: "REV",
        severity: "error",
        summary: "评审证据不可核查",
        messageKey: "rev.evidenceUnverifiable"
    },
    "ERR-REV-054": {
        domain: "REV",
        severity: "error",
        summary: "高风险零发现缺少反证说明",
        messageKey: "rev.counterEvidenceMissing"
    },
    "ERR-REV-055": {
        domain: "REV",
        severity: "error",
        summary: "结构化适用性事实缺失或与当前交付件不一致",
        messageKey: "rev.factsMissing"
    },
    "ERR-REV-056": {
        domain: "REV",
        severity: "error",
        summary: "按结构化事实该项必需，不允许 NA",
        messageKey: "rev.naForbiddenByFacts"
    },
    "ERR-REV-057": {
        domain: "REV",
        severity: "error",
        summary: "提交自报的适用性事实与重算结果不一致",
        messageKey: "rev.factsMismatch"
    },
    "ERR-REV-061": {
        domain: "REV",
        severity: "error",
        summary: "评审提交期间阶段/材料变化",
        messageKey: "rev.stageChanged"
    },
    "ERR-NFR-030": {
        domain: "NFR",
        severity: "error",
        summary: "NFR-ID 缺失/非法/重复",
        messageKey: "nfr.badId"
    },
    "ERR-NFR-031": {
        domain: "NFR",
        severity: "error",
        summary: "NFR 指标表缺少 NFR-ID 列",
        messageKey: "nfr.missingIdColumn"
    },
    "ERR-NFR-032": {
        domain: "NFR",
        severity: "error",
        summary: "同类别重复 NFR 指标名",
        messageKey: "nfr.duplicateIndicator"
    },
    "ERR-NFR-033": {
        domain: "NFR",
        severity: "error",
        summary: "NFR-ID 复用/类别变更/已退役 ID 重现",
        messageKey: "nfr.idReuse"
    },
    "ERR-NFR-034": {
        domain: "NFR",
        severity: "error",
        summary: "NFR 缺少设计响应/实现细化，或删除指标未走 CR",
        messageKey: "nfr.missingResponse"
    },
    "ERR-NFR-035": {
        domain: "NFR",
        severity: "error",
        summary: "引用了不存在的 NFR-ID",
        messageKey: "nfr.unknownId"
    },
    "ERR-CHG-001": {
        domain: "CHG",
        severity: "error",
        summary: "变更分类规则摘要变化，旧证据需复核",
        messageKey: "chg.rulesDigest"
    },
    "ERR-CHG-003": {
        domain: "CHG",
        severity: "error",
        summary: "拒绝以需求级接受项把行为类路径降级为文档类",
        messageKey: "chg.downgradeRejected"
    },
    "ERR-CHG-004": {
        domain: "CHG",
        severity: "error",
        summary: "slots 模式证据缺少槽位指纹",
        messageKey: "chg.missingFingerprints"
    },
    "ERR-PROTO-001": {
        domain: "PROTO",
        severity: "error",
        summary: "协议定义缺失/非法（注册表或生成物）",
        messageKey: "proto.missing"
    },
    "ERR-PROTO-002": {
        domain: "PROTO",
        severity: "error",
        summary: "协议示例与校验器行为不一致（drift）",
        messageKey: "proto.drift"
    },
    "ERR-PROTO-003": {
        domain: "PROTO",
        severity: "error",
        summary: "协议/协议版本不支持或已废弃",
        messageKey: "proto.unsupported"
    },
    "ERR-PROTO-004": {
        domain: "PROTO",
        severity: "error",
        summary: "预检请求非法（未知协议/未知交付件/输入缺失）",
        messageKey: "proto.badRequest"
    },
    "ERR-PROTO-005": {
        domain: "PROTO",
        severity: "error",
        summary: "预检结果与提交/门禁结果不一致（内部不变量）",
        messageKey: "proto.inconsistent"
    },
    "ERR-PROTO-010": {
        domain: "PROTO",
        severity: "error",
        summary: "必需章节多重匹配/歧义",
        messageKey: "proto.sectionAmbiguous"
    },
    "ERR-PROTO-011": {
        domain: "PROTO",
        severity: "error",
        summary: "标题层级/编号无法识别或疑似不匹配",
        messageKey: "proto.sectionUnrecognized"
    },
    "ERR-PROTO-020": {
        domain: "PROTO",
        severity: "error",
        summary: "文件清单简写基目录歧义",
        messageKey: "proto.filelistAmbiguous"
    },
    "ERR-PROTO-021": {
        domain: "PROTO",
        severity: "error",
        summary: "文件清单目录/通配项无匹配",
        messageKey: "proto.filelistNoMatch"
    },
    "ERR-PROTO-030": {
        domain: "PROTO",
        severity: "error",
        summary: "验证命令文法不可解析",
        messageKey: "proto.commandGrammar"
    },
    "ERR-DES-001": {
        domain: "DES",
        severity: "error",
        summary: "MOD 字段缺失/占位或对应 FP 无效",
        messageKey: "des.modFields"
    },
    "ERR-DES-002": {
        domain: "DES",
        severity: "error",
        summary: "IF 字段缺失/占位（签名/入参/出参/可见性/调用方式/消费端等）",
        messageKey: "des.ifFields"
    },
    "ERR-DES-003": {
        domain: "DES",
        severity: "error",
        summary: "WB 字段缺失/占位/无反证条件",
        messageKey: "des.wbFields"
    },
    "ERR-DES-004": {
        domain: "DES",
        severity: "error",
        summary: "DTC 字段缺失/占位/无反证条件",
        messageKey: "des.dtcFields"
    },
    "ERR-DES-005": {
        domain: "DES",
        severity: "error",
        summary: "通用非空字段占位/空泛/模板残留",
        messageKey: "des.placeholder"
    },
    "ERR-DES-006": {
        domain: "DES",
        severity: "error",
        summary: "设计交付文件路径非法/越界/占位",
        messageKey: "des.badPath"
    },
    "ERR-DES-007": {
        domain: "DES",
        severity: "error",
        summary: "设计交付文件路径类型冲突",
        messageKey: "des.pathType"
    },
    "ERR-DES-010": {
        domain: "DES",
        severity: "error",
        summary: "开放问题表结构非法（缺列/缺 ID/缺状态）",
        messageKey: "des.openQuestionShape"
    },
    "ERR-DES-011": {
        domain: "DES",
        severity: "error",
        summary: "开放问题未解决或关联 Q/ESC 未决",
        messageKey: "des.openQuestionUnresolved"
    },
    "ERR-DES-012": {
        domain: "DES",
        severity: "error",
        summary: "开放问题关联无效、缺理由、与约束继承表矛盾",
        messageKey: "des.openQuestionInvalid"
    },
    "ERR-DES-020": {
        domain: "DES",
        severity: "error",
        summary: "设计引用 kind 错误（IF→非 MOD、FIELD→非 IF、UI→非 FIELD/FRAME 等）",
        messageKey: "des.edgeKind"
    },
    "ERR-DES-021": {
        domain: "DES",
        severity: "error",
        summary: "父引用缺失/孤儿引用",
        messageKey: "des.edgeOrphan"
    },
    "ERR-DES-022": {
        domain: "DES",
        severity: "error",
        summary: "父子引用环（DAG 检查）",
        messageKey: "des.edgeCycle"
    },
    "ERR-DES-023": {
        domain: "DES",
        severity: "error",
        summary: "契约端点为空/占位或引用不存在",
        messageKey: "des.contractEndpoint"
    },
    "ERR-DES-024": {
        domain: "DES",
        severity: "error",
        summary: "错误码作用域非法/冲突/未声明引用",
        messageKey: "des.errorCode"
    },
    "ERR-DES-025": {
        domain: "DES",
        severity: "error",
        summary: "错误分支未映射 WB/DTC 或映射类型错误",
        messageKey: "des.errorNegative"
    },
    "ERR-DES-026": {
        domain: "DES",
        severity: "error",
        summary: "兼容/迁移/配置结构缺失、应适用未适用或与 IF 兼容策略冲突",
        messageKey: "des.compatSection"
    },
    "ERR-DES-030": {
        domain: "DES",
        severity: "error",
        summary: "状态/事件引用未声明",
        messageKey: "des.stateRef"
    },
    "ERR-DES-031": {
        domain: "DES",
        severity: "error",
        summary: "重复或非确定的 (current,event) 迁移",
        messageKey: "des.stateDeterminism"
    },
    "ERR-DES-032": {
        domain: "DES",
        severity: "error",
        summary: "无终态/不可达状态/死路（无法到达终态）",
        messageKey: "des.stateReachability"
    },
    "ERR-DES-033": {
        domain: "DES",
        severity: "error",
        summary: "非法离开终态或终态迟到事件无无操作声明",
        messageKey: "des.stateTerminal"
    },
    "ERR-DES-034": {
        domain: "DES",
        severity: "error",
        summary: "P1/P2 状态迁移不一致、补充迁移非法",
        messageKey: "des.stateConsistency"
    },
    "ERR-DES-035": {
        domain: "DES",
        severity: "error",
        summary: "守卫/动作/处理/副作用为空且无理由",
        messageKey: "des.stateGuard"
    },
    "ERR-DES-040": {
        domain: "DES",
        severity: "error",
        summary: "风险/DFX 结构缺失、空壳或不适用无理由",
        messageKey: "des.riskDfx"
    },
    "ERR-DES-041": {
        domain: "DES",
        severity: "error",
        summary: "NFR 设计响应未绑定 NFR-ID/实现位置/测量",
        messageKey: "des.nfrResponse"
    },
    "ERR-DES-042": {
        domain: "DES",
        severity: "error",
        summary: "详细流程缺主流程/异常或边界场景或字段不全",
        messageKey: "des.detailedFlow"
    },
    "ERR-DES-043": {
        domain: "DES",
        severity: "error",
        summary: "现状/复用分析无结构化引用表",
        messageKey: "des.codeRefTable"
    },
    "ERR-DES-044": {
        domain: "DES",
        severity: "error",
        summary: "引用的现有文件不存在",
        messageKey: "des.codeRefMissing"
    },
    "ERR-DES-045": {
        domain: "DES",
        severity: "error",
        summary: "引用符号/入口不存在（解析器可用）",
        messageKey: "des.symbolMissing"
    },
    "ERR-DES-046": {
        domain: "DES",
        severity: "error",
        summary: "new/existing 分类矛盾（声明新建但文件已存在等）",
        messageKey: "des.codeRefKind"
    },
    "ERR-DES-047": {
        domain: "DES",
        severity: "error",
        summary: "调用/影响关系未验证且无降级记录",
        messageKey: "des.codeRefRelation"
    },
    "ERR-DES-050": {
        domain: "DES",
        severity: "error",
        summary: "DesignGraph 与 Markdown/结构化 payload 不一致或派生失败",
        messageKey: "des.graphMismatch"
    },
    "ERR-DES-051": {
        domain: "DES",
        severity: "error",
        summary: "删除节点仍有下游引用/未展示下游影响",
        messageKey: "des.graphRemoved"
    },
    "ERR-DES-052": {
        domain: "DES",
        severity: "error",
        summary: "上游设计哈希过期或设计产物被手改未提交",
        messageKey: "des.upstreamHash"
    },
    "ERR-DES-060": {
        domain: "DES",
        severity: "error",
        summary: "无独立 WB 豁免理由缺失/不合规或结构判定为高风险模块",
        messageKey: "des.wbExemption"
    },
    "ERR-IMPL-001": {
        domain: "IMPL",
        severity: "error",
        summary: "设计声明了文件清单但无可解析的合法文件",
        messageKey: "impl.noValidFiles"
    },
    "ERR-IMPL-002": {
        domain: "IMPL",
        severity: "error",
        summary: "MOD 入口/导出未声明、未找到或格式非法",
        messageKey: "impl.modEntry"
    },
    "ERR-IMPL-003": {
        domain: "IMPL",
        severity: "error",
        summary: "IF 符号/签名未实现或与设计不一致",
        messageKey: "impl.ifSignature"
    },
    "ERR-IMPL-004": {
        domain: "IMPL",
        severity: "error",
        summary: "错误分支未实现或缺少负向证据",
        messageKey: "impl.errorBranch"
    },
    "ERR-EXEC-001": {
        domain: "EXEC",
        severity: "error",
        summary: "可执行工具未解析（含已尝试路径/候选/修复示例）",
        messageKey: "exec.notFound"
    },
    "ERR-EXEC-002": {
        domain: "EXEC",
        severity: "error",
        summary: "包装器本体未解析",
        messageKey: "exec.wrapperNotFound"
    },
    "ERR-EXEC-003": {
        domain: "EXEC",
        severity: "error",
        summary: "包装器内本地脚本不存在",
        messageKey: "exec.scriptMissing"
    },
    "ERR-EXEC-004": {
        domain: "EXEC",
        severity: "error",
        summary: "package.json script 不存在",
        messageKey: "exec.scriptNameMissing"
    },
    "ERR-EXEC-005": {
        domain: "EXEC",
        severity: "error",
        summary: "shell/应用别名不可用或平台不支持",
        messageKey: "exec.aliasUnavailable"
    },
    "ERR-EXEC-010": {
        domain: "EXEC",
        severity: "error",
        summary: "探针失败（无法 spawn/不可执行）",
        messageKey: "exec.probeFailed"
    },
    "ERR-EXEC-011": {
        domain: "EXEC",
        severity: "warning",
        summary: "探针超时/工具不支持版本参数（best-effort）",
        messageKey: "exec.probeBestEffort"
    },
    "ERR-EXEC-020": {
        domain: "EXEC",
        severity: "warning",
        summary: "配置命令/脚本硬编码具体 shell 路径",
        messageKey: "exec.hardcodedShell"
    },
    "ERR-CLAR-050": {
        domain: "CLAR",
        severity: "error",
        summary: "冻结后问题集发生变化未重新冻结或未登记处置",
        messageKey: "clar.staleQuestions"
    },
    "ERR-CLAR-051": {
        domain: "CLAR",
        severity: "error",
        summary: "问题处置缺失或非法",
        messageKey: "clar.badDisposition"
    },
    "ERR-CLAR-062": {
        domain: "CLAR",
        severity: "error",
        summary: "范围绑定与当前可行性/条件/问题版本不一致",
        messageKey: "clar.scopeBindingMismatch"
    },
    "ERR-CLAR-063": {
        domain: "CLAR",
        severity: "error",
        summary: "不可行或条件未重新接受",
        messageKey: "clar.feasibilityBlocked"
    },
    "ERR-CLAR-076": {
        domain: "CLAR",
        severity: "error",
        summary: "基线需求重复 REQ ID",
        messageKey: "clar.duplicateReq"
    },
    "ERR-CLAR-077": {
        domain: "CLAR",
        severity: "error",
        summary: "设计注册表解析/校验错误",
        messageKey: "clar.registryError"
    },
    "ERR-CLAR-060": {
        domain: "CLAR",
        severity: "error",
        summary: "冻结时 ClarificationPacket 编译失败",
        messageKey: "clar.packetCompile"
    },
    "ERR-CLAR-061": {
        domain: "CLAR",
        severity: "error",
        summary: "下游消费的 packetVersion/semanticHash 不是当前活动版本",
        messageKey: "clar.packetStale"
    },
    "ERR-CLAR-064": {
        domain: "CLAR",
        severity: "error",
        summary: "已答问题未编译进澄清包且 disposition≠no-impact",
        messageKey: "clar.packetQuestionUnresolved"
    },
    "ERR-CLAR-065": {
        domain: "CLAR",
        severity: "error",
        summary: "结构化 packet 语义模型缺失/解析失败",
        messageKey: "clar.packetModelMissing"
    },
    "ERR-CLAR-066": {
        domain: "CLAR",
        severity: "error",
        summary: "自报 wording 与结构化语义 diff 不一致，已自动升级 semantic",
        messageKey: "clar.wordingUpgraded"
    },
    "ERR-CLAR-067": {
        domain: "CLAR",
        severity: "error",
        summary: "变更分类/失效矩阵出现第二套判断",
        messageKey: "clar.changeClassConflict"
    },
    "ERR-CLAR-071": {
        domain: "CLAR",
        severity: "error",
        summary: "可行性结论非严格枚举/无法判定",
        messageKey: "clar.feasibilityVerdict"
    },
    "ERR-CLAR-072": {
        domain: "CLAR",
        severity: "error",
        summary: "可行性依据/风险与应对为空或占位",
        messageKey: "clar.feasibilityBodies"
    },
    "ERR-CLAR-073": {
        domain: "CLAR",
        severity: "error",
        summary: "有条件可行的前置条件缺完成标准或确认",
        messageKey: "clar.feasibilityCriterion"
    },
    "ERR-CLAR-074": {
        domain: "CLAR",
        severity: "error",
        summary: "澄清角度/逐角度不做项缺行、无结论或占位",
        messageKey: "clar.anglesIncomplete"
    },
    "ERR-CLAR-075": {
        domain: "CLAR",
        severity: "error",
        summary: "验收口径缺来源/凭证或作者推导未获评审接受",
        messageKey: "clar.acceptanceSource"
    },
    "ERR-CLAR-078": {
        domain: "CLAR",
        severity: "error",
        summary: "风险派生范围覆盖缺失（相关维度只写不适用/占位）",
        messageKey: "clar.scopeRiskCoverage"
    },
    "ERR-REV-060": {
        domain: "REV",
        severity: "error",
        summary: "提交时重建材料 digest 与投递记录不一致",
        messageKey: "rev.materialDigestMismatch"
    },
    "ERR-REV-062": {
        domain: "REV",
        severity: "error",
        summary: "分页投递记录缺少材料版本/版本与当前不一致",
        messageKey: "rev.materialVersionMissing"
    },
    "ERR-CONF-001": {
        domain: "CONF",
        severity: "error",
        summary: "缺少必须的确认记录",
        messageKey: "conf.missing"
    },
    "ERR-CONF-002": {
        domain: "CONF",
        severity: "error",
        summary: "插件签发 confirmationId 校验失败或客户端伪造",
        messageKey: "conf.invalidId"
    },
    "ERR-CONF-003": {
        domain: "CONF",
        severity: "error",
        summary: "高风险动作/接受未获得插件发起 UI 确认",
        messageKey: "conf.highRiskMissing"
    },
    "ERR-CONF-004": {
        domain: "CONF",
        severity: "error",
        summary: "requireHost=true 但 Host userQuestions 不可用",
        messageKey: "conf.hostUnavailable"
    },
    "ERR-CONF-005": {
        domain: "CONF",
        severity: "error",
        summary: "确认记录与目标绑定不一致",
        messageKey: "conf.targetMismatch"
    },
    "ERR-CONF-006": {
        domain: "CONF",
        severity: "error",
        summary: "确认人/确认时间缺失或占位",
        messageKey: "conf.missingConfirmer"
    },
    "ERR-CONF-007": {
        domain: "CONF",
        severity: "error",
        summary: "插件发起的 UI 问答失败",
        messageKey: "conf.askFailed"
    },
    "ERR-GA-001": {
        domain: "GA",
        severity: "error",
        summary: "failed_recorded 缺少真实 analyst 尝试或错误详情",
        messageKey: "ga.failNoAttempt"
    },
    "ERR-GA-002": {
        domain: "GA",
        severity: "error",
        summary: "空改进项提交缺少 rationale/素材摘要",
        messageKey: "ga.emptyNoBasis"
    },
    "ERR-GA-003": {
        domain: "GA",
        severity: "error",
        summary: "GA 文档缺少 gaAnalysis 状态/尝试/错误/残余风险",
        messageKey: "ga.docMissingState"
    },
    "ERR-GA-004": {
        domain: "GA",
        severity: "error",
        summary: "ga_analysis 状态/尝试/失败详情与记录矛盾",
        messageKey: "ga.stateMismatch"
    },
    "ERR-ART-022": {
        domain: "ART",
        severity: "error",
        summary: "AGENTS.md 覆盖冲突：人工修改未确认",
        messageKey: "art.agentsOverwrite"
    },
    "ERR-HOT-001": {
        domain: "HOT",
        severity: "error",
        summary: "热修缺少最小入口包或授权",
        messageKey: "hot.entryMissing"
    },
    "ERR-DEF-020": {
        domain: "DEF",
        severity: "error",
        summary: "blocker/争议缺陷缺少第二判断",
        messageKey: "def.secondJudgmentMissing"
    },
    "ERR-DEF-021": {
        domain: "DEF",
        severity: "error",
        summary: "缺陷争议/第二判断记录非法",
        messageKey: "def.badDispute"
    },
    "ERR-ROLE-001": {
        domain: "ROLE",
        severity: "error",
        summary: "未知/未授权 preset 拒绝访问需求工具",
        messageKey: "role.unknownPreset"
    },
    "ERR-BASE-001": {
        domain: "BASE",
        severity: "error",
        summary: "基线后置声明非法",
        messageKey: "base.badDeclaration"
    },
    "ERR-BASE-002": {
        domain: "BASE",
        severity: "error",
        summary: "基线后置目标最终仍未创建",
        messageKey: "base.targetMissing"
    },
    "ERR-BASE-003": {
        domain: "BASE",
        severity: "error",
        summary: "基线后置目标已创建但无当前指纹通过证据",
        messageKey: "base.evidenceMissing"
    },
    "ERR-BASE-004": {
        domain: "BASE",
        severity: "error",
        summary: "targeted 不接受基线后置声明",
        messageKey: "base.targetedRejected"
    },
    "ERR-IGN-001": {
        domain: "IGN",
        severity: "error",
        summary: "忽略规则初始化写入失败",
        messageKey: "ign.writeFailed"
    },
    "ERR-IGN-002": {
        domain: "IGN",
        severity: "error",
        summary: "忽略规则迁移未确认或权限不足",
        messageKey: "ign.notConfirmed"
    },
    "ERR-IGN-003": {
        domain: "IGN",
        severity: "error",
        summary: "全仓索引仍有禁止入库产物",
        messageKey: "ign.trackedForbidden"
    },
    "ERR-STORE-012": {
        domain: "STORE",
        severity: "warning",
        summary: "持久计数器低于历史最大值（已修正，不回退）",
        messageKey: "store.counterBehind"
    },
    "ERR-TEST-060": {
        domain: "TEST",
        severity: "error",
        summary: "设计测试点目录（TDP）生成失败",
        messageKey: "test2.tdpCatalog"
    },
    "ERR-TEST-061": {
        domain: "TEST",
        severity: "error",
        summary: "enforced 测试计划缺少必需列/设计依据",
        messageKey: "test2.planColumns"
    },
    "ERR-TEST-062": {
        domain: "TEST",
        severity: "error",
        summary: "TC 未映射 TDP / TDP 覆盖缺口 / 孤儿引用 / 通配符",
        messageKey: "test2.tdpMapping"
    },
    "ERR-TEST-063": {
        domain: "TEST",
        severity: "error",
        summary: "一条 TC 无区分地覆盖多个 TDP 或复制空泛 TC",
        messageKey: "test2.tdpUndifferentiated"
    },
    "ERR-TEST-064": {
        domain: "TEST",
        severity: "error",
        summary: "oracle 占位/空泛/缺可观察锚点/负向缺失败信号/证据模式非法",
        messageKey: "test2.oracle"
    },
    "ERR-TEST-065": {
        domain: "TEST",
        severity: "error",
        summary: "测试计划设计依据摘要缺失或与投递/catalog 不一致",
        messageKey: "test2.designBasis"
    },
    "ERR-TEST-066": {
        domain: "TEST",
        severity: "error",
        summary: "测试计划冻结字段缺失/不一致或尚未冻结",
        messageKey: "test2.frozenMissing"
    },
    "ERR-TEST-067": {
        domain: "TEST",
        severity: "error",
        summary: "测试计划冻结后被修改",
        messageKey: "test2.frozenModified"
    },
    "ERR-TEST-068": {
        domain: "TEST",
        severity: "error",
        summary: "设计材料/TDP 与冻结时不一致（设计已变化需重新计划）",
        messageKey: "test2.designChanged"
    },
    "ERR-TEST-069": {
        domain: "TEST",
        severity: "error",
        summary: "实现补充用例 SUP-NNN 违规",
        messageKey: "test2.sup"
    },
    "ERR-TEST-070": {
        domain: "TEST",
        severity: "error",
        summary: "测试报告最终结论非严格枚举或与结构化判定不一致",
        messageKey: "test2.finalVerdict"
    },
    "ERR-TEST-071": {
        domain: "TEST",
        severity: "error",
        summary: "req_test_design 越权/阶段不允许/原因缺失/fallback 无精确接受",
        messageKey: "test2.testDesignAction"
    },
    "ERR-TEST-072": {
        domain: "TEST",
        severity: "error",
        summary: "隔离 assignment 身份/阶段/会话不匹配或 live Agent 不存在",
        messageKey: "test2.assignmentIdentity"
    },
    "ERR-TEST-073": {
        domain: "TEST",
        severity: "error",
        summary: "隔离能力不可用或无法校验（fail-closed）",
        messageKey: "test2.isolationUnavailable"
    },
    "ERR-TEST-074": {
        domain: "TEST",
        severity: "error",
        summary: "assignment 生命周期违规（重复 open/未知 assignment/释放失败）",
        messageKey: "test2.assignmentLifecycle"
    },
    "ERR-TEST-075": {
        domain: "TEST",
        severity: "error",
        summary: "非 design-isolation assignment 提交/修改 test-plan 或材料未取完",
        messageKey: "test2.planSubmitNotIsolated"
    },
    "ERR-EVID-020": {
        domain: "EVID",
        severity: "error",
        summary: "冻结 TC 的 EV 不存在/baseline/exit≠0/指纹非当前/kind 不合法",
        messageKey: "evid2.invalidEvidence"
    },
    "ERR-EVID-021": {
        domain: "EVID",
        severity: "error",
        summary: "EV 无法映射到 TC（无结构化匹配且无人工映射说明）",
        messageKey: "evid2.unmapped"
    },
    "ERR-EVID-022": {
        domain: "EVID",
        severity: "error",
        summary: "EV 映射矛盾（结构化结果失败/跳过但报告称通过）",
        messageKey: "evid2.contradiction"
    },
    "ERR-EVID-023": {
        domain: "EVID",
        severity: "error",
        summary: "测试代码 TC-ID 映射缺失/孤儿/一测试多 TC/扫描截断",
        messageKey: "evid2.tcMap"
    },
    "ERR-REV-020": {
        domain: "REV",
        severity: "error",
        summary: "req_test_basis 分页参数非法或材料已过期",
        messageKey: "rev2.basisPaging"
    },
    "ERR-REV-021": {
        domain: "REV",
        severity: "error",
        summary: "req_test_basis 角色/阶段/assignment 越权",
        messageKey: "rev2.basisAuth"
    },
    "ERR-REV-030": {
        domain: "REV",
        severity: "error",
        summary: "非评审阶段/非必需评审人提交 NFR 挑战或确认字段",
        messageKey: "rev2.nfrChallengeAuth"
    },
    "ERR-REV-031": {
        domain: "REV",
        severity: "error",
        summary: "评审批准时 NFR 适用性结论未成立",
        messageKey: "rev2.nfrNotEstablished"
    },
    "ERR-NFR-001": {
        domain: "NFR",
        severity: "error",
        summary: "enforced 下缺 NFR 适用性审查表/表列缺失/旧格式",
        messageKey: "nfr2.missingTable"
    },
    "ERR-NFR-002": {
        domain: "NFR",
        severity: "error",
        summary: "16 类不齐全/重复/未知类别",
        messageKey: "nfr2.categories"
    },
    "ERR-NFR-003": {
        domain: "NFR",
        severity: "error",
        summary: "适用性取值非法",
        messageKey: "nfr2.status"
    },
    "ERR-NFR-004": {
        domain: "NFR",
        severity: "error",
        summary: "不适用行缺影响面/依据/反证或占位/过短",
        messageKey: "nfr2.meaningless"
    },
    "ERR-NFR-005": {
        domain: "NFR",
        severity: "error",
        summary: "依据引用缺失或不可核查",
        messageKey: "nfr2.basisRef"
    },
    "ERR-NFR-006": {
        domain: "NFR",
        severity: "error",
        summary: "适用行与指标表矛盾/零适用却列指标",
        messageKey: "nfr2.metricMismatch"
    },
    "ERR-NFR-007": {
        domain: "NFR",
        severity: "error",
        summary: "适用行缺优先级/非法优先级/不适用行填优先级/未确认阈值与级别",
        messageKey: "nfr2.priority"
    },
    "ERR-NFR-008": {
        domain: "NFR",
        severity: "error",
        summary: "预检命中却判不适用且未给机制级理由",
        messageKey: "nfr2.precheckUnaddressed"
    },
    "ERR-NFR-009": {
        domain: "NFR",
        severity: "error",
        summary: "零适用结论不成立（挑战未覆盖 16 类/有 overturned/未显式确认）",
        messageKey: "nfr2.notEstablished"
    },
    "ERR-NFR-010": {
        domain: "NFR",
        severity: "error",
        summary: "NFR 挑战记录非法/不完整",
        messageKey: "nfr2.badChallenge"
    },
    "ERR-NFR-011": {
        domain: "NFR",
        severity: "error",
        summary: "NFR 适用性记录绑定失效",
        messageKey: "nfr2.staleRecord"
    },
    "ERR-NFR-012": {
        domain: "NFR",
        severity: "error",
        summary: "设计与 NFR 适用性结论不一致",
        messageKey: "nfr2.designMismatch"
    },
    "ERR-NFR-013": {
        domain: "NFR",
        severity: "error",
        summary: "测试计划/报告与 NFR 适用性结论不符",
        messageKey: "nfr2.planReportMismatch"
    },
    "ERR-NFR-014": {
        domain: "NFR",
        severity: "error",
        summary: "预检新命中导致已确认 NFR 结论失效",
        messageKey: "nfr2.newPrecheckHit"
    },
    "ERR-NFR-015": {
        domain: "NFR",
        severity: "error",
        summary: "试点/抽样配置非法或未批准",
        messageKey: "nfr2.pilotInvalid"
    },
    "ERR-NFR-016": {
        domain: "NFR",
        severity: "error",
        summary: "sampled 档案抽样/确认覆盖不足",
        messageKey: "nfr2.sampleInsufficient"
    },
    "ERR-NFR-017": {
        domain: "NFR",
        severity: "error",
        summary: "成本评估报告缺失/未获独立评审与真人确认",
        messageKey: "nfr2.costReportMissing"
    },
    "ERR-CFG-020": {
        domain: "CFG",
        severity: "error",
        summary: "配置值非法（testDesignIsolation/nfrApplicability 等）",
        messageKey: "cfg2.invalidValue"
    },
    "ERR-EVID-030": {
        domain: "EVID",
        severity: "error",
        summary: "缺少满足阶段/用途的当前有效证据",
        messageKey: "evid3.missing"
    },
    "ERR-EVID-031": {
        domain: "EVID",
        severity: "error",
        summary: "证据用途/kind 不匹配或借用 build/functional EV",
        messageKey: "evid3.purpose"
    },
    "ERR-EVID-032": {
        domain: "EVID",
        severity: "error",
        summary: "证据为 baseline/失败/旧指纹/dirty/最新尝试失败",
        messageKey: "evid3.stale"
    },
    "ERR-EVID-033": {
        domain: "EVID",
        severity: "error",
        summary: "functional 聚合 build/unit 证明无效",
        messageKey: "evid3.aggregate"
    },
    "ERR-EVID-034": {
        domain: "EVID",
        severity: "error",
        summary: "red-green 修复前证据缺失/无效/未复现失败",
        messageKey: "evid3.redGreenPre"
    },
    "ERR-EVID-035": {
        domain: "EVID",
        severity: "error",
        summary: "red-green 修复后未命中同一复现 TC/测试被删除或绕过",
        messageKey: "evid3.redGreenPost"
    },
    "ERR-EVID-036": {
        domain: "EVID",
        severity: "error",
        summary: "执行上下文/runBy/dirty 来源信息缺失或与入口不符",
        messageKey: "evid3.context"
    },
    "ERR-EVID-037": {
        domain: "EVID",
        severity: "error",
        summary: "重跑尝试未分类/隐藏失败证据/丢弃尝试（禁止 best-of-N）",
        messageKey: "evid3.attempts"
    },
    "ERR-EVID-040": {
        domain: "EVID",
        severity: "error",
        summary: "证据设计版本绑定缺失或旧设计版本未登记复用",
        messageKey: "evid3.designBinding"
    },
    "ERR-EVID-041": {
        domain: "EVID",
        severity: "error",
        summary: "证据复用记录无效（不存在/失败/旧指纹/缺覆盖或依据）",
        messageKey: "evid3.reuse"
    },
    "ERR-EVID-052": {
        domain: "EVID",
        severity: "error",
        summary: "证据实现输入不是当前开发轮次或实现输入已关闭",
        messageKey: "evid3.implInput"
    },
    "ERR-NFR-020": {
        domain: "NFR",
        severity: "error",
        summary: "缺少适用 NFR 报告行或证据 ID",
        messageKey: "nfr3.missing"
    },
    "ERR-NFR-021": {
        domain: "NFR",
        severity: "error",
        summary: "nfr 证据为 baseline/失败/旧指纹/非 nfr 用途",
        messageKey: "nfr3.invalidEvidence"
    },
    "ERR-NFR-022": {
        domain: "NFR",
        severity: "error",
        summary: "nfr 证据 nfrId 与报告行/适用集不一致",
        messageKey: "nfr3.idMismatch"
    },
    "ERR-NFR-023": {
        domain: "NFR",
        severity: "error",
        summary: "缺实测值摘要/超阈值/独立复算失败",
        messageKey: "nfr3.measurement"
    },
    "ERR-NFR-024": {
        domain: "NFR",
        severity: "error",
        summary: "environmentHash/planHash 过旧或原始样本缺失/哈希不符",
        messageKey: "nfr3.freshness"
    },
    "ERR-NFR-025": {
        domain: "NFR",
        severity: "error",
        summary: "自述 verdict 与独立复算/报告摘要矛盾",
        messageKey: "nfr3.contradiction"
    },
    "ERR-NFR-026": {
        domain: "NFR",
        severity: "error",
        summary: "报告 NFR 表头/行格式不符合当前模式",
        messageKey: "nfr3.tableFormat"
    },
    "ERR-NFR-027": {
        domain: "NFR",
        severity: "error",
        summary: "NFR 结论否定/缺失/非严格枚举",
        messageKey: "nfr3.conclusion"
    },
    "ERR-NFR-028": {
        domain: "NFR",
        severity: "error",
        summary: "manual/review NFR 缺评审记录或真人精确接受",
        messageKey: "nfr3.manual"
    },
    "ERR-NFR-029": {
        domain: "NFR",
        severity: "error",
        summary: "release-blocker/required 缺有效证据且无允许的真人接受",
        messageKey: "nfr3.blocker"
    },
    "ERR-NFR-040": {
        domain: "NFR",
        severity: "error",
        summary: "H4 测量方案必备字段缺失/占位/优先级裁剪不合规",
        messageKey: "nfr3.planFields"
    },
    "ERR-NFR-041": {
        domain: "NFR",
        severity: "error",
        summary: "性能/容量/资源类缺负载/环境/样本/聚合/预热口径",
        messageKey: "nfr3.planPerf"
    },
    "ERR-NFR-042": {
        domain: "NFR",
        severity: "error",
        summary: "可靠性类缺故障注入/恢复目标/数据完整性判定",
        messageKey: "nfr3.planReliability"
    },
    "ERR-NFR-043": {
        domain: "NFR",
        severity: "error",
        summary: "安全/隐私/合规类缺负面反证或人工合规接受",
        messageKey: "nfr3.planSecurity"
    },
    "ERR-NFR-044": {
        domain: "NFR",
        severity: "error",
        summary: "执行映射无效（TC/槽位/工具/证据模式）",
        messageKey: "nfr3.planExecution"
    },
    "ERR-NFR-045": {
        domain: "NFR",
        severity: "error",
        summary: "NFR 测量 JSON 形态/schema 非法",
        messageKey: "nfr3.measureJson"
    },
    "ERR-NFR-046": {
        domain: "NFR",
        severity: "error",
        summary: "threshold 操作符/单位/值与计划不一致或不支持",
        messageKey: "nfr3.threshold"
    },
    "ERR-NFR-047": {
        domain: "NFR",
        severity: "error",
        summary: "独立复算不达标（含 exit=0 但超阈值）",
        messageKey: "nfr3.computedFail"
    },
    "ERR-NFR-048": {
        domain: "NFR",
        severity: "error",
        summary: "sampleCount/aggregate 低于规则或原始样本校验失败",
        messageKey: "nfr3.samples"
    },
    "ERR-NFR-049": {
        domain: "NFR",
        severity: "error",
        summary: "环境声明不完整/不可复现且未转 review/manual/接受",
        messageKey: "nfr3.env"
    },
    "ERR-NFR-050": {
        domain: "NFR",
        severity: "error",
        summary: "缺陷 affectedNfrIds 缺失/未由测试确认",
        messageKey: "nfr3.defectScope"
    },
    "ERR-NFR-051": {
        domain: "NFR",
        severity: "error",
        summary: "缺陷 affectedNfrIds 未知/不适用/无依据缩窄",
        messageKey: "nfr3.defectScopeInvalid"
    },
    "ERR-NFR-052": {
        domain: "NFR",
        severity: "error",
        summary: "性能/资源缺陷缺同环境基线/修复后值或环境不可比",
        messageKey: "nfr3.defectEnv"
    },
    "ERR-NFR-053": {
        domain: "NFR",
        severity: "error",
        summary: "回归预算缺失/非法/超预算",
        messageKey: "nfr3.defectBudget"
    },
    "ERR-NFR-054": {
        domain: "NFR",
        severity: "error",
        summary: "best-of-N/丢弃失败尝试/未分类重跑",
        messageKey: "nfr3.bestOfN"
    },
    "ERR-NFR-055": {
        domain: "NFR",
        severity: "error",
        summary: "release-blocker NFR 仅开发自测且未标记仅证据汇总",
        messageKey: "nfr3.independent"
    },
    "ERR-NFR-056": {
        domain: "NFR",
        severity: "error",
        summary: "仅证据汇总缺范围/授权/残余风险或声称独立验证通过",
        messageKey: "nfr3.summary"
    },
    "ERR-NFR-057": {
        domain: "NFR",
        severity: "error",
        summary: "高风险 NFR 缺 GA 上线后监控/告警/观察期/回滚",
        messageKey: "nfr3.postRelease"
    },
    "ERR-IMPL-040": {
        domain: "IMPL",
        severity: "error",
        summary: "实现输入/设计版本绑定不一致",
        messageKey: "impl3.binding"
    },
    "ERR-POL-001": {
        domain: "POL",
        severity: "error",
        summary: "策略档位非法/无授权放宽/缺原因",
        messageKey: "pol.denied"
    },
    "ERR-BATCH-001": {
        domain: "BATCH",
        severity: "error",
        summary: "变更批次非法状态/全局证据未覆盖/措辞 CR 夹带源码改动",
        messageKey: "batch.invalid"
    },
    "ERR-ART-023": {
        domain: "ART",
        severity: "error",
        summary: "测试报告自动生成的缺陷回归章节被手改",
        messageKey: "art.defectAutoTampered"
    },
    "ERR-GEN-001": {
        domain: "GEN",
        severity: "error",
        summary: "通用校验错误（迁移期未标注码的遗留错误）",
        messageKey: "gen.unknown"
    }
};
