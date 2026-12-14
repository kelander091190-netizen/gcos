# Cart 约束与索引报告

- 证据：`DB_RAW_STRUCTURE_RESULTS_V3.json` Q04/Q05/Q12/Q13/Q16
- 历史对照：`C_STEP_16_RESULT.json`、`C_POST_CART_OBJECTS.stdout.txt`

## 1. 约束

[VERIFIED] 当前 public.cart 与 public.cart_item 共 22 个约束；`C_STEP_16_RESULT.json` 登记 22 个名称，当前集合与历史名称集合一致：True。

[VERIFIED] 当前约束定义与 `C_POST_CART_OBJECTS.stdout.txt` 的 22 条定义逐键逐字一致：True。

| 对象 | 类型 | 当前定义 | validated | deferrable | deferred | 历史定义一致 | 结论 |
|---|---|---|---|---|---|---|---|
| cart.cart_id_store_tenant_uq | u | UNIQUE (id, store_id, tenant_id) | True | False | False | True | VERIFIED |
| cart.cart_id_tenant_uq | u | UNIQUE (id, tenant_id) | True | False | False | True | VERIFIED |
| cart.cart_pkey | p | PRIMARY KEY (id) | True | False | False | True | VERIFIED |
| cart.cart_quote_tenant_fk | f | FOREIGN KEY (quote_id, tenant_id) REFERENCES quote(id, tenant_id) | True | False | False | True | VERIFIED |
| cart.cart_status_check | c | CHECK ((status = ANY (ARRAY['active'::text, 'checked_out'::text, 'cancelled'::text]))) | True | False | False | True | VERIFIED |
| cart.cart_store_tenant_fk | f | FOREIGN KEY (store_id, tenant_id) REFERENCES store(id, tenant_id) | True | False | False | True | VERIFIED |
| cart.cart_tenant_id_fkey | f | FOREIGN KEY (tenant_id) REFERENCES tenant(id) | True | False | False | True | VERIFIED |
| cart.cart_version_check | c | CHECK (((version > 0) AND (version <= '9007199254740991'::bigint))) | True | False | False | True | VERIFIED |
| cart_item.cart_item_cart_product_tenant_uq | u | UNIQUE (cart_id, product_id, tenant_id) | True | False | False | True | VERIFIED |
| cart_item.cart_item_cart_product_uq | u | UNIQUE (cart_id, product_id) | True | False | False | True | VERIFIED |
| cart_item.cart_item_cart_store_tenant_fk | f | FOREIGN KEY (cart_id, store_id, tenant_id) REFERENCES cart(id, store_id, tenant_id) | True | False | False | True | VERIFIED |
| cart_item.cart_item_cart_tenant_fk | f | FOREIGN KEY (cart_id, tenant_id) REFERENCES cart(id, tenant_id) | True | False | False | True | VERIFIED |
| cart_item.cart_item_id_tenant_uq | u | UNIQUE (id, tenant_id) | True | False | False | True | VERIFIED |
| cart_item.cart_item_pkey | p | PRIMARY KEY (id) | True | False | False | True | VERIFIED |
| cart_item.cart_item_pricing_currency_check | c | CHECK ((pricing_currency ~ '^[A-Z]{3}$'::text)) | True | False | False | True | VERIFIED |
| cart_item.cart_item_product_store_tenant_fk | f | FOREIGN KEY (product_id, store_id, tenant_id) REFERENCES product(id, store_id, tenant_id) | True | False | False | True | VERIFIED |
| cart_item.cart_item_product_tenant_fk | f | FOREIGN KEY (product_id, tenant_id) REFERENCES product(id, tenant_id) | True | False | False | True | VERIFIED |
| cart_item.cart_item_quantity_check | c | CHECK (((quantity >= 1) AND (quantity <= 99))) | True | False | False | True | VERIFIED |
| cart_item.cart_item_store_tenant_fk | f | FOREIGN KEY (store_id, tenant_id) REFERENCES store(id, tenant_id) | True | False | False | True | VERIFIED |
| cart_item.cart_item_tenant_id_fkey | f | FOREIGN KEY (tenant_id) REFERENCES tenant(id) | True | False | False | True | VERIFIED |
| cart_item.cart_item_unit_amount_minor_check | c | CHECK (((unit_amount_minor >= 0) AND (unit_amount_minor <= '9007199254740991'::bigint))) | True | False | False | True | VERIFIED |
| cart_item.cart_item_version_check | c | CHECK (((version > 0) AND (version <= '9007199254740991'::bigint))) | True | False | False | True | VERIFIED |

