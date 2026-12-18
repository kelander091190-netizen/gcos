> **版本口径（GCOS-PHASE-EVIDENCE-CLOSURE-AND-FINAL-VERIFICATION-001）**：本阶段起始 HEAD = `86b9750189a289ece6a569eb26e77f22946ae837`；本阶段测试 HEAD 与最终 HEAD 见 `FINAL_IMPLEMENTATION_REPORT.md` / `VERSION_CORRESPONDENCE_REPORT.md` 的终态栏。下文出现的 `cc74e17b`/`b162f789`/`98a4e708`/`cb31952` 均为**历史基线或历史证据**，不代表本阶段最终 HEAD；历史记录保留不删。

# GCOS_COMMERCE_END_TO_END_REPORT — 商业流程端到端（独立）

- 本文件只记录**商业流程**；浏览器场景见 `GCOS_BROWSER_E2E_REPORT.md`，测试汇总见 `TEST_EXECUTION_SUMMARY.md`。
- 证据：`evidence/qa/ev_commerce_am_final_runner.log`、`ev_commerce_am_http_e2e.log`、`runner_stdout.log`、`LM_HTTP_DIRECT_20261217.log`、`LM_HTTP_DIRECT_REPORT.md`
- 环境：隔离 PG16 `gcos_lead_0066b`（0001..0066），API 3105（`NODE_ENV=development`、`MOCK_PAYMENT_ENABLED=true`、`PLATFORM_DATABASE_URL=gcos_platform_app`），Web 3104；单 runner trap 启停保证服务存活。

## 1. 已真实执行（35 PASS / 0 FAIL，EXIT=0）
| 环节 | 断言 | 结果 |
|---|---|---|
| E 买家 | E01 买家会话 200 + csrf；E02 双 cookie | PASS |
| M 商户 | M01 注册 201 + tenant/user；M02 建店 201 + slug；M03 数字商品 USD 29900→`$299.00`；M04 发布闸门 active 200；M05 店铺 publish `is_public=true`；M06 后台可见商品 | PASS（6/6） |
| B 下单 | B01 店铺页服务端金额；B02 结算页不前端自算；B03 prepare 经同源 rewrite；B04 checkout 带 Bearer/Idempotency/CSRF；B05 订单号 `GC-20261217-5645B410` 并跳 `/pay/{orderNo}` | PASS（5/5） |
| P 支付 | P01 支付页服务端权威金额；P02 明确 MOCK_ONLY；**P03 模拟支付成功回执**；**P04 重复支付幂等**（provider_inbox 0→2→2、2→4→4，journal 0→0） | PASS（4/4） |
| O 权益/下载 | O01 已支付订单状态；O02 token 保留；**O03 download-url 201 + 本地 MinIO presigned URL/签名/有效期/版本/sha256 字段**；O04 下载后 token 清除 | PASS（4/4） |
| F 失败闭合 | F01/F02 无 token 支付页/订单页；F03 跨租户订单拒绝；F04/F05/F06 无 token/错 token/跨租户 download-url 拒绝 | PASS（6/6） |
| M 账务只读 | **M_READ_ONLY_HTTP: PASS** — 平台 owner 会话 `GET /platform/reconciliation` 200 `{"factMode":"UNVERIFIED","cases":[]}`，`GET /platform/reconciliation/differences` 200 `{"mode":"RECONCILIATION_DIFFERENCES","factMode":"OBSERVATION_ONLY","differences":[]}`；空结果与 DB 无夹具一致 | PASS |
| L 争议负向 | 重建买家会话创建争议 → 400 `OPS_INVALID_INPUT`“订单未绑定当前买家”，DB `ops_dispute`=0；列表 200 `[]` | PASS（负向） |

## 2. 未完成（不计 PASS）
| 项 | 状态 | 依据 |
|---|---|---|
| I Entitlement 生成 + `fact.to` 唯一履约出口 | **NOT_RUN / BLOCKED_AUTH** | 无原订单 access token；支付成功不等于履约成功 |
| K 退款链路 | **NOT_RUN** | 未构造退款审核夹具与账本断言 |
| L 正向争议 | **BLOCKED_AUTH** | 原 guest buyer session 已随 runner 清理 |
| `FULL_RECONCILIATION` | **NOT_RUN** | 仅有 M_READ_ONLY_HTTP 证据；完整对账夹具/差异处理未验证 |
| MinIO 实际文件下载 | **BLOCKED_EXTERNAL** | 仅验证 presigned URL 生成与字段匹配，未验证真实对象字节下载 |
| 历史失败 | 保留 | `ev_commerce_am_nodev_stdout.log`（30 PASS/1 FATAL）、`ev_commerce_am_stdout.log`（15 PASS）均未删除；X04 harness 路径已修并留档 |

## 3. 结论
商业前半段（商品→checkout→订单→MOCK_ONLY 支付→下载授权→失败闭合）有真实端到端证据；账务为只读通过；权益/履约、退款、争议正向与真实 MinIO 下载仍缺证。商业闭环 **PARTIAL**，商业发布 **NOT_READY**。
