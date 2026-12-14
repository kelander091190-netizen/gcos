# P0 Remediation Dependency and Priority Matrix

任务：`GCOS-COMMERCIAL-V1-POST-E-P0-REMEDIATION-DESIGN-001`  
性质：DESIGN_ONLY  
结论：**DEPENDENCY MATRIX: PASS**  
说明：本矩阵只定义依赖关系、实施优先级和阻断条件，不授予实施权限。

---

## 1. 优先级原则

排序依据：

1. 先建立发布与治理门禁，避免后续变更在不可判定状态下推进。
2. 再修复可直接导致错误金融状态推进的 `resolveUnknown`。
3. 同步建立 Capability Registry 抽象，因为 Webhook、Retrieve、UNKNOWN recovery 都依赖它。
4. Webhook 验签与 Provider Retrieve 的具体实现依赖正式 Provider 文档。
5. P1/P2 不因 P0 设计完成而关闭；作为并行依赖或后续阶段登记。

推荐顺序：

```text
阶段 0：治理编号与 M8 门禁定义
阶段 1A：resolveUnknown 本地 Binding 证据链
阶段 1B：Capability Registry 抽象与 enforcement 点
阶段 1C：M8 可执行门禁实施
阶段 2A：Webhook 通用安全链（等 Provider 合同）
阶段 2B：Provider Retrieve / UNKNOWN 权威恢复（等 Provider 合同）
阶段 3：全入口覆盖、负向测试、M8 复验
F/G/H：仍不自动授权
```

---

## 2. 可先行完成的设计与工程项

以下项可在当前源码和 E 基线上设计；若要实施仍须单独授权和 POLICY-004 完整备份。

| 项 | 当前可设计内容 | Provider 依赖 | 数据库依赖 |
|---|---|---:|---:|
| 本地 Binding 关联和租户校验 | 是 | 否 | 可能无需 Migration，需实施时确认 |
| `resolveUnknown` 状态机 | 是 | 否 | 否 |
| Capability Registry 抽象与调用点清单 | 是 | 能力精确枚举待定 | 是，实施时确认 |
| M8 门禁架构 | 是 | Provider 证据输入项可先定义 | 否 |
| MUST 规则保护机制 | 是 | 否 | 否 |
| SEC 编号命名空间映射 | 是 | 否 | 否 |
| 测试矩阵与负向场景 | 是 | Provider 错误码待定 | 部分 PG16 |

---

## 3. 必须等待 Provider 资料的设计细节

| 依赖 | 阻断内容 | 关联项 |
|---|---|---|
| Webhook 签名算法 | 验签实现、Header、编码 | P0-02 |
| Webhook 时间戳字段与窗口 | freshness 检查 | P0-02 |
| Webhook 密钥轮换协议 | keyVersion、过渡期、撤销 | P0-02 |
| Retrieve API | endpoint、认证、请求/响应字段 | P0-04 / P1-01 |
| Provider 状态枚举 | SUCCESS/FAILED/PENDING/UNKNOWN/CONFLICT 映射 | P0-04 / P1-04 |
| Provider 商户账户绑定 | accountRef 与 tenant 匹配 | P0-03 |
| Provider 能力审批证明 | LIVE capability evidence | P0-03 / P1-06 |
| 退款/结算/对账契约 | 资金事实、差异处理 | P1-05 / 后续 H |
| Payout 能力范围 | 是否允许、审批与边界 | P0-03 / P1-06 |

状态统一标记：

```text
BLOCKED_BY_PROVIDER_CONTRACT
```

---

## 4. P0 依赖关系

| P0 | 目标 | 前置依赖 | 被依赖 | 可先实施部分 | 阻断部分 |
|---|---|---|---|---|---|
| P0-01 M8 门禁 | 可执行 Go/No-Go | 基线、Git、浏览器 E2E、P0 状态 | F/G/H、发布 | 门禁架构、状态模型、检查项定义 | Git 仓库、baseline、浏览器环境、创始人签核流程 |
| P0-02 Webhook 安全 | 验签、时间窗、防重放、轮换 | Provider Webhook 合同、Capability Registry | P0-04 的 Provider 回查输入、P1-04 | 通用接口、失败关闭、审计、测试场景 | 具体算法、Header、密钥协议、状态枚举 |
| P0-03 Capability Registry | 默认拒绝、全入口强制 | 能力清单、账户证据、审批 | P0-02、P0-04、Webhook、Retrieve、Worker | 数据模型、enforcement 接口、调用点清单、负向测试 | LIVE 能力启用、Provider 精确枚举、合同证据 |
| P0-04 resolveUnknown | Binding + Provider 权威证据链 | 本地 E Binding、Capability、Retrieve | M8 安全门禁、F/G/H | Binding/tenant/order/amount/currency/digest 校验、禁止写 GCOS_CASH_CLEARING | Provider 当前状态确认、资金事实授权 |

---

## 5. 实施阶段详细矩阵

### 阶段 0：治理与门禁定义

| 工作 | 交付 | 依赖 | 阻断 |
|---|---|---|---|
| SEC 编号命名空间 | `SECURITY_GOVERNANCE_AND_MUST_RULE_PROTECTION_DESIGN.md` | 无 | 实施需文档治理授权 |
| M8 架构 | `M8_EXECUTABLE_RELEASE_GATE_DESIGN.md` | 无 | 实施需 Git/baseline/E2E 环境 |
| P0 调用点清单 | `P0_SOURCE_BASELINE_AND_CALLSITE_INVENTORY.md` | 无 | 已完成 |

### 阶段 1A：`resolveUnknown` 本地证据链

