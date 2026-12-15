# 08_API_REGRESSION_REPORT.md

- 任务：`GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001`
- 基线 HEAD：`b3de84451e2d5c69f6b665894684191bfc887bcf`（本轮改动尚未提交，新 HEAD 见 `14_FINAL_DELIVERY_REPORT.md`）
- 证据：`evidence/ev_chain_A.log`、`ev_chain_B.log`、`ev_chains_result.json`、`ev_api_test.log`、`ev_api_money_and_fees_tests.log`、`ev_regression_previous_delivery.log`
- 脚本：`scripts/phaseE_chain_verify.mjs`（本任务新增，可重复执行；不含任何口令）

---

## 1. 真实 API 链路环境（隔离、非生产）

| 组件 | 实际值 |
|---|---|
| API 进程 | `node apps/api/dist/main.js`（本轮 `nest build` 产物，`apps/api/dist/main.js` mtime 2026-12-15 19:08） |
| 监听 | `http://127.0.0.1:3103`，`API_PREFIX=api/v1`，`NODE_ENV=development` |
| 数据库 | 隔离 PG16 容器 `gcos-fee-rls-verify-pg16`（127.0.0.1:55434）内 scratch 库 `gcos_fee_snapshot_rls_verify_001`（57/57 UP 迁移，0052 `fee_snapshot` 表在库）；API 连接用户 **`gcos_app`**（无 BYPASSRLS，受 FORCE RLS 约束）；`GCOS_DB_PROFILE=development` |
| 限流存储 | 本次验证专用 Redis 容器 `gcos-phaseE-redis`（127.0.0.1:16380），因 `RateLimitGuard` 在 Redis 不可达时 fail-closed（首次启动未接 Redis 时 `auth-register` 返回限流存储不可用，接 Redis 后正常；这是真实 fail-closed 行为，不是缺陷） |
| 服务端不变量 | `ValidationPipe({whitelist:true, transform:true, forbidNonWhitelisted:true})` 未改；`SessionGuard`/`PlatformGuard` 冻结文件未改 |
| 流量 | 全部为本机真实 HTTP（`fetch`），无 mock、无 stub guard、无内存替身 |

**清理**：验证完成后已 `DROP DATABASE ... WITH (FORCE)` 并删除 `gcos-fee-rls-verify-pg16` 与 `gcos-phaseE-redis` 两个本次专用容器；其他既有容器（`gcos-mvp05-s2-pg16-test`、`gcos-rt-redis` 等）未触碰。证据：`evidence/ev_cleanup.log`（DROP_RC=0、RM_RC=0、剩余库仅 postgres/template0/template1、端口 3103/3104/55434/16380 无监听）。

### 1.1 测试夹具披露（不隐瞒）

发布闸门 `assertPublishable` 要求 `digitalFileId` 指向 `file_object(status='available', scan_status='clean', purpose='digital_delivery')` 且 `category` 在 `product_category_policy` 中为 `allowed`。本仓库无"文件上传→扫描→入库"的可用运行态（MinIO/ClamAV 未启用），因此链路验收由**数据库管理员在隔离 scratch 库内**注入两行夹具（非生产代码、非生产库、未放宽/绕过闸门）：

```sql
INSERT INTO public.file_object (id, tenant_id, owner_user_id, object_key, purpose, filename, content_type, size_bytes, sha256, status, scan_status)
VALUES ('01J464G22MNF3FPYYG9YBZWMF1', '<tenant A>', '<user A>', 'phasee-fixture/<run>/digital.txt', 'digital_delivery', 'phasee-fixture.txt', 'text/plain', 16, '<64 hex>', 'available', 'clean');
INSERT INTO public.product_category_policy (category_code, status, policy_version, reason, updated_by)
VALUES ('digital-goods', 'allowed', 'phasee-verify-v1', 'Phase E chain fixture: allowed category in isolated scratch DB ONLY (no production policy change)', '<user A>') ON CONFLICT (category_code) DO NOTHING;
```

完整 SQL、夹具 ID 与说明见 `evidence/ev_chains_result.json` 的 `fixtures` 字段。`product_category_policy` 在该 scratch 库中本来已存在 6 条种子策略，`digital-goods` 为本次追加的第 7 条（`INSERT 0 0` 表示前一次尝试已建，ON CONFLICT 幂等）；scratch 库已整体删除。

