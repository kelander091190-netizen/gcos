# Credgen 前置条件矩阵

状态只允许 `PASS / FAIL / UNKNOWN / NOT TESTED`。UNKNOWN 不得写成 PASS。

| ID | 项目 | 状态 | 当前证据 |
|---|---|---|---|
| B-A1 | Python 3.12.10 | PASS | 隔离 venv 输出 `3.12.10`；base 解释器未修改 |
| B-A2 | psycopg2-binary 2.9.13 | PASS | `psycopg2.__version__=2.9.13 (dt dec pq3 ext lo64)` |
| B-A3 | libpq 与 A 阶段一致 | PASS | runtime int 180004 → 18.4；DLL file/product version 18.4/18.4 |
| B-A4 | A 阶段 SHA/报告引用 | PASS | A 阶段交付清单 16/16 MATCH |
| B-B1 | 当前数据库身份明确 | PASS | `current_database=gcos_mvp05_s2_test`，OID 16385 |
| B-B2 | 确认为隔离测试库 | PASS | 127.0.0.1:55432 → 172.17.0.2:5432；库名/owner/版本与冻结隔离环境一致 |
| B-B3 | 不存在生产误连接 | PASS | 未连生产名/云端地址；目标由任务书与冻结常量共同确认 |
| B-B4 | 当前角色身份明确 | PASS | `current_user=session_user=gcos_test_admin` |
| B-C1 | 只读事务属性 | PASS | `transaction_read_only=true`；启动即强制 |
| B-C2 | SSL 状态证据 | PASS | `ssl=off`；`pg_stat_ssl.ssl=false`；本地隔离非 TLS 路径 |
| B-C3 | 连接身份/服务器信息与配置对应 | PASS | host/port/db/user/application_name 均可审计 |
| B-C4 | 无秘密泄漏 | PASS | 口令仅用于 connect 参数；报告未输出值、DSN 或 verifier |
| B-D1 | gcos_app 角色属性 | PASS | canlogin=true, super=false, bypassrls=false, connlimit=-1, validuntil=NULL |
| B-D2 | 数据库权限 | PASS | CONNECT/TEMPORARY/public USAGE 均 true |
| B-D3 | RLS/FORCE RLS | PASS | 13 张必需表 ENABLE+FORCE；公开索引表无 RLS |
| B-D4 | 角色成员关系 | PASS | 0 行；无 Owner 成员关系 |
| B-D5 | 未查询 verifier | PASS | 未访问 `pg_authid` / rolpassword / SCRAM verifier |
| B-E1 | R-43 pg_hba SCRAM | PASS | 当前客户端 172.17.0.1 首条匹配规则为行 128 scram-sha-256 |
| B-E2 | R-44 连接额度 | PASS | rolconnlimit=-1；current_connections=0；至少 1 空余 |
| B-E3 | 4d/U-23 直连拓扑 | PASS | application_name 回显；server 172.17.0.2:5432；PostgreSQL 16.6；非池化端口 |
| B-E4 | 7g repr(conn) 风险边界 | PASS | 静态源码与历史审计显示输出路径无 repr(conn)；本轮未做真实 repr 探针 |
| B-E5 | SEC-14 异常边界 | PASS | 静态 grep 无禁止输出；离线 sentinel 探针仅输出安全 pgcode 28000 |
| B-E6 | D-21 psycopg2 参数传递 | PASS | production_adapter 使用关键字参数；无 DSN/命令行口令 |
| B-E7 | D-21 运行时四元组与应用角色一致性 | UNKNOWN | B 按设计使用 gcos_test_admin；gcos_app 精确 host/port/dbname/user/sslmode 需 C 阶段验证 |
| B-E8 | D-22 人工恢复边界 | PASS | 冻结源码与决策证据一致；未执行自动恢复 |
| B-E9 | D-23 advisory lock 设计与目标 DB/key | PASS | 固定库 `gcos_mvp05_s2_test`、Key `5135035219162842436` 在源码中；本轮未取锁 |
| B-E10 | D-24 双重独立认证批准 | PASS | 决策登记为 FOUNDER APPROVED；本轮未执行真实认证 |
| B-E11 | DL-01 冻结一致性 | PASS | 冻结基线 3/3 MATCH |
| B-E12 | 连接安全与关闭 | PASS | 两次连接均 rollback+close；无长期会话 |

## 汇总

```text
PASS=17
FAIL=0
UNKNOWN=1
NOT TESTED=0
FINAL=B PARTIAL
```

唯一 UNKNOWN 不因历史报告或静态证据降级/升级；C 阶段必须另行授权。
