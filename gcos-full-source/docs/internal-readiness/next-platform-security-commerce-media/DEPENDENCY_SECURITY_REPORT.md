# DEPENDENCY_SECURITY_REPORT — 依赖漏洞审计与修复终态（任务书 §9，第二步已执行）

- 任务：GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001
- 作者：security-lead（依赖修复所有权：根 `package.json`、`pnpm-lock.yaml`、各 workspace `package.json` 的 dependency/devDependency 段）
- 执行时序：第一步审计（未改 E 盘）→ team-lead 发话进入第二步实际修复 → 本文件为终态记录。
- 证据目录：`docs/internal-readiness/next-platform-security-commerce-media/evidence/security/`
  - `pnpm_audit_pre_upgrade.json`（升级前 `pnpm audit --json` 原始输出，SHA256 `4571553ae6c33997b0afde6f18025b2a4b98b1ca354ba7b0c720683e3ac088ec`；与 qa-lead `evidence/qa/ev_pnpm_audit.json` 逐字节相同）
  - `pnpm_audit_post_upgrade.json`（升级后终态 `pnpm audit --json` 原始输出，SHA256 `c4482bd78414f1d5101cc3d6aef62b71b991e46c37e410647849a3cc797015e1`）
  - `SBOM_pre_upgrade.json`（CycloneDX 1.5，699 组件）/ `SBOM.json`（CycloneDX 1.5，667 组件，终态）
  - `logs/`：`api_tsc_final.log`、`api_vitest_final.log`、`web_tsc_final.log`、`web_vitest_final.log`、`web_next_build_default_distdir_blocked.log`、`web_next_build_distdir_final.log`、`pnpm_install_final.log`、`pnpm_install_vite6.4.6.log`、`pnpm_lockfile_only_vite6.4.6.log`

---

## 1. 结论摘要（先读这一页）

| 指标 | 升级前（pre） | 升级后（post，终态） |
| --- | --- | --- |
| metadata.vulnerabilities.critical | **3** | **0** |
| metadata.vulnerabilities.high | **18** | **0** |
| metadata.vulnerabilities.moderate | **31**（advisories 枚举 30，工具口径差 1 条，见 §6） | **4** |
| metadata.vulnerabilities.low | **6** | **0** |
| metadata.dependencies | 705 | 675 |
| advisories 枚举条数 | **57** | **4** |

- **critical 3 / high 18 全部清零**（`pnpm audit --json` 实测）。
- 残留 **4 条 moderate**（已逐条列明 §5），均**不在运行路径**；其中 3 条的唯一完整修复路径是 NestJS 10→11，而 NestJS 11 在 `apps/api` 触发 **1 个测试文件失败**（§4.3），按「回归必须回退不得硬压」已回退 NestJS 到 10.x。
- 回归验证（终态工具链：NestJS 10.4.22 + vitest 4.1.12 + vite 6.4.6）：
  - `apps/api` `tsc --noEmit` **EXIT=0**；`vitest run` **EXIT=0**，`201 passed | 20 skipped`（files），`1811 passed | 215 skipped`（tests）
  - `apps/web` `tsc --noEmit` **EXIT=0**；`vitest run` **EXIT=0**，`20 passed`（files），`303 passed`（tests）
  - `apps/web` `next build`：默认 distDir（`.next`）被**沙箱 safe-delete 工具护栏**拦截（非代码/依赖原因，见 §4.4）；以 `NEXT_DIST_DIR=.next_seclead_final` 全新目录构建 **EXIT=0**；构建后 `apps/web/tsconfig.json` 已还原为 1,750 B / `375a7c34…`。
- **构建验证（§4.6，补做）**：`pnpm build:packages` **EXIT=0**（首次 EXIT=2 系 `@gcos/contracts` 既有缺 `@types/node`，补声明后通过）、`pnpm --filter @gcos/api build`（`nest build`，CLI 10 + glob 14.0.6）**EXIT=0**、`pnpm --filter @gcos/worker build` **EXIT=0** ⇒ **保留 `glob@10.4.5→14.0.6`**。补 `@types/node` 后重跑 audit 仍为 `0 / 0 / 4 / 0`。
- `pnpm-lock.yaml` 终态（补 `@types/node` 后 `21fe3d13b92ae1b87908f785c260b47e15203c18131c1b042bd73fe4c1d31396`；补之前为 `e40e58a5…b6bb8f`），6/6 workspace `vitest --version` = **4.1.12**、`vite --version` = **6.4.6**。

