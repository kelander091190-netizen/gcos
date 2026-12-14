# S1 Implementation Final Report

**任务编号：** `GCOS-MVP05-S1-BUYER-GUEST-SESSION-IMPLEMENTATION-AUTHORIZED-001`  
**授权状态：** AUTHORIZED（仅 S1）  
**架构依据：** `FOUNDER_DECISIONS_FINAL.md — FINAL-1.0`  
**报告时间：** 2026-12-01  
**工作区：** `GCOS_WORKSPACE_20261127`

## 最终状态

```text
SOURCE IMPLEMENTATION: COMPLETE
OFFLINE VERIFICATION: PASS
DATABASE RUNTIME VERIFICATION: NOT RUN
REDIS RUNTIME VERIFICATION: NOT RUN
PAYMENT PROVIDER: NOT CONNECTED
MIGRATION EXECUTION: NOT RUN / FILE CREATION ONLY
S2–S8 IMPLEMENTATION: NOT AUTHORIZED
COMMERCIAL RELEASE: BLOCKED
```

本轮完成的是 Buyer / Guest 身份基础源码和 S1 新增 Migration 文件创建。所有测试均为离线测试：Fake Pool 记录 SQL 与事务边界，不建立 PostgreSQL 连接。不得将本报告解释为真实数据库运行态验收。

---

## 1. 授权与边界核对

已严格遵循授权范围：

- 只实施 S1，不实施 S2–S8。
- 未执行 SQL 或 Migration；4 个 SQL 文件均标注 `FILE CREATION ONLY — NOT EXECUTED`。
- 未连接 PostgreSQL、Redis 或生产数据库。
- 未修改数据库权限、RLS 或 `SECURITY DEFINER`。
- 未修改冻结 Migration `0006`、`0013`、`0014` 及其 checksum。
- 未修改 `gcos_quote_order_finalize` 签名、intent 白名单、owner 或 ACL。
- 未修改 PRD v2.2 或历史决策文件。
- 未读取、复制、轮换或发布真实凭证。
- 未执行 Credgen / T-08。
- 未接入支付 Provider 或进行资金操作。
- 未删除任何备份。
- 未伪造 Git HEAD 或 commit hash；当前工作区无 Git 仓库，基线文件已明确记为 `NO GIT REPOSITORY IN WORKSPACE / HEAD NOT AVAILABLE / NOT FABRICATED`。

冻结基线核对结果：

```text
BASELINE FILES: 17
INTENDED MODIFIED: 2
  apps/api/src/app.module.ts
  apps/api/src/common/api-error.ts
UNEXPECTED FROZEN CHANGES: 0
```

冻结 Migration 与历史决策文件 SHA 全部保持不变。

---

## 2. 源码变更清单

### 2.1 新增 Buyer 运行时源码（13 个）

```text
apps/api/src/buyer/buyer.constants.ts
apps/api/src/buyer/buyer.ulid.ts
apps/api/src/buyer/buyer.types.ts
apps/api/src/buyer/buyer.errors.ts
apps/api/src/buyer/buyer-cookie.service.ts
apps/api/src/buyer/buyer-session.service.ts
apps/api/src/buyer/buyer-claim.service.ts
apps/api/src/buyer/buyer-session.guard.ts
apps/api/src/buyer/buyer-csrf.guard.ts
apps/api/src/buyer/buyer.dto.ts
apps/api/src/buyer/buyer.rate-limit.ts
apps/api/src/buyer/buyer.controller.ts
apps/api/src/buyer/buyer.module.ts
```

### 2.2 新增测试与测试辅助（9 个）

```text
apps/api/src/buyer/buyer-test-utils.ts
apps/api/src/buyer/buyer.ulid.test.ts
apps/api/src/buyer/buyer-cookie.test.ts
apps/api/src/buyer/buyer-session.guard.test.ts
apps/api/src/buyer/buyer-csrf.guard.test.ts
apps/api/src/buyer/buyer-session.service.test.ts
apps/api/src/buyer/buyer-claim.service.test.ts
apps/api/src/buyer/buyer-wiring.test.ts
apps/api/src/buyer/buyer-migrations.static.test.ts
```

### 2.3 修改的既有源码（2 个）

```text
apps/api/src/app.module.ts
  新增 BuyerModule import 与模块挂载。

apps/api/src/common/api-error.ts
  新增 Buyer 域 ApiErrorCode 联合类型成员。
```

修改前 / 修改后 SHA-256：

```text
apps/api/src/app.module.ts
  PRE : 5e14f9d12b96802c1ad9b1a8a2614f8938ad2932800349b1283dc5a8dafcf743
  POST: 1addc841abcaadeeccd6797f87cbcafb6b1650a45789e9cde5cdb08b2b554602

apps/api/src/common/api-error.ts
  PRE : df44f711f694140a0b5f5b44b18f5a9c3194b6c1cc98c04b8da3f4c666628d7c
  POST: 7eb70014207dfaa8abb3498431f64f10eddfdbb894345bcb0b9655bc88dfc074
```

