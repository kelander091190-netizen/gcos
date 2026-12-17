# Web 最终构建与测试回归报告

> 任务书基线：`b162f789`（仅按任务书记录；本轮未做 Git 操作，未自行核对提交号）
> 执行人：frontend-lead（D 组）｜目录：`docs/internal-readiness/next-platform-completion-commercial-closure/`
> 范围：最终代码的 Web 工程回归、构建产物证据、3 项已修复页面的真实接线复核；**不新增业务功能**。
> 纪律：未做 Git、未写 I 盘、未改 `apps/api/**`、未改 W3/official、`dashboard/media/**` 与 `lib/media-*.ts` 未改；`apps/web/tsconfig.json` 仅移除构建自动追加项。

---

## 1. 验证命令与真实结果（E 盘 `apps/web`）

| 命令 | 退出码 | 结果 |
| --- | ---: | --- |
| `./node_modules/.bin/tsc --noEmit -p tsconfig.json` | **0** | 0 error（构建前、恢复 tsconfig 后各跑一次，均 exit 0） |
| `./node_modules/.bin/vitest run` | **0** | **21 文件 / 320 测试通过**（历史基线 21 / 320，未倒退；无 FAIL / ×） |
| `pnpm run lint` | **0** | 0 error / 9 warning（均为既有未使用导入；D 组本轮改动文件 0 warning） |
| `NEXT_DIST_DIR=.next_final_head pnpm --filter @gcos/web build` | **0** | `✓ Compiled successfully in 47s`；整条命令墙钟 107s；无 `Failed to compile` / `Type error` / `error TS` |

构建过程备注：首次前台调用因工具通知被取消（日志完整、产物齐全），随后一次重跑因沙箱 `safe-delete` 批量确认阈值被阻断（`SAFE_DELETE_BULK_CONFIRM_REQUIRED`，非代码错误）；将旧产物目录移动为 `apps/web/.next_final_head_prev_b162f789`（未删除）后在**同一指定 distDir `.next_final_head`** 干净重建，得到上表 exit 0 的终态。

---

## 2. 构建产物证据

| 项 | 值 |
| --- | --- |
| BUILD_ID | `JZLowGnE_aMJTmdbAFISE`（文件：`apps/web/.next_final_head/BUILD_ID`） |
| distDir | `apps/web/.next_final_head`（环境变量 `NEXT_DIST_DIR=.next_final_head`） |
| 编译耗时 / 墙钟 | 47s / 107s |
| Next 版本 | 15.5.29（构建日志） |
| 构建期告警 | 仅 `dashboard/media/**` 的既有未使用导入（`assets/page.tsx`、`assets/[id]/page.tsx`、`attribution/orders/[orderNo]/page.tsx`、`channels/page.tsx`、`page.tsx`）；D 组改动页面 0 告警；Next 插件 ESLint 提示为既有 |

路由清单核对（全部存在）：

| 路由 | 类型 | 大小 | First Load JS |
| --- | --- | --- | --- |
| `/platform/merchant-reviews` | ○ Static | 3.98 kB | 137 kB |
| `/platform/settings/feature-flags` | ○ Static | 7.63 kB | 141 kB |
| `/dashboard/tickets` | ○ Static | 4.1 kB | 137 kB |
| `/t/[slug]` | ƒ Dynamic（SSR on demand） | 144 B | 103 kB（仅共享底座，无后台 UI chunk） |

---

## 3. 三项已修复页面在最终代码中仍是真实接线

判定方法：源码级核对端点字符串、请求体字段、权限与状态处理；`mock-data` / 静态示例数组 / 演示占位面板 0 命中。

