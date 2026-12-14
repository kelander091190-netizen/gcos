# GCOS-PHASE4-PUBLIC-CATALOG-DEFENSE-IN-DEPTH-ACCEPTANCE-001

任务：`GCOS-PHASE4-INTERNAL-P0-READINESS-CLOSURE-IMPLEMENTATION-001` / P0-C  
状态：**PASS**  
证据：
- `docs/internal-platform-completion/phase4-runtime/P0_C_PUBLIC_CATALOG_PG16_EVIDENCE.json`
- `docs/internal-platform-completion/phase4-runtime/P0_C_BROWSER_E2E_RESULTS.json`
- `apps/api/src/order/public-catalog-category-filter.test.ts`

## 1. 变更内容

在 `apps/api/src/order/order.service.ts` 中为公开列表和详情查询统一加入类别策略 JOIN：

```ts
const PUBLIC_CATEGORY_JOIN =
  `JOIN product_category_policy pcp
     ON pcp.category_code = lower(trim(product.category))
    AND pcp.status IN ('allowed', 'restricted')`;
```

`listPublicProducts()` 与 `getPublicProduct()` 均使用该 JOIN。语义：

- `allowed`：公开展示。
- `restricted`：保留既有可见与可交易行为，本阶段未改变产品政策。
- `prohibited`、`review_required`、未知类别、缺失/空白类别：公开列表和详情均不可见。
- `product_category_policy` 表缺失或不可读：查询失败关闭，不默认放行。

## 2. 单元测试

`public-catalog-category-filter.test.ts` 共 4/4 PASS：

1. 列表仅暴露 allowed/restricted。
2. 详情保留 restricted 可见性。
3. prohibited/review_required/unknown/missing 详情隐藏。
4. 列表与详情查询均使用 fail-closed 类别策略 JOIN。

`pnpm typecheck`、`pnpm lint`、`pnpm build` 均 EXIT 0。

## 3. 隔离 PG16 运行态

目标库：`gcos_phase4_p0_c_catalog_pg16_rt_001`  
fail-closed 克隆：`gcos_phase4_p0_c_failclosed_pg16_rt_001`  
结果：PASS，11 steps。

| 场景 | 结果 |
|---|---|
| allowed 商品公开详情 | 1，可见 |
| restricted 商品公开详情 | 1，可见（既有行为保留） |
| prohibited 商品公开详情 | 0，隐藏 |
| review_required 商品公开详情 | 0，隐藏 |
| unknown 类别商品公开详情 | 0，隐藏 |
| 缺失类别商品公开详情 | 0，隐藏 |
| 策略表存在时公开列表 | 受控 allowed/restricted 出现，异常类别不出现 |
| 删除策略表后公开列表 | 非零失败：`relation "product_category_policy" does not exist` |

## 4. HTTP 与浏览器 E2E

使用真实 Edge + `playwright-core` + Web + API + PG16。

HTTP 状态：

- 公开店铺页：200。
- 商品列表：200。
- restricted 详情：200。
- prohibited / review_required / unknown / missing 详情：均为 404。

浏览器结果 6/6 PASS：

- 公开店铺渲染 allowed/restricted，异常类别无泄漏。
- restricted 详情仍可见。
- 四类异常详情均隐藏。

## 5. 边界与限制

- 未改变 ONB-004 发布闸门与 Quote 前置闸门。
- 未自行裁决 restricted 存量交易政策。
- 未启用缓存绕过路径；公开查询当前无额外类别缓存层，列表/详情均走同一 SQL。
- 浏览器 E2E 使用隔离测试环境，不代表生产验证。
- `playwright-core` 新增为 devDependency，仅用于测试驱动。

结论：**P0-C 纵深防御闭环 PASS；restricted 政策仍待创始人裁决**。
