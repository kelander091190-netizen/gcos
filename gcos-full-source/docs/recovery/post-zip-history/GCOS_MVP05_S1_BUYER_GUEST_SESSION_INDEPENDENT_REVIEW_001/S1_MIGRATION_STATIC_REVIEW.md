# S1 Migration Static Review

**任务编号：** `GCOS-MVP05-S1-BUYER-GUEST-SESSION-INDEPENDENT-REVIEW-001`  
**性质：** 只读静态审查；未执行 SQL 或 Migration；未连接数据库。

## 1. 审查对象

```text
infrastructure/db/0016_buyer_session.sql
infrastructure/db/0016_buyer_session.down.sql
infrastructure/db/0017_buyer_identity.sql
infrastructure/db/0017_buyer_identity.down.sql
```

冻结参照：

```text
infrastructure/db/0006_orders_delivery.sql
infrastructure/db/0013_quote_fee.sql
infrastructure/db/0013_quote_access_write.patch.sql
infrastructure/db/0014_cart.sql
infrastructure/db/postgres_migration_ledger_control.sql
docs/MIGRATION_EXECUTION_LEDGER.md
```

独立交叉核验结论：冻结 Migration 与账本控制文件 SHA 未发现变化；S1 实施前基线中的 17 项在审计期间 31/31 总基线内保持未变。未发现 0006 / 0013 / 0014 checksum 被改写。

---

## 2. `0016_buyer_session.sql`

### 结构

```text
buyer_session:
  id CHAR(26) PK
  token_hash CHAR(64) NOT NULL UNIQUE
  csrf_hash CHAR(64) NOT NULL
  buyer_ref TEXT NOT NULL
  app_user_id CHAR(26) NULL REFERENCES app_user(id)
  email / email_verified_at / risk_state / expires_at / last_seen_at
  revoked_at / created_at / updated_at

约束:
  token_hash、csrf_hash 为 64 位小写 hex
  buyer_ref 格式 guest_<26 Crockford ULID>
  risk_state IN ('active','review','blocked')

索引:
  buyer_session_buyer_ref_idx
  buyer_session_app_user_idx
```

评价：字段与索引覆盖当前查询模式；`token_hash UNIQUE` 支持精确摘要查找；`buyer_ref` 无唯一约束允许同一 Guest Principal 多活动会话，符合会话模型。

### 权限

```sql
REVOKE ALL ON public.buyer_session FROM PUBLIC;
GRANT SELECT, INSERT ON public.buyer_session TO gcos_app;
GRANT UPDATE (
  last_seen_at, revoked_at, app_user_id, email, email_verified_at, risk_state, updated_at
) ON public.buyer_session TO gcos_app;
```

评价：`expires_at`、`token_hash`、`csrf_hash`、`buyer_ref`、`created_at` 不在 UPDATE grant 中，数据库层面阻止应用角色直接延长绝对过期或改写凭证摘要，设计合理。

### 缺口

- `expires_at TIMESTAMPTZ NOT NULL` 无 `CHECK (expires_at > created_at)`，可写入已过期会话；P3。
- 没有 DB CHECK 把绝对有效期限制为 30 天；该值仅由应用常量与 UPDATE grant 间接保护，且 INSERT 仍可写任意未来时间；P2（合并为 IR-S1-009）。

---

## 3. `0016_buyer_session.down.sql`

```sql
DROP TABLE IF EXISTS public.buyer_claim_rate;
DROP TABLE IF EXISTS public.buyer_session;
```

评价：Down 不删除 `buyer_audit_log`，符合 D-13 审计保留要求；不触及任何交易表；设计合理。保留的审计行会引用已 DROP 的 `buyer_session.id`，因无 FK 不会报错；重复 Up 后新旧会话审计混存，运营侧需接受此语义。

---

## 4. `0017_buyer_identity.sql`

### `buyer_identity_link`

```sql
buyer_ref TEXT NOT NULL UNIQUE
app_user_id CHAR(26) NOT NULL REFERENCES app_user(id)
verification_method IN ('EMAIL_CODE','CLAIM_TOKEN')
CREATE INDEX buyer_identity_link_user_idx ON (app_user_id)
REVOKE ALL ... FROM PUBLIC;
GRANT SELECT, INSERT ON public.buyer_identity_link TO gcos_app;
```

评价：

