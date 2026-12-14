# Phase 15 集中测试 Gate 报告

结论：`ENGINEERING_GATE: PASS`

## 1. Gate 命令与结果

所有命令均在工作区 `GCOS_WORKSPACE_20261127` 执行，原始输出见 `runtime/P15_GATE_FINAL.log`。

| Gate | 结果 |
| --- | --- |
| `pnpm typecheck` | PASS |
| `pnpm format:check` | PASS（修复首次失败后） |
| `pnpm lint` | PASS |
| `pnpm build` | PASS |
| `pnpm test` | PASS |
| `node scripts/verify-baseline.mjs` | PASS 21/21 |
| `node scripts/verify-migration-ledger.mjs` | PASS 52/52 |
| 冻结文件 SHA-256 | 3/3 未变 |
| 敏感扫描（源码口径） | 769 files / 0 hits |
| 隔离 PG16 只读控制表探测 | PASS |
| 定向安全回归 | 29/29 PASS |

## 2. 全量测试明细

| 包 | Test Files | Tests |
| --- | --- | --- |
| `packages/contracts` | 6 passed | 76 passed |
| `packages/shared` | 5 passed | 53 passed |
| `packages/scan-core` | passWithNoTests | 0 |
| `apps/web` | 40 passed | 237 passed |
| `apps/worker` | 5 passed | 19 passed |
| `apps/api` | 125 passed / 14 skipped | 923 passed / 171 skipped |

合计：181 Test Files passed / 14 skipped；1,308 tests passed / 171 skipped / 0 failed。skipped 项依赖外部 Provider、真实身份或生产环境，不计入 passed。

## 3. 过程中的真实失败与修复

1. **format:check 首次失败**：6 个文件不符合 Prettier 规则，包括本阶段修改的 Ops 读路径文件与先前 W3 文件。已对这些文件执行格式化并重跑，最终 PASS。
2. **敏感扫描首次宽口径命中 1 处**：命中位于 `packages/contracts/node_modules/@redocly/cli`，属于 vendored 依赖，不是项目源码。已按排除依赖与构建目录的源码口径重跑，769 files / 0 hits。
3. **P1-B 首次运行 PARTIAL**：postgres 重启后列表不可见与 PRE_COMMIT 未触发；已分别通过读取路径修复与唯一 idempotency subject 修复，最终 15/15 PASS。

## 4. 隔离 PG16 只读探测

| 项 | 值 |
| --- | --- |
| registry | 56 行 / 28 唯一 migration |
| current | 28 |
| baseline | 24 |
| applied history | 50 |
| `mfa_recovery_request` RLS / FORCE RLS | true / true |

未执行生产 Migration，未在线切换默认模式。

## 5. 判定

```text
ENGINEERING_GATE: PASS
FULL_TEST: 1308 passed / 171 skipped / 0 failed
M0_BASELINE: 21/21
MIGRATION_LEDGER: 52/52
SECURITY_REGRESSION: 29/29
```

证据：`runtime/P15_GATE_FINAL.log`、`runtime/P15_GATE_UNIT.log`。