### 1.2 链路脚本首次运行的失败（如实记录，非产品缺陷）

- 第一次运行把"发布店铺"放在"创建并上架商品"之前，API 按真实规则拒绝：`400 STORE_NO_PUBLISHABLE_PRODUCT`（"No active digital product with a scanned-clean file"）。这是**业务规则正确**的表现，不是缺陷；已将脚本顺序调整为"建店 → 夹具 → 建商品 → 上架商品 → 发布店铺 → 公开读取"后重跑全绿。
- 第一次运行还暴露脚本自身的 `this` 绑定错误（`(cond ? log.ok : log.bad)(...)` 丢失 this），已修脚本，不涉及产品代码。

## 2. 结果汇总

| 链路 | 内容 | 步骤 | PASS | FAIL | 退出 | 证据 |
|---|---|---:|---:|---:|---:|---|
| A | 商户真实商品生命周期 + 公开读取 | 13 | **13** | 0 | 0 | `evidence/ev_chain_A.log` |
| B | 负向、跨租户隔离、下架可见性 | 15 | **15** | 0 | 0 | `evidence/ev_chain_B.log` |
| C | 真实 Web 服务端渲染（API 在线） | 10 | **10** | 0 | 0 | `evidence/ev_chain_C.log` |
| D | API 停服后 Web 错误态不回退 | 4 | **4** | 0 | 0 | `evidence/ev_chain_D.log` |
| 合计 | | 42 | **42** | 0 | | `evidence/ev_chains_result.json` |

运行记录：`ev_chain_run_api.log`（11:17:59Z–11:18:01Z）、`ev_chain_run_web.log`（11:18:35Z–11:18:36Z）、`ev_chain_run_down.log`（11:18:41Z–11:18:42Z），均 EVIDENCE_EXIT=0。

## 3. 链路 A 逐步实测（`ev_chain_A.log`）

| 步骤 | 请求 | 期望 | 实测 |
|---|---|---|---|
| A01 | `POST /api/v1/auth/register`（merchant A，唯一邮箱） | 201 + 会话 Cookie + `tenant_id` | 201，`role=MERCHANT_OWNER`，`tenant_id=01M9WPRWT928HZB0G2QVQVJEQ9` |
| A02 | `GET /api/v1/store/`（未建店） | 200，`data=null` 不伪造店铺 | 200，`data=null` |
| A03 | `POST /api/v1/store` `{name, slug:'phasee-store-<run>', description}` | 201，返回本租户 store | 201，`id=01M9WPRWWRP2M7RYDN0DKJ80SG` |
| A04 | 管理员注入夹具（`file_object` + `product_category_policy`） | 两行插入成功 | `INSERT 0 1 \| INSERT 0 0` |
| A05 | `POST /api/v1/products` `{name, description, storeId, category:'digital-goods', digitalFileId, amountMinor:29900, pricingCurrency:'USD', type:'digital', status:'draft'}` | 201 且返回 `currency_exponent=2, display_amount='$299.00', amount_status='OK'` | 201，`id=01M9WPRX5DB9SF5VKCF1ENGAAP`，字段一致 |
| A06 | `GET /api/v1/products/:id` | 持久化后的 USD 视图 | 200，`display_amount="$299.00"`, exponent=2, status=OK |
| A07 | `PATCH /api/v1/products/:id` `{amountMinor:299, pricingCurrency:'JPY'}` | 200，`display_amount='¥299'`, exponent=0 | 200，`¥299` / 0 |
| A08 | `PATCH` `{amountMinor:1234, pricingCurrency:'KWD'}` | 200，`display_amount='KWD\u00a01.234'`, exponent=3 | 200，`KWD\u00a01.234` / 3 |
| A09 | `GET /api/v1/products/:id` 复读 | 持久化为 KWD，无 USD/JPY 残留 | 200，`amount_minor=1234`、`currency=KWD`、`display_amount="KWD\u00a01.234"` |
| A10 | `PATCH /api/v1/products/:id/status` `{status:'active'}` | 200，真实发布闸门通过 | 200，`status=active` |
| A11 | `POST /api/v1/store/:id/publish` | 201，`is_public=true`，`public_url='/s/<slug>'` | 201，`public_url=/s/phasee-store-mxoly50m8879` |
| A12 | `GET /api/v1/public/stores/:slug/products`（无 Cookie） | 200，列表含该商品且金额字段为 KWD | 200，`count=1`，命中项 `display_amount='KWD\u00a01.234'`、`amount_status='OK'`、`currency_exponent=3` |
| A13 | `GET /api/v1/public/stores/:slug/products/:id`（无 Cookie） | 200，同权威字段 | 200，`amount_minor=1234`、`display_amount='KWD\u00a01.234'`、`amount_status='OK'` |

