# P16-A 正式需求与规范汇总

审计编号：`GCOS-PHASE16-FULL-PLATFORM-AUDIT-AND-PRD-TRACEABILITY-001`
执行方式：只读审计（无源码/配置/数据库变更）
权威源：`baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx`
SHA-256：`771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd`（本次独立核对一致）

## 1. 有效性层级

| 层级 | 文档/来源 | 版本/状态 | 有效性 | 说明 |
| --- | --- | --- | --- | --- |
| L0 权威 PRD | `baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx` | v2.2（2026-11-21） | 唯一权威 | 控制章 0.1–0.6 + 附录 F–N 优先；v2.1 Requirement ID 有效。禁删 ID、禁 MUST→SHOULD、禁虚构 Airwallex 能力。 |
| L0 文本映射 | `docs/prd-audit/PRD_V22_SOURCE.md` | 由权威 docx 导出 | 有效（索引） | 136 条 Requirement ID 行号引用来自此文件；不得反向覆盖 docx。 |
| L1 M0 冻结基线 | `baseline/m0/docs/01–19_*` | M0 FINAL FREEZE | 有效，21/21 baseline PASS | 产品地图、追踪矩阵、架构、ERD、RBAC、状态机、OpenAPI P0、Provider 映射、资金流、测试策略、P0 backlog、开放决策、架构决策等。 |
| L2 创始人决策 | `docs/decisions/`（3 个决策包，23 文件） | D-21/D-23/D-24、Buyer/Guest D-1~D-13、退款 DR-REF-001~013（ADR-REF-010 SIGNED）、财务政策授权 | 有效，受约束 | D-21 受 R-43/R-44/SEC-14 约束；退款 R1/R2（0025+PG16）授权完成但不代表可处理真实资金。 |
| L2 冻结项 | `packages/contracts/src/payment-state-machine.ts`；`apps/api/src/auth/session.guard.ts`；`apps/api/src/platform/platform.guard.ts` | 冻结 | 有效，哈希本次核对未变 | PAY-SM `b2eb4b06…`；session.guard `ae4ce7cd…`；platform.guard `1f2cf6c2…`。禁止修改签名、intent 白名单、退款语义。 |
| L3 阶段交付 | `docs/commercial-readiness/phase5–8/`、`docs/internal-readiness/phase9–15/` | Phase 1–15 | 有效（历史证据） | 阶段性 PASS 只在各自隔离口径内有效，不推导商业发布就绪。 |
| L3 运行证据 | `docs/internal-readiness/phase15/runtime/`、`browser-smoke-results-20261206.json` 等 | 隔离 PG16 / 虚构账号 / Mock | 有效（限定口径） | 明确区分源码完成、隔离运行完成、生产验证完成、商业运营完成。 |
| L4 治理规范 | `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004`、`RELEASE_ACCEPTANCE_POLICY.md`、`AGENTS.md` | 有效 | 有效 | 唯一权威源 `<AI_ROOT>/.../GCOS_WORKSPACE_20261127`，`<BACKUP_ROOT>` 仅备份不得反向覆盖。 |

## 2. 业务语义边界（不可变更）

1. GCOS 不做 MoR、不托管商户本金、不建 GCOS 钱包、不自行二次清算。
2. 资金状态必须区分：Provider 权威状态 / GCOS 业务结算资格 / 展示信息。
3. `fact.to` 是唯一履约出口；CANDIDATE 非授权。
4. Airwallex 为未来第一 Provider，但须 Sandbox/合同/能力确认后另授权；能力矩阵十项 `PENDING_PROVIDER_CONFIRMATION`。
5. `COMMERCIAL RELEASE: NOT READY`；生产 DB、生产 Migration、生产 Provider、真实资金、真实身份资料、生产邮件、云部署、商业 MFA enforce、S6–S8 均未授权。
6. 默认运行模式 `memory`；`OPS_PERSISTENCE_MODE=postgres` 等仅隔离验证，在线 cutover 需新授权；禁止非原子双写冒充原子性。

## 3. 关键依赖

