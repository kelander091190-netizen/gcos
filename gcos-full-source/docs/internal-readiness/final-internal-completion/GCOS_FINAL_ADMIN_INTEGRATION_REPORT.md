# GCOS 商户/平台后台 API 对齐最终只读核验报告

- 任务：新总任务工作流 6/12（GCOS 最终内部完成矩阵配套）
- 角色：social-frontend-researcher · 性质：**严格 READ_ONLY**（不改源码/Migration/DB/配置；不做 Git、不写 I 盘、不连生产）
- 唯一权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（bash 用 `E:/...`）；当前 `apps/web/src` 与 `apps/api/src`。
- 输入：`next-platform-completion-commercial-closure/GCOS_MERCHANT_PLATFORM_ADMIN_REPORT.md`（33 页、20/11/2）、`FRONTEND_BACKEND_API_ALIGNMENT.csv`、`docs/dual-admin-acceptance/00_交付索引与判定.md`（"前端 203 端点中 169 条精确匹配"出处）。
- 方法：Python 脚本静态解析 `api-endpoints.ts`（API_PATHS 303 项 / API_OPERATIONS 300 条）+ 57 个 `*.controller.ts` 的 `@Controller`/`@Get|Post|Put|Patch|Delete` 装饰器（405 条唯一路由），按 (method, 规范化 path) 交叉匹配；页面级 Read/Grep 复核；已修 3 页只做回归确认。**未连生产、未跑浏览器 E2E；静态证据≠运行态验收。**

---

## 1) "203 前端 API 调用 / 169 精确匹配"复核结论（关键）

**来源与时效**：该数字出自 `docs/dual-admin-acceptance/00_交付索引与判定.md:12`（旧双后台验收）与 `docs/internal-readiness/phase25/PHASE25_API_CONTRACT_ALIGNMENT.md:33`（注明"沿用、未逐条重跑"），是**历史快照**，与当前源码规模不符，不能直接沿用。

当前源码重新核验结果（脚本逐项解析，非引用历史数字）：

| 指标 | 当前真实值 | 证据 |
|---|---|---|
| API_PATHS 端点常量 | **303**（post 151 / get 132 / patch 15 / delete 4 / put 1） | `apps/web/src/lib/api-endpoints.ts:18-403` |
| API_OPERATIONS 声明操作 | **300**（POST 151 / GET 129 / PATCH 15 / DELETE 4 / PUT 1） | `api-endpoints.ts:405+` |
| 后端 controller 文件 | **57** | `find apps/api/src -name '*.controller.ts'` |
| 后端唯一路由 (method,path) | **405**（POST 197 / GET 182 / PATCH 20 / DELETE 5 / PUT 1） | 装饰器解析，逐 `@Controller` 归属（避免注释/多控制器误判） |
| **声明操作精确匹配后端** | **300 / 300 = 100%** | 脚本：API_OPERATIONS 每条在后端路由集合命中 |
| **生产页面实际调用的不同端点** | **144**，其中 **144 / 144 精确匹配后端（0 不匹配）** | 140 个 `API_PATHS.*` 引用 + 4 个字面 `apiXxx()` 路径；排除测试文件与 `api-endpoints.ts` |
| 后端路由未被 web 调用 | **261 / 405** | 多为平台/内部/公开端点与测试/迁移专用路由，属正常覆盖差 |

> 分类口径修正：旧 CSV（`FRONTEND_BACKEND_API_ALIGNMENT.csv`，423 数据行：OK_STATIC 275 / BACKEND_UNUSED_BY_WEB 130 / FRONTEND_ONLY 16 / ERROR_CODE_REVIEW 2）中的 16 条 `FRONTEND_ONLY`（如 `/merchant/reports/overview`、`/merchant/onboarding/*`）是**当时脚本把注释里的 `@Controller` 误当真实前缀**造成的假阴性。本轮用"剥离注释 + 按行跟踪最近 `@Controller` 前缀"的稳健解析复核：这些端点后端均存在，**不存在真实缺失**。例：`/merchant/reports/overview` → `apps/api/src/reporting/reporting.controller.ts:40`；`/merchant/tenant-lifecycle/*` → `apps/api/src/unified/tenant-lifecycle.controller.ts:26,29,68,96`；`/platform/account-lifecycle/*/legal-hold` → `apps/api/src/identity/account-lifecycle.controller.ts:161,166,190`。

---

## 2) 逐项分类（按任务书要求）

