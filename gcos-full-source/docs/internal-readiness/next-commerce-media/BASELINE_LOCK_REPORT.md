# BASELINE_LOCK_REPORT — GCOS-NEXT-COMMERCE-CLOSURE-AND-MEDIA-NATIVE-IMPLEMENTATION-001

- 记录时间（UTC）：2026-12-16T01:50Z 起
- 工作区（源码/测试执行）：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- Git 交付克隆：`C:\Users\Administrator\gcos_git_work\gcos_remediation_clone\gcos-full-source`
- 仓库/分支：`kelander091190-netizen/gcos` → `delivery/full-source-20261214`
- 本报告全部数据均为本阶段重新实读/实跑所得；上一轮报告仅作对照，不代替本轮基线。
- 本阶段开始前未修改任何源码、Migration 或数据库。

## 1. 真实 Git HEAD 与远端

| 项 | 值 |
| --- | --- |
| 本地 HEAD（开始核实） | `80c2d7d2b88893b9ce258b54af4fc8653dfdd21a` |
| 远端 `delivery/full-source-20261214` | `80c2d7d2b88893b9ce258b54af4fc8653dfdd21a`（一致） |
| 远端 `main` | `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`（未变，冻结） |
| `git status --porcelain` | 空（干净） |
| 最近提交链 | `dd47b2ee` → `6c6c8d3e` → `5070641f` → `80c2d7d2` |
| `80c2d7d2` | 上一包最终报告回填提交 |
| `5070641f` | 上一包主提交：0056 FORCE RLS + 0057 权限矩阵 + Ops RLS 上下文 + 任务中心严格分页/同事务审计 |

未假定上一轮 HEAD 仍为旧值；以上为本阶段真实读取结果。

## 2. 分支与工作区状态

- 工作分支：`delivery/full-source-20261214`（唯一允许推送分支）。
- `main` 未改动，禁止改动。
- E 盘工作区无 `.git`（历史约定，不擅自 `git init`），用于安装依赖与运行测试；Git 克隆用于提交与推送，两者在本阶段开始前内容一致。
- Git 克隆 `core.autocrlf=true`：提交证据须 `git -c core.autocrlf=false add -f`；既有文件改动保持 CRLF。

## 3. Migration 0056 / 0057 实际提交与 SHA256（本轮复算）

| 文件 | SHA256 |
| --- | --- |
| `infrastructure/db/0056_phase_unified_tenant_isolation.sql` | `e5c5ff62cda9c7666e9aca89dbd1813329e0209e234dd14896a2ab5c72f15f07` |
| `infrastructure/db/0056_phase_unified_tenant_isolation.down.sql` | `6077692257cb06695ee8e6f495d16fd85f814ba7d9f664c05ac204166e3081de` |
| `infrastructure/db/0057_phase_unified_platform_permission_restore.sql` | `cbc483eb2e4fc128a10af6c9da8b579e9e9f8b0ac9b0b52d670ac7dc74431dcf` |
| `infrastructure/db/0057_phase_unified_platform_permission_restore.down.sql` | `3db712850299ccec027f023d3050db36dbfb8607a619fe84c1bc41df96776786` |
| `scripts/unified_0056_0057_db_verify.sh` | `d297e34904b2de8b76b3881afa4241a97d6ea39a083a42a65e09a2bea2b9b36a` |

均提交于 `5070641f`，工作树干净，未被本阶段修改。 Migration 编号现状：`infrastructure/db/` 最大编号为 `0057`，因此本阶段新增 Migration 的第一个唯一可用编号为 `0058`（在执行前再次以目录实际列表核实）。

## 4. 上一轮交付报告与证据（对照用）

目录：`docs/internal-readiness/unified-aftersales-security-media/`（24 文档 + `evidence/` + `SHA256SUMS.txt`，sha256 `930fc25565878e5308615568e217e3e9fe7116813940dc4411f873b1cbdbcd32`）。

| 证据 | 关键结论 | 备注 |
| --- | --- | --- |
| `FINAL_DELIVERY_REPORT.md` | IMPLEMENTATION PASS_WITH_GAPS / MEDIA NOT_IMPLEMENTED 等 | 上一包自述，本轮不直接采信 |
| `DECISION_REQUEST_MIG_LEDGER_0056_0057.md` | 请求批准 0056/0057 进入 V2 Ledger 登记 | 待决策，不阻塞本轮 |
| `evidence/db/unified_0056_0057_verify.log` | 隔离 PG16 86 PASS / 0 FAIL | 本轮 3.2 重新审计 ACL |
| `evidence/api_vitest_full.log` | 181 files passed / 20 skipped，1351 tests passed | 本轮已重新运行（见 §8） |
| `evidence/api_typecheck.log` | TSC_EXIT=0 | 本轮已重新运行（见 §8） |
| `evidence/pnpm_audit_unified.json` | 705 deps：critical 3 / high 18 / moderate 31 / low 6 | 本轮重跑审计见 §9 |

