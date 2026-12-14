# S1 Buyer / Guest Session Independent Review Final

**任务编号：** `GCOS-MVP05-S1-BUYER-GUEST-SESSION-INDEPENDENT-REVIEW-001`  
**任务性质：** 独立只读源码审计 + 离线测试复跑  
**审计对象：** `GCOS-MVP05-S1-BUYER-GUEST-SESSION-IMPLEMENTATION-AUTHORIZED-001`  
**架构依据：** `FOUNDER_DECISIONS_FINAL.md — FINAL-1.0`  
**工作区：** `GCOS_WORKSPACE_20261127`  
**审计时间：** 2026-12-01

---

## 1. 审计边界与基线

本审计使用当前工作区实际源码，未使用旧 ZIP 覆盖或替代，未伪造 Git HEAD 或 commit hash。工作区无 Git 仓库，审计基线已记录为只读 SHA 清单 `S1_REVIEW_BASELINE.sha256`。

```text
审计期间源码/Migration 基线: 31/31 未变化
修改应用源码: 否
修改 Migration: 否
执行 SQL / Migration: 否
连接 PostgreSQL / Redis: 否
修改 RLS / 权限 / DEFINER: 否
读取或轮换真实凭证: 否
执行 Credgen / T-08: 否
执行真实支付 / 邮件: 否
启动 S2: 否
删除备份: 否
```

允许执行的离线验证已独立复跑：

```text
Typecheck: PASS
Buyer 定向测试: 8 files / 42 tests PASS
全量离线 API 测试: 27 passed files / 11 skipped files；287 passed / 155 skipped / 442 total
```

这些结果仅证明离线代码可执行，不证明真实运行态安全或数据库语义。

---

## 2. 最终判定

| 审计项 | 最终判定 |
|---|---|
| S1 身份架构 | **FAIL** |
| S1 会话安全 | **FAIL** |
| S1 认领与账户绑定 | **FAIL** |
| S1 Migration 静态设计 | **PASS WITH NON-BLOCKING FINDINGS** |
| S1 离线测试质量 | **FAIL** |
| S1 整体验收 | **FAIL** |

失败原因不是测试命令失败，而是源码语义、身份一致性、D-2 参数强制与测试证据等级存在阻断级问题。详见 `S1_FINDINGS_REGISTER.csv`。

---

## 3. 严重级别定义

```text
P0：可造成身份冒用、越权绑定、认领语义失效或核心授权边界破坏；阻断 S1 验收。
P1：直接违反已冻结参数或高概率导致错误安全状态；阻断 S1 验收。
P2：重要安全/可用性/审计缺口，需修复但不单独否定离线实施结论。
P3：可观测性、性能或维护性问题，不阻断 S1 验收。
```

---

## 4. A. Buyer / Merchant / Platform 身份隔离

### 4.1 已确认的正面事实

1. `BuyerSessionGuard` 只读取 `gcos_buyer_session`：
   - `apps/api/src/buyer/buyer-session.guard.ts:19-24`
   - `apps/api/src/buyer/buyer.constants.ts:3`
   - 不存在 `gcos_session` 回退；测试中携带 `gcos_session` 仍以空 token 解析（失败关闭）。
2. `BuyerSessionGuard` 成功后写入 `req.buyer` 并显式清空 `req.auth`：
   - `buyer-session.guard.ts:21-24`
3. `PlatformGuard` 未挂载到 Buyer 路由；无全局 Guard 误挂路径。
4. Merchant `SessionGuard` 本身正确：只从 `gcos_session` 解析服务端 session，重查 membership 与 tenant status：
   - `apps/api/src/auth/session.guard.ts:49-121`
   - `tenantId` 来自 DB session 行，不信任客户端输入。

### 4.2 阻断发现

**IR-S1-001（P0）：认领链路未校验订单存在、归属、未认领状态与邮箱归属。**

源码证据：

```text
buyer.controller.ts:123-127
  orderNo = dto.orderNo
  email = dto.email

buyer-claim.service.ts:144-176
  仅格式校验后 INSERT claim_token，并 notifier.send({ email, code })

buyer-claim.service.ts:228-306
  confirm 只查 claim_token 与 buyer_identity_link
  未 SELECT order / customer_order，未检查订单归属、未认领、风险状态或 email 一致性
```

场景：取得匿名 Buyer Session 后，可对任意或虚构 `orderNo` 发送验证码到自己控制的邮箱；接入真实 notifier 后可形成虚假认领、订单号枚举与审计污染。当前因 `NoopBuyerClaimNotifier` fail closed 不能实际发码，但源码语义缺陷存在。

影响：认领证据链不成立；后续若任何权益以 `buyer_identity_link` 为门禁，将造成数字商品越权风险。

阻断 S1：**是**。

