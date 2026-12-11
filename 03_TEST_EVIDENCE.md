# 03 · 测试证据

本文件列出实际执行过的测试命令、原始输出、PASS/FAIL/SKIP/BLOCKED 分类、测试环境状态、未执行测试及原因。
所有输出为磁盘真实日志逐字复制；标注 `[RE-EXECUTED]` 者为审计打包时只读重跑输出。

## 1. 测试环境状态

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\audit_logs\P28_AUDIT_blocking_diagnosis.log` — Docker/PG16/Web/API 只读诊断

```text
=== [2026-12-11T13:18:46Z] Docker/PG16/Web-API blocking diagnosis (READ-ONLY queries) ===
--- docker info --format ServerVersion ---
29.9.3
EXIT:0
--- docker ps ---
CONTAINER ID   IMAGE     COMMAND   CREATED   STATUS    PORTS     NAMES
EXIT:0
--- PG16 port 5432 probe (expect refuse) ---
C:\Users\<REDACTED_USER>\.workbuddy\binaries\PortableGit\versions\1.3.0\bin\bash.exe: connect: Connection refused
C:\Users\<REDACTED_USER>\.workbuddy\binaries\PortableGit\versions\1.3.0\bin\bash.exe: line 20: /dev/tcp/127.0.0.1/5432: Connection refused
PORT_5432_CLOSED
--- API 3102 probe ---
C:\Users\<REDACTED_USER>\.workbuddy\binaries\PortableGit\versions\1.3.0\bin\bash.exe: connect: Connection refused
C:\Users\<REDACTED_USER>\.workbuddy\binaries\PortableGit\versions\1.3.0\bin\bash.exe: line 22: /dev/tcp/127.0.0.1/3102: Connection refused
PORT_3102_CLOSED
--- Web 3000 probe ---
C:\Users\<REDACTED_USER>\.workbuddy\binaries\PortableGit\versions\1.3.0\bin\bash.exe: connect: Connection refused
C:\Users\<REDACTED_USER>\.workbuddy\binaries\PortableGit\versions\1.3.0\bin\bash.exe: line 24: /dev/tcp/127.0.0.1/3000: Connection refused
PORT_3000_CLOSED
```

## 2. 实际执行的测试命令与结果分类

| # | 命令 | 结果 | 分类 | 原始输出文件 |
|---|---|---|---|---|
| 1 | `pnpm --filter @gcos/web test` | 3 files / 16 tests passed, EXIT 0 | **PASS** | `evidence/audit_logs/P28_AUDIT_web-unit-tests.log` |
| 2 | `pnpm --filter @gcos/web typecheck` | EXIT 0 | **PASS** | `evidence/audit_logs/P28_AUDIT_web-typecheck.log` |
| 3 | `pnpm --filter @gcos/web lint` | 0 errors / 38 warnings, EXIT 0 | **PASS** | `evidence/audit_logs/P28_AUDIT_web-lint.log` |
| 4 | `env NEXT_PUBLIC_DEMO_MODE=false pnpm --filter @gcos/web build` | EXIT 0 | **PASS** | `evidence/P28_WEB_BUILD.log`（实施当时原始） |
| 5 | `pnpm --filter @gcos/api build` | EXIT 0 | **PASS** | `evidence/P28_API_BUILD.log`（实施当时原始） |
| 6 | `node scripts/verify-baseline.mjs` | PASS 21/21, EXIT 0 | **PASS** | `evidence/audit_logs/P28_AUDIT_baseline-ledger.log` |
| 7 | `node scripts/verify-migration-ledger.mjs` | PASS 54/54, EXIT 0 | **PASS** | 同上 |
| 8 | `sha256sum <3 frozen files>` | 三哈希未变 | **PASS** | `evidence/audit_logs/P28_AUDIT_frozen-hashes.log` |
| 9 | `pnpm --filter @gcos/api test -- saveDraft 并发` | 未执行 | **BLOCKED_EXTERNAL / NOT_RUN** | 无（需 PG16，5432 拒绝连接） |
| 10 | 浏览器严格门禁 P28_BROWSER_GATE.mjs | 未执行 | **BLOCKED_EXTERNAL / NOT_RUN** | 无（3000/3102 关闭） |

无 SKIP 项。无 FAIL 项（可执行项全部通过）。

## 3. 原始测试输出（逐字）

### 3.1 Web 单元测试（含 6 项新增单测）

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\audit_logs\P28_AUDIT_web-unit-tests.log`

