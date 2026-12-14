# Post-E 安全闭环审计推荐修复顺序

任务编号：`GCOS-COMMERCIAL-V1-POST-E-SECURITY-CLOSURE-AUDIT-001`  
性质：只读审计后的建议，不构成实施授权  
基线：`GCOS_BACKUP_20261204_170702`  
当前状态：`F/G/H BLOCKED`、`COMMERCIAL RELEASE STATUS: NOT READY`

---

## 1. 使用原则

1. 本文件只定义依赖顺序和验收门禁，不授权任何源码、Migration、数据库、Provider 或生产环境变更。
2. 每一项实际实施前必须由创始人明确批准任务范围。
3. 只要存在实际代码变更，必须在变更前按 POLICY-004 创建并验证一份新的正式完整备份。
4. 同一连续代码任务原则上只创建一份新完整备份；普通文档只增量同步 CURRENT。
5. 不得把决策批准自动解释为实施授权。
6. 不得为了获得 PASS 降低验收标准。
7. 不得在本轮或后续轮次删除、清理或轮换历史备份，除非创始人另有明确指令。

---

## 2. 依赖总览

```text
[阶段 0] 编号命名空间 + M8 门禁定义
        │
        ├──> [阶段 1A] SEC-07 Webhook 验签与密钥轮换
        │                 │
        │                 └──> [阶段 1B] SEC-02 Provider retrieve / UNKNOWN 权威回查
        │                                 │
        │                                 └──> [阶段 1D] P0-04 resolveUnknown Binding 核验
        │
        ├──> [阶段 1C] SEC-03 Capability Registry 与全入口执行
        │                 │
        │                 └──> [阶段 2A] SEC-04 状态权威统一
        │
        └──> [阶段 2B] SEC-05 runtime mode guard
                          │
                          ├──> [阶段 2C] SEC-06 Provider 字段与枚举治理
                          └──> [阶段 2D] SEC-08 对账与人工调查

[阶段 3] SEC-09 审批证据链 + SEC-10 MUST 治理 + SEC-11 M8 证据复验
        │
        └──> F/G/H 重新评估（必须另行授权）
```

---

## 3. 阶段 0：治理编号与 M8 门禁定义（无代码变更）

目标：消除编号冲突，建立唯一可执行的发布证据清单。

### 0.1 SEC 编号命名空间

当前冲突证据：`CLOSURE_B5_B9_IMPLEMENTATION_ACCEPTANCE_REV3.md:148-160` 已占用 `SEC-01`～`SEC-12` 作为凭证静态扫描规则。

建议：

```text
SCAN-SEC-01 ... SCAN-SEC-12  凭证静态扫描规则
GOV-SEC-01 ... GOV-SEC-11    商业化安全治理规则
```

本审计中的 SEC-01～SEC-11 在后续文档中应写成 `GOV-SEC-xx`，避免自动检查错配。

### 0.2 M8 Go/No-Go 清单

至少包含：

- 实施任务编号、范围和冻结边界。
- typecheck / lint / format / test / build 结果。
- `verify:baseline` 结果和 baseline manifest 路径。
- 隔离 PG16 Migration Up/Down 与 fail-closed 证据。
- 真实浏览器主要流程、截图或录屏。
- 安全复审报告与缺口关闭状态。
- 未解决 P0/P1 明确列表。
- Git commit、tag 和恢复演练证据。
- 创始人签核栏与日期。

门禁文件缺失或任一项为 `SKIPPED / PENDING / UNKNOWN / NOT_VERIFIABLE` 时，M8 结果为 `NO-GO`。

---

## 4. 阶段 1A：SEC-07 Webhook 验签与密钥轮换

前置：阶段 0；创始人实施授权；POLICY-004 前置完整备份。  
范围：Webhook 接收、验签、时间窗、防重放、持久化、快速 ACK、密钥版本与轮换。

必须满足：

