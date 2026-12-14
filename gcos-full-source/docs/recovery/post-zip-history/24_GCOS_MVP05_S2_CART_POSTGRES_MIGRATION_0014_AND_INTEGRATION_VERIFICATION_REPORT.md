# GCOS MVP-05 S2 Cart PostgreSQL Migration 0014 and Integration Verification Report

- 任务编号：`GCOS-MVP05-S2-CART-POSTGRES-MIGRATION-AND-INTEGRATION-VERIFICATION-001`
- 任务序号：24
- 优先级：P0
- 授权性质：FOUNDER-AUTHORIZED ISOLATED DATABASE MIGRATION AND INTEGRATION VERIFICATION
- 授权状态：APPROVED（2026-11-28）
- 执行日期：2026-11-28
- 目标数据库：`gcos_mvp05_s2_test`
- 容器：`gcos-mvp05-s2-pg16-test`
- 本机连接：`127.0.0.1:55432`
- 最终状态：**BLOCKED — MIGRATION 0014 UP FAILED；目标库缺少 0001–0013 基础对象**

## A. 任务信息与授权范围

创始人授权本轮在一次性隔离 PostgreSQL 测试数据库中：

- 执行 Migration 0014 Up；
- 验证 Cart / Cart Item 运行态对象、RLS、约束与权限；
- 执行 19A T1–T12；
- 执行必要回归测试；
- 创建并清理本轮测试数据；
- 输出完整报告与原始证据。

本授权**不适用于**其他数据库，也**不授权** Migration 0014 Down、修改 0001–0013、修改 0014、切换 CartModule、修改支付/Provider/Fee/Ledger、连接生产或云端数据库、清理容器或数据卷。

实际执行严格遵守上述边界。Migration 0014 Up 失败后，按任务书第三节“若 Migration 失败则停止后续测试”立即停止。

## B. 执行环境与数据库身份

执行前重新检查，未仅凭 23 号环境准备报告认定状态有效。

| 项目 | 实测结果 | 证据 |
|---|---|---|
| Docker daemon | `29.9.3|docker-desktop` | `M25_PREFLIGHT_DOCKER_INFO.log` |
| 容器存在且运行 | `7078212b61c2...|running|healthy` | `M25_PREFLIGHT_CONTAINER_STATE.log` |
| 端口绑定 | `{"5432/tcp":[{"HostIp":"127.0.0.1","HostPort":"55432"}]}` | `M25_PREFLIGHT_PORTS.log` |
| PostgreSQL 版本 | `16.6 (Debian 16.6-1.pgdg120+1)` | `M25_PREFLIGHT_SERVER_VERSION.log` |
| 管理连接身份 | `gcos_mvp05_s2_test|gcos_test_admin` | `M25_PREFLIGHT_DB_IDENTITY.log` |
| 本机应用连接身份 | `APP_CONNECT_OK gcos_mvp05_s2_test gcos_test_app` | `M25_PREFLIGHT_HOST_APP_CONNECT.log` |
| 测试应用账户 | `gcos_test_app|t|f|f|f|f`：可登录、非 SUPERUSER、无 BYPASSRLS、无 CREATEDB/CREATEROLE | `M25_PREFLIGHT_ROLE_CHECK.log` |
| `gcos_app` 角色 | NOT FOUND；仅发现 `gcos_test_admin`（superuser）与 `gcos_test_app` | `M25_PREFLIGHT_ROLES_ALL.log` |
| `public` schema 对象 | 执行前为空：无表、视图、物化视图或序列 | `M25_PREFLIGHT_PUBLIC_OBJECTS_FIXED.log` |
| `public.gcos_tenant_id()` | NOT FOUND | `M25_PREFLIGHT_TENANT_FUNC.log` |

结论：容器、版本、端口、数据库名与应用账户身份均可证明符合 24 号任务目标；但目标库是 23 号任务新建的空白库，**尚未具备 0014 依赖的 0001–0013 基础 schema、角色与函数**。

## C. 六项关键文件 SHA-256 核验

六项均从当前工作区实际读取并计算，全部与 21 号正式报告记录一致。

