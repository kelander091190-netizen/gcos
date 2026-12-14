# Refund RLS and Permission Design — GCOS-MVP05-REFUND-LIFECYCLE-R2-PG16-PERSISTENCE-AND-RUNTIME-001

生成时间：2026-12-03  
性质：**实施设计，未执行**。本文件不创建角色、不改 ACL、不连库。

---

## 0. 目标与原则

退款数据必须覆盖三类操作边界：

| 边界 | 允许 | 禁止 |
|---|---|---|
| 买家 | 通过 PAY-008 申请自己的退款；查询自己的退款结果；取消自身 REQUESTED/APPROVED | 审批、提交退款、查看他人退款、直接访问表 |
| 商户 | 只读本 tenant 退款列表/结果 | 审批、拒绝、提交、恢复 UNKNOWN；任何跨 tenant 访问 |
| 平台 | 审批/拒绝/提交/UNKNOWN 恢复；跨 tenant 只读与处置 | BYPASSRLS、把 reader 授予 `gcos_app`/`gcos_test_app`、真实资金操作 |
| Worker | 领取并收敛 revoke task | 修改退款业务状态或金额 |

原则：NOBYPASSRLS、FORCE RLS、最小列级/函数级权限、固定 `search_path`、双门槛平台上下文、所有调用可审计。

---

## 1. 角色设计

### 1.1 新增角色（仅实施授权后创建）

| 角色 | 属性 | 用途 |
|---|---|---|
| `gcos_refund_owner` | NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT | 拥有 0025 新对象；所有 DEFINER 函数 owner |
| `gcos_refund_platform_reader` | NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT | 平台可见性成员标记；不直接登录 |
| `gcos_refund_platform_app` | NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT | 平台服务 session；唯一允许成为 reader 成员的角色 |

### 1.2 既有角色

| 角色 | 处理方式 |
|---|---|
| `gcos_app` | 仅 GRANT 必要函数 EXECUTE；REVOKE 新表全部直接权限；禁止成为平台 reader 成员 |
| `gcos_test_app` | 同 `gcos_app`；测试夹具只经受控函数写入 |
| `gcos_financial_platform_app` | 不复用为退款平台角色；避免把财务平台权限扩散到退款域 |
| `gcos_s1_owner` 等 owner | 不修改、不新增成员关系、不作为退款对象 owner |

### 1.3 前置断言

迁移 Up 必须检查：

```text
gcos_app exists
gcos_test_app exists
public.gcos_tenant_id() exists
gcos_app  NOT MEMBER OF gcos_refund_platform_reader
gcos_test_app NOT MEMBER OF gcos_refund_platform_reader
```

若 `gcos_app` 或 `gcos_test_app` 已是平台 reader 成员，立即：

```text
RAISE EXCEPTION 'REFUND_RLS_PRECONDITION_FAILED: platform reader granted to app role'
```

---

## 2. 平台上下文

仿 0024 的双门槛模式，但使用独立 GUC 与角色：

```sql
CREATE OR REPLACE FUNCTION public.gcos_refund_platform_visible()
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_session TEXT := session_user;
BEGIN
  IF current_setting('app.refund_platform', true) IS DISTINCT FROM '1' THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
      FROM pg_catalog.pg_auth_members m
      JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
      JOIN pg_catalog.pg_roles s ON s.oid = m.member
     WHERE r.rolname = 'gcos_refund_platform_reader'
       AND s.rolname = v_session
  );
END
$fn$;
```

要点：

- 使用 `session_user`，不是 `current_user`，避免 DEFINER 提权伪造平台身份。
- `app.refund_platform` 不是单独授权；必须叠加 session_user 成员关系。
- `gcos_app` 设置该 GUC 也不能通过成员检查。
- 平台 API 仍须通过既有 `RequirePlatform` 身份/权限位；数据库检查是第二层防线。

---

## 3. RLS 策略

6 张新表全部：

```sql
ALTER TABLE public.<table> ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.<table> FORCE  ROW LEVEL SECURITY;
```

策略统一形态：

```sql
CREATE POLICY <table>_isolation ON public.<table>
  USING (
    tenant_id = public.gcos_tenant_id()
    OR public.gcos_refund_platform_visible()
  )
  WITH CHECK (
    tenant_id = public.gcos_tenant_id()
    OR public.gcos_refund_platform_visible()
  );
```

