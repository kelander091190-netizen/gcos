# 01 · 创始人决策与批准

| 字段 | 内容 |
|---|---|
| 文档任务编号 | GCOS-POST-ZIP-DEVELOPMENT-CONTINUITY-001 |
| 性质 | PROJECT CONTINUITY RESTORATION / DOCUMENTATION ONLY |
| 标注体系 | `[E级 · 来源类别]`，定义见 `00_POST_ZIP_PROJECT_CONTEXT.md` §1 |
| 重要原则 | 决策编号冲突按**完整决策内容**区分，不凭编号裁决；批准 ≠ 实施授权 |

---

## 1. 创始人明确批准（本会话可确认的批准依据）

| 编号 | 决策 | 批准范围 | 明确未批准 | 标注 |
|---|---|---|---|---|
| DR-001（R1 编号） | ADR-016 治理方案 C：`受控初始化 + 平台日常管理双层治理` | **仅治理架构决策** | 任何币种、数据库写入、Migration/SQL、源码实施、权限变更、初始化或恢复 C1–F6 | `[E4 · F]`（CCS-026/027；权威文件缺失，真实性待独立验证 `[E5 · U]`） |
| DR-002 | 批准范围边界 | 架构层 | 同上；所有实施需另行书面授权 | `[E4 · F]` |
| OPEN-2 | 订单金额映射方案 A：`customer_order.amount_minor = product_amount_minor`；五金额语义；不改 0006 商品本金语义 | 业务语义 | 不含实施授权 | `[E4 · H]`（`docs/12_OPEN_DECISIONS.md` §9，2026-11-24） |
| OPEN-3 | 两个冻结错误码：`NOT_FOUND` 404（统一防枚举）、`QUOTE_IDEMPOTENCY_CONFLICT` 409（同幂等键不同内容） | 业务语义 | 不得误映射；不含实施授权 | `[E4 · H]`（同上 §9） |
| OPEN-4 | 复用 `platform:fee:manage`，不新增 `platform:currency:manage`；不改 0013 冻结 SQL 与 checksum | 权限设计 | **DESIGN ONLY**，币种维护函数/API 实施未授权 | `[E4 · H]`（同上 §10，2026-11-25） |
| OPEN-5 | Quote Access dual 双函数设计；same-content replay；撤销阻断 HISTORY_READ；U-1=conflict，U-2=success_no_reactivate | 设计决策 | DB/API 实施未授权 | `[E4 · H]`（同上 §10） |
| U-1 / U-2 | OPEN-5 附加批准项 | 设计层 | 同上 | `[E4 · H]` |
| DEC-003-1 | 支付状态机事件冲突处理**方案 A**：`EVENT_ID_CONFLICT → needs_review`；保留首次摘要不覆盖；`requires_alert=true`；`fulfillment_signal=NONE`；`CANDIDATE ≠ 履约授权` | 设计/实施边界 | 不重开 PAY-SM 冻结语义；不新增 PaymentState/ErrorCode | `[E4 · F+H]`（源代码注释 + PAY_EI 设计文档交叉引用） |
| MED-3 | 采用**方案 D**：保留 `gcos_app` 直购链路至 S2，过渡期限 level 1/2，权限收敛列为 S2 前置阻塞，后续独立 Migration 撤销 | 风险接受（未消除） | 不得提前撤销直购链路；不改变 MVP-02～04 已交付功能 | `[E4 · H]`（`GCOS_MVP05_S1_MIGRATION_0013_FOUNDER_DECISIONS.md` D1；`docs/12_OPEN_DECISIONS.md` D1） |
| PAY-EI 方案 D | `FIX-017-R1-FINAL-LOCK`（已冻结）：`operation_control` 单行锁、`expected_generation + expected_active_attempt_id` fencing、`recovery_id` 全局唯一、append-only 审计、统一锁序 | 设计冻结 | 不得重开；`NOT RUNTIME VERIFIED` | `[E4 · H]`（`docs/PAY_EI_B1_IDENTITY_T0_DESIGN.md` 等） |

