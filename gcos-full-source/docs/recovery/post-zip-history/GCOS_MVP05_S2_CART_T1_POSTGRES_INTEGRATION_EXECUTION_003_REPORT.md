# GCOS MVP-05 S2 — CART-T1 PostgreSQL Integration Execution 003 报告

- 任务编号：`GCOS-MVP05-S2-CART-T1-POSTGRES-INTEGRATION-EXECUTION-003`
- 前置基线：`GCOS-MVP05-S2-T1-T12-HARNESS-CLEANUP-REPAIR-003`
- 任务类型：隔离 PostgreSQL 单项集成测试执行
- 执行窗口：2026-11-29 18:52–18:55 +0800
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 最终状态：**FAIL — CART-T1 INTEGRATION TEST FAILED**

> CART-T1 未通过。按任务书停止条件，认证失败后**未重试、未修复源码或数据库、未继续执行 T2–T12**。

---

## 1. 执行范围与合规声明

| 项目 | 状态 |
|---|---|
| 仅连接 `gcos_mvp05_s2_test` | 是 |
| 仅使用 `gcos_test_admin` / `gcos_app` | 是 |
| 仅执行 CART-T1 | 是，选择器唯一匹配 1 项，其余 11 项 skipped |
| 执行 Migration / Down Migration | 未执行 |
| 修改数据库结构、Trigger、Policy、RLS、权限 | 未执行 |
| 修改角色密码或真实凭证配置 | 未执行 |
| 修改 Harness、应用源码、测试配置 | 未执行 |
| 修改支付配置 / 调用真实支付 Provider | 未执行 |
| 连接生产、云端或其他数据库 | 未执行 |
| 清理非本轮历史残留 | 未执行 |
| 失败后自动重试或扩大范围 | 未执行 |
| 明文密码进入日志 / 终端 / 报告 | 未发生；独立扫描 PASS |

---

## 2. 执行前检查

### 2.1 容器、卷、端口与数据库身份

