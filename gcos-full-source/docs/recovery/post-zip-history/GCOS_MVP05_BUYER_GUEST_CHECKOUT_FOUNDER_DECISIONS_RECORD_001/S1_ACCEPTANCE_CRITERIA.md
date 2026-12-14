# S1 验收标准与门禁设计（S1_ACCEPTANCE_CRITERIA）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-FOUNDER-DECISIONS-RECORD-001/S1-DRAFT` |
| 文档版本 | `DRAFT-1.0` |
| 生成日期 | `2026-12-01` |
| 文件性质 | `IMPLEMENTATION ACCEPTANCE DESIGN / NOT AUTHORIZED` |
| 实施授权 | `NOT GRANTED` |
| 当前验证状态 | `DESIGN ONLY — NO TESTS EXECUTED` |

---

## 0. 使用说明

本文定义 S1 未来实施完成时必须满足的门禁。当前所有检查项状态均为 `DESIGN ONLY / NOT RUN`，不得解释为已通过。任何真实 PostgreSQL、Redis、支付或生产配置验证均需单独授权。

---

## 1. 决策一致性门禁

| 检查项 | 通过标准 | 当前状态 |
|---|---|---|
| D-1 | `req.buyer` 独立于 `req.auth`；Buyer 不进 membership；Buyer 不获得商户角色 | `DESIGN ONLY` |
| D-2 | claim 30min；临时凭证绝对 30 天；验证码 10min；单码 5 次；同订单 5/h；单 IP 20/h；绝对过期不可延长 | `DESIGN ONLY` |
| D-5 | 新增 `/buyer/*`；旧 Merchant 路由保留不改 guard | `DESIGN ONLY` |
| D-8 | 一个账户可关联多个独立验证的 Guest Principal；每个 `buyer_ref` 只能绑定一个账户 | `DESIGN ONLY` |
| D-9 | S1 实施前取得单独书面授权 | `PENDING` |
| D-13 | 交易与审计记录零硬删除；只撤销/封存临时凭证 | `DESIGN ONLY` |
| D-4 | pending 超时窗口未在 S1 冻结；不得自行写入业务默认值 | `DESIGN ONLY` |

---

## 2. 文件与冻结边界门禁

| 检查项 | 通过标准 | 当前状态 |
|---|---|---|
| 应用源码 | 仅在获得 S1 授权后修改 `S1_SOURCE_AND_SCHEMA_IMPACT.csv` 中列明文件 | `NOT STARTED` |
| Migration | 仅创建 `00xx_buyer_session` / `00xx_buyer_identity_link` / `00xx_claim_token` 及其 Down/封存脚本 | `NOT STARTED` |
| PRD v2.2 | SHA 不变 | `NOT MODIFIED` |
| 16A Q-A | SHA 不变；Buyer Session 不替代 finalize 门禁 | `NOT MODIFIED` |
| `01_FOUNDER_DECISIONS.md` | SHA 不变；DR-004 仍不裁决 | `NOT MODIFIED` |
| `0001_auth_tenant.sql` | SHA 不变 | `NOT MODIFIED` |
| `0006_orders_delivery.sql` | SHA 不变 | `NOT MODIFIED` |
| `0013_quote_fee.sql` | SHA 不变 | `NOT MODIFIED` |
| `0013_quote_access_write.patch.sql` | SHA 不变 | `NOT MODIFIED` |
| `0014_cart.sql` | SHA 不变 | `NOT MODIFIED` |
| 备份 | 未删除任何备份或历史证据 | `PASS — THIS TASK` |

---

## 3. 数据模型门禁

| 对象 | 通过标准 | 当前状态 |
|---|---|---|
| `buyer_session` | `token_hash` UNIQUE；`buyer_ref` UNIQUE；无 RLS；仅精确键查找；无列表 API | `DESIGN ONLY` |
| `buyer_session.expires_at` | 初始绝对 30 天；任何续期不延长 | `DESIGN ONLY` |
| `buyer_session.revoked_at` | 撤销终态；不可复活 | `DESIGN ONLY` |
| `buyer_session.risk_state` | `active/review/blocked`；非 active 拒绝交易入口 | `DESIGN ONLY` |
| `buyer_identity_link` | `UNIQUE(buyer_ref)`；`INDEX(app_user_id)`；无 `UNIQUE(app_user_id)` | `DESIGN ONLY` |
| `claim_token` | `token_hash` UNIQUE；30min；单次使用；attempt_count <= 5 | `DESIGN ONLY` |
| 审计 | 每次创建、撤销、轮换、认领、风控命中均有审计；无 token 明文 | `DESIGN ONLY` |
| 硬删除 | 无 `DELETE` 业务路径指向交易/审计；无新增 `ON DELETE CASCADE` 到交易历史 | `DESIGN ONLY` |

