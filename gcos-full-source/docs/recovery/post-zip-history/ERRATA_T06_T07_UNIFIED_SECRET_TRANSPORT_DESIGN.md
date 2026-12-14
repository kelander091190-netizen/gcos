# T-06 / T-07 统一秘密传输设计（REV2）

**归属**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SOURCE-DESIGN-ERRATA-001`
**替代**：原设计报告 §3.3 防线 A（`02-provision-app-credential.sh`）与 §7 T-07（手工 Phase 1 SQL）中的**秘密传输部分**
**状态**：`DESIGN ONLY — NOT AUTHORIZED FOR EXECUTION`
**性质**：本文所有代码块均为 `DESIGN-PSEUDOCODE`，**不可直接执行**；不含任何真实口令、验证器或可运行脚本。

---

## 0. 一页结论

| 问题 | 原设计 | REV2 |
|---|---|---|
| 明文怎么传 | `psql -v app_password="$APP_PASSWORD"`（argv + 容器 env） | **不传**。明文只存在于进程内存与一个 `0600` 文件 |
| 什么进入 SQL 文本 | 明文（psql 客户端替换 `:'var'`） | **SCRAM 验证器** |
| 谁执行 | 容器内 `psql`（init 阶段） | 宿主侧 `credgen`（init / rotate 两个子命令） |
| 执行身份 | **未定义** | **ROLE-M**（`rolsuper=true`，验收门 :364-373 断言） |
| 新环境与轮换是否同源 | 否（两套写法） | **是**（同一程序、同一事务形状，仅 DDL 动词不同） |
| 是否读验证器 | G6 读 `left(rolpassword,13)` | **否**，只取布尔 |

---

## 1. 秘密流（ASCII 流程图）

```
┌──────────────────────────── 宿主（可信执行域） ─────────────────────────────┐
│                                                                             │
│   SRC-5  app-db.env  (0600, 单键 APP_DB_PASSWORD)                          │
│      │                                                                      │
│      │ ① 进程内读取（不经 argv / 不经 env / 不经 shell）                    │
│      v                                                                      │
│   ┌──────────────────┐   ② encrypt_password(pw, ROLE-A,                    │
│   │  credgen 进程    │        scope=<conn>, algorithm='scram-sha-256')      │
│   │  内存中的明文     │──────────────> 内存中的 VERIFIER (str)               │
│   └──────────────────┘                                                      │
│      │                                    │                                 │
│      │ ③ 事务（单连接、单事务、显式 BEGIN）  │ ④ 拼接进 SQL 文本（内存中）     │
│      │                                    v                                 │
│      │                     ALTER ROLE <ROLE-A> WITH PASSWORD '<VERIFIER>'    │
│      │                                    │                                 │
│      v                                    v                                 │
│   （无日志、无落盘、无 argv）      TCP 127.0.0.1:55432（本机回环）           │
└─────────────────────────────────────────────┼───────────────────────────────┘
                                              v
┌────────────────────────── 容器 gcos postgres:16.6 ──────────────────────────┐
│  服务端：SCRAM 验证器直接写入 pg_authid（无需再哈希，已是验证器）           │
│  catalog WAL 记录含验证器  →  不可消除（原报告 §5.2 通道 1）                │
└─────────────────────────────────────────────────────────────────────────────┘

被彻底移除的通道：
  ✗ psql argv            ✗ 容器 env / docker inspect
  ✗ SQL 文本中的明文     ✗ 明文进入 pg_stat_activity / log_statement
  ✗ 明文落盘为 .sql       ✗ 明文进入任何报告 / 证据文件
残留（不可消除，已登记）：
  △ 进程内存（短时）      △ 回环网络上的 VERIFIER     △ 服务端 WAL 与服务端日志通道
