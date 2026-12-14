# GCOS 商业发布阻断项集中收敛 — 统一成果报告

- TASK_ID：`GCOS-COMMERCIAL-READINESS-BLOCKER-CLOSURE-001`
- 执行时间：2026-12-10（第 3 轮 C 阶段）
- 基线：PRD v2.2（SHA-256 `771f4cd7…32fd`）、Phase 19/20/21/21B/22/23/24 审计结论、2026-12-10 A/B/C 测试报告
- 代码基线备份：`GCOS_BACKUP_20261210_152440`（51,329 文件 / 8,301,515,123 字节 / CRC PASS / 恢复样本 12/12 / 非破坏性）
- 本报告不含任何 Mock 通过、断言删除、skip 扩张或未验证功能的 PASS 标记

---

## 1. 实际修改文件清单

| # | 文件 | 变更性质 | 说明 |
| --- | --- | --- | --- |
| 1 | `apps/api/src/providers/provider-registry.ts` | 源码修复（DI） | `airwallex: AirwallexAdapter` → `@Inject(AirwallexAdapter) airwallex`。隐式类型令牌在 tsc 下由 `design:paramtypes` 提供，在 esbuild/SWC 测试编译下为空，导致 `ProviderRegistry` 注入 `undefined`，运行时 `Cannot read properties of undefined (reading 'providerId')`。显式令牌与隐式令牌指向同一 class 对象，生产语义不变。 |
| 2 | `apps/api/src/buyer/buyer-checkout.runtime.integration.test.ts` | 测试门禁显式化 | 原门禁仅 `GCOS_RT_INTEGRATION=1`，把 0016 缺失导致的首次 INSERT 失败伪装成"无法运行"。门禁改为 `GCOS_RT_INTEGRATION=1 && GCOS_BUYER_SESSION_SCHEMA=1`，注释写明真实依赖是 **0016**（`buyer_session`/`buyer_claim_rate`/`buyer_audit_log`）。 |
| 3 | `apps/api/src/db/test-db.config.ts` | 隔离库白名单（附加项） | 新增 `BUYER_CHECKOUT_RT_TEST_DB_NAME = 'gcos_buyer_rt_006'` 并加入 `ALLOWED_TEST_DB_NAMES`，做法与既有 `PHASE7_MFA_TEST_DB_NAME` / `OWNER_LIFECYCLE_AUDIT_TEST_DB_NAME` 完全一致，附注说明该库 = `s2_test` + 0016 + 0019 + 0020，仅用于 buyer 运行时路径。 |

本轮未新增业务代码、未新增/修改任何迁移、未改动 DTO/权限/API 契约、未触碰冻结区（`payment-state-machine.ts` 三哈希、退款语义、`fact.to` 履约出口）。

> 上一轮（B 阶段）已随基线备份入库的变更（本报告不复述其实现细节，仅在其基础上验收）：
> `infrastructure/db/0045_platform_owner_revoke_session_privilege.sql`(+down)、`apps/api/src/platform/owner-revoke-grant.static.test.ts`、`apps/api/src/providers/adapters/airwallex.adapter.ts`（`@Injectable()`+`@Optional()@Inject`）、`scripts/audit_definer_table_privileges_v1.py`。

## 2. 每项修改对应的 PRD Requirement ID

| 修改 | PRD / 需求归属 | 绑定结论 |
| --- | --- | --- |
| #1 ProviderRegistry DI | 无业务需求变更 | **不绑定 Requirement ID**。这是同一令牌的显式化，生产环境（tsc 编译）注入结果逐字节等价，不改变任何 PRD 行为分支。 |
| #2 buyer RT 门禁 | 无业务需求变更 | **不绑定 Requirement ID**。仅把"测试何时可以运行"从隐含依赖改为显式依赖，不改变功能。 |
| （基线）0045 | 平台所有者生命周期安全（矩阵 `E-*` 安全组） | 属安全加固，非新增需求；`E` 组原有条目状态不变。 |

诚实声明：本任务**未**完成 136 条 PRD 需求的逐条 ID 重绑。原因是本轮全部变更均为测试/DI 基础设施层，无业务行为差异；把基础设施变更强行挂到 Requirement ID 上属于伪造追溯。136 条的 DONE/PARTIAL/NOT_IMPLEMENTED/BLOCKED 分布仍以 `docs/unified-completion-input/` 的既有映射为准，本报告不覆盖、不改写该矩阵。

