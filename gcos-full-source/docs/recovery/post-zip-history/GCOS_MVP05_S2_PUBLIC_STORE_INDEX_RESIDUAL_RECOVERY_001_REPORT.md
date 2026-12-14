# GCOS MVP-05 S2 — Public Store Index 两条残留精确恢复报告

- 任务编号：`GCOS-MVP05-S2-T1-T12-PUBLIC-STORE-INDEX-RESIDUAL-RECOVERY-001`
- 任务类型：`SINGLE-SCOPE DATABASE RESIDUAL RECOVERY`
- 授权状态：创始人已明确书面批准并指令立即执行
- 报告路径：`docs/recovery/post-zip-history/GCOS_MVP05_S2_PUBLIC_STORE_INDEX_RESIDUAL_RECOVERY_001_REPORT.md`

---

## 1. 最终结论

| 核验项 | 状态 |
|---|---|
| `PRE-DELETE READ-ONLY PRECHECK` | **PASS** |
| `TARGET ROWS EXACT MATCH` | **PASS** — A/B 各 1 行，字段完全匹配 |
| `TENANT / STORE ABSENCE` | **PASS** — 对应 tenant、store 均不存在 |
| `OTHER REFERENCES` | **PASS** — 未发现其他业务引用 |
| `BACKUP AND READABILITY` | **PASS** |
| `SINGLE-SCOPE TWO-ROW DELETE` | **PASS** — A=1、B=1、总数=2，守卫通过后 COMMIT |
| `POST-DELETE VERIFICATION` | **PASS** — A/B 均不存在，表内 0 行，无其他变化 |
| `DATABASE STRUCTURE` | **UNCHANGED** — Catalog 快照 515 行、SHA-256 相同、diff 0 |
| `CONTAINER / DB IDENTITY` | **UNCHANGED** |
| `FINAL STATUS` | **PASS — EXACT TWO-ROW RESIDUAL RECOVERY COMPLETE** |

本任务只删除了授权的两行 `public_store_index` 数据，没有修改源码、Harness、Migration、Trigger、Policy、RLS、权限、支付配置或数据库结构；没有执行 T1–T12、没有重试 CART-T1、没有清理其他历史残留。

---

## 2. 环境与身份

| 项目 | 删除前 | 删除后 |
|---|---|---|
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | 一致 |
| Container Name | `/gcos-mvp05-s2-pg16-test` | 一致 |
| State / Health / ExitCode | `running / healthy / 0` | 一致 |
| Image | `sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` | 一致 |
| Port | `127.0.0.1:55432 -> 5432/tcp` | 一致 |
| Data Volume | `gcos-mvp05-s2-pg16-test-data` RW 挂载 `/var/lib/postgresql/data` | 一致 |
| Database | `gcos_mvp05_s2_test` | 一致 |
| `current_user` / `session_user` | `gcos_test_admin` | 一致 |
| PostgreSQL | `16.6 (Debian 16.6-1.pgdg120+1)` | 一致 |
| `pg_is_in_recovery()` | `f` | `f` |

证据：`PRECHECK_CONTAINER.txt`、`PRECHECK_DB.stdout.txt`、`POST_DELETE_CONTAINER.txt`、`POST_DELETE_VERIFICATION.stdout.txt`

---

## 3. 删除前只读核验

执行脚本：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_PUBLIC_STORE_INDEX_RESIDUAL_RECOVERY_001_PRECHECK.sql`

执行时间：`2026-11-29 18:29:34 +0800`，退出码 `0`，只读事务 `on`。

### 3.1 目标行精确匹配

| 记录 | slug | tenant_id | store_id | is_public | updated_at (UTC) |
|---|---|---|---|---|---|
| A | `store-49c2943era8t-a` | `01M8KD69K46Z0XF7N4V3KAGXFT` | `01M8KD69K4PTR9XPH89C9N6NBB` | `f` | `2026-11-29 10:21:41.876198+00` |
| B | `store-49c2943era8t-b` | `01M8KD69K44065N0AEXYP4DHDE` | `01M8KD69K4AS8K5CAG9528WYDG` | `f` | `2026-11-29 10:21:41.876198+00` |

计数结果：

| 项目 | 结果 |
|---|---:|
| A 精确匹配行数 | `1` |
| B 精确匹配行数 | `1` |
| `public_store_index` 总行数 | `2` |
| 本轮前缀 `store-49c2943era8t-%` 行数 | `2` |
| 按目标 tenant_id / store_id 匹配行数 | `2` |
| 前缀匹配中不属于 A/B 的额外行 | `0` |
| 对应 tenant 行数 | `0` |
| 对应 store 行数 | `0` |
| 其他业务引用 | `0`（动态扫描 public schema 中所有含 `tenant_id` / `store_id` 字段的表，未发现引用） |

`updated_at` 与第二轮 CART-T1 执行时间 `18:21:41 +0800` 吻合，可归属本轮测试。

---

## 4. 执行前备份与快照

### 4.1 备份

| 项目 | 结果 |
|---|---|
| 备份文件 | `C:/Users/Administrator/.gcos_pg16_env/pre_public_store_index_recovery_20261129_182940.dump` |
| 生成时间 | `2026-11-29 18:29:41 +0800` |
| 大小 | `203,550` 字节 |
| SHA-256 | `d6c0f020786c48eab2bc3d6b769497f2c25a41a48768f5bdd9be982dac5608aa` |
| `pg_dump -Fc` | EXIT 0 |
| `docker cp` 至主机 | EXIT 0 |
| 回拷容器并 `pg_restore -l` | EXIT 0 |
| TOC | `411` 行 |
| TABLE DATA | `33` 条 |
| 容器临时文件清理 | EXIT 0 |

### 4.2 删除前 Catalog 快照

| 项目 | 结果 |
|---|---|
| 快照行数 | `515` |
| stderr | 空 |
| EXIT | `0` |
| SHA-256 | `154bc4169d2c068bdf51c6f15d5255052f24f1b6637ba85309f76acbb114fa9f` |

---

## 5. 精确双行 DELETE 执行

执行脚本：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_PUBLIC_STORE_INDEX_RESIDUAL_RECOVERY_001_DELETE.sql`

