# Migration 影响清单与回滚方案（Phase 3.1 待批准）

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-OPERATIONAL-P0-DECISION-001`

状态：`PENDING FOUNDER DECISION`

重要声明：本决策包**未创建、未注册、未执行任何 Migration**。下列编号为建议编号，实际实施时必须以 Migration Ledger 的下一个合法序号为准。

## 1. 拟议 Migration 清单

| 建议编号 | 名称 | 关联决策 | 性质 | 破坏性 | 前置 |
|---|---|---|---|---|---|
| 0027 | `commercial_v1_kyb_and_audit_successor` | DR-P31-01/03/05/06/08 | 附加列 + 新函数 + GRANT | 低/中 | 创始人批准；POLICY-004 前置备份 |
| 0028 | `commercial_v1_refund_evidence_binding` | DR-P31-02/04 | 新表 + 新函数 + 支付/财务调用链 | 高 | 0027 可选；财务政策批准；隔离 PG16 全链路验收 |

不拟修改：

- 0001–0026 任何历史 Migration。
- `postgres_migration_ledger_control_v2.sql` 及权威 V2 控制 SQL。
- 0006/0013/0014/finalize 签名和 intent 白名单。
- 0024 Financial Ledger、0025 Refund Lifecycle 的函数签名与语义。

## 2. Migration 0027 影响清单

### 2.1 结构变更

附加到 `public.merchant_review`：

```sql
submission_count INT NOT NULL DEFAULT 0
last_submitted_at TIMESTAMPTZ
last_submission_note TEXT
```

历史数据回填：

- 有可信 `MERCHANT_REVIEW_SUBMIT` / `MERCHANT_REVIEW_RESUBMIT` 审计证据的，按事件计数；
- 无证据的一律 `submission_count=1`、`last_submitted_at=created_at`；
- 不得根据经验推断“重提次数”。

### 2.2 新函数

| 函数 | 权限门 | Owner | 作用 |
|---|---|---|---|
| `gcos_merchant_review_ensure(CHAR(26))` | tenant/user 上下文 + OWNER membership | `gcos_commercial_v1_definer` | 新租户 KYB 行初始化 |
| `gcos_merchant_review_submit(CHAR(26), TEXT, INT)` | tenant/user 上下文 + OWNER membership | 同上 | 提交/重提 |
| `gcos_platform_merchant_review_get(TEXT, CHAR(26))` | `platform:merchant:read` | 同上 | 精确查询 |
| `gcos_platform_merchant_review_decide_v2(TEXT, CHAR(26), TEXT, TEXT, CHAR(26))` | `platform:merchant:suspend` | 同上 | 带 reasonCode 审计 |
| `gcos_platform_audit_unified_list(TEXT, TEXT, CHAR(26), TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INT, TEXT)` | `platform:audit:read` | 同上 | 统一审计 |

### 2.3 权限变更

- 不授予 `gcos_app` 对 `merchant_review` 的 INSERT/UPDATE/DELETE。
- 只授予新函数 EXECUTE 给 `gcos_app`。
- 从 PUBLIC、非授权平台角色 REVOKE ALL。
- `gcos_commercial_v1_definer` 新增 `platform_audit_log`、`refund_audit_log` SELECT；`financial_audit_log` SELECT/INSERT 沿用 0026。
- 不新增 LOGIN reader role（沿用 D-5 token-hash DEFINER 模式）。

### 2.4 应用变更依赖

- `auth.service.register()` 在 tenant/membership 插入后调用 ensure。
- `merchant-operations.service` 返回新字段。
- platform controller 改调用 decide_v2 与精确 get。
- audit controller/page 改用统一函数。

### 2.5 Down 方案

1. 应用先回滚到旧 API/页面，不再调用新函数。
2. 确认没有应用依赖新列。
3. `DROP FUNCTION` 新增函数并 REVOKE 精确 GRANT。
4. 删除附加列：
   ```sql
   ALTER TABLE public.merchant_review
     DROP COLUMN IF EXISTS last_submission_note,
     DROP COLUMN IF EXISTS last_submitted_at,
     DROP COLUMN IF EXISTS submission_count;
   ```
5. 不删除 `merchant_review` 表、数据、RLS 或 0026 原函数。
6. 不回填或删除历史审计。
7. 若发现新审计或页面仍依赖列，Down 必须 fail-closed 停止。

风险：删除附加列会丢失提交轮次显示能力，但不破坏 KYB 状态本身。执行前必须完成 POLICY-004 正式备份。

## 3. Migration 0028 影响清单

### 3.1 结构变更

新增 `public.refund_settlement_evidence_binding`，字段见 `MOCK_REFUND_EVIDENCE_CHAIN_DESIGN.md`。

- FORCE RLS；
- owner `gcos_commercial_v1_definer`；
- tenant policy 使用 `public.gcos_tenant_id()`；
- 平台只读通过 DEFINER 函数，不给 app 直接写权限；
- 主键 `(tenant_id, order_id)`；
- 禁止历史订单批量回填。

### 3.2 新函数

| 函数 | 作用 |
|---|---|
| `gcos_refund_load_order_context_v2(TEXT, TEXT)` | 按 binding 读取退款上下文，fail-closed |
| `gcos_refund_verify_evidence(TEXT, CHAR(26), CHAR(64))` | UNKNOWN 恢复的权威证据核验 |

### 3.3 支付/结算调用链变更

- 公开购买页改为 Cart/Quote/Checkout 权威链路。
- `OrderSettlementLedgerAdapter.markPaidOnce` 在获批零费率策略下同事务写 journal 与 binding。
- 退款 repository 改用 v2 context。
- `resolveUnknown` 改为 binding digest 核验。
- 旧普通 Mock 订单继续 422，不回填。

### 3.4 数据库风险

- 同事务写 binding 失败必须回滚整个支付授予。
- journal 冲正后 binding 自动失效。
- 不允许跨 tenant、跨 order、跨 quote 的绑定。
- 不允许更新 binding；如证据变化，需新记录与明确状态机路径。

### 3.5 Down 方案

1. 应用先回滚：
   - 公开购买页退回原路径或明确不可用；
   - 退款恢复路径退回 fail-closed；
   - repository 不再调用 v2。
2. 检查是否存在由 v2/binding 支持创建的退款记录。
3. 若存在相关退款记录：
   - Down 必须 fail-closed，不删除 binding；
   - 由人工迁移/财务裁决处理。
4. 若无相关记录：
   - DROP v2 函数；
   - REVOKE GRANT；
   - DROP binding 表；
   - 不改 0024/0025 表和历史数据。
5. 已写 financial_event/journal 不删除、不冲正，除非另有财务批准。

风险：此 Down 不能自动撤销已经发生的财务事实。它只撤销未来入口，不伪造回滚。

## 4. Ledger 与执行门禁

实施时必须：

1. 在权威工作区创建 Up/Down 源文件；
2. 计算并登记 SHA-256；
3. 在 V2 ledger 注册为合法 successor；
4. 在隔离 PG16 目标库执行；
5. 分别验证 Up 与 Down；
6. 记录 attempt、generation、result；
7. 不得在失败后手工改账本伪造 PASS；
8. 不得在生产库或未授权库执行。

## 5. 前置备份

任何实施前必须按 `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004`：

- 只从 `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127` 创建正式 `GCOS_BACKUP_*`；
- 验证 SHA、ZIP CRC、恢复抽样、完整性；
- 成功后才设置 CURRENT；
- 普通设计文档不触发新备份；
- 不在备份 ZIP 内开发。

## 6. 冻结边界不变式

- 不修改 `packages/contracts/src/payment-state-machine.ts`。
- 不修改 `payment.ts` / `webhook.ts` / `amount.ts`。
- 不修改 0006/0013/0014/finalize 签名或 intent 白名单。
- 不修改 0024/0025 SQL 文件。
- 不新增真实 Provider、资金、钱包、payout。
- 不改变 `platform:refund:resolve` 仅 OWNER/ADMIN 的矩阵。

## 7. 当前状态

```text
MIGRATION_0027_CREATED: NO
MIGRATION_0027_REGISTERED: NO
MIGRATION_0027_EXECUTED: NO
MIGRATION_0028_CREATED: NO
MIGRATION_0028_REGISTERED: NO
MIGRATION_0028_EXECUTED: NO
AUTHORIZATION: PENDING FOUNDER DECISION
```

---

# 修订 R2 — Identity Verification Migration 影响与回滚

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-VERIFICATION-EXTENSION-001`

