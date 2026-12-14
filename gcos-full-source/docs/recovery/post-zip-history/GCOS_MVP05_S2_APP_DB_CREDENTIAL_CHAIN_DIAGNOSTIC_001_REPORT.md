# GCOS MVP-05 S2 — APP-DB Credential Chain Diagnostic 001 报告

- 任务编号：`GCOS-MVP05-S2-APP-DB-CREDENTIAL-CHAIN-DIAGNOSTIC-001`
- 前置任务：
  - `GCOS-MVP05-S2-T1-T12-HARNESS-CLEANUP-REPAIR-003`
  - `GCOS-MVP05-S2-CART-T1-POSTGRES-INTEGRATION-EXECUTION-003`
- 任务类型：静态配置审查与凭证传递链路诊断
- 目标：定位 CART-T1 第三轮 `gcos_app` 认证失败（SQLSTATE `28P01`）的具体原因
- 诊断方式：**纯静态**（源码 / 配置引用追踪 + 历史报告交叉核验）
- 报告时间：2026-11-29 19:39:52 +0800
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 最终状态：**PARTIAL — ROOT CAUSE NOT FULLY DETERMINED**

> 本报告为**静态诊断**，未连接任何数据库、未执行 SQL、未尝试认证、未读取或比较任何明文密码、未修改任何源码 / 配置 / 角色 / 环境文件。
> 根据任务书"一、已知事实"第 7 条，**不将认证失败直接归因于数据库角色密码错误**；本报告的结论限定为"凭证链未同步 / 一致性未被证明"。

---

## 0. 合规声明

| 约束（任务书四、五节） | 状态 |
|---|---|
| 连接 PostgreSQL / Docker | 未执行 |
| 执行 SQL / psql / Migration | 未执行 |
| 输出、复制、记录或比较明文密码 | 未执行 |
| 读取或导出 PostgreSQL 密码验证器（`pg_authid` 等） | 未执行 |
| 将秘密写入报告、日志、命令行或证据文件 | 未执行（并修复了一处先前证据残留，见 §0.1） |
| 修改源码 / 配置 / 角色密码 / 环境文件 | 未执行 |
| 执行 CART-T1 或 T1–T12 | 未执行 |
| 尝试数据库认证 | 未执行 |
| 修改 `gcos_app` / `gcos_test_app` 角色 | 未执行 |
| 修改 Harness / Loader / DatabaseModule / Migration / RLS / Policy / Trigger / 权限 | 未执行 |
| 连接生产或云端数据库 | 未执行 |
| 恢复历史快照 | 未执行 |
| 覆盖历史报告 | 未执行（本报告为新增文件） |

### 0.1 证据卫生修正（在本诊断任务范围内）

在复核 #342 生成的证据时，发现两项**本任务自身证据文件**的缺陷，已在允许范围内修正（仅涉及本任务新建的证据目录，不触及任何源码 / 配置 / 环境文件）：

1. `ROLE_REFERENCES_SANITIZED.txt` 第 283 行残留了一个 `docker-compose.dev.yml` 的明文默认口令字面量；已用正则替换为 `<REDACTED>`。
2. `SECRET_LEAK_CHECK.txt` 初版仅扫描 4 个文件且生成时间早于角色引用证据定稿；已重写为**全目录扫描**，并附带命中分类明细。

修正通过 `SANITIZE_AND_SCAN.py`（结构化正则，脚本内不含任何明文口令、不打印口令）完成，结果写入 `SECRET_LEAK_CHECK.txt` 与 `EVIDENCE_REDACTION_NOTE.txt`。当前全目录 7 个文件扫描：**LEAKING_FILES=0 / REAL_SUSPECTED_SECRET_HITS=0 / STATUS=PASS**。所有 `<REDACTED>` 占位符、代码标识符（`env.APP_DB_PASSWORD` 等）、psql 变量引用（`:'app_password'`）、非秘密默认值（`gcos_app` / `127.0.0.1` / `5432` / 库名）均被明确分类为良性。

> 说明：`26A` 等**历史报告**中历史上曾出现过的开发默认口令字面量属于既有归档文件，本任务不修改、不覆盖、不引用其值；本报告及其证据文件中一律以 `<REDACTED>` 或"硬编码开发口令"表述。

### 0.2 检查范围判定（任务书二节"超出范围则停止并报告"）

任务书允许 6 份源码 + `.gcos_pg16_env/` 非秘密元数据与初始化配置引用关系。为完成"凭证来源 / 初始化引用关系 / 轮换是否执行"的静态追踪，额外只读引用了以下**必要的静态引用**，未超出"静态引用追踪"必要范围，且均为只读：

- `infrastructure/db/0001_auth_tenant.sql`（`gcos_app` 角色创建点与 DO guard 语义）
- `infrastructure/db/*` 其余文件的角色 / 凭证引用行（已脱敏汇总于 `ROLE_REFERENCES_SANITIZED.txt`）
- 历史报告 `23 / 26A / 26F / 26H / 26I / 002 / 003`（初始化顺序、"密码轮换未执行"记录、第三轮失败事实）

