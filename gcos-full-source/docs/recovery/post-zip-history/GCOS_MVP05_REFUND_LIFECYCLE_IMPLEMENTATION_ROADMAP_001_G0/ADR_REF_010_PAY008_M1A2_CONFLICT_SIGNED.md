# ADR-REF-010 — PAY-008 与 M1-A.2「不实现退款」声明冲突的正式解决方案（SIGNED 更新版）

| 字段 | 内容 |
|---|---|
| ADR 编号 | `ADR-REF-010` |
| 当前状态 | **`SIGNED`** |
| 前态 | `FORMALIZED`，`SIGNED` 待定（已由本更新版解除） |
| 日期 | 2026-12-03 |
| 决策依据 | 创始人批准 DR-REF-010 = A（复用 PAY-008），并要求通过 ADR 解决与冻结 M1-A.2 声明的冲突 |
| 正式签署依据 | 已批准的 DR-REF-010 决策记录 + 2026-12-03 创始人明确确认“DR-REF-010 的创始人批准即构成 ADR-REF-010 的正式签署依据，无需额外重复签署” + 本 ADR 原文件 SHA-256 |
| 相关 DR | DR-REF-003（独立通道/PAY-SM 冻结）、DR-REF-005（DR-M1A2-002 保持 OPEN）、DR-REF-010（PAY-008 启用） |
| 影响文件 | 均为文档层；**不修改任何冻结文件** |
| Supersedes | `GCOS_MVP05_REFUND_FOUNDER_DECISION_ARCHIVE_001/ADR_REF_010_PAY008_M1A2_CONFLICT.md`，SHA-256 `6c89872bd2de7d5ab862a86eb60c750a1fea2c76531f23395ad448dc010ac5b5` |

---

## 0. 签署状态更新说明

本文件是 ADR-REF-010 的 `SIGNED` 更新版，不覆盖原始 `FORMALIZED` 文件。原始文件及其 SHA 由 `HISTORY_PRESERVATION_G0.md` 固定。

创始人于 2026-12-03 明确确认：

```text
DR-REF-010 的创始人批准即构成 ADR-REF-010 的正式签署依据，无需额外重复签署。
授权将 ADR-REF-010 从 FORMALIZED / SIGNATURE PENDING 更新为 SIGNED。
```

据此：

- `BLOCKER-ADR-REF-010-SIGNOFF` **已解除**。
- ADR-REF-010 当前状态为 **`SIGNED`**。
- 未伪造签名、签名图片、时间戳或其他不存在的签署凭证。
- 本签署只覆盖 ADR-REF-010 的契约分层解决方案；**不扩大为 R1/R2 实施授权**。

---

## 1. 上下文（Context）

退款业务需要买家提交退款申请入口。DR-REF-010 批准复用 `docs/07_OPENAPI_P0.yaml` 中已存在的 PAY-008 `POST /orders/{orderId}/refund-requests`。但 M1-A.2 阶段有明确声明“不实现退款 schemas/APIs”（DR-M1A2-002 OPEN）。二者存在表面冲突，需正式解决，且不得重审或篡改已批准的历史决策。

## 2. 冲突事实（一手核对，附证据）

| 事实 | 文件与行 | 原文要点 |
|---|---|---|
| PAY-008 端点存在 | `docs/07_OPENAPI_P0.yaml:326-341` | `POST /orders/{orderId}/refund-requests`，`operationId: processPayment_008`，summary “PAY-008 Create refund request (original currency/channel; idempotent)”，参数 `IdempotencyKey`，响应 202/422 |
| `RefundRequest` schema 存在 | `docs/07_OPENAPI_P0.yaml:581-586` | `required: [reason, amount]`，`amount: Money` |
| docs/07 是 M0 骨架且非 final | `docs/07_OPENAPI_P0.yaml` head | `title: GCOS Core API — P0 Contract (M0 design)`、`version: 0.1.0-m0`、`NOT final: endpoints, fields, enums and errors must be completed before M1` |
| M1-A.2 是独立子集契约 | `packages/contracts/openapi.m1a2.yaml:6-12` | “declares ONLY the payment-intent and webhook data contracts... **NOT a diff of the frozen M0 skeleton docs/07_OPENAPI_P0.yaml, which is unchanged**” |
| M1-A.2 明确不声明退款 | 同上 `:11` | “Explicitly NOT declared: refund schemas/APIs (DR-M1A2-002 OPEN)” |
| 退款事件不在 M1-A.2 声明 | 同上 `:144` | “E-06/E-07 refund events NOT declared (DR-M1A2-002 OPEN)” |
| payment.ts 词汇边界 | `packages/contracts/src/payment.ts:16-17` | `refund_*`/`disputed` 词汇仅表达冻结状态机词表；M1-A.2 不实现 transitions/events/APIs |

## 3. 决策（Decision）

**采用契约分层解释（Contract-Layer Interpretation）：启用 PAY-008 不构成解冻 M1-A.2，也不修改任何冻结文件。**

论证：

1. **两个契约属于不同层与其各自范围**：
   - `docs/07_OPENAPI_P0.yaml` 是 M0 P0 API 契约骨架，PAY-008 是其内既有端点定义，且骨架自述 `NOT final`（本就预留 M1 补全）。
   - `packages/contracts/openapi.m1a2.yaml` 是 M1-A.2 的**独立数据契约子集**，其“不声明退款”是对 M1-A.2 阶段范围的声明，并明确它不是 docs/07 的 diff、docs/07 保持 unchanged。