```text
=== [RE-EXECUTED 2026-12-11T13:19:05Z] 6 unit tests (phase28-save-reliability.test.ts + full web suite) ===
NOTE: This is a READ-ONLY re-execution during audit-package preparation. Original Phase28 implementation-time run was shown in session but not saved to disk.
COMMAND: pnpm --filter @gcos/web test

> @gcos/web@0.1.0 test E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web
> vitest run

[33mThe CJS build of Vite's Node API is deprecated. See https://vite.dev/guide/troubleshooting.html#vite-cjs-node-api-deprecated for more details.[39m

[1m[7m[36m RUN [39m[27m[22m [36mv2.1.9 [39m[90mE:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/apps/web[39m

 [32m✓[39m src/__tests__/new-ui-integration.test.ts [2m([22m[2m3 tests[22m[2m)[22m[90m 4[2mms[22m[39m
 [32m✓[39m src/lib/w3/__tests__/phase27-productization.test.ts [2m([22m[2m7 tests[22m[2m)[22m[90m 7[2mms[22m[39m
 [32m✓[39m src/lib/w3/__tests__/phase28-save-reliability.test.ts [2m([22m[2m6 tests[22m[2m)[22m[90m 6[2mms[22m[39m

[2m Test Files [22m [1m[32m3 passed[39m[22m[90m (3)[39m
[2m      Tests [22m [1m[32m16 passed[39m[22m[90m (16)[39m
[2m   Start at [22m 21:19:07
[2m   Duration [22m 1.10s[2m (transform 293ms, setup 0ms, collect 508ms, tests 17ms, environment 0ms, prepare 406ms)[22m

EXIT:0
```

### 3.2 Web typecheck

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\audit_logs\P28_AUDIT_web-typecheck.log`

```text
=== [RE-EXECUTED 2026-12-11T13:19:05Z] Web typecheck ===
COMMAND: pnpm --filter @gcos/web typecheck

> @gcos/web@0.1.0 typecheck E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web
> tsc --noEmit -p tsconfig.json

EXIT:0
```

### 3.3 Web lint

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\audit_logs\P28_AUDIT_web-lint.log`

```text
=== [RE-EXECUTED 2026-12-11T13:19:05Z] Web lint ===
COMMAND: pnpm --filter @gcos/web lint

> @gcos/web@0.1.0 lint E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web
> eslint "src/**/*.{ts,tsx}"


E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\(buyer)\orders\page.tsx
  2:31  warning  'Download' is defined but never used  @typescript-eslint/no-unused-vars
  2:41  warning  'Clock' is defined but never used     @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\dashboard\orders\[orderNo]\page.tsx
  3:59  warning  'Copy' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\dashboard\orders\page.tsx
  5:36  warning  'MoreHorizontal' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\dashboard\page.tsx
   6:3   warning  'CheckCircle2' is defined but never used     @typescript-eslint/no-unused-vars
   6:58  warning  'Users' is defined but never used            @typescript-eslint/no-unused-vars
   9:45  warning  'Dot' is defined but never used              @typescript-eslint/no-unused-vars
  10:28  warning  'CapabilityBadge' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\dashboard\products\page.tsx
  5:24  warning  'MoreHorizontal' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\dashboard\refunds\page.tsx
  5:10  warning  'Search' is defined but never used           @typescript-eslint/no-unused-vars
  7:28  warning  'CardBody' is defined but never used         @typescript-eslint/no-unused-vars
  9:28  warning  'CapabilityBadge' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\dashboard\settings\account\page.tsx
  4:38  warning  'Check' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\dashboard\website\page.tsx
  2:51  warning  'FileText' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\dashboard\website\quick\page.tsx
  6:34  warning  'Badge' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\platform\(console)\merchants\[id]\page.tsx
  3:10  warning  'Building2' is defined but never used     @typescript-eslint/no-unused-vars
  3:21  warning  'Globe' is defined but never used         @typescript-eslint/no-unused-vars
  3:28  warning  'ShieldAlert' is defined but never used   @typescript-eslint/no-unused-vars
  3:41  warning  'ScrollText' is defined but never used    @typescript-eslint/no-unused-vars
  3:65  warning  'CheckCircle2' is defined but never used  @typescript-eslint/no-unused-vars
  3:79  warning  'Clock' is defined but never used         @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\platform\(console)\merchants\page.tsx
  5:26  warning  'MoreHorizontal' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\platform\(console)\orders\[orderNo]\page.tsx
  4:45  warning  'Button' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\platform\(console)\page.tsx
   3:52  warning  'ArrowRight' is defined but never used                               @typescript-eslint/no-unused-vars
   4:3   warning  'TrendingUp' is defined but never used                               @typescript-eslint/no-unused-vars
  42:25  warning  'i' is defined but never used. Allowed unused args must match /^_/u  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\app\platform\(console)\refunds\page.tsx
  6:14  warning  'AlertTriangle' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\components\buyer\CartItems.tsx
  20:29  warning  'cartId' is defined but never used. Allowed unused args must match /^_/u  @typescript-eslint/no-unused-vars
  23:20  warning  'setConflict' is assigned a value but never used                          @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\components\marketing\ContactForm.tsx
  5:55  warning  'Check' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\components\ui\Capability.tsx
  4:8  warning  'CapabilityState' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\components\w3\TabOrderAudit.tsx
  6:49  warning  'SiteProduct' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\config\navigation.ts
  6:41  warning  'Blocks' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\lib\w3\api.ts
  22:47  warning  'SiteDoc' is defined but never used  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\lib\w3\render.tsx
  286:34  warning  'ctx' is defined but never used. Allowed unused args must match /^_/u  @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\lib\w3\session.ts
  20:21   warning  'collectRefs' is defined but never used  @typescript-eslint/no-unused-vars
  20:115  warning  'levelsOf' is defined but never used     @typescript-eslint/no-unused-vars

E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web\src\lib\w3\validate.ts
  231:13  warning  'requiredHere' is assigned a value but never used  @typescript-eslint/no-unused-vars

✖ 38 problems (0 errors, 38 warnings)

EXIT:0
```

