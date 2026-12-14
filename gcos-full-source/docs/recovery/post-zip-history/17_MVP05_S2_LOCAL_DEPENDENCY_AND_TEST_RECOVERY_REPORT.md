# 17 — MVP-05 S2 本地依赖与测试恢复报告

- 任务编号：`GCOS-MVP05-S2-LOCAL-DEPENDENCY-AND-TEST-RECOVERY-001`
- 日期：2026-11-28
- 类型：FOUNDER DIRECTED DEVELOPMENT
- 优先级：P0
- 基线：16 号实施报告及当前工作区
- 结论：**依赖恢复成功；测试环境可执行；部分既存/新发现缺陷未通过，按任务书标记 FAIL/BLOCKED，未擅自修改源码。报告完成后停止，等待创始人验收。**

## 0. 重要说明

本轮严格区分四类证据：

| 等级 | 含义 |
|---|---|
| PASS | 命令真实执行，退出码 0，结果达标 |
| FAIL / BLOCKED | 命令真实执行但退出码非 0，或资源缺失无法执行；**未写成 PASS** |
| NOT RUN | 未在本轮执行 |
| STATE VERIFIED | 文件/哈希/配置的只读核验结果 |

本轮**未修改**任何业务源码、测试源码、SQL、Migration、锁文件或依赖版本；仅新增依赖目录 `node_modules`、构建产物 `packages/*/dist`、测试日志与本报告。

## 1. 第一阶段：完整备份

按任务书执行既有入口 `E:\AI智能\2026-11-27-22-41-29\GCOS_BACKUP_SYSTEM\RUN_BACKUP.cmd`：

| 项目 | 结果 |
|---|---|
| 新备份编号 | `GCOS_BACKUP_20261128_013345` |
| 路径 | `I:\GCOS\GCOS_BACKUP_20261128_013345` |
| 文件数量 | 2,615（含 16 号全部源码、文档、测试与证据） |
| 总字节 | 183,983,144 |
| ZIP 数量 | 13 |
| SHA-256 | manifest 2,615/2,615 一致；mismatches 0 |
| 生成文件副清单 | 7/7 一致 |
| CRC / `testzip()` | 13/13 PASS |
| 恢复抽样 | 12/12 PASS |
| `verify` | **PASS**（关键文件 8/8 存在） |
| 16 号关键文件读回 | 20 条关键 manifest 记录逐文件读回 SHA 一致，0 不一致 |
| 非托管历史 ZIP | `GCOS_产出物分类打包_20261126.zip` 哈希未变 |
| 滚动保留 | 9 份受管备份全部保留，`deleted: []`，未删除任何旧备份 |

备份成功，未触发“失败即停止”条件。详细备份报告见该备份目录内 `GCOS_BACKUP_REPORT.md`。

## 2. 第二阶段：依赖恢复

### 2.1 工具链检查（STATE VERIFIED）

| 项目 | 实际值 |
|---|---|
| Node.js | `v22.22.2`（满足 `engines.node >=22.0.0`） |
| Corepack | `0.34.6` |
| pnpm（全局 PATH） | `12.6.0` |
| npm | `10.9.7` |
| 项目声明 | `packageManager: pnpm@10.28.2` |
| Corepack 解析 | `corepack pnpm --version` → `10.28.2`；在项目目录直接调用 `pnpm --version` → `10.28.2`（自动按 packageManager 切换） |
| 注册表 | `https://registry.npmjs.org/`（无本地/用户 `.npmrc`） |

`package.json` / `pnpm-lock.yaml` / `pnpm-workspace.yaml` 执行前 SHA-256 分别为 `28e4b09b…`、`e0e6ce97…`、`4fd6f6d5…`，执行后完全一致。

### 2.2 严格锁文件恢复过程

1. **离线尝试（FAIL，真实错误已记录）**
   - 命令：`corepack pnpm install --frozen-lockfile --offline`
   - 退出码：`1`
   - 错误：`ERR_PNPM_NO_OFFLINE_TARBALL — A package is missing from the store but cannot download it in offline mode. The missing package may be downloaded from https://registry.npmjs.org/prettier/-/prettier-3.10.1.tgz.`
   - 进度：`Packages: +578`，仅 `reused 12`，未绕过锁文件。
