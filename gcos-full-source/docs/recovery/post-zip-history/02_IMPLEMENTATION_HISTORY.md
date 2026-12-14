# 02 · 实施历史（ZIP 检查后视角）

| 字段 | 内容 |
|---|---|
| 文档任务编号 | GCOS-POST-ZIP-DEVELOPMENT-CONTINUITY-001 |
| 性质 | PROJECT CONTINUITY RESTORATION / DOCUMENTATION ONLY |
| 标注体系 | `[E级 · 来源类别]`，定义见 `00_POST_ZIP_PROJECT_CONTEXT.md` §1 |
| 关键区分 | 实施完成（声明）/ 自动化测试通过 / 数据库真实验证 / 独立验收 / BLOCKED / 历史报告声明 |

---

## 1. 时间线（按阶段；除 S4 当前核验外均为历史声明，未重验）

| 时间 | 阶段/事件 | 状态类型 | 标注 |
|---|---|---|---|
| 2026-11-21 | PRD v2.2 完整整合版形成（ZIP 内既有，非检查后成果） | 文档基线 | `[E3 · Z]` |
| 2026-11-23 | B3 基线异常：交付报告被任务书覆盖，随后单文件恢复 | 历史事件（未重验） | `[E2 · H]` |
| 2026-11-24 | 全局盘点与路线校准；Migration 0013 四项 SHA 登记（`NOT EXECUTED`）；OPEN-2/3 批准 | 历史审计/批准 | `[E2 · H]` |
| 2026-11-25 | OPEN-4/5 与 U-1/U-2 批准（DESIGN ONLY） | 创始人历史批准 | `[E4 · H]` |
| 2026-11-26 | ZIP 快照生成（1,001 文件，SHA `c8eee09a…c5b5c2`） | 文件事实 | `[E3 · Z+C]` |
| 日期未逐条记录 | Phase 0 完成独立验收并关闭；A/B/C 代码级验收通过 | 独立验收结论（声明） | `[E2 · H]` |
| 日期未逐条记录 | WP-3 实施完成，独立验收 `CONDITIONALLY ACCEPTED` | 实施完成 + 有条件通过（声明） | `[E2 · H]` |
| 日期未逐条记录 | PG16.6 隔离库、Migration 执行、环境 healthy、API PID 18855、只读运行时 PASS | 执行报告声明 | `[E2 · H]`（未重测 `[E5 · U]`） |
| 日期未逐条记录 | C1–F6 执行结论 BLOCKED；C1 因空币种表 HTTP 500 | BLOCKED | `[E2 · H]` |
| 2026-11-27 | 创始人批准方案 C 币种治理架构（仅治理决策） | 创始人批准 | `[E4 · F]` |
| 2026-11-27 | R0–R4 恢复工作 | 当前实测 | `[E3 · C]` |

---

## 2. Phase 0（A/B/C 代码级验收与历史关闭结论）

| 项目 | 结论 | 标注 |
|---|---|---|
| Phase 0 独立验收 | 已完成独立验收并**正式关闭** | `[E2 · H]`（CCS-001/DR-011；未重验） |
| A/B/C 验收范围 | A/B/C **代码级验收通过**；PG、浏览器、Airwallex 外部验证**不属于**已完成的代码级验收 | `[E2 · H]`（CCS-002） |
| 独立验收报告 SHA | `989c9d383b702f9d0234c9d0a56d8ac154068f6d78aa095cab9eb1598d85ed0a` | `[E5 · U]`（文件名未提供；R4 核验不匹配快照内任何文件） |
| 实施报告 SHA | `591e7864b47c5274e3eae710b6057f7ea7b883c8feefe9fa923d5547e0e5bb35` | `[E5 · U]`（同上） |
| Evidence Restore SHA | `d4abf40d1566e387646251953ab34cd59fa349d005e71d79dd8614a0a6aa426d` | `[E5 · U]`（同上） |
| 13 项冻结文件聚合 SHA | `2558c9ba1b981f20a55b5400e9c037eecb1481eccfd18c4da2dd077266faef89` | `[E5 · U]`（聚合口径未提供，未重算） |

**历史关闭结论为声明级，PHase 0 四个 SHA 无法定位原件，不作为当前通过依据。**

---

## 3. WP-3 / Phase 1（Quote 首次消费与重放）

| 项目 | 内容 | 标注 |
|---|---|---|
| 实施状态 | WP-3 实施已完成（声明） | `[E2 · H]`（CCS-007） |
| 验收结论 | 独立验收 `CONDITIONALLY ACCEPTED` | `[E2 · H]`（CCS-008/DR-016） |
| 唯一出口 | 首次消费/重放唯一出口为冻结门面 `gcos_quote_order_finalize` | `[E3 · Z+C]`（CCS-009/DR-017；函数体在 `0013_quote_fee.sql` 可核验存在） |
| 冻结门面实现 | SQL 函数执行 access lookup → 租户校验 → quote `FOR UPDATE` → order INSERT → bind → consume → 90 天 history window | `[E3 · Z+C]` |
| 重放语义（摘要） | 同一 Quote + 同一有效 Token，不同 requestId 重放返回首次消费原订单 HTTP 200 | `[E2 · H]`（CCS-010/DR-018；**与实际源码冲突，见 §3.1**） |
| Mock 局限 | Mock 不能证明数据库并发与原子性 | `[E2 · H]`（CCS-011/DR-019） |
| 真实 PG 验证 | 后来在隔离测试环境恢复后推进 | `[E2 · H]`（本次未启动 PG `[E5 · U]`） |