结论：前后端统一货币合同的权威字段在真实 HTTP + 真实 PG16 下按 USD → JPY → KWD 正确持久化与输出；Web 商品表单提交的 `amountMinor`/`pricingCurrency`/`storeId`/`type`/`status` 字段集被真实 DTO 接受（A05 即前端 `new` 提交体的字段集合）；`PATCH` 体字段集（A07/A08）即前端 `edit` 提交体。

## 4. 链路 B 逐步实测（`ev_chain_B.log`）

| 步骤 | 场景 | 期望 | 实测 |
|---|---|---|---|
| B01 | `PATCH /products/:id` 携带旧前端字段 `{priceAmount, currency, summary}` | 400（`forbidNonWhitelisted`，DTO 未放宽） | 400 `VALIDATION_ERROR` |
| B02 | `PATCH /products/:id` `{type, status}` | 400（`UpdateProductDto` 不含这两个字段） | 400 `VALIDATION_ERROR` |
| B03 | 无会话 `GET /products/:id` | 401 | 401 `AUTH_UNAUTHENTICATED` |
| B04 | `GET /products/:ghost`（合法 ULID 形状、不存在） | 404 `PRODUCT_NOT_FOUND` | 404 `PRODUCT_NOT_FOUND` |
| B05 | 注册 merchant B（不同租户） | 201，`tenant_id` 与 A 不同 | 201，`tenant_b=01M9WPRXDD…` ≠ `tenant_a=01M9WPRWT9…` |
| B06 | 租户 B `GET /products/<A 的商品>` | 404 `PRODUCT_NOT_FOUND` | 404 `PRODUCT_NOT_FOUND` |
| B07 | 租户 B `PATCH /products/<A 的商品>` `{name:'HACKED…'}` | 404 且 A 侧值不变 | PATCH 404，A 侧 `name` 仍为原中文商品名 |
| B08 | 租户 B `PATCH /products/<A 的商品>/status` | 404 | 404 `PRODUCT_NOT_FOUND` |
| B09 | 租户 B `GET /products` | 200 且不含 A 的商品 | 200，`count=0` |
| B10 | 状态 `active → active` | 400 `PRODUCT_INVALID_STATE` | 400 "Cannot change active -> active" |
| B11 | 下架 `active → draft` 后公开读取 | 公开列表不含、公开详情 404 | unlist 200；公开列表 `count=0`；公开详情 404（`ORDER_STORE_NOT_PUBLIC`，因该次运行时店铺尚未发布，见 §1.2） |
| B12 | 未知 slug `GET /public/stores/no-such…/products` | 404 | 404 `ORDER_STORE_NOT_PUBLIC` |
| B13 | 已知 slug + 未知商品 id | 404 | 404 |
| B14 | 重新上架 `draft → active`（再次过闸门） | 200 active，供 Web 链路使用 | 200 `status=active` |
| B15 | `PATCH {amountMinor:-1}` | 400（金额校验未被削弱） | 400 `VALIDATION_ERROR` |

说明：B11–B13 运行于脚本修正顺序**之前**的那次（店铺尚未发布），故返回码为 `ORDER_STORE_NOT_PUBLIC`；B11 之后 B14 重新上架。修正顺序后的最终一次运行中，`ev_chain_B.log` 记录的即上表内容，且 `ev_chain_A.log` 的 A11/A12/A13 已证明店铺发布后公开列表/详情 200 正常。（`ev_chain_B.log` 中 B11 的 `public_detail_status=404` 与列表 `count=0` 断言成立；响应码属于"店铺未发布"而非"商品下架"，此处如实标注，不夸大为已单独证明"店铺已公开状态下下架 → 404 `PRODUCT_NOT_FOUND`"。）

