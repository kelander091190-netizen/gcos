# Migration 证据时间线 — 0014 / 0014a

- 任务编号：`GCOS-FIRST-COMMERCIAL-RELEASE-CART-MIGRATION-RECONCILIATION-001`
- 时间基准：证据文件中记录的 UTC/+0800 时间；本轮未重新连接数据库。
- 证据等级：`PRIMARY` 原始执行日志/结果 JSON；`REPORT` 汇总报告；`FILE` 源文件与账本；`READONLY` 既有只读连接结果；`STATEMENT` 文档陈述。
- 结论标签：`VERIFIED` / `INFERRED` / `UNKNOWN` / `NOT TESTED`。

## 时间线

| 序号 | 时间 | 事件 | 证据来源 | 证据类别 | 关键事实 | 可信度 | 适用范围 / 标签 |
|---:|---|---|---|---|---|---|---|
| 0 | 2026-11-28T13:22:37+08:00–13:22:38+08:00 | 24 号任务首次尝试 `0014_cart` UP | `M25_MIGRATION_UP_RESULT.json`、`M25_MIGRATION_UP.log`、24 号报告 §E | PRIMARY | SHA `5c8291cb...2bcf97`；退出码 3；`public.product` 不存在；空白库缺 0001–0013；事务回滚 | 高 | VERIFIED：这是首次 FAIL，库为空白，不是后续 PASS 库 |
| 1 | 2026-11-28 07:57–07:58 UTC | B 阶段完整 UP Migration 执行 step 1–14 | `B_EXECUTION_SUMMARY.csv`、`B_FULL_UP_MIGRATION_EXECUTION_REPORT.md` §3 | PRIMARY + REPORT | step 1–14 全部 PASS，退出码 0；库内 `gcos_migration%` 表数 0；未执行 `postgres_migration_ledger_control.sql` | 高 | VERIFIED：基础对象已提交；库内控制表未创建 |
| 2 | 2026-11-28T07:58:16Z–07:58:18Z | step 15 `0014a_cart_guard_fix` 首次执行失败 | `B_STEP_15_0014a_cart_guard_fix.log`、`B_EXECUTION_SUMMARY.csv` 第 16 行 | PRIMARY | 文件 SHA `d5300855...d4a9`；退出码 3；`oidvector = oid[]`；事务回滚；对象计数与 step14 相同 | 高 | VERIFIED：这是 FAIL，不是 PASS；0014a 补丁前状态 |
| 3 | 2026-11-28（失败后） | 0014a 缺陷分析、最小补丁设计与决策草案 | `0014A_OIDVECTOR_DEFECT_ANALYSIS_REPORT.md` §3/§8 | REPORT + FILE | 根因为单行谓词类型不兼容；建议 `p.pronargs = 0`；预期新 SHA `adf51a93...bafed`；未连接数据库 | 高 | VERIFIED：设计层事实；NOT TESTED：真实执行 |
| 4 | 2026-11-28 | 正式补丁实施与账本重新冻结 | `0014A_PATCH_IMPLEMENTATION_AND_LEDGER_REFREEZE_REPORT.md` §3/§4/§6 | PRIMARY + REPORT | 0014a Up SHA `d530...` → `adf51...`；账本 SHA `1e9f...` → `c336...`；32/32 静态检查 OK；数据库未连接 | 高 | VERIFIED：文件级补丁与冻结；NOT TESTED：数据库执行 |
| 5 | 2026-11-28T08:42:30Z | step 15 补丁后重跑 PASS | `C_STEP_15_RESULT.json`、`GCOS_MVP05_S2_POSTGRES_STEP15_17_EXECUTION_REPORT.md` §5.1 | PRIMARY + REPORT | SHA `adf51a93...bafed`；退出码 0；COMMIT；`product_id_store_tenant_uq` 1；catalog 31/93/169/33/9/19/19 | 高 | VERIFIED：0014a PASS 的历史执行事实 |
| 6 | 2026-11-28T08:43:00Z | step 16 `0014_cart` UP PASS | `C_STEP_16_RESULT.json`、续跑报告 §5.2 | PRIMARY + REPORT | SHA `5c8291cb...2bcf97`；退出码 0；COMMIT；`cart`/`cart_item` 存在；RLS/FORCE/policies/indexes/grants/22 项约束通过；catalog 33/103/191/33/9/21/21 | 高 | VERIFIED：0014 PASS 的历史执行事实 |
| 7 | 2026-11-28T08:43:27Z–08:43:28Z | step 17 `0015` UP PASS | `C_STEP_17_RESULT.json`、续跑报告 §5.3 | PRIMARY + REPORT | 退出码 0；五个 Owner 角色与 27 个 DEFINER 函数矩阵 PASS；catalog 33/103/191/33/9/21/21 | 高 | VERIFIED：后续安全加固已提交；非本任务核心但支撑结构指纹 |
| 8 | 2026-11-28（step15–17 阶段 A） | 执行前身份与账本假设修正 | `A_DB_IDENTITY.stdout.txt`、`A_INITIAL_ASSUMPTION_*`、续跑报告 §7 | PRIMARY + REPORT | 身份仅记录 `gcos_mvp05_s2_test|gcos_test_admin|gcos_test_admin|16.6`；查询 `public.gcos_migration_applied` 返回 relation does not exist；改用外部账本 + catalog | 高 | VERIFIED：库内控制表当时不存在；历史执行时数值 OID UNKNOWN |
| 8a | 2026-12-01T03:09:45+0800 | Credgen B 阶段当前库身份只读核验 | `DATABASE_IDENTITY_REPORT.md` §2/§3、`DB_RAW_RESULTS_V3.json` Q01/Q02/Q07 | READONLY | 当前库 `oid=16385`；`inet_server_addr=172.17.0.2/32`；`cart` 与 `cart_item` 的 RLS/FORCE 均为 true；库/角色/版本一致 | 高 | VERIFIED：当前库 OID=16385 与部分当前结构；历史 OID 仍 UNKNOWN |
| 9 | 2026-11-29 | T1–T12 第二轮执行前核验 | `GCOS_MVP05_S2_T1_T12_POSTGRES_INTEGRATION_EXECUTION_002_REPORT.md` §2 | REPORT + READONLY | 容器 ID/卷/端口/库名/版本一致；冻结 SHA PASS 34/34；catalog 33/103/191/33/9/21/21；首次前置 SQL 误查“仅作为文件存在、从未在数据库中创建”的控制表 | 高 | VERIFIED：历史结构仍存在；控制表仍缺失 |
| 10 | 2026-11-29 18:52–18:55 +0800 | CART-T1 003 执行 | `GCOS_MVP05_S2_CART_T1_POSTGRES_INTEGRATION_EXECUTION_003_REPORT.md` §2/§4/§5 | REPORT + READONLY | 身份、容器、卷、结构计数一致；G12 PASS；CART-T1 因 `gcos_app` 认证失败 `28P01` FAIL；T2–T12 未执行 | 高 | VERIFIED：集成测试未通过；不得写为 PASS |
| 11 | 2026-12-01 | Cart 持久化任务只读 Migration 核对 | `DB_READONLY_MIGRATION_CHECK.json`、`MIGRATION_VERIFICATION.md` | READONLY | `cart`/`cart_item` 存在；三个控制表 `null`；`ledger_available=false`；`stop_required=true`；SHA 34/34 文件级 PASS | 高 | VERIFIED：当前只读证据；STOP 依据 |
| 12 | 2026-12-01 | 本任务证据对账 | 本目录八份交付物 | FILE | 只读复核文件与既有报告；未连接数据库；未执行 SQL/Migration | 高 | VERIFIED：本轮范围；NOT TESTED：当前完整运行态结构 |

