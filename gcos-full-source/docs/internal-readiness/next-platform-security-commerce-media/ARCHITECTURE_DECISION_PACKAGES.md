# ARCHITECTURE_DECISION_PACKAGES — 决策包索引（D-001 … D-006）

- 任务书：`GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001` §16
- 本文件为**汇总索引**；每一项决策的完整论证、证据引用、迁移与回滚说明以其源文档为准。
- 状态口径：**决策项 = 需要业务/架构负责人拍板后才能实施的改动**。本阶段已把"可做的工程准备"做完（独立池模块、Worker DI、GUC 生命周期测试、权限位、状态机、对账入口等），但**不代替决策**，也未假称已闭合。

| 编号 | 主题 | 源文档 | 需要决策什么 | 现状（未决策前） |
|---|---|---|---|---|
| D-001 | 平台数据库信任边界 | `D001_PLATFORM_DB_TRUST_BOUNDARY_DECISION_PACKAGE.md`（另见 `PLATFORM_DB_TRUST_BOUNDARY_EVIDENCE.md`、`evidence/db/PLATFORM_TRUST_BOUNDARY_RAW.log`） | 采用 A / B / C 中哪个架构；推荐 **C = A 独立平台角色+独立池为骨架 + B 最小集**。 | **P0 未闭合（OPEN）**：实测 `gcos_app` 可自行设置平台 GUC 越权（见下） |
| D-002 | 迁移账本（Ledger）差异 | `MIGRATION_LEDGER_ALIGNMENT_REPORT.md` | 是否/何时为 0023–0065 的 43 对 UP/DOWN 注册账本、谁授权 Phase B 执行 | 权威 Ledger 未被修改（三哈希不变）；`PHASE B: NOT AUTHORIZED` |
| D-003 | SLA 7 条规则的业务时限 | `SLA_BUSINESS_DECISION_PROPOSAL.md` | 7 条规则各自的时限/升级对象/暂停恢复策略 | 7 条规则保持 **disabled / NULL / PENDING_BUSINESS_DECISION**，未自填任何时限 |
| D-004 | 文件扫描的架构与策略 | `FILE_SECURITY_REPORT.md` §5 | 扫描 worker 的部署形态（推荐 B：独立扫描 worker 进程）与超时/重试/隔离默认值 | 扫描状态机与下载授权闭环已落地；真实 MinIO/ClamAV 仍 BLOCKED_EXTERNAL |
| D-005 | Lead 保留期 | `MEDIA_DOMAIN_COMPLETION_REPORT.md` §5（另见 `MEDIA_DISTRIBUTION_RELIABILITY_REPORT.md`） | 是否启用自动过期/匿名化、保留天数（建议值 365）、清理模式（建议先 MARK_EXPIRED） | **默认禁用**：`enabled=false`、`decision_status=PENDING_BUSINESS_DECISION`、`purge_mode=MARK_EXPIRED`；`pg_proc` 中清理函数 = 0 |
| D-006 | Media 发布结果不确定时的 Adapter 查询/幂等/恢复协议 | `MEDIA_DOMAIN_COMPLETION_REPORT.md` §6 | 外部 Adapter 在超时/不确定结果下的查询接口、幂等键语义、恢复与对账协议 | 已实现 `UNKNOWN_RESULT` + `reconciliation_required` + 人工对账入口；Mock Adapter 9 场景在单测层覆盖 |

---

## D-001 摘要（P0，最高优先级）

### 实测事实（硬证据，来自 db-lead 与 qa-lead 两次独立执行）
- `gcos_app` 仅执行 `SET LOCAL app.platform_ops_scope='1'` 即可读取平台策略表 `ops_sla_rule` **7 行**（qa 实测，`evidence/qa/ev_qa_deep_tests.log`，`VERDICT=D001_BYPASS_CONFIRMED`）。
- `gcos_app` 伪造双 GUC 后可跨两个租户读行（db-lead 实测，`VERDICT=FORGEABLE_BY_gcos_app`）。
- 会话级 `SET`（非 `LOCAL`）跨事务仍然生效（`SESSION_LEVEL_GUC_SURVIVES`）。
- `gcos_app` 直接调用 `gcos_ops_outbox_replay_v3(...)`：**带伪造 GUC 时不报 42501，进入函数体报 `OPS_OUTBOX_NOT_FOUND`；不带 GUC 才报 `OPS_OUTBOX_REPLAY_FORBIDDEN`** → 授权仅依赖可伪造 GUC。
- `SET LOCAL` 在 COMMIT/ROLLBACK 后自动清空（事务本地性成立）。
- 结构性盘点：117 个 SECURITY DEFINER 函数中 **16 个 owner 为超级用户 `migadmin`**（含 outbox 全 family、`gcos_file_scan_claim`、`gcos_platform_report_aggregates`）；**31 张表对 `gcos_app` 开放 DELETE**；**36 个关系既无 RLS 也无 FORCE**；旧式平台 GUC 仍有 12 条策略；PUBLIC 可执行 `gcos_*` 4 个（`gcos_tenant_id`、`gcos_user_id` 及 2 个 website 触发器助手）。

