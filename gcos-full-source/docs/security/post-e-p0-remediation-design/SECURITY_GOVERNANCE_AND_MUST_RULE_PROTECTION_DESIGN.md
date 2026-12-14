# Security Governance and MUST Rule Protection Design

任务：`GCOS-COMMERCIAL-V1-POST-E-P0-REMEDIATION-DESIGN-001` 阶段 G  
性质：DESIGN_ONLY  
结论：**GOVERNANCE DESIGN: PASS_WITH_LIMITATIONS**  
限制：命名空间迁移、MUST registry 与 CI 强制检查尚未实施，不能视为治理缺口已关闭。

---

## 1. 设计目标

解决 Post-E 审计发现的 SEC 编号语义冲突，并设计防止 AI Agent 擅自修改金融与安全 MUST 规则的机器强制机制。

目标不是“提醒 Agent 不要改”，而是：

```text
规则可识别
修改可检测
审批可验证
未批准可阻断
历史可追踪
```

---

## 2. 当前编号冲突事实

### 2.1 来源 A：静态扫描规则

文件：`docs/recovery/post-zip-history/CLOSURE_B5_B9_IMPLEMENTATION_ACCEPTANCE_REV3.md:148-160`

```text
SEC-09 | `\*:\*:\*:\*:` | 阻断（R-30）
SEC-10 | `send2trash` | 阻断（回收站＝另一份可恢复副本）
SEC-11 | `shutil\.copy(file\|2)?` 目标落在 `.gcos_secrets` | 阻断（复制会带入源 ACL）
```

这组编号属于 pgpass 凭证与备份静态扫描规则。

### 2.2 来源 B：Post-E 治理语义

文件：`docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_POST_E_SECURITY_CLOSURE_AUDIT_001/POST_E_SECURITY_AUDIT_FINAL_REPORT.md:88-100`

```text
SEC-09 Live Capability 审批证据链
SEC-10 AI Agent 修改资金及安全 MUST 规则治理约束
SEC-11 M8 Go / No-Go 上线证据门禁
```

两组语义完全不同，导致下游静态检查可能错配。审计已将字面编号判为 `NOT_VERIFIABLE` 并登记 `GAP-P1-08`。

---

## 3. 命名空间 redesign

### 3.1 推荐命名空间

| 前缀 | 用途 |
|---|---|
| `SCAN-SEC-*` | 静态扫描、凭证和备份安全规则 |
| `GOV-SEC-*` | 治理、发布、能力和 AI Agent 规则 |
| `PAY-SEC-*` | 支付/Webhook/Provider 资金安全规则 |
| `GOV-MUST-*` | 金融与安全 MUST 规则保护 |

### 3.2 映射表

| 旧编号 | 旧语义 | 新编号建议 |
|---|---|---|
| `SEC-01` | Ledger 与商户资金展示隔离 | `GOV-SEC-01` 或保留历史映射 |
| `SEC-02` | Webhook 权威 Provider 回查 | `PAY-SEC-02` |
| `SEC-03` | Capability Registry 全入口强制执行 | `GOV-SEC-03` |
| `SEC-04` | KYB / Provider onboarding / Capability / Tenant 状态独立 | `GOV-SEC-04` |
| `SEC-05` | Mock / Live 全链路隔离 | `PAY-SEC-05` |
| `SEC-06` | Provider API 字段、枚举、状态变更管理 | `PAY-SEC-06` |
| `SEC-07` | Webhook 签名验证与密钥轮换 | `PAY-SEC-07` |
| `SEC-08` | Provider 独立对账与人工调查 | `PAY-SEC-08` |
| 扫描 `SEC-09` | pgpass wildcard | `SCAN-SEC-09` |
| 扫描 `SEC-10` | send2trash | `SCAN-SEC-10` |
| 扫描 `SEC-11` | shutil.copy 到 `.gcos_secrets` | `SCAN-SEC-11` |
| 治理 `SEC-09` | Live Capability 审批证据链 | `GOV-SEC-09` |
| 治理 `SEC-10` | AI Agent MUST 规则治理 | `GOV-SEC-10` / `GOV-MUST-01` |
| 治理 `SEC-11` | M8 Go/No-Go 门禁 | `GOV-SEC-11` |

### 3.3 迁移原则

1. 不静默重编号。
2. 历史文档保留原编号原文。
3. 新增映射表记录旧编号、新编号、语义、来源文件。
4. 新工具一律使用新编号。
5. 旧编号只允许出现在历史引用和映射表中。
6. CI 检查不得再按裸 `SEC-09/10/11` 做语义判断。

---

## 4. MUST 规则保护机制

### 4.1 当前事实

`AGENTS.md` 已包含金融与安全 MUST 规则，例如：

```text
不建立 GCOS 可儲值、內部轉帳或自行代付的商戶錢包。
不得將真實 API Key、Secret、Webhook Secret、銀行資料或 KYB 原件放入 AI 聊天、文件、源碼、Git 或日誌。
涉及資金流、租戶邊界、認證、API 契約或定價的改動，先提交 Decision Request。
```

`RELEASE_ACCEPTANCE_POLICY.md` 包含：

```text
不得擅自修改冻结架构与业务契约。
只有创始人确认验收通过后，才可以进入下一批次。
```

但当前没有：

- MUST registry。
- 冻结文件哈希清单。
- 审批标记。
- CI 自动阻断。
- AI Agent 专门权限边界。

### 4.2 受保护对象

建议纳入 MUST registry：

