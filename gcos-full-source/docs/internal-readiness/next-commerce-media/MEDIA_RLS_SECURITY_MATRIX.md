# GCOS Media 原生后端模块 — RLS 与安全矩阵

- 适用对象：迁移 0060（15 张表）、`apps/api/src/media/**`、`MediaDistributionWorker`
- 结论：14 张租户表全部 `ENABLE + FORCE ROW LEVEL SECURITY`，策略 `<table>_tenant_platform_isolation` 为“租户分支 OR 平台双 GUC 分支”；`media_channel_provider` 为全局只读目录（仅 SELECT 策略，`gcos_app` 仅 SELECT）；`gcos_app` 对任何 Media 表均无 `DELETE` / `TRUNCATE` 权限；追加写表仅 `SELECT, INSERT`。
- 隔离验证：team-lead 在隔离 PG16 上运行 `scripts/media_0060_db_verify.sh` → **54 PASS / 0 FAIL**（Up / 幂等 / 结构 / 租户隔离 / 平台分支 / fail-closed / 最小权限拒绝 / Down / ReUp）。

---

## 1. 角色、上下文与信任边界

| 主体 | DB 角色 | 会话 GUC | 可访问范围 |
| --- | --- | --- | --- |
| 商家/财务等已登录用户（HTTP API） | `gcos_app`（NOSUPERUSER, NOBYPASSRLS） | `app.tenant_id`、`app.user_id`（`withTenant()` 事务本地 `set_config(..., true)`），**不设置**平台 GUC | 仅 `tenant_id = public.gcos_tenant_id()` 的行 |
| 分发 Worker（`MediaDistributionWorker`） | `gcos_app` | `app.platform_ops_scope='1'` + `app.platform_actor_id='system:media-worker'`（`withPlatformContext()` 事务本地，每个事务单独设置，COMMIT/ROLLBACK 即失效） | 跨租户读取/更新到期的分发及其 attempt/流量写入；不具备 DELETE 权限 |
| 迁移角色（仅部署时） | 拥有者 | — | DDL；表 FORCE RLS 同样约束表所有者（除 BYPASSRLS/超级用户） |
| 未认证请求 | — | — | 在 `SessionGuard` 处被拒绝，不进入服务层 |
| 其他租户的已登录用户 | `gcos_app` | 其自身 `app.tenant_id` | 看不到目标租户任何行 |

**关键点**：`app.tenant_id` 只能由服务端 `withTenant()` 设置；`req.auth.tenantId` 来自冻结的 `SessionGuard`（`app_session` + membership），DTO 用 `forbidNonWhitelisted` 拒绝任何客户端传入的 `tenant_id` / `merchant_id` / `status` / `lease_*` 等字段。平台双 GUC **只在** `withPlatformContext()` 中设置（唯一调用方是 `MediaDistributionWorker` 的 claim / process 事务），普通请求路径永不触碰。

## 2. 策略定义（14 张租户表统一）

策略名：`<table>_tenant_platform_isolation`，`FOR ALL`（USING 与 WITH CHECK 相同）：

```sql
(tenant_id = public.gcos_tenant_id())
OR (current_setting('app.platform_ops_scope', true) = '1'
    AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
```

- 租户分支：`public.gcos_tenant_id()` 在未设置 `app.tenant_id` 时返回 NULL → 谓词为 NULL（false）→ **fail-closed**：无租户上下文时 SELECT 返回 0 行、INSERT/UPDATE 被策略拒绝。
- 平台分支：要求 `app.platform_ops_scope` 恰为 `'1'` **且** `app.platform_actor_id` 非空；仅 scope 或仅 actor 均不放行。两个参数都使用 `set_config(..., true)`（事务本地），连接归还连接池后不残留。
- `WITH CHECK` 与 `USING` 相同：租户上下文不能 INSERT/UPDATE 出 `tenant_id` 不属于自己的行。