### 3.4 Web build（实施当时原始日志）

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\P28_WEB_BUILD.log`

```text

> @gcos/web@0.1.0 build E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web
> next build

   ▲ Next.js 15.5.29

   Creating an optimized production build ...
 ✓ Compiled successfully in 42s
   Linting and checking validity of types ...

 ⚠ The Next.js plugin was not detected in your ESLint configuration. See https://nextjs.org/docs/app/api-reference/config/eslint#migrating-existing-config

./src/app/(buyer)/orders/page.tsx
2:31  Warning: 'Download' is defined but never used.  @typescript-eslint/no-unused-vars
2:41  Warning: 'Clock' is defined but never used.  @typescript-eslint/no-unused-vars

./src/app/dashboard/orders/page.tsx
5:36  Warning: 'MoreHorizontal' is defined but never used.  @typescript-eslint/no-unused-vars

./src/app/dashboard/orders/[orderNo]/page.tsx
3:59  Warning: 'Copy' is defined but never used.  @typescript-eslint/no-unused-vars

./src/app/dashboard/page.tsx
6:3  Warning: 'CheckCircle2' is defined but never used.  @typescript-eslint/no-unused-vars
6:58  Warning: 'Users' is defined but never used.  @typescript-eslint/no-unused-vars
9:45  Warning: 'Dot' is defined but never used.  @typescript-eslint/no-unused-vars
10:28  Warning: 'CapabilityBadge' is defined but never used.  @typescript-eslint/no-unused-vars

./src/app/dashboard/products/page.tsx
5:24  Warning: 'MoreHorizontal' is defined but never used.  @typescript-eslint/no-unused-vars

./src/app/dashboard/refunds/page.tsx
5:10  Warning: 'Search' is defined but never used.  @typescript-eslint/no-unused-vars
7:28  Warning: 'CardBody' is defined but never used.  @typescript-eslint/no-unused-vars
9:28  Warning: 'CapabilityBadge' is defined but never used.  @typescript-eslint/no-unused-vars

./src/app/dashboard/settings/account/page.tsx
4:38  Warning: 'Check' is defined but never used.  @typescript-eslint/no-unused-vars

./src/app/dashboard/website/page.tsx
2:51  Warning: 'FileText' is defined but never used.  @typescript-eslint/no-unused-vars

./src/app/dashboard/website/quick/page.tsx
6:34  Warning: 'Badge' is defined but never used.  @typescript-eslint/no-unused-vars

./src/app/platform/(console)/merchants/page.tsx
5:26  Warning: 'MoreHorizontal' is defined but never used.  @typescript-eslint/no-unused-vars

./src/app/platform/(console)/merchants/[id]/page.tsx
3:10  Warning: 'Building2' is defined but never used.  @typescript-eslint/no-unused-vars
3:21  Warning: 'Globe' is defined but never used.  @typescript-eslint/no-unused-vars
3:28  Warning: 'ShieldAlert' is defined but never used.  @typescript-eslint/no-unused-vars
3:41  Warning: 'ScrollText' is defined but never used.  @typescript-eslint/no-unused-vars
3:65  Warning: 'CheckCircle2' is defined but never used.  @typescript-eslint/no-unused-vars
3:79  Warning: 'Clock' is defined but never used.  @typescript-eslint/no-unused-vars

./src/app/platform/(console)/orders/[orderNo]/page.tsx
4:45  Warning: 'Button' is defined but never used.  @typescript-eslint/no-unused-vars

./src/app/platform/(console)/page.tsx
3:52  Warning: 'ArrowRight' is defined but never used.  @typescript-eslint/no-unused-vars
4:3  Warning: 'TrendingUp' is defined but never used.  @typescript-eslint/no-unused-vars
42:25  Warning: 'i' is defined but never used. Allowed unused args must match /^_/u.  @typescript-eslint/no-unused-vars

./src/app/platform/(console)/refunds/page.tsx
6:14  Warning: 'AlertTriangle' is defined but never used.  @typescript-eslint/no-unused-vars

./src/components/buyer/CartItems.tsx
20:29  Warning: 'cartId' is defined but never used. Allowed unused args must match /^_/u.  @typescript-eslint/no-unused-vars
23:20  Warning: 'setConflict' is assigned a value but never used.  @typescript-eslint/no-unused-vars

./src/components/marketing/ContactForm.tsx
5:55  Warning: 'Check' is defined but never used.  @typescript-eslint/no-unused-vars

