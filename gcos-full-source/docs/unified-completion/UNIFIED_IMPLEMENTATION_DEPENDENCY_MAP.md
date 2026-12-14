# 统一实施依赖图

本图是 `GCOS-UNIFIED-COMPLETION-SOURCE-BASELINE-001` 的依赖输入，不是实施计划授权。任何跨越授权层的动作都必须先取得创始人明确批准。

## 1. 层级总览

```text
L0 授权与外部依赖闸门  ->  L1 数据库结构闸门  ->  L2 持久化切流闸门
        |                         |                         |
        +-------------------------+-------------------------+
                                  v
L3 领域闭环闸门 -> L4 外部集成闸门 -> L5 Web AI UI 集成 -> L6 全量验收
```

## 2. 依赖层明细

| 层 | 前置 | 可开始工作 | 禁止跨越 | 解除证据 |
| --- | --- | --- | --- | --- |
| L0 授权 | 9 项 BLOCKED_AUTH 与 8 项 BLOCKED_EXTERNAL 逐项批准 | 仅内部骨架、UNCONFIRMED 状态模型、失败闭环 UI | 真实 Provider/资金/身份/邮件/生产部署/在线 cutover | 创始人书面批准 + 外部合同/Sandbox/法律税务确认 |
| L1 数据库结构 | 0028/0042/0043 执行授权与备份/恢复方案 | 只读静态核验、依赖清单、失败态 UI | Migration Up/Down、手工创建 identity_entity、关闭 RLS | 隔离库受控执行 + Ledger 登记 + 函数/RLS 验证 |
| L2 持久化切流 | Repository/Adapter 完成与在线 cutover 授权 | memory/shadow 模式验证、重启读取设计 | 非原子双写冒充原子、把源码 adapter 当已切流 | 逐实体写后读 + 重启 + 负向隔离证据 |
| L3 领域闭环 | 退款权威证据、Buyer Master ID、服务履约、Ops/Dispute/Risk/SLA、W3 D2 | 内部状态机、审计、UI 失败态与负向测试 | 放宽冻结退款语义、邮箱自动合并、空履约冒充完成 | 冻结哈希未变 + 定向 E2E + 运行证据 |
| L4 外部集成 | Provider、ClamAV、KYC/KYB、通知、税务/corridor | Adapter 接口、Mock/Sandbox 契约、能力矩阵 | 真实资金/真实身份/真实投递/真实扫描冒充 | 合同/Sandbox/环境/样本/批准齐备 |
| L5 Web AI UI | L0–L4 契约稳定，机器契约冻结 | 77 页面、276 API、RBAC、错误码、W3 区块 UI | 发明 API/字段/权限/状态；直接访问 DB/Provider | 页面—API 映射 100% 可追溯 |
| L6 验收 | 全量门禁、E2E、安全与冻结复核 | 发布候选评估 | 把隔离 PASS 升级为商业 READY | API/Web/Worker/Contracts 全绿 + 冻结一致 + 商业授权 |

## 3. 关键链依赖

| 能力链 | 依赖顺序 | 当前断点 |
| --- | --- | --- |
| 数字服务履约 | L1 0028/0042/0043 -> L2 Fulfillment repository cutover -> L3 buyer 权威视图 -> L5 UI | BLOCKED_MIGRATION_0043 |
| 退款 | L3 binding/settlement evidence -> 冻结 DR-REF 语义 -> L4 Provider 退款 -> L5 UI | 422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING |
| Buyer Master ID | L0 真实身份/邮件授权 -> L3 显式 Claim + 验证 -> L2 identity link 持久化 -> L5 UI | 401 AUTH_UNAUTHENTICATED |
| Ops/Dispute/Risk/SLA | L2 持久化模式 -> L3 状态机 API -> L5 三端工作台 | 仅创建/列表，Risk/SLA 无公开持久化 API |
| ClamAV | L4 ClamAV+MinIO+Worker -> L2 文件状态 -> L5 安全状态 UI | BLOCKED_EXTERNAL |
| W3 D2 | L3 D2 全矩阵 -> L5 编辑器交互 -> L6 浏览器验收 | UNVERIFIED |
| 真实 Provider | L0 书面批准+合同 -> L4 Sandbox -> L1 capability registry -> L6 对账/资金验收 | 未授权 |

## 4. 并行边界

- 可并行：只读契约冻结、UI 组件骨架、失败态/空态、Mock 标注、测试设计。
- 不可并行跨越：真实资金、真实身份、真实通知、生产 DB、在线 cutover、Migration 执行。
- 任何 PRD 状态变更都必须来自创始人正式决策，不由本盘点或网页版 AI 自行提升。

```text
DEPENDENCY_MAP: COMPLETE
AUTHORIZATION_GATE_FIRST: YES
PRD_STATUS_MODIFICATION: NO
```
