# 08 外部依赖与授权阻塞清单

本节只登记阻塞事实，不申请或代替创始人授权。Blocked 状态不等于代码不存在；它表示即使有代码也不能升级为真实商业能力。

## 1. BLOCKED_EXTERNAL（8 项）

| Requirement ID | 功能 | 当前缺口 | 依赖 |
|---|---|---|---|
| ONB-003 | Provider onboarding 独立状态 | Provider onboarding 真实状态依赖 Provider 合同与 Sandbox；当前仅独立状态字段与内部模拟；下一步：等待外部依赖（Provider/Corridor/KYC/法律） | Provider onboarding 真实状态依赖 Provider 合同与 Sandbox；当前仅独立状态字段与内部模拟 |
| PAY-006 | Webhook 验签与重放保护 | Webhook 真实验签依赖 Provider signing secret 与 Sandbox；当前仅内部 token SHA-256，不可冒充商业验签；下一步：等待外部依赖（Provider/Corridor/KYC/法律） | Webhook 真实验签依赖 Provider signing secret 与 Sandbox；当前仅内部 token SHA-256，不可冒充商业验签 |
| PAY-009 | 拒付／争议 | 真实拒付/争议依赖 Provider dispute Webhook 与合同；当前仅内部 ops dispute 状态机；下一步：等待外部依赖（Provider/Corridor/KYC/法律） | 真实拒付/争议依赖 Provider dispute Webhook 与合同；当前仅内部 ops dispute 状态机 |
| ADM-004 | Provider Capability 管理 | Provider Capability Registry 十项 PENDING_PROVIDER_CONFIRMATION（Phase 11），依赖真实 Provider 合同与 Sandbox 确认；下一步：等待外部依赖（Provider/Corridor/KYC/法律） | Provider Capability Registry 十项 PENDING_PROVIDER_CONFIRMATION（Phase 11），依赖真实 Provider 合同与 Sandbox 确认 |
| GEO-001 | 国家／地区准入对象 | 国家准入/corridor policy 依赖 Corridor 决策与法律税务确认，全库 countryPolicy/geoPolicy 0 命中；下一步：等待外部依赖（Provider/Corridor/KYC/法律） | 国家准入/corridor policy 依赖 Corridor 决策与法律税务确认，全库 countryPolicy/geoPolicy 0 命中 |
| GEO-003 | 商户准入与市场资格 | 商户市场资格依赖 Corridor/KYB/法律决策，非纯工程可闭合；下一步：等待外部依赖（Provider/Corridor/KYC/法律） | 商户市场资格依赖 Corridor/KYB/法律决策，非纯工程可闭合 |
| GEO-004 | 价格展示与费用披露政策 | 价格展示与费用披露政策依赖 Corridor 决策与当地法规；下一步：等待外部依赖（Provider/Corridor/KYC/法律） | 价格展示与费用披露政策依赖 Corridor 决策与当地法规 |
| GEO-005 | 税费与税务职责 | 税费与税务职责依赖法律税务决策；taxPolicy 仅静态文案；下一步：等待外部依赖（Provider/Corridor/KYC/法律） | 税费与税务职责依赖法律税务决策；taxPolicy 仅静态文案 |

## 2. BLOCKED_AUTHORIZATION（8 项）

| Requirement ID | 功能 | 当前缺口 | 授权依赖 |
|---|---|---|---|
| STORE-003 | 自定义域名 | 自定义域名 PRD 0.3 明确降级 P0.5；C2 降级规则已在补充规格，工程实现待授权；下一步：等待创始人授权或 PRD 降级解锁 | 自定义域名 PRD 0.3 明确降级 P0.5；C2 降级规则已在补充规格，工程实现待授权 |
| CAT-006 | 委托套餐与加购项 | PRD 0.3 明确 P1 降级 P0.5；下一步：等待创始人授权或 PRD 降级解锁 | PRD 0.3 明确 P1 降级 P0.5 |
| CAT-007 | 商品库存与购买限制 | PRD 0.3 明确 P1 降级 P0.5；下一步：等待创始人授权或 PRD 降级解锁 | PRD 0.3 明确 P1 降级 P0.5 |
| PAY-013 | 真实 Provider 上线审批 | 真实 Provider 上线需创始人另行授权 + 合同/Sandbox/KYB 闭合，明确未授权；下一步：等待创始人授权或 PRD 降级解锁 | 真实 Provider 上线需创始人另行授权 + 合同/Sandbox/KYB 闭合，明确未授权 |
| CMS-001 | 官方内容管理 | PRD 0.3 明确 CMS 高级工作流降级 P0.5，官网内容为代码静态；下一步：等待创始人授权或 PRD 降级解锁 | PRD 0.3 明确 CMS 高级工作流降级 P0.5，官网内容为代码静态 |
| CMS-002 | 多语言内容回退 | PRD 0.3 明确 CMS 高级工作流降级 P0.5；下一步：等待创始人授权或 PRD 降级解锁 | PRD 0.3 明确 CMS 高级工作流降级 P0.5 |
| CMS-003 | 公告与维护页面 | PRD 0.3 明确 CMS 高级工作流降级 P0.5；下一步：等待创始人授权或 PRD 降级解锁 | PRD 0.3 明确 CMS 高级工作流降级 P0.5 |
| GEO-002 | 亚洲优先扩张计划 | 亚洲优先扩张为规划项 P1，待商业决策；下一步：等待创始人授权或 PRD 降级解锁 | 亚洲优先扩张为规划项 P1，待商业决策 |