2. **在线 frozen-lockfile 安装（PASS）**
   - 命令：`corepack pnpm install --frozen-lockfile --prefer-offline`
   - 退出码：`0`
   - 结果：`resolved 578, reused 12(+565), downloaded 565, added 578, done`；生命周期脚本（esbuild、msgpackr-extract、@nestjs/core postinstall）正常完成。
   - 耗时：`45m 43.2s using pnpm v10.28.2`；期间出现 `Tarball download average speed 1 KiB/s … below 50 KiB/s` 警告，但下载完成。
   - 日志：`GCOS_BACKUP_SYSTEM/PHASE2_INSTALL.log`。
   - **未修改** `package.json`、`pnpm-lock.yaml`、依赖版本；未使用 `--no-frozen-lockfile`、未手工塞入依赖、未伪造成功。

## 3. 第三阶段：本地代码测试（真实命令 / 退出码 / 结果）

所有命令均在项目工作区执行；日志逐项保存在 `E:\AI智能\2026-11-27-22-41-29\GCOS_BACKUP_SYSTEM\PHASE3_*.log`。

| # | 项目 | 真实命令 | 退出码 | 真实结果 | 判定 |
|---|---|---|---|---|---|
| 0a | 构建共享包（首次尝试） | `corepack pnpm build:packages` | 1 | `ERR_PNPM_BAD_PM_VERSION`：脚本内嵌套调用全局 `pnpm` 12.6.0，与 `packageManager: pnpm@10.28.2` 冲突 | FAIL（工具调用方式问题） |
| 0b | 构建共享包（修正调用） | `pnpm build:packages` | 0 | shared/contracts/scan-core `tsc -p tsconfig.json` 全部成功 | **PASS** |
| 1 | Cart Vitest | `cd apps/api && pnpm exec vitest run src/cart/cart.service.test.ts` | 1 | `1 failed | 20 passed (21)`；失败为**第 15 项既有断言** `expected 3500 to be 6000` | **FAIL / BLOCKED** |
| 2 | API 全量测试 | `pnpm --filter @gcos/api test` | 1 | `1 failed | 149 passed | 143 skipped (293)`；唯一失败同上 | **FAIL / BLOCKED** |
| 3 | Quote Vitest | `cd apps/api && pnpm exec vitest run src/quote` | 0 | 4 个测试文件全部通过，`57 passed (57)` | **PASS** |
| 4 | API typecheck | `pnpm --filter @gcos/api typecheck` | 2 | 10 个 TS 错误：9 个在 `cart.service.ts`（`CART_MERCHANT_MISMATCH`/`CART_VERSION_CONFLICT`/`PRICE_CHANGED`/`QUOTE_EXPIRED`/`QUOTE_ALREADY_CONSUMED` 不属于 `ApiErrorCode`）；1 个在 `quote.service.test.ts:463` 未使用变量 | **FAIL / BLOCKED** |
| 5 | API lint | `pnpm --filter @gcos/api lint` | 1 | 11 个错误，**全部**在 `src/quote/quote.service.test.ts`（1 未使用变量 + 10 个 `no-explicit-any`）；Cart 文件 0 错误 | **FAIL / BLOCKED** |
| 6 | shared 测试 | `pnpm --filter @gcos/shared test` | 0 | 5 文件 / `53 passed (53)`，含 `error-codes.test.ts`、`fee-calculator.test.ts` | **PASS** |
| 7 | contracts 测试 | `pnpm --filter @gcos/contracts test` | 1 | 65 个测试通过，但 `open3-contract-sync.test.ts` 套件加载失败：`ENOENT … docs\07_OPENAPI_P0.yaml` | **FAIL / BLOCKED** |
| 8 | Cart 领域检查 22/22 | `node --experimental-strip-types apps/api/src/cart/cart.domain.check.mjs` | 0 | `PASS 22 / 22`（结果文件 `S2C_IDEMPOTENCY_CHECK_RESULT.json`） | **PASS** |

### 3.1 失败项归因（不修改，仅报告）

