# S0～S8 分阶段实施拆解（IMPLEMENTATION_BREAKDOWN）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-DECISION-PACK-COMPLETION-001` |
| 文档版本 | `DRAFT-1.0` |
| 生成时间 | `2026-12-01 18:43 +0800` |
| 性质 | 可拆分实施计划（**规划，非实施授权**） |
| 全局状态 | 所有阶段 `NOT STARTED / PENDING FOUNDER DECISION / PENDING AUTHORIZATION` |
| 前置 | D-1～D-13 逐项裁决；每个阶段单独书面授权 |

---

## 0. 阶段总览

| 阶段 | 名称 | 覆盖差距 | 依赖决策 | 当前状态 |
|---|---|---|---|---|
| S0 | 创始人决策与冻结边界确认 | C-1～C-9 | D-1～D-13 | NOT STARTED |
| S1 | Buyer / Guest Principal 与 Session | C-2/C-6/C-9 | D-1/D-2/D-5/D-8/D-13 | NOT STARTED |
| S2 | Cart / Quote 买家身份接入 | C-1/C-9 | D-1/D-3/D-5 | NOT STARTED |
| S3 | 多商品 Quote 快照与完整性 | C-8/C-4 | D-6/D-10 | NOT STARTED |
| S4 | Checkout 幂等与 Order 创建 | C-5/C-7 | D-4/D-7 | NOT STARTED |
| S5 | OrderItem / Access / 数字商品交付 | C-7 | D-7/D-11 | NOT STARTED |
| S6 | 数字服务最小履约 | PRD D4/ORD-005 | D-12 | NOT STARTED |
| S7 | Refund / Ledger / Dispute / Settlement 接口衔接 | 资金域边界 | D-12/D-13 + 资金决策 | NOT STARTED |
| S8 | 真实运行态与端到端验收 | 全部 | E13/PG/Redis/Payment 阻塞关闭 | NOT STARTED |

---

## S0　创始人决策与冻结边界确认

- **修改文件**：仅本决策包目录；不改应用源码、PRD、Migration、历史决策文件。
- **数据库影响**：无。
- **Migration 需求**：无。
- **前置条件**：本包 13 份文件完整；SHA-256 清单生成；创始人已阅读 D-1～D-13。
- **具体实现内容**：逐项裁决；对 D-3/D-7/D-10/D-13 形成书面豁免或保持冻结；登记裁决文本与版本。
- **单元测试**：无。
- **集成测试**：无。
- **安全测试**：核对裁决未要求违反 PRD H1/N 或 16A Q-A。
- **验收标准**：D-1～D-13 全部有明确裁决；冻结边界清单签署；无默认值被当成已批准。
- **回滚或恢复方式**：保留原决策包与裁决前 SHA；如裁决冲突，按书面更正重新进入 S0。
- **额外授权**：裁决本身；任何豁免需要单独书面文本。

---

## S1　Buyer / Guest Principal 与 Session

- **修改文件**：新增 `apps/api/src/buyer/*`；新增 buyer DTO/guard/service；`app.module.ts` 挂载；错误码 API-local 扩展。
- **数据库影响**：新增 `buyer_session`、`buyer_identity_link`、`claim_token`；凭证表无 RLS，映射表受控 RLS。
- **Migration 需求**：需要新 Migration（编号由实施阶段分配），不改 0013/0014。
- **前置条件**：S0 完成；D-1/D-2/D-5/D-8/D-13 已裁决；真实 PG 身份前置至少完成只读核验。
- **具体实现内容**：Cookie 生成/哈希/解析；Guard fail-closed；过期/撤销/风控；CSRF；路由骨架；claim 流程；审计。
- **单元测试**：token 哈希、Cookie 属性、状态机、claim 并发、无效/过期/撤销路径。
- **集成测试**：Buyer Session 挂载；跨买家访问拒绝；认领并发；Cookie 清除。
- **安全测试**：明文不落库/日志/URL；CSRF；限流；权限不混用；硬删除路径扫描。
- **验收标准**：`req.buyer` 独立于 `req.auth`；所有 Cookie Secure/HttpOnly/SameSite；认领仅一次成功；失败零重试。
- **回滚或恢复方式**：禁用新路由；撤销/封存新会话；保留审计；不删交易记录；新 Migration 若允许则 Down，否则封存。
- **额外授权**：源码实施、新 Migration、新 Cookie/Guard/路由、凭证生命周期参数、权限与 RLS 变更。

---

## S2　Cart / Quote 买家身份接入