**IR-S1-002（P0）：并发认领可导致 `buyer_session.app_user_id` 与 `buyer_identity_link.app_user_id` 不一致。**

源码证据：

```text
buyer-claim.service.ts:271-274
  SELECT app_user_id FROM buyer_identity_link WHERE buyer_ref=$1
  无 FOR UPDATE / advisory lock

buyer-claim.service.ts:288-294
  INSERT ... ON CONFLICT (buyer_ref) DO NOTHING

buyer-session.service.ts:251-256
  UPDATE buyer_session SET app_user_id=$2 WHERE buyer_ref=$1 AND revoked_at IS NULL
  无条件覆盖

0017_buyer_identity.sql:15
  buyer_ref TEXT NOT NULL UNIQUE
```

场景：同一 `buyer_ref` 通过两个不同 `orderNo` 并发向账号 A、B 认领；两事务各自锁住不同 `claim_token` 行，均读到“未绑定”，均执行 `bindIdentityOnClient`；`identity_link` 只保留一行但 `DO NOTHING` 吞掉冲突，会话归属可能被另一事务覆盖。

影响：身份链接与会话归属分叉，双方都可能收到成功响应，造成账户绑定争诉与潜在权益错配。

阻断 S1：**是**。

### 4.3 非阻断身份问题

- `POST /buyer/claim/:orderNo/confirm` 与 `GET /buyer/identity-links` 使用 Merchant `SessionGuard`，Controller 层只读取 `req.auth.userId`，未使用 `tenantId`/membership/角色；但 Guard 层仍强制 active tenant 与 membership（`session.guard.ts:79-115`）。纯 Guest 无 Merchant Session 时不能完成账户绑定，suspended tenant 会阻断 Buyer 认领。`buyer-session.guard.ts:23` 清空 `req.auth` 后再由 `SessionGuard` 回填，正确性依赖 `@UseGuards` 声明顺序。**IR-S1-006，P2，非阻断。**
- `confirmClaim` 未校验 `req.buyer` 与 `req.auth` 的关联；`identity-links` 完全忽略 `req.buyer`，仅按 `req.auth.userId` 查询（`:168`）。未发现跨账户读取，但身份事件主体语义不清。**IR-S1-007，P2，非阻断。**
- `POST /buyer/session` 无 Guard、无限流，每次调用写 `buyer_session` 与审计表。**IR-S1-008，P2，非阻断。**

---

## 5. B. 会话与凭证安全

### 5.1 已确认的正面事实

- `generateSessionToken()` 使用 `randomBytes(32).toString('base64url')`，256-bit 熵（`auth/crypto.ts:38-41`）。对高熵 token，SHA-256 摘要无需 HMAC；`hashToken` 仅在输入为高熵场景时合理。
- CSRF token 同样高熵；`BuyerCsrfGuard` 校验 header/cookie/digest 与 Origin/Referer 同源（`buyer-csrf.guard.ts:13-42`）。
- `BuyerCookieService` 统一继承 `sessionCookieSecurity()`；Session Cookie HttpOnly，CSRF Cookie 显式非 HttpOnly 以支持 double-submit；清除路径一致。
- `resolveSession()` 的滑动访问只更新 `last_seen_at`，不更新 `expires_at`；`0016_buyer_session.sql:66-68` 的 UPDATE grant 也不包含 `expires_at`。
- `revokeSession()` 使用 `revoked_at IS NULL` 条件更新，撤销为终态，无硬删除。

### 5.2 阻断发现

**IR-S1-003（P1）：轮换重置 30 天绝对过期，违反 FINAL-1.0 D-2。**

证据：

```text
buyer-session.service.ts:181-185
  SELECT buyer_ref, app_user_id, email, email_verified_at
  未读取原 expires_at

buyer-session.service.ts:194-209
  INSERT expires_at = new Date(Date.now() + BUYER_SESSION_TTL_MS)

buyer-session.service.ts:225-230
  返回值也重新计算 Date.now()+30d

FOUNDER_DECISIONS_FINAL.md:47,76
  临时凭证绝对有效期 30 天；绝对过期不得延长
```

场景：持有有效旧凭证者每 29 天轮换一次，可将临时凭证无限续命。阻断 S1：**是**。

**IR-S1-004（P1）：并发轮换同一旧 token 可产生两个有效新 token。**

证据：

```text
buyer-session.service.ts:176
  resolveSession 在事务外读取旧凭证

buyer-session.service.ts:181-215
  SELECT 后 INSERT 新行；UPDATE 旧行 revoked_at 未检查 rowCount

buyer-session.service.ts:224
  无论旧行是否被本次抢占，均 COMMIT
```

场景：两个并发 rotate 都通过旧凭证校验、都插入新会话；旧 token 被撤销，但两个新 token 同时有效。单点撤销与风控封禁被绕过。阻断 S1：**是**。

### 5.3 其他会话发现

