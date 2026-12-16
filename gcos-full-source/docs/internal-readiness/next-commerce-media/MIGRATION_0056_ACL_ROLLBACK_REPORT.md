# MIGRATION_0056_ACL_ROLLBACK_REPORT — 0056 Down 权限基线审计（任务书 3.2）

- 执行时间（UTC）：2026-12-16T01:46Z–01:48Z
- 隔离环境：容器 `gcos-phaseE-remediation-pg16`（PostgreSQL 16.6），scratch DB `gcos_acl_audit_001`（结束已 DROP），不连接生产，不写权威 Ledger。
- 脚本：`scripts/acl_0056_rollback_audit.sh`
- 日志：`docs/internal-readiness/next-commerce-media/evidence/security/acl_0056_rollback_audit.log`
- 结果：**PASS=30 FAIL=0**。

## 方法

1. 全新 scratch DB，按依赖顺序应用 0001..0055 共 57 个迁移文件（`0014a_` 归 0013 rank2、`quote_access_write.patch.sql` rank1，与既有验证范式一致）。
2. 使用 `aclexplode` 对 **public schema 实际 ACL 全量快照**（非 GRANT 文本推断）：
   - 关系（表/索引/序列/视图，含 `acldefault` 缺省展开）：`ACL|REL|<obj>|<grantor>|<grantee>|<priv>|<grantable>`
   - 函数（含参数签名与缺省 `acldefault('f')`）：`ACL|FN|...`
   - schema public（`nspacl`）：`ACL|SCH|...`
   - 列级 ACL（`attacl` 非空列）：`ACL|COL|...`
   - `gcos*` 角色属性：`ROLE|<name>|SUPER=..|BYPASSRLS=..|LOGIN=..`
3. 快照点：S0（0055 后）→ 0056 Up → S1 → 0056 Down → S2 → 0056 ReUp → S3。

## 结果

| 步骤 | 断言 | 结果 |
| --- | --- | --- |
| 0056 Up | rc=0；三表（`order_access`、`ops_dispute`、`ops_dispute_evidence`）RLS `true|true`（ENABLE+FORCE） | PASS |
| 0056 Up | resolver 函数 `gcos_order_access_resolve(text,character)` owner=`gcos_platform_definer_rls`，`gcos_app` 有 EXECUTE | PASS |
| 0056 Up | `gcos_app`：`order_access` SELECT/INSERT=true，UPDATE/DELETE=false | PASS |
| 0056 Up→S1 diff（相对 S0） | `gcos_app` 在 `order_access` 的 DELETE、UPDATE 被回收；`gcos_platform_definer_rls` 获 `order_access` SELECT；新增 resolver 两条 EXECUTE（gcos_app、owner） | 记录 |
| 0056 Down | rc=0；S0 == S2，**diff 行数 = 0** | PASS |
| 0056 Down | RLS 恢复为 `false|false`；`order_access` 策略数 0；resolver 已删除；`gcos_app` SELECT/INSERT 保留 | PASS |
| 0056 ReUp | rc=0；S1 == S3，**diff 行数 = 0**（幂等） | PASS |
| ReUp 业务路径（gcos_app） | 租户 A 见自身 1 行；租户 B 见 0 行；无 GUC 见 0 行（fail-closed）；resolver 返回租户 A；直接 UPDATE/DELETE 被拒 | PASS |

S0 中 `order_access` 对 `gcos_app` 的基线授权实际为 SELECT、INSERT、UPDATE、DELETE（`gcos_platform_definer_rls` 无任何授权）。0056 Down 的 `GRANT UPDATE, DELETE ON public.order_access TO gcos_app` 与 `REVOKE SELECT ... FROM gcos_platform_definer_rls` 精确还原该基线，**不是多余授权**。

## 结论

- 0056 Down **能够精确恢复** 0055 后的权限（ACL）与 RLS 状态：全量 `aclexplode` 快照 diff=0，三表 RLS、策略、函数、角色属性全部还原。
- 0056 Up/Down/ReUp 幂等且可回滚。
- **无需追加修复 Migration**，未修改任何历史 Migration（0001–0057 字节不变）。
- 残余说明：Down 仅还原对象/ACL/RLS 目录状态，不还原 0056 期间写入的业务数据（符合 Down 语义）；`ops_dispute` 表注释在 Down 中恢复为 0007 原始文本。