[VERIFIED] 当前外键约束数 9，与 `C_POST_CART_OBJECTS.stdout.txt` 的 `fk_count=9` 一致。

## 2. 索引

[VERIFIED] `C_STEP_16_RESULT.json` 的三个关键索引（cart_active_buyer_uq、cart_item_cart_idx、cart_lookup_idx）当前均存在：True。

[VERIFIED] 当前 cart/cart_item 索引 10 个，加上 0014a 的 `public.product_id_store_tenant_uq` 共 11 个；与历史索引名称集合一致：True。

| 表 | 索引 | unique | primary | valid | ready | 定义 | 结论 |
|---|---|---|---|---|---|---|---|
| cart | cart_active_buyer_uq | True | False | True | True | CREATE UNIQUE INDEX cart_active_buyer_uq ON public.cart USING btree (tenant_id, store_id, buyer_ref) WHERE (status = 'active'::text) | VERIFIED |
| cart | cart_id_store_tenant_uq | True | False | True | True | CREATE UNIQUE INDEX cart_id_store_tenant_uq ON public.cart USING btree (id, store_id, tenant_id) | VERIFIED |
| cart | cart_id_tenant_uq | True | False | True | True | CREATE UNIQUE INDEX cart_id_tenant_uq ON public.cart USING btree (id, tenant_id) | VERIFIED |
| cart | cart_lookup_idx | False | False | True | True | CREATE INDEX cart_lookup_idx ON public.cart USING btree (tenant_id, id) | VERIFIED |
| cart | cart_pkey | True | True | True | True | CREATE UNIQUE INDEX cart_pkey ON public.cart USING btree (id) | VERIFIED |
| cart_item | cart_item_cart_idx | False | False | True | True | CREATE INDEX cart_item_cart_idx ON public.cart_item USING btree (tenant_id, cart_id) | VERIFIED |
| cart_item | cart_item_cart_product_tenant_uq | True | False | True | True | CREATE UNIQUE INDEX cart_item_cart_product_tenant_uq ON public.cart_item USING btree (cart_id, product_id, tenant_id) | VERIFIED |
| cart_item | cart_item_cart_product_uq | True | False | True | True | CREATE UNIQUE INDEX cart_item_cart_product_uq ON public.cart_item USING btree (cart_id, product_id) | VERIFIED |
| cart_item | cart_item_id_tenant_uq | True | False | True | True | CREATE UNIQUE INDEX cart_item_id_tenant_uq ON public.cart_item USING btree (id, tenant_id) | VERIFIED |
| cart_item | cart_item_pkey | True | True | True | True | CREATE UNIQUE INDEX cart_item_pkey ON public.cart_item USING btree (id) | VERIFIED |
| product | product_id_store_tenant_uq | True | False | True | True | CREATE UNIQUE INDEX product_id_store_tenant_uq ON public.product USING btree (id, store_id, tenant_id) | VERIFIED |

[VERIFIED] `cart_active_buyer_uq` 仍为 partial unique index，谓词 `status='active'::text`，与 0014 SQL 的“每租户/店铺/买家仅一个 active cart”约束一致。

[VERIFIED] `product_id_store_tenant_uq` 当前为 validated、非 deferrable 的 UNIQUE (id, store_id, tenant_id)，其 backing index 定义与 0014a 目标一致。

## 3. catalog 计数

| 项目 | 当前 | C_STEP_16/17 历史 | 结论 |
|---|---:|---:|---|
| table_count | 33 | 33 | VERIFIED |
| index_count | 103 | 103 | VERIFIED |
| constraint_count | 191 | 191 | VERIFIED |
| function_count | 33 | 33 | VERIFIED |
| trigger_count | 9 | 9 | VERIFIED |
| rls_table_count | 21 | 21 | VERIFIED |
| policy_count | 21 | 21 | VERIFIED |

