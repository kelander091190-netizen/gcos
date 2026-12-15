# 06 修改文件清单与原因（交付①）

- 任务：`GCOS-PHASE-E-AUDIT-REMEDIATION-AND-CLOSURE`
- 基线：远端 `delivery/full-source-20261214` HEAD `44cbb566f8ed6ceab5faa504637c022e5deb584e`
- 对比源：整改前定向快照 `E:\GCOS_PRE_REMEDIATION_SNAPSHOT_20261215\SNAPSHOT_MANIFEST.json`（882 文件，`createdAt 2026-12-15T20:20:28+0800`）
- Python 逐个 SHA-256 对比结果（2026-12-15 20:59）：**SAME 857 / MODIFIED 24 / DELETED 1 / NEW 3**（不含 `docs/internal-readiness/phase-e-audit-remediation/` 新建文档与证据目录）
- 合计：**源码/脚本改动 28 个路径 = 修改 24 + 删除 1 + 新增 3**；另有本任务文档目录 `docs/internal-readiness/phase-e-audit-remediation/`（本目录：7 份文档 + `evidence/` 41 个文件 = 37 个 QA 证据 + 3 个备份日志 + `ev_INDEX.md`；另加回填提交对 `07`、`14`、`01`、`ev_INDEX.md` 的更新）以及对 `docs/internal-readiness/post-delivery-audit-remediation/14_FINAL_DELIVERY_REPORT.md` 的追加章节
- **未改**：`infrastructure/db/**`（0 文件，57 UP 迁移 + digest `e288d18a…54f16` 不变）、`apps/api/src/auth/session.guard.ts`、`apps/api/src/platform/platform.guard.ts`、`packages/contracts/src/payment-state-machine.ts`、`ISO_4217_EXPONENTS` 164 条数据、`presentMoney`/`minorToDecimalString`/`decimalStringToMinor`、`amountMinor` 合同、`MFA_ENFORCEMENT_MODE`

## 1. 后端（P1 币种校验）— 修改 5 + 新增 2

| # | 文件 | 字节 旧→新 | SHA-256 前 16 位（新） | 原因 |
|---|---|---:|---|---|
| 1 | `packages/shared/src/money.ts` | 11,564 → 11,853 | `c86e942927cc74a6` | 新增唯一合法性判断 `isSupportedCurrency(currency)`（`typeof string` + `^[A-Z]{3}$` + `hasOwnProperty(ISO_4217_EXPONENTS)`）；`currencyExponent` 复用它；`assertMoney` 在安全整数检查后追加受支持币种校验（否则抛 `currency must be a supported ISO-4217 currency code`）。`ISO_4217_EXPONENTS` 与 `presentMoney`/进制换算未动 |
| 2 | `packages/shared/src/money.test.ts` | 10,916 → 13,557 | `e44b54bcc5653266` | 26→31 用例：`isSupportedCurrency` 正反例、`assertMoney`/`addMinor` 对 ABC/BTC 抛错、TWD/NZD/THB/INR/AED/SEK/BRL/ZAR 往返、BTC 仍为 `CURRENCY_UNSUPPORTED` |
| 3 | `apps/api/src/common/validators/is-supported-currency.validator.ts` | 新增 1,335 | `cf05804ddba287dc` | class-validator 自定义装饰器 `IsSupportedCurrency()`（`registerDecorator`，`validate` 直接调 `@gcos/shared` 的 `isSupportedCurrency`，默认消息 `${property} must be a supported ISO-4217 currency code`）——API 侧唯一校验入口，禁止再写裸正则 |
| 4 | `apps/api/src/product/product.dto.ts` | 2,740 → 2,958 | `0d7059d41ce166c3` | `CreateProductDto.pricingCurrency` 由 `@Matches(/^[A-Z]{3}$/)` 改为 `@IsString() @IsSupportedCurrency()`；`UpdateProductDto.pricingCurrency` 由 `@IsOptional()` 改为 `@ValidateIf((_o,v)=>v!==undefined)` + `@IsString() @IsSupportedCurrency()`，使显式 `null` 也被拒绝；删除 `CURRENCY_RE`/`Matches` 导入 |
| 5 | `apps/api/src/product/product.service.ts` | 11,237 → 11,283 | `b08399a92204a85d` | 服务端写侧兜底：`assertMoney` 币种分支由裸正则改为 `isSupportedCurrency(currency)`，失败 → `PRODUCT_INVALID_MONEY` 400（`pricingCurrency must be a supported ISO-4217 currency code`）；覆盖 create(:123)、update(:196)、assertPublishable(:233) 三调用点 |
| 6 | `apps/api/src/product/product-currency.dto.test.ts` | 新增 8,064（209 行） | `24b02478e2a9f1c4` | 新增 11 用例：Create DTO 3、Update DTO 3、`ProductService.assertMoney` 写侧 2（create 取连接前拒；update 租户读取后拒且未 UPDATE、已 ROLLBACK+release）、Refund `MoneyDto.currency` 3（含嵌套 `amount.currency:'ABC'`） |
| 7 | `apps/api/src/product/product.service.test.ts` | 7,664 → 10,193 | `3108f4bfa4458627` | 新增门控集成用例 `P1: rejects non-ISO currencies on create/update and keeps the stored money intact`（:132-204）：ABC/XXX 创建拒；USD 1999→`$19.99`；update→ABC 拒且读回不变；JPY 500→`¥500`；KWD 1234→`KWD 1.234`；update→JPY+500 成功。6→7 用例 |
| 8 | `apps/api/src/refund/refund.dto.ts` | 1,864 → 1,977 | `02c73ece0d514a5f` | 其他可写入币种入口旁路排查：`MoneyDto.currency` 的 `@Matches(/^[A-Z]{3}$/)` 改为 `@IsString() @IsSupportedCurrency({ message: 'currency must be a supported ISO-4217 currency code' })` |
| 9 | `apps/api/src/unified/fee-simulation.controller.ts` | 3,017 → 3,100 | `4a3664841a12484e` | 其他可写入币种入口旁路排查：`SimulateFeeDto.currency` 由 `@Matches` 改为 `@IsString() @IsSupportedCurrency()`；删除 `Matches` 导入 |