执行时间：`2026-11-29 18:30:11 +0800` 起；退出码 `0`。

事务内分别执行两条 `DELETE ... RETURNING`：

- A 的 WHERE 同时限定 `slug`、`tenant_id`、`store_id`；
- B 的 WHERE 同时限定 `slug`、`tenant_id`、`store_id`；
- 未使用前缀匹配、TRUNCATE、CASCADE 或全表清理；
- 每条 `RETURNING` 均捕获 `slug, tenant_id, store_id, is_public, updated_at`；
- PL/pgSQL fail-closed 守卫验证：A_total=1、A_exact=1、B_total=1、B_exact=1、total=2；任一不符即抛异常并回滚。

原始 NOTICE：

```text
DELETE_A_RETURNING=[{"slug": "store-49c2943era8t-a", "store_id": "01M8KD69K4PTR9XPH89C9N6NBB", "is_public": false, "tenant_id": "01M8KD69K46Z0XF7N4V3KAGXFT", "updated_at": "2026-11-29T10:21:41.876198+00:00"}]
DELETE_B_RETURNING=[{"slug": "store-49c2943era8t-b", "store_id": "01M8KD69K4AS8K5CAG9528WYDG", "is_public": false, "tenant_id": "01M8KD69K44065N0AEXYP4DHDE", "updated_at": "2026-11-29T10:21:41.876198+00:00"}]
DELETE_COUNTS A_total=1 A_exact=1 B_total=1 B_exact=1 total=2
```

stdout 关键行：

```text
BEGIN
DO
GUARD_RESULT=TWO_ROWS_DELETED_AND_VERIFIED
COMMIT
=== DELETE COMPLETE ===
```

stderr 仅包含上述 NOTICE，无错误。

---

## 6. 删除后只读核验

执行同一只读核验脚本，结果：

| 项目 | 删除前 | 删除后 |
|---|---:|---:|
| A 精确匹配行数 | `1` | `0` |
| B 精确匹配行数 | `1` | `0` |
| `public_store_index` 总行数 | `2` | `0` |
| 本轮前缀行数 | `2` | `0` |
| 按目标 ID 匹配行数 | `2` | `0` |
| 前缀匹配额外行 | `0` | `0` |
| 对应 tenant 行数 | `0` | `0` |
| 对应 store 行数 | `0` | `0` |
| 其他业务引用 | `0` | `0` |

数据库身份仍为 `gcos_mvp05_s2_test / gcos_test_admin / PostgreSQL 16.6`，非恢复态；事务只读 `on`。

证据：`POST_DELETE_VERIFICATION.stdout.txt`、`POST_DELETE_VERIFICATION.stderr.txt`、`POST_DELETE_VERIFICATION.meta.txt`

---

## 7. 结构与容器不变性

| 项目 | 删除前 | 删除后 |
|---|---:|---:|
| Catalog 快照行数 | `515` | `515` |
| Catalog SHA-256 | `154bc4169d2c068bdf51c6f15d5255052f24f1b6637ba85309f76acbb114fa9f` | 同值 |
| diff 行数 | — | `0` |
| diff EXIT | — | `0` |

容器 ID、名称、镜像 Digest、端口绑定、数据卷、状态与健康检查均与删除前一致。

证据：`POST_DELETE_SNAPSHOT.stdout.txt`、`POST_DELETE_SNAPSHOT_DIFF.txt`、`POST_DELETE_SNAPSHOT.meta.txt`、`POST_DELETE_CONTAINER.txt`

---

## 8. 授权边界遵守情况

| 禁止事项 | 是否发生 |
|---|---|
| 修改 Harness / 应用源码 | 否 |
| 修改 Migration / Trigger / Policy / RLS / 权限 | 否 |
| 执行 T1–T12 | 否 |
| 重试 CART-T1 | 否 |
| 执行其他数据删除 | 否 |
| TRUNCATE / CASCADE / 全表清理 | 否 |
| 连接生产或云端数据库 | 否 |
| 修改支付配置 | 否 |
| 清理其他历史残留 | 否 |

本轮唯一数据库写操作是第 5 节所述的精确双行 `DELETE ... RETURNING`，且由事务内 fail-closed 守卫控制提交。

---

## 9. 证据与 SHA 清单

证据目录：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_PUBLIC_STORE_INDEX_RESIDUAL_RECOVERY_001_EVIDENCE/`

SHA-256 清单：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_PUBLIC_STORE_INDEX_RESIDUAL_RECOVERY_001_SHA256.csv`

---

## 10. 最终状态与停止点

**PASS — EXACT TWO-ROW RESIDUAL RECOVERY COMPLETE。**

两条授权范围内的 `public_store_index` 记录已精确删除；删除后数据状态、引用状态、Catalog 结构、容器与数据库身份均已核验。任务完成后立即停止，等待创始人验收。
