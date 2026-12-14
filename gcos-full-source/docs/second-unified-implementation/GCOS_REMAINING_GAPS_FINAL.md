# GCOS 本轮遗留缺口最终清单

基线：237 项追踪矩阵（`GCOS_237_ITEM_FINAL_TRACEABILITY.csv`）
本轮最终状态分布：

```text
VERIFIED_COMPLETE          64   （其中本轮新增 7）
IMPLEMENTED_NOT_VERIFIED   20   （其中本轮由 UNVERIFIED/NOT_IMPLEMENTED 上调 13）
PARTIALLY_IMPLEMENTED     110   （其中本轮状态旁证更新 4）
NOT_IMPLEMENTED             2
BLOCKED_EXTERNAL           13
BLOCKED_AUTH               15
UNVERIFIED                 13
合计                       237
```

---

## 一、本轮新增 VERIFIED_COMPLETE（7 项，逐项依据）

| ID | 项 | 依据 |
| --- | --- | --- |
| `G-02` | 订阅生命周期状态机 | 五态迁移表 + 终态不可变 + 非法 409（HTTP 实测）+ 迁移与审计同事务 + 重启可重建 |
| `G-05` | 资源事件计量 | `UNIQUE(tenant_id,event_id)` + `ON CONFLICT DO NOTHING`；HTTP 重放返回 `DUPLICATE_IGNORED` 且计数不膨胀 |
| `E-04` | SLA 期限计算与升级 | SEV1–SEV4 双期限 + 响应/解决违约 + L1/L2 升级；修正"未确认即违约"缺陷；事件日志为唯一来源 |
| `J-07` | 事故管理内部模型 | 七态状态机 + 负责人认领 + 只追加事件 + PG + 重启 + 非法跳转 409 |
| `MOD-02` | `usage-metering.ts` | 从零引用变为 Service→Controller→PG 全链路 |
| `MOD-04` | `incident.ts` | 同上，含乐观状态校验 |
| `MOD-05` | `sla.ts` | 由持久化事件派生 + 缺陷修复 + 三态断言 |

---

## 二、仍有实质缺口的部分（按工作包）

### A 持久化

- 0043 未执行 → 服务履约（`service_order` 等）与 `merchant_entity_binding` 仍缺表，`A-07` 仍 `BLOCKED_AUTH`。
- `A-12`（禁止非原子双写）仅对新切片给出静态+结构证据，全局未重验 → `IMPLEMENTED_NOT_VERIFIED`。
- 既有 Ops/AccountLifecycle/Outbox 的 memory/shadow/postgres 三态未在本轮重跑。

### B 订单支付退款数字化交付

- 本轮零改动。退款 422 冻结证据、支付事件接入、Ledger 记账延续既有结论。
- 真实 Provider/资金仍 `BLOCKED_EXTERNAL`。

### C 文件安全

- ClamAV 真实扫描 `BLOCKED_ENV`；`scan_result` 表存在但无法产生真实扫描结论。

### D 准入与团队

- 团队邀请仍是 `INTERNAL_SIMULATION`（无真实邮件）；联邦/SSO 未实现。
- KYB 自助闭环延续 Phase 24 结论，未重验。

### F 财务治理

- 财务审批/期间锁定为纯领域或既有实现，本轮未触碰；无新增运行态证据。

### H W3 单引擎与 D2

- 引擎未改；**D2 浏览器矩阵本轮 NOT_RUN**（见专文）。

### I 通知/账号生命周期/隐私

- Outbox 仍 NOOP sink → 无真实投递；账号导出/删除的端到端未在本轮重跑。

### 平台侧订阅治理

- 无平台代商户变更订阅接口（缺批准权限），属**新增未实现项**。

---

## 三、本轮三域内部的已知不完整（不得忽略）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 套餐目录/版本管理 | 未实现 | `Plan` 仅作为快照列写入订阅行，无独立目录表、无版本升级流程 |
| 权益网关级拦截 | 未实现 | 其他业务路由不按 entitlement 拦截，"无权益仍可调用" |
| 计价与账单实体 | 未实现 | `NOT_PRICED` / `monetaryEffect: NONE`，无价格规则、无发票、无扣款 |
| 配额超额通知 | 未实现 | 只有配额状态读取，无投递 |
| 订阅与商户主体绑定 | 未实现 | 仅按 tenant 唯一，未绑定 merchant entity / 结算账户 |
| 平台代操作 | 未实现 | 无权限字符串，无路由 |
| 事故通知/值班集成 | 未实现 | 事故可登记与迁移，但不触发 PagerDuty/邮件/工单 |
| 事故-工单联动 | 未实现 | `ops_incident` 与 `ops_ticket` 无外键或关联流程 |
| 0044 账本登记 | 未完成 | 治理缺口 |
| 0044 Down 验证 | 未执行 | 只在静态层面提供 Down 文件 |

---

## 四、下一轮优先级建议（按证据收益排序）

1. **恢复 179 项门控 Skip**（先扩白名单到专用测试库，再逐文件开闸登记）——收益最大、风险可控。
2. **W3 D2 浏览器矩阵 + 五大前端复验**（12 张截图 + 交互与可访问性清单）。
3. **权益网关拦截**（把 entitlement 判定接入需要计量的业务入口，形成"无权益即拒绝"）。
4. **0044 账本治理**（申请修改冻结控制文件或建立 0027+ 的追加注册机制）——这是制度债，越晚越贵。
5. **事故-工单联动与通知投递**（需要真实通知通道，属外部依赖）。
6. 0043 执行（仍需单独授权，且会改变服务履约与实体绑定能力面）。