> 批准真实性：方案 C 批准的独立性验证未完成，`SHA-256 不等于批准证明`（CCS-034/DR-009）`[E5 · U]`。

---

## 2. 币种治理方案 C 完整语义（DR-001 / CCS-026～035）

| 条目 | 内容 | 标注 |
|---|---|---|
| 方案批准 | 2026-11-27 明确批准"受控初始化 + 平台日常管理双层治理" | `[E2 · F]` |
| 批准边界 | 仅为治理架构决策；不含币种/写入/Migration/SQL/源码/权限/C1–F6 | `[E2 · F]` |
| 初始清单 | 生产与测试初始币种清单为空 | `[E2 · H]`（未查询数据库 `[E5 · U]`） |
| 应用身份 | `gcos_app` 只有 SELECT，用于 fail-closed | `[E2 · H]`（未查询数据库 `[E5 · U]`） |
| 身份隔离 | 初始化身份、普通应用身份、平台管理身份相互隔离 | `[E2 · F]`（未实施 `[E5 · U]`） |
| 进程隔离 | 管理进程独立于普通 API | `[E2 · F]`（未启动进程 `[E5 · U]`） |
| 事务要求 | 配置与审计同事务；普通应用和管理 API 不得直写审计表 | `[E2 · F]`（未实施 `[E5 · U]`） |
| 真实性 | 必须独立验证；SHA 不等于批准证明 | `[E5 · U]` |
| 权威记录 | 快照未字面检出 `ADR-016`，仅两份 `13_ARCHITECTURE_DECISIONS.md` | `[E5 · U]` |

**ADR-016 权威文件及批准真实性仍需独立核验；本文件不推断其内容，不扩大批准范围。**

---

## 3. R1 决策登记 DR-001～025（按完整内容保留）

| 编号 | 主题 | 内容摘要 | 标注 |
|---|---|---|---|
| DR-001 | ADR-016 治理方案 | 方案 C 双层治理 | `[E4 · F]` |
| DR-002 | 批准范围边界 | 仅治理架构 | `[E4 · F]` |
| DR-003 | 初始币种清单 | 生产/测试为空 | `[E2 · H]` |
| DR-004 | 应用身份权限模型 | `gcos_app` 只有 SELECT，fail-closed | `[E2 · H]`（与"DR-004 重放语义"编号冲突，见 §5） |
| DR-005 | 身份隔离 | 三类身份隔离 | `[E2 · F]` |
| DR-006 | 进程隔离 | 管理进程独立 | `[E2 · F]` |
| DR-007 | 事务一致性 | 配置与审计同事务 | `[E2 · F]` |
| DR-008 | 审计写入限制 | 不得直写审计表 | `[E2 · F]` |
| DR-009 | 批准真实性 | 必须独立验证 | `[E5 · U]` |
| DR-010 | ADR-016 权威记录 | 快照未检出 | `[E5 · U]` |
| DR-011 | Phase 0 | 完成独立验收并关闭；A/B/C 代码级通过；外部验证不在范围 | `[E2 · H]` |
| DR-012 | 独立验收报告 SHA | `989c9d38…85ed0a`，文件名未提供 | `[E5 · U]` |
| DR-013 | 实施报告 SHA | `591e7864…5bb35`，文件名未提供 | `[E5 · U]` |
| DR-014 | Evidence Restore SHA | `d4abf40d…a426d`，文件名未提供 | `[E5 · U]` |
| DR-015 | 冻结文件聚合 SHA | 13 项聚合 `2558c9ba…faef89`，口径未提供 | `[E5 · U]` |
| DR-016 | WP-3 | 实施完成，独立验收 `CONDITIONALLY ACCEPTED` | `[E2 · H]` |
| DR-017 | 冻结门面 | `gcos_quote_order_finalize` | `[E3 · Z+C]`（函数体在 `0013_quote_fee.sql` 存在，见 02） |
| DR-018 | 历史重放语义 | Token 重放返回首次订单 HTTP 200 | `[E2 · H]`（与实际源码冲突，见 §5） |
| DR-019 | Mock 局限 | Mock 不能证明并发与原子性 | `[E2 · H]` |
| DR-020 | C1–F6 结果 | BLOCKED；C1 HTTP 500；C2–C6 无证据 | `[E2 · H]` |
| DR-021 | 运行时验证 | PG16.6 / API / PID 18855 / 只读 PASS | `[E2 · H]`（历史声明，未重测 `[E5 · U]`） |
| DR-022 | 恢复源身份 | `(1)` ZIP 未找到；用无 `(1)` 副本 | `[E5 · U]` |
| DR-023 | ZIP 快照原样性 | 1,001 文件 MATCH | `[E3 · Z+C]` |
| DR-024 | Git 历史 | 无 `.git`，不声称恢复 HEAD/分支/Tag | `[E3 · C]` |
| DR-025 | 未完成事项 | 10 项登记（CCS-036～045） | `[E2 · H]` |