未检查任何运行态环境变量值、未读取任何数据库对象、未访问 `db.env` 的秘密值（仅用元数据：键名、长度、CR 状态）。

### 0.3 检查文件完整性

12 份被检查文件（6 源码 + 6 `.gcos_pg16_env` 文件）在本诊断前后 SHA-256 **全部与 #342 基线一致（ALL_UNCHANGED=True）**，证明本诊断未修改任何被检查对象。

---

## 1. 完整凭证传递链路图

```
  ┌─────────────────────────────────────────────────────────────────────────┐
  │ [A] 凭证源  C:/Users/Administrator/.gcos_pg16_env/db.env                │
  │     键（仅元数据，值未读取）:                                            │
  │       POSTGRES_PASSWORD   LEN=43  TRAILING_CR=false INTERNAL_CR=false   │
  │       APP_PASSWORD        LEN=43  TRAILING_CR=false INTERNAL_CR=false   │
  │     CRLF_COUNT=2 LF_COUNT=2                                              │
  │     ✗ 不存在 TEST_DATABASE_URL                                           │
  │     ✗ 不存在 APP_DB_PASSWORD（canonical 键）                             │
  └───────────────┬──────────────────────────────┬──────────────────────────┘
                  │ (23号: --env-file 注入容器)   │
                  │ $APP_PASSWORD                 │ (不作为应用口令直接可用)
                  v                              │
  ┌───────────────────────────────────┐          │
  │ [B] 01-create-test-role-db.sh     │          │
  │  L4  -v app_password="$APP_PASSWORD"          │
  │  L5  CREATE ROLE gcos_test_app               │
  │        LOGIN PASSWORD :'app_password'  ◄─────┘  ★ 绑定到 gcos_test_app
  │  L6  CREATE DATABASE gcos_mvp05_s2_test      │
  │        OWNER gcos_test_app                   │
  └───────────────────────────────────┘          │
                                                  │  另一条独立路径（Migration）
  ┌───────────────────────────────────────────────┴──────────────────────────┐
  │ [C] 0001_auth_tenant.sql（由 gcos_test_admin 执行 0001..0015）          │
  │  L13 IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='gcos_app') THEN │
  │  L14   CREATE ROLE gcos_app LOGIN PASSWORD '<REDACTED=硬编码开发口令>'   │
  │  ⇒ DO guard 仅首次创建时设置口令；角色已存在则不轮换                    │
  │  26A §D：要求显式 ALTER ROLE gcos_app WITH PASSWORD :'app_password' 同步│
  │  26F/26H/26I：该轮换 + APP_DB_PASSWORD 注入记录为未执行 / BLOCKED      │
  └──────────────────────────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────────────────────────┐
  │ [D] TEST_DB_ENV_FILE（CART-T1 003 的临时 CRLF env 文件，已清理）        │
  │     元数据: TEST_DATABASE_URL_PRESENT=True, APP_DB_PASSWORD_PRESENT=True │
  │             TRAILING_CR=false INTERNAL_CR=false, TEMP_CLEANUP=PASS       │
  │  ⇒ 这是"重构/派生"的键名，不是 db.env 的键；静态上无法证明其值等于     │
  │     db.env 的 APP_PASSWORD，也无法证明等于 DB 内 gcos_app 的验证器       │
  └───────────────┬──────────────────────────────────────────────────────────┘
                  v
  ┌──────────────────────────────────────────────────────────────────────────┐
  │ [E] loadTestDbEnvFile()            test-db.config.ts:126-150            │
  │     parseTestDbEnvFile (90-119): CRLF/lone-CR→LF, 按 '=' 切分, 不 trim   │
  │     别名表 (71-75): APP_PASSWORD → APP_DB_PASSWORD（canonical 优先）    │
  │     只写 env['TEST_DATABASE_URL'] 与 env['APP_DB_PASSWORD'] (144-148)    │
  └───────────────┬──────────────────────────────────────────────────────────┘
                  v
  ┌──────────────────────────────────────────────────────────────────────────┐
  │ [F] loadTestDbConfig()             test-db.config.ts:187-305            │
  │     rawUrl       = env.TEST_DATABASE_URL            (189)                │
  │     appPassword  = env.APP_DB_PASSWORD             (196)  ← 唯一来源     │
  │     appUrl.username = APP_DB_USER = 'gcos_app'      (264)  ← 固定        │
  │     appUrl.password = appPassword                   (265)                │
  │     adminUrl = 管理凭证不变 (TEST_DATABASE_URL userinfo) (269-270)       │
  │     校验: 协议白名单 / 危险标记 / 库名白名单 / admin≠gcos_app / 目标一致 │
  └───────────────┬──────────────────────────────────────────────────────────┘
                  v  appConnectionString / adminConnectionString
  ┌──────────────────────────────────────────────────────────────────────────┐
  │ [G] createHarnessPools()           harness.ts:191-198                    │
  │     appPool   = new Pool({connectionString: config.appConnectionString}) │
  │     appPool2  = 同上                                                      │
  │     adminPool = new Pool({connectionString: config.adminConnectionString})│
  └───────────────┬──────────────────────────────────────────────────────────┘
                  v
  ┌──────────────────────────────────────────────────────────────────────────┐
  │ [H] beforeAll (test.ts:103-113)                                          │
  │     loadTestDbEnvFile(TEST_DB_ENV_FILE) → createHarnessPools()           │
  │     Fixture Seed / cleanup / residual  → adminPool（管理凭证）           │
  │        ⇒ 003 报告：Fixture Seed 成功、后置残留全 0、Catalog diff 0      │
  │     CartService 业务路径 → appPool（gcos_app + APP_DB_PASSWORD）         │
  └───────────────┬──────────────────────────────────────────────────────────┘
                  v
  ┌──────────────────────────────────────────────────────────────────────────┐
  │ [I] withTenant()  database.module.ts:52-75                               │
  │     const client = await pool.connect();   (57)  ★ 失败点               │
  │     ⇒ SQLSTATE 28P01  "password authentication failed for user gcos_app"│
  └──────────────────────────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────────────────────────┐
  │ [J] DB 侧 gcos_app 验证器（pg_authid）                                   │
  │     ✗ 本任务禁止读取 / 比较 —— 链路一致性的最终判定在此中断              │
  │     ⇒ 结论上界 = UNKNOWN；这是本次为 PARTIAL 而非 PASS 的根本原因        │
  └──────────────────────────────────────────────────────────────────────────┘
```

