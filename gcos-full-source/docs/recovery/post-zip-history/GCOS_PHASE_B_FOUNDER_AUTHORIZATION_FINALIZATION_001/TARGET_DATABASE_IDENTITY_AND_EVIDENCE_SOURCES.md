# 目标数据库身份及证据来源

**任务编号：** `GCOS-PHASE-B-FOUNDER-AUTHORIZATION-FINALIZATION-001`  
**性质：** 基于既有文档证据的签署准备整理  
**边界：** 未连接 PostgreSQL/Redis；未执行 SQL、DDL、DML 或 Migration；未读取或输出任何口令、DSN 或密钥值  
**结论：** `DOCUMENT-LEVEL IDENTITY: VERIFIED` / `LIVE IDENTITY: UNKNOWN` / `UNIQUE TARGET DATABASE: PENDING FOUNDER SELECTION`

---

## 1. 隔离实例身份（文档级 VERIFIED）

| 维度 | 值 | 证据等级 |
|---|---|---|
| 容器名 | `gcos-mvp05-s2-pg16-test` | 文档级 VERIFIED |
| 容器 ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | 历史文档 VERIFIED；实时存在性 UNKNOWN |
| Hostname | `gcos-pg16-test` | 文档级 VERIFIED |
| 镜像 | `postgres:16.6`，按 digest 固定，非 `latest` | 文档级 VERIFIED |
| PostgreSQL 版本 | `16.6 (Debian 16.6-1.pgdg120+1)` | 文档级 VERIFIED |
| 端口绑定 | `127.0.0.1:55432 -> 5432/tcp` | 文档级 VERIFIED；仅 loopback |
| 数据卷 | `gcos-mvp05-s2-pg16-test-data -> /var/lib/postgresql/data` | 文档级 VERIFIED；独立命名卷 |
| init 目录 | 只读 bind mount | 文档级 VERIFIED |
| 用途标签 | `gcos.project=GCOS`、`gcos.purpose=mvp05-s2-cart-pg16-test`、`gcos.ephemeral=true` | 文档级 VERIFIED |
| 管理/应用角色 | `gcos_test_admin`、`gcos_test_app`；运行态隔离实例同步的 `gcos_app` | 文档级 VERIFIED |
| 生命周期 | `RestartPolicy=no`，容器不自动重启；删除容器不等于删除卷 | 文档级 VERIFIED |
| 生产连接 | 既有证据明示“生产/云端/共享数据库连接：无” | 文档级 VERIFIED |

```text
DOCUMENT-LEVEL NON-PRODUCTION INTENT: VERIFIED
DOCUMENT-LEVEL ISOLATION BOUNDARY: VERIFIED
LIVE RUNNING/HEALTHY: UNKNOWN
LIVE PORT BINDING: UNKNOWN
LIVE VOLUME MOUNT: UNKNOWN
LIVE TARGET DATABASE CONNECTIVITY: UNKNOWN
```

实时状态保持 `UNKNOWN`，原因不是证据缺失，而是本任务明确禁止连接或补查，且历史证据显示容器 `RestartPolicy=no`。任何历史文档证据都不得升级为当前实时 PASS。

---

## 2. 唯一目标库选择项

| 候选库 | 既有用途 | 是否默认 |
|---|---|---|
| `gcos_mvp05_s2_test` | 冻结隔离库；历史 step 1–14 执行证据所在 | 否 |
| `gcos_mvp05_rt_test` | 运行态隔离验证库；历史 0016–0022 账本/结构证据 | 否 |
| `gcos_mvp05_rt_down_test` | Down 一次性/可弃库证据 | 否 |

```text
UNIQUE TARGET DATABASE: PENDING FOUNDER SELECTION
SELECTING AUTHORITY: FOUNDER ONLY
EXECUTOR-DEFAULT TARGET: NONE
ALLOWLIST:
  gcos_mvp05_s2_test
  gcos_mvp05_rt_test
  gcos_mvp05_rt_down_test
```

执行方不得推定默认库，不得轮换目标库，不得把 `gcos_mvp05_rt_down_test` 当作默认，不得在签署后自行切换到其他候选库。

---

## 3. 禁止连接或使用的目标

```text
PRODUCTION DATABASE: PROHIBITED
  默认生产参数 127.0.0.1:5432/gcos_dev：禁止
  任何 cloud/shared/merchant production database：禁止
  任何包含 gcos_dev / staging / production 标记的目标：禁止

OTHER TEST DATABASES: PROHIBITED
  未由创始人指定的其他候选库：禁止
  超出三库 allowlist 的任何库：禁止

SERVICES: PROHIBITED
  生产 Redis：禁止
  支付 Provider：禁止
  真实资金/退款：禁止
  邮件/用户通知：禁止
  云部署：禁止
  S6–S8：禁止
```

Redis 对 Ledger Roundtrip 不是必需依赖：

```text
LEDGER ROUNDTRIP REDIS DEPENDENCY: NOT REQUIRED
```

---

## 4. 连接配置与秘密边界

仅列键名和 fail-closed 行为；未读取或输出任何口令值、DSN 或密钥。

```text
CANONICAL PASSWORD KEY: APP_DB_PASSWORD
LEGACY FILE ALIAS: APP_PASSWORD
PROCESS ENV ALIAS: NOT ACCEPTED
MAPPED BY: mapAppPasswordEnvKey()
ERROR BOUNDARY: 仅键名/错误类别；无口令值、完整连接串、traceback 或环境变量值
```

相关源码路径：

- `apps/api/src/db/database.config.ts`
- `apps/api/src/db/test-db.config.ts`
- `apps/api/src/db/db-env-keys.ts`

