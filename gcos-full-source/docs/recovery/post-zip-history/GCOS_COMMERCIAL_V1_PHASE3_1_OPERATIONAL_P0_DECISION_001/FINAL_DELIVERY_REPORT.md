# GCOS Commercial V1 Phase 3.1 — Operational P0 Decision Package 最终交付报告

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-OPERATIONAL-P0-DECISION-001`

工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

制度：`GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004`

## 1. 最终结论

| 项目 | 状态 |
|---|---|
| Phase 3.1 Decision Package | **COMPLETE** |
| 三个 P0 的设计方案 | **COMPLETE / PENDING FOUNDER DECISION** |
| 五项 P1 的合并评估 | **COMPLETE** |
| 业务源码变更 | **NONE** |
| Migration 创建/注册/执行 | **NONE** |
| 数据库连接/SQL 执行 | **NONE** |
| RLS/角色/权限/DEFINER 变更 | **NONE** |
| 冻结语义变更 | **NONE** |
| 正式完整备份包 | **NONE**（POLICY-004：普通设计文档不触发） |
| Commercial V1 Release Readiness | **NOT READY** |
| COMMERCIAL RELEASE STATUS | **NOT READY** |

本任务按授权边界完成：只做源码分析、架构设计、方案比较、风险与回滚设计、实施顺序与验收测试设计。完成后停止，未实施源码或数据库变更。

## 2. 交付物

| 文件 | 内容 |
|---|---|
| `DECISION_REQUEST.md` | DR-P31-01～08；每项含推荐方案、至少一个替代方案、商业影响、合规及资金风险、数据库影响、是否影响冻结架构 |
| `KYB_STATE_MACHINE_AND_PERMISSION_MATRIX.md` | KYB 六业务标签与现有五枚举映射、状态转移矩阵、商户/平台权限矩阵、API 契约 |
| `MOCK_REFUND_EVIDENCE_CHAIN_DESIGN.md` | 普通 Mock 订单退款权威证据链、binding、context_v2、UNKNOWN 权威核验 |
| `UNIFIED_AUDIT_DESIGN.md` | 统一审计数据模型、DEFINER 函数、来源映射、筛选与 keyset 分页、API 契约 |
| `P1_CONSOLIDATED_EVALUATION.md` | 五项 P1 的包 A/B/C/D 合并方案与批准顺序 |
| `MIGRATION_IMPACT_AND_ROLLBACK.md` | 建议 0027/0028 影响清单、Ledger 门禁、Down 与 fail-closed 规则 |
| `RISK_ANALYSIS.md` | 18 项风险登记、资金/合规专项、实施闸门 |
| `IMPLEMENTATION_SEQUENCE_AND_ACCEPTANCE_TESTS.md` | 阶段 0–4 实施顺序与 KYB/审计/退款验收测试矩阵 |
| `EVIDENCE_INDEX.md` | 源码证据与行号索引 |
| `evidence/PHASE3_1_SOURCE_SHA256_BASELINE.txt` | 18 个引用源码文件的 SHA-256 只读基线 |

## 3. 三个 P0 的推荐结论

### P0-1：KYB 闭环

推荐保持 0026 的五值枚举不变，用 `submission_count` 与 API 标签表达：

- `SUBMITTED`：首次提交，`PENDING` 且 `submission_count<=1`；
- `RESUBMITTED`：补充后重提，`PENDING` 且 `submission_count>1`。

新增注册 ensure、商户 submit、平台 get、decide_v2 与精确 ACL。不修改 0026 文件、枚举、原函数签名或 Phase 2 权限矩阵。

### P0-2：普通 Mock 订单退款证据链

当前 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` 是合规 fail-closed，不能简单放宽。

推荐新订单切换至 Cart/Quote/Checkout/PaymentIntake/Settlement 权威链路，并在财务批准零费率 journal 策略后建立订单绑定证据。旧订单不回填、不伪造凭证、继续明确不可退款。

### P0-3：统一平台审计

推荐新增 `gcos_platform_audit_unified_list(...)` DEFINER 只读函数，统一投影：

- `PLATFORM`：`platform_audit_log`
- `FINANCIAL`：`financial_audit_log`
- `KYB`：financial audit 中的 KYB 动作
- `REFUND`：`refund_audit_log`

不向 app 授予审计底表 SELECT；权限沿用 `platform:audit:read`（OWNER/ADMIN）；支持 source/tenant/actor/action/time 筛选与 keyset cursor。

## 4. 五项 P1 的处置摘要

| P1 | 处置 |
|---|---|
| UNKNOWN 恢复权威证据核验 | 并入退款证据链包；必须校验 binding digest、generation、权限 |
| KYB 精确查询 | 并入 KYB 包；新增 tenant get，不再依赖 100 条列表 find |
| 0026 KYB 审计缺 reasonCode | 并入 KYB + 审计包；decide_v2 新审计完整，历史缺口显式显示 |
| 商户订单处置入口 | 本阶段 DEFER，待退款证据链通过后单独定义 |
| 平台审计筛选/分页 | 并入统一审计包；keyset cursor 与多条件筛选 |

## 5. 决策状态

所有 8 项均为 `PENDING FOUNDER DECISION`。特别是：

- DR-P31-02 若选方案 A，必须同时确认 Mock 零费率 journal 财务政策；
- 未签署不得编写 Migration、不得改业务源码、不得连库执行；
- 普通设计文档不触发新的正式备份包。

## 6. 边界遵守核验

```text
PRIMARY WORKSPACE: E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127
BUSINESS_SOURCE_CHANGED: NO
MIGRATION_FILE_CREATED: NO
MIGRATION_REGISTERED: NO
MIGRATION_EXECUTED: NO
DATABASE_CONNECTED: NO
SQL_EXECUTED: NO
RLS_CHANGED: NO
ROLE_PERMISSION_CHANGED: NO
DEFINER_CHANGED: NO
FROZEN_BOUNDARY_CHANGED: NO
REAL_PROVIDER_CONNECTED: NO
REAL_FUNDS_TOUCHED: NO
PRODUCTION_DEPLOYED: NO
FORMAL_FULL_BACKUP_CREATED: NO
DELIVERABLES_WRITTEN_INSIDE_BACKUP_ZIP: NO
```

## 7. 引用源码基线

本轮对 18 个关键源码/报告文件做了只读 SHA-256 记录，见 `evidence/PHASE3_1_SOURCE_SHA256_BASELINE.txt`。这些文件未被本任务修改。

## 8. 最终状态

```text
PHASE3_1_DECISION_PACKAGE: COMPLETE
PHASE3_1_IMPLEMENTATION: NOT_STARTED_PENDING_FOUNDER_DECISION
FOUNDER_AUTHORIZATION: PENDING
COMMERCIAL V1 RELEASE READINESS: NOT READY
COMMERCIAL RELEASE STATUS: NOT READY
```
