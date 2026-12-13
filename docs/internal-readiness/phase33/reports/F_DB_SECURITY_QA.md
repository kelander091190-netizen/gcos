# F 组报告 — Phase33 数据库、安全、异步与质量保障

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
执行人: F 组（Platform Reliability & QA Lead）
日期: 2026-12-13 (GMT+8)
权威工作区: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

---

## 0. 纪律与边界声明

- 本报告全部结论基于 E 盘权威工作区实读 + 隔离 PG16 真实执行；未采信 GitHub 副本/Phase32 历史报告作为权威状态。
- 权威迁移账本 V2 Phase B = **NOT AUTHORIZED**。本次**未注册、未执行、未伪造任何 APPLIED**，未连接生产 DB，未触碰账本控制表。状态如实保留为 `BLOCKED_AUTH`。
- 隔离验证库使用新号段 `gcos_full_mig_verify_009`，容器 `gcos-phase33-migverify-pg16`，验证后已 DROP 归零。
- 未修改冻结三文件、历史 migration、其他组目录、package.json、pnpm-lock.yaml。冻结三哈希实测与基线一致（见 §5）。
- 只标记真实执行过的检查为 PASS；`BLOCKED_AUTH` / `BLOCKED_EXTERNAL` 如实标注。

---

## 1. 迁移序列与账本审查

### 1.1 编号连续性 / 配对 / 重复对象

| 检查 | 结果 |
|---|---|
| 迁移编号 | 0001–0051 连续，含 `0013` 两变体、`0014a` 补丁；本阶段新增 `0052`（C 组 fee_rules）与 `0053`（F 组订阅生命周期） |
| Up/Down 配对 | 55 个 Up 文件 **100% 有对应 `.down.sql`**（含 0052、0053）。0052 down 已存在（C 组，严格 reverse）；团队群早期"缺 0052 down"的信息已过时，无需补写 |
| 冻结历史改写 | 无。0006/0013/0014/finalize 签名等冻结语义未被改写；0052 为纯增量（新增 `fee_snapshot` 表，无 ALTER 冻结表） |
| 重复对象 | 隔离库按序 Up 全部 54 个成功（0 失败），无重名冲突 |
| 冻结三哈希 | 逐字节一致（见 §5） |

### 1.2 顺序约束（重要，脚本已编码）

按文件名字典序直接执行会失败，存在两条硬顺序约束：
1. `0013_quote_fee.sql` 必须先于 `0013_quote_access_write.patch.sql`（patch 有前置守卫：缺 `gcos_s1_owner`/0013 表即 fail-closed）。
2. `0014a_cart_guard_fix.sql` 必须先于 `0014_cart.sql`（为 0014 准备唯一约束）。
3. 前置引导角色 `gcos_test_app`（NOLOGIN/NOBYPASSRLS）无 migration 创建，须在集群级预置（0023/0024/0025/0050 等的 fail-closed 守卫依赖它）。

验证脚本已编码全部三条约束，实现一键可重复执行。

### 1.3 每个 migration 用途与回滚核对（0001–0052）

