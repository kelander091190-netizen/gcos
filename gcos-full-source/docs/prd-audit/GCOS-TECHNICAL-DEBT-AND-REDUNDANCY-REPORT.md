# GCOS 技术债与冗余报告（GCOS-TECHNICAL-DEBT-AND-REDUNDANCY-REPORT）

任务：`GCOS-PRD-FULL-SCOPE-TRACEABILITY-AND-REMAINING-WORK-AUDIT-001`　审计基线：`GCOS_BACKUP_20261206_015053`　性质：只读审计

> 边界：本报告只识别与登记，不删除/清理任何文件。按 POLICY-004，历史备份与旧构建产物只读保留；启动入口仅引用正式 `dist`。

## 1. 过时构建产物（可归档，不删除）

实测目录与体积（`du -sh`）：

| 目录 | 体积 | 启动入口是否引用 | 处理建议 |
|---|---:|---|---|
| `apps/api/dist` | 6.9M | **是**（`package.json: start=node dist/main.js`） | 唯一正式产物，保留 |
| `apps/api/dist_pre_final_20261204` | 5.0M | 否 | 归档标识，不删 |
| `apps/api/dist_pre_p0a_r1_20261205` | 5.1M | 否 | 归档标识，不删 |
| `apps/api/dist_pre_consolidated_20261205` | 5.2M | 否 | 归档标识，不删 |
| `apps/api/dist_pre_consolidated_2_20261205` | 5.2M | 否 | 归档标识，不删 |
| `apps/api/dist_pre_consolidated_3_20261205` | 5.2M | 否 | 归档标识，不删 |
| `apps/web/.next` | 226M | **是**（`next start`） | 唯一正式产物，保留 |
| `apps/web/.next_pre_final_20261204` | 195M | 否 | 归档标识，不删 |
| `apps/worker/dist` | 99K | **是** | 保留 |
| `apps/worker/dist_pre_final_20261204` | 42K | 否 | 归档标识，不删 |

合计约 447MB 旧产物 + 232MB 正式产物。旧产物存在的真实风险是**证据污染/误启动**：历史 `dist_pre_final_20261204` 曾含旧 `GCOS_CASH_CLEARING` UNKNOWN 恢复分支，P0-A-R1 已通过非破坏性归档 + 官方 build 使当前 `dist` 安全对齐（SHA `4e85bbdf...`）。当前启动入口均指向正式 dist，风险已缓解但目录仍 coexist。建议：仅做引用核对与文档标注，不删除（对应剩余工作 P3-01）。

## 2. Mock / 内存态 / Noop / NOT_SUPPORTED 与正式实现的差距

实测：带 `NOT_SUPPORTED_IN_SOURCE_IMPL|NON_PERSISTENT_MOCK|INTERNAL_SIMULATION|SIMULATED_MOCK_ONLY|LOCAL_DELIVERED|Noop|in-memory` 标记的文件共 **102 个**。关键差距：

| 领域 | 当前实现 | 与正式能力的差距 | 证据 |
|---|---|---|---|
| 身份 KYC/KYB/UBO | `INTERNAL_SIMULATION` + `provider_verification=NOT_PERFORMED` + 进程内 Mock repository（0028 提供 PG 持久化适配器但默认仍内部模拟） | 无真实第三方身份核验、无 KYC 原件真伪判定、无合规留痕 | `identity.repository.ts:110-114`、`identity.types.ts:237`、`internal-simulation.test.ts` |
| 身份资料导出/下载 | 显式 `NOT_SUPPORTED_IN_SOURCE_IMPL` | 无法取得审计材料 | `identity.repository.ts:444-461`、`identity.service.ts:915` |
| 通知/outbox | `LOCAL_DELIVERED` + Noop sink + 内存 outbox | 无邮件/短信/HTTP 真实投递；进程重启丢失 | `ops/adapters/noop-notification.sink.ts`、`ops.notification.ts` |
| 财务 | `OBSERVED_ONLY`、`journalId=null`、`factMode=MOCK_ONLY` | 非真实资金事实，不产生可提现余额 | `ledger-posting.port.ts:25`、`order-binding.domain.ts:4-9` |
| 履约 | 内部 FulfillmentModule + append-only 事件 | 无真实服务交付协同 | `fulfillment.types.ts`、`fulfillment.test.ts` |
| Payout | 仅文案/类型/资格状态展示 | 无真实 payout 操作 | `financial-observation.types.ts`、`identity types` |

**判定纪律**：以上 Mock 已在源码/契约中明确标注，不算"伪装成真实能力"；但任何把它计入 PRD A 类完成的行为都属于误报。本审计已将它们分别归入 D/MOCK_ONLY 或 B/C（附外部阻断说明）。

## 3. 重复实现 / 双轨链路