---

## 4. Buyer Session / Cookie 门禁

| 检查项 | 通过标准 | 当前状态 |
|---|---|---|
| Cookie 名称 | `gcos_buyer_session` | `DESIGN ONLY` |
| Cookie 属性 | `Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=<D-2>` | `DESIGN ONLY` |
| 环境 fail closed | unknown / production / preproduction 下 `secure=true` | `DESIGN ONLY` |
| 凭证生成 | CSPRNG >= 32 bytes；base64url 无填充；仅存 `sha256(token)` | `DESIGN ONLY` |
| 明文隔离 | token 不落库、不进 URL、不进 localStorage/sessionStorage、不进日志/APM/错误上报 | `DESIGN ONLY` |
| 错误响应 | 不含 token、token_hash、Cookie 原文、SQL、连接对象、堆栈 | `DESIGN ONLY` |
| 过期 | `expires_at <= now()` 时拒绝并清 Cookie | `DESIGN ONLY` |
| 撤销 | `revoked_at IS NOT NULL` 时拒绝并清 Cookie | `DESIGN ONLY` |
| 风控 | `risk_state != active` 时拒绝交易入口并写审计 | `DESIGN ONLY` |
| 轮换 | 新 session + 撤销旧 session；token_hash 不复用 | `DESIGN ONLY` |

---

## 5. Guard / 路由隔离门禁

| 检查项 | 通过标准 | 当前状态 |
|---|---|---|
| Guard 解析链 | Cookie 格式 → hashToken → 精确查 → 过期/撤销/风控 → `req.buyer` | `DESIGN ONLY` |
| 身份隔离 | `req.buyer` 不注入 `req.auth`；`req.auth` 不注入 Buyer 路由 | `DESIGN ONLY` |
| Merchant 回退 | Buyer Session 失败不回退 Merchant Session；不匿名放行 | `DESIGN ONLY` |
| tenant 来源 | 客户端 `tenant_id` 被忽略或拒绝；S1 不接受客户端声明 tenant | `DESIGN ONLY` |
| 旧路由 | `/carts`、`/quotes`、Merchant / Platform 路由行为不变 | `DESIGN ONLY` |
| S1 路由范围 | 不新增 `/buyer/carts`、`/buyer/quotes`、`/buyer/checkout` | `DESIGN ONLY` |
| 越权错误 | 统一 404 或 403；防 buyer_ref / order_no 枚举 | `DESIGN ONLY` |

---

## 6. Claim 与账户绑定门禁

| 检查项 | 通过标准 | 当前状态 |
|---|---|---|
| 前置 | 订单存在；email 由用户确认；claim token 有效 | `DESIGN ONLY` |
| 验证 | 邮箱验证成功才允许绑定 | `DESIGN ONLY` |
| 风控 | 单码 5 次；同订单 5/h；单 IP 20/h；敏感值仅 HMAC 摘要入 key | `DESIGN ONLY` |
| 原子性 | 单事务内 SELECT FOR UPDATE、条件更新、link 写入、审计、token 标记已用 | `DESIGN ONLY` |
| 并发 | 两个账户并发认领同一订单只有一个成功；失败方不覆盖归属 | `DESIGN ONLY` |
| 多 Principal | 一个账户可关联多个独立验证的 `buyer_ref`；历史快照不重写 | `DESIGN ONLY` |
| 失败处理 | 不删除订单、交付、审计；进入人工争议流程 | `DESIGN ONLY` |
| 重放 | claim token 已用/过期/撤销均拒绝 | `DESIGN ONLY` |

---

## 7. CSRF、限流与安全门禁

| 检查项 | 通过标准 | 当前状态 |
|---|---|---|
| CSRF | 所有 Buyer 状态变更路由要求独立 CSRF token | `DESIGN ONLY` |
| Origin/Referer | 跨站 POST 拒绝 | `DESIGN ONLY` |
| SameSite | Lax 作为纵深防御，不替代 CSRF token | `DESIGN ONLY` |
| 限流 bucket | 独立 bucket；任一维度超限即 429 | `DESIGN ONLY` |
| 限流 key | HMAC-SHA-256；敏感值不直接入 key | `DESIGN ONLY` |
| 代理解析 | rightmost-minus-trusted-hops；伪造最左 XFF 不绕过 | `DESIGN ONLY` |
| fail closed | 限流/配置/凭证异常时拒绝，不降级放行 | `DESIGN ONLY` |
| 秘密扫描 | token、口令、DSN、Provider secret 0 命中 | `DESIGN ONLY` |

---

## 8. 测试执行门禁（未来实施阶段）

