# 02 — 技术架构（GCOS 当前实现）

## 1. Monorepo 结构（E 盘权威工作区）

```
GCOS_WORKSPACE_20261127/
├─ apps/
│  ├─ api/          NestJS API（真实 HTTP 入口、Guards、Interceptor、Service）
│  ├─ web/          Next.js 前端（买家 / 商户 / 平台 Console / W3 编辑器）
│  └─ worker/       BullMQ / Outbox relay / Media distribution worker / 通知 relay
├─ packages/
│  ├─ contracts/    冻结的支付状态机 PAY-SM、OpenAPI 契约、跨端 DTO
│  ├─ shared/       presentMoney / 金额与本地化共享逻辑
│  └─ scan-core/    文件Magic/扫描核心
├─ infrastructure/db/   PostgreSQL 迁移 0001–0066（141 个 .sql 文件含 control 文件）+ down 迁移
├─ scripts/         验证 / E2E / rolling backup / health / migration ledger 脚本
├─ tests/           集成 / 浏览器 E2E runner
└─ docs/            交付报告、审计、前端交接包、最终内部完成矩阵、本交接包
```

根 `package.json` scripts：`build:packages` / `typecheck` / `lint` / `format:check` / `test` / `build` / `verify:baseline` / `verify:migration-ledger` / `verify:migration-ledger:test` / `health`。包管理 pnpm，根依赖 playwright-core / prettier / typescript。

## 2. 运行时与关键环境变量（fail-closed 口径）

| 变量 | 作用 | 约束 |
|---|---|---|
| `OPS_PERSISTENCE_MODE` | 运营域持久化 | `memory\|shadow\|postgres`，默认 memory，非法值 fail-closed，在线 cutover 需新授权 |
| `OPS_OUTBOX_MODE` | Outbox | 默认 postgres 语义（见源码 config） |
| `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE` | 账户生命周期 | 默认 memory，postgres 依赖 0032/0055（未执行/未注册） |
| `FULFILLMENT_PERSISTENCE_MODE` / `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE` | 履约 / 身份绑定 | 默认 memory，非法值 fail-closed |
| `MFA_ENFORCEMENT_MODE` | MFA 强制 | `off\|shadow\|enforce`；商业 enforce **未授权**，保持 shadow |
| `NODE_ENV` | Mock 支付闸门 | `development\|dev\|local` + `MOCK_PAYMENT_ENABLED=true` 才允许 Mock 支付；缺失默认 `unknown` → 403 `ORDER_PAYMENT_DISABLED`（正确 fail-closed） |
| `RATE_LIMIT_KEY_SECRET` | 限流密钥 | ≥16 字符，缺失 API 启动失败 |
| `PLATFORM_DATABASE_URL` | 平台独立池 | 缺失直接拒绝启动，**不回退共享池**；连接用户 `gcos_platform_app` |
| `GCOS_STEP_UP_TTL_MS` | Step-up Ticket TTL | 正整数生效（本轮修好 env 注入），非法回退默认 5min |

隔离 PG16 容器：`gcos-phaseE-remediation-pg16`（127.0.0.1:55435），Redis 端口 16381。角色口令仅隔离容器使用，不入库、不写交付文档。迁移顺序注意：`0014a_*` rank=2、`*quote_access_write.patch*` rank=1，否则 3 个 UP FAIL。

## 3. 数据库信任边界（D-001 / 0066）

- 0066 建立独立数据库登录角色 `gcos_platform_app`；37 条 GUC 判权策略改为角色判据（`current_user='gcos_platform_app'`），残留 0；11 个平台函数 EXECUTE 回收；`ops_audit_entry` ENABLE + FORCE RLS（append-only）；48 张平台表最小授权；DELETE 权限 31→19。
- SECURITY DEFINER 函数体内 `current_user` 是 owner，`session_user` 才是登录调用身份 —— 0066 replay 判权用 `session_user`（曾因此修正审计探针）。
- 平台池 `PLATFORM_DATABASE_POOL` fail-closed；reporting 按函数授权分流：`gcos_platform_dashboard` 是 token 自认证且仍只授权 `gcos_app`，保留共享池；`gcos_platform_report_aggregates` 0066 后授权平台角色，走平台池。
- 仍 OPEN（需决策）：14 个 token 自认证平台函数（0067）、16 个 migadmin-owned DEFINER、35 张无 RLS 表、19 张可 DELETE 表、2 条历史 `USING(true)` 读策略、`gcos_reconciliation_case_list_v2` 残余。