| 分类 | 数量 | 代表项 / 证据 | 结论 |
|---|---|---|---|
| **精确匹配（DONE）** | 生产实际调用 144/144；声明 300/300 | `API_PATHS.merchant.merchant_team_members_userId_role_patch` → `merchant/merchant-team.controller.ts:28-120`；`API_PATHS.ops.feature_flags_*` → `ops/feature-flag.controller.ts:41,72,101,115,130` | 静态路由对齐 100%；运行态以 QA 实测为准 |
| **旧路径** | 0（真实）；16（旧 CSV 假阴性，已澄清） | 旧 CSV `FRONTEND_ONLY` 16 项逐条复核全部有后端；前端 `api-endpoints` 无真实旧地址（全仓无 axios/硬编码外部 API，见前端部署审计 §2.1） | 无需改路径 |
| **后端有、前端未接** | 261 后端路由未被 web 调用 | `identity/identity-lifecycle.controller.ts:194,197`（主体/对象生命周期）；`ops/platform-ops.controller.ts:595,609,633`（用户 status/role）；`merchant-ops.controller.ts:296`（通知已读）；`files/file.controller.ts:26,36,64`（upload-intent/confirm/rescan） | 见 §5「可内部完成的真实缺口」；并非全部应接（含平台内部/公开端点） |
| **DTO 不一致** | 未发现静态阻断项；2 项需运行态复核 | CSV `ERROR_CODE_REVIEW`：前后端统一信封 `{ok,error:{code,message,request_id,retryable}}` 静态一致（`lib/api-client.ts:19-27,123-151` vs `packages/shared/src/response.ts:77-89`、`apps/api/src/common/all-exceptions.filter.ts`）；权限码 `platform.guard.ts:69,84,95` 与 `lib/platform-permissions.ts:63-77` 一致 | 标 `ERROR_CODE_REVIEW`：运行时一致性需 HTTP E2E，本轮不宣称通过 |
| **API 不存在** | 0（生产调用层面） | 3 页曾疑似的 `/merchant/tenant-lifecycle/*` 实为 unified controller 正确路径；生产 144 调用全部命中 | 无真实缺失端点 |
| **已废弃 / 不再需要** | 配置层 6 处（不可见） | `lib/admin-pages.ts:96,123,132,164,169`（DP-0481 假争议行、plansPage `$28,400` 月费假统计、financePage 空面板）；`lib/console-pages.ts:92,99`（UNUSED_STATIC_EXAMPLE） | `SimpleTablePageView.tsx:174-178` 真实模式忽略 cfg.rows，故不展示；建议后续授权清理死配置 |
| **权限不一致** | 1 类（UI 呈现层） | 所有 `SimpleTablePageView` 页面（`components/domain/SimpleTablePageView.tsx:207-214`）把 403 落入通用 `ErrorState`，未用 `PermissionDeniedState`；服务端 `PlatformGuard`/`MerchantRoleGuard` 权限位本身一致（`platform.guard.ts:69,84,95`） | 见 §5 缺口 I-3，属前端体验/诚实标注问题，非越权 |
| **需外部 Provider** | 1 类（阻断业务闭环，非 API 对齐） | 退款 submit 固定 `channel:"MOCK"`（`platform/(console)/refunds/page.tsx:50,54`）；Media 渠道 `auth_mode='MOCK'`（`media-channels.service.ts:28,120,195`）；真实资金/送达 `BLOCKED_EXTERNAL`（`GCOS_COMMERCE_RUNTIME_AUDIT.md:40`） | 不属内部可完成；保持 MOCK_ONLY 标注 |

---

## 3) 商户后台 15 页复核（对照输入报告 §1）

逐页结论沿用输入报告 7 IMPLEMENTED / 7 PARTIALLY / 1 NOT_IMPLEMENTED；本轮重新核实文件存在、真实数据源与四态/交互/权限/反馈/分页筛选/移动端，未发现与输入报告矛盾的反向证据。要点：

