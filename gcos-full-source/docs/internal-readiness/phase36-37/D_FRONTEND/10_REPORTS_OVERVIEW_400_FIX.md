# D_FRONTEND 10 — merchant/reports/overview 2×400 真实缺陷修复报告

日期：2026-12-14
负责人：frontend-lead（D 组）
授权：team-lead 明确授权「真实缺陷修复」，非为消除 console 伪造端点。

---

## 1. 缺陷与根因
- 现象：dashboard shell 出现 `merchant/reports/overview` 2×400。
- 真实端点存在：`apps/api/src/reporting/reporting.controller.ts:18 @Get('overview')`（operationId `merchantReportsOverview`），非能力缺口。
- 根因：`ReportQueryDto`（`apps/api/src/reporting/reporting.dto.ts:40-65`）要求 `from`/`to` 必填、严格 UTC ISO 时刻（`UTC_INSTANT` `:15`，Z 结尾）、`from < to`（`:18-25`）；全局 `ValidationPipe({ whitelist, forbidNonWhitelisted })`（`apps/api/src/main.ts:24-26`）会拒绝裸调用。原两处 `useApiDetail("/merchant/reports/overview")` 无 query → 400。
- hook 约束：`useApiDetail(path, enabled)`（`apps/web/src/lib/use-api-list.ts:127`）不接受 query 参数，`apiGetWithRetry(path)` 直接用 path 请求。

## 2. 修复方案（严格按 team-lead 精确方案，只改两个文件）
在两个页面用 `useState + useEffect` 挂载后生成带合法 UTC query 的 path，初始 `null` 避免 SSR/CSR 水合不一致；参考 `UsageStatementPanel.tsx:38-50` 模式。

核心逻辑（两文件一致）：
```ts
const [overviewPath, setOverviewPath] = useState<string | null>(null);
useEffect(() => {
  const now = new Date();
  const to = now.toISOString();
  let from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  if (from >= to) from = new Date(Date.parse(to) - 86400000).toISOString();
  setOverviewPath(`/merchant/reports/overview?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
}, []);
```
- `apps/web/src/app/dashboard/page.tsx`（overview 调用改为 `DEMO_MODE ? null : overviewPath`）
- `apps/web/src/app/dashboard/reports/page.tsx`（改为 `overviewPath`）

`from` 取当月 UTC 首日、`to` 取当前时刻，二者均为 `toISOString()`（毫秒精度、Z 结尾），经 `encodeURIComponent` 编码；`from >= to` 时回退到 to 前一日，保证 `from < to`。未改 hook、未改后端、未改 DTO、未改测试断言、未禁用 eslint 规则、未碰其它 D 组文件/W3 builder/冻结文件。

## 3. 最终 SHA256（供 security-lead 同步 CURRENT）
```
9b5a3a45ab15f45cbba93c87df00bbe1a6d3806ff77370ac3614ea34f87e6f71  apps/web/src/app/dashboard/page.tsx
7b70868db37f7f7d6e50ac805fa38a909dec919bfb71a258e861df491450c75d  apps/web/src/app/dashboard/reports/page.tsx
```

## 4. 验证结果
| 项 | 结果 |
| --- | --- |
| `pnpm --filter @gcos/web lint` | EXIT 0，0 errors / 0 warnings |
| `pnpm --filter @gcos/web typecheck` | EXIT 0 |
| production build（`NEXT_DIST_DIR=.next-reports-400`） | EXIT 0 |
| 真实浏览器验证（Edge headless） | 10/10 PASS |

## 5. 浏览器证据（真实 Edge + 受控 DTO 契约 stub）
本机无 PostgreSQL，真实后端无法以内存模式启动（启动即报 `GCOS_DB_PROFILE must explicitly select a database profile`）。故上游使用 `reports-overview-stub.mjs`，它**逐条复刻真实 `ReportQueryDto` 校验**（`UTC_INSTANT` 正则、`from/to @Matches`、范围约束 `from<to`、`forbidNonWhitelisted`），仅用于证明前端查询满足真实后端契约；**不代表真实业务数据/能力**。

stub 自检：无 query → 400；合法 UTC → 200；`from>=to` → 400（与真实 DTO 一致）。

验证脚本 `reports-overview-browser-verify.mjs`，输出目录 `evidence/reports-400-run/`：
- 两个页面各发 **1 次** `/merchant/reports/overview?from=…&to=…`
- 两请求均返回 **200**
- `from/to` 均为 Z 结尾合法 UTC 且 `from < to`
- 两个页面 console 无 `/merchant/reports/overview` 400

```
[PASS] dashboard-overview请求200: [200]
[PASS] reports-overview请求200: [200]
RESULT: ALL PASS (10/10)
```
证据文件（位于 `evidence/reports-400-run/`）：
- `01-dashboard-reports-overview.png`、`02-reports-overview.png`（截图）
- `reports-overview-browser-verify.json`（SHA256 `00470c90b72418d3fd88a69c5cd2961137528f4c1b491cf288b694b272b5df59`）
- `reports-overview-stub.log`（SHA256 `bc141740c755ba0cd5fc87fa6db31f03ec72985ed3e3ab1d53938b34f14a1120`，含两页真实到达的带 query 请求）

证据脚本：`evidence/reports-overview-stub.mjs`（SHA256 `bce45be81c170f82de149afd41f8730cd744984e4653e11a446f858104ad194b`）、`evidence/reports-overview-browser-verify.mjs`（SHA256 `159da7e2ec3a315cb78728fed81a396d6fc5282f01da10ec2d31dffe1347464e`）。

## 6. 边界与后续
- 本轮 200 证明的是「前端查询满足真实 DTO 契约」，不是真实后端返回的业务数据；真机联调需在具备 PostgreSQL 的环境重放同两请求。
- 连同已完成的 favicon 修复与 lint 清理，一并纳入 D 组最终 CURRENT 增量同步。
