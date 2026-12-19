# GCOS MVP-05 S2 — T1–T12 PostgreSQL 集成测试执行报告

- 报告文件：`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_POSTGRES_INTEGRATION_EXECUTION_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-T1-T12-POSTGRES-INTEGRATION-EXECUTION-001`
- 任务类型：AUTHORIZED POSTGRESQL INTEGRATION TEST EXECUTION
- 授权状态：APPROVED（创始人 2026-11-29 明确书面批准）
- 执行日期：2026-11-29
- 执行窗口：17:35 – 17:43 +0800
- 最终状态：**STOPPED — 前置全部 PASS；CART-T1 在 Fixture 播种阶段失败；触发停止条件，T2–T12 未执行；未报告 PASS**

> 本报告严格区分：授权 ≠ 通过。前置门禁、G12 只读验收均 PASS，但首个测试用例 CART-T1 未在真实数据库上通过，且留下 1 条本轮 Fixture 残留。按任务书第六节与创始人“任何停止条件触发，立即停止后续测试，不自行修复或重试”的指令，已立即停止。**不得将本报告表述为 T1–T12 INTEGRATION ACCEPTANCE PASS。**

---

## 一、前置环境与冻结 SHA 核验（全部 PASS）

所有前置核验在任何数据库连接/测试之前完成；任一不符即应停止。

| 前置项 | 基线 / 预期 | 实测 | 结果 |
|---|---|---|---|
| Docker Client / Server | 29.9.3 | 29.9.3 / 29.9.3 | PASS |
| 容器 | `gcos-mvp05-s2-pg16-test` | 同名 | PASS |
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | 一致 | PASS |
| 容器状态 | running / healthy / ExitCode 0 | running / healthy / 0 | PASS |
| 镜像 Digest | `postgres@sha256:557fea37…` | `sha256:557fea37a744…` 一致 | PASS |
| 端口 | `127.0.0.1:55432->5432/tcp` | 一致 | PASS |
| 数据卷 | `gcos-mvp05-s2-pg16-test-data` 挂载 `/var/lib/postgresql/data` RW | 一致 | PASS |
| 数据库身份 | `gcos_mvp05_s2_test` / `gcos_test_admin` / PG16.6 / `pg_is_in_recovery=f` | 一致 | PASS |
| `gcos_app` 属性 | `rolsuper=f`、`rolbypassrls=f` | f / f | PASS |
| `gcos_test_app` 属性 | `rolsuper=f`、`rolbypassrls=f` | f / f | PASS |
| 并发测试任务 | 无 | `pg_stat_activity` 0 行（排除自身） | PASS |
| 历史 Fixture 残留 | 无 | app_user/tenant/quote/cart/store 均 0 | PASS |
| 主机侧 TCP | 127.0.0.1:55432 可达 | `TCP_CONNECT=OK` | PASS |

冻结 SHA-256 重算（全部与冻结基线一致）：

| 文件 | 实测 SHA-256 | 基线 | 结果 |
|---|---|---|---|
| `infrastructure/db/postgres_security_acceptance.sql` | `aed3710037d70d5a4e280c0224512b0f1c45c02264ce16fac046191b4d61e344` | 一致 | PASS |
| `infrastructure/db/postgres_migration_ledger_control.sql` | `c336f18a275dcdd24eac679100c7b2c4a5881f605f08b43ce3efb9f15d066dfa` | 一致 | PASS |
| `0014a_cart_guard_fix.sql` | `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed` | 一致 | PASS |
| `0014_cart.sql` | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` | 一致 | PASS |
| `0015_security_definer_owner_hardening.sql` | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` | 一致 | PASS |
| T1–T12 修改后 6 个文件 + 修复报告 | 与 `GCOS_MVP05_S2_T1_T12_HARNESS_REPAIR_AFTER_SHA256.csv` 逐行一致 | 一致 | PASS |

Fail-Closed 连接核验：测试连接仅从 `TEST_DATABASE_URL` + `APP_DB_PASSWORD` 构造，库名 `gcos_mvp05_s2_test` 通过显式白名单；`gcos_app` 实测可以自身身份连接（current_user=`gcos_app`、super=f、bypassrls=f）。两条凭证 URL 特殊字符检查均为 0，明文凭证未写入任何日志/报告/工作区。

