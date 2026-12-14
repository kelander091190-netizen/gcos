# GCOS W1-C · Public Website Renderer — 交付报告

| 项目 | 值 |
|---|---|
| 任务编号 | GCOS-W1-C |
| 阶段 | Public Website Renderer（公开网站访问端） |
| 交付时间 | 2026-11-24 |
| Git 基线（未改动） | `main` @ `2f77f09c831cbd5c2ada219affc148d312ca199a`（10 tags） |
| Commit / Tag / Push | 均未执行 |
| 数据库 Migration | **未新增、未修改**（沿用 0011 / 0012） |
| 报告性质 | 交付报告；**不宣称创始人验收通过** |

> 标注说明：**PASS** 已实际执行并通过；**FAIL** 执行失败；**SKIPPED** 未执行（有理由）；**BLOCKED** 环境阻断无法完成。

---

## 1. 实际新增和修改的文件

全部为增量开发，未重建 W1-A/W1-B 已完成功能，未改动任何冻结文件/PRD/M0/M1-A。

**新增（后端 NestJS）：**
- `apps/api/src/website/public-website.controller.ts` — 匿名公开路由 `GET /public/websites/:slug`、`GET /public/websites/:slug/images/:fileId`
- `apps/api/src/website/public-website.service.ts` — 公开读取、Release 校验、真实商品/文件读取、图片代理授权
- `apps/api/src/website/public-website.dto.ts` — 最小公开数据边界视图（不含任何内部字段）
- `apps/api/src/website/public-website.service.test.ts` — 15 项后端集成测试

**修改（后端）：**
- `apps/api/src/website/website.module.ts` — 注册 PublicWebsiteController / PublicWebsiteService

**新增（前端 Next.js）：**
- `apps/web/src/app/w/[slug]/page.tsx` — 正式公开页面（匿名、复用 BlockRenderer、no-store）
- `apps/web/src/lib/public-website-api.ts` — 公开 API 客户端（无 credentials）
- `apps/web/src/lib/public-render-context.ts` — 公开数据→渲染上下文纯函数映射
- `apps/web/src/lib/public-website-view.test.ts` — 前端公开边界测试（8 项）

**修改（前端）：**
- `apps/web/src/app/globals.css` — 追加 W1-C 公开站样式与七视口响应式规则（编辑器逻辑未改）

**证据与报告：**
- `docs/GCOS_WEBSITE_BUILDER_W1_C_DELIVERY_REPORT.md`（本文件）
- `screenshots/w1c/` — 七视口截图、unpublish 截图、3 份执行日志

状态：**PASS**

---

## 2. 新增 API 及其职责

| 接口 | 方法 | 认证 | 职责 |
|---|---|---|---|
| `/api/v1/public/websites/:slug` | GET | 无（匿名） | 返回已发布网站的最小公开数据：slug、name、theme、pages（已发布 blocks）、products（真实在售商品）、image_ids（合格文件 ID） |
| `/api/v1/public/websites/:slug/images/:fileId` | GET | 无（匿名，每次请求重新授权） | 流式返回已发布网站引用的合格图片字节；浏览器只见同源 GCOS 地址 |

- 全局 prefix `api/v1`（既有配置），路由在 `main.ts` 启动日志中确认映射成功。
- 全部业务读通过 `withTenant(pool, { tenantId })` + RLS FORCE；tenantId 仅来自服务端 `public_website_index` 解析，接口无任何 tenant_id 入参。
- 不存在 / 未发布 / 取消发布 / 无效 Release / 无效文件统一返回同一 fail-closed 404（`WEBSITE_NOT_FOUND`），不可枚举。

状态：**PASS**

---

## 3. 公开读取的数据边界

公开视图 `PublicWebsiteView` 仅含：`slug`, `name`, `theme`, `pages[{slug,title,is_home,blocks}]`, `products[{id,name,amount_minor,pricing_currency,status,cover_file_id}]`, `image_ids[]`。

**明确不返回（测试断言验证）**：`tenant_id`、`website_id`、`release_id`、`version_id`、`page_id`、`draft_blocks`、`note`、`current_release_id`、支付配置、商户私密资料、文件内部路径/对象键（`objects/`、`minio`、`final/`）。

