# C_W3 11 · lint 清理（#10 归属文件）+ api.ts 稳定性声明

> 追加要求：消除 F 组基线 web 侧 unused-vars warnings，仅处理 #10/W3 归属文件，不禁用 lint 规则、不放宽断言。

## lint 清理结果
- 基线：`evidence/lint-before.log` → 24 warnings（F 组报 27，本轮实测 24）。
- 清理后：`evidence/lint-after.log` → 16 warnings，**W3 归属 9 个全部消除**，0 errors。

### 已修 W3 归属 9 项（删除真正未使用项 / 保持逻辑不变）
| 文件:行 | 原 warning | 处置 |
|---|---|---|
| `lib/w3/api.ts:24` | SiteDoc 未使用 | 从 type import 删除 |
| `components/w3/LeftPanels.tsx:36` | BlockNode 未使用 | 从 type import 删除 |
| `components/w3/TabOrderAudit.tsx:6` | SiteProduct 未使用 | 从 type import 删除 |
| `lib/w3/render.tsx:479` | ProductPrice 的 ctx 未用 | 解构中去掉 ctx（保留 prop 类型，调用方不变） |
| `lib/w3/session.ts:28` | collectRefs 未使用 | 从 import 删除 |
| `lib/w3/session.ts:36` | levelsOf 未使用 | 从 import 删除 |
| `lib/w3/validate.ts:298` | requiredHere 未使用 | 删除死代码；必填绑定仍在 line 349 循环真实校验 |
| `lib/w3/__tests__/phase30-release-preview.test.ts:63` | `_id` 未使用 | 改为 delete 后断言，不用解构弃值 |

注：`render.tsx` ctx 与 `validate.ts` requiredHere 均核实为非逻辑缺口（ctx 在该组件确实不参与渲染；必填绑定有独立完整校验），删除不影响行为。

### 剩余 16 项（非 W3 归属，逐项报 team-lead 协调）
- `app/dashboard/fulfillment/page.tsx`:4 Check、:6 Badge
- `app/dashboard/orders/page.tsx`:5 MoreHorizontal
- `app/dashboard/page.tsx`:6 CheckCircle2、:6 Users、:9 Dot、:10 CapabilityBadge
- `app/dashboard/products/page.tsx`:5 MoreHorizontal
- `app/dashboard/website/page.tsx`:2 FileText ← **建站中心落地页（D 组普通商户页面归属？请确认；我未改）**
- `app/platform/(console)/merchants/[id]/page.tsx`:7 AsyncButton
- `app/platform/(console)/settings/page.tsx`:6 CardBody
- `components/buyer/CartItems.tsx`:20 cartId、:23 setConflict
- `components/marketing/ContactForm.tsx`:5 Check
- `components/ui/Capability.tsx`:4 CapabilityState
- `config/navigation.ts`:6 Blocks

## 复验（清理后）
- `npx tsc --noEmit`：EXIT 0。
- `npx vitest run src/lib/w3/__tests__`：8 文件 82/82 通过。
- 真实浏览器 E2E（重建隔离 PG + API:3122 + Web:3057，重新 seed 合成数据后重跑）：**13/13 PASS，pageErrors=0**；console 仅 2×400（dashboard merchant/reports/overview，非 W3）。报告见 `evidence/e2e-run/report.json`。

## api.ts 稳定性声明（供 security-lead 增量同步 / KEY_HASH 44/44 复验）
- 文件：`apps/web/src/lib/w3/api.ts`
- **最终稳定 SHA256：`bf399df3568aa078d04ff2365663d2e2001bb4db361624914a26b37f1a1624e1`**（28110 字节）。此前 23:27 版 sha aabd90cd… 因本次 lint 删除 SiteDoc 未用导入而变更；这是最终版本，#10 收口后不再修改。
- `exportTemplate(websiteId)`：
  - operationId：`exporttemplate_website_websiteid_template_export`（`api-endpoints.ts` 契约定义，路径 `GET /website/:websiteId/template/export`）；
  - 权限：后端 `WebsiteController` 类级 `@UseGuards(SessionGuard)`，tenant/user 仅从 `req.auth` 推导；service `exportTemplate` 用 `withTenant(...RLS)` 校验站点归属，越权返回 404；前端 websiteId 走 URL、不传 tenantId；
  - 错误处理：非 2xx 原样返回 ApiFail（code/message/request_id/retryable）；2xx 但 data 非对象返回 `TEMPLATE_EXPORT_INVALID`（保留 request_id）；UI 展示 `code · request_id`，busy/disabled 防重复；
  - 验证证据：单测 2 项（真实路径 `/website/site_9/template/export`、服务端数据原样返回、坏响应 fail-closed）——`phase30-template-center.test.ts` 6/6；E2E step 13 以真实会话 GET export → 200（version=1/pages=1）。

## 最终改动文件 SHA256（#10 收口）
```
bf399df3568aa078d04ff2365663d2e2001bb4db361624914a26b37f1a1624e1  apps/web/src/lib/w3/api.ts
6fe2a446e3121e3557767af9f59daa0efc9ce14c8b21c64b9954a6951d472feb  apps/web/src/lib/w3/render.tsx
5d07d73c25739452292456e2f214bd2468492be1c9f46d45aa3ca2b54ee33d8a  apps/web/src/lib/w3/session.ts
da1ebf51c01d3f5be2c51631e208e50c01f59c8c66540884542945981373d1d5  apps/web/src/lib/w3/validate.ts
9eb1962eea60779e23a0a51d56f4ac5765a6aba7822c133a88630d52c0d7f9de  apps/web/src/components/w3/LeftPanels.tsx
c9a78f81885bb0c4149b926e070714ab18f20b92d1cf289eedc26087e013afd7  apps/web/src/components/w3/TabOrderAudit.tsx
1d45f5b0d4246a3335c7c874d75df6a711bfb005e61c008ab70c5f0eb20cf81d  apps/web/src/app/dashboard/website/templates/page.tsx
edf655bbc7143f7ae04972148c935ea993cf96a02e4af670224fff33dac6b42b  apps/web/src/lib/w3/__tests__/phase30-template-center.test.ts
7ef02d82dd3f71e506825febbcc534fa50944d2346be5ea1814bbf2d0226f157  apps/web/src/lib/w3/__tests__/phase30-release-preview.test.ts
```
