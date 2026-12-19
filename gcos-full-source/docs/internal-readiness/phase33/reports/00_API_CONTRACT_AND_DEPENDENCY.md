# Phase33 API 契约总表与模块依赖图（总负责人集成产物）

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
责任: 总负责人（Project Orchestrator）
纪律: 路由为实读现有 Controller 得出；标记 `【P33新增】` 的为本阶段各组规划新增、待集成后确认。

## 1. 模块依赖图（单一数据模型责任制）

```text
                        Payment Core (A)  ──冻结 PAY-SM / fact.to──┐
                              │                                     │
              ┌───────────────┼───────────────┐                     │
              v               v               v                     │
        Provider(B)   Financial Ops(C)   Subscription(D)            │
       支付/退款执行    费用/观察/退款/      订阅/账单/权益           │
       对账数据来源     争议/对账             (复用 Payment Core)      │
              │               │               │                     │
              └───────────────┼───────────────┘                     │
                              v                                     │
                     DB / RLS / Outbox / Worker (F) <────────────────┘
                              │
                    Merchant UI + Platform UI (E)
```

跨组接口（Phase33 登记）:
- C→A: 费用快照读取（订单/支付详情展示）；金额整数 minor + 显式 currency。
- D→A: Subscription Billing Payment 复用 Payment Core，不建第二套状态机；支付结果事件驱动订阅。
- B→A: Provider Adapter 支付创建/查询；Webhook 验签结果 → PaymentEventNormalizer → 冻结 PAY-SM。
- B→C: Provider 退款执行、对账来源、结算观察数据。
- F→全部: Migration 审查、RLS/FORCE、测试编排、独立审计、备份交付。

## 2. API 契约总表（现有真实端点，实读 Controller）

### 2.1 支付核心 / 事件（A 组）
| 方法 | 路径 | 用途 | 状态 |
|---|---|---|---|
| POST | `/internal/payment-events` | 支付事件接收 → PAY-SM | 现有 |
| GET/POST | `/internal/payment-events/...` | 恢复/worker 触发 | 现有 |
| GET/POST | `【P33新增】/internal/payments/:id` `/timeline` | 支付详情/时间线只读 | A 组待集成 |

### 2.2 Provider / Webhook（B 组）
| 方法 | 路径 | 用途 | 状态 |
|---|---|---|---|
| POST | `/provider-webhooks` | Webhook 接收 | 现有 |
| GET | `/merchant/provider-account/binding` | 账户绑定视图 | 现有 |
| POST | `/merchant/provider-account/binding/activate` | 绑定激活 | 现有 |
| GET | `/merchant/provider-account/capabilities` | 能力查询 | 现有（B 组扩展字段） |
| POST | `/merchant/provider-account/:providerId` | Provider 操作 | 现有 |

### 2.3 退款（C 组 + 现有）
| 方法 | 路径 | 用途 | 状态 |
|---|---|---|---|
| GET/POST | `/merchant/refunds` | 商户退款列表/申请 | 现有 |
| GET | `/merchant/refunds/:refundId` | 退款详情 | 现有 |
| GET | `/buyer/refunds/:refundId` | 买家退款详情 | 现有 |
| POST | `/buyer/refunds/:refundId/cancel` | 买家取消 | 现有 |
| POST | `/buyer/orders/:orderNo/refund-requests` | 买家申请 | 现有 |
| POST | `/orders/:orderId/refund-requests` | 订单申请 | 现有 |
| GET | `/platform/refunds/` | 平台退款列表 | 现有 |
| POST | `/platform/refunds/:refundId/{decision,review,submit,resolve-unknown}` | 平台处理 | 现有 |
| GET | `/platform/refunds/:refundId/result` | 退款结果 | 现有 |
| GET | `【P33新增】/buyer/refunds` | 买家退款列表 | C 组缺口修复 |

### 2.4 资金观察 / 费用 / 对账（C 组）
| 方法 | 路径 | 用途 | 状态 |
|---|---|---|---|
| GET | `/platform/financial-observation` | 资金观察 | 现有（观察行 InMemory labelled） |
| GET | `/platform/reconciliation` | 对账 | 现有 |
| GET | `【P33新增】/platform/reconciliation/differences` | 三方差异列表/详情 | C 组缺口修复 |
| GET/POST | `【P33新增】/platform/fee-policies` | 费用规则版本管理 | C 组待集成 |

