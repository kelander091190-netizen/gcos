# GCOS 测试与运行态证据差距

GENERATED_AT: 2026-12-10T00:33:12+08:00

## 已有证据

```text
pnpm test: 1,444 passed / 171 skipped / 0 failed
API: 1024 passed / 171 skipped；Web: 269 passed；shared 53；contracts 76；worker 22
typecheck/lint/format: PASS；baseline 21/21；ledger 54/54；build PASS
独立复跑 unified-domain.test.ts: 15 passed
隔离 PG16: gcos-mvp05-s2-pg16-test；API 3102 / Web 3000 health 200
E2E 机器证据: 34 项，31 项 2xx，3 项非 2xx
重启读回: platform/invitations/members/approval/period/tickets/disputes 均 200
备份: GCOS_BACKUP_20261209_232727，48,802 文件，CRC/恢复样本 12/12 PASS
```

## 非 PASS 项不得隐藏

- 退款：422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING。
- 买家身份：401 AUTH_UNAUTHENTICATED。
- 文件安全：0 BLOCKED。
- API 171 skipped，其中 14 个测试文件整体跳过，`merchant.service.test.ts` 另有 8 skipped。
- W3 D2 全矩阵未重跑。
- 桌面/平板/手机浏览器与响应式矩阵未重跑。
- 订阅/用量/通知偏好等领域模块只有定向单测。

## 证据缺口

1. 三端完整 E2E 未达全链 PASS。
2. 六链路中商户开店、数字商品交易、数字服务交易未形成完整重跑矩阵。
3. PG16 并发、事务回滚、唯一约束、跨租户全矩阵未充分验证。
4. 安全测试中的 CSRF、Step-up、重放、文件越权、买家凭据越权、公开投影需逐项执行。
5. W3 D2 与浏览器响应式必须实际重跑，不能继承旧报告。
