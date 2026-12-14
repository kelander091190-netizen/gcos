# 00 — 实施前置只读核对报告

- 任务：`GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-IMPLEMENTATION-001`
- 阶段：**实施前置（只读）**，依据任务书 §2.1 允许范围
- 执行时间：2026-12-15（本地）
- 唯一权威源：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 本阶段**未修改任何业务源码、配置、数据库结构或 Migration**
- 本阶段**未创建备份**（无真实代码变更，按既有工作约定）

---

## 0. 本阶段结论

| 核对项 | 任务书依据 | 结论 |
|---|---|---|
| GitHub 基线 HEAD | §2.2 | **MATCH** — 远端 HEAD = `ef14b8b7313cd3a97617f86523f4a022c6846021`，与任务书基线完全一致 |
| 远端交付代码 vs 权威源 | §2.2 | **MATCH** — 1007 个代码文件 blob SHA 逐项比对，0 缺失、0 不一致 |
| 远端交付文档 vs 权威源 | §2.2 | **1 项漂移** — 见 §3.3（本地新版未推送） |
| 官网分支独立性 | §2.2 | **保持独立** — `delivery/official-website-source-20261214` 未被触碰 |
| 冻结三哈希 | §2.4 | **MATCH** — 三个哈希与既有基线完全一致 |
| PG16 隔离环境 | §8.5 | **环境就绪，唯一阻断为凭据值错误** — 见 §5 |
| 备份方案 | §2.3 | **已就绪，未执行** — 见 §6 |

**关键发现**：任务书 §8.5 要求的 PG 28P01 根因，本次已**从"凭据不匹配、原因未定"进一步定位为确定根因**（见 §5.4）。环境本身完全可用，仅需提供正确的 `APP_DB_PASSWORD` 值即可解除阻断，**无需重建容器、无需重置密码、无需修改任何配置**。

---

## 1. GitHub 基线核对（§2.2）

### 1.1 远端分支清单（实时读取）

| 分支 | HEAD | 说明 |
|---|---|---|
| `delivery/full-source-20261214` | `ef14b8b7313c` | **任务书基线分支，当前 HEAD** |
| `delivery/official-website-source-20261214` | `d5d9645a5e16` | 官网源码分支，保持独立 |
| `main` | `aeeb3afde795` | 主干，未合并交付分支 |

### 1.2 基线分支提交链（近 5 条，全部为本团队自身提交）

```text
ef14b8b7313c  2026-12-14T17:43:17Z  Final doc consistency: remove stale stage/pending wording in PARTIAL_56 and EVID…
08bc63afa578  2026-12-14T17:37:50Z  ChatGPT audit round1 fixes: 56-item final classification (A=…
50e5b9681e57  2026-12-14T17:29:05Z  Correct EVIDENCE_INDEX §10 to reflect actual remote API commit…
5a46a25e980b  2026-12-14T17:28:02Z  GCOS unified closure phase1: six EVIDENCE files (backend/db/…
b272dc5f489b  2026-12-14T16:35:33Z  Sync unified-internal-closure revised reports: 136-ID baseli…
```

**结论**：不存在其他来源的未知提交，无需记录新 HEAD，无需处理合并冲突。

### 1.3 本地仓库状态

| 项 | 值 |
|---|---|
| 本地仓库根 | `GCOS_WORKSPACE_20261127/GCOS_PHASE30_REMEDIATION_GIT` |
| 本地分支 | `main` |
| 本地 HEAD | `982c2b36ed68`（落后于远端 `main` `aeeb3afde795`） |
| 未提交变更 | 1 项：`?? phase31/final-delivery/`（未跟踪目录，非本任务产生） |
| remote | `https://github.com/kelander091190-netizen/gcos.git` |

说明：交付分支 `delivery/full-source-20261214` 的历史提交经 REST Git Data API 直接写入远端，本地无对应 ref，故本地 `git branch -a` 不显示该分支。这是既有事实，不影响基线一致性结论。

---

## 2. 远端交付代码 vs E 盘权威源（§2.2）

### 2.1 比对方法

