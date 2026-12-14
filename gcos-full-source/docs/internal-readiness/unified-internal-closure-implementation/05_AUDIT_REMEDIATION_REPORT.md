# 05 — 独立审计整改报告

- 任务：`GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-IMPLEMENTATION-001`（未结项修复，不新增 Phase）
- 基线 HEAD：`7592098b71d3fee28452d003ac48ee7fd7f1df8e`
- 执行时间：2026-12-15 04:56–05:12
- 性质：修复 ChatGPT 独立审计发现的全部可修复问题

---

## 0. 结论

| 维度 | 结果 |
|---|---|
| TEN-007 / ORD-007 / NOT-003 fail-closed 整改 | **完成** —— 不再信任客户端事实、不用 SHA256 冒充记录 |
| 真实 HTTP 集成测试 | **21/21 PASS**（真实 NestJS HTTP，非领域函数测试） |
| API 全量回归 | **1247 passed / 200 skipped，exit 0** |
| Web 全量回归 | **135/135，exit 0** |
| 七项状态提升复核 | **七项全部降级**（QA 独立结论，KEEP_VERIFIED 0/7） |
| 136 项终态 | 52 / 12 / 52 / 1 / 10 / 9 = 136 |
| 冻结边界 | **全部哈希 MATCH** |
| 商业发布 | **NOT_READY（不变）** |

---

## 1. 逐项修复

### 1.1 TEN-007 租户生命周期

| 审计问题 | 修复 | 实证 |
|---|---|---|
| 资格判定信任客户端 query 的 legalHold/openOrders/pendingRefunds/unsettledFinancialRecords/activeEntitlements/requiredEvidenceComplete | 删除 `TenantClosureCheckQueryDto` 六个客户端字段；`closure-eligibility` 改 GET 无参；返回 `code=UNVERIFIED` / `eligible=false` / `authoritative=false` / `deletionPerformed=false` / `reason=NO_AUTHORITATIVE_SOURCE` + 六项 checks 全 UNVERIFIED + errors 说明须平台重判 | HTTP 测试 `TEN-007 eligibility is fail-closed UNVERIFIED` + `ignores client-supplied forged facts` PASS |
| 导出申请前后端参数不匹配（前端只发 reason，后端要求 scopes） | `TenantExportRequestDto.scopes` 改 `@IsOptional` | HTTP 测试 `export request is NOT_IMPLEMENTED` PASS（201，不再 422） |
| 用 SHA256 requestReference 冒充已记录申请 | 删除 `createHash` 与 requestReference；返回 `status=NOT_IMPLEMENTED` / `persisted=false` / `reason=NO_APPROVED_PERSISTENCE_PATH` | HTTP 测试断言 `requestReference === undefined`、`persisted === false` PASS |
| 租户关闭不得删除数据 | `deletionPerformed:false` 恒定；无删除代码 | HTTP 测试 PASS |
| 无权限/未认证/无 CSRF | 保持 guard 链 | 三项负向 HTTP 测试 PASS |

### 1.2 ORD-007 订单验收

| 审计问题 | 修复 | 实证 |
|---|---|---|
| DTO 让客户端提交 orderState/hasOpenDispute/hasPendingRefund/deliveryConfirmedAt/lastFulfilledAt/autoAcceptDays | 删除全部可伪造字段与 `@Body`；仅用 path `orderNo` | HTTP 测试 `ORD-007 rejects forged order facts` PASS（伪造字段被忽略，仍 UNVERIFIED） |
| 无权威订单数据源却返回可信 ACCEPT | 返回 `code=UNVERIFIED` / `accepted=false` / `stateChanged=false` / `reason=NO_AUTHORITATIVE_ORDER_SOURCE` | HTTP 测试 PASS |
| 保持只读、`fact.to` 唯一出口 | 不调任何状态变更；`fulfilmentExit:'fact.to'` 标注 | HTTP 测试 PASS |

### 1.3 NOT-003 通知偏好

| 审计问题 | 修复 | 实证 |
|---|---|---|
| InMemory Map 被当作持久化 | 所有响应带 `PERSISTENCE_DISCLOSURE`：`persistence=IN_MEMORY_PROCESS_LOCAL` / `persisted=false` / `volatile=true` / `restartLoss=true` / `authoritative=false` | HTTP 测试 `list declares in-process-only persistence` PASS |
| 退订只改显示，不拦截真实发送 | 响应带 `deliveryInterception=NOT_WIRED` + note 明确未接入 `NotificationCenterService.enqueue` | HTTP 测试 `unsubscribe reports NOT_WIRED` PASS |
| 无持久化 Repository 却擅自切换 DB | 全库检索确认无 Repository；未切 DB、未加 Migration；标未验证 | 源码实证 |
| 非法 category 被接受（HTTP 实证缺陷） | `@IsEnum(array)` 改 `@IsIn` + 运行时 `assertValidKey` 双保险 | 6 个文件单独 eslint 0；HTTP 测试 PASS |
| 存储缺 `@Injectable` 导致 500（HTTP 实证缺陷） | 加 `@Injectable()` + 显式 `@Inject()`（vitest/esbuild 不发射 paramtypes） | HTTP 测试从 500 恢复 200/201 PASS |
| 重复 unsubscribe 刷新时间戳（真实幂等 bug） | 已退订则保留原 `unsubscribedAt` | HTTP 测试 `unsubscribe is idempotent` PASS |

