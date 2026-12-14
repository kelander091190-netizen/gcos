# C 阶段风险登记册

- 任务：`GCOS-MVP05-S2-CREDGEN-STAGE-C-DECISION-PACKAGE-001`
- 性质：`READ-ONLY DECISION PACKAGE PREPARATION`
- 结论标签：`VERIFIED` / `INFERRED` / `UNKNOWN` / `NOT TESTED`

[VERIFIED] 本登记册只评估 C 阶段草案风险；没有执行认证、SQL、T-08、发布、resume、advisory lock 或写操作。

## 1. 风险表

| ID | 风险 | 影响 | 触发条件 | 控制 | 残余风险 | 状态 |
|---|---|---|---|---|---|---|
| R-C01 | 凭证进程内存与 OS 残留暴露 | 中 | 使用 D-21 Option A 进行一次认证 | 不输出秘密；不经 DSN；不读 verifier；会话立即 close | D-21 已接受的 R-42-A 仍存在；C 新增一次暴露事件 | VERIFIED（已接受）/ INFERRED（增量） |
| R-C02 | 认证次数增加 | 中 | C 单独执行 `gcos_app` 认证 | 明确这不是 rotate 流程，不调用 T-08；由创始人单独授权 | 若创始人未明确计数口径，可能误以为 D-24 已覆盖 | INFERRED |
| R-C03 | 五项配置漂移 | 高 | 应用实际配置与 C 计划不一致 | 认证前逐字比较五项；认证后成功也算 CONFIG_MISMATCH | 配置源不唯一时无法关闭 E13 | INFERRED |
| R-C04 | sslmode 误用 | 高 | 把 B 的 `prefer` 或测试中的 `disable` 当成应用实际值 | 只从应用实际客户端配置提取；服务器 ssl 状态不作为证据 | 当前实际值 UNKNOWN | VERIFIED（冲突存在）/ UNKNOWN（值） |
| R-C05 | 异常文本泄露 | 高 | 输出 `str(exc)`、traceback、`repr(conn)` 或连接对象属性 | 只输出规范化 pgcode；SEC-14 静态审查；输出秘密扫描 | 依赖实施纪律和输出扫描 | VERIFIED（要求）/ NOT TESTED（实施） |
| R-C06 | 误触写操作或权限变化 | 高 | 执行 DDL/DML/GRANT/ALTER/SET 或状态改变函数 | 只读启动参数；SQL 白名单；禁止 lock 与高权操作 | 若应用配置非只读，必须用会话级只读保护 | INFERRED |
| R-C07 | 误执行 T-08 或发布链路 | 高 | 调用 `run_t08`、publish、rotate、resume、credential sync | 命令边界固定；C 草案明文禁止 | 需要实施期命令审计 | VERIFIED |
| R-C08 | Docker/Compose/服务重启 | 高 | 为“让配置生效”而重启环境 | 草案禁止；环境变化即 STOP | 无 | VERIFIED |
| R-C09 | 把静态证据误写成运行态证据 | 中 | 用源码常量、角色属性或 pg_hba 解析关闭 E13 | 验收矩阵 C-13/C-14 明确禁止替代 | 需审阅者遵守状态分层 | VERIFIED |
| R-C10 | 错误数据库/角色 fallback | 高 | 认证失败后改用 `gcos_test_admin`、另一库或另一主机 | 重试次数 0；禁止 fallback；五项比较失败即 STOP | 无自动缓解，依赖门禁 | INFERRED |
| R-C11 | 证据包无口令但仍含敏感元数据 | 中 | 输出 host/port/db/user 或 pgcode 组合被误判 | 仅记录非秘密字段与布尔比较；输出秘密扫描 | 低 | INFERRED |
| R-C12 | 审计日志追加失败导致证据不完整 | 低 | 与既有备份收尾相同的文件占用问题 | 如实标注 `BACKUP DATA VERIFICATION PASS — AUDIT LOG APPEND INCOMPLETE` 类状态；不重试、不改账本 | 不影响 C 认证本身 | VERIFIED（历史模式） |

## 2. 与 D-21～D-24 / DL-01 的关系

| 项 | 结论 | 状态 |
|---|---|---|
| D-21 Option A | C 草案沿用 `psycopg2.connect(password=...)` 的已批准投递方式，不新增落盘口令类别 | VERIFIED |
| D-21 SEC-14 | C 草案将输出限制为 pgcode 与布尔结果，禁止秘密/异常文本 | VERIFIED（草案）/ NOT TESTED（实施） |
| D-22 | C 草案不调用 `resume`，不进入任何崩溃续做路径 | VERIFIED |
| D-23 | C 草案不获取 advisory lock，不测试锁语义 | VERIFIED |
| D-24 | C 草案不执行 T-08；两次认证安排保持不变 | VERIFIED |
| DL-01 | C 草案只读引用冻结决策包与顺序规格，不修改任何冻结文件 | VERIFIED |

## 3. 风险结论

```text
[VERIFIED] C 阶段草案不要求新增数据库权限。
[VERIFIED] C 阶段草案不要求修改应用源码、环境变量、数据库角色或权限。
[VERIFIED] C 阶段草案不要求 Docker、Compose 或服务重启。
[INFERRED] C 阶段唯一新增暴露是一次独立授权的 gcos_app 认证；是否计入 D-24 认证预算必须由创始人明示。
[UNKNOWN] 应用实际 host/port/dbname/user/sslmode 的部署值尚未在 C 中确认。
[NOT TESTED] 所有真实认证、写操作、T-08、发布、resume、advisory lock 均未执行。
```
