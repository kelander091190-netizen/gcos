# Commercial V1 Phase 2 — Migration 0026 最小范围审查

任务：`GCOS-COMMERCIAL-V1-PHASE2-DECISION-PACKAGE-001` / 任务 A  
性质：只读源码审查与决策文档准备  
状态：**MINIMAL SCOPE RECOMMENDED / NOT AUTHORIZED / NOT EXECUTED**  
本文件未连接数据库、未执行 SQL/Migration、未修改任何业务源码、未创建 Migration 0026 文件。

---

## 1. 审查口径

结论只基于工作区文件原文，不使用文件名推断功能已完成。关键一手证据：

- `infrastructure/db/0001_auth_tenant.sql:46-58,82-119`：`tenant_status` 仅 `active/suspended/closed`；RLS ENABLE+FORCE 使用 `gcos_tenant_id()`。
- `infrastructure/db/0007_platform_admin.sql:28-31,88-108,112-163,202-227,340-379,465-494`：平台角色枚举、权限位函数、DEFINER 门禁、审计模式。
- `infrastructure/db/0024_financial_ledger.sql:57-112,503-601,721-765,1031-1085,1284-1308,1355-1400`：财务角色、平台可见性、RLS、点查函数、审计写入与 ACL。
- `infrastructure/db/0025_refund_lifecycle.sql:78-146,228-240,389-395,543-601,1036-1069,1356-1358`：退款平台上下文、状态/表约束、reader 函数与授权。
- `apps/api/src/platform/commercial-platform.guard.ts:22-34`：源码级权限别名，明确注明专用位需 0026。
- `apps/api/src/platform/platform-operations.service.ts:76-126`：当前 Ledger 只返回 `FINANCIAL_EVENT_INDEX` 且 `raw_journal_access=BLOCKED_UNAUTHORIZED_ROLE`。
- `apps/api/src/merchant/merchant-operations.service.ts:176-196`：`review_decision=null`、`review_decision_source=NOT_IMPLEMENTED`。
- `MIGRATION_0026_AUTHORIZATION_REQUEST.md:1-126`：Phase 1 原始请求范围，本文件在其基础上做删减与收敛。

---

## 2. 结论摘要

```text
MIGRATION 0026 MINIMAL SCOPE: RECOMMENDED
MIGRATION 0026 AUTHORIZATION: PENDING FOUNDER APPROVAL
DATABASE / SQL / ROLE / PERMISSION CHANGE: NOT EXECUTED
M26-D NO-JOURNAL POLICY: SEE COMMERCIAL_V1_MOCK_REFUND_POLICY_PROPOSAL.md
REAL PROVIDER / REAL FUNDS / PRODUCTION: NOT AUTHORIZED
```

建议保留的 0026 SQL 范围只有三组：**M26-A 商户审核状态、M26-B Ledger 只读列表、M26-C 平台权限位与退款 token-hash reader**。M26-D 不进入 SQL，走源码/UI/测试策略关闭。

| 组 | 原请求 | 最小建议 | 判定 |
|---|---|---|---|
| M26-A | 扩展 `tenant_status` 四值 + review list/decide | 不扩展 `tenant_status`；新增独立 `merchant_review` 表 + 两个 DEFINER 函数 | **收敛后保留** |
| M26-B | 两个 list 函数 + 单独平台 reader 角色 | 两个带 token-hash 门禁的 list 函数；复用 0024 已有 reader 权限组，不新增 LOGIN 角色 | **收敛后保留** |
| M26-C | 六个权限位、operator 角色、新退款 reader 签名 | 六个权限位；不新增 `PLATFORM_OPERATOR`；新增两个 `_v2` token-hash reader 函数 | **收敛后保留** |
| M26-D | A/B 二选一，可能新增 `NOT_APPLICABLE` | 选 B；不改 0024/0025 枚举，不写 SQL | **从 0026 删除** |

---

## 3. 最小 SQL 变更清单

### 3.1 M26-A：商户 KYB / 审核状态

