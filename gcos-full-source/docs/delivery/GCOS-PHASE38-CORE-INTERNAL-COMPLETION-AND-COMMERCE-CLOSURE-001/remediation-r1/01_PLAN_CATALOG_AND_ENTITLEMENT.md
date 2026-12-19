# 01 — 服务端权威套餐目录与 Entitlement

## 结论

**SUBSCRIPTION：PASS**  
**ENTITLEMENT：PASS**

商户创建订阅时不再提交套餐内容。套餐的 `features`、`entitlements`、`usageLimits`、`allowPause`、`allowDowngrade` 全部由服务端目录 `apps/api/src/unified/plan-catalog.ts` 生成快照。

## 改造点

1. 新增 `PlanDefinition` / `PlanStatus` / `resolvePlan()` / `planSnapshot()`。
   - 目录条目包含 `planId`、`version`、`name`、`status`、`effectiveAt`、`features`、`entitlements`、`usageLimits`、`allowPause`、`allowDowngrade`。
   - `resolvePlan()` 拒绝未知套餐与 `DISABLED` 套餐。
   - `planSnapshot()` 对数组和对象做深拷贝，防止调用方修改目录。
2. `SubscriptionService.serverPlanFrom()` 只接收 `planId`、`version`，不再读取客户端套餐字段。
3. `CreateTrialSubscriptionDto` 中原有 `features`、`entitlements`、`usageLimits`、`allowPause`、`allowDowngrade` 标记为 `@deprecated`，仅保留线兼容；服务端不读取。
4. 升级 / 降级 `changePlan()` 与预览 `preview()` 同样通过目录解析目标快照，历史订阅快照不被覆盖。
5. `PlatformGuard` 与商户角色 / CSRF 边界保持不变。

## 服务端目录条目

| planId | version | status | 关键 quota |
|---|---|---|---|
| starter | v1 | ACTIVE | api_calls=1000, storage_mb=100, file_storage_mb=100, FILE_STORAGE_MB=100 |
| starter | v0 | ACTIVE | api_calls=100 |
| core | v1 | ACTIVE | file_storage_mb=100, API_CALLS=1000 |
| core | v2 | ACTIVE | file_storage_mb=50, API_CALLS=1000 |
| u-pg-suite | v1 | ACTIVE | api_calls=500 |
| growth | v1 | ACTIVE | file_storage_mb=500, API_CALLS=5000, video_publish=2, post_publish=2 |
| legacy | v1 | DISABLED | 不可创建新订阅 |

`legacy@v1` 用于证明停用套餐拒绝创建。

## 证据

- `evidence/phase38-r1-e2e.log`
  - 01 普通套餐创建：PASS
  - 02 高级套餐创建：PASS
  - 03 伪造 entitlement：PASS
  - 04 伪造 usageLimit：PASS
  - 05 非法 planId：PASS
  - 06 停用套餐：PASS
  - 07 升级：PASS
  - 08 降级：PASS
  - 09 过期订阅：PASS
- `evidence/root_test.log`：既有订阅生命周期与持久化测试随全仓回归执行。
- `evidence/pg16_integration.log`：真实 PG16 中创建、续费、重连后读取均通过。

## 安全边界

- 客户端字段即使通过旧版 DTO 传入，也不会进入 `PlanSnapshot`。
- 套餐快照在创建 / 变更时持久化；后续目录更新不会回写历史订阅。
- 本轮不新增计费、价格或真实支付行为，所有响应仍标注 `INTERNAL_SIMULATION`。
