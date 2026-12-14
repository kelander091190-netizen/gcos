# GCOS 五大前端界面最终报告

代码基线：`apps/web`（Next.js App Router，77 页 → 本轮 **79** 页）
本轮前端门禁：typecheck PASS、`next build` PASS（隔离目录 `.next_verify`）、Web 单测 269 passed
**未运行浏览器**：无截图、无交互录制。下表的 `BROWSER` 列如实写 `NOT_RUN`。

---

## 一、五个界面（面）总览

| 面 | 路由根 | 页数 | 本轮变更 | 运行时证据 | BROWSER |
| --- | --- | --- | --- | --- | --- |
| 官网/公开站 | `/`、`/w/[slug]`、`/s/[slug]`、`/legal`… | 见构建清单 | 无 | 无新增 | NOT_RUN |
| 买家端 | `/cart`、`/checkout`、`/orders`、`/order/[orderNo]`、`/pay` | 见构建清单 | 无 | 无新增 | NOT_RUN |
| 商户后台 | `/dashboard/**` | 32 → **33** | **新增 `/dashboard/settings/subscription`** + 导航 | **API 真实调用已验（HTTP 200/201/404/409）** | NOT_RUN |
| 平台后台 | `/platform/**` | 约 30 → **31** | **新增 `/platform/incidents`** + 导航 | **API 真实调用已验（HTTP 200/201/409）** | NOT_RUN |
| 内部 Ops/支持 | `/support/**`、`/dashboard/tickets` | 见构建清单 | 无 | 无新增 | NOT_RUN |

> 页数差异说明：构建清单中静态/动态路由共 79 个 `page.tsx`，其中含 `[locale]` 之外的并行段；
> 计数以 `find apps/web/src/app -name page.tsx | wc -l` 为准（本轮由 77 → 79）。

---

## 二、新增商户页：`/dashboard/settings/subscription`

文件：`apps/web/src/app/dashboard/settings/subscription/page.tsx`（客户端组件）
客户端：`apps/web/src/lib/subscription-api.ts`

真实行为：

1. 加载 `GET /merchant/subscription`；若 `404 SUBSCRIPTION_NOT_FOUND` → 显示"尚未建立订阅"表单（不是报错）。
2. 已存在订阅 → 展示套餐快照（planId/version/features/entitlements/usageLimits/allowPause/allowDowngrade）、
   生效/到期时间、`chargeStatus=NOT_PRICED`、`monetaryEffect=NONE`。
3. 状态按钮严格按允许迁移表渲染（`TRIALING→ACTIVATE/CANCEL/EXPIRE` 等），终态显示"无可执行的变更"。
4. 权益探测：`GET .../entitlement?feature=…` → `ALLOWED` / `NOT_ENTITLED` 徽标。
5. 用量卡：`GET /merchant/usage/quota`（最近 30 天，limit=100）与 `GET /merchant/usage/bill`，
   显式标注 `NOT_PRICED / NONE`。
6. 审计表：`GET /merchant/subscription/events`（只追加，含 CREATE/ACTIVATE…）。
7. 写操作经 `CsrfGuard` 双提交；非 `MERCHANT_OWNER` 不显示创建/迁移按钮（服务端仍是权威边界）。

安全说明：页面**不发送 tenantId**，租户由服务端会话派生；`SubscriptionApiError` 保留服务端错误码以区分 404 状态。

---

## 三、新增平台页：`/platform/incidents`

文件：`apps/web/src/app/platform/incidents/page.tsx`
客户端：`platform-api.ts` 新增 `incidents/incident/createIncident/transitionIncident`

真实行为：

1. `GET /platform/ops/incidents?limit=50` 列表，每行展示 severity/state/SLA 状态/升级级别/响应与解决截止时间。
2. `POST /platform/ops/incidents` 登记事故（标题 ≥2 字符，等级 SEV1–SEV4）。
3. 迁移按钮按允许迁移表渲染，终态显示"终态"。
4. 权限：导航项使用真实权限 `platform:audit:read`（不是占位字符串）；写入最终由 API 的
   `PLATFORM_OWNER/PLATFORM_ADMIN` 角色门禁裁决，前端仅做提示。

---

## 四、构建产物核对

```text
$ NEXT_DIST_DIR=.next_verify npx next build
…
├ ○ /dashboard/settings/subscription   （新）
├ ○ /platform/incidents                （新）
…
ƒ Middleware 34.3 kB
```

产物文件存在性复核：

```text
apps/web/.next_verify/server/app/dashboard/settings/subscription/page.js
apps/web/.next_verify/server/app/platform/incidents/page.js
```

默认 `.next` 构建被环境 safe-delete 批量删除门禁阻断（详见 `GCOS_TEST_FAILURE_AND_SKIPPED_REGISTER.md` 的 `ENV-01`）。

---

## 五、五大前端未完成事项（如实）

1. 其余 77 页**未在本轮重跑浏览器验收**，视觉/交互结论沿用 Phase 19A/24。
2. 无响应式矩阵（3 断点）与可访问性复核。
3. 无 W3 建站 D2 浏览器矩阵（见 `GCOS_W3_D2_BROWSER_MATRIX.md`，状态 `NOT_RUN`）。
4. 无 E2E 录制/截图证据；不得引用"页面存在"作为"前端完成"。
5. 订阅/事故页未做移动端截图验证（仅通过编译与类型检查）。
