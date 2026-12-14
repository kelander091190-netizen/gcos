# 00 · ZIP 检查后项目接续上下文（总览）

| 字段 | 内容 |
|---|---|
| 文档任务编号 | GCOS-POST-ZIP-DEVELOPMENT-CONTINUITY-001 |
| 任务性质 | PROJECT CONTINUITY RESTORATION / DOCUMENTATION ONLY / READ ONLY |
| 优先级 | P0 |
| 生成日期 | 2026-11-27 |
| 恢复工作区 | `E:\AI智能\2026-11-27-22-41-29\GCOS_RECOVERY_20261127\`（实际存在，已确认） |
| 源码工作副本 | `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\`（实际存在，已确认） |
| 本文目录 | `docs/recovery/post-zip-history/`（本任务新建，与既有文档隔离） |
| 完成含义 | 建立可信历史接续基线；**不等于批准进入下一阶段开发** |

---

## 0. 本任务边界（先读）

1. 本任务**不是**重新开发、重新搭建或重新检查整个 ZIP；是把 ZIP 检查后"能够恢复"的产品/架构决策、开发任务、实施结果、数据库验证、独立验收与未完成事项整理为项目内正式历史接续文件。
2. 历史上下文来源：**创始人提供的 ChatGPT 当前可恢复记录 + GCOS 恢复档案（R0–R4 与 ZIP 检查后历史抢救档案）**。桌面端 WorkBuddy 不具旧网页端聊天记录访问权限，**不声称已恢复旧聊天**。
3. 全程 DOCUMENTATION ONLY / READ ONLY：未修改业务源码、SQL、Migration、`.env`、冻结文件；未执行数据库操作；未启动/停止服务；未初始化币种；未恢复 C1–F6；未初始化或伪造 Git 历史；未删除/覆盖/移动任何 ZIP 恢复资产。
4. 本任务完成后**停止**，等待创始人审核历史接续结果。

---

## 1. 证据规则（所有 8 份文件统一使用）

### 1.1 证据等级 E1–E5

| 代号 | 定义 | 本次实际可得性 |
|---|---|---|
| **E1** | 原始逐字对话（含角色、时间戳） | **不可得（0 条）**。未取得任何 11-26 ZIP 检查对话或 11-27 开发对话的逐字原文。 |
| **E2** | 历史上下文摘要（任务书、CCS/DR/ES/BR 补录、档案叙述） | 可得，均为摘要，非逐字。 |
| **E3** | WorkBuddy 执行或验收报告（R0–R4 本会话生成；历史报告仅结论被补录） | 部分可得。R0–R4 报告可核验存在；历史报告原件文件名/SHA 多为 `NOT PROVIDED`。 |
| **E4** | 创始人明确批准 | 部分可得。方案 C 治理批准、OPEN-2/3/4/5、U-1/U-2、DEC-003-1、MED-3 方案 D 等以 E2/E4 边界登记；批准真实性多未独立验证。 |
| **E5** | 证据缺失或未确认 | 大量存在，见 `07_EVIDENCE_GAPS.md`。 |

### 1.2 来源类别（与证据等级正交，逐条同时标注）

| 代号 | 来源类别 | 含义 |
|---|---|---|
| **Z** | ZIP 快照直接证明 | 2026-11-26 ZIP 内文件存在性、内容、SHA 可由当前磁盘直接读取核验。 |
| **F** | 创始人当前上下文确认 | 创始人本任务书/历史任务书中明确给出的当前可恢复叙述。 |
| **H** | 历史报告声明 | ZIP 内历史报告或对话补录中的 PASS/结论，**未重验**。 |
| **C** | 当前工作区实际核验 | 本任务对磁盘文件、目录、内容、哈希的只读检查。 |
| **U** | 尚未验证 | 无原始证据，保持 `NOT PROVIDED / NOT VERIFIED` / `NEEDS RECONCILIATION`。 |

标注格式：`[E级 · 来源类别]`。例：`[E2 · H]`、`[E3 · Z+C]`、`[E4 · F]`、`[E5 · U]`。

### 1.3 强制区分（不得混写）

- 历史报告 `PASS` ≠ 当前重新测试的 `PASS`。本任务不重跑任何业务测试。
- 设计批准 ≠ 实施授权。方案 C 治理批准、OPEN-4/5 设计批准均**不含**币种写入、Migration/SQL 执行、源码实施、权限变更或 C1–F6 恢复授权。
- ZIP 内既有内容 ≠ ZIP 检查后的新开发成果。ZIP 打包前的 review/audit 文档不得当作检查后成果。
- 对话补录摘要 ≠ 原始逐字记录。所有 CCS/DR 条目 `TIME NOT RECORDED / ROLE NOT RECORDED`。
- 恢复源身份保持 `SOURCE IDENTITY: UNCONFIRMED — CURRENT SNAPSHOT ACCEPTED AS RECOVERY SOURCE`。

---

## 2. 文件索引

| 文件 | 内容 |
|---|---|
| `00_POST_ZIP_PROJECT_CONTEXT.md` | 本文：边界、证据规则、目录、基线事实、冲突提示 |
| `01_FOUNDER_DECISIONS.md` | 创始人决策与批准、编号冲突、批准范围边界 |
| `02_IMPLEMENTATION_HISTORY.md` | 实施历史：Phase 0 / WP-3 / S1-A / S1-B / PAY-SM / PAY-EI / 交易路径 |
| `03_DATABASE_AND_RUNTIME_STATUS.md` | 数据库与运行时：PG16.6 / Migration 0001–0013 / Patch / C1–F6 |
| `04_ACCEPTANCE_AND_BLOCKERS.md` | 验收结论、R0–R4、P1/P2 缺口、阻塞与禁止事项 |
| `05_CURRENT_DEVELOPMENT_BASELINE.md` | 当前源码工作副本实际状态与可信基线使用规则 |
| `06_NEXT_DEVELOPMENT_ROADMAP.md` | 后续开发路线（仅为路线，不是授权） |
| `07_EVIDENCE_GAPS.md` | 未恢复项、编号冲突、与 ZIP/R0–R4 的矛盾 |

---

## 3. 可信基线事实（当前实测）

| 项目 | 事实 | 标注 |
|---|---|---|
| 恢复源 ZIP | `GCOS_产出物分类打包_20261126.zip`，21,445,988 B，SHA-256 `c8eee09a034bdb1d7e0310344bcba13f0c6c0618536e3871d6ad54fcf2c5b5c2`；1,182 条目 = 1,001 文件 + 181 目录 | `[E3 · Z+C]` |
| 指定 `(1)` ZIP | `GCOS_产出物分类打包_20261126(1).zip` 未找到；源身份未确认 | `[E5 · U]` |
| R0 | 1,001/1,001 文件哈希 MATCH；建立恢复工作区 | `[E3 · C]` |
| R1 | `CONDITIONALLY RECONSTRUCTED — EVIDENCE GAPS REMAIN` | `[E3 · C]` |
| R2 | `CONDITIONALLY CONSOLIDATED — MISSING CONVERSATION DETAILS IDENTIFIED`；主文档 SHA `b593fb8b6c2265c532d933be2b7d2d10e00915dc6f8cc337191720b0cb6d908e` | `[E3 · C]` |
| R3 | `DESKTOP WORKSPACE RECOVERED … AWAITING INDEPENDENT ACCEPTANCE`；建立 270 文件源码工作副本 | `[E3 · C]` |
| R4 | `CONDITIONALLY ACCEPTED`（P0=0、P1=5、P2=3） | `[E3 · C]` |
| 源码工作副本 | 270 文件；无 `.git`；无真实 `.env`（仅 `.env.example`）；未初始化 Git | `[E3 · C]` |
| 历史逐字对话 | 0 条可恢复 | `[E5 · U]` |

---

## 4. 关键冲突提示（详见 07）

1. **DR-001 编号/内容冲突**：本任务书称"DR-001 交易路径方案 D：Quote → Consume → Finalize"；R1/R2/R4 的 DR-001 实为 ADR-016 方案 C 治理批准；ZIP 全库"交易路径"字面 0 命中，且"方案 D"在 ZIP 中另有两义（MED-3 直购链路 / PAY-EI `FIX-017-R1-FINAL-LOCK`）。**不裁决，NEEDS RECONCILIATION**。
2. **DR-004 编号/语义冲突**：本任务书称"DR-004 Quote 重放语义：不同 requestId 重放返回 HTTP 200"；R1/R2 的 DR-004 为应用身份 SELECT 权限；重放语义见 CCS-010/DR-018；且实际冻结源码表现为"consumed + 不同 `request_hash` → `QUOTE_IDEMPOTENCY_CONFLICT`（409）"。**记录冲突，不裁决**。
3. **ADR-016 权威文件**：ZIP 字面 0 命中，仅两份 `13_ARCHITECTURE_DECISIONS.md`；批准真实性未独立验证。
4. **Migration 0013 执行状态**：2026-11-24 台账 `NOT EXECUTED` vs 补录称隔离测试环境已执行；`NEEDS RECONCILIATION`。
5. **Phase 0 四个 SHA**：均不匹配 ZIP 快照内任何文件，无法定位原件。

---

## 5. 停止声明

本总览及同目录 7 份文件仅为历史接续文档。所有历史 PASS 均标注"未重验"；所有设计批准均标注"不含实施授权"；所有编号冲突均保留原样等待创始人裁决。本任务未实施任何业务源码或数据库变更，未授权进入下一阶段开发。完成后停止，等待创始人审核。
