# 07 · 证据缺口、编号冲突与矛盾登记

| 字段 | 内容 |
|---|---|
| 文档任务编号 | GCOS-POST-ZIP-DEVELOPMENT-CONTINUITY-001 |
| 性质 | PROJECT CONTINUITY RESTORATION / DOCUMENTATION ONLY |
| 标注体系 | `[E级 · 来源类别]`，定义见 `00_POST_ZIP_PROJECT_CONTEXT.md` §1 |
| 原则 | 不伪造旧对话、时间戳、Git 历史、报告 SHA 或测试结果；不裁决编号冲突；不补写缺失证据 |

---

## 1. 未恢复项清单（沿用历史抢救 MIS-001～024）

### P0 级（任务起点核心内容）

| 编号 | 未恢复项 | 实际检索结果 | 标注 |
|---|---|---|---|
| MIS-001 | ZIP 检查对话逐字记录 | 全部可访问材料 0 命中 | `[E5 · U]` |
| MIS-002 | 网站偏离分析结论 | 0 命中；ZIP 内 review/audit 均为打包前既有内容 | `[E5 · U]` |
| MIS-003 | 方向纠正指令 | 0 命中 | `[E5 · U]` |

### P1 级（逐字元数据与原始批准）

| 编号 | 未恢复项 | 实际情况 | 标注 |
|---|---|---|---|
| MIS-004 | 11-26～11-27 开发对话逐字原文 | 不可访问；仅 CCS-001～045 摘要 | `[E5 · U]` |
| MIS-005 | 对话角色 | 全部 `ROLE NOT RECORDED` | `[E5 · U]` |
| MIS-006 | 对话时间戳 | 全部 `TIME NOT RECORDED`；部分仅日期级 | `[E5 · U]` |
| MIS-007 | ADR-016 权威记录 | 快照字面 0 命中；仅两份 `13_ARCHITECTURE_DECISIONS.md` | `[E5 · U]` |
| MIS-008 | 批准真实性独立验证 | `NOT PROVIDED / NOT VERIFIED`；SHA 不等于批准证明 | `[E5 · U]` |
| MIS-009 | 原始权威决策编号 | DR-001/DR-004 编号冲突（3 组） | `[E5 · U]` |

### P2 级（历史报告原件与运行时证据）

| 编号 | 未恢复项 | 实际情况 | 标注 |
|---|---|---|---|
| MIS-010 | Phase 0 独立验收报告原件 | 文件名 `NOT PROVIDED`；SHA `989c9d38…85ed0a` 未匹配快照 | `[E5 · U]` |
| MIS-011 | Phase 0 实施报告原件 | SHA `591e7864…5bb35` 未匹配 | `[E5 · U]` |
| MIS-012 | Evidence Restore 记录原件 | SHA `d4abf40d…a426d` 未匹配 | `[E5 · U]` |
| MIS-013 | 13 项冻结文件聚合口径 | 聚合 SHA `2558c9ba…faef89` 口径未提供，未重算 | `[E5 · U]` |
| MIS-014 | WP-3 独立验收报告 | `NOT PROVIDED / NOT VERIFIED` | `[E5 · U]` |
| MIS-015 | API 数据库只读验证报告 | 文件名 `NOT PROVIDED`；PASS 为历史声明 | `[E5 · U]` |
| MIS-016 | C1–F6 执行报告 | `NOT PROVIDED / NOT VERIFIED` | `[E5 · U]` |
| MIS-017 | PG16 环境记录 | running/healthy 原始日志 `NOT PROVIDED` | `[E5 · U]` |
| MIS-018 | Phase 0 四个 SHA 对应文件 | R4 核验四个 SHA 均不匹配快照文件 | `[E5 · U]` |

### P3 级（工程与后续状态）

| 编号 | 未恢复项 | 实际情况 | 标注 |
|---|---|---|---|
| MIS-019 | Git 历史 | 无 `.git`；历史 HEAD/Tag 陈述不采信 | `[E5 · U]` |
| MIS-020 | 运行时重新验证 | 本任务为只读文档任务，未启动服务/数据库 | `[E5 · U]` |
| MIS-021 | 自动化测试当前结果 | 历史数字仅为声明；本任务未运行测试 | `[E5 · U]` |
| MIS-022 | 重复/冲突文件权威版本 | 248 组重复、54 组同名冲突未裁决 | `[E5 · U]` |
| MIS-023 | 商业化验证 | 真实支付未启用；币种清单未批准 | `[E5 · U]` |
| MIS-024 | 被污染历史报告权威版本 | 不恢复、不覆盖；权威版本待甄别 | `[E5 · U]` |

**统计**：P0=3、P1=6、P2=9、P3=6，合计 **24** 项。清单仅登记"无法取得原始证据"的历史项，不代表这些事项在历史上未发生。

---

## 2. 编号冲突（保留，不裁决）

| 冲突组 | 表述 A | 表述 B | 表述 C | 判定 |
|---|---|---|---|---|
| DR-001 | 本任务书：交易路径方案 D（Quote → Consume → Finalize） | R1/R2/R4：ADR-016 方案 C 治理批准 | ZIP：ADR-001=唯一业务 API；"交易路径"字面 0 命中；"方案 D"另见 MED-3 直购链路与 PAY-EI `FIX-017-R1-FINAL-LOCK` | `NOT PROVIDED / NOT VERIFIED`，不裁决 |
| DR-004 | 本任务书/CCS-010/DR-018：Quote 重放语义（不同 requestId 返回 HTTP 200） | R1/R2：应用身份权限模型（`gcos_app` 只有 SELECT） | ZIP：ADR-004=Order 编排；D1-04=同事务+FOR UPDATE+CAS+内容 Hash 幂等；源码 consumed+不同 `request_hash`→409 | `NEEDS RECONCILIATION`，不裁决 |
| ADR-016 | 创始人批准方案 C（CCS-026/DR-001） | 快照未字面检出 ADR-016 | 仅两份 `13_ARCHITECTURE_DECISIONS.md` | 权威文件与 SHA `NOT PROVIDED`，批准真实性待验证 |

