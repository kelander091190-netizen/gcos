# B — PostgreSQL 完整 17 步 UP Migration 执行报告

- 文件：`B_FULL_UP_MIGRATION_EXECUTION_REPORT.md`
- 任务：`GCOS-MVP05-S2-B-FULL-UP-MIGRATION-EXECUTION-001`
- 日期：2026-11-28
- 授权状态：APPROVED
- 执行类型：真实隔离 PostgreSQL 测试数据库 Migration 执行
- 前置阶段：G1 只读环境检查、G1A Owner 角色审计、26I-A1 勘误与证据复核
- 最终状态：**FAIL — MIGRATION EXECUTION STOPPED AT STEP 15**

> 本报告只记录实际发生的事。步骤 1–14 的 Migration 已真实提交；步骤 15 `0014a_cart_guard_fix` 真实失败并回滚；步骤 16–17 及后续门禁均未执行。本报告的 FAIL 不表示前 14 步被撤销，也不表示 G12、T1–T12、CartModule 切换或应用连接门禁通过。

---

## 一、执行前强制门禁（Task #179）

执行前门禁日志：`GCOS_BACKUP_SYSTEM/B_PREFLIGHT_GATE.log`

### 1.1 冻结账本与文件 SHA

| 项目 | 结果 |
|---|---|
| 账本文件 | `infrastructure/db/postgres_migration_ledger_control.sql` |
| 账本注册总行数 | 34 |
| UP step_order 1–17 行数 | 17 |
| step_order 序列 | 1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17 |
| 26I 顺序表行数 | 17 |
| 17 个 SQL 文件存在性 | 17/17 |
| 17 个文件 SHA-256 与账本一致 | 17/17 |
| 17 个文件与 26I 顺序表一致 | 17/17 |
| `LEDGER_AND_FILES_ALL_OK` | True |
| 门禁退出码 | 0 |

冻结账本中 step 12 的真实 migration_id 为 `0012_website_public_index_acl`，真实文件为 `infrastructure/db/0012_website_public_index_acl.sql`。任务书中疑似多写 `index` 的表述未用于实际执行；实际执行严格以账本记录为准。

### 1.2 Docker 与网络目标

