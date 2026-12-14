# PostgreSQL 当前状态只读核验任务书（专项 B）

- 任务编号建议：`GCOS-MVP05-S2-CREDGEN-PG-STATE-READONLY-VERIFY-001`
- 任务性质：**FOUNDER-AUTHORIZED READ-ONLY DATABASE VERIFICATION**
- 前置条件：专项 A（隔离 Python 环境与 psycopg2）已完成并登记 PASS
- 本轮状态：**PLAN ONLY — NOT EXECUTED**
- 目标：关闭 R-43、R-44、4d/U-23、D-21 四元组、SSL 模式、SEC-14 运行时边界中的当前环境 UNKNOWN。

---

## §1 硬边界

### 1.1 允许

- 使用专项 A 建立的隔离 Python 环境或既有只读 `psql` 客户端；
- 通过受控凭证源建立**只读连接**，但不得打印口令、DSN、verifier 或连接对象秘密表示；
- 执行本文 §3 逐条列出的 `SELECT` / `SHOW` / `pg_*` 系统目录只读查询；
- 读取部署配置中的非敏感字段：host、port、database、user、sslmode、连接来源说明；
- 读取 `pg_hba_file_rules`、`pg_roles`、`pg_stat_activity`、`pg_stat_ssl`、`pg_database` 等系统视图；
- 保存 stdout、stderr、退出码、查询文本 SHA-256 与证据目录清单。

### 1.2 禁止

```text
INSERT / UPDATE / DELETE / DDL / ALTER ROLE / GRANT / REVOKE / SET / RESET
CREATE / DROP / TRUNCATE / VACUUM / ANALYZE / COPY ... FROM/TO
pg_terminate_backend / pg_cancel_backend
读取或输出 pg_authid.rolpassword 内容、前缀、长度、哈希
读取或输出真实口令、DSN、连接字符串口令、.env 秘密值
启动、停止、重启 Docker 或 PostgreSQL
执行 Migration / G12 / T1–T12 / CART-T1
执行真实 credgen rotate、真实凭证发布、真实 T-08 认证
```

### 1.3 事务形状

所有数据库查询必须在只读事务中：

```sql
BEGIN READ ONLY;
-- 下列允许查询
ROLLBACK;
```

`ON_ERROR_STOP=1` 必须启用。若查询失败，事务立即 ROLLBACK，不得继续拼接后续查询。

---

## §2 连接与身份约定

### 2.1 管理连接

- 使用现有只读管理身份（历史证据为 `gcos_test_admin`）；
- 目标库：`gcos_mvp05_s2_test`；
- 连接参数从受控配置读取，不在命令行明文展示口令；
- `application_name='gcos-pg-readonly-verify'`；
- 连接后必须断言 `current_database()='gcos_mvp05_s2_test'`。

### 2.2 应用角色

- 应用角色：`gcos_app`；
- 本任务**不使用 `gcos_app` 登录**；
- 不检查 `rolpassword` 内容；
- `gcos_app` 的实际认证能力留待专项 C（真实 T-08）验证。

### 2.3 退出码

```text
0 = PASS（全部核验项满足）
2 = FAIL（明确不满足）
3 = UNKNOWN（证据不足，不得写成 PASS）
6 = BLOCKED（前置或安全门禁不满足，立即停止）
```

---

## §3 逐条核验项

### V-01 实例身份与版本

允许查询：

```sql
SELECT
  current_user,
  session_user,
  current_database(),
  version(),
  current_setting('server_version_num')::int AS server_version_num,
  pg_is_in_recovery() AS in_recovery,
  inet_server_addr() AS server_addr,
  inet_server_port() AS server_port,
  inet_client_addr() AS client_addr,
  inet_client_port() AS client_port,
  current_setting('application_name') AS application_name;
```

预期结果：

- `current_database()='gcos_mvp05_s2_test'`；
- `server_version_num` 与冻结基线一致（历史为 `160006` / PostgreSQL `16.6`）；
- `in_recovery=false`；
- `application_name='gcos-pg-readonly-verify'`；
- 输出中无秘密字段。

失败处理：

- 库名不符 → `BLOCKED`，STOP；
- 版本不符 → `FAIL` 或 `UNKNOWN`（由创始人裁决是否属于允许差异）；
- `in_recovery=true` → `BLOCKED`，STOP；
- 任何连接认证失败 → `BLOCKED`，不得改口令重试。

证据：`V01_INSTANCE.stdout.txt`、`V01_INSTANCE.stderr.txt`、`V01_INSTANCE.meta.txt`。

---

### V-02 目标数据库存在性

允许查询：

```sql
SELECT
  oid,
  datname,
  datdba::regrole AS owner,
  datallowconn,
  datconnlimit
FROM pg_database
WHERE datname = 'gcos_mvp05_s2_test';
```

预期结果：

- 恰好 1 行；
- `datallowconn=true`；
- `datconnlimit=-1` 或大于当前连接数。

失败处理：

- 0 行或 >1 行 → `FAIL`；
- `datallowconn=false` → `BLOCKED`；
- 查询权限不足 → `UNKNOWN`，不得提权。

证据：`V02_DATABASE.*`。

