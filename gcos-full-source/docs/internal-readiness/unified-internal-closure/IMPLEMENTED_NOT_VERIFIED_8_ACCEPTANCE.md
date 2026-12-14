# IMPLEMENTED_NOT_VERIFIED 8 项验收核查 — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001

- 生成时间：2026-12-14
- 数据源：`docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md`（8 项 ID 唯一实证来源）
- 修正说明：初版仅识别 5 项、另 3 项"待核出"；本版从矩阵最终状态列实证出全部 8 项 = 前 5 项 + **USAGE-001/002/003**。
- 性质：只读核查报告 + 独立 E2E 实测结果回填。**qa-lead 已独立执行 8 项实测并落盘 `QA_EVIDENCE.md`**（SHA-256 `3546031151f40863b66a5afb5cf5c11e281e23e25bb5931e56457f5c45a6e65c`，17327 B），结论：**8/8 产品级 E2E = SKIP，0 项达 IMPLEMENTED_AND_VERIFIED 门槛**。详见 §3。
- **分类修订（ChatGPT 审查后）**：原判 A 的各项已按"缺 HTTP API / 前端入口 / DB 持久化落地不得判 A"原则重判，**8 项内部实现全部判 B**；真实计费、真实渠道等外部/授权事项单独标注 **C**，不与 B 混合。详见 §2。
- 硬约束：`COMMERCIAL_RELEASE = NOT_READY`；SKIP 不计 PASS；Mock/InMemory/INTERNAL_SIMULATION 不算真实能力；隔离 PG16 凭据失败（28P01）不得写成产品 PASS。

---

## 1. 8 项唯一 ID（已全部实证）

矩阵最终状态列 = `IMPLEMENTED_NOT_VERIFIED` 的 8 项：

| # | ID | 需求 | 基线来源 |
|---|---|---|---|
| 1 | FEE-007 | 费率模拟与审计 | NOT_IMPLEMENTED / FIX_IN_PHASE37 |
| 2 | NOT-003 | 通知偏好与退订 | NOT_IMPLEMENTED / FIX_IN_PHASE37 |
| 3 | OPS-003 | 事故管理 | NOT_IMPLEMENTED / FIX_IN_PHASE36 |
| 4 | ORD-007 | 验收与自动完成 | NOT_IMPLEMENTED / FIX_IN_PHASE37 |
| 5 | TEN-007 | 租户导出与关闭 | NOT_IMPLEMENTED / FIX_IN_PHASE37 |
| 6 | USAGE-001 | 资源事件计量 | NOT_IMPLEMENTED / FIX_IN_PHASE36 |
| 7 | USAGE-002 | 额度、警告与超额 | NOT_IMPLEMENTED / FIX_IN_PHASE37 |
| 8 | USAGE-003 | 资源费用账单 | NOT_IMPLEMENTED / FIX_IN_PHASE37 |

> 注：ID 5 矩阵原文为 `TEN-007`，本报告沿用 PRD 编号。

---

## 2. 逐项核查

判定口径：
- **A 类** = 源码/领域实现存在，缺产品级 E2E/浏览器/负向证据（补测试即可闭合）。
- **B 类** = 源码仍有功能缺口，需补实现（不可仅靠测试闭合）。
- 环境标注：隔离 PG16 / Mock Provider / InMemory 一律非生产 LIVE。

### 2.0 分类判据（ChatGPT 审查后修订）

**判据**：缺 HTTP API、前端入口或数据库持久化落地者，**不得因领域测试通过而判 A**。需内部开发的功能判 **B**；真实计费/真实渠道/授权等外部事项单独标注 **C**，不与 B 混合。
**关键事实**：本项目默认持久化为 memory —— `unified-persistence-mode.ts:20` 默认 `memory`（env `SUBSCRIPTION_PERSISTENCE_MODE`）；ops 同样默认 memory。故 8 项**无一具备 DB 持久化落地**，按判据全部不得判 A。
**产品级 E2E**：8/8 保持 **SKIP**（QA_EVIDENCE.md 实测），本轮无新的有效测试结果。

### 2.1 FEE-007 费率模拟与审计
- HTTP API：**无独立费率模拟 controller**（`grep -riE 'fee.*simulat' --include='*.controller.ts'` = 0 命中）→ 缺 API。
- 前端入口：`/dashboard/settlement`、`/platform/(console)/settings` 有 fee 相关页面，但无"模拟报价→审计留痕"完整入口。
- DB 持久化：fee_snapshot（0052 FILE_CREATION_ONLY，账本未注册、未生产执行）；默认 memory。
- 测试证据：领域+适配器 45/45 PASS（内部），产品级 E2E **SKIP**。
- **结论：B**（缺独立 HTTP API + DB 持久化落地，内部可补）；真实费率计费属资金授权 → 单独记 **C**。
- 剩余缺口：费率模拟 API、前端模拟入口、审计落库持久化、产品级 E2E；真实计价 C。

