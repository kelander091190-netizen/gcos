# Founder Decision Matrix — Phase 3.1 Unified Package

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001`

状态：`PENDING FOUNDER DECISION`

## 1. 分类图例

| 分类 | 含义 |
|---|---|
| `ARCH` | 可批准的架构设计或后继扩展方向 |
| `LEGAL` | 需要法律意见后才能确定适用范围、阈值、保留或跨境规则 |
| `PROVIDER` | 需要 Provider 合同、API、能力或责任边界确认 |
| `FINANCE` | 需要单独财务政策批准，不得由架构设计自动包含 |
| `IMPL_AUTH` | 决策通过后仍需后续独立实施授权，不能自动实施 |
| `DEFER` | 建议本阶段延期 |

本矩阵中的“建议裁决”只是推荐，不是已批准结论。全部 12 项当前均为 `PENDING FOUNDER DECISION`。

## 2. 12 项统一决策矩阵

| 编号 | 决策主题 | 推荐方案 | 主要风险 | 前置条件 | 分类 | 建议裁决 | 当前状态 |
|---|---|---|---|---|---|---|---|
| DR-P31-01 | KYB 自助提交、补充与重提 | 保留 0026 枚举，用 submission_count 与 API 标签表达 SUBMITTED/RESUBMITTED | 商户越权提交、终态被绕过、审计缺 actor/reason | 后继 Migration 编号经 Registry 确认；POLICY-004 备份；实施授权 | ARCH / IMPL_AUTH | 建议批准方案 A | PENDING FOUNDER DECISION |
| DR-P31-02 | 普通 Mock 订单退款权威证据链 | 新订单走 Cart→Quote→Checkout→PaymentIntake→Settlement；建立订单 binding；旧订单 fail-closed | 伪造 journal/digest、跨订单 journal、错误过账 | 零费率 Journal 政策独立批准；隔离 PG16；冻结 SHA；实施授权 | ARCH / FINANCE / IMPL_AUTH | 建议批准设计 A，但零费率 Journal 单独裁决 | PENDING FOUNDER DECISION |
| DR-P31-03 | 统一平台审计 | 新增 DEFINER 只读统一审计投影，不开放底表 SELECT | 越权查询、审计字段误映射、cursor 漂移 | Phase2 `platform:audit:read` 不变；实施授权 | ARCH / IMPL_AUTH | 建议批准方案 A | PENDING FOUNDER DECISION |
| DR-P31-04 | UNKNOWN 退款恢复 | 必须验证 binding digest、generation、journal、权限 | 任意 64hex 恢复导致错误过账或撤权 | 依赖 DR-P31-02 binding；DR-REF 白名单确认 | ARCH / IMPL_AUTH | 建议批准权威证据核验 | PENDING FOUNDER DECISION |
| DR-P31-05 | KYB 按 tenant 精确查询 | 新增只读 DEFINER 精确查询函数 | 无权限与无行混淆、信息泄漏 | 精确 ACL；实施授权 | ARCH / IMPL_AUTH | 建议批准 | PENDING FOUNDER DECISION |
| DR-P31-06 | KYB 审计 reasonCode | 新增 decide_v2；新审计写 reasonCode；历史不回填 | 双审计、冻结函数被改、历史缺口被误判 | 不改 0026；实施授权 | ARCH / IMPL_AUTH | 建议批准“新审计完整、历史不回填” | PENDING FOUNDER DECISION |
| DR-P31-07 | 商户订单处置入口 | 本阶段 DEFER | 已支付取消触发资金风险；假按钮 | 待 DR-P31-02 后单独定义状态、幂等与审计 | DEFER | 建议 DEFER | PENDING FOUNDER DECISION |
| DR-P31-08 | 平台审计筛选与分页 | 并入 DR-P31-03，服务端筛选与 keyset cursor | 客户端假过滤、OFFSET 漂移、空结果误读 | 依赖 DR-P31-03；实施授权 | ARCH / IMPL_AUTH | 建议批准 | PENDING FOUNDER DECISION |
| DR-P31-09 | KYC 范围与买家默认不 KYC | 分层触发；买家默认不 KYC | 无依据收集敏感资料；覆盖不足 | 法域、UBO 阈值、买家义务需法律意见；Provider 覆盖需合同 | ARCH / LEGAL / PROVIDER / IMPL_AUTH | 建议批准架构原则，法律细节待意见 | PENDING FOUNDER DECISION |
| DR-P31-10 | KYB/KYC 独立关联模型 | 独立主体、关系、案件、证据、决策、历史模型 | 多自然人塞入 merchant_review；关系过期；历史覆盖 | 身份 Migration 分批；实施授权 | ARCH / IMPL_AUTH | 建议批准方案 A | PENDING FOUNDER DECISION |
| DR-P31-11 | 身份资料安全域 | 独立 bucket/prefix、密钥、元数据、访问审计；不复用商品文件 | 证件明文泄漏、越权下载、错误保留或跨境传输 | 保留期限、删除例外、跨境传输需法律意见 | ARCH / LEGAL / IMPL_AUTH | 建议批准架构原则，保留/跨境待法律意见 | PENDING FOUNDER DECISION |
| DR-P31-12 | Provider 与资金权限边界 | KYB/KYC 通过不自动授予运营、支付、结算或提现权限 | Provider 结果误映射资金权限；合同能力假设 | IDV/Payment Provider 合同、法律意见、安全评估 | ARCH / PROVIDER / IMPL_AUTH | 建议批准权限隔离 | PENDING FOUNDER DECISION |

## 3. 独立财务政策决策

| 编号 | 事项 | 为什么必须独立 | 主要风险 | 当前状态 |
|---|---|---|---|---|
| FIN-P31-ZERO-JOURNAL-01 | Mock 零费率订单是否允许产生仅表达已验证结算事实的 journal | 批准 DR-P31-02 只代表接受证据链架构，不代表已批准财务过账政策 | observation-only 被包装成资金结算；错误退款；错误财务事实 | PENDING FOUNDER DECISION |
| DR-M1A2-002 | 服务费、佣金、收入确认与结算政策 | 既有冻结契约，本包不重开、不关闭 | 未经裁定启用费用或收入政策 | REMAINS OPEN |

## 4. 后续实施授权阶段概览

详细矩阵见 `IMPLEMENTATION_AUTHORIZATION_MATRIX.md`。本任务只制作授权矩阵，不执行任何阶段。

| 阶段 | 内容 | 是否需单独实施授权 |
|---|---|---|
| A | KYB 自助提交、补充及重提 | 是 |
| B | KYB/KYC 身份主体与关联关系模型 | 是 |
| C | 身份核验案件、决策和历史 | 是 |
| D | 身份资料独立存储与访问审计 | 是，且需法律前置 |
| E | Mock 退款权威证据链 | 是，且需零费率 Journal 财务政策 |
| F | UNKNOWN 退款恢复验证 | 是，建议与 E 同批裁决但单独验收 |
| G | 平台统一审计 | 是 |
| H | 隔离 PG16 Runtime Acceptance | 是，仅隔离授权库 |

## 5. 法律、Provider 与实施授权待确认清单

### 5.1 法律意见待确认

- 适用法域与监管身份。
- KYC/KYB 强制范围与触发阈值。
- UBO 定义和穿透规则。
- 买家 KYC 义务与触发条件。
- 身份资料保留期限。
- 删除例外与数据主体权利。
- 跨境传输机制。
- 费用、佣金、收入确认和结算政策，即 `DR-M1A2-002` 的最终裁定。

### 5.2 Provider 合同待确认

- 身份核验 Provider 是否存在、字段、API、能力和覆盖范围。
- 支付 Provider 的 KYB/KYC 材料要求。
- Provider 结果与 GCOS 内部决策的责任边界。
- Provider 数据保留、传输和删除义务。
- 不得虚构任何 endpoint、字段、能力或合同结论。

### 5.3 后续实施授权待确认

即使创始人批准上述架构设计，也不自动授权：

- 业务源码修改。
- Migration 创建、注册或执行。
- 数据库连接或 SQL 执行。
- RLS、角色、权限、DEFINER 修改。
- Provider 接入。
- 真实身份资料处理。
- 真实资金、退款、结算或 Payout。
- 生产部署。
- 新的正式完整备份包创建。

## 6. 签署栏

```text
DR-P31-01：____________________
DR-P31-02：____________________
DR-P31-03：____________________
DR-P31-04：____________________
DR-P31-05：____________________
DR-P31-06：____________________
DR-P31-07：____________________
DR-P31-08：____________________
DR-P31-09：____________________
DR-P31-10：____________________
DR-P31-11：____________________
DR-P31-12：____________________

独立财务政策：
FIN-P31-ZERO-JOURNAL-01：____________________
DR-M1A2-002 是否维持 OPEN：____________________

签署人：____________________
签署日期：____________________
```

空白表示 `PENDING FOUNDER DECISION`。