./src/components/ui/Capability.tsx
4:8  Warning: 'CapabilityState' is defined but never used.  @typescript-eslint/no-unused-vars

./src/components/w3/TabOrderAudit.tsx
6:49  Warning: 'SiteProduct' is defined but never used.  @typescript-eslint/no-unused-vars

./src/config/navigation.ts
6:41  Warning: 'Blocks' is defined but never used.  @typescript-eslint/no-unused-vars

./src/lib/w3/api.ts
22:47  Warning: 'SiteDoc' is defined but never used.  @typescript-eslint/no-unused-vars

./src/lib/w3/render.tsx
286:34  Warning: 'ctx' is defined but never used. Allowed unused args must match /^_/u.  @typescript-eslint/no-unused-vars

./src/lib/w3/session.ts
20:21  Warning: 'collectRefs' is defined but never used.  @typescript-eslint/no-unused-vars
20:115  Warning: 'levelsOf' is defined but never used.  @typescript-eslint/no-unused-vars

./src/lib/w3/validate.ts
231:13  Warning: 'requiredHere' is assigned a value but never used.  @typescript-eslint/no-unused-vars

info  - Need to disable some ESLint rules? Learn more here: https://nextjs.org/docs/app/api-reference/config/eslint#disabling-rules
   Collecting page data ...
   Generating static pages (0/65) ...
   Generating static pages (16/65) 
   Generating static pages (32/65) 
   Generating static pages (48/65) 
 ✓ Generating static pages (65/65)
   Finalizing page optimization ...
   Collecting build traces ...

Route (app)                                         Size  First Load JS
┌ ○ /                                              210 B         106 kB
├ ○ /_not-found                                    144 B         103 kB
├ ƒ /cart/[cartId]                                2.9 kB         109 kB
├ ○ /cart/recover                                6.58 kB         117 kB
├ ƒ /checkout/[slug]/[productId]                 7.07 kB         118 kB
├ ○ /contact                                     3.25 kB         110 kB
├ ○ /dashboard                                   5.74 kB         129 kB
├ ○ /dashboard/customers                         3.08 kB         123 kB
├ ○ /dashboard/disputes                          3.08 kB         123 kB
├ ○ /dashboard/files                             3.08 kB         123 kB
├ ○ /dashboard/fulfillment                         210 B         106 kB
├ ƒ /dashboard/fulfillment/[orderNo]               178 B         106 kB
├ ○ /dashboard/notifications                     3.08 kB         123 kB
├ ○ /dashboard/orders                            5.08 kB         128 kB
├ ƒ /dashboard/orders/[orderNo]                  1.38 kB         108 kB
├ ○ /dashboard/products                          4.58 kB         128 kB
├ ƒ /dashboard/products/[id]                       178 B         106 kB
├ ƒ /dashboard/products/[id]/edit                  134 B         126 kB
├ ○ /dashboard/products/new                        135 B         126 kB
├ ○ /dashboard/refunds                           2.64 kB         121 kB
├ ○ /dashboard/reports                             144 B         103 kB
├ ○ /dashboard/settings                            210 B         106 kB
├ ○ /dashboard/settings/account                   2.3 kB         118 kB
├ ○ /dashboard/settings/identity                 3.08 kB         123 kB
├ ○ /dashboard/settings/profile                  3.08 kB         123 kB
├ ○ /dashboard/settings/provider                 3.08 kB         123 kB
├ ○ /dashboard/settings/team                     3.08 kB         123 kB
├ ○ /dashboard/settlement                          144 B         103 kB
├ ○ /dashboard/store                             2.42 kB         118 kB
├ ○ /dashboard/tickets                           3.08 kB         123 kB
├ ○ /dashboard/transactions                      3.08 kB         123 kB
├ ○ /dashboard/website                             210 B         106 kB
├ ○ /dashboard/website/editor                    3.91 kB         133 kB
├ ƒ /dashboard/website/editor/[pageId]           50.1 kB         187 kB
├ ƒ /dashboard/website/editor/[pageId]/pages       144 B         103 kB
├ ƒ /dashboard/website/editor/[pageId]/publish   4.21 kB         134 kB
├ ƒ /dashboard/website/editor/[pageId]/versions    144 B         103 kB
├ ○ /dashboard/website/quick                     1.87 kB         117 kB
├ ○ /dashboard/website/template                  1.44 kB         120 kB
├ ○ /dashboard/website/templates                 3.25 kB         133 kB
├ ○ /help                                         4.8 kB         111 kB
├ ○ /help/faq                                    3.73 kB         110 kB
├ ● /legal/[doc]                                   210 B         106 kB
├   ├ /legal/privacy
├   ├ /legal/terms
├   └ /legal/dpa
├ ○ /login                                         132 B         117 kB
├ ○ /notifications                                 210 B         106 kB
├ ƒ /order/[orderNo]                               210 B         106 kB
├ ○ /orders                                        210 B         106 kB
├ ƒ /pay/[orderNo]                               6.12 kB         117 kB
├ ƒ /pay/[orderNo]/dispute                       6.14 kB         117 kB
├ ○ /platform                                      210 B         106 kB
├ ○ /platform/audit                              3.08 kB         123 kB
├ ○ /platform/disputes                            4.5 kB         120 kB
├ ƒ /platform/disputes/[id]                        178 B         106 kB
├ ○ /platform/identity/cases                     3.08 kB         123 kB
├ ○ /platform/ledger                             3.08 kB         123 kB
├ ○ /platform/login                              6.64 kB         130 kB
├ ○ /platform/merchants                          4.16 kB         127 kB
├ ƒ /platform/merchants/[id]                       178 B         106 kB
├ ○ /platform/notifications                      3.08 kB         123 kB
├ ○ /platform/orders                             3.08 kB         123 kB
├ ƒ /platform/orders/[orderNo]                     178 B         106 kB
├ ○ /platform/products                           3.08 kB         123 kB
├ ○ /platform/reconciliation                     3.08 kB         123 kB
├ ○ /platform/refunds                            3.69 kB         122 kB
├ ○ /platform/reports                            3.08 kB         123 kB
├ ○ /platform/risk                               3.08 kB         123 kB
├ ○ /platform/roles                              3.08 kB         123 kB
├ ○ /platform/settings                           2.68 kB         118 kB
├ ○ /platform/stores                             3.08 kB         123 kB
├ ○ /platform/system                               144 B         103 kB
├ ○ /platform/tickets                            3.08 kB         123 kB
├ ƒ /platform/tickets/[id]                        6.1 kB         124 kB
├ ○ /platform/users                              3.08 kB         123 kB
├ ○ /portal                                        176 B         112 kB
├ ○ /refunds                                       210 B         106 kB
├ ○ /register                                      131 B         117 kB
├ ƒ /s/[slug]                                      210 B         106 kB
├ ƒ /s/[slug]/products/[id]                        210 B         106 kB
├ ○ /support/new                                  6.2 kB         117 kB
├ ○ /support/tickets                               210 B         106 kB
├ ƒ /w/[slug]                                    2.23 kB         129 kB
└ ƒ /w/[slug]/[pageSlug]                         2.23 kB         129 kB
+ First Load JS shared by all                     103 kB
  ├ chunks/70-ad1663d66282861a.js                46.6 kB
  ├ chunks/a9ea9537-e3744eec0681cc22.js          54.2 kB
  └ other shared chunks (total)                  2.01 kB


