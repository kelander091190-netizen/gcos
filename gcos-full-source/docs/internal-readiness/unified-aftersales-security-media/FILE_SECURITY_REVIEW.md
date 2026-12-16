# FILE SECURITY REVIEW

## 1. 现有文件链路（真实读取）

| 环节 | 位置 | 行为 |
| --- | --- | --- |
| 上传意图 | `apps/api/src/files/file.service.ts:84 createUploadIntent` | 在 `withTenant(tenantId,userId)` 事务内写 `file_object`（含 `content_type`、`size_bytes`、`filename`、`purpose`），经 `presign.ts` 生成对象存储预签名上传地址 |
| 确认上传 | `file.service.ts:146 confirmUpload` | 校验对象版本（versioning 必需，fail-closed）、实际大小必须等于声明 `sizeBytes` 与库记录；计算 SHA-256；状态置 `quarantined` + `scan_status='pending'`；写入 `incoming_version_id`；`ScanQueueService.enqueue(jobId)` 入队扫描任务；`scan-queue` 负责后续扫描 |
| 重新扫描 | `file.service.ts:250 rescan` | 仅允许 quarantined/blocked/failed；从不可变版本取回字节重新入队，创建新 `upload_attempt` |
| 下载/交付 | `apps/api/src/order/order.service.ts`、`delivery_entitlement` | 仅已通过扫描且状态可用（非 quarantined/blocked）的文件进入交付；受租户 RLS 与订单权益约束 |
| 存储 | `apps/api/src/files/minio.module.ts` | MinIO/S3 客户端（外部服务） |

## 2. 缺口评估

1. **魔数（magic bytes）检测缺失**：全仓 grep `file-type|magic|detectFileType` 在 `apps/api/src` 无命中；`content_type` 来自客户端声明，仅在 `confirmUpload` 校验大小与 SHA-256，未在进入 `available` 前依据字节头校验真实类型。若外部扫描器（见下）不返回权威 MIME，存在类型伪造/混淆风险（如将可执行内容声明为 image/png）。
2. **恶意软件扫描依赖外部引擎**：`ScanQueueService` 需要 ClamAV（或等价扫描器）与 MinIO 运行；本隔离环境未运行 MinIO/ClamAV 容器，`apps/api/src` 内无 ClamAV 客户端实现命中（grep `clamav|ClamAV` 无结果）→ 扫描执行链路在本环境 **BLOCKED_EXTERNAL**，未能做端到端恶意文件样本验证。
3. **扩展名白名单/双扩展名/路径穿越**：`filename` 仅作展示字段（对象 key 由服务端生成 `object_key`），未见按 purpose 的扩展名白名单与内容类型白名单校验。
4. **大小上限**：以客户端声明 `sizeBytes` 写入并在 confirm 比对；未看到按 purpose 的统一服务端上限常量（依赖 DB CHECK/调用方）。
5. **预签名约束**：`presign.ts` 生成的 PUT 预签名是否绑定 `Content-Type`/`Content-Length` 需在 MinIO 环境复核（未在本轮运行环境验证）。
6. **ZIP/压缩炸弹、SVG 脚本、PDF 内嵌 JS** 等二次解析风险无专门处理（依赖扫描器）。

## 3. 结论与建议

状态：**PASS_WITH_GAPS → 实为 OPEN（魔数校验缺失 + 扫描链路外部阻断）**。

建议下一工作包：
- 在 `confirmUpload` 入队前或扫描 Worker 中增加 `file-type` 魔数嗅探（仅读头部字节），将声明 `content_type` 与嗅探结果比对，不一致直接 `blocked`，记录 `scan_result_detail`。
- 为每个 `purpose` 定义服务端允许的 MIME/扩展名白名单与最大字节数（迁移新 CHECK 或配置表 + 测试）。
- 预签名 URL 绑定 `Content-Type` 与 `Content-Length` 范围；限制对象 key 前缀为租户隔离路径。
- 在隔离环境启用 MinIO + ClamAV 容器，使用 EICAR 测试样本验证 `quarantined → clean/blocked` 状态机、失败 fail-closed（扫描不可用时不放行可用状态）。
- 添加安全单测：类型伪造（png 头 + elf 尾）、超大文件、空文件、扫描器超时、重扫幂等。

## 4. 证据

- 代码路径：`apps/api/src/files/{file.controller.ts,file.service.ts,presign.ts,minio.module.ts,scan-queue.ts}`、`infrastructure/db/0003_file_object.sql`、`0005_file_scan_security.sql`。
- 本轮未产生新的文件安全动态测试日志（受外部依赖阻断）；静态核查结论如上。