2. 因此“M1-A.2 不实现退款”与“M0 骨架中定义 PAY-008”**并不矛盾**；冲突仅来自误把两者视作同一契约层。
3. 启用 PAY-008 = 在 M0 骨架层启用一个既有端点定义，供独立退款业务通道使用；**不修改 M1-A.2 文件、不修改 payment.ts、不修改 payment-state-machine.ts、不关闭 DR-M1A2-002**。

## 4. 启用范围（Scope of PAY-008）

- 启用项：仅 `POST /orders/{orderId}/refund-requests`（PAY-008）作为**退款申请受理入口**；请求体 `RefundRequest={reason, amount}`；响应 202（Accepted）+ `IdempotencyKey` 幂等。
- 认证/授权：买家凭证（BuyerSessionGuard + CSRF + token→订单绑定），order 从路径与 session 派生；tenant 从服务端派生，禁止 caller 传入。
- **不启用**：M1-A.2 中未声明的退款 schemas/APIs、退款事件（E-06/E-07）、Provider 退款 API。
- **PAY-SM 仍冻结**：不新增任何退款状态转换；PAY-008 受理后进入独立退款业务状态机，与 PAY-SM 完全解耦（DR-REF-003）。

## 5. 请求如何进入独立退款业务状态机

```
买家 POST /orders/{orderId}/refund-requests (PAY-008, 202)
   │  IdempotencyKey + {reason, amount}
   ▼
[服务端] 解析 buyer session/token → tenant, orderId, orderItemId（服务端派生）
   │  可信事务边界内计算并锁定可退额度（DR-REF-011：只信 refundId，不信 caller 累计额）
   ▼
创建退款单 status=REQUESTED，返回 202 {refundId, status, ...}
   │
   ▼
独立退款业务状态机：REQUESTED → UNDER_REVIEW → APPROVED（仅平台，DR-REF-001）
   → PROCESSING → SUCCEEDED/FAILED/UNKNOWN（平台权威事件）
   │  PAY-SM 全程不参与；无退款 PaymentState 转换
   ▼
SUCCEEDED（仅全额，DR-REF-002）→ v1 policy 闸门（DR-REF-012）→ 账务 posting + entitlement revoke
```

关键约束：PAY-008 只负责**进入 REQUESTED**，不产生账务、不撤销权限、不占用 PAY-SM 状态；后续全部由独立状态机与平台审批驱动。

## 6. 对冻结文件与历史的处理

- `docs/07_OPENAPI_P0.yaml`、`packages/contracts/openapi.m1a2.yaml`、`packages/contracts/src/payment.ts`、`packages/contracts/src/payment-state-machine.ts`：**全部保持原样**。
- DR-M1A2-002 继续 OPEN（DR-REF-005）；本 ADR 不关闭它、不重开其费用政策。
- 上一轮 `DECISION_REQUESTS.md` 原文件保留（SHA `5c89eb8d...`）；DR-REF-010 状态变更记录于 `DR_REF_DECISION_STATUS.md` 及本目录 `DR_REF_DECISION_STATUS_G0.md`。
- 本 `SIGNED` 更新版以**新文件**形式归档，不改写原始 `FORMALIZED` ADR。

## 7. 原阻断项处理（Blocker Resolution）

原始 ADR 在“如需额外创始人签署”的条件下设置过阻断项：

```text
BLOCKER-ADR-REF-010-SIGNOFF
```

2026-12-03 创始人明确确认：

```text
DR-REF-010 的创始人批准即构成 ADR-REF-010 的正式签署依据，无需额外重复签署。
授权将 ADR-REF-010 从 FORMALIZED / SIGNATURE PENDING 更新为 SIGNED。
```

处理结果：

- `BLOCKER-ADR-REF-010-SIGNOFF`：**RESOLVED / CLOSED**。
- 当前签署状态：**`SIGNED`**。
- 不存在额外重复签署要求。
- 未伪造签名、签名图片、时间戳或其他不存在的签署凭证。

## 8. 签署依据索引

| 依据 | 内容 |
|---|---|
| 已批准的 DR-REF-010 决策记录 | `GCOS_MVP05_REFUND_FOUNDER_DECISION_ARCHIVE_001/FOUNDER_DECISION_ARCHIVE.md` §3、§4；`DR_REF_DECISION_STATUS.md` DR-REF-010 行 |
| 本次创始人明确确认记录 | 任务书 `GCOS-MVP05-REFUND-LIFECYCLE-IMPLEMENTATION-ROADMAP-001` 第一节“正式治理依据”；归档于本目录 `G0_SIGNATURE_EVIDENCE.md` |
| 对应 ADR 文件及 SHA-256 | 原文件 `ADR_REF_010_PAY008_M1A2_CONFLICT.md`，SHA-256 `6c89872bd2de7d5ab862a86eb60c750a1fea2c76531f23395ad448dc010ac5b5`；本 SIGNED 更新版 SHA 见本目录 `SHA256_MANIFEST.txt` |

## 9. 结论

```text
ADR-REF-010: SIGNED — CONTRACT-LAYER RESOLUTION
PAY-008 enabled at M0 skeleton layer; M1-A.2 frozen subset untouched; PAY-SM frozen; independent refund state machine.
BLOCKER-ADR-REF-010-SIGNOFF: RESOLVED / CLOSED
```

签署状态：`SIGNED`。  
本签署不等于 R1 或 R2 实施授权；退款源码、Migration 0025、PG16 运行态验证仍需各自单独书面授权。
