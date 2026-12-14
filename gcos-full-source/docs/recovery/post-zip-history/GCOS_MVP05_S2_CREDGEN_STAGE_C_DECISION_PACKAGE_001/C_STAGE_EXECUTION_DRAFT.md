# C 阶段执行草案 — E13 应用角色独立认证

> [VERIFIED] 本文件是 `DRAFT — NOT AUTHORIZED`。它不是授权书，不构成执行许可。当前任务未连接 PostgreSQL、未执行 SQL、未读取真实凭证、未执行 T-08。

- 拟任务编号：`GCOS-MVP05-S2-CREDGEN-STAGE-C-E13-EXECUTION`（待创始人批准）
- 前置状态：`B PARTIAL` / `E13 UNKNOWN`
- 结论标签：`VERIFIED` / `INFERRED` / `UNKNOWN` / `NOT TESTED`

## 1. 目标

[INFERRED] 在创始人显式授权后，仅用一次 `gcos_app` 独立认证和五项配置一致性证据关闭 E13；不执行 T-08、不发布凭证、不写数据库、不取 advisory lock。

## 2. 授权前门禁

| 门禁 | 条件 | 不满足时 | 状态 |
|---|---|---|---|
| G0 | 创始人批准 C 阶段，并明示是否接受一次额外凭证暴露 | STOP：`C_NOT_AUTHORIZED` | UNKNOWN |
| G1 | 冻结基线、Credgen 源码、B 阶段清单重算 MATCH | STOP：`BASELINE_MISMATCH` | VERIFIED（本轮）/ UNKNOWN（实施时） |
| G2 | 不执行 D-21～D-24、DL-01 修改 | STOP：`FROZEN_FILE_CHANGE` | VERIFIED |
| G3 | 不执行 Docker、Compose、服务重启 | STOP：`FORBIDDEN_OPERATION_STOP` | VERIFIED |

## 3. 输入

| 输入 | 允许内容 | 禁止内容 | 状态 |
|---|---|---|---|
| 应用实际配置 | host、port、dbname、user、sslmode 的非秘密字段及其来源路径 | 口令值、DSN 全文中的 userinfo、verifier | INFERRED |
| 凭证 | 现有 D-21 Option A 已批准的运行时凭证路径，仅在授权后由实施进程读取到内存 | 打印、复制、落新文件、读取 `pg_authid`/verifier | INFERRED |
| B 阶段证据 | FINAL_REPORT、矩阵、QUERY_AUDIT、CONNECTION_SECURITY_REPORT | 把 B 管理连接当作应用认证 | VERIFIED |

## 4. 最小操作步骤（草案）

[INFERRED] 以下步骤仅在授权后执行；当前状态全部 `NOT TESTED`。

1. **只读采集配置**  
   从应用实际部署配置来源读取 host、port、dbname、user、sslmode。记录来源路径与字段值中的非秘密部分。若 `sslmode` 来自 URL query，则记录 query 参数名与值；若来自 `PGSSLMODE` 或等效配置，则记录变量名与值；若多源冲突，认证前 STOP。

2. **逐字比较**  
   将五项与 C 计划逐字比较：host 字符串、port 数字、dbname、user、sslmode。dbname 必须为 `gcos_mvp05_s2_test`，user 必须为 `gcos_app`。任一不一致 → `CONFIG_MISMATCH` 并 STOP，认证次数仍为 0。

3. **一次认证**  
   使用隔离 Python 3.12.10 / psycopg2 2.9.13，通过 `psycopg2.connect(host=..., port=..., dbname=..., user=..., password=..., sslmode=..., application_name=...)` 关键字参数建立直连。连接启动使用只读保护参数。此步骤最多执行一次；禁止 fallback 到管理员角色、另一库、另一 host/port。

4. **运行态断言**  
   只读执行最小 SELECT，断言 `current_user = gcos_app`、`current_database = gcos_mvp05_s2_test`、`is_direct = true`、`uses_pool = false`、只读事务属性为 true。禁止 SET、RESET、DDL、DML、advisory lock。