`media_channel_provider`：`ENABLE + FORCE RLS`，唯一策略 `media_channel_provider_read_all FOR SELECT USING (true)`（只读全局目录）；`REVOKE ALL ... FROM PUBLIC`；`GRANT SELECT ... TO gcos_app`。种子在 ENABLE/FORCE RLS 之前由迁移角色写入，迁移角色无需 INSERT 策略；`gcos_app` 无法写入、修改或删除 provider 目录。

## 3. 表级权限矩阵

| 表 | RLS | SELECT | INSERT | UPDATE | DELETE | TRUNCATE |
| --- | --- | --- | --- | --- | --- | --- |
| `media_channel_provider` | FORCE，SELECT-only 策略 | gcos_app（所有租户可读，目录非租户数据） | — | — | — | — |
| `media_channel_account` | FORCE，租户/平台隔离 | ✓ | ✓ | ✓（软删 `deleted_at`） | ✗（已显式 REVOKE） | ✗ |
| `media_asset` | FORCE，租户/平台隔离 | ✓ | ✓ | ✓（软删 `deleted_at`） | ✗ | ✗ |
| `media_asset_version` | FORCE，租户/平台隔离 | ✓ | ✓ | ✓ | ✗ | ✗ |
| `media_campaign` | FORCE，租户/平台隔离 | ✓ | ✓ | ✓ | ✗ | ✗ |
| `media_tracking_link` | FORCE，租户/平台隔离 | ✓ | ✓ | ✓ | ✗ | ✗ |
| `media_distribution` | FORCE，租户/平台隔离 | ✓ | ✓ | ✓（状态机/租约） | ✗ | ✗ |
| `media_distribution_attempt` | FORCE，租户/平台隔离 | ✓ | ✓ | ✓（关闭尝试状态） | ✗ | ✗ |
| `media_traffic_event`（追加写） | FORCE，租户/平台隔离 | ✓ | ✓ | **✗** | ✗ | ✗ |
| `media_analytics_daily` | FORCE，租户/平台隔离 | ✓ | ✓ | ✓（幂等 upsert） | ✗ | ✗ |
| `media_growth_insight` | FORCE，租户/平台隔离 | ✓ | ✓ | ✓（状态/重算刷新） | ✗ | ✗ |
| `media_lead` | FORCE，租户/平台隔离 | ✓ | ✓ | ✓（软删 `deleted_at`） | ✗ | ✗ |
| `media_lead_activity`（追加写） | FORCE，租户/平台隔离 | ✓ | ✓ | **✗** | ✗ | ✗ |
| `media_attribution_touch`（追加写） | FORCE，租户/平台隔离 | ✓ | ✓ | **✗** | ✗ | ✗ |
| `media_order_attribution` | FORCE，租户/平台隔离 | ✓ | ✓ | ✓（重算 upsert） | ✗ | ✗ |

- `PUBLIC` 在 15 张表上均 `REVOKE ALL`；末尾另有防御性 `REVOKE DELETE, TRUNCATE ... FROM gcos_app`。
- 追加写表由 DB 权限强制“只增不改不删”：即使应用层出现缺陷尝试 `UPDATE media_lead_activity` 也会被 PostgreSQL 以权限错误拒绝。
- 应用层软删除（`deleted_at`）替代物理 DELETE；物理清理属于未来的平台留存任务，不是 `gcos_app` 能力。

## 4. 威胁场景与实测/测试结论