**关键结构性观察**：`adminPool`（管理凭证）路径在 003 中**全程成功**（Fixture Seed、清理、G12、Catalog 快照都通过），而失败**精确且唯一地**发生在 `appPool` 的 `gcos_app` 认证。这排除了网络、端口、库名、URL 结构、容器、G12/Catalog 状态等几乎所有共性因素，把问题收敛到"应用侧注入的 `gcos_app` 凭证"这一条分支。

---

## 2. 每一环静态检查结果

行号基准：`SOURCE_LINES_SANITIZED.txt`（6 份允许源码的逐行脱敏副本）与各 `*_SANITIZED.txt` / `ENV_DIR_METADATA.txt` 证据文件。

### L1 — 凭证来源（`db.env`）

| 项目 | 内容 |
|---|---|
| 文件 / 行号 | `ENV_DIR_METADATA.txt:9-20`；`INIT_REFERENCES_SANITIZED.txt:9-12` |
| 变量 | `POSTGRES_PASSWORD`、`APP_PASSWORD` |
| 数据来源 | 23 号环境准备任务由 `--env-file` 注入容器（23 号报告 §凭证文件） |
| 优先级 | 基础凭证源 |
| 是否可能覆盖 | 后续 `ALTER ROLE` 可改变 DB 侧验证器（但静态无证据表明已执行） |
| 静态证据 | 仅 2 个键，各 LEN=43；**无 `TEST_DATABASE_URL`、无 `APP_DB_PASSWORD`**；CRLF=2/LF=2，值无尾随/内部 CR |
| 结论 | **PASS（结构已知）** / 但 `APP_DB_PASSWORD` 并非 `db.env` 原生键 → 见 L7 |

### L2 — 初始化脚本绑定

| 项目 | 内容 |
|---|---|
| 文件 / 行号 | `01-create-test-role-db.sh:4-6`（`INIT_REFERENCES_SANITIZED.txt:3-8`） |
| 变量 | `app_password`（psql `-v`）← `$APP_PASSWORD` |
| 数据来源 | `db.env` 的 `APP_PASSWORD` |
| 优先级 | 仅初始化时刻生效 |
| 是否可能覆盖 | 是（后续 `ALTER ROLE`），静态无证据 |
| 静态证据 | `CREATE ROLE gcos_test_app LOGIN PASSWORD :'app_password'`；`CREATE DATABASE gcos_mvp05_s2_test OWNER gcos_test_app` |
| 结论 | **FAIL（身份不一致）** — `APP_PASSWORD` 被绑定到 **`gcos_test_app`**，而应用连接强制使用 **`gcos_app`**（L4）。两者是不同角色 |

### L3 — `gcos_app` 角色创建

| 项目 | 内容 |
|---|---|
| 文件 / 行号 | `0001_auth_tenant.sql:13-14`（`ROLE_REFERENCES_SANITIZED.txt:8-9`）；`26A:97-125` |
| 变量 | `gcos_app` 口令 = 硬编码开发口令（`<REDACTED>`） |
| 数据来源 | Migration 源码字面量，**不是** `db.env` 的 `APP_PASSWORD` |
| 优先级 | DO guard：仅角色不存在时首次创建时设置 |
| 是否可能覆盖 | 26A 明确要求显式 `ALTER ROLE gcos_app WITH PASSWORD :'app_password'` 同步；`26F:261-263`、`26H:506`、`26I:48` 记录该轮换与 `APP_DB_PASSWORD` 注入"未执行 / BLOCKED / 需单独授权" |
| 静态证据 | 26A:106 "该 DO guard 只在首次创建时设置开发密码；若角色已存在不会轮换"；26A:125 "若无法在不泄露密码的前提下完成轮换，BLOCKED，不得改用硬编码开发密码继续测试" |
| 结论 | **FAIL（同步缺口）** — 静态上没有任何记录表明 `gcos_app` 的 DB 侧口令已被轮换为 `db.env` 的 `APP_PASSWORD` |

