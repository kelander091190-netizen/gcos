# P0 Test and Acceptance Matrix

任务：`GCOS-COMMERCIAL-V1-POST-E-P0-REMEDIATION-DESIGN-001`  
性质：DESIGN_ONLY  
结论：**TEST AND ACCEPTANCE MATRIX: PASS**  
说明：本矩阵定义未来实施验收标准，不表示测试已执行或 P0 已修复。

---

## 1. 判定原则

- `PASS`：证据完整、实际强制执行、负向场景覆盖。
- `PARTIAL`：部分实现或证据不足。
- `FAIL`：明确绕过或违反安全要求。
- `NOT_VERIFIABLE`：缺 Provider 合同、真实环境、外部材料。
- `SKIPPED` / `PENDING` / `UNKNOWN` / `NOT_VERIFIABLE` 不得计为 PASS。

---

## 2. 覆盖矩阵总览

| P0 | 单元测试 | API 集成 | 并发/幂等 | 安全负向 | 状态机 | 故障注入 | PG16 | Browser E2E |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| P0-01 M8 Gate | 是 | 是 | 否 | 是 | 是 | 是 | 否 | 是 |
| P0-02 Webhook | 是 | 是 | 是 | 是 | 是 | 是 | 视 DB 变更 | 否 |
| P0-03 Capability | 是 | 是 | 是 | 是 | 否 | 是 | 是 | 视 UI 入口 |
| P0-04 resolveUnknown | 是 | 是 | 是 | 是 | 是 | 是 | 是 | 视平台 UI |

---

## 3. 强制负向场景清单

以下场景必须在实施阶段全部覆盖：

1. Binding 缺失。
2. 跨租户 Binding。
3. 订单不匹配。
4. 金额不匹配。
5. 币种不匹配。
6. Digest 不匹配。
7. Provider 查询超时。
8. Provider 返回未知状态。
9. Webhook 签名无效。
10. Webhook 时间戳过期。
11. Webhook 重放。
12. Capability 未授权。
13. Capability 已撤销。
14. 并发恢复。
15. 重复恢复请求。
16. 本地状态与 Provider 权威状态冲突。
17. Webhook 同 eventId 不同摘要。
18. Provider 商户账户不匹配。
19. Provider 环境与 capability 不匹配。
20. Registry 不可用。
21. 证据持久化失败。
22. 告警 outbox 投递失败。
23. 未带 decisionId 调用受保护操作。
24. baseline manifest 缺失。
25. 浏览器 E2E 只有日志无截图/录屏。

---

## 4. P0-01：M8 Gate 测试与验收

### 4.1 单元测试

- 所有 blocking checks PASS 且创始人 GO → `GO`。
- 任一 blocking check FAIL → `NO_GO`。
- 任一 check SKIPPED → 不得 GO。
- 任一 check NOT_VERIFIABLE → 不得 GO。
- 证据 SHA 不匹配 → `NO_GO`。
- 证据过期 → `NO_GO`。
- 创始人签核缺失 → 不得 GO。

### 4.2 API/CLI 集成

- `M8_RELEASE_STATUS.json` 输出结构正确。
- `M8_RELEASE_EVIDENCE_REPORT.md` 可生成。
- `M8_BLOCKERS.md` 列出具体阻断项。
- 失败原因与证据引用一致。
- 退出码区分 GO / NO_GO / ERROR。

### 4.3 安全负向

- 伪造 Git tag。
- 缺失 baseline manifest。
- 使用旧版本 PG16 证据。
- 缺少浏览器截图。
- P0 报告声称 PASS 但负向测试缺失。
- Provider 能力无审批证据。
- CURRENT 备份未验证。

### 4.4 验收标准

```text
GATE_IMPLEMENTED: YES
MACHINE_READABLE_OUTPUT: YES
HUMAN_AUDIT_REPORT: YES
BLOCKING_RULES_ENFORCED: YES
SKIPPED_NOT_COUNTED_AS_PASS: YES
FOUNDER_DECISION_REQUIRED: YES
CURRENT_M8_STATUS: NO_GO（在证据未齐前）
```

---

## 5. P0-02：Webhook 安全测试与验收

### 5.1 单元测试

- 签名成功/失败。
- 未知 Provider。
- 未知 keyVersion。
- REVOKED keyVersion。
- 时间戳缺失/过期/边界。
- rawBody 与重序列化不一致。
- replay 命中。
- eventId 相同摘要不同。
- 账户/环境/订单/金额/币种不匹配。

### 5.2 API 集成

- 无签名头。
- 错误签名。
- 重放事件。
- 同 ID 不同 payload。
- 不同 Provider 伪装。
- 环境错配。
- 验证失败不 ACK 为业务成功。
- 验证成功进入 inbox 与异步处理。

### 5.3 并发/幂等

- 并发同一事件。
- 并发同 ID 不同摘要。
- 轮换窗口内新旧 key 并发。
- inbox 唯一约束冲突后 SAVEPOINT 恢复。

### 5.4 故障注入

- registry 不可用。
- key registry 不可用。
- 签名验证组件异常。
- 时间源异常。
- inbox 写入失败。
- alert outbox 失败。

### 5.5 验收标准