| 文件 | 预期 SHA-256 | 实际结果 |
|---|---|---|
| `infrastructure/db/0014_cart.sql` | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` | SAME |
| `infrastructure/db/0014_cart.down.sql` | `16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4` | SAME |
| `apps/api/src/cart/cart.postgres.ts` | `0f411613ad1a6e1fcdaa6a5a524436ec2689998217ee55accd84704fd8cafae6` | SAME |
| `apps/api/src/cart/cart.postgres.test.ts` | `c69d25114fa12fc18d6b68d3dde862f59f4f7b22a972620783a6f7f4418b151b` | SAME |
| `apps/api/src/cart/cart.postgres.integration.test.ts` | `9670db513104ebca757cb11eed13edd7bf5bff963704c7c38f74a604a76770b2` | SAME |
| `docs/recovery/post-zip-history/19A_MVP05_S2_CART_POSTGRES_INTEGRATION_TEST_PLAN.md` | `19e2cbc545a0c3bfaf0f155ca5af5ceeb94b6513583fe8c789cdbe7ab1c0136f` | SAME |

证据：`GCOS_BACKUP_SYSTEM/M25_SIX_BASELINE.csv`。

## D. 冻结文件 SHA-256 核验

- 基础冻结基线：`M22_BASELINE_SHA256.csv`，42 项；当前重算 42/42 SAME，0 差异。证据：`M25_FROZEN_SHA256.csv`。
- 扩展冻结核验：`M24_AFTER_SHA256.csv` 作为本任务前快照，额外核验 39 项，39/39 SAME，0 差异。证据：`M25_EXTRA_FROZEN_SHA256.csv`。
- 覆盖包括：`docs/07_OPENAPI_P0.yaml`、`cart.module.ts`、`cart.service.ts`、`cart.domain.ts`、`quote.service.ts`、`quote.service.test.ts`、`gcos_quote_order_finalize` 相关 SQL（0013 patch）、支付状态机、FeeCalculator、Ledger 校验脚本，以及全部 0001–0013 SQL 文件。
- 本轮未静默修改任何冻结文件、Migration、治理文件、支付或 Quote 核心实现。

## E. Migration 0014 Up 执行证据

仅在 C/D 节全部通过后执行一次。

| 项目 | 结果 |
|---|---|
| 执行文件 | `infrastructure/db/0014_cart.sql` |
| Migration SHA-256 | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` |
| 开始时间 | `2026-11-28T13:22:37+08:00` |
| 结束时间 | `2026-11-28T13:22:38+08:00` |
| 执行命令 | `docker exec -i <container> sh -c '. /docker-entrypoint-initdb.d/db.env; PGPASSWORD="$POSTGRES_PASSWORD" psql -v ON_ERROR_STOP=1 -U gcos_test_admin -d gcos_mvp05_s2_test' < infrastructure/db/0014_cart.sql` |
| 退出码 | **3** |
| stdout | `BEGIN` |
| stderr | `ERROR: relation "public.product" does not exist` |
| 错误位置 | 0014 §0 的 `DO $$ ... $$` 块，第 5 行 `conrelid = 'public.product'::regclass` |
| 事务结果 | 已回滚；执行后 `public` schema 仍为空 |
| 原始日志 | `GCOS_BACKUP_SYSTEM/M25_MIGRATION_UP.log`、`M25_MIGRATION_UP_RESULT.json` |
| 执行后对象日志 | `GCOS_BACKUP_SYSTEM/M25_MIGRATION_POST_OBJECTS.log` |

错误原文：

```text
ERROR:  relation "public.product" does not exist
LINE 5:          AND conrelid = 'public.product'::regclass
                                ^
QUERY:  to_regclass('public.product') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'product_id_store_tenant_uq'
         AND conrelid = 'public.product'::regclass
     )
CONTEXT:  PL/pgSQL function inline_code_block line 3 at IF
```

失败原因：目标库未执行 0001–0013，因此 `public.product`、`public.tenant`、`public.store`、`public.quote`、`public.gcos_tenant_id()` 与 `gcos_app` 角色均不存在。0014 §0 的 DO 块虽然用 `to_regclass()` 做存在性判断，但同一查询中的 `'public.product'::regclass` 常量在 PL/pgSQL 解析阶段即要求对象存在，导致守卫未能生效。

未执行 Migration Down；未修改 0014；未自动重试；未补跑 0001–0013。

## F. Migration 运行态对象验证