1. 使用 Provider 官方文档确认的签名算法和 header；不得猜测字段。
2. 验签失败不进入业务状态机，不触发履约、结算、退款或余额变化。
3. 事件原文在脱敏后持久化，`external_event_id` 唯一。
4. 重复事件无副作用；乱序事件不按到达时间覆盖新状态。
5. 支持多 secret 版本以完成在线轮换，轮换过程可审计。
6. 保留负向测试：错误签名、过期 timestamp、重放、缺失 header、轮换窗口。

不得复用内部 token 作为 Provider 验签替代。

验收：`GOV-SEC-07 = PASS`，且 G/H 门禁未因此产生新 P0。

---

## 5. 阶段 1B：SEC-02 Provider retrieve / UNKNOWN 权威回查

依赖：阶段 1A。  
范围：Provider adapter retrieve/query、UNKNOWN/conflict 恢复、本地证据与权威证据分层。

必须满足：

1. 本地 `is_authoritative: true` 只能用于本地快照语义，不得冒充 Provider 权威状态；命名和类型需修正。
2. UNKNOWN 状态在权威 retrieve 返回前保持不结算、不履约、不成功/失败通知。
3. `EVENT_ID_CONFLICT` 保留首次摘要，进入人工复核，禁止自动覆盖。
4. retrieve 返回状态时校验金额、币种、订单引用、Provider account reference 和租户一致性。
5. 若 Provider 不可用，保持 `NOT_VERIFIABLE` / fail-closed，不推断成功。

验收：`GOV-SEC-02 = PASS`，或外部依赖无法取得时保持 `NOT_VERIFIABLE` 且 F/H 继续阻断。

---

## 6. 阶段 1C：SEC-03 Capability Registry 与全入口执行

依赖：阶段 0；Provider 合同/API 证据可用。  
范围：capability registry、evidence refs、审批状态、corridor/merchant/category/currency/payment method 匹配、全入口 fail-closed。

必须覆盖的入口：

- 订单 / Quote / Checkout 前的支付资格检查。
- PaymentIntake 事件处理。
- Webhook 处理。
- 退款提交与 UNKNOWN 解决。
- 结算状态展示。
- 任何未来 payout 触发入口。

必须满足：

1. `getCapabilities()` 或等价入口返回唯一批准的 capability，否则 fail-closed。
2. GCOS KYB approved、Provider onboarding enabled、Provider capability active、Tenant active 是独立状态。
3. unknown/restricted/action_required/missing capability 一律拒绝 Live 交易。
4. capability 变更必须写审计，并记录 approver、version、evidence SHA。
5. 不虚构 Airwallex 字段、endpoint、国家覆盖或资金流。

验收：`GOV-SEC-03 = PASS`；没有 registry 或入口漏接一律 FAIL。

---

## 7. 阶段 1D：P0-04 resolveUnknown Binding 核验

依赖：阶段 1B；E Binding 模型。  
范围：`apps/api/src/refund/refund.service.ts:389-418`。

必须满足：

1. `resolveUnknown` 在修改 `providerFundSource` 或进入 `SUCCEEDED` 前读取订单权威 Binding。
2. Binding 必须属于同一 tenant、同一 order/order item、金额与币种一致、摘要匹配。
3. 无 Binding 时返回 `NO_AUTHORITATIVE_BINDING`，禁止设置 `GCOS_CASH_CLEARING`。
4. UNKNOWN 解决证据必须包含 Provider 权威回查结果或经批准的等效证据。
5. 审计记录包含 actor、reason code、generation、digest、Binding ID 和权威来源。

验收：定向负向测试覆盖缺失 Binding、跨租户、金额不一致、币种不一致、摘要不匹配、重复 resolve 和 generation 冲突。

---

## 8. 阶段 2：P1 状态与运营闭环

### 8.1 SEC-04 状态权威统一

- 以 0026 `merchant_review` 和 `tenant.status` 为 DB 权威，内存 KYB 仅作测试投影。
- 新增 Provider onboarding 与 Provider capability 独立状态。
- 支付资格读取所有独立状态，任何未知状态 fail-closed。

### 8.2 SEC-05 runtime mode guard

