# H_SECURITY_INFRA — 全平台盘点：安全、可靠性与异步基础设施

TASK: `GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001` · 板块 H
角色: security-lead（本目录唯一所有权）
基线 HEAD: `1d5b58cda4935b05a58b68177f8ff899f2429ff7`
权威源: `<AUTHORITY_WORKSPACE>`
性质: **只读盘点**。未改任何源码/配置，未连生产/真实服务，未执行迁移。
口径: 不通过 stub guard 宣称生产权限通过；内部接口完备 ≠ 真实外部服务已接；SKIP/Mock/内部模拟不计真实能力。

---

## 0. 结论摘要（先看）

| 板块 | 结论 |
|---|---|
| 认证/授权 guard | SessionGuard / MerchantRoleGuard / PlatformGuard / BuyerSessionGuard 源码完整、冻结哈希匹配、负向测试齐；**但 MFA enforce=shadow（未授权），不得称生产强制** |
| **DTO/ValidationPipe（重点）** | 生产 `tsc`（nest build）`emitDecoratorMetadata:true` + 全局 ValidationPipe 正常；**vitest/esbuild 不发射 file-local DTO 元数据，测试态 class-validator 失效** —— 已实证，详见 §2 |
| RLS / FORCE RLS / gcos_app | 40 个迁移文件含 ENABLE/FORCE RLS，73 个含 gcos_app；0055 双 GUC 收敛（tenant+user / platform scope+actor）fail-closed；**双 GUC 口径收敛属 db-lead，本板块只审计** |
| 异步基础设施 | MinIO/BullMQ/ClamAV/扫描队列/outbox/通知偏好**内部接口完备且 fail-closed**；真实外部服务（S3/ClamAV/邮件/短信/Redis 常驻）未接或隔离模拟 |
| 备份与恢复 | 制度双区（E 源 / <BACKUP_ROOT>），CURRENT=58885 文件/1162517685 字节，35/35 恢复 PASS；`GCOS_BACKUP_20261215_021217` 归档包完整（103460 文件）|
| 可内部修复 | DTO 测试态元数据（构建/测试配置）、stub guard 标注、错误体泄露、限流代理配置等（详见 §6）|
| 需授权/外部 | MFA enforce、真实 ClamAV/S3/邮件/短信/KYB/Provider、RTO/RPO 灾备演练 |

---

## 1. 安全逐项现状 + 证据路径

> 说明：guard 源码完整 ≠ 生产权限通过。下列均有源码/测试证据，但涉及生产强制的部分单独标注。

