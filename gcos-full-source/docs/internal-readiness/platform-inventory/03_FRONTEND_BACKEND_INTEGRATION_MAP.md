# 03_FRONTEND_BACKEND_INTEGRATION_MAP.md

- 任务：GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001
- 基线 HEAD：1d5b58cda493
- 依据：B_API.md（279 端点）/ C_FRONTEND.md（89 页 + API_PATHS 268）/ 生产 build 实证

---

## 1. 统一契约规则

| 项 | 规则 |
|---|---|
| API Base Path | `/api/v1`（main.ts:24 setGlobalPrefix） |
| 平台管理操作 | `/platform/*`（PlatformGuard + platform:* 权限） |
| 商户自助 | `/merchant/*`（SessionGuard + MerchantRoleGuard） |
| 买家/公开 | `/buyer/*`、`/public/*`（BuyerSessionGuard / RateLimitGuard） |
| 响应信封 | `ok()`: `{ok:true, data, request_id}`；错误 `err()`: `{error:{code,message,request_id,retryable}}` |
| 验证 | 生产 `ValidationPipe({whitelist,transform,forbidNonWhitelisted})`（main.ts:25-27） |
| 认证 | SessionGuard 服务端解析 tenantId（禁止 header/query/body 传入） |
| 时间/金额 | ISO-8601 / minor 单位整数，服务端权威计算 |

---

## 2. 契约错位清单（7 项，本轮修复）

前端 API_PATHS 写 merchant 前缀，后端实际注册在 platform，调用 404。全部为平台级管理操作：

| 前端原路径 | 后端真实路径 | 后端证据 |
|---|---|---|
| POST /merchant/account-lifecycle/:t/:u/legal-hold | /platform/account-lifecycle/... | account-lifecycle.controller.ts:166 |
| POST .../legal-hold/release | /platform/.../release | :190 |
| GET /merchant/identity/lifecycle/review-policy | /platform/identity/lifecycle/review-policy | identity-lifecycle.controller.ts:197 |
| POST /merchant/onboarding/provider-status/:t | /platform/onboarding/provider-status/:t | onboarding.controller.ts:161 |
| POST /merchant/onboarding/review/:t | /platform/onboarding/review/:t | :135 |
| GET /merchant/reports/ops/governance | /platform/ops/governance | reporting.controller.ts:51 |
| GET /merchant/reports/reports/overview | /platform/reports/overview | reporting.controller.ts:40 |

**处置**：本轮派发前端修正 API_PATHS 到正确 platform 路径（零权限面变更，不增后端别名）。`/merchant/reports/overview`（:327）是正确路径，未改。

**BE_ONLY 端点**：后端有、前端无精确对应的 18 个端点（B_API 附录 A）——能力可用但无前端入口，未虚构前端调用。

---

## 3. 真实接线质量（已核实）

| 板块 | 页面 | 数据来源 | 状态 |
|---|---|---|---|
| 商户后台 | dashboard 订单/商品/退款/结算/报告/团队/订阅/账户 | useApiDetail/useApiList/apiPost 真实端点 | ✅ 含 loading/empty/error |
| 平台后台 | 商户/争议/事故/退款/设置/功能开关/ops-tasks | 真实端点 | ✅ |
| 建站 | W1/W2 模板画廊 | templateGallery() 真实端点 | ✅ |
| 买家 | /checkout、/pay、/buyer/orders | buyer API | ✅ 部分 |
| 9 个新 fail-closed 端点 | TEN-007/ORD-007/FEE-007/NOT-003/USAGE quota | API_PATHS 已登记 | ✅ 前后端契约一致 |

---

## 4. 假数据/未接线（本轮处置）

| 页面 | 问题 | 处置 |
|---|---|---|
| `(buyer)/s/[slug]/page.tsx` | CATALOG 常量冒充商品 | 本轮改真实 `GET /public/stores/:slug/products`，失败不回落假数据 |
| `dashboard/products/[id]/edit/page.tsx` | mock-data 致真实商品 404 | 本轮改真实 API + 404 态 |
| `(buyer)/pay/[orderNo]/page.tsx` | amount="299.00" 硬编码 | **阻塞**：后端权威查询需 accessToken，页面只有 orderNo，需凭证传递设计 |
| SimpleTablePageView cfg.stats | 静态 stats | 标 UNVERIFIED，本轮未改 |
| platform/(console)/system Stat | 示例数据已标 NOOP | 保留诚实标记 |

---

## 5. DTO 元数据：生产 vs 测试（任务书 13.2）

| 环境 | 配置 | 结论 |
|---|---|---|
| 生产 | `main.ts:25-27` ValidationPipe + `tsconfig.json:6-7` emitDecoratorMetadata + `nest build`（tsc） | ✅ dist 实证 `usage.controller.js:73` `__metadata("design:paramtypes",[RecordUsageDto,Object])`，DTO 校验生效 |
| 测试 | vitest/esbuild 不发射 file-local DTO design:paramtypes | ⚠️ `security-wiring.test.ts:90-92` 手工补元数据印证；测试中 class-validator 对本地 DTO 部分失效 |

**处置**：生产无缺陷，不改动生产配置。测试态绕过已通过"业务 fail-closed 断言"（如 persisted:false）补偿，并在 HTTP 审计测试 21 项中如实记录局限。本轮记录为测试基础设施改进项，不改生产 DTO。

---

## 6. 前端状态处理标准

统一要求：Loading / Empty / Error / Forbidden / Unauthorized / Conflict / Retry / Success 八态。已接线页面基本具备；新接线页面（本轮）按此标准实现。

---

## 7. 边界声明

- 官方公共网站保持独立，UI bundle 未替换。
- 未接真实 Provider/资金，未部署生产。
- 未把静态数据冒充 API 响应；发现的问题如实列明。
