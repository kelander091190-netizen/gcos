# Migration 目标库身份对比

- 任务编号：`GCOS-FIRST-COMMERCIAL-RELEASE-CART-MIGRATION-RECONCILIATION-001`
- 对比对象：历史 0014/0014a 执行目标 vs 当前 Cart 只读核验目标。
- 标签：`VERIFIED` / `INFERRED` / `UNKNOWN` / `NOT TESTED`。

## 1. 身份要素逐项对比

| 身份要素 | 历史 0014a/0014 PASS 证据 | B 首次执行证据 | T1–T12 后续证据 | 当前 Cart 只读证据 | 判定 | 标签 |
|---|---|---|---|---|---|---|
| 数据库名 | `gcos_mvp05_s2_test`（step15–17 报告 §2/§5；`A_DB_IDENTITY.stdout.txt`） | `gcos_mvp05_s2_test`（B 报告 §1.3） | `gcos_mvp05_s2_test`（002 报告 §2.1；003 报告 §2.1） | `gcos_mvp05_s2_test`（`DB_READONLY_MIGRATION_CHECK.json`） | 完全一致 | VERIFIED |
| 连接角色 / session_user | `gcos_test_admin` / `gcos_test_admin` | `gcos_test_admin` / `gcos_test_admin` | `gcos_test_admin` / `gcos_test_admin` | `gcos_test_admin`（只记录 current_user） | 管理角色一致；当前未记录 session_user | VERIFIED（库名与 current_user）/ INFERRED（session_user） |
| 主机 / 端口 | 容器 `127.0.0.1:55432 -> 5432/tcp` | 同左 | 同左 | Cart 任务配置目标为 `127.0.0.1:55432`（见 MIGRATION_VERIFICATION §1） | 记录一致；当前只读脚本未重新探测端口 | VERIFIED（记录）/ INFERRED（运行时） |
| 容器名 | `gcos-mvp05-s2-pg16-test` | `gcos-mvp05-s2-pg16-test` | `/gcos-mvp05-s2-pg16-test` | 当前任务禁止 Docker，未复核 | 历史报告一致；当前未验证 | VERIFIED（历史）/ NOT TESTED（当前） |
| 容器 ID | `7078212b61c2e4aad78d33ab6807ae6e3 / 3ce73236500b0b1680f06bec9edf6273（32+32 拼接）` | 同左 | 同左 | 当前任务未复核 | 历史多源一致；当前未验证 | VERIFIED（历史）/ NOT TESTED（当前） |
| 镜像 / Digest | `postgres:16.6` / `sha256:557fea...` | 同左 | 同左 | 当前未复核 | 历史一致 | VERIFIED（历史） |
| 数据卷 | `gcos-mvp05-s2-pg16-test-data` | 同左 | 同左 | 当前未复核 | 历史一致；当前未验证 | VERIFIED（历史）/ NOT TESTED（当前） |
| PostgreSQL 版本 | `16.6 (Debian 16.6-1.pgdg120+1)` | 同左 | 同左 | 同左 | 完全一致 | VERIFIED |
| 恢复状态 | 历史报告未逐项记录；后续报告记录 `pg_is_in_recovery=f` | 空库阶段 | `f` | `in_recovery=false` | 当前与后续一致 | VERIFIED（当前与后续） |
| 只读事务 | 历史 Migration 执行为写事务；执行后核验使用只读会话 | 执行前只读 | 执行前/后只读 | `transaction_read_only=true` | 当前为只读，符合本任务边界 | VERIFIED |
| 数据库 OID | 未见任何数值记录 | 未见任何数值记录 | 未见任何数值记录 | Cart 任务未记录；B 阶段当前只读核验记录 `oid=16385` | 当前 OID 已验证；历史 OID 无法确认 | VERIFIED（当前）/ UNKNOWN（历史） |
| 结构指纹 | 33 表 / 103 索引 / 191 约束 / 33 函数 / 9 触发器 / 21 RLS / 21 Policy | step14 为 31/92/168/33/9/19/19 | 002/003 报告为 33/103/191/33/9/21/21 | 仅确认 `cart`/`cart_item` 存在 | 历史 PASS 后指纹一致；当前完整指纹未复核 | VERIFIED（历史）/ UNKNOWN（当前） |
| Migration 控制表 | 库内 `gcos_migration%` 表数 0 | 0 | 仍不存在 | 三表全部 `null` | 一致缺失 | VERIFIED |

### 1.1 当前 OID 与部分当前结构补强

[VERIFIED] Credgen B 阶段只读核验于 `2026-12-01T03:09:45+0800` 记录当前库 `oid=16385`、`datname=gcos_mvp05_s2_test`、`owner=gcos_test_app`、`server_version_num=160006`、`inet_server_addr=172.17.0.2/32`。证据：`DATABASE_IDENTITY_REPORT.md` §2/§3、`DB_RAW_RESULTS_V3.json` Q01/Q02。

[VERIFIED] 同一只读核验 Q07 记录当前 `public.cart` 与 `public.cart_item` 的 `relrowsecurity=true` 且 `relforcerowsecurity=true`，与 0014 PASS 后的历史结构断言一致；但 Q07 不提供完整列、索引、约束、策略与 ACL 明细。

[VERIFIED] CART-T1 003 执行前 `BACKUP_TOC.stdout.txt` 包含 `public.cart` 与 `public.cart_item`，且全表无 `gcos_migration` 条目，进一步支持“控制表从未创建”的结构性证据。

## 2. 可确认与不可确认的边界

[VERIFIED] 可以确认：历史 PASS 执行与当前 Cart 只读核验都指向名为 `gcos_mvp05_s2_test` 的同一个逻辑数据库，使用相同的迁移管理员角色，PostgreSQL 版本一致，历史容器、端口、卷与镜像多源一致，且历史上 step16 后形成的结构指纹在后续报告中持续存在。

[INFERRED] 可以推断：在没有容器重建、卷删除、数据库重命名或快照回滚证据的前提下，历史执行目标与当前隔离库很可能是同一物理卷上的同一数据库。

[UNKNOWN] 不能确认：历史执行阶段未保存数值 OID（当前 OID 16385 仅证明当前态）；当前 Cart 任务未复核容器 ID 与卷；当前只读核验未读取列、索引、策略、权限和完整 catalog 计数。因此不能声称“历史 OID 级同一性已验证”或“当前结构已完全验证”。

## 3. 对裁决的影响

[VERIFIED] 身份证据足以支持“继续调查/只读复核”的合理性，但不足以单独放行 PostgreSQL 集成验收。

[INFERRED] 若创始人接受外部账本口径，最小补强是一次显式授权的只读当前结构复核；若创始人坚持 OID 级身份与库内账本，则必须先解决 OID 记录缺失与控制表设计口径问题，且不得在本任务中自行补建或重放。