---

## 2. 逐项修复计划表（critical 3 + high 18，共 21 条 advisories）

> 列含义：包名 / 升级前版本 / 目标版本 / 漏洞编号（GHSA + pnpm advisory id）/ 依赖路径 / 手段（override 或主版本升级）/ 兼容性风险。

### 2.1 Critical（3 → 0）

| 包 | 升级前 | 目标/终态 | GHSA（id） | 依赖路径 | 手段 | 兼容性风险 / 结果 |
| --- | --- | --- | --- | --- | --- | --- |
| vitest | 2.1.9 | **4.1.12** | GHSA-5xrq-8626-4rwp（1139528，<3.2.6） | `apps__api > vitest`、`apps__web > vitest`、`apps__worker > vitest`、`packages__* > vitest` | 主版本升级（6 个 workspace `devDependencies.vitest: ^4.1.12`） | 中：vitest 4 需 vite ≥6（已同步对齐，见 §2.2 vite）；实测 api 1811 passed / web 303 passed，EXIT=0 |
| tinypool | 1.1.1 | **已移除**（vitest 4.1.12 不再依赖 tinypool 1.x） | GHSA-5gmw-xhrv-c9v3（1241260，≤2.1.0） | `vitest 2.1.9 > tinypool` | 随 vitest→4.1.12 消除 | 低；终态 lock 无 tinypool |
| tinypool | 1.1.1 | **已移除** | GHSA-85c8-ppgw-ccpr（1241261，<2.1.2） | 同上 | 同上 | 同上 |

### 2.2 High（18 → 0）

| # | 包 | 升级前 | 目标/终态 | GHSA（id） | 依赖路径 | 手段 | 兼容性风险 / 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | body-parser | 1.20.4 | **1.20.9** | GHSA-27r3-jxmh-p828（1243073） | `@nestjs/platform-express > body-parser`、`express > body-parser` | override `body-parser@1.20.4 → 1.20.9` | 低（同 1.x 补丁版）；审计通过 |
| 2 | glob | 10.4.5 | **14.0.6** | GHSA-5j98-mcp5-4vw2（1109842，CLI 命令注入） | `@nestjs/cli > glob`（dev-only） | override `glob@10.4.5 → 14.0.6`（另保留 `glob@13.0.6 → 14.0.6`） | 中：major 14 跨 3 个主版本；但仅 @nestjs/cli（构建期）使用、运行路径不触达；api tsc/vitest 与 web build 均通过（nest CLI build 未在本次验证范围，见 §7 未验证项） |
| 3 | js-yaml | 4.1.0 | **4.3.3** | GHSA-52cp-r559-cp3m（1123911） | `@nestjs/swagger > js-yaml` | override `js-yaml@4.1.0 → 4.3.3` | 低（同 4.x 系列）；swagger 文档生成路径；api tsc/vitest 通过 |
| 4 | js-yaml | 4.1.0 | **4.3.3** | GHSA-5p4m-2wfm-xmqj（1138115） | 同上 | 同上 | 同上 |
| 5 | js-yaml | 4.1.0 | **4.3.3** | GHSA-2883-xcg3-v3hh（1193727） | 同上 | 同上 | 同上 |
| 6 | lodash | 4.17.21 | **4.18.1** | GHSA-r5fr-rjxr-66jc（1115806，≤4.17.23 代码注入） | `@nestjs/config > lodash`、`@nestjs/swagger > lodash` | override `lodash@4.17.21 → 4.18.1` | 低（同大版本 minor 安全版；lock 原本已存在 4.18.1） |
| 7–13 | multer | 2.0.2 | **2.5.0** | GHSA-xf7r-hgr6-v32p（1113635）、GHSA-v52c-386h-88mc（1113636）、GHSA-5528-5vmv-3xc2（1113996）、GHSA-72gw-mp4g-v24j（1121089）、GHSA-wc9g-mqfw-jrwm（1193790）、GHSA-535w-7cp7-47q4（1193793）、GHSA-q7qp-rjg7-q26m（1243083） | `@nestjs/platform-express > multer`（dev/运行时包存在，但**全仓源码无 `FileInterceptor/UploadedFile/multer` 使用**，grep=0，运行不可达） | override `multer@2.0.2 → 2.5.0` | 低：仅 @nestjs/platform-express 的 multer 中间件路径使用；源码零使用；实测不回归 |
| 14 | picomatch | 4.0.1 | **4.0.7**（终态亦见 4.0.4，均 ≥4.0.4） | GHSA-c2c7-rcm5-vvqj（1115554） | `@angular-devkit/core > picomatch`（dev-only） | override `picomatch@4.0.1 → 4.0.7` | 低（同 4.x） |
| 15 | postcss | 8.4.31 | **8.5.33** | GHSA-6g55-p6wh-862q（1124252） | `next > postcss` | override `postcss@8.4.31 → 8.5.33`（与 lock 既有 8.5.33 合并去重） | 低（next 15 允许 8.x）；next build EXIT=0 |
| 16 | postcss | 8.4.31 | **8.5.33** | GHSA-r28c-9q8g-f849（1139510） | 同上 | 同上 | 同上 |
| 17 | tmp | 0.0.33 | **0.2.7** | GHSA-ph9p-34f9-6g65（1120654） | `@nestjs/cli > external-editor > tmp`（dev-only） | override `tmp@0.0.33 → 0.2.7` | 中：0.0.33→0.2.7 跨 minor 语义；仅 CLI 交互编辑路径（本环境非交互不触达） |
| 18 | vite | 5.4.21 | **6.4.6** | GHSA-587h-7wmj-h5pm（1242658，≤6.4.3） | `apps__api > vitest > vite`（以及其余 5 个 workspace 的 vitest peer） | **显式 devDependency**：6 个 workspace 的 `devDependencies.vite: "6.4.6"` + 根 override `"vite": "6.4.6"` | 中：5→6 major；vitest 4.1.12 要求 vite ^6/^7/^8（本身即硬约束）；实测 web vitest 303 passed、api vitest 1811 passed |

