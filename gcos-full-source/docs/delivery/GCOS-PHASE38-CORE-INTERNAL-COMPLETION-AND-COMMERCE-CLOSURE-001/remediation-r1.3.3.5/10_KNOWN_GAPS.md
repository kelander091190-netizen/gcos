# 10 已知缺口、外部阻塞与授权阻塞

## 内部缺口

1. 无新增功能缺口。P1-01（Worker 真实运行身份/最小权限）与 P1-02（Git 证据一致性）均已闭环。
2. 独立 BullMQ GcosWorker 的**真实长驻运行**受外部服务约束：本次只做到真实 Redis bootstrap（BW-03 连接 + PONG + 3 个真实 BullMQ worker 启动/关闭），ClamAV 与 MinIO/S3 未接入真实服务。scanContext 用 stub 注入，不宣称真实杀毒/对象存储行为。**标为 BLOCKED_EXTERNAL**，不标 PASS。
3. Web build 若因本地 safe-delete guard 阻断，按环境阻塞披露（PASS_WITH_GAPS），不关闭安全护栏。

## 外部阻塞（BLOCKED_EXTERNAL）

- 真实 ClamAV 杀毒引擎（FileScanWorker 的 `FILE_SCANNER_MODE=clamav` 路径）。
- 真实 MinIO/S3 对象存储读写。
- Redis/BullMQ 长驻 Worker 的生产级部署与监控（本次仅隔离容器短时验证）。
- 真实支付、退款、KYC、身份 Provider。
- 生产密钥配置（`GCOS_TENANT_ASSERTION_SECRET`、`GCOS_BUYER_ASSERTION_SECRET` 等生产值）。

## 需要用户授权

- 生产数据库执行 0078（本轮未新增迁移；0078 属 R1.3.3.4，仍只在隔离 PG16 验证，未进入生产迁移账本）。
- 生产密钥配置与轮换。
- 真实 Provider 接入、生产部署与发布。
- 迁移账本登记（0072–0078 均未进正式账本，需创始人单独授权；本轮不触碰）。

## 明确未做（纪律）

- 未修改 main、未强推、未建 PR、未合并、未部署。
- 未修改 0072–0078 历史迁移；未新增迁移。
- 未绕过 RLS/RBAC/MFA/Capability Gate；未扩大任何权限；未把失败标记为 SKIP 或 PASS。
- 未执行真实资金操作或生产数据库迁移。

## 生产就绪

`PRODUCTION_READINESS = NOT_READY`
`DEPLOYMENT_READINESS = NOT_READY`