### 1.4 FEE-007 附带修复

| 审计/实测问题 | 修复 |
|---|---|
| 非法输入返回 500（普通 Error 被 `unifiedHttpException` 映射为 INTERNAL_ERROR） | 改抛 `UnifiedDomainError(VALIDATION_ERROR, FEE_SIMULATION_*, 400)`，映射为 4xx |

### 1.5 前端如实展示（frontend-lead）

| 页面 | 整改 |
|---|---|
| TEN-007 | GET 不带伪造字段；琥珀色 UNVERIFIED 徽标；「服务端暂无权威数据源，未执行删除」；关闭按钮 disabled |
| TEN-007 导出/关闭 | 显示 `NOT_IMPLEMENTED` / `persisted:false` / `NO_APPROVED_PERSISTENCE_PATH`；删除「已提交审核」文案 |
| ORD-007 | 仅提交 `{orderNo}`；显示 UNVERIFIED，历史 ACCEPT 码改琥珀「未核验（历史码）」；无写按钮 |
| NOT-003 | 常驻 `IN_MEMORY_PROCESS_LOCAL` 与 `NOT_WIRED` 提示；EMAIL/SMS BLOCKED_EXTERNAL；SECURITY 禁用态 |

---

## 2. 真实 HTTP 集成测试（21 项）

文件：`apps/api/src/unified/unified-http-audit.test.ts`

方法：真实 NestJS app 监听临时端口 + stub guard 控制认证/权限/CSRF + `fetch` 发真实 HTTP 请求。非领域函数调用。

覆盖矩阵：

| 场景 | TEN-007 | ORD-007 | FEE-007 | NOT-003 |
|---|---|---|---|---|
| 正常请求与响应 | ✅ | ✅ | ✅ | ✅ |
| DTO 缺字段/非法字段 | ✅ | ✅（伪造字段被忽略） | ✅ | ✅ |
| 未认证 | ✅ | ✅ | ✅ | ✅ |
| 无权限 | ✅ | — | ✅ | — |
| 跨租户访问 | ✅（tenantId 服务端派生） | — | — | ✅（租户隔离） |
| 权威数据缺失 → UNVERIFIED | ✅ | ✅ | — | — |
| 重复请求/幂等 | — | — | ✅（同输入同结果） | ✅（时间戳稳定） |
| 不伪造持久化 | ✅ | ✅ | ✅（ledgerWritten:false） | ✅ |
| 退订拦截未接线 | — | — | — | ✅（NOT_WIRED） |

证据：`evidence/HTTP_AUDIT_TEST_FINAL.log` — **21/21 PASS，exit 0，SHA-256 `3d300a38…`**

### 2.1 测试局限如实记录

- vitest/esbuild 不发射 file-local DTO 类的 `design:paramtypes` 元数据，`ValidationPipe` 的 class-validator 在测试环境对部分字段不生效（已用独立 `validate()` 验证装饰器本身正常）。因此 DTO 非法字段测试采用"业务 fail-closed 断言"（如 `persisted:false`、`deliveryInterception:NOT_WIRED`）而非仅依赖 400 状态码。
- 生产环境 `main.ts` 使用真实 TS 编译，装饰器元数据正常；本次未改生产配置。

---

## 3. 136 项矩阵重审（QA 独立结论）

QA 独立复核报告：`F_QA_AUDIT/01_SEVEN_ITEMS_RECLASSIFICATION_AUDIT.md`（249 行 / 20,171 B / SHA-256 `112d8670…`）

**结论：KEEP_VERIFIED 0/7，七项全部 DOWNGRADE_TO_IMPLEMENTED_NOT_VERIFIED**

| 项 | 最强证据 | 缺失证据 | 判定 |
|---|---|---|---|
| OPS-003 | 领域/SLA、InMemory、PG16 跨池持久化 | HTTP E2E、浏览器 E2E、默认 PG 运行时 | 降级 |
| SUB-001 | entitlement 领域/InMemory、PG16 聚合与 RLS | 产品级裁决闭环、浏览器 | 降级 |
| SUB-002 | 状态机/续费领域、PG16 原子转换 | HTTP 续费/转换 E2E | 降级 |
| SUB-003 | 升降级领域、PG16 陈旧转换拒绝 | HTTP plan-change/plan-preview E2E | 降级 |
| SUB-004 | PG16 RLS 读/写隔离 | 默认 memory 不启用 RLS、HTTP 权限执行 E2E | 降级 |
| USAGE-001 | PG16 UNIQUE 幂等 | POST events → DB 回读 E2E | 降级 |
| USAGE-003 | unpriced bill 领域/PG 断言 | HTTP bill → 前端展示 E2E | 降级 |

