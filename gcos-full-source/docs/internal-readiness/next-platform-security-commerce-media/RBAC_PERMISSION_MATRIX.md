# RBAC_PERMISSION_MATRIX — 平台权限矩阵与六处一致性核对（任务书 §11）

- 任务：GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001
- 作者：security-lead
- 权限事实源：PostgreSQL 函数 `public.gcos_platform_role_permissions(public.platform_role_name) RETURNS TEXT[]`
  - 基线 `infrastructure/db/0057_phase_unified_platform_permission_restore.sql:44-67`
  - 追加 `infrastructure/db/0062_phase_platform_ops_permissions.sql:45-83`
  - 追加 `infrastructure/db/0065_phase_platform_media_read_permission.sql:47-90`
- 读法：`✔` = 角色拥有该权限位；`✘` = 不拥有。所有结论均以仓库真实 SQL/源码行号为准，未做推断。

## 1. 本轮新增的 5 个权限位

| # | 权限位 | 引入 Migration | 语义 | 谁能写 |
| --- | --- | --- | --- | --- |
| 1 | `platform:ops:outbox:read` | 0062 | Outbox 健康/积压/条目详情只读 | — |
| 2 | `platform:ops:outbox:manage` | 0062 | Outbox 手动触发扫描、死信重放 | OWNER/ADMIN/SRE |
| 3 | `platform:ops:sla:read` | 0062 | SLA 规则/汇总/Worker 健康/实例只读 | — |
| 4 | `platform:ops:sla:manage` | 0062 | SLA 规则版本创建/启停、Worker 触发、实例创建/暂停/恢复/完成 | OWNER/ADMIN/SRE |
| 5 | `platform:ops:media:read` | 0065 | 平台跨租户 Media 只读监控（**只读**，不引入写位） | — |

设计要点（来自 0062 头部 `:11-22`）：Outbox/SLA 属基础设施运维，**不得**复用退款裁决位 `platform:refund:decide`；0065 头部 `:10-15` 明确平台 Media 保持只读、写入永远留在商户作用域。

## 2. 五角色 × 五权限位矩阵（权威 = DB 函数）

| 权限位 | PLATFORM_OWNER | PLATFORM_ADMIN | PLATFORM_SUPPORT | PLATFORM_VIEWER | PLATFORM_SRE | 证据行 |
| --- | --- | --- | --- | --- | --- | --- |
| `platform:ops:outbox:read` | ✔ | ✔ | ✔ | ✘ | ✔ | 0065:58,68,76,83-85 |
| `platform:ops:outbox:manage` | ✔ | ✔ | ✘ | ✘ | ✔ | 0065:58,68,85 |
| `platform:ops:sla:read` | ✔ | ✔ | ✔ | ✘ | ✔ | 0065:59,69,76,86 |
| `platform:ops:sla:manage` | ✔ | ✔ | ✘ | ✘ | ✔ | 0065:59,69,86 |
| `platform:ops:media:read` | ✔ | ✔ | ✔ | ✔ | ✔ | 0065:60,70,77,82,87 |

- `PLATFORM_SUPPORT` 只拿两个 `:read` 位（0062:72、0065:76-77），不拿任何 `:manage`。PASS。
- `PLATFORM_VIEWER` 只多拿 `platform:ops:media:read`（0065:82）；在 0062 阶段为 7 位不变（0062:73-76）。PASS。
- `PLATFORM_SRE` 拿到 4 个 ops 位（0062:79-80、0065:85-87）；SRE 原本即拥有 `platform:role:manage`（0057:67）。PASS（但见 §5 风险 R-2）。
- 未知角色/NULL → `ELSE ARRAY[]::TEXT[]`（0065:88），fail-closed。PASS。

### 2.1 角色权限总数演进（逐 Migration）

| 角色 | 0057 基线 | 0062 后 | 0065 后 | 证据 |
| --- | --- | --- | --- | --- |
| PLATFORM_OWNER | 16 | 20 | 21 | 0057:44-49；0062:17,49-57；0065:18,51-60 |
| PLATFORM_ADMIN | 15 | 19 | 20 | 0057:51-56；0062:18,58-66；0065:19,61-70 |
| PLATFORM_SUPPORT | 10 | 12 | 13 | 0057:58-61；0062:19,67-72；0065:20,71-77 |
| PLATFORM_VIEWER | 7 | 7 | 8 | 0057:63-65；0062:20；0065:21,78-82 |
| PLATFORM_SRE | 2 | 6 | 7 | 0057:67；0062:21,77-80；0065:22,83-87 |

