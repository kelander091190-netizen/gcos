# Phase36/37 E 组（Security & Reliability）— 安全/可靠性资产清单（01_ASSET_INVENTORY）

TASK_ID: `GCOS-P36P37-E-SEC-01`
角色: E 组负责人 security-lead（Security & Reliability Architect）
日期: 2026-12-13
权威工作区: `<AUTHORITY_WORKSPACE>`（唯一来源；禁止用 GitHub 副本覆盖 E 盘）
备份区: `<BACKUP_ROOT>`（仅备份、禁止开发；E 组独占备份脚本/元数据/TSV 修改权）
方法: 只读静态审计 + 隔离统计；**未连接生产 DB、未执行迁移、未调用真实 Provider、未处理真实身份资料、未绕过 RLS、未改冻结文件、未破坏任何旧 CURRENT**。所有计数/哈希均来自 E 盘与 I 盘实测，原始日志见 `evidence/`。
证据: `evidence/01_SURVEY_RAW.txt`（SHA256 `6fd5272922487a206a7b94c72385d820ce99397152d25a3a527de6afcf96cc28`）、`evidence/02_BACKUP_RAW.txt`（SHA256 `b4235534aeb1851b5ac2c208d5fcd7808f00248cbd7a675d0a0007827e4fbc9f`）。

---

## 0. 结论（Executive Summary）