**关键证据链断裂**：Repository PG16 PASS ≠ runtime 启用（`unified-persistence-mode.ts:20`、module `:65/71/83`）；PG 测试默认 skip（`:26`）；七项无 fetch 级 HTTP E2E。

**最终 136 项六状态分布**（`FINAL_136_TRANSITIONS.json`）：

| 状态 | 数量 |
|---|---:|
| IMPLEMENTED_AND_VERIFIED | **52** |
| IMPLEMENTED_NOT_VERIFIED | **12** |
| PARTIAL | **52** |
| NOT_IMPLEMENTED | **1** |
| BLOCKED_EXTERNAL | **10** |
| BLOCKED_AUTH | **9** |
| **合计** | **136** |

此前提升后的 59/5/52/1/10/9 **已撤销** —— 不为维持完成率保留不成立的 VERIFIED。

---

## 4. 最终回归证据

| 测试 | 结果 | 退出码 | SHA-256 |
|---|---|---:|---|
| HTTP 集成（真实 NestJS） | **21/21 PASS** | 0 | `3d300a38…` |
| 后端 unified 模块 | 80 passed / 8 skipped | 0 | — |
| API 全量 | **1247 passed / 200 skipped（173 files passed / 18 skipped）** | 0 | `22c34200…` |
| Web 全量 | **135/135（12 files）** | 0 | `048bc615…` |
| API tsc | 0 error | 0 | — |
| API eslint | 0 error | 0 | — |
| Web tsc | 0 error | 0 | — |
| Web eslint | 0 error | 0 | — |

**SKIP 纪律**：200 skipped 为 PG/MinIO/ClamAV/BullMQ 环境相关测试，未伪造 PASS；8 项 PG 集成已在 B 阶段用正确凭据单独跑通 8/8（见 `01_PG16_SAFETY_CHECK_AND_TEST_RESULT.md`），两处证据不混用。

---

## 5. 冻结哈希核验（全部 MATCH）

| 对象 | SHA-256 |
|---|---|
| `session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` |
| `platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` |
| `payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` |
| Migration 119 文件汇总 | `e288d18af1e249502d86df1dbb426d1ff1d5f0075905e1135fa224e20e754f16` |
| `package.json` | `a4b52bbe361982bbd7342229e8a4b0b719aa5b12ac23fe9eab26a09a469ef07a` |
| `pnpm-workspace.yaml` | `4fd6f6d5b36b43eacc6d980520aaf3b7a5007f71343c88e649c4961c575740fd` |
| `pnpm-lock.yaml` | `b105781eafe5a534e4296d947278f3e0139c1cd6e8ddc3eb4473be0653546fad` |
| `tsconfig.base.json` | `3cab4e45c8d1f30788052c9c4418b91a582f6407029f91646442ae47beb9b502` |
| `.gitignore` | `e833b63f61884d060a995fcb6a2cb6867333a650a30b4ca2c806a41857226f04` |

未改 payment.ts/webhook.ts/amount.ts、0006/0013/0014/finalize 签名、intent 白名单、退款语义、`fact.to` 唯一履约出口。

---

## 6. 备份

沿用 `GCOS_BACKUP_20261215_021217`（103,452 文件 / 26,960,476,118 B / SHA256+CRC+恢复 12/12 PASS），本轮无新代码基线备份（整改在已备份基线上进行；如需回滚按该备份执行）。

---

## 7. 未解决事项

| 项 | 类型 | 说明 |
|---|---|---|
| TEN-007 真实关闭/导出 | NOT_IMPLEMENTED | 无服务端权威数据源、无获准持久化路径；当前仅评估/申请入口且明确未实现 |
| ORD-007 可信验收判定 | UNVERIFIED | 无权威订单读取 Repository |
| NOT-003 持久化与发送拦截 | 未验证 | 仅进程内 Map，未接 `NotificationCenterService.enqueue` |
| 默认 InMemory cutover | 冻结授权 | L2 未做，任务书禁止 |
| 真实 Provider/资金/渠道/邮件/短信 | BLOCKED_EXTERNAL | 10 项 |
| 9 项创始人授权决策 | BLOCKED_AUTH | 未获批准 |
| 0043/0044/0046 Migration | 任务书禁止 | 未执行 |
| MFA enforce | 未授权 | 保持 shadow |
| OPS-005 灾备连续性 | NOT_IMPLEMENTED | 未发现完整实现 |
| 商业发布 | NOT_READY | 内部验收不等于商业就绪 |

---

## 8. 边界声明

- 未新增 Phase、未执行 Migration Up/Down、未切默认 InMemory
- 未连接生产 DB、真实 Provider、真实资金；未部署；未启用 MFA enforce
- 未绕过 RLS；未改 `fact.to` 唯一履约出口
- 未创建 PR、未合并 main、未强制推送
- 本报告不替代独立审计，不宣告全部完成
