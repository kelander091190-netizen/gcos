# credgen 后续环境验证任务

任务编号：`GCOS-MVP05-S2-CREDGEN-SOURCE-IMPLEMENTATION-001` 的配套环境规划

性质：规划。本文不授予数据库连接、认证、写入或凭证同步权限。

## 1. 前置状态

- 21 个源码关闭项已通过离线 Fake Adapter 测试。
- 2 个 UNKNOWN 仍为 `NOT TESTED`：4d/U-23、7g。
- 本机 `psycopg2_present=False`，真实 psycopg2 adapter 未执行。
- R-43、R-44 未做运行环境验证。

## 2. 任务清单

| 任务 | 名称 | 目标 | 关闭项 | 禁止 |
|---|---|---|---|---|
| E1 | 隔离环境安装 psycopg2 并实现真实 adapter | 使 `psycopg2.connect(password=...)` 路径可在受控环境调用 | 真实 adapter 路径 | 不得生成真实口令 |
| E2 | R-43 验证 | 只读检查 pg_hba 允许 credgen 主机以 SCRAM 登录 ROLE-A 并连接 `gcos_mvp05_s2_test` | R-43 | 不得修改 pg_hba |
| E3 | R-44 验证 | 只读查询 ROLE-A `CONNECTION LIMIT` 与当前连接数，证明至少 1 空闲 | R-44 | 不得 ALTER ROLE |
| E4 | 4d/U-23 验证 | 证明 L2 为直连、无 pgbouncer/事务级池代理路径，`application_name='gcos-credgen'` 可审计 | 4d/U-23 | 不得使用连接池 |
| E5 | 7g 验证 | 在 psycopg2 可用后检查 `repr(conn)` 实际输出，SEC-04 静态规则继续生效 | 7g | 不得输出连接参数 |
| E6 | T-08 独立进程环境验证 | 用真实 adapter 验证发布后独立进程认证与两次认证计数 | 7j 环境侧 | 不得由 credgen 内部调用 |
| E7 | 环境证据汇总 | 汇总 E1～E6 证据、重新 SHA、独立复核 | 全部环境项 | 不得把离线通过冒充环境通过 |

## 3. 最短顺序

```text
E1 → E2 → E3 → E4 → E5 → E6 → E7
```

E2/E3 可在 E1 后并行；E4/E5 依赖 E1；E6 依赖 E1、E2、E3；E7 最后。

## 4. 验收门槛

- E1：psycopg2 版本与真实 adapter 路径记录完整；未使用真实口令。
- E2/E3：只读证据证明路径和额度；无写 SQL。
- E4：连接来源、进程与配置项证明无池；会话锁语义在目标环境成立。
- E5：`repr(conn)` 输出经安全判定；SEC-04 静态扫描仍零命中。
- E6：counter 记录 `precheck` / `t08` 各一次；T-08 由独立进程执行。
- E7：所有环境证据重算 SHA，离线代码 SHA 不变，独立复核。

## 5. 停止边界

未获得下一项明确授权前，不得执行 E1～E7 中任何一项。
