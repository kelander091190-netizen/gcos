# GCOS 本轮安全与权限最终报告

冻结边界（哈希复核一致，未修改）：

```text
apps/api/src/auth/session.guard.ts                    ae4ce7cd…7034d7de
apps/api/src/platform/platform.guard.ts               1f2cf6c2…bcaa2b81
packages/contracts/src/payment-state-machine.ts       b2eb4b06…b09b5d9
infrastructure/db/0043_phase20_...sql                 fec919d2…99f61fac（仍未执行）
```

---

## 一、新增接口的权限模型

### 1.1 商户面（9 条）

| 层 | 机制 | 说明 |
| --- | --- | --- |
| 认证 | `SessionGuard` | 只认 `gcos_session`；租户由 `app_session` + `membership` 派生，**从不读 header/body 的 tenantId** |
| 授权 | `MerchantRoleGuard` + `@RequireMerchantPermission(...)` | 在租户 RLS 上下文内重查 `membership.role`，并要求 `tenant.status='active'`；写操作叠加 `@MerchantOwnerOnly()` |
| CSRF | `CsrfGuard` | 双提交（可读 Cookie + sha256 摘要 HttpOnly）+ 同源校验；**缺 Origin/Referer 即 403** |
| 审计 | `MerchantRoleGuard.writeAudit` | 每次授权判定写 `merchant_permission_audit` |

权限分配（最小化）：

```text
GET  订阅/权益/事件/配额/账单   → MerchantPermission.READ
POST 创建试用 / 状态迁移         → SETTINGS_MANAGE + OWNER ONLY
POST 用量上报                    → CREATE（STAFF 即可）
POST 套餐预览                    → READ + CSRF
```

### 1.2 平台面（4 条）

| 层 | 机制 |
| --- | --- |
| 认证 | 冻结的 `PlatformGuard`：只认 `gcos_platform_session`，经 `gcos_platform_resolve_session()` 返回角色与权限 |
| 基础授权 | `@RequirePlatform('platform:audit:read')`（该权限在 `platform_role` 权限集中真实存在） |
| 写入门禁 | 显式角色检查 `INCIDENT_WRITE_ROLES = [PLATFORM_OWNER, PLATFORM_ADMIN]`，不发明新权限字符串 |

未使用不存在的权限名（如 `platform:billing:*`），也没有把商户角色映射进平台权限集。

---

## 二、租户隔离

| 层 | 机制 | 运行态证据 |
| --- | --- | --- |
| 会话 | `app_session.tenant_id`（服务端） | 注入会话后 `GET /merchant/subscription` 返回该租户数据 |
| 事务上下文 | `withTenant()` → `SET LOCAL app.tenant_id`（事务作用域，自动回退） | 每次读写均在事务内绑定 |
| 数据库 | `ENABLE + FORCE ROW LEVEL SECURITY` + 同一谓词策略 | **跨租户 INSERT → SQLSTATE 42501，行未落库**；跨租户 SELECT → `null` |
| 授权 | 事件表/用量表无 UPDATE/DELETE | `information_schema` 复核 12 条授权，无越权 |

---

## 三、负向安全验证（真实执行）

```text
GET /merchant/subscription          (无 Cookie)  → 401 AUTH_UNAUTHENTICATED
GET /platform/ops/incidents         (无 Cookie)  → 401
POST /merchant/subscription         (无 Origin)  → 403（CsrfGuard fail-closed）
POST /merchant/subscription         (无 CSRF)    → 403
POST 跨租户 INSERT（tenant B 上下文写 tenant A）→ SQLSTATE 42501
POST 事故跳级 DETECTED→RESOLVED                  → 409
POST 非 OWNER 商户迁移                           → 403（MerchantRoleGuard）
```

对照实验：同一个 403 也在**既有** `POST /merchant/settlement/applications` 上复现，
证明该 403 来自 CSRF/同源门禁而非本轮新代码，排除了"新接口权限写错"的可能。

---

## 四、数据与合规边界

- 无真实资金、无真实 Provider 调用、无真实身份资料、无真实邮件/短信。
- 订阅与用量全部 `INTERNAL_SIMULATION` / `NOT_PRICED` / `monetaryEffect: 'NONE'`；
  响应体显式携带这些标记，前端也直接展示，避免被误读为计费能力。
- 未新增任何密钥、Token、口令；运行态会话为隔离库注入、用后删除。
- 未关闭任何 RLS、未放宽任何既有策略、未删除任何历史备份。

---

## 五、仍然存在的安全缺口

1. `ops_incident` 无 RLS（平台级对象），隔离依赖 Guard + ACL；若未来暴露给商户侧需重新设计。
2. 权益判定未接入网关级功能拦截——"有订阅但无权益"目前不会阻止其他业务接口调用。
3. 平台代商户改订阅无路由，也未定义权限，属于未实现而非"已限制"。
4. 配额通知未投递（NOOP outbox），超额提醒只存在于页面读取。
5. 生产 MFA enforce 未启用（`MFA_ENFORCEMENT_MODE` 未设为 enforce）；本报告不构成 MFA 已强制。
6. 0044 未登记 V2 迁移账本，属治理缺口（见 PG 报告）。
