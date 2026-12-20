# GCOS Phase38 R1.3.2 最终报告 — 可信租户上下文与迁移闭环

- 任务：`GCOS-PHASE38-R1.3.2-TRUSTED-TENANT-CONTEXT-AND-MIGRATION-CLOSURE-001`
- 基线 HEAD：`498af9b08f5a26bef76ee612b6b69677560e4fb8`（R1.3.1）
- 交付分支：`delivery/internal-closure-full-source-20261219`
- main HEAD：`aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`（未修改）

## 1. 问题与目标

修复 R1.3.1 独立审计发现的 P1 安全问题：普通 `gcos_app` 可自行修改 `app.tenant_id`，而 0074 的 `SECURITY DEFINER` 确认/释放函数把该 GUC 当作租户身份依据，构成跨租户越权路径。目标是在共享数据库登录架构下建立不可由普通商户角色伪造的租户授权边界，并完成 0074 迁移登记闭环与完整回归验证。

## 2. 核心结论

- **身份模型审查**：`session_user` 只证明数据库登录角色（gcos_app），不证明具体商户；所有商户共享 gcos_app，纯 DB per-tenant 身份映射不可用。`app.tenant_id` 等 GUC 是 USERSET，普通角色可改，不能作为身份凭证。0067 seal 未绑定 tenant/user 且 secret 可从 GUC 读取，也不足以证明身份。
- **最小可行调整**：server-signed tenant assertion——可信应用服务签发短时 HMAC-SHA256 token（`v1|tenant|user|expiry|nonce.sig`），数据库用专用 NOLOGIN owner 持有的密钥验证。商户可改 token GUC 但无法伪造 HMAC。
- **不扩大权限**：未给 gcos_app 表级 UPDATE，未恢复 global expire 权限，未扩大平台权限；保留 RLS FORCE。

## 3. 交付物

- 新增迁移：`0075_phase38_r1_3_2_trusted_tenant_context.sql` + Down（不修改冻结的 0072/0073/0074）。
- 应用层：`tenant-assertion.ts`（issuer）、`database.module.ts` 与 `tenant-context-boundary.ts` 补签发。
- 测试：跨租户攻击 16 项、上下文隔离 6 项（新增）、商户配额 15、文件计量 8、媒体计量 14、幂等 6、NestJS 模块 12、保护性回归 84、QuotaExpiryWorker 10。
- 文档：00–10 + evidence（见本目录）。

## 4. 验证结果汇总

| 项目 | 结果 |
|---|---|
| 备份 Bootstrap / 独立 Verify | PASS（34692 文件 / 2416846070 字节 / key 44/44 / restore 35/35） |
| 0074/0075 PG16 Up/Down/Re-Up 演练 | PASS |
| 跨租户攻击 16 项 | 16/16 PASS |
| 租户上下文隔离 6 项 | 6/6 PASS |
| 商户配额 / 文件 / 媒体 / 幂等 | 15/15 + 8/8 + 14/14 + 6/6 PASS |
| NestJS 媒体模块 12 项 | 12/12 PASS |
| 保护性回归 84 项 | 84/84 PASS |
| QuotaExpiryWorker 10 项 | 10/10 PASS |
| 权限攻击 13 项 | 13/13 PASS |
| typecheck / API build / Worker build / lint | PASS |
| 全仓 pnpm test | PASS（api 2290 / web 344 / worker 22 / shared 81 / contracts 76） |
| 敏感信息扫描 | 无匹配 |

## 5. 诚实说明

- 0074/0075 未进入正式迁移账本，补登记需创始人单独授权（账本阶段 B 未授权）。
- 0075 Down / 0074 Down 恢复不安全状态，仅用于隔离演练，不可用于业务运行。
- 共享登录架构限制无法通过本轮彻底消除；已用 server-signed assertion 建立可信边界，并记录为已知缺口。
- 未执行生产迁移、未部署、未修改 main、未合并 PR。

## 6. 四项 Gate

- **INTERNAL_SECURITY_GATE**：PASS
- **INTERNAL_COMMERCE_GATE**：PASS
- **PRODUCTION_READINESS**：NOT_READY（账本未登记、密钥轮换未实现、共享登录架构限制）
- **DEPLOYMENT_READINESS**：CONDITIONAL（需按序手工部署 0072→0075 并配置 assertion secret，且经独立审计通过后）
