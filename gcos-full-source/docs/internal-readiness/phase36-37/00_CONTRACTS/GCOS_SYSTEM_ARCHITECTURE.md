# GCOS Phase36+37 统一契约

- 权威工作区：E://AI智能//2026-11-27-22-41-29//GCOS_WORKSPACE_20261127
- 本目录文件由总架构师维护；各组只可按 TaskList 中文件所有权修改源码与各自报告。
- 冻结三文件哈希不得变：session.guard.ts=ae4ce7cd…；platform.guard.ts=1f2cf6c2…；payment-state-machine.ts=b2eb4b06…
- 外部冻结：真实 Provider、真实资金、真实身份资料、生产 DB、生产部署均未授权。
- Mock/Sandbox/Synthetic 必须标注 NOT_LIVE / authoritative:false / INTERNAL_SIMULATION。

## 架构不变量
1. 模块化单体：NestJS API + Next.js Web，不引入第二套业务系统。
2. `_SINGLE_ENGINE`：W1/W2/W3 共用 Website/Page/Block/Renderer/Version/Release/Publish；W2 从 W3 模板派生。
3. 支付状态机唯一：`packages/contracts/src/payment-state-machine.ts`；`fact.to` 是唯一履约成功出口。
4. 租户隔离：所有租户表 tenant_id + FORCE RLS + 双 GUC；平台侧按平台 scope 与 actor 审计。
5. 默认 InMemory 可在内部工程补齐 PG 路径，但生产 cutover 未授权，不得静默切换。

## 文件所有权
- A组：A_DATABASE 文档、infrastructure/db/0054+、adapter/repository/persistence-mode 源码。
- B组：B_BACKEND 文档、order/payment/refund/fulfillment/subscription/fees/financial-ledger/providers/outbox/webhook/worker 业务源码。
- C组：C_W3 文档、W3 builder/editor 与 packages W3 引擎。
- D组：D_FRONTEND 文档、非 W3 页面与 api-endpoints/设计系统。
- E组：E_SECURITY_RELIABILITY 文档、auth/guard/security、备份脚本/元数据/TSV。
- F组：F_QA_AUDIT 文档与测试文件；不写生产源码。
跨所有权需求必须经 team-lead 协调。