## 3. 修改前后行为对比

| 场景 | 修改前 | 修改后 | 证据 |
| --- | --- | --- | --- |
| AppModule 在 esbuild/SWC 下实例化付款 Provider 图 | 抛 `TypeError: Cannot read properties of undefined (reading 'providerId')`，套件整体 skip，缺陷被隐藏 | Provider 图正常实例化，`airwallex.providerId` 可读 | 修改后同命令下错误变为 `relation "buyer_order" does not exist`，证明 DI 已解析成功、执行已推进到 SQL 层 |
| buyer RT 4 项 | 静默 skip（原因不可见） | skip 且原因显式为 `GCOS_BUYER_ORDER_SCHEMA` 未置位 = 0043 未授权 | 测试文件注释 + 门禁常量 |
| 生产 DI 语义 | `design:paramtypes` 注入 AirwallexAdapter | 显式令牌注入同一对象 | `tsc --noEmit` PASS、`eslint` PASS、providers 8 项测试 PASS |

**风险与回退**：`@Inject(Class)` 与 `emitDecoratorMetadata` 生成的令牌是同一引用，Nest 解析路径一致；回退只需删除装饰器一行。

## 4. 测试总数 / PASS / FAIL / SKIP

权威单次运行（`gcos_mvp05_s2_test`，`RUN_DB_TESTS=1`，`GCOS_RT_INTEGRATION=1`，Redis `127.0.0.1:16379`）：

```text
TOTAL     1227
PASS      1126
FAIL      0
SKIP      101
```

跨库合并去重（叠加仅能在专用库运行的 MFA 7 项、unified PG 8 项，均已单独实测通过）：

```text
TOTAL     1227
PASS      1141
FAIL      0
SKIP      86
```

静态门禁：`typecheck` PASS（api + worker）、`lint` PASS、`nest build` PASS。

## 5. 每个 SKIP 的具体原因（101 项，逐组可复核）

| 组 | 项数 | 触发门禁（源码位置） | 真实原因 | 分类 |
| --- | --- | --- | --- | --- |
| order | 32 | `order/order.service.test.ts:29-33` 三重门禁 `RUN_DB_TESTS && RUN_S3_TESTS && RUN_SCAN_TESTS` | 需要 MinIO（S3）与 ClamAV 同时在线 | ENVIRONMENT |
| platform | 31 | `platform/platform.service.test.ts:32-36` 同上三重门禁 | 同上 | ENVIRONMENT |
| files | 17 | `files/file.service.test.ts:37-41`（15 项）、`files/clamav-timeout.test.ts:32-36`（2 项） | 同上；其中 2 项专测扫描超时行为 | ENVIRONMENT |
| unified | 8 | `unified/unified-postgres.integration.test.ts:26` `UNIFIED_PG_RUNTIME=1` | 需要统一 PG 专用库；已在专用库实测 8/8 PASS | ENVIRONMENT（已另行验证） |
| auth | 7 | `auth/mfa-real-flow.runtime.integration.test.ts:17` | 需要 MFA 专用库；已在专用库实测 7/7 PASS | ENVIRONMENT（已另行验证） |
| buyer | 4 | 本报告 §1 #2 | 默认基线库 `s2_test` 缺 **0016**（`buyer_session`）。已在隔离库 `gcos_buyer_rt_006`（= s2_test + 0016 + 0019 + 0020）实测：4 项可执行，不再是"无法运行"；残留 1 处 harness/DI 缺口（见 §7） | TEST_INFRASTRUCTURE |
| cart | 2 | `cart/cart.postgres.integration.test.ts:345,349` `it.skip` | 设计性 NOT APPLICABLE：冻结的 `0014` 无 cancelled→active 守卫、无 `updated_at` 触发器 | DESIGN_NA |

**本机无法补齐 MinIO/ClamAV 的客观证据**（不是"不想做"）：

```text
$ docker pull minio/minio:latest
Error response from daemon: pull access denied for minio/minio,
repository does not exist or may require 'docker login'

$ docker images
redis:7-alpine
postgres:16.6
```

本地仅有两个镜像，registry 不可达 → 63 项 S3/scan 测试无法在隔离环境启动真实依赖。用进程内 S3/AV 替身让它们变绿属"Mock 冒充商业功能"，本报告拒绝。

