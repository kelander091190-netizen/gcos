# Phase 7 — 剩余工作登记册

任务编号：`GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001`

状态说明：以下均为**已授权范围之外**或需单独授权的事项。Phase 7 内部平台工程能力交付完成，但这些项不代表商业发布就绪。

## P0 / 发布阻断（均需新授权）
| ID | 事项 | 状态 | 依赖 |
|---|---|---|---|
| W-P7-001 | `OPS_PERSISTENCE_MODE=postgres` 真实 API 进程灰度切换 | 未授权 | 上线审批、数据迁移方案 |
| W-P7-002 | `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=postgres` 在线切换 + 存量数据迁移 | 未授权 | 同上 |
| W-P7-003 | Ops merchant/platform 写调用点 PG 原子路径全覆盖（当前仅 Buyer） | 未授权 | W-P7-001 |
| W-P7-004 | MFA 商业化 enforce 切换（生产/预生产） | 未授权 | 启用前检查表 7 项 |
| W-P7-005 | 恢复码耗尽后人工身份复核 SOP | 外部依赖 | 平台运营政策 |

## P1 能力补齐（需新授权）
| ID | 事项 | 状态 |
|---|---|---|
| W-P7-006 | 数据导出包真实生成 + 签名下载 URL + 过期强制 | 未授权 |
| W-P7-007 | 过期清理实际执行器（当前仅 dry-run 候选） | 未授权，需法律/合规裁决保留期限 |
| W-P7-008 | shadow 模式投影差异自动比对看板 | 内部增强，低优先级 |
| W-P7-009 | 平台侧 `beginPlatformMfa/confirmPlatformMfa` 运行态验证 | 内部增强 |

## 外部商业依赖（承接 Phase 5/6）
- D-1 首发 Corridor 七字段裁决；D-2 Provider 合同与资金架构；D-3 KYB/KYC 合规域；D-8 Commercial Pilot Exit S0–S5 —— 均 PENDING。
- 真实 Provider / 真实资金 / 真实 Webhook / 对账 / 结算 / Payout / 邮件 / 云部署 —— 全部未连接。

## 边界声明
- 本阶段默认 mode 仍为 memory/shadow；postgres 模式是"实现 + 隔离验证完成"，不等于"线上生效"。
- `COMMERCIAL RELEASE: NOT_READY` 不变。
- 0032 Down 非空数据删除仅在隔离库验证，未在权威库执行。
