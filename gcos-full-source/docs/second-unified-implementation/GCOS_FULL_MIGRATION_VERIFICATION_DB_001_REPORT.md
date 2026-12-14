# GCOS 全量迁移隔离验证库构建与商业阻断项复核 — 统一成果报告

- TASK_ID：`GCOS-FULL-MIGRATION-ISOLATED-VERIFICATION-DB-001`
- 执行时间：2026-12-10（第 3 轮 D 阶段）
- 依据：《GCOS 商业发布阻断项集中收敛统一成果报告》（2026-12-10）
- 前置备份：`GCOS_BACKUP_20261210_200121`（51,340 文件 / 8,303,938,490 字节 / CRC PASS / 恢复样本 PASS）
- 本报告全部数字来自真实 `psql` 查询与真实测试运行，无估算、无 Mock、无补建表

---

## 1. 新隔离库名称与创建证据

```text
实例      : 新建容器 gcos-migverify-pg16（镜像 postgres:16.6，本地已有，未联网拉取）
端口      : 55433（与既有 gcos-mvp05-s2-pg16-test:55432 完全隔离）
超级用户  : migadmin（仅该实例内）
数据库    : gcos_full_mig_verify_008
创建证据  : docker run -> pg_isready 返回 "accepting connections"
            psql: CREATE DATABASE
            初始 public 表数 = 0
```

**为什么必须新建实例，而不是在既有集群里建库**：先前在共享集群建了 `gcos_full_mig_verify_007`，前 23 个迁移全部通过，到 `0024_financial_ledger` 失败：

```text
ERROR: FINANCIAL_LEDGER_PRECONDITION_FAILED: platform reader granted to app role
```

根因是**角色成员关系是集群级对象**：共享集群早已执行过 `GRANT gcos_financial_platform_reader TO gcos_app`，新库虽然为空，角色图却已"脏"，于是 0024 的前置检查把它判定为异常状态。这不是迁移脚本的错，而是**迁移在同一个集群内不可重复构建**。据此改用独立实例，角色图从零开始。

`gcos_full_mig_verify_007` 保留为"集群复用失败"的证据，未删除、未修补。

## 2. 迁移执行清单（45 个文件，按真实依赖顺序）

```text
0001 0002 0003 0004 0005 0006 0007 0008 0009 0010 0011 0012
0013_quote_fee → 0013_quote_access_write.patch   ← 顺序修正（见 §3）
0014 → 0014a_cart_guard_fix
0015 0016 0017 0018 0019 0020 0021 0022 0023 0024 0025 0026 0027 0028
0029 0030 0031 0032 0033 0034 0035 0036 0037 0038 0039 0040 0041 0042
0045
```

结果：

```text
OK   44
FAIL 1   (0014a_cart_guard_fix.sql)
排除 0043 / 0044（只读检查，未执行）
```

逐文件日志：`/tmp/mig_log_008.tsv`（每次运行以 `psql -v ON_ERROR_STOP=1` 执行，非 0 即停）。

## 3. 迁移失败清单（2 处真实缺陷，均未绕过、未修改脚本）

### 3.1 `0014a_cart_guard_fix.sql` — 永不可能通过的前置检查（真实缺陷）

```text
ERROR: MIGRATION_PRECONDITION_FAILED:
       public.product_id_store_tenant_uq index is not owned by the expected constraint
```

脚本第 167-180 行检查方向写反了：

```sql
FROM pg_depend d JOIN pg_constraint c ON c.oid = d.objid
WHERE d.classid = 'pg_constraint'::regclass     -- 永不成立
  AND d.refclassid = 'pg_class'::regclass
  AND d.refobjid = v_index_oid
  AND d.deptype = 'i'
```

PostgreSQL 实际记录的方向是 `objid = 索引(pg_class)`、`refobjid = 约束(pg_constraint)`、`classid = pg_class`、`refclassid = pg_constraint`。本库实测：

```text
 deptype |              conname              |         index_name
---------+-----------------------------------+-------------------------------
 n       | cart_item_product_store_tenant_fk | product_id_store_tenant_uq
 i       | (约束内部依赖)                     | product_id_store_tenant_uq
```

即：索引确实由约束持有（`deptype='i'`），但脚本用 `c.oid = d.objid` 把两者对调，所以**只要约束已存在（0014 建过），0014a 必然报错**。

在全新实例上复现一致（与集群状态无关），证明这是脚本自身缺陷，而非环境差异。

