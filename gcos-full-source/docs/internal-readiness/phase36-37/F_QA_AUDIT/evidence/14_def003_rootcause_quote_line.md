# DEF-003 根因确定（scratch 诊断，DIAGNOSTIC_ONLY）

UTC: 2026-12-13T15:55Z
AUDITOR: qa-lead
授权: team-lead（scratch 副本 + console.log response body）；未改原测试/断言/生产源码。

## 证据（原始日志 evidence/13_def003_diagnostic_body.log）
- 400 body：`{"error":{"code":"INTERNAL_ERROR","message":"Buyer checkout failed",...}}`（2 次正向 checkout 相同）。
- stderr 根因：`DatabaseError 42P01 undefined relation "quote_line" does not exist`。
- 负向 2 项 body：`CART_VERSION_CONFLICT`(409)、`CHECKOUT_PENDING_RECOVERY_REQUIRED`(409) —— 与先前一致，前置校验正常。

## 定性
DEF-003 **不是 BuyerCheckoutService 产品缺陷**，是夹具 schema 缺口：白名单库 `gcos_buyer_rt_006` 缺 0018_quote_line 迁移引入的 `public.quote_line`（运行时 to_regclass=NULL 已确认）。正向结账需写 quote_line，缺表→42P01→被 service catch 包成 INTERNAL_ERROR→400。与 DEF-001（缺 product_category_policy）同类。

## 修复建议（待 team-lead 授权，沿用 DEF-001 边界）
在 gcos_buyer_rt_006 按既有 0018_quote_line.sql 补建 quote_line（含 RLS FORCE、isolation policy、immutable trigger、composite FK、grants SELECT/INSERT to gcos_app）。注意依赖：FK 指向 tenant(id) 与 quote(id,tenant_id)、product(id,tenant_id)——这些表在该库均存在。补完用同命令独立重跑期望 4/4 PASS。

## 边界声明
- DIAGNOSTIC_ONLY 副本位于 evidence/scratch/ 与 apps/api/src/buyer/__tests__/，仅加日志，不作 PASS 证据，诊断后按 team-lead 指示处理。
- 未删除任何失败证据；11/08 等原始失败日志保留。