### 2.3 其余同时被消除的 moderate/low（30 + 6 → 4，共清零 32 条）

overrides 同时解决（终态审计已无这些条目）：`qs` 6.14.3→6.17.2（4 条 moderate：GHSA-q8mj-m7cp-5q26、GHSA-x5fp-wj9c-mxmx、GHSA-4mjr-xmp4-gh2g、GHSA-6pq8-jhm2-2vcw）；`ajv` 8.12.0→8.20.0（1 条 moderate）；`semver` 7.8.5→7.8.6（1 条 moderate）；`webpack` 5.97.1→5.113.0（2 条 low）；`esbuild` 0.21.5→0.25.12（1 条 moderate，随 vite→6.4.6）；`@vitest/mocker` 2.1.9→4.1.12（3 条 moderate，随 vitest 4）；`vite` 其余 7 条（moderate/low，随 vite→6.4.6）；`glob` 其余 2 条 moderate（随 glob→14.0.6）；`minimatch` 9.0.9→11.0.13（2 条 moderate，随 glob 与 override）；`postcss` 1 条 moderate（GHSA-qx2v-qp2m-jg93，随 postcss→8.5.33）；`multer` 1 条 moderate + 1 条 low（随 multer→2.5.0）；`tmp` 1 条 low（随 tmp→0.2.7）；`js-yaml` 2 条 moderate（GHSA-mh29-5h37-fv8m、GHSA-h67p-54hq-rp68，随 js-yaml→4.3.3）；`lodash` 1 条 moderate（GHSA-xxjr-mmjv-4gpg，随 lodash→4.18.1）；`picomatch` 1 条 moderate（GHSA-3v7f-55p6-f55p，随 picomatch→4.0.7）；`webpack` 2 条 low、`glob` 2 条 moderate（GHSA-3g3m-2fjr-6pw4、GHSA-c6wh-w8c3-cv3g ≤14.0.5）等。

> 精确前后对照以 `pnpm_audit_pre_upgrade.json`（57 条 advisories）与 `pnpm_audit_post_upgrade.json`（4 条）原文为准；本节只做归类说明。

---

## 3. 落地的依赖清单变更（E 盘，唯一交付物）

### 3.1 根 `package.json`（`pnpm.overrides`，终态 17 条）

```
cross-spawn@7.0.6 → 7.1.2            （上一阶段遗留，保留）
minimatch@11.0.9 → 11.0.13           （上一阶段遗留，保留）
body-parser@1.20.4 → 1.20.9
qs@6.14.3 → 6.17.2
multer@2.0.2 → 2.5.0
picomatch@4.0.1 → 4.0.7
postcss@8.4.31 → 8.5.33
js-yaml@4.1.0 → 4.3.3
lodash@4.17.21 → 4.18.1
semver@7.8.5 → 7.8.6
tmp@0.0.33 → 0.2.7
webpack@5.97.1 → 5.113.0
ajv@8.12.0 → 8.20.0
minimatch@9.0.9 → 11.0.13
glob@13.0.6 → 14.0.6
glob@10.4.5 → 14.0.6
vite → 6.4.6
```