5. **关闭与输出**  
   在 `finally` 中 close 连接。标准输出只允许如下字段：
   ```json
   {"auth_ok": true, "pgcode": "00000", "current_user": "gcos_app", "transaction_read_only": true, "config_match": {"host": true, "port": true, "dbname": true, "user": true, "sslmode": true}}
   ```
   失败时只输出规范化 `pgcode` 与停止码；禁止 `str(exc)`、`exc.pgerror`、`repr(conn)`、`conn.info.password`、traceback、DSN、口令长度或任何前缀/哈希。

6. **证据固化**  
   生成配置比较记录、认证输出、连接关闭断言、命令审计、秘密扫描结果与文件 SHA 清单。证据中只保留非秘密字段和布尔比较结果。

## 5. 停止与重试规则

| 场景 | 停止码 | 认证尝试计数 | 是否允许本轮重试 | 状态 |
|---|---|---|---|---|
| 无授权 | `C_NOT_AUTHORIZED` | 0 | 否 | VERIFIED |
| 基线漂移 | `BASELINE_MISMATCH` | 0 | 否 | INFERRED |
| 配置来源缺失/冲突 | `CONFIG_SOURCE_CONFLICT` | 0 | 否 | INFERRED |
| 五项不一致（认证前发现） | `CONFIG_MISMATCH` | 0 | 否 | INFERRED |
| 认证成功但后发现不一致 | `CONFIG_MISMATCH_AFTER_AUTH` | 1 | 否；E13 不关闭 | INFERRED |
| 认证失败 `28P01` / `28000` | `AUTH_FAIL_STOP` | 1 | 否 | INFERRED |
| 连接异常/超时 `08006` 等 | `CONNECTION_ABNORMAL_STOP` | 1 | 否 | INFERRED |
| 连接额度 `53300` | `CONN_LIMIT_STOP` | 1 | 否 | INFERRED |
| 出现秘密输出 | `SEC14_OUTPUT_STOP` | 当前计数 | 否，按安全事件处理 | VERIFIED |
| 出现写/DDL/lock/publish/T08 | `FORBIDDEN_OPERATION_STOP` | 当前计数 | 否 | VERIFIED |

[INFERRED] 同一授权与同一 op 内认证重试次数固定为 0。再次尝试必须重新取得创始人授权、创建新 op、重新采集配置并重新做基线门禁。

## 6. 明确禁止

[VERIFIED] 禁止连接生产或云端数据库；禁止切换到 `gcos_test_admin` 作为 fallback；禁止执行 SQL 写操作、DDL、GRANT/REVOKE、ALTER ROLE；禁止获取或释放 advisory lock；禁止 `pg_terminate_backend` / `pg_cancel_backend`；禁止 rotate、publish、resume、credential sync；禁止 T-08；禁止 Docker、Compose、服务重启；禁止读取或输出 verifier；禁止修改 D-21～D-24、DL-01 与应用源码。

## 7. 验收判定

| 判定 | 条件 | 状态 |
|---|---|---|
| E13 CLOSED | C-01～C-12 全部成立，且五项配置一致、一次真实 `gcos_app` 认证成功、无秘密输出、无禁止操作 | INFERRED |
| E13 NOT CLOSED | 任一条件不成立，尤其认证成功但配置不一致 | INFERRED |
| B STATUS | 本阶段不改变 B PARTIAL | VERIFIED |
| T08 STATUS | 仍未执行，仍需独立授权 | VERIFIED |
| PUBLISH STATUS | 仍未执行 | VERIFIED |

## 8. 草案完成声明

```text
[VERIFIED] C_STAGE_EXECUTION_DRAFT_STATUS: DRAFT — NOT AUTHORIZED
[VERIFIED] PostgreSQL connection in this package: NOT PERFORMED
[VERIFIED] gcos_app authentication in this package: NOT PERFORMED
[VERIFIED] T-08 in this package: NOT EXECUTED
[VERIFIED] Credential publish in this package: NOT EXECUTED
```