```

---

## 2. 不变量（先于一切实现细节）

| 编号 | 不变量 | 检查方式 |
|---|---|---|
| **I-E1** | 明文不得出现在 argv、环境变量、日志、报告、SQL 文本、备份 | AC-21 + 秘密扫描 |
| **I-E2** | 进入 SQL 的只能是 VERIFIER；该 SQL 只存在于进程内存 | AC-22 |
| **I-E3** | 明文来源唯一：SRC-5；不得读 `db.env:APP_PASSWORD` | 代码审计：只打开一个路径 |
| **I-E4** | 执行身份必须是 ROLE-M（超级用户） | AC-23（`current_user` 的 `rolsuper` 断言） |
| **I-E5** | 不读取/不比较/不保存 `rolpassword` 字节，只允许布尔 | AC-26（无长 base64 片段） |

---

## 3. 组件与职责

| 组件 | 职责 | 明确不做 |
|---|---|---|
| `credgen`（Python，运行于 D-4 的 venv） | 读 SRC-5 → 生成 VERIFIER → 执行 DDL（带抑制）→ 断言 → （init）回写 SRC-5 | 不打印明文/验证器；不写日志文件；不接受口令参数 |
| `app-db.env`（SRC-5） | 唯一明文载体，`0600`，单键 | 不进入容器 env；不进入备份排除名单之外 |
| 连接（libpq/psycopg2） | 以 ROLE-M 认证；单连接；单事务 | 不复用、不 pool、不 autocommit |
| 证据文件（CA-1 Rev2） | 只记录**形状模板**与断言结果 | 不含任何值 |

**为何必须有连接才能生成验证器**：`encrypt_password` 对非 md5 算法要求 `scope` 非 None（官方文档：`if algorithm is md5 it can be None`）。这是**规则**，不是选择；试图绕开（`scope=None`+SCRAM）属契约违反（C-3）。

---

## 4. 统一事务形状（init 与 rotate 共用）

```
DESIGN-PSEUDOCODE  ——  非可执行
──────────────────────────────────────────────────────────────
接 1: 读出 ROLE-A 的 OID 与关键属性（只读，事务外，用于前置守卫）
接 2: 读 SRC-5 → 明文（内存；bytearray；用后尽力清零）
接 3: VERIFIER = encrypt_password(明文, ROLE-A, scope=conn, algorithm='scram-sha-256')
      └ 断言: isinstance(VERIFIER, str) 且 VERIFIER.startswith('SCRAM-SHA-256$')
      └ 断言: 明文未出现在 VERIFIER 中（防止误用 md5 分支）
接 4: 单连接、单事务、关闭 autocommit
──────────────────────────────────────────────────────────────
BEGIN;

  -- (a) 抑制：必须最先，且执行身份必须是 ROLE-M
  SET LOCAL track_activities          = off;
  SET LOCAL log_statement             = 'none';
  SET LOCAL log_min_error_statement   = 'panic';
  SET LOCAL log_min_duration_statement = -1;

  -- (b) G4：抑制到位（同一事务内读回；只读 pg_settings）
  SELECT name, setting FROM pg_settings
   WHERE name IN ('track_activities','log_statement',
                  'log_min_error_statement','log_min_duration_statement');
  -- 门禁：四项与期望一致，否则 ROLLBACK（退出码 3）

  -- (c) 前置守卫：目标角色存在性与 OID 一致（防"改错角色"）
  SELECT oid, rolcanlogin, rolsuper, rolbypassrls,
         rolcreatedb, rolcreaterole, rolreplication
    FROM pg_roles WHERE rolname = current_setting('gcos.role_a');
  -- 门禁：init 模式要求 0 行；rotate 模式要求 1 行且 oid 等于接 1 捕获值
  -- 否则 ROLLBACK（退出码 2）

  -- (d) 唯一写语句（VERIFIER 由客户端代入，明文不出现）
  --     init   : CREATE ROLE <ROLE-A> LOGIN PASSWORD '<VERIFIER>' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  --     rotate : ALTER  ROLE <ROLE-A> WITH PASSWORD '<VERIFIER>';

  -- (e) G5：属性不变式（逐字段与接 1 捕获值比对）
  -- 门禁：rolcanlogin=t; rolsuper/rolbypassrls/rolcreatedb/rolcreaterole=f; oid 未变

  -- (f) G6 Rev2：口令类型为 SCRAM —— 只取布尔，不取字节
  SELECT (rolpassword LIKE 'SCRAM-SHA-256$%') AS is_scram
    FROM pg_authid WHERE rolname = current_setting('gcos.role_a');
  -- 门禁：is_scram = true，否则 ROLLBACK（退出码 5）

