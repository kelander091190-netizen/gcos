# P29 · W3 组件静态核查矩阵（C5）

> 性质：**静态源码核查**，不是运行时验收。本轮浏览器环境不可用（BLOCKED_EXTERNAL），
> 故「能插入/能保存/公开站渲染/空状态/交互死链」等运行时项一律 `NOT_RUN`，不得据本矩阵判定 PASS。

registry 提取组件类型数：54（任务书称 54，实际源码数以此为准）
renderer 显式 case 覆盖数：54

| # | type | 有字段定义 | 有默认值 | responsive | container | renderer case | 属性 kind |
|---|---|---|---|---|---|---|---|
| 1 | `container` | Y | Y | Y | Y | Y | align,color,select |
| 2 | `section` | Y | Y | Y | Y | Y | color,select,text |
| 3 | `grid` | Y | Y | Y | Y | Y | select |
| 4 | `columns` | Y | Y | Y | Y | Y | select |
| 5 | `spacer` | Y | Y | Y | N | Y | select |
| 6 | `divider` | Y | Y | Y | N | Y | select |
| 7 | `tabs` | Y | Y | Y | N | Y | items |
| 8 | `header` | Y | Y | N | N | Y | image,select,text,url |
| 9 | `footer` | Y | Y | Y | N | Y | align,links,textarea |
| 10 | `hero` | Y | Y | Y | N | Y | image,select,text,textarea,url |
| 11 | `text` | Y | Y | Y | N | Y | align,color,textarea |
| 12 | `heading` | Y | Y | Y | N | Y | align,text |
| 13 | `rich_text` | Y | Y | Y | N | Y | align,textarea |
| 14 | `image` | Y | Y | Y | N | Y | image,select,text |
| 15 | `image_gallery` | Y | Y | Y | N | Y | images,select |
| 16 | `video` | Y | Y | Y | N | Y | select,text,url |
| 17 | `icon` | Y | Y | Y | N | Y | align,text |
| 18 | `badge` | Y | Y | Y | N | Y | select,text |
| 19 | `quote` | Y | Y | Y | N | Y | text,textarea |
| 20 | `accordion` | Y | Y | Y | N | Y | items |
| 21 | `button` | Y | Y | Y | N | Y | align,select,text,url |
| 22 | `testimonials` | Y | Y | Y | N | Y | items |
| 23 | `announcement` | Y | Y | Y | N | Y | select,text,url |
| 24 | `announcement_banner` | Y | Y | Y | N | Y | select,text,url |
| 25 | `navbar` | Y | Y | Y | N | Y | image,links,select,text |
| 26 | `breadcrumb` | Y | Y | Y | N | Y | links |
| 27 | `menu` | Y | Y | Y | N | Y | links,select |
| 28 | `social_links` | Y | Y | Y | N | Y | links,select |
| 29 | `contact` | Y | Y | N | N | Y | links,text |
| 30 | `product_card` | Y | Y | Y | N | Y | product,select |
| 31 | `product_list` | Y | Y | Y | N | Y | products,select,text |
| 32 | `product_grid` | Y | Y | Y | N | Y | products,select,text |
| 33 | `product_detail` | Y | Y | Y | N | Y | product,select |
| 34 | `product_category` | Y | Y | Y | N | Y | products,select,text |
| 35 | `service_card` | Y | Y | Y | N | Y | product,select,text |
| 36 | `service_package` | Y | Y | Y | N | Y | products,select,text |
| 37 | `price_display` | Y | Y | Y | N | Y | product,select |
| 38 | `purchase_button` | Y | Y | Y | N | Y | product,text,url |
| 39 | `checkout_entry` | Y | Y | Y | N | Y | product,text,url |
| 40 | `order_information` | Y | Y | Y | N | Y | text,textarea |
| 41 | `service_list` | Y | Y | Y | N | Y | products,select,text |
| 42 | `pricing_table` | Y | Y | Y | N | Y | items |
| 43 | `portfolio_gallery` | Y | Y | Y | N | Y | images,select |
| 44 | `portfolio_grid` | Y | Y | Y | N | Y | images,select |
| 45 | `project_showcase` | Y | Y | Y | N | Y | images,text,textarea |
| 46 | `artwork_gallery` | Y | Y | Y | N | Y | images,select |
| 47 | `creator_profile` | Y | Y | Y | N | Y | image,text,textarea |
| 48 | `commission_information` | Y | Y | Y | N | Y | text,textarea,url |
| 49 | `service_introduction` | Y | Y | Y | N | Y | image,text,textarea |
| 50 | `feature_grid` | Y | Y | Y | N | Y | items,select,text |
| 51 | `call_to_action` | Y | Y | Y | N | Y | text,url |
| 52 | `faq` | Y | Y | Y | N | Y | items |
| 53 | `statistics` | Y | Y | Y | N | Y | items,text |
| 54 | `logo_wall` | Y | Y | Y | N | Y | images,text |

## 运行时验收项（全部 NOT_RUN）

以下项目需要真实浏览器 + API + PG16，本轮环境不可用，未执行：
- 能否插入 / 属性面板可编辑 / 保存 / 重新载入
- 公开站渲染 / 合理空状态 / 交互死链 / 错误默认值
- 响应式行为（三端）/ 自由定位 / 参考线 / 树范围选择

## 无显式 renderer case 的类型（需人工确认是否走通用 fallback）

无

## 源文件 SHA256

- `apps/web/src/lib/w3/registry.ts` — `b5846553dfbb3ebff53420efed1335b6ff8825f38bf06825398701c038e0f972`
- `apps/web/src/lib/w3/render.tsx` — `6ad2b4d4ada04bf604a4725e2c4aa12ce307778d69fef04048455b1f7fbdd222`
- `apps/web/src/components/w3/Inspector.tsx` — `ab5c86e6440e2cc4196127c8e49ec9530d9553b627caacfb1265b8d7fc7175ea`