### L4 — 应用用户名固定

| 项目 | 内容 |
|---|---|
| 文件 / 行号 | `test-db.config.ts:32`（`SOURCE_LINES_SANITIZED.txt:36`） |
| 变量 | `APP_DB_USER = 'gcos_app'` |
| 数据来源 | 常量 |
| 优先级 | 固定，env 无法覆盖 |
| 是否可能覆盖 | 否 |
| 静态证据 | 全链路 `appUrl.username = APP_DB_USER`；`cart.service.ts` / `harness.ts` 均以 `gcos_app` 走业务路径 |
| 结论 | **PASS（设计如此）** / 但与 L2 的角色绑定形成**身份差异** |

### L5 — 别名解析（Loader 内部）

| 项目 | 内容 |
|---|---|
| 文件 / 行号 | `test-db.config.ts:71-79, 95-118`（`SOURCE_LINES_SANITIZED.txt:71-79,95-118`） |
| 变量 | `TEST_DB_ENV_ALIASES`：`APP_PASSWORD → APP_DB_PASSWORD` |
| 数据来源 | env 文件键名 |
| 优先级 | canonical 键优先（109-116）；`APP_PASSWORD` 仅在 canonical 缺失时作为 fallback |
| 是否可能覆盖 | canonical 存在时别名不生效 |
| 静态证据 | `parseTestDbEnvFile` 的 `canonical`/`aliasFallback` 双表 + 合并循环 |
| 结论 | **PASS** — 静态上不存在别名冲突或 canonical/别名相互覆盖的问题 |

### L6 — Loader 解析与写入

| 项目 | 内容 |
|---|---|
| 文件 / 行号 | `test-db.config.ts:90-119, 126-150` |
| 变量 | `parseTestDbEnvFile` / `loadTestDbEnvFile` |
| 数据来源 | `TEST_DB_ENV_FILE` 指向的 env 文件内容 |
| 优先级 | 只写 `TEST_DATABASE_URL` / `APP_DB_PASSWORD` 两个 canonical 键 |
| 是否可能覆盖 | 是：`env[key] = value`（144-148）会覆盖 `process.env` 同名键；这是设计行为，且 003 报告 §2.4 确认 CRLF 已规范化、`APP_DB_PASSWORD_PRESENT=True`、无尾随/内部 CR |
| 静态证据 | 003 报告 §2.4 `TEMP_ENV_FILE_FORMAT.txt`；`003_REPORT:95-111` |
| 结论 | **PASS** — CRLF/LF 规范化正确、仅写两个键、错误不含文件内容 |

### L7 — 环境变量（旧值 / 覆盖 / 加载顺序）

| 项目 | 内容 |
|---|---|
| 文件 / 行号 | `test-db.config.ts:189-202`；`test.ts:103-113`（`SOURCE_LINES_SANITIZED.txt:1459-1469`） |
| 变量 | `rawUrl = env.TEST_DATABASE_URL`、`appPassword = env.APP_DB_PASSWORD` |
| 数据来源 | `process.env`（经 Loader 写入） |
| 优先级 | fail-closed：缺失/空即抛错，**无 `POSTGRES_DB` / `POSTGRES_PASSWORD` 回退** |
| 是否可能覆盖 | 是：`beforeAll` 先 `loadTestDbEnvFile(envFile)` 后 `createHarnessPools()`，加载顺序正确；若运行态 `process.env` 在 Loader 之前已有同名旧值，会被 Loader 覆盖（而非相反）。但**运行态 `process.env` 是否有本 shell 之外的旧值/注入值，静态不可确认** |
| 静态证据 | `beforeAll` 顺序（test.ts:107-111）；`loadTestDbConfig` 的 required-vars 校验（189-202） |
| 结论 | **PASS（配置层加载顺序与 fail-closed）** / **UNKNOWN（运行态值来源与是否被外部覆盖）** |

### L8 — URL 构造与校验

| 项目 | 内容 |
|---|---|
| 文件 / 行号 | `test-db.config.ts:204-292` |
| 变量 | `URL base` / `appUrl` / `adminUrl` |
| 数据来源 | `TEST_DATABASE_URL`（含独立管理用户名 + 管理口令 userinfo + host + port + 库名 + 可选 `sslmode`） |
| 优先级 | app URL 从 base 派生后**强制覆盖** `username=gcos_app`、`password=APP_DB_PASSWORD`；admin URL 保留管理 userinfo |
| 是否可能覆盖 | admin 用户名被强制校验 `≠ gcos_app`（253-259）；库名白名单、危险标记、app/admin 目标一致性（287-292）均为 fail-closed |
| 静态证据 | `26A/26I` 记载 `TEST_DATABASE_URL` 形如 `postgresql://<管理凭证>@${HOST}:${PORT}/${FROZEN_TEST_DB_NAME}`（值脱敏）；`test-db.config.test.ts` 的 `sslmode` / 目标一致性用例 |
| 结论 | **PASS** — 静态上 `TEST_DATABASE_URL` 的 userinfo 不会泄漏进 app URL；app URL 的口令唯一来自 `APP_DB_PASSWORD` |

