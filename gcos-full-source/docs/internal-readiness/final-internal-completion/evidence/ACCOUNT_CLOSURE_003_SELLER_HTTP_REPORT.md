# ACCOUNT_CLOSURE_003 卖家侧账户关闭前置检查 — 隔离 PG16 真实 HTTP 验证报告

- 任务：`GCOS-POST-PUSH-AUDIT-EVIDENCE-CLOSURE-003` P0 卖家侧证据
- 生成时间：2026-12-18T05:27Z；结论：**PASS=14 / FAIL=0**（8 类场景全部符合预期）
- 执行脚本：`scripts/account_closure_003_seller_http_verify.sh`（单 runner：起 API、curl、DB 断言、trap cleanup）
- 运行日志：`ACCOUNT_CLOSURE_003_HTTP_run.log`；摘要：`ACCOUNT_CLOSURE_003_HTTP_summary.txt`

## 1. 隔离环境（确认不连生产）
| 项 | 值 |
|---|---|
| 权威工作区（唯一写入点） | `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127` |
| 只读克隆 / HEAD | `C:\Users\Administrator\gcos_git_work\gcos_remediation_clone` @ `a66bd83024bcc2dec5a9e9608062dec4178f548a`（`delivery/full-source-20261214`） |
| PostgreSQL | Docker 容器 `gcos-phaseE-remediation-pg16`（image `postgres:16.6`），仅 `127.0.0.1:55435` |
| 隔离 scratch DB | `gcos_closure003_http`，从模板库 `gcos_lead_0066b` 克隆（158 张 public 表，含全部卖家侧表 + `gcos_refund_list_by_buyer/tenant` DEFINER 函数）。每次运行前 DROP+CREATE，从不接触任何生产/其他库 |
| API | `node dist/main.js`，`API_PORT=3191`，仅 `127.0.0.1`；`GCOS_DB_PROFILE=development`、`NODE_ENV=development`、`MOCK_PAYMENT_ENABLED=true`、`AUTH_TOKEN_SIMULATION_DELIVERY=true`、`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=postgres`、`APP_DB_USER=gcos_app` |
| 身份/支付 | 全部为 Mock/Simulation 身份与模拟支付；无真实 Provider / KYB；无生产 DB / 迁移；无不可逆账户删除；`permanentDeleteAllowed=false` 语义保持 |
| 构建 | `pnpm --dir apps/api build` exit 0（日志 `ACCOUNT_CLOSURE_003_HTTP_api_build.log`）；emitted dist 的 `postgres-account-lifecycle.store.js` 含全部 6 个卖家错误码 |
| 会话 | 商户经真实 `POST /api/v1/auth/register` 获得 `gcos_session`（register 直接签发可用 session，已验证 `/current`=200），避免 `auth/login` 全局 5/15min 限流；请求以 `Cookie: gcos_session=...` 显式发送 |

被验证的代码路径：`apps/api/src/identity/postgres-account-lifecycle.store.ts:298-425` 的 `assertClosurePrerequisites()`；单事务内绑定 `app.tenant_id`/`app.user_id` 双 GUC，租户 ID 作为参数 `$1/$2` 绑定，FORCE RLS 为第二层隔离；退款经 SECURITY DEFINER 函数读取；错误经 `lifecycleFail`→`AllExceptionsFilter` 保留结构化错误码。

## 2. 逐场景真实 HTTP 结果
所有请求均为 `POST http://127.0.0.1:3191/api/v1/merchant/account-lifecycle/verify`（带对应商户 session Cookie），前置在隔离库插入合法 FK 的义务 fixture（fixture SQL/输出见对应 `.fixture.sql/.fixture.out`，均 0 errors）。