---

## 3. 与 ZIP / R0–R4 之间发现的矛盾

| # | 矛盾 | 证据 A | 证据 B | 判定 | 标注 |
|---|---|---|---|---|---|
| C-1 | 重放语义：不同 requestId 返回 HTTP 200 vs 409 | `[E2 · H]` CCS-010/DR-018/本任务书："同一 Quote + 同一有效 Token，不同 requestId 重放返回首次消费原订单 HTTP 200" | `[E3 · Z+C]` `quote.service.ts`：`requestHash = hashToken(dto.requestId)`，consumed + 不同 requestHash → conflict；`0013_quote_fee.sql`：`QUOTE_IDEMPOTENCY_CONFLICT` 409（OPEN-3） | 保留冲突，`NEEDS RECONCILIATION`；场景可能不同（Token 重放 vs 幂等键内容敏感），材料不足以统一 | `[E5 · U]` |
| C-2 | DR-001 编号冲突 | `[E2 · F]` 本任务书"DR-001 交易路径方案 D" | `[E3 · C]` R1/R2/R4 的 DR-001 为方案 C 治理；ZIP"交易路径"0 命中 | 保留冲突，不裁决 | `[E5 · U]` |
| C-3 | DR-004 编号冲突 | `[E2 · F]` 本任务书"DR-004 Quote 重放语义" | `[E3 · C]` R1/R2 的 DR-004 为应用身份权限模型 | 保留冲突，不裁决 | `[E5 · U]` |
| C-4 | Migration 0013 执行状态 | `[E2 · H]` 2026-11-24 台账 `NOT EXECUTED`；`quote.service.ts` 注释 0013 NOT EXECUTED | `[E2 · H]` CCS-014 补录称 0001–0012、0013 与 Patch 已执行 | 可能为不同时点/实例；保留，`NEEDS RECONCILIATION` | `[E5 · U]` |
| C-5 | 恢复源身份 | `[E2 · F]` 任务书指定 `(1)` ZIP | `[E3 · C]` 实际使用无 `(1)` 副本，SHA `c8eee09a…c5b5c2` | `SOURCE IDENTITY: UNCONFIRMED — CURRENT SNAPSHOT ACCEPTED AS RECOVERY SOURCE` | `[E5 · U]` |
| C-6 | ADR-016 批准存在性 | `[E4 · F]` CCS-026/DR-001 记录创始人批准方案 C | `[E3 · C]` ZIP 字面 0 命中，权威文件与 SHA 未提供 | 批准为对话补录；真实性待独立验证 | `[E5 · U]` |
| C-7 | Phase 0 关闭结论的复核 | `[E2 · H]` Phase 0 已完成独立验收并关闭 | `[E3 · C]` 四个 SHA 均不匹配快照内任何文件，无法定位原件 | 结论为声明级，无法文件级复核 | `[E5 · U]` |
| C-8 | "54 组冲突"表述精度 | `[E2 · H]` R3 称 54 组同名冲突 | `[E3 · C]` R4 独立发现仅 31 组为跨桶镜像候选，23 组为同桶正常多实例 | P2 精度问题，登记不扩大 | `[E3 · C]` |

> 关于 C-1 的补充说明：`dto.requestId` 在 `quote.dto.ts` 中明确定义为幂等键（"buyerEmail + requestId (idempotency key) are legitimate client business inputs"）；`requestHash = hashToken(dto.requestId)`。因此"不同 requestId"在源码语义下即"不同 requestHash"，触发 409 而非 200。但本任务**不裁决**：保留摘要声明与源码行为的冲突，交由创始人书面确认。

---

## 4. 证据可得性统计

| 统计项 | 数量 | 说明 |
|---|---|---|
| 可恢复的原始逐字对话 | **0** | 无 11-26 ZIP 检查对话或 11-27 开发对话逐字原文 |
| 可恢复的摘要登记 | 138 条登记 / 逐条展开 70 条 | CCS 45 + ES 30 + BR 48 + 时间线 15 = 138；CCS 45 + DR 25 = 70 |
| WorkBuddy 报告（可核验存在） | 23 | R0–R4 生成的报告与清单 |
| 历史报告（仅结论被补录） | 8 类 | 原件文件名与 SHA `NOT PROVIDED` |
| 创始人决策登记 | 25 条 / 明确批准 2 条 | DR-001～025；明确标注"创始人批准"为 DR-001、DR-002；历史批准 6 项 |
| 编号冲突 | 3 组 | DR-001、DR-004、ADR-016 |
| 未恢复项 | 24 | MIS-001～024 |
| 本任务新发现矛盾 | 8 | C-1～C-8 |

---

## 5. 停止声明

本文为最大可恢复版本的缺口与矛盾登记。所有缺失项均标注为原始证据不可访问，未补写、未推断、未伪造；所有冲突均保留原样等待创始人裁决。本任务未实施任何业务源码或数据库变更，完成后停止，等待创始人审核历史接续结果。