| 控制项 | 现状 | 源码/证据路径 | 判定 |
|---|---|---|---|
| SessionGuard | 完整：token digest 查 `app_session`、revoked/expired fail-closed、dead session 清 cookie | `apps/api/src/auth/session.guard.ts:40-118`（冻结哈希 ae4ce7cd…MATCH） | 内部完整；生产需真实 DB |
| MerchantRoleGuard | 完整：商户角色判定 | `apps/api/src/auth/merchant-role.guard.ts` + `merchant-role.guard.test.ts` PASS | 内部完整 |
| PlatformGuard | 完整：平台角色/owner 校验 | `apps/api/src/platform/platform.guard.ts`（冻结哈希 1f2cf6c2…MATCH） | 内部完整 |
| BuyerSessionGuard + BuyerCsrfGuard | 完整：买家会话 + 双提交 CSRF | `apps/api/src/buyer/`、`phase20-http-contracts.test.ts:19-39`（guard 元数据断言）| 内部完整 |
| TenantGuard（独立类）| **无独立 TenantGuard 文件**；租户上下文经 `SessionGuard` 派生 tenant_id（session.guard.ts:34 注释）+ `withTenant`/DB GUC 实现 | `apps/api/src/db/database.module.ts`（withTenant）；`apps/api/src/auth/session.guard.ts:34` | 隔离靠 DB GUC，非独立 guard |
| RLS / FORCE RLS | 40 迁移文件含 ENABLE/FORCE ROW LEVEL SECURITY；file_object/product/identity_*/scan_result 等 FORCE；部分 NO FORCE（guest_order_trust_anchor 等设计例外）| `infrastructure/db/*.sql`（grep 统计 40 文件）；`0055_phase36_account_lifecycle_dual_guc.sql:39-73` | 源码完整；真库验证见 db-lead |
| gcos_app 权限 | 73 个迁移文件含 gcos_app 角色/grant | `infrastructure/db/*.sql`（grep 统计 73 文件）| 源码完整 |
| Step-up | 高风险操作 step-up：`RequireHighRiskStepUp`（mfa-enforcement.interceptor.ts:27）、`RequireMfaStepUp`(:22)；fail-closed(:118-131) | `apps/api/src/auth/mfa-enforcement.interceptor.ts`；`phase18-step-up.test.ts` PASS | 内部完整 |
| MFA shadow / enforce | **shadow 默认**（mfa-enforcement-mode.ts:31 非生产=shadow；生产/preproduction=enforce）；enforce 未授权 | `apps/api/src/auth/mfa-enforcement-mode.ts:17-31`；`.../baseline_20261213_runtime_mfa_buyer.log`（真实因子 7/7 PASS 隔离 PG）| **BLOCKED_AUTH：不得称生产 enforce** |
| 幂等 | operation_control/operation_attempt + financial_idempotency 表 + 业务去重 | `infrastructure/db/*`（ENABLE RLS）；`order-idempotency.unit.test.ts`、`buyer` 幂等 runtime（cartVersion 409 实证）| 内部完整 |
| 审计 | ops.audit、platform-audit-query、审计表（identity_access_audit / financial_audit_log / provider_webhook_audit / merchant_permission_audit）| `apps/api/src/ops/ops.audit.ts`、`platform/platform-audit-query.service.ts`、`04_SECURITY_AUDIT.md` | 内部完整 |
| 输入验证（DTO）| 生产可用，**测试态失效**（见 §2）| `apps/api/src/main.ts:25-27`；`auth.dto.ts:1,8,13`；`common/nest-build-config.test.ts` | **重点风险，详见 §2** |
| 输出过滤 | AllExceptionsFilter 统一错误体 + 脱敏 DTO；但 DIAGNOSTIC 日志显示 checkout 400 返回 `INTERNAL_ERROR/Buyer checkout failed`（内部错误泛化，未泄露栈/密钥）| `apps/api/src/common/all-exceptions.filter.ts`；`18_def003_postrepair_diagnostic.log` | 内部过滤有效；错误码泛化（可优化归因）|
| 文件权限 | `file.controller.ts:11-12` SessionGuard；download-url 授权后铸 presign；隔离文件不放行 | `apps/api/src/files/file.controller.ts:11-66`；`presign.test.ts`、`file.service.test.ts` PASS | 内部完整 |
| 速率限制 | RateLimitGuard 覆盖 register/login/reset/mfa；密钥缺失 fail-closed | `apps/api/src/common/rate-limit/rate-limit.guard.ts`、`rate-limit-rule.ts:42-46`；`rate-limit.test.ts` PASS | 内部完整；trust proxy 需生产配置 |
| 敏感信息保护 | 密钥不入源码/日志/Git（P9 扫描 17 文件 hits=[]）；配置走 env | `P9_E_SECRET_SCAN.json`；`04_SECURITY_AUDIT.md` §4 | 内部完整；生产密钥轮换需授权 |
| 错误处理 | AllExceptionsFilter + apiError 统一结构（code/message/request_id/retryable）| `main.ts:28`；`18_def003_postrepair_diagnostic.log`（结构实证）| 内部完整 |
| 请求追踪 | request-id middleware → request_id 贯穿错误体 | `apps/api/src/common/request-id.middleware.ts`（+ .test.ts PASS）| 内部完整 |

---

## 2. 【重点】DTO 元数据与 ValidationPipe —— 生产编译 vs 测试实证

### 2.1 生产配置：正常（tsc 发射 design:paramtypes）

- `apps/api/src/main.ts:25-27`：
  `app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }))` —— 全局校验管道已启用，strict 模式（白名单 + 禁止非白名单字段 + 类型转换）。
