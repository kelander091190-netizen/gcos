# DOWN 顺序验证证据

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-INDEPENDENT-AUDIT-001`  
**结论：** `FAIL — step_order 不保证 DOWN 逆序；执行器按硬编码列表而非 step_order 排序`

---

## 1. 声明的排序规则

`infrastructure/db/postgres_migration_ledger_control.sql:24-27`：

```text
Execution order is defined solely by step_order: UP ascending, DOWN
descending. step_order is unique per direction.
UP order is 0001..0012, 0013_quote_fee(13), 0013_patch(14),
0014a(15), 0014(16), 0015(17); DOWN is the exact reverse.
```

同一文件 `:54` 还有：

```sql
UNIQUE (direction, step_order)
```

当前静态检查确认 48 行注册中 `(direction, step_order)` 无重复；历史冲突见 `MIGRATION_0021_UP.log:12-13`，当前 harness 已将 0020 DOWN 从 983 调整为 982。

---

## 2. 实际 DOWN step_order 分配

| Migration ID | DOWN step_order | 来源 |
|---|---:|---|
| `0001_auth_tenant` | 999 | control seed |
| `0002_store` | 998 | control seed |
| `0003_file_object` | 997 | control seed |
| `0004_product` | 996 | control seed |
| `0005_file_scan_security` | 995 | control seed |
| `0006_orders_delivery` | 994 | control seed |
| `0007_platform_admin` | 993 | control seed |
| `0008_platform_owner_uniqueness` | 992 | control seed |
| `0009_platform_owner_lifecycle` | 991 | control seed |
| `0010_platform_owner_audit_identity` | 990 | control seed |
| `0011_website_builder` | 989 | control seed |
| `0012_website_public_index_acl` | 988 | control seed |
| `0013_quote_fee` | 987 | control seed |
| `0013_quote_access_write.patch` | 986 | control seed |
| `0014a_cart_guard_fix` | 985 | control seed |
| `0014_cart` | 984 | control seed |
| `0015_security_definer_owner_hardening` | 983 | control seed |
| `0020_guest_order_trust_anchor` | 982 | runtime harness |
| `0019_checkout_attempt` | 981 | runtime harness |
| `0018_quote_line` | 980 | runtime harness |
| `0017_buyer_identity` | 979 | runtime harness |
| `0016_buyer_session` | 978 | runtime harness |
| `0021_order_fulfillment_bridge` | 977 | runtime harness |
| `0022_bridge_quote_optional` | 976 | runtime harness |

---

## 3. 期望逆序 vs 实际降序

按声明的“DOWN 降序”排序，实际序列与 UP 完全逆序对照如下：

| 降序位次 | 期望 DOWN（UP 逆序） | 实际按 step_order DESC | 实际 step_order | 是否一致 |
|---:|---|---|---:|---|
| 1 | `0022_bridge_quote_optional` | `0001_auth_tenant` | 999 | NO |
| 2 | `0021_order_fulfillment_bridge` | `0002_store` | 998 | NO |
| 3 | `0020_guest_order_trust_anchor` | `0003_file_object` | 997 | NO |
| 4 | `0019_checkout_attempt` | `0004_product` | 996 | NO |
| 5 | `0018_quote_line` | `0005_file_scan_security` | 995 | NO |
| 6 | `0017_buyer_identity` | `0006_orders_delivery` | 994 | NO |
| 7 | `0016_buyer_session` | `0007_platform_admin` | 993 | NO |
| 8 | `0015_security_definer_owner_hardening` | `0008_platform_owner_uniqueness` | 992 | NO |
| 9 | `0014_cart` | `0009_platform_owner_lifecycle` | 991 | NO |
| 10 | `0014a_cart_guard_fix` | `0010_platform_owner_audit_identity` | 990 | NO |
| 11 | `0013_quote_access_write.patch` | `0011_website_builder` | 989 | NO |
| 12 | `0013_quote_fee` | `0012_website_public_index_acl` | 988 | NO |
| 13 | `0012_website_public_index_acl` | `0013_quote_fee` | 987 | NO |
| 14 | `0011_website_builder` | `0013_quote_access_write.patch` | 986 | NO |
| 15 | `0010_platform_owner_audit_identity` | `0014a_cart_guard_fix` | 985 | NO |
| 16 | `0009_platform_owner_lifecycle` | `0014_cart` | 984 | NO |
| 17 | `0008_platform_owner_uniqueness` | `0015_security_definer_owner_hardening` | 983 | NO |
| 18 | `0007_platform_admin` | `0020_guest_order_trust_anchor` | 982 | NO |
| 19 | `0006_orders_delivery` | `0019_checkout_attempt` | 981 | NO |
| 20 | `0005_file_scan_security` | `0018_quote_line` | 980 | NO |
| 21 | `0004_product` | `0017_buyer_identity` | 979 | NO |
| 22 | `0003_file_object` | `0016_buyer_session` | 978 | NO |
| 23 | `0002_store` | `0021_order_fulfillment_bridge` | 977 | NO |
| 24 | `0001_auth_tenant` | `0022_bridge_quote_optional` | 976 | NO |

24 个降序位次全部不匹配。特别是：

- `0001_auth_tenant:DOWN=999`，在降序中排第一；正确应排最后。
- `0015_security_definer_owner_hardening:DOWN=983`，在冻结段中排最后；正确应在 0016–0022 之前、0014 之后。

---

## 4. 执行器实际使用的顺序

`RT_MIGRATION_HARNESS.py:299-300`：

```python
for mid, rel, _order in NEW_DOWN:
    apply_one(args.db, mid, rel, "DOWN", log_path)