完整最终 SHA-256 见 `S1_CHANGE_MANIFEST.sha256`；修改前基线见 `S1_PRE_IMPLEMENTATION_SHA256.txt`。

---

## 3. 新增 Migration 文件清单

仅创建，未执行：

```text
infrastructure/db/0016_buyer_session.sql
infrastructure/db/0016_buyer_session.down.sql
infrastructure/db/0017_buyer_identity.sql
infrastructure/db/0017_buyer_identity.down.sql
```

未修改 Migration 账本、未修改冻结 Migration、未新增执行记录。

---

## 4. Buyer Principal / Session 数据模型

### 4.1 `buyer_session`

- `id CHAR(26)`：Buyer Session ULID。
- `token_hash CHAR(64)`：会话凭证 SHA-256 摘要，唯一。
- `csrf_hash CHAR(64)`：CSRF 凭证摘要。
- `buyer_ref TEXT`：服务端派生的 Guest Principal 标识，格式 `guest_<26 Crockford ULID>`。
- `app_user_id CHAR(26) NULL`：仅经独立验证后的邮箱认领才绑定。
- `email` / `email_verified_at`：可选邮箱与验证时间。
- `risk_state`：`active | review | blocked`。
- `expires_at`：绝对过期时间。
- `revoked_at`：撤销时间，撤销为终态，不硬删除。
- `last_seen_at` / `created_at` / `updated_at`。
- 索引：`buyer_session_buyer_ref_idx`、`buyer_session_app_user_idx`。
- 权限：`gcos_app` 可 `SELECT, INSERT`；`UPDATE` 仅含 `last_seen_at, revoked_at, app_user_id, email, email_verified_at, risk_state, updated_at`，**不含 `expires_at`**。

### 4.2 `buyer_claim_rate`

- 维度：`order` / `ip`。
- `scope_key` 仅保存 HMAC-SHA-256 摘要，不保存原始订单号或 IP。
- `bucket_start` 为 UTC 小时桶。
- `count` 原子递增；数据库约束 `count <= 100`。
- 实现 D-2：同订单每小时 5 次、单 IP 每小时 20 次。

### 4.3 `buyer_audit_log`

- append-only 审计表；`gcos_app` 只有 `SELECT, INSERT`，无 `UPDATE` / `DELETE`。
- 记录会话创建、撤销、轮换、认领请求、失败、冲突、确认、身份验证绑定等事件。
- `0016` Down 脚本刻意保留该表，以满足 D-13 审计保留要求。

### 4.4 `buyer_identity_link`

- `buyer_ref TEXT NOT NULL UNIQUE`：每个 Guest Principal 最多绑定一个 `app_user_id`。
- `app_user_id` 无唯一约束：一个正式账户可关联多个经过独立验证的 Guest Principal（D-8）。
- `verification_method` 限制为 `EMAIL_CODE | CLAIM_TOKEN`。
- 绑定不可变，无 `UPDATE` / `DELETE` grant。

### 4.5 `claim_token`

- `token_hash`、`code_hash` 均为 HMAC-SHA-256 摘要，不保存明文验证码。
- `attempt_count <= 5`。
- `code_expires_at <= expires_at`，验证码 10 分钟、认领请求 30 分钟。
- `used_at` / `revoked_at` 保留历史，不硬删除。
- 认领确认使用 `FOR UPDATE` 行锁与事务性身份绑定。

以上身份表均为精确键信任域，无 `tenant_id`、无 RLS，沿用 `app_session` / `order_access` 的信任域模式；应用必须按唯一摘要或精确资源 ID 访问。

---

## 5. Cookie / Guard 安全行为

### 5.1 Cookie

- 会话 Cookie：`gcos_buyer_session`，HttpOnly，继承 `sessionCookieSecurity()` 的 Secure / SameSite 策略，最大生命周期 30 天。
- CSRF Cookie：`gcos_buyer_csrf`，同源 JS 可读，HttpOnly=false，但继承同一 Secure / SameSite 策略。
- 失效时同时清除两个 Cookie，并复用同一安全选项。

### 5.2 `BuyerSessionGuard`

- 仅从 `gcos_buyer_session` 读取 Buyer 凭证。
- 不读取、不回退到 `gcos_session`。
- 成功后写入 `req.buyer`，并显式清除 `req.auth`，防止 Merchant 身份泄漏到 Buyer 路由。
- 失败时清 Cookie，并通过 `buyerHttpException()` 返回不含 SQL、连接对象、token 或堆栈的错误。

### 5.3 `BuyerCsrfGuard`

- 校验 double-submit token。
- 校验 Origin / Referer 同源。
- 缺失 Origin / Referer 时 fail closed。

---

## 6. 凭证生命周期