1. **认证/授权体系已成型且失败闭合（fail-closed）**：商户侧 `SessionGuard` + `MerchantRoleGuard`，平台侧 `PlatformGuard`（独立 cookie + SECURITY DEFINER 会话解析），全局 `MfaEnforcementInterceptor`，操作级 `StepUpService`（内存、单次、操作/会话/租户绑定）。租户身份一律服务端派生，无客户端 `tenant_id` 信任。
2. **租户隔离基石完备**：`infrastructure/db/*.sql` 实测 99 条 `CREATE POLICY`、94 处 `ENABLE ROW LEVEL SECURITY`、170 处 `SECURITY DEFINER`；服务层统一经 `withTenant()` 以事务内 `set_config(...,true)`（`SET LOCAL`）绑定 `app.tenant_id`/`app.user_id`，事务提交即失效，池复用不泄漏上下文。
3. **CSRF/XSS/限流/文件访问均有实现但覆盖面不均**：CSRF 为双提交 + 同源校验（14 处引用，冻结写路径未自动包裹——**残留风险**）；限流 10+ 路由（Redis Lua 原子计数，fail-closed）；文件下载需会话+归属+状态+产品关联+step-up 五重校验。
4. **敏感数据不落盘明文**：口令 scrypt + 恒定时间校验；会话/令牌仅存 SHA-256 摘要；MFA 密钥 AES-256-GCM 加密；恢复码仅存摘要；身份出生日期强制掩码格式校验。
5. **备份备份链存在 3 项已确认异常（属 Task #12 修复范围，本次只登记不改）**：
   - `BACKUP_METADATA.json` 统计静态滞后：`includedFiles=58256 / includedBytes=969281004`，但 `SOURCE_HASH_MANIFEST.tsv` 实际数据行 **58312**、`CURRENT` 实测文件 **58331**（口径差异详见 §4）。
   - `SOURCE`/`CURRENT_HASH_MANIFEST.tsv` 各含 **2 行末列用字面反引号 `` ` `` 代替真实 TAB**（第 58306、58313 行），第 58313 行为末行；`cat -A` 实测为 ``...sha256`t12938`t0a53...``。
   - `SOURCE`/`CURRENT` 末行哈希**不一致**（`093309...` vs `0a5357...`），指向同一路径 `PHASE33_SOURCE_MANIFEST.sha256`——该文件在源侧于 22:28 更新过，CURRENT 侧未同步或清单口径不同，需按口径核实。
6. **恢复能力已抽样验证**：`RESTORE_VERIFICATION.json` 记录 35/35 PASS、0 FAIL（2026-12-13T21:18）；但抽样时点早于上述末行更新，需 Task #12 复核。
7. **冻结文件哈希本组未触碰**：`payment-state-machine.ts` = `b2eb4b06...09b5d9`、`session.guard.ts` = `ae4ce7cd...03d7de`、`platform.guard.ts` = `1f2cf6c2...2b81`。

---

## 1. 认证与会话资产（Authentication / Session）

| 资产 | 位置 | 机制要点 | 状态 |
|---|---|---|---|
| `SessionGuard` | `apps/api/src/auth/session.guard.ts:40` | cookie `gcos_session` → SHA256 摘要查 `app_session`（无 RLS）；校验 `revoked_at`/`expires_at`；在 `withTenant` 内复查 membership + 租户 `status=active`；死亡会话清 cookie（IR-006）；tenant 来自会话成员关系而非客户端 | 已实现，24 处使用 |
| `PlatformGuard` | `apps/api/src/platform/platform.guard.ts:51` | 独立 cookie `gcos_platform_session`；SECURITY DEFINER `gcos_platform_resolve_session($1)` 解析权限集（不信任 claim）；`@RequirePlatform` 权限位校验；10 处使用 | 已实现 |
| `AccountSecurityService` | `apps/api/src/auth/account-security.service.ts` | 邮箱验证/口令重置（一次性令牌仅存摘要、作废旧令牌、目的+账户绑定）、failed-login 锁定（5 次/15 分钟）、全会话吊销、审计事件表 `auth_security_event` | 已实现 |
| 口令/令牌加密 | `auth/crypto.ts`、`auth/phase1-crypto.ts` | scrypt(64B,16B salt) + `timingSafeEqual`；`hashToken`=SHA256；会话 token = `randomBytes(32).base64url` | 已实现 |
| 部署环境分档 | `common/deployment-environment.ts` | `development` 才允许 Mock 支付/仿真令牌投递；未知值 fail-closed；cookie `secure` 非开发一律 true | 已实现 |

---

## 2. 授权与权限矩阵资产（Authorization / RBAC）

| 资产 | 位置 | 机制要点 | 状态 |
|---|---|---|---|
| 商户权限词表/矩阵 | `auth/merchant-permissions.ts:10` | 11 项能力；OWNER=全部、STAFF=READ/CREATE/UPDATE/PUBLISH/REVIEW、FINANCE=READ/SETTLEMENT_READ/SETTLEMENT_REQUEST；未知角色/能力 fail-closed | 已实现 |
| `MerchantRoleGuard` | `auth/merchant-role.guard.ts:44` | 身份/租户仅取 `req.auth`；`withTenant` 内实时重读 `membership.role` + `tenant.status`；无声明即拒绝；拒绝也写 append-only 审计 `merchant_permission_audit`；19 处使用 | 已实现 |
| 平台权限位 | `platform/platform.guard.ts:22` + 17 处 `@RequirePlatform` | 权限集来自 DB 角色（非客户端）；`PLATFORM_FORBIDDEN` 拒绝 | 已实现 |
| MFA 强制策略 | `auth/mfa-policy.ts:41` | 强制角色集 = `{MERCHANT_OWNER}` / `{PLATFORM_OWNER, PLATFORM_ADMIN}`（真实 DB 枚举）；SUPPORT/VIEWER/STAFF 按 D-4 最小权力不入集；13 项高风险操作 | 已实现 |
| 高风险注册表 | `auth/high-risk-operation.registry.ts:31` | 13 操作逐条绑定：`ENFORCED` Handler 携带原守卫 + `@RequireHighRiskStepUp`；`NO_REAL_HANDLER` 为经审计的事实（fee_policy_publish、corridor_open、permanent_delete、key_rotation），不伪造装饰器凑覆盖 | 已实现（含 4 项显式无 Handler） |
| Step-up 票据 | `auth/step-up.service.ts:57` | 真实 MFA 因子通过后签发；内存 Map、TTL 5min、单次消费、绑定 user/role/scope/tenant/sessionKey/operation；重放/错配/过期 fail-closed；会话吊销即失效 | 已实现；进程重启票据全失效（fail-closed） |
| MFA 全局拦截器 | `auth/mfa-enforcement.interceptor.ts:79` | 模式 off/shadow/enforce（生产/预生产默认 enforce）；高风险票据门独立于模式恒 fail-closed；`MFA_SAFE_HANDLERS` 防永久锁定 | 已实现 |
| MFA 恢复 | `auth/account-security.service.ts:499` | 设备丢失恢复：人工审核 + 职责分离（禁自批）+ 双因子（邮件令牌摘要绑定 + 未用恢复码）+ 全会话吊销 + 恢复码销毁，单事务 | 已实现 |

---

## 3. 租户隔离 / RLS / 数据层资产

- **RLS 强制**：99 条策略、94 张表启用；迁移 115 个 `.sql` 文件（`0001`–`0053` 连续，新迁移从 `0054` 起，历史冻结）。
- **上下文绑定**：`db/database.module.ts:56` `withTenant()` 校验 ULID 形状后事务内 `SELECT set_config($1,$2,true)`；`withAuthenticatedTenant()` 要求服务端解析的 principal（`:93`）。
- **双 GUC 口径债务（承接 A 组发现）**：租户维 `app.tenant_id`+`app.user_id`；平台维 0050/0052 用 `app.platform_ops_scope='1'`+`app.platform_actor_id`，而 0032/0024 仍用单值 `app.platform_context='1'`/`app.financial_platform`。属 Task #8 收敛范围，本组仅登记。
- **审计表 24 张**：`platform_audit_log`、`auth_security_event`、`merchant_permission_audit`、`identity_access_audit`、`financial_audit_log`、`refund_audit_log`、`ops_audit_entry`、`account_lifecycle_audit` 等，append-only + SECURITY DEFINER 写入。

---

## 4. 输入安全 / 文件 / 敏感数据资产

| 领域 | 资产 | 机制 | 残留/备注 |
|---|---|---|---|
| CSRF | `common/csrf/csrf.guard.ts:33` | 双提交（可读 cookie + HttpOnly 摘要 cookie）+ header 校验 + Origin/Referer 同源，失配清 cookie 并 403 | **冻结写路径未自动包裹**（源码注释明确，残留风险）；14 处引用 |
| XSS/头 | `common/security-headers.ts` | `nosniff`/`X-Frame-Options:DENY`/`Referrer-Policy:no-referrer`；无 API 侧 CSP（由前端 document 头负责） | 已实现 |
| 参数校验 | `main.ts:25` | 全局 `ValidationPipe({whitelist,transform,forbidNonWhitelisted})` | 已实现 |
| 限流 | `common/rate-limit/*` | Redis Lua 原子 INCR+PEXPIRE；`failClosed` 缺失密钥即 503；多维度桶全消费；`Retry-After` | 已实现；trust proxy 需显式配置 |
| 文件上传/访问 | `files/*` | 上传意图+确认（服务端校验 SHA/版本）、扫描队列（ClamAV 超时保护）、`getDownloadUrl` 五重校验（会话/归属/status=available/scan=clean/产品关联）、仅签名 GET 不签名写、public endpoint 非开发必配（否则 fail-closed 不泄漏 MinIO 内网地址） | 已实现 |
| 敏感字段 | `identity/*` | 出生日期掩码格式 `^(\d{4}-\*\*|\*\*\*\*-\*\*)$`；身份文档存摘要；`toView` 不外泄内部字段 | 已实现 |
| 日志泄露 | `common/all-exceptions.filter.ts:48` | 未处理异常仅记 `requestId` + `String(exception)`；rate-limit 注释明确不记原始请求/含密钥错误；令牌不进日志/审计/响应 | 需持续审查（见威胁模型 T-08） |
| SSRF | `files/presign.ts` | 公网 endpoint 白名单来源 env、协议限 http/https、非开发必配 | 已实现；Provider 出网仍为 PENDING/DISABLED（无真实 endpoint） |

---

## 5. 可靠性 / 性能资产

| 资产 | 位置 | 现状 | 备注 |
|---|---|---|---|
| DB Pool | `db/database.module.ts:29` | `max:10, idleTimeoutMillis:30000`；`onApplicationShutdown` 调 `pool.end()` | 连接池上限/优雅关闭已实现 |
| Worker | `apps/worker/src/*`（12 文件） | Redis 连接 `maxRetriesPerRequest:null`(BullMQ)、`enableReadyCheck`；Outbox source（PG）、通知 relay；多个 behavior/test | 重启恢复/背压需 Task #12 基准 |
| Step-up 内存态 | `auth/step-up.service.ts:58` | 进程重启票据丢失（fail-closed，非持久化缺陷） | 需在可靠性报告说明 |
| 性能基准脚本 | `scripts/` | 现有 `phase30-browser-e2e.mjs`、`phase32-commerce-e2e.mjs`、`browser-smoke.mjs` 等 | **Phase36 专项 API/DB 慢查询/并发基准缺失**，Task #12 补 |
| 验证入口 | `package.json` | `typecheck`/`lint`/`test`/`build`（均先 `build:packages`） | 未在本任务执行（只读调查） |

---

## 6. 备份/CURRENT 恢复资产与已确认异常（Task #12 修复对象）

### 6.1 资产清单
- `<BACKUP_ROOT>/BACKUP_CONFIG.json`：mode=`RUNNABLE_RECOVERY_MIRROR`，`retention=1`，44 个 `keyFiles`，排除目录/文件模式齐全。
- `<BACKUP_ROOT>/BACKUP_METADATA.json`：`includedFiles=58256`、`includedBytes=969281004`、`excludedFiles=17479`、`keyFilesVerified=44`、`stagingIsWorkingCopyNotRestorePoint=true`。
- `<BACKUP_ROOT>/SOURCE_HASH_MANIFEST.tsv` 与 `CURRENT_HASH_MANIFEST.tsv`：各 58313 行（1 表头 + 58312 数据行），SHA256 哈希清单。
- `<BACKUP_ROOT>/KEY_HASH_VERIFICATION.tsv`：44 文件 source/backup 哈希比对，头部样本全 PASS。
- `<BACKUP_ROOT>/RESTORE_VERIFICATION.{json,tsv}`：35/35 抽样恢复 PASS。
- `<BACKUP_ROOT>/CURRENT`：实测 58331 文件（唯一恢复点；`.CURRENT_STAGING`/`.staging` 为工作副本非恢复点）。

### 6.2 已确认异常（登记，不在 #6 修复）
1. **元数据统计滞后**：`includedFiles=58256` ≠ 清单数据行 58312 ≠ CURRENT 实际 58331。三者口径不同（元数据快照时点 / 清单生成时点 / 文件系统实际），需 Task #12 明确源侧与 CURRENT 侧统计口径并保留修复前后证据。
2. **TSV 末列反引号 bug**：两清单各 2 行（第 58306、58313）末两分隔符为字面 `` ` ``（`` `t ``）而非真实 TAB；末行即第 58313 行。解析器按 TAB 切分将错列，需修复为真实 TAB 且保留原始证据。
3. **末行哈希源/CURRENT 不一致**：同路径 `PHASE33_SOURCE_MANIFEST.sha256` 源侧末行 `0a5357c8...`（对应源文件 22:28 更新）与第 58306 行 `093309ed...` 不同；CURRENT 侧末行 `0a5357...`。需判定是重复行/口径差还是未同步。
4. **硬边界**：禁止删除旧 CURRENT 后再生成新备份；禁止破坏旧 CURRENT；修复必须可回滚；失败历史证据必须保留。

---

## 7. 冻结文件与边界核对

| 文件 | SHA256（实测） | 结论 |
|---|---|---|
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 未触碰 |
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 未触碰（E 组所有权范围内但未改） |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 未触碰（同上） |

本次调查 100% 只读；无会话吊销、无权限变更、无 Provider、无生产连接、无迁移执行、无备份写入。

---

## 8. 后续（Task #12 待 team-lead 放行后执行）

- 权限审计专项：覆盖矩阵一致性、审计不可绕过、撤销即时生效、step-up 绑定强度。
- 性能基准：API/DB 慢查询/页面/W3 编辑器/大页面/并发/Worker/Redis 故障/DB 连接失败/重启恢复/资源泄漏。
- 备份修复：元数据口径 + TAB 反引号 + 末行哈希 + 可恢复性复核（保留失败证据、可回滚）。
- 产出 `02`–`08` 报告 + 原始日志 + SHA256（详见威胁模型草案 §交付物映射）。
