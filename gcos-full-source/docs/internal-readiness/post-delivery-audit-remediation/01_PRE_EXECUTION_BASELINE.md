# 01_PRE_EXECUTION_BASELINE.md

- 任务书：`GCOS-POST-DELIVERY-INDEPENDENT-AUDIT-REMEDIATION-001`
- 执行时间（本地）：2026-12-15 16:47 – 18:29（UTC+8）
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 权威远端：`kelander091190-netizen/gcos`，分支 `delivery/full-source-20261214`

---

## 1. 远端仓库与 HEAD 基线

| 项目 | 实测值 | 与任务书基线 |
|---|---|---|
| 远端分支 HEAD | `b3de84451e2d5c69f6b665894684191bfc887bcf` | MATCH |
| 父提交 | `1d5b58cda4935b05a58b68177f8ff899f2429ff7` | MATCH |
| 上一提交 | `7592098b71d3fee28452d003ac48ee7fd7f1df8e` | — |
| 检查方式 | GitHub REST `list_commits(sha=delivery/full-source-20261214, perPage=3)` | 实测 |
| 其他 Agent 新提交 | 无（HEAD 与任务书一致） | 通过 |

本地工作区不含 `.git` 目录（交付一直通过 GitHub REST Git Data API 以 blob/tree/commit 方式提交，见上一轮 `11_FINAL_DELIVERY_REPORT.md`），因此本地不存在可被其他 Agent 改动的 git 索引/分支；本轮以工作区文件 + 远端 blob 校验为基线。

## 2. 备份有效性与本轮新建备份

### 2.1 既有备份检查（执行前）

| 项目 | GCOS_BACKUP_20261215_021217 |
|---|---|
| 创建时间（UTC） | 2026-12-14T19:47:18Z |
| 状态 | PASS |
| 文件数 | 103,452 |
| 总字节 | 26,960,476,118 |
| 恢复抽样 | 12/12 PASS |
| 非破坏模式 | `non_destructive_mode=true` / `PRUNE_SKIPPED` |

结论：既有备份有效，但创建于上一轮（阶段 D）代码与交付文档变更之前，**存在新增重要内容**（7 项契约修复、真实商品接线、W3 SEO、`platform-inventory` 12 份交付文档等），按 `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004` 新建完整备份。

### 2.2 本轮新建完整备份（执行前基线）

| 项目 | 值 |
|---|---|
| 备份编号 | `GCOS_BACKUP_20261215_164701` |
| 路径 | `I:/GCOS/GCOS_BACKUP_20261215_164701` |
| 创建时间（UTC） | 2026-12-15T10:19:11Z |
| 触发 | `CODE_CHANGE` — `GCOS-POST-DELIVERY-INDEPENDENT-AUDIT-REMEDIATION-001: baseline full backup before P1/P2 remediation code changes` |
| 文件数 | 103,747 |
| 总字节 | 26,983,765,734（约 25,733.72 MiB） |
| ZIP 数量 / CRC | 21 / PASS |
| 恢复抽样 | 12/12 PASS（确定性等距抽样 + 全部关键文件，复制到临时目录逐文件 SHA-256 复核后清理） |
| 完整性校验 | `verify_backup` 逐文件 103,747/103,747 一致（0 mismatch）；生成件 sidecar 7/7 一致 |
| 缺失文件 | 2（旧云端工作区未能从 ZIP 还原的附件，历史既有，非本轮产生；已在备份报告列明） |
| 保留策略 | `--no-prune`（non-destructive，旧备份未删除/未移动/未覆盖） |
| CURRENT 指针 | 已指向 `GCOS_BACKUP_20261215_164701`（`_backup_system/CURRENT.json`，verification=PASS 后才更新） |

过程记录（如实）：`gcos_backup.py backup` 在复制、生成报告、封存生成件之后的最后一步 `os.replace(staging, final)` 遇到一次 Windows 瞬时 `PermissionError [WinError 5]`。随后重试同一 `os.replace` 成功（目录改名为正式备份编号），再用备份系统自身函数 `verify_backup()` 完成全量校验并登记 `index.json` / `backup_log.ndjson` / `CURRENT.json`，结果 PASS（`FINALIZE_EXIT=0`）。未修改备份系统源码，未删除任何数据。

## 3. 冻结边界核对（全部 MATCH）

### 3.1 冻结源码文件

| 文件 | 期望 SHA-256 | 实测 | 结论 |
|---|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 同左 | MATCH |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 同左 | MATCH |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 同左 | MATCH |

### 3.2 Migration 清单

- 方法：`sha256sum *.sql | sha256sum`（与上一轮基线方法一致），文件数 119。
- 实测：`e288d18af1e249502d86df1dbb426d1ff1d5f0075905e1135fa224e20e754f16` — MATCH。

### 3.3 五项关键配置

| 文件 | SHA-256 | 结论 |
|---|---|---|
| `package.json` | `a4b52bbe361982bbd7342229e8a4b0b719aa5b12ac23fe9eab26a09a469ef07a` | MATCH |
| `pnpm-workspace.yaml` | `4fd6f6d5b36b43eacc6d980520aaf3b7a5007f71343c88e649c4961c575740fd` | MATCH |
| `pnpm-lock.yaml` | `b105781eafe5a534e4296d947278f3e0139c1cd6e8ddc3eb4473be0653546fad` | MATCH |
| `tsconfig.base.json` | `3cab4e45c8d1f30788052c9c4418b91a582f6407029f91646442ae47beb9b502` | MATCH |
| `.gitignore` | `e833b63f61884d060a995fcb6a2cb6867333a650a30b4ca2c806a41857226f04` | MATCH |

## 4. 审计问题与执行前发现

