# P0-A-R1 dist / 源码安全对齐报告

- 任务编号：`GCOS-POST-E-P0-A-R1-DIST-ARTIFACT-SAFETY-ALIGNMENT-001`
- 关联任务：
  - `GCOS-POST-E-P0-A-RESOLVE-UNKNOWN-SAFETY-CONTAINMENT-001`
  - `GCOS-POST-E-P0-A-INDEPENDENT-SECURITY-ACCEPTANCE-001`
- 证据生成时间 UTC：`2026-12-05T09:34:40Z`
- 任务范围：构建产物安全对齐；不修改 P0-A 已验收业务源码。

## 1. 结论

```text
DIST_ARTIFACT_STATUS: PASS
L-01_CLOSURE: PASS
SOURCE_MODIFIED: NO
DATABASE_MODIFIED: NO
MIGRATION_EXECUTED: NO
PROVIDER_CONNECTED: NO
REAL_FUNDS_TOUCHED: NO
PRODUCTION_DEPLOYED: NO
P0-B_C_D_AUTHORIZED: NO
F_G_H_AUTHORIZED: NO
COMMERCIAL RELEASE STATUS: NOT READY
```

本任务关闭的是独立安全验收中的 L-01：**当前正式本地构建产物与 P0-A 已验收源码不一致**。对齐后，`apps/api/dist` 由当前已验收源码重新生成，且官方启动入口 `node dist/main.js` 不再加载含旧 `GCOS_CASH_CLEARING` UNKNOWN 恢复分支的 `refund.service.js`。

本任务 PASS 只关闭 L-01，不自动授予 P0-A 无保留 PASS，不自动关闭 P0-04，也不代表 GCOS 商业发布 READY。

## 2. 对齐前状态

| 项目 | 值 |
|---|---|
| 当前旧 `dist/refund/refund.service.js` SHA-256 | `e4d3d7f36af175ac25beb41776541b3c69f0e22847d3cda5e027806d8ff4d134` |
| 隔离构建 `refund.service.js` SHA-256 | `4e85bbdfdf3c51103507ff74eed19e1527779b70ef81247798de1a65ca85ce11` |
| 官方启动脚本 | `node dist/main.js` |
| 是否存在 GCOS API 运行中进程 | 否；检查到的 Node 进程均属于 WorkBuddy、Adobe、MCP、Doubao / 剪映等 |
| 对齐前模块图 | 加载旧 `dist/refund/refund.service.js`；不加载 fail-closed adapter 与 order-binding adapter |

旧 `dist/refund/refund.service.js` 中仍存在风险表达式：

```js
providerFundSource: input.resolution === 'SUCCEEDED' ? 'GCOS_CASH_CLEARING' : record.providerFundSource
```

该表达式属于 P0-A 独立验收识别的旧 UNKNOWN 恢复分支。

## 3. POLICY-004 前置备份

覆盖 `apps/api/dist` 前已完成正式完整备份：

| 项目 | 值 |
|---|---|
| backup_id | `GCOS_BACKUP_20261205_171252` |
| 路径 | `I:/GCOS/GCOS_BACKUP_20261205_171252` |
| trigger | `CODE_CHANGE` |
| current | `GCOS_BACKUP_20261205_171252` |
| verification | `PASS` |
| file_count | `19541` |
| total_bytes | `2869990315` |
| zip_count | `20` |
| crc | `PASS` |
| restore_sample | `12/12 PASS` |
| missing_files | `[]` |
| prune | `PRUNE_SKIPPED` |
| deleted | `[]` |
| non_destructive | `true` |

备份验证通过后才执行构建产物对齐。未删除、未 prune、未覆盖任何历史备份。

## 4. 对齐执行

### 4.1 非破坏性保留旧产物

旧 `apps/api/dist` 未删除，而是重命名为历史产物：

```text
apps/api/dist_pre_p0a_r1_20261205
```

核验结果：

```json
{
  "status": "ALIGNED",
  "archived_dist": "apps/api/dist_pre_p0a_r1_20261205",
  "dist_before_refund_sha": "e4d3d7f36af175ac25beb41776541b3c69f0e22847d3cda5e027806d8ff4d134",
  "isolated_refund_sha": "4e85bbdfdf3c51103507ff74eed19e1527779b70ef81247798de1a65ca85ce11",
  "new_dist_refund_sha": "4e85bbdfdf3c51103507ff74eed19e1527779b70ef81247798de1a65ca85ce11",
  "hash_match": true,
  "archive_exists": true,
  "dist_exists": true,
  "dist_file_count": 1004,
  "archive_file_count": 988
}
```

