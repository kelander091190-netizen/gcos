# MEDIA PERMISSION AND RLS MATRIX

状态：**设计矩阵；代码/策略 NOT_IMPLEMENTED**

## 1. 新增权限位（拟，需追加 Migration 并回归 0057 矩阵）

| 权限位 | 含义 | 拟授予平台角色 | 拟授予商户角色 |
| --- | --- | --- | --- |
| `platform:media:read` | 平台媒体只读治理 | OWNER/ADMIN/SUPPORT/VIEWER | — |
| `platform:media:manage` | 平台强制禁用/风控写 | OWNER/ADMIN | — |
| `media:channel:read/write` | 渠道 | — | 商户 OWNER/ADMIN（read 可含 OPERATOR） |
| `media:asset:read/write` | 资产 | — | 商户 OWNER/ADMIN/OPERATOR |
| `media:campaign:read/write` | 活动 | — | 商户 OWNER/ADMIN/OPERATOR |
| `media:distribution:read/write` | 分发 | — | 商户 OWNER/ADMIN/OPERATOR |
| `media:analytics:read` | 流量分析 | — | 商户 OWNER/ADMIN/OPERATOR/VIEWER |
| `media:growth:read` | 增长建议 | — | 同上 |
| `media:lead:read/write` | 线索/受众 | — | 商户 OWNER/ADMIN（write 需显式授权） |
| `media:attribution:read` | 归因 | — | 商户 OWNER/ADMIN/VIEWER |
| `media:usage:read` | 用量/账单草稿 | — | 商户 OWNER/ADMIN |

> 实施时必须以实际商户角色枚举（`merchant_role` 等既有定义）对齐，禁止在控制器硬编码；平台侧需重新核算 OWNER/ADMIN/SUPPORT/VIEWER/SRE 位数并更新 `ops-task.permissions.test.ts` 同类断言。

## 2. RLS 策略草案（`gcos_app` NOSUPERUSER NOBYPASSRLS）

```sql
-- 租户业务表（示例：media_distribution）
ALTER TABLE public.media_distribution ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_distribution FORCE ROW LEVEL SECURITY;
CREATE POLICY media_distribution_scope_isolation ON public.media_distribution
  USING (
    tenant_id = public.gcos_tenant_id()
    OR (current_setting('app.platform_ops_scope', true) = '1'
        AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  )
  WITH CHECK ( /* 同上 */ );
```

- 追加写事件/指标表：`gcos_app` 仅 `SELECT, INSERT`；无 UPDATE/DELETE 授权（与 0032/0048 一致）。
- 归属校验：`merchant_ref`/`channel_id`/`asset_id` 等外键必须在同一事务内验证属于当前 `tenant_id`（防止跨租户引用 IDOR）。
- 平台只读快照：`applyOpsPlatformReadContext`（`system:ops-platform-read`）事务本地双 GUC，不暴露给租户请求。

## 3. 预期隔离验证矩阵（实施后必须实测）

| 场景 | 期望 |
| --- | --- |
| 租户 A 读 A 的渠道/资产/分发/指标/线索/归因 | 可见 |
| 租户 A 读/改 B 任意 Media 行 | 0 行 / RLS 拒绝 |
| 租户 A 创建引用 B 的 `channel_id`/`asset_id`/`order_id` | 拒绝（服务端校验 + WITH CHECK） |
| 无 GUC `gcos_app` 读所有 Media 表 | 0 行 |
| 仅 `app.platform_ops_scope` 或仅 actor | 0 行 |
| 平台双 GUC 概述/排障 | 可见（仅读接口） |
| 伪造 body `tenant_id`/`merchantId` | DTO 白名单拒绝（400） |
| `gcos_app` UPDATE 指标/事件（append-only） | permission denied |
| 事务回滚 | 无残留行/无 outbox/无审计 |

## 4. 结论

权限位与 RLS 矩阵为设计输入；尚未创建策略或权限函数变更，状态 **NOT_IMPLEMENTED**。