- 公开索引 `public_website_index` 仅作入口与最小元数据；未扩大任何其他业务表的公开读取权限；`product` / `file_object` 等仍只经 NestJS 在 RLS 下读取。
- 对异常数据 fail-closed：Release 与 Website/Tenant 不匹配、manifest 版本与 page 不对应、当前 Release 指针被篡改为其他 Release → 均 404（集成测试覆盖）。

状态：**PASS**

---

## 4. Release 读取和校验逻辑

1. 用无 RLS 的 `public_website_index` 按 slug 解析 `website_id / tenant_id / current_release_id / is_public`；校验 `is_public` 且 `current_release_id` 非空。
2. 校验商户仍活跃（`gcos_tenant_is_active`）。
3. 在 `withTenant` 下确认 `website.status='published'` 且未删除。
4. 读取 `current_release_id` 对应 Release，强制 `website_id + tenant_id + immutable` 三重匹配；**不读 Draft、不接受客户端 ID、不猜测**。
5. 按 Release `pages` manifest 读取每个 `immutable` Version 快照，逐一核对 version.page_id 与 manifest 一致。
6. 渲染前对快照 blocks 再执行一次后端白名单校验（`validateBlocks`），未知/不安全 block 安全跳过，不崩溃、不执行任意 HTML/JS/URL。
7. 主题取 `release.theme_snapshot`（非 Draft theme）。

集成测试覆盖：错误 Release、跨站 Release 指针篡改、Draft 修改不影响公开、二次发布、回滚、取消发布。

状态：**PASS**

---

## 5. 16 种 Block 渲染结果

公开页面复用 W1-B 正式 `BlockRenderer` 与 Block Registry（未另写 Mock Renderer）。真实浏览器（生产构建）DOM 计数验证：

| Block | 选择器命中 | Block | 选择器命中 |
|---|---:|---|---:|
| Header | 1 | Product List | 1 |
| Footer | 1 | Product Card | 1 |
| Hero | 1 | Service List | 1 |
| Text | 2（含容器内嵌） | Portfolio Gallery | 1 |
| Image | 1 | FAQ | 1 |
| Button | 1 | Contact | 1 |
| Divider | 1 | Announcement | 1 |
| Container | 1 | Social Links | 1 |

- 16 种均有真实渲染路径，Block 之间无异常重叠（截图目视 + DOM 计数）。
- 未知 block：后端集成测试构造被篡改快照（含 `not_registered` 类型与 `javascript:` URL），公开视图安全跳过，仅保留合法文本，且输出不含 `javascript:` / `not_registered`（**PASS**）。
- 前端测试验证 16 类型全部透传、畸形/未知 block 跳过不抛错（**PASS**）。

状态：**PASS**

---

## 6. 商品真实数据验证

- 商品区块只渲染 `product` 表中 `tenant_id + store_id + status='active'` 的真实记录；**价格来自商品表权威 `amount_minor`**，编辑器中的伪造价格（`price:'0.01'`）不进入版本快照、不展示。
- 集成测试：真实商品 A/B/C 展示；伪造价格不出现；商品发布后置为 `archived` → 公开立即不展示；跨租户商品 ID 不进入公开目录。
- 真实浏览器：显示 `真实商品A/B`，价格 `¥10.00 / ¥25.00 / ¥33.00`（CNY，`Intl.NumberFormat` 格式化）；主题色 `#0f9d76` 生效。

状态：**PASS**

---

## 7. MinIO 图片验证结果

**关键说明（诚实标注）：** MinIO 官方镜像在本沙箱无法拉取（`registry-1.docker.io` TLS handshake timeout，与 W1-B 相同）。为满足像素级验证且不冒充，采用测试环境专用的 **S3 协议兼容 shim**（仅实现版本化 PUT/HEAD/GET）承载**真实 PNG 字节**；扫描判定 `scan_status='clean'` 因 ClamAV/Worker 未运行，由测试夹具写入 DB 状态。除「扫描执行」与「对象存储后端实现」外，图片链路（文件元数据 → 发布 → 公开索引 → 服务端授权代理 → 真实字节 → 浏览器像素）均为真实代码路径。