- 重复 claim 请求同一 `(buyerRef, orderNo)` 时，确定性 `token_hash`（`buyer-claim.service.ts:89-91`）撞 `claim_token.token_hash UNIQUE`（`0017:30`），且限流已在 `:157-158` 提交；异常被通用错误映射为 500。**IR-S1-005，P1，阻断。**
- 未处理异常日志输出 `String(exception)`（`all-exceptions.filter.ts:48`），可能把 SQL/约束细节写入日志。**IR-S1-014，P3，非阻断。**
- `createSession` 的 `reqId` 硬编码 `'unknown'`（`buyer.controller.ts:43`），失败请求无法与 middleware requestId 关联。**IR-S1-013，P3，非阻断。**

---

## 6. C. 认领与账户绑定

应用常量与原子执行设计部分符合 D-2：

```text
buyer.constants.ts:6-18
  session 30d；claim 30min；code 10min；单码 5 次；订单 5/h；IP 20/h

buyer-claim.service.ts:122-142
  ON CONFLICT ... WHERE count < limit RETURNING count 原子递增

buyer-claim.service.ts:230-236
  claim_token 使用 FOR UPDATE

0017_buyer_identity.sql:15,25-26
  buyer_ref UNIQUE；app_user_id 仅有普通索引
  D-8 的一账户多 Guest Principal 映射成立
```

但存在前述 IR-S1-001、IR-S1-002、IR-S1-005，且数据库约束只校验相对过期顺序：

```text
0017_buyer_identity.sql:46-47
  code_expires_at > created_at AND code_expires_at <= expires_at AND expires_at > created_at
```

该约束不强制 10min / 30min 上限；`buyer_session.expires_at`（`0016:23`）也没有 `expires_at > created_at` 或 30 天上限 CHECK。**IR-S1-009，P2，非阻断。**

---

## 7. D. Migration 静态设计

详细逐文件审查见 `S1_MIGRATION_STATIC_REVIEW.md`。总评：事务边界、细粒度列级 GRANT、append-only 审计表与 Down 保留审计表设计基本合理；未发现冻结 `0006` / `0013` / `0014` 或账本 checksum 被改动。

主要非阻断问题：

```text
IR-S1-009：D-2 TTL 未由 DB CHECK 强制
IR-S1-012：0016/0017 未纳入 Migration registry/ledger，当前无合法执行路径
IR-S1-015：buyer_audit_log 缺少查询索引；buyer_session.expires_at 缺少 > created_at CHECK
```

Migration 静态设计判定：`PASS WITH NON-BLOCKING FINDINGS`。  
注意：这是静态设计判定，不代表 Migration 已执行或数据库结构已验收。

---

## 8. E. 离线测试质量

独立复跑的命令与结果：

```text
pnpm typecheck                                      EXIT 0
vitest run --no-cache src/buyer                     8 files / 42 tests PASS
vitest run --no-cache                               27 passed files / 11 skipped files
                                                    287 passed / 155 skipped / 442 total
```

测试分类见 `S1_TEST_EVIDENCE_MATRIX.md`。关键问题：

- 8 个 Buyer 测试文件中没有 `Test.createTestingModule` / `createNestApplication`，没有 HTTP 级请求；`@UseGuards` 装饰器从未实际运行。**IR-S1-010，P1，阻断“真实 Controller/Guard 接线已验收”的解释。**
- 并发认领、并发轮换、原子限流、真实事务回滚均没有真实数据库并发测试；Fake Pool 只记录 SQL 与调用顺序，静态测试只检查字符串存在。**IR-S1-011，P2，非阻断于源码离线实施结论，但不得解释为运行态验收。**
- 42 项测试与报告数字一致，但测试通过不能覆盖上述源码缺陷。

离线测试质量判定：`FAIL`，原因是授权要求中的真实 Controller/Guard 接线与并发行为没有获得可采信证据，且现有测试无法发现 IR-S1-001～IR-S1-005。

---

## 9. 独立审计最终结论

```text
S1 身份架构: FAIL
S1 会话安全: FAIL
S1 认领与账户绑定: FAIL
S1 Migration 静态设计: PASS WITH NON-BLOCKING FINDINGS
S1 离线测试质量: FAIL
S1 整体验收: FAIL
```

阻断发现汇总：

```text
IR-S1-001  P0  认领未校验订单存在/归属/未认领/邮箱归属
IR-S1-002  P0  并发认领导致身份链接与会话归属分叉
IR-S1-003  P1  轮换延长绝对过期，违反 D-2
IR-S1-004  P1  并发轮换产生两个有效新 token
IR-S1-005  P1  重复 claim 请求 500 且消耗限流
IR-S1-010  P1  无真实 Controller/Guard 接线与并发测试
```

本独立审计不修改任何源码或证据。完成后停止，不启动 S2，等待创始人审阅和下一步授权。