○  (Static)   prerendered as static content
●  (SSG)      prerendered as static HTML (uses generateStaticParams)
ƒ  (Dynamic)  server-rendered on demand

EXIT:0
```

### 3.5 API build（实施当时原始日志）

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\P28_API_BUILD.log`

```text

> @gcos/api@0.1.0 build E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\api
> nest build

EXIT:0
```

### 3.6 baseline + ledger

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\audit_logs\P28_AUDIT_baseline-ledger.log`

```text
=== [RE-EXECUTED 2026-12-11T13:19:19Z] baseline verification ===
COMMAND: node scripts/verify-baseline.mjs
[verify-baseline] PASS: 21 baseline files verified OK
EXIT:0

=== migration ledger verification ===
COMMAND: node scripts/verify-migration-ledger.mjs
[verify-migration-ledger] PASS 0001_auth_tenant:DOWN infrastructure/db/0001_auth_tenant.down.sql
  expected: 66a16bb0e6f2f2aa713ffeff9f6f828c05596222cde77255ca97de871165cab2
  actual:   66a16bb0e6f2f2aa713ffeff9f6f828c05596222cde77255ca97de871165cab2
[verify-migration-ledger] PASS 0001_auth_tenant:UP infrastructure/db/0001_auth_tenant.sql
  expected: fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d
  actual:   fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d
[verify-migration-ledger] PASS 0002_store:DOWN infrastructure/db/0002_store.down.sql
  expected: d5aebc5ad1d657ab66afa85413b37ab39fbab39bdcbcc51c7cfc84f4b3625498
  actual:   d5aebc5ad1d657ab66afa85413b37ab39fbab39bdcbcc51c7cfc84f4b3625498
[verify-migration-ledger] PASS 0002_store:UP infrastructure/db/0002_store.sql
  expected: 2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa
  actual:   2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa
[verify-migration-ledger] PASS 0003_file_object:DOWN infrastructure/db/0003_file_object.down.sql
  expected: 92789014b13e5c62fb4a7995d6f96cdcaff9a62a47a12b252bc597c913bd483f
  actual:   92789014b13e5c62fb4a7995d6f96cdcaff9a62a47a12b252bc597c913bd483f
[verify-migration-ledger] PASS 0003_file_object:UP infrastructure/db/0003_file_object.sql
  expected: 23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4
  actual:   23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4
[verify-migration-ledger] PASS 0004_product:DOWN infrastructure/db/0004_product.down.sql
  expected: 0b109ff7236116ac1c7e409293a7c05d8de15ff301402e4c2cf2013bcd176a2f
  actual:   0b109ff7236116ac1c7e409293a7c05d8de15ff301402e4c2cf2013bcd176a2f
