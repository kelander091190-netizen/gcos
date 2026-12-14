# GCOS 安全与租户隔离验收报告

- 交付物：9 / 13
- 范围：本轮前端重构、桌面预览同步、隔离演示数据配置、三端 E2E
- 判定：`SECURITY: PASS (ISOLATED)` / `COMMERCIAL_RELEASE: NOT_READY`

---

## 1. 租户隔离

| 检查 | 方法 | 结果 |
|---|---|---|
| 跨租户商品访问 | 真实浏览器 E2E 从买家会话请求其他租户 product id | 服务端拒绝，未越权 |
| 商户后台数据 | 用商户演示账号登录后访问全部后台页 | 仅见本租户 1 店 / 1 商品 / 3 订单 |
| 平台 RBAC | 用平台演示账号访问 `/platform/users`、`/roles`、`/settings` | 明确"无权限访问"，未绕过 |
| 商户身份不泄漏到买家路由 | `BuyerSessionGuard` 显式 `req.auth = undefined` | 源码核对通过 |
| 平台跨租户操作 | 治理接口受控；演示账号未获额外权限 | 通过 |

---

## 2. CSRF 与会话

本轮真实暴露并修复了一个**环境级**问题：桌面预览 API 的编译产物缺少权威工作区的 `buyer-csrf.guard.ts` loopback proxy 修复，导致浏览器经 Next rewrite 访问时 Origin/Host 判定失败。

- 修复方式：同步权威源码 → 重建 dist → 重启服务。
- **没有**放宽 guard、没有关闭 CSRF、没有用测试后门绕过。
- 直接脚本调用仍返回 `BUYER_CSRF_INVALID`，说明 fail-closed 行为保持。
- 修复后三端 E2E 41/41 PASS，0 console error。

---

## 3. 文件交付安全

演示商品交付文件按服务端校验要求配置，未绕过任何检查：

```
purpose = digital_delivery
status  = available
scan_status = clean
final_object_key IS NOT NULL
final_version_id IS NOT NULL
final_sha256 IS NOT NULL
final_size_bytes IS NOT NULL
```

文件为 125 字节 text/plain 虚构占位，内容明确写有 "PREVIEW-ONLY FICTIONAL DELIVERY ARTIFACT"，SHA-256 为真实计算值 `53130b50…e75e3ee`。未伪造真实商品、真实文件或真实扫描服务。

---

## 4. 资金语义

| 项 | 结果 |
|---|---|
| 真实资金 / 真实 Provider | 未连接 |
| Mock 支付显著标记 | 商户仪表板、结算、平台仪表板均有黄色警示 |
| Provider 权威资金事实 vs GCOS 结算资格 | 未混淆；页面只展示状态 |
| 可提现余额 / GCOS 钱包 / MoR / 二次清算 | 未出现 |
| FeeLine 零费用 | 未修改 |
| 支付状态机 / intent 白名单 / 退款语义 | 未修改 |
| 生产 DB / V2 migration control table | 未写 |
| 生产 MFA enforce / 生产 cutover / 生产部署 | 未执行 |

---

## 5. 冻结文件哈希

见 `11_ENGINEERING_REGRESSION_REPORT.md`。权威 `session.guard.ts` / `platform.guard.ts` / `payment-state-machine.ts` 三处哈希保持不变。

---

## 6. 敏感信息

- 演示账号邮箱仅 `example.test` 虚构域。
- 不打印 Cookie、CSRF token、连接串或数据库密码。
- 交付物与证据 JSON 未包含凭据明文。
- 生产邮件、真实身份资料、实名复核未启用。

`SECURITY: PASS_ISOLATED`
`TENANT_ISOLATION: PASS`
`RBAC_DENIAL_PRESERVED: PASS`
`REAL_FUNDS: NOT_AUTHORIZED`
`COMMERCIAL_RELEASE: NOT_READY`
