# Phase 13 Gap Register

本清单记录 Phase 13 实施后仍未关闭、或以 `PASS_WITH_GAPS` 保留的事项。内部验收通过不等于商业发布就绪。

## 1. 外部商业依赖（本阶段明确暂停）

- 未连接 Airwallex 生产/LIVE API、Stripe Connect、Adyen、Checkout.com 或其他真实 Provider。
- 未创建真实 Connected Account，未提交真实 KYB/KYC 资料，未调用第三方税务服务。
- 未处理真实支付、退款、Payout、分账或真实资金。
- Provider 能力矩阵仍为 `PENDING_PROVIDER_CONFIRMATION` / `DISABLED`，结算七状态中的 Provider 资金事实与 Payout 状态不得写成真实已确认。

## 2. 冻结语义与需决策事项

- 未改变 PAY-SM、Checkout、Refund R2、FeeLine 零费用、Financial Ledger v1、冻结 Migration、两个冻结守卫与 M0 baseline。
- 0026 平台权限矩阵与 SUPPORT/VIEWER 边界未扩大；任何新增平台权限位需要独立 Decision Request。
- 商户 onboarding 中 `platform:merchant:review` / `platform:provider:status` 权限位不可达的问题属于既有设计决策缺口，本阶段不静默扩权。
- W3 独立 Layout schema、任意 Data Binding 表达式、自由绝对定位画布、模板市场、自定义域名、DNS/SSL、多语言与 CDN 策略不在本阶段授权范围。

## 3. 内部可靠性边界

- Ops 写路径仍有内存/NOOP 混合实现；本阶段只做只读 PG 统一与治理视图，不把非原子双写冒充原子性。
- 通知投递仍使用 NOOP sink；`SENT` 仅表示内部 relay 处理完成，不表示真实邮件/短信/HTTP 外发。
- 默认运行模式不在本阶段切换至 postgres/enforce；在线 cutover 仍需单独授权与故障恢复证据。
- 真实集成测试受 `RUN_DB_TESTS` / `RUN_S3_TESTS` / `RUN_SCAN_TESTS` / `TEST_DATABASE_URL` / 运行时门控；skipped 测试必须按 skipped 报告，不能计为 passed。

## 4. 浏览器 E2E 边界

- 若未提供隔离测试账号， authenticated merchant/platform 浏览器 E2E 不能声称通过；只保留匿名公开页浏览器 smoke 与 API 级集成证据。
- 浏览器 smoke 覆盖真实 DOM 渲染与语言切换，不替代真实资金、真实 Provider 或生产环境验收。

## 5. 结算资金事实边界

- GCOS 不建钱包、不托管商户本金、不自行二次清算；结算中心只展示分列状态与证据，不显示“可提现余额”。
- 履约完成不代表 Provider 资金到账；无争议不代表资金可用；业务结算资格不代表 Provider Available；申请提交不代表已付款。
- 结算申请能力在未验证 Provider 事实时 fail-closed，不提供 payout 执行入口。

## 6. 本轮 E2E 暴露并保留的边界

- 隔离运行库 `gcos_phase8_e2e_pg16_rt_001` 原 V2 控制表只到 0026；为跑通真实服务链路，已在隔离库受控补齐 0027/0029/0036 对象，0037–0039 亦为 raw apply。文件级权威账本 48/48 PASS，但运行库控制表未完整回填，不把对象存在等同于账本登记。
- 真实 API 启动发现 `OpsModule` 缺少 `PostgresOpsReadStore` provider；已修复并复验。默认 `OPS_PERSISTENCE_MODE=memory` 未改，在线 cutover 仍需单独授权。
- `buyerView` 曾以应用角色直读 `refund_request` / `guest_order_trust_anchor` / `order_settlement_evidence_binding`；已改用现有 SECURITY DEFINER 只读函数，未扩大应用角色表权限。
- 商业 E2E harness 曾持有过时断言（v1 零费用观察数量、退款策略、可信事件 id）；已按当前源码语义修正，未放宽真实资金边界。
- authenticated 商户/平台浏览器 E2E 与像素级截图基线仍未执行；匿名 smoke 不替代点击验收。