文档版本：`REV-R2-20261204`

状态：`DESIGN ONLY / PENDING FOUNDER DECISION`

本修订只评估影响，不创建、不注册、不执行任何 Migration。

## R2-1. 不得合并为一个 Migration

身份核验体系不应直接假定全部属于同一个 Migration。建议按风险边界拆分，编号为示意，实际以 Migration Ledger 下一个合法序号为准：

| 建议阶段 | 内容 | 风险 |
|---|---|---|
| M-ID-1 | 企业主体与自然人主体表 | 中 |
| M-ID-2 | UBO / Director / LegalRep / AuthorizedRep 关系表 | 中 |
| M-ID-3 | VerificationCase / Decision / ReviewHistory | 中/高 |
| M-ID-4 | VerificationEvidence 元数据表 | 高 |
| M-ID-5 | IdentityAccessAudit 与统一审计来源扩展 | 高 |
| M-ID-6 | Provider adapter 配置元数据（仅在合同后） | 高 |

不得因为方便而把身份主体、证据元数据、Provider 配置和权限提升合并在同一 Migration。

## R2-2. 可能需要的新对象

- `identity_subject` / `merchant_entity` / `natural_person`
- `identity_relationship`
- `verification_case`
- `verification_evidence`
- `verification_decision`
- `identity_review_history`
- `identity_access_audit`
- 只读 DEFINER 函数：案件读取、关系读取、审计投影
- 受控写入 DEFINER 函数：案件状态、决策、访问审计

