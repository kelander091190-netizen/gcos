# PAY-EI-001 最终证据索引

本索引覆盖本轮 PAY-EI-001 定向修复的原始证据与本次证据补充产物。原始日志均保留原样，未覆盖、未重写。所有 SHA-256 均可由 `EVIDENCE_COMPLETION_SHA256.txt` 核验；该清单排除自身。

## 1. 授权与基线

| 类别 | 文件（相对本轮任务目录） | 用途 | SHA-256 |
|---|---|---|---|
| 授权 | `FOUNDER_APPROVAL_REGISTRATION.md` | 创始人批准选项 A、范围与禁止事项 | `9e5a07f207d73a5b4d4d77ec85d089f4f7af4b8509266b4fce76925769aba0cf` |
| 基线 | `PRE_REPAIR_BASELINE.md` | 修复前两个允许修改文件与三个冻结文件 SHA | `e345eaf02bb2ba45d6ee8e122da0d9b86ed38eeead99115a5f2db3389d58a96b` |

## 2. 源码与冻结文件

| 类别 | 文件（相对工作区根目录） | 用途 | SHA-256 |
|---|---|---|---|
| 修改源码 | `apps/api/src/payment-intake/postgres-payment-intake.store.ts` | PAY-EI-001 adapter 修复 | `b722d6328d7587925a8f2e8fea6a8d11f547182195ae77429c60ef6e086263ea` |
| 修改测试 | `apps/api/src/payment-intake/postgres-payment-intake.store.test.ts` | PAY-EI-001 回归与 aborted transaction 测试 | `21b80c9e9ff9c69631d67a0f32e2f7ef7032674e623c9eb216754b7e936c246d` |
| 冻结 | `infrastructure/db/0023_payment_event_intake.sql` | 0023 Up Migration | `7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8` |
| 冻结 | `infrastructure/db/0023_payment_event_intake.down.sql` | 0023 fail-closed Down | `82bdc0a91a0b931f61fd5c052ab2aba0e24aa67924b22cc783b96e373e217de4` |
| 冻结 | `packages/contracts/src/payment-state-machine.ts` | PAY-SM 冻结 reducer | `10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869` |

## 3. 原始日志与复验脚本

| 类别 | 文件（相对本轮任务目录） | 用途 | SHA-256 |
|---|---|---|---|
| 脚本 | `PG16_PAY_EI_001_TARGETED_REVALIDATION.js` | PG16 定向复验入口 | `4026e394d272cdc3128ad8a0b5efc94bf8c961949c6a83dd33a0271617fd217b` |
| 原始日志 | `PG16_TARGETED_REVALIDATION_FIRST_ATTEMPT.log` | SAVEPOINT 修复前首次失败，状态 FAIL | `4e381fae01b37ce7f4d349eed4ceb172932bfcf2ed025fea37426983f16f7386` |
| 原始日志 | `PG16_TARGETED_REVALIDATION.log` | SAVEPOINT 修复后最终 PASS | `2b5266ae54758ed8a11d9b469eb631ddf371ff1c77f0e3c130e6d3787261e007` |
| 原始日志 | `OFFLINE_VALIDATION.log` | 定向测试、API 全量、typecheck、build 与冻结 SHA | `c69e782b86f18e17a14119629506ca4e96c2a9156481b229c36a4a26c067ba8a` |

## 4. 先前交付文件

| 类别 | 文件（相对本轮任务目录） | 用途 | SHA-256 |
|---|---|---|---|
| 报告 | `FINAL_ACCEPTANCE_REPORT.md` | 此前完成的集中验收报告 | `87884c7e29e5e1800eeb70f1937ec9d58ca2ff37dad52df2147de89ca8e37ac5` |
| 索引 | `EVIDENCE_INDEX.md` | 此前完成的证据索引 | `2cc47fb06e6c1d2143bb00d5af5fbc7fe2d20e45badf046c2ec603717a66eac0` |
| 状态 | `STATUS.md` | 此前完成的状态摘要 | `88309d5e3763948e88523dc4a3deeb25f48e038a6cbcb9759e6c1556461c6983` |
| 清单 | `SHA256_MANIFEST.txt` | 此前完成的 17 项 SHA 清单 | 见清单自身校验 |

## 5. P0 备份证据

| 类别 | 文件（相对本轮任务目录） | 用途 | SHA-256 |
|---|---|---|---|
| 配置 | `P0_BACKUP_CONFIG_SHORT.json` | 本轮备份配置 | `206e955eb6053e149aaa23c086a0ce973f8865592eabc57a87147ac2a9c76075` |
| 原始日志 | `P0_BACKUP_RUN.log` | 备份运行原始 JSON 结果 | `afaaf3e5258901d31c074656b3ba8558e2ca3659b678f8e5a6838382b7e466fe` |
| 摘要 | `BACKUP_RESULT.md` | 备份结果摘要 | `20c05c2d808781e581f20e143f628d8a976bdfaa4cc67d1589ee8e4c2c53bb19` |

## 6. 本次证据补充产物

| 类别 | 文件（相对本补充目录） | 用途 | SHA-256 |
|---|---|---|---|
| 提取 | `PG16_IDENTITY_AND_TEST_EXTRACT.md` | PG16 身份、首次失败、最终结果、duplicate/conflict/immutability 证据提取 | 见 `EVIDENCE_COMPLETION_SHA256.txt` |
| 提取 | `MIGRATION_LEDGER_SNAPSHOTS.md` | Ledger before/after 与 0023 UP CURRENT 证明 | 见 `EVIDENCE_COMPLETION_SHA256.txt` |
| 提取 | `FROZEN_SHA_COMPARISON.md` | 冻结文件与授权修改文件 SHA 对比 | 见 `EVIDENCE_COMPLETION_SHA256.txt` |
| 提取 | `BACKUP_VERIFICATION_EXTRACT.md` | P0 备份验证结果提取 | 见 `EVIDENCE_COMPLETION_SHA256.txt` |
| 报告 | `FINAL_ACCEPTANCE_REPORT.md` | 本次最终证据完整性验收报告 | 见 `EVIDENCE_COMPLETION_SHA256.txt` |
| 索引 | `FINAL_EVIDENCE_INDEX.md` | 本文件 | 见 `EVIDENCE_COMPLETION_SHA256.txt` |
| 清单 | `EVIDENCE_COMPLETION_SHA256.txt` | 所有本次索引文件的 SHA-256 清单 | 排除自身 |

## 7. 核验结论

- 原始日志 SHA 与本轮 `SHA256_MANIFEST.txt` 一致，未被本证据补充改写。
- 首次 PG16 复验保持 `FAIL`；最终 PG16 复验为 `PASS`，二者不混淆。
- Migration 0023 仍为 `UP CURRENT`，Ledger 前后快照一致。
- 冻结文件 3/3 未变。
- 本证据补充未执行源码修改、Migration、数据库操作或新备份。
