# GCOS MVP-05 S2 — T1–T12 PostgreSQL 集成测试第二轮执行报告（002）

- 任务编号：`GCOS-MVP05-S2-T1-T12-POSTGRES-INTEGRATION-EXECUTION-002`
- 授权状态：创始人已明确确认“已正式批准，立即执行”
- 任务类型：`POSTGRES INTEGRATION EXECUTION — ROUND 2`
- 目标：使用 Fixture Repair 002 后的 Harness 重新执行 CART-T1，并在通过后继续 T2–T12
- 建议报告路径：`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_POSTGRES_INTEGRATION_EXECUTION_002_REPORT.md`

---

## 1. 最终判定

**STOPPED — 未达 T1–T12 INTEGRATION ACCEPTANCE PASS**

| 项目 | 状态 |
|---|---|
| 前置只读核验 | **PASS** |
| 执行前备份与可读取性 | **PASS** |
| 执行前 G12 只读安全验收 | **PASS** |
| CART-T1 Fixture Seed | 未复现首次 `store_tenant_active_uq` 失败；已进入 CartService 调用阶段 |
| CART-T1 整体 | **FAIL / STOP** |
| CART-T2–T7、T10–T12 | **NOT EXECUTED** |
| CART-T8 / CART-T9 | **N/A / SKIP**（保持冻结设计） |
| Fixture Residual | **FAIL** — `public_store_index` 残留 2 行 |
| 数据库结构 | **UNCHANGED** — Catalog 快照前后 diff 0 行 |
| 停止后 G12 复验 | **PASS** |
| T1–T12 最终结论 | **STOPPED** |

按授权停止条件，本轮**未重试、未删除残留、未修复源码、未继续后续测试**。

---

## 2. 执行前强制核验

### 2.1 容器与数据库身份

| 项目 | 结果 |
|---|---|
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` |
| Container Name | `/gcos-mvp05-s2-pg16-test` |
| State / Health / ExitCode | `running / healthy / 0` |
| Image | `sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` |
| Port | `127.0.0.1:55432 -> 5432/tcp` |
| Data Volume | `gcos-mvp05-s2-pg16-test-data`，RW 挂载至 `/var/lib/postgresql/data` |
| Database | `gcos_mvp05_s2_test` |
| 连接身份 | `gcos_test_admin`（`current_user` 与 `session_user` 均为该角色） |
| PostgreSQL | `16.6 (Debian 16.6-1.pgdg120+1)` |
| `pg_is_in_recovery()` | `f` |
| 管理身份禁止事项 | 未使用 `gcos_app` 执行管理操作 |

证据：`GCOS_MVP05_S2_T1_T12_EXECUTION_002_EVIDENCE/CONTAINER_STATE.txt`、`PREFLIGHT_DB.stdout.txt`、`HOST_TCP_CHECK.txt`

### 2.2 角色属性与其他会话

| 角色 | rolsuper | rolbypassrls | rolcanlogin |
|---|---|---|---|
| `gcos_app` | f | f | t |
| `gcos_test_app` | f | f | t |
| `gcos_test_admin` | t | t | t |

其他活动会话数：`0`。

### 2.3 冻结 SHA

| 文件 | 期望 | 实测 | 结果 |
|---|---|---|---|
| `cart.postgres.integration.harness.ts` | `083873ff800745f44aa349b35d7590b6292607ef5cd1aa1fe0340e1360fcada0` | 一致 | PASS |
| `cart.postgres.integration.test.ts` | `ded1ac760d399b3f6748c28a3dead01db159fb09bf21a56f24c4a27fcf54945d` | 一致 | PASS |
| `postgres_security_acceptance.sql` | `aed3710037d70d5a4e280c0224512b0f1c45c02264ce16fac046191b4d61e344` | 一致 | PASS |
| `postgres_migration_ledger_control.sql` | `c336f18a275dcdd24eac679100c7b2c4a5881f605f08b43ce3efb9f15d066dfa` | 一致 | PASS |
| `0014a_cart_guard_fix.sql` | `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed` | 一致 | PASS |
| `0014_cart.sql` | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` | 一致 | PASS |
| `0015_security_definer_owner_hardening.sql` | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` | 一致 | PASS |

`node scripts/verify-migration-ledger.mjs`：**PASS 34/34 migration files verified OK**。

### 2.4 冻结数据库状态与历史残留

Catalog 计数：tables 33、indexes 103、constraints 191、functions 33、triggers 9、RLS 21、FORCE RLS 21、policies 21。与冻结基线快照 515 行逐行 diff **0 行**。

执行前历史残留全局计数：app_user、tenant、store、product、quote、quote_access、quote_order_binding、fee_line、cart、cart_item、customer_order、approved_currency、public_store_index、public_website_index **全部为 0**。

### 2.5 前置核验作者错误说明

首次前置 SQL 误查了仅作为文件存在、从未在数据库中创建的 `gcos_migration_applied` 控制表，退出码 3。该错误未写入数据库，证据 `PREFLIGHT_DB_ATTEMPT1_*` 已保全；改用“冻结文件账本 + Catalog 基线快照”口径后重跑 EXIT 0。此错误不是数据库状态不一致。

---

## 3. 执行前备份与可读取性

| 项目 | 结果 |
|---|---|
| 备份文件 | `C:/Users/Administrator/.gcos_pg16_env/pre_T1T12_002_20261129_182033.dump` |
| 生成时间 | `2026-11-29 18:20:33 +0800` |
| 大小 | `203,416` 字节 |
| SHA-256 | `86a0f4d0ecb144356484c1d2fc12758d3938c6721387b530e099a2d72ddb09a2` |
| `pg_dump -Fc` | EXIT 0 |
| `docker cp` | EXIT 0 |
| `pg_restore -l` | EXIT 0 |
| TOC | `411` 行 |
| TABLE DATA | `33` 条 |
| 临时容器文件 | 已清理，EXIT 0 |

备份验证过程中有两次作者命令错误：`pg_restore -l -` 不接受 stdin，`/dev/stdin` 不可定位；已将证据 `ATTEMPT2_BACKUP_TOC.*`、`ATTEMPT3_BACKUP_TOC.*` 保全，最终采用“复制备份到容器文件后 `pg_restore -l`”成功。未重新生成备份，未修改数据库。

---

## 4. 执行前 G12 只读安全验收

| 项目 | 结果 |
|---|---|
| 执行时间 | `2026-11-29 18:20:49 +0800` 起 |
| 会话 | `PGOPTIONS=-c default_transaction_read_only=on` |
| 退出码 | `0` |
| stdout | `BEGIN`、6 × `DO`、`COMMIT` |
| stderr | `NOTICE: G12 ACCEPTANCE: PASS — 27 DEFINER functions, 5 Owners, column-level SELECT and RLS boundaries verified` |
| 执行前快照 | 515 行，EXIT 0 |
| 执行后快照 | 515 行，EXIT 0 |
| 快照 diff | 0 行，EXIT 0 |

首次 G12 调用因我把 SQL 相对路径写成 `../../infrastructure/...` 而未启动，证据 `ATTEMPT1_PRE_G12.*` 已保全；这不是 G12 断言失败。使用正确路径 `../../../infrastructure/...` 后执行一次并通过。

---

## 5. CART-T1 执行与失败机制

执行入口：

```text
RUN_DB_TESTS=1
pnpm --dir apps/api exec vitest run src/cart/cart.postgres.integration.test.ts \
  --reporter=verbose -t "CART-T1 creates a cart"