- **修改文件**：新增/调整 `apps/api/src/cart/*` buyer 入口、`quote.controller.ts` buyer 入口、DTO、服务适配。
- **数据库影响**：不修改 0014；复用 `cart_active_buyer_uq`；Quote TTL 按 D-3。
- **Migration 需求**：默认无；若 D-3 授权改 TTL，则需要独立 Migration 与 0013 豁免。
- **前置条件**：S1 完成；D-1/D-3/D-5 已裁决。
- **具体实现内容**：buyer_ref 服务端派生；tenant 从 store 解析；保留 Merchant 路由；Q-03 409；Quote 创建 buyer 入口。
- **单元测试**：跨商户、跨买家、同 quote 幂等、不同 quote 409、cartVersion 冲突。
- **集成测试**：Buyer Cart/Quote 端到端；旧 Merchant 路由回归；RLS 跨租户拒绝。
- **安全测试**：客户端 tenant/email 篡改；buyer_ref 伪造；Quote ID 不作为凭证验证。
- **验收标准**：Buyer 入口不依赖 Merchant Session；Cart 与 Quote 归属正确；旧路由未破坏。
- **回滚或恢复方式**：关闭 buyer 路由；保留 Merchant 路由；若 TTL 改动获授权则按独立 Migration 恢复流程。
- **额外授权**： buyer 路由源码；若改 TTL，需重开 0013 的书面豁免与 Migration 授权。

---

## S3　多商品 Quote 快照与完整性

- **修改文件**：`quote.service.ts`、`cart.domain.ts`、新增 quote-line service/DTO；CheckoutInput 校验增强。
- **数据库影响**：新增 `quote_line`；可能新增 `quote_snapshot_hash`（D-6 选 B 时）。
- **Migration 需求**：需要新 Migration；不改 0013 表结构。
- **前置条件**：S2 完成；D-6 已裁决；D-10 保持不裁决或已单独澄清。
- **具体实现内容**：`quote_line` 写入；canonical hash v2；全 item 校验；历史 v1 兼容；重新报价流程。
- **单元测试**：canonical JSON 稳定性；多行边界；数量/币种/版本篡改；hash 冲突。
- **集成测试**：多行 Quote 创建与 checkout-input；价格变更后重新报价；并发 Quote 创建。
- **安全测试**：客户端金额字段拒绝；锚商品绕过测试；跨 buyer/tenant 读取拒绝。
- **验收标准**：所有 item 均被校验；quote 不可变；hash 覆盖 D-6 指定字段；历史 v1 不回填。
- **回滚或恢复方式**：停用 v2 校验新路径；保留历史 Quote；若新表允许 Down 则按授权 Down，否则只禁用入口。
- **额外授权**：源码实施、新 Migration、是否改变 `quote.request_hash` 语义、DR-004 澄清（若需要）。

---

## S4　Checkout 幂等与 Order 创建

- **修改文件**：新增 `apps/api/src/order/checkout.service.ts`、`checkout.controller.ts`、attempt DTO、错误码扩展。
- **数据库影响**：新增 `checkout_attempt`；引用 Quote/Cart；不直接写支付。
- **Migration 需求**：需要新 Migration。
- **前置条件**：S3 完成；D-4/D-7 已裁决；支付 Provider 未授权时仅离线/沙箱设计。
- **具体实现内容**：Idempotency-Key；fingerprint；attempt 状态机；并发；重放响应；调用 finalize；同事务准备订单结构。
- **单元测试**：同 key 同指纹、同 key 不同指纹、不同 key 同 Quote、状态机不可逆、pending 恢复。
- **集成测试**：W1～W4 故障注入；并发重放仅一订单；Commit 后响应丢失。
- **安全测试**：key 跨买家隔离；token 不记录；DR-004 行为符合当前源码基线；错误响应不泄露凭证。
- **验收标准**：网络重试不重复订单；同 key 不同指纹 409；一 Quote 一 Order；finalize 仍为门禁。
- **回滚或恢复方式**：禁用 Checkout POST；attempt 保留审计；未完成事务自动回滚；已成功订单不删除。
- **额外授权**：Checkout POST、attempt 表、幂等语义、重放响应策略、支付 Intent 创建（若涉及 Provider）。

---

## S5　OrderItem、Order Access、数字商品交付

- **修改文件**：`order.service.ts`、新增履约桥接服务、`delivery entitlement` 适配器、下载路径适配。
- **数据库影响**：新增 `order_fulfillment_bridge`、`delivery_entitlement_item`；可选给 `order_item` 加 `(tenant_id, order_id, line_no)` 唯一约束。
- **Migration 需求**：需要新 Migration；不改 0006 原文件。
- **前置条件**：S4 完成；D-7/D-11 已裁决；支付成功状态可在沙箱触发。
- **具体实现内容**：同事务写 order_item 多行与 order_access；幂等重放；访问 token 首次返回；支付成功后 entitlement item；下载授权。
- **单元测试**：多行落库；重放不重复；entitlement 唯一；文件匹配；争议冻结禁止下载。
- **集成测试**：Quote 订单走查询/支付/下载链；多商品多文件；重复 webhook。
- **安全测试**：order_no 不是凭证；token 重签需验证；跨买家下载拒绝；RLS 断言。
- **验收标准**：Quote 订单不再缺 order_item/order_access/entitlement；下载仅授权买家可用；无硬删除。
- **回滚或恢复方式**：禁用新写入路径；已创建订单保留；补偿任务修复缺失 entitlement；不删订单/审计。
- **额外授权**：履约桥接是否属于旁路、entitlement 表结构、权限、支付成功触发、真实 Provider（如适用）。

