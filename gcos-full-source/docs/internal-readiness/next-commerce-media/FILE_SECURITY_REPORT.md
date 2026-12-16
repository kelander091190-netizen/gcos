# FILE_SECURITY_REPORT — 文件安全内部闭环（任务书第九章）

## 1. 状态机（映射既有词汇）

| 任务书状态 | 现有列值（`file_object.status` / `scan_status`） | 触发 |
| --- | --- | --- |
| UPLOADED | pending / pending | createUploadIntent |
| PENDING_SCAN | quarantined / pending | confirmUpload 校验通过并入队 |
| SCANNING | quarantined / scanning（`scan_attempts+1`） | 扫描 Worker 领取（`gcos_file_scan_claim`）或既有 apps/worker scan.processor |
| CLEAN | available / clean（写入 final_object_key/version/sha256/size） | 扫描 verdict clean |
| INFECTED | quarantined / infected | verdict infected（签名写入 scan_result_detail 与安全事件） |
| SCAN_FAILED | quarantined / error（重试次数用尽；否则退回 pending 重试，最多 3 次） | verdict error / 完整性校验失败 / 存储异常 |
| QUARANTINED | quarantined（隔离区，永不可下载） | 任意失败终态或 magic/扩展名/大小/类型拦截 |

## 2. 实现清单

| 能力 | 位置 | 说明 |
| --- | --- | --- |
| 魔数识别 | `apps/api/src/files/magic.ts` `sniffMagic` | PNG/JPEG/GIF/WebP/PDF/ZIP/MP4/MOV/WebM 签名；未知二进制返回 null |
| MIME/扩展名/大小一致性 | `magic.ts` `classifyUpload` | 声明类型必须在 purpose 白名单；扩展名必须与声明类型匹配；魔数必须与声明类型一致（text/plain、text/csv、application/json 要求无二进制签名且为类文本）；分用途大小上限：封面 ≤5MB、图片 ≤15MB、文档 ≤25MB、ZIP ≤50MB、视频 ≤200MB |
| 哈希 | `file.service.ts confirmUpload` / `file-scan.worker.ts` | `sha256(bytes)` 完整性校验；确认时对比客户端声明 sha256；扫描前重新计算并对比已确认值 |
| 服务端拦截落库 | `file.service.ts confirmUpload` | 校验失败：`quarantined + scan_status=error + quarantine_reason='BLOCKED:<CODE>: ...' + detected_mime/extension/scan_result_detail`，写 `file_security_event`（append-only），**不入扫描队列、不可下载** |
| 扫描器适配接口 | `apps/api/src/files/scanner/scanner.port.ts` | `FileScannerPort { name; scan(bytes): Promise<{verdict: 'clean'|'infected'|'error', signature?, raw?}> }` |
| Mock 扫描器 | `scanner/mock-scanner.ts` | 确定性：命中 EICAR 测试串 → infected（Mock.Eicar-Test-Signature）；其余 clean。名称 `mock-scanner-1`，非真实杀毒 |
| ClamAV 适配 | `scanner/clamav-scanner.ts` | 复用 `@gcos/scan-core` clamd INSTREAM；连接/协议异常 → error（fail-closed） |
| 扫描 Worker（API 内） | `apps/api/src/files/file-scan.worker.ts` | `FileScanWorkerService`：`FILE_SCAN_WORKER_ENABLED=1` 启用，间隔 `FILE_SCAN_WORKER_INTERVAL_MS`（默认 3000ms）；`runOnce()` 可手动；默认 Mock，`FILE_SCANNER_MODE=clamav` 切换 ClamAV；持久化 verdict 用租户上下文事务 + `WHERE ... status='quarantined' AND scan_status='scanning' AND upload_attempt AND incoming_version_id` 条件更新（幂等/防陈旧覆盖），同事务写 `file_security_event` |
| 既有独立 worker | `apps/worker/src/worker.ts` + `packages/scan-core/src/scan.processor.ts` | 原有 BullMQ `gcos-file-scan` + ClamAV + MinIO 复制到 final key 路径保留不变 |
| 隔离区 | `file_object.status='quarantined'` | 所有下载/挂载查询要求 `status='available' AND scan_status='clean'` |
| 下载授权（商户） | `file.service.ts getDownloadUrl` | 需会话/租户 + `available/clean` + `final_object_key/final_version_id` 非空 + 同租户商品关联（cover/digital_file）；短时签名 URL（15 分钟）且带 VersionId；fileId 本身不构成授权 |
| 下载授权（买家） | `order.service.ts`（约 869-932 行） | 校验订单已支付 + entitlement 有效且 file 匹配 + 文件安全（clean/available）；否则 ORDER_ENTITLEMENT_MISSING / ORDER_NOT_PAID / ORDER_INVALID_ACCESS / ORDER_FILE_UNSAFE |
| 下载拒绝审计 | `file_security_event.event_type` 含 DOWNLOAD_DENIED；扫描相关事件 SCAN_STARTED/CLEAN/INFECTED/FAILED/RETRY | 由 Worker 写入；API 下载拒绝事件的写入为已建表/已授权，服务层未逐条写（见 OPEN_ISSUES） |

## 3. Migration 0059（`0059_phase_file_security.sql`）

- `file_object` 增列：`detected_mime TEXT`、`extension TEXT`、`scan_attempts INTEGER NOT NULL DEFAULT 0`、`quarantine_reason TEXT`。
- 新表 `file_security_event`（append-only，RLS ENABLE+FORCE，租户分支 OR 平台双 GUC；`gcos_app` 仅 SELECT/INSERT）。
- 定义者函数 `gcos_file_scan_claim(p_owner,p_limit)`：跨租户领取待扫描文件（`quarantined+pending`，排除 `BLOCKED:%`），置 `scanning` 并 `scan_attempts+1`；仅 `gcos_app` 可 EXECUTE。
- Down 精确移除上述对象；隔离 PG16 ACL 快照 diff=0（见 `next_0058_0059_verify.log`）。

## 4. 验证

- 隔离 PG16：新列/表/RLS/授权/函数存在；`gcos_app` 领取 2 条 pending 文件并置 scanning+attempts=1；再次领取 0 条；租户 A 仅见自身安全事件、租户 B 与无 GUC 见 0；租户 B 无法把租户 A 隔离文件改为 available；Down 后 ACL 快照与 0058 后完全一致；ReUp 恢复。
- 单元测试：`magic.test.ts`（18 tests：签名识别、别名、扩展名、文本识别、各拦截码）、`mock-scanner.test.ts`（5 tests）、既有 `file.service.test.ts` / `clamav-timeout.test.ts` / `prescan` 测试全部通过（`src/files` 套件本轮 251 passed 含 ops）。
- 真实 ClamAV/MinIO 连通性：本隔离环境无 ClamAV 守护进程与真实对象存储服务 → **BLOCKED_EXTERNAL**；Mock 扫描通过不代表真实病毒扫描通过。

## 5. 边界

- `confirmUpload` 的分类拦截依赖对象存储返回的字节；不修改历史已 available 文件。
- 大小上限以 `file.dto` 既有 50MiB DB CHECK 为外边界，分类上限更严格。
