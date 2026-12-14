# 02 订阅（Subscription）与事故（Incident）前端架构只读核查

> 性质：**Phase31 启动前只读核查**。本文件不修改任何业务源码、Migration、配置或数据库，不执行 Migration，不切换运行模式，不更新 `I:\GCOS\CURRENT`，不 commit/push。
>
> 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
>
> 基线声明：`HEAD=2c65f7bc41d21551c1d9fe04b79ce10f044dd532`（由 team-lead 给定）。**未确认**：当前工作区根目录无 `.git`（`git status` 返回 `fatal: not a git repository`），因此本报告无法在本地核验该 HEAD；下列所有路径与行号均为对工作区当前文件的只读读取结果。
>
> 核心原则：**API 存在 ≠ 用户闭环完成**。不得因后端有接口即判定订阅/事故管理闭环完成。

---

## 1. 三层结论速览

| 层级 | 订阅 Subscription | 事故 Incident |
|---|---|---|
| **LEVEL_API_EXISTS**（后端接口存在） | **YES** — 6 个 operationId，`merchant/subscription` | **YES** — 4 个 operationId，`platform/ops/incidents` |
| **LEVEL_PAGE_EXISTS**（前端页面/组件存在） | **PARTIAL（名义存在）** — 仅一份孤儿静态配置 `plansPage`，无路由、无引用 | **NO** — 前端全库无任何事故页面/组件/配置 |
| **LEVEL_WIRED_AND_USABLE**（真实接线、持久化、闭环） | **NO** — 无端点、无调用、无写操作、DEMO 静态数据 | **NO** — 无端点、无调用、无页面 |

**本项最终判定：`NOT_READY`。** 后端能力齐备，但前端一层既无路由页面也无 API 适配与调用，用户无法走完任一闭环。

---

## 2. LEVEL_API_EXISTS — 后端接口存在：**YES**

订阅与事故的后端实现位于 `apps/api/src/unified/`，并在 `UnifiedModule` 中注册。

### 2.1 订阅 Subscription

文件：`apps/api/src/unified/subscription.controller.ts`
- L29-32：`@ApiTags('Merchant Subscription')`、`@Controller('merchant/subscription')`、`@UseGuards(SessionGuard)`
- 路由与 operationId：
  - L35-49 `GET /merchant/subscription` → `merchantSubscriptionCurrent`（权限 `READ`）
  - L51-68 `POST /merchant/subscription` → `merchantSubscriptionCreateTrial`（`SETTINGS_MANAGE` + OwnerOnly）
  - L70-87 `POST /merchant/subscription/transitions` → `merchantSubscriptionTransition`
  - L89-105 `GET /merchant/subscription/entitlement` → `merchantSubscriptionEntitlement`
  - L107-120 `POST /merchant/subscription/plan-preview` → `merchantSubscriptionPlanPreview`
  - L122-135 `GET /merchant/subscription/events` → `merchantSubscriptionEvents`
- 关键限定 L23-28：读写分离由商户角色矩阵控制；**无路由收费、开发票、按比例计费或对接支付渠道**；每个响应带 `INTERNAL_SIMULATION` 标记。即后端本身是**模拟/治理脚手架**，并非商业计费闭环。

### 2.2 事故 Incident

文件：`apps/api/src/unified/incident.controller.ts`
- L35-39：`@ApiTags('Platform Incidents')`、`@Controller('platform/ops/incidents')`、`@UseGuards(PlatformGuard)`、`@RequirePlatform('platform:audit:read')`
- 路由与 operationId：
  - L42-50 `GET /platform/ops/incidents` → `platformIncidentList`
  - L52-60 `GET /platform/ops/incidents/:id` → `platformIncidentGet`
  - L62-71 `POST /platform/ops/incidents` → `platformIncidentCreate`
  - L73-89 `POST /platform/ops/incidents/:id/transitions` → `platformIncidentTransition`
- 写权限 L11-25：仅 `PLATFORM_OWNER` / `PLATFORM_ADMIN` 可变更事故状态（显式角色校验）。
- SLA 依据 L27-34：SLA 截止由 append-only 事件日志推导，重启后可重建——后端设计完整。

### 2.3 注册与持久化状态

- `apps/api/src/app.module.ts` L36、L71：导入并挂载 `UnifiedModule`。
- `apps/api/src/unified/unified.module.ts` L41：`controllers: [SubscriptionController, UsageController, IncidentController]`，L43-79 注入 service 与仓储。
- 仓储双适配 L43-71：`SUBSCRIPTION_REPOSITORY` / `INCIDENT_REPOSITORY` 由 `SUBSCRIPTION_PERSISTENCE_MODE` 决定，**默认 `memory`**；`postgres` 分支对应 `apps/api/src/unified/postgres-unified.repository.ts`（L120-128 订阅、L319-321 事故，表 `merchant_subscription` / `ops_incident`，Migration 0044：`infrastructure/db/0044_subscription_usage_and_incident.sql`）。
- 因此：接口存在、领域逻辑存在；**持久化是否真实启用为 "未确认"**（默认内存；Postgres cutover 未授权，见 `phase31/01_PHASE31_STATUS.md` L48-51）。

---

## 3. LEVEL_PAGE_EXISTS — 前端页面/组件

### 3.1 订阅：**PARTIAL（仅名义配置，无实际页面）**

