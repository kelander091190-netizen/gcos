# Phase 13 API Runtime Evidence

## 1. 隔离运行环境

- API：端口 3102，`/api/v1`
- 数据库：隔离 PG16 `gcos_phase8_e2e_pg16_rt_001`
- 模式：Ops/Lifecycle postgres，Outbox postgres，通知投递 NOOP，MFA shadow
- 运行日志：`runtime/P13_API_RUNTIME.log`
- Worker 日志：`runtime/P13_WORKER_RUNTIME.log`（如启动）
- 冒烟证据：`runtime/P13_RUNTIME_SMOKE.evidence.json`

## 2. 冒烟范围

- health live/ready
- 公开店铺与商品目录
- `q` / `category` 参数化过滤
- 新增报表与结算端点（运行态可达性/权限拒绝，按实际实现补充）
- 不连接真实 Provider、生产 DB 或真实资金

## 3. 结果

`runtime/P13_RUNTIME_SMOKE.evidence.json`：`result=PASS`，10 项检查、0 failed。

- `/health/live`、`/health/ready`：200 / `ok=true`。
- 公开店铺与商品列表：200；`category=phase3-restricted` 返回 1 条且分类准确；`q=restricted` 命中目标商品。
- Phase 13 新增端点未认证访问：`/merchant/settlement/center`、`/merchant/reports/overview`、`/platform/reports/overview`、`/platform/ops/governance` 全部 401，证明服务端门禁生效。
- API 日志含 `Nest application successfully started` 与 `API listening on port 3102 under /api/v1`；Worker 日志含 `[worker] GCOS worker started`，NOOP relay 批次 `sent=0`、`sink=NOOP`。
- 停止后 3102/3000 无 LISTENING（仅 TIME_WAIT 连接残留），Worker 已停止；隔离 PG16 55432 仍为原有测试容器。
- 全程未连接真实 Provider、生产 DB、真实资金或生产凭证。