| 页 | 状态（沿用输入） | 本轮复核要点（文件:行号） |
|---|---|---|
| Dashboard `/dashboard` | IMPLEMENTED | `page.tsx:41,59` useApiList `/orders`/`/products`/`merchant/overview`；`ResourceState`+request_id（`:211`）；响应式 grid（`:41` 起 `sm:`/`xl:`） |
| Store `/dashboard/store` | PARTIALLY | `store/page.tsx:17,50,69` GET/PATCH `/store` 真实；域名/policy 写端点缺失，页面明确 BLOCKED；表单 AsyncButton 反馈有 |
| Products 4 页 | PARTIALLY | `products/page.tsx:19-32`（`version` 列硬编码 `"—"`，:32,96,109）；`[id]/edit/page.tsx:45-46,52,124` POST/PATCH 持久化；表单校验+反馈有；响应式 Y |
| Orders `/dashboard/orders` | IMPLEMENTED | `orders/page.tsx:38,148` useApiList+分页+筛选（`:60-70`）；状态 map `:51` 缺字段默认 "PAID"（见 §5 I-6） |
| Refunds | PARTIALLY | `refunds/page.tsx:14,27-50` ApiTable 真实列表 + 冻结说明；写冻结 422（服务端）；无分页（列表量小） |
| Transactions | IMPLEMENTED | `transactions/page.tsx:1-9` → `TransactionLedgerView` 真实 GET `/merchant/transactions`，桌面表/移动卡双布局 |
| Fulfillment | NOT_IMPLEMENTED | `fulfillment/page.tsx:25,32-33` BLOCKED_MIGRATION_0043；页面诚实展示，不接假时间线 |
| Customers | IMPLEMENTED | `customers/page.tsx:1-5` → `SimpleTablePageView` 真实模式忽略静态 rows（`SimpleTablePageView.tsx:160-178,200`） |
| Reports | IMPLEMENTED | `reports/page.tsx:12,23,35,60` UTC 区间筛选 + `useApiDetail`；2×400 已由任务 #17 修复（本轮回归：路径含 from/to，无反向证据） |
| Settlement | PARTIALLY | `settlement/page.tsx:34,63-78,107` 7 个静态 NOT_VERIFIED 磁贴（占位已声明）；费用规则端点 BLOCKED |
| Website Builder | PARTIALLY | `website/page.tsx:1-20`（`site` 状态四态）；`editor/[pageId]/publish/page.tsx:61-76` 真实 publish/unpublish；`editor/page.tsx:25` 陈旧"待后端"标签（见 §5 I-4） |
| Notifications | PARTIALLY | `notifications/page.tsx:1-5` 只读；后端 `POST /notifications/:id/read`（`merchant-ops.controller.ts:296`）无 UI |
| Tickets（本轮修复，回归确认） | IMPLEMENTED | `tickets/page.tsx:257 行`，建单/详情/回复/重开真实（`API_PATHS` 17 处 + AsyncButton 4 处），`PermissionDeniedState`+resource states 24 处，CSRF+idempotencyKey；回归通过 |
| Team & Permissions | IMPLEMENTED | `settings/team/page.tsx:19-20,54-59,84-85,107` 邀请/重发/取消/改角色/移除，POST/PATCH 持久化，role Badge 展示 |
| Identity / KYB | PARTIALLY | `settings/identity/page.tsx:22,57,61` 只读 KYB status/history；后端 submit/supplement/resubmit（`merchant-kyb.controller.ts:50,69,88`）无 UI |

## 4) 平台后台 18 页复核（对照输入报告 §2）

逐页沿用输入报告 13 IMPLEMENTED / 4 PARTIALLY / 1 NOT_IMPLEMENTED；本轮核实文件存在、真实数据源与交互/反馈/分页筛选/移动端，无反向证据。要点：

