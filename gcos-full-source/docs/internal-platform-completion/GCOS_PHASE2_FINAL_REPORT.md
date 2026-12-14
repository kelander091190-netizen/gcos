# GCOS 第二批内部平台补齐 — 最终报告

任务编号：`GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-2-IMPLEMENTATION-001`
性质：集中实施 + 一次集中验收（授权范围内内部能力）
基线：`GCOS_BACKUP_20261206_155607` + 当前工作区（第一批成果）　前置完整备份：`GCOS_BACKUP_20261206_165247`（CODE_CHANGE，verify PASS，CURRENT 已指向，未删历史）

---

## 0. 最终结论（先说边界）

```text
IMPLEMENTATION_EXECUTION: PASS（授权范围内内部能力补齐）
ONB-004_SERVER_SIDE_WIRING: COMPLETE_AND_ACCEPTED（发布 + Quote/Checkout 前置双闸门，14 tests）
MIGRATION_0030_PG16_UP_DOWN_UP: COMPLETE_AND_ACCEPTED（专用隔离库，9/9 表，RLS FORCE，fail-closed Down）
OFFICIAL_NEST_BUILD: COMPLETE_AND_ACCEPTED（safe-delete 超时已修复，EXIT 0）
FULL_TEST: COMPLETE_AND_ACCEPTED（API 763 PASS/164 skip、Web 220、Worker 15；新增 34 tests）
FROZEN_SEMANTICS: PRESERVED（Checkout/PAY-SM/PAY-EI/Ledger/Refund/D-7 未改）
COMMERCIAL_RELEASE_STATUS: NOT READY
REAL_PROVIDER_KYC_FUNDS_PRODUCTION: NOT_TOUCHED
```

**状态词严格使用**：COMPLETE_AND_ACCEPTED / IMPLEMENTED_NOT_FULLY_VERIFIED / PARTIALLY_IMPLEMENTED / BLOCKED / NOT_IMPLEMENTED。静态检查不冒充运行态、独立编译不冒充官方构建、Mock 不冒充真实 Provider。

---

## 1. 实际完成功能与文件变更清单（27 个）

### 1.1 P0/P3.1 ONB-004 类别闸门（服务端接线）
- 新增：`apps/api/src/product/category-policy.service.ts`（fail-closed 闸门：缺类别/未知/prohibited/review_required 全拒绝；restricted 拒发布、许结账）
- 改：`apps/api/src/product/product.service.ts`（`changeStatus(active)` 发布前闸门，UPDATE 前）
- 改：`apps/api/src/quote/quote.service.ts`（createQuote 读 `product.category`，INSERT quote 前闸门——Checkout 必经前置，UI 无法绕过）
- 改：`apps/api/src/product/product.module.ts`、`apps/api/src/quote/quote.module.ts`（DI 接线，无循环依赖）
- 测试适配（构造签名加 mock gate，不改断言）：`product.service.test.ts`、`quote.service.test.ts`、`cart.postgres.integration.test.ts`、`file.service.test.ts`、`order.service.test.ts`、`platform.service.test.ts`
- 新增测试：`category-policy.service.test.ts`（9）、`category-gate-wiring.test.ts`（5）——含绕过/异常/拒绝负向场景

### 1.2 P1 Reconciliation（对账内部能力）
- 新增：`financial-ledger/observation/postgres-reconciliation-read.adapter.ts`（只读 0024 `reconciliation_case`，fail-closed 不把表缺失当"无差异"）
- 新增：`financial-ledger/observation/postgres-reconciliation-write.adapter.ts`（只调用 `gcos_financial_open_reconciliation` SECURITY DEFINER，不改历史账本/分录）
- 改：`financial-observation.module.ts`（read port 接 Postgres；ReconciliationService 接 write adapter）
- 新增测试：`postgres-reconciliation.test.ts`（5）——验证只 SELECT、差异不被消除、tenant scope、金额校验前置

### 1.3 P2 Outbox/Relay 跨进程可靠性
- 新增迁移：`infrastructure/db/0031_ops_outbox_persistence.sql`（FILE CREATION ONLY，SHA `3b283405...`）+ `.down.sql`（非空 fail-closed，SHA `c2872983...`）
  - dedupe UNIQUE、lease/fencing（SKIP LOCKED + generation 单调）、attempts/dead-letter、NOOP sink、无 gcos_app 直接 UPDATE 权