### 现状判定
- `PLATFORM_DATABASE_POOL`（`apps/api/src/db/platform-database.module.ts`）已存在，但**是壳**：`PLATFORM_DATABASE_URL` 未设时回落到共享池、连接角色仍是 `gcos_app`、RLS 策略判据仍是双 GUC。→ **对 P0 零闭合**。
- 结论：**本轮 P0 未修复**；不包装成 PASS。

### 推荐方案（security-lead 结论，未弱化）
- 推荐 **C**：A（独立平台角色 + 独立连接池）为骨架，叠加 B 的最小集（既有高敏 SECURITY DEFINER 入口改为 DB 侧校验，而非读 GUC）。
- **A 闭合的四条判据，缺一不可**：
  1. RLS 平台分支判据改为 `current_user = 'gcos_platform_app'`（而非 GUC）；
  2. 不把 `gcos_platform_app` 授予 `gcos_app`（无成员关系）；
  3. 删除所有 GUC 平台分支；
  4. `PLATFORM_DATABASE_URL` 缺失时**不再回落**到共享池（fail-closed）。
- **B 的硬约束**：身份来源必须不是 `gcos_app` 能自设的东西（`current_user` / 独立角色 / DB 侧 actor 表 + 独立凭据）；**读 GUC 的校验必然可绕过**。
- 选 C 会触发新迁移（建议 0066）与连接池/Worker 改造；回滚方式与影响面见 D-001 文档 §3.12/§8。

---

## D-002 摘要（Ledger）
- V2 账本注册 48 行（24 UP + 24 DOWN），覆盖 0001–0022，48/48 SHA 匹配。
- 磁盘 67 UP + 67 DOWN（+5 非编号 = 139 sql），**未注册 86 文件 = 43 UP（0023–0065）+ 43 DOWN**。
- 本轮未修改权威 Ledger（control v2 `a1ee16ca…`、V2 视图 `d2f17b9d…`、AUTHORITY_STATUS `f25ae1ed…` 未变），未写任何执行记录；0001–0065 仅在隔离 scratch 库验证。

## D-003 摘要（SLA 7 规则）
- 7 条规则全部保持 disabled / NULL 时限 / `PENDING_BUSINESS_DECISION`；本阶段只补齐 Worker、版本、状态机、暂停/恢复、WARNED→BREACHED→升级、幂等、多 Worker 与审计，**未自行填写任何业务时限**。
- 独立权限位 `platform:ops:sla:read` / `platform:ops:sla:manage` 已落库（0062）并接入控制器、前端与角色矩阵。

## D-004 摘要（文件扫描）
- 扫描状态机：`UPLOADED → PENDING_SCAN → SCANNING → CLEAN / INFECTED / SCAN_FAILED`；仅 CLEAN 可下载。
- 下载授权：独立授权记录 + 身份绑定 + 9 类拒绝原因 + 统一 403 `FILE_ACCESS_DENIED` + `file_security_event` 拒绝审计。
- 真实 MinIO/ClamAV 仍为 BLOCKED_EXTERNAL；本阶段未假称真实扫描已验证。

## D-005 摘要（Lead 保留期）
- 默认禁用（`enabled=false`）；策略读写接口存在，但前端**保持只读、不暴露开启入口**（D-005 未批准前不得出现会真实处置数据的按钮）。
- `pg_proc` 清理函数计数 = 0 → 当前不存在自动删除路径。

## D-006 摘要（Adapter 协议）
- 已实现：超时/结果不确定 → `UNKNOWN_RESULT` + `reconciliation_required=true`（**不是 FAILED**）；迟到/越权结果按 generation/owner 被 `FENCED`；人工对账 `POST /media/distributions/:id/reconcile` 为唯一收敛出口。
- 依赖该协议字段的完整 Adapter 查询接口属 D-006 决策内容；Mock Adapter 已按 9 个场景在单测层覆盖。