- 远端：GitHub REST API `git/trees/ef14b8b7…?recursive=1`，`truncated=false`，共 **3149 blob / 25,384,258 B**
- 交付目录前缀：`gcos-full-source/`
- 本地：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 比对口径：**Git blob SHA**（`sha1("blob <len>\0" + content)`）逐文件计算，与远端 tree 中记录的 blob SHA 比对

### 2.2 代码区比对结果

| 代码区 | 远端文件数 | 本地源码文件数 | blob SHA 不一致 | 本地缺失 |
|---|---|---|---|---|
| `apps` | 771 | — | **0** | **0** |
| `packages` | 38 | 38 | **0** | **0** |
| `infrastructure` | 123 | 123 | **0** | **0** |
| `scripts` | 58 | — | **0** | **0** |
| `tests` | 17 | — | **0** | **0** |
| **合计** | **1007** | **1056** | **0** | **0** |

**结论：远端 1007 个代码文件与 E 盘权威源内容 100% 一致，无任何漂移。**

### 2.3 本地多出的 49 个文件（分类说明，均非缺失）

| 类别 | 数量 | 说明 |
|---|---|---|
| 构建产物 | 6 | `apps/api/dist_pre_*_2026120x/`（历史构建快照） |
| 构建配置 | 10 | `tsconfig.*-build.json`、`vitest.config.ts`、`.eslintrc.cjs`、`postcss.config.mjs` |
| 前端静态资源 | 19 | `apps/web/public/**`（含 `official/`、`w3-demo/`、`brand/`） |
| 构建缓存 | 2 | `next-env.d.ts`、`tsconfig.tsbuildinfo` |
| Python 字节码 | 5 | `scripts/**/__pycache__/*.pyc`（应排除项） |
| 其他 | 7 | `apps/api/scripts/bootstrap-platform-owner.mjs` 等 |

**远端 0 个文件在本地缺失**，即权威源完整包含远端交付内容。这 49 项属"本地多出"，不构成一致性缺陷，但其中 `apps/web/public/**` 与 `apps/api/vitest.config.ts` 等是否应纳入交付，需在实施阶段确认（本次仅记录，不改动）。

### 2.4 文档区比对结果

| 项 | 值 |
|---|---|
| 远端 `docs/` 文件数 | 2072 |
| 本地缺失 | **0** |
| blob SHA 不一致 | **1** |

唯一不一致项见 §3.3。

---

## 3. 文档漂移项详查

### 3.1 漂移文件

`docs/internal-readiness/unified-internal-closure/GITHUB_SNAPSHOT_INTEGRITY_REPORT.md`

| 版本 | 字节数 | 换行符 | blob SHA |
|---|---|---|---|
| 本地权威源 | 4413 | LF | 本地计算值 |
| 远端（`ef14b8b7`） | 4052（API size）/ 4118（解码后） | **CRLF** | `d7b8ea1bafcc` |

### 3.2 远端该文档在各提交中的版本（全部相同）

```text
b272dc5f489b -> size=4052 sha=d7b8ea1bafcc
5a46a25e980b -> size=4052 sha=d7b8ea1bafcc
08bc63afa578 -> size=4052 sha=d7b8ea1bafcc
ef14b8b7313c -> size=4052 sha=d7b8ea1bafcc
```

即：远端自 `b272dc5` 起一直停留在旧版本，**后续三轮提交均未更新此文件**。

### 3.3 实际内容差异（已归一化换行符后比对）

本地版本**比远端更新**，差异为 3 处：

| 位置 | 远端（旧） | 本地（新） |
|---|---|---|
| §2 提交链 | `补正后 HEAD：389b378dac5a…` | `补正 commit 1：389b378` + `补正 commit 2（当前 HEAD）：b272dc5f489b…` |
| §2 文件数 | `本地已跟踪文件总数：3140` | `本地已跟踪文件总数：3141` |
| §2 网络说明 | 无此行 | `本地代理 127.0.0.1:51159 出现 schannel/502 波动，绕过代理直连后推送成功；凭据走 Windows Credential Manager，无 token 落盘` |

### 3.4 处置建议（**本次不执行**）

