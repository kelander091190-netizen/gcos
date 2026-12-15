# 04 安全与契约遗留核查（阶段 E：E1–E5、E9）

TASK: `GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION` · 阶段 E · Task #69
角色: security-lead
基线: `delivery/full-source-20261214` HEAD `cb31952c24cb1d11064865a30fb5cb539fafd9d5`（工作区无 .git，无法本地 rev-parse 复核；按任务书记录）
权威源: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
性质: 只读核查 + 本报告文件输出。未改源码/配置/测试；未连生产/真实资金/真实 Provider；未改冻结 Guard/MFA shadow；未绕过 RLS；未升级任何依赖。未做渗透测试，不声称通过。

---

## E1 — PRD 136 项原始矩阵与数字组来源核对

### 权威文件与 SHA256（逐项实测，与 team-lead 基线一致）

| 文件 | SHA256（实测） | 字节 |
|---|---|---|
| `baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx` | `771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd` | 183550 |
| `docs/prd-audit/GCOS-PRD-FULL-COMPLETION-MATRIX.md` | `996e63540681c1ba8777d0f32ef88b19b1e688cf4f16afc7c2b579a0343ecd15` | 49699 |
| `docs/prd-audit/prd_requirements.json` | `3f3e3dbe2ba7e5046f2063651cbab7997f0d8ca4910d91b279dc9fc8f1a603ab` | 15570 |

三份均与 team-lead 提供基线逐字节一致。本轮枚举 `docs/**` 与 `baseline/**` 的矩阵候选，未发现第二个 136 项原始矩阵；`GCOS-PRD-FULL-COMPLETION-MATRIX.md` 为唯一权威 136 项矩阵文件。

### 矩阵实测统计

- 矩阵文件按行首正则 `| XXX-NNN |` 解析：142 行、142 个唯一 ID（含 6 项非 136 主表的补充行）。
- 按"最终状态列"解析：A=COMPLETE 51、B=IMPLEMENTED_NOT_FULLY_VERIFIED 27、C=PARTIAL 23、D=MOCK_ONLY 1、E=NOT_IMPLEMENTED 23、F=EXTERNALLY_BLOCKED 3、G=DEFERRED 8，合计 136（状态字母口径）。
- 按 6 类状态归一口径：与 `UNIFIED_136_BASELINE.md` §1 一致，136/136 全量闭合。

### 两个数字组来源与根因

| 数字组 | 来源文件 | 口径 |
|---|---|---|
| `52 / 8 / 56 / 1 / 10 / 9` | `docs/internal-readiness/unified-internal-closure/EVIDENCE_INDEX.md:11,48,54`、`UNIFIED_136_BASELINE.md:11-20` | **总账 FIX 后最终口径**（官方 Phase37 口径一致）：IMPLEMENTED_AND_VERIFIED=52、IMPLEMENTED_NOT_VERIFIED=8、PARTIAL=56、NOT_IMPLEMENTED=1、BLOCKED_EXTERNAL=10、BLOCKED_AUTH=9，合计 136 |
| `52 / 12 / 52 / 1 / 10 / 9` | `docs/internal-readiness/post-delivery-audit-remediation/14_FINAL_DELIVERY_REPORT.md:66` | 早期交付报告记录的旧口径：PARTIAL=52、IMPLEMENTED_NOT_VERIFIED=12；合计同为 136 |

**根因（不美化数字、不自动升级矩阵）**：
- 归一差异集中在第 2、3 位：`8↔12`（IMPLEMENTED_NOT_VERIFIED）与 `56↔52`（PARTIAL），二者互补（8+56 = 12+52 = 64）。
- 按 `UNIFIED_136_BASELINE.md` §1-§3 的逐项对账：矩阵最终状态列原始解析为 PARTIAL=50、NOT_IMPLEMENTED=7；其中 6 项（SUB-001~004、FIN-005、OPS-006）源码实证为"已实现、缺产品级验证"，由 NOT_IMPLEMENTED 提升为 PARTIAL → PARTIAL=56、NOT_IMPLEMENTED=1；IMPLEMENTED_NOT_VERIFIED 固定 8 项（FEE-007/NOT-003/OPS-003/ORD-007/TEN-007/USAGE-001~003）。
- 旧组 `52/12/52/1/10/9` 采用了不同的分类边界（把 4 项在 PARTIAL 与 IMPLEMENTED_NOT_VERIFIED 之间归属不同），属**分类口径版本差异**，非源码能力变化；两组合计均 136，无 ID 增减。
- 该差异在 `14_FINAL_DELIVERY_REPORT.md:66` 明确标注"未变"，而 `UNIFIED_136_BASELINE.md` 为后续修订版（自有源码实证与逐项对账）。

