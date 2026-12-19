# 03 — 文件真实计量闭环

## 1. 预留与成功路径

`FileService.createUploadIntent()` 在真实租户事务内通过 `BusinessMeteringBridge.reserveInTx()` 创建 reservation，键为 `file_storage_mb:<fileId>`，数量由服务端收到的 sizeBytes 换算，不由客户端自报 metric。

`confirmUpload()` 在对象已通过 HEAD、VersionId、大小、类型、SHA 和 magic-byte 检查并成功写入 `file_object` 后，调用 `onBusinessSuccessInTx()`，在同一事务内确认 reservation 并追加 usage。

## 2. R1.2 修复的确定失败路径

以下路径均必须释放 reservation，且不产生 usage：

- `file.status !== 'pending'`
- HEAD 返回对象不存在
- 对象缺少 VersionId
- 实际大小与请求或记录不一致
- ContentType 不一致
- GetObject 抛错
- SHA-256 不一致
- `classifyUpload` 判定违规并隔离文件
- 预签名 URL 生成失败（upload intent 已落库时）

释放使用精确 idempotency key，通过 `onBusinessFailureInTx()` 完成。重复失败对 `RELEASED` / `EXPIRED` 是幂等 no-op；对 `CONFIRMED` 抛错，禁止破坏已确认业务事实。内存 `FileQuotaService` 的 reserve/release/commit 仍保留，但不再作为 DB 配额的权威来源。

## 3. 严格成功条件

`onBusinessSuccessInTx()` 在 enabled 模式下：

- reservation 不存在：fail closed，不写 usage。
- tenant / metric / businessRef 不一致：fail closed。
- 状态为 `RELEASED` / `EXPIRED` 或其他非法状态：fail closed。
- 状态为 `CONFIRMED`：幂等返回已有 usage 结果，不重复计量。
- 状态为 `RESERVED`：先确认，再追加 usage；任一 DB 异常导致整个业务事务回滚。

## 4. 证据

NestJS TestingModule 真实装配测试见 `evidence/file_metering_nestjs.log`，断言 `bridge.isEnabled()===true`，被测对象从模块容器获取，覆盖成功计量、确定失败释放、缺失 reservation fail closed 与重复确认不重复计量。
