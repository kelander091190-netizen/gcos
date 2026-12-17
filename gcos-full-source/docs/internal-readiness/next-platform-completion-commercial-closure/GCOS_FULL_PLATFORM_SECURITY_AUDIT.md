# GCOS_FULL_PLATFORM_SECURITY_AUDIT — 全站安全审计结论

- 任务书：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001` §8/§9/§17.2
- 判定：**PASS_WITH_GAPS**（无未解决的可伪造平台 GUC 漏洞；但存在多项明确标注的 P0/P1 缺口）
- 证据目录：本目录 + `next-platform-security-commerce-media/`、`next-security-boundary-commerce-final/` 的 `evidence/**`

## 1. D-001 平台数据库信任边界（核心 P0）
- **0066 最终实现**（`infrastructure/db/0066_phase_platform_security_boundary.sql`）：独立登录角色 `gcos_platform_app`（NOSUPERUSER NOBYPASSRLS，与 `gcos_app` 互不成员，`SET ROLE` 被拒）；37 条平台 RLS 分支由可伪造 GUC 改为 `current_user = 'gcos_platform_app'::name`；`gcos_ops_outbox_replay_v3` 用 **`session_user`**（SECURITY DEFINER 内 `current_user` 恒为 owner migadmin，详见 `REPLAY_V3_PRIVILEGE_SEMANTICS.md`）；11 个平台敏感函数 EXECUTE 从 `gcos_app` 回收并改授平台角色；`ops_audit_entry` ENABLE+FORCE RLS、append-only、`actor_scope='PLATFORM'` 仅平台角色可写读；平台角色 48 表 S/I/U 无 DELETE；`gcos_app` DELETE 表 31→19。
- **独立实测**（`next_0066_db_verify.sh` **PASS=108 / FAIL=0**；security-lead 用真实登录角色重跑 `next_security_audit_guard.sh`）：
  - 平台 GUC 策略：35 `platform_ops_scope` + 2 `platform_context` + 35 `platform_actor_id` → **全部 0**；DB 角色判据 0→**39**；
  - `gcos_app` 伪造 `scope/actor/context` GUC 读 `ops_task`/`ops_outbox_entry` = **0 行**；`SET ROLE` 被拒；`replay_v3`/`file_scan_claim` EXECUTE=false；
  - P5 审计伪造已闭合：`gcos_app` INSERT `actor_scope='PLATFORM'` → RLS 拒绝；MERCHANT 审计仍可写；平台角色 INSERT PLATFORM 成功；
  - `gcos_app` 可执行 SECURITY DEFINER 103→**92**（−11），平台角色 11；DELETE 表 31→19；RLS ENABLE+FORCE 122→123、无 RLS 36→35；Down ACL/策略快照 diff=0、Up×3 幂等；
  - 回归：0056–0060 65/0、0061–0064 192/0、0065 24/0 无回归。
- **应用层**：`PlatformDatabaseModule` fail-closed（缺 `PLATFORM_DATABASE_URL` 直接 `PLATFORM_DATABASE_URL_REQUIRED`、拒绝非 `gcos_platform_app` 连接角色、无共享池回退）；17 个非测试文件注入 `PLATFORM_DATABASE_POOL`（含 ops 存储/任务/feature-flag/outbox-writer/webhook 审计平台路径、SLA/Outbox/FileScan worker、platform-media/distribution worker/media-public）。
- **HTTP 实证**（backend-lead）：未登录平台 Outbox/Media → 401；商户会话/伪造 header → 401（两套 cookie，平台 Guard 前置拒绝，**不是 403**，如实记录）；平台 owner 登录 201、Outbox 200、replay 201；审计行 `PLATFORM|<真实 actor_id>|<request_id>|REPLAY|<target>|reason` 与 HTTP 信封 request_id 一致。
- **未决**：16 个 migadmin 属主 DEFINER 未迁；14 个 token 自认证平台控制台函数仍 `gcos_app` 可执行（0067 候选，待 ChatGPT 决策 A/B/C）；19 张可 DELETE 表、35 个无 RLS 关系；`ops_sla_rule`(7)/`media_channel_provider`(3) 两条历史 `USING(true)` 只读策略（非 GUC 漏洞）。

## 2. RLS / 租户隔离（15 模块，social-data 独立审计）
- 隔离库 `gcos_lead_0066b` 实测：159 表，ENABLE+FORCE RLS 123、无 RLS 35、ENABLE 非 FORCE 0；策略 130（角色判据 39、平台 GUC 0）；PK/UNIQ/FK/CHK=156/122/174/452；索引 469；SECURITY DEFINER 117 且缺 search_path=0；PUBLIC EXECUTE 40 个均 DEFINER=0。
- Orders/Payments/Refunds/Entitlements/Ledger/Reconciliation/Outbox/Disputes/SLA/Fulfillment/Merchant Entity Binding/Identity/Media Distribution/Website Release 核心表与约束完备（IMPLEMENTED_AND_VERIFIED 15；Media Distribution 为 IMPLEMENTED_NOT_VERIFIED，端到端未跑）。
- **P1 R1**：35 张无 RLS 表含疑似租户数据（`ops_incident`/`ops_ticket*`/`ops_notification`/`financial_account`/`settlement_report_batch`/`guest_order_trust_anchor`/`buyer_session` 等）完全依赖应用层过滤；未擅自改 RLS。
- **P1 R2**：27 个 BYPASSRLS owner DEFINER 函数对 `gcos_app` 宽 EXECUTE（20 个已确认内部 token 鉴权；7 个 commercial 函数未逐一核）。
- 账本：Successor V2 权威止于 0022（48/48 SHA 匹配），磁盘 136 文件（68 UP+68 DOWN），未注册 88（0023–0066，含 0066 两项）；`PHASE B: NOT AUTHORIZED`，未执行 `--apply`。

## 3. 身份 / 合规 / MFA（social-identity 审计，31 项）
- IMPLEMENTED 10 / PARTIAL 17 / NOT_IMPLEMENTED 2 / BLOCKED 2。
- KYB 摘要与真实身份文件分离（`merchant_review` 无文档列；`identity_encrypted_object` BYTEA 密文）；**买家 KYC 全仓 0 命中 → NOT_IMPLEMENTED（默认关闭）**；多数 KYB 表来自未执行 0028 → PARTIAL。
- Team&RBAC：邀请/成员 CRUD/角色变更/服务端 Guard 重读 DB role 均实证；动态 RBAC 0047 未执行 → PARTIAL。
- MFA/Step-up：后端真校验实现（interceptor + step-up.service），14 处 Step-up 接入；**P0-1** `.env.example:55`=shadow 但代码 `mfa-enforcement-mode.ts:31` 生产/preproduction 默认 enforce（实际值取决于部署 env）；**P0-2** 结算申请、支付账户 upsert、商户审核决策未接 Step-up；0030 未执行 + real-flow 7 skipped。
- 隐私：审计字段不齐（`platform_audit_log` 缺 request_id/tenant_id、`identity_access_audit` 缺 request_id）；数据保留策略 NOT_IMPLEMENTED（`account-lifecycle.ts:119` 明确不声明法定期限）。
- 文件安全 9 类：跨租户/权限不足/文件不存在/感染/扫描失败 IMPLEMENTED；未登录、entitlement 撤销 PARTIAL；**未支付、退款后 BLOCKED_AUTH**（下载授权链仅查 product status，无支付/退款→entitlement 拒绝闭环）。

## 4. 函数权限 / 审计链
- `PLATFORM_FUNCTION_PRIVILEGE_AUDIT.csv` 44 行：11 组 0066 已回收、6 auth/session、5 策略辅助、14 token 自认证控制台、6 legacy、2 owner-only bootstrap；每行 owner/SECDEF/search_path/EXECUTE/调用点/池/风险/是否需新迁移/测试。
- 平台审计写点 11 处已全部走平台池；`BUYER/MERCHANT/SYSTEM` 审计仍走共享池（合规）；`ops_outbox_delivery_attempt` 写已随 0066 收回 `gcos_app` I/U。

## 5. 依赖与密钥
- 本轮 lockfile 未变（`21fe3d13…`），`pnpm audit` **critical 0 / high 0 / moderate 4 / low 0**（3 条 prod 可达：`file-type`×2、`@nestjs/core`；1 条 dev-only `glob`）；无删依赖/关扫描；SBOM 667 组件；许可证无 GPL/AGPL/SSPL（14 个 `@img/sharp*` LGPL-3.0 为 Next 可选依赖）。
- 硬编码密钥/日志敏感信息静态扫描 0 命中；敏感扫描 21 条均分诊为 BENIGN（历史示例/测试夹具），非 0 命中但真实凭据 0。

## 6. 最终安全判定
- D-001 的核心伪造路径**已闭合且有真实 DB/HTTP 证据** → 不再是"可伪造 GUC"状态；
- 但因 16 个 migadmin-owned DEFINER、14 个 token 函数跨角色调用、35 张无 RLS 表、Step-up 3 处缺失、文件下载 2 类 BLOCKED_AUTH 等，整体安全状态为 **PASS_WITH_GAPS**，不能标 PASS，也不能据此宣布商业发布 READY。
