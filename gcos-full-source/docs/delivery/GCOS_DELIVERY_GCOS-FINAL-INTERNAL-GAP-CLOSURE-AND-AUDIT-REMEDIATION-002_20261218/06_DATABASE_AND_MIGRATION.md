# 06_DATABASE_AND_MIGRATION — 数据库与迁移

## 1. 本轮迁移动作

**未写、未执行任何新迁移。** 特别是：

- 未写 0067 / 0068；
- 未执行 Up/Down；
- 未连接生产数据库；
- 未修改权威 migration Ledger；
- 未启动 Ledger 阶段 B（状态仍为 `PHASE B: NOT AUTHORIZED`）。

## 2. 隔离 PG16 验证（已执行）

- 容器：`gcos-phaseE-remediation-pg16`（127.0.0.1:55435），scratch DB 自动生成并在结束时 drop。
- 脚本：`scripts/next_0066_db_verify.sh`
- 结果：**PASS=108 / FAIL=0**，END_UTC `2026-12-18T03:01:29Z`。
- 覆盖：
  - 0066 Up / Down / ReUp 幂等（ACL 与 policy snapshot diff=0）；
  - 角色判据 RLS（39 条 role-based，0 条 platform GUC）；
  - 平台函数 EXECUTE 回收与 `gcos_app` 越权调用 42501；
  - `ops_audit_entry` ENABLE+FORCE RLS 与伪造 PLATFORM 审计行拒绝；
  - 并发连接身份隔离、角色/连接复用无残留；
  - 0056 Down 在 0066 存在时仍可工作，ReUp 后需重新应用 0066（已知顺序约束）。
- 证据：`/e/tmp/gcos_0066_verify_002.log`，并写入 `docs/internal-readiness/next-security-boundary-commerce-final/evidence/db/`。

## 3. 仍需 ChatGPT 决策的数据库项（保持原状态）

| 项 | 当前状态 | 说明 |
|---|---|---|
| 0067（14 个 token 自认证平台函数） | BLOCKED_AUTH | 未授权，不写迁移 |
| 0068 | BLOCKED_AUTH | 未授权，不写迁移 |
| 16 个 migadmin-owned SECURITY DEFINER | OPEN | 需决策归属/权限收敛 |
| 35 张无 RLS 表 | OPEN | 需分类决策，不擅自加策略 |
| 19 张可 DELETE 表 | OPEN | 需最小权限决策 |
| 2 条历史 `USING(true)` 读策略 | OPEN | 需收紧范围决策 |
| `gcos_reconciliation_case_list_v2` 残余 | OPEN | 需决策 |
| Step-up Ticket 跨实例持久化 | OPEN（DEC-04/05） | 本轮只给决策证据，不改存储语义 |
| 账户关闭删除范围 / 法务保留期 | OPEN（DEC-06） | 服务保持 never deletes data |

## 4. 迁移顺序约束（沿用）

`0014a_*` rank=2、`*quote_access_write.patch*` rank=1；否则 3 个 UP FAIL。本轮未触发该问题。

## 5. 结论

数据库层面本轮只有**隔离验证**，没有生产变更。隔离验证 PASS 不代表生产 Migration 已授权或已执行。
