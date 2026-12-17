# 前端就绪与浏览器 E2E 核对表 — 平台 Outbox / 平台 Media / 匿名追踪 / 商户 Media

> 任务：`GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001`
> 作者：frontend-lead（D 组）
> 基线：远端 `delivery/full-source-20261214` = `867b755c`，`main` = `aeeb3afd`（本轮未做任何 Git 操作）
> 后端权威来源（只读核对，未修改）：`apps/api/src/ops/platform-automation.controller.ts`、`ops/ops.constants.ts`、`ops/outbox-worker.service.ts`、`media/platform-media.controller.ts`、`media/media-public.controller.ts`、`media/media-public-tracking.service.ts`、`media/media.errors.ts`、`media/media.controller.ts`、`media/media.logic.ts`、`infrastructure/db/0062_*.sql`、`0065_*.sql`
> 商户 Media 控制台逐页细节见同目录 `MEDIA_FRONTEND_READINESS.md`（media-frontend 著）；本文件第 4 节给出摘要并与之一致。

---

## 1. 验证结果（E 盘真实执行，原始退出码）

| 命令（`apps/web` 下） | 结果 |
| --- | --- |
| `./node_modules/.bin/tsc --noEmit -p tsconfig.json` | **exit 0**，0 error |
| `./node_modules/.bin/vitest run` | **exit 0**，20 文件 / **306 测试通过**（phaseI 28 条、media-helpers 52 条）；`vitest 4.1.12` + `vite 6.4.6` 现可正常启动（此前 vite 5.4.21 失配已由依赖方修复） |
| `pnpm run lint` | **exit 0**，0 error / 9 warning（均为 `dashboard/media/**` 既有未使用导入） |
| `NEXT_DIST_DIR=.next-sb-final-verify pnpm --filter @gcos/web build` | **exit 0**，`✓ Compiled successfully in 2.1min` |

构建路由抽检（全部存在）：
`/platform/media`（○ 4.88 kB / 138 kB）、`/platform/outbox`（○ 5.03 kB / 138 kB）、`/t/[slug]`（ƒ 动态 144 B / 103 kB，仅共享底座无后台 chunk）、
`/dashboard/media`（2.71 kB）、`/dashboard/media/channels|assets|assets/[id]|distributions|distributions/[id]|leads|leads/[id]|analytics|growth|attribution|attribution/campaigns/[id]|attribution/orders/[orderNo]` 全部在清单中。

> `next build` 会自动把自定义 distDir 的 `types` 追加进 `apps/web/tsconfig.json` 的 `include`。D 组已在构建后移除被自动追加的 `.next-sb-final-verify/types/**/*.ts`：`grep sb-final-verify tsconfig.json` = 0，文件回到 **1750 bytes / sha256 前16 `375a7c3432de2606`**，移除后 `tsc --noEmit` 仍 exit 0。基线内容未改。

### 1.1 平台池（`PLATFORM_DATABASE_URL` / 0066）现状
- `apps/api/src/db/platform-database.module.ts` 已存在并已接入 `ops.module.ts`、`file.module.ts`；未配置 `PLATFORM_DATABASE_URL` 时显式回退共享池并在 health 的 `pool.fallback_to_shared_pool` 如实上报。
- `infrastructure/db/` 目前最新为 `0065_phase_platform_media_read_permission.sql`，**尚无 0066**。前端不感知连接池角色：所有平台页面只依赖 HTTP 信封（`{ok,data,request_id}` / `{error:{code,message,request_id,retryable}}`）与 `/platform/auth/me` 的 `permissions`。0066 落盘后按第 6 节复跑即可。

---

## 2. 平台页面 — 身份 — 端点 — 可观察特征

通用：平台页由 `middleware.ts` 保护（matcher `/platform/:path*`），无 `gcos_platform_session` Cookie 时 307 → `/platform/login?next=…`；**商户会话（`gcos_session`）不能打开平台页**。前端只读 Cookie 是否存在，权限一律以服务端 403 为准。