| 工作 | 依赖 | 失败关闭 |
|---|---|---|
| 读取 Binding | E 0027 Binding | Binding 缺失 → NEEDS_REVIEW |
| 校验 tenant/order | 当前退款记录与 RLS | 不匹配 → NEEDS_REVIEW |
| 校验 amount/currency | Binding + refund record | 不匹配 → NEEDS_REVIEW |
| 校验 digest | Binding digest + refund record | 不匹配 → NEEDS_REVIEW |
| 禁止 `GCOS_CASH_CLEARING` | 设计约束 | 任何失败不得写 |
| audit | 现有 audit 机制 | 缺 audit 则 fail |

### 阶段 1B：Capability Registry 抽象

| 工作 | 依赖 | 失败关闭 |
|---|---|---|
| Registry 数据模型 | 实施授权 | 无记录 deny |
| enforcement 接口 | 实施授权 | 查询异常 deny |
| 接入退款/Webhook/Worker | 调用点清单 | 未接入不得标记 covered |
| decisionId audit | audit 机制 | 无 decisionId deny |

### 阶段 1C：M8 门禁

| 工作 | 依赖 | 失败关闭 |
|---|---|---|
| baseline 重建 | 基线授权 | manifest 缺失 NO_GO |
| Git 仓库与 tag | 版本治理授权 | 非 Git NO_GO |
| 浏览器 E2E | 浏览器环境 | 无截图/录屏 NO_GO |
| 门禁输出 JSON/MD | 架构设计 | 证据不一致 NO_GO |

### 阶段 2A：Webhook 通用安全链

| 工作 | 依赖 | 失败关闭 |
|---|---|---|
| rawBody reader | HTTP 框架 | body 超限拒绝 |
| verifier 接口 | Provider 合同 | 合同缺失不实现具体算法 |
| timestamp/replay | Provider 合同 | 时间窗失败拒绝 |
| inbox/audit | 现有 PAY-EI | 持久化失败不 ACK |
| capability check | P0-03 | deny 拒绝 |

### 阶段 2B：Provider Retrieve / UNKNOWN

| 工作 | 依赖 | 失败关闭 |
|---|---|---|
| retrieve adapter | Provider API 文档 | 不可用保持 UNKNOWN |
| 状态映射 | Provider 状态枚举 | 未知状态 NEEDS_REVIEW |
| 证据持久化 | 审计要求 | 摘要不稳定 NEEDS_REVIEW |
| 并发恢复 | generation/lock | 冲突 NEEDS_REVIEW |
| 成功路径 | 所有证据 PASS | 任一失败不得推进 |

### 阶段 3：复验

| 工作 | 依赖 |
|---|---|
| P0 负向测试全量执行 | 阶段 1A–2B |
| PG16 Runtime 复验 | 涉及 DB 修改时 |
| Browser E2E 复验 | 涉及 UI 时 |
| M8 Go/No-Go 复验 | 所有证据齐备 |
| 创始人最终裁决 | 不可自动 |

---

## 6. P1 / P2 依赖登记

### 6.1 P1

| 编号 | 摘要 | 与 P0 关系 | 状态 |
|---|---|---|---|
| GAP-P1-01 | 无真实 Provider retrieve adapter，本地快照标权威 | 是 P0-04 / SEC02 的 Provider 权威部分 | OPEN |
| GAP-P1-02 | 内存 KYB 与 0026 merchant_review 双轨，Provider onboarding/capability 状态缺失 | 是 P0-03 的上游身份状态依赖 | OPEN |
| GAP-P1-03 | `PROVIDER_MODE`/`B_PATH_ENABLED` 无运行时消费 | 由 P0-03 capa + runtime mode guard 覆盖 | OPEN |
| GAP-P1-04 | Provider 字段/枚举/状态变更治理缺失 | 是 P0-02/P0-04 Provider 合同具体化依赖 | OPEN |
| GAP-P1-05 | 对账服务未接线 | 可复用 P0-02/P0-04 证据，但独立实施 | OPEN |
| GAP-P1-06 | Live capability 审批证据链缺失 | 是 P0-03 外层证据依赖 | OPEN |
| GAP-P1-07 | AI Agent MUST 规则治理机器强制缺失 | 已纳入阶段 G 设计；实施依赖 M8 | OPEN |
| GAP-P1-08 | SEC 编号语义冲突 | 已纳入阶段 G 设计 | OPEN |

### 6.2 P2

| 编号 | 摘要 | 与 P0 关系 | 状态 |
|---|---|---|---|
| GAP-P2-01 | lint/format 历史债务 | 影响 M8 静态门禁干净 PASS | OPEN |
| GAP-P2-02 | baseline manifest 缺失 | 是 P0-01 直接阻断 | OPEN |
| GAP-P2-03 | 浏览器 E2E 缺失 | 是 P0-01 直接阻断 | OPEN |

---

## 7. 解锁条件

每项工作进入实施前必须满足：

```text
FOUNDER_IMPLEMENTATION_AUTHORIZATION: YES
POLICY_004_FULL_BACKUP_VERIFIED: YES
FREEZE_BOUNDARIES_UNAFFECTED: YES
PROVIDER_DOCUMENTATION_PRESENT: YES（如涉及 Provider）
NO_REAL_FUNDS_UNLESS_EXPLICITLY_AUTHORIZED: YES
```

当前这些条件普遍未满足，因此本矩阵不进入实施。

---

## 8. 结论

```text
DEPENDENCY_AND_PRIORITY_MATRIX: PASS
P0_DESIGNED: 4
P0_REMAINING_OPEN: 4
P1_REMAINING_OPEN: 8
P2_REMAINING_OPEN: 3
F_G_H_AUTHORIZED: NO
IMPLEMENTATION_AUTHORIZED: NO
```

优先级设计完成，不代表任何 P0 已修复。