注：**db-lead 已在隔离 PG16 实测终态 21/20/13/8/7**（`PLATFORM_DB_TRUST_BOUNDARY_EVIDENCE.md` §8「0065 权限矩阵实测」：`platform:ops:media:read` 五角色全有、无任何 media 写位；日志 `evidence/db/PLATFORM_TRUST_BOUNDARY_RAW.log`）。本文件的矩阵与 SQL 行号与该实测一致。

## 3. 六处一致性核对（逐处 文件:行号）

| # | 位置 | 应表达的事实 | 实际证据 | 结论 |
| --- | --- | --- | --- | --- |
| 1 | DB 函数 `gcos_platform_role_permissions` | 5 位 × 5 角色 | `0057:44-67` + `0062:45-83` + `0065:47-90`，三者均为 `CREATE OR REPLACE`，函数签名/属性不变（`LANGUAGE sql IMMUTABLE SET search_path = public`，0065:49） | **一致** |
| 2 | Migration 0062 / 0065 | 新增位只追加、不改历史 | 0062 头部 `:12-14` 声明只加 4 位；0065 头部 `:6-8` 声明 0062 不被修改、另追加 1 位；两份 Down 文件存在（`0062_...down.sql`、`0065_...down.sql`） | **一致** |
| 3 | `apps/api/src/ops/ops.constants.ts` | 常量字符串 = DB 权限位 | `:22 OUTBOX_READ='platform:ops:outbox:read'`、`:23 OUTBOX_MUTATE='platform:ops:outbox:manage'`、`:24 SLA_READ='platform:ops:sla:read'`、`:25 SLA_MUTATE='platform:ops:sla:manage'`、`:31 MEDIA_READ='platform:ops:media:read'` | **一致** |
| 3b | 同文件 TS 侧只读投影（复核 13:36 磁盘） | 不得形成与 DB 漂移的第二套事实源 | 原 `PLATFORM_AUTOMATION_ROLE_PERMISSIONS`（曾位于 `:192-215`、缺 `media:read`、零引用）**已被 backend-lead 移除**。现为 `PLATFORM_ROLE_PERMISSIONS`（`ops.constants.ts:134-206`，OWNER 21 / ADMIN 20 / SUPPORT 13 / VIEWER 8，含 `platform:ops:media:read`）与 `PLATFORM_SRE_PERMISSIONS`（`:209-217`，7 位）；注释 `:127-132` 声明只用于展示、授权走 `PlatformGuard`；消费点 `ops.admin.service.ts:39`（展示）、`ops-automation.permissions.test.ts:104-107`（与 0065 SQL 解析比对防漂移） | **一致（R-1 已闭合）** |
| 4 | `apps/web/src/lib/platform-permissions.ts` | 前端只读镜像 5 位 | `:18-22` 五个常量齐全（OUTBOX_READ/OUTBOX_MANAGE/SLA_READ/SLA_MANAGE/MEDIA_READ）；`:4-8` 注明权威永远是服务端 `permissions`，自身不推导 | **一致** |
| 5a | Controller `@RequirePlatform` — Outbox | 读=OUTBOX_READ、写=OUTBOX_MUTATE | `platform-automation.controller.ts:36-37`(health,READ)、`:46-47`(run-once,MUTATE)、`:60-61`(detail,READ)、`:72-73`(replay,MUTATE)；`platform-ops.controller.ts:541,555,577` 同为 OUTBOX_READ/OUTBOX_MUTATE | **一致** |
| 5b | Controller `@RequirePlatform` — SLA | 读=SLA_READ、写=SLA_MUTATE | `platform-automation.controller.ts:100-101,152-153,163-164,181-182,217-218`(READ)；`:111-112,136-137,170-171,198-199,228-229,239-240,250-251`(MUTATE) | **一致** |
| 5c | Controller `@RequirePlatform` — Media（复核 13:21 新增文件） | 应有平台只读路由使用 `platform:ops:media:read` | **media-backend 已落盘 `apps/api/src/media/platform-media.controller.ts`**（10600 B）：`:10 const PLATFORM_MEDIA_PERMISSION = 'platform:ops:media:read'`；`:69-70 @Controller('platform/media') + @UseGuards(PlatformGuard)`；8 条只读路由全部 `@RequirePlatform(PLATFORM_MEDIA_PERMISSION)`：`@Get('overview') :83-84`、`channels :111-112`、`assets :131-132`、`distributions :150-151`、`analytics :170-171`、`growth :199-200`、`leads :223-224`、`attribution :248-249`；注册于 `media.module.ts:6`（import）与 `:34`（controllers 数组）；`ops.constants.ts:31` 常量同值 | **API 侧一致（原 R-3 的 API 缺口已闭合）** |
| 5d | Controller 级 Guard 覆盖 | 平台路由必须挂平台守卫 | `platform-automation.controller.ts:27 @UseGuards(PlatformGuard)`；`platform-ops.controller.ts:49-50 @Controller('platform/ops') + @UseGuards(PlatformGuard)`；`feature-flag.controller.ts:23`；`platform.controller.ts:20`；`unified/incident.controller.ts:38`；`platform-refund.controller.ts:27 @UseGuards(PlatformGuard, CommercialPlatformGuard)`；`platform-operations.controller.ts:25 @UseGuards(CommercialPlatformGuard)`（CommercialPlatformGuard 组合 PlatformGuard，见 `commercial-platform.guard.ts`） | **一致** |
| 6 | 前端入口（真实消费 5 位） | 只在显示层预禁用，不代替服务端 | Outbox：`apps/web/src/app/platform/(console)/outbox/page.tsx:28-29`（READ_BITS/MANAGE_BITS）、`:33`（canManage）；SLA：`apps/web/src/components/platform/SlaAutomation.tsx:11-12,15`；Media：`apps/web/src/lib/platform-permissions.ts:22` 定义 `MEDIA_READ`，`apps/web/src/app/platform/(console)/media/page.tsx:112,116-118` 仍为旧占位；展示位测试 `apps/web/src/__tests__/phaseI-platform-security-media.test.ts:37-41` | Outbox/SLA **一致**；**Media 前端页仍是 11:48 版占位、未接到 13:21 新 API**（页面 `:15-19` 注释仍写「不存在任何平台侧 Media 监控路由」，已经过期）→ 见 R-3′ |

