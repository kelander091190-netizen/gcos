# 三个入口与商品区块的真实性核验

## 1. 三个入口：原始 DOM 不被改写

| 入口 | 原始 href / target / rel | 真实行为 | 判定 |
|---|---|---|---|
| `button` | 作者配置什么就输出什么；未配置时外链 `_blank` + `noopener noreferrer`，站内链接无属性 | 真实点击；href 不追加参数；非法 target/rel 整串拒绝 | PASS |
| `purchase_button` | `href=/mock-checkout?scenario=…`（作者写在草稿里的值） | harness 只读 DOM、`domMutationApplied=false`、`target=""`、`rel=""`，真实 GET 请求被 CDP 捕获 | PASS |
| `checkout_entry` | 同上 | 同上 | PASS |

结算页真实入口不是 `/mock-checkout`。正式功能路径为 `/checkout/{storeSlug}/{productId}`，
由 `commerceEntryHref()` 在公开站与预览中共用生成；`/mock-checkout` 只存在于 E2E 草稿，
用于捕获「点击 → 请求 → 响应处理」链路，harness 不改写它。

## 2. 403 的分类

| 类型 | 结果 | 权限依据 |
|---|---|---|
| 注入式 403（`mock_403_response_handling`） | 只证明收到 403 时不会误判成功 | **无**，明确标注 `RESPONSE_INJECTION_ONLY_NOT_A_PERMISSION_ASSERTION` |
| 真实 403（`real_403_permission_basis`） | HTTP 403、`MFA_STEP_UP_REQUIRED` | 商户会话调用 `POST /merchant/account-lifecycle/closure-request`，缺少高危操作 step-up 票据；服务端 `MfaEnforcementInterceptor` 拒绝 |

注入式检查不再被记为“权限通过”；权限通过只由真实 guard 断言支撑。

## 3. API 引用完整性 vs 渲染降级（严格分离）

### API 引用完整性（`phase30-commerce-integrity.test.ts` A 组）

- 服务端投影字段原样映射，不补全、不推断；
- 金额非法（null、负数、小数、NaN）→ 不给价格，绝不出现 `0.00` / `NaN`；
- 币种非法 → 不给价格；
- 商品主图不在服务端 `imageIds` 白名单 → 不渲染图片（fail-closed）；
- `formatMoney` 按 Intl 币种小数位处理（USD=2、JPY=0），不做费率/税费/折扣/汇率计算；
- `commerceEntryHref` 只在有 storeSlug 时生成，不猜路径。

### 渲染降级（同文件 B/C 组 + 浏览器步骤 27）

- 商品不存在：公开/预览静默隐藏，编辑态显示“尚未绑定真实商品 / 商品数据暂不可用”；
- 空数据数组：不崩溃、不生成假商品；
- 缺图：显示“无商品主图”，不产生空 `src`；
- 缺价：显示“价格待商品系统返回”，不产生错误价格；
- 停用商品：状态照服务端输出，不伪造“在售”；
- 部分失效：有效商品仍渲染，编辑态提示“2 个商品引用已失效”；
- `productHref=null`：商品卡与列表行都不生成链接；
- `product_detail`：使用服务端主图，不再恒显示“未选择图片”；
- `productHref` 存在：card / list 布局都指向真实结算路径。

## 4. 结算页不再使用静态商品

`/checkout/[slug]/[productId]` 删除了 4 条硬编码商品记录，商品唯一来源是
`GET /public/stores/:slug/products/:id`。提交前只展示商品金额；平台费与应付总额
必须等 `POST /buyer/carts/prepare` 返回服务端 Quote 后才显示。这消除了之前
“用静态价格冒充真实结算”的风险。
