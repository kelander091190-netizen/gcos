# Phase32 执行前基线核验记录

TASK_ID: `GCOS-PHASE32-TRANSACTION-ORDER-FULFILLMENT-PERSISTENCE-001`
核验角色: Agent 0 / engineering commander
核验时间: 2026-12-13（隔离环境，未连接生产）

## 1. GitHub 基线（真实读取，非采信报告）

- 仓库: `kelander091190-netizen/gcos`
- main 最新 commit: `79c9b20dccca3dd3add81db41ea051f86ec42188`
  - message: `GCOS Phase31 merchant platform closure implementation`
  - author date: `2026-12-13T09:24:32Z`
- 前一 commit: `9d75ef349a7fed8acab68213f32e1fb10c503883`（Phase31 五决策只读审查）
- 结论: 与任务书基线 `79c9b20d...` 完整 SHA 吻合。工作区为权威源，非本地 git 仓库，交付通过 REST Git Data API。

## 2. 冻结边界三哈希（逐字节实算，与 Phase31 证据一致）

| 文件 | 实算 SHA256 | 期望 | 结果 |
|---|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 同左 | UNCHANGED |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 同左 | UNCHANGED |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 同左 | UNCHANGED |

Phase32 期间禁止修改以上三个文件；支付状态机语义、`fact.to` 唯一履约出口、payment.ts/webhook.ts/amount.ts、0006/0013/0014/finalize 签名、intent 白名单与退款语义均属冻结边界。

## 3. Phase31 交付基线（真实报告读取）

- `docs/internal-readiness/phase31/final-delivery/00_PHASE31_FINAL_DELIVERY_REPORT.md`
- 判定: `ENGINEERING_GATE = PASS`；`PHASE31_FINAL_RESULT = PASS_WITH_GAPS`；`COMMERCIAL_RELEASE = NOT_READY`
- 已知未闭合（必须并入 Phase32）：
  1. 权威 V2 账本补登（0043/0044 + 0046–0049）— `BLOCKED_AUTH`，需独立书面授权
  2. ops 六 Port 全量 PG + ADM-006 完整落地（durable adapter / 三表 / SRE DB 角色 / 运行时 gate 消费点）— `PARTIAL`
  3. 浏览器 E2E 全平台 — 本轮未跑
  4. 生产级要素（真实 Provider / 资金 / 身份 / 生产 cutover / MFA enforce）— `BLOCKED`，不在本阶段授权
- Phase31 源码变更清单 85 文件，见 `25_SOURCE_CHANGE_MANIFEST.md`

## 4. PRD v2.2 / 136 项需求基线

- PRD 文件: `baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx`
- 136 项矩阵: `docs/prd-audit/matrix_136.json`（list，len=136）
- 状态编码语义（源自 `docs/prd-audit/GCOS-PRD-FULL-COMPLETION-MATRIX.md`）:
  - A=COMPLETE_AND_ACCEPTED
  - B=IMPLEMENTED_NOT_FULLY_VERIFIED
  - C=PARTIALLY_IMPLEMENTED
  - D=MOCK_ONLY
  - E=NOT_IMPLEMENTED
  - F=EXTERNALLY_BLOCKED
  - G=DEFERRED
- 当前分布: A=51 / B=27 / C=23 / D=1 / E=23 / F=3 / G=8（合计 136）

## 5. 隔离数据库环境

- `gcos-migverify-pg16` — postgres:16.6，Up 42h（迁移验证隔离库 `gcos_full_mig_verify_008`，用户 `migadmin`，public 表 130 张）
- `gcos-mvp05-s2-pg16-test` — postgres:16.6，Up 38h healthy（运行态隔离库 `gcos_mvp05_rt_down_test`，用户 `gcos_test_admin`，public 表 53 张）
- `gcos-rt-redis` — redis:7-alpine
- 生产 DB / Provider / 真实资金 / 真实身份 / 云部署：均未授权、未连接。

### 5.1 隔离运行库关键表缺口（总控实测，2026-12-13）

`gcos_mvp05_rt_down_test` 中交易相关表实际存在：`customer_order` / `order_item` / `provider_event_inbox` / `quote`。
**不存在**（实测查询确认）：`checkout_attempt` / `quote_line` / `service_order` / `service_order_event` / `refund_request` / `platform_feature_flag`。

影响（如实记录，不得作为 PASS）：
- Buyer `POST /buyer/checkout` 依赖 `checkout_attempt`/`quote_line`（0018/0019）在隔离运行库未执行 → 该链路在隔离运行态跑不通，E2E 场景将 BLOCKED，除非在执行授权下于隔离库补执行 0018/0019。
- 服务履约 `service_order`（0043）未执行 → `BLOCKED_MIGRATION_0043` 属实，服务履约 E2E 场景 BLOCKED。
- ADM-006 `platform_feature_flag` 三表未建 → WG32-06 将在 0050 新增。
- 迁移验证库（130 表）与运行库（53 表）状态分叉，二者不可混用作为同一证据。

## 6. 迁移账本控制（权威源）

- 权威文件: `infrastructure/db/postgres_migration_ledger_control_v2.sql`（SUCCESSOR V2，FILE CREATION ONLY）
- 历史文件 `postgres_migration_ledger_control.sql` 保留为 HISTORICAL，非权威
- 注册范围: UP 1..24（0001–0024 对应）；Phase31 新增 0046–0049 尚未写入权威账本（留待独立授权）
- Phase31 已修复账本验证器硬编码 True：`verify-migration-ledger-v2.py` / `migration_ledger_executor_v2.py` / `migration_ledger_successor.py`（28 单测通过）

## 7. 已有交易域模块（Phase32 在既有实现上深化，不另建）

- API: `cart` / `quote` / `order` / `order-binding` / `payment-intake` / `fulfillment` / `refund` / `buyer` / `files` / `ops` / `product` / `store`
- Web: `(buyer)`（16 页）/ `dashboard`（商户 37 页）/ `platform/(console)`（平台 31 页）
- 三端页面与 API 映射、真实实现深度见调查文件 01/02/03。

## 8. 授权边界（Phase32）

用户显式授权：进入 Phase32、在隔离环境实施/迁移验证/测试/回滚、修正 Phase31 遗留（含 Ops 六 Port PG、ADM-006、权威账本的技术准备与隔离验证）。
不包含：生产环境、真实 Provider、真实资金、真实身份、生产 cutover、权威账本 APPLIED 静默登记（需独立书面授权）。
