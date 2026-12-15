# EVIDENCE INDEX — 原始证据索引

工作包：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION` ｜ 证据根目录：`docs/internal-readiness/core-commerce-transaction/evidence/`
校验：`cd docs/internal-readiness/core-commerce-transaction && sha256sum -c SHA256SUMS.txt`（相对本目录；含文档与证据全部文件，`SHA256SUMS.txt` 自身除外）。
说明：日志为逐字节归档（CRLF/LF 以原始运行输出为准，不经编辑器改写）；`tools/` 内脚本为实际执行版本。

---

## 1. 浏览器端到端（真实 Edge + API :3103 + Web :3104 + 隔离 PG16 `gcos_chain_verify_003`）

| 文件 | 内容 | 对应断言 / 报告 |
|---|---|---|
| `ev_browser_e2e_round2_final.log` | 头信息（EXEC_UTC `2026-12-15T16:59:46.353Z`、END_UTC `17:00:08.471Z`、EXIT_CODE 0、SUMMARY pass=36 fail=0、浏览器 `159.0.4402.55`）+ 36 条 PASS + 2 条 `# BLOCKED_EXTERNAL MINIO_UNAVAILABLE`；订单 `GC-20261215-C22D7498` | `END_TO_END_TEST_REPORT.md §1/§3/§5` |
| `tools/tl_round2_verify.cjs` | team-lead 独立验证脚本（QA 脚本副本；完整 `final_*` 夹具；重放采样修正；MinIO 缺失下 204 拦截仅防主框架跳转） | 同上 |
| `ev_round2_xhr_log.json` | 浏览器内捕获的全部 `/api/v1/*` 请求/响应（host、Authorization、Idempotency-Key、CSRF、状态码） | `B03/B04/X01–X03` |
| `ev_round2_e2e_state.json` | 最终一次运行的 orderNo/slug/productId/productName | 追溯 |
| `ev_round2_ratelimit429_download-url.log` | `download-url` 在 10 次/5 分钟后第 11 次返回 `429 AUTH_RATE_LIMITED`（守卫 fail-closed 实况） | `API_CONTRACT §2/§3`、`SECURITY §2` |
| `ev_round2_ratelimit429_order-query.log` | `public-order-query` 高频 > 限额后 `429 AUTH_RATE_LIMITED` 实况 | 同上 |
| `screenshots/ev_buyer_store.png` `ev_buyer_pay_before.png` `ev_buyer_pay_after.png` `ev_merchant_products.png` `ev_buyer_order_after_download.png` `ev_mobile_store.png` `ev_mobile_checkout.png` `ev_mobile_pay.png` `ev_no_token_pay.png` `ev_no_token_order.png` | 最终运行的桌面/移动/无凭据页面截图（10 张） | `B01/P01/P02/P03/M06/O03d/MB01–04/F01/F02` |
| `screenshots/ev_independent_mobile_store.png` `ev_independent_mobile_checkout.png` `ev_independent_no_token_pay.png` `ev_independent_no_token_order.png` | QA 独立脚本（`tools/qa_independent_checks.cjs`）截图（4 张） | `ev_qa_independent_checks.log` |

## 2. 隔离数据库证据（`evidence/db/`）