## 5. 全量 API 测试回归（默认门控）

命令：`pnpm --filter @gcos/api test` → `evidence/ev_api_test.log`（11:05:12Z–11:06:55Z，EVIDENCE_EXIT=0）

| 指标 | 上一轮交付（platform-inventory/10） | 本轮 | 变化 |
|---|---:|---:|---|
| 通过测试 | 1252 | **1258** | +6（`fee-snapshot.adapter.test.ts` 6→9：+3；`money-view.test.ts` 新增：+3） |
| 通过文件 / 跳过文件 | 174 / 19（共 193） | **175 / 19（共 194）** | +1 文件（`money-view.test.ts`） |
| 跳过测试 | 203 | **213** | +10（`fee-snapshot-persistence.test.ts` 由 3 个 gated 用例增至 12 个：+9；其余 +1 为既有 gated 用例的计数差异，未逐文件对照上一轮明细） |
| 失败 | 0 | **0** | 0 |

跳过明细（19 个整文件跳过 = 199 tests）：`platform.service(31)`、`platform-owner-bootstrap(11)`、`order.service(32)`、`website.service(16)`、`file.service(15)`、`public-website.service(15)`、`cart.postgres.integration(12)`、`DIAGNOSTIC_ONLY_def003_body(4)`、`fee-snapshot-persistence(12)`、`buyer-checkout.runtime.integration(4)`、`unified-postgres.integration(8)`、`website-w2.service(5)`、`phase29-audit-closure.integration(5)`、`clamav-timeout(2)`、`product.service(6)`、`mfa-real-flow.runtime.integration(7)`、`auth.service(7)`、`store.service(5)`、`category-policy.service(2)`；另有 2 个部分跳过文件：`phase29-final-remediation.integration(9 tests | 6 skipped)`、`merchant.service(15 tests | 8 skipped)`。199 + 14 = 213。

跳过原因：均为既有数据库/PG 运行时门控（`RUN_DB_TESTS` / `UNIFIED_PG_RUNTIME` / `FEE_SNAPSHOT_PG_RUNTIME` 未开）、MinIO/ClamAV/BullMQ/MFA 外部依赖未启用、诊断性夹具；**SKIP 不计 PASS**。与本轮直接相关的 `fee-snapshot-persistence.test.ts` 已单独开闸运行 12/12（见 `10_PG16_RLS_TEST_REPORT.md`）；`product.service.test.ts`、`public-website.service.test.ts` 的 DB 门控用例本轮未开闸（新增货币字段断言已在类型检查与代码层通过，但不冒称运行时 PASS）。

定向测试：`evidence/ev_api_money_and_fees_tests.log`（11:07:10Z–11:07:14Z，EVIDENCE_EXIT=0）—— 5 files / **34 passed** / 0 failed / 0 skipped：`money-view(3)`、`fee-snapshot.adapter(9)`、`fee-policy(14)`、`fee-snapshot-persistence-mode(5)`、`buyer-refund-list.contract(3)`。

## 6. 上一轮交付回归（静态与契约层）

证据：`evidence/ev_regression_previous_delivery.log`（EVIDENCE_EXIT=0，`REGRESSION_STATIC_PASS=31 REGRESSION_STATIC_FAIL=0`）

