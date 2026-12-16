# D 组前端：平台 Outbox/SLA、Media 监控与匿名公开追踪页

任务：GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001（阶段 4）
执行人：frontend-lead（D 组 Frontend Product Architect）

## 1. 先读后端再接线（已核对源码）

| 事实 | 证据 |
| --- | --- |
| Outbox/SLA 路由与权限位 | `apps/api/src/ops/platform-automation.controller.ts` |
| 权限位常量（**当前仍是 0026 旧位**） | `apps/api/src/ops/ops.constants.ts:13-29`（`OUTBOX_READ='platform:dashboard:read'`、`OUTBOX_MUTATE='platform:refund:decide'`） |
| Outbox 列表状态白名单 | `apps/api/src/ops/dto/ops.dto.ts:140`（`@IsIn(OUTBOX_STATUSES)`） |
| reason DTO | `apps/api/src/ops/dto/ops.dto.ts:46`（`OpsReasonDto`，3–500 字符） |
| replay 现状 | `platform-automation.controller.ts:72-89`（**无 `@Body`，reason 尚未落地**） |
| 平台身份与权限来源 | `apps/api/src/platform/platform-auth.controller.ts:84`（`permissions` 来自 `gcos_platform_resolve_session`） |
| 平台 Media 路由 | `apps/api/src/media/media.controller.ts`（`@Controller('media')` 全商户作用域，**无平台监控路由**） |
| 公开追踪路由 | `apps/api/src/media/media-campaigns.service.ts:30-31`（明确写「there is NO public redirect controller in this phase」） |

全仓检索 `platform:ops:outbox` / `platform:ops:sla` / `platform:ops:media`：**0 命中**（含 `.sql`）。

## 2. 已实施（不依赖未落地字段的部分）

1. **权限位与拒绝态**（`src/lib/platform-permissions.ts`，新增）
   - 5 个新权限位常量；`GET /platform/auth/me` 读取身份；`permissions` 缺失/类型不符一律 fail-closed。
   - `isPermissionDenied` 把 401/403 与 `PLATFORM_FORBIDDEN`/`PLATFORM_UNAUTHENTICATED` 统一为拒绝态，绝不降级为空数据。
   - 写操作入口按 `manage` 位禁用并说明缺失位；服务端仍是最终裁决方。
2. **Outbox 页重写**（`app/platform/(console)/outbox/page.tsx`）
   - 状态筛选改为服务端白名单 `PENDING/SENT/DEAD_LETTER`（原 `PROCESSING/FAILED` 会触发 400）。
   - 重放必须填写 reason（3–500），空 reason 不得提交；提交体 `{ reason }`，结果与 `request_id` 如实展示。
   - 详情区展示投递尝试（`delivery_attempts[]`），服务端未返回时显示「服务端未返回」而非空表。
   - health 指标（过期租约 / 死信 / Fenced 拒绝数 / 审计失败）逐项读取，缺失标「服务端未返回」，不补 0。
3. **SLA 自动化**（`components/platform/SlaAutomation.tsx`）
   - 接入 `platform:ops:sla:read|manage`，`send()` 统一拦截无权限写操作；非平台身份渲染拒绝态。
4. **平台 Media 只读监控**（`app/platform/(console)/media/page.tsx` + `src/lib/platform-media.ts`）
   - **已按落盘后端接线**：`apps/api/src/media/platform-media.controller.ts`（`@Controller('platform/media')`，`@RequirePlatform('platform:ops:media:read')`，仅 GET）。
   - 8 条只读 GET：`/platform/media/overview | channels | assets | distributions | analytics | growth | leads | attribution`；信封 `{ subdomain, read_only, cross_tenant, tenant_scoped, items[], not_implemented }`。列定义与 controller 的 SELECT 列逐列对应（snake_case）。
   - 401/403 → 统一拒绝态（商户/匿名身份不降级为空列表）；`items` 缺失/非数组 → 契约不符错误（fail-closed）；`items` 为空 + `not_implemented` → 「该子域暂无数据（not_implemented）」，不当错误；字段缺失 → 「服务端未返回」，null 原样显示；金额只用 `presentMoney`（按显式币种小数位，bigint 字符串安全转换），不补 0、不除 100。
   - 只读：页面无任何写请求；导航 `/platform/media` 已去掉旧「待后端」徽标，旧占位文案（BLOCKED_BACKEND_ROUTES 等）已全部移除。
5. **匿名公开追踪页**（`app/t/[slug]/page.tsx`，新增；纯服务端组件）
   - 不读 Cookie、不附带凭据；只输出「跳转目标 + 继续前往按钮」。
   - 目标**仅接受站点相对路径**，与后端 `apps/api/src/media/media.dto.ts` 的 `DESTINATION_PATH_RE = /^\/(?!\/)(?!.*\.\.)[A-Za-z0-9\-._~/%]*$/` 逐字符一致；拒绝任何 scheme（含 http/https）、`//` 开头、`..` 穿越、控制字符与空白；不匹配一律 fail-closed（不渲染按钮），杜绝开放重定向。
   - slug 校验与后端 `TRACKING_SLUG_RE = /^[0-9a-z]{10}$/` 一致；不合法 slug 不触发后端请求。
   - 404/410/其他 4xx 统一为同一文案（不区分不存在/停用/过期）；429 限流与 5xx/网络失败为「暂时无法解析」。
   - 后端已有 `MediaPublicController`（`@Controller('t')`，匿名 `GET /api/v1/t/:slug`，200 返回 `{slug, destination_path, deduplicated}`；404/410/429），与本页契约一致。
   - 200 但目标缺失或不安全 → fail-closed，不渲染按钮。
   - 不引入任何后台 UI 组件（无 PageHeader / MediaKit / dashboard 布局）；`robots: noindex`。
   - 未改动 `apps/web/public/official/**`；middleware matcher 不含 `/t`，匿名访问不被拦截。