> P1-2 FeeSnapshot 租户链经核实**无缺陷**，未改任何源码（证据见 `03_FEE_SNAPSHOT_TENANT_CHAIN.md`）。

## 2. 前端 — 修改 17 + 删除 1

| # | 文件 | 字节 旧→新 | SHA-256 前 16 位（新） | 原因 |
|---|---|---:|---|---|
| 10 | `apps/web/src/app/(buyer)/support/tickets/page.tsx` | 2,405 → 2,690 | `e852ebac5f8b6d23` | ④① 删除 `TICKETS` 静态示例工单，改为 `NOT_IMPLEMENTED` + 「工单列表未接入真实数据源 · 当前不显示任何工单记录/示例工单」；保留新建工单入口 |
| 11 | `apps/web/src/app/(buyer)/support/new/page.tsx` | 7,735 → 7,934 | `fc8e314c829f3b7c` | ④① 文案与真实接口对齐（已提交到服务端 `POST /buyer/ops/tickets`；列表查询未接入）；链接 `/s/koto`→`/` |
| 12 | `apps/web/src/components/layout/ConsoleShell.tsx` | 12,706 → 13,710 | `b1e5f2cb977bfe91` | ④② 商户副标题改为「商户工作台」；头像区改 `UserRound` + `useApiDetail(auth_me_get)` 的 `merchant_name` +「服务端认证」/回退「当前会话」——不再显示静态示例身份 |
| 13 | `apps/web/src/app/dashboard/settings/page.tsx` | 7,299 → 8,776 | `bc43b0cd86d9634d` | ④② 改客户端组件接 `useApiDetail(merchant_profile_get)`；当前商户卡片显示真实 `display_name/contact_email/tenant_id` 三态；子域状态改「以子页为准」；保留 INTERNAL_SIM / SECURITY 必选 / NOT_LIVE 与 cap |
| 14 | `apps/web/src/app/dashboard/website/page.tsx` | 4,104 → 6,616 | `5e8266f6472d66c9` | ④② 改客户端组件接 `listSites()`（`GET /website/`）四态；删除「Studio Koto 官方站 / studio-koto.gcos.shop · 已发布」 |
| 15 | `apps/web/src/lib/admin-pages.ts` | 10,271 → 10,295 | `f1fb97977136f134` | ④② 展示示例身份中性化（Studio Koto→示例商户、`*.gcos.shop`→`example.invalid`、T-1042→示例租户、`*@studio.com`→`@example.invalid`） |
| 16 | `apps/web/src/lib/console-pages.ts` | 12,120 → 12,184 | `cbfc6170cd1ab09c` | ④② 同上（`TK-####`→示例工单-N 等）；其余示例行（ORD-88213 等）未动、仅披露 |
| 17 | `apps/web/src/lib/merchant-pages.ts` | 2,551 → 2,572 | `c541daf75a5edc19` | ④② 同上 |
| 18 | `apps/web/src/lib/mock-data.ts` | 6,633 → 6,658 | `224507fb67a2841b` | ④② 同上 |
| 19 | `apps/web/src/lib/w3/demo.ts` | 9,357 → 9,344 | `6029abbb679d9a0c` | ④② 展示文案改「示例品牌视觉模板包」「示例主理人」`hello@example.invalid`、phone `—`；保留机器 id `demo-site-studio-koto`(:17) 与 slug `studio-koto`(:19) |
| 20 | `apps/web/src/app/(marketing)/page.tsx` | 24,613 → 24,610 | `6645e66ef4c27381` | ④② `studio-koto.gcos.shop`→`your-brand.example`（:72） |
| 21 | `apps/web/src/components/marketing/AuthForm.tsx` | 7,484 → 7,488 | `4fb5a1d550be6ee8` | ④② 示例 placeholder 中性化（:92「你的品牌名」） |
| 22 | `apps/web/src/components/w3/EditorApp.tsx` | 15,727 → 15,730 | `2b9fd1b4c3a387ce` | ④② 示例文案中性化（:362,:373） |
| 23 | `apps/web/src/app/(buyer)/layout.tsx` | 3,352 → 3,340 | `0dfb2af8eb10a252` | ④② 页脚/链接 `/s/koto`→`/`（:18,:24） |
| 24 | `apps/web/src/app/(buyer)/cart/recover/page.tsx` | 8,360 → 8,354 | `2e1584a41207365a` | ④② 链接 `/s/koto`→`/`（:185） |
| 25 | `apps/web/src/app/dashboard/page.tsx` | 12,322 → 12,324 | `9094868c585f1c3a` | ④② 「Koto Studio」→「示例商户」（:67,:72） |
| 26 | `apps/web/src/app/dashboard/orders/page.tsx` | 9,387 → 9,398 | `d5b99269c5d4ad8d` | ④② 链接 `/s/koto`→`/dashboard/website`（:72） |
| 27 | `apps/web/src/components/buyer/CartItems.tsx` | **删除**（原 ~3.4 KB） | — | ④③ 死代码：全仓 0 引用；含 2 处前端 `toFixed(2)` 金额换算（原 :39、:89），删除后非测试金额点新增 0 |