- `apps/api/tsconfig.json:6-7`：`emitDecoratorMetadata: true`、`experimentalDecorators: true`；`:8 module commonjs`；`:9 target ES2022`。**生产 `nest build`（tsc 路径）会为 DTO 类的构造参数发射 `design:paramtypes`**，class-validator 可据此生效。
- `apps/api/nest-cli.json`：`deleteOutDir:false`，`compilerOptions` 交给 tsconfig；`apps/api/package.json scripts.build = nest build`（`common/nest-build-config.test.ts` 断言）。
- DTO 使用 class-validator 装饰器：`apps/api/src/auth/auth.dto.ts:1`(import)、`:8/:13 IsString` 等。

**结论：生产编译配置下 DTO 元数据与 ValidationPipe 正常生效**（tsc 路径发射元数据 + 全局 strict ValidationPipe）。无生产级缺陷。

### 2.2 测试配置：vitest/esbuild 不发射 file-local DTO 元数据（team-lead 发现属实）

- 实证：`apps/api/src/common/security-wiring.test.ts:90-92` 手动 `Reflect.defineMetadata('design:paramtypes', [AuthService], AuthController)` 等 —— 测试为了拿到依赖注入元数据而**手工补写**，正面印证 esbuild 转换未自动发射 file-local 类的 `design:paramtypes`。
- `phase20-http-contracts.test.ts:14-39` 同样直接读 `Reflect.getMetadata(PATH_METADATA/METHOD_METADATA/GUARDS_METADATA, handler)` —— 路由/守卫元数据靠装饰器本身（Nest 发射），但构造器参数类型元数据在 esbuild 下缺失。
- 影响：在 vitest/esbuild 下对**本地定义 DTO** 做 `ValidationPipe` 校验时，因 `design:paramtypes` 缺失，class-validator 拿不到目标类型 → 校验被绕过；生产 tsc 不受影响。
- 例证（非直接 DTO 校验但反映测试态请求体行为）：`18_def003_postrepair_diagnostic.log` 中 checkout 返回 400 `INTERNAL_ERROR`、409 `CART_VERSION_CONFLICT`，均为业务断言而非 class-validator 400（说明测试态 DTO 校验并非通过 ValidationPipe 生效）。

### 2.3 判定与可修复性

| 项 | 判定 | 类别 |
|---|---|---|
| 生产 DTO/ValidationPipe | 正常（tsc + 全局 strict pipe） | 无需修复 |
| 测试态 DTO 校验被绕过 | 事实存在，esbuild 元数据缺失 | **可内部修复**：为 vitest 配置 SWC/tsc 转换（而非 esbuild），或在涉 DTO 校验的测试显式 `plainToInstance` + `validateSync`；验收=新增一条测试证明非法 DTO 在测试态也返回 400 |

---

## 3. 异步基础设施逐项现状（内部接口完备 vs 真实外部服务未接）