### 2.1 `/platform/outbox`（`app/platform/(console)/outbox/page.tsx`）
| 项 | 内容 |
| --- | --- |
| 页面身份读取 | `GET /api/v1/platform/auth/me` → `{user_id, role, email, display_name, permissions[]}` |
| 数据端点 | `GET /api/v1/platform/ops/outbox?status=`（`status ∈ PENDING|SENT|DEAD_LETTER`，空=全部）；`GET /api/v1/platform/ops/outbox/health`；`GET /api/v1/platform/ops/outbox/:id`（详情含 `delivery_attempts[]`） |
| 写端点（需 `platform:ops:outbox:manage`） | `POST /api/v1/platform/ops/outbox/worker/run-once`（按钮「运行 Worker 一次」）；`POST /api/v1/platform/ops/outbox/:id/replay`，请求体 `{ reason }`（3–500 字符，空则前端拦截不提交），`ConfirmButton` 二次确认 |
| 所需角色 | 读：`PLATFORM_OWNER / PLATFORM_ADMIN / PLATFORM_SUPPORT / PLATFORM_SRE`（均有 `platform:ops:outbox:read`）；写：仅 OWNER / ADMIN / SRE（有 `platform:ops:outbox:manage`） |
| 成功特征（数据态） | 页面标题「Outbox 自动化」；卡片「Worker 健康与积压」显示 `running / worker_id / last_run_at / last_error / backlog / metrics` 及 4 个指标格「过期租约 / 死信 / Fenced 拒绝数 / 审计写入失败」；卡片「Outbox 条目」表格列 `ID / 类型 / 状态 / 尝试 / 创建时间 / 操作`，状态徽标 `PENDING / SENT / DEAD_LETTER`；详情面板展示 `dedupeKey / scope / principalId / type / status / attempts / lastError` 与「投递尝试记录」表（尝试/结果/幂等键/代次/外部引用/时间/错误，结果为 `IN_PROGRESS|SUCCEEDED|FAILED|UNKNOWN|FENCED`）；每卡底部 `request_id: …` |
| 成功特征（写） | 重放成功后出现绿色 `ResultNotice`（「操作成功」+ 服务端返回 JSON，含 `{...entry, audit}`）与 `request_id`，列表刷新；`DEAD_LETTER` 以外行不显示「重放死信」按钮 |
| 失败特征 | ① **无权限拒绝态**：`PLATFORM_VIEWER` 打开 → 不渲染任何表格，显示 `PermissionDeniedState`（标题「无权查看该数据」，提示「当前平台会话缺少权限位：platform:ops:outbox:read。服务端 PlatformGuard 为最终裁决方。」+ request_id + 「重新检查」）。② **只读有 manage 缺失**：`PLATFORM_SUPPORT` → 数据正常显示，「运行 Worker 一次」为禁用，「重放死信」按钮禁用，顶部琥珀色提示「当前平台会话缺少权限位：platform:ops:outbox:manage…」。③ 非 `DEAD_LETTER` 重放 → 409 `NOT_DEAD_LETTER`，红色 `role="alert"` 显示 `code: message（request_id: …）`。④ 空 reason → 红色提示「必须填写原因（reason），重放会写入平台审计。」且不发请求。⑤ 字段缺失 → 显示「服务端未返回」（amber），不补 0 |