---

### V-03 应用角色属性（不读取 verifier）

允许查询：

```sql
SELECT
  oid,
  rolname,
  rolcanlogin,
  rolsuper,
  rolbypassrls,
  rolconnlimit,
  rolvaliduntil,
  (rolvaliduntil IS NULL) AS validuntil_is_null
FROM pg_roles
WHERE rolname = 'gcos_app';
```

预期结果：

- 恰好 1 行；
- `rolcanlogin=true`；
- `rolsuper=false`；
- `rolbypassrls=false`；
- `rolvaliduntil IS NULL`；
- `rolconnlimit` 已读取，不推算口令状态。

禁止：

- 不得查询 `pg_authid.rolpassword`；
- 不得输出角色密码哈希或任何认证验证器。

失败处理：

- 角色不存在 → `BLOCKED`；
- 属性与冻结设计冲突 → `FAIL`；
- 无法查询 → `UNKNOWN`。

证据：`V03_APP_ROLE.*`。

---

### V-04 应用角色库权限

允许查询：

```sql
SELECT
  has_database_privilege('gcos_app', 'gcos_mvp05_s2_test', 'CONNECT') AS can_connect,
  has_database_privilege('gcos_app', 'gcos_mvp05_s2_test', 'TEMPORARY') AS can_temp,
  has_schema_privilege('gcos_app', 'public', 'USAGE') AS public_usage;
```

预期：

- `can_connect=true`；
- `public_usage` 按冻结设计预期记录；若为 false，不自行 GRANT，只记为 `FAIL`。

失败处理：

- `can_connect=false` → `BLOCKED`；
- 其他权限差异 → `FAIL` 并列出差异，不修复。

证据：`V04_PRIVILEGES.*`。

---

### V-05 当前连接身份与只读性

允许查询：

```sql
SELECT
  current_user,
  session_user,
  current_setting('transaction_read_only')::boolean AS read_only,
  pg_backend_pid()
```

预期：

- `read_only=true`；
- `current_user` 为约定的只读管理身份；
- `pg_backend_pid()` 只用于审计，不用于终止连接。

失败处理：

- `read_only<>true` → `BLOCKED`，STOP。

证据：`V04` 可合并保存或单独 `V05_IDENTITY.*`。

---

### V-06 R-43：当前 pg_hba SCRAM 匹配路径

允许查询：

```sql
SELECT
  line_number,
  type,
  database,
  "user",
  address,
  netmask,
  auth_method,
  options,
  error
FROM pg_hba_file_rules
ORDER BY line_number;
```

允许辅助查询：

```sql
SELECT
  current_database() AS db,
  current_user AS role,
  inet_client_addr() AS client_addr,
  inet_server_addr() AS server_addr,
  inet_server_port() AS server_port;
```

核验逻辑：

1. `error` 全部为空；
2. 存在一条按顺序先匹配目标库/目标角色的规则；
3. 若 credgen 将从本机或已知部署主机连接，其源地址须落入该规则的 `address/netmask`；
4. 匹配规则的 `auth_method` 必须为 `scram-sha-256`；
5. 若存在更早的 `trust` 规则覆盖同一路径，必须记为配置差异，不得自行认定“SCRAM 生效”。

重要边界：

- 管理连接只能显示**管理连接自身**的 `inet_client_addr()`；
- 若 credgen 执行主机与管理宿主不同，本项不能单独证明 R-43，须记录为 `UNKNOWN` 并等待从 credgen 主机发起的只读连接探针（不含真实凭证认证）。

预期结果：

- 目标路径命中 `scram-sha-256`；
- 无解析错误；
- 无前置 `trust` 遮挡。

失败处理：

- `28000` 或规则不匹配 → `R-43 FAIL`；
- 源地址无法对应 → `R-43 UNKNOWN`；
- 不得修改 `pg_hba.conf`。

证据：`V06_PGHBA.*`，并保存部署主机 IP/来源说明的非敏感元数据。

---

### V-07 R-44：当前连接限制与空闲配额

允许查询：

```sql
SELECT
  r.rolname,
  r.rolconnlimit,
  (SELECT count(*) FROM pg_stat_activity a WHERE a.usename = r.rolname) AS current_connections,
  CASE
    WHEN r.rolconnlimit = -1 THEN true
    ELSE (r.rolconnlimit - (SELECT count(*) FROM pg_stat_activity a WHERE a.usename = r.rolname)) >= 1
  END AS has_at_least_one_free
FROM pg_roles r
WHERE r.rolname = 'gcos_app';
```

预期：

- `has_at_least_one_free=true`；
- `rolconnlimit=-1` 时视为无限制，满足 R-44。

失败处理：

- `has_at_least_one_free=false` → `R-44 FAIL`；
- 角色不存在 → `BLOCKED`；
- `pg_stat_activity` 权限不足 → `UNKNOWN`，不提权。

证据：`V07_CONN_QUOTA.*`。

---

### V-08 4d / U-23：直连拓扑，无 PgBouncer / 事务级池

允许读取的非敏感配置字段：

