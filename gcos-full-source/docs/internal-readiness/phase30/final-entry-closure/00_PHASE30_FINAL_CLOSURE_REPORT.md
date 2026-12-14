# Phase30 最终关闭报告 — 商业入口与商品区块真实性补正

任务：`GCOS-PHASE30-CLOSE-AND-PHASE31-MERCHANT-PLATFORM-COMPLETE-001` 第一部分  
E2E runId：`20261212212715162`  
结论时间：2026-12-13 05:42（GMT+8）

## 1. 结论

`PHASE30_FINAL_RESULT = PASS`

这是**工程与内部验收 PASS**，不是商业发布授权。`COMMERCIAL_READINESS = NOT_READY`。

通过门槛逐项核验：

| 门槛 | 结果 | 证据 |
|---|---|---|
| 三个入口在不改写原始 href/target/rel/参数的前提下完成真实行为验证 | PASS | `E2E_RESULTS.json#27`：`domMutationApplied=false`，原始 `href=/mock-checkout?scenario=forbidden`、`target=""`、`rel=""`；真实 GET 请求被 CDP 捕获 |
| 403 有真实权限依据 | PASS | `real_403_permission_basis`：真实 HTTP 403、`MFA_STEP_UP_REQUIRED`、request_id `583700c3-…`，由服务端 step-up guard 产生，非响应注入 |
| API 引用校验与渲染器降级分开记录 | PASS | 新增 38 项 Vitest，A 组 7 项只测投影映射，B/C 组只测 DOM 降级 |
| 交互矩阵 / E2E 脚本 / 原始结果 / 报告一致 | PASS | 25 行矩阵全部 PASS；脚本、结果、截图 Manifest 均为同一 runId |
| 失败现场保留 | PASS | `evidence/e2e-run-duplicate-screenshot-failure/`、`evidence/e2e-run-screenshot-timeout-failure/` |
| 必要回归通过 | PASS | API 1054 passed / 196 skipped / 0 failed；Web 83 passed / 0 failed；typecheck、lint、build、Manifest 全 PASS |
| 源码、报告、证据一致 | PASS | 见 `01_SOURCE_CHANGE_MANIFEST.md` 与 `02_EVIDENCE_INDEX.md` |

## 2. 本轮真实修复（不是测试侧绕开）

### 2.1 后端商品数据整段丢失

- `apps/web/src/lib/w3/api.ts` 的 `getPublicWebsite()` 曾把服务端返回的 `products`、`image_ids` 全部丢弃。
- 公开站因此把真实商品渲染成空壳，却仍把 `productSource` 标成 `live`。
- 现在：解析并保留 `products` / `imageIds`；字段缺失（undefined）与空数组（[]）严格区分，前者标记 `productSource="unavailable"`。

### 2.2 productHref 全仓零注入

- `RenderContext.productHref` 此前只有定义没有调用方，商品卡永远不可点。
- 现在：新增 `commerceEntryHref(storeSlug)`，公开站 `PublicSiteView` 与编辑器预览 `PreviewOverlay` 共用同一函数，生成唯一的真实路由 `/checkout/{storeSlug}/{productId}`。
- 服务端 `GET /website/` 增加 `store_slug`（仅当店铺 `is_public=true`），使预览与公开站指向同一路径；没有公开店铺时入口禁用。

### 2.3 三个入口

- `button` 现在读取并白名单化作者配置的 `target` / `rel`；合法值原样输出，不合法整串拒绝回落默认。
- registry 两端（服务端权威与 web 镜像）同步增加 `target` / `rel` 可配置字段。
- `purchase_button` / `checkout_entry`：
  - 作者填写的 href **原样输出**，不追加 productId / storeSlug；
  - 未填写或仍是旧默认值 `/checkout`（Web 端不存在的路由）时，改用站点上下文生成的真实结算入口；
  - 新增“商品未解析”门禁，商品下架 / 跨店 / 不存在时按钮禁用，不再把访客送进 404。
- registry 默认值 `/checkout` 改为 `""`；渲染器只对这一个历史字面量做兼容处理，并在源码注释中明确声明。

