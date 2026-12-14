# GCOS M0-01 · 16 模块优先级矩阵（v2.2-R2.2）

> 仅工程设计，不含实现代码。本文件落实 R2 修订第 11 项与 **R2.1-05：P0 Subscription 与 P0.5 Usage 明确拆分**，并按 **R2.2-05 补 PRD↔矩阵双向追溯**。优先级以 PRD §0.3 覆盖矩阵为准；21 模块来自 `01_PRODUCT_MAP.md` §3，切片来自 `11_P0_BACKLOG.md`。
>
> **文件重建说明**：本文件在 R2.1 轮开始时被外部文本覆盖，已据 R2 版本内容重建，并按 R2.1-05 深度修订 Subscription/Usage 章节。所有需求 ID 严格对照 PRD 原文，未删除、未降级。
>
> **R2.2-05 补强说明**：新增 §3.4（P0 Subscription 功能/输入/输出/状态/权益判定责任）、§8（PRD→矩阵、矩阵→PRD 双向追溯）。核对结论：SUB-001/002/004=P0、SUB-003=P1、USAGE-001=P0、USAGE-002/003=P1 与 PRD 原文完全一致，**无冲突、无需列 OPEN**；未擅自加入自动续费/按比例计费/真实订阅收款。

## 1. 完整模块优先级矩阵

图例：**首版** = M0–M8 的 P0 切片内实现；**扩展点** = 仅预留数据/接口，不实现；**不进首版** = 排期在首笔真实交易后。

| 模块 | 前缀 | 优先级 | 首版包含 | 依赖模块 | 关键需求 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| 身份与账户 | AUTH | P0 | ✅ 是 | — | AUTH-001~007 | 注册/验证/MFA；AUTH-008 降级 P1 |
| 多租户与团队 | TEN | P0 | ✅ 是 | identity | TEN-001~006 | 租户/Membership/RLS 根；TEN-007 降级 P1 |
| 商户准入 | ONB | P0 | ✅ 是 | tenant, geo | ONB-001~004 | GCOS 审核 + Provider 状态；ONB-005 降级 P1 |
| 店铺与建站 | STORE | P0 + P0.5 | ⚠️ 部分 | tenant | STORE-001/002/004/008 | P0=基础店铺/子域名；**STORE-003 自订域名=P0.5 不进首版** |
| 商品与目录 | CAT | P0 + P0.5 | ⚠️ 部分 | store, file | CAT-001~005/009 | **CAT-006/007 高级 Schema=P0.5 不进首版** |
| 买家结账 | BUY | P0 | ✅ 是 | catalog, fee, geo | BUY-001~009 | 单商户购物车/Quote/披露；BUY-010 降级 P1 |
| 订单与履约 | ORD | P0 | ✅ 是 | checkout, payment, file | ORD-001~009 | 编排者；ORD-007/010 降级 P1 |
| 费用与费率 | FEE | P0 | ✅ 是 | geo/policy | FEE-001~006 | 四类费用快照；FEE-007 降级 P1 |
| 支付与 Provider | PAY | P0 | ✅ 是 | order, capability | PAY-001~014 | A=Mock；B 默认 disabled；PAY-009 降级 P1 |
| 财务与对账 | FIN | P0 | ✅ 是 | payment, ledger | FIN-001~004/006 | ledger/reconciliation；FIN-005 降级 P1 |
| SaaS 订阅 | SUB | P0（部分）+ P1 | ⚠️ 部分 | tenant, fee | SUB-001/002/004(P0)、SUB-003(P1) | **详见 §3：P0 仅最小订阅闭环；SUB-003 升级/降级/取消=P1 不进首版** |
| 资源计量 | USAGE | P0（基础）+ P1 | ⚠️ 部分 | subscription | USAGE-001(P0)、USAGE-002/003(P1) | **详见 §4：P0 仅原始事件不可变记录；额度/超额/账单=P1 不进首版** |
| 文件与交付存储 | FILE | P0 | ✅ 是 | tenant | FILE-001~005/007 | 私有存储/扫描/授权下载；FILE-006=P1 不进首版 |
| 通知 | NOT | P0 | ✅ 是 | — | NOT-001/002 | 基础通知；**NOT-003 高级=P0.5** |
| 客服支持 | SUP | P0 | ✅ 是 | order | SUP-002 | 基础工单；**SUP-001/003 高级=P0.5/P1** |
| 内容管理 | CMS | P1 | ❌ 不进首版 | — | CMS 相关 | **高级工作流=P0.5/P1，仅静态官方站** |
| 平台管理 | ADM | P0 | ✅ 是 | identity | ADM-001/002/006/007 | 审核/政策/开关/审计 |
| 全球市场准入 | GEO | P0 | ✅ 是 | — | GEO-003/004/005 | 国家政策/市场准入；GEO-002 降级 P1 |
| 安全与隐私 | SEC | P0 | ✅ 是 | — | SEC-001~006 | 横切；SEC-007 降级 P1 |
| 运维与可观测 | OPS | P0 | ✅ 是 | — | OPS-001~004 | 横切；OPS-005/006 降级 P1 |
| 分析与报表 | AN | P1 | ❌ 不进首版 | 各业务模块 | AN 相关 | **进阶分析=P1** |

