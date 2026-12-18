// 由 scripts/gen-spec.mjs 生成，不要手改（改 spec/ 后运行 npm run gen:spec）
export interface ChecklistItem {
  id: string;
  item: string;
  /** Required for approval (default true). */
  required?: boolean;
  /** NA is allowed only when structured ApplicabilityFacts prove it is not applicable. */
  naAllowed?: boolean;
  /** Applicability fact key bound to this item (J1); no key = never NA. */
  naFactKey?: string;
  /** High-risk item: zero-finding approval needs counter-evidence. */
  counterProof?: boolean;
}

export const CHECKLISTS: Record<string, ChecklistItem[]> = {
  "clarification": [
    {
      "id": "CL-01",
      "item": "每条功能需求有唯一 ID、描述、验收标准、优先级"
    },
    {
      "id": "CL-02",
      "item": "功能原型完整：入口、角色、操作步骤、输入/输出示例、错误/边界示例"
    },
    {
      "id": "CL-03",
      "item": "范围内覆盖全部目标，范围外明确列出不做什么"
    },
    {
      "id": "CL-04",
      "item": "验收标准可观察、可测试、可判定"
    },
    {
      "id": "CL-05",
      "item": "澄清件与问答无模糊词；未替需求提出人决定技术栈（技术栈偏好必须已询问并记录）"
    },
    {
      "id": "CL-06",
      "item": "NFR 分析表按 16 类适用性审查表逐类判断适用性（适用行有唯一 NFR-ID（NFR-NNN）、指标/目标值/测量方法/证据模式/合法优先级；不适用行有影响面、可核查依据引用、反证/再评估触发条件，非占位）；零适用须 16 类逐类挑战全部 upheld 并显式确认（H3）"
    },
    {
      "id": "CL-07",
      "item": "所有澄清问题已回答，答案具体"
    },
    {
      "id": "CL-08",
      "item": "可行性结论明确（v2 严格枚举 feasible/conditional/not_feasible）；依据与风险须有实质内容；有条件可行时条件可接受且每条条件含可验证完成标准与确认记录"
    },
    {
      "id": "CL-09",
      "item": "识别状态/流程与关键边界，作为一阶段流程与状态设计输入"
    },
    {
      "id": "CL-10",
      "item": "阶段文档已归档到 docs/<需求ID>/"
    },
    {
      "id": "CL-11",
      "item": "技术栈偏好已作为阻塞问题询问需求提出人（阻塞问题、2–4 候选、推荐项与理由），答复已记录在澄清件 §技术栈；v2 必须绑定确认问题 Q-NNN、确认人、确认时间、确认项与插件确认记录（host-ui-answered 或显式标注 lead-attested）"
    },
    {
      "id": "CL-12",
      "item": "澄清角度覆盖表 ANG-01～ANG-14 齐全，每项有结论或『不适用：理由』"
    },
    {
      "id": "CL-13",
      "item": "§10 候选能力清单 ≥8 行、判定合法、不做/下期项已写入 §4 范围外；范围外 ≥5 条具体项"
    },
    {
      "id": "CL-14",
      "item": "已按 ANG-01～ANG-14 逐角度向需求提出人确认不做项，澄清件 §10 逐角度记录（每行有内容或『不适用：理由』）"
    },
    {
      "id": "CL-15",
      "item": "界面类需求已在澄清件声明「界面类需求：是/否」，并给出低保真界面示意图/页面流向图（可验证图代码块）与界面元素清单（元素ID | 区域 | 必需元素 | 状态 | 操作路径 | 目标视口）；非界面类需求不受此限",
      "required": false,
      "naAllowed": true,
      "naFactKey": "uiRequirement"
    },
    {
      "id": "CL-16",
      "item": "澄清件「验收口径语义」逐条 REQ 填写判定入口、边界条件、反证条件、阈值归属；四项均为可判定描述，不得为「无/待定/TBD/视情况」等占位（缺失/占位校验 error，IMP-0021）；v2 必须注明来源（提出人/既有契约/评审接受）与来源凭证（Q-NNN/CONF-NNN/文件#符号/评审阶段+round）"
    },
    {
      "id": "CL-17",
      "item": "设计可测性（测试设计隔离/TODO 45）：澄清验收标准与验收口径语义逐条可观察、可判定（能写出具体 oracle 与反证/边界）；不可判定项在澄清评审阻断或升级，不流向设计与测试；澄清件可确定性生成验收类 TDP 且无生成错误"
    },
    {
      "id": "CL-18",
      "item": "NFR 零适用可挑战结论（H3）：16 类适用性审查表齐全；适用项有指标/目标/测量/证据模式/优先级（阈值与级别由提出人/评审确认且有依据引用）；不适用项有影响面/可核查依据引用/反证触发条件且非占位；预检命中判不适用有机制级理由；零适用经 16 类逐类挑战全部 upheld 并显式确认（nfrApplicabilityConfirmed，挑战记录绑定交付件哈希/版本）；有适用项提交 nfrPriorityConfirmed"
    }
  ],
  "design-p1": [
    {
      "id": "P1-01",
      "item": "每个 REQ 至少映射一个 FP，每个 FP 至少映射一个 TP"
    },
    {
      "id": "P1-02",
      "item": "功能点不重叠、不遗漏"
    },
    {
      "id": "P1-03",
      "item": "DFX 设计以七维度结构化表核验（可靠性、性能、安全、可维护性、可测试性、可观测性、兼容性）：每行适用性为适用或不适用+具体理由，适用行有设计措施、关联 NFR-ID/RISK-NNN 与验证方式，不再按关键词数量判定"
    },
    {
      "id": "P1-04",
      "item": "每个适用 NFR-ID 有 DFX 设计响应与验证方式（按 NFR-ID 追踪，继承已确认的 NFR 适用性结论哈希，不新增未经确认的 NFR/阈值/优先级）",
      "required": false,
      "naAllowed": true,
      "naFactKey": "nfr.applicability"
    },
    {
      "id": "P1-05",
      "item": "流程与状态设计显式声明初始状态/终态/异常超时重复事件（或「无」），状态表含状态、事件、守卫、下一状态、动作且同 current+event 迁移确定、可达终态、终态不非法迁出且迟到事件有无操作/策略；无状态需说明理由"
    },
    {
      "id": "P1-06",
      "item": "可靠性设计使用结构化风险表：故障/风险 → 影响 → 设计措施 → 验证方式 → 适用性（不适用须具体理由），并覆盖重试/超时/幂等/降级/一致性",
      "required": false,
      "naAllowed": true,
      "naFactKey": "availability.reliability"
    },
    {
      "id": "P1-07",
      "item": "测试点可执行、可判定，追踪矩阵与正文一致",
      "counterProof": true
    },
    {
      "id": "P1-08",
      "item": "没有未解释的开放问题，未越界进入代码级实现"
    },
    {
      "id": "P1-09",
      "item": "现状与影响分析：使用 ci_codegraph/ast_search 或说明回退，结论可核查"
    },
    {
      "id": "P1-10",
      "item": "原流程复用与改造：识别现有流程/调用链、复用点、改造点、兼容边界，或说明无复用/改造理由"
    },
    {
      "id": "P1-11",
      "item": "变更影响矩阵已列出受影响的既有 REQ/FP/MOD/接口/状态/测试点，且受影响模块已就地扩展（CR 打开时）"
    },
    {
      "id": "P1-12",
      "item": "界面类需求已给出详细线框图/布局图（区域位置与层级、固定尺寸或栅格、最小视口、滚动策略、颜色/字体规范、状态样式）与交互流程状态矩阵（状态 | 触发 | 界面表现 | 操作 | 下一状态，每状态可判定）；非界面类需求不受此限",
      "required": false,
      "naAllowed": true,
      "naFactKey": "uiRequirement"
    },
    {
      "id": "P1-13",
      "item": "约束继承与新增：设计件有「约束继承与新增」分区表（约束 | 分类（继承自基线/新增/待定） | 来源/依据 | 接受项键）；新增约束标明来源或发起澄清；待定项非零须经 req_escalate 获真人裁决（resolved 且 acceptedItems 按精确键接受该项，来源列写出实际 ESC-NNN 并在「接受项键」列写出精确键；裁决正文 decision 不参与匹配、禁止子串），未裁决不得带入下游（IMP-0017/IMP-0034/TODO 35）"
    },
    {
      "id": "P1-14",
      "item": "现状/复用结构化代码引用：P1 §3/§4 有代码现状引用表（引用类型 | 路径 | 符号/入口 | 关系 | 目标（路径#符号） | 说明）与工具/降级表；existing 文件/符号真实存在，new 标明新建，关系有目标且未验证时有降级记录；只写 grep/codegraph/read 工具名不通过；确无现有实现须写「无现有实现：理由」"
    },
    {
      "id": "P1-15",
      "item": "状态图与风险/DFX 结构化：P1 显式声明初始状态/终态/异常超时重复事件（或「无」），同 current+event 迁移确定（或守卫+非确定说明）、状态可达且可达终态、终态不非法迁出且迟到事件有无操作/策略；§6 风险表（编号 | 风险/故障 | 影响 | 设计措施 | 验证方式 | 适用性）与 §7 七维度 DFX 表（维度 | 适用性 | 设计措施 | 关联 NFR-ID 或 RISK-NNN | 验证方式）逐行填写，不适用须具体理由，不按关键词数量判定"
    },
    {
      "id": "P1-16",
      "item": "设计可测性（TODO 45）：每个 REQ/FP/TP 与状态/异常/边界可观察、可判定（可写出正向与反向 oracle）；状态迁移/异常边界表可被确定性解析为 TDP；不可测项在评审阻断或升级"
    },
    {
      "id": "P1-17",
      "item": "NFR 适用性继承（H3）：设计件引用当前确认记录哈希（NFR 适用性结论：…（哈希 <h12>）），不新增未经确认的 NFR/类别/阈值/优先级；适用指标有 DFX 响应；设计特征未触发不适用类别（触发走 CR）；零适用不跳过 DFX 定性审查"
    }
  ],
  "design-p2": [
    {
      "id": "P2-01",
      "item": "每个 FP 映射到模块/文件，每个 TP 映射到 DTC"
    },
    {
      "id": "P2-02",
      "item": "接口包含签名、入参、出参、错误码、可见性、错误模型（type/when/retry/caller/negative）、兼容策略、调用方式/承载与调用方/消费端；占位符/空泛内容拒绝"
    },
    {
      "id": "P2-03",
      "item": "详细流程设计使用结构化表（步骤 | 输入 | 动作/处理 | 结果 | 副作用/错误），主流程 ≥1 表且异常/边界至少一个场景表，字段非占位",
      "counterProof": true
    },
    {
      "id": "P2-04",
      "item": "状态转移细化覆盖 P1 的每个 (current,event) 且 next 一致，守卫/处理/副作用细化到实现级并标所属模块；补充迁移仅使用已声明状态/事件；终态迟到事件有无操作自环或策略"
    },
    {
      "id": "P2-05",
      "item": "NFR/DFX 实现细化按 NFR-ID 覆盖每个适用指标并关联 MOD/文件路径或接口/配置（只覆盖适用指标，沿用已确认结论哈希；新增 NFR/特征须走 CR）",
      "required": false,
      "naAllowed": true,
      "naFactKey": "nfr.applicability"
    },
    {
      "id": "P2-06",
      "item": "白盒测试用例（WB = 白盒测试，不是工作包）覆盖分支、条件、边界、异常/错误分支，含覆盖点/方法/预期/反证条件；纯转发/声明式低风险模块可写「无独立 WB：理由」，高风险模块不得豁免；FP/TP/契约覆盖仍必填"
    },
    {
      "id": "P2-07",
      "item": "追踪矩阵完整：FP→MOD→WB、TP→DTC"
    },
    {
      "id": "P2-08",
      "item": "§13 开放问题逐行结构化并关联 Q-xxx/ESC-xxx，全部已解决且有依据（关联 Q 已答且处置合法，ESC resolved 且 acceptedItems 精确接受 design-open:OQ-xxx/open:OQ-xxx），或确为「无」；设计足以直接编码"
    },
    {
      "id": "P2-09",
      "item": "代码现状与影响：有结构化代码引用表（existing 文件/符号真实存在、new 标明新建）与工具/降级表；调用方、受影响既有测试、影响面已分析；只写工具名不通过"
    },
    {
      "id": "P2-10",
      "item": "原流程改造设计：改造前后流程、变更点（真实文件/符号）、数据/状态变化、兼容/回滚、回归影响与受影响既有测试完整；涉及既有改造时 §12 迁移须适用"
    },
    {
      "id": "P2-11",
      "item": "变更影响矩阵已列出受影响的既有 REQ/FP/MOD/接口/状态/测试点，且受影响模块已就地扩展（CR 打开时）"
    },
    {
      "id": "P2-12",
      "item": "界面类需求已为每个区域/元素/状态分配稳定 ID（UI-NNN），给出 DOM选择器/CSS/文件/接口字段/帧字段映射表（覆盖澄清件界面元素清单全部 UI-NNN），并列出交付文件清单（文件路径 | 职责 | 对应元素/区域）；非界面类需求不受此限",
      "required": false,
      "naAllowed": true,
      "naFactKey": "uiRequirement"
    },
    {
      "id": "P2-13",
      "item": "约束继承与新增：设计件有「约束继承与新增」分区表（约束 | 分类（继承自基线/新增/待定） | 来源/依据）；新增约束标明来源或发起澄清；待定项非零须经 req_escalate 获真人裁决，未裁决不得带入下游（IMP-0017/IMP-0034）"
    },
    {
      "id": "P2-14",
      "item": "字段级契约与错误模型：MOD 路径/职责/对应FP/入口或「无独立入口：理由」/白盒测试策略；IF 签名/入参/出参/错误码/可见性/错误模型（type/when/retry/caller/negative）/兼容策略/调用方式/消费端；WB/DTC 覆盖点/方法/步骤/预期/反证条件可观察（占位/空泛/同上拒绝）；错误码作用域/冲突/负向映射完整；§12 兼容/迁移/配置/可观测性结构化表（仅涉及旧数据/旧接口/既有改造时强制迁移/回滚/生效边界，配置项须默认值/生效边界/非法值处理）"
    },
    {
      "id": "P2-15",
      "item": "契约父子/类型/端点：IF→MOD（恰好 1）、FIELD→IF（恰好 1）、FRAME→IF/帧组（恰好 1）、UI→FIELD/FRAME（或静态：理由）、WB→MOD、DTC→TP；父引用缺失/类型错误/孤儿/环阻断；契约生产端/传输承载/消费端不得为空/占位，引用设计 ID 必须存在且类型正确；帧组父引用必须已声明"
    },
    {
      "id": "P2-16",
      "item": "代码现状/影响与改造引用：P2 §4/§5 有代码引用表与工具/降级表；existing 文件/符号真实存在，new 不存在，关系未验证时有降级/评审记录；受影响既有测试有依据；纯转发/声明式低风险模块「无独立 WB：理由」合规（有错误分支/契约端点/状态迁移/路由命令的高风险模块不得豁免），FP/TP/契约覆盖仍必填"
    },
    {
      "id": "P2-17",
      "item": "状态细化与开放问题：P2 状态表覆盖 P1 每个 (current,event) 且 next 一致（不改变更需 CR），P2 补充迁移使用已声明状态/事件；所属模块为 MOD 引用；守卫/处理/副作用为空须理由；终态迟到事件有自环或策略；§13 开放问题表逐行关联 Q-xxx/ESC-xxx，未解决/未答/ESC 未 resolved 或 acceptedItems 未精确接受 design-open:OQ-xxx 阻断，确无写「无」"
    },
    {
      "id": "P2-18",
      "item": "设计可测性（TODO 45）：全部 IF/FIELD/FRAME/UI/MOD 交付文件可观察、可验证（契约端点/映射文件/存在性判定明确）；可确定性生成 contract/error-boundary/state-transition/delivery-file TDP 且无错误"
    },
    {
      "id": "P2-19",
      "item": "NFR 适用性继承（H3）：沿用已确认结论哈希，NFR/DFX 实现细化只覆盖适用指标；零适用仍给 DFX 定性实现与残余风险；新增特征/新增 NFR 已走 CR 重新确认"
    }
  ],
  "code-review": [
    {
      "id": "CR-01",
      "item": "代码实现二阶段设计与需求"
    },
    {
      "id": "CR-02",
      "item": "正常、异常、边界、并发、幂等场景覆盖",
      "counterProof": true
    },
    {
      "id": "CR-03",
      "item": "构建与单测真实通过，证据可追溯"
    },
    {
      "id": "CR-04",
      "item": "开发视角功能测试充分"
    },
    {
      "id": "CR-05",
      "item": "输入校验、权限、注入、敏感数据已处理"
    },
    {
      "id": "CR-06",
      "item": "错误处理、日志、可观测性合理"
    },
    {
      "id": "CR-07",
      "item": "没有无关改动、范围蔓延、调试残留"
    },
    {
      "id": "CR-08",
      "item": "命名、结构、可维护性达标"
    },
    {
      "id": "CR-09",
      "item": "影响面证据：ci_codegraph_impact/ast_search 或回退说明"
    },
    {
      "id": "CR-10",
      "item": "AGENTS.md 已交付到代码目录根，覆盖架构/契约/命令/约束/扩展点"
    },
    {
      "id": "CR-11",
      "item": "内聚：新增/修改模块职责单一，同域能力扩展而非新建平行模块；超大文件/函数有拆分理由"
    },
    {
      "id": "CR-12",
      "item": "耦合：依赖方向未反转、未复制契约常量、跨模块只经公开接口/注入点"
    },
    {
      "id": "CR-13",
      "item": "复用：复用既有能力（给出文件:行号），同一逻辑仅 1 处实现，无复制粘贴等价实现；新建有「为何不能复用」说明"
    },
    {
      "id": "CR-14",
      "item": "契约接线：设计声明的每个接口字段/帧字段/界面元素都实现并断言了生产端→传输帧→消费端链路；仅测构造函数/纯函数不算覆盖，未接线即阻断",
      "counterProof": true
    },
    {
      "id": "CR-15",
      "item": "界面冒烟证据：界面类需求或含前端/静态资源变更的交付有当前代码指纹下通过的 smoke 证据（日志含 SMOKE_HTTP_OK、SMOKE_ASSETS_OK 与逐资源 SMOKE_ASSET_OK 断言；有浏览器时含 SMOKE_BROWSER_OK viewport=1280x800 interaction=...；无浏览器时已由真人 acceptedItems 接受 smoke:browser）；仅静态源码断言不算",
      "required": false,
      "naAllowed": true,
      "naFactKey": "uiOrFrontendAsset"
    },
    {
      "id": "CR-16",
      "item": "设计—实现文件清单一致：设计声明的必需交付文件（MOD 路径、界面元素映射文件、交付文件清单）均实际存在于代码目录且非空，缺失项已由真人升级接受（file:<path>）或经变更流程改写设计；界面元素/接口条目均已映射到实现文件与测试",
      "counterProof": true
    },
    {
      "id": "CR-17",
      "item": "检视目标（新需求 workflowVersion>=2）：代码评审=第一方产品源码 + 构建/工具脚本 + 构建/工具配置 + 依赖清单与锁文件（各自独立类别，不混为 source，全部进入 diff 与评审失效指纹）；测试代码评审仅测试源码；第三方依赖/工具链缓存、产物、证据、文档已排除并在评审材料「已排除的第三方/非源码交付件」段落逐项说明（路径/数量/原因），未被静默省略；旧需求（legacy）按旧范围并给 warning；设计交付文件清单外的产品源码改动已阻断或获真人 acceptedItems(scope:<path>) 精确接受"
    },
    {
      "id": "CR-18",
      "item": "构建与工具链原则（IMP-0045）：区分自研源码与可重建依赖/工具链缓存——源码与仓库根 build/ 构建脚本入库，有官方来源的依赖/工具链构建阶段下载、本地缓存可复用但不入库，缓存/工具链目录只留本地且被忽略规则覆盖（已入索引的用 git rm --cached 移出索引并保留本地缓存）；版本可复现——依赖锁文件入库、git 依赖固定 commit/tag、工具链固定版本文件（如 .nvmrc / rust-toolchain.toml）；构建脚本目录（build/）与缓存清理命令（如 build/<script> -Clean）真实存在且可执行、清理不删源码与锁文件；配置命令/生成脚本不硬编码具体 shell 路径（powershell.exe / cmd.exe / /bin/bash），跨平台入口用 Node 或 ComSpec/SHELL 探测；明确构建阶段网络边界与运行时是否依赖网络；忽略规则与构建/开发文档（README.md、AGENTS.md）已同步更新；dev-report §8 与仓库实际一致"
    },
    {
      "id": "CR-19",
      "item": "oracle 强度与弱断言（I8，TODO 63）：产品代码内的测试/断言能区分正确与错误实现；禁止/标记 expect(true)、assert(true)、仅检查调用/文件存在/构造函数/truthy 等弱 oracle；关键状态/错误码/数据一致性有具体期望；高风险核心逻辑说明反例/变异思路；发现弱 oracle 须给 finding 或说明为何足够；不设统一覆盖率/变异硬阈值"
    }
  ],
  "test-code-review": [
    {
      "id": "TR-01",
      "item": "测试代码可读、结构清晰、命名明确"
    },
    {
      "id": "TR-02",
      "item": "断言明确，覆盖正常、异常、边界"
    },
    {
      "id": "TR-03",
      "item": "未修改产品代码或绕过产品逻辑"
    },
    {
      "id": "TR-04",
      "item": "覆盖关键 REQ/TP，且与测试计划一致"
    },
    {
      "id": "TR-05",
      "item": "可维护、无重复/脆弱断言/调试残留"
    },
    {
      "id": "TR-06",
      "item": "测试覆盖全部契约接线项（IF/字段/帧字段/界面元素的生产端→传输帧→消费端）与设计条目覆盖矩阵的全部设计条目，并含存在性/负向用例",
      "counterProof": true
    },
    {
      "id": "TR-07",
      "item": "测试代码检视范围仅测试源码交付件（diff 只含测试源码）；第三方/非源码交付件已在「已排除的第三方/非源码交付件」段落列明（路径/数量/原因），测试阶段未修改产品源码（或改动路径已单列核对）"
    },
    {
      "id": "TR-08",
      "item": "测试代码忠实实现冻结测试计划与设计 oracle（TODO 48）：逐 TC 断言正向与反向/边界 oracle 且强度不弱于计划（无实现镜像、无恒真/仅调用/仅存在弱断言、无删除/跳过冻结 TC）；未依据实现现状降低设计期望；实现补充用例已标注且规范"
    },
    {
      "id": "TR-09",
      "item": "TC 身份映射完整（TODO 48）：每个冻结 TC 至少映射一个测试（测试名/注释/describe 含 TC-ID），无孤儿 TC 引用、无一个测试条目映射多个 TC；映射与测试报告/结构化结果一致；测试未引用不存在的 TC"
    },
    {
      "id": "TR-10",
      "item": "oracle 强度与弱断言（I8，TODO 63）：关键断言能区分正确与错误实现（正常+异常+边界断言；禁止/标记 expect(true)、assert(true)、仅检查调用/文件存在/构造函数/truthy 而无业务结果断言）；关键状态/错误码/数据一致性有具体期望；存在性/负向断言能区分实现缺失与实现存在但错误；高风险核心逻辑说明反例/变异思路；发现弱 oracle 须给 finding 或说明为何该断言足够；覆盖率/变异数据仅辅助，不得替代需求覆盖与断言质量"
    }
  ],
  "simple-design": [
    {
      "id": "SM-01",
      "item": "功能需求有唯一 REQ ID、描述、可判定的验收标准与优先级；范围外明确列出不做内容且非空"
    },
    {
      "id": "SM-02",
      "item": "功能原型含入口与角色、操作步骤、输入/输出示例、错误与边界示例，验收可判定"
    },
    {
      "id": "SM-03",
      "item": "设计要点含 FP→TP、关键流程/状态（或说明无状态）、模块/文件/接口要点，足以直接编码"
    },
    {
      "id": "SM-04",
      "item": "NFR 与设计响应按 16 类适用性审查表逐类判断适用性（适用行有 NFR-ID、目标值/测量方法/设计措施/优先级；不适用行有影响面/依据/反证触发条件，非占位）；零适用须逐类挑战确认（H3）",
      "required": false,
      "naAllowed": true,
      "naFactKey": "nfr.applicability"
    },
    {
      "id": "SM-05",
      "item": "追踪矩阵覆盖 REQ→FP→TP，且与正文一致"
    },
    {
      "id": "SM-06",
      "item": "风险/假设已列出，范围冻结声明存在，可行性成立（评审确认）；v2 可行性须用严格枚举、依据/风险正文非空、条件含完成标准"
    },
    {
      "id": "SM-07",
      "item": "简易设计已记录需求提出人确认的技术栈（§1.1），且与实现一致；v2 绑定确认问题 Q-NNN、确认人、确认时间、确认项与确认记录"
    },
    {
      "id": "SM-08",
      "item": "简易设计已按 ANG-01～ANG-14 覆盖澄清角度（可集中在 §1.1 澄清结论或 §7 假设），每项有结论或不适用+理由"
    },
    {
      "id": "SM-09",
      "item": "简易设计 §3 范围外 ⊇ 澄清结论中的不做项（或 ≥5 条具体不做项），且未把不做能力写进 §5.1 功能点"
    },
    {
      "id": "SM-10",
      "item": "简易设计 §3 或 §1.1 已按 ANG 逐角度记录提出人确认的不做项"
    },
    {
      "id": "SM-11",
      "item": "简易模式的变更影响已在 §1.1/§5.3 就地扩展既有模块（CR 打开时）"
    },
    {
      "id": "SM-12",
      "item": "界面类需求已在简易设计声明「界面类需求：是/否」，并给出界面示意图与元素清单（UI-NNN）、布局与状态矩阵、界面元素映射表（DOM/CSS/文件/字段）与交付文件清单；非界面类需求不受此限",
      "required": false,
      "naAllowed": true,
      "naFactKey": "uiRequirement"
    },
    {
      "id": "SM-13",
      "item": "约束继承与新增：简易设计有「约束继承与新增」分区表（约束 | 分类（继承自基线/新增/待定） | 来源/依据）；新增约束标明来源或发起澄清；待定项非零须经 req_escalate 获真人裁决，未裁决不得带入下游（IMP-0017/IMP-0034）"
    },
    {
      "id": "SM-14",
      "item": "简易设计「验收口径语义」逐条 REQ 填写判定入口、边界条件、反证条件、阈值归属；四项均为可判定描述，不得为「无/待定/TBD/视情况」等占位（缺失/占位校验 error，IMP-0021）；v2 注明来源与来源凭证"
    },
    {
      "id": "SM-15",
      "item": "简易设计路径/模块/开放问题/风险同口径（按简易模板裁剪）：模块路径与职责非占位、入口/导出或「无独立入口：理由」；契约三端非空且引用存在；§15 开放问题逐行关联 Q-xxx/ESC-xxx，未解决/未答/ESC 未接受 design-open:OQ-xxx 阻断，确无写「无」；NFR 设计响应/风险非占位"
    },
    {
      "id": "SM-16",
      "item": "界面类需求 mapping（若适用）：UI 元素映射表含 DOM选择器/CSS、真实文件、接口字段/帧字段（或「静态：理由」）、状态、关键操作与反例（或「反例：不适用：理由」）；交付文件清单真实相对路径且与代码目录一致"
    },
    {
      "id": "SM-17",
      "item": "设计可测性（TODO 45）：同 P1-16/P2-18 的简易合并口径：设计条目可观察、可判定，可生成 TDP 且无错误；不可测项在简易评审阻断或升级"
    },
    {
      "id": "SM-18",
      "item": "NFR 零适用可挑战结论（H3）：简易设计 16 类适用性审查表齐全（理由可简短但不可缺失）；不适用行有影响面/依据/反证；适用行有指标/目标/测量/设计措施/证据模式/优先级；零适用经逐类挑战全部 upheld 并显式确认；有适用项提交 nfrPriorityConfirmed"
    }
  ],
  "test": [
    {
      "id": "TS-01",
      "item": "测试计划独立设计，不直接套用开发视角用例"
    },
    {
      "id": "TS-02",
      "item": "覆盖全部 TP 与 REQ"
    },
    {
      "id": "TS-03",
      "item": "包含正常、异常、边界、回归用例"
    },
    {
      "id": "TS-04",
      "item": "每个适用 NFR 指标有验证方法与证据（review 类写评审/结构测试承载；零适用写「零适用（经逐类挑战确认）」+确认记录哈希，不得编造指标）"
    },
    {
      "id": "TS-05",
      "item": "所有用例执行并有结果"
    },
    {
      "id": "TS-06",
      "item": "缺陷可复现、有关联用例和严重级别"
    },
    {
      "id": "TS-07",
      "item": "所有缺陷验证关闭"
    },
    {
      "id": "TS-08",
      "item": "最终代码指纹与最后一次成功功能测试一致"
    },
    {
      "id": "TS-09",
      "item": "回归范围基于影响面分析，而不是只按 TP 列表"
    },
    {
      "id": "TS-10",
      "item": "§8.1 的 M-01～M-10 全部过一遍，逐项有适用性判断与代表性 TC 或不适用理由"
    },
    {
      "id": "TS-11",
      "item": "§8.2 的 H-01～H-22 全部过一遍，逐类有触发问句、产出 TC 或「不适用/无产出理由」；不得跳行"
    },
    {
      "id": "TS-12",
      "item": "§9 覆盖矩阵逐条 REQ 的验收标准都有 TC 与执行证据（REQ→验收→TC→EV 可追溯）"
    },
    {
      "id": "TS-13",
      "item": "§10 进入/退出准则、缺陷分级与回归范围依据明确"
    },
    {
      "id": "TS-14",
      "item": "§6 设计条目覆盖矩阵齐备：注册表中的全部 REQ/FP/TP/MOD/IF/WB/DTC/契约项（字段/帧/界面元素）都有对应 TC 与证据/断言，缺项阻断；不得只覆盖已实现部分"
    },
    {
      "id": "TS-15",
      "item": "§7 存在性/负向测试：设计存在但当前实现可能缺失的条目（文件/模块存在、路由返回、资源可加载、字段/帧字段存在、界面元素可见、点击有响应）均有存在性/负向用例，缺实现时用例必须失败"
    },
    {
      "id": "TS-16",
      "item": "测试报告「计划 vs 实际执行」列出全部计划 TC 的结果与证据；未覆盖/未自动化/人工走查/无法测量条目逐条在「未覆盖/未自动化条目」带升级ID（ESC-xxx）与「接受项键」列（精确键，如 TC-009/UI-004/人工走查），指向已 resolved 且 acceptedItems 精确接受该键的真人裁决（禁止子串/正文匹配；正文说明不参与判定），未执行 TC 必须在「接受项键」列精确含该 TC-ID；不得只写进风险"
    },
    {
      "id": "TS-17",
      "item": "§11 契约接线矩阵：全部接口字段/帧字段/界面元素都有生产端→传输帧→消费端端到端断言与对应 TC；仅测构造函数/纯函数不算覆盖；无契约项须显式写「不适用：无接口/帧/界面字段」"
    },
    {
      "id": "TS-18",
      "item": "界面类交付真实入口冒烟证据：当前代码指纹下通过的 smoke 证据（SMOKE_HTTP_OK / SMOKE_ASSETS_OK / 逐资源 SMOKE_ASSET_OK；有浏览器时 SMOKE_BROWSER_OK 1280x800 + 关键交互；无浏览器时真人 acceptedItems 接受 smoke:browser）；仅源码静态断言不算，缺失/失败阻断",
      "required": false,
      "naAllowed": true,
      "naFactKey": "uiOrFrontendAsset"
    },
    {
      "id": "TS-19",
      "item": "缺陷回归分层：局部修复先跑受影响测试（targeted 证据覆盖 linkedCase/affectedTests，exit=0、当前指纹、晚于修复），局部通过后再执行一次全局验证（functional/test）；全局影响修复直接全局一次；同一修复轮次（fixedAt+当前指纹）第二次全局运行/证据被拒绝，新修复或新指纹开启新一轮；测试报告「缺陷回归验证」章节记录缺陷/影响面/局部证据/全局证据（每轮一次）；触及执行路径的修复或需求存在 NFR 指标时须有当前指纹下通过、修复后的 nfr 证据，否则缺陷验证被拒绝"
    },
    {
      "id": "TS-20",
      "item": "进程清收与泄漏检查：测试脚本清理自身启动的子进程/端口/临时文件并在收尾断言无残留（失败或超时也清理）；测试计划与测试报告包含「进程清收与泄漏检查」章节与结果（IMP-0038）"
    },
    {
      "id": "TS-21",
      "item": "异步生命周期与终态守卫：含连接/会话/异步生命周期的需求，设计含终态入口守卫与状态迁移表，测试计划/报告有迟到/重复/乱序事件（连接关闭、异步回调、超时定时器）对应 TC，且真实连接层冒烟纳入回归（IMP-0044）",
      "required": false,
      "naAllowed": true,
      "naFactKey": "asyncLifecycle"
    },
    {
      "id": "TS-22",
      "item": "构建与工具链原则验证（IMP-0045）：实际执行缓存清理命令（如 build/<script> -Clean）成功且清理后可重新构建（可复现构建）；依赖锁文件与工具链固定版本文件（如 .nvmrc / rust-toolchain.toml）已入库，git 依赖固定到 commit/tag；node_modules/、.rust/ 等缓存/工具链目录未入 git 索引且被忽略规则覆盖；配置命令/生成脚本不含硬编码具体 shell 路径（powershell.exe / cmd.exe / /bin/bash），跨平台入口用 Node 或 ComSpec/SHELL 探测；构建阶段网络边界与运行时网络说明与 dev-report §8 一致；构建/开发文档与 AGENTS.md 已同步"
    },
    {
      "id": "TS-23",
      "item": "测试设计来自设计隔离（TODO 44/45）：由 design-isolation assignment 的 req-tester 仅依据设计侧材料（req_test_basis 已取完全部页面，材料摘要与 TDP 目录摘要写入计划）形成；每个 TDP 至少一个 TC、每个 TC 列出 TDP，正向/反向/边界 oracle 具体可判定（非占位/非空泛/非实现镜像），TC 依据设计陈述而非实现文件/函数名/内部结构；隔离 assignment 由插件在 Host 工具层强制收口（restrict 屏蔽继承工具 + guard 拒绝非白名单插件工具 + getAll 校验可见工具集；无文件/搜索/shell/写入/提问/子代理；toolPolicy 快照由插件计算并标注非 Host 签发证明），计划由该隔离 assignment 提交并冻结"
    },
    {
      "id": "TS-24",
      "item": "测试计划冻结与实现分离（TODO 46/47）：冻结后的 test-plan 未被测试实现者修改（当前哈希=冻结哈希）；测试实现按冻结计划执行，测试代码含 TC-ID 稳定映射并覆盖全部冻结 TC（无孤儿/一测试多 TC）；新场景只通过 test-report「实现补充用例」（SUP-NNN append-only，含来源/关联/结果/证据）追加，不替代/删除/弱化冻结 TC；报告每个冻结 TC 有有效 EV 与证据映射；隔离策略已释放（disposer 生效、getAll 恢复基线）、隔离 assignment 已关闭、实现 assignment 为普通 req-tester"
    },
    {
      "id": "TS-25",
      "item": "NFR 结论与测试一致（H3）：测试计划/报告与 NFR 适用性结论一致——零适用写「零适用（经逐类挑战确认）」+确认记录哈希，不编造指标；适用指标有验证方案/结果（review 类以评审/结构测试证据覆盖，automated 类按适用优先级要求 nfr 证据）；记录绑定一致"
    },
    {
      "id": "TS-26",
      "item": "NFR 证据与实测值（H1/H5，TODO 51/54）：每个适用 NFR 有当前指纹、非 baseline、exit=0、purpose=nfr、nfrId 精确匹配且带实测值摘要的证据；报告七列表（NFR-ID|实测值/分布|基线值/差值|阈值|环境摘要|证据ID|结论）与 EV 独立复算一致；自述 verdict/exit 0 不能覆盖超阈值；environmentHash/planHash 与原始样本可核；review/manual 须引用评审记录或真人 acceptedItems 精确接受；结论严格枚举（未通过/不通过/未达标不算通过）"
    },
    {
      "id": "TS-27",
      "item": "NFR 测量方案与风险域（H4/H6，TODO 53/55）：计划 §3 按八列测量方案逐适用 NFR 填写（NFR-ID/场景/工作负载与数据/环境/测量口径/阈值与基线/执行映射/证据与判定）；release-blocker/required 完整，observational 可轻量；性能/容量/资源类含负载/环境/样本/聚合/预热，可靠性含故障注入/恢复目标/数据完整性，安全/隐私含反证/负面场景，易用性含人工走查与接受；执行映射绑定计划 TC-ID/槽位/证据模式；不新增固定槽位（environment 可选）"
    },
    {
      "id": "TS-28",
      "item": "缺陷 affectedNfrIds 重验与同环境对比（H7，TODO 56）：缺陷受影响 NFR 由开发提出、测试确认/补全（无法判定扩为全部相关/适用 NFR；缩窄有依据且不删 release-blocker）；touchesExecutionPath 只触发性能/容量/资源域；受影响 NFR 有修复后有效 nfr 证据；性能/资源缺陷有同 environmentHash/planHash 的基线值与修复后值、回归预算，跨环境重测基线；保留全部尝试并分类，无 best-of-N/删除失败证据"
    },
    {
      "id": "TS-29",
      "item": "独立验证与上线后闭环（H8，TODO 57）：release-blocker NFR 默认由测试角色独立复测（Evidence.runBy 记录执行者，不信任调用方自报）；仅汇总开发证据时报告「验证方式与范围裁剪」显式声明「仅证据汇总」、裁剪范围、授权 ESC acceptedItems（evidence-summary）与残余风险，不得写成独立验证通过；高风险可靠性/性能/兼容性 release-blocker NFR 的 GA 文档含上线后监控指标/告警阈值/观察期/回滚条件（低风险不强制；可被 post-release:<ID> 接受）"
    },
    {
      "id": "TS-30",
      "item": "TC↔EV 证据有效性与严格结论（I1/I6，TODO 58/61）：每个计划/冻结 TC 最终为有效通过、有效失败并阻断或未执行且被精确接受；证据存在/非 baseline/exit=0/当前指纹/用途匹配/结构化或人工映射到该 TC（EV-999、借用 build EV、共享 EV 无映射均阻断）；报告用例结果、计划 vs 实际、结构化结果三方一致；最终结论与 NFR 结论严格枚举，否定词不判通过"
    },
    {
      "id": "TS-31",
      "item": "统一阶段证据矩阵与评审后变更（I3/I4，TODO 59/60）：testing/GA 有当前指纹有效的 build、unit、functional（或显式 aggregates 配置 + 结构化 phases 证明聚合）、适用 smoke、有效 NFR 证据与缺陷回归证据；缺项给出下一步；评审批准后代码/测试变化按影响面重审或按低风险批次处置（断言删除/契约/共享状态须完整重审）；test-report 仅 release-blocker/高风险/带人工豁免按需独立评审"
    },
    {
      "id": "TS-32",
      "item": "缺陷 red-green 链（I7，TODO 62）：blocker/major 或有自动复现条件的缺陷记录 preFixFingerprint + 复现 TC 失败证据（phase=pre-fix，exit≠0，绑定该缺陷）→ fix → 同一复现 TC 修复后通过（targeted + affectedTests）→ 必需全局验证；无法自动复现登记 redGreenException（原因/最小复现步骤/req-tester 确认；blocker 另需真人 acceptedItems defect:<id>:red-green-exception）；不得伪造/借用 pre-fix 证据；回归测试保留在长期测试集；关闭确认针对原根因"
    },
    {
      "id": "TS-33",
      "item": "执行层确定性与归因（I9，TODO 64）：测试计划「执行环境与确定性」记录环境/依赖与版本/数据快照/随机种子/时间时区/并发隔离/独立重跑/清理；用例可独立重跑不依赖顺序；基线失败按 TC+失败签名记录，报告区分既有失败/新增失败/已修复失败并与结构化结果一致；flaky 重跑保留全部尝试并按 rerunCategory/flakyCause 归因（无原因/无限重试/quarantine 静默消除阻断）；关键/高风险用例默认测试角色独立执行，复用开发证据按「仅证据汇总」标记"
    },
    {
      "id": "TS-34",
      "item": "oracle 强度与风险削减（I8，TODO 63，部分采纳）：关键断言能区分正确与错误实现（非 expect(true)/仅调用/仅文件存在/仅构造等弱 oracle）；弱 oracle 列 warning 由评审补充 finding；高风险核心逻辑按计划/评审可选小范围 mutation testing，存活变异转 finding 或接受残余风险，不设统一覆盖率/变异硬阈值；覆盖率仅辅助不替代需求覆盖；探索式/人工测试保留结构化记录并关联精确接受，不作为默认放行出口"
    }
  ],
  "improvement": [
    {
      "id": "IM-01",
      "item": "只提炼与项目无关的通用模式"
    },
    {
      "id": "IM-02",
      "item": "不包含项目名、客户名、需求/评审/缺陷 ID、功能名、文件路径、代码、URL、人员姓名"
    },
    {
      "id": "IM-03",
      "item": "每条有根因、建议、目标资产"
    },
    {
      "id": "IM-04",
      "item": "单次 minor 不作为改进项"
    },
    {
      "id": "IM-05",
      "item": "每次最多 10 条"
    }
  ]
};

export const CHECKLIST_RANGES: Record<string, string> = {
  "CL": "CL-01..CL-18",
  "P1": "P1-01..P1-17",
  "P2": "P2-01..P2-19",
  "CR": "CR-01..CR-19",
  "TR": "TR-01..TR-10",
  "SM": "SM-01..SM-18",
  "TS": "TS-01..TS-34",
  "IM": "IM-01..IM-05"
};

/** CL → CL-01..CL-16: computed from the spec checklist, never hand-written. */
export function checklistRange(prefix: string): string {
  return CHECKLIST_RANGES[prefix] ?? prefix;
}

/** Expand `{{checklistRange:XX}}` tokens in briefs/personas/templates. */
export function expandChecklistPlaceholders(text: string): string {
  return text.replace(/\{\{checklistRange:([A-Za-z0-9_-]+)\}\}/g, (_match, prefix: string) =>
    CHECKLIST_RANGES[prefix] ?? `{{checklistRange:${prefix}}}`,
  );
}
