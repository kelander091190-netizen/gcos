# 工作流 A：买家商业闭环与身份

任务：`GCOS-PHASE21B22-CORE-COMMERCE-AND-PLATFORM-COMPLETION-001` · 日期：2026-12-09


## 结论
`WORKSTREAM_A: PASS_WITH_GAPS`

## 真实实施
- 新增 `apps/web/src/lib/buyer-fulfillment-authority.ts`：`reconcileFulfillmentAuthority()` 将 B-03 服务端权威履约视图（`gcos_buyer_fulfillment_view`）与订单列表展示信号对账。仅当权威视图确认 paid + 有效 entitlement + 无退款冲突时才允许 `allowReadyClaim=true`；冲突/不可验证一律 fail-closed。
- 修正 `apps/web/src/lib/order-display.ts` 过时注释：此前声称"没有权威履约 API"，B-03 已提供，现提示用 reconcile 校验后再声称可下载。不改任何展示逻辑。
- Phase20 已闭合的 B-01(store_slug 购买入口)/B-02(退款映射)/B-03(权威履约)/B-05(购物车恢复) 本阶段未回退。

## 修改文件
- `apps/web/src/lib/buyer-fulfillment-authority.ts`（新增）
- `apps/web/src/lib/buyer-fulfillment-authority.test.ts`（新增，5 测试）
- `apps/web/src/lib/order-display.ts`（注释修正）

## 执行命令与结果
- `cd apps/web && pnpm exec vitest run src/lib/buyer-fulfillment-authority.test.ts` → 5 passed / 0 failed
- `pnpm typecheck` → PASS

## 缺口（如实）
- B-02/B-03 真实 PG16 履约链依赖 Migration 0043（本任务书禁止执行，且 `public.identity_entity` 在隔离库缺失），仍 BLOCKED。
- 权威 reconcile 目前为纯领域函数，尚未在买家订单页组件中调用接线（接线需前端 E2E 与产品确认）；本阶段提供可测能力与安全默认值。
