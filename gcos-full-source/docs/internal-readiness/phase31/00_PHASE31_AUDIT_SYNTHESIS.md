# Phase31 只读审计综合（五份独立审计）

状态：**只读盘点**。本文件不表示任何 Phase31 功能已实施、已测试或已交付。

## 1. 审计来源

| 审计员 | 范围 | 核心结论 |
|---|---|---|
| `p30-auditor` | Phase30 三个入口 + 八个商品 Block | 后端已返回真实商品，前端整条链路丢弃；入口 href 是死路；403 注入无权限依据 |
| `db-auditor` | Migration / RLS / 数据模型 | 可复用范式齐全；缺 merchant_invitation、RBAC 三表、ops_task、经营配置表；ops_* 无 RLS；0023–0045 未登记账本 |
| `api-auditor` | Controller / Guard / 契约 | website、merchant-ops、onboarding、account-lifecycle、kyb、identity 只有 SessionGuard；ops 默认内存；幂等/审计/分页三套契约并存 |
| `ui-auditor` | 商户端 / 平台端页面 | 26+23 路由中大量 6 行静态壳；无 middleware 鉴权；假保存按钮、死链接、静态数字；DEMO_MODE 默认 true |
| `prd-auditor` | PRD v2.2 136 项 | 旧矩阵已过期；57 项属 Phase31 范围；后端已有 SUB/USAGE/OPS-003 但前端页面丢失；PRD 原始状态被冻结不得升级 |

## 2. 阻断级安全与正确性缺口（必须先行）

1. **站点全部写操作无角色门**：`WebsiteController` 仅 SessionGuard，FINANCE 也能发布/回滚/删页面。
2. **账户注销无 Owner 保护**：STAFF/FINANCE 可自行发起 `account_closure`，step-up 只校验自己的 MFA。
3. **跨租户读取绕过 RLS**：`MerchantTeamService.loadInvitationEvents(undefined)` 裸 `pool.query` 全表扫描，可触达他租户邀请载荷。
4. **ops 写面默认内存**：`OPS_PERSISTENCE_MODE=memory`，六个仓储绑定内存实现；平台角色/配置/审计重启即失。
5. **幂等键来自客户端可控的 `x-request-id`**，且全仓三套幂等机制并存。
6. **审计角色伪造**：`merchant-team.service.ts` 恒写 `actor_role=OWNER`，与实时 DB membership 矛盾。
7. **入驻申诉 SoD 可伪造**：`reviewerId` / `originalReviewerId` 由客户端提供。
8. **平台通知收件人硬编码** `PLATFORM_SUPPORT`，所有平台用户共享收件箱。

## 3. 建议最小 Migration（均需 Up/Down + 隔离 PG16 + RLS + 回滚安全）

- `0046_phase31_merchant_invitation`：独立邀请表 + append-only 事件表 + FORCE RLS；把邀请从 `ops_idempotency_request` 迁出。
- `0047_phase31_merchant_rbac`：role / permission / role_permission；明确 `membership.role` 枚举仍为 0001 冻结权威，只增不改。
- `0048_phase31_ops_task`：ops_task + append-only 事件表；显式声明不复用 payment 域 `worker_task`。
- `0049_phase31_merchant_operating_config`：tenant_id PK + JSONB + version / updated_by。
- `0050_phase31_ops_rls_hardening`（高风险，需单独授权）：为 ops_notification / ops_audit_entry / ops_ticket / ops_dispute 补 RLS；buyer 行 tenant_id 为 NULL，需先设计 scope 分支。

账本问题：0023–0045 全部未登记，baseline 硬编码 24/48；0046+ 走 V2 必须先新增控制文件版本，否则只能“未登记 + 披露”。

## 4. 前端实现顺序（保护 W3 单一引擎）

- 批次 0 地基：`middleware.ts` 鉴权、`error.tsx`/`loading.tsx`、`ResourceState` 四态、`AsyncButton`、`Tabs`、`Modal`、统一 `useApiList`、globals.css focus/reduced-motion。
- 批次 1 商户交易闭环：orders → products → fulfillment → refunds → settlement。
- 批次 2 平台只读：merchants 列表与详情 → orders → refunds → disputes/tickets → audit/ledger。
- 批次 3 设置治理：store 真实 PATCH、team 真实邀请/改角色/移除、account MFA、入驻页面。
- 批次 4 报表：后端聚合未就绪前保持“以服务端返回为准”，不得填数字。
- 约束：新页面不得自带 blocks 渲染；不得动 `baseUpdatedAt` CAS；W2 模板页改走 `templateGallery()`，不建第二套引擎。

## 5. 待裁决项（需用户/创始人决定，不得自行假设）

1. 0044 账本登记与 Down 验证是否纳入 Phase31。
2. 订阅/事故前端页面：恢复旧 UI 归档，还是按新 UI 体系重写。
3. ADM-006 平台设置是否新建 PG 表替换 InMemory 仓储。
4. `OPS_PERSISTENCE_MODE` 等在线 cutover 是否授权（当前默认 memory，商业 enforce 未授权）。
5. 0043/0044/0046 Migration 是否授权执行（当前均未在隔离库执行）。