COMMIT;
──────────────────────────────────────────────────────────────
接 5: init 模式：原子写 SRC-5（0600，临时文件 + rename）；rotate 模式：不写文件
接 6: 关闭连接（立即；缩短 pg_stat_activity 窗口）
接 7: 写轮换记录（CA-6）：时间/执行者/目标角色（取自 OID 派生结果）/方法/退出码/备份 ID
```

**为什么断言在 DDL 之前**：把"机制没生效"与"写入已发生"彻底分离。这是原设计最重要的一条，REV2 保留。

**为什么 `rolname = current_setting('gcos.role_a')` 而不是字面量**：ROLE-A 来自配置常量 `APP_DB_USER`（非人工键入），通过 `set_config('gcos.role_a', ..., true)` 在会话内传递，使 SQL 文本中零角色名字面量（AC-24）。

---

## 5. 两个子命令的差异（其余完全一致）

| 步骤 | `credgen init` | `credgen rotate` |
|---|---|---|
| 前置 | ROLE-A **不存在**（0 行） | ROLE-A **存在**且 OID 与捕获值一致 |
| 明文来源 | ① 若 SRC-5 已存在 → 采用其中值（运维预先放置）<br>② 否则 → CSPRNG 生成（32 字节 → base64url），写 SRC-5 | 必须已存在于 SRC-5（不生成新值，除非显式 `--new`） |
| DDL | `CREATE ROLE ... PASSWORD '<VERIFIER>'` | `ALTER ROLE ... WITH PASSWORD '<VERIFIER>'` |
| 写 SRC-5 | 生成模式下写；采用模式不写 | 不写（文件由运维先行更新） |
| 失败回滚 | 无副作用（角色未建） | 事务回滚，验证器保持原值 |

**统一性证明**：两者的秘密处理路径（接 1–接 4）**逐行相同**；差异仅在 DDL 动词与"是否写文件"。这满足任务书 E-03 的"一致的安全原则"。

---

## 6. 崩溃窗口与恢复（不需要旧验证器）

| 崩溃点 | 数据库状态 | 文件状态 | 后果 | 恢复动作 |
|---|---|---|---|---|
| 接 2–3 之间 | 未变 | 未变 | 无 | 重跑 |
| 接 4 事务中 | 未变（未 COMMIT） | 未变 | 无 | 重跑 |
| **COMMIT 之后、写 SRC-5 之前**（仅 init 生成模式） | **已写入新验证器** | 无值/旧值 | 应用连不上 | **重跑 `init`（会生成新值并覆盖）**；旧验证器就此永久失效 |
| 写 SRC-5 中途 | 已写入 | 可能半个文件 | 解析失败 | 用 `.tmp` + 原子 rename，杜绝半文件 |
| 写完之后 | 一致 | 一致 | — | — |

**关键取舍**：本设计**拒绝**"先把新值写进 `.tmp`、再 ALTER、再 rename"的变体。理由：那会让**明文在磁盘上出现两份**（`.tmp` 与新文件），并把"in-doubt"状态变成必须人工裁决的谜题。当前取舍把最坏情况压缩为"应用短暂不可用，重跑即可"——而"重跑"永远可行，因为**新值不需要旧值**。

> 这与原报告 §9.1 的 T-07 两级回滚语义**完全兼容**：Level 1（事务级）仍由 `BEGIN/COMMIT` 提供；Level 2（重放级）由"重跑 `init`/`rotate`"提供。**两者的共同前提都是"永不读取旧验证器"。**

---

## 7. 明确禁止（实现期红线）

| 禁止 | 原因 |
|---|---|
| `psql -v xxx=<secret>` 或任何"秘密作为 argv" | E-01 路径 1 |
| 把 SRC-5 放入容器 `environment:` / `--env-file` | E-01 路径 2（`docker inspect`） |
| 把明文写进 `.sql` 再 `psql -f` | E-01 方案 C（落盘 → 备份 → 永久暴露） |
| `\getenv` + `:'var'` 传明文 | 明文进 SQL 文本（E-01 方案 A） |
| `scope=None` + `algorithm='scram-sha-256'` | 未定义行为（UNKNOWN-2） |
| 以 ROLE-A 自身连接执行 | 抑制全部失效（E-04/SUSET）→ 验证器进 `pg_stat_activity` |
| `SELECT rolpassword` / `left(rolpassword, N)` | I-E5：读取验证器 |
| 把 VERIFIER 写入日志/证据/环境变量 | I-E2 的同义违反 |
| 失败后自动重试 | 破坏事务语义与审计（C-6） |
| 把明文或验证器写入 `--help` 示例、错误消息 | 常见疏漏：异常堆栈会打印局部变量 |

---

## 8. 与原设计的差异清单（供裁决比对）

| 原设计位置 | 原文要点 | REV2 | 性质 |
|---|---|---|---|
| §3.3 防线 A 要点 2 | `psql -v app_db_password="$APP_DB_PASSWORD"` | 整体废弃，改为 `credgen` | **作废** |
| §3.3 防线 A 要点 3 | "只在不存在时创建，否则由防线 C 处理" | 保留（`init` 仅在 0 行时执行） | 保留 |
| §7 T-06 | `02-provision-app-credential.sh` | 改为 `credgen init`；脚本可保留为**不含秘密的薄包装** | 修订 |
| §7 T-07 | 手工 SQL + "客户端侧生成验证器" | 具体化为 `credgen rotate`；补全 API/身份/布尔断言 | 修订（原设计此处只有"应当"，无"如何"） |
| §9.4 G6 | `SELECT left(rolpassword, 13)` | `SELECT (rolpassword LIKE 'SCRAM-SHA-256$%')` | **修订（合规）** |
| §5.4 CA-1 | 留档含 `:'变量'` 占位符的 SQL | 留档**形状模板**（无变量、无值） | **修订（原写法会诱导回 (a)）** |
| §6.6 | D-4 不获批则降级为 (a) | **撤销**。此时唯一结论是 BLOCKED | **作废** |
| §6.4 能力探测 | "断言 `PQencryptPasswordConn` 绑定可达" | P0 三级（无连接、不生成真实验证器） | **作废** |

---

## 9. 本设计尚未解决的问题（诚实清单）

1. **`credgen` 需要 ROLE-M 超级用户凭据** → 权限集中（R-16，待 D-10 裁决）。
2. **新环境初始化顺序倒置**：`credgen init` 必须在迁移之前完成，否则 `0001` 会重新物化硬编码字面量（R-17）。需在迁移执行器上加一道前置门（`G-PRE-1`：`ROLE-A` 不存在即拒绝执行迁移）。**该门属 T-02/T-06 范围，本文只提出，不设计细节。**
3. **验证器仍进 WAL**（原报告 §5.2 通道 1），不可消除。
4. **进程内存中的明文**：Python 字符串不可变，`bytearray` 清零只是尽力而为；GC 复制可能残留。已在报告中如实登记，不宣称"零残留"。
5. **回环网络上的 VERIFIER**：`127.0.0.1` 明文传输，可被本机抓包。未启用 TLS（PG16 容器默认未配证书）。属已知残余暴露，未消除。

---

*本文为设计产物。DESIGN-PSEUDOCODE 不可执行；"设计完成"不等于"已授权实施"；"明文不传"不等于"验证器未暴露"。*