---

## 4. 本任务书新增的"必须纳入"决策表述

| 任务书表述 | 对应可核验内容 | 判定 | 标注 |
|---|---|---|---|
| DR-001 交易路径方案 D：Quote → Consume → Finalize | ZIP"交易路径"字面 0 命中；`gcos_quote_order_finalize` 门面存在于冻结 SQL，内部执行 access lookup → quote FOR UPDATE → order INSERT → bind → consume → history window；但无"DR-001 交易路径方案 D"权威编号记录 | 概念在代码层可证，编号/方案归属未证；`NEEDS RECONCILIATION` | `[E2 · F]` + `[E5 · U]` |
| DR-004 Quote 重放语义：同一 Quote、同一有效 Token，不同 requestId 重放返回首次消费原订单 HTTP 200 | CCS-010/DR-018 有此摘要；ZIP `D1-04` 表述为幂等键 + 规范化业务字段 Hash 一致才返回首次订单；实际源码：consumed + 不同 `request_hash`（`dto.requestId` 的哈希）→ `QUOTE_IDEMPOTENCY_CONFLICT` 409 | 三种表述并存，且与源码行为冲突；不裁决 | `[E2 · F+H]` + `[E5 · U]` |

---

## 5. 编号冲突明细（保留，不裁决）

| 冲突组 | 任务书/R2 特别检查表述 | R1/R2 材料实际内容 | ZIP 内容 | 判定 |
|---|---|---|---|---|
| DR-001 | 新旧交易路径 / 交易路径方案 D | ADR-016 方案 C 治理批准 | 全库"交易路径"0 命中；ADR-001=唯一业务 API；"方案 D"另见 MED-3 直购链路与 PAY-EI `FIX-017-R1-FINAL-LOCK` | 编号/内容冲突，`NOT PROVIDED / NOT VERIFIED` |
| DR-004 | Quote 消费和重放语义 | 应用身份权限模型 | ADR-004=Order 编排；D1-04=同事务+FOR UPDATE+CAS+内容 Hash 幂等；源码 consumed+不同 request_hash→409 | 编号冲突 + 语义需甄别，`NEEDS RECONCILIATION` |
| ADR-016 | 方案 C 权威记录 | CCS-026/DR-001 记录批准 | 字面 0 命中，仅两份 `13_ARCHITECTURE_DECISIONS.md` | 权威文件与 SHA `NOT PROVIDED`，批准真实性待验证 |

**不把 R1 DR-001 改写成交易路径决策，不把 R1 DR-004 改写成重放语义决策，不自行合并或裁决。**

---

## 6. 明确禁止事项（跨任务仍然有效）

- 不批准任何币种清单或数据库写入；不授权 Migration/SQL 执行；不授权源码实施或权限变更。
- 不恢复 C1–F6；不初始化 `approved_currency`；不启用真实支付。
- 被污染历史报告不恢复、不覆盖；不伪造 Git 历史、历史验收结果、角色、时间戳或 SHA。
- 本文件为历史接续登记，**不构成**任何实施或写入授权。

---

## 7. 停止声明

本文件按完整内容登记创始人决策与批准，保留所有编号冲突等待创始人书面裁决。批准真实性未独立验证者均标注 `[E5 · U]`。本任务未实施任何业务源码或数据库变更，完成后停止，等待创始人审核。