| 页 | 状态（沿用输入） | 本轮复核要点（文件:行号） |
|---|---|---|
| Dashboard `/platform` | IMPLEMENTED | `(console)/page.tsx:6-11,52` GET `/platform/dashboard` + ResourceState |
| Merchant Management | IMPLEMENTED | `merchants/page.tsx:31-46` + `[id]/page.tsx:35-42` 暂停/启用 reason+step-up，POST 持久化 |
| Merchant Review（本轮修复，回归确认） | IMPLEMENTED | `merchant-reviews/page.tsx`（320 行，9 处状态/写标记）；GET `/platform/merchant-reviews` + POST decide + step-up；导航项 `navigation.ts:113`；回归通过 |
| KYB Review | PARTIALLY | `identity/cases/page.tsx:1-5` SimpleTable 只读；decision 端点（`platform-identity.controller.ts:83`）无 UI |
| User Management | PARTIALLY | `users/page.tsx:1-5` 只读；`POST /ops/users/:id/{status,role}`（`platform-ops.controller.ts:609,633`）无 UI |
| RBAC | IMPLEMENTED | `roles/page.tsx:1-5` 只读角色/权限矩阵（服务端仅 GET roles） |
| Refund Operations | PARTIALLY | `refunds/page.tsx:27,47-54` 全按钮但 submit `channel:"MOCK"`（MOCK_ONLY 已标） |
| Risk | IMPLEMENTED | `risk/page.tsx:1-5` 无评分不显示"无风险" |
| Dispute | IMPLEMENTED | `disputes/page.tsx:16` + `[id]/page.tsx:50-69` 全状态机动作 + 审计 |
| Ledger | IMPLEMENTED | `ledger/page.tsx:1-5` 账本只读 |
| Audit Logs | IMPLEMENTED | `audit/page.tsx:1-5` + `operations-audit/page.tsx:15` 审计查询 |
| Outbox | IMPLEMENTED | `outbox/page.tsx:50-70,98-108,137` replay reason 必填 + PermissionDeniedState + request_id |
| Feature Flags（本轮修复，回归确认） | IMPLEMENTED | `settings/feature-flags/page.tsx`（430 行，13 处写标记）；乐观锁/MFA step-up/事件/五维评估；回归通过 |
| Platform Settings | IMPLEMENTED | `settings/page.tsx:3,23,78` PUT 需 reason≥3，OWNER only |
| Tickets | PARTIALLY | `tickets/page.tsx:1-5` 列表只读（详情页 `[id]/page.tsx:40-45` 有 6 写按钮） |
| Identity（生命周期） | NOT_IMPLEMENTED | 无前端页面消费 `identity-lifecycle.controller.ts:194,197,32,51,67,128,152` |
| Media Operations | IMPLEMENTED | `media/page.tsx:69` + `lib/platform-media.ts:13-48` 8 子域只读 + 每卡四态 + 审计 |
| SLA / Operations | IMPLEMENTED | `sla/page.tsx` → `components/platform/SlaAutomation.tsx:15-18,26-28`；`ops/tasks/page.tsx:65` + `[id]/page.tsx:126-134` 全写操作 |

**UI 维度覆盖**：加载/空/错误态由 `ResourceState`/`MediaState` 统一提供（含 request_id + retry）；表单验证见 team/tickets/merchant-reviews/feature-flags/settings（reason≥3、idempotencyKey、confirmPassword、expectedVersion）；操作反馈 `AsyncButton`/结果区普遍存在；分页筛选见 orders/outbox/tasks；移动端由 Tailwind `sm:/md:/lg:` 与双布局（TransactionLedgerView）覆盖——逐页标记见 §3/§4 表与输入报告，无系统性缺口。

---

## 5) 可内部完成的真实缺口 & 最小实现文件范围（仅建议，未实施）

| ID | 缺口 | 状态 | 最小实现文件范围（建议） | 依赖/风险 |
|---|---|---|---|---|
| I-1 | 平台 KYB/Identity 决策端点无 UI：`POST /platform/identity/cases/:caseId/decision`（`platform-identity.controller.ts:83`）仅列表 | 可内部完成 | 新增 `apps/web/src/app/platform/(console)/identity/cases/[id]/page.tsx`；复用 `ApiTable`/`AsyncButton`/`PermissionDeniedState`/CSRF；如需导航项改 `config/navigation.ts` | 决策写操作须服务端审计（已有）；reason/step-up 契约对齐 |
| I-2 | 平台用户管理 status/role 写端点无 UI（`platform-ops.controller.ts:609,633`） | 可内部完成 | 改 `apps/web/src/app/platform/(console)/users/page.tsx`（列表加操作列）或新建详情 `[id]/page.tsx`；`AsyncButton` + reason + CSRF | OWNER 权限位；自审批防护由服务端裁决 |
| I-3 | `SimpleTablePageView` 403 落通用 ErrorState，无明确权限拒绝态 | 可内部完成（影响所有 SimpleTable 页） | `apps/web/src/components/domain/SimpleTablePageView.tsx:207-214`：import `PermissionDeniedState`，`isPermissionDenied(error)`（`lib/errors.ts:170`）分支渲染 | 纯 UI 呈现，不改服务端授权 |
| I-4 | `/dashboard/website/editor` 陈旧"待后端"标签（`:25`）与已真实 publish 冲突 | 可内部完成（文案） | `apps/web/src/app/dashboard/website/editor/page.tsx:25` 改文案；不碰 W3 内核 | 仅文案 |
| I-5 | 商户通知已读端点无 UI（`merchant-ops.controller.ts:296`） | 可内部完成 | `apps/web/src/app/dashboard/notifications/page.tsx` 改为带标记的列表 + `AsyncButton` POST `/notifications/:id/read` | 复用 CSRF；写后 reload |
| I-6 | 订单状态缺字段默认 "PAID"（`dashboard/orders/page.tsx:51`） | 可内部完成（诚实标注） | `dashboard/orders/page.tsx:51` 与 `dashboard/page.tsx:54` 统一为 UNKNOWN/待付款中性态 | 与 §3 前端审计风险 1 同源 |
| I-7 | 商户文件上传/重扫端点无 UI（`file.controller.ts:26,36,64`） | 可内部完成 | `apps/web/src/app/dashboard/files/page.tsx` 接入 upload-intent/confirm/rescan；依赖 ClamAV 真实可用性 | ClamAV/MinIO `BLOCKED_EXTERNAL`，接 UI 不等于真实扫描 |
| I-8 | 平台工单列表只读（`tickets/page.tsx` 用 SimpleTable，详情 `[id]/page.tsx` 有 6 写按钮） | 可内部完成 | 给 `platform/(console)/tickets/page.tsx` 加详情跳转入口（无需复制写逻辑）；或保留只读并在 UI 说明"请在详情操作" | 与 I-3 可合并处理 |