| 组件 | 内部实现（源码路径）| 状态 | 真实外部服务 |
|---|---|---|---|
| MinIO / S3 客户端 | `apps/api/src/files/minio.module.ts`：`S3Client` forcePathStyle、env 注入、私有桶、仅授权后 presign | 接口完备，local dev MinIO 默认 127.0.0.1:9000 | **未接真实 S3**（默认本地/占位凭据）|
| 文件上传 | `file.controller.ts:16 upload-intent`、`:26 confirm` | 内部完整 | 依赖真实对象存储 |
| 扫描队列（BullMQ）| `files/scan-queue.ts`：`Queue`+ioredis lazyConnect、error handler、仅入队不接受公网结果；Worker 写 PG verdict | 内部完整；Redis 未常驻时 ECONNREFUSED（baseline 日志实证）| **未接真实常驻 Redis**（隔离用 16379）|
| ClamAV 扫描 | `files/clamav-timeout.test.ts:20-29`：真实 clamd 未接入，测试用模拟 socket；超时 fail-closed（scan_status=error、无下载 URL）| 内部 fail-closed 完备 | **BLOCKED_EXTERNAL**：真实 ClamAV 引擎未接 |
| 文件授权/下载 | `file.controller.ts:50-56 download-url`（授权后铸 presign）；隔离文件不放行 | 内部完整 | — |
| 重试/死信 | `ops/ops.constants.ts:92 MAX_OUTBOX_ATTEMPTS=3`、`:95 OUTBOX_RELAY_MAX_BATCH=100`；outbox relay 有 attempt 状态；`ops/outbox-mode.ts` 持久化模式 | 内部有重试上限+状态；**无独立 BullMQ 死信队列 DLQ 实证** | 死信需真实队列运营 |
| 失败恢复 | `financial-ledger/workers/ledger-recovery.worker.ts`（DEFINER 租约/generation、拒绝自动修复 partial settlement）+ `ledger_recovery_task` RLS 表 | 内部完备，明确 fail-closed 不自动修复 | 真库运行需授权 |
| 通知发送 | `ops/ops.notification.ts` + `ops/adapters/noop-notification.sink.ts`：`LOCAL_DELIVERED` 标记，**NO email/SMS/HTTP/webhook** | 内部 outbox 完备 | **未接真实投递渠道**（授权阻断）|
| 通知偏好/退订 | `apps/api/src/unified/notification-preferences.controller.ts`、`notification-preferences.ts` | 内部接口完备 | 真实退订投递依赖邮件渠道（未接）|
| 幂等写入 | `ops/adapters/postgres-outbox-writer.ts`；usage/financial 幂等表 | 内部完备 | — |

---

## 4. 备份与恢复 + 灾备连续性（OPS-005）

- 制度：`<BACKUP_ROOT>/BACKUP_CONFIG.json`（mode=RUNNABLE_RECOVERY_MIRROR、retention=1、sourceRoot=E 权威工作区、currentName=CURRENT、44 keyFiles）；双区（E 源开发 + <BACKUP_ROOT> 备份），禁止反向覆盖。
- 恢复点 CURRENT：`<BACKUP_ROOT>/BACKUP_METADATA.json` lastUpdatedAt=2026-12-14T05:25:27，`includedFiles=58885`、`includedBytes=1162517685`、`keyFilesVerified=44`。
- 恢复验证：`<BACKUP_ROOT>/RESTORE_VERIFICATION.json` verifiedAt=2026-12-14T05:26:34，`sampleCount=35`、`passCount=35`、`failCount=0`。
- 归档包 `GCOS_BACKUP_20261215_021217`：`<BACKUP_ROOT>/GCOS_BACKUP_20261215_021217/`，含 `GCOS_BACKUP_REPORT.md`、`manifests/{BACKUP_META.json,FILE_MANIFEST.csv,GENERATED_FILE_SHA256.csv,RESTORE_SAMPLE.json,SOURCE_INDEX.json}`、`archives/GCOS_ALL_OUTPUTS_20261128.zip`、`website/*.zip`、`restore_instructions/RESTORE.md`、`conversations/CONVERSATION_INDEX.md`；文件总数 103460。**注意：此为归档包（timestamp 命名），与 rolling CURRENT 恢复点是两套机制**；POLICY-004 以 CURRENT 为唯一恢复点。
- OPS-005 灾备连续性：源码/文档检索未发现成文的 RTO/RPO 指标或跨区灾难恢复演练证据（`RTO/RPO/disaster/continuity` 在 docs 中仅零散 UI 截图/无关命中）。**判定：灾备连续性设计缺失（需 team-lead/dba 定义 RTO/RPO 并演练）**。

---

## 5. 能力/风险矩阵

