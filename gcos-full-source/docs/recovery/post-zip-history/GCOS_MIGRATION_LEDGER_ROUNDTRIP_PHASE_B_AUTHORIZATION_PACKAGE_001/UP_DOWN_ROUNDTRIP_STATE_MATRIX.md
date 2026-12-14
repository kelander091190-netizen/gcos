# UP → DOWN → UP 状态矩阵

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-PHASE-B-AUTHORIZATION-PACKAGE-001`  
**性质：** 计划预期矩阵。数字来自 V2 状态机与离线模拟，不表示真实数据库已执行。

---

## 1. V2 状态机

```text
NO_STATE --UP(gen=1)--> UP
UP      --DOWN(gen=2)--> DOWN
DOWN    --UP(gen=3)--> UP
```

禁止：

```text
同方向重放: MIGRATION_SAME_DIRECTION_REPLAY
无 UP 的 DOWN: MIGRATION_DOWN_PRECONDITION_FAILED
陈旧 generation: STALE_GENERATION
任意 UNKNOWN: MIGRATION_UNKNOWN_GLOBAL_BLOCK
```

账本表：

| 表 | 键 | 用途 |
|---|---|---|
| `gcos_migration_current_v2` | `migration_id` | 当前方向 + generation |
| `gcos_migration_applied_v2` | `(migration_id, direction, generation)` | 不可变历史 |
| `gcos_migration_attempt_v2` | `attempt_id` | attempt/FAILED/UNKNOWN/resolve 证据 |
| `gcos_migration_registry_v2` | `migration_key` | 0001–0022 唯一权威注册 |

---

## 2. 三阶段检查点

| 检查点 | 顺序 | current 期望 | applied_v2 期望 | attempt_v2 期望 | 离线模拟证据 |
|---|---|---|---|---|---|
| T0 初始 | — | 24 个 `NO_STATE` 或无 V2 状态 | 0 | 0 | Phase B 预检待确认 |
| T1 首次 UP 后 | UP step 1→24 | 24 个 `UP/gen=1` | 24 | 24 SUCCEEDED | `first_up=24` |
| T2 DOWN 后 | DOWN step 1→24 = UP 完全逆序 | 24 个 `DOWN/gen=2` | 48 | 48 SUCCEEDED | `down=24` |
| T3 再次 UP 后 | UP step 1→24 | 24 个 `UP/gen=3` | 72 | 72 SUCCEEDED | `second_up=24` |

离线模拟原文：

```text
SIMULATED_ROUNDTRIP.json: first_up=24, down=24, second_up=24, history=72, attempts=72, result=PASS
```

该结果只证明状态机模拟，不证明真实数据库结构或真实 SQL 执行。

---

## 3. 逐项状态矩阵

`U1..U24` 为 UP step；`D1..D24` 为 DOWN step（内容 = UP 完全逆序）。

| step | migration_id | U 后 current/gen | D 后 current/gen | 再次 U 后 current/gen | D 顺序位置 | 结构变化摘要（UP） | 特殊风险 |
|---:|---|---|---|---|---:|---|---|
| 1 | 0001_auth_tenant | UP/1 | DOWN/2 | UP/3 | 24 | gcos_app 角色、tenant 基础对象、RLS | Down 保留 gcos_app |
| 2 | 0002_store | UP/1 | DOWN/2 | UP/3 | 23 | store 表与策略 | — |
| 3 | 0003_file_object | UP/1 | DOWN/2 | UP/3 | 22 | 文件对象与策略 | — |
| 4 | 0004_product | UP/1 | DOWN/2 | UP/3 | 21 | product 表与 `store_id_tenant_uq` | 0006/0014 依赖 |
| 5 | 0005_file_scan_security | UP/1 | DOWN/2 | UP/3 | 20 | 安全扫描对象/函数 | — |
| 6 | 0006_orders_delivery | UP/1 | DOWN/2 | UP/3 | 19 | order/delivery/backfill、`public_store_index` | Down DROP 业务表；需备份 |
| 7 | 0007_platform_admin | UP/1 | DOWN/2 | UP/3 | 18 | 平台角色/session/函数 | owner 依赖 |
| 8 | 0008_platform_owner_uniqueness | UP/1 | DOWN/2 | UP/3 | 17 | 单 active OWNER 唯一索引 | 0009 依赖 |
| 9 | 0009_platform_owner_lifecycle | UP/1 | DOWN/2 | UP/3 | 16 | 4 参 bootstrap / 2 参 revoke | 0010 后禁止重放 |
| 10 | 0010_platform_owner_audit_identity | UP/1 | DOWN/2 | UP/3 | 15 | DROP 旧签名；建 5/3 参新签名 | 不可手工补跑 |
| 11 | 0011_website_builder | UP/1 | DOWN/2 | UP/3 | 14 | website/public index/27 DEFINER | 0012 紧随 |
| 12 | 0012_website_public_index_acl | UP/1 | DOWN/2 | UP/3 | 13 | REVOKE 写权限 | ACL 恢复需 G12 |
| 13 | 0013_quote_fee | UP/1 | DOWN/2 | UP/3 | 12 | quote/fee/access 表与 9 函数、`gcos_s1_owner` | Down DROP 表/角色；需备份 |
| 14 | 0013_quote_access_write.patch | UP/1 | DOWN/2 | UP/3 | 11 | 3 函数 amount assertion、2 新函数、ACL | 必须在 0013_fee Down 前 |
| 15 | 0014a_cart_guard_fix | UP/1 | DOWN/2 | UP/3 | 10 | `product_id_store_tenant_uq` | 须先 0014_cart Down |
| 16 | 0014_cart | UP/1 | DOWN/2 | UP/3 | 9 | cart/cart_item、RLS FORCE | DATA LOSS WARNING |
| 17 | 0015_owner_hardening | UP/1 | DOWN/2 | UP/3 | 8 | 27 函数 owner/ACL/search_path、Owner 属性、列级权限 | Down fail-closed no-op |
| 18 | 0016_buyer_session | UP/1 | DOWN/2 | UP/3 | 7 | buyer_session/claim_rate/audit_log | 保留 audit_log |
| 19 | 0017_buyer_identity | UP/1 | DOWN/2 | UP/3 | 6 | buyer_identity_link/claim_token | D-13 保留审计 |
| 20 | 0018_quote_line | UP/1 | DOWN/2 | UP/3 | 5 | quote_line、RLS FORCE、不可变触发器 | D-13 artifact |
| 21 | 0019_checkout_attempt | UP/1 | DOWN/2 | UP/3 | 4 | checkout_attempt、RLS FORCE、索引 | D-13 artifact |
| 22 | 0020_guest_order_trust_anchor | UP/1 | DOWN/2 | UP/3 | 3 | trust_anchor、3 DEFINER、索引、REVOKE/GRANT | REVOKED anchor 不得丢 |
| 23 | 0021_order_fulfillment_bridge | UP/1 | DOWN/2 | UP/3 | 2 | bridge 表、RLS FORCE、策略 | D-13 artifact |
| 24 | 0022_bridge_quote_optional | UP/1 | DOWN/2 | UP/3 | 1 | `quote_id DROP NOT NULL` | 有 NULL 行则 Down 拒绝 |

---

## 4. DOWN 逆序验证

```text
UP:    0001 → 0002 → ... → 0023 → 0022
DOWN:  0022 → 0021 → ... → 0002 → 0001
RULE:  down_step_order = 25 - up_step_order
CHECK: DOWN_IS_EXACT_REVERSE_OF_UP = true
EXECUTOR_SOURCE = registry:step_order
HARDCODED_NEW_DOWN_LIST_USED = false
```

旧控制文件的 `983..999` / `976..982` DOWN 编号不得再作为执行依据；独立审计 CSV 中的旧编号只用于历史比对，SHA 与 V2 一致。

---

## 5. 冻结边界

以下对象在 roundtrip 中必须保持不变：

```text
0006_orders_delivery.sql
0013_quote_fee.sql
0013_quote_access_write.patch.sql
0014_cart.sql
0014a_cart_guard_fix.sql
0015_security_definer_owner_hardening.sql
gcos_quote_order_finalize 10 参签名
CONSUME / HISTORY_READ intent 白名单
```

`verify-migration-ledger-v2.py` 的 `FROZEN_MIGRATIONS_UNCHANGED` 本次只读重跑显示 `mismatch=[]`。

---

## 6. 执行期门禁

| 门禁 | 阻断条件 |
|---|---|
| 48/48 SHA | 任一文件 SHA 不匹配 → STOP |
| 目标库白名单 | 非 `gcos_mvp05_s2_test` / `gcos_mvp05_rt_test` / `gcos_mvp05_rt_down_test` → STOP |
| 实时身份 | 非 `127.0.0.1:55432` 或生产标记 → STOP |
| V2 表状态 | 已存在 V2 行或旧 APPLIED 冲突 → STOP；走显式导入/冲突处置 |
| 全局 UNKNOWN | 任意 `attempt_status='UNKNOWN'` → STOP |
| 0009/0010 | 0010 后重放 0009 → STOP |
| 重复执行 | 同方向重放 → STOP |
| 0015 Down | 无单独授权 → STOP |
| D-13 | 有 live 行/anchor/audit 需保留 → STOP |

补充（对应独立复核 N1）：`MIGRATION_REPLAY_FORBIDDEN_AFTER_0010` 仅由 V2 SQL 强制，离线状态机 16/16 PASS 不覆盖该规则；Phase B 预检与执行期必须以运行态 SQL 门禁为准，不得把离线 PASS 泛化为“全部规则已验证”。

---

## 7. 边界声明

```text
本矩阵为计划预期，不是运行态验收。
真实 ledger-driven UP → DOWN → UP 尚未执行。
阶段 B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
```