---

## 二、执行前数据库逻辑备份与可读取性验证（PASS）

| 项目 | 结果 |
|---|---|
| 备份方式 | 容器内 `pg_dump -Fc`，一次性，执行测试前生成 |
| 备份路径 | `<USER_HOME>/.gcos_pg16_env/pre_T1T12_20261129_174032.dump`（工作区外，未进入 ZIP/报告） |
| 生成时间 | 2026-11-29 17:40:33 +0800 |
| 大小 | 203,416 字节 |
| SHA-256 | `35fde6832ed96f3ab3e04ca033070e3530679e9e6ca4569be463c93ca749ec5f` |
| 可读取性 | `pg_restore -l` 退出码 0；TOC 400 条；TABLE DATA 33 条；Dump Version 1.15-0；PG 16.6 |
| 临时文件 | 容器内 `/tmp/pre_T1T12.dump`、`/tmp/verify_t1t12.dump` 已删除 |
| 恢复路径 | 可用（TOC 完整列出，gzip 压缩段可读） |

---

## 三、G12-003 执行前只读安全验收（PASS）

| 项目 | 结果 |
|---|---|
| 执行时间 | 2026-11-29 17:40:53 – 17:40:54 +0800 |
| 会话 | `PGOPTIONS=-c default_transaction_read_only=on` 强制只读 |
| 退出码 | 0 |
| stdout | `BEGIN` + 6 × `DO` + `COMMIT` |
| stderr | `NOTICE: G12 ACCEPTANCE: PASS — 27 DEFINER functions, 5 Owners, column-level SELECT and RLS boundaries verified` |
| FAIL / SQLSTATE 55000 | 0 |
| G12-1 至 G12-5 | 全部 PASS |
| 执行前快照 | 515 行，exit 0 |
| 执行后快照 | 515 行，exit 0 |
| 快照 diff | `diff -u` exit 0，0 行差异 |

---

## 四、测试执行结果（严格顺序；CART-T1 失败即停止）

执行入口：`cd apps/api && RUN_DB_TESTS=1 pnpm exec vitest run src/cart/cart.postgres.integration.test.ts`，逐用例以 `-t` 精确过滤、独立进程、按序单独执行，每项保留 stdout/stderr/退出码/耗时/元数据。

| 用例 | 状态 | 退出码 | 说明 |
|---|---|---|---|
| **CART-T1** | **FAIL（Fixture 播种阶段）** | 1 | 在 `seedFixtures` 的 `INSERT INTO store` 处被数据库唯一约束 `store_tenant_active_uq` 拒绝（SQLSTATE `23505`，detail `Key (tenant_id)=(01M8KAXYZAV8S02P8SF2XZ1TJP) already exists.`）。断言尚未执行。 |
| CART-T2 | NOT EXECUTED（STOP） | — | 前序失败触发停止条件 |
| CART-T3 | NOT EXECUTED（STOP） | — | 同上 |
| CART-T4 | NOT EXECUTED（STOP） | — | 同上 |
| CART-T5 | NOT EXECUTED（STOP） | — | 同上 |
| CART-T6 | NOT EXECUTED（STOP） | — | 同上 |
| CART-T7 | NOT EXECUTED（STOP） | — | 同上 |
| **CART-T8** | **N/A** | — | 冻结 0014 无 cancelled→active guard trigger，保持 skip |
| **CART-T9** | **N/A** | — | 冻结 0014 无 updated_at trigger，保持 skip |
| CART-T10 | NOT EXECUTED（STOP） | — | 停止条件 |
| CART-T11 | NOT EXECUTED（STOP） | — | 停止条件 |
| CART-T12 | NOT EXECUTED（STOP） | — | 停止条件 |

CART-T1 原始证据：`GCOS_MVP05_S2_T1_T12_EXECUTION_EVIDENCE/T01.stdout.txt`、`T01.stderr.txt`、`T01.meta.txt`。
耗时：Vitest 报告 `Duration 691ms`；开始/结束时间见 `T01.meta.txt`。

### 4.1 失败机制（已实证，非推断）

