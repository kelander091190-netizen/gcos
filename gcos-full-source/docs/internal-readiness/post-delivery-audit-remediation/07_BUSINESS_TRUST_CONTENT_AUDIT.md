# 07_BUSINESS_TRUST_CONTENT_AUDIT.md

- 任务：`GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001`
- 范围：买家可见页面与组件中对"资质 / 持牌 / 时效 / 保障 / 交付 / 售后"等商业信任信息的表述，以及未接服务端的示例数据
- 判定标准：**只允许陈述本系统能够由服务端数据证明的事实**；无法由权威数据源证明的资质、持牌、时限、承诺一律删除，不做同义改写式的"软化保留"；确实需要说明边界时只写中性、可核验的规则说明。

---

## 1. 审计方法

1. 枚举买家可见路由：`apps/web/src/app/(buyer)/**`（15 个 `page.tsx`）+ `components/buyer/**` + `components/marketing/ContactForm.tsx`。
2. 关键词扫描：`持牌|24 小时|gcos.shop|Studio Koto|演示商品|安全支付|售后支持|即时交付|保证|审核通过|已认证`，以及扩展词 `保障|承诺|官方|认证|资质|备案|无理由|极速|秒发|100%|领先|银行|保险|担保|正规|授权|放心|靠谱|真实商户|已验证`。
3. 扩充扫描硬编码数组：买家目录下 `const X = [` 形式的数据源，逐个人工判定是否为未接服务端的示例数据。
4. 对命中逐条判定：`REMOVED`（已删）/ `NEUTRAL_RULE`（改为中性规则说明）/ `NOT_TRUST`（非信任内容，如"未授权下载"状态词）/ `RESIDUAL`（遗留，披露不掩盖）。

## 2. 整改前存在的未验证信任信息（审计项 4）

| 页面/组件 | 整改前典型表述 | 问题性质 | 整改后 |
|---|---|---|---|
| `(buyer)/s/[slug]/page.tsx` | 展示 `{slug}.gcos.shop` 作为店铺默认域名 | 前端拼接的虚假域名，不是服务端下发、也不保证可解析 | 删除 |
| 同上 | "支付由持牌服务商处理" | 无任何服务端/合同证据证明持牌主体 | 删除 |
| 同上 | "工作日 24 小时内响应" | 无 SLA 数据源 | 删除 |
| 同上 | "即时交付" / "售后支持" | 交付与售后以订单/商户条款为准，不能由店铺页默认承诺 | 删除 |
| `(buyer)/s/[slug]/products/[id]/page.tsx` | 整页硬编码 `ITEMS` 商品表、虚构店铺名 `Studio Koto`、退款/授权/支付承诺 | 假商品、假商户、假承诺，与后端完全脱节 | 整页重写为真实公开接口渲染，上述内容全部删除 |
| `(buyer)/pay/[orderNo]/page.tsx` + `components/buyer/PayPanel.tsx` | 硬编码 `amount="299.00"`、`productName="品牌视觉设计套件"` | 示例金额与示例商品名冒充订单信息 | 删除；缺失时显示"金额未展示" / "商品名称需凭订单访问凭据查询" |
| `(buyer)/layout.tsx`、`components/buyer/CheckoutForm.tsx`、`components/marketing/ContactForm.tsx` | 底部/表单旁的保障、时效、审核类表述（未验证） | 无数据源 | 删除或改为中性说明 |

## 3. 整改后的中性表述（保留，附理由）

| 位置 | 文案 | 判定 | 理由 |
|---|---|---|---|
| `(buyer)/s/[slug]/page.tsx:156` | "本页只展示服务端返回的商品与金额。交付方式、支付通道、售后与退款规则以订单页与商户公示的服务端条款为准，本页不作任何时效或资质承诺。" | NEUTRAL_RULE | 陈述的是"页面数据来源 + 规则适用位置 + 不作承诺"，没有对资质/时效/售后做任何正面断言，属于降低误导的边界说明 |
| `(buyer)/s/[slug]/products/[id]/page.tsx:74` | "商品封面与预览图需服务端文件授权后展示；当前未接入封面资源，故不显示任何示例图片。" | NEUTRAL_RULE | 如实说明当前不展示的原因，避免用占位图冒充真实商品图 |
| `(buyer)/s/[slug]/products/[id]/page.tsx:110` | "本页不作任何时效、资质或退款承诺。" | NEUTRAL_RULE | 同上，否定式边界说明 |
| `(buyer)/layout.tsx:67` | "店铺、商品与价格以服务端返回为准；本外壳不展示任何示例商品或示例价格。" | NEUTRAL_RULE | 说明数据来源，非商业承诺 |
| `(buyer)/order/[orderNo]/page.tsx:304/310` | "当前订单未满足下载条件（需已支付且交付授权有效）…下载链接为短时私有 URL，过期后需重新授权生成。" | NEUTRAL_RULE | 直接对应后端 `can_download`/`entitlement_status` 字段与服务端授权行为，可由服务端证明 |

## 4. 扫描结果（整改后实测）

### 4.1 主关键词集（买家可见范围）

命令：