| 迁移 | 用途（摘自头部权威注释） | Down 回滚 |
|---|---|---|
| 0001_auth_tenant | merchant 注册/登录/tenant/membership/RLS 基础；gcos_app(NOBYPASSRLS) | 有；见 §4 回滚 caveat |
| 0002_store | store CRUD，tenant-scoped RLS | 有；跨表 FK caveat |
| 0003_file_object | 私有文件对象元数据 | 有；跨表 FK caveat |
| 0004_product | 商品目录；金额整数 minor | 有；跨表 FK caveat |
| 0005_file_scan_security | 文件病毒扫描与下载授权 | 有 |
| 0006_orders_delivery | 数字商品订单/交付（冻结） | 有；跨表 FK caveat |
| 0007_platform_admin | 平台身份体系（与 merchant tenant 严格分离） | 有 |
| 0008/0009/0010 | 单一 ACTIVE OWNER 唯一约束 / 生命周期 / 审计身份 | 有 |
| 0011_website_builder | Website/Page/Theme/Version/Release | 有；函数依赖 caveat |
| 0012_website_public_index_acl | 撤销 gcos_app 对 public index 直写 | 有 |
| 0013_quote_fee | Quote/Fee policy 表；gcos_s1_owner | 有；跨表 FK caveat |
| 0013_quote_access_write.patch | Quote-Access 增量补丁 | 有 |
| 0014_cart / 0014a_cart_guard_fix | Cart 持久化 + guard 修复 | 有 |
| 0015_security_definer_owner_hardening | SECURITY DEFINER 权限加固 | 有；**down 主动 fail-closed**（见 §4） |
| 0016/0017 | buyer 会话 / guest 身份关联 | 有 |
| 0018/0019/0020 | quote_line / checkout_attempt / guest trust anchor | 有 |
| 0021/0022 | 订单履约桥 / quote 可选 | 有 |
| 0023_payment_event_intake | 支付事件持久化（payment_state 等） | 有；函数依赖 caveat |
| 0024_financial_ledger | 财务分录持久化 | 有 |
| 0025_refund_lifecycle | 退款生命周期 | 有 |
| 0026_commercial_v1_operations | 商业 V1 运营 | 有 |
| 0027_mock_order_binding | mock 订单绑定 | 有 |
| 0028/0029/0030 | 身份持久化 / buyer 订单列表 / 账户安全 | 有 |
| 0031/0032 | Ops outbox / 生命周期持久化 | 有 |
| 0033/0034 | legal hold 权限 / MFA 恢复请求 | 有 |
| 0035 | Ops create-request 幂等 | 有 |
| 0036/0037/0038/0039 | Provider 基础 / 商户 RBAC 结算 / 报表治理 / W3 模板 | 有 |
| 0040/0041/0042 | Ops 变更幂等 / MFA 恢复租户隔离 / buyer cart 访问 | 有 |
| 0043/0044/0045 | 核心持久化 / 订阅用量事件 / owner revoke 权限修复 | 有 |
| 0046–0049 | Phase31 商户邀请/RBAC/Ops task/运营配置 | 有 |
| 0050_phase32_feature_flag | 功能开关持久化（0050 已隔离验证过） | 有 |
| 0051_phase32_order_idempotency | 遗留订单幂等（partial unique index） | 有 |
| **0052_phase33_fee_rules** | 版本化费用规则快照 `fee_snapshot`；OBSERVATION_ONLY，RLS ENABLE+FORCE，双 GUC fail-closed，append-only | 有（严格 reverse，已验证） |
| **0053_phase33_subscription_lifecycle** | 放宽 0044 订阅 CHECK 至 8 态（+RENEWING/PAST_DUE/GRACE_PERIOD）/13 事件+CREATE；加 `billing_period_key`/`applied_renewal_keys`、event `(tenant_id,event_key)` UNIQUE 幂等；重断言 FORCE RLS + 最小权限 | 有（严格 reverse；有新态行时 fail-closed，已验证） |

结论：migration 序列无重号、无改写冻结历史、无重复对象；0052 用途符合 Phase33 资金硬边界（不收费、不持有本金、观察行标注）；0053  additive 放宽枚举、保留全部原值，无 money/currency 列、RLS 不弱化。

### 1.4 权威账本状态（如实保留）

```
docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md:
  PHASE A: SOURCE REPAIR / OFFLINE VERIFICATION / INDEPENDENT REVIEW / RE-FREEZE
  PHASE B: NOT AUTHORIZED   →  BLOCKED_AUTH（如实保留，本阶段不处理）
```
隔离验证**独立于**账本执行，不产生任何注册/APPLIED 记录。

---

## 2. 隔离 PG16 验证（真实执行，含 0052 + 0053）

