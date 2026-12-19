# 04_IMPLEMENTATION_REPORT — 实施报告

> ⚠️ **推送后状态（POST-PUSH-003）**：本报告正文 HEAD/推送字段为实施结束快照（`bc1244df…`，未推送）的历史口径。REMEDIATION-002 成果其后已由用户授权推送，当前权威 HEAD=`a66bd830…`（本地=远端 delivery、clean；main=`aeeb3afd…` 未动）；详见 `docs/internal-readiness/final-internal-completion/GCOS_POST_PUSH_STATE_003.md`。

## 1. 组织方式

按项目专用工程流程，以总指挥 + 三条并行工作线执行一个统一任务（非拆成小阶段）：

- P0-A1~A5：审计文档与证据一致性收口（audit-docs）。
- P0-3.1：Step-up Ticket 安全整改（step-up-fix）。
- P0-3.2：账户关闭卖家侧检查（account-closure）。
- 总指挥：接管核验、备份纪律、矩阵事实核验、全量门禁、交付收口。

## 2. 已实施内容

### 2.1 Step-up（P0-3.1）

- 请求体关键参数绑定：`canonicalStepUpBinding()` + `boundBodyHash` + consume 校验；改参返回 `MFA_STEP_UP_BINDING_MISMATCH`。
- 单次消费原子性：`Map.delete()` CAS + 独立 `consumed` ledger；25 并发仅 1 成功。
- 真实审计 sink：`AccountSecurityService.auditStepUpEvent()` → `auth_security_event`，覆盖签发/消费 SUCCESS/DENIED。
- `merchant_review_decision` 三处元数据一致性专项测试。
- 多实例持久化未擅自实施，产出决策证据；MFA 保持 shadow。

### 2.2 账户关闭（P0-3.2）

- `assertClosurePrerequisites()` 在买家侧 3 项之外新增卖家侧 6 项：未完成订单、未结退款、未结争议、未完成履约、未结结算、法律保留；空 scope fail-closed。
- 所有查询按 `tenant_id=$1` / `user_id=$2` 限定，GUC 同事务 SET LOCAL；退款经 SECURITY DEFINER `gcos_refund_list_by_tenant($1)`。
- 错误码结构化 `ACCOUNT_CLOSURE_*`，不降级为 `NOT_SUPPORTED`；不执行 purge，`permanentDeleteAllowed=false` 不变。

### 2.3 报告与证据收口（P0-A1~A5）

- W3 报告：W2 模板复制/兼容矩阵由 PARTIAL 改 DONE，Web 测试 323。
- 账户生命周期报告：L8 由 DEFECT 改 DONE，原 DEFECT 保留 history。
- 发布准备报告：区分任务基线/最终交付 HEAD；备份数字 68,334 文件 / 精确字节数以 `<BACKUP_ROOT>/BACKUP_METADATA.json` 为准 / 以 `<BACKUP_ROOT>/SOURCE_HASH_MANIFEST.tsv` 实测为准，旧快照保留。
- Step-up HTTP 报告：版本覆盖关系 + §6.1 历史快照 + §6.2 修复后状态。
- 新建逐份比对证据 `GCOS_REPORT_CONSISTENCY_EVIDENCE_002.md`；`REPORT_CONSISTENCY_STATUS=PASS_WITH_GAPS`。
- 原报告复制到 `history/20261218_before_REMEDIATION_002/`，不删不覆盖。

### 2.4 Lint 等价修复

- `step-up-ttl.test.ts` 两处 `prefer-const`；`media.dto.ts` 6 条正则告警（等价写法 + 有意的 control-regex 注释）。语义不变，仅让 lint 门禁全绿。

### 2.5 未实施（按边界）

- 63 项缺口中受授权/决策阻塞的部分：未写 0067/0068；未改 RLS/DELETE/DEFINER；未做真实资金/Provider/OAuth/身份/MinIO/ClamAV；未启动 Ledger 阶段 B；未执行 purge 或生产迁移。
- 未重跑完整 HTTP Ticket 22 项 runner 与 20 项浏览器 E2E 全集，保留历史证据并标 NOT_RUN。

## 3. 复用而非重写

- 复用现有 `StepUpService`、`AccountSecurityService`、`postgres-account-lifecycle.store.ts`、`unified/subscription.ts`、`usage-metering.ts` 等模块，只在原文件上做增量修复。
- 未新建 W1/W2/W3 引擎、未新建支付状态机、未新建备份体系、未新建 Git 仓库。

## 4. 关键决策

- 不把 body 绑定设为强制：保持旧 unbound 票据兼容，避免未经前端/合约协同破坏既有调用。
- 不把 Ticket 改 Redis/DB：属 DEC-04/05，需 owner 决策。
- 不把 PARTIAL 批量改 DONE：授权/决策阻塞项保留原状态。