| 项目 | 结果 |
|---|---|
| Docker Client / Server | `29.9.3` / `29.9.3` |
| Docker context | `docker-desktop` |
| 目标容器 | `gcos-mvp05-s2-pg16-test` |
| 容器 ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` |
| 镜像 | `postgres:16.6` |
| 镜像 digest | `postgres@sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` |
| 状态 / 健康 | `running` / `healthy` |
| 端口绑定 | `127.0.0.1:55432 -> 5432/tcp` |
| 是否公网暴露 | 否 |
| 数据卷 | `gcos-mvp05-s2-pg16-test-data` |
| 凭证 bind mount | 容器内 `/docker-entrypoint-initdb.d/db.env`，`ro` |
| 其他 gcos 容器 | 未发现 |

### 1.3 数据库目标与空库状态

| 项目 | 结果 |
|---|---|
| 当前数据库 | `gcos_mvp05_s2_test` |
| 连接角色 | `gcos_test_admin` |
| session_user | `gcos_test_admin` |
| 数据库 owner | `gcos_test_app` |
| PostgreSQL 版本 | `16.6 (Debian 16.6-1.pgdg120+1)` |
| 只读会话 | `on` |
| public schema | 存在，owner `pg_database_owner` |
| 表 / 索引 / 约束 / 函数 / 触发器 / RLS / Policy | 全为 0 |
| `gcos_migration%` 表 | 0 |
| `public.product` / `cart` / `cart_item` / 公开索引表 / `gcos_tenant_id()` | 全部 ABSENT |
| `gcos_app` 角色 | false |
| 五个专用 Owner 角色 | 全部 false |
| Owner 成员关系 | 0 |
| 24 号失败残留 | 未发现 |

结论：数据库身份、版本、空库状态、连接角色与 G1 报告一致，允许进入 B 阶段。

---

## 二、执行方式与边界

- 使用容器内既有只读凭证配置；命令和日志均未写出明文密码。
- 每一步执行前重新计算文件 SHA-256，并单独查询 `current_database()/current_user/session_user`。
- 每一步均保存完整 stdout、stderr、退出码、UTC 时间、文件 SHA 与执行后 catalog 快照。
- 步骤 1–4 的迁移文件没有显式 `BEGIN/COMMIT`，使用 `psql -1` 单事务执行。
- 步骤 5–15 的迁移文件自带事务边界，按文件自身事务执行。
- 任一步失败立即停止；未自动重试、未自动 Down、未跳过、未修改任何 Migration 文件。
- 未执行 `postgres_migration_ledger_control.sql` 以创建数据库内账本表；数据库侧 `gcos_migration%` 表数保持 0，执行状态由外部日志与 `B_EXECUTION_SUMMARY.csv` 记录。

严格未执行事项：

| 事项 | 状态 |
|---|---|
| step 16 `0014_cart` | 未执行 |
| step 17 `0015_security_definer_owner_hardening` | 未执行 |
| G12 `postgres_security_acceptance.sql` | 未执行 |
| T1–T12 集成测试 | 未执行 |
| 任何 Down Migration | 未执行 |
| CartModule 切换 | 未执行 |
| 应用连接门禁、密码轮换、默认回退移除 | 未执行 |
| 容器、卷、网络、备份修改或清理 | 未执行 |
| 生产/云端数据库 | 未连接 |

---

## 三、执行结果总表

执行汇总：`GCOS_BACKUP_SYSTEM/B_EXECUTION_SUMMARY.csv`

| step | migration_id | 文件 SHA 一致 | Migration 退出码 | 结果 |
|---:|---|---|---:|---|
| 1 | `0001_auth_tenant` | 是 | 0 | PASS（辅助检查已修正，见 §4.1） |
| 2 | `0002_store` | 是 | 0 | PASS |
| 3 | `0003_file_object` | 是 | 0 | PASS |
| 4 | `0004_product` | 是 | 0 | PASS |
| 5 | `0005_file_scan_security` | 是 | 0 | PASS |
| 6 | `0006_orders_delivery` | 是 | 0 | PASS |
| 7 | `0007_platform_admin` | 是 | 0 | PASS |
| 8 | `0008_platform_owner_uniqueness` | 是 | 0 | PASS |
| 9 | `0009_platform_owner_lifecycle` | 是 | 0 | PASS |
| 10 | `0010_platform_owner_audit_identity` | 是 | 0 | PASS |
| 11 | `0011_website_builder` | 是 | 0 | PASS |
| 12 | `0012_website_public_index_acl` | 是 | 0 | PASS |
| 13 | `0013_quote_fee` | 是 | 0 | PASS |
| 14 | `0013_quote_access_write.patch` | 是 | 0 | PASS |
| 15 | `0014a_cart_guard_fix` | 是 | 3 | **FAIL — 已停止** |
| 16 | `0014_cart` | — | — | 未执行 |
| 17 | `0015_security_definer_owner_hardening` | — | — | 未执行 |

结果：**14/17 UP Migration 已真实提交；1 个真实失败；2 个未执行。**

---

## 四、过程中的非 Migration 异常与处置

### 4.1 执行计划文件 CRLF 导致的预执行误判

- 首次生成的 `B_EXECUTION_PLAN.tsv` 在 Windows 文本模式下产生 CRLF；
- step 1 读取到的 `expected_sha256` 尾部带 `\r`，被误判为 SHA 不一致；
- 该扰动发生在任何 Migration SQL 之前；
- 立即只读复核：`TABLE_COUNT=0`、`FUNCTION_COUNT=0`、`ROLE_gcos_app=false`，证明数据库仍为空；
- 原始日志保留为 `B_STEP_01_0001_auth_tenant_FALSE_START_CRLF.log`；
- 以 LF 换行重建执行计划后重跑。

### 4.2 shell 严格模式下的退出码捕获错误

- 第二次启动在读取 `PIPESTATUS` 时触发 `unbound variable`；
- 该错误发生在 step 1 预身份查询之后、Migration 执行之前；
- 再次只读复核仍为空库；
- 原始日志保留为 `B_STEP_01_0001_auth_tenant_FALSE_START_PIPESTATUS.log`；
- 改为显式临时文件捕获退出码后重跑。

### 4.3 step 1 辅助目录检查 SQL 作者错误

- step 1 Migration 本身退出码 0，事务已提交；
- 我附加的只读 catalog 检查 SQL 使用了 `ORDER BY 2`，但该 SELECT 只有一个输出列；
- PostgreSQL 报错 `ORDER BY position 2 is not in select list`，辅助检查退出码 3；
- 原始日志 `B_STEP_01_0001_auth_tenant.log` 原样保留，未重写为 PASS；
- 未重跑 Migration；
- 使用修正后的只读查询生成 `B_STEP_01_0001_auth_tenant_CORRECTED_POSTCHECK.log`，退出码 0；
- 修正核验结果：5 张表、2 个函数、3 个 RLS 表、3 条策略、`gcos_app` 非 SUPERUSER/非 BYPASSRLS/可登录；
- `B_EXECUTION_SUMMARY.csv` 中 step 1 标记为 PASS，并在 note 列明示“migration_exit_0; original_postcheck_sql_authoring_error; corrected_readonly_verification_pass”。

---

## 五、step 15 真实失败详情

失败日志：`GCOS_BACKUP_SYSTEM/B_STEP_15_0014a_cart_guard_fix.log`

### 5.1 失败点

```text
BEGIN
ERROR:  operator does not exist: oidvector = oid[]
LINE 6:      AND p.proargtypes = '{}'::oid[]
HINT:  No operator matches the given name and argument types.
QUERY:  SELECT p.oid
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname = 'gcos_tenant_id'
          AND p.proargtypes = '{}'::oid[]