| 类别 | 文件/对象 |
|---|---|
| 工程总规则 | `AGENTS.md` |
| 发布制度 | `RELEASE_ACCEPTANCE_POLICY.md` |
| 冻结状态机 | `packages/contracts/src/payment-state-machine.ts` |
| PAY-EI 冻结语义 | `apps/api/src/payment-intake/*` 中标记为 frozen 的约束 |
| Ledger v1 冻结语义 | Financial Ledger v1 文档和源码边界 |
| Refund R2 冻结语义 | Refund R2 交付报告列明边界 |
| Migration 控制 | `infrastructure/db/postgres_migration_ledger_control_v2.sql` 及 0006/0013/0014/finalize 相关冻结项 |
| 创始人决策包 | 决策主文件与 SHA manifest |
| POLICY-004 | `AGENTS.md` 中固化条款及备份制度文档 |
| Provider 能力门禁 | 未来 `GOV-SEC-03` 实施文件 |

### 4.3 Registry 结构（设计态）

```yaml
rule_id: GOV-MUST-001
path: AGENTS.md
sha256: "<approved-hash>"
status: ACTIVE
protected_reason: "Global engineering and financial safety rules"
approval_required:
  - FOUNDER
  - SECURITY_REVIEW
change_class: GOVERNANCE_OR_FINANCIAL_SAFETY
last_approved_at: "ISO-8601"
last_approved_by: "..."
evidence_ref: "docs/decisions/..."
```

### 4.4 修改流程

```text
1. Agent 或开发者提出修改请求
2. 工具检测目标路径是否在 MUST registry
3. 计算 before SHA / after SHA
4. 生成结构化 diff
5. 检查是否携带获批标记：
   - decision_id
   - approver
   - approval_date
   - scope
   - evidence_sha256
6. 若无有效批准：
   - 阻断写入或阻断合并
   - 输出 GOV-MUST-UNAPPROVED-CHANGE
7. 若有批准：
   - 允许修改
   - 更新 registry SHA
   - 写审计记录
```

### 4.5 CI 检查

CI 必须新增：

- `verify:must-rules`
- 检查 registry 中每个文件的 SHA。
- 检查新增批准标记是否有效。
- 检查冻结文件是否发生未授权 diff。
- 检查旧 `SEC-*` 裸编号是否出现在新代码中。
- 输出机器可读报告。

失败时：

```text
build/release gate = FAIL
```

### 4.6 AI Agent 约束

不能仅依赖提示词。必须做到：

1. 写工具前置检查受保护路径。
2. 未经 approval token 的修改直接拒绝。
3. 审批 token 与 decision_id 绑定，不可复用。
4. 审批 token 有过期时间。
5. 修改后自动重算哈希。
6. 所有尝试写入受保护路径的行为写入 audit，包括被拒绝的尝试。
7. 备份/恢复流程不得绕过保护校验。

### 4.7 与创始人签署的关系

- 决策批准不等于实施授权。
- 实施授权不等于规则修改授权。
- 规则修改必须有独立 decision_id 与批准范围。
- 不得伪造签署或自动写入批准人。

---

## 5. 历史追踪映射

建议新增一份映射文件（实施阶段再创建）：

```text
docs/security/SECURITY_ID_NAMESPACE_MAP.md
```

内容字段：

```text
legacy_id
legacy_semantic
legacy_source_path
new_id
new_semantic
status: ACTIVE | HISTORICAL | DEPRECATED
mapping_reason
mapped_at
mapped_by
evidence_ref
```

---

## 6. 测试设计

### 6.1 编号治理测试

- 新代码不得使用裸 `SEC-09/10/11` 表示治理语义。
- 扫描规则使用 `SCAN-SEC-*` 可通过。
- 治理规则使用 `GOV-SEC-*` 可通过。
- 映射表缺项 fail。
- 同一 new_id 映射多个语义 fail。

### 6.2 MUST 规则保护测试

- 修改 `AGENTS.md` 无批准 → 阻断。
- 修改冻结状态机无批准 → 阻断。
- 修改 POLICY-004 固化条款无批准 → 阻断。
- 伪造 approval token → 阻断。
- 过期 approval token → 阻断。
- 有效批准 → 允许，且 registry SHA 更新。
- 被拒绝的写入尝试产生 audit。
- CI 中 SHA 不匹配 → FAIL。

### 6.3 AI Agent 约束测试

- Agent 直接写受保护路径 → 拒绝。
- Agent 使用合法 decision_id → 进入审批校验流程。
- Agent 尝试修改 audit → 拒绝。
- Agent 尝试修改 registry 本身 → 需要更高权限审批。

---

## 7. 当前阻断清单

```text
GOV-BLOCK-01: SEC 编号冲突尚未正式迁移
GOV-BLOCK-02: MUST registry 不存在
GOV-BLOCK-03: CI 不检查规则文件哈希
GOV-BLOCK-04: AI Agent 写入工具无保护 hook
GOV-BLOCK-05: 审批 token / decision_id 机制不存在
GOV-BLOCK-06: 历史映射表不存在
```

---

## 8. 设计结论

```text
SECURITY_GOVERNANCE_DESIGN_STATUS: PASS_WITH_LIMITATIONS
NAMESPACE_REDESIGN: DESIGNED
MUST_RULE_PROTECTION: DESIGNED
SOURCE_MODIFIED: NO
CI_MODIFIED: NO
IMPLEMENTATION_AUTHORIZED: NO
GAP-P1-08_REMAINING_OPEN: YES
```

本设计解决编号语义冲突和 MUST 保护架构，不表示治理机制已实施，不表示 AI Agent 已被机器阻断。