### 3.2 各 workspace `package.json`

| workspace | 变更 | 说明 |
| --- | --- | --- |
| `apps/api` | `devDependencies`: `vitest ^4.1.12`、`vite "6.4.6"`（新增） | `@nestjs/*` **保持 10.x**（Nest 11 尝试与回退见 §4.3） |
| `apps/web` | `devDependencies`: `vitest ^4.1.12`、`vite "6.4.6"`（新增） | next/react 未动 |
| `apps/worker` | `devDependencies`: `vitest ^4.1.12`、`vite "6.4.6"`（新增） | — |
| `packages/contracts` | `devDependencies`: `vitest ^4.1.12`、`vite "6.4.6"`（新增）、**`@types/node ^22.10.2`（新增，见 §4.6）** | 补 `@types/node` 原因：其 `build`（`tsc -p tsconfig.json`，`include: src/**/*.ts` 含 `open3-contract-sync.test.ts`/`openapi.m1a2.test.ts` 两个自 11-27 起就存在的测试文件）使用 `node:fs`/`node:path`/`__dirname`，而包内未声明 `@types/node` ⇒ 第一次 `pnpm build:packages` 在 `@gcos/contracts` 报 `TS2307 Cannot find module 'node:fs'`（详见 §4.6）。补声明后 build 通过 |
| `packages/scan-core` | 同上 | — |
| `packages/shared` | 同上 | — |

终态文件 SHA256：

| 文件 | SHA256 |
| --- | --- |
| `package.json` | `b07817d1e217e6019bbbc91bd3999f6a437abbc932c863b5de19ed45f70572be` |
| `pnpm-lock.yaml`（**终态**，补 `@types/node` 后） | `21fe3d13b92ae1b87908f785c260b47e15203c18131c1b042bd73fe4c1d31396` |
| `pnpm-lock.yaml`（补 `@types/node` 前，仅作历史记录） | `e40e58a562592747d1df3fd8bba253005023cde98a7169efcc6a2700ecb6bb8f` |
| `apps/api/package.json` | `9e017b71d64af070ab54de7f004e88ae098c060450585bb964f69e4713fd383e` |
| `apps/web/package.json` | `0c43a02a7cbff9195fe5b134d5355f4641bb434627fd287785cc10c139b2aa44` |
| `apps/worker/package.json` | `2a1e4371991e613a473884a4630a8bce2898a9280a44846512863e900690c967` |
| `packages/contracts/package.json`（终态，+`@types/node`） | `d8534c4ea2071af3efcd68c4693932ea27f3a7eb254d1fba30d1359e212f24c5` |
| `packages/scan-core/package.json` | `737be06a199fd63e77567be1e7e734a547f212348994a0db6d8fe560a59df71d` |
| `packages/shared/package.json` | `b6007a63ff3ef505d83291a063ccffb37cf56b3c2b9be231e5799fb1e96fa5f6` |
| `apps/web/tsconfig.json` | `375a7c3432de26068084bfc2664133340ce0e7e3af33cabb27ae7e8ae0773e4e`（1,750 B，**未被改动**；构建期间被 next 临时追加 include，已还原） |

---

## 4. 执行过程（含失败/回退，如实记录）

### 4.1 安装波折
1. `pnpm install`（首次，增量）在收尾时失败：`ERR_PNPM_EBUSY EBUSY: resource busy or locked, symlink '…node_modules\.pnpm\argparse@2.0.1\node_modules\argparse' -> '…\.pnpm\js-yaml@4.3.3\node_modules\argparse'`（环境占用，非代码原因）。重试（`e_install3.log`）成功，exit 0。
2. 第一次成功后 audit 仍 `high 1`：`vite@5.4.21` 残留在 `apps__api > vitest > vite`。原因：vitest 4 的 `vite` 是**可选 peer**，pnpm 从既有 `node_modules/.pnpm/lock.yaml` 已安装态保留了 `vitest@4.1.12(vite@5.4.21(...))` 这条 peer 变体；`"vite@5.4.21": "6.4.6"` 与无版本 `"vite": "6.4.6"` 的 override 对 peer 解析均未生效（多次 `--lockfile-only` 与一次 `pnpm install --force`（41 分钟）后仍为 5.4.21）。
3. **解法**：在 6 个声明 vitest 4 的 workspace `devDependencies` 显式加 `"vite": "6.4.6"`（+ 根 override），`pnpm install --lockfile-only` → lock 解析为 `vite@6.4.6` / `esbuild@0.25.12` / `vitest@4.1.12(vite@6.4.6(...))` → `pnpm install` exit 0（24.9 s）。
4. 终态安装后核对：6/6 workspace `vitest --version` → `vitest/4.1.12`；6/6 `vite --version` → `vite/6.4.6`。

