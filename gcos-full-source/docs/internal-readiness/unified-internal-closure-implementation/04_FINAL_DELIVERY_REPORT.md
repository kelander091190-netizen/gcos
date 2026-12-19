# 04 — 最终交付与验收报告

- 任务：`GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-IMPLEMENTATION-001`（版本 1.0）
- 基线 HEAD：`ef14b8b7313cd3a97617f86523f4a022c6846021`（`delivery/full-source-20261214`）
- 备份：`GCOS_BACKUP_20261215_021217`（103,452 文件 / 26,960,476,118 B）
- 执行时间：2026-12-15 02:10–04:25（本地）
- 性质：内部能力集中实施，**非新 Phase、非商业发布**

---

## 0. 最终判定

| 维度 | 判定 |
|---|---|
| 内部工程门禁 | **PASS_WITH_GAPS** |
| 冻结边界 | **PASS — 全部哈希未变** |
| 备份与回滚 | **PASS — 完整备份 + 12/12 恢复抽样** |
| PG16 隔离集成 | **PASS — 8/8 实测，零残留** |
| 商业发布 | **NOT_READY（不变）** |

---

## 1. 实际代码变更清单

### 1.1 后端新增（5 文件）

| 文件 | 用途 | 端点 |
|---|---|---|
| `apps/api/src/unified/tenant-lifecycle.controller.ts` | TEN-007 租户级生命周期 | `GET /merchant/tenant-lifecycle/closure-eligibility`、`POST export-request`、`POST closure-request` |
| `apps/api/src/unified/tenant-lifecycle.dto.ts` | TEN-007 请求 DTO | — |
| `apps/api/src/unified/fee-simulation.controller.ts` | FEE-007 费率模拟 | `POST /merchant/fees/simulate` |
| `apps/api/src/unified/order-acceptance.controller.ts` | ORD-007 验收判定（只读） | `POST /merchant/orders/:orderNo/acceptance/evaluate` |
| `apps/api/src/unified/notification-preferences.controller.ts` | NOT-003 偏好/退订 | `GET /merchant/notification-preferences`、`PATCH /`、`POST /unsubscribe` |

### 1.2 后端修改（1 文件）

| 文件 | 变更 |
|---|---|
| `apps/api/src/unified/unified.module.ts` | 注册 7 个 controller（新增 4）+ `InMemoryNotificationPreferenceStore` provider |

### 1.3 后端测试新增（1 文件）

`apps/api/src/unified/unified-impl.controller.test.ts` — 8 项契约测试（FEE×2 / ORD×2 / NOT×2 / TEN×2）

### 1.4 前端新增（5 文件）

| 文件 | 用途 |
|---|---|
| `apps/web/src/components/domain/UsageQuotaPanel.tsx` | USAGE-002 额度面板 |
| `apps/web/src/components/domain/AcceptanceEvaluator.tsx` | ORD-007 只读验收判定 |
| `apps/web/src/app/dashboard/settings/tenant-lifecycle/page.tsx` | TEN-007 页面 |
| `apps/web/src/app/dashboard/settings/fee-simulation/page.tsx` | FEE-007 页面 |
| `apps/web/src/app/dashboard/settings/notification-preferences/page.tsx` | NOT-003 页面 |

### 1.5 前端修改（5 文件）

| 文件 | 变更 |
|---|---|
| `apps/web/src/app/dashboard/settings/subscription/page.tsx` | 挂 UsageQuotaPanel 到 billing Tab |
| `apps/web/src/app/dashboard/fulfillment/[orderNo]/page.tsx` | 挂 AcceptanceEvaluator |
| `apps/web/src/app/dashboard/fulfillment/page.tsx` | 挂 AcceptanceEvaluator |
| `apps/web/src/app/dashboard/settings/page.tsx` | 三新页入口 |
| `apps/web/src/config/navigation.ts` | 三新页导航 |
| `apps/web/src/lib/api-endpoints.ts` | 登记 9 个新端点 path + operationId |

### 1.6 文档新增（本目录 00–04 + evidence）

详见 §7。

