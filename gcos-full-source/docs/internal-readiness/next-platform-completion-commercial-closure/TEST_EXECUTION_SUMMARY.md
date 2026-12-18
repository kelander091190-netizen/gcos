> **版本口径（GCOS-PHASE-EVIDENCE-CLOSURE-AND-FINAL-VERIFICATION-001）**：本阶段起始 HEAD = `86b9750189a289ece6a569eb26e77f22946ae837`；本阶段测试 HEAD 与最终 HEAD 见 `FINAL_IMPLEMENTATION_REPORT.md` / `VERSION_CORRESPONDENCE_REPORT.md` 的终态栏。下文出现的 `cc74e17b`/`b162f789`/`98a4e708`/`cb31952` 均为**历史基线或历史证据**，不代表本阶段最终 HEAD；历史记录保留不删。

# TEST_EXECUTION_SUMMARY — 全类型测试汇总（独立）

- 本文件是**测试汇总**，不复述商业流程细节（见 `GCOS_COMMERCE_END_TO_END_REPORT.md`）或浏览器场景清单（见 `GCOS_BROWSER_E2E_REPORT.md`）。
- 测试 HEAD：`b162f789`（大部分证据）与 `86b97501`（最终 HEAD 重跑：Step-up 后全量 vitest 1827/218 exit 0、Outbox 28/0、HTTP 权限矩阵、Web 21/320 + build 0）。版本对应关系见 `VERSION_CORRESPONDENCE_REPORT.md`；历史 `GIT_HEAD=cb31952` 为旧提交，不对应最终交付。

| 类别 | 结果 | 关键计数 | 证据 |
|---|---|---|---|
| API TypeScript | PASS | `tsc --noEmit` exit 0 | `evidence/final_head/`、Step-up 最终核验日志 |
| API 单测 | PASS | vitest exit 0，**201 files passed / 21 skipped；1827 passed / 218 skipped（2045）** | `evidence/http/*`、`INFRASTRUCTURE_FINAL_REVERIFICATION.md` |
| API 构建 | PASS | `pnpm --filter @gcos/api build` exit 0 | 同上 |
| Web TypeScript | PASS | exit 0 / 0 error | `WEB_FINAL_BUILD_AND_TEST_REPORT.md` |
| Web 单测 | PASS | **21 files / 320 passed**，exit 0 | 同上 |
| Web lint | PASS | 0 error / 9 warning（既有未使用导入） | 同上 |
| Web 构建 | PASS | exit 0，BUILD_ID `JZLowGnE_aMJTmdbAFISE` | 同上 |
| PG16 Migration 0056–0060 | PASS | 65 / 0 | `next-security-boundary-commerce-final/evidence/db/` |
| PG16 0061–0064 | PASS | 192 / 0 | 同上 |
| PG16 0065 | PASS | 24 / 0 | 同上 |
| PG16 0066 | PASS | **108 / 0**，0 GUC 平台策略 / 39 角色判据，Down ACL diff=0 | `next_0066_db_verify.log`、`db_role_rls_audit_final_head.log` |
| Outbox 并发真 PG16 | PASS | **28 / 0**（最终 HEAD 重跑） | `evidence/db/OUTBOX_CONCURRENCY_RAW_FINAL.log` |
| Media 真 PG16 故障注入 | PASS | **3 / 0**（超时→UNKNOWN_RESULT、迟到→FENCED、对账收敛） | `evidence/db/media_fault_injection_20261217T111918Z.log` |
| Media DRAFT HTTP | PASS | **5 / 5**（创建 DRAFT、queue、409、reconcile 400、UNKNOWN_RESULT 禁 retry/cancel） | `MEDIA_DRAFT_HTTP_RESOLUTION.md` |
| HTTP 权限矩阵 | PASS | 401/401/401/401/401/401/201/200/201；审计 actor/request_id 三处一致 | `evidence/http/HTTP_PERMISSIONS_FINAL.log` |
| 浏览器 E2E | PARTIAL | final run **35 PASS / 0 FAIL**，X04 PASS、MB01–MB04 PASS；完整 20 场景未覆盖 | `GCOS_BROWSER_E2E_REPORT.md` |
| Commerce E2E | PARTIAL | 前半链 35 PASS；M_READ_ONLY_HTTP PASS；I/K/L 正向 NOT_RUN/BLOCKED_AUTH；MinIO 实际下载 BLOCKED_EXTERNAL | `GCOS_COMMERCE_END_TO_END_REPORT.md` |
| Step-up HTTP Ticket | 进行中 | 三操作 × 12 场景，交由 independent 验证 | `STEP_UP_HTTP_TICKET_REPORT.md`（生成中） |

## 失败 / 跳过 / 未运行（不计 PASS）
- 历史失败保留：`next_0066` RUN1 99/8（脚本断言缺陷）、Media DRAFT 首跑 400（脚本 ID/幂等键夹具）、Commerce 首跑 15 PASS、30 PASS/1 FATAL（manifest 路径）——均已修 Harness/夹具，原始日志不删。
- 曾有一次全量 API vitest 因并发资源争用导致 `buyer-migrations.static.test.ts` 30s 超时（1 failed / 1826 passed），单独重跑 6/6 通过；最终 HEAD 全量重跑 exit 0。
- NOT_RUN：I 权益/`fact.to`、K 退款、L 正向争议、`FULL_RECONCILIATION`、真实 MinIO 字节下载、完整 20 项浏览器场景；外部 MinIO/ClamAV/真实 Provider/生产库均 BLOCKED_EXTERNAL。
