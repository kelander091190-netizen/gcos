# Phase 6 剩余工作登记册

**任务编号：** `GCOS-PHASE6-COMMERCIAL-DECISION-IMPLEMENTATION-001`
**日期：** 2026-12-06
**说明：** 本册只登记 Phase 6 之后仍未完成、被阻塞或需外部授权的工作，不重复 Phase 1–5 已完成事项。

## P0 — 内部平台收尾

| ID | 工作 | 当前状态 | 阻塞 / 依赖 | 最小下一步 | 验收标准 |
|---|---|---|---|---|---|
| W-P6-001 | ops 业务仓储 PG 化 + 真实调用点 Outbox cutover | 未完成 | 争议/工单仓储为内存态；改为异步双写违反任务原子性要求 | 设计 PG 争议/工单仓储与事务边界；调用点改用 `enqueueWithBusinessTransaction`；mode 切 `postgres` | 业务写回滚时 outbox 无残留；提交时持久化；API/Worker 重启恢复 PASS |
| W-P6-002 | MFA `enforce` 商业化切换 | 未完成（需授权） | 内部 Mock 环境无真实 enrolled 因子；默认 `shadow` | 创始人授权 + 生产 MFA 因子注册流程验证后设 `MFA_ENFORCEMENT_MODE=enforce` | 强制角色未 enroll 被拒；enroll/恢复可达；无永久锁死 |
| W-P6-003 | 数据生命周期持久化 | 未完成 | 当前基础能力为内存态；生产需数据库 + RLS + 租户上下文 | 设计 account_lifecycle 表/迁移 + DEFINER 边界；移植状态机 | 跨进程状态持久；跨租户隔离 PASS；无永久删除 |
| W-P6-004 | 导出包真实生成 / 下载保护 / 过期清理 | 未完成 | 需文件存储域 + 法务保留矩阵 | 在 W-P6-003 之后实现导出工件与短期下载 token | 仅本人可下载；过期失效；审计完整；无跨租户数据 |
| W-P6-005 | 策略变更独立审计表 | 未完成 | 当前审计体现在 `CategoryAdmission` 返回值，无独立表 | 设计 restricted policy 决策审计持久化 | 复审日期、kill switch、策略版本可追溯 |
| W-P6-006 | 真实 API 进程 kill -9 Outbox 故障注入 | 未完成 | 已有同事务提交/回滚与 Worker 恢复证据，未做真实进程崩溃注入 | 在隔离环境启动 API + Worker，注入崩溃并验证无丢失/无重复业务效果 | 崩溃窗口全闭合；事件恰好一次业务效果 |

## P0 — 外部依赖（商业）

| ID | 工作 | 当前状态 | 外部依赖 | 备注 |
|---|---|---|---|---|
| W-P5-001 (D-1) | 首发 Corridor 确认 | 调查方向 | Provider 支持清单、税务/法律意见 | 新加坡优先、香港备选；不得写成已决 |
| W-P5-002 (D-2) | Provider 合同与资金架构 | 未决 | Airwallex Platform 合同、法律 MoR 判定 | Full Connected Account 不自动决定 MoR |
| W-P5-003 (D-3) | KYB/KYC 外部接入 | 未决 | Provider-hosted KYC/KYB 文档与权限 | 不处理真实身份资料 |
| W-P5-008 (D-8) | Commercial Pilot S0–S5 | 未启动 | Gate 签核、Runbook、Provider Sandbox | 不执行真实资金试点 |
| W-P5-012 | 真实三方对账 | 隔离 PASS / 生产未授权 | Provider settlement report、生产财务平台角色 | Phase 4 P0-B 非 LTP |
| W-P5-013 | Webhook 验签 / 权威 retrieve | 外部阻断 | Provider 签名文档、密钥轮换、能力清单 | 依赖 D-2 + 合同 |

## P0/P1 — 治理与口径

| ID | 工作 | 当前状态 | 依赖 | 备注 |
|---|---|---|---|---|
| W-P5-010 | F-35/F-36 与 M0 Manifest 治理 | 待澄清 | 治理负责人、权威 Manifest | 本阶段只做依赖梳理 |
| W-P5-011 | SUB/USAGE 计费口径 | 待澄清 | PRD §0.3 明确口径 | 不得启用真实收费或改 FeeLine 零费用冻结 |

## 明确禁止 / 未授权（不得自行开始）

- 生产数据库、生产配置、生产部署；
- 真实 Provider、真实付款/退款/结算、真实资金；
- 冻结支付状态机 / Payment Intake / Ledger / Refund / Checkout / 0006/0013/0014 语义；
- 修改 Migration 0031 冻结业务语义；
- 在未确认法务保留矩阵前执行永久删除；
- 虚构 Airwallex 能力或把调查方向写成已确定商业事实。

## 状态口径

- `PHASE6_IMPLEMENTATION: PASS_WITH_GAPS`（四项内部工作中 3 项 PASS、Outbox 因真实调用点 cutover 阻塞为 PARTIAL）
- `OUTBOX: PARTIAL`
- `MFA: PASS`
- `RESTRICTED_POLICY: PASS`
- `DATA_LIFECYCLE: PASS`
- `COMMERCIAL_RELEASE: NOT_READY`
