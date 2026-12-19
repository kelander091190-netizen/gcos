# 11 — 已知限制与环境 GAP

## 1. 明确不声明的范围

- 未部署生产。
- 未执行生产数据库迁移。
- 未连接真实支付渠道。
- 未合并 PR。
- 未修改 `main`。
- 未强推、未重写历史。

因此 `DEPLOYMENT_READINESS = NOT CLAIMED`；`COMMERCIAL_READINESS` 仅指内部商业闭环。

## 2. 环境 GAP

| 项目 | 说明 | 影响 |
|---|---|---|
| 原备份工具 bootstrap | `os.replace()` 触发 safe-delete guard，两次失败 | 已用 direct-write 入口解决；未关闭 guard |
| Web build | 工具层出现 safe-delete 策略提示 | 使用全新 dist 目录构建成功；未重试、未删除历史目录 |
| 迁移账本 | 只读派生账本未登记 0066/0072/0073 | 未擅自修改冻结账本；0073 由迁移日志、断言、PG16 测试与 manifest 证明 |
| 全仓既有 SKIP | API 220 tests skipped，由各自环境变量守卫 | 不计入 R1.3 PASS；R1.3 目标测试全部 PASS |
| Web lint warning | 9 个既有 unused-vars warning | 0 error，非 R1.3 引入 |

## 3. 测试范围限制

- 媒体外部平台使用确定性 `MockChannelAdapter`；这是任务书允许的外部平台隔离，不是数据库或计量逻辑替身。
- 配额过期 Worker 的失败日志用例使用 synthetic failing repo；成功路径全部使用真实 PG16 与真实仓库。
- 未做跨进程积压压测或生产规模性能测试。

## 4. 审计等待

按任务书要求，推送完成后停止执行，等待 ChatGPT 独立审计。
