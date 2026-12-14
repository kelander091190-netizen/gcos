# GCOS-MVP05-PAY-EI-001 — 定向源码修复最小决策请求

状态：`PENDING FOUNDER DECISION / NO SOURCE REPAIR AUTHORIZED`

来源任务：`GCOS-MVP05-PAYMENT-EVENT-PERSISTENCE-PG16-RUNTIME-VALIDATION-001`  
阻断发现：`PAY-EI-001 — 23505 constraint-name classification mismatch`  
发现文档：`../GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/PG16_RUNTIME_FINDING_PAY_EI_001.md`  
最终报告：`../GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/FINAL_ACCEPTANCE_REPORT.md`

本文件只提交决策请求，不改变源码、不改 Migration、不连接数据库、不执行 SQL、不连接 Provider、不触碰真实资金。当前授权仅完成 PG16 隔离运行态验证；PAY-EI-001 的源码修复需要单独批准。

---

## 1. 已确认事实

1. `apps/api/src/payment-intake/payment-event-normalizer.ts:151` 构造确定性 L1 key：
   ```ts
   l1Key: `${provider}:${externalEventId}`,
   ```
2. `infrastructure/db/0023_payment_event_intake.sql` 中 `provider_event_inbox.l1_key` 是主键：
   ```sql
   CONSTRAINT provider_event_inbox_pkey PRIMARY KEY (l1_key)
   ```
3. 同一张表另有结构唯一约束：
   ```sql
   CONSTRAINT provider_event_inbox_l1_uq UNIQUE (provider, external_event_id)
   ```
4. 真实重复投递先命中主键：`provider_event_inbox_pkey`。
5. `apps/api/src/payment-intake/postgres-payment-intake.store.ts:41-49` 仅把 `provider_event_inbox_l1_uq` 识别为 `providerEventL1`。
6. `apps/api/src/payment-intake/postgres-payment-intake.store.ts:697-698` 只在分类结果等于 `providerEventL1` 时进入重复/冲突处理：
   ```ts
   const constraint = classifyPgUniqueViolation(error);
   if (constraint !== PAY_EI_CONSTRAINTS.providerEventL1) throw error;
   ```
7. Result: 真实重复投递不会转为 `DUPLICATE`；冲突 payload 不会转为 `EVENT_ID_CONFLICT`。PAY-EI 运行态幂等与 DEC-003-1 冲突隔离失败。

---

## 2. 为什么现有测试未发现

- `postgres-payment-intake.store.test.ts` 的 Fake Pool 直接模拟抛出：
  ```ts
  { code: '23505', constraint: PAY_EI_CONSTRAINTS.providerEventL1 }
  ```
  即 `provider_event_inbox_l1_uq`。
- PG16 真实路径使用确定性 `l1_key`，重复投递先命中 `provider_event_inbox_pkey`。
- 因此源码 Fake Pool 测试 PASS 但运行态 FAIL。这是测试模型与真实 PostgreSQL 约束命中顺序不一致，不是 PAY-SM 状态机错误。

---

## 3. 修复方案选项

### 选项 A — 推荐：仅扩展 adapter 的 L1 约束分类

修改范围：

```text
apps/api/src/payment-intake/postgres-payment-intake.store.ts
apps/api/src/payment-intake/postgres-payment-intake.store.test.ts
```

拟议最小改动：

1. 在 `PAY_EI_CONSTRAINTS` 中新增明确的身份主键约束名，例如：
   ```ts
   providerEventL1Pk: 'provider_event_inbox_pkey'
   ```
2. 在 `commitIntakeInTransaction()` 中把以下两者都作为 L1 identity collision 处理：
   - `provider_event_inbox_l1_uq`
   - `provider_event_inbox_pkey`
3. 保持既有后续逻辑不变：
   - 用 `(provider, external_event_id)` 读取既有记录；
   - 比较 `first_digest`；
   - 相同摘要 → `DUPLICATE`；
   - 不同摘要 → `EVENT_ID_CONFLICT`；
   - 创建 `event_conflict_record` 与告警意图；
   - `fulfillment_signal = NONE`；
   - 不覆盖首次摘要；
   - 不改写 payment state / transition audit / alert（重复场景）；
   - 不修改 PAY-SM reducer。

优点：

- 不改 Migration 0023；
- 不改冻结 Migration 0001–0022；
- 不改 RLS、DEFINER、grant、索引、约束；
- 不改支付状态机或资金语义；
- 修复面最小、可回归、可审计；
- 与真实 Postgres 约束命中顺序一致。