因 Migration 0014 Up 失败且事务回滚，以下项目全部 **NOT RUN**，不得解释为 PASS。

| 检查项 | 结果 |
|---|---|
| `public.cart` 表结构与列类型 | NOT RUN（对象不存在） |
| `public.cart_item` 表结构与列类型 | NOT RUN（对象不存在） |
| `cart_active_buyer_uq` / lookup / item 索引 | NOT RUN |
| 主键、复合唯一键、store/tenant 复合 FK、quote/tenant FK | NOT RUN |
| quantity 1–99、金额非负、BIGINT 安全边界、币种正则、version 边界 | NOT RUN |
| `cart` / `cart_item` RLS ENABLE | NOT RUN |
| `cart` / `cart_item` FORCE ROW LEVEL SECURITY | NOT RUN |
| `cart_isolation` / `cart_item_isolation` 策略 | NOT RUN |
| `gcos_app` DML 权限 | NOT RUN；且 `gcos_app` 角色当前不存在 |
| 应用账户无 BYPASSRLS | 账户身份层面已验证；表级 RLS 行为未验证 |

## G. T1–T12 PostgreSQL 集成测试

按任务书第三节强制停止条件，Migration 失败后不得进入 T1–T12。全部 **NOT RUN**，没有解除 `describe.skip`，没有创建 fixture，没有运行数据库集成套件。

| 编号 | 验证内容 | 结果 | 说明 |
|---|---|---|---|
| T1 | RLS / Tenant 隔离 | NOT RUN | Migration 失败后停止 |
| T2 | Active Cart 唯一性 | NOT RUN | 同上 |
| T3 | CAS / Version 并发更新 | NOT RUN | 同上 |
| T4 | Merchant / 跨租户商品写入隔离 | NOT RUN | 同上 |
| T5 | 金额数据正确性 | NOT RUN | 同上 |
| T6 | Quote 状态与应用层规则 | NOT RUN | 数据库层与应用层均未验证 |
| T7 | Q-A / Quote Finalize 消费边界 | NOT RUN | 未验证；Cart 不校验凭证，门禁在 finalize |
| T8 | Cart 状态转换规则 | NOT RUN | 19A 明确：trigger 未授权时此项应为 NOT APPLICABLE；0014 未创建 trigger |
| T9 | `updated_at` 更新行为 | NOT RUN | 同上；不得把 Repository 应用层写 `now()` 描述为 DB trigger PASS |
| T10 | checkout-input 只读行为 | NOT RUN | 未产生/验证任何 order/payment 行 |
| T11 | RLS 负向隔离 | NOT RUN | 未使用应用账户执行负向 UPDATE/DELETE |
| T12 | BIGINT > 2^53 安全处理 | NOT RUN | DB CHECK 未实际执行；Fake Pool 单测不等价于真实 DB 验证 |

## H. 必要回归测试

因 Migration 失败触发停止条件，本轮**未执行**以下回归测试。历史 17/18/19 号 PASS 不得替代本轮证据。

| 测试 | 结果 |
|---|---|
| Cart Repository 单元测试 | NOT RUN |
| Cart Service 测试 | NOT RUN |
| Quote 测试 | NOT RUN |
| API 全量测试 | NOT RUN |
| TypeScript typecheck | NOT RUN |
| ESLint | NOT RUN |
| Shared 测试 | NOT RUN |
| API contract 测试 | NOT RUN |
| Cart domain 测试 | NOT RUN |

## I. 测试数据创建与清理

- 未创建 Cart / Cart Item / Product / Quote / Tenant / Store fixture。
- 未写入任何业务测试数据。
- 未清理任何数据库对象、表、索引、策略或角色。
- Migration 失败后已确认 `public` schema 为空，事务无残留。
- 容器与数据卷保持原状，未清理、未删除。

## J. 原始命令、退出码与日志路径