| # | 场景 | fixture（卖家义务） | 期望 | 实测 HTTP | 实测错误码 | 结论 |
|---|---|---|---|---|---|---|
| 1 | 未完成卖家订单 | `customer_order` status=`pending_payment`（buyer 为外部邮箱，非本商户） | 阻止 | 403 | `ACCOUNT_CLOSURE_SELLER_OPEN_ORDERS` | PASS（正确阻止） |
| 2 | 待退款 | `refund_request` status=`REQUESTED`（经 `gcos_refund_list_by_tenant`） | 阻止 | 403 | `ACCOUNT_CLOSURE_SELLER_OPEN_REFUNDS` | PASS（正确阻止） |
| 3 | 未解决争议 | `ops_dispute` status=`OPEN` | 阻止 | 403 | `ACCOUNT_CLOSURE_SELLER_OPEN_DISPUTES` | PASS（正确阻止） |
| 4 | 未完成履约 | `service_order` state=`IN_PROGRESS` | 阻止 | 403 | `ACCOUNT_CLOSURE_SELLER_OPEN_FULFILLMENT` | PASS（正确阻止） |
| 5 | 未完成结算 | `settlement_application` status=`REQUESTED` | 阻止 | 403 | `ACCOUNT_CLOSURE_SELLER_OPEN_SETTLEMENTS` | PASS（正确阻止） |
| 6 | 法律保留 | `account_lifecycle` legal_hold=true + retention_basis | 阻止 | 403 | `ACCOUNT_CLOSURE_LEGAL_HOLD` | PASS（正确阻止） |
| 7 | 无关联义务卖家账户 | 无订单/退款/争议/履约/结算/法律保留（anchor 订单为终态 `cancelled`） | 通过前置检查 | 201 | `NO_CODE`（无 error） | PASS：body `state=VERIFIED`、`legalHold=false`、`permanentDeleteAllowed=false`、`deletionEligible=false`；未做任何删除 |
| 8a | 跨租户负向（B 有义务） | 租户 B 插入 open 卖家订单 | B 自身被阻止 | 403 | `ACCOUNT_CLOSURE_SELLER_OPEN_ORDERS` | PASS（B 的义务真实有效） |
| 8b | 跨租户隔离（A 调用） | 租户 A 无任何义务，`CLOSURE_REQUESTED` | A 不应读到 B 的数据 | 201 | `NO_CODE` | PASS：A 的 verify 成功，未因 B 的 open order 被误拒 |

原始错误响应样例（`ACCOUNT_CLOSURE_003_HTTP_sord_verify.body`）：
```json
{"error":{"code":"ACCOUNT_CLOSURE_SELLER_OPEN_ORDERS","message":"Closure verification rejected: open orders exist for this merchant as seller","request_id":"e4beb99e-484d-46d9-b21e-db93667e700c","retryable":false}}
```

## 3. 跨租户隔离证据
`ACCOUNT_CLOSURE_003_HTTP_cross_tenant_after.txt`：A verify（HTTP 201）之后，
- `B_open_orders_after|1`：租户 B 的 open 订单仍然存在且计数不变 → A 的调用未跨租户读取/修改 B 数据。
- `A_lifecycle|...|VERIFIED|false`：仅租户 A 自身从 `CLOSURE_REQUESTED` 转为 `VERIFIED`。
- 机制：所有卖家查询 `tenant_id=$1`（=服务器会话解析的调用方租户），双 GUC + FORCE RLS 双重约束；参数化绑定（`$1/$2`），SQL 文本不含租户/用户字面量。

## 4. 原始证据文件清单（均位于 evidence/ 下）
前缀统一 `ACCOUNT_CLOSURE_003_HTTP_`（共 192 个文件）。每类场景按 `<name>` 分文件保存：
- `<name>.request.txt`（真实请求行）、`<name>.headers`（原始响应头）、`<name>.body`（原始响应体）、`<name>.status`（HTTP 状态码）、`<name>.curlerr`
- `<name>.fixture.sql` / `<name>.fixture.out`（隔离库夹具 SQL 与实际执行输出）
- 商户身份：`<name>.register.body`、`<name>.uid`、`<name>.tid`
- 场景 name 对应：`sord/sref/sdis/sful/sset/sleg/spos/sx_a/sx_b` + `_verify` / `_register` / `_current` / `_verify_cross`
- 汇总：`ACCOUNT_CLOSURE_003_HTTP_run.log`、`summary.txt`、`env.txt`、`api_build.log`、`api_server.log`、`cross_tenant_before.txt`、`cross_tenant_after.txt`
- 本报告：`ACCOUNT_CLOSURE_003_SELLER_HTTP_REPORT.md`

## 5. 测试命令与真实结果
```bash
# 前置：PG16 容器在线；从模板克隆隔离库（每次运行前）
docker exec gcos-phaseE-remediation-pg16 psql -U migadmin -d postgres \
  -c "DROP DATABASE IF EXISTS gcos_closure003_http;"
docker exec gcos-phaseE-remediation-pg16 psql -U migadmin -d postgres \
  -c "CREATE DATABASE gcos_closure003_http TEMPLATE gcos_lead_0066b OWNER migadmin;"
# 执行
bash scripts/account_closure_003_seller_http_verify.sh
# 最终结果：END ... PASS=14 FAIL=0
```
未改动任何业务源码；未运行备份同步、未碰 Git 推送、未连生产、未做不可逆账户删除。

## 6. 仍 OPEN / 说明项
- 无验证失败项：8 类场景（含跨租户双向）全部真实 HTTP 通过。
- 说明：verify 端点为 `@Post`，NestJS 成功返回 **201**（非 200）；正向断言按无 error code + body 状态不变量判定，语义为通过。
- 说明：本轮只验证"关闭前置检查"（`assertClosurePrerequisites` / verify HTTP），未调用 `close`/`grace`/删除端点，符合"不做不可逆删除"的安全边界。
- 交付克隆 HEAD 与本地 delivery 基线一致（`a66bd830`）；main=`aeeb3afd` 冻结未触碰。