### 2.2 `/platform/media`（`app/platform/(console)/media/page.tsx` + `lib/platform-media.ts`）
| 项 | 内容 |
| --- | --- |
| 数据端点（8 条，全部只读 GET） | `/api/v1/platform/media/overview`、`/channels`、`/assets`、`/distributions`、`/analytics`、`/growth`、`/leads`、`/attribution` |
| 响应信封 | `{ ok:true, data:{ subdomain, read_only, cross_tenant, tenant_scoped, items[], not_implemented }, request_id }`；`not_implemented = items.length === 0` |
| 所需角色 | 5 个平台角色全部有 `platform:ops:media:read`（0065）；**不存在缺少该位的平台角色**，因此 403 拒绝态在页面上只能用「非平台会话」（匿名/商户，会被 middleware 重定向到 `/platform/login`）或手工去掉该位的测试角色来验证 |
| 成功特征（数据态） | 标题「Media 监控」；8 张卡片标题固定：「总览（跨租户计数）」「渠道健康」「素材与文件扫描」「分发积压 / 失败 / 待对账」「流量与异常」「增长转化」「Lead 处理」「归因收入」；每卡显示「N 条」、三个信封标记（只读/跨租户/租户隔离 = 是/否/服务端未返回）、表头与行（每行含 `tenant_id`）、底部 `request_id: … · /platform/media/<sub>`；状态列渲染徽标（`CONNECTED` 绿 / `FAILED`/`DEAD_LETTER` 红 / `QUEUED`/`PROCESSING` 蓝 / 其他 slate） |
| 空态 | 某子域 `items: []` → 该卡片显示「该子域暂无数据（not_implemented: true）。」——**不是错误**，其它 7 张卡不受影响 |
| 字段缺失 | 该单元格显示「服务端未返回」（amber 文本），`null` 显示 `null`，绝不显示 0 |
| 金额 | `attribution` 的 `attributed_revenue_minor` 经 `@gcos/shared presentMoney(minor, currency)`：`currency` 缺失 → 「金额不可用（CURRENCY_MISSING）」；JPY 不除 100；超出安全整数的 bigint 字符串 → 「金额不可用（原值：…）」 |
| 失败特征 | ① 401/403 → 整页 `PermissionDeniedState`（提示「当前平台会话缺少权限位：platform:ops:media:read。…」或「当前会话不是有效的平台身份…」），不降级为空列表。② `data.items` 缺失/非数组 → 对应卡片红色 `role="alert"`「契约不符：服务端响应缺少 items 数组（fail-closed，不显示为无数据）」+ request_id + 「重试」。③ 其他 4xx/5xx → 对应卡片红色错误 `code: message（request_id: …）` + 「重试」，其余卡片照常显示 |

### 2.3 `/t/[slug]`（`app/t/[slug]/page.tsx`，匿名、服务端组件）
| 项 | 内容 |
| --- | --- |
| 调用 | 服务端 `fetch ${API_UPSTREAM}/api/v1/t/<slug>`（`cache: no-store`，**不读 Cookie、不带凭据**）；不走浏览器 JS，因此浏览器 E2E 只需看 SSR HTML |
| 后端 | `MediaPublicController`（`@Controller('t')`，无 SessionGuard）：200 `{ok,data:{slug,destination_path,deduplicated},request_id}`；404 `SLUG_NOT_FOUND`（未知/非法/存储目标不安全）；410 `LINK_GONE`（停用或过期，永不区分）；429 `RATE_LIMITED` |
| slug 校验 | 与后端 `TRACKING_SLUG_RE` 一致 `/^[0-9a-z]{10}$/`；不合法 → 不发请求，直接走统一「不存在」文案 |
| 目标校验 | 与后端 `SAFE_DESTINATION_PATH_RE = /^\/(?!\/)(?!.*\.\.)[A-Za-z0-9\-._~/%]*$/` 逐字符一致 + 长度 ≤ 300；拒绝任何 scheme（含 http/https）、`//`、`..`、`\`、控制字符、空白、`?`、`#` |
| 成功特征（200） | 卡片标题「链接跳转」，说明「即将前往以下页面。」，一行等宽短路径（仅相对路径），一个 `<a href="<destination_path>" rel="noopener noreferrer nofollow">继续前往</a>`（**无** `target="_blank"`） |
| 失败特征 | 404 / 410 / 其他 4xx（403 等）→ 全部同一文案「该链接不存在或已停用。」，**无按钮**；429 与 5xx / 网络失败 → 「暂时无法解析该链接，请稍后再试。」，无按钮；200 但 `destination_path` 缺失或不安全 → 「该链接暂不可用（服务端未返回有效跳转目标）。」，无按钮。页面不输出 `tenant_id / orderNo / lead / id` 等任何内部字段 |
| 其它 | `robots: noindex, nofollow`；middleware matcher 仅 `/dashboard/:path*`、`/platform/:path*`，`/t/*` 匿名直达，不会被 307 |

### 2.4 其它平台页（同属 D 组，附带核对）
- `/platform/sla` 与 `/platform/sla/automation` 渲染同一 `SlaAutomation` 组件：读 `GET /platform/ops/sla/rules|summary|worker/health|instances`（需 `platform:ops:sla:read`），写 `POST …/sla/rules`、`…/rules/:code/:version/enabled`、`…/worker/run-once`、`…/instances/:id/{pause,resume,complete}`（需 `platform:ops:sla:manage`）。`PLATFORM_VIEWER` 无 `sla:read` → 403 → `PermissionDeniedState`；`PLATFORM_SUPPORT` 可读不可写（顶部琥珀提示 + 写操作被 `send()` 拦截并提示缺失位）。
- `/platform/ops/tasks`、`/platform/ops/tasks/[id]`：任务中心（真实端点，沿用既有实现）。