### 2.5 订阅 / 权益 / 用量（D 组）
| 方法 | 路径 | 用途 | 状态 |
|---|---|---|---|
| GET | `/merchant/subscription` | 当前订阅 | 现有 |
| POST | `/merchant/subscription/transitions` | 状态转换 | 现有（D 组扩展事件） |
| POST | `/merchant/subscription/plan-preview` | 套餐变更预览 | 现有（D 组扩展升级/降级） |
| GET | `/merchant/subscription/entitlement` | 权益判定 | 现有 |
| GET | `/merchant/subscription/bill` | 账单 | 现有（D 组扩展账单历史） |
| GET | `/merchant/usage` `/quota` | 用量/配额 | 现有 |

### 2.6 争议 / 运营（现有）
| 方法 | 路径 | 用途 |
|---|---|---|
| GET/POST | `/{buyer,merchant,platform}/ops/disputes` | 三方争议 |
| GET/POST | `/platform/ops/disputes/:id/{close,resolve,under-review,link-tenant,request-evidence}` | 争议处理 |
| GET/POST | `/platform/ops/incidents` `/tickets` | 事件/工单 |

### 2.7 结算 / 财务治理（现有）
| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/merchant/settlement/center` `/applications` | 结算观察/申请 |
| POST | `/merchant/finance/approval-requests` | 财务审批申请 |
| GET/POST | `/platform/finance/approvals/:applicationId` | 审批决策 |
| GET/POST | `/platform/finance/periods/:period` | 期间锁定 |

## 3. 数据模型归属（新增 0052 起，仅隔离验证）
- C 组: 费用规则表 + 费用快照表（0052），tenant_id + FORCE RLS + 双 GUC + 精确金额 + 版本 + 幂等 + 审计。
- 复用不新建: payment_event_intake(0023)、financial_ledger/reconciliation_case(0024)、refund_lifecycle(0025)、provider_foundation(0036)、subscription_usage(0044)、feature_flag(0050)、order_idempotency(0051)。
- 禁止新建第二套支付表/履约入口/钱包表。

## 4. 集成检查清单（总负责人执行）
- [ ] 各组新增端点 wiring 到 app.module（总负责人独占）
- [ ] 冻结三哈希集成后复核未变
- [ ] 全量 typecheck / lint / format / build
- [ ] API + Web 全量测试 0 failed
- [ ] 隔离 PG16 迁移验证（含 0052）Up/Down/Re-Up + RLS
- [ ] 独立审计 F 组判定
- [ ] 备份 CURRENT + GitHub 交付

## 5. 备份机制发现（总负责人预检 2026-12-13）
- `<BACKUP_ROOT>/CURRENT` 目录实际存在且含项目文件；Phase32 用它沿用的 PowerShell 增量脚本（`INCREMENTAL_SYNC_PHASE32_*.ps1`）+ `BACKUP_METADATA.json` + `SOURCE/SOURCE_HASH_MANIFEST`（各 9,947,532 bytes）维护。
- Python 备份工具 `gcos_backup.py show-current` 返回 `pointer missing`（`<BACKUP_ROOT>/_backup_system/CURRENT.json` 未初始化）——两套机制并存，实际 CURRENT 由 PowerShell 维护。
- config.json: policy_id=POLICY-004, retention=1, backup_root=<BACKUP_ROOT>。
- 交付阶段决策：沿用 Phase32 PowerShell 增量机制维护 CURRENT（保持历史一致性），不擅自 init-current 改变指针语义；备份前核对 CURRENT 可恢复。真实代码变更本阶段已发生（C/D/A/B/F 组），按 POLICY-004 §5 需在交付阶段新建一次完整备份（--code-change），但需与 retention=1 与"仅保留 CURRENT"约束协调——以用户历史决策（I 盘只留 1 份）与任务书 16.1（滚动更新 CURRENT）为准，采用增量同步 + 完整校验，不堆积历史备份。
