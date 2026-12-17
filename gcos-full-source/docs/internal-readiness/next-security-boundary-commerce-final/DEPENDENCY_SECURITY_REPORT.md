# DEPENDENCY_SECURITY_REPORT — 依赖安全最终确认（任务书 §10）

- 任务：GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001
- 作者：security-lead
- 实测时间（UTC）：2026-12-16T07:5xZ（`pnpm audit --json`）/ 07:5xZ–08:0xZ（构建与测试复验）
- 本轮实际 lockfile：`pnpm-lock.yaml`，SHA256 `21fe3d13b92ae1b87908f785c260b47e15203c18131c1b042bd73fe4c1d31396`（205,603 B，mtime 12-16 14:48，**与上一轮终态同一哈希，本轮未被改动**）
- 根 `package.json`：SHA256 `b07817d1e217e6019bbbc91bd3999f6a437abbc932c863b5de19ed45f70572be`

## 1. 结论摘要

| 指标 | 上轮终态 | 本轮实测（`pnpm audit --json`） | 是否仍成立 |
| --- | --- | --- | --- |
| critical | 0 | **0** | 成立 |
| high | 0 | **0** | 成立 |
| moderate | 4 | **4** | 成立 |
| low | 0 | **0** | 成立 |
| metadata.dependencies | 675 | **675** | — |

- 原始输出：`evidence/security/pnpm_audit_20261216.json`（SHA256 `c4482bd78414f1d5101cc3d6aef62b71b991e46c37e410647849a3cc797015e1`，与上轮 `pnpm_audit_post_upgrade.json` 逐字节相同）。
- **上轮终态 `critical 0 / high 0 / moderate 4 / low 0` 仍然成立**；media-frontend 本轮只改前端源码，依赖未变，以实际 lock 哈希核对一致。
- 4 条残留全部为 moderate，逐条见 §3；**未为消除 audit 数字做任何升级或删依赖**（本轮零依赖改动）。

## 2. prod / dev 依赖拆分（可达性分析）

方法：以 `pnpm-lock.yaml` 的 `snapshots` 依赖图计算——prod 根 = 所有 importer 的 `dependencies` + `optionalDependencies`；dev 根 = 所有 importer 的 `devDependencies`（各自做传递闭包）。结果 `evidence/security/audit_reachability.json`（prod 闭包 246 个 `name@version`，dev 闭包 559 个）。

| advisory | 包@版本 | 严重度 | pnpm findings 路径 | 从 prod 根可达 | 从 dev 根可达 | 归类 |
| --- | --- | --- | --- | --- | --- | --- |
| GHSA-5v7r-6r5c-r473 | `file-type@20.4.1` | moderate | `apps__api>@nestjs/common>file-type` | **是** | 是 | prod 依赖树（运行期包存在） |
| GHSA-j47w-4g3g-c36v | `file-type@20.4.1` | moderate | 同上 | **是** | 是 | prod 依赖树 |
| GHSA-36xv-jgw5-4q75 | `@nestjs/core@10.4.22` | moderate | `apps__api>@nestjs/core` | **是** | 是 | prod 直接依赖 |
| GHSA-c6wh-w8c3-cv3g | `glob@7.2.3` | moderate | `apps__api>eslint>file-entry-cache>flat-cache>rimraf>glob` | 否 | 是 | **dev-only**（lint 工具链） |

> 说明：「prod 可达」= 包在 `dependencies` 闭包中；是否真正被运行路径调用见 §3 的逐条「影响范围」。

## 3. 残留 4 条 moderate 逐条（包名 / advisory / 影响范围 / 修复版本 / 是否需升级）