---

## 3. 错误态映射（401 / 403 / 429 / 410）

| 场景 | 后端表现 | `/platform/outbox`、`/platform/media`、`/platform/sla*` | `/t/[slug]`（匿名 SSR） |
| --- | --- | --- | --- |
| 无平台会话打开平台页 | 前端 middleware 不发请求 | 307 → `/platform/login?next=<原路径>` | 不适用（匿名） |
| 平台会话失效（401 `PLATFORM_UNAUTHENTICATED`） | `/platform/auth/me` 与数据端点 401 | `isPermissionDenied` → 整页 `PermissionDeniedState`「当前会话不是有效的平台身份…」 | 不适用 |
| 权限位不足（403 `PLATFORM_FORBIDDEN` / `HTTP_403`） | PlatformGuard 403 | 整页 `PermissionDeniedState` + `missingPermissionHint([位名])` + request_id + 「重新检查」；**绝不渲染空表** | 不适用 |
| 商户会话访问平台页 | middleware 看 `gcos_platform_session` 不存在 | 307 → `/platform/login`（即便直接调 API 也是 401） | 不适用 |
| 限流 429 | `RATE_LIMITED` / `HTTP_429` | 不特殊处理：按普通错误显示 `code: message（request_id: …）`（`apiGetWithRetry` 对 `HTTP_429` 会重试至多 3 次，业务码 429 不重试） | 映射为「暂时无法解析该链接，请稍后再试。」（**不是**「不存在或已停用」） |
| 410 `LINK_GONE` | `/api/v1/t/:slug` 410 | 不适用 | 与 404 同一文案「该链接不存在或已停用。」 |
| 404 `SLUG_NOT_FOUND` | `/api/v1/t/:slug` 404 | 不适用 | 同上 |
| 5xx / 网络失败 | `HTTP_5xx` / `NETWORK_ERROR` | 卡片/页面错误态 + request_id + 「重试」 | 「暂时无法解析该链接，请稍后再试。」 |

> 实现备注（供 media-backend / team-lead 知晓，未改后端）：`media-public.controller.ts` 顶部注释写的是 `MEDIA_PUBLIC_NOT_FOUND / MEDIA_PUBLIC_GONE / MEDIA_PUBLIC_RATE_LIMITED`，而 `media.errors.ts` 实际抛出 `SLUG_NOT_FOUND (404) / LINK_GONE (410) / RATE_LIMITED (429)`。前端按 **HTTP 状态码** 映射，不受命名差异影响；建议后续统一注释或错误码。

---

## 4. 商户 Media 控制台（`/dashboard/media/**`，media-frontend 所有权；此处为 E2E 摘要）

通用：需商户会话 Cookie `gcos_session`（无则 middleware 307 → `/login`）；读写均走 `/api/v1/media/**`；写操作带 `x-csrf-token`（`csrfHeaders()`）。任意商户角色（`MERCHANT_OWNER / MERCHANT_STAFF / MERCHANT_FINANCE`，均含 `READ`）可读；写按能力位：`CREATE/UPDATE/PUBLISH/REVIEW` → OWNER/STAFF，`DELETE` → 仅 OWNER，`FINANCE` 仅可读（+结算类）。逐页细节、状态词表、空/错/限流态与响应式见 `MEDIA_FRONTEND_READINESS.md` §2–§4。

