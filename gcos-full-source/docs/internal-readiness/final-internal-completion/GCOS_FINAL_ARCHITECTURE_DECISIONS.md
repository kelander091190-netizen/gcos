# GCOS_FINAL_ARCHITECTURE_DECISIONS — 待 ChatGPT 决策事项汇总

- 本文件只汇总**需要架构/安全决策**的事项；不等待决策的普通开发、测试与证据收口继续推进。
- 决策编号沿用各领域报告；收到决策后直接实施，无需重新下达任务书。

## DEC-01 0067 / 0068 平台 Token 自认证函数权限切换（P0）
- 证据：`next-platform-completion-commercial-closure/PLATFORM_FUNCTION_PRIVILEGE_AUDIT.csv`（44 行）、`AUTH_FUNCTION_REMEDIATION_PACKAGE.md`、`MIGRATION_LEDGER_READONLY_CHECK.md`。
- 现状：14 个函数 `gcos_app EXECUTE=true / gcos_platform_app=false`，靠 `gcos_platform_require(token_hash, permission)` 自认证；最终代码 `reporting.service.ts:277` 经平台池调 `gcos_platform_dashboard` 会 42501（已临时回退共享池）。
- 候选：A/B 分两步 `0067a GRANT（零破坏）→ 后端切平台池 → 0067b REVOKE gcos_app`（推荐）；B 永久留在 gcos_app 共享池并修 reporting；C 同批切换高回滚风险。
- 0068 候选：2 个可枚举 tenant 的 gcos_app 可执行函数（gcos_provider_account_tenant、gcos_user_primary_tenant_id）、`gcos_file_scan_claim` 跨租户领取、`gcos_platform_report_aggregates` 的 `search_path=public`；16 个 migadmin-owned SECDEF owner 迁移。
- 冻结：未写 0067/0068，未执行 Ledger 阶段 B，未连生产。

## DEC-02 35 张无 RLS 关系中的租户表整改（P1）
- 证据：`NO_RLS_TABLE_CLASSIFICATION.csv`（35 行：平台内部17/全局4/审计3/字典2/队列2/买家个人5/租户业务2）；`app_session` 含 tenant 且 `gcos_app` S/I/U/D 风险最高；`quote_access`/`guest_order_trust_anchor` 属 definer-only，启用 RLS 会破坏买家凭据解析。
- 需决策：哪些租户表必须加策略、启用 FORCE 的例外清单、写入路径回归范围。推荐按 CSV 中逐表 USING/WITH CHECK 表达式实施，不全局 FORCE。

## DEC-03 19 张 gcos_app 可 DELETE 表（P1）
- 证据：`DELETE_PRIVILEGE_REVIEW.csv`；建议 6 张保留（生命周期数据）、13 张 REVOKE（订单/账本/身份/租户/file_object 等不可变数据）。
- 需决策：13 张 REVOKE 是否与既有业务 DELETE 路径冲突、是否改软删除。禁止一条全局 REVOKE 造成业务损坏。

## DEC-04 Step-up Ticket 关键参数绑定（P0，本轮新发现）
- 证据：`phase-e-evidence-closure/STEP_UP_HTTP_TICKET_REPORT.md`，F2：`step-up.service.ts:165-172` 仅绑定 operation/user/role/scope/tenant/sessionKey，**不绑定 body 关键参数**；security-lead 实测修改参数后 Ticket 仍被消费。
- 候选：
  - **A（推荐）**：challenge 请求增加可选 `requestFingerprint`（规范化 body 摘要，排除 stepUpToken），`consume()` 比对；前端在签发与提交时用同一摘要，老客户端可不传（兼容期标记 deprecated）。
  - B：仅绑定 method+path（当前行为加固有限），依赖业务幂等键补偿。
  - C：Ticket 携带一次性 payload 签名，服务端重算；改动最大。
- 影响：前端 `merchant-reviews`、`feature-flags`、`provider-account`、`settlement` 的 challenge 调用需同步；需回归 12 场景中的“修改关键参数后重放”。

## DEC-05 Step-up Ticket 审计与多实例共享存储（P0/P1）
- 证据：Ticket 签发/消费无 DB 审计（`onAuditEvent` 未接 sink，仅 MFA factor 验证有 `auth_security_event`：MFA_VERIFY_SUCCESS=46/FAILED=1）；Map 进程内、consume 非原子 CAS、重启失效、跨实例不共享（实测 `MFA_STEP_UP_INVALID`）；无运行时开关模拟服务不可用。
- 候选：
  - 审计：A（推荐）把 `onAuditEvent` 接到现有 ops_audit_entry，记录 ticket hash/operation/actor/scope/request_id/结果；B 复用 `auth_security_event`；C 仅日志。
  - 共享存储：A（推荐先定接口）定义 `StepUpTicketStore`（原子 consume + TTL + 绑定上下文）接口与测试，Redis 实现待外部基础设施授权；B sticky session；C 维持进程内并明确多实例不可用风险。
- 本阶段不引入生产 Redis、不把生产切到外部存储。

## DEC-06 账户关闭与不可变审计/交易记录冲突（P1）
- 证据：`GCOS_FINAL_ACCOUNT_LIFECYCLE_REPORT.md`（生成中）、PRD 数据删除/保留要求与账本不可变约束。
- 需决策：删除、匿名化、假名化与法务保留的边界；不可变审计/交易记录不得因账户关闭被删。
- 推荐：软删除 + 匿名化 PII，保留不可变账本/审计并施加访问限制；具体保留期由业务确认。

## DEC-07 外部依赖与生产冻结
- 真实支付/退款/结算、真实 Provider、MinIO/ClamAV 生产启用、真实身份/KYB Provider、真实社交 OAuth 与发布、生产 DB/部署、真实 SMTP 均保持 BLOCKED_EXTERNAL/FROZEN，未授权不实施。
- 已按要求提供内部模型、Adapter 接口、Capability Gate、Mock/Sandbox、失败处理、审计与明确状态展示；详见 `GCOS_FINAL_REMAINING_EXTERNAL_DEPENDENCIES.md`（生成中）。

## 提交后继续
上述决策只影响标记范围；PRD 矩阵、Commerce 后半段、W3 缺口、SaaS 与后台 API 对齐等不依赖决策的工作继续实施与验收。