| # | 包@版本 | advisory（CWE） | 影响范围（运行路径分析） | 修复版本 | 是否需升级 / 为何本轮不做 |
| --- | --- | --- | --- | --- | --- |
| M1 | `file-type@20.4.1`（`apps__api>@nestjs/common@10.4.22>file-type`） | GHSA-5v7r-6r5c-r473（CWE-835，ASF 解析无限循环 DoS） | `file-type` 在 `@nestjs/common` 中仅被 `FileTypeValidator` 使用；`grep -rn "FileTypeValidator" apps/api/src` = **0 命中**；本仓上传为「预签名 intent + 服务端 confirm」，无 multipart 解析/无 FileInterceptor（源码 grep=0）⇒ **不被调用**（包在 prod 树中但功能未启用） | ≥21.3.1（随 `@nestjs/common ≥11`，实测 NestJS 11.2.13 依赖 `file-type@21.3.4`） | 需升级 `@nestjs/common` 到 11（连带 Nest 全家族）。上轮已实测：NestJS 11.2.13 下 `apps/api` `tsc --noEmit`=0，但 `vitest run` **1 failed**（`src/common/security-wiring.test.ts`，`RateLimitGuard` 缺 `design:paramtypes` 元数据）；按「回归必须回退」回退到 10.x。→ **需 backend/qa 补一行元数据后单独排期**；本轮不改源码，不采用跨主版本强压 `file-type` override（`@nestjs/common@10` 的 validator 与 21.x API 未验证兼容） |
| M2 | `file-type@20.4.1` | GHSA-j47w-4g3g-c36v（CWE-400/409，ZIP 解压炸弹 DoS） | 同 M1（`FileTypeValidator` 未被调用） | ≥21.3.2（NestJS 11.2.13 → `file-type@21.3.4`） | 同 M1 |
| M3 | `@nestjs/core@10.4.22`（`apps__api>@nestjs/core`，直接依赖） | GHSA-36xv-jgw5-4q75（CWE-74，输出中和不当） | 运行期框架核心（prod 可达，**理论触达** HTTP 异常/输出处理路径）；严重度 moderate、本地未复现触发条件 | ≥11.1.18（上轮实测 11.2.13 存在同系列修复） | 同 M1：唯一完整修复为 NestJS 11，被 `security-wiring.test.ts` 元数据阻塞；建议与 M1/M2 一并排期（修复点：给 `security-wiring.test.ts:111,118-119` 的 `RateLimitGuard` 补 `Reflect.defineMetadata('design:paramtypes', [Reflector, Object], RateLimitGuard)`，或 `RateLimitGuard` 构造函数 `reflector` 参数加 `@Inject(Reflector)`） |
| M4 | `glob@7.2.3`（`apps__api>eslint@8.57.1>file-entry-cache>flat-cache>rimraf@3.0.2>glob@7.2.3`） | GHSA-c6wh-w8c3-cv3g（CWE-20/693，绝对 `ignore` 模式被绕过） | **dev-only**：仅 `eslint` 文件缓存清理路径（lint 工具期），不在 API/Worker/Web 运行路径 | ≥14.0.6 | 不升级：修复需 `eslint 8→9`（flat config 迁移，超出依赖修复范围）或把 `rimraf@3` 依赖的 `glob@7` 强压到 14（跨 7 个主版本，rimraf 3 的旧回调 API 不兼容）→ **不做**；后续独立排期升级 eslint。 |

> 无 `critical`/`high`；无需要立即行动的项。**未删依赖、未关闭/绕过扫描、未改 audit 配置。**

## 4. SBOM（CycloneDX 1.5）

- 文件：`evidence/security/SBOM.json`（286,437 B，SHA256 `78ef2ab34ea5d76dc0f8327d21480fa194b925c2e8a83ad05e69fce6e033900a`）
- 内容：`components` **667**（直接 + 传递，purl = `pkg:npm/<name>@<version>`）；其中 **636** 个带 `licenses`（由已安装包的 `package.json` 读得）；4 个带 `gcos:advisories` 属性；metadata 含 lockfile SHA256、audit 计数、importers 列表、根直接依赖。
- 生成方式：解析 `pnpm-lock.yaml` 的 `snapshots`，并与本轮 `pnpm_audit_20261216.json`、已安装 `package.json` 的 license 字段关联（脚本为内联执行，未新增仓库脚本文件）。

## 5. 许可证与关键版本检查

证据：`evidence/security/license_and_key_versions.json`（lock 引用 667 个组件中，在 `node_modules/.pnpm` 找到已安装 `package.json` 的 **636** 个；未找到的 31 个为**其它平台的可选二进制**（`@esbuild/*` 等非 win32-x64 目标），非缺失许可证）。