### L9 — Pool 构造

| 项目 | 内容 |
|---|---|
| 文件 / 行号 | `test-db.config.ts:294-300`；`harness.ts:191-198`（`SOURCE_LINES_SANITIZED.txt:956-962`） |
| 变量 | `appConnectionString` / `adminConnectionString` → `appPool` / `appPool2` / `adminPool` |
| 数据来源 | `loadTestDbConfig()` 单一来源 |
| 优先级 | 固定 |
| 是否可能覆盖 | 创建后无二次改写 |
| 静态证据 | `new Pool({ connectionString: config.appConnectionString })`；`makeCartService(pools.appPool)`（test.ts:151） |
| 结论 | **PASS** — app 业务路径确实使用 `gcos_app` 凭证的 `appPool`；管理路径使用 `adminPool` |

### L10 — 生产连接助手（旁路核对）

| 项目 | 内容 |
|---|---|
| 文件 / 行号 | `database.module.ts:11-18`（`SOURCE_LINES_SANITIZED.txt:1797-1803`） |
| 变量 | `buildConnectionString()`：`APP_DB_PASSWORD ?? '<REDACTED=开发默认>'`、`POSTGRES_DB ?? 'gcos_dev'` |
| 数据来源 | 生产 env，含默认回退 |
| 优先级 | 不被 Harness 使用（`createHarnessPools` 走 `test-db.config`） |
| 是否可能覆盖 | 潜在：其他模块若调用它会拿到开发默认回退；`26F:262`、`26H:506` 将"默认开发口令回退移除"列为未完成的门禁项 |
| 静态证据 | harness/test 文件均未 import `buildConnectionString`；`withTenant` 仅接收传入的 `Pool` |
| 结论 | **PASS（不在本链路）** / 记为**遗留风险**，不改变本次诊断结论 |

### L11 — 认证边界（`pool.connect()`）

| 项目 | 内容 |
|---|---|
| 文件 / 行号 | `database.module.ts:52-57`；`cart.service.ts` → `withTenant`；003 报告 §5 |
| 变量 | `client = await pool.connect()` |
| 数据来源 | `appPool` 的连接串 |
| 优先级 | 运行时 |
| 是否可能覆盖 | 无 |
| 静态证据 | 003 报告 §5：`SQLSTATE 28P01`、`password authentication failed for user "gcos_app"`、失败位置 `withTenant → pool.connect()`；同时 `adminPool` 的 Fixture Seed 成功 |
| 结论 | **FAIL（运行态认证失败）** — 这是被观测到的症状，不是根因判定 |

### L12 — DB 侧 `gcos_app` 验证器

| 项目 | 内容 |
|---|---|
| 文件 / 行号 | PostgreSQL `pg_authid`（未访问） |
| 变量 | `gcos_app` 当前口令验证器 |
| 数据来源 | 数据库内部状态 |
| 优先级 | 最终判定权威 |
| 是否可能覆盖 | `ALTER ROLE gcos_app WITH PASSWORD` |
| 静态证据 | **任务书明令禁止读取 / 比较 / 认证**；无法取得 |
| 结论 | **UNKNOWN** — 链路一致性的最终判定在本环中断 |

### 逐环结论汇总

| 环 | 结论 |
|---|---|
| L1 凭证源结构 | PASS |
| L2 初始化绑定角色 | **FAIL**（`gcos_test_app` ≠ `gcos_app`） |
| L3 `gcos_app` 口令与轮换 | **FAIL**（同步缺口，静态无轮换证据） |
| L4 应用用户名固定 | PASS（设计如此） |
| L5 别名解析 | PASS |
| L6 Loader CRLF/写入 | PASS |
| L7 环境变量/加载顺序 | PASS（配置层）/ UNKNOWN（运行态值来源） |
| L8 URL 构造/校验 | PASS |
| L9 Pool 构造 | PASS |
| L10 生产连接助手 | PASS（不在本链路）/ 遗留风险 |
| L11 认证边界 `pool.connect()` | **FAIL**（症状） |
| L12 DB 侧验证器 | **UNKNOWN**（禁止检查） |

---

## 3. 认证失败最可能的原因及证据等级

### 3.1 最可能原因（限定表述）

> **凭证链未端到端同步，导致应用侧注入的 `gcos_app` 凭证与数据库侧 `gcos_app` 的验证器之间的一致性从未被建立、也从未被证明。**

分解为三条互相印证的静态事实：