- `buyer_ref UNIQUE` 保证一个 Guest Principal 最多绑定一个账户。
- `app_user_id` 只有普通索引，允许一个账户绑定多个独立验证的 Guest Principal，符合 D-8。
- 无 UPDATE / DELETE grant，绑定不可变且不能硬删除，符合 D-13。

缺口：

- 没有 FK 从 `buyer_ref` 指向 `buyer_session.buyer_ref`，DB 不能独立证明该 principal 曾存在有效会话；运行时由 Guard 保障，静态设计依赖应用层。
- 无 tenant_id 或 claim order tenant 记录；是否应记录跨租户认领归属需创始人/架构确认（IR-S1-006 延伸）。

### `claim_token`

```sql
token_hash CHAR(64) NOT NULL UNIQUE
code_hash CHAR(64) NOT NULL
attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 5)
expires_at / code_expires_at
used_at / revoked_at
CONSTRAINT claim_token_ttl_chk
  CHECK (code_expires_at > created_at AND code_expires_at <= expires_at AND expires_at > created_at)
GRANT SELECT, INSERT, UPDATE (attempt_count, used_at, revoked_at, updated_at)
```

评价：

- 摘要列只存 HMAC 结果； attempt_count 上限 5 由 DB 约束兜底。
- `expires_at`、`code_expires_at`、`token_hash` 不在 UPDATE grant，`gcos_app` 不能延长已创建 claim 的有效期或改写摘要。

缺口：

1. `token_hash UNIQUE` 与确定性 HMAC `claim:<buyerRef>:<orderNo>` 组合，导致同 buyerRef+orderNo 重复请求必然冲突；IR-S1-005。
2. `claim_token_ttl_chk` 只校验相对顺序，不校验 10min / 30min 绝对上限；IR-S1-009。
3. `token_hash` 唯一约束只能保证同一 pair 一行，不能替代认领时的订单归属检查；IR-S1-001。

---

## 5. `0017_buyer_identity.down.sql`

```sql
DROP TABLE IF EXISTS public.claim_token;
DROP TABLE IF EXISTS public.buyer_identity_link;
```

评价：只删除 S1 自有临时身份对象；不触及 app_user、order、cart、quote、audit 表；可接受。需要注意 Down 后再 Up 会丢失原绑定历史，因 D-13 禁止交易硬删除，生产回滚策略应明确“不回滚 0017”或先离线备份。

---

## 6. 事务边界

四个 SQL 文件均显式：

```sql
BEGIN;
...
COMMIT;
```

评价：单文件内结构创建与 GRANT 在同一事务中，避免部分创建。未发现 `SECURITY DEFINER`、`ALTER ROLE`、`SUPERUSER`、`BYPASSRLS`、`ON DELETE CASCADE` 或 `GRANT DELETE`。

---

## 7. Append-only 审计表

```sql
GRANT SELECT, INSERT ON public.buyer_audit_log TO gcos_app;
```

评价：`gcos_app` 无 UPDATE / DELETE，应用层也没有 DELETE 路径；append-only 成立。缺少 `(actor_buyer_ref, created_at)` 索引，仅影响审计查询性能（IR-S1-015，P3）。

---

## 8. Migration 执行路径

`postgres_migration_ledger_control.sql:26-27` 的合法顺序止于 `0015`；registry seed（`:523-557`）无 `0016` / `0017`。`docs/MIGRATION_EXECUTION_LEDGER.md` 全文无 `0016` / `0017`。因此当前两个文件处于“已创建、未在账本注册、无合法执行路径”状态。与 S1 授权“只创建不执行”一致，但必须在未来执行前通过单独授权扩展 registry。IR-S1-012，P2，非阻断。

---

## 9. 静态设计结论

```text
冻结文件/checksum: 未发现变化
事务边界: 合理
Up/Down 范围: 仅限 S1 自有对象
精确键信任域: 合理
append-only 审计: 成立
D-8 buyer_ref -> app_user_id 映射: 成立
D-2 DB 绝对 TTL 强制: 不足（IR-S1-009）
重复 claim 幂等: 不足（IR-S1-005）
合法执行路径: 未登记（IR-S1-012）

FINAL VERDICT: PASS WITH NON-BLOCKING FINDINGS
```

以上结论不表示数据库运行态已验收；Migration 未执行、结构/GRANT/约束运行态均为 `NOT RUN`。
