# 模块 C：签名下载 URL 内网地址暴露

## 问题

Phase25 实测下载 URL 形如 `http://127.0.0.1:9000/gcos-private/...?X-Amz-Signature=...`，把内网 MinIO endpoint、Bucket 与对象 Key 暴露给浏览器。

## 修复

新增 `apps/api/src/files/presign.ts`，提供 `presignDownload()`：

1. **内部 S3 客户端**继续用于上传、HeadObject、服务端读取，配置 `MINIO_ENDPOINT:MINIO_PORT`。
2. **对外签名客户端**只从 `FILE_DOWNLOAD_PUBLIC_ENDPOINT` 构造，专用于生成浏览器可见签名 URL。
3. 生产/预发环境若未配置公开 Endpoint，直接抛 `FILE_DOWNLOAD_PUBLIC_ENDPOINT_REQUIRED`，fail-closed，不回退到内网地址。
4. 开发环境允许显式配置公开域名；未配置时保留旧行为并明确标注为隔离开发回退。
5. TTL 保持 `PRESIGN_TTL`；签名仍绑定 Bucket/Key/VersionId，不能跨文件、跨订单使用。

`FileService.getDownloadUrl()` 与 `OrderService.getBuyerDownload()` 均改用该函数。

## 验证

`presign.test.ts` 实测：

```text
配置 FILE_DOWNLOAD_PUBLIC_ENDPOINT=https://cdn.example.test
→ URL 包含 cdn.example.test
→ URL 不包含 127.0.0.1:9000
→ 含 X-Amz-Signature / X-Amz-Expires=60

NODE_ENV=production 且未配置公开 Endpoint
→ 抛 FILE_DOWNLOAD_PUBLIC_ENDPOINT_REQUIRED
```

## 边界

真实 CDN/网关域名与浏览器下载仍需外部服务配置；本轮只完成代码隔离与开发环境 fail-closed，不声称生产 CDN 已接入。

```text
DOWNLOAD_URL_SECURITY: PARTIAL（代码与单测 PASS，真实 CDN/网关待配置）
```
