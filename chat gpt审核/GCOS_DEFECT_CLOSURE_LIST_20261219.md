# GCOS 缺陷闭环清单 — GCOS-INTERNAL-CLOSURE-CONSOLIDATED-REMEDIATION-001

生成日期：2026-12-19
基线分支：`delivery/internal-closure-full-source-20261219` @ `ecfa93a7520cc04ac0dda1c4bf1afa93d6d30163`
权威工作区：`<AUTHORITY_WORKSPACE>`（唯一改码点）
审计方：ChatGPT（独立）；本清单为 WorkBuddy 自检，不替代独立审计。

---

## 一、P0 已确认缺陷（ChatGPT 审查 GitHub 源码确认，全部修复）

### P0-01 财务导出分页不完整
- **模块/文件**：财务导出 / `apps/api/src/financial-ledger/governance/finance-export.service.ts`
- **原始问题**：`exportPeriod()` 只调 `observations.read({limit:1000, afterObservationId:null})` 单页，再在本地按 `observedAt.startsWith(period)` 过滤。目标期间 >1000 条或目标记录不在首批时静默遗漏仍返回成功。
- **修复方法**：改为以 `afterObservationId/observationId` 为游标的逐页扫描；空页终止；检测无效 id、重复 id、游标不推进、读取异常；超过 `FINANCE_EXPORT_MAX_ROWS` 或最大页数显式拒绝；在完整扫描结果上按 period 过滤。
- **修改位置**：finance-export.service.ts:42-141
- **测试**：`finance-export.service.test.ts` 新增 10 用例（>1000、目标不在首批、跨页无重无漏、末页不足、空数据、OPEN 期、读取异常、游标异常、超限拒绝）——10/10 PASS。
- **最终状态**：DONE（定向 + 财务域全量 118/118 PASS）

### P0-02 CSV 公式注入
- **模块/文件**：`apps/api/src/financial-ledger/governance/finance-export.ts`
- **原始问题**：`csvCell()` 只处理 `"` `,` CRLF，无电子表格公式注入防护（`= + - @`）。
- **修复方法**：对 `= + - @` 及前导空白/控制字符触发项加单引号前缀（`/^[\s\p{Cc}]*[=+\-@]/u`，规避 no-control-regex）；保留 RFC 4180 引号/逗号/CRLF 转义；`strictIntegerMinor` 严格校验 `^-?\d+$`；金额列不经 csvCell，合法负数原样保留。
- **修改位置**：finance-export.ts:57-62, 70-73, 83-147
- **测试**：`finance-export.test.ts` 扩展至 16 用例（`=SUM`、`+`、`-`、`@`、前导空格/控制字符、引号逗号 CRLF、普通文本、合法负数/正数/0、非法金额拒绝）——16/16 PASS。
- **最终状态**：DONE

### P0-03 财务审批/期间锁数据库级并发竞态
- **模块/文件**：`apps/api/src/financial-ledger/governance/finance-governance.service.ts`
- **原始问题**：`decideApproval()`/`lockPeriod()` 先读后写无数据库级原子保护；append 每次用全新 ULID 当幂等键，唯一约束无法阻止同一申请写入第二条决策。并发下两管理员都读"无决策"，分别写入都成功。
- **修复方法**：所有写操作包进单事务 + 事务级 `pg_advisory_xact_lock(hashtext(key))` 串行化；审批决策用 `INSERT ... ON CONFLICT DO NOTHING RETURNING` 抢 0071 guard 表（每个 application 一条最终决策），抢不到返回 `FINANCE_APPROVAL_DECIDED`；期间锁用 `(period,state)` guard + 域单调规则；审计 append 改确定性幂等键 + ON CONFLICT。
- **修改位置**：finance-governance.service.ts:108-132/227-280/330-387；api-error.ts:240-241 新增两个错误码；新增迁移 `0071_finance_governance_concurrency_guard.sql` + .down.sql（两张 guard 表，gcos_app/test_app 仅 SELECT/INSERT 无 UPDATE/DELETE）。
- **测试**：
  - 单测 `finance-governance.service.test.ts` 7/7（含 6 受控桩并发场景，明确标注非真实 PG 证据）。
  - **真实 PG16 SQL 层并发验证** `scripts/finance_governance_concurrency_verify.sh`：S1 并发 APPROVE、S2 APPROVE vs REJECT、S3/S4 重复批准/拒绝、S5 并发 LOCK、S6 LOCK vs CLOSE、S7 事务回滚、S8 唯一性可追溯 —— **RESULT PASS=21 FAIL=0，EXIT=0**（73 个 Up 迁移全应用；0071 Up RC=0 / Down RC=0 表消失 / Re-Up RC=0 表恢复逐项记录；每场景保留 worker_rc + DB 断言；S2 胜出 worker A/APPROVED/事件 `...0003` 在 worker_rc、guard 表、审计事件三处一致）。日志：`evidence/finance_governance_concurrency_verify.log`。脚本已去除硬编码本地绝对路径，改为脚本目录自动解析/显式参数，路径解析验证见 `evidence/finance_governance_verify_path_resolution.log`。
  - **真实 NestJS Service + PG16 连接池并发验证**（本补正任务新增，测试类别不同于上条）：`apps/api/src/financial-ledger/governance/finance-governance.pg16.integration.test.ts` 通过真实 `pg.Pool`（max=6）调用 `FinanceGovernanceService`：S2 并发 APPROVE/REJECT 与 S5 并发 LOCK 均为 1 胜 1 败、guard 与 audit 一致 —— **2/2 PASS**。隔离 scratch DB、应用 0001..0071 迁移，临时超级用户角色已删除，凭据脱敏。日志：`evidence/finance_governance_service_pg16_integration.log`。
