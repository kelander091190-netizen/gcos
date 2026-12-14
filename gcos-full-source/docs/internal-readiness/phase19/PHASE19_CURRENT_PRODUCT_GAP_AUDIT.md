# PHASE19_CURRENT_PRODUCT_GAP_AUDIT

阶段：Phase 19 — 全平台产品化重构与真实业务闭环
任务书：`GCOS-PHASE19-FULL-PLATFORM-PRODUCTIZATION-AND-BUSINESS-FLOW-CLOSURE-001`
审计方式：四组并行只读审计（商户端 / 平台端 / 买家端+W1W2W3 / 后端持久化+安全）+ 主审独立复核代码
审计日期：2026-12-08
审计性质：只读，未修改任何源码；冻结哈希实施前核对通过

---

## 0. 审计口径与冻结基线

- 判定纪律：禁止仅凭文件存在、路由存在、接口存在或单元测试通过判定业务功能完成。每条结论附真实 `文件:行号`。
- 冻结哈希（实施前核对，全部匹配）：
  - `apps/api/src/auth/session.guard.ts` = `ae4ce7cd4bcafe66…`
  - `apps/api/src/platform/platform.guard.ts` = `1f2cf6c27ef6fe05…`
  - `packages/contracts/src/payment-state-machine.ts` = `b2eb4b063146dd3f…`
- 硬边界：GCOS 不做 MoR、不托管商户本金、不建钱包、不自行二次清算；资金状态区分 Provider 权威事实 / GCOS 结算资格 / 展示观察状态。
- 授权边界：真实 Provider、真实资金、生产 DB Migration、生产 MFA enforce、在线 cutover、真实通知外发均未授权。

## 1. 总体判断

GCOS 已具备完整的工程骨架与大量真实后端能力：统一 Website/Page/Block/Renderer/Version/Release/Publish 内核、租户隔离与 RBAC/Step-up 体系、Ops 原子写与 PG 事务链路、隔离 PG16 E2E 证据链。

但从「普通创作者可独立开店经营」的产品化视角，仍有三类系统性缺口：

1. **业务闭环断点**：买家品牌站商品卡片无购买入口、退款表单需要内部 ULID 而订单只暴露订单号、买家无权威履约视图。
2. **数据正确性与假数据**：多币种金额直接相加、无交易硬编码 `0.00 CNY`、平台待办用无关指标冒充、结算状态卡片恒「无数据」、顶栏搜索参数不匹配导致搜索无效。
3. **持久化与授权缺口**：Fulfillment/MerchantEntityBinding 为内存、Ops/AccountLifecycle/Outbox 默认 memory、FinancialObservation 为无数据源空 adapter。这些不是代码 bug，而是明确的未授权 cutover 边界。

审计中标注的多数 P0 经主审独立复核后**降级**：Fulfillment service 层已有 `assertMerchantOwner` 强制 OWNER（`fulfillment.service.ts:260`），Ops service 层有 `assertOwner/assertPlatform` scope 校验（`ops.dispute.service.ts:47-64`、`ops.ticket.service.ts:53`），并非真实越权；平台退款 Step-up 断链是 fail-closed 安全设计，而非放行漏洞。真正需要修的是「可用性」而非「安全性」。

---

## 2. 差距清单（归并后）

状态标签定义：`已验证` / `部分完成` / `仅前端` / `仅后端` / `Mock` / `Memory` / `未实现` / `外部阻塞` / `需Migration` / `需授权`

### 2.1 商户端