**最终统一建议**：以 `UNIFIED_136_BASELINE.md` / `EVIDENCE_INDEX.md` 的 `52/8/56/1/10/9` 为唯一权威口径；旧 `52/12/52/1/10/9` 保留为历史版本并在引用处标注"旧口径，已被修订版取代"。**不得因本任务自动升级矩阵文件**，不得调整完成度美化数字；口径统一由 team-lead 在汇总时决策。

---

## E3 — `pnpm audit --json` 重新执行与六维分类

### 本次实测（2026-12-15，根目录，705 依赖）

命令：`pnpm audit --json` → EXIT=1（有 advisories，非命令失败）；stdout 335920 B。
severity 汇总：`critical=4 / high=20 / moderate=30 / low=7 / info=0`；advisories=60（按 severity: critical 4 / high 20 / moderate 29 / low 7，metadata moderate 计 30 含聚合差异），涉及约 20 个模块。
**与既往基线 `docs/internal-readiness/phase-e-audit-remediation/evidence/ev_pnpm_audit.log`（EXEC 2026-12-15T12:52Z）完全一致**：low 7 / moderate 30 / high 20 / critical 4，60 advisories / 705 deps / 20 模块。本轮无新增、无减少。

- CRITICAL 模块：`cross-spawn`、`tinypool`、`vitest`（多为开发/测试/构建工具链）。
- HIGH 模块：`body-parser`、`cross-spawn`、`glob`、`js-yaml`、`lodash`、`multer`、`picomatch`、`postcss`、`tmp`、`vite`。

### 六维分类（production/development · direct/transitive · 生产打包 · 可达路径 · 利用条件 · 兼容修复版本）

| 维度 | 结论 |
|---|---|
| production vs development | 4 critical 中 `vitest`/`tinypool`/`cross-spawn` 主要位于 `@nestjs/cli`→`glob`→`foreground-child`→`cross-spawn` 与测试运行器链，dev/test 为主；`cross-spawn` 亦出现在非 dev 标记路径（advisory `dev:false`），需逐条看 findings.path |
| direct vs transitive | 60 advisories 全部为 transitive（path 形如 `apps__api>@nestjs/cli>glob>…`、`>vitest>` 等），无根 `package.json` 直接依赖命中 critical |
| 是否打包进生产 | `vitest`/`tinypool`/`@typescript-eslint/*` 类不进 `dist` 运行时；`body-parser`/`multer`/`postcss`/`vite` 需看是否经构建产物进入生产镜像。`nest build` 产物 `dist/main.js` 运行期直接依赖 express/pg，工具链漏洞一般不进入运行时 |
| 可达调用路径 | 多数需本地 CLI/测试命令或构建时处理不可信输入；生产 HTTP 面直接可达的 critical 未确认。`body-parser`/`multer` 若有不可信 body/multipart 输入则运行时可达，属 high 重点 |
| 可利用条件 | `cross-spawn`(GHSA 命令注入，需不可信参数传入 spawn)、`glob`/`minimatch`(ReDoS，需不可信 glob)、`js-yaml`(反序列化，需不可信 YAML)、`multer`(DoS，需不可信 multipart)，多数需特定不可信输入入口 |
| 兼容修复版本 | pnpm audit 建议 target：`cross-spawn`→7.1.2、`minimatch`→11.0.13、`esbuild` 需 review（大版本）；`vite`/`vitest` 修复多为跨大版本，牵动工具链 |

### 可安全修复 vs 需大版本升级决策

- **可安全修复（patch/minor，工程内可评估）**：`cross-spawn` 7.1.2、`minimatch` 11.0.13 等 via pnpm overrides 或 lockfile 更新（需回归验证，不在本任务授权内执行）。
- **需大版本升级决策请求**：`vitest`/`vite`/`@nestjs/cli`/`@typescript-eslint/*` 工具链，修复目标跨 major，可能影响 1269 测试与 `nest build` 构建链，须 team-lead 单独授权 + 全量回归。
- **结论**：依赖漏洞为**已知未关闭缺口**（`07_FINAL_STATUS.md` G3）；未做渗透测试，不因 audit 结果声称安全通过；**不在本任务升级依赖**。

---

## E4 — AllExceptionsFilter 与 DTO Validator 现状 + 受控 details 字段方案

### 现状（源码路径:行号）

