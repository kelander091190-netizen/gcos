# 03_ARCHITECTURE_CHANGES — 架构变更与冻结边界

## 1. 总体结论

本轮**没有新增架构、没有另建引擎、没有改变模块边界**。W1/W2/W3 仍共享唯一的 Website / Page / Block / Renderer / Version / Release / Publish 内核；W2 仍是 W3 的模板派生层。技术基线（Next.js / NestJS / PostgreSQL 16 / Redis / MinIO Adapter / ClamAV Adapter / BullMQ）未升级、未替换。

## 2. 本轮唯一源码级架构相关改动

### 2.1 Step-up Ticket 请求体绑定（P0-3.1）

- 新增 `canonicalStepUpBinding()`：对请求体关键字段做稳定序列化 + SHA-256 指纹；排除 `stepUpToken` / `mfaCode` / `code` / `confirmPassword` / `requestBody` / `requestBinding` 等控制字段。
- Ticket 新增可选 `boundBodyHash`；`consume()` 在已绑定票据上校验实际 `req.body`，不匹配返回 `MFA_STEP_UP_BINDING_MISMATCH`。
- 语义：绑定为**可选**，未传 `requestBody` 时保持旧 unbound 票据兼容；不强制所有前端改动，不改变 MFA shadow 策略。
- 消费原子性：以 `Map.delete()` 为唯一 CAS 点 + 独立 `consumed` ledger；并发 25 次仅 1 次成功。
- 审计：新增 `AccountSecurityService.auditStepUpEvent()`，写入真实 `auth_security_event`（append-only），覆盖签发/消费 SUCCESS 与 DENIED。
- API 契约变化：`StepUpChallengeDto` / `PlatformStepUpChallengeDto` 新增可选 `requestBody?: Record<string, unknown>`；`mfa-enforcement.interceptor.ts` 传入 `req.body`。属于**向后兼容的附加字段**，未破坏既有 operation/user/role/scope/tenant/session 绑定。

### 2.2 账户关闭前置检查（P0-3.2）

- 由原 P0 修复的 `assertClosurePrerequisites()` 扩展，未改变服务"never deletes data / permanentDeleteAllowed=false"语义。
- 具体改动见 `05_CHANGED_FILES.md` 与 `07_API_CHANGES.md`；未新增迁移，未改 RLS 策略。

## 3. 明确未做的架构变更

- 未把 Step-up Ticket 改为 Redis / DB 共享存储（DEC-04/05 未决策）；只产出决策证据。
- 未新增 0067/0068 迁移；未改平台函数权限、RLS 策略、DELETE 权限。
- 未启动 Ledger 阶段 B；未建钱包、托管本金或二次清算。
- 未改支付状态机、intent 白名单、退款语义、`fact.to` 唯一履约出口。
- 未改 `MFA_ENFORCEMENT_MODE`，保持 shadow。
- 未改 W1/W2/W3 引擎内核。

## 4. 冻结边界复核

三处冻结哈希复核 MATCH（详见 `09_SECURITY_REPORT.md`）。交接文档中 `platform.guard.ts` 路径 `src/auth/` 为笔误，真实路径为 `apps/api/src/platform/platform.guard.ts`，哈希未变。
