# Target Database Final Identity — Gate Closure

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-PRE-EXECUTION-GATE-CLOSURE-001`  
**性质：** 只读身份收敛；不连接 PostgreSQL/Redis，不读取或输出秘密  
**结论：** `DOCUMENT-LEVEL IDENTITY: PROVEN` / `LIVE IDENTITY: UNKNOWN` / `UNIQUE TARGET DATABASE: PENDING FOUNDER SELECTION`

---

## 1. 隔离实例身份（文档级 VERIFIED）

| 维度 | 固定值 | 证据边界 |
|---|---|---|
| 容器名 | `gcos-mvp05-s2-pg16-test` | 既有 23 号环境报告、G1 只读检查报告 |
| 容器 ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | 既有历史记录；实时是否仍存在 `UNKNOWN` |
| Hostname | `gcos-pg16-test` | 文档级 |
| 镜像 | `postgres:16.6`，按 digest 固定，非 `latest` | 文档级 |
| PostgreSQL 版本 | `16.6 (Debian 16.6-1.pgdg120+1)` | 文档级 |
| 端口绑定 | `127.0.0.1:55432 -> 5432/tcp` | 文档级；仅 loopback，非 `0.0.0.0` |
| 数据卷 | `gcos-mvp05-s2-pg16-test-data -> /var/lib/postgresql/data` | 文档级；独立命名卷 |
| init 目录 | 只读 bind mount | 文档级 |
| 用途标签 | `gcos.project=GCOS`、`gcos.purpose=mvp05-s2-cart-pg16-test`、`gcos.ephemeral=true` | 文档级 |
| 管理/应用角色 | `gcos_test_admin`、`gcos_test_app`；运行态隔离实例同步的 `gcos_app` | 文档级 |
| 生命周期 | `RestartPolicy=no`；容器删除不等于卷删除 | 文档级 |
| 生产连接 | 既有证据明示“生产/云端/共享数据库连接：无” | 文档级 |

```text
DOCUMENT-LEVEL NON-PRODUCTION INTENT: VERIFIED
DOCUMENT-LEVEL ISOLATION BOUNDARY: VERIFIED
LIVE RUNNING/HEALTHY: UNKNOWN
LIVE PORT BINDING: UNKNOWN
LIVE VOLUME MOUNT: UNKNOWN
LIVE TARGET DATABASE CONNECTIVITY: UNKNOWN
```

实时未知的原因是本任务明确禁止连接或补查，且容器不自动重启；不能把历史文档证据升级为当前 PASS。

---

## 2. 候选目标库与唯一选择状态

授权包允许的三个候选库：

| 候选库 | 既有用途 | 是否默认 |
|---|---|---|
| `gcos_mvp05_s2_test` | 冻结隔离库；历史 step 1–14 执行证据所在 | 否 |
| `gcos_mvp05_rt_test` | 运行态隔离验证库；历史 0016–0022 账本/结构证据 | 否 |
| `gcos_mvp05_rt_down_test` | Down 一次性/可弃库证据 | 否 |

```text
UNIQUE TARGET DATABASE: NOT SELECTED
SELECTING AUTHORITY: FOUNDER ONLY
EXECUTOR-DEFAULT TARGET: NONE
ALLOWLIST ENFORCED BY scripts/migration_ledger_executor_v2.py:
  gcos_mvp05_s2_test
  gcos_mvp05_rt_test
  gcos_mvp05_rt_down_test
```

创始人尚未在 Gate Closure 任务中指定唯一目标库。执行方不得推定、不得轮换、不得把历史“可弃库”当默认。若最终授权文件未写明唯一库名，C2 未关闭，必须停止。

---

## 3. 明确禁止连接或使用的目标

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

不得把“生产 Redis: NOT AUTHORIZED”误解为本轮需要 Redis。

---

## 4. 配置来源与秘密边界

仅列路径、键名和 fail-closed 行为；本轮未读取或输出任何口令、DSN、密钥值。

```text
CANONICAL PASSWORD KEY: APP_DB_PASSWORD
LEGACY FILE ALIAS: APP_PASSWORD
PROCESS ENV ALIAS: NOT ACCEPTED
MAPPED BY: mapAppPasswordEnvKey()
ERROR BOUNDARY: 仅键名/错误类别；无口令值、完整连接串、traceback 或环境变量值
```

相关源码：

- `apps/api/src/db/database.config.ts`：运行时配置无 host/port/database/user/password 默认值；`isolated-test` profile 被运行时池拒绝。
- `apps/api/src/db/test-db.config.ts`：test-only 入口，`RUN_DB_TESTS` gate；目标库非法即 fail closed；allowlist 含三候选库。
- `apps/api/src/db/db-env-keys.ts`：规范口令键 `APP_DB_PASSWORD`。

---

## 5. 授权后实时身份预检清单

在创始人明确授权 Phase B 且指定目标库后，执行任何 Migration 前必须完成：

```text
1. 容器身份为 gcos-mvp05-s2-pg16-test。
2. 容器 running/healthy。
3. host 为 127.0.0.1:55432，非 0.0.0.0，无公网绑定。
4. 卷为 gcos-mvp05-s2-pg16-test-data。
5. 目标库等于创始人指定库，且属于三库 allowlist。
6. 库名/标签无生产、云端、共享、merchant production 语义。
7. 仅使用隔离测试凭证，不使用生产凭证。
8. 不得连接 Redis、支付 Provider、邮件或云资源。
9. 任一字段不符：STOP — BLOCKED。
```

---

## 6. 最终判定

```text
DOCUMENT-LEVEL ISOLATION IDENTITY: VERIFIED
NON-PRODUCTION INTENT: VERIFIED
LIVE ISOLATION STATE: UNKNOWN — NOT CHECKED BY DESIGN
UNIQUE TARGET DATABASE: PENDING FOUNDER SELECTION
EXECUTOR MAY NOT CHOOSE DEFAULT: YES
SECRET EXPOSURE: NONE
REDIS REQUIRED: NO
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
FINAL AUTHORIZATION STATE: READY WITH CONDITIONS
```