> **21 领域模块与 Capability 服务归属一致性**：Capability 服务（CapabilitySwitch 独立开关）归属平台管理域，作为独立横切服务被 payment/checkout/admin 调用（见 03 §3/§8），不单列为第 22 个业务领域模块，避免归属歧义。21 个领域模块清单与 `01_PRODUCT_MAP.md` §3 一致，无遗漏、无重复。

## 2. P0 六条核心流程映射（首版范围冻结）

| 核心流程 | 对应模块（P0） | 首版交付 |
| --- | --- | --- |
| ① 商户准入 | AUTH, TEN, ONB, GEO | 注册/租户/审核/Provider 状态 |
| ② 建店及商品上架 | STORE(部分), CAT(部分), FILE | 基础店铺/商品版本/文件扫描 |
| ③ 买家结账 | BUY, ORD, FEE, GEO | Quote/披露/订单 |
| ④ 支付与费率 | PAY, FEE | Mock 支付/Webhook/费率快照 |
| ⑤ 数字交付 | ORD, FILE, NOT(基础) | 安全下载/委托三态 |
| ⑥ 退款争议对账 | FIN, PAY, SEC | 退款矩阵/ledger/对账模拟 |

> SaaS Subscription 为支撑性 P0（商户付费权益），非六条交易核心流程之一，但首版需最小闭环（§3）。

## 3. P0 Subscription 范围（R2.1-05 明确）

> 严格对照 PRD 需求 ID：SUB-001(P0)、SUB-002(P0)、SUB-003(P1)、SUB-004(P0)。**不删除、不降级任何 ID**；P1 项保留 ID，仅不进首版。

### 3.1 P0 Subscription 包含的最小功能

| 需求 ID | 优先级 | 首版范围（最小闭环） | PRD 依据 |
| --- | --- | --- | --- |
| SUB-001 | P0 | 套餐定义（Free/Starter/Professional/Enterprise）与功能 entitlement；月/年标价、币种、资源额度、功能开关；引用买家服务费与抽成政策；Enterprise 单独合约需审批（不允许 UI 无审批自定义价）；**套餐变更不重写既有订单快照**；权益从明确生效时间应用 | PRD SUB-001 |
| SUB-002 | P0 | 订阅生命周期：创建、active、past_due、paused、cancel_at_period_end、cancelled、expired；保存合同/币种/计费周期/账单周期/invoice/付款状态/Provider 引用；**MVP 用 Mock Invoice／Mock 订阅付款**；付款失败宽限期政策，超期降权不删数据；重复 webhook 不重复开票/扣款；账单可下载 | PRD SUB-002 |
| SUB-004 | P0 | 服务端按 active entitlement 强制功能与额度；**前端隐藏不是授权机制**；API/后台任务/上传接口均检查 entitlement；past_due/grace/suspended 状态权限规则可配置且一致；绕过 UI 直接调 API 仍无法用未购权益 | PRD SUB-004 |

### 3.2 P0 Subscription 不包含（明确排除）

| 需求 ID | 优先级 | 排除内容 | 处理 |
| --- | --- | --- | --- |
| SUB-003 | P1 | 套餐升级/降级/取消的 **proration 按比例计费**、剩余额度处理、立即/周期末生效、降级超额限制提示、续订与金额差异披露 | **保留 ID，P1，不进首版**；首版仅支持简单套餐选择与生效，不做按比例计费 |
| — | 排除 | 高级计量、超额计费、复杂账单（属 USAGE-002/003） | 见 §4，P1 不进首版 |
| — | 排除 | 真实 SaaS 订阅收款 | MVP 用 Mock Invoice；真实收款需单独 Provider 与法律确认（EXT 决策） |
| — | 排除 | UI 无审批自定义 Enterprise 价格 | 禁止；须走审批 |