## 4. Outbox / Media / Step-up 数据流

- **Outbox**：generation fencing + lease + renew + complete/fail CAS + dead-letter + replay + 审计 result；真实 PG16 并发 28 PASS / 0 FAIL。
- **Media distribution**：状态机 `DRAFT/QUEUED/PROCESSING/PUBLISHING/SUCCEEDED/RETRY_WAIT/FAILED/CANCELLED/DEAD_LETTER/UNKNOWN_RESULT`；attempt 6 值枚举；Worker 使用 `PLATFORM_DATABASE_POOL`；retry 判定已修为 `retryable: !isDefinite`（原 `definite ? false : true` 数组恒 truthy 导致永不重试）；故障注入 3/3、DRAFT HTTP 5/5。
- **Step-up Ticket**：operation/user/role/scope/tenant/sessionKey 绑定 + 单次消费 + 短 TTL；签发前必须真实 MFA factor 验证（TOTP enroll/confirm）；KyB 操作 `merchant_review_decision` 绑定 `platform:merchant:suspend`；provider upsert 端点补 `@RequireMerchantPermission(SETTINGS_MANAGE)` 使 Guard 先 fail-closed 后 Ticket 门可达。未绑定 body、无 DB 审计 sink、Map 非原子且跨实例不共享（DEC-04/05）。
- **交易履约**：`fact.to` 唯一出口；Mock 支付只产生内部状态，不代表真实资金或履约。

## 5. W1/W2/W3 引擎

- 统一内核：Website / Page / Block / Renderer / Version / Release / Publish。
- W2 = W3 模板派生层；一键复制：`apps/api/src/website/website.controller.ts:376` `POST templates/:templateId/duplicate`，`template.service.ts:254 duplicateTemplate`（append-only 新行），`apps/web/.../templates/page.tsx:143` 接线；compat matrix 测试 `template-compat-matrix.test.ts`。
- W3 自由定位 / 范围选择 / 主题 preset：源码 + 单测齐备，但本轮无真实浏览器交互证据（IMPLEMENTED_UNVERIFIED）。

## 6. 账户 / 身份 / 隐私

- 会话：绝对 TTL 7 天（`SESSION_TTL_MS`），服务端每次校验；登出/重置撤销全部；商户侧无 Refresh 轮换（0030 未执行）。
- 团队 RBAC：`merchant-role.guard.ts` 每请求重读 membership.role，不信任 session 缓存；OWNER 保护；邀请 TTL 7 天，真实投递 SUPPRESSED。
- KYC/KYB：统一身份模型 + 五值审核状态机 + 补件/驳回/申诉；商户提交与平台审核严格分离；真实 Provider BLOCKED_EXTERNAL。
- 账户关闭：`postgres-account-lifecycle.store.ts:287 assertClosurePrerequisites` 同事务设 GUC，查进行中订单 / 未结争议 / 未结退款（用 DEFINER 函数 `gcos_refund_list_by_buyer()` 解决 `gcos_app` 无 SELECT 权限），错误码 `ACCOUNT_CLOSURE_OPEN_ORDERS` 经 `ForbiddenException(JSON.stringify(apiError(...)))` 保留语义（避免被 AllExceptionsFilter 降级为 `NOT_SUPPORTED`）。真实 HTTP 403 已验证。
- 删除与保留：服务"never deletes data"，`permanentDeleteAllowed=false`；删除/匿名化/法务保留边界属 DEC-06，未决策。