| 编号 | 级别 | 状态 | 工作域 | 当前实际行为 | 缺失能力 | 位置 | 可安全修复 | 验收 |
|---|---|---|---|---|---|---|---|---|
| M-01 | P1 | 部分完成 | 经营总览 | 7 日营收与商品排行把不同币种 `amount_minor` 直接相加，以首单币种标注 | 按币种分组展示 | `dashboard/page.tsx:57-60,66-81` | 是 | 多币种样例下不产生混合金额 |
| M-02 | P1 | 仅前端 | 全站 | 顶栏搜索跳 `/dashboard/orders?q=`，订单页只读 `orderNo`，回车无筛选 | 统一参数名 | `merchant-shell.tsx:289`、`orders/page.tsx:63` | 是 | 输入订单号回车列表 total=1 |
| M-03 | P2 | 部分完成 | 财务 | 无交易时硬编码 `0.00 CNY`，与「缺失不补 0」口径冲突 | 显示「无数据」 | `transactions/page.tsx:120-127` | 是 | 空租户不出现金额数字 |
| M-04 | P2 | 部分完成 | 数据分析 | 币种筛选仅 CNY/USD/EUR，商品支持含 TWD 的 8 币种 | 扩展币种选项 | `reports/page.tsx:17` | 是 | TWD 订单可按 TWD 出报表 |
| M-05 | P2 | 部分完成 | 数据分析 | 结算状态卡片 value 恒「无数据」，真实值塞在 sub | 展示真实字段 | `reports/page.tsx:189-194` | 是 | 主值随接口变化 |
| M-06 | P2 | 部分完成 | 商品 | 列表对所有 draft 显示「上架」，实体商品点击必被后端拒绝 | 按 type 禁用 | `products/page.tsx:211-218` | 是 | 实体商品无上架按钮 |
| M-07 | P2 | 部分完成 | 店铺建站 | Logo 为自由文本（placeholder 含 `s3://`），未复用私有上传+扫描链路 | 接入 files API | `store/page.tsx:301-313` | 是（较大） | Logo 必须经扫描的文件 ID |
| M-08 | P2 | 部分完成 | 订单履约 | 页面暴露 `INTERNAL_ONLY`/`MOCK_ONLY binding`/`fact_mode` 等内部术语 | 产品化文案 | `fulfillment/page.tsx:99,168,206` | 是 | 商户视图无内部枚举名 |
| M-09 | P1 | Memory | 客户支持/账户 | 工单/争议/通知默认 `OPS_PERSISTENCE_MODE=memory`，重启丢失 | 在线 cutover | `.env.example:48` | 否（需授权） | 切 postgres 后重启仍在 |
| M-10 | P1 | Memory | 履约 | 服务档案/订单/事件为进程内 Map | Migration + cutover | `fulfillment.repository.ts:46` | 否（需授权） | 重启后事件仍在 |
| M-11 | P1 | Memory | 团队账户 | KYB/关系人/KYC 为 `NON_PERSISTENT_MOCK` | 正式持久化 | `identity.service.ts:83,981` | 否（需授权） | 重启后不归零 |
| M-12 | P1 | 未实现 | 团队账户 | 成员/邀请/角色/改密/MFA/会话/Step-up 自助能力 locked | 新 API + 授权 | `settings/account/page.tsx:72,140` | 否（需新 API） | OWNER 邀请并改角色即时生效 |
| M-13 | P2 | 部分完成 | 财务 | 结算申请 UI 按钮永久 disabled，后端 NOT_SUPPORTED | 外部 Provider 能力 | `settlement/page.tsx:167` | 否（外部阻塞） | Provider 支持后开放 |
| M-14 | P2 | 需Migration | 客户支持 | 客户按 buyer_email 聚合，无稳定买家 ID，与工单/争议无关联 | 客户主数据 | `auth-api.ts:83`、`customers/page.tsx:119` | 否 | 点客户可下钻订单/工单 |
| M-15 | P2 | 部分完成 | 商品 | 编辑页不回显已关联封面/交付文件 | 回显附件 | `product-form.tsx:41-42` | 是 | 编辑页显示当前文件名 |
| M-16 | P2 | 外部阻塞 | 订单履约 | 支付方式非模拟时显示「—」，无 Provider 流水 | 真实支付流水 | `orders/[orderNo]/page.tsx:146-149` | 否 | 有凭证时展示流水 |
| M-17 | P3 | 部分完成 | 退款 | 金额单位为「分」，状态直接输出原始枚举 | 中文化 | `refunds/page.tsx:156,221,302` | 是 | 按元输入、状态中文 |
| M-18 | P3 | 仅前端 | 通知 | 铃铛无未读角标，无分类/筛选/全部已读 | 通知运营能力 | `merchant-shell.tsx:405` | 是 | 未读数顶栏可见 |

### 2.2 平台端

