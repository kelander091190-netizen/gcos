# AUTH_FUNCTION_REMEDIATION_PACKAGE（权限整改证据 + 0067 决策包）

- 任务：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001` 后续（基线 `b162f789`）
- 性质：**只读分析 + 决策材料**。未写 0067/0068 Migration、未改权威 Ledger、未执行 Phase B、未连生产、未做 Git。
- 实测环境：隔离 PG16 `gcos-phaseE-remediation-pg16`，库 `gcos_lead_0066b`（0001–0066 已应用，159 public 表、130 策略、`gcos_platform_app` 存在、GUC 平台策略 0、角色判据策略 39），`psql -U migadmin` trust，全部只读 SELECT。
- 证据 CSV（本目录）：
  - `NO_RLS_TABLE_CLASSIFICATION.csv`（35 行）
  - `DELETE_PRIVILEGE_REVIEW.csv`（19 行）
  - `SECURITY_DEFINER_MIGADMIN_AUDIT.csv`（16 行）
  - 上轮 `PLATFORM_FUNCTION_PRIVILEGE_AUDIT.csv`（44 行，14 个 0067 候选）

---

## 1. 结论摘要

| 问题 | 实测结论 |
|---|---|
| 无 RLS 的 35 个关系 | 分类完成：平台内部 17 / 全局配置 4 / 审计 3 / 公共字典 2 / 队列基础设施 2 / 买家个人 5 / 租户业务 2。**9 张含 `tenant_id` 但无 RLS**（见 §2），其中 `app_session`、`buyer_cart_access`、`ops_ticket`、`ops_idempotency_request`、`auth_security_event`、`public_store_index`、`public_website_index` 需收口；`quote_access`、`guest_order_trust_anchor` 为 definer-only，保持无 RLS |
| gcos_app 可 DELETE 19 张 | **6 张保留**（cart、cart_item、mfa_recovery_code、merchant_entity_binding、membership、website_theme——均有生产 DELETE 路径且为生命周期/会话数据），**13 张建议撤销 DELETE**（含 customer_order/order_item/fee_line 订单账本不可变事实、app_user/tenant 身份租户、file_object 等）；不搞一刀切 |
| migadmin-owned SECDEF 16 个 | **0 个动态 SQL**；11 个 0066 后仅平台角色可执行；**2 个仍可被 gcos_app 直接调用且无调用者校验**（`gcos_provider_account_tenant`、`gcos_user_primary_tenant_id`，返回 tenant_id，存在跨租户枚举风险）；3 个 owner-only 停用；`gcos_platform_report_aggregates` 的 `search_path=public`（非 pg_catalog 前置）需修正 |
| 0067 是否必要 | **终态必要**：14 个 token 自认证平台函数对 `gcos_platform_app` 无 EXECUTE，而平台池已在用（真实 42501 点 `reporting.service.ts:277`）。建议 **B（先零破坏 GRANT）→ A（后端切池后 REVOKE gcos_app）**，不建议长期停留 C（后端回退共享池） |

---

## 2. 35 张无 RLS 关系：租户相关风险要点（详见 CSV）

含 `tenant_id` 的 9 张（`gcos_app` 权限括号内为 S/I/U/D）：
| 表 | gcos_app | 风险 | 建议 |
|---|---|---|---|
| `app_session` | T/T/T/T | **高**：会话/token_hash 可被共享角色读改删，令牌定位无需租户上下文 | 优先 definer 化会话解析（按 token_hash）；撤销 gcos_app 直接 D/U；如加 RLS：`tenant_id = gcos_tenant_id() OR current_user='gcos_platform_app'::name`，但预认证路径必须走 definer |
| `buyer_cart_access` | T/T/T/F | 中高：cart_id→tenant_id/buyer_session_id 映射可被跨租户读改 | RLS：`tenant_id = gcos_tenant_id() AND buyer_session_id = current_setting('app.buyer_ref',true)` OR 平台角色 |
| `ops_ticket` | T/T/T/F | 中：`owner_scope/owner_id/tenant_id` 三分支无库级隔离 | 仿 `ops_dispute` 三分支策略（租户 / owner 自持 / 平台角色） |
| `ops_idempotency_request` | T/T/F/F | 中：幂等键+tenant_key 可被跨租户读 | `(tenant_id = gcos_tenant_id() OR tenant_key = gcos_tenant_id()) OR current_user='gcos_platform_app'` |
| `auth_security_event` | T/T/F/F | 中：安全事件含 tenant_id/user_id，append-only 但可跨租户读 | `tenant_id = gcos_tenant_id() OR (tenant_id IS NULL AND user_id=gcos_user_id()) OR 平台角色` |
| `public_store_index` / `public_website_index` | T/T/T/T / T/F/F/F | 中低：公开索引含 tenant_id；公开分支必须保留 | `is_public OR tenant_id=gcos_tenant_id() OR 平台角色`；前者撤销 gcos_app DELETE（派生数据） |
| `quote_access` / `guest_order_trust_anchor` | F/F/F/F | 低：definer-only，买家凭据解析依赖无 GUC 的受控函数 | **不启用 RLS**，维持 definer-only；若启用会破坏未认证买家 token 兑换 |

其余 26 张无 tenant_id：`platform_role`/`platform_session`/`platform_audit_log`/`financial_account`/`account_mapping_policy`/`fee_policy_*`/`settlement_report_batch` 等 gcos_app 无直接权限（definer-only 或管理函数路径）；`app_user`/`email_verification_token`/`password_reset_token`/`mfa_*`/`buyer_session`/`claim_token` 等按用户/digest/id 定位，风险主要在"共享角色 + 无调用者校验的函数"（见 §4），不是 RLS 缺失本身。

---

## 3. 19 张可 DELETE 表：逐表决策（详见 CSV）

- **保留 6 张**（均有生产 `DELETE FROM` 证据，不能一刀切）：
  - `cart_item` `apps/api/src/cart/cart.postgres.ts:368`、`cart`（仅 harness/测试，但购物车为临时数据）、`mfa_recovery_code` `auth/account-security.service.ts:428/477/789`、`merchant_entity_binding` `identity/postgres-merchant-entity-binding.ts:68`、`membership` `merchant/merchant-team.service.ts:658`、`website_theme` `website/website.service.ts:444`。
  - 共同要求：调用前服务端解析 tenant/actor，改走 definer 校验归属；`mfa_recovery_code` 必须按 enrollment 归属删除。
- **撤销 13 张**：`app_session`（会话失效用 `revoked_at` UPDATE，生产无 DELETE）、`app_user`/`tenant`/`product`/`store`/`merchant_profile`/`website`/`website_page`（有 `deleted_at`/状态，或仅测试 harness 删除）、`customer_order`/`order_item`/`fee_line`（**订单/账本不可变事实**，硬删破坏历史追溯）、`file_object`（文件元数据状态机，硬删走受控存储流程）、`public_store_index`（派生索引可重建，撤销写面）。
- 破坏历史追溯风险最高：`customer_order`、`order_item`、`fee_line`、`app_user`、`tenant`、`merchant_entity_binding`、`file_object`（CSV 中 `history_risk=高`）。

---

## 4. 16 个 migadmin-owned SECURITY DEFINER（详见 CSV）

- **共同点**：owner=`migadmin`（超级用户，绕过 RLS）；11 个 0066 后 `gcos_app=false, gcos_platform_app=true`（outbox v1/v2-claim、claim/mark/v3 全 family、file_scan_claim、platform_report_aggregates）；3 个 owner-only 停用入口（`complete_v2`、`fail_v2`、`replay(CHAR26)`）；`0` 个动态 SQL（无 `EXECUTE format`/拼接），均固定 `search_path`。
- **两个仍可由 gcos_app 直接调用、且无调用者校验**：
  1. `gcos_provider_account_tenant(p_provider_id text, p_provider_account_id text)`（owner=migadmin，`search_path=pg_catalog, public`，`STABLE`）：`SELECT tenant_id FROM provider_merchant_account WHERE provider_id=$1 AND provider_account_id=$2`，仅 NULL 校验 → 任意 provider 账号映射可被枚举。调用点 `providers/adapters/postgres-provider-binding.store.ts:135`（webhook 侧入参）。
  2. `gcos_user_primary_tenant_id(p_user_id character)`（owner=migadmin，`search_path=public`，`STABLE`）：按 user_id 返回最小 tenant_id，无归属校验。调用点 `auth/account-security.service.ts:511`（邮箱→用户→租户）与 `:699`（MFA 恢复）。二者都返回 tenant_id（不返回行数据），但共享角色下仍属跨租户信息泄露面；建议函数内加 `session_user`/调用上下文校验或迁到专用 definer（0067/0068 候选）。
- **`gcos_file_scan_claim(text,int)`**：`FOR UPDATE SKIP LOCKED` 领取 `file_object` 待扫描行，无 tenant/actor 条件；0066 后仅平台角色可执行，边界是 EXECUTE 授权；建议加审计 actor 与 tenant 校验（0068 候选）。
- **`gcos_ops_outbox_replay_v3`**：唯一使用 `session_user` 判权的函数（0066 修正）；DEFiner 内 `current_user` 恒为 owner migadmin，不能用它判调用者。
- **`gcos_platform_report_aggregates`**：`search_path=public`（非 `pg_catalog, public` 前置），超级用户 owner + token 自认证；建议 0068 修正 search_path。
- 旧 v2 入口 `complete_v2/fail_v2/replay` 已由 0061 回收 gcos_app、0066 未授平台角色 → 保持 owner-only 停用；但 `claim(v1)`/`claim_v2`/`mark` 现授平台角色，功能上已被 v3 覆盖且栅栏较弱（仅 lease_owner），建议后续撤销平台角色 EXECUTE（0068 候选）。

---

## 5. 0067 决策包（**未写 Migration；等 ChatGPT/team-lead 决策**）

### 5.1 待处理的 14 个函数（实测 `gcos_app=true / gcos_platform_app=false`）
`gcos_platform_dashboard`、`gcos_platform_merchants`、`gcos_platform_orders`、`gcos_platform_stores`、`gcos_platform_products`、`gcos_platform_merchant_detail`、`gcos_platform_audit_list`、`gcos_platform_merchant_review_list`、`gcos_platform_merchant_review_decide`、`gcos_platform_set_tenant_status`、`gcos_refund_platform_get_v2`、`gcos_refund_platform_list_v2`、`gcos_financial_platform_list_events`、`gcos_financial_platform_list_journals`。
函数体均以 `PERFORM gcos_platform_require(p_token_hash, '<permission>')` 做令牌 + RBAC 校验（非 GUC）；内部调用 require 的 EXECUTE 已授予各 owner，故给平台角色授入口函数后函数体内调用正常。

### 5.2 方案 A / B / C

| | A（终态：双角色彻底分离） | B（过渡：零破坏 GRANT） | C（不改 DB：后端回退） |
|---|---|---|---|
| DB 变更 | Up：`GRANT EXECUTE ON <14签名> TO gcos_platform_app`；backend 切路由后 `REVOKE EXECUTE … FROM gcos_app`；Down 反向恢复（平台角色 REVOKE + gcos_app GRANT，按 0065 ACL 快照） | Up：仅 `GRANT EXECUTE … TO gcos_platform_app`（保留 gcos_app）；Down：REVOKE 平台角色，不改 gcos_app | 无 Migration；`reporting.service.ts:277` 改用 `this.pool`（gcos_app）或让 `PLATFORM_DATABASE_URL` 不配置 |
| 调用方 | platform.service.ts / platform-operations.service.ts / reporting.service.ts 全部用 `PLATFORM_DATABASE_POOL`；auth/session 6 个继续 gcos_app | 平台池可用；旧控制台仍在共享池也可 | 仍共享池，平台身份边界不完整 |
| 平台身份边界 | 强：平台数据操作只能由 gcos_platform_app（RLS + EXECUTE 双重判据）；gcos_app 即便泄露也不能直接调平台函数 | 中：平台池打通，但 gcos_app+有效平台 token 仍可调用 | 弱：与 0066 目标架构不一致 |
| 租户隔离 | 不变（RLS 租户分支保持） | 不变 | 不变 |
| 风险 | REVOKE 与 backend 发布必须同步，否则平台控制台 42501；建议拆 0067a(GRANT)→发布→0067b(REVOKE) | gcos_app 凭据 + 平台 token 泄露仍可调用（token 校验在，非 GUC 伪造） | 平台池路径或报表继续断裂；只是临时规避 |
| 隔离验证 | `next_0067_db_verify.sh`：14 签名平台可执行、gcos_app 不可执行、auth/session 6 仍可执行、reporting SQL 可在平台池执行、Down 后 ACL diff=0、ReUp 幂等 | 同左但断言 gcos_app 仍可执行 | 无 DB 验证；HTTP/E2E 验证 |

### 5.3 明确推荐
1. **终态推荐 A**；实施路径推荐 **先 B 再 A**（0067a：仅 GRANT，零破坏，立刻修复 `reporting.service.ts:277` 的 42501 → backend 把平台控制台/报表路由切到平台池 → 0067b：REVOKE gcos_app 14 个）。
2. C 只能作为临时止血手段，不作为终态。
3. 与 0068 候选解耦：`gcos_provider_account_tenant`、`gcos_user_primary_tenant_id` 的调用者校验、`gcos_file_scan_claim` 的 actor/tenant 校验、`gcos_platform_report_aggregates` 的 search_path 修正、migadmin-owned SECDEF owner 迁移、弱栅栏 v1/v2 outbox 函数撤销——均需单独授权（建议 0068），不混入 0067。
4. **14 个函数数即"需新 Migration 的函数数"**；在授权前不写 0067、不执行 Ledger Phase B。

---

## 6. Ledger 当前状态（同步到 `MIGRATION_LEDGER_READONLY_CHECK.md`）
- 0066 **已落盘并在隔离库验证通过**（PASS=108/0），但**未注册权威 V2**（`--verify-registry`仍为 48 行、0001–0022）。
- 0067 **尚不存在**（磁盘无文件、账本无行）；本决策包只是分析。
- `PHASE B: NOT AUTHORIZED` 不变；未执行 `--apply`/`--restore-baseline`。

---

## 7. 纪律
本轮只读：未改源码、Migration（0001–0066）、权威 Ledger、未写 0067/0068、未执行 Phase B、未做 Git、未写 I 盘、未连生产。所有结论基于 0065/0066 状态的隔离库原生存证与源码 `file:line`。