| # | 场景 | 预期与实现 | 证据 |
| --- | --- | --- | --- |
| 1 | 租户 A 读取租户 B 的渠道/资产/分发/线索/活动/洞察/归因 id | RLS 使该行在 A 事务内不可见 → 服务层 `rowCount=0` → 404 `MEDIA_NOT_FOUND`（不泄露存在性） | 隔离 PG16 验证；服务层所有按 id 查询均带 `tenant_id = $1` 且运行于 `withTenant` |
| 2 | 租户 A 更新/删除/重试/取消/审核 B 的资源 | UPDATE 带 `tenant_id` 条件且受 RLS WITH CHECK 约束 → 0 行 → 404 | 同上 |
| 3 | 客户端在 body/query 注入 `tenant_id`、`merchant_id`、`status`、`attempt_count`、`lease_owner` 等 | 全局 ValidationPipe `forbidNonWhitelisted` → 400；服务端从不读取这些字段 | `media.dto.test.ts`（17 用例，含伪造字段拒绝） |
| 4 | 客户端在路径传非 ULID 或 SQL 片段 | `isValidMediaId` 预校验 → 400；全部 SQL 使用参数化查询；LIKE 搜索词经 `escapeLikePattern` 转义 `\ % _` | `media.logic.test.ts`、`media.dto.test.ts` |
| 5 | 无租户上下文访问（连接池漏设 GUC） | `gcos_tenant_id()` 为 NULL → 0 行 / 写入被拒（fail-closed） | 隔离 PG16 验证 |
| 6 | 仅设置 `app.platform_ops_scope='1'` 未设置 actor 或 actor 为空串 | 平台分支不成立 → 等价无上下文 | 隔离 PG16 验证（双 GUC 缺一不可） |
| 7 | 普通请求尝试设置平台 GUC | 请求路径没有任何代码设置 `app.platform_ops_scope`；`withTenant` 只设 `app.tenant_id` / `app.user_id` | 代码审查：`grep platform_ops_scope apps/api/src/media` 仅命中 `media.repository.ts:withPlatformContext`、`distribution.worker.ts` 调用及注释 |
| 8 | Worker 崩溃或异常 | 每个分发独立事务；失败 `ROLLBACK`，行保持 `PROCESSING` + 原租约，60s 后由 lease 过期条件重新 claim，旧 attempt 标 `TIMEOUT/LEASE_EXPIRED`，不会出现半写状态 | `distribution.worker.test.ts`（回滚用例：commits=1, rollbacks=1，无状态写入） |
| 9 | Worker 租约丢失后旧 worker 仍尝试写入 | 成功回写带 `status='PROCESSING' AND lease_owner = $worker` 条件；`rowCount=0` → SKIPPED 且不写流量 | `distribution.worker.test.ts`（lease guard 用例） |
| 10 | 租户 A 通过 dispatch 触发 worker 看到 B 的数据 | `POST distributions/dispatch` 只返回聚合计数（claimed/succeeded/failed/...），不返回任何 distribution id；仅 Owner + `PUBLISH` 可调用 | `media.controller.ts:284-307` |
| 11 | 同租户幂等键被复用于不同请求 | 指纹不一致 → 409 `MEDIA_IDEMPOTENCY_CONFLICT`；跨租户同键互不影响（唯一键为 `(tenant_id, idempotency_key)`） | `media-distributions.service.ts`；DTO 测试 |
| 12 | 批量分发中混入他租户/不存在 id | 逐项校验，该项返回 error，其他项照常；不泄露他租户信息 | `createBatch` 逐项结果 `created / replayed / error` |
| 13 | 线索联系方式在未同意时被保存或泄露 | 应用层 `normalizeLeadContact` 丢弃非 CONSENTED 的 contact/consent_source；DB CHECK `media_lead_consent_contact_chk` 二次强制；列表始终脱敏；详情仅 CONSENTED 返回完整值 | `media-leads.logic.test.ts`（20 用例） |
| 14 | 未过扫/被感染资产被发布 | 入队时 422 `MEDIA_SCAN_NOT_CLEAN`；worker 适配器调用前再次预检（防止入队后新版本未过扫）→ `ASSET_NOT_CLEAN`（非重试） | `distribution.logic.test.ts`、`distribution.worker.test.ts`（预检 6 用例，适配器不被调用） |
| 15 | 通过未知/真实 provider 伪造发布成功 | `ChannelAdapterRegistry` 仅对 `mock_*` 返回 Mock 适配器；其他 → `PROVIDER_UNSUPPORTED` fail-closed；provider 目录仅 3 个 `mock_*` 种子 | `mock-channel.adapter.test.ts`、worker 预检用例 |
| 16 | Mock 数据被误当作真实平台数据 | 流量事件 `source_type='MOCK_ADAPTER'` + `metadata.mock=true/simulated=true`；分发 `result` 带 `mock:true`；`platform_post_ref` 以 `mockpost_` 开头；分析接口 `by_source` 按来源分列 | `distribution.worker.test.ts`、`mock-channel.adapter.test.ts` |
| 17 | 错误响应泄露 SQL/堆栈/表名 | 未知异常统一 500 `INTERNAL_ERROR`（"Internal server error"）；已知 DB 约束错误经 `translateDbError` 映射为 400/409 业务码 | `media.errors.test.ts`（未知错误不泄露原文用例） |
| 18 | 响应被中间缓存 | 类级 `MediaNoStoreInterceptor` 为全部 Media 响应设置 `Cache-Control: no-store` | `media-no-store.interceptor.ts`、控制器 `@UseInterceptors` |
| 19 | 订单金额被客户端篡改 | 归因计算 DTO 不接受金额；收入只取 `customer_order.amount_minor`（本租户 `paid` 订单） | `media-attribution.models.ts`、`media-attribution.service.ts`；`media-attribution.models.test.ts` 收入守恒用例 |
| 20 | 非本租户的 `customer_order` 被归因 | 订单查询在租户 RLS 事务内 `WHERE tenant_id=$1 AND order_no=$2` → 不可见 → 404 | `media-attribution.service.ts` |

