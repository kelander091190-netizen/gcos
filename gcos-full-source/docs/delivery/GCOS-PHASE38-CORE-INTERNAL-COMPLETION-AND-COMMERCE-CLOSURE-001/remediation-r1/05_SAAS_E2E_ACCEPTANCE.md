# 05 — SaaS 全链路 E2E 验收

## 执行命令

```bash
cd apps/api
pnpm exec vitest run src/unified/phase38-r1-e2e.test.ts
```

真实退出码：**0**（`E2E_EXIT=0`）

日志：`evidence/phase38-r1-e2e.log`

## 20 项结果

| # | 场景 | 结果 |
|---|---|---|
| 01 | 普通套餐创建订阅 | PASS |
| 02 | 高级套餐创建订阅 | PASS |
| 03 | 伪造 entitlement 被忽略 | PASS |
| 04 | 伪造 usageLimit 被忽略 | PASS |
| 05 | 非法 planId 被拒绝 | PASS |
| 06 | 停用套餐被拒绝 | PASS |
| 07 | 订阅升级读取服务端目标套餐 | PASS |
| 08 | 订阅降级撤销 entitlement | PASS |
| 09 | 过期订阅拒绝 entitlement | PASS |
| 10 | 可信内部续费事件更新订阅 | PASS |
| 11 | 商户伪造续费成功被拒绝 | PASS |
| 12 | 重复续费事件幂等 | PASS |
| 13 | 成功业务动作计量一次 | PASS |
| 14 | 失败业务动作计量零次 | PASS |
| 15 | 重复业务事件幂等 | PASS |
| 16 | 超额发布被拒绝 | PASS |
| 17 | 并发配额控制 | PASS |
| 18 | 跨租户隔离 | PASS |
| 19 | 客户端 quota limit 被忽略 | PASS |
| 20 | 未授权平台身份被拒绝 | PASS |

合计：**20 passed / 0 failed / 0 skipped**。

## 链路覆盖

测试通过真实 NestJS HTTP 应用（`app.listen(0)`）与 `fetch` 请求执行，覆盖：

服务端套餐目录 → 创建订阅 → entitlement 判断 → 可信业务事实 → 计量事件 → 权威配额 → 超额拒绝 → 升级 / 降级 → 新额度生效 → 租户隔离。

进程重启后的持久化与数据库事务回滚由 PG16 集成测试覆盖，见 `evidence/pg16_integration.log` 与 `evidence/targeted_regression.log`。