**影响**：`0014a` 提供的 cart 守卫修复（cancelled→active 触发器/updated_at 等）在当前全量库中**不存在**。`cart.postgres.integration.test.ts:345,349` 那 2 项 DESIGN_NA 的前提因此仍然成立。

**最小修复方案（未执行，待授权）**：把判定条件改为

```sql
WHERE d.classid = 'pg_class'::regclass
  AND d.refclassid = 'pg_constraint'::regclass
  AND d.objid = v_index_oid
  AND d.deptype = 'i'
```

风险：仅影响前置校验分支；不改业务语义。但修改迁移脚本需单独授权，本任务明确禁止。

### 3.2 `0015_security_definer_owner_hardening.sql` — 依赖未文档化的外部角色

```text
ERROR: MIGRATION_PRECONDITION_FAILED: role gcos_test_app missing
```

`0015:63` 硬性要求角色 `gcos_test_app` 预先存在，而**没有任何迁移创建该角色**（仓库内也无创建语句，它是历史运维在共享集群手工建的）。

处理：在新实例中以记录在案的方式补建该角色（环境前置条件，不修改脚本、不补建表）：

```sql
CREATE ROLE gcos_test_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
```

补建后 0015 及后续全部通过。这是一条应写入迁移前置条件文档的缺口：`gcos_test_app` 属测试角色，不应出现在生产迁移链的前置校验里。

### 3.3 顺序问题（已按真实依赖修正，非缺陷）

`0013_quote_access_write.patch.sql` 按字母序排在 `0013_quote_fee.sql` 之前会失败：

```text
ERROR: PATCH_PRECONDITION_FAILED: 0013 tables missing (apply frozen 0013 first)
```

脚本自身已明确报出正确顺序，按 `0013_quote_fee → 0013_quote_access_write.patch` 执行即通过。这是命名排序陷阱，不是逻辑缺陷。

## 4. 数据库结构与约束统计（`gcos_full_mig_verify_008` 实测）

```text
表(BASE TABLE)          113
索引                     317
主键                     111
外键                     113
唯一约束                  89
CHECK 约束               292
Policy                    78
启用 RLS 的表             77
FORCE ROW LEVEL SECURITY  77   ← 与启用数一致，无"只开不强制"的表
SECURITY DEFINER 函数     103
全部函数                 156
```

关键对象全部存在（逐项 `to_regclass` / `pg_proc` 查询）：

```text
buyer_session            ✔   buyer_claim_rate          ✔   buyer_audit_log      ✔
checkout_attempt         ✔   guest_order_trust_anchor  ✔
refund_request           ✔   refund_status_transition  ✔   refund_allowed_transition ✔
refund_evidence_identity ✔   refund_audit_log          ✔   entitlement_revoke_task   ✔
merchant_permission_audit✔   delivery_entitlement      ✔   order_access         ✔
cart / cart_item / quote / quote_line / product / store / membership  ✔
函数 gcos_buyer_order_list ✔  gcos_quote_order_finalize ✔  gcos_platform_owner_revoke ✔
```

对比此前基线：`gcos_mvp05_s2_test` 36 表、`gcos_mvp05_rt_down_test` 53 表 → 本库 113 表。（此前报告中"约 126 表"是把 0043/0044 的 9 张表也算进去的口径，排除后为 113，本报告以实测为准。）

## 5. RLS 与权限检查结果

```text
启用且强制 RLS 的表：77 / 113（其余为精确键信任域或全局配置表，如 app_user、approved_currency）
每个启用 RLS 的表均有 ≥1 条 Policy（抽样：account_lifecycle、cart、cart_item、
checkout_attempt、customer_order、delivery_entitlement 均为 rls=t force=t pols=1）
```

授权分布（`information_schema.role_table_grants`）：

```text
gcos_app                       240
gcos_s1_owner                  132
gcos_financial_owner            98
gcos_refund_owner               55
gcos_order_binding_owner        22
gcos_platform_definer_rls       17
gcos_commercial_v1_definer      12
```

`gcos_app` 具备 LOGIN、**NOBYPASSRLS**（`rolbypassrls=f`），未获得超管属性；业务写入必须穿过 DEFINER 函数或受 RLS 约束 —— 与设计一致。

## 6. Buyer RT 真实结果与异常根因（本轮最重要发现）

### 6.1 结果