```text
SIGNATURE_VERIFICATION_ENFORCED: YES
TIMESTAMP_WINDOW_ENFORCED: YES
REPLAY_PROTECTION_ENFORCED: YES
KEY_ROTATION_SUPPORT: YES（抽象层）
LOCAL_INBOX_IDEMPOTENCY: YES
PROVIDER_AUTHORITATIVE_STATUS_SEPARATE: YES
NO_FINANCIAL_ADVANCE_ON_VERIFY_FAILURE: YES
PROVIDER_SPECIFIC_IMPL: BLOCKED_BY_PROVIDER_CONTRACT（资料缺失时）
```

---

## 6. P0-03：Capability Registry 测试与验收

### 6.1 单元测试

- 无记录 deny。
- Unknown capability deny。
- Expired deny。
- Revoked deny。
- Suspended deny。
- Environment mismatch deny。
- Tenant mismatch deny。
- Merchant account mismatch deny。
- Country/corridor mismatch deny。
- Evidence missing deny。
- Registry unavailable deny。

### 6.2 API 集成

- 退款提交：RBAC PASS + capa PASS。
- 退款提交：RBAC PASS + capa DENY。
- Webhook：capa WEBHOOK DENY。
- Worker：UNKNOWN_RECOVERY DENY。
- 无 decisionId 调用受保护操作。
- Mock capability 不允许 Sandbox/Live。
- Sandbox capability 不允许 Live。

### 6.3 并发/幂等

- 相同 operation 并发两次 enforcement。
- decisionId 重复。
- Registry 更新期间查询。

### 6.4 故障注入

- Registry 读失败。
- Registry 超时。
- evidence SHA 不匹配。
- 审批记录缺失。

### 6.5 验收标准

```text
DEFAULT_DENY: YES
ALL_INVENTORIED_CALLSITES_ENFORCED: YES
RBAC_NOT_SUBSTITUTED_FOR_CAPABILITY: YES
DECISION_AUDIT: YES
REGISTRY_UNAVAILABLE_DENY: YES
LIVE_CAPABILITY_NOT_ENABLED_WITHOUT_EVIDENCE: YES
```

---

## 7. P0-04：resolveUnknown 测试与验收

### 7.1 单元测试

- 记录不存在。
- 状态非 UNKNOWN。
- generation 不匹配。
- Binding 缺失。
- Binding 跨租户。
- Binding 订单不匹配。
- amount/currency 不匹配。
- digest 格式正确但内容不匹配。
- capability deny。
- provider retrieve timeout。
- provider unknown status。
- provider conflict。
- 并发 resolution。
- 重复 resolution。

### 7.2 API 集成

- Web 平台 resolve-unknown 全流程。
- step-up 失败。
- 平台权限不足。
- Binding 校验失败。
- Provider retrieve 失败。
- 成功路径必须所有证据 PASS。

### 7.3 状态机测试

- `UNKNOWN -> PROCESSING`
- `UNKNOWN -> SUCCEEDED`
- `UNKNOWN -> FAILED`
- 非法转换拒绝。
- manual-only 转换平台权限检查。
- generation 递增。
- audit 完整。

### 7.4 故障注入

- Binding 查询失败。
- Provider 查询超时。
- Provider 状态未知。
- capability registry 不可用。
- audit 写入失败。
- ledger integration 拒绝。

### 7.5 PG16 测试

如实施涉及数据库：

- RLS 跨租户 deny。
- DEFINER 权限最小性。
- Binding 不可变触发。
- `gcos_order_binding_verify_v1()` 调用审计。
- refund transition occupancy guard。
- metadata update 不伪造资金事实。

### 7.6 验收标准

```text
BINDING_VERIFIED: YES
TENANT_ORDER_AMOUNT_CURRENCY_DIGEST_VERIFIED: YES
PROVIDER_AUTHORITATIVE_STATUS_REQUIRED: YES
CAPABILITY_REQUIRED: YES
IDEMPOTENCY_AND_CONCURRENCY_ENFORCED: YES
NO_GCOS_CASH_CLEARING_ON_FAILURE: YES
NO_LEDGER_POSTING_ON_FAILURE: YES
NO_REFUND_SUCCESS_ON_FAILURE: YES
NO_ENTITLEMENT_REVOCATION_ON_FAILURE: YES
AUDIT_REASON_CODE_PRESENT: YES
```

---

## 8. 通用安全负向断言

每个负向测试必须断言：

```text
payment state unchanged OR remains UNKNOWN/NEEDS_REVIEW
fulfillment_signal = NONE
settlement = NOT_ATTEMPTED
no journal posted
no refund success
no cash clearing write
no payout
audit record exists
alert exists where required
```

---

## 9. 验收证据归档要求

每项测试实施后必须归档：

```text
test command
test output
exit code
timestamp
source version / tag
database image version（如适用）
result JSON / JUnit XML
screenshot / recording（Browser E2E）
SHA-256 manifest
```

缺少任一关键证据，不得标记 PASS。

---

## 10. 结论

```text
TEST_AND_ACCEPTANCE_MATRIX: PASS
TESTS_EXECUTED_IN_THIS_DESIGN_TASK: NO
P0_REMAINING_OPEN: 4
IMPLEMENTATION_AUTHORIZED: NO
F_G_H_AUTHORIZED: NO
```