已验证：
- 仅展示已发布内容实际引用、且 `tenant 归属 + status=available + scan_status=clean + final_object_key/version` 齐全的文件；pending/blocked/infected/未最终化文件一律不展示（集成测试 **PASS**）。
- 文件被取消资格（改为 blocked/infected）后，下一次公开请求立即从 `image_ids` 移除（**PASS**）。
- 未授权文件（跨租户、未被引用、随机 ID）经公开图片代理一律 404（**PASS**）。
- 图片代理返回真实 PNG：`HTTP 200`、`Content-Type: image/png`、1295 字节、SHA-256 与源文件一致；浏览器渲染 `naturalWidth=240 / naturalHeight=120`，中心像素 RGBA `[16,157,118,255]`（真实绿色 PNG，非占位图）；`img.src` 为同源 `/api/v1/public/websites/.../images/...`，无 MinIO/对象路径（**PASS**）。
- 不暴露私有 MinIO 地址/内部对象路径；代理每次请求重新授权，URL 不能绕过状态检查。

**未由本阶段真实执行：**
- ClamAV 真实病毒扫描判定 → **SKIPPED**（服务未运行，状态由夹具注入）。
- MinIO 官方镜像下的对象存储行为 → **BLOCKED**（镜像拉取 TLS 超时；以 S3 shim 替代完成真实字节链路）。

综合：图片授权与像素渲染 **PASS**；真实 ClamAV 扫描 **SKIPPED**；真实 MinIO 服务端 **BLOCKED**。

---

## 8. 七种视口的浏览器测试结果

真实无头 Chromium（CDP）+ 正式 Next.js 生产构建页面 + 正式 NestJS API + 真实 PostgreSQL。逐一测量 `documentElement.scrollWidth <= clientWidth`：

| 设备 | 宽度 | 结果 | scrollW / clientW |
|---|---:|---|---|
| 小屏手机 | 320px | PASS | 320 / 320 |
| 手机 | 375px | PASS | 375 / 375 |
| 大屏手机 | 430px | PASS | 430 / 430 |
| 平板 | 768px | PASS | 760 / 760 |
| 小型桌面 | 1024px | PASS | 1016 / 1016 |
| 桌面 | 1440px | PASS | 1432 / 1432 |
| 大屏桌面 | 1920px | PASS | 1912 / 1912 |

- 无横向溢出；图片比例正常（`object-fit: cover` + `max-width:100%`）；商品卡片自适应网格；长文本 `overflow-wrap:anywhere` 换行；按钮可见可点；Block 无异常重叠；主题一致。
- 截图：`screenshots/w1c/public-{320,375,430,768,1024,1440,1920}.png`。

状态：**PASS**

---

## 9. Publish、Unpublish、Rollback 测试结果

通过正式 API + 真实浏览器双重验证（详见 `w1c-api-e2e.log` / `w1c-browser-lifecycle.log`）：

| 场景 | 公开页面预期 | 结果 |
|---|---|---|
| 从未发布 | 不可访问 | PASS（404） |
| 首次发布 | 显示当前 Release | PASS |
| 修改 Draft 不发布 | 继续显示旧 Release | PASS（新文本不泄漏） |
| 再次发布 | 显示最新 Release | PASS |
| Unpublish | 不再公开展示 | PASS（API 404 + 浏览器显示"网站暂不可用"） |
| Rollback | 显示回滚后的 Release | PASS |
| 无效 Release（篡改指针） | Fail-closed | PASS（404） |
| 商品失效/下架 | 不展示不合格商品 | PASS |
| Unpublish 后重新发布 | 恢复可见 | PASS（浏览器验证） |

缓存策略：公开 API 与前端 fetch 均 `no-store`，Next 路由为动态 `ƒ`；Unpublish/Rollback 不被旧缓存阻挡。

状态：**PASS**

---

## 10. 双 Tenant 隔离结果

- 注册商户 A、B 各自建店/建商品/建站/发布；公开 API 无 tenant 入参，tenant 仅由各自 slug 从索引解析。
- 商户 B 商品与商户 A 商品完全不相交（集成测试 + API E2E 断言）。
- 跨租户商品/文件引用在公开端均被过滤（不展示、不可代理）。
- 错误 Release 指针指向其他站点的 Release → 拒绝（fail-closed）。
- 停权商户（`tenant.status='suspended'`）网站不可公开访问（**PASS**）。
- 浏览器分别匿名访问 A、B 站点，均正确隔离渲染。

状态：**PASS**

---

## 11. 自动化测试结果及跳过项

逐包执行（真实 PostgreSQL，`RUN_DB_TESTS=1`）：