## 5. Migration 0056 / 0057 隔离日志（上一轮）与本轮复核

- 上一轮隔离 PG16：容器 `gcos-phaseE-remediation-pg16`（PG 16.6，127.0.0.1:55435），scratch DB `gcos_unified_verify_001`，全量 0001..0057 顺序应用，86 项断言 PASS。
- 本轮（3.2）新建 `scripts/acl_0056_rollback_audit.sh`，同容器 scratch DB `gcos_acl_audit_001`，以 `aclexplode` 对 public schema 的关系/函数/列/模式 ACL 与 gcos* 角色属性做全量快照：
  - S0（0055 后）→ 0056 Up → S1：`gcos_app` 在 `order_access` 上 DELETE/UPDATE 被回收，保留 SELECT/INSERT；新增 `gcos_order_access_resolve(text,character)`（owner `gcos_platform_definer_rls`，EXECUTE 仅 `gcos_app` 与 owner 自身）；新增 `gcos_platform_definer_rls` 对 `order_access` 的 SELECT；三表 RLS ENABLE + FORCE。
  - 0056 Down → S2：**S0 == S2，diff 行数 0**，ACL 基线被精确恢复（Down 中 `GRANT UPDATE, DELETE ON order_access TO gcos_app` 与 0055 基线一致，非多余授权）。
  - ReUp → S3：**S1 == S3，diff 行数 0**，幂等。
  - 业务路径（gcos_app）：租户 A 仅见自身 1 行、租户 B 见 0 行、无 GUC 见 0 行（fail-closed）、resolver 返回租户 A、直接 UPDATE/DELETE 被拒。
  - 结果：**30 PASS / 0 FAIL**，日志 `evidence/security/acl_0056_rollback_audit.log`。
  - 结论：**0056 Down 无需修复 Migration**；`ops_dispute` / `ops_dispute_evidence` 的 RLS 状态在 Down 后恢复为未启用（diff 为 0 覆盖角色属性与全部 ACL）。

## 6. Migration 权威登记现状

- `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md`：状态 `SUCCESSOR_V2_AUTHORITATIVE`；控制源 `infrastructure/db/postgres_migration_ledger_control_v2.sql` SHA256 `a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2`；`PHASE A` 完成，`PHASE B: NOT AUTHORIZED`。
- `scripts/migration_ledger_executor_v2.py`：Phase B gate 需创始人批准；V2 seed 仅覆盖 0001–0022；`0052–0057` 未登记。
- 结论：0056/0057 及本阶段新增 Migration 均**不得写入权威 Ledger**（未授权），本阶段延续"隔离 PG16 验证 + 不篡改既有 Ledger + 不改历史 Migration"策略；已在 `MIGRATION_LEDGER_STATUS.md` / `CHATGPT_DECISION_REQUESTS.md` 记录待决策项。

## 7. 当前表 / RLS / 权限 / 角色矩阵现状（基线）

- 角色（隔离容器实测）：`gcos_app` NOSUPERUSER NOBYPASSRLS LOGIN；`gcos_platform_definer_rls` NOLOGIN NOSUPERUSER BYPASSRLS；`gcos_platform_definer`、`gcos_ops_definer`、`gcos_public_index_definer`、`gcos_s1_owner`、`gcos_order_binding_owner`、`gcos_financial_owner`、`gcos_commercial_v1_definer` 等。
- 0056 后强制 RLS 表：`order_access`、`ops_dispute`、`ops_dispute_evidence`（ENABLE + FORCE，gcos_app 直接 DML 受策略约束）。
- 0057 平台角色权限矩阵（`public.gcos_platform_role_permissions(platform_role_name)`）：OWNER 16 / ADMIN 15 / SUPPORT 10 / VIEWER 7 / SRE 2；本轮 3.3 逐项核验见 `RBAC_PERMISSION_MATRIX_REPORT.md`。
- 既有 RLS 表（历史阶段）：`ops_outbox_entry` 等按 0031/0048 已有策略/定义者函数；本阶段新增表将全部纳入 RLS 审计清单（见 `MEDIA_RLS_SECURITY_MATRIX.md`）。

## 8. API / Web 测试基线（本轮重跑）

