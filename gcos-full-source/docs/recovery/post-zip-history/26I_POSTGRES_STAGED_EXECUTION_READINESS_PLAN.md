# GCOS 26I — PostgreSQL 分阶段执行准备与授权方案

- 文件：`26I_POSTGRES_STAGED_EXECUTION_READINESS_PLAN.md`
- 任务：`GCOS-MVP05-S2-POSTGRES-STAGED-EXECUTION-READINESS-001`
- 日期：2026-11-28
- 前置任务：26A–26H
- 类型：EXECUTION READINESS / DOCUMENTATION ONLY
- 目标：形成 PostgreSQL 隔离测试环境的分阶段 Migration、G12、应用连接和后续集成验证执行方案。
- 最终交付：可供创始人单独审阅和批准的执行授权文件。
- 状态：**DOCUMENTATION COMPLETE — AWAITING FOUNDER AUTHORIZATION**

> 本文件仅为执行准备与授权提案。它不连接数据库，不执行 SQL/Migration/G12/T1–T12，不修改源码、密码、容器、数据卷或备份，也不代表任何运行态 PASS。G0–G8 是执行规划阶段编号，不得与历史安全验收脚本 `postgres_security_acceptance.sql`（G12）混淆。

---

## 一、权限边界与本轮遵守情况

### 1.1 本任务允许

- 只读读取 26A–26H 报告、SQL、Migration、账本和现有测试环境记录；
- 整理已存在的 SHA、执行顺序、角色权限和测试证据；
- 编写执行计划、停止条件、风险清单、回滚与恢复方案；
- 设计 `gcos_app` 凭证注入和应用连接门禁方案；
- 提出下一阶段所需的独立授权文本。

### 1.2 本任务禁止

- 连接 PostgreSQL；
- 执行 SQL、Migration、G12、T1–T12；
- 启动、停止、重建或清理容器；
- 修改数据库、测试数据、数据卷；
- 修改任何 Migration、SQL、应用源码或密码配置；
- 轮换密码、写入环境变量、连接应用数据库；
- 切换 CartModule；
- 修改或删除历史审计报告及冻结文件；
- 删除或调整任何备份；
- 修复或改动任何执行对象。

### 1.3 实际遵守情况

| 禁止事项 | 本轮状态 |
|---|---|
| 连接 PostgreSQL | 未执行 |
| 执行 SQL / Migration / G12 / T1–T12 | 未执行 |
| 启动、停止、重建、清理容器或数据卷 | 未执行 |
| 修改数据库、测试数据、数据卷 | 未执行 |
| 修改 Migration、SQL、应用源码、密码配置 | 未执行 |
| 轮换密码、写入环境变量、应用连接 | 未执行 |
| 切换 CartModule | 未执行 |
| 修改或删除历史报告、冻结文件、备份 | 未执行 |
| 新增文件 | 仅本计划与 26I SHA 清单两份文档 |

---

## 二、必须先确认的基线

本轮直接读取真实文件并重算 SHA，不依赖任务总结或历史报告自述作为唯一证明。

### 2.1 关键文件 SHA 基线