- `apps/api/src/common/all-exceptions.filter.ts:13-52`：`@Catch()` 全局过滤器。
  - `:23-26` 默认 500 / `INTERNAL_ERROR` / `Internal server error` / retryable=false。
  - `:28-32` HttpException → status/message；400→`VALIDATION_ERROR`、其他→`NOT_SUPPORTED`；5xx→retryable=true。
  - `:34-46` 解析 guard/service 抛出的 JSON envelope `error.code/message`，保留语义码（auth/tenant 等），`catch{}` 静默回落默认映射。
  - `:47-49` 非 HttpException 仅 `logger.error(String(exception))`（服务端日志），响应体不含栈。
  - `:51` `res.status(status).json(err(code, message, requestId, retryable))` —— **响应体仅 4 字段，无 details**。
- 全局 ValidationPipe：`apps/api/src/main.ts:25-27`（whitelist/transform/forbidNonWhitelisted）。生产 `tsc` 发射 DTO `design:paramtypes`（`tsconfig.json:6-7`），校验生效；vitest/esbuild 测试态已实证手工补元数据（`security-wiring.test.ts:90-92`），DTO 元数据测试态绕过属可内部修复项。
- 错误合同：`docs/07 Error schema`（`err()` from `@gcos/shared`），字段 `error.code/message/request_id/retryable`。

### 受控 details 字段方案（设计，不实施）

目标：为 field-level 校验错误提供结构化 details，**保留现有 `error.code`（如 `VALIDATION_ERROR`/语义码）**，兼容现有合同，绝不暴露 DB/堆栈/敏感信息。

1. **数据模型**：在 `err()` envelope 增加可选 `error.details?: Array<{ field: string; code: string; message: string }>`；字段为 DTO property 名，code 为 `IsString/IsEmail/MinLength…` 等白名单枚举，message 为固定安全文案（不含用户输入回显、不含 SQL/栈）。
2. **来源**：仅从 Nest `BadRequestException` 的 `getResponse().message`（class-validator 的 `ValidationError[]`）提取 `property` + `constraints` 键；对 constraint 键做白名单映射（`isEmail`→`INVALID_EMAIL`、`minLength`→`TOO_SHORT`…），未知键统一 `INVALID_VALUE`。**不回显 value**。
3. **过滤器改造点**：`all-exceptions.filter.ts:31` 400 分支解析 `exception.getResponse()`，构造 details；`:51` 通过扩展 `err()` 可选参数输出。非 400 或无法安全解析时 details 省略（向后兼容，老客户端忽略新字段）。
4. **安全约束**：details 元素上限（如 20 条）与字段名正则（`/^[A-Za-z0-9_.]+$/`）双重限制；`retryable`/`code`/`request_id` 语义不变；`logger.error` 保持仅服务端。
5. **验收条件**：①新增 DTO 多字段校验失败测试，断言 details 字段名与 code 白名单；②违规 fixture（含 `<script>`/SQL 片段）字段值**不出现在**响应体；③既有 400/401/422 合同测试全绿（error.code 未变）；④列 `details` 字段进入 Swagger `ApiResponse` schema。

---

## E5 — Next.js rewrite / API_UPSTREAM 构建/运行时差异 + 浏览器 XHR 验证方案

### 现状（源码路径:行号）

`apps/web/next.config.mjs:2`：`const upstream = process.env.API_UPSTREAM ?? 'http://127.0.0.1:3102'`；`:7-9` `rewrites()` 将 `/api/:path*` → `${upstream}/api/:path*`。

- **构建期 vs 运行期差异**：`next.config.mjs` 在 `next build` 与 `next start` 均被加载；`upstream` 取 `process.env.API_UPSTREAM`，开发默认 127.0.0.1:3102。若构建时与运行时环境变量不同，rewrite destination 以**运行进程读取的配置**为准（Next 在启动/请求时解析 rewrites），但静态预渲染页若 `dynamic` 未关闭可能在 build 期固化 —— 需以真实运行态为准，不凭配置推断。
- 风险：默认 localhost upstream 若被带入生产且未设 `API_UPSTREAM`，`/api/*` 将代理到本机 3102（错误目标或 SSRF 面），须部署显式注入。

### 真实浏览器客户端 XHR 验证方案（设计，不实施）