1. **Cart 第 15 项断言**：`cart.service.test.ts:285` 期望 `subtotalMinor === 6000`，但调用的是 `add(productId, quantity: 2, …)`；`addItem` 的设计是加购固定 1 件，`quantity` 字段由 `setQuantity` 单独处理，实际小计为 `1000 + 2500 = 3500`。该断言在 16 号任务前即存在，**非本轮或 S2C 修复引入**。16 号新增的第 16–21 项用例全部通过。
2. **API typecheck 的 9 个 Cart 错误**：16 号任务把 `cart.service.ts` 的错误码类型从共享 `ErrorCode` 改为 API-local `ApiErrorCode`，但 `api-error.ts` 的 `ApiErrorCode` 只列出部分码，遗漏了上述 5 个既有码。这是**16 号任务引入的真实类型回归**，本轮首次具备运行条件时暴露；按任务书不擅自修改，需授权修复。
3. **Quote 测试 lint/未使用变量**：`quote.service.test.ts` 既有问题，非本轮引入。
4. **contracts 套件缺文件**：`docs/07_OPENAPI_P0.yaml` 在当前恢复工作区不存在（ZIP 恢复缺口），非本轮引入。

### 3.2 证据等级说明

- 依赖可用后，Vitest/typecheck/lint 均**真实执行**；上表退出码为命令实际退出码。
- “20 passed (21)”不等于 Cart 测试整体 PASS；因退出码 1，判定为 FAIL/BLOCKED。
- `S2C_IDEMPOTENCY_CHECK_RESULT.json` 的 22/22 PASS 是**环境无关领域检查**，不替代 Vitest 服务层测试。

## 4. 第四阶段：边界核验（STATE VERIFIED，2026-11-28 安装与测试后复算）

| 核验项 | 结果 |
|---|---|
| 16 号 Cart 幂等修复仍存在 | `cart.service.ts:125` 仍有 `assertSameQuoteAnchor(existing, dto.quoteId)`；`:44` 仍有 `CART_QUOTE_CONFLICT → 409`；SHA `2edca953824f981e…` 与 16 号执行后一致 |
| `CART_QUOTE_CONFLICT` 定义 | `cart.domain.ts:21/234`、`common/api-error.ts:69` 均存在；SHA 未变 |
| Q-A 凭证边界文档 | `16A_MVP05_S2_QUOTE_BOUNDARY_Q_A_DECISION.md` SHA `0bbd76e1adc39521…` 未变；15/15A/15B 原文未改 |
| 0013 及 0001–0012 Migration | `infrastructure/db/` 共 28 个 SQL（含 patch/down）前后 SHA 全部 SAME，变更数 0 |
| Payment / FeeCalculator / 支付状态机 | `packages/contracts/src/payment-state-machine.ts`、`packages/shared/src/fee-calculator.ts` SHA 未变 |
| CartModule 适配器 | 仍绑定 `InMemoryCartCatalog / InMemoryCartQuotes / InMemoryCartRepository`，未切换 PostgreSQL；`cart.module.ts` SHA `15058bf9df434833…` 未变 |
| 依赖清单 / 锁文件 | `package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml` SHA 与执行前一致 |
| 源码变更集合 | 相对 16 号执行后基线：**0 变更、0 删除**；新增 116 个文件全部为 `packages/{shared,contracts,scan-core}/dist/` 构建产物 |
| 真实支付 / Provider 操作 | 无；Cart 目录仅有“NO orderId / NO payment state / never creates an order”的注释契约，无 provider 调用 |

## 5. 未解决问题与后续授权建议

1. **需授权修复 typecheck 回归（P0）**：在 `apps/api/src/common/api-error.ts` 的 `ApiErrorCode` 补齐 5 个既有码，或让 `cart.service.ts` 继续用共享 `ErrorCode` 并单独处理 `CART_QUOTE_CONFLICT`。本轮未改。
2. **需授权修正 Cart 第 15 项测试断言**：改为调用 `setQuantity` 后再断言 6000，或把期望改为 3500。本轮未改。
3. **需授权清理 `quote.service.test.ts` 既有 lint/typecheck 问题**（未使用变量、`any`）。
4. **需恢复 `docs/07_OPENAPI_P0.yaml`**：属 ZIP 恢复缺口；恢复后重跑 contracts 套件。本轮未创建，避免伪造契约文件。
5. 数据库运行态、0014 Migration、PostgreSQL Repository 仍**未获授权、未实施**；内存适配器仍非生产持久化实现。

## 6. 停止条件

本轮已完成备份、依赖恢复、测试执行与边界核验，报告完成即停止，等待创始人验收。未修改冻结架构、依赖版本或任何业务源码；未执行 SQL/Migration、未连接数据库、未部署生产环境。