本项属**文档版本漂移**，不影响代码一致性与冻结边界。是否将本地新版推送至远端，属"修改远端交付内容"，超出 §2.1 允许范围，**留待创始人批准后处理**。

注意：该文档本地版本所写"当前 HEAD = b272dc5"在今天已过期（真实 HEAD 为 `ef14b8b7`），若推送需同步更正，否则会把过期表述写入远端。

---

## 4. 冻结边界核对（§2.4）

### 4.1 冻结三文件哈希

| 文件 | SHA-256 | 基线 | 结论 |
|---|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | `ae4ce7cd…` | **MATCH** |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | `1f2cf6c2…` | **MATCH** |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | `b2eb4b06…` | **MATCH** |

注：`platform.guard.ts` 的真实路径为 `apps/api/src/platform/platform.guard.ts`（非 `apps/api/src/auth/`）。此前记录中若写作 `auth/platform.guard.ts` 属路径笔误，哈希值本身一致。

### 4.2 关键配置文件哈希（§2.3 要求单独记录）

| 文件 | SHA-256 |
|---|---|
| `package.json` | `a4b52bbe361982bbd7342229e8a4b0b719aa5b12ac23fe9eab26a09a469ef07a` |
| `pnpm-workspace.yaml` | `4fd6f6d5b36b43eacc6d980520aaf3b7a5007f71343c88e649c4961c575740fd` |
| `pnpm-lock.yaml` | `b105781eafe5a534e4296d947278f3e0139c1cd6e8ddc3eb4473be0653546fad` |
| `tsconfig.base.json` | `3cab4e45c8d1f30788052c9c4418b91a582f6407029f91646442ae47beb9b502` |
| `.gitignore` | `e833b63f61884d060a995fcb6a2cb6867333a650a30b4ca2c806a41857226f04` |

### 4.3 冻结 Migration 哈希

目录：`infrastructure/db/`（共 **119** 个 `.sql`，编号 `0001`–`0055`）

