# 模块 B：MinIO / ClamAV / BullMQ 文件安全链路

## 环境事实

本机 `docker images` 只有 `postgres:16.6` 与 `redis:7-alpine`；**没有** minio/minio、clamd/clamav、BullMQ 专用镜像。此前多轮记录显示 `docker pull` 被环境策略拒绝。本轮未连接任何生产文件服务，也未用 SQL 夹具伪造上传/扫描结果。

```text
MINIO_IMAGE               MISSING
CLAMAV_IMAGE              MISSING
BULLMQ                    Redis 7.4 容器存在，但无扫描 worker 镜像/进程
NETWORK_PULL              NOT_AUTHORIZED / blocked in prior attempts
```

## 已审查的代码路径

- `FileService.createUploadIntent()`：不可变 incoming key + attempt，包含 purpose 校验。
- `FileService.confirmUpload()`：`HeadObject` 后写入 `file_object.final_*` 与 SHA；未扫描文件 `status/scan_status` 不会变为可用。
- `ScanQueueService` / `clamav-timeout.test.ts`：BullMQ 队列与超时路径存在；真实消费依赖外部 ClamAV。
- `assertAttachable()`：商品绑定要求 `status=available`、`scan_status=clean`、purpose 匹配。
- `OrderService.getBuyerDownload()`：订单 paid + entitlement active + 文件快照一致 + clean + final_* 齐全才签名。

## 未完成的真实验收

```text
上传文件 → MinIO 对象创建 → 持久化 → BullMQ → ClamAV 扫描 → 结果持久化 → 商品关联 → 授权下载
```

链路因缺少 MinIO/ClamAV 镜像与网络拉取授权无法运行；空文件、超限、病毒样本、扫描失败、MinIO/ClamAV 不可用、重复任务等场景只存在代码/测试设计，没有运行证据。

## 判定

```text
MINIO_UPLOAD                 BLOCKED_EXTERNAL
CLAMAV_SCAN                  BLOCKED_EXTERNAL
BULLMQ_SCAN_PIPELINE         BLOCKED_EXTERNAL
FILE_ACCESS_AUTHORIZATION    PARTIAL（代码路径已审，无真实对象存储运行证据）
```

解除条件：提供隔离 MinIO/ClamAV/BullMQ Worker 镜像与测试 Bucket/账号，且允许本地拉取/加载镜像。
