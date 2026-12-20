# 12 已知缺口与阻塞

## 内部缺口

1. 本轮新增 0078 迁移尚未进入生产迁移账本；本轮只完成隔离 PG16 Up/Down/Re-Up。
2. 独立安全备份 Bootstrap/Verify 在最终状态确认前不能写为 PASS；最终报告必须以实际 `bootstrap_result.json` 与独立 Verify 日志为准。
3. 全量工程回归、Git 提交推送、manifest 与远端 HEAD 复核须以最终日志为准，不能以定向测试替代。

## 外部阻塞

- 真实 ClamAV 扫描服务：当前隔离环境无法证明真实病毒引擎可用性；mock scanner 或配置解析通过不能视为真实扫描 PASS。
- 真实 MinIO / S3：文件对象存储外部依赖不可用时不伪装成上传成功。
- 真实 Redis/BullMQ 长驻 Worker：独立 `GcosWorker` 的运行时依赖属于外部环境；内部权限与构造链已验证，但外部服务不可用时不计 PASS。
- 真实支付、退款、KYC、身份 Provider：本轮未接入，不改变商业就绪状态。
- 生产密钥、生产迁移授权、生产数据库：均未获得授权，不得配置或写入。

## 明确不宣称

- 不宣称整个 GCOS 已商业就绪。
- 不宣称生产环境已可执行 0078。
- 不宣称外部 Provider 已完成真实联调。
- 不把 SKIP 计入 PASS。
- 不把 ECONNREFUSED 计为代码通过。

PRODUCTION_READINESS = NOT_READY
