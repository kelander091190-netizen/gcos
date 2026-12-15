# 12_SECURITY_AND_FREEZE_RECHECK.md

- 任务：`GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001`
- 复核时点：2026-12-15 19:19（UTC+8）/ 11:19Z，工作区 `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 证据：`evidence/ev_regression_previous_delivery.log`（R4c/R6/R7 段）、`evidence/ev_pg16_catalog.log`、`evidence/ev_cleanup.log`、`evidence/ev_chains_result.json`、`01_PRE_EXECUTION_BASELINE.md`
- 原命令输出同时保存在 `/e/tmp/phaseE_regression_check.sh` 生成的日志中（已随提交）

---

## 1. 冻结源码文件（3 项，全部 MATCH）

| 文件 | 基线 SHA-256（`01` §3.1） | 本轮实测 | 结论 |
|---|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 同左 | **MATCH**（未改） |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 同左 | **MATCH**（未改） |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 同左 | **MATCH**（未改） |

来源：`ev_regression_previous_delivery.log` 的 R7a/R7b/R7c 断言 PASS；本轮未触碰任何支付/结算/退款/Provider 逻辑。

## 2. 数据库迁移（未新增、未修改、未执行生产）

| 项目 | 实测 | 结论 |
|---|---|---|
| 文件数 | `infrastructure/db/*.sql` 共 **119** 个（与基线相同） | 未增删 |
| 汇总摘要（方法 `sha256sum *.sql \| sha256sum`，与基线同法） | `e288d18af1e249502d86df1dbb426d1ff1d5f0075905e1135fa224e20e754f16` | **MATCH** |
| 0052 RLS 验证 | 仅在隔离 scratch 库 `gcos_fee_snapshot_rls_verify_001` 内按排序应用 57 个 UP 迁移用于测试；**未写入权威迁移账本、未连接生产、未修改迁移文件**；scratch 库已 drop | 合规 |
| 默认持久化模式 | 仍为 `memory`；`postgres` 仅在测试进程内以环境变量临时开启 | 未 cutover |

## 3. 五项关键配置（全部 MATCH）

| 文件 | 基线 SHA-256（`01` §3.3） | 本轮实测 | 结论 |
|---|---|---|---|
| `package.json` | `a4b52bbe361982bbd7342229e8a4b0b719aa5b12ac23fe9eab26a09a469ef07a` | 同左 | **MATCH** |
| `pnpm-workspace.yaml` | `4fd6f6d5b36b43eacc6d980520aaf3b7a5007f71343c88e649c4961c575740fd` | 同左 | **MATCH** |
| `pnpm-lock.yaml` | `b105781eafe5a534e4296d947278f3e0139c1cd6e8ddc3eb4473be0653546fad` | 同左 | **MATCH** |
| `tsconfig.base.json` | `3cab4e45c8d1f30788052c9c4418b91a582f6407029f91646442ae47beb9b502` | 同左 | **MATCH** |
| `.gitignore` | `e833b63f61884d060a995fcb6a2cb6867333a650a30b4ca2c806a41857226f04` | 同左 | **MATCH** |

来源：`ev_regression_previous_delivery.log` R7 段打印的 `sha256sum` 原始输出（R7 段落内容与 §1/§3 表格逐字一致）。未新增依赖、未改工作区协议、未改 TS 基线、未改忽略规则。

## 4. 安全语义复核（逐项）

| 检查项 | 结果 | 依据 |
|---|---|---|
| 全局 `ValidationPipe` 是否被放宽 | **否**。`whitelist:true, transform:true, forbidNonWhitelisted:true` 未改；链路 B01/B02 实测旧字段与 `type/status` 仍被 400 拒绝 | `apps/api/src/main.ts:25-27`；`ev_chain_B.log` |
| 商品 DTO 是否被放宽/新增绕过字段 | **否**。`CreateProductDto`/`UpdateProductDto` 未改字段集与约束（`06` §1）；`tenant_id`/`storeId` 归属仍由服务端 `assertStoreOwned` 校验 | `06_PRODUCT_API_DTO_CONTRACT_REPORT.md`；B06–B09 跨租户 404 |
| 发布闸门是否被绕过 | **否**。A10 上架真实经过 `assertPublishable`（本租户 store、`type='digital'`、`digital_file_id` 在 `file_object` 中 available+clean+digital_delivery、类目 `product_category_policy` allowed）；夹具仅在隔离 scratch 库由管理员注入并已披露 | `08` §1.1、§3；`ev_chains_result.json` `fixtures` |
| FeeSnapshot 应用角色权限 | 严于整改前：`gcos_app` 仅 `SELECT/INSERT`，`UPDATE/DELETE` 实测 `permission denied`；写路径全部走 `withTenant`（`set_config(..., true)` LOCAL/参数化），无 `pool.query` 直连；无租户 GUC 裸查 0 行 | `ev_pg16_catalog.log`；`10_PG16_RLS_TEST_REPORT.md` |
| 跨租户隔离（业务表） | 租户 B 对租户 A 商品 GET/PATCH/status 均 404，列表 0 条；A 的数据未被篡改 | `ev_chain_B.log` B06–B09 |
| 未登录访问 | `GET /products/:id` 无会话 → 401 `AUTH_UNAUTHENTICATED` | B03 |
| 金额输入校验 | `amountMinor:-1` → 400；展示侧未知币种/非法金额 fail-closed（`display_amount=null` + `amount_status` 为 issue），不返回 0、不默认 USD | B15；`04` §3.2 |
| 密钥/凭据是否进入仓库 | 对 `docs/internal-readiness/post-delivery-audit-remediation/` 与 `scripts/phaseE_chain_verify.mjs` 扫描 `gcos_app_dev_only` / `migadmin_dev_only` / `phaseE_local_evidence_secret` / `PRIVATE KEY` / `AKIA…`：**0 命中**。文档仅记录环境变量名，口令由进程环境注入并在日志中脱敏（`PGPASSWORD=<redacted>`）。`.env.example` 为既有示例文件，未改 | 本轮 secret scan；`ev_pg16_catalog.log` 头部 |
| 新增脚本是否含硬编码口令 | `scripts/phaseE_chain_verify.mjs` 仅从 `process.env.FEE_SNAPSHOT_PG_ADMIN_USER/PASSWORD/DATABASE` 读取管理员凭据，缺失即抛 `FIXTURE_ADMIN_ENV_MISSING`；不打印口令 | 源码审查 |
| 临时文件是否入库 | `/e/tmp/*.sh`、`/e/tmp/phaseE_*.log`、`/e/tmp/phaseE_chain_state.json` 均在 workspace 之外，不在提交范围；`scripts/.phaseE_chain_state.json` 未生成（状态写入 `/e/tmp`） | 变更文件清单（`14` §2） |
| 构建产物是否入库 | `packages/shared/dist`、`apps/api/dist`、`apps/web/.next`、`*.tsbuildinfo` 均由 `.gitignore` 忽略，不提交 | `.gitignore` L6/L8/L11 |
| 守卫/认证实现是否被削弱 | 未改 `SessionGuard`/`PlatformGuard`/`CsrfGuard`/`BuyerCsrfGuard`/`rate-limit` 代码 | 冻结哈希 + 变更清单 |

## 5. 范围边界（未做 / 未声称）

1. `0052/0053/0054/0055` 的账本注册与生产执行、8 项默认 `memory → postgres` cutover、MFA enforce、真实 ClamAV/S3/Redis/邮件短信等仍为**未授权/未执行**，本轮未改变其状态。
2. 真实资金流、Provider 回调、支付状态机保持永久冻结，本轮不涉及。
3. 本轮未做渗透测试或依赖漏洞扫描（`pnpm audit` 等）；仅做了针对变更面的安全语义复核与密钥扫描。
4. 本地无 `.git`，无法提供 `git status` 级"无未预期改动"证明；替代措施：按 mtime（基线 2026-12-15 16:40 之后）枚举全部变更文件（见 `14` §2），逐一归类为：本轮代码/测试/脚本/文档/证据，或构建生成物（不提交）；并用远端 blob 校验保证提交内容与本地一致。