---

## 2. 9 个新端点契约（前后端交叉核验一致）

| # | 项 | method + path | 后端 operationId | 前端登记 |
|---|---|---|---|---|
| 1 | TEN-007 | `GET /merchant/tenant-lifecycle/closure-eligibility` | `merchantTenantClosureEligibility` | ✅ |
| 2 | TEN-007 | `POST /merchant/tenant-lifecycle/export-request` | `merchantTenantExportRequest` | ✅ |
| 3 | TEN-007 | `POST /merchant/tenant-lifecycle/closure-request` | `merchantTenantClosureRequest` | ✅ |
| 4 | FEE-007 | `POST /merchant/fees/simulate` | `merchantFeeSimulate` | ✅ |
| 5 | ORD-007 | `POST /merchant/orders/:orderNo/acceptance/evaluate` | `merchantOrderAcceptanceEvaluate` | ✅ |
| 6 | NOT-003 | `GET /merchant/notification-preferences` | `merchantNotificationPreferencesList` | ✅ |
| 7 | NOT-003 | `PATCH /merchant/notification-preferences` | `merchantNotificationPreferencesUpdate` | ✅ |
| 8 | NOT-003 | `POST /merchant/notification-preferences/unsubscribe` | `merchantNotificationPreferencesUnsubscribe` | ✅ |
| 9 | USAGE-002 | `GET /merchant/usage/quota`（既有端点，本轮新增前端） | `merchantUsageQuota` | ✅ |

**身份边界**：9 个端点的 tenantId 全部由 `req.auth!.tenantId`（SessionGuard）服务端解析，无一从 header/query/body 读取。

---

## 3. 54 项 B 类 + 2 项 C 类结果

### 3.1 本轮直接闭合（8 项验收中的 4 项真实缺口）

| 项 | 原状态 | 本轮实现 | 验证 |
|---|---|---|---|
| **TEN-007** 租户导出/关闭 | API+前端均 0 命中 | 独立租户级 controller（3 端点）+ 独立页面；`deletionPerformed:false` 恒定；与个人 account-lifecycle 严格分离 | 契约测试 2/2 PASS |
| **USAGE-002** 额度前端 | 前端 0 命中 | UsageQuotaPanel 挂 billing Tab，只读展示服务端 state/used/limit | 前端 135/135 PASS |
| **FEE-007** 费率模拟 | 无 controller | POST simulate，全响应 INTERNAL_SIMULATION + monetaryEffect NONE，审计投影不写权威账本 | 契约测试 2/2 PASS |
| **NOT-003** 偏好/退订 | API+前端均 0 命中 | GET/PATCH/unsubscribe 三端点 + 页面；SECURITY 类目服务端与 UI 双重拒绝 | 契约测试 2/2 PASS |

### 3.2 因 PG16 实证重判（7 项）

| 项 | 原状态 | 新状态 | 依据 |
|---|---|---|---|
| OPS-003 事故管理 | IMPLEMENTED_NOT_VERIFIED | **IMPLEMENTED_AND_VERIFIED** | 跨连接池持久化 + 非法跳转拒绝 8/8 PASS；API + 前端 + 13 操作写门 |
| SUB-001 套餐与 entitlement | PARTIAL | **IMPLEMENTED_AND_VERIFIED** | 聚合持久化 + CREATE 审计 + entitlement 状态判定 PASS |
| SUB-002 生命周期与账单 | PARTIAL | **IMPLEMENTED_AND_VERIFIED** | 状态转换原子性 PASS |
| SUB-003 升级/降级/取消 | PARTIAL | **IMPLEMENTED_AND_VERIFIED** | 陈旧转换 409 拒绝 PASS |
| SUB-004 权限执行 | PARTIAL | **IMPLEMENTED_AND_VERIFIED** | FORCE RLS 读隔离 + WITH CHECK 写隔离 42501 PASS |
| USAGE-001 资源事件计量 | IMPLEMENTED_NOT_VERIFIED | **IMPLEMENTED_AND_VERIFIED** | 数据库级幂等 `ON CONFLICT DO NOTHING` PASS |
| USAGE-003 资源费用账单 | IMPLEMENTED_NOT_VERIFIED | **IMPLEMENTED_AND_VERIFIED** | NOT_PRICED / monetaryEffect NONE 账单 PASS |

