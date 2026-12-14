# Phase 15 安全回归报告

结论：`SECURITY: PASS`

## 1. 冻结边界

| 文件 | SHA-256 | 结果 |
| --- | --- | --- |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 未变 |
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 未变 |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 未变 |

PAY-SM、Checkout、Refund R2、FeeLine、Financial Ledger、intent 白名单、退款语义均未修改。

## 2. 权限与租户隔离

- 虚构账号只映射到现有 `membership_role` / `platform_role_name`，未新增角色或权限。
- P1-B 跨租户负向场景：tenant B 登录成功、工单列表 200，但未看到 tenant A 工单；`ticket_leaked: false`。
- Ops PG 只读视图强制 ownerScope / ownerId / tenantId 参数化过滤；平台读取使用服务端 `platform: true`，不接受客户端 tenantId。
- MFA 保持 `shadow`；商业 `enforce` 未授权、未执行。
- 生产邮件、实名复核、真实 KYC/KYB、真实 Provider 均未启用。

## 3. 安全测试

定向安全回归 5 个测试文件：

| 文件 | 测试数 |
| --- | --- |
| `common/security-wiring.test.ts` | 9 |
| `auth/account-security.service.test.ts` | 7 |
| `auth/phase1-security-audit.test.ts` | 6 |
| `ops/tests/outbox-security-static.test.ts` | 4 |
| `common/security-headers.test.ts` | 3 |

结果：5 文件 PASS，29/29 tests PASS。

全量 Gate 中 API 测试 923 passed / 171 skipped / 0 failed，无新增失败。

## 4. 敏感信息扫描

- 初次宽口径扫描命中 1 处 vendored `node_modules` 文件，属于依赖目录，不属于项目源码。
- 修正口径后扫描 769 个源码文件（apps/*/src、packages、scripts、infrastructure/db，排除 node_modules / dist / .git / coverage），命中 0。
- 模式包含常见 API key、GitHub token、Slack token、AWS access key、PEM private key 前缀。
- 本阶段未输出密码、token、Cookie、数据库连接串；凭据文件保持本地并以 `.local.json` 命名。

## 5. 基线

- `verify-baseline`：21/21 PASS。
- `verify-migration-ledger`：52/52 PASS。
- 冻结守卫哈希 3/3 与实施前一致。

## 6. 判定

```text
SECURITY: PASS
SENSITIVE_SCAN: 0 hit / 769 source files
FROZEN_HASHES: 3/3 unchanged
COMMERCIAL_MFA_ENFORCE: NOT_AUTHORIZED
```

证据：`runtime/P15_GATE_FINAL.log`、`runtime/P15_PERSISTENCE_TRANSITION.evidence.json`、`runtime/P15_AUTH_BROWSER.evidence.json`。