### 3.1 重放语义冲突（记录，不裁决）

- `[E2 · H]` 摘要（CCS-010/DR-018 / 本任务书）：同一 Quote + 同一有效 Token，**不同 requestId** 重放返回首次消费原订单 **HTTP 200**。
- `[E3 · Z+C]` 冻结源码：`apps/api/src/quote/quote.service.ts` 中 `requestHash = hashToken(dto.requestId)`；若 `q.status === 'consumed'` 且 `q.request_hash !== requestHash` → 抛 conflict。`infrastructure/db/0013_quote_fee.sql` 的 `gcos_quote_order_finalize` 中 `v_q.request_hash IS DISTINCT FROM p_request_hash` → `RAISE EXCEPTION 'QUOTE_IDEMPOTENCY_CONFLICT' USING ERRCODE = '22023'`（对应 OPEN-3 的 409）。
- `[E2 · H]` ZIP `D1-04`：同幂等键 + 规范化业务字段 Hash 相同才返回首次订单；Key 相同内容不同则冲突。
- **判定**：摘要的"不同 requestId 仍 200"与实际源码"不同 requestHash → 409"存在冲突；三种表述适用场景可能不同（Token 重放 vs Idempotency-Key 内容敏感幂等），当前材料不足以统一，**保留冲突并标记 `NEEDS RECONCILIATION`**，不裁决、不改码。

---

## 4. S1-A FeeCalculator 与 Quote 类型（源码可直接证明）

| 项目 | 内容 | 标注 |
|---|---|---|
| `packages/shared/src/fee-calculator.ts` | "FeeCalculator — S1-A pure fee calculation skeleton"；256 行；纯计算，无 PG/SQL/Repository/Service；冻结映射 D1-02 五金额、BigInt/floor、REGION→GLOBAL 不叠加、2^53-1 上限、未批准币种 fail-closed | `[E3 · Z+C]` |
| `packages/shared/src/quote-types.ts` | "Quote / FeeLine DTOs and DB-function call type wrappers — S1-A skeleton"；233 行；纯类型 + 校验器，不执行 DB 调用；`QUOTE_ACCESS_INTENTS=['CONSUME','HISTORY_READ']` | `[E3 · Z+C]` |
| 授权边界 | S1-A：PURE COMPUTATION ONLY / TYPES ONLY；OPEN-2、OPEN-3 仍 TODO，未在此定案 | `[E3 · Z+C]` |

> 说明：S1-A 骨架在 ZIP 快照中**存在且可核验**（与此前恢复档案中"仅摘要级"不同）；文件存在性为当前实测，但**未运行编译/测试**，不声明功能验收通过。

---

## 5. S1-B Quote 应用服务（源码可直接证明）

| 项目 | 内容 | 标注 |
|---|---|---|
| `apps/api/src/quote/quote.service.ts` | "Quote application service (S1-B, founder-authorized 2026-11-25)"；551 行 | `[E3 · Z+C]` |
| Token 返回 | 明文 access token 在内存生成，**首次创建响应返回一次**，永不持久化/记录；仅 `token_hash`（SHA-256 64-hex）入库 | `[E3 · Z+C]` |
| 金额语义 | 消费金额来自持久化 Quote 快照，不接受客户端金额字段（OPEN-2 / D3）；`assertAmountMatches` 校验 | `[E3 · Z+C]` |
| Quote/Access 创建 | `INSERT quote` → 冲突时同内容幂等重放（无 token）；新 Quote 生成 token 并调用 `gcos_quote_access_create` 契约 | `[E3 · Z+C]` |
| `approved_currency` | 白名单读取 + fail-closed（OPEN-4，read only） | `[E3 · Z+C]` |
| 错误码 | 统一防枚举 `NOT_FOUND`（OPEN-3）；`QUOTE_IDEMPOTENCY_CONFLICT` 映射 | `[E3 · Z+C]` |
| 数据库链接状态 | 源码注释明确：0013 Up/Down **NOT EXECUTED**，只读门面与 quote 表在冻结 SQL 中存在但未部署；`gcos_quote_access_create/revoke` 与金额一致性断言为 PENDING INCREMENT SQL PATCH，未授权 | `[E3 · Z+C]` |
| Mock 边界 | Mock 测试验证编排，**非**真实 PG 集成 | `[E3 · Z+C]` |

---

## 6. PAY-SM reducer 与 DEC-003-1（源码可直接证明）