```text
生成：32 字节 CSPRNG → base64url token；SHA-256 摘要入库
存储：仅 token_hash / csrf_hash / code_hash，不持久化明文
验证：精确摘要查找 + 撤销/过期/risk_state 检查
续期：只刷新 last_seen_at 与 updated_at，绝不延长 expires_at
撤销：revoked_at 终态 + audit，行保留
轮换：新会话 + 旧会话撤销同事务；失败 ROLLBACK
认领：验证码 HMAC 摘要、10 分钟、单码 5 次、订单 5/h、IP 20/h
投递：NoopBuyerClaimNotifier 默认 fail closed；真实通知器未配置
```

---

## 7. 路由与身份边界

新增 `/buyer/*` 路由，不修改既有 Merchant 路由：

```text
POST /buyer/session
GET  /buyer/session
POST /buyer/session/logout
POST /buyer/session/rotate
POST /buyer/claim/request
POST /buyer/claim/:orderNo/confirm
GET  /buyer/identity-links
```

`buyer_ref` 完全由服务端生成；DTO 不接受客户端指定可信身份。

仅以下两个路由同时使用 Merchant `SessionGuard`，且只读取 `req.auth.userId`：

- `POST /buyer/claim/:orderNo/confirm`
- `GET /buyer/identity-links`

不读取 `req.auth.tenantId`，不调用 Merchant 业务服务，不构成 Merchant 权限旁路。

---

## 8. 验证结果

### 8.1 Typecheck

```text
pnpm --dir apps/api typecheck
EXIT_CODE=0
RESULT=PASS
```

### 8.2 S1 定向测试

```text
vitest run --no-cache src/buyer
TEST FILES: 8 passed (8)
TESTS: 42 passed (42)
EXIT_CODE=0
RESULT=PASS
```

覆盖：

- 服务端派生 `buyer_ref`
- token / CSRF 摘要存储
- 活动会话解析与仅刷新 `last_seen_at`
- 畸形凭证前置拒绝
- 撤销终态、无 DELETE
- 同事务轮换
- 按已认证 `app_user_id` 列身份链接
- 多 Guest Principal 映射约束
- 验证码不明文返回、失败撤销、过期、5 次上限、重复绑定冲突
- 原子限流 upsert 与 `FOR UPDATE` 行锁静态断言
- Cookie Secure / HttpOnly / SameSite
- CSRF mismatch / 跨源 / 缺失来源 fail closed
- BuyerSessionGuard 清除 `req.auth`、拒绝 Merchant Cookie 回退
- 冻结基线未变

### 8.3 全量离线 API 测试

```text
vitest run --no-cache
TEST FILES: 27 passed | 11 skipped (38)
TESTS: 287 passed | 155 skipped (442)
EXIT_CODE=0
RESULT=PASS
```

全程未连接真实 PostgreSQL / Redis。测试日志中出现的 rate-limit fail-closed 错误为预期路径。

### 8.4 静态安全检查

```text
FROZEN_BASELINE_FILES: 17
UNEXPECTED_FROZEN_CHANGES: 0
BUYER_TS_FILES: 22
BUYER_RUNTIME_TS_FILES: 13
NEW_MIGRATION_FILES: 4
SECRET_OR_LOG_HITS: 0
MIGRATION_FORBIDDEN_HITS: 0
APP_MODULE_HAS_BUYER_MODULE: true
API_ERROR_HAS_BUYER_CODES: true
RESULT: PASS
```

---

## 9. 未运行与阻塞

以下项目明确为 `NOT RUN` 或 `BLOCKED`：

- 真实 PostgreSQL Migration Up/Down：`NOT RUN`
- 真实数据库 RLS / 权限 / 约束运行态验收：`NOT RUN`
- 真实并发压力测试：`NOT RUN`
- 真实 Redis 限流：`NOT RUN`
- 真实邮件 / 验证码投递：`NOT RUN`
- 真实支付 Provider：`NOT CONNECTED`
- `gcos_app` 认证恢复：`BLOCKED`
- Cart PostgreSQL 集成重新验收：`BLOCKED`
- S2–S8：`NOT AUTHORIZED`

详细事项见 `S1_OPEN_ISSUES.md`。

---

## 10. 最终结论

```text
S1 源码实施完成：YES
S1 离线验收通过：YES
数据库运行态验收：NOT RUN
商业发布可用：NO
S2 实施授权：NOT GRANTED
```

本任务在 S1 源码实施与离线验收完成后立即停止，不自动开始 S2，等待创始人另行书面授权。

---

## 11. P0 非破坏性备份

P0 非破坏性备份已完成，备份标识、文件数、字节数、verify、CRC、恢复抽样结果及审计日志状态以最终答复与工作区记忆记录为准。4 份最终交付文件在 `project_workspace` 与 `implementation_reports` 两份副本均源端/备份端 SHA 一致。所有旧备份均保留，未删除、未 prune。