风险与约束：

- 不得把其他表的 `_pkey` 宽泛识别为 PAY-EI L1；必须只识别 `provider_event_inbox_pkey`。
- 不得删除任何证据表行让 Down 通过。
- 不得把 `DUPLICATE` 或 `EVENT_ID_CONFLICT` 当作履约授权。

### 选项 B — 改变插入路径，让 `l1_uq` 先命中

例如让 `l1_key` 随机化，依赖 `(provider, external_event_id)` 唯一约束作为主身份。

不推荐：会改变持久化身份模型，可能需要数据迁移或兼容策略，扩大到 Migration/语义变更，超出当前最小修复目标。

### 选项 C — 不修复，保持 PAY-EI 运行态接受失败

- `PAY-EI INTEGRATION STATUS` 继续为失败；
- 不得宣称 PAY-EI/PG16 验收通过；
- 商业发布继续 `NOT READY`。

---

## 4. 建议授权范围（若批准选项 A）

### 4.1 允许

1. 仅修改上列两个 PAY-EI adapter/测试源码文件。
2. 运行不连接数据库的源码测试、类型检查、构建检查。
3. 在创始人另行确认后，可在同一专用隔离 PG16 库 `gcos_mvp05_rt_down_test` 做定向复验：
   - 0023 保持 `UP CURRENT`；
   - 不执行 0023 Down；
   - 不删除任何证据；
   - 不创建新 Migration；
   - 不连接生产或真实 Provider。
4. 生成定向修复报告和证据索引。
5. 执行 P0 非破坏性备份 `--no-prune`。

### 4.2 禁止

- 不修改 `payment-state-machine.ts`、`payment.ts`、`webhook.ts`、`amount.ts`、`order.service.ts`。
- 不修改 0001–0023 Migration SQL。
- 不修改 ledger control SQL、baseline extension 或已记录 attempt 状态。
- 不删除 `provider_event_inbox`、`event_conflict_record`、`payment_state_transition_audit`、`recovery_audit` 中的证据。
- 不连接生产数据库、真实 Provider、真实资金、退款或结算。
- 不把隔离 PG16 PASS 表述为生产就绪或商业发布批准。
- 不修改冻结 `finalize` 签名、intent 白名单或 D-7 冻结决策。

---

## 5. 验收标准（选项 A 获批后）

1. `classifyPgUniqueViolation()` 对 `provider_event_inbox_pkey` 与 `provider_event_inbox_l1_uq` 均返回已识别的 PAY-EI 身份冲突约束。
2. Fake Pool 测试新增/覆盖：
   - pkey 命中 → `DUPLICATE`；
   - pkey 命中且摘要不同 → `EVENT_ID_CONFLICT`；
   - l1_uq 既有行为保持；
   - 非 PAY-EI 23505 仍 fail-closed。
3. PAY-EI 定向测试全部 PASS；API typecheck PASS；全仓 typecheck 6/6 PASS。
4. 若获授权执行 PG16 定向复验：
   - 真实重复投递命中 `provider_event_inbox_pkey` 后正确返回 `DUPLICATE`；
   - 同 `external_event_id` 不同内容返回 `EVENT_ID_CONFLICT`，首次摘要保留；
   - 不产生履约授权；
   - 0023 ledger 状态不因源码修复改变。
5. 冻结文件 SHA 与当前基线一致。
6. 最终报告明确：
   ```text
   PAY-EI-001: CLOSED（仅在完成修复与复验后）
   COMMERCIAL RELEASE: NOT READY
   ```

---

## 6. 创始人决策请求

请选择一项：

1. `批准选项 A` — 允许定向源码修复 + 离线验证；PG16 定向复验是否包含在同一批准内请明确写明。
2. `批准选项 B` — 改变插入路径；需另行提供 Migration/语义变更评估后再执行。
3. `批准选项 C` — 不修复，保持 `PAY-EI INTEGRATION STATUS: RUNTIME VALIDATION FAILED`。

当前状态：

```text
DECISION: PENDING FOUNDER DECISION
PAY-EI SOURCE REPAIR: NOT AUTHORIZED
PG16 REVALIDATION: NOT AUTHORIZED
PAY-EI-001: OPEN — BLOCKING FOR PAY-EI RUNTIME ACCEPTANCE
COMMERCIAL RELEASE: NOT READY
```
