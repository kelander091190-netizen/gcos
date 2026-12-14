# gcos_app 认证链路只读诊断 — 最终报告

- 任务编号：`GCOS-FIRST-COMMERCIAL-RELEASE-GCOS-APP-AUTH-READONLY-DIAGNOSTIC-001`
- 状态：批准
- 任务性质：`FOUNDER-AUTHORIZED READ-ONLY DIAGNOSTIC`
- 工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 最终状态：`DIAGNOSTIC COMPLETE — STOP`

## 1. 最终结论

```text
DIAGNOSTIC TASK STATUS: PASS
FAILURE LAYER: VERIFIED — PostgreSQL authentication handshake
gcos_app AUTHENTICATION RESULT: FAIL
ROOT CAUSE: UNKNOWN
CONFIG LOADING PRIORITY: VERIFIED
CREDENTIAL INJECTION CHAIN: PARTIAL / BROKEN
PRODUCTION CONNECTION DEFAULTS: MISMATCH WITH ISOLATED TEST TARGET
E13: UNKNOWN / NOT CLOSED
CART POSTGRES INTEGRATION: BLOCKED / NOT RUN
COMMERCIAL RELEASE READINESS: BLOCKED
NEXT ACTION: WAIT FOR FOUNDER AUTHORIZATION
```

本诊断完成了授权范围内的只读定位：失败发生在 PostgreSQL 对 `gcos_app` 的认证握手/连接获取层，早于 RLS、SQL 权限、业务事务与 Cart 断言。

具体根因仍为 `UNKNOWN`。在不读取或比较秘密值、不查询 verifier、不改角色口令的前提下，无法在“`APP_PASSWORD` 与当前 `gcos_app` verifier 不一致”“`APP_DB_PASSWORD` 别名/临时 env 注入不一致”“两条链使用不同且均已过期的来源”之间做出可验证裁决。

## 2. 已确认事实

1. `db.env` 只有两个键名：`POSTGRES_PASSWORD`、`APP_PASSWORD`；未读取或输出其值。
2. 当前进程环境未设置 `TEST_DATABASE_URL`、`APP_DB_PASSWORD`、`APP_PASSWORD`、`POSTGRES_HOST/PORT/DB`、`APP_DB_USER`。
3. 容器环境变量名包含 `APP_PASSWORD`、`POSTGRES_PASSWORD`、`POSTGRES_DB`、`POSTGRES_USER`，不含 `APP_DB_PASSWORD` 或 `TEST_DATABASE_URL`。
4. 计划的 SRC-5 `C:/Users/Administrator/.gcos_secrets/app-db.env` 不存在；工作区与 `apps/api` 下均无 `.env`。
5. 生产 `DatabaseModule` 的连接默认值是 `127.0.0.1:5432/gcos_dev`，与隔离测试目标 `127.0.0.1:55432/gcos_mvp05_s2_test` 不一致；且存在 `APP_DB_PASSWORD` 硬编码开发回退。
6. 测试配置以 `TEST_DATABASE_URL` 为唯一入口；`APP_DB_PASSWORD` 是规范口令键，`APP_PASSWORD` 仅通过 `loadTestDbEnvFile()` 别名回退。
7. Python/psycopg2 前置检查直接使用 `APP_PASSWORD`，固定目标为隔离库，客户端 `sslmode=prefer`，会话实际 `ssl=off`。
8. Node 历史测试与 Python 前置检查两条独立链均落入同一认证失败分类，但驱动表现不同：Node 历史记录为 SQLSTATE `28P01`；psycopg2 连接期异常为 `OperationalError`，pgcode `None`。

## 3. 失败层判定

```text
CONFIG PARSE / FAIL-CLOSED: PASS BY CONTROL FLOW
TARGET DATABASE / ROLE NAME ASSERTION: VERIFIED
TCP / POSTGRESQL SERVER AVAILABILITY: VERIFIED
AUTHENTICATION HANDSHAKE: FAIL
RLS / TABLE PERMISSION / SQL CONSTRAINT / BUSINESS ASSERTION: NOT REACHED
```

认证失败发生在 `pool.connect()` 或 libpq `connect()` 阶段。此前把 RLS、策略、约束或 CartService 作为原因均不成立，因为这些阶段尚未进入。

## 4. 交付物

- `FINAL_REPORT.md`
- `AUTH_CONFIG_SOURCE_REPORT.md`
- `CREDENTIAL_INJECTION_CHAIN_REPORT.md`
- `CONNECTION_PARAMETER_REPORT.md`
- `AUTH_FAILURE_CLASSIFICATION.md`
- `SECURITY_BOUNDARY_REPORT.md`
- `SHA256SUMS.txt`

证据：`evidence/`，包括源文件 SHA、env 元数据、容器环境变量名、参数矩阵、调用链和非秘密摘要。

## 5. 对本任务之外状态的影响

- 本诊断不关闭 E13；E13 仍 `UNKNOWN`。
- 本诊断不授权 Credgen C 阶段、T-08 或正式凭证发布。
- 本诊断不使 Cart PostgreSQL 集成变为 PASS；仍 `BLOCKED / NOT RUN`。
- 本诊断不改变商业发布阻断状态。

## 6. 创始人裁决输入

1. 授权对 `gcos_app` 凭证源与 verifier 做受控同步诊断或安全轮换；
2. 授权修复生产默认连接参数与硬编码回退；
3. 授权在新的隔离 env 注入方案下重试真实 `gcos_app` 认证；
4. 保持阻断，不进入后续商业链路开发。

以上选项均未由本任务自行选择。

## 7. 强制收尾备份

为避免当前会话 `jsonl` 竞态，先把四个 conversation 源目录复制到短路径稳定快照 `I:/.gcos_conv_snap_AUTODIAG`，共 1,095 文件（1,074 / 1 / 19 / 1）、0 skipped；临时配置仅替换四个 `path` 与 `staging_root=I:/.s1`，官方 `config.json` 与备份脚本未修改。

- 快照：`I:/GCOS/GCOS_BACKUP_20261201_142555`，模式 `NON_DESTRUCTIVE (--no-prune)`，状态 `BACKUP PASS`。
- 统计：8,873 文件、700,414,043 字节、22 ZIP；逐文件 SHA 8,873/8,873 PASS；ZIP CRC/testzip 22/22 PASS；恢复抽样 12/12 PASS。
- 独立 `verify`：`checked=8873`、`mismatches=[]`、`generated_checked=7`、`generated_mismatches=[]`、`result=PASS`；关键文件 8/8 齐备。
- 七份交付物在 `project_workspace` 与 `implementation_reports` 两份副本均 7/7 源端/快照端 SHA MATCH。
- 旧备份数 130 → 131；`deletion_log.ndjson` 无本轮编号，未删除旧备份。
- 脚本在快照发布、`index.json` 更新与报告生成后追加 `backup_log.ndjson` 时抛 `PermissionError`，编号未进入 `backup_log.ndjson`；未重试、未改账本。最终状态：`BACKUP DATA VERIFICATION PASS — AUDIT LOG APPEND INCOMPLETE`。
- 早前中断残留 `I:/.s1/GCOS_BACKUP_20261201_135419` 仍保留，未发布为正式快照，未删除或清理。
- 本节与最终 `SHA256SUMS.txt` 在快照发布后更新，不在该快照内。
