> **版本口径（GCOS-PHASE-EVIDENCE-CLOSURE-AND-FINAL-VERIFICATION-001）**：本阶段起始 HEAD = `86b9750189a289ece6a569eb26e77f22946ae837`；本阶段测试 HEAD 与最终 HEAD 见 `FINAL_IMPLEMENTATION_REPORT.md` / `VERSION_CORRESPONDENCE_REPORT.md` 的终态栏。下文出现的 `cc74e17b`/`b162f789`/`98a4e708`/`cb31952` 均为**历史基线或历史证据**，不代表本阶段最终 HEAD；历史记录保留不删。

# GCOS_FINAL_REMAINING_GAPS — 未完成项、外部阻塞与授权边界

- 任务书：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001` §16.1(10)/§17
- 原则：所有 SKIP / NOT_RUN / BLOCKED 均不计 PASS；本文件不删除历史失败记录。
- 状态口径见 `GCOS_PRD_REAL_COMPLETION_REPORT.md`：DONE 55 / PARTIAL 62 / NOT_IMPLEMENTED 2 / BLOCKED_EXTERNAL 8 / BLOCKED_AUTH 9（136 base）+ NEW_GAP 5。

## G-01（P0）0067：14 个 token 自认证平台控制台函数仍可由 `gcos_app` 执行
- 模块/文件：`PLATFORM_FUNCTION_PRIVILEGE_AUDIT.csv` 44 行；`platform.service.ts` / `platform-operations.service.ts`；`reporting.service.ts` 平台 dashboard 调用。
- 影响：目标架构 A（平台连接统一 `gcos_platform_app`）下平台角色调用这些函数会 42501；若全量切池必须先 GRANT。当前 14 个函数靠 `gcos_platform_require(p_token_hash, permission)` 自认证，非 GUC 授权，未发现直接越权。
- 未完成原因：需要架构决策 A/B/C（db-lead `MIGRATION_LEDGER_READONLY_CHECK.md`）；不得未授权写 0067。
- 外部条件：ChatGPT 决策；建议 0067a GRANT（零破坏）→ 后端切池 → 0067b REVOKE。
- 已做临时修复：`reporting.service.ts` 的 dashboard 查询保留共享池、仅聚合函数走平台池（避免 42501）。

## G-02（P0）16 个 migadmin-owned SECURITY DEFINER 函数未迁 owner
- 影响：函数以 superuser 身份执行；0066 未解决；属安全审计 NEW_GAP-002。
- 外部条件：ChatGPT 决策是否并入 0067 或另起 0068；需 owner 迁移后重验 EXECUTE 与 search_path。

## G-03（P1）35 张无 RLS 关系含疑似租户数据
- 表：`ops_incident`/`ops_ticket*`/`ops_notification`/`financial_account`/`settlement_report_batch`/`guest_order_trust_anchor`/`buyer_session` 等（`GCOS_DATABASE_RLS_MIGRATION_REPORT.md`）。
- 影响：完全依赖应用层过滤，绕过应用层即可跨租户读。
- 未完成原因：需逐表确认 tenant 列、策略表达式与写入路径；不得为"提升完成率"盲目 FORCE RLS。
- 建议：下一迁移逐表加 tenant 分支策略 + 回滚快照；先在隔离库验证。

## G-04（P1）19 张表仍允许 `gcos_app` DELETE
- 0066 已从 31→19（收紧 12 张），余 19 张为业务确有删除路径（app_session/app_user/cart/order_item/product/tenant/website 等）；需逐项确认是否真正必需。

## G-05（P1）两条历史 `USING(true)` SELECT 策略
- `ops_sla_rule`(7 行) / `media_channel_provider`(3 行) 任意角色可读；非 0066 GUC 漏洞，属 0058/0060 既有设计。是否列为"平台敏感"并收紧需决策（NEW_GAP-003）。

## G-06（已修复，保留历史）Step-up 三处缺失 + MFA 模式口径不一致
- 本轮已补：`settlement-center:61` / `merchant-provider-account:18` / `platform-operations:105` 三处 `@RequireHighRiskStepUp`；HTTP 票据流程未单独实测。历史：`GCOS_IDENTITY_COMPLIANCE_AUDIT.md`：结算申请（`settlement-center:60-62`）、支付账户 upsert（`:17-21`）、商户审核决策（`platform-operations:117`）未接 Step-up；`.env.example:55`=shadow，但 `mfa-enforcement-mode.ts:31` 生产/preproduction 默认 enforce。
- 未完成原因：需要安全策略决策（shadow→enforce 是否按计划推进）；0030 未执行、real-flow 7 skipped。

## G-07（P0）文件安全 F5/F6 BLOCKED_AUTH
- 未支付、退款后下载授权链未闭合（`file.service.ts` 仅查 product status，无 payment/refund→entitlement→download 拒绝链）；`delivery_entitlement` 在 0043 未执行。
- 未见支付/退款后真实下载拒绝的 HTTP 证据。

## G-08（P1）权威 Migration Ledger 未登记 0023–0066
- V2 权威止于 0022（48/48 SHA 匹配），磁盘 136 文件（68 UP+68 DOWN），未注册 88；`PHASE B: NOT AUTHORIZED`。0066 两项未注册。不得自行执行阶段 B。

## G-09（P0）Commerce A–M 尚未全链完成
- 已真实跑通 E01/E02、M01–M06、B01–B05、P01/P02（15 PASS）；P03 因 API 启动缺 `NODE_ENV=development` 导致 403 `ORDER_PAYMENT_DISABLED`，已定位并按完整 env 重跑。
- 最终：购买/支付/下载链 **35 PASS/0 FAIL**（X04 PASS）；M Ledger 只读 **PASS**；L Dispute 负向 fail-closed **PASS**（正向 BLOCKED_AUTH）；I Entitlement/`fact.to` 与 K 退款 **NOT_RUN**。见 `LM_HTTP_DIRECT_REPORT.md`。

## G-10（P0）浏览器 E2E 覆盖不足
- 已有真实 Edge headless 截图（店铺/商品/支付页），但 20 场景完整浏览器验收、W1/W2/W3 13 步交互、a11y/响应式扫描尚未全部执行；以 `GCOS_BROWSER_E2E_REPORT.md` 为准。

## G-11（P1）双后台仍有 11 项 PARTIAL / 2 项 NOT_IMPLEMENTED
- 本轮已修 Top-3（平台商户审核页、Feature Flags 正确端点、商户工单写操作，web tsc 0 / vitest 320 / build 0）；剩余 Top-5 见 `GCOS_MERCHANT_PLATFORM_ADMIN_REPORT.md` §6：平台 KYB/Identity 决策无 UI、履约 BLOCKED_MIGRATION_0043、平台工单/用户管理只读、商户退款写链冻结 422、通知偏好进程内。

## G-12（P1）W2 两项 PARTIAL + W3 浏览器缺口 6 组
- 模板“复制”无一键 API（仅 save-own + 导出导入替代）；模板版本兼容矩阵缺专项测试；6 组浏览器交互能力只有源码+单测（需 Edge headless 13 步/DOM/截图）。见 `GCOS_W1_W2_W3_IMPLEMENTATION_REPORT.md`。

## G-13（P1）Media 事件去重/限流与真实渠道
- `media_traffic_event` 靠 `metadata->>'event_idempotency_key'` 查询去重，无专用唯一索引；限流为进程内（`X-RateLimit-Scope: in-process`），跨实例需网关/Redis；外部社交 OAuth/真实发布 `BLOCKED_EXTERNAL`；D-005 Lead 保留期业务决策未定（默认禁用，前端只读）。

## G-14（P1）审计字段与隐私
- `platform_audit_log` 缺 request_id/tenant_id、`identity_access_audit` 缺 request_id；数据保留策略 NOT_IMPLEMENTED；日志脱敏无统一中间件（多点已做）。

## G-15（P1）部署与监控
- 无 Dockerfile/k8s/nginx、无生产编排；`health.ready` 的 redis/db 依赖 skipped；`platform/system` 4 个 NOOP 指标卡；`NEXT_PUBLIC_API_BASE_URL` 样例与源码读取变量不一致；order 页默认未知状态问题已修。

## G-16（P1）依赖残余 moderate 4
- `file-type`×2、`@nestjs/core` 为 prod 可达（3 条），`glob` dev-only；NestJS 11 因 `security-wiring.test.ts` 缺 `design:paramtypes` 元数据回退 10.x。禁止盲目升级，需补元数据后再排期。

## G-17（P2）测试资产债务
- 真 PG16 并发/故障注入已补（Outbox 28/0、Media 3/3），但 `pnpm -r build`、跨实例限流、真实 MinIO/ClamAV/BullMQ 外部链路未执行（BLOCKED_EXTERNAL）；历史 99/8、27字符 ID 等脚本缺陷日志已留档，不覆盖。

## 外部阻塞（不得伪造）
- 生产数据库与 Phase B Ledger 执行：未授权（NOT AUTHORIZED）。
- 真实支付/退款/资金、Provider 密钥、真实社交 OAuth/发布、真实身份文件上传、买家 KYC 启用：任务书明确禁止。
- MinIO / ClamAV / 真实 Redis 集群连通性：BLOCKED_EXTERNAL。

**最终安全状态 PASS_WITH_GAPS；商业闭环与商业发布状态以最终报告为准，内部完成不等于发布 READY。**