| 项 | 现象 | 风险 | 建议 |
|---|---|---|---|
| Cart/Quote 双套 controller | `cart.controller.ts`（SessionGuard）与 `buyer-scoped-cart.controller.ts`（Buyer Session）并存；`buyer-cart.controller.ts` 仅 `prepare` | Guest 购物车认证边界不清（历史 F-18） | 明确哪条为产品主路径，保留冻结链路，标注废弃路径 |
| 订单创建双路径 | `/public/orders`（Web 当前主路径）与 `/buyer/checkout`（冻结 Buyer Session 路径） | 前端是否消费冻结链路曾反复变化 | 已在 website-remediation 接 buyer prepare→checkout；仍需静态标注以绝混淆 |
| 身份状态双写 | 商户写内存 Mock repository，平台读 PG `merchant_review` | 状态脱节（历史 F-05） | 0028 PG 持久化适配器已落地，需默认接线 |
| ReconciliationService | `reconciliation.service.ts` 存在但未注册进 `financial-ledger.module.ts`，另有 `financial-observation` 读面 | 有类无入口（历史 F-12） | 注册或明确标注为设计占位 |

## 4. 无引用代码 / 占位实现

- `quote.controller.ts:30-31` Quote Access A4 明确未实现（设计由原子创建替代）——属有意的占位（F-22）。
- `identity.repository.ts` 中 `NOT_SUPPORTED_IN_SOURCE_IMPL` 返回点——有意占位，非死代码。
- `.env.example` 的 `PROVIDER_MODE` / `B_PATH_ENABLED` 仅有配置声明，源码无运行时消费点（POST_E SEC-03/05）——属配置占位，不能视为能力开关。
- 未发现明确的大段"孤立的、无调用方且非占位"死代码；主要冗余来自历史产物与双轨链路。

## 5. 无效或重复测试

- 当前测试分布：API 98 个 `*.test.ts`、Web 37、Worker 3、Contracts 6。历史报告引用数字（如 internal-platform 887 PASS / website-remediation 682 API PASS）为本轮新增前的不同时点快照，不可叠加求和。
- `scan-core` 包曾声明 test 脚本但无测试文件（FIX-04 改为 `--passWithNoTests`）——属"0 测试"边界，不能算测试通过。
- Web 测试集中在 `lib`，页面/组件测试覆盖不足（F-30）；本轮只做 Edge CDP 冒烟，未做交互 E2E。
- Worker `worker.test.ts` 曾只测 redisConfig（F-31），internal-platform 已补 `worker.behavior.test.ts`。
- 历史 `dist_*` 曾被 Vitest 误收集，已用 exclude 修复（FIX-05）。剩余风险低。

## 6. 关键架构风险

| 风险 | 说明 | 等级 |
|---|---|---|
| 权威 registry 与控制面脱节 | 0023–0027 源码存在但权威 V2 ledger 只到 0022；DEFINER 基线 27/30 过期（F-35/F-36） | 高（P0） |
| 账户安全能力缺失 | MFA/邮箱验证/密码重置全局 grep=0，与 PRD P0 不符 | 高（P0） |
| Provider 能力不可假设 | 无 capability registry、无 Webhook 验签、无权威 Retrieve；payment-internal 仅内部 token | 高（P0，外部阻断） |
| 订阅/计量/国家政策域整体缺失 | SUB/USAGE/GEO 无模块符号，却为 PRD P0 | 高（P0，需决策澄清） |
| 全站点状态表达失真 | health ready 恒 skipped；merchant overview 曾虚报模块（已整改部分） | 中（P1） |
| 冻结边界扩大风险 | 新需求若直接改冻结模块将破坏不可变语义；必须新 bounded context | 中（治理） |
| 备份制度对代码变更的门槛 | POLICY-004 要求每连续代码任务一次完整备份，历史上因 MAX_PATH 失败（本轮已修脚本） | 中（流程） |

## 7. 冻结边界保护核对（本审计实测）

| 冻结对象 | 当前 SHA-256（前 16） | mtime | 结论 |
|---|---|---|---|
| `packages/contracts/src/payment-state-machine.ts` | `10e832358481bfcc` | 2026-11-27 | 未变 |
| `apps/api/src/payment-intake/payment-intake.service.ts` | `3534568ddab30219` | 2026-12-02 | 未变 |
| `infrastructure/db/0024_financial_ledger.sql` | `f7ab0570caf2e3c4` | — | 未变 |
| `infrastructure/db/0025_refund_lifecycle.sql` | `9adf2d08254dd748` | — | 与 R2 UP SHA `9adf2d08...` 一致 |
| `infrastructure/db/0027_mock_order_binding.sql` | `67eb053b567d025c` | — | 与 Phase 3.1 E UP SHA `67eb053b...` 一致 |

## 8. 证据可复核性

- 符号扫描：`scan_evidence.py`（输出 `evidence_map.json`）。
- 判定数据：`build_matrix.py` → `matrix_136.json`（136 条逐条状态/证据/原因）。
- 报告生成：`gen_deliverables.py`、`gen_register_roadmap.py`。
- 全部位于 `docs/prd-audit/`，未修改任何业务代码、Migration、冻结文件或生产配置；未连接任何数据库/Provider；未新建完整备份包；未删除/清理历史备份。
