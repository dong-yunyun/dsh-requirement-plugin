# 错误码注册表（ISSUE-CODES）

> 由 `scripts/gen-issue-docs.mjs` 从 `src/issue-codes.ts` 与 `src/issue-messages.ts` 生成，不要手改；
> 修改后运行 `npm run build && node scripts/gen-issue-docs.mjs`，`npm run check` 会用 `--check` 拦截漂移。

错误码统一使用 `ERR-<域>-<NNN>` 命名空间，不占用交付件实体 ID（如 `UI-001`、`CL-01`、`TC-001`、`REQ-001`）。
号段在域内永不复用、不改义；`errors`/`warnings` 保留纯文案兼容层，`ValidationResult.issues` 给出结构化 code/severity/message/location。

| code | severity | domain | summary | message 模板 |
|---|---|---|---|---|
| `ERR-CLAR-001` | error | CLAR | 澄清件缺少必需章节 | `缺少章节：{label}` |
| `ERR-CLAR-002` | error | CLAR | 澄清件章节内容为空 | `章节内容为空：{label}` |
| `ERR-CLAR-005` | error | CLAR | 澄清件缺少验收口径语义章节 | `{label}缺少「验收口径语义」章节：每个 REQ 必须填写 判定入口 \| 边界条件 \| 反证条件 \| 阈值归属（可判定、非占位）。` |
| `ERR-CLAR-006` | error | CLAR | 验收口径语义缺少表格 | `{label}「验收口径语义」缺少 Markdown 表格（REQ \| 判定入口 \| 边界条件 \| 反证条件 \| 阈值归属）。` |
| `ERR-CLAR-007` | error | CLAR | 验收口径语义表格缺少列 | `{label}「验收口径语义」表格缺少列：{header}` |
| `ERR-CLAR-008` | error | CLAR | 验收口径语义行缺少 REQ | `{label}「验收口径语义」存在缺少 REQ 的行。` |
| `ERR-CLAR-009` | error | CLAR | 验收口径语义 REQ 编号非法 | `{label}「验收口径语义」REQ 编号非法：{req}。` |
| `ERR-CLAR-010` | error | CLAR | 验收口径语义引用不存在的需求 | `{label}「验收口径语义」引用了不存在的需求 {req}。` |
| `ERR-CLAR-011` | error | CLAR | 验收口径语义需求重复行 | `{label}「验收口径语义」需求 {req} 存在重复行。` |
| `ERR-CLAR-012` | error | CLAR | 验收口径语义缺项/占位 | `{label}「验收口径语义」{req} 的「{column}」缺失、为占位或不可判定（当前：{value}）；必须填写可验证的判定口径。` |
| `ERR-CLAR-013` | error | CLAR | 验收口径语义缺少某需求的判定口径 | `{label}「验收口径语义」缺少需求 {req} 的判定口径（判定入口/边界条件/反证条件/阈值归属）。` |
| `ERR-CLAR-020` | error | CLAR | 功能需求 ID 非法 | `功能需求 ID 非法：{id}，期望 REQ-001。` |
| `ERR-CLAR-021` | error | CLAR | 功能需求缺少验收标准 | `功能需求 {id} 缺少验收标准。` |
| `ERR-CLAR-022` | error | CLAR | 功能需求缺少功能描述 | `功能需求 {id} 缺少功能描述。` |
| `ERR-CLAR-023` | error | CLAR | 没有功能需求 | `至少需要一条功能需求。` |
| `ERR-CLAR-024` | error | CLAR | 范围外为空 | `范围外必须明确列出本次不做的内容，不能写“无”或留空。` |
| `ERR-CLAR-040` | error | CLAR | 澄清阶段自行决定技术栈 | `澄清阶段不得自行替需求提出人决定技术栈；技术栈应记录在 §技术栈与运行环境（需求提出人确认）。命中：“{term}”。` |
| `ERR-CLAR-041` | warning | CLAR | 未记录需求提出人确认的技术栈 | `未记录需求提出人确认的技术栈；请先向需求提出人补问并记录后再进入设计。` |
| `ERR-CLAR-042` | warning | CLAR | 技术栈缺少确认记录 | `技术栈小节存在，但没有「确认」记录（确认人/确认时间）；请先向需求提出人补问再进入设计。` |
| `ERR-FEAS-001` | error | FEAS | 可行性评估缺少必需章节 | `缺少章节：{label}` |
| `ERR-FEAS-002` | error | FEAS | 可行性评估章节内容为空 | `章节内容为空：{label}` |
| `ERR-FEAS-010` | error | FEAS | 可行性结论非法 | `可行性结论必须是“可行 / 有条件可行 / 不可行”之一。` |
| `ERR-FEAS-011` | error | FEAS | 有条件可行缺少前置条件 | `有条件可行必须列出前置条件。` |
| `ERR-DSGN-001` | error | DSGN | 一阶段设计缺少必需章节 | `缺少章节：{label}` |
| `ERR-DSGN-002` | error | DSGN | 一阶段设计章节内容为空 | `章节内容为空：{label}` |
| `ERR-DSGN-003` | error | DSGN | 二阶段设计缺少必需章节 | `缺少章节：{label}` |
| `ERR-DSGN-004` | error | DSGN | 二阶段设计章节内容为空 | `章节内容为空：{label}` |
| `ERR-DSGN-005` | error | DSGN | 简易设计缺少必需章节 | `缺少章节：{label}` |
| `ERR-DSGN-006` | error | DSGN | 简易设计章节内容为空 | `章节内容为空：{label}` |
| `ERR-DSGN-010` | error | DSGN | 设计表格章节缺少 Markdown 表格 | `{label} 缺少 Markdown 表格` |
| `ERR-DSGN-011` | error | DSGN | 设计表格缺少列 | `{label} 表格缺少列：{header}` |
| `ERR-DSGN-012` | error | DSGN | 设计表格没有数据行 | `{label} 表格没有数据行` |
| `ERR-DSGN-020` | error | DSGN | 设计件缺少构建与工具链章节 | `{label}缺少「{sectionLabel}」章节：须写清自研源码与可重建依赖/工具链缓存边界、依赖锁文件/git 依赖固定/工具链固定版本文件、仓库根构建脚本目录与缓存清理命令、构建阶段与运行时网络边界、忽略规则与构建/开发文档更新（IMP-0045）。` |
| `ERR-DSGN-021` | error | DSGN | 构建与工具链章节为空或占位 | `{label}「{sectionLabel}」章节为空或只有占位内容：必须填写五个要素——源码/缓存边界、版本锁定、构建脚本目录与清理命令、网络边界、忽略规则与文档更新（IMP-0045）。` |
| `ERR-DSGN-022` | error | DSGN | 构建与工具链章节缺少关键要素 | `{label}「{sectionLabel}」缺少关键要素：{element}。` |
| `ERR-UI-001` | error | UI | 界面类需求缺示意图/元素清单 | `{label}缺少低保真界面示意图或页面流向图：界面类需求必须提供可验证的图代码块（mermaid/ASCII）或图片引用（如 ```mermaid / ~~~text / ![示意图](path)）。` |
| `ERR-UI-002` | error | UI | 缺少界面元素清单表 | `{label}缺少界面元素清单表格：列必须包含 元素ID \| 区域 \| 必需元素 \| 状态 \| 操作路径 \| 目标视口。` |
| `ERR-UI-003` | error | UI | 界面元素清单表缺少列 | `{label}界面元素清单表格缺少列：{header}` |
| `ERR-UI-004` | error | UI | 界面元素 ID 非法 | `{label}界面元素清单的元素ID非法：「{id}」，期望 UI-001。` |
| `ERR-UI-005` | error | UI | 界面元素 ID 重复 | `{label}界面元素清单的元素ID重复：{id}。` |
| `ERR-UI-006` | error | UI | 界面元素缺少字段 | `{label}界面元素 {id} 缺少「{column}」。` |
| `ERR-UI-007` | error | UI | 界面元素目标视口不明确 | `{label}界面元素 {id} 的「目标视口」必须给出明确尺寸（如 1280x800），当前：「{viewport}」。` |
| `ERR-UI-008` | error | UI | 界面元素清单没有元素行 | `{label}界面元素清单没有任何 UI-NNN 元素行。` |
| `ERR-UI-010` | warning | UI | 未显式声明界面类需求（澄清件） | `未显式声明「界面类需求：是/否」，已按功能需求/功能原型中的界面关键词判定为界面类需求；建议在澄清件显式声明。` |
| `ERR-UI-011` | warning | UI | 未显式声明界面类需求（简易设计） | `未显式声明「界面类需求：是/否」，已按功能需求/功能原型中的界面关键词判定为界面类需求；建议在 §1.1 显式声明。` |
| `ERR-UI-020` | error | UI | 缺少线框/布局图与状态矩阵章节 | `{label}缺少详细线框图/布局图与交互流程状态矩阵章节（如「界面线框、布局与状态矩阵」）。` |
| `ERR-UI-021` | error | UI | 缺少详细线框图/布局图 | `{label}缺少详细线框图/布局图：界面类需求必须给出可验证的图代码块（mermaid/ASCII）或图片引用。` |
| `ERR-UI-022` | error | UI | 线框/布局图缺少要素 | `{label}线框/布局图缺少：{keyword}（区域位置与层级、固定尺寸或栅格、最小视口、滚动策略、颜色/字体规范、状态样式）。` |
| `ERR-UI-023` | error | UI | 缺少状态矩阵表 | `{label}缺少交互流程与状态矩阵表格：列必须包含 状态 \| 触发 \| 界面表现 \| 操作 \| 下一状态。` |
| `ERR-UI-024` | error | UI | 状态矩阵表缺少列 | `{label}状态矩阵表缺少列：{header}` |
| `ERR-UI-025` | error | UI | 状态矩阵行缺少状态 | `{label}状态矩阵存在缺少「状态」的行。` |
| `ERR-UI-026` | error | UI | 状态矩阵缺少可判定值 | `{label}状态矩阵「{state}」缺少可判定的「{column}」。` |
| `ERR-UI-027` | error | UI | 状态矩阵没有数据行 | `{label}状态矩阵没有数据行。` |
| `ERR-UI-030` | error | UI | 缺少界面元素映射表 | `{label}缺少界面元素映射表：列为 元素ID \| 区域/元素 \| DOM选择器/CSS \| 文件 \| 接口字段/帧字段 \| 状态，且每个界面元素必须分配稳定 UI-NNN。` |
| `ERR-UI-031` | error | UI | 界面元素映射表缺少列 | `{label}界面元素映射表缺少列：{header}` |
| `ERR-UI-032` | error | UI | 映射表元素 ID 非法 | `{label}界面元素映射表的元素ID非法：「{id}」，期望 UI-001。` |
| `ERR-UI-033` | error | UI | 映射表元素 ID 重复 | `{label}界面元素映射表的元素ID重复：{id}。` |
| `ERR-UI-034` | error | UI | 映射表缺少实现文件路径 | `{label}界面元素映射表 {id} 缺少可识别的实现文件路径（相对路径，如 src/ui.js）。` |
| `ERR-UI-035` | error | UI | 映射表缺少 DOM/CSS | `{label}界面元素映射表 {id} 缺少 DOM 选择器/CSS 映射。` |
| `ERR-UI-036` | error | UI | 映射表缺少接口/帧字段 | `{label}界面元素映射表 {id} 缺少接口字段/帧字段映射（无字段写「无」）。` |
| `ERR-UI-037` | error | UI | 映射表没有元素行 | `{label}界面元素映射表没有任何 UI-NNN 元素行。` |
| `ERR-UI-040` | error | UI | 缺少交付文件清单 | `{label}缺少交付文件清单：列为 文件路径 \| 职责 \| 对应元素/区域（列出必须交付的真实前端/界面相对路径）。` |
| `ERR-UI-041` | error | UI | 交付文件清单缺少列 | `{label}交付文件清单缺少列：{header}` |
| `ERR-UI-042` | error | UI | 交付文件清单行缺少路径 | `{label}交付文件清单存在缺少可识别相对文件路径的行：「{path}」。` |
| `ERR-UI-043` | error | UI | 交付文件清单缺少职责 | `{label}交付文件清单 {paths} 缺少「职责」。` |
| `ERR-UI-044` | error | UI | 交付文件清单缺少对应元素 | `{label}交付文件清单 {paths} 缺少「对应元素/区域」。` |
| `ERR-UI-045` | error | UI | 交付文件清单没有文件行 | `{label}交付文件清单没有任何文件行。` |
| `ERR-UI-050` | error | UI | 映射表未覆盖元素清单 | `{label}界面元素映射表缺少界面元素清单中的元素：{ids}。界面元素清单中的每个 UI-NNN 都必须映射到 DOM/文件/接口字段/帧字段。` |
| `ERR-UI-051` | error | UI | 交付文件清单未覆盖元素清单 | `{label}交付文件清单没有覆盖界面元素清单中的元素：{ids}。请在「对应元素/区域」列引用对应 UI-NNN。` |
| `ERR-UI-052` | error | UI | 映射文件未列入交付文件清单 | `{label}界面元素映射表引用的实现文件未列入交付文件清单：{files}。` |
| `ERR-TEST-001` | error | TEST | 测试计划缺少必需章节 | `缺少章节：{label}` |
| `ERR-TEST-002` | error | TEST | 测试计划章节内容为空 | `章节内容为空：{label}` |
| `ERR-TEST-003` | error | TEST | 测试计划缺设计条目覆盖 | `设计条目覆盖矩阵缺少设计条目：{ids}。每条设计条目（REQ/FP/TP/MOD/IF/WB/DTC/字段/帧/UI）至少一个测试用例/证据，缺项阻断；不得只覆盖已实现部分。` |
| `ERR-TEST-004` | error | TEST | 设计条目覆盖计数不一致 | `设计条目覆盖计数不一致：注册表共 {total} 条，覆盖矩阵有效覆盖 {covered} 条（{missing} 条未覆盖）。` |
| `ERR-TEST-005` | error | TEST | 设计条目覆盖矩阵缺少表格 | `设计条目覆盖矩阵 缺少 Markdown 表格（设计条目 \| 条目类型/来源 \| 对应TC \| 证据/断言）。` |
| `ERR-TEST-006` | error | TEST | 设计条目覆盖矩阵缺少列 | `设计条目覆盖矩阵 表格缺少列：{header}` |
| `ERR-TEST-007` | error | TEST | 设计条目覆盖行缺少条目 ID | `设计条目覆盖矩阵 第 {row} 行缺少可识别的设计条目 ID（{entry}）。` |
| `ERR-TEST-008` | error | TEST | 未覆盖/未自动化项未获真人接受 | `测试用例 {tc} 为未执行/未覆盖/未自动化，但未在「未覆盖/未自动化条目」中关联已由真人明确接受该项的升级记录（ESC-xxx 已 resolved 且 acceptedItems 含 {tc}）。不得只写进风险或转嫁验收人。` |
| `ERR-TEST-009` | error | TEST | 存在性/负向测试缺条目 | `存在性/负向测试缺少条目：{ids}。设计存在但当前实现可能缺失的条目（文件/模块、路由/接口、资源、字段/帧字段、界面元素、点击响应等）必须设计存在性/负向测试；缺实现时测试必须失败。` |
| `ERR-TEST-010` | error | TEST | 契约接线矩阵缺契约项 | `契约接线矩阵缺少契约项：{ids}。每个接口/字段/帧字段/界面元素至少一行生产端→传输帧→消费端断言/证据，并对应已有 TC。` |
| `ERR-TEST-011` | error | TEST | 覆盖行缺少条目类型/来源 | `设计条目覆盖矩阵 {ids} 缺少条目类型/来源。` |
| `ERR-TEST-012` | error | TEST | 覆盖行缺少对应 TC | `设计条目覆盖矩阵 {ids} 缺少对应 TC。` |
| `ERR-TEST-013` | error | TEST | 覆盖行引用不存在的 TC | `设计条目覆盖矩阵 引用了不存在的测试用例 {tc}。` |
| `ERR-TEST-014` | error | TEST | 覆盖行缺少证据/断言 | `设计条目覆盖矩阵 {ids} 缺少证据/断言。` |
| `ERR-TEST-015` | error | TEST | 覆盖行编号格式非法 | `设计条目覆盖矩阵 编号格式非法：{id}。` |
| `ERR-TEST-016` | error | TEST | 覆盖行引用不存在的设计条目 | `设计条目覆盖矩阵 引用了不存在的设计条目 {id}（孤儿引用）。` |
| `ERR-TEST-017` | error | TEST | 存在性/负向测试缺少表格 | `存在性/负向测试 缺少 Markdown 表格（条目 \| 预期 \| 判定方式 \| 对应TC）。` |
| `ERR-TEST-018` | error | TEST | 存在性/负向测试缺少列 | `存在性/负向测试 表格缺少列：{header}` |
| `ERR-TEST-019` | error | TEST | 存在性/负向测试行缺少条目 ID | `存在性/负向测试 第 {row} 行缺少可识别的设计条目 ID（{entry}）。` |
| `ERR-TEST-020` | error | TEST | 测试计划表格缺少 Markdown 表格 | `{label} 缺少 Markdown 表格` |
| `ERR-TEST-021` | error | TEST | 测试计划表格缺少列 | `{label} 表格缺少列：{header}` |
| `ERR-TEST-022` | error | TEST | 测试计划表格没有数据行 | `{label} 表格没有数据行` |
| `ERR-TEST-023` | error | TEST | 测试点未被任何用例覆盖 | `测试点 {tp} 没有被任何测试用例覆盖。` |
| `ERR-TEST-024` | error | TEST | 需求未被任何用例覆盖 | `需求 {req} 没有被任何测试用例覆盖。` |
| `ERR-TEST-025` | error | TEST | 功能点未被任何用例覆盖 | `功能点 {fp} 没有被任何测试用例覆盖（直接引用 FP 或经 TP 覆盖）。` |
| `ERR-TEST-026` | error | TEST | 测试用例 ID 非法 | `测试用例 ID 非法：{id}，期望 TC-001。` |
| `ERR-TEST-027` | error | TEST | 测试用例 ID 重复 | `测试用例 ID 重复：{id}。` |
| `ERR-TEST-028` | error | TEST | 测试用例缺少预期结果 | `测试用例 {id} 缺少预期结果。` |
| `ERR-TEST-029` | error | TEST | 测试用例未关联 TP/REQ/FP | `测试用例 {id} 未关联 TP 或 REQ。` |
| `ERR-TEST-030` | error | TEST | 测试报告缺少必需章节 | `缺少章节：{label}` |
| `ERR-TEST-031` | error | TEST | 测试报告章节内容为空 | `章节内容为空：{label}` |
| `ERR-TEST-032` | error | TEST | 用例结果为未通过 | `用例 {tc} 结果为“{status}”，未通过。` |
| `ERR-TEST-033` | error | TEST | 测试报告缺少用例结果 | `测试报告缺少用例 {tc} 的结果。` |
| `ERR-TEST-034` | error | TEST | 计划 vs 实际执行缺少用例记录 | `计划 vs 实际执行缺少用例 {tc} 的记录。` |
| `ERR-TEST-035` | error | TEST | 用例结果与计划 vs 实际不一致 | `用例 {tc} 在「用例结果」与「计划 vs 实际执行」中的结果不一致（{result} vs {actual}）。` |
| `ERR-TEST-036` | error | TEST | 计划 vs 实际执行缺少表格 | `计划 vs 实际执行 缺少 Markdown 表格（TC \| 计划 \| 实际结果 \| 证据ID \| 升级ID）。` |
| `ERR-TEST-040` | error | TEST | 最终结论不是 PASS/通过 | `最终结论必须是 PASS / 通过。` |
| `ERR-TEST-041` | error | TEST | 测试报告缺少代码指纹 | `测试报告缺少代码指纹。` |
| `ERR-TEST-042` | error | TEST | 测试计划进程清收缺要素 | `测试计划「进程清收与泄漏检查」缺少{keyword}的清理方式/无残留断言（IMP-0038/TS-20）。` |
| `ERR-TEST-043` | error | TEST | 测试计划进程清收缺结论 | `测试计划「进程清收与泄漏检查」缺少清理方式或无残留断言（IMP-0038/TS-20）。` |
| `ERR-TEST-044` | error | TEST | NFR 验证结果缺少指标 | `NFR 验证结果缺少指标“{indicator}”。` |
| `ERR-TEST-045` | error | TEST | NFR 验证结果没有通过结论 | `NFR 验证结果没有通过结论。` |
| `ERR-TEST-046` | error | TEST | 测试计划缺少 NFR 验证方案 | `NFR 指标“{indicator}”缺少验证方案。` |
| `ERR-TEST-047` | error | TEST | 测试计划缺少与开发视角差异 | `必须说明与开发视角用例的差异（标准模式 P2 用例 / 简易模式简易设计的 FP→TP），证明独立设计。` |
| `ERR-TEST-048` | error | TEST | 生命周期需求缺少终态守卫 TC | `需求含连接/会话/异步生命周期：测试计划必须有覆盖迟到/重复/乱序事件与终态入口守卫的对应 TC（IMP-0044/TS-21）。` |
| `ERR-TEST-049` | error | TEST | 生命周期需求不得写不适用 | `需求含连接/会话/异步生命周期，不能在「异步生命周期与终态守卫」中写「不适用」（IMP-0044/TS-21）。` |
| `ERR-TEST-050` | error | TEST | 测试报告进程清收缺结论 | `测试报告「进程清收与泄漏检查」缺少清理结果或无残留结论（IMP-0038/TS-20）。` |
| `ERR-TEST-051` | error | TEST | 风险行未关联接受升级 | `{label}包含未自动验证/人工走查/无法测量等风险条目但未关联已解决且明确接受的升级记录（ESC-xxx）：{line}。风险不得默认转嫁验收人；请先通过 req_escalate(action="resolve", acceptedItems=[...]) 由真人明确接受该项。` |
| `ERR-TEST-052` | error | TEST | 风险行升级未明确接受该项 | `{label}关联的升级 {id} 未在 resolved 时通过 acceptedItems 明确接受该项：{line}。` |
| `ERR-TEST-053` | error | TEST | 升级不存在 | `{label} 引用的升级 {id} 不存在。` |
| `ERR-TEST-054` | error | TEST | 升级尚未解决 | `{label} 引用的升级 {id} 尚未由真人解决（当前 {status}）。` |
| `ERR-TEST-055` | error | TEST | 升级未明确接受该项 | `{label} 关联的升级 {id} 未在 resolved 时通过 acceptedItems 明确接受该项；请在 req_escalate(action="resolve", acceptedItems=[...]) 中列出被接受的条目，否则不得放行：{item}` |
| `ERR-TEST-056` | error | TEST | 风险行引用的升级不存在 | `{label}引用的升级 {id} 不存在。` |
| `ERR-TEST-057` | error | TEST | 风险行引用的升级尚未解决 | `{label}引用的升级 {id} 尚未由真人解决（当前 {status}）。` |
| `ERR-DEV-001` | error | DEV | 开发报告缺少必需章节 | `缺少章节：{label}` |
| `ERR-DEV-002` | error | DEV | 开发报告章节内容为空 | `章节内容为空：{label}` |
| `ERR-DEV-003` | error | DEV | AGENTS.md 缺少必需章节 | `缺少章节：{label}` |
| `ERR-DEV-004` | error | DEV | AGENTS.md 章节内容为空 | `章节内容为空：{label}` |
| `ERR-DEV-005` | error | DEV | 开发报告缺少证据 ID | `开发报告必须引用至少一个证据 ID（EV-001）。` |
| `ERR-DEV-006` | error | DEV | 开发报告缺少构建与工具链章节 | `缺少章节：8. 构建与工具链` |
| `ERR-DEV-020` | error | DEV | 设计声明的交付文件路径非法 | `设计声明的交付文件路径非法（必须是代码目录内的相对路径）：{path}（来源 {source}/{section}）。` |
| `ERR-DEV-021` | error | DEV | 设计声明的交付文件缺失 | `设计声明的必需交付文件在代码目录缺失：{path}（来源 {source}/{section}）。请实现并提交该文件；如确认不交付，须通过 req_escalate(action="resolve", acceptedItems=["file:{path}"]) 由真人明确接受，或走变更流程更新设计文件清单，否则不得推进。` |
| `ERR-DEV-022` | error | DEV | 设计声明的交付文件为空 | `设计声明的必需交付文件在代码目录为空（0 字节）：{path}（来源 {source}/{section}）。请实现并提交该文件；如确认不交付，须通过 req_escalate(action="resolve", acceptedItems=["file:{path}"]) 由真人明确接受，或走变更流程更新设计文件清单，否则不得推进。` |
| `ERR-DEV-023` | warning | DEV | 交付文件缺失已获真人接受 | `设计声明的交付文件 {path} {status}，已由真人升级记录明确接受（{acceptText}）。` |
| `ERR-EVID-001` | error | EVID | 验证命令未配置/不可解析 | `验证命令未配置或不可解析。` |
| `ERR-CFG-001` | error | CFG | 验证命令槽位未知 | `未知验证命令槽位「{name}」；允许：{allowed}。` |
| `ERR-CFG-002` | error | CFG | 验证命令为空 | `验证命令「{name}」为空，无法解析执行。` |
| `ERR-CFG-003` | error | CFG | 验证命令包含换行/控制字符 | `验证命令「{name}」包含换行或控制字符，必须是单条可解析命令。` |
| `ERR-CFG-004` | error | CFG | 验证命令以 shell 操作符开头 | `验证命令「{name}」以 shell 操作符开头，无法解析可执行命令。` |
| `ERR-CFG-005` | error | CFG | 验证命令引号不配对 | `验证命令「{name}」引号不配对，无法解析执行。` |
| `ERR-CFG-006` | error | CFG | 验证命令缺少可执行命令名 | `验证命令「{name}」缺少可执行命令名。` |
| `ERR-CFG-007` | error | CFG | 验证命令包含未解析的 shell 展开 | `验证命令「{name}」的可执行命令名包含未解析的 shell 展开：{head}。` |
| `ERR-CFG-008` | error | CFG | 验证命令可执行工具不可解析 | `验证命令「{name}」可执行工具不存在或不可解析：{head}（请确认已在 PATH 中或改用可执行路径）。` |
| `ERR-CFG-009` | error | CFG | 没有配置任何验证命令 | `没有配置任何验证命令；请由主控调用 req_config(commands={...})。` |
| `ERR-CFG-010` | error | CFG | 缺少必需验证命令槽位 | `缺少必需验证命令槽位：{name}。请由主控调用 req_config 配置。` |
| `ERR-GIT-001` | error | GIT | git 交付产物卫生命中断 | `git 交付产物不合规：{where}禁止入库的{categoryLabel} {file}（{label}；规则 {rule}）。请执行 git rm --cached {file}（保留本地文件）并提交移除；过程/结果产物不得进入 git 历史，已进入历史的部分不自动改写，需人工裁决。` |
| `ERR-GIT-002` | error | GIT | 代码评审范围蔓延 | `代码评审范围蔓延：产品源码改动 {file} 未在设计的交付文件清单中声明（已声明 {declared} 个文件）。请移除该改动、补齐设计（走变更流程/重新设计），或由真人 req_escalate(action="resolve", acceptedItems=["scope:{file}"]) 明确接受。` |
| `ERR-GIT-003` | warning | GIT | 代码评审范围蔓延已获真人接受 | `代码评审范围蔓延已由真人接受：{file} 不在设计交付文件清单中（acceptedItems scope:{file}）。` |
| `ERR-GIT-004` | error | GIT | 无法解析评审范围 | `无法解析评审范围：{error}` |
| `ERR-GIT-010` | error | GIT | 当前分支不是需求分支 | `[ERR-GIT-010] 当前分支 {current} 不是需求分支 {expected}；请切回需求分支（或重新开始开发记录正确的分支）后再执行。` |
| `ERR-GIT-011` | error | GIT | 交付出口工作区不干净或 HEAD 与证据不一致 | `[ERR-GIT-011] {detail}` |
| `ERR-ESC-001` | error | ESC | 升级引用不存在或未 resolved | `[ERR-ESC-001] {label} 引用的升级 {id} 不存在或尚未由真人解决（当前 {status}）；请检查升级 ID 并通过 req_escalate(action="resolve", acceptedItems=[...]) 获取真人裁决。` |
| `ERR-ESC-002` | error | ESC | 缺少结构化接受项键 | `[ERR-ESC-002] {label} 缺少结构化「接受项键」：新需求必须在表列或正文行内写出被接受的精确键（如 ESC-001；接受项键：{example}，或紧凑写法 ESC-001[{example}]）；正文说明不参与判定。` |
| `ERR-ESC-003` | error | ESC | acceptedItems 含无效/空项 | `[ERR-ESC-003] acceptedItems 含无效/空项：{items}；每个接受项必须是精确键（ID 如 TC-001，命名空间/路径如 file:src/a.css、scope:src/a.js、smoke:browser，或规范化 label ≥2 字符；通配仅完整项 "*"/"全部"）。` |
| `ERR-ESC-004` | error | ESC | 引用键未被该升级接受 | `[ERR-ESC-004] {label} 引用的升级 {id} 未接受该项。期望键：{expected}；该升级已接受（acceptedItems，canonical）：{accepted}；可接受键清单：{accepted}；如需接受，请由真人裁决后由主控调用 req_escalate(action="resolve", escalationId:"{id}", decision:"<真人决定>", requirementAction:"continue", acceptedItems:["{example}"])。说明：接受项按精确键匹配（ID/路径/命名空间/label 全等；不使用正文措辞；通配仅显式 "*"/"全部"/"scope:*"）。` |
| `ERR-SMOKE-001` | error | SMOKE | smoke 日志协议不合格 | `smoke 日志协议不合格：{detail}` |
| `ERR-SMOKE-002` | error | SMOKE | 无浏览器渲染风险未获真人接受 | `{base}：缺少无头浏览器渲染/关键交互证据（SMOKE_BROWSER_OK viewport=1280x800 interaction=<动作>）；环境无浏览器时须由真人通过 req_escalate(action="resolve", acceptedItems=["smoke:browser"]) 明确接受真实渲染风险。` |
| `ERR-SMOKE-010` | error | SMOKE | 缺少页面 GET 断言 | `缺少页面 GET 断言标记 SMOKE_HTTP_OK（格式：SMOKE_HTTP_OK url=<url> status=200 mime=<mime>）。` |
| `ERR-SMOKE-011` | error | SMOKE | 页面断言语义状态不是 200 | `SMOKE_HTTP_OK 页面断言状态不是 200：{line}` |
| `ERR-SMOKE-012` | error | SMOKE | 页面断言缺少 MIME | `SMOKE_HTTP_OK 页面断言缺少 MIME：{line}` |
| `ERR-SMOKE-013` | error | SMOKE | 缺少静态资源汇总标记 | `缺少静态资源汇总标记 SMOKE_ASSETS_OK（格式：SMOKE_ASSETS_OK count=<资源数>）。` |
| `ERR-SMOKE-014` | error | SMOKE | 缺少静态资源明细标记 | `未输出任何静态资源断言明细 SMOKE_ASSET_OK（页面引用的每个静态资源都须断言 HTTP 状态/MIME/非空）。` |
| `ERR-SMOKE-015` | error | SMOKE | 资源断言状态不是 200 | `SMOKE_ASSET_OK 资源断言状态不是 200：{line}` |
| `ERR-SMOKE-016` | error | SMOKE | 资源断言缺少 MIME | `SMOKE_ASSET_OK 资源断言缺少 MIME：{line}` |
| `ERR-SMOKE-017` | error | SMOKE | 资源断言缺少非空字节数 | `SMOKE_ASSET_OK 资源断言缺少非空字节数 bytes=<n>（n>0）：{line}` |
| `ERR-SMOKE-018` | error | SMOKE | 资源汇总缺少 count | `SMOKE_ASSETS_OK 缺少 count=<n>：{line}` |
| `ERR-SMOKE-019` | error | SMOKE | 资源汇总计数不一致 | `SMOKE_ASSETS_OK count={count} 与 SMOKE_ASSET_OK 明细行数 {lines} 不一致（必须逐个断言页面引用的全部静态资源）。` |
| `ERR-SMOKE-020` | error | SMOKE | 浏览器证据视口不是 1280x800 | `SMOKE_BROWSER_OK 必须按 1280x800 视口渲染（viewport=1280x800）：{line}` |
| `ERR-SMOKE-021` | error | SMOKE | 浏览器证据缺少关键交互 | `SMOKE_BROWSER_OK 必须至少驱动一次关键交互并写明 interaction=<动作>：{line}` |
| `ERR-SMOKE-030` | error | SMOKE | 缺少 smoke 证据 | `{base}：缺少 smoke 证据。请由主控用 req_config(commands={smoke:"..."}) 配置界面冒烟命令（package.json 的 test:smoke/smoke 会自动探测），再调用 req_verify(names=["smoke"]) 产出当前代码指纹下 exit=0 的证据。` |
| `ERR-SMOKE-031` | error | SMOKE | smoke 证据退出码非 0 | `{base}：smoke 证据 {id} 退出码为 {exitCode}；修复页面/资源/交互后重新运行 req_verify(names=["smoke"])。` |
| `ERR-SMOKE-032` | error | SMOKE | smoke 证据不是当前代码指纹 | `{base}：smoke 证据 {id} 不是针对当前代码指纹；请提交后重新运行 req_verify(names=["smoke"])。` |
| `ERR-SMOKE-033` | error | SMOKE | 无法计算代码指纹 | `{base}：无法计算代码指纹：{error}` |
| `ERR-SMOKE-034` | error | SMOKE | smoke 证据日志不可读 | `{base}：smoke 证据 {id} 的日志不可读（{path}）。` |
| `ERR-SMOKE-035` | error | SMOKE | smoke 证据日志不合格 | `{base}：smoke 证据 {id} 日志不合格——{error}` |
| `ERR-STORE-001` | error | STORE | 状态锁等待超时 | `状态锁等待超时（ERR-STORE-001）：锁路径 {lockPath}。请确认持有进程未在执行长命令（长命令应在锁外执行），稍后用 req_status 重试或重新执行 req_verify/req_advance；不要手工删除 state.lock，陈旧锁会在持有者退出后自动清理。` |
| `ERR-STORE-002` | error | STORE | 状态 schema 版本不兼容或迁移失败 | `需求状态 schema 版本不兼容或迁移失败：{detail}` |
| `ERR-STORE-003` | error | STORE | 状态 revision 不一致 | `需求状态 revision 不一致（期望 {expected}，磁盘 {actual}）：请重新读取状态后再写入。` |
| `ERR-STORE-004` | error | STORE | events 归档不一致 | `events 归档不一致（ERR-STORE-004）：{detail}` |
| `ERR-STORE-005` | error | STORE | 同异步调用链重复获取状态锁 | `同异步调用链重复获取状态锁（ERR-STORE-005）：{key}。请把 loadState→修改→saveState 合并到同一个 withState/withStateLock 临界区，或把内部函数改为接收已加载的 state 参数。` |
| `ERR-STORE-010` | error | STORE | 需求状态文件损坏 | `需求状态文件损坏：{id}（{error}）` |
| `ERR-STORE-011` | error | STORE | 需求目录已存在，拒绝覆盖 | `需求目录已存在，拒绝覆盖：{id}` |
| `ERR-SEC-001` | error | SEC | 路径越界或非法 | `非法路径（ERR-SEC-001）：{candidate}。路径必须是根目录内的相对路径，不允许绝对路径、盘符/UNC、NUL、.. 或 symlink 逃逸。` |
| `ERR-EVID-005` | error | EVID | 验证期间代码/状态变化，证据已丢弃 | `验证期间代码/状态发生变化（ERR-EVID-005），本次证据已丢弃，请重新运行验证命令。` |
| `ERR-ART-001` | error | ART | req-artifact 结构块不是合法 JSON 或非对象 | `req-artifact 结构块不是合法 JSON 对象（ERR-ART-001）：{detail}` |
| `ERR-ART-002` | error | ART | 交付件含多个 req-artifact 结构块 | `交付件含 {count} 个 req-artifact 结构块（ERR-ART-002）：只能保留唯一一个。` |
| `ERR-ART-003` | error | ART | 结构块 kind 与交付件类型不符 | `req-artifact 结构块 kind=「{found}」与交付件类型「{expected}」不符（ERR-ART-003）。` |
| `ERR-ART-004` | error | ART | 结构块 schemaVersion 不受支持 | `req-artifact 结构块 schemaVersion={found} 不受支持（ERR-ART-004）：当前只支持 {expected}。` |
| `ERR-ART-005` | error | ART | 结构块 payload 缺少必填字段或形状非法 | `req-artifact 结构块 payload 形状非法（ERR-ART-005）：{detail}` |
| `ERR-ART-006` | error | ART | 结构块与 Markdown 语义不一致 | `req-artifact 结构块与 Markdown 语义不一致（ERR-ART-006）：{detail}` |
| `ERR-ART-007` | error | ART | data 与 content 语义不一致或两者都缺失 | `data 与 content 语义不一致或两者都未提供（ERR-ART-007）：{detail}` |
| `ERR-ART-008` | error | ART | structured 模式下交付件缺少 req-artifact 结构块 | `structured 模式下交付件「{kind}」缺少 req-artifact 结构块（ERR-ART-008）。` |
| `ERR-ART-009` | error | ART | 生成区被手改（生成标记语义哈希不一致） | `生成区被手改：生成标记 semanticHash 与 payload 重算结果不一致（ERR-ART-009）。` |
| `ERR-ART-010` | warning | ART | 遗留交付件未带 req-artifact 结构块 | `遗留交付件「{kind}」未带 req-artifact 结构块（ERR-ART-010）：新需求将要求结构化块。` |
| `ERR-ART-020` | error | ART | 交付件文件与状态注册不一致 | `交付件文件与状态注册不一致（ERR-ART-020）：{kind}。请重新提交该交付件（req_artifact）以恢复一致。` |
| `ERR-ART-021` | error | ART | 交付件提交阶段已变化 | `交付件提交阶段已变化（ERR-ART-021）：入口阶段 {from}，当前阶段 {to}，交付件 {kind} 在当前阶段不被接受。` |
| `ERR-REV-050` | error | REV | 核心检查项不允许 NA | `检查项 {id} 为核心项，不允许 NA（ERR-REV-050）：{item}` |
| `ERR-REV-051` | error | REV | NA 缺少理由或结构化事实依据 | `检查项 {id} 填 NA 但缺少具体理由或结构化事实依据（ERR-REV-051）：{detail}` |
| `ERR-REV-052` | error | REV | 批准时存在 required 项未 pass | `批准时以下 required 检查项未 pass（ERR-REV-052）：{ids}` |
| `ERR-REV-053` | error | REV | 评审证据不可核查 | `检查项 {id} 缺少可核查证据（ERR-REV-053）：请引用文件、章节、行号、实体 ID 或指纹。` |
| `ERR-REV-054` | error | REV | 高风险零发现缺少反证说明 | `批准且零发现时缺少高风险反证说明（ERR-REV-054）：{detail}` |
| `ERR-REV-055` | error | REV | 结构化适用性事实缺失或与当前交付件不一致 | `结构化适用性事实缺失或与当前交付件不一致（ERR-REV-055）：{detail}` |
| `ERR-REV-056` | error | REV | 按结构化事实该项必需，不允许 NA | `按当前结构化事实检查项 {id} 为必需，不允许 NA（ERR-REV-056）：{detail}` |
| `ERR-REV-057` | error | REV | 提交自报的适用性事实与重算结果不一致 | `提交自报的适用性依据与插件重算的事实不一致（ERR-REV-057）：{detail}` |
| `ERR-REV-061` | error | REV | 评审提交期间阶段/材料变化 | `评审提交期间阶段或材料发生变化（ERR-REV-061）：请重新取材料后提交。` |
| `ERR-NFR-030` | error | NFR | NFR-ID 缺失/非法/重复 | `NFR-ID 缺失/非法/重复（ERR-NFR-030）：{detail}` |
| `ERR-NFR-031` | error | NFR | NFR 指标表缺少 NFR-ID 列 | `NFR 指标表缺少 NFR-ID 列（ERR-NFR-031）：新需求必须为每个 NFR 指标分配 NFR-NNN，例如 {example}。` |
| `ERR-NFR-032` | error | NFR | 同类别重复 NFR 指标名 | `同类别存在重复 NFR 指标名（ERR-NFR-032）：{detail}` |
| `ERR-NFR-033` | error | NFR | NFR-ID 复用/类别变更/已退役 ID 重现 | `NFR-ID 复用/类别变更/已退役 ID 重现（ERR-NFR-033）：{detail}` |
| `ERR-NFR-034` | error | NFR | NFR 缺少设计响应/实现细化，或删除指标未走 CR | `NFR 追踪不完整（ERR-NFR-034）：{detail}` |
| `ERR-NFR-035` | error | NFR | 引用了不存在的 NFR-ID | `引用了不存在的 NFR-ID（ERR-NFR-035）：{detail}` |
| `ERR-CHG-001` | error | CHG | 变更分类规则摘要变化，旧证据需复核 | `变更分类规则摘要已变化（ERR-CHG-001）：{detail}` |
| `ERR-CHG-003` | error | CHG | 拒绝以需求级接受项把行为类路径降级为文档类 | `拒绝以需求级接受项把行为类路径降级为文档类（ERR-CHG-003）：{detail}` |
| `ERR-CHG-004` | error | CHG | slots 模式证据缺少槽位指纹 | `slots 模式证据缺少槽位指纹（ERR-CHG-004）：{detail}` |
| `ERR-PROTO-001` | error | PROTO | 协议定义缺失/非法（注册表或生成物） | `协议定义缺失或非法（ERR-PROTO-001）：{detail}` |
| `ERR-PROTO-002` | error | PROTO | 协议示例与校验器行为不一致（drift） | `协议示例与校验器行为不一致（ERR-PROTO-002）：{detail}` |
| `ERR-PROTO-003` | error | PROTO | 协议/协议版本不支持或已废弃 | `协议/协议版本不支持或已废弃（ERR-PROTO-003）：{detail}` |
| `ERR-PROTO-004` | error | PROTO | 预检请求非法（未知协议/未知交付件/输入缺失） | `预检请求非法（ERR-PROTO-004）：{detail}` |
| `ERR-PROTO-005` | error | PROTO | 预检结果与提交/门禁结果不一致（内部不变量） | `预检结果与提交/门禁结果不一致（ERR-PROTO-005）：{detail}` |
| `ERR-PROTO-010` | error | PROTO | 必需章节多重匹配/歧义 | `必需章节存在多重匹配/歧义（ERR-PROTO-010）：{detail}` |
| `ERR-PROTO-011` | error | PROTO | 标题层级/编号无法识别或疑似不匹配 | `标题层级/编号无法识别（ERR-PROTO-011）：{detail}` |
| `ERR-PROTO-020` | error | PROTO | 文件清单简写基目录歧义 | `文件清单简写基目录歧义（ERR-PROTO-020）：{detail}` |
| `ERR-PROTO-021` | error | PROTO | 文件清单目录/通配项无匹配 | `文件清单目录/通配项无匹配（ERR-PROTO-021）：{detail}` |
| `ERR-PROTO-030` | error | PROTO | 验证命令文法不可解析 | `验证命令文法不可解析（ERR-PROTO-030）：{detail}` |
| `ERR-DES-001` | error | DES | MOD 字段缺失/占位或对应 FP 无效 | `[ERR-DES-001] MOD 字段缺失/占位或对应 FP 无效：{detail}` |
| `ERR-DES-002` | error | DES | IF 字段缺失/占位（签名/入参/出参/可见性/调用方式/消费端等） | `[ERR-DES-002] IF 字段缺失/占位：{detail}` |
| `ERR-DES-003` | error | DES | WB 字段缺失/占位/无反证条件 | `[ERR-DES-003] 白盒测试用例字段缺失/占位/缺反证条件：{detail}` |
| `ERR-DES-004` | error | DES | DTC 字段缺失/占位/无反证条件 | `[ERR-DES-004] 功能测试用例字段缺失/占位/缺反证条件：{detail}` |
| `ERR-DES-005` | error | DES | 通用非空字段占位/空泛/模板残留 | `[ERR-DES-005] 字段为占位/空泛/模板残留：{detail}` |
| `ERR-DES-006` | error | DES | 设计交付文件路径非法/越界/占位 | `设计交付文件路径非法/越界/占位（ERR-DES-006）：{detail}` |
| `ERR-DES-007` | error | DES | 设计交付文件路径类型冲突 | `设计交付文件路径类型冲突（ERR-DES-007）：{detail}` |
| `ERR-DES-010` | error | DES | 开放问题表结构非法（缺列/缺 ID/缺状态） | `[ERR-DES-010] 开放问题表结构非法：{detail}` |
| `ERR-DES-011` | error | DES | 开放问题未解决或关联 Q/ESC 未决 | `[ERR-DES-011] 开放问题未解决或关联 Q/ESC 未决：{detail}` |
| `ERR-DES-012` | error | DES | 开放问题关联无效、缺理由、与约束继承表矛盾 | `[ERR-DES-012] 开放问题关联无效/缺理由/与约束继承矛盾：{detail}` |
| `ERR-DES-020` | error | DES | 设计引用 kind 错误（IF→非 MOD、FIELD→非 IF、UI→非 FIELD/FRAME 等） | `[ERR-DES-020] 设计引用 kind 错误：{detail}` |
| `ERR-DES-021` | error | DES | 父引用缺失/孤儿引用 | `[ERR-DES-021] 父引用缺失/孤儿引用：{detail}` |
| `ERR-DES-022` | error | DES | 父子引用环（DAG 检查） | `[ERR-DES-022] 父子引用环：{detail}` |
| `ERR-DES-023` | error | DES | 契约端点为空/占位或引用不存在 | `[ERR-DES-023] 契约端点为空/占位或引用不存在：{detail}` |
| `ERR-DES-024` | error | DES | 错误码作用域非法/冲突/未声明引用 | `[ERR-DES-024] 错误码作用域/冲突/未声明引用非法：{detail}` |
| `ERR-DES-025` | error | DES | 错误分支未映射 WB/DTC 或映射类型错误 | `[ERR-DES-025] 错误分支未映射 WB/DTC 或映射类型错误：{detail}` |
| `ERR-DES-026` | error | DES | 兼容/迁移/配置结构缺失、应适用未适用或与 IF 兼容策略冲突 | `[ERR-DES-026] 兼容/迁移/配置结构缺失、应适用未适用或与 IF 兼容策略冲突：{detail}` |
| `ERR-DES-030` | error | DES | 状态/事件引用未声明 | `[ERR-DES-030] 状态/事件引用未声明：{detail}` |
| `ERR-DES-031` | error | DES | 重复或非确定的 (current,event) 迁移 | `[ERR-DES-031] 重复或非确定的 (current,event) 迁移：{detail}` |
| `ERR-DES-032` | error | DES | 无终态/不可达状态/死路（无法到达终态） | `[ERR-DES-032] 无终态/不可达状态/死路：{detail}` |
| `ERR-DES-033` | error | DES | 非法离开终态或终态迟到事件无无操作声明 | `[ERR-DES-033] 非法离开终态或终态迟到事件无无操作声明：{detail}` |
| `ERR-DES-034` | error | DES | P1/P2 状态迁移不一致、补充迁移非法 | `[ERR-DES-034] P1/P2 状态迁移不一致或补充迁移非法：{detail}` |
| `ERR-DES-035` | error | DES | 守卫/动作/处理/副作用为空且无理由 | `[ERR-DES-035] 守卫/动作/处理/副作用为空且无理由：{detail}` |
| `ERR-DES-040` | error | DES | 风险/DFX 结构缺失、空壳或不适用无理由 | `[ERR-DES-040] 风险/DFX 结构缺失、空壳或不适用无理由：{detail}` |
| `ERR-DES-041` | error | DES | NFR 设计响应未绑定 NFR-ID/实现位置/测量 | `[ERR-DES-041] NFR 设计响应未绑定 NFR-ID/实现位置/测量：{detail}` |
| `ERR-DES-042` | error | DES | 详细流程缺主流程/异常或边界场景或字段不全 | `[ERR-DES-042] 详细流程缺主流程/异常或边界场景或字段不全：{detail}` |
| `ERR-DES-043` | error | DES | 现状/复用分析无结构化引用表 | `[ERR-DES-043] 现状/复用分析缺少结构化引用表：{detail}` |
| `ERR-DES-044` | error | DES | 引用的现有文件不存在 | `[ERR-DES-044] 引用的现有文件不存在：{detail}` |
| `ERR-DES-045` | error | DES | 引用符号/入口不存在（解析器可用） | `[ERR-DES-045] 引用符号/入口不存在：{detail}` |
| `ERR-DES-046` | error | DES | new/existing 分类矛盾（声明新建但文件已存在等） | `[ERR-DES-046] new/existing 分类矛盾：{detail}` |
| `ERR-DES-047` | error | DES | 调用/影响关系未验证且无降级记录 | `[ERR-DES-047] 调用/影响关系未验证且无降级记录：{detail}` |
| `ERR-DES-050` | error | DES | DesignGraph 与 Markdown/结构化 payload 不一致或派生失败 | `[ERR-DES-050] DesignGraph 与设计件不一致或派生失败：{detail}` |
| `ERR-DES-051` | error | DES | 删除节点仍有下游引用/未展示下游影响 | `[ERR-DES-051] 删除节点仍有下游引用或未展示下游影响：{detail}` |
| `ERR-DES-052` | error | DES | 上游设计哈希过期或设计产物被手改未提交 | `[ERR-DES-052] 上游设计哈希过期或设计产物被手改未提交：{detail}` |
| `ERR-DES-060` | error | DES | 无独立 WB 豁免理由缺失/不合规或结构判定为高风险模块 | `[ERR-DES-060] 无独立 WB 豁免不合规或模块结构判定为高风险：{detail}` |
| `ERR-IMPL-001` | error | IMPL | 设计声明了文件清单但无可解析的合法文件 | `设计声明了文件清单但无可解析的合法文件（ERR-IMPL-001）：{detail}` |
| `ERR-IMPL-002` | error | IMPL | MOD 入口/导出未声明、未找到或格式非法 | `[ERR-IMPL-002] MOD 入口/导出未声明、未找到或格式非法：{detail}` |
| `ERR-IMPL-003` | error | IMPL | IF 符号/签名未实现或与设计不一致 | `[ERR-IMPL-003] IF 符号/签名未实现或与设计不一致：{detail}` |
| `ERR-IMPL-004` | error | IMPL | 错误分支未实现或缺少负向证据 | `[ERR-IMPL-004] 错误分支未实现或缺少负向证据：{detail}` |
| `ERR-EXEC-001` | error | EXEC | 可执行工具未解析（含已尝试路径/候选/修复示例） | `[ERR-EXEC-001] 验证命令「{name}」可执行工具未解析：{head}（可执行工具不存在或不可解析；请确认已在 PATH 中或改用可执行路径）。` |
| `ERR-EXEC-002` | error | EXEC | 包装器本体未解析 | `[ERR-EXEC-002] 验证命令「{name}」的包装器本体未解析：{wrapper}（可执行工具不存在或不可解析；请确认已在 PATH 中或改用可执行路径）。` |
| `ERR-EXEC-003` | error | EXEC | 包装器内本地脚本不存在 | `[ERR-EXEC-003] 验证命令「{name}」的本地脚本不存在：{target}（相对代码目录 {cwd}）。` |
| `ERR-EXEC-004` | error | EXEC | package.json script 不存在 | `[ERR-EXEC-004] 验证命令「{name}」引用的 package.json script 不存在：{script}；可用 scripts：{available}。` |
| `ERR-EXEC-005` | error | EXEC | shell/应用别名不可用或平台不支持 | `[ERR-EXEC-005] 验证命令「{name}」的 shell/应用别名不可用或平台不支持：{detail}。` |
| `ERR-EXEC-010` | error | EXEC | 探针失败（无法 spawn/不可执行） | `[ERR-EXEC-010] 命令探针失败（无法 spawn/不可执行）：{detail}。` |
| `ERR-EXEC-011` | warning | EXEC | 探针超时/工具不支持版本参数（best-effort） | `[ERR-EXEC-011] 命令探针为 best-effort（超时或工具不支持版本参数）：{detail}。` |
| `ERR-EXEC-020` | warning | EXEC | 配置命令/脚本硬编码具体 shell 路径 | `[ERR-EXEC-020] 配置命令或生成脚本硬编码了具体 shell 可执行路径（{path}）；建议改用可解析别名（pwsh/powershell）或 Node 入口/独立脚本（node build/...），通过 ComSpec/SHELL 探测跨平台入口。` |
| `ERR-CLAR-050` | error | CLAR | 冻结后问题集发生变化未重新冻结或未登记处置 | `问题集在范围冻结后发生变化（questionsRevision 不一致或存在未处置问题）；请更新澄清件后重新冻结范围，或登记 no-impact 处置。` |
| `ERR-CLAR-051` | error | CLAR | 问题处置缺失或非法 | `问题处置缺失或非法（incorporated 需 dispositionRefs；no-impact 需 ≥10 字符理由与确认人；superseded 需指出替代 Q-ID）。` |
| `ERR-CLAR-062` | error | CLAR | 范围绑定与当前可行性/条件/问题版本不一致 | `范围冻结绑定的 feasibilityHash/conditionsHash/questionsRevision 与当前内容不一致；请重新冻结范围并重新评审。` |
| `ERR-CLAR-063` | error | CLAR | 不可行或条件未重新接受 | `当前可行性结论为不可行，或有条件可行的前置条件已变化且未重新接受；阻断推进。` |
| `ERR-CLAR-076` | error | CLAR | 基线需求重复 REQ ID | `功能需求 {id} 重复出现（首次第 {first} 行，重复第 {duplicate} 行）；同一 REQ ID 不得在多张基线表/多行重复声明。` |
| `ERR-CLAR-077` | error | CLAR | 设计注册表解析/校验错误 | `设计注册表解析/校验错误：{message}` |
| `ERR-CLAR-060` | error | CLAR | 冻结时 ClarificationPacket 编译失败 | `[ERR-CLAR-060] 冻结时 ClarificationPacket 编译失败：{detail}` |
| `ERR-CLAR-061` | error | CLAR | 下游消费的 packetVersion/semanticHash 不是当前活动版本 | `[ERR-CLAR-061] 下游消费的 packetVersion/semanticHash 不是当前活动版本：{detail}` |
| `ERR-CLAR-064` | error | CLAR | 已答问题未编译进澄清包且 disposition≠no-impact | `[ERR-CLAR-064] 已答问题未编译进澄清包或处置不完整：{detail}` |
| `ERR-CLAR-065` | error | CLAR | 结构化 packet 语义模型缺失/解析失败 | `[ERR-CLAR-065] 结构化 packet 语义模型缺失或解析失败：{detail}` |
| `ERR-CLAR-066` | error | CLAR | 自报 wording 与结构化语义 diff 不一致，已自动升级 semantic | `[ERR-CLAR-066] 自报 wording 与结构化语义 diff 不一致，已自动升级为 semantic：{detail}` |
| `ERR-CLAR-067` | error | CLAR | 变更分类/失效矩阵出现第二套判断 | `[ERR-CLAR-067] 变更分类/失效矩阵出现第二套判断：{detail}` |
| `ERR-CLAR-071` | error | CLAR | 可行性结论非严格枚举/无法判定 | `[ERR-CLAR-071] 可行性结论必须使用严格枚举字段（feasible/conditional/not_feasible）。` |
| `ERR-CLAR-072` | error | CLAR | 可行性依据/风险与应对为空或占位 | `[ERR-CLAR-072] 可行性「依据」「风险与应对」必须包含实质内容与可核查要素：{detail}` |
| `ERR-CLAR-073` | error | CLAR | 有条件可行的前置条件缺完成标准或确认 | `[ERR-CLAR-073] 有条件可行的每条前置条件必须包含可验证完成标准与确认记录：{detail}` |
| `ERR-CLAR-074` | error | CLAR | 澄清角度/逐角度不做项缺行、无结论或占位 | `[ERR-CLAR-074] 澄清角度/逐角度不做项缺行、无结论、占位或过短：{detail}` |
| `ERR-CLAR-075` | error | CLAR | 验收口径缺来源/凭证或作者推导未获评审接受 | `[ERR-CLAR-075] 验收口径缺少来源/来源凭证，或作者推导未获评审接受：{detail}` |
| `ERR-CLAR-078` | error | CLAR | 风险派生范围覆盖缺失（相关维度只写不适用/占位） | `[ERR-CLAR-078] 与需求相关的维度只写「不适用」/占位，缺少实质结论：{detail}` |
| `ERR-REV-060` | error | REV | 提交时重建材料 digest 与投递记录不一致 | `[ERR-REV-060] 材料在取页后已变化（digest 不一致）：请重新调用 req_review_input 从 part 0 取最新材料后再提交。` |
| `ERR-REV-062` | error | REV | 分页投递记录缺少材料版本/版本与当前不一致 | `[ERR-REV-062] 分页投递记录缺少材料版本或与当前不一致：请重新取材料。` |
| `ERR-CONF-001` | error | CONF | 缺少必须的确认记录 | `[ERR-CONF-001] 缺少必须的确认记录：{detail}` |
| `ERR-CONF-002` | error | CONF | 插件签发 confirmationId 校验失败或客户端伪造 | `[ERR-CONF-002] confirmationId 校验失败：{detail}` |
| `ERR-CONF-003` | error | CONF | 高风险动作/接受未获得插件发起 UI 确认 | `[ERR-CONF-003] 高风险动作/接受未获得插件发起的 UI 确认：{detail}` |
| `ERR-CONF-004` | error | CONF | requireHost=true 但 Host userQuestions 不可用 | `[ERR-CONF-004] requireHost=true 但 Host userQuestions 不可用：{detail}` |
| `ERR-CONF-005` | error | CONF | 确认记录与目标绑定不一致 | `[ERR-CONF-005] 确认记录与目标绑定不一致：{detail}` |
| `ERR-CONF-006` | error | CONF | 确认人/确认时间缺失或占位 | `[ERR-CONF-006] 确认人/确认时间缺失或占位：{detail}` |
| `ERR-CONF-007` | error | CONF | 插件发起的 UI 问答失败 | `[ERR-CONF-007] 插件发起的 UI 问答失败：{detail}` |
| `ERR-GA-001` | error | GA | failed_recorded 缺少真实 analyst 尝试或错误详情 | `[ERR-GA-001] failed_recorded 缺少真实 analyst 尝试记录或具体错误详情：{detail}` |
| `ERR-GA-002` | error | GA | 空改进项提交缺少 rationale/素材摘要 | `[ERR-GA-002] 空改进项提交缺少 rationale 或素材摘要绑定：{detail}` |
| `ERR-GA-003` | error | GA | GA 文档缺少 gaAnalysis 状态/尝试/错误/残余风险 | `[ERR-GA-003] GA 文档缺少 gaAnalysis 状态/尝试/错误/残余风险/fallback 标注：{detail}` |
| `ERR-GA-004` | error | GA | ga_analysis 状态/尝试/失败详情与记录矛盾 | `[ERR-GA-004] ga_analysis 状态/尝试/失败详情与记录矛盾：{detail}` |
| `ERR-ART-022` | error | ART | AGENTS.md 覆盖冲突：人工修改未确认 | `AGENTS.md 插件管理区存在人工修改且新提交未包含这些修改；请把人工内容移入用户区，或显式 overwrite="replace" 覆盖。` |
| `ERR-HOT-001` | error | HOT | 热修缺少最小入口包或授权 | `热修缺少最小入口包（hotfix-note/授权/复现/回滚/验证策略）：{message}` |
| `ERR-DEF-020` | error | DEF | blocker/争议缺陷缺少第二判断 | `缺陷 {id} 为 blocker 或存在争议：tester verify/reject 前需要第二判断（resolved ESC 接受项精确含 defect:{id}，含 :verify/:reject 变体）。` |
| `ERR-DEF-021` | error | DEF | 缺陷争议/第二判断记录非法 | `缺陷争议或第二判断记录非法：{message}` |
| `ERR-ROLE-001` | error | ROLE | 未知/未授权 preset 拒绝访问需求工具 | `当前 preset 不属于需求流程角色，也未列入 leadPresets；拒绝访问需求工具（fail-closed）。` |
| `ERR-BASE-001` | error | BASE | 基线后置声明非法 | `基线后置声明非法：{message}` |
| `ERR-BASE-002` | error | BASE | 基线后置目标最终仍未创建 | `基线后置目标未创建：{message}` |
| `ERR-BASE-003` | error | BASE | 基线后置目标已创建但无当前指纹通过证据 | `基线后置目标已创建但缺少当前指纹通过证据：{message}` |
| `ERR-BASE-004` | error | BASE | targeted 不接受基线后置声明 | `targeted 不接受基线后置声明（不进入基线，走缺陷局部回归 req_verify(scope="targeted")）。` |
| `ERR-IGN-001` | error | IGN | 忽略规则初始化写入失败 | `忽略规则初始化写入失败：{message}` |
| `ERR-IGN-002` | error | IGN | 忽略规则迁移未确认或权限不足 | `忽略规则迁移需要 lead 显式 apply=true 且 confirm=true；未确认时拒绝任何写入。` |
| `ERR-IGN-003` | error | IGN | 全仓索引仍有禁止入库产物 | `全仓索引仍有禁止入库产物：{message}` |
| `ERR-STORE-012` | warning | STORE | 持久计数器低于历史最大值（已修正，不回退） | `持久计数器低于历史最大编号（{kind}：counter={counter}，max={max}）；已按最大值修正，不回退、不复用。` |
| `ERR-TEST-060` | error | TEST | 设计测试点目录（TDP）生成失败 | `[ERR-TEST-060] 设计测试点目录（TDP）生成失败：{detail}` |
| `ERR-TEST-061` | error | TEST | enforced 测试计划缺少必需列/设计依据 | `[ERR-TEST-061] enforced 测试计划缺少必需列/设计依据：{detail}` |
| `ERR-TEST-062` | error | TEST | TC 未映射 TDP / TDP 覆盖缺口 / 孤儿引用 / 通配符 | `[ERR-TEST-062] TDP 映射错误：{detail}` |
| `ERR-TEST-063` | error | TEST | 一条 TC 无区分地覆盖多个 TDP 或复制空泛 TC | `[ERR-TEST-063] 空泛覆盖/复制 TC：{detail}` |
| `ERR-TEST-064` | error | TEST | oracle 占位/空泛/缺可观察锚点/负向缺失败信号/证据模式非法 | `[ERR-TEST-064] oracle 校验失败：{detail}` |
| `ERR-TEST-065` | error | TEST | 测试计划设计依据摘要缺失或与投递/catalog 不一致 | `[ERR-TEST-065] 测试计划设计依据不一致：{detail}` |
| `ERR-TEST-066` | error | TEST | 测试计划冻结字段缺失/不一致或尚未冻结 | `[ERR-TEST-066] 测试计划冻结状态不满足：{detail}` |
| `ERR-TEST-067` | error | TEST | 测试计划冻结后被修改 | `[ERR-TEST-067] 测试计划冻结后被修改：{detail}` |
| `ERR-TEST-068` | error | TEST | 设计材料/TDP 与冻结时不一致（设计已变化需重新计划） | `[ERR-TEST-068] 设计材料/TDP 与冻结时不一致：{detail}` |
| `ERR-TEST-069` | error | TEST | 实现补充用例 SUP-NNN 违规 | `[ERR-TEST-069] 实现补充用例 SUP 违规：{detail}` |
| `ERR-TEST-070` | error | TEST | 测试报告最终结论非严格枚举或与结构化判定不一致 | `[ERR-TEST-070] 测试报告最终结论不符合严格枚举或与结构化判定不一致：{detail}` |
| `ERR-TEST-071` | error | TEST | req_test_design 越权/阶段不允许/原因缺失/fallback 无精确接受 | `[ERR-TEST-071] req_test_design 操作被拒绝：{detail}` |
| `ERR-TEST-072` | error | TEST | 隔离 assignment 身份/阶段/会话不匹配或 live Agent 不存在 | `[ERR-TEST-072] 隔离 assignment 身份/阶段/会话不匹配：{detail}` |
| `ERR-TEST-073` | error | TEST | 隔离能力不可用或无法校验（fail-closed） | `[ERR-TEST-073] 隔离能力不可用或无法校验（fail-closed）：{detail}` |
| `ERR-TEST-074` | error | TEST | assignment 生命周期违规（重复 open/未知 assignment/释放失败） | `[ERR-TEST-074] assignment 生命周期违规：{detail}` |
| `ERR-TEST-075` | error | TEST | 非 design-isolation assignment 提交/修改 test-plan 或材料未取完 | `[ERR-TEST-075] 非 design-isolation assignment 提交 test-plan 或材料未取完：{detail}` |
| `ERR-EVID-020` | error | EVID | 冻结 TC 的 EV 不存在/baseline/exit≠0/指纹非当前/kind 不合法 | `[ERR-EVID-020] 冻结 TC 的证据无效：{detail}` |
| `ERR-EVID-021` | error | EVID | EV 无法映射到 TC（无结构化匹配且无人工映射说明） | `[ERR-EVID-021] 证据无法映射到 TC：{detail}` |
| `ERR-EVID-022` | error | EVID | EV 映射矛盾（结构化结果失败/跳过但报告称通过） | `[ERR-EVID-022] 证据映射矛盾：{detail}` |
| `ERR-EVID-023` | error | EVID | 测试代码 TC-ID 映射缺失/孤儿/一测试多 TC/扫描截断 | `[ERR-EVID-023] 测试代码 TC-ID 映射错误：{detail}` |
| `ERR-REV-020` | error | REV | req_test_basis 分页参数非法或材料已过期 | `[ERR-REV-020] req_test_basis 分页参数非法或材料已过期：{detail}` |
| `ERR-REV-021` | error | REV | req_test_basis 角色/阶段/assignment 越权 | `[ERR-REV-021] req_test_basis 越权：{detail}` |
| `ERR-REV-030` | error | REV | 非评审阶段/非必需评审人提交 NFR 挑战或确认字段 | `[ERR-REV-030] 仅 clarification_review/simple_review 的必需评审人可提交 NFR 挑战/确认：{detail}` |
| `ERR-REV-031` | error | REV | 评审批准时 NFR 适用性结论未成立 | `[ERR-REV-031] NFR 适用性结论未成立，不能批准：{detail}` |
| `ERR-NFR-001` | error | NFR | enforced 下缺 NFR 适用性审查表/表列缺失/旧格式 | `[ERR-NFR-001] enforced 下缺少 NFR 适用性审查表（16 类）或表列缺失/旧格式：{detail}` |
| `ERR-NFR-002` | error | NFR | 16 类不齐全/重复/未知类别 | `[ERR-NFR-002] NFR 适用性审查表 16 类不齐全/重复/未知类别：{detail}` |
| `ERR-NFR-003` | error | NFR | 适用性取值非法 | `[ERR-NFR-003] NFR 适用性取值非法（必须为 适用/不适用）：{detail}` |
| `ERR-NFR-004` | error | NFR | 不适用行缺影响面/依据/反证或占位/过短 | `[ERR-NFR-004] NFR 不适用行缺影响面/依据/反证或为占位/空泛/过短：{detail}` |
| `ERR-NFR-005` | error | NFR | 依据引用缺失或不可核查 | `[ERR-NFR-005] NFR 依据引用缺失或不可核查：{detail}` |
| `ERR-NFR-006` | error | NFR | 适用行与指标表矛盾/零适用却列指标 | `[ERR-NFR-006] NFR 适用行与指标表矛盾（适用行缺指标/不适用行有指标/零适用却列指标）：{detail}` |
| `ERR-NFR-007` | error | NFR | 适用行缺优先级/非法优先级/不适用行填优先级/未确认阈值与级别 | `[ERR-NFR-007] NFR 优先级/阈值确认不合规：{detail}` |
| `ERR-NFR-008` | error | NFR | 预检命中却判不适用且未给机制级理由 | `[ERR-NFR-008] 需求特征预检命中但判不适用且未给机制级理由：{detail}` |
| `ERR-NFR-009` | error | NFR | 零适用结论不成立（挑战未覆盖 16 类/有 overturned/未显式确认） | `[ERR-NFR-009] 零适用 NFR 结论不成立：{detail}` |
| `ERR-NFR-010` | error | NFR | NFR 挑战记录非法/不完整 | `[ERR-NFR-010] NFR 挑战记录非法/不完整：{detail}` |
| `ERR-NFR-011` | error | NFR | NFR 适用性记录绑定失效 | `[ERR-NFR-011] NFR 适用性记录已失效（绑定哈希/版本/模式不一致）：{detail}` |
| `ERR-NFR-012` | error | NFR | 设计与 NFR 适用性结论不一致 | `[ERR-NFR-012] 设计与 NFR 适用性结论不一致：{detail}` |
| `ERR-NFR-013` | error | NFR | 测试计划/报告与 NFR 适用性结论不符 | `[ERR-NFR-013] 测试计划/报告与 NFR 适用性结论不符：{detail}` |
| `ERR-NFR-014` | error | NFR | 预检新命中导致已确认 NFR 结论失效 | `[ERR-NFR-014] 预检新命中导致已确认 NFR 结论失效，请走 CR 重新确认：{detail}` |
| `ERR-NFR-015` | error | NFR | 试点/抽样配置非法或未批准 | `[ERR-NFR-015] 试点/抽样配置非法或报告未获批准：{detail}` |
| `ERR-NFR-016` | error | NFR | sampled 档案抽样/确认覆盖不足 | `[ERR-NFR-016] sampled 档案抽样/确认覆盖不足：{detail}` |
| `ERR-NFR-017` | error | NFR | 成本评估报告缺失/未获独立评审与真人确认 | `[ERR-NFR-017] 成本评估报告缺失/未获独立评审与真人确认：{detail}` |
| `ERR-CFG-020` | error | CFG | 配置值非法（testDesignIsolation/nfrApplicability 等） | `[ERR-CFG-020] 配置值非法：{detail}` |
| `ERR-EVID-030` | error | EVID | 缺少满足阶段/用途的当前有效证据 | `[ERR-EVID-030] 缺少满足条件的有效证据：{detail}` |
| `ERR-EVID-031` | error | EVID | 证据用途/kind 不匹配或借用 build/functional EV | `[ERR-EVID-031] 证据用途不匹配（借用 build/functional EV 不允许）：{detail}` |
| `ERR-EVID-032` | error | EVID | 证据为 baseline/失败/旧指纹/dirty/最新尝试失败 | `[ERR-EVID-032] 证据为基线/失败/旧指纹/dirty/最新尝试失败：{detail}` |
| `ERR-EVID-033` | error | EVID | functional 聚合 build/unit 证明无效 | `[ERR-EVID-033] functional 聚合 build/unit 缺少结构化 phases 证明：{detail}` |
| `ERR-EVID-034` | error | EVID | red-green 修复前证据缺失/无效/未复现失败 | `[ERR-EVID-034] red-green 修复前证据缺失/无效：{detail}` |
| `ERR-EVID-035` | error | EVID | red-green 修复后未命中同一复现 TC/测试被删除或绕过 | `[ERR-EVID-035] red-green 修复后未命中同一复现 TC/测试被绕过：{detail}` |
| `ERR-EVID-036` | error | EVID | 执行上下文/runBy/dirty 来源信息缺失或与入口不符 | `[ERR-EVID-036] 执行上下文/runBy 来源缺失或不符：{detail}` |
| `ERR-EVID-037` | error | EVID | 重跑尝试未分类/隐藏失败证据/丢弃尝试（禁止 best-of-N） | `[ERR-EVID-037] 重跑尝试未分类/丢弃失败证据：{detail}` |
| `ERR-EVID-040` | error | EVID | 证据设计版本绑定缺失或旧设计版本未登记复用 | `[ERR-EVID-040] 证据设计版本绑定缺失或旧设计版本未登记复用：{detail}` |
| `ERR-EVID-041` | error | EVID | 证据复用记录无效（不存在/失败/旧指纹/缺覆盖或依据） | `[ERR-EVID-041] 证据复用记录无效：{detail}` |
| `ERR-EVID-052` | error | EVID | 证据实现输入不是当前开发轮次或实现输入已关闭 | `[ERR-EVID-052] 证据实现输入不是当前开发轮次：{detail}` |
| `ERR-NFR-020` | error | NFR | 缺少适用 NFR 报告行或证据 ID | `[ERR-NFR-020] 缺少适用 NFR 结果行或证据 ID：{detail}` |
| `ERR-NFR-021` | error | NFR | nfr 证据为 baseline/失败/旧指纹/非 nfr 用途 | `[ERR-NFR-021] nfr 证据为基线/失败/旧指纹/非 nfr 用途：{detail}` |
| `ERR-NFR-022` | error | NFR | nfr 证据 nfrId 与报告行/适用集不一致 | `[ERR-NFR-022] nfr 证据 nfrId 与报告行/适用集不一致：{detail}` |
| `ERR-NFR-023` | error | NFR | 缺实测值摘要/超阈值/独立复算失败 | `[ERR-NFR-023] 缺少实测值摘要或独立复算失败：{detail}` |
| `ERR-NFR-024` | error | NFR | environmentHash/planHash 过旧或原始样本缺失/哈希不符 | `[ERR-NFR-024] environmentHash/planHash 过旧或原始样本校验失败：{detail}` |
| `ERR-NFR-025` | error | NFR | 自述 verdict 与独立复算/报告摘要矛盾 | `[ERR-NFR-025] 自述 verdict/报告摘要与独立复算矛盾：{detail}` |
| `ERR-NFR-026` | error | NFR | 报告 NFR 表头/行格式不符合当前模式 | `[ERR-NFR-026] 报告 NFR 表头/行格式不符合当前模式：{detail}` |
| `ERR-NFR-027` | error | NFR | NFR 结论否定/缺失/非严格枚举 | `[ERR-NFR-027] NFR 结论否定/缺失/非严格枚举：{detail}` |
| `ERR-NFR-028` | error | NFR | manual/review NFR 缺评审记录或真人精确接受 | `[ERR-NFR-028] manual/review NFR 缺评审记录或真人精确接受：{detail}` |
| `ERR-NFR-029` | error | NFR | release-blocker/required 缺有效证据且无允许的真人接受 | `[ERR-NFR-029] release-blocker/required 缺有效证据且无允许的真人接受：{detail}` |
| `ERR-NFR-040` | error | NFR | H4 测量方案必备字段缺失/占位/优先级裁剪不合规 | `[ERR-NFR-040] 测量方案必备字段缺失/占位：{detail}` |
| `ERR-NFR-041` | error | NFR | 性能/容量/资源类缺负载/环境/样本/聚合/预热口径 | `[ERR-NFR-041] 性能/容量/资源类缺负载/环境/样本/聚合/预热口径：{detail}` |
| `ERR-NFR-042` | error | NFR | 可靠性类缺故障注入/恢复目标/数据完整性判定 | `[ERR-NFR-042] 可靠性类缺故障注入/恢复目标/数据完整性：{detail}` |
| `ERR-NFR-043` | error | NFR | 安全/隐私/合规类缺负面反证或人工合规接受 | `[ERR-NFR-043] 安全/隐私/合规类缺负面反证或人工接受：{detail}` |
| `ERR-NFR-044` | error | NFR | 执行映射无效（TC/槽位/工具/证据模式） | `[ERR-NFR-044] NFR 执行映射无效：{detail}` |
| `ERR-NFR-045` | error | NFR | NFR 测量 JSON 形态/schema 非法 | `[ERR-NFR-045] NFR 测量 JSON 非法：{detail}` |
| `ERR-NFR-046` | error | NFR | threshold 操作符/单位/值与计划不一致或不支持 | `[ERR-NFR-046] 阈值与计划不一致或不支持：{detail}` |
| `ERR-NFR-047` | error | NFR | 独立复算不达标（含 exit=0 但超阈值） | `[ERR-NFR-047] NFR 独立复算不达标：{detail}` |
| `ERR-NFR-048` | error | NFR | sampleCount/aggregate 低于规则或原始样本校验失败 | `[ERR-NFR-048] 样本数/聚合口径不合规或原始样本校验失败：{detail}` |
| `ERR-NFR-049` | error | NFR | 环境声明不完整/不可复现且未转 review/manual/接受 | `[ERR-NFR-049] NFR 环境声明不完整/不可复现：{detail}` |
| `ERR-NFR-050` | error | NFR | 缺陷 affectedNfrIds 缺失/未由测试确认 | `[ERR-NFR-050] 缺陷 affectedNfrIds 缺失/未由测试确认：{detail}` |
| `ERR-NFR-051` | error | NFR | 缺陷 affectedNfrIds 未知/不适用/无依据缩窄 | `[ERR-NFR-051] 缺陷 affectedNfrIds 未知/不适用/无依据缩窄：{detail}` |
| `ERR-NFR-052` | error | NFR | 性能/资源缺陷缺同环境基线/修复后值或环境不可比 | `[ERR-NFR-052] 性能/资源缺陷缺同环境基线/修复后值：{detail}` |
| `ERR-NFR-053` | error | NFR | 回归预算缺失/非法/超预算 | `[ERR-NFR-053] 回归预算缺失/超预算：{detail}` |
| `ERR-NFR-054` | error | NFR | best-of-N/丢弃失败尝试/未分类重跑 | `[ERR-NFR-054] 禁止 best-of-N/丢弃失败尝试：{detail}` |
| `ERR-NFR-055` | error | NFR | release-blocker NFR 仅开发自测且未标记仅证据汇总 | `[ERR-NFR-055] release-blocker NFR 缺测试独立复测且未标记仅证据汇总：{detail}` |
| `ERR-NFR-056` | error | NFR | 仅证据汇总缺范围/授权/残余风险或声称独立验证通过 | `[ERR-NFR-056] 仅证据汇总缺范围/授权/残余风险或声称独立验证通过：{detail}` |
| `ERR-NFR-057` | error | NFR | 高风险 NFR 缺 GA 上线后监控/告警/观察期/回滚 | `[ERR-NFR-057] 高风险 NFR 缺 GA 上线后监控/告警/观察期/回滚：{detail}` |
| `ERR-IMPL-040` | error | IMPL | 实现输入/设计版本绑定不一致 | `[ERR-IMPL-040] 实现输入/设计版本绑定不一致：{detail}` |
| `ERR-POL-001` | error | POL | 策略档位非法/无授权放宽/缺原因 | `[ERR-POL-001] 策略档位变更被拒：{detail}` |
| `ERR-BATCH-001` | error | BATCH | 变更批次非法状态/全局证据未覆盖/措辞 CR 夹带源码改动 | `[ERR-BATCH-001] 变更批次状态非法：{detail}` |
| `ERR-ART-023` | error | ART | 测试报告自动生成的缺陷回归章节被手改 | `[ERR-ART-023] 自动生成的缺陷回归章节与声明摘要不一致（禁止手改）：{detail}` |
| `ERR-GEN-001` | error | GEN | 通用校验错误（迁移期未标注码的遗留错误） | `校验错误：{message}` |