1. **身份绑定错位**：`db.env` 的 `APP_PASSWORD` 在初始化时被 `01-create-test-role-db.sh` 绑定到角色 **`gcos_test_app`**（并作为 `gcos_mvp05_s2_test` 的 Owner）；而应用测试链路把用户名**固定为 `gcos_app`**（`test-db.config.ts:32`）。这是两个不同的数据库角色。
2. **`gcos_app` 口令来源不同且未轮换**：`gcos_app` 由 `0001_auth_tenant.sql` 的 DO guard 以**硬编码开发口令**创建，且 guard "只在首次创建时设置、已存在则不轮换"（26A:106）。26A §D 把 `ALTER ROLE gcos_app WITH PASSWORD :'app_password'` 列为**必须显式执行**的同步步骤；`26F:261-263`、`26H:506`、`26I:48` 反复记录该轮换与 `APP_DB_PASSWORD` 注入"**未执行 / BLOCKED / 需单独授权**"。
3. **Loader 只解决换行、不解决一致性**：003 的 CRLF/LF 安全 Loader 正确规范化了换行并把 `APP_PASSWORD` 别名映射为 `APP_DB_PASSWORD`，但它**无法、也没有**把 `db.env` 的 `APP_PASSWORD` 与 DB 侧 `gcos_app` 验证器对齐。003 报告 §2.4 明确："解析值无尾随/内部 CR；但认证仍失败，因此不能判定凭证可用。"

**收敛证据**：003 中 `adminPool`（管理凭证）路径全程成功（Fixture Seed、精确清理、G12、Catalog diff 0、残留 0），失败**唯一**发生在 `appPool` 的 `gcos_app` 认证 `28P01`。这证明不是网络 / URL / 库名 / 容器 / 结构 / 权限的问题，而是**仅作用于 `gcos_app` 这一应用身份的凭证分支**。

### 3.2 证据等级

| 结论要素 | 等级 | 依据 |
|---|---|---|
| 链路接线（Loader / URL / Pool / 别名 / fail-closed）正确 | **DIRECT（直接静态证据）** | 逐行源码 + 行号，可复现 |
| 初始化脚本把 `APP_PASSWORD` 绑定到 `gcos_test_app` | **DIRECT** | `01-create-test-role-db.sh:4-6` 脱敏原文 |
| `gcos_app` 由 0001 硬编码口令创建、guard 不轮换 | **DIRECT** | `0001_auth_tenant.sql:13-14` + 26A:106 |
| 轮换 / `APP_DB_PASSWORD` 注入未执行 | **DIRECT（历史报告记录）** | 26F:261-263、26H:506、26I:48、26A:378 |
| `adminPool` 成功 / `appPool` 失败的分叉 | **DIRECT（003 执行报告）** | 003 报告 §4/§5/§6 |
| "注入值 ≠ DB 验证器" 的最终判定 | **INDIRECT / UNKNOWN** | 任务书禁止读取验证器、比较明文、尝试认证 |

> 因此，本报告**不**给出"数据库角色密码错误"的断言（任务书禁止），而给出"**凭证链未同步 / 一致性未证明**"这一静态可支持的最高结论。根因的最后一环（验证器实际状态）在本任务授权边界内**无法确定**——这正是最终状态为 `PARTIAL` 的依据。

---

## 4. 已排除的原因

| # | 已排除原因 | 排除依据 |
|---|---|---|
| 1 | CRLF 换行导致 `APP_DB_PASSWORD` 带尾随 `\r`（第二轮 002 的问题） | 003 Loader 已 CRLF/LF 规范化；003 报告 §2.4 `TRAILING_CR=false INTERNAL_CR=false` |
| 2 | `APP_PASSWORD` 与 `APP_DB_PASSWORD` 别名冲突 | canonical 键优先（test-db.config.ts:109-116） |
| 3 | Loader 未把值写入 `process.env` | `env[key] = value`（144-148）；`APP_DB_PASSWORD_PRESENT=True` |
| 4 | `TEST_DATABASE_URL` 缺失 / 格式错误 / 危险库名 | fail-closed 校验（189-259）；配置层若失败不会进入 CartService |
| 5 | `createHarnessPools()` 用错 connectionString | 明确使用 `config.appConnectionString`（harness.ts:195） |
| 6 | `withTenant()` 重新构造凭证或用错 Pool | 仅 `pool.connect()`（database.module.ts:57），接收传入 Pool |
| 7 | 生产 `buildConnectionString()` 默认回退污染测试连接 | Harness/test 未 import 它；走 `test-db.config` 单一来源 |
| 8 | Fixture Seed 失败 / 事务 / `store_tenant_active_uq` | 003 报告：Fixture Seed 成功、无 `FIXTURE_SEED_FAILURE` |
| 9 | `public_store_index` 清理残留 | 003 报告：执行后全局 count 0，前后 diff 0 |
| 10 | Fixture 残留非零 | 003 报告：14 张表全局计数 0 |
| 11 | G12 / Catalog / RLS / Trigger 漂移 | 003 报告：G12 前后 Catalog diff 0、G12 复验 PASS |
| 12 | 容器 / 端口 / 网络 / 数据库不可用 | 003 前置：`running/healthy`、TCP EXIT 0；且 `adminPool` 连接成功 |
| 13 | T2–T12 或选择器误执行 | 003：12 total / 1 failed / 11 skipped，选择器唯一匹配 |

---

## 5. 尚无法确认的原因（受本任务安全边界限制）