### 3.1 平台商户审核 `app/platform/(console)/merchant-reviews/page.tsx`
- `GET /platform/merchant-reviews`：`page.tsx:67` `apiGet<unknown>("/platform/merchant-reviews")`。
- `POST /platform/merchant-reviews/:tenantId/decide`：`page.tsx:112-116`，body `{decision, reasonCode?, confirmPassword}`，headers `csrfHeaders()`（:116）。
- 状态机白名单在 `page.tsx:30-36`（`NOT_SUBMITTED→PENDING`、`PENDING→APPROVED/REJECTED/NEEDS_INFO`、`NEEDS_INFO→PENDING`，终态空数组）；403 拒绝态 `:140-145`（另身份拒绝 `:135`）；成功结果 + request_id `:233-240`。
- 无 `mock-data`、无硬编码商户/租户；导航入口 `config/navigation.ts:113`。

### 3.2 Feature Flags `app/platform/(console)/settings/feature-flags/page.tsx`
- 列表：`page.tsx:85` `apiGet("/platform/ops/feature-flags")`；创建：`:278` `write("/platform/ops/feature-flags", …)`；变更：`:300` `write("/platform/ops/feature-flags/mutations", …)`。
- 事件 `:152` `GET …/:key/events`；评估 `:171` `GET …/:key/evaluation?…`。
- step-up：`:117` `POST /platform/auth/mfa/step-up/challenge`（`operation: "feature_flag_change"`），`:139` 请求头 `x-step-up-token`，令牌只存 React state；未使用 `localStorage` / `sessionStorage`。
- 原通用 settings 布尔切换保留为折叠区 `LegacySettingsSection`（`:358`、`:369-373`），既有 phase31/phase36 断言未回退。
- 无 `mock-data`、无假 flag 列表；服务端仓储未绑定时写入失败按服务端错误展示。

### 3.3 商户工单 `app/dashboard/tickets/page.tsx`
- 列表 `:63` `apiGet("/merchant/ops/tickets")`；详情 `:91`；写操作统一 `:104` `apiPost(path, body, csrfHeaders())`。
- 建单 `:120-124`（`subject/body/idempotencyKey`）、回复 `:133`（`{body}`）、重开 `:143`（`{reason}`）；重开仅 RESOLVED/CLOSED（`:148`）。
- 403 拒绝态 `:20` 引入、渲染 `:159-161`；错误 + request_id 全展示；写后 reload 列表与详情。
- 不再引用 `SimpleTablePageView`，无 `mock-data`、无硬编码工单行。

---

## 4. `dashboard/orders/page.tsx` 未知状态 fail-closed 复核

仍在，证据：
- `app/dashboard/orders/page.tsx:15`：`OrderStatus` 联合类型包含 `"UNKNOWN"`。
- `:17-18`：`statusTone.UNKNOWN = "slate"`（未登记状态一律灰阶）。
- `:21`：`statusLabel.UNKNOWN = "状态未知（服务端未返回）"`。
- `:51`：`status: String(r.status ?? "UNKNOWN").toUpperCase()`（服务端未返回即 UNKNOWN）。
- `:170`：`Badge tone={statusTone[o.status] ?? "slate"}`（二次兜底，绝不显示为已支付/成功）。

结论：fail-closed 未回退。

---

## 5. tsconfig 基线

`next build` 自动把自定义 distDir 的 types 写入 `apps/web/tsconfig.json` 的 `include`；构建后已移除 `.next_final_head/types/**/*.ts`，并确认当前文件为 **1750 bytes / sha256 前16 `375a7c3432de2606`**，JSON 解析正常，恢复后 `tsc --noEmit` 仍 exit 0。基线内容未改。

---

## 6. 未执行 / 不写 PASS 的项

- 未运行浏览器/HTTP E2E；本报告只证明工程门禁（编译/单测/lint）与源码契约，不证明运行态业务成功。
- 构建产物旧目录 `apps/web/.next_final_head_prev_b162f789` 仅移动备份、未删除；如需清理需另行授权。
- 构建期 `dashboard/media/**` 的 9 条未使用导入告警属 media-frontend 所有权，本轮未改。