## 6. 真实数据库持久化证据

**已验证为真持久化的路径**（对真实 PostgreSQL 连接池执行，非内存替身）：

| 模块 | 证据 | 表 |
| --- | --- | --- |
| cart | `cart.postgres.integration.test.ts`（真实 CAS 并发，`compareAndSave` 双写竞争） | `cart` / `cart_item` |
| product / store / website | `product.service` 22、`store.service` 5、`website` 94（含 W2 与公开站点） | `product` / `store` / `website` |
| merchant | 42 项（含团队、onboarding、退款受理） | `membership` / `merchant_onboarding` / `merchant_onboarding_event` / `merchant_profile` |
| identity / auth | 68 + 101 | `app_user` / `session` / `platform_role` |
| platform | 40（`platform-owner-bootstrap` 11/11 含 0045 修复后） | `platform_role` / `platform_session` |
| refund | 65（领域状态机 + 端口 + 证据） | **运行态未验证**：持久化实现存在（`0025` SECURITY DEFINER 函数 + `postgres-refund.repository.ts`），但验证库未应用 `0025`，`refund_request` 等 6 表不在库中 |

**必须如实说明的两处"看起来持久化、实际存在断点"**：

1. `merchant_team` 的审计写入指向 `public.merchant_permission_audit`（定义于 `0037`），但该表在 `gcos_mvp05_s2_test`（36 表）与 `gcos_mvp05_rt_down_test`（53 表）**均不存在** → 团队审计在当前任何可运行库上写入必失败。集群内**没有任何一个库是"全量迁移 126 表"的等价物**。
2. **验证库结构严重偏窄，是本轮最重要的发现之一**：`gcos_mvp05_s2_test` 仅 36 表、`gcos_mvp05_rt_down_test` 仅 53 表，而全量迁移产出约 126 表。缺 `0025`（退款 6 表）、`0037`（`merchant_permission_audit`）、`0016`（`buyer_session`/`buyer_claim_rate`/`buyer_audit_log`）等。因此"65 项退款测试通过"只证明**领域与端口逻辑**正确，**不证明退款落库**。集群内没有任何库等价于全量迁移结构。
3. `fulfillment` 与 `merchant_entity_binding` 的 postgres 仓储依赖 `service_order` / `merchant_entity_binding`，二者由 **0043** 创建且未执行；两者默认模式仍为 `memory`（`FULFILLMENT_PERSISTENCE_MODE` / `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE` 默认 `memory`，非法值 fail-closed）。

## 7. 三侧 E2E 证据（PARTIAL）

在真实进程上完成权限边界矩阵（克隆库 `gcos_local_dev_001`，`node dist/main.js`，验证后已 drop）：

```text
GET  /api/v1/health/live           200   服务存活
GET  /api/v1/orders                401   AUTH_UNAUTHENTICATED
GET  /api/v1/platform/ledger       401   AUTH_UNAUTHENTICATED
GET  /api/v1/buyer/session         401   AUTH_UNAUTHENTICATED
GET  /api/v1/files                 401   AUTH_UNAUTHENTICATED
POST /api/v1/buyer/checkout        401   写接口未认证一律拒绝
POST /api/v1/files/upload-intent   401   写接口未认证一律拒绝
GET  /api/v1/platform/orders/X/detail 401
```

顺带取得三项 fail-closed 控制证据（缺配置即拒绝启动，不降级）：

```text
RATE_LIMIT_KEY_SECRET_REQUIRED
GCOS_DB_PROFILE must explicitly select a database profile (+ ISOLATED_TEST_PROFILE_NOT_SUPPORTED_BY_RUNTIME_POOL)
The selected database name is forbidden for this profile   ← 运行时池禁止直连测试库
APP_DB_USER / POSTGRES_HOST must be explicitly set
```

**未完成部分（不伪装为 PASS）**：

- Buyer 全链路（会话→报价→checkout→订单读取）：已把阻塞从"表不存在"精确到"1 处 harness 缺口"。在 `gcos_buyer_rt_006` 上 4 项全部进入真实执行，全部返回 500，根因 `TypeError: Cannot read properties of undefined (reading 'get')`（被 `AllExceptionsFilter` 吞掉栈，尚未定位到 file:line）。已排除 `BuyerCheckoutService`（pool 显式 `@Inject`）、`GuestOrderTrustAnchorService`（pool 显式 `@Inject`）、`BuyerSessionService`（pool 显式 `@Inject`）三处构造依赖。**该 500 是测试已执行后的真实失败，不是 PASS，也不是环境跳过。**