### 2.4 八个商品类 Block

- `product_detail` 不再使用 `ImageSlot fileId={undefined}`，改为使用服务端商品主图；主图必须在服务端 `imageIds` 白名单内。
- list 布局补上 `<a>`、缺图文案与状态角标。
- `resolveProducts()` 返回 `{products, dropped, invalid}`，部分失效在编辑态明确提示数量，公开态 fail-closed 静默丢弃。
- registry 声明却长期被忽略的 `count` / `title` / `category` 现在真正生效。
- `formatMoney()` 只做最小单位换算与排版，按 Intl 币种小数位处理（JPY=0、USD=2），不计算任何费率税费；非法输入返回 undefined，显示“价格待商品系统返回”。

### 2.5 结算页静态假商品

- `/checkout/[slug]/[productId]` 删除硬编码 4 条商品 MAP。
- 商品信息唯一来源改为 `GET /public/stores/:slug/products/:id`；取不到就显示真实错误码与 request_id。
- `CheckoutForm` 提交前只展示商品系统给出的商品金额；平台费与应付总额必须等服务端 `POST /buyer/carts/prepare` 返回后才显示，前端不做任何相加。

### 2.6 E2E harness 不再改写 DOM

- 删除 `finalMockClick()` 中的 `removeAttribute('target')` / `removeAttribute('rel')` / `setAttribute('href', …)`。
- scenario 改由作者在草稿里配置的 query string 表达；harness 只读 DOM。
- 注入 403 的断言改名为 `mock_403_response_handling`，并显式标注 `permissionBasis: RESPONSE_INJECTION_ONLY_NOT_A_PERMISSION_ASSERTION`；权限通过另由真实 step-up guard 断言提供。
- 商品类 Block 的 `anchors===0 记为 PASS` 错误断言已反转为“指向真实 `/checkout/{storeSlug}/{productId}`”。

## 3. 测试与回归

| 项目 | 结果 |
|---|---|
| API Vitest | 143 files passed、17 skipped；1054 passed / 196 skipped / 0 failed |
| Web Vitest | 9 files passed；83 passed / 0 failed（其中新增专项 38 passed） |
| API / Web typecheck | PASS |
| API lint | PASS（0 error） |
| Web lint | 0 error、40 warning（全部为既有未使用变量告警） |
| Web production build | PASS（隔离输出目录 `.next-p30-entry-20261213`） |
| 浏览器 E2E | 32/32 PASS、0 FAIL、0 BLOCKED、console error 0、网络响应 2023 |
| 步骤 27 专项断言 | 91/91 PASS |
| 最终交互矩阵 | 25/25 PASS |
| 截图 / 证据 Manifest | 45/45 localMatch、duplicatePaths 0、duplicateHashes 0、status PASS |
| 冻结文件哈希 | session.guard `ae4ce7cd…`、platform.guard `1f2cf6c2…`、PAY-SM `b2eb4b06…`、0043 `fec919d2…` 全部未变 |

`pnpm format:check` 在仓库基线即报 2937 个文件不合规（含大量未修改文件），本轮只对本次变更的 15 个文件执行了 Prettier，未对全仓做批量改写。这是既有的格式债，不作为本轮 PASS 依据，也不隐瞒。

## 4. 已知保留项（未升级为 PASS）

- 0030/0032/0035 等 Migration 中部分 ops 表未启用 RLS；本轮未修改 Migration。
- 0043/0044/0046 未授权执行；隔离库缺 `merchant_entity_binding` 等表。
- `OPS_PERSISTENCE_MODE` 等运行模式仍默认 memory。
- MinIO / ClamAV / BullMQ 缺镜像，未做真实外部依赖验证。
- 本轮未执行生产部署、真实 Provider、真实资金、真实支付/退款/结算、真实身份或 KYC/KYB。

## 5. 下一步

按任务书，Phase30 PASS 后才能进入 Phase31。Phase31 的状态与结论见 `docs/internal-readiness/phase31/`（若该目录不存在，则说明本轮尚未进入 Phase31，不得据本报告推定 Phase31 已完成）。