| 编号 | 级别 | 状态 | 工作域 | 当前实际行为 | 缺失能力 | 位置 | 可安全修复 | 验收 |
|---|---|---|---|---|---|---|---|---|
| P-01 | P1 | 部分完成 | 系统与可靠性 | `/health/ready` 恒 `ok:true`，DB/Redis 写死 skipped | 真实依赖探针 | `health.service.ts:22` | 是（需隔离验证） | 断开 DB 后 ready 非 ok |
| P-02 | P1 | 仅前端 | 平台总览 | 顶栏搜索跳 `/platform/merchants?q=`，商户页不读 q | query 初始化 | `platform-shell.tsx:231`、`merchants/page.tsx:8` | 是 | 搜索 ID 进入即过滤 |
| P-03 | P1 | 部分完成 | 平台总览 | 待办事项用 suspended 商户数/已发布商品数/订单总数/Mock 支付数冒充待处理量 | 真实 pending 来源 | `platform/page.tsx:90` | 是（口径修正） | 每个待办可追溯 |
| P-04 | P1 | Memory | 财务观察 | 观察来自默认空内存 adapter；对账条目才是 PG 读 | 真实 feed 或隐藏指标 | `financial-observation.module.ts:21` | 否（需授权） | 隐藏或标注无数据源 |
| P-05 | P1 | 外部阻塞 | 外部集成 | 导航仅禁用项「Provider 对接（待合同）」，无状态页 | 合同/Sandbox/LIVE 授权 | `platform-shell.tsx:188` | 否 | 授权后展示能力矩阵 |
| P-06 | P1 | Memory | 平台运营 | 争议裁决/工单状态变更默认内存态，无高风险 Step-up | PG 权威 + 二次授权 | `platform-ops.controller.ts:162,287` | 否（需授权） | 终态裁决需 ticket |
| P-07 | P2 | 部分完成 | 安全治理 | 审计页只读 `platform_audit_log`，Ops 审计接口无 UI | 统一审计展示 | `audit/page.tsx:18`、`ops-api.ts:359` | 是（较大） | 同页检索两类审计 |
| P-08 | P2 | 部分完成 | 商户生命周期 | KYB 决定写入 `financial_audit_log`，不在审计页 | 跨审计源聚合 | `0026_...sql:242` | 是（较大） | 审批后审计页可见 |
| P-09 | P2 | 仅前端 | 安全治理 | 审计过滤对最多 200 条已返回记录做 includes | 服务端条件查询 | `audit/page.tsx:21`、`audit-filters.ts:6` | 是 | actor/action 返回全量匹配 |
| P-10 | P2 | 部分完成 | 平台运营 | Outbox 显示「已投递」，但 sink 是 NOOP | 状态改名 | `notifications/page.tsx:13` | 是 | 改为「本地处理/未外发」 |
| P-11 | P2 | 部分完成 | 安全治理 | 角色页自称「只读镜像 migration 0026」，DB 已到 0033 | 同步或改口径 | `roles/page.tsx:33` | 是 | 权限与当前表一致 |
| P-12 | P2 | 部分完成 | 安全治理 | 生产默认 enforce，但 `.env.example` 为 shadow，沿用示例会降级 | 授权 rollout | `mfa-enforcement-mode.ts:22`、`.env.example:55` | 否（需授权） | 生产 enforce |
| P-13 | P2 | 外部阻塞 | 交易订单 | 退款提交固定 `channel:'MOCK'`，场景由 operator 选 | 真实 Provider 通道 | `platform-api.ts:304` | 否 | 授权后展示真实回单 |
| P-14 | P3 | 仅前端 | 平台总览 | 登录页静态显示「33 管理模块」，与实际路由无对应 | 真实模块数 | `platform/login/page.tsx:25` | 是 | 改真实数或移除 |

### 2.3 买家端 / W1 / W2 / W3

