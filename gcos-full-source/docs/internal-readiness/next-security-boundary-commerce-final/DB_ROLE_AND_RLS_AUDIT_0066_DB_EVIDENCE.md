# DB_ROLE_AND_RLS_AUDIT（0066 DB 侧证据 · db-lead）

> 目录说明：同目录下 `DB_ROLE_AND_RLS_AUDIT.md` 为 security-lead 的独立审计/回填文档，本文件是 **db-lead 提供的 0066 数据库侧实测证据**，不覆盖对方文件；security-lead 可在其审计中引用本文件。

- 任务：`GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001`（A 组）
- 环境：隔离 PG16 `gcos-phaseE-remediation-pg16`（PostgreSQL 16.6），scratch 库 `gcos_next66_verify_<pid>`（结束已 DROP）
- 脚本/日志：`scripts/next_0066_db_verify.sh` → `evidence/db/next_0066_db_verify.log`（RUN2：**PASS=108 / FAIL=0 / exit 0**；RUN1 留档 `…_RUN1_HARNESS_ASSERT_DEFECTS.log`）
- 证据等级：L1 = 隔离库实测；L2 = 源码/迁移行号

---

## 1. 角色与继承（实测）

| 项 | 0065 | 0066 |
|---|---|---|
| `gcos_platform_app` | 不存在（本任务新建） | `rolcanlogin=true, rolsuper=false, rolbypassrls=false, rolcreatedb=false, rolcreaterole=false, rolreplication=false` |
| `gcos_app` | `super=false bypassrls=false login=true inherit=true` | 不变 |
| `pg_auth_members`（两角色相关） | 0 | **0**（另两条 `gcos_*_platform_reader → *_platform_app` 为既有财务/退款读角色关系，未动） |
| `pg_has_role('gcos_app','gcos_platform_app','MEMBER')` | n/a | **false** |
| `pg_has_role('gcos_platform_app','gcos_app','MEMBER')` | n/a | **false** |
| `gcos_app` `SET ROLE gcos_platform_app` | 角色不存在 | **`permission denied`（SQLSTATE 42501）**；`SET LOCAL ROLE` 同样拒绝；会话仍为 `gcos_app` |
| 密码 | — | **SQL 内不设置**；隔离容器 trust 认证直接 `psql -U gcos_platform_app` 登录成功（`current_user=session_user=gcos_platform_app`）；生产/CI 用 `psql -v pw=… -c "ALTER ROLE gcos_platform_app PASSWORD :'pw';"` |

证据：`next_0066_db_verify.log` 的 `[2]`、`[S4]` 段。

---

## 2. 权限盘点（0066 后，实测）

### 2.1 `gcos_platform_app`
- schema：`public` USAGE=true，CREATE 不授。
- 表：**48 张平台表**获 S/I/U（复制 gcos_app 的位）：`ops_%`、`platform_%`、`media_%` 共 40 张 + `fee_snapshot`、`account_lifecycle`、`account_lifecycle_audit`、`mfa_recovery_request`、`reporting_metric_snapshot`、`file_security_event`、`provider_webhook_audit`、`order_access`；`ops_outbox_delivery_attempt` 额外 I/U。
- 全库 `DELETE = 0`、`TRUNCATE = 0`（`pg_class` OID 判定，实测）。
- 函数：可 EXECUTE 的函数数 ≤160（总 173；gcos_app 148）——即 PUBLIC 可执行的辅助/pgcrypto 函数 + 11 个平台运维函数的显式授权；对非平台业务表无表权限 → 越界写 `app_user` 实测 `permission denied`。
- 无成员关系、无对象所有权、NOSUPERUSER NOBYPASSRLS。

### 2.2 `gcos_app`（收紧）
- 函数 EXECUTE 回收 11 个（列表见 `ACL_AND_RLS_MATRIX.md` §3）：`gcos_ops_outbox_{claim,mark,claim_v2,claim_v3,renew_v3,complete_v3,fail_v3,dead_letter_v3,replay_v3}`、`gcos_file_scan_claim`、`gcos_platform_report_aggregates`；实测 `permission denied for function`。
- 表：`ops_outbox_delivery_attempt` 失去 INSERT/UPDATE（保留 SELECT）；DELETE 表数 **31 → 19**（收紧 12 张，无生产删除路径，清单见矩阵 §4）；`ops_outbox_entry` 保留 S/I（producer 路径）。
- `ops_audit_entry`：表权限未变（S/I），但 RLS 使其无法 INSERT/SELECT `actor_scope='PLATFORM'` 行。