- 新增：`apps/worker/src/postgres-outbox-source.ts`（PG source + fenced claim + mark 生命周期，默认仍 NOOP 投递）
- 新增测试：`apps/worker/src/postgres-outbox-source.test.ts`（6）、`apps/api/src/ops/tests/phase2-outbox-migration.static.test.ts`（7）

### 1.4 P4 官方构建修复
- 改：`apps/api/nest-cli.json` `deleteOutDir: true → false`（根因：safe-delete 工具 genie-trash ETIMEDOUT 打断官方 nest build；tsc 增量覆盖足以保证正确性）
- 新增：`apps/api/src/common/nest-build-config.test.ts`（2）锁定决策

### 1.5 P3.2/3.3 AUTH-004 只读调查
- 新增：`docs/internal-platform-completion/AUTH004_PLATFORM_MFA_IDENTITY_MAPPING_INVESTIGATION.md`（数据关系/认证入口/3 方案/风险/推荐）

### 1.6 Migration 0030 隔离执行证据
- 新增：`docs/internal-platform-completion/phase2-pg16-0030/EXECUTE_0030_PG16.py`、`EXECUTION_EVIDENCE.json`

---

## 2. Cart / Quote / FeeLine / Checkout / Order / Fulfillment 链路状态

| 环节 | 状态 | 证据/结论 |
|---|---|---|
| Cart → Quote | **COMPLETE_AND_ACCEPTED**（既有） | `PostgresCart*` + Quote 服务端 trusted lines；本批在 Quote 加类别闸门 |
| Quote → FeeLine | **PARTIALLY_IMPLEMENTED**（冻结设计） | `feeLinesHash=ZERO_HASH`、`feePolicyVersion='NONE'` 是 v2.2 零费用 observation-only 冻结语义；`fee-calculator.ts` 为纯计算骨架。**本批不改**——改则违反冻结语义 |
| Quote → Checkout | **COMPLETE_AND_ACCEPTED** | D-7 finalize + 同事务 `order_fulfillment_bridge`；本批未改冻结签名/intent/request_hash |
| Checkout → Order → Fulfillment | **COMPLETE_AND_ACCEPTED**（既有） | 同事务履约桥接 + `fulfillment.createOrder`；静态接线测试确认 |
| 类别闸门覆盖 | **COMPLETE_AND_ACCEPTED**（本批） | 发布路径 + Quote（Checkout 前置）双闸门；fail-closed；防 UI 绕过 14 tests |

**核查结论**：链路原本已按冻结语义连接，本批不重复建设，只补缺失的服务端类别闸门。

---

## 3. ONB-004 接线与 fail-closed 测试证据

| 场景 | 测试 | 结果 |
|---|---|---|
| allowed 类别发布/结账 | `category-policy.service.test.ts` | PASS |
| prohibited 双拒 | 同上 | PASS |
| review_required 双拒 | 同上 | PASS |
| restricted：拒发布/许结账 | 同上 | PASS |
| 缺类别（绕过 UI 直调） | 同上 | PASS |
| 未知类别 | 同上 | PASS |
| 策略服务/DB 异常 | 同上 | PASS |
| 畸形策略状态 | 同上 | PASS |
| 接线顺序（发布在 UPDATE 前、Quote 在 INSERT 前） | `category-gate-wiring.test.ts` | PASS |
| 冻结语义未变（feeLinesHash/bridge 保留） | 同上 | PASS |

新增 14 tests 全 PASS。

---

## 4. Refund / Entitlement / Ledger / Reconciliation 实施状态

| 项 | 状态 | 说明 |
|---|---|---|
| Refund R2 → Order → Entitlement | **COMPLETE_AND_ACCEPTED**（既有，本批核查） | `postgres-entitlement-revocation.adapter.ts` 同事务撤销；R2 冻结语义未改 |
| Ledger v1 事件/分录 | **COMPLETE_AND_ACCEPTED**（既有，本批未改） | 0024 结构 + `financial-event`/`journal`；差异工作台基于账本事实 |
| ReconciliationService + adapter | **COMPLETE_AND_ACCEPTED**（本批接线） | read 接 0024 表（fail-closed）；write 接 SECURITY DEFINER 开案函数；不通过改历史账本消除差异 |
| 差异工作台前端 | **IMPLEMENTED_NOT_FULLY_VERIFIED** | `apps/web/src/app/platform/reconciliation/page.tsx` 既有；本批未做浏览器 E2E |
| 新增商户钱包/可提现余额/分账/二清 | **NOT_IMPLEMENTED**（禁止项，确认未做） | 全批无相关代码 |