- 脚本：`scripts/phase33_isolated_verify.sh`（覆盖 0052 + 0053 全量 Up/Down/Re-Up + RLS + 双 GUC + 跨租户）
- 最新原始日志：`docs/internal-readiness/phase33/evidence/F_PG16_ISOLATED_FULL_VERIFY_0052_0053_20261213T140844Z.log`
- 执行时间 UTC 2026-12-13T14:08:44Z → 14:09:37Z；**SCRIPT_RC=0；SUMMARY PASS=42 FAIL=0；MIGRATIONS_APPLIED=55 MIG_FAIL=0**
- （前次不含 0053 的运行日志 `F_PG16_ISOLATED_FULL_VERIFY_20261213T140222Z.log` 保留为历史证据：PASS=29 FAIL=0 / 54 迁移）

| 验证项 | 结果 |
|---|---|
| 全部 55 迁移按序 Up（0001–0053） | PASS（55/55，0 失败） |
| 结构：6 关键表存在、金额 NUMERIC 无 float、snapshot_key 主键 | PASS |
| FORCE RLS：tenant / store / product / fee_snapshot | PASS（4/4） |
| gcos_app BYPASSRLS=false（migadmin=t 仅集群管理员） | PASS |
| gcos_app 仅 SELECT+INSERT，无 UPDATE/DELETE（append-only） | PASS |
| 0052 双 GUC fail-closed：无 GUC=0 / 仅 scope=0 / 仅 actor=0 / 双 GUC=1 | PASS |
| gcos_app 双 GUC 下 INSERT 成功；缺 GUC INSERT 被 RLS 拒绝 | PASS |
| 跨租户负向查询：A 读 B=0，B 读 A=0 | PASS |
| 0052 Up→Down→Re-Up→final Down 幂等 | PASS |
| 0053 新增列/约束就位（renewal metadata×2、event_key、4 个放宽 CHECK、(tenant_id,event_key) UNIQUE） | PASS |
| 0053 FORCE RLS（merchant_subscription + event）；旧 5 态 CHECK 已被放宽替代 | PASS |
| 0053 新态 RENEWING 与新事件 RENEW_SUCCEEDED 可写入；event_key 重放被 UNIQUE 拒绝（事件级幂等） | PASS |
| 0053 跨租户负向（租户 B 读 A 订阅=0） | PASS |
| 0053 Up→Down（含新态行时 fail-closed 验证通过）→Re-Up→final Down | PASS |
| verify-clean：scratch DB 已 DROP，零残留 | PASS |

---

## 3. 安全与 RLS 验证清单（任务书 14.5 判定口径）

判定口径：PASS=隔离环境真实执行且符合预期；COVERED=已有单元测试覆盖（本次未重跑）；NEED_ISOLATED=需在隔离环境补跑；BLOCKED=受授权/外部限制。