不修改：

- `merchant_review` 的自然人状态语义；
- `file_object` 的 `purpose`；
- 0001–0026 历史 SQL；
- PAY-SM、PAY-EI、Financial Ledger、Refund Lifecycle。

## R2-3. 身份文件存储影响

- 不向 `file_object` 增加身份文件用途；
- 不使用普通 MinIO 商品 bucket 与 presigned download 路径；
- 需要独立 bucket/prefix、独立密钥、独立审计；
- 数据库只保存引用、摘要、版本、key ref、policy version；
- 文件内容与元数据必须能通过 evidence id 对应，但不进入普通商品下载体系。

## R2-4. 权限与 DEFINER 评估

当前不修改任何角色、权限或 DEFINER。未来如实施，必须：

- 不向 `gcos_app` 授予身份文件对象直接读权限；
- 不向 PUBLIC 授予新函数 EXECUTE；
- 平台身份审核按权限位和 step-up；
- 受控读取函数固定 `search_path`；
- 所有访问写审计；
- 不因 KYC/KYB 通过新增资金权限。

## R2-5. Down 与 fail-closed

- 应用先停止身份流程，再执行 Down；
- 有未完成或已决策案件时，Down 必须 fail-closed；
- 不删除审计与复核历史，除非法律与创始人明确批准；
- 文件内容删除需受保留策略约束，不因 Down 自动硬删；
- Provider 配置 Down 不得删除 Provider 侧事实，只移除 GCOS 本地映射；
- 不修改或冲正任何 Financial Ledger / Refund 记录。

## R2-6. 当前状态

```text
IDENTITY_MIGRATION_FILES_CREATED: NO
IDENTITY_MIGRATION_REGISTERED: NO
IDENTITY_MIGRATION_EXECUTED: NO
IDENTITY_STORAGE_CONFIG_CHANGED: NO
IDENTITY_ROLE_PERMISSION_DEFINER_CHANGED: NO
REAL_IDENTITY_DOCUMENT_PROCESSED: NO
AUTHORIZATION: PENDING FOUNDER DECISION
```
