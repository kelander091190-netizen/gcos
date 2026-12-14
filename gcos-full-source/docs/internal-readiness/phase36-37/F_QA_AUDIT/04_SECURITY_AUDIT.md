# F组 04 — 安全审计（基线轮）

- DOC_ID: `F_QA_AUDIT/04_SECURITY_AUDIT`
- VERSION: `v1.0-BASELINE`
- GENERATED_AT: `2026-12-13T15:35Z`
- OWNER: `qa-lead`
- 环境：隔离本地 + 隔离 PG16；未接真实 Provider、真实资金、生产密钥或生产部署。

---

## 1. 安全测试覆盖（来自 D3/D5/D9 原始日志）

| 安全域 | 测试文件（D3 通过） | 覆盖 |
|---|---|---|
| 认证/授权防护 | auth.service、account-security.service(7)、phase17-security(9)、phase17-p1-security(7)、phase1-security-audit(6)、phase18-step-up(8) | ✓ |
| 角色/RBAC | merchant-role.guard(14)、merchant-team-tenant-scope(4)、website-role-gate(4)、platform-admin(5)、owner-revoke-grant.static(4)、account-closure-owner(3) | ✓ |
| CSRF | csrf.guard(7)、buyer-csrf.guard(6) | ✓ |
| 安全头/接线 | security-headers(3)、security-wiring(9) | ✓ |
| 限流/滥用 | rate-limit(29) | ✓ |
| MFA | mfa-policy、mfa-enforcement.interceptor(8)、mfa-real-flow.runtime(7，D9 真实 PG) | ✓ |
| Webhook/Provider 安全 | provider-webhook-security(4)、contracts webhook.test(6)、provider-error-mapping(3) | ✓ |
| 文件/加密/敏感资料 | identity-document-store、crypto、presign、scan-queue、clamav-timeout（skip 因依赖门控） | 部分 |
| 部署环境隔离 | deployment-environment.test、phase9-api-fault-hook.static | ✓ |
| Outbox 安全 | outbox-security-static(4) | ✓ |

MFA 真实因子 runtime 7/7 PASS（隔离库 gcos_phase7_mfa_pg16_rt_001）。

## 2. 安全不变量验证（静态 + 运行时）

- 多租户授权服务端执行：D5/D8 跨租户负向测试通过，未发现信任客户端 tenant_id。
- 幂等：payment-state-machine(25)、order idempotency、event_key 重放拒绝（0053）、credgen fencing —— 通过。
- 金额精度：contracts amount.test(11)、financial-ledger domain —— 通过（无 IEEE-754 浮点金额）。
- Webhook 验签/重放：provider-webhook-security + contracts webhook —— 通过。
- 密钥 fail-closed：RATE_LIMIT_KEY_SECRET 缺失启动抛错（rate-limit-rule.ts:44）；TEST_DATABASE_URL 白名单 fail-closed（本轮 D10 已实证：错误库名触发 TEST_DB_NAME_NOT_ALLOWED）。

## 3. 安全负向场景（已执行 + 待补）

已执行：无 GUC fail-closed（RLS）、跨租户 0 行、错误签名/重放、越 owner-only、CSRF、限流。
待补（终审，待各组实现落地）：
- Provider 事件金额/币种/账户不一致 containment 的真实 runtime（当前多为静态/单测）。
- 生产邮件/KYC/真实 Provider 上线审批：属授权阻塞（AGENTS.md invariant #10/#11），不可视为可测 PASS。
- ClamAV 真实环境扫描：RUN_SCAN_TESTS 未开，clamav-timeout 2 tests skipped（依赖未开闸，非断言移除）。

## 4. 密钥与凭据处理

- 本轮所有 DB 口令仅经 `/tmp/gcos_fqa_test_db.env`（chmod 600，目录外，未纳入 evidence）注入；日志与报告不含口令明文。
- 未发现生产密钥进入源码/日志/Git 的证据。

---

## 5. 判定

```
SECURITY_REGRESSION_BASELINE: PASS_WITH_DEPENDENCY_BLOCKERS
REAL_PROVIDER_EVIDENCE: NOT_AVAILABLE_AND_NOT_AUTHORIZED
PRODUCTION_SECURITY_EVIDENCE: NOT_AVAILABLE
```

依赖阻塞项（ClamAV/S3/真实 Provider）为环境/授权原因，非新发现的产品安全缺陷；但在获得授权前，相关 PRD 项（PAY-013/PAY-014/SEC-004 生产部分）不得标 PASS。

---

*所有结论可追溯至 evidence/ 原始日志 SHA-256。*
