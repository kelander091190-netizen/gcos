# 05 — 可信续费事件边界

## 1. 结论

**TRUSTED_RENEWAL：PASS（边界保持，支付仍未接入）**

本轮未扩大商户端可信事件入口，未把模拟或平台手工事件冒充真实支付成功。

## 2. 商户边界

商户订阅接口只允许提交：

- `RENEW_START`

即“续费意图/开始”，不是续费成功事实。

商户不能提交：

- `RENEW_SUCCEEDED`
- `RENEW_FAILED`（作为可信事实）
- 任意 `event_key`
- 任意 `billing_period_key`
- 任意 `applied_renewal_keys`
- 任意 plan features / entitlements / usage limits

## 3. 内部可信边界

`RENEW_SUCCEEDED` 只能来自服务端内部可信来源：

- `apps/api/src/unified/trusted-renewal.ts`
- `apps/api/src/unified/internal-saas.controller.ts`

可信来源校验仍受平台 Guard 和角色白名单约束。非可信平台身份不在 trusted renewal sources 中，集成测试 case 03 明确验证。

## 4. 幂等边界保持

R1 已建立并本轮保持：

- `billing_period_key`
- `applied_renewal_keys`
- `event_key`
- 相关唯一约束
- PG16 续费幂等持久化

本轮新增的数据库级 reservation 使用独立 `quota_reservation.tenant_id + idempotency_key` 唯一约束，不复用、不削弱续费幂等键。

## 5. 模拟边界

当前事实模式仍为 `INTERNAL_SIMULATION`。完整表述应为：

```text
内部可信事件 → 幂等续费持久化 → 服务端权威 entitlement → 可信用量与配额
```

不应表述为：

```text
真实支付 → 真实扣款 → 真实续费
```

本轮未连接真实支付 provider，未触发真实扣款、退款或出款。

## 6. 验证

`phase38-r1-1-real-module.integration.test.ts`：

- case 01：商户无法伪造套餐权限。
- case 02：商户无法提交续费成功事实。
- case 03：非可信平台身份不在 trusted renewal sources。

R1 20 项 E2E 已回归，证明商户路径仍只接受意图。详见 `evidence/phase38-r1-e2e-regression*.log`。