适用范围：

| 表 | tenant_id 列 | 平台可见 |
|---|---|---|
| `refund_request` | 有 | 是 |
| `refund_status_transition` | 有 | 是 |
| `entitlement_revoke_task` | 有 | 是 |
| `refund_audit_log` | 有 | 是 |
| `refund_evidence_identity` | 有 | 是（仅审计/冲突排查） |
| `refund_allowed_transition` | 无 | 不适用；ENABLE RLS 但使用固定只读策略，避免无 tenant 写 |

`refund_allowed_transition` 是全局元数据，不含租户数据；可 `ENABLE RLS` 并使用 `USING (true)` 的只读策略，表权限仅 owner，任何 app 角色不得直接写。

### 3.1 与 0024 的差异

0024 通过 `owner_scope='PLATFORM' AND tenant_id IS NULL` 表达平台行。退款业务行始终属于某个 tenant，因此平台访问是“跨租户可见”，不是“平台所有权行”。不得在退款表中伪造 `tenant_id IS NULL` 来绕开 RLS。

---

## 4. 表权限

所有 6 张表：

```sql
ALTER TABLE public.<table> OWNER TO gcos_refund_owner;
REVOKE ALL ON TABLE public.<table> FROM PUBLIC, gcos_app, gcos_test_app, gcos_refund_platform_app;
```

结论：

- `gcos_app` / `gcos_test_app` **没有直接 SELECT/INSERT/UPDATE/DELETE**。
- 平台 app 也**没有直接表权限**。
- 所有访问通过 DEFINER 函数；函数内部仍受 RLS 策略约束。

为什么 FORCE RLS + DEFINER 仍可工作：策略调用 `public.gcos_tenant_id()` 或 `public.gcos_refund_platform_visible()`，读取的是调用会话的 GUC 与 `session_user`，而不是 DEFINER 身份。owner 不获得隐式跨租户能力。

---

## 5. 函数权限矩阵

| 函数 | gcos_app | gcos_test_app | platform_app | worker |
|---|---:|---:|---:|---:|
| `gcos_refund_load_order_context` | ✓ | ✓ | ✓（只读场景） | — |
| `gcos_refund_insert_request` | ✓ | ✓ | — | — |
| `gcos_refund_transition` | ✓（仅限服务路径） | ✓（测试） | ✓ | — |
| `gcos_refund_update_metadata` | ✓ | ✓ | ✓ | — |
| `gcos_refund_record_evidence` | ✓ | ✓ | ✓ | — |
| `gcos_refund_append_audit` | ✓ | ✓ | ✓ | — |
| `gcos_refund_occupancy` | ✓ | ✓ | ✓ | — |
| `gcos_refund_get` / `list_by_tenant` / `list_by_buyer` | ✓ | ✓ | ✓（需平台上下文） | — |
| `gcos_refund_platform_get` / `platform_list` | — | — | ✓ | — |
| `gcos_refund_claim_revoke_task` / `finish_revoke_task` | — | — | — | ✓ |
| `gcos_refund_assert_tenant` | ✓ | ✓ | ✓ | — |
| `gcos_refund_platform_visible` | ✓ | ✓ | ✓ | — |
| `gcos_refund_immutable_guard` | — | — | — | — |

所有函数：

```text
REVOKE ALL FROM PUBLIC
REVOKE ALL FROM 不应访问的角色
GRANT EXECUTE ONLY TO 上表勾选角色
ALTER FUNCTION ... OWNER TO gcos_refund_owner
```

`gcos_refund_immutable_guard()` 只作为触发器函数，任何应用角色都不得 EXECUTE。

---

## 6. 受控函数安全要求

1. `SECURITY DEFINER`。
2. `SET search_path = pg_catalog, public, pg_temp`。
3. 所有对象限定为 `public.*`。
4. 入参做长度/格式/枚举校验：
   - tenant/refund/order ULID 必须 `CHAR(26)`；
   - digest 必须 `^[a-f0-9]{64}$`；
   - status 必须查 `refund_allowed_transition`，不接受自由文本。
5. 租户函数先调用 `gcos_refund_assert_tenant(p_tenant_id)`。
6. 平台函数先检查 `gcos_refund_platform_visible()`。
7. 状态转换函数固定锁序：
   ```text
   refund_request FOR UPDATE
   -> refund_status_transition
   -> refund_audit_log
   ```
