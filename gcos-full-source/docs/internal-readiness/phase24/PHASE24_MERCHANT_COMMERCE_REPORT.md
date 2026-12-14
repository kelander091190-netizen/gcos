# Phase 24 商户经营闭环报告

任务：`GCOS-PHASE24-COMMERCIAL-CLOSURE-AND-PERSISTENCE-001` · 工作流 B

## 结果

`MERCHANT_COMMERCE: PASS_WITH_GAPS`

## 团队邀请持久化（B1）

- `apps/api/src/merchant/merchant-team.service.ts` 将原进程内 `Map` 邀请改为持久化 append-only events，复用现有 `public.ops_idempotency_request`，不新建 Migration、不改变表结构。
- 事件类型：`merchant_team_invitation_v1`，支持 `CREATE`、`RESEND`、`CANCEL`、`ACCEPT`；邀请令牌哈希与最新 token 状态持久化，`acceptInvitation()` 校验 token rotation。
- `listInvitations()`、`resendInvitation()`、`cancelInvitation()` 改为 async；controller 已适配。
- `resend()` / `cancel()` 仍要求 OWNER；SUPPORT 仍只有既定退款/风险权限，VIEWER 只读。
- 通知仍为 `SUPPRESSED` 或隔离模拟 `LOCAL_DELIVERED`，不描述为真实邮件送达。

运行证据：

```text
E2E_10_register_invitee  201
E2E_10_invite_create     201
E2E_10_invite_list       200
E2E_10_invite_accept     201
E2E_10_member_list       200
```

重启后读取：`invitations=200`、`members=200`，邀请状态为 `ACCEPTED`，成员列表包含新成员，证明邀请与成员状态不是内存态。

## 商品、订单、客户与经营数据（B2–B4）

- 商品创建/编辑/草稿、发布/下架、数字文件关联、价格币种与店铺关联沿用 Phase23 已验收实现，本阶段未重复建设。
- `E2E_05_merchant_order=200` 证明虚构商户可读取买家订单。
- 商品公开详情 `E2E_03_product_detail=200`，公开目录筛选与类别闸门由既有测试覆盖。
- 客户列表、购买历史、商品/订单经营统计沿用既有实现；未取得 Phase24 新的完整三端浏览器工作流证据。

## 商户端验收链

```text
建店 → 发布商品 → 买家下单 → 商户查看订单 → 完成履约 → 管理客户 → 处理售后
```

当前分级：建店、发布商品、买家下单、商户查看订单为 `ISOLATED_RUNTIME_PASS` / 继承 `BROWSER_E2E_PASS`；完成履约、客户管理和售后处理未在本阶段形成新的完整 PASS 证据，记为 `PARTIAL`。

## 定向测试

`apps/api/src/merchant/merchant-team.service.test.ts` 原 14 项测试继续通过；修复过私有 helper 与 public 方法同名导致的 `Duplicate member "listInvitations"` 警告，私有方法重命名为 `loadCurrentInvitations()`。

## GAPS

- 成员角色变更、成员移除未在 Phase24 E2E 中重新执行。
- 邀请通知为隔离模拟/抑制状态，真实邮件未发送且未授权。
- 商户端“完成履约”显式动作未重跑；仅读取权威履约事实。
- 客户购买历史和经营统计未做跨租户负向浏览器 E2E。

## 证据

- `runtime/P24_E2E_RESULTS.json`
- `runtime/P24_RESTART_PERSISTENCE.json`
- `apps/api/src/merchant/merchant-team.service.ts`
- `apps/api/src/merchant/merchant-team.controller.ts`