## 3. 非 Requirement ID 但必须单列的外部/授权阻塞

| 事项 | 当前事实 | 阻塞类型 | 备注 |
|---|---|---|---|
| 真实 Provider / Sandbox / 合同 | 能力矩阵十项 `PENDING_PROVIDER_CONFIRMATION`；Airwallex 为未来候选 | 外部 + 授权 | 未接真实 Provider，不得虚构能力 |
| 真实资金 / 退款 / 拒付 / 对账 | Mock、内部账本、NOOP 投递；Provider 权威事实缺失 | 外部 + 授权 | observation-only ≠ 资金到账 |
| 生产 MFA enforce | 代码与内部流程存在，商业化 enforce 未授权 | 授权 | `.env.example` 非 enforce 生产口径 |
| 生产 DB / Migration / 在线 cutover | 隔离 PG16 验证通过；生产执行和默认模式切流未授权 | 授权 | 禁止把 repository 就绪写成已切流 |
| 生产邮件 / 短信 / 通知外发 | token 与 outbox 内部实现；sink NOOP | 外部 + 授权 | 不得把本地处理写成真实送达 |
| KYC/KYB / UBO / 实名复核 | 内部模拟审核与身份表存在，真实供应商未接 | 外部 + 授权 | 不得启用真实支付/结算 |
| 法律税务 / Corridor / 费用披露 | GEO-001/003/004/005 阻塞 | 外部 | 需法律税务与商业决策 |
| 自定义域名 | PRD 0.3 降级 P0.5 | 授权 | 工程实现待授权 |
| CMS 高级工作流 | PRD 0.3 降级 P0.5，当前静态内容 | 授权 | 不应伪装为 CMS 完成 |
| SaaS 订阅与计量 | SUB/USAGE 未实现，范围待 0.3 澄清 | 授权/范围 | 需创始人决定是否纳入当前路线 |
| W3 模板中心 API / 任意嵌套 DnD / 吸附参考线 / tab-order | Phase 19/19A 遗留 | 工程 | 非外部阻塞，但不得标完成 |
| V2 Migration 控制表写回 | 19 项差异只记录，未写控制表 | 治理授权 | 本审计未修改 |

## 4. 授权闭合后的最小验证门槛

1. Provider：先合同与 Sandbox 能力确认，再逐项把 capability matrix 从 `PENDING_PROVIDER_CONFIRMATION` 升级为真实确认；不得先改资金语义。
2. 资金：真实 Webhook 验签、重放保护、retrieve 权威回查、退款/拒付事件、三方对账、财务审批职责分离必须一起验收。
3. 持久化：逐模块显式设置 `OPS_PERSISTENCE_MODE` / `OPS_OUTBOX_MODE` / `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE` 并重启验证，禁止非原子双写冒充原子性。
4. MFA：生产 enforce 需单独授权，并复核 step-up 4 项无真 handler 的处置。
5. 通知：真实渠道上线前必须替换 NOOP sink，并补送达状态、重试、退订与审计。

## 5. 判定

```text
BLOCKED_EXTERNAL_REQUIREMENTS: 8
BLOCKED_AUTHORIZATION_REQUIREMENTS: 8
COMMERCIAL_RELEASE: NOT_READY
AUDIT_PERFORMED_ANY_AUTHORIZED_ACTION: NO
```