最可能根因（待验证，不作结论）：`RateLimitGuard` 的 `overrideGuard` 未覆盖到实际执行的守卫实例，真实守卫以未初始化的限流存储运行，`store.get(...)` 命中 `undefined`。旁证：同一轮全量运行的其他套件日志出现 `ERROR [RateLimitGuard] Rate-limit store unavailable for endpoint auth-login`，且错误文本正是 `reading 'get'`。验证方式：在该套件内注入限流存储或断言守卫实例来源；命中后 4 项应可直接转 PASS。
- Merchant / Platform 业务 E2E（订单详情、风险、SLA、事件）：三重门禁未满足（MinIO+ClamAV）。
- 前端真实交互：本轮未启动 Web 端浏览器验收，无证据，标记 NOT_RUN。

## 8. RLS / 权限 / 安全回归证据

- 40 个测试文件包含租户隔离或 RLS 断言，全部执行且 0 失败（`db` 53、`common` 64 含取消/授权守卫）。
- 平台侧越权：`platform-owner-bootstrap` 11/11 PASS，含 0045 修复后的真实 owner 撤销（A/B 对照见 `GCOS_DEF_OWNER_REVOKE_GRANT_REPORT.md`）。
- 权限矩阵回归：零凭据访问 6 条受保护路由全部 401，无 200 泄漏（§7）。
- 冻结区三哈希未变（`session.guard` / `platform.guard` / `PAY-SM`）；`payment.ts` / `webhook.ts` / `amount.ts` 未修改。
- 0045 本身为列级最小授权（`SELECT (user_id, revoked_at)`），未引入表级 SELECT、未授予 INSERT/DELETE；配套静态测试锁定形态，防止后续被删改。

## 9. 尚未实现的商业功能（按任务书 A–G 逐组核对）

| 组 | 已具备 | 缺失 / 未闭合 |
| --- | --- | --- |
| A 商品与购买 | 商品列表/详情/创建/改价/上下架（`product.controller`）；订单列表/分页/详情（`order.controller`）；下单经 `buyer/orders` 与 checkout | 公开站点按 `public_website_index.slug` 独立解析（与 `store.slug` 无耦合），未假设两者相等；商品/店铺按 id 关联。缺端到端下单证据（依赖 0043 fixture） |
| B Buyer 订单中心 | 会话、checkout、claim 领取、身份链接、**履约读取 B-03**；退款申请入口 `refund-buyer.controller` 两条路由存在（DR-REF 语义冻结） | **无 Buyer 订单列表 / 详情 API**（只有 fulfillment 读取，无 `GET orders`）；订单实体需 `buyer_order`（0043）；退款落库代码齐备（`0025` 函数）但表不在验证库，运行态未证明 |
| C 数字商品交付 | 商户侧文件 6 条接口（上传意图/确认/列表/详情/下载 URL/重扫）；**买家侧履约读取 `GET /buyer/orders/:orderNo/fulfillment`（B-03）**，在租户 RLS 下只读 `delivery_entitlement`（`order_access` 表同库存在），返回 `fileId` 等权威事实 | 买家侧**授权下载**接口缺失（只给 fileId，无一次性下载凭据/直链签发）；扫描依赖 ClamAV；`service_order` 类交付记录依赖 0043 |
| D Cart 与 Checkout | 创建、并发 CAS、恢复、合并、结账前商品/价格/币种校验 | `compareAndSave` 已复核（见下），无缺口 |
| E Fulfillment / Binding | 状态机、postgres 仓储、控制器、fail-closed 模式开关 | 表由 0043 创建 → 持久化与真实 API 无法验证；默认 memory |
| F 商户账户与团队 | 成员、邀请（创建/接受/重发）、权限、审计、step-up 路由齐备；`membership` 真实写入 | 审计表 `merchant_permission_audit` 在当前库缺失；邀请邮件为 `INTERNAL_SIMULATION` |
| G W3 模板中心 | `website/template.service.ts` + `template-gallery.ts` + website 控制器内联（`@Optional TemplateService`），复用 W1/W2 同一内核 | 模板导入/保存的持久化与精选 API 未与前端联调取证 |

