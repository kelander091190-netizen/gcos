# 历史结构对照

## 1. 证据口径

[VERIFIED] 创始人已接受外部冻结 Migration 账本、原始执行日志、Migration 文件 SHA-256 与历史 catalog 结构快照作为 0014/0014a 历史执行证据口径。

[UNKNOWN] 历史 OID 连续性仍为 UNKNOWN：`C_STEP_16_RESULT.json` 与 `C_STEP_17_RESULT.json` 未保存数值 OID；当前 OID=16385 只证明当前库身份。

## 2. 逐项对照

| 对照项 | 历史证据 | 当前只读结果 | 结论 |
|---|---|---|---|
| 数据库与版本 | 历史执行报告：gcos_mvp05_s2_test / PostgreSQL 16.6 | 同名库 / 16.6 / OID 16385 | VERIFIED（逻辑身份）/ UNKNOWN（历史 OID） |
| cart / cart_item 存在 | C_STEP_16 post.tables=true | Q03/Q06 两表均存在 | VERIFIED |
| 列集合 | C_POST_CART_OBJECTS：9 + 13 列 | Q03：9 + 13 列，名称/类型/NULL/default 全匹配 | VERIFIED |
| 约束名称 | C_STEP_16：22 个 | Q04：22 个，名称集合一致 | VERIFIED |
| 约束定义 | C_POST_CART_OBJECTS：22 条 | Q04：22 条逐字一致 | VERIFIED |
| 关键索引 | C_STEP_16：3 个 | Q05：3 个全部存在 | VERIFIED |
| 完整索引集合 | C_POST_CART_OBJECTS：11 个 | Q05 10 个 + Q16 1 个，名称集合一致 | VERIFIED |
| RLS / FORCE | C_STEP_16 与 C_POST：两表 true/true | Q06：两表 true/true | VERIFIED |
| RLS 策略 | C_STEP_16：cart_isolation、cart_item_isolation | Q07：两条，ALL/public，表达式匹配 | VERIFIED |
| 0014a product UQ | C_STEP_15：UNIQUE (id, store_id, tenant_id)，count=1 | Q13/Q16：constraint 与 backing index 均存在且定义一致 | VERIFIED |
| gcos_app 表授权 | C_STEP_16/C_POST：SELECT/INSERT/UPDATE/DELETE | Q09：恰好这四项为 true | VERIFIED |
| gcos_app 角色属性 | C_STEP_17：NOSUPERUSER/NOBYPASSRLS | Q14：superuser=false、bypassrls=false | VERIFIED |
| catalog 计数 | C_STEP_16/17：33/103/191/33/9/21/21 | Q12：33/103/191/33/9/21/21 | VERIFIED |
| 控制表 | 历史按设计不在数据库内 | 本轮未查询控制表 | NOT TESTED（本轮范围外） |

## 3. 结构差异与影响

[VERIFIED] 在本轮查询范围内未发现结构差异：列、约束、索引、RLS/FORCE、策略、gcos_app 表权限、0014a product UQ 与 catalog 计数均与历史证据一致。

[INFERRED] 0014/0014a 的生产持久化结构前提已由当前只读证据支持；但真实 DML、事务、CAS、租户上下文、服务重启持久化与真实 gcos_app 认证均未被本轮验证。

[NOT TESTED] 本轮没有运行 CART-T1～T12、没有连接生产库、没有执行 Migration、没有补建控制表、没有修改源码。

## 4. 仍需保持的边界

[UNKNOWN] 历史 OID 连续性。

[NOT TESTED] 真实 `gcos_app` 认证（E13）、T-08、凭证发布、advisory lock、数据库写入、Docker/Compose 与服务重启。

[VERIFIED] 本任务完成不代表 Cart PostgreSQL 集成验收通过，也不解除商业发布阻断。