| 能力/控制 | 内部源码完备 | 负向/测试证据 | 真实生产就绪 | 风险 |
|---|---|---|---|---|
| Session/Platform/Merchant/Buyer guard | ✓ | ✓（冻结哈希+测试）| 部分（需真库）| 低 |
| CSRF double-submit | ✓ | ✓（csrf.guard.test.ts）| 部分 | 低 |
| RLS/FORCE RLS/gcos_app | ✓（40+73 迁移）| 静态+db-lead 真库 | 需真库验证 | 中（双 GUC 口径）|
| Step-up | ✓ | ✓（phase18）| 部分 | 低 |
| MFA enforce | ✓（shadow）| 真实因子 7/7 PASS | **否（shadow 未授权）**| **高（BLOCKED_AUTH）**|
| DTO 校验（生产 tsc）| ✓ | 配置实证 | ✓ | 低 |
| DTO 校验（测试 esbuild）| ✗ | 手工补元数据实证 | N/A | **中（测试态绕过，可修）**|
| ClamAV 扫描 | ✓（fail-closed）| 模拟 socket 测试 | **否** | 中（BLOCKED_EXTERNAL）|
| MinIO/S3 | ✓ | 单测 | 否（本地）| 中 |
| BullMQ 队列 | ✓ | DI smoke | 否（Redis 非常驻）| 中 |
| 通知投递 | ✓（NOOP sink）| outbox 测试 | **否** | 中（授权阻断）|
| 备份恢复（CURRENT）| ✓ | 35/35 PASS | ✓（内部制度）| 低 |
| 灾备连续性（OPS-005）| ✗ | 无 RTO/RPO/演练 | 否 | **高（设计缺失）**|
| 错误归因 | ✓（统一错误体）| 400 INTERNAL_ERROR 泛化 | ✓ | 低（可优化）|

---

## 6. 结论矩阵（可内部修复 / 需授权 / 完全缺失）

### 6.1 可内部修复（冻结边界内、无需真实外部服务）
1. **测试态 DTO 校验绕过**：为 vitest 改用发射元数据的转换（SWC/tsc）或测试内显式 `validateSync`；验收=非法 DTO 测试态 400（§2.3）。
2. **错误体归因泛化**：`AllExceptionsFilter` 对已知业务错误返回语义化 code（现 checkout 400=INTERNAL_ERROR）；验收=诊断日志中 400 有明确 code，不泄露栈/密钥。
3. **stub guard 标注**：对 BuyerSessionGuard/内部模拟 guard 增加显式 `INTERNAL_SIMULATION` 元数据/文档标注，避免被误读为生产权限。
4. **限流 trust proxy**：生产部署时显式配置 `trustProxySetting()`；验收=代理场景 IP 维度限流生效（配置属部署范畴，代码已在位）。
5. **死信/DLQ 状态**：为 outbox/scan 队列补充 attempt→死信状态表与恢复端点（内部 PG 表，不需真实队列运营即可有数据模型）。

### 6.2 需真实外部服务 / 授权（不可内部闭合）
- **MFA enforce**：需授权 + 真实 factor（BLOCKED_AUTH）。
- **ClamAV 真实引擎**：需部署/授权 clamd（BLOCKED_EXTERNAL）。
- **MinIO/真实 S3**：需真实对象存储凭据与网络。
- **真实 Redis 常驻（BullMQ）**：需部署 Redis。
- **通知投递**：邮件/短信/HTTP/webhook 渠道需授权；KYB/Provider 属授权阻断。
- **生产密钥轮换 / KMS**：需授权。
- **灾备 RTO/RPO 演练（OPS-005）**：需 team-lead/dba 定义指标并跨区演练。

### 6.3 完全缺失
- 独立的 TenantGuard 类（现状靠 DB GUC，非 guard 类）——是否新增由架构设计决定，不属安全缺陷。
- OPS-005 成文灾备连续性方案（RTO/RPO/演练）——**确认缺失**。

---

## 7. 边界与可信度声明
- 只读盘点：未改源码/配置、未连生产/真实服务、未执行迁移、未反向覆盖 E 盘。
- 未通过 stub guard 宣称生产权限通过：所有 guard 判定均区分"内部源码完备"与"生产就绪"。
- SKIP/Mock/内部模拟（ClamAV 模拟 socket、NOOP 通知、INTERNAL_SIMULATION KYB）如实标注，不计真实能力。
- `COMMERCIAL_RELEASE=NOT_READY` 不变。
- 关键证据均可回溯：main.ts/tsconfig/nest-cli、guard 源码、0055 迁移、files/*、ops/*、<BACKUP_ROOT> 元数据、F_QA_AUDIT 证据日志。