[verify-migration-ledger] PASS 0004_product:UP infrastructure/db/0004_product.sql
  expected: 2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9
  actual:   2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9
[verify-migration-ledger] PASS 0005_file_scan_security:DOWN infrastructure/db/0005_file_scan_security.down.sql
  expected: 9263cd42a69347db774dfd248a0c759c31ac34ba317a616c425fb279a635adb9
  actual:   9263cd42a69347db774dfd248a0c759c31ac34ba317a616c425fb279a635adb9
[verify-migration-ledger] PASS 0005_file_scan_security:UP infrastructure/db/0005_file_scan_security.sql
  expected: b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87
  actual:   b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87
[verify-migration-ledger] PASS 0006_orders_delivery:DOWN infrastructure/db/0006_orders_delivery.down.sql
  expected: f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b
  actual:   f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b
[verify-migration-ledger] PASS 0006_orders_delivery:UP infrastructure/db/0006_orders_delivery.sql
  expected: 365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627
  actual:   365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627
[verify-migration-ledger] PASS 0007_platform_admin:DOWN infrastructure/db/0007_platform_admin.down.sql
  expected: b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a
  actual:   b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a
[verify-migration-ledger] PASS 0007_platform_admin:UP infrastructure/db/0007_platform_admin.sql
  expected: 75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7
  actual:   75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7
[verify-migration-ledger] PASS 0008_platform_owner_uniqueness:DOWN infrastructure/db/0008_platform_owner_uniqueness.down.sql
  expected: c57fe146fd920981aa76cd8c804cdc99acde5489c49999d5a45122877e32cb35
  actual:   c57fe146fd920981aa76cd8c804cdc99acde5489c49999d5a45122877e32cb35
[verify-migration-ledger] PASS 0008_platform_owner_uniqueness:UP infrastructure/db/0008_platform_owner_uniqueness.sql
  expected: d9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c
  actual:   d9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c
[verify-migration-ledger] PASS 0009_platform_owner_lifecycle:DOWN infrastructure/db/0009_platform_owner_lifecycle.down.sql
  expected: d42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e
  actual:   d42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e
[verify-migration-ledger] PASS 0009_platform_owner_lifecycle:UP infrastructure/db/0009_platform_owner_lifecycle.sql
  expected: e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0
  actual:   e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0
[verify-migration-ledger] PASS 0010_platform_owner_audit_identity:DOWN infrastructure/db/0010_platform_owner_audit_identity.down.sql
  expected: 3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9
  actual:   3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9
[verify-migration-ledger] PASS 0010_platform_owner_audit_identity:UP infrastructure/db/0010_platform_owner_audit_identity.sql
  expected: b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94
  actual:   b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94
[verify-migration-ledger] PASS 0011_website_builder:DOWN infrastructure/db/0011_website_builder.down.sql
  expected: 25e944d7cb42fb4b40cee1f57bfee4a115789d628785c3322e8257f49c18ce3c
  actual:   25e944d7cb42fb4b40cee1f57bfee4a115789d628785c3322e8257f49c18ce3c
[verify-migration-ledger] PASS 0011_website_builder:UP infrastructure/db/0011_website_builder.sql
  expected: fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d
  actual:   fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d
[verify-migration-ledger] PASS 0012_website_public_index_acl:DOWN infrastructure/db/0012_website_public_index_acl.down.sql
  expected: a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069
  actual:   a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069
[verify-migration-ledger] PASS 0012_website_public_index_acl:UP infrastructure/db/0012_website_public_index_acl.sql
  expected: 4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51
  actual:   4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51
[verify-migration-ledger] PASS 0013_quote_access_write.patch:DOWN infrastructure/db/0013_quote_access_write.patch.down.sql
  expected: a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334
  actual:   a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334
[verify-migration-ledger] PASS 0013_quote_access_write.patch:UP infrastructure/db/0013_quote_access_write.patch.sql
  expected: 08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4
  actual:   08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4
[verify-migration-ledger] PASS 0013_quote_fee:DOWN infrastructure/db/0013_quote_fee.down.sql
  expected: 0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0
  actual:   0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0
[verify-migration-ledger] PASS 0013_quote_fee:UP infrastructure/db/0013_quote_fee.sql
  expected: a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb
  actual:   a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb
[verify-migration-ledger] PASS 0014a_cart_guard_fix:UP infrastructure/db/0014a_cart_guard_fix.sql
  expected: adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed
  actual:   adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed
[verify-migration-ledger] PASS 0014a_cart_guard_fix:DOWN infrastructure/db/0014a_cart_guard_fix.down.sql
  expected: 101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107
  actual:   101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107
[verify-migration-ledger] PASS 0014_cart:DOWN infrastructure/db/0014_cart.down.sql
  expected: 16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4
  actual:   16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4
[verify-migration-ledger] PASS 0014_cart:UP infrastructure/db/0014_cart.sql
  expected: 5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97
  actual:   5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97
