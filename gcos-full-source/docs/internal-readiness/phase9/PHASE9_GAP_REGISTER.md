# GCOS Phase 9 — 剩余工作登记册

状态基线：Phase 9 内部就绪缺口已按授权范围执行完毕。本登记册区分“已验证的设计限制”“商业化外部依赖”“仍需新授权的工程工作”，不把外部依赖缺失伪装成测试失败。

## 1. 本阶段已执行并关闭

| 原缺口 | 关闭状态 | 证据 |
| --- | --- | --- |
| W-P8-001 Platform legal-hold 权限 | 已关闭 | 0033 + `P9_A_LEGAL_HOLD` |
| W-P8-002 MFA 恢复码/设备丢失/人工复核 | 内部能力已关闭 | 0034 + `P9_B_MFA_RECOVERY` + SOP |
| W-P8-003～007 进程级故障注入 | 已执行 5/5 | `P9_C_FAULT_INJECTION` |
| W-P8-009 M0 baseline manifest | 已关闭 | `M0_BASELINE_SOURCE_TRACE.md` |

## 2. 已验证的设计限制（非未执行）

| 编号 | 内容 | 判定 | 后续条件 |
| --- | --- | --- | --- |
| G-F-06 | Ops create 端点无幂等键，重复请求生成独立业务行与 dedupe key | DOCUMENTED_LIMITATION | 如要幂等，需新授权定义 Ops 幂等键与业务语义，不得在 Phase 9 偷改 |

## 3. 商业化外部依赖（未授权/未实施）

| 编号 | 内容 | 状态 | 说明 |
| --- | --- | --- | --- |
| W-P9-C01 | 生产邮件投递通道 | NOT_READY | 当前仅 LOCAL_DELIVERED 模拟 token |
| W-P9-C02 | 真实身份材料复核与外部工单对接 | NOT_READY | SOP 已定义，实名流程/证据留存未接 |
| W-P9-C03 | 平台审批人实名、轮岗与职责分离运营制度 | NOT_READY | 技术权限已闭合，运营制度未授权 |
| W-P9-C04 | MFA enforce 生产切换 | NOT_AUTHORIZED | `MFA_COMMERCIAL_ENFORCEMENT: NOT_AUTHORIZED` |
| W-P9-C05 | 真实 Provider / Corridor / KYC-KYB / 真实资金 | NOT_AUTHORIZED | Phase 9 未连接、未触达 |
| W-P9-C06 | 生产数据库 / 生产 Migration / 生产部署 | NOT_AUTHORIZED | 仅隔离 PG16 与快照库 |

## 4. 工程治理事项（需新授权）

| 编号 | 内容 | 状态 |
| --- | --- | --- |
| W-P9-E01 | 将 0033/0034 纳入统一 Migration Ledger 权威口径 | PENDING_AUTHORIZATION |
| W-P9-E02 | Ops merchant/platform 真实写点覆盖 postgres 原子路径 | PENDING_AUTHORIZATION（Phase 7 W-P7-003 延续） |
| W-P9-E03 | postgres 模式在线 cutover（Ops / Lifecycle） | PENDING_AUTHORIZATION（W-P7-001/002 延续） |
| W-P9-E04 | 账户数据导出包与清理执行器 | PENDING_AUTHORIZATION（W-P7-006/007 延续） |
| W-P9-E05 | MFA 恢复请求表增加更强的数据层隔离（当前靠服务层 user_id 约束，表无 tenant_id） | DESIGN_REVIEW，未在本阶段改表语义 |

## 5. 声明性边界

- 全量测试 171 skipped 为既有声明性跳过，不是失败；Phase 9 未新增跳过以掩盖回归。
- `verify-migration-ledger` 的 34 文件口径不含 0023+ 新迁移；不要把 0033/0034 PASS 冒充为已纳入旧账本。
- 0032 Down 在非空数据上的破坏性行为仍以 Phase 8 记录为准；Phase 9 0033/0034 的 Down 只在隔离快照库执行。
- `permanentDeleteAllowed` 仍恒为 false。

## 6. 最终状态

```text
PHASE9_IMPLEMENTATION: PASS_WITH_GAPS
INTERNAL_READINESS: PASS_WITH_GAPS
COMMERCIAL_RELEASE: NOT_READY
```
