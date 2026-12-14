# 外部依赖与创始人授权阻塞清单

当前源码核验：2026-12-09 未发现新增授权证据。

本任务严禁自行扩大授权。下列状态来自 Phase20 归一化矩阵，Phase24 与本次只读盘点均未改变。

## 1. BLOCKED_EXTERNAL（8 项）

| 需求ID | 模块 | 功能 | 外部依赖 | 可实施替代部分（不等于已完成） |
| --- | --- | --- | --- | --- |
| ADM-004 | 平台管理 | Provider Capability 管理 | Provider Capability Registry 十项 PENDING_PROVIDER_CONFIRMATION（Phase 11），依赖真实 Provider 合同与 Sandbox 确认 | 可实施 Capability Registry 数据与 PENDING_PROVIDER_CONFIRMATION 投影；不得确认真实能力位。 |
| GEO-001 | 地区与合规 | 国家／地区准入对象 | 国家准入/corridor policy 依赖 Corridor 决策与法律税务确认，全库 countryPolicy/geoPolicy 0 命中 | 可实施政策草案模型与 UNCONFIRMED 状态；不得自行决定市场准入。 |
| GEO-003 | 地区与合规 | 商户准入与市场资格 | 商户市场资格依赖 Corridor/KYB/法律决策，非纯工程可闭合 | 可实施商户资格字段与审计留痕；不得自行判定市场资格。 |
| GEO-004 | 地区与合规 | 价格展示与费用披露政策 | 价格展示与费用披露政策依赖 Corridor 决策与当地法规 | 可实施披露文案草案；不得自行确定法定披露口径。 |
| GEO-005 | 地区与合规 | 税费与税务职责 | 税费与税务职责依赖法律税务决策；taxPolicy 仅静态文案 | 可实施税费职责资料清单；不得自行决定税务职责或税率。 |
| ONB-003 | 商户准入 | Provider onboarding 独立状态 | Provider onboarding 真实状态依赖 Provider 合同与 Sandbox；当前仅独立状态字段与内部模拟 | 可实施独立状态字段、内部模拟与审计投影；不得声称真实 Provider onboarding/KYB 状态。 |
| PAY-006 | 支付退款 | Webhook 验签与重放保护 | Webhook 真实验签依赖 Provider signing secret 与 Sandbox；当前仅内部 token SHA-256，不可冒充商业验签 | 可实施 Webhook envelope、nonce 表、签名适配器与 Mock 密钥测试；不得声称真实 Provider 验签。 |
| PAY-009 | 支付退款 | 拒付／争议 | 真实拒付/争议依赖 Provider dispute Webhook 与合同；当前仅内部 ops dispute 状态机 | 可实施内部 ops dispute 证据/状态/处理流程；不得声称真实 Provider 拒付已受理。 |

## 2. BLOCKED_AUTH（9 项）

| 需求ID | 模块 | 功能 | 所需授权 | 禁止扩大范围 |
| --- | --- | --- | --- | --- |
| CAT-006 | 商品目录 | 委托套餐与加购项 | 创始人授权解除 P1→P0.5 降级限制并确认委托套餐/加购项范围；不含真实库存或外部履约承诺。 | 未授权不得实施；不得修改 PRD 原始状态；不得以系统通知/历史任务书/后台任务替代创始人授权 |
| CAT-007 | 商品目录 | 商品库存与购买限制 | 创始人授权解除 P1→P0.5 降级限制并确认库存/购买限制边界；不含外部库存系统或资金语义变更。 | 未授权不得实施；不得修改 PRD 原始状态；不得以系统通知/历史任务书/后台任务替代创始人授权 |
| CAT-008 | 商品目录 | 折扣与优惠码 | 创始人撤销/调整 DEC-006“MVP 不做优惠券”并授权优惠码实现；不含真实补贴、税费或资金冲减。 | 未授权不得实施；不得修改 PRD 原始状态；不得以系统通知/历史任务书/后台任务替代创始人授权 |
| CMS-001 | 官方内容 | 官方内容管理 | 创始人授权解除 CMS-001~003 高级工作流 P0.5 降级；不得修改 PRD 状态或把静态官网冒充 CMS。 | 未授权不得实施；不得修改 PRD 原始状态；不得以系统通知/历史任务书/后台任务替代创始人授权 |
| CMS-002 | 官方内容 | 多语言内容回退 | 创始人授权解除 CMS-001~003 高级工作流 P0.5 降级；不得虚构语言覆盖。 | 未授权不得实施；不得修改 PRD 原始状态；不得以系统通知/历史任务书/后台任务替代创始人授权 |
| CMS-003 | 官方内容 | 公告与维护页面 | 创始人授权解除 CMS-001~003 高级工作流 P0.5 降级；不得接入真实外部通知。 | 未授权不得实施；不得修改 PRD 原始状态；不得以系统通知/历史任务书/后台任务替代创始人授权 |
| GEO-002 | 地区与合规 | 亚洲优先扩张计划 | 创始人商业扩张决策授权；不得自行进入市场、承担 MoR 或承诺合规结论。 | 未授权不得实施；不得修改 PRD 原始状态；不得以系统通知/历史任务书/后台任务替代创始人授权 |
| PAY-013 | 支付退款 | 真实 Provider 上线审批 | 创始人书面批准真实 Provider 上线，并完成合同、Sandbox/KYB、corridor 与法律税务确认；本次禁止连接真实 Provider 或资金。 | 未授权不得实施；不得修改 PRD 原始状态；不得以系统通知/历史任务书/后台任务替代创始人授权 |
| STORE-003 | 店铺与建站 | 自定义域名 | 创始人授权启用 PRD 0.3 降级 P0.5 的自定义域名工程实现，并确认 C2 降级规则；不含真实 DNS/证书/生产域名授权。 | 未授权不得实施；不得修改 PRD 原始状态；不得以系统通知/历史任务书/后台任务替代创始人授权 |

## 3. 非 PRD 条目但属于统一实施阻塞

| 阻塞项 | 当前事实 | 解除条件 | 本次边界 |
| --- | --- | --- | --- |
| Migration 0028/0042/0043 | 未执行、未登记；0043 哈希未变；identity_entity 缺失 | 独立 Migration 执行申请 + 备份/恢复 + 受控 Ledger | 未执行 Up/Down |
| ClamAV 实际扫描 | clamdscan/clamscan/mc NOT_FOUND；无 MinIO/ClamAV Worker 容器 | 隔离 ClamAV/MinIO/Worker + 测试样本 | 未用 Mock 冒充 |
| 生产 DB / 云部署 / 在线 cutover | 均未授权 | 逐项书面授权 + 灾备与回滚方案 | 未连接生产、未部署 |
| 真实资金 / 真实 Provider / 真实身份资料 | 均未授权 | 合同、Sandbox、KYC/KYB、法律税务与创始人批准 | 未操作真实资金或身份 |
| 真实邮件/短信/外部通知 | 未授权；当前 NOOP/模拟 | Provider 合同与生产配置授权 | 未发送真实通知 |
| 商业 MFA enforce | 当前隔离 shadow；商业 enforce 未授权 | 创始人批准与生产身份/恢复链验证 | 未切换 enforce |

```text
BLOCKED_EXTERNAL_COUNT: 8
BLOCKED_AUTH_COUNT: 9
AUTHORIZATION_EXPANDED: NO
PRD_STATUS_MODIFIED: NO
```