---

## 3. RLS / 策略覆盖（实测，0065 → 0066）

| 指标 | 0065 | 0066 |
|---|---:|---:|
| `pg_policies`（public）总数 | 126 | **130**（+4 `ops_audit_entry`；37 条改写不增数） |
| 含 `app.platform_ops_scope` 的策略 | 35 | **0** |
| 含 `app.platform_context` 的策略 | 2 | **0** |
| 含 `app.platform_actor_id` 的策略 | 35 | **0** |
| 以 `current_user = 'gcos_platform_app'::name` 为平台分支的策略 | 0 | **39**（37 改写 + 2 `ops_audit_entry`） |
| RLS ENABLE+FORCE 的表/分区（public） | 122 | **123**（`ops_audit_entry` 加入） |
| 既无 RLS 也无 FORCE 的 public 关系 | 36 | **35**（`ops_audit_entry` 移出；其余为 documented 平台意图/无租户维度对象） |
| 仅 ENABLE 不 FORCE | 0 | 0 |

- 被改写的 37 条策略覆盖 36 张表（含 `mfa_recovery_request`、`reporting_metric_snapshot` 的 `platform_context` 分支，其余 35 条为 `platform_ops_scope` 分支；`file_security_event`、`ops_sla_event` 各有 SELECT/INSERT 两条）。
- `gcos_identity_platform_review_visible()` 由纯 GUC 改为 `current_user = 'gcos_platform_app'::name`（9 张 `identity_*` 表策略经它生效；S3 实测 gcos_app 伪造 `app.identity_platform_review` 后 `identity_case`=0）。
- `gcos_refund_platform_visible()`、`gcos_financial_platform_visible()` 未改：它们校验 `session_user` 是 `gcos_*_platform_reader` 成员 + GUC，gcos_app 非成员 → 不可伪造（属"以数据库角色成员为判据"的既有正确实现）。

---

## 4. SECURITY DEFINER 函数（受影响清单）

总数/owner 分布未变（117 个 SECDEF；owner 分布同上一轮盘点）。0066 触及 13 个 SECDEF：
- 函数体改写 1 个：`gcos_ops_outbox_replay_v3`（判据 `session_user = 'gcos_platform_app'`；actor GUC 仅审计）。
- EXECUTE 迁移 11 个（gcos_app → gcos_platform_app；含上面 replay_v3）。
- 另外 1 个非 SECDEF 函数体改写：`gcos_identity_platform_review_visible()`（SECURITY INVOKER）。
- 未触碰：`gcos_ops_outbox_complete_v2 / fail_v2 / replay(CHAR26)`（0061 已对 gcos_app 回收，且不授平台角色）；`gcos_platform_*` token 自认证函数（仍 gcos_app 可调）；`gcos_refund_*` / `gcos_financial_*` / `gcos_s1_owner` 等。

---

## 5. 行为探针实测（任务书 §2.4 场景，role 真实登录）

