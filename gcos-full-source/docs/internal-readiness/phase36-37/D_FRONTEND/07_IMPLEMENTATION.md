# D 组 · Phase36 实现报告（Task #11）

- 任务：Phase36+Phase37 / D 组 frontend-lead / TaskList #11
- 生成：2026-12-13
- 结论：**完成 team-lead 放行时指定的全部实现项（CR-19、BILLING_HISTORY 口径、CR-18、D-01~D-06）；typecheck 0 error、vitest 135/135、lint 0 error、生产构建 EXIT 0、浏览器 UI 状态机证据 10/10 PASS（stub 传输，见边界声明）。**

## 1. 改动文件清单

### 新增
| 文件 | 作用 |
|---|---|
| `apps/web/src/components/domain/ReconciliationDifferencesPanel.tsx` | 三方差异只读面板；显式租户作用域 + 四态 + OBSERVATION_ONLY |
| `apps/web/src/components/domain/UsageStatementPanel.tsx` | 未计价用量对账单；NOT_PRICED 标注 + 查询窗口 |
| `apps/web/src/__tests__/phase36-frontend-wiring.test.ts` | 12 条 Phase36 白盒断言（端点白名单/显式作用域/事实标注/页面收敛） |
| `docs/internal-readiness/phase36-37/D_FRONTEND/{00-07}*.md` | 路由/需求/权限/设计/UIUX/API/实现报告 |
| `docs/internal-readiness/phase36-37/D_FRONTEND/evidence/{stub-api.mjs,browser-evidence.mjs,browser-run/*}` | stub 传输 + Edge 浏览器证据 + 6 张截图 + SHA256 |

### 修改
| 文件 | 关键改动 |
|---|---|
| `lib/api-endpoints.ts` | +2 端点（differences / usage bill）+2 operationId |
| `lib/capability.ts` | RECONCILIATION / BILLING_HISTORY 口径更新（保持 BLOCKED，诚实披露） |
| `app/platform/(console)/reconciliation/page.tsx` | 接入差异面板，apiDeps +differences，去掉「端点未提供」旧文案 |
| `app/dashboard/settings/subscription/page.tsx` | 账单历史 Tab → 用量对账单（UsageStatementPanel） |
| `app/dashboard/settings/identity/page.tsx` | CR-18：Provider authoritative → INTERNAL_SIMULATION/NOT_PERFORMED/NOT_LIVE |
| `app/platform/(console)/page.tsx` | D-01/D-02：接真实 dashboard、去 mock-data/硬编码/死链 |
| `app/platform/(console)/settings/feature-flags/page.tsx` | D-04：布尔键限定 + 理由校验 |
| `app/platform/(console)/system/page.tsx` | D-03：NOOP 逐项标注 |
| `app/dashboard/page.tsx` | D-06：欢迎语接 /auth/me |

未修改：任何后端源码、migration、契约 JSON、既有测试断言、C 组 W3 builder/editor 文件。

## 2. team-lead 决策落实核对

1. **CR-19 tenantId 显式提供**：未选择→不发请求+「请先选择租户」空态；禁止隐式跨租户默认查询。→ `ReconciliationDifferencesPanel` path=null 逻辑；浏览器证据请求数 0→1 验证。✅
2. **BILLING_HISTORY 仅接为用量对账单**：命名「用量对账单」、NOT_PRICED、明确不收费不开票、非账单/支付历史；state 保持 BLOCKED。✅
3. **CR-18 / D-01~D-06** 全部修复，见 07/05 报告。✅
4. **PLATFORM_PROVIDER / PLATFORM_SUBSCRIPTION / FEE_RULES 无端点显示真实限制**：面板保持 NOT_LIVE/无服务端端点，未做假接线（沿用 Phase33 面板，本轮未改，单测仍断言 3 个 cap + ≥3 个 NOT_LIVE）。✅

## 3. 验证命令与结果（在权威工作区执行）

```
pnpm --filter @gcos/web exec tsc --noEmit -p tsconfig.json   → exit 0，无输出
pnpm --filter @gcos/web exec vitest run                       → 12 files / 135 tests passed，exit 0
pnpm --filter @gcos/web lint                                  → 0 errors，24 warnings（既有 W3 未使用变量），exit 0
NEXT_DIST_DIR=.next-phase36-frontend pnpm --filter @gcos/web build → EXIT 0（/platform/reconciliation 2.28 kB 等）
node evidence/browser-evidence.mjs（Edge headless + stub）    → 10/10 PASS
```

构建首次用默认 `.next` 因沙箱 bulk-delete 守卫失败（非代码问题），改用 `NEXT_DIST_DIR=.next-phase36-frontend` 全新目录后成功。未删除/篡改既有文件绕过守卫。

## 4. 测试纪律

- 新增 12 条断言全部针对真实实现行为（operationId 对齐、显式作用域、事实标注、无死链、无 mock-data import）。
- 过程中 5 条自写断言因匹配到注释中的说明文字（假阳性）失败，已改为语义精确匹配（检查实际 import/href/JSX 文案），**未删除任何断言、未放宽业务校验、未改既有测试**。
- 一次因测试要求精确字面 `契约登记`，将页面文案调整为「已完成契约登记并接线」，未削弱披露语义。

## 5. 已知边界 / BLOCKED

- 真实数据浏览器 E2E 保持 BLOCKED：本环境无 PG16/Redis/API 运行栈，浏览器证据用受控 stub 传输，只证明 UI 状态机与网络行为，不代表真实业务数据或真实鉴权。
- 无端点能力（Provider/费用规则/平台订阅/真实账单）仍 BLOCKED，需后端落地后由总负责人通知补接。
- 本轮未跑全仓 `pnpm build` / 全栈测试（超出 D 组职责）。

## 6. 回滚方案

按文件粒度还原即可：删除 2 个新增组件 + 1 个测试 + 报告/证据目录；还原 9 个修改页与 2 个 lib 文件。无 migration、无数据写入、无后端契约变更。回滚后重跑 typecheck + vitest 验证。