| 编号 | 级别 | 审计问题 | 执行前只读确认 |
|---|---|---|---|
| AUD-01 | P1 | FeeSnapshot PostgreSQL Adapter 直接 `pool.query()`，未走统一租户事务 / RLS 上下文 | 确认 `apps/api/src/fees/postgres-fee-snapshot.adapter.ts:71/103/114` 三处直接 `this.pool.query`；`apps/api/src/db/database.module.ts:56-105` 已有 `withTenant()` / `withAuthenticatedTenant()`（事务级 `set_config(...,true)`，COMMIT/ROLLBACK 自动回收，`finally release`） |
| AUD-02 | P1 | FeeSnapshot PG 测试未证明 `gcos_app` 实际角色下的 RLS 隔离 | 确认旧测试用 `admin` 连接做跨租户验证（admin 绕过 RLS，不构成证明）；且默认隔离库 `gcos_phase8_e2e_pg16_rt_001` 中 `to_regclass('public.fee_snapshot')` 为 NULL（表不存在，旧套件即使开门也会 fail-closed 失败） |
| AUD-03 | P1 | 买家店铺页与商品编辑页仍前端 `amountMinor / 100` 固定换算 | 确认 `(buyer)/s/[slug]/page.tsx:127` 与 `dashboard/products/[id]/edit/page.tsx:33`；另发现 `(buyer)/cart`、`(buyer)/order`、`(buyer)/orders`、`(buyer)/refunds`、`dashboard`、`dashboard/orders`、`dashboard/products` 共 10+ 处同类固定 `/100`，本轮一并整改 |
| AUD-04 | P1 | 买家店铺页含未经权威数据源验证的默认商业信任信息 | 确认 `{slug}.gcos.shop` 假域名、`支付由持牌服务商处理`、`工作日 24 小时内响应`、`即时交付` 等；另发现 `(buyer)/s/[slug]/products/[id]/page.tsx` 仍整页硬编码 `ITEMS` mock 商品表 + `Studio Koto` + 退款/授权/支付承诺，属同类更严重问题，本轮一并整改 |
| AUD-05 | P2 | API/Web 的 typecheck/eslint/build 证据不完整（空文件、仅启动日志、丢退出码） | 执行前抽查确认 `docs/internal-readiness/platform-inventory/API_TSC.log`、`WEB_TSC.log`、`API_LINT.log`、`WEB_LINT.log` 等为 0 字节文件（详见 `11_PRODUCTION_BUILD_REPORT.md`）；本轮对每个命令独立保存完整命令/时间/工作目录/HEAD/stdout+stderr/退出码/统计 |
| AUD-06 | 回归 | 上一轮契约修复、真实商品接线、W3 SEO 不得回归 | 纳入 `08_API_REGRESSION_REPORT.md 与 09_WEB_REGRESSION_REPORT.md` 逐项回归 |

额外只读发现（属“全站真实完成度回归，可修则修”）：

- `apps/web/src/components/domain/ProductForm.tsx` 提交 `{priceAmount, currency, summary, type}`，与后端 `CreateProductDto/UpdateProductDto`（需 `amountMinor` / `pricingCurrency` / 创建时 `storeId`，全局 `ValidationPipe` 开启 `whitelist + forbidNonWhitelisted`）不一致；新建页缺少 `storeId` 来源。本轮随货币合同一并修正。
- `apps/web/src/app/(buyer)/pay/[orderNo]/page.tsx` 仍硬编码 `amount="299.00" / productName="品牌视觉设计套件"`（上一轮记录的 `accessToken` 凭证阻塞项）；本轮去除伪造金额/商品文案，保留为阻塞。

## 5. PG16 验证环境说明（隔离、非生产、非账本）

- 现有共享测试容器 `gcos-mvp05-s2-pg16-test`（127.0.0.1:55432）内**没有任何数据库**存在 `public.fee_snapshot` 表；直接在其中应用迁移时，0024-0027 因该容器历史遗留的角色授权状态触发前置检查失败（失败原因记录于此，作为既有容器状态，不修改它）。
- 按仓库既有隔离验证契约（`scripts/phase33_isolated_verify.sh` 的 ISOLATION CONTRACT：专用本地容器 + scratch 库，永不连接生产、永不写权威迁移账本，测试后 drop、零残留，迁移文件只读），本轮启动专用隔离容器：
  - 容器 `gcos-fee-rls-verify-pg16`（镜像 `postgres:16.6`，仅监听 `127.0.0.1:55434`，管理员 `migadmin`，开发用口令，不复用任何生产凭据）；
  - 在 scratch 库 `gcos_fee_snapshot_rls_verify_001` 内按仓库排序规则应用全部 57 个 UP 迁移：**57/57 成功、0 失败**；
  - 验证结果：`to_regclass('public.fee_snapshot')` 存在、`relforcerowsecurity = t`、`gcos_app.rolbypassrls = f`；
  - 该库仅用于本轮 `gcos_app` 真实角色 + 真实 RLS 策略的集成测试，测试完成后 drop（见 `10_PG16_RLS_TEST_REPORT.md` 与 `evidence/`）。
  - 未修改任何迁移文件；未在权威迁移账本登记；未连接生产数据库；默认持久化模式仍为 `memory`，未开启 `postgres` 运行模式，未双写。

## 6. 执行前基线结论

- 远端 HEAD 与任务书一致，无其他 Agent 冲突提交；
- 备份有效且已新建并校验通过本轮执行前完整备份（non-destructive，旧备份保留）；
- 三项冻结文件 + Migration 清单 + 五项关键配置全部 MATCH；
- 六类审计问题均已在只读层面复现并定位到具体文件行号；
- 进入第二阶段：P1 安全整改（FeeSnapshot RLS 与统一租户事务）。
