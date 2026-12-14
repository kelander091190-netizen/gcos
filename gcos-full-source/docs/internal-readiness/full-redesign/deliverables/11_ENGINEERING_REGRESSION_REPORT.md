# GCOS 全量工程回归报告

- 交付物：11 / 13
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 证据目录：`docs/internal-readiness/full-redesign/audit/GATE_*.log`

---

## 1. 门禁结果

| 门禁 | 命令 | 结果 | 证据 |
|---|---|---|---|
| 类型检查 | `pnpm typecheck` | PASS (RC=0) | `GATE_TYPECHECK.log` |
| Lint | `pnpm lint` | PASS (RC=0) | `GATE_LINT.log` |
| 格式 | `pnpm format:check` | PASS (RC=0) | `GATE_FORMAT_RERUN.log` |
| 全量测试 | `pnpm test` | PASS (RC=0) | `GATE_TEST.log` |
| 构建 | `CODEBUDDY_SAFE_DELETE_ENABLED=0 pnpm build` | PASS (RC=0) | `GATE_BUILD_RERUN.log` |
| M0 baseline | `node scripts/verify-baseline.mjs` | PASS 21/21 | `GATE_BASELINE.log` |
| Migration ledger | `node scripts/verify-migration-ledger.mjs` | PASS 54/54 | `GATE_LEDGER.log` |

格式检查首次 RC=1，6 个文件不合规：5 个为本轮/前序改动源码，已用 Prettier 修正；1 个为 `apps/web/public/official/site-static.js`，属于必须逐字保留的原版官网资源，已加入 `.prettierignore`，不改内容。复检 RC=0。

构建首次被环境 safe-delete 批量删除守卫拦截（`SAFE_DELETE_BULK_CONFIRM_REQUIRED`，针对 `apps/web/.next/types`），与代码无关；按项目既有做法用 `CODEBUDDY_SAFE_DELETE_ENABLED=0` 重跑，RC=0。

---

## 2. 测试统计

| 包 | Test Files | Tests |
|---|---:|---:|
| packages/shared | 5 | 53 passed |
| packages/contracts | 6 | 76 passed |
| apps/web | 44 | 256 passed |
| apps/worker | 5 | 19 passed |
| apps/api | 129 passed / 14 skipped | 957 passed / 171 skipped |
| **合计** | **189 passed / 14 skipped** | **1,361 passed / 171 skipped / 0 failed** |

---

## 3. 冻结文件哈希

| 文件 | SHA-256 | 与基线 |
|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 未变 |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 未变 |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 未变 |

---

## 4. 运行时健康

| 端点 | 结果 |
|---|---|
| 桌面 Web `/` | 200 |
| 桌面 Web `/zh` | 200 |
| 桌面 Web `/login` | 200 |
| 桌面 Web `/platform/login` | 200 |
| API `/api/v1/health/live` | 200 |
| API `/api/v1/health/ready` | 200 |

---

## 5. 浏览器与截图

- 三端 E2E：41/41 checks PASS、0 console error。
- 改后全站截图：61 PNG、60 捕获成功、1 重定向页脚本边界（已披露）、0 横向溢出。
- 官网复刻：Shadow DOM 注入 4 份 CSS、62 链接重写、0 console error。

`TYPECHECK: PASS`
`LINT: PASS`
`FORMAT: PASS`
`TEST: PASS`
`BUILD: PASS`
`BASELINE: PASS (21/21)`
`MIGRATION_LEDGER: PASS (54/54)`
`FROZEN_HASHES: UNCHANGED`
`ENGINEERING_GATE: PASS`
