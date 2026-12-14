# GCOS MVP-04.2A-B4 交付报告

**任务编号：** GCOS-MVP-04.2A-B4
**任务名称：** 商户基础资料与设置入口完善
**授权状态：** FOUNDER APPROVED
**交付时间：** 2026-11-23
**交付形态：** 本地工作区（未 Commit / 未 Tag / 未 Push）

---

## 0. 结论摘要

B4-A（商户资料编辑）、B4-B（设置入口整合）、B4-C（账户信息只读展示）、B4-D（现有信息校正）均按授权范围完成。商户资料通过真实 `GET/PATCH /api/v1/merchant/profile` 读取与更新，数据落库经真实浏览器刷新与双租户隔离验证。未发生任何 Migration，未修改任何冻结文件，原有 9 个 Tag 与全部历史未跟踪证据完整保留。

需注意一项**基线固有事实**：全量 `pnpm format:check` 在本轮前后均失败（73 个文件，绝大多数为 B1–B3 已交付的历史文件，含基线 HEAD 版本的 `auth-api.ts`、`merchant-shell.tsx`）。本轮**新增文件已单独通过 Prettier**，未对历史不合规文件做无意义的全文件重排（遵循"控制改动范围"指令）。详见第 11 节。

---

## 1. 开发前 Git 基线

| 核验项 | 预期 | 实测 | 结果 |
|---|---|---|---|
| HEAD | `ffc48f0905ced8001c3a7ef59ed1fc339a0b348d` | 完全一致 | PASS |
| 分支 | main | main | PASS |
| Git Tag | 9 个 | 9 个，指向均未变 | PASS |
| 已跟踪文件未提交修改 | 无 | `git diff` 为空 | PASS |
| staged 变更 | 无 | 无 | PASS |
| remote | 无 | 无 | PASS |
| `verify:baseline` | 21 冻结文件 PASS | PASS（21 files verified OK） | PASS |
| 未跟踪文件 + Incident 证据 | 存在 | 全部存在（见第 16 节） | PASS |

HEAD 与 Tag `v0.5.4-mvp042a-b3-product-efficiency` 同指 `ffc48f0…`，符合预期。未执行任何 reset / checkout / clean。

---

## 2. 实际修改文件清单（已跟踪）

| 文件 | 变更摘要 |
|---|---|
| `apps/api/src/merchant/merchant.controller.ts` | 新增 `GET/PATCH /merchant/profile` 路由，复用 SessionGuard 与 MerchantService |
| `apps/api/src/merchant/merchant.service.ts` | 新增 `getProfile()` / `updateProfile()`（withTenant + RLS）；校正 `modules()` 过时标记 |
| `apps/web/src/components/merchant-shell.tsx` | 基础设置分组接入 3 个可用入口（设置总览/商户资料/店铺设置/账户信息），保留锁定项 |
| `apps/web/src/lib/auth-api.ts` | 新增 `MerchantProfileView` 类型与 `getProfile()` / `updateProfile()` 客户端函数 |

已跟踪 diff 规模：**4 files changed, 138 insertions(+), 8 deletions(-)**。

---

## 3. 新增文件清单

**代码与测试：**
- `apps/api/src/merchant/merchant.dto.ts` — `UpdateProfileDto`（DTO 校验）+ `MerchantProfileView`
- `apps/api/src/merchant/merchant.service.test.ts` — 15 项测试（DTO 校验 / DB 失败 / 真实 DB 集成）
- `apps/web/src/lib/profile-form.ts` — 纯表单校验与 API 错误映射
- `apps/web/src/lib/profile-form.test.ts` — 7 项前端单测
- `apps/web/src/lib/auth-api.test.ts` — 3 项 profile API 客户端测试（含"绝不发送 tenant_id"验证）
- `apps/web/src/app/dashboard/settings/page.tsx` — 设置总览入口页
- `apps/web/src/app/dashboard/settings/profile/page.tsx` — B4-A 商户资料编辑页
- `apps/web/src/app/dashboard/settings/account/page.tsx` — B4-C 账户信息只读页