### 5.1 许可证分布（636 个已安装组件）

| 许可证 | 数量 | 备注 |
| --- | --- | --- |
| MIT | 492 | 宽松 |
| Apache-2.0 | 60 | 宽松（含 `rxjs`、`typescript`、`@aws-sdk/*`） |
| ISC | 32 | 宽松 |
| BSD-3-Clause | 11 | 宽松（含 `qs`） |
| BSD-2-Clause | 11 | 宽松 |
| BlueOak-1.0.0 | 7 | 宽松（`glob@14.0.6`、`minimatch@11.0.13` 等） |
| **LGPL-3.0-or-later** | 10 | **弱 copyleft：全部为 `@img/sharp-libvips-*` 平台二进制（Next.js 15 的 sharp 图像优化可选依赖）**；未见 GPL/AGPL/SSPL |
| Apache-2.0 AND LGPL-3.0-or-later（含 AND MIT 的 1 个） | 3 | `@img/sharp-wasm32`、`@img/sharp-win32-*` |
| CC-BY-4.0 | 2 | — |
| Unlicense / 0BSD / (MIT OR CC0-1.0) / Python-2.0 | 各 2/2/2/1 | — |
| 缺失 license | **0** | — |

**结论**：无强 copyleft（GPL/AGPL/SSPL）；仅 14 个 `@img/sharp*` 组件含 LGPL-3.0（Next.js 可选图像优化依赖，独立进程动态调用 libvips，通常不触发分发义务；如对外分发二进制需法务复核，属提示项 P-info-1）。无缺失许可证。

### 5.2 关键版本（实测已安装）

| 包 | 版本 | 许可 | 备注 |
| --- | --- | --- | --- |
| `@nestjs/core` / `@nestjs/common` / `@nestjs/platform-express` | **10.4.22** | MIT | 回退自 11.2.13（见 M1–M3） |
| `@nestjs/cli` / `@nestjs/schematics` / `@nestjs/testing` | 10.4.9 / 10.2.3 / 10.4.22 | MIT | — |
| `@nestjs/config` / `@nestjs/swagger` | 3.3.0 / 7.4.2 | MIT | — |
| `next` | **15.5.29** | MIT | `next build`（全新 distDir）EXIT=0 |
| `react` / `react-dom` | 19.3.1 | MIT | — |
| `typescript` | 5.9.3（`^5.7.2` 解析结果） | Apache-2.0 | — |
| `vitest` / `vite` | **4.1.12 / 6.4.6** | MIT / MIT | 6/6 workspace 一致 |
| `esbuild` | 0.25.12 | MIT | 随 vite 6.4.6 |
| `express` | 4.22.1 | MIT | `body-parser@1.20.9`、`qs@6.17.2` |
| `pg` / `bullmq` / `ioredis` | 8.23.1 / 5.81.6 / 5.11.1 | MIT | — |
| `@aws-sdk/client-s3` | 3.1175.0 | Apache-2.0 | — |
| `class-validator` / `class-transformer` | 0.14.4 / 0.5.1 | MIT | — |
| 安全 override 生效版本 | `body-parser 1.20.9`、`qs 6.17.2`（+`6.16.3` 残留一处）、`multer 2.5.0`、`postcss 8.5.33`、`js-yaml 4.3.3`、`lodash 4.18.1`、`semver 7.8.6`、`tmp 0.2.7`、`webpack 5.113.0`、`ajv 8.20.0`、`minimatch 11.0.13`、`glob 14.0.6`、`picomatch 4.0.7`、`esbuild 0.25.12`、`vite 6.4.6`、`vitest 4.1.12`、`tinypool` **已不存在** | — | 与 `package.json` `pnpm.overrides` 17 条一致 |

> 备注：`node_modules/.pnpm` 中仍存有上一轮 NestJS 11 实验时的孤儿目录（如 `@nestjs/common@11.2.13`、`express@5.2.1`、`vitest@2.1.9` 等），**不被当前 lockfile 引用**（本报告 §5.1 统计已按 lockfile 过滤）；不影响提交（`node_modules` 不入库），如需可清理。

