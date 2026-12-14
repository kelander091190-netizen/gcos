# GCOS MVP-05 S2 — T1–T12 Fixture USD 残留精确恢复报告

- 任务编号：`GCOS-MVP05-S2-T1-T12-FIXTURE-RESIDUAL-RECOVERY-001`
- 任务类型：`SINGLE-ROW DATABASE RESIDUAL RECOVERY`
- 授权依据：创始人正式书面批准（2026-11-29），授权范围为单行精确清理 `approved_currency` 残留，不包含重新执行 CART-T1 或 T1–T12
- 执行数据库：`gcos_mvp05_s2_test`
- 执行身份：`gcos_test_admin`（迁移/管理身份，不作为应用连接身份）
- 报告性质：正式执行报告与证据索引

---

## 1. 最终结论

| 核验项 | 状态 |
|---|---|
| `TARGET ROW PRECHECK` | **PASS** — 删除前目标行精确匹配且恰好 1 行，七类业务引用全部为 0 |
| `SINGLE ROW DELETE` | **PASS** — 修正 psql 守卫后，`RETURNING` 捕获 1 行并 `COMMIT` |
| `POST-CLEANUP VERIFICATION` | **PASS** — 目标行 0，`approved_currency` 总行数 0，引用全部为 0 |
| `DATABASE STRUCTURE` | **UNCHANGED** — 删除前后 Catalog 快照 515 行、SHA-256 完全相同，diff 0 行 |
| `CONTAINER IDENTITY` | **UNCHANGED** — 原容器、原镜像、原卷、原本机端口绑定保持不变 |
| `T1–T12` | **NOT EXECUTED** — 本任务未重新执行 CART-T1 或任何 T1–T12 用例 |
| `FINAL STATUS` | **PASS — AUTHORIZED SINGLE-ROW RESIDUAL RECOVERY COMPLETE** |

本任务只清理了授权的一行数据：

```text
approved_currency.code       = USD
approved_currency.created_by = 01M8KAXYZATZKY25RVVVQJRM26
```

未修改源码、Migration、权限、RLS、Policy、Trigger、支付配置或数据库结构；未删除其他记录；未扩大授权范围。

---

## 2. 环境与身份核验

### 2.1 容器

| 项目 | 实测值 |
|---|---|
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` |
| Container Name | `/gcos-mvp05-s2-pg16-test` |
| State | `running` |
| Health | `healthy` |
| ExitCode | `0` |
| Image | `sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` |
| Port | `127.0.0.1:55432 -> 5432/tcp` |
| Data Volume | `gcos-mvp05-s2-pg16-test-data`，RW 挂载至 `/var/lib/postgresql/data` |
| 最终状态核验时间 | `2026-11-29 18:08:27 +0800` |

证据：`GCOS_MVP05_S2_T1_T12_FIXTURE_RESIDUAL_RECOVERY_EVIDENCE/POST_CONTAINER_STATE.txt`

### 2.2 数据库

| 项目 | 实测值 |
|---|---|
| `current_database()` | `gcos_mvp05_s2_test` |
| `current_user` | `gcos_test_admin` |
| `session_user` | `gcos_test_admin` |
| 版本 | `PostgreSQL 16.6 (Debian 16.6-1.pgdg120+1)` |
| `pg_is_in_recovery()` | `f`（非恢复态） |
| 执行连接 | 容器内 `psql -X -v ON_ERROR_STOP=1 -U gcos_test_admin -d gcos_mvp05_s2_test`，凭证由容器内 `db.env` 提供，不进入命令行参数 |

---

## 3. 执行前备份与可读取性

| 项目 | 实测值 |
|---|---|
| 备份文件 | `C:/Users/Administrator/.gcos_pg16_env/pre_T1T12_20261129_174032.dump` |
| SHA-256 | `35fde6832ed96f3ab3e04ca033070e3530679e9e6ca4569be463c93ca749ec5f` |
| `pg_restore -l` 退出码 | `0` |
| TOC 行数 | `411` |
| TABLE DATA 项 | `33` |

证据：`GCOS_MVP05_S2_T1_T12_FIXTURE_RESIDUAL_RECOVERY_EVIDENCE/PRECHECK_BACKUP_TOC.stdout.txt`

---

## 4. 执行前只读核验

执行脚本：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_FIXTURE_RESIDUAL_RECOVERY_PRECHECK.sql`

执行时间：`2026-11-29 18:02:34 +0800`，退出码 `0`。

| 核验项 | 实测结果 |
|---|---|
| 目标行 | `USD \| 2026-11-29 09:42:11.7088+00 \| 01M8KAXYZATZKY25RVVVQJRM26`，`created_by` 长度 26，符合 ULID 格式 |
| `target_count` | `1` |
| 全部 `approved_currency` 行 | 仅目标 1 行 |
| `quote_pricing_usd` | `0` |
| `quote_display_usd` | `0` |
| `quote_tx_usd` | `0` |
| `quote_settle_usd` | `0` |
| `product_pricing_usd` | `0` |
| `cart_item_pricing_usd` | `0` |
| `fee_line_usd` | `0` |
| 指向 `approved_currency` 的 FK | 仅 `quote.quote_pricing_approved_fk`，引用计数为 0 |