**浏览器验收证据（未跟踪，本地保留）：**
- `screenshots/b4/browser-evidence.log`、`api-server.log`、`web-server.log`
- `screenshots/b4/01-profile-view.png` ~ `07-merchant-b-isolation.png`（7 张截图）

---

## 4. B4-A 完成情况（商户资料编辑）

**后端：**
- `GET /api/v1/merchant/profile` — 在 `withTenant(this.pool, { tenantId, userId })` 的 RLS 上下文读取当前租户 `merchant_profile`，返回 `tenant_id / display_name / contact_email / updated_at`。
- `PATCH /api/v1/merchant/profile` — 仅接受 `displayName`（1–120 非空白，服务端 trim）与 `contactEmail`（合法邮箱、≤254、可传 null 清空）；PATCH 语义未提交字段保留原值；`updated_at` 由服务端 `now()` 刷新，经 `RETURNING` 返回库中最新行。
- 安全：SessionGuard 认证；tenant 仅来自 `req.auth`，**不接受客户端 `tenant_id` / `merchant_profile_id`**；全局 ValidationPipe `whitelist + forbidNonWhitelisted` 拒绝任何未授权字段；RLS `USING/WITH CHECK (tenant_id = gcos_tenant_id())` 保证跨租户不可读写；无 profile 时 fail-closed（404）。
- `contact_email` 明确为**业务联系邮箱**，非登录邮箱；页面与接口均不提供登录邮箱修改入口。

**前端：**
- `/dashboard/settings/profile` 从真实 API 加载；编辑/取消/保存；加载中、保存中、成功提示、API 错误提示、字段级校验提示齐备；保存后以服务端返回数据更新界面；刷新保持。沿用 B1 设计体系（Card / Badge / 表单控件 / ui-notice），兼容明暗主题。
- 未使用 Mock，无本地"假保存"。

---

## 5. B4-B 完成情况（基础设置入口整合）

- `MerchantShell` 的"基础设置"分组现含 **4 个可用入口**：**设置总览**（`/dashboard/settings`）、**商户资料**（`/dashboard/settings/profile`）、**店铺设置**（`/dashboard/store`）、**账户信息**（`/dashboard/settings/account`）；未开放的"团队成员"仍保持锁定态。
- 新增设置总览页（`/dashboard/settings`）作为聚合容器，其页面正文列出 **3 个子入口卡片**：商户资料、店铺设置、账户信息。
- **数量关系澄清（4 vs 3）：** 上述"4 个可用入口"是侧边栏"基础设置"分组的可见项总数，含 1 个聚合性的**设置总览**入口；本报告第 12 节及浏览器验收日志所述的"3 个链接 / 3 entries"特指**三个子入口**（商户资料、店铺设置、账户信息）的文字与 href 断言，**设置总览作为聚合容器不计入这 3 个链接**。二者数字不同但描述一致：`4 = 1 个设置总览 + 3 个子入口`。浏览器验收脚本第 120/122 行断言的三个 href 为 `/dashboard/settings/profile`、`/dashboard/store`、`/dashboard/settings/account`，均不含 `/dashboard/settings`，与日志 `settings index lists 3 entries` / `sidebar has 3 settings links` 完全对应。
- **未**新增 Store 字段、未改 Store CRUD/发布/Slug 语义、未重复实现 Store API、未引入新导航框架或 UI 依赖。浏览器验收第 7 项确认 `/dashboard/store` 现有表单完好。

---

## 6. B4-C 完成情况（账户信息只读展示）

- `/dashboard/settings/account` 仅使用 `/auth/me` 数据，展示：登录邮箱（`app_user.email`）、角色（`MERCHANT_OWNER`）、账户 ID、租户内部名称（`tenant.name`）、商户展示名称（`merchant_profile.display_name`）、租户 ID。
- 页面明确说明账户邮箱与业务联系邮箱、展示名称、店铺名称的区别（对齐 B4-D 语义）。
- **只读**：整页无改邮箱、改密码、找回/重置、MFA、会话列表、远程注销、设备管理、删除、团队成员、角色权限的任何入口或假交互；"安全设置"区以提示条明确"以上功能均未开放"。浏览器验收第 8 项确认无虚假安全操作。