### 4.2 工具链回归（frontend-lead 报告的）
`apps/web` 在 vitest 4.1.12 + vite 5.4.21 下 `vitest run` 启动即崩：`Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: Package subpath './module-runner' is not defined by "exports"`（vitest 4 需要 vite 6/7/8）。**已由 4.1.3 的显式 vite 6.4.6 修复**；终态实测命令为各 workspace 的 `./node_modules/.bin/vitest run`（见 §4.5）。

### 4.3 NestJS 10 → 11 尝试与回退（如实记录）
- 第一次全局升级时把 `apps/api` 的 `@nestjs/{common,core,platform-express} → ^11.2.13`、`@nestjs/config → ^4.0.4`、`@nestjs/swagger → ^11.4.8`、`@nestjs/cli → ^11.0.24`、`@nestjs/schematics → ^11.1.0`、`@nestjs/testing → ^11.2.13`。
- 结果：`apps/api` `tsc --noEmit` EXIT=0；但 `vitest run` **EXIT=1**：`1 failed | 200 passed | 20 skipped`（tests `1806 passed | 220 skipped`）。唯一失败文件 `src/common/security-wiring.test.ts`：
  `Error: Nest can't resolve dependencies of the RateLimitGuard (?, Symbol(GCOS_RATE_LIMIT_STORE))`。
  根因：NestJS 11 的 `TestingInjector` 对缺失 `design:paramtypes` 更严格；该测试 `:111` 把 `RateLimitGuard` 放进 `providers`、`:118-119` 用 `new RateLimitGuard(new Reflector(), rateStore)` 且 `:103-119` 只对 3 个 controller 手工 `Reflect.defineMetadata('design:paramtypes', ...)`（`:90-92`），而 vitest/esbuild 不发射该类元数据 ⇒ Nest 11 无法解析构造参数 index[0]（`Reflector`）。