### 3.3 P0 Subscription 与 P0.5/P1 Usage 边界

- **Subscription 管"权益"**：套餐与功能开关、订阅状态、entitlement 执行——P0 必需（没有它无法判定商户可用功能）。
- **Usage 管"计量与计费"**：用量事件、额度、超额、资源账单——除原始事件记录外均为 P1，不进首版。
- 边界：P0 可依套餐的**固定资源额度**做 entitlement 判定（SUB-001/004），但**不实现按实际用量的超额计费**（USAGE-002/003，P1）。

### 3.4 P0 Subscription 功能、输入、输出、状态与权益判定责任（R2.2-05）

| 维度 | P0 内容（SUB-001/002/004） | 说明 |
| --- | --- | --- |
| **功能** | 套餐定义与 entitlement 管理、订阅生命周期（Mock 账单）、服务端权益强制执行 | 仅"权益管理"域，不含收款/账单计量域 |
| **输入** | 套餐配置（标价/币种/周期/资源额度/功能开关/费率政策引用）；商户订阅选择；订阅状态变更事件（含重复 webhook）；功能/额度访问请求 | Enterprise 自定义价格须审批，不接受 UI 无审批输入 |
| **输出** | 有效 entitlement 判定结果（允许/拒绝 + 原因）；订阅状态；Mock Invoice（可下载）；审计记录 | 不输出真实收款结果、不输出资源超额账单 |
| **状态** | 订阅：trial(如启用)/active/past_due/paused/cancel_at_period_end/cancelled/expired；付款失败宽限期→超期降权不删数据 | 状态规则在服务端一致执行，配置化 |
| **权益判定责任** | **服务端唯一裁决**（SUB-004）：API、后台任务、上传接口均检查 active entitlement；前端隐藏不是授权机制；绕过 UI 直调 API 仍无法用未购权益 | 判定责任在 Subscription 域，消费方只读取判定结果 |

**明确区分三个域（不得混淆）**：

| 域 | 职责 | 首版范围 |
| --- | --- | --- |
| **套餐权益管理**（SUB-001/004） | 定义套餐、功能开关、固定额度、entitlement 判定 | ✅ P0 首版 |
| **订阅状态与账单记录**（SUB-002） | 订阅生命周期状态、Mock Invoice、Provider 引用占位 | ✅ P0 首版（Mock） |
| **订阅收款 / 账单 / 用量计费**（SUB-003、USAGE-002/003） | 按比例计费、真实 SaaS 收款、资源费用账单、超额计费 | ❌ P1，不进首版 |

**P0 不包含（明确排除，复述 §3.2/§4）**：自动续费的真实扣款、按比例计费（proration）、资源超额计费、真实订阅收款、复杂账单拆分——均未由 PRD 纳入 P0，**不得擅自加入首版**。

## 4. P0.5/P1 Usage 范围（R2.1-05 明确）

| 需求 ID | 优先级 | 内容 | 首版处理 |
| --- | --- | --- | --- |
| USAGE-001 | P0（基础部分） | 资源事件**不可变、幂等记录**（meter/quantity/unit/source/period/tenant），按 event id 去重，原始事件可重算周期用量；仅启用实际支持项，不计量未批准指标 | **仅保留最小原始事件记录作为扩展点**：写入不可变 UsageEvent 表，不展示、不计费、不触发额度动作。此为数据模型扩展点，不构成"计费功能"进首版 |
| USAGE-002 | P1 | 额度显示、80%/100% 阈值通知、超额预测、超额收费（需套餐前披露单价）、降速/暂停/额外收费策略 | **不进首版**；保留 UsageEvent 扩展点 |
| USAGE-003 | P1 | 按已接受 meter pricing 生成周期账单与明细、争议用量暂挂、adjustment 更正 | **不进首版**；保留扩展点 |

**约束**：P0.5/P1 Usage **只保留必要扩展点**（不可变事件表 + 字段占位），**不得混入首版实现**——不实现额度告警 UI、不实现超额计费、不生成资源费用账单。任何 Usage 计费逻辑进入首版视为范围违规。

## 5. 明确不进首版（P0.5/P1/P2 汇总）

