# Migration 0026 — 精确变更说明与授权请求

任务：`GCOS-COMMERCIAL-V1-MERCHANT-OPERATIONS-CLOSURE-001` 后续数据库授权请求  
状态：**REQUESTED / NOT AUTHORIZED / NOT EXECUTED**  
本文件只描述拟变更内容与验收门禁。当前阶段未连接数据库、未执行 SQL、未创建或注册 Migration 0026、未修改角色或权限。

---

## 1. 请求范围总览

| 编号 | 变更项 | 原因 | 风险 | 是否含真实资金 |
|---|---|---|---|---|
| M26-A | 商户审核/KYB 状态与受限状态迁移 | 当前 `tenant_status` 仅 active/suspended/closed，无法表达 approve/reject/needs-info | 低：新增枚举值和受控函数；不改存量租户默认状态 | 否 |
| M26-B | Financial Ledger 只读列表 DEFINER 函数 | 0024 只有点查；14 张 financial 表对 `gcos_app` 无 SELECT | 中：必须最小权限，禁止绕开 RLS | 否 |
| M26-C | 平台运营权限位与退款 reader 入口 | 0007 无 refund/ledger/risk 权限位；平台退款列表需要专用 DEFINER | 中：权限扩张必须矩阵化 | 否 |
| M26-D | mock 订单退款 no-journal 策略 | `quoteId=null` / 无 journal 的订单在退款执行时 fail-closed | 中：需创始人选择业务策略 | 否（仅 Mock） |

明确不在本请求范围：钱包、余额、资金池、Payout、真实 Provider、真实资金、生产部署、结算周期或分账规则。

---

## 2. M26-A：商户审核/KYB 状态

### 拟变更

1. 扩展租户生命周期状态，使平台可以表达：
   - `pending_review`
   - `approved`
   - `rejected`
   - `needs_info`
   并保留现有 `active / suspended / closed` 运营状态语义。
2. 新增平台 DEFINER 函数：
   - `gcos_platform_merchant_review_list(token_hash)`
   - `gcos_platform_merchant_review_decide(token_hash, tenant_id, decision, reason_code, actor_id)`
3. `decide` 仅允许 `platform:merchant:suspend` 或新增审核权限位持有者；默认沿用现有最小权限位，直到 M26-C 授权新位。
4. 所有 decision 写入 `gcos_financial_write_audit()`，包含 tenantId、actorId、decision、reasonCode、policyVersion。
5. 商户 `review-status` API 从 `NOT_IMPLEMENTED` 切换为真实审核状态读取。

### 验收门禁

- 现有 active 商户默认行为不变。
- suspended 商户不能被审核接口误恢复为 active，除非显式 approval 决策。
- 跨租户 review 决策 fail-closed。
- 审计不可被 `gcos_app` 直接 UPDATE/DELETE。

---

## 3. M26-B：Ledger 只读列表 DEFINER 函数

### 拟变更

1. 新增只读列表函数：
   - `gcos_financial_list_events(tenant_id, scope, limit, cursor)`
   - `gcos_financial_list_journals(tenant_id, scope, limit, cursor)`
2. 函数 owner 为独立 financial reader owner，不使用 `gcos_app` 直读表。
3. 对 `gcos_app` 仅授予上述函数 EXECUTE；不授予任何 financial 表级 SELECT。
4. 平台原始 journal 查询使用单独平台 reader 角色或专用 DEFINER 平台入口；不得复用商户 tenant GUC 绕过 RLS。
5. 返回字段限制为运营所需最小集合：event/journal id、scope、status、amount、currency、digest、policyVersion、createdAt。

### 验收门禁

- `gcos_app` 对 14 张 financial 表 SELECT 仍为 0。
- 商户只能读本 tenant；平台 reader 只能读授权范围。
- 空 GUC / 伪造 tenant / cross-tenant cursor 均 fail-closed。
- 任何写操作入口均不存在。

---

## 4. M26-C：平台运营权限位与退款 reader 入口

### 拟变更

1. 在 `gcos_platform_role_permissions()` 或等价受控登记中加入：
   - `platform:refund:read`
   - `platform:refund:decide`
   - `platform:refund:submit`
   - `platform:refund:resolve`
   - `platform:ledger:read`
   - `platform:risk:read`
2. 默认分配：
   - admin：全部新位。
   - operator：read / decide / submit / resolve（不含敏感 step-up 之外的额外角色）。
   - viewer：仅 `platform:refund:read`、`platform:ledger:read`、`platform:risk:read`。
3. 新增平台退款 DEFINER 列表/点查函数，供平台 reader 角色使用：
   - `gcos_refund_platform_list(token_hash, tenant_id?, cursor?)`
   - `gcos_refund_platform_get(token_hash, refund_id)`
4. 迁移完成后，`PlatformRefundController` 可移除源码别名 workaround，改为专用权限位；但冻结 `PlatformGuard` 仍不得修改。
5. `CommercialPlatformGuard` 保留兼容映射，避免旧部署瞬时 403。

### 验收门禁

- 无 cookie → 401。
- viewer 不得调用 decide/submit/resolve → 403。
- 旧别名映射在迁移前后均可工作。
- 平台退款 reader 不能读取无关 tenant。
- 所有敏感操作仍需 password step-up。

---

## 5. M26-D：mock 订单退款 no-journal 策略

### 待裁决二选一

**方案 A：允许 no-journal fail-closed 退款。**  
对 `quoteId=null` 且无 journal 的历史 mock 订单，允许在显式 reasonCode 与审计下退款，但 `ledger_status=NOT_APPLICABLE`，不得标记为 POSTED。

**方案 B：禁止无 journal 订单退款。**  
要求所有可退款订单先补齐结算 journal；否则 API 稳定返回 `FINANCIAL_REVERSAL_JOURNAL_MISSING`。

### 建议

采用方案 B 作为默认安全策略；若创始人选择方案 A，必须在 Migration 0026 中加入不可变审计标记与运营风险提示。

---

## 6. 执行前置条件

必须先获得创始人书面授权，并明确：

1. 目标隔离数据库名称。
2. Migration 0026 Up/Down 是否均授权执行。
3. M26-D 选择方案 A 或 B。
4. 新平台权限位的最小角色矩阵。
5. 是否授权创建独立 platform refund / ledger reader DB 角色。

未满足以上条件时，本请求保持 `NOT EXECUTED`，源码继续以现有别名和 fail-closed 行为运行。

---

## 7. 请求结论

```text
MIGRATION 0026 AUTHORIZATION: REQUESTED
DATABASE / SQL / ROLE / PERMISSION CHANGE: NOT EXECUTED
REAL PROVIDER / REAL FUNDS / PRODUCTION: NOT AUTHORIZED
COMMERCIAL RELEASE STATUS: NOT READY
```