结论：满足“目标行恰好一行且无业务引用”的授权进入条件。

证据：`GCOS_MVP05_S2_T1_T12_FIXTURE_RESIDUAL_RECOVERY_EVIDENCE/PRECHECK_DB.stdout.txt`

---

## 5. 删除前 Catalog 快照

- 快照行数：`515`
- stderr：空
- 退出码：`0`
- SHA-256：`154bc4169d2c068bdf51c6f15d5255052f24f1b6637ba85309f76acbb114fa9f`
- 覆盖段：IDENTITY、READ_ONLY_TRANSACTION、COUNTS、TABLES、INDEXES、CONSTRAINTS、FUNCTIONS、TRIGGERS、RLS_TABLES、POLICIES、OWNER_ROLE_ATTRIBUTES、SECDEF_OWNER_DISTRIBUTION、ROLE_MEMBERSHIPS、EXECUTE_ACL、COLUMN_SELECT_PRIVILEGES

证据：`GCOS_MVP05_S2_T1_T12_FIXTURE_RESIDUAL_RECOVERY_EVIDENCE/PRE_DELETE_SNAPSHOT.stdout.txt`

---

## 6. 精确单行 DELETE 执行

### 6.1 第一次尝试：作者脚本错误，事务回滚

- 时间：`2026-11-29 18:03:08 +0800`
- 退出码：`3`
- 现象：输出同时出现 `DELETE 1` 与 `DELETE 0`
- stderr：`no rows returned for \gset`
- 根因：`\gset del_` 被放在 DELETE 语句分号之后，导致语句被重复执行且第二次无返回行
- 处置：事务回滚；随后只读状态检查确认目标行仍然存在
- 证据已保留：
  - `DELETE_ATTEMPT1_AUTHOR_ERROR.sql`
  - `DELETE_ATTEMPT1.stdout.txt`
  - `DELETE_ATTEMPT1.stderr.txt`
  - `DELETE_ATTEMPT1.meta.txt`
  - `AFTER_DELETE_STATE.stdout.txt`（该证据对应失败尝试后的状态，目标行仍存在）

### 6.2 修正后正式执行

修正方式：将 `\gset del_` 直接附加在 `RETURNING code, created_by` 后，使守卫只捕获实际 DELETE 返回的唯一一行。

执行脚本：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_FIXTURE_RESIDUAL_RECOVERY_DELETE.sql`

执行时间：`2026-11-29 18:03:56 +0800`，退出码 `0`。

原始 stdout：

```text
=== AUTHORIZED SINGLE-ROW DELETE (transaction with row-count guard) ===
BEGIN
DELETE 1
GUARD_RESULT=ONE_ROW_DELETED
RETURNED_CODE=USD
RETURNED_CREATED_BY=01M8KAXYZATZKY25RVVVQJRM26
COMMIT
=== GUARD COMPLETE ===
```

stderr：空。

结论：`RETURNING` 精确捕获 1 行，守卫通过，事务已提交；没有执行第二次 DELETE。

证据：`GCOS_MVP05_S2_T1_T12_FIXTURE_RESIDUAL_RECOVERY_EVIDENCE/DELETE.stdout.txt`、`DELETE.stderr.txt`、`DELETE.meta.txt`

---

## 7. 删除后只读核验

执行脚本：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_FIXTURE_RESIDUAL_RECOVERY_POST_DELETE_VERIFICATION.sql`

执行时间：`2026-11-29 18:07:24 +0800` 至 `18:07:25 +0800`，退出码 `0`，`transaction_read_only = on`。

| 核验项 | 删除前 | 删除后 | 结论 |
|---|---:|---:|---|
| 目标行匹配数 | `1` | `0` | PASS |
| `approved_currency` 总行数 | `1` | `0` | PASS |
| `quote_pricing_usd` | `0` | `0` | PASS |
| `quote_display_usd` | `0` | `0` | PASS |
| `quote_tx_usd` | `0` | `0` | PASS |
| `quote_settle_usd` | `0` | `0` | PASS |
| `product_pricing_usd` | `0` | `0` | PASS |
| `cart_item_pricing_usd` | `0` | `0` | PASS |
| `fee_line_usd` | `0` | `0` | PASS |

数据库身份仍为 `gcos_mvp05_s2_test / gcos_test_admin / PostgreSQL 16.6`，非恢复态。

证据：`GCOS_MVP05_S2_T1_T12_FIXTURE_RESIDUAL_RECOVERY_EVIDENCE/POST_DELETE_VERIFICATION.stdout.txt`

### 7.1 核验脚本作者错误说明

首次核验脚本末尾误写 `SELECT transaction_read_only;`，PostgreSQL 报 `column "transaction_read_only" does not exist`，退出码 `3`。该错误发生在只读事务内，未写入任何数据。已保存 `POST_DELETE_VERIFICATION_ATTEMPT1_*` 证据，并改用与删除前快照一致的 `current_setting('transaction_read_only')` 后重跑成功。