---

## 5. Outbox/Relay 持久化及可靠性状态

| 项 | 状态 | 说明 |
|---|---|---|
| 支付告警 outbox（PAY-EI 0023） | **COMPLETE_AND_ACCEPTED**（既有） | PG 持久化 + lease/fencing relay，冻结未改 |
| ops 通知 outbox 跨进程持久化 | **IMPLEMENTED_NOT_FULLY_VERIFIED**（本批） | 0031 FILE CREATION ONLY + PG source/relay 实现 + 13 tests（6 worker + 7 静态）；**0031 未执行**，生产/integration 未接线为默认 |
| 投递 sink | **COMPLETE_AND_ACCEPTED** | 仍为 NOOP；无真实邮件/SMS/HTTP/webhook |
| 重试/幂等/失败恢复 | **IMPLEMENTED_NOT_FULLY_VERIFIED** | dedupe UNIQUE + fenced claim + dead-letter + 重试计数；仅 mock 层验证，无 0031 运行态 |

---

## 6. AUTH-004 身份映射调查报告与建议（本批只读）

- **数据关系**：`platform_role.user_id`、`platform_session.user_id`、`mfa_enrollment.user_id` 全部 `REFERENCES app_user(id)`——是**同一身份根（1:1）**，非两表映射。
- **认证入口**：商户 `gcos_session`（SessionGuard）与平台 `gcos_platform_session`（PlatformGuard → SECURITY DEFINER）为独立 cookie 域；MFA 服务仅对商户会话暴露。
- **方案**：A 复用 app_user.id（零迁移）、B 平台独立 MFA 表（需新迁移）、C 高权限角色阈值。
- **推荐（非决定）**：方案 A + C 阈值思路；理由：零 schema 变更、与现有 FK 一致、0030 已按 user_id UNIQUE 建模。
- **未执行**：本批**未选定方案、未启用强制 MFA、未改任何身份表**；需创始人先决定"平台与商户是否共享 MFA 因子"。
- 详见 `docs/internal-platform-completion/AUTH004_PLATFORM_MFA_IDENTITY_MAPPING_INVESTIGATION.md`。

---

## 7. Migration 0030 隔离 PG16 Up/Down 运行态证据

**目标确认（未猜测）**：
- 容器 `gcos-mvp05-s2-pg16-test`（postgres:16.6，127.0.0.1:55432），管理员 `gcos_test_admin`
- 专用目标库 `gcos_phase2_0030_pg16_rt_001`（从既有隔离库模板克隆，**未执行 0001–0029**）
- 执行前断言：`current_database()='postgres'`、`current_user='gcos_test_admin'`、目标名前缀白名单、模板无并发连接

**生命周期结果**（`EXECUTION_EVIDENCE.json`）：
| 步骤 | 结果 |
|---|---|
| 0030 UP | returncode 0；9/9 表创建；3 个新增列存在；3 个 ONB 表 RLS enabled+forced |
| 0030 DOWN | returncode 0；9/9 表移除 |
| 0030 UP 再次 | returncode 0；9/9 表恢复（可重复） |
| DOWN 非空 fail-closed | 插入哨兵行后 Down → `PHASE1_0030_DOWN_NONEMPTY_REFUSED: 1 rows would be lost`，事务回滚，数据保留（哨兵已清理） |
| SHA 一致 | UP `cea8c3431ee64fcb...` / DOWN `dd16a5adc10ec92b...`，与静态记录一致 |

**未执行**：0001–0029、0031、其他任何迁移；生产库从未连接。

---

## 8. API 官方构建 / Web / Worker 构建结果

| 命令 | 结果 |
|---|---|
| `pnpm build`（全量，含 `nest build`） | **EXIT 0**（API/Web/Worker 三段 Done） |
| `apps/api`: `nest build` | **EXIT 0**（修复 deleteOutDir 后不再触发 safe-delete 超时） |
| `apps/web`: `next build` | PASS（44 页） |
| `apps/worker`: `tsc -p tsconfig.json` | PASS |
| 编译产物新模块接线 | `dist/` 中 CategoryPolicyService / PostgresReconciliation* / ReconciliationService 均存在且接线确认 |