```bash
grep -rn "持牌\|24 小时\|gcos\.shop\|Studio Koto\|演示商品\|安全支付\|售后支持\|即时交付\|保证\|审核通过\|已认证" \
  "apps/web/src/app/(buyer)" apps/web/src/components/buyer apps/web/src/components/marketing/ContactForm.tsx
```

结果：**0 匹配**（退出码 1，无输出）。

### 4.2 扩展关键词集

命令：

```bash
grep -rn "保障\|承诺\|官方\|认证\|资质\|备案\|无理由\|极速\|秒发\|100%\|领先\|持牌\|银行\|保险\|担保\|正规\|授权\|放心\|靠谱\|真实商户\|已验证\|保证" \
  "apps/web/src/app/(buyer)" apps/web/src/components/buyer apps/web/src/components/marketing/ContactForm.tsx
```

全部命中逐条判定（`NOT_TRUST` = 含词但非信任承诺；`NEUTRAL_RULE` 见 §3）：

| 文件:行 | 命中内容 | 判定 |
|---|---|---|
| `(buyer)/order/[orderNo]/page.tsx:8` | 注释："未支付/授权失效/文件不安全时由服务端拒绝，前端如实呈现，不伪造'安全/已完成'" | 代码注释，非展示文案 |
| `(buyer)/order/[orderNo]/page.tsx:287` | `order.can_download ? '可下载' : (order.entitlement_status ?? '未授权')` | NOT_TRUST（状态字段原值） |
| `(buyer)/order/[orderNo]/page.tsx:304` | 见 §3 | NEUTRAL_RULE |
| `(buyer)/order/[orderNo]/page.tsx:310` | 见 §3 | NEUTRAL_RULE |
| `(buyer)/s/[slug]/page.tsx:151` | 注释："中性说明：不承诺任何未经核验的交付/支付/售后时效" | 代码注释 |
| `(buyer)/s/[slug]/page.tsx:157` | 见 §3 | NEUTRAL_RULE |
| `(buyer)/s/[slug]/products/[id]/page.tsx:15` | 注释："之前此页是硬编码的本地示例商品表 + 虚构店铺名与未验证的商业承诺，已整体删除" | 代码注释 |
| `(buyer)/s/[slug]/products/[id]/page.tsx:74/110` | 见 §3 | NEUTRAL_RULE |
| `(buyer)/support/tickets/page.tsx:7` | `"请求重新发送授权文件"` | NOT_TRUST（示例工单文案，见 §5.1） |
| `components/buyer/CheckoutForm.tsx:156` | "订单凭证与下载授权将发送至此邮箱，请确保可正常接收。" | NOT_TRUST（对既有流程的事实说明） |
| `components/buyer/DisputeForm.tsx:15` | `"疑似未经授权的支付"` | NOT_TRUST（争议原因选项） |

结论：买家可见范围内**不存在**对资质、持牌、支付安全背书、响应/交付时效、售后保障的正面承诺。

## 5. 遗留项（如实披露，未删除、未伪造）

### 5.1 `app/(buyer)/support/tickets/page.tsx` 静态示例工单

- 内容：`const TICKETS = [TK-5521 / ORD-88213, TK-5490 / ORD-88190, TK-5477 / ORD-88102 …]`，页面底部明示"示例工单 · 完整工单状态机（分配、变更、备注）尚在验证中（UNVERIFIED）"。
- 判定：**RESIDUAL**。它是买家可见的示例数据，但不是信任背书，且页面已自我标注为示例；PRD 中工单状态机本身即未验证。本轮未接入真实工单接口（后端工单列表能力未确认可用，不伪造接口调用），列为遗留项并在 `13_PRD_TRACEABILITY_UPDATE.md` 保持对应条目为未验证/部分实现，不因本轮整改而上调。

### 5.2 `components/buyer/CartItems.tsx`（未被引用）

- 含 `示例购物车 · 未连接运行态接口` 文案与硬编码 `$`/`USD`/`/s/koto`/`.toFixed(2)`。
- 全仓 `grep -rn "CartItems" apps/web/src` 除定义文件外零引用，购物车页已使用真实接口；判为不可达死代码，本轮未删除，列为遗留清理项。

### 5.3 非买家可见区域（不在本轮范围，未擅改）

- 商户/平台后台与官网编辑器外壳中仍有示例商户身份字符串（`Studio Koto`、`koto.gcos.shop`、`T-1042` 等）以及 `DEMO_MODE` 示例行。它们对已登录商户/运营者可见，不构成对买家的信任误导；替换需要服务端权威租户资料接入，属后续项，本轮不以任何形式宣称已清除。
- 扫描命令与命中可在 `09_WEB_REGRESSION_REPORT.md` 的"残留审计"小节复核。

## 6. 结论

- 审计项 4（买家店铺/商品/支付页未验证信任信息）**已整改**：正面承诺与虚假域名/持牌表述删除，商品详情页不再有 mock 表，支付面板不再有伪造金额；
- 遗留 2 处买家可见示例/死代码（§5.1、§5.2）与后台示例身份（§5.3）已如实披露，不计入"已清除"；
- 未新增任何未经证实的营销或信任文案。