授权后实时预检必须使用隔离测试凭证；不得使用生产凭证；任一字段不符即 `STOP — BLOCKED`。

---

## 5. 证据来源索引

### 5.1 Gate Closure 直接来源

| 文件 | 用途 |
|---|---|
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PRE_EXECUTION_GATE_CLOSURE_001/C1_C7_GATE_CLOSURE_MATRIX.md` | C1–C7 原文、状态与关闭标准 |
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PRE_EXECUTION_GATE_CLOSURE_001/TARGET_DATABASE_FINAL_IDENTITY.md` | 唯一目标库状态、文档级身份、实时 UNKNOWN |
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PRE_EXECUTION_GATE_CLOSURE_001/HISTORICAL_LEDGER_STATE_RECONCILIATION.md` | 历史账本状态、真实库 UNKNOWN、旧 APPLIED 处理规则 |
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PRE_EXECUTION_GATE_CLOSURE_001/DESTRUCTIVE_DOWN_IMPACT_MATRIX.csv` | 24 项 DOWN 风险矩阵 |
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PRE_EXECUTION_GATE_CLOSURE_001/FINAL_ROUNDTRIP_EXECUTION_PLAN.md` | 授权后唯一执行计划、门禁、STOP 原则 |
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PRE_EXECUTION_GATE_CLOSURE_001/PHASE_B_FINAL_AUTHORIZATION_REQUEST.md` | 前一轮授权请求与签署栏口径 |
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PRE_EXECUTION_GATE_CLOSURE_001/INDEPENDENT_READONLY_REVIEW.md` | Gate Closure 独立复核 PASS WITH NON-BLOCKING FINDINGS |

### 5.2 Phase B 授权包来源

| 文件 | 用途 |
|---|---|
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_AUTHORIZATION_PACKAGE_001/PHASE_B_AUTHORIZATION_PACKAGE.md` | 七问、C1–C7、最终状态 `READY WITH CONDITIONS` |
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_AUTHORIZATION_PACKAGE_001/ISOLATED_DATABASE_IDENTITY_REPORT.md` | 隔离身份、非生产证明、配置来源、Redis 依赖 |
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_AUTHORIZATION_PACKAGE_001/DATABASE_BASELINE_EVIDENCE.md` | 注册/APPLIED/UNKNOWN/结构版本证据 |
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_AUTHORIZATION_PACKAGE_001/MIGRATION_0001_0022_EXECUTION_PLAN.csv` | 24 项 UP/DOWN 文件、SHA、顺序与风险 |
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_AUTHORIZATION_PACKAGE_001/UP_DOWN_ROUNDTRIP_STATE_MATRIX.md` | T1/T2/T3 状态矩阵 |
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_AUTHORIZATION_PACKAGE_001/FAILURE_AND_RECOVERY_PLAN.md` | 八类故障与人工恢复 |
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_AUTHORIZATION_PACKAGE_001/POST_ROUNDTRIP_ACCEPTANCE_PLAN.md` | 执行后验收 |

### 5.3 历史一手证据来源

| 文件 | 用途 |
|---|---|
| `docs/recovery/post-zip-history/23_GCOS_POSTGRES_16_6_ISOLATED_TEST_ENVIRONMENT_PROVISIONING_REPORT.md` | 容器、端口、卷、镜像、角色、非生产声明 |
| `docs/recovery/post-zip-history/22_GCOS_LOCAL_POSTGRES_ISOLATED_ENVIRONMENT_RECOVERY_REPORT.md` | 隔离环境建立前不可连接状态 |
| `docs/recovery/post-zip-history/G1_READ_ONLY_POSTGRES_ENVIRONMENT_INSPECTION.md` | 容器只读检查 |
| `docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/RUNTIME_INTEGRATION_PREFLIGHT.md` | 生产 DB/Redis 禁止边界 |
| `docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/RUNTIME_INTEGRATION_FINAL_REPORT.md` | 运行态隔离数据库使用记录 |
| `docs/recovery/post-zip-history/GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001/DB_CONFIG_SOURCE_REPORT.md` | 配置无默认值、fail closed |
| `docs/recovery/post-zip-history/GCOS_FIRST_COMMERCIAL_RELEASE_GCOS_APP_AUTH_READONLY_DIAGNOSTIC_001/CONNECTION_PARAMETER_REPORT.md` | 生产默认参数与隔离目标 MISMATCH |

---

## 6. 授权后实时身份预检清单

创始人签署并指定唯一目标库后，任何 Migration 执行前必须完成：

```text
1. 容器身份为 gcos-mvp05-s2-pg16-test。
2. 容器 running/healthy。
3. host 为 127.0.0.1:55432，非 0.0.0.0，无公网绑定。
4. 卷为 gcos-mvp05-s2-pg16-test-data。
5. 目标库等于创始人指定库，且属于三库 allowlist。
6. 库名/标签无生产、云端、共享、merchant production 语义。
7. 仅使用隔离测试凭证，不使用生产凭证。
8. 不连接 Redis、支付 Provider、邮件或云资源。
9. 任一字段不符：STOP — BLOCKED。
```

---

## 7. 最终判定

```text
DOCUMENT-LEVEL ISOLATION IDENTITY: VERIFIED
NON-PRODUCTION INTENT: VERIFIED
LIVE ISOLATION STATE: UNKNOWN — NOT CHECKED BY DESIGN
UNIQUE TARGET DATABASE: PENDING FOUNDER SELECTION
EXECUTOR MAY NOT CHOOSE DEFAULT: YES
SECRET EXPOSURE: NONE
REDIS REQUIRED: NO
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
FINALIZATION VERDICT: READY FOR FOUNDER SIGNATURE
```
