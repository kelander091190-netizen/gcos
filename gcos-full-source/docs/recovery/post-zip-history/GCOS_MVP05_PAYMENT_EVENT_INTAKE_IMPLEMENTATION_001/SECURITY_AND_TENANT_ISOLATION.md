# PAY-EI 安全与租户隔离结果

## 1. 静态边界

- 新代码只位于 `apps/api/src/payment-intake/`；
- 未新增 SQL / Migration 文件；
- 未连接数据库或 Provider；
- 未读取、生成或使用真实密钥；
- 未调用 Live API；
- 未创建钱包、托管本金或执行退款；
- 未修改 PAY-SM 与冻结订单入口。

静态扫描仅在注释中出现“Provider Live API / real funds / Mock Sandbox only”等否定性声明；未发现 API key、private key 或真实 Provider endpoint。

## 2. 租户隔离

- `PaymentIntakeService.ingest()` 第一步调用 `TenantGate.assertTenant(raw.tenant_id)`；
- 测试使用 `TENANT_A` 与 `TENANT_B`，跨租户事件直接抛出 `TENANT_MISMATCH`；
- 断言事件数、状态数均为 0，证明失败前无副作用；
- `ProviderEventRecord`、`PaymentStateRecord`、`TransitionAuditRecord`、`AlertRecord`、`PaymentOperationRecord`、`WorkerTaskRecord` 均携带 `tenant_id`；
- store 查询按 tenant 过滤，跨租户读取不会返回记录。

## 3. 证据信任

已修复“事件自带证据自证”风险：

```text
修复前：expected = provider.getEvidence(...) ?? normalized.expected
修复后：expected = provider.getEvidence(...) only
```

新增测试证明：当 expected provider 返回 null 时，即使事件自身携带 `is_authoritative=true` 的完整证据，也返回 `EXPECTED_EVIDENCE_MISSING`，不落库、不 settlement。

## 4. 履约边界

- `CANDIDATE` 仅为事实信号；
- 只有 `APPLIED + CANDIDATE + fact.to=succeeded` 才调用 settlement port；
- settlement port 由外部注入，PAY-EI 不直接写订单；
- 真实 adapter 必须按业务键幂等，防止 commit 后更新 operation 失败导致重复调用。

## 5. 告警幂等边界

- outbox 入队按 `dedupe_key` 去重；
- delivery 使用 lease + generation fencing；
- 旧 lease 不能覆盖新租约；
- 外部通知接收端若不支持幂等键，仍可能重复通知；本实现不宣称 exactly-once。

## 6. 冻结文件 SHA

| 文件 | SHA-256 |
|---|---|
| `payment-state-machine.ts` | `10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869` |
| `payment.ts` | `fda2df1748438add559a8d6991119ad7a5d528c18f7a60c32adced86582e8d09` |
| `webhook.ts` | `0e4a98e207a31ca223c92f9b5fbe57e7958cac36a2d86069eecddf8af03ee722` |
| `amount.ts` | `608a46c926c73fe00452b82434a3b87ef2843a6ef5d215117012acd1b816eb07` |
| `order.service.ts` | `9436e9f3ce0a0fd2d25e046540fae2e827ac46847413e8c343a2fac52fa881a2` |

全部与既有基线一致，未修改。

## 7. 真实环境状态

```text
REAL DATABASE: NOT CONNECTED
REAL PG16 CONCURRENCY TESTS: NOT RUN
REAL PROVIDER SANDBOX: NOT CONNECTED
REAL PROVIDER LIVE: NOT AUTHORIZED
REAL FUNDS / REFUNDS / WALLETS: NOT AUTHORIZED
```
