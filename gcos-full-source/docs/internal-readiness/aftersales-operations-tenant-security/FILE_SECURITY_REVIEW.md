# FILE_SECURITY_REVIEW — 上传与文件安全复核

- TASK: `GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001` · Task #78 · 项 (2)
- 作者: security-lead
- 日期: 2026-12-16
- 范围: internal engineering evidence；`COMMERCIAL_RELEASE: NOT_READY`
- 性质: 只读源码复核 + 真实测试证据引用；未改任何源码/配置。

## 1. 上传模型（与常见 multer 直传不同）

- 全仓 `apps/api/src` **无** `multer`/`FileInterceptor`/`FilesInterceptor`/`limits.fileSize` 命中（grep 0）；上传采用**预签名 PUT intent + 服务端 confirm** 模式。
- 入口: `apps/api/src/files/file.controller.ts:11-12` `@Controller('files') @UseGuards(SessionGuard)`；`:16 POST upload-intent`、`:26 POST :id/confirm`、`:43 GET :id`、`:50 GET :id/download-url`（`@RequireHighRiskStepUp('identity_document_access')`）、`:61 POST :id/rescan`。
- 权限: 每个方法使用 `req.auth!.userId` / `req.auth!.tenantId`（服务端派生），fileId 只是资源 id，`fileId ≠ authorization`（`file.service.ts:339-368` 下载前重新校验归属）。

## 2. 文件大小 / 数量 / MIME / 路径穿越

| 控制 | 现状（源码:行号） | 判定 |
|---|---|---|
| 文件大小上限 | `file.dto.ts:23` `MAX_FILE_BYTES = 50MiB`，`:40 @Max(MAX_FILE_BYTES)` `sizeBytes`；与 DB CHECK 52428800 对齐 | 有上限 |
| 数量限制 | 无 multipart 批量上传（intent 单文件），无 FilesInterceptor；每个 intent 单对象键 | 不适用/单文件 |
| MIME 白名单 | `file.dto.ts:11-19` ALLOWED_COVER_TYPES / ALLOWED_DELIVERY_TYPES；`:33-37 @Matches(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/)`；`file.service.ts:89` `allowed.has(dto.contentType)` 拒绝非白名单 | 声明型 MIME 白名单 |
| **实际内容类型校验（file-type）** | **未发现** `file-type`/`fileTypeFromBuffer`/魔数嗅探（grep 0） | **缺口**：只信声明 contentType + 后续 ClamAV；本环境 ClamAV 不可用 |
| 文件名 / 路径穿越 | `file.service.ts:97-100` 将 `/`、`\`、控制字符替换为 `_`、截断 80 字符；对象键 `:103` `tenants/${tenantId}/incoming/${ulid}/attempt-N.${safeExt(contentType)}` 由服务端生成，不用客户端文件名 | 防穿越 |
| 恶意 multipart | 无直接 multipart 解析面（预签名直传对象存储），恶意 multipart 入口不在 API | 不适用（API 侧） |
| 预签名 TTL | `file.service.ts:26 PRESIGN_TTL=15*60`；`:132/:366` 上传/下载 URL 15 分钟过期 | 有 TTL |

## 3. 扫描状态与失败关闭（fail-closed）

- `file.service.ts:106-116` 新建 `status='pending', scan_status='pending'`；`:214/:304` rescan 重置为 quarantined/pending。
- `scan-core/src/clamd.ts:14` `ScanVerdict='clean'|'infected'|'error'`；`:36-37` 非 clean 响应→infected/error；`:51/:55/:56` 超时/连接/错误→`error`（fail-closed）；`:11` 注释明确"协议/连接/超时异常一律 error"。
- 下载门禁 `file.service.ts:339-353`：`status='available' AND scan_status='clean' AND final_object_key/final_version_id 非空 AND 存在关联商品` 才铸 presigned GET；`:410` 二次校验 `scan_status !== 'clean'` 拒绝。
- 附件门禁 `assertAttachable`（`:403-415`）：同租户 + available + clean + purpose 匹配才允许。
- 测试 `files/clamav-timeout.test.ts:20-29,142-178`：真实 clamd 超时用模拟 socket，断言 status != available、scan_status != clean、无下载 URL —— 明确标注为 **BLOCKED_EXTERNAL**（真实 clamd 未接入，隔离内为 fail-closed 模拟）。
- **明确不伪造**：本环境 MinIO/ClamAV 不可用，**未把任何 scan_status 写成 'clean'**；`scan_status='clean'` 只由真实扫描 worker 判定产生。

## 4. MinIO 对象隔离

- `files/minio.module.ts:8-33` 单一私有 S3 客户端，`forcePathStyle=true`（MinIO），凭据全来自 env（.env，不入源码/Git/报告），无公共 bucket URL 给浏览器。
- 对象键前缀 `tenants/${tenantId}/...`（`file.service.ts:103`）实现租户分隔；下载 URL 仅授权后短时签发。
- DB 层 `file_object` 启用 RLS（infrastructure/db 迁移，见 H_SECURITY_INFRA），`withTenant` 注入 GUC。

## 5. 缺口与整改建议（内部可修 vs 需外部授权）

| 项 | 分类 | 建议 |
|---|---|---|
| 缺少 `file-type` 魔数校验（声明 MIME 与实际内容不符） | **可内部修复（需授权改源码）** | confirm 时读取对象前 N 字节用 `file-type` 嗅探，与 `contentType` 比对，不符→quarantined/error；但本工作包只读，仅出建议，交 backend-lead/team-lead 决策 |
| 文件名 Unicode/长度已净化 | 已满足 | 保持 |
| 真实 ClamAV 扫描引擎 | **BLOCKED_EXTERNAL** | 需部署/授权 clamd；不得伪造 clean |
| 真实 MinIO/S3 服务 | **BLOCKED_EXTERNAL** | 需部署对象存储；C2 80 条相关测试保持 SKIP |
| 下载 step-up 为内部 MFA shadow | 见全局：enforce 未授权 | 不宣称生产强制 |

## 6. 证据引用

- `apps/api/src/files/{file.controller.ts,file.service.ts,file.dto.ts,minio.module.ts,scan-queue.ts}`
- `packages/scan-core/src/{clamd.ts,scan.processor.ts}`
- `apps/api/src/files/clamav-timeout.test.ts`、`file.service.test.ts`、`presign.test.ts`、`scan-queue.test.ts`（均在 `final_api_default.log` 中 PASS）
- 静态假数据清单见同目录 `SECURITY_TEST_REPORT.md` / 由 frontend-lead 执行前端改动。

## 7. 本文件不证明什么

- 不证明真实 ClamAV 能检出恶意样本（无真实引擎）；不证明 MinIO 生产隔离配置（服务不可用）；不证明 file-type 嗅探已实现（当前为缺口）；不证明上传链路已通过渗透测试（未做）。