## 6) 外部依赖 / 架构决策项（非内部可完成，勿冒充 DONE）

- **退款写链冻结**：`POST /merchant/refunds` 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`（`merchant-operations.controller.ts:39`）；需权威证据链闭合的管理决策，非前端可解。
- **服务履约 BLOCKED_MIGRATION_0043**：`/dashboard/fulfillment` 只能诚实展示 BLOCKED（`fulfillment.controller.ts:19`）；需 Migration 0043 单独授权执行。
- **真实 Provider 资金 / 送达 / OAuth**：退款 submit `channel:"MOCK"`、Media `auth_mode='MOCK'`、投递 sink NOOP（`GCOS_COMMERCE_RUNTIME_AUDIT.md:40`、`GCOS_MEDIA_IMPLEMENTATION_REPORT.md:53,157,210`）→ `BLOCKED_EXTERNAL`，一律不得计为真实成功。
- **PLAN_CATALOG / FEE_RULES / PLATFORM_PROVIDER / PLATFORM_SUBSCRIPTION**：无对应只读端点，界面保持 BLOCKED banner（`lib/capability.ts:198-229`）；需后端契约新增 + operationId 登记。
- **通知偏好持久化/送达**：`PATCH /merchant/notification-preferences` `persisted:false/volatile:true`，unsubscribe 不保证阻止真实发送（`notification-preferences.controller.ts:121,156,186`）→ `BLOCKED_EXTERNAL`。
- **账户生命周期 closure/export**：服务端返回 `NOT_IMPLEMENTED / NO_APPROVED_PERSISTENCE_PATH`（`unified/tenant-lifecycle.controller.ts:20-24,68,96`）；前端页面已如实标注，不属 API 缺失。

---

## 7) 证据覆盖、局限与 UNKNOWN 清单

- 覆盖：静态解析 303 API_PATHS / 300 API_OPERATIONS / 405 后端路由 + 逐项交叉匹配；33 页逐页文件存在与接线标记；3 页修复回归；旧 CSV 423 行分类复核；DTO/权限码静态一致性。
- 局限：①未连生产、未跑 HTTP/浏览器 E2E；②"精确匹配"是 (method, path) 结构匹配，不等同 DTO 字段/响应语义在运行态一致（CSV 2 项 `ERROR_CODE_REVIEW` 需实测）；③脚本按文件静态解析，动态拼装路径（模板字符串）按已声明 operationId 计，覆盖率以静态可核为界；④本轮未做 Git、未写 I 盘、未改任何源码；临时分析脚本已删除。
- UNKNOWN：①各端点在目标环境的实际权限位最终授权（属 DB/安全组证据）；②DTO 字段级运行态一致性（需 HTTP E2E）；③后端未被调用 261 路由中哪些是"应有 UI 但未接"vs"设计上内部/公开端点"（需产品所有权判定）；④本轮修复 3 页的浏览器交互回归（本轮仅静态确认文件/标记，端到端以 QA 为准）。

**结论**：旧"203/169"为历史快照；当前源码静态核验为 **300/300 声明端点精确匹配后端、144/144 生产实际调用精确匹配**，无真实缺失 API、无旧路径残留。剩余问题集中在"后端已实现但前端未接"（8 项可内部完成，最小文件范围已列）与外部依赖/架构决策（退款冻结、0043、真实 Provider、NOOP 投递）。已修 3 页回归静态确认通过。