| 项 | 内容 |
|---|---|
| **业务必要性** | 商户 `reviewStatus()` 当前只能返回 `NOT_IMPLEMENTED`（`merchant-operations.service.ts:190-195`）；平台无法表达 approve / reject / needs-info。 |
| **最小数据结构** | 新增 `merchant_review_state` 枚举：`NOT_SUBMITTED / PENDING / APPROVED / REJECTED / NEEDS_INFO`；新增 `merchant_review` 表：`tenant_id CHAR(26) PRIMARY KEY REFERENCES tenant(id)`、`state`、`reason_code TEXT NULL`、`reviewer_user_id CHAR(26) NULL`、`reviewed_at TIMESTAMPTZ NULL`、`policy_version INT NOT NULL DEFAULT 1`、`created_at/updated_at`。一租户一行，默认 `NOT_SUBMITTED`。 |
| **为什么不改 `tenant_status`** | `tenant_status` 是运营生命周期（`active/suspended/closed`），`0007:351-353` 的 `gcos_platform_set_tenant_status()` 只允许 active/suspended。把审核态塞入该枚举会污染购买/登录/店铺可用性判断，并把 KYB 决策与运营暂停耦合，不是最小范围。 |
| **DEFINER 函数** | `gcos_platform_merchant_review_list(p_token_hash TEXT, p_limit INT DEFAULT 100) RETURNS JSONB`：复用 `platform:merchant:read`。`gcos_platform_merchant_review_decide(p_token_hash, p_tenant_id, p_decision, p_reason_code, p_reviewer_user_id) RETURNS JSONB`：复用 `platform:merchant:suspend`；只允许 `PENDING→APPROVED/REJECTED/NEEDS_INFO`，`NEEDS_INFO→PENDING`，终态不可改写；跨租户/unknown tenant fail-closed。 |
| **状态边界** | 审核 `APPROVED` **不得自动把 `tenant.status` 改为 active**；运营激活仍由既有 `setTenantStatus()` 显式执行。这样避免 suspended 商户被审核接口误恢复。 |
| **审计** | 写入 `gcos_financial_write_audit()`（`0024:1284-1308`）。因 PLATFORM scope 要求 `tenant_id IS NULL`（`0024:139-145`），tenantId 只能放在 `targetId`/payload，不得放进 `tenantId` 列。写入 `actorId/reviewer_user_id`、`action=MERCHANT_REVIEW_DECIDE`、`reasonCode`、`policyVersion`。 |
| **风险** | 低。新增表与函数，不改存量租户默认行为；不授予 `gcos_app` 表级写权限。 |
| **权限边界** | 商户只能通过 tenant-scoped SELECT 读自己的 review 行；平台只能经 DEFINER + token-hash 函数读写。`gcos_app` 不获得函数外直写权限。 |
| **验证方式** | 静态检查 RLS/FORCE、ACL、状态转移白名单；PG16 验证 active 商户行为不变、suspended 不被审核恢复、跨租户 decide 42501/404、审计行可写不可改、`gcos_app` UPDATE/DELETE 被拒。 |

### 3.2 M26-B：Ledger / Risk 只读查询

| 项 | 内容 |
|---|---|
| **业务必要性** | `0024` 只有点查函数（`:721-765`、`:1031-1085`），全文无 `_list`；14 张 financial 表对 `gcos_app` SELECT 为 0（`:1362-1363`）。当前平台账务页只能展示 `FINANCIAL_EVENT_INDEX` 并明确 `raw_journal_access=BLOCKED_UNAUTHORIZED_ROLE`。 |
| **最小函数** | 新增 `gcos_financial_platform_list_events(p_token_hash TEXT, p_tenant_id CHAR(26) DEFAULT NULL, p_limit INT DEFAULT 100, p_after TEXT DEFAULT NULL)` 与 `gcos_financial_platform_list_journals(p_token_hash TEXT, p_tenant_id CHAR(26) DEFAULT NULL, p_limit INT DEFAULT 100, p_after TEXT DEFAULT NULL)`，均 `SECURITY DEFINER`、`SET search_path = pg_catalog, public, pg_temp`、固定列投影、游标分页。 |
| **Risk 权限** | Risk 页面数据来自真实订单/退款/商户状态派生（`platform-operations.service.ts:128-172`），无新表、无新数据入口。只新增 `platform:risk:read` 权限位做前端/API 门禁；不新增 risk 表、不新增 risk writer。 |
| **reader 角色结论** | 0024 已存在 `gcos_financial_platform_reader` 与 `gcos_financial_platform_app`（`:61-68`），且 0024 明确禁止 `gcos_app/gcos_test_app` 成为 reader 成员（`:70-82`）。**不新增可登录 reader 角色、不新增连接池**；新函数以 token-hash 权限门禁 + DEFINER 所有者模型读取，不改变 0024 的 RLS 策略。若选择 `session_user`+GUC 路径才需要新增 LOGIN 成员，但该路径扩大运维面，本最小方案不采用。 |
| **字段裁剪** | 只返回 id、owner_scope、tenant_id、status/state、amount_minor/currency、digest、policy_version、created_at；不返回 journal_line 明细、账户映射或内部私钥字段。 |
| **风险** | 中。只读扩张面必须严控；任何写函数、表级 SELECT、cursor 跨租户都必须拒绝。 |
| **权限边界** | 函数首参 token_hash 必须经 `gcos_platform_require(p_token_hash,'platform:ledger:read')`；`p_tenant_id` 为 NULL 时仅平台角色可见，指定 tenant 时仍需平台权限。`gcos_app` 仅获得这两个函数的 EXECUTE，14 张表 SELECT 仍为 0。 |
| **验证方式** | 无 cookie/无 token → 401/42501；viewer 无 ledger 位 → 403；跨租户 cursor 与伪造 tenant → 42501；`gcos_app` 直查 journal → permission denied；函数返回无写字段；Down 后函数消失且表无写痕。 |