---

## 7. B4-D 完成情况（现有信息校正）

- **名称语义**：新增页面对三组名称明确标注——`tenant.name`（租户内部名称）、`merchant_profile.display_name`（商户展示名称）、`store.name`（店铺名称）；对两类邮箱标注——`app_user.email`（登录邮箱）、`merchant_profile.contact_email`（业务联系邮箱）。未合并字段、未同步/覆盖历史数据。
- **modules() 过时标记**：原实现将 `products / orders / settings` 全部标为 `implemented: false`，与已交付事实不符。现按实际已交付且可用的模块校正为 8 项 true：`dashboard / products / files / orders / store / profile / account / settings`。未把"仅有占位页面"的模块（店铺装修、域名、分类管理、交付管理、退款、资金、团队成员等，在侧边栏仍为 locked）标为已实现。未改 RBAC/授权语义，未重构整个 Capability Registry。

---

## 8. API 变更说明

| 方法 | 路径 | 变更 | 认证/隔离 |
|---|---|---|---|
| GET | `/api/v1/merchant/profile` | 新增 | SessionGuard；tenant 来自 session；withTenant + RLS |
| PATCH | `/api/v1/merchant/profile` | 新增 | 同上；白名单字段校验；RLS WITH CHECK 防跨租户写 |

无其他 API 变更。`/auth/me`、`/merchant/overview`、Store/Product/Order/File/Platform API 均未改动。

---

## 9. 安全边界与 Tenant 隔离验证

- 服务端授权：`SessionGuard` 从 httpOnly session cookie 解析身份并从 membership 派生 `tenantId`；客户端 body/query/header 的 `tenant_id` 一律不参与授权。
- 客户端测试：前端单测验证 `updateProfile()` 请求体仅含 `displayName/contactEmail`，**不含 `tenant_id/tenantId`**；后端 DTO 测试验证伪造字段被 `forbidNonWhitelisted` 拒绝。
- 真实 DB 集成测试：商户 B 在自身 RLS 上下文查询商户 A 的 profile 返回 0 行；伪造/非成员租户上下文读取与更新均 404 fail-closed；A 的数据未被篡改。
- 浏览器验收：商户 B 页面仅见自身展示名与租户 ID；通过 body 伪造 A 的 `tenant_id` 调用 PATCH 无法切换租户。
- Tenant、RLS、Session、Membership、RBAC 既有安全边界未改变。

---

## 10. 数据库 Migration 未发生的证据

- `git status` 显示 `infrastructure/db/` 下无任何改动；无新增迁移文件（如未创建 `0011_*`）。
- 本轮未执行任何业务 Migration；所有字段复用既有 `merchant_profile.display_name`（TEXT NOT NULL）与 `contact_email`（TEXT）。
- 说明：会话中断期间沙箱重启导致本地 Docker 容器与镜像被清空，为使真实 DB 测试与浏览器验收可继续，本轮**重建了本地开发/测试数据库容器**，并按既有 `0001…0010` 迁移文件在 `gcos_dev`/`gcos_test` 重新建表（17 张表，`merchant_profile` RLS ENABLE+FORCE，`gcos_app` NOSUPERUSER NOBYPASSRLS）。这是对本地测试环境的恢复，**不是新增或修改任何 Migration 文件**，不触及冻结架构。

---

## 11. 自动化测试结果（PASS / FAIL / SKIPPED 明细）

