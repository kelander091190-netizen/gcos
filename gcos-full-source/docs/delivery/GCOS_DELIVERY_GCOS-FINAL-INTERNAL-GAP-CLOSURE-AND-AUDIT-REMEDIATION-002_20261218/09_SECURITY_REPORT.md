# 09_SECURITY_REPORT — 认证、权限、租户隔离与高风险操作

## 1. 冻结资产复核

| 资产 | 实际路径 | SHA-256 前缀 | 结果 |
|---|---|---|---|
| session guard | `apps/api/src/auth/session.guard.ts` | `ae4ce7cd…` | MATCH，未修改 |
| platform guard | `apps/api/src/platform/platform.guard.ts` | `1f2cf6c2…` | MATCH，未修改（交接文档 `src/auth/` 为路径笔误） |
| PAY-SM | `packages/contracts/src/payment-state-machine.ts` | `b2eb4b06…` | MATCH，未修改 |

支付状态机、intent 白名单、退款语义、`payment.ts`/`webhook.ts`/`amount.ts` 均未改动。

## 2. MFA / Step-up

- `MFA_ENFORCEMENT_MODE` 保持 **shadow**，未切 enforce。
- 本轮 P0-3.1 已实施（源码 + 测试）：
  - Ticket 绑定请求体关键参数：`canonicalStepUpBinding()` 生成稳定 body 指纹，消费时校验，改参返回 `MFA_STEP_UP_BINDING_MISMATCH`。
  - 单次消费并发原子性：以 `Map.delete()` 为 CAS 点，独立 `consumed` ledger 记录已消费，25 并发测试恰好 1 成功。
  - 审计 sink：签发/消费均通过 `AccountSecurityService.auditStepUpEvent()` 写入真实 `auth_security_event`（append-only）。
  - TTL 环境变量 `GCOS_STEP_UP_TTL_MS` 保持生效。
  - `merchant_review_decision` 在 registry / policy / controller 三处元数据一致性专项测试通过。
- **仍 OPEN（DEC-04/05）**：进程内 Map 不跨实例共享（实测跨实例 `MFA_STEP_UP_INVALID`）；无显式运行时 kill switch；body 绑定当前为可选（未传 `requestBody` 时按旧 unbound 票兼容）。已生成 `STEP_UP_002_MULTI_INSTANCE_DECISION_EVIDENCE.md`，未擅自改为 Redis/DB。

## 3. 租户隔离 / RBAC / RLS

- 商户 RBAC 每请求重读 membership.role，OWNER 保护，邀请 TTL 7 天，真实投递 SUPPRESSED。
- 租户隔离：`boarding` / `merchant` / `buyer` 路径按 tenantId 限定；0066 隔离验证中跨用户/跨租户伪造 GUC 均 fail-closed（108/0）。
- 平台池 `PLATFORM_DATABASE_POOL` fail-closed；缺 `PLATFORM_DATABASE_URL` 拒绝启动，无共享池回退。
- 本轮账户关闭整改正在补充卖家侧检查与调用者身份复核（见 12_REMAINING_ISSUES 最终版）。

## 4. 依赖与敏感扫描（沿用交接基线，未声称本轮重跑）

- lockfile `21fe3d13…`；audit critical 0 / high 0 / moderate 4 / low 0（未删依赖、未关扫描）。
- 敏感扫描 21 条分诊 BENIGN（历史示例/测试夹具），真实凭据 0。

## 5. 边界检查

- 未接真实支付/退款/Provider/OAuth/身份/KYC 服务/邮件短信。
- 未操作真实资金，未执行生产 Migration / 部署。
- 未删除历史失败日志、备份、暂存目录、恢复点。
- `SYSTEM NOTIFICATION - NOT USER INPUT` 未作为授权。

## 6. 安全结论

`SECURITY_STATUS: PASS_WITH_GAPS`。无未闭合的可伪造平台 GUC 漏洞；DEC-01…DEC-07 相关 P0/P1 架构项仍 OPEN，未擅自实施。`COMMERCIAL_RELEASE=NOT_READY`。