- **最终状态**：DONE（隔离验证范围；生产部署需另行授权）

---

## 二、P1 源码审查发现的真实缺陷（已修复）

### P1-AUTH-PERM-01 类级权限声明失效导致越权读取
- **模块/文件**：身份权限 / `apps/api/src/platform/platform.guard.ts`
- **原始问题**：原实现只用 `reflector.get(PLATFORM_PERMISSION, handler)`，忽略类级 `@RequirePlatform`。`incident.controller.ts` 类级 `platform:audit:read` 对未单独标注的 GET 路由失效，低权平台会话可读事件。
- **修复方法**：改为 `getAllAndOverride([handler, class])`，保留 handler 级覆盖优先。
- **测试**：新增 `platform.guard.class-level.test.ts` 3 用例（类级拒绝/通过/handler 覆盖）——PASS。
- **最终状态**：DONE

### P1-AUTH-RATE-01 平台 MFA 无限速可在线爆破
- **模块/文件**：`apps/api/src/platform/platform-auth.controller.ts`
- **原始问题**：MFA step-up challenge 与 confirm 验证真实因子但只有 PlatformGuard、无 RateLimitGuard，可对 6 位 TOTP/恢复码在线爆破。
- **修复方法**：对齐商户侧策略，加入 `RateLimitGuard` + fail-closed `@RateLimit`（10/15min，ip+principal+endpoint）。
- **测试**：新增 `platform-auth-rate-limit.test.ts` 2 用例（real Nest 元数据断言 guard 与规则）——PASS。
- **最终状态**：DONE

### P1-USAGE-TENANT-01 跨租户用量记录吞噬
- **模块/文件**：订阅配额 / `apps/api/src/unified/usage-metering.ts`
- **原始问题**：内存 adapter 仅按全局 eventId 去重；生产 adapter 用 `UNIQUE(tenant_id,event_id)+ON CONFLICT`。eventId 来自客户端 DTO、tenantId 来自 session，故内存模式下租户 A 可用某 eventId 静默吞掉租户 B 的同名用量记录，与生产语义不一致。
- **修复方法**：去重键改为 `(tenantId, eventId)`，与生产对齐。
- **测试**：新增 `usage-metering-tenant-isolation.test.ts` 3 用例（跨租户同 ID 均记录、同租户重放幂等、配额按租户隔离）——PASS。
- **最终状态**：DONE

---

## 三、P1 审查确认无新增缺陷的模块（已有防线充分，不虚标修复）

| 域 | 模块 | 依据 |
|---|---|---|
| 4.1 | Session/商户角色/Step-up/团队邀请/身份文档/账户生命周期 | SessionGuard token 按 hash 查+revoked/expired 清 cookie+tenant 从 session 派生；MerchantRoleGuard 能力缺失即拒绝+live role RLS 复查；StepUpService 完整 target/body binding+原子消费+replay ledger；IdentityDocumentStore AES-256-GCM+密钥缺失 503；AccountLifecycle OWNER-only+legal hold+无硬删除 |
| 4.2/4.3/4.4/4.6/4.9 | 商品/购物车/订单/支付/退款/履约/账本 | CreateOrderDto 无金额字段，金额取 DB 快照；checkout_attempt+fingerprint+quote 唯一消费幂等；支付权威证据来自本地可信源非事件自带；markPaidOnce FOR UPDATE+CAS；退款在 withOrderItemLock 内校验 cumulative+amount，DB 层再断言；全程 withTenant(RLS FORCE)；全额退款触发 revokeAllForFullRefund；auto-acceptance 对 dispute/refund fail-closed。核心域回归 253/253 PASS |
| 4.5 | 订阅生命周期/配额/账单 | transitionSubscription 状态机+双层幂等+服务端 evaluateEntitlement+applyPlanChange 重算；quota 正则校验；buildBill 恒 NOT_PRICED/NONE |
| 4.7 | 文件安全 | createUploadIntent 容量闸门先于对象键；confirmUpload magic/MIME/扩展名/版本/sha 强校验+失败隔离；download-url 全量授权+私有 presign+fail closed；presign 非 dev 缺 endpoint 即拒 |
| 4.8 | W1/W2/W3 建站内核 | 单一 Website/Page/Block/Renderer/Version/Release/Publish 内核，RLS 绑 session tenant；publish 单事务快照+指针切换；公开站点只读 immutable release；block-registry 单一权威 web 侧逐条对齐；W3 内核 83 测试 PASS；无三套内核/前端状态冒充持久化 |

