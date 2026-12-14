# History Preservation Evidence — GCOS-MVP05-REFUND-LIFECYCLE-IMPLEMENTATION-ROADMAP-001 / G0

生成时间：2026-12-03  
任务性质：`G0 — ADR 正式签署归档`，仅文档与决策档案操作。  
原则：**原始归档目录不覆盖、不删除、不就地改写**；G0 更新以新目录 + 显式 `Supersedes` 关系记录。

## 1. 原始归档目录状态

原始目录：

```text
docs/recovery/post-zip-history/GCOS_MVP05_REFUND_FOUNDER_DECISION_ARCHIVE_001/
```

在本 G0 任务中保持原样。G0 开始前对其 12 份纳入 SHA 清单的文件进行逐文件复算，结果与原 `SHA256_MANIFEST.txt` 完全一致：

```text
PRE-G0 SHA VERIFICATION: 12/12 OK
```

原始关键文件 SHA-256：

| 文件 | SHA-256（G0 前态） |
|---|---|
| FOUNDER_DECISION_ARCHIVE.md | `6c9dad07ce5030a017d1d2cd921fac7ff019be7f682283a7d41040f91749744d` |
| DR_REF_DECISION_STATUS.md | `9b5382859cdf62ba377c8db65ba1018be78e58ba93e70402cf7572f0fd1f2396` |
| ADR_REF_010_PAY008_M1A2_CONFLICT.md | `6c89872bd2de7d5ab862a86eb60c750a1fea2c76531f23395ad448dc010ac5b5` |
| REFUND_DECISION_IMPLEMENTATION_BASELINE.md | `67c75ccaa0e35d1d19af09d22eac6f4281ed6ab21f1abe5581d07c4ebe8af655` |
| FINAL_ACCEPTANCE_REPORT.md | `a6c73756dd15d31a9b722683ea0f59ca1784615605687242e1eec1c12f41f838` |

## 2. G0 更新版与 Supersedes 关系

| G0 文件 | Supersedes 原始文件 | 原始 SHA-256 |
|---|---|---|
| ADR_REF_010_PAY008_M1A2_CONFLICT_SIGNED.md | ADR_REF_010_PAY008_M1A2_CONFLICT.md | `6c89872bd2de7d5ab862a86eb60c750a1fea2c76531f23395ad448dc010ac5b5` |
| FOUNDER_DECISION_ARCHIVE_G0_ADDENDUM.md | FOUNDER_DECISION_ARCHIVE.md | `6c9dad07ce5030a017d1d2cd921fac7ff019be7f682283a7d41040f91749744d` |
| DR_REF_DECISION_STATUS_G0.md | DR_REF_DECISION_STATUS.md | `9b5382859cdf62ba377c8db65ba1018be78e58ba93e70402cf7572f0fd1f2396` |
| REFUND_DECISION_IMPLEMENTATION_BASELINE_G0.md | REFUND_DECISION_IMPLEMENTATION_BASELINE.md | `67c75ccaa0e35d1d19af09d22eac6f4281ed6ab21f1abe5581d07c4ebe8af655` |

## 3. 未修改范围声明

G0 未修改、未执行、未连接：

- 未修改 `PAY-SM` / `PAY-EI` 源码。
- 未修改 Migration 0001–0024。
- 未修改权威 V2 Migration 控制 SQL。
- 未执行任何 SQL 或 Migration。
- 未连接任何数据库。
- 未启动 R1 退款业务源码实施。
- 未创建或执行 Migration 0025。
- 未接入真实 Provider、真实资金、退款、结算或 Payout。
- 未伪造签名、签名图片、时间戳或其他不存在的签署凭证。

## 4. 结论

```text
G0 HISTORY PRESERVATION: PASS
ORIGINAL ARCHIVE DIR: UNCHANGED
G0 UPDATES: NEW FILES WITH EXPLICIT SUPERSEDES
```