## 4. 五类禁止情形检查结论

> 说明：任务书 §11 的「五类禁止情形」原文未落在本工作区可读文件中（全仓 grep 无该措辞）。以下按本任务的安全语义归纳为五类**最贴近的可检验禁止情形**并给出证据；若任务书原文分类不同，以任务书为准，本表可逐条重映射。

| 编号 | 禁止情形（检查项） | 检查方法 | 结论 | 证据 |
| --- | --- | --- | --- | --- |
| P-1 | **越权复用**：用退款/账务等既有高位去门控 Outbox/SLA/Media 基础设施 | 全量列 `@RequirePlatform` 并比对本次 5 位 | **通过（PASS）**：Outbox/SLA 路由已全部切到 `platform:ops:*`；`LEGACY_OUTBOX_READ/MUTATE` 仅存于 `ops.constants.ts:37-39` 且标记 `@deprecated`，除 `ops-task.permissions.test.ts:86-87` 的断言外零引用 | `platform-automation.controller.ts:37,47,61,73,101,112,137,153,164,171,182,199,218,229,240,251`；`platform-ops.controller.ts:541,555,577` |
| P-2 | **前端隐藏冒充授权**：仅前端按钮禁用而服务端无守卫/无权限位 | 对每个平台 Controller 检查类级 `@UseGuards`，对每个路由检查 `@RequirePlatform` | **通过（PASS）**：所有 `platform/*` 控制器均有类级平台守卫；`platform-automation.controller.ts` 22 条路由逐条带 `@RequirePlatform`；前端 `hasPermission` 缺失时一律返回 false（`platform-permissions.ts:56-61`）且注释明确守卫为最终裁决 | 见 §3 行 5a/5b/5d；`platform-permissions.ts:4-8,56-61,92-93` |
| P-3 | **第二套权限事实源**：在 API/前端硬编码 角色→权限 并绕过 DB 函数 | grep 角色名→权限数组的本地映射 | **通过（PASS，13:36 复核）**：`PlatformGuard` 的 `permissions` 来自 `gcos_platform_resolve_session`（DB 唯一事实源），无硬编码授权；`ops.constants.ts:134-206/209-217` 现在是**只读展示投影**（`:127-132` 注释），`ops.admin.service.ts:39` 仅用于管理界面展示，另有 `ops-automation.permissions.test.ts:104-107` 解析 Migration SQL 断言不漂移。此前 `:192-215` 的 `PLATFORM_AUTOMATION_ROLE_PERMISSIONS`（缺 `media:read`、零引用）已被 backend-lead 删除 | `ops.constants.ts:127-217`；`ops.admin.service.ts:39`；`ops-automation.permissions.test.ts:104-107` |
| P-4 | **商户/租户请求触达平台作用域**：非平台主体可设置双 GUC 或驱动平台上下文代码 | grep `platform_ops_scope` 写入点并回看其调用链的入口守卫 | **不通过（RISK）**：① 结构性根因——`gcos_app` 可自行 `set_config` 伪造双 GUC（详见 D-001）；② 代码级——`apps/api/src/media/media.controller.ts:284-306` 的 `POST /media/distributions/dispatch` 由**商户**会话（类级 `SessionGuard` + 路由 `MerchantRoleGuard` + `@MerchantOwnerOnly` + `RequireMerchantPermission(PUBLISH)`）触发 `worker.runOnce()`，其内部使用 `withPlatformContext`（`media.repository.ts:73-99`、`set_config('app.platform_ops_scope','1',true)` 在 `:84-85`）跨租户执行；响应仅返回聚合计数（`:291-305` 注释声明不暴露他租户 id），但**商户可驱动跨租户平台作业**，属越界触发面。见 R-4 | `media.controller.ts:284-306`；`media.repository.ts:73-99`；`distribution.worker.ts:35-40` |
| P-5 | **权限撤销不生效 / 无位放行 / 未知角色默认放行** | 检查 resolver、ELSE 分支、Guard 比较逻辑 | **通过（PASS）**：`PlatformGuard` 每次请求 `SELECT ... FROM gcos_platform_resolve_session($1)` 取 `permissions` 后 `includes(perm)` 比较（db-lead `RBAC_PERMISSION_MATRIX_REPORT.md` §2）；DB 函数对未知角色返回空数组（0065:88）；前端 `normalizePlatformIdentity` 对非数组 permissions 返回 null 并 fail-closed（`platform-permissions.ts:44-45,120-126`） | 见左列 |