### 4.2 官方构建

在隔离构建验证通过后，进一步执行 API 官方构建命令：

```bash
pnpm -C "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127" --filter @gcos/api build
```

结果：

```text
> @gcos/api@0.1.0 build
> nest build
Exit Code: 0
```

`nest-cli.json` 配置 `deleteOutDir: true`，因此官方构建会删除并重建 `apps/api/dist`；被归档的 `dist_pre_p0a_r1_20261205` 与历史 `dist_pre_final_20261204` 不受影响。

### 4.3 对齐后哈希

| 产物 | SHA-256 |
|---|---|
| `apps/api/dist/main.js` | `e964bc7a4bc8e909980baac6889e0c882112e6e19503986cb4fb72ab7c02d371` |
| `apps/api/dist/refund/refund.service.js` | `4e85bbdfdf3c51103507ff74eed19e1527779b70ef81247798de1a65ca85ce11` |
| `apps/api/dist/refund/refund.module.js` | `857750ce663055c1875821ec6c087f1d2e88271d329638e7e9e2847abf32063c` |
| `apps/api/dist/refund/adapters/fail-closed-unknown-recovery-evidence.adapter.js` | `cbbc3b158ba756ad90f02e15fb47919da521d061e60a8e00cf092ed2194f5a9e` |
| `apps/api/dist/refund/adapters/order-binding-unknown-recovery.adapter.js` | `af8e1d025ba509795b5e14b0aee37a7887f6b917e735b2a568f533c8aca3b4e1` |
| `apps/api/dist/refund/refund-unknown-evidence.js` | `b99a40a12f4d890994a05d328f1a7b5784f53bc75994d60298329b7cfcc5c24a9` |
| `apps/api/dist/refund/tests/refund-unknown-containment.test.js` | `ceaefd80a19e297331d6984e0d43b9c47dd6a624a2eb882beb636810ec3ac76d` |
| `apps/api/dist/refund/tests/refund-test-helpers.js` | `2f98f35470279b0eb493858c8842ddf19689ee9956614ee94398ea566885c0339` |

## 5. P0-A 已验收源码未修改证据

将当前源码与对齐前备份 `GCOS_BACKUP_20261205_171252` 中对应源码逐文件比对，全部一致：

| 源码文件 | 当前 SHA-256 = 备份 SHA-256 |
|---|---|
| `refund/refund.service.ts` | `569d9067a696a443ccac4e8441d05abc17030abb8710a3e40929bdf77158fcf6` |
| `refund/refund.module.ts` | `aa30cacd9040f9792912690095ac9e7604a852bcc57f7c3819f7cf1f040f7bad` |
| `refund/refund-unknown-evidence.ts` | `fffdf4b7d483fa78c2fdb15d57699acfa853d928f56e8c04c8dbf2b8b01e163e` |
| `refund/refund.ports.ts` | `01016ef0eab7f60f21947c4d994255f254405eabfd91595dee74ff58aee5f403` |
| `refund/refund.tokens.ts` | `5f503265ffdbdffcd6a3eb51af60d96a56304b4575543f633df9c26577f96cd1` |
| `refund/adapters/fail-closed-unknown-recovery-evidence.adapter.ts` | `9fded3cca6568e35627e53e292e41111d77e564b42afababb2b1e5b47123265a` |
| `refund/adapters/order-binding-unknown-recovery.adapter.ts` | `8283f66afb4973c8c493b9d73d1a5f986c7a0c1befd94b5ba155dc8aa9046ee1` |
| `refund/refund.state-machine.ts` | `53fe1971bf0ab97abdf66742afcad36e463b7b39afa44e26ee245440db0c9597` |
| `refund/tests/refund-unknown-containment.test.ts` | `74f2f22c7ef19624b6b6f872c1ac88c30829ac789908dfad28ff75d36eee2a0a0` |

结论：本任务只改变构建产物与文档/证据文件，未修改 P0-A 已验收源码。

## 6. 限制与边界

- 本任务的 PASS 仅表示当前正式本地构建产物与已验收源码对齐，旧危险恢复分支不再通过 `node dist/main.js` 可达。
- 历史产物 `dist_pre_p0a_r1_20261205` 与 `dist_pre_final_20261204` 仍保留旧逻辑，但未被任何 `package.json` 启动脚本引用；按用户约束不删除历史产物。
- 未进行真实 API 进程启动、DB/Redis/Provider 连接、真实资金或生产部署验证；因此不得把本任务表述为真实运行态 PASS。
- P0-01、P0-02、P0-03、P0-04 未因本任务关闭；F/G/H 未授权；商业发布仍为 `NOT READY`。