| 优先级 | 功能 | 处理 |
| --- | --- | --- |
| P0.5 | STORE-003 自订域名、CAT-006/007 高级 Schema、CMS 高级、NOT/SUP 高级 | 首笔交易后排期；仅预留扩展点 |
| P1 | SUB-003 升降级按比例计费、USAGE-002/003 额度超额与资源账单、推荐计划、优惠码、留存自动化、完整客服 SLA、进阶分析 | 真实交易数据后验证 |
| P2 | SSO、企业级组织层级、实物物流、跨商户结账、复杂 BI、API 商店 | 规模化后评估 |

## 6. 循环依赖核验

- 依赖图（见 03 §3）为**分层单向**：identity → tenant → (onboarding / geo / admin) → (store / fee) → (catalog / checkout) → order → (payment / delivery) → file / finance；横切模块（notification/support/subscription/usage/cms/security/ops/analytics/capability）被各模块调用，不反向依赖业务模块。
- **未发现循环依赖**。特别注意：payment 不依赖 file/delivery（ADR-004），delivery 依赖 order+file，file 独立；finance 经事件消费 payment 输出，payment 不直接写 ledger；交付权威链路为 `Payment(E-04)→Order(E-09)→Delivery(E-10)→File`（R2.1 统一）。
- 新增模块须登记依赖并复核无环，违者阻断合入。

## 7. P0.5 误入首版核验

- 逐模块检查：STORE/CAT/USAGE/NOT/SUP/CMS/AN/SUB 的非 P0 子项均标记为 P0.5/P1 且"首版包含=否/部分"，与 11_P0_BACKLOG 的 K1–K8 切片一致。
- Subscription：SUB-003(P1) 与超额计费明确排除；Usage：USAGE-002/003(P1) 明确排除，USAGE-001 仅不可变事件扩展点。
- **结论**：P0.5/P1 功能未进入首版切片；仅在数据模型/接口层预留扩展点（USAGE event、STORE 自定义字段、CAT Schema 版本字段）。未删除或降级任何 PRD 需求 ID。

## 8. PRD ↔ 模块矩阵双向需求 ID 追溯（R2.2-05）

**方向一：PRD → 矩阵**（PRD v2.2 原文每个 SUB/USAGE 需求都在矩阵有对应）

| PRD 需求 ID | PRD 优先级 | 矩阵对应位置 | 矩阵优先级 | 一致 |
| --- | --- | --- | --- | --- |
| SUB-001 套餐与功能 entitlement | P0 | §1 SUB 行 + §3.1 | P0 | ✅ |
| SUB-002 订阅生命周期与账单 | P0 | §1 SUB 行 + §3.1 | P0（Mock 账单） | ✅ |
| SUB-003 套餐升级/降级/取消 | P1 | §3.2 + §5 | P1 | ✅ |
| SUB-004 套餐权限执行 | P0 | §3.1 + §3.4 权益判定责任 | P0 | ✅ |
| USAGE-001 资源事件计量 | P0 | §1 USAGE 行 + §4 | P0（仅不可变事件扩展点） | ✅ |
| USAGE-002 额度、警告与超额 | P1 | §4 + §5 | P1 | ✅ |
| USAGE-003 资源费用账单 | P1 | §4 + §5 | P1 | ✅ |

**方向二：矩阵 → PRD**（矩阵每个 SUB/USAGE 条目都能回溯到 PRD ID）

| 矩阵条目 | 回溯 PRD ID | 存在性 |
| --- | --- | --- |
| §1 SUB 行（P0 部分） | SUB-001/002/004 | ✅ PRD L2659/L2677/L2713 |
| §1 SUB 行（P1 部分） | SUB-003 | ✅ PRD L2695 |
| §1 USAGE 行（P0 基础） | USAGE-001 | ✅ PRD L2729 |
| §1 USAGE 行（P1 部分） | USAGE-002/003 | ✅ PRD L2747/L2765 |
| §3.2 排除项 proration | SUB-003 | ✅ PRD L2699 proration 明示 |
| §4 扩展点 | USAGE-001~003 | ✅ PRD L2729–L2779 |

**追溯结论**：双向 100% 对应，**PRD 与矩阵无冲突**，无需列 OPEN。SUB-001/002/004 保持 P0、SUB-003 保持 P1、USAGE-001 保持 P0 基础能力、USAGE-002/003 保持 P1；未删除、未降级、未擅自升级任何能力到 P0。（设计声明；若创始人后续确认与 PRD 不同的范围，须作为新 OPEN_DECISION 登记，不自行选择。）