| 包 | Test Files | Tests | 结果 |
|---|---:|---:|---|
| API（含 15 项 W1-C） | 11 passed / 4 skipped | 99 passed / 75 skipped | PASS |
| Web（含 8 项 W1-C） | 10 passed | 96 passed | PASS |
| shared | 2 passed | 5 passed | PASS |
| contracts | 4 passed | 40 passed | PASS |
| scan-core | 0 | 0（无测试文件） | SKIPPED（既有基线，无测试文件；`--passWithNoTests` 下退出 0） |

- 全量 `pnpm test` 因 scan-core 无测试文件退出非零（W1-B 已知基线问题，非 W1-C 引入）；逐包运行全部通过。
- 后端 4 个 skipped 文件为既有 DB-gated（`RUN_DB_TESTS` 未设置时）与 ClamAV 超时测试；本次以 `RUN_DB_TESTS=1` 执行了 DB-gated 集成测试。
- ClamAV 相关测试仍 SKIPPED（服务未运行）。

状态：**PASS**（scan-core 无测试文件为 SKIPPED，非 FAIL）

---

## 12. Typecheck、Lint、Build、Baseline 结果

| 检查 | 命令 | 结果 |
|---|---|---|
| 全量类型检查 | `pnpm typecheck` | PASS（6/7 项目，全部 Done） |
| 全量 Lint | `pnpm lint` | PASS（web/api/worker Done） |
| 全量构建 | `pnpm build` | PASS（`/w/[slug]` 识别为动态路由 `ƒ`） |
| 基线验证 | `pnpm verify:baseline` | PASS（21 个基线文件 OK） |

状态：**PASS**

---

## 13. Git 状态和变更文件清单

- `git rev-parse HEAD` = `2f77f09c831cbd5c2ada219affc148d312ca199a`（与基线一致）
- 分支 `main`，Tag 数量 10（与基线一致）
- **未 Commit、未 Tag、未 Push、未 Reset、未 Rebase**
- W1-A/W1-B 所有工作保留；本次仅新增 W1-C 文件 + 修改 `website.module.ts` / `globals.css`（后者仅追加公开站样式，未改编辑器逻辑）
- 新增文件清单见第 1 节；全部位于 `/workspace` 下可见目录

状态：**PASS**

---

## 14. 尚未解决的问题及风险

| 项 | 状态 | 说明 |
|---|---|---|
| MinIO 官方镜像不可拉取 | BLOCKED | 沙箱 TLS 握手超时；以 S3 协议兼容 shim 承载真实 PNG 完成像素验证。生产环境需接入真实 MinIO 并复验。 |
| ClamAV 真实扫描未执行 | SKIPPED | 服务未运行；`scan_status='clean'` 由测试夹具注入。上线前须以真实扫描产物复验图片资格链路。 |
| `pnpm test` 全量因 scan-core 无测试文件退出非零 | 已知基线 | 非 W1-C 引入；逐包运行均通过；scan-core `--passWithNoTests` 退出 0。 |
| 多页面 / 自定义域名 / SEO 高级 | 范围外 | 任务书明确不做；W1-C 为单公开页（多页 block 顺序展平到一页渲染）。 |
| 缓存进阶（CDN/边缘缓存） | 范围外 | 采用简单安全的 `no-store`；未引入复杂缓存（符合任务书 "优先简单可验证"）。 |
| 图片重复代理请求 | P3 提示 | 每张图片请求都会重新解析已发布站点做授权（安全性优先）；公开站规模小，可接受。若后续规模化，可评估短 TTL 签名 URL，但不得放宽状态检查。 |

---

## 总览

| 维度 | 结论 |
|---|---|
| 核心目标（发布→匿名访问→真实商品/服务） | PASS |
| 后端 API / 数据边界 / Release 校验 | PASS |
| 16 Block 渲染 / 商品真实性 / 双租户隔离 | PASS |
| 七视口响应式 | PASS |
| Publish/Unpublish/Rollback | PASS |
| 图片像素渲染（真实字节） | PASS |
| 真实 ClamAV 扫描 | SKIPPED |
| 真实 MinIO 服务端 | BLOCKED（shim 替代验证） |
| Typecheck/Lint/Build/Baseline | PASS |
| Git 约束（无 Commit/Tag/Push） | PASS |

**本报告为开发交付报告，不自行宣布创始人验收通过。** 上线前请在具备真实 MinIO + ClamAV 的环境中复验第 7 节两项，并完成人工验收。
