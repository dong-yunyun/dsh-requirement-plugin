export const PROTOCOL_IDS = [
    "artifact.sections",
    "contract.result",
    "design.filelist",
    "nfr.result",
    "smoke.log",
    "structured.block",
    "tc.evidence-map",
    "verify.commands"
];
export const PROTOCOLS = {
    "artifact.sections": {
        "id": "artifact.sections",
        "version": "1.0",
        "status": "active",
        "appliesTo": [
            "clarification",
            "feasibility",
            "simple-design",
            "design-p1",
            "design-p2",
            "dev-report",
            "agents-guide",
            "test-plan",
            "test-report",
            "hotfix-note"
        ],
        "owner": "src/section-matcher.ts, src/validation.ts",
        "summary": "交付件必需章节标题协议：新需求（workflowVersion=2）按 H2～H4、常见行首编号与规范标题/别名精确匹配（禁止任意子串匹配，`非功能需求` 不能充当 `功能需求`）；代码围栏/引用块/HTML 注释/表格行中的伪标题被忽略；单值章节多重顶层匹配报 ERR-PROTO-010，H1 等层级不匹配报 ERR-PROTO-011；multi:true 章节允许多节合并。旧需求（workflowVersion=1/legacy）保持旧匹配与首匹配行为。",
        "grammar": {
            "rules": {
                "headingMinLevel": 2,
                "headingMaxLevel": 4,
                "ignoreFences": true,
                "ignoreBlockquotes": true,
                "ignoreHtmlComments": true,
                "ignoreTableLines": true,
                "allowParentheticalSuffix": true,
                "forbidSubstringMatch": true,
                "ambiguousCode": "ERR-PROTO-010",
                "levelCode": "ERR-PROTO-011",
                "numbering": {
                    "forms": [
                        "§3",
                        "§3.1",
                        "3.",
                        "3.1",
                        "三、",
                        "第3章",
                        "第3节",
                        "（3）",
                        "(3)",
                        "３."
                    ],
                    "fullwidthDigits": true
                },
                "sections": {
                    "clarification": [
                        {
                            "key": "背景与目标",
                            "title": "背景与目标"
                        },
                        {
                            "key": "功能需求",
                            "title": "功能需求",
                            "multi": true
                        },
                        {
                            "key": "范围内",
                            "title": "范围内"
                        },
                        {
                            "key": "范围外",
                            "title": "范围外",
                            "aliases": [
                                "范围外（明确不做）",
                                "明确不做"
                            ]
                        },
                        {
                            "key": "假设与依赖",
                            "title": "假设与依赖"
                        },
                        {
                            "key": "功能原型",
                            "title": "功能原型"
                        },
                        {
                            "key": "非功能指标",
                            "title": "非功能指标",
                            "aliases": [
                                "非功能约束",
                                "非功能需求"
                            ]
                        },
                        {
                            "key": "范围冻结声明",
                            "title": "范围冻结声明"
                        },
                        {
                            "key": "技术栈",
                            "title": "技术栈与运行环境（需求提出人确认）",
                            "aliases": [
                                "技术栈与运行环境",
                                "技术栈"
                            ]
                        },
                        {
                            "key": "范围框定",
                            "title": "范围框定：候选能力清单",
                            "aliases": [
                                "范围框定",
                                "候选能力清单"
                            ]
                        },
                        {
                            "key": "验收口径语义",
                            "title": "验收口径语义",
                            "aliases": [
                                "验收判定语义"
                            ]
                        },
                        {
                            "key": "约束继承与新增",
                            "title": "约束继承与新增",
                            "aliases": [
                                "约束继承与新增分区"
                            ]
                        },
                        {
                            "key": "变更影响",
                            "title": "变更影响",
                            "aliases": [
                                "变更影响分析",
                                "变更影响矩阵"
                            ]
                        },
                        {
                            "key": "界面示意",
                            "title": "界面示意图与界面元素清单",
                            "aliases": [
                                "界面示意与元素清单",
                                "界面示意",
                                "界面元素清单",
                                "低保真",
                                "界面需求",
                                "页面流向"
                            ],
                            "multi": true
                        },
                        {
                            "key": "界面布局",
                            "title": "界面线框、布局与状态矩阵",
                            "aliases": [
                                "界面布局与状态矩阵",
                                "界面布局",
                                "界面线框",
                                "线框",
                                "布局图",
                                "状态矩阵"
                            ],
                            "multi": true
                        },
                        {
                            "key": "界面元素映射",
                            "title": "界面元素映射表",
                            "aliases": [
                                "界面元素映射",
                                "界面元素映射与交付文件清单",
                                "界面元素映射表"
                            ]
                        },
                        {
                            "key": "交付文件清单",
                            "title": "交付文件清单",
                            "aliases": [
                                "界面元素映射与交付文件清单"
                            ]
                        }
                    ],
                    "feasibility": [
                        {
                            "key": "结论",
                            "title": "结论"
                        },
                        {
                            "key": "依据",
                            "title": "依据"
                        },
                        {
                            "key": "风险与应对",
                            "title": "风险与应对",
                            "aliases": [
                                "风险"
                            ]
                        }
                    ],
                    "design-p1": [
                        {
                            "key": "功能点分解",
                            "title": "功能点分解"
                        },
                        {
                            "key": "现状与影响分析",
                            "title": "现状与影响分析"
                        },
                        {
                            "key": "原流程复用与改造分析",
                            "title": "原流程复用与改造分析",
                            "aliases": [
                                "复用与改造分析"
                            ]
                        },
                        {
                            "key": "流程与状态设计",
                            "title": "流程与状态设计",
                            "aliases": [
                                "流程与状态"
                            ]
                        },
                        {
                            "key": "可靠性设计",
                            "title": "可靠性设计"
                        },
                        {
                            "key": "DFX 设计",
                            "title": "DFX 设计",
                            "aliases": [
                                "DFX设计",
                                "NFR/DFX 设计"
                            ]
                        },
                        {
                            "key": "功能测试点",
                            "title": "功能测试点"
                        },
                        {
                            "key": "追踪矩阵",
                            "title": "追踪矩阵"
                        },
                        {
                            "key": "技术栈",
                            "title": "技术栈与运行环境（需求提出人确认）",
                            "aliases": [
                                "技术栈与运行环境",
                                "技术栈"
                            ]
                        },
                        {
                            "key": "范围框定",
                            "title": "范围框定：候选能力清单",
                            "aliases": [
                                "范围框定",
                                "候选能力清单"
                            ]
                        },
                        {
                            "key": "验收口径语义",
                            "title": "验收口径语义",
                            "aliases": [
                                "验收判定语义"
                            ]
                        },
                        {
                            "key": "约束继承与新增",
                            "title": "约束继承与新增",
                            "aliases": [
                                "约束继承与新增分区"
                            ]
                        },
                        {
                            "key": "变更影响",
                            "title": "变更影响",
                            "aliases": [
                                "变更影响分析",
                                "变更影响矩阵"
                            ]
                        },
                        {
                            "key": "界面示意",
                            "title": "界面示意图与界面元素清单",
                            "aliases": [
                                "界面示意与元素清单",
                                "界面示意",
                                "界面元素清单",
                                "低保真",
                                "界面需求",
                                "页面流向"
                            ],
                            "multi": true
                        },
                        {
                            "key": "界面布局",
                            "title": "界面线框、布局与状态矩阵",
                            "aliases": [
                                "界面布局与状态矩阵",
                                "界面布局",
                                "界面线框",
                                "线框",
                                "布局图",
                                "状态矩阵"
                            ],
                            "multi": true
                        },
                        {
                            "key": "界面元素映射",
                            "title": "界面元素映射表",
                            "aliases": [
                                "界面元素映射",
                                "界面元素映射与交付文件清单",
                                "界面元素映射表"
                            ]
                        },
                        {
                            "key": "交付文件清单",
                            "title": "交付文件清单",
                            "aliases": [
                                "界面元素映射与交付文件清单"
                            ]
                        },
                        {
                            "key": "NFR/DFX 设计",
                            "title": "DFX 设计",
                            "aliases": [
                                "DFX设计",
                                "NFR/DFX 设计"
                            ]
                        }
                    ],
                    "design-p2": [
                        {
                            "key": "模块与文件清单",
                            "title": "模块与文件清单"
                        },
                        {
                            "key": "接口设计",
                            "title": "接口设计"
                        },
                        {
                            "key": "代码现状与影响分析",
                            "title": "代码现状与影响分析",
                            "aliases": [
                                "现状与影响分析"
                            ]
                        },
                        {
                            "key": "原流程改造设计",
                            "title": "原流程改造设计",
                            "aliases": [
                                "原流程复用与改造设计"
                            ]
                        },
                        {
                            "key": "详细流程设计",
                            "title": "详细流程设计",
                            "aliases": [
                                "详细流程"
                            ]
                        },
                        {
                            "key": "状态转移细化",
                            "title": "状态转移细化",
                            "aliases": [
                                "状态转移"
                            ]
                        },
                        {
                            "key": "NFR/DFX 实现",
                            "title": "NFR/DFX 实现",
                            "aliases": [
                                "NFR 实现",
                                "DFX 实现"
                            ]
                        },
                        {
                            "key": "白盒测试设计",
                            "title": "白盒测试设计"
                        },
                        {
                            "key": "功能测试设计",
                            "title": "功能测试设计",
                            "aliases": [
                                "功能测试设计（开发视角）"
                            ]
                        },
                        {
                            "key": "追踪矩阵",
                            "title": "追踪矩阵"
                        },
                        {
                            "key": "技术栈",
                            "title": "技术栈与运行环境（需求提出人确认）",
                            "aliases": [
                                "技术栈与运行环境",
                                "技术栈"
                            ]
                        },
                        {
                            "key": "范围框定",
                            "title": "范围框定：候选能力清单",
                            "aliases": [
                                "范围框定",
                                "候选能力清单"
                            ]
                        },
                        {
                            "key": "验收口径语义",
                            "title": "验收口径语义",
                            "aliases": [
                                "验收判定语义"
                            ]
                        },
                        {
                            "key": "约束继承与新增",
                            "title": "约束继承与新增",
                            "aliases": [
                                "约束继承与新增分区"
                            ]
                        },
                        {
                            "key": "变更影响",
                            "title": "变更影响",
                            "aliases": [
                                "变更影响分析",
                                "变更影响矩阵"
                            ]
                        },
                        {
                            "key": "界面示意",
                            "title": "界面示意图与界面元素清单",
                            "aliases": [
                                "界面示意与元素清单",
                                "界面示意",
                                "界面元素清单",
                                "低保真",
                                "界面需求",
                                "页面流向"
                            ],
                            "multi": true
                        },
                        {
                            "key": "界面布局",
                            "title": "界面线框、布局与状态矩阵",
                            "aliases": [
                                "界面布局与状态矩阵",
                                "界面布局",
                                "界面线框",
                                "线框",
                                "布局图",
                                "状态矩阵"
                            ],
                            "multi": true
                        },
                        {
                            "key": "界面元素映射",
                            "title": "界面元素映射表",
                            "aliases": [
                                "界面元素映射",
                                "界面元素映射与交付文件清单",
                                "界面元素映射表"
                            ]
                        },
                        {
                            "key": "交付文件清单",
                            "title": "交付文件清单",
                            "aliases": [
                                "界面元素映射与交付文件清单"
                            ]
                        },
                        {
                            "key": "NFR/DFX 实现",
                            "title": "NFR/DFX 实现",
                            "aliases": [
                                "NFR/DFX 实现细化",
                                "NFR 实现",
                                "DFX 实现",
                                "NFR/DFX 实现细化"
                            ]
                        },
                        {
                            "key": "接口契约",
                            "title": "接口契约字段与界面元素清单",
                            "aliases": [
                                "接口契约字段与界面元素",
                                "接口契约字段",
                                "契约字段与界面元素",
                                "契约清单"
                            ]
                        }
                    ],
                    "simple-design": [
                        {
                            "key": "背景与目标",
                            "title": "背景与目标"
                        },
                        {
                            "key": "功能需求",
                            "title": "功能需求",
                            "multi": true
                        },
                        {
                            "key": "范围外",
                            "title": "范围外",
                            "aliases": [
                                "范围外（明确不做）",
                                "明确不做"
                            ]
                        },
                        {
                            "key": "功能原型",
                            "title": "功能原型"
                        },
                        {
                            "key": "设计要点",
                            "title": "设计要点",
                            "aliases": [
                                "设计概要"
                            ]
                        },
                        {
                            "key": "NFR 与设计响应",
                            "title": "NFR 与设计响应",
                            "aliases": [
                                "NFR 指标与设计响应",
                                "非功能指标",
                                "NFR 分析"
                            ]
                        },
                        {
                            "key": "假设、风险与应对",
                            "title": "假设、风险与应对",
                            "aliases": [
                                "假设与风险",
                                "风险与应对",
                                "假设、风险"
                            ]
                        },
                        {
                            "key": "追踪与冻结声明",
                            "title": "追踪与冻结声明",
                            "aliases": [
                                "追踪矩阵",
                                "范围冻结声明"
                            ]
                        },
                        {
                            "key": "技术栈",
                            "title": "技术栈与运行环境（需求提出人确认）",
                            "aliases": [
                                "技术栈与运行环境",
                                "技术栈"
                            ]
                        },
                        {
                            "key": "范围框定",
                            "title": "范围框定：候选能力清单",
                            "aliases": [
                                "范围框定",
                                "候选能力清单"
                            ]
                        },
                        {
                            "key": "验收口径语义",
                            "title": "验收口径语义",
                            "aliases": [
                                "验收判定语义"
                            ]
                        },
                        {
                            "key": "约束继承与新增",
                            "title": "约束继承与新增",
                            "aliases": [
                                "约束继承与新增分区"
                            ]
                        },
                        {
                            "key": "变更影响",
                            "title": "变更影响",
                            "aliases": [
                                "变更影响分析",
                                "变更影响矩阵"
                            ]
                        },
                        {
                            "key": "界面示意",
                            "title": "界面示意图与界面元素清单",
                            "aliases": [
                                "界面示意与元素清单",
                                "界面示意",
                                "界面元素清单",
                                "低保真",
                                "界面需求",
                                "页面流向"
                            ],
                            "multi": true
                        },
                        {
                            "key": "界面布局",
                            "title": "界面线框、布局与状态矩阵",
                            "aliases": [
                                "界面布局与状态矩阵",
                                "界面布局",
                                "界面线框",
                                "线框",
                                "布局图",
                                "状态矩阵"
                            ],
                            "multi": true
                        },
                        {
                            "key": "界面元素映射",
                            "title": "界面元素映射表",
                            "aliases": [
                                "界面元素映射",
                                "界面元素映射与交付文件清单",
                                "界面元素映射表"
                            ]
                        },
                        {
                            "key": "交付文件清单",
                            "title": "交付文件清单",
                            "aliases": [
                                "界面元素映射与交付文件清单"
                            ]
                        }
                    ],
                    "dev-report": [
                        {
                            "key": "变更文件",
                            "title": "变更文件"
                        },
                        {
                            "key": "构建与单测证据",
                            "title": "构建与单测证据"
                        },
                        {
                            "key": "功能自测",
                            "title": "功能自测"
                        },
                        {
                            "key": "已知问题",
                            "title": "已知问题"
                        },
                        {
                            "key": "代码指纹",
                            "title": "代码指纹"
                        },
                        {
                            "key": "架构与复用",
                            "title": "7. 架构与复用"
                        },
                        {
                            "key": "构建与工具链",
                            "title": "构建与工具链",
                            "aliases": [
                                "构建与工具链约定",
                                "构建、工具链与运行环境"
                            ]
                        }
                    ],
                    "agents-guide": [
                        {
                            "key": "项目概览",
                            "title": "项目概览",
                            "aliases": [
                                "项目定位"
                            ]
                        },
                        {
                            "key": "架构与插件契约",
                            "title": "架构与插件契约",
                            "aliases": [
                                "架构",
                                "插件契约"
                            ]
                        },
                        {
                            "key": "目录与入口",
                            "title": "目录与入口",
                            "aliases": [
                                "目录结构",
                                "入口"
                            ]
                        },
                        {
                            "key": "构建与测试",
                            "title": "构建与测试",
                            "aliases": [
                                "构建/测试",
                                "测试命令"
                            ]
                        },
                        {
                            "key": "编码约束",
                            "title": "编码约束",
                            "aliases": [
                                "约束",
                                "编码规范"
                            ]
                        },
                        {
                            "key": "扩展点与常见修改路径",
                            "title": "扩展点与常见修改路径",
                            "aliases": [
                                "扩展点",
                                "常见修改"
                            ]
                        }
                    ],
                    "test-plan": [
                        {
                            "key": "独立设计",
                            "title": "独立设计"
                        },
                        {
                            "key": "NFR 验证方案",
                            "title": "NFR 验证方案",
                            "aliases": [
                                "NFR验证",
                                "非功能验证"
                            ]
                        },
                        {
                            "key": "测试用例",
                            "title": "测试用例"
                        },
                        {
                            "key": "与开发视角用例差异",
                            "title": "与开发视角用例差异",
                            "aliases": [
                                "与 P2 用例差异",
                                "与P2用例差异",
                                "与开发用例差异"
                            ]
                        },
                        {
                            "key": "测试方法与启发式遍历",
                            "title": "测试方法与启发式遍历"
                        },
                        {
                            "key": "覆盖矩阵与缺口",
                            "title": "覆盖矩阵与缺口"
                        },
                        {
                            "key": "退出准则与风险",
                            "title": "退出准则与风险"
                        },
                        {
                            "key": "设计条目覆盖矩阵",
                            "title": "设计条目覆盖矩阵"
                        },
                        {
                            "key": "存在性/负向测试",
                            "title": "存在性/负向测试"
                        },
                        {
                            "key": "契约接线矩阵",
                            "title": "契约接线矩阵"
                        },
                        {
                            "key": "进程清收与泄漏检查",
                            "title": "进程清收与泄漏检查"
                        },
                        {
                            "key": "异步生命周期与终态守卫",
                            "title": "异步生命周期与终态守卫"
                        }
                    ],
                    "test-report": [
                        {
                            "key": "执行摘要",
                            "title": "执行摘要"
                        },
                        {
                            "key": "用例结果",
                            "title": "用例结果"
                        },
                        {
                            "key": "缺陷",
                            "title": "缺陷"
                        },
                        {
                            "key": "NFR 验证结果",
                            "title": "NFR 验证结果"
                        },
                        {
                            "key": "最终结论",
                            "title": "最终结论"
                        },
                        {
                            "key": "代码指纹",
                            "title": "代码指纹"
                        },
                        {
                            "key": "计划 vs 实际执行",
                            "title": "计划 vs 实际执行"
                        },
                        {
                            "key": "未覆盖/未自动化条目",
                            "title": "未覆盖/未自动化条目"
                        },
                        {
                            "key": "进程清收与泄漏检查",
                            "title": "进程清收与泄漏检查"
                        },
                        {
                            "key": "异步生命周期与终态守卫",
                            "title": "异步生命周期与终态守卫"
                        },
                        {
                            "key": "缺陷回归验证",
                            "title": "缺陷回归验证"
                        },
                        {
                            "key": "缺陷证据汇总",
                            "title": "缺陷证据汇总"
                        }
                    ],
                    "hotfix-note": [
                        {
                            "key": "问题描述",
                            "title": "问题描述"
                        },
                        {
                            "key": "影响范围",
                            "title": "影响范围"
                        },
                        {
                            "key": "修复方案",
                            "title": "修复方案"
                        },
                        {
                            "key": "验收标准",
                            "title": "验收标准"
                        },
                        {
                            "key": "关联缺陷/变更",
                            "title": "关联缺陷/变更"
                        }
                    ]
                }
            },
            "lines": [
                "必需章节标题使用 Markdown ATX 标题 H2～H4（## / ### / ####），行首可有 0～3 个空格。",
                "允许常见行首编号：## 3. 功能需求、### 3.1 功能需求、## 三、功能需求、## §3.1 功能需求、## 第3章 功能需求、全角数字。",
                "匹配按规范标题或已声明别名精确匹配（大小写/空白/行首编号忽略）；允许「功能需求（含验收）」这类括号说明后缀。",
                "禁止任意子串匹配：非功能需求、范围外说明、功能需求变更历史 等不会当作对应章节。",
                "章节边界到下一个同级或更高级标题；嵌套同名不重复计数；围栏代码块/引用块/HTML 注释/表格中的 ## 文本被忽略。",
                "单值章节（multi:false）出现多个顶层匹配 → ERR-PROTO-010 并列出全部行号；multi:true（功能需求/基线需求）允许合并。",
                "必需章节写成 H1（# 功能需求）→ ERR-PROTO-011，必须改用 ##～####；缺失章节用既有域错误码并附期望规范标题。"
            ],
            "fieldOrder": "none",
            "lexical": [
                "规范模板标题保持不变（## 功能需求 等）；编号/层级是兼容放宽，不是新的必需格式。",
                "legacy 模式（旧需求 workflowVersion=1）保持旧的二级标题 includes 首匹配行为。"
            ]
        },
        "examples": {
            "valid": [
                {
                    "id": "sections.h3-numbered",
                    "title": "H3 编号标题",
                    "text": "### 3.1 功能需求\n\n| ID | 描述 | 验收标准 |\n|---|---|---|\n| REQ-001 | 示例 | 可判定 |",
                    "explanation": "H2～H4 与常见编号均可匹配；正文边界到下一个同级或更高级标题。"
                },
                {
                    "id": "sections.fullwidth-and-cn",
                    "title": "全角数字/中文序号/§ 编号",
                    "text": "## ３. 功能需求\n\n示例内容\n\n## §4 范围外（明确不做）\n\n- 不做项\n\n## 三、假设与依赖\n\n无",
                    "explanation": "行首编号（全角/中文/§）会被去掉后再与规范标题匹配。"
                },
                {
                    "id": "sections.parenthetical",
                    "title": "括号说明后缀",
                    "text": "## 功能需求（含验收）\n\n示例内容",
                    "explanation": "规范标题后紧跟（...）的说明允许作为同一章节。"
                },
                {
                    "id": "sections.fenced-heading-ignored",
                    "title": "围栏伪标题被忽略",
                    "text": "## 功能需求\n\n示例内容\n\n```markdown\n## 非功能需求\n```",
                    "explanation": "代码围栏内的 ## 文本不产生章节；真正的功能需求章节仍然匹配。"
                }
            ],
            "invalid": [
                {
                    "id": "sections.duplicate-single",
                    "title": "单值章节重复",
                    "text": "## 功能需求\n\n第一处\n\n## 功能需求\n\n第二处",
                    "expectCode": "ERR-PROTO-010",
                    "expectRule": "sections.ambiguous",
                    "explanation": "multi:false 的章节出现两个顶层匹配必须合并为一个章节。"
                },
                {
                    "id": "sections.h1-level",
                    "title": "必需章节写成 H1",
                    "text": "# 功能需求\n\n示例内容",
                    "expectCode": "ERR-PROTO-011",
                    "expectRule": "sections.level",
                    "explanation": "必需章节须使用 ##～####，# 仅作文档标题。"
                },
                {
                    "id": "sections.near-miss-substring",
                    "title": "非功能需求不误配功能需求",
                    "text": "## 非功能需求\n\n| NFR-ID | 指标 |\n|---|---|\n| NFR-001 | 示例 |",
                    "expectCode": "ERR-PROTO-011",
                    "expectRule": "sections.near-miss",
                    "explanation": "禁止子串匹配：非功能需求不等同功能需求；请写规范标题 ## 功能需求。"
                }
            ]
        },
        "errorCodes": [
            "ERR-PROTO-010",
            "ERR-PROTO-011",
            "ERR-CLAR-001",
            "ERR-CLAR-002",
            "ERR-DSGN-001",
            "ERR-DSGN-002",
            "ERR-DSGN-003",
            "ERR-DSGN-004",
            "ERR-DSGN-005",
            "ERR-DSGN-006",
            "ERR-DEV-001",
            "ERR-DEV-002",
            "ERR-DEV-003",
            "ERR-DEV-004",
            "ERR-TEST-001",
            "ERR-TEST-002",
            "ERR-TEST-030",
            "ERR-TEST-031"
        ],
        "sourceValidator": {
            "module": "src/section-matcher.ts",
            "symbols": [
                "parseHeadingTree",
                "matchSections",
                "normalizeHeadingTitle"
            ]
        }
    },
    "contract.result": {
        "id": "contract.result",
        "version": "1.0",
        "status": "active",
        "reference": true,
        "appliesTo": [
            "contract runtime verification result lines (TODO 87/M6)"
        ],
        "owner": "docs/2026-12-18-design-implementation-consistency-design.md (M6) + src/artifact-consistency.ts",
        "summary": "契约三端运行结果行协议（CONTRACT_OK）：本设计只登记 id/版本与校验器接入点；行文法与字段（contractId/producerEvidence/carrierEvidence/consumerEvidence/TC/codeFingerprint）归 TODO 87/M6 与 OPT-07 适配器，不重复定义。",
        "grammar": {
            "rules": {
                "registered": true
            },
            "lines": [
                "每个契约项执行后输出标准结果行，包含 contractId、生产端、传输帧、消费端、TC 与代码指纹证据。",
                "门禁逐 contractId 检查三端运行时证据；字段只在生产端存在、帧缺失或消费端未读取均失败。"
            ]
        },
        "examples": {
            "valid": [],
            "invalid": []
        },
        "errorCodes": [
            "ERR-TEST-010",
            "ERR-ART-006"
        ],
        "sourceValidator": {
            "module": "src/artifact-consistency.ts",
            "symbols": [
                "checkArtifactSemanticConsistency"
            ]
        }
    },
    "design.filelist": {
        "id": "design.filelist",
        "version": "1.0",
        "status": "active",
        "appliesTo": [
            "design-p2 module table 路径 column",
            "design-p2 / simple-design 界面元素映射表 文件 column",
            "design-p2 / simple-design 交付文件清单 文件路径 column",
            "preflight fileList input"
        ],
        "owner": "src/design-paths.ts, src/design-registry.ts, src/reconcile.ts",
        "summary": "设计交付文件清单路径协议：一行可写多条路径（、，,;；与空白分隔；反引号包裹可含空格）；表格「目录」列或同目录省略前缀简写以最近/唯一目录限定为基目录，多目录歧义报 ERR-PROTO-020；dir: 目录项、glob: 显式通配（无匹配 ERR-PROTO-021）、无扩展名/点文件/长扩展名合法；绝对路径/盘符/UNC/.. /URL/控制字符/占位符保留 rawPath 报 ERR-DES-006，不清洗不截断。",
        "grammar": {
            "rules": {
                "separators": [
                    "、",
                    "，",
                    ",",
                    ";",
                    "；",
                    " "
                ],
                "backtickToken": true,
                "directoryColumnAliases": [
                    "目录",
                    "基目录",
                    "所在目录"
                ],
                "dirPrefix": "dir:",
                "globPrefix": "glob:",
                "allowGlob": true,
                "allowDirectories": true,
                "allowDotfiles": true,
                "allowNoExtension": true,
                "placeholderPatterns": [
                    "src/...",
                    "<path>",
                    "...",
                    "*"
                ],
                "forbidden": [
                    "absolute",
                    "drive",
                    "unc",
                    "url",
                    "dotdot",
                    "control",
                    "placeholder"
                ],
                "shorthand": {
                    "enabled": true,
                    "singleDirectoryInherits": true,
                    "multipleDirectoriesAmbiguous": true,
                    "rootWithoutDirectoryWarns": true,
                    "code": "ERR-PROTO-020"
                },
                "globNoMatchCode": "ERR-PROTO-021",
                "invalidPathCode": "ERR-DES-006",
                "typeConflictCode": "ERR-DES-007"
            },
            "lines": [
                "一行多路径：src/ui/a.css, b.css / src/ui/a.css、src/ui/b.css / `src/my ui/a.css`（反引号整体为一个 token）。",
                "目录列：表格「目录 / 基目录 / 所在目录」列作为该行裸文件名的基目录；目录本身也按仓库内相对目录校验。",
                "同目录省略前缀简写：单元格内遇到目录限定路径（src/ui/a.css、dir:src/ui/、src/ui/）后，后续裸文件名继承该目录；多目录限定后出现裸 token 报 ERR-PROTO-020 并给全路径样例。",
                "目录项：dir:src/ui/ 或尾部 /；reconcile 检查目录存在且非空。",
                "通配：仅 glob:src/ui/*.css / glob:src/**/*.vue 生效；未加 glob: 的 * 按占位符报错；reconcile 在代码目录展开且至少匹配 1 个文件，否则 ERR-PROTO-021。",
                "无扩展名（Dockerfile/Makefile）、点文件（.nvmrc/.env.example）、长扩展名（x.configuration）与反引号带空格路径均合法。",
                "非法/逃逸：绝对路径（/、\\、C:）、UNC、URL、任何 .. 段、空段、NUL/控制字符、尾点/尾空白 → ERR-DES-006，保留 rawPath 与 resolvedPath（若可解析）展示，不清洗不截断。",
                "占位符（src/...、<path>、...、未加 glob: 的 *）不进入 files：enforced 报错、legacy 警告，绝不静默。"
            ],
            "fieldOrder": "none",
            "lexical": [
                "路径统一用 / 分隔；反斜杠转为 / 前先识别盘符/UNC/.. 等非法形态。",
                "rawPath 保留作者原始写法，resolvedPath 为仓库相对路径。"
            ]
        },
        "examples": {
            "valid": [
                {
                    "id": "filelist.shorthand-single-dir",
                    "title": "同目录省略前缀简写",
                    "text": "src/ui/a.css, b.css",
                    "explanation": "解析为 src/ui/a.css 与 src/ui/b.css（同一单元格只有一个目录限定）。"
                },
                {
                    "id": "filelist.directory-column",
                    "title": "目录列显式基目录",
                    "text": "a.css, b.css",
                    "directory": "src/ui",
                    "explanation": "有目录列时，裸文件名以目录列为基目录（src/ui/a.css、src/ui/b.css）。"
                },
                {
                    "id": "filelist.dir-prefix",
                    "title": "显式目录项",
                    "text": "dir:src/ui/",
                    "explanation": "目录项 src/ui，reconcile 检查目录存在且非空。"
                },
                {
                    "id": "filelist.dotfile-and-no-ext",
                    "title": "点文件与无扩展名",
                    "text": "Dockerfile, .nvmrc, Makefile",
                    "explanation": "无扩展名/点文件均按合法文件路径登记。"
                },
                {
                    "id": "filelist.backtick-space",
                    "title": "反引号带空格路径",
                    "text": "`src/my ui/a.css`",
                    "explanation": "反引号整体视为一个路径 token。"
                }
            ],
            "invalid": [
                {
                    "id": "filelist.dotdot",
                    "title": "包含 .. 逃逸",
                    "text": "../x.ts",
                    "expectCode": "ERR-DES-006",
                    "expectRule": "filelist.outside",
                    "explanation": "任何 .. 段都非法，不清洗。"
                },
                {
                    "id": "filelist.absolute",
                    "title": "绝对路径",
                    "text": "/etc/foo.ts",
                    "expectCode": "ERR-DES-006",
                    "expectRule": "filelist.absolute",
                    "explanation": "绝对路径非法，不得截断成 etc/foo.ts。"
                },
                {
                    "id": "filelist.drive",
                    "title": "盘符路径",
                    "text": "C:\\x\\y.ts",
                    "expectCode": "ERR-DES-006",
                    "expectRule": "filelist.drive",
                    "explanation": "盘符路径非法，不得截断成 y.ts。"
                },
                {
                    "id": "filelist.url",
                    "title": "URL 不是路径",
                    "text": "https://x/a.css",
                    "expectCode": "ERR-DES-006",
                    "expectRule": "filelist.url",
                    "explanation": "URL 片段不得当作交付文件路径。"
                },
                {
                    "id": "filelist.ambiguous-shorthand",
                    "title": "多目录后裸 token 歧义",
                    "text": "src/ui/a.css, src/api/b.ts, c.ts",
                    "expectCode": "ERR-PROTO-020",
                    "expectRule": "filelist.shorthand.base",
                    "explanation": "c.ts 的基目录不唯一；请写全路径 src/ui/c.ts 或 src/api/c.ts。"
                },
                {
                    "id": "filelist.placeholder",
                    "title": "占位符未替换",
                    "text": "src/...",
                    "expectCode": "ERR-DES-006",
                    "expectRule": "filelist.placeholder",
                    "explanation": "模板占位符不得静默通过，请替换为真实相对路径。"
                },
                {
                    "id": "filelist.raw-star-placeholder",
                    "title": "未加 glob: 的通配符",
                    "text": "*.css",
                    "expectCode": "ERR-DES-006",
                    "expectRule": "filelist.placeholder",
                    "explanation": "裸 * 仍按占位符报错；需要通配请写 glob:src/ui/*.css。"
                },
                {
                    "id": "filelist.glob-no-match",
                    "title": "glob 无匹配",
                    "text": "glob:src/ui/__no_such_dir__/*.css",
                    "expectCode": "ERR-PROTO-021",
                    "expectRule": "filelist.glob.match",
                    "expectContext": "globNoMatch",
                    "explanation": "glob 至少匹配 1 个文件，否则 ERR-PROTO-021。"
                }
            ]
        },
        "errorCodes": [
            "ERR-DES-006",
            "ERR-DES-007",
            "ERR-PROTO-020",
            "ERR-PROTO-021",
            "ERR-IMPL-001"
        ],
        "sourceValidator": {
            "module": "src/design-paths.ts",
            "symbols": [
                "parsePathCell",
                "validateDeclaredPath",
                "expandGlob"
            ]
        }
    },
    "nfr.result": {
        "id": "nfr.result",
        "version": "1.0",
        "status": "active",
        "reference": true,
        "appliesTo": [
            "req_verify(names=[\"nfr\"]) output JSON",
            "NFR measurement evidence"
        ],
        "owner": "src/nfr-registry.ts + docs/2026-12-18-nfr-test-evidence-design.md (H5)",
        "summary": "NFR 测量 JSON 与 NFR-ID 追踪协议：本设计只登记 id/版本与校验器位置；测量 JSON 字段（id/scenario/metric/value/unit/aggregate/sampleCount/threshold/environmentHash）与 planHash 对齐归 H5，NFR-ID 注册与追踪归 TODO 52/H2。",
        "grammar": {
            "rules": {
                "registered": true
            },
            "lines": [
                "NFR-ID 形如 NFR-NNN，不复用；指标文字可润色、ID 不变；删除指标须走 CR。",
                "NFR 指标表、设计响应、实现细化、测试计划与报告按 NFR-ID 追踪。",
                "测量 JSON 必填字段与阈值判定以 H5 设计为准（本协议不重复定义）。"
            ]
        },
        "examples": {
            "valid": [],
            "invalid": []
        },
        "errorCodes": [
            "ERR-NFR-030",
            "ERR-NFR-031",
            "ERR-NFR-032",
            "ERR-NFR-033",
            "ERR-NFR-034",
            "ERR-NFR-035"
        ],
        "sourceValidator": {
            "module": "src/nfr-registry.ts",
            "symbols": [
                "parseNfrRows",
                "nfrLedgerIssues"
            ]
        }
    },
    "smoke.log": {
        "id": "smoke.log",
        "version": "1.0",
        "status": "active",
        "appliesTo": [
            "req_verify(names=[\"smoke\"]) evidence log",
            "smoke evidence gate (development/code_review/test_code_review/testing/ga_analysis)"
        ],
        "owner": "src/smoke.ts",
        "summary": "界面类交付的真实入口冒烟日志协议：页面 GET、静态资源逐项、资源汇总计数与可选浏览器视口/交互。标记大小写敏感，每行独立，key=value 以空白分隔、顺序任意、值不含空格且不剥引号；标准证据日志只解析 ## stdout / ## stderr 输出段。",
        "grammar": {
            "rules": {
                "markerCaseSensitive": true,
                "markers": {
                    "http": "SMOKE_HTTP_OK",
                    "asset": "SMOKE_ASSET_OK",
                    "summary": "SMOKE_ASSETS_OK",
                    "browser": "SMOKE_BROWSER_OK"
                },
                "outputSections": [
                    "stdout",
                    "stderr"
                ],
                "http": {
                    "present": true,
                    "requiredFields": [
                        "status",
                        "mime"
                    ],
                    "statusValue": "200",
                    "urlRequired": false
                },
                "asset": {
                    "present": true,
                    "requiredFields": [
                        "status",
                        "mime",
                        "bytes"
                    ],
                    "statusValue": "200",
                    "bytesMin": 1
                },
                "summary": {
                    "present": true,
                    "requiredFields": [
                        "count"
                    ],
                    "countEqualsAssetLines": true,
                    "allowZeroWhenNoAssets": false
                },
                "browser": {
                    "optional": true,
                    "viewport": {
                        "width": 1280,
                        "height": 800,
                        "fractionSeparators": [
                            "x",
                            "×"
                        ]
                    },
                    "interactionMinChars": 2
                },
                "value": {
                    "separator": "whitespace",
                    "quotedValuesUnsupported": true,
                    "order": "any"
                }
            },
            "lines": [
                "SMOKE_HTTP_OK url=<url> status=200 mime=<mime>",
                "SMOKE_ASSET_OK url=<asset> status=200 mime=<mime> bytes=<n>   (bytes > 0; 每条静态资源明细一行)",
                "SMOKE_ASSETS_OK count=<n>                                    (count 必须等于 SMOKE_ASSET_OK 明细行数)",
                "SMOKE_BROWSER_OK viewport=1280x800 interaction=<动作>         (可选；interaction 至少 2 个字符)"
            ],
            "fieldOrder": "none",
            "lexical": [
                "标记必须大写：SMOKE_HTTP_OK / SMOKE_ASSET_OK / SMOKE_ASSETS_OK / SMOKE_BROWSER_OK；小写标记不被识别。",
                "字段 key=value 以空白分隔，顺序任意；值不能含空格；引号不会被剥离（status=\"200\" 不是 200）。",
                "status 必须严格为字符串 200；mime 必须非空；bytes 解析为整数后必须 > 0；count 必须等于 SMOKE_ASSET_OK 行数。",
                "标准证据日志的头部（command:/cwd:）不参与解析：存在 ## stdout 或 ## stderr 时只解析这两个输出段。",
                "viewport 须为 1280x800（分隔符可为 x 或 ×）；interaction 取 interaction= 后整行文本，至少 2 字符。"
            ]
        },
        "examples": {
            "valid": [
                {
                    "id": "smoke.full",
                    "title": "完整 smoke 日志（含浏览器行）",
                    "text": "SMOKE_HTTP_OK url=http://127.0.0.1:4173/index.html status=200 mime=text/html\nSMOKE_ASSET_OK url=/assets/app.css status=200 mime=text/css bytes=1200\nSMOKE_ASSET_OK url=/assets/app.js status=200 mime=text/javascript bytes=4200\nSMOKE_ASSETS_OK count=2\nSMOKE_BROWSER_OK viewport=1280x800 interaction=click:#submit",
                    "explanation": "HTTP 一行、资源明细两行、汇总 count=2、浏览器行合法。"
                },
                {
                    "id": "smoke.stdout-block",
                    "title": "命令日志里的 stdout 输出段",
                    "text": "# smoke\ncommand: node build/smoke.mjs\n## stdout\nSMOKE_HTTP_OK url=/ status=200 mime=text/html\nSMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=10\nSMOKE_ASSETS_OK count=1\n## stderr",
                    "explanation": "只有 ## stdout / ## stderr 段参与解析；无浏览器行时需真人接受 smoke:browser。"
                }
            ],
            "invalid": [
                {
                    "id": "smoke.http.status",
                    "title": "HTTP status 不是 200",
                    "text": "SMOKE_HTTP_OK url=/ status=204 mime=text/html\nSMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=10\nSMOKE_ASSETS_OK count=1",
                    "expectCode": "ERR-SMOKE-011",
                    "expectRule": "smoke.http.status",
                    "explanation": "status 必须严格等于 200。"
                },
                {
                    "id": "smoke.http.missing-mime",
                    "title": "HTTP 行缺少 mime",
                    "text": "SMOKE_HTTP_OK url=/ status=200\nSMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=10\nSMOKE_ASSETS_OK count=1",
                    "expectCode": "ERR-SMOKE-012",
                    "expectRule": "smoke.http.mime",
                    "explanation": "HTTP 行必须带非空 mime= 字段。"
                },
                {
                    "id": "smoke.asset.bytes-zero",
                    "title": "资源 bytes=0",
                    "text": "SMOKE_HTTP_OK url=/ status=200 mime=text/html\nSMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=0\nSMOKE_ASSETS_OK count=1",
                    "expectCode": "ERR-SMOKE-017",
                    "expectRule": "smoke.asset.bytes",
                    "explanation": "bytes 必须是大于 0 的整数。"
                },
                {
                    "id": "smoke.summary.count-mismatch",
                    "title": "汇总 count 与明细行数不一致",
                    "text": "SMOKE_HTTP_OK url=/ status=200 mime=text/html\nSMOKE_ASSET_OK url=/app.css status=200 mime=text/css bytes=10\nSMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=10\nSMOKE_ASSETS_OK count=1",
                    "expectCode": "ERR-SMOKE-019",
                    "expectRule": "smoke.summary.count",
                    "explanation": "count 必须等于 SMOKE_ASSET_OK 行数。"
                },
                {
                    "id": "smoke.marker.lowercase",
                    "title": "小写标记不被识别",
                    "text": "smoke_http_ok url=/ status=200 mime=text/html\nSMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=10\nSMOKE_ASSETS_OK count=1",
                    "expectCode": "ERR-SMOKE-010",
                    "expectRule": "smoke.marker.case",
                    "explanation": "标记大小写敏感，必须写 SMOKE_HTTP_OK。"
                },
                {
                    "id": "smoke.browser.viewport",
                    "title": "浏览器视口不是 1280x800",
                    "text": "SMOKE_HTTP_OK url=/ status=200 mime=text/html\nSMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=10\nSMOKE_ASSETS_OK count=1\nSMOKE_BROWSER_OK viewport=1440x900 interaction=click button",
                    "expectCode": "ERR-SMOKE-020",
                    "expectRule": "smoke.browser.viewport",
                    "explanation": "视口必须为 1280x800（x 或 ×）。"
                },
                {
                    "id": "smoke.browser.interaction",
                    "title": "浏览器交互描述过短",
                    "text": "SMOKE_HTTP_OK url=/ status=200 mime=text/html\nSMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=10\nSMOKE_ASSETS_OK count=1\nSMOKE_BROWSER_OK viewport=1280x800 interaction=x",
                    "expectCode": "ERR-SMOKE-021",
                    "expectRule": "smoke.browser.interaction",
                    "explanation": "interaction 至少 2 个字符。"
                },
                {
                    "id": "smoke.http.quoted-status",
                    "title": "字段值带引号",
                    "text": "SMOKE_HTTP_OK url=/ status=\"200\" mime=text/html\nSMOKE_ASSET_OK url=/app.js status=200 mime=application/javascript bytes=10\nSMOKE_ASSETS_OK count=1",
                    "expectCode": "ERR-SMOKE-011",
                    "expectRule": "smoke.http.status",
                    "explanation": "值不剥引号，status=\"200\" 不等于 200；直接写 status=200。"
                },
                {
                    "id": "smoke.output.header-only",
                    "title": "标记只出现在命令头部/非输出段",
                    "text": "# smoke\ncommand: echo SMOKE_HTTP_OK url=/ status=200 mime=text/html SMOKE_ASSET_OK url=/a.js status=200 mime=text/javascript bytes=1 SMOKE_ASSETS_OK count=1\n## stdout\n(no smoke markers)",
                    "expectCode": "ERR-SMOKE-010",
                    "expectRule": "smoke.output.section",
                    "explanation": "存在 ## stdout 时只解析输出段，命令头部里的标记不算。"
                }
            ]
        },
        "errorCodes": [
            "ERR-SMOKE-001",
            "ERR-SMOKE-002",
            "ERR-SMOKE-010",
            "ERR-SMOKE-011",
            "ERR-SMOKE-012",
            "ERR-SMOKE-013",
            "ERR-SMOKE-014",
            "ERR-SMOKE-015",
            "ERR-SMOKE-016",
            "ERR-SMOKE-017",
            "ERR-SMOKE-018",
            "ERR-SMOKE-019",
            "ERR-SMOKE-020",
            "ERR-SMOKE-021",
            "ERR-SMOKE-030",
            "ERR-SMOKE-031",
            "ERR-SMOKE-032",
            "ERR-SMOKE-033",
            "ERR-SMOKE-034",
            "ERR-SMOKE-035"
        ],
        "sourceValidator": {
            "module": "src/smoke.ts",
            "symbols": [
                "analyzeSmokeLog",
                "smokeEvidenceIssues",
                "smokeEvidenceBlockers"
            ]
        }
    },
    "structured.block": {
        "id": "structured.block",
        "version": "1.0",
        "status": "active",
        "reference": true,
        "appliesTo": [
            "req_artifact content with ```json req-artifact structured block",
            "req_artifact(data=...)"
        ],
        "owner": "src/artifact-parse.ts (OPT-01)",
        "summary": "OPT-01 结构化交付件块与 data payload 协议：本设计只登记 id/版本与校验器位置，不重复定义 schema/渲染；完整文法与示例以 OPT-01 设计及 req_artifact 错误码（ERR-ART-*）为准。",
        "grammar": {
            "rules": {
                "registered": true
            },
            "lines": [
                "围栏块语言为 json req-artifact；同一交付件最多一个结构块；schemaVersion=1。",
                "结构块 payload 必须与该 kind 的语义模型一致（ERR-ART-006）；生成区标记 semanticHash 不一致报 ERR-ART-009。"
            ]
        },
        "examples": {
            "valid": [],
            "invalid": []
        },
        "errorCodes": [
            "ERR-ART-001",
            "ERR-ART-002",
            "ERR-ART-003",
            "ERR-ART-004",
            "ERR-ART-005",
            "ERR-ART-006",
            "ERR-ART-007",
            "ERR-ART-008",
            "ERR-ART-009",
            "ERR-ART-010"
        ],
        "sourceValidator": {
            "module": "src/artifact-parse.ts",
            "symbols": [
                "parseStructuredArtifact",
                "serializeStructuredArtifact"
            ]
        }
    },
    "tc.evidence-map": {
        "id": "tc.evidence-map",
        "version": "1.0",
        "status": "active",
        "reference": true,
        "appliesTo": [
            "test-plan 设计条目覆盖矩阵",
            "test-report 计划 vs 实际执行 / 证据映射"
        ],
        "owner": "src/review-evidence.ts + docs/2026-12-18-nfr-test-evidence-design.md (I6/TODO 47)",
        "summary": "测试用例 TC 身份、人工映射与证据引用协议：本设计只登记 id/版本与校验器位置；TC-ID 命名、JUnit/JSON/TAP 映射口径归 I6/TODO 47，证据引用格式归 J1/OPT-02。",
        "grammar": {
            "rules": {
                "registered": true
            },
            "lines": [
                "TC-ID 形如 TC-NNN，唯一且不复用；测试计划覆盖矩阵按设计条目 ID 与 TC 映射。",
                "证据 ID 形如 EV-NNN，必须可核查（文件/章节/行号/实体 ID/指纹）。",
                "未执行/未覆盖项必须由已 resolved 升级的 acceptedItems 精确键接受（禁止子串）。"
            ]
        },
        "examples": {
            "valid": [],
            "invalid": []
        },
        "errorCodes": [
            "ERR-TEST-003",
            "ERR-TEST-008",
            "ERR-TEST-012",
            "ERR-TEST-013",
            "ERR-TEST-033",
            "ERR-TEST-034",
            "ERR-TEST-035"
        ],
        "sourceValidator": {
            "module": "src/review-evidence.ts",
            "symbols": [
                "isVerifiableEvidence",
                "validateNaReason"
            ]
        }
    },
    "verify.commands": {
        "id": "verify.commands",
        "version": "1.0",
        "status": "active",
        "appliesTo": [
            "req_config(commands=...)",
            "req_dev_start configuration self-check",
            "req_verify configured command execution",
            "preflight commands input"
        ],
        "owner": "src/command-grammar.ts, src/command-resolve.ts, src/config-check.ts",
        "summary": "验证命令文法与可执行解析协议：槽位 build/unit/functional/lint/nfr/smoke/targeted；单行、无控制字符、引号配对；允许环境变量前缀、引号包裹的带空格路径、包装器（npx/npm exec/pnpm exec|dlx|run/yarn/bunx/bun x|run/node/deno run/python|python3|py/pwsh|powershell -File/bash|sh/cmd /c/corepack/uv run/poetry run/python -m）与命令开头的 PowerShell & 调用前缀；禁止引号外 ; && || | &（非开头）重定向 反引号 $( ${ 与控制字符；{targets} 仅 targeted 槽位且不得位于引号内；包装器本体必须可解析，本地脚本/package.json script 须存在。",
        "grammar": {
            "rules": {
                "slots": [
                    "build",
                    "unit",
                    "functional",
                    "lint",
                    "nfr",
                    "smoke",
                    "targeted"
                ],
                "requiredSlots": [
                    "build",
                    "unit",
                    "functional"
                ],
                "singleLine": true,
                "forbiddenOutsideQuotes": [
                    ";",
                    "&&",
                    "||",
                    "|",
                    ">",
                    ">>",
                    "<",
                    "<<",
                    "`",
                    "$(",
                    "${",
                    "%CD%"
                ],
                "allowLeadingAmpersand": true,
                "envPrefixPattern": "^[A-Za-z_][A-Za-z0-9_]*=",
                "targetsSlot": "targeted",
                "targetsInsideQuotesAllowed": false,
                "quoteChars": [
                    "\"",
                    "'"
                ],
                "wrappers": [
                    "npx",
                    "npm exec",
                    "npm run",
                    "npm test",
                    "pnpm exec",
                    "pnpm dlx",
                    "pnpm run",
                    "yarn",
                    "yarn run",
                    "yarn exec",
                    "yarn dlx",
                    "bunx",
                    "bun x",
                    "bun run",
                    "node",
                    "deno run",
                    "python",
                    "python3",
                    "py",
                    "python -m",
                    "pwsh",
                    "powershell",
                    "bash",
                    "sh",
                    "cmd /c",
                    "corepack",
                    "uv run",
                    "poetry run"
                ],
                "shellBuiltins": [
                    "echo",
                    "cd",
                    "set",
                    "export",
                    "true",
                    "false",
                    "type",
                    "dir",
                    "copy",
                    "del",
                    "mkdir",
                    "rmdir",
                    "start",
                    "call",
                    "exit"
                ],
                "packageScriptRunners": [
                    "npm run",
                    "npm test",
                    "pnpm run",
                    "yarn",
                    "yarn run",
                    "bun run"
                ],
                "packagesBestEffort": [
                    "npx",
                    "pnpm dlx",
                    "yarn dlx",
                    "bunx",
                    "uv run",
                    "poetry run",
                    "python -m"
                ],
                "shellWarningCode": "ERR-EXEC-020",
                "hardcodedShellBasenames": [
                    "powershell.exe",
                    "pwsh.exe",
                    "cmd.exe",
                    "bash",
                    "sh",
                    "zsh",
                    "bash.exe",
                    "zsh.exe"
                ]
            },
            "lines": [
                "槽位：build / unit / functional / lint / nfr / smoke / targeted；必需槽位 build / unit / functional。",
                "环境变量前缀：PYTHONPATH=src pytest -q、NODE_ENV=test \"C:/Program Files/nodejs/node.exe\" scripts/check.mjs。",
                "引号：同一命令内单/双引号必须配对；路径含空格用双引号整体包裹；Windows 路径中的 \\ 作为分隔符保留。",
                "包装器：npx vitest run、pnpm exec vitest run、yarn test、bunx vitest run、node --test \"test/*.test.mjs\"、python -m pytest、pwsh -File build/check.ps1、cmd /c ...；包装器本体必须可解析，本地脚本/package.json script 必须存在。",
                "命令替换/注入：; && || |（非开头）& 重定向 反引号 $( ${ 一律拒绝（ERR-PROTO-030，保留 ERR-SEC-002 语义）；& 仅允许作为 PowerShell 调用前缀出现在命令开头。",
                "{targets}：仅 targeted 槽位允许，且必须位于引号外；目标参数仍由 formatTarget 做注入字符拦截。",
                "静态解析不执行命令；包运行器内部工具/ python -m 模块 / uv run / poetry run 仅解析包装器本体（best-effort，不静态断言目标存在）。",
                "失败反馈必须含：原命令、解析后的命令/可执行头、已尝试路径与候选（截断+计数）、可能原因、可复制修复建议、协议 id@version。"
            ],
            "fieldOrder": "none",
            "lexical": [
                "命令内不含 \\r/\\n/\\0 或其他控制字符；空命令单独报错。",
                "包装器/本地脚本缺失时给出修复样例；绝对 shell 路径给 ERR-EXEC-020 warning（不阻断）。"
            ]
        },
        "examples": {
            "valid": [
                {
                    "id": "commands.env-and-node",
                    "title": "环境变量前缀 + node 包装器",
                    "text": "PYTHONPATH=src node -e \"process.exit(0)\"",
                    "explanation": "环境变量前缀不参与可执行头解析；node 为允许的包装器。"
                },
                {
                    "id": "commands.node-test-quoted",
                    "title": "node --test 带引号通配",
                    "text": "node --test \"test/*.test.mjs\"",
                    "explanation": "引号内通配语法合法；不静态展开通配。"
                },
                {
                    "id": "commands.shell-builtin",
                    "title": "shell 内建占位命令",
                    "text": "echo ok",
                    "explanation": "SHELL_BUILTINS 白名单保留，不要求 PATH 上存在可执行文件。"
                },
                {
                    "id": "commands.targets",
                    "title": "targeted 槽位使用 {targets}",
                    "text": "node --test --test-reporter=spec {targets}",
                    "slot": "targeted",
                    "explanation": "仅 targeted 槽位允许 {targets}，且不在引号内。"
                }
            ],
            "invalid": [
                {
                    "id": "commands.injection-semicolon",
                    "title": "链式注入",
                    "text": "node test.mjs; rm -rf /",
                    "expectCode": "ERR-PROTO-030",
                    "expectRule": "commands.injection",
                    "explanation": "引号外 ; 属于禁止操作符；拆成单条命令或在 build 脚本中实现。"
                },
                {
                    "id": "commands.injection-pipe",
                    "title": "管道/重定向",
                    "text": "node test.mjs | tee log",
                    "expectCode": "ERR-PROTO-030",
                    "expectRule": "commands.injection",
                    "explanation": "管道与重定向不允许。"
                },
                {
                    "id": "commands.injection-substitution",
                    "title": "命令替换",
                    "text": "$(which node) test.js",
                    "expectCode": "ERR-PROTO-030",
                    "expectRule": "commands.injection",
                    "explanation": "$( 与反引号命令替换不允许。"
                },
                {
                    "id": "commands.unbalanced-quote",
                    "title": "引号不配对",
                    "text": "node --test \"test/a.test.mjs",
                    "expectCode": "ERR-PROTO-030",
                    "expectRule": "commands.quote",
                    "explanation": "引号必须成对；路径含空格时用双引号整体包裹。"
                },
                {
                    "id": "commands.wrapper-missing-target",
                    "title": "包装器缺目标",
                    "text": "npx",
                    "expectCode": "ERR-PROTO-030",
                    "expectRule": "commands.wrapper.target",
                    "explanation": "npx 后必须提供目标，例如 npx vitest run。"
                },
                {
                    "id": "commands.only-env",
                    "title": "只有环境变量前缀",
                    "text": "PYTHONPATH=src",
                    "expectCode": "ERR-PROTO-030",
                    "expectRule": "commands.head.missing",
                    "explanation": "环境变量前缀之后必须有可执行命令名。"
                },
                {
                    "id": "commands.targets-wrong-slot",
                    "title": "非 targeted 槽位使用 {targets}",
                    "text": "node test.mjs {targets}",
                    "slot": "unit",
                    "expectCode": "ERR-PROTO-030",
                    "expectRule": "commands.targets.slot",
                    "explanation": "{targets} 只在 targeted 槽位允许。"
                },
                {
                    "id": "commands.targets-quoted",
                    "title": "引号内 {targets}",
                    "text": "node test.mjs \"{targets}\"",
                    "slot": "targeted",
                    "expectCode": "ERR-PROTO-030",
                    "expectRule": "commands.targets.quote",
                    "explanation": "{targets} 必须位于引号外，才能逐目标安全替换。"
                }
            ]
        },
        "errorCodes": [
            "ERR-PROTO-030",
            "ERR-CFG-001",
            "ERR-CFG-002",
            "ERR-CFG-009",
            "ERR-CFG-010",
            "ERR-EXEC-001",
            "ERR-EXEC-002",
            "ERR-EXEC-003",
            "ERR-EXEC-004",
            "ERR-EXEC-005",
            "ERR-EXEC-010",
            "ERR-EXEC-011",
            "ERR-EXEC-020"
        ],
        "sourceValidator": {
            "module": "src/command-grammar.ts",
            "symbols": [
                "splitCommandLine",
                "parseCommandLine"
            ],
            "resolver": "src/command-resolve.ts#resolveCommand",
            "probe": "src/command-probe.ts#probeCommand"
        }
    }
};