1. **环境**：隔离 API（生产构建 `node dist/main.js`，端口 P）+ Web（`next start`，端口 W），`API_UPSTREAM=http://127.0.0.1:P`；PG16 隔离库；不连生产。
2. **工具**：真实浏览器（Playwright/Edge，与 `scripts/remediation_browser_verify.mjs` 同栈），监听 `page.on('request')` / `page.on('response')`。
3. **用例**：①登录页提交 → 捕获 `POST /api/auth/login` 实际 `request.url()` 与 `response.status()`，确认命中 rewrite 后端而非 404/静态；②`GET /api/health` 返回后端上游状态码与 JSON；③错误路径 `/api/not-exist` 确认由上游返回 404 合同（非 Next 默认 404 页）；④分别在 `API_UPSTREAM` 设为正确/错误值时验证 rewrite 指向随运行时配置变化（构建一次、两次启动）。
4. **断言**：请求 host=W、被 rewrite 到 P；响应 content-type=application/json；无 CORS 错误；无 upstream 默认值泄漏到前端 JS bundle。
5. **验收**：4 用例真实浏览器 PASS + 网络面板截图；`API_UPSTREAM` 未显式设置时部署门禁失败（fail-closed 建议）。

---

## E9 — 默认 API 1269 passed / 0 failed / 214 skipped 逐项门控口径复核

### 原始证据

`docs/internal-readiness/phase-e-audit-remediation/evidence/ev_api_test_full.log` 尾部：
```
Test Files  176 passed | 19 skipped (195)
     Tests  1269 passed | 214 skipped (1483)
  Duration  186.94s
```
与 team-lead 给出的 `1269 passed / 0 failed / 214 skipped` 一致（0 failed 即无 FAIL 行，176 passed files 无 failed files）。

### SKIP 不得写 PASS —— 分类复核（来源 `04_LEGACY_ITEM_HANDLING.md:51-75`）

214 skipped 分七类，QA `SKIP_CLASSIFICATION.md` 口径：
- C0 永久 NOT_APPLICABLE（frozen 0014 无对应 trigger，如 `cart.postgres.integration.test.ts` CART-T8/T9）—— 保持 `it.skip`，不计运行、不计 PASS。
- C2 外部依赖缺失（无 MinIO/容器/镜像/二进制、无 clamd）—— 80 条不可跑，环境限制非代码缺陷，**SKIP 不计 PASS**。
- C4 `GCOS_RT_INTEGRATION=1 GCOS_BUYER_SESSION_SCHEMA=1` 门控 —— 实际单独执行 8/8 PASS，其中 4 条 `DIAGNOSTIC_ONLY` 诊断件**不计产品验收覆盖**。
- 其余类别（C1/C3/C5/C6）依分类表；默认全量 214 skip 为设计门控（环境变量未开），非缺陷。

**结论**：1269 passed 为真实默认门控通过数；0 failed 属实；214 skipped 全部保持 SKIP 口径，**未写 PASS**。132 条（含 C4 8/8 与分类中实际执行项）在单独执行环境通过，但其中 DIAGNOSTIC_ONLY 不计产品覆盖。`COMMERCIAL_RELEASE=NOT_READY` 不变；未做渗透测试不声称通过。

---

## 需授权事项 / 边界声明

1. 依赖升级（cross-spawn/minimatch patch 或 vitest/vite major）须 team-lead 授权 + 全量回归；本任务未升级。
2. 错误 details 字段与 rewrite fail-closed 为设计方案，须 team-lead 决策后再实施；本任务未改源码。
3. 矩阵口径统一（`52/8/56/1/10/9` 为准）须 team-lead 汇总时决策，本任务未改矩阵。
4. 未改冻结 Guard/MFA shadow、未绕过 RLS、未连生产/真实资金/Provider、未做渗透测试、不声称通过。
5. `AGENTS.md` retention=20 与 `GCOS_BACKUP_SYSTEM/config.json` retention=1 不一致已由 team-lead 记录；本工作包按"不清理历史备份"执行，本审计未改动备份系统。

---

## 关联：只读买家页面审计（另任务，交付经 SendMessage，不写本报告文件）

买家页线索（`/s/[slug]/page.tsx`、`/s/[slug]/products/[id]/page.tsx`、`dashboard/products/[id]/edit/page.tsx`）经核实**已在前序任务 #62/#63 修复**：公开店铺/商品页已改用 `getPublicStoreProducts`/`getPublicProduct`（`lib/w3/api.ts:727/768`）、金额用 `@gcos/shared presentMoney`（按币种小数位）而非固定 `/100`、无 `Studio Koto`/`{slug}.gcos.shop`/持牌/24h/即时交付文案，显示中性免责声明；全 `apps/web/src` grep 固定 100 进制金额换算仅命中 `components/w3/Canvas.tsx:165/754`（缩放计算，非金额）与 `phaseE-currency-and-trust.test.ts:38`（反向断言）。详见 SendMessage 逐条报告。
