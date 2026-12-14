# GCOS Phase36+37 统一契约

- 权威工作区：E://AI智能//2026-11-27-22-41-29//GCOS_WORKSPACE_20261127
- 本目录文件由总架构师维护；各组只可按 TaskList 中文件所有权修改源码与各自报告。
- 冻结三文件哈希不得变：session.guard.ts=ae4ce7cd…；platform.guard.ts=1f2cf6c2…；payment-state-machine.ts=b2eb4b06…
- 外部冻结：真实 Provider、真实资金、真实身份资料、生产 DB、生产部署均未授权。
- Mock/Sandbox/Synthetic 必须标注 NOT_LIVE / authoritative:false / INTERNAL_SIMULATION。

## 迁移基线
- 历史迁移 0001–0053，新增从 0054 起；历史迁移与执行记录冻结。
- 权威账本 V2 Phase B 未授权；隔离 PG16 结果不得写成 APPLIED。
- 0052/0053/0028 仅隔离验证；生产执行未授权。

## RLS 基线
- 租户表：tenant_id、ENABLE+FORCE RLS、gcos_tenant_id()/withTenant()、`app.tenant_id` + `app.user_id`。
- 平台表：双 GUC `app.platform_ops_scope='1'` 与非空 `app.platform_actor_id`；0032/0024 旧单值口径为 A 组收敛债。
- gcos_app 不得 BYPASSRLS；跨租户读写必须 fail-closed。

## 验证要求
Up/Down/ReUp、重启后读取、事务回滚、唯一约束/幂等、跨租户负向、备份恢复。