```

执行时间：`2026-11-29 18:21:41 +0800` 至 `18:21:41 +0800`。退出码：`1`。

### 5.1 观察到的结果

1. `FIXTURE_SEED_FAILURE` 日志未出现，测试已进入 `CartService.run` / `cartService.create` 调用；首次执行中的 `store_tenant_active_uq` 失败未复现。
2. 应用连接池在 `withTenant(pools.appPool, ...)` 取连接时失败：
   ```text
   error: password authentication failed for user "gcos_app"
   SQLSTATE 28P01
   routine auth_failed
   ```
3. 职责边界：`gcos_test_admin` 只用于 Fixture/管理；`gcos_app` 只由测试框架自身按固定用户构造，用于业务断言路径。没有用 `gcos_app` 执行管理操作。

### 5.2 作者环境变量错误

隔离环境凭证文件 `C:/Users/Administrator/.gcos_pg16_env/db.env` 为 CRLF 格式。首次执行时我直接 `source` 该文件，导致 `APP_DB_PASSWORD` 末尾带入 `\r`，从而令 `gcos_app` 认证失败。只读检查显示两行凭证均带尾随 CR；这是作者命令错误，不是数据库角色密码错误或源码错误。

由于下述残留已触发停止条件，我**没有**用去除 CR 的凭证重跑 CART-T1。

### 5.3 清理与残留

失败后只读核验显示基础 Fixture 表已全部清零：

| 表 | 行数 |
|---|---:|
| app_user | 0 |
| tenant | 0 |
| store | 0 |
| product | 0 |
| quote | 0 |
| cart | 0 |
| cart_item | 0 |
| approved_currency | 0 |

但 `public_store_index` 残留 **2 行**，执行前为 0：

| slug | tenant_id | store_id | updated_at (UTC) |
|---|---|---|---|
| `store-49c2943era8t-a` | `01M8KD69K46Z0XF7N4V3KAGXFT` | `01M8KD69K4PTR9XPH89C9N6NBB` | `2026-11-29 10:21:41.876198+00` |
| `store-49c2943era8t-b` | `01M8KD69K44065N0AEXYP4DHDE` | `01M8KD69K4AS8K5CAG9528WYDG` | `2026-11-29 10:21:41.876198+00` |

时间戳与 CART-T1 开始时间一致，可归属本轮执行。代码只读分析显示：冻结 schema 的 `AFTER INSERT OR UPDATE ON store` 触发器写入 `public_store_index`；Fixture 清理事务使用 `SET LOCAL session_replication_role = 'replica'`，在删除 store 时同时抑制了该触发器，且 `cleanupFixtures()` 未显式删除 `public_store_index`。本任务未授权修改 Harness，因此未作修复。

---

## 6. 停止条件与测试顺序结果

触发的停止条件：

- `测试结束后发现 Fixture Residual`：`public_store_index` 残留 2 行。
- `任何测试造成非预期数据库状态变化`：执行前 0 行、执行后 2 行。
- `数据库连接异常`：`gcos_app` 认证失败（28P01）。

| 用例 | 状态 | 证据 |
|---|---|---|
| CART-T1 | FAIL / STOP | `T01.stdout.txt`、`T01.stderr.txt`、`T01.meta.txt` |
| CART-T2 | NOT EXECUTED | `T02_NOT_EXECUTED.txt` |
| CART-T3 | NOT EXECUTED | `T03_NOT_EXECUTED.txt` |
| CART-T4 | NOT EXECUTED | `T04_NOT_EXECUTED.txt` |
| CART-T5 | NOT EXECUTED | `T05_NOT_EXECUTED.txt` |
| CART-T6 | NOT EXECUTED | `T06_NOT_EXECUTED.txt` |
| CART-T7 | NOT EXECUTED | `T07_NOT_EXECUTED.txt` |
| CART-T8 | N/A / SKIP | `T08_NA_SKIP.txt` |
| CART-T9 | N/A / SKIP | `T09_NA_SKIP.txt` |
| CART-T10 | NOT EXECUTED | `T10_NOT_EXECUTED.txt` |
| CART-T11 | NOT EXECUTED | `T11_NOT_EXECUTED.txt` |
| CART-T12 | NOT EXECUTED | `T12_NOT_EXECUTED.txt` |

---

## 7. 停止后只读核验

| 项目 | 结果 |
|---|---|
| 停止后 Catalog 快照 | 515 行，EXIT 0 |
| 停止后 G12 | EXIT 0；PASS NOTICE 完整 |
| G12 前后快照 diff | 0 行，EXIT 0 |
| 容器最终状态 | 原 ID、镜像、卷、端口不变；`running / healthy / ExitCode 0` |
| 残留行 | 仍为上述 2 行；未清理 |

证据：`POST_STOP_SNAPSHOT.stdout.txt`、`POST_G12.stdout.txt`、`POST_G12.stderr.txt`、`POST_G12_SNAPSHOT_DIFF.txt`、`RESIDUAL_ROWS.stdout.txt`、`FINAL_CONTAINER_STATE.txt`

---

## 8. 授权边界遵守情况

| 禁止事项 | 是否发生 |
|---|---|
| 执行 Migration / Down | 否 |
| 修改应用源码 / Harness / 测试断言 | 否 |
| 修改数据库结构 / 权限 / RLS / Policy / Trigger | 否 |
| 切换 CartModule | 否 |
| 连接生产或云端数据库 | 否 |
| 配置真实支付 Provider / 密钥 / Live 支付 | 否 |
| 补造 T8/T9 Trigger | 否 |
| 删除未经单独授权的数据 | 否；2 行残留原样保留 |
| 自行扩大测试范围 | 否 |
| 自行重试 CART-T1 | 否 |
| 继续 T2–T12 | 否 |

---

## 9. 证据与 SHA 清单

证据目录：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_EXECUTION_002_EVIDENCE/`

SHA-256 清单：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_EXECUTION_002_SHA256.csv`

---

## 10. 最终状态与停止点

**STOPPED — 未达 T1–T12 INTEGRATION ACCEPTANCE PASS。**

Fixture Repair 002 已消除首次 `store_tenant_active_uq` 播种失败，但本轮 CART-T1 因作者环境变量 CRLF 导致 `gcos_app` 认证失败，并在清理后留下 2 行 `public_store_index` 残留，触发强制停止。

本任务立即停止，现场与证据完整保留。后续如要重试，需要创始人另行书面批准，并应单独授权残留处理与必要的 Harness 修复；本轮不得自行执行。
