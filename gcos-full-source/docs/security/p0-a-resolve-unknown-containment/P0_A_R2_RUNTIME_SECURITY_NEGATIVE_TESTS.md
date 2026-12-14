# P0-A-R2 安全负向运行验证报告

- 任务编号：`GCOS-POST-E-P0-A-R2-RUNTIME-SECURITY-VERIFICATION-001`

## 1. 结论

```text
COMPILED_NEGATIVE_TESTS: PASS
NESTJS_RUNTIME_NEGATIVE_TESTS: BLOCKED
PG16_RUNTIME_NEGATIVE_TESTS: NOT_EXECUTED
REAL_PROVIDER_AUTHORITY_TESTS: NOT_EXECUTED
FUNDS_TOUCHED: NO
```

由于完整 NestJS 应用启动被 `PaymentInternalController` DI 缺陷阻断，无法从 NestJS 容器对真实注入的 `RefundService` 执行 HTTP/服务级负向运行测试。作为补充证据，已直接加载当前官方 `apps/api/dist` 编译产物运行隔离 harness 负向检查；该检查 5/5 PASS，但范围仅为编译产物运行时，不能替代 NestJS 全应用运行态或 PG16 事务运行态。

## 2. 证据来源

脚本：

```text
docs/security/p0-a-resolve-unknown-containment/evidence/P0_A_R2_COMPILED_NEGATIVE_CHECK.js
SHA-256: 1b85ade039ac707342052d04b8f986a6491b146897547d513859e5daef5fb2e7
```

结果：

```text
docs/security/p0-a-resolve-unknown-containment/evidence/P0_A_R2_COMPILED_NEGATIVE_RESULT.json
SHA-256: cfd603f4f9d4fa81072c36f7ea434a5153a6cc1d5a04faa84bfe6af8878f3fc5
```

结果摘要：

```json
{
  "status": "PASS",
  "scope": "COMPILED_HARNESS_ONLY"
}
```

## 3. 负向场景明细

| 场景 | 输入要点 | 适配器 | 返回 | 状态 | posting | revocation |
|---|---|---|---|---|---:|---:|
| Binding 缺失 | binding=null，resolution=SUCCEEDED | `FailClosedUnknownRecoveryEvidenceAdapter` | `REFUND_AUTHORITATIVE_EVIDENCE_MISSING / NO_AUTHORITATIVE_BINDING` | UNKNOWN | 0 | 0 |
| Provider 权威证据缺失 | authoritative binding，fail-closed evidence | `FailClosedUnknownRecoveryEvidenceAdapter` | `REFUND_AUTHORITATIVE_EVIDENCE_MISSING / PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING` | UNKNOWN | 0 | 0 |
| 任意 64-hex digest | digest=`bbbb...bbbb` | `FailClosedUnknownRecoveryEvidenceAdapter` | `REFUND_AUTHORITATIVE_EVIDENCE_MISSING / PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING` | UNKNOWN | 0 | 0 |
| 调用方传 SUCCEEDED | resolution=SUCCEEDED，无权威证据 | `FailClosedUnknownRecoveryEvidenceAdapter` | `REFUND_AUTHORITATIVE_EVIDENCE_MISSING / PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING` | UNKNOWN | 0 | 0 |
| 重复恢复 | 同一请求并发 2 次 | `FailClosedUnknownRecoveryEvidenceAdapter` | fulfilled=0，rejected=2 | UNKNOWN | 0 | 0 |

全部场景均保持：

```text
status: UNKNOWN
ledgerStatus: NOT_ATTEMPTED
providerFundSource: UNKNOWN
```

未观察到：

- `GCOS_CASH_CLEARING` 写入；
- Ledger posting；
- entitlement revocation；
- 成功恢复或成功过账。

## 4. Provider 权威证据边界

本检查没有使用“权威 Provider 成功证据”测试桩来制造正向成功路径；所有场景使用生产默认 fail-closed 适配器。因此：

- 没有用 Mock 冒充真实 Provider 权威验证；
- 没有验证真实 Provider retrieve 合同；
- 没有验证真实签名、端点、字段或资金状态；
- P0-04 未关闭。

## 5. 并发与事务边界

重复请求场景在编译 harness 内验证“两次并发拒绝、零 posting”，但不能证明：

- PostgreSQL  advisory lock 跨进程行为；
- 数据库事务失败与重试；
- 过账成功但响应丢失；
- PG16 多进程并发恢复。

这些项目保持 `NOT_EXECUTED`。本任务未创建隔离数据库、未执行 Migration、未执行 SQL。

## 6. 与 NestJS 运行态的关系

当前负向测试使用当前官方 dist 的编译模块和 `FailClosedUnknownRecoveryEvidenceAdapter` 类，但不是从 NestJS 容器解析出的服务实例。原因是完整应用启动失败，详见：

```text
P0_A_R2_NESTJS_DI_INJECTION_VERIFICATION.md
```

因此这些结果只能作为支持性编译产物运行证据，不能把标题中的“运行态”提升为 NestJS 全应用运行态 PASS。
