# 当前未完成能力清单

证据来源：当前工作区源码 + `docs/internal-readiness/phase24/` + `docs/audit/full-platform-function-asset-audit/`。

| 级别 | 能力 | 证据 | 解除条件 |
| --- | --- | --- | --- |
| P0 | 退款申请全链 | E2E_08_refund_request=422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING | 需权威 binding/settlement evidence；不得放宽冻结语义 |
| P0 | Buyer Master ID 全链绑定 | E2E_09_identity_links=401 | 完成邮箱验证+显式 Claim+账户绑定审计 |
| P0 | 数字服务履约 | serviceFulfillmentStatus=BLOCKED_MIGRATION_0043 | Migration 0043 单独授权并执行 |
| P0 | Migration 0028/0042/0043 | Registry/Current/Attempt 0 行；identity_entity 缺失 | 独立 Migration 执行申请 |
| P0 | ClamAV 实际扫描 | clamdscan/clamscan/mc NOT_FOUND；无 MinIO/Worker | 隔离扫描环境 + Worker + 测试样本 |
| P1 | Ops Ticket 完整状态机 | 仅创建/列表/重启读取 | 分配、状态变更、备注、关联、审计 E2E |
| P1 | Dispute 完整状态机 | 仅创建/列表 | 证据关联、处理、决策、审计 E2E |
| P1 | Risk/SLA 持久化 | 仅领域/测试证据 | Repository/API 与分页过滤负向 E2E |
| P1 | W3 编辑器 D2 全矩阵 | Phase24 未重跑 | 嵌套拖放、参考线、响应式 Token、键盘顺序 |
| P1 | 财务并发/解锁/锁定后写入限制 | 领域测试覆盖，运行态未全验 | 冲突注入与全写入口负向 E2E |
| P2 | 真实 Provider/资金/身份/邮件 | 未授权 | 合同/Sandbox/法律/税务/生产配置单独批准 |