### 3.3 M26-C：平台权限位与退款 reader

| 项 | 内容 |
|---|---|
| **业务必要性** | `0007:88-108` 无 `platform:refund:*`、`platform:ledger:read`、`platform:risk:read`；Phase 1 用 `CommercialPlatformGuard` 别名映射到 `order:read`/`audit:read`（`commercial-platform.guard.ts:28-33`）。专用位缺失导致平台退款列表/审核无法精确授权。 |
| **权限位变更** | 在 0026 中 `CREATE OR REPLACE FUNCTION public.gcos_platform_role_permissions(p_role platform_role_name)`，仅追加 6 个位；不改 `platform_role_name` 枚举、不改 `platform_role` 表结构、不改冻结 `PlatformGuard`。 |
| **最小角色矩阵** | `PLATFORM_OWNER`：6 位全开。`PLATFORM_ADMIN`：6 位全开。`PLATFORM_SUPPORT`：refund read/decide/submit/resolve + risk read，不开 ledger read。`PLATFORM_VIEWER`：refund read + risk read，不开 decide/submit/resolve、不开 ledger read。**不新增 `PLATFORM_OPERATOR`**；应用层 operator 如需存在，映射到 `PLATFORM_SUPPORT`（映射证据当前 UNKNOWN，需创始人确认）。 |
| **退款 reader 函数** | 保留 0025 的 `gcos_refund_platform_get/list(p_tenant_id)` 原样不动；新增 `gcos_refund_platform_get_v2(p_token_hash, p_refund_id)` 与 `gcos_refund_platform_list_v2(p_token_hash, p_tenant_id CHAR(26) DEFAULT NULL, p_limit INT DEFAULT 100, p_after TEXT DEFAULT NULL)`，经 `gcos_platform_require` 校验 `platform:refund:read`，沿用 0025 的跨租户 fail-closed 输出。 |
| **为什么不直接改 0025 签名** | 0025 已冻结并在 R2 PG16 完成 102/102 验收；新增重载/默认参数会产生调用歧义并扩大冻结边界。`_v2` 入口是最小新增。 |
| **兼容策略** | `CommercialPlatformGuard` 保留别名映射，旧部署不瞬时 403；新部署在源码层逐步切换到专用位。冻结 `platform.guard.ts` 不改。 |
| **审计与 step-up** | review/decide/submit/resolve 继续要求 password step-up（`platform.service.ts` 的 `verifyStepUp()`），0026 不重复实现密码逻辑。 |
| **验证方式** | 六角色矩阵逐位断言；viewer decide/submit/resolve 403；敏感操作无正确密码失败；退款 reader 跨租户返回 42501/空集且无审计污染；旧别名在迁移前后均可工作。 |

### 3.4 M26-D：从 SQL 范围删除

`quoteId=null` / 无 journal 订单的退款策略在 `COMMERCIAL_V1_MOCK_REFUND_POLICY_PROPOSAL.md` 中推荐 **方案 B：禁止无权威资金证据订单进入可执行退款，并把异常收敛为稳定业务错误**。该方案不改 0024/0025、不新增 `ledger_status=NOT_APPLICABLE`、不伪造 journal，因此不产生 0026 SQL。若创始人改选方案 A，必须重新评估对 `0025:228-231` CHECK 与 `refund.types.ts` 的影响，当前最小包不包含。

---

## 4. 跨租户隔离、RLS、FORCE 与 fail-closed