| 证据类型 | 路径 |
|---|---|
| 预检汇总 | `GCOS_BACKUP_SYSTEM/M25_PREFLIGHT.json` |
| Docker / 容器 / 端口 | `M25_PREFLIGHT_DOCKER_INFO.log`、`M25_PREFLIGHT_CONTAINER_STATE.log`、`M25_PREFLIGHT_PORTS.log` |
| 版本 / 数据库身份 | `M25_PREFLIGHT_SERVER_VERSION.log`、`M25_PREFLIGHT_DB_IDENTITY.log`、`M25_PREFLIGHT_HOST_APP_CONNECT.log` |
| 角色与基础对象 | `M25_PREFLIGHT_ROLE_CHECK.log`、`M25_PREFLIGHT_ROLES_ALL.log`、`M25_PREFLIGHT_PUBLIC_OBJECTS_FIXED.log`、`M25_PREFLIGHT_TENANT_FUNC.log` |
| 六项基线 | `M25_SIX_BASELINE.csv` |
| 冻结文件 | `M25_FROZEN_SHA256.csv`、`M25_EXTRA_FROZEN_SHA256.csv` |
| Migration Up | `M25_MIGRATION_UP.log`、`M25_MIGRATION_UP_RESULT.json` |
| 执行后对象 | `M25_MIGRATION_POST_OBJECTS.log` |

所有密码均通过容器内环境变量或宿主进程环境注入，未写入命令日志、报告或工作区文件。

## K. 安全边界审计

| 审计项 | 结果 |
|---|---|
| 是否执行 Migration 0014 Up | 是，一次，EXIT=3 |
| 是否自动重试 Migration | 否 |
| 是否执行 Migration 0014 Down | 否 |
| 是否修改 0014 Up/Down 或 0001–0013 | 否 |
| 是否补跑 0001–0013 | 否，未授权 |
| 是否执行 T1–T12 | 否 |
| 是否运行回归测试 | 否 |
| 是否切换 CartModule | 否，仍为 InMemory 绑定 |
| 是否修改 GCOS 业务源码/治理文件 | 否 |
| 是否修改支付/Provider/Fee/Ledger | 否 |
| 是否连接生产、云端或真实商户数据库 | 否 |
| 是否执行真实支付/退款 | 否 |
| 是否授予 SUPERUSER / BYPASSRLS 或关闭 RLS | 否 |
| 是否使用管理员账户代替应用账户做 RLS PASS | 否；RLS 测试未运行 |
| 是否清理容器/数据卷或删除数据库对象 | 否 |
| 是否输出明文密码 | 否 |
| 是否伪造数据库 PASS | 否 |

## L. 未解决问题与风险

1. **基础 schema 缺失**：23 号创建的是空白测试库；0014 依赖的 0001–0013 未执行，导致 Migration 无法成功。
2. **角色边界不一致**：0014 授权对象是 `gcos_app`，当前库只有 `gcos_test_app`；即使修复 DO 块，GRANT 仍会因角色不存在失败。
3. **0014 DO 块存在可移植性缺陷**：`'public.product'::regclass` 在守卫条件解析阶段即被求值，不能用于“表不存在则跳过”的场景。
4. **T8/T9 验证层级限制**：19A 明确 trigger 未授权时 T8/T9 为 NOT APPLICABLE；0014 未创建 trigger，后续不得把应用层行为冒充 DB trigger PASS。
5. **不可由本报告推导 Repository 通过**：真实数据库运行验证尚未发生；Fake Pool 单测与静态检查均不能替代。

## M. 最终状态与下一阶段建议

**最终状态：BLOCKED — MIGRATION 0014 UP FAILED；目标库缺少 0001–0013 基础对象。**

这不是完整 PASS，也不是 PARTIAL PASS；T1–T12 与回归测试均为 NOT RUN。

对“GCOS Cart PostgreSQL Repository 是否已经通过真实数据库运行验证？”的明确回答：**否，尚未通过。**

下一阶段必须另行制定并获得创始人明确授权，建议至少包括：

1. 在一次性隔离库中按正式顺序准备 0001–0013 基础 schema、角色与函数，或提供等价的已初始化测试库；
2. 明确 `gcos_app` 与 `gcos_test_app` 的角色映射及最小权限方案；
3. 由创始人决定是否授权修正 0014 §0 的 `regclass` 守卫写法；
4. 重新核验六项与冻结文件基线；
5. 重新执行 0014 Up、运行态对象验证、T1–T12 与回归测试；
6. 本任务完成后立即停止，不自动进入上述任何步骤。

本报告只证明：环境身份可证明、文件基线匹配、Migration 0014 Up 已真实执行一次并因基础对象缺失失败，且失败后数据库无残留对象。
