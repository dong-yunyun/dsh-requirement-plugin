# 测试报告

## 1. 执行摘要
说明执行范围、环境、结论。

## 2. 用例结果
| TC | 结果 | 证据 | 备注 |
|---|---|---|---|
| TC-001 | 通过 | EV-001 | |

## 3. 缺陷
| BUG | 严重级别 | 状态 | 关联TC |
|---|---|---|---|
| BUG-001 | major | verified | TC-001 |

没有缺陷时写“无”。

## 4. NFR 验证结果
> H1/H5（TODO 51/54）：七列结果表。结论只接受严格枚举（通过/达标/pass 或 未通过/不通过/未达标/fail）；automated 行必须引用当前指纹、非 baseline、exit=0、purpose=nfr 且带实测值与阈值独立复算通过的 EV（EV 的 measurement/原始 JSON 为准；报告摘要与复算矛盾阻断）；review/manual 行引用评审记录（REVIEW:<stage>）或真人 acceptedItems 精确接受（nfr:<NFR-ID>:manual / nfr:<NFR-ID>:review），不得伪造 EV。零适用时写「零适用（经逐类挑战确认…）」不列行。

| NFR-ID | 实测值/分布 | 基线值/差值 | 阈值 | 环境摘要 | 证据ID | 结论 |
|---|---|---|---|---|---|---|
| NFR-001 | 183 ms (p95, n=30) | 175 ms（+8 ms） | <200ms | Node 22/Linux x64/4C8G | EV-012 | 通过 |

> NFR 结论含「未通过/不通过/未达标」不得按通过放行（ERR-NFR-027）；超阈值/exit 0 但自述 pass 由插件独立复算阻断（ERR-NFR-023/047）。

## 5. 最终结论
> 只接受严格枚举：`PASS` 或 `通过`（通过），`FAIL`/`不通过`/`未通过`/`失败`（不通过）。禁止否定词混写或子串判定；结论与结构化判定不一致会被拒绝（ERR-TEST-070）。

PASS

## 6. 代码指纹
说明最终代码指纹与最后一次成功功能测试的指纹。

## 7. 计划 vs 实际执行
> 逐条列出测试计划中的每个 TC 的计划与实际结果（通过/失败/未执行）、证据 ID；证据 ID 必须存在、非 baseline、exit=0、当前代码指纹且 kind ∈ functional/test/unit/targeted/smoke/nfr；结构化测试结果优先映射 TC，无结构化结果时必须在「证据映射/说明」写明测试名/断言与 TC 的对应（≥8 字符、非占位），否则 ERR-EVID-021；未执行项在「升级ID」列填写已解决的 ESC-xxx（需与 §8 对应），并在「接受项键」列写出被接受该 TC 的精确键（如 TC-001；与升级 acceptedItems 精确匹配，禁止子串）。所有计划 TC 都必须出现。

| TC | 计划 | 实际结果 | 证据ID | 证据映射/说明 | 升级ID | 接受项键 | 失败分类 |
|---|---|---|---|---|---|---|---|
| TC-001 | 通过 | 通过 | EV-001 | tests/subtract.test.js 断言 5-3 返回 2 | — | — | — |

> I9（TODO 64）：`失败分类` 取值 `—（通过）/ 既有失败 / 新增失败 / 已修复失败 / 未执行`，须与基线结构化失败签名和当前结构化结果一致（ERR-TEST-041）。

## 8. 未覆盖/未自动化条目

无。

> 非空时用 Markdown 表格逐条列出（列：条目、类别/原因、升级ID、接受项键、接受结论；直接写表头即可，不需要保留“无”）。`升级ID` 填 ESC-xxx；`接受项键` 填该升级 `acceptedItems` 中的精确规范键（ID 如 TC-009、UI-004，路径/命名空间如 file:src/a.css、scope:src/a.js、smoke:browser，或规范化 label；多值用 `、`；通配仅显式 `*`/`全部`），由真人通过 `req_escalate(action="resolve", acceptedItems=[...])` 解决并在 acceptedItems 中精确接受该键；否则校验 error（ERR-ESC-001/002/004），testing/GA 门禁阻断。正文只作说明，不参与匹配；未自动化、人工走查、无法测量等风险不得只写进风险条款或默认转嫁验收人。

> 正文风险行（表格外）必须同行写出 `升级ID` 与 `接受项键：<key1>、<key2>`（或紧凑写法 `ESC-001[TC-007]`）；只写 ESC ID 或一段说明文字不算接受。

## 9. 缺陷回归验证

> 逐条列出缺陷的修复影响面与分层回归证据（TS-19）。局部修复（impactScope=local）必须先有通过的 targeted 证据（`req_verify(scope="targeted", targets=[...])`，目标覆盖 linkedCase 与 affectedTests），再有通过的一次全局证据（functional/test）；全局影响修复（impactScope=global）直接全局一次。同一修复轮次（fixedAt + 当前代码指纹）只允许一次全局验证；新修复或新指纹开启新一轮。