| 编号 | 级别 | 状态 | 端 | 当前实际行为 | 缺失能力 | 位置 | 可安全修复 | 验收 |
|---|---|---|---|---|---|---|---|---|
| B-01 | P1 | 部分完成 | 买家 | W 站商品卡片仅展示，无详情/结算链接 | 购买入口 | `block-renderer.tsx:636-653` | 是 | 发布后商品可进入结算 |
| B-02 | P1 | 未实现 | 买家 | 退款表单要内部 `orderId`(ULID)，订单只给 `GC-...` | orderNo 安全解析 | `refunds/page.tsx:28-31,99-105` | 否（需新 API） | 凭订单凭证申请退款 |
| B-03 | P1 | 未实现 | 买家 | 履约仅前端派生文案，无 buyer fulfillment API | 权威履约视图 | `order-display.ts:1-9` | 否（需新 API） | 订单页显示权威状态 |
| B-04 | P1 | 部分完成 | 买家 | 支付失败/处理中无持久状态，非 paid 一律显示支付按钮 | 失败态 UI | `pay/[orderNo]/page.tsx:54-65,124-135` | 是 | 失败态显示原因与重试 |
| B-05 | P1 | 未实现 | 买家 | 验证邮箱每次新建 session，购物车锚点绑定旧 session | 会话恢复 | `buyer.controller.ts:52-68` | 否（需新 API） | 跨设备继续原购物车 |
| B-06 | P1 | 仅前端 | W3 | 注册模板 API 已实现但前端未调用，模板中心硬编码 | API 接线 | `website.controller.ts:283-321`、`website-api.ts:255-267` | 是 | UI 可保存/列出/应用模板 |
| B-07 | P1 | 部分完成 | W3 | 草稿保存无 `expectedVersion`，多端最后写覆盖 | 乐观锁 | `website.service.ts:787-811` | 是（需回归） | 并发保存 409 |
| B-08 | P0→复核降级 | 部分完成 | W3 | 切页未 flush 自动保存 | 切页保存屏障 | `use-editor.ts:416-437` | 是 | 主审复核：已有 unload flush + AutosaveQueue（`use-editor.ts:439,750-776`），实际为低概率竞态，非数据丢失 P0 |
| B-09 | P2 | 部分完成 | W3 | 画布不能拖区块入容器，图层「向内添加」仅 text | 任意类型嵌套 DnD | `canvas-drop-zone.tsx:27-43` | 是（较大） | 拖拽后保留嵌套 |
| B-10 | P2 | 部分完成 | W3 | 无对齐吸附/参考线 | snapping | `use-editor.ts:309-365` | 是（较大） | 拖动出现参考线 |
| B-11 | P2 | 未实现 | 买家 | 无 `/cart` 根路由与购物车入口，依赖 cartId URL | 持久购物车页 | `app/cart/[cartId]/page.tsx:1` | 是 | 导航栏可进入购物车 |

### 2.4 持久化与安全（主审复核后）

| 模块 | 存储 | 重启丢 | PG Repo | 需 Migration | 本阶段可修 |
|---|---|---|---|---|---|
| Fulfillment | InMemory Map | 是 | 无 | 需 | 否（授权） |
| MerchantEntityBinding | InMemory Map，标 `NON_PERSISTENT_MOCK` | 是 | 无 | 需 | 否（授权） |
| Ops Ticket/Dispute | 默认 memory，PG 已就绪 | 是（默认） | 有 | 已就绪 | 否（cutover 授权） |
| Notification/Outbox | 内存 + NOOP sink，PG 已就绪 | 是（默认） | 有 | 已就绪 | 否（cutover 授权） |
| AccountLifecycle | 默认 Map，PG 已就绪 | 是（默认） | 有 | 已就绪 | 否（cutover 授权） |
| FinancialObservation | 无数据源空 adapter | — | 无 | 观察需 | 仅标注可修 |

安全复核结论：
- Fulfillment controller 虽只挂 SessionGuard，但 service 层 `assertMerchantOwner` 强制 OWNER（`fulfillment.service.ts:260-268`），FINANCE 越权不成立。
- MerchantOps controller service 层有 `assertOwner(scope)` / `assertPlatform`（`ops.dispute.service.ts:47-64`、`ops.ticket.service.ts:53,194,212,286`），租户与主体隔离成立。
- 平台退款 Step-up 是 fail-closed 设计（`mfa-enforcement.interceptor.ts:109`），无 ticket 拒绝而非放行，属正确安全行为；前端未接 challenge 导致可用性缺口，非安全缺口。
- 11 项高风险声明中 `fee_policy_publish/corridor_open/permanent_delete/key_rotation` 为 `NO_REAL_HANDLER`（`high-risk-operation.registry.ts`），属已声明缺口，需授权。
- MFA 决策 `onAuditEvent` 与 Step-up 签发/消费无持久 sink（`mfa-enforcement.interceptor.ts:209`、`step-up.service.ts`），属 P2 审计缺口。

---

## 3. 本阶段实施决策

优先复用现有系统，集中修复「已授权 + 不触及冻结边界 + 不依赖新 Migration/Provider」的问题：

**纳入实施（数据正确性与可见假数据）**：M-01、M-02、M-03、M-04、M-05、M-06、M-15、M-17、P-02、P-03、P-10、P-11、P-14、B-01、B-04、B-06、B-11、S-审计标注类。

**明确不实施（需授权/新 API/外部依赖/大 Migration）**：M-07～M-14、P-04～P-06、P-12/P-13、B-02/B-03/B-05/B-07/B-09/B-10，以及全部持久化 cutover 与真实 Provider/资金/通知。

实施后须独立验收，最终状态按真实结果判定，不得将计划完成写成实际完成。