| 文件 | SHA-256 |
|---|---|
| `0006_orders_delivery.sql` | `365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627` |
| `0006_orders_delivery.down.sql` | `f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b` |
| `0013_quote_fee.sql` | `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` |
| `0013_quote_fee.down.sql` | `0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0` |
| `0013_quote_access_write.patch.sql` | `08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4` |
| `0013_quote_access_write.patch.down.sql` | `a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334` |
| `0014_cart.sql` | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` |
| `0014_cart.down.sql` | `16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4` |
| `0014a_cart_guard_fix.sql` | `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed` |
| `0014a_cart_guard_fix.down.sql` | `101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107` |

**全量 Migration 汇总哈希**（`sha256sum *.sql \| sha256sum`）：
`e288d18af1e249502d86df1dbb426d1ff1d5f0075905e1135fa224e20e754f16`

此汇总哈希可作为实施前后 Migration 未被改动的整体证明。

---

## 5. PG16 隔离环境只读核对（§8.5）

**本次全部为只读操作**：未输出任何密码值、未重置密码、未关闭认证、未绕过 RLS、未修改 pg_hba、未重启容器、未创建或删除数据库。

### 5.1 容器与端口

| 容器名 | 镜像 | 状态 | 端口映射 |
|---|---|---|---|
| `gcos-mvp05-s2-pg16-test` | `postgres:16.6` | **Up 6 hours (healthy)** | `127.0.0.1:55432->5432/tcp` |
| `gcos-migverify-pg16` | `postgres:16.6` | Exited (255) 7 hours ago | `0.0.0.0:55433->5432/tcp` |
| `gcos-phase33-migverify-pg16` | `postgres:16.6` | Exited (255) 7 hours ago | `5432/tcp`（无宿主映射） |
| `gcos-rt-redis` | `redis:7-alpine` | Up 6 hours | `127.0.0.1:16379->6379/tcp` |

**关键对应关系**：测试默认端口 `UNIFIED_PG_PORT ?? '55432'` → 命中 `gcos-mvp05-s2-pg16-test`。**测试连接的正是当前唯一健康的 PG16 容器，无误连其他库**。

### 5.2 容器配置（仅非敏感项）

| 项 | 值 |
|---|---|
| `POSTGRES_USER` | `gcos_test_admin` |
| `POSTGRES_DB` | `postgres` |
| `PG_VERSION` | `16.6-1.pgdg120+1` |
| `TZ` | `UTC` |
| Entrypoint / Cmd | `docker-entrypoint.sh` / `postgres`（**标准官方入口，未被篡改**） |
| 数据卷 | `gcos-mvp05-s2-pg16-test-data`（named volume，非宿主绑定） |
| 初始化挂载 | `C:/Users/Administrator/.gcos_pg16_env` → `/docker-entrypoint-initdb.d` |

### 5.3 容器初始化一致性

初始化目录内容：

```text
01-create-test-role-db.sh        (304 B)
db.env                           (121 B)
pre_T1T12_002_20261129_182033.dump
pre_T1T12_20261129_174032.dump
pre_cart_t1_003_20261129_185308.dump
pre_public_store_index_recovery_20261129_182940.dump
```

`01-create-test-role-db.sh` 实际执行内容（密码值已脱敏）：

```sql
CREATE ROLE gcos_test_app LOGIN PASSWORD :"<redacted>" NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE DATABASE gcos_mvp05_s2_test OWNER gcos_test_app;
```

`db.env` 键名：`POSTGRES_PASSWORD`、`APP_PASSWORD`（值未打印）。

**容器初始化一致性结论**：初始化脚本**仅创建 `gcos_test_app` 角色与 `gcos_mvp05_s2_test` 库**。测试所需的 `gcos_app` 角色与 `gcos_phase8_e2e_pg16_rt_001` 库**不是该脚本创建的**，是后续通过其他方式（历史恢复/手工）在同一实例内建立的。二者共存于同一 PG 实例，不构成冲突，但**初始化脚本本身不足以解释 `gcos_app` 的密码来源** —— 该来源已由 §5.4 确定。

### 5.4 `gcos_app` 密码来源 —— **28P01 根因确定**

按任务书 §8.5 逐项核对，只读方式如下：

| 核对项 | 结果 |
|---|---|
| `gcos_app` 角色是否存在 | **存在**，且 `rolcanlogin = true`（`gcos_app\|f\|t`） |
| 密码存储形式 | `SCRAM-SHA-256$`（与 `gcos_test_admin`、`gcos_test_app` 一致） |
| `db.env` 的 `APP_PASSWORD` 与容器 `APP_PASSWORD` 是否同一值 | **IDENTICAL**（长度均为 43 字符） |
| 用容器 `APP_PASSWORD` 以 `gcos_app` 登录目标库（容器内 socket） | **成功**（返回 `1`） |
| 用容器 `APP_PASSWORD` 以 `gcos_app` 登录目标库（TCP 127.0.0.1:5432） | **成功**（返回 `gcos_app\|gcos_phase8_e2e_pg16_rt_001`） |
| 主机侧 `127.0.0.1:55432` 端口可达 | **PORT_55432_OPEN** |
| 用容器 `POSTGRES_PASSWORD` 以 `gcos_test_admin` 登录目标库（TCP） | **成功**（返回 `gcos_test_admin\|gcos_phase8_e2e_pg16_rt_001`） |

**根因（最终口径）**：

> `gcos_app` 角色的正确密码 = 容器环境变量 `APP_PASSWORD`（与 `C:/Users/Administrator/.gcos_pg16_env/db.env` 中 `APP_PASSWORD` 为同一值，43 字符）。
>
> QA 在上一轮执行 `unified-postgres.integration.test.ts` 时提供的 `APP_DB_PASSWORD` **与该值不匹配**，导致 `password authentication failed for user "gcos_app"`（SQLSTATE `28P01`），8 项集成测试全部 FAIL。

**此项纠正了此前的记录**：此前结论为"凭据不匹配，具体原因尚未确定"。本次已确定到**具体是哪一个值错了、正确值在哪里**，且已用只读方式证明正确值可用。

**解除阻断所需动作（属配置/环境操作，需授权）**：将 `APP_DB_PASSWORD` 设为容器 `APP_PASSWORD` 的值（即 `db.env` 中 `APP_PASSWORD`）。**无需**重建容器、**无需**重置密码、**无需**修改 pg_hba、**无需**关闭认证、**无需**绕过 RLS。

**本报告不打印该密码值。**

### 5.5 目标库就绪性核对

目标库（测试硬编码 `TARGET_DB`）：`gcos_phase8_e2e_pg16_rt_001`

| 核对项 | 结果 |
|---|---|
| 目标库是否存在 | **存在**（实例共 34 个库） |
| `gcos_app` 对目标库 `CONNECT` 权限 | **true** |
| `gcos_app` 对 `public` schema `USAGE` 权限 | **true** |
| 目标库 `public` 表数量 | **114** |
| 测试所需 6 张表 | **全部存在**：`tenant`、`merchant_subscription`、`merchant_subscription_event`、`usage_event`、`ops_incident`、`ops_incident_event` |
| `public.tenant` 中 `deleted_at IS NULL` 行数 | **352**（测试要求 `>= 2`，满足） |

**结论**：PG16 隔离环境**完全就绪**。测试的前置数据、角色权限、目标库、端口映射全部满足，唯一阻断为 `APP_DB_PASSWORD` 值错误。

### 5.6 测试连接参数（源码实证，`unified-postgres.integration.test.ts`）

| 行号 | 内容 |
|---|---|
| `:26` | `const describePg = process.env.UNIFIED_PG_RUNTIME === '1' ? describe : describe.skip;` |
| `:28` | `const TARGET_DB = 'gcos_phase8_e2e_pg16_rt_001';`（**硬编码**，不读环境变量） |
| `:29` | `const HOST = process.env.UNIFIED_PG_HOST ?? '127.0.0.1';` |
| `:30` | `const PORT = Number(process.env.UNIFIED_PG_PORT ?? '55432');` |
| `:44` | `database: TARGET_DB,`（admin pool） |
| `:45` | `user: requireEnv('UNIFIED_PG_ADMIN_USER')` |
| `:46` | `password: requireEnv('UNIFIED_PG_ADMIN_PASSWORD')` |
| `:55` | `database: TARGET_DB,`（app pool） |
| `:56` | `user: 'gcos_app',`（**硬编码**） |
| `:57` | `password: requireEnv('APP_DB_PASSWORD')` |

**本次实测确认**：`:45`/`:46` 的 admin 凭据对应 `gcos_test_admin` / 容器 `POSTGRES_PASSWORD`；`:56`/`:57` 的 app 凭据对应 `gcos_app` / 容器 `APP_PASSWORD`。两套凭据的**正确来源均已确定**。

### 5.7 当前主机环境变量状态

| 变量 | 状态 |
|---|---|
| `UNIFIED_PG_RUNTIME` | UNSET |
| `UNIFIED_PG_HOST` | UNSET（回退 `127.0.0.1`，正确） |
| `UNIFIED_PG_PORT` | UNSET（回退 `55432`，正确） |
| `UNIFIED_PG_ADMIN_USER` | UNSET（需 `gcos_test_admin`） |
| `UNIFIED_PG_ADMIN_PASSWORD` | UNSET（需容器 `POSTGRES_PASSWORD`） |
| `UNIFIED_PG_DB` | UNSET（测试不读此变量，用硬编码 `TARGET_DB`） |
| `APP_DB_PASSWORD` | UNSET（需容器 `APP_PASSWORD`） |
| `APP_DB_USER` | UNSET（测试不读此变量，用硬编码 `'gcos_app'`） |
| `DATABASE_URL` | UNSET |

注意：即使全部变量正确，`UNIFIED_PG_RUNTIME` 未设为 `'1'` 时 `describePg` 走 `describe.skip`，测试仍为 SKIP 而非 PASS。这解释了上一轮为何 8 项 E2E 全部记为 SKIP。

工作区仅有 `.env.example`，**无 `.env` 实际凭据文件**，凭据未落盘（符合既有安全约定）。

---

## 6. 备份方案准备（§2.3）

**本阶段仅准备方案，未执行备份**（无真实代码变更，按既有工作约定"无真实代码变更不建备份"）。

### 6.1 现有备份基线

| 项 | 值 |
|---|---|
| 策略 | `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004` |
| 备份根 | `I:/GCOS`（仅备份，禁反向覆盖 E 盘权威源） |
| `CURRENT` 路径 | `I:\GCOS\CURRENT` |
| `sourceRoot` | `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127` |
| `includedFiles` | 58,885 |
| `includedBytes` | 1,162,517,685 |
| `excludedFiles` | 20,173 |
| `excludedBytes` | 7,610,979,003 |
| `keyFilesVerified` | 44 |
| `lastUpdatedAt` | 2026-12-14T05:25:27+08:00 |
| `retention` | 1 |
| 哈希算法 | SHA256 |

### 6.2 磁盘空间

| 盘 | 总量 | 已用 | 可用 | 占用 |
|---|---|---|---|---|
| `I:` | 158G | 20G | **139G** | 13% |
| `E:` | 151G | 28G | 123G | 19% |

**空间充足**，可容纳新的完整备份（参考量级约 11.85 GB）。

### 6.3 备份程序与参数（已核实可用）

程序：`E:/AI智能/2026-11-27-22-41-29/GCOS_BACKUP_SYSTEM/gcos_backup.py`

子命令：`backup | list | verify | restore | prune | update-current | init-current | show-current | finalize | selftest`

`backup` 参数：

```text
--config CONFIG
--code-change                  REQUIRED: declare an actual code change before a full backup
--code-change-summary SUMMARY  REQUIRED with --code-change: short summary of the code change
--no-prune                     publish+verify a full snapshot without retention rotation
```

`finalize --id ID` / `verify [--id ID]`

### 6.4 实施阶段备份执行方案（待批准后执行）

按既有约定与任务书 §2.3：

1. **触发条件**：仅在**真实代码变更**发生后执行
2. **命令**：
   ```bash
   cd "E:/AI智能/2026-11-27-22-41-29/GCOS_BACKUP_SYSTEM"
   python gcos_backup.py backup --code-change \
     --code-change-summary "GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-IMPLEMENTATION-001: <实际变更摘要>" \
     --no-prune
   ```
3. **`--no-prune` 理由**：与 Phase25 任务书一致（"保留全部历史备份，不删除不覆盖"），不执行 retention 轮转
4. **前置条件**：`I:/GCOS` 根目录须已存在（**已确认存在**）
5. **完成后必须记录**：备份路径、备份时间、文件数量、总大小、SHA-256 清单、CRC 校验结果、恢复样本验证结果
6. **必须单独记录哈希的对象**：关键配置（见 §4.2）、冻结文件（见 §4.1）、Migration（见 §4.3）
7. **备份完成后才允许进入代码修改**（任务书 §2.3 原文要求）

### 6.5 备份后校验要求

| 校验项 | 方法 |
|---|---|
| CRC / 完整性 | `python gcos_backup.py verify --id <ID>` |
| 恢复样本 | 既有 `RESTORE_VERIFY.ps1` 流程，参考历史 12/12 PASS 标准 |
| 冻结三哈希 | 备份后重算，须仍为 `ae4ce7cd…` / `1f2cf6c2…` / `b2eb4b06…` |
| Migration 汇总哈希 | 须仍为 `e288d18af1e249502d86df1dbb426d1ff1d5f0075905e1135fa224e20e754f16` |

---

## 7. 未在本阶段执行的事项（依 §2.1 授权门槛）

以下均**超出 §2.1 允许范围**，未获创始人明确批准前不得执行：

| 事项 | 阻断原因 |
|---|---|
| 54 项 B 类集中实施 | 需修改业务源码 |
| 8 项产品级验收补齐（FEE-007 / NOT-003 / OPS-003 / ORD-007 / TEN-007 / USAGE-001/002/003） | 需修改业务源码与新增 API/前端 |
| 9 个工作包实施 | 需修改业务源码 |
| 设置 `APP_DB_PASSWORD` / `UNIFIED_PG_*` 环境变量并重跑 8 项 PG 集成测试 | 属配置变更（虽不改源码，但改变运行环境，按 §2.1 从严处理） |
| 新增 Migration（0043/0044/0046 等） | 明令未授权 |
| 将 §3 漂移文档推送远端 | 属修改远端交付内容 |
| 创建备份 | 无真实代码变更 |

---

## 8. 待创始人决策事项

### 8.1 实施批准（阻塞全部后续工作）

任务书 §2.1 原文：

> 本文件是实施任务书，不自动扩大此前的只读授权。
> 未获批准不得修改业务源码、配置、数据库结构或 Migration。

**请创始人明确批准本任务实施**，批准后依次执行：备份 → 54 项 B 类实施 → 8 项验收补齐 → 9 个工作包 → 交付物 → 独立审计。

### 8.2 PG 阻断解除方式（建议方案，请确认）

**建议**：授权将 `APP_DB_PASSWORD` 设为容器 `APP_PASSWORD`（即 `db.env` 中 `APP_PASSWORD`），并将 `UNIFIED_PG_RUNTIME=1`、`UNIFIED_PG_ADMIN_USER=gcos_test_admin`、`UNIFIED_PG_ADMIN_PASSWORD=<容器 POSTGRES_PASSWORD>` 一并设置，然后重跑 8 项 PG 集成测试。

理由：环境已完整就绪（§5.5），仅凭据值错误；此方案**不重建容器、不重置密码、不改 pg_hba、不绕 RLS**。

替代方案（不建议）：重建容器并重新执行初始化脚本 —— 会丢失当前 34 个库中的历史验证数据，且仍需重新建立 `gcos_app` 与 `gcos_phase8_e2e_pg16_rt_001`。

### 8.3 文档漂移处置（§3.4）

是否将本地新版 `GITHUB_SNAPSHOT_INTEGRITY_REPORT.md` 推送远端？若推送，需同步更正其中"当前 HEAD = b272dc5"的过期表述为 `ef14b8b7`。

---

## 9. 本阶段证据清单

| 证据 | 获取方式 |
|---|---|
| 远端 3 分支 HEAD | GitHub REST `GET /repos/{o}/{r}/branches` |
| 远端完整文件树 | GitHub REST `GET /git/trees/{sha}?recursive=1`（`truncated=false`） |
| 远端 blob SHA | 同上，逐条目 `sha` 字段 |
| 本地 blob SHA | Python 逐文件计算 `sha1("blob <len>\0" + content)` |
| 冻结/配置/Migration 哈希 | `sha256sum` |
| PG 容器状态与配置 | `docker ps -a` / `docker inspect` |
| PG 库/角色/权限/表 | 容器内 `psql` 只读查询（`pg_database` / `pg_roles` / `pg_authid` / `information_schema.tables` / `has_*_privilege`） |
| 凭据可用性 | 容器内 `PGPASSWORD` 环境变量方式登录验证，**值未打印、未落盘** |
| 测试连接参数 | 源码 `apps/api/src/unified/unified-postgres.integration.test.ts` 行号级读取 |
| 备份基线 | `I:/GCOS/BACKUP_METADATA.json` / `CURRENT` / `gcos_backup.py --help` |

**敏感信息处理**：全部密码值仅在容器内以环境变量传递使用，未在任何命令输出、日志或本报告中打印；`db.env` 与 `pg_authid` 查询均做脱敏处理。

---

## 10. 状态声明

- 本阶段为**只读核对**，未产生任何代码、配置、数据库结构或 Migration 变更
- `COMMERCIAL_RELEASE` 仍为 **NOT_READY**
- 9 项 `BLOCKED_AUTH` 仍为**未获授权**
- 10 项 `BLOCKED_EXTERNAL` 仍为**外部依赖阻断**
- 冻结三哈希 **MATCH**
- 默认持久化仍为 **memory / InMemory**，未 cutover
- `MFA_ENFORCEMENT_MODE` 仍为 **shadow**
- 本报告**不构成实施完成认定**，不替代独立审计
