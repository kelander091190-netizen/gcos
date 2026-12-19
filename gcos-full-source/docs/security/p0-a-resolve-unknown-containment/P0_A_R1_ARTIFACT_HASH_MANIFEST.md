# P0-A-R1 Artifact Hash Manifest

- 任务编号：`GCOS-POST-E-P0-A-R1-DIST-ARTIFACT-SAFETY-ALIGNMENT-001`
- 生成时间 UTC：`2026-12-05T09:34:40Z`
- 说明：本清单固定 P0-A-R1 的交付文档、证据脚本、正式构建产物、归档产物与关键源码 SHA-256。
- 本文件自身 SHA-256 不在本文件内自引用，增量同步后由 `<BACKUP_ROOT>/_backup_system/current_updates_log.ndjson` 记录。

## 1. 交付文档与证据脚本

| 文件 | SHA-256 |
|---|---|
| `P0_A_R1_DIST_SOURCE_ALIGNMENT_REPORT.md` | `8abedd55b7015722191b2121708d5ef14e33803fae539272f201fc5ddac605ca` |
| `P0_A_R1_BUILD_AND_ENTRYPOINT_AUDIT.md` | `21c08e0c15151cbc30ebd491c4d89503cbb455279e2ae88407162cc9b468219e` |
| `P0_A_R1_RUNTIME_SECURITY_VERIFICATION.md` | `e0edb82d04007ab1883dbfe5a2c7a687cef544332a460959c1476ecb50fa19f5` |
| `P0_A_R1_FINAL_REPORT.md` | `8c4c15f298b7e78afce04717f4b3d88add38c570ae1841cd05d10ae9c6215cab` |
| `evidence/P0_A_R1_COMPILED_RUNTIME_CHECK.js` | `456dd7cfb1eddf23284f4d1571a1f4d5abcd1be543f1c5536750718a36b00ed4` |
| `evidence/P0_A_R1_ENTRYPOINT_MODULE_GRAPH_CHECK.js` | `c9aa4fa7a4dc78b227cf215fed711461f66b9666ef3e8e5d6ac662f108394e19` |

## 2. 构建配置与备份指针

| 文件 | SHA-256 |
|---|---|
| `apps/api/package.json` | `62ea5570064a2c70fefffa09b83fdffc40db65ad67b63b96850a29296a075b1e` |
| `apps/api/tsconfig.json` | `3aa10f1155db663a50e0350b3eaa197726054aa2ef96aad34d1aad758f567a85` |
| `apps/api/nest-cli.json` | `bcb15e3049ff5d131762d2bfe3a6f917c3c64c83ac772467a4073975cd423b5b` |
| `<BACKUP_ROOT>/_backup_system/CURRENT.json` | `7c1460b2d3892f77bf4cbe1125d180c45ceaecf41667ea9769435da0a630d7909` |

## 3. 当前正式构建产物 `apps/api/dist`

| 文件 | SHA-256 |
|---|---|
| `main.js` | `e964bc7a4bc8e909980baac6889e0c882112e6e19503986cb4fb72ab7c02d371` |
| `refund/refund.service.js` | `4e85bbdfdf3c51103507ff74eed19e1527779b70ef81247798de1a65ca85ce11` |
| `refund/refund.module.js` | `857750ce663055c1875821ec6c087f1d2e88271d329638e7e9e2847abf32063c` |
| `refund/adapters/fail-closed-unknown-recovery-evidence.adapter.js` | `cbbc3b158ba756ad90f02e15fb47919da521d061e60a8e00cf092ed2194f5a9e` |
| `refund/adapters/order-binding-unknown-recovery.adapter.js` | `af8e1d025ba509795b5e14b0aee37a7887f6b917e735b2a568f533c8aca3b4e1` |
| `refund/refund-unknown-evidence.js` | `b99a40a12f4d890994a05d328f1a7b5784f53bc75994d60298329b7cfcc5c24a9` |
| `refund/tests/refund-unknown-containment.test.js` | `ceaefd80a19e297331d6984e0d43b9c47dd6a624a2eb882beb636810ec3ac76d` |
| `refund/tests/refund-test-helpers.js` | `2f98f35470279b0eb493858c8842ddf19689ee9956614ee94398ea566885c0339` |

## 4. 归档与历史产物

| 文件 | SHA-256 | 说明 |
|---|---|---|
| `apps/api/dist_pre_p0a_r1_20261205/refund/refund.service.js` | `e4d3d7f36af175ac25beb41776541b3c69f0e22847d3cda5e027806d8ff4d134` | 本任务归档的旧 dist |
| `apps/api/dist_pre_final_20261204/refund/refund.service.js` | `e4d3d7f36af175ac25beb41776541b3c69f0e22847d3cda5e027806d8ff4d134` | 历史 dist，保留；未被启动入口引用 |

## 5. P0-A 已验收源码

当前源码与 `GCOS_BACKUP_20261205_171252` 中对齐前备份逐文件一致。

| 源码文件 | SHA-256 |
|---|---|
| `apps/api/src/refund/refund.service.ts` | `569d9067a696a443ccac4e8441d05abc17030abb8710a3e40929bdf77158fcf6` |
| `apps/api/src/refund/refund.module.ts` | `aa30cacd9040f9792912690095ac9e7604a852bcc57f7c3819f7cf1f040f7bad` |
| `apps/api/src/refund/refund-unknown-evidence.ts` | `fffdf4b7d483fa78c2fdb15d57699acfa853d928f56e8c04c8dbf2b8b01e163e` |
| `apps/api/src/refund/refund.ports.ts` | `01016ef0eab7f60f21947c4d994255f254405eabfd91595dee74ff58aee5f403` |
| `apps/api/src/refund/refund.tokens.ts` | `5f503265ffdbdffcd6a3eb51af60d96a56304b4575543f633df9c26577f96cd1` |
| `apps/api/src/refund/adapters/fail-closed-unknown-recovery-evidence.adapter.ts` | `9fded3cca6568e35627e53e292e41111d77e564b42afababb2b1e5b47123265a` |
| `apps/api/src/refund/adapters/order-binding-unknown-recovery.adapter.ts` | `8283f66afb4973c8c493b9d73d1a5f986c7a0c1befd94b5ba155dc8aa9046ee1` |
| `apps/api/src/refund/refund.state-machine.ts` | `53fe1971bf0ab97abdf66742afcad36e463b7b39afa44e26ee245440db0c9597` |
| `apps/api/src/refund/tests/refund-unknown-containment.test.ts` | `74f2f22c7ef19624b6b6f872c1ac88c30829ac789908dfad28ff75d36eee2a0a0` |

## 6. 前置备份摘要

| 项目 | 值 |
|---|---|
| backup_id | `GCOS_BACKUP_20261205_171252` |
| path | `<BACKUP_ROOT>/GCOS_BACKUP_20261205_171252` |
| file_count | `19541` |
| total_bytes | `2869990315` |
| zip_count | `20` |
| verification | `PASS` |
| crc | `PASS` |
| restore_sample | `12/12 PASS` |
| prune | `PRUNE_SKIPPED` |
| deleted | `[]` |