- PRD v2.2 控制章 0.1–0.6 → 全部业务模块优先级与 Corridor 决策。
- 附录 F（Provider 资金流）→ PAY/FIN/ADM-004/ONB-003 全部条目，依赖 Provider 合同与 Sandbox。
- 附录 H（四币种与 FX Quote）→ GEO-006/CAT-003，汇率来源未定。
- 附录 J（Trust & Safety SOP）→ SUP/SEC 模块。
- M0 baseline 21/21 → 冻结哈希守卫与 PAY-SM。
- 0035–0041 migrations → 安全与 Ops 持久化实现；V2 控制表 19 项未完整登记（只读发现，未授权写入）。

## 4. 冲突与不一致登记

| 编号 | 类型 | 描述 | 处理 |
| --- | --- | --- | --- |
| CONF-16-01 | 历史失真 | `docs/prd-audit/GCOS-PRD-FULL-COMPLETION-MATRIX.md` 将 AUTH-002/004/005 标为 `E NOT_IMPLEMENTED`，但 `apps/api/src/auth/account-security.controller.ts` 实际存在邮箱验证(58/76)、密码重置(94/112)、MFA enroll/confirm/unbind/recovery(130/138/156/179/201) 共 9 个 API 路由，并有 service 与测试。该矩阵基于 887 PASS 时代（Phase 1–2），未反映 Phase 6/9/14 进展。 | 本次上调为 PARTIAL；保留商业 MFA enforce 未授权与生产邮件未授权的边界。详见 P16-B 与 P16_HISTORY_VERIFICATION.md。 |
| CONF-16-02 | 证据质量 | 历史矩阵 136 条中 67 条 code 字段为纯描述、无文件路径；69 条含路径引用中 68 条全命中、1 条待核（STORE-006）。 | 本次追踪矩阵保留原始引用并增加 `verification` 结构化字段；不把描述性引用当作代码证据。 |
| CONF-16-03 | 阶段口径 | Phase 15 全量测试 1,308 passed / 171 skipped / 0 failed，易被误读为产品完成率；实际 PRD DONE 仅 51/136（37.5%）。 | 完成率一律按 PRD 需求数计算，不用测试通过率或阶段数量替代。 |
| CONF-16-04 | 数据治理 | V2 Migration 控制表 19 项未完整登记（4 项 current/baseline 缺失、15 项 file-only）。 | 只读登记为 GAP-16；本阶段未写控制表，需新授权。 |
| CONF-16-05 | 语义边界 | 多条 PAY/FIN 需求在源码/隔离运行层面 DONE，但真实 Provider 验签、拒付、结算、对账仍为 BLOCKED_EXTERNAL。 | 保持分层状态；不把 Mock 结果描述为真实商业运行。 |
| CONF-16-06 | 证据计数冲突 | Migration 账本计数口径不一致：Phase 15 报告称 V2 registry 56 行 / applied 50 行、完整账本 52 项；差异矩阵 evidence 快照为 28/28；当前 `docs/MIGRATION_EXECUTION_LEDGER_V2.md` 实际 48 行；文件系统 43 Up + 43 Down = 86 个 migration 文件。已登记的 48 行 SHA-256 复算 0 不匹配。 | 只读登记，判定 `MIGRATION_CONTROL_RECONCILIATION: FAIL_WITH_GAPS`；不得据此声称账本完整。详见 `P16_ARCHITECTURE_DEBT_REPORT.md`。 |
| CONF-16-07 | 文档过时 | Phase 15 W3 视觉报告称每模板 4 块，evidence 实际 5/6 块；`BLOCK_TYPES=16` 为兼容视图，权威注册表 `BLOCK_SCHEMAS` 为 54 类。 | 以权威注册表 54 类为准；详见 `P16_W3_PRODUCT_VISUAL_AUDIT.md`。 |

## 5. 本阶段授权边界（重申）

本阶段**不授权**：生产数据库写入或生产 Migration Up/Down、V2 控制表写入、生产 memory→PG 在线 cutover、商业 MFA enforce、真实 Provider 接入/支付/退款/资金操作、生产部署、任何未经批准的冻结语义变更。

PRD v2.1 Requirement ID 全部保留；本次审计未删除任何 ID、未修改任何 MUST 语义、未虚构任何 Provider 能力。
