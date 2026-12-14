# PHASE33 费用规则与订阅规则报告

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`

## 第一部分：平台费用规则

### 1. 规则模型（C 组实现）
- 规则类型：PERCENT（比例）/ FIXED（固定金额）/ FIXED_PLUS_PERCENT（固定+比例）。
- 匹配维度：region、currency、businessType、merchantPlan。
- 版本化：version + 生效时间 + 失效时间 + approvalRef（审批记录）。
- 快照不可变：每笔交易创建时固化 ruleVersion + 原始金额 + 币种 + 计算结果 + 计算时间 + 计算依据；后台改费率不回溯历史交易。

### 2. 精确金额纪律
- 金额整数 minor（最小货币单位），禁止 IEEE-754 浮点；比例费用用整数运算并明确取整规则。
- 显式币种，不同币种不直接相加。
- 平台费用是计算与观察记录，不代表 GCOS 已收款或可支配资金。

### 3. 2% 费率纪律
- 2% 仅为历史商业讨论的目标参考，不是已确认的生产收费规则。
- 必须配置传入，禁止硬编码为默认费率；真实收费需合同 + Provider + 法律确认，未授权。
- 商户套餐佣金单独建模，不默认叠加。

### 4. 费用计算记录字段
原始交易金额 / 币种 / 费率版本 / 平台费用 / Provider 费用（如已知）/ 其他明确费用 / 商户应收观察金额 / 计算时间 / 计算依据。

## 第二部分：订阅规则

### 5. 套餐体系（D 组实现）
- 套餐定义：名称、标识、说明、价格、币种、计费周期、免费试用规则、权益集合、使用限制、可用功能、地区范围、生效/下架状态。
- 支持免费/月付/年付及可扩展周期；价格后台配置，不硬编码、不凭空确定。
- 套餐版本化权益集合。

### 6. 权益体系
- 统一 Entitlement Service 后端最终判定，禁止各页面自行判断或仅前端隐藏按钮。
- 覆盖：网站数、页面数、商品数、存储、数字交付、数字服务、W3 Builder、模板、数据分析、团队成员、高级功能。
- 三类权益：功能权益、数量权益、使用量权益；支持版本、生效/到期、使用量、限额、超限策略、变更历史。

### 7. 订阅生命周期（Phase33 扩展）
- 状态：TRIALING / ACTIVE / PAST_DUE（续费失败）/ GRACE_PERIOD（宽限期）/ PAUSED / RENEWING / EXPIRED / CANCELED 及合法转换。
- 事件：ACTIVATE / PAUSE / RESUME / CANCEL / EXPIRE / RENEW_SUCCEEDED / RENEW_FAILED / ENTER_GRACE / SUSPEND / UPGRADE / DOWNGRADE。
- 每次转换写 history（时间 + 事件 + from/to），禁止非法跳转。
- 明确：下次账单时间、套餐变更生效时间、续费失败处理、宽限期规则、权益生效与回收。

### 8. 续费幂等
- 同一 billingPeriodKey 只产生一次有效账单；同一账单不重复扣款；重复 RENEW_SUCCEEDED 事件不重复发权益。
- 续费失败不立即删商户网站/商品；宽限期可配置；升级/降级有差额计算依据与生效时间。
- 降级评估现有资源是否超新限额，不擅自删数据，保留超限状态与处理记录。

### 9. 标注
订阅与费用领域当前为 `INTERNAL_SIMULATION` / 计算观察，不把模拟订阅写成真实扣款、不把费用计算写成真实收费。实施结果见 `C_FINOPS.md`、`D_SUBSCRIPTION.md`。