---

## 8. 删除前后结构快照对照

删除后快照执行时间：`2026-11-29 18:08:14 +0800`，退出码 `0`。

| 项目 | 删除前 | 删除后 |
|---|---:|---:|
| 快照行数 | `515` | `515` |
| SHA-256 | `154bc4169d2c068bdf51c6f15d5255052f24f1b6637ba85309f76acbb114fa9f` | `154bc4169d2c068bdf51c6f15d5255052f24f1b6637ba85309f76acbb114fa9f` |
| diff 行数 | — | `0` |
| diff 退出码 | — | `0` |

结论：`DATABASE STRUCTURE = UNCHANGED`。表、索引、约束、函数、触发器、RLS、Policy、Owner 属性、成员关系、EXECUTE ACL、列权限均与删除前完全一致。

### 8.1 快照重建口径说明

删除后快照脚本在重建过程中有两次已保全的作者口径差异：

1. 第一次误用 `pg_constraint.conowner`（PostgreSQL 16 无该列），已改用表 Owner 口径；证据 `POST_DELETE_SNAPSHOT_ATTEMPT1_*`。
2. 第二次约束排序与列权限过滤范围与删除前快照口径不同，表现为纯排序/显示范围差异；已校准为 `ORDER BY c.relname, k.conname` 且列权限仅显示 `website` / `website_publish` 的授权列；证据 `POST_DELETE_SNAPSHOT_ATTEMPT2_*` 与 `POST_DELETE_SNAPSHOT_ATTEMPT2_DIFF.txt`。

最终脚本按删除前口径重跑后，diff 为 0。以上差异均不涉及数据库实际结构变更。

---

## 9. 授权边界遵守情况

| 禁止事项 | 本轮是否发生 |
|---|---|
| 重新执行 CART-T1 | 否 |
| 重新执行 T1–T12 | 否 |
| 修改源码 | 否 |
| 修改 Migration | 否 |
| 修改权限 / RLS / Policy / Trigger | 否 |
| 修改支付配置 | 否 |
| 删除其他记录 | 否 |
| 使用 TRUNCATE / CASCADE / 全表清理 | 否 |
| 扩大授权范围 | 否 |

本轮唯一数据库写操作是第 6.2 节所述的精确单行 `DELETE ... RETURNING`，并由事务内行数守卫控制提交。

---

## 10. 证据索引

所有证据位于：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_FIXTURE_RESIDUAL_RECOVERY_EVIDENCE/`

关键文件：

- `PRECHECK_BACKUP_TOC.stdout.txt`
- `PRECHECK_DB.stdout.txt`
- `PRE_DELETE_SNAPSHOT.stdout.txt`
- `DELETE_ATTEMPT1_AUTHOR_ERROR.sql`
- `DELETE_ATTEMPT1.stdout.txt`
- `DELETE_ATTEMPT1.stderr.txt`
- `DELETE_ATTEMPT1.meta.txt`
- `AFTER_DELETE_STATE.stdout.txt`
- `DELETE.stdout.txt`
- `DELETE.stderr.txt`
- `DELETE.meta.txt`
- `POST_DELETE_VERIFICATION_ATTEMPT1_*`
- `POST_DELETE_VERIFICATION.stdout.txt`
- `POST_DELETE_VERIFICATION.stderr.txt`
- `POST_DELETE_VERIFICATION.meta.txt`
- `POST_DELETE_SNAPSHOT_ATTEMPT1_*`
- `POST_DELETE_SNAPSHOT_ATTEMPT2_*`
- `POST_DELETE_SNAPSHOT.stdout.txt`
- `POST_DELETE_SNAPSHOT.stderr.txt`
- `POST_DELETE_SNAPSHOT.meta.txt`
- `POST_DELETE_SNAPSHOT_DIFF.txt`
- `POST_CONTAINER_STATE.txt`

SHA-256 清单：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_FIXTURE_RESIDUAL_RECOVERY_SHA256.csv`

---

## 11. 收尾非破坏性备份

按 `GCOS-PERMANENT-BACKUP-POLICY-001` 完成本轮完整备份：

| 项目 | 实测值 |
|---|---|
| Backup ID | `GCOS_BACKUP_20261129_180947` |
| 路径 | `I:/GCOS/GCOS_BACKUP_20261129_180947` |
| 模式 | `NON_DESTRUCTIVE`（`--no-prune`，未删除任何旧备份） |
| 文件数 | `3938` |
| 总字节 | `268768943` |
| ZIP 数 | `13` |
| CRC | `PASS` |
| 恢复抽样 | `12/12 PASS`，mismatch 0 |
| missing_files | 空 |
| prune | `PRUNE_SKIPPED / deleted=[]` |

---

## 12. 最终状态与停止点

**PASS — AUTHORIZED SINGLE-ROW RESIDUAL RECOVERY COMPLETE。**

目标 USD 残留已按授权精确删除；删除后数据状态、引用状态、容器身份与数据库结构均已核验；T1–T12 未执行。本任务到此停止，等待创始人下一阶段授权。