1. `seedFixtures()` 先在事务外执行 `ensureApprovedCurrency()`，插入 `approved_currency(code='USD', created_by=ids.userA)` 并自动提交（返回 `currencyInserted=true`）。
2. 随后在同一函数内开启事务，插入 app_user / tenant / store。
3. store 插入同时写入 `store-a` 与 `store-other` 两个 `tenant_id=tenantA` 的 active store，违反冻结 schema 的 `store_tenant_active_uq` 唯一约束 → `23505`，事务 ROLLBACK，函数抛错。
4. 因 `beforeEach` 中 `currencyInserted = await seedFixtures(...)` 未返回，`currencyInserted` 保持默认 `false`；`afterEach` 的 `cleanupFixtures(..., currencyInserted=false)` 因此**未删除 USD 行**。
5. 净结果：事务内 tenant/store 等已回滚（残留计数 0），但事务外的 USD 参考行成为本轮 Fixture 残留（计数 1）。

ULID 时间戳实证：`USD.created_by=01M8KAXYZATZKY25RVVVQJRM26` 与失败事务 `tenant_id=01M8KAXYZAV8S02P8SF2XZ1TJP` 均解码为 `2026-11-29T09:42:11.690Z`（= 17:42:11 +0800），与 CART-T1 执行同一秒，证明 USD 行由本轮 CART-T1 播种创建。

---

## 五、停止条件判定

| 任务书第六节停止条件 | 是否触发 | 证据 |
|---|---|---|
| 容器/数据库/角色/SHA 与冻结基线不一致 | 否 | 第一节全部 PASS |
| G12-003 失败 | 否 | 第三节 PASS，停止后复验亦 PASS |
| 测试连接未通过 Fail-Closed 检查 | 否 | 第一节 PASS |
| 发现非本轮 Fixture 的数据被修改 | 否 | 残留均为本轮 Fixture（ULID 实证） |
| 出现白名单外写入 | 否 | 见第四节机制，写入均在 Fixture 作用域 |
| **清理失败或残留计数不为零** | **是** | `approved_currency` USD=1 残留（STOP_RESIDUAL） |
| RLS/权限/租户隔离出现异常 | 否 | G12 PASS；无相关断言失败 |
| **测试执行错误可能影响既有数据库状态** | **是** | CART-T1 播种抛错，事务外 USD 行已提交 |
| 数据库备份无法读取或恢复路径不可用 | 否 | 第二节 PASS |

结论：两个停止条件触发，按授权立即停止后续测试，保留原始证据，不自行修复、不重试、不清理残留。

---

## 六、停止点数据库状态对照

| 项目 | 结果 |
|---|---|
| 停止点残留查询 | app_user/tenant/store/product/quote/cart/cart_item 均 0；`approved_currency` USD = 1 |
| 停止点全量快照 | 515 行，exit 0 |
| 快照 diff（对执行前） | `diff -u` exit 0，0 行差异 —— Catalog/RLS/约束/权限结构未变化 |
| 停止后 G12 只读复验 | 17:43:06 +0800，exit 0，PASS NOTICE，无 FAIL |
| 容器最终状态 | ID 一致 / running / healthy / ExitCode 0 |
| 数据库状态完整性 | **结构完整（diff 0）**；存在 1 条本轮 Fixture 数据残留，未清理（依授权禁止自行修复） |

说明：全量快照为 Catalog/RLS/权限结构快照，不覆盖业务表行数据；USD 行为行级残留，因此结构 diff 为 0 与残留计数为 1 并不矛盾。

---

## 七、已执行与未执行操作

### 已执行
- 容器/镜像/卷/端口/数据库身份/角色属性只读核验；
- 冻结 G12、账本、0014a/0014/0015、测试框架全部文件 SHA 重算；
- 一次性 `pg_dump -Fc` 逻辑备份 + `pg_restore -l` 可读取性验证；
- G12-003 只读验收 2 次（执行前、停止后），均 PASS；
- 按序执行 CART-T1（独立进程、Fail-Closed 连接）；
- 停止点残留计数、USD 来源 ULID 时间戳、全量快照对照；
- 证据归档、SHA-256 清单、记忆追加、收尾备份。

### 未执行
- CART-T2–T7、CART-T10–T12（停止条件触发）；
- CART-T8/T9 保持 N/A（设计如此，非停止导致）；
- 任何重试、Fixture 残留清理、源码/测试/配置/Migration/账本/G12 修改；
- 角色/权限/RLS/Policy/Trigger 变更；CartModule 切换；容器/卷重启或删除；生产/云端/支付 Provider 连接。