| 页面 | 只读端点（`/api/v1` 前缀） | 典型写端点（能力位） |
| --- | --- | --- |
| `/dashboard/media` | `GET /media/home/overview` | — |
| `/dashboard/media/channels` | `GET /media/channels/providers`、`GET /media/channels` | `POST /media/channels`(CREATE)；`POST /media/channels/:id/{health-check,pause,resume,disconnect}`(UPDATE) |
| `/dashboard/media/assets`、`/assets/[id]` | `GET /media/assets`、`GET /media/assets/:id` | `POST /media/assets/import`(CREATE)；`POST /media/assets/:id/{archive,versions,review}`、`PATCH /media/assets/:id`(UPDATE/REVIEW)；`DELETE /media/assets/:id`(DELETE，仅 OWNER) |
| `/dashboard/media/distributions`、`/distributions/[id]` | `GET /media/distributions`、`GET /media/distributions/:id`、`GET /media/assets?page_size=100`、`GET /media/channels?page_size=100` | `POST /media/distributions/dispatch`(PUBLISH)、`POST /media/distributions`、`POST /media/distributions/batch`(CREATE)；`POST /media/distributions/:id/{retry,cancel,reconcile}`(UPDATE) |
| `/dashboard/media/analytics` | `GET /media/analytics/{overview,channels,content,quality,anomalies}` | `POST /media/analytics/refresh`(UPDATE) |
| `/dashboard/media/growth` | `GET /media/growth/{insights,funnel,lead-sources}` | `POST /media/growth/insights/recompute`(UPDATE)；`…/insights/:id/{acknowledge,action,dismiss}`(UPDATE) |
| `/dashboard/media/leads`、`/leads/[id]` | `GET /media/leads`、`GET /media/leads/retention-policy`、`GET /media/leads/:id` | `POST /media/leads`(CREATE)；`PATCH /media/leads/:id`、`POST /media/leads/:id/{notes,activity}`(UPDATE/CREATE) |
| `/dashboard/media/attribution`、`/attribution/campaigns/[id]`、`/attribution/orders/[orderNo]` | `GET /media/campaigns?page_size=50`、`GET /media/tracking-links?page_size=50`、`GET /media/attribution/orders`、`GET /media/campaigns/:id/performance`、`GET /media/attribution/orders/:orderNo` | `POST /media/campaigns`(CREATE)、`PATCH /media/campaigns/:id`、`POST /media/campaigns/:id/status`(UPDATE)；`POST /media/tracking-links`(CREATE)；`POST /media/attribution/ingest`(CREATE)、`POST /media/attribution/orders/:orderNo/compute`(UPDATE) |

已核对：上表引用的商户端路由均存在于 `media.controller.ts`（含 `POST distributions/:id/reconcile` @380、`GET growth/funnel`、`GET growth/lead-sources`、`GET leads/retention-policy`）。

---

## 5. 给 qa-lead 的最小 E2E 路径与账号角色需求

| 目标 | 账号/角色 | 最小路径 | 关键断言 |
| --- | --- | --- | --- |
| 未登录访问平台页 | 无 | 访问 `/platform/outbox` | 被 307 到 `/platform/login?next=/platform/outbox`；登录页本身不循环重定向 |
| 平台数据态（outbox） | `PLATFORM_OWNER` 或 `PLATFORM_ADMIN` 或 `PLATFORM_SRE` | `POST /platform/auth/login` → 打开 `/platform/outbox` → 点某 `DEAD_LETTER` 行「重放死信」→ 填原因 → 「提交重放」→ 「确认」 | 表格出现；「Worker 健康与积压」四个指标格有值或「服务端未返回」；重放后绿色「操作成功」且列表刷新；`request_id` 可见 |
| 平台只读（outbox manage 缺失） | `PLATFORM_SUPPORT` | 登录 → `/platform/outbox` | 数据可见；「运行 Worker 一次」`disabled`；顶部琥珀提示含 `platform:ops:outbox:manage` |
| 平台 403 拒绝态 | `PLATFORM_VIEWER` | 登录 → `/platform/outbox`（及 `/platform/sla`） | 出现「无权查看该数据」+ `platform:ops:outbox:read`（或 `platform:ops:sla:read`）；**页面无表格行** |
| 平台 Media 8 子域 | 任一平台角色（5 个都有 `media:read`） | 登录 → `/platform/media` | 8 张卡片标题齐全；每卡有「N 条」或「该子域暂无数据（not_implemented: true）。」；无红色 alert；底部有 `/platform/media/<sub>` 的 request_id |
| 字段缺失「服务端未返回」 | 同上 | `/platform/media` 任一含缺失列的卡（例如后端未返回 `external_status` 的分发行） | 该单元格为 amber 文本「服务端未返回」，不是 `0` 或 `—` |
| 匿名追踪 200 | 无 | 商户端在 `/dashboard/media/attribution` 创建 tracking link（目标为站点相对路径，如 `/s/<slug>`）→ 取 `tracking_url`（`/t/<10位slug>`）→ 匿名打开 | 出现「链接跳转」+「继续前往」按钮；`href` 等于 `destination_path`；无内部 ID/租户字段 |
| 匿名追踪 404 | 无 | 匿名访问 `/t/aaaaaaaaaa`（格式合法但不存在）与 `/t/not-a-slug` | 两者都显示「该链接不存在或已停用。」，无按钮 |
| 匿名追踪 410 | 无 | 将某 tracking link 置为停用/过期（商户端状态变更或 DB 夹具）后匿名访问 | 与 404 完全相同文案（不可区分） |
| 匿名追踪 429 | 无 | 对同一 `/t/<slug>` 在限流窗口内高频匿名请求（默认阈值见 `MEDIA_PUBLIC_RATE_LIMIT_*`） | 显示「暂时无法解析该链接，请稍后再试。」，无按钮 |
| 商户 Media 读 | `MERCHANT_OWNER`（或 STAFF/FINANCE） | `POST /auth/login` → 打开 `/dashboard/media` 及各子页 | 各页有真实数据或 `EmptyState`；无 `PermissionDeniedState` |
| 商户 Media 写越权 | `MERCHANT_FINANCE` | 打开 `/dashboard/media/channels` 尝试创建/暂停 | 服务端 `MERCHANT_FORBIDDEN`，页面以 `PermissionDeniedState` 或错误条呈现，不伪装成功 |

