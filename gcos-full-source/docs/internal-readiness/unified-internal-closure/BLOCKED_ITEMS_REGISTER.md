# 阻断项登记册（19 项）— GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001

- 生成时间：2026-12-14
- 数据源：`docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md`（逐行解析最终状态列）
- 统计：BLOCKED_EXTERNAL 10 项 + BLOCKED_AUTH 9 项 = **19 项**，与 Phase37 官方口径一致。
- 性质：只读登记。本登记册不解除任何阻断；阻断的最终裁决权在创始人/外部依赖方。
- 硬约束：未授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权；不得连接真实 Provider/资金/KYC/税务/生产。

---

## 1. BLOCKED_EXTERNAL — 外部依赖阻断（10 项）

> 性质：需真实 Provider 合同/Sandbox、Corridor 决策、法律税务结论、外部扫描服务；非纯工程可闭合。内部仅能做状态投影/内部模拟，不得冒充真实能力。

| ID | 需求 | 阻断原因（矩阵原文摘要） | 内部可做到哪一步 |
|---|---|---|---|
| FILE-003 | 隔离区与恶意软件扫描 | 最终扫描判定依赖外部 ClamAV Worker 运行态 | API 侧隔离与入队；真实扫描需 ClamAV 环境 |
| NOT-001 | 通知模板和渠道 | 真实渠道（邮件/短信）未接 | 模板/outbox 内部实现；真实送达需渠道授权 |
| ADM-004 | Provider Capability Registry | 十项 PENDING_PROVIDER_CONFIRMATION，依赖 Provider 合同与 Sandbox | 能力声明/Mock-Sandbox 框架；真实能力需确认 |
| GEO-001 | 国家准入/corridor policy | 依赖 Corridor 决策与法律税务确认，全库 countryPolicy/geoPolicy 0 命中 | 静态文案；真实准入需决策 |
| GEO-003 | 商户市场资格 | 依赖 Corridor/KYB/法律决策 | 内部状态字段；真实资格需外部 |
| GEO-004 | 价格展示与费用披露政策 | 依赖 Corridor 决策与当地法规 | 静态披露；真实政策需确认 |
| GEO-005 | 税费与税务职责 | 依赖法律税务决策；taxPolicy 仅静态文案 | 静态文案；真实税务需决策 |
| ONB-003 | Provider onboarding 真实状态 | 依赖 Provider 合同与 Sandbox；当前仅独立状态字段与内部模拟 | 状态投影/内部模拟闭环；不得声称真实 KYB |
| PAY-006 | Webhook 真实验签 | 依赖 Provider signing secret 与 Sandbox；当前仅内部 token SHA-256 | 内部 token 校验；商业验签需 secret |
| PAY-009 | 真实拒付/争议 | 依赖 Provider dispute Webhook 与合同；当前仅内部 ops dispute 状态机 | 内部争议状态机；真实 dispute 需 Provider |

## 2. BLOCKED_AUTH — 创始人授权阻断（9 项）

> 性质：需创始人书面撤销/调整 PRD 0.3 降级、DEC-006 决策，或批准真实 Provider 上线等。未获授权不得实施，不得改 PRD 状态。

| ID | 需求 | 需要的授权（矩阵原文摘要） |
|---|---|---|
| CAT-006 | 委托套餐与加购项 | 授权解除 PRD 0.3 对 P1→P0.5 降级，确认范围；不得扩到真实库存/外部履约 |
| CAT-007 | 库存与购买限制 | 授权解除 P1→P0.5 降级，确认边界；不得接外部库存或改资金语义 |
| CAT-008 | 优惠券/优惠码 | 撤销/调整 DEC-006「MVP 不做优惠券」并授权；不得启用真实补贴/税费/资金冲减 |
| CMS-001 | 内容管理 | 授权解除 CMS-001~003 P0.5 降级并实现；不得把静态官网冒充 CMS |
| CMS-002 | 多语言回退 | 授权解除 CMS P0.5 降级；不得虚构语言覆盖 |
| CMS-003 | 公告/维护工作流 | 授权解除 CMS P0.5 降级；不得接真实外部通知 |
| GEO-002 | 亚洲优先扩张 | 作出商业决策授权；不得自行进入市场、承担 MoR 或承诺合规 |
| PAY-013 | 真实 Provider 上线 | 书面批准并完成合同/Sandbox/KYB/corridor/法律税务确认；本次不得连真实 Provider 或真实资金 |
| STORE-003 | 自定义域名 | 授权启用 PRD 0.3 降级至 P0.5 的自定义域名工程实现，确认 C2 域名降级 |

---

## 3. 商业底线（不可越界）

- GCOS 不做 MoR、不托管本金、不建钱包、不自行二次清算。
- Airwallex（或任何 Provider）须在 Sandbox/合同/能力确认后另授权。
- 真实 Provider / 真实资金 / 生产 DB / 生产部署 / 真实身份资料 / 商业 MFA enforce 均未授权。
- 不得把 Mock/Sandbox/InMemory/INTERNAL_SIMULATION/OBSERVATION_ONLY 包装为真实商业能力。

## 4. 边界声明

- 只读登记；未修改任何源码/Migration/DB/配置/冻结文件。
- 未连接生产或真实 Provider，未操作真实资金。
- `COMMERCIAL_RELEASE = NOT_READY` 不变。
- 本登记册提交 ChatGPT 独立审查，审查前不进入代码实施。