| 项目 | 内容 | 标注 |
|---|---|---|
| `packages/contracts/src/payment-state-machine.ts` | "PAY-SM 支付状态机纯逻辑 Reducer — GCOS-PAY-SM-IMPLEMENTATION-001"；517 行；纯转换逻辑，无 IO/DB/网络/时钟/随机数 | `[E3 · Z+C]` |
| DEC-003-1 方案 A | 注释引用"创始人正式决策 DEC-003-1：方案 A（EVENT_ID_CONFLICT → needs_review）"；`EVENT_ID_CONTENT_CONFLICT` → `needs_review`；保留首次摘要不覆盖 | `[E3 · Z+C]` + `[E4 · F]` |
| 冻结边界 | 不新增 PaymentState/ErrorCode；不改 `payment.ts`/`amount.ts`/`webhook.ts`；不实现退款/拒付/requires_action 完整流程；CANDIDATE ≠ 履约授权 | `[E3 · Z+C]` |

---

## 7. PAY-EI 状态：DESIGN ONLY

| 项目 | 内容 | 标注 |
|---|---|---|
| 设计文档 | `docs/PAY_EI_*` 系列（B1、B2、DESIGN_REPORT、DESIGN_REVIEW_FIX_001~016 等，约 50 份）位于设计文档备份；任务类型 `DESIGN ONLY / READ ONLY` | `[E3 · Z+C]` |
| 实现状态 | 源码工作副本中未检出 PAY-EI 实现文件；保持 DESIGN ONLY | `[E3 · C]` |
| 运行时验证 | 文档标注 `NOT RUNTIME VERIFIED`；PG16 真实数据库验证挂起 | `[E2 · H]` + `[E5 · U]` |
| 冻结边界 | 不修改 PAY-SM / DEC-003-1 / 方案 D / FIX 系列冻结文件 | `[E2 · H]` |

---

## 8. 交易路径方案 D（Quote → Consume → Finalize）

| 项目 | 内容 | 标注 |
|---|---|---|
| 任务书表述 | "DR-001 交易路径方案 D：Quote → Consume → Finalize" | `[E2 · F]` |
| 源码可证部分 | `gcos_quote_order_finalize` 门面按 access lookup → 校验 → order INSERT → bind → consume → history window 编排；`gcos_quote_consume` / `gcos_quote_order_bind` 为其内部函数，不授予 `gcos_app` | `[E3 · Z+C]` |
| 未证部分 | ZIP 全库"交易路径"字面 0 命中；无"DR-001 交易路径方案 D"权威决策文件；与 R1 DR-001（方案 C 治理）编号冲突 | `[E5 · U]` |
| 判定 | 代码层流程可证，"DR-001 / 方案 D"编号归属未证；保留冲突，等待创始人裁决 | `NEEDS RECONCILIATION` |

---

## 9. 模块实施/验收状态矩阵（历史声明，未重验）

| 模块 | 实施状态 | 独立验收 | 标注 |
|---|---|---|---|
| Phase 0（A/B/C） | 完成（声明） | 完成并关闭（声明） | `[E2 · H]` |
| WP-3 / Quote 首次消费 | 完成（声明） | CONDITIONALLY ACCEPTED | `[E2 · H]` |
| 身份/租户/成员/RLS | VERIFIED（历史审计） | ACCEPTED（历史） | `[E2 · H]` |
| 商户资料 / 店铺 / 数字商品 | VERIFIED（历史） | — | `[E2 · H]` |
| 文件（上传/扫描/下载） | IMPLEMENTED | ACCEPTED WITH CONDITIONS（真实 MinIO/ClamAV 复验未完成） | `[E2 · H]` |
| 订单（数字）/交付权益 | VERIFIED（Mock 支付） | — | `[E2 · H]` |
| 平台管理（RBAC/审核/审计） | VERIFIED（历史） | — | `[E2 · H]` |
| Website Builder W0/W1-A/B/C | ACCEPTED WITH CONDITIONS | Tag `v0.6.0` 历史陈述 | `[E2 · H]` |
| 支付/费率/退款/账本/通知/订阅/geo | NOT STARTED 或仅 Mock | — | `[E2 · H]` |
| PG16 / API 只读验证 | 环境 healthy（声明） | PASS（历史声明） | `[E2 · H]` |
| Quote DB C1–F6 | BLOCKED | 未通过 | `[E2 · H]` |
| 币种治理 / ADR-016 | 方案 C 架构批准 | 批准真实性待验证 | `[E4 · F]` + `[E5 · U]` |

> 历史自动化测试数字（API 103 pass/75 skip、Web 96、Shared 5、Contracts 40）均为历史声明；本任务未运行任何测试 `[E2 · H]`。

---

## 10. 停止声明

本文件按阶段登记实施历史，所有"完成/PASS"均标注为历史声明并注明未重验；源码可直接证明的部分仅声明文件存在与内容，不声明功能验收。发现的重放语义冲突与 DR-001/DR-004 编号冲突均保留，不裁决。本任务未修改任何源码、SQL、Migration 或数据库，完成后停止，等待创始人审核。
