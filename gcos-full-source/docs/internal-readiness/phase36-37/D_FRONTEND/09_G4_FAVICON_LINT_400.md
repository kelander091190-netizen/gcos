# D_FRONTEND 后续收尾报告：G4 favicon 404 / 2×400 只读定位 / lint warnings 清理

日期：2026-12-14
负责人：frontend-lead（D 组）
边界：不改 W3 builder 文件、不改后端、不禁用 eslint 规则、不改测试断言、不伪造端点。

---

## 1. G4 favicon.ico 404 —— 已修复并浏览器验证通过

### 1.1 问题来源
`docs/internal-readiness/phase36-37/C_W3/07_G4_CONSOLE_ERROR.md` 记录：`/w/studio-koto` 所有
W3 资源 200，唯一 console error 是浏览器自动请求 `/favicon.ico` 返回 404。非 W3 前端资源缺陷，
属全局静态资源缺失，落在 D 组「全局静态资源」归属范围。

### 1.2 新增文件
| 文件 | 用途 | SHA256 |
| --- | --- | --- |
| `apps/web/public/favicon.ico` | 真实 ICO 资源（32×32，合法 ICO 头 `0000 0100 0100 2020…`，内嵌 PNG payload `8950 4e47…`），693 bytes | `7f977763f9b3a50daec798ea100da1f0b90ebde026ae3aff939b078e4d9c1430` |
| `apps/web/src/app/icon.svg` | Next.js App Router 自动 `<link rel="icon">` 约定来源（复制自 `public/gcos-logo.svg`） | `20a947b18be037f6063e186cbd29c3e7507a5a859f8da936e194aa67010f3503` |
| `docs/internal-readiness/phase36-37/D_FRONTEND/evidence/gen-favicon.mjs` | Edge canvas 从品牌 SVG 生成 32×32 PNG 并封装 ICO 的脚本 | 见 00_SOURCE_MANIFEST |
| `docs/internal-readiness/phase36-37/D_FRONTEND/evidence/favicon-browser-verify.mjs` | 浏览器只读验证脚本 | `360667ac6ec1ce62a4448d139c55966150b4d640cff802efb657051b2fd224ab` |

favicon 由品牌 SVG 真实渲染，不是空壳/占位像素；两步覆盖：
- `/favicon.ico`（浏览器默认探测路径）→ 200 image/x-icon, 693 bytes；
- `/icon.svg`（App Router 约定）→ 200 image/svg+xml, 1944 bytes。

### 1.3 验证方式与环境
- 构建：`NEXT_DIST_DIR=".next-phase36-favicon" pnpm --filter @gcos/web build` → EXIT 0。
- 服务：`NEXT_DIST_DIR=".next-phase36-favicon" next start -p 3107` → Ready。
- 浏览器：Edge headless（playwright-core）+ 真实 HTTP 响应监控，非 stub。

### 1.4 浏览器验证结论（8/8 PASS）
证据输出目录：`docs/internal-readiness/phase36-37/D_FRONTEND/evidence/favicon-run/`
证据 JSON SHA256：`cc794df1168bc9b93b221b02e135a7025aadb8c820f0518555aab07e2064dc63`

| 检查 | 结果 |
| --- | --- |
| `/w/studio-koto` 主文档 HTTP 200 | PASS |
| HTML 含 `<link rel="icon">`（`/icon.svg?747b57bfe105f20a`, image/svg+xml, sizes=any） | PASS |
| 页面加载期间 `/favicon.ico` 响应 200 | PASS（无 404） |
| 页面加载期间 `/icon.svg` 响应 200 | PASS |
| 无 favicon 相关 console error / requestfailed（favicon404=0, icon失败=0） | PASS |
| 直取 `/favicon.ico` 200 image/x-icon | PASS |
| 直取 `/icon.svg` 200 image/svg+xml | PASS |
| 截图 `w3-favicon-ok.png` 已保存 | PASS |

结论：G4 已消除。`/w/studio-koto` console 不再出现 favicon 404。

---

## 2. `merchant/reports/overview` 2×400 —— 只读定位（按指令不修、不伪造端点）

### 2.1 结论
**不是真实能力缺口**：后端端点真实存在且可执行；400 是前端裸调用缺少必填查询参数导致的
DTO 校验失败，不是缺接口，也不是 W3 缺陷。按 team-lead 指令仅定位报告，不改后端、不伪造端点。

### 2.2 调用点（前端，D 组范围）
| 文件 | 行 | 代码 |
| --- | --- | --- |
| `apps/web/src/app/dashboard/page.tsx` | 54-56 | `useApiDetail(DEMO_MODE ? null : "/merchant/reports/overview")` —— 无 `from/to` query |
| `apps/web/src/app/dashboard/reports/page.tsx` | 12 | `useApiDetail<Record<string, unknown>>("/merchant/reports/overview")` —— 无 `from/to` query |

两处即 dashboard shell 观察到的 2×400（每个页面加载各 1 次）。

### 2.3 后端契约（存在，只读定位）
- `apps/api/src/reporting/reporting.controller.ts:13` `@Controller('merchant/reports')`；
  `:18` `@Get('overview')`；`:20` operationId `merchantReportsOverview`；`@UseGuards(SessionGuard)`。
- `apps/api/src/reporting/reporting.dto.ts` `ReportQueryDto`：
  - `:46-47` `from` 必填，`@Matches(UTC_INSTANT)`（`:15` `^\d{4}-…T…Z$`，须以 `Z` 结尾的 UTC 时刻）；
  - `:54-56` `to` 必填 + `@Validate(ReportUtcRangeConstraint)`（`:18-21` 要求 `from < to`）；
  - 全局 `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })` 拒绝不合规 query → 400。

