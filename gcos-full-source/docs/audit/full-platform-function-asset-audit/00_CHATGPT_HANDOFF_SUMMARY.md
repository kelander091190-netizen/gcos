# 00 ChatGPT 交接摘要 — GCOS 全平台功能资产审计

审计编号：`GCOS-FULL-PLATFORM-FUNCTION-ASSET-AUDIT-001`；性质：只读；工作区：`GCOS_WORKSPACE_20261127`。结论只按实际源码、调用链、数据库对象、测试与运行证据判定，不按页面/类名/历史 PASS 推断完成。[E1]

## 1. 总体状态

工程状态为 `PASS_WITH_GAPS`：75 个页面路由、24 个后端模块、40 Controller、50 Service、256 API 路由、44 组 Up/Down Migration、113 表、74 RLS policy。Phase 19/19A 工程门禁 1,368 passed / 171 skipped / 0 failed；冻结三哈希未变：session `ae4ce7cd…`、platform `1f2cf6c2…`、PAY-SM `b2eb4b06…`。[E2][E3]

商业状态为 `NOT_READY`。136 条 PRD 需求中 DONE_VERIFIED 51（37.5%）、PARTIAL 50、NOT_IMPLEMENTED 15、BLOCKED_EXTERNAL 8、BLOCKED_AUTHORIZATION 8、MOCK_ONLY 2、NOOP 1、DEPRECATED 1；UNKNOWN 0。[E1]

## 2. 核心模块完成度

已完成：注册/登录/会话、Tenant 与 RLS 隔离、店铺/商品/W1-W3 共用内核、公开浏览、Cart、Quote/FeeLine、Checkout、订单与数字交付、不可变 Financial Ledger、文件私有存储与安全下载、平台十工作域读面、RBAC/审计搜索、Step-up 7/7 真 handler 失败关闭。[E4][E5][E7]

部分完成：邮箱验证/MFA/恢复（真实邮件未接、生产 enforce 未授权）、KYB/KYC 内部模拟、团队邀请与细粒度 RBAC、服务履约、退款申请/审批、结算观察、对账、Ops Ticket/Dispute、Outbox、通知、报表、健康探针。[E1][E4]

未完成：SaaS 订阅 SUB-001～004、计量 USAGE-001～003、自动完成 ORD-007、费率模拟 FEE-007、财务期间锁定 FIN-005、通知偏好 NOT-003、事故管理 OPS-003、灾备 OPS-005、容量成本 OPS-006；自定义域名、委托套餐/库存、CMS 高级工作流、优惠券属授权降级/不做项。[E1][E8]

## 3. Memory / Mock / 临时存储 / 真 PostgreSQL

必须区分四层：① SQL 文件存在（44 Up/44 Down、113 表、120 函数）；② PG Repository/Adapter 源码存在（76 个相关文件，如 `postgres-ops-store.ts`、`postgres-outbox-writer.ts`、`postgres-account-lifecycle.store.ts`、`postgres-payment-intake.store.ts`）；③ 隔离 PG16 验证通过；④ 默认运行模式已切流。当前仅到第三层，默认仍 memory：Ops、Outbox、AccountLifecycle 切流需新授权；Fulfillment、MerchantEntityBinding 仍内存实现。V2 控制表还有 19 项差异（4 APPLIED_CURRENT_BASELINE_MISSING + 15 FILE_ONLY_CONTROL_ABSENT），本审计未写回。[E5]

Mock Provider 只证明冻结 PAY-SM 内部状态机；通知 sink 为 NOOP，`SENT` 只能写“本地处理（未外发）”；Financial Ledger 是 observation-only，账本记录不等于资金到账；报表事实口径多处 `MOCK_ONLY` / `NOOP_NO_EXTERNAL_IO`。[E5][E7]

## 4. 未打通业务链路

