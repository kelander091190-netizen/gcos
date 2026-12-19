# 09_SECURITY_AND_PERSISTENCE_AUDIT.md

- 任务：GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001
- 基线 HEAD：1d5b58cda493
- 依据：H_SECURITY_INFRA.md（dffe9c86…）/ D_DATABASE.md（b21406bf…）+ team-lead 生产 build 实证

---

## 1. 冻结边界核验（全部 MATCH）

| 对象 | SHA-256 | 结论 |
|---|---|---|
| session.guard.ts | ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de | MATCH |
| platform.guard.ts | 1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81 | MATCH |
| payment-state-machine.ts | b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9 | MATCH |
| Migration 清单哈希（119 文件，`sha256sum *.sql \| sha256sum`） | e288d18af1e249502d86df1dbb426d1ff1d5f0075905e1135fa224e20e754f16 | MATCH |
| package.json / pnpm-workspace / pnpm-lock / tsconfig.base / .gitignore | 见 00 前置核对报告 | MATCH |

**哈希方法说明**：基线统一用"清单哈希"（`sha256sum *.sql | sha256sum`）。若用内容串接（`cat *.sql | sha256sum`）得 `62e08643…`，两者方法不同、非文件变更。本轮文件数与时间戳均未变（119 文件，最近修改 12-13）。

---

## 2. DTO 元数据与 ValidationPipe（任务书 13.2 重点）

| 环境 | 配置 | 实证 | 结论 |
|---|---|---|---|
| 生产 | `main.ts:25-27` ValidationPipe({whitelist,transform,forbidNonWhitelisted}) + `tsconfig.json:6-7` emitDecoratorMetadata:true + `nest build`（tsc） | 本轮 `npm run build` BUILD_EXIT=0；dist 中 `usage.controller.js:73` `__metadata("design:paramtypes",[RecordUsageDto,Object])` 存在 | ✅ **生产 DTO 校验正常** |
| 测试 | vitest/esbuild 不发射 file-local DTO design:paramtypes | `security-wiring.test.ts:90-92` 手工 `Reflect.defineMetadata` 补元数据印证；独立 `validate()` 验证装饰器本身正常 | ⚠️ 测试态绕过，属测试基础设施问题 |

**判定**：生产无缺陷，不改生产配置。测试态绕过在 HTTP 审计测试中通过"业务 fail-closed 断言"（persisted:false / deliveryInterception:NOT_WIRED）补偿，21/21 PASS。列为后续测试基础设施改进项（改用 SWC/tsc 转换或测试内 plainToInstance+validateSync），不误导为生产缺陷。

---

## 3. 安全控制现状

| 控制 | 现状 | 证据 |
|---|---|---|
| SessionGuard | 源码完整、冻结哈希 MATCH、负向测试齐 | auth/session.guard.ts |
| MerchantRoleGuard | 生产查 membership.role（RLS 下）+ 审计，非 stub 即真实 | auth/merchant-role.guard.ts:43-120 |
| PlatformGuard | 平台权限 + Step-up | platform/platform.guard.ts（冻结） |
| BuyerSessionGuard | 买家会话独立 | buyer/buyer-session.guard.ts |
| TenantGuard | 无独立类（架构选择，隔离靠 DB GUC + withTenant） | — |
| RLS / FORCE RLS | 35 主线迁移含 ENABLE/FORCE RLS，73 含 gcos_app | D_DATABASE §3 |
| 双 GUC | 租户侧统一 app.tenant_id+app.user_id；平台侧三套并存（技术债） | D_DATABASE §3.3 |
| Step-up / 幂等 / 审计 / 限流 / 脱敏 / 错误体 / request_id | 逐项有路径与测试 | H_SECURITY_INFRA §1 |
| MFA enforce | shadow，未授权 | BLOCKED_AUTH |

**不通过 stub guard 宣称生产权限通过**：HTTP 审计测试明确 stub guard 仅控认证/权限/CSRF 状态，控制器逻辑真实；生产 Guard 由真实源码与负向测试保证。

---

## 4. 异步基础设施

| 组件 | 内部接口 | 真实服务 | 状态 |
|---|---|---|---|
| MinIO | minio.module.ts 完备 | 真 S3 未接 | BLOCKED_EXTERNAL |
| BullMQ | scan-queue.ts 幂等/重试 | 常驻 Redis 未稳定 | 内部可测 |
| ClamAV | 超时 fail-closed（clamav-timeout.test.ts:20-29） | 真 ClamAV 未接 | BLOCKED_EXTERNAL |
| 文件上传 | file.controller.ts:16-66 预签名/确认 | 内部可用 | ✅ |
| Outbox | ops.notification.ts:73-258 dedupe/PENDING/SENT/DEAD_LETTER/重试（MAX=3） | NOOP sink | 内部接口完备 |
| 通知偏好 | NOT-003 进程内 Map | persisted:false / NOT_WIRED | 真实未实现 |

---

## 5. 备份与灾备

| 项 | 状态 |
|---|---|
| <BACKUP_ROOT> 双区制度 | BACKUP_METADATA + CURRENT（58,885 文件/1,162,517,685 B，35/35 恢复 PASS） |
| 归档包 | GCOS_BACKUP_20261215_021217，103,460 文件，11 类顶层产物，SHA256+CRC+恢复 12/12 PASS |
| OPS-005 灾备连续性 | **完全缺失**：无成文 RTO/RPO 或跨区演练证据，需定义指标并演练（授权项） |

---

## 6. 结论矩阵

| 类别 | 项 |
|---|---|
| 可内部修复（本轮/后续） | ①测试态 DTO 元数据绕过（测试基础设施）②错误体 400 归因泛化 ③stub guard INTERNAL_SIMULATION 标注 ④限流 trust proxy 配置 ⑤outbox/scan 死信状态模型 |
| 需授权/外部 | MFA enforce、真实 ClamAV/S3/Redis、通知投递渠道、KYB/Provider、生产密钥轮换/KMS、RTO/RPO 演练、默认 memory cutover、0052-0055 账本注册 |
| 完全缺失 | 独立 TenantGuard 类（架构选择非缺陷）、OPS-005 灾备连续性 |

---

## 7. 边界声明

- 生产 DTO 校验实证正常，未误判为缺陷、未擅自改生产配置。
- 未通过 stub guard 宣称生产权限通过。
- 未启用 MFA enforce，未绕 RLS，未连生产/真实 Provider/资金。
- `COMMERCIAL_RELEASE = NOT_READY` 不变。