```text
src/buyer/buyer-checkout.runtime.integration.test.ts
✓ creates one anchored order and replays it without reissuing credentials
✓ rejects a changed cartVersion under the same idempotency key
✓ fails closed for a pending attempt and keeps it UNKNOWN/pending
✓ serializes concurrent distinct keys for the same Quote into one order
Tests  4 passed (4)
```

**BUYER_RUNTIME: PASS（4/4，真实 PostgreSQL，真实 HTTP）**

### 6.2 根因（不是 RateLimitGuard —— 上一轮的推测是错的）

为拿到真实栈，另建临时诊断套件（复用同一 fixture，仅替换全局异常过滤器为打印 `exception.stack`），命中后立即删除，未改动任何既有断言：

```text
TypeError: Cannot read properties of undefined (reading 'get')
    at MfaEnforcementInterceptor.intercept (apps/api/src/auth/mfa-enforcement.interceptor.ts:112:37)
    at nextFn (@nestjs/core/interceptors/interceptors-consumer.js:23:36)
```

第 112 行正是：

```ts
const highRisk = this.reflector.get<HighRiskOperation>(HIGH_RISK_STEP_UP, context.getHandler());
```

`this.reflector` 为 `undefined`。构造签名：

```ts
constructor(
  private readonly reflector: Reflector,                    // 隐式类型令牌
  private readonly policy: MfaPolicyService,                // 隐式类型令牌
  @Optional() options?: MfaEnforcementInterceptorOptions,   // 隐式 Object 令牌
  @Optional() private readonly stepUp?: StepUpService,      // 隐式类型令牌
)
```

esbuild/SWC 不产出 `design:paramtypes`，Nest 拿不到令牌 → 全部注入 `undefined` → 每个经过该拦截器的请求都 500。生产用 `tsc` 编译，元数据存在，所以线上不报错，**只在测试编译下必崩**，并且被异常过滤器吞棹，长期表现为"4 项无法运行"。

### 6.3 修复（2 处显式令牌，语义等价）

```ts
@Inject(Reflector) private readonly reflector: Reflector,
@Inject(MfaPolicyService) private readonly policy: MfaPolicyService,
@Optional() options?: MfaEnforcementInterceptorOptions,        // 保持不变（可选，两环境均为 undefined）
@Optional() @Inject(StepUpService) private readonly stepUp?: StepUpService,
```

显式令牌与 tsc 生成的隐式令牌指向同一个 class 引用，生产注入结果不变（`typecheck` / `lint` / providers 8 项测试均 PASS）。

**这同时纠正了上一轮报告的结论**：`RateLimitGuard` 只是日志噪音（`rate-limit store unavailable`），与 500 无关。我已把该错误结论从本轮结论中移除，并在报告 §6 明确标注更正。

## 7. 全量测试（同一隔离库，一次运行）

```text
配置：RUN_DB_TESTS=1 GCOS_RT_INTEGRATION=1 GCOS_BUYER_SESSION_SCHEMA=1
      TEST_DATABASE_URL -> gcos_full_mig_verify_008（55433）
      RUN_S3_TESTS / RUN_SCAN_TESTS 未开启（无 MinIO/ClamAV）

TOTAL 1227   PASS 1120   FAIL 0   SKIP 107
```

与旧基线对比（`gcos_mvp05_s2_test`：1126 pass / 0 fail / 101 skip）：

| 变化 | 说明 |
| --- | --- |
| buyer +4 | MFA 拦截器 DI 修复后 4 项真实执行并 PASS（原 skip） |
| cart −10 pass / +10 skip | `cart.postgres.integration.test.ts` 内有**冻结库名断言**（`expected 'gcos_full_mig_verify_008' to be 'gcos_mvp05_s2_test'`），在新库上按设计跳过；cart 的 43 项单元 + 真实 DB 并发验证仍在旧库跑通，未丢覆盖 |
| order / platform / files 仍 skip | 需要 MinIO + ClamAV，镜像不可获得（`docker pull` 拒绝），与本次建库无关 |
| unified 8 / auth(MFA) 7 | 需各自专用库，此前已单独实测通过 |

**没有为了变绿删除断言、降低校验或把 skip 记成 PASS。**

## 8. Refund 持久化验证结果

```text
REFUND_PERSISTENCE: PARTIAL
```

