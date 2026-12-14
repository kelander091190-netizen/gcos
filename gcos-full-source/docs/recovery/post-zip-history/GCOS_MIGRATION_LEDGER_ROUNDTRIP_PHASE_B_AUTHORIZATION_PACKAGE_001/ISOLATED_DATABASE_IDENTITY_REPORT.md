# 隔离数据库身份报告

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-PHASE-B-AUTHORIZATION-PACKAGE-001`  
**方法：** 仅使用既有文档/日志；未连接 PostgreSQL/Redis，未执行 SQL，未读取或输出秘密  
**结论：** `ISOLATION IDENTITY: PROVEN AT DOCUMENT LEVEL / UNKNOWN AT LIVE LEVEL`

---

## 1. 隔离实例身份（文档级 VERIFIED）

| 维度 | 证据值 | 主要来源 |
|---|---|---|
| 容器名 | `gcos-mvp05-s2-pg16-test` | `23_GCOS_POSTGRES_16_6_ISOLATED_TEST_ENVIRONMENT_PROVISIONING_REPORT.md` D 节；`G1_READ_ONLY_POSTGRES_ENVIRONMENT_INSPECTION.md` 二节 |
| 容器 ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | 同上 |
| Hostname | `gcos-pg16-test` | 23 号报告 D 节 |
| 镜像 / 版本 | `postgres:16.6`，`postgres:16.6 (Debian 16.6-1.pgdg120+1)` | 23 号报告 C/E 节 |
| 镜像 digest | `sha256:557fea37…b802f36`（按 digest 固定，非 `latest`） | 23 号报告 C 节 |
| 库名 | `gcos_mvp05_s2_test`（冻结隔离库）；运行态 `gcos_mvp05_rt_test`；Down 一次性 `gcos_mvp05_rt_down_test` | 23 号报告 D 节；`RUNTIME_INTEGRATION_FINAL_REPORT.md` 第 2 节 |
| 端口 | `127.0.0.1:55432 -> 5432/tcp`，非 5432 默认端口，仅 loopback | 23 号报告 D/G 节 |
| 数据卷 | `gcos-mvp05-s2-pg16-test-data` → `/var/lib/postgresql/data`；init 目录只读 bind mount | 23 号报告 D 节；G1 四节 |
| 用途标签 | `gcos.project=GCOS`、`gcos.purpose=mvp05-s2-cart-pg16-test`、`gcos.ephemeral=true` | 23 号报告 D 节；G1 3.2 |
| 管理/应用角色 | `gcos_test_admin`；`gcos_test_app`（`rolsuper=f, rolbypassrls=f, rolcreatedb=f, rolcreaterole=f`）；运行态使用隔离实例同步的 `gcos_app` | 23 号报告 D/E 节 |
| 生命周期 | `RestartPolicy=no`，一次性环境；容器删除不等于卷删除 | 23 号报告 D/J 节 |

关键原文短句：

```text
端口仅绑定 127.0.0.1:55432 -> 5432/tcp，未使用 0.0.0.0，无公网暴露。
生产/云端/共享数据库连接：无。
gcos.ephemeral=true
所有运行态证据均来自本地隔离容器；未连接生产数据库、生产 Redis、支付 Provider、邮件服务或云资源。
```

---

## 2. 非生产证明

### 2.1 已证明部分

- 命名与用途标签显式为 `mvp05-s2`、`pg16-test`、`gcos.ephemeral=true`。
- 独立命名卷、仅本地回环端口、与生产默认 `5432/gcos_dev` 不一致。
- 23 号报告 G/H 节明确“生产/云端/共享数据库连接：无”，“是否连接生产、云端、共享或真实商户数据库：否”。
- 22 号报告证明该隔离环境并非预先存在的生产实例：当时 `BLOCKED`，本机无可证明、可连接、可隔离的本地 PG 16.6 环境。
- `RUNTIME_INTEGRATION_PREFLIGHT.md`：`生产数据库 / 生产 Redis: PROHIBITED`。
- `FOUNDER_APPROVAL_DR_MLR_ROUNDTRIP_001.md`：`生产数据库/Redis: NOT AUTHORIZED`。

### 2.2 未证明部分（必须保留为 UNKNOWN）

```text
当前实时容器是否 running/healthy: UNKNOWN
当前实时端口绑定是否仍为 127.0.0.1:55432: UNKNOWN
当前实时卷挂载是否仍存在: UNKNOWN
当前实时目标库是否可连接: UNKNOWN
```

原因：本任务严格禁止连接 PostgreSQL/Redis；23 号报告 J 节明示 `--restart no`，宿主机/容器重启后不会自动恢复。文档证据止于 2026-12-02，不能升级为“当前 PASS”。

### 2.3 条件 C1 — 实时身份预检

在创始人明确授权 Phase B 后，第一步必须执行只读身份预检：

```text
容器: gcos-mvp05-s2-pg16-test
端口: 127.0.0.1:55432
库名: 由创始人指定（三选一）
卷: gcos-mvp05-s2-pg16-test-data
绑定: 无 0.0.0.0 / 无公网
凭证: 仅隔离测试键，无生产凭证
任一失败: STOP — BLOCKED
```

---

## 3. 连接配置来源（脱敏）

仅列路径、键名、优先级与 fail-closed 行为；**未读取或输出任何口令、DSN、密钥值**。

### 3.1 关键文件

- `apps/api/src/db/database.config.ts`
  - `loadRuntimeDatabaseConfig()`、`loadIsolatedTestDatabaseConfig()`、`parseProfile()`。
  - `isolated-test` profile 被运行时池拒绝，必须使用隔离测试入口。
  - 注释明确：运行时配置无 host/port/database/user/password 默认值。
- `apps/api/src/db/test-db.config.ts`
  - test-only 入口，`RUN_DB_TESTS` gate。
  - `Missing / malformed / illegal target => fail closed (throw); never fall back.`
  - `This module never logs a credential or a full connection string.`
  - 目标库 allowlist：`gcos_test`、`gcos_mvp05_s2_test`、`gcos_mvp05_rt_test`。
  - 危险标记含 `gcos_dev`、`staging`、`production`。
- `apps/api/src/db/db-env-keys.ts`
  - 规范口令键：`APP_DB_PASSWORD`。
  - `APP_PASSWORD` 仅在显式 env 文件解析时作为别名映射；`process.env.APP_PASSWORD` 不被读取。

### 3.2 键契约

```text
CANONICAL PASSWORD KEY: APP_DB_PASSWORD
LEGACY FILE ALIAS: APP_PASSWORD
MAPPED BY: mapAppPasswordEnvKey()
PROCESS ENV ALIAS: NOT ACCEPTED
ERROR MESSAGE BOUNDARY: 仅键名/错误类别；无口令值、完整连接串、traceback、环境变量值
```

### 3.3 与生产配置的分离

`CONNECTION_PARAMETER_REPORT.md` 记录：生产 `DatabaseModule` 默认 `127.0.0.1:5432/gcos_dev` 与隔离目标 `MISMATCH`；隔离目标必须显式注入。`DB_CONFIG_SOURCE_REPORT.md` 记录修复后生产/开发入口“源码无默认值”。

---

## 4. Redis 依赖判定

```text
LEDGER ROUNDTRIP REDIS DEPENDENCY: NOT REQUIRED
BUYER CHECKOUT RUNTIME REDIS DEPENDENCY: PARTIAL
```

- Buyer Checkout 运行态曾使用 `gcos-rt-redis`、`redis:7-alpine`、`127.0.0.1:16379`，用于 fail-closed 限流。
- `redis-rate-limit.store.ts` 使用已有 ioredis client 的 Lua 原子计数；模块自身不创建连接。
- `buyer-checkout.runtime.integration.test.ts` 通过 `.overrideGuard(RateLimitGuard)` 绕过限流，4/4 运行态验收本身不依赖 Redis 在线。
- Phase A 与独立审计报告均明确未连接 Redis；V2 控制文件、执行器、validator 调用链中无 Redis。

因此 Redis **不是** 本轮 Migration Ledger `UP → DOWN → UP` 的前置条件。不得把“生产 Redis: NOT AUTHORIZED”误读为“需要 Redis”。

---

## 5. 证据清单

| # | 文件 | 关键段落 |
|---|---|---|
| 1 | `docs/recovery/post-zip-history/23_GCOS_POSTGRES_16_6_ISOLATED_TEST_ENVIRONMENT_PROVISIONING_REPORT.md` | A/C/D/G/H/J |
| 2 | `docs/recovery/post-zip-history/22_GCOS_LOCAL_POSTGRES_ISOLATED_ENVIRONMENT_RECOVERY_REPORT.md` | 1–24、61–84、126–148 |
| 3 | `docs/recovery/post-zip-history/G1_READ_ONLY_POSTGRES_ENVIRONMENT_INSPECTION.md` | 二、3.2、四、五、八、十二 |
| 4 | `docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/RUNTIME_INTEGRATION_PREFLIGHT.md` | 61–91 |
| 5 | `docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/RUNTIME_INTEGRATION_FINAL_REPORT.md` | 11–42、115–128 |
| 6 | `docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/RUNTIME_INTEGRATION_TEST.log` | 12–19 |
| 7 | `docs/recovery/post-zip-history/GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001/DB_CONFIG_SOURCE_REPORT.md` | 14–76 |
| 8 | `docs/recovery/post-zip-history/GCOS_FIRST_COMMERCIAL_RELEASE_GCOS_APP_AUTH_READONLY_DIAGNOSTIC_001/CONNECTION_PARAMETER_REPORT.md` | 30–62 |
| 9 | `apps/api/src/db/test-db.config.ts` | 8–40、181–204 |
| 10 | `apps/api/src/db/database.config.ts` | 148–260 |
| 11 | `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_REPAIR_001/PHASE_A_FINAL_REPORT.md` | 123–135 |

---

## 6. 最终判定

```text
DOCUMENT-LEVEL ISOLATION IDENTITY: VERIFIED
NON-PRODUCTION INTENT: VERIFIED
LIVE ISOLATION STATE: UNKNOWN — NOT CHECKED BY DESIGN
SECRET EXPOSURE: NONE
REDIS REQUIRED FOR ROUNDTRIP: NO
LIVE PRECHECK REQUIRED: YES — CONDITION C1
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
```