| 检查项 | 结果 |
|---|---|
| Docker Client / Server | `29.9.3 / 29.9.3` |
| Docker Context | `desktop-linux` |
| 容器 ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` |
| 镜像 | `postgres:16.6` |
| 镜像 Digest | `postgres@sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` |
| 状态 | `running / healthy / ExitCode 0` |
| 端口 | `127.0.0.1:55432 -> 5432/tcp`，主机 TCP 探测 EXIT 0 |
| 数据卷 | `gcos-mvp05-s2-pg16-test-data`，RW |
| 凭证挂载 | `/docker-entrypoint-initdb.d`，ro |
| 数据库 | `gcos_mvp05_s2_test` |
| 连接身份 | `current_user = session_user = gcos_test_admin` |
| PostgreSQL | `16.6 (Debian 16.6-1.pgdg120+1)` |
| 恢复状态 | `pg_is_in_recovery = f` |
| 其他活动会话 | `0` |
| 只读事务 | `on` |

角色属性：`gcos_app` `rolsuper=f / rolbypassrls=f / rolcanlogin=t`；`gcos_test_app` 同；`gcos_test_admin` 为管理角色。

冻结结构计数：tables 33、indexes 103、constraints 191、functions 33、triggers 9、RLS 21、FORCE RLS 21、policies 21，与冻结基线一致。

执行前 Fixture/历史残留全局计数全部为 0，包括 `approved_currency` 与 `public_store_index`。

### 2.2 冻结 SHA-256

`FROZEN_SHA_PRECHECK.csv`：10/10 PASS。

| 文件 | SHA-256 |
|---|---|
| `cart.postgres.integration.harness.ts` | `6d191d3f30f2813920a33d2d4cdee1b18aded31c63d96c19a83c11d0f714fb71` |
| `cart.postgres.integration.test.ts` | `242f56d8db21af855fd7205714eb2df19fcb5c07dfe51b4f6424289cb0328877` |
| `cart.postgres.integration.harness.test.ts` | `fb9e24425b44444b36bb1c92b76eca8a5fd430bf0ef5ce5a2e20633536bbc875` |
| `test-db.config.ts` | `49128b3db2674c3a2afcf7e5e26f94603c82c0ab562e3e74d934a29aaac50fcd` |
| `test-db.config.test.ts` | `903e4c9efbc4ef4a38d99b5bada0c4b2e47f5f8b1d662bee26a0deff70498d01` |
| `postgres_security_acceptance.sql` | `aed3710037d70d5a4e280c0224512b0f1c45c02264ce16fac046191b4d61e344` |
| `postgres_migration_ledger_control.sql` | `c336f18a275dcdd24eac679100c7b2c4a5881f605f08b43ce3efb9f15d066dfa` |
| `0014a_cart_guard_fix.sql` | `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed` |
| `0014_cart.sql` | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` |
| `0015_security_definer_owner_hardening.sql` | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` |

`node scripts/verify-migration-ledger.mjs`：**PASS 34/34**。首次调用因工作目录错误指向不存在的 ledger 路径（作者命令错误，EXIT 2），证据 `LEDGER_VERIFY_ATTEMPT1.*` 已保全；在正确工作区重跑 PASS。

### 2.3 执行开关与测试选择器

`TEST_SELECTOR_PRECHECK.txt`：

```text
RUN_DB_TESTS=1
FILTER=CART-T1 creates a cart
TEST_TITLES_TOTAL=12
FILTER_MATCHES=1
OTHER_TESTS_SELECTOR_SKIPPED=true
T8_T9_IT_SKIP=true
```

### 2.4 凭证格式

未使用 shell `source`。通过 003 新增 loader，以 `TEST_DB_ENV_FILE` 指向临时 CRLF env 文件。

`TEMP_ENV_FILE_FORMAT.txt`：

```text
CRLF_COUNT=2
LF_COUNT=2
TEST_DATABASE_URL_PRESENT=True
TEST_DATABASE_URL_TRAILING_CR=False
TEST_DATABASE_URL_INTERNAL_CR=False
APP_DB_PASSWORD_PRESENT=True
APP_DB_PASSWORD_TRAILING_CR=False
APP_DB_PASSWORD_INTERNAL_CR=False
TEMP_CLEANUP=PASS
```

结论：CRLF 换行已被规范化，解析值无尾随/内部 CR；但认证仍失败，因此不能判定凭证可用。

---

## 3. 执行前备份

| 项目 | 值 |
|---|---|
| 备份名 | `pre_cart_t1_003_20261129_185308.dump` |
| 主机路径 | `C:/Users/Administrator/.gcos_pg16_env/pre_cart_t1_003_20261129_185308.dump` |
| 字节 | 203,416 |
| SHA-256 | `4d85e775f83d841d4d63051dd22b2d097ccd51f0bedb972d45485cf0408ffb18` |
| pg_dump 创建 | EXIT 0 |
| 复制到主机 | EXIT 0 |
| 复制回容器做 TOC 验证 | EXIT 0 |
| `pg_restore -l` | EXIT 0 |
| TOC 行数 | 411 |
| TABLE DATA 行数 | 33 |
| 临时文件清理 | EXIT 0 |

备份可读取，验证通过。

---

## 4. 数据库快照与 G12 前置验收

| 项目 | 结果 |
|---|---|
| `PRE_CATALOG.stdout.txt` | 515 行，SHA `154bc4169d2c068bdf51c6f15d5255052f24f1b6637ba85309f76acbb114fa9f` |
| `PRE_FIXTURE.stdout.txt` | EXIT 0，所有 Fixture 表计数 0 |
| G12 前置 | EXIT 0，`NOTICE: G12 ACCEPTANCE: PASS — 27 DEFINER functions, 5 Owners, column-level SELECT and RLS boundaries verified` |
| G12 前后 Catalog diff | 0 行，`PRE_G12_SNAPSHOT_DIFF.txt` 为空 |

G12 在 `PGOPTIONS=-c default_transaction_read_only=on` 下执行，执行前后结构快照一致。

---

## 5. CART-T1 执行结果

命令（脱敏）：

```text
RUN_DB_TESTS=1
TEST_DB_ENV_FILE=<临时 CRLF env 文件>
pnpm --dir apps/api exec vitest run src/cart/cart.postgres.integration.test.ts \
  --reporter=verbose -t "CART-T1 creates a cart"
