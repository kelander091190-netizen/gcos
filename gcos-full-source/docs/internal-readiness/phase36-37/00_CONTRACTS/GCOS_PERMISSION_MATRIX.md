# GCOS Phase36+37 统一契约

- 权威工作区：E://AI智能//2026-11-27-22-41-29//GCOS_WORKSPACE_20261127
- 本目录文件由总架构师维护；各组只可按 TaskList 中文件所有权修改源码与各自报告。
- 冻结三文件哈希不得变：session.guard.ts=ae4ce7cd…；platform.guard.ts=1f2cf6c2…；payment-state-machine.ts=b2eb4b06…
- 外部冻结：真实 Provider、真实资金、真实身份资料、生产 DB、生产部署均未授权。
- Mock/Sandbox/Synthetic 必须标注 NOT_LIVE / authoritative:false / INTERNAL_SIMULATION。

## 身份与权限
- Buyer/Guest：公开店铺与买家会话范围；买家 KYC 默认关闭。
- Merchant：MerchantRoleGuard；平台：PlatformGuard + RequirePlatform + RequireHighRiskStepUp。
- MFA：商业 enforce 未授权；内部可 shadow/测试。
- 高风险操作：资金相关、权限变更、数据导出/删除、平台配置，必须有 step-up 与审计。

## 文件与身份资料
- 商品文件与身份证据独立存储；身份资料不得复用商品下载链。
- 身份证据仅合成测试数据；真实身份证件禁止上传/处理。