### 2.4 是否属于 D 组范围
调用点在 D 组归属文件内，但修复需给两个调用点补合规 UTC `from/to`（属 Phase36 收尾 API 接线范畴），
team-lead 本轮明确要求「只需只读定位并报告，不要为了消除 console 错误伪造端点」，故本轮**未修改**。
如需消除这 2×400，应另行授权，按后端 `ReportQueryDto` 传真实 UTC 区间（与
`UsageStatementPanel` 的 `from/to` 生成方式一致），而非伪造端点或禁用校验。

---

## 3. lint warnings 清理（D 组 15 项 + 报告外 website 1 项 = 实清 16 项）

team-lead 列出 9 个文件共 15 项；实测当前 lint 16 项，全部落在 D 组归属文件
（额外 1 项为 `dashboard/website/page.tsx` 的 `FileText`，同属 D 组建站中心，一并清除）。
处理原则：删除真正未使用的 import / 变量，不禁用规则、不改断言。

### 3.1 逐文件处理清单
| 文件 | 警告（原） | 处理 |
| --- | --- | --- |
| `app/dashboard/fulfillment/page.tsx` | `Check`, `Badge` 未使用 | 从 lucide / primitives import 中删除两个符号 |
| `app/dashboard/orders/page.tsx` | `MoreHorizontal` 未使用 | 从 lucide import 删除 |
| `app/dashboard/page.tsx` | `CheckCircle2`, `Users`, `Dot`, `CapabilityBadge` 未使用 | 从 lucide / primitives / Capability import 删除四个符号；`/merchant/reports/overview` 调用保持不变（见第 2 节） |
| `app/dashboard/products/page.tsx` | `MoreHorizontal` 未使用 | 从 lucide import 删除 |
| `app/dashboard/website/page.tsx` | `FileText` 未使用 | 从 lucide import 删除 |
| `app/platform/(console)/merchants/[id]/page.tsx` | `AsyncButton` 未使用 | 删除该 import（页面用本地 `AsyncStatusButton` + `apiPost`） |
| `app/platform/(console)/settings/page.tsx` | `CardBody` 未使用 | 从 primitives import 删除 |
| `components/buyer/CartItems.tsx` | `cartId` 未使用 arg、`setConflict` 赋值未使用 | `cartId` 用解构别名 `_cartId` 保留对外 prop 名；`setConflict` 从 `useState` 解构中移除（`conflict` 状态在渲染中仍使用） |
| `components/marketing/ContactForm.tsx` | `Check` 未使用 | 从 lucide import 删除 |
| `components/ui/Capability.tsx` | `CapabilityState` 类型未使用 | 从 `@/lib/capability` type import 删除 |
| `config/navigation.ts` | `Blocks` 未使用 | 从 lucide import 删除 |

`cartId` 采用解构别名（`{ cartId: _cartId }`）而非改对外 prop 名，确保组件接口不变；
`conflict` state 保留因其在第 109 行渲染中使用，仅移除从不被调用的 setter。

### 3.2 复测结果
- `pnpm --filter @gcos/web lint` → `LINT_EXIT: 0`，输出无 warning（0 errors / 0 warnings）。
- `pnpm --filter @gcos/web typecheck` → `TYPECHECK_EXIT: 0`。
- 生产构建 `NEXT_DIST_DIR=".next-phase36-favicon" pnpm --filter @gcos/web build` → EXIT 0。
- 既有测试未改断言；相关白盒断言（`phase36-frontend-wiring.test.ts` D-06 等）依赖的字符串均保留。

### 3.3 逐文件 SHA256（lint 修复后）
```
0ddaafd91cb51ab85fc899500103e65be796eef7a53ea3c867cd575ef892f3e9  apps/web/src/app/dashboard/fulfillment/page.tsx
a109fe1d35fcf27ca2fb34d227e1cd013eea162f4941a2ab282e763f1eb23b00  apps/web/src/app/dashboard/orders/page.tsx
f8d0cbfcef5ea50e3fd693283b8cb63fc0f2c59ddf77066e0c063d35c01f19d3  apps/web/src/app/dashboard/page.tsx
ea88c7a9a00f6df70283d2f2a887c5e03046111845067c93712baaa6a84b2887  apps/web/src/app/dashboard/products/page.tsx
a96858f5d2127cf3acb17688b9d646a663580d019c0ec2191dc9a00978adef09  apps/web/src/app/dashboard/website/page.tsx
f6846bb9714049d356ac00912da72730558a1259479710bd04cf3c721ecb6cb4  apps/web/src/app/platform/(console)/merchants/[id]/page.tsx
f5942599f0d5780b782617e1a4f51fb612aa49c37345560af388829c2746818e  apps/web/src/app/platform/(console)/settings/page.tsx
08ec7d5c6793cd0204ea2e5c97265a975d35197897e5328c81c7311ac7015438  apps/web/src/components/buyer/CartItems.tsx
6f025c360f84979660e68de551b7e07ecfd2483c59c0f2b3503a3e9218dad088  apps/web/src/components/marketing/ContactForm.tsx
5ee4f6131d7898a5b8f93fc6ef079d5c37551df959f32e4a876124410ab82c8f  apps/web/src/components/ui/Capability.tsx
f122b9607473e983be05d9cfe290299f0aeb4650dd4f6814d04dcdb1941efa8f  apps/web/src/config/navigation.ts
```