| 检查 | 结果 | 明细 |
|---|---|---|
| Typecheck（全量 `pnpm typecheck`） | **PASS** | 6 个项目全部 typecheck 通过 |
| Lint（全量 `pnpm lint`） | **PASS** | web / api / worker 全部 Done |
| Build（全量 `pnpm build`） | **PASS** | 含 3 个新 settings 路由编译成功 |
| `verify:baseline` | **PASS** | 21 冻结文件 verified OK |
| API 测试（`RUN_DB_TESTS=1`） | **PASS** | 49 passed / 75 skipped / 124 total |
| └ merchant.service.test.ts | **PASS** | 15/15（8 真实 DB 集成 + 7 DTO/DB 失败单测） |
| └ auth / product / store / crypto / health | **PASS** | auth 7、product 4、store 5、crypto 5、health 2 |
| └ S3/ClamAV 相关 | **SKIPPED** | 75 skipped（无 MinIO/ClamAV 门禁，按惯例跳过，不写 PASS） |
| Web 测试 | **PASS** | 71/71（新增 profile-form 7 + auth-api 3） |
| Shared / Contracts / Worker 测试 | **PASS** | 5 / 40 / 1 |
| Format check（全量 `pnpm format:check`） | **FAIL（基线固有）** | 73 文件告警，绝大多数为 B1–B3 历史文件；基线 HEAD 的 `auth-api.ts`/`merchant-shell.tsx` 本就不合规 |
| └ 本轮新增文件 Prettier 单检 | **PASS** | 9 个新增/重写文件全部 "use Prettier code style" |

**关于 format:check 的诚实披露：** 未将 FAIL 写成 PASS。全量 format 失败是本任务开始前的既有状态（已用 `git show HEAD:` 取出基线版本单独跑 Prettier 复现）。本轮仅保证新增文件符合规范，未对两个基线即不合规、且本轮仅少量改动的历史文件做全文件重排。此项如需全绿，应作为独立整理任务另行授权。

`RUN_DB_TESTS=1` 条件下 S3/扫描测试仍按 `RUN_S3_TESTS` / `RUN_SCAN_TESTS` 门禁跳过；未用 Mock 替代真实集成测试后声称通过。

---

## 12. 浏览器验收结果

真实 Chromium（Playwright 1.58.1 + Chromium）+ 真实 API + 真实 Postgres，证据落盘 `screenshots/b4/browser-evidence.log`，7 张截图。**`BROWSER_ALL_OK: YES`，无 console 错误。**

| # | 验收项 | 结果 |
|---|---|---|
| 1 | 登录商户账户并跳转 /dashboard | PASS |
| 2 | 打开商户资料页，读取真实 API 数据 | PASS |
| 3–4 | 修改展示名称与业务联系邮箱 | PASS |
| 5 | 保存成功（真实 PATCH + DB 落库） | PASS |
| 6 | 刷新后数据仍存在 | PASS |
| 7 | 店铺设置原有功能不回归 | PASS |
| 8 | 账户信息只读展示正确、无虚假安全操作 | PASS |
| 9 | 设置入口与侧边栏导航：3 个子入口（商户资料/店铺设置/账户信息）链接齐全 | PASS |
| 10 | 明暗主题切换可用（data-theme 变化） | PASS |
| 11 | 移动端布局（390×844，导航切换存在） | PASS |
| 12 | 双租户隔离：B 仅见自身资料；伪造 tenant 无效 | PASS |

**关于第 9 项"3 链接"与第 5 节"4 入口"的对应（依据真实浏览器证据）：** 验收脚本断言并记录的 `settings index lists 3 entries` 与 `sidebar has 3 settings links`（见 `browser-evidence.log` 第 23–24 行）中的"3"，仅指**三个子入口**——商户资料（`/dashboard/settings/profile`）、店铺设置（`/dashboard/store`）、账户信息（`/dashboard/settings/account`）；设置总览（`/dashboard/settings`）是承载这三个子入口的聚合容器页，不计入"3 链接"断言。因此第 5 节所述侧边栏"4 个可用入口"= 1 个设置总览 + 这 3 个子入口，与本节"3 链接"不矛盾，二者均由真实浏览器证据支撑。