[verify-migration-ledger] PASS 0015_security_definer_owner_hardening:DOWN infrastructure/db/0015_security_definer_owner_hardening.down.sql
  expected: 0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699
  actual:   0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699
[verify-migration-ledger] PASS 0015_security_definer_owner_hardening:UP infrastructure/db/0015_security_definer_owner_hardening.sql
  expected: 9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7
  actual:   9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7
[verify-migration-ledger] PASS 0033_phase9_legal_hold_permission:UP infrastructure/db/0033_phase9_legal_hold_permission.sql
  expected: 652f4c95857786045656cf2789cceeda8927e45135ffd59173616e322374b523
  actual:   652f4c95857786045656cf2789cceeda8927e45135ffd59173616e322374b523
[verify-migration-ledger] PASS 0033_phase9_legal_hold_permission:DOWN infrastructure/db/0033_phase9_legal_hold_permission.down.sql
  expected: f5732e68e511ba9f585d0d5dae03646fc51936946441834f568161826200770a
  actual:   f5732e68e511ba9f585d0d5dae03646fc51936946441834f568161826200770a
[verify-migration-ledger] PASS 0034_phase9_mfa_recovery_request:UP infrastructure/db/0034_phase9_mfa_recovery_request.sql
  expected: 5531856141b19bbd249ab8c12cd5b0f49dda1a3370f7d20968ae0b6a9712ace3
  actual:   5531856141b19bbd249ab8c12cd5b0f49dda1a3370f7d20968ae0b6a9712ace3
[verify-migration-ledger] PASS 0034_phase9_mfa_recovery_request:DOWN infrastructure/db/0034_phase9_mfa_recovery_request.down.sql
  expected: 3a815edb0b8ac126eda6f1cde37df17dd80fb70d6219709e15fa1934cbbc126a
  actual:   3a815edb0b8ac126eda6f1cde37df17dd80fb70d6219709e15fa1934cbbc126a
[verify-migration-ledger] PASS 0035_ops_idempotency:UP infrastructure/db/0035_ops_idempotency.sql
  expected: 5d006429965509f44c0323f1d2cd781b9f579e9fca486d8ccac660940e1ba3f8
  actual:   5d006429965509f44c0323f1d2cd781b9f579e9fca486d8ccac660940e1ba3f8
[verify-migration-ledger] PASS 0035_ops_idempotency:DOWN infrastructure/db/0035_ops_idempotency.down.sql
  expected: a659546385516aac170f1cfff506861234b537c1b64fe91ea00d08ff3dc96acf
  actual:   a659546385516aac170f1cfff506861234b537c1b64fe91ea00d08ff3dc96acf
[verify-migration-ledger] PASS 0036_phase11_provider_foundation:UP infrastructure/db/0036_phase11_provider_foundation.sql
  expected: b474a2a1db4ccf5417089d76fdf3ccc920d160cad8e220ce814d7987d4ae7520
  actual:   b474a2a1db4ccf5417089d76fdf3ccc920d160cad8e220ce814d7987d4ae7520
[verify-migration-ledger] PASS 0036_phase11_provider_foundation:DOWN infrastructure/db/0036_phase11_provider_foundation.down.sql
  expected: 059069c1b008c26e88dba270de137b4ea2422fcd2b4665e708d607f04fd05349
  actual:   059069c1b008c26e88dba270de137b4ea2422fcd2b4665e708d607f04fd05349
[verify-migration-ledger] PASS 0037_phase13_merchant_rbac_settlement:UP infrastructure/db/0037_phase13_merchant_rbac_settlement.sql
  expected: e04122a24557f1a1393d81abf4911077ccc295a08644335794255c0f3e980120
  actual:   e04122a24557f1a1393d81abf4911077ccc295a08644335794255c0f3e980120
[verify-migration-ledger] PASS 0037_phase13_merchant_rbac_settlement:DOWN infrastructure/db/0037_phase13_merchant_rbac_settlement.down.sql
  expected: c1c2f0317beb4094085e986db8258a901a4fd371369d82f56aa814b4554133b8
  actual:   c1c2f0317beb4094085e986db8258a901a4fd371369d82f56aa814b4554133b8
[verify-migration-ledger] PASS 0038_phase13_reporting_governance:UP infrastructure/db/0038_phase13_reporting_governance.sql
  expected: fdcb2f60aacd07f6ae2d44053bc6d360b59a581cb26e65d8ecbbb44296e2bbcf
  actual:   fdcb2f60aacd07f6ae2d44053bc6d360b59a581cb26e65d8ecbbb44296e2bbcf
[verify-migration-ledger] PASS 0038_phase13_reporting_governance:DOWN infrastructure/db/0038_phase13_reporting_governance.down.sql
  expected: e751f0104002c656d679c2e1f2a9693e3665528e228b61ab6f35bceada554e9b
  actual:   e751f0104002c656d679c2e1f2a9693e3665528e228b61ab6f35bceada554e9b