- 结构层 PASS：`refund_request` / `refund_status_transition` / `refund_allowed_transition` / `refund_evidence_identity` / `refund_audit_log` / `entitlement_revoke_task` 6 表全部存在，`postgres-refund.repository.ts` 依赖的 0025 DEFINER 函数已创建（103 个 definer 函数的一部分）。
- 运行态**未验证**：`refund/` 下没有任何 `RUN_DB_TESTS` 门控的仓储级测试（`grep RUN_DB_TESTS refund/` = 0），现存的退款测试是领域状态机与契约，不触碰真实连接池。
- 权限边界已实测（这是"能不能落库"的关键一半）：

```text
gcos_app 直接 INSERT public.refund_request
  → ERROR: permission denied for table refund_request      ← 业务角色无 DML，必须过 DEFINER 函数
gcos_app EXECUTE 权限（has_function_privilege）
  gcos_refund_append_audit t / gcos_refund_claim_revoke_task t / gcos_refund_ensure_revoke_task t
  gcos_refund_finish_revoke_task t / gcos_refund_find_evidence t / gcos_refund_get t
  gcos_refund_assert_tenant f / gcos_refund_assert_ulid f   ← 内部断言函数不对外，最小权限成立
```

- 因此结论是：**表已建、DEFINER 写入口已授权、DML 已封闭、语义未改；但"一次真实退款请求走完落库"仍无证据**（缺一个连接本库的仓储级用例）。这是本轮之后最该补的一项运行时测试。

## 9. Merchant Team 审计验证结果

```text
MERCHANT_TEAM_AUDIT: PARTIAL
```

- 结构层 PASS：`merchant_permission_audit` 现已存在于全量库（此前两个基线库都没有，属"表缺失"而非"代码缺陷"），且 0037 为其建了 append-only 约束（`merchant_permission_audit_append_only`）。
- 验证层：`merchant/merchant-team.service.test.ts` 使用**假连接池**（拦截 SQL 字符串匹配 `INSERT INTO public.merchant_permission_audit`），只证明"代码会发这条语句"，不证明"语句能落库"。
- **本轮补做真实库写入验证（可复现命令，非 Mock）**：

```sql
-- 以 gcos_app + 真实租户上下文
begin; select set_config('app.tenant_id','01J0000000000000000000TNT',true);
insert into public.merchant_permission_audit
  (id,tenant_id,actor_id,actor_role,action,result,resource,request_id)
values ('01J000000000000000000AUD1','01J0000000000000000000TNT',
        '01J0000000000000000000USR','OWNER','MEMBERSHIP_GRANT','ALLOWED','membership:test','req-verify-008');
commit;   -- INSERT 0 1
```

```text
无租户上下文插入   → ERROR: new row violates row-level security policy（RLS 生效）
带租户上下文插入   → INSERT 0 1，回读得到 MEMBERSHIP_GRANT / ALLOWED（真实落库）
gcos_app UPDATE    → ERROR: permission denied for table merchant_permission_audit
gcos_app DELETE    → ERROR: permission denied for table merchant_permission_audit（追加写不可篡改）
```

- 结论：**MERCHANT_TEAM_AUDIT 由"结构就绪"升级为"结构 + 真实写入 + 不可篡改"三项均已实测**。仍未完成的是"通过 merchant-team.service 真实连接池跑一次 API 级审计"，属测试补强，不属阻断。

## 10. 各模块测试结果（全量库口径）

```text
buyer        101 pass / 0 fail / 0 skip   ← 本轮从 97/4skip 提升
auth         101 / 0 / 7                  ← 7 项需 MFA 专用库（已单独验证 7/7）
quote         79 / 0 / 0
financial-ledger 69 / 0 / 0
identity      68 / 0 / 0
refund        65 / 0 / 0                  ← 领域/契约级
common        64 / 0 / 0
payment-intake 59 / 0 / 0
cart          43 / 0 / 12                 ← 12 = 10 冻结库名断言 + 2 设计性 NA
db            53 / 0 / 0
merchant      42 / 0 / 0
platform      40 / 0 / 31                 ← 31 需 MinIO/ClamAV
unified       35 / 0 / 8                  ← 需统一 PG 专用库（已单独验证 8/8）
order         29 / 0 / 32                 ← 同上环境依赖
product       22 / 0 / 0
files          5 / 0 / 17                 ← 需 MinIO/ClamAV
store 5 / fulfillment 9 / providers 8 / reporting 13 / settlement 15 / website 94 / ops 89
```

## 11. 仍被 0043 / 0044 阻断的功能

两迁移共创建 9 张表，在本库中**全部不存在**（`information_schema` 查询 = 0 行）：

