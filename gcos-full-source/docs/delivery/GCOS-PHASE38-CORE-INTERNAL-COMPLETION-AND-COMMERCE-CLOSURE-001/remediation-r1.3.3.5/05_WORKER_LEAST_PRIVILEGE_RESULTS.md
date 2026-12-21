# 05 Worker 最小权限验证结果

证据：`evidence/03`（DB 权限 11 项）、`evidence/04`（幂等/失败 5 项）。均在隔离 PG16 `gcos_r1_3_4_pg16_test` 真实执行。

## 权限允许/拒绝（WP-01～WP-06）

- 两个应用角色均非 superuser、无 BYPASSRLS、可登录（WP-01 PASS）。
- 连接角色与 worker pool 身份一致：`DATABASE_POOL`→gcos_app，`PLATFORM_DATABASE_POOL`→gcos_platform_app（WP-02 PASS）。
- 必要权限允许：
  - 平台角色对 quota_expire/file_scan_claim/outbox v3 有 EXECUTE（WP-03/04/05 PASS）。
  - gcos_app 对 pay-ei 四个 definer 函数有 EXECUTE（WP-06 PASS）。
- 不必要权限拒绝：
  - gcos_app 对平台专用 definer 函数无 EXECUTE，直接调用 quota_expire 被拒（WP-03 PASS）。
  - 平台角色对租户业务表无 SELECT（WP-10 PASS）。

## 跨租户与伪造防护（WP-07～WP-10）

- 伪造裸 tenant GUC 读取其他租户 quota_reservation → 0 行（WP-07 PASS）。
- 伪造 platform GUC 从 gcos_app 提权 → definer 仍拒绝（WP-08 PASS）。
- 事务级 GUC 不跨池连接串扰：c1 设置的 `app.tenant_id` 在 c2 不可见，ROLLBACK 后 c1 复位（WP-09 PASS）。
- 平台池伪造 tenant GUC 读租户表 → `permission denied`（WP-10 PASS）。

## 幂等与失败处理（WI-01～WI-05，真实 PG16 definer）

- outbox claim_v3 将 PENDING 行租给单一 owner，generation 递增（WI-01 PASS）。
- stale owner 的 completion 被 FENCED，原 owner 与状态不变（WI-02 PASS）。
- 正确 owner 完成置 SENT；重放 completion 被 FENCED，状态保持 SENT（WI-03 PASS）。
- fail_v3 释放租约（status=PENDING、lease_owner 清空），任务可重领（WI-04 PASS）。
- 达到最大尝试次数后 fail_v3 转 DEAD_LETTER，无无限重试（WI-05 PASS）。

## 说明

- 保留 R1.3.3.4 已通过的 Media 16 项、Quota 15 项、HTTP 13 项、全局 RLS 25 项，本轮只做回归重跑（evidence/06/07/08），不重复开发。
- 未扩大任何权限、未新增迁移、未修改 0072–0078。