- 部署说明中 credgen 使用的 host、port、database、user、sslmode；
- 目标 PostgreSQL 直接监听地址/端口；
- 若存在 PgBouncer 配置元数据，只读取监听端口与路由说明，不修改。

允许连接探针：

- 使用管理身份从 credgen 计划执行主机建立只读连接；
- `application_name='gcos-credgen-direct-probe'`；
- 执行：

```sql
SELECT
  current_setting('application_name') AS application_name,
  inet_server_addr() AS server_addr,
  inet_server_port() AS server_port;
```

预期：

- `application_name='gcos-credgen-direct-probe'`；
- `server_addr/server_port` 与 PostgreSQL 直连拓扑一致；
- 不是 PgBouncer 常见端口或事务池路由（除非有明确授权文档说明该端口就是 PostgreSQL 直连）。

失败处理：

- 只能连接到池化端口 → `4d/U-23 FAIL`；
- 无法从 credgen 主机复现 → `UNKNOWN`；
- 不得通过修改 credgen 源码绕过。

证据：`V08_DIRECT_TOPOLOGY.*` 与配置元数据 SHA。

---

### V-09 D-21 四元组与 SSL 模式一致性

允许读取的非敏感字段：

- 预检配置：host、port、database、user、sslmode；
- 应用部署配置：host、port、database、user、sslmode；
- credgen CLI 计划参数：host、port、role；
- 固定库常量：`GCOS_LOCK_DB='gcos_mvp05_s2_test'`。

允许查询：

```sql
SELECT
  current_database() AS database,
  current_user AS role,
  current_setting('ssl') AS server_ssl,
  current_setting('application_name') AS application_name
FROM pg_stat_ssl
WHERE pid = pg_backend_pid();
```

说明：

- `sslmode` 是客户端参数，不由服务器直接返回；须从连接配置/启动命令元数据核对；
- 可记录 `pg_stat_ssl.ssl` 判断当前连接是否实际使用 TLS；
- 不得打印口令或完整 DSN。

预期：

- 数据库名一致；
- 角色名一致；
- host/port 与部署配置一致；
- `sslmode` 一致；
- `application_name` 可审计。

失败处理：

- 任一不一致 → `FAIL`；
- 配置元数据缺失 → `UNKNOWN`；
- 不得为“让预检通过”临时改配置。

证据：`V09_FOUR_TUPLE.*`。

---

### V-10 SEC-14 异常安全边界（本地静态 + 离线动态）

允许静态扫描：

```bash
grep -R -nE "str\(exc\)|repr\(exc\)|repr\(conn\)|traceback|conn\.info\.password|dsn|password" scripts/credgen
```

预期：

- 无 `str(exc)`、`repr(exc)`、`repr(conn)`、traceback 输出；
- `conn.info.password` 零命中；
- `dsn`/`password` 仅允许出现在源码注释或函数参数名，不允许出现在输出语句。

允许离线动态探针：

- 使用 Fake Adapter 注入带秘密标记（如 `SENTINEL_DO_NOT_LEAK`）的异常；
- 调用 `safe_error_code()` / `emit_safe_pgcode()`；
- 断言 stdout/stderr 只含安全 SQLSTATE/pgcode，不含 `SENTINEL_DO_NOT_LEAK`。

预期：

- 秘密标记零出现；
- 输出仅安全 pgcode。

失败处理：

- 任一泄露 → `SEC-14 FAIL`，STOP；
- 不得用真实口令做动态探针。

证据：`V10_SEC14_SCAN.txt`、`V10_SEC14_PROBE.log`。

---

## §4 证据保存规范

证据目录建议：

```text
docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_STATE_READONLY_VERIFY_<timestamp>/
```

每个核验项保存：

```text
Vxx_NAME.sql
Vxx_NAME.stdout.txt
Vxx_NAME.stderr.txt
Vxx_NAME.meta.txt
```

`meta.txt` 至少记录：

- 命令/查询文件 SHA-256；
- 执行时间；
- 连接来源描述（非秘密）；
- 退出码；
- 结果 PASS / FAIL / UNKNOWN / BLOCKED；
- 失败原因（不得含秘密）。

证据目录生成后运行秘密扫描：

```bash
python docs/recovery/post-zip-history/CLOSURE_SECRET_SCAN.py <evidence_dir>
```

若发现疑似秘密，STOP，不输出匹配行内容，只输出命中文件与规则编号。

---

## §5 成功判据与结论

```text
B-TASK PASS 条件：
V-01～V-10 全部 PASS；
R-43=PASS；
R-44=PASS；
4d/U-23=PASS；
四元组/SSL=PASS；
SEC-14=PASS；
证据目录秘密扫描零命中。
```

最终结论只能是：

```text
READONLY VERIFICATION PASS
READONLY VERIFICATION PARTIAL
READONLY VERIFICATION FAIL
READONLY VERIFICATION BLOCKED
```

任何 `UNKNOWN` 不得写成 PASS。

---

## §6 本任务书状态

```text
TASKBOOK READY — NOT EXECUTED
DATABASE CONNECTION IN THIS ROUND: NO
SQL EXECUTED IN THIS ROUND: NO
DOCKER OPERATION IN THIS ROUND: NO
```