八条链路均 PARTIAL，0/8 完全闭合：① 开店缺团队自助与真实 KYB；② 商品交易缺 B-01 公开站购买入口（website.slug ≠ store.slug，公开 DTO 未暴露 storeSlug）与真实支付；③ 数字商品缺真实支付确认与 buyer 权威视图；④ 数字服务仍 memory-first；⑤ 退款缺真实 Provider 退款与 B-02 internal orderId 映射；⑥ 资金结算缺 Provider 权威事实；⑦ 平台运营缺风险评分、SLA 与统一待办；⑧ 通知队列可用但投递 NOOP。[E6]

## 5. API 与数据库缺口

API 共 256 路由，244 条带 Nest Guard；12 条为公开/内部契约类，需逐条复核，Provider webhook 不能冒充真实验签。前端 lib 静态匹配约 179 条，未匹配不代表不可达但需调用链复核。关键新 API：B-01 store.slug/orderNo 安全解析、B-02 退款 orderId 映射、B-03 buyer 履约权威视图、B-05 跨设备购物车、M-12 团队/账户自助、M-14 稳定买家 ID。[E4][E6]

数据库缺口：SUB/USAGE/GEO corridor 无实体与政策表；Fulfillment/MerchantEntityBinding 无 PG 持久化；稳定 buyer master ID 缺 Migration；V2 控制表未完全回填；0042 仅登记派生 MD。[E5]

## 6. 安全、权限、资金与架构风险

风险存在：生产 MFA enforce 未授权；4 项 step-up 声明无真 handler；health ready 中 DB/Redis 仍 skipped；Provider Webhook 真实验签/重放保护缺失；Provider 权威回查与真实退款/拒付/对账未闭合；默认 memory 不能被描述为切流；RLS/RBAC 源码正确但生产环境与在线 cutover 未授权；不做 MoR、不托管本金、不建 GCOS 钱包、不自行二次清算的架构边界必须保持。[E3][E7][E8]

## 7. 最重要 20 项剩余任务

1 Provider 合同/Sandbox/能力确认；2 Webhook 验签与 retrieve 回查；3 生产 MFA enforce 与 4 项无真 handler；4 逐模块 PG cutover；5 B-01 购买入口；6 B-02 退款 orderId；7 B-03 履约视图；8 真实退款/拒付/对账；9 health ready 真探针；10 生产 DB/部署/邮件/通知授权；11 团队自助 M-12；12 稳定买家 ID M-14；13 Fulfillment/MerchantEntityBinding 持久化；14 W3 模板中心/DnD/吸附/tab-order；15 平台审计服务端查询与统一 UI；16 风险评分与 SLA；17 财务审批与期间锁定；18 ClamAV Worker 验证；19 V2 控制表差异治理；20 SUB/USAGE 范围决策。[E9]

## 8. 授权与外部条件

需创始人授权：真实 Provider、真实资金、生产 DB/Migration、在线 cutover、生产 MFA enforce、生产邮件/短信、云部署、自定义域名、CMS 高级工作流、订阅/计量纳入范围、V2 控制表写回。需外部条件：Provider 合同与 Sandbox、KYC/KYB、Corridor/法律税务、真实 Webhook/对账、ClamAV 运行态。[E8]

## 9. 证据索引

E1 `03_FUNCTION_STATUS_MATRIX.csv`、`10_EVIDENCE_INDEX.md`、`01_EXECUTIVE_SUMMARY.md`；E2 `docs/internal-readiness/phase19/PHASE19_FINAL_ACCEPTANCE_REPORT.md`、`phase19a/PHASE19A_FINAL_ACCEPTANCE_REPORT.md` 与 runtime 日志；E3 三冻结文件 SHA-256 + `07_SECURITY_AND_GOVERNANCE_AUDIT.md`；E4 `02_MODULE_INVENTORY.md`、`04_API_INVENTORY.md`；E5 `05_DATABASE_PERSISTENCE_AUDIT.md`、`infrastructure/db/*.sql`、`apps/api/src/**/postgres-*`；E6 `06_BUSINESS_FLOW_GAP_AUDIT.md`；E7 `07_SECURITY_AND_GOVERNANCE_AUDIT.md`；E8 `08_EXTERNAL_AND_AUTHORIZATION_BLOCKERS.md`；E9 `09_REMAINING_DEVELOPMENT_BACKLOG.md`。