### 2.2 NOT-003 通知偏好与退订
- HTTP API：ops 通知/偏好端点存在（内部状态投影）。
- 前端入口：`/platform/*` 通知中心（REAL_ENDPOINTS 通知中心:59）。
- DB 持久化：`ops_outbox_entry` 无 RLS（platform-intent exception，SECURITY DEFINER）；**默认 memory**（`outbox-mode.ts:12-18`，PG 需 `OPS_OUTBOX_MODE=shadow|postgres`，切换需授权）。
- 测试证据：领域 PASS，产品级 E2E **SKIP**。
- **结论：B**（缺 DB 持久化落地 + 产品级 E2E，内部可补）；真实邮件/短信送达 → 单独记 **C**（BLOCKED_EXTERNAL）。
- 剩余缺口：outbox 默认切换需授权、偏好/退订产品级 E2E；真实渠道 C。

### 2.3 OPS-003 事故管理
- HTTP API：`incident.controller.ts:37 @Controller('platform/ops/incidents')`、`:44 platformIncidentList`；`incident.service.ts:33 create`、`:87 transition`。
- 前端入口：`/platform/(console)/incidents/page.tsx`、`incidents/[id]/page.tsx` 存在。
- DB 持久化：`incident.repository.ts` 存在，但 **ops 默认 memory**（`ops-persistence-mode.ts:14-19`）。
- 测试证据：`incident-write-gate.test.ts:21-25` 13 操作 ENFORCED 绑定 incident_mutation + HIGH_RISK_STEP_UP PASS；产品级 E2E **SKIP**；附加 PG 集成 **FAIL_ENV**（28P01）。
- **结论：B**（源码+API+前端齐，但缺 DB 持久化落地与产品级 E2E）。
- 剩余缺口：ops 持久化落地（需授权）、事故创建→升级→关闭产品级 E2E。

### 2.4 ORD-007 验收与自动完成
- HTTP API：payment-intake 链路；`payment-intake.service.ts:124` 写 `fact.to`、`:308` 判 `fact.to !== 'succeeded'`。
- 前端入口：验收确认入口未实证完整接线。
- DB 持久化：payment 投影表；默认 memory。
- 测试证据：领域 PASS；产品级 E2E **SKIP**。受冻结约束：自动完成必须走 `fact.to` 唯一出口，**不得新增第二出口**。
- **结论：B**（缺产品级 E2E 与 DB 持久化落地；验收前端入口未完整接线）。
- 剩余缺口：验收触发自动完成的产品级 E2E；不得绕过 `fact.to`。

### 2.5 TEN-007 租户导出与关闭
- HTTP API：**全库无租户级 tenant export/close 路由**（`grep -rniE 'tenant.*(export|close|delete)' --include='*.controller.ts'` = 0 命中）。仅 `account-lifecycle.controller.ts:56 export-request`、`:75 closure-request` 属**个人账户级**。
- 前端入口：**无租户级导出/关闭前端**（`grep -rniE 'tenant.*(export|close)' apps/web/src` = 0 命中）。
- DB 持久化：account_lifecycle ENABLE+FORCE RLS（0032/0055 双 GUC），但为个人级；默认 memory。
- 测试证据：account-lifecycle 个人级有测试；产品级 E2E **SKIP**。
- **结论：B（源码缺口）** —— 租户级导出/关闭 API 与前端**均不存在**，非纯测试可闭合。**禁止用个人账户生命周期冒充租户导出**。
- 剩余缺口：新增独立租户级导出/关闭 API + 前端 + 持久化 + E2E。

### 2.6 USAGE-001 资源事件计量
- HTTP API：`usage.controller.ts:18 @Controller('merchant/usage')`、`:23 @Post('events')`。
- 前端入口：`/dashboard/settings/subscription` + `UsageStatementPanel.tsx`（接 `GET /merchant/usage/bill`，显示 unpriced/NOT_PRICED）。
- DB 持久化：`usage-metering.ts:14 InMemoryUsageRepository` **默认 InMemory**；真实 PG 需 `SUBSCRIPTION_PERSISTENCE_MODE=postgres`。
- 测试证据：领域 PASS；产品级 E2E **SKIP**；附加 PG 集成 **FAIL_ENV**（28P01）。
- **结论：B**（缺 DB 持久化落地 + 产品级幂等 E2E，内部可补）；真实计费 → 单独记 **C**。
- 剩余缺口：PG 持久化落地（需授权）、事件重放只记一次 + statement 生成产品级 E2E；真实计费 C。

### 2.7 USAGE-002 额度、警告与超额
- HTTP API：`usage.controller.ts:38 @Get('quota')`；`usage-metering.ts:102 quota` 逻辑。
- 前端入口：**quota 前端 0 命中**（`grep -rli quota apps/web/src/app` = 0）→ **缺前端入口**。
- DB 持久化：默认 InMemory（同 USAGE-001）。
- 测试证据：领域 PASS；产品级 E2E **SKIP**。
- **结论：B**（缺前端入口 + DB 持久化落地，内部可补）；真实额度计费 → 单独记 **C**。
- 剩余缺口：额度/警告/超额前端入口、PG 持久化、产品级 E2E；真实计费 C。