| 缺陷 | 影响面（local/global） | affected NFR-ID（测试确认） | 局部证据（targeted） | 全局证据（每轮一次） | NFR 证据（基线/修复后/预算/环境） | red-green（复现TC/红灯EV/修复前指纹/绿灯EV/例外与确认） | 说明 |
|---|---|---|---|---|---|---|---|
| BUG-001 | global | NFR-001 | — | EV-001 | EV-009（baseline）/EV-010（after）；预算 abs 5ms；environmentHash 一致 | TC-003；EV-007（exit=1，pre-fix）；绿灯 EV-008 | 修复后全局回归一次通过 |

没有缺陷时写“无”。

> 缺陷 NFR 重验（H7）：开发在 req_defect(fix) 提出 affectedNfrIds，测试在 req_defect(verify) 确认/补全（无法判定扩为全部相关/适用 NFR；缩窄须依据且不得删除 release-blocker）；touchesExecutionPath 只映射性能/容量/资源域 NFR。性能/资源缺陷需同环境基线值+修复后值+回归预算（environmentHash/planHash 一致），跨环境必须重测基线；重跑保留全部尝试并分类，禁止 best-of-N。red-green（I7）：blocker/major 在修复前由测试运行 req_verify(scope="targeted", targets=[TC-xxx], defectId=..., phase="pre-fix") 采集失败证据，修复后同一 TC 通过；无法自动复现须登记 redGreenException（原因/最小复现步骤/req-tester 确认；blocker 另需真人 acceptedItems defect:<id>:red-green-exception）；回归 TC 必须保留在长期测试集。

## 10. 进程清收与泄漏检查（IMP-0038）

> 执行测试脚本后必须清理子进程、端口与临时文件并断言无残留；记录本轮的清理结果与对应证据（TS-20）。测试计划 §12 有对应方案即可引用。

| 资源类型 | 清理结果 | 无残留断言 | 证据/备注 |
|---|---|---|---|
| 子进程 | 已清理 | 无残留进程 | EV-001 |
| 端口 | 已释放 | 端口可重新绑定 | EV-001 |
| 临时文件 | 已删除 | 路径不存在 | EV-001 |

## 11. 异步生命周期与终态守卫（IMP-0044）

> 含连接/会话/异步生命周期的需求：报告须记录终态守卫用例结果与真实连接层冒烟回归结果（TS-21）；无此类生命周期时写「不适用：无连接/会话/异步生命周期」。

| 迟到/重复事件 | 期望 | 实际 | 证据 |
|---|---|---|---|
| 终态后收到连接关闭/超时回调 | 无操作且状态保持终态 | 通过 | EV-001 |

## 12. 实现补充用例

> append-only：测试实现/执行中发现新场景时在此登记（`SUP-NNN`，3 位唯一递增），不进入冻结 TC 身份，不得替代/删除/弱化冻结 TC，不得补冻结计划的 TDP 覆盖缺口；通过须有有效 EV（存在/非 baseline/exit=0/当前指纹）；未执行须关联已接受该 SUP 的升级。无则写「无」。

| 补充ID | 来源/触发原因 | 补充内容 | 关联设计条目/测试点 | 执行结果 | 证据 |
|---|---|---|---|---|---|
| SUP-001 | 执行中发现 REQ-001 边界未覆盖 | 输入 0 与 -0 返回 0 且符号保留 | TDP-003 / REQ-001 | 通过 | EV-005 |

## 13. 验证方式与范围裁剪
> H8（TODO 57）：独立验证为默认。release-blocker 级 NFR 默认由测试角色独立复测（req_tester 调用 req_verify，runBy.role=req-tester）。仅汇总开发证据时**必须**显式声明「验证方式：仅证据汇总」，列出裁剪范围（未独立复测的 TC/NFR/证据）、授权来源（resolved ESC acceptedItems 精确含 evidence-summary 或 evidence-summary:<NFR-ID>）与残余风险；不得写成「独立验证通过」，不得自动等同独立验证通过。

验证方式：独立验证
裁剪范围：无
残余风险：无
授权来源：无

## 14. 重跑记录
> OPT-07 / I9（TODO 25/64）：同指纹失败后重跑必须带 rerunReason 与 rerunCategory（environment/config/service-not-started/test-instability），只有 test-instability 记 flaky=true 并进一步归因 flakyCause（产品/测试脚本）；保留全部尝试并逐条列出，禁止 best-of-N/删除失败尝试/quarantine 静默消除；同一指纹重跑 >3 次需真人 acceptedItems 含 rerun:<槽位>:<指纹>。无重跑时写「无」。

| 证据ID | 槽位/目标 | 尝试 | 重跑类别 | 原因 | 前次失败证据 | 归因/失败签名 |
|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |

## 15. 辅助数据与探索式记录（可选）
> 行/分支覆盖率与 mutation 结果仅作发现未测区域的辅助，不替代需求覆盖与断言质量，不设统一阈值；探索式/人工测试记录操作/观察/结论/接受并关联 ESC 精确接受。无则写「无」。

无
