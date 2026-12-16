# PG16_MIGRATION_VERIFICATION_REPORT — 隔离 PG16 迁移验证（任务书 15.3）

环境：Docker 容器 `gcos-phaseE-remediation-pg16`（PostgreSQL 16.6，本地隔离），superuser `migadmin`，应用角色 `gcos_app`（NOSUPERUSER NOBYPASSRLS LOGIN）。全部使用 scratch 数据库，结束即 `DROP DATABASE`；不连接生产，不写权威 V2 Ledger。

| 脚本 | 范围 | 结果 | 日志 |
| --- | --- | --- | --- |
| `scripts/acl_0056_rollback_audit.sh` | 0001..0055 → 0056 Up → Down → ReUp；aclexplode 全量 ACL 快照 | **30 PASS / 0 FAIL**；S0==S2 diff=0，S1==S3 diff=0；RLS/策略/函数/业务路径复验 | `evidence/security/acl_0056_rollback_audit.log` |
| `scripts/next_0058_0059_db_verify.sh` | 0001..0057 → 0057 矩阵 → 0058 Up/行为/Down/ReUp → 0059 Up/行为/Down/ReUp；ACL 快照对比 | **113 PASS / 0 FAIL** | `evidence/security/next_0058_0059_verify.log` |
| `scripts/media_0060_db_verify.sh` | 0001..0059 → 0060 Up/目录/RLS/ACL/双租户 → Down/快照对比 → ReUp | **54 PASS / 0 FAIL** | `evidence/security/media_0060_verify.log` |
| `scripts/unified_0056_0057_db_verify.sh`（上一包，保留） | 0001..0057 全量 86 项 | 上一包 86/0；本轮未改动脚本/迁移，3.2/3.3 已用新脚本独立复核 | `docs/internal-readiness/unified-aftersales-security-media/evidence/db/unified_0056_0057_verify.log` |

## 新增 Migration 核验结论

| Migration | Up | Down（含 ACL 快照对比） | ReUp | 幂等 | RLS（ENABLE+FORCE） | 授权 | 双租户/无 GUC/单 GUC/双 GUC |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0058 outbox v2 + SLA | PASS | PASS（diff=0 vs 0057 后） | PASS | PASS | 3 表 | rule: SELECT/INSERT/UPDATE；event: SELECT/INSERT；instance: 无 DELETE；函数仅 gcos_app EXECUTE | PASS |
| 0059 file security | PASS | PASS（diff=0 vs 0058 后） | PASS | PASS | `file_security_event` | SELECT/INSERT only；claim 函数 EXECUTE | PASS |
| 0060 media core | PASS | PASS（diff=0 vs 0059 后） | PASS | PASS | 15 表全部 ENABLE+FORCE（14 租户表 + provider） | 11 mutable 表 SELECT/INSERT/UPDATE 无 DELETE；3 append-only 表 SELECT/INSERT；provider 仅 SELECT；全表无 DELETE/TRUNCATE | PASS |

- 迁移顺序：按编号 0001..0060（`0014a_` 归 0013 rank2、`quote_access_write.patch.sql` rank1）；全部 0 失败。
- `gcos_app` 属性在全部快照中保持 NOSUPERUSER NOBYPASSRLS；`gcos_platform_definer_rls` 为唯一额外 BYPASSRLS 角色（NOLOGIN）。
- 历史 Migration 0001–0057 字节未改动；未注册权威 Ledger（Phase B 未授权，见 `MIGRATION_LEDGER_STATUS.md`）。
- 隔离 PG16 通过 ≠ 生产数据库验证。