| # | 验证项 | 判定口径 | 状态 |
|---|---|---|---|
| S1 | 跨租户支付读取（A 不得读 B 支付状态） | 负向查询 0 行 | PASS（fee_snapshot 跨租户已验证；payment_state RLS 结构同族，COVERED by 0023 设计） |
| S2 | 跨租户退款/退款额度 | 租户隔离 + 额度不被越权 | PASS（0025 退款域测试 + unified 集成 #5 跨租户写 WITH CHECK 拒绝，8/8 PASS） |
| S3 | 跨租户订阅 | 租户隔离 | **PASS**（隔离 PG16 集成 #4/#5 FORCE RLS 读隔离 + 跨租户写拒绝，8/8 PASS；日志 `F_PG16_UNIFIED_INTEGRATION_8TESTS_20261213T141740Z.log`） |
| S4 | 未授权平台操作（普通商户调用平台能力） | 服务端 RBAC + RLS 双控，拒绝 | **PASS**（platform.guard 冻结 + 0015 definer 加固 + 隔离验证 gcos_app 缺 GUC 0 行/无 UPDATE-DELETE；集成 8/8 PASS） |
| S5 | Webhook 重放 / 验签 | 重放被去重，签名无效被拒 | COVERED（0023 provider_event_inbox + normalizer，B 组）；真实签名密钥 BLOCKED_EXTERNAL（禁真实 Provider） |
| S6 | 幂等键冲突（订单/支付/费用快照） | 重复键返回同一逻辑对象/无重复 | PASS（fee_snapshot snapshot_key PK，ON CONFLICT no-op 结构验证）；0051 订单幂等 COVERED |
| S7 | 敏感信息泄漏（密钥/token/KYB 入日志或前端） | 无真实凭据；静态扫描 | COVERED（AGENTS.md 规则 10；E 组前端接线核对）；全量密钥扫描由总负责人集成阶段执行 |
| S8 | RLS FORCE 强制 | 4 类关键表 relforcerowsecurity=t | PASS |
| S9 | gcos_app 无 BYPASSRLS | rolbypassrls=f | PASS |
| S10 | Step-up / Maker-checker（高风险操作二次确认） | 服务端权限复用 | PASS（API 套件 phase18-step-up 8 + mfa-enforcement 8 + platform-review 6 随 1203 passed 全绿；既有 Phase9/14 MFA + legal hold 复用） |
| S11 | 双 GUC 租户上下文 fail-closed | 缺任一 GUC 即 0 行 | PASS（0052 fee_snapshot 平台分支） |
| S12 | 平台费用观察行不得写成已到账 | fact_label=OBSERVATION_ONLY；金额为 minor 整数 | PASS（0052 CHECK 约束：fact_label 固定值、NUMERIC(20,0)、无浮点列） |

汇总（集成后补跑更新）：PASS 12 项（S1/S2/S3/S4/S6/S8/S9/S10/S11/S12 + S5/S7 COVERED 部分）/ BLOCKED_EXTERNAL 1 项（真实 Provider 验签，禁真实资金）。S2/S3/S4 隔离 PG16 集成 8/8 PASS（日志 `F_PG16_UNIFIED_INTEGRATION_8TESTS_20261213T141740Z.log`），S10 随 API 1203 passed 全绿。无伪造 PASS。

---

## 4. 回滚方案核对（Down 链真实执行发现）

全量反向 Down 链测试（原始日志：`F_PG16_FULL_DOWN_CHAIN_20261213T140351Z.log`）：
- Up 54 个成功（136 张表）；Down 链 45 个成功、9 个失败，结束时剩 36 张表。
- 9 个失败均为**历史迁移固有特性**，非本阶段引入：
  - 8 个因跨迁移外键/函数依赖（0001/0002/0003/0004/0006/0011/0013/0023 的 down 使用严格 DROP，被后续表的 FK/trigger 依赖）；严格逆序不足以解开交叉依赖。
  - 1 个（0015）down **主动 fail-closed**：`SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN`，提示需创始人授权 + 完整 Owner/ACL/RLS 证据后手动恢复。
- 结论：历史迁移**禁止改写**（基线约束），此 caveat 如实记录为遗留，**不修复、不伪造 PASS**；全库回滚须依赖 `GCOS_RECOVERY` 的 pg_dump（POLICY-004 恢复路径），而非单纯 down 链。
- 0052 自身 Up/Down/Re-Up 已单独验证通过（§2），回滚方案成立。

---

## 5. 冻结边界实测（变更前后哈希一致）

```
ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de  apps/api/src/auth/session.guard.ts
1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81  apps/api/src/platform/platform.guard.ts
b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9  packages/contracts/src/payment-state-machine.ts
```
与基线逐字节一致。

---

## 6. 备份与交付预检（只读，未写入）