---

## S6　数字服务最小履约能力

- **修改文件**：新增 `service-fulfillment/*` 模块、DTO、控制器、事件发布器。
- **数据库影响**：新增 `service_fulfillment`、`service_fulfillment_event`。
- **Migration 需求**：需要新 Migration。
- **前置条件**：S5 完成；D-12 已裁决；合同/市场政策明确超时与自动验收开关。
- **具体实现内容**：D4 状态机；里程碑事件；修订轮次；通知；验收证据；争议冻结接口。
- **单元测试**：状态迁移合法性；修订额度；自动验收默认关闭；事件不可变。
- **集成测试**：支付成功到履约创建；商户提交、买家验收、争议冻结。
- **安全测试**：买卖双方越权修改拒绝；附件访问控制；审计完整。
- **验收标准**：状态与 PRD D4/ORD-005 对齐；无默认静默完成；时间 UTC；事件可追溯。
- **回滚或恢复方式**：冻结新入口；状态不回退；通过补偿事件修正，不改历史。
- **额外授权**：数字服务上线范围、合同政策、自动验收启用、通知与外部附件访问。

---

## S7　Refund / Ledger / Dispute / Settlement 接口衔接

- **修改文件**：新增领域事件定义、outbox/事件发布适配、只读查询接口或 stub。
- **数据库影响**：如新增 outbox/事件表则需 Migration；不直接改账本历史。
- **Migration 需求**：取决于 D-12 与资金域决策。
- **前置条件**：S5/S6 完成；支付与退款政策已裁决；资金域边界书面确认。
- **具体实现内容**：`order.paid`、`fulfillment.accepted`、`refund.approved`、`dispute.opened` 等事件；幂等消费；对账边界。
- **单元测试**：事件 schema、重复事件、乱序事件、金额/币种校验。
- **集成测试**：订单到退款/争议的状态联动；Ledger 不重复分录；Settlement 只读对账。
- **安全测试**：资金事件不可伪造；权限隔离；敏感字段不进日志。
- **验收标准**：Checkout/Order 不直接写账本或结算；事件可追溯且幂等；争议不等同退款。
- **回滚或恢复方式**：暂停事件消费；重放安全事件；已生成财务记录按政策冲正而非删除。
- **额外授权**：所有真实支付、退款、账本、结算操作；Provider 接入；财务政策版本。

---

## S8　真实运行态与端到端验收

- **修改文件**：仅测试/验收脚本与报告；不得为通过验收临时改业务源码。
- **数据库影响**：只读或使用已授权隔离库；生产写操作需单独授权。
- **Migration 需求**：无新增，除非前序阶段授权变更。
- **前置条件**：E13 关闭；`gcos_app` 真实认证通过；Cart PG T1～T12 通过；真实 Redis 通过；Provider 沙箱授权；D-1～D-13 裁决关闭。
- **具体实现内容**：全链路端到端；真实 RLS 断言；真实限流；真实支付 webhook；数字商品下载；数字服务状态；秘密扫描；独立复审。
- **单元测试**：前序阶段回归。
- **集成测试**：Guest Principal → Cart → Quote → Checkout → Order → Payment → Delivery 全链路。
- **安全测试**：越权、重放、并发、CSRF、Cookie、密钥、硬删除、日志泄露、代理链。
- **验收标准**：全部阻塞关闭；离线测试 PASS；运行态 PASS；独立复审 PASS；商业发布仍需单独裁决。
- **回滚或恢复方式**：按阶段回滚；已产生交易记录不删除；使用备份与补偿流程恢复。
- **额外授权**：真实 PG/Redis/Provider、生产配置、商业发布、任何冻结文件变更。

---

## 全局停止条件

任一阶段完成后立即停止并输出证据，等待下一阶段授权。以下行为始终禁止：

- 未授权修改源码、Migration、权限、RLS、凭证；
- 连接真实 DB/Redis/Payment 运行态（S8 且授权后除外）；
- 以 Mock 或静态验证冒充真实验收；
- 删除或修改历史证据、冻结文件、已批准决策；
- 把架构裁决解释为实施授权。