[verify-migration-ledger] PASS 0039_phase13_w3_template_registry:UP infrastructure/db/0039_phase13_w3_template_registry.sql
  expected: 1f1fc32fc399aaf1b58c17c3e14f98671176483fe6340baf22b3757c29f2ba9b
  actual:   1f1fc32fc399aaf1b58c17c3e14f98671176483fe6340baf22b3757c29f2ba9b
[verify-migration-ledger] PASS 0039_phase13_w3_template_registry:DOWN infrastructure/db/0039_phase13_w3_template_registry.down.sql
  expected: 0b372893f1078afb757f6689ed007904cd3cf7da642b1a17a68c154f6cd0aef7
  actual:   0b372893f1078afb757f6689ed007904cd3cf7da642b1a17a68c154f6cd0aef7
[verify-migration-ledger] PASS 0040_phase14_ops_mutation_idempotency:UP infrastructure/db/0040_phase14_ops_mutation_idempotency.sql
  expected: 816e396f154ffff96b870727592e7b8a2ee6662cd2fd00084e3bd6c2746b6757
  actual:   816e396f154ffff96b870727592e7b8a2ee6662cd2fd00084e3bd6c2746b6757
[verify-migration-ledger] PASS 0040_phase14_ops_mutation_idempotency:DOWN infrastructure/db/0040_phase14_ops_mutation_idempotency.down.sql
  expected: 12c77ac794c76d6e07c30c6b88cad43bd56dbdeeddd1ea03f53b66bc53ceed7e
  actual:   12c77ac794c76d6e07c30c6b88cad43bd56dbdeeddd1ea03f53b66bc53ceed7e
[verify-migration-ledger] PASS 0041_phase14_mfa_recovery_tenant_isolation:UP infrastructure/db/0041_phase14_mfa_recovery_tenant_isolation.sql
  expected: 1e1aeedf84f03a765464148b0d110eaa7bed67c541977e1e51621d78fe581a7e
  actual:   1e1aeedf84f03a765464148b0d110eaa7bed67c541977e1e51621d78fe581a7e
[verify-migration-ledger] PASS 0041_phase14_mfa_recovery_tenant_isolation:DOWN infrastructure/db/0041_phase14_mfa_recovery_tenant_isolation.down.sql
  expected: 023853a7cdc2cab09122b09e1a210370ca273294750cbf3d266029eda2537543
  actual:   023853a7cdc2cab09122b09e1a210370ca273294750cbf3d266029eda2537543
[verify-migration-ledger] PASS 0042_phase17_buyer_cart_access:UP infrastructure/db/0042_phase17_buyer_cart_access.sql
  expected: f9747943ed4d42289c2b9a7fdb96723b9005b704b9fc31032a62f2d8e9729f06
  actual:   f9747943ed4d42289c2b9a7fdb96723b9005b704b9fc31032a62f2d8e9729f06
[verify-migration-ledger] PASS 0042_phase17_buyer_cart_access:DOWN infrastructure/db/0042_phase17_buyer_cart_access.down.sql
  expected: 207729d376d0bcf32e7572afe4a283f2dc5acf814d70ab02e8750f0d04b766c7
  actual:   207729d376d0bcf32e7572afe4a283f2dc5acf814d70ab02e8750f0d04b766c7
[verify-migration-ledger] PASS: 54 migration files verified OK
EXIT:0
```

### 3.7 冻结哈希

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\audit_logs\P28_AUDIT_frozen-hashes.log`

```text
=== [RE-EXECUTED 2026-12-11T13:19:19Z] frozen-boundary SHA256 ===
COMMAND: sha256sum (3 frozen files)
ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de *apps/api/src/auth/session.guard.ts
1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81 *apps/api/src/platform/platform.guard.ts
b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9 *packages/contracts/src/payment-state-machine.ts
EXIT:0
```

## 4. 未执行测试及具体原因
- **后端 saveDraft 并发集成测试**：测试文件 `website.service.test.ts` 中 `P28-A2` 用例已写入，但依赖 `describeDb`/真实 PG16（5432）；`docker ps` 无容器、5432 Connection refused → BLOCKED_EXTERNAL，未执行、无日志。
- **浏览器严格门禁**：脚本已交付，但依赖 Web:3000 + API:3102 运行；两端口 Connection refused → BLOCKED_EXTERNAL，未执行、无结果文件/截图/video/trace。

## 5. 不得伪造声明
本文未把任何未执行测试标记为 PASS。所有 PASS 均有对应原始日志；BLOCKED/NOT_RUN 项明确无输出。


## 6. 关于原始诊断日志的处理说明（安全）
`P28_AUDIT_blocking_diagnosis.log` 的原始文件含本地工具路径（Windows 用户名），为满足"不包含个人身份信息"的安全要求，
该含原始用户名的日志**未随包复制**；其**脱敏副本**已逐字嵌入本文 §1（用户名替换为 `<REDACTED_USER>`，
其余内容、命令、退出码、连接拒绝信息均保持原样）。原始文件仍完整保留在权威工作区
`docs/internal-readiness/phase28/audit_logs/`，未被修改。