---

## 八、根因与后续建议（不在本任务授权内，仅提交创始人决策）

- 根因位于测试框架 Fixture 设计：`seedFixtures` 为 tenantA 创建两个 active store，违反冻结 schema 的 `store_tenant_active_uq`；且 USD 参考行在事务外自动提交、`currencyInserted` 标志因异常未回传导致清理遗漏。此缺陷在纯静态验收中不可见，只有真实数据库执行才能暴露。
- 建议（须另行书面授权）：修正 Fixture 使每租户仅一个 active store（T4 的“跨 store”场景改用另一 tenant 或调整约束利用方式），并让 `ensureApprovedCurrency` 纳入同一事务或将 `currencyInserted` 标志在异常路径正确回传；随后清理本轮 USD 残留，再重新申请 T1–T12 执行授权。
- 本任务不修改上述任何内容。

---

## 九、最终状态（按任务书第九节逐项区分）

| 项 | 状态 |
|---|---|
| CART-T1 | FAIL（Fixture 播种阶段，未进入断言） |
| CART-T2–T7 | NOT EXECUTED（STOP） |
| CART-T8 | N/A |
| CART-T9 | N/A |
| CART-T10–T12 | NOT EXECUTED（STOP） |
| G12（执行前 / 停止后） | PASS / PASS |
| Fixture 清理 | FAIL（USD 残留 1 行，依授权未清理） |
| 数据库状态完整性 | PASS（结构 diff 0）/ 存在 1 条本轮数据残留 |

**最终结论：STOPPED — 未达到 T1–T12 INTEGRATION ACCEPTANCE PASS。前置门禁与 G12 全部通过，但 CART-T1 真实数据库执行失败并触发停止条件，已按授权停止、保留证据、等待创始人下一阶段授权。**

---

## 十、收尾永久备份

按 `GCOS-PERMANENT-BACKUP-POLICY-001` 执行非破坏性全量备份（`RUN_BACKUP.cmd` 等价命令 `--no-prune`）：

| 项目 | 结果 |
|---|---|
| Backup ID | `GCOS_BACKUP_20261129_174421` |
| 路径 | `<BACKUP_ROOT>\GCOS_BACKUP_20261129_174421` |
| 文件数 / 字节 / ZIP | 3,778 / 262,357,627 / 13 |
| CRC | PASS |
| 恢复抽样 | 12/12 验证通过，mismatches 0 |
| 缺失文件 | 0 |
| Prune | SKIPPED / NON_DESTRUCTIVE，deleted 0，managed_count 51 |
| 备份后 verify | PASS — checked 3,778，mismatches 0，generated 7/7，关键文件全部存在 |

未删除任何历史备份；`<BACKUP_ROOT>` 中非本备份系统创建的文件未改动。备份证据见证据清单 `BACKUP.stdout.txt` / `BACKUP_VERIFY.stdout.txt`。

---

## 十一、证据文件清单

| 类型 | 路径 |
|---|---|
| 本报告 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_POSTGRES_INTEGRATION_EXECUTION_REPORT.md` |
| 执行前身份核验 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_EXECUTION_PREFLIGHT_DB.sql` / `.stdout.txt` / `.stderr.txt` |
| G12 执行前证据 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_EXECUTION_G12_*.txt` |
| 备份 TOC | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_EXECUTION_BACKUP_RESTORE_LIST.txt` |
| CART-T1 证据 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_EXECUTION_EVIDENCE/T01.*` |
| 停止点残留 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_EXECUTION_EVIDENCE/STOP_RESIDUAL.*` |
| USD 来源 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_EXECUTION_USD_ORIGIN.sql` |
| 停止点 G12 复验 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_EXECUTION_EVIDENCE/STOP_G12.*` |
| 停止点快照对照 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_EXECUTION_EVIDENCE/STOP_POST_SNAPSHOT.*` / `STOP_SNAPSHOT_DIFF.txt` |
| SHA-256 清单 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_EXECUTION_EVIDENCE/SHA256_MANIFEST.txt` |

完成后立即停止，等待创始人下一阶段授权。