说明：验收脚本对"保存成功"和"持久化"的判定同时检查了 UI 文本与真实 API 返回值（`GET /merchant/profile`），未仅凭截图判断。

---

## 13. 未完成事项与已知问题

1. **format:check 全量 FAIL（基线固有）**：73 文件告警，需独立授权的全仓整理；本轮未处理，已如实披露（第 11 节）。
2. **S3/ClamAV 集成测试 SKIPPED**：环境门禁未开，按惯例跳过；与本轮 B4 功能无关。
3. **账户安全写能力未实现**：改邮箱/密码/MFA/会话/成员/角色等按授权明确不实现，账户页保持只读与"未开放"提示。
4. **经营偏好、Logo 上传等**：按授权不在本轮范围，未实现、未建 Migration、未预建入口。
5. **三处名称/两类邮箱无历史数据同步**：本轮仅做语义标注与独立编辑，未收敛存量（符合"不自动覆盖历史数据"要求）。

---

## 14. 冻结文件核验结果

`pnpm verify:baseline` → **PASS: 21 baseline files verified OK**。M0 基线清单、PRD v2.2（DOCX + MD）、M1-A.2 相关冻结文件均未修改；`git status` 中无 `01_PRD/`、`infrastructure/db/`、`GCOS_M0_BASELINE_MANIFEST.md` 等冻结项。

---

## 15. Git 最终状态

- HEAD：`ffc48f0905ced8001c3a7ef59ed1fc339a0b348d`（与开发前一致，未变）。
- Tag：9 个，均未变；HEAD 仍指向 `v0.5.4-mvp042a-b3-product-efficiency`。
- staged：空。remote：空。
- 已跟踪修改：4 个代码文件（第 2 节）；新增文件 8 个代码/测试 + B4 证据目录（第 3 节），均为**未跟踪**。
- 无 Commit、无 Tag 创建/移动、无 Push。

---

## 16. 未跟踪文件与 Incident 证据保留情况

开发前存在的 11 项未跟踪证据在开发后**全部原样保留**，未被清理、覆盖或删除：

- `GCOS_MVP042A_B3_READINESS.md`
- `GCOS_MVP042A_B4_READINESS.md`（本轮严格只读遵循，未覆盖）
- `GCOS_OLD_UI_FORENSIC_REPORT.md`
- `archive/incident/B3_BASELINE_ANOMALY_20261123/`（含 `GCOS_MVP042A_B2_B2_DELIVERY_REPORT_OVERWRITTEN.md` 与 `INCIDENT_REPORT.md`）
- `docs/GCOS_MVP042A_B2_B2_READINESS.md`
- `docs/GCOS_MVP042A_B2_IMPLEMENTATION_PLAN.md`
- `docs/GCOS_UI_MIGRATION_MATRIX.md`
- `screenshots/GCOS_RELEASE_ACCEPTANCE_POLICY.html`
- `screenshots/GCOS_RELEASE_ACCEPTANCE_POLICY_REDACTED.html`
- `screenshots/b3/`（B3 验收证据）
- `screenshots/public/`（公开页截图）

本轮新增未跟踪项：`apps/api/src/merchant/merchant.dto.ts`、`merchant.service.test.ts`、`apps/web/src/lib/auth-api.test.ts`、`profile-form.ts`、`profile-form.test.ts`、`apps/web/src/app/dashboard/settings/`、`screenshots/b4/`，以及本报告 `docs/GCOS_MVP042A_B4_DELIVERY_REPORT.md`。

---

## 17. 明确声明

- **未 Commit**
- **未创建或移动 Tag**
- **未 Push**
- **未执行 Git Reset / Clean / 强制覆盖**
- **未修改任何历史报告、Incident 证据或冻结文件**
- **未发生数据库 Migration（业务 schema 零变更）**

本轮交付保留在本地工作区，等待创始人验收。

---

*报告结束。B4-A / B4-B / B4-C / B4-D 均按授权范围完成，自动化测试与真实浏览器验收通过（format:check 基线固有 FAIL 已如实披露）。*