- 唯一前端产物：`apps/web/src/lib/admin-pages.ts` L158-173 的 `plansPage: SimpleTablePage`，标题“套餐订阅”，硬编码行 `Starter / Growth / Scale / Enterprise`（其中 Enterprise 标注“P2 未开放”）、硬编码统计“活跃订阅 96 / 月费收入 $28,400.00”。这是**写死的静态配置**，不是数据获取逻辑。
- **无任何 page.tsx 引用 `plansPage`**：全 `apps/web/src` 检索 `plansPage` 仅命中其定义处（admin-pages.ts:158）。对比其他页均有 `<SimpleTablePageView cfg={...} />` 调用，订阅页没有。
- 导航无入口：`apps/web/src/config/navigation.ts` 的 `merchantNav`（L33-83）与 `platformNav`（L86-129）均无“套餐订阅/订阅管理”条目。营销首页 `app/(marketing)/page.tsx` L329-405 的“套餐”为静态锚点展示，且 L405 明示“定价与套餐权益为演示占位”。
- 事故前端：**NO**。前端全库对 `incident / Incident` 的检索无业务命中（仅 `lib/errors.ts` L208-211 的后端错误码枚举与测试注释中出现）；无页面、无组件、无 `SimpleTablePage` 配置。平台“风险与 SLA”菜单项（navigation.ts L108）指向 `risk/page.tsx`，其内容为静态 `riskPage` 壳，与 `platform/ops/incidents` 无关。

---

## 4. LEVEL_WIRED_AND_USABLE — 真实接线与闭环：**NO**

逐项证据（订阅、事故均不成立）：

1. **前端契约端点表无这两个域**。`apps/web/src/lib/api-endpoints.ts` L1-5 声明“由 03_API_CONTRACT.json 自动生成，前端只允许调用此处声明的路径，不得发明 API”；对该文件检索 `subscription|incident|plan-preview` → **No matches**。`API_OPERATIONS`（L337-611）与 `INTERNAL_OPERATIONS`（L614-619）均无相应端点。
2. **契约源本身未包含**。`docs/frontend-handoff/03_API_CONTRACT.json`（`x-contract-version: GCOS-FRONTEND-HANDOFF-20261209-001`，`x-last-verified-at: 2026-12-09T21:00:00+08:00`）中 `subscription|incident|merchant/subscription|platform/ops/incidents` 出现 **0 次**。推断（非确证）：后端 unified 控制器实现晚于/独立于前端契约冻结，契约与端点表未重新生成。
3. **通用表格组件的真实端点白名单不含订阅/事故**。`apps/web/src/components/domain/SimpleTablePageView.tsx` L12-37 的 `REAL_ENDPOINTS` 无“套餐订阅”键；L46-55 逻辑为：无 spec → 不调用接口、`tableRows = cfg.rows`（静态假数据）；L67-70 在真实模式下显示“此页面尚无经核实的真实后端列表接口，未展示演示数据，也未伪装为已完成”。即**即便把 `plansPage` 接上该组件，也只会显示静态样例或告知未完成**。
4. **无写操作/按钮接线**。`plansPage` 无 cap、无 actions，不存在开通试用、变更套餐、暂停/降级等按钮；事故域连页面都没有，更无创建/分派/状态流转入口。
5. **默认演示模式**。`apps/web/src/lib/api-client.ts` L31-33：`DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE !== 'false'`，未显式关闭即为 true，页面按示例数据呈现（L101-102 “示例数据 · 未连接运行态接口”）。
6. **无鉴权/中间件接线证据**。`apps/web/src/app` 全目录检索 API 调用，仅 `orders`、`dashboard`、`products`、`platform/merchants` 等页使用 `useRealList`，路径均与订阅/事故无关；未发现任何 `merchant/subscription` 或 `platform/ops/incidents` 调用。
7. **闭环不可达**：订阅（试用开通→权益查询→变更→事件审计）与事故（发现→确认→处置→恢复→SLA 升级）的每一步都缺前端入口、请求构造与结果呈现；用户无法从 UI 触发任一后端 operationId。

---

## 5. 缺口清单（启动 Phase31 前需裁决/补齐）

1. **契约与端点表未覆盖 SUB/OPS-INCIDENT**：需重新生成 `03_API_CONTRACT.json` 与 `api-endpoints.ts`，声明 6+4 个 operationId，前端才被允许调用。
2. **订阅页面缺失**：需新建商户侧订阅路由与页面（当前订阅/权益是后台治理视角），并保证非静态、真实读写。
3. **事故页面完全缺失**：需新建平台侧事故列表/详情/状态流转页面，接通 SLA 展示与角色写门。
4. **持久化未启用**：默认 memory，需就 Postgres cutover（Migration 0044）单独授权并验证，否则重启即失、闭环不可信。
5. **后端为 INTERNAL_SIMULATION**：订阅不收费/不开发票；若商业闭环要求计费，属后端范围外缺口，需单列裁决。
6. **决策项对应**：`phase31/00_PHASE31_AUDIT_SYNTHESIS.md` 第 5 节第 2 项——“订阅/事故前端页面：恢复旧 UI 归档，还是按新 UI 体系重写”——**尚未裁决**，本次只读核查不代替该裁决。

---

## 6. 最终判定

- `LEVEL_API_EXISTS` = **YES**（后端 operationId 与路由齐备）
- `LEVEL_PAGE_EXISTS` = **PARTIAL**（订阅仅孤儿静态配置；事故 NO）
- `LEVEL_WIRED_AND_USABLE` = **NO**（无端点、无调用、无持久化启用、无闭环）

**订阅与事故管理前端架构：`NOT_READY`。** 不得记为 PASS/PARTIAL-READY；后端接口存在不构成用户闭环完成的证据。