| # | 尚无法确认 | 为何不能确认 |
|---|---|---|
| 1 | DB 侧 `gcos_app` 当前验证器的实际值 / 哈希算法（SCRAM / MD5） | 禁止读取 `pg_authid`、禁止导出验证器 |
| 2 | `db.env` 的 `APP_PASSWORD`、临时 env 的 `APP_DB_PASSWORD`、DB 内 `gcos_app` 验证器三者是否相等 | 禁止比较明文密码；临时 env 文件已清理（`TEMP_CLEANUP=PASS`） |
| 3 | 历史上是否曾在未记录位置执行过 `ALTER ROLE gcos_app` | 静态归档可能不完整；无运行态证据 |
| 4 | URL percent-encoding / 特殊字符在 `URL` → `pg` 客户端认证间的行为差异 | 需运行态观测，禁止认证尝试 |
| 5 | `pg_hba.conf` 认证方法、`password_encryption`、连接级覆盖 | 需连接数据库或读取容器内配置 |
| 6 | 真实运行态 `process.env` 是否存在本 shell 之外的旧值或注入覆盖 | 静态检查无法枚举运行态进程环境 |
| 7 | 临时 CRLF env 文件中 `APP_DB_PASSWORD` 的**具体来源**（是 `db.env` 的 `APP_PASSWORD` 还是另造值） | 值未记录、文件已清理；仅元数据可见 |

---

## 6. 最小修复建议及其授权边界

> **本节仅为建议，本任务不实施任何修改。** 所有涉及数据库写操作、角色口令、环境文件、源码或测试重跑的动作，均需**创始人另行书面批准后**由独立任务执行。

### 建议 R1（最小、优先）：在隔离库内显式同步 `gcos_app` 凭证

- 依据：26A §D 已设计好该步骤（`ALTER ROLE gcos_app WITH PASSWORD :'app_password'`），但从未执行。
- 方式：由 `gcos_test_admin` 以 `psql -v ON_ERROR_STOP=1 -v app_password="$APP_PASSWORD"` 执行，口令**仅从 `.gcos_pg16_env/db.env` 读取，不进入命令行 / 日志 / 报告 / 备份总包**。
- 前置：G12 只读验收 PASS、执行前逻辑备份可读取、容器 / 库身份核验通过。
- 验收：角色属性断言（`rolcanlogin=true`，`rolsuper/rolbypassrls/rolcreatedb/rolcreaterole=false`），再以**只读方式**验证 `gcos_app` 能否认证（需单独授权，不得在本任务内做）。
- 授权边界：需新任务 `GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-001`（建议名），明确授权数据库写与口令轮换。

### 建议 R2（配套）：统一身份映射，消除 `gcos_test_app` / `gcos_app` 二义

- 明确 `gcos_test_app`（初始化 DB Owner）与 `gcos_app`（应用测试身份 / RLS 边界）的职责，在报告与设计文档中固定映射。
- 评估是否把 `db.env` 拆为 `POSTGRES_PASSWORD`（管理）、`APP_PASSWORD`（`gcos_app` 应用口令）并**在初始化脚本中同时对 `gcos_app` 设置**，避免再次出现"初始化绑定到 A、应用连接用 B"。
- 授权边界：涉及初始化脚本 / 环境文件修改，需单独任务与授权。

### 建议 R3（门禁加固）：移除 `database.module.ts` 默认开发口令回退

- `buildConnectionString()` 的 `APP_DB_PASSWORD ?? '<开发默认>'` 与 `POSTGRES_DB ?? 'gcos_dev'` 应改为 fail-closed（缺失即抛错），使所有路径都不存在隐式默认凭证。
- 该问题在 `26F:262`、`26H:506` 已列为未完成门禁项。
- 授权边界：属源码修改，需单独任务与授权；本次未修改。

### 建议 R4（验证顺序）：先做"连接门禁"再做 CART-T1

- 在凭证同步完成后，先执行一次性只读/最小化 `gcos_app` 连接门禁（仅验证认证是否成功，不跑业务测试），确认 `28P01` 消除后，再重新授权执行 CART-T1。
- 避免再次出现"直接重跑集成测试 → 认证失败 → 触发停止条件"的循环。
- 授权边界：CART-T1 重跑必须等待创始人下一阶段授权。

---

## 7. 检查文件 SHA-256

来源：`ALLOWED_FILES_SHA256.csv`（#342 基线），本轮复核 **12/12 全部一致（ALL_UNCHANGED=True）**。