---

## 9. 测试、类型检查、Lint 和 E2E 结果

| 项目 | 结果 |
|---|---|
| 全量 `pnpm typecheck` | EXIT 0（6 包） |
| 全量 `pnpm lint` | EXIT 0 |
| API（vitest） | **763 PASS / 164 skip / 0 FAIL**（基线 735 → +28） |
| Web（vitest） | 220 PASS |
| Worker（vitest） | 15 PASS（基线 9 → +6） |
| packages shared/contracts/scan-core | 全 PASS（无回归） |
| 新增测试合计 | 34 个（API 28：类别闸门 14 + 对账 5 + outbox 静态 7 + build config 2；Worker 6：outbox 运行逻辑） |
| 浏览器 E2E | **NOT_IMPLEMENTED**（授权范围未含浏览器交互 E2E；工作台前端仅静态验证） |
| PG16 运行态 | 0030 PASS；0031 未执行（FILE CREATION ONLY） |

---

## 10. 未完成项、阻塞项、风险与下一批建议

| 项 | 状态 | 原因/建议 |
|---|---|---|
| FeeLine 真实费用计算 | **PARTIALLY_IMPLEMENTED**（冻结） | v2.2 零费用 observation-only 是冻结语义；需产品决策后才能解禁 |
| AUTH-004 平台强制 MFA | **BLOCKED**（决策） | 需创始人决定共享 vs 独立因子、强制范围；本批仅提交调查 |
| AUTH-008 数据导出/账户关闭 | **NOT_IMPLEMENTED** | 明确禁止项 |
| F-35/F-36/M0 Manifest/Registry 治理 | **NOT_IMPLEMENTED** | 明确禁止项 |
| SUB/USAGE 计费 | **NOT_IMPLEMENTED** | 明确禁止项 |
| 0031 隔离 PG16 执行与默认接线 | **IMPLEMENTED_NOT_FULLY_VERIFIED** | 需单独授权执行 0031 + 切换 module 默认 provider |
| 浏览器 E2E（差异工作台/类别闸门 UI） | **NOT_IMPLEMENTED** | 需浏览器自动化授权/环境 |
| Docker 环境稳定性 | **PARTIALLY_IMPLEMENTED** | 通过重启恢复；AppData 残留 socket 重解析点仍未清理（进程受保护无法终止），后续可能复发；已获用户授权清理但因权限未执行 |
| 真实 Provider/KYC/资金/生产 | **NOT_IMPLEMENTED**（禁止） | 严格禁止项，未触及 |

**下一批建议**：
1. 创始人决策 AUTH-004 身份映射方案与强制范围 → 单独授权实施。
2. 授权 0031 隔离 PG16 Up/Down + ops module 默认 provider 切换 + 跨进程 relay 运行态验证。
3. 授权浏览器 E2E 覆盖类别闸门绕过场景与差异工作台。
4. F-35/F-36/Registry 治理与 SUB/USAGE 需各自独立授权，不与本批混同。

---

## 11. 本次代码变更后的正式备份及完整性验证

- 备份 ID：`GCOS_BACKUP_20261206_165247`
- 触发：`CODE_CHANGE`，summary `GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-2: ONB-004 wiring, Reconciliation, Outbox reliability, nest build fix`
- 前置建立（在所有代码改动之前），完成后 CURRENT 已指向；verify PASS；未删除任何历史备份；备份数 13。
- 工作流：全部改动仅在 E 盘 PRIMARY WORKSPACE；未用备份覆盖工作区；历史备份只读。

---

## 附：可复核性

- 执行证据：`docs/internal-platform-completion/phase2-pg16-0030/EXECUTION_EVIDENCE.json`（含 command 摘要、SHA、各步骤 returncode、结构快照、fail-closed 验证）
- 调查报告：`docs/internal-platform-completion/AUTH004_PLATFORM_MFA_IDENTITY_MAPPING_INVESTIGATION.md`
- 所有新增测试随源码保留，可独立复跑。
- 严禁项复核：真实 Provider/KYC/资金/生产/F-35/F-36/Registry/SUB/USAGE/冻结语义——本批均未触及。
