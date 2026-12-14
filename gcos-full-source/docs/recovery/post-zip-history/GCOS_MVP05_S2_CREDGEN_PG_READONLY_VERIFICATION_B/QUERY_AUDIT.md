# 查询审计

- 第一次尝试：`2026-12-01T03:09:01+08:00`，Q01～Q04 完成，Q05 因脚本列名错误失败；事务回滚、连接关闭。
- 第二次尝试：`2026-12-01T03:09:45+08:00`，Q01～Q10 全部完成；事务回滚、连接关闭。
- 所有 SQL 均为明确 SELECT；未执行 SET、RESET、advisory lock、写操作、DDL 或状态改变函数。
- SQL 全文与原始结果保存在 `DB_READONLY_QUERY.py` 与 `DB_RAW_RESULTS_V3.json`；SQL SHA 以 32/32 分段形式登记在原始结果中。V2 为规范化前迭代文件，保留但不再作为最终证据引用。

| ID | 目的 | 结果摘要 | 状态 |
|---|---|---|---|
| Q01 | 数据库身份、版本、恢复状态、地址、application_name、只读属性、SSL 设置 | 1 行；`gcos_test_admin` / `gcos_mvp05_s2_test` / 16.6 / 160006 / in_recovery=false / readonly=true / ssl=off | PASS |
| Q02 | 目标库存在性、owner、允许连接、连接限制 | 1 行；OID 16385；owner `gcos_test_app`；datallowconn=true；datconnlimit=-1 | PASS |
| Q03 | gcos_app 非秘密角色属性 | 1 行；canlogin=true，super=false，bypassrls=false，connlimit=-1，validuntil=NULL | PASS |
| Q04 | gcos_app 库与 schema 权限 | 1 行；CONNECT/TEMPORARY/public USAGE 均 true | PASS |
| Q05 | pg_hba 规则解析 | 7 行；解析无 error；当前 172.17.0.1 首条匹配行为 128 scram-sha-256 | PASS（修正后） |
| Q06 | gcos_app 连接额度 | 1 行；rolconnlimit=-1；current_connections=0；has_at_least_one_free=true | PASS |
| Q07 | public schema 表 RLS/FORCE 状态 | 33 行；13 张必需表 ENABLE+FORCE；公开索引表无 RLS | PASS |
| Q08 | GCOS 相关角色成员关系 | 0 行；无 Owner 成员关系 | PASS |
| Q09 | gcos_app 表级授权摘要 | 96 行；public_website_index 仅 SELECT；public_store_index DML 为既有设计允许 | PASS |
| Q10 | 当前 backend SSL 状态 | 1 行；ssl=false | PASS |

## 异常记录

```text
ATTEMPT: 1
QUERY: Q05
PGCODE_ONLY: 42703
EXCEPTION_CLASS: UndefinedColumn
EXCEPTION_TEXT_PRINTED: NO
CAUSE: 审计脚本列名写错，使用了 "user"，实际视图列名为 user_name
ACTION: rollback → close → 诊断视图列名 → 修正 SQL → 新建连接重跑
```

未对异常进行重试不同账号、未切换数据库、未修改权限、未修改配置。

## 禁止项复核

```text
INSERT/UPDATE/DELETE/MERGE: NOT EXECUTED
DDL: NOT EXECUTED
GRANT/REVOKE/ALTER ROLE: NOT EXECUTED
advisory lock: NOT ACQUIRED
pg_terminate_backend / pg_cancel_backend: NOT CALLED
sequence/state-changing function: NOT CALLED
credential rotate/publish/resume/T-08: NOT EXECUTED
```
