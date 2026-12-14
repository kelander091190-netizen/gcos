# 0001–0022 历史结构逐项核对报告

**任务：** `GCOS-MIGRATION-LEDGER-HISTORICAL-BASELINE-RECONCILIATION-001`  
**目标数据库：** `gcos_mvp05_rt_down_test`  
**证据文件：** `STRUCTURE_RECONCILIATION_20261202.json`  
**核对时间：** 2026-12-02 GMT+8

## 结论

```text
核对对象：24 个 UP migration / 24 个 DOWN migration
Legacy 记录一致：24/24
UP/DOWN 文件 SHA 一致：48/48
VERIFIED_APPLIED：17
SUPERSEDED_BY_0010：1（按 lifecycle-applied 纳入 VERIFIED_APPLIED）
NOT_APPLIED：7
NOT_VERIFIED：0
结构证据与 legacy COMMITTED 不一致：0016–0022
```

真实结构基线不是当前 V2 账本所声称的“24 个全部 UP”。只有 0001–0015 具备实际结构证据；0016–0022 尽管 legacy 账本声明 `COMMITTED UP`，但对应结构对象在目标库中不存在。

## 1. 判定规则

| 状态 | 含义 |
|---|---|
| `VERIFIED_APPLIED` | UP 迁移产生的全部选定结构标记在实时库存在，且 legacy 行、注册表 SHA 与工作区文件 SHA 一致 |
| `NOT_APPLIED` | UP 迁移产生的全部选定结构标记均不存在；legacy 行不能推翻结构证据 |
| `NOT_VERIFIED` | 部分标记存在，或 legacy / 文件 SHA 证据不一致 |
| `SUPERSEDED_BY_0010` | 0009 的 4 参数 bootstrap / 2 参数 revoke 被 0010 UP 替换；0010 DOWN 会先恢复这些签名，因此 0009 在生命周期上仍视为已应用 |

明确规则：**legacy `COMMITTED` 不是结构已存在的证明。**

## 2. 逐项结果

| migration_id | 结构状态 | 账本映射状态 | 说明 |
|---|---|---|---|
| `0001_auth_tenant` | VERIFIED_APPLIED | VERIFIED_APPLIED | 核心表、函数、RLS 与 policy 均存在 |
| `0002_store` | VERIFIED_APPLIED | VERIFIED_APPLIED | store 表、唯一索引与 policy 存在 |
| `0003_file_object` | VERIFIED_APPLIED | VERIFIED_APPLIED | file_object 表与 isolation policy 存在 |
| `0004_product` | VERIFIED_APPLIED | VERIFIED_APPLIED | product 表、索引与 policy 存在 |
| `0005_file_scan_security` | VERIFIED_APPLIED | VERIFIED_APPLIED | 约束、索引、scan_result 与 policy 存在 |
| `0006_orders_delivery` | VERIFIED_APPLIED | VERIFIED_APPLIED | 五张核心表、同步函数与 trigger 存在 |
| `0007_platform_admin` | VERIFIED_APPLIED | VERIFIED_APPLIED | 平台表与关键平台函数存在 |
| `0008_platform_owner_uniqueness` | VERIFIED_APPLIED | VERIFIED_APPLIED | 唯一索引存在 |
| `0009_platform_owner_lifecycle` | SUPERSEDED_BY_0010 | VERIFIED_APPLIED | 原签名被 0010 替换；0010 DOWN 会恢复 |
| `0010_platform_owner_audit_identity` | VERIFIED_APPLIED | VERIFIED_APPLIED | 新增列与新函数签名存在 |
| `0011_website_builder` | VERIFIED_APPLIED | VERIFIED_APPLIED | website 系列表、索引、函数与 trigger 存在 |
| `0012_website_public_index_acl` | VERIFIED_APPLIED | VERIFIED_APPLIED | `gcos_app` 对 public_website_index 的 SELECT 授权存在 |
| `0013_quote_fee` | VERIFIED_APPLIED | VERIFIED_APPLIED | quote/fee 表、函数与不可变 trigger 存在 |
| `0013_quote_access_write.patch` | VERIFIED_APPLIED | VERIFIED_APPLIED | 五个 quote access/finalize 函数签名存在 |
| `0014a_cart_guard_fix` | VERIFIED_APPLIED | VERIFIED_APPLIED | `product_id_store_tenant_uq` 约束存在 |
| `0014_cart` | VERIFIED_APPLIED | VERIFIED_APPLIED | cart / cart_item 与唯一索引存在 |
| `0015_security_definer_owner_hardening` | VERIFIED_APPLIED | VERIFIED_APPLIED | 五个 Owner 角色与关键函数 owner 存在 |
| `0016_buyer_session` | NOT_APPLIED | NOT_APPLIED | buyer_session / buyer_claim_rate 不存在；buyer_audit_log 因 D-13 由 DOWN 保留，不能作为已应用证据 |
| `0017_buyer_identity` | NOT_APPLIED | NOT_APPLIED | buyer_identity_link / claim_token 不存在 |
| `0018_quote_line` | NOT_APPLIED | NOT_APPLIED | quote_line / immutable 函数 / trigger 不存在 |
| `0019_checkout_attempt` | NOT_APPLIED | NOT_APPLIED | checkout_attempt 与唯一索引不存在 |
| `0020_guest_order_trust_anchor` | NOT_APPLIED | NOT_APPLIED | trust anchor 表、唯一索引、函数与 trigger 不存在 |
| `0021_order_fulfillment_bridge` | NOT_APPLIED | NOT_APPLIED | bridge 表与索引不存在 |
| `0022_bridge_quote_optional` | NOT_APPLIED | NOT_APPLIED | bridge 表不存在，quote_id 可空性无法成立 |

## 3. 关键例外说明

### 3.1 0009 被 0010 覆盖

当前库存在的是 0010 定义的：

```text
gcos_platform_owner_bootstrap(5 args)
gcos_platform_owner_revoke(3 args)
```

0009 定义的 4 参数 / 2 参数签名不存在，原因是 0010 UP 明确 DROP 并重建。冻结的 `0010_platform_owner_audit_identity.down.sql` 会重新创建 0009 的两个签名，因此 DOWN 顺序 `0010 → 0009` 仍然有效。故 0009 不应被判为 NOT_APPLIED。

### 3.2 0016 的 buyer_audit_log

冻结的 `0016_buyer_session.down.sql` 明确说明：

```text
buyer_audit_log is intentionally retained because D-13 requires audit preservation
```

因此 `buyer_audit_log` 存在于库中不代表 0016 整体已应用。0016 的应用标记只采用会被 DOWN 删除的 `buyer_session`、`buyer_claim_rate` 及其索引。

## 4. 对后续基线的影响

1. V2 基线不得继续保留“24 行全部 UP/generation 1”的当前状态；
2. 17 个 lifecycle-applied migration 应以 `APPLIED` / `UP` 形式进入基线；
3. 0016–0022 应以 `NOT_APPLIED` 形式表达，且不参与首轮 DOWN；
4. 0022 的 `ATTEMPTING` 仍须通过正式恢复机制处理，不得直接 SQL 改写；
5. DOWN 测试范围应为 17 个 lifecycle-applied migration 的严格逆序；
6. UP-after-DOWN 应至少恢复同一 17 项；是否在同轮继续对 0016–0022 做首次 UP，必须在执行报告中单独标注，不能混入“原 24 项 roundtrip”。

## 5. 只读保证

本次核对使用只读连接、只读事务并在结束时 rollback；未连接生产环境，未修改冻结 Migration，未执行任何 UP/DOWN，未直接改写账本。