## 时间线判读

[VERIFIED] 0014 的历史也不是单一结果：24 号任务曾在空白库首次执行失败（`public.product` 缺失），B 阶段 step16 当时未执行，随后 step15–17 续跑才形成 0014 PASS。三次事件的库准备状态与证据层级不同，不能互相替代。

[VERIFIED] 0014a 的历史不是单一 PASS：存在一次补丁前 FAIL 和一次补丁后 PASS，二者使用不同 SHA。任何把 `d5300855...d4a9` 误称为 0014a PASS 文件的说法都与原始日志冲突。

[VERIFIED] 一手运行时证据独立于汇总报告：M25_MIGRATION_UP_RESULT.json、B_STEP_15_0014a_cart_guard_fix.log、A_INITIAL_ASSUMPTION_*.stderr.txt、C_STEP_15/16/17_RESULT.json、A_DB_IDENTITY.stdout.txt 与 BACKUP_TOC.stdout.txt 均为原始结果/日志/目录证据；报告是对这些一手证据的汇总。D21 审计 CSV 中与 credgen 相关的 DATABASE_OID=42 是 fake adapter 常量，与本对账无关，未作为证据使用。

[VERIFIED] 0014 PASS 与 0014a PASS 的原始执行日志在同一个 `GCOS_MVP05_S2_POSTGRES_STEP15_17_EXECUTION_001` 证据目录中，且后续 T1–T12 与 CART-T1 003 报告多次观察到相同结构指纹，说明历史 PASS 并非孤立报告。

[INFERRED] 控制表缺失从 B 阶段开始前、step15–17、T1–T12 到 Cart 只读核验始终一致；最合理解释是执行模型从未依赖库内控制表，而非中途删除。

[VERIFIED] 当前 B 阶段只读核验保存了 `oid=16385`，并确认 `cart`/`cart_item` 的 RLS+FORCE 为 true；[UNKNOWN] 历史执行报告未保存数值 OID，当前也未保存逐列/逐策略/逐索引快照，因此历史 OID 同一性与当前完整结构一致性未关闭。