| 控制 | 最小要求 |
|---|---|
| 租户上下文 | 继续复用 `0001:82-85` 的 `gcos_tenant_id()`（`app.tenant_id`），不新增 GUC。 |
| RLS / FORCE | 新 `merchant_review` 表必须 ENABLE+FORCE；平台读走 DEFINER 所有者模型；`gcos_app` 不得获得 BYPASSRLS。 |
| 平台函数 | 所有新 DEFINER 函数首参 `p_token_hash`，内部 `gcos_platform_require()`；`SET search_path = pg_catalog, public, pg_temp`；`REVOKE ALL ... FROM PUBLIC`，仅精确 GRANT EXECUTE。 |
| 退款 reader | 0025 原 reader 使用 `app.refund_platform` + session_user 成员检查；新增 `_v2` 入口改用 token-hash 权限门禁，但保留 0025 的 `REFUND_PLATFORM_CONTEXT_REQUIRED` fail-closed 语义。 |
| 撤销 | Down 必须 `REVOKE`/`DROP FUNCTION` 精确回滚本次新增对象；不撤销 0024/0025 既有角色与权限。 |
| 非空保护 | Down 前若 `merchant_review` 存在非 `NOT_SUBMITTED` 行，拒绝 `COMMERCIAL_V1_0026_DOWN_REFUSED_NONEMPTY`；审计/账本/退款行不得被 Down 删除。 |

---

## 5. Up / Down 可逆性

1. **Up 幂等**：类型 `DO ... EXCEPTION WHEN duplicate_object THEN NULL`；表 `IF NOT EXISTS`；函数 `CREATE OR REPLACE`；策略 `DROP POLICY IF EXISTS` 后 `CREATE POLICY`；seed 用 `ON CONFLICT DO NOTHING`。
2. **Down 反依赖顺序**：先 REVOKE/删函数 → 策略 → 表 → 类型；参照 `0024.down.sql:45-107`、`0025.down.sql:44-89`。
3. **角色保留策略**：沿用 `0024.down.sql:10`、`0025.down.sql:91`，既有角色不在 Down 中删除。
4. **注册治理**：0026 不得写入权威 `postgres_migration_ledger_control_v2.sql` 或 baseline extension；沿用 `0025_REGISTRY_EXTENSION_V2.sql:9-59` 的隔离 extension 模式，step_order 在 0025 之后。具体目标库与是否授权执行仍为 UNKNOWN。

---

## 6. 明确删除的非必要范围

- 不扩展 `tenant_status` 枚举；不修改 `gcos_platform_set_tenant_status()` 的 active/suspended 语义。
- 不新增 `PLATFORM_OPERATOR` 枚举值；不把 viewer 开放 ledger 读权限。
- 不新增 LOGIN 财务/退款 reader 角色；不新增独立连接池。
- 不修改 `gcos_financial_get_event/get_journal` 的签名；不开放 journal_line 明细。
- 不新增 risk 表、risk writer、自动风控动作。
- 不新增 `ledger_status=NOT_APPLICABLE`；不改 0025 退款状态 CHECK。
- 不修改 0001–0025、PAY-SM/PAY-EI、权威 V2 控制 SQL、DR-REF-001~013。
- 不引入 Wallet、余额、资金池、Payout、真实 Provider、真实资金、生产部署。

---

## 7. UNKNOWN

1. 当前数据库中角色/RLS/registry/generation 的真实状态未核验（本轮禁止连库）。
2. Phase 2 是否已获书面授权、目标隔离库名、Up/Down 授权范围：UNKNOWN。
3. `operator` 在应用层对应的 SQL 角色无一手证据；建议映射 `PLATFORM_SUPPORT` 但需创始人确认。
4. 0023/0024 的独立 registry extension 实际文件位置/内容在本工作区未找到（只确认 0025 extension）。
5. `gcos_financial_platform_visible()` 依赖 `session_user` 成员；本最小包改用 token-hash DEFINER，未在真实 PG16 验证函数 owner 的 RLS 行为，必须在 WP-1 验证。

---

## 8. 创始人授权建议

```text
RECOMMENDATION: APPROVE MINIMAL 0026 SCOPE WITH CONDITIONS
AUTHORIZE: M26-A (independent merchant_review) / M26-B (two ledger list functions) / M26-C (six bits + two refund reader v2 functions)
DO NOT AUTHORIZE IN 0026: tenant_status extension, PLATFORM_OPERATOR, LOGIN reader roles, viewer ledger read, M26-D SQL, wallet/payout/real funds
AUTHORIZATION REQUIRED BEFORE EXECUTION: target isolated DB, Up+Down scope, role matrix confirmation, extension registry path, pre/post backup with verified capacity
CURRENT STATUS: PENDING FOUNDER APPROVAL
DATABASE / SQL / MIGRATION 0026: NOT EXECUTED
COMMERCIAL RELEASE STATUS: NOT READY
```
