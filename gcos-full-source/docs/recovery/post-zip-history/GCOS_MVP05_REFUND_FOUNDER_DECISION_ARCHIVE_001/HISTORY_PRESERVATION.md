# History Preservation Evidence — GCOS-MVP05-REFUND-FOUNDER-DECISION-ARCHIVE-001

生成时间：2026-12-03
性质：证明本任务**未静默覆盖或删除历史版本**。

## 1. 原始版本目录（保持原样）

`docs/recovery/post-zip-history/GCOS_MVP05_REFUND_LIFECYCLE_DESIGN_AND_CHANGE_PROPOSAL_001/`（上一轮退款设计基线，2026-12-03 03:10–03:24 生成）在本任务中**未修改、未删除、未覆盖**。以下为任务开始时（本归档写入前）逐文件 SHA-256，作为历史固定证据：

| 文件 | SHA-256（原始版本） |
|---|---|
| DECISION_REQUESTS.md | `5c89eb8d0533b1431bbda1a31cffe20bc086ca86970215aea6e314635c644ff9` |
| FINAL_ACCEPTANCE_REPORT.md | `e25b18224d359f1de8505e33a530d6c7db4ea27e4b68e62f0396f16b2f2c3d58` |
| REFUND_LIFECYCLE_BASELINE.md | `7cdf45d0e83deadfc79db204771e8ec332884fa03e0faa367848620c54c9b9cb` |
| REFUND_BUSINESS_RULES.md | `1e5b1b2fc309c0f0be7ff7c16e5bb97c260db161621124c2fc513c118fe60e90` |
| REFUND_API_CONTRACT.md | `0b1a09ac421d38ba6f839fc86003d639a0a8e19c4228e3fe2f071d170998876d` |
| REFUND_ENTITLEMENT_REVOCATION_DESIGN.md | `13f9153c8290ba27c4b15ff4f7b4295c4b704105db45631a1061c8fa1016b0ac` |
| REFUND_STATE_MACHINE_FINAL_DESIGN.md | `965643a36674ab6f1bc112953f802af39f111a800a8c6b93ac34e8d23e7cf6df` |
| MIGRATION_0025_CHANGE_PROPOSAL.md | `fe04f1be2b3396643d89892b32cf33b02f6a1b7e861a05ba503de83ad32d756e` |
| REFUND_PG16_TEST_MATRIX.md | `5778ee79c2aa634a40e1b06e9bc55071bfb0a6b3cb5540b6ffd3e34ab6506b5b` |
| MIGRATION_0023_0024_REGISTRATION_STATUS.md | `3c07b6436427dbb75598619867711f9ad3a30fc7e93e6fe7d64254c6a45051a6` |
| SHA256_MANIFEST.txt | `b81cc4d413e6a1d171ce19a71c345227bec2bd5cce82a41d017b0a0581fc1b3d` |

## 2. 版本关系

本任务目录 `GCOS_MVP05_REFUND_FOUNDER_DECISION_ARCHIVE_001/` 中的 6 份更新版规格均为**新文件**，头部标注 `Supersedes` 指向上一轮同名文件及其 SHA。它们**不替换、不重命名、不删除**原始文件。

- `REFUND_STATE_MACHINE_FINAL_DESIGN.md`（更新版）Supersedes 原始 `965643a3...`
- `REFUND_BUSINESS_RULES.md`（更新版）Supersedes 原始 `1e5b1b2f...`
- `REFUND_API_CONTRACT.md`（更新版）Supersedes 原始 `0b1a09ac...`
- `REFUND_ENTITLEMENT_REVOCATION_DESIGN.md`（更新版）Supersedes 原始 `13f9153c...`
- `MIGRATION_0025_CHANGE_PROPOSAL.md`（更新版）Supersedes 原始 `fe04f1be...`
- `REFUND_PG16_TEST_MATRIX.md`（更新版）Supersedes 原始 `5778ee79...`

## 3. 冻结文件与历史决策

- `docs/07_OPENAPI_P0.yaml`、`packages/contracts/openapi.m1a2.yaml`、`packages/contracts/src/payment.ts`、`packages/contracts/src/payment-state-machine.ts`、`infrastructure/db/*`（0001–0024）、权威 V2 控制 SQL：本任务**未修改**。
- 既有 ADR / 创始人决策档案（`01_FOUNDER_DECISIONS.md`、`FOUNDER_DECISIONS_FINAL.md` 等）：本任务**未修改**，仅参照其格式。
- DR-M1A2-002：继续 OPEN，未关闭。

## 4. 追加式原则

`FOUNDER_DECISION_ARCHIVE.md`、`DR_REF_DECISION_STATUS.md`、`ADR_REF_010_PAY008_M1A2_CONFLICT.md` 一经生成即为归档记录；任何后续修订须以新版本文件 + 显式 Supersedes 完成，不得就地覆盖。