8. 不提供动态 SQL 拼接用户输入；表名/列名硬编码。
9. 错误抛出使用明确错误码，不返回堆栈或凭证。
10. 审计写入与业务写入同事务；任何失败整体回滚。

---

## 7. 买家 / 商户 / 平台端到端边界

### 7.1 买家

- API 入口：`POST /orders/{orderId}/refund-requests`（PAY-008）。
- 身份来源：order access token / buyer session，服务端派生 `buyerRef` 与 `tenantId`。
- 数据库：以 `gcos_app` 连接，`SET LOCAL app.tenant_id`。
- 只能调用 `insert_request` / `get` / `list_by_buyer` / `cancel`（经状态机）。
- 不能调用平台函数。

### 7.2 商户

- 只读端点：商户退款列表/结果。
- `gcos_app` + tenant context。
- 无 decision / submit / resolve 端点。
- 即使直接调用 `gcos_refund_transition`，因 actor 权限与业务端点缺失不构成正式审批路径；R2 测试须验证未审批链路不可达。

### 7.3 平台

- 平台 API 必须通过 `RequirePlatform`。
- DB session 使用 `gcos_refund_platform_app`，并设置 `app.refund_platform='1'`。
- 平台 get/list 可跨 tenant；所有访问写 `refund_audit_log`，含 actor tokenHash 派生 ID 与 reason。
- UNKNOWN 恢复必须携带 evidence SHA-256；`manual_only` 状态转换只允许 `PLATFORM` actor。

### 7.4 Worker

- 仅 revoke task 领取/收敛。
- 不拥有退款业务表权限。
- 不调用 `gcos_refund_transition`。
- 任务失败进入 DEAD_LETTER 并告警；不改变退款业务状态。

---

## 8. 审计与不可变

- `refund_status_transition`、`refund_audit_log` 使用 BEFORE UPDATE/DELETE 触发器：
  ```text
  REFUND_AUDIT_IMMUTABLE
  ```
- `refund_evidence_identity.first_evidence_sha256` 只允许插入，不允许更新。
- 平台动作必须有独立 audit action，不得复用买家 action。
- Down 非空 fail-closed，禁止删除审计历史。

---

## 9. 验收断言清单

| ID | 断言 | 期望 |
|---|---|---|
| RLS-01 | 4 张主表 + 2 张支撑表 `relrowsecurity AND relforcerowsecurity` | true |
| RLS-02 | tenant A 读 tenant B refund_request | 0 行 |
| RLS-03 | tenant A 读 tenant B transition/audit/evidence | 0 行 |
| RLS-04 | `gcos_app` SELECT 直接表 | permission denied |
| RLS-05 | `gcos_app` 设置 `app.refund_platform=1` 后调用 platform_get | permission denied / context required |
| RLS-06 | platform_app 无 GUC 调用 platform_get | context required |
| RLS-07 | platform_app + GUC + 成员关系调用 platform_get | 返回结果 |
| RLS-08 | `gcos_app` 成为 platform reader 成员的前置断言 | migration 拒绝 |
| RLS-09 | PUBLIC EXECUTE 任意新函数 | permission denied |
| RLS-10 | UPDATE/DELETE transition/audit | REFUND_AUDIT_IMMUTABLE |
| RLS-11 | worker 调用 transition | permission denied |
| RLS-12 | 平台 UNKNOWN 恢复缺 evidence | REFUND_EVIDENCE_INVALID |
| RLS-13 | 跨 tenant metadata update | 0 行/REFUND_NOT_FOUND |
| RLS-14 | DEFINER 函数伪造 search_path | 固定 search_path，对象限定，不受影响 |

---

## 10. 设计结论

```text
REFUND RLS & PERMISSION DESIGN: COMPLETE
TABLES WITH FORCE RLS: 6
PLATFORM BYPASSRLS: NONE
APP DIRECT TABLE DML: NONE
DEFINER FUNCTIONS: FIXED search_path / REVOKE PUBLIC / LEAST PRIVILEGE
ROLE / RLS / ACL CHANGES EXECUTED IN DESIGN PHASE: NONE
```

本设计中的角色创建、成员授予、RLS 策略与 ACL 修改均需 R2 书面实施授权后，在隔离 PG16 测试库执行。