## 3. 脚本 — 新增 1

| # | 文件 | 字节 | SHA-256 前 16 位 | 原因 |
|---|---|---:|---|---|
| 28 | `scripts/remediation_browser_verify.mjs` | 10,451 | `f5d3985fb7fdf5d4` | ④⑦ 真实浏览器 E2E 验证脚本（playwright-core + 本机 Edge headless）：店铺页/详情页真实商品名与 `KWD 1.234`、工单页 NOT_IMPLEMENTED 无假工单、首页无残留；18 断言 + 4 张全页 PNG；含 `stripNegativeNotices` 否定声明剥离 |

## 4. 文档 — 新增目录 + 追加章节

| 路径 | 说明 |
|---|---|
| `docs/internal-readiness/phase-e-audit-remediation/01_PRE_EXECUTION_PROTECTION.md` | 基线/分支/备份/定向快照/冻结哈希/禁止事项 |
| `…/02_CURRENCY_VALIDATION_REPORT.md` | 交付② 整改前后对比、客户端可写入口对照表、保留裸正则位置 |
| `…/03_FEE_SNAPSHOT_TENANT_CHAIN.md` | 交付③ 完整租户身份调用链（Controller 0 → Module → Service → Port → Adapter → withTenant → SessionGuard 对照）、攻击面、回滚/池复用、12 项测试对照、HTTP 探针 |
| `…/04_LEGACY_ITEM_HANDLING.md` | 交付⑧ 遗留 ①–⑧ 处理与未完成披露 |
| `…/05_TEST_AND_BUILD_EVIDENCE.md` | 交付⑥⑦ 测试/构建证据总表、门控对账、交付④ 新增/修改用例 |
| `…/06_CHANGED_FILES.md` | 本文（交付①） |
| `…/07_FINAL_STATUS.md` | 交付⑨⑩ 最终状态、缺口、新 commit SHA、复核入口 |
| `…/evidence/` | 37 个 QA 证据文件（含 `ev_pnpm_audit.log` 340 KB、4 张 PNG）+ `ev_backup.log`（第 3 次全量备份成功日志）+ `ev_backup_attempt1_failed.log` / `ev_backup_attempt2_failed.log`（前两次失败日志，保留）+ `ev_INDEX.md`（41 个文件） |
| `docs/internal-readiness/post-delivery-audit-remediation/14_FINAL_DELIVERY_REPORT.md` | 末尾追加「阶段 E 审计遗留整改」章节（交付⑩ 更新后的阶段 E 最终报告） |

## 5. 明确未改动的文件类别（边界声明）

| 类别 | 状态 |
|---|---|
| `infrastructure/db/**` 全部 119 个 `.sql` | 0 改动（digest `e288d18a…54f16` MATCH） |
| 冻结 3 文件（session.guard / platform.guard / payment-state-machine） | 0 改动（SHA-256 MATCH） |
| `packages/shared/src/money.ts` 的 `ISO_4217_EXPONENTS`（164 条）与 `presentMoney`/`minorToDecimalString`/`decimalStringToMinor` | 未改 |
| `apps/api/src/fees/**`（FeeSnapshot service/port/adapter/module） | 0 改动（核实无缺陷） |
| `apps/api/src/product/product.service.ts` 业务语义（状态机、发布门禁、跨租户 404） | 只改 `assertMoney` 币种分支 |
| MFA 配置、RLS 策略、环境默认值（`OPS_PERSISTENCE_MODE=memory` 等） | 未改 |