数据前置：① Outbox 需至少 1 条 `DEAD_LETTER` 行（可用 `POST /platform/ops/outbox/worker/run-once` 或夹具制造）才能验重放；② `/platform/media` 的 overview/channels/distributions 需至少一个租户的 media 数据才非空，否则会如实显示 `not_implemented` 空态（这也是可断言的合法状态）；③ `/t/[slug]` 需先有 tracking link 及其 `destination_path`。

---

## 6. 本轮改动 / 未决项

- 本轮（`GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001`）D 组前端**未新增代码改动**：平台 Outbox/SLA、平台 Media（8 条只读 GET）、匿名 `/t/[slug]` 均在前一轮已接线并保持；本轮仅新增本报告。
- 复核结论：`/platform/outbox` 的 `ops-outbox-view.ts` 适配器字段名与 backend-lead 落盘后的 `outboxWorker.listDeliveryAttempts()`（`status/idempotency_key/generation/external_ref/created_at/error`，无 `id` 列时以 `#序号` 回退）及 `health()` 顶层 `expired_leases/dead_letter/fenced_rejections/audit_failures` 一致，无需再改。
- 待后端：`0066`（平台池 `gcos_platform_app`）落盘后请通知复跑（命令见 §1）；若 `/platform/auth/me` 的 `permissions` 或任一平台端点的错误码/字段发生变化，D 组按本报告 §2–§3 复测。
- 待后端（非阻塞）：`media-public.controller.ts` 注释错误码与实际 `SLUG_NOT_FOUND/LINK_GONE/RATE_LIMITED` 不一致（见 §3 备注）。
- 未做：Git 操作、I 盘写入、`dashboard/media/**` 与 `lib/media-*.ts` 修改、`public/official/**` 与 W3 内核修改、`apps/web/tsconfig.json` 基线修改（仅移除 Next 自动追加项）。

## 7. 本角色交付文件（bytes | sha256 前 16）
- `docs/internal-readiness/next-security-boundary-commerce-final/FRONTEND_READINESS_REPORT.md`（本文件）
- 代码基线（上一轮已交付，未改）：`apps/web/src/app/platform/(console)/outbox/page.tsx`、`apps/web/src/app/platform/(console)/media/page.tsx`、`apps/web/src/app/t/[slug]/page.tsx`、`apps/web/src/lib/platform-permissions.ts`、`apps/web/src/lib/ops-outbox-view.ts`、`apps/web/src/lib/platform-media.ts`、`apps/web/src/lib/public-tracking.ts`、`apps/web/src/components/platform/SlaAutomation.tsx`、`apps/web/src/config/navigation.ts`、`apps/web/src/__tests__/phaseI-platform-security-media.test.ts`