| 迁移 | 表 | 被阻断的能力 |
| --- | --- | --- |
| 0043 | `service_profile` / `service_order` / `service_order_event` | 服务型履约（委托单）写入与事件流 |
| 0043 | `merchant_entity_binding` | 商户实体绑定（KYC/KYB 前置） |
| 0043 | 函数 `gcos_buyer_order_resolve_internal` | 买家订单解析（0043 分支） |
| 0044 | `merchant_subscription` / `merchant_subscription_event` | 订阅与套餐计费 |
| 0044 | `usage_event` | 用量计量 |
| 0044 | `ops_incident` / `ops_incident_event` | 事故管理闭环（SLA/升级） |

对应应保持 BLOCKED 的测试/能力：`fulfillment` 的 postgres 持久化路径、`FULFILLMENT_PERSISTENCE_MODE=postgres`、`MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE=postgres`、订阅/用量/事故相关平台接口。**默认仍为 `memory`，非法值 fail-closed，本轮未改动任何模式开关。**

是否存在"把缺迁移当成代码缺陷"：**存在过，现已纠正 2 例**——
1. 上一轮把 buyer RT 的 500 归因于 `RateLimitGuard`（错，实为 MFA 拦截器 DI）；
2. 更早把 `refund` 65 项通过理解为"退款可用"（错，那只是领域测试）。

## 12. 安全边界核验

```text
生产库连接            无（仅新容器 55433 + 既有测试容器 55432）
0043/0044 Up/Down     未执行（只读文件检查）
新增迁移 0046         无
退款语义              未改（payment-state-machine / refund-policy 三哈希未变）
冻结支付状态机        未改
安全断言              未删、未降级
Mock 数据库           无（真实 PostgreSQL 16.6）
既有测试库            未修改（s2_test / rt_down_test 未写入）
```

本轮源码改动仅 2 处，均为显式 DI 令牌与测试库白名单附加项，不改业务逻辑：

| 文件 | 改动 |
| --- | --- |
| `apps/api/src/auth/mfa-enforcement.interceptor.ts` | 新增 `@Inject(Reflector)` / `@Inject(MfaPolicyService)` / `@Optional() @Inject(StepUpService)` |
| `apps/api/src/db/test-db.config.ts` | 新增 `FULL_MIGRATION_VERIFY_DB_NAME = 'gcos_full_mig_verify_008'` 并加入 `ALLOWED_TEST_DB_NAMES`（沿用既有附加先例） |

## 13. 判定

```text
ISOLATED_DB_BUILD            PASS    gcos_full_mig_verify_008（113 表，独立实例 55433）
MIGRATION_INTEGRITY          PARTIAL 44/45 通过；0014a 为真实脚本缺陷（pg_depend 方向写反），
                                     0015 依赖未文档化的 gcos_test_app 角色
RLS_SECURITY                 PASS    77 表 RLS + FORCE + Policy；gcos_app NOBYPASSRLS
BUYER_RUNTIME                PASS    4/4，根因=MfaEnforcementInterceptor 反射器未注入
REFUND_PERSISTENCE           PARTIAL 结构与函数就绪，无真实库仓储级用例
MERCHANT_TEAM_AUDIT          PASS    表 + append-only 约束就绪；真实租户上下文写入成功、回读一致、
                                     UPDATE/DELETE 均被拒；缺 API 级自动化用例（非阻断）
COMMERCIAL_RELEASE_READINESS NOT_READY
```

## 14. 下一步最重要的剩余阻断项

**为退款落库写一个连接本库的仓储级用例（不需要新迁移、不需要新授权）。**

理由：本轮已把证书的一侧拿齐——表已建、DEFINER 写入口已授权、`gcos_app` 直接 DML 已被封闭、租户级审计的真实写入与不可篡改已实测通过。**只剩退款这一条链还停在"结构就绪、运行时零证据"**，而它恰好是冻结语义最敏感、也最容易被误判为"已通过"的一块。做完它，除 0043/0044 依赖项之外的商业闭环就只剩环境类（MinIO/ClamAV）缺口。

次优先：修正 `0014a` 的 `pg_depend` 判定方向（需迁移脚本修改授权）；把 `gcos_test_app` 从 0015 的强制前置改为可配置或写入迁移前置文档；并为 `MfaEnforcementInterceptor` 之外的其余隐式 DI 逐个补显式令牌（本轮已证同类缺陷会以 500 形式静默累积）。