```

执行结果：

| 项目 | 结果 |
|---|---|
| Vitest 文件 | 1 failed |
| 测试计数 | 1 failed / 11 skipped / 12 total |
| 退出码 | 1 |
| 失败错误 | `password authentication failed for user "gcos_app"` |
| SQLSTATE | `28P01` |
| routine | `auth_failed` |
| 失败位置 | `withTenant` → `pool.connect()` → `cart.service.ts:111` → `cart.postgres.integration.test.ts:152` |

### 5.1 分项判定

| 验收项 | 结果 | 依据 |
|---|---|---|
| CART-T1 测试结果 | **FAIL** | 1 failed / 11 skipped，EXIT 1 |
| Fixture Seed | **PASS（未发现失败）** | 无 `FIXTURE_SEED_FAILURE`；已进入 CartService；执行后全局残留 0 |
| CartService 执行 | **FAIL** | `gcos_app` 认证失败，未进入业务断言 |
| CRLF/LF 凭证加载 | **部分达成，端到端 FAIL** | loader 已调用且解析值无 CR；但认证失败，凭证不可用 |
| `public_store_index` 精确清理 | **PASS** | 执行后全局 count 0，行列表 0 行，前后 Fixture diff 0 |
| Fixture Residual | **PASS** | 14 张 Fixture/相关表全局计数均为 0 |
| T2–T12 | **NOT EXECUTED** | 选择器跳过 11 项，未重试 |

### 5.2 命令包装器附带输出

日志末尾出现 `ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL Command "vitest" not found`。该输出发生在 Vitest 完整输出结果之后，未改变已观察到的单测结果；原始 stdout/stderr 已完整保留，未据此重跑。

---

## 6. 执行后核验与 G12 后置验收

| 项目 | 结果 |
|---|---|
| `POST_T01_FIXTURE.stdout.txt` | EXIT 0，所有 Fixture 表计数 0 |
| `PRE_VS_POST_FIXTURE_DIFF.txt` | 0 行 |
| `POST_T01_CATALOG.stdout.txt` | 515 行，SHA `154bc4169d2c068bdf51c6f15d5255052f24f1b6637ba85309f76acbb114fa9f` |
| `PRE_VS_POST_T01_CATALOG_DIFF.txt` | 0 行 |
| G12 后置 | EXIT 0，PASS NOTICE 完整 |
| `POST_G12_SNAPSHOT_DIFF.txt` | 0 行 |
| 最终容器 | 原 ID / 镜像 / 卷 / 端口不变，`running / healthy / ExitCode 0` |
| 明文凭证泄露扫描 | 72 个证据文件，0 个命中，`SECRET_LEAK_CHECK.txt` PASS |

---

## 7. 停止条件触发说明

触发条件：**认证失败**。

处理动作：

1. 立即停止 CART-T1，未重试；
2. 未执行 CART-T2–T12；
3. 未修复凭证、数据库角色、Harness 或应用源码；
4. 未清理非本轮数据；
5. 仅执行只读后置检查与 G12 复验；
6. 保留全部原始 stdout/stderr/meta/SQL/快照/差异证据。

---

## 8. 证据与 SHA-256 清单

证据目录：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_CART_T1_EXECUTION_003_EVIDENCE/`

完整清单：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_CART_T1_POSTGRES_INTEGRATION_EXECUTION_003_SHA256.csv`

关键证据：

- `T01.stdout.txt` / `T01.stderr.txt` / `T01.meta.txt`
- `BACKUP.meta.txt` / `BACKUP_TOC.stdout.txt`
- `PRE_G12.stdout.txt` / `PRE_G12.stderr.txt` / `PRE_G12.meta.txt`
- `POST_G12.stdout.txt` / `POST_G12.stderr.txt` / `POST_CHECKS.meta.txt`
- `PRE_CATALOG.stdout.txt` / `POST_T01_CATALOG.stdout.txt` / `PRE_VS_POST_T01_CATALOG_DIFF.txt`
- `PRE_FIXTURE.stdout.txt` / `POST_T01_FIXTURE.stdout.txt` / `PRE_VS_POST_FIXTURE_DIFF.txt`
- `FROZEN_SHA_PRECHECK.csv` / `LEDGER_VERIFY.stdout.txt`
- `TEMP_ENV_FILE_FORMAT.txt` / `SECRET_LEAK_CHECK.txt`
- `T02_T12_NOT_EXECUTED.txt` / `FINAL_CONTAINER_STATE.txt`

---

## 9. 最终状态

**FAIL — CART-T1 INTEGRATION TEST FAILED**

本任务完成后立即停止，等待创始人对 T2–T12 的下一阶段授权。