- 建立单一 `resolveRuntimeMode()`，覆盖所有支付/退款/Webhook/结算入口。
- `PROVIDER_MODE` 与 `B_PATH_ENABLED` 必须被实际消费，或删除死配置。
- Mock 与 Live 数据、事件、密钥、日志前缀和测试用例分离。

### 8.3 SEC-06 Provider 字段与枚举治理

- 建立 canonical field → Provider request/response/webhook path → API version → source doc SHA 的注册表。
- 冻结已批准枚举；`webhook.ts` 中候选值必须在 founder decision 后替换或明确保留为 OPEN。
- 状态变更需版本、迁移、兼容性和回滚证据。

### 8.4 SEC-08 对账与人工调查

- 在 `FinancialLedgerModule` 注册 `ReconciliationService` 与 adapter。
- 实现 Provider settlement report batch import、file SHA、batch id 唯一性。
- 实现三源差异检测和 reconciliation case。
- 差异永不 auto-post；人工审批、关闭理由和证据引用必须持久化。
- 增加平台人工调查 UI 或至少可审计的后台 case 流程。

---

## 9. 阶段 3：治理证据和 M8 复验

### 9.1 SEC-09 Live Capability 审批证据链

必须形成不可变链条：

```text
capability_id
  → provider legal entity / contract
  → official API doc version + SHA
  → webhook doc version + SHA
  → approval decision + approver + timestamp
  → enabled corridor / currency / method / category
  → revocation / expiry history
```

没有证据引用的 Live capability 一律 `DISABLED`。

### 9.2 SEC-10 AI Agent MUST 治理

- 建立 MUST 规则清单和 SHA-256 冻结文件。
- AI Agent 修改资金、租户边界、认证、Capability 或安全规则时必须暂停并提交 Decision Request。
- 修改后由独立复审确认，不得由实施 Agent 自行关闭。
- 规则清单变更必须有创始人批准、版本号和恢复点。

### 9.3 SEC-11 M8 复验

必须同时满足：

```text
M8 EVIDENCE COMPLETE: YES
P0 OPEN: 0
P1 BLOCKING H: 0
SEC-03: PASS
SEC-07: PASS
SEC-11: PASS
BROWSER E2E: PASS
GIT COMMIT/TAG: PRESENT
FOUNDER SIGN-OFF: PRESENT
COMMERCIAL RELEASE READINESS: ELIGIBLE FOR FINAL REVIEW
```

`ELIGIBLE FOR FINAL REVIEW` 不等于 `READY`；最终商业发布仍需创始人独立裁决。

---

## 10. F/G/H 重新开放条件

| 阶段 | 当前 | 最小重开条件 |
|---|---|---|
| F UNKNOWN Refund Recovery | BLOCKED | SEC-02、SEC-07、P0-04 关闭；有独立实施授权和 POLICY-004 备份。 |
| G Unified Platform Audit | BLOCKED | SEC-04、SEC-08、SEC-03 关闭；审计事件和人工 case 可追溯。 |
| H 完整运行态验收 | BLOCKED | 所有 P0、H 阻断 P1 关闭；M8 证据完整；创始人明确授权。 |

---

## 11. 本文件不授权事项

```text
SOURCE IMPLEMENTATION: NOT AUTHORIZED BY THIS DOCUMENT
MIGRATION / SQL EXECUTION: NOT AUTHORIZED BY THIS DOCUMENT
DATABASE CONNECTION: NOT AUTHORIZED BY THIS DOCUMENT
REAL PROVIDER / REAL FUNDS: NOT AUTHORIZED BY THIS DOCUMENT
PRODUCTION DEPLOYMENT: NOT AUTHORIZED BY THIS DOCUMENT
NEW FULL BACKUP: NOT AUTHORIZED BY THIS DOCUMENT
BACKUP DELETION: NOT AUTHORIZED BY THIS DOCUMENT
F/G/H IMPLEMENTATION: NOT AUTHORIZED BY THIS DOCUMENT
```

审计交付后停止，等待创始人集中审查并制定下一轮修复任务。