| 文件 | 内容 | 对应 |
|---|---|---|
| `db/ev_round2_db_state_final.txt` | 最终 E2E 订单的 PG16 快照：`customer_order(paid, paid_at, is_mock_payment=t)`、`order_item`、`quote_order_binding`、`order_fulfillment_bridge(fulfilled)`、`delivery_entitlement(active)`、`provider_event_inbox(2 行 MOCK_ONLY)`、`payment_state(succeeded, 2 events)`、`payment_state_transition_audit(2)`、`payment_operation(4 行, OBS-1)`、`financial_event(PAYMENT_CAPTURED 1 行 OBSERVED)`、`journal(0)`、`refund_rows(0)/dispute_rows(0)` | `PAYMENT_FULFILLMENT §2.1`、`END_TO_END §3` |
| `db/ev_run_db_tests_gcos_test.log` | `RUN_DB_TESTS=1` 13 文件 gated 套件（`gcos_test`，真实 `gcos_app` RLS）：**108 passed / 2 skipped（110）** exit 0 | `DATABASE_AND_RLS_DESIGN §6` |
| `db/ev_unified_pg.log` | `UNIFIED_PG_RUNTIME=1` 8/8 passed（`gcos_phase8_e2e_pg16_rt_001`） | 同上 |
| `db/ev_fee_snapshot_rls_pg.log` | `FEE_SNAPSHOT_PERSISTENCE_MODE=postgres FEE_SNAPSHOT_PG_RUNTIME=1` 12/12 passed（`gcos_fee_snapshot_rls_verify_002`，双 GUC RLS） | 同上 |
| `db/ev_neg_rls_probes.log` + `db/neg_rls_probes.sh` | `gcos_app` RLS/租户隔离负向探针 NEG-01…09 原文与可复现脚本（含 NEG-07 跨租户读 `order_access` 7/1 → DB-ISO-01） | `DATABASE_AND_RLS_DESIGN §4`、`SECURITY §3`、`END_TO_END §5` |

## 3. 自动化测试与构建

| 文件 | 内容 | 对应 |
|---|---|---|
| `ev_api_default_suite_final.log` | API 默认全量：198 文件 178 passed / 20 skipped；**1286 passed / 215 skipped（1501）**；0 failed；duration 108.95s；`API_DEFAULT_EXIT=0` | §1 摘要、§2 层级 |
| `ev_web_shared_contracts_suite_final.log` | Web 16 文件 202 passed；shared 5 文件 81 passed；contracts 6 文件 76 passed | 同上 |
| `ev_buyer_runtime_gated_final.log` | `GCOS_RT_INTEGRATION=1 GCOS_BUYER_SESSION_SCHEMA=1`：2 文件 8 passed（下单运行时 + def003 诊断） | 同上 |
| `ev_web_build_round3.log` | Web `next build`（`API_UPSTREAM=http://127.0.0.1:3103`）输出，BUILD_ID `57tuAo1u3nHu8o9H4uAJr` | `PHASE_E §5`、X04 |
| `ev_qa_independent_checks.log` `ev_qa_xhr_probe.json` `tools/qa_independent_checks.cjs` | QA 独立检查（移动/无凭据/探针）原文与脚本 | 辅助证据 |

## 4. 安全、审计与 XHR（已在此前阶段归档，本轮沿用）

| 文件 | 内容 | 对应 |
|---|---|---|
| `ev_core_audit_after.json` | 修复后 `pnpm audit --json` 原始输出（317,616 B）：metadata critical 3 / high 18 / moderate 30 / low 6；advisories 56 | `DEPENDENCY_SECURITY_REVIEW.md` |
| `ev_core_filter_test.log` | `all-exceptions.filter.test.ts` 3/3 PASS 原文 | `PHASE_E §4`、`SECURITY §2` |
| `ev_core_security_implementation.txt` | 安全负责人阶段 E 实施摘要：E1 口径、E3 before/after、E4/E5、文件 SHA-256 清单 | `PHASE_E`、`DEPENDENCY` |
| `ev_core_xhr_verify.json` | `scripts/core-commerce-xhr-verify.mjs` 结果：8 PASS / 0 FAIL / exit 0；XHR-4 SKIPPED | `PHASE_E §5`、`SECURITY §7` |

## 5. 未归档 / 说明

- 被后续运行覆盖的中间日志（QA 首跑 `ORDER_FILE_UNSAFE` 证据、限流重跑等）未全部入本目录；其结论已写入 `END_TO_END_TEST_REPORT.md` 与 `FINAL_DELIVERY_REPORT.md`，本目录仅保留最终与关键失败实况（429）。
- 备份日志位于 `E:\AI智能\2026-11-27-22-41-29\GCOS_BACKUP_SYSTEM\logs\`（不在本目录，避免证据自引用）。
- 全部文件 SHA-256 见上级目录 `SHA256SUMS.txt`。