### 4.1 附加观察（非五类，但属同一主题）

- **O-1 CSRF 深度防御缺失（平台侧）**：平台会话走 httpOnly cookie（`common/deployment-environment.ts:50-52` 固定 `httpOnly:true, sameSite:'lax'`），但除 `onboarding.controller.ts:143,168` 外，`platform-automation/platform-ops/feature-flag/platform-refund` 等平台的写路由**未挂 `CsrfGuard`**（grep 只在 buyer/onboarding 命中）。SameSite=lax 会拦截跨站 POST 携带 cookie，属主要缓解；缺的是 token 级深度防御。建议后续统一在平台写路由加 `CsrfGuard`（归 backend-lead）。
- **O-2 `health()` 无上下文查询**：`sla-worker.service.ts` 的 `health()` 直接 `pool.query("SELECT status,count(*) FROM public.ops_sla_instance GROUP BY status")`（无平台 GUC），在 RLS 下对非平台上下文应为 0 行/不可见；属功能口径问题而非越权（fail-closed）。归 backend-lead 复核。

## 5. 残余风险与建议（本文件不改源码）

| 编号 | 风险 | 影响 | 建议 | 归属 |
| --- | --- | --- | --- | --- |
| R-1 | ~~`ops.constants.ts:192-215` 第二套角色矩阵~~ → **已闭合（13:36 复核）**：backend-lead 改为展示投影 `PLATFORM_ROLE_PERMISSIONS`（`:134-206`）+ `PLATFORM_SRE_PERMISSIONS`（`:209-217`），含 `platform:ops:media:read`；并新增 `ops-automation.permissions.test.ts:104-107` 做 DB SQL↔TS 漂移断言 | 无（需保持测试常绿） | 保持该静态测试为必过门禁；若再出现「角色名→权限数组」的新导出，须同时带漂移断言 | backend-lead（维持） |
| R-2 | `PLATFORM_SRE` 持 `platform:role:manage`（0057:67）+ 0062 全部 4 个 ops 位 | 运维角色同时可管角色与运维写操作，权限面偏大 | 由产品/安全确认是否拆分 `ops:*:manage` 仅给 OWNER/ADMIN，或保留 SRE 但要求 Step-up | team-lead 决策 |
| R-3 | ~~`platform:ops:media:read` 无 API 端点消费~~ → **已闭合（13:21 复核）**：`apps/api/src/media/platform-media.controller.ts` 8 条只读路由全部 `@RequirePlatform('platform:ops:media:read')`（`:10,84,112,132,151,171,200,224,249`），类级 `@UseGuards(PlatformGuard)`（`:70`），已注册 `media.module.ts:34` | 无（API 面已闭环） | 保持只读：不得新增 media 写位给平台角色 | media-backend（维持） |
| R-3′ | **前端 media 页仍是旧占位（11:48 版）**：`apps/web/src/app/platform/(console)/media/page.tsx:15-19` 注释与 `:112` 文案仍称「不存在任何平台侧 Media 监控路由」，未调用 13:21 落地的 `/platform/media/*` | 平台操作员在 UI 上看不到已上线的只读监控；页面文案与 API 事实不符（但非授权缺陷，不越权） | 由 frontend-lead 把该页接到 `GET /platform/media/{overview,channels,assets,distributions,analytics,growth,leads,attribution}`，删除过期文案，保留 `MEDIA_READ` 缺失时的 403/拒绝态 | frontend-lead（我不改页面源码） |
| R-4 | 商户路由 `POST /media/distributions/dispatch` 触发跨租户平台上下文 worker | **判定（精确）**：① 调用方 = 持有 `MerchantPermission.PUBLISH` 的**商户 owner**（类级 `SessionGuard` `media.controller.ts:87` + 路由 `@RequireMerchantPermission(PUBLISH)` `:290` + `@MerchantOwnerOnly()` `:291` + `@UseGuards(MerchantRoleGuard)` `:292`），**不是**平台权限位；② 调用后进入 `worker.runOnce()`（`:297`），`claimDue` 以 `withPlatformContext`（`media.repository.ts:84-85` 双 GUC）跨租户领取**所有租户**到期的分发并执行发布/CAS/重试（`distribution.worker.ts` `runOnce`）；③ **响应不泄露他租户数据**：`runOnce` 的 `summary.results` 含 `tenant_id` 等，但控制器只回传聚合计数（`media.controller.ts:299-305`：claimed/succeeded/failed/retry_wait/dead_letter/skipped/errored，`:298` 注释「Aggregate counters only: never expose other tenants' ids」）。**结论：不是数据越权读取，而是权限边界错位 + 可被商户驱动的跨租户副作用/资源消耗**（会消耗他租户队列处理配额、推进他租户分发状态与外部发布）；在真实 Adapter 接入后放大为「商户可促使他租户内容被发布」的副作用风险 | 把 dispatch 路由移到平台位（如 `platform:ops:sla:manage` 同级的 ops 位或新增 `platform:ops:media:manage`，**不**新增给 VIEWER/SUPPORT）；商户侧只保留本租户只读状态；worker 定时器继续后台跑 | backend-lead / team-lead 决策 |
| R-5 | 平台写路由缺 `CsrfGuard`（依赖 SameSite=lax） | 跨站请求伪造受 SameSite 缓解但无第二道防线 | 平台写路由统一加 `CsrfGuard` | backend-lead |

## 6. 结论

- 5 个新权限位在 **DB 函数（0057+0062+0065）/ Migration / `ops.constants.ts` / `platform-permissions.ts` / Controller `@RequirePlatform`（Outbox、SLA、Media 八路由）/ 前端入口** 六个检查面中：**Outbox、SLA、Media 三位的 API 与 DB 面全部一致**（R-1、R-3 经 13:21/13:36 磁盘复核已闭合）；前端仅 media 页仍为旧占位（R-3′，非授权缺陷）。
- 五类禁止情形：P-1/P-2/P-3/P-5 通过；**P-4 不通过**（根因为 D-001 双 GUC 可伪造；代码面为 R-4，需 team-lead/backend-lead 决策）。
- 整体结论：**RBAC 配置面 PASS；平台信任边界（P-4）OPEN，归 D-001 决策**。