## 3. 验证（原始计数）

| 命令 | 结果 |
| --- | --- |
| `./node_modules/.bin/tsc --noEmit -p tsconfig.json` | **exit 0**，0 error（/platform/media 真实接线后最终复跑；此前 2 个 TS2552 位于 `src/app/dashboard/media/assets/page.tsx`，已由 media-frontend 修复） |
| `vitest run`（vitest 2.1.9） | **exit 0**，20 文件 / **303 测试通过**（其中 phaseI 28 条；未放宽或删除任何既有断言）。注：`package.json` 的 `vitest ^4.1.12` 与 `vite 5.4.21` 失配导致 bin 启动报错，见 §5 |
| `pnpm run lint` | **exit 0**，0 error / 9 warning（均为既有未使用导入） |
| `NEXT_DIST_DIR=.next-87-media-real pnpm --filter @gcos/web build` | **exit 0**：`✓ Compiled successfully in 3.2min`；路由 `/platform/outbox`（5.03 kB / 138 kB）、`/platform/media`（4.88 kB / 138 kB，接线后）、`/t/[slug]`（ƒ 动态，144 B / 103 kB，仅共享底座，无后台 chunk）；构建期警告均为 `dashboard/media/**` 既有未使用导入 |

> 构建备注：`next build` 会自动把自定义 distDir 的 `types` 写入 `apps/web/tsconfig.json` 的 `include`，D 组已在每次构建后移除被自动追加的条目（`.next-87-frontend-verify`、`.next-87-frontend-b2`、`.next-87-final-b3`、`.next-87-media-real`），恢复构建前状态（1750 bytes / sha256 前16 `375a7c3432de2606`）；移除后 `tsc --noEmit` 仍 exit 0。

## 4. 等待后端的具体路由 / 字段

### 4.1 权限位（阻塞写入口）
- 迁移与角色授权：`platform:ops:outbox:read|manage`、`platform:ops:sla:read|manage`、`platform:ops:media:read`。
- 落地前，前端 manage 按钮处于禁用并显示缺失位（fail-closed），只读视图仍按服务端返回展示。

### 4.2 Outbox / SLA
- `POST /platform/ops/outbox/:id/replay` 需接 `OpsReasonDto { reason }` 并返回审计结果；当前无 `@Body`，reason 会被忽略。
- `GET /platform/ops/outbox/:id` 需返回 `delivery_attempts[]`：`status ∈ IN_PROGRESS|SUCCEEDED|FAILED|UNKNOWN|FENCED`、`idempotency_key`、`generation`、`external_ref`、`created_at`、`error`。
- `GET /platform/ops/outbox/health` 需返回：`expired_leases`、`dead_letter`、`fenced_rejections`、`audit_failures`（前端已兼容 `backlog.dead_letter`、`metrics.*`）。

### 4.3 平台 Media 监控 —— 已落地并接线
- 后端 `platform-media.controller.ts` 的 8 条只读 GET 已接线，不再等待；旧占位文案（BLOCKED_BACKEND_ROUTES / 待后端）已全部移除。
- 平台身份读取 `GET /platform/auth/me` 的 `permissions` 需包含 `platform:ops:media:read`（DB 角色授权由 db/backend 落地）；未授权时服务端 403，前端渲染拒绝态。

### 4.4 匿名公开追踪
- 后端 `MediaPublicController`（`@Controller('t')`）已落地：匿名 `GET /api/v1/t/:slug`，200 返回 `{slug, destination_path, deduplicated}`，404 未知/非法/不安全目标，410 停用或过期，429 限流；与前端契约一致。
- 收紧后的前端判定与后端 `media.logic.ts` 的 `SAFE_DESTINATION_PATH_RE` / `SAFE_DESTINATION_MAX_LENGTH=300` 逐字符一致，并有单测做前后端交叉校验（读 `media.logic.ts` 与 `media.dto.ts` 原文比对）。

## 5. 未执行 / 未闭合（不写 PASS）

- Outbox replay 的 reason 审计闭环、SLA/Outbox 新权限位（`platform:ops:outbox:read|manage`、`platform:ops:sla:read|manage`）仍等待 backend-lead 落地，前端已按 fail-closed 呈现。
- Outbox 状态筛选白名单保持 `PENDING / SENT / DEAD_LETTER`，等待 backend-lead 回报 v3 最终枚举后再对齐。
- Outbox `delivery_attempts[].status` 使用 `IN_PROGRESS / SUCCEEDED / FAILED / UNKNOWN / FENCED`；Media 的 `media_distribution_attempt.status` 是另一套（`PROCESSING / SUCCEEDED / FAILED / TIMEOUT / UNKNOWN / FENCED`），不混用。
- 工具链告警（非 D 组改动）：`apps/web/package.json` 于 13:27 被改为 `vitest: ^4.1.12`，而配对 `vite` 仍为 5.4.21，导致 `./node_modules/.bin/vitest run` 启动即报 `ERR_PACKAGE_PATH_NOT_EXPORTED: './module-runner'`。D 组用 store 中仍在的 `vitest@2.1.9` 跑出 20 文件 / 303 测试通过；依赖修复需由依赖所有者处理。
