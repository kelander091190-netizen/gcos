# GCOS Phase 12 · 核心平台完整性审计

任务编号：`GCOS-PHASE12-CORE-PLATFORM-COMPLETION-001`  
审计日期：2026-12-07  
工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

## 1. 审计方法

本审计不重复 Phase 1–11 已有充分证据的验收结论，只对当前工作区做四层交叉核查：

1. 页面/路由是否存在；
2. API 端点是否存在；
3. 服务端 RBAC/租户隔离是否真实执行；
4. 数据库持久化与运行态证据是否存在。

审计证据来自源码、API 控制器、Migration、Phase 11 验收日志、Phase 12 定向测试与隔离运行态。未把文件名、类数量、代码行数或前端按钮可见性当作功能完成证明。

## 2. 现状分层结论

### 2.1 已完成且证据充分

- 公开店铺/商品详情、购物车/报价/Checkout、买家订单查询与数字交付已连接真实 API 与 PostgreSQL；证据见 `docs/internal-platform-completion/phase4-runtime/`、`apps/api/src/order/`。
- 商户核心页面、平台核心运营页面、SessionGuard/PlatformGuard、RLS、Outbox、Ledger 观察、退款/争议与 MFA API 已有 Phase 8–11 证据。
- W1/W2 建站闭环已真实落库：编辑→预览→保存→版本→发布→公开访问共用一套引擎；证据见 `infrastructure/db/0011_website_builder.sql`、`apps/api/src/website/website.service.ts`。
- 0036 Provider 基础、0035 幂等、0033 权限、0034 MFA 恢复均已入账并通过隔离 PG16 验证。

### 2.2 已实现但未形成完整商业闭环

- 支付仍为 `MOCK_PAYMENT_ENABLED` 下的模拟支付；Pay、退款、Payout 均不得表述为真实资金事实。
- Ops、账户生命周期、Provider 绑定默认 memory；默认 NOOP 投递不等于真实通知外发。
- 统计、结算中心、Provider 状态等页面此前多为只读观察，缺少面向经营决策的完整交互闭环。

### 2.3 仅有接口或页面、缺少完整业务逻辑

- 商户细粒度写权限未在 `/merchant/*` 全面落到服务端角色判定。
- 买家退款、消息通知此前有 API 无独立页面；结算中心七状态未形成统一视图。
- 平台 legal-hold、MFA 管理、系统状态、报表此前缺少页面入口。

### 2.4 尚未实现或明确不实现

- W3 自由拖拽建站引擎此前未实现；Phase 12 已加入最小拖拽排序，但不等同于完整可视化设计器。
- 真实 Provider 接入、KYB/KYC、真实资金、生产部署、商业 MFA enforce 均按任务书暂缓。
- 套餐与使用量、平台报表、复杂审核工作流仍未形成服务端聚合与持久化闭环。

## 3. Phase 11 十项架构缺口的实际影响

| ID | Phase 12 影响判断 | 处理 |
|---|---|---|
| R-01 | 中：默认 memory/mock 易被误读 | `.env.example` 已显式登记运行模式与边界；默认值不变 |
| R-02 | 中：Worker 注释与真实 relay 路径矛盾 | `apps/worker/src/worker.ts` 注释已更正为 fenced PG relay + NOOP delivery |
| R-03 | 中：无 RLS 表替代隔离分散 | 保留既有 0031/0035/0036 设计，登记为 Phase 13 治理项，不擅自改 SQL |
| R-04 | 中：Migration 多版本并列 | 保留权威账本与冻结脚本；登记治理索引需求 |
| R-05 | 中：response/money 语义重复 | 未收敛，保持同步测试与边界说明 |
| R-06 | 中：生成产物重复 | 不删除；归档需独立授权 |
| R-07 | 中：真实集成 gate 默认关闭 | 验收中区分默认单测与隔离 PG16/API 运行态，不移除 gate |
| R-08 | 低：Web 并行路由意图 | 保留页面，i18n 策略列为 Phase 13 |
| R-09 | 低：静态分析不覆盖 DI/HTTP 动态调用 | 以真实运行态补强，但不宣称全链路 tracing |
| R-10 | 低：零入边脚本/barrel | 标注待确认，不删除 |

## 4. 安全与边界结论

- 未连接生产数据库、生产 Migration、Airwallex 生产 API、真实资金、真实身份资料。
- 未启用商业 MFA enforce；未改变 PAY-SM、Checkout、Refund、FeeLine、Financial Ledger 冻结语义。
- 未删除 Phase 11 成果；Provider Adapter、Provider 抽象、Webhook 与能力矩阵保持原状。

## 5. 判定

`GCOS_PLATFORM_COMPLETENESS_AUDIT: PASS_WITH_GAPS`

核心平台已有可操作的内部商业闭环，但真实商业发布仍被外部依赖、权限细粒度、运营功能完整性与真实资金边界阻断。
