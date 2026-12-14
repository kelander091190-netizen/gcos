# Phase 24 缺口登记册

任务：`GCOS-PHASE24-COMMERCIAL-CLOSURE-AND-PERSISTENCE-001`

| ID | 缺口 | 证据 | 严重度 | 解除条件 | 本阶段处理 |
| --- | --- | --- | --- | --- | --- |
| G-P24-01 | 退款申请返回 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` | `E2E_08_refund_request=422` | P0 | 为虚构订单提供权威 binding/settlement evidence，或经单独批准调整退款证据链 | 不放宽冻结语义，保留 BLOCKED |
| G-P24-02 | Buyer Master ID 与正式账户全链绑定未完成 | `E2E_09_identity_links=401` | P0 | 完成邮箱验证、显式 Claim、账户绑定审计；不得按邮箱字符串自动合并 | 仅购物车恢复 PASS |
| G-P24-03 | 数字服务履约依赖 0043 | `serviceFulfillmentStatus=BLOCKED_MIGRATION_0043` | P0 | 单独授权并执行 0028→0042→0043，验证两个 DEFINER reader | B-03 数字权益事实可读，服务履约空数组不冒充完成 |
| G-P24-04 | Migration 0028/0042/0043 未执行 | Registry/Current/Attempt 均 0 行 | P0 | 独立 Migration 执行申请 + 隔离库备份/恢复 + Ledger 受控执行 | 只做只读依赖审计，未执行 Up/Down |
| G-P24-05 | `public.identity_entity` 缺失 | `to_regclass` 为空 | P0 | 随 0028 执行并验证外键/RLS/DEFINER | 未手工创建对象 |
| G-P24-06 | ClamAV 真实扫描环境缺失 | clamdscan/clamscan/mc NOT_FOUND；无 MinIO/ClamAV 容器 | P0 | 提供隔离 ClamAV、MinIO、BullMQ Worker 与测试样本 | 标记 BLOCKED，不用 Mock |
| G-P24-07 | Ops Ticket 仅创建/列表 | `E2E_11_*`，重启列表为空 | P1 | 补齐分配、状态变更、备注、关联、审计与逐字段重启证据 | 保留 PARTIAL |
| G-P24-08 | Dispute 仅创建/列表 | `E2E_12_*` | P1 | 补齐证据关联、处理、决策、审计 | 保留 PARTIAL |
| G-P24-09 | Risk/SLA 未持久化接线 | 仅领域/测试证据 | P1 | 接入真实 Repository/API 与分页过滤负向 E2E | 不升级为运行态 PASS |
| G-P24-10 | 商户履约完成、成员角色变更/移除、客户统计未重跑 | 商户报告 | P1 | 补充三端浏览器 E2E 与跨租户负向证据 | 保留 PARTIAL |
| G-P24-11 | W3 编辑器 D2 全矩阵未在 Phase24 重跑 | W3 报告 | P1 | 重跑嵌套拖放、参考线、响应式 Token、键盘顺序浏览器矩阵 | 标记继承证据 |
| G-P24-12 | 财务并发审批/解锁/锁定后写入限制未完全验证 | 财务报告 | P1 | 增加并发冲突注入、解锁审计与全写入口负向 E2E | 保留 PASS_WITH_GAPS |
| G-P24-13 | 默认 Repository 模式仍为 memory | phase20 运行常量 | P1 | 单独在线 cutover 授权 | 未 cutover |
| G-P24-14 | `buyer_identity_link` 无 FORCE RLS | `P23_RLS_APP_ROLE_PROOF.log` | P1 | 单独设计并授权 Migration 加固 | 不声明 FORCE RLS 保护 |
| G-P24-15 | 真实 Provider / 资金 / 身份 / 外部通知 / 生产 MFA enforce 未验证 | 授权边界 | P0 | 逐项创始人批准 + 合同/Sandbox/生产准备 | 本阶段全部禁止 |
| G-P24-16 | 本阶段工程门禁首次运行出现 lint/cwd/safe-delete 问题 | `PHASE24_FINAL_GATES.log`、`PHASE24_GATE_REMEDIATION.log` | P2 | 修复后重跑并保留最终日志 | 见整改报告与最终门禁 |

## 结论

缺口按 P0/P1/P2 分级记录，未删除、未降级。商业发布仍不能判定 READY。