| 项目 | 文件 | 大小(bytes) | 行数 | SHA-256 | 结论 |
|---|---|---:|---:|---|---|
| 26H 最终报告 | `docs/recovery/post-zip-history/26H_0015_INDEPENDENT_READONLY_AUDIT_REPORT.md` | 36,192 | 592 | `e62bc5e2089ff5c8b0757b9ffbe33f565d9de70742ab37aaadc79f46deedb5aa` | SAME |
| 0015 Up | `infrastructure/db/0015_security_definer_owner_hardening.sql` | 39,780 | 687 | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` | SAME |
| 0015 Down | `infrastructure/db/0015_security_definer_owner_hardening.down.sql` | 972 | 27 | `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699` | SAME |
| G12 | `infrastructure/db/postgres_security_acceptance.sql` | 27,357 | 555 | `335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f` | SAME |
| Migration 账本 | `infrastructure/db/postgres_migration_ledger_control.sql` | 26,706 | 585 | `1e9f4409a743c5f77eb888338056f6e39c69d96c086cb8904d66bc32958aff2d` | SAME |
| M26 冻结基线 | `GCOS_BACKUP_SYSTEM/M26_MIGRATION_SHA256.csv` | 3,631 | 31 | `1979941e52d6e5c0d33bf0c0254815f1b7e8c974b31c0cf4dd99cbee0778a587` | SAME |
| 0014a Up | `infrastructure/db/0014a_cart_guard_fix.sql` | 7,457 | 213 | `d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9` | SAME |
| 0014a Down | `infrastructure/db/0014a_cart_guard_fix.down.sql` | 4,978 | 145 | `101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107` | SAME |
| CartModule | `apps/api/src/cart/cart.module.ts` | 879 | 22 | `15058bf9df4348334c47bc4c22959cdb27d405196db7c9bfe2294f9cb9152d10` | 静态读取 |
| 21 号报告 | `21_GCOS_MVP05_S2_CART_POSTGRES_INTEGRATION_VERIFICATION_REPORT.md` | 9,018 | 173 | `3906faa9d265d8e152d88bb0e9e557a9ad3f5af76600787eb9fb9ef25bd743fd` | 历史读取 |
| 23 号报告 | `23_GCOS_POSTGRES_16_6_ISOLATED_TEST_ENVIRONMENT_PROVISIONING_REPORT.md` | 15,113 | 251 | `fa65ca77ba4206e9587024a3b2e1076f6e22e9d2969f90e2876f896960da2c2a` | 历史读取 |
| 24 号报告 | `24_GCOS_MVP05_S2_CART_POSTGRES_MIGRATION_0014_AND_INTEGRATION_VERIFICATION_REPORT.md` | 13,407 | 230 | `ccb452457fd9d576ad673c94ec7511b86dbe9e043d2171be2a97bf57040546cd` | 历史读取 |

### 2.2 0001–0014 原始迁移 30 个文件

- `M26_MIGRATION_SHA256.csv` 当前记录 30 行，覆盖 0001–0014 的 Up/Down；
- 本轮逐行读取真实文件并重算 SHA-256 与大小；
- 结果：30/30 SAME，无缺失、无 SHA 不一致、无大小不一致；
- 结论：冻结迁移基线未发生冲突。

### 2.3 0015 是否已登记到账本

账本 `postgres_migration_ledger_control.sql` 已包含：

- `0015_security_definer_owner_hardening:UP`，step_order `17`，expected_sha `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7`；
- `0015_security_definer_owner_hardening:DOWN`，step_order `983`，expected_sha `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699`。

两项注册 SHA 与本轮重算真实文件 SHA 一致。结论：0015 Up/Down 已登记，无冲突。

### 2.4 CartModule 当前绑定

`apps/api/src/cart/cart.module.ts` 静态读取结果：

- 仍导入 `InMemoryCartCatalog`、`InMemoryCartQuotes`、`InMemoryCartRepository`；
- `CART_REPOSITORY` 仍绑定 `useClass: InMemoryCartRepository`；
- 未发现 PostgreSQL Repository 绑定；
- SHA：`15058bf9df4348334c47bc4c22959cdb27d405196db7c9bfe2294f9cb9152d10`。

结论：CartModule 当前仍使用 InMemory Repository，未切换。

### 2.5 当前已知 PostgreSQL 测试环境与历史失败证据

本轮只读取历史报告，未检查当前运行态。

#### 23 号环境准备报告记录

- 官方镜像 `postgres:16.6`，固定 digest `postgres@sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36`；
- 容器 `gcos-mvp05-s2-pg16-test`，历史状态 `running|healthy`；
- 容器 ID `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273`；
- 端口仅绑定 `127.0.0.1:55432 -> 5432/tcp`；
- 独立卷 `gcos-mvp05-s2-pg16-test-data`；
- 测试库 `gcos_mvp05_s2_test`，历史 owner 为 `gcos_test_app`；
- `gcos_test_app` 历史属性：可登录、非 superuser、无 BYPASSRLS、无 createdb/createrole；
- 23 号 PASS 仅证明环境准备和本机引擎连接能力，不授权业务 Migration 或测试。

#### 21 号任务失败证据

- 21 号最终状态：`BLOCKED — ISOLATED POSTGRESQL ENVIRONMENT UNAVAILABLE`；
- 当时无可用 PostgreSQL 服务/端口监听，Docker daemon 不可用；
- 未连接数据库、未执行 0014、未解除 `describe.skip`、未执行 T1–T12；
- 不得以 21 号 BLOCKED 推断任何 Migration 运行态结论。

#### 24 号任务失败证据

- 24 号最终状态：`BLOCKED — MIGRATION 0014 UP FAILED；目标库缺少 0001–0013 基础对象`；
- 真实执行 `0014_cart.sql` 一次，退出码 `EXIT=3`；
- stderr：`ERROR: relation "public.product" does not exist`；
- 失败点：0014 DO 块中 `'public.product'::regclass` 在 PL/pgSQL 解析阶段即要求对象存在；
- 事务已回滚，执行后 `public` schema 仍为空；
- 未执行 Down、未自动重试、未补跑 0001–0013、未运行 T1–T12 或回归测试；
- 明确证明：0014 不能脱离 0001–0013 基础对象单独执行。

### 2.6 冲突检查结论

未发现文件、SHA 或历史状态冲突。

21 号 BLOCKED、23 号环境 READY、24 号 0014 失败属于时间顺序上的不同阶段：

1. 21 号时无可用隔离数据库；
2. 23 号准备好一次性隔离环境，但明确不授权业务 Migration；
3. 24 号在空白库中直接执行 0014，因缺少 0001–0013 前置对象失败；
4. 26H 静态审计通过后，26I 才进入分阶段执行方案设计。

本轮未对当前容器、卷、数据库做实时状态检查。任何执行前必须由 G1 重新只读确认。

---

## 三、Migration 完整执行顺序

### 3.1 17 步 UP 顺序基线

顺序必须严格取Migration账本，不允许按文件名自行排序。

| step_order | migration_id | file_rel | expected_sha256 |
|---:|---|---|---|
| 1 | `0001_auth_tenant` | `infrastructure/db/0001_auth_tenant.sql` | `fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d` |
| 2 | `0002_store` | `infrastructure/db/0002_store.sql` | `2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa` |
| 3 | `0003_file_object` | `infrastructure/db/0003_file_object.sql` | `23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4` |
| 4 | `0004_product` | `infrastructure/db/0004_product.sql` | `2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9` |
| 5 | `0005_file_scan_security` | `infrastructure/db/0005_file_scan_security.sql` | `b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87` |
| 6 | `0006_orders_delivery` | `infrastructure/db/0006_orders_delivery.sql` | `365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627` |
| 7 | `0007_platform_admin` | `infrastructure/db/0007_platform_admin.sql` | `75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7` |
| 8 | `0008_platform_owner_uniqueness` | `infrastructure/db/0008_platform_owner_uniqueness.sql` | `d9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c` |
| 9 | `0009_platform_owner_lifecycle` | `infrastructure/db/0009_platform_owner_lifecycle.sql` | `e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0` |
| 10 | `0010_platform_owner_audit_identity` | `infrastructure/db/0010_platform_owner_audit_identity.sql` | `b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94` |
| 11 | `0011_website_builder` | `infrastructure/db/0011_website_builder.sql` | `fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d` |
| 12 | `0012_website_public_index_acl` | `infrastructure/db/0012_website_public_index_acl.sql` | `4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51` |
| 13 | `0013_quote_fee` | `infrastructure/db/0013_quote_fee.sql` | `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` |
| 14 | `0013_quote_access_write.patch` | `infrastructure/db/0013_quote_access_write.patch.sql` | `08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4` |
| 15 | `0014a_cart_guard_fix` | `infrastructure/db/0014a_cart_guard_fix.sql` | `d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9` |
| 16 | `0014_cart` | `infrastructure/db/0014_cart.sql` | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` |
| 17 | `0015_security_definer_owner_hardening` | `infrastructure/db/0015_security_definer_owner_hardening.sql` | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` |

### 3.2 每步通用门禁

每一步在获得对应执行授权后，必须按以下顺序执行：

1. 查询账本注册：migration_id、direction、file_rel、expected_sha256、step_order 必须与上表一致；
2. 重算本地 SQL 文件 SHA-256 与大小，必须与账本 expected_sha256 一致；
3. 查询账本 applied 状态：目标 migration_key 不得为已应用；如已应用，停止并进入独立处置；
4. 执行前记录对象清单、角色清单、RLS 状态、关键函数签名；
5. 执行迁移，并完整保存命令、退出码、stdout、stderr、时间戳；
6. 执行后记录对象清单、账本 applied 状态、关键断言结果；
7. 任一 SHA、账本、SQL、对象、权限、RLS、函数签名或退出码异常，立即停止；
8. 不得自动跳过、自动补跑、自动 Down、自动修改 SQL 后重试。

证据中禁止写入任何数据库密码、连接口令或含凭证的环境变量值。

### 3.3 每步专项前置、检查与停止条件

| 步骤 | 执行前置条件 | 执行后检查 | 失败停止条件 | 证据与是否允许继续 |
|---:|---|---|---|---|
| 1 `0001_auth_tenant` | 目标库状态已知；无不明 schema/账本残留；迁移管理员身份已确认 | `gcos_app` 角色、tenant 基础对象、`gcos_tenant_id()` 存在；账本 UP 1 已登记 | 角色或 tenant 对象缺失；角色属性冲突；账本状态不明 | 保存角色/对象/账本快照；PASS 后仅允许进入 step 2 |
| 2 `0002_store` | step 1 PASS；tenant 依赖存在 | store 表、租户外键、RLS/策略和索引符合迁移定义 | 缺少 tenant 依赖；对象创建失败；RLS 状态异常 | 保存对象/约束/RLS 证据；PASS 后进入 step 3 |
| 3 `0003_file_object` | step 2 PASS；tenant/store 依赖存在 | file object 对象、策略、权限存在 | 对象或策略缺失；权限异常 | 保存 catalog 证据；PASS 后进入 step 4 |
| 4 `0004_product` | step 3 PASS | product 表、租户/store 复合唯一约束 `store_id_tenant_uq` 存在；0014 依赖条件满足 | 约束缺失或定义不符；RLS/策略失败 | 保存约束定义；PASS 后进入 step 5 |
| 5 `0005_file_scan_security` | step 4 PASS | file scan/security 对象、函数和权限存在 | 安全扫描对象缺失；权限超范围 | 保存对象/权限证据；PASS 后进入 step 6 |
| 6 `0006_orders_delivery` | step 5 PASS | order/delivery 对象、backfill、`public_store_index`、RLS/FORCE 与触发器存在 | backfill 失败；业务表未 FORCE RLS；公开索引表被错误启用 RLS | 保存 RLS/触发器/索引表证据；PASS 后进入 step 7 |
| 7 `0007_platform_admin` | step 6 PASS；平台基础表存在 | 平台角色、session、权限函数和 SECURITY DEFINER 函数集合存在；函数 owner/search_path 记录 | 平台函数缺失；签名不符；敏感表直接授予 `gcos_app` | 保存函数签名/owner/ACL；PASS 后进入 step 8 |
| 8 `0008_platform_owner_uniqueness` | step 7 PASS | owner 唯一约束/唯一性规则存在 | 唯一性约束缺失或与历史数据冲突 | 保存约束与冲突记录；PASS 后进入 step 9 |
| 9 `0009_platform_owner_lifecycle` | step 8 PASS | 0009 生命周期函数签名就绪；账本 UP 9 已登记 | 函数签名不符；与 0010 顺序冲突 | 保存函数签名；PASS 后进入 step 10 |
| 10 `0010_platform_owner_audit_identity` | step 9 PASS；账本前置门禁确认 0009 UP 已应用 | 新签名存在；旧 4 参/2 参签名不存在；actor_source 约束存在 | 0009 未应用；旧签名遮蔽新签名；actor_source 缺失 | 保存前置/后置签名证据；PASS 后进入 step 11 |
| 11 `0011_website_builder` | step 10 PASS | website、website_publish、public_website_index、两个索引触发器函数存在；第 27 个 DEFINER 函数存在 | 第 27 函数缺失；函数体或 search_path 不符；表结构异常 | 保存函数体和表证据；PASS 后进入 step 12 |
| 12 `0012_website_public_index_acl` | step 11 PASS | `gcos_app` 对 `public_website_index` 仅 SELECT；无 INSERT/UPDATE/DELETE；索引表边界正确 | 直接 DML 权限存在；ACL 与矩阵不符 | 保存 ACL 证据；PASS 后进入 step 13 |
| 13 `0013_quote_fee` | step 12 PASS；0011 immutable guard 存在 | quote、fee、access、policy 表和 0013 SECURITY DEFINER 函数存在；`gcos_s1_owner` 属性正确 | 0011 guard 缺失；表/函数缺失；Owner 属性不符 | 保存对象/Owner/ACL；PASS 后进入 step 14 |
| 14 `0013_quote_access_write.patch` | step 13 PASS；原始 0013 已应用；不得以文件名排序替代 step_order | patched `gcos_quote_order_finalize` 签名、Owner、ACL 正确；旧签名未遮蔽 | 在 0013 之前执行；签名错配；finalize 弱化 | 保存 patch 前后签名；PASS 后进入 step 15 |
| 15 `0014a_cart_guard_fix` | step 14 PASS；tenant/store/product/quote/`gcos_tenant_id()`/`gcos_app` 已存在 | `product_id_store_tenant_uq` 安全添加；guard 无 regclass 解析缺陷；Down 依赖记录 | 前置对象缺失；约束同名冲突；catalog 异常 | 保存约束/依赖证据；PASS 后进入 step 16 |
| 16 `0014_cart` | step 15 PASS；0001–0013 基础对象齐全；绝不在空白库单独执行 | cart/cart_item、RLS ENABLE+FORCE、策略、索引、复合 FK、BIGINT/quantity/version CHECK 存在 | 出现 `public.product` 缺失类错误；事务未回滚；对象或 RLS 异常 | 保存执行日志和对象/RLS/约束快照；PASS 后进入 step 17 |
| 17 `0015_security_definer_owner_hardening` | step 16 PASS；G12 文件 SHA 已冻结；应用连接尚未开放 | 五个 Owner 属性正确；27 函数 Owner/search_path 修改成功；列级 SELECT、嵌套 GRANT、成员关系为空；事务提交 | 任一 Owner/ACL/表权限/RLS/成员关系断言失败；事务状态不明 | 保存事务状态、catalog 快照、0015 执行日志；PASS 后进入 G4（需单独授权） |

不得设计自动跳过失败 Migration 的流程。任一步失败后，只允许停止、保全证据、报告状态，并请求独立处置授权。

---

## 四、21 号任务失败经验必须纳入

### 4.1 明确结论

1. 0014 不能脱离完整前置 Migration 单独执行；
2. 不允许将局部失败解释为 0014 已通过；
3. 不允许绕过 Migration 账本；
4. 必须先确定隔离测试数据库的初始化策略；
5. 如果数据库中存在不明 Migration 状态或残留数据，停止执行并要求独立处置授权；
6. 不允许擅自清理已有容器、数据卷或数据库。

### 4.2 空白库与新库策略

在执行授权前，G1 必须只读回答：

- 目标容器是否仍为 `gcos-mvp05-s2-pg16-test` 或经创始人确认的其他一次性实例；
- 目标库是否为 `gcos_mvp05_s2_test` 或经创始人确认的其他一次性库；
- `public` schema 是否为空；
- 是否存在任何 GCOS 表、函数、角色成员、策略、账本表或账本应用记录；
- 是否存在未知应用数据或未知迁移残留；
- `gcos_app` 是否已存在及其属性；
- 账本表是否已存在及其记录是否与冻结 SHA 一致。

推荐策略：

- 使用一次性、可丢弃、与生产/云端无连接的测试数据库；
- 如目标库为空且身份可证明，可进入完整 17 步 UP；
- 如目标库存在不明对象、部分迁移、账本记录或数据，立即停止，不自动清理、不自动续跑、不自动Down；
- 如目标库已有完整 17 步 UP 记录，也不得自动进入 G12 或测试，必须作为独立状态请求处置授权。

### 4.3 历史失败证据的使用方式

- 21 号 BLOCKED 说明当时环境不可用；
- 23 号 PASS 说明环境准备成功，但不等于业务迁移可用；
- 24 号 EXIT=3 说明空白库直接执行 0014 的路径已真实失败；
- 后续执行必须以 17 步账本顺序消除该失败原因；
- 若再次出现相同或相似失败，必须停止并保全证据，不得现场修改 SQL 后重试。

---

## 五、G12 执行门禁

G12 指 `infrastructure/db/postgres_security_acceptance.sql`，不是 G0–G8 阶段编号。

### 5.1 进入条件

G12 只能在以下条件全部满足后，由单独授权执行：

- 17 步 UP Migration 全部成功；
- 0015 Up 已提交，事务状态证据完整；
- 0015 Up 的 catalog 后置快照已保存；
- G12 文件 SHA 为 `335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`；
- 应用连接尚未开放；
- 未发生任何未经授权的对象或权限变更；
- 创始人已单独批准“执行 G12”。

### 5.2 0015 Up 执行结果和事务状态证据

必须保存：

- 执行命令文本，不含密码；
- 开始/结束时间；
- 退出码；
- stdout/stderr；
- `BEGIN` / `COMMIT` 或回滚状态证据；
- 执行前后 `pg_proc`、`pg_roles`、`pg_class`、`pg_policies`、ACL、proconfig 快照；
- 账本 UP 17 的 applied 记录；
- 如失败，保存完整错误上下文，禁止清理现场。

### 5.3 27 个 SECURITY DEFINER 函数 Owner 检查

| # | 函数 | Owner | gcos_app EXECUTE | search_path |
|---:|---|---|---|---|
| 1 | `gcos_sync_public_store_index()` | `gcos_public_index_definer` | false | `public` |
| 2 | `gcos_sync_public_website_index()` | `gcos_public_index_definer` | false | `public` |
| 3 | `gcos_platform_resolve_session(TEXT)` | `gcos_platform_definer` | true | `public` |
| 4 | `gcos_platform_require(TEXT,TEXT)` | `gcos_platform_definer` | true | `public` |
| 5 | `gcos_platform_dashboard(TEXT)` | `gcos_platform_definer_rls` | true | `public` |
| 6 | `gcos_platform_merchants(TEXT,TEXT)` | `gcos_platform_definer_rls` | true | `public` |
| 7 | `gcos_platform_merchant_detail(TEXT,CHAR(26))` | `gcos_platform_definer_rls` | true | `public` |
| 8 | `gcos_platform_stores(TEXT)` | `gcos_platform_definer_rls` | true | `public` |
| 9 | `gcos_platform_products(TEXT)` | `gcos_platform_definer_rls` | true | `public` |
| 10 | `gcos_platform_orders(TEXT,TEXT)` | `gcos_platform_definer_rls` | true | `public` |
| 11 | `gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)` | `gcos_platform_definer_rls` | true | `public` |
| 12 | `gcos_platform_audit_list(TEXT,INT)` | `gcos_platform_definer` | true | `public` |
| 13 | `gcos_tenant_is_active(CHAR(26))` | `gcos_platform_definer_rls` | true | `public` |
| 14 | `gcos_platform_role_for_user(CHAR(26))` | `gcos_platform_definer` | true | `public` |
| 15 | `gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)` | `gcos_platform_definer` | true | `public` |
| 16 | `gcos_platform_revoke_session(CHAR(64))` | `gcos_platform_definer` | true | `public` |
| 17 | `gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)` | `gcos_ops_definer` | false | `public` |
| 18 | `gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)` | `gcos_ops_definer` | false | `public` |
| 19 | `gcos_fee_policy_require(TEXT,TEXT)` | `gcos_s1_owner` | true | `pg_catalog, public, pg_temp` |
| 20 | `gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)` | `gcos_s1_owner` | true | `pg_catalog, public, pg_temp` |
| 21 | `gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))` | `gcos_s1_owner` | false | `pg_catalog, public, pg_temp` |
| 22 | `gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))` | `gcos_s1_owner` | false | `pg_catalog, public, pg_temp` |
| 23 | `gcos_quote_cancel(CHAR(26),CHAR(26))` | `gcos_s1_owner` | true | `pg_catalog, public, pg_temp` |
| 24 | `gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))` | `gcos_s1_owner` | true | `pg_catalog, public, pg_temp` |
| 25 | `gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])` | `gcos_s1_owner` | true | `pg_catalog, public, pg_temp` |
| 26 | `gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)` | `gcos_s1_owner` | true | `pg_catalog, public, pg_temp` |
| 27 | `gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))` | `gcos_s1_owner` | true | `pg_catalog, public, pg_temp` |

PUBLIC 与 `gcos_test_app` 对这 27 个函数全部必须为 false。

### 5.4 21/6 gcos_app EXECUTE 检查

- 21 个允许函数必须逐项 `has_function_privilege('gcos_app', sig, 'EXECUTE') = true`；
- 6 个禁止函数必须逐项 `has_function_privilege('gcos_app', sig, 'EXECUTE') = false`；
- 6 个禁止函数为：`gcos_sync_public_store_index()`、`gcos_sync_public_website_index()`、`gcos_platform_owner_bootstrap(...)`、`gcos_platform_owner_revoke(...)`、`gcos_quote_order_bind(...)`、`gcos_quote_consume(...)`；
- 不得仅以总数 21/6 代替逐项检查。

### 5.5 PUBLIC 和 gcos_test_app EXECUTE 禁止检查

G12 必须使用：

- `pg_proc.proacl`；
- `COALESCE(proacl, acldefault('f'::"char", proowner))`；
- `aclexplode(...)`；
- `grantee=0` 判定 PUBLIC；
- 对 27 个 SECURITY DEFINER 函数检查 PUBLIC 与 `gcos_test_app` 有效 EXECUTE 为 false。

不得用 `has_function_privilege('public', ...)` 作为 PUBLIC ACL 证明。

### 5.6 五个 Owner 角色属性及成员关系

| Owner | 预期 BYPASSRLS | 角色属性 |
|---|---|---|
| `gcos_platform_definer_rls` | true | NOLOGIN / NOSUPERUSER / NOINHERIT / NOCREATEDB / NOCREATEROLE / NOREPLICATION |
| `gcos_platform_definer` | false | 同上 |
| `gcos_ops_definer` | false | 同上 |
| `gcos_public_index_definer` | false | 同上 |
| `gcos_s1_owner` | false | 同上 |

`gcos_app`、`gcos_test_app`、`gcos_test_admin` 对五个 Owner 的 MEMBER/USAGE 必须为 false。

### 5.7 两项嵌套 EXECUTE 授权

必须检查：

1. `gcos_platform_definer_rls` 对 `gcos_platform_require(TEXT,TEXT)` 有 EXECUTE；
2. `gcos_platform_definer` 对 `gcos_platform_role_permissions(platform_role_name)` 有 EXECUTE；
3. PUBLIC 与 `gcos_test_app` 不得获上述授权；
4. 不得把 21 个 `gcos_app` 已批准函数授权误报为嵌套授权。

### 5.8 最小表权限和列级 SELECT

必须检查：

- `gcos_public_index_definer` 对 `public_store_index` 为 SELECT/INSERT/UPDATE/DELETE；
- 对 `public_website_index` 为 SELECT/INSERT/DELETE，且无 UPDATE；
- 对 `website` 仅列级 SELECT：`id`、`slug`、`tenant_id`、`deleted_at`；
- 对 `website_publish` 仅列级 SELECT：`website_id`、`current_release_id`、`status`；
- 不得拥有 `website` 或 `website_publish` 整表 SELECT；
- 其他四个 Owner 的表权限按 26E/26H 矩阵逐项匹配；
- `gcos_app` 权限不得被 0015 扩大到禁止函数或禁止表。

### 5.9 13 张业务表 ENABLE/FORCE RLS

必须检查以下 13 张表均为 ENABLE ROW LEVEL SECURITY 且 FORCE ROW LEVEL SECURITY：

`tenant`, `store`, `product`, `customer_order`, `order_item`, `delivery_entitlement`, `quote`, `quote_order_binding`, `fee_line`, `cart`, `cart_item`, `website`, `website_publish`。

同时检查对应租户隔离策略存在。

### 5.10 公开索引表 RLS 边界

- `public_store_index` 与 `public_website_index` 必须无 RLS ENABLE/FORCE；
- 两个索引触发器函数必须为 SECURITY DEFINER，Owner 为 `gcos_public_index_definer`，`search_path=public`；
- Owner 必须 NOBYPASSRLS；
- FORCE RLS 对源业务表仍生效，不得因 SECURITY DEFINER 触发器绕过租户隔离。

### 5.11 29 个 G12 FAIL 断言执行结果

当前 G12 静态文件有 29 个 `RAISE EXCEPTION 'FAIL...'` 断言点。执行后必须产出：

- 29 项检查全部经过的逐项记录；
- 脚本正常结束且无 FAIL exception；
- 每组检查的 catalog 证据快照；
- stdout/stderr 与退出码；
- 执行角色、目标库、时间戳、G12 SHA。

当前状态：NOT RUN。本轮不执行 G12。

### 5.12 G12 成功与失败处置

| 场景 | 规则 |
|---|---|
| G12 全部通过 | 得到进入 G5 的必要安全前置；仍需 G5 单独授权 |
| G12 任一 FAIL | 立即停止；不得进入应用连接、T1–T12 或 CartModule 切换 |
| G12 执行失败 | 保全日志、catalog 快照、0015 执行证据；不得清理现场 |
| G12 发现 SQL 设计缺陷 | 只能报告并提出独立补丁授权，不得现场修改 SQL 后重跑 |
| G12 与 0015 断言冲突 | 以失败停止，禁止通过下调验收标准换取 PASS |
| 0015 Up 已成功但 G12 失败 | 不得自动执行 0015 Down；按第六节处理 |

---

## 六、0015 Down 恢复策略

### 6.1 当前设计

0015 Down：

- 不执行 DDL；
- 抛出 `SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN`；
- SQLSTATE 为 `42501`；
- 文件 SHA 为 `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699`。

### 6.2 为什么不允许自动 Down

自动 Down 可能造成：

1. 自动恢复 SUPERUSER 拥有的 SECURITY DEFINER 函数，重开权限提升路径；
2. 自动重放旧 ACL，重新开放 PUBLIC EXECUTE；
3. 自动 DROP OWNER/ROLE 引发 CASCADE 风险；
4. 在证据不完整时破坏可审计状态；
5. 把安全补丁失败误表现为“已回滚到干净状态”。

因此不得把 0015 Down 修改成自动回滚脚本。

### 6.3 0015 Up 部分失败或事务回滚时的判断

必须按以下顺序判断数据库实际状态：

1. 读取 0015 执行退出码和 stderr；
2. 检查迁移事务是否回滚；
3. 查询账本 UP 17 是否 applied；
4. 查询 27 函数当前 Owner、proconfig、ACL；
5. 查询五个 Owner 当前属性；
6. 查询表权限、列级 SELECT 与成员关系；
7. 比较执行前后 catalog 快照；
8. 若任何状态不一致，停止并请求独立处置授权。

不得根据脚本声称“没提交”就跳过实际 catalog 检查。

### 6.4 0015 已成功但 G12 失败时

必须：

1. 保留 0015 Up 日志与事务提交证据；
2. 保留 G12 完整输出与失败点；
3. 保留 catalog 后置快照；
4. 停止所有后续阶段；
5. 不自动执行 0015 Down；
6. 不修改 0015/G12 后重跑；
7. 提出独立恢复或补丁授权。

### 6.5 确实需要恢复时

只有创始人另行授权人工恢复方案后才允许：

- 由 DBA 使用迁移管理身份执行；
- 恢复前完整导出 Owner、ACL、RLS、成员关系、函数定义证据；
- 恢复动作逐条可审计；
- 恢复后重新执行 0015 Up 与 G12；
- 恢复过程不得写入明文密码；
- 不得清理容器、卷或备份，除非另有明确授权。

---

## 七、gcos_app 凭证与应用连接门禁

### 7.1 当前已知问题

本轮只读确认：

- `apps/api/src/db/database.module.ts` 存在 `APP_DB_PASSWORD` 硬编码回退；
- `packages/scan-core/src/db.ts` 存在同类硬编码回退；
- 本文件不重述任何回退密码明文；
- 源码修改和密码轮换均不在本轮授权范围。

该历史明文值已存在于源码/备份的事实属于未解决风险，不能因未在本报告重述而视为不存在。

### 7.2 测试密码生成与保管

未来实施时必须：

- 使用密码学安全随机源生成一次性测试密码；
- 密码只存放在非版本控制的本地凭证文件或安全 secret 存储；
- 文件权限限制为当前运行账户最小可读；
- 不写入源码、报告、Git、ZIP、备份 manifest 或日志；
- 不在命令行参数中传递密码；
- 不在 SQL 文本中拼接明文密码；
- 轮换后旧密码不得继续出现在配置中。

### 7.3 APP_DB_PASSWORD 安全注入

建议方案：

- 应用进程启动时从环境变量 `APP_DB_PASSWORD` 读取；
- 本地开发/测试可通过受控 `.env` 或进程环境注入，但不得进入版本控制与备份包；
- CI/容器场景使用 secret 注入机制；
- 缺失 `APP_DB_PASSWORD` 时必须 Fail-Closed，应用不得启动或连接；
- 禁止 `process.env.APP_DB_PASSWORD ?? <hard-coded fallback>` 形式。

### 7.4 应用连接前门禁

在 G5 之前：

- 不得以应用身份连接测试数据库；
- 不得从应用侧运行迁移；
- 不得临时解除 `describe.skip`；
- 不得用默认回退密码连接；
- 不得用 `gcos_test_admin` 作为应用连接身份。

G5 单独授权后，必须完成：

1. 生成测试密码；
2. 安全设置 `gcos_app` 密码；
3. 验证源码已移除默认回退；
4. 验证注入链路；
5. 验证缺失凭证时应用 Fail-Closed；
6. 验证连接角色为 `gcos_app`；
7. 验证连接后权限边界与 G12 一致；
8. 保存不含密码的连接证据。

### 7.5 角色职责边界

| 角色 | 职责 | 不允许 |
|---|---|---|
| `gcos_test_admin` | 迁移/DBA 管理身份；仅在明确授权时使用 | 不作为应用连接身份；不执行业务写入 |
| `gcos_app` | 正式运行时应用账户与后续应用连接身份 | 不拥有 Owner 成员关系；不获得禁止函数 EXECUTE；不由 SUPERUSER Owner 的 DEFINER 函数暴露提权 |
| `gcos_test_app` | 23 号一次性环境数据库 owner/引擎测试账户 | 不作为正式应用身份；不获得 SECURITY DEFINER 函数 EXECUTE |

### 7.6 独立凭证检查清单

应用连接前必须逐项通过：

- 源码无默认密码回退；
- 无明文密码进入报告/Git/备份；
- `APP_DB_PASSWORD` 存在且来自安全注入；
- 缺失凭证时启动失败；
- 连接用户为 `gcos_app`；
- 连接目标为一次性隔离测试库；
- `search_path`、RLS、GUC 设置符合应用要求；
- 应用连接测试不触发迁移或数据清理；
- 日志脱敏通过。

---

## 八、后续集成测试计划

以下均为后续授权事项，不属于 26I 已授权执行内容。

### 8.1 T1–T12 顺序与门禁

| 测试 | 主题 | 进入条件 | 通过标准 |
|---|---|---|---|
| T1 | Tenant 隔离与 RLS | G4、G5 PASS | 跨域读写被 RLS 阻断；同租户允许路径正常 |
| T2 | Active Cart 唯一性 | T1 PASS | 同 tenant/store/buyer 只允许一个 active cart |
| T3 | CAS 并发版本控制 | T1/T2 PASS | 旧 version 更新失败；新 version 成功 |
| T4 | Cart 与商品商户边界 | T1 PASS | 跨商户商品写入失败；复合 FK 生效 |
| T5 | 金额安全与边界 | T1/T2 PASS | BIGINT/MAX_SAFE 越界 Fail-Closed；金额无精度损失 |
| T6 | Quote 创建与 Access 凭证 | T1 PASS | Quote 创建、access 凭证创建和查询规则正确 |
| T7 | Quote 撤销、过期、消费与重复请求 | T6 PASS | 撤销/过期/已消费状态正确；重复请求幂等或被拒绝 |
| T8 | Cart 状态转换约束 | T1/T2 PASS | 当前无 DB trigger；若未授权新增 trigger，则按 19A 标记为 NOT APPLICABLE(DB)，不得伪造 trigger PASS |
| T9 | `updated_at` 更新行为 | T1/T2 PASS | 应用层/Repository 写 `now()` 行为正确；不得描述为 DB trigger PASS |
| T10 | Checkout 最终凭证校验 | T6/T7 PASS | Q-A：Cart 不校验凭证，最终消费由 `gcos_quote_order_finalize` 独占门禁 |
| T11 | CartItem RLS 与跨租户写入 | T1/T2 PASS | cart_item 跨域读写入被阻断 |
| T12 | BIGINT 精度边界 | T1/T2/T5 PASS | >2^53 值在真实 DB 路径被安全拒绝或正确转换，不可用 Fake Pool 单测替代 |

### 8.2 Cart/Quote 数据库集成验收

在 T1–T12 后，需单独授权：

- 解除集成测试 `describe.skip`；
- 使用已初始化数据库执行真实 Repository 测试；
- 验证 Quote 创建、access、撤销、过期、消费；
- 验证 Cart 创建、幂等、Quote 锚定冲突；
- 验证 Checkout finalize 凭证门禁；
- 验证事务、并发、CAS、幂等与 Ledger；
- 验证应用连接权限；
- 执行失败与恢复行为测试；
- 保存完整测试日志，不含密码或真实商户数据。

### 8.3 Ledger 与幂等性

必须验证：

- 迁移账本阻止重复 UP；
- 0009 在 0010 之后不得重放旧签名；
- 0013 原始 patch 与 quote_fee 顺序正确；
- 0014a 在 0014 之前；
- 0015 在应用连接之前；
- 应用侧订单/Quote 消费幂等由 `gcos_quote_order_finalize` 独占；
- 不得用数据库账本代替业务幂等，也不得用业务幂等代替迁移账本。

### 8.4 CartModule 切换评估

CartModule 切换只能在 G7 全部通过后单独授权：

- 当前仍保持 InMemory；
- 切换前必须有 T1–T12 与 Cart/Quote 集成 PASS；
- 切换时必须保留 RLS GUC、tenant 注入、金额 Fail-Closed；
- 切换不是 26I 授权内容；
- 切换失败不得自动回滚到未审计状态，需按独立方案处理。

---

## 九、阶段门禁表 G0–G8

> 本节 G0–G8 是执行规划阶段编号，不与 G12 安全验收脚本混淆。

| 阶段 | 进入条件 | 所需授权 | 允许操作 | 禁止操作 | 成功判定 | 失败停止条件 | 证据交付 |
|---|---|---|---|---|---|---|---|
| G0 执行对象与 SHA 冻结 | 本 26I 文档完成 | 无需额外执行授权 | 只读核验 SHA、账本、冻结文件 | 连接数据库、修改文件、执行 SQL | 26H、0015、G12、账本、M26、0014a、CartModule 基线全部匹配 | 任一 SHA/状态冲突 | 26I 计划、26I SHA CSV |
| G1 隔离测试数据库状态确认 | G0 PASS | 授权 A：只读检查 | 只读检查容器、卷、库、schema、角色、账本状态 | 启动/停止/清理容器；连接应用；执行 SQL/Migration | 身份、版本、端口、卷、库状态和迁移状态可证明 | 状态不明、有残留、有未知数据 | G1 只读检查报告 |
| G2 0001–0015 按账本顺序执行 | G1 证明目标库可安全初始化；授权 B | 授权 B | 按账本 17 步 UP 执行 | 跳过失败；按文件名排序；自动补跑；自动 Down | 17 步全部成功、账本 applied、SHA 一致 | 任一步失败、SHA/账本/对象异常 | 每步日志、catalog 快照、账本记录 |
| G3 0015 Up 专项验证 | G2 step 17 成功 | 通常包含在授权 B，若创始人要求则单独授权 | 检查事务状态、Owner、ACL、列权限、成员关系 | 修改 0015；执行 Down；开放应用连接 | 0015 目标态全部成立且事务提交 | 事务状态不明或任一断言失败 | 0015 专项证据包 |
| G4 G12 运行态安全验收 | G3 PASS；G12 SHA 冻结 | 授权 C | 执行 G12，保存 29 项检查结果 | 修改 G12；自动 Down；放宽断言；进入测试 | 29 项全部通过，无 FAIL | 任一 FAIL 或脚本异常 | G12 执行报告与 catalog 证据 |
| G5 gcos_app 凭证注入与应用连接门禁 | G4 PASS；源码修改/密码轮换另行授权 | 授权 D、E | 生成一次性密码、安全注入、移除默认回退、验证 Fail-Closed | 明文写报告/Git/备份；用默认回退；用 test_admin 作应用身份 | 应用仅以 gcos_app 安全连接且缺凭证 Fail-Closed | 凭证泄露、回退仍存在、连接身份错误 | 脱敏连接门禁报告 |
| G6 T1–T12 | G5 PASS | 授权 F | 按顺序执行 T1–T12 | 跳过前置；用历史 PASS 替代；擅自新增 trigger | T1–T12 全部通过，T8/T9 口径正确 | 任一测试失败 | 测试日志、结果矩阵 |
| G7 Cart/Quote PostgreSQL 集成验收 | G6 PASS | 授权 G | 解除 describe.skip；执行 Cart/Quote 真实 DB 集成 | 切换 CartModule；清理数据；连接非隔离库 | 业务集成、事务、幂等、Ledger、凭证边界全部通过 | 任一失败或状态不明 | 集成测试报告 |
| G8 CartModule 切换评估 | G7 PASS | 授权 H | 评估并单独实施切换 | 未授权自动切换；失败后静默回滚 | 切换方案独立批准并通过验收 | G7 未 PASS 或切换验收失败 | 切换评估报告 |

---

## 十、下一阶段创始人授权提案

以下 A–J 必须分别批准。任何一项批准不得自动解释为其他项目获批。默认状态均为 **未批准**。

### A. 隔离 PostgreSQL 环境状态只读检查

- 授权内容：只读检查容器、数据卷、数据库、schema、角色、账本、迁移状态。
- 不允许：启动/停止/清理容器，执行 SQL/Migration，连接应用。
- 默认：未批准。

### B. 在一次性隔离测试数据库执行完整 17 步 UP Migration

- 授权内容：在 G1 证明可安全初始化后，按账本 step_order 1–17 执行 UP Migration。
- 不允许：单独执行 0014；跳过失败；按文件名排序；自动 Down；自动补丁。
- 默认：未批准。

### C. 执行 G12

- 授权内容：0015 Up 成功后执行 `postgres_security_acceptance.sql`。
- 不允许：修改 G12；降低断言；自动恢复；进入应用连接或测试。
- 默认：未批准。

### D. gcos_app 测试密码轮换与应用连接门禁实施

- 授权内容：生成一次性测试密码，安全轮换 `gcos_app`，验证注入和 Fail-Closed。
- 不允许：明文写入源码/报告/Git/备份；使用默认回退；用 test_admin 作应用身份。
- 默认：未批准。

### E. 应用源码默认密码回退移除

- 授权内容：修改两个已知源码位置，移除硬编码回退，缺失凭证时 Fail-Closed。
- 不允许：改变其他业务逻辑；引入明文凭证；自动连接数据库。
- 默认：未批准。

### F. T1–T12 测试

- 授权内容：在 G5 PASS 后执行 T1–T12。
- 不允许：跳过前置；把历史 PASS 当运行态证据；未授权新增 DB trigger。
- 默认：未批准。

### G. Cart/Quote 数据库集成测试

- 授权内容：解除集成测试 skip 并执行真实 DB Cart/Quote 集成验证。
- 不允许：切换 CartModule；连接非隔离库；清理测试数据。
- 默认：未批准。

### H. CartModule 切换到 PostgreSQL Repository

- 授权内容：仅在 G7 PASS 后评估并实施切换。
- 不允许：在 26I 或早期阶段自动切换。
- 默认：未批准。

### I. 测试容器和数据卷清理

- 授权内容：明确授权后清理指定一次性容器、卷或数据库。
- 不允许：清理非 GCOS 托管资源；清理备份；删除未知数据。
- 默认：未批准。

### J. 备份滚动策略调整或旧备份删除

- 授权内容：单独决定是否调整保留策略或删除最旧受管备份。
- 不允许：由本计划或任何数据库执行授权自动推导。
- 默认：未批准；此前旧备份删除已被明确拒绝，未重试或绕过。

---

## 十一、未解决风险

| 编号 | 风险 | 当前状态 | 处理建议 |
|---|---|---|---|
| 26I-R01 | 当前容器/卷/数据库运行态未被本轮实时检查 | 未验证 | 进入 G1 前必须先做授权 A 只读检查 |
| 26I-R02 | 目标库可能存在 24 号失败后的残留或未知变更 | 未验证 | G1 发现任何不明状态即停止 |
| 26I-R03 | 0014 原始 SQL 仍有 regclass 解析脆弱性 | 已知 | 0014a 修复依赖对象缺失场景，但不得覆盖冻结原件 |
| 26I-R04 | 0015 Down 为 fail-closed no-op，人工恢复需单独方案 | 设计确认 | 创始人需单独决定是否接受该恢复策略 |
| 26I-R05 | 源码中仍存在默认密码回退 | 静态确认 | 需授权 E 移除；本轮不重述明文、不修改源码 |
| 26I-R06 | G12 仅文件级 PASS，运行态未验证 | 未验证 | 需授权 C 后执行 |
| 26I-R07 | T8/T9 是否新增 DB trigger 未决 | 未决 | 未授权新增 trigger 前按 NOT APPLICABLE(DB) 处理 |
| 26I-R08 | 备份滚动保留与旧备份删除未授权 | 未决 | 单独授权 J；不得自动执行 |
| 26I-R09 | 24/25/26A–26H/26I 成果尚未确认进入受管备份 | 未验证 | 需单独备份授权，且不得绕过此前删除拒绝 |
| 26I-R10 | 历史报告 PASS 易被误用为运行态证明 | 风险持续 | 所有执行阶段必须以本阶段新证据为准 |

---

## 十二、交付文件与 SHA 清单

本轮新增：

1. `docs/recovery/post-zip-history/26I_POSTGRES_STAGED_EXECUTION_READINESS_PLAN.md`
2. `GCOS_BACKUP_SYSTEM/26I_READINESS_SHA256.csv`

SHA 清单要求：

- CSV 记录本轮审计/基线引用文件与本计划文件 SHA；
- CSV 自引用行按既有规则留空，避免循环引用；
- 计划文件自身 SHA 与大小写入 CSV；
- 本轮未连接数据库、未执行 SQL、未修改任何被引用文件。

本轮基线重算中，26H、0015 Up/Down、G12、账本、M26、0014a Up/Down、30 个 0001–0014 迁移文件均匹配，未发现冲突。

---

## 十三、最终停止条件

本文件完成后立即停止。

- 不连接数据库；
- 不执行 SQL、Migration、G12、T1–T12；
- 不修改源码、密码配置、容器、数据卷或备份；
- 不切换 CartModule；
- 不删除或调整备份；
- 不把本计划解释为数据库执行授权；
- 不把 26H 文件级 PASS 解释为运行态 PASS。

最终状态：

**DOCUMENTATION COMPLETE — AWAITING FOUNDER AUTHORIZATION**