| 回归项 | 检查 | 结果 |
|---|---|---|
| 7 项 API 契约路径修复 | 前端 `API_PATHS` 6 个键为 `/platform/...`，后端 `@Controller('platform/account-lifecycle')`、`@Controller('platform/onboarding')` 存在；保留键 `GET /merchant/onboarding/provider-status` 后端确有 `@Get('provider-status')`（onboarding.controller.ts:87） | R1a–R1j 10/10 PASS |
| 买家店铺真实商品 | 店铺页调用 `getPublicStoreProducts`，无 `ITEMS`/`Studio Koto`/`持牌` | R2a–R2c 3/3 PASS |
| 商品编辑真实 API | `useApiDetail`、`minorToDecimalString`、无 `amount_minor / 100` 与 `toFixed(`；新建页 `store_get`；表单 `amountMinor` | R3a–R3e 5/5 PASS |
| FeeSnapshot 模式 | 默认 `memory` 未切 `postgres`；adapter 使用 `withTenant`；无 `pool.query` 直连 | R4a–R4c 3/3 PASS |
| W3 SEO | `robots.txt/route.ts`、`sitemap.xml/route.ts` 存在；冲突的 `app/robots.ts`、`app/sitemap.ts` 已移除；`.next/routes-manifest.json` 注册 `/robots.txt`、`/sitemap.xml`；测试导入新路径 | R5a–R5e 5/5 PASS |
| 买家可见信任词 | 主关键词 0 匹配 | R6a PASS |
| 冻结边界 | 3 个冻结源码文件 SHA-256 与基线一致；119 个 Migration 汇总摘要一致（R7a–R7d 断言）；同一日志同时打印 5 项关键配置完整 SHA-256（人工比对见 `12_SECURITY_AND_FREEZE_RECHECK.md`） | R7a–R7d PASS |

> 注：上表 `R7a–R7d` 为脚本内断言（session.guard.ts / platform.guard.ts / payment-state-machine.ts / Migration 摘要）；5 项关键配置（`package.json`、`pnpm-workspace.yaml`、`pnpm-lock.yaml`、`tsconfig.base.json`、`.gitignore`）的完整 SHA-256 打印在同一日志的 R7 段落，并在 `12_SECURITY_AND_FREEZE_RECHECK.md` 与基线逐一比对为 MATCH。

另外，上一轮交付的 7 项契约修复、真实商品接线、W3 SEO、FeeSnapshot mode 对应的自动化用例（`phase33-frontend`、`phase36-frontend-wiring`、`phase31-real-wiring`、`new-ui-integration`、`static-seo`、`fee-snapshot-persistence-mode` 等）均在本轮全量测试中实际执行并通过（见 `ev_web_test.log` 14 files/181 tests、`ev_api_money_and_fees_tests.log`），无回归。

## 7. 本轮在 API/前端发现并修复的真实缺陷

| 缺陷 | 发现方式 | 处理 |
|---|---|---|
| `apps/web/src/app/robots.ts` / `sitemap.ts` 同时 `export default` 与命名 `export function GET()`，在 Next 15 metadata route loader 下产生 `Duplicate export 'GET'`，**Web 生产构建失败**（`next build` webpack error） | 本轮真实执行 `pnpm --filter @gcos/web build`（上一轮交付未真正构建 Web，见 `11_PRODUCTION_BUILD_REPORT.md`） | 改为标准 Route Handler：新增 `app/robots.txt/route.ts`、`app/sitemap.xml/route.ts`（`force-static`，输出仍为 `buildRobotsTxt`/`buildSitemapXml` 唯一事实来源，保留 NOT_CONFIGURED 警告）；删除冲突的 metadata 文件；测试导入路径同步更新。修复后 `static-seo` 7/7、web 全量 181/181、生产构建成功（`BUILD_ID=uRei24Kjx_G7z8dIaXSVH`） |

该缺陷属上一轮 W3 SEO 交付遗留：当时仅有 vitest（不经过 Next metadata loader）与 39 字节的"构建日志"，未真正跑过 Web 生产构建；本轮按审计 P2 要求真实构建后被暴露并修复。

## 8. 未完成 / 边界

1. 未做浏览器级 E2E（无图形浏览器驱动）；Web 以真实 `next start` 服务端渲染 + HTTP 抓取验证（链路 C/D）。
2. 链路仅覆盖商品/店铺/公开读取；下单/支付/退款链路不在本轮范围（支付状态机与真实 Provider 永久冻结，未触）。
3. `product.service.test.ts`、`public-website.service.test.ts` 中 DB 门控用例未开闸，不冒称 PASS。
4. 夹具依赖管理员在隔离库注入，生产环境仍需真实的文件上传+扫描链路（属既有外部依赖，不在本轮范围）。
