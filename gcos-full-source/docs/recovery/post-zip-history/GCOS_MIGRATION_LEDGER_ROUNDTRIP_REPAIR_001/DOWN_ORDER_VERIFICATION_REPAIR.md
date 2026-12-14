# DOWN 完全逆序验证报告（V2）

**权威来源：** `postgres_migration_ledger_control_v2.sql`  
**证据：** `EXECUTOR_VERIFY.json`、`EXECUTOR_PLAN_DOWN.json`、`PHASE_A_VERIFY.log`  

---

## 1. 判定

```text
DOWN_ORDER_OK=true
DOWN_IS_EXACT_REVERSE_OF_UP=true
EXECUTOR_SOURCE=registry:step_order
HARDCODED_NEW_DOWN_LIST_USED=false
```

---

## 2. V2 DOWN 执行顺序

按 `step_order` 升序执行：

| step_order | migration_id |
|---:|---|
| 1 | 0022_bridge_quote_optional |
| 2 | 0021_order_fulfillment_bridge |
| 3 | 0020_guest_order_trust_anchor |
| 4 | 0019_checkout_attempt |
| 5 | 0018_quote_line |
| 6 | 0017_buyer_identity |
| 7 | 0016_buyer_session |
| 8 | 0015_security_definer_owner_hardening |
| 9 | 0014_cart |
| 10 | 0014a_cart_guard_fix |
| 11 | 0013_quote_access_write.patch |
| 12 | 0013_quote_fee |
| 13 | 0012_website_public_index_acl |
| 14 | 0011_website_builder |
| 15 | 0010_platform_owner_audit_identity |
| 16 | 0009_platform_owner_lifecycle |
| 17 | 0008_platform_owner_uniqueness |
| 18 | 0007_platform_admin |
| 19 | 0006_orders_delivery |
| 20 | 0005_file_scan_security |
| 21 | 0004_product |
| 22 | 0003_file_object |
| 23 | 0002_store |
| 24 | 0001_auth_tenant |

---

## 3. 与旧顺序的差异

旧 seed 中 DOWN 使用 983–999，harness 中 0016–0022 使用 976–982，按数值降序会得到 `0001` 先 Down、`0022` 后 Down，且执行器忽略 `_order`。

V2 改为 direction-local 执行序号：

```text
UP:   1..24 升序
DOWN: 1..24 升序，内容等于 UP 完全逆序
```

执行器从 `gcos_migration_registry_v2` 读取并排序，不再从硬编码 `NEW_DOWN` 列表执行。

---

## 4. 边界

本报告证明静态 registry、派生 ledger 与离线执行计划顺序一致，不证明阶段 B 真实数据库已经按该顺序执行。
