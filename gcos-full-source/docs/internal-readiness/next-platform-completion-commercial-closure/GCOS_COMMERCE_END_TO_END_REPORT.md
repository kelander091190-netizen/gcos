# GCOS_COMMERCE_END_TO_END_REPORT — Commerce A–M 真实链验收

- 任务书：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001` §4 / §7 / §10
- 执行：qa-lead（独立），真实 Edge headless + API + Web + 隔离 PG16 `gcos_lead_0066b`
- 证据：`evidence/qa/ev_commerce_am_nodev_stdout.log`、`ev_commerce_am_http_e2e.log`、`ev_*.png`、`e2e_state.json`、`web_build.log`
- 环境关键：`NODE_ENV=development` + `MOCK_PAYMENT_ENABLED=true` + `AUTH_TOKEN_SIMULATION_DELIVERY=true` + `PLATFORM_DATABASE_URL=gcos_platform_app`；Web 3104（`API_UPSTREAM=http://127.0.0.1:3105`），API 3105。

## 1. 真实结果（30 PASS / 1 FATAL，非产品缺陷）
| 段 | 场景 | 结果 |
|---|---|---|
| E | E01 买家会话 200 + csrf（响应为裸对象，已按实际结构解析）；E02 浏览器持 `gcos_buyer_session` + `gcos_buyer_csrf` | PASS |
| M | M01 商户注册 201 + tenant/user id；M02 建店 201 + slug；M03 数字商品 USD 29900 → `$299.00`；M04 发布闸门 PATCH active 200；M05 店铺 publish → `is_public=true`；M06 商户后台可见商品 | PASS（6/6） |
| B | B01 店铺页显示真实商品名与服务端金额；B02 结算页不前端自算总额；B03 prepare 经 Web 同源 rewrite；B04 checkout 带 Bearer + Idempotency-Key + 分离 CSRF；B05 订单号 `GC-20261217-499E9FE6` 并跳 `/pay/{orderNo}` | PASS（5/5） |
| P | P01 支付页凭 token 查询服务端权威 `$299.00`；P02 明确 MOCK_ONLY；**P03 模拟支付成功回执（非真实收款）**；**P04 重复支付幂等**（`provider_inbox` 0→2→2、journal 0→0） | PASS（4/4） |
| O | O01 订单页已支付状态与权威金额；O02 下载前 token 仍在；**O03 download-url 201 + 本地 MinIO presigned URL/签名/有效期/版本/sha256 匹配**；O04 下载后 token 清除 | PASS（4/4） |
| F | F01/F02 无 token 支付页与订单页 fail-closed；F03 跨租户商户读订单被拒；F04/F05/F06 无 token/错 token/跨租户 download-url 被拒（400/403/404） | PASS（6/6） |
| X | X01 同源 XHR 上游 200 JSON；X02 不存在端点返回 404 合同信封（code/request_id）；X03 两步请求 host 均为 Web 3104 经 rewrite | PASS（3/3） |
| X04 | 构建产物 manifest 断言 | **脚本路径假设错误**：读 `apps/web/.next/routes-manifest.json`，本轮用独立 distDir `.next_commerce_e2e`，真实文件在 `apps/web/.next_commerce_e2e/routes-manifest.json` → ENOENT FATAL。非产品缺陷。 |

## 2. 硬规则核对
- Mock 支付有明确 `MOCK_ONLY` 标识；P04 证明重复事件幂等，未新增 provider event/财务入账；
- 服务端权威金额：商品 `$299.00` 来自 DB minor+币种，前端未计算；checkout/prepare 使用 Bearer + Idempotency-Key + CSRF；
- 下载授权：需订单 token + 文件版本/sha256 匹配；跨租户与无/错 token 全拒绝；
- `fact.to` 唯一履约出口：本轮**只验到 Mock 支付与下载授权**，未取得独立履约事件证据，不能据此宣称 I 段完成。

## 3. 未完成 / NOT_RUN（不计 PASS）
| 项 | 状态 | 原因 |
|---|---|---|
| I 数字权益生成 / 履约（`fact.to`） | **NOT_RUN** | 脚本未覆盖独立履约事件断言；仅凭支付成功不算履约 |
| K 退款 / L Dispute / M Ledger 与对账 | **NOT_RUN** | 本轮脚本止于 X03；未构造退款/争议夹具与账务断言 |
| X04 manifest 断言 | **FATAL（测试脚本）** | distDir 路径假设错误；可修脚本后重跑，不影响 X01–X03 实测 |
| 移动端完整浏览器验收 | NOT_RUN | 未覆盖 |

## 4. 结论
Commerce 核心前半段（商品→店铺→checkout→订单→Mock 支付→下载授权→失败闭环）已完成**真实 API + 浏览器 + DB 验证（30 PASS）**；但权益/履约、退款/争议/账务后半段与 X04 未完成，整体商业闭环判定 **PARTIAL**，商业发布 **NOT_READY**。不得把 Mock 支付写成真实收款。
