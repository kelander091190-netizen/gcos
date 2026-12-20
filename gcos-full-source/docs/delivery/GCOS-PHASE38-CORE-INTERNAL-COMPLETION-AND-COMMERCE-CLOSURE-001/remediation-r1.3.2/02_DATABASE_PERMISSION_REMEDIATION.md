# 02 — 数据库权限修复（0075 可信租户上下文）

## 1. 问题回顾

R1.3.1 独立审计发现 P1 安全问题：

- 普通 `gcos_app`（所有商户共享的登录角色）可通过 `set_config('app.tenant_id', ...)` 自行修改租户 GUC。
- 0074 的 `gcos_quota_confirm` / `gcos_quota_release` 使用 `SECURITY DEFINER`，但把 raw `app.tenant_id` 当作租户身份依据。
- 结果：商户 A 可伪造 tenant_id 去确认/释放商户 B 的预留，`SECURITY DEFINER` 并不能自动提供可信身份。

0067 已有的 `gcos_tenant_ctx_seal` 也不足以证明身份：setter 把 raw secret 写入 `app.tenant_ctx_seal`，`gcos_app` 可读取并复用；seal 未绑定 tenant/user，无法防同会话内篡改。

## 2. 修复方案：服务端签发 + 数据库验证的 tenant assertion

不修改冻结的 0072/0073/0074，新增 0075 以 `CREATE OR REPLACE` 替换函数体，建立不可伪造的授权边界：

- **签发**：可信应用服务从 SessionGuard 得到 principal，用服务端密钥（仅存在于服务器配置 `GCOS_TENANT_ASSERTION_SECRET`，64 位 hex = 32 字节）签发短时 HMAC-SHA256 token。
- **验证**：数据库用专用 `gcos_tenant_assert_owner`（NOLOGIN / NOSUPERUSER / NOBYPASSRLS）持有的密钥验证 token。`gcos_app` 可改写 token GUC，但无法伪造 HMAC（密钥不可读、不可导出）。
- **token 格式**：

  ```text
  v1|<tenant_id>|<user_id>|<expiry_ms>|<nonce>.<hex_hmac_sha256>
  ```

  TTL 60 秒，防重放含随机 nonce。

## 3. 0075 新增对象

| 对象 | 类型 | 说明 |
|---|---|---|
| `gcos_tenant_assert_owner` | ROLE | NOLOGIN/NOSUPERUSER/NOBYPASSRLS，持有 verifier 与 secret 表 |
| `public.gcos_tenant_assert_secret` | TABLE | singleton 密钥表，REVOKE 所有 PUBLIC/gcos_app/gcos_platform_app/gcos_test_app |
| `public.gcos_tenant_assert_valid(TEXT, CHAR(26), TEXT)` | FUNCTION | HMAC 验证，owner=assert_owner，REVOKE 普通角色 |
| `public.gcos_r1_3_2_require_tenant_assertion(CHAR(26), TEXT)` | FUNCTION | gate helper，仅 GRANT 给被保护函数需要的角色 |
| `public.gcos_quota_confirm(CHAR(26), CHAR(26))` | FUNCTION | 替换 0074 函数体，gcos_app 调用时强制 assertion |
| `public.gcos_quota_release(CHAR(26), CHAR(26))` | FUNCTION | 同上 |
| `public.gcos_quota_release_by_key(CHAR(26), TEXT)` | FUNCTION | 替换 0072 函数体，同上 |

同时撤销 `gcos_app` 对 `gcos_meter_and_confirm` 的 EXECUTE（全局函数，商户路径不再直接调用），并保留：
- `gcos_app` 无 `quota_reservation` UPDATE；
- `gcos_app` 无 global expire EXECUTE；
- `quota_reservation` RLS FORCE；
- 平台身份仍由 `session_user` 白名单（`gcos_platform_app` / `migadmin` / `gcos_quota_definer_owner`）控制。

## 4. 关键代码

gate helper 校验（0075）：

```sql
IF NOT public.gcos_tenant_assert_valid(
     NULLIF(current_setting('app.tenant_assertion', true), ''),
     p_tenant_id,
     NULLIF(p_user_id, '')
   ) THEN
  RAISE EXCEPTION 'QUOTA_TENANT_ASSERTION_INVALID'
    USING ERRCODE = '42501',
          DETAIL = 'missing, expired, mismatched or forged tenant assertion';
END IF;
```

confirm 中的角色分支：

```sql
IF session_user = 'gcos_app'::name THEN
  PERFORM public.gcos_r1_3_2_require_tenant_assertion(
    p_tenant_id, NULLIF(current_setting('app.user_id', true), ''));
ELSIF session_user NOT IN ('gcos_platform_app', 'migadmin', 'gcos_quota_definer_owner') THEN
  RAISE EXCEPTION 'QUOTA_TENANT_UNAUTHORIZED_ROLE' USING ERRCODE = '42501';
END IF;
```

应用层签发（`apps/api/src/db/tenant-assertion.ts`）：

```ts
const payload = `v1|${principal.tenantId}|${user}|${expiryMs}|${nonceHex}`;
const sig = createHmac('sha256', key).update(payload, 'utf8').digest('hex');
return `${payload}.${sig}`;
```

`withTenant()` 与 `withVerifiedTenant()` 在设置租户 GUC 后签发 assertion；secret 缺失时 fail closed（前者不签发，0075 函数拒绝；后者抛 `TENANT_ASSERTION_SECRET_REQUIRED`）。

## 5. 最小权限验证（演练库最终态）

摘自带日志 `evidence/pg16_r1_3_2_migration_drill.log` 的 `AFTER_0075_REUP_FINAL`：

```text
assert_owner_attrs: { login:false, super:false, bypassrls:false }
app_read_secret=false
app_exec_verifier=false
public_exec_verifier=false
app_exec_global_expire=false
app_exec_meter=false
app_update_quota=false
confirm_prosecdef=true
confirm_owner=gcos_quota_definer_owner
quota_rls_forced=true
```

未发生任何权限扩大：没有给 `gcos_app` 表级 UPDATE，没有恢复全局过期函数权限，没有扩大平台角色权限。

## 6. 冻结文件完整性

`0072`、`0073`、`0074` 三个历史迁移文件均未修改。0075 通过 `CREATE OR REPLACE FUNCTION` 替换函数体，并在 Down 中完整还原 0074/0072 的原函数体与权限，可安全回滚演练（回滚后的状态明确标记为不可用于业务运行）。