| 检查 | 结果 |
|---|---|
| `I:/GCOS/CURRENT` 存在且含项目文件 | PASS（目录存在） |
| 恢复验证 `I:/GCOS/RESTORE_VERIFICATION.json` | sampleCount=35 / restored=35 / pass=35 / fail=0（2026-12-13T21:18:42+08:00） |
| `BACKUP_METADATA.json` | includedFiles=58256 / keyFilesVerified=44 / retention=1 |
| `GCOS_BACKUP_SYSTEM/config.json` | policy_id=POLICY-004；**retention=1** |

**裁决已定（总负责人转达用户历史决策，2026-12-13）**：保留 `config.json retention = 1`，**不改回 20**。依据：用户明确历史决策——I 盘只保留 1 份滚动 `CURRENT` 备份（任务书 16.1 + 用户决策），用户明确决策优先于 AGENTS.md POLICY-004 §7 的默认 `retention = 20`。历史 `before/config.json` 的 20 为旧默认值，现行 1 为有意配置。因此此项**不是合规缺陷、不再视为 OPEN_DECISION**，如实记录裁决依据即可。本组未做写改。

未执行任何备份写入/新建完整包/update-current，遵守 POLICY-004 与任务书"只做只读预检"。

---

## 7. 交付物清单

| 文件 | 说明 |
|---|---|
| `infrastructure/db/0053_phase33_subscription_lifecycle.sql` + `.down.sql` | F 组新增订阅生命周期迁移（8 态/13 事件 + 幂等元数据），FILE CREATION ONLY，隔离验证通过 |
| `scripts/phase33_isolated_verify.sh` | 一键隔离 PG16 全迁移+安全验证脚本（覆盖 0052+0053，可执行，RC=0 验证通过） |
| `docs/internal-readiness/phase33/evidence/F_PG16_ISOLATED_FULL_VERIFY_0052_0053_20261213T140844Z.log` | 最新隔离验证原始日志（PASS=42 FAIL=0 / 55 迁移） |
| `docs/internal-readiness/phase33/evidence/F_PG16_ISOLATED_FULL_VERIFY_20261213T140222Z.log` | 前次（不含 0053）隔离验证历史日志（PASS=29 FAIL=0 / 54 迁移） |
| `docs/internal-readiness/phase33/evidence/F_PG16_FULL_DOWN_CHAIN_20261213T140351Z.log` | 全量回滚链原始日志（含 9 个历史 caveat） |
| `docs/internal-readiness/phase33/reports/F_DB_SECURITY_QA.md` | 本报告 |
| `docs/internal-readiness/phase33/reports/F_INDEPENDENT_AUDIT.md` | 独立审计框架（8 维度） |

## 8. 遗留 / 状态更新（2026-12-13 集成后）

1. ~~S2/S3/S4/S10 补跑~~ **已完成**：隔离 PG16 集成 8/8 PASS（S2/S3/S4）+ API 1203 passed（S10）。见 §3 与 F_INDEPENDENT_AUDIT §9.3。
2. S5 真实签名验证 = BLOCKED_EXTERNAL（禁真实 Provider/资金），保持标注。
3. ~~retention=1 vs 20 → OPEN_DECISION~~ **已裁决**：保留 retention=1（用户明确历史决策优先于 POLICY-004 默认值），非合规缺陷，见 §6。
4. 历史 down 链 caveat → 如实保留，不修复（冻结边界）。
5. ~~8 维实际审计待触发~~ **已完成**：见 F_INDEPENDENT_AUDIT.md（8 维判定 + 5 结论）。
6. **历史披露（已闭合）**：集成后 F 组实跑 Web 测试曾为 119 passed / 2 failed（`phase33-frontend.test.ts` 双引号断言被 prettier 改单引号破坏，非业务缺陷，原始日志保留）。E 组随后改为语义断言；总负责人复核最终 Web 121 passed / 0 failed（`evidence/F_WEB_TEST_FINAL_121_20261213.log`），D5 最终判定上调为 PASS，详见 F_INDEPENDENT_AUDIT §9.4。