### 3.3 维持不变（如实）

| 类别 | 数量 | 理由 |
|---|---:|---|
| 其余 PARTIAL B 类 | 52 | 需真实外部依赖/授权/更深层业务实现，本轮未虚标闭合 |
| BLOCKED_EXTERNAL | 10 | 真实 Provider/资金/渠道/邮件/短信/ClamAV 等外部依赖 |
| BLOCKED_AUTH | 9 | 创始人授权事项，未获批准 |
| NOT_IMPLEMENTED | 1 | OPS-005 灾备服务连续性，未发现完整实现 |

**总计**：52 + 2 + 7 + 10 + 9 + 59 = 136（原 56 PARTIAL 中 4 项仍 PARTIAL 因需外部/授权，7 项提升；原 8 IMPLEMENTED_NOT_VERIFIED 中 3 项提升）。

实际最终分布见 `FINAL_136_TRANSITIONS.json`：
- IMPLEMENTED_AND_VERIFIED **59**（原 52）
- IMPLEMENTED_NOT_VERIFIED **5**（原 8）
- PARTIAL **52**（原 56）
- NOT_IMPLEMENTED **1**
- BLOCKED_EXTERNAL **10**
- BLOCKED_AUTH **9**

### 3.4 2 项 C 类（不可内部闭合，保持）

| 项 | 理由 |
|---|---|
| FEE-006 退款/取消费用冲回 | 真实资金冲回受 Provider 阻断 |
| PAY-008 部分退款与全额退款 | 真实退款资金语义属授权阻断 |

---

## 4. 测试证据（逐项，原始日志）

| 测试 | 结果 | 退出码 | 日志 |
|---|---|---:|---|
| PG16 集成（8 项） | **8/8 PASS** | 0 | `evidence/PG16_INTEGRATION_RUN_VERBOSE.log` |
| PG16 测试前/后基线 | **逐字节 IDENTICAL，零残留** | — | `evidence/PG16_PRE_TEST_BASELINE.txt` / `PG16_POST_TEST_BASELINE.txt` |
| 后端 unified 模块 | 58 passed / 8 skipped | 0 | `evidence/BACKEND_UNIFIED_REGRESSION.log` |
| 后端新增契约测试 | 8/8 PASS | 0 | `evidence/BACKEND_NEW_CONTROLLER_TESTS.log` |
| 后端全量回归 | **1225 passed / 200 skipped（172 files passed / 18 skipped）** | 0 | `evidence/BACKEND_FULL_REGRESSION.log` |
| 后端 lint | 0 error | 0 | `evidence/BACKEND_LINT.log` |
| 前端全量回归 | **135 passed（12 files）** | 0 | `evidence/FRONTEND_FULL_REGRESSION.log` |
| 前端 typecheck | 0 error | 0 | worker 回报（frontend-lead） |
| 前端 lint | 0 error | 0 | worker 回报（frontend-lead） |

**SKIP 纪律**：8 项 PG 集成在无 env 门禁时 SKIP（不计 PASS）；本轮已用正确凭据以 `UNIFIED_PG_RUNTIME=1` 单独跑通 8/8，两处证据不混用。后端全量 200 skipped 为环境相关测试（PG/MinIO/ClamAV/BullMQ），未伪造 PASS。

---

## 5. 冻结边界核对（全部 MATCH）