**Cart 特殊核验（任务书点名）**：`cart.postgres.ts:349` 现为

```text
SELECT … WHERE id=$1 AND tenant_id=$2 AND version=$3 FOR UPDATE
UPDATE … SET status=$3, version=$4 WHERE id=$1 AND tenant_id=$2 AND version=$5
参数：[cart.id, tenantId, status, String(next), String(expected)]   ← 5 占位 5 参数，WHERE 比 expected
```

`cart.postgres.test.ts:262/289` 断言"按 expected 加锁、写 next"与"零行 CAS 冲突不覆盖"，`cart.postgres.integration.test.ts:211-212` 为真实库双并发；cart 53 项 PASS、0 失败，无回归。

## 10. 需要数据库迁移或外部授权的阻断项（不执行，仅给最小方案）

| # | 阻断项 | 阻断原因 | 最小化变更方案 | 影响面 / 风险 | 授权类型 |
| --- | --- | --- | --- | --- | --- |
| 1 | `service_order` / `service_profile` / `merchant_entity_binding` | **0043 未授权未执行**，集群内无任一库含这些表 | 按 0043 既有 Up 原样执行（不改内容），先在生产隔离库演练 Up→验证→Down | 解锁 C/E 两组的服务型履约与实体绑定；风险集中在 0043 的 DEFINER reader 与 RLS 策略 | 迁移授权 |
| 2 | 验证库结构缺 0016/0019/0020/0025/0029/0037 等（`buyer_session`、`refund_request`、`merchant_permission_audit`、`gcos_buyer_order_list` 等） | 现有基线库仅 36/53 表，全量迁移约 126 表 | 构建"全量迁移 −0043/0044"的隔离验证库（`0001..0042` + `0045`），逐条应用既有迁移脚本 | 仅测试环境；**不写任何新 SQL**，不改产品代码 | 测试环境授权 |
| 3 | 文件上传/扫描/授权下载真实链路 | 本机无 MinIO/ClamAV 镜像且 registry 不可达 | 提供离线镜像 tar，或开放 registry 拉取 | 解锁 63 项 order/platform + 17 项 files；不涉及产品代码 | 环境授权 |
| 4 | 争议、工单、通知偏好 | `ops_dispute` / `ops_ticket` / `notification_preference` 在任何库都不存在；退款 `0025` 表存在实现但不在验证库 | 先按 #2 建全量库验证既有 `0025`；新子系统需 **0046**（本任务明确未授权）并先出冻结边界影响分析 | 退款语义冻结，必须先评审 | 新建迁移授权 |
| 5 | 订阅/用量/事故（0044） | 0044 未执行 | 与 #1 同法演练 | E4 SLA/事故闭环 | 迁移授权 |

## 11. 当前商业发布判定

```text
COMMERCIAL RELEASE: NOT_READY
```

依据不是测试通过率（1126/1227 全绿），而是：买方订单中心与数字交付的持久化接口不存在（0043 阻塞）、文件安全链路无可信环境验证、商户团队审计目标表缺失、三侧业务 E2E 仅完成权限边界矩阵。

## 12. 下一步唯一最重要的剩余阻断项

**构建"全量迁移 −0043/0044"隔离验证库（`0001..0042` + `0045`），它不需要任何新授权以外的权限，却能一次性把本轮所有"运行态无法证明"变成"可证明"。**

理由（本轮实测）：现有两个基线库分别是 36 表和 53 表，而全量迁移约 126 表。缺的不是某一项，而是 `0016`（买家会话）、`0019`/`0020`（checkout_attempt、信任锚）、`0025`（退款 6 表）、`0029`（`gcos_buyer_order_list`）、`0037`（`merchant_permission_audit`）。本轮已用 `gcos_buyer_rt_006` 证明：补上 `0016 + 0019 + 0020` 后，buyer RT 从"完全跳过"变成"4 项真实执行"，剩余只有 1 处 500。这就是杠杆点——**一个正确构建的验证库能把 B/C/E/F 四组的"未验证"批量转为"已验证/已定位"**。

它之后的商业阻断项仍是 `0043`（`service_order`/`service_profile`/`merchant_entity_binding`），但那是产品决策，不该在验证地基还歪着的时候先做。并行项：提供离线 MinIO/ClamAV 镜像，解锁 80 项 S3/scan 测试。