| 项 | 命令 | 结果 | 证据 |
| --- | --- | --- | --- |
| API 类型检查 | `apps/api/node_modules/.bin/tsc --noEmit -p tsconfig.json`（E 工作区） | `TSC_EXIT=0` | `evidence/api/typecheck_baseline.log` |
| API 单测 | `apps/api/node_modules/.bin/vitest run`（E 工作区） | **181 passed / 20 skipped**（201 files）；**1351 passed / 215 skipped**（1566 tests）；`VITEST_EXIT=0` | `evidence/api/vitest_baseline.log` |
| Web 类型检查/测试 | `apps/web` tsc + vitest | 见 `evidence/api/web_typecheck_baseline.log`、`web_vitest_baseline.log` | 本轮重跑 |

说明：Git 克隆未安装 `node_modules`，测试在 E 工作区执行；提交前将改动文件同步至两处。

## 9. 依赖审计基线

- 上一包：`pnpm audit --json` → 705 deps，critical 3 / high 18 / moderate 31 / low 6，exit 1（`evidence/pnpm_audit_unified.json`）。
- 本阶段将重跑并产出 `evidence/security/pnpm_audit_baseline.json` 与 `DEPENDENCY_SECURITY_REPORT.md`（第十一章）。

## 10. Media 现有代码 / 文档 / 契约

- 代码：`apps/api/src/` 无 `media/` 模块；`grep -ril media apps/api/src --include=*.ts` 仅命中无关引用（quote/tenant-lifecycle/website 等注释/字段），**Media 后端零实现**。
- 前端：`apps/web/src/app/{dashboard,platform,portal,(buyer),(marketing)}` 下无 Media 页面/路由/组件，**Media 前端零实现**。
- 文档：上一包有 `MEDIA_*.md` 7 份（领域架构/数据模型/API 契约/Worker/归因/权限矩阵/前端集成），但均为设计契约，**无实现**；本阶段需实际开发并回填实现证据。
- 浏览器/HTTP E2E：上一包无 Media 真实 E2E。
- 交易闭环：商品/店铺/Checkout/Order/Mock Payment/Fulfillment/Entitlement/文件下载/Refund/Dispute 已有实现与上阶段验证，本阶段需复核并补齐 10.5 A–M。

## 11. 订单-支付-履约-退款-争议调用链（基线摘要）

- Order：`apps/api/src/order/order.service.ts`（`resolveAccess` 走 `gcos_order_access_resolve`）、`buyer-checkout.service.ts`、`buyer-order.service.ts`；写入 `order_access` 在 `withTenant` 事务内。
- Payment：`apps/api/src/payment-intake/mock-payment-bridge.service.ts`（MOCK_ONLY）。
- Fulfillment/Entitlement：`apps/api/src/fulfillment/`（`fact.to` 出口）。
- Refund/Dispute：`apps/api/src/refund/`、`apps/api/src/ops/`（DisputeService / PostgresOpsStore / Outbox）。
- Files：`apps/api/src/files/file.service.ts`（上传意图、确认、quarantine/pending、`scanQueue.enqueue`、rescan、presign）；当前无魔数校验/真实扫描客户端（仅 `@gcos/scan-core` 与超时单测）。
- Outbox：`public.ops_outbox_entry`（0031，PENDING/SENT/DEAD_LETTER，lease_owner/lease_until_ms/generation，定义者函数 `gcos_ops_outbox_claim` / `gcos_ops_outbox_mark`）；`ops.notification.ts` 仅手动 `relayOutbox`/`retry`，无自动 Worker/cron。
- SLA：仅 `ops-task.service.ts` `slaOverdue` + 内存 `support.sla_hours`，无持久化规则/Worker。

## 12. 本阶段未完成项的真实状态（开始执行时）

| 项 | 状态 |
| --- | --- |
| Outbox 自动 Worker（租约/退避/死信/重放/健康/平台 API） | NOT_IMPLEMENTED |
| SLA 引擎（持久化规则/Worker/告警/升级） | NOT_IMPLEMENTED |
| 文件安全（魔数/MIME/大小/哈希/扫描状态机/Mock 扫描器/MinIO+ClamAV 适配/下载授权） | NOT_IMPLEMENTED（仅既有上传/队列骨架） |
| Media 八子域（M1–M8）DB/API/Worker/Mock Adapter | NOT_IMPLEMENTED |
| Media 商户后台 8 页面 + 平台 Media 监控 | NOT_IMPLEMENTED |
| 交易闭环 A–M 复核补齐 | PARTIAL（既有链路存在，未按本任务书逐项复核） |
| 依赖 Critical/High 修复 | NOT_IMPLEMENTED（基线 critical 3 / high 18） |
| HTTP E2E / 浏览器 E2E / 本阶段隔离 PG16 全量 | NOT_RUN |
| Migration Ledger V2 登记 0056+ | BLOCKED_DECISION（Phase B 未授权） |
| 平台双 GUC 信任边界决策 | 材料待提交（`CHATGPT_DECISION_REQUESTS.md`） |