| 对象 | SHA-256 | 结论 |
|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | MATCH |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | MATCH |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | MATCH |
| `infrastructure/db/*.sql`（119 文件汇总） | `e288d18af1e249502d86df1dbb426d1ff1d5f0075905e1135fa224e20e754f16` | MATCH |
| `package.json` | `a4b52bbe361982bbd7342229e8a4b0b719aa5b12ac23fe9eab26a09a469ef07a` | MATCH |
| `pnpm-workspace.yaml` | `4fd6f6d5b36b43eacc6d980520aaf3b7a5007f71343c88e649c4961c575740fd` | MATCH |
| `pnpm-lock.yaml` | `b105781eafe5a534e4296d947278f3e0139c1cd6e8ddc3eb4473be0653546fad` | MATCH |
| `tsconfig.base.json` | `3cab4e45c8d1f30788052c9c4418b91a582f6407029f91646442ae47beb9b502` | MATCH |
| `.gitignore` | `e833b63f61884d060a995fcb6a2cb6867333a650a30b4ca2c806a41857226f04` | MATCH |

**未触碰**：payment.ts / webhook.ts / amount.ts、0006/0013/0014/finalize 签名、intent 白名单、退款语义、`fact.to` 唯一履约出口。

---

## 6. 备份与回滚

| 项 | 值 |
|---|---|
| 备份 ID | `GCOS_BACKUP_20261215_021217` |
| 路径 | `<BACKUP_ROOT>/GCOS_BACKUP_20261215_021217` |
| 文件数 | 103,452 |
| 字节数 | 26,960,476,118 |
| SHA-256 | 103,452 文件逐个校验 PASS |
| CRC | 21 ZIP `testzip=OK` PASS |
| 恢复抽样 | 12/12 PASS |
| 模式 | `non_destructive=true`、`PRUNE_SKIPPED`（历史备份未删） |

回滚：将备份中 `project_workspace/GCOS_WORKSPACE_20261127` 复制回 E 盘权威源（禁反向覆盖其它目录）；详见备份内 `restore_instructions/RESTORE.md`。

---

## 7. 交付物索引

| 文档 | 内容 |
|---|---|
| `00_PRE_IMPLEMENTATION_READONLY_VERIFICATION.md` | 实施前置只读核对（GitHub 基线、代码一致性、PG16、备份方案） |
| `01_PG16_SAFETY_CHECK_AND_TEST_RESULT.md` | A 阶段安全检查 + B 阶段 8/8 测试结果与零残留证明 |
| `02_RECLASSIFICATION_AFTER_PG16.md` | 按 L1/L2/L3 三层能力重判 SUB/USAGE/OPS |
| `03_HISTORICAL_AUDIT_FIXES.md` | 历史审计可修复项核对 |
| `04_FINAL_DELIVERY_REPORT.md` | 本报告 |
| `FINAL_136_TRANSITIONS.json` | 136 项最终状态与迁移依据 |
| `PHASE37_136_STATUS_SNAPSHOT.json` | 迁移前状态快照 |
| `evidence/*` | 原始日志、退出码、基线快照 |

---

## 8. 尚未解决的阻塞（如实）

| 项 | 类型 | 说明 |
|---|---|---|
| 默认持久化仍 memory | 冻结授权 | L2 cutover 需单独授权，任务书明令禁止 |
| 真实 Provider / 资金 / 渠道 / 邮件 / 短信 | BLOCKED_EXTERNAL | 10 项，不得包装为真实能力 |
| 9 项创始人授权决策 | BLOCKED_AUTH | 未获批准 |
| 0043/0044/0046 等 Migration Up/Down | 任务书禁止 | 未执行 |
| MinIO / ClamAV / BullMQ 真运行态 | 环境阻断 | 缺镜像/外部服务 |
| MFA enforce | 未授权 | 保持 shadow |
| OPS-005 灾备服务连续性 | NOT_IMPLEMENTED | 未发现完整实现 |
| 商业发布 | NOT_READY | 内部验收不等于商业就绪 |

---

## 9. 边界声明

- 本任务为内部工程实施，**未新增 Phase**
- 未执行 Migration Up/Down，未切换默认 InMemory
- 未连接生产 DB、真实 Provider、真实资金
- 未部署生产环境，未启用 MFA enforce
- 未绕过 RLS（实测跨租户写 42501 拒绝）
- 未改变 `fact.to` 唯一履约成功出口
- 未创建 PR、未合并 main、未强制推送
- 本报告不替代独立审计，不宣告全部完成