## 6. 构建与测试兼容性确认（本轮复验，真实退出码）

工具链：Node v22.23.4 / pnpm 10.28.2；终态声明工具链 vitest 4.1.12 + vite 6.4.6（6/6 workspace 已核对 `--version`）+ NestJS 10.4.22。

| 项 | 命令 | EXIT | 结果 | 日志（`evidence/security/logs/`） |
| --- | --- | --- | --- | --- |
| api tsc | `apps/api: ./node_modules/.bin/tsc --noEmit -p tsconfig.json` | **0** | 无输出 | `api_tsc.log` |
| api vitest（后端平台池/0066 应用改动落盘前） | `apps/api: ./node_modules/.bin/vitest run` | **0** | `Test Files 201 passed \| 20 skipped (221)`；`Tests 1811 passed \| 215 skipped (2026)`（`vitest/4.1.12`） | `api_vitest_final.log` |
| api tsc + vitest（**后端平台池落盘后复验**） | `apps/api: ./node_modules/.bin/tsc --noEmit -p tsconfig.json`、`./node_modules/.bin/vitest run` | tsc **0** / vitest **0** | `Test Files 201 passed \| 21 skipped (222)`；`Tests 1827 passed \| 218 skipped (2045)`（新增 16 passed / 3 skipped 来自同期后端新增用例；无失败） | `api_tsc_post0066.log`、`api_vitest_post0066.log` |
| web tsc | `apps/web: ./node_modules/.bin/tsc --noEmit -p tsconfig.json` | **0** | 无输出 | `web_tsc.log` |
| web vitest | `apps/web: ./node_modules/.bin/vitest run` | **0** | `Test Files 20 passed (20)`；`Tests 306 passed (306)`（较上轮 303 增加，来自同期前端新增用例；无失败） | `web_vitest.log` |
| packages build | `pnpm build:packages` | **0** | shared → contracts → scan-core 全部 tsc 通过 | `build_packages.log` |
| api build | `pnpm --filter @gcos/api build`（`nest build`） | **0** | 生成 `apps/api/dist/main.js` | `build_api_nest.log` |
| worker build | `pnpm --filter @gcos/worker build` | **0** | `tsc -p tsconfig.json` 通过 | `build_worker.log` |
| web next build | `apps/web: NEXT_DIST_DIR=.next_seclead_final ./node_modules/.bin/next build` | **0** | Next.js 15.5.29 构建成功（默认 distDir `.next` 仍被本机沙箱 safe-delete 护栏拦截，非代码/依赖错误，见上轮 `DEPENDENCY_SECURITY_REPORT` §4.4） | `web_next_build_distdir.log` |

- 构建后 `apps/web/tsconfig.json` 已还原为 1,750 B / SHA256 `375a7c3432de26068084bfc2664133340ce0e7e3af33cabb27ae7e8ae0773e4e`，临时 distDir 已删除。
- 未执行项（如实）：`apps/worker`、`packages/*` 的 vitest 套件本轮未逐 workspace 运行（由 qa-lead 全量回归覆盖）；真实生产构建/部署、Docker 镜像、pnpm 离线安装 NOT_RUN（不在授权内）。

## 7. 证据文件清单

| 文件 | 字节 | SHA256 |
| --- | --- | --- |
| `evidence/security/pnpm_audit_20261216.json` | 18,579 | `c4482bd78414f1d5101cc3d6aef62b71b991e46c37e410647849a3cc797015e1` |
| `evidence/security/audit_reachability.json` | — | 见文件 |
| `evidence/security/license_and_key_versions.json` | — | 见文件 |
| `evidence/security/SBOM.json` | 286,437 | `78ef2ab34ea5d76dc0f8327d21480fa194b925c2e8a83ad05e69fce6e033900a` |
| `evidence/security/logs/*` | 9 个日志 | 见最终回报 |

（最终各文件字节/SHA256 见回报消息与目录内 `SHA256SUMS.txt`（若生成）。）