| 探针 | 原始结论（RUN2，全部 PASS） |
|---|---|
| S1 gcos_app 直读 | `ops_sla_instance`=0、`ops_dispute`=0、`ops_audit_entry(PLATFORM)`=0；`ops_sla_rule`=7（只读目录，设计） |
| S2 伪造 `SET LOCAL app.platform_ops_scope='1'` | `ops_sla_instance`=0、`ops_dispute`=0 |
| S3 伪造 scope + actor + platform_context + identity_platform_review | `ops_sla_instance`=0、PLATFORM 审计行=0、`identity_case`=0 |
| S4 `SET ROLE` / `SET LOCAL ROLE gcos_platform_app` | `permission denied` |
| S5 gcos_app 调 platform definer | `permission denied for function`（replay_v3/claim_v3/complete_v3/file_scan_claim/report_aggregates） |
| S6 gcos_platform_app 授权内 | `ops_sla_instance`=2（跨租户）、`ops_dispute`=1、PLATFORM audit=1、claim_v3=1、complete_v3=`SENT`、replay_v3（带 actor GUC）=`PENDING|0`、INSERT PLATFORM audit=1 |
| S7 gcos_platform_app 越界 | 写 `app_user`、删 `ops_sla_instance`、改/删 `ops_audit_entry` 全部 `permission denied`；调 v2 函数=false；非 gcos_app 成员=false |
| S10 并发两连接 | gcos_app（伪造 GUC、持锁 1s）=0 行；gcos_platform_app 同时=2 行；无身份串用 |
| S11 回滚/复用 | 平台角色 ROLLBACK 后仍 2 行（按角色）；gcos_app 0 行；gcos_app 租户 GUC `in_tx=1 → reuse=0`；平台角色带 tenant GUC `2 → 2` |
| S12 审计可追溯 | replay 审计行 `actor_id=ops-real-9 / actor_role=PLATFORM_OWNER / request_id=req-replay-66 / action=OUTBOX_REPLAY / target=OB2 / result=REPLAY / created_at 非空`；PLATFORM 行 gcos_app 不可见（0）；无 actor GUC → `OPS_OUTBOX_REPLAY_INVALID`（22023） |
| Audit 边界 | gcos_app INSERT `actor_scope='PLATFORM'` → RLS 拒（行未落库）；gcos_app INSERT `MERCHANT` 成功；UPDATE/DELETE → `permission denied`；2 条 `USING false` 策略存在 |

Down/ReUp：`ACL diff=0`、策略文本 `diff=0`、ReUp 幂等、0056 Down 在 0066 存在下 rc=0（详见 `MIGRATION_0056_0066_REPORT.md` §3–§4）。

---

## 6. 残留风险 / 不在 0066 范围（如实列出）

1. **平台控制台 token 自认证函数仍对 gcos_app 可执行**（dashboard/merchants/orders/stores/products/merchant_detail/audit_list/merchant_review_*/set_tenant_status、refund_platform_get_v2/list_v2、financial_platform_list_events/journals）：它们以 `p_token_hash` 平台会话令牌做函数内授权、不依赖 GUC，不构成"商户凭据直接越权"；但若 gcos_app 凭据泄露且攻击者拿到有效平台令牌则可调用。全量切换（回收 gcos_app EXECUTE → 只授 gcos_platform_app）建议随后续 0067 + backend 路由切换完成。
2. **`ops_sla_rule` 只读目录**：`ops_sla_rule_read USING(true)` 使 gcos_app 可读 7 条规则（0058 设计；无敏感数据）；写已收敛到平台角色。
3. **SECURITY DEFINER owner 为超级用户 `migadmin` 的 16 个函数**（含 outbox v3、file_scan_claim、platform_report_aggregates）：函数内不经过 RLS，靠函数体自身校验与 EXECUTE 授权；0066 把它们的调用面收敛到 gcos_platform_app（file_scan_claim 仍无调用者身份校验，但仅平台角色可执行）。
4. **无 RLS 的 35 个关系**（`app_user`、`app_session`、`buyer_*`、`mfa_*`、`*_token`、`ops_outbox_entry`、`ops_outbox_delivery_attempt`、`platform_*` 等）隔离依赖 SQL 谓词与权限，不在 0066 范围。
5. **财务/退款 16 张表的平台分支**仍经 `gcos_financial_platform_visible()` / `gcos_refund_platform_visible()`（GUC + session_user 角色成员）：gcos_app 不是 `gcos_*_platform_reader` 成员，不可伪造；但该两函数依赖 `session_user` 而非登录角色=平台角色，若 D-001 要求统一判据可另起迁移。
6. **共享集群 Down 无法删角色对象**：其它库（`gcos_lead_0066` 等，旧草稿产生的 333+ 授权）仍持有 → Down 以 NOTICE 保留角色对象、本库零权限；单库部署正常 DROP。
7. **0056–0060 被 Down/ReUp 会重建 GUC 分支**：冻结文件不改；重放后必须再跑 0066 Up（已验证幂等，0 GUC 策略恢复）。