## 5. 数据最小化与保留

- 线索：仅 `CONSENTED` 才存 `contact_email/contact_phone/consent_source/consent_at`；详情完整展示以同意状态为门（冻结权限矩阵无 `lead:contact:read`，不以角色绕过同意）；`retention_until` 默认 `NULL`，仅部署设置 `MEDIA_LEAD_RETENTION_DAYS` 时计算；当前无自动清理任务（待业务决策）。
- 流量事件：`visitor_ref` 对 mock 流量为 `mock_visitor_<distributionId>`（非真实访客标识）；`metadata` 不含 IP/UA；`shortRef` 仅用于日志脱敏工具。
- 追踪链接：只保存 UTM 与相对 `destination_path`，不开放任意外部跳转；路径禁止 `//`、`..`、scheme。
- 分发 `caption` 上限 2200 字符；所有自由文本列在 DTO 层有长度约束。

## 6. 残余风险与边界（如实声明）

1. **平台双 GUC 是信任边界**：任何能以 `gcos_app` 身份执行任意 SQL 并能调用 `set_config('app.platform_ops_scope','1',true)` + 非空 `app.platform_actor_id` 的代码都可跨租户读取。缓解：该模式仅出现在 `withPlatformContext()`，只被 `MediaDistributionWorker` 调用；不向 HTTP 层暴露任何可设置该 GUC 的入口。若未来引入更多平台 worker，建议在 DB 侧为该 GUC 增加独立角色/函数封装。
2. **无速率限制器**：`MEDIA_RATE_LIMITED` 仅保留在错误词汇中，当前无端点限流；`POST distributions/dispatch` 仅 Owner 可用且单次最多处理 50 条。
3. **联系方式未做列级加密**：依赖 RLS + 同意门 + 脱敏；静态加密依赖部署层磁盘/备份加密。
4. **无独立安全审计日志表**：关键写操作有业务痕迹（`media_distribution_attempt`、`media_lead_activity`、`media_growth_insight.action_note`）与应用请求日志 `request_id`，但未新增通用审计表。
5. **Worker 跨租户批量领取**：`CLAIM_SQL` 不带租户过滤是有意设计（全局队列），其输出只进入 worker 内部处理，不直接回传 HTTP 调用方（dispatch 只回聚合计数）。
