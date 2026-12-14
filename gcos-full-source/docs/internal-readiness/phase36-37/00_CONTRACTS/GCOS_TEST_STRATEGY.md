# GCOS Phase36+37 统一契约

- 权威工作区：E://AI智能//2026-11-27-22-41-29//GCOS_WORKSPACE_20261127
- 本目录文件由总架构师维护；各组只可按 TaskList 中文件所有权修改源码与各自报告。
- 冻结三文件哈希不得变：session.guard.ts=ae4ce7cd…；platform.guard.ts=1f2cf6c2…；payment-state-machine.ts=b2eb4b06…
- 外部冻结：真实 Provider、真实资金、真实身份资料、生产 DB、生产部署均未授权。
- Mock/Sandbox/Synthetic 必须标注 NOT_LIVE / authoritative:false / INTERNAL_SIMULATION。

## 测试维度 D1–D14
typecheck、lint、unit、API、integration、PG16、RLS、跨租户、权限、安全、浏览器 E2E、响应式、性能、备份恢复。
F组独立执行；所有结果必须落原始日志与 SHA256，SKIP 不计 PASS。

## 关键门禁
- Phase36：typecheck、核心测试、PG16、RLS、多租户负向、Outbox/Webhook/Worker、状态一致性、W3 交互、前端接线、安全 Critical/High、备份恢复。
- Phase37：PRD 136 项逐项结论、商户 20 步业务链、W3 18 步浏览器链、平台关键链、18 个 E2E 场景、响应式、无假按钮/死链接。
- 商业/Provider/生产就绪独立判定，不得由内部 PASS 推导。
