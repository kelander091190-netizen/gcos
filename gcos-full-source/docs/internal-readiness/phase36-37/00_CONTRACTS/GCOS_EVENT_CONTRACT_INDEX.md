# GCOS Phase36+37 统一契约

- 权威工作区：E://AI智能//2026-11-27-22-41-29//GCOS_WORKSPACE_20261127
- 本目录文件由总架构师维护；各组只可按 TaskList 中文件所有权修改源码与各自报告。
- 冻结三文件哈希不得变：session.guard.ts=ae4ce7cd…；platform.guard.ts=1f2cf6c2…；payment-state-machine.ts=b2eb4b06…
- 外部冻结：真实 Provider、真实资金、真实身份资料、生产 DB、生产部署均未授权。
- Mock/Sandbox/Synthetic 必须标注 NOT_LIVE / authoritative:false / INTERNAL_SIMULATION。

## 事件与异步
- Outbox 持久化优先；Webhook Inbox 去重键为 provider + providerEventId；审计写入 PG 持久化。
- BullMQ 当前仅用于文件扫描队列；不得宣称其为支付闭环组件。
- 顺序：T_REAP → TICK → RELAY；告警 outbox 三次后 DEAD_LETTER；worker 使用 generation fencing 防崩溃重复处理。
- 迟到/重复消息必须幂等；失败补偿不得绕过状态机。

## 禁止
- 禁止第二套支付成功→履约通道；唯一出口 `fact.to` / `OrderSettlementAdapter.markPaidOnce`。
