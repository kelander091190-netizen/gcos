# 07 — A 组 Phase36 数据库持久化与 RLS 收敛最终报告

TASK_ID: `GCOS-P36P37-A-DB-07`  |  责任: db-lead  |  日期: 2026-12-13

## 1. 总览
Task #8 已完成。三项内部可闭合收敛全部落地并隔离验证；一项按授权走 documented exception。默认运行路径均未改变（不自动 cutover、不 dual-write、不碰生产）。

| 项 | 结果 | 交付 |
|---|---|---|
| Webhook 审计 PG 持久化 | ✅ 完成 | 0054 + `PostgresWebhookAuditStore` + mode 注入 |
| AccountLifecycle 双 GUC 收敛 | ✅ 完成 | 0055 + `tx()` tenant+user 双 GUC |
| MerchantEntityBinding 0043 验证 | ✅ 完成 | 隔离 PG16 全项通过，无迁移改动 |
| Outbox RLS | ⚠️ documented exception（team-lead 已批准 A，含 4 条件） | 04 号报告 |
| B-01 订阅枚举放宽 | ✅ 0053 已覆盖，无新迁移 | 08 号报告 + §12b 逐值验证 |
| D10 只读支持 | ✅ 已提供 0030 最小依赖/SQL 片段 | 08 号报告 |

## 2. 文件清单
新增 Migration: `0054_phase36_webhook_audit.{sql,down.sql}`、`0055_phase36_account_lifecycle_dual_guc.{sql,down.sql}`
新增源码/测试: `webhook-audit-persistence-mode.ts(.test.ts)`、`adapters/postgres-webhook-audit.store.ts(.test.ts)`
改动源码: `providers.module.ts`（审计 store factory）、`postgres-account-lifecycle.store.ts`（tx 双 GUC）
新增脚本: `scripts/phase36-db-verify.sh`
报告: `01_EXISTING_STATE.md` ~ `08_B01_SUBSCRIPTION_AND_D10_SUPPORT.md`（本目录）
证据: `evidence/01_*`、`02_PG16_ISOLATED_VERIFY.log`、`03_*`（路径与 SHA256 见 06 号报告）

## 3. 交付标准达成
- 数据真实写入/重启读取、RLS 跨租户拒绝、事务回滚、唯一约束/幂等、双 GUC fail-closed、append-only、Up/Down/ReUp——全部在 `evidence/02_PG16_ISOLATED_VERIFY.log` 有原始 PASS 行（PASS=61 FAIL=0）。
- TSC 0 error；Vitest 111/111 通过；冻结三文件哈希不变。
- 更正已落实（team-lead/backend-lead）：0054 审计表为 append-only 多记录（无 UNIQUE(provider_id,provider_event_id)、无 ON CONFLICT）；重放产生 2 条审计行、业务事件表仍 1 条；见 02 号报告与验证 §8。

## 4. 未完成项 / BLOCKED
- **BLOCKED_AUTH**：0054/0055 均为 FILE CREATION ONLY + 隔离验证，**未注册权威账本 V2**（Phase B 未授权）、**未在生产执行**、不写 APPLIED。切 PG 模式需书面授权。
- **BLOCKED_EXTERNAL**：真实 Provider 无凭据/corridor/合同（能力 PENDING/NOT_LIVE）；所有审计/绑定期望值为 Mock/Sandbox/Synthetic，`authoritative:false`，不驱动资金/订单/订阅终态；不接触真实身份资料。
- **未闭合（Outbox）**：选项 A 已获 team-lead 批准（含 4 条件，见 04 号报告）。若未来写入租户业务数据/PII，必须先新增 tenant_id + ENABLE/FORCE RLS + 双 GUC，不得沿用例外；若要主动加固为 RLS，需 0056 + 全写入路径 GUC 改造 + 测试断言同步，须另行授权。
- **未闭合（自动 cutover）**：默认 memory→postgres 的切换与账本注册属授权变更，未在本任务执行。

## 5. 纪律核对
- 未改历史迁移（0001–0053 逐字节保留）、未改冻结三文件、未删测试/未放宽断言。
- 所有新增 Migration 仅隔离 PG16 验证，scratch DB 已 DROP 归零；无生产连接、无真实 Provider、无真实资金/身份资料。
- Mock/Sandbox/Synthetic 已在 02/03/04/05 报告中逐项标注。