- 处置：**回退 NestJS 全部到 10.x**（`^10.4.15` / `^3.3.0` / `^7.4.2` / `^10.4.5` / `^10.1.4`），保留 vitest 4.1.12 + vite 6.4.6。回退后重装 + 全量验证通过（§4.5）。
- 后果：`@nestjs/core` 10.4.22 与 `file-type` 20.4.1 的 **3 条 moderate** 未消除（§5）。后续若再升 Nest 11，需 backend/qa 对 `security-wiring.test.ts` 补 `Reflect.defineMetadata('design:paramtypes', [Reflector, Object], RateLimitGuard)`，或给 `RateLimitGuard` 的 `reflector` 参数加 `@Inject(Reflector)`（**本轮未改 apps/** 源码/测试**）。

### 4.4 `next build` 的两种结果
- **默认 distDir**（`./node_modules/.bin/next build`，`.next`）：**EXIT=1**，但**不是代码或依赖错误**——是本机沙箱的 safe-delete 护栏：
  `Error: [safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED] {"count":50,"threshold":50,"scope":"turn","targets":["…apps\\web\\.next\\server\\app\\index.meta"],"targetCount":1}`（next 在重建前批量删除旧 `.next` 内 50 个陈旧文件触发阈值；上一阶段（Task #72）已记录同一已知工具链问题）。日志：`logs/web_next_build_default_distdir_blocked.log`。
- **全新 distDir**（`NEXT_DIST_DIR=.next_seclead_final ./node_modules/.bin/next build`，`next.config.mjs` 原生支持该 env）：**EXIT=0**，`▲ Next.js 15.5.29` 编译/静态生成/路由清单完整输出。日志：`logs/web_next_build_distdir_final.log`。
- 构建后 `apps/web/tsconfig.json` 被 next 自动追加了 `.next_seclead_final/types/**/*.ts`（1792 B / `ab0dc575…`）→ **已还原**为 1,750 B / `375a7c34…`，并删除临时目录 `.next_seclead_final`。
- 结论：**依赖升级后的生产构建可通过**；默认 distDir 的阻断是沙箱清理旧构件的工具限制，不是 next/依赖回归。

### 4.5 终态验证命令与真实结果

| 项 | 命令（cwd） | EXIT | 结果摘要 | 日志 |
| --- | --- | --- | --- | --- |
| api tsc | `./node_modules/.bin/tsc --noEmit -p tsconfig.json`（apps/api） | **0** | 无输出 | `logs/api_tsc_final.log` |
| api vitest | `./node_modules/.bin/vitest run`（apps/api） | **0** | `Test Files 201 passed \| 20 skipped (221)`；`Tests 1811 passed \| 215 skipped (2026)`；`vitest/4.1.12` | `logs/api_vitest_final.log` |
| web tsc | `./node_modules/.bin/tsc --noEmit -p tsconfig.json`（apps/web） | **0** | 无输出 | `logs/web_tsc_final.log` |
| web vitest | `./node_modules/.bin/vitest run`（apps/web） | **0** | `Test Files 20 passed (20)`；`Tests 303 passed (303)`；`vitest/4.1.12` | `logs/web_vitest_final.log` |
| web next build（默认 distDir） | `./node_modules/.bin/next build`（apps/web） | 1 | safe-delete 护栏拦截旧 `.next` 清理（非代码错误，§4.4） | `logs/web_next_build_default_distdir_blocked.log` |
| web next build（全新 distDir） | `NEXT_DIST_DIR=.next_seclead_final ./node_modules/.bin/next build`（apps/web） | **0** | Next.js 15.5.29 构建成功 | `logs/web_next_build_distdir_final.log` |
| audit | `pnpm audit --json` | 1（有 advisory 时 pnpm 退出码 1） | critical 0 / high 0 / moderate 4 / low 0 | `pnpm_audit_post_upgrade.json` |

基线对照：team-lead 给的升级前基线为 api `200 files / 1804 passed / 215 skipped`、web `299 → 303 passed`。终态 api 为 `201 files / 1811 passed / 215 skipped`（files/tests 增加来自同期 backend-lead 新增用例，跳过数 215 **未增加**；无失败）；web `20 files / 303 passed` 与 frontend-lead 最新一致。

### 4.6 `pnpm -r build` 类验证（team-lead 追加要求；结果：全部 EXIT=0，**glob 14.0.6 保留**）

| 命令 | 首次结果 | 处理后结果 | 日志 |
| --- | --- | --- | --- |
| `pnpm build:packages`（`@gcos/shared` → `@gcos/contracts` → `@gcos/scan-core`） | **EXIT=2**：`@gcos/shared` OK；`@gcos/contracts` `tsc -p tsconfig.json` 报 `src/open3-contract-sync.test.ts(1,30): error TS2307: Cannot find module 'node:fs'` 等（`node:fs`/`node:path`/`__dirname`），**与 glob/vite/vitest 版本无关** | 给 `packages/contracts` `devDependencies` 补 `"@types/node": "^22.10.2"` → `pnpm install` exit 0 → 重跑 **EXIT=0**（shared/contracts/scan-core 全部构建通过） | `logs/build_packages_attempt1_contracts_typesnode_missing.log`、`logs/build_packages_final.log` |
| `pnpm --filter @gcos/api build`（`nest build`，@nestjs/cli 10.4.9 + glob 14.0.6） | — | **EXIT=0**（`apps/api/dist/main.js` 生成） | `logs/build_api_nest_final.log` |
| `pnpm --filter @gcos/worker build`（`tsc -p tsconfig.json`） | — | **EXIT=0** | `logs/build_worker_final.log` |
| `pnpm audit --json`（补 `@types/node` 后重跑） | — | 仍为 **critical 0 / high 0 / moderate 4 / low 0**（`pnpm_audit_post_upgrade.json` 内容哈希不变 `c4482bd7…15e1`） | — |

**关于 `glob@10.4.5→14.0.6` 的最终决定**：`nest build`（@nestjs/cli 10 + glob 14.0.6）实测 **EXIT=0**，worker/packages 的 tsc 构建均 EXIT=0 ⇒ **保留 14.0.6**（比 `10.5.0` 多清 2 条 glob moderate：GHSA-3g3m-2fjr-6pw4、GHSA-c6wh-w8c3-cv3g；`glob@10.4.5` 已从 lock 消失）。

**`build:packages` 首次失败说明**：`packages/contracts/src/open3-contract-sync.test.ts` 与 `openapi.m1a2.test.ts` 自 2026-11-27 22:43 起即存在（与基线克隆逐字节一致），其使用 `node:fs`/`__dirname`；`@gcos/contracts` 的 `devDependencies` 从未声明 `@types/node`（baseline `package.json` 同样没有），而 pnpm 隔离布局下 `node_modules/.pnpm/node_modules/@types/node` 不在 `packages/contracts` 的 TypeScript 类型解析路径上（`packages/contracts/node_modules/@types` 不存在、根 `node_modules/@types` 不存在；vitest 2 与 4 的 `@types/node` peer 均标记 `optional: true`，两者都不会自动装入）。即：**该失败是既有（pre-existing）缺陷，与本次依赖升级无关**，但属构建门禁拦路项，已按最小改动（声明 `@types/node`）修复，未改任何源码/测试/tsconfig。

---

## 5. 残留 4 条 moderate（逐条：id / 包 / 路径 / 运行路径触达 / 为何本轮不升）

| # | advisory | 包（版本） | 路径 | 严重度 | dev-only? | 触达运行路径? | 为何本轮不升 / 可选缓解 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | GHSA-5v7r-6r5c-r473（CWE-835，ASF 解析死循环 DoS） | `file-type` 20.4.1（需 ≥21.3.1） | `apps__api > @nestjs/common@10.4.22 > file-type` | moderate | 否（生产依赖树） | **否**：`@nestjs/common` 仅其 `FileTypeValidator` 使用 `file-type`；`grep -rn "FileTypeValidator" apps/api/src` = 0，本仓全部上传走预签名 intent + 服务端 confirm，无 multipart 解析 | 修复需 `@nestjs/common ≥11`（带来 `file-type ≥21`）→ 与 #3 同受 Nest 11 测试阻塞；单方面 override `file-type → 21.3.4` 属跨 2 个主版本强压（@nestjs/common 10 的 validator 可能 API 不兼容），不采用 |
| 2 | GHSA-j47w-4g3g-c36v（CWE-400/409，ZIP 解压炸弹 DoS） | `file-type` 20.4.1（需 ≥21.3.2） | 同上 | moderate | 否 | 同上（**否**） | 同上 |
| 3 | GHSA-36xv-jgw5-4q75（CWE-74，@nestjs/core 输出中和缺陷） | `@nestjs/core` 10.4.22（需 ≥11.1.18） | `apps__api > @nestjs/core`（直接依赖） | moderate | 否 | 取决于具体触发点（advisory 为输出中和类）；运行在 HTTP 异常/响应处理路径上**存在理论触达**，但为 moderate 且触发条件未在本地复现 | 唯一完整修复 = NestJS 11；已实测回退原因见 §4.3（1 个测试文件的元数据缺失）；待 backend/qa 补一行元数据后可再升（升级路径已在 §4.3 写明） |
| 4 | GHSA-c6wh-w8c3-cv3g（CWE-20/693，glob 绝对 ignore 模式被绕过） | `glob` 7.2.3（需 ≥14.0.6） | `apps__api > eslint@8.57.1 > file-entry-cache > flat-cache > rimraf@3.0.2 > glob@7.2.3` | moderate | **是**（eslint 运行期依赖，仅 lint 工具） | **否**（仅 `eslint` 文件缓存清理路径；不在 API/Worker 运行路径） | 修复需替代 `glob@7.2.3→14.0.6`（rimraf 3 依赖 glob 7 的旧回调 API，跨 7 个主版本强压高风险）或升级 eslint 8→9（flat config 迁移，超出本轮依赖修复范围）；建议后续独立排期，不在本轮硬压 |

> 说明：pnpm `metadata.vulnerabilities` 在升级前把 moderate 计为 31 而 `advisories` 枚举为 30（工具在 1 条 advisory 的严重度归类上口径不一致，非漏报）；升级后 metadata moderate=4 与枚举 4 条一致。

---

## 6. 未执行/未验证（如实列出，不写 PASS）

| 项 | 状态 | 原因 |
| --- | --- | --- |
| `pnpm -r build`（NestJS `nest build` / `tsc` 构建 apps/api 产物） | **DONE（§4.6）**：`pnpm build:packages` EXIT=0、`pnpm --filter @gcos/api build` EXIT=0、`pnpm --filter @gcos/worker build` EXIT=0 | `@nestjs/cli` 10 + `glob 14.0.6` 实测 `nest build` 通过；`packages/contracts` 首次失败系既有缺 `@types/node`，已补声明修复 |
| `apps/worker`、`packages/*` 的 vitest 套件 | **NOT_RUN（本轮）** | 已确认其 vitest/vite 版本对齐（4.1.12 / 6.4.6）；未逐 workspace 跑测试，由 qa-lead 的全量回归覆盖 |
| 真实生产构建/部署、Docker 镜像、pnpm 离线安装 | **NOT_RUN** | 不在本轮授权（无生产操作） |
| NestJS 11 升级（消除 3 条 moderate 的路径） | **DEFERRED** | 受 `security-wiring.test.ts` 元数据阻塞（§4.3）；需 backend/qa 一行修复后单独排期 |

---

## 7. 回滚手册（任何回归时使用）

1. E 盘外备份：`C:\Users\Administrator\gcos_git_work\deps_scratch\rollback_pre_step2\`（升级前 8 个清单 + `pnpm-lock.yaml`；`SHA256SUMS.txt`：lock `0c771d5fa4b8b337d8042d5d4cacddb91797d705daebc6b25a8b17b8259b8ef1`）。
2. 回滚：把该目录下 `package.json`、`pnpm-lock.yaml`、`apps/{api,web,worker}/package.json`、`packages/{contracts,scan-core,shared}/package.json` 覆盖回 E 盘对应文件 → `pnpm install`（`node_modules` 已在 store 中，重链即可）。
3. 中间态快照亦在 `deps_scratch`：`pnpm-lock.after_incremental.yaml`（13:44，high=1）、`pnpm-lock.nest11_vitest4.yaml`（NestJS 11 + vitest 4 全量 lock，audit 0/0/1/0，但 `security-wiring.test.ts` 失败）、`pnpm-lock.after_force.yaml` 等，仅供排障。
4. 回滚后 audit 将回到 `critical 3 / high 18 / moderate 31 / low 6`（即 §1 pre 列），属已知基线。

---

## 8. SBOM

| 文件 | 格式 | 组件数 | 含 advisory 的组件 | 说明 |
| --- | --- | --- | --- | --- |
| `evidence/security/SBOM_pre_upgrade.json` | CycloneDX 1.5 | 699 | 31 | 升级前 lock 快照（`gcos:snapshot = PRE-UPGRADE`），每组件附 `gcos:snapshotKey`、`gcos:dev`、`gcos:advisories`（如有） |
| `evidence/security/SBOM.json` | CycloneDX 1.5 | 667 | 4 | **终态**（`gcos:snapshot = POST-UPGRADE final`；`gcos:lockfileSha256 = 21fe3d13…1396`；SHA256 `4dd005ea…46ef4`），metadata 含 lockfile SHA256、audit 计数、importers、根直接依赖 |

- 生成方式：解析 `pnpm-lock.yaml` 的 `snapshots`（含直接+传递依赖，purl 为 `pkg:npm/<name>@<version>`），并与对应时点的 `pnpm audit --json` 关联；脚本为本轮内联执行（非仓库脚本，未新增脚本文件）。
- SBOM 未包含许可证字段（本轮未要求）；如需 SPDX/许可合规另起任务。

---

## 9. 结论

- **§9 的 critical/high 项：由 `critical 3 / high 18` 降为 `critical 0 / high 0`（`pnpm audit --json` 实测，终态证据已落盘）**；moderate 由 31→4、low 由 6→0。**不是「已零漏洞」**——仍有 4 条 moderate 如实列于 §5。
- 测试的声明工具链已对齐并实测：`vitest 4.1.12` + `vite 6.4.6`（6/6 workspace），api/web 的 tsc+vitest 全绿，web 构建在全新 distDir 成功；NestJS 保持 10.x（Nest 11 因 1 个测试文件失败被回退，未硬压）。**构建全绿（§4.6）：`build:packages` EXIT=0、`@gcos/api build`（nest build）EXIT=0、`@gcos/worker build` EXIT=0；`glob 14.0.6` 保留。**
- 终态锁文件 `pnpm-lock.yaml` SHA256 `21fe3d13b92ae1b87908f785c260b47e15203c18131c1b042bd73fe4c1d31396`；`packages/contracts/package.json` 新增 `@types/node ^22.10.2`（`d8534c4e…24c5`）。
- 未删除任何依赖、未关闭/绕过扫描、未改 audit 配置、未提交任何密钥、未改 `apps/web/tsconfig.json`（终态 1,750 B / `375a7c34…`）。