### 2.8 USAGE-003 资源费用账单
- HTTP API：`usage.controller.ts:58 @Get('bill')`（unpriced statement）。
- 前端入口：`UsageStatementPanel.tsx:9-10,59,77-78,144-145`（NOT_PRICED / monetaryEffect NONE / INTERNAL_SIMULATION，明确不收费不开票非账单）。
- DB 持久化：默认 InMemory；unpriced statement 未落 PG。
- 测试证据：领域 PASS；产品级 E2E **SKIP**。
- **结论：B**（缺 DB 持久化落地 + 产品级 E2E）；**真实计价/账单属资金授权 → C**（单独标注，不混合）。
- 剩余缺口：PG 持久化、unpriced statement 产品级 E2E；真实计价与账单展示 C。

---

## 3. 汇总与边界（qa-lead 实测已回填）

| 结论 | 项数 | 说明 |
|---|---:|---|
| **内部实现分类 = B** | **8** | 缺 HTTP API / 前端入口 / DB 持久化落地，需内部开发；**无一判 A** |
| 真实计费/渠道等 C 成分 | 单独标注 | FEE-007 真实计费、USAGE-002/003 真实计费、NOT-003 真实邮件短信 → 各自在逐项中记 C，不与 B 混合 |
| 产品级 E2E 主判定 = SKIP | 8 | 无一项达 IMPLEMENTED_AND_VERIFIED 门槛，0 项提升 |
| 内部证据 PASS | 8 | 单元/领域/适配器/静态写门 4 文件 45/45 PASS（UNIT_DOMAIN_EXIT=0） |
| 隔离 PG16 附加集成 FAIL_ENV | 8 | 1 文件 8/8 FAIL，根因 `gcos_app` 密码认证 28P01（凭据不匹配，具体原因尚未确定），按 BLOCKED 处理 |
| 真实资金/计费接线 | 0 | USAGE-003/FEE-007 真实计费属授权阻断，不得包装为已验证 |

**独立实测结果（qa-lead 已回报并核验原始日志）**：
- `evidence/QA_EVIDENCE_UNIT_DOMAIN.log`：4 files passed / 45 tests passed / exit 0，SHA-256 `efccb3457109637f0c1b053eed5a470dc31075b1d4951e041d5153cd08a5e0ff`。
- `evidence/QA_EVIDENCE_PG_INTEGRATION.log`：1 file failed / 8 tests failed / exit 1，根因 SQLSTATE 28P01 `password authentication failed for user "gcos_app"`（auth.c:323），SHA-256 `8a6e818eacd6c7e2f37a24f18277bc89970ccda1d4d991f51d67e6ac65f5a63d`。
- 8 项逐项主判定：FEE-007 / NOT-003 / OPS-003 / ORD-007 / TEN-007 / USAGE-001 / USAGE-002 / USAGE-003 **全部 SKIP**（0 PASS、0 产品断言 FAIL）；OPS-003、USAGE-001 附加 PG 集成 `FAIL_ENV`。
- **可提升为 IMPLEMENTED_AND_VERIFIED 的项：0**。8 项维持原状态，按 ChatGPT 审查/书面授权后再决定是否补产品级 E2E 环境。

**PostgreSQL 环境阻断的准确描述（ChatGPT 审查后修正）**：
- 测试 `apps/api/src/unified/unified-postgres.integration.test.ts` 实际读取的环境变量：`UNIFIED_PG_RUNTIME`（:26，`=== '1'` 才启用）、`UNIFIED_PG_HOST`（:29）、`UNIFIED_PG_PORT`（:30，默认 55432）、admin pool 用 `UNIFIED_PG_ADMIN_USER`（:45）+ `UNIFIED_PG_ADMIN_PASSWORD`（:46），**app pool 密码取 `APP_DB_PASSWORD`（:57，用户固定 `gcos_app`）**。
- QA 命令**已提供 `APP_DB_PASSWORD`**，故 **28P01 根因记录为「凭据不匹配，具体原因尚未确定」**，不再断言环境变量未提供。
- 未确定原因（不做推断）：`APP_DB_PASSWORD` 的值与容器内 `gcos_app` 角色实际密码是否一致、目标库 `gcos_phase8_e2e_pg16_rt_001` 内 `gcos_app` 角色密码是否与容器初始化一致，均未经核实。
- 处置边界：**未输出 Secret、未重置密码、未关闭认证、未绕过 RLS、未接触生产数据库**；阻断保留，不因领域测试通过而判 PASS。

## 4. 边界声明

- 只读核查；未修改源码/Migration/DB/配置/冻结文件。
- 未连生产、真实 Provider、真实资金。
- `COMMERCIAL_RELEASE = NOT_READY` 不变。
- 提交 ChatGPT 独立审查；审查前不进入代码实施。