CONTEXT:  PL/pgSQL function inline_code_block line 34 at SQL statement
MIGRATION_EXIT=3
```

### 5.2 判定

- 这是 `0014a_cart_guard_fix.sql` 自身的 SQL 类型比较缺陷：`pg_proc.proargtypes` 是 `oidvector`，不能直接与 `oid[]` 比较。
- 文件 SHA 与冻结账本一致，未发生文件被篡改或误选文件。
- 连接身份、数据库名、迁移顺序均正确。
- Migration 在 `BEGIN` 后失败，连接退出导致事务回滚；
- 执行后 catalog 计数与 step 14 完全相同，未发现部分提交。

### 5.3 回滚确认

最终只读核验：`GCOS_BACKUP_SYSTEM/B_FINAL_STATE_VERIFICATION.log`

| 项目 | step 14 后 | step 15 失败后 | 结论 |
|---|---:|---:|---|
| 表数 | 31 | 31 | 无变化 |
| 索引数 | 92 | 92 | 无变化 |
| 约束数 | 168 | 168 | 无变化 |
| 函数数 | 33 | 33 | 无变化 |
| 触发器数 | 9 | 9 | 无变化 |
| RLS 表数 | 19 | 19 | 无变化 |
| Policy 数 | 19 | 19 | 无变化 |
| `product_id_store_tenant_uq` | 0 | 0 | 0014a 未留下对象 |
| `public.cart` | ABSENT | ABSENT | 0014 未执行 |
| `public.cart_item` | ABSENT | ABSENT | 0014 未执行 |
| 五个专用 Owner | false | false | 0015 未执行 |

---

## 六、最终数据库状态

- 当前数据库：`gcos_mvp05_s2_test`
- 当前连接角色：`gcos_test_admin`
- PostgreSQL：16.6
- 已存在：`gcos_app`、`gcos_s1_owner`、step 1–14 创建的业务对象、平台/Quote/Website 函数与索引表。
- 不存在：`product_id_store_tenant_uq`、`cart`、`cart_item`、五个新 Owner、数据库内 Migration 账本表。
- 当前状态可概括为：**基础库已初始化到 step 14；Cart 相关迁移尚未进入数据库。**

此状态不等于：

- 17 步完整 UP 成功；
- 0014a / 0014 / 0015 通过；
- G12 通过；
- T1–T12 通过；
- Cart/Quote PostgreSQL 集成通过；
- CartModule 已切换。

---

## 七、需要创始人独立授权的事项

1. 是否授权修复 `0014a_cart_guard_fix.sql` 的 `oidvector = oid[]` 缺陷。任何修复都必须先形成独立补丁、复核 SHA、更新账本并重新冻结基线。
2. 修复后是否允许从当前 step 14 状态继续 step 15，而不是重建或清理数据库。
3. 是否授权 step 16 `0014_cart` 与 step 17 `0015_security_definer_owner_hardening`。
4. 是否授权执行 G12、T1–T12、Cart/Quote 集成测试、应用连接门禁或 CartModule 切换。
5. 是否调整永久备份滚动策略以纳入本轮全部证据；此前旧备份删除未获授权，未重试或绕过。

未经上述独立授权，本轮结果保持为 FAIL 停止态，不自动续跑、不自动修复、不自动清理。

---

## 八、证据文件

主要证据位于 `GCOS_BACKUP_SYSTEM/`：

- `B_PREFLIGHT_GATE.log` — 执行前强制门禁。
- `B_EXECUTION_PLAN.tsv` — 从冻结账本提取的 17 步执行计划。
- `B_EXECUTION_SUMMARY.csv` — 逐步执行结果汇总。
- `B_STEP_01_0001_auth_tenant.log` — step 1 原始执行日志。
- `B_STEP_01_0001_auth_tenant_CORRECTED_POSTCHECK.log` — step 1 修正后的只读核验。
- `B_STEP_01_0001_auth_tenant_FALSE_START_CRLF.log` — CRLF 误判原始日志。
- `B_STEP_01_0001_auth_tenant_FALSE_START_PIPESTATUS.log` — shell 退出码错误原始日志。
- `B_STEP_02_*.log` 至 `B_STEP_15_*.log` — step 2–15 原始执行与 catalog 快照。
- `B_FINAL_STATE_VERIFICATION.log` — 失败后最终只读状态核验。
- `B_FULL_UP_SHA256.csv` — 本轮证据文件 SHA-256 清单。

所有证据均未包含明文数据库密码。本报告 SHA-256 以 `B_FULL_UP_SHA256.csv` 为准；CSV 自引用行按既有规则留空。

---

## 九、最终状态

**FAIL — MIGRATION EXECUTION STOPPED AT STEP 15**

含义：

- step 1–14 已真实执行并提交；
- step 15 因 SQL 类型比较缺陷真实失败并回滚；
- step 16–17 及所有后续门禁未执行；
- 当前数据库处于可审计的 step 14 状态；
- 等待创始人独立授权后，才能进入修复或续跑流程。

---

## 十、永久备份收尾状态

- 已尝试执行 `GCOS_BACKUP_SYSTEM/RUN_BACKUP.cmd`。
- 备份程序在滚动保留阶段请求删除最旧受管备份 `<BACKUP_ROOT>\GCOS_BACKUP_20261128_004748`。
- 用户明确拒绝该 bulk delete；命令被安全策略阻断，删除操作未执行。
- 未重试、未改用其他删除方式、未绕过权限。
- 因此本轮 B 阶段成果尚未进入新的受管备份；旧备份保持原样。
- 这不影响本报告与证据文件在工作区内的完整性，但影响永久备份制度所要求的“逐轮收尾备份”。需要创始人单独授权调整滚动策略或明确允许删除最旧受管备份后再补做备份。