---

## 四、SKIP 测试补齐（P1）

- 原有：10 文件 / 118 tests SKIP（注：任务书写 120，实际 CSV 日志核对为 118）。
- 本轮补跑 **34 个真实 PASS**：fee-snapshot 12、unified-pg 8、mfa-real-flow 7、buyer-checkout 4、media-fi 3；另 4 个 DIAGNOSTIC_ONLY 用例跑通但文件头声明"not PASS evidence"，仅诊断不计。
- 仍 SKIP **80 tests**：4 文件（order/platform/file/clamav-timeout）受 `RUN_DB/S3/SCAN_TESTS` 门控，隔离环境仅 postgres/redis 镜像、无 MinIO/ClamAV → `BLOCKED_EXTERNAL`，未伪造。
- 证据：`docs/delivery/GCOS_DELIVERY_GCOS-UNIFIED-INTERNAL-CLOSURE-001_20261219/evidence/skip-p1-*.log`（各 EXIT=0）。
- 关键未覆盖路径：真实 MinIO 版本化私有桶 + ClamAV + BullMQ 端到端链路（上传/隔离/下载拒绝/订单交付/clamd timeout）。

---

## 五、矩阵与交付治理修正

### 143 项矩阵修正（00_FINAL_143_MATRIX.csv，本地通道原地编辑）
- 8 项证据确凿但"验收结论=EVIDENCE_REQUIRED"过时（STORE-007/CAT-005/ORD-010/FEE-007/SEC-007/OPS-003/AN-001/AN-002）→ 验收结论更新为 `PASS_INTERNAL`（状态 DONE 不变，证据真实）。
- FIN-005：验收结论 NOT_IN_SCOPE/状态 NOT_IMPLEMENTED 过时 → 改为 PASS_INTERNAL/DONE，并记录本轮 P0-01/P0-02 修复证据。
- CMS-001/002/003：代码已实现（cms.controller.ts + cms-content.service.ts 接入 website.module.ts:23/24/33 + 单测）但矩阵标 BLOCKED_AUTH 且证据 STATIC_NO_MATCH 属状态失真 → 改为 PARTIAL（基础能力 DONE、高级工作流按 PRD 0.3 降级 P0.5 待授权）。
- 最终分布：DONE 101 / PARTIAL 27 / BLOCKED_EXTERNAL 8 / BLOCKED_AUTH 6 / NOT_IMPLEMENTED 1（合计 143，25 列结构完整）。
- 修正前备份：`00_FINAL_143_MATRIX.csv.pre_reverify_bak`。

### 冻结基线回归阻塞（buyer-migrations.static.test.ts）
- platform.guard.ts 因 P1-AUTH-PERM-01 安全修复导致冻结哈希漂移。裁决：**保留安全修复**（回退会重新引入越权），按既有治理机制在 `intentionallyModified` 白名单登记并注明原因。冻结基线测试 6/6 转绿。

### 全量 typecheck 阻塞
- 4 个 qa-evidence HTTP 证据测试文件的 6 处 TS6133 未使用 import/常量死代码清理（不碰断言/测试逻辑）。API typecheck 转绿，4 证据测试 15/15 PASS。

### Git 历史无共同祖先（任务书第二节）
- 根因：main 与交付分支是两份独立快照历史（main 根 `d50b6009` 审计报告包 / 交付根 `8a16a20e` 全源码快照），非普通分叉；本地浅克隆无 main 引用放大问题。
- 本轮**只读分析未执行任何破坏性 git 操作**。推荐方案：以 main 为 base 新建分支，把 `gcos-full-source/` 和 `chat gpt审核/` 作为纯新增目录叠加（路径不冲突、不动 main、不强推、零丢失）。详见 `GCOS_GIT_HISTORY_ANALYSIS_20261219.md`。

---

## 六、本轮修改文件汇总（权威工作区，待统一同步 Git 副本）

P0 财务：finance-export.ts / finance-export.service.ts / finance-export.test.ts / finance-export.service.test.ts / finance-governance.service.ts / finance-governance.service.test.ts / finance-governance.controller.test.ts / api-error.ts；迁移 0071 up+down；脚本 finance_governance_concurrency_verify.sh。
P1 安全：platform.guard.ts / platform-auth.controller.ts / +2 新测试；usage-metering.ts / +1 新测试；buyer-migrations.static.test.ts（白名单）。
测试清理：qa-evidence-onboarding/team-ops/adm003-005/an003.http.test.ts。
矩阵：00_FINAL_143_MATRIX.csv（+备份）。
证据日志：evidence/finance_governance_concurrency_verify.log、evidence/skip-p1-*.log 等。
