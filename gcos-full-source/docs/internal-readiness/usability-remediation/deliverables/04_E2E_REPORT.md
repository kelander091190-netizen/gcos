# 业务 E2E 流程报告

- 环境：桌面预览 Web `127.0.0.1:3000` + API `127.0.0.1:3102`；隔离 PG16 `gcos_phase8_e2e_pg16_rt_001`、Redis `gcos-rt-redis:16379`、Provider Mock。
- 账号：仅虚构演示账号；脚本不打印凭据/token/cookie。
- 执行：`P17_SCENARIO=all node docs/internal-readiness/full-redesign/runtime/FR_DEMO_BUYER_E2E.mjs`
- 证据：`evidence/FR_DEMO_all.evidence.json`、`audit/REMEDIATION_E2E_ALL.log`

## 结果

```
scenario: all
status: PASS
checks: 41 / 41
failed: []
console_errors: 0
credential_secrets_disclosed: false
HTTP >=500: 0
```

## 覆盖的链路

- 买家 B：公开店铺浏览 → 商品搜索/详情 → Cart → Quote → Checkout → Mock Payment → Order → Delivery/Entitlement → 订单列表 → 退款入口（11 步）。
- 商户 A/C：登录后仪表板/商品/店铺/订单/履约/退款/结算/报表/工单/网站/通知；跨租户拒绝（14 步）。
- 平台 D：登录后总览/商户/角色/退款/风险/Ledger/对账/报表/系统/审计/工单/用户/权限门/outbox（16 步）。

## 未覆盖（如实披露）

- 注册/建站版本发布/文件扫描失败等 A 链路步骤仅截图存在，未做真实浏览器操作。
- CSRF 失败、支付失败、退款异常、跨租户订单/退款写入、step-up 重放/过期等负向路径在单测/定向日志覆盖，浏览器负向脚本列为后续（GAP-REM-01）。
- 平台退款审批、角色变更、风险处置的写操作受 Step-up 保护，本次未绕过执行。

结论：`INTERNAL_E2E: PASS_ISOLATED`。隔离环境 Mock 闭环通过，不代表真实资金/真实 Provider 可用。
