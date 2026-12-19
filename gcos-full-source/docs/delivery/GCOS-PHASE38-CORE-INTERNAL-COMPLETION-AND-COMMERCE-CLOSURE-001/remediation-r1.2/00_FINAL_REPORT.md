# GCOS Phase38 R1.2 — 真实业务计量与配额闭环 最终报告

任务标识：`GCOS-PHASE38-R1.2-REAL-BUSINESS-METERING-AND-QUOTA-CLOSURE-001`

## 1. 任务性质与边界

本轮是 Phase38 R1.1 的集中修复与最终业务闭环验收：不是重新盘点、不是重新开发订阅系统、不是仅改报告。基线为 delivery 分支 HEAD `f9582bcbcaf7bc80bd711f6555c940310bc386cd`；未修改 `main`、未强推、未重写历史、未合并 PR、未部署、未连真实支付、未执行生产迁移、未改冻结 migration ledger、未绕过 RLS、未给 `gcos_app` 加 BYPASSRLS。

## 2. 安全门

- 起始 HEAD / 工作区：`f9582bcbcaf7bc80bd711f6555c940310bc386cd`，clean。
- 远端 HEAD 用只读 API 复核，仍为上述值，无他人提交覆盖。
- 安全备份 `I:/GCOS_R1_1_SAFETY_20261219B` 独立 verify PASS（34,487 文件 / 2,406,592,000 字节 / key 44/44 / restore sample 35/35）。见 `evidence/backup_verify_pre_r1_2.log`。
- 源码修改在 verify PASS 后开始。

## 3. P0 / P1 修复

| 编号 | 缺陷 | 修复要点 | 证据 |
|---|---|---|---|
| P0-01 | 媒体 Worker 计量幂等键断链（`LIKE '%:' || ref` 无法匹配完整键） | 改为 `idempotency_key = p_idempotency_key` 精确匹配，解析并校验 tenant/metric/businessRef | `02_MEDIA_METERING_CLOSURE.md`、`evidence/media_metering_pg16.log` |
| P0-02 | `gcos_meter_and_confirm` 外层吞掉嵌套 confirm 失败 | 聚合外层与嵌套 `confirm.ok/code`，失败时外层 `ok=false` 并回滚 | `01_AUDIT_FINDINGS_REMEDIATION.md` |
| P1-01 | 终态失败/取消未释放配额 | Worker FAILED/DEAD_LETTER 同事务释放；取消释放；文件所有确定失败路径释放；RETRY_WAIT/UNKNOWN_RESULT 保留 | `02`、`03`、`05`、`evidence/file_metering_nestjs.log` |
| P1-02 | 同幂等键并发竞态 | advisory lock 前置 + 锁内精确幂等 + 23505 安全重读 + 字段一致性校验，20/24 并发同键返回同一 reservation ID | `04_QUOTA_IDEMPOTENCY_CONCURRENCY.md`、`evidence/quota_idempotency_pg16.log` |
| P1-03 | 业务成功无 reservation 也静默计量；`confirmAndMeterOn` 把 POST_PUBLISH 错映射为 VIDEO_PUBLISH | Bridge fail-closed（缺 reservation 抛错）；按 reservation.metric 反查 action | `01`、`evidence/r12_all_targeted.log` |
| P1-04 | 预留过期只有 SQL 函数无调度入口 | 新增 `QuotaExpiryWorkerService` 定时入口（postgres 模式启用、timer unref、可 runOnce） | `05_RESERVATION_LIFECYCLE.md` |

额外 fail-open 修复：为 `FileService` / `DbQuotaEnforcementService` 的按类型注入依赖补显式 `@Inject()` token，消除 esbuild 等剥离元数据的运行方式下计量桥静默失效。见 `09_ENGINEERING_REGRESSION.md` 第 7 节。

## 4. 真实集成测试

- 真实 NestJS `TestingModule` 装配 `DatabaseModule` / `RateLimitModule` / `MinioModule` / `FileModule` / `UnifiedModule`，真实 `BusinessMeteringBridge` 与 PG16 事务。文件计量 8/8 PASS。
- 媒体计量走真实 Bridge 入口（不直接调用 SQL 替代），14/14 PASS。
- 同幂等键并发 2 独立 Pool / 24 并发，6/6 PASS。
- R1.1 PG16 回归 45/45、R1 E2E 20/20、Root test 2197 通过。详见 `09_ENGINEERING_REGRESSION.md`。

## 5. 20 项最终状态

| 状态字段 | 结论 | 依据 |
|---|---|---|
| PLAN_CATALOG | PASS | R1.1 服务端权威目录保留，本轮回归通过 |
| SUBSCRIPTION | PASS | 订阅快照仍是唯一权威来源，R1.1/R1.2 回归通过 |
| ENTITLEMENT | PASS | 计量以 entitlement/quota limit 为准，fail-closed |
| TRUSTED_RENEWAL | PASS（内部可信来源） | R1.1 续费幂等 PG16 回归通过；真实支付不在范围 |
| FILE_USAGE_METERING | PASS | 真实 NestJS FileService 8/8 |
| MEDIA_USAGE_METERING | PASS | 真实 Bridge 14/14 |
| DATABASE_QUOTA_RESERVATION | PASS | PG16 74 迁移 + 精确幂等 |
| SAME_KEY_IDEMPOTENCY | PASS | 24 并发同键同一 reservation ID |
| MULTI_INSTANCE_CONCURRENCY | PASS | 2 独立 Pool 并发验证 |
| BUSINESS_ACTION_ENFORCEMENT | PASS | 缺 reservation fail-closed + metric 反查 action |
| FAILURE_RELEASE | PASS | 终态失败/取消/文件确定失败释放；RETRY_WAIT/UNKNOWN_RESULT 保留 |
| RESERVATION_EXPIRATION | PASS | 真实调度入口 + 过期测试（保 active media / CONFIRMED） |
| OUTBOX_RELIABILITY | PASS（限定范围） | 同事务计量 + provider 幂等 + 可恢复对账；未做跨进程积压压测 |
| PG_PERSISTENCE | PASS | 隔离 PG16 全量验证 |
| RLS_SECURITY | PASS | 跨租户读写拒绝，`RLS_ALL_CHECKS_PASS` |
| ENGINEERING | PASS（含环境 GAP） | typecheck/build/lint 见 09；safe-delete 与全仓 format 为环境 GAP，隔离 dist Web build PASS |
| BACKUP_INTEGRITY | PASS | verify 34,487 文件 / key 44/44 |
| RESTORE_DRILL | PASS | restore sample 35/35 |
| COMMERCIAL_READINESS | PASS（内部闭环） | 计量/配额/失败释放闭环；真实支付未接入，见 10 |
| DEPLOYMENT_READINESS | NOT CLAIMED | 未部署、未执行生产迁移，见 10 |

## 6. 交付

- 交付目录：`docs/delivery/GCOS-PHASE38-CORE-INTERNAL-COMPLETION-AND-COMMERCE-CLOSURE-001/remediation-r1.2/`
- 源码变更清单：`11_SOURCE_CHANGE_MANIFEST.csv`，与 `git diff --name-status` 完全一致。
- Git 提交与远端核对：`12_GIT_DELIVERY.md`。

完成后停止执行，等待 ChatGPT 独立审计。