```

`NEW_DOWN` 字面顺序（`:59-67`）：

```text
0022, 0021, 0020, 0019, 0018, 0017, 0016
```

对 0016–0022 子集，这个字面顺序是正确的。但：

- 第三个元组值 `_order` 被忽略；
- 没有 `ORDER BY step_order DESC`；
- `RT_MIGRATION_HARNESS.py` 的 `--action down-new` 只遍历该硬编码列表；
- 0001–0015 没有通用 DOWN 执行器路径。

因此，不能把“某个硬编码列表顺序正确”表述为“账本 step_order 保证 DOWN 严格逆序”。

---

## 5. Down PASS 的真实来源

`RT_DOWN_STRUCTURAL.py:5-8` 原文：

```text
This deliberately does not use the migration ledger: the current control
function rejects a DOWN attempt whenever the same migration_id has an UP row.
The Down files are executed directly against a freshly built empty clone and
the resulting absence of objects is asserted.
```

既有证据 `STRUCTURE_AND_SECURITY_RERUN.log:22-44` 显示：

```text
disposable DB rebuild + RT_DOWN_STRUCTURAL.py
PASS SQL_DOWN_0022_bridge_quote_optional
...
PASS SQL_DOWN_0016_buyer_session
SUMMARY failures=0 definer_before=30 definer_after=27
```

这证明 `.down.sql` 文件在直接执行时具备结构删除能力；它不证明：

- ledger 允许 DOWN；
- DOWN 被登记为 APPLIED；
- UP → DOWN → UP 可以完成；
- step_order 被真实执行器使用。

---

## 6. 历史 step_order 冲突

`MIGRATION_0021_UP.log:12-13`：

```text
psycopg2.errors.UniqueViolation: duplicate key value violates unique constraint
"gcos_migration_sha_registry_direction_step_order_key"
DETAIL:  Key (direction, step_order)=(DOWN, 983) already exists.
```

该冲突说明曾有一次 002x DOWN 注册与冻结 0015 DOWN=983 冲突。当前 `RT_MIGRATION_HARNESS.py` 已改为 982，但冻结控制文件仍只覆盖到 0015，0021/0022 没有被纳入单一权威注册源。该问题当前静态不再 COLLISION，但注册源分裂仍在。

---

## 7. 可复现验证

```bash
python docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_INDEPENDENT_AUDIT_001/AUDIT_VERIFY.py
```

关键输出：

```text
EXPECTED_DOWN_BY_STEP=[0022,0021,0020,0019,0018,0017,0016,0015,...]
ACTUAL_DOWN_BY_STEP=[0001,0002,...,0015,0020,0019,0018,0017,0016,0021,0022]
DOWN_ORDER_OK=False
HARNESS_DOWN_LITERAL=[0022,0021,0020,0019,0018,0017,0016]
FAIL DOWN_ORDER_DESCENDING_REVERSE [P0]
PASS HARNESS_DOWN_LITERAL_ORDER [N/A]
```

本验证不连接数据库，不执行任何 UP/DOWN。