| 文件 | SHA-256 | 字节 |
|---|---|---|
| `apps/api/src/db/test-db.config.ts` | `49128b3db2674c3a2afcf7e5e26f94603c82c0ab562e3e74d934a29aaac50fcd` | 10685 |
| `apps/api/src/db/test-db.config.test.ts` | `903e4c9efbc4ef4a38d99b5bada0c4b2e47f5f8b1d662bee26a0deff70498d01` | 14937 |
| `apps/api/src/cart/cart.postgres.integration.harness.ts` | `6d191d3f30f2813920a33d2d4cdee1b18aded31c63d96c19a83c11d0f714fb71` | 21461 |
| `apps/api/src/cart/cart.postgres.integration.test.ts` | `242f56d8db21af855fd7205714eb2df19fcb5c07dfe51b4f6424289cb0328877` | 16288 |
| `apps/api/src/db/database.module.ts` | `06c53d6e5d42f67ea1910caac73e42eba55172baad9ad1fd53db7cbc557d4bbd` | 2348 |
| `apps/api/src/cart/cart.service.ts` | `2edca953824f981eb64c9bb669e754f307cff6d1dbcc14b040964fce634783f0` | 8206 |
| `C:/Users/Administrator/.gcos_pg16_env/01-create-test-role-db.sh` | `152bfd5e8bcbb6cfe8a61a62e7a7cb57efe05e617966cb18098fa90f193403fc` | 304 |
| `C:/Users/Administrator/.gcos_pg16_env/db.env` | `cb0f1c563039fb832af3f36f15d6e54f4e9a202f1c54fde2943dc801ab81dbc5` | 121 |
| `.../pre_T1T12_002_20261129_182033.dump` | `86a0f4d0ecb144356484c1d2fc12758d3938c6721387b530e099a2d72ddb09a2` | 203416 |
| `.../pre_T1T12_20261129_174032.dump` | `35fde6832ed96f3ab3e04ca033070e3530679e9e6ca4569be463c93ca749ec5f` | 203416 |
| `.../pre_cart_t1_003_20261129_185308.dump` | `4d85e775f83d841d4d63051dd22b2d097ccd51f0bedb972d45485cf0408ffb18` | 203416 |
| `.../pre_public_store_index_recovery_20261129_182940.dump` | `d6c0f020786c48eab2bc3d6b769497f2c25a41a48768f5bdd9be982dac5608aa` | 203550 |

---

## 8. 原始证据及报告 SHA-256

证据目录：`docs/recovery/post-zip-history/GCOS_MVP05_S2_APP_DB_CREDENTIAL_CHAIN_DIAGNOSTIC_001_EVIDENCE/`

| 证据文件 | 说明 |
|---|---|
| `ALLOWED_FILES_SHA256.csv` | 12 份检查文件 SHA 基线 |
| `SOURCE_LINES_SANITIZED.txt` | 6 份允许源码共 2090 行逐行脱敏副本（含行号） |
| `ENV_DIR_METADATA.txt` | `.gcos_pg16_env` 非秘密元数据（键名 / 长度 / CRLF / CR 状态） |
| `INIT_REFERENCES_SANITIZED.txt` | 初始化脚本与 `db.env` 的脱敏引用行 |
| `ROLE_REFERENCES_SANITIZED.txt` | infrastructure 静态角色 / 凭证引用追踪（已修正残留，见 §0.1） |
| `CHAIN_LINKS_STATIC_VERIFICATION.txt` | 完整链路图 + 12 环逐环 PASS/FAIL/UNKNOWN 矩阵 |
| `SANITIZE_AND_SCAN.py` | 证据脱敏修复 + 全目录秘密扫描脚本（不含明文） |
| `SECRET_LEAK_CHECK.txt` | 全目录扫描结果（PASS / 0 命中） |
| `EVIDENCE_REDACTION_NOTE.txt` | 证据卫生修正说明 |

各证据文件与本报告本体的最终 SHA-256 清单位于本报告所在目录（`docs/recovery/post-zip-history/`）：

- `docs/recovery/post-zip-history/GCOS_MVP05_S2_APP_DB_CREDENTIAL_CHAIN_DIAGNOSTIC_001_SHA256.csv`

> 该清单在报告落盘后生成，共 22 行（12 检查文件 + 9 证据文件 + 1 报告本体），包含本报告自身的 SHA-256；清单自身不自引用，报告内亦不自引用自身哈希，符合"原始证据及报告 SHA-256"要求且不产生循环依赖。清单文件本身不在清单内列哈希。

---

## 9. 最终状态与停止声明

### 最终状态

**PARTIAL — ROOT CAUSE NOT FULLY DETERMINED**

判定理由：

- 已完成凭证链 12 个环节的静态检查，定位到**结构性缺口**（初始化绑定 `gcos_test_app` vs 应用固定 `gcos_app`；`gcos_app` 硬编码开发口令未轮换；26A/26F/26H/26I 记录轮换与注入未执行），并以 003 的 `adminPool` 成功 / `appPool` 失败分叉把故障收敛到 `gcos_app` 凭证分支。这些都是**直接静态证据**。
- 但按任务书约束，**不得读取 / 比较 DB 侧验证器、不得比较明文密码、不得尝试认证**，因此无法把结论推进到"验证器不一致"这一最终事实判定；任务书"一、已知事实"也明确"未证明当前 `APP_DB_PASSWORD` 与数据库初始化时设置的凭证一致"。
- 故不能报 `PASS`（诊断虽完成，但根因最后一环不可判定），也不属于 `BLOCKED`（诊断未被阻断，全部检查均已完成），`PARTIAL` 为唯一准确状态。

### 停止声明

- 本任务**已完成静态诊断**，现立即停止。
- 未自行修改源码、未执行数据库连接、未重跑 CART-T1、未修改任何角色 / 口令 / 环境文件 / Migration / RLS / Policy / Trigger / 权限。
- 修复建议见 §6，均**等待创始人另行书面授权**后由独立任务执行。
- 完成后按项目强制备份制度执行非破坏性收尾备份（不改变任何业务文件）。

---

*本报告为静态诊断产物；不代表 CART-T1 已通过，也不代表任何数据库状态已被验证。*
