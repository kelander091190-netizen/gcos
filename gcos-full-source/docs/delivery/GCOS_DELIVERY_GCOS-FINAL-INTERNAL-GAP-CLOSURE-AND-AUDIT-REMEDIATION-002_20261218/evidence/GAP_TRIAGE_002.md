# GCOS 63 项内部缺口事实核验（REMEDIATION-002）

- 基线 HEAD：`bc1244df1530bd5678760e16444b4780bc5cd2fc`
- 核验时间：2026-12-18（Asia/Shanghai）
- 数据源：`docs/internal-readiness/final-internal-completion/GCOS_FINAL_INTERNAL_COMPLETION_MATRIX.csv`（143 行：PRD136 + NEW_GAP7）
- 测试证据（中间运行，2026-12-18 10:54:53）：`pnpm --filter @gcos/api test` 全量 Test Files 203 passed / 21 skipped，Tests 1843 passed / 218 skipped，EXIT 0。
- 测试证据（最终权威，2026-12-18 11:19，`evidence/API_FINAL_GATE_002.log`）：API typecheck EXIT 0、lint EXIT 0、`pnpm --filter @gcos/api test` **Test Files 206 passed / 21 skipped (227)，Tests 1871 passed / 218 skipped (2089)，EXIT 0**。最终数字取代中间运行；SKIP 均不计 PASS。新增覆盖来自本轮 Step-up 绑定/审计/并发测试与账户关闭卖家侧测试。

## 1. 核验方法

1. 读取矩阵 21 列，筛选 `当前状态 ∈ {PARTIAL, IMPLEMENTED_UNVERIFIED, NOT_IMPLEMENTED}` 且 `是否外部依赖 != YES` 且 `是否需ChatGPT决策 != YES`，得到 63 项。
2. 对每项的 `代码位置` / `现有测试` / `证据路径` 字段抽取路径并核对磁盘存在性。
3. 对存在测试文件的项目执行全量 API 测试，确认测试真实通过。
4. 对 `现有测试=NONE` 的项目检查是否实际已有测试文件被矩阵快照遗漏。
5. 不因“代码存在”直接改 DONE：仍按矩阵验收条件检查源码 + 单测 + 集成 + 运行证据 + 授权/决策边界。

## 2. 总体结论

| 项 | 数量 |
|---|---:|
| 矩阵总行数 | 143 |
| PRD136 | 136 |
| NEW_GAP | 7 |
| 可内部完成缺口 | 63 |
| 代码路径存在 | 60/63（FIN-005、OPS-005 为 STATIC_NO_MATCH，PAY-007 路径写法失效但测试存在） |
| 测试路径存在 | 53/63（其中 10 项矩阵写 NONE 但实际已有测试文件并通过） |
| 证据路径存在 | 60/63 |

矩阵快照中“PARTIAL”并不都等于“代码缺失”。大量项的真实阻塞原因是**授权/决策边界**（未授权 schema/API、未定价、生产持久化、真实 Provider、DEC-01…DEC-07），不是可在本轮内部完成的功能。按任务书要求，不得为提升完成率把这些项改为 DONE。

## 3. 矩阵写 NONE 但实际已有测试并通过的项目

| 需求 ID | 实际测试文件 | 运行结果 | 处理 |
|---|---|---|---|
| SUB-001 | `apps/api/src/unified/unified-domain.test.ts` | PASS（subscription and entitlement domain） | 状态保留 PARTIAL：持久化/API 仍受 schema 授权约束 |
| SUB-002 | 同上 | PASS | 状态保留 PARTIAL：lifecycle 为纯领域层，billing 未授权 |
| SUB-003 | 同上 | PASS | 状态保留 PARTIAL：价格未决策，preview 为 INTERNAL_SIMULATION |
| SUB-004 | 同上 | PASS | 状态保留 PARTIAL：API enforcement / persistence 未闭合 |
| USAGE-001 | 同上 | PASS（usage metering domain） | 状态保留 PARTIAL：durable repository 注入未授权 |
| USAGE-002 | 同上 | PASS | 状态保留 PARTIAL：alert 持久化未接线 |
| USAGE-003 | 同上 | PASS | 状态保留 PARTIAL：`NOT_PRICED` / `monetaryEffect=NONE`，不虚构价格 |
| AUTH-008 | 无 | 未运行 | 保留 PARTIAL：全量导出/删除编排未闭合 |
| FIN-005 | 无 | 未运行 | 保留 NOT_IMPLEMENTED：导出/期间锁定运行证据缺失 |
| OPS-005 | 无 | 未运行 | 保留 NOT_IMPLEMENTED：独立灾备演练未执行 |
| ADM-002 | 无 | 未运行 | 保留 PARTIAL：KYB 资料桥接不完整 |
| ADM-005 | 无 | 未运行 | 保留 PARTIAL：独立风险规则/评分缺失 |
| SEC-001 | 无 | 未运行 | 保留 PARTIAL：SDL 完整门禁未建立 |
| SEC-003 | 无 | 未运行 | 保留 PARTIAL：输入输出安全未完整验收 |
| SEC-005 | 无 | 未运行 | 保留 PARTIAL：统一日志检索不足 |
| OPS-004 | 无 | 未运行 | 保留 PARTIAL：历史恢复演练未执行 |
| AN-003 | 无 | 未运行 | 保留 PARTIAL：平台运营报表未完整验收 |

## 4. 分组结论

- **交易（9）**：源码与测试路径齐备；ORD-004、PAY-007、STORE-002 等 IMPLEMENTED_UNVERIFIED 需真实运行证据归档，不得直接升 DONE。
- **W3（2）**：STORE-002 的 W2 模板复制 API 已在最终提交实现（controller:383 / service:254 / compat matrix 5 项），W3 验收报告滞后已在 P0-A2 修正；仍保留 IMPLEMENTED_UNVERIFIED 直至浏览器证据归档。
- **SaaS（7）**：领域状态机、权益判定、用量幂等已有真实代码并通过单测；持久化/计费/API 授权与定价未决策，保持 PARTIAL。
- **后台（12）**：读面与状态变更多数存在；KYB 桥接、风险规则、审计检索等内部可完成部分需按任务书逐项收口；不得重新开发已完成页面。
- **账户（6）**：AUTH-008 等仍缺全量导出/删除编排；账户关闭前置检查已修（store:287），卖家侧检查由本轮 P0-3.2 处理。
- **运营（8）**：NOT-001/002/003、SUP-002/003 有源码+测试；OPS-004/005 需隔离恢复演练证据。
- **数据库（5）**：FIN-003/004/006、NEW_GAP-004 有源码+测试；FIN-005 仍缺运行证据。0067/0068 未授权，禁止自写迁移。
- **隐私（8）**：FILE-003/006、SEC-004/006/007 有源码+测试；SEC-001/003/005 需补统一门禁/检索证据。
- **灾备（6）**：OPS-001/002/003/006 有源码+测试；OPS-004/005 需恢复演练与容量证据。

## 5. 本轮处理原则

1. 不重写已通过模块；只做回归。
2. 对授权/决策阻塞项：产出决策证据包，状态保持原样，不擅自实施。
3. 对可内部完成项：优先补真实测试与运行证据，证据归档后再复评状态。
4. 所有 SKIP / NOT_RUN / BLOCKED 保持原语义，不计 PASS。