| 类别 | 通过标准 | 当前状态 |
|---|---|---|
| typecheck | PASS | `NOT RUN` |
| 定向单测 | Buyer Session / Guard / Cookie / Claim / CSRF 全部 PASS | `NOT RUN` |
| 全量离线 API 测试 | 无回归；skipped 项有明确原因 | `NOT RUN` |
| 静态安全检查 | 秘密 0；冻结文件 SHA 不变；无硬删除路径 | `NOT RUN` |
| 集成测试代码 | 已编写但真实 PG/Redis 运行需单独授权 | `NOT RUN` |
| 运行态 RLS | 跨 tenant / buyer / store 拒绝 | `NOT RUN / AUTHORIZATION REQUIRED` |
| 真实 Redis 限流 | 独立 bucket 与 fail closed 通过 | `NOT RUN / AUTHORIZATION REQUIRED` |
| 独立复审 | 源码与证据复核 PASS | `NOT RUN` |

---

## 9. 并发、重放与恢复门禁

| 场景 | 通过标准 | 当前状态 |
|---|---|---|
| 会话写入成功响应丢失 | 重试按已有 Cookie 恢复 `req.buyer`；不重复创建 Principal | `DESIGN ONLY` |
| claim Commit 后响应丢失 | 重试返回已绑定状态；不重复绑定 | `DESIGN ONLY` |
| 并发轮换 | 只允许一个成功；失败方重读状态 | `DESIGN ONLY` |
| claim token 重放 | 已用/过期/撤销均拒绝 | `DESIGN ONLY` |
| Cookie 重放 | 撤销/过期后拒绝 | `DESIGN ONLY` |
| 风控人工解除 | 显式审计事件解除 `review`；`revoked` 不复活 | `DESIGN ONLY` |
| 数据库不可用 | fail closed；不创建匿名临时身份绕过 | `DESIGN ONLY` |

---

## 10. 性能与可观测性门禁

| 检查项 | 通过标准 | 当前状态 |
|---|---|---|
| 查询路径 | `buyer_session` 仅按 `token_hash` 精确查；无集合查询 API | `DESIGN ONLY` |
| 索引 | `token_hash` 与 `buyer_ref` 唯一索引；`app_user_id` 索引 | `DESIGN ONLY` |
| `last_seen_at` | 可节流更新；不得延长 `expires_at` | `DESIGN ONLY` |
| 日志 | 只记录 `buyer_ref` 业务关联；不记录 token 或 hash 作为主键 | `DESIGN ONLY` |
| 指标 | 不含 email 明文、token、hash、Cookie 原文 | `DESIGN ONLY` |
| 慢查询 | 参数脱敏 | `DESIGN ONLY` |

---

## 11. 回滚门禁

| 检查项 | 通过标准 | 当前状态 |
|---|---|---|
| 入口禁用 | 可禁用 `BuyerModule` 与新路由 | `DESIGN ONLY` |
| 会话处理 | 撤销/封存所有 S1 新会话 | `DESIGN ONLY` |
| 交易保护 | 不删除订单、Quote、支付、账本、争议、审计 | `DESIGN ONLY` |
| Migration 回滚 | Down/封存仅按单独授权执行 | `DESIGN ONLY` |
| 旧路由 | Merchant / Platform 路由保持原行为 | `DESIGN ONLY` |
| 备份 | 不删除备份或历史证据 | `DESIGN ONLY` |

---

## 12. 外部阻塞（不得由 S1 关闭）

| 阻塞项 | 状态 |
|---|---|
| E13 | `UNKNOWN / NOT CLOSED` |
| `gcos_app` 真实认证 | `NOT RUN / HISTORICAL AUTH_FAIL` |
| Cart PostgreSQL 集成 T1～T12 | `BLOCKED / NOT RUN` |
| 真实 Redis | `NOT RUN` |
| 真实支付 Provider | `NOT CONNECTED` |
| 生产代理拓扑 | `PENDING CONFIRMATION` |
| D-4 pending 超时窗口 | `NOT FROZEN / S4 TO DEFINE` |
| Credgen / T-08 | `OUT OF SCOPE` |
| 商业发布 | `BLOCKED` |

---

## 13. S1 完成判定口径

```text
S1 DESIGN GATE: PASS（本文件生成后）
D-1/D-2/D-5/D-8/D-9/D-13 ARCHIVAL: APPROVED
S1 IMPLEMENTATION AUTHORIZATION: PENDING
S1 SOURCE CHANGES: NONE
S1 MIGRATIONS: NONE
REAL DATABASE / REDIS / PAYMENT: NOT RUN
READY TO START S1: NO — WAITING SEPARATE WRITTEN AUTHORIZATION
```

---

## 14. 停止声明

本文件只定义 S1 验收门禁。未执行任何实现、Migration、数据库、Redis、支付或运行态验收。完成后停止，等待创始人对 S1 源码实施任务的单独授权。